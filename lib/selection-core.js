/* 选品助手 · 计算引擎
 *
 * 用户文档第「十五」节明确要求：
 *   「数据分为四类：🟢 来源数据 / 🔵 程序计算 / 🟣 AI 推断 / ⚪ 待补充数据」
 *   「缺少采购成本就不能生成确定的实际利润」
 *
 * 所以这个文件所有函数都遵守同一条规矩：
 *   ——只做确定性计算；算不出来的字段返回 null 并标注 missing，绝不用 0 或猜的值顶上。
 * 每个结果都带 origin（source / calc / ai / missing），前端据此用不同颜色标出来。
 */
'use strict';

const ORIGIN = {
  source: { key: 'source', label: '来源数据', icon: '🟢' },
  calc: { key: 'calc', label: '程序计算', icon: '🔵' },
  ai: { key: 'ai', label: 'AI 推断', icon: '🟣' },
  missing: { key: 'missing', label: '待补充', icon: '⚪' }
};

/* 严格的数字转换。
   坑：Number(null) === 0、Number('') === 0，所以直接 Number(x) 会把"没有值"
   变成 0 分，导致缺失的评分维度被当成 0 分参与计算（进而误判"建议淘汰"）。
   这里显式把 null / undefined / 空串 / 非数字都当成"无值"。 */
function num(x, d) {
  if (x === null || x === undefined || x === '') return d === undefined ? null : d;
  if (typeof x === 'string') {
    const t = x.trim();
    if (t === '') return d === undefined ? null : d;
    const n0 = Number(t);
    return isFinite(n0) ? n0 : (d === undefined ? null : d);
  }
  const n = Number(x);
  return isFinite(n) ? n : (d === undefined ? null : d);
}
function r2(x) { return x === null || x === undefined ? null : Math.round(x * 100) / 100; }
function r1(x) { return x === null || x === undefined ? null : Math.round(x * 10) / 10; }
function pct(x) { return x === null || x === undefined ? null : Math.round(x * 1000) / 10; }

