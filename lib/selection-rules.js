/* AI 选品与新品开发 · 规则引擎
 * 所有精确筛选、公式计算、合规与状态流转由程序执行，LLM 仅做解释与文档撰写。
 * 原则：缺失值不当作 0；估算与真实分明；保留阈值版本与修改原因。
 */
'use strict';
const U = require('./util');

const RULES_VERSION = 'product-selection-v2026.11.0f8ec99f';
// 评论数在不同数据源中的字段名不同，统一读取
function reviewCountOf(p) {
  if (!p) return null;
  if (p.reviewCount !== undefined && p.reviewCount !== null && p.reviewCount !== '') return num(p.reviewCount);
  return num(p.ratings);
}

/* ---------- 默认规则（明确标注为示例默认值，任务内可覆盖） ---------- */
function defaultRuleSet() {
  return {
    version: RULES_VERSION,
    exampleDefaults: true,
    // 研究输入
    marketplace: 'US',
    researchType: 'direction', // direction | category | asin
    direction: '',
    browseNode: '',
    benchmarkAsin: '',
    // 绝对阈值
    priceMin: 15, priceMax: 40,
    budgetMin: 5000, budgetMax: 20000,
    targetPreAdMargin: 0.30,
    minBreakevenAdRatio: 0.25,
    firstOrderMin: 300, firstOrderMax: 1000,
    minMonthlySales: 300,
    maxReviewCount: 500,
    maxWeightKg: 2,
    maxVolumeCm3: 5000,
    returnRateLimit: 0.10,
    acceptOversize: false,
    hasCategoryQualification: false,
    supplyChainAdvantage: '',
    paybackMonths: 6,
    // 头程与成本口径
    shippingMethod: '海运',
    firstMileRate: 8, // 元/kg
    fxRate: 7.2, // CNY per USD
    volumetricDivisor: 5000,
    commissionRate: 0.15,
    adRatio: 0.15,
    returnRate: 0.05,
    // 相对阈值（进入类目时重算）
    relative: {
      top3ConcentrationWarn: 0.45,
      amazonShareWarn: 0.30,
      chineseSellerShareMin: 0.10,
      lowReviewSalesShareMin: 0.15,
      reviewP75Cap: 500
    },
    // 七套 Filter 的内置阈值
    filters: {
      D: { minReviewsPerDay: 3 },
      E: { minReviews: 30, minRevenuePerReview: 100 },
      F: { maxFbaRatio: 0.18 },
      J: { minRevenue: 20000, reviewMin: 30, reviewMax: 500 },
      B: { maxStars: 4.2 }
    },
    // 逆风情景
    headwind: { purchaseUp: 0.10, adRatioTo: 0.30, returnRateMultiplier: 1.5 },
    // 利润判定
    verdict: { passMargin: 0.30, passBreakeven: 0.25, watchMargin: 0.20 }
  };
}

const ABS_FIELDS = ['priceMin', 'priceMax', 'budgetMin', 'budgetMax', 'targetPreAdMargin',
  'minBreakevenAdRatio', 'minMonthlySales', 'maxReviewCount', 'maxWeightKg', 'maxVolumeCm3',
  'returnRateLimit', 'firstMileRate', 'fxRate', 'volumetricDivisor', 'commissionRate',
  'adRatio', 'returnRate'];

/* 规则摘要：区分示例默认与用户已改 */
function ruleSummary(rules) {
  const d = defaultRuleSet();
  const changed = ABS_FIELDS.filter(function (k) { return rules[k] !== d[k]; });
  return {
    version: rules.version || RULES_VERSION,
    isExampleDefault: !!rules.exampleDefaults && changed.length === 0,
    changedFields: changed,
    lines: ABS_FIELDS.map(function (k) {
      return { field: k, value: rules[k], isDefault: changed.indexOf(k) < 0 };
    })
  };
}

