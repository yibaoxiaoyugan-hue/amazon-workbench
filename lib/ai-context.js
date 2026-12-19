/* AI 运营助手 · 分析对象与数据上下文
   三个维度（店铺 / Listing / 竞品）独立选择、可组合引用；切换 Tab 不清空其他维度。
   所有可选项均来自真实落库数据，不可用的数据源明确标注，不虚构。 */
'use strict';
const store = require('./store');
const home = require('./home');

function arr(x) { return Array.isArray(x) ? x : []; }
function num(x) { return (x === null || x === undefined || x === '' || isNaN(Number(x))) ? null : Number(x); }
function short(x, n) {
  const s = String(x === null || x === undefined ? '' : x).replace(/\s+/g, ' ').trim();
  return s.length > (n || 60) ? s.slice(0, n || 60) + '…' : s;
}
const now = function () { return new Date().toISOString(); };

const SITE_NAME = { US: '美国站', JP: '日本站', UK: '英国站', DE: '德国站', FR: '法国站', IT: '意大利站',
  ES: '西班牙站', CA: '加拿大站', AU: '澳大利亚站', MX: '墨西哥站', AE: '阿联酋站', SA: '沙特站' };

const RANGES = [
  { key: 'today', label: '今日', days: 1 },
  { key: 'yesterday', label: '昨日', days: 1, offset: 1 },
  { key: '7d', label: '最近 7 天', days: 7 },
  { key: '14d', label: '最近 14 天', days: 14 },
  { key: '30d', label: '最近 30 天', days: 30 },
  { key: '90d', label: '最近 90 天', days: 90 },
  { key: 'custom', label: '自定义', days: null }
];

/* 数据类型：每个都带来源与真实可用性 */
const DATA_TYPES = [
  { key: 'sales', label: '销售数据', source: 'Amazon Business Reports / 销售报表', tool: null },
  { key: 'ads', label: '广告数据', source: 'SP/SB/SD 广告报表', tool: null },
  { key: 'traffic', label: '流量与转化', source: '西柚 MCP get_asin_traffic', tool: 'keyword.state' },
  { key: 'keywords', label: '关键词表现', source: '西柚 MCP get_asin_keywords', tool: 'keyword.state' },
  { key: 'orders', label: '订单及退货', source: '西柚 MCP get_asin_orders_last_30_days（第三方估算）', tool: 'keyword.state' },
  { key: 'inventory', label: '库存数据', source: '库存报表', tool: null },
  { key: 'profit', label: '利润数据', source: '成本录入 + 售价', tool: null },
  { key: 'market', label: '类目及市场趋势', source: '西柚 MCP 类目数据', tool: 'selection.state' },
  { key: 'promotion', label: '促销活动数据', source: '促销计划 + 巡检实测', tool: 'inspection.anomalies' }
];

/* Listing 维度可引用的数据 */
const LISTING_DATA = [
  { key: 'base', label: '产品基础资料', source: '产品库', ok: true },
  { key: 'manual', label: '产品说明书及规格', source: '知识库 / 产品事实表', ok: true },
  { key: 'listing', label: '当前 Listing 内容', source: '西柚 MCP get_asin_info', ok: true },
  { key: 'versions', label: '历史 Listing 版本', source: 'Listing 生成专家版本', ok: true },
  { key: 'images', label: '商品图片及 A+ 内容', source: 'Listing 生成专家成果', ok: true },
  { key: 'sales', label: '销售数据', source: '销售报表', ok: false },
  { key: 'ads', label: '广告数据', source: '广告报表', ok: false },
  { key: 'keywords', label: '关键词库', source: '关键词监控助手', ok: true },
  { key: 'rank', label: '关键词排名', source: '西柚 MCP get_asin_keywords', ok: true },
  { key: 'bsr', label: 'BSR 排名', source: '西柚 MCP get_asin_info', ok: true },
  { key: 'rating', label: '评分及评论', source: '西柚 MCP get_asin_info', ok: true },
  { key: 'inventory', label: '库存数据', source: '库存报表', ok: false },
  { key: 'profit', label: '利润数据', source: '成本录入', ok: false },
  { key: 'price', label: '历史价格', source: '西柚 MCP get_asin_info_trends', ok: true },
  { key: 'promotion', label: '促销活动', source: '促销计划 + 巡检实测', ok: true },
  { key: 'inspection', label: 'Listing 巡检记录', source: '我的 ASIN 巡检', ok: true }
];

