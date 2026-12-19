/* 关键词监控助手 · 后端数据层
 *
 * 两个业务页面共用一套底层数据：
 *   自然关键词（SEO）：自然排名历史、流量关联、Listing 覆盖、排名异常
 *   广告关键词（SP）：广告排位、CPC、ACoS/ROAS/利润 ROI、排位价值、CPC 盈利测算
 *
 * 设计原则（对照 PRD 十一、十二）：
 *  1) 所有关键词建立独立历史档案，按「站点+店铺+子ASIN+标准化关键词+采集时间」唯一，不覆盖不丢
 *  2) 广告数据按 campaign/adgroup/匹配方式独立保存，不同结构不合并归因
 *  3) 未接通的数据源明确标记 unavailable/missing，不填 0、不用模拟数据冒充实盘
 *  4) 样本不足时返回 insufficient，不强行推荐「最佳排位」
 *  5) 运营操作一次录入，按影响范围自动关联到相关关键词
 */
'use strict';
const store = require('./store');
const U = require('./util');

/* ---------------- 常量 ---------------- */
const SITES = { JP: 'Amazon 日本站', US: 'Amazon 美国站', UK: 'Amazon 英国站', DE: 'Amazon 德国站' };

const KW_CATEGORIES = [
  { key: 'core', name: '核心词' },
  { key: 'exact', name: '精准词' },
  { key: 'long', name: '长尾词' },
  { key: 'ad', name: '推广词' },
  { key: 'custom', name: '自定义分组' }
];

const IMPORTANCE = [{ key: 'high', name: '高' }, { key: 'mid', name: '中' }, { key: 'low', name: '低' }];

const OP_TYPES = [
  { key: 'ads_bid', name: '调整广告竞价', group: 'SP 广告操作' },
  { key: 'ads_budget', name: '调整广告预算', group: 'SP 广告操作' },
  { key: 'ads_placement', name: '调整位置系数', group: 'SP 广告操作' },
  { key: 'ads_exact', name: '新增精准投放', group: 'SP 广告操作' },
  { key: 'ads_negative', name: '添加否定词', group: 'SP 广告操作' },
  { key: 'coupon', name: 'Coupon', group: '优惠与促销' },
  { key: 'deal', name: 'Deal', group: '优惠与促销' },
  { key: 'member', name: '会员折扣', group: '优惠与促销' },
  { key: 'promo', name: '限时促销', group: '优惠与促销' },
  { key: 'listing_title', name: '修改标题', group: 'Listing 优化' },
  { key: 'listing_points', name: '修改五点', group: 'Listing 优化' },
  { key: 'listing_image', name: '修改主图', group: 'Listing 优化' },
  { key: 'listing_aplus', name: '修改 A+', group: 'Listing 优化' },
  { key: 'listing_st', name: '修改 Search Terms', group: 'Listing 优化' },
  { key: 'price_up', name: '涨价', group: '价格调整' },
  { key: 'price_down', name: '降价', group: '价格调整' },
  { key: 'price_reset', name: '恢复原价', group: '价格调整' },
  { key: 'stock_out', name: '缺货', group: '库存变化' },
  { key: 'stock_in', name: '补货', group: '库存变化' },
  { key: 'offsite_aff', name: '红人推广', group: '站外推广' },
  { key: 'offsite_social', name: '社媒推广', group: '站外推广' },
  { key: 'offsite_other', name: '站外引流', group: '站外推广' }
];

const TASK_STATUS = ['待处理', '处理中', '待审核', '观察中', '已完成', '已关闭'];

/* 广告前贡献利润率默认值（35%）。产品档案里配置了 marginRate 时按产品走，
 * 这里只是没有产品配置时的兜底，并且必须在 UI 上标明假设值。 */
const MARGIN = 0.35;

/* 自然排名异常规则（PRD 5.7） */
const SEO_RULES = [
  { key: 'drop_1d', name: '单日排名下降', desc: '下降超过 N 位', param: 5, unit: '位', on: true },
  { key: 'drop_3d', name: '连续排名下降', desc: '连续 N 天下降', param: 3, unit: '天', on: true },
  { key: 'out_of_page1', name: '核心词跌出首页', desc: '排名 > 阈值自动触发', param: 20, unit: '位', on: true },
  { key: 'miss_target', name: '未达到目标排名', desc: '超过观察周期仍未达标', param: 14, unit: '天', on: false },
  { key: 'rival_over', name: '竞品排名反超', desc: '指定竞品超过自家', param: null, unit: '', on: false },
  { key: 'rank_traffic', name: '排名与流量异常', desc: '同期变化超过阈值', param: null, unit: '%', on: false },
  { key: 'promo_ineff', name: '推广效果异常', desc: '广告投入增加但排名未改善', param: null, unit: '%', on: false },
  { key: 'listing_ineff', name: 'Listing 优化异常', desc: '修改后排名持续下降', param: 3, unit: '天', on: false }
];

/* 广告异常规则（PRD 6.9） */
const ADS_RULES = [
  { key: 'cpc_up', name: 'CPC 异常上涨', desc: '较历史基线上涨', param: 30, unit: '%', on: true },
  { key: 'rank_down', name: '广告排位下降', desc: '下降超过 N 位', param: 3, unit: '位', on: true },
  { key: 'acos_over', name: 'ACoS 超标', desc: '超过产品目标值', param: null, unit: '%', on: true },
  { key: 'roi_miss', name: '利润 ROI 不达标', desc: '低于产品设定值', param: null, unit: '%', on: true },
  { key: 'no_order', name: '高花费无订单', desc: '超过允许获客成本', param: 3, unit: '天', on: true },
  { key: 'value_drop', name: '排位价值下降', desc: '排位提高但成本收益恶化', param: null, unit: '', on: false },
  { key: 'low_exposure', name: '高转化低曝光', desc: '存在潜在推广机会', param: null, unit: '', on: false },
  { key: 'nat_ads', name: '自然与广告异常', desc: '广告投入增长但自然排名下降', param: null, unit: '', on: false }
];

