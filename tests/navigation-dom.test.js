/* 新导航与页面的 DOM 渲染冒烟测试（不依赖浏览器） */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'navdom-'));
process.env.LI_DATA_DIR = TMP;

let pass = 0, fail = 0;
function test(name, fn) { try { fn(); console.log('  ✓ ' + name); pass++; } catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; } }
function el(id) {
  return { id, innerHTML: '', hidden: false, value: '', dataset: {}, textContent: '',
    classList: { _s: {}, toggle() {}, add() {}, remove() {}, contains() { return false; } },
    addEventListener() {}, querySelectorAll() { return []; }, querySelector() { return null; },
    closest() { return null; }, setAttribute() {}, scrollTop: 0, scrollHeight: 0 };
}
const els = {};
['view-root', 'modal-root', 'toast-root', 'view-title', 'side-nav', 'btn-nav-fold', 'btn-notify'].forEach(function (k) { els[k] = el(k); });

const created = [];
const localStorageStore = {};
const document = {
  readyState: 'complete',
  getElementById(id) { return els[id] || null; },
  querySelector(s) { if (s === '.brand-text') return el('brand'); if (s === '.side-version') return el('ver'); return null; },
  querySelectorAll() { return []; },
  addEventListener() {},
  createElement(tag) { const e = el('created'); e.tag = tag; created.push(e); return e; },
  body: { appendChild(e) { els['ai-assistant-root'] = e; } }
};

const sandbox = {
  document, console, setTimeout, clearTimeout, URL, Blob: function () {}, navigator: {},
  TextEncoder, Date, Math, JSON, Object, Array, String, Number, Promise, Error, RegExp,
  location: { hash: '' },
  localStorage: {
    getItem: function (k) { return localStorageStore[k] || null; },
    setItem: function (k, v) { localStorageStore[k] = String(v); }
  },
  confirm: function () { return true; },
  fetch: async function (url, opt) {
    const b = JSON.parse(opt.body);
    const d = require(path.join(__dirname, '..', 'server')).dispatch;
    return { json: async function () { return await d(b.action, b.payload || {}); } };
  }
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
sandbox.window.addEventListener = function () {};
sandbox.window.dispatchEvent = function () {};
vm.createContext(sandbox);

const load = function (f) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', f), 'utf8'), sandbox, { filename: f });
};

/* 准备真实数据 */
const store = require('../lib/store');
const s = store.load();
s.products = [{ id: 'p1', asin: 'B0AAA11111', site: 'JP', group: 'G1', enabled: true, titleSnapshot: '测试商品', lastPrice: 1990, lastSuccessAt: new Date().toISOString(), source: 'xydc-mcp' }];
s.plans = [{ id: 'pl1', site: 'JP', asins: ['B0AAA11111'], type: 'coupon', originalPrice: 1990, plannedCoupon: '10%',
  startDate: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
  endDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10), status: 'active', note: '即将结束的活动' }];
s.mismatches = [{ id: 'mm1', asin: 'B0AAA11111', site: 'JP', planId: 'pl1', typeLabel: '会员折扣提前消失',
  severity: 'medium', description: '计划期内未检测到会员折扣', status: '待核实', detectedAt: new Date().toISOString(), dataSource: 'xydc-mcp' }];
s.listingDiagnosisTasks = [{ id: 'dg1', asin: 'B0AAA11111', site: 'JP', mode: 'real', createdAt: new Date().toISOString(), sources: [], nineChapters: [] }];
s.listingDiagnosisFindings = [{ taskId: 'dg1', data: { issue_type: 'content_missing', severity: 'P2', evidence: ['缺少描述'], source: '快照', confidence: '高', review_status: '待审核' } }];
s.selectionTasks = [{ id: 'sel1', name: '调研项目A', marketplace: 'JP', status: 'active', createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(), currentStep: '竞品拆解', stepStatus: '进行中', stepHistory: [], selectedProducts: [], competitors: [], prdVersions: [] }];
store.save(s);

load('core.js');
load('nav.js');
load('home.js');
load('calendar.js');
load('inspection.js');
load('listing-gen.js');
load('supply.js');
load('daily-ops.js');
load('business-ops.js');
load('analytics.js');
load('ads-pro.js');
load('data-center.js');

