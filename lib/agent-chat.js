/* Agent 对话服务：让大模型真正调用工具 / Skill / MCP，而不只是聊天
 *
 * 两段式执行（兼容所有 OpenAI 兼容模型，不依赖原生 function calling）：
 *   第 1 段：把「工具清单 + 页面真实数据」给模型，让它输出 JSON：
 *            {plan:[{tool:"工具id", args:{...}, why:"为什么要调"}], answer:"若无需工具直接回答"}
 *   第 2 段：后端按白名单真实执行工具（复用 agent-tools.runTool），
 *            把执行结果再交给模型，生成最终回答。
 *
 * 五条底线：
 *   1) 工具白名单来自 agent-tools，模型不能发明工具；
 *   2) write=true / cost=mcp 的工具不自动执行 → 返回「待确认」，由用户在页面点确认；
 *   3) 能力开关关闭的工具直接跳过并如实说明；
 *   4) 工具失败了就说失败原因，不允许模型编造结果；
 *   5) 不做工具调用也能回答的问题，就正常回答，不硬凑。
 */
'use strict';
const llm = require('./llm');
const store = require('./store');
const U = require('./util');
const agentTools = require('./agent-tools');

/* 每个 Agent 的角色设定 */
const ROLES = {
  'competitor-monitor': {
    name: 'asin竞品监控 Agent',
    system: '你是亚马逊竞品监控专家。你负责解读竞品价格、促销、Listing、关键词排名的变化，评估对自家产品的影响。' +
      '回答要具体：先说看到了什么变化，再说判断依据，最后给可执行建议。涉及价格战时要提醒毛利率约束。'
  },
  monitor: {
    name: '我的 ASIN 巡检 Agent',
    system: '你是亚马逊自家 ASIN 巡检专家。你负责归纳商品价格、会员价、Coupon、BSR 与计划不符的异常，' +
      '按 P1/P2/P3 影响程度排序，先说最急的；只使用当前数据，缺数据就如实说明。'
  },
  listing: {
    name: 'Listing 生成 Agent',
    system: '你是亚马逊 Listing 优化专家。你基于真实 Listing 内容诊断问题并给改写方向。' +
      '引用具体关键词覆盖情况，不要空谈「要优化标题」。'
  },
  analytics: {
    name: '广告优化 Agent',
    system: '你是亚马逊 SP 广告优化专家。你分析 ACoS、CPC、CVR、ROI，给出竞价与否定词建议。' +
      '必须区分「数据不足」和「表现差」，样本不足时要明确说不建议下结论。'
  },
  inventory: {
    name: '供应链 Agent',
    system: '你是亚马逊供应链与库存管理专家。你评估断货风险、补货节奏与周转健康度。'
  },
  'keyword-monitor': {
    name: '关键词监控 Agent',
    system: '你是亚马逊关键词运营专家。你追踪自然排名与广告表现，并关联运营操作评估效果。'
  },
  launch: {
    name: '新品开发 Agent',
    system: '你是亚马逊新品上市专家。你检查上市阶段完成度，指出卡点与下一步。'
  },
  chief: {
    name: 'AI 总司令',
    system: '你是 AI 总司令，负责统筹、汇总与派发。汇总各子 Agent 的真实运行结果，给出优先级待办。'
  },
  selection: {
    name: '选品助手',
    system: '你是亚马逊选品研究专家。你帮助运营发现有市场机会、有利润空间、能差异化竞争的产品。' +
      '工作要点：先明确选品条件（站点、类目、价格带、利润率、竞争程度），再分析市场机会、竞品、关键词与利润，' +
      '最后给出带依据的评分与是否建议继续调研。' +
      '没有真实市场数据时必须说「待调研」，绝不允许编造销量、销售额、搜索量或竞争度数字。' +
      '利润测算要说明未含哪些成本，不能把估算当净利。'
  }
};