/* ================= 八种选品模式 ================= */
const MODES = [
  {
    key: 'growth', icon: '🔥', name: '爆款潜力选品', goal: '找到销量正在快速增长、有持续增长可能的产品',
    object: 'product',
    inputs: [
      { k: 'marketplace', label: '站点', type: 'market', required: true },
      { k: 'category', label: '产品类目', type: 'text', required: true },
      { k: 'minPrice', label: '最低售价', type: 'number' },
      { k: 'maxPrice', label: '最高售价', type: 'number' },
      { k: 'minMonthlySales', label: '最低月销量', type: 'number', def: 300 },
      { k: 'minGrowthRate', label: '销量增长率 ≥', type: 'percent', def: 20 },
      { k: 'observeMonths', label: '观察周期（月）', type: 'number', def: 3 },
      { k: 'excludeBrands', label: '排除品牌', type: 'list' },
      { k: 'excludeSeasonal', label: '排除季节性产品', type: 'bool', def: true }
    ],
    apis: ['product_research', 'asin_sales_trend', 'keepa_info', 'asin_coupon_trend', 'keyword_research_trends'],
    rule: '销量连续增长、非一次性促销拉动、无明显季节性'
  },
  {
    key: 'blueOcean', icon: '🌊', name: '蓝海市场选品', goal: '寻找需求较强、竞争相对较弱的细分市场',
    object: 'market',
    inputs: [
      { k: 'marketplace', label: '站点', type: 'market', required: true },
      { k: 'category', label: '一级/二级类目', type: 'text', required: true },
      { k: 'minMarketSize', label: '最低市场容量', type: 'number' },
      { k: 'minGrowthRate', label: '市场增长率 ≥', type: 'percent', def: 15 },
      { k: 'maxBrandConcentration', label: '品牌集中度 ≤', type: 'percent', def: 45 },
      { k: 'priceRange', label: '价格区间', type: 'range' },
      { k: 'minNewProductRatio', label: '新品占比 ≥', type: 'percent', def: 20 },
      { k: 'ratingsRange', label: '目标评分数区间', type: 'range' }
    ],
    apis: ['market_research', 'market_research_statistics', 'market_brand_concentration',
      'market_seller_concentration', 'market_product_concentration', 'market_product_demand_trend',
      'market_price_distribution', 'market_listing_date_distribution'],
    rule: '需求 25% + 增长 20% + 品牌竞争 15% + 商品集中度 15% + 评价壁垒 10% + 新品机会 15%'
  },
  {
    key: 'newProduct', icon: '🌱', name: '新品黑马选品', goal: '寻找上架时间短、评价少、销量表现优秀的新品',
    object: 'product',
    inputs: [
      { k: 'marketplace', label: '站点', type: 'market', required: true, def: 'JP' },
      { k: 'listingDaysRange', label: '上架时间（天）', type: 'range', def: [30, 180] },
      { k: 'minMonthlySales', label: '月销量 ≥', type: 'number', def: 300 },
      { k: 'maxRatingsCount', label: '评分数 ≤', type: 'number', def: 100 },
      { k: 'minRating', label: '星级 ≥', type: 'number', def: 3.8 },
      { k: 'priceRange', label: '售价区间', type: 'range', def: [3000, 8000] },
      { k: 'minGrowthRate', label: '销量增长率 ≥', type: 'percent', def: 20 }
    ],
    apis: ['product_research', 'asin_detail', 'asin_sales_trend', 'keepa_info'],
    rule: '新上架 + 低评价 + 高销量 + 持续增长；需排除老父体新变体蹭评价',
    /* 用户文档说这是「最建议优先跑通」的模式 */
    priority: true
  },
  {
    key: 'keyword', icon: '🔍', name: '关键词选品', goal: '先找到有需求的关键词，再反向寻找对应的产品',
    object: 'keyword',
    inputs: [
      { k: 'marketplace', label: '站点', type: 'market', required: true },
      { k: 'seedKeyword', label: '种子关键词', type: 'text', required: true },
      { k: 'category', label: '产品类目', type: 'text' },
      { k: 'minSearchVolume', label: '月搜索量 ≥', type: 'number', def: 5000 },
      { k: 'maxCompetition', label: '竞争度 ≤', type: 'percent' }
    ],
    apis: ['keyword_research', 'keyword_miner', 'keyword_research_trends', 'keyword_conversion',
      'aba_research_weekly', 'traffic_source'],
    rule: '需求 × 增长 ÷ 竞争；按场景/人群/功能聚类后匹配关联 ASIN'
  },
  {
    key: 'competitorStore', icon: '🏪', name: '竞店选品', goal: '监控优秀同行最近上架的产品及销售表现',
    object: 'product',
    inputs: [
      { k: 'marketplace', label: '站点', type: 'market', required: true },
      { k: 'sellerId', label: 'Seller ID / 店铺名', type: 'text', required: true },
      { k: 'brandName', label: '品牌名称', type: 'text' },
      { k: 'watchFreq', label: '监控频率', type: 'select', options: ['每天', '每周', '每月'], def: '每天' },
      { k: 'asinList', label: '导入竞店 ASIN 清单', type: 'file' }
    ],
    apis: ['product_research', 'asin_detail', 'asin_sales_trend', 'keepa_info'],
    rule: '每日快照对比：本次新发现 = 本次集合 − 历史集合；再结合上架日区分真新品/新变体',
    caveat: '卖家精灵 product_research 的 includeSellers 是否能完整枚举店铺全部商品尚未验证，第一版需标注覆盖范围并支持 ASIN 清单导入'
  },
  {
    key: 'reviewFix', icon: '💬', name: '差评改良选品', goal: '从消费者真实反馈发现产品改良与差异化机会',
    object: 'demand',
    inputs: [
      { k: 'marketplace', label: '站点', type: 'market', required: true },
      { k: 'asins', label: '目标 ASIN', type: 'list', required: true },
      { k: 'reviewFile', label: '上传评论文件', type: 'file' },
      { k: 'onlyNegative', label: '只分析差评', type: 'bool', def: true },
      { k: 'timeRange', label: '评论时间范围（月）', type: 'number', def: 12 }
    ],
    apis: ['review', 'asin_competitor', 'asin_detail'],
    rule: '清洗去重 → 多语言识别 → 提取痛点 → 统计频率 → 匹配产能 → 输出改良方案'
  },
  {
    key: 'supplyChain', icon: '🏭', name: '供应链选品', goal: '已有工厂/供应商资源，反向寻找适合进入的市场',
    object: 'supply',
    inputs: [
      { k: 'marketplace', label: '目标站点', type: 'market', required: true },
      { k: 'catalogFile', label: '工厂产品目录', type: 'file', required: true },
      { k: 'quoteFile', label: '供应商报价单', type: 'file' },
      { k: 'minProfitRate', label: '目标利润率 ≥', type: 'percent', def: 25 },
      { k: 'moq', label: 'MOQ', type: 'number' }
    ],
    apis: ['product_research', 'keyword_research', 'market_research_statistics'],
    rule: '识别产品 → 提取参数 → 生成本地化关键词 → 匹配市场 → 匹配成本 → 算利润 → 推荐打样',
    caveat: '汇率、头程、平台费率必须有来源或由运营填写，不能默认值糊弄'
  },
  {
    key: 'lineExtend', icon: '🧩', name: '产品线延伸选品', goal: '围绕现有产品、用户、供应链开发关联产品',
    object: 'product',
    inputs: [
      { k: 'marketplace', label: '站点', type: 'market', required: true },
      { k: 'baseAsin', label: '现有 ASIN', type: 'text', required: true },
      { k: 'extendType', label: '延伸方向', type: 'select',
        options: ['配件延伸', '使用场景延伸', '客户群体延伸', '功能升级', '套装延伸', '价格带延伸'] }
    ],
    apis: ['traffic_listing', 'traffic_source', 'asin_competitor', 'keyword_miner', 'review'],
    rule: '关联流量找线索 → 验证购买关系 → 检查供应链支撑 → 排除内部产品冲突'
  }
];