/* ---------- 数值工具：null 表示缺失，绝不转 0 ---------- */
function num(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return isFinite(n) ? n : null;
}
function has(v) { return num(v) !== null; }

/* ---------- 类目筛选（第1步） ---------- */
// 特殊资质类目硬排除清单（命中即排除或风险标记）
const RESTRICTED_KEYWORDS = ['medical', 'supplement', 'infant', 'baby formula', 'weapon', 'tobacco', 'alcohol', 'nutraceutical', 'device'];
function screenCategory(cat, rules) {
  const name = String(cat.categoryNameOriginal || cat.categoryName || '');
  const reasons = [], risks = [];
  const rel = rules.relative || defaultRuleSet().relative;
  const restricted = RESTRICTED_KEYWORDS.some(function (k) { return name.toLowerCase().indexOf(k) >= 0; });
  if (restricted) reasons.push('特殊资质类目：需资质，硬排除');
  const amazonShare = num(cat.amazonShare);
  if (has(amazonShare) && amazonShare > rel.amazonShareWarn) risks.push('自营占比较高 ' + pct(amazonShare));
  const top3 = num(cat.top3Concentration);
  if (has(top3) && top3 > rel.top3ConcentrationWarn) risks.push('Top3 集中度高 ' + pct(top3));
  const ret = num(cat.returnRate);
  if (has(ret) && ret > rules.returnRateLimit) reasons.push('退货率 ' + pct(ret) + ' 超过阈值 ' + pct(rules.returnRateLimit));
  const yoy = num(cat.yoyRate !== undefined ? cat.yoyRate : (cat.sales && cat.sales.yoy && cat.sales.yoy.rate));
  const lowRevShare = num(cat.lowReviewSalesShare);
  const verdict = reasons.length ? '排除' : (risks.length ? '风险待确认' : '白名单');
  return {
    categoryId: cat.categoryId || null,
    categoryName: name,
    verdict: verdict, reasons: reasons, risks: risks,
    metrics: {
      sales: num(cat.salesValue !== undefined ? cat.salesValue : (cat.sales && cat.sales.value)),
      salesRevenue: num(cat.salesRevenueValue !== undefined ? cat.salesRevenueValue : (cat.salesRevenue && cat.salesRevenue.value)),
      yoyRate: yoy, amazonShare: amazonShare, top3Concentration: top3,
      returnRate: ret, lowReviewSalesShare: lowRevShare,
      chineseSellerShare: num(cat.chineseSellerShare),
      medianPrice: num(cat.medianPrice), activeAsins: num(cat.activePrimaryAsinCount || cat.primaryAsinCount)
    },
    sampleNote: cat.top100Available ? '榜单样本（TOP100，非全类目在售）' : (cat.sampleNote || '数据源未标明样本口径')
  };
}
function screenCategories(list, rules) {
  const rows = (list || []).map(function (c) { return screenCategory(c, rules); });
  const white = rows.filter(function (r) { return r.verdict === '白名单'; });
  // 白名单为 0 时允许每次放宽一个条件并重算（记录原因）
  const relaxations = [];
  let finalWhite = white;
  if (!white.length && rows.length) {
    const steps = [
      { field: 'returnRateLimit', label: '退货率容忍', from: rules.returnRateLimit, to: num(rules.returnRateLimit) * 1.2 || 0.12 },
      { field: 'amazonShareWarn', label: '自营占比警戒', from: (rules.relative || {}).amazonShareWarn, to: ((rules.relative || {}).amazonShareWarn || 0.3) + 0.1 }
    ];
    for (let i = 0; i < steps.length; i++) {
      const st = steps[i];
      const rr = Object.assign({}, rules, { returnRateLimit: st.to, relative: Object.assign({}, rules.relative, { amazonShareWarn: st.to }) });
      const retry = rows.map(function (r) { return r; }); // 原始指标不变，仅重判
      // 简化：用放宽后的阈值重新判定退货/自营
      retry.forEach(function (r) {
        if (r.verdict === '排除' && /退货率/.test(r.reasons.join('')) && r.metrics.returnRate !== null && r.metrics.returnRate <= st.to) {
          r.verdict = '风险待确认'; r.reasons = r.reasons.filter(function (x) { return !/退货率/.test(x); }); r.risks.push('退货率经放宽后仍关注');
        }
      });
      relaxations.push({ field: st.field, from: st.from, to: st.to, reason: '白名单为 0，放宽一个条件重算（记录原因）' });
      finalWhite = retry.filter(function (r) { return r.verdict === '白名单' || r.verdict === '风险待确认'; });
      if (finalWhite.length) break;
    }
  }
  return { total: rows.length, rows: rows, whitelist: finalWhite, relaxations: relaxations };
}

