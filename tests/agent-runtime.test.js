/* Agent Runtime 改造验收：真实工具调用 / 写数据 / 工作空间控制 / 选品 Agent / 跨 Agent 派发
 *
 * 与 agent-health / agent-toolcall 互补：这里测「能不能真正改数据、能不能被派发」。
 */
'use strict';
const assert = require('assert');
const path = require('path');

const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}

const agentTools = require(path.join(ROOT, 'lib', 'agent-tools.js'));
const agentChat = require(path.join(ROOT, 'lib', 'agent-chat.js'));
const listingGen = require(path.join(ROOT, 'lib', 'listing-gen.js'));
const srv = require(path.join(ROOT, 'server.js'));

(async function () {
  agentTools.setDispatcher(srv.dispatch);
  const all = agentTools.TOOLS();
  const ids = all.map(function (x) { return x.id; });

  console.log('\n[改造] 工具层能力');
  await t('写操作工具已注册（改数据的前提）', function () {
    ['project.create', 'copy.update', 'points.update', 'image.update', 'aplus.update'].forEach(function (id) {
      assert(ids.indexOf(id) >= 0, '缺少写工具 ' + id);
    });
    const writes = all.filter(function (x) { return x.write; });
    assert(writes.length >= 7, '写工具应 >= 7，实际 ' + writes.length);
  });

  await t('工作空间控制工具已注册', function () {
    assert(ids.indexOf('workspace.open') >= 0, '缺 workspace.open');
    assert(ids.indexOf('workspace.focus') >= 0, '缺 workspace.focus');
  });

  await t('选品工具已注册', function () {
    ['selection.state', 'selection.task.create', 'selection.profit.calculate'].forEach(function (id) {
      assert(ids.indexOf(id) >= 0, '缺少选品工具 ' + id);
    });
  });

  await t('跨 Agent 派发工具已注册', function () {
    assert(ids.indexOf('agent.dispatch') >= 0, '缺 agent.dispatch');
  });

  await t('供应链/广告真实数据工具已注册', function () {
    assert(ids.indexOf('inventory.state') >= 0, '缺 inventory.state');
    assert(ids.indexOf('ads.state') >= 0, '缺 ads.state');
  });

  console.log('\n[改造] 工具真实执行（不是空壳）');
  let projectId = null;
  await t('新建项目真的落库', async function () {
    const r = await agentTools.runTool('project.create', { name: '改造验收项目' });
    assert(r.ok, r.error);
    projectId = r.data.project.id;
    assert(projectId, '应返回项目 ID');
    const got = listingGen.getProject(projectId);
    assert(got.ok && got.project.name === '改造验收项目', '项目应真实存在');
  });

  await t('改卖点真的写入并可读回', async function () {
    const r = await agentTools.runTool('points.update', {
      projectId: projectId, items: [{ text: '便携轻巧' }, { text: '续航 12 小时', type: 'differentiation' }]
    });
    assert(r.ok, r.error);
    const back = await agentTools.runTool('project.detail', { projectId: projectId });
    assert(back.ok, back.error);
    assert.strictEqual(back.data.points.length, 2, '应读到 2 条卖点');
    assert(back.data.points[0].text === '便携轻巧', '卖点内容应一致');
  });

  await t('改文案真的写入并可读回', async function () {
    const r = await agentTools.runTool('copy.update', {
      projectId: projectId, site: 'US', title: 'Portable Bluetooth Speaker with 12H Playtime'
    });
    assert(r.ok, r.error);
    const back = await agentTools.runTool('project.detail', { projectId: projectId, site: 'US' });
    const us = back.data.copies.find(function (c) { return c.site === 'US'; });
    assert(us && /Portable Bluetooth/.test(us.title), '标题应已写入');
  });

  await t('改图片策划只影响指定那张', async function () {
    /* 先造 7 张图的计划 */
    const base = [];
    for (let i = 1; i <= 7; i++) base.push({ key: 'k' + i, label: '图' + i, theme: '主题' + i });
    await listingGen.saveImagePlan({ projectId: projectId, items: base });
    const r = await agentTools.runTool('image.update', { projectId: projectId, index: 3, theme: '改成冷色调' });
    assert(r.ok, r.error);
    const cur = listingGen.getImages(projectId).plan;
    assert.strictEqual(cur.items[2].theme, '改成冷色调', '第 3 张应被改');
    assert.strictEqual(cur.items[0].theme, '主题1', '第 1 张不应被动');
  });

  await t('利润测算是确定性计算（不是模型瞎猜）', async function () {
    const r = await agentTools.runTool('selection.profit.calculate', { price: 100, cost: 30, shipping: 10, fbaFee: 20 });
    assert(r.ok, r.error);
    /* 100 - (30+10+20+15) = 25，毛利率 25% */
    assert.strictEqual(r.data.profit, 25, '毛利应为 25，实际 ' + r.data.profit);
    assert.strictEqual(r.data.margin, 25, '毛利率应为 25%');
    assert(/未含广告费/.test(r.data.note), '必须说明未含哪些成本');
  });

  await t('工作空间控制返回受控指令', async function () {
    const r = await agentTools.runTool('workspace.open', { view: 'listing' });
    assert(r.ok, r.error);
    assert.strictEqual(r.data.workspace.view, 'listing');
  });

  await t('工作空间拒绝非法页面', async function () {
    const r = await agentTools.runTool('workspace.open', { view: '../../etc/passwd' });
    assert.strictEqual(r.ok, false, '非法页面必须拒绝');
  });

  await t('跨 Agent 派发拒绝未知 Agent', async function () {
    const r = await agentTools.runTool('agent.dispatch', { agent: 'hacker', question: 'x' });
    assert.strictEqual(r.ok, false);
    assert(/不认识/.test(r.error));
  });

  console.log('\n[改造] 各 Agent 的工具权限');
  const vt = agentChat.VIEW_TOOLS;
  await t('Listing Agent 能改数据', function () {
    const list = vt.listing;
    ['copy.update', 'points.update', 'project.create'].forEach(function (id) {
      assert(list.indexOf(id) >= 0, 'Listing 应有 ' + id);
    });
  });
  await t('每个 Agent 都能检索知识库', function () {
    ['monitor', 'competitor-monitor', 'listing', 'analytics', 'inventory', 'keyword-monitor', 'selection', 'chief']
      .forEach(function (k) {
        assert((vt[k] || []).indexOf('knowledge.search') >= 0, k + ' 缺 knowledge.search');
      });
  });
  await t('每个 Agent 都能控制工作空间', function () {
    ['monitor', 'competitor-monitor', 'listing', 'analytics', 'inventory', 'keyword-monitor', 'selection', 'chief']
      .forEach(function (k) {
        assert((vt[k] || []).indexOf('workspace.open') >= 0, k + ' 缺 workspace.open');
      });
  });
  await t('选品 Agent 有独立系统提示词', function () {
    assert(agentChat.ROLES.selection, '缺 selection 角色');
    const sys = agentChat.ROLES.selection.system;
    assert(sys.length > 20, '提示词太短');
    assert(/待调研|不允许编造/.test(sys), '必须禁止编造市场数据');
  });
  await t('只有总司令能派发子 Agent', function () {
    assert(vt.chief.indexOf('agent.dispatch') >= 0, '总司令应能派发');
    assert(vt.listing.indexOf('agent.dispatch') < 0, 'Listing 不应能派发');
    assert(vt.monitor.indexOf('agent.dispatch') < 0, '巡检不应能派发');
  });

  /* 清理 */
  if (projectId) listingGen.removeProject(projectId);

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exit(1);
})().catch(function (e) {
  console.error('  ✗ 测试异常：' + e.message);
  process.exit(1);
});