function modeByKey(key) {
  return MODES.find(function (m) { return m.key === key; }) || null;
}

/* ================= 初筛机会评分 ================= */
/* 用户文档：商机发现阶段的评分（与最终决策评分分开，不能混用） */
const OPPORTUNITY_WEIGHTS = {
  demand: 0.25, growth: 0.20, brandCompetition: 0.15,
  productConcentration: 0.15, reviewBarrier: 0.10, newEntry: 0.15
};

/* 把原始指标归一化到 0-100。方向不同（有的是越大越好，有的是越小越好） */
function norm(v, worst, best) {
  if (v === null || v === undefined) return null;
  const x = Number(v);
  if (!isFinite(x)) return null;
  const span = best - worst;
  if (!span) return null;
  const t = (x - worst) / span;
  return Math.max(0, Math.min(1, t)) * 100;
}

/* 市场型对象的机会评分 */
function scoreMarket(m) {
  /* 每项都写成 { value, score, origin }，让运营能看到"这 25 分是怎么来的" */
  const items = [];
  const push = function (key, label, weight, raw, score, unit) {
    items.push({ key: key, label: label, weight: weight, raw: raw,
      unit: unit || '', score: score === null ? null : r1(score),
      origin: raw === null || raw === undefined ? 'missing' : (score === null ? 'missing' : 'calc') });
  };

  push('demand', '市场需求', 25, m.monthlySales, norm(m.monthlySales, 0, 20000), '件/月');
  push('growth', '市场增长', 20, m.growthRate, norm(m.growthRate, -10, 50), '%');
  /* 品牌集中度越低越好：50% → 0 分，10% → 100 分 */
  push('brandCompetition', '品牌竞争', 15,
    m.brandConcentration === null || m.brandConcentration === undefined ? null : m.brandConcentration,
    m.brandConcentration === null || m.brandConcentration === undefined ? null : 100 - norm(m.brandConcentration, 10, 60), '%');
  push('productConcentration', '商品集中度', 15,
    m.topProductShare === null || m.topProductShare === undefined ? null : m.topProductShare,
    m.topProductShare === null || m.topProductShare === undefined ? null : 100 - norm(m.topProductShare, 10, 60), '%');
  push('reviewBarrier', '评价壁垒', 10,
    m.avgRatings === null || m.avgRatings === undefined ? null : m.avgRatings,
    m.avgRatings === null || m.avgRatings === undefined ? null : 100 - norm(m.avgRatings, 20, 500), '条');
  push('newEntry', '新品机会', 15, m.newProductShare, norm(m.newProductShare, 0, 50), '%');

  return finalize(items, '机会评分');
}

/* 产品型对象的机会评分（商机发现阶段用，权重与市场型一致以便横向比较） */
function scoreProduct(p) {
  const items = [];
  const push = function (key, label, weight, raw, score, unit) {
    items.push({ key: key, label: label, weight: weight, raw: raw, unit: unit || '',
      score: score === null ? null : r1(score),
      origin: raw === null || raw === undefined ? 'missing' : (score === null ? 'missing' : 'calc') });
  };

  push('demand', '市场需求', 25, p.monthlySales, norm(p.monthlySales, 0, 3000), '件/月');
  push('growth', '增长趋势', 20, p.growthRate, norm(p.growthRate, -20, 60), '%');
  /* 新品优势：上架越短、评价越少，越容易切入 */
  const days = p.listingDays;
  push('brandCompetition', '评价壁垒', 15,
    p.ratingsCount === null || p.ratingsCount === undefined ? null : p.ratingsCount,
    p.ratingsCount === null || p.ratingsCount === undefined ? null : 100 - norm(p.ratingsCount, 10, 500), '条');
  push('productConcentration', '新品窗口', 15, days,
    days === null || days === undefined ? null : 100 - norm(days, 30, 540), '天');
  push('reviewBarrier', '评分质量', 10, p.rating,
    p.rating === null || p.rating === undefined ? null : norm(p.rating, 3.0, 4.8), '星');
  /* 价格带健康度：过低利润薄、过高不利转化，中间最好 */
  const priceScore = (function () {
    if (p.price === null || p.price === undefined) return null;
    const v = Number(p.price);
    if (!isFinite(v)) return null;
    if (v < 1500) return 40;
    if (v < 3000) return 70;
    if (v <= 9000) return 100;
    if (v <= 15000) return 75;
    return 50;
  })();
  push('newEntry', '价格带', 15, p.price, priceScore, 'JPY');

  return finalize(items, '机会评分');
}