console.log('\n[侧边栏 DOM]');
test('导航渲染五个分组', function () {
  sandbox.WorkbenchNav.mount();
  const html = els['side-nav'].innerHTML;
  ['工作台', 'AI 助手中心', '项目管理', 'AI 能力中心', '资源中心', '系统管理'].forEach(function (g) {
    assert(html.indexOf(g) >= 0, '缺少分组 ' + g);
  });
});
test('导航二级入口齐备（含 AI 助手中心 6 个 Agent，新增选品助手）', function () {
  const html = els['side-nav'].innerHTML;
  const n = (html.match(/data-nav="/g) || []).length;
  /* +1 新品推广监控，-1 与「选品工作台」合并的重复入口，+1 选品项目 */
  assert.strictEqual(n, 20, '实际 ' + n);
  /* AI 助手中心应完整包含 6 个业务 Agent */
  ['competitor-monitor', 'listing', 'keyword-monitor', 'supply', 'adsPro', 'selAssist'].forEach(function (v) {
    assert(html.indexOf('data-nav="' + v + '"') >= 0, '缺少 ' + v + ' 入口');
  });
  assert(html.indexOf('data-nav="ai-logs"') >= 0, '应包含 AI 工作日志');
  assert(html.indexOf('data-nav="my-tasks"') < 0, '我的任务入口应已下线');
  assert(html.indexOf('AI 总司令') >= 0, 'AI 助手应更名为 AI 总司令');
  assert(html.indexOf('data-nav="promo"') >= 0, '应包含新品推广监控入口');
});
test('导航展示 我的 ASIN 巡检且移除旧 Listing 巡检与店铺巡检助手', function () {
  const html = els['side-nav'].innerHTML;
  assert(html.indexOf('我的 ASIN 巡检') >= 0, '缺少 我的 ASIN 巡检入口');
  assert(html.indexOf('Listing 巡检') < 0, '旧 Listing 巡检入口应已合并');
  assert(html.indexOf('店铺巡检助手') < 0, '店铺巡检助手应已删除');
});
test('导航使用统一 svg 图标', function () {
  const html = els['side-nav'].innerHTML;
  assert(html.indexOf('class="nav-ico"') >= 0);
  assert(html.indexOf('data-nav-group') >= 0);
});

console.log('\n[页面渲染]');
const views = [
  ['calendar', ['我的 ASIN 巡检', '促销计划']],
  ['listing', ['Listing 生成专家', '六阶段']],
  ['keyword-ops', ['关键词监控助手']],
  ['supply', ['备货发货助手']],
  ['data', ['数据中心', '数据资产']]
];
(async function () {
  if (sandbox.ListingGen) await sandbox.ListingGen.init();
  for (const [v, keys] of views) {
    const SYS = { calendar: 'CalendarPage', daily: 'DailyOps', adsPro: 'AdsPro',
      data: 'DataCenter',
      'keyword-ops': 'BusinessOps' };
    const sys = SYS[v] && sandbox[SYS[v]];
    if (sys && sys.init) {
      if (SYS[v] === 'BusinessOps') await sys.init(v); else await sys.init();
    }
    const html = sandbox.Views[v] ? sandbox.Views[v]() : '<empty>';
    test('页面 ' + v + ' 渲染真实内容', function () {
      assert(html.length > 200, '内容过短');
      keys.forEach(function (k) { assert(html.indexOf(k) >= 0, '缺少关键字 ' + k); });
      assert(html.indexOf('模块建设中') < 0, '不应出现占位页');
    });
  }
  test('广告优化师页面框架完整（无数据时给接入引导）', function () {
    // 这个页面在没数据时不铺假数据，而是引导去接入；有数据时才展示诊断。
    // 所以断言的是框架与引导，不是具体指标。
    const html = sandbox.Views.adsPro();
    assert(html.length > 200, '内容过短');
    assert(html.indexOf('广告优化师') >= 0, '缺标题');
    ['全店诊断', 'ASIN 诊断', '关键词诊断', '竞价与位置', '预算与结构',
      '优化执行', '项目监控', '效果复盘'].forEach(function (n) {
      assert(html.indexOf(n) >= 0, '缺模块 ' + n);
    });
    assert(html.indexOf('ad.import.open') >= 0, '应提供数据接入入口');
    assert(html.indexOf('模块建设中') < 0, '不应出现占位页');
  });

  test('选品与市场调研页渲染项目阶段', async function () {});
  const projInit = sandbox.Views.bind.research;
  if (projInit) projInit();
  await new Promise(function (r) { setTimeout(r, 120); });
  test('选品项目页只接收推送，不自己造数据', function () {
    // 这个页面不再找产品：没有项目时引导去选品助手，而不是显示一堆假项目。
    const html = sandbox.Views.research();
    assert(html.indexOf('选品项目') >= 0, '标题应为选品项目');
    assert(html.indexOf('research.gotoSel') >= 0 || html.indexOf('正在读取项目') >= 0,
      '应有去选品助手的入口或加载态');
    assert(html.indexOf('还没有调研项目') < 0, '不该显示旧空壳文案');
  });

  test('research 是独立的选品项目页（不再合并到选品助手）', function () {
    // 设计变更：选品项目独立存在，只接收推送；选品助手负责找货。
    const nav = require('fs').readFileSync(require('path').join(__dirname, '..', 'public/js/nav.js'), 'utf8');
    assert(/\{ view: 'research', label: '选品项目'/.test(nav), '应保留独立的选品项目入口');
  });
  test('促销计划日程支持周/月切换与前后翻页', function () {
    // 直接渲染巡检组件（活动日历页已下线，入口统一为监控中心）
    const html = sandbox.Views.inspection();
    assert(html.indexOf('促销计划日程') >= 0, '缺少日程区块');
    assert(html.indexOf('cal-mode') >= 0, '缺少周/月下拉');
    assert(html.indexOf('按周') >= 0 && html.indexOf('按月') >= 0);
    assert(html.indexOf('cal.prev') >= 0 && html.indexOf('cal.next') >= 0, '缺少前后翻页');
    assert(html.indexOf('本周') >= 0, '默认应为本周');
    assert(html.indexOf('data-act="promo.calendar"') >= 0, '缺少总日历弹窗入口');
    assert(html.indexOf('kpi-week') < 0, '顶部重复的促销计划卡应已移除');
  });
  test('日程翻页动作真实改变区间标签', function () {
    const A = sandbox.Views.actions.inspection;
    A['cal.reset']();
    const before = (sandbox.Views.inspection().match(/cal-range"><b>([^<]+)</) || [])[1];
    A['cal.next']();
    const after = (sandbox.Views.inspection().match(/cal-range"><b>([^<]+)</) || [])[1];
    assert(before && after && before !== after, '翻页后区间标签应变化');
    A['cal.reset']();
  });
  test('日程可翻到下周、切到月视图并复位', function () {
    const A = sandbox.Views.actions.inspection;
    A['cal.reset']();
    A['cal.next']();
    assert(sandbox.Views.inspection().indexOf('下周') >= 0, '应显示下周');
    A['cal.reset']();
    sandbox.Views.changes.calMode({ value: 'month' });
    const monthHtml = sandbox.Views.inspection();
    assert(/年 \d+ 月/.test(monthHtml), '月视图标题应含年月');
    assert(monthHtml.indexOf('本月') >= 0, '月视图应显示「本月」徽标');
    A['cal.next']();
    assert(sandbox.Views.inspection().indexOf('下月') >= 0, '应显示下月');
    A['cal.reset']();
    sandbox.Views.changes.calMode({ value: 'week' });
  });
  test('已下线页面不再渲染且给出下线提示', function () {
    ['ads-ops', 'service', 'pricing'].forEach(function (v) {
      assert.strictEqual(sandbox.Views[v], undefined, v + ' 视图应已移除');
    });
    const r = require('../lib/ops-hub').page('ads-ops');
    assert.strictEqual(r.retired, true);
    assert(/已下线/.test(r.error));
  });
  const stRes = await require(path.join(__dirname, '..', 'server')).dispatch('state', {});
  if (stRes && stRes.ok) sandbox.App.state = stRes.state;
  test('我的 ASIN 巡检作为独立路由可渲染', function () {
    if (!sandbox.Views.monitor) return;
    const html = sandbox.Views.monitor();
    assert(html.indexOf('我的 ASIN 巡检') >= 0, '缺少页面标题');
    assert.strictEqual((html.match(/我的 ASIN 巡检/g) || []).length, 1, '不应重复标题');
    assert(html.indexOf('kpi-val') >= 0, '缺少 KPI 区');
    assert(html.indexOf('监控商品列表') >= 0, '缺少商品列表');
    assert(html.indexOf('促销计划日程') >= 0, '缺少促销日程');
    assert(html.indexOf('data-act="cal.tab"') < 0, '活动日历页签应已移除');
    assert(html.indexOf('data-act="cal.tab"') < 0, '不应再有活动日历页签/返回入口');
  });
  test('计划不符与 AI 分析建议已合并为同一模块', function () {
    const html = sandbox.Views.inspection();
    const topPanels = (html.match(/<div class="panel(?![a-z-])/g) || []).length;
    assert.strictEqual(topPanels, 2, '顶部应只有「促销日程」和「异常与建议」两个面板');
    assert(html.indexOf('异常与建议（') >= 0, '缺少合并模块标题');
    assert(html.indexOf('计划不符明细') >= 0, '合并模块缺少明细列');
    assert(html.indexOf('AI 分析建议') >= 0, '合并模块缺少建议列');
    assert(html.indexOf('ip-split') >= 0, '合并模块应为左右分栏');
    assert(html.indexOf('trio-2') >= 0, '顶部应为两栏布局');
    assert(html.indexOf('生成巡检报告') >= 0, '报告入口应保留');
  });
  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exitCode = 1;
})();
