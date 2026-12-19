/* Agent 管理中心：一个 Agent 负责什么 / 什么时候工作 / 用什么能力 / 记住什么 / 向谁汇报 / 实际做得怎么样
 *
 * 合并了原来的四套东西：
 *   Agent 管理（汇报配置） + 自动化任务（定时规则） + 办公软件推送配置 + Agent 运行日志
 * 它们本来就是同一个管理过程：配置一个助手 → 绑定能力 → 安排执行 → 设定汇报 → 看执行结果。
 *
 * 五条不能破的底线：
 *  1) 能力只来自 AI 应用中心与模型连接器，这里只做绑定，不重复配置 API Key；
 *  2) 绑定的 Skill 若依赖某工具而该工具未授权 / MCP 未连接，必须显示「缺少依赖」，不能假装能跑；
 *  3) 汇报渠道只从已连接的消息渠道里选；未连接就写清「不会真实发送」，不伪造送达；
 *  4) 运行日志只来自真实执行记录（agentTasks / tasks / appCenterRuns / officeMessages），没有就空着；
 *  5) 定时规则是配置，不等于已执行；没有常驻调度器就如实说明「到点不自动触发，可立即运行」。
 */
'use strict';
const store = require('./store');
const U = require('./util');
const registry = require('./app-registry');
const agentTools = require('./agent-tools');
const connectors = require('./connectors');
const agent = require('./agent');
const profiles = require('./agent-profiles');

function arr(x) { return Array.isArray(x) ? x : []; }
function now() { return U.now(); }
function today() { return U.today(); }

/* ---------------- Agent 注册表（与侧边栏助手一一对应） ---------------- */
const PUBLISHER = '亚马逊智能运营工作台';
const AGENTS = [
  { key: 'chief', name: 'AI 总司令', short: '总', icon: '✦', tone: 'purple', isChief: true,
    agentId: 'A00000101', version: '1.0', market: '全部站点',
    role: '统筹、分配、监督、汇报', scope: '全部店铺与产品', views: ['home', 'ai-logs', 'goals'], profileId: 'chief',
    desc: '调度子 Agent、汇总跨模块结果、生成整体经营汇报；只做汇总与派发，不代替子 Agent 执行专业任务。',
    usage: {
      how: '直接说目标，例如「汇总今天各店铺的异常并排优先级」；它会派给对应子 Agent，再汇总结果。',
      data: '各子 Agent 的真实运行记录与页面数据；不需要你重复上传业务数据。',
      out: '跨模块经营汇总、优先级待办，以及派发给了哪个 Agent。',
      limit: '只汇总与派发，不代替子 Agent 做专业判断；数据缺失会说明缺的是哪一块。'
    } },
  { key: 'monitor', name: '我的 ASIN 巡检', short: '巡', icon: '◆', tone: 'blue',
    agentId: 'A00000102', version: '1.0', market: '美国 · 欧洲 · 日本',
    role: 'Listing 与经营异常巡检', scope: '已授权店铺与 ASIN', views: ['monitor'], profileId: 'daily',
    desc: '按 ASIN 巡检 Listing、价格、库存与合规异常，输出待办与处理建议。',
    usage: {
      how: '到「我的 ASIN 巡检」点「立刻巡检」，或在这里配一条每日定时规则；也可以直接问它某个 ASIN 的问题。',
      data: '需在「模型连接器配置」连上西柚 MCP（采集价格、会员价、Coupon、BSR）；ASIN 与站点取自工作台监控列表。',
      out: '巡检结果、计划不符项，以及按影响程度排序的待办。',
      limit: '不改价、不改 Listing、不调广告；只做发现与建议。'
    } },
  { key: 'competitor-monitor', name: 'ASIN 竞品监控助手', short: '竞', icon: '◎', tone: 'purple',
    agentId: 'A00000103', version: '1.0', market: '美国 · 欧洲 · 日本',
    role: '竞品价格、促销与 Listing 变化监控', scope: '监控组内的竞品与自家产品', views: ['competitor-monitor'], profileId: 'monitor',
    desc: '按监控组采集竞品快照、识别价格与促销变化、生成竞争影响分析。',
    usage: {
      how: '把竞品 ASIN 加进监控组，采集出快照后问它「这周竞品有什么动作」。',
      data: '竞品 ASIN 与站点；采集依赖西柚 MCP。',
      out: '价格、促销、Listing、排名变化，以及对我方的影响判断。',
      limit: '不推测没有采集到的数据；没有快照就直说没有。'
    } },
  { key: 'listing', name: 'Listing 生成专家', short: 'L', icon: '✎', tone: 'orange',
    agentId: 'A00000104', version: '1.0', market: '美国 · 欧洲 · 日本',
    role: 'Listing 诊断、生成与优化', scope: '已授权 ASIN 的 Listing', views: ['listing'], profileId: 'listing',
    desc: '16 个生成 Skill：资料解析、卖点提炼、标题五点、图片与 A+、合规审核。',
    usage: {
      how: '在「Listing 生成」里选 ASIN 或用模板，按步骤产出标题、五点、描述与图片方案。',
      data: '产品资料、卖点、关键词库与现有 Listing 内容。',
      out: '可审核的标题 / 五点 / 描述 / A+ 文案，以及合规检查结果。',
      limit: '不自动上架、不改后台；生成结果需人工确认后才使用。'
    } },
  { key: 'keyword-monitor', name: '关键词监控助手', short: '词', icon: '⌕', tone: 'teal',
    agentId: 'A00000105', version: '1.0', market: '美国 · 欧洲 · 日本',
    role: '自然排名、关键词与流量变化', scope: '监控关键词库', views: ['keyword-monitor'], profileId: null,
    desc: '追踪关键词排名与广告表现，识别下跌词与 Listing 覆盖缺口。',
    usage: {
      how: '把要盯的关键词加进关键词库，之后问它哪些词掉了、哪些词 Listing 没覆盖。',
      data: '关键词库与排名采集结果；广告数据未接入时只做自然排名分析。',
      out: '排名变化、下跌词清单、Listing 覆盖缺口。',
      limit: '没有排名数据就不判断涨跌，不估算搜索量。'
    } },
  { key: 'analytics', name: '广告优化助手', short: '广', icon: '◈', tone: 'indigo',
    agentId: 'A00000106', version: '1.0', market: '美国 · 欧洲 · 日本',
    role: '广告投放诊断与优化', scope: '已授权店铺的广告账户', views: ['analytics'], profileId: 'ads',
    desc: 'ACoS 诊断、搜索词分析、否词与竞价建议；广告报表数据未接入时只做规则计算。',
    usage: {
      how: '在「广告优化」导入广告报表，或直接问「哪个活动在烧钱」。',
      data: '广告报表（曝光、点击、花费、ACoS）；未接入时只做规则计算。',
      out: 'ACoS 诊断、搜索词与否定建议、竞价调整方向。',
      limit: '不改广告后台；样本不足时明确说不建议下结论。'
    } },
  { key: 'inventory', name: '备货发货助手', short: '供', icon: '▦', tone: 'green',
    agentId: 'A00000107', version: '1.0', market: '美国 · 欧洲 · 日本',
    role: '库存、补货、采购、发货与在途追踪', scope: '已授权 ASIN 的库存', views: ['supply'], profileId: 'supply',
    desc: '计算可售天数与备货量、对比物流方案、跟进采购交期与在途货件。',
    usage: {
      how: '问它「这批货还能卖几天」，或在自动化里安排每周补货评估。',
      data: '库存、日均销量与在途数量。',
      out: '可售天数、断货风险、补货节奏建议。',
      limit: '不自动下单、不改 FBA 计划。'
    } },
  { key: 'selection', name: '选品助手', short: '选', icon: '◍', tone: 'amber',
    agentId: 'A00000108', version: '1.0', market: '美国 · 欧洲 · 日本',
    role: '选品研究、市场机会与利润测算', scope: '选品任务与候选产品池', views: ['selection'], profileId: 'selection',
    desc: '按选品条件挖掘市场机会、分析竞品与关键词、测算利润、给出选品评分与建议。',
    usage: {
      how: '直接说条件，例如「帮我找日本站 30 美元以内的无线麦克风机会」；它会建选品任务并逐步分析。',
      data: '选品条件、已导入的类目/产品/关键词数据、供应链报价；市场数据依赖西柚 MCP 或你导入的报表。',
      out: '候选市场与产品、竞品对照、利润测算、选品评分卡与下一步建议。',
      limit: '没有真实市场数据时只标「待调研」，不编造销量与搜索量；不代替你做最终下单决策。'
    } }
];

/* 历史 Agent 标识 → 统一 key（旧任务、旧记忆仍能归属到正确助手） */
const LEGACY_KEYS = {
  monitor: ['daily'],
  'competitor-monitor': ['monitor'],
  analytics: ['ads'],
  inventory: ['supply'],
  listing: ['listing'],
  chief: ['chief'],
  'keyword-monitor': ['keyword', 'keyword-monitor']
};

function agentByKey(k) { return AGENTS.find(function (a) { return a.key === k; }) || null; }
function isAgentKey(k) { return !!agentByKey(String(k || '')); }
function keysOf(k) { return [k].concat(LEGACY_KEYS[k] || []); }

