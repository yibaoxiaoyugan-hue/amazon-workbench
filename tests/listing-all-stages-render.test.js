/* 全 8 阶段渲染冒烟：逐个阶段渲染，捕获「渲染失败 / xxx is not defined」这类函数误删问题 */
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

console.log('\n[DOM] 全阶段渲染冒烟');
let pass = 0, fail = 0;
const LG = sandbox.ListingGen;
sandbox.App.view = 'listing';

const STAGES = ['fact', 'points', 'copy', 'brief', 'images', 'aplus', 'audit', 'preview'];
LG.state.project = { id: 'p1', name: '测试产品', stage: 'preview', sites: ['US'] };
LG.state.boot = { stages: STAGES.map(function (k, i) { return { key: k, no: String(i + 1).padStart(2, '0'), label: k, desc: '' }; }),
  models: { text: { configured: true }, image: { configured: true } }, aplusModuleTypes: [] };
LG.state.previewData = { ok: true, site: 'US', project: { id: 'p1', name: '测试产品', stage: 'preview' },
  fact: { name: 'Test Product' }, listing: { title: 'Test Product', bullets: ['b1'], description: 'd', keywords: [], chars: {} },
  images: [], aplus: [], compliance: { summary: { status: 'passed_auto_check', red_count: 0, yellow_count: 0, green_count: 3 }, findings: [] },
  audit: { findings: [] }, ready: {} };

STAGES.forEach(function (st) {
  try {
    LG.state.stage = st;
    LG.state.previewTab = 'listing';
    els['view-root'].innerHTML = '';
    sandbox.App.render();
    const html = els['view-root'].innerHTML;
    assert(html.indexOf('渲染失败') < 0, '阶段 ' + st + ' 渲染失败：' + html.slice(0, 240));
    assert(html.length > 100, '阶段 ' + st + ' 渲染内容为空');
    console.log('  ✓ ' + st + ' 阶段正常渲染');
    pass++;
  } catch (e) {
    console.error('  ✗ ' + st + ' :: ' + e.message);
    fail++;
  }
});

console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项\n');
process.exit(fail ? 1 : 0);