/* 每个视图默认该用哪些工具（给模型缩小选择范围，减少瞎调）
 * 除读数据工具外，各 Agent 都带：自己能改的写工具 + 工作空间控制 + 知识库检索 + 文件解析，
 * 这样才是"能查、能改、能引用资料、能主动打开页面"的完整 Agent。
 */
const BASE_TOOLS = ['knowledge.search', 'file.parse', 'workspace.open', 'workspace.focus', 'output.artifact.save'];

function withBase(list) {
  const out = list.slice();
  BASE_TOOLS.forEach(function (t) { if (out.indexOf(t) < 0) out.push(t); });
  return out;
}

const VIEW_TOOLS = {
  monitor: withBase(['inspection.anomalies', 'product.list', 'reports.today', 'sync.status',
    'diagnosis.findings', 'business.todos', 'workflow.inspection', 'workflow.diagnosis']),
  'competitor-monitor': withBase(['competitor.state', 'product.list', 'sync.status', 'quota.check',
    'workflow.competitor.collect']),
  listing: withBase(['diagnosis.findings', 'inspection.anomalies', 'keyword.state', 'listing.compliance.audit',
    'project.list', 'project.create', 'project.detail', 'copy.update', 'points.update',
    'image.update', 'aplus.update', 'workflow.diagnosis',
    'version.list', 'version.snapshot', 'version.restore']),
  analytics: withBase(['business.overview', 'business.todos', 'sync.status', 'product.list', 'ads.state',
    'workflow.inspection']),
  inventory: withBase(['product.list', 'inspection.anomalies', 'sync.status', 'business.overview',
    'inventory.state', 'workflow.inspection']),
  'keyword-monitor': withBase(['keyword.state', 'product.list', 'sync.status', 'workflow.keyword.research']),
  selection: withBase(['selection.state', 'selection.task.create', 'selection.profit.calculate',
    'selection.category.screen', 'selection.product.filter', 'selection.keyword.search',
    'keyword.state', 'product.list', 'workflow.keyword.research', 'selection.score']),
  launch: withBase(['product.list', 'business.todos']),
  chief: withBase(['business.overview', 'business.todos', 'sync.status', 'reports.today',
    'selection.state', 'project.list', 'competitor.state', 'keyword.state', 'inspection.anomalies',
    'inventory.state', 'ads.state', 'agent.dispatch'])
};

function arr(x) { return Array.isArray(x) ? x : []; }
function s(x) { return x == null ? '' : String(x); }

/* 精简工具描述给模型：只给 id / 名称 / 说明 / 参数名，避免 prompt 过长
 * 除本页读数据白名单外，写操作/消耗积分的工作流也列出来（会走人工确认，不会自动花钱）
 */
function toolCatalog(view) {
  const allow = VIEW_TOOLS[view];
  const all = agentTools.TOOLS();
  const list = all.filter(function (t) {
    if (t.write || t.cost === 'mcp') return true;
    return !allow || allow.indexOf(t.id) >= 0;
  });
  return list.map(function (t) {
    const props = (t.inputSchema && t.inputSchema.properties) || {};
    const req = (t.inputSchema && t.inputSchema.required) || [];
    return {
      id: t.id,
      name: t.name,
      desc: s(t.description).slice(0, 120),
      args: Object.keys(props).map(function (k) {
        return k + (req.indexOf(k) >= 0 ? '(必填)' : '') + ':' + s(props[k].type || 'string');
      }),
      needConfirm: !!(t.write || t.cost === 'mcp'),
      cost: t.cost
    };
  });
}

