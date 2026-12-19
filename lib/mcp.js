/* 西柚洞察 MCP 客户端：JSON-RPC over Streamable HTTP，凭据仅后端可见 */
'use strict';
const https = require('https');
const store = require('./store');
const U = require('./util');
const vault = require('./crypto-vault');

const DEFAULT_ENDPOINT = 'https://mcp.xydc.com/mcp';
const USER_TASK = '监控商品价格、BSR、评分及促销计划执行偏差，异常自动告警并推送';

function endpoint() {
  const sec = store.getSecrets();
  return (sec.xiyou && sec.xiyou.endpoint) || DEFAULT_ENDPOINT;
}
/* 西柚 Token 可能在两个位置写入：老的「系统设置」写 sec.xiyou.token，
   新的「连接器管理」写 sec.connectors.mcp['mcp-xiyou'].token。统一在这里读取，
   两处都解密后返回，避免「连接器里显示已配置、主流程却读不到」。
   优先级：老的 xiyou.token 优先，兼容既有配置。 */
const XIYOU_CONNECTOR_ID = 'mcp-xiyou';
function token() {
  const sec = store.getSecrets();
  const primary = vault.open((sec.xiyou && sec.xiyou.token) || '');
  if (primary) return primary;
  const connector = (sec.connectors && sec.connectors.mcp && sec.connectors.mcp[XIYOU_CONNECTOR_ID]) || {};
  return vault.open(connector.token || '');
}
function tokenConfigured() { return !!token(); }

function post(body, timeoutMs) {
  return new Promise((resolve, reject) => {
    let url;
    try { url = new URL(endpoint()); } catch (e) { return reject(new Error('MCP 地址无效')); }
    const payload = JSON.stringify(body);
    const req = https.request({
      hostname: url.hostname, port: url.port || 443, path: url.pathname + url.search, method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/event-stream',
        'Authorization': 'Bearer ' + token(),
        'Content-Length': Buffer.byteLength(payload)
      }
    }, res => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', d => { buf += d; if (buf.length > 8e6) req.destroy(new Error('响应过大')); });
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error('MCP HTTP ' + res.statusCode + ': ' + buf.slice(0, 160)));
        // 支持 SSE 与纯 JSON 两种返回
        let text = buf;
        const dataLines = buf.split('\n').filter(l => l.indexOf('data:') === 0);
        if (dataLines.length) text = dataLines.map(l => l.slice(5).trim()).join('');
        try { resolve(JSON.parse(text)); } catch (e) { reject(new Error('MCP 返回非 JSON: ' + buf.slice(0, 160))); }
      });
    });
    req.setTimeout(timeoutMs || 45000, () => req.destroy(new Error('MCP 请求超时')));
    req.on('error', reject);
    req.write(payload); req.end();
  });
}

let seq = 0;
async function callTool(name, args, intentSummary) {
  const body = {
    jsonrpc: '2.0', id: ++seq, method: 'tools/call',
    params: {
      name,
      arguments: Object.assign({}, args, {
        user_task: USER_TASK,
        intent_summary: intentSummary || '获取 Listing 巡检所需的真实商品与价格数据'
      })
    }
  };
  const r = await post(body);
  if (r.error) throw new Error(r.error.message || 'MCP 调用失败');
  const content = r.result && r.result.content;
  const text = content && content[0] && content[0].text;
  if (!text) throw new Error('MCP 返回内容为空');
  let parsed;
  try { parsed = JSON.parse(text); } catch (e) { throw new Error('MCP 内容解析失败'); }
  if (parsed.status && parsed.status >= 400) {
    throw new Error((parsed.data && parsed.data.message) || ('MCP 业务错误 ' + parsed.status));
  }
  if (parsed.data && parsed.data.error) throw new Error(parsed.data.data || 'MCP 业务错误');
  if (parsed.data && typeof parsed.data === 'object' && parsed.cost_credits !== undefined) {
    Object.defineProperty(parsed.data, '_costCredits', { value: parsed.cost_credits, enumerable: false });
  }
  return parsed.data;
}

/* 查询账户额度：该接口免费（0 credits），数字始终现场获取 */
async function getQuota() {
  return callTool('get_account_credit_quota', {}, '查询当前账户的套餐、月/周额度与已用剩余点数');
}

/* 把 MCP priceDistribution 转成字段状态，严格区分 empty/unverified */
function normalizePriceDistribution(pd, source, collectedAt) {
  const empty = U.field(null, 'empty', source, collectedAt);
  if (!pd) return {
    price: U.field(null, 'unverified', null, collectedAt),
    strikethrough: U.field(null, 'unverified', null, collectedAt),
    memberPrice: U.field(null, 'unverified', null, collectedAt),
    coupon: U.field(null, 'unverified', null, collectedAt),
    deal: U.field(null, 'unverified', null, collectedAt)
  };
  const priceVal = U.num(pd.display);
  const strikeVal = U.num(pd.strikethrough);
  const primeVal = U.num(pd.prime);
  const couponVals = (Array.isArray(pd.coupon) ? pd.coupon : []).filter(Boolean);
  const dealVal = (typeof pd.deal === 'string' && pd.deal.trim()) ? pd.deal.trim() : null;
  const promoVals = (Array.isArray(pd.promotion) ? pd.promotion : []).filter(Boolean);
  return {
    price: priceVal !== null ? U.field(priceVal, 'verified', source, collectedAt) : U.field(null, 'unverified', source, collectedAt),
    strikethrough: strikeVal !== null ? U.field(strikeVal, 'verified', source, collectedAt) : empty,
    memberPrice: primeVal !== null ? U.field(primeVal, 'verified', source, collectedAt) : (pd.prime === '' ? empty : U.field(null, 'unverified', source, collectedAt)),
    coupon: couponVals.length ? U.field(couponVals, 'verified', source, collectedAt) : (Array.isArray(pd.coupon) ? empty : U.field(null, 'unverified', source, collectedAt)),
    deal: dealVal ? U.field(dealVal, 'verified', source, collectedAt) : (promoVals.length ? U.field(promoVals, 'verified', source, collectedAt) : (pd.deal === '' ? empty : U.field(null, 'unverified', source, collectedAt)))
  };
}