/* ---------- 七套产品筛选 Filter（第2步） ---------- */
function monthsBetween(dateStr) {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return null;
  return (Date.now() - d.getTime()) / (1000 * 3600 * 24 * 30.44);
}
function runFilters(products, rules) {
  const cfg = rules.filters || defaultRuleSet().filters;
  const B = (cfg.B || {}).maxStars !== undefined ? cfg.B.maxStars : 4.2;
  const rows = (products || []).map(function (p) {
    const hits = [], reasons = [];
    const price = num(p.price), sales = num(p.monthlySales), rev = num(p.monthlyRevenue);
    const reviews = reviewCountOf(p), stars = num(p.stars);
    const weight = num(p.weightKg), volume = num(p.volumeCm3);
    const ageMonths = p.launchDate ? monthsBetween(p.launchDate) : num(p.ageMonths);
    const fba = num(p.fbaFee);
    // A 评论门槛洼地
    if (has(price) && price >= rules.priceMin && price <= rules.priceMax &&
        has(sales) && sales >= rules.minMonthlySales &&
        has(reviews) && reviews <= rules.maxReviewCount &&
        (!has(weight) || weight <= rules.maxWeightKg) &&
        (!has(volume) || volume <= rules.maxVolumeCm3)) {
      hits.push('A'); reasons.push('价格/销量/评论/体积重量均在门槛内');
    }
    // B 差评改良位
    if (has(sales) && sales >= rules.minMonthlySales && has(stars) && stars <= B && has(reviews)) {
      hits.push('B'); reasons.push('月销达标且评分 ≤ ' + B);
    }
    // C 新品已验证
    if (has(ageMonths) && ageMonths <= 12 && has(sales) && sales >= rules.minMonthlySales &&
        has(reviews) && reviews <= rules.maxReviewCount) {
      hits.push('C'); reasons.push('上架 ≤12 个月且销量达标、评论可接受');
    }
    // D 近期攒评快（仅 ≤12 个月）
    if (has(ageMonths) && ageMonths <= 12 && has(reviews) && reviews > 0 && ageMonths > 0) {
      const rate = reviews / (ageMonths * 30.44);
      if (rate >= (cfg.D || {}).minReviewsPerDay || 3) { hits.push('D'); reasons.push('攒评 ' + rate.toFixed(1) + ' 条/天'); }
    }
    // E 评论转化效率（评论 ≥30）
    if (has(reviews) && reviews >= ((cfg.E || {}).minReviews || 30) && has(rev)) {
      const eff = rev / reviews;
      if (eff >= ((cfg.E || {}).minRevenuePerReview || 100)) { hits.push('E'); reasons.push('每评论月销售额 ' + money(eff)); }
    }
    // F FBA 占售价（≤18%）
    if (has(fba) && has(price) && price > 0 && (fba / price) <= ((cfg.F || {}).maxFbaRatio || 0.18)) {
      hits.push('F'); reasons.push('FBA 占售价 ' + pct(fba / price));
    }
    // J 大盘子低门槛
    if (has(rev) && rev >= ((cfg.J || {}).minRevenue || 20000) &&
        has(reviews) && reviews >= ((cfg.J || {}).reviewMin || 30) && reviews <= ((cfg.J || {}).reviewMax || 500)) {
      hits.push('J'); reasons.push('月销售额 ' + money(rev) + '，评论数在区间内');
    }
    return Object.assign({}, p, { hits: hits, reasons: reasons });
  });
  const counts = {};
  ['A', 'B', 'C', 'D', 'E', 'F', 'J'].forEach(function (k) { counts[k] = rows.filter(function (r) { return r.hits.indexOf(k) >= 0; }).length; });
  const hit = rows.filter(function (r) { return r.hits.length; });
  return {
    rows: rows, hitCount: hit.length, counts: counts,
    multiCount: hit.filter(function (r) { return r.hits.length >= 2; }).length,
    advice: hit.length > 200 ? '命中超过 200 条，建议收紧一项条件（每次只调整一个）' :
      (hit.length < 30 ? '命中不足 30 条，建议放宽一项条件（每次只调整一个）' : null)
  };
}
function pct(v) { return has(v) ? (Number(v) * 100).toFixed(1) + '%' : '—'; }
function money(v) { return has(v) ? '$' + Number(v).toFixed(0) : '—'; }

