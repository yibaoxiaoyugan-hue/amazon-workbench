/* 卖家精灵接入（API + MCP）
 *
 * 为什么两种都做：
 *   卖家精灵官方规定 MCP 仅授权个人使用，不能集成到企业内部系统或供多人共享调用；
 *   企业系统集成需要用 API 服务。所以：
 *     - API 是正式通道（多团队、多运营、可商业化）
 *     - MCP 是个人使用/快速验证通道，界面上必须明确标注其授权限制
 *   用户明确要求「mcp 和 api 都接入」，这里两条都实现，并在 UI 上说清区别。
 *
 * API 文档：https://open.sellersprite.com/api/2
 * 基础域名：https://api.sellersprite.com
 */
'use strict';
const https = require('https');
const store = require('./store');

const BASE = 'https://api.sellersprite.com';

/* 官方公布的接口清单（文档第「二.2」节）。
 * 只登记已核实的路径；未核实的标 verified:false，界面上提示需联调确认。 */
const API_MAP = {
  /* 产品数据 */
  product_research: { method: 'POST', path: '/v1/product/research', name: '选产品', group: '产品', verified: true },
  asin_competitor: { method: 'GET', path: '/v1/asin/competitor/{marketplace}/{asin}', name: 'ASIN 竞品', group: '产品', verified: true },
  asin_detail: { method: 'GET', path: '/v1/asin/{marketplace}/{asin}', name: 'ASIN 详情', group: '产品', verified: true },
  asin_sales_trend: { method: 'GET', path: '/v1/asin/{marketplace}/{asin}/sales-trend', name: '销量趋势', group: '产品', verified: true },
  keepa_info: { method: 'GET', path: '/v1/keepa/{marketplace}/{asin}', name: '历史价格/BSR', group: '产品', verified: true },
  /* 关键词 */
  keyword_research: { method: 'POST', path: '/v1/keyword-research', name: '关键词选品', group: '关键词', verified: true },
  keyword_research_trends: { method: 'POST', path: '/v1/keyword-research/trends', name: '关键词趋势', group: '关键词', verified: true },
  keyword_miner: { method: 'POST', path: '/v1/keyword/miner', name: '关键词拓展', group: '关键词', verified: true },
  traffic_source: { method: 'POST', path: '/v1/traffic/source', name: '关键词流向', group: '关键词', verified: true },
  traffic_listing: { method: 'POST', path: '/v1/traffic/listing/page', name: '关联流量', group: '关键词', verified: true },
  /* 市场 */
  market_research: { method: 'POST', path: '/v1/market/research', name: '选市场', group: '市场', verified: true },
  market_brand: { method: 'POST', path: '/v1/market/brand', name: '品牌集中度', group: '市场', verified: true },
  market_performance: { method: 'POST', path: '/v1/market/performance', name: '市场表现', group: '市场', verified: true },
  market_stock: { method: 'POST', path: '/v1/market/stock', name: '商品集中度', group: '市场', verified: false,
    note: '文档列出的 marketResearchStatistics 等 9 个细分接口，官方路径需联调确认' },
  market_seller: { method: 'POST', path: '/v1/market/seller', name: '卖家集中度', group: '市场', verified: false },
  market_demand_trend: { method: 'POST', path: '/v1/market/demand-trend', name: '需求趋势', group: '市场', verified: false },
  market_price: { method: 'POST', path: '/v1/market/price', name: '价格分布', group: '市场', verified: false },
  market_listing_date: { method: 'POST', path: '/v1/market/listing-date', name: '上架时间分布', group: '市场', verified: false },
  market_ratings: { method: 'POST', path: '/v1/market/ratings', name: '评分数分布', group: '市场', verified: false },
  /* 评论与风险 */
  review: { method: 'POST', path: '/v1/review', name: '评论数据', group: '评论', verified: true },
  asin_coupon_trend: { method: 'GET', path: '/v1/asin/coupon-trend', name: '优惠趋势', group: '评论', verified: false },
  trademark_list: { method: 'POST', path: '/v1/trademark/list', name: '商标检索', group: '风险', verified: false },
  trademark_detail: { method: 'POST', path: '/v1/trademark/detail', name: '商标详情', group: '风险', verified: false }
};

/* ---------------- 凭证 ---------------- */
const SECRET_KEY = 'sellersprite';

function getCred() {
  const s = store.load();
  const c = (s.connectors && s.connectors.sellersprite) || {};
  return {
    apiKey: c.apiKey || '',
    mcpEndpoint: c.mcpEndpoint || '',
    mcpToken: c.mcpToken || '',
    /* 额度上限由运营填写，用于预算控制 */
    monthlyQuota: Number(c.monthlyQuota) || 0,
    usedThisMonth: Number(c.usedThisMonth) || 0
  };
}

