/* Listing Agent + 项目列表：真实渲染断言
 * 直接调用前端 Views.listing() 产出 HTML，验证：
 *   - 项目列表每行有删除/改名按钮，且项目名可见
 *   - 右侧默认是对话式 Agent（输入框/发送/快捷问题）
 *   - 切到事实核对 Tab 时展示事实面板
 */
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
const els = {
  'view-root': makeElement('view-root'), 'modal-root': makeElement('modal-root'),
  'toast-root': makeElement('toast-root'), 'view-title': makeElement('view-title'),
  'btn-notify': makeElement('btn-notify')
};
const document = {
  readyState: 'complete', getElementById(id) { return els[id] || null; },
  querySelectorAll() { return []; }, querySelector() { return null; }, addEventListener() {},
  createElement() { return { setAttribute() {}, click() {}, style: {} }; }, body: { appendChild() {} }
};
const sandbox = { window: null, document, console, fetch: async () => ({ json: async () => ({}) }),
  setTimeout, clearTimeout, setInterval, clearInterval, URL, Blob: function () {}, navigator: {},
  TextEncoder, Date, Math, JSON, Object, Array, String, Number, Promise, confirm: () => true, atob: (s) => s };
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'core.js'), 'utf8'), sandbox, { filename: 'core.js' });
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'listing-gen.js'), 'utf8'), sandbox, { filename: 'listing-gen.js' });

const LG = sandbox.window.ListingGen;
const stages = [
  { key: 'fact', no: '01', label: '产品资料' }, { key: 'points', no: '02', label: '卖点提炼' },
  { key: 'copy', no: '03', label: '多站点文案' }, { key: 'brief', no: '04', label: '图文策划' },
  { key: 'images', no: '05', label: '商品图片' }, { key: 'aplus', no: '06', label: 'A+ 内容' },
  { key: 'audit', no: '07', label: '合规审核' }, { key: 'preview', no: '08', label: '预览' }
];
const S = LG.state;
S.boot = { projects: [
  { id: 'p1', name: 'Anker 充电宝 US', stage: 'copy', updatedAt: '2026-12-10T08:00:00Z', confirmed: {} },
  { id: 'p2', name: '', stage: 'fact', updatedAt: '2026-12-09T08:00:00Z', confirmed: {} }
], stages: stages, sites: [], contentKinds: [], models: { text: {}, image: {} } };

console.log('\n[渲染] 项目列表');

test('列表渲染出项目名', function () {
  const h = sandbox.window.Views.listing();
  assert(h.indexOf('Anker 充电宝 US') >= 0, '应显示项目名');
  assert(h.indexOf('未命名项目') >= 0, '空名应有兜底文案');
});

test('每个项目都有删除与改名按钮', function () {
  const h = sandbox.window.Views.listing();
  assert.strictEqual((h.match(/data-act="lg\.proj\.remove"/g) || []).length, 2, '两个项目应各有一个删除按钮');
  assert.strictEqual((h.match(/data-act="lg\.proj\.rename"/g) || []).length, 2, '两个项目应各有一个改名按钮');
});

test('删除按钮带项目名，便于确认弹窗显示', function () {
  const h = sandbox.window.Views.listing();
  assert(/data-act="lg\.proj\.remove"[^>]*data-name="Anker 充电宝 US"/.test(h), '删除按钮应携带项目名');
});

test('列表不会误渲染失败', function () {
  const h = sandbox.window.Views.listing();
  assert(h.indexOf('渲染失败') < 0, '不应出现渲染失败');
});

console.log('\n[渲染] 右侧 Agent 面板');

S.project = { id: 'p1', name: 'Anker 充电宝 US', version: 1, sites: ['US'], confirmed: {}, stage: 'copy' };
S.fact = null; S.points = null; S.copies = []; S.plan = null; S.aplus = null; S.audit = null; S.gaps = null;

/* 侧栏底部原来有个「对话助手」Tab，和页面右侧的 Agent 面板完全重复
 * （同一屏两个聊天框，运营不知道该跟谁说）。已删除，侧栏只保留事实核对。
 * 下面这批用例改成验证「重复入口已移除 + 事实核对仍可用」。 */
test('侧栏不再有重复的对话 Agent 入口', function () {
  const h = sandbox.window.Views.listing();
  assert(h.indexOf('lgAgentInput') < 0, '侧栏不该再有 Agent 输入框（已并入右侧面板）');
  assert(h.indexOf('data-act="lg.agent.send"') < 0, '不该再有侧栏发送按钮');
});

test('侧栏固定展示产品事实核对', function () {
  const h = sandbox.window.Views.listing();
  assert(h.indexOf('产品事实核对') >= 0, '应显示产品事实核对');
  assert(h.indexOf('lg-side-tab-single') >= 0, '应使用单标题（无 Tab 切换）');
});

test('切换 sideTab 不影响侧栏（已无多 Tab）', function () {
  S.sideTab = 'fact';
  const a = sandbox.window.Views.listing();
  S.sideTab = 'agent';
  const b = sandbox.window.Views.listing();
  assert.strictEqual(a.indexOf('产品事实核对') >= 0, b.indexOf('产品事实核对') >= 0,
    '两种 sideTab 下侧栏应一致');
});

test('Agent 面板不会误渲染失败', function () {
  const h = sandbox.window.Views.listing();
  assert(h.indexOf('渲染失败') < 0, '不应出现渲染失败');
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
if (fail) process.exit(1);
