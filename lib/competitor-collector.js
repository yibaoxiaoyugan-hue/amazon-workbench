/* 竞品对标采集器：分级调用西柚 MCP，记录 Credits/原始JSON/字段状态，历史不覆盖 */
'use strict';
const U = require('./util');
const mcp = require('./mcp');
const comp = require('./competitor');

const USER_TASK = '基于自有ASIN与竞品ASIN做价格、促销、BSR、流量、订单、关键词的真实数据对标';

/* 把一次工具调用记入日志（无论成功失败） */
function logCall(state, opts) {
  state.competitorMcpLogs = state.competitorMcpLogs || [];
  state.competitorMcpLogs.unshift({
    id: U.id('mcp'), asin: opts.asin || null, site: opts.site || null, tool: opts.tool,
    params: opts.params || null, ok: !!opts.ok, credits: opts.credits || 0, ms: opts.ms || 0,
    raw: opts.raw || null, error: opts.error || null, level: opts.level || null, at: U.now()
  });
  if (state.competitorMcpLogs.length > 600) state.competitorMcpLogs = state.competitorMcpLogs.slice(0, 600);
}

/* 调用单个工具，返回 { ok, data, credits, ms, error } */
async function safeCall(state, tool, args, asin, site, level) {
  const t0 = Date.now();
  try {
    const data = await mcp.callTool(tool, Object.assign({ user_task: USER_TASK }, args),
      '获取竞品对标的真实' + tool.replace(/get_asin_/g, '') + '数据');
    const credits = (data && data._costCredits !== undefined) ? data._costCredits
      : ((data && data.cost_credits !== undefined) ? data.cost_credits : 0);
    logCall(state, { asin, site, tool, params: args, ok: true, credits, ms: Date.now() - t0,
      raw: data, level });
    return { ok: true, data, credits };
  } catch (e) {
    logCall(state, { asin, site, tool, params: args, ok: false, credits: 0, ms: Date.now() - t0,
      error: e.message, level });
    return { ok: false, data: null, credits: 0, error: e.message };
  }
}

/* 日期范围：趋势接口有延迟，用昨天往前推 days-1 天，避免请求未来日期 */
function trendRange(days) {
  const end = U.daysAgo(1);
  const start = U.daysAgo(days, end);
  return { start, end };
}

/* 采集级别高低：高等级数据可满足低等级需求（验收发现的复用缺口） */
const LEVEL_RANK = { basic: 1, price: 2, deep: 3, history: 4 };

/* 采集一个 ASIN（按级别），写入 products/snapshots/history；同 site+asin 可复用 */
async function collectAsin(state, asin, site, level, force) {
  site = site || 'JP';
  level = level || 'basic';
  const products = state.competitorProducts || [];
  const existing = products.find(function (p) { return p.asin === asin && p.site === site; });
  const staleMs = 30 * 60 * 1000;
  const fresh = existing && existing.collectedAt && (Date.now() - new Date(existing.collectedAt).getTime() < staleMs);
  // 复用规则：30 分钟内、同 site+asin、缓存级别 >= 本次所需级别时才复用（同级或更高级数据可覆盖）
  const cachedRank = LEVEL_RANK[existing && existing.collectedLevel] || (existing && existing.traffic ? 3 : 2);
  const wantRank = LEVEL_RANK[level] || 1;
  return collectAsinRun(state, asin, site, level, force, existing, fresh, cachedRank, wantRank);
}

