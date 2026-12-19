/* 阶段五验收：选品评分卡
 *
 * 核心验证：分是算出来的（可复现），不是模型给的；缺数据不冒充。
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}

const SC = require(path.join(ROOT, 'lib', 'selection-score.js'));

const GOOD = {
  name: '便携麦克风', monthlySales: 2500, monthlyRevenue: 75000, searchVolume: 40000,
  reviews: 180, topBrandShare: 0.45, margin: 0.42,
  diffPoints: ['双麦降噪', '超长续航', '收纳小巧'], painPoints: ['易断连'],
  moq: 500, leadDays: 20, customizable: true,
  complianceChecked: true, complianceFlags: [], restricted: false,
  fragile: false, battery: true, oversize: false, needsInstall: false,
  firstBatchCost: 30000, seasonal: false
};

(async function () {
  console.log('\n[阶段五] 评分维度完整性');
  await t('覆盖需求文档要求的 9 个维度', function () {
    const want = ['需求', '竞争', '利润', '差异化', '供应链', '合规', '运营', '资金', '季节'];
    const w = Object.assign({}, SC.DEFAULT_WEIGHTS);
    const keys = Object.keys(w);
    assert.strictEqual(keys.length, 9, '应有 9 个维度，实际 ' + keys.length);
    const names = keys.map(function (k) { return SC.DIM_NAMES[k]; }).join('');
    want.forEach(function (n) { assert(names.indexOf(n) >= 0, '缺维度：' + n); });
  });

  await t('权重合计为 1', function () {
    const sum = Object.keys(SC.DEFAULT_WEIGHTS).reduce(function (a, k) { return a + SC.DEFAULT_WEIGHTS[k]; }, 0);
    assert(Math.abs(sum - 1) < 1e-9, '权重合计应等于 1，实际 ' + sum);
  });

  console.log('\n[阶段五] 算分确定性（不是模型给分）');
  await t('同一份数据算两次结果完全一致', function () {
    const a = SC.scoreProduct(GOOD);
    const b = SC.scoreProduct(GOOD);
    assert.strictEqual(a.total, b.total, '两次结果应一致');
    assert.deepStrictEqual(a.dims.map(function (d) { return d.score; }),
      b.dims.map(function (d) { return d.score; }));
  });

  await t('每个维度都有具体依据（不是只有分数）', function () {
    const r = SC.scoreProduct(GOOD);
    r.dims.forEach(function (d) {
      assert(d.score !== null, d.name + ' 应有分数');
      assert(d.why && d.why.length > 2, d.name + ' 必须说明依据，实际：' + d.why);
      assert(/[0-9]/.test(d.why), d.name + ' 依据里应有具体数值');
    });
  });

  await t('数据变差分数会下降（逻辑方向正确）', function () {
    const good = SC.scoreProduct(GOOD);
    const bad = SC.scoreProduct(Object.assign({}, GOOD, { monthlySales: 350, reviews: 2800, margin: 0.12 }));
    assert(bad.total < good.total, '差数据分数应更低：' + good.total + ' → ' + bad.total);
    const dGood = good.dims.find(function (d) { return d.key === 'demand'; }).score;
    const dBad = bad.dims.find(function (d) { return d.key === 'demand'; }).score;
    assert(dBad < dGood, '月销下降应导致需求分下降');
  });

  await t('受类目限制的产品合规分为 0', function () {
    const r = SC.scoreProduct(Object.assign({}, GOOD, { restricted: true }));
    const dim = r.dims.find(function (d) { return d.key === 'compliance'; });
    assert.strictEqual(dim.score, 0, '受限类目合规分应为 0');
    assert(/受限/.test(dim.why));
  });

  console.log('\n[阶段五] 缺数据不冒充');
  await t('完全没数据时不给综合分', function () {
    const r = SC.scoreProduct({ name: '空产品' });
    assert.strictEqual(r.total, null, '无数据不应给综合分');
    assert.strictEqual(r.grade, '数据不足');
    assert.strictEqual(r.coverage, 0);
    assert(r.missing.length >= 5, '应列出缺失项');
  });

  await t('缺数据的维度标 null 而不是 0 分', function () {
    const r = SC.scoreProduct({ monthlySales: 2000 });
    const noProfit = r.dims.find(function (d) { return d.key === 'profit'; });
    assert.strictEqual(noProfit.score, null, '缺毛利数据应为 null，不能算 0 分');
    assert(noProfit.missing, '应说明缺什么');
  });

  await t('覆盖率不足 60% 时拒绝给综合分', function () {
    /* 只给一个低权重维度（资金占用 5%），覆盖率极低 */
    const r = SC.scoreProduct({ firstBatchCost: 20000 });
    assert(r.coverage < 60, '前提：覆盖率应很低，实际 ' + r.coverage);
    assert.strictEqual(r.total, null, '覆盖率不足不应给综合分');
    assert.strictEqual(r.usable, false);
  });

  await t('缺失项会转成「去补什么」的建议', function () {
    const r = SC.scoreProduct({ monthlySales: 1000 });
    assert(r.nextSteps.length >= 1);
    assert(/补齐数据/.test(r.nextSteps[0]), '第一条应提示补数据');
  });

  console.log('\n[阶段五] 权重可调');
  await t('调整权重后分数真实变化', function () {
    const base = SC.scoreProduct(GOOD);
    /* 把利润权重拉满，其他压到极低 */
    const w = {}; Object.keys(SC.DEFAULT_WEIGHTS).forEach(function (k) { w[k] = 0.001; });
    w.profit = 1;
    const custom = SC.scoreProduct(GOOD, w);
    const profitScore = base.dims.find(function (d) { return d.key === 'profit'; }).score;
    assert(Math.abs(custom.total - profitScore) <= 1, '利润权重独占时总分应≈利润分，实际 ' + custom.total + ' vs ' + profitScore);
  });

  await t('批量评估按总分排序，数据不足排最后', function () {
    const r = SC.scoreList([{ name: '无数据产品' }, GOOD,
      Object.assign({}, GOOD, { name: '中等产品', monthlySales: 800, reviews: 900, margin: 0.25 })]);
    assert(r.ok);
    assert.strictEqual(r.rows[0].name, '便携麦克风', '最高分应排第一');
    assert.strictEqual(r.rows[r.rows.length - 1].name, '无数据产品', '无数据应排最后');
  });

  await t('等级划分合理', function () {
    assert.strictEqual(SC.gradeOf(0.9).grade, '推荐开发');
    assert.strictEqual(SC.gradeOf(0.65).grade, '值得调研');
    assert.strictEqual(SC.gradeOf(0.5).grade, '谨慎评估');
    assert.strictEqual(SC.gradeOf(0.2).grade, '不建议');
    assert.strictEqual(SC.gradeOf(null).grade, '数据不足');
  });

  console.log('\n[阶段五] 接口与 Agent 工具');
  const srv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  await t('评分接口已注册', function () {
    const api = fs.readFileSync(path.join(ROOT, 'lib/selection-api.js'), 'utf8');
    ['selection.score.calc', 'selection.score.batch', 'selection.score.weights'].forEach(function (a) {
      assert(api.indexOf("'" + a + "'") >= 0, '缺接口 ' + a);
    });
  });
  await t('选品 Agent 能用评分工具', function () {
    const chat = fs.readFileSync(path.join(ROOT, 'lib/agent-chat.js'), 'utf8');
    assert(/selection\.score/.test(chat), '选品 Agent 应能调评分工具');
    const at = fs.readFileSync(path.join(ROOT, 'lib/agent-tools.js'), 'utf8');
    assert(/id: 'selection\.score'/.test(at), '缺 selection.score 工具定义');
  });

  console.log('\n[阶段五] 界面渲染');
  await t('界面能渲染分数、依据、缺失项', async function () {
    const mk = function () {
      return { innerHTML: '', value: '', dataset: {}, style: {},
        classList: { toggle() {}, add() {}, remove() {} }, addEventListener() {},
        insertAdjacentHTML() {}, querySelectorAll() { return []; }, querySelector() { return null; }, click() {} };
    };
    const els = {};
    ['view-root', 'modal-root', 'toast-root', 'view-title', 'btn-notify'].forEach(function (k) { els[k] = mk(); });
    const document = { readyState: 'complete', getElementById: function (a) { return els[a] || null; },
      querySelectorAll() { return []; }, querySelector() { return null; },
      addEventListener() {}, createElement: mk, body: { appendChild() {} } };
    const sb = { window: null, document: document, console: console,
      fetch: async function () { return { json: async function () { return {}; } }; },
      setTimeout: setTimeout, clearTimeout: clearTimeout, setInterval: setInterval, clearInterval: clearInterval,
      URL: URL, Blob: function () {}, navigator: {}, TextEncoder: TextEncoder, Date: Date, Math: Math,
      JSON: JSON, Object: Object, Array: Array, String: String, Number: Number, Promise: Promise,
      confirm: function () { return true; }, atob: function (x) { return x; },
      localStorage: { getItem() { return null; }, setItem() {} } };
    sb.window = sb; sb.globalThis = sb;
    vm.createContext(sb);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/js/core.js'), 'utf8'), sb, { filename: 'core.js' });
    const cap = { html: null };
    sb.window.App.modal = function (o) { cap.html = o.body; };
    /* 前端必须调后端真实计算，不能在本地自己算 */
    let called = null;
    sb.window.App.call = async function (action, p) {
      called = action;
      if (action === 'selection.score.calc') return SC.scoreProduct(p.product, p.weights);
      if (action === 'selection.score.weights') return { ok: true, weights: SC.DEFAULT_WEIGHTS, names: SC.DIM_NAMES };
      return { ok: true };
    };
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/js/selection-score-ui.js'), 'utf8'), sb, { filename: 'selection-score-ui.js' });
    sb.window.SelectionScoreUI.bind();
    const A = sb.window.Views.actions.sc;
    assert(A, 'sc 动作表未注册');
    A['sc.sample']();
    await new Promise(function (r) { setTimeout(r, 30); });
    assert.strictEqual(called, 'selection.score.calc', '前端应调用后端计算，不能本地算');
    const h = cap.html || '';
    assert(/市场需求/.test(h) && /利润空间/.test(h), '应渲染各维度');
    assert(/权重 /.test(h), '应显示权重');
    assert(/分/.test(h), '应显示分数');
  });

  await t('源码未在本地私自算分（必须走后端）', function () {
    const src = fs.readFileSync(path.join(ROOT, 'public/js/selection-score-ui.js'), 'utf8');
    assert(/selection\.score\.calc/.test(src), '应调用后端接口');
    assert(!/DEFAULT_WEIGHTS\s*=|0\.18,\s*0\.18/.test(src), '前端不应复制一份权重算法');
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exit(1);
})().catch(function (e) {
  console.error('  ✗ 测试异常：' + e.message);
  process.exit(1);
});
