/* 选品项目（接收推送 + 可行性评估）验收
 *
 * 用户要求：这个页面不找产品，只接收选品助手推送过来的；
 * 在这里认真评估可行性、决定做不做。
 *
 * 重点验：
 *   1) 只能从推送进入（不自己造数据）
 *   2) 没做利润测算不能立项
 *   3) 有阻断性风险不能立项
 *   4) 重复推送不产生重复项目
 *   5) 立项后才能转新品项目
 */
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');

const TMP = path.join(os.tmpdir(), '_spr_'+Date.now());
process.env.LI_DATA_DIR = TMP;
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 首次 */ }

const assert = require('assert');
const ROOT = path.join(__dirname, '..');
const P = require(path.join(ROOT, 'lib/selection-project.js'));
const A = require(path.join(ROOT, 'lib/selection-assistant.js'));

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}
function arr(x) { return Array.isArray(x) ? x : []; }

/* 先在选品助手里有候选，模拟真实路径 */
A.saveCandidate({ items: [{ name: '测试产品A', asin: 'B0SP00001', site: 'JP',
  score: 88, grade: 'A', price: 3980, monthlySales: 1280, growthRate: 38, ratingsCount: 86 }] });
const cand = A.candidates({}).rows[0];

console.log('\n[入口：只能推送]');
t('空推送被拒绝', function () {
  const r = P.push({ items: [] });
  assert.strictEqual(r.ok, false);
  assert(/没有要推送/.test(r.error));
});

t('推送后项目出现，且带初筛信息', function () {
  const r = P.push({ items: [{ candidateId: cand.id, name: cand.name, asin: cand.asin,
    site: 'JP', score: 88, grade: 'A', price: 3980, monthlySales: 1280, growthRate: 38,
    ratingsCount: 86, mode: '新品黑马选品' }] });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.added, 1);
  const list = P.list({});
  assert.strictEqual(list.rows.length, 1);
  const p = list.rows[0];
  assert.strictEqual(p.status, '待评估', '新推送应为待评估');
  assert.strictEqual(p.fromSelection.score, 88, '应带初筛分');
  assert.strictEqual(p.fromSelection.mode, '新品黑马选品');
});

t('重复推送同一 ASIN 不产生重复项目', function () {
  const r = P.push({ items: [{ name: cand.name, asin: cand.asin, site: 'JP' }] });
  assert.strictEqual(r.added, 0, '不该新增');
  assert.strictEqual(r.skipped, 1);
  assert.strictEqual(P.list({}).rows.length, 1, '项目数不该变');
});

t('推送会回写候选，标记已推送', function () {
  const c = A.candidates({}).rows.find(function (x) { return x.asin === cand.asin; });
  assert(c.projectId, '候选应记录 projectId');
  assert(arr(c.logs).some(function (l) { return /推送/.test(l.text); }), '应有推送记录');
});

console.log('\n[立项前的硬性检查]');
t('没做利润测算不能立项', function () {
  const p = P.list({}).rows[0];
  const r = P.update({ id: p.id, status: '已立项' });
  assert.strictEqual(r.ok, false, '应拒绝');
  assert(/还没完成利润测算/.test(r.error), r.error);
  assert(r.hint, '应提示先做什么');
});

t('六种状态都有定义', function () {
  assert.strictEqual(P.STATUS.length, 6);
  P.STATUS.forEach(function (s) { assert(P.STATUS_TONE[s], s + ' 缺色彩映射'); });
});

t('非法状态被拒绝', function () {
  const p = P.list({}).rows[0];
  const r = P.update({ id: p.id, status: '随便写的' });
  assert.strictEqual(r.ok, false);
});

console.log('\n[可行性评估]');
t('建议成本是一套可用起点且明确标注是建议', function () {
  const p = P.list({}).rows[0];
  const r = P.suggestCost({ id: p.id });
  assert.strictEqual(r.ok, true);
  assert(r.cost.purchaseCost > 0 && r.cost.fbaFee > 0);
  assert(/必须按供应商真实报价修改/.test(r.note), '必须声明是建议值');
});

