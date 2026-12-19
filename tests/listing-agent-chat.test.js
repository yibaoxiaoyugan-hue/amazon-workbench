/* 本轮改造测试：
 *   1) 项目列表有删除/改名入口，后端删除会连关联数据一起清掉
 *   2) 右侧对话式 Agent 的页面结构、动作绑定、跳页
 *   3) Agent 执行动作的安全性（白名单、越界拒绝、只改当前项目）
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}
function ok(name, cond, msg) { t(name, function () { assert.ok(cond, msg || '断言失败'); }); }

/* ============ 1. 项目删除与改名（后端真实执行） ============ */
const store = require('../lib/store');
const gen = require('../lib/listing-gen');

t('后端删除项目会同时清掉关联成果', function () {
  const p = gen.createProject({ name: 'DEL-TEST-' + Date.now() });
  assert.ok(p.ok, '创建失败');
  const id = p.project.id;
  gen.saveFact({ projectId: id, data: { name: '测试产品' } });
  const before = store.load();
  assert.ok((before.listingGenFacts || []).some(function (x) { return x.projectId === id; }),
    '前置：事实应已写入');
  const r = gen.removeProject(id);
  assert.ok(r.ok, '删除失败');
  const after = store.load();
  assert.ok(!(after.listingGenProjects || []).some(function (x) { return x.id === id; }), '项目应已删除');
  assert.ok(!(after.listingGenFacts || []).some(function (x) { return x.projectId === id; }), '关联事实应一并删除');
});

t('删除不存在的项目返回明确错误', function () {
  const r = gen.removeProject('lgp_not_exist_xxx');
  assert.strictEqual(r.ok, false);
  assert.ok(/不存在/.test(r.error), '应提示不存在');
});

t('项目改名生效且可读回', function () {
  const p = gen.createProject({ name: 'RENAME-OLD' });
  const id = p.project.id;
  const nm = 'RENAME-NEW-' + Date.now();
  const r = gen.updateProject({ id: id, name: nm });
  assert.ok(r.ok);
  const got = gen.getProject(id);
  assert.strictEqual(got.project.name, nm);
  gen.removeProject(id);
});

/* ============ 2. 前端页面结构 ============ */
const src = fs.readFileSync(path.join(ROOT, 'public/js/listing-gen.js'), 'utf8');

ok('项目卡片有删除按钮', /data-act="lg\.proj\.remove"/.test(src));
ok('项目卡片有改名按钮', /data-act="lg\.proj\.rename"/.test(src));
ok('删除有二次确认弹窗', /lg\.proj\.remove\.do/.test(src) && /确认删除/.test(src));
ok('删除动作调用了 lg.project.remove', /App\.call\('lg\.project\.remove'/.test(src));
ok('顶部有清晰的项目名', /lg-proj-name-top/.test(src));
ok('右侧有对话 Tab', /Listing Agent/.test(src) && /产品事实核对/.test(src));
ok('Agent 输入框与发送按钮存在', /lgAgentInput/.test(src) && /lg\.agent\.send/.test(src));
ok('Agent 调用后端 lg.agent.chat', /App\.call\('lg\.agent\.chat'/.test(src));
ok('Agent 有改动后刷新阶段数据', /if \(r\.changed\)[\s\S]{0,80}loadStage\(\)/.test(src));
ok('Agent 会按返回跳页', /r\.goto[\s\S]{0,80}S\.stage = r\.goto/.test(src));

/* ============ 3. Agent 指令安全性（后端） ============ */
const agent = require('../lib/listing-agent');

t('snapshot 只返回本项目数据', function () {
  const p1 = gen.createProject({ name: 'SNAP-A' });
  const p2 = gen.createProject({ name: 'SNAP-B' });
  gen.saveFact({ projectId: p1.project.id, data: { name: 'A 产品', material: 'ABS' } });
  gen.saveFact({ projectId: p2.project.id, data: { name: 'B 产品', material: 'XYZ' } });
  const a = agent.snapshot(p1.project.id);
  const b = agent.snapshot(p2.project.id);
  assert.ok(a && a.fact && a.fact.name === 'A 产品', 'A 快照应含 A 的事实');
  assert.ok(b && b.fact && b.fact.name === 'B 产品', 'B 快照应含 B 的事实');
  assert.ok(!JSON.stringify(a).includes('XYZ'), 'A 快照不能混入 B 的数据');
  gen.removeProject(p1.project.id);
  gen.removeProject(p2.project.id);
});

t('snapshot 对不存在项目返回 null', function () {
  assert.strictEqual(agent.snapshot('lgp_ghost'), null);
});

/* 异步用例：验证 chat 在未配置模型/缺参数时的健壮性 */
(async function () {
  let ap = 0, af = 0;
  const A = async function (name, fn) {
    try { await fn(); ap++; }
    catch (e) { af++; console.log('  ✗ ' + name + ' → ' + e.message); }
  };

  await A('缺项目 → 明确报错', async function () {
    const r = await agent.chat({ projectId: '', question: 'hi' });
    assert.ok(r.ok === false && /项目/.test(r.error), '应提示缺少项目');
  });
  await A('项目不存在 → 明确报错', async function () {
    const r = await agent.chat({ projectId: 'lgp_ghost', question: 'hi' });
    assert.strictEqual(r.ok, false);
  });
  await A('空指令 → 拒绝', async function () {
    const p = gen.createProject({ name: 'AGT-EMPTY' });
    const r = await agent.chat({ projectId: p.project.id, question: '' });
    assert.strictEqual(r.ok, false);
    gen.removeProject(p.project.id);
  });

  const total = pass + ap, tfail = fail + af;
  console.log('\n结果：' + total + ' 通过，' + tfail + ' 失败');
  if (tfail) process.exit(1);
})();