/* ---------- 第3步：定位聚类 ---------- */
function clusterPositions(products, rules) {
  const groups = {};
  (products || []).forEach(function (p) {
    const band = priceBand(num(p.price), rules);
    const shape = p.formFactor || p.shape || inferShape(p.title || '');
    const key = String(p.categoryId || p.category || '') + '|' + band + '|' + shape;
    (groups[key] = groups[key] || []).push(p);
  });
  const positions = [];
  Object.keys(groups).forEach(function (key) {
    const arr = groups[key];
    if (arr.length < 3) {
      positions.push({ key: key, isScatter: true, name: '散件（不足3款）', count: arr.length, products: arr,
        note: '零散产品不强行组成定位' });
      return;
    }
    const parts = key.split('|');
    const prices = arr.map(function (p) { return num(p.price); }).filter(has).sort(function (a, b) { return a - b; });
    const reviews = arr.map(function (p) { return reviewCountOf(p); }).filter(has).sort(function (a, b) { return a - b; });
    const median = function (a) { return a.length ? a[Math.floor(a.length / 2)] : null; };
    positions.push({
      key: key, isScatter: false,
      name: String(parts[0] || '类目').slice(0, 24) + ' · ' + parts[1] + ' · ' + parts[2],
      category: parts[0] || null, priceBand: parts[1], formFactor: parts[2],
      count: arr.length, products: arr,
      medianPrice: median(prices), medianReviews: median(reviews),
      hitDistribution: (function () { const d = {}; arr.forEach(function (p) { (p.hits || []).forEach(function (h) { d[h] = (d[h] || 0) + 1; }); }); return d; })(),
      tags: []
    });
  });
  return positions;
}
function priceBand(price, rules) {
  if (!has(price)) return '价格待补';
  const width = (rules.priceMax - rules.priceMin) / 3;
  if (price < rules.priceMin + width) return '低价带';
  if (price < rules.priceMin + width * 2) return '中价带';
  return '高价带';
}
function inferShape(title) {
  const t = String(title || '').toLowerCase();
  if (/set|pack|组合|套装/.test(t)) return '套装组合';
  if (/wall|mount|挂/.test(t)) return '壁挂式';
  if (/fold|collaps|折叠/.test(t)) return '可折叠';
  if (/cabinet|柜/.test(t)) return '柜式';
  return '标准形态';
}

