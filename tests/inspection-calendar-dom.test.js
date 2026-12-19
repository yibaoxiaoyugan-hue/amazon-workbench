/* 我的 ASIN 巡检：促销计划日程面板 / 总日历弹窗 / 立刻巡检记录 的 DOM 冒烟测试 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'inscal-'));
process.env.LI_DATA_DIR = TMP;

let pass = 0, fail = 0;
const asyncTests = [];
function test(name, fn) { try { fn(); console.log('  ✓ ' + name); pass++; } catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; } }
function testAsync(name, fn) { asyncTests.push({ name, fn }); }

function el(id) {
  return { id, innerHTML: '', value: '', dataset: {}, textContent: '',
    classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
    addEventListener() {}, querySelectorAll() { return []; }, querySelector() { return null; },
    closest() { return null; }, setAttribute() {} };
}
const els = {};
['view-root', 'modal-root', 'toast-root', 'view-title'].forEach(function (k) { els[k] = el(k); });

const document = {
  readyState: 'complete',
  getElementById(id) { return els[id] || null; },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  addEventListener() {},
  createElement() { return el('created'); },
  body: { appendChild() {} }
};
const sandbox = {
  document, console, setTimeout, clearTimeout, URL, Blob: function () {}, navigator: {},
  TextEncoder, Date, Math, JSON, Object, Array, String, Number, Promise, Error, RegExp,
  location: { hash: '' },
  localStorage: { getItem() { return null; }, setItem() {} },
  fetch: async function (url, opt) {
    const b = JSON.parse(opt.body);
    const d = require(path.join(__dirname, '..', 'server')).dispatch;
    return { json: async function () { return await d(b.action, b.payload || {}); } };
  }
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
sandbox.window.addEventListener = function () {};
vm.createContext(sandbox);

const load = function (f) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', f), 'utf8'), sandbox, { filename: f });
};

/* 真实数据：一个本周生效的计划 + 一条巡检记录 */
const store = require('../lib/store');
const s = store.load();
const today = new Date();
const ymd = function (d) { return d.toISOString().slice(0, 10); };
s.products = [{ id: 'p1', asin: 'B0CAL00001', site: 'JP', group: 'G1', enabled: true, titleSnapshot: '日历测试商品', lastPrice: 1990,
  lastSuccessAt: new Date().toISOString(), source: 'xydc-mcp' }];
s.plans = [
  { id: 'pl1', site: 'JP', asins: ['B0CAL00001'], type: 'coupon', originalPrice: 1990, plannedCoupon: '10%',
    startDate: ymd(new Date(today.getTime() - 86400000)), endDate: ymd(new Date(today.getTime() + 86400000)),
    status: 'active', note: '本周优惠券' },
  { id: 'plX', site: 'US', asins: ['B0CAL00001'], type: 'deal', originalPrice: 1990,
    startDate: ymd(new Date(today.getTime() + 400 * 86400000)), endDate: ymd(new Date(today.getTime() + 402 * 86400000)),
    status: 'active', note: '远未来促销，不应出现在本周卡' }
];
s.mismatches = [];
s.inspectRuns = [{
  id: 'run1', at: '2026-12-08T14:20:05.000Z', startedAt: '2026-12-08T14:20:00.000Z', finishedAt: '2026-12-08T14:20:05.000Z',
  trigger: 'manual', triggerLabel: '手动巡检', actor: '运营小李', total: 2, ok: 1, fail: 1,
  failures: [{ asin: 'B0FAIL9999', errors: ['MCP 接口超时'] }], anomalies: 1, source: 'xydc-mcp'
}];
store.save(s);

load('core.js');
load('inspection.js');

/* 注入与后端 publicState 一致的 state（含 kpis） */
const core = require('../lib/core');
const viewState = JSON.parse(JSON.stringify(store.load()));
viewState.kpis = core.computeKpis(viewState);
sandbox.App.state = viewState;

