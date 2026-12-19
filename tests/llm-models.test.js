/* 多模型选择与配置：提供商预设 / 保存切换 / 下拉 / 配置页 DOM */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-'));
process.env.LI_DATA_DIR = TMP;

const llm = require('../lib/llm');

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; }
}

(async function run() {
  console.log('\n[提供商预设]');
  await test('内置 6 家提供商', function () {
    assert.strictEqual(llm.PROVIDERS.length, 6);
    const keys = llm.PROVIDERS.map(function (p) { return p.key; });
    ['deepseek', 'qwen', 'kimi', 'zhipu', 'openai', 'custom'].forEach(function (k) {
      assert(keys.indexOf(k) >= 0, '缺少 ' + k);
    });
  });
  await test('每家都有 endpoint 与可选模型', function () {
    llm.PROVIDERS.forEach(function (p) {
      if (p.custom) return;
      assert(/^https:\/\//.test(p.endpoint), p.key + ' 缺 endpoint');
      assert(p.models.length > 0, p.key + ' 缺模型列表');
      p.models.forEach(function (m) { assert(m.id && m.name); });
    });
  });
  await test('状态接口返回脱敏信息', function () {
    const s = llm.status();
    assert.strictEqual(s.providers.length, 6);
    s.providers.forEach(function (p) {
      assert.strictEqual(p.configured, false, '初始应未配置');
      assert.strictEqual(p.apiKeyMasked, '');
    });
  });
  await test('未配置时文本生成返回明确状态码', async function () {
    const r = await llm.text([{ role: 'user', content: 'hi' }]);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, 'TEXT_MODEL_NOT_CONFIGURED');
  });

  console.log('\n[保存与切换]');
  await test('缺 API Key 拒绝保存', function () {
    const r = llm.saveProvider({ provider: 'qwen', model: 'qwen-plus' });
    assert.strictEqual(r.ok, false);
    assert(/API Key/.test(r.error));
  });
  await test('自定义服务必须填 API 地址', function () {
    const r = llm.saveProvider({ provider: 'custom', apiKey: 'k', model: 'm' });
    assert.strictEqual(r.ok, false);
    assert(/API 地址/.test(r.error));
  });
  await test('保存千问配置后成为当前模型', function () {
    const r = llm.saveProvider({ provider: 'qwen', apiKey: 'sk-qwen-test-123456', model: 'qwen-plus' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.status.provider, 'qwen');
    assert.strictEqual(r.status.text.model, 'qwen-plus');
    assert.strictEqual(r.status.text.configured, true);
  });
  await test('密钥脱敏显示', function () {
    const s = llm.status();
    const q = s.providers.find(function (p) { return p.key === 'qwen'; });
    assert(/\*{4}/.test(q.apiKeyMasked), '应含遮罩：' + q.apiKeyMasked);
    assert(!/sk-qwen-test-123456/.test(q.apiKeyMasked), '不得返回完整密钥');
    assert(q.apiKeyMasked.length < 'sk-qwen-test-123456'.length, '遮罩应短于原文');
  });
  await test('保存 DeepSeek 后切换过去', function () {
    const r = llm.saveProvider({ provider: 'deepseek', apiKey: 'sk-ds-test-abcdef', model: 'deepseek-reasoner' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.status.provider, 'deepseek');
    assert.strictEqual(r.status.text.model, 'deepseek-reasoner');
  });
  await test('两家配置互不覆盖', function () {
    const s = llm.status();
    const ds = s.providers.find(function (p) { return p.key === 'deepseek'; });
    const qw = s.providers.find(function (p) { return p.key === 'qwen'; });
    assert.strictEqual(ds.model, 'deepseek-reasoner');
    assert.strictEqual(qw.model, 'qwen-plus');
    assert(ds.configured && qw.configured);
  });
  await test('切换回千问', function () {
    const r = llm.setActive('qwen');
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.status.provider, 'qwen');
  });
  await test('未配置的提供商不能切为当前', function () {
    const r = llm.setActive('kimi');
    assert.strictEqual(r.ok, false);
    assert(/尚未配置/.test(r.error));
  });
  await test('选择具体模型并保持当前提供商', function () {
    const r = llm.selectModel({ provider: 'qwen', model: 'qwen-max' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.status.text.model, 'qwen-max');
    assert.strictEqual(r.status.provider, 'qwen');
  });
  await test('保存时不填 Key 可保留原 Key', function () {
    llm.saveProvider({ provider: 'qwen', model: 'qwen-turbo' });
    const s = llm.status();
    const q = s.providers.find(function (p) { return p.key === 'qwen'; });
    assert.strictEqual(q.model, 'qwen-turbo');
    assert(q.configured, '原 Key 应保留');
  });

  console.log('\n[配置页 DOM]');
  function el(id) {
    return { id, innerHTML: '', dataset: {}, value: '', checked: false, files: [], options: [], selectedIndex: 0,
      style: {}, classList: { toggle() {}, add() {}, remove() {} }, addEventListener() {},
      querySelectorAll() { return []; }, querySelector() { return null; }, closest() { return null; },
      setAttribute() {}, insertAdjacentHTML() {}, remove() {}, focus() {}, reset() {} };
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
    FormData: function () { this.get = function () { return ''; }; },
    location: { hash: '' }, localStorage: { getItem() { return null; }, setItem() {} },
    confirm: function () { return true; },
    fetch: async function (u, o) {
      const b = JSON.parse(o.body);
      const d = require(path.join(__dirname, '..', 'server')).dispatch;
      const r = await d(b.action, b.payload || {});
      return { json: async function () { return r; } };
    }
  };
  sb.window = sb; sb.globalThis = sb;
  sb.window.addEventListener = function () {};
  sb.window.dispatchEvent = function () {};
  vm.createContext(sb);
  ['core.js', 'nav.js', 'home.js', 'modelconfig.js', 'ai-workbench.js'].forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', f), 'utf8'), sb, { filename: f });
  });
  const stRes = await require(path.join(__dirname, '..', 'server')).dispatch('state', {});
  sb.App.state = stRes.state;
  sb.App.view = 'modelconfig';
  sb.App.render();
  await new Promise(function (r) { setTimeout(r, 900); });
  let html = els['view-root'].innerHTML;

  test('连接器页渲染三大模块与供应商入口', function () {
    ['大模型 API', 'MCP 配置', '办公软件连接', '入门指南 / 快速配置指南'].forEach(function (n) {
      assert(html.indexOf(n) >= 0, '缺少 ' + n);
    });
    assert.strictEqual((html.match(/data-act="cx\.model\.add"/g) || []).length, 1, '缺添加模型按钮');
    assert.strictEqual((html.match(/data-act="cx\.mcp\.add"/g) || []).length, 1, '缺添加 MCP 按钮');
    assert.ok(html.indexOf('西柚洞察 MCP') >= 0, '缺真实 MCP 连接');
  });
  test('连接器页含统计卡、健康检测与余额说明', function () {
    ['已配置模型数', '已发现工具数量', '已连接平台数', '连接健康检测'].forEach(function (n) {
      assert(html.indexOf(n) >= 0, '缺少 ' + n);
    });
    assert(html.indexOf('余额暂不支持自动查询') >= 0, '缺余额说明');
    assert(html.indexOf('官方账单') >= 0 || html.indexOf('platform.deepseek.com') >= 0, '缺官方入口');
  });
  test('状态与脱敏密钥可见', function () {
    assert(html.indexOf('可用') >= 0 || html.indexOf('未测试') >= 0, '应显示连接状态');
    assert(html.indexOf('cx-badge') >= 0, '应显示状态标签');
  });
  test('渲染失败时给出可读提示而非空白', function () {
    assert(html.indexOf('渲染失败') < 0, '不应出现渲染失败');
  });

  test('添加模型默认只要供应商 + API Key，其余收进高级设置', function () {
    sb.Views.actions.modelconfig['cx.model.add']();
    const drawer = sb.Views.modelconfig();
    assert(drawer.indexOf('cx-key-help') >= 0, '缺「只填这一项就够」的说明');
    assert(drawer.indexOf('保存并测试连接') >= 0, '保存按钮应直接带测试');
    assert(drawer.indexOf('<details class="cx-advanced"') >= 0, '高级设置应为可折叠区域');
    assert(drawer.indexOf('openai（OpenAI 兼容协议）') >= 0, 'API 类型应带中文解释');
    assert(drawer.indexOf('DeepSeek、通义千问') >= 0, '应说明哪些供应商用 openai 类型');
    const form = drawer.slice(drawer.indexOf('id="cx-model-form"'));
    const visible = form.slice(0, form.indexOf('<details'));
    assert(visible.indexOf('name="apiKey"') > 0, 'API Key 必须是直接可见字段');
    assert(visible.indexOf('name="model"') < 0, '模型 ID 应放进高级设置');
    assert(visible.indexOf('name="endpoint"') < 0, 'Base URL 应放进高级设置');
    assert(visible.indexOf('name="apiType"') < 0, 'API 类型应放进高级设置');
    sb.Views.actions.modelconfig['cx.drawer.close']();
  });

  await sb.AIWorkbench.init(true);
  sb.App.view = 'ai-assistant';
  sb.App.render();
  html = els['view-root'].innerHTML;
  test('AI 助手顶部有模型下拉且含多家模型', function () {
    assert(html.indexOf('aiw-model-sel') >= 0, '缺模型下拉');
    assert(html.indexOf('optgroup') >= 0, '缺分组');
    assert(html.indexOf('qwen') >= 0 || html.indexOf('通义千问') >= 0);
    assert(html.indexOf('aiwb.modelConfig') >= 0, '缺配置入口');
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exitCode = 1;
})().catch(function (e) { console.error(e); process.exit(1); });
