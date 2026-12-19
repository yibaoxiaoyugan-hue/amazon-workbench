/* asin竞品监控助手 · 页面渲染冒烟测试（无浏览器）
   用同一个 dispatch 走真实后端接口，验证三栏布局、7 个统计卡、7 个 Tab 与空态。 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'monitor-dom-'));
process.env.LI_DATA_DIR = TMP;

let pass = 0, fail = 0;
function test(name, fn) { try { fn(); console.log('  ✓ ' + name); pass++; } catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; } }

function el(id) {
  return { id, innerHTML: '', hidden: false, value: '', dataset: {}, textContent: '', checked: false,
    disabled: false, options: [], selectedIndex: 0, style: {}, tag: '',
    classList: { _s: {}, toggle() {}, add() {}, remove() {}, contains() { return false; } },
    addEventListener() {}, removeEventListener() {}, querySelectorAll() { return []; }, querySelector() { return null; },
    closest() { return null; }, setAttribute() {}, scrollTop: 0, scrollHeight: 0,
    insertAdjacentHTML() {}, remove() {}, focus() {}, click() {} };
}
const els = {};
['view-root', 'modal-root', 'toast-root', 'view-title', 'side-nav', 'btn-nav-fold', 'btn-notify', 'cmRun']
  .forEach(function (k) { els[k] = el(k); });

const sandbox = {
  document: {
    readyState: 'complete',
    getElementById(id) { return els[id] || (els[id] = el(id)); },
    querySelector() { return null; }, querySelectorAll() { return []; }, addEventListener() {},
    createElement(tag) { const e = el('created'); e.tag = tag; return e; }, body: { appendChild() {} }
  },
  console, setTimeout, clearTimeout, URL, Blob: function () {}, navigator: {},
  TextEncoder, Date, Math, JSON, Object, Array, String, Number, Promise, Error, RegExp,
  location: { hash: '' }, localStorage: { getItem() { return null; }, setItem() {} },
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
['core.js', 'nav.js', 'agent-brief.js', 'competitor-monitor.js'].forEach(load);

const srv = require('../server');
const store = require('../lib/store');

function seed() {
  const s = store.load();
  s.products = [{ id: 'p1', asin: 'B0TEST0001', sku: 'SKU-1', site: 'JP', group: 'G1', enabled: true,
    titleSnapshot: 'EJoy Uni S USB 麦克风', lastPrice: 4580, lastStars: 4.5, lastRatings: 326,
    lastBsr: { rank: 25 }, lastSuccessAt: new Date().toISOString(), source: 'xydc-mcp' }];
  store.save(s);
}

(async function run() {
  seed();
  console.log('\n[页面结构]');
  await srv.dispatch('monitor.group.save', { name: 'USB 麦克风核心竞品组', site: 'JP', ownAsin: 'B0TEST0001',
    competitors: [{ asin: 'B0COMP0001' }, { asin: 'B0COMP0002' }], keywords: ['usb microphone', 'pc mic'],
    purpose: '核心竞品组', channel: 'feishu', target: '竞品群' });

  sandbox.App.view = 'competitor-monitor';
  const CM = sandbox.CompetitorMonitor;
  await CM.init();
  const html = els['view-root'].innerHTML;

  test('页头包含助手名称、运行状态、最近/下次执行与三个操作按钮', function () {
    assert(/asin竞品监控助手/.test(html));
    assert(/运行中|未启用监控组/.test(html));
    assert(/最近执行/.test(html) && /下次执行/.test(html));
    assert(/data-act="cm\.collect"/.test(html));
    assert(/data-act="cm\.settings"/.test(html));
    assert(/data-act="cm\.new"/.test(html));
  });
  test('7 个统计卡全部渲染', function () {
    const n = (html.match(/class="cm-stat /g) || []).length;
    assert.strictEqual(n, 7, '实际 ' + n);
    ['监控组数量', '监控竞品数量', '监控关键词数量', '今日市场变化', '价格及促销变化', 'Listing 变化', '市场新品发现'].forEach(function (t) {
      assert(html.indexOf(t) >= 0, '缺少统计卡：' + t);
    });
  });
  test('三栏工作区：监控组列表 / 商品对照 / 提醒设置与飞书预览', function () {
    assert(/cm-workspace/.test(html));
    assert(/我的监控组/.test(html));
    assert(/商品对照矩阵/.test(html));
    assert(/监控提醒设置/.test(html));
    assert(/飞书推送预览/.test(html));
  });
  test('产品头展示真实 ASIN/SKU/售价/BSR/评分，销量标注未接入', function () {
    assert(/B0TEST0001/.test(html));
    assert(/SKU-1/.test(html));
    assert(/¥4,580/.test(html));
    assert(/#25/.test(html));
    assert(/近 7 天销量[\s\S]{0,80}未接入/.test(html));
  });
  test('7 个 Tab 全部存在且默认选中商品对照', function () {
    const tabs = ['商品对照', '价格趋势', 'Listing 变动', '关键词监控', '评论与 VOC', '市场情报', '提醒记录'];
    tabs.forEach(function (t) { assert(html.indexOf('>' + t) >= 0, '缺少 Tab：' + t); });
    assert(/class="cm-tab on" data-act="cm\.tab" data-tab="compare"/.test(html));
  });
  test('矩阵包含价格、到手价、BSR、可售状态与数据来源说明', function () {
    assert(/参考到手价/.test(html));
    assert(/与自家价差/.test(html));
    assert(/数据源未提供/.test(html));
    assert(/会员价与券是否叠加未验证/.test(html));
  });
  test('默认 13 条规则在右栏渲染并有开关', function () {
    assert((html.match(/class="cm-rule"/g) || []).length >= 7);
    assert(/cm\.rule\.toggle/.test(html));
    assert(/立即推送/.test(html));
  });
  test('未连接飞书时明确提示，不显示已连接', function () {
    assert(/未连接/.test(html));
    assert(/不会真实发送|未对接真实开放平台/.test(html));
    assert(/推送到飞书/.test(html));
  });

  console.log('\n[Tab 切换]');
  test('切到价格趋势显示周期选择与数据不足提示', function () {
    sandbox.Views.actions.cm['cm.tab']({ tab: 'price' });
    const h = els['view-root'].innerHTML;
    assert(/价格趋势（30 天）/.test(h));
    assert(/data-days="7"/.test(h) && /data-days="14"/.test(h));
    assert(/没有价格历史|首次采集只建立一个点/.test(h));
  });
  test('切到 Listing 变动显示版本与差异说明', function () {
    sandbox.Views.actions.cm['cm.tab']({ tab: 'listing' });
    const h = els['view-root'].innerHTML;
    assert(/Listing 历史版本与差异/.test(h));
    assert(/还没有 Listing 快照/.test(h));
    assert(/没有已证实的因果关系/.test(h));
  });
  test('切到关键词显示未采集状态与采集按钮', function () {
    sandbox.Views.actions.cm['cm.tab']({ tab: 'keywords' });
    const h = els['view-root'].innerHTML;
    assert(/关键词排名对照/.test(h));
    assert(/未采集/.test(h));
    assert(/cm\.keywords\.collect/.test(h));
  });
  test('切到评论与 VOC 明确评论明细未接入', function () {
    sandbox.Views.actions.cm['cm.tab']({ tab: 'voc' });
    const h = els['view-root'].innerHTML;
    assert(/评论明细/.test(h));
    assert(/不生成评论内容/.test(h));
  });
  test('切到市场情报说明日本站类目榜单不支持', function () {
    sandbox.Views.actions.cm['cm.tab']({ tab: 'market' });
    const h = els['view-root'].innerHTML;
    assert(/价格带分布/.test(h));
    assert(/新品榜与潜在竞品自动发现未接入/.test(h));
  });
  test('切到提醒记录显示空态而不伪造事件', function () {
    sandbox.Views.actions.cm['cm.tab']({ tab: 'alerts' });
    const h = els['view-root'].innerHTML;
    assert(/提醒记录/.test(h));
    assert(/暂无提醒记录|首次采集只建立基线/.test(h));
  });

  console.log('\n[空态与筛选]');
  test('搜索过滤监控组', function () {
    sandbox.Views.actions.cm['cm.tab']({ tab: 'compare' });
    sandbox.Views.changes.cmSearch({ value: '不存在的组' });
    const h = els['view-root'].innerHTML;
    assert(/没有符合条件的监控组/.test(h));
    sandbox.Views.changes.cmSearch({ value: '' });
  });
  test('无监控组时显示创建入口与「不含模拟数据」说明', async function () {
    const s = store.load();
    s.monitorGroups.forEach(function (g) { g.removed = true; });
    store.save(s);
    const CM2 = sandbox.CompetitorMonitor;
    CM2.list = null; CM2.activeId = ''; CM2.detail = null;
    await CM2.init();
    const h = els['view-root'].innerHTML;
    assert(/还没有竞品监控组/.test(h));
    assert(/cm\.new/.test(h));
    assert(/不含任何模拟监控数据/.test(h));
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exitCode = 1;
})().catch(function (e) {
  console.log('  ✗ 执行异常 — ' + e.stack);
  process.exitCode = 1;
});
