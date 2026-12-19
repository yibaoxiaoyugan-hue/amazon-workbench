/* AI 助手独立页面 DOM 冒烟：三栏布局 + 任务执行区 + 能力管理 + 输入区 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0, fail = 0;
function test(name, fn) { try { fn(); console.log('  ✓ ' + name); pass++; } catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; } }
function el(id) { return { id, innerHTML: '', hidden: false, value: '', dataset: {}, files: [],
  classList: { toggle() {}, add() {}, remove() {} }, addEventListener() {}, querySelectorAll() { return []; }, scrollTop: 0, scrollHeight: 0 }; }
const els = { 'view-root': el('view-root'), 'modal-root': el('modal-root'), 'toast-root': el('toast-root') };
const document = { readyState: 'complete', getElementById(id) { return els[id] || null; },
  querySelectorAll() { return []; }, querySelector() { return null; }, addEventListener() {},
  createElement(t) { return el(t); }, body: { appendChild() {} } };

const bootstrap = {
  ok: true,
  capabilities: { productKnowledge: { name: '产品知识库', enabled: true }, skills: { name: '运营 Skill', enabled: true },
    mcp: { name: '西柚 MCP', enabled: true }, python: { name: 'Python 数据处理', enabled: true },
    workflow: { name: '自动化工作流', enabled: true }, policy: { name: '平台政策知识库', enabled: true },
    memory: { name: '长期运营记忆', enabled: true }, external: { name: '外部业务执行', enabled: false } },
  tools: [{ id: 'business.overview', name: '经营概览', cost: 0 }, { id: 'workflow.keyword.research', name: '关键词调研', cost: 'mcp' }],
  suggestions: ['帮我分析销量下降', '检查广告表现'], sessions: [], artifacts: [], memories: [], schedules: [], files: [],
  overview: { sync: [{ name: '西柚 MCP', status: 'connected', detail: '' }, { name: '广告报表', status: 'no_source', detail: '' }] }
};
const sandbox = { window: null, document, console, setTimeout, clearTimeout, URL, Blob: function () {}, navigator: {},
  TextEncoder, Date, Math, JSON, Object, Array, String, Number, Promise,
  fetch: async (url, opt) => { const b = JSON.parse(opt.body);
    if (b.action === 'agent.bootstrap') return { json: async () => bootstrap };
    return { json: async () => ({ ok: true }) }; } };
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
const load = f => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', f), 'utf8'), sandbox, { filename: f });
load('core.js'); load('ai-workbench.js');

console.log('\n[DOM] AI 助手独立页面');
test('独立页面视图与动作已注册', () => {
  assert.strictEqual(typeof sandbox.Views['ai-assistant'], 'function');
  assert(sandbox.Views.actions.aiWorkbench['aiwb.send']);
  assert(sandbox.Views.actions.aiWorkbench['aiwb.approve']);
});
(async () => {
  await sandbox.AIWorkbench.init(true);
  const html = sandbox.Views['ai-assistant']();
  test('三栏布局：左快捷入口 + 中对话 + 右分析对象与上下文', () => {
    assert(html.indexOf('aiw-left') >= 0, '缺左栏');
    assert(html.indexOf('aiw-center') >= 0, '缺中栏');
    assert(html.indexOf('aiw-right') >= 0, '缺右侧「分析对象与上下文」栏');
    assert(html.indexOf('aiw-grid') >= 0);
    /* 上下文设置项多、需纵向空间，放右侧竖排；不再塞进中间挤占对话高度 */
    assert(html.indexOf('aiw-ctxbar') < 0, '不应再有中间的上下文折叠条');
    assert(html.indexOf('分析对象与上下文') >= 0, '右栏应有上下文标题');
  });
  test('左栏含快捷指令、工作流、对话历史', () => {
    assert(html.indexOf('快捷指令') >= 0);
    assert(html.indexOf('常用任务工作流') >= 0);
    assert(html.indexOf('对话历史') >= 0);
    assert((html.match(/class="aiw-quick-card"/g) || []).length === 9, '应有 9 个快捷指令');
  });
  test('中栏含欢迎页、推荐提问与输入框', () => {
    assert(html.indexOf('你好，我是 AI 总司令') >= 0);
    assert(html.indexOf('aiw-w-sug') >= 0);
    assert(html.indexOf('aiwbInput') >= 0);
  });
  test('右栏含三维度 Tab 与已选上下文/应用按钮', () => {
    ['店铺维度', 'Listing 维度', '竞品维度', '已选上下文', '应用并分析'].forEach(function (k) {
      assert(html.indexOf(k) >= 0, '右栏缺 ' + k);
    });
  });
  test('数据上下文使用真实选项（未接入明确标注）', async () => {
    // 该测试桩只实现了 agent.bootstrap，上下文选项直接走真实引擎验证
    const ctxLib = require('../lib/ai-context');
    const opts = ctxLib.options();
    assert(opts.ok);
    assert(opts.dataTypes.length === 9, '应有 9 类数据');
    assert(opts.ranges.length === 7, '应有 7 种时间范围');
    assert(opts.listingData.length > 0 && opts.competitorData.length > 0);
    const unavailable = opts.dataTypes.filter(function (t) { return t.status !== 'available'; });
    assert(unavailable.length > 0, '空数据目录下应有未接入项');
    unavailable.slice(0, 3).forEach(function (t) { assert(t.detail, '需说明原因'); });
  });
  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exitCode = 1;
})();
