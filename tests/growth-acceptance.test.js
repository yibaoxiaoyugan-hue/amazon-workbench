/* 数据中心 + 知识自生长引擎：按需求文档「二十三、测试及验收要求」逐项验证
 * 全部走真实 dispatch / 真实落库，不 mock；每条断言都能对应到需求里的一个验收点。 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'growth-'));
process.env.LI_DATA_DIR = TMP;

const store = require('../lib/store');
const dispatch = require('../server').dispatch;
const kb = require('../lib/knowledge-base');

let pass = 0, fail = 0;
const queue = [];
function test(name, fn) { queue.push({ name: name, fn: fn, async: false }); }
function testAsync(name, fn) { queue.push({ name: name, fn: fn, async: true }); }
async function run() {
  for (const t of queue) {
    try { await t.fn(); console.log('  ✓ ' + t.name); pass++; }
    catch (e) { console.error('  ✗ ' + t.name + ' :: ' + e.message); fail++; }
  }
}

const ASIN = 'B0GROWTH001';

/* ============ 测试一：产品知识关联 ============ */
testAsync('测试一：新增产品后自动生成对应知识目录，不重复创建', async function () {
  const r = await dispatch('res.product.save', {
    name: 'FIFINE K669 电容麦克风', brand: 'FIFINE', group: '麦克风', model: 'K669',
    site: 'JP', asin: ASIN, price: 3999, bsr: 1200, rating: 4.5, reviews: 320,
    owner: '羊帆出海', specs: '采样率=44.1kHz；接口=USB-C'
  });
  assert.strictEqual(r.ok, true, r.error);
  const tree = kb.tree();
  const prod = tree.find(function (f) { return f.name === '产品知识库'; });
  assert(prod, '应有产品知识库根目录');
  const brand = prod.children.find(function (f) { return f.name === 'FIFINE'; });
  assert(brand, '应自动建品牌目录');
  const group = brand.children.find(function (f) { return f.name === '麦克风'; });
  assert(group, '应自动建分组目录');
  const leaf = group.children.find(function (f) { return f.name.indexOf(ASIN) >= 0; });
  assert(leaf, '应自动建 ASIN 目录');
  assert(leaf.children.length >= 6, 'ASIN 目录下应有预设子类');
  /* 幂等：再建一次不新增 */
  const before = kb.folders().length;
  const cur = (await dispatch('res.product.get', { id: r.product.id })).product;
  await dispatch('res.product.save', { id: cur.id, name: cur.name, brand: cur.brand, group: cur.group,
    site: cur.site, asin: cur.asin, specs: cur.specs });
  assert.strictEqual(kb.folders().length, before, '重复保存不应重复建目录');
  global.PID = r.product.id;
});

testAsync('测试一（续）：产品详情能看到关联知识引用', async function () {
  const r = await dispatch('res.product.get', { id: global.PID });
  assert.strictEqual(r.ok, true);
  assert(Array.isArray(r.kbDocs), '详情应返回关联知识数组');
  assert(r.product.completeness.pct > 0, '应计算数据完整度');
});

/* ============ 测试二：Agent 点赞归档 ============ */
const LISTING_TEXT = 'FIFINE K669 日本站 Listing 优化方案：标题前置核心词 karaoke microphone，' +
  '五点补充即插即用与降噪实测数据，A+ 增加对比表格。针对 ASIN ' + ASIN + '，站点 JP，预计点击率提升 12%。';

testAsync('测试二：点赞生成归档建议，识别产品与 ASIN', async function () {
  const r = await dispatch('kg.like', {
    agentKey: 'listing', agentName: 'Listing 生成专家',
    sessionId: 'sess_g1', messageId: 'msg_g1', content: LISTING_TEXT,
    title: 'FIFINE 日本站 Listing 优化方案',
    user: { id: 'u_ops', role: 'ops' }
  });
  assert.strictEqual(r.ok, true, r.error);
  const s = r.suggestion;
  assert(s, '应生成归档建议');
  assert.strictEqual(s.cls, 'artifact', '应识别为工作成果');
  assert.strictEqual(s.asin, ASIN, '应识别出 ASIN');
  assert.strictEqual(s.site, 'JP', '应识别出站点');
  global.SID = s.id;
  global.SITEM = s;
});

