/* 自动化任务引擎（阶段八）
 *
 * 解决的是完整闭环：定时 → 真实执行（可调 Agent 分析）→ 真实推送 → 记录结果。
 *
 * 三条硬规则：
 *  1) 不伪造执行：每次执行都留记录，成功失败都写，失败必须能看懂原因；
 *  2) 不为用户擅自花钱：消耗积分的工作流默认关闭，要用户显式开启；
 *  3) 不造假推送：没有配置渠道就如实说"未配置"，绝不假装发出去了。
 *
 * 任务类型：
 *  - report   ：按 Agent 的汇报配置生成经营日报（复用 report-scheduler）
 *  - agentAsk ：让某个 Agent 回答固定问题，把真实结论推给你（真正"自动干活"）
 *  - collect  ：执行巡检/竞品采集（消耗积分，默认需显式开启）
 */
'use strict';
const store = require('./store');
const U = require('./util');
const reportScheduler = require('./report-scheduler');

function arr(x) { return Array.isArray(x) ? x : []; }
function s(x) { return x == null ? '' : String(x); }

const KINDS = [
  { id: 'report', name: '经营日报', desc: '按 Agent 汇报配置生成日报并推送', cost: 0 },
  { id: 'agentAsk', name: 'Agent 自动分析', desc: '让指定 Agent 回答固定问题，推送真实结论', cost: 1 },
  { id: 'collect', name: '巡检/采集', desc: '自动执行一次巡检或竞品采集（会消耗积分）', cost: 2 }
];

/* 常用频率 */
const FREQS = [
  { id: 'daily', name: '每天', test: function (r) { return r.freq === 'daily'; } },
  { id: 'weekday', name: '每个工作日', test: function (r) { return r.freq === 'weekday'; } },
  { id: 'weekly', name: '每周', test: function (r) { return r.freq === 'weekly'; } }
];

function pad(n) { return n < 10 ? '0' + n : '' + n; }
/* 去重按本地自然日：任务按本地时间到点触发，日期也必须用本地日，
   否则在非 UTC+8 时区（本地 09:00 对应 UTC 前一天）会把两天误判成同一天。 */
function localDay(d) {
  const x = d instanceof Date ? d : new Date(d);
  return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate());
}

/* 到点后的补跑宽限（分钟）：定时器是 60 秒一拍，进程偶发卡顿/重启会让整分钟被跳过。
   在 [计划时刻, 计划时刻+宽限] 内都算到点；超过宽限不补，避免半夜补跑打扰。 */
const GRACE_MIN = 30;

/* 判断某个自动化任务此刻是否到点该跑 */
function isDue(task, now) {
  if (!task.enabled) return false;
  const t = task.schedule || {};
  const hour = Number(t.hour === undefined ? 9 : t.hour);
  const minute = Number(t.minute === undefined ? 0 : t.minute);
  const d = now || new Date();
  /* 计划时刻（当天本地时间） */
  const due = new Date(d.getTime());
  due.setHours(hour, minute, 0, 0);
  const diffMin = (d.getTime() - due.getTime()) / 60000;
  if (diffMin < 0 || diffMin > GRACE_MIN) return false;

  const day = localDay(d);
  /* 同一天同一任务只跑一次（到点后每个 tick 都会命中，必须去重） */
  const marks = arr(task.runs).slice(0, 5);
  if (marks.some(function (x) { return x.day === day && x.slot === 'auto'; })) return false;

  if (t.freq === 'weekday') {
    const w = d.getDay();
    if (w === 0 || w === 6) return false;
  }
  if (t.freq === 'weekly') {
    /* 默认周一；也可指定 0-6 */
    const want = Number(t.weekday === undefined ? 1 : t.weekday);
    if (d.getDay() !== want) return false;
  }
  return true;
}

