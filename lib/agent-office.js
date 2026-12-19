/* AI 羊羊办公室：把每个 Agent 的真实状态、位置、今日表现聚合成场景数据
 *
 * 硬规则（不做假的）：
 *   1) 状态只来自真实数据 —— agentTasks 里 status=running 的才算「正在工作」；
 *      自动化规则到点没跑不算运行；没有记录就是空闲。
 *   2) 位置由状态推导，不由前端定时器编造。
 *   3) 节省工时按真实执行记录（完成任务的 start→end 时长）累加，没有记录就是 0，不估一个漂亮数字。
 *   4) 每个 Agent 都与侧边栏「AI 助手中心」的视图一一对应（agent-hub.AGENTS 的 views 字段）。
 */
'use strict';
const store = require('./store');
const U = require('./util');
const hub = require('./agent-hub');

function arr(x) { return Array.isArray(x) ? x : []; }
function now() { return U.now(); }
function today() { return U.today(); }
function short(x, n) { const s = String(x === undefined || x === null ? '' : x); return s.length > (n || 60) ? s.slice(0, n || 60) + '…' : s; }

/* Agent 状态体系：长期状态（是否启用/暂停）× 单次任务状态 */
const STATES = {
  running: { label: '正在工作', zone: 'desk', tone: 'green' },
  thinking: { label: '分析思考', zone: 'desk', tone: 'blue' },
  reporting: { label: '正在汇报', zone: 'chief', tone: 'purple' },
  completed: { label: '刚刚完成', zone: 'walk', tone: 'teal' },
  error: { label: '执行异常', zone: 'error', tone: 'red' },
  waiting: { label: '等待审批', zone: 'wait', tone: 'orange' },
  waitingTask: { label: '等待任务', zone: 'lounge', tone: 'gray' },
  idle: { label: '空闲待命', zone: 'lounge', tone: 'gray' },
  paused: { label: '已暂停', zone: 'lounge', tone: 'gray' }
};

/* 每个 Agent 的形象配件（统一绵羊模型 + 不同道具区分职责） */
/* 每只羊只换「工牌首字 + 职责小道具」，身体/脸/耳朵/五官/工牌位置一律不动。
   道具名与 public/js/agent-office.js 的 propSvg() 白名单一一对应。 */
/* 每只羊的装扮：颜色 + 配饰 + 体型细节都不同，站成一排也能一眼认出谁是谁。
   color 同时用在身份牌、工位描边和漫步时的脚下光圈上，保证同一只羊处处一致。 */
const LOOKS = {
  chief: { mark: 'B', crown: true, prop: 'crown', color: '#8B6CFF',
    accent: '#F5C542', style: 'cape', title: 'AI 总司令' },
  monitor: { mark: '巡', prop: 'magnifier', color: '#3FA9F5',
    accent: '#1E7FC2', style: 'vest', title: 'ASIN 巡检羊' },
  listing: { mark: '写', prop: 'glasses', color: '#E8873F',
    accent: '#B85F1C', style: 'scarf', title: 'Listing 创作羊' },
  analytics: { mark: '广', prop: 'chart', color: '#E0559B',
    accent: '#A82E6E', style: 'headset', title: '广告优化羊' },
  'competitor-monitor': { mark: '竞', prop: 'binocular', color: '#2FB58A',
    accent: '#1B8060', style: 'cap', title: '竞品监控羊' },
  'keyword-monitor': { mark: '词', prop: 'tag', color: '#8E6BE0',
    accent: '#5F42AB', style: 'badge', title: '关键词分析羊' },
  inventory: { mark: '供', prop: 'helmet', color: '#E0A93F',
    accent: '#A87A1C', style: 'hardhat', title: '供应链羊' }
};

function agentByKey(k) {
  return arr(hub.AGENTS).find(function (a) { return a.key === k; }) || null;
}

/* 该 Agent 的运行记录（复用 agent-hub 的打标规则，避免两套口径） */
function runsOf(s, a) {
  const rows = [];
  const match = function (list, isChief) { return !isChief && list.indexOf(a.key) < 0; };
  arr(s.agentTasks).forEach(function (t) {
    const own = arr(hub.AGENTS).length && (t.agentId === a.agentId || (t.view && arr(a.views).indexOf(t.view) >= 0));
    if (!a.isChief && !own) return;
    if (a.isChief && !own && false) return;
    rows.push({ kind: 'agent', at: t.updatedAt || t.createdAt, task: t });
  });
  arr(s.tasks).forEach(function (t) {
    if (t.kind === 'agent') return;
    const own = t.agentKey === a.key || t.agentId === a.agentId || (t.view && arr(a.views).indexOf(t.view) >= 0);
    if (!a.isChief && !own) return;
    rows.push({ kind: 'task', at: t.updatedAt || t.createdAt, task: t });
  });
  rows.sort(function (x, y) { return String(y.at || '').localeCompare(String(x.at || '')); });
  return rows;
}

