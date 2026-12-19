/* MCP 多服务商总线
 *
 * 为什么单独写一个而不改 mcp.js：
 *   mcp.js 是为西柚硬编码的（端点、Bearer token、user_task 都在里面），
 *   直接改它会影响 Listing 巡检等已有功能。这里做一层通用总线，
 *   新服务商接进来，老的不动。
 *
 * 卖家精灵 MCP 官方配置（已核对 open.sellersprite.com/mcp/49）：
 *   url:       https://mcp.sellersprite.com/mcp?secret-key=<密钥>
 *   transport: http（Streamable HTTP）
 *   认证：密钥放在 query 参数 secret-key，不是 Bearer header
 *
 * 安全：密钥只存在服务端，前端只看到脱敏值；日志里也不打印完整 URL。
 */
'use strict';
const https = require('https');
const store = require('./store');
const U = require('./util');

/* 服务商定义 */
const PROVIDERS = {
  sellersprite: {
    key: 'sellersprite',
    name: '卖家精灵',
    endpoint: 'https://mcp.sellersprite.com/mcp',
    auth: 'query',              /* 密钥放 query: ?secret-key=xxx */
    authParam: 'secret-key',
    license: '⚠ 官方规定 MCP 仅授权个人使用，不可集成到企业内部系统或供多人共享。企业正式使用请走 API。',
    personalOnly: true,
    docs: 'https://open.sellersprite.com/mcp',
    /* 选品最常用的工具（官方 45 个工具里的核心子集） */
    coreTools: [
      'product_research', 'asin_detail', 'asin_competitor', 'asin_sales_trend',
      'keepa_info', 'asin_coupon_trend', 'keyword_research', 'keyword_miner',
      'market_research', 'market_brand_concentration', 'market_product_demand_trend',
      'review', 'traffic_source', 'trademark_list'
    ]
  },
  xiyou: {
    key: 'xiyou',
    name: '西柚洞察',
    endpoint: 'https://mcp.xydc.com/mcp',
    auth: 'bearer',
    license: '复用现有西柚连接器',
    personalOnly: false,
    docs: 'https://openapi-doc.xiyouzhaoci.com/',
    coreTools: []
  }
};

function arr(x) { return Array.isArray(x) ? x : []; }

/* ---------------- 配置读写 ---------------- */
function settingsOf(key) {
  const s = store.load();
  s.mcpProviders = s.mcpProviders || {};
  return s.mcpProviders[key] || {};
}

function saveSettings(key, p) {
  if (!PROVIDERS[key]) return { ok: false, error: '未知 MCP 服务商：' + key };
  const s = store.load();
  s.mcpProviders = s.mcpProviders || {};
  const cur = s.mcpProviders[key] || {};
  const next = Object.assign({}, cur);

  if (p.secretKey === '__clear__') next.secretKey = '';
  else if (typeof p.secretKey === 'string' && p.secretKey.trim()) next.secretKey = p.secretKey.trim();
  if (typeof p.endpoint === 'string' && p.endpoint.trim()) next.endpoint = p.endpoint.trim();
  if (p.enabled !== undefined) next.enabled = !!p.enabled;

  if (next.endpoint && !/^https:\/\//i.test(next.endpoint)) {
    return { ok: false, error: 'MCP 地址必须以 https:// 开头' };
  }
  next.updatedAt = new Date().toISOString();
  s.mcpProviders[key] = next;
  store.save(s);
  return { ok: true, status: status(key) };
}

function mask(v) {
  const s = String(v || '');
  if (!s) return '';
  if (s.length <= 8) return '••••';
  return s.slice(0, 3) + '••••' + s.slice(-4);
}

function status(key) {
  const def = PROVIDERS[key];
  if (!def) return { ok: false, error: '未知 MCP 服务商' };
  const cfg = settingsOf(key);
  const secret = cfg.secretKey || '';
  return {
    ok: true,
    key: key,
    name: def.name,
    endpoint: cfg.endpoint || def.endpoint,
    ready: !!secret && cfg.enabled !== false,
    hasSecret: !!secret,
    masked: secret ? mask(secret) : '',
    auth: def.auth,
    license: def.license,
    personalOnly: def.personalOnly,
    docs: def.docs,
    hint: def.auth === 'query'
      ? '粘贴「我的密钥」页面的密钥即可，系统会自动拼成官方要求的地址'
      : '填写 Bearer Token',
    toolCount: arr(cfg.tools).length,
    lastTest: cfg.lastTest || null,
    updatedAt: cfg.updatedAt || null
  };
}

