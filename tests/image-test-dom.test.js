/* 连接中心测试出图：前端渲染冒烟（确认改动后整页不报错、预览区/按钮状态正确） */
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
  return { id, innerHTML: '', classList: { toggle() {}, add() {}, remove() {} },
    addEventListener() {}, insertAdjacentHTML() {}, querySelectorAll() { return []; }, dataset: {} };
}
const els = { 'view-root': makeElement('view-root'), 'modal-root': makeElement('modal-root'),
  'toast-root': makeElement('toast-root'), 'view-title': makeElement('view-title'), 'btn-notify': makeElement('btn-notify') };
const document = {
  readyState: 'complete', getElementById(id) { return els[id] || null; },
  querySelectorAll() { return []; }, querySelector() { return null; }, addEventListener() {},
  createElement() { return { setAttribute() {}, click() {}, style: {} }; }, body: { appendChild() {} }
};
const sandbox = {
  window: null, document, console, fetch: async () => ({ json: async () => ({}) }),
  setTimeout, clearTimeout, URL, Blob: function () {}, navigator: {},
  TextEncoder, Date, Math, JSON, Object, Array, String, Number, Promise,
  confirm: () => true
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);

vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'core.js'), 'utf8'), sandbox, { filename: 'core.js' });
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'connect-center.js'), 'utf8'), sandbox, { filename: 'connect-center.js' });

const S = sandbox.ConnectCenter.state;
console.log('\n[DOM] 连接中心测试出图渲染');

/* 填充最小数据，让 Views.connect() 可渲染 */
S.data = { mcps: [], offices: [] };
S.text = { text: { configured: false } };
S.providers = [];
S.images = { configured: true, list: [
  { id: 'img1', name: 'FLUX', model: 'flux-1-schnell', preset: 'cf-flux-schnell',
    configured: true, apiKeyMasked: 'cfut****abcd', active: true }
], presets: [] };

test('有测试图结果时渲染预览区与 img 标签', function () {
  S.testImg = { b64: 'AAAA', url: null, model: 'flux-1-schnell', size: '512x512' };
  const html = sandbox.Views.connect();
  assert(html.indexOf('cx-test-preview') >= 0, '应渲染测试图预览区');
  assert(html.indexOf('data:image/jpeg;base64,AAAA') >= 0, '应把 base64 渲染成 img');
  assert(html.indexOf('conn.img.testclose') >= 0, '应有收起按钮');
});

test('URL 型图片也能渲染', function () {
  S.testImg = { b64: null, url: 'https://x/y.png', model: 'gpt-image-1', size: '512x512' };
  const html = sandbox.Views.connect();
  assert(html.indexOf('src="https://x/y.png"') >= 0, '应直接渲染 URL');
});

test('测试进行中：按钮显示出图中并禁用', function () {
  S.testImg = null;
  S.busy = 'imgtest:img1';
  const html = sandbox.Views.connect();
  assert(html.indexOf('出图中…') >= 0, '按钮应显示进度文案');
  assert(html.indexOf('disabled') >= 0, '按钮应禁用防重复点击');
  S.busy = '';
});

test('测试失败后不残留旧预览', function () {
  S.testImg = null;
  const html = sandbox.Views.connect();
  assert(html.indexOf('cx-test-preview') < 0, '失败后不应有预览区');
});

test('conn.img.testclose 动作已注册', function () {
  assert.strictEqual(typeof sandbox.Views.actions.connect['conn.img.testclose'], 'function');
});

console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项\n');
process.exit(fail ? 1 : 0);
