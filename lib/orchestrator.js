/* AI 总司令 · 跨 Agent 调度中心
 *
 * 解决一个问题：总司令说"帮我开发一款日本站无线麦克风"，到底派给了谁、
 * 每个 Agent 回了什么、卡在哪、谁失败了——这些必须看得见，不能只藏在对话里。
 *
 * 设计：
 *  1) Orchestration（调度任务）是一个父任务，下面挂多个 SubTask（子任务）；
 *  2) 每个子任务绑定一个 Agent，真实执行时走 agent-chat.ask（该 Agent 自己的工具权限）；
 *  3) 子任务状态只有真实值：pending / running / done / failed / need_confirm；
 *  4) 不写假进度：进度 = 已完成子任务数 / 总数；
 *  5) 失败可单独重试，不影响其他已完成的子任务。
 */
'use strict';
const store = require('./store');
const U = require('./util');

function arr(x) { return Array.isArray(x) ? x : []; }
function s(x) { return x == null ? '' : String(x); }

/* 可被调度的 Agent（与 agent-hub 的 key 一致） */
const DISPATCHABLE = [
  { key: 'selection', name: '选品助手', role: '市场机会与利润测算' },
  { key: 'competitor-monitor', name: 'ASIN 竞品监控助手', role: '竞品与竞争影响' },
  { key: 'keyword-monitor', name: '关键词监控助手', role: '关键词与排名机会' },
  { key: 'inventory', name: '供应链助手', role: '库存与供应可行性' },
  { key: 'listing', name: 'Listing 生成专家', role: 'Listing 与素材生产' },
  { key: 'analytics', name: '广告优化助手', role: '广告与投放规划' },
  { key: 'monitor', name: '我的 ASIN 巡检', role: '异常巡检' }
];

/* 内置编排模板：用户说一句话，总司令按模板拆活。
   只定义「派给谁、问什么」，不预置任何结果。 */
const TEMPLATES = [
  {
    id: 'new-product',
    name: '新品开发',
    test: /新品|开发.*(产品|款)|上市|上架|做一?款|麦克风|音箱|充电宝/,
    build: function (q) {
      return [
        { agent: 'selection', task: '围绕「' + q + '」做选品分析：市场需求、竞争程度、价格带、利润空间，给出是否值得开发的判断与依据。' },
        { agent: 'competitor-monitor', task: '分析「' + q + '」相关的头部竞品：价格、评分、卖点、差评集中问题，指出可切入的差异点。' },
        { agent: 'keyword-monitor', task: '梳理「' + q + '」的关键词机会：核心词、长尾词、竞争度，指出 Listing 应覆盖的重点词。' },
        { agent: 'inventory', task: '评估「' + q + '」的供应链可行性与库存风险：采购、交付、备货节奏要注意什么。' },
        { agent: 'listing', task: '基于前面的分析与产品定位，给出「' + q + '」的 Listing 写作方向：标题结构与五点主张。' },
        { agent: 'analytics', task: '给出「' + q + '」上市初期的广告规划思路：主打词、预算节奏、ACoS 预期。' }
      ];
    }
  },
  {
    id: 'anomaly',
    name: '经营异常诊断',
    test: /异常|出问题|哪里不对|巡检|检查.*(店铺|今天|昨天)|诊断/,
    build: function (q) {
      return [
        { agent: 'monitor', task: '汇总当前监控商品的巡检异常，按影响程度排序。' },
        { agent: 'analytics', task: '检查广告表现是否有异常：花费、ACoS、无效流量。' },
        { agent: 'keyword-monitor', task: '检查关键词排名是否出现下跌异常。' },
        { agent: 'competitor-monitor', task: '检查竞品是否有明显的价格或 Listing 动作。' },
        { agent: 'inventory', task: '检查库存与断货风险。' }
      ];
    }
  },
  {
    id: 'listing-upgrade',
    name: 'Listing 优化',
    test: /listing.*(优化|改写|提升|转化)|优化.*listing|文案.*优化|提升转化/i,
    build: function (q) {
      return [
        { agent: 'listing', task: '诊断当前 Listing 的问题，给出具体改写方向。' },
        { agent: 'keyword-monitor', task: '指出 Listing 的关键词覆盖缺口，列出应补充的词。' },
        { agent: 'competitor-monitor', task: '对比头部竞品的 Listing 表达，指出我方差距。' }
      ];
    }
  }
];

function templateFor(q) {
  const text = s(q);
  return TEMPLATES.find(function (t) { return t.test.test(text); }) || null;
}

/* 创建调度任务（只拆任务，不执行——执行由前台显式触发，避免意外花钱） */
function create(p) {
  const question = s(p.question).trim();
  if (!question) return { ok: false, error: '请说明要做什么' };
  if (question.length > 500) return { ok: false, error: '需求请精简到 500 字内' };

  const tpl = templateFor(question);
  let plan;
  if (tpl) {
    plan = tpl.build(question);
  } else {
    /* 没有匹配模板时，交给总司令自己判断该派给谁（由前端调 agent.dispatch 逐条确认） */
    plan = [{ agent: 'chief', task: question, needPlan: true }];
  }

  const st = store.load();
  st.orchestrations = arr(st.orchestrations);
  const now = U.now();
  const row = {
    id: U.id('orc'), question: question,
    templateId: tpl ? tpl.id : 'custom',
    templateName: tpl ? tpl.name : '自定义需求',
    status: 'pending',
    createdAt: now, updatedAt: now,
    subtasks: plan.map(function (x, i) {
      const def = DISPATCHABLE.find(function (d) { return d.key === x.agent; }) || { key: x.agent, name: x.agent, role: '' };
      return {
        id: U.id('sub'), index: i,
        agentKey: def.key, agentName: def.name, agentRole: def.role,
        task: x.task, needPlan: !!x.needPlan,
        status: 'pending', answer: '', toolCalls: [], error: null,
        startedAt: null, endedAt: null, ms: 0
      };
    })
  };
  st.orchestrations.unshift(row);
  if (st.orchestrations.length > 50) st.orchestrations = st.orchestrations.slice(0, 50);
  store.save(st);
  return { ok: true, orchestration: row };
}

