/* AI 工作日志：谁在什么时候、用什么 Agent、做了哪件 AI 的事、结果如何
 *
 * 数据只来自真实落库记录，不做任何补全或估算：
 *   agentTasks         AI 对话 / Agent 任务（含步骤、耗时、审批）
 *   appCenterRuns      AI 应用与工作流运行
 *   connectorUsageLogs 模型真实调用（含 token 用量、失败原因）
 *
 * 「使用人」来自记录里的 actor 字段（前端每次 RPC 会带上浏览器本地标识）。
 * 当前系统没有成员登录体系，未设置名字时统一记为「工作台管理员」，
 * 页面上会如实说明这一点，不虚构不存在的团队成员。
 */
'use strict';
const store = require('./store');
const U = require('./util');
const hub = require('./agent-hub');

function arr(x) { return Array.isArray(x) ? x : []; }
function str(x) { return String(x === null || x === undefined ? '' : x); }
function day(iso) { return str(iso).slice(0, 10); }
function nowDay() { return U.today(); }

const DEFAULT_ACTOR = '工作台管理员';
const NO_ACTOR = '未记录使用人';

const SOURCES = [
  { key: 'all', name: '全部来源' },
  { key: 'task', name: 'Agent 任务 / 对话' },
  { key: 'app', name: 'AI 应用与工作流' },
  { key: 'model', name: '模型调用' }
];
const RANGES = [
  { key: 'today', name: '今天' },
  { key: '7', name: '近 7 天' },
  { key: '30', name: '近 30 天' },
  { key: 'all', name: '全部' }
];

const TASK_STATUS = {
  done: { label: '完成', tone: 'green' },
  failed: { label: '失败', tone: 'red' },
  awaiting_approval: { label: '等待确认', tone: 'orange' },
  running: { label: '进行中', tone: 'blue' },
  paused: { label: '已暂停', tone: 'gray' },
  cancelled: { label: '已取消', tone: 'gray' }
};
const RUN_STATUS = {
  done: { label: '成功', tone: 'green' },
  failed: { label: '失败', tone: 'red' },
  blocked: { label: '已阻断', tone: 'orange' },
  running: { label: '运行中', tone: 'blue' }
};

/* 旧 agentId 归一到 Agent 管理中心登记的 key。
 * 只翻译「现在已不是 Agent key」的历史标识，避免把当前的 monitor（ASIN 巡检）误算成竞品监控。 */
const LEGACY = { daily: 'monitor', ads: 'analytics', keyword: 'keyword-monitor', supply: 'inventory' };

function agentOf(id, question) {
  let key = LEGACY[str(id)] || str(id);
  /* 历史竞品任务用的是 monitor 这个 id，按任务内容补一次判断，只影响旧记录 */
  if (key === 'monitor' && /竞品|competitor/i.test(str(question))) key = 'competitor-monitor';
  const a = arr(hub.AGENTS).find(function (x) { return x.key === key; });
  if (a) return { key: a.key, name: a.name };
  if (!key) return { key: '', name: '未指定 Agent' };
  return { key: key, name: key };
}

function actorOf(x) {
  const a = str(x).trim();
  return a || NO_ACTOR;
}
function sumDuration(steps) {
  return arr(steps).reduce(function (n, s) { return n + (Number(s && s.durationMs) || 0); }, 0);
}

function taskRows(s) {
  return arr(s.agentTasks).map(function (t) {
    const st = TASK_STATUS[t.status] || { label: t.status || '未知', tone: 'gray' };
    const ag = agentOf(t.agentId, t.question);
    const steps = arr(t.steps);
    return {
      id: 'task:' + t.id,
      source: 'task',
      sourceName: 'Agent 任务',
      at: t.createdAt || t.updatedAt || null,
      actor: actorOf(t.actor),
      agentKey: ag.key,
      agentName: ag.name,
      title: t.title || t.intent && t.intent.label || t.question || '未命名任务',
      summary: str(t.question).slice(0, 160),
      result: st.label,
      tone: st.tone,
      durationMs: sumDuration(steps) || (t.createdAt && t.updatedAt ? Math.max(0, new Date(t.updatedAt) - new Date(t.createdAt)) : 0),
      steps: steps.length,
      tokens: Number(t.tokens) || 0,
      detail: t.id,
      ref: 'agent-task'
    };
  });
}

function appRows(s) {
  return arr(s.appCenterRuns).map(function (r) {
    const st = RUN_STATUS[r.status] || { label: r.status || '未知', tone: 'gray' };
    return {
      id: 'run:' + r.id,
      source: 'app',
      sourceName: 'AI 应用',
      at: r.startedAt || null,
      actor: actorOf(r.actor),
      agentKey: '',
      agentName: r.appType === 'workflow' ? '工作流' : 'AI 应用',
      title: r.appName || r.appId || '未命名应用',
      summary: str(r.summary).slice(0, 160),
      result: st.label,
      tone: st.tone,
      durationMs: Number(r.durationMs) || 0,
      tokens: 0,
      detail: r.id,
      ref: 'app-run'
    };
  });
}