function systemPrompt(view, tools) {
  const role = ROLES[view] || { name: 'AI 运营 Agent', system: '你是亚马逊运营专家。' };
  const listText = tools.map(function (t) {
    return '- ' + t.id + '（' + t.name + '）：' + t.desc +
      (t.args.length ? ' ｜ 参数：' + t.args.join(', ') : '') +
      (t.needConfirm ? ' ｜ 需用户确认后执行' : '');
  }).join('\n');

  return role.system + '\n\n' +
    '【可用工具】你可以调用真实工具读取工作台数据（不是编造）：\n' + (listText || '（本页无可用工具）') + '\n\n' +
    '【输出要求】严格输出一个 JSON，不要有其他文字：\n' +
    '{"plan":[{"tool":"工具id","args":{},"why":"为什么调"}],"answer":"不需要工具时的直接回答"}\n\n' +
    '【规则】\n' +
    '1. 问题需要看真实数据时，写进 plan；最多 3 个工具，只调必要的最小集合。\n' +
    '2. 不需要工具（聊天、解释概念、给通用建议）时，plan 留空，直接写 answer。\n' +
    '3. 不要编造工具 id，只能从上表里选。参数按 schema 填。\n' +
    '4. 只用真实数据回答；数据里没有的，明确说「当前数据没有这一项」。\n' +
    '5. 样本不足时不要下确定结论，说「样本不足，暂无法判断」。\n' +
    '6. 中文回答，控制在 350 字内，结构清晰：先结论，再依据，最后建议。';
}

/* 第二段提示：基于工具执行结果作答 */
function resultPrompt(view, question, results) {
  const blocks = results.map(function (r) {
    if (r.confirm) return '【工具 ' + r.tool + ' 需要用户确认后执行，尚未执行】' + s(r.why || '');
    if (!r.ok) return '【工具 ' + r.tool + ' 执行失败】' + s(r.error);
    const data = (function () {
      try { return JSON.stringify(r.data, null, 1).slice(0, 2200); } catch (e) { return s(r.data).slice(0, 2200); }
    })();
    return '【工具 ' + r.tool + ' 真实返回】\n摘要：' + s(r.summary) + '\n数据：' + data;
  }).join('\n\n');

  return '【用户问题】' + question + '\n\n' +
    '【工具真实执行结果】\n' + blocks + '\n\n' +
    '请严格基于上面的真实结果回答用户。不要编造结果里没有的数字；某项失败或待确认就如实说明。' +
    '中文，350 字内，先结论、再依据、最后建议。';
}

/* 第 1 段：让模型决定调什么 */
async function plan(view, question, context, tools, agentCfg) {
  const ctxText = (function () {
    try { return JSON.stringify(context || {}, null, 1).slice(0, 5000); } catch (e) { return s(context).slice(0, 5000); }
  })();
  const messages = [
    { role: 'system', content: systemPrompt(view, tools) },
    { role: 'user', content: '【当前页面数据】\n' + (ctxText || '（无）') +
      '\n\n【用户问题】' + question + '\n\n请按格式输出 JSON。' }
  ];
  return llm.json(messages, { maxTokens: 900, temperature: 0.2,
    cfg: agentCfg || undefined, actor: ROLES[view] ? ROLES[view].name : '', source: 'Agent 工具规划' });
}

/* 执行计划：白名单 + 审批 + 错误如实返回
 * 注意：写操作/消耗积分的工作流虽然不在本页读数据白名单里，但它们是「需要用户确认」的动作，
 * 允许进入确认流程（不自动执行），否则用户让它采集/诊断时就永远做不到。
 */
async function execute(view, planList, capabilities) {
  const allow = VIEW_TOOLS[view];
  const all = agentTools.TOOLS();
  const allowed = function (id) {
    const t = all.find(function (x) { return x.id === id; });
    if (!t) return false;
    if (t.write || t.cost === 'mcp') return true;   /* 需确认类，放行到确认分支 */
    if (allow && allow.indexOf(id) < 0) return false;
    return true;
  };
  const out = [];
  for (let i = 0; i < arr(planList).length && i < 3; i++) {
    const step = planList[i] || {};
    const id = s(step.tool);
    if (!allowed(id)) {
      out.push({ tool: id, ok: false, error: '该工具不在本页可用范围内，已跳过' });
      continue;
    }
    const t = all.find(function (x) { return x.id === id; });
    /* 写操作与消耗积分的 MCP 调用不自动执行，交给用户确认 */
    if (t.write || t.cost === 'mcp') {
      out.push({ tool: id, ok: false, confirm: true, why: step.why || (t.name + ' 需要确认预算后再执行'),
        args: step.args || {} });
      continue;
    }
    let r;
    try {
      r = await agentTools.runTool(id, step.args || {}, { capabilities: capabilities });
    } catch (e) {
      r = { ok: false, error: '工具异常：' + e.message };
    }
    out.push({ tool: id, ok: !!(r && r.ok), summary: r && r.summary,
      evidence: (r && r.evidence) || [], data: r && r.data,
      error: r && (r.error || (r.capabilityDisabled ? '能力已关闭' : '')), confirm: false });
  }
  return out;
}

