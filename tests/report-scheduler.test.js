/* 定时日报调度器：真实数据、真实去重、渠道状态 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'li-report-'));
process.env.LI_DATA_DIR = TMP;
const store = require('../lib/store');
const sched = require('../lib/report-scheduler');
const oc = require('../lib/office-connect');

let n = 0;
function test(title, fn) {
  n++;
  try { fn(); console.log('  ✓ ' + title); }
  catch (e) { console.error('  ✗ ' + title + '\n    ' + e.message); process.exitCode = 1; }
}
function localAt(hm, day) {
  const d = new Date();
  if (day !== undefined) d.setDate(d.getDate() + day);
  const p = String(hm).split(':');
  d.setHours(Number(p[0]), Number(p[1]), 0, 0);
  return d;
}
function cfg(over) {
  return Object.assign({ enabled: true, channel: 'feishu', target: '测试群', freq: 'daily',
    time: '18:00', weekday: 1, contents: { tasks: true, metrics: true, issues: true,
      artifacts: true, approvals: true, plan: true } }, over || {});
}
function saveReport(agentKey, report) {
  const s = store.load();
  s.agentReports = [{ agentKey: agentKey, report: report, updatedAt: new Date().toISOString() }];
  store.save(s);
}
function addConnectedFeishu() {
  const s = store.load();
  s.officeConnections = [{ id: 'conn_test', key: 'feishu', mode: 'webhook', name: '飞书测试群',
    target: '测试群', webhookMasked: 'https://open.feishu.cn/****', verified: true,
    verifiedAt: new Date().toISOString(), lastTestAt: null, lastError: '' }];
  store.save(s);
  const secPath = path.join(TMP, 'secrets.json');
  const sec = fs.existsSync(secPath) ? JSON.parse(fs.readFileSync(secPath, 'utf8')) : {};
  sec.office = { feishu: { webhook: 'https://open.feishu.cn/open-apis/bot/v2/hook/test-token',
    secret: '', keyword: '', name: '飞书测试群', mode: 'webhook', savedAt: new Date().toISOString() } };
  fs.writeFileSync(secPath, JSON.stringify(sec));
}

console.log('\n[定时日报调度器]');
test('未到配置时间，不进入待发队列', function () {
  addConnectedFeishu();
  saveReport('chief', cfg({ time: '18:00' }));
  assert.strictEqual(sched.due(localAt('09:00')).length, 0);
  assert.strictEqual(sched.due(localAt('18:01')).length, 1);
});
test('渠道未连接时不会进入待发队列', function () {
  const s = store.load();
  s.officeConnections = [];
  store.save(s);
  assert.strictEqual(sched.due(localAt('18:01')).length, 0);
  addConnectedFeishu();
});
test('渠道设为不推送时不会进入待发队列', function () {
  saveReport('chief', cfg({ channel: 'none', time: '18:00' }));
  assert.strictEqual(sched.due(localAt('18:01')).length, 0);
});
test('每周汇报只在配置的星期到点触发', function () {
  const d = new Date();
  const wd = d.getDay() === 0 ? 7 : d.getDay();
  saveReport('chief', cfg({ freq: 'weekly', weekday: wd, time: '18:00' }));
  assert.strictEqual(sched.due(localAt('18:01')).length, 1);
  saveReport('chief', cfg({ freq: 'weekly', weekday: (wd % 7) + 1, time: '18:00' }));
  assert.strictEqual(sched.due(localAt('18:01')).length, 0);
});
test('当天自动发送后不会重复发，跨天恢复', function () {
  saveReport('chief', cfg({ time: '18:00', lastAutoSentAt: new Date().toISOString() }));
  assert.strictEqual(sched.due(localAt('18:01')).length, 0);
  assert.strictEqual(sched.due(localAt('18:01', 1)).length, 1);
});
test('手动发送不占用当天自动档期', function () {
  saveReport('chief', cfg({ time: '18:00', lastSentAt: new Date().toISOString() }));
  assert.strictEqual(sched.due(localAt('18:01')).length, 1);
});
test('日报只用真实数据，空数据如实写没有记录', function () {
  saveReport('chief', cfg());
  const card = sched.buildCard('chief', cfg(), localAt('18:00'));
  assert.ok(card && card.title.indexOf('工作日报') >= 0);
  const all = card.sections.map(function (x) { return x.title + '：' + x.items.join(' '); }).join('\n');
  assert.ok(all.indexOf('今日没有已完成的任务') >= 0);
  assert.ok(all.indexOf('没有待处理的真实异常记录') >= 0 || all.indexOf('当前没有待处理的真实异常记录') >= 0);
  assert.ok(all.indexOf('示例') < 0 && all.indexOf('mock') < 0);
  assert.ok(card.note.indexOf('自动生成') >= 0);
});
test('真实数据进入日报：异常与任务标题可见', function () {
  const s = store.load();
  s.mismatches = [{ id: 'mm1', asin: 'B0TEST1234', typeLabel: '促销活动提前结束', severity: 'high',
    status: '待核实', detectedAt: new Date().toISOString() }];
  s.agentTasks = [{ id: 't1', agentId: 'chief', title: '汇总今日异常', status: 'done',
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }];
  store.save(s);
  const card = sched.buildCard('chief', cfg(), localAt('18:00'));
  const all = card.sections.map(function (x) { return x.items.join(' '); }).join('\n');
  assert.ok(all.indexOf('B0TEST1234') >= 0, '异常 ASIN 应出现在日报');
  assert.ok(all.indexOf('汇总今日异常') >= 0, '已完成任务应出现在日报');
});
test('保存汇报配置不会清掉发送时间戳', function () {
  const hub = require('../lib/agent-hub');
  const s = store.load();
  const stamp = new Date().toISOString();
  s.agentReports = [{ agentKey: 'chief', report: Object.assign(cfg(), { lastSentAt: stamp,
    lastAutoSentAt: stamp, lastStatus: 'sent' }), updatedAt: stamp }];
  store.save(s);
  const r = hub.saveReport({ agentKey: 'chief', report: { channel: 'feishu', freq: 'daily', time: '18:00' } });
  assert.strictEqual(r.ok, true);
  const after = store.load().agentReports[0].report;
  assert.strictEqual(after.lastSentAt, stamp);
  assert.strictEqual(after.lastAutoSentAt, stamp);
  assert.strictEqual(after.lastStatus, 'sent');
});

test('渠道连上后保存配置会清掉旧的未连接状态', function () {
  const hub = require('../lib/agent-hub');
  addConnectedFeishu();
  const s = store.load();
  s.agentReports = [{ agentKey: 'chief', report: Object.assign(cfg(), { lastStatus: 'channel_not_connected' }), updatedAt: new Date().toISOString() }];
  store.save(s);
  const r = hub.saveReport({ agentKey: 'chief', report: { channel: 'feishu', freq: 'daily', time: '18:00' } });
  assert.strictEqual(r.ok, true);
  assert.notStrictEqual(store.load().agentReports[0].report.lastStatus, 'channel_not_connected');
});
test('测试消息文案不再冒充业务日报', function () {
  const a = oc.status();
  assert.ok(a);
  const text = require('fs').readFileSync(path.join(__dirname, '..', 'lib', 'office-connect.js'), 'utf8');
  assert.strictEqual(text.indexOf('asin竞品监控助手｜连接测试'), -1);
  assert.strictEqual(text.indexOf('测试监控组：'), -1);
  assert.ok(text.indexOf('不是业务日报') >= 0);
});

/* ===== 一日多次 / 指定星期 / 每月几号 / 按档期去重 ===== */
test('每日多次：到点的每个时间点都进入待发，未到点的不发', function () {
  addConnectedFeishu();
  saveReport('chief', cfg({ freq: 'multi', times: ['09:00', '13:00', '18:00'] }));
  const d = sched.due(localAt('13:30'));
  assert.strictEqual(d.length, 2, '13:00 与 09:00 两个档期应待发');
  assert.ok(d.some(function (x) { return x.slot === '09:00'; }));
  assert.ok(d.some(function (x) { return x.slot === '13:00'; }));
  assert.strictEqual(sched.due(localAt('08:30')).length, 0);
});
test('每日多次：按档期去重，发过的档期不再发，新档期仍发', function () {
  const day = new Date();
  const key = sched.localDay(day) + ' 09:00';
  saveReport('chief', cfg({ freq: 'multi', times: ['09:00', '13:00'], autoSentSlots: [key] }));
  const d = sched.due(localAt('13:30'));
  assert.strictEqual(d.length, 1, '09:00 已发，只剩 13:00');
  assert.strictEqual(d[0].slot, '13:00');
});
test('每周多选星期：命中的星期才发', function () {
  const d0 = new Date();
  const wd = d0.getDay() === 0 ? 7 : d0.getDay();
  const other = (wd % 7) + 1;
  saveReport('chief', cfg({ freq: 'weekly', weekdays: [wd], time: '18:00' }));
  assert.strictEqual(sched.due(localAt('18:01')).length, 1);
  saveReport('chief', cfg({ freq: 'weekly', weekdays: [other], time: '18:00' }));
  assert.strictEqual(sched.due(localAt('18:01')).length, 0);
});
test('每月指定日期：只有当天才发', function () {
  const d0 = new Date();
  saveReport('chief', cfg({ freq: 'monthly', monthday: d0.getDate(), time: '18:00' }));
  assert.strictEqual(sched.due(localAt('18:01')).length, 1);
  saveReport('chief', cfg({ freq: 'monthly', monthday: ((d0.getDate() % 28) + 1), time: '18:00' }));
  /* 若恰好还是同一天，跳过该断言以免偶发；换一个必定不同的日子 */
  const diff = d0.getDate() === 1 ? 2 : 1;
  saveReport('chief', cfg({ freq: 'monthly', monthday: diff, time: '18:00' }));
  if (diff !== d0.getDate()) assert.strictEqual(sched.due(localAt('18:01')).length, 0);
});
test('事件触发类（onChange/onComplete）不进定时轮询', function () {
  saveReport('chief', cfg({ freq: 'onChange', time: '18:00' }));
  assert.strictEqual(sched.due(localAt('18:01')).length, 0);
  saveReport('chief', cfg({ freq: 'onComplete', time: '18:00' }));
  assert.strictEqual(sched.due(localAt('18:01')).length, 0);
});
test('保存配置后 times/weekdays/monthday 不丢失', function () {
  const hub = require('../lib/agent-hub');
  const r = hub.saveReport({ agentKey: 'chief', report: {
    channel: 'feishu', freq: 'multi', times: ['08:00', '17:30'], weekdays: [1, 3, 5], monthday: 15, time: '08:00'
  } });
  assert.strictEqual(r.ok, true);
  const after = store.load().agentReports[0].report;
  assert.deepStrictEqual(after.times, ['08:00', '17:30']);
  assert.deepStrictEqual(after.weekdays, [1, 3, 5]);
  assert.strictEqual(after.monthday, 15);
});
test('freqText 正确描述四种新频率', function () {
  const hub = require('../lib/agent-hub');
  const v = hub.view({ agent: 'chief' });
  assert.ok(v);
  const cases = [
    [{ freq: 'multi', times: ['09:00', '18:00'] }, '一天 2 次'],
    [{ freq: 'weekly', weekdays: [1, 3], time: '10:00' }, '每周'],
    [{ freq: 'monthly', monthday: 15, time: '10:00' }, '每月 15 日'],
    [{ freq: 'onChange' }, 'ASIN 发生变动']
  ];
  cases.forEach(function (c) {
    const s = store.load();
    const row = s.agentReports.find(function (x) { return x.agentKey === 'chief'; });
    row.report = Object.assign(cfg(), c[0]);
    store.save(s);
    const txt = hub.view({ agent: 'chief' }).report.freqText;
    assert.ok(txt.indexOf(c[1]) >= 0, c[0].freq + ' 描述应含「' + c[1] + '」，实际：' + txt);
  });
});

process.on('exit', function () { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {} });