/* 正在执行的任务（真实 status=running） */
function runningOf(s, a) {
  const list = [];
  arr(s.agentTasks).forEach(function (t) {
    if (t.status !== 'running') return;
    const own = t.agentId === a.agentId || (t.view && arr(a.views).indexOf(t.view) >= 0);
    if (!own) return;
    const done = arr(t.steps).filter(function (x) { return x.status === 'done' || x.status === 'ok'; }).length;
    const total = arr(t.steps).length;
    list.push({
      id: t.id, kind: 'agent', title: t.title || t.question || 'Agent 任务',
      question: t.question || '', phase: arr(t.steps).filter(function (x) { return x.status === 'running'; })[0],
      done: done, total: total, progress: total ? Math.round(done / total * 100) : 0,
      startedAt: t.createdAt, approval: t.approval || null
    });
  });
  arr(s.tasks).forEach(function (t) {
    if (t.kind === 'agent' || t.status !== 'running') return;
    const own = t.agentKey === a.key || t.agentId === a.agentId || (t.view && arr(a.views).indexOf(t.view) >= 0);
    if (!own) return;
    list.push({ id: t.id, kind: 'task', title: t.title || '运营任务', question: t.desc || '',
      done: 0, total: 0, progress: Math.round(Number(t.progress) || 0), startedAt: t.createdAt, approval: null });
  });
  return list;
}

/* 最近的失败（异常区） */
function errorOf(s, a) {
  const out = [];
  arr(s.agentTasks).forEach(function (t) {
    if (t.status !== 'failed') return;
    const own = t.agentId === a.agentId || (t.view && arr(a.views).indexOf(t.view) >= 0);
    if (!own) return;
    out.push({ id: t.id, at: t.updatedAt, title: t.title || t.question || 'Agent 任务',
      reason: short(t.error || t.answer || '执行失败', 120), needHuman: !!(t.approval), kind: 'agent' });
  });
  arr(s.tasks).forEach(function (t) {
    if (t.kind === 'agent' || t.status !== 'failed') return;
    const own = t.agentKey === a.key || t.view && arr(a.views).indexOf(t.view) >= 0;
    if (!own) return;
    out.push({ id: t.id, at: t.updatedAt, title: t.title || '运营任务',
      reason: short(t.error || t.result || '执行失败', 120), needHuman: true, kind: 'task' });
  });
  out.sort(function (x, y) { return String(y.at || '').localeCompare(String(x.at || '')); });
  return out;
}

/* 今日完成 / 耗时统计（只算真实完成的记录） */
function statOf(s, a) {
  const d = today();
  const rows = runsOf(s, a).filter(function (r) { return String(r.at || '').slice(0, 10) === d; });
  let done = 0, failed = 0, running = 0, ms = 0, dur = 0;
  rows.forEach(function (r) {
    const t = r.task;
    if (t.status === 'done') {
      done++;
      const a1 = Date.parse(t.createdAt || t.at || '');
      const a2 = Date.parse(t.updatedAt || '');
      if (isFinite(a1) && isFinite(a2) && a2 > a1) { ms += (a2 - a1); dur++; }
    } else if (t.status === 'failed') failed++;
    else if (t.status === 'running') running++;
  });
  const total = done + failed;
  return {
    todayRuns: rows.length, done: done, failed: failed, running: running,
    successRate: total ? Math.round(done / total * 100) : null,
    avgMs: dur ? Math.round(ms / dur) : null,
    savedMs: ms, /* 真实累计执行时长，等于替人做掉的时间 */
    lastAt: rows.length ? rows[0].at : null
  };
}

/* 下次自动执行时间 */
function nextAutoOf(s, a) {
  const rules = arr(s.agentAutomations).filter(function (r) { return r.agentKey === a.key && r.enabled !== false; });
  let best = null;
  rules.forEach(function (r) {
    const nx = hub.nextRun(r);
    if (nx && nx.at && (!best || String(nx.at) < String(best.at))) best = { at: nx.at, text: nx.text, name: r.name || r.trigger };
  });
  return best;
}

/* 今日时间轴：把真实运行记录按时间排出来 */
function timelineOf(s, a) {
  const d = today();
  return runsOf(s, a).filter(function (r) { return String(r.at || '').slice(0, 10) === d; })
    .slice(0, 12).map(function (r) {
      const t = r.task;
      const st = t.status === 'done' ? '完成' : (t.status === 'failed' ? '失败' : (t.status === 'running' ? '执行中' : '进行中'));
      return { at: r.at, title: t.title || t.question || '任务', status: st,
        tone: t.status === 'done' ? 'green' : (t.status === 'failed' ? 'red' : 'blue') };
    }).reverse();
}

