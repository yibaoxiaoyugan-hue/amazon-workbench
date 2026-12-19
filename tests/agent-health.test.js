/* Agent 页面体检：确认各页面能渲染、能挂上右侧对话面板、对话能调工具
 * 这个测试同时是回归防线：以后谁把面板搞没了、或把工具调用退化回纯聊天，都会在这里失败。
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}

function makeEl() {
  return { innerHTML: '', value: '', dataset: {}, style: {},
    classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
    addEventListener() {}, insertAdjacentHTML() {}, querySelectorAll() { return []; },
    querySelector() { return null; }, click() {}, appendChild() {}, remove() {}, setAttribute() {} };
}
const els = {};
['view-root', 'modal-root', 'toast-root', 'view-title', 'btn-notify'].forEach(function (k) { els[k] = makeEl(); });
const document = {
  readyState: 'complete', getElementById: function (id) { return els[id] || null; },
  querySelectorAll: function () { return []; }, querySelector: function () { return null; },
  addEventListener: function () {}, createElement: function () { return makeEl(); }, body: makeEl()
};
const sandbox = {
  window: null, document: document, console: console,
  fetch: async function () { return { json: async function () { return {}; } }; },
  setTimeout: setTimeout, clearTimeout: clearTimeout, setInterval: setInterval, clearInterval: clearInterval,
  URL: URL, Blob: function () {}, navigator: {}, TextEncoder: TextEncoder, Date: Date, Math: Math,
  JSON: JSON, Object: Object, Array: Array, String: String, Number: Number, Promise: Promise,
  confirm: function () { return true; }, atob: function (s) { return s; },
  localStorage: { getItem: function () { return null; }, setItem: function () {} }
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);

function load(f) {
  const p = path.join(__dirname, '..', 'public', 'js', f);
  vm.runInContext(fs.readFileSync(p, 'utf8'), sandbox, { filename: f });
}
load('core.js');
load('agent-panel.js');
load('agent-panel-auto.js');

console.log('\n[体检] 后端 Agent 对话是否具备工具调用能力');
const chatSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'agent-chat.js'), 'utf8');
test('agent-chat 引入了 agent-tools', function () {
  assert(/require\('\.\/agent-tools'\)/.test(chatSrc), '必须引入工具执行器');
});
test('agent-chat 真实执行工具', function () {
  assert(/agentTools\.runTool\(/.test(chatSrc), '必须真实调用 runTool');
});
test('有写操作/付费工具的确认拦截', function () {
  assert(/t\.write \|\| t\.cost === 'mcp'/.test(chatSrc), '写操作与 MCP 必须走确认');
});
test('有工具白名单限制', function () {
  assert(/VIEW_TOOLS/.test(chatSrc), '必须按视图限制可用工具');
});
test('工具调用会带中文名返回前端', function () {
  assert(/function withNames/.test(chatSrc), '需要把工具中文名回传，界面才能显示');
});

console.log('\n[体检] 前端面板能显示调用了哪些工具');
const panelSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'agent-panel.js'), 'utf8');
test('面板渲染工具标签', function () {
  assert(/ap-tools/.test(panelSrc), '需要渲染工具标签');
  assert(/ap-tool /.test(panelSrc), '需要工具单项样式');
});
test('面板保存工具调用结果', function () {
  assert(/tools: arr\(r\.toolCalls\)/.test(panelSrc), '需要把 toolCalls 存进消息');
});

console.log('\n[体检] 各 Agent 页面的上下文数据');
const autoSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'agent-panel-auto.js'), 'utf8');
['competitor-monitor', 'monitor', 'keyword-monitor', 'analytics', 'inventory', 'listing'].forEach(function (v) {
  test('collectContext 覆盖 ' + v, function () {
    const re = new RegExp("view === '" + v.replace('-', '\\-') + "'");
    assert(re.test(autoSrc), v + ' 缺少真实上下文适配');
  });
});
test('AgentPanelAuto 暴露 init/collectContext', function () {
  assert(sandbox.window.AgentPanelAuto, 'AgentPanelAuto 未导出');
  assert(typeof sandbox.window.AgentPanelAuto.init === 'function', 'init 缺失');
  assert(typeof sandbox.window.AgentPanelAuto.collectContext === 'function', 'collectContext 缺失');
});

console.log('\n[体检] 页面能挂上右侧对话面板');
sandbox.window.AgentPanelAuto.init();
/* competitor-monitor 是自己手写 ap-layout 接入的，不参与自动包装，单独验证 */
const targets = ['analytics', 'inventory', 'monitor', 'launch'];
targets.forEach(function (v) {
  sandbox.window.Views[v] = function () {
    return '<div class="page-head"><h1>' + v + '</h1></div><div class="cm-kpi"><span>指标</span><span>1</span></div>';
  };
});
sandbox.window.AgentPanelAuto.init();
targets.forEach(function (v) {
  test(v + ' 渲染后带对话面板', function () {
    /* 面板默认收起（避免挤占内容区）；断言前先模拟用户展开 */
    try { sandbox.window.AgentPanel.st(v).open = true; } catch (e) { /* 无面板的页面忽略 */ }
    const h = sandbox.window.Views[v]();
    assert(!/渲染失败|模块建设中/.test(h), v + ' 渲染异常');
    assert(/class="ap-layout/.test(h), v + ' 未包 ap-layout');
    assert(/<aside class="ap"/.test(h), v + ' 未挂 aside.ap 面板');
  });
});

test('competitor-monitor 自己输出了对话面板', function () {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'competitor-monitor.js'), 'utf8');
  assert(/AgentPanel\.render\(/.test(src), '应自行调用 AgentPanel.render');
  assert(/class="ap-layout"/.test(src), '应自行输出 ap-layout 结构');
});

console.log('\n[体检] 供应链页面数据可用');
const ops = require('../lib/ops-hub');
test('inventory 页面有真实数据', function () {
  const r = ops.page('inventory');
  assert(r && r.ok !== false, 'inventory 数据加载失败');
  assert(r.meta && r.meta.label, '缺少页面元信息');
  assert(Array.isArray(r.stockSources), '缺少库存数据源列表');
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
if (fail) process.exit(1);