async function collectAsinRun(state, asin, site, level, force, existing, fresh, cachedRank, wantRank) {
  const products = state.competitorProducts || [];
  // 30 分钟内且缓存级别不低于所需级别 → 直接复用，避免同条件重复扣积分
  if (fresh && !force && level !== 'variation' && cachedRank >= wantRank) {
    return { ok: true, reused: true, product: existing, credits: 0,
      detail: '30 分钟内同站点同 ASIN 已有 ' + (existing.collectedLevel || 'price') + ' 级数据，复用，未重复消耗积分' };
  }

  const gathered = {};
  let credits = 0;
  const errors = [];
  const range = trendRange(7);

  // 基础：info + bsr（批量工具 info 每次单 ASIN 调用）
  let r = await safeCall(state, 'get_asin_info', { asins: [asin], country: site }, asin, site, 'basic');
  if (r.ok) { gathered.info = r.data; credits += r.credits; } else errors.push('get_asin_info: ' + r.error);
  r = await safeCall(state, 'get_asin_bsr', { asin, country: site }, asin, site, 'basic');
  if (r.ok) { gathered.bsr = r.data; credits += r.credits; } else errors.push('get_asin_bsr: ' + r.error);

  // 价格促销
  if (level !== 'basic') {
    r = await safeCall(state, 'get_asin_info_trends', { asin, start_date: range.start, end_date: range.end, country: site }, asin, site, 'price');
    if (r.ok) { gathered.infoTrends = r.data; credits += r.credits; } else errors.push('get_asin_info_trends: ' + r.error);
  }
  // 深度
  if (level === 'deep' || level === 'history') {
    r = await safeCall(state, 'get_asin_traffic', { asins: [asin], country: site }, asin, site, 'deep');
    if (r.ok) { gathered.traffic = r.data; credits += r.credits; } else errors.push('get_asin_traffic: ' + r.error);
    r = await safeCall(state, 'get_asin_orders_last_30_days', { asins: [asin], country: site }, asin, site, 'deep');
    if (r.ok) { gathered.orders = r.data; credits += r.credits; } else errors.push('get_asin_orders_last_30_days: ' + r.error);
    r = await safeCall(state, 'get_asin_keywords', { asin, country: site, page: 1, page_size: 10 }, asin, site, 'deep');
    if (r.ok) {
      const list = (r.data && r.data.list) || [];
      gathered.keywords = list.map(function (k) {
        const t = (k.trafficSummary && k.trafficSummary.traffic) || {};
        const rank = (k.ranks && k.ranks[0]) || {};
        return { term: k.searchTerm, termZh: k.searchTermZh || null, traffic: U.num(t.total),
          organic: U.num(t.organic), advertising: U.num(t.advertising), position: rank.position || null,
          rank: U.num(rank.totalRank) };
      });
      credits += r.credits;
    } else errors.push('get_asin_keywords: ' + r.error);
  }
  // 历史趋势
  if (level === 'history') {
    r = await safeCall(state, 'get_asin_bsr_trends', { asin, start_date: range.start, end_date: range.end, country: site }, asin, site, 'history');
    if (r.ok) {
      (r.data.trends || []).forEach(function (t) {
        const main = (t.values || []).sort(function (a, b) { return a.rank - b.rank; })[0];
        if (main) pushHistory(state, asin, site, 'bsr', t.date, { rank: main.rank });
      });
      credits += r.credits;
    } else errors.push('get_asin_bsr_trends: ' + r.error);
    r = await safeCall(state, 'get_asin_traffic_trends', { asin, start_date: range.start, end_date: range.end, country: site }, asin, site, 'history');
    if (r.ok) {
      (r.data.trends || []).forEach(function (t) {
        pushHistory(state, asin, site, 'traffic', t.date, { total: t.summaryTraffic && t.summaryTraffic.total,
          organic: t.summaryTraffic && t.summaryTraffic.organic, advertising: t.summaryTraffic && t.summaryTraffic.advertising });
      });
      credits += r.credits;
    } else errors.push('get_asin_traffic_trends: ' + r.error);
    r = await safeCall(state, 'get_asin_order_trends', { asin, start_month: U.daysAgo(180).slice(0, 7), end_month: U.today().slice(0, 7), country: site }, asin, site, 'history');
    if (r.ok) {
      (r.data.trends || []).forEach(function (t) { pushHistory(state, asin, site, 'order', t.date, { orders: t.orders }); });
      credits += r.credits;
    } else errors.push('get_asin_order_trends: ' + r.error);
  }

  // 变体（按需）
  if (level === 'variation') {
    r = await safeCall(state, 'get_asin_variations', { asin, country: site }, asin, site, 'variation');
    if (r.ok) { gathered.variations = r.data; credits += r.credits; } else errors.push('get_asin_variations: ' + r.error);
  }

  // 规范化商品（即使部分失败，也用已取到的字段）
  const norm = comp.normalizeProduct(gathered);
  norm.asin = asin; norm.site = site;
  if (gathered.keywords) norm.keywords = gathered.keywords;
  if (gathered.variations) norm.variations = {
    parentAsin: gathered.variations.parentAsin, childAsins: gathered.variations.childAsins,
    dimensions: gathered.variations.variationDimensions
  };
  norm.errors = errors;
  // 记录「本次实际拿到的数据级别」：只有真的取到该级别数据才允许后续复用，避免用残缺数据冒充完整数据
  norm.collectedLevel = (gathered.traffic && gathered.orders) ? 'deep'
    : (gathered.infoTrends ? 'price' : 'basic');

  // 写入商品（同 site+asin 更新基础信息，保留 keywords 等）
  const idx = products.findIndex(function (p) { return p.asin === asin && p.site === site; });
  if (idx >= 0) products[idx] = Object.assign({}, products[idx], norm);
  else products.push(Object.assign({}, norm));
  state.competitorProducts = products;

  // 每日快照：同一天同一ASIN覆盖（快照是当天状态），历史 history 不覆盖
  state.competitorSnapshots = state.competitorSnapshots || [];
  const today = U.today();
  const snap = { id: U.id('csnap'), asin, site, date: today, collectedAt: U.now(), source: 'xydc-mcp',
    price: norm.price, stars: norm.stars, ratings: norm.ratings, bsr: norm.bsr,
    coupon: norm.coupon, memberPrice: norm.memberPrice, deal: norm.deal,
    traffic: norm.traffic, orders30d: norm.orders30d, credits };
  const si = state.competitorSnapshots.findIndex(function (s) { return s.asin === asin && s.site === site && s.date === today; });
  if (si >= 0) state.competitorSnapshots[si] = snap; else state.competitorSnapshots.push(snap);

  // 价格/评分历史：追加（带去重按 date+type）
  if (norm.price !== null) pushHistory(state, asin, site, 'price', today, { price: norm.price });
  if (norm.ratings !== null) pushHistory(state, asin, site, 'ratings', today, { ratings: norm.ratings });
  if (gathered.infoTrends && gathered.infoTrends.trends) {
    gathered.infoTrends.trends.forEach(function (t) {
      const p = U.num(t.priceDistribution && t.priceDistribution.display);
      if (p !== null) pushHistory(state, asin, site, 'price', t.date, { price: p });
      if (U.num(t.ratings) !== null) pushHistory(state, asin, site, 'ratings', t.date, { ratings: U.num(t.ratings) });
    });
  }

  return { ok: errors.length === 0 || !!(norm.price !== null), reused: false, product: norm, credits, errors };
}