/* 单只羊的状态判定：优先级 error > approval > running > paused > 最近完成 > 待命 */
function stateOf(s, a, ctx) {
  const running = runningOf(s, a);
  const errors = errorOf(s, a);
  const paused = false; /* Agent 级暂停字段暂未启用，这里如实返回 false，不假装有 */
  const stat = ctx.stat;
  if (errors.length && errors[0] && (!stat.lastAt || String(errors[0].at) >= String(stat.lastAt))) {
    return { key: 'error', task: errors[0].title, reason: errors[0].reason, error: errors[0] };
  }
  const appr = running.find(function (r) { return r.approval; });
  if (appr) return { key: 'waiting', task: appr.title, progress: appr.progress, id: appr.id };
  if (running.length) {
    const r = running[0];
    return { key: r.phase && /思考|分析|plan/i.test(String(r.phase.label || r.phase.name || '')) ? 'thinking' : 'running',
      task: r.title, progress: r.progress, id: r.id, startedAt: r.startedAt };
  }
  if (paused) return { key: 'paused' };
  if (stat.lastAt) {
    const gap = Date.now() - Date.parse(stat.lastAt);
    if (isFinite(gap) && gap < 10 * 60 * 1000) return { key: 'completed', task: '刚刚完成一项任务' };
  }
  const nx = nextAutoOf(s, a);
  if (nx) return { key: 'waitingTask', task: '等待定时任务', next: nx };
  return { key: 'idle' };
}

/* 场景布局：分成五个区域，前端按 zone 摆放 */
function dashboard(p) {
  p = p || {};
  const s = store.load();
  const cat = (function () { try { return hub.skillCatalog(); } catch (e) { return []; } })();
  const agents = arr(hub.AGENTS).map(function (a) {
    const binding = (arr(s.agentBindings).find(function (b) { return b.agentKey === a.key; })) || { skills: [], tools: [], workflows: [] };
    const stat = statOf(s, a);
    const st = stateOf(s, a, { stat: stat });
    const look = LOOKS[a.key] || { prop: '', color: '#8878F2', title: a.name };
    const nx = nextAutoOf(s, a);
    const skills = arr(binding.skills).map(function (id) { return (cat.find(function (c) { return c.id === id; }) || {}).name; }).filter(Boolean);
    return {
      key: a.key, name: a.name, look: look, isChief: !!a.isChief,
      agentId: a.agentId, version: a.version, role: a.role, scope: a.scope, desc: a.desc,
      views: arr(a.views), market: a.market,
      state: st.key, stateLabel: (STATES[st.key] || {}).label || st.key,
      zone: (STATES[st.key] || {}).zone || 'lounge', tone: (STATES[st.key] || {}).tone || 'gray',
      task: st.task || '', progress: st.progress === undefined ? null : st.progress,
      reason: st.reason || '', startedAt: st.startedAt || null,
      nextAuto: nx, stats: stat,
      skills: skills.slice(0, 4), skillCount: skills.length,
      toolCount: arr(binding.tools).length,
      automations: arr(s.agentAutomations).filter(function (r) { return r.agentKey === a.key; }).length,
      timeline: timelineOf(s, a),
      errors: errorOf(s, a).slice(0, 3)
    };
  });

  /* 顶部统计：全部来自真实记录 */
  const working = agents.filter(function (a) { return a.zone === 'desk' || a.zone === 'chief'; });
  const idle = agents.filter(function (a) { return a.zone === 'lounge'; });
  const errors = agents.filter(function (a) { return a.state === 'error' || a.state === 'waiting'; });
  const doneToday = agents.reduce(function (n, a) { return n + (a.isChief ? 0 : a.stats.done); }, 0);
  const savedMs = agents.reduce(function (n, a) { return n + (a.isChief ? 0 : a.stats.savedMs); }, 0);

  /* 工作消息（场景里飘的任务气泡），只取真实运行中的任务 */
  const bubbles = [];
  agents.forEach(function (a) {
    if (a.zone === 'desk' && a.task) bubbles.push({ agent: a.key, text: a.task, progress: a.progress });
  });

  return {
    ok: true,
    title: 'Agent 管理中心',
    subtitle: '统一调度 · 实时执行 · 员工管理 · 工作追踪',
    kpi: {
      total: agents.length, working: working.length, idle: idle.length,
      error: errors.length, doneToday: doneToday,
      savedHours: savedMs ? Math.round(savedMs / 3600000 * 10) / 10 : 0,
      savedBasis: savedMs ? '按今日真实执行时长累计' : '今日暂无执行记录'
    },
    agents: agents,
    zones: [
      { key: 'chief', label: 'AI 总司令办公室' },
      { key: 'desk', label: 'AI 员工工作区' },
      { key: 'lounge', label: '休息区（闲置待命）' },
      { key: 'error', label: '异常处理区' },
      { key: 'collab', label: '任务协作区' }
    ],
    looks: LOOKS,
    states: STATES,
    note: '角色状态只来自真实任务记录：有 running 任务才进工位，否则回休息区；没有记录就是空闲，不做前端模拟。'
  };
}

module.exports = { dashboard, STATES, LOOKS, statOf, runningOf, errorOf, stateOf, nextAutoOf, timelineOf, agentByKey };
