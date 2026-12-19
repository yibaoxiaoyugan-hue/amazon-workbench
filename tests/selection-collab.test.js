/* 跨 Agent 自动协作验收
 *
 * 用户文档要求：选品助手调用调研助手/知识库/利润工具，通过评审后转入新品项目管理。
 * 重点验：
 *   1) 未通过立项不能发起立项协同（防止跳过审批）
 *   2) 交接单去重（定时任务不能刷屏）
 *   3) 完成交接会把结果回写到候选档案（闭环）
 *   4) 前置缺口要说出来，不能让下游拿空数据硬算
 */
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');

const TMP = path.join(os.tmpdir(), '_cb_'+Date.now());
process.env.LI_DATA_DIR = TMP;
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 首次 */ }

const assert = require('assert');
const ROOT = path.join(__dirname, '..');
const C = require(path.join(ROOT, 'lib/selection-collab.js'));
const A = require(path.join(ROOT, 'lib/selection-assistant.js'));
const store = require(path.join(ROOT, 'lib/store.js'));

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}
function arr(x) { return Array.isArray(x) ? x : []; }

/* 准备一个候选 */
A.saveCandidate({ items: [{ name: '测试产品', asin: 'B0TEST001', site: 'JP',
  score: 88, grade: 'A', price: 3980, monthlySales: 1280 }] });
function cand() { return A.candidates({}).rows.find(function (x) { return x.asin === 'B0TEST001'; }); }

console.log('\n[协作链路定义]');
t('四条链路定义完整', function () {
  const keys = Object.keys(C.FLOWS);
  assert.strictEqual(keys.length, 4);
  keys.forEach(function (k) {
    const f = C.FLOWS[k];
    assert(f.name && f.desc && f.steps.length, k + ' 定义不完整');
    f.steps.forEach(function (s) {
      assert(C.AGENTS[s.to], k + ' 的目标 Agent 不存在：' + s.to);
      assert(s.label && s.out, k + ' 的步骤缺标签或产出');
    });
  });
});

t('八个 Agent 信息完整', function () {
  const ks = Object.keys(C.AGENTS);
  assert.strictEqual(ks.length, 8);
  ks.forEach(function (k) { assert(C.AGENTS[k].name && C.AGENTS[k].role); });
});

t('五种交接状态', function () {
  ['pending', 'accepted', 'done', 'failed', 'rejected'].forEach(function (k) {
    assert(C.STATUS[k], '缺状态 ' + k);
    assert(C.STATUS[k].label && C.STATUS[k].tone);
  });
});

console.log('\n[审批前置检查]');
t('未立项不能发起立项协同', function () {
  const c = cand();
  const r = C.runFlow({ flow: 'launch', subjectId: c.id });
  assert.strictEqual(r.ok, false, '应拒绝');
  assert(/还没通过立项/.test(r.error), r.error);
  assert(r.hint, '应提示怎么做');
});

t('不存在的链路被拒绝', function () {
  const r = C.runFlow({ flow: 'nonsense', subjectId: cand().id });
  assert.strictEqual(r.ok, false);
  assert(/未知协作链路/.test(r.error));
  assert(r.hint, '应列出可用链路');
});

console.log('\n[派单与去重]');
t('立项后派单给三个 Agent', function () {
  const c = cand();
  A.updateCandidate({ id: c.id, status: '已立项' });
  const r = C.runFlow({ flow: 'launch', subjectId: c.id });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.handoffs.length, 3);
  const tos = r.handoffs.map(function (x) { return x.to; });
  ['supply', 'listing', 'ads'].forEach(function (x) { assert(tos.indexOf(x) >= 0, '应派给 ' + x); });
  r.handoffs.forEach(function (h) { assert.strictEqual(h.status, 'pending'); });
});

t('24 小时内重复派单被去重（不刷屏）', function () {
  const r = C.runFlow({ flow: 'launch', subjectId: cand().id });
  assert.strictEqual(r.handoffs.length, 0, '不该新建');
  assert(r.dedupedCount >= 1, '应报去重数量');
  assert(/已派过/.test(r.summary), r.summary);
});

t('前置缺口要明确说出来', function () {
  const list = C.list({});
  const c = cand();
  const mine = arr(list.rows).filter(function (x) { return x.subjectId === c.id; });
  const withReq = mine.filter(function (x) { return arr(x.require).length; });
  assert(withReq.length > 0, '应有带前置缺口的交接单');
  assert(withReq[0].require.indexOf('research') >= 0 || withReq[0].require.indexOf('budget') >= 0);
});