function maskToken(t) {
  const s = String(t || '');
  if (!s) return '';
  if (s.length <= 8) return '••••';
  return s.slice(0, 4) + '••••' + s.slice(-4);
}

function status() {
  const c = getCred();
  const apiReady = !!c.apiKey;
  const mcpReady = !!c.mcpEndpoint && !!c.mcpToken;
  return {
    ok: true,
    api: {
      key: 'api',
      name: '卖家精灵 API',
      ready: apiReady,
      masked: c.apiKey ? maskToken(c.apiKey) : '',
      base: BASE,
      /* 官方授权说明，必须原样传达 */
      license: '官方企业系统集成通道。多团队、多运营、商业化产品必须走 API，不能使用 MCP。',
      verifiedCount: Object.keys(API_MAP).filter(function (k) { return API_MAP[k].verified; }).length,
      totalCount: Object.keys(API_MAP).length
    },
    mcp: {
      key: 'mcp',
      name: '卖家精灵 MCP',
      ready: mcpReady,
      masked: c.mcpToken ? maskToken(c.mcpToken) : '',
      endpoint: c.mcpEndpoint || '',
      license: '⚠ 官方规定 MCP 仅授权个人使用，不可集成到企业内部系统或供多人共享。仅建议开发者本人临时验证使用。',
      personalOnly: true
    },
    quota: { monthly: c.monthlyQuota, used: c.usedThisMonth,
      left: c.monthlyQuota ? Math.max(0, c.monthlyQuota - c.usedThisMonth) : null },
    apis: Object.keys(API_MAP).map(function (k) {
      const a = API_MAP[k];
      return { key: k, name: a.name, group: a.group, method: a.method, path: a.path,
        verified: a.verified, note: a.note || null };
    })
  };
}

function save(p) {
  p = p || {};
  const s = store.load();
  s.connectors = s.connectors || {};
  const cur = s.connectors.sellersprite || {};
  const next = Object.assign({}, cur);

  /* 传 __clear__ 表示清空；传空字符串表示沿用原值（避免前端没填就把 key 洗掉） */
  ['apiKey', 'mcpToken', 'mcpEndpoint'].forEach(function (k) {
    if (p[k] === '__clear__') next[k] = '';
    else if (typeof p[k] === 'string' && p[k].trim()) next[k] = p[k].trim();
  });
  if (p.monthlyQuota !== undefined) next.monthlyQuota = Number(p.monthlyQuota) || 0;

  if (next.apiKey && !/^[\w\-]{8,}$/.test(next.apiKey)) {
    return { ok: false, error: 'API Key 格式不对，请检查是否复制完整' };
  }
  if (next.mcpEndpoint && !/^https?:\/\//i.test(next.mcpEndpoint)) {
    return { ok: false, error: 'MCP 地址必须以 http(s):// 开头' };
  }

  next.updatedAt = new Date().toISOString();
  s.connectors.sellersprite = next;
  store.save(s);
  return { ok: true, status: status() };
}

/* ---------------- 真实调用 ---------------- */
function request(method, path, apiKey, body) {
  return new Promise(function (resolve) {
    const url = new URL(BASE + path);
    const payload = body ? JSON.stringify(body) : '';
    const req = https.request({
      hostname: url.hostname,
      path: url.pathname + url.search,
      method: method,
      headers: Object.assign({
        'secret-key': apiKey,
        'Content-Type': 'application/json'
      }, payload ? { 'Content-Length': Buffer.byteLength(payload) } : {})
    }, function (res) {
      let raw = '';
      res.on('data', function (c) { raw += c; });
      res.on('end', function () {
        let data = null;
        try { data = JSON.parse(raw); } catch (e) { data = { raw: raw.slice(0, 500) }; }
        resolve({ status: res.statusCode, data: data });
      });
    });
    req.on('error', function (e) { resolve({ status: 0, error: e.message }); });
    req.setTimeout(20000, function () { req.destroy(); resolve({ status: 0, error: '请求超时（20 秒）' }); });
    if (payload) req.write(payload);
    req.end();
  });
}