/* 数据源状态：未接通的必须如实标记 */
const SOURCES = {
  xydc: { key: 'xydc', name: '西柚 MCP', what: '自然关键词排名、搜索量、Listing 内容', status: 'ready' },
  amazonAds: { key: 'amazonAds', name: 'Amazon Ads API', what: '广告排位、实际 CPC、曝光点击订单、ACoS/ROAS', status: 'unavailable',
    need: '需要 Amazon Ads API 授权：advertising::campaign_management 与 Report 权限、profileId、以及店铺授权' },
  businessReport: { key: 'businessReport', name: 'SP-API 业务报表', what: 'ASIN Sessions、转化率、销量', status: 'unavailable',
    need: '需要 SP-API 授权：Selling Partner Insights 角色 + Business Report 权限' },
  amazonAttribution: { key: 'amazonAttribution', name: 'Amazon 官方广告位置报表', what: '搜索首页顶部 / 其余搜索 / 商品页面 的位置级表现', status: 'unavailable',
    need: '需要 Ads API 的广告位置（Placement）报表权限；且官方报表以广告活动为粒度，不能直接当单关键词排位收益' }
};

/* ---------------- 基础工具 ---------------- */
function arr(x) { return Array.isArray(x) ? x : []; }
function num(v) { const n = U.num(v); return n === null ? null : n; }
function round(v, d) { return v === null || v === undefined || isNaN(v) ? null : Math.round(v * Math.pow(10, d === undefined ? 2 : d)) / Math.pow(10, d === undefined ? 2 : d); }
function siteName(k) { return SITES[k] || k || '—'; }
function money(v, site) {
  if (v === null || v === undefined || isNaN(v)) return '—';
  const sym = site === 'JP' ? '¥' : '$';
  return sym + Number(v).toLocaleString('zh-CN', { maximumFractionDigits: 0 });
}
/* 关键词标准化：全角半角、空白、大小写（日文关键词不转小写会重复） */
function normKw(s) {
  return String(s || '')
    .replace(/[\uFF01-\uFF5E]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
    .replace(/\u3000/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}
/* 唯一标识：站点+店铺+子ASIN+标准化关键词+日期
 * 同一天多次采集不覆盖：daily 记录（每天一条基准，用于趋势）
 * 每次采集另外写进 kwRankHistory 的批次流水（batch），保留全部原始记录 */
function rankKey(r) {
  return [r.site || '', r.shop || '', r.asin || '', normKw(r.keyword), String(r.date || '')].join('|');
}
/* 广告记录唯一：再加 campaign/adgroup/匹配方式 */
function adsKey(r) {
  return [r.site || '', r.shop || '', r.asin || '', normKw(r.keyword), normKw(r.searchTerm || ''),
    r.campaignId || r.campaign || '', r.adgroupId || r.adgroup || '', r.matchType || '', String(r.date || '')].join('|');
}

/* ---------------- 产品档案 ---------------- */
function listProducts(s, filter) {
  filter = filter || {};
  return arr(s.kwProducts).filter(function (p) {
    if (filter.site && p.site !== filter.site) return false;
    if (filter.shop && p.shop !== filter.shop) return false;
    return true;
  }).sort(function (a, b) { return (a.order || 999) - (b.order || 999); });
}

/* 重点产品卡：监控词数 / 异常数 / 待办数 */
function productCards(s, filter) {
  const prods = listProducts(s, filter);
  return prods.map(function (p) {
    const kws = arr(s.kwKeywords).filter(function (k) { return k.productId === p.id; });
    const kwIds = kws.map(function (k) { return k.id; });
    const alerts = arr(s.kwAlerts).filter(function (a) {
      return kwIds.indexOf(a.keywordId) >= 0 && a.state !== '已关闭' && a.state !== '已解决';
    });
    const todos = arr(s.kwTodos).filter(function (t) {
      return t.productId === p.id && t.status !== '已完成' && t.status !== '已关闭';
    });
    return {
      id: p.id, name: p.name, asin: p.asin, parentAsin: p.parentAsin || '',
      site: p.site, siteName: siteName(p.site), shop: p.shop || '',
      image: p.image || '', enabled: p.enabled !== false, order: p.order,
      keywordCount: kws.length, alertCount: alerts.length, todoCount: todos.length,
      lastCollectAt: p.lastCollectAt || null, lastStatus: p.lastStatus || null,
      group: p.group || '',
      /* 经营参数：CPC 测算与利润 ROI 需要 */
      price: p.price === undefined ? null : p.price,
      marginRate: p.marginRate === undefined ? null : p.marginRate,
      targetAcos: p.targetAcos === undefined ? null : p.targetAcos,
      targetCpc: p.targetCpc === undefined ? null : p.targetCpc
    };
  });
}

function productDetail(s, id) {
  const p = arr(s.kwProducts).find(function (x) { return x.id === id; });
  if (!p) return null;
  const kws = arr(s.kwKeywords).filter(function (k) { return k.productId === id; });
  return { product: p, keywords: kws };
}

/* ---------------- 关键词档案 ---------------- */
function listKeywords(s, q) {
  q = q || {};
  let rows = arr(s.kwKeywords);
  if (q.productId) rows = rows.filter(function (k) { return k.productId === q.productId; });
  if (q.category) rows = rows.filter(function (k) { return k.category === q.category; });
  if (q.importance) rows = rows.filter(function (k) { return k.importance === q.importance; });
  if (q.status) rows = rows.filter(function (k) { return (k.status || 'enabled') === q.status; });
  if (q.text) {
    const t = normKw(q.text);
    rows = rows.filter(function (k) { return normKw(k.keyword).indexOf(t) >= 0 || String(k.keywordZh || '').indexOf(q.text) >= 0; });
  }
  return rows;
}

/* 取某关键词在指定日期之前/当天最近一条自然排名 */
function latestRank(s, kwId, date, includeSame) {
  const rows = arr(s.kwRankHistory).filter(function (r) { return r.keywordId === kwId && r.kind !== 'batch'; })
    .sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
  if (!date) return rows[0] || null;
  if (includeSame) return rows.filter(function (r) { return String(r.date) <= String(date); })[0] || null;
  return rows.filter(function (r) { return String(r.date) < String(date); })[0] || null;
}

/* 关键词当前状态汇总：今日/昨日/7日前/30日前 + 历史最佳 + 趋势序列 */
function keywordView(s, kw, ctx) {
  ctx = ctx || {};
  const allRank = arr(s.kwRankHistory).filter(function (r) { return r.keywordId === kw.id; });
  const hist = allRank.filter(function (r) { return r.kind !== 'batch'; })
    .sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
  /* 批次流水：同一天多次采集时，用最近两次批次算「较上次」变化 */
  const batchRows = allRank.filter(function (r) { return r.kind === 'batch'; })
    .sort(function (a, b) { return String(a.collectedAt).localeCompare(String(b.collectedAt)); });
  const ads = arr(s.kwAdsHistory).filter(function (r) { return r.keywordId === kw.id; })
    .sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });

  const latest = hist[hist.length - 1] || null;
  const prevDay = hist.length > 1 ? hist[hist.length - 2] : null;
  const cur = latest ? latest.organic : null;
  /* 「较上次」优先用批次流水（同一天多次采集也能看出变化）；
   * 没有批次时退回上一天的日基准 */
  const lastBatches = batchRows.filter(function (r) { return r.organic !== null; });
  const prev = lastBatches.length > 1
    ? { organic: lastBatches[lastBatches.length - 2].organic, date: lastBatches[lastBatches.length - 2].date,
        at: lastBatches[lastBatches.length - 2].collectedAt, kind: 'batch' }
    : (prevDay ? { organic: prevDay.organic, date: prevDay.date, kind: 'daily' } : null);
  const yesterday = prev ? prev.organic : null;

  function pickDaysAgo(n) {
    if (!latest) return null;
    const target = new Date(latest.date);
    target.setDate(target.getDate() - n);
    const iso = target.toISOString().slice(0, 10);
    const hit = hist.filter(function (r) { return r.date <= iso; }).pop();
    return hit ? hit.organic : null;
  }
  const d7 = pickDaysAgo(7), d30 = pickDaysAgo(30);
  const best = hist.reduce(function (m, r) {
    if (r.organic === null || r.organic === undefined) return m;
    return m === null || r.organic < m ? r.organic : m;
  }, null);

  const delta = (cur !== null && yesterday !== null) ? (yesterday - cur) : null; // 正数=上升

  /* 最新一条广告数据（若有） */
  const lastAds = ads[ads.length - 1] || null;

  /* Listing 覆盖（最近一次采集） */
  const cov = arr(s.kwListingCoverage).filter(function (c) { return c.keywordId === kw.id; })
    .sort(function (a, b) { return String(b.checkedAt).localeCompare(String(a.checkedAt)); })[0] || null;

  /* 最近运营操作 */
  const ops = arr(s.kwOps).filter(function (o) { return arr(o.keywordIds).indexOf(kw.id) >= 0; })
    .sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });

  /* 当前异常 */
  const alerts = arr(s.kwAlerts).filter(function (a) {
    return a.keywordId === kw.id && a.state !== '已关闭' && a.state !== '已解决';
  }).sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });

  /* 关键词状态文案 */
  let status = '正常', statusTone = 'green';
  if (alerts.length) {
    const top = alerts[0];
    status = top.state === '待处理' ? '待处理' : '排名下降';
    statusTone = top.state === '待处理' ? 'orange' : 'red';
  }

  return {
    id: kw.id, productId: kw.productId, asin: kw.asin, site: kw.site, shop: kw.shop,
    keyword: kw.keyword, keywordZh: kw.keywordZh || '', category: kw.category, categoryName: catName(kw.category),
    importance: kw.importance, importanceName: impName(kw.importance),
    searchVolume: kw.searchVolume === undefined ? null : kw.searchVolume,
    searchVolumeSource: kw.searchVolumeSource || '',
    searchVolumeChange: kw.searchVolumeChange === undefined ? null : kw.searchVolumeChange,
    targetRank: kw.targetRank === undefined ? null : kw.targetRank,
    targetAdPos: kw.targetAdPos || '',
    targetCpc: kw.targetCpc === undefined ? null : kw.targetCpc,
    targetAcos: kw.targetAcos === undefined ? null : kw.targetAcos,
    targetRoi: kw.targetRoi === undefined ? null : kw.targetRoi,
    freq: kw.freq || 'daily', owner: kw.owner || '', status: kw.status || 'enabled',
    current: cur, yesterday: yesterday, d7: d7, d30: d30, best: best,
    delta: delta,
    /* 广告联动 */
    adPos: lastAds ? lastAds.adPos : null,
    adCpc: lastAds ? lastAds.cpc : null,
    adOrders: lastAds ? lastAds.orders : null,
    /* Listing 覆盖 */
    coverTitle: cov ? cov.title : null,
    coverPoints: cov ? cov.points : null,
    coverDesc: cov ? cov.desc : null,
    coverST: cov ? cov.searchTerms : null,
    coverSuggestion: cov ? cov.suggestion : '',
    coverCheckedAt: cov ? cov.checkedAt : null,
    /* 运营记录 */
    lastOp: ops[0] || null, opCount: ops.length,
    /* 异常 */
    alertState: status, alertTone: statusTone, alerts: alerts.length,
    /* 趋势序列（画图用） */
    trend: hist.map(function (r) {
      return { date: r.date, rank: r.organic, page: r.organicPage, adPos: r.adPos, status: r.status, source: r.source };
    }),
    adsTrend: ads.map(function (r) { return { date: r.date, adPos: r.adPos, cpc: r.cpc, orders: r.orders }; })
  };
}