console.log('\n[1] KPI 区与促销计划日程面板');
test('不再渲染「监控 ASIN」卡', function () {
  const html = sandbox.Views.inspection();
  assert(html.indexOf('监控 ASIN') < 0, '监控 ASIN 卡应已去掉');
});
test('促销计划只以下方面板呈现，并带总日历弹窗入口', function () {
  const html = sandbox.Views.inspection();
  assert(html.indexOf('kpi kpi-week') < 0, '顶部重复的促销计划卡应已移除');
  assert(html.indexOf('促销计划日程') >= 0, '缺少促销计划日程面板');
  assert(html.indexOf('data-act="cal.prev"') >= 0 && html.indexOf('data-act="cal.next"') >= 0, '缺少前后翻页');
  assert(html.indexOf('data-act="promo.calendar"') >= 0, '缺少总日历（弹窗）入口');
  assert(html.indexOf('data-act="plan.create"') >= 0, '缺少新建计划入口');
  assert(html.indexOf('本周') >= 0, '默认应为本周');
});
test('日程表按本周渲染出 7 个日期列', function () {
  const html = sandbox.Views.inspection();
  /* 表头：ASIN 列 + 7 个日期列 */
  const ths = (html.match(/<th class="(?:cal-asin-col|cal-wday|cal-today-col|[a-z-]*)"/g) || []).length;
  assert(ths >= 8, '表头应含 ASIN 列与 7 天，实际 ' + ths);
  assert(/B0CAL00001/.test(html), '应渲染出该计划对应的 ASIN 行');
});
test('本周计划在日程表里有色块，远期计划不出现在本周', function () {
  const html = sandbox.Views.inspection();
  assert(/class="bar coupon/.test(html), '本周优惠券应渲染成形色块');
  const bars = (html.match(/class="bar /g) || []).length;
  assert(bars > 0 && bars <= 3, '本周只应出现本周那条计划（实际 ' + bars + ' 块）');
});
test('翻页 / 切月 / 回到本周都真实生效', function () {
  const A = sandbox.Views.actions.inspection;
  A['cal.reset']();
  A['cal.next']();
  assert(sandbox.Views.inspection().indexOf('下周') >= 0, '应显示下周');
  assert(sandbox.Views.inspection().indexOf('data-act="cal.reset"') >= 0, '非本周应可回到本周');
  A['cal.reset']();
  assert(sandbox.Views.inspection().indexOf('本周') >= 0, '应回到本周');
  sandbox.Views.changes.calMode({ value: 'month' });
  assert(/年 \d+ 月/.test(sandbox.Views.inspection()), '应能切到月视图');
  sandbox.Views.changes.calMode({ value: 'week' });
  assert(sandbox.Views.inspection().indexOf('按周') >= 0, '应能切回周视图');
});

console.log('\n[2] 最近更新与巡检记录');
test('工具栏展示最近更新时间与巡检记录入口', function () {
  const html = sandbox.Views.inspection();
  assert(html.indexOf('最近更新：') >= 0);
  assert(html.indexOf('data-act="inspect.runs"') >= 0, '最近更新应可点开记录');
  assert(/巡检记录 1/.test(html), '应显示记录条数');
  assert(/手动巡检 · 成功 1\/2/.test(html), '应带本次巡检摘要');
});
test('巡检记录抽屉渲染成功数/失败原因/耗时', function () {
  sandbox.Views.actions.inspection['inspect.runs']();
  const html = els['modal-root'].innerHTML;
  assert(html.indexOf('巡检记录（1）') >= 0, '标题应含条数');
  assert(html.indexOf('运营小李') >= 0, '应记录使用人');
  assert(html.indexOf('成功 1/2') >= 0);
  assert(html.indexOf('MCP 接口超时') >= 0, '失败原因应原样展示');
  assert(html.indexOf('耗时 5.0 秒') >= 0);
});
test('无记录时给出空态而不是伪造一条', function () {
  sandbox.App.state.inspectRuns = [];
  sandbox.Views.actions.inspection['inspect.runs']();
  const html = els['modal-root'].innerHTML;
  assert(html.indexOf('还没有巡检记录') >= 0);
  sandbox.App.closeModal();
});

console.log('\n[3] 促销计划总日历（整月 + 节假日 + 大促）');
testAsync('打开后按月渲染，含月份切换与节假日筛选', async function () {
  const now = new Date();
  sandbox.Views.actions.inspection['promo.calendar']();
  await new Promise(function (r) { setTimeout(r, 60); });
  const html = els['modal-root'].innerHTML;
  assert(html.indexOf('促销计划总日历') >= 0, '缺少标题');
  assert(html.indexOf(now.getFullYear() + ' 年 ' + (now.getMonth() + 1) + ' 月') >= 0, '显示当前月份');
  assert(html.indexOf('data-act="pcal.prev"') >= 0 && html.indexOf('data-act="pcal.next"') >= 0, '缺少切月按钮');
  assert(html.indexOf('data-field="pcalRegion"') >= 0, '缺少国家/大促筛选');
  assert(html.indexOf('pc-grid') >= 0, '缺少整月网格');
  assert(html.indexOf('节假日与大促') >= 0, '缺少本月节假日清单');
});
testAsync('切到下一月会重新取数并更新月份', async function () {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  sandbox.Views.actions.inspection['pcal.next']();
  await new Promise(function (r) { setTimeout(r, 60); });
  const html = els['modal-root'].innerHTML;
  assert(html.indexOf(next.getFullYear() + ' 年 ' + (next.getMonth() + 1) + ' 月') >= 0, '应切换到下一月');
  sandbox.Views.actions.inspection['pcal.today']();
  await new Promise(function (r) { setTimeout(r, 60); });
  assert(els['modal-root'].innerHTML.indexOf(now.getFullYear() + ' 年 ' + (now.getMonth() + 1) + ' 月') >= 0, '回到本月应生效');
});
testAsync('12 月能看到圣诞与黑五网一（含大促）', async function () {
  sandbox.InspectionCalendar.state.year = 2026;
  sandbox.InspectionCalendar.state.month = 12;
  sandbox.InspectionCalendar.draw();
  await new Promise(function (r) { setTimeout(r, 60); });
  const html = els['modal-root'].innerHTML;
  assert(/Christmas|圣诞节/.test(html), '12 月应出现圣诞节');
  assert(html.indexOf('本月节假日与大促') >= 0);
  sandbox.Views.changes.pcalRegion({ value: 'JP' });
  const jp = els['modal-root'].innerHTML;
  assert(jp.indexOf('日本') >= 0);
  assert(jp.indexOf('Weihnachtstag') < 0, '筛选日本后不应再出现德国节假日');
  assert(jp.indexOf('Boxing Day') < 0, '筛选日本后不应再出现英国节假日');
  sandbox.Views.changes.pcalRegion({ value: 'all' });
  sandbox.App.closeModal();
  assert.strictEqual(els['modal-root'].innerHTML, '');
});

(async function run() {
  for (const t of asyncTests) {
    try { await t.fn(); console.log('  ✓ ' + t.name); pass++; }
    catch (e) { console.log('  ✗ ' + t.name + ' — ' + e.message); fail++; }
  }
  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  process.exit(fail ? 1 : 0);
})();