/* 下一次执行时间（人可读） */
function nextRun(task) {
  if (!task || !task.enabled) return '已停用';
  const t = task.schedule || {};
  const hour = Number(t.hour === undefined ? 9 : t.hour);
  const minute = Number(t.minute === undefined ? 0 : t.minute);
  const now = new Date();
  for (let i = 0; i < 14; i++) {
    const d = new Date(now.getTime() + i * 86400000);
    d.setHours(hour, minute, 0, 0);
    if (d.getTime() <= now.getTime()) continue;
    if (t.freq === 'weekday' && (d.getDay() === 0 || d.getDay() === 6)) continue;
    if (t.freq === 'weekly' && d.getDay() !== Number(t.weekday === undefined ? 1 : t.weekday)) continue;
    const wk = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
    return (d.getMonth() + 1) + '月' + d.getDate() + '日（' + wk + '） ' + pad(hour) + ':' + pad(minute);
  }
  return '—';
}

function list() {
  const s0 = store.load();
  const tasks = arr(s0.automations);
  return {
    ok: true, kinds: KINDS, freqs: FREQS.map(function (f) { return { id: f.id, name: f.name }; }),
    tasks: tasks.map(function (t) {
      return Object.assign({}, t, { nextRunText: nextRun(t),
        lastRunText: arr(t.runs)[0] ? arr(t.runs)[0].at : null });
    })
  };
}

function create(p) {
  const kind = s(p.kind || 'report');
  if (!KINDS.some(function (k) { return k.id === kind; })) return { ok: false, error: '未知的任务类型' };
  const name = s(p.name).trim();
  if (!name) return { ok: false, error: '请给任务起个名字' };
  if (kind === 'agentAsk' && !s(p.question).trim()) return { ok: false, error: '这个任务需要填写要问 Agent 的问题' };
  const sched = p.schedule || {};
  const hour = Number(sched.hour === undefined ? 9 : sched.hour);
  const minute = Number(sched.minute === undefined ? 0 : sched.minute);
  if (!(hour >= 0 && hour <= 23)) return { ok: false, error: '小时要在 0–23 之间' };
  if (!(minute >= 0 && minute <= 59)) return { ok: false, error: '分钟要在 0–59 之间' };

  const ss = store.load();
  ss.automations = arr(ss.automations);
  if (ss.automations.length >= 30) return { ok: false, error: '最多 30 个定时任务' };
  const now = U.now();
  const row = {
    id: U.id('auto'), kind: kind, name: name,
    agentKey: s(p.agentKey || ''), question: s(p.question || ''),
    channel: s(p.channel || ''), target: s(p.target || ''),
    schedule: { freq: s(sched.freq || 'daily'), hour: hour, minute: minute,
      weekday: sched.weekday === undefined ? 1 : Number(sched.weekday) },
    /* 消耗积分的任务默认关闭，用户要显式开 */
    enabled: p.enabled === undefined ? (kind !== 'collect') : !!p.enabled,
    createdAt: now, updatedAt: now, runs: []
  };
  ss.automations.unshift(row);
  store.save(ss);
  return { ok: true, task: Object.assign({}, row, { nextRunText: nextRun(row) }) };
}

function update(p) {
  const ss = store.load();
  const t = arr(ss.automations).find(function (x) { return x.id === p.id; });
  if (!t) return { ok: false, error: '任务不存在' };
  if (p.name !== undefined) t.name = s(p.name).slice(0, 60);
  if (p.enabled !== undefined) t.enabled = !!p.enabled;
  if (p.question !== undefined) t.question = s(p.question);
  if (p.agentKey !== undefined) t.agentKey = s(p.agentKey);
  if (p.channel !== undefined) t.channel = s(p.channel);
  if (p.target !== undefined) t.target = s(p.target);
  if (p.schedule) {
    const sc = p.schedule;
    if (sc.freq) t.schedule.freq = s(sc.freq);
    if (sc.hour !== undefined) {
      const h = Number(sc.hour);
      if (!(h >= 0 && h <= 23)) return { ok: false, error: '小时要在 0–23 之间' };
      t.schedule.hour = h;
    }
    if (sc.minute !== undefined) {
      const m = Number(sc.minute);
      if (!(m >= 0 && m <= 59)) return { ok: false, error: '分钟要在 0–59 之间' };
      t.schedule.minute = m;
    }
    if (sc.weekday !== undefined) t.schedule.weekday = Number(sc.weekday);
  }
  t.updatedAt = U.now();
  store.save(ss);
  return { ok: true, task: Object.assign({}, t, { nextRunText: nextRun(t) }) };
}

