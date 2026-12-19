/* 账号数据空间隔离验收
 *
 * 背景：演示账号与真实账号曾经共用一个 db.json —— 演示数据重置会把真实账号的业务数据一起清掉。
 * 现在演示账号独占 demo 空间（demo-db.json），真实账号在 main 空间（db.json）。
 * 这里把「演示重置绝不碰主空间」「演示/真实请求各看各的数据」「主空间每日备份」「旧共享库污染的一次性迁移」钉死。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.LI_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'acct-iso-'));
try { fs.rmSync(process.env.LI_DATA_DIR, { recursive: true, force: true }); } catch (e) { /* 首次 */ }
process.env.LI_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'acct-iso-'));

const assert = require('assert');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}

(async function () {
  const store = require(path.join(ROOT, 'lib/store.js'));
  const auth = require(path.join(ROOT, 'lib/auth.js'));
  const d = require(path.join(ROOT, 'server.js')).dispatch;

  /* 初始化一个真实管理员 */
  const initAdmin = auth.init({ username: 'admin1', pwd: 'pass12345', name: '管理员' });

  console.log('\n[数据隔离] 演示空间 vs 主空间');
  await t('演示账号初始化只写 demo 空间，不碰主空间的真实业务数据', async function () {
    const m = store.loadScope('main');
    m.products = [{ id: 'p_real', asin: 'B0REAL0001', name: '真实账号的产品', site: 'US', sku: 'REAL-1', owner: '管理员', price: 19.9 }];
    m.competitorProducts = [{ id: 'cp_real', title: '真实竞品数据' }];
    store.saveScope('main', m);

    const ini = await d('auth.demo.init', { force: true });
    assert(ini.ok && ini.seeded && ini.seeded.projects >= 5, '演示数据应初始化成功');

    const m2 = store.loadScope('main');
    assert.strictEqual(m2.products.length, 1, '主空间产品数不应被演示重置改变');
    assert.strictEqual(m2.products[0].asin, 'B0REAL0001', '主空间真实产品应原样保留');
    assert.strictEqual(m2.competitorProducts.length, 1, '主空间竞品数据应保留');
    assert(fs.existsSync(store.DEMO_DB_FILE), '演示数据应写入独立的 demo-db.json');
  });

  await t('多次强制重灌演示数据，主空间仍然完好', async function () {
    await d('auth.demo.init', { force: true });
    await d('auth.demo.init', { force: true });
    const m = store.loadScope('main');
    assert.strictEqual(m.products.length, 1, '反复重灌后主空间产品仍应为 1');
    assert.strictEqual(m.products[0].asin, 'B0REAL0001');
  });

  await t('演示账号请求只看得到演示空间的数据', async function () {
    const en = await d('auth.demo.enter', {});
    assert(en.ok && en.token, '演示账号应可一键进入');
    const st = await d('state', { token: en.token });
    const asins = (st.state.products || []).map(function (x) { return x.asin; });
    assert(asins.indexOf('B0OKKER001') >= 0, '演示空间应有 OKKER 演示产品');
    assert(asins.indexOf('B0REAL0001') < 0, '演示空间不应看到真实账号的产品');
    const h = await d('home.dashboard', { range: '7d', token: en.token });
    assert(h.ok && h.asins.rows.length === 10, '演示工作台应看到 10 个演示 ASIN');
  });

  await t('真实账号请求只看得到主空间的数据', async function () {
    const lg = auth.login({ account: 'admin1', pwd: 'pass12345' });
    assert(lg.ok && lg.token, '管理员应能登录：' + (lg.error || ''));
    const st = await d('state', { token: lg.token });
    const asins = (st.state.products || []).map(function (x) { return x.asin; });
    assert(asins.length === 1 && asins[0] === 'B0REAL0001', '真实账号只应看到主空间产品');
    assert(asins.indexOf('B0OKKER001') < 0, '真实账号不应看到演示数据');
  });

  console.log('\n[数据隔离] 备份与迁移');
  await t('主空间保存时自动留每日备份', function () {
    const dir = path.join(store.DATA_DIR, 'backups');
    assert(fs.existsSync(dir), '应存在 backups 目录');
    const files = fs.readdirSync(dir).filter(function (n) { return /^db-\d{8}\.json$/.test(n); });
    assert(files.length >= 1, '应有当日备份文件');
  });

  await t('旧版共享库污染：主空间残留整套 OKKER 演示数据时，迁移只清演示集合、保留真实集合并标记已完成', async function () {
    const m = store.loadScope('main');
    m.launchProjects2 = [{ id: 'l1', name: 'OKKER 演示项目 A' }, { id: 'l2', name: 'OKKER 演示项目 B' }];
    m.products = [{ id: 'p1', asin: 'B0OKKER001', name: 'OKKER 65W' }];
    m.competitorProducts = [{ id: 'cp_real', title: '真实竞品数据' }];
    delete m.meta.demoWorkspaceVersion;
    delete m.meta.demoLegacyPurgedAt;
    store.saveScope('main', m);

    const ini = await d('auth.demo.init', { force: true });
    assert(ini.ok, 'init 应成功');
    const m2 = store.loadScope('main');
    assert.strictEqual((m2.launchProjects2 || []).length, 0, '主空间旧演示项目应被清掉');
    assert.strictEqual((m2.products || []).length, 0, '主空间旧演示产品应被清掉');
    assert.strictEqual((m2.competitorProducts || []).length, 1, '非演示集合（真实竞品数据）应保留');
    assert.strictEqual(m2.meta.demoWorkspaceVersion, 1, '应标记已迁移');
    assert(!!m2.meta.demoLegacyPurgedAt, '应记录清理时间');
    assert.strictEqual(store.loadScope('demo').products.length, 10, '演示空间应仍是 10 个产品');
  });

  console.log('\n[账号隔离] 真实账号之间各自独立');
  await t('第二个真实账号注册后是空白空间，看不到 admin1 的产品', async function () {
    const reg = auth.register({ username: 'ops2', pwd: 'pass12345', name: '运营二号' });
    assert(reg.ok && reg.token, '注册应成功：' + (reg.error || ''));
    const st = await d('state', { token: reg.token });
    const asins = (st.state.products || []).map(function (x) { return x.asin; });
    assert(asins.indexOf('B0REAL0001') < 0, '新账号不应看到 admin1 的数据');
    assert.strictEqual(asins.length, 0, '新账号业务空间应为空');
  });

  await t('两个真实账号各写各的数据，互相看不到（物理文件也是分开的）', async function () {
    const g = store.loadGlobal();
    const u1 = g.users.find(function (x) { return x.username === 'admin1'; });
    const u2 = g.users.find(function (x) { return x.username === 'ops2'; });
    assert(u1 && u2, '应能查到两个真实账号');
    /* ops2 在自己的空间写一条数据 */
    store.runScope('acct_' + u2.id, function () {
      const s2 = store.load();
      s2.products = [{ id: 'p_ops2', asin: 'B0OPS20002', name: '运营二号的私有产品', site: 'US' }];
      store.save(s2);
    });
    const f1 = store.scopeFile('acct_' + u1.id);
    const f2 = store.scopeFile('acct_' + u2.id);
    assert(fs.existsSync(f1) && fs.existsSync(f2), '两个账号应各有独立的业务数据文件');
    assert(f1 !== f2, '两个账号的数据文件路径必须不同');
    assert.strictEqual(path.dirname(f1), path.join(store.DATA_DIR, 'scopes'), '账号库应放在 scopes 子目录');

    const lg1 = auth.login({ account: 'admin1', pwd: 'pass12345' });
    const lg2 = auth.login({ account: 'ops2', pwd: 'pass12345' });
    const st1 = await d('state', { token: lg1.token });
    const st2 = await d('state', { token: lg2.token });
    const a1 = (st1.state.products || []).map(function (x) { return x.asin; });
    const a2 = (st2.state.products || []).map(function (x) { return x.asin; });
    assert(a1.indexOf('B0OPS20002') < 0 && a1.indexOf('B0REAL0001') >= 0, 'admin1 只应看到自己的数据');
    assert(a2.indexOf('B0REAL0001') < 0 && a2.indexOf('B0OPS20002') >= 0, 'ops2 只应看到自己的数据');
  });

  await t('state 下发不含账号/会话/平台财务等全局数据', async function () {
    const lg = auth.login({ account: 'admin1', pwd: 'pass12345' });
    const st = await d('state', { token: lg.token });
    assert(!st.state.users, 'state 不应包含 users');
    assert(!st.state.authSessions, 'state 不应包含 authSessions');
    assert(!st.state.platformCustomers, 'state 不应包含 platformCustomers');
    assert(!st.state.platformRevenue, 'state 不应包含 platformRevenue');
  });

  console.log('\n[账号隔离] 平台管理中心点开其他账号');
  await t('点开一个客户账号，看到的是该客户自己的数据，不是当前登录人的数据', async function () {
    const cr = auth.initCreator({ username: 'creator1', pwd: 'pass12345', name: '创作者', setupCode: auth.creatorSetupCode() });
    assert(cr.ok && cr.token, '创作者应创建成功：' + (cr.error || ''));
    /* 给 admin1 的空间放一条只属于 admin1 的任务记录 */
    const g0 = store.loadGlobal();
    const u1 = g0.users.find(function (x) { return x.username === 'admin1'; });
    store.runScope('acct_' + u1.id, function () {
      const sx = store.load();
      sx.agentChatTasks = (sx.agentChatTasks || []).concat([{ id: 't_admin1', agentKey: 'k1', question: 'ADMIN1-ONLY-TASK', status: 'completed', startedAt: new Date().toISOString() }]);
      store.save(sx);
    });
    const cu = await d('platform.customer.create', { token: cr.token, name: '客户甲', type: 'personal', planId: 'personal' });
    assert(cu.ok && cu.customer && cu.customer.id, '客户应创建成功：' + (cu.error || ''));
    const det = await d('platform.customer.get', { token: cr.token, id: cu.customer.id });
    assert(det.ok, '客户详情应可读取');
    const tasks = (det.tabs.tasks || []).map(function (x) { return x.question || x.name; });
    assert(tasks.indexOf('ADMIN1-ONLY-TASK') < 0, '点开客户甲不应看到当前登录人/其他账号的任务内容');
    assert.strictEqual((det.tabs.files || {}).total, 0, '未绑定成员的客户不应显示任何人的资料');
  });

  await t('客户绑定成员账号后，只显示该成员自己空间的数据', async function () {
    const cr = auth.login({ account: 'creator1', pwd: 'pass12345' });
    assert(cr.ok && cr.token, '创作者应能登录');
    const cu = await d('platform.customer.create', { token: cr.token, name: '客户乙', type: 'team', planId: 'team' });
    assert(cu.ok, '客户乙应创建成功');
    const g = store.loadGlobal();
    const u2 = g.users.find(function (x) { return x.username === 'ops2'; });
    u2.workspaceId = cu.customer.id;
    store.saveGlobal(g);
    store.runScope('acct_' + u2.id, function () {
      const sx = store.load();
      sx.agentChatTasks = [{ id: 't_ops2', agentKey: 'k2', question: 'OPS2-OWN-TASK', status: 'completed', startedAt: new Date().toISOString() }];
      store.save(sx);
    });
    const det = await d('platform.customer.get', { token: cr.token, id: cu.customer.id });
    assert(det.ok, '客户详情应可读取');
    const tasks = (det.tabs.tasks || []).map(function (x) { return x.question || x.name; });
    assert(tasks.indexOf('OPS2-OWN-TASK') >= 0, '应显示绑定成员 ops2 自己的任务');
    assert(tasks.indexOf('ADMIN1-ONLY-TASK') < 0, '不应混入其他账号的任务');
    assert.strictEqual((det.tabs.members || []).length, 1, '应显示绑定成员 1 人');
  });

  console.log('\n[账号隔离] 旧共享库历史数据迁移');
  await t('旧 main 里的历史业务数据归到最早创建的运营/管理员账号，其余账号不受影响', async function () {
    const g = store.loadGlobal();
    /* 构造一个旧版状态：移除版本标记，放两个新账号，并在 main 写一份历史业务数据 */
    g.meta.accountScopesVersion = 1;
    const early = { id: 'usr_early001', name: '老账号', role: 'ops', username: 'old1', status: 'active', createdAt: '2026-01-01T00:00:00.000Z' };
    const late = { id: 'usr_late002', name: '新账号', role: 'ops', username: 'new2', status: 'active', createdAt: '2026-06-01T00:00:00.000Z' };
    g.users.push(early, late);
    g.meta = g.meta || {};
    g.meta.accountScopesVersion = 1;
    store.saveGlobal(g);
    const m = store.loadScope('main');
    m.products = [{ id: 'legacy1', asin: 'B0LEGACY01', name: '历史真实产品' }];
    store.saveScope('main', m);
    /* 触发一次 dispatch 做迁移 */
    await d('auth.bootstrap', {});
    const g2 = store.loadGlobal();
    assert.strictEqual(g2.meta.accountScopesVersion, 2, '迁移后应标记版本 2');
    const earlyScope = store.loadScope('acct_usr_early001');
    assert.strictEqual((earlyScope.products || []).length, 1, '最早账号应拿到历史业务数据');
    assert.strictEqual(earlyScope.products[0].asin, 'B0LEGACY01');
    assert(!earlyScope.users, '账号业务空间不应复制全局 users');
    assert(!fs.existsSync(store.scopeFile('acct_usr_late002')) || store.loadScope('acct_usr_late002').products.length === 0,
      '后创建的账号不应拿到历史数据');
  });

  fs.rmSync(process.env.LI_DATA_DIR, { recursive: true, force: true });
  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exit(1);
})();