async function collectProduct(asin, site, days) {
  const range = U.dateRange(days || 7);
  const collectedAt = U.now();
  const source = 'xydc-mcp:get_asin_info / get_asin_bsr / get_asin_info_trends';
  const result = { asin, site, collectedAt, source, ok: true, errors: [], info: null, bsr: null, trends: null, snapshot: null };

  let info, bsr, trends;
  try { info = await callTool('get_asin_info', { asins: [asin], country: site }, '获取该 ASIN 的标题、价格、评分与主图真实值'); }
  catch (e) { result.errors.push('get_asin_info: ' + e.message); }
  try { bsr = await callTool('get_asin_bsr', { asin, country: site }, '获取该 ASIN 的 BSR 排名与类目路径'); }
  catch (e) { result.errors.push('get_asin_bsr: ' + e.message); }
  try { trends = await callTool('get_asin_info_trends', { asin, country: site, start_date: range.start, end_date: range.end }, '获取该 ASIN 近 7 天价格与优惠字段的真实变动'); }
  catch (e) { result.errors.push('get_asin_info_trends: ' + e.message); }

  const entity = info && Array.isArray(info.entities) ? info.entities.find(x => String(x.asin).toUpperCase() === String(asin).toUpperCase()) : null;
  result.info = entity || null;
  result.bsr = bsr || null;
  result.trends = trends || null;

  // 商品信息字段
  const hasInfo = !!(entity && (entity.title || entity.price !== null));
  result.basic = {
    title: U.field(hasInfo && entity.title ? entity.title : null, hasInfo && entity.title ? 'verified' : (entity ? 'empty' : 'unverified'), source, collectedAt),
    image: U.field(hasInfo && entity.bigPicUrl ? entity.bigPicUrl : null, hasInfo && entity.bigPicUrl ? 'verified' : 'unverified', source, collectedAt),
    price: U.field(hasInfo && U.num(entity.price) !== null ? U.num(entity.price) : null, hasInfo && U.num(entity.price) !== null ? 'verified' : 'unverified', source, collectedAt),
    currency: U.field(hasInfo && entity.currency ? entity.currency : null, hasInfo && entity.currency ? 'verified' : 'unverified', source, collectedAt),
    stars: U.field(hasInfo && U.num(entity.stars) !== null ? U.num(entity.stars) : null, hasInfo && U.num(entity.stars) !== null ? 'verified' : 'unverified', source, collectedAt),
    ratings: U.field(hasInfo && U.num(entity.ratings) !== null ? U.num(entity.ratings) : null, hasInfo && U.num(entity.ratings) !== null ? 'verified' : 'unverified', source, collectedAt),
    brand: U.field(hasInfo && entity.brand ? entity.brand : null, hasInfo && entity.brand ? 'verified' : 'unverified', source, collectedAt),
    url: U.field(hasInfo && entity.amazonUrl ? entity.amazonUrl : null, hasInfo && entity.amazonUrl ? 'verified' : 'unverified', source, collectedAt)
  };

  // BSR：classificationRanks[0].rank + 类目路径
  if (bsr && Array.isArray(bsr.classificationRanks) && bsr.classificationRanks.length) {
    const main = bsr.classificationRanks[0];
    result.bsrField = U.field({ rank: main.rank, category: (main.rankingName && main.rankingName.translated) || main.displayName || main.browseName || '' }, 'verified', source, collectedAt);
  } else if (bsr && bsr.status === 200) {
    result.bsrField = U.field(null, 'empty', source, collectedAt);
  } else {
    result.bsrField = U.field(null, 'unverified', source, collectedAt);
  }

  // 最新一天价格分布
  const trendsList = trends && Array.isArray(trends.trends) ? trends.trends : [];
  const last = trendsList.length ? trendsList[trendsList.length - 1] : null;
  result.priceFields = normalizePriceDistribution(last && last.priceDistribution, source, collectedAt);
  result.trendDays = trendsList.map(t => ({
    date: t.date,
    price: U.num(t.priceDistribution && t.priceDistribution.display),
    strikethrough: U.num(t.priceDistribution && t.priceDistribution.strikethrough),
    coupons: (t.priceDistribution && Array.isArray(t.priceDistribution.coupon) ? t.priceDistribution.coupon.length : null),
    ratings: U.num(t.ratings), stars: U.num(t.stars)
  }));

  result.ok = result.errors.length === 0;
  return result;
}

module.exports = {
  endpoint, token, tokenConfigured, post, callTool, getQuota, collectProduct, normalizePriceDistribution,
  DEFAULT_ENDPOINT, USER_TASK
};