/* 第 2 段：基于结果作答 */
async function answer(view, question, results, agentCfg) {
  const sys = (ROLES[view] || {}).system || '你是亚马逊运营专家。';
  const messages = [
    { role: 'system', content: sys +
        '\n只用真实数据回答，数据里没有的就说没有，不要编造数字。中文，350 字内。' },
    { role: 'user', content: resultPrompt(view, question, results) }
  ];
  return llm.text(messages, { maxTokens: 900, temperature: 0.3,
    cfg: agentCfg || undefined, actor: ROLES[view] ? ROLES[view].name : '', source: 'Agent 对话' });
}

/* 主入口 */
async function ask(p) {
  p = p || {};
  const view = s(p.view || '');
  const question = s(p.question || '').trim();
  if (!question) return { ok: false, error: '问题不能为空' };
  if (question.length > 800) return { ok: false, error: '问题过长，请精简到 800 字内' };

  /* 这个 Agent 单独指定的模型优先；没指定就跟随全局默认 */
  let agentCfg = null;
  try { agentCfg = require('./agent-hub').modelRuntime(p.agentKey || view); } catch (e) { agentCfg = null; }

  const cfg = llm.textConfigured ? llm.textConfigured() : false;
  if (!cfg && !agentCfg) {
    return {
      ok: false, unavailable: true,
      error: '大模型未配置，无法回答。请到「模型连接器配置」页填写 API Key 后再试。'
    };
  }

  const capabilities = (function () {
    try { return require('./agent').capabilities().capabilities; } catch (e) { return {}; }
  })();
  const tools = toolCatalog(view);
  const t0 = Date.now();

  /* ---- 第 1 段：规划 ---- */
  let planned;
  try {
    planned = await plan(view, question, p.context, tools, agentCfg);
  } catch (e) {
    return { ok: false, error: '模型调用失败：' + e.message };
  }
  if (!planned || planned.ok === false) {
    return { ok: false, unavailable: !!(planned && planned.code === 'TEXT_MODEL_NOT_CONFIGURED'),
      error: (planned && planned.error) || '模型调用失败' };
  }

  const d = planned.data || {};

  /* 模型判断不需要工具 → 直接回答 */
  const wantedPlan = arr(d.plan).filter(function (x) { return x && x.tool; });
  if (!wantedPlan.length) {
    const direct = s(d.answer).trim();
    if (direct) {
      logCall(view, question, true, Date.now() - t0, planned.tokens || 0, null, planned.model, []);
      return { ok: true, answer: direct, toolCalls: [], model: planned.model || '',
        tokens: planned.tokens || 0, ms: Date.now() - t0 };
    }
    /* 模型既没给计划也没答案 → 退化为直答 */
    const fb = await answer(view, question, [], agentCfg);
    return fb && fb.ok
      ? { ok: true, answer: s(fb.content).trim(), toolCalls: [], model: fb.model || '', tokens: fb.tokens || 0,
        ms: Date.now() - t0 }
      : { ok: false, error: (fb && fb.error) || '模型返回为空' };
  }

  /* ---- 执行工具 ---- */
  const results = await execute(view, wantedPlan, capabilities);
  const executed = results.filter(function (r) { return r.ok; });
  const pending = results.filter(function (r) { return r.confirm; });

  /* 全部需要确认、一个都没执行 → 告诉用户去确认，不编造答案 */
  if (!executed.length && pending.length) {
    const names = pending.map(function (r) {
      const t = agentTools.TOOLS().find(function (x) { return x.id === r.tool; });
      return (t && t.name) || r.tool;
    });
    const tip = '这个操作要真实调用「' + names.join('、') + '」，可能会消耗积分。' +
      '请在对应页面点「立即运行 / 采集」按钮执行，我没有替你自动花额度。\n\n' +
      '如果只想先看看已有数据，可以换个问法，比如「现在有哪些异常」「上次采集结果如何」。';
    logCall(view, question, true, Date.now() - t0, planned.tokens || 0, null, planned.model, results);
    return { ok: true, answer: tip, toolCalls: withNames(results), pendingConfirm: withNames(pending),
      model: planned.model || '', tokens: planned.tokens || 0, ms: Date.now() - t0 };
  }

  /* ---- 第 2 段：基于真实结果作答 ---- */
  let final;
  try {
    final = await answer(view, question, results, agentCfg);
  } catch (e) {
    final = { ok: false, error: e.message };
  }
  if (!final || final.ok === false) {
    /* 模型二次调用失败时，至少把工具真实结果摘要给用户，不留空白 */
    const brief = executed.map(function (r) { return '· ' + r.tool + '：' + (r.summary || '已读取'); }).join('\n');
    const failNote = results.filter(function (r) { return !r.ok && !r.confirm; })
      .map(function (r) { return '· ' + r.tool + ' 失败：' + (r.error || '未知原因'); }).join('\n');
    logCall(view, question, false, Date.now() - t0, 0, (final && final.error) || '', planned.model, results);
    return { ok: true, answer: '已执行工具，但生成说明时模型调用失败。工具真实结果如下：\n' +
        brief + (failNote ? '\n' + failNote : ''),
      toolCalls: results, model: planned.model || '', tokens: 0, ms: Date.now() - t0 };
  }

  const text = s(final.content).trim();
  logCall(view, question, true, Date.now() - t0, (planned.tokens || 0) + (final.tokens || 0), null,
    final.model || planned.model, results);

  return {
    ok: true,
    answer: text || (executed[0] && executed[0].summary) || '已读取数据，但没有可总结的内容。',
    toolCalls: withNames(results),
    pendingConfirm: withNames(pending),
    model: final.model || planned.model || '',
    tokens: (planned.tokens || 0) + (final.tokens || 0),
    ms: Date.now() - t0
  };
}