function catName(k) { const c = KW_CATEGORIES.find(function (x) { return x.key === k; }); return c ? c.name : (k || '—'); }
function impName(k) { const i = IMPORTANCE.find(function (x) { return x.key === k; }); return i ? i.name : (k || '—'); }

/* ---------------- 指标计算（PRD 6.8 公式） ---------------- */
const CALC = {
  /* 实际 CPC = 广告花费 ÷ 点击量 */
  cpc(spend, clicks) {
    if (!clicks) return null;
    return round(spend / clicks, 2);
  },
  /* ACoS = 广告花费 ÷ 广告销售额 */
  acos(spend, sales) {
    if (!sales) return null;
    return round(spend / sales, 4);
  },
  /* ROAS = 广告销售额 ÷ 广告花费 */
  roas(sales, spend) {
    if (!spend) return null;
    return round(sales / spend, 2);
  },
  /* 目标 CPC = 预计每次转化销售额 × CVR × 目标 ACoS */
  targetCpc(price, cvr, targetAcos) {
    if (price === null || cvr === null || targetAcos === null) return null;
    return round(price * cvr * targetAcos, 1);
  },
  /* 盈亏平衡 CPC = 预计每次转化贡献利润 × CVR */
  breakEvenCpc(price, marginRate, cvr) {
    if (price === null || marginRate === null || cvr === null) return null;
    return round(price * marginRate * cvr, 1);
  },
  /* 广告利润 ROI = (归因贡献利润 - 广告费) ÷ 广告费
   * 简化：假设每次转化买一件，归因贡献利润 = 订单数 × 售价 × 广告前贡献利润率 */
  profitRoi(orders, price, marginRate, spend) {
    if (!spend) return null;
    const gross = (orders || 0) * (price || 0) * (marginRate || 0);
    return round((gross - spend) / spend, 4);
  }
};