/* ---------------- 选项表 ---------------- */
const TRIGGERS = [
  { key: 'daily', name: '每天定时', desc: '每天固定时间执行' },
  { key: 'weekly', name: '每周定时', desc: '每周固定星期与时间执行' },
  { key: 'condition', name: '满足条件时执行', desc: '指标达到阈值时触发（需常驻调度器）' },
  { key: 'manual', name: '仅人工触发', desc: '只在你点「立即运行」时执行' }
];
const SCOPES = [
  { key: 'agent', name: '当前 Agent 负责的 ASIN' },
  { key: 'all', name: '已授权店铺内全部商品' },
  { key: 'group', name: '指定 ASIN 分组' },
  { key: 'asin', name: '指定 ASIN 列表' }
];
const CONDITIONS = [
  { key: 'acoS', name: 'ACoS', unit: '%', op: '>' },
  { key: 'stockDays', name: '可售天数', unit: '天', op: '<' },
  { key: 'priceGap', name: '与竞品价差', unit: '%', op: '>' },
  { key: 'bsrDrop', name: 'BSR 下滑', unit: '名', op: '>' },
  { key: 'custom', name: '自定义指标', unit: '', op: '>' }
];
const REPORT_FREQ = [
  { key: 'daily', name: '每日' },
  { key: 'multi', name: '每日多次（自定义时间点）' },
  { key: 'weekly', name: '每周（可多选星期）' },
  { key: 'monthly', name: '每月指定日期' },
  { key: 'onChange', name: 'ASIN 变动时' },
  { key: 'onComplete', name: '任务完成后' }
];
/* 自动化规则：执行完成后是否推送、推给谁、推送时机 */
const PUSH_CHANNELS = [
  { key: 'none', name: '不推送' },
  { key: 'feishu', name: '飞书' },
  { key: 'dingtalk', name: '钉钉' },
  { key: 'wecom', name: '企业微信' }
];
/* 推送时机：always=每次执行后 / onChange=仅 ASIN 发生变动时 / onIssue=仅发现异常时 */
const PUSH_ON = [
  { key: 'always', name: '每次执行后都推送' },
  { key: 'onChange', name: '仅 ASIN 发生变动时' },
  { key: 'onIssue', name: '仅发现异常/风险时' }
];
const MEMORY_TYPES = [
  { key: 'knowledge', name: '长期岗位知识', desc: '广告优化 SOP、Listing 规范', rule: '人工确认后长期生效' },
  { key: 'product', name: '产品知识', desc: '产品参数、说明书、FAQ', rule: '来自知识库或人工录入' },
  { key: 'experience', name: '工作经验', desc: '上次异常处理及验证结果', rule: '必须人工确认，未确认不生效' },
  { key: 'preference', name: '用户偏好', desc: '日报格式、重点关注指标', rule: '只影响该 Agent 的输出样式' },
  { key: 'context', name: '任务上下文', desc: '当前任务的中间数据与决策', rule: '72 小时后自动失效' }
];
const TRIGGER_NAME = { daily: '每天定时', weekly: '每周定时', condition: '条件触发', manual: '仅人工触发' };

/* ---------------- 集合与迁移 ---------------- */
const COLLECTIONS = ['agentBindings', 'agentAutomations', 'agentReports'];
function ensure() {
  const s = store.load();
  let dirty = false;
  COLLECTIONS.forEach(function (k) { if (!Array.isArray(s[k])) { s[k] = []; dirty = true; } });
  /* 旧汇报配置（agentProfiles，按 profileId）迁移到 agentReports（按 agentKey） */
  if (!s.agentReports.length && arr(s.agentProfiles).length) {
    arr(s.agentProfiles).forEach(function (row) {
      const a = AGENTS.find(function (x) { return x.profileId === row.id; });
      if (!a) return;
      s.agentReports.push({ agentKey: a.key, report: normalizeReport(a, row.report), updatedAt: row.updatedAt || now() });
    });
    dirty = true;
  }
  /* 旧定时任务（agentSchedules，只有名称/指令/时间）迁移成总助手的自动化规则 */
  if (!s.agentAutomations.length && arr(s.agentSchedules).length) {
    arr(s.agentSchedules).forEach(function (x) {
      s.agentAutomations.push({
        id: U.id('auto'), agentKey: 'chief', name: x.name || '定时任务',
        prompt: x.prompt || '', trigger: 'daily', time: x.time || '09:00', weekday: 1,
        scope: 'all', scopeValue: '', skillId: '', condition: null,
        writeToReport: true, retry: 0, approval: true, timezone: 'Asia/Shanghai',
        enabled: x.enabled !== false, lastRunAt: x.lastRunAt || null, lastStatus: x.lastStatus || null,
        createdAt: x.createdAt || now(), updatedAt: now(), migratedFrom: 'agentSchedules'
      });
    });
    dirty = true;
  }
  if (dirty) store.save(s);
  return s;
}

/* ---------------- 能力目录 ---------------- */
/* 内置工具（agent-tools 真实工具）+ Listing 生成引擎的内部动作（真实实现，不属于 agent-tools） */
function builtinToolRows() {
  const rows = agentTools.TOOLS().map(function (t) {
    return { id: t.id, key: t.id, name: t.name, type: 'builtin', group: t.group || '内置工具',
      description: t.description || '', source: t.source || '工作台内置',
      cost: t.cost || 0, write: !!t.write, permission: t.write ? '写入' : '只读',
      runnable: true };
  });
  /* Listing 生成工作流的 16 个 Skill 依赖的是 listing.gen.* 内部动作，这里显式登记，避免误报「工具未注册」 */
  registry.all({ category: 'listing' }).filter(function (a) { return a.id.indexOf('lg.') === 0 && a.deps && a.deps[0]; })
    .forEach(function (a) {
      const id = a.deps[0].id;
      if (rows.some(function (r) { return r.id === id; })) return;
      rows.push({ id: id, key: id, name: a.name + '（Listing 引擎）', type: 'builtin', group: 'Listing 生成引擎',
        description: a.description, source: a.source, cost: 0, write: false, permission: '本地执行', runnable: true });
    });
  return rows;
}

function mcpToolRows(s) {
  return arr(s.mcpTools).map(function (t) {
    const srv = arr(s.mcpServers).find(function (x) { return x.id === t.serverId; });
    const ok = !!(srv && srv.enabled && srv.lastTestOk);
    return {
      id: t.id, key: t.name, name: t.name, type: 'mcp',
      group: 'MCP · ' + (srv ? srv.name : '未知服务器'),
      description: t.description || '', source: srv ? srv.name : 'MCP',
      status: ok ? 'connected' : 'disconnected',
      permission: t.risk === 'read' ? '只读' : (t.risk === 'write' ? '写入' : '未标注'),
      risk: t.risk || 'unknown', serverId: t.serverId, runnable: ok
    };
  });
}

/* 能力目录（Skill / 工作流）：只收真实可执行、未规划中的 */
function skillCatalog() {
  return registry.all().filter(function (a) {
    return !a.planned && a.status !== 'planned' && a.invoke &&
      (a.type === 'skill' || a.type === 'workflow');
  }).map(function (a) {
    return { id: a.id, name: a.name, type: a.type, version: a.version || '1.0',
      description: a.description || '', category: a.category || 'general',
      group: a.group || '', source: a.source || '工作台内置',
      deps: arr(a.deps).map(function (d) { return { type: d.type, id: d.id }; }),
      requiresModel: !!a.requiresModel, status: a.status, permission: a.permission || 'read' };
  });
}

/* 某个 Agent 的默认绑定：按职责给一组最贴近的真实能力，用户可增删 */
function defaultSkillIds(key, cat) {
  const byGroup = function (g) {
    return cat.filter(function (s) { return s.group === g || s.category === g; }).map(function (s) { return s.id; });
  };
  /* 去重：同一个能力可能既在分组里、又被显式追加，不能重复绑定 */
  const uniq = function (list) { return list.filter(function (x, i) { return list.indexOf(x) === i; }); };
  switch (key) {
    case 'chief': return ['b.workflow.inspection', 'b.reports.today', 'b.business.overview', 'b.knowledge.search'];
    case 'monitor': return ['b.workflow.inspection', 'b.inspection.anomalies', 'b.reports.today', 'b.diagnosis.findings'];
    case 'competitor-monitor': return byGroup('competitor');
    case 'listing': return uniq(byGroup('listing').concat(['b.listing.compliance']));
    case 'keyword-monitor': return ['b.keyword.state', 'b.workflow.keyword.research', 'b.reports.today'];
    case 'analytics': return ['b.business.overview', 'b.reports.today', 'b.sync.status'];
    case 'inventory': return ['b.business.overview', 'b.product.list', 'b.reports.today'];
    case 'selection': return ['b.selection.state', 'b.selection.profit.calculate',
      'b.selection.category.screen', 'b.selection.product.filter', 'b.knowledge.search'];
    default: return [];
  }
}
function defaultWorkflowIds(key, cat) {
  const wf = cat.filter(function (s) { return s.type === 'workflow'; });
  if (key === 'chief') return wf.filter(function (w) { return w.id === 'b.workflow.inspection'; }).map(function (w) { return w.id; });
  if (key === 'competitor-monitor') return wf.filter(function (w) { return w.group === 'competitor'; }).map(function (w) { return w.id; });
  if (key === 'keyword-monitor') return wf.filter(function (w) { return w.id === 'b.workflow.keyword.research'; }).map(function (w) { return w.id; });
  return [];
}

