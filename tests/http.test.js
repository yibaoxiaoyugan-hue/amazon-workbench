/* HTTP 端到端测试：启动服务，覆盖所有 action */
'use strict';
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
// 测试隔离：使用临时数据目录，绝不污染真实 secrets / db
const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'li-http-test-'));
process.env.LI_DATA_DIR = testDir;
const sourceDb = path.join(__dirname, '..', 'data', 'db.json');
const targetDb = path.join(testDir, 'db.json');
if (fs.existsSync(sourceDb)) {
  fs.copyFileSync(sourceDb, targetDb);
} else {
  /* 新克隆仓库不含被 gitignore 的 data/ 目录。用程序自身的数据结构造一份最小
     fixture，只覆盖断言需要的 products / snapshots / plans，避免 npm test 在
     干净克隆上因缺 fixture 而失败（价格保持 unverified，绝不伪造）。 */
  const store = require('../lib/store');
  const U = require('../lib/util');
  const s = store.defaultState();
  const at = U.now();
  const asin = 'B0F6XVZZ6L';
  s.products.push({ id: 'test-product-1', asin: asin, site: 'JP',
    addedAt: at, enabled: true, lastSuccessAt: at });
  s.snapshots.push({
    id: 'test-snapshot-1', asin: asin, site: 'JP', date: at.slice(0, 10), collectedAt: at,
    source: 'test-fixture', success: true, errors: [],
    fields: {
      title: U.field('测试商品标题', 'verified', 'test-fixture', at),
      price: U.field(null, 'unverified', 'test-fixture', at),
      image: U.field(null, 'empty', 'test-fixture', at),
      currency: U.field(null, 'unverified', 'test-fixture', at),
      stars: U.field(null, 'unverified', 'test-fixture', at),
      ratings: U.field(null, 'unverified', 'test-fixture', at),
      memberPrice: U.field(null, 'unverified', 'test-fixture', at),
      coupon: U.field(null, 'unverified', 'test-fixture', at),
      deal: U.field(null, 'unverified', 'test-fixture', at),
      strikethrough: U.field(null, 'unverified', 'test-fixture', at)
    }
  });
  s.plans.push({ id: 'test-plan-1', site: 'JP', asins: [asin], type: 'member',
    originalPrice: 1000, startDate: '2026-11-15', endDate: '2026-11-20',
    status: 'active', source: 'manual', createdAt: at, updatedAt: at });
  fs.writeFileSync(targetDb, JSON.stringify(s));
}
const sourceSec = path.join(__dirname, '..', 'data', 'secrets.json');
if (fs.existsSync(sourceSec)) fs.copyFileSync(sourceSec, path.join(testDir, 'secrets.json'));
const server = require('../server').createServer();

const PORT = 37891;
let pass = 0, fail = 0;
function test(name, fn) {
  return Promise.resolve().then(fn).then(() => { console.log('  ✓ ' + name); pass++; })
    .catch(e => { console.error('  ✗ ' + name + ' :: ' + e.message); fail++; });
}
function request(path, method, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : '';
    const req = http.request({ host: '127.0.0.1', port: PORT, path, method: method || 'GET',
      headers: body ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {} }, res => {
      let buf = ''; res.on('data', d => buf += d); res.on('end', () => resolve({ code: res.statusCode, body: buf }));
    });
    req.on('error', reject); if (data) req.write(data); req.end();
  });
}
/* AUD-001 之后所有业务接口都需要登录。
   这里给测试统一带上会话 token：登录一次，之后所有 rpc 自动附加。
   认证类接口（login/init/bootstrap）本身不加 token。 */
let SESSION_TOKEN = '';
const NO_TOKEN_ACTIONS = ['auth.bootstrap', 'auth.init', 'auth.register', 'auth.login', 'auth.me', 'auth.logout'];
async function rpc(action, payload) {
  const p = Object.assign({}, payload || {});
  const needsToken = NO_TOKEN_ACTIONS.indexOf(action) < 0 && SESSION_TOKEN;
  if (needsToken && !p.token) p.token = SESSION_TOKEN;
  const r = await request('/api/rpc', 'POST', { action, payload: p });
  return JSON.parse(r.body);
}

/* 确保测试前有可用会话。
   这里直接由服务端签发测试会话，避免依赖真实库里某个账号的密码
   （真实 data/db.json 可能已有业务账号，硬编码登录会不稳定）。 */
