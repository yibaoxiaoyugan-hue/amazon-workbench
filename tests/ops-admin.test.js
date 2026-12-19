/* 账号与 AI 运营管理工作台：登录分流、权限校验、聚合接口不编造数据 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'opsadm-'));
process.env.LI_DATA_DIR = TMP;

const store = require('../lib/store');
const dispatch = require('../server').dispatch;

let pass = 0, fail = 0;
function test(name, fn) {
  try { const r = fn(); if (r && r.then) throw new Error('请用 testAsync'); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.error('  ✗ ' + name + ' :: ' + e.message); fail++; }
}
const asyncTests = [];
function testAsync(name, fn) { asyncTests.push({ name: name, fn: fn }); }
async function runAsync() {
  for (const t of asyncTests) {
    try { await t.fn(); console.log('  ✓ ' + t.name); pass++; }
    catch (e) { console.error('  ✗ ' + t.name + ' :: ' + e.message); fail++; }
  }
}
const assertAsync = assert;

(async function () {
  console.log('\n[账号与登录]');

  let boot = await dispatch('auth.bootstrap', {});
  test('空库时进入初始化状态，而不是伪造默认账号', function () {
    assert.strictEqual(boot.ok, true);
    assert.strictEqual(boot.needInit, true);
    assert.strictEqual(store.load().users.length, 0);
  });

  testAsync('首个管理账号创建后直接进入管理工作台', async function () {
    const r = await dispatch('auth.init', { name: '羊帆出海', email: 'Admin@Zihang.ai', phone: '13800000002', pwd: 'Admin#2026' });
    assertAsync.strictEqual(r.ok, true, r.error);
    assertAsync.strictEqual(r.user.role, 'admin');
    assertAsync.strictEqual(r.home, '#admin-apps');
    assertAsync.ok(r.token && r.token.length >= 32);
    global.TK = r.token;
  });

  testAsync('初始化只能做一次', async function () {
    const r = await dispatch('auth.init', { name: '别人', email: 'x@y.com', pwd: 'Another#2026' });
    assertAsync.strictEqual(r.ok, false);
    assertAsync.ok(/已初始化/.test(r.error));
  });

  testAsync('口令只存盐与哈希，不落明文', async function () {
    const u = store.load().users[0];
    assert.ok(u.salt && u.hash && u.hash.length === 64);
    assert.strictEqual(u.password, undefined);
    assert.strictEqual(JSON.stringify(u).indexOf('Admin#2026'), -1);
  });

  testAsync('邮箱登录大小写不敏感', async function () {
    const r = await dispatch('auth.login', { account: 'admin@ZIHANG.ai', pwd: 'Admin#2026' });
    assertAsync.strictEqual(r.ok, true, r.error);
    assertAsync.strictEqual(r.home, '#admin-apps');
  });

  testAsync('手机号支持 +86 与空格写法', async function () {
    const r = await dispatch('auth.login', { account: '+86 138 0000 0002', pwd: 'Admin#2026' });
    assertAsync.strictEqual(r.ok, true, r.error);
    assertAsync.strictEqual(r.user.role, 'admin');
  });

  testAsync('口令错误会被拒绝并给出剩余次数', async function () {
    const r = await dispatch('auth.login', { account: 'admin@zihang.ai', pwd: 'wrong-pass' });
    assertAsync.strictEqual(r.ok, false);
    assertAsync.ok(/不正确/.test(r.error));
  });

  testAsync('会话过期或退出后 token 失效', async function () {
    const a = await dispatch('auth.login', { account: 'admin@zihang.ai', pwd: 'Admin#2026' });
    const me = await dispatch('auth.me', { token: a.token });
    assertAsync.strictEqual(me.ok, true);
    await dispatch('auth.logout', { token: a.token });
    const gone = await dispatch('auth.me', { token: a.token });
    assertAsync.strictEqual(gone.ok, false);
  });

  testAsync('创建运营账号后可用手机号登录并进入运营工作台', async function () {
    const r = await dispatch('admin.user.save', {
      token: global.TK,
      user: { name: '陈默', role: 'ops', title: '运营 · 日本站', email: 'ops@zihang.ai', phone: '13800000001',
        pwd: 'Ops#202601', perms: { agents: ['monitor'], skills: [], data: ['products', 'knowledge'] } }
    });
    assertAsync.strictEqual(r.ok, true, r.error);
    const lg = await dispatch('auth.login', { account: '13800000001', pwd: 'Ops#202601' });
    assertAsync.strictEqual(lg.ok, true, lg.error);
    assertAsync.strictEqual(lg.user.role, 'ops');
    assertAsync.strictEqual(lg.home, '#home');
    global.OPS_TK = lg.token;
  });

  testAsync('运营账号不能调用管理工作台的接口', async function () {
    const r = await dispatch('admin.monitor', { token: global.OPS_TK });
    assertAsync.strictEqual(r.ok, false);
    assertAsync.ok(/AI 管理员/.test(r.error));
    const u = await dispatch('admin.user.list', { token: global.OPS_TK });
    assertAsync.strictEqual(u.ok, false);
  });

  testAsync('未登录不能读管理工作台数据', async function () {
    const r = await dispatch('admin.apps', {});
    assertAsync.strictEqual(r.ok, false);
  });

  testAsync('用户校验：邮箱格式、重复邮箱、口令长度', async function () {
    const bad1 = await dispatch('admin.user.save', { token: global.TK, user: { name: 'A', email: 'bad-mail', pwd: 'Pass#20261' } });
    assertAsync.ok(/邮箱格式/.test(bad1.error), bad1.error);
    const bad2 = await dispatch('admin.user.save', { token: global.TK, user: { name: 'B', email: 'ops@zihang.ai', pwd: 'Pass#20261' } });
    assertAsync.ok(/已被/.test(bad2.error), bad2.error);
    const bad3 = await dispatch('admin.user.save', { token: global.TK, user: { name: 'C', email: 'c@zihang.ai', pwd: '123' } });
    assertAsync.ok(/至少/.test(bad3.error), bad3.error);
    const bad4 = await dispatch('admin.user.save', { token: global.TK, user: { name: 'D', pwd: 'Pass#20261' } });
    assertAsync.ok(/至少填一个/.test(bad4.error), bad4.error);
  });

  testAsync('最后一个管理账号不能降级或删除', async function () {
    const admin = store.load().users.find(function (u) { return u.role === 'admin'; });
    const down = await dispatch('admin.user.save', {
      token: global.TK,
      user: { id: admin.id, name: admin.name, role: 'ops', email: admin.email, phone: admin.phone, perms: admin.perms }
    });
    assertAsync.strictEqual(down.ok, false);
    assertAsync.ok(/最后一个/.test(down.error), down.error);
    const del = await dispatch('admin.user.remove', { token: global.TK, id: admin.id });
    assertAsync.strictEqual(del.ok, false);
  });

  testAsync('停用账号后旧会话立即失效', async function () {
    const ops = store.load().users.find(function (u) { return u.role === 'ops'; });
    const r = await dispatch('admin.user.save', {
      token: global.TK,
      user: { id: ops.id, name: ops.name, role: ops.role, email: ops.email, phone: ops.phone, perms: ops.perms, status: 'disabled' }
    });
    assertAsync.strictEqual(r.ok, true, r.error);
    const me = await dispatch('auth.me', { token: global.OPS_TK });
    assertAsync.strictEqual(me.ok, false);
    const lg = await dispatch('auth.login', { account: 'ops@zihang.ai', pwd: 'Ops#202601' });
    assertAsync.strictEqual(lg.ok, false);
    assertAsync.ok(/停用/.test(lg.error));
    /* 恢复，供后面的聚合接口测试使用 */
    await dispatch('admin.user.save', {
      token: global.TK,
      user: { id: ops.id, name: ops.name, role: ops.role, email: ops.email, phone: ops.phone, perms: ops.perms, status: 'active' }
    });
  });

  console.log('\n[AI 运营管理工作台]');

  testAsync('Agent 运行监控：返回真实 Agent 与技能清单', async function () {
    const r = await dispatch('admin.monitor', { token: global.TK, range: '7' });
    assertAsync.strictEqual(r.ok, true, r.error);
    assertAsync.ok(r.agents.length >= 5, 'Agent 数量异常：' + r.agents.length);
    assertAsync.ok(r.skills.length > 10, '技能数量异常：' + r.skills.length);
    r.agents.forEach(function (a) {
      assertAsync.ok(a.name && a.stateText, '缺 Agent 状态：' + a.key);
      assertAsync.ok(['ok', 'warn', 'idle', 'err'].indexOf(a.level) >= 0);
    });
    assertAsync.ok(Array.isArray(r.alerts));
    assertAsync.ok(/不补跑|不会补跑|常驻/.test(r.note), '必须说明定时规则依赖常驻服务');
  });

  testAsync('没有自动化规则时不谎报「正在执行」', async function () {
    const r = await dispatch('admin.monitor', { token: global.TK, range: '7' });
    assertAsync.strictEqual(r.automations.length, 0);
    const hit = r.alerts.some(function (a) { return /没有启用中的定时规则/.test(a.text); });
    assertAsync.ok(hit, '缺少「没有定时规则」的如实提示');
  });

  testAsync('应用中心维护：统计与注册表一致', async function () {
    const reg = require('../lib/app-registry');
    const r = await dispatch('admin.apps', { token: global.TK });
    assertAsync.strictEqual(r.ok, true, r.error);
    const skills = reg.all().filter(function (a) { return a.type === 'skill'; });
    assertAsync.strictEqual(r.stats.skill, skills.length);
    assertAsync.strictEqual(r.stats.online + r.stats.draft + r.stats.planned, skills.length);
    assertAsync.ok(r.skills.every(function (s) { return s.id && s.name && s.status; }));
  });

  testAsync('数据中心维护：结构与空态可用', async function () {
    const r = await dispatch('admin.data', { token: global.TK });
    assertAsync.strictEqual(r.ok, true, r.error);
    assertAsync.ok(Array.isArray(r.docs) && Array.isArray(r.business) && Array.isArray(r.submissions));
    assertAsync.ok(r.business.length >= 5);
    assertAsync.strictEqual(r.stats.docs, r.docs.length);
  });

  testAsync('ROI：按真实 tokens 与填写单价算成本', async function () {
    const s = store.load();
    s.connectorUsageLogs = [{
      id: 'u1', at: new Date().toISOString(), ok: true, tokens: 1000000,
      usage: { prompt_tokens: 600000, completion_tokens: 400000 }, model: 'deepseek-chat', provider: 'deepseek', durationMs: 1200
    }, {
      id: 'u2', at: new Date().toISOString(), ok: false, tokens: 0, usage: {}, model: 'deepseek-chat', error: '余额不足', durationMs: 300
    }];
    store.save(s);
    const set = await dispatch('admin.roi.pricing.save', { token: global.TK, inputPerM: 2, outputPerM: 8, minutesPerTask: 15, hourlyRate: 80 });
    assertAsync.strictEqual(set.ok, true, set.error);
    const r = await dispatch('admin.roi', { token: global.TK, days: 30 });
    assertAsync.strictEqual(r.ok, true, r.error);
    assertAsync.strictEqual(r.stats.calls, 2);
    assertAsync.strictEqual(r.stats.fails, 1);
    assertAsync.strictEqual(r.stats.inTok, 600000);
    assertAsync.strictEqual(r.stats.outTok, 400000);
    assertAsync.strictEqual(r.stats.modelCost, 4.4, '成本应为 0.6*2 + 0.4*8 = 4.4，实际 ' + r.stats.modelCost);
    assertAsync.ok(r.agentUsage.length >= 1);
  });

  testAsync('费用口径只能由管理账号改', async function () {
    const ops = await dispatch('auth.login', { account: 'ops@zihang.ai', pwd: 'Ops#202601' });
    const r = await dispatch('admin.roi.pricing.save', { token: ops.token, inputPerM: 0 });
    assertAsync.strictEqual(r.ok, false);
    const cur = store.load().roiPricing;
    assertAsync.strictEqual(cur.inputPerM, 2, '运营账号不应改到口径');
  });

  testAsync('用户权限：列表带权限目录与统计', async function () {
    const r = await dispatch('admin.user.list', { token: global.TK });
    assertAsync.strictEqual(r.ok, true, r.error);
    assertAsync.ok(r.users.length >= 2);
    assertAsync.ok(r.catalog.agents.length >= 5);
    assertAsync.ok(r.catalog.skills.length > 10);
    assertAsync.ok(r.catalog.data.length >= 5);
    assertAsync.strictEqual(r.stats.admin, 1);
    assertAsync.ok(r.users.every(function (u) { return u.emailMasked && u.loginMethods.length > 0; }));
  });

  /* ---- 新：用户名登录 / 自助注册 / 姓名可选 ---- */
  console.log('\n[用户名登录与自助注册]');

  testAsync('管理员可用用户名登录（大小写不敏感）', async function () {
    await dispatch('admin.user.save', {
      token: global.TK,
      user: { role: 'ops', username: 'ChenMo01', pwd: 'User#202612', perms: {} }
    });
    const r = await dispatch('auth.login', { account: 'chenmo01', pwd: 'User#202612' });
    assertAsync.strictEqual(r.ok, true, r.error);
    assertAsync.strictEqual(r.user.role, 'ops');
    assertAsync.strictEqual(r.home, '#home');
    assertAsync.strictEqual(r.user.name, 'ChenMo01', '姓名留空应自动取用户名');
  });

  testAsync('用户名格式不合法会被拒绝', async function () {
    const r = await dispatch('admin.user.save', { token: global.TK, user: { username: '1abc', pwd: 'User#202613' } });
    assertAsync.ok(/用户名/.test(r.error), r.error);
  });

  /* 登录页按所选方式分字段提交（email / username / phone），后端必须都认 */
  testAsync('登录页分字段提交：用户名 / 邮箱 / 手机号三种都能登录', async function () {
    await dispatch('admin.user.save', { token: global.TK, user: { phone: '13800002222', pwd: 'Phone#2026', perms: {} } });
    await dispatch('admin.user.save', { token: global.TK, user: { email: 'byemail@zihang.ai', pwd: 'Email#2026', perms: {} } });
    const byName = await dispatch('auth.login', { username: 'chenmo01', pwd: 'User#202612' });
    assertAsync.strictEqual(byName.ok, true, 'username 字段登录失败：' + byName.error);
    const byEmail = await dispatch('auth.login', { email: 'byemail@zihang.ai', pwd: 'Email#2026' });
    assertAsync.strictEqual(byEmail.ok, true, 'email 字段登录失败：' + byEmail.error);
    const byPhone = await dispatch('auth.login', { phone: '13800002222', pwd: 'Phone#2026' });
    assertAsync.strictEqual(byPhone.ok, true, 'phone 字段登录失败：' + byPhone.error);
  });

  testAsync('自助注册只能注册运营，自己设口令，进入运营工作台', async function () {
    const r = await dispatch('auth.register', { username: 'self_reg', pwd: 'Self#2026', email: 'self@zihang.ai' });
    assertAsync.strictEqual(r.ok, true, r.error);
    assertAsync.strictEqual(r.user.role, 'ops');
    assertAsync.strictEqual(r.home, '#home');
    assertAsync.strictEqual(r.registered, true);
    const lg = await dispatch('auth.login', { account: 'self_reg', pwd: 'Self#2026' });
    assertAsync.strictEqual(lg.ok, true, lg.error);
  });

  testAsync('注册不能重名、不能抢管理员身份', async function () {
    const dup = await dispatch('auth.register', { username: 'self_reg', pwd: 'Other#2026' });
    assertAsync.strictEqual(dup.ok, false);
    assertAsync.ok(/已/.test(dup.error), dup.error);
    const admin = await dispatch('auth.register', { username: 'wanna_admin', pwd: 'Other#2026', role: 'admin' });
    assertAsync.strictEqual(admin.ok, true, '注册请求里的 role 应被忽略');
    assertAsync.strictEqual(admin.user.role, 'ops', '自助注册不能拿到管理员权限');
  });

  testAsync('批量建账号：一次多人，部分失败不影响成功项，运营账号无权调用', async function () {
    const r = await dispatch('admin.users.batch', {
      token: global.TK,
      users: [
        { username: 'batch_one', pwd: 'Batch#2026', name: '批量一号' },
        { username: 'batch_two', pwd: 'Batch#2026', name: '批量二号' },
        { username: 'batch_one', pwd: 'Batch#2026', name: '重复应失败' },
        { username: 'ab', pwd: 'Batch#2026', name: '格式错应失败' }
      ],
      template: { role: 'ops', perms: { agents: ['monitor'], skills: [], data: ['products'] } }
    });
    assertAsync.strictEqual(r.ok, true, r.error);
    assertAsync.strictEqual(r.total, 4);
    assertAsync.strictEqual(r.created, 2, '前两条应成功');
    assertAsync.strictEqual(r.failed, 2, '重复与格式错应失败');
    assertAsync.strictEqual(r.results[2].ok, false);
    assertAsync.ok(/已被/.test(r.results[2].error));
    assertAsync.strictEqual(r.results[3].ok, false);
    assertAsync.ok(/用户名/.test(r.results[3].error));
    const lg = await dispatch('auth.login', { account: 'batch_one', pwd: 'Batch#2026' });
    assertAsync.strictEqual(lg.ok, true, '成功创建的账号应能登录');
    assertAsync.deepStrictEqual(lg.user.perms.agents, ['monitor']);
    /* 运营账号调用批量接口应被拒 */
    const denied = await dispatch('admin.users.batch', { token: global.OPS_TK, users: [{ username: 'x', pwd: 'Xxx#2026' }] });
    assertAsync.strictEqual(denied.ok, false);
  });

  testAsync('注册入口在初始化完成前不可用', async function () {
    const s = store.load();
    const backup = s.users.slice();
    s.users = []; store.save(s);
    const r = await dispatch('auth.register', { username: 'early', pwd: 'Early#2026' });
    assertAsync.strictEqual(r.ok, false);
    assertAsync.ok(/初始化/.test(r.error), r.error);
    const s2 = store.load(); s2.users = backup; store.save(s2);
  });

  await runAsync();

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exit(1);
})();