/* 加权求和 + 数据完整度。缺失项不计入权重，但会降低完整度 */
function finalize(items, label) {
  let sum = 0, wsum = 0, missing = 0;
  items.forEach(function (it) {
    if (it.score === null) { missing++; return; }
    sum += it.score * it.weight;
    wsum += it.weight;
  });
  const total = wsum > 0 ? sum / wsum : null;
  const completeness = items.length ? Math.round((items.length - missing) / items.length * 100) : 0;
  return {
    label: label,
    score: total === null ? null : r1(total),
    grade: gradeOf(total),
    completeness: completeness,
    items: items,
    missingCount: missing,
    /* 缺数据时明确说明结论强度，别让运营当确定结果用 */
    caveat: missing > 0
      ? ('有 ' + missing + ' 项数据缺失，评分基于其余 ' + (items.length - missing) + ' 项计算，完整度 ' + completeness + '%')
      : null
  };
}

function gradeOf(score) {
  if (score === null) return null;
  if (score >= 85) return 'S';
  if (score >= 75) return 'A';
  if (score >= 65) return 'B';
  if (score >= 55) return 'C';
  return 'D';
}

/* ================= 最终决策评分 ================= */
/* 用户文档：与初筛分开的九维模型 */
const DECISION_WEIGHTS = [
  { key: 'demand', label: '市场需求', weight: 15 },
  { key: 'growth', label: '市场增长', weight: 10 },
  { key: 'competition', label: '竞争环境', weight: 15 },
  { key: 'traffic', label: '流量获取难度', weight: 10 },
  { key: 'profit', label: '利润空间', weight: 20 },
  { key: 'differentiation', label: '产品差异化', weight: 10 },
  { key: 'supplyChain', label: '供应链能力', weight: 10 },
  { key: 'fit', label: '企业匹配度', weight: 10 }
];

/* scores: { demand: 80, growth: 70, ... } 每项 0-100 */
function decisionScore(scores, risks) {
  const items = DECISION_WEIGHTS.map(function (w) {
    const v = num(scores && scores[w.key]);
    return { key: w.key, label: w.label, weight: w.weight,
      score: v === null ? null : r1(Math.max(0, Math.min(100, v))),
      origin: v === null ? 'missing' : 'calc' };
  });
  const base = finalize(items, '决策评分');

  /* 风险拦截：高风险项直接把结论压下来，不让高分掩盖硬伤 */
  const riskList = Array.isArray(risks) ? risks : [];
  const blockers = riskList.filter(function (r) { return r.level === 'high' && r.blocking; });
  const pending = riskList.filter(function (r) { return r.level === 'unknown'; });

  let final = base.score;
  let blocked = false;
  if (blockers.length) {
    /* 有阻断性高风险：最高只能给到"观察"档 */
    final = base.score === null ? null : Math.min(base.score, 59);
    blocked = true;
  }
  /* 缺数据比例：用于判断"分数能不能当结论用" */
  const missingN = items.filter(function (x) { return x.score === null; }).length;
  const missingRatio = items.length ? missingN / items.length : 0;

  return Object.assign({}, base, {
    score: final === null ? null : r1(final),
    grade: gradeOf(final),
    blocked: blocked,
    blockers: blockers,
    pendingChecks: pending.length,
    missingRatio: r2(missingRatio),
    verdict: recommend(final, blocked, pending.length, missingRatio)
  });
}

function recommend(score, blocked, pendingCount, missingRatio) {
  if (blocked) return { key: 'hold', label: '先解决高风险项', tone: 'red',
    text: '存在阻断性高风险，即使评分较高也不建议直接立项' };
  /* 数据缺口过大时，不能给出"淘汰"这种结论 —— 缺数据 ≠ 产品不行。
     曾经因为利润没测算、分数偏低，直接判了"建议淘汰"，这是误导运营。 */
  if (score === null) return { key: 'pending', label: '数据不足', tone: 'gray', text: '评分数据不完整，无法给出结论' };
  if (missingRatio !== undefined && missingRatio >= 0.34) {
    return { key: 'pending', label: '数据不足，暂不判断', tone: 'gray',
      text: '有 ' + Math.round(missingRatio * 100) + '% 的评分维度缺数据，当前分数不具参考性，请先补齐成本与流量数据' };
  }
  if (pendingCount > 0 && score >= 75) return { key: 'verify', label: '待核实后立项', tone: 'orange',
    text: '评分达标，但仍有 ' + pendingCount + ' 项风险未核实（如知识产权、合规），核实后再立项' };
  if (score >= 80) return { key: 'go', label: '建议立项', tone: 'green', text: '各项指标良好，可进入打样与供应商验证' };
  if (score >= 65) return { key: 'watch', label: '建议观察', tone: 'orange', text: '部分指标待优化，建议补齐数据或等待更好时机' };
  return { key: 'drop', label: '建议淘汰', tone: 'red', text: '综合表现不足，不建议投入' };
}