async function ensureSession() {
  const store = require('../lib/store');
  const authMod = require('../lib/auth');
  const before = (store.load().users || []).filter(function (x) { return x && (x.status || 'active') === 'active'; });

  if (!before.length) {
    /* 库里没有用户：先初始化管理员，再签发会话 */
    const r = await rpc('auth.init', { name: '测试管理员', email: 'http-test@example.com',
      phone: '13800007777', pwd: 'Admin#2026' });
    if (r && r.token) { SESSION_TOKEN = r.token; return; }
  }
  /* 已有用户：直接签发测试会话（避免依赖真实密码） */
  try {
    const after = (store.load().users || []).filter(function (x) { return x && (x.status || 'active') === 'active'; });
    if (after[0]) SESSION_TOKEN = authMod.issueSessionFor(after[0].id);
  } catch (e) { /* 拿不到会话时保持空，后续断言会明确失败 */ }
}

(async () => {
  await new Promise(res => server.listen(PORT, '127.0.0.1', res));
  await ensureSession();
  console.log('\n[HTTP] 静态资源与接口');

  await test('首页返回 200 且含页面标识', async () => {
    const r = await request('/'); assert.strictEqual(r.code, 200);
    assert.ok(r.body.indexOf('亚马逊ai智能工作台') >= 0);
    // 导航已重构为分组结构，页面骨架由 /js/nav.js 渲染
    assert.ok(r.body.indexOf('/js/nav.js') >= 0);
    assert.ok(r.body.indexOf('side-nav') >= 0);
  });
  await test('CSS/JS 可访问', async () => {
    for (const p of ['/css/app.css', '/js/core.js', '/js/inspection.js', '/js/app.js', '/js/modelconfig.js', '/js/diagnosis.js']) {
      const r = await request(p); assert.strictEqual(r.code, 200, p);
    }
  });
  await test('敏感数据目录不可访问', async () => {
    const r = await request('/data/db.json'); assert.ok(r.code >= 400);
  });
  await test('畸形 URL 返回 400 且服务不崩溃', async () => {
    const bad = await request('/%'); assert.strictEqual(bad.code, 400);
    const ok = await request('/'); assert.strictEqual(ok.code, 200);
  });
  await test('state 返回完整业务数据', async () => {
    const r = await rpc('state'); assert.strictEqual(r.ok, true);
    assert.ok(Array.isArray(r.state.products)); assert.ok(r.state.kpis);
  });
  await test('KPI 由真实数据计算而非固定数字', async () => {
    const r = await rpc('state');
    assert.strictEqual(r.state.kpis.monitored.value, r.state.products.length);
  });
  await test('商品详情返回字段状态', async () => {
    const r = await rpc('product.detail', { asin: 'B0F6XVZZ6L' });
    assert.strictEqual(r.ok, true);
    const title = r.snapshots[0].fields.title;
    // 合法状态包含 empty（已采集但字段为空）——这是真实情况，不应视为异常
    assert.ok(['unverified', 'verified', 'empty'].indexOf(title.status) >= 0, '未知状态：' + title.status);
    if (title.status === 'empty') assert.strictEqual(title.value, null, 'empty 状态值必须为 null');
  });
  await test('空数据商品不包含伪造价格', async () => {
    const r = await rpc('product.detail', { asin: 'B0F6XVZZ6L' });
    const price = r.snapshots[0].fields.price;
    assert.notStrictEqual(price.status, 'verified');
  });
  await test('异常详情含计划与实际分离字段', async () => {
    const st = await rpc('state');
    if (!st.state.mismatches.length) return;
    const r = await rpc('mismatch.detail', { id: st.state.mismatches[0].id });
    assert.strictEqual(r.ok, true); assert.ok(r.mismatch); assert.ok('snapshot' in r);
  });
  await test('计划详情可查询', async () => {
    const st = await rpc('state');
    const r = await rpc('plan.detail', { id: st.state.plans[0].id });
    assert.strictEqual(r.ok, true); assert.ok(r.plan); assert.ok(Array.isArray(r.history));
  });
  await test('创建计划：校验不通过时拒绝', async () => {
    const r = await rpc('plan.save', { plan: { site: 'JP', type: 'member', asins: [], startDate: '2026-11-15',
      endDate: '2026-11-20', originalPrice: 17990, status: 'draft' } });
    assert.strictEqual(r.ok, false); assert.ok(r.errors.length);
  });
  await test('创建计划：合法计划可保存', async () => {
    const r = await rpc('plan.save', { plan: { site: 'US', type: 'coupon', asins: ['B0HTTPTEST'],
      startDate: '2026-12-01', endDate: '2026-12-10', originalPrice: 100, plannedCoupon: '5%',
      status: 'draft', note: 'HTTP 测试计划', source: 'manual' } });
    assert.strictEqual(r.ok, true);
    const d = await rpc('plan.detail', { id: r.plan.id });
    assert.strictEqual(d.ok, true);
    await rpc('plan.delete', { id: r.plan.id });
  });
  await test('AI 建议对未验证原因使用推测措辞', async () => {
    const r = await rpc('ai.advice'); assert.strictEqual(r.ok, true);
    assert.ok(r.advice.disclaimer.indexOf('假设') >= 0);
  });
  await test('巡检报告包含真实来源标注', async () => {
    const r = await rpc('report.today'); assert.strictEqual(r.ok, true);
    assert.ok(r.report.source.indexOf('xydc-mcp') >= 0);
  });
  await test('添加 ASIN 与批量启停监控', async () => {
    const a = await rpc('product.add', { asins: ['B0HTTPADD'], site: 'JP' });
    assert.strictEqual(a.ok, true);
    const st = await rpc('state');
    const p = st.state.products.find(x => x.asin === 'B0HTTPADD');
    const b = await rpc('batch.toggle', { ids: [p.id] });
    assert.strictEqual(b.ok, true);
    await rpc('product.remove', { id: p.id });
  });
  await test('配置接口返回脱敏凭据与消耗规则', async () => {
    const r = await rpc('state'); const c = r.state.config;
    assert.ok('deepseekConfigured' in c); assert.ok('deepseekKeyMasked' in c);
    assert.ok('mcpTokenMasked' in c); assert.ok(c.quotaRules['巡检系统常用工具']);
    assert.ok(!/mcp_[0-9a-f]{20,}/.test(JSON.stringify(r.state)), '不得向前端泄露完整 Token');
  });
  await test('DeepSeek 配置保存后脱敏返回', async () => {
    const r = await rpc('config.deepseek.save', { endpoint: 'https://api.deepseek.com', model: 'deepseek-chat', apiKey: 'sk-test-1234567890abcdef' });
    assert.strictEqual(r.ok, true);
    assert.ok(r.config.deepseekConfigured);
    assert.ok(r.config.deepseekKeyMasked.indexOf('****') >= 0);
    assert.ok(r.config.deepseekKeyMasked.indexOf('abcdef') < 0, '不得回显完整密钥');
    const bad = await rpc('config.deepseek.save', { endpoint: 'not-a-url' });
    assert.strictEqual(bad.ok, false);
  });
  await test('额度查询失败时返回错误而非伪造数字', async () => {
    const r = await rpc('config.quota', {});
    assert.ok(typeof r.ok === 'boolean');
    if (!r.ok) assert.ok(r.error.indexOf('额度查询失败') >= 0);
    else { assert.ok(r.quota.monthly); assert.ok('remaining' in r.quota.monthly); }
  });
  await test('竞品分组与关联管理', async () => {
    const g = await rpc('competitor.group.add', { ownedAsin: 'B0HTTPCMP', site: 'JP' });
    assert.strictEqual(g.ok, true);
    const rel = await rpc('competitor.relation.add', { groupId: g.group.id, asin: 'B0HTTPREL', site: 'JP', name: '竞品 A' });
    assert.strictEqual(rel.ok, true);
    const dup = await rpc('competitor.relation.add', { groupId: g.group.id, asin: 'B0HTTPREL', site: 'JP' });
    assert.strictEqual(dup.ok, false, '重复竞品应拒绝');
    const st = await rpc('competitor.state');
    assert.ok(st.state.groups.some(x => x.ownedAsin === 'B0HTTPCMP'));
    assert.ok(st.state.relations.some(x => x.asin === 'B0HTTPREL'));
    await rpc('competitor.group.remove', { id: g.group.id });
  });
  await test('竞品关键词对比需至少2个ASIN', async () => {
    const one = await rpc('competitor.keywords.compare', { asins: ['B0X'], site: 'JP' });
    assert.strictEqual(one.ok, false);
    assert.ok(one.error.indexOf('2 个') >= 0);
  });
  await test('竞品笔记与判断可保存', async () => {
    const n = await rpc('competitor.note.save', { content: '测试观察', asins: ['B0X'] });
    assert.strictEqual(n.ok, true);
    const d = await rpc('competitor.decision.save', { content: '继续观察', tags: ['继续观察'], asins: [] });
    assert.strictEqual(d.ok, true);
    const st = await rpc('competitor.state');
    assert.ok(st.state.notes.some(x => x.content === '测试观察'));
  });
  await test('未知 action 返回错误', async () => {
    const r = await rpc('unknown.action', {}); assert.strictEqual(r.ok, false);
  });

  await new Promise(res => server.close(res));
  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