function allStatus() {
  return { ok: true, providers: Object.keys(PROVIDERS).map(function (k) { return status(k); }) };
}

/* ---------------- 传输 ---------------- */
function buildUrl(key) {
  const def = PROVIDERS[key];
  const cfg = settingsOf(key);
  const base = cfg.endpoint || def.endpoint;
  const secret = cfg.secretKey || '';
  if (def.auth === 'query') {
    /* 官方要求密钥在 query 上；如果用户直接把整条 URL 粘进来，也兼容 */
    if (/[?&]secret-key=/i.test(base)) return base;
    const sep = base.indexOf('?') >= 0 ? '&' : '?';
    return base + sep + def.authParam + '=' + encodeURIComponent(secret);
  }
  return base;
}

function safeUrl(url) {
  /* 日志/报错里不能出现密钥 */
  return String(url || '').replace(/(secret-key=)[^&]+/i, '$1***');
}

function post(key, body, timeoutMs) {
  return new Promise(function (resolve, reject) {
    const def = PROVIDERS[key];
    const cfg = settingsOf(key);
    let url;
    try { url = new URL(buildUrl(key)); } catch (e) { return reject(new Error('MCP 地址无效')); }
    const payload = JSON.stringify(body);
    const headers = {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/event-stream',
      'Content-Length': Buffer.byteLength(payload)
    };
    if (def.auth === 'bearer' && cfg.secretKey) {
      headers['Authorization'] = 'Bearer ' + cfg.secretKey;
    }

    const req = https.request({
      hostname: url.hostname,
      port: url.port || 443,
      path: url.pathname + url.search,
      method: 'POST',
      headers: headers
    }, function (res) {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', function (d) { buf += d; if (buf.length > 8e6) req.destroy(new Error('响应过大')); });
      res.on('end', function () {
        if (res.statusCode === 401 || res.statusCode === 403) {
          return reject(new Error('密钥无效或无权限（HTTP ' + res.statusCode + '）'));
        }
        if (res.statusCode !== 200) {
          return reject(new Error('MCP HTTP ' + res.statusCode + '：' + buf.slice(0, 160)));
        }
        /* 支持 SSE 与纯 JSON 两种返回 */
        let text = buf;
        const dataLines = buf.split('\n').filter(function (l) { return l.indexOf('data:') === 0; });
        if (dataLines.length) text = dataLines.map(function (l) { return l.slice(5).trim(); }).join('');
        try { resolve(JSON.parse(text)); }
        catch (e) { reject(new Error('MCP 返回非 JSON：' + buf.slice(0, 160))); }
      });
    });
    req.setTimeout(timeoutMs || 45000, function () { req.destroy(new Error('MCP 请求超时（45 秒）')); });
    req.on('error', function (e) { reject(new Error('MCP 连接失败：' + e.message)); });
    req.write(payload);
    req.end();
  });
}

let seq = 0;

/* ---------------- 工具发现 ---------------- */
async function listTools(key) {
  const st = status(key);
  if (!st.ready) {
    return { ok: false, code: 'UNCONFIGURED',
      error: st.name + ' MCP 还没配置密钥',
      hint: '到「连接中心 → ' + st.name + ' MCP」填入密钥。' + (st.personalOnly ? st.license : '') };
  }
  let r;
  try {
    r = await post(key, { jsonrpc: '2.0', id: ++seq, method: 'tools/list', params: {} });
  } catch (e) {
    return { ok: false, code: 'NETWORK', error: e.message,
      hint: '检查密钥是否有效、网络是否可达' };
  }
  if (r.error) return { ok: false, code: 'RPC', error: r.error.message || '获取工具列表失败' };
  const tools = (r.result && r.result.tools) || [];
  if (!tools.length) {
    return { ok: false, code: 'EMPTY', error: '服务端没有返回任何工具',
      hint: '密钥可能没有开通任何工具权限' };
  }
  /* 缓存工具清单，界面可以直接展示 */
  const s = store.load();
  s.mcpProviders = s.mcpProviders || {};
  const cfg = s.mcpProviders[key] || {};
  cfg.tools = tools.map(function (t) {
    return { name: t.name, description: (t.description || '').slice(0, 160),
      params: t.inputSchema && t.inputSchema.properties ? Object.keys(t.inputSchema.properties) : [] };
  });
  s.mcpProviders[key] = cfg;
  store.save(s);

  const core = PROVIDERS[key].coreTools || [];
  return {
    ok: true, count: tools.length,
    tools: cfg.tools,
    /* 标记哪些是选品核心工具，方便运营辨认 */
    coreTools: cfg.tools.filter(function (t) { return core.indexOf(t.name) >= 0; }).map(function (t) { return t.name; }),
    missingCore: core.filter(function (n) {
      return !cfg.tools.some(function (t) { return t.name === n; });
    })
  };
}

