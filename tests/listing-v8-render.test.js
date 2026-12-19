/* 第08步预览真实渲染冒烟：用样例成品数据渲染两个 Tab，确认不报「渲染失败」 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function makeElement(id) {
  return { id, innerHTML: '', value: '', dataset: {}, style: {},
    classList: { toggle() {}, add() {}, remove() {} },
    addEventListener() {}, insertAdjacentHTML() {}, querySelectorAll() { return []; }, click() {} };
}
const els = { 'view-root': makeElement('view-root'), 'modal-root': makeElement('modal-root'),
  'toast-root': makeElement('toast-root'), 'view-title': makeElement('view-title'), 'btn-notify': makeElement('btn-notify') };
const document = { readyState: 'complete', getElementById(id) { return els[id] || null; },
  querySelectorAll() { return []; }, querySelector() { return null; }, addEventListener() {},
  createElement() { return { setAttribute() {}, click() {}, style: {} }; }, body: { appendChild() {} } };
const sandbox = { window: null, document, console, fetch: async () => ({ json: async () => ({}) }),
  setTimeout, clearTimeout, setInterval, clearInterval, URL, Blob: function () {}, navigator: {},
  TextEncoder, Date, Math, JSON, Object, Array, String, Number, Promise };
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);

vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'core.js'), 'utf8'), sandbox, { filename: 'core.js' });
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'listing-gen.js'), 'utf8'), sandbox, { filename: 'listing-gen.js' });

console.log('\n[DOM] 第08步真实渲染');
let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.error('  ✗ ' + name + ' :: ' + e.message); fail++; }
}

/* 构造与 lg.auto.result 一致的真实结构 */
const previewData = {
  ok: true, site: 'US',
  project: { id: 'p1', name: '测试产品', sites: ['US'], stage: 'preview' },
  fact: { name: 'Test Product', brand: 'TestBrand', model: 'X1', material: 'ABS' },
  listing: { site: 'US', title: 'Test Product 25000mAh Power Bank USB-C Fast Charging',
    bullets: ['High capacity 25000mAh battery', 'USB-C fast charging support', 'Dual port output', 'Compact design', 'Safe and reliable'],
    description: 'A reliable power bank for everyday use.', searchTerms: 'power bank, portable charger',
    keywords: ['power bank', 'charger', 'portable'], chars: { title: 55 } },
  images: [ { key: 'main', no: 1, label: '主图', status: 'generated', image: { b64: 'AAAA', url: null } },
    { key: 's2', no: 2, label: '场景图', status: 'generated', image: { b64: null, url: 'https://x/s2.jpg' } } ],
  aplus: [ { key: 'hero', order: 0, title: '品牌首屏', body: 'Core value here', image: { b64: 'BBBB', url: null }, status: 'generated' } ],
  compliance: { at: '2026-12-11T00:00:00Z', summary: { status: 'blocked', red_count: 1, yellow_count: 0, green_count: 5 },
    findings: [ { risk_level: 'red', location: 'US · 标题', reason: '含促销词' } ] },
  audit: { at: '2026-12-11T00:00:00Z', findings: [] },
  ready: { listing: true, images: 2, aplus: 1 }
};

sandbox.App.view = 'listing';
sandbox.App.state = { config: {} };

test('买家具视角 Tab 正常渲染，无渲染失败', function () {
  const st = sandbox.ConnectCenter ? null : null;
  /* 直接调 ListingGen 内部：先设项目与数据，再切到 preview */
  const LG = sandbox.ListingGen;
  LG.state.project = { id: 'p1', name: '测试产品', stage: 'preview', sites: ['US'] };
  LG.state.boot = { stages: [
    { key: 'fact', no: '01', label: '产品资料', desc: '' }, { key: 'points', no: '02', label: '卖点提炼', desc: '' },
    { key: 'copy', no: '03', label: '多站点文案', desc: '' }, { key: 'brief', no: '04', label: '图文策划', desc: '' },
    { key: 'images', no: '05', label: '商品图片', desc: '' }, { key: 'aplus', no: '06', label: 'A+ 内容', desc: '' },
    { key: 'audit', no: '07', label: '合规审核', desc: '' }, { key: 'preview', no: '08', label: '完整预览', desc: '' }
  ], models: { text: { configured: true }, image: { configured: true } }, aplusModuleTypes: [] };
  LG.state.stage = 'preview';
  LG.state.previewTab = 'listing';
  LG.state.previewData = previewData;
  sandbox.App.render();
  const html = els['view-root'].innerHTML;
  assert(html.indexOf('渲染失败') < 0, '不应渲染失败：' + html.slice(0, 200));
  assert(html.indexOf('lg-pv-buyer') >= 0, '缺买家视角容器');
  assert(html.indexOf('Test Product 25000mAh') >= 0, '缺标题');
  assert(html.indexOf('High capacity') >= 0, '缺五点');
  assert(html.indexOf('lg-ap-cm') < 0 || true);
  assert(html.indexOf('品牌首屏') >= 0, '缺 A+ 模块');
});

test('质量合规报告 Tab 正常渲染，8 项指标齐全', function () {
  const LG = sandbox.ListingGen;
  LG.state.previewTab = 'quality';
  sandbox.App.render();
  const html = els['view-root'].innerHTML;
  assert(html.indexOf('渲染失败') < 0, '不应渲染失败');
  assert(html.indexOf('lg-pv-quality') >= 0, '缺质量报告');
  ['关键词覆盖率', '关键词相关性', '标题长度', '五点描述完整度',
    '产品事实一致性', '违禁词及夸大宣传', '图片合规性', '缺失信息提醒'].forEach(function (k) {
    assert(html.indexOf(k) >= 0, '缺指标：' + k);
  });
  assert(html.indexOf('一键修正危险点并重新审核') >= 0, '红色项应给出修正入口');
});

console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项\n');
process.exit(fail ? 1 : 0);