/* ---------- 第4步：对标产品（每个定位默认 10 个） ---------- */
function pickCompetitors(position, pool, rules) {
  const arr = (pool || position.products || []).slice();
  const byParent = {};
  arr.forEach(function (p) { const k = (p.parentAsin || p.asin) || Math.random(); if (!byParent[k]) byParent[k] = p; });
  const uniq = Object.keys(byParent).map(function (k) { return byParent[k]; });
  const sortedSales = uniq.slice().sort(function (a, b) { return (num(b.monthlySales) || 0) - (num(a.monthlySales) || 0); });
  const months = function (p) { return p.launchDate ? monthsBetween(p.launchDate) : num(p.ageMonths); };
  const newOnes = uniq.filter(function (p) { const m = months(p); return has(m) && m <= 12; })
    .sort(function (a, b) { return (num(b.monthlySales) || 0) - (num(a.monthlySales) || 0); });
  const band = position.priceBand;
  const adjacent = uniq.filter(function (p) {
    const b = priceBand(num(p.price), rules);
    return b !== band && b !== '价格待补';
  }).sort(function (a, b) { return (num(b.monthlySales) || 0) - (num(a.monthlySales) || 0); });
  const selected = [];
  const add = function (list, n, reason) {
    list.slice(0, n).forEach(function (p) {
      if (selected.length >= 10 || selected.some(function (x) { return (x.parentAsin || x.asin) === (p.parentAsin || p.asin); })) return;
      selected.push(Object.assign({}, p, { selectedReason: reason }));
    });
  };
  add(sortedSales, 4, '定位内头部');
  add(newOnes, 3, '定位内新品');
  add(adjacent, 3, '相邻价格带头部');
  return selected;
}