t('评估算出利润率、评分与结论', function () {
  const p = P.list({}).rows[0];
  const sc = P.suggestCost({ id: p.id });
  const r = P.evaluate({ id: p.id, cost: sc.cost });
  assert.strictEqual(r.ok, true, r.error);
  const proj = r.project;
  assert(proj.profit.ok, '应算出利润');
  assert(proj.profit.unit.margin > 0);
  assert(proj.decision.score !== null, '应有综合评分');
  assert(proj.decision.verdict && proj.decision.verdict.label, '应有结论');
  assert.strictEqual(proj.status, '待决策', '评估完应进待决策');
});

t('评估会写操作记录', function () {
  const p = P.list({}).rows[0];
  assert(arr(p.logs).some(function (l) { return /可行性评估/.test(l.text); }), '应有评估记录');
});

t('缺关键成本项时如实报错，不给假利润', function () {
  const p = P.list({}).rows[0];
  const r = P.evaluate({ id: p.id, cost: { price: 3980 } });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.project.profit.ok, false, '不该给出利润');
  assert(arr(r.project.profit.missing).length > 0, '应列出缺什么');
});

console.log('\n[风险阻断]');
t('单件利润为负时判为阻断且不能立项', function () {
  const p = P.list({}).rows[0];
  /* 成本倒挂：售价 1000，采购 900 + 配送 400 */
  const r = P.evaluate({ id: p.id, cost: { price: 1000, purchaseCost: 900,
    packagingCost: 20, qcCost: 10, firstLegCost: 100, fbaFee: 400, commissionRate: 0.15 } });
  assert.strictEqual(r.project.profit.ok, true);
  assert(r.project.profit.unit.contribution <= 0, '贡献应为负');
  assert.strictEqual(r.project.decision.blocked, true, '应被阻断');
  const up = P.update({ id: p.id, status: '已立项' });
  assert.strictEqual(up.ok, false, '阻断状态下不能立项');
  assert(/阻断性风险/.test(up.error));
});

console.log('\n[转新品项目]');
t('未立项不能转新品项目', function () {
  const p = P.list({}).rows[0];
  const r = P.toLaunch({ id: p.id });
  assert.strictEqual(r.ok, false);
  assert(/还没立项/.test(r.error));
});

t('立项后可转，且带全部评估资料', function () {
  const p = P.list({}).rows[0];
  /* 先评估到健康状态 */
  const sc = P.suggestCost({ id: p.id });
  P.evaluate({ id: p.id, cost: sc.cost });
  const up = P.update({ id: p.id, status: '已立项' });
  assert.strictEqual(up.ok, true, up.error);

  const r = P.toLaunch({ id: p.id });
  assert.strictEqual(r.ok, true, r.error);
  assert(r.project.spProjectId === p.id, '应回指选品项目');
  assert(r.project.inherited.profit, '应继承利润测算');
  assert(r.project.inherited.decision, '应继承决策评分');
  assert.strictEqual(r.project.stage, '市场调研', '应进入市场调研阶段');
});

t('重复转新品项目不重复创建', function () {
  const p = P.list({}).rows[0];
  const r = P.toLaunch({ id: p.id });
  assert.strictEqual(r.skipped, true);
  assert(r.message);
});

console.log('\n[界面与入口]');
t('导航已改名为「选品项目」', function () {
  const nav = fs.readFileSync(path.join(ROOT, 'public/js/nav.js'), 'utf8');
  assert(/label: '选品项目'/.test(nav), '导航应叫选品项目');
  assert(nav.indexOf("label: '选品与市场调研'") < 0, '不该还叫选品与市场调研');
});

t('页面不自己造数据，没有项目时引导去选品助手', function () {
  const js = fs.readFileSync(path.join(ROOT, 'public/js/analytics.js'), 'utf8');
  assert(/去选品助手挑产品/.test(js), '空状态应引导去选品助手');
  assert(/这个页面不会自己去抓产品/.test(js), '应说明入口单一');
});

t('选品助手有「推送项目」按钮', function () {
  const js = fs.readFileSync(path.join(ROOT, 'public/js/selection-assistant.js'), 'utf8');
  assert(/sa\.pushProject/.test(js), '缺推送动作');
  assert(/推送项目/.test(js), '缺推送按钮文案');
});

t('路由已注册选品项目接口', function () {
  const srv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  ['sp.projects', 'sp.push', 'sp.detail', 'sp.evaluate', 'sp.update', 'sp.launch', 'sp.remove'].forEach(function (a) {
    assert(srv.indexOf("'" + a + "'") >= 0, '缺路由 ' + a);
  });
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 忽略 */ }
if (fail) process.exit(1);