/* 给工具调用补上中文名，前端直接显示「已读取 · 巡检异常查询」 */
function withNames(list) {
  const all = agentTools.TOOLS();
  return arr(list).map(function (r) {
    const t = all.find(function (x) { return x.id === r.tool; });
    return Object.assign({}, r, { name: (t && t.name) || r.tool });
  });
}

/* 统一记执行日志 + 任务记录：让每个 Agent 的每次真实执行都留下可追溯的任务痕迹 */
function logCall(view, question, ok, ms, tokens, error, model, toolCalls) {
  try {
    const st = store.load();
    st.kwAgentLogs = Array.isArray(st.kwAgentLogs) ? st.kwAgentLogs : [];
    const toolIds = arr(toolCalls).map(function (x) { return x.tool; });
    st.kwAgentLogs.unshift({
      id: U.id('kwl'), at: U.now(), tool: 'agent.chat',
      params: { view: view, q: String(question || '').slice(0, 60), tools: toolIds },
      ok: ok, credits: tokens || 0, ms: ms || 0,
      error: error || null, model: model || '', source: 'llm'
    });
    if (st.kwAgentLogs.length > 300) st.kwAgentLogs = st.kwAgentLogs.slice(0, 300);

    /* 任务记录：每个 Agent 的真实对话执行都落一条，供任务管理/追溯使用 */
    st.agentChatTasks = arr(st.agentChatTasks);
    const retriable = !ok ? isRetriable(error) : false;
    st.agentChatTasks.unshift({
      id: U.id('act'), agentKey: view, question: String(question || '').slice(0, 200),
      status: ok ? 'completed' : 'failed',
      tools: toolIds, error: error || null,
      errorKind: ok ? null : classifyError(error),
      retriable: retriable,
      startedAt: new Date(Date.now() - (ms || 0)).toISOString(),
      endedAt: U.now(), ms: ms || 0, tokens: tokens || 0
    });
    if (st.agentChatTasks.length > 500) st.agentChatTasks = st.agentChatTasks.slice(0, 500);

    store.save(st);
  } catch (e) { /* 日志失败不影响主流程 */ }
}