/* ---------- 第5步：利润测算 ---------- */
function calcProfit(input, rules) {
  const r = Object.assign({}, defaultRuleSet(), rules || {});
  const price = num(input.price);
  const purchase = num(input.purchasePrice);
  const fba = num(input.fbaFee);
  const commissionRate = has(input.commissionRate) ? num(input.commissionRate) : r.commissionRate;
  const adRatio = has(input.adRatio) ? num(input.adRatio) : r.adRatio;
  const retRate = has(input.returnRate) ? num(input.returnRate) : r.returnRate;
  const fx = has(input.fxRate) ? num(input.fxRate) : r.fxRate;
  const divisor = has(input.volumetricDivisor) ? num(input.volumetricDivisor) : r.volumetricDivisor;
  const rate = has(input.firstMileRate) ? num(input.firstMileRate) : r.firstMileRate;
  const dims = [num(input.lengthCm), num(input.widthCm), num(input.heightCm)];
  const weight = num(input.weightKg);
  const hasDims = dims.every(has);
  // 缺失关键成本时不得当 0
  const missing = [];
  if (!has(price)) missing.push('目标售价');
  if (!has(purchase)) missing.push('采购价');
  if (!has(fba)) missing.push('FBA费用');
  if (!has(weight)) missing.push('实际重量');
  if (!hasDims) missing.push('包装尺寸');
  if (!has(rate) || !has(fx) || !has(divisor)) missing.push('头程运价/汇率/抛重除数');
  if (missing.length) {
    return { status: '待补', missing: missing, price: price, purchasePrice: purchase, fbaFee: fba,
      note: '缺少关键成本字段，不显示利润结果（缺失值不当作 0）' };
  }
  const volumetricKg = (dims[0] * dims[1] * dims[2]) / divisor / 1000; // cm3 -> m3? 按抛重除数口径：cm3/divisor = kg
  const billableWeight = Math.max(weight, (dims[0] * dims[1] * dims[2]) / divisor);
  const firstMile = billableWeight * rate / fx;
  const commission = price * commissionRate;
  const preAdProfit = price - commission - fba - purchase - firstMile;
  const preAdMargin = price > 0 ? preAdProfit / price : null;
  const breakevenAd = preAdMargin !== null ? preAdMargin - retRate : null;
  const postAdContribution = preAdProfit - price * (adRatio + retRate);
  return {
    status: '已计算', missing: [],
    price, purchasePrice: purchase, fbaFee: fba,
    commissionRate, commission, adRatio, returnRate: retRate,
    weightKg: weight, dimensionsCm: dims, volumetricKg: (dims[0] * dims[1] * dims[2]) / divisor,
    billableWeightKg: billableWeight, firstMileRate: rate, fxRate: fx, firstMile,
    preAdProfit, preAdMargin, breakevenAdRatio: breakevenAd, postAdContribution
  };
}
function headwind(base, rules) {
  if (!base || base.status !== '已计算') return { status: '待补', note: '基准利润数据不足，无法执行逆风测算' };
  const r = Object.assign({}, defaultRuleSet(), rules || {});
  const hw = r.headwind || defaultRuleSet().headwind;
  return calcProfit({
    price: base.price,
    purchasePrice: base.purchasePrice * (1 + hw.purchaseUp),
    fbaFee: base.fbaFee,
    commissionRate: base.commissionRate,
    adRatio: hw.adRatioTo,
    returnRate: base.returnRate * hw.returnRateMultiplier,
    fxRate: base.fxRate,
    volumetricDivisor: base.weightKg ? undefined : undefined,
    firstMileRate: base.firstMileRate,
    lengthCm: base.dimensionsCm[0], widthCm: base.dimensionsCm[1], heightCm: base.dimensionsCm[2],
    weightKg: base.weightKg
  }, r);
}
// 风险优先级：淘汰 > 观察 > 通过。条件重叠时先按风险高的处理。
function judgeProfit(base, wind, rules) {
  if (!base || base.status !== '已计算') return { verdict: '待补', reason: '关键成本缺失' };
  const r = Object.assign({}, defaultRuleSet(), rules || {});
  const v = r.verdict || defaultRuleSet().verdict;
  const m = base.preAdMargin, b = base.breakevenAdRatio;
  if (!has(m) || !has(b)) return { verdict: '待补', reason: '利润字段不足' };
  if (m < v.watchMargin || base.preAdProfit < 0) return { verdict: '淘汰', reason: '广告前毛利率 < 20% 或顺风仍亏损', priority: 3 };
  if (wind && wind.status === '已计算' && wind.preAdProfit < 0) return { verdict: '观察', reason: '逆风情景出现亏损', priority: 2 };
  if (m < v.passMargin || b < v.passBreakeven) return { verdict: '观察', reason: '毛利率未达 30% 或保本广告占比未达 25%', priority: 2 };
  return { verdict: '通过', reason: '毛利率 ≥30% 且保本广告占比 ≥25%', priority: 1 };
}
// 采购成本上限：目标毛利率下可承受的最高采购价
function maxPurchasePrice(input, rules) {
  const r = Object.assign({}, defaultRuleSet(), rules || {});
  const price = num(input.price), fba = num(input.fbaFee), firstMile = num(input.firstMile);
  const comm = num(input.commission) !== null ? num(input.commission) : price * r.commissionRate;
  if (!has(price) || !has(fba) || !has(firstMile)) return null;
  const target = has(input.targetMargin) ? num(input.targetMargin) : r.targetPreAdMargin;
  return price * (1 - target - r.commissionRate) - fba - firstMile;
}

