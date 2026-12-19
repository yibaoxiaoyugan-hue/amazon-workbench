/* 卖家精灵 MCP 接入验收
 *
 * 官方配置（已核对 open.sellersprite.com/mcp/49）：
 *   url: https://mcp.sellersprite.com/mcp?secret-key=<密钥>
 *   认证：密钥在 query 参数，不是 Bearer header
 *
 * 重点验：
 *   1) URL 拼接符合官方要求（密钥必须在 query）
 *   2) 密钥绝不能泄漏到日志/报错里
 *   3) 未配置时如实报错，不假装可用
 *   4) 官方 MCP 授权限制必须出现在界面上
 */
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');

const TMP = path.join(os.tmpdir(), '_mcp_'+Date.now());
process.env.LI_DATA_DIR = TMP;
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 首次 */ }

const assert = require('assert');
const ROOT = path.join(__dirname, '..');
const H = require(path.join(ROOT, 'lib/mcp-hub.js'));

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}
function arr(x) { return Array.isArray(x) ? x : []; }

console.log('\n[服务商定义]');
t('卖家精灵与西柚都在', function () {
  assert(H.PROVIDERS.sellersprite, '缺卖家精灵');
  assert(H.PROVIDERS.xiyou, '缺西柚');
});

t('卖家精灵端点与官方一致', function () {
  assert.strictEqual(H.PROVIDERS.sellersprite.endpoint, 'https://mcp.sellersprite.com/mcp');
});

t('卖家精灵用 query 认证（官方要求）', function () {
  assert.strictEqual(H.PROVIDERS.sellersprite.auth, 'query');
  assert.strictEqual(H.PROVIDERS.sellersprite.authParam, 'secret-key');
});

t('授权限制必须标注为个人使用', function () {
  assert.strictEqual(H.PROVIDERS.sellersprite.personalOnly, true);
  assert(/仅授权个人使用/.test(H.PROVIDERS.sellersprite.license));
  assert(/企业内部系统|多人共享/.test(H.PROVIDERS.sellersprite.license));
});

console.log('\n[URL 拼接]');
t('只填密钥时拼成官方格式', function () {
  H.saveSettings('sellersprite', { secretKey: 'sk-abc123456789' });
  const u = H.buildUrl('sellersprite');
  assert(u.indexOf('https://mcp.sellersprite.com/mcp?secret-key=') === 0, u);
  assert(u.indexOf('sk-abc123456789') >= 0, '密钥应在 query 上');
});

t('用户直接粘整条 URL 时不重复拼', function () {
  H.saveSettings('sellersprite', { endpoint: 'https://mcp.sellersprite.com/mcp?secret-key=inline999' });
  const u = H.buildUrl('sellersprite');
  const n = (u.match(/secret-key=/g) || []).length;
  assert.strictEqual(n, 1, '不该出现两个 secret-key：' + u);
});

t('西柚走 Bearer，不拼 query', function () {
  H.saveSettings('xiyou', { secretKey: 'tok-xyz' });
  const u = H.buildUrl('xiyou');
  assert(u.indexOf('secret-key') < 0, '西柚不该用 secret-key');
});

console.log('\n[密钥安全]');
t('日志脱敏不泄漏密钥', function () {
  H.saveSettings('sellersprite', { secretKey: 'SUPER-SECRET-KEY-123' });
  const s = H.safeUrl(H.buildUrl('sellersprite'));
  assert(s.indexOf('SUPER-SECRET-KEY-123') < 0, '脱敏后仍含明文：' + s);
  assert(/secret-key=\*\*\*/.test(s), s);
});

t('状态里只返回脱敏值', function () {
  const st = H.status('sellersprite');
  assert(st.masked.indexOf('SUPER-SECRET-KEY-123') < 0, '不该返回明文');
  assert(st.masked.indexOf('••') >= 0, '应打码');
  assert.strictEqual(st.hasSecret, true);
});

t('清除密钥后不再就绪', function () {
  H.saveSettings('sellersprite', { secretKey: '__clear__', enabled: false });
  const st = H.status('sellersprite');
  assert.strictEqual(st.hasSecret, false);
  assert.strictEqual(st.ready, false);
});

t('非 https 地址被拒绝', function () {
  const r = H.saveSettings('sellersprite', { endpoint: 'http://evil.com/mcp' });
  assert.strictEqual(r.ok, false);
  assert(/https/.test(r.error));
});

console.log('\n[未配置时的行为]');
t('未配置时调工具如实报错', async function () {
  H.saveSettings('sellersprite', { secretKey: '__clear__' });
  return H.callTool('sellersprite', 'product_research', {}).then(function (r) {
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, 'UNCONFIGURED');
    assert(/未配置/.test(r.error));
    assert(r.hint, '应给出怎么配置的提示');
  });
});

t('未配置时测试连接也如实报错', async function () {
  return H.test('sellersprite').then(function (r) {
    assert.strictEqual(r.ok, false);
    assert(r.error);
  });
});

t('无可用数据源时按能力调用会说明原因', async function () {
  return H.callByCapability('product_research', {}).then(function (r) {
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, 'NO_PROVIDER');
    assert(arr(r.detail).length > 0, '应说明每家为什么不可用');
  });
});

console.log('\n[与现有系统集成]');
t('连接中心数据源列表含卖家精灵', function () {
  const res = require(path.join(ROOT, 'lib/resources.js'));
  const list = res.dataSources().sources;
  const ss = list.find(function (x) { return x.key === 'sellersprite'; });
  assert(ss, '数据源列表应含 sellersprite');
  assert(ss.name.indexOf('卖家精灵') >= 0);
  assert(ss.warning, '应带 MCP 授权限制提示');
  assert(/个人使用/.test(ss.warning), ss.warning);
});

t('卖家精灵排在数据源首位（选品主数据源）', function () {
  const res = require(path.join(ROOT, 'lib/resources.js'));
  const list = res.dataSources().sources;
  assert.strictEqual(list[0].key, 'sellersprite', '应排第一，实际 ' + list[0].key);
});

t('前端有配置抽屉与测试入口', function () {
  const js = fs.readFileSync(path.join(ROOT, 'public/js/connect-center.js'), 'utf8');
  assert(/ssPanel/.test(js), '应有配置面板');
  assert(/ss\.save/.test(js) && /ss\.test/.test(js) && /ss\.tools/.test(js), '应有保存/测试/工具清单');
  assert(/仅授权个人使用/.test(js) || /官方规定/.test(js) || /license/.test(js), '界面应显示授权限制');
});

t('路由已注册 MCP 接口', function () {
  const srv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  ['mcp.list', 'mcp.status', 'mcp.save', 'mcp.tools', 'mcp.call', 'mcp.test'].forEach(function (a) {
    assert(srv.indexOf("'" + a + "'") >= 0, '缺路由 ' + a);
  });
});

t('不改动原有西柚客户端（避免破坏 Listing 巡检）', function () {
  const m = fs.readFileSync(path.join(ROOT, 'lib/mcp.js'), 'utf8');
  assert(/mcp\.xydc\.com/.test(m), '西柚默认端点应保持');
  assert(/callTool/.test(m), '西柚 callTool 应保留');
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 忽略 */ }
if (fail) process.exit(1);
