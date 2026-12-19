/* Listing v9 前端 DOM：MIME 检测 / 规格参数本地化显示 / A+ 重出图按钮 / 重新生成确认 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.error('  ✗ ' + name + ' :: ' + e.message); fail++; }
}
function makeElement(id) {
  return { id, innerHTML: '', value: '', dataset: {}, style: {},
    classList: { toggle() {}, add() {}, remove() {} },
    addEventListener() {}, insertAdjacentHTML() {}, querySelectorAll() { return []; }, click() {} };
}
const els = { 'view-root': makeElement('view-root'), 'modal-root': makeElement('modal-root'),
  'toast-root': makeElement('toast-root'), 'view-title': makeElement('view-title'),
  'btn-notify': makeElement('btn-notify'), lgFileInput: makeElement('lgFileInput') };
els.lgFileInput.files = [];
const document = { readyState: 'complete', getElementById(id) { return els[id] || null; },
  querySelectorAll() { return []; }, querySelector() { return null; }, addEventListener() {},
  createElement() { return { setAttribute() {}, click() {}, style: {} }; }, body: { appendChild() {} } };
const sandbox = { window: null, document, console, fetch: async () => ({ json: async () => ({}) }),
  setTimeout, clearTimeout, setInterval, clearInterval, URL, Blob: function () {}, navigator: {},
  TextEncoder, Date, Math, JSON, Object, Array, String, Number, Promise, confirm: () => true, atob: (s) => s };
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'listing-gen.js'), 'utf8');
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'core.js'), 'utf8'), sandbox, { filename: 'core.js' });
vm.runInContext(src, sandbox, { filename: 'listing-gen.js' });

console.log('\n[DOM] Listing v9');

/* b64DataUrl 是 IIFE 内部函数，用源码行为断言 + 通过重新执行片段验证 */
test('MIME 检测：PNG/JPEG/WEBP/GIF 按魔数识别', function () {
  assert(/iVBOR.*image\/png/.test(src), '缺 PNG 魔数识别');
  assert(/\/9j\/.*image\/jpeg/.test(src), '缺 JPEG 魔数识别');
  assert(/UklGR.*image\/webp/.test(src), '缺 WEBP 魔数识别');
  assert(/R0lGOD.*image\/gif/.test(src), '缺 GIF 魔数识别');
});

test('图片 src 不再写死 jpeg/png（改用 b64DataUrl）', function () {
  const hardcoded = (src.match(/data:image\/(jpeg|png);base64,' \+ (img|sh)\.b64/g) || []);
  assert.strictEqual(hardcoded.length, 0, '仍有写死 MIME 的图片 src：' + hardcoded.join(' | '));
  assert((src.match(/b64DataUrl\(/g) || []).length >= 4, '应有至少 4 处使用 b64DataUrl');
});

test('A+ 页有「重新生成全部配图」按钮', function () {
  assert(/data-act="lg\.ap\.imageRegen"/.test(src), '缺 A+ 重出图按钮');
  assert(/L\['lg\.ap\.imageRegen'\]/.test(src), '缺 A+ 重出图动作');
});

test('重新生成动作带 force 参数', function () {
  assert(/force: force/.test(src), '一键生成未传 force');
  assert(/全部重新生成/.test(src), '缺少重新生成确认提示');
});

/* 渲染验证：预览页优先显示目标语言规格参数，不显示中文原值 */
test('预览页规格参数显示 specsLocalized（目标语言），不显示中文键', function () {
  const LG = sandbox.ListingGen;
  sandbox.App.view = 'listing';
  LG.state.project = { id: 'p1', name: 'T', stage: 'preview', sites: ['US'] };
  LG.state.boot = { stages: ['fact', 'points', 'copy', 'brief', 'images', 'aplus', 'audit', 'preview'].map(function (k, i) {
    return { key: k, no: String(i + 1), label: k, desc: '' }; }),
    models: { text: { configured: true }, image: { configured: true } }, aplusModuleTypes: [] };
  LG.state.stage = 'preview';
  LG.state.previewTab = 'listing';
  LG.state.previewData = {
    ok: true, site: 'US',
    listing: { title: 'Power Bank', bullets: ['Fast charge'], description: 'desc', searchTerms: 'pb',
      specsLocalized: [{ label: 'Material', value: 'ABS plastic' }, { label: 'Capacity', value: '25000mAh' }], chars: {} },
    fact: { name: '充电宝', specs: '材质：ABS', brand: '品牌A' },
    images: [], aplus: [], compliance: { summary: { status: 'passed_auto_check', red_count: 0, yellow_count: 0, green_count: 0 }, findings: [] }
  };
  els['view-root'].innerHTML = '';
  sandbox.App.render();
  const html = els['view-root'].innerHTML;
  assert(html.indexOf('渲染失败') < 0, '不应渲染失败');
  assert(html.indexOf('ABS plastic') >= 0, '应显示目标语言规格值');
  assert(html.indexOf('Material') >= 0, '应显示目标语言规格标签');
  assert(html.indexOf('材质：ABS') < 0, '不应显示中文原始规格值');
});

console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项\n');
process.exit(fail ? 1 : 0);