/* 历史追加：同 asin+site+type+date 覆盖（同一天同一指标唯一），但不同日期永不删除 */
function pushHistory(state, asin, site, type, date, data) {
  state.competitorHistory = state.competitorHistory || [];
  const i = state.competitorHistory.findIndex(function (h) {
    return h.asin === asin && h.site === site && h.type === type && h.date === date; });
  const row = { asin, site, type, date, data, collectedAt: U.now(), source: 'xydc-mcp' };
  if (i >= 0) state.competitorHistory[i] = row; else state.competitorHistory.push(row);
}

/* 多ASIN关键词对比（需要≥2个不同ASIN） */
async function compareKeywords(state, asins, site) {
  const uniq = U.uniq(asins).filter(Boolean);
  if (uniq.length < 2) return { ok: false, error: '关键词对比需要至少 2 个不同的 ASIN' };
  const r = await safeCall(state, 'get_multi_asin_keyword_comparison',
    { asins: uniq.slice(0, 20), country: site || 'JP', page: 1, page_size: 20 }, uniq.join(','), site, 'keyword');
  if (!r.ok) return { ok: false, error: r.error };
  const list = (r.data && r.data.list) || [];
  const rows = list.map(function (k) {
    return { term: k.searchTerm, termZh: k.searchTermZh || null, asinCount: k.asinCount,
      totalTraffic: U.num(k.totalTraffic), asins: (k.asins || []).map(function (a) {
        const t = (a.trafficSummary && a.trafficSummary.traffic) || {};
        const rank = (a.ranks && a.ranks[0]) || {};
        return { asin: a.asin, total: U.num(t.total), organic: U.num(t.organic),
          advertising: U.num(t.advertising), position: rank.position || null, rank: U.num(rank.totalRank) };
      }) };
  });
  return { ok: true, credits: r.credits, rows, searchTermCount: r.data.searchTermCount,
    asins: uniq, collectedAt: U.now(), source: 'xydc-mcp' };
}

module.exports = { collectAsin, compareKeywords, trendRange, safeCall };