console.log('\n[状态流转与回写]');
t('接收 → 完成，状态正确流转', function () {
  const h = C.list({}).rows[0];
  const up1 = C.updateHandoff({ id: h.id, action: 'accept' });
  assert.strictEqual(up1.handoff.status, 'accepted');
  const up2 = C.updateHandoff({ id: h.id, action: 'done',
    result: { summary: '建议首批 500 件', qty: 500 } });
  assert.strictEqual(up2.handoff.status, 'done');
  assert(up2.handoff.result.qty === 500);
});

t('完成会回写到候选档案（闭环）', function () {
  const c = cand();
  const hr = c.handoffResults || {};
  const keys = Object.keys(hr);
  assert(keys.length > 0, '下游结果应回写到候选');
  assert(keys.some(function (k) { return /supply|launch/.test(k); }), '应含供应链的结果');
});

t('每跳都有日志', function () {
  const h = C.list({}).rows[0];
  assert(arr(h.log).length >= 2, '至少发起 + 完成两条');
  arr(h.log).forEach(function (l) { assert(l.at && l.actor && l.text); });
});

t('拒绝要记录原因', function () {
  const pending = C.list({}).rows.find(function (x) { return x.status === 'pending'; });
  assert(pending, '需要一个待接收的');
  const r = C.updateHandoff({ id: pending.id, action: 'reject', note: '上游信息不全' });
  assert.strictEqual(r.handoff.status, 'rejected');
  assert(r.handoff.error === '上游信息不全');
});

t('非法动作被拒绝', function () {
  const h = C.list({}).rows[0];
  const r = C.updateHandoff({ id: h.id, action: 'hack' });
  assert.strictEqual(r.ok, false);
});

t('不存在的交接单报错', function () {
  const r = C.updateHandoff({ id: 'nope', action: 'accept' });
  assert.strictEqual(r.ok, false);
  assert(/不存在/.test(r.error));
});

console.log('\n[主动扫描]');
t('扫描能发现已立项未派工的候选', function () {
  A.saveCandidate({ items: [{ name: '待派工产品', asin: 'B0TEST002', site: 'JP', score: 85, grade: 'A' }] });
  const c2 = A.candidates({}).rows.find(function (x) { return x.asin === 'B0TEST002'; });
  A.updateCandidate({ id: c2.id, status: '已立项' });
  const r = C.scanOpportunities();
  const hit = arr(r.opportunities).find(function (o) { return o.subjectId === c2.id; });
  assert(hit, '应发现待派工的立项产品');
  assert.strictEqual(hit.flow, 'launch');
  assert.strictEqual(hit.action, '发起立项协同');
});

t('扫描能发现断货风险并建议通知广告', function () {
  const s = store.load();
  s.supplySkus = [{ id: 'sk1', sku: 'ANK-X', name: '快断货', dailyAvg: 20, fbaAvailable: 100 }];
  store.save(s);
  const r = C.scanOpportunities();
  const hit = arr(r.opportunities).find(function (o) { return o.key === 'stockRisk:sk1'; });
  assert(hit, '应发现断货风险');
  assert.strictEqual(hit.flow, 'stockRisk');
  assert(/5 天/.test(hit.title), hit.title);
  assert(hit.level === 'red', '5 天应为红色');
});

t('扫描只给建议不自动派单', function () {
  const before = C.list({}).counts.total;
  C.scanOpportunities();
  const after = C.list({}).counts.total;
  assert.strictEqual(after, before, '扫描不该自动创建交接单');
});

t('把建议变成真实交接', function () {
  const r = C.scanOpportunities();
  const op = arr(r.opportunities).find(function (o) { return o.flow === 'stockRisk'; });
  assert(op, '需要一条可执行建议');
  const done = C.actOnOpportunity({ flow: op.flow, subjectId: op.subjectId });
  assert.strictEqual(done.ok, true, done.error);
  assert(arr(done.handoffs).length > 0, '应生成交接单');
});

console.log('\n[界面与路由]');
t('前端有协作入口与视图', function () {
  const js = fs.readFileSync(path.join(ROOT, 'public/js/selection-assistant.js'), 'utf8');
  assert(/sa\.collab\b/.test(js), '应有入口');
  assert(/function collabView/.test(js), '应有视图');
  assert(/collabScanPanel/.test(js) && /collabFlowPanel/.test(js), '应有扫描与链路面板');
  assert(/sa\.collab\.runflow/.test(js), '应能发起链路');
});

t('路由已注册协作接口', function () {
  const srv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  ['sa.collab.list', 'sa.collab.scan', 'sa.collab.run', 'sa.collab.act',
    'sa.collab.update', 'sa.collab.handoff'].forEach(function (a) {
    assert(srv.indexOf("'" + a + "'") >= 0, '缺路由 ' + a);
  });
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 忽略 */ }
if (fail) process.exit(1);