/* ---------------- 调用工具 ---------------- */
async function callTool(key, name, args) {
  const st = status(key);
  if (!st.ready) {
    return { ok: false, code: 'UNCONFIGURED',
      error: st.name + ' MCP 未配置密钥',
      hint: '到「连接中心」填入密钥后重试' };
  }
  if (!name) return { ok: false, error: '缺少工具名' };

  let r;
  try {
    r = await post(key, { jsonrpc: '2.0', id: ++seq, method: 'tools/call',
      params: { name: name, arguments: args || {} } });
  } catch (e) {
    return { ok: false, code: 'NETWORK', error: e.message, hint: '稍后重试或改用报表导入' };
  }
  if (r.error) {
    return { ok: false, code: 'RPC', error: r.error.message || ('工具 ' + name + ' 调用失败'),
      hint: /quota|credit|limit/i.test(r.error.message || '') ? '可能是额度不足，请到卖家精灵后台查看剩余次数' : null };
  }
  const result = r.result || {};
  /* MCP 工具返回结构：content[0].text 里是 JSON 字符串 */
  const content = arr(result.content);
  const text = content[0] && content[0].text;
  if (!text) {
    /* 有些实现直接返回 structuredContent */
    if (result.structuredContent) return { ok: true, tool: name, data: result.structuredContent };
    return { ok: false, code: 'EMPTY', error: '工具 ' + name + ' 返回内容为空' };
  }
  let parsed;
  try { parsed = JSON.parse(text); } catch (e) { return { ok: true, tool: name, data: text }; }
  if (parsed && parsed.status && Number(parsed.status) >= 400) {
    return { ok: false, code: 'BIZ_' + parsed.status,
      error: (parsed.data && (parsed.data.message || parsed.data.msg)) || ('业务错误 ' + parsed.status),
      data: parsed };
  }
  if (parsed && parsed.data && parsed.data.error) {
    return { ok: false, code: 'BIZ', error: String(parsed.data.data || parsed.data.error), data: parsed };
  }
  return { ok: true, tool: name, data: (parsed && parsed.data !== undefined) ? parsed.data : parsed,
    costCredits: parsed && parsed.cost_credits };
}

/* 连通性测试：列工具 + 可选调用一个轻量工具 */
async function test(key) {
  const st = status(key);
  if (!st.ready) return { ok: false, error: st.name + ' 还没配置密钥',
    hint: '填入密钥后点测试' };
  const t0 = Date.now();
  const r = await listTools(key);
  if (!r.ok) return { ok: false, error: r.error, hint: r.hint };
  return {
    ok: true,
    message: '连接成功，发现 ' + r.count + ' 个工具（' + (Date.now() - t0) + 'ms）',
    count: r.count,
    coreTools: r.coreTools,
    missingCore: r.missingCore
  };
}

/* 供 Agent / 选品任务使用：按能力名找工具并调用 */
async function callByCapability(capability, args) {
  /* 选取品优先用卖家精灵 */
  const order = ['sellersprite', 'xiyou'];
  const tried = [];
  for (const k of order) {
    const st = status(k);
    if (!st.ready) { tried.push(k + ' 未配置'); continue; }
    const r = await callTool(k, capability, args);
    if (r.ok) return Object.assign(r, { provider: k });
    tried.push(k + '：' + r.error);
    /* 只有"业务层明确失败"才停止（比如额度不足、参数错），
       未配置、无权限、网络不通都应该换下一家试试 —— 否则
       第一家网络抖动就把整条链路废掉。 */
    const stop = ['BIZ', 'RATE_LIMIT'].some(function (c) { return String(r.code || '').indexOf(c) === 0; });
    if (stop) return r;
  }
  return { ok: false, code: 'NO_PROVIDER',
    error: '没有可用的 MCP 数据源', detail: tried,
    hint: '到「连接中心」配置卖家精灵 MCP 密钥后重试' };
}

module.exports = { PROVIDERS, status, allStatus, saveSettings, listTools, callTool, callByCapability, test, buildUrl, safeUrl };
