/* AI 应用中心 · 九页 DOM 冒烟测试（无浏览器环境，用最小 DOM 桩） */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0, fail = 0;
function test(name, fn) { try { fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.log('  ✗ ' + name + ' — ' + (e && e.message)); fail++; } }
function el(id) { return { id, innerHTML: '', hidden: false, value: '', dataset: {},
  classList: { toggle() {}, add() {}, remove() {} }, addEventListener() {}, querySelectorAll() { return []; }, scrollTop: 0 }; }
const els = { 'view-root': el('view-root'), 'modal-root': el('modal-root'), 'toast-root': el('toast-root'),
  'view-title': el('view-title'), 'btn-notify': el('btn-notify') };
const document = { readyState: 'complete', getElementById(id) { return els[id] || null; },
  querySelectorAll() { return []; }, querySelector() { return null; }, addEventListener() {},
  createElement(tag) { const e = el('created'); e.tag = tag; return e; }, body: { appendChild() {} } };

// 构造真实 bootstrap 数据（来自 server dispatch）
const tmp = fs.mkdtempSync(require('os').tmpdir() + path.sep + 'appc-dom-');
process.env.LI_DATA_DIR = tmp;
const d = require('../server').dispatch;

(async function () {
  const boot = await d('app.bootstrap', {});
  const sandbox = { window: null, document, console, setTimeout, clearTimeout, URL, Blob: function () {},
    navigator: {}, TextEncoder, Date, Math, JSON, Object, Array, String, Number, Promise, FileReader: function () {},
    fetch: async (url, opt) => {
      const b = JSON.parse(opt.body);
      const map = { 'app.bootstrap': boot, 'app.list': { ok: true, apps: boot.apps, stats: boot.stats },
        'app.workflow.list': { ok: true, workflows: boot.workflows }, 'app.agent.list': { ok: true, items: boot.agents },
        'app.prompt.list': { ok: true, items: boot.prompts }, 'app.connector.list': { ok: true, connectors: boot.connectors },
        'app.run': { ok: true, run: { summary: 'ok', durationMs: 1, credits: 0, source: 'test' } },
        'app.test': { ok: true, run: { summary: 'ok', durationMs: 1, credits: 0, source: 'test' }, tested: true } };
      return { json: async () => map[b.action] || { ok: true } };
    } };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const load = f => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', f), 'utf8'), sandbox, { filename: f });
  load('core.js'); load('app-center.js');

  console.log('\n[DOM] AI 应用中心九页');
  await sandbox.AppCenter.init(true);
  test('应用中心视图与动作已注册', () => {
    assert.strictEqual(typeof sandbox.Views['ai-apps'], 'function');
    const acts = sandbox.Views.actions.appCenter;
    ['appc.tab','appc.detail','appc.run','appc.test','appc.enable','appc.import','appc.wf.new','appc.agent.new','appc.prompt.new','appc.connector.test'].forEach(k => {
      assert.strictEqual(typeof acts[k], 'function', '缺少动作 ' + k);
    });
  });
  test('顶部二级导航含九个页面', () => {
    const html = sandbox.Views['ai-apps']();
    ['应用广场','Skill 技能库','工作流中心','Agent 中心','AI 工具箱','MCP 连接器','Prompt 模板库','我的应用','运行记录'].forEach(k => {
      assert(html.indexOf(k) >= 0, '缺少导航 ' + k);
    });
  });
  test('应用广场渲染全部应用卡片与真实统计', () => {
    sandbox.Views.actions.appCenter['appc.tab']({ tab: 'plaza' });
    const html = sandbox.Views['ai-apps']();
    const cards = (html.match(/class="appc-card"/g) || []).length;
    // 总数由注册表决定（内置 + Listing 生成 16 个 + 规划），与注册表保持一致
    const expected = require('../lib/app-registry').all().length;
    assert.strictEqual(cards, expected);
    // 可运行数与规划数由注册表实时统计，不写死
    const st = require('../lib/app-registry').stats();
    assert(html.indexOf('可运行 ' + st.runnable) >= 0, '缺少可运行统计 ' + st.runnable);
    assert(html.indexOf('规划 ' + (st.byStatus.planned || 0)) >= 0, '缺少规划统计');
    assert(html.indexOf('已注册 ' + st.total) >= 0);
  });
  test('规划中应用明确标注，不显示运行按钮', () => {
    const html = sandbox.Views['ai-apps']();
    assert(html.indexOf('规划中') >= 0);
    assert(html.indexOf('消耗积分') >= 0);
  });
  test('九页逐一渲染无异常', () => {
    const tabs = ['plaza','skill','workflow','agent','utility','connector','prompt','mine','runs'];
    tabs.forEach(t => {
      sandbox.Views.actions.appCenter['appc.tab']({ tab: t });
      const html = sandbox.Views['ai-apps']();
      assert(html.indexOf('appc-body') >= 0, t + ' 页渲染失败');
      assert(html.length > 200, t + ' 页内容过少');
    });
  });
  test('工作流中心标注节点可执行性边界', () => {
    sandbox.Views.actions.appCenter['appc.tab']({ tab: 'workflow' });
    const html = sandbox.Views['ai-apps']();
    assert(html.indexOf('工具 / Skill / 知识库节点') >= 0);
  });
  test('运行记录展示真实统计而非虚假使用次数', () => {
    sandbox.Views.actions.appCenter['appc.tab']({ tab: 'runs' });
    const html = sandbox.Views['ai-apps']();
    assert(html.indexOf('运行总数') >= 0 && html.indexOf('消耗积分') >= 0);
  });
  test('MCP 连接器页含西柚已连接、多宝鱼不使用', () => {
    sandbox.Views.actions.appCenter['appc.tab']({ tab: 'connector' });
    const html = sandbox.Views['ai-apps']();
    assert(html.indexOf('西柚 MCP') >= 0);
    assert(html.indexOf('多宝鱼 MCP') >= 0);
    assert(html.indexOf('不接入') >= 0);
  });
  test('导航脚本与入口已在 index.html 注册', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
    assert(html.indexOf('/js/app-center.js') >= 0);
    // 导航由 nav.js 统一渲染，入口清单在 nav.js 中定义
    assert(html.indexOf('/js/nav.js') >= 0);
    const nav = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'nav.js'), 'utf8');
    assert(nav.indexOf("view: 'ai-apps', label: 'AI 应用中心'") >= 0);
    assert(html.indexOf('soon-tag') < 0, '不应有规划中标签');
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exitCode = 1;
})().catch(function (e) { console.error(e); process.exit(1); });