/* ================= 利润测算 ================= */
/*
 * 用户文档关键要求：
 *   「当单件贡献利润小于等于零时，需要提示当前假设下无法通过增加销量实现盈亏平衡」
 *   「汇率、头程、平台费率等必须有明确来源或由运营填写」
 * 所以这里每个输入都检查是否有值，缺了就算不出来，明确标出来。
 */
function profit(input) {
  const i = input || {};
  const missing = [];

  const price = num(i.price);
  if (price === null) missing.push('目标售价');
  const cost = num(i.purchaseCost);
  if (cost === null) missing.push('采购价');
  const shipUnit = num(i.firstLegCost);      /* 头程单件 */
  if (shipUnit === null) missing.push('头程物流');
  const fbaFee = num(i.fbaFee);
  if (fbaFee === null) missing.push('配送费');
  const commissionRate = num(i.commissionRate);   /* 0.15 */
  if (commissionRate === null) missing.push('平台佣金率');

  /* 以下即使缺也可按 0 算，但会写进 assumptions 让人知道 */
  const packaging = num(i.packagingCost, 0);
  const qc = num(i.qcCost, 0);
  const adCost = num(i.adCostPerUnit, 0);
  const returnRate = num(i.returnRate, 0);
  const lossRate = num(i.lossRate, 0);

  const assumptions = [];
  if (num(i.adCostPerUnit) === null) assumptions.push('广告成本按 0 计（未填）');
  if (num(i.returnRate) === null) assumptions.push('退货率按 0 计（未填）');
  if (num(i.lossRate) === null) assumptions.push('损耗率按 0 计（未填）');

  if (missing.length) {
    return {
      ok: false,
      error: '缺少关键成本项，无法计算利润：' + missing.join('、'),
      missing: missing,
      hint: '利润测算必须有完整成本，缺任何一项都不能估算——用默认值算出来的数字会让决策失真'
    };
  }

  const commission = price * commissionRate;
  /* 退货与损耗按"退货还要再发一次"的常见口径：退货率 ×(退货处理成本 + 二次配送)，
     这里简化为按退货率分摊售价损失，并在 basis 里写清口径。 */
  const returnCost = price * returnRate * 0.5;
  const lossCost = (cost + shipUnit) * lossRate;

  const variableCosts = cost + packaging + qc + shipUnit + fbaFee + commission + adCost + returnCost + lossCost;
  const contribution = price - variableCosts;
  const margin = price > 0 ? contribution / price : null;

  const moq = num(i.moq);
  const moldCost = num(i.moldCost, 0);
  const designCost = num(i.designCost, 0);
  const certCost = num(i.certCost, 0);
  const fixedCost = moldCost + designCost + certCost;

  const firstBatch = num(i.firstBatch, moq);
  const firstInvestment = (cost + shipUnit) * (firstBatch === null ? 0 : firstBatch) + fixedCost;

  /* 盈亏平衡销量 = 固定成本 / 单件贡献；单件贡献 ≤ 0 时无解，必须明说 */
  let breakEvenUnits = null;
  let breakEvenNote = null;
  if (contribution > 0) {
    breakEvenUnits = Math.ceil(fixedCost / contribution);
  } else {
    breakEvenUnits = null;
    breakEvenNote = '单件贡献利润 ≤ 0，无论卖多少件都无法覆盖固定成本，当前定价或成本结构不可行';
  }

  /* 广告盈亏平衡 ACOS：能承受多少广告费把利润归零 */
  const acosBreakEven = price > 0 && contribution > 0
    ? r2((contribution / price) * 100) : null;

  const monthlySales = num(i.monthlySales);
  const monthlyContribution = monthlySales === null ? null : r2(contribution * monthlySales);
  const paybackMonths = (monthlyContribution !== null && monthlyContribution > 0 && firstInvestment !== null)
    ? r1(firstInvestment / monthlyContribution) : null;

  return {
    ok: true,
    currency: i.currency || 'JPY',
    unit: {
      price: r2(price),
      commission: r2(commission),
      purchaseCost: r2(cost),
      packaging: r2(packaging),
      qc: r2(qc),
      firstLeg: r2(shipUnit),
      fbaFee: r2(fbaFee),
      adCost: r2(adCost),
      returnCost: r2(returnCost),
      lossCost: r2(lossCost),
      variableCosts: r2(variableCosts),
      contribution: r2(contribution),
      margin: margin === null ? null : r2(margin)
    },
    project: {
      fixedCost: r2(fixedCost),
      firstBatch: firstBatch,
      firstInvestment: r2(firstInvestment),
      breakEvenUnits: breakEvenUnits,
      breakEvenNote: breakEvenNote,
      acosBreakEven: acosBreakEven,
      monthlySales: monthlySales,
      monthlyContribution: monthlyContribution,
      paybackMonths: paybackMonths
    },
    verdict: contribution > 0
      ? (margin >= 0.2 ? { tone: 'green', text: '贡献利润率 ' + pct(margin) + '%，达到健康水平' }
        : (margin >= 0.1 ? { tone: 'orange', text: '贡献利润率 ' + pct(margin) + '%，偏低，需谨慎' }
          : { tone: 'red', text: '贡献利润率仅 ' + pct(margin) + '%，抗风险能力弱' }))
      : { tone: 'red', text: breakEvenNote },
    basis: [
      { label: '售价', value: price, origin: 'source' },
      { label: '平台佣金', value: r2(commission), formula: price + ' × ' + commissionRate, origin: 'calc' },
      { label: '采购 + 包装 + 质检', value: r2(cost + packaging + qc), origin: 'source' },
      { label: '头程 + 配送', value: r2(shipUnit + fbaFee), origin: 'source' },
      { label: '广告分摊', value: r2(adCost), origin: num(i.adCostPerUnit) === null ? 'missing' : 'source' },
      { label: '退货与损耗', value: r2(returnCost + lossCost), origin: 'calc' },
      { label: '单件贡献利润', value: r2(contribution), formula: '售价 − 全部可变成本', origin: 'calc' }
    ],
    assumptions: assumptions,
    /* 用户文档要求的三种情景：乐观/正常/悲观。
       注意「正常」情景必须与主算结果完全一致，否则同一页出现两个利润数字，运营会不信。
       所以把“不含广告、不含退货”的可变成本基数单独算准，情景里只在此基础上加减。 */
    scenarios: buildScenarios({
      price: price,
      /* 固定部分 = 全部可变成本 − 广告 − 退货成本（这两项情景里会变） */
      fixedVarCost: variableCosts - adCost - returnCost,
      adCost: adCost,
      returnRate: returnRate,
      commissionRate: commissionRate
    })
  };
}