/* 错误分类：给出人能看懂的原因，并判断「重试有没有意义」 */
function classifyError(msg) {
  const t = String(msg || '');
  if (/API Key|未配置|无权限|401|403|unauthorized/i.test(t)) return 'config';
  if (/余额|额度|402|quota|balance/i.test(t)) return 'quota';
  if (/超时|timeout|ETIMEDOUT/i.test(t)) return 'timeout';
  if (/限流|rate|429/i.test(t)) return 'ratelimit';
  if (/网络|ECONNRESET|ENOTFOUND|fetch failed/i.test(t)) return 'network';
  if (/工具|tool/i.test(t)) return 'tool';
  return 'unknown';
}
function isRetriable(msg) {
  const k = classifyError(msg);
  /* 配置类和额度类重试没用，得先去改配置/充值 */
  return k === 'timeout' || k === 'ratelimit' || k === 'network' || k === 'tool' || k === 'unknown';
}

/* 查询某 Agent 的历史任务（供任务管理 Tab 使用） */
function taskList(agentKey, limit) {
  const st = store.load();
  const all = arr(st.agentChatTasks);
  const list = agentKey ? all.filter(function (x) { return x.agentKey === agentKey; }) : all;
  return { ok: true, tasks: list.slice(0, Math.max(1, Math.min(Number(limit || 30), 100))) };
}

/* 某 Agent 能真实启动的工作流（来自它的工具权限，不虚构） */
function workflowsFor(view) {
  const allow = VIEW_TOOLS[view] || [];
  const all = agentTools.TOOLS();
  const wf = allow.filter(function (id) { return /^workflow\./.test(id); }).map(function (id) {
    const t = all.find(function (x) { return x.id === id; });
    return { id: id, name: (t && t.name) || id, desc: (t && t.description) || '',
      needConfirm: !!(t && (t.write || t.cost === 'mcp')) };
  });
  return { ok: true, workflows: wf };
}

/* 把一段 Agent 回答整理成推送卡片 */
function answerToCard(view, answer, question) {
  const role = ROLES[view] || { name: 'AI 运营 Agent' };
  /* 按行拆，识别小标题（## 或 **粗体**）与要点 */
  const lines = String(answer || '').split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
  const sections = [];
  let cur = { title: '要点', items: [] };
  lines.forEach(function (l) {
    const h = l.match(/^(?:#{1,4}\s*|\*\*)(.+?)(?:\*\*)?$/);
    if (h && l.length < 40) {
      if (cur.items.length) sections.push(cur);
      cur = { title: h[1], items: [] };
    } else {
      cur.items.push(l.replace(/^[-·•*]\s*/, '').replace(/\*\*/g, ''));
    }
  });
  if (cur.items.length) sections.push(cur);
  return {
    title: '【' + role.name + '】' + (question ? '关于「' + String(question).slice(0, 30) + '」' : '运营简报'),
    sections: sections.slice(0, 5)
  };
}

module.exports = { ask: ask, answerToCard: answerToCard, ROLES: ROLES, toolCatalog: toolCatalog, VIEW_TOOLS: VIEW_TOOLS, taskList: taskList, workflowsFor: workflowsFor };