function modelRows(s) {
  return arr(s.connectorUsageLogs).map(function (u) {
    const usage = u.usage || {};
    const tokens = Number(u.tokens) || Number(usage.total_tokens) ||
      ((Number(usage.prompt_tokens) || 0) + (Number(usage.completion_tokens) || 0));
    const kindName = u.kind === 'test' ? '模型测试' : (u.kind === 'agent' ? 'AI 生成' : '模型调用');
    return {
      id: 'call:' + u.id,
      source: 'model',
      sourceName: kindName,
      at: u.at || null,
      actor: actorOf(u.actor),
      agentKey: str(u.agentId || ''),
      agentName: u.model || u.provider || '文本模型',
      title: (u.provider ? u.provider + ' · ' : '') + (u.model || '模型调用'),
      summary: u.ok ? ('调用成功' + (tokens ? ' · ' + tokens + ' tokens' : '')) : ('调用失败：' + str(u.error || '未知原因').slice(0, 120)),
      result: u.ok ? '成功' : '失败',
      tone: u.ok ? 'green' : 'red',
      durationMs: Number(u.durationMs) || 0,
      tokens: tokens,
      detail: u.id,
      ref: 'model-call'
    };
  });
}

function inRange(at, range) {
  if (range === 'all' || !range) return true;
  if (!at) return false;
  const d = day(at);
  if (range === 'today') return d === nowDay();
  const n = Number(range);
  if (!isFinite(n)) return true;
  const from = new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  return d >= from;
}

function view(p) {
  p = p || {};
  const s = store.load();
  const range = RANGES.some(function (r) { return r.key === p.range; }) ? p.range : '7';
  const source = SOURCES.some(function (x) { return x.key === p.source; }) ? p.source : 'all';
  const actor = str(p.actor).trim();
  const q = str(p.q).trim().toLowerCase();

  let rows = taskRows(s).concat(appRows(s), modelRows(s));
  rows = rows.filter(function (r) { return inRange(r.at, range); });
  if (source !== 'all') rows = rows.filter(function (r) { return r.source === source; });
  if (actor) rows = rows.filter(function (r) { return r.actor === actor; });
  if (q) {
    rows = rows.filter(function (r) {
      return [r.actor, r.agentName, r.title, r.summary, r.result].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  rows.sort(function (a, b) { return str(b.at).localeCompare(str(a.at)); });

  const people = {};
  rows.forEach(function (r) {
    const k = r.actor;
    if (!people[k]) people[k] = { name: k, count: 0, tokens: 0, failed: 0, lastAt: null };
    people[k].count++;
    people[k].tokens += r.tokens;
    if (r.tone === 'red') people[k].failed++;
    if (!people[k].lastAt || str(r.at) > str(people[k].lastAt)) people[k].lastAt = r.at;
  });
  const agents = {};
  rows.forEach(function (r) {
    if (!r.agentKey) return;
    const ag = agentOf(r.agentKey);
    if (!agents[ag.key]) agents[ag.key] = { key: ag.key, name: ag.name, count: 0, failed: 0 };
    agents[ag.key].count++;
    if (r.tone === 'red') agents[ag.key].failed++;
  });

  const allPeople = {};
  taskRows(s).concat(appRows(s), modelRows(s)).forEach(function (r) {
    allPeople[r.actor] = (allPeople[r.actor] || 0) + 1;
  });

  const tokens = rows.reduce(function (n, r) { return n + r.tokens; }, 0);
  const failed = rows.filter(function (r) { return r.tone === 'red'; }).length;
  const done = rows.filter(function (r) { return r.tone === 'green'; }).length;

  /* 模型是否可用：决定「模型调用」这类记录能否产生真实数据 */
  let modelReady = false;
  try {
    const c = require('./connectors').view();
    modelReady = arr(c.models).some(function (m) { return m.enabled && m.configured && m.status === 'available'; });
  } catch (e) { /* 读取失败就按未就绪展示 */ }

  return {
    ok: true,
    title: 'AI 工作日志',
    subtitle: '全公司 AI 使用记录：谁在什么时候、用哪个 Agent、做了什么、结果如何。',
    range: range,
    source: source,
    actor: actor,
    q: q,
    ranges: RANGES,
    sources: SOURCES,
    actors: Object.keys(allPeople).map(function (k) { return { name: k, count: allPeople[k] }; })
      .sort(function (a, b) { return b.count - a.count; }),
    rows: rows.slice(0, 300),
    totalRows: rows.length,
    stats: {
      total: rows.length,
      done: done,
      failed: failed,
      tokens: tokens,
      people: Object.keys(people).length,
      agents: Object.keys(agents).length
    },
    people: Object.keys(people).map(function (k) { return people[k]; })
      .sort(function (a, b) { return b.count - a.count; }),
    agentStats: Object.keys(agents).map(function (k) { return agents[k]; })
      .sort(function (a, b) { return b.count - a.count; }),
    modelReady: modelReady,
    defaultActor: DEFAULT_ACTOR,
    note: '记录来自真实任务、应用运行与模型调用。系统当前没有成员登录，使用人按浏览器本地填写的名字记录；' +
      '未填写时统一显示「' + DEFAULT_ACTOR + '」，历史记录未带使用人则显示「' + NO_ACTOR + '」。不虚构成员与调用。'
  };
}

module.exports = { view, SOURCES, RANGES, DEFAULT_ACTOR };