function ensureBinding(s, key, cat) {
  let row = s.agentBindings.find(function (b) { return b.agentKey === key; });
  if (row) {
    /* 已存在的默认绑定：新增内置能力时补挂到默认集合（只加不减，不覆盖用户手工配置） */
    if (row.seeded) {
      const want = defaultSkillIds(key, cat);
      let changed = false;
      /* 历史数据可能有重复绑定（同一技能出现两次），这里顺手去重 */
      const seen = {};
      const dedup = [];
      (row.skills || []).forEach(function (id) {
        if (seen[id]) { changed = true; return; }
        seen[id] = 1; dedup.push(id);
      });
      row.skills = dedup;
      want.forEach(function (id) { if (row.skills.indexOf(id) < 0) { row.skills.push(id); changed = true; } });
      if (changed) { row.updatedAt = now(); store.save(s); }
    }
    return row;
  }
  const skills = defaultSkillIds(key, cat);
  const bound = cat.filter(function (x) { return skills.indexOf(x.id) >= 0; });
  const depIds = [];
  bound.forEach(function (x) { x.deps.forEach(function (d) { depIds.push(d.id); }); });
  /* 默认授权：免费只读内置工具 + 已绑定技能依赖的工具（含 MCP 工具名） */
  const tools = builtinToolRows().filter(function (t) { return !t.write && t.cost !== 'mcp'; }).map(function (t) { return t.id; });
  depIds.forEach(function (id) { if (tools.indexOf(id) < 0) tools.push(id); });
  row = { agentKey: key, skills: skills, workflows: defaultWorkflowIds(key, cat), tools: tools,
    /* 空字符串 = 跟随「模型连接器配置」的全局默认；指定 id 则只对这个 Agent 生效 */
    modelId: '', enabled: true, updatedAt: now(), seeded: true };
  s.agentBindings.push(row);
  store.save(s);
  return row;
}

/* ---------------- 依赖校验 ---------------- */
function toolIndex(s, cat) {
  const builtin = builtinToolRows();
  const mcp = mcpToolRows(s);
  const byId = {}, byName = {};
  builtin.concat(mcp).forEach(function (t) {
    byId[t.id] = t;
    if (!byName[t.key]) byName[t.key] = t;
  });
  /* 内部动作：内置应用声明的依赖里，有些是工作台内部执行入口（如 inspection.collect），
     不在 agent-tools 的工具表里。它们不需要外部授权，登记为内部能力，避免误报「缺少依赖」。 */
  const internal = {};
  arr(cat).forEach(function (a) {
    if (a.status === 'planned') return;
    arr(a.deps).forEach(function (d) {
      if (d.type !== 'tool') return;
      if (byId[d.id] || byName[d.id]) return;
      internal[d.id] = { id: d.id, key: d.id, name: a.name + ' · 内部执行入口', type: 'internal',
        group: '工作台内部能力', source: '内置（无需外部授权）', permission: '本地执行', runnable: true };
    });
  });
  return { list: builtin.concat(mcp), byId: byId, byName: byName, builtin: builtin, mcp: mcp, internal: internal };
}

function resolveTool(id, idx, authorized) {
  if (idx.internal[id]) return { ok: true, name: idx.internal[id].name, type: 'internal', id: id };
  const t = idx.byId[id] || idx.byName[id];
  if (!t) return { ok: false, name: String(id), type: 'unknown', reason: '工具未注册' };
  if (!authorized(t.id)) return { ok: false, name: t.name, type: t.type, reason: '未授权该工具' };
  if (t.type === 'mcp' && t.status !== 'connected') {
    return { ok: false, name: t.name, type: 'mcp', reason: 'MCP 服务器未连接' };
  }
  return { ok: true, name: t.name, type: t.type, id: t.id };
}

/* 技能测试状态：只认真实运行记录，不预设「已通过」 */
function lastRunOf(s, skillId) {
  const rows = arr(s.appCenterRuns).filter(function (r) {
    return r && (r.appId === skillId || (r.app && r.app.id === skillId));
  });
  return rows.length ? rows[0] : null;
}

function skillRow(sk, ctx) {
  const deps = sk.deps.filter(function (d) { return d.type === 'tool'; }).map(function (d) {
    return resolveTool(d.id, ctx.idx, ctx.authorized);
  });
  const missing = deps.filter(function (d) { return !d.ok; });
  const run = lastRunOf(ctx.s, sk.id);
  let status = '未测试', tone = 'gray', note = '尚未在 AI 应用中心真实运行过';
  if (missing.length) { status = '缺少依赖'; tone = 'red'; note = missing.map(function (m) { return m.name + '（' + m.reason + '）'; }).join('、'); }
  else if (sk.requiresModel && !ctx.modelOk) { status = '待配置模型'; tone = 'orange'; note = '该 Skill 需要文本模型，请在模型连接器配置中启用并测试'; }
  else if (run && (run.ok || run.status === 'done' || run.status === 'success')) {
    status = '测试通过'; tone = 'green'; note = '上次运行成功：' + String(run.at || run.createdAt || '').slice(0, 16);
  } else if (run) {
    status = '测试失败'; tone = 'red'; note = (run.error || '上次运行失败') + '（' + String(run.at || run.createdAt || '').slice(0, 16) + '）';
  }
  return {
    id: sk.id, name: sk.name, version: sk.version, type: sk.type, description: sk.description,
    category: sk.category, group: sk.group, source: sk.source, permission: sk.permission,
    requiresModel: sk.requiresModel,
    deps: deps, missing: missing.length,
    status: status, tone: tone, note: note,
    lastRunAt: run ? String(run.at || run.createdAt || '') : null, lastRunOk: run ? !!run.ok : null
  };
}

/* ---------------- 自动化规则 ---------------- */
function normalizeTime(v) {
  return /^([01]?\d|2[0-3]):[0-5]\d$/.test(String(v || '')) ? String(v).slice(0, 5) : '09:00';
}
/* 多个时间点：去重、排序、最多 8 个；空则回退到单时间点 */
function normalizeTimes(v, fallback) {
  const raw = Array.isArray(v) ? v : (v ? [v] : []);
  const list = raw.map(normalizeTime).filter(function (x) { return !!x; });
  const uniq = [];
  list.forEach(function (x) { if (uniq.indexOf(x) < 0) uniq.push(x); });
  uniq.sort();
  if (!uniq.length) uniq.push(normalizeTime(fallback));
  return uniq.slice(0, 8);
}
/* 多个星期：1-7；空则回退到单星期 */
function normalizeWeekdays(v, fallback) {
  const raw = Array.isArray(v) ? v : (v !== undefined && v !== null && v !== '' ? [v] : []);
  const list = raw.map(function (x) { return Math.min(7, Math.max(1, Number(x) || 0)); }).filter(function (x) { return x >= 1; });
  const uniq = [];
  list.forEach(function (x) { if (uniq.indexOf(x) < 0) uniq.push(x); });
  uniq.sort();
  if (!uniq.length) uniq.push(Math.min(7, Math.max(1, Number(fallback) || 1)));
  return uniq;
}
function normalizeMonthday(v) {
  const n = Number(v);
  return isFinite(n) && n >= 1 && n <= 31 ? Math.round(n) : 1;
}

function normalizeRule(p, key) {
  const trigger = TRIGGERS.some(function (t) { return t.key === p.trigger; }) ? p.trigger : 'daily';
  const scope = SCOPES.some(function (x) { return x.key === p.scope; }) ? p.scope : 'agent';
  const cond = p.condition || {};
  const num = function (v) {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return isFinite(n) ? n : null;
  };
  return {
    agentKey: key,
    name: String(p.name || '').trim().slice(0, 40),
    prompt: String(p.prompt || '').trim().slice(0, 500),
    trigger: trigger,
    time: normalizeTime(p.time),
    weekday: Math.min(7, Math.max(1, Number(p.weekday) || 1)),
    scope: scope,
    scopeValue: String(p.scopeValue || '').slice(0, 120),
    skillId: String(p.skillId || ''),
    condition: trigger === 'condition' ? {
      metric: String(cond.metric || 'acoS').slice(0, 20),
      op: ['>', '>=', '<', '<='].indexOf(cond.op) >= 0 ? cond.op : '>',
      value: num(cond.value),
      note: String(cond.note || '').slice(0, 80)
    } : null,
    writeToReport: p.writeToReport !== false,
    retry: Math.min(5, Math.max(0, Number(p.retry) || 0)),
    approval: p.approval !== false,
    /* 执行完成后推送到已连接的办公渠道 */
    pushChannel: PUSH_CHANNELS.some(function (c) { return c.key === p.pushChannel; }) ? p.pushChannel : 'none',
    pushTarget: String(p.pushTarget || '').slice(0, 60),
    pushOn: PUSH_ON.some(function (o) { return o.key === p.pushOn; }) ? p.pushOn : 'always',
    timezone: 'Asia/Shanghai',
    enabled: p.enabled !== false
  };
}