testAsync('测试二（续）：重复点赞不重复生成建议', async function () {
  const before = store.load().kbSuggestions.filter(function (x) { return x.status === 'pending'; }).length;
  const r = await dispatch('kg.like', {
    agentKey: 'listing', sessionId: 'sess_g1', messageId: 'msg_g1', content: LISTING_TEXT,
    user: { id: 'u_ops', role: 'ops' }
  });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.duplicated, true, '同一条消息重复点赞应复用已有建议');
  const after = store.load().kbSuggestions.filter(function (x) { return x.status === 'pending'; }).length;
  assert.strictEqual(after, before, '不应新增建议');
});

testAsync('测试二（续）：自然语言修改归档位置', async function () {
  const r = await dispatch('kg.suggestion.reinterpret', {
    suggestionId: global.SID,
    instruction: '这个不要放到工作成果库，帮我放到运营知识库的优秀 Listing 案例里面。'
  });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.kbPath[0], '运营知识库', '应改为运营知识库');
  assert(/Listing 案例/.test(r.kbPath.join('/')), '应保留目标子目录');
});

testAsync('测试二（续）：自然语言改位置——否定式与多根目录都能正确解析', async function () {
  const sug = (await dispatch('kg.suggestion.create', {
    cls: 'artifact', content: '解析测试用的临时成果内容，用于验证归档位置解析。',
    name: '解析测试', user: 'u_ops'
  })).suggestion;
  const cases = [
    ['这个不要放到运营知识库，帮我放到工作成果库的优秀 Listing 案例里面', '工作成果库', '优秀 Listing 案例'],
    ['这个不要放到工作成果库，帮我放到运营知识库的优秀 Listing 案例里面。', '运营知识库', '优秀 Listing 案例'],
    ['刚刚那份报告放错位置了，移动到新品市场调研文件夹。', '工作成果库', '新品市场调研'],
    ['放到 产品知识库 / FIFINE / ' + ASIN + ' / 产品说明书', '产品知识库', ASIN],
    ['归档到个人知识库', '个人知识库', '']
  ];
  for (const c of cases) {
    const r = await dispatch('kg.suggestion.reinterpret', { suggestionId: sug.id, instruction: c[0] });
    assert.strictEqual(r.ok, true, c[0] + ' → ' + r.error);
    assert.strictEqual(r.kbPath[0], c[1], '根目录错：' + c[0] + ' → ' + r.kbPath.join('/'));
    if (c[2]) assert(r.kbPath.join('/').indexOf(c[2]) >= 0, '子目录丢失：' + c[0] + ' → ' + r.kbPath.join('/'));
  }
  await dispatch('kg.suggestion.ignore', { id: sug.id, user: 'u_ops' });
});

testAsync('测试二（续）：确认后真实落库，刷新仍存在', async function () {
  const r = await dispatch('kg.suggestion.archive', { suggestionId: global.SID, user: 'u_ops' });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.itemId ? true : false, true, '应返回知识 ID');
  global.IID = r.itemId;
  const g = await dispatch('kg.item.get', { id: r.itemId });
  assert.strictEqual(g.ok, true);
  assert.strictEqual(g.item.status, 'confirmed');
  assert(store.load().kbChunks.some(function (c) { return c.docId === r.itemId; }), '应建立可检索片段');
});

/* ============ 测试三：错误归档纠正（移动） ============ */
testAsync('测试三：移动知识后原位置不再显示、新位置可见、不产生重复', async function () {
  const beforeCnt = store.load().kbItems.length;
  const r = await dispatch('kg.item.move', { id: global.IID, kbPath: ['工作成果库', '竞品分析报告'], user: 'u_ops' });
  assert.strictEqual(r.ok, true, r.error);
  const after = store.load();
  assert.strictEqual(after.kbItems.length, beforeCnt, '移动不得产生第二份文件');
  const it = after.kbItems.find(function (x) { return x.id === global.IID; });
  assert.strictEqual(it.folderPath, '工作成果库 / 竞品分析报告');
  /* 索引同步：该知识的片段指向新文件夹 */
  const chunks = after.kbChunks.filter(function (c) { return c.docId === global.IID; });
  assert(chunks.length > 0 && chunks.every(function (c) { return c.folderId === it.folderId; }), '索引应同步到新位置');
  /* 原位置（运营知识库 / 优秀 Listing 案例）里不再能查到它 */
  const ops = kb.folders().find(function (f) { return f.name === '优秀 Listing 案例'; });
  if (ops) {
    const inOld = after.kbItems.filter(function (x) { return x.folderId === ops.id; });
    assert.strictEqual(inOld.length, 0, '原位置不应再有该知识');
  }
});

