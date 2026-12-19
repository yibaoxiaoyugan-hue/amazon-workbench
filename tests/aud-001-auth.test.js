/* AUD-001 验收：未登录不可读业务数据（P0）
 *
 * 这组测试是「安全回归」：任何人改动鉴权逻辑都要重新过一遍。
 */
'use strict';
const assert = require('assert');
const path = require('path');
const http = require('http');

/* 必须在任何业务模块 require 之前设置：store 在模块加载时就确定数据目录。
   否则会读写真实业务库，既污染数据又让断言不稳定。 */
const TMP = '/tmp/_aud001_' + Date.now();
process.env.LI_DATA_DIR = TMP;
try { require('fs').rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 首次无目录 */ }

const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}

const guard = require(path.join(ROOT, 'lib/auth-guard.js'));
const authMod = require(path.join(ROOT, 'lib/auth.js'));

/* 用一个真实 HTTP 服务做端到端验证（不是 mock） */
function rpc(port, action, payload, headers) {
  return new Promise(function (resolve, reject) {
    const body = JSON.stringify({ action: action, payload: payload || {} });
    const req = http.request({ host: '127.0.0.1', port: port, path: '/api/rpc', method: 'POST',
      headers: Object.assign({ 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }, headers || {}) },
    function (res) {
      let d = '';
      res.on('data', function (c) { d += c; });
      res.on('end', function () {
        let j = null;
        try { j = JSON.parse(d); } catch (e) { j = { raw: d }; }
        resolve({ status: res.statusCode, body: j });
      });
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

(async function () {
  console.log('\n[AUD-001] 鉴权策略单元测试');
  await t('公开白名单仅含认证类 action，不含任何业务数据接口', function () {
    guard.PUBLIC_ACTIONS.forEach(function (a) {
      assert(/^auth\./.test(a), '白名单里出现了非认证接口：' + a);
    });
    /* 关键业务接口必须在白名单之外 */
    ['state', 'product.list', 'business.overview', 'selection.state', 'listing.projects',
      'agent.chat', 'keyword.state', 'ops.page'].forEach(function (a) {
      assert.strictEqual(guard.isPublic(a), false, a + ' 不应可匿名访问');
    });
  });

  await t('敏感 action 需要管理员', function () {
    ['auth.user.save', 'team.save', 'config.save', 'modelConfig.save', 'opsAdmin.reset'].forEach(function (a) {
      assert.strictEqual(guard.needsAdmin(a), true, a + ' 应要求管理员');
    });
    ['state', 'product.list', 'selection.state'].forEach(function (a) {
      assert.strictEqual(guard.needsAdmin(a), false, a + ' 不应要求管理员');
    });
  });

  await t('未带 token 一律拒绝', function () {
    const r = guard.guard('state', {}, {}, authMod);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, 401);
  });

  await t('伪造 token 被拒绝', function () {
    const r = guard.guard('state', { token: 'deadbeef' }, {}, authMod);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, 401);
  });

  await t('从 Authorization 头取 token 也支持', function () {
    const tk = guard.extractToken({}, { authorization: 'Bearer abc123' });
    assert.strictEqual(tk, 'abc123');
  });

  await t('对象归属：跨租户被拒', function () {
    const r = guard.canAccessResource({ id: 'u1', tenantId: 't1', role: 'ops' }, { tenantId: 't2' });
    assert.strictEqual(r.ok, false);
  });

  await t('对象归属：私有资源仅本人或管理员可读', function () {
    const obj = { ownerId: 'u2' };
    assert.strictEqual(guard.canAccessResource({ id: 'u1', role: 'ops' }, obj, { private: true }).ok, false);
    assert.strictEqual(guard.canAccessResource({ id: 'u2', role: 'ops' }, obj, { private: true }).ok, true);
    assert.strictEqual(guard.canAccessResource({ id: 'adm', role: 'admin' }, obj, { private: true }).ok, true);
  });

  console.log('\n[AUD-001] 端到端（真实 HTTP）');
  const srv = require(path.join(ROOT, 'server.js'));
  const app = srv.createServer();
  const port = 18801;
  await new Promise(function (r) { app.listen(port, '127.0.0.1', r); });

  let token = null;
  try {
    await t('未登录读取业务数据 → 401（原漏洞复现点）', async function () {
      const r = await rpc(port, 'state', {});
      assert.strictEqual(r.status, 401, '应返回 401，实际 ' + r.status);
      assert.strictEqual(r.body.ok, false);
      assert(!r.body.state, '绝不能返回业务数据');
    });

    await t('未登录访问选品/Listing/关键词接口 → 401', async function () {
      for (const a of ['selection.state', 'lg.projects', 'keyword.state', 'business.overview']) {
        const r = await rpc(port, a, {});
        assert.strictEqual(r.status, 401, a + ' 应 401，实际 ' + r.status);
      }
    });

    await t('公开接口仍可匿名访问（首屏不被锁死）', async function () {
      const r = await rpc(port, 'auth.bootstrap', {});
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.body.ok, true);
    });

    await t('初始化 + 登录后可正常读数据', async function () {
      const init = await rpc(port, 'auth.init', { name: '审计', email: 'aud001@test.com',
        phone: '13800001234', pwd: 'Admin#2026' });
      assert.strictEqual(init.body.ok, true, JSON.stringify(init.body));
      const lg = await rpc(port, 'auth.login', { account: 'aud001@test.com', pwd: 'Admin#2026' });
      assert.strictEqual(lg.body.ok, true, JSON.stringify(lg.body));
      token = lg.body.token;
      assert(token, '登录应返回 token');
      const r = await rpc(port, 'state', { token: token });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.body.ok, true);
    });

    await t('凭有效 token 通过 Authorization 头也能访问', async function () {
      const r = await rpc(port, 'state', {}, { authorization: 'Bearer ' + token });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.body.ok, true);
    });

    await t('密码错误不发放 token', async function () {
      const r = await rpc(port, 'auth.login', { account: 'aud001@test.com', pwd: 'wrong' });
      assert(!r.body.token, '错误密码不应返回 token');
    });

    await t('登出后原 token 立即失效', async function () {
      const out = await rpc(port, 'auth.logout', { token: token });
      assert.strictEqual(out.body.ok, true);
      const r = await rpc(port, 'state', { token: token });
      assert.strictEqual(r.status, 401, '登出后应 401，实际 ' + r.status);
    });

    await t('错误信息不泄露内部实现细节', async function () {
      const r = await rpc(port, 'state', {});
      const msg = String(r.body.error || '');
      assert(!/stack|Error:|at \w+\./.test(msg), '不应返回堆栈或内部路径：' + msg);
    });
  } finally {
    await new Promise(function (r) { app.close(r); });
  }

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exit(1);
})().catch(function (e) {
  console.error('  ✗ 测试异常：' + e.message);
  process.exit(1);
});