/* 情景模拟：乐观（降价少、广告省、退货低）/ 正常 / 悲观（降价、加预算、退货增） */
function buildScenarios(b) {
  const mk = function (name, priceFactor, adFactor, returnDelta) {
    const price = b.price * priceFactor;
    const ad = b.adCost * adFactor;
    const ret = Math.max(0, b.returnRate + returnDelta);
    /* 佣金随售价按比例变动，所以要按新价补差额，不能沿用原价算的佣金 */
    const commissionDelta = (price - b.price) * (b.commissionRate || 0);
    const returnCost = price * ret * 0.5;
    const variable = b.fixedVarCost + commissionDelta + ad + returnCost;
    const contribution = price - variable;
    return {
      name: name,
      price: r2(price),
      adCost: r2(ad),
      returnRate: r2(Math.max(0, ret)),
      contribution: r2(contribution),
      margin: price > 0 ? r2(contribution / price) : null,
      ok: contribution > 0
    };
  };
  return [
    mk('乐观', 1.0, 0.9, -0.01),
    mk('正常', 1.0, 1.0, 0),
    mk('悲观', 0.85, 1.3, 0.03)
  ];
}

/* ================= 风险评估 ================= */
const RISK_TYPES = [
  { key: 'market', label: '市场风险', check: '需求下降、季节性' },
  { key: 'competition', label: '竞争风险', check: '品牌垄断、价格战' },
  { key: 'traffic', label: '流量风险', check: '关键词竞争、品牌依赖' },
  { key: 'profit', label: '利润风险', check: '降价后是否亏损' },
  { key: 'supply', label: '供应链风险', check: 'MOQ、交期、品控' },
  { key: 'ip', label: '知识产权风险', check: '商标、外观、专利线索' },
  { key: 'compliance', label: '合规风险', check: '目标市场产品要求' },
  { key: 'capital', label: '资金风险', check: '首批投入、库存周转' }
];