/* 统一调用入口：处理未配置、额度、限流、超时，返回可读错误 */
async function call(tool, params) {
  const c = getCred();
  if (!c.apiKey) {
    return { ok: false, code: 'UNCONFIGURED',
      error: '卖家精灵 API 未配置。请到「连接中心 → 卖家精灵」填入 API Key。',
      hint: '没有 Key 时可以用「导入报表」方式录入数据，或先用演示数据体验流程。' };
  }
  const map = API_MAP[tool];
  if (!map) return { ok: false, code: 'UNKNOWN_TOOL', error: '未知接口：' + tool };

  /* 路径替换 {marketplace}/{asin} */
  let path = map.path;
  const p = params || {};
  path = path.replace('{marketplace}', encodeURIComponent(p.marketplace || 'US'))
    .replace('{asin}', encodeURIComponent(p.asin || ''));

  const queryKeys = ['page', 'size', 'marketplace', 'keyword'];
  const body = Object.assign({}, p);
  if (map.method === 'GET') {
    const qs = new URLSearchParams();
    Object.keys(body).forEach(function (k) {
      if (body[k] === undefined || body[k] === null || body[k] === '') return;
      if (typeof body[k] === 'object') qs.set(k, JSON.stringify(body[k]));
      else qs.set(k, body[k]);
    });
    if (qs.toString()) path += (path.indexOf('?') >= 0 ? '&' : '?') + qs.toString();
  }

  const r = await request(map.method, path, c.apiKey, map.method === 'GET' ? null : body);

  /* 记录用量（按月累计） */
  recordUsage();

  if (r.status === 0) {
    return { ok: false, code: 'NETWORK', error: '调用失败：' + (r.error || '网络异常'),
      hint: '检查服务器网络，或稍后重试。连续失败请改用报表导入。' };
  }
  if (r.status === 401 || r.status === 403) {
    return { ok: false, code: 'AUTH', error: 'API Key 无效或无权限（HTTP ' + r.status + '）',
      hint: '请到连接中心重新配置 Key，并确认套餐包含该接口权限。' };
  }
  if (r.status === 429) {
    return { ok: false, code: 'RATE_LIMIT', error: '调用频率超限',
      hint: '按服务商要求等待后重试；系统已做分层筛选以降低调用量。' };
  }
  if (r.status >= 500) {
    return { ok: false, code: 'UPSTREAM', error: '服务商接口异常（HTTP ' + r.status + '）',
      hint: '稍后重试；若持续失败请切换报表导入。' };
  }
  if (r.status !== 200) {
    return { ok: false, code: 'HTTP_' + r.status, error: '接口返回 HTTP ' + r.status,
      data: r.data };
  }
  /* 业务层错误码（各家不一，做宽松判断） */
  const d = r.data || {};
  if (d.code !== undefined && Number(d.code) !== 0 && Number(d.code) !== 200) {
    return { ok: false, code: 'BIZ_' + d.code, error: d.message || d.msg || ('接口返回 code=' + d.code), data: d };
  }
  return { ok: true, tool: tool, data: d,
    rows: Array.isArray(d.data) ? d.data : (Array.isArray(d.items) ? d.items : (d.data && d.data.items) || null),
    total: d.total !== undefined ? d.total : null };
}

/* 未核实的接口先拦住，避免朝不存在的路径狂发请求 */
function guardUnverified(tool) {
  const map = API_MAP[tool];
  if (map && !map.verified) {
    return { ok: false, code: 'UNVERIFIED',
      error: '该接口路径尚未联调验证：' + map.name + '（' + map.path + '）',
      hint: '官方文档未给出确定路径，需用真实账号联调确认后再启用。' };
  }
  return null;
}

function recordUsage() {
  const s = store.load();
  s.connectors = s.connectors || {};
  const c = s.connectors.sellersprite || {};
  const month = new Date().toISOString().slice(0, 7);
  if (c.usageMonth !== month) { c.usageMonth = month; c.usedThisMonth = 0; }
  c.usedThisMonth = Number(c.usedThisMonth || 0) + 1;
  s.connectors.sellersprite = c;
  store.save(s);
}

/* 连通性测试：不真调业务接口，只验证 Key 是否被接受 */
async function test() {
  const c = getCred();
  if (!c.apiKey) return { ok: false, error: '还没填 API Key' };
  const r = await request('GET', '/v1/asin/US/B0CMVIMOC1', c.apiKey, null);
  if (r.status === 401 || r.status === 403) {
    return { ok: false, error: 'API Key 无效（HTTP ' + r.status + '）' };
  }
  if (r.status === 0) return { ok: false, error: '网络不通：' + (r.error || '') };
  return { ok: true, message: 'Key 已被接受（HTTP ' + r.status + '）。实际数据字段需用真实 ASIN 联调确认。' };
}

module.exports = { API_MAP, BASE, status, save, call, test, guardUnverified, getCred, maskToken };
