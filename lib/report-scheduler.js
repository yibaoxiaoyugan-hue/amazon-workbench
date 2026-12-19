/* 定时日报调度器：按「消息与汇报」里配置的时间，用工作台真实数据生成日报并推送。
 *
 * 底线：
 *  1) 只发送已落库的真实记录；没有数据就如实写「今日无记录」，不编造；
 *  2) 只在渠道真实连接时发送，发送结果以办公平台接口响应为准；
 *  3) 每个 Agent 每个自然日最多发一次（发完立刻写 lastSentAt，重启也不重复）；
 *  4) 服务关闭期间不补发；下次启动只按当前时间判断当天的到点情况。
 */
'use strict';
const store = require('./store');
const U = require('./util');
const core = require('./core');
const agentHub = require('./agent-hub');
const officeConnect = require('./office-connect');
const agentBrief = require('./agent-brief');

function arr(x) { return Array.isArray(x) ? x : []; }
function pad(n) { return n < 10 ? '0' + n : '' + n; }
function localDay(d) {
  const x = d instanceof Date ? d : new Date();
  return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate());
}
function localTime(d) {
  const x = d instanceof Date ? d : new Date();
  return pad(x.getHours()) + ':' + pad(x.getMinutes());
}
function localWeekday(d) {
  const x = d instanceof Date ? d : new Date();
  return x.getDay() === 0 ? 7 : x.getDay();
}
function stamp(d) {
  const x = d instanceof Date ? d : new Date();
  return localDay(x) + ' ' + localTime(x);
}

/* 渠道是否真的连上（不是「保存过配置」） */
function channelReady(key) {
  if (!key || key === 'none') return false;
  const p = arr(officeConnect.status().platforms).find(function (x) { return x.key === key; });
  return !!(p && p.connected);
}

/* 某个频率今天应触发的时间点列表（只返回已到点的档期）。
 * daily=[time]；multi=times[]；weekly=weekdays[]×time；monthly=monthday×time。
 * onChange/onComplete/onIssue 是事件触发，不进定时轮询。 */
function slotsFor(r, now) {
  const today = localDay(now);
  const clock = localTime(now);
  const wd = localWeekday(now);
  const slots = [];
  if (r.freq === 'daily' || r.freq === 'multi') {
    const times = r.freq === 'multi' && arr(r.times).length ? arr(r.times) : [r.time];
    times.forEach(function (t) { if (clock >= t) slots.push(t); });
  } else if (r.freq === 'weekly') {
    const days = arr(r.weekdays && r.weekdays.length ? r.weekdays : [r.weekday]);
    if (days.indexOf(wd) >= 0 && clock >= r.time) slots.push(r.time);
  } else if (r.freq === 'monthly') {
    if (now.getDate() === Number(r.monthday) && clock >= r.time) slots.push(r.time);
  }
  return { today: today, slots: slots };
}

/* 已自动发过的档期：形如 '2026-12-10 09:00' */
function sentSlots(r) {
  return arr(r.autoSentSlots).slice();
}
/* 旧版单条 lastAutoSentAt 的兼容：只有当没有按档期发送记录时，才用它做「当天整day不发」，
 * 否则 multi 发完 09:00 后 lastAutoSentAt 会被写成 09:00，把 18:00 也误挡掉。 */
function legacyDayBlocked(r, today) {
  if (arr(r.autoSentSlots).length) return false;
  return !!(r.lastAutoSentAt && localDay(new Date(r.lastAutoSentAt)) === today);
}

/* 当前时点哪些 Agent 的哪个档期该发日报。重复调用不会重复发（按档期去重）。 */
function due(at) {
  const now = at instanceof Date ? at : new Date();
  const s = store.load();
  const out = [];
  arr(s.agentReports).forEach(function (row) {
    if (!row || !row.agentKey) return;
    const a = arr(agentHub.AGENTS).find(function (x) { return x.key === row.agentKey; });
    if (!a) return;
    let r;
    try { r = agentHub.view({ agent: a.key }).report; } catch (e) { return; }
    if (!r || r.enabled === false || r.channel === 'none') return;
    /* 事件触发类不进定时轮询 */
    if (['daily', 'multi', 'weekly', 'monthly'].indexOf(r.freq) < 0) return;
    if (!channelReady(r.channel)) return;
    const plan = slotsFor(r, now);
    if (legacyDayBlocked(r, plan.today)) return;
    const done = sentSlots(r);
    plan.slots.forEach(function (t) {
      const key = plan.today + ' ' + t;
      if (done.indexOf(key) >= 0) return;
      out.push({ agentKey: a.key, agentName: a.name, report: r, slot: t, slotKey: key });
    });
  });
  return out;
}