/* CPC 盈利测算器（PRD 6.8）
 * 关键口径：CPC 是「一次点击」的成本，而 ROI 要按「一个订单」算。
 * 获取一个订单需要 1/CVR 次点击，所以每单广告成本 = CPC ÷ CVR。
 * 直接拿 (售价×利润率 − CPC) ÷ CPC 会把点击成本当成订单成本，结果偏大十几倍。 */
function cpcCalculator(p) {
  p = p || {};
  const price = num(p.price), margin = num(p.marginRate), cvr = num(p.cvr), cpc = num(p.cpc), targetAcos = num(p.targetAcos);
  const target = CALC.targetCpc(price, cvr, targetAcos);
  const breakEven = CALC.breakEvenCpc(price, margin, cvr);
  /* 测算 ACoS = 每单广告成本 ÷ 售价 = CPC ÷ (售价 × CVR) */
  const acosNow = (cvr && cvr > 0 && price) ? round(cpc / (price * cvr), 4) : null;
  /* 测算利润 ROI = (每单贡献利润 − 每单广告成本) ÷ 每单广告成本 */
  const costPerOrder = (cvr && cvr > 0) ? cpc / cvr : null;
  const profitPerOrder = (price !== null && margin !== null) ? price * margin : null;
  const roiNow = (costPerOrder && profitPerOrder !== null)
    ? round((profitPerOrder - costPerOrder) / costPerOrder, 4) : null;

  const missing = [];
  if (price === null) missing.push('产品售价');
  if (margin === null) missing.push('广告前贡献利润率');
  if (cvr === null) missing.push('广告转化率');
  if (cpc === null) missing.push('实际 CPC');
  if (targetAcos === null) missing.push('目标 ACoS');

  let verdict = '', tone = 'gray';
  if (cpc !== null && breakEven !== null) {
    if (cpc > breakEven) { verdict = '当前 CPC 已高于盈亏平衡点，继续投放会亏钱'; tone = 'red'; }
    else if (target !== null && cpc > target) { verdict = '当前 CPC 盈利但超出目标 ACoS，需要优化'; tone = 'orange'; }
    else { verdict = '当前 CPC 测算盈利且达标'; tone = 'green'; }
  } else {
    verdict = '数据不足，无法判断（缺 ' + (missing.join('、') || '关键参数') + '）';
  }
  return {
    input: { price: price, marginRate: margin, cvr: cvr, cpc: cpc, targetAcos: targetAcos },
    targetCpc: target, breakEvenCpc: breakEven,
    acosNow: acosNow, roiNow: roiNow,
    costPerOrder: costPerOrder === null ? null : round(costPerOrder, 1),
    profitPerOrder: profitPerOrder === null ? null : round(profitPerOrder, 1),
    verdict: verdict, tone: tone, missing: missing,
    formula: [
      '实际 CPC = 广告花费 ÷ 点击量',
      '目标 CPC = 预计每次转化销售额 × CVR × 目标 ACoS',
      '盈亏平衡 CPC = 预计每次转化贡献利润 × CVR',
      '每单广告成本 = CPC ÷ CVR（获取一个订单需要的点击成本）',
      '测算 ACoS = 每单广告成本 ÷ 售价',
      '测算利润 ROI = (每单贡献利润 − 每单广告成本) ÷ 每单广告成本'
    ],
    note: '简化测算模型，假设每次转化购买一件商品。实际应使用真实归因销售额与贡献利润。'
  };
}

