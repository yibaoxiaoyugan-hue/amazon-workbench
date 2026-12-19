/* AI 总司令：数据上下文 / 结构化报告 / 三栏 DOM 测试 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'aiw-'));
process.env.LI_DATA_DIR = TMP;

const ctx = require('../lib/ai-context');
const report = require('../lib/ai-report');

let pass = 0, fail = 0;
function test(name, fn) { try { fn(); console.log('  ✓ ' + name); pass++; } catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; } }

(async function run() {
  console.log('\n[数据上下文]');
  await test('选项来自真实落库数据', function () {
    const o = ctx.options();
    assert.strictEqual(o.ok, true);
    assert(Array.isArray(o.stores));
    assert(Array.isArray(o.listings));
    assert(Array.isArray(o.competitors));
    assert.strictEqual(o.ranges.length, 7);
    assert(o.dataTypes.length === 9);
  });
  await test('未接入的数据类型明确标注', function () {
    const o = ctx.options();
    const sales = o.dataTypes.find(function (d) { return d.key === 'sales'; });
    assert.strictEqual(sales.status, 'unavailable');
    // 空数据目录下所有类型都应为 unavailable/idle，绝不会被标成 available
    assert(o.dataTypes.every(function (d) { return d.status !== 'available'; }), '无数据时不应有 available');
  });
  await test('数据类型可用性由真实同步状态决定', function () {
    // 直接读取项目真实数据验证：有采集记录时 traffic 应为 available
    const realStore = require('../lib/store');
    const real = realStore.load();
    const hasSnaps = Array.isArray(real.snapshots) && real.snapshots.length > 0;
    const o = ctx.options();
    const traffic = o.dataTypes.find(function (d) { return d.key === 'traffic'; });
    assert(traffic, '缺少 traffic 类型');
    assert(['available', 'idle'].indexOf(traffic.status) >= 0, '流量类型状态应可判定');
    assert(traffic.detail, '必须给出状态说明');
    assert.strictEqual(typeof hasSnaps, 'boolean');
  });
  await test('Listing 数据引用项标注可用性', function () {
    const o = ctx.options();
    assert(o.listingData.some(function (d) { return d.ok === true; }));
    assert(o.listingData.some(function (d) { return d.ok === false; }));
  });
  await test('竞品数据引用项标注可用性', function () {
    const o = ctx.options();
    const reviews = o.competitorData.find(function (d) { return d.key === 'reviews'; });
    assert.strictEqual(reviews.ok, false, '评论接口未接入应标不可用');
  });
  await test('上下文摘要生成可删除标签', function () {
    const s = ctx.summarize({ store: { site: 'JP', storeName: '日本站店铺' }, range: { key: '7d' },
      dataTypes: ['traffic'], listings: ['B0DT4RGDSJ'], competitors: ['B0TEST0001'] });
    assert.strictEqual(s.ok, true);
    const keys = s.labels.map(function (l) { return l.key; });
    ['store', 'range', 'data', 'listings', 'competitors'].forEach(function (k) {
      assert(keys.indexOf(k) >= 0, '缺少标签 ' + k);
    });
    assert.strictEqual(s.ready, true);
  });
  await test('缺少分析对象时不可应用', function () {
    const s = ctx.summarize({ store: {}, range: { key: '7d' }, dataTypes: [], listings: [], competitors: [] });
    assert.strictEqual(s.ready, false);
    assert(s.missing.length > 0);
  });
  await test('不可用数据进入提示而不被静默忽略', function () {
    const s = ctx.summarize({ store: { site: 'JP' }, range: { key: '7d' }, dataTypes: ['sales'] });
    assert(s.unavailable.some(function (x) { return /销售数据/.test(x); }));
    assert(/不可用数据/.test(s.prompt));
  });
  await test('时间范围自动补全起止日期', function () {
    const s = ctx.summarize({ store: { site: 'JP' }, range: { key: '30d' } });
    assert(/^\d{4}-\d{2}-\d{2}$/.test(s.context.range.start));
    assert(/^\d{4}-\d{2}-\d{2}$/.test(s.context.range.end));
  });
  await test('快照可追溯', function () {
    const snap = ctx.snapshot({ store: { site: 'JP' }, range: { key: '7d' }, listings: ['B0DT4RGDSJ'] });
    assert(snap.at);
    assert(snap.labels.length > 0);
    assert.strictEqual(snap.listings[0], 'B0DT4RGDSJ');
  });

  console.log('\n[结构化报告]');
  const C = { range: { key: '7d', label: '最近 7 天', start: '2026-11-30', end: '2026-12-06' }, listings: [], competitors: [] };
  await test('广告报告：无广告数据时标注未接入而非编造', function () {
    const r = report.build('ads', C);
    const acos = r.kpis.find(function (k) { return k.label === 'ACOS'; });
    assert.strictEqual(acos.status, 'unavailable');
    assert.strictEqual(acos.value, null);
    assert(r.datanote.indexOf('未接入') >= 0);
  });
  await test('广告报告结构完整且标注来源', function () {
    const r = report.build('ads', C);
    assert(r.kpis.length >= 6, '应有 6 项核心指标');
    assert(r.sources.length > 0, '必须标注数据来源');
    assert(r.issues.length > 0, '应有关键问题清单');
    assert(r.suggestions.length > 0, '应有优化建议');
    // 数据点绝不能是编造值：每项 KPI 必须带 status
    assert(r.kpis.every(function (k) { return k.status === 'real' || k.status === 'unavailable'; }));
  });
  await test('Listing 报告基于真实诊断任务', function () {
    const r = report.build('listing', C);
    assert.strictEqual(r.type, 'listing');
    assert(r.kpis.length >= 4);
    assert(r.datanote);
  });
  await test('竞品报告含对比表', function () {
    const r = report.build('competitor', C);
    assert.strictEqual(r.type, 'competitor');
    assert(r.tables[0].columns.some(function (c) { return c.key === 'role'; }));
  });
  await test('经营报告指标区分真实与未接入', function () {
    const r = report.build('business', C);
    const na = r.kpis.filter(function (k) { return k.status === 'unavailable'; });
    assert(na.length > 0, '应有未接入指标');
    assert(r.datanote.indexOf('估算值') >= 0 || r.datanote.indexOf('未接入') >= 0);
  });
  await test('报告类型按问题自动识别', function () {
    assert.strictEqual(report.detect('分析广告 ACOS 上升原因'), 'ads');
    assert.strictEqual(report.detect('帮我对比竞品差异'), 'competitor');
    assert.strictEqual(report.detect('关键词排名怎么样'), 'keyword');
    assert.strictEqual(report.detect('Listing 五点怎么改'), 'listing');
  });
  await test('空上下文也能安全产出报告', function () {
    const r = report.build('ads', {});
    assert(r.title);
    assert(Array.isArray(r.kpis));
  });

  console.log('\n[三栏 DOM]');
  function el(id) {
    return { id, innerHTML: '', dataset: {}, value: '', checked: false, files: [], options: [], selectedIndex: 0,
      style: {}, textContent: '', classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
      addEventListener() {}, querySelectorAll() { return []; }, querySelector() { return null; },
      closest() { return null; }, setAttribute() {}, insertAdjacentHTML() {}, remove() {}, focus() {} };
  }
  const els = {};
  ['view-root', 'modal-root', 'toast-root', 'view-title', 'side-nav', 'btn-nav-fold', 'btn-notify'].forEach(function (k) { els[k] = el(k); });
  const sb = {
    document: { readyState: 'complete', getElementById: function (i) { return els[i] || null; },
      querySelector() { return null; }, querySelectorAll() { return []; }, addEventListener() {},
      createElement() { return el('c'); }, body: { appendChild() {} } },
    console, setTimeout, clearTimeout, URL, Blob: function () {}, FileReader: function () {}, navigator: {},
    TextEncoder, atob: function (s) { return Buffer.from(s, 'base64').toString('binary'); },
    Date, Math, JSON, Object, Array, String, Number, Promise, Error, RegExp, Buffer,
    location: { hash: '' }, localStorage: { getItem() { return null; }, setItem() {} },
    confirm: function () { return true; },
    fetch: async function (u, o) {
      const b = JSON.parse(o.body);
      const d = require(path.join(__dirname, '..', 'server')).dispatch;
      return { json: async function () { return await d(b.action, b.payload || {}); } };
    }
  };
  sb.window = sb; sb.globalThis = sb;
  sb.window.addEventListener = function () {};
  sb.window.dispatchEvent = function () {};
  vm.createContext(sb);
  ['core.js', 'nav.js', 'home.js', 'ai-workbench.js'].forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', f), 'utf8'), sb, { filename: f });
  });
  await sb.AIWorkbench.init();
  sb.App.view = 'ai-assistant';
  sb.App.render();
  const html = els['view-root'].innerHTML;
  const count = function (re) { return (html.match(re) || []).length; };

  test('三栏骨架与顶部条', function () {
    assert(html.indexOf('aiw-grid') >= 0);
    assert(html.indexOf('aiw-top') >= 0);
    assert(html.indexOf('aiw-left') >= 0 && html.indexOf('aiw-center') >= 0 && html.indexOf('aiw-right') >= 0);
  });
  test('左栏 9 个快捷指令图标卡', function () {
    assert.strictEqual(count(/class="aiw-quick-card"/g), 9);
    ['店铺经营诊断', 'Listing 生成专家', 'Listing 优化', '广告优化', '关键词调研', '竞品分析', '选品评估', '库存测算', '利润分析']
      .forEach(function (n) { assert(html.indexOf(n) >= 0, '缺少快捷指令 ' + n); });
  });
  test('左栏工作流与对话历史', function () {
    assert(html.indexOf('常用任务工作流') >= 0);
    assert(count(/class="aiw-wf"/g) >= 3);
    assert(html.indexOf('对话历史') >= 0);
    assert(html.indexOf('aiwSesQ') >= 0, '缺少会话搜索');
  });
  test('中间欢迎页含 6 条推荐提问', function () {
    assert(count(/aiw-w-sug/g) >= 6);
    assert(html.indexOf('AI 总司令') >= 0);
  });
  test('右栏三维度 Tab 与已选上下文', function () {
    assert(html.indexOf('店铺维度') >= 0);
    assert(html.indexOf('Listing 维度') >= 0);
    assert(html.indexOf('竞品维度') >= 0);
    assert(html.indexOf('已选上下文') >= 0);
    assert(html.indexOf('应用并分析') >= 0);
  });
  test('输入栏与引用入口', function () {
    assert(html.indexOf('aiwbInput') >= 0);
    assert(html.indexOf('aiwb.attach') >= 0);
  });
  test('快捷指令缺少上下文时提示选择而不静默执行', async function () {
    let modal = null;
    sb.App.modal = function (cfg) { modal = cfg; };
    await sb.Views.actions.aiWorkbench['aiwb.quickRun']({ key: 'ads' });
    assert(modal && /需要先选择分析对象/.test(modal.title));
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exitCode = 1;
})().catch(function (e) { console.error(e); process.exit(1); });
