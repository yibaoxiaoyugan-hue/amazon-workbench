/* 第三~六阶段验收：三 Tab 真实数据 / 版本回退 / 失败重试分类 / Listing 标准实现
 *
 * 原则：只断言「真实数据通路」，不测外观。
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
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
const panelSrc = fs.readFileSync(path.join(ROOT, 'public/js/agent-panel.js'), 'utf8');

(async function () {
  agentTools.setDispatcher(srv.dispatch);

  console.log('\n[阶段四] 右侧三 Tab 接真实数据');
  await t('任务 Tab 拉真实任务库', function () {
    assert(/agent\.chat\.tasks/.test(panelSrc), '任务 Tab 应拉 agent.chat.tasks');
    assert(/realTasks/.test(panelSrc), '应使用真实任务字段');
  });
  await t('任务 Tab 有失败原因与重试入口', function () {
    assert(/ap-task-err/.test(panelSrc), '应显示失败原因');
    assert(/ap\.retry/.test(panelSrc), '应有重试按钮');
    assert(/ap\.fixconfig/.test(panelSrc), '配置类失败应引导去改配置');
  });
  await t('工作流 Tab 拉真实可用工作流', function () {
    assert(/agent\.chat\.workflows/.test(panelSrc), '工作流 Tab 应拉真实工作流');
    assert(/ap\.wf\.ask/.test(panelSrc), '应能从工作流直接让 Agent 执行');
  });
  await t('不可重试的错误不显示重试按钮', function () {
    assert(/t\.retriable !== false/.test(panelSrc), '不可重试时应改用「去改配置」');
  });

  console.log('\n[阶段六] 失败分类正确');
  const srcChat = fs.readFileSync(path.join(ROOT, 'lib/agent-chat.js'), 'utf8');
  await t('有错误分类函数', function () {
    assert(/function classifyError/.test(srcChat), '缺 classifyError');
    assert(/function isRetriable/.test(srcChat), '缺 isRetriable');
  });
  await t('配置/额度类不判定为可重试', function () {
    /* 从源码推断分类逻辑：config 与 quota 不在可重试集合里 */
    const m = srcChat.match(/function isRetriable[\s\S]*?\n}/);
    assert(m, '缺 isRetriable 实现');
    assert(!/return .*config/.test(m[0]), 'config 不应可重试');
    assert(!/return .*quota/.test(m[0]), 'quota 不应可重试');
    assert(/timeout/.test(m[0]), 'timeout 应可重试');
  });
  await t('任务记录写入错误类型', function () {
    assert(/errorKind:/.test(srcChat), '任务应记录 errorKind');
    assert(/retriable:/.test(srcChat), '任务应记录 retriable');
  });

  console.log('\n[阶段三] Listing 版本管理与回退');
  let id = null;
  await t('版本工具已注册', function () {
    const ids = agentTools.TOOLS().map(function (x) { return x.id; });
    ['version.list', 'version.snapshot', 'version.restore'].forEach(function (x) {
      assert(ids.indexOf(x) >= 0, '缺少 ' + x);
    });
  });
  await t('Listing Agent 有版本权限', function () {
    const list = agentChat.VIEW_TOOLS.listing;
    ['version.list', 'version.snapshot', 'version.restore'].forEach(function (x) {
      assert(list.indexOf(x) >= 0, 'Listing 应有 ' + x);
    });
  });
  await t('快照 → 改坏 → 回退 能恢复原内容', async function () {
    const p = listingGen.createProject({ name: '版本验收' });
    id = p.project.id;
    await agentTools.runTool('points.update', { projectId: id, items: [{ text: '原始卖点' }] });
    const snap = await agentTools.runTool('version.snapshot', { projectId: id, note: '改之前' });
    assert(snap.ok, snap.error);
    const vid = snap.data.version.id;
    await agentTools.runTool('points.update', { projectId: id, items: [{ text: '改坏' }] });
    let d = await agentTools.runTool('project.detail', { projectId: id });
    assert.strictEqual(d.data.points[0].text, '改坏', '前置：应已改');
    const res = await agentTools.runTool('version.restore', { projectId: id, versionId: vid });
    assert(res.ok, res.error);
    d = await agentTools.runTool('project.detail', { projectId: id });
    assert.strictEqual(d.data.points[0].text, '原始卖点', '回退后应恢复原卖点');
  });
  await t('回退保留已出好的图（不丢图）', async function () {
    const cur = listingGen.getImages(id).plan;
    /* 给第 1 张塞一张假图，再回退，图应还在 */
    const items = cur ? cur.items.map(function (x) { return Object.assign({}, x); })
      : [{ key: 'main', no: 1, label: '主图', theme: 't' }];
    items[0].image = { b64: 'ZmFrZQ==' };
    await listingGen.saveImagePlan({ projectId: id, items: items });
    const snap = await agentTools.runTool('version.snapshot', { projectId: id, note: '有图时' });
    const vid = snap.data.version.id;
    /* 改掉策划文字后回退 */
    await agentTools.runTool('image.update', { projectId: id, index: 1, theme: '改了' });
    await agentTools.runTool('version.restore', { projectId: id, versionId: vid });
    const after = listingGen.getImages(id).plan;
    assert(after.items[0].image && after.items[0].image.b64, '回退不应把已出好的图弄丢');
  });
  await t('回退不存在的版本会报错', async function () {
    const r = await agentTools.runTool('version.restore', { projectId: id, versionId: 'lgv_not_exist' });
    assert.strictEqual(r.ok, false);
  });

  console.log('\n[阶段四] 工作流接口真实返回');
  await t('巡检 Agent 能列出真实工作流', function () {
    const r = agentChat.workflowsFor('monitor');
    assert(r.ok);
    assert(r.workflows.length >= 1, '应至少有一个工作流');
    assert(r.workflows.some(function (w) { return w.id === 'workflow.inspection'; }), '应有巡检工作流');
  });
  await t('工作流标明是否需要确认', function () {
    const r = agentChat.workflowsFor('monitor');
    r.workflows.forEach(function (w) { assert(typeof w.needConfirm === 'boolean', w.id + ' 缺 needConfirm'); });
  });
  await t('没有工作流权限的 Agent 返回空', function () {
    const r = agentChat.workflowsFor('launch');
    assert(r.ok);
    assert.strictEqual(r.workflows.length, 0, '新品页不应有工作流权限');
  });

  await t('任务查询按 Agent 隔离', async function () {
    const r = agentChat.taskList('monitor', 10);
    assert(r.ok);
    assert(Array.isArray(r.tasks));
    r.tasks.forEach(function (x) { assert.strictEqual(x.agentKey, 'monitor', '不应混入其它 Agent 的任务'); });
  });

  if (id) listingGen.removeProject(id);

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exit(1);
})().catch(function (e) {
  console.error('  ✗ 测试异常：' + e.message);
  process.exit(1);
});