/* 广告排位价值评估（PRD 6.6） */
function placementValue(s, productId) {
  const rows = arr(s.kwAdsHistory).filter(function (r) {
    return r.adPos !== null && r.adPos !== undefined && (!productId || r.productId === productId);
  });
  const bands = [
    { key: 'p1', name: '第 1 位', min: 1, max: 1 },
    { key: 'p23', name: '第 2～3 位', min: 2, max: 3 },
    { key: 'p46', name: '第 4～6 位', min: 4, max: 6 },
    { key: 'p710', name: '第 7～10 位', min: 7, max: 10 }
  ];
  const out = bands.map(function (b) {
    const list = rows.filter(function (r) { return r.adPos >= b.min && r.adPos <= b.max; });
    const clicks = list.reduce(function (a, r) { return a + (r.clicks || 0); }, 0);
    const orders = list.reduce(function (a, r) { return a + (r.orders || 0); }, 0);
    const spend = list.reduce(function (a, r) { return a + (r.spend || 0); }, 0);
    const sales = list.reduce(function (a, r) { return a + (r.sales || 0); }, 0);
    const cpc = CALC.cpc(spend, clicks);
    const cvr = clicks ? round(orders / clicks, 4) : null;
    const acos = CALC.acos(spend, sales);
    /* 贡献利润 = 订单数 × 客单价 × 广告前贡献利润率；不能用「销售额×利润率」，
     * 因为销售额已包含广告带来的收入，直接乘会把广告费重复计入 */
    const aov = orders ? sales / orders : null;
    const roi = (spend && aov !== null) ? round((orders * aov * MARGIN - spend) / spend, 4) : null;
    /* 样本可信度：点击量决定 */
    let confidence = '样本不足', tone = 'gray';
    if (clicks >= 200) { confidence = '高'; tone = 'green'; }
    else if (clicks >= 50) { confidence = '中'; tone = 'blue'; }
    else if (clicks > 0) { confidence = '低'; tone = 'orange'; }
    return {
      key: b.key, name: b.name, observations: list.length, clicks: clicks, orders: orders,
      spend: round(spend, 0), sales: round(sales, 0),
      cpc: cpc, cvr: cvr, acos: acos, roi: roi,
      confidence: confidence, tone: tone,
      usable: clicks >= 50 && orders >= 5,
      note: clicks === 0 ? '无观测数据' : (clicks < 50 ? '样本不足，暂无法评估' : (orders < 5 ? '订单样本过少，仅供参考' : ''))
    };
  });
  const usable = out.filter(function (b) { return b.usable; });
  let recommendation = '各排位区间样本均不足，暂无法给出排位建议。建议先积累至少 50 次点击/区间的数据。';
  let best = null;
  if (usable.length) {
    best = usable.slice().sort(function (a, b) {
      /* 优先利润 ROI，其次 ACoS 低 */
      if (b.roi !== b.roi) return 0;
      if ((b.roi || -9) !== (a.roi || -9)) return (b.roi || -9) - (a.roi || -9);
      return (a.acos || 9) - (b.acos || 9);
    })[0];
    recommendation = '样本可用区间中，' + best.name + ' 的利润 ROI 与 ACoS 组合最好（ROI ' +
      (best.roi === null ? '—' : (best.roi * 100).toFixed(1) + '%') + '，ACoS ' +
      (best.acos === null ? '—' : (best.acos * 100).toFixed(1) + '%') +
      '）。建议优先测试维持该排位附近，而不是盲目抢第一位。';
  }
  return {
    bands: out,
    bestBand: best ? best.key : null,
    recommendation: recommendation,
    totalObservations: rows.length,
    source: rows.length ? '历史观测数据（广告报表）' : '无数据',
    caveat: '第三方采样得到的具体广告排位 ≠ Amazon 官方归因位置。官方位置报表以广告活动为粒度，不能直接把活动级收益当作单关键词排位收益。'
  };
}

/* 官方广告位置分析（PRD 6.7）：无 Ads API 时如实返回未接入 */
function officialPlacements() {
  return {
    available: false,
    source: SOURCES.amazonAttribution,
    rows: [],
    message: '未接入 Amazon Ads API 的广告位置报表，无法给出「搜索首页顶部 / 其余搜索位置 / 商品页面」级的 CPC / CVR / ACoS / ROAS / 利润。',
    need: SOURCES.amazonAttribution.need
  };
}

