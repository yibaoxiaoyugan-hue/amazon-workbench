/* 统一连接器服务：大模型 API / MCP / 办公软件
 * 原则：所有状态来自真实配置与真实调用；不编造余额、不伪造测试结果、密钥只存加密凭证。
 * 复用：llm.js（运行时文本模型）、mcp.js（西柚专用）、office-connect.js（飞书/钉钉/企微）。
 */
'use strict';
const https = require('https');
const http = require('http');
const store = require('./store');
const U = require('./util');
const vault = require('./crypto-vault');
const llm = require('./llm');
const mcp = require('./mcp');
const office = require('./office-connect');
const guides = require('./connector-guides');
const MErr = require('./model-errors');

/* ---------- 供应商注册表：可扩展，不写死业务逻辑 ---------- */
const MODEL_PROVIDERS = [
  { key: 'deepseek', name: 'DeepSeek', endpoint: 'https://api.deepseek.com', apiType: 'openai',
    models: ['deepseek-chat', 'deepseek-reasoner'], keyHint: 'sk- 开头',
    balance: { mode: 'official', url: 'https://api.deepseek.com/user/balance' }, official: 'https://platform.deepseek.com/' },
  { key: 'openai', name: 'OpenAI', endpoint: 'https://api.openai.com/v1', apiType: 'openai',
    models: ['gpt-4o-mini', 'gpt-4o'], keyHint: 'sk- 开头',
    balance: { mode: 'official', url: 'https://api.openai.com/v1/dashboard/billing/credit_grants' }, official: 'https://platform.openai.com/' },
  { key: 'qwen', name: '阿里云百炼 / 通义千问', endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1', apiType: 'openai',
    models: ['qwen-plus', 'qwen-max', 'qwen-turbo'], keyHint: 'sk- 开头',
    balance: { mode: 'unsupported', url: 'https://bailian.console.aliyun.com/' }, official: 'https://bailian.console.aliyun.com/' },
  { key: 'zhipu', name: '智谱 GLM', endpoint: 'https://open.bigmodel.cn/api/paas/v4', apiType: 'openai',
    models: ['glm-4-plus', 'glm-4-air', 'glm-4-flash'], keyHint: 'id.secret 形式',
    balance: { mode: 'unsupported', url: 'https://open.bigmodel.cn/' }, official: 'https://open.bigmodel.cn/' },
  { key: 'kimi', name: '月之暗面 Kimi', endpoint: 'https://api.moonshot.cn/v1', apiType: 'openai',
    models: ['moonshot-v1-8k', 'moonshot-v1-32k'], keyHint: 'sk- 开头',
    balance: { mode: 'unsupported', url: 'https://platform.moonshot.cn/' }, official: 'https://platform.moonshot.cn/' },
  { key: 'anthropic', name: 'Anthropic Claude', endpoint: 'https://api.anthropic.com/v1', apiType: 'anthropic',
    models: ['claude-3-5-sonnet-latest'], keyHint: 'sk-ant- 开头',
    balance: { mode: 'unsupported', url: 'https://console.anthropic.com/' }, official: 'https://console.anthropic.com/' },
  { key: 'gemini', name: 'Google Gemini', endpoint: 'https://generativelanguage.googleapis.com/v1beta', apiType: 'gemini',
    models: ['gemini-1.5-flash'], keyHint: 'AI Studio 生成的 Key',
    balance: { mode: 'unsupported', url: 'https://aistudio.google.com/' }, official: 'https://aistudio.google.com/' },
  { key: 'custom', name: '自定义 OpenAI-compatible API', endpoint: '', apiType: 'openai',
    models: [], keyHint: '兼容 OpenAI 协议的任意服务', custom: true,
    balance: { mode: 'unsupported', url: '' }, official: '' }
];
const PURPOSES = ['通用对话', '复杂分析', '文案生成', '图片理解', 'Embedding'];

const COLLECTIONS = [
  'modelInstances', 'mcpServers', 'mcpTools', 'mcpQuotaSnapshots',
  'connectorHealthChecks', 'connectorAuditLogs', 'connectorConfigHistory', 'connectorGrants'
];
function ensure() {
  const s = store.load();
  let dirty = false;
  COLLECTIONS.forEach(function (k) { if (!Array.isArray(s[k])) { s[k] = []; dirty = true; } });
  if (dirty) store.save(s);
  return s;
}
function id(p) { return U.id(p); }
function now() { return U.now(); }
function secretRoot() {
  const all = store.getSecrets();
  all.connectors = all.connectors || { models: {}, mcp: {} };
  all.connectors.models = all.connectors.models || {};
  all.connectors.mcp = all.connectors.mcp || {};
  return all;
}
function saveSecretRoot(all) { store.setSecrets(all); }
function modelKey(id) { return vault.open((secretRoot().connectors.models[id] || {}).apiKey || ''); }

/* 某个模型连接的运行时配置：给「单独指定模型」的 Agent 用。
 * 只支持 OpenAI 兼容协议——现有 llm 客户端就是按这套协议发请求的，
 * 其它协议（Anthropic / Gemini）在这里如实返回 null，由上层标注「暂不支持」。 */
function modelRuntime(id) {
  const s = seed();
  const m = findModel(s, String(id || ''));
  if (!m) return null;
  const key = modelKey(m.id);
  if (!key) return null;
  if (String(m.apiType || 'openai') !== 'openai') return null;
  const prov = MODEL_PROVIDERS.find(function (p) { return p.key === m.provider; }) || {};
  const known = llm.PROVIDERS.some(function (p) { return p.key === m.provider; });
  return {
    id: m.id, provider: known ? m.provider : 'custom', providerName: prov.name || m.provider,
    endpoint: m.endpoint, model: m.model, apiKey: key,
    maxTokens: Number(m.maxTokens) || 4000
  };
}
function mcpSecret(id) {
  const row = secretRoot().connectors.mcp[id] || {};
  return { token: vault.open(row.token || ''), headers: vault.open(row.headers || '') };
}
function mask(v) {
  const s = String(v || '');
  if (!s) return '';
  return s.length <= 10 ? s.slice(0, 2) + '****' + s.slice(-2) : s.slice(0, 6) + '****' + s.slice(-4);
}
function audit(action, target, detail) {
  const s = ensure();
  s.connectorAuditLogs.unshift({ id: id('caud'), at: now(), action: action, target: target || '',
    detail: String(detail || '').slice(0, 300), actor: '工作台管理员' });
  if (s.connectorAuditLogs.length > 400) s.connectorAuditLogs = s.connectorAuditLogs.slice(0, 400);
  store.save(s);
}
function version(type, refId, snapshot) {
  const s = ensure();
  const prev = s.connectorConfigHistory.filter(function (x) { return x.type === type && x.refId === refId; });
  const next = (prev[0] && Number(prev[0].version) || 0) + 1;
  const clean = JSON.parse(JSON.stringify(snapshot || {}));
  delete clean.apiKey; delete clean.token; delete clean.headers;
  s.connectorConfigHistory.unshift({ id: id('cver'), type: type, refId: refId, version: next, at: now(), snapshot: clean });
  if (s.connectorConfigHistory.length > 200) s.connectorConfigHistory = s.connectorConfigHistory.slice(0, 200);
  store.save(s);
  return next;
}
function providerByKey(k) { return MODEL_PROVIDERS.find(function (p) { return p.key === k; }) || null; }

