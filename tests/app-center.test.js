/* AI 应用中心 · 统一注册表 / 真实运行 / 导入 / 编排 / 路由 测试 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'appcenter-test-'));
process.env.LI_DATA_DIR = tmp;

const d = require('../server').dispatch;
const registry = require('../lib/app-registry');
const center = require('../lib/app-center');

let pass = 0, fail = 0;
function test(name, fn) { return Promise.resolve().then(fn).then(function () {
  console.log('  ✓ ' + name); pass++;
}).catch(function (e) { console.log('  ✗ ' + name + ' — ' + (e && e.message)); fail++; }); }

(async function () {
  console.log('\n[统一能力注册表]');
  await test('六类能力类型与十个业务分类齐备', function () {
    assert.strictEqual(registry.TYPES.length, 6);
    assert.deepStrictEqual(registry.TYPES.map(function (t) { return t.id; }), ['skill','workflow','agent','utility','connector','prompt']);
    assert.strictEqual(registry.CATEGORIES.length, 10);
  });
  await test('内置应用均来自真实工具、带唯一ID与执行入口（含合规审核与业务写入工具）', function () {
    const b = registry.builtinApps();
    /* 工具数会随能力增加而变化：只断言下限与完整性，不再锁死具体数字 */
    assert(b.length >= 19, '内置应用不应少于 19 个，实际 ' + b.length);
    assert(b.some(function (a) { return a.id === 'b.listing.compliance.audit'; }), '缺少合规审核工具');
    /* Agent 能改数据的关键工具必须在册 */
    ['b.project.create', 'b.copy.update', 'b.points.update', 'b.workspace.open'].forEach(function (id) {
      assert(b.some(function (a) { return a.id === id; }), '缺少工具 ' + id);
    });
    b.forEach(function (a) {
      assert(a.id && a.name && a.inputSchema && a.invoke && a.invoke.tool);
      assert.strictEqual(a.status, 'active');
    });
  });
  await test('81 项规划目录按业务分类逐类对齐', function () {
    const p = registry.plannedApps();
    assert.strictEqual(p.length, 81);
    const byCat = {};
    p.forEach(function (a) { byCat[a.category] = (byCat[a.category] || 0) + 1; });
    assert.deepStrictEqual(byCat, { market:7, keyword:8, listing:10, ads:10, competitor:6, review:8, stock:7, image:8, general:9, automation:8 });
    p.forEach(function (a) { assert.strictEqual(a.status, 'planned'); assert.strictEqual(a.invoke, null); });
  });
  await test('记录含唯一ID/版本/依赖/权限/运行状态字段', function () {
    const a = registry.get('b.keyword.state');
    ['id','name','type','version','description','category','inputSchema','outputSchema','deps','invoke','permission','status','source'].forEach(function (k) {
      assert(a[k] !== undefined, '缺少字段 ' + k);
    });
  });

  console.log('\n[能力开关与收藏]');
  await test('规划应用不可启用', async function () {
    const r = await d('app.status', { id: 'p.keyword.1', status: 'active' });
    assert.strictEqual(r.ok, false);
  });
  await test('内置应用可停用与恢复', async function () {
    let r = await d('app.status', { id: 'b.keyword.state', status: 'disabled' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(registry.get('b.keyword.state').status, 'disabled');
    r = await d('app.status', { id: 'b.keyword.state', status: 'active' });
    assert.strictEqual(r.ok, true);
  });
  await test('收藏状态持久化', async function () {
    await d('app.favorite', { id: 'b.keyword.state', on: true });
    assert.strictEqual(registry.get('b.keyword.state').favorite, true);
    assert.strictEqual(registry.stats().favorite, 1);
  });

  console.log('\n[真实运行]');
  await test('只读应用真实运行并写日志', async function () {
    const r = await d('app.run', { id: 'b.keyword.state', params: { limit: 3 } });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.run.status, 'done');
    assert(r.run.durationMs >= 0 && r.run.tool === 'keyword.state');
    assert(r.run.summary.indexOf('词库') >= 0);
  });
  await test('运行记录含真实来源、耗时、积分与证据', function () {
    const rs = center.runs({ appId: 'b.keyword.state' });
    assert(rs.runs.length >= 1);
    const x = rs.runs[0];
    assert(x.source && x.startedAt && x.durationMs !== undefined && x.credits === 0);
  });
  await test('规划应用运行被阻断且记录 blocked', async function () {
    const r = await d('app.run', { id: 'p.keyword.1', params: {} });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, 'NOT_IMPLEMENTED');
  });
  await test('花积分应用未审批被阻断', async function () {
    const r = await d('app.run', { id: 'b.workflow.keyword.research', params: { asin: 'B0X', site: 'JP', cap: 10 }, approved: false });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, 'NEED_APPROVAL');
  });
  await test('无 Token 时额度查询标 no_source 而非失败', async function () {
    const r = await d('app.run', { id: 'b.quota.check', params: {} });
    assert.strictEqual(r.ok, true);
    assert(r.run.status === 'no_source' || r.run.status === 'done');
  });

  console.log('\n[Skill 导入与依赖]');
  await test('SKILL.md 解析 frontmatter、依赖与执行步骤', function () {
    const md = '---\nname: 测试关键词技能\ndescription: 关键词调研\n---\n# 逻辑\n1. 读取产品事实\n2. 调用西柚 MCP get_keyword_info\n';
    const r = center.importSkill({ name: 'skill.md', data: Buffer.from(md).toString('base64') });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.import.name, '测试关键词技能');
    assert(r.import.deps.some(function (x) { return x.id === 'mcp'; }));
    assert.strictEqual(r.import.steps.length, 2);
  });
  await test('导入后注册为草稿应用，不绑定工具不可运行', async function () {
    const imp = center.importList().imports[0];
    const r = await d('app.import.register', { importId: imp.id });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.app.status, 'draft');
    const run = await d('app.run', { id: r.app.id, params: {} });
    assert.strictEqual(run.ok, false);
    assert.strictEqual(run.code, 'NOT_TESTED');
  });
  await test('自定义应用依赖校验拦截未注册工具', async function () {
    const bad = await d('app.upsert', { app: { name: '坏应用', type: 'skill', deps: [{ type: 'tool', id: 'no.such.tool' }] } });
    assert.strictEqual(bad.ok, false);
  });
  await test('绑定真实工具的自定义应用可保存，草稿不可正式运行', async function () {
    const r = await d('app.upsert', { app: { name: '我的知识检索', type: 'utility', category: 'general',
      description: '测试', deps: [{ type: 'tool', id: 'knowledge.search' }],
      invoke: { type: 'tool', tool: 'knowledge.search' } } });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.app.status, 'draft');
    const run = await d('app.run', { id: r.app.id, params: { query: '促销' } });
    assert.strictEqual(run.ok, false);
    assert.strictEqual(run.code, 'NOT_TESTED');
  });
  await test('测试运行真实执行；测试通过后手动启用才能正式运行', async function () {
    const app = center.crudList('appCenterApps').items.find(function (x) { return x.name === '我的知识检索'; });
    const t = await d('app.test', { id: app.id, params: { query: '促销' } });
    assert.strictEqual(t.ok, true);
    assert.strictEqual(t.tested, true);
    assert.strictEqual(registry.get(app.id).status, 'draft');
    const en = await d('app.status', { id: app.id, status: 'active' });
    assert.strictEqual(en.ok, true);
    const run = await d('app.run', { id: app.id, params: { query: '促销' } });
    assert.strictEqual(run.ok, true);
  });
  await test('版本快照与回退', async function () {
    const list = center.crudList('appCenterApps');
    const app = list.items.find(function (x) { return x.name === '我的知识检索'; });
    const r2 = await d('app.upsert', { app: Object.assign({}, app, { description: '修改版' }) });
    assert.strictEqual(r2.ok, true);
    const vs = await d('app.versions', { id: app.id });
    assert(vs.versions.length >= 1);
    const rb = await d('app.restore', { id: app.id, version: vs.versions[0].version });
    assert.strictEqual(rb.ok, true);
    assert.strictEqual(rb.app.status, 'draft');
  });

  console.log('\n[工作流编排]');
  await test('10 种节点类型声明真实可执行性', function () {
    assert.strictEqual(center.NODE_TYPES.length, 10);
    const exec = center.NODE_TYPES.filter(function (n) { return n.executable; }).map(function (n) { return n.id; });
    assert.deepStrictEqual(exec.sort(), ['knowledge','skill','tool']);
  });
  await test('纯工具工作流真实执行并写节点日志', async function () {
    const w = await d('app.workflow.save', { name: '测试流', nodes: [
      { id: 'n1', type: 'tool', tool: 'knowledge.search', params: { query: '促销' } }], edges: [] });
    assert.strictEqual(w.workflow.executable, true);
    const r = await d('app.workflow.run', { id: w.workflow.id });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.steps.length, 1);
    assert.strictEqual(r.steps[0].tool, 'knowledge.search');
  });
  await test('含 AI 模型节点的工作流被阻断且未执行任何步骤', async function () {
    const w = await d('app.workflow.save', { name: '含AI节点', nodes: [
      { id: 'n1', type: 'tool', tool: 'knowledge.search', params: { query: '促销' } },
      { id: 'n2', type: 'model', params: {} }], edges: [{ from: 'n1', to: 'n2' }] });
    assert.strictEqual(w.workflow.executable, false);
    const before = center.runs({}).runs.length;
    const r = await d('app.workflow.run', { id: w.workflow.id });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, 'NON_EXECUTABLE_NODE');
    const after = center.runs({}).runs.length;
    assert.strictEqual(after - before, 1); // 只写了一条 blocked 记录，没有工具步骤被执行
  });
  await test('有环工作流被拒绝执行', async function () {
    const w = await d('app.workflow.save', { name: '环', nodes: [
      { id: 'n1', type: 'tool', tool: 'knowledge.search' }, { id: 'n2', type: 'tool', tool: 'knowledge.search' }],
      edges: [{ from: 'n1', to: 'n2' }, { from: 'n2', to: 'n1' }] });
    const r = await d('app.workflow.run', { id: w.workflow.id });
    assert.strictEqual(r.ok, false);
  });

  console.log('\n[自定义 Agent / Prompt / 连接器]');
  await test('自定义 Agent 可保存与删除', async function () {
    const r = await d('app.agent.save', { item: { name: '广告助手', role: '广告运营', prompt: '分析广告', model: 'default', skills: [], tools: [] } });
    assert.strictEqual(r.ok, true);
    const list = await d('app.agent.list', {});
    assert(list.items.some(function (x) { return x.name === '广告助手'; }));
    const rm = await d('app.agent.remove', { id: r.item.id });
    assert.strictEqual(rm.ok, true);
  });
  await test('Prompt 模板可保存与复制数据', async function () {
    const r = await d('app.prompt.save', { item: { name: '日语客服', category: '客服', content: '请用日语回复 {{问题}}' } });
    assert.strictEqual(r.ok, true);
    const list = await d('app.prompt.list', {});
    assert(list.items.some(function (x) { return x.content.indexOf('{{问题}}') >= 0; }));
  });
  await test('连接器列表含西柚 MCP 已连接、多宝鱼不接入', async function () {
    const r = await d('app.connector.list', {});
    const xiyou = r.connectors.find(function (x) { return x.id === 'xiyou'; });
    const fish = r.connectors.find(function (x) { return x.id === 'multi-fish'; });
    assert.strictEqual(xiyou.status, 'connected');
    assert.strictEqual(fish.status, 'not_used');
  });

  console.log('\n[路由与助手联动]');
  await test('bootstrap 返回全量应用、节点类型、运行记录', async function () {
    const b = await d('app.bootstrap', {});
    assert.strictEqual(b.ok, true);
    assert.strictEqual(b.apps.length, b.stats.total);
    assert.strictEqual(b.types.length, 6);
    assert.strictEqual(b.nodeTypes.length, 10);
    assert(b.runs.length > 0);
  });
  await test('AI 助手 bootstrap 可发现已启用应用（共享注册表）', async function () {
    const b = await d('agent.bootstrap', {});
    assert(Array.isArray(b.callableApps));
    assert(b.callableApps.length >= 17);
    assert(b.callableApps.some(function (x) { return x.tool === 'keyword.state'; }));
  });
  await test('筛选：按类型/分类/关键词/我的应用', async function () {
    let r = await d('app.list', { filters: { type: 'workflow' } });
    assert(r.apps.length > 0 && r.apps.every(function (a) { return a.type === 'workflow'; }));
    r = await d('app.list', { filters: { category: 'keyword' } });
    assert(r.apps.length > 0 && r.apps.every(function (a) { return a.category === 'keyword'; }));
    r = await d('app.list', { filters: { q: '关键词' } });
    assert(r.apps.length > 0);
    r = await d('app.list', { filters: { scope: 'mine' } });
    assert(r.apps.some(function (a) { return a.favorite; }));
  });
  await test('无虚假运行次数/评分字段', function () {
    registry.all().forEach(function (a) {
      assert(a.usageCount === undefined && a.rating === undefined && a.successRate === undefined);
    });
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exitCode = 1;
})().catch(function (e) { console.error(e); process.exit(1); });