/* ---------------- 运营操作记录 ---------------- */
/* 新建操作：按影响范围解析出受影响的关键词 ID */
function resolveAffectedKeywords(s, op) {
  const scope = op.scope || 'keyword';
  if (scope === 'keyword') return arr(op.keywordIds);
  if (scope === 'product') {
    /* 整个 ASIN：关联该产品下所有监控关键词（PRD 7.3） */
    return arr(s.kwKeywords).filter(function (k) { return k.productId === op.productId; }).map(function (k) { return k.id; });
  }
  if (scope === 'all') {
    return arr(s.kwKeywords).map(function (k) { return k.id; });
  }
  return arr(op.keywordIds);
}

function createOp(p) {
  p = p || {};
  const s = store.load();
  const typeDef = OP_TYPES.find(function (t) { return t.key === p.type; });
  if (!typeDef) return { ok: false, error: '未知的操作类型：' + p.type };
  const op = {
    id: U.id('kwo'),
    at: String(p.at || U.now()),
    operator: String(p.operator || '当前运营').slice(0, 40),
    scope: ['keyword', 'product', 'all'].indexOf(p.scope) >= 0 ? p.scope : 'keyword',
    productId: p.productId || '',
    keywordIds: arr(p.keywordIds),
    adsCampaign: String(p.adsCampaign || '').slice(0, 80),
    type: p.type, typeName: typeDef.name, typeGroup: typeDef.group,
    before: String(p.before || '').slice(0, 200),
    after: String(p.after || '').slice(0, 200),
    reason: String(p.reason || '').slice(0, 400),
    expect: String(p.expect || '').slice(0, 400),
    reviewDays: Number(p.reviewDays) || 7,
    remark: String(p.remark || '').slice(0, 800),
    attachments: arr(p.attachments),
    affected: [],
    reviewState: '观察中',
    createdAt: U.now()
  };
  op.affected = resolveAffectedKeywords(s, op);
  s.kwOps = arr(s.kwOps).concat([op]);
  /* 自动建立观察任务（PRD 9.2） */
  const due = new Date(op.at);
  due.setDate(due.getDate() + op.reviewDays);
  s.kwReviews = arr(s.kwReviews).concat([{
    id: U.id('kwr'), opId: op.id, productId: op.productId,
    keywordIds: op.affected, reviewDays: op.reviewDays,
    dueAt: due.toISOString(), state: '观察中', createdAt: U.now(),
    baseline: op.affected.map(function (kid) {
      const r = latestRank(s, kid, String(op.at).slice(0, 10), true);
      return { keywordId: kid, rank: r ? r.organic : null, date: r ? r.date : null };
    })
  }]);
  store.save(s);
  return { ok: true, op: op, affectedCount: op.affected.length };
}

function listOps(s, q) {
  q = q || {};
  let rows = arr(s.kwOps);
  if (q.productId) rows = rows.filter(function (o) { return o.productId === q.productId || arr(o.affected).some(function (kid) {
    const k = arr(s.kwKeywords).find(function (x) { return x.id === kid; });
    return k && k.productId === q.productId;
  }); });
  if (q.keywordId) rows = rows.filter(function (o) { return arr(o.affected).indexOf(q.keywordId) >= 0; });
  if (q.type) rows = rows.filter(function (o) { return o.type === q.type; });
  return rows.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
}

/* 效果复盘（PRD 9.2）：对比操作前 vs 操作后 */
function reviewReport(p) {
  const s = store.load();
  const rv = arr(s.kwReviews).find(function (x) { return x.id === (p && p.id); }) ||
    arr(s.kwReviews).find(function (x) { return x.opId === (p && p.opId); });
  if (!rv) return { ok: false, error: '未找到复盘记录' };
  const op = arr(s.kwOps).find(function (o) { return o.id === rv.opId; });
  const rows = rv.keywordIds.map(function (kid) {
    const kw = arr(s.kwKeywords).find(function (k) { return k.id === kid; });
    if (!kw) return null;
    const base = arr(rv.baseline).find(function (b) { return b.keywordId === kid; });
    const before = base ? base.rank : null;
    const afterRec = latestRank(s, kid, null, true);
    const after = afterRec ? afterRec.organic : null;
    let delta = null, verdict = '样本不足', note = '';
    if (before !== null && after !== null) {
      delta = before - after; // 正数=排名提升
      /* 操作当天就复盘没有意义：观察期还没走完，早期数据不能代表效果 */
      const opDay = String(op.at).slice(0, 10);
      const afterDay = afterRec ? afterRec.date : '';
      if (afterDay === opDay || (base && base.date === afterDay)) {
        verdict = '样本不足';
        note = '观察期未走完（操作日与最新采集同一天）';
      } else if (delta >= 5) verdict = '达标';
      else if (delta > 0) verdict = '部分达标';
      else if (delta === 0) verdict = '部分达标';
      else verdict = '未达标';
    }
    return {
      keywordId: kid, keyword: kw.keyword, keywordZh: kw.keywordZh || '',
      before: before, after: after, delta: delta, verdict: verdict, note: note,
      beforeDate: base ? base.date : null, afterDate: afterRec ? afterRec.date : null
    };
  }).filter(Boolean);
  const done = rows.filter(function (r) { return r.verdict !== '样本不足'; });
  const okCount = done.filter(function (r) { return r.verdict === '达标'; }).length;
  const partCount = done.filter(function (r) { return r.verdict === '部分达标'; }).length;
  const failCount = done.filter(function (r) { return r.verdict === '未达标'; }).length;
  let overall = '样本不足';
  if (done.length) {
    if (okCount >= done.length * 0.6) overall = '达标';
    else if (okCount + partCount >= done.length * 0.5) overall = '部分达标';
    else overall = '未达标';
  }
  const multiOp = arr(s.kwOps).filter(function (o) {
    const d1 = new Date(o.at).getTime(), d2 = new Date(op.at).getTime();
    return Math.abs(d1 - d2) < 3 * 86400000;
  }).length > 1;
  return {
    ok: true, review: rv, op: op,
    rows: rows,
    summary: { total: rows.length, ok: okCount, partial: partCount, fail: failCount, insufficient: rows.length - done.length },
    overall: overall,
    conclusion: overall === '样本不足'
      ? '观察期内缺少足够的排名数据，无法评估效果。'
      : (overall === '达标'
        ? '观察期内多数关键词排名改善，操作有效。'
        : (overall === '部分达标' ? '部分关键词改善，整体效果一般，建议继续观察。' : '观察期内排名未改善甚至下降，需要重新评估该操作。'))
      + (multiOp ? ' 注意：同一时间段存在多个运营动作，暂时无法确定各动作的独立贡献。' : '')
  };
}