/* 竞品维度可引用的数据 */
const COMP_DATA = [
  { key: 'base', label: '商品基础信息', source: '西柚 MCP get_asin_info', ok: true },
  { key: 'listing', label: 'Listing 内容', source: '西柚 MCP get_asin_info', ok: true },
  { key: 'points', label: '产品卖点', source: 'Listing 生成专家 / 竞品分析', ok: true },
  { key: 'images', label: '商品图片', source: '西柚 MCP 图片字段', ok: true },
  { key: 'price', label: '价格及历史价格', source: '西柚 MCP 价格趋势', ok: true },
  { key: 'member', label: '会员折扣', source: '西柚 MCP get_asin_info', ok: true },
  { key: 'coupon', label: 'Coupon', source: '西柚 MCP get_asin_info', ok: true },
  { key: 'deal', label: 'Deal 活动', source: '西柚 MCP get_asin_info', ok: true },
  { key: 'bsr', label: 'BSR 及排名趋势', source: '西柚 MCP get_asin_info / trends', ok: true },
  { key: 'keywords', label: '关键词数据', source: '西柚 MCP get_asin_keywords', ok: true },
  { key: 'reviews', label: '评论及用户痛点', source: '评论接口（未接入时不可用）', ok: false },
  { key: 'estSales', label: '可获得的预估销量', source: '西柚 MCP（第三方估算）', ok: true },
  { key: 'changes', label: 'Listing 变化记录', source: '竞品采集历史', ok: true }
];

function siteName(code) { return SITE_NAME[code] || code; }

/* ---------------- 选项来源 ---------------- */
function options() {
  const s = store.load();
  const products = arr(s.products).filter(function (p) { return p.enabled !== false; });
  const sites = [];
  products.forEach(function (p) { if (p.site && sites.indexOf(p.site) < 0) sites.push(p.site); });
  arr(s.plans).forEach(function (p) { if (p.site && sites.indexOf(p.site) < 0) sites.push(p.site); });

  // 店铺：工作台是单店铺模型，按站点聚合为「站点店铺」
  const stores = sites.map(function (code) {
    const ps = products.filter(function (p) { return p.site === code; });
    const groups = [];
    ps.forEach(function (p) { if (p.group && groups.indexOf(p.group) < 0) groups.push(p.group); });
    const lastAt = ps.map(function (p) { return p.lastSuccessAt; }).filter(Boolean).sort().pop() || null;
    return {
      id: 'store_' + code, site: code, name: code + ' 站点店铺（' + siteName(code) + '）',
      productCount: ps.length, groups: groups,
      asins: ps.map(function (p) { return p.asin; }),
      lastAt: lastAt,
      connected: ps.length > 0,
      note: ps.length ? '数据来自该站点监控商品与真实采集记录' : '该站点暂无监控商品'
    };
  });

  const ov = home.overview();
  const sync = arr(ov.sync && ov.sync.list);
  const syncById = {};
  sync.forEach(function (x) { syncById[x.id] = x; });

  const dataTypes = DATA_TYPES.map(function (d) {
    let status = 'unavailable', detail = '未接入，需先导入报表或授权接口';
    if (d.key === 'traffic') { const x = syncById.inspection; status = x && x.status === 'ok' ? 'available' : 'idle'; detail = x ? x.detail : '暂无采集记录'; }
    if (d.key === 'keywords') { const x = syncById.keyword; status = x && x.status === 'ok' ? 'available' : 'idle'; detail = x ? x.detail : '暂无词库'; }
    if (d.key === 'orders') { const x = syncById.diagnosis; status = x && x.status === 'ok' ? 'available' : 'idle'; detail = x ? x.detail : '暂无诊断记录'; }
    if (d.key === 'promotion') { const x = syncById.inspection; status = x && x.status === 'ok' ? 'available' : 'idle'; detail = '促销计划 ' + arr(s.plans).length + ' 条 + 巡检实测'; }
    if (d.key === 'market') { status = syncById.competitor && syncById.competitor.status === 'ok' ? 'available' : 'idle'; detail = '竞品采集历史'; }
    return Object.assign({}, d, { status: status, detail: detail });
  });

  // Listing 维度：真实商品列表
  const snapshots = arr(s.snapshots);
  const listings = products.map(function (p) {
    const snap = snapshots.filter(function (x) { return x.asin === p.asin && x.site === p.site; })
      .sort(function (a, b) { return String(b.collectedAt).localeCompare(String(a.collectedAt)); })[0];
    const img = snap && snap.fields && snap.fields.image && snap.fields.image.status === 'verified' ? snap.fields.image.value : null;
    return {
      id: p.id, asin: p.asin, sku: p.sku || '', site: p.site, siteLabel: siteName(p.site),
      group: p.group || '', name: short(p.titleSnapshot || p.asin, 70),
      image: img, price: num(p.lastPrice), currency: num(p.lastPrice) > 1000 ? 'JPY' : 'USD',
      bsr: (p.lastBsr && p.lastBsr.rank) || null,
      stars: num(p.lastStars), ratings: num(p.lastRatings),
      status: p.enabled === false ? '停止监控' : '监控中',
      lastAt: p.lastSuccessAt || null
    };
  });

  // 竞品维度：竞品库 + 竞品分组
  const compGroups = arr(s.competitorGroups).map(function (g) {
    return { id: g.id, label: g.label || ('竞品组 ' + g.id), ownedAsin: g.ownedAsin, site: g.site };
  });
  const relations = arr(s.competitorRelations);
  const compProducts = arr(s.competitorProducts);
  const compSnaps = arr(s.competitorSnapshots);
  const seen = {};
  const competitors = [];
  compProducts.forEach(function (c) {
    const key = (c.asin || '') + '|' + (c.site || '');
    if (!c.asin || seen[key]) return; seen[key] = 1;
    const snap = compSnaps.filter(function (x) { return x.asin === c.asin && x.site === c.site; })
      .sort(function (a, b) { return String(b.collectedAt).localeCompare(String(a.collectedAt)); })[0];
    competitors.push({ asin: c.asin, site: c.site, siteLabel: siteName(c.site), name: short(c.title || c.name || c.asin, 70),
      brand: c.brand || '', price: num((snap || c).price || c.lastPrice),
      bsr: (snap && snap.bsr && snap.bsr.rank) || null,
      stars: num((snap || c).stars), ratings: num((snap || c).ratings),
      source: '竞品库（已采集）', available: true });
  });
  relations.forEach(function (r) {
    const key = (r.asin || '') + '|' + (r.site || '');
    if (!r.asin || seen[key]) return; seen[key] = 1;
    competitors.push({ asin: r.asin, site: r.site, siteLabel: siteName(r.site), name: short(r.title || r.asin, 70),
      brand: r.brand || '', price: null, bsr: null, stars: null, ratings: null,
      source: '竞品关系（未采集）', available: false });
  });

  return {
    ok: true, sites: sites.map(function (c) { return { code: c, name: siteName(c) }; }),
    stores: stores, dataTypes: dataTypes, ranges: RANGES,
    listings: listings, listingData: LISTING_DATA,
    competitors: competitors, competitorGroups: compGroups, competitorData: COMP_DATA,
    sync: sync,
    note: '所有可选项均来自工作台真实落库数据；标为「未接入」的数据类型不会用于分析，也不会被估算填充。'
  };
}