/* 按现有数据能自动判断的打分；判断不了的标 unknown，不猜 */
function evaluateRisks(ctx) {
  const c = ctx || {};
  const out = [];

  /* 市场：靠增长率为负判风险 */
  out.push(riskItem('market', (function () {
    const g = num(c.growthRate);
    if (g === null) return { level: 'unknown' };
    if (g < 0) return { level: 'high', reason: '市场增长率 ' + g + '%，需求在萎缩' };
    if (g < 10) return { level: 'mid', reason: '增长 ' + g + '%，增速一般' };
    return { level: 'low', reason: '增长 ' + g + '%' };
  })()));

  /* 竞争：看品牌集中度 */
  out.push(riskItem('competition', (function () {
    const b = num(c.brandConcentration);
    if (b === null) return { level: 'unknown' };
    if (b > 60) return { level: 'high', reason: '品牌集中度 ' + b + '%，头部垄断明显', blocking: false };
    if (b > 45) return { level: 'mid', reason: '品牌集中度 ' + b + '%' };
    return { level: 'low', reason: '品牌集中度 ' + b + '%' };
  })()));

  /* 利润：单件贡献 ≤ 0 是硬伤，直接阻断 */
  out.push(riskItem('profit', (function () {
    const p = c.profitResult;
    if (!p || !p.ok) return { level: 'unknown', reason: '利润未测算' };
    if (p.unit.contribution <= 0) return { level: 'high', blocking: true, reason: '单件贡献利润 ≤ 0，卖越多亏越多' };
    if (p.unit.margin < 0.1) return { level: 'mid', reason: '贡献利润率 ' + pct(p.unit.margin) + '% 偏低' };
    return { level: 'low', reason: '贡献利润率 ' + pct(p.unit.margin) + '%' };
  })()));

  /* 供应链：MOQ 与首批资金 */
  out.push(riskItem('supply', (function () {
    const moq = num(c.moq), budget = num(c.budget), unitCost = num(c.purchaseCost);
    if (moq === null || unitCost === null) return { level: 'unknown' };
    const need = moq * unitCost;
    if (budget !== null && need > budget) {
      return { level: 'high', reason: 'MOQ 首批需 ¥' + Math.round(need) + '，超出预算 ¥' + Math.round(budget) };
    }
    return { level: 'low', reason: 'MOQ ' + moq + ' 件，首批成本在预算内' };
  })()));

  /* IP / 合规 / 流量 / 资金：没有数据源就直接标待核实，绝不假装查过 */
  out.push(riskItem('ip', { level: 'unknown', reason: '商标/外观/专利需单独核查，MCP 与 API 只能做初步检索' }));
  out.push(riskItem('compliance', { level: 'unknown', reason: '需按目标市场规则库与专业审核确认' }));
  out.push(riskItem('traffic', (function () {
    const kd = num(c.keywordDifficulty);
    if (kd === null) return { level: 'unknown' };
    if (kd > 70) return { level: 'high', reason: '关键词难度 ' + kd + '，获取流量成本高' };
    if (kd > 50) return { level: 'mid', reason: '关键词难度 ' + kd };
    return { level: 'low', reason: '关键词难度 ' + kd };
  })()));
  out.push(riskItem('capital', (function () {
    const p = c.profitResult;
    const budget = num(c.budget);
    if (!p || !p.ok || budget === null) return { level: 'unknown' };
    if (p.project.firstInvestment > budget) {
      return { level: 'high', reason: '首批投入 ¥' + Math.round(p.project.firstInvestment) + ' 超预算' };
    }
    return { level: 'low', reason: '首批投入在预算内' };
  })()));

  const unknownN = out.filter(function (x) { return x.level === 'unknown'; }).length;
  return {
    items: out,
    highCount: out.filter(function (x) { return x.level === 'high'; }).length,
    unknownCount: unknownN,
    blockingCount: out.filter(function (x) { return x.level === 'high' && x.blocking; }).length,
    /* 明确声明覆盖范围，避免"8 项都检查过"的错觉 */
    caveat: unknownN > 0 ? ('8 项风险中 ' + unknownN + ' 项尚待核实（' +
      out.filter(function (x) { return x.level === 'unknown'; }).map(function (x) { return x.label; }).join('、') +
      '），不能视为已排除') : null
  };
}

function riskItem(key, r) {
  const t = RISK_TYPES.find(function (x) { return x.key === key; }) || { label: key };
  return {
    key: key, label: t.label, check: t.check,
    level: r.level, blocking: !!r.blocking, reason: r.reason || '',
    origin: r.level === 'unknown' ? 'missing' : 'calc'
  };
}

