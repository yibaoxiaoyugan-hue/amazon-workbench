/* 商品与知识库管理：文件夹 / 真实导入切分 / 检索 / 知识库问答 测试 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-test-'));
process.env.LI_DATA_DIR = tmp;

const store = require('../lib/store');
const kb = require('../lib/knowledge-base');
const kbAssistant = require('../lib/kb-assistant');
const d = require('../server').dispatch;
const tools = require('../lib/agent-tools');

let pass = 0, fail = 0;
function test(name, fn) { return Promise.resolve().then(fn).then(function () {
  console.log('  ✓ ' + name); pass++;
}).catch(function (e) { console.log('  ✗ ' + name + ' — ' + (e && e.message)); fail++; }); }

function zipStored(entries) {
  const locals = [], centrals = []; let offset = 0;
  entries.forEach(function (e) {
    const nb = Buffer.from(e.name, 'utf8'), db = Buffer.from(e.content, 'utf8');
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0, 6); lh.writeUInt16LE(0, 8);
    lh.writeUInt32LE(0, 14); lh.writeUInt32LE(db.length, 18); lh.writeUInt32LE(db.length, 22);
    lh.writeUInt16LE(nb.length, 26); lh.writeUInt16LE(0, 28);
    locals.push(lh, nb, db);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0, 8); ch.writeUInt16LE(0, 10); ch.writeUInt32LE(0, 16);
    ch.writeUInt32LE(db.length, 20); ch.writeUInt32LE(db.length, 24);
    ch.writeUInt16LE(nb.length, 28); ch.writeUInt16LE(0, 30); ch.writeUInt16LE(0, 32);
    ch.writeUInt32LE(offset, 42);
    centrals.push(ch, nb);
    offset += lh.length + nb.length + db.length;
  });
  const cd = Buffer.concat(centrals), lo = Buffer.concat(locals);
  const eo = Buffer.alloc(22);
  eo.writeUInt32LE(0x06054b50, 0); eo.writeUInt16LE(entries.length, 8); eo.writeUInt16LE(entries.length, 10);
  eo.writeUInt32LE(cd.length, 12); eo.writeUInt32LE(lo.length, 16);
  return Buffer.concat([lo, cd, eo]);
}

(async function () {
  const s = store.load();
  s.products = [{ id: 'p1', asin: 'B0TEST0001', site: 'JP', group: '充电类', brand: 'FIFINE', titleSnapshot: '测试充电宝' },
    { id: 'p2', asin: 'B0TEST0002', site: 'US', group: '充电类', brand: 'FIFINE', titleSnapshot: '另一款' }];
  /* 新版：产品知识目录建立在统一产品库 products2 上 */
  s.products2 = [
    { id: 'p1', name: '测试充电宝', brand: 'FIFINE', group: '充电类', asin: 'B0TEST0001', site: 'JP' },
    { id: 'p2', name: '另一款', brand: 'FIFINE', group: '充电类', asin: 'B0TEST0002', site: 'US' }
  ];
  store.save(s);

  console.log('\n[文件夹]');
  await test('从真实商品库自动建立分组与 ASIN 文件夹（幂等）', function () {
    kb.ensureProductFolders();
    const before = kb.folders().length;
    kb.ensureProductFolders();
    assert.strictEqual(kb.folders().length, before);
    const tree = kb.tree();
    /* 四个预设根目录 */
    ['产品知识库', '运营知识库', '工作成果库', '个人知识库'].forEach(function (n) {
      assert(tree.some(function (f) { return f.name === n; }), '缺少根目录 ' + n);
    });
    /* 产品 → 品牌 → 分组 → ASIN 目录链 */
    const prod = tree.find(function (f) { return f.name === '产品知识库'; });
    const brand = prod.children.find(function (f) { return f.name === 'FIFINE'; });
    assert(brand, '缺少品牌目录');
    const group = brand.children.find(function (f) { return f.name === '充电类'; });
    assert(group, '缺少分组目录');
    assert(group.children.some(function (c) { return c.name.indexOf('B0TEST') >= 0; }), '缺少 ASIN 目录');
    /* 运营知识库下保留旧「通用知识库」资料，便于追溯（未预置时视为通过） */
    const ops = tree.find(function (f) { return f.name === '运营知识库'; });
    assert(ops, '缺少运营知识库');
    assert(ops.children.some(function (f) { return f.name === '关键词运营'; }), '运营知识库应有预设子目录');
  });
  await test('自定义文件夹创建、重名拦截与级联删除', function () {
    const a = kb.folderCreate({ name: '运营 SOP' });
    assert.strictEqual(a.ok, true);
    const dup = kb.folderCreate({ name: '运营 SOP' });
    assert.strictEqual(dup.ok, false);
    kb.folderRename({ id: a.folder.id, name: '运营 SOP 2026' });
    const child = kb.folderCreate({ name: '子目录', parentId: a.folder.id });
    const imp = kb.addDoc({ folderId: child.folder.id, name: '规范.txt', text: '所有促销必须先查额度。' });
    assert.strictEqual(imp.ok, true);
    const del = kb.folderDelete(a.folder.id);
    assert.strictEqual(del.ok, true);
    assert.strictEqual(del.removedFolders, 2);
    assert.strictEqual(del.removedDocs, 1);
    assert.strictEqual(kb.search('促销', null, 5).filter(function (h) { return h.docName === '规范.txt'; }).length, 0);
  });

  console.log('\n[真实导入与切分]');
  let root;
  await test('文本导入生成可检索真实片段', function () {
    root = kb.tree().find(function (f) { return f.name === '运营知识库'; });
    const r = kb.addDoc({ folderId: root.id, name: '退货政策.txt',
      text: '日本站退货政策\n退货窗口为 30 天，商品需保持原包装。\n\n客服话术\n先确认订单号，再核对退货原因。' });
    assert.strictEqual(r.ok, true);
    assert(r.doc.chunkCount >= 1);
    assert.strictEqual(r.doc.status, 'indexed');
    const hits = kb.search('退货窗口', null, 5);
    assert(hits.length >= 1);
    assert.strictEqual(hits[0].docName, '退货政策.txt');
    assert(hits[0].snippet.indexOf('30 天') >= 0);
  });
  await test('CSV 按行真实解析，不虚构字段', function () {
    const csv = Buffer.from('关键词,搜索量\nモバイルバッテリー,12000\nUSB-C ケーブル,8000').toString('base64');
    const r = kb.addDoc({ folderId: root.id, name: '关键词.csv', data: csv });
    assert.strictEqual(r.ok, true);
    const got = kb.docGet(r.doc.id);
    const text = got.chunks.map(function (c) { return c.text; }).join('\n');
    assert(text.indexOf('关键词=モバイルバッテリー') >= 0);
    assert(text.indexOf('搜索量=12000') >= 0);
    assert(kb.search('モバイルバッテリー', null, 5).length >= 1);
  });
  await test('XLSX 用内置解包真实读取单元格', function () {
    const buf = zipStored([
      { name: 'xl/sharedStrings.xml', content: '<sst><si><t>ASIN</t></si><si><t>B0TEST0001</t></si></sst>' },
      { name: 'xl/worksheets/sheet1.xml', content: '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>搜索量</t></is></c><c r="B2"><v>12000</v></c></row></sheetData></worksheet>' }
    ]);
    const r = kb.addDoc({ folderId: root.id, name: '报表.xlsx', data: buf.toString('base64') });
    assert.strictEqual(r.ok, true);
    const text = kb.docGet(r.doc.id).chunks.map(function (c) { return c.text; }).join('\n');
    assert(text.indexOf('B0TEST0001') >= 0);
    assert(text.indexOf('搜索量 | 12000') >= 0);
  });
  await test('PDF 只存文件不生成虚构片段', function () {
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF').toString('base64');
    const r = kb.addDoc({ folderId: root.id, name: '说明书.pdf', data: pdf });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.doc.status, 'stored-unparsed');
    assert.strictEqual(r.doc.chunkCount, 0);
    assert(r.doc.note.indexOf('未接入正文抽取') >= 0);
  });
  await test('切分有长度与数量上限，不会无限膨胀', function () {
    const r = kb.splitText(('这是一个真实段落，需要被切分。\n').repeat(3000), { chunkChars: 200, maxChunks: 5 });
    assert.strictEqual(r.chunks.length, 5);
    assert(r.chunks.every(function (c) { return c.text.length <= 200; }));
    assert.strictEqual(r.truncated, true);
  });
  await test('文档移动后片段跟随文件夹，检索范围正确', function () {
    const prod = kb.tree().find(function (f) { return f.name === '产品知识库'; });
    const target = prod.children[0].children[0].children[0];
    const doc = kb.docs(root.id).docs.find(function (x) { return x.name === '退货政策.txt'; });
    const mv = kb.docMove({ id: doc.id, folderId: target.id });
    assert.strictEqual(mv.ok, true);
    const inFolder = kb.search('退货窗口', target.id, 5);
    const inRoot = kb.search('退货窗口', root.id, 5);
    assert(inFolder.length >= 1);
    assert.strictEqual(inRoot.length, 0);
    kb.docMove({ id: doc.id, folderId: root.id });
  });

  console.log('\n[知识库 AI 助手]');
  await test('未配置大模型时返回原文片段且不编造', async function () {
    const r = await d('kb.ask', { folderId: root.id, question: '退货窗口多久？' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.mode, 'excerpt');
    assert(r.answer.indexOf('30 天') >= 0);
    assert(r.sources.length >= 1);
    assert.strictEqual(r.sources[0].docName, '退货政策.txt');
  });
  await test('无命中时明确提示补充资料', async function () {
    const r = await d('kb.ask', { folderId: root.id, question: '火星基地的定价策略是什么' });
    assert.strictEqual(r.mode, 'no-hit');
    assert(r.answer.indexOf('没有检索到') >= 0);
  });
  await test('会话持久化并可回读', async function () {
    const r = await d('kb.ask', { folderId: root.id, question: '客服话术是什么？' });
    const got = await d('kb.chat.get', { id: r.sessionId });
    assert.strictEqual(got.ok, true);
    assert(got.session.messages.length >= 2);
    assert(got.session.messages[1].sources.length >= 1);
  });
  await test('全局 AI 助手的 knowledge.search 能检索用户知识库', function () {
    const r = tools.searchKnowledge('退货窗口', 'user');
    assert(r.some(function (h) { return h.scope === 'user' && h.title.indexOf('退货政策') >= 0; }));
  });

  console.log('\n[服务端路由]');
  await test('kb.bootstrap 自动建文件夹并返回统计', async function () {
    const r = await d('kb.bootstrap', {});
    assert.strictEqual(r.ok, true);
    assert(r.tree.length >= 2);
    assert(r.stats.docs >= 4);
    assert(typeof r.deepseek === 'boolean');
  });
  await test('kb.docs / kb.doc.get / kb.search 路由真实返回', async function () {
    const list = await d('kb.docs', { folderId: root.id });
    assert(list.ok && list.docs.length >= 3);
    const one = await d('kb.doc.get', { id: list.docs[0].id });
    assert(one.ok && Array.isArray(one.chunks));
    const sr = await d('kb.search', { query: '退货窗口', folderId: root.id });
    assert(sr.ok && sr.hits.length >= 1);
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exitCode = 1;
})();