/* ---------------- 空上下文 ---------------- */
function emptyContext() {
  return {
    store: { site: '', storeId: '', storeName: '', allProducts: true, groups: [] },
    range: { key: '7d', label: '最近 7 天', start: null, end: null },
    dataTypes: [],
    listings: [],
    listingData: [],
    competitors: [],
    competitorData: [],
    updatedAt: null
  };
}

/* 规范化并补全月份日期 */
function normalize(ctx) {
  const c = Object.assign(emptyContext(), ctx || {});
  c.store = Object.assign(emptyContext().store, c.store || {});
  c.range = Object.assign(emptyContext().range, c.range || {});
  ['dataTypes', 'listings', 'listingData', 'competitors', 'competitorData'].forEach(function (k) {
    c[k] = arr(c[k]).filter(function (x) { return x !== null && x !== undefined; });
  });
  if (!c.range.start || !c.range.end) {
    const r = RANGES.find(function (x) { return x.key === c.range.key; }) || RANGES[2];
    const end = new Date();
    if (r.offset) end.setDate(end.getDate() - r.offset);
    const start = new Date(end);
    if (r.days) start.setDate(start.getDate() - (r.days - 1));
    const f = function (d) { return d.toISOString().slice(0, 10); };
    c.range.start = f(start); c.range.end = f(end); c.range.label = r.label;
  }
  c.updatedAt = now();
  return c;
}