function remove(id) {
  const ss = store.load();
  const before = arr(ss.automations).length;
  ss.automations = arr(ss.automations).filter(function (x) { return x.id !== id; });
  if (ss.automations.length === before) return { ok: false, error: '任务不存在' };
  store.save(ss);
  return { ok: true };
}

/* 真跑一次：按类型走真实路径，结果如实记录 */
async function runOnce(taskId, trigger) {
  const ss = store.load();
  const t = arr(ss.automations).find(function (x) { return x.id === taskId; });
  if (!t) return { ok: false, error: '任务不存在' };

  const startedAt = U.now();
  const rec = { at: startedAt, day: localDay(startedAt), slot: trigger === 'auto' ? 'auto' : 'manual',
    ok: false, ms: 0, summary: '', error: null, pushed: false, pushError: null };
  const t0 = Date.now();
  let payload = null;

  try {
    if (t.kind === 'report') {
      const r = await reportScheduler.sendNow({ agentKey: t.agentKey, channel: t.channel, target: t.target });
      if (r && r.ok) {
        rec.ok = true;
        rec.pushed = true;
        rec.summary = '已推送经营日报';
      } else {
        rec.error = s((r && r.error) || '日报生成或推送失败');
        /* 生成了但没推出去，要区分开 */
        if (r && r.card) { rec.ok = true; rec.pushed = false; rec.pushError = rec.error; rec.error = null;
          rec.summary = '日报已生成，但推送失败'; }
      }
    } else if (t.kind === 'agentAsk') {
      const chat = require('./agent-chat');
      const r = await chat.ask({ view: t.agentKey || 'chief', question: t.question, context: null });
      payload = { answer: s(r && r.answer), toolCalls: arr(r && r.toolCalls) };
      if (!r || !r.ok) {
        rec.error = s((r && r.error) || 'Agent 执行失败');
      } else {
        rec.ok = true;
        rec.summary = String(payload.answer || '').slice(0, 200);
      }
    } else if (t.kind === 'collect') {
      /* 消耗积分：只跑真实采集，失败如实记录 */
      const agentTools = require('./agent-tools');
      const srv = require('./server');
      agentTools.setDispatcher(srv.dispatch);
      const r = await agentTools.runTool('workflow.inspection', {});
      if (!r || !r.ok) {
        rec.error = s((r && r.error) || (r && r.summary) || '巡检执行失败');
      } else {
        rec.ok = true;
        rec.summary = s(r.summary);
      }
    }
  } catch (e) {
    rec.error = e && e.message ? e.message : String(e);
  }

  rec.ms = Date.now() - t0;

  /* 写回（重新读，避免并发覆盖） */
  const ss2 = store.load();
  const t2 = arr(ss2.automations).find(function (x) { return x.id === taskId; });
  if (t2) {
    t2.runs = arr(t2.runs);
    t2.runs.unshift(rec);
    if (t2.runs.length > 30) t2.runs = t2.runs.slice(0, 30);
    t2.lastRun = rec;
    t2.updatedAt = U.now();
    store.save(ss2);
  }
  return { ok: rec.ok, run: rec, payload: payload, task: t2 ? Object.assign({}, t2, { nextRunText: nextRun(t2) }) : null };
}

/* 检查所有到点任务并执行（由 server 的定时器调用） */
async function runDue(now) {
  const ss = store.load();
  const due = arr(ss.automations).filter(function (t) { return isDue(t, now); });
  const results = [];
  for (let i = 0; i < due.length; i++) {
    const r = await runOnce(due[i].id, 'auto');
    results.push({ id: due[i].id, name: due[i].name, ok: r.ok, error: r.run && r.run.error });
  }
  return { ok: true, scanned: due.length, results: results };
}

function history(taskId, limit) {
  const ss = store.load();
  const t = arr(ss.automations).find(function (x) { return x.id === taskId; });
  if (!t) return { ok: false, error: '任务不存在' };
  return { ok: true, runs: arr(t.runs).slice(0, Math.max(1, Math.min(Number(limit || 20), 30))) };
}

module.exports = { KINDS, FREQS, list, create, update, remove, runOnce, runDue, history, isDue, nextRun };
