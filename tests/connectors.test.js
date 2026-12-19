/* 统一连接器后端测试：加密凭证 / 配置校验 / 资源注册 / 指南 / 状态。
 * 不发起真实外部请求；网络适配器在 mcp.test / model.test 上已人工验证。 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.error('  ✗ ' + name + ' :: ' + e.message); fail++; }
}
async function testAsync(name, fn) {
  try { await fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.error('  ✗ ' + name + ' :: ' + e.message); fail++; }
}

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-connectors-'));
process.env.LI_DATA_DIR = TMP;
const store = require('../lib/store');
const vault = require('../lib/crypto-vault');
const connectors = require('../lib/connectors');
const guides = require('../lib/connector-guides');

console.log('\n[连接器] 凭证保险箱');
test('AES-256-GCM 加解密往返', function () {
  const plain = 'sk-abcdefghijklmnop123456';
  const sealed = vault.seal(plain);
  assert.ok(sealed.indexOf('v1.') === 0);
  assert.notStrictEqual(sealed, plain);
  assert.strictEqual(vault.open(sealed), plain);
});
test('历史明文凭证可平滑读取', function () {
  assert.strictEqual(vault.open('sk-legacy-plain'), 'sk-legacy-plain');
});
test('密钥文件仅服务端存在且不是 JSON 数据库', function () {
  assert.ok(fs.existsSync(vault.KEY_FILE));
  store.save(store.load());
  const db = fs.readFileSync(store.DB_FILE, 'utf8');
  assert.strictEqual(db.indexOf('sk-abcdefghijklmnop123456') < 0, true, 'db 不应包含明文密钥');
});

console.log('\n[连接器] 初始化与真实状态');
const v = connectors.view();
test('内置 DeepSeek 与西柚 MCP 由真实配置初始化', function () {
  assert.strictEqual(v.ok, true);
  assert.ok(v.models.some(function (m) { return m.provider === 'deepseek'; }));
  assert.ok(v.mcps.some(function (m) { return m.id === 'mcp-xiyou'; }));
});
test('统计数字来自集合而非写死示例', function () {
  assert.strictEqual(v.stats.model.total, v.models.length);
  assert.strictEqual(v.stats.mcp.total, v.mcps.length);
  assert.strictEqual(v.stats.mcp.tools, store.load().mcpTools.length);
});
test('未配置凭证不会被标为可用', function () {
  v.models.forEach(function (m) {
    if (!m.configured) assert.notStrictEqual(m.status, 'available');
  });
});

console.log('\n[连接器] 模型配置校验与加密');
const bad = connectors.saveModel({ provider: 'deepseek', name: 'bad', model: 'deepseek-chat', endpoint: 'ftp://bad', apiKey: 'sk-x' });
test('拒绝非法 API 地址', function () { assert.strictEqual(bad.ok, false); });
const badNum = connectors.saveModel({ provider: 'deepseek', name: 'bad', model: 'deepseek-chat', endpoint: 'https://api.deepseek.com', apiKey: 'sk-x', maxTokens: NaN });
test('NaN 数值无法通过校验', function () { assert.strictEqual(badNum.ok, false); });
const saved = connectors.saveModel({ provider: 'deepseek', name: 'DeepSeek-R1', model: 'deepseek-reasoner',
  endpoint: 'https://api.deepseek.com', apiKey: 'sk-secret-1234567890', maxTokens: 8000, timeout: 25000,
  purposes: ['复杂分析'], enabled: true });
test('保存模型成功且不返回明文密钥', function () {
  assert.strictEqual(saved.ok, true);
  const row = saved.models.find(function (m) { return m.id === saved.id; });
  assert.ok(row.maskedKey.indexOf('****') >= 0);
  assert.strictEqual(JSON.stringify(saved).indexOf('sk-secret-1234567890') < 0, true);
});
test('密钥加密后写入 secrets，不在 db.json', function () {
  const secretRaw = fs.readFileSync(store.SECRET_FILE, 'utf8');
  assert.strictEqual(secretRaw.indexOf('sk-secret-1234567890') < 0, true, 'secrets 中不得出现明文');
  assert.ok(secretRaw.indexOf('v1.') >= 0, 'secrets 中应有密文');
  const dbRaw = fs.readFileSync(store.DB_FILE, 'utf8');
  assert.strictEqual(dbRaw.indexOf('sk-secret-1234567890') < 0, true);
});
test('设为默认后运行时模型同步', function () {
  const r = connectors.setDefault({ id: saved.id });
  assert.strictEqual(r.ok, true);
  const st = require('../lib/llm').status();
  assert.strictEqual(st.provider, 'deepseek');
  assert.strictEqual(st.text.model, 'deepseek-reasoner');
});
test('未配置密钥的模型不能设为默认', function () {
  const r = connectors.setDefault({ id: 'model-deepseek' });
  // 内置实例可能继承旧密钥；只断言：无密钥时必失败
  const m = connectors.modelRows().find(function (x) { return x.id === 'model-deepseek'; });
  if (!m || !m.configured) assert.strictEqual(r.ok, false);
});

console.log('\n[连接器] 极简填写：只给供应商 + API Key');
const mini = connectors.saveModel({ provider: 'kimi', apiKey: 'sk-mini-kimi-0001', isDefault: true });
test('只填供应商与 Key 也能保存，其余按预设补齐', function () {
  assert.strictEqual(mini.ok, true, mini.error || '');
  const row = mini.models.find(function (m) { return m.id === mini.id; });
  assert.strictEqual(row.model, 'moonshot-v1-8k', '模型 ID 应取供应商预设');
  assert.strictEqual(row.endpoint, 'https://api.moonshot.cn/v1', 'Base URL 应取供应商预设');
  assert.strictEqual(row.apiType, 'openai', 'API 类型应取供应商预设');
  assert.strictEqual(row.maxTokens > 0, true);
  assert.strictEqual(row.timeout > 0, true);
});
test('新增时勾选「设为默认」不再因顺序报错', function () {
  const r = connectors.saveModel({ provider: 'deepseek', name: '新增默认测试', apiKey: 'sk-mini-ds-0002', isDefault: true });
  assert.strictEqual(r.ok, true, r.error || '');
  const rows = connectors.modelRows();
  assert.strictEqual(rows.filter(function (m) { return m.isDefault; }).length, 1, '默认模型只能有一个');
  assert.strictEqual(rows.find(function (m) { return m.isDefault; }).id, r.id);
});
test('自定义供应商仍必须填地址，不会用空地址硬存', function () {
  const r = connectors.saveModel({ provider: 'custom', apiKey: 'sk-custom-0003' });
  assert.strictEqual(r.ok, false);
  assert.ok(String(r.error).indexOf('API 地址') >= 0);
});
test('删除默认模型后运行时不再引用它', function () {
  const llm = require('../lib/llm');
  const r = connectors.saveModel({ provider: 'kimi', apiKey: 'sk-will-be-deleted', isDefault: true });
  assert.strictEqual(r.ok, true, r.error || '');
  assert.strictEqual(llm.status().provider, 'kimi');
  connectors.removeModel({ id: r.id, force: true });
  assert.notStrictEqual(llm.status().provider, 'kimi', '删除后不应继续用已删模型的 Key');
});
test('保存失败不写入孤立密钥', function () {
  const before = Object.keys((store.getSecrets().connectors || {}).models || {}).length;
  connectors.saveModel({ provider: 'custom', apiKey: 'sk-orphan-should-not-stay' });
  const secrets = store.getSecrets().connectors.models || {};
  assert.strictEqual(Object.keys(secrets).length, before, '未保存成功的实例不应留下密钥');
  assert.strictEqual(JSON.stringify(secrets).indexOf('sk-orphan-should-not-stay') < 0, true);
});

console.log('\n[连接器] 失败原因翻译成人话');
const E = require('../lib/model-errors');
test('401/403 指向 Key 无效', function () {
  const e = E.explain(401, '{"error":{"message":"Authentication Fails"}}', 'DeepSeek');
  assert.strictEqual(e.code, 'unauthorized');
  assert.ok(e.message.indexOf('Key') >= 0 && e.message.indexOf('Authentication Fails') >= 0);
});
test('402 明确是余额不足而非 Key 错', function () {
  const e = E.explain(402, '{"error":{"message":"Insufficient Balance"}}', 'DeepSeek');
  assert.strictEqual(e.code, 'no_balance');
  assert.ok(e.message.indexOf('余额不足') >= 0);
  assert.ok(e.message.indexOf('充值') >= 0);
});
test('404 指向地址或模型 ID', function () {
  const e = E.explain(404, 'not found', 'DeepSeek');
  assert.strictEqual(e.code, 'not_found');
  assert.ok(e.message.indexOf('/v1') >= 0 || e.message.indexOf('模型 ID') >= 0);
});
test('429 指向限流或额度', function () {
  assert.strictEqual(E.explain(429, '', 'Kimi').code, 'rate_limit');
});
test('网络错误区分超时与 DNS', function () {
  assert.strictEqual(E.explainNetwork('请求超时', 20000).code, 'timeout');
  assert.strictEqual(E.explainNetwork('getaddrinfo ENOTFOUND api.x.com').code, 'dns');
});

console.log('\n[连接器] MCP 校验 / 工具与白名单');
test('拒绝伪造的本地 stdio 地址', function () {
  const r = connectors.saveMcp({ name: 'bad', endpoint: 'stdio://local', transport: 'streamable-http' });
  assert.strictEqual(r.ok, false);
});
test('拒绝新建 SSE 连接（云端不调用本地命令）', function () {
  const r = connectors.saveMcp({ name: 'bad', endpoint: 'https://example.com/sse', transport: 'sse' });
  assert.strictEqual(r.ok, false);
});
test('非法配额保护数值无法通过校验', function () {
  const r = connectors.saveMcp({ name: 'bad', endpoint: 'https://example.com/mcp', dailyLimit: NaN });
  assert.strictEqual(r.ok, false);
});
const mcpSaved = connectors.saveMcp({ name: '测试 MCP', endpoint: 'https://example.com/mcp', auth: 'bearer',
  token: 'token-secret-98765', timeout: 12000, quotaTool: 'fake_balance', dailyLimit: 5 });
test('保存 MCP 并脱敏 Token', function () {
  assert.strictEqual(mcpSaved.ok, true);
  const row = mcpSaved.mcps.find(function (x) { return x.id === mcpSaved.id; });
  assert.ok(row.maskedToken.indexOf('****') >= 0);
});
test('不存在的额度白名单工具不返回编造余额', async function () {
  const r = await connectors.mcpQuota({ id: mcpSaved.id });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.mode, 'unsupported');
  assert.strictEqual(r.data, null);
  assert.ok(r.note.indexOf('不会编造') >= 0);
});

console.log('\n[连接器] 资源注册与默认不授权');
const res = connectors.resources();
test('资源注册表结构完整且只暴露已测试资源', function () {
  assert.strictEqual(res.ok, true);
  assert.ok(Array.isArray(res.models) && Array.isArray(res.tools) && Array.isArray(res.channels));
  assert.ok(res.models.every(function (m) { return m.status === 'available'; }), '未通过测试的模型不得注册给 Agent');
});
test('未测试模型不会被 Agent 调用', function () {
  assert.strictEqual(res.models.some(function (m) { return m.id === saved.id; }), false, '未测试模型不应暴露');
});
test('默认不向任何 Agent 授权', function () {
  const fresh = store.load().connectorGrants.filter(function (g) { return g.enabled; });
  assert.strictEqual(fresh.length, 0);
});
test('授权后可被 AI 应用中心读取', function () {
  const state = store.load();
  state.modelInstances.forEach(function (m) { if (m.id === saved.id) { m.status = 'available'; m.lastSuccessAt = new Date().toISOString(); } });
  store.save(state);
  const r = connectors.grant({ resourceType: 'model', resourceId: saved.id, agentKey: 'competitor-monitor', permissions: ['chat'] });
  assert.strictEqual(r.ok, true);
  const res2 = connectors.resources();
  assert.ok(res2.models.some(function (m) { return m.id === saved.id; }), '已测试模型应注册');
  assert.ok(res2.grants.some(function (g) { return g.resourceId === saved.id && g.agentKey === 'competitor-monitor'; }));
});

console.log('\n[连接器] 指南注册表');
test('指南含官方入口链接且不含真实密钥', function () {
  const g = guides.view();
  assert.ok(g.models.steps[0].links.some(function (l) { return l.url.indexOf('platform.openai.com/api-keys') >= 0; }));
  assert.ok(g.providers.deepseek.keyUrl.indexOf('deepseek') >= 0);
  assert.ok(g.mcp.steps[0].links.some(function (l) { return l.url.indexOf('modelcontextprotocol.io') >= 0; }));
  ['飞书', '钉钉', '企业微信'].forEach(function (n) { assert.ok(JSON.stringify(g.platforms).indexOf(n) >= 0); });
  assert.strictEqual(JSON.stringify(g).indexOf('sk-secret-1234567890') < 0, true);
});
test('平台指南切换数据可读', function () {
  const g = guides.view();
  ['feishu', 'dingtalk', 'wecom'].forEach(function (k) { assert.ok(g.platforms[k].steps.length >= 2); });
});

(async function () {
  console.log('\n[连接器] 真实请求路径（打到本地假服务，不访问外网）');
  const httpMod = require('http');
  let hitPath = '';
  const srv401 = httpMod.createServer(function (req, res) {
    hitPath = req.url;
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'Authentication Fails' } }));
  });
  await new Promise(function (r) { srv401.listen(0, '127.0.0.1', r); });
  const port401 = srv401.address().port;
  await testAsync('测试连接会真实请求并给出可执行原因', async function () {
    const s2 = connectors.saveModel({ provider: 'custom', name: '本地 401', endpoint: 'http://127.0.0.1:' + port401,
      model: 'any', apiKey: 'sk-local-401', timeout: 5000 });
    assert.strictEqual(s2.ok, true, s2.error || '');
    const r = await connectors.testModel({ id: s2.id });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.errorCode, 'unauthorized');
    assert.strictEqual(hitPath, '/chat/completions', '请求路径应为 /chat/completions');
    assert.ok(r.requestUrl.indexOf('/chat/completions') > 0);
    assert.ok(r.message.indexOf('Key') >= 0, '应提示 Key 问题');
    const row = connectors.modelRows().find(function (m) { return m.id === s2.id; });
    assert.strictEqual(row.status, 'unauthorized');
    assert.ok(row.lastError.indexOf('Authentication Fails') >= 0, '原始错误要留在配置里可查');
    assert.ok(row.lastRequestUrl.indexOf('/chat/completions') > 0);
  });

  const srvOk = httpMod.createServer(function (req, res) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ model: 'local-echo', choices: [{ message: { content: 'pong' } }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
  });
  await new Promise(function (r) { srvOk.listen(0, '127.0.0.1', r); });
  const portOk = srvOk.address().port;
  await testAsync('真实返回 200 时标记可用并记录实际模型名', async function () {
    const s3 = connectors.saveModel({ provider: 'custom', name: '本地 200', endpoint: 'http://127.0.0.1:' + portOk,
      model: 'local-model', apiKey: 'sk-local-200', timeout: 5000 });
    const r = await connectors.testModel({ id: s3.id });
    assert.strictEqual(r.ok, true, r.error || '');
    assert.strictEqual(r.model, 'local-echo');
    const row = connectors.modelRows().find(function (m) { return m.id === s3.id; });
    assert.strictEqual(row.status, 'available');
    assert.ok(row.lastSuccessAt);
  });
  srv401.close(); srvOk.close();

  console.log('\n[连接器] 健康检测');
  await testAsync('健康检测记录时间且不发送业务消息', async function () {
    const r = await connectors.health();
    assert.strictEqual(r.ok, true);
    assert.ok(r.check.at);
    assert.ok(Array.isArray(r.check.items));
    assert.ok(r.check.items.some(function (i) { return i.key === 'office'; }), '应包含办公软件检测项');
    const msgs = officeMessageCount();
    assert.strictEqual(msgs, 0, '健康检测不得发送任何消息');
  });
  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exitCode = 1;
})();

function officeMessageCount() {
  const s = store.load();
  return (s.officeMessages || []).length;
}