/* ---------------- 异常识别（PRD 5.7 / 6.9） ---------------- */
function detectAlerts(s, productId, rules) {
  const r = rules || {};
  const alerts = [];
  const kws = arr(s.kwKeywords).filter(function (k) { return !productId || k.productId === productId; });
  kws.forEach(function (kw) {
    const hist = arr(s.kwRankHistory).filter(function (x) { return x.keywordId === kw.id && x.kind !== 'batch'; })
      .sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
    if (hist.length < 2) return;
    const cur = hist[hist.length - 1], prev = hist[hist.length - 2];
    /* 排名数字变大 = 名次下降。原写法 prev - cur 把「上升」当成了「下降」触发告警。 */
    const drop = (prev.organic !== null && cur.organic !== null) ? cur.organic - prev.organic : null;

    /* 单日排名下降 */
    if (r.drop_1d !== false && drop !== null && drop > (Number(r.drop_1d_param) || 5)) {
      alerts.push(mkAlert(kw, 'seo', 'drop_1d', '排名下降',
        '「' + kw.keyword + '」单日排名下降 ' + drop + ' 位（' + prev.organic + ' → ' + cur.organic + '）',
        drop >= 10 ? 'high' : 'mid', cur.date));
    }
    /* 连续下降 */
    if (r.drop_3d !== false && hist.length >= 4) {
      const last4 = hist.slice(-4);
      let consec = 0;
      for (let i = last4.length - 1; i > 0; i--) {
        if (last4[i].organic !== null && last4[i - 1].organic !== null && last4[i].organic > last4[i - 1].organic) consec++;
        else break;
      }
      if (consec >= (Number(r.drop_3d_param) || 3)) {
        alerts.push(mkAlert(kw, 'seo', 'drop_3d', '连续下降',
          '「' + kw.keyword + '」连续 ' + consec + ' 天排名下降', 'mid', cur.date));
      }
    }
    /* 核心词跌出首页 */
    const limit = Number(r.out_of_page1_param) || 20;
    if (r.out_of_page1 !== false && (kw.category === 'core' || kw.importance === 'high') &&
      cur.organic !== null && cur.organic > limit && (prev.organic === null || prev.organic <= limit)) {
      alerts.push(mkAlert(kw, 'seo', 'out_of_page1', '跌出首页',
        '核心词「' + kw.keyword + '」跌出首页（当前第 ' + cur.organic + ' 位）', 'high', cur.date));
    }
    /* 未达目标 */
    if (r.miss_target === true && kw.targetRank && cur.organic !== null && cur.organic > kw.targetRank) {
      alerts.push(mkAlert(kw, 'seo', 'miss_target', '未达目标',
        '「' + kw.keyword + '」当前第 ' + cur.organic + ' 位，未达到目标 Top ' + kw.targetRank, 'low', cur.date));
    }
  });
  return alerts;
}

function mkAlert(kw, kind, ruleKey, ruleName, text, severity, date) {
  return {
    id: 'kwa_' + normKw(kw.id + ruleKey + date).replace(/[^a-z0-9]/g, '').slice(0, 16),
    keywordId: kw.id, productId: kw.productId, asin: kw.asin, keyword: kw.keyword,
    kind: kind, ruleKey: ruleKey, ruleName: ruleName, text: text,
    severity: severity, date: date, state: '待处理', at: U.now()
  };
}

/* 写入异常（幂等：同关键词+规则+日期只留一条） */
function saveAlerts(list) {
  const s = store.load();
  s.kwAlerts = arr(s.kwAlerts);
  let added = 0;
  arr(list).forEach(function (a) {
    const hit = s.kwAlerts.find(function (x) { return x.id === a.id; });
    if (hit) { hit.text = a.text; hit.severity = a.severity; return; }
    s.kwAlerts.push(a); added++;
  });
  store.save(s);
  return { added: added, total: s.kwAlerts.length };
}