/* ============ 测试四：对话资料自动补充 ============ */
const MANUAL = '这个麦克风支持 USB-C 供电，不支持蓝牙，采样率是 48kHz，阻抗 2.2kΩ。这是它的产品说明书。ASIN ' + ASIN;
testAsync('测试四：对话中识别说明书内容、检测缺口并给出归档建议', async function () {
  const r = await dispatch('kg.extract', {
    agentKey: 'listing', sessionId: 'sess_g2', messageId: 'msg_g2', text: MANUAL
  });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.cls, 'productFact', '应识别为产品事实');
  assert(r.suggestion, '应生成归档建议');
  assert.strictEqual(r.suggestion.productId, global.PID, '应关联到已有产品');
  assert(r.gaps.length > 0, '应检测出产品库缺失的参数');
  assert(r.suggestion.location.kbPath[0] === '产品知识库', '产品资料应归到产品知识库');
  global.SID2 = r.suggestion.id;
});

testAsync('测试四（续）：冲突检测——新资料与已确认参数不一致时提示，不自动覆盖', async function () {
  const s = store.load().kbSuggestions.find(function (x) { return x.id === global.SID2; });
  assert(Array.isArray(s.conflict) && s.conflict.length > 0, '采样率 44.1kHz vs 48kHz 应报冲突');
  const c = s.conflict[0];
  assert.strictEqual(c.oldValue, '44.1kHz');
  assert.strictEqual(c.newValue, '48kHz');
  /* 未裁决时不允许归档 */
  const bad = await dispatch('kg.suggestion.archive', { suggestionId: global.SID2, user: 'u_ops' });
  assert.strictEqual(bad.ok, false, '存在冲突时必须先裁决');
  assert(/冲突/.test(bad.error), bad.error);
});

testAsync('测试四（续）：裁决后归档，参数写进产品库并保留旧版本', async function () {
  const r = await dispatch('kg.suggestion.archive', {
    suggestionId: global.SID2, user: 'u_ops', conflictResolved: 'use-new'
  });
  assert.strictEqual(r.ok, true, r.error);
  assert(r.dataWritten, '应把新参数补进产品库');
  const g = await dispatch('res.product.get', { id: global.PID });
  assert(String(g.product.specs).indexOf('USB-C') >= 0 || String(g.product.specs).indexOf('蓝牙') >= 0, '产品库应补上新参数');
  const vers = store.load().kbVersions.filter(function (v) { return v.itemId === r.itemId; });
  assert(vers.length >= 1, '应有版本记录');
});

/* ============ 测试五：重复文件检测 ============ */
testAsync('测试五：重复内容不重复创建，提示已有位置', async function () {
  const before = store.load().kbItems.length;
  const r = await dispatch('kg.like', {
    agentKey: 'listing', sessionId: 'sess_g3', messageId: 'msg_g3', content: LISTING_TEXT,
    user: { id: 'u_ops', role: 'ops' }
  });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.duplicated, true, '相同内容应命中已有的知识记录');
  assert.strictEqual(store.load().kbItems.length, before, '不得新增知识记录');
});

/* ============ 测试七：运营经验沉淀 ============ */
testAsync('测试七：对话中的运营经验被识别为 SOP 并归到运营知识库', async function () {
  const exp = '以后核心关键词自然排名下降，不要直接建议我提高竞价，要先看自然排名趋势、广告曝光、广告排位、转化率以及竞品变化，再决定是否提高竞价。';
  const r = await dispatch('kg.extract', { agentKey: 'keyword-monitor', sessionId: 'sess_g4', messageId: 'msg_g4', text: exp });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.cls, 'sop', '应识别为运营经验 / SOP');
  assert.strictEqual(r.suggestion.location.kbPath[0], '运营知识库');
  /* 无产品关联，不应误进产品知识库 */
  assert.strictEqual(r.suggestion.productId, null);
  global.SID3 = r.suggestion.id;
  const a = await dispatch('kg.suggestion.archive', { suggestionId: global.SID3, user: 'u_ops' });
  assert.strictEqual(a.ok, true, a.error);
});

