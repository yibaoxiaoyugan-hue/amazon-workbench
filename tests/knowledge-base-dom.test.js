/* 商品与知识库管理 DOM 冒烟：文件夹树 / 资料列表 / 知识库助手 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0, fail = 0;
function test(name, fn) { try { fn(); console.log('  ✓ ' + name); pass++; } catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; } }
function el(id) { return { id, innerHTML: '', value: '', dataset: {}, hidden: false, files: [],
  classList: { toggle() {}, add() {}, remove() {} }, addEventListener() {}, querySelectorAll() { return []; },
  scrollTop: 0, scrollHeight: 0 }; }
const els = { 'view-root': el('view-root'), 'modal-root': el('modal-root'), 'toast-root': el('toast-root') };
const document = { readyState: 'complete', getElementById(id) { return els[id] || null; },
  querySelectorAll() { return []; }, querySelector() { return null; }, addEventListener() {},
  createElement(t) { return el(t); }, body: { appendChild() {} } };

const folders = [
  { id: 'f1', name: '商品知识库', parentId: null, kind: 'group', docCount: 0, children: [
    { id: 'f3', name: 'Anker 充电类', parentId: 'f1', kind: 'group', docCount: 1, children: [
      { id: 'f4', name: 'B0TEST0001 · JP', parentId: 'f3', kind: 'product', docCount: 0, children: [] }
    ] }
  ] },
  { id: 'f2', name: '通用知识库', parentId: null, kind: 'custom', docCount: 2, children: [] }
];
const flat = [
  { id: 'f1', name: '商品知识库', parentId: null, kind: 'group', docCount: 0 },
  { id: 'f2', name: '通用知识库', parentId: null, kind: 'custom', docCount: 2 },
  { id: 'f3', name: 'Anker 充电类', parentId: 'f1', kind: 'group', docCount: 1 },
  { id: 'f4', name: 'B0TEST0001 · JP', parentId: 'f3', kind: 'product', docCount: 0 }
];
const docs = [
  { id: 'd1', name: '退货政策.txt', ext: 'txt', size: 128, kind: 'text', status: 'indexed', chunkCount: 3,
    note: '', source: 'paste', uploadedAt: '2026-12-06T00:00:00.000Z', truncated: false },
  { id: 'd2', name: '说明书.pdf', ext: 'pdf', size: 4096, kind: 'pdf', status: 'stored-unparsed', chunkCount: 0,
    note: 'PDF 已保存；当前版本未接入正文抽取', source: 'upload', uploadedAt: '2026-12-06T00:00:00.000Z', truncated: false }
];
const bootstrap = { ok: true, tree: folders, folders: flat, stats: { folders: 4, docs: 2, chunks: 3, indexed: 1, stored: 1 },
  deepseek: false, chatSessions: [] };
const sandbox = { window: null, document, console, setTimeout, clearTimeout, URL, Blob: function () {}, navigator: {},
  TextEncoder, Date, Math, JSON, Object, Array, String, Number, Promise,
  fetch: async (url, opt) => { const b = JSON.parse(opt.body);
    if (b.action === 'kb.bootstrap') return { json: async () => bootstrap };
    if (b.action === 'kb.docs') return { json: async () => ({ ok: true, docs: docs }) };
    if (b.action === 'kb.chat.get') return { json: async () => ({ ok: true, session: { messages: [] } }) };
    return { json: async () => ({ ok: true }) }; } };
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
const load = f => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', f), 'utf8'), sandbox, { filename: f });
load('core.js'); load('knowledge-base.js');
sandbox.App.state = { products: [{ id: 'p1', asin: 'B0TEST0001', site: 'JP', group: 'Anker 充电类',
  titleSnapshot: '真实商品标题', lastPrice: 17990, lastBsr: { rank: 30 }, lastSuccessAt: '2026-12-05T10:00:00.000Z' }] };

console.log('\n[DOM] 商品与知识库管理');
test('视图与动作已注册', () => {
  assert.strictEqual(typeof sandbox.Views.products, 'function');
  assert.strictEqual(typeof sandbox.Views.bind.products, 'function');
  const A = sandbox.Views.actions.knowledgeBase;
  ['kb.folder.select', 'kb.import', 'kb.paste', 'kb.doc.preview', 'kb.chat.send', 'kb.folder.sync'].forEach(function (k) {
    assert.strictEqual(typeof A[k], 'function', k + ' 未注册');
  });
});
(async () => {
  await sandbox.KnowledgeBase.init();
  const html = sandbox.Views.products();
  test('页面标题与顶部操作区完整', () => {
    assert(html.indexOf('商品与知识库管理') >= 0);
    ['同步商品文件夹', '新建文件夹', '粘贴文本', '导入文件'].forEach(function (k) { assert(html.indexOf(k) >= 0, '缺少 ' + k); });
  });
  test('文件夹树按层级渲染商品分组与 ASIN', () => {
    assert(html.indexOf('kb-tree') >= 0);
    ['商品知识库', 'Anker 充电类', 'B0TEST0001 · JP', '通用知识库'].forEach(function (k) { assert(html.indexOf(k) >= 0, '缺少 ' + k); });
  });
  test('资料列表展示真实切分状态，未解析格式标注仅存文件', () => {
    assert(html.indexOf('退货政策.txt') >= 0);
    assert(html.indexOf('说明书.pdf') >= 0);
    assert(html.indexOf('已索引') >= 0 && html.indexOf('仅存文件') >= 0);
    assert(html.indexOf('3') >= 0);
  });
  test('右侧知识库 AI 助手与真实性说明存在', () => {
    assert(html.indexOf('知识库 AI 助手') >= 0);
    assert(html.indexOf('只依据当前文件夹的真实资料回答') >= 0);
    assert(html.indexOf('未配置大模型') >= 0);
    assert(html.indexOf('kbChatInput') >= 0);
  });
  test('商品库页签读取真实商品数据', () => {
    sandbox.KnowledgeBase.state.tab = 'products';
    const h2 = sandbox.Views.products();
    assert(h2.indexOf('B0TEST0001') >= 0);
    assert(h2.indexOf('真实商品标题') >= 0);
    assert(h2.indexOf('17990') >= 0);
    sandbox.KnowledgeBase.state.tab = 'kb';
  });
  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exitCode = 1;
})();
