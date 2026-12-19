/* 选品工作台 · DOM 视图渲染冒烟测试（零依赖手写 DOM 桩） */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0, fail = 0;
function test(name, fn) { try { fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.error('  ✗ ' + name + ' :: ' + e.message); fail++; } }

function makeElement(id) {
  return { id, innerHTML: '', value: '', checked: false, hidden: false, files: [],
    classList: { toggle() {}, add() {}, remove() {} }, addEventListener() {},
    querySelectorAll() { return []; }, querySelector() { return null; }, dataset: {},
    insertAdjacentHTML() {}, remove() {}, click() {}, setAttribute() {}, style: {} };
}
const els = {};
['view-root', 'modal-root', 'toast-root', 'view-title', 'btn-notify', 'sel-export-menu'].forEach(function (id) { els[id] = makeElement(id); });
const document = {
  readyState: 'complete', getElementById(id) { return els[id] || null; },
  querySelectorAll() { return []; }, querySelector() { return null; },
  addEventListener() {}, createElement() { return makeElement('new'); },
  body: { appendChild() {}, insertAdjacentHTML() {} }
};
let fetchCalls = [];
const sandbox = {
  window: null, document, console,
  fetch: async function (url, opt) {
    fetchCalls.push({ url: url, body: opt && opt.body });
    const body = JSON.parse((opt && opt.body) || '{}');
    if (body.action === 'selection.state') return { json: async () => ({ ok: true, tasks: [], templates: [], defaults: require('../lib/selection-rules').defaultRuleSet(), steps: [], statuses: {} }) };
    return { json: async () => ({ ok: false }) };
  },
  setTimeout, clearTimeout, URL, Blob: function () {}, navigator: {},
  TextEncoder, Date, Math, JSON, Object, Array, String, Number, Promise
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
sandbox.addEventListener = function () {};
sandbox.removeEventListener = function () {};
vm.createContext(sandbox);

console.log('\n[选品 DOM] 视图渲染冒烟');
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'core.js'), 'utf8'), sandbox, { filename: 'core.js' });
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'selection.js'), 'utf8'), sandbox, { filename: 'selection.js' });

test('Views.selection 函数已注册', function () {
  assert.strictEqual(typeof sandbox.Views.selection, 'function');
});
test('利润测算与开品资料视图已注册', function () {
  assert.strictEqual(typeof sandbox.Views['selection-profit'], 'function');
  assert.strictEqual(typeof sandbox.Views['selection-prd'], 'function');
});
test('动作表已注册（sel.analyze / sel.profit.edit 等）', function () {
  const A = sandbox.Views.actions.selection;
  assert.strictEqual(typeof A['sel.analyze'], 'function');
  assert.strictEqual(typeof A['sel.profit.edit'], 'function');
  assert.strictEqual(typeof A['sel.factory.approve'], 'function');
});

// 注入一个真实的任务对象后渲染
const R = require('../lib/selection-rules');
const T = require('../lib/selection-tasks');
const task = T.newTask({ name: 'DOM测试任务', marketplace: 'US', rules: R.defaultRuleSet() });
task.stepStatus.categories = '已完成';
task.stepStatus.products = '已完成';
task.filteredProducts = { rows: [{ asin: 'B0ABCDEFGP', price: 30, monthlySales: 1000, ratings: 200, stars: 4.1, hits: ['A', 'B'], reasons: ['门槛内'], site: 'US' }], counts: { A: 1, B: 1 }, hitCount: 1, multiCount: 1 };
task.positions = [{ key: 'k1', name: '浴室收纳 · 中价带 · 壁挂式', priceBand: '中价带', formFactor: '壁挂式', count: 5, medianPrice: 30, medianReviews: 200, hitDistribution: { A: 3 }, verdict: { verdict: '通过' }, profit: { status: '已计算', price: 30, preAdMargin: 0.32, billableWeightKg: 2 } }];
task.competitors = [{ asin: 'B0ABCDEFGP', title: 'Shower Caddy', brand: 'X', price: 30, selectedReason: '定位内头部', positionName: '浴室收纳', site: 'US' }];
task.prdVersions = [];
sandbox.SEL.task = task;
sandbox.SEL.defaults = R.defaultRuleSet();
sandbox.SEL.step = 'rules';

let html = '';
test('工作台页面可无异常渲染', function () {
  html = sandbox.Views.selection();
  assert.ok(html && html.length > 1000);
});
test('页面含标题与副标题', function () {
  assert.ok(html.indexOf('AI 选品与新品开发') >= 0);
  assert.ok(html.indexOf('从市场机会发现到产品规格书交付') >= 0);
});
test('页面含九个步骤节点（00-08）', function () {
  ['00', '01', '02', '03', '04', '05', '06', '07', '08'].forEach(function (code) {
    assert.ok(html.indexOf('sel-step-code">' + code + '<') >= 0 || html.indexOf('>' + code + '</span>') >= 0, '缺少步骤 ' + code);
  });
});
test('页面含顶部四个操作按钮', function () {
  ['sel.data', 'sel.save', 'sel.new', 'sel.export.menu'].forEach(function (act) {
    assert.ok(html.indexOf('data-act="' + act + '"') >= 0, '缺少按钮 ' + act);
  });
});
test('规则步骤展示绝对阈值摘要', function () {
  assert.ok(html.indexOf('绝对阈值') >= 0);
  assert.ok(html.indexOf('相对阈值') >= 0);
});
test('切到产品步骤展示七套 Filter 与命中商品', function () {
  sandbox.SEL.step = 'products';
  const h = sandbox.Views.selection();
  ['评论门槛洼地', '差评改良位', '新品已验证', '近期攒评快', '评论转化效率', 'FBA占售价', '大盘子低门槛'].forEach(function (name) {
    assert.ok(h.indexOf(name) >= 0, '缺少规则 ' + name);
  });
  assert.ok(h.indexOf('B0ABCDEFGP') >= 0);
});
test('切到利润步骤展示动态利润表与逆风按钮', function () {
  sandbox.SEL.step = 'profit';
  const h = sandbox.Views.selection();
  assert.ok(h.indexOf('动态利润表') >= 0);
  assert.ok(h.indexOf('逆风') >= 0);
  assert.ok(h.indexOf('保本广告占比') >= 0);
});
test('合规步骤含免责声明', function () {
  sandbox.SEL.step = 'compliance';
  const h = sandbox.Views.selection();
  assert.ok(h.indexOf('不替代专业法律意见') >= 0);
});
test('开品资料步骤含工厂规格书敏感检查说明', function () {
  sandbox.SEL.step = 'prd';
  const h = sandbox.Views.selection();
  assert.ok(h.indexOf('工厂规格书') >= 0);
  assert.ok(h.indexOf('人工确认') >= 0);
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
if (fail) process.exitCode = 1;