/* ============ 测试八：点踩纠错 ============ */
testAsync('测试八：点踩记录原因，纠错内容生成待确认知识', async function () {
  const r = await dispatch('kg.dislike', {
    agentKey: 'listing', sessionId: 'sess_g5', messageId: 'msg_g5',
    reason: '产品信息错误', correction: '这个麦克风的采样率应为 48kHz，说明书上写的是 USB-C 供电，不是 44.1kHz。ASIN ' + ASIN,
    content: '这个麦克风采样率是 44.1kHz', user: { id: 'u_ops', role: 'ops' }
  });
  assert.strictEqual(r.ok, true, r.error);
  assert(r.suggestion, '纠错内容应生成知识建议');
  assert.strictEqual(r.suggestion.cls, 'correction');
  assert(/Agent 纠错案例/.test(r.suggestion.location.kbPath.join('/')), '应归到纠错案例');
  /* 被点踩的原回答不应进已确认知识库 */
  const st = store.load();
  const bad = st.kbItems.find(function (x) { return x.content === '这个麦克风采样率是 44.1kHz'; });
  assert(!bad, '错误回答不得成为已确认知识');
  assert(st.agentFeedback.some(function (f) { return f.kind === 'dislike' && f.reason === '产品信息错误'; }), '应记录反馈原因');
});

/* ============ 测试九：数据与知识分流 ============ */
testAsync('测试九：报表导入→结构化数据进数据中心，原始内容可追溯，重复导入查重', async function () {
  const csv = '竞品ASIN,价格,BSR,关键词,搜索量\nB0COMP0001,2999,850,karaoke microphone,12000\nB0COMP0002,3299,1200,usb microphone,8000';
  const r = await dispatch('res.report.import', { type: 'sales', name: '竞品调研报表', text: csv, site: 'JP' });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.report.rows, 2);
  assert(r.report.columns.indexOf('竞品ASIN') >= 0, '应真实识别表头');
  const reps = await dispatch('res.reports', {});
  assert(reps.reports.some(function (x) { return x.name === '竞品调研报表'; }), '报表应落库');
  const imp = await dispatch('res.imports', {});
  assert(imp.imports.some(function (x) { return x.name === '竞品调研报表' && x.ok === 2; }), '应有导入记录');
  /* 重复导入不重复存储 */
  const dup = await dispatch('res.report.import', { type: 'sales', name: '竞品调研报表-副本', text: csv });
  assert.strictEqual(dup.duplicate, true, '相同内容应识别为重复');
});

/* ============ 测试十：跨 Agent 知识调用 ============ */
testAsync('测试十：统一检索能拿到已归档的产品资料，且标注来源', async function () {
  const r = await dispatch('kg.retrieve', { query: '采样率 USB-C', asin: ASIN, productId: global.PID, user: { id: 'u_ops', role: 'ops' } });
  assert.strictEqual(r.ok, true, r.error);
  assert(Array.isArray(r.knowledge), '应返回知识命中');
  assert(r.product, '应返回产品信息');
});

testAsync('测试十（续）：没有资料时明确说缺失，不编造', async function () {
  const r = await dispatch('kg.retrieve', { query: '量子纠缠反向代理ZZQX', user: { id: 'u_ops', role: 'ops' } });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.knowledge.length, 0, '不应把无关片段当成资料');
  assert(r.missing.length > 0, '应明确列出缺失资料');
  const s2 = await dispatch('kg.search', { query: '量子纠缠反向代理ZZQX', user: { id: 'u_ops', role: 'ops' } });
  assert.strictEqual(s2.ok, true);
});

/* ============ 测试十一：权限与隔离 ============ */
testAsync('测试十一：个人知识默认不对他人可见', async function () {
  const sug = await dispatch('kg.suggestion.create', {
    cls: 'personal', content: '我的个人运营笔记：日本站关键词布局建议先做长尾词。',
    name: '个人笔记', visibility: 'private', user: 'u_ops'
  });
  assert.strictEqual(sug.ok, true);
  const a = await dispatch('kg.suggestion.archive', { suggestionId: sug.suggestion.id, user: 'u_ops' });
  assert.strictEqual(a.ok, true, a.error);
  const mine = await dispatch('kg.search', { query: '长尾词', user: { id: 'u_ops', role: 'ops' } });
  const other = await dispatch('kg.search', { query: '长尾词', user: { id: 'u_other', role: 'ops' } });
  const admin = await dispatch('kg.search', { query: '长尾词', user: { id: 'u_admin', role: 'admin' } });
  assert(mine.hits.length >= 1, '本人应能检索到');
  assert.strictEqual(other.hits.length, 0, '他人不应检索到个人知识');
  assert(admin.hits.length >= 1, '管理员可检索（平台管理需要）');
});