/* ---------- 第6步：评论改良四格表 ---------- */
const REVIEW_GROUPS = { 0: '改产品可解决', 1: '改 Listing 可解决', 2: '非产品本身问题' };
function classifyIssue(text) {
  const t = String(text || '').toLowerCase();
  if (/破损|破裂|broken|crack|漏|leak|缺件|missing|质量|quality|rust|生锈|断裂/.test(t)) return { group: 0, label: REVIEW_GROUPS[0] };
  if (/描述不符|与图片|尺寸|color|颜色|说明|说明书|安装|instruction|误解|not as described/.test(t)) return { group: 1, label: REVIEW_GROUPS[1] };
  if (/物流|快递|shipping|delivery|late|包装盒|外箱| customs|关税/.test(t)) return { group: 2, label: REVIEW_GROUPS[2] };
  return { group: null, label: '待人工分类' };
}
function buildImprovement(issue, samples) {
  const list = samples || [];
  const count = list.length;
  const cls = classifyIssue(issue.issue || issue.title || '');
  const hasAcceptance = !!(issue.acceptance && String(issue.acceptance).trim());
  if (!hasAcceptance) {
    return { issue: issue.issue || '', group: cls.label, count, sampleSize: count,
      status: '不可进入PRD', note: '未写出可测试验收标准，不允许进入正式开品 PRD' };
  }
  return {
    issue: issue.issue || '', group: cls.label, count, sampleSize: count,
    impact: issue.impact || '待评估',
    fourCell: {
      improvement: issue.issue || '',
      design: issue.design || '待补',
      spec: issue.spec || '待补',
      acceptance: issue.acceptance || ''
    },
    englishQuotes: list.slice(0, 5).map(function (s) { return String(s.text || s.quote || ''); }),
    status: '可进入PRD'
  };
}
function reviewSummary(reviews, thresholdRules) {
  const groups = { 0: [], 1: [], 2: [], unclassified: [] };
  (reviews || []).forEach(function (rv) {
    const c = classifyIssue(rv.text || rv.issue || '');
    if (c.group === null) groups.unclassified.push(rv); else groups[c.group].push(rv);
  });
  const logisticsHeavy = groups[2].length > groups[0].length && groups[0].length === 0;
  return {
    total: (reviews || []).length,
    groupCounts: { product: groups[0].length, listing: groups[1].length, nonProduct: groups[2].length, unclassified: groups.unclassified.length },
    note: logisticsHeavy ? '差评主要集中在物流与包装，缺乏明确产品改良空间，建议重新评估定位' : null
  };
}

/* ---------- 第7步：合规清单 ---------- */
function complianceChecklist(category, country) {
  return [
    { id: 'patent_appearance', type: '专利风险', item: '外观设计专利', country: country, status: '未检查', source: '官方检索入口待人工复核' },
    { id: 'patent_structure', type: '专利风险', item: '结构专利', country: country, status: '未检查', source: '官方检索入口待人工复核' },
    { id: 'patent_function', type: '专利风险', item: '功能专利', country: country, status: '未检查', source: '官方检索入口待人工复核' },
    { id: 'patent_claim', type: '专利风险', item: '竞品专利声明', country: country, status: '未检查', source: '竞品页面/官方公告' },
    { id: 'trademark_name', type: '商标风险', item: '产品名称商标', country: country, status: '未检查', source: '官方商标检索' },
    { id: 'trademark_brand', type: '商标风险', item: '品牌名称商标', country: country, status: '未检查', source: '官方商标检索' },
    { id: 'trademark_claim', type: '商标风险', item: '卖点相关商标', country: country, status: '未检查', source: '官方商标检索' },
    { id: 'certification', type: '安规与认证', item: '适用认证与周期/成本', country: country, status: '未检查', source: '待确认（责任人/周期/成本待补）' }
  ];
}
function complianceLevel(checks) {
  const arr = checks || [];
  if (arr.some(function (c) { return c.status === '高风险'; })) return '高风险';
  if (arr.some(function (c) { return c.status === '中风险'; })) return '中风险';
  if (arr.every(function (c) { return c.status === '低风险'; })) return '低风险';
  return '未检查';
}