/* ---------------- 广告指标汇总（页面看板） ---------------- */
function adsSummary(s, q) {
  q = q || {};
  let rows = arr(s.kwAdsHistory);
  if (q.productId) rows = rows.filter(function (r) { return r.productId === q.productId; });
  if (q.from) rows = rows.filter(function (r) { return String(r.date) >= q.from; });
  if (q.to) rows = rows.filter(function (r) { return String(r.date) <= q.to; });
  if (!rows.length) {
    return { available: false, source: SOURCES.amazonAds, items: [], message: '未接入 Amazon Ads API，广告花费 / ACoS / CPC 等指标无真实数据。' };
  }
  const spend = rows.reduce(function (a, r) { return a + (r.spend || 0); }, 0);
  const sales = rows.reduce(function (a, r) { return a + (r.sales || 0); }, 0);
  const clicks = rows.reduce(function (a, r) { return a + (r.clicks || 0); }, 0);
  const orders = rows.reduce(function (a, r) { return a + (r.orders || 0); }, 0);
  const impr = rows.reduce(function (a, r) { return a + (r.impressions || 0); }, 0);
  return {
    available: true,
    spend: round(spend, 0), sales: round(sales, 0),
    acos: CALC.acos(spend, sales), roas: CALC.roas(sales, spend),
    cpc: CALC.cpc(spend, clicks), cvr: clicks ? round(orders / clicks, 4) : null,
    ctr: impr ? round(clicks / impr, 4) : null,
    clicks: clicks, orders: orders, impressions: impr,
    roi: (spend && orders) ? round((sales * MARGIN - spend) / spend, 4) : null,
    rows: rows.length
  };
}

/* ---------------- 采集记录（真实调用西柚 MCP 后写入） ---------------- */
function saveRankRows(rows, meta) {
  const s = store.load();
  s.kwRankHistory = arr(s.kwRankHistory);
  const index = {};
  s.kwRankHistory.forEach(function (r) {
    if (r.kind === 'batch') return;              /* 批次流水不参与日基准索引 */
    index[rankKey(r)] = r;
  });
  const batch = (meta && meta.runId) || U.id('kwb');
  let added = 0, updated = 0, appended = 0;
  arr(rows).forEach(function (r) {
    const key = rankKey(r);
    const base = {
      site: r.site, shop: r.shop || '', asin: r.asin, productId: r.productId || '',
      keywordId: r.keywordId, keyword: r.keyword, date: r.date,
      organic: r.organic === undefined ? null : r.organic,
      organicPage: r.organicPage === undefined ? null : r.organicPage,
      adPos: r.adPos === undefined ? null : r.adPos,
      status: r.status || 'ranked',
      source: r.source || 'xydc-mcp',
      collectedAt: U.now()
    };
    /* ① 日基准：同日重复采集时更新当天值（趋势用它，避免一天内多点是噪声） */
    if (index[key]) {
      Object.assign(index[key], base, { id: index[key].id, kind: 'daily' });
      updated++;
    } else {
      const rec = Object.assign({ id: U.id('kwrh'), kind: 'daily' }, base);
      s.kwRankHistory.push(rec); index[key] = rec; added++;
    }
    /* ② 批次流水：每次采集都追加一条，永不覆盖（审计与同日多次采集对比用） */
    s.kwRankHistory.push(Object.assign({ id: U.id('kwrb'), kind: 'batch', batch: batch }, base));
    appended++;
  });
  /* 只保留最近 20000 条流水，防止无限增长 */
  if (s.kwRankHistory.length > 20000) {
    const daily = s.kwRankHistory.filter(function (r) { return r.kind !== 'batch'; });
    const batches = s.kwRankHistory.filter(function (r) { return r.kind === 'batch'; });
    s.kwRankHistory = daily.concat(batches.slice(-15000));
  }
  if (meta && meta.productId) {
    const p = arr(s.kwProducts).find(function (x) { return x.id === meta.productId; });
    if (p) { p.lastCollectAt = U.now(); p.lastStatus = meta.status || 'ok'; }
  }
  store.save(s);
  return { added: added, updated: updated, appended: appended, total: s.kwRankHistory.length };
}

function saveAdsRows(rows) {
  const s = store.load();
  s.kwAdsHistory = arr(s.kwAdsHistory);
  const index = {};
  s.kwAdsHistory.forEach(function (r) { index[adsKey(r)] = r; });
  let added = 0, updated = 0;
  arr(rows).forEach(function (r) {
    const key = adsKey(r);
    const rec = {
      id: (index[key] && index[key].id) || U.id('kwad'),
      site: r.site, shop: r.shop || '', asin: r.asin, productId: r.productId || '',
      keywordId: r.keywordId || '', keyword: r.keyword || '', searchTerm: r.searchTerm || '',
      matchType: r.matchType || '', campaign: r.campaign || '', campaignId: r.campaignId || '',
      adgroup: r.adgroup || '', adgroupId: r.adgroupId || '', targetId: r.targetId || '',
      date: r.date,
      adPos: r.adPos === undefined ? null : r.adPos,
      bid: r.bid === undefined ? null : r.bid,
      cpc: r.cpc === undefined ? null : r.cpc,
      impressions: r.impressions || 0, clicks: r.clicks || 0,
      orders: r.orders || 0, sales: r.sales || 0, spend: r.spend || 0,
      source: r.source || 'manual-import', collectedAt: U.now()
    };
    if (index[key]) { Object.assign(index[key], rec, { id: index[key].id }); updated++; }
    else { s.kwAdsHistory.push(rec); index[key] = rec; added++; }
  });
  store.save(s);
  return { added: added, updated: updated, total: s.kwAdsHistory.length };
}

module.exports = {
  SITES, KW_CATEGORIES, IMPORTANCE, OP_TYPES, TASK_STATUS, SEO_RULES, ADS_RULES, SOURCES, CALC,
  normKw, rankKey, adsKey, siteName, money, round, num, catName, impName,
  listProducts, productCards, productDetail, listKeywords, latestRank, keywordView,
  cpcCalculator, placementValue, officialPlacements,
  createOp, listOps, reviewReport, resolveAffectedKeywords,
  detectAlerts, saveAlerts, saveRankRows, saveAdsRows, adsSummary
};