/* 规则里的推送渠道若选了办公平台，必须已在连接器里验证连接，否则保存时明确拒绝 */
function pushChannelReady(key) {
  if (!key || key === 'none') return { ok: true };
  const st = connectors.view().office;
  const p = arr(st.platforms).find(function (x) { return x.key === key; });
  if (!p) return { ok: false, error: '未知推送渠道：' + key };
  if (!p.connected) return { ok: false, error: p.name + ' 尚未在「模型连接器配置 → 办公软件连接」验证连接，先连上再选它推送' };
  return { ok: true, name: p.name };
}

function condMetricName(key) {
  const c = CONDITIONS.find(function (x) { return x.key === key; });
  return c ? c.name : String(key || '指标');
}

function nextRun(rule) {
  if (!rule.enabled) return { text: '已暂停', at: null };
  if (rule.trigger === 'manual') return { text: '仅人工触发', at: null };
  if (rule.trigger === 'condition') {
    const c = rule.condition || {};
    return { text: '达到 ' + condMetricName(c.metric) + ' ' + (c.op || '>') + ' ' + (c.value === null ? '—' : c.value) + ' 时（需调度器）', at: null };
  }
  const parts = String(rule.time || '09:00').split(':');
  const h = Number(parts[0]) || 0, mi = Number(parts[1]) || 0;
  const base = new Date();
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate(), h, mi, 0, 0);
  if (rule.trigger === 'weekly') {
    const target = Math.min(7, Math.max(1, Number(rule.weekday) || 1));
    const cur = d.getDay() === 0 ? 7 : d.getDay();
    let add = (target - cur + 7) % 7;
    if (add === 0 && d <= base) add = 7;
    d.setDate(d.getDate() + add);
  } else if (d <= base) {
    d.setDate(d.getDate() + 1);
  }
  return { text: fmtLocal(d), at: d.toISOString() };
}