/* ---------- 通用 HTTP（超时、大小限制、绝不打印密钥） ---------- */
function request(method, url, headers, body, timeoutMs) {
  return new Promise(function (resolve) {
    let u;
    try { u = new URL(url); } catch (e) { return resolve({ ok: false, error: '地址无效：' + e.message }); }
    const mod = u.protocol === 'http:' ? http : https;
    const payload = body === undefined || body === null ? '' : (typeof body === 'string' ? body : JSON.stringify(body));
    const h = Object.assign({}, headers || {});
    if (payload && !h['Content-Length']) h['Content-Length'] = Buffer.byteLength(payload);
    const req = mod.request({ hostname: u.hostname, port: u.port || undefined, path: u.pathname + u.search,
      method: method || 'GET', headers: h }, function (res) {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', function (d) { buf += d; if (buf.length > 3e6) req.destroy(new Error('响应过大')); });
      res.on('end', function () {
        let json = null;
        try { json = JSON.parse(buf); } catch (e) { /* 保留原文 */ }
        resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, json: json,
          text: String(buf).slice(0, 1200), raw: buf, headers: res.headers || {} });
      });
    });
    req.setTimeout(Math.min(Number(timeoutMs) || 15000, 30000), function () { req.destroy(new Error('请求超时')); });
    req.on('error', function (e) { resolve({ ok: false, error: e.message }); });
    if (payload) req.write(payload);
    req.end();
  });
}
function authHeaders(apiType, key) {
  if (apiType === 'anthropic') return { 'x-api-key': key, 'anthropic-version': '2023-06-01' };
  return { Authorization: 'Bearer ' + key };
}
const TEST_LIMIT = {};
function allowTest(key, ms) {
  const t = Date.now();
  if (TEST_LIMIT[key] && t - TEST_LIMIT[key] < (ms || 2500)) return false;
  TEST_LIMIT[key] = t;
  return true;
}

/* ---------- 初始化内置资源（幂等，不覆盖用户修改） ---------- */
function seed() {
  const s = ensure();
  let changed = false;
  /* DeepSeek：如已有旧密钥则迁移成一条真实实例；否则建一条未配置实例 */
  const legacy = store.getSecrets().llm && store.getSecrets().llm.providers && store.getSecrets().llm.providers.deepseek;
  const legacyKey = (legacy && vault.open(legacy.apiKey)) || vault.open((store.getSecrets().deepseek || {}).apiKey || '');
  if (!s.modelInstances.length) {
    s.modelInstances.push({ id: 'model-deepseek', name: 'DeepSeek-V3', provider: 'deepseek', model: 'deepseek-chat',
      endpoint: 'https://api.deepseek.com', apiType: 'openai', maxTokens: 4000, timeout: 20000,
      enabled: true, isDefault: true, purposes: ['复杂分析', '通用对话'],
      status: legacyKey ? 'untested' : 'unconfigured', statusLabel: legacyKey ? '未测试' : '未配置',
      createdAt: now(), updatedAt: now(), version: 1 });
    if (legacyKey) {
      const all = secretRoot();
      all.connectors.models['model-deepseek'] = { apiKey: vault.seal(legacyKey) };
      saveSecretRoot(all);
    }
    changed = true;
  }
  /* 西柚 MCP：沿用已配置的真实凭证 */
  if (!s.mcpServers.length) {
    const sec = store.getSecrets();
    const has = mcp.tokenConfigured();
    s.mcpServers.push({ id: 'mcp-xiyou', name: '西柚洞察 MCP', endpoint: (sec.xiyou && sec.xiyou.endpoint) || mcp.DEFAULT_ENDPOINT,
      transport: 'streamable-http', auth: 'bearer', maskedToken: has ? mask(mcp.token()) : '',
      enabled: true, timeout: 30000, quotaTool: 'get_account_credit_quota',
      dailyLimit: 0, perTaskLimit: 0, minBalance: 0, autoStop: false,
      status: has ? 'untested' : 'unconfigured', statusLabel: has ? '未测试' : '未配置',
      createdAt: now(), updatedAt: now(), version: 1 });
    if (has) {
      const all = secretRoot();
      all.connectors.mcp['mcp-xiyou'] = { token: vault.seal(mcp.token()) };
      saveSecretRoot(all);
    }
    changed = true;
  }
  if (changed) store.save(s);
  return ensure();
}