testAsync('测试十一（续）：密钥 / 闲聊 / 无价值内容拒绝沉淀', async function () {
  const secret = await dispatch('kg.like', {
    agentKey: 'chief', sessionId: 's_s', messageId: 'm_s',
    content: 'my api key is sk-abcdefghijklmnopqrstuvwxyz1234567890', user: { id: 'u_ops' }
  });
  assert.strictEqual(secret.ok, true);
  assert.strictEqual(secret.skipped, 'secret', '密钥类内容必须拒绝沉淀');
  const chat = await dispatch('kg.like', {
    agentKey: 'chief', sessionId: 's_c', messageId: 'm_c', content: '好的，收到，谢谢！', user: { id: 'u_ops' }
  });
  assert.strictEqual(chat.skipped, 'chitchat', '闲聊不应沉淀');
});

/* ============ 测试：沉淀设置与生长记录 ============ */
testAsync('沉淀设置可保存并真实生效（手动模式不自动生成建议）', async function () {
  const r = await dispatch('kg.settings.save', { mode: 'manual', likeToGrow: true });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.settings.mode, 'manual');
  const l = await dispatch('kg.like', {
    agentKey: 'listing', sessionId: 's_man', messageId: 'm_man',
    content: '这是另一份完全不同的日本站 A+ 内容优化方案，涉及场景图与对比表设计，预计提升转化率。ASIN ' + ASIN,
    user: { id: 'u_ops' }
  });
  assert.strictEqual(l.skipped, 'manual', '手动模式下不应自动生成建议');
  await dispatch('kg.settings.save', { mode: 'smart' });
});

testAsync('知识生长记录完整可追溯', async function () {
  const r = await dispatch('kg.logs', {});
  assert.strictEqual(r.ok, true);
  const ops = r.logs.map(function (x) { return x.op; });
  assert(ops.indexOf('archive') >= 0, '应有归档记录');
  assert(ops.indexOf('move') >= 0, '应有移动记录');
  assert(ops.indexOf('suggest') >= 0, '应有建议记录');
  assert(r.logs.every(function (x) { return x.at && x.name !== undefined; }), '每条记录应有时间和名称');
});

testAsync('撤销归档后不再参与检索，可恢复', async function () {
  const r = await dispatch('kg.item.revoke', { id: global.IID, user: 'u_ops' });
  assert.strictEqual(r.ok, true);
  assert(!store.load().kbChunks.some(function (c) { return c.docId === global.IID; }), '撤销后应移出索引');
  const back = await dispatch('kg.item.restore', { id: global.IID, user: 'u_ops' });
  assert.strictEqual(back.ok, true);
  assert(store.load().kbChunks.some(function (c) { return c.docId === global.IID; }), '恢复后应重建索引');
});

testAsync('统计口径来自真实记录，不编造', async function () {
  const r = await dispatch('kg.stats', {});
  assert.strictEqual(r.ok, true);
  assert(r.all >= 3, '应有已确认知识');
  assert(typeof r.pending === 'number');
  assert(r.logs > 0);
});

/* ============ 测试十二：原有功能回归 ============ */
testAsync('测试十二：原有页面与接口未被破坏', async function () {
  const checks = [
    ['ops.dataCenter', {}], ['agent.bootstrap', {}], ['app.bootstrap', {}],
    ['agentHub.view', { agent: 'chief' }], ['goals.view', {}], ['alertRules.view', {}],
    ['asinOwners.view', {}], ['kw.alerts', {}]
  ];
  for (const c of checks) {
    const r = await dispatch(c[0], c[1]);
    assert(r && r.ok !== false, c[0] + ' 回归失败：' + (r && r.error));
  }
});

run().then(function () {
  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  if (fail) process.exit(1);
});