function find(st, id) {
  return arr(st.orchestrations).find(function (x) { return x.id === id; }) || null;
}

function list(limit) {
  const st = store.load();
  return { ok: true, orchestrations: arr(st.orchestrations).slice(0, Math.max(1, Math.min(Number(limit || 20), 50))) };
}

function get(id) {
  const st = store.load();
  const row = find(st, id);
  if (!row) return { ok: false, error: '调度任务不存在' };
  return { ok: true, orchestration: row };
}

/* 执行单个子任务：真实调用对应 Agent（它会用自己的工具权限去查/改数据） */
async function runSubtask(p) {
  const st = store.load();
  const orc = find(st, p.orchestrationId);
  if (!orc) return { ok: false, error: '调度任务不存在' };
  const sub = arr(orc.subtasks).find(function (x) { return x.id === p.subtaskId; });
  if (!sub) return { ok: false, error: '子任务不存在' };
  if (sub.status === 'running') return { ok: false, error: '该子任务正在执行中' };

  sub.status = 'running';
  sub.startedAt = U.now();
  sub.error = null;
  orc.updatedAt = U.now();
  store.save(st);

  const chat = require('./agent-chat');
  const t0 = Date.now();
  let result;
  try {
    result = await chat.ask({ view: sub.agentKey, question: sub.task, context: null });
  } catch (e) {
    result = { ok: false, error: e.message };
  }

  /* 重新读取，避免执行期间被别的请求覆盖 */
  const st2 = store.load();
  const orc2 = find(st2, p.orchestrationId);
  const sub2 = orc2 && arr(orc2.subtasks).find(function (x) { return x.id === p.subtaskId; });
  if (!sub2) return { ok: false, error: '子任务已不存在' };

  sub2.ms = Date.now() - t0;
  sub2.endedAt = U.now();
  if (result && result.ok) {
    sub2.status = 'done';
    sub2.answer = s(result.answer);
    sub2.toolCalls = arr(result.toolCalls).map(function (x) {
      return { tool: x.tool, name: x.name || x.tool, ok: !!x.ok, confirm: !!x.confirm };
    });
  } else {
    sub2.status = 'failed';
    sub2.error = s((result && result.error) || '执行失败');
  }

  /* 父任务状态：全部结束才算完成；有失败则部分失败 */
  const subs = arr(orc2.subtasks);
  const done = subs.filter(function (x) { return x.status === 'done'; }).length;
  const failed = subs.filter(function (x) { return x.status === 'failed'; }).length;
  const running = subs.filter(function (x) { return x.status === 'running'; }).length;
  if (running) orc2.status = 'running';
  else if (done + failed === subs.length) orc2.status = failed ? 'partial' : 'done';
  else orc2.status = 'running';
  orc2.updatedAt = U.now();
  store.save(st2);

  return { ok: true, subtask: sub2, orchestrationStatus: orc2.status };
}

/* 依次执行所有待执行子任务（前端点「全部执行」时用） */
async function runAll(p) {
  const st = store.load();
  const orc = find(st, p.orchestrationId);
  if (!orc) return { ok: false, error: '调度任务不存在' };
  const todo = arr(orc.subtasks).filter(function (x) {
    return x.status === 'pending' || x.status === 'failed';
  });
  const results = [];
  for (let i = 0; i < todo.length; i++) {
    const r = await runSubtask({ orchestrationId: p.orchestrationId, subtaskId: todo[i].id });
    results.push({ id: todo[i].id, ok: !!(r && r.ok), error: r && r.error });
  }
  const after = get(p.orchestrationId);
  return { ok: true, ran: results.length, results: results, orchestration: after.orchestration };
}

/* 汇总：把各子 Agent 的真实回答拼成一份可读总结（不重写内容，只做组织） */
function summary(id) {
  const r = get(id);
  if (!r.ok) return r;
  const orc = r.orchestration;
  const done = arr(orc.subtasks).filter(function (x) { return x.status === 'done'; });
  const failed = arr(orc.subtasks).filter(function (x) { return x.status === 'failed'; });
  return {
    ok: true,
    title: orc.templateName + '｜' + orc.question.slice(0, 40),
    total: arr(orc.subtasks).length,
    done: done.length,
    failed: failed.length,
    sections: done.map(function (x) {
      return { agent: x.agentName, answer: x.answer };
    }),
    failures: failed.map(function (x) {
      return { agent: x.agentName, error: x.error };
    })
  };
}

function remove(id) {
  const st = store.load();
  const before = arr(st.orchestrations).length;
  st.orchestrations = arr(st.orchestrations).filter(function (x) { return x.id !== id; });
  if (st.orchestrations.length === before) return { ok: false, error: '调度任务不存在' };
  store.save(st);
  return { ok: true };
}

module.exports = {
  DISPATCHABLE, TEMPLATES, create, list, get, runSubtask, runAll, summary, remove, templateFor
};
