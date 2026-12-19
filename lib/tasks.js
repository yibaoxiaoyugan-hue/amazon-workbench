/* 任务中心：把 Agent 任务、人工任务、定时任务统一成一个列表
 *
 * 为什么要合并：
 *   原型要求「今日待办」和「我的任务」不能是两份重复的数据。
 *   Agent 执行的任务、运营手工建的任务、定时触发的任务，本质都是"要有人做的事"，
 *   所以统一到 tasks 集合，用 source 区分来源，用 kind 区分由谁执行。
 *
 * 字段（对齐原型要求）：
 *   title 标题 / asin / shop / priority 优先级 / owner 负责人 / dueAt 截止时间
 *   source 来源 / status 状态 / result 处理结果 / riskId 关联风险事件
 *
 * 来源 source：auto_risk（自动风险）| agent（Agent 建议）| cron（定时任务）| manual（人工创建）| review（审核流程）| campaign（活动计划）
 */
'use strict';
const store = require('./store');
const U = require('./util');

function arr(x) { return Array.isArray(x) ? x : []; }
function num(x) { return (x === null || x === undefined || x === '') ? null : Number(x); }

const SOURCES = {
  auto_risk: { label: '自动风险', tone: 'red' },
  agent: { label: 'Agent 建议', tone: 'purple' },
  cron: { label: '定时任务', tone: 'blue' },
  manual: { label: '人工创建', tone: 'gray' },
  review: { label: '审核流程', tone: 'orange' },
  campaign: { label: '活动计划', tone: 'cyan' }
};
const STATUS = {
  todo: { label: '待处理', tone: 'orange' },
  doing: { label: '执行中', tone: 'blue' },
  review: { label: '待审核', tone: 'purple' },
  done: { label: '已完成', tone: 'green' },
  failed: { label: '执行失败', tone: 'red' },
  ignored: { label: '已忽略', tone: 'gray' }
};
const PRIORITY = {
  P1: { label: 'P1 紧急', tone: 'red', weight: 3 },
  P2: { label: 'P2 重要', tone: 'orange', weight: 2 },
  P3: { label: 'P3 一般', tone: 'blue', weight: 1 }
};

/* 把 agentTasks 映射成统一任务 */
function fromAgentTask(t) {
  const statusMap = {
    running: 'doing', paused: 'todo', awaiting_approval: 'review',
    done: 'done', failed: 'failed', cancelled: 'ignored'
  };
  const steps = arr(t.steps);
  const doneSteps = steps.filter(function (s) { return s.status === 'done'; }).length;
  return {
    id: t.id,
    kind: 'agent',
    source: 'agent',
    title: t.title || t.question || '未命名任务',
    desc: t.question || '',
    asin: (arr((t.scope || {}).asins)[0]) || '',
    site: (t.scope || {}).site || '',
    priority: 'P2',
    owner: t.owner || '',
    dueAt: t.dueAt || '',
    status: statusMap[t.status] || 'todo',
    rawStatus: t.status,
    progress: steps.length ? { done: doneSteps, total: steps.length } : null,
    result: t.status === 'done' ? (t.answer || '已完成') : '',
    error: t.error || '',
    createdAt: t.createdAt,
    updatedAt: t.updatedAt || t.createdAt,
    agentId: t.agentId || '',
    intent: (t.intent && t.intent.label) || '',
    view: t.view || '',
    editable: false
  };
}

/* 汇总所有任务 */
function allTasks(s) {
  const agent = arr(s.agentTasks).map(fromAgentTask);
  const manual = arr(s.tasks).map(function (t) {
    return Object.assign({ kind: 'manual', editable: true }, t, {
      status: STATUS[t.status] ? t.status : 'todo',
      source: SOURCES[t.source] ? t.source : 'manual'
    });
  });
  return agent.concat(manual);
}