function fmtLocal(d) {
  const p = function (n) { return (n < 10 ? '0' : '') + n; };
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

function triggerLabel(rule) {
  const name = TRIGGER_NAME[rule.trigger] || '每天定时';
  if (rule.trigger === 'daily') return name + ' ' + rule.time;
  if (rule.trigger === 'weekly') return name + ' 周' + profiles.WEEK_LABEL[rule.weekday] + ' ' + rule.time;
  if (rule.trigger === 'condition') {
    const c = rule.condition || {};
    return '条件触发：' + condMetricName(c.metric) + ' ' + (c.op || '>') + ' ' + (c.value === null ? '—' : c.value);
  }
  return '仅人工触发';
}

/* ---------------- 汇报配置 ---------------- */
function defaultReport(a) {
  const base = (profiles.DEFAULT_PROFILES.find(function (p) { return p.id === a.profileId; }) || {}).report || {};
  const contents = {};
  profiles.CONTENTS.forEach(function (c) { contents[c.key] = true; });
  return {
    enabled: true,
    channel: base.office || 'feishu',
    target: base.target || '',
    targetType: base.targetType || 'group',
    freq: base.freq || 'daily',
    time: base.time || '09:00',
    times: base.times ? [].concat(base.times) : [base.time || '09:00'],
    weekday: base.weekday || 1,
    weekdays: base.weekdays ? [].concat(base.weekdays) : [base.weekday || 1],
    monthday: base.monthday || 1,
    contents: contents,
    instantAlert: base.instantAlert !== false,
    syncChief: a.isChief ? false : base.syncChief !== false,
    lastSentAt: null, lastAutoSentAt: null, lastStatus: null, lastError: ''
  };
}

function normalizeReport(a, r) {
  const base = defaultReport(a);
  r = r || {};
  const pickCh = r.channel !== undefined ? r.channel : (r.office !== undefined ? r.office : base.channel);
  const out = {
    enabled: r.enabled === undefined ? base.enabled : !!r.enabled,
    channel: ['feishu', 'dingtalk', 'wecom', 'none'].indexOf(pickCh) >= 0 ? pickCh : base.channel,
    target: String(r.target === undefined ? base.target : r.target).slice(0, 60),
    targetType: r.targetType === 'user' ? 'user' : (r.targetType === 'dept' ? 'dept'
      : (r.targetType === 'group' ? 'group' : base.targetType)),
    freq: REPORT_FREQ.some(function (f) { return f.key === r.freq; }) ? r.freq : base.freq,
    time: normalizeTime(r.time === undefined ? base.time : r.time),
    times: normalizeTimes(r.times === undefined ? (r.time === undefined ? base.times : [r.time]) : r.times,
      r.time === undefined ? base.time : r.time),
    weekday: r.weekday === undefined ? base.weekday : Math.min(7, Math.max(1, Number(r.weekday) || 1)),
    weekdays: normalizeWeekdays(r.weekdays === undefined ? (r.weekday !== undefined ? [r.weekday] : base.weekdays)
      : r.weekdays, r.weekday === undefined ? base.weekday : r.weekday),
    monthday: normalizeMonthday(r.monthday === undefined ? base.monthday : r.monthday),
    contents: {},
    instantAlert: r.instantAlert === undefined ? base.instantAlert : !!r.instantAlert,
    syncChief: r.syncChief === undefined ? base.syncChief : !!r.syncChief,
    lastSentAt: r.lastSentAt || null,
    lastAutoSentAt: r.lastAutoSentAt || null,
    autoSentSlots: Array.isArray(r.autoSentSlots) ? r.autoSentSlots.slice(-40) : [],
    lastStatus: r.lastStatus || null,
    lastError: r.lastError || ''
  };
  /* 没保存过 contents 时沿用默认 6 类，而不是当成「全部关闭」 */
  const src = (r.contents && typeof r.contents === 'object') ? r.contents : base.contents;
  profiles.CONTENTS.forEach(function (c) { out.contents[c.key] = !!src[c.key]; });
  return out;
}

function reportFor(s, a) {
  const row = s.agentReports.find(function (x) { return x.agentKey === a.key; });
  return normalizeReport(a, row ? row.report : null);
}

function channels() {
  const ov = connectors.view().office;
  const list = arr(ov.platforms).map(function (p) {
    return { key: p.key, name: p.name, color: p.color, connected: !!p.connected, mode: p.modeName,
      target: p.target || '', lastPush: p.lastPush || null, note: p.note || '' };
  });
  list.push({ key: 'none', name: '不推送', connected: true, mode: '不发送', target: '', lastPush: null,
    note: '只生成汇报内容，不向任何平台发送。' });
  return list;
}

function freqText(r) {
  if (r.freq === 'onComplete') return '任务完成后立即';
  if (r.freq === 'onChange') return 'ASIN 发生变动时立即';
  if (r.freq === 'multi') return '每日 ' + arr(r.times).join('、') + '（一天 ' + arr(r.times).length + ' 次）';
  if (r.freq === 'monthly') return '每月 ' + (r.monthday || 1) + ' 日 ' + r.time;
  if (r.freq === 'weekly') {
    const days = arr(r.weekdays && r.weekdays.length ? r.weekdays : [r.weekday]);
    return '每周' + days.map(function (d) { return profiles.WEEK_LABEL[d] || ''; }).join('、') + ' ' + r.time;
  }
  return '每日 ' + r.time;
}

function reportPreview(a, r, chs) {
  const ch = arr(chs).find(function (c) { return c.key === r.channel; });
  const count = profiles.CONTENTS.filter(function (c) { return r.contents[c.key]; }).length;
  if (!ch || r.channel === 'none') {
    return a.name + ' 当前不向外部推送，汇报只保存在工作台内（包含 ' + count + ' 类内容，' + freqText(r) + '生成）。';
  }
  if (!ch.connected) {
    return a.name + ' 计划在 ' + freqText(r) + ' 向' + ch.name + '推送，但该渠道尚未在「模型连接器配置」中验证连接，保存后不会真实发送。';
  }
  const target = r.target ? '「' + r.target + '」' : '（尚未指定接收对象）';
  return a.name + ' 将于 ' + freqText(r) + ' 通过' + ch.name + '向' + target + '发送工作汇报，包含 ' + count + ' 类内容。' +
    (r.instantAlert ? '发现异常时立即推送。' : '');
}

/* ---------------- 运行日志 ---------------- */
function matchAgent(agentKey, ids) {
  const keys = keysOf(agentKey);
  return ids.some(function (id) { return id && keys.indexOf(String(id)) >= 0; });
}

function stepRows(t) {
  return arr(t.steps).map(function (st, i) {
    return { index: i, label: st.label || ('步骤 ' + (i + 1)), tool: st.tool || '',
      status: st.status || 'pending', summary: st.summary || '', error: st.error || '',
      durationMs: st.durationMs || 0, cost: st.cost || 0, write: !!st.write };
  });
}

function logFromAgentTask(s, t, a) {
  const steps = stepRows(t);
  const failed = steps.filter(function (x) { return x.status === 'failed'; });
  const done = steps.filter(function (x) { return x.status === 'done'; });
  let result = '成功', tone = 'green';
  if (t.status === 'failed') { result = '失败'; tone = 'red'; }
  else if (t.status === 'awaiting_approval') { result = '等待人工确认'; tone = 'orange'; }
  else if (t.status === 'running') { result = '执行中'; tone = 'blue'; }
  else if (t.status === 'paused') { result = '已暂停'; tone = 'gray'; }
  else if (t.status === 'cancelled') { result = '已取消'; tone = 'gray'; }
  else if (failed.length) { result = '部分完成'; tone = 'orange'; }
  else if (!steps.length) { result = '无执行步骤'; tone = 'gray'; }

  const push = pushOf(s, t.id, a.key, t.updatedAt || t.createdAt);
  const arts = arr(s.agentArtifacts).filter(function (x) { return x.taskId === t.id; });
  const approval = t.approval ? {
    label: t.approval.label || '待确认步骤', tool: t.approval.tool || '',
    reason: t.approval.reason || '', stepIndex: t.approval.stepIndex
  } : null;
  let triggerSrc = '你发起的任务';
  if (t.automationId) {
    const rule = arr(s.agentAutomations).find(function (r) { return r.id === t.automationId; });
    triggerSrc = '规则「' + ((rule && rule.name) || '自动化规则') + '」';
  }

  return {
    id: t.id, at: t.updatedAt || t.createdAt,
    title: t.title || t.question || 'Agent 任务',
    trigger: t.automationId ? '自动化' : (t.trigger === 'automation' ? '自动化' : '人工'),
    triggerSrc: triggerSrc,
    result: result, tone: tone,
    push: push,
    detail: {
      input: t.question || '',
      intent: (t.intent && t.intent.label) || '',
      steps: steps, doneSteps: done.length, totalSteps: steps.length,
      tools: steps.map(function (x) { return x.tool; }).filter(function (x, i, list) { return x && list.indexOf(x) === i; }),
      output: t.answer || '',
      artifacts: arts.map(function (x) { return { id: x.id, title: x.title, at: x.at }; }),
      failure: failed.map(function (x) { return x.label + '：' + (x.error || x.summary || '失败'); }).join('；') || (t.error || ''),
      approval: approval,
      retryable: failed.map(function (x) { return x.index; }),
      honestNote: steps.length ? '' : '该任务没有记录执行步骤，不能推断执行结果。'
    }
  };
}

function pushOf(s, taskId, agentKey, at) {
  const msgs = arr(s.officeMessages);
  /* 只认能对上的记录：优先 taskId，其次同一 Agent 且时间相差 10 分钟内；
     绝不把「这个 Agent 曾经推送过」当成「这次任务推送成功」 */
  const hit = (taskId && msgs.find(function (m) { return m.taskId === taskId || m.refId === taskId; })) ||
    (at && msgs.find(function (m) {
      if (!m.agentKey || !matchAgent(agentKey, [m.agentKey])) return false;
      const dt = Math.abs(new Date(m.at).getTime() - new Date(at).getTime());
      return dt <= 10 * 60 * 1000;
    }));
  if (!hit) return { status: '未推送', tone: 'gray', at: null, channel: '', error: '' };
  return {
    status: hit.ok ? (hit.status || '平台已接受') : '发送失败',
    tone: hit.ok ? 'green' : 'red', at: hit.at, channel: hit.platform || hit.connectionKey || '',
    error: hit.error || hit.errmsg || ''
  };
}

function buildLogs(s, a, limit) {
  const rows = [];
  arr(s.agentTasks).forEach(function (t) {
    const own = matchAgent(a.key, [t.agentId, t.view]);
    if (!a.isChief && !own) return;
    rows.push(logFromAgentTask(s, t, a));
  });
  arr(s.tasks).forEach(function (t) {
    if (t.kind === 'agent') return;
    const own = matchAgent(a.key, [t.agentKey, t.agentId, t.view]);
    if (!a.isChief && !own) return;
    const push = pushOf(s, t.id, a.key, t.updatedAt || t.createdAt);
    rows.push({
      id: t.id, at: t.updatedAt || t.createdAt, title: t.title || '运营任务',
      trigger: t.source === 'cron' ? '自动化' : (t.source === 'auto_risk' ? '风险触发' : '人工'),
      triggerSrc: t.source === 'cron' ? '定时规则' : (t.source === 'auto_risk' ? '风险预警' : '人工创建'),
      result: t.status === 'done' ? '成功' : (t.status === 'failed' ? '失败' : (t.status === 'ignored' ? '已忽略' : '进行中')),
      tone: t.status === 'done' ? 'green' : (t.status === 'failed' ? 'red' : 'blue'),
      push: push,
      detail: {
        input: t.desc || t.title || '', intent: '', steps: [], doneSteps: 0, totalSteps: 0, tools: [],
        output: t.result || '', artifacts: [], failure: t.status === 'failed' ? (t.result || '失败') : '',
        approval: null, retryable: [],
        honestNote: '该记录来自任务中心，没有 Agent 执行步骤明细。'
      }
    });
  });
  rows.sort(function (x, y) { return String(y.at || '').localeCompare(String(x.at || '')); });
  return rows.slice(0, limit || 40);
}

function logStats(rows, automations) {
  const d = today();
  const todayRows = rows.filter(function (r) { return String(r.at || '').slice(0, 10) === d; });
  const au = arr(automations).filter(function (r) { return r && r.id; });
  return {
    today: todayRows.length,
    done: todayRows.filter(function (r) { return r.result === '成功'; }).length,
    failed: todayRows.filter(function (r) { return r.result === '失败' || r.result === '部分完成'; }).length,
    waiting: rows.filter(function (r) { return r.result === '等待人工确认'; }).length,
    automations: au.length,
    automationsOn: au.filter(function (r) { return r.enabled; }).length,
    lastAt: rows.length ? rows[0].at : null,
    lastResult: rows.length ? rows[0].result : ''
  };
}

/* ---------------- 记忆 ---------------- */
function memoryFor(s, a) {
  const mine = arr(s.agentMemories).filter(function (m) { return matchAgent(a.key, [m.agentKey]); });
  const groups = MEMORY_TYPES.map(function (t) {
    return { key: t.key, name: t.name, desc: t.desc, rule: t.rule,
      rows: mine.filter(function (m) { return m.type === t.key; }).map(function (m) {
        return { id: m.id, title: m.title, content: m.content, source: m.source || '手工录入',
          confirmed: m.confirmed !== false, updatedAt: m.updatedAt };
      }) };
  });
  const total = groups.reduce(function (n, g) { return n + g.rows.length; }, 0);
  const pending = groups.reduce(function (n, g) {
    return n + g.rows.filter(function (r) { return !r.confirmed; }).length;
  }, 0);
  return {
    groups: groups, total: total, pending: pending,
    kbDocs: arr(s.kbDocs).length,
    rule: '只有人工确认过的记忆才会进入 Agent 的长期判断；未确认的经验仅作建议展示，不会写成公司规则。任务上下文 72 小时后自动失效。'
  };
}

/* ---------------- DeepSeek 模型可用性（每个 Agent 能不能真的调模型） ---------------- */
/* 判断依据只有三条：这条 DeepSeek 连接是否填了 Key、是否启用、是否真实测试通过。
 * 未测试成功的模型不算「可用」，因为供应商可能在测试时才返回余额不足 / Key 失效。 */
function deepseekStatus() {
  let models = [];
  try { models = arr(connectors.view().models); } catch (e) { models = []; }
  const list = models.filter(function (m) {
    return m.provider === 'deepseek' || /deepseek/i.test(String(m.endpoint || '')) || /deepseek/i.test(String(m.model || ''));
  });
  const pick = list.find(function (m) { return m.isDefault; }) ||
    list.find(function (m) { return m.enabled && m.configured; }) || list[0] || null;
  if (!pick) {
    return { found: false, usable: false, reason: '「模型连接器配置」里没有 DeepSeek 连接',
      hint: '到「模型连接器配置 → 大模型 API」添加 DeepSeek，只填 API Key 即可。' };
  }
  const st = String(pick.status || '');
  const configured = !!pick.configured;
  const enabled = pick.enabled !== false;
  let reason = '';
  if (!configured) reason = 'DeepSeek 未填写 API Key';
  else if (!enabled) reason = 'DeepSeek 连接已停用';
  else if (st === 'available') reason = '';
  else if (st === 'unauthorized') reason = 'DeepSeek 授权失效（Key 无效或被删除）';
  else if (st === 'quota') reason = 'DeepSeek 额度不足，供应商拒绝请求';
  else if (st === 'failed' || st === 'error') reason = 'DeepSeek 连接失败：' + String(pick.lastError || '未知原因').slice(0, 120);
  else reason = 'DeepSeek 已配置但尚未测试通过';
  const usable = configured && enabled && st === 'available';
  return {
    found: true, usable: usable, id: pick.id, name: pick.name, model: pick.model,
    endpoint: pick.endpoint, apiType: pick.apiType, configured: configured, enabled: enabled,
    status: st, statusLabel: pick.statusLabel || (usable ? '可用' : '未就绪'),
    lastError: String(pick.lastError || ''), lastTestAt: pick.lastTestAt || null,
    reason: reason || 'DeepSeek 已通过真实测试，可直接调用',
    hint: usable ? '' : '到「模型连接器配置」补 Key 或点「测试连接」，也可以在这里直接测试。'
  };
}

function agentModelRows(cat, ds) {
  return AGENTS.map(function (a) {
    const s = store.load();
    const b = ensureBinding(s, a.key, cat);
    const rows = b.skills.map(function (id) { return cat.find(function (x) { return x.id === id; }); }).filter(Boolean);
    const need = rows.filter(function (x) { return x.requiresModel; });
    const missing = rows.filter(function (x) {
      return arr(x.deps).some(function (d) { return b.tools.indexOf(d.id) < 0; });
    });
    let verdict, tone, note;
    /* 对话本身就是大模型能力：agent.chat 未配置模型时直接报「大模型未配置」，
     * 所以哪怕绑定的技能全是规则工具，也不能标成「不依赖模型」。 */
    if (ds.usable) {
      verdict = '可用';
      tone = 'green';
      note = need.length
        ? '对话可用；另有 ' + need.length + ' 个技能需要模型，DeepSeek 已通过真实测试。'
        : '对话可用；已绑定的 ' + rows.length + ' 个技能是规则 / 数据工具，不额外消耗模型额度。';
    } else {
      verdict = '不可用';
      tone = 'red';
      note = ds.reason + (need.length ? '；' + need.length + ' 个技能也需要模型' : '；对话会直接提示模型未配置');
    }
    return {
      key: a.key, name: a.name, short: a.short, icon: a.icon, tone: a.tone,
      skills: rows.length, needModel: need.length,
      modelSkills: need.map(function (x) { return x.name; }).slice(0, 4),
      missingDeps: missing.length,
      verdict: verdict, verdictTone: tone, note: note
    };
  });
}

/* 真实测试 DeepSeek：只有用户点按钮才发请求，不自动消耗额度 */
async function checkModels(p) {
  p = p || {};
  const before = deepseekStatus();
  let test = null;
  if (p.test) {
    if (!before.found) return { ok: false, error: '没有可测试的 DeepSeek 连接' };
    if (!before.configured) return { ok: false, error: 'DeepSeek 还没填 API Key，请先到「模型连接器配置」填写' };
    const r = await connectors.testModel({ id: before.id, apiKey: p.apiKey || '', actor: p._actor || '' });
    test = { ok: !!r.ok, message: r.message || r.error || '', errorCode: r.errorCode || null };
  }
  const ds = deepseekStatus();
  const cat = skillCatalog();
  return { ok: true, deepseek: ds, agents: agentModelRows(cat, ds), test: test,
    note: '只把「填了 Key + 启用 + 真实测试通过」算作可用；未测试不算可用，避免把余额不足当成配置正确。' };
}


/* ---------------- 每个 Agent 用哪个模型 ----------------
 * 这件事以前被做成一张「7 个 Agent × DeepSeek 可用性」的大表，信息量大但没有决策价值：
 * 用户真正要管的只有一件事——这个 Agent 现在用哪个模型，要不要换。
 * 所以这里只做两件事：给出当前模型，允许单独给这个 Agent 指定另一个已配置的模型。
 */
function modelOptions() {
  let rows = [];
  try { rows = arr(connectors.view().models); } catch (e) { rows = []; }
  return rows.map(function (m) {
    const apiType = String(m.apiType || 'openai');
    const openai = apiType === 'openai';
    const configured = !!m.configured;
    const enabled = m.enabled !== false;
    const usable = configured && enabled && m.status === 'available';
    let note = '';
    if (!openai) note = '该连接的协议是 ' + apiType + '，Agent 对话暂不支持';
    else if (!configured) note = '还没填 API Key';
    else if (!enabled) note = '连接已停用';
    else if (!usable) note = '尚未测试通过，建议先测试连接';
    return {
      id: m.id, name: m.name, provider: m.provider, providerName: m.providerName || m.provider,
      model: m.model, endpoint: m.endpoint, apiType: apiType,
      configured: configured, enabled: enabled, usable: usable,
      status: m.status, statusLabel: m.statusLabel || '未测试', isDefault: !!m.isDefault,
      selectable: openai && configured && enabled, note: note
    };
  });
}

function agentModel(binding) {
  const opts = modelOptions();
  const want = String((binding && binding.modelId) || '');
  const bound = want ? opts.find(function (x) { return x.id === want; }) : null;
  const fallback = opts.find(function (x) { return x.isDefault && x.selectable; }) ||
    opts.find(function (x) { return x.selectable; }) || opts[0] || null;
  const m = bound || fallback;
  let note;
  if (bound) note = '只对这个 Agent 生效；其它 Agent 仍用各自指定的模型。';
  else if (want) note = '原来指定的模型已不存在，当前跟随全局默认模型。';
  else note = '跟随「模型连接器配置」里的全局默认模型；也可以单独给这个 Agent 指定一个。';
  return {
    id: m ? m.id : '', name: m ? m.name : '', provider: m ? m.provider : '',
    providerName: m ? m.providerName : '', model: m ? m.model : '', endpoint: m ? m.endpoint : '',
    status: m ? m.status : 'unconfigured', statusLabel: m ? m.statusLabel : '未配置',
    configured: !!(m && m.configured), usable: !!(m && m.usable),
    isDefault: !!(m && m.isDefault), source: bound ? 'agent' : (m ? 'global' : 'none'),
    note: note, options: opts
  };
}

/* 对话时实际要用的模型配置；返回 null 表示跟随全局运行时模型 */
function modelRuntime(key) {
  const k = String(key || '');
  if (!isAgentKey(k)) return null;
  const b = ensureBinding(store.load(), k, skillCatalog());
  if (!b.modelId) return null;
  const cfg = connectors.modelRuntime(b.modelId);
  return cfg ? cfg : null;
}

/* 测试这个 Agent 实际使用的模型（用户点按钮才发请求） */
async function testAgentModel(p) {
  p = p || {};
  const key = isAgentKey(String(p.agentKey || '')) ? String(p.agentKey) : 'chief';
  const m = agentModel(ensureBinding(store.load(), key, skillCatalog()));
  if (!m.id) return { ok: false, error: '还没有可测试的模型，请先到「模型连接器配置」连接一个' };
  if (!m.configured) return { ok: false, error: '「' + (m.name || '该模型') + '」还没填 API Key' };
  const r = await connectors.testModel({ id: m.id, actor: p._actor || '' });
  return { ok: !!r.ok, message: r.message || r.error || '', errorCode: r.errorCode || null,
    model: agentModel(ensureBinding(store.load(), key, skillCatalog())) };
}

/* ---------------- 主视图 ---------------- */
function view(p) {
  p = p || {};
  const s = ensure();
  const selected = isAgentKey(p.agent) ? p.agent : 'chief';
  const a = agentByKey(selected);
  const cat = skillCatalog();
  const binding = ensureBinding(store.load(), selected, cat);

  /* 每次绑定读取最新的 store，避免 ensureBinding 保存后被旧对象覆盖 */
  const s2 = store.load();
  const idx = toolIndex(s2, cat);
  const modelAvail = connectors.view().models.filter(function (m) { return m.enabled && m.configured && m.status === 'available'; });
  const auth = function (id) {
    const t = idx.byId[id] || idx.byName[id] || {};
    return binding.tools.indexOf(id) >= 0 || binding.tools.indexOf(t.id) >= 0 || binding.tools.indexOf(t.key) >= 0;
  };
  const ctx = { s: s2, idx: idx, authorized: auth, modelOk: modelAvail.length > 0 };

  const boundSkills = binding.skills.map(function (id) {
    const sk = cat.find(function (x) { return x.id === id; });
    return sk ? skillRow(sk, ctx) : null;
  }).filter(Boolean);

  const boundWorkflows = binding.workflows.map(function (id) {
    const sk = cat.find(function (x) { return x.id === id; });
    if (!sk) return null;
    const row = skillRow(sk, ctx);
    row.bound = true;
    return row;
  }).filter(Boolean);

  const tools = idx.list.map(function (t) {
    return Object.assign({}, t, {
      authorized: binding.tools.indexOf(t.id) >= 0 || binding.tools.indexOf(t.key) >= 0,
      available: t.type === 'builtin' ? true : t.status === 'connected'
    });
  });

  const automations = arr(s2.agentAutomations).filter(function (r) { return r.agentKey === selected; }).map(function (r) {
    const nx = nextRun(r);
    const skill = cat.find(function (x) { return x.id === r.skillId; });
    const pushName = (PUSH_CHANNELS.find(function (x) { return x.key === r.pushChannel; }) || {}).name || '不推送';
    const pushOnName = (PUSH_ON.find(function (x) { return x.key === r.pushOn; }) || {}).name || '';
    return Object.assign({}, r, {
      triggerName: triggerLabel(r), nextRun: nx.text, nextRunAt: nx.at,
      skillName: skill ? skill.name : '', scopeName: (SCOPES.find(function (x) { return x.key === r.scope; }) || {}).name || '',
      pushName: pushName, pushOnName: pushOnName,
      resultTone: r.lastStatus === 'done' ? 'green' : (r.lastStatus === 'failed' ? 'red' : 'gray')
    });
  });

  const chs = channels();
  const report = reportFor(s2, a);
  const reportRow = s2.agentReports.find(function (x) { return x.agentKey === selected; });
  const logs = buildLogs(s2, a, 40);
  const stats = logStats(logs, automations);
  const memory = memoryFor(s2, a);
  const ds = deepseekStatus();

  const summaries = AGENTS.map(function (x) {
    if (x.key === selected) {
      return { key: x.key, name: x.name, short: x.short, icon: x.icon, tone: x.tone, role: x.role, isChief: !!x.isChief,
        skills: boundSkills.length, missing: boundSkills.filter(function (k) { return k.missing; }).length,
        automations: automations.length, automationsOn: automations.filter(function (r) { return r.enabled; }).length,
        lastAt: stats.lastAt, lastResult: stats.lastResult, memory: memory.total };
    }
    const b = ensureBinding(store.load(), x.key, cat);
    const s3 = store.load();
    const sk = b.skills.map(function (id) { return cat.find(function (c) { return c.id === id; }); }).filter(Boolean);
    const ctx2 = { s: s3, idx: idx, authorized: function (id) {
      const t = idx.byId[id] || idx.byName[id] || {};
      return b.tools.indexOf(id) >= 0 || b.tools.indexOf(t.id) >= 0 || b.tools.indexOf(t.key) >= 0;
    }, modelOk: ctx.modelOk };
    const rows = sk.map(function (c) { return skillRow(c, ctx2); });
    const au = arr(s3.agentAutomations).filter(function (r) { return r.agentKey === x.key; });
    const lg = buildLogs(s3, x, 1);
    return { key: x.key, name: x.name, short: x.short, icon: x.icon, tone: x.tone, role: x.role, isChief: !!x.isChief,
      skills: rows.length, missing: rows.filter(function (k) { return k.missing; }).length,
      automations: au.length, automationsOn: au.filter(function (r) { return r.enabled; }).length,
      lastAt: lg.length ? lg[0].at : null, lastResult: lg.length ? lg[0].result : '',
      memory: memoryFor(s3, x).total };
  });

  return {
    ok: true,
    title: 'Agent 管理中心',
    subtitle: '管理每个 AI 助手负责什么、什么时候工作、用什么能力、记住什么、向谁汇报，以及实际执行结果。',
    selected: selected,
    agents: summaries,
    agent: {
      key: a.key, name: a.name, short: a.short, icon: a.icon, tone: a.tone, role: a.role, scope: a.scope,
      desc: a.desc, isChief: !!a.isChief, views: a.views,
      agentId: a.agentId, version: a.version, market: a.market, publisher: PUBLISHER
    },
    usage: a.usage || null,
    /* 只要一件事：这个 Agent 现在用什么模型，能不能换 */
    model: agentModel(binding),
    tabs: [
      { key: 'automation', name: '自动化工作' },
      { key: 'capability', name: 'Agent 技能与工具' },
      { key: 'report', name: '消息与汇报' },
      { key: 'memory', name: '记忆与知识' },
      { key: 'logs', name: '运行日志' }
    ],
    skills: boundSkills,
    workflows: boundWorkflows,
    catalog: cat.filter(function (x) { return binding.skills.indexOf(x.id) < 0 && binding.workflows.indexOf(x.id) < 0; })
      .map(function (x) { return { id: x.id, name: x.name, type: x.type, version: x.version, description: x.description,
        category: x.category, group: x.group, requiresModel: x.requiresModel, source: x.source }; }),
    tools: tools,
    toolSummary: {
      total: tools.length,
      builtin: tools.filter(function (t) { return t.type === 'builtin'; }).length,
      mcp: tools.filter(function (t) { return t.type === 'mcp'; }).length,
      authorized: tools.filter(function (t) { return t.authorized; }).length,
      mcpDisconnected: tools.filter(function (t) { return t.type === 'mcp' && t.status !== 'connected'; }).length
    },
    automations: automations,
    report: Object.assign({}, report, { preview: reportPreview(a, report, chs), freqText: freqText(report),
      channelConnected: !!(chs.find(function (c) { return c.key === report.channel; }) || {}).connected,
      updatedAt: reportRow ? reportRow.updatedAt : null }),
    channels: chs,
    contents: profiles.CONTENTS,
    triggers: TRIGGERS,
    scopes: SCOPES,
    conditions: CONDITIONS,
    reportFreq: REPORT_FREQ,
    pushChannels: PUSH_CHANNELS,
    pushOn: PUSH_ON,
    memory: memory,
    memoryTypes: MEMORY_TYPES,
    memoryContents: profiles.CONTENTS,
    logs: logs,
    stats: stats,
    depsMissing: boundSkills.filter(function (k) { return k.missing; }).length,
    modelAvailable: modelAvail.length,
    modelNote: modelAvail.length ? ('已启用 ' + modelAvail.length + ' 个可用模型') : '尚无通过测试的模型，依赖模型的 Skill 会标注「待配置模型」',
    models: { deepseek: ds, agents: agentModelRows(cat, ds) },
    schedulerNote: '服务常驻时：定时日报按「消息与汇报」配置的时间自动推送真实日报；自动化规则可在到点时用「立即运行」执行。服务关闭期间不会自动执行，也不会补发。',
    note: '能力来自 AI 应用中心与模型连接器；本页只做绑定与编排，不重复配置 API Key，也不虚构执行结果。'
  };
}

/* ---------------- 绑定保存 ---------------- */
function saveBinding(p) {
  p = p || {};
  const key = String(p.agentKey || '');
  if (!isAgentKey(key)) return { ok: false, error: '未知 Agent' };
  const cat = skillCatalog();
  const s = ensure();
  const binding = ensureBinding(s, key, cat);
  const validIds = cat.map(function (x) { return x.id; });
  const pick = function (list) {
    return arr(list).filter(function (id, i, all) { return validIds.indexOf(id) >= 0 && all.indexOf(id) === i; });
  };
  if (p.skills !== undefined) binding.skills = pick(p.skills);
  if (p.workflows !== undefined) binding.workflows = pick(p.workflows);
  if (p.tools !== undefined) {
    const idx = toolIndex(s);
    binding.tools = arr(p.tools).filter(function (id, i, all) {
      return (idx.byId[id] || idx.byName[id]) && all.indexOf(id) === i;
    });
  }
  if (p.modelId !== undefined) {
    const want = String(p.modelId || '');
    if (!want) {
      binding.modelId = '';
    } else {
      const opt = modelOptions().find(function (x) { return x.id === want; });
      if (!opt) return { ok: false, error: '找不到这个模型连接，请刷新后重试' };
      if (!opt.selectable) return { ok: false, error: '「' + (opt.name || want) + '」现在不能指定：' + opt.note };
      binding.modelId = want;
    }
  }
  /* 用户显式改过绑定后，不再回补默认技能：
     否则「清空技能」会被 ensureBinding 的默认集合立刻补回去，用户的操作等于没生效。 */
  if (p.skills !== undefined) binding.seeded = false;
  binding.updatedAt = now();
  store.save(s);

  /* 保存后立刻给出依赖结论，前端据此提示，不静默失败 */
  const v = view({ agent: key });
  const bad = v.skills.filter(function (x) { return x.missing; });
  return {
    ok: true, binding: { agentKey: key, skills: binding.skills, workflows: binding.workflows,
      tools: binding.tools, modelId: binding.modelId },
    model: v.model,
    missing: bad.map(function (x) { return { name: x.name, note: x.note }; }),
    note: bad.length ? ('已保存，但 ' + bad.length + ' 个 Skill 缺少依赖，运行时会被拦住') : '已保存，全部依赖满足'
  };
}

/* 依赖校验（不发请求、不执行收费工具） */
function checkDeps(p) {
  p = p || {};
  const key = String(p.agentKey || p.agent || '');
  if (!isAgentKey(key)) return { ok: false, error: '未知 Agent' };
  const v = view({ agent: key });
  const rows = v.skills.map(function (x) {
    return { id: x.id, name: x.name, status: x.status, tone: x.tone, missing: x.missing, note: x.note };
  });
  return { ok: true, rows: rows,
    summary: { total: rows.length, bad: rows.filter(function (r) { return r.missing; }).length },
    note: '只做依赖与授权校验，不执行 Skill 本身，因此不会产生 MCP 费用；真实运行请在 AI 应用中心测试。' };
}

/* ---------------- 自动化规则 CRUD ---------------- */
function saveAutomation(p) {
  p = p || {};
  const key = String(p.agentKey || '');
  if (!isAgentKey(key)) return { ok: false, error: '未知 Agent' };
  const draft = normalizeRule(p, key);
  if (!draft.name) return { ok: false, error: '请填写任务名称' };
  if (!draft.prompt) return { ok: false, error: '请填写执行内容（Agent 会按这段指令真实执行）' };
  if (draft.trigger === 'condition') {
    if (draft.condition.value === null) return { ok: false, error: '条件阈值必须是数字' };
    if (!draft.condition.metric) return { ok: false, error: '请选择条件指标' };
  }
  if (draft.skillId) {
    const cat = skillCatalog();
    if (!cat.some(function (x) { return x.id === draft.skillId; })) return { ok: false, error: '关联的 Skill 不存在或尚不可执行' };
  }
  if (draft.pushChannel !== 'none') {
    const chk = pushChannelReady(draft.pushChannel);
    if (!chk.ok) return chk;
  }
  const s = ensure();
  let row;
  if (p.id) {
    row = s.agentAutomations.find(function (r) { return r.id === p.id; });
    if (!row) return { ok: false, error: '规则不存在' };
    if (row.agentKey !== key) return { ok: false, error: '不能把规则移动到其他 Agent，请在新 Agent 下新建' };
    Object.assign(row, draft, { updatedAt: now() });
  } else {
    row = Object.assign({ id: U.id('auto'), createdAt: now(), updatedAt: now(),
      lastRunAt: null, lastStatus: null, lastResult: '' }, draft);
    s.agentAutomations.unshift(row);
  }
  store.save(s);
  const nx = nextRun(row);
  return { ok: true, automation: Object.assign({}, row, { triggerName: triggerLabel(row), nextRun: nx.text }),
    note: '规则已保存；到点自动触发需要常驻调度器，当前请用「立即运行」执行。' };
}

function toggleAutomation(p) {
  p = p || {};
  const s = ensure();
  const row = s.agentAutomations.find(function (r) { return r.id === p.id; });
  if (!row) return { ok: false, error: '规则不存在' };
  row.enabled = p.enabled === undefined ? !row.enabled : !!p.enabled;
  row.updatedAt = now();
  store.save(s);
  return { ok: true, enabled: row.enabled, note: row.enabled ? '已启用（到点仍不自动触发）' : '已暂停' };
}

function removeAutomation(p) {
  p = p || {};
  const s = ensure();
  const row = s.agentAutomations.find(function (r) { return r.id === p.id; });
  if (!row) return { ok: false, error: '规则不存在' };
  s.agentAutomations = s.agentAutomations.filter(function (r) { return r.id !== p.id; });
  store.save(s);
  return { ok: true, removed: p.id };
}

function duplicateAutomation(p) {
  p = p || {};
  const s = ensure();
  const row = s.agentAutomations.find(function (r) { return r.id === p.id; });
  if (!row) return { ok: false, error: '规则不存在' };
  const copy = Object.assign({}, row, {
    id: U.id('auto'), name: row.name + '（副本）', enabled: false,
    createdAt: now(), updatedAt: now(), lastRunAt: null, lastStatus: null, lastResult: ''
  });
  s.agentAutomations.unshift(copy);
  store.save(s);
  return { ok: true, automation: copy, note: '副本默认暂停，确认时间与内容后再启用。' };
}

/* 立即运行：真实创建 Agent 任务并逐步执行；需要审批的步骤会停下等待人工确认 */
async function runAutomation(p) {
  p = p || {};
  const s = ensure();
  const row = s.agentAutomations.find(function (r) { return r.id === p.id; });
  if (!row) return { ok: false, error: '规则不存在' };

  const created = agent.taskCreate({ question: row.prompt || row.name, agentId: row.agentKey, actor: p._actor });
  if (!created.ok) return created;
  const taskId = created.task.id;

  /* 标记来源：哪条规则、哪个 Agent、自动化触发 */
  const s2 = store.load();
  const t = arr(s2.agentTasks).find(function (x) { return x.id === taskId; });
  if (t) {
    t.automationId = row.id;
    t.agentId = row.agentKey;
    t.trigger = 'automation';
    t.title = row.name;
    store.save(s2);
  }

  let paused = false, err = '';
  const steps = arr(created.task.steps);
  for (let i = 0; i < steps.length; i++) {
    const r = await agent.taskStep({ taskId: taskId, index: i });
    if (r && r.awaitingApproval) { paused = true; break; }
    if (r && r.ok === false) { err = r.error || '执行失败'; break; }
  }
  const final = agent.taskGet(taskId);
  const status = paused ? 'awaiting_approval' : ((final.task && final.task.status) || 'failed');

  const s3 = store.load();
  const r3 = arr(s3.agentAutomations).find(function (x) { return x.id === row.id; });
  if (r3) {
    r3.lastRunAt = now();
    r3.lastStatus = status;
    r3.lastResult = paused ? '等待人工确认' : (status === 'done' ? '成功' : (status === 'failed' ? '失败' : status));
    store.save(s3);
  }

  return {
    ok: true, task: final.task, pausedForApproval: paused, error: err,
    note: paused ? '执行到需要授权的步骤，已停下等待你确认；确认后可在任务中心继续。'
      : (status === 'done' ? '执行完成，已写入运行日志。' : '执行结束，状态：' + status)
  };
}

/* ---------------- 汇报保存 ---------------- */
function saveReport(p) {
  p = p || {};
  const key = String(p.agentKey || '');
  const a = agentByKey(key);
  if (!a) return { ok: false, error: '未知 Agent' };
  const s = ensure();
  const chs = channels();
  const rawCh = (p.report && (p.report.channel !== undefined ? p.report.channel : p.report.office)) || 'feishu';
  if (!chs.some(function (c) { return c.key === rawCh; })) {
    return { ok: false, error: '未知消息渠道：' + rawCh + '（只能选已接入的办公软件或不推送）' };
  }
  const prevRow = s.agentReports.find(function (x) { return x.agentKey === key; });
  const prev = (prevRow && prevRow.report) || {};
  const r = normalizeReport(a, p.report);
  /* 表单不回传发送时间戳：保存配置不能清掉已发送记录，否则当天会重复推送 */
  r.lastSentAt = prev.lastSentAt || null;
  r.lastAutoSentAt = prev.lastAutoSentAt || null;
  r.autoSentSlots = Array.isArray(prev.autoSentSlots) ? prev.autoSentSlots.slice(-40) : [];
  r.lastStatus = prev.lastStatus || null;
  r.lastError = prev.lastError || '';
  const ch = chs.find(function (c) { return c.key === r.channel; });
  if (!ch) return { ok: false, error: '未知消息渠道' };
  if (r.channel !== 'none' && !ch.connected) {
    /* 允许保存配置，但明确告知不会真实发送，避免用户以为已生效 */
    r.lastStatus = 'channel_not_connected';
  } else if (r.lastStatus === 'channel_not_connected') {
    /* 渠道后来连上了：清掉旧的「未连接」状态，别让页面一直误报 */
    r.lastStatus = null;
  }
  const row = { agentKey: key, report: r, updatedAt: now() };
  const i = s.agentReports.findIndex(function (x) { return x.agentKey === key; });
  if (i >= 0) s.agentReports[i] = row; else s.agentReports.push(row);
  store.save(s);
  return {
    ok: true, report: Object.assign({}, r, { preview: reportPreview(a, r, chs), freqText: freqText(r),
      channelConnected: !!ch.connected }),
    warning: r.channel !== 'none' && !ch.connected ? (ch.name + ' 尚未在模型连接器配置中验证连接，本次只保存配置，不会真实发送。') : '',
    note: '汇报时间与自动化执行时间是两件事：巡检可以 09:30 执行，日报 18:00 汇总发送。'
  };
}

/* ---------------- 记忆保存 ---------------- */
function saveMemory(p) {
  p = p || {};
  const key = String(p.agentKey || '');
  if (!isAgentKey(key)) return { ok: false, error: '未知 Agent' };
  const type = String(p.type || '');
  if (!MEMORY_TYPES.some(function (t) { return t.key === type; })) return { ok: false, error: '未知记忆类型' };
  const title = String(p.title || '').trim();
  if (!title) return { ok: false, error: '请填写记忆标题' };
  if (title.length > 120) return { ok: false, error: '标题请控制在 120 字内' };

  const s = ensure();
  const idx = s.agentMemories.findIndex(function (m) { return m.agentKey === key && m.id === p.id; });
  /* 经验类默认待确认：Agent 提议的判断不能自动变成公司规则 */
  const confirmed = type === 'experience' ? !!p.confirmed : true;
  const rec = {
    id: p.id || U.id('mem'), agentKey: key, type: type,
    title: title, content: String(p.content || '').slice(0, 2000),
    source: String(p.source || '手工录入').slice(0, 60),
    confirmed: confirmed, updatedAt: now()
  };
  if (idx >= 0) s.agentMemories[idx] = Object.assign(s.agentMemories[idx], rec);
  else s.agentMemories.push(rec);
  store.save(s);
  return { ok: true, memory: rec,
    note: type === 'experience' && !confirmed ? '已记录为「待确认」，确认后才会影响 Agent 判断。' : '已保存' };
}

function confirmMemory(p) {
  p = p || {};
  const s = ensure();
  const m = s.agentMemories.find(function (x) { return x.id === p.id; });
  if (!m) return { ok: false, error: '找不到该条记忆' };
  if (p.remove) {
    s.agentMemories = s.agentMemories.filter(function (x) { return x.id !== p.id; });
  } else if (p.disabled) {
    m.enabled = false;
    m.updatedAt = now();
  } else {
    m.confirmed = p.confirmed !== false;
    m.enabled = true;
    m.updatedAt = now();
  }
  store.save(s);
  return { ok: true };
}

module.exports = {
  AGENTS, MEMORY_TYPES, TRIGGERS, SCOPES, CONDITIONS, COLLECTIONS,
  REPORT_FREQ, PUSH_CHANNELS, PUSH_ON, pushChannelReady,
  view, saveBinding, checkDeps,
  saveAutomation, toggleAutomation, removeAutomation, duplicateAutomation, runAutomation,
  saveReport, saveMemory, confirmMemory,
  nextRun, triggerLabel, skillCatalog, deepseekStatus, agentModelRows, checkModels,
  modelOptions, agentModel, modelRuntime, testAgentModel
};
