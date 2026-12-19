/* 首页 DOM 冒烟：验证八大区域与全局 AI 助手挂载（零依赖 DOM 桩） */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0, fail = 0;
function test(name, fn) { try { fn(); console.log('  ✓ ' + name); pass++; } catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; } }
function el(id) { return { id, innerHTML: '', hidden: false, value: '', dataset: {},
  classList: { toggle() {}, add() {}, remove() {} }, addEventListener() {}, querySelectorAll() { return []; }, scrollTop: 0, scrollHeight: 0 }; }
const els = { 'view-root': el('view-root'), 'modal-root': el('modal-root'), 'toast-root': el('toast-root'), 'view-title': el('view-title'), 'btn-notify': el('btn-notify') };
const created = [];
const document = { readyState: 'complete', getElementById(id) { return els[id] || null; },
  querySelectorAll() { return []; }, querySelector() { return null; }, addEventListener() {},
  createElement(tag) { const e = el('created'); e.tag = tag; created.push(e); return e; },
  body: { appendChild(e) { els['ai-assistant-root'] = e; } } };
const overview = require('../lib/home').overview();
/* 新克隆仓库没有历史数据，buildTrends() 会返回空 series，导致趋势图不渲染。
   这里仅为 DOM 渲染冒烟注入一条测试桩序列（不写回业务库，不影响生产逻辑）。 */
if (!overview.trends.series.length) {
  overview.trends.series.push({ key: 'price', label: '售价', unit: 'JPY', basis: 'dates',
    source: '测试桩', note: '仅用于渲染冒烟',
    points: [{ date: '2026-12-16', value: 100 }, { date: '2026-12-17', value: 110 }] });
}
const sandbox = { window: null, document, console, setTimeout, clearTimeout, URL, Blob: function () {}, navigator: {},
  TextEncoder, Date, Math, JSON, Object, Array, String, Number, Promise,
  fetch: async (url, opt) => { const b = JSON.parse(opt.body);
    if (b.action === 'home.overview') return { json: async () => overview };
    if (b.action === 'ai.assistant.suggestions') return { json: async () => ({ ok: true, suggestions: [] }) };
    return { json: async () => ({ ok: true }) }; } };
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
const load = function (f) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', f), 'utf8'), sandbox, { filename: f });
};
load('core.js'); load('home.js'); load('ai-assistant.js');

console.log('\n[DOM] 首页与 AI 助手');
test('首页视图与 AI 助手全局入口已注册', () => {
  assert.strictEqual(typeof sandbox.Views.home, 'function');
  // AI 助手独立页由 ai-workbench.js 提供（见 ai-workbench-dom.test.js）
  // AI 应用中心独立页由 app-center.js 提供（见 app-center-dom.test.js）
  assert.strictEqual(typeof sandbox.Views.actions.aiAssistant['ai.toggle'], 'function');
});
test('悬浮助手已移除（快捷提问与输入框并入 Agent 面板底部）', () => {
  // 原右下角浮球与弹出面板已按需求删除，不再挂载 DOM
  const fabEl = created.filter(function (el) {
    return el.innerHTML && (el.innerHTML.indexOf('ai-fab') >= 0 || el.innerHTML.indexOf('ai-panel') >= 0);
  });
  assert.strictEqual(fabEl.length, 0, '不应再创建悬浮窗，实际创建了 ' + fabEl.length + ' 个');
  // 统一入口仍然可用：ai.open / ai.ask 等动作保留并转发到 Agent 面板
  const A = sandbox.Views.actions.aiAssistant || {};
  assert.strictEqual(typeof A['ai.open'], 'function', 'ai.open 动作应保留，避免历史按钮失效');
  assert.strictEqual(typeof sandbox.AIAssistant.ask, 'function', 'AIAssistant.ask 应可用');
  assert.ok(sandbox.AIAssistant.quickQuestions().length > 0, '快捷提问应有默认文案');
});

(async () => {
  sandbox.Views.bind.home();
  await new Promise(function (r) { setTimeout(r, 30); });
  const html = els['view-root'].innerHTML;
  test('运营导航渲染全部功能区块', () => {
    ['运营导航', 'AI 今日运营简报', '经营趋势', '今日运营待办', '自动化执行动态', '新品项目进度',
      'AI 总司令', '常用功能快捷入口', '数据同步状态'].forEach(function (k) {
      assert(html.indexOf(k) >= 0, '缺少 ' + k);
    });
  });
  test('运营导航结构数量正确', () => {
    const count = function (re) { return (html.match(re) || []).length; };
    assert.strictEqual(count(/class="og-metric /g), 8);
    assert(count(/class="og-brief-li"/g) > 0);
    assert(count(/class="og-todo"/g) > 0);
    assert(count(/class="og-run"/g) > 0);
    assert(count(/class="og-trend-svg"/g) > 0);
    assert(count(/class="og-proj" /g) > 0);
    assert(count(/class="og-tool /g) > 0);
    assert.strictEqual(count(/class="og-sync"/g), 8);
    // 左右两栏 + 右侧 AI 助手侧栏
    assert(html.indexOf('og-layout') >= 0);
    assert(html.indexOf('og-side') >= 0);
  });
  test('无来源指标明确标注未接入', () => {
    assert.strictEqual((html.match(/og-m-tag">未接入/g) || []).length, 8);
  });
  test('新增交互已注册（侧栏切换 / 项目详情 / 工具添加）', () => {
    const HA = sandbox.Views.actions.home;
    assert.strictEqual(typeof HA.side, 'function');
    assert.strictEqual(typeof HA['proj.detail'], 'function');
    assert.strictEqual(typeof HA['tool.add.save'], 'function');
    assert.strictEqual(typeof HA['tool.fav'], 'function');
  });
  test('右侧 AI 助手侧栏含推荐入口', () => {
    const h = sandbox.Views.home();
    assert(h.indexOf('为你推荐') >= 0);
    assert(h.indexOf('og-reco') >= 0);
    assert(h.indexOf('任务执行') >= 0);
    assert(h.indexOf('优先待办') >= 0);
  });
  test('快捷工具提供可添加清单（来自后端 catalog）', () => {
    const o = require('../lib/home').overview();
    assert(o.tools.catalog.length > o.tools.list.length);
    assert(o.tools.catalog.every(function (c) { return c.view && c.label; }));
  });
  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exitCode = 1;
})();