/* 统计 */
function stats(list) {
  const by = {};
  Object.keys(STATUS).forEach(function (k) { by[k] = 0; });
  list.forEach(function (t) { by[t.status] = (by[t.status] || 0) + 1; });
  /* 逾期：有截止时间且已过、且未完成 */
  const now = Date.now();
  const overdue = list.filter(function (t) {
    return t.dueAt && t.status !== 'done' && t.status !== 'ignored' && new Date(t.dueAt).getTime() < now;
  }).length;
  const bySource = {};
  Object.keys(SOURCES).forEach(function (k) { bySource[k] = 0; });
  list.forEach(function (t) { bySource[t.source] = (bySource[t.source] || 0) + 1; });

  return {
    total: list.length,
    todo: by.todo, doing: by.doing, review: by.review, done: by.done,
    failed: by.failed, ignored: by.ignored,
    overdue: overdue,
    bySource: bySource,
    /* 「待我处理」= 待处理 + 执行中 + 待审核 */
    mine: by.todo + by.doing + by.review
  };
}

/* 列表视图 */
function view(p) {
  p = p || {};
  const s = store.load();
  let list = allTasks(s);

  const kw = String(p.q || '').trim().toLowerCase();
  if (kw) {
    list = list.filter(function (t) {
      return String(t.title + ' ' + (t.desc || '') + ' ' + (t.asin || '')).toLowerCase().indexOf(kw) >= 0;
    });
  }
  if (p.source) list = list.filter(function (t) { return t.source === p.source; });
  if (p.priority) list = list.filter(function (t) { return t.priority === p.priority; });
  if (p.owner) list = list.filter(function (t) { return (t.owner || '') === p.owner; });

  /* 排序：优先级高 → 逾期 → 创建时间新 */
  list.sort(function (a, b) {
    const wa = (PRIORITY[a.priority] || PRIORITY.P3).weight;
    const wb = (PRIORITY[b.priority] || PRIORITY.P3).weight;
    if (wa !== wb) return wb - wa;
    const oa = a.dueAt && a.status !== 'done' && new Date(a.dueAt).getTime() < Date.now() ? 1 : 0;
    const ob = b.dueAt && b.status !== 'done' && new Date(b.dueAt).getTime() < Date.now() ? 1 : 0;
    if (oa !== ob) return ob - oa;
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });

  /* 负责人选项：从任务里收集，不写死 */
  const owners = {};
  allTasks(s).forEach(function (t) { if (t.owner) owners[t.owner] = (owners[t.owner] || 0) + 1; });

  return {
    ok: true,
    generatedAt: U.now(),
    stats: stats(allTasks(s)),
    tasks: list,
    filter: { q: kw, source: p.source || '', priority: p.priority || '', owner: p.owner || '' },
    options: {
      sources: Object.keys(SOURCES).map(function (k) { return { key: k, label: SOURCES[k].label }; }),
      priorities: Object.keys(PRIORITY).map(function (k) { return { key: k, label: PRIORITY[k].label }; }),
      statusNames: Object.keys(STATUS).map(function (k) { return { key: k, label: STATUS[k].label }; }),
      owners: Object.keys(owners).map(function (k) { return { key: k, count: owners[k] }; })
    }
  };
}

/* 新建任务 */
function create(p) {
  p = p || {};
  const title = String(p.title || '').trim();
  if (!title) return { ok: false, error: '任务标题不能为空' };
  if (title.length > 120) return { ok: false, error: '标题过长，请控制在 120 字内' };

  const s = store.load();
  s.tasks = arr(s.tasks);
  const t = {
    id: U.id('task'),
    kind: 'manual',
    source: SOURCES[p.source] ? p.source : 'manual',
    title: title,
    desc: String(p.desc || '').slice(0, 500),
    asin: String(p.asin || ''),
    site: String(p.site || ''),
    shop: String(p.shop || ''),
    priority: PRIORITY[p.priority] ? p.priority : 'P2',
    owner: String(p.owner || ''),
    dueAt: String(p.dueAt || ''),
    status: 'todo',
    result: '',
    view: String(p.view || ''),
    riskId: String(p.riskId || ''),
    createdAt: U.now(),
    updatedAt: U.now()
  };
  s.tasks.unshift(t);
  store.save(s);
  return { ok: true, task: t };
}