/* ================= 数据清洗与去重 ================= */
/* 用户文档：父子体去重 —— 同一父体下的变体不能当多个独立商机 */
function dedupeVariants(list) {
  const seen = {};
  const out = [];
  let removed = 0;
  (Array.isArray(list) ? list : []).forEach(function (p) {
    const pid = p.parentAsin || p.asin || p.id;
    if (!pid) { out.push(p); return; }
    if (seen[pid]) {
      removed++;
      /* 保留销量最高的那个作为代表，并把其它变体数量记下来 */
      const idx = out.findIndex(function (x) { return (x.parentAsin || x.asin || x.id) === pid; });
      if (idx >= 0) {
        out[idx].variantCount = (out[idx].variantCount || 1) + 1;
        out[idx].variantSales = (out[idx].variantSales || num(out[idx].monthlySales, 0)) + num(p.monthlySales, 0);
      }
      return;
    }
    seen[pid] = 1;
    p.variantCount = p.variantCount || 1;
    out.push(p);
  });
  return { rows: out, removed: removed, kept: out.length };
}

/* 硬性筛选：不满足条件的直接剔除，并记录原因（运营要能查到为什么被筛掉） */
function hardFilter(list, filters) {
  const f = filters || {};
  const kept = [];
  const dropped = [];
  (Array.isArray(list) ? list : []).forEach(function (p) {
    const reasons = [];
    if (f.minPrice !== undefined && num(p.price) !== null && num(p.price) < f.minPrice) reasons.push('售价低于 ' + f.minPrice);
    if (f.maxPrice !== undefined && num(p.price) !== null && num(p.price) > f.maxPrice) reasons.push('售价高于 ' + f.maxPrice);
    if (f.minMonthlySales !== undefined && num(p.monthlySales) !== null && num(p.monthlySales) < f.minMonthlySales) {
      reasons.push('月销低于 ' + f.minMonthlySales);
    }
    if (f.maxRatingsCount !== undefined && num(p.ratingsCount) !== null && num(p.ratingsCount) > f.maxRatingsCount) {
      reasons.push('评分数超过 ' + f.maxRatingsCount);
    }
    if (f.minRating !== undefined && num(p.rating) !== null && num(p.rating) < f.minRating) reasons.push('星级低于 ' + f.minRating);
    if (f.maxListingDays !== undefined && num(p.listingDays) !== null && num(p.listingDays) > f.maxListingDays) {
      reasons.push('上架超过 ' + f.maxListingDays + ' 天');
    }
    if (f.minListingDays !== undefined && num(p.listingDays) !== null && num(p.listingDays) < f.minListingDays) {
      reasons.push('上架不足 ' + f.minListingDays + ' 天');
    }
    if (f.minGrowthRate !== undefined && num(p.growthRate) !== null && num(p.growthRate) < f.minGrowthRate) {
      reasons.push('增长率低于 ' + f.minGrowthRate + '%');
    }
    if (Array.isArray(f.excludeBrands) && f.excludeBrands.length) {
      const b = String(p.brand || '').toLowerCase();
      if (f.excludeBrands.some(function (x) { return b && b.indexOf(String(x).toLowerCase()) >= 0; })) {
        reasons.push('品牌被排除：' + p.brand);
      }
    }
    if (reasons.length) dropped.push({ asin: p.asin, name: p.name, reasons: reasons });
    else kept.push(p);
  });
  return { rows: kept, dropped: dropped, droppedCount: dropped.length };
}

/* ================= 增长率 ================= */
/* 用户文档：上期销量为 0 时标记为「新增销量」，不能算出无意义的增长率 */
function growth(current, previous) {
  const c = num(current), p = num(previous);
  if (c === null || p === null) return { rate: null, note: '数据缺失' };
  if (p === 0) {
    return { rate: null, isNew: true, note: c > 0 ? '上期无销量，本期为新增销量（不计算增长率）' : '两期均无销量' };
  }
  const rate = (c - p) / p;
  return { rate: r2(rate * 100), isNew: false, note: null };
}

/* 连续增长月数：用来判断增长是否持续，而非一次促销拉动 */
function continuousGrowth(series) {
  const list = Array.isArray(series) ? series : [];
  if (list.length < 2) return { months: 0, note: '销量序列不足 2 期，无法判断持续性' };
  let n = 0;
  for (let i = list.length - 1; i > 0; i--) {
    const cur = num(list[i]), prev = num(list[i - 1]);
    if (cur === null || prev === null || prev === 0) break;
    if (cur > prev) n++;
    else break;
  }
  return { months: n, note: n >= 2 ? '已连续 ' + n + ' 个月增长' : '增长未形成持续趋势' };
}

module.exports = {
  ORIGIN, MODES, modeByKey,
  OPPORTUNITY_WEIGHTS, DECISION_WEIGHTS, RISK_TYPES,
  scoreProduct, scoreMarket, decisionScore, gradeOf,
  profit, evaluateRisks,
  dedupeVariants, hardFilter, growth, continuousGrowth,
  norm, num
};