/* ---------- 模型实例 ---------- */
function modelRows() {
  const s = seed();
  const active = (llm.status() || {}).provider;
  return s.modelInstances.map(function (m) {
    const p = providerByKey(m.provider) || {};
    const key = modelKey(m.id);
    const snap = latestBalance(m.id);
    return Object.assign({}, m, {
      /* 历史数据里出现过「Key 已存但状态仍是未配置」的脏记录：按真实 Key 存在与否纠正展示 */
      status: (m.status === 'unconfigured' && key) ? 'untested' : m.status,
      statusLabel: (m.status === 'unconfigured' && key) ? '未测试' : (m.statusLabel || '未测试'),
      providerName: p.name || m.provider,
      maskedKey: mask(key), configured: !!key,
      keyUnreadable: vault.isSealed(((secretRoot().connectors.models[m.id] || {}).apiKey) || '') && !key,
      isActive: m.isDefault || active === m.provider,
      defaultFromRuntime: active === m.provider,
      balance: snap || null, balanceAt: snap ? snap.at : null,
      guide: (guides.PROVIDER_GUIDES[m.provider] || {}).name || m.provider
    });
  });
}
function findModel(s, pk) {
  const k = String(pk || '');
  return s.modelInstances.find(function (m) { return m.id === k; }) || null;
}
function numOr(v, dft) {
  if (v === null || v === undefined || v === '') return dft;
  const n = Number(v);
  return isFinite(n) ? n : NaN;
}
function saveModel(p) {
  p = p || {};
  const s = seed();
  const pk = String(p.id || '');
  const provider = String(p.provider || '').trim();
  const def = providerByKey(provider);
  if (!def) return { ok: false, error: '未知的模型供应商' };
  const old = pk ? findModel(s, pk) : null;
  if (pk && !old) return { ok: false, error: '模型连接不存在' };
  /* 简化填法：只给「供应商 + API Key」，其余按供应商预设补齐；高级设置留空也走预设 */
  const endpoint = String(p.endpoint || (old && old.endpoint) || def.endpoint || '').trim();
  const model = String(p.model || (old && old.model) || (def.models && def.models[0]) || '').trim();
  const apiType = String(p.apiType || (old && old.apiType) || def.apiType || 'openai');
  if (!endpoint || !/^https?:\/\//i.test(endpoint)) return { ok: false, error: 'API 地址必须以 http(s):// 开头' };
  if (!model) return { ok: false, error: '请填写模型 ID（自定义服务无法从预设推断）' };
  if (['openai', 'anthropic', 'gemini'].indexOf(apiType) < 0) return { ok: false, error: '未知的 API 类型' };
  const name = String(p.name || (old && old.name) || def.name).trim() || def.name;
  const maxTokens = numOr(p.maxTokens, (old && old.maxTokens) || 4000);
  if (!isFinite(maxTokens) || maxTokens < 1 || maxTokens > 200000) return { ok: false, error: '最大输出 Token 需为 1–200000' };
  const timeout = numOr(p.timeout, (old && old.timeout) || 20000);
  if (!isFinite(timeout) || timeout < 1000 || timeout > 120000) return { ok: false, error: '请求超时需为 1000–120000 毫秒' };
  let purposes = Array.isArray(p.purposes) ? p.purposes.map(String) : [];
  if (typeof p.purposes === 'string') purposes = p.purposes.split(/[,，]/).map(function (x) { return x.trim(); }).filter(Boolean);
  purposes = purposes.filter(function (x) { return PURPOSES.indexOf(x) >= 0 || /^.{1,16}$/.test(x); }).slice(0, 8);
  const apiKey = String(p.apiKey || '').trim();
  const existingKey = old ? modelKey(old.id) : '';
  if (!apiKey && !existingKey) return { ok: false, error: '请填写 API Key' };
  const idNext = old ? old.id : id('model');
  const row = Object.assign({}, old || {}, {
    id: idNext, name: name.slice(0, 60), provider: provider, model: model,
    endpoint: endpoint, apiType: apiType, maxTokens: maxTokens, timeout: timeout,
    enabled: p.enabled === undefined ? (old ? old.enabled : true) : !!p.enabled,
    purposes: purposes.length ? purposes : ((old && old.purposes) || ['通用对话']),
    updatedAt: now()
  });
  if (!old) { row.createdAt = now(); row.status = 'untested'; row.statusLabel = '未测试'; row.isDefault = false; }
  /* 编辑时如果换了 Key / 地址 / 模型，旧测试结论已经不成立，必须回到「未测试」；
     否则会出现「已配置 Key 但仍显示未配置」的错觉（旧版就是这个表现）。 */
  else if (apiKey || old.endpoint !== endpoint || old.model !== model) {
    row.status = 'untested'; row.statusLabel = '未测试';
    row.lastTestOk = false; row.lastError = ''; row.lastErrorShort = '';
  } else if (old.status === 'unconfigured') { row.status = 'untested'; row.statusLabel = '未测试'; }
  /* 顺序关键：先把实例写进内存并算好默认标记，再统一落库；
     旧实现先调 setDefault()，它内部会从磁盘重新加载，新建模型因此报「模型连接不存在」。 */
  s.modelInstances = s.modelInstances.filter(function (m) { return m.id !== idNext; });
  s.modelInstances.push(row);
  const wantDefault = p.isDefault === undefined ? !!(old && old.isDefault) : !!p.isDefault;
  if (wantDefault) s.modelInstances.forEach(function (x) { x.isDefault = x.id === idNext; });
  else if (!s.modelInstances.some(function (x) { return x.isDefault; })) row.isDefault = true;
  row.version = version('model', idNext, row);
  store.save(s);
  const all = secretRoot();
  all.connectors.models[idNext] = { apiKey: apiKey ? vault.seal(apiKey) : (all.connectors.models[idNext] || {}).apiKey };
  saveSecretRoot(all);
  /* 同步运行时模型：只有 OpenAI 兼容协议能直接被现有 Agent 调用。
     同步失败不改写「已保存」的结果，只回传警告，避免用户以为没存上。 */
  let runtimeWarning = '';
  if (row.apiType === 'openai') {
    const supported = llm.PROVIDERS.some(function (x) { return x.key === provider; });
    const r = llm.saveProvider({ provider: supported ? provider : 'custom', endpoint: endpoint, model: model,
      apiKey: apiKey || existingKey, maxTokens: maxTokens, active: !!wantDefault });
    if (!r.ok) runtimeWarning = '运行时同步失败：' + r.error;
  }
  audit(old ? 'model.update' : 'model.create', idNext, name + ' / ' + provider + ' / ' + model);
  return { ok: true, id: idNext, models: modelRows(), runtimeWarning: runtimeWarning };
}
function setDefault(p) {
  const s = ensure();
  const m = findModel(s, p.id);
  if (!m) return { ok: false, error: '模型连接不存在' };
  if (!modelKey(m.id)) return { ok: false, error: '该模型尚未配置 API Key' };
  s.modelInstances.forEach(function (x) { x.isDefault = x.id === m.id; });
  store.save(s);
  if (m.apiType === 'openai') {
    const supported = llm.PROVIDERS.some(function (x) { return x.key === m.provider; });
    const r = llm.saveProvider({ provider: supported ? m.provider : 'custom', endpoint: m.endpoint, model: m.model,
      apiKey: modelKey(m.id), maxTokens: m.maxTokens, active: true });
    if (!r.ok) return { ok: false, error: '运行时切换失败：' + r.error };
  }
  if (!p.silent) audit('model.default', m.id, m.name);
  return { ok: true, models: modelRows() };
}
function toggleModel(p) {
  const s = ensure();
  const m = findModel(s, p.id);
  if (!m) return { ok: false, error: '模型连接不存在' };
  m.enabled = !!p.enabled;
  m.status = m.enabled ? m.status : 'paused';
  m.statusLabel = m.enabled ? (m.statusLabel || '未测试') : '暂停使用';
  store.save(s);
  audit('model.toggle', m.id, (m.enabled ? '启用 ' : '停用 ') + m.name);
  return { ok: true, models: modelRows() };
}
function removeModel(p) {
  const s = ensure();
  const m = findModel(s, p.id);
  if (!m) return { ok: false, error: '模型连接不存在' };
  const users = s.connectorGrants.filter(function (g) { return g.resourceType === 'model' && g.resourceId === m.id && g.enabled; });
  if (users.length && !p.force) return { ok: false, error: '该模型已授权给 ' + users.length + ' 个 Agent，删除会影响其调用。请先撤销授权，或确认强制删除。', code: 'IN_USE' };
  s.modelInstances = s.modelInstances.filter(function (x) { return x.id !== m.id; });
  store.save(s);
  const all = secretRoot();
  delete all.connectors.models[m.id];
  saveSecretRoot(all);
  s.connectorGrants = s.connectorGrants.filter(function (g) { return !(g.resourceType === 'model' && g.resourceId === m.id); });
  store.save(s);
  /* 删掉的若是默认模型：切到另一条已配置的模型；一条都不剩就清掉运行时的该供应商凭证，
     避免 AI 功能继续拿一条已删除的 Key 发请求。 */
  if (m.isDefault) {
    const rest = s.modelInstances.filter(function (x) {
      return x.enabled && x.apiType === 'openai' && modelKey(x.id);
    });
    if (rest.length) setDefault({ id: rest[0].id, silent: true });
    else {
      const sec = store.getSecrets();
      if (sec.llm && sec.llm.providers && sec.llm.providers[m.provider]) delete sec.llm.providers[m.provider];
      if (sec.llm) sec.llm.provider = '';
      store.setSecrets(sec);
    }
  }
  audit('model.remove', m.id, m.name);
  return { ok: true, models: modelRows() };
}
async function testModel(p) {
  const s = ensure();
  const m = findModel(s, p.id);
  if (!m) return { ok: false, error: '模型连接不存在' };
  if (!allowTest('model:' + m.id)) return { ok: false, error: '测试过于频繁，请 3 秒后再试' };
  const key = String(p.apiKey || '').trim() || modelKey(m.id);
  if (!key) return { ok: false, error: '请先填写 API Key' };
  const def = providerByKey(m.provider) || {};
  const t0 = Date.now();
  const headers = Object.assign({ 'Content-Type': 'application/json' }, authHeaders(m.apiType, key));
  const base = String(m.endpoint || '').replace(/\/+$/, '');
  const requestUrl = m.apiType === 'anthropic' ? base + '/messages'
    : m.apiType === 'gemini' ? base + '/models/' + encodeURIComponent(m.model) + ':generateContent'
    : base + '/chat/completions';
  let res;
  if (m.apiType === 'anthropic') {
    res = await request('POST', requestUrl, headers,
      { model: m.model, max_tokens: 8, messages: [{ role: 'user', content: 'ping' }] }, m.timeout);
  } else if (m.apiType === 'gemini') {
    res = await request('POST', requestUrl + '?key=' + encodeURIComponent(key), { 'Content-Type': 'application/json' },
      { contents: [{ parts: [{ text: 'ping' }] }], generationConfig: { maxOutputTokens: 8 } }, m.timeout);
  } else {
    res = await request('POST', requestUrl, headers,
      { model: m.model, messages: [{ role: 'user', content: 'ping' }], max_tokens: 8, stream: false }, m.timeout);
  }
  const ms = Date.now() - t0;
  let actualModel = null, usage = null;
  if (res.ok) {
    const j = res.json || {};
    actualModel = j.model || m.model;
    usage = j.usage || (j.usageMetadata ? { prompt_tokens: j.usageMetadata.promptTokenCount,
      completion_tokens: j.usageMetadata.candidatesTokenCount, total_tokens: j.usageMetadata.totalTokenCount } : null);
  }
  /* 失败原因翻译成「下一步该做什么」，而不是把原始 JSON 丢给用户 */
  const err = res.ok ? null : (res.status ? MErr.explain(res.status, res.raw || res.text, def.name)
    : MErr.explainNetwork(res.error, ms));
  let status = 'failed', statusLabel = '连接失败';
  if (res.ok) { status = 'available'; statusLabel = '可用'; }
  else if (err.code === 'unauthorized') { status = 'unauthorized'; statusLabel = 'Key 无效'; }
  else if (err.code === 'no_balance' || err.code === 'rate_limit') { status = 'quota'; statusLabel = '余额/额度不足'; }
  m.status = m.enabled === false ? 'paused' : status;
  m.statusLabel = m.enabled === false ? '暂停使用' : statusLabel;
  m.lastTestAt = now();
  m.lastTestOk = !!res.ok;
  m.lastTestMs = ms;
  m.lastStatus = res.status || null;
  m.lastError = err ? String(err.message).slice(0, 400) : '';
  m.lastErrorShort = err ? err.short : '';
  m.lastRequestUrl = requestUrl;
  m.lastActualModel = actualModel;
  if (res.ok) m.lastSuccessAt = now();
  store.save(s);
  recordUsage('model', m.id, usage, res.ok, 'test', {
    actor: p.actor || '', provider: m.provider, model: m.model, source: '模型测试',
    tokens: usage ? (Number(usage.total_tokens) || ((Number(usage.prompt_tokens) || 0) + (Number(usage.completion_tokens) || 0))) : 0,
    durationMs: ms, error: err ? String(err.short || err.message || '').slice(0, 200) : ''
  });
  audit('model.test', m.id, (res.ok ? '成功' : '失败') + ' · ' + ms + 'ms');
  return { ok: !!res.ok, status: res.status || null, model: actualModel, ms: ms,
    requestUrl: requestUrl, lastSuccessAt: m.lastSuccessAt || null,
    errorCode: err ? err.code : '', reason: err ? err.short : '',
    error: err ? err.message : '', hint: err ? err.message : '',
    lastError: m.lastError,
    message: res.ok ? '真实调用成功：' + actualModel + '（' + ms + 'ms）' : '连接失败：' + err.short + ' — ' + err.message };
}
async function fetchModels(p) {
  const pk = String(p.id || '');
  const s = ensure();
  const m = findModel(s, pk);
  if (!m) return { ok: false, error: '模型连接不存在' };
  if (m.apiType !== 'openai') return { ok: false, error: '该 API 类型不提供标准 /models 列表接口' };
  const key = String(p.apiKey || '').trim() || modelKey(m.id);
  if (!key) return { ok: false, error: '请先填写 API Key' };
  const endpoint = String(p.endpoint || m.endpoint).replace(/\/+$/, '');
  const res = await request('GET', endpoint + '/models', authHeaders('openai', key), null, 15000);
  if (!res.ok) return { ok: false, error: 'HTTP ' + res.status + '：' + res.text };
  const list = ((res.json && res.json.data) || []).map(function (x) { return x && x.id; }).filter(Boolean);
  return { ok: true, models: list };
}
function recordUsage(type, refId, usage, ok, kind, meta) {
  const s = ensure();
  s.connectorUsageLogs = s.connectorUsageLogs || [];
  const row = { id: id('cus'), at: now(), type: type, refId: refId, kind: kind || 'call',
    ok: !!ok, usage: usage || null };
  /* 附带信息：使用人 / Agent / 模型 / 耗时 / 失败原因，供 AI 工作日志展示 */
  if (meta && typeof meta === 'object') {
    ['actor', 'agentId', 'provider', 'model', 'source', 'tokens', 'durationMs', 'error'].forEach(function (k) {
      if (meta[k] !== undefined && meta[k] !== null && meta[k] !== '') row[k] = meta[k];
    });
  }
  s.connectorUsageLogs.unshift(row);
  if (s.connectorUsageLogs.length > 500) s.connectorUsageLogs = s.connectorUsageLogs.slice(0, 500);
  store.save(s);
}

/* ---------- 余额快照 ---------- */
function latestBalance(refId) {
  const s = ensure();
  s.mcpQuotaSnapshots = s.mcpQuotaSnapshots || [];
  return s.mcpQuotaSnapshots.find(function (x) { return x.refId === refId; }) || null;
}
function putBalance(refId, data, source) {
  const s = ensure();
  s.mcpQuotaSnapshots = s.mcpQuotaSnapshots.filter(function (x) { return x.refId !== refId; });
  const row = { id: id('cbal'), refId: refId, at: now(), source: source || 'official', data: data };
  s.mcpQuotaSnapshots.unshift(row);
  if (s.mcpQuotaSnapshots.length > 80) s.mcpQuotaSnapshots = s.mcpQuotaSnapshots.slice(0, 80);
  store.save(s);
  return row;
}
async function modelBalance(p) {
  const s = ensure();
  const m = findModel(s, p && p.id);
  if (!m) return { ok: false, error: '模型连接不存在' };
  const def = providerByKey(m.provider) || {};
  const mode = (def.balance && def.balance.mode) || 'unsupported';
  const cached = latestBalance(m.id);
  if (mode === 'unsupported') {
    return { ok: true, mode: 'unsupported', label: '余额暂不支持自动查询',
      billingUrl: (def.balance && def.balance.url) || '', budget: m.budget || null,
      note: '该供应商未提供可用的余额查询接口或当前凭证无权限。可在下方设置内部预算，用真实调用记录统计用量。' };
  }
  const key = modelKey(m.id);
  if (!key) return { ok: false, error: '请先配置 API Key' };
  if (cached && Date.now() - new Date(cached.at).getTime() < 10 * 60 * 1000 && !p.force) {
    return { ok: true, mode: mode, label: '上次查询值', at: cached.at, data: cached.data, cached: true };
  }
  if (!allowTest('balance:' + m.id, 8000)) return { ok: false, error: '余额查询过于频繁，请稍后再试' };
  const res = await request('GET', def.balance.url, authHeaders('openai', key), null, 12000);
  let data = null;
  if (res.ok) {
    const j = res.json || {};
    if (m.provider === 'deepseek') {
      const b = Array.isArray(j.balance) ? j.balance[0] : (j.balance || {});
      data = { available: !!j.is_available, currency: b.currency || 'CNY',
        cashBalance: b.cash_balance === undefined ? null : Number(b.cash_balance),
        remaining: b.remaining_balance === undefined ? null : Number(b.remaining_balance),
        rawKeys: Object.keys(j) };
    } else if (m.provider === 'openai') {
      data = { currency: 'USD', granted: j.total_granted === undefined ? null : Number(j.total_granted),
        used: j.total_used === undefined ? null : Number(j.total_used),
        remaining: j.total_available === undefined ? null : Number(j.total_available),
        rawKeys: Object.keys(j) };
    } else data = { raw: j };
  }
  const row = res.ok ? putBalance(m.id, data, 'official') : null;
  if (res.ok) audit('balance.query', m.id, '成功 · ' + def.name);
  return res.ok
    ? { ok: true, mode: mode, label: '官方接口查询', at: row.at, data: data }
    : { ok: false, mode: mode, status: res.status || null,
      error: (res.status === 401 || res.status === 403)
        ? '当前凭证不具备账单查询权限（HTTP ' + res.status + '）。模型可用不代表余额接口可用。'
        : (res.error || ('HTTP ' + res.status + '：' + res.text)),
      billingUrl: def.balance.url };
}

/* ---------- MCP ---------- */
function mcpRows() {
  const s = seed();
  return s.mcpServers.map(function (x) {
    const sec = mcpSecret(x.id);
    const tools = s.mcpTools.filter(function (t) { return t.serverId === x.id; });
    const snap = latestBalance(x.id);
    const grants = s.connectorGrants.filter(function (g) { return g.resourceType === 'mcp' && g.resourceId === x.id && g.enabled; });
    return Object.assign({}, x, {
      hasToken: !!sec.token, maskedToken: x.maskedToken || mask(sec.token),
      toolCount: tools.length, lastToolAt: tools[0] ? tools[0].discoveredAt : null,
      quota: snap || null, quotaAt: snap ? snap.at : null,
      grantCount: grants.length
    });
  });
}
function findMcp(s, pk) {
  const k = String(pk || '');
  return s.mcpServers.find(function (m) { return m.id === k; }) || null;
}
function saveMcp(p) {
  const s = seed();
  const pk = String(p.id || '');
  const old = pk ? findMcp(s, pk) : null;
  if (pk && !old) return { ok: false, error: 'MCP 服务器不存在' };
  const name = String(p.name || '').trim();
  const endpoint = String(p.endpoint || '').trim();
  if (!name) return { ok: false, error: '请填写 MCP 名称' };
  if (!endpoint || !/^https?:\/\//i.test(endpoint)) return { ok: false, error: 'Server URL 必须以 http(s):// 开头' };
  const transport = String(p.transport || 'streamable-http');
  if (['streamable-http', 'sse'].indexOf(transport) < 0) return { ok: false, error: '暂不支持该传输协议' };
  if (transport === 'sse') return { ok: false, error: '当前运行环境通过 Streamable HTTP 连接；SSE 仅兼容已部署的既有服务，不能新建' };
  const auth = String(p.auth || 'none');
  if (['none', 'bearer', 'api-key', 'oauth'].indexOf(auth) < 0) return { ok: false, error: '未知认证方式' };
  const timeout = Number(p.timeout);
  if (!isFinite(timeout) || timeout < 1000 || timeout > 120000) return { ok: false, error: '超时需为 1000–120000 毫秒' };
  const dailyLimit = Number(p.dailyLimit === undefined || p.dailyLimit === '' ? 0 : p.dailyLimit);
  const perTaskLimit = Number(p.perTaskLimit === undefined || p.perTaskLimit === '' ? 0 : p.perTaskLimit);
  const minBalance = Number(p.minBalance === undefined || p.minBalance === '' ? 0 : p.minBalance);
  [['每日调用上限', dailyLimit], ['单次任务上限', perTaskLimit], ['最低余额提醒', minBalance]].forEach(function (x) {
    if (!isFinite(x[1]) || x[1] < 0) return;
  });
  if (!isFinite(dailyLimit) || dailyLimit < 0 || !isFinite(perTaskLimit) || perTaskLimit < 0 || !isFinite(minBalance) || minBalance < 0)
    return { ok: false, error: '配额保护数值必须为非负数' };
  const nextId = old ? old.id : id('mcp');
  const row = Object.assign({}, old || {}, {
    id: nextId, name: name.slice(0, 60), endpoint: endpoint, transport: transport, auth: auth,
    enabled: p.enabled === undefined ? (old ? old.enabled : true) : !!p.enabled,
    timeout: timeout, quotaTool: String(p.quotaTool || (old && old.quotaTool) || '').slice(0, 80),
    dailyLimit: dailyLimit, perTaskLimit: perTaskLimit, minBalance: minBalance,
    autoStop: !!p.autoStop, manageUrl: String(p.manageUrl || (old && old.manageUrl) || '').slice(0, 300),
    updatedAt: now()
  });
  if (!old) { row.createdAt = now(); row.status = 'untested'; row.statusLabel = '未测试'; }
  const all = secretRoot();
  const cur = all.connectors.mcp[nextId] || {};
  const token = String(p.token || '').trim();
  const headers = String(p.headers || '').trim();
  all.connectors.mcp[nextId] = { token: token ? vault.seal(token) : cur.token || '',
    headers: headers ? vault.seal(headers) : cur.headers || '' };
  /* 西柚是主流程（巡检/额度/采集）实际使用的 MCP：连接器保存后同步镜像到
     sec.xiyou.token，让只读老字段的调用方也能看到同一个 Token。 */
  if (nextId === 'mcp-xiyou' && token) {
    all.xiyou = Object.assign({}, all.xiyou, { token: vault.seal(token) });
  }
  saveSecretRoot(all);
  row.maskedToken = mask(token || mcpSecret(nextId).token);
  row.version = version('mcp', nextId, row);
  s.mcpServers = s.mcpServers.filter(function (m) { return m.id !== nextId; });
  s.mcpServers.push(row);
  store.save(s);
  if (old && old.endpoint !== endpoint) { s.mcpTools = s.mcpTools.filter(function (t) { return t.serverId !== nextId; }); store.save(s); }
  audit(old ? 'mcp.update' : 'mcp.create', nextId, name + ' / ' + endpoint);
  return { ok: true, id: nextId, mcps: mcpRows() };
}
function removeMcp(p) {
  const s = ensure();
  const m = findMcp(s, p.id);
  if (!m) return { ok: false, error: 'MCP 服务器不存在' };
  const grants = s.connectorGrants.filter(function (g) { return g.resourceType === 'mcp' && g.resourceId === m.id && g.enabled; });
  if (grants.length && !p.force) return { ok: false, code: 'IN_USE', error: '该 MCP 已授权给 ' + grants.length + ' 个 Agent，删除前请撤销授权或强制删除。' };
  s.mcpServers = s.mcpServers.filter(function (x) { return x.id !== m.id; });
  s.mcpTools = s.mcpTools.filter(function (t) { return t.serverId !== m.id; });
  s.connectorGrants = s.connectorGrants.filter(function (g) { return !(g.resourceType === 'mcp' && g.resourceId === m.id); });
  store.save(s);
  const all = secretRoot(); delete all.connectors.mcp[m.id]; saveSecretRoot(all);
  audit('mcp.remove', m.id, m.name);
  return { ok: true, mcps: mcpRows() };
}
function mcpHeaders(row) {
  const sec = mcpSecret(row.id);
  const h = { 'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream' };
  if (sec.token && row.auth !== 'none') h.Authorization = 'Bearer ' + sec.token;
  if (row.auth === 'api-key' && sec.token) h['X-API-Key'] = sec.token;
  if (sec.headers) {
    try { Object.assign(h, JSON.parse(sec.headers)); }
    catch (e) { /* 非法自定义 Headers 在测试时报错 */ }
  }
  return h;
}
let seq = 0;
function parseRpc(text) {
  const lines = String(text || '').split('\n').filter(function (l) { return l.indexOf('data:') === 0; });
  const body = lines.length ? lines.map(function (l) { return l.slice(5).trim(); }).join('') : String(text || '');
  try { return JSON.parse(body); } catch (e) { return { error: { message: '返回不是合法 JSON-RPC：' + String(text).slice(0, 120) } }; }
}
function rpcFrom(res) {
  return parseRpc(res.json ? JSON.stringify(res.json) : (res.raw || res.text));
}
async function mcpRpc(row, method, params, sessionId) {
  const headers = mcpHeaders(row);
  if (sessionId) headers['Mcp-Session-Id'] = sessionId;
  const res = await request('POST', row.endpoint, headers, { jsonrpc: '2.0', id: ++seq, method: method, params: params || {} }, row.timeout);
  if (!res.ok) throw new Error('HTTP ' + res.status + '：' + res.text);
  const j = rpcFrom(res);
  if (j.error) throw new Error(j.error.message || 'MCP 返回错误');
  return { json: j, sessionId: res.headers['mcp-session-id'] || sessionId || null };
}
function riskOf(t) {
  const a = t.annotations || {};
  if (a.readOnlyHint === true) return 'read';
  if (a.destructiveHint === true || a.openWorldHint === true) return 'write';
  return 'unknown';
}
async function testMcp(p) {
  const s = ensure();
  const m = findMcp(s, p.id);
  if (!m) return { ok: false, error: 'MCP 服务器不存在' };
  if (!allowTest('mcp:' + m.id)) return { ok: false, error: '测试过于频繁，请稍后再试' };
  const t0 = Date.now();
  let init, list, sessionId = null;
  try {
    init = await mcpRpc(m, 'initialize', { protocolVersion: '2024-11-05', capabilities: {},
      clientInfo: { name: 'amazon-ops-workbench', version: '1.0' } });
    sessionId = init.sessionId;
    await mcpRpc(m, 'notifications/initialized', {}, sessionId).catch(function () {});
    list = await mcpRpc(m, 'tools/list', {}, sessionId);
  } catch (e) {
    m.status = 'failed'; m.statusLabel = '连接失败'; m.lastTestAt = now(); m.lastTestOk = false;
    m.lastError = String(e.message).slice(0, 300);
    store.save(s);
    audit('mcp.test', m.id, '失败：' + e.message);
    return { ok: false, error: e.message, message: 'MCP 连接失败：' + e.message };
  }
  const tools = Array.isArray(list.json.result && list.json.result.tools) ? list.json.result.tools : [];
  const at = now();
  s.mcpTools = s.mcpTools.filter(function (t) { return t.serverId !== m.id; });
  tools.forEach(function (t) {
    s.mcpTools.unshift({ id: id('mtool'), serverId: m.id, name: String(t.name || '').slice(0, 100),
      description: String(t.description || '').slice(0, 2000), inputSchema: t.inputSchema || null,
      annotations: t.annotations || null, risk: riskOf(t), discoveredAt: at, lastCall: null });
  });
  m.status = 'available'; m.statusLabel = '可用'; m.lastTestAt = at; m.lastTestOk = true;
  m.lastError = ''; m.lastToolAt = at; m.protocolVersion = (init.json.result && init.json.result.protocolVersion) || null;
  m.serverInfo = (init.json.result && init.json.result.serverInfo) || null;
  store.save(s);
  audit('mcp.test', m.id, '成功 · ' + tools.length + ' 个工具 · ' + (Date.now() - t0) + 'ms');
  return { ok: true, tools: tools.length, ms: Date.now() - t0, protocolVersion: m.protocolVersion,
    serverInfo: m.serverInfo, message: 'MCP 初始化成功，发现 ' + tools.length + ' 个真实工具' };
}
function mcpToolList(p) {
  const s = seed();
  const idNext = String(p && p.id || '');
  const tools = s.mcpTools.filter(function (t) { return !idNext || t.serverId === idNext; });
  return { ok: true, tools: tools, note: '工具清单来自真实的 MCP tools/list 返回；「服务器已连接」不代表每个工具都已执行验证。' };
}
async function mcpQuota(p) {
  const s = ensure();
  const m = findMcp(s, p && p.id);
  if (!m) return { ok: false, error: 'MCP 服务器不存在' };
  const cached = latestBalance(m.id);
  const force = !!(p && p.force);
  if (cached && Date.now() - new Date(cached.at).getTime() < 15 * 60 * 1000 && !force) {
    return { ok: true, mode: cached.source, label: '上次查询值', at: cached.at, data: cached.data, cached: true };
  }
  /* 西柚专用额度工具：走已验证的免费接口 */
  if (m.id === 'mcp-xiyou' && mcp.token()) {
    if (!allowTest('quota:' + m.id, 8000)) return { ok: false, error: '额度查询过于频繁，请稍后再试' };
    try {
      const raw = await mcp.getQuota();
      const d = raw || {};
      const mo = d.monthly || {}, wk = d.weekly || {};
      const data = { planName: d.planName || d.planId || '—', accountStatus: d.accountStatus || '—',
        limit: mo.limit === undefined ? null : mo.limit, used: mo.used === undefined ? null : mo.used,
        remaining: mo.remaining === undefined ? null : mo.remaining, resetTime: mo.resetTime || null,
        weeklyLimit: wk.limit === undefined ? null : wk.limit, weeklyUsed: wk.used === undefined ? null : wk.used,
        weeklyRemaining: wk.remaining === undefined ? null : wk.remaining,
        totalAvailable: d.totalAvailable === undefined ? null : d.totalAvailable,
        maxSingleCall: d.maxSingleCall === undefined ? null : d.maxSingleCall,
        unit: 'credits', source: 'get_account_credit_quota' };
      const row = putBalance(m.id, data, 'quota-tool');
      audit('mcp.quota', m.id, '成功 · get_account_credit_quota');
      return { ok: true, mode: 'quota-tool', label: 'MCP 官方额度工具', at: row.at, data: data };
    } catch (e) {
      return { ok: false, error: '额度查询失败：' + e.message };
    }
  }
  /* 其他 MCP：只有用户显式配置了白名单工具且工具已被发现，才调用 */
  const toolName = String(m.quotaTool || '').trim();
  const tool = s.mcpTools.find(function (t) { return t.serverId === m.id && t.name === toolName; });
  if (!tool) {
    return { ok: true, mode: 'unsupported', label: '该 MCP 暂不支持余额查询',
      data: null, manageUrl: m.manageUrl || '',
      note: '未发现已授权的白名单额度工具，也没有官方余额 API。不会编造任何余额数字。' };
  }
  if (tool.risk !== 'read') return { ok: true, mode: 'unsupported', label: '额度工具未通过只读安全审核',
    note: '该工具未标注 readOnlyHint，为避免产生费用或副作用，不会自动调用。' };
  try {
    const r = await mcpRpc(m, 'tools/call', { name: toolName, arguments: {} }, null);
    const c = r.json.result && r.json.result.content;
    const text = c && c[0] && c[0].text;
    const j = text ? JSON.parse(text) : null;
    if (!j) return { ok: false, error: '额度工具返回为空' };
    const data = { raw: j, source: toolName, unit: j.unit || '' };
    const row = putBalance(m.id, data, 'quota-tool');
    tool.lastCall = { at: now(), ok: true, note: '额度查询（只读）' };
    store.save(s);
    return { ok: true, mode: 'quota-tool', label: 'MCP 额度工具', at: row.at, data: data };
  } catch (e) { return { ok: false, error: '额度工具调用失败：' + e.message }; }
}

/* ---------- 办公软件：复用 office-connect 的真实实现 ---------- */
function officeView() {
  const st = office.status();
  const msgs = office.messageList();
  return { ok: true, platforms: st.platforms.map(function (p) {
    const last = (msgs.rows || []).find(function (x) { return x.connectionKey === p.key; });
    return { key: p.key, name: p.name, color: p.color, short: p.short,
      connected: p.connected, mode: p.mode, modeName: p.modeName, scope: p.scope,
      target: p.target, lastTestAt: p.lastTestAt, connectedAt: p.connectedAt, lastError: p.lastError,
      hasSecret: p.hasSecret, hasWebhook: p.hasWebhook, savedConfig: p.savedConfig, note: p.note,
      savedAt: p.savedAt, webhookMasked: p.webhookMasked, appMasked: p.appMasked,
      example: p.example, steps: p.steps, security: p.security, openUrl: p.openUrl,
      keywordMasked: p.keywordMasked, receiveIdType: p.receiveIdType, receiveIdMasked: p.receiveIdMasked,
      lastPush: last ? { at: last.at, ok: last.ok, status: last.status, kind: last.kind, error: last.error } : null };
  }), messages: msgs, connectedCount: st.connectedCount,
    capabilities: st.capabilities };
}

/* ---------- 健康检测：不发送业务消息、不执行收费工具 ---------- */
async function health() {
  const s = seed();
  const items = [];
  const active = s.modelInstances.find(function (m) { return m.isDefault && m.enabled; }) || s.modelInstances.find(function (m) { return m.enabled; });
  if (!active) items.push({ key: 'model', name: '默认 AI 模型', status: 'untested', detail: '未配置任何启用的模型' });
  else if (!modelKey(active.id)) items.push({ key: 'model', name: '默认 AI 模型', status: 'untested', detail: active.name + ' 尚未配置 API Key' });
  else if (active.status === 'available' && active.lastSuccessAt) items.push({ key: 'model', name: '默认 AI 模型',
    status: 'normal', detail: active.name + ' 上次真实调用成功：' + active.lastSuccessAt });
  else {
    /* 只查模型列表（免费），不做文本生成，避免收费 */
    const key = modelKey(active.id);
    const r = active.apiType === 'openai' && allowTest('health:' + active.id, 60000)
      ? await request('GET', active.endpoint.replace(/\/+$/, '') + '/models', authHeaders('openai', key), null, 10000)
      : { ok: false, status: 0, text: '跳过自动付费检测' };
    const ex = (!r.ok && r.status) ? MErr.explain(r.status, r.raw || r.text, (providerByKey(active.provider) || {}).name) : null;
    items.push({ key: 'model', name: '默认 AI 模型',
      status: r.ok ? 'normal' : ex && ex.code === 'unauthorized' ? 'unauthorized'
        : ex && (ex.code === 'no_balance' || ex.code === 'rate_limit') ? 'quota'
        : (active.status === 'quota' ? 'quota' : 'untested'),
      detail: r.ok ? active.name + ' 模型列表接口可访问（未产生生成费用）'
        : (ex ? ex.message : '未执行自动文本测试（避免收费），请点击模型「测试连接」人工验证') });
  }
  s.mcpServers.filter(function (m) { return m.enabled; }).forEach(function (m) {
    if (!m.lastTestOk) items.push({ key: 'mcp', name: 'MCP · ' + m.name, status: m.status === 'quota' ? 'quota' : 'untested',
      detail: m.lastError || '尚未完成真实初始化与工具发现，请点击「测试连接」' });
    else items.push({ key: 'mcp', name: 'MCP · ' + m.name, status: 'normal',
      detail: '初始化成功，发现 ' + s.mcpTools.filter(function (t) { return t.serverId === m.id; }).length + ' 个工具；工具执行需单独验证' });
    if (m.dailyLimit > 0) {
      const used = (s.connectorUsageLogs || []).filter(function (u) { return u.refId === m.id && String(u.at).slice(0, 10) === now().slice(0, 10); }).length;
      if (used >= m.dailyLimit) items.push({ key: 'quota', name: m.name + ' 每日调用上限', status: 'quota', detail: '今日已调用 ' + used + ' 次，达到上限 ' + m.dailyLimit });
    }
  });
  const ov = officeView();
  ov.platforms.forEach(function (p) {
    if (!p.savedConfig) items.push({ key: 'office', name: '办公软件 · ' + p.name, status: 'untested', detail: '未保存配置' });
    else if (p.connected) items.push({ key: 'office', name: '办公软件 · ' + p.name, status: 'normal', detail: '真实测试推送成功' + (p.lastPush ? '，最近推送 ' + p.lastPush.at : '') });
    else items.push({ key: 'office', name: '办公软件 · ' + p.name, status: 'needs-test', detail: '已保存配置，需要人工点击「发送测试消息」验证' });
  });
  items.push({ key: 'balance', name: '余额 / 配额可查询性', status: 'untested',
    detail: '余额查询需要对应凭证权限；健康检测不会自动执行余额接口，请点击各连接上的「查询余额」' });
  const rank = { normal: 0, untested: 1, 'needs-test': 2, quota: 3, unauthorized: 4, expired: 4, failed: 5 };
  const overall = items.reduce(function (a, x) { return (rank[x.status] || 1) > (rank[a] || 1) ? x.status : a; }, 'normal');
  const row = { id: id('chealth'), at: now(), overall: overall, items: items };
  s.connectorHealthChecks.unshift(row);
  if (s.connectorHealthChecks.length > 60) s.connectorHealthChecks = s.connectorHealthChecks.slice(0, 60);
  store.save(s);
  audit('health.check', '', '结果：' + overall);
  return { ok: true, check: row, checks: s.connectorHealthChecks.slice(0, 10) };
}

/* ---------- 统一视图 / 资源注册 ---------- */
function view() {
  const s = seed();
  const models = modelRows();
  const mcps = mcpRows();
  const ov = officeView();
  const last = s.connectorHealthChecks[0] || null;
  const enabledModels = models.filter(function (m) { return m.enabled && m.configured; });
  const availableModels = enabledModels.filter(function (m) { return m.status === 'available'; });
  const availableMcps = mcps.filter(function (m) { return m.enabled && m.lastTestOk; });
  return {
    ok: true, title: '模型连接器配置',
    subtitle: '连接大模型、MCP 服务器与办公软件，为 AI Agent 提供统一能力。',
    stats: {
      model: { total: models.length, available: availableModels.length,
        abnormal: enabledModels.filter(function (m) { return ['failed', 'unauthorized', 'quota', 'expired'].indexOf(m.status) >= 0; }).length },
      mcp: { total: mcps.length, connected: availableMcps.length,
        tools: s.mcpTools.length },
      office: { connected: ov.connectedCount, failed: ov.platforms.filter(function (p) { return p.lastError; }).length,
        lastPush: (ov.messages.rows || [])[0] || null }
    },
    models: models, mcps: mcps, office: ov,
    health: last, guides: guides.view(),
    providers: MODEL_PROVIDERS.map(function (p) { return { key: p.key, name: p.name, endpoint: p.endpoint,
      apiType: p.apiType, models: p.models, keyHint: p.keyHint, balanceMode: p.balance.mode,
      official: p.official, custom: !!p.custom }; }),
    purposes: PURPOSES,
    audit: s.connectorAuditLogs.slice(0, 40),
    grants: s.connectorGrants.slice(0, 80),
    note: '所有状态来自真实配置与真实调用；未配置、未测试或不支持的能力都会如实标注。'
  };
}
function usage(p) {
  const s = ensure();
  const refId = String((p && p.refId) || '');
  const rows = (s.connectorUsageLogs || []).filter(function (x) { return !refId || x.refId === refId; });
  return { ok: true, rows: rows.slice(0, 100),
    note: '使用记录来自真实调用返回的 usage 字段；没有返回用量数据的接口会显示为空。' };
}
function resources() {
  const s = seed();
  const out = { ok: true, models: [], tools: [], channels: [], note: '只暴露已配置且通过测试的资源；默认不授权给任何 Agent。' };
  modelRows().forEach(function (m) {
    if (m.enabled && m.configured && m.status === 'available') out.models.push({
      id: m.id, name: m.name, provider: m.provider, model: m.model, purposes: m.purposes,
      capabilities: m.purposes, status: m.status, isDefault: m.isDefault });
  });
  s.mcpTools.forEach(function (t) {
    const srv = s.mcpServers.find(function (x) { return x.id === t.serverId && x.enabled && x.lastTestOk; });
    if (srv) out.tools.push({ id: t.id, serverId: srv.id, serverName: srv.name, name: t.name,
      description: t.description, inputSchema: t.inputSchema, risk: t.risk, status: 'discovered' });
  });
  officeView().platforms.forEach(function (p) {
    if (p.connected) out.channels.push({ id: 'office-' + p.key, name: p.name, mode: p.mode, status: 'connected' });
  });
  out.grants = (s.connectorGrants || []).filter(function (g) { return g.enabled; });
  return out;
}
function grant(p) {
  const s = ensure();
  const resourceType = String(p.resourceType || '');
  const resourceId = String(p.resourceId || '');
  const agentKey = String(p.agentKey || '').trim();
  if (['model', 'mcp', 'tool', 'channel'].indexOf(resourceType) < 0) return { ok: false, error: '资源类型无效' };
  if (!resourceId || !agentKey) return { ok: false, error: '请填写资源与 Agent' };
  const exists = resourceType === 'model' ? findModel(s, resourceId)
    : resourceType === 'mcp' ? findMcp(s, resourceId)
    : resourceType === 'tool' ? s.mcpTools.find(function (t) { return t.id === resourceId; })
    : officeView().platforms.find(function (x) { return 'office-' + x.key === resourceId; });
  if (!exists) return { ok: false, error: '资源不存在或不可用' };
  s.connectorGrants = s.connectorGrants.filter(function (g) { return !(g.resourceType === resourceType && g.resourceId === resourceId && g.agentKey === agentKey); });
  if (p.enabled !== false) s.connectorGrants.unshift({ id: id('cgrt'), resourceType: resourceType, resourceId: resourceId,
    agentKey: agentKey, permissions: Array.isArray(p.permissions) ? p.permissions : [], enabled: true, at: now() });
  store.save(s);
  audit('grant.' + (p.enabled === false ? 'remove' : 'add'), resourceId, agentKey + ' / ' + resourceType);
  return { ok: true, grants: s.connectorGrants };
}

module.exports = {
  MODEL_PROVIDERS, PURPOSES, view, resources, grant, seed,
  saveModel, setDefault, toggleModel, removeModel, testModel, fetchModels, modelBalance,
  saveMcp, removeMcp, testMcp, mcpToolList, mcpQuota, mcpRows, modelRows, modelRuntime,
  officeView, office, health, guides, usage, request, mask, vault, latestBalance
};