/* ---------- 第8步：供应商评分（缺失字段显示数据不足） ---------- */
const SUPPLIER_WEIGHTS = { sales30d: 0.20, repurchase: 0.20, service: 0.20, shipDays: 0.15, certification: 0.15, dropship: 0.05, customization: 0.05 };
function scoreSupplier(s) {
  const parts = {}, missing = [];
  const norm = function (v, min, max) { const n = num(v); return n === null ? null : Math.max(0, Math.min(1, (n - min) / (max - min))); };
  parts.sales30d = norm(s.sales30d, 0, 5000);
  parts.repurchase = norm(s.repurchaseRate, 0, 0.6);
  parts.service = norm(s.serviceScore, 3, 5);
  parts.shipDays = s.shipDays !== undefined && num(s.shipDays) !== null ? Math.max(0, Math.min(1, (15 - num(s.shipDays)) / 12)) : null;
  parts.certification = s.certified === true ? 1 : (s.certified === false ? 0 : null);
  parts.dropship = s.dropship === true ? 1 : (s.dropship === false ? 0 : null);
  parts.customization = s.customization === true ? 1 : (s.customization === false ? 0 : null);
  Object.keys(SUPPLIER_WEIGHTS).forEach(function (k) { if (parts[k] === null) missing.push(k); });
  if (missing.length) return { name: s.name || '', score: null, status: '数据不足', missing: missing,
    note: '缺少评分字段，不用假数据补齐' };
  const score = Object.keys(SUPPLIER_WEIGHTS).reduce(function (sum, k) { return sum + parts[k] * SUPPLIER_WEIGHTS[k]; }, 0);
  return { name: s.name || '', score: Number(score.toFixed(4)), status: '已评分', parts: parts };
}
function rankSuppliers(list) {
  const rows = (list || []).map(function (s) { return Object.assign({}, s, scoreSupplier(s)); });
  rows.sort(function (a, b) { return (b.score === null ? -1 : b.score) - (a.score === null ? -1 : a.score); });
  return rows;
}

/* ---------- 工厂规格书敏感信息检查 ---------- */
const SENSITIVE_PATTERNS = [
  { key: '售价', re: /(内部)?售价|target price|selling price|零售价/i },
  { key: '广告成本', re: /广告(占比|费|成本)|ad ratio|ppc|acos/i },
  { key: '到岸成本', re: /到岸成本|landed cost/i },
  { key: '毛利率', re: /毛利率|margin|利润率/i },
  { key: '保本广告占比', re: /保本广告占比|breakeven ad/i },
  { key: '目标采购底价', re: /目标采购底价|采购上限|max purchase/i },
  { key: '竞品ASIN', re: /\bB0[A-Z0-9]{8}\b/i },
  { key: '竞品品牌', re: /竞品品牌|competitor brand/i },
  { key: '内部差评统计数量', re: /差评(数|统计)|negative review count/i }
];
function scanSensitive(text) {
  const s = String(text || '');
  const leaks = SENSITIVE_PATTERNS.filter(function (p) { return p.re.test(s); }).map(function (p) { return p.key; });
  return { ok: leaks.length === 0, leaks: leaks, note: leaks.length ? '工厂版规格书含敏感信息，禁止导出' : '未发现内部敏感信息' };
}
function buildFactorySpec(prd) {
  // 只输出允许字段，主动排除所有内部商业信息
  return {
    title: prd.productName || '产品名称待补',
    purpose: prd.positioning || '用途待补',
    functions: prd.functions || [],
    material: prd.material || '材质待补',
    dimensions: prd.dimensions || '尺寸待补',
    packaging: prd.packaging || '包装要求待补',
    acceptance: prd.acceptance || '验收标准待补',
    certification: prd.certification || '认证要求待补',
    quoteRequest: prd.quoteRequest || '报价要求待补',
    generatedAt: U.now()
  };
}

module.exports = {
  RULES_VERSION, defaultRuleSet, ABS_FIELDS, ruleSummary,
  num, has, pct, money,
  screenCategory, screenCategories, RESTRICTED_KEYWORDS,
  runFilters, monthsBetween,
  clusterPositions, priceBand, inferShape,
  pickCompetitors,
  calcProfit, headwind, judgeProfit, maxPurchasePrice,
  REVIEW_GROUPS, classifyIssue, buildImprovement, reviewSummary,
  complianceChecklist, complianceLevel,
  SUPPLIER_WEIGHTS, scoreSupplier, rankSuppliers,
  SENSITIVE_PATTERNS, scanSensitive, buildFactorySpec
};
