/* 平台管理中心（创作者后台）验收
 *
 * 最关键的是安全：这是商业化数据，普通管理员和运营账号都不能访问。
 * 其次是诚实：没有客户/收入时显示 0，不编造。
 */
'use strict';
process.env.LI_DATA_DIR = require('path').join(require('os').tmpdir(), '_pc_test_' + Date.now());
try { require('fs').rmSync(process.env.LI_DATA_DIR, { recursive: true, force: true }); } catch (e) { /* 首次 */ }

const assert = require('assert');
const path = require('path');
const fs = require('fs');
const http = require('http');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}

const guard = require(path.join(ROOT, 'lib/auth-guard.js'));
const auth = require(path.join(ROOT, 'lib/auth.js'));
const pa = require(path.join(ROOT, 'lib/platform-admin.js'));
const pc = require(path.join(ROOT, 'lib/platform-console.js'));

(async function () {
  console.log('\n[安全] 平台数据只对创作者开放');
  await t('platform.* 被识别为创作者专属', function () {
    ['platform.overview', 'platform.customers', 'platform.codes', 'platform.monitor']
      .forEach(function (a) { assert.strictEqual(guard.needsCreator(a), true, a + ' 应仅创作者可访问'); });
    ['state', 'product.list', 'agent.chat'].forEach(function (a) {
      assert.strictEqual(guard.needsCreator(a), false, a + ' 不应算创作者专属');
    });
  });

  await t('未登录访问平台数据 → 401', function () {
    const r = guard.guard('platform.overview', {}, {}, auth);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, 401);
  });

  /* 端到端验证三种身份 */
  const srv = require(path.join(ROOT, 'server.js'));
  const app = srv.createServer();
  const port = 18811;
  await new Promise(function (r) { app.listen(port, '127.0.0.1', r); });

  function rpc(action, payload) {
    return new Promise(function (resolve, reject) {
      const body = JSON.stringify({ action: action, payload: payload || {} });
      const req = http.request({ host: '127.0.0.1', port: port, path: '/api/rpc', method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } },
      function (res) {
        let d = '';
        res.on('data', function (c) { d += c; });
        res.on('end', function () { try { resolve({ code: res.statusCode, body: JSON.parse(d) }); } catch (e) { resolve({ code: res.statusCode, body: d }); } });
      });
      req.on('error', reject);
      req.write(body); req.end();
    });
  }

  let creatorTok = '', adminTok = '';
  try {
    await t('先建一个普通管理员（用于对照越权）', async function () {
      const r = await rpc('auth.init', { name: '普通管理员', email: 'admin@pc.test', phone: '13800002222', pwd: 'Admin#2026' });
      assert.strictEqual(r.body.ok, true, JSON.stringify(r.body));
      adminTok = r.body.token;
      assert(adminTok, '应拿到管理员会话');
    });

    await t('没有初始化邀请码时匿名创建创作者被拒绝（防抢占）', async function () {
      const st = await rpc('auth.creator.status');
      assert.strictEqual(st.body.exists, false, '初始应无创作者');
      const r = await rpc('auth.creator.init', { name: '抢注者', email: 'evil@pc.test', pwd: 'Creator#2026' });
      assert.strictEqual(r.body.ok, false, '无邀请码不能创建创作者');
      assert.strictEqual(r.body.code, 'SETUP_CODE_REQUIRED');
    });

    await t('创作者入口可创建账号，并落到 admin-roi', async function () {
      const st = await rpc('auth.creator.status');
      assert.strictEqual(st.body.exists, false, '初始应无创作者');
      const r = await rpc('auth.creator.init', { name: '平台创作者', email: 'creator@pc.test', pwd: 'Creator#2026',
        setupCode: auth.creatorSetupCode() });
      assert.strictEqual(r.body.ok, true, JSON.stringify(r.body));
      assert.strictEqual(r.body.home, '#admin-roi');
      creatorTok = r.body.token;
    });

    await t('再次创建创作者被拒绝（只允许一个）', async function () {
      const r = await rpc('auth.creator.init', { name: '第二个', email: 'x@pc.test', pwd: 'Creator#2026' });
      assert.strictEqual(r.body.ok, false);
      assert(/已存在/.test(r.body.error));
    });

    await t('普通管理员进不了平台后台（403）', async function () {
      const pr = await rpc('platform.overview', { token: adminTok });
      assert.strictEqual(pr.code, 403, '管理员访问平台数据应 403，实际 ' + pr.code);
      assert(/仅创作者/.test(pr.body.error));
    });

    await t('管理员仍可正常访问业务数据（不被误伤）', async function () {
      const r = await rpc('state', { token: adminTok });
      assert.strictEqual(r.code, 200);
      assert.strictEqual(r.body.ok, true);
    });

    await t('创作者可正常访问平台数据', async function () {
      const r = await rpc('platform.overview', { token: creatorTok });
      assert.strictEqual(r.code, 200);
      assert.strictEqual(r.body.ok, true);
      assert(r.body.kpi, '应返回 kpi');
    });

    await t('创作者也能用管理员级接口（更高权限）', async function () {
      const r = await rpc('platform.settings', { token: creatorTok });
      assert.strictEqual(r.body.ok, true);
    });
  } finally {
    await new Promise(function (r) { app.close(r); });
  }

  console.log('\n[数据] 客户、会员、收入真实落库');
  await t('新建客户生成唯一编号', function () {
    const a = pa.createCustomer({ name: '星海跨境科技', type: 'team', planId: 'team' });
    assert.strictEqual(a.ok, true, a.error);
    assert(/^YF-\d{5}$/.test(a.customer.code), '编号格式应为 YF-00001，实际 ' + a.customer.code);
    const b = pa.createCustomer({ name: '蓝鲸出海', type: 'personal', planId: 'personal' });
    assert.notStrictEqual(a.customer.code, b.customer.code, '编号不能重复');
  });

  await t('同名客户被拒绝', function () {
    const r = pa.createCustomer({ name: '星海跨境科技' });
    assert.strictEqual(r.ok, false);
    assert(/已存在/.test(r.error));
  });

  await t('兑换码可生成、核销、作废', function () {
    const g = pa.createCodes({ planId: 'team', count: 3 });
    assert.strictEqual(g.ok, true);
    assert.strictEqual(g.codes.length, 3);
    const code = g.codes[0].code;
    assert(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code), '码格式不对：' + code);

    const c = pa.customers()[0];
    const before = c.expireAt;
    const rd = pa.redeemCode({ code: code, customerId: c.id });
    assert.strictEqual(rd.ok, true, rd.error);
    assert(c.expireAt >= before, '核销后到期日应往后');

    /* 已核销的不能再用 */
    const again = pa.redeemCode({ code: code, customerId: c.id });
    assert.strictEqual(again.ok, false);

    /* 未核销的可作废，作废后不可用 */
    const v = pa.voidCode({ id: g.codes[1].id });
    assert.strictEqual(v.ok, true);
    const useVoid = pa.redeemCode({ code: g.codes[1].code, customerId: c.id });
    assert.strictEqual(useVoid.ok, false);
    assert(/作废/.test(useVoid.error));
  });

  await t('续费记一笔收入，金额可查', function () {
    const c = pa.customers()[0];
    const before = pa.revenueSummary();
    const r = pa.renewCustomer({ id: c.id, days: 30, amount: 399 });
    assert.strictEqual(r.ok, true);
    const after = pa.revenueSummary();
    assert(after.total > before.total, '累计收入应增加');
    assert(after.count > before.count, '收入记录数应增加');
  });

  await t('收入汇总区分本月与累计', function () {
    const s = pa.revenueSummary();
    assert(typeof s.total === 'number');
    assert(typeof s.month === 'number');
    assert(s.month <= s.total, '本月不应超过累计');
  });

  console.log('\n[诚实] 空数据不编造');
  await t('没有任务时监控页明确告知，不伪造日志', function () {
    const m = pc.monitor({});
    assert.strictEqual(m.ok, true);
    if (!m.total) {
      assert(/暂无执行记录/.test(m.note), '无记录时应明确说明');
      assert.strictEqual(arr0(m.tasks), 0, '不能返回假任务');
    }
  });
  function arr0(x) { return Array.isArray(x) ? x.length : 0; }

  await t('总览的收入来自真实记录，不是固定数字', function () {
    const o = pc.overview();
    const sum = pa.revenueSummary();
    assert.strictEqual(o.kpi.revenueTotal, sum.total, '总览收入应与收入表一致');
    assert.strictEqual(o.kpi.customers, pa.customers().length, '客户数应一致');
  });

  await t('客户详情含 6 类数据', function () {
    const c = pa.customers()[0];
    const d = pc.customerDetail(c.id);
    assert.strictEqual(d.ok, true);
    ['members', 'tasks', 'files', 'revenue', 'audit'].forEach(function (k) {
      assert(d.tabs[k] !== undefined, '缺 ' + k);
    });
    assert(d.tabs.plan, '应返回套餐信息');
    assert(d.customer.daysLeft !== undefined, '应算剩余天数');
  });

  await t('不存在的客户返回明确错误', function () {
    assert.strictEqual(pc.customerDetail('cus_nope').ok, false);
  });

  console.log('\n[界面] 12 个模块都渲染得出来');
  await t('每个模块无报错、有内容', async function () {
    function mkEl() {
      return { innerHTML: '', value: '', dataset: {}, style: {},
        classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {},
        insertAdjacentHTML() {}, querySelectorAll() { return []; }, querySelector() { return null; },
        click() {}, offsetParent: {} };
    }
    const els = {};
    ['view-root', 'modal-root', 'toast-root', 'view-title', 'btn-notify'].forEach(function (k) { els[k] = mkEl(); });
    const document = { readyState: 'complete', getElementById: function (a) { return els[a] || null; },
      querySelectorAll() { return []; }, querySelector() { return null; },
      addEventListener() {}, createElement: mkEl, body: { appendChild() {} } };
    const sb = { window: null, document: document, console: console,
      fetch: async function () { return { json: async function () { return {}; } }; },
      setTimeout: setTimeout, clearTimeout: clearTimeout, setInterval: setInterval, clearInterval: clearInterval,
      URL: URL, Blob: function () {}, navigator: {}, TextEncoder: TextEncoder, Date: Date, Math: Math,
      JSON: JSON, Object: Object, Array: Array, String: String, Number: Number, Promise: Promise,
      confirm: function () { return true; }, atob: function (x) { return x; },
      localStorage: { getItem() { return null; }, setItem() {} },
      location: { hash: '' }, addEventListener() {}, removeEventListener() {} };
    sb.window = sb; sb.globalThis = sb;
    vm.createContext(sb);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/js/core.js'), 'utf8'), sb, { filename: 'core.js' });
    sb.window.App.view = 'admin-roi';
    const DATA = {
      'platform.overview': function () { return pc.overview(); },
      'platform.customers': function () { return pc.customerList({}); },
      'platform.codes': function () { return { ok: true, codes: pa.CODES(), plans: pa.PLANS }; },
      'platform.plans': function () { return { ok: true, plans: pa.PLANS }; },
      'platform.monitor': function () { return pc.monitor({}); },
      'platform.datacenter': function () { return pc.dataCenter({}); },
      'platform.apps': function () { return pc.apps(); },
      'platform.audit': function () { return pc.audit(); },
      'platform.settings': function () { return pc.settings(); },
      'admin.roi': function () { return require(path.join(ROOT, 'lib/ops-admin')).roi({}); },
      'platform.customer.get': function (p) { return pc.customerDetail(p.id); }
    };
    sb.window.App.call = async function (a, p) { return DATA[a] ? DATA[a](p) : { ok: true }; };
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/js/platform-console.js'), 'utf8'), sb, { filename: 'platform-console.js' });
    const P = sb.window.PlatformConsole;
    P.bind();
    const A = sb.window.Views.actions.pc;

    for (const v of ['overview', 'customers', 'teams', 'codes', 'plans', 'monitor',
      'datacenter', 'preview', 'apps', 'cost', 'audit', 'settings']) {
      P.S.loading = false; P.S.data = null; P.S.openCustomer = null;
      await A['pc.go']({ v: v });
      const html = sb.window.Views['admin-roi']();
      assert(!/无法加载|加载失败/.test(html), v + ' 出现加载失败');
      assert(html.length > 1500, v + ' 渲染内容过少（' + html.length + '）');
    }

    /* 客户详情 6 个页签 */
    const cust = pa.customers()[0];
    if (cust) {
      P.S.nav = 'customers';
      await A['pc.custOpen']({ id: cust.id });
      for (const tab of ['profile', 'members', 'files', 'tasks', 'revenue', 'audit']) {
        P.S.custTab = tab;
        const h = sb.window.Views['admin-roi']();
        assert(h.indexOf(cust.name) >= 0, '页签 ' + tab + ' 应仍显示客户名');
        assert(h.indexOf('客户概况') >= 0, '页签栏应存在');
      }
    }
  });

  console.log('\n[入口] 页面与脚本已挂载');
  await t('创作者登录页存在且只走创作者接口', function () {
    const src = fs.readFileSync(path.join(ROOT, 'public/creator.html'), 'utf8');
    assert(/auth\.creator\.status/.test(src), '应检查创作者是否存在');
    assert(/auth\.creator\.init/.test(src), '应能创建创作者');
    assert(/onlyCreator: true/.test(src), '登录必须带创作者限制');
  });
  await t('脚本与别名已注册', function () {
    const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
    assert(/platform-console\.js/.test(html), '未引入平台后台脚本');
    const app = fs.readFileSync(path.join(ROOT, 'public/js/app.js'), 'utf8');
    assert(/pc: 'pc'/.test(app), 'pc 别名未注册，按钮会点不动');
    assert(/creator/.test(app), 'app.js 应识别 creator 身份');
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exit(1);
})().catch(function (e) {
  console.error('  ✗ 测试异常：' + e.message);
  process.exit(1);
});