/* 计算上下文摘要：给前端标签 + 给 Agent 的提示 */
function summarize(ctx) {
  const c = normalize(ctx);
  const s = store.load();
  const labels = [];
  const storeLabel = c.store.storeName || (c.store.site ? c.store.site + ' 站点店铺' : '');
  if (storeLabel) labels.push({ key: 'store', label: '店铺：' + storeLabel, value: storeLabel });
  if (c.range.key) labels.push({ key: 'range', label: '时间：' + c.range.label + '（' + c.range.start + ' ~ ' + c.range.end + '）', value: c.range.key });
  if (c.dataTypes.length) {
    const names = c.dataTypes.map(function (k) {
      const d = DATA_TYPES.find(function (x) { return x.key === k; });
      return d ? d.label : k;
    });
    labels.push({ key: 'data', label: '数据：' + names.join('、'), value: c.dataTypes.join(',') });
  }
  if (c.listings.length) {
    labels.push({ key: 'listings', label: '自家商品：' + c.listings.length + ' 个 ASIN', value: c.listings.join(',') });
    if (c.listingData.length) {
      const names = c.listingData.map(function (k) {
        const d = LISTING_DATA.find(function (x) { return x.key === k; });
        return d ? d.label : k;
      });
      labels.push({ key: 'listingData', label: '商品数据：' + names.slice(0, 4).join('、') + (names.length > 4 ? ' 等' : ''), value: c.listingData.join(',') });
    }
  }
  if (c.competitors.length) {
    labels.push({ key: 'competitors', label: '竞品：' + c.competitors.length + ' 个 ASIN', value: c.competitors.join(',') });
    if (c.competitorData.length) {
      const names = c.competitorData.map(function (k) {
        const d = COMP_DATA.find(function (x) { return x.key === k; });
        return d ? d.label : k;
      });
      labels.push({ key: 'competitorData', label: '竞品数据：' + names.slice(0, 4).join('、') + (names.length > 4 ? ' 等' : ''), value: c.competitorData.join(',') });
    }
  }

  // 真实可用性检查
  const unavailable = [];
  c.dataTypes.forEach(function (k) {
    const d = DATA_TYPES.find(function (x) { return x.key === k; });
    if (!d || !d.tool) unavailable.push((d ? d.label : k) + '（无数据源）');
  });
  LISTING_DATA.forEach(function (d) {
    if (c.listingData.indexOf(d.key) >= 0 && !d.ok) unavailable.push('Listing ' + d.label + '（未接入）');
  });
  COMP_DATA.forEach(function (d) {
    if (c.competitorData.indexOf(d.key) >= 0 && !d.ok) unavailable.push('竞品 ' + d.label + '（未接入）');
  });

  // 摘要文本给模型
  const txt = [
    storeLabel ? '店铺：' + storeLabel : '店铺：未选择',
    '时间范围：' + c.range.label + '（' + c.range.start + ' ~ ' + c.range.end + '）',
    c.store.allProducts ? '商品范围：全部监控商品' : ('商品范围：分组 ' + (c.store.groups || []).join('、')),
    c.dataTypes.length ? '数据类型：' + c.dataTypes.join('、') : '数据类型：未选择',
    c.listings.length ? '自家 ASIN：' + c.listings.join('、') : '自家 ASIN：未选择',
    c.competitors.length ? '竞品 ASIN：' + c.competitors.join('、') : '竞品 ASIN：未选择',
    unavailable.length ? '不可用数据：' + unavailable.join('；') : '不可用数据：无'
  ].join('\n');

  // 是否足够启动分析
  const hasSubject = !!storeLabel || c.listings.length > 0 || c.competitors.length > 0;
  const ready = hasSubject && (c.range.key ? true : false);

  return {
    ok: true, context: c, labels: labels,
    unavailable: unavailable, ready: ready,
    missing: ready ? [] : (hasSubject ? ['时间范围'] : ['店铺 / 自家商品 / 竞品（至少选择一项）']),
    prompt: txt,
    counts: { listings: c.listings.length, competitors: c.competitors.length, dataTypes: c.dataTypes.length },
    products: arr(s.products).length
  };
}

/* 生成不可变快照（用于历史报告追溯） */
function snapshot(ctx) {
  const sum = summarize(ctx);
  return {
    at: now(), ready: sum.ready,
    store: sum.context.store, range: sum.context.range,
    dataTypes: sum.context.dataTypes.slice(),
    listings: sum.context.listings.slice(), listingData: sum.context.listingData.slice(),
    competitors: sum.context.competitors.slice(), competitorData: sum.context.competitorData.slice(),
    labels: sum.labels, unavailable: sum.unavailable, prompt: sum.prompt
  };
}

module.exports = { options, emptyContext, normalize, summarize, snapshot, DATA_TYPES, LISTING_DATA, COMP_DATA, RANGES, SITE_NAME };