/* 更新任务：改状态、指派、写结果 */
function update(p) {
  p = p || {};
  if (!p.id) return { ok: false, error: '缺少任务 ID' };
  const s = store.load();

  /* Agent 任务只能改状态与指派，不能改内容（它由执行链路生成） */
  const isAgent = p.id.indexOf('task_') === 0 || arr(s.agentTasks).some(function (x) { return x.id === p.id; });
  if (isAgent) {
    const at = arr(s.agentTasks).filter(function (x) { return x.id === p.id; })[0];
    if (!at) return { ok: false, error: '找不到该任务' };
    if (p.owner !== undefined) at.owner = String(p.owner || '');
    if (p.dueAt !== undefined) at.dueAt = String(p.dueAt || '');
    if (p.priority !== undefined && PRIORITY[p.priority]) at.priority = p.priority;
    if (p.note !== undefined) at.note = String(p.note || '');
    at.updatedAt = U.now();
    store.save(s);
    return { ok: true, task: fromAgentTask(at) };
  }

  s.tasks = arr(s.tasks);
  const idx = s.tasks.findIndex(function (x) { return x.id === p.id; });
  if (idx < 0) return { ok: false, error: '找不到该任务' };
  const t = s.tasks[idx];
  if (p.status !== undefined) {
    if (!STATUS[p.status]) return { ok: false, error: '状态无效：' + p.status };
    t.status = p.status;
  }
  if (p.owner !== undefined) t.owner = String(p.owner || '');
  if (p.dueAt !== undefined) t.dueAt = String(p.dueAt || '');
  if (p.priority !== undefined && PRIORITY[p.priority]) t.priority = p.priority;
  if (p.result !== undefined) t.result = String(p.result || '').slice(0, 1000);
  if (p.title !== undefined && String(p.title).trim()) t.title = String(p.title).trim();
  t.updatedAt = U.now();
  store.save(s);
  return { ok: true, task: t };
}

function remove(p) {
  p = p || {};
  if (!p.id) return { ok: false, error: '缺少任务 ID' };
  const s = store.load();
  s.tasks = arr(s.tasks).filter(function (x) { return x.id !== p.id; });
  store.save(s);
  return { ok: true };
}

/* 从风险事件一键生成任务（闭环：风险 → 任务） */
function fromRisk(p) {
  p = p || {};
  const s = store.load();
  const ev = arr(s.riskEvents).filter(function (x) { return x.id === p.riskId; })[0];
  if (!ev) return { ok: false, error: '找不到该风险事件' };
  /* 已生成过就不再重复建，避免同一异常刷出一堆任务 */
  const exist = arr(s.tasks).filter(function (t) { return t.riskId === ev.id && t.status !== 'done' && t.status !== 'ignored'; })[0];
  if (exist) return { ok: true, task: exist, existed: true };

  s.tasks = arr(s.tasks);
  const t = {
    id: U.id('task'),
    kind: 'manual',
    source: 'auto_risk',
    title: ev.todo || ev.ruleName || '处理风险',
    desc: ev.text || '',
    asin: ev.asin || '',
    priority: ev.level || 'P2',
    owner: ev.owner || '',
    dueAt: '',
    status: 'todo',
    result: '',
    riskId: ev.id,
    view: ev.view || '',
    createdAt: U.now(),
    updatedAt: U.now()
  };
  s.tasks.unshift(t);
  store.save(s);
  return { ok: true, task: t };
}

module.exports = { view: view, create: create, update: update, remove: remove, fromRisk: fromRisk, SOURCES: SOURCES, STATUS: STATUS, PRIORITY: PRIORITY };