/* 用真实数据拼卡片。contents 决定包含哪些段落。 */
function buildCard(agentKey, report, at) {
  const s = store.load();
  const a = arr(agentHub.AGENTS).find(function (x) { return x.key === agentKey; });
  if (!a) return null;
  const day = localDay(at);
  const c = report.contents || {};
  const rep = core.buildReport(s);
  const sections = [];

  const mine = function (list, key) {
    if (a.isChief) return arr(list);
    return arr(list).filter(function (x) {
      if (agentKey && (x.agentKey === agentKey || x.agentId === agentKey)) return true;
      return arr(a.views).indexOf(x.view) >= 0;
    });
  };
  const line = function (x) {
    return String(x || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  };

  if (c.tasks !== false) {
    const rows = mine(s.agentTasks, 'agentId').concat(mine(s.tasks, 'agentKey'))
      .filter(function (x) { return localDay(new Date(x.updatedAt || x.createdAt || 0)) === day; });
    const done = rows.filter(function (x) { return x.status === 'done' || x.result === '成功'; });
    sections.push({ title: '今日完成任务', items: done.length
      ? done.slice(0, 6).map(function (x) { return line(x.title || x.question || '任务') + '（已完成）'; })
      : ['今日没有已完成的任务（来自工作台真实任务记录）'] });
  }

  if (c.metrics !== false) {
    const k = rep.summary || {};
    const avg = core.computeKpis(s).avgToHand || {};
    sections.push({ title: '业务核心指标', items: [
      '监控 ASIN ' + (k.monitored || 0) + ' 个，采集成功 ' + (k.success || 0) + ' 个',
      '待处理异常 ' + (k.anomalies || 0) + ' 项，进行中促销计划 ' + (k.activePlans || 0) + ' 个',
      avg.value !== null && avg.value !== undefined
        ? '平均到手价 ' + U.money(avg.value, avg.currency) + '（样本 ' + (avg.sample || 0) + '）'
        : '平均到手价：当前没有可核算的采集样本'
    ] });
  }

  if (c.issues !== false) {
    const issues = arr(s.mismatches).filter(function (m) {
      return ['已解决', '已忽略'].indexOf(m.status) < 0;
    });
    sections.push({ title: '异常问题与风险', items: issues.length
      ? issues.slice(0, 6).map(function (m) {
        return line(m.typeLabel || '运营异常') + ' · ' + (m.asin || '') + '（' + (m.severity || '未分级') + '，' + (m.status || '待处理') + '）';
      })
      : ['当前没有待处理的真实异常记录'] });
  }

  if (c.artifacts !== false) {
    const arts = mine(s.agentArtifacts, 'agentKey').filter(function (x) {
      return localDay(new Date(x.createdAt || x.updatedAt || 0)) === day;
    });
    const all = arts.concat(arr(s.listingGenVersions).filter(function (x) {
      return localDay(new Date(x.createdAt || x.updatedAt || 0)) === day;
    }));
    sections.push({ title: '工作成果文件', items: all.length
      ? all.slice(0, 6).map(function (x) { return line(x.title || x.name || '成果'); })
      : ['今日没有新归档的成果文件'] });
  }

  if (c.approvals !== false) {
    const waiting = mine(s.agentTasks, 'agentId').filter(function (x) { return x.status === 'awaiting_approval'; });
    sections.push({ title: '待人工审核事项', items: waiting.length
      ? waiting.slice(0, 6).map(function (x) {
        const ap = x.approval || {};
        return line(ap.label || x.title || x.question || '待确认步骤') + ' · ' + (ap.reason ? line(ap.reason) : '等待你确认');
      })
      : ['没有等待人工确认的步骤'] });
  }

  if (c.plan !== false) {
    const advice = arr(rep.advice).slice(0, 4).map(function (x) { return line(typeof x === 'string' ? x : (x.text || x.title || '')); }).filter(Boolean);
    sections.push({ title: '下一步工作计划', items: advice.length
      ? advice
      : ['暂无基于真实异常生成的新建议；请到工作台查看待办'] });
  }

  /* 每个 Agent 自己的一句话概览：只取已归档的真实成果 */
  try {
    const pf = a.profileId && agentBrief.AGENTS[a.profileId] ? a.profileId
      : (agentBrief.AGENTS[a.key] ? a.key : '');
    if (pf) {
      const br = agentBrief.brief({ agent: pf, preset: 'today' });
      if (br && br.ok && br.summary && br.summary.text) {
        sections.unshift({ title: '工作概览', items: [line(br.summary.text)] });
      }
    }
  } catch (e) { /* 概览失败不影响其余真实段落 */ }

  return {
    title: '【' + a.name + '】工作日报 · ' + day,
    sections: sections.filter(function (x) { return x && x.items && x.items.length; }).slice(0, 7),
    note: '由定时日报调度器于 ' + stamp(at) + ' 自动生成 · ' + (rep.source || '工作台真实记录') +
      ' · 发送目标「' + (report.target || '未指定') + '」按机器人所绑定的群为准'
  };
}

/* 真实发送一份日报（定时任务与「立即发送」共用），并回写发送状态。
 * slotKey：自动定时传档期 key（如 '2026-12-10 09:00'）用于按档期去重；手动不传。 */
async function deliver(agentKey, at, auto, slotKey) {
  const s = store.load();
  const row = arr(s.agentReports).find(function (x) { return x.agentKey === agentKey; });
  if (!row) return { ok: false, error: '该 Agent 尚未保存汇报配置' };
  const r = row.report || {};
  if (!r.channel || r.channel === 'none') return { ok: false, error: '当前配置为「不推送」，请先选择消息渠道' };
  if (!channelReady(r.channel)) return { ok: false, error: '所选渠道尚未验证连接，请到「模型连接器配置」完成连接' };
  const when = at instanceof Date ? at : new Date();
  const card = buildCard(agentKey, r, when);
  if (!card) return { ok: false, error: '未知 Agent' };
  let out;
  try { out = await officeConnect.sendCard({ key: r.channel, card: card, target: r.target || '', agentKey: agentKey }); }
  catch (e) { out = { ok: false, error: e.message || '发送失败' }; }

  const s2 = store.load();
  const row2 = arr(s2.agentReports).find(function (x) { return x.agentKey === agentKey; });
  if (row2) {
    row2.report = row2.report || {};
    if (out.ok) {
      row2.report.lastSentAt = U.now();
      if (auto) {
        row2.report.lastAutoSentAt = U.now();
        if (slotKey) {
          row2.report.autoSentSlots = sentSlots(row2.report);
          if (row2.report.autoSentSlots.indexOf(slotKey) < 0) row2.report.autoSentSlots.push(slotKey);
          if (row2.report.autoSentSlots.length > 40) row2.report.autoSentSlots = row2.report.autoSentSlots.slice(-40);
        }
      }
    }
    row2.report.lastStatus = out.ok ? 'sent' : 'failed';
    row2.report.lastError = out.ok ? '' : String(out.error || out.errmsg || '发送失败').slice(0, 200);
    row2.updatedAt = U.now();
    store.save(s2);
  }
  return {
    ok: !!out.ok, agentKey: agentKey, channel: r.channel,
    httpStatus: out.status || null,
    error: out.ok ? '' : (out.error || out.errmsg || '接口返回失败'),
    at: U.now(), title: card.title, sections: card.sections.length,
    message: out.ok
      ? '已生成并推送真实日报，请到群内确认收到。'
      : '日报已生成但推送失败：' + (out.error || out.errmsg || '接口返回失败')
  };
}

/* 轮询入口：只有到点且当天未发过才发 */
async function runDue(at) {
  const list = due(at);
  const results = [];
  for (let i = 0; i < list.length; i++) {
    results.push(await deliver(list[i].agentKey, at, true, list[i].slotKey));
  }
  return { ok: true, scanned: list.length, results: results };
}

/* 手动立即发送：不走时间判断。发送成功后把当天已到点的档期标记为已发，
   避免紧接着的定时任务（due() 只看 autoSentSlots / lastAutoSentAt）再重复推一次。 */
async function sendNow(p) {
  const key = String((p && p.agentKey) || '');
  if (!key) return { ok: false, error: '请指定 Agent' };
  const now = new Date();
  const out = await deliver(key, now);
  if (!out.ok) return out;
  /* 用规范化配置算出当天所有已到点的档期 key，写入 autoSentSlots。
     这样「立即发送」与当天自动任务共用一份去重记录。 */
  try {
    const a = arr(agentHub.AGENTS).find(function (x) { return x.key === key; });
    const r = a ? agentHub.view({ agent: key }).report : null;
    if (r && ['daily', 'multi', 'weekly', 'monthly'].indexOf(r.freq) >= 0) {
      const plan = slotsFor(r, now);
      const s = store.load();
      const row = arr(s.agentReports).find(function (x) { return x.agentKey === key; });
      if (row && plan.slots.length) {
        row.report = row.report || {};
        const slots = sentSlots(row.report);
        plan.slots.forEach(function (t) {
          const k = plan.today + ' ' + t;
          if (slots.indexOf(k) < 0) slots.push(k);
        });
        row.report.autoSentSlots = slots.slice(-40);
        row.updatedAt = U.now();
        store.save(s);
      }
    }
  } catch (e) { /* 去重补偿失败不影响已成功的发送结果 */ }
  return out;
}

/* ---------------- 事件触发推送 ---------------- */

/* 从真实数据拼「自动化执行结果 / ASIN 变动」卡片，复用日报段落构造，避免编造 */
function buildEventCard(agentKey, title, sections, note) {
  return {
    title: title,
    sections: sections.filter(function (x) { return x && x.items && x.items.length; }).slice(0, 7),
    note: note || ('由工作台真实记录生成 · ' + stamp(new Date()))
  };
}
function lineOf(x) {
  return String(x || '').replace(/\s+/g, ' ').trim().slice(0, 120);
}
/* 当前未处理的真实异常（作为「变动/异常」内容） */
function openIssues() {
  const s = store.load();
  return arr(s.mismatches).filter(function (m) {
    return ['已解决', '已忽略'].indexOf(m.status) < 0;
  });
}
function issueItems() {
  const rows = openIssues();
  return rows.length
    ? rows.slice(0, 6).map(function (m) {
      return lineOf(m.typeLabel || '运营异常') + ' · ' + (m.asin || '') + '（' + (m.severity || '未分级') + '，' + (m.status || '待处理') + '）';
    })
    : ['当前没有待处理的真实异常记录'];
}

/* 自动化规则执行一次后：按 pushOn 判断要不要推、推到哪个渠道。result 为 runAutomation 的返回。 */
async function pushAutomationResult(p) {
  p = p || {};
  const ruleId = String(p.id || '');
  const s = store.load();
  const rule = arr(s.agentAutomations).find(function (x) { return x.id === ruleId; });
  if (!rule) return { ok: false, skipped: 'rule-not-found', error: '自动化规则不存在' };
  if (!rule.pushChannel || rule.pushChannel === 'none') return { ok: true, skipped: 'no-channel' };
  if (!channelReady(rule.pushChannel)) return { ok: false, skipped: 'channel-not-ready',
    error: '推送渠道未验证连接，本次不发送' };

  const issues = openIssues();
  const mode = rule.pushOn || 'always';
  if (mode === 'onIssue' && !issues.length) return { ok: true, skipped: 'no-issue', error: '没有发现异常，按配置不推送' };
  if (mode === 'onChange' && !detectAsinChange(s).changed && !p.force) {
    return { ok: true, skipped: 'no-change', error: 'ASIN 没有新的变动，按配置不推送' };
  }

  const a = arr(agentHub.AGENTS).find(function (x) { return x.key === rule.agentKey; }) || {};
  const result = p.result || {};
  const task = result.task || {};
  const statusWord = result.pausedForApproval ? '等待人工确认'
    : (task.status === 'done' ? '执行成功' : (task.status === 'failed' ? '执行失败' : '已执行'));
  const stepItems = arr(task.steps).map(function (st) {
    return (st.index + 1) + '. ' + lineOf(st.label) + ' · ' + (st.status || 'pending');
  });
  const sections = [
    { title: '执行概况', items: [
      '任务：' + lineOf(rule.name),
      '触发：' + (rule.triggerName || rule.trigger || '自动化'),
      '执行结果：' + statusWord
    ] },
    { title: '执行内容', items: [lineOf(rule.prompt || rule.name)] }
  ];
  if (stepItems.length) sections.push({ title: '执行步骤', items: stepItems.slice(0, 6) });
  sections.push({ title: '异常与风险', items: issueItems() });

  const card = buildEventCard(rule.agentKey,
    '【' + (a.name || 'AI 助手') + '】自动化执行 · ' + lineOf(rule.name) + ' · ' + localDay(new Date()),
    sections,
    '由自动化规则真实执行结果生成 · ' + (rule.pushTarget ? '接收对象「' + rule.pushTarget + '」' : '按机器人绑定群为准'));

  let out;
  try { out = await officeConnect.sendCard({ key: rule.pushChannel, card: card, target: rule.pushTarget || '', agentKey: rule.agentKey }); }
  catch (e) { out = { ok: false, error: e.message || '推送失败' }; }

  const s2 = store.load();
  const r2 = arr(s2.agentAutomations).find(function (x) { return x.id === ruleId; });
  if (r2) {
    r2.lastPushAt = U.now();
    r2.lastPushStatus = out.ok ? 'sent' : 'failed';
    r2.lastPushError = out.ok ? '' : String(out.error || out.errmsg || '推送失败').slice(0, 200);
    r2.updatedAt = U.now();
    store.save(s2);
  }
  return { ok: !!out.ok, skipped: '', channel: rule.pushChannel,
    httpStatus: out.status || null, error: out.ok ? '' : (out.error || out.errmsg || '推送失败'),
    title: card.title, message: out.ok ? '执行结果已推送到办公群，请到群内确认。' : ('推送失败：' + (out.error || out.errmsg || '接口返回失败')) };
}

/* ASIN 发生变动（巡检发现新的真实异常）时：推送给 freq=onChange 的汇报配置。
 * 用「未处理异常集合」相对上次基线的变化判断是否有新变动，避免每次巡检都重复推。 */
function detectAsinChange(s) {
  const current = openIssues().map(function (m) { return m.id; }).sort().join(',');
  const baseline = String((s && s.asinChangeBaseline) || '');
  const changed = current !== baseline;
  return { changed: changed, current: current, count: arr(current ? current.split(',') : []).filter(Boolean).length };
}
async function onAsinChange(p) {
  p = p || {};
  const changed = p.changed !== undefined ? !!p.changed : true;
  const s = store.load();
  const snapshot = detectAsinChange(s);
  if (!changed) {
    /* 手动触发验证时允许跳过变化判断，但仍更新基线，避免下一次重复 */
    if (!p.force) return { ok: true, scanned: 0, skipped: 'no-change' };
  }
  const targets = arr(s.agentReports).filter(function (row) {
    if (!row || !row.agentKey) return false;
    let r;
    try { r = agentHub.view({ agent: row.agentKey }).report; } catch (e) { return false; }
    return r && r.enabled !== false && r.freq === 'onChange' && r.channel && r.channel !== 'none' && channelReady(r.channel);
  });
  const results = [];
  for (let i = 0; i < targets.length; i++) {
    const key = targets[i].agentKey;
    const r = (agentHub.view({ agent: key }).report);
    const a = arr(agentHub.AGENTS).find(function (x) { return x.key === key; }) || {};
    const card = buildEventCard(key,
      '【' + (a.name || 'AI 助手') + '】ASIN 变动提醒 · ' + localDay(new Date()),
      [{ title: '变动概况', items: [
        '巡检发现 ' + snapshot.count + ' 项未处理的真实异常',
        '触发：' + (p.source || 'ASIN 变动自动检测')
      ] }, { title: '异常与风险', items: issueItems() }],
      '由工作台真实异常记录生成 · ' + stamp(new Date()));
    let out;
    try { out = await officeConnect.sendCard({ key: r.channel, card: card, target: r.target || '', agentKey: key }); }
    catch (e) { out = { ok: false, error: e.message || '推送失败' }; }
    results.push({ ok: !!out.ok, agentKey: key, channel: r.channel,
      error: out.ok ? '' : (out.error || out.errmsg || '推送失败'), title: card.title });
  }
  /* 更新基线：无论是否有人订阅，都记录本次异常集合 */
  if (snapshot.changed) {
    const s2 = store.load();
    s2.asinChangeBaseline = snapshot.current;
    store.save(s2);
  }
  return { ok: true, scanned: results.length, changed: snapshot.changed, results: results };
}

function status(p) {
  const key = String((p && p.agentKey) || '');
  const s = store.load();
  const rows = arr(s.agentReports).filter(function (x) { return !key || x.agentKey === key; });
  return {
    ok: true,
    scheduler: '常驻进程每 60 秒检查一次；服务关闭期间不执行、不补发',
    rows: rows.map(function (x) {
      return { agentKey: x.agentKey, lastSentAt: (x.report || {}).lastSentAt || null,
        lastAutoSentAt: (x.report || {}).lastAutoSentAt || null,
        lastStatus: (x.report || {}).lastStatus || null, lastError: (x.report || {}).lastError || '' };
    })
  };
}

module.exports = { due, buildCard, deliver, runDue, sendNow, status, localDay, localTime, channelReady,
  slotsFor, sentSlots, pushAutomationResult, onAsinChange, detectAsinChange };
