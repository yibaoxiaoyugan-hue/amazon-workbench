/* 竞品对标核心逻辑：分组/关联、真实采集、KPI、AI 分析
   原则：所有数字来自真实 MCP 返回；取不到的字段显示待核实/待验证；历史不覆盖 */
'use strict';
const U = require('./util');

const STRATEGY_TAGS = ['继续观察', '调整价格', '增加促销', '优化 Listing', '优化关键词', '调整广告', '暂不处理'];
const LEVELS = {
  basic: { label: '基础巡检', tools: ['get_asin_info', 'get_asin_bsr'], credits: 4 },
  price: { label: '价格促销', tools: ['get_asin_info_trends'], credits: 1 },
  deep: { label: '深度分析', tools: ['get_asin_traffic', 'get_asin_orders_last_30_days', 'get_asin_keywords'], credits: 3 },
  history: { label: '历史趋势', tools: ['get_asin_bsr_trends', 'get_asin_traffic_trends', 'get_asin_order_trends'], credits: 3 },
  keyword: { label: '关键词对比', tools: ['get_multi_asin_keyword_comparison'], credits: 5 },
  variation: { label: '变体关系', tools: ['get_asin_variations'], credits: 5 }
};

/* 从真实 MCP 采集结果规范化为一个商品记录（只取已验证字段） */
function normalizeProduct(gathered) {
  const info = gathered.info && gathered.info.entities && gathered.info.entities[0];
  const bsr = gathered.bsr;
  const traffic = gathered.traffic && gathered.traffic.entities && gathered.traffic.entities[0];
  const orders = gathered.orders && gathered.orders.entities && gathered.orders.entities[0];
  const trendsList = (gathered.infoTrends && gathered.infoTrends.trends) || [];
  const last = trendsList.length ? trendsList[trendsList.length - 1] : null;
  const bsrRanks = (bsr && bsr.classificationRanks) || [];
  const mainRank = bsrRanks[0] || null;
  const catTree = bsr && bsr.amzCategoryTree;
  const category = catTree && catTree.browseName ? (catTree.browseName.translated || catTree.browseName.original) : '';
  const pd = last && last.priceDistribution;

  const stars = U.num(info && info.stars);
  const ratings = U.num(info && info.ratings);
  const price = U.num(info && info.price) !== null ? U.num(info && info.price) : (pd ? U.num(pd.display) : null);

  return {
    title: info && info.title ? info.title : '',
    image: info && (info.bigPicUrl || info.smallPicUrl) || '',
    url: info && info.amazonUrl || '',
    brand: info && info.brand || '',
    price: price,
    currency: info && info.currency || 'JPY',
    stars: stars,
    ratings: ratings,
    bulletPoints: (info && Array.isArray(info.bulletPoint) ? info.bulletPoint : []).slice(0, 5),
    streetDate: info && info.streetDate || '',
    bsr: mainRank ? { rank: mainRank.rank, category: category, all: bsrRanks } : null,
    categoryPath: catTree && Array.isArray(catTree.path) ? catTree.path.map(function (p) {
      return (p.rankingName && p.rankingName.translated) || (p.browseName && p.browseName.translated) || '';
    }).filter(Boolean) : [],
    // 促销字段：接口为空数组/空字符串，记为 empty（确认无该优惠），不伪造
    coupon: pd ? (Array.isArray(pd.coupon) && pd.coupon.length ? pd.coupon : []) : [],
    memberPrice: pd && pd.prime !== '' && pd.prime !== undefined && pd.prime !== null ? U.num(pd.prime) : null,
    deal: pd && typeof pd.deal === 'string' && pd.deal.trim() ? pd.deal.trim() : null,
    strikethrough: pd && pd.strikethrough !== '' ? U.num(pd.strikethrough) : null,
    traffic: traffic ? {
      total: U.num(traffic.totalTraffic), organic: U.num(traffic.organicTraffic), advertising: U.num(traffic.advertisingTraffic),
      organicRatio: U.num(traffic.organicTrafficRatio), advertisingRatio: U.num(traffic.advertisingTrafficRatio),
      totalGrowth: U.num(traffic.totalTrafficGrowthRate), organicTerms: U.num(traffic.organicSearchTermCount),
      adTerms: U.num(traffic.advertisingSearchTermCount)
    } : null,
    orders30d: orders ? U.num(orders.orders) : null,
    keywords: null,
    source: 'xydc-mcp',
    collectedAt: U.now(),
    availableThrough: trendsList.length ? trendsList[trendsList.length - 1].date : null
  };
}

/* 计算某 ASIN 的 7 天变化（价格/BSR/评分数量），只用真实历史 */
function calcChanges(history, asin) {
  const rows = (history || []).filter(function (h) { return h.asin === asin; });
  function series(type) { return rows.filter(function (h) { return h.type === type; }).sort(function (a, b) { return a.date.localeCompare(b.date); }); }
  function lastChange(type, field) {
    const s = series(type);
    if (s.length < 2) return null;
    const a = s[s.length - 2].data[field], b = s[s.length - 1].data[field];
    if (a === null || a === undefined || b === null || b === undefined) return null;
    return { from: a, to: b, delta: U.round(b - a, 2), pct: a !== 0 ? U.round((b - a) / Math.abs(a) * 100, 1) : null };
  }
  return {
    price: lastChange('price', 'price'),
    bsr: lastChange('bsr', 'rank'),
    ratings: lastChange('ratings', 'ratings')
  };
}

/* KPI：全部由真实关联与快照计算 */
function computeKpis(state) {
  const groups = state.competitorGroups || [];
  const rels = state.competitorRelations || [];
  const products = state.competitorProducts || [];
  const history = state.competitorHistory || [];
  const highlights = rels.filter(function (r) { return r.highlight; }).length;
  const enabledRels = rels.filter(function (r) { return r.enabled !== false; });
  // 降价：价格历史最近一次变化为负的竞品数
  let priceDown = 0, promoChange = 0, ratingChange = 0;
  const seen = {};
  enabledRels.forEach(function (r) {
    const key = r.site + ':' + r.asin;
    if (seen[key]) return; seen[key] = 1;
    const ch = calcChanges(history, r.asin);
    if (ch.price && ch.price.delta < 0) priceDown++;
    if (ch.ratings && ch.ratings.delta !== 0) ratingChange++;
    const p = products.find(function (x) { return x.asin === r.asin && x.site === r.site; });
    if (p && ((p.coupon && p.coupon.length) || p.deal || p.memberPrice !== null)) promoChange++;
  });
  return {
    ownedAsins: { value: groups.length, label: '监控子ASIN', delta: 0 },
    competitors: { value: enabledRels.length, label: '监控竞品', delta: 0 },
    priceDown: { value: priceDown, label: '竞品降价', sub: '近7天' },
    promoChange: { value: promoChange, label: '促销变化', sub: '优惠券/促销波动' },
    ratingChange: { value: ratingChange, label: '评价变化', sub: '评分数量变化' },
    highlights: { value: highlights, label: '重点关注', sub: '需重点跟进' }
  };
}

/* AI 竞品分析：引用真实数据、采集时间、来源，严格区分事实/推测/建议 */
function buildAiAnalysis(state, groupId) {
  const groups = state.competitorGroups || [];
  const rels = state.competitorRelations || [];
  const products = state.competitorProducts || [];
  const history = state.competitorHistory || [];
  const group = groupId ? groups.find(function (g) { return g.id === groupId; }) : groups[0];
  if (!group) return { facts: [], guesses: [], suggestions: [], disclaimer: '暂无竞品分组，无法生成分析', groupId: null };

  const groupRels = rels.filter(function (r) { return r.groupId === group.id && r.enabled !== false; });
  const own = products.find(function (p) { return p.asin === group.ownedAsin && p.site === group.site; });
  const comps = groupRels.map(function (r) { return products.find(function (p) { return p.asin === r.asin && p.site === r.site; }); }).filter(Boolean);
  const facts = [], guesses = [], suggestions = [];
  const at = own && own.collectedAt ? own.collectedAt : U.now();

  if (own && own.price !== null) {
    facts.push('自有商品 ' + own.asin + ' 当前价 ' + U.money(own.price, own.currency) + '，评分 ' +
      (own.stars || '—') + ' / ' + (own.ratings || '—') + ' 条，采集于 ' + at + '（来源 ' + own.source + '）。');
  }
  comps.forEach(function (c) {
    if (c.price !== null && own && own.price) {
      const diff = U.round((c.price - own.price) / own.price * 100, 1);
      facts.push('竞品 ' + c.asin + ' 当前价 ' + U.money(c.price, c.currency) + '，与自有差价 ' + (diff > 0 ? '+' : '') + diff + '%，采集于 ' + c.collectedAt + '（来源 ' + c.source + '）。');
    }
    const ch = calcChanges(history, c.asin);
    if (ch.price && ch.price.delta !== 0) {
      facts.push('竞品 ' + c.asin + ' 近7天价格' + (ch.price.delta < 0 ? '下降' : '上升') + ' ' + Math.abs(ch.price.pct || 0) + '%（' + ch.price.from + '→' + ch.price.to + '）。');
    }
    if (c.traffic && c.traffic.total !== null) {
      facts.push('竞品 ' + c.asin + ' 近7天总流量 ' + c.traffic.total.toLocaleString('zh-CN') + '，自然占比 ' +
        (c.traffic.organicRatio !== null ? U.pct(c.traffic.organicRatio) : '—') + '，采集于 ' + c.collectedAt + '。');
    }
    if (c.orders30d !== null) facts.push('竞品 ' + c.asin + ' 近30天订单 ' + c.orders30d.toLocaleString('zh-CN') + '（来源 ' + c.source + '）。');
    if (c.coupon && c.coupon.length) facts.push('竞品 ' + c.asin + ' 检测到优惠券字段，数据源返回：' + JSON.stringify(c.coupon).slice(0, 80));
  });

  // 推测：只基于事实，措辞谨慎，不把相关当因果
  const cheaper = comps.filter(function (c) { return own && c.price !== null && own.price && c.price < own.price; });
  if (cheaper.length) guesses.push('有 ' + cheaper.length + ' 个竞品价格低于自有商品，可能吸引部分价格敏感用户；但这只是价格差异，未验证是否直接导致转化变化。');
  const trafficDown = comps.filter(function (c) { return c.traffic && c.traffic.totalGrowth !== null && c.traffic.totalGrowth < 0; });
  if (trafficDown.length) guesses.push(trafficDown.length + ' 个竞品近7天流量环比下降，可能与促销结束或季节因素有关，需结合更多数据验证。');
  if (!facts.length) guesses.push('当前竞品尚无足够真实数据，暂不做推测。');

  suggestions.push('结合自身毛利与转化数据，判断是否需要跟进竞品价格；不要仅因价格差距调价。');
  suggestions.push('对标记为重点关注的竞品，按日观察价格与 BSR 变化，再决定是否增加促销。');
  suggestions.push('核对 Coupon 与会员价：当前西柚 MCP 相关字段为空，需在亚马逊后台人工确认后再决策。');

  return {
    groupId: group.id, ownedAsin: group.ownedAsin, facts, guesses, suggestions,
    disclaimer: '以上「事实」均来自西柚 MCP 真实返回并标注采集时间与来源；「推测」为基于数据的可能性判断，非确定结论；「建议」需结合业务实际由人工决策。相关性不等于因果。',
    generatedAt: U.now()
  };
}

function buildReport(state, groupId) {
  const ai = buildAiAnalysis(state, groupId);
  const lines = ['# 竞品对标分析报告', '', '生成时间：' + ai.generatedAt, ''];
  lines.push('## 一、事实（真实数据）');
  ai.facts.forEach(function (f) { lines.push('- ' + f); });
  lines.push('', '## 二、推测（需验证）');
  ai.guesses.forEach(function (f) { lines.push('- ' + f); });
  lines.push('', '## 三、建议（人工决策）');
  ai.suggestions.forEach(function (f) { lines.push('- ' + f); });
  lines.push('', '## 免责说明', ai.disclaimer);
  return { title: '竞品对标分析报告', content: lines.join('\n'), generatedAt: ai.generatedAt, source: 'xydc-mcp' };
}

/* 围绕一条「我的判断」做再分析：把判断内容与真实采集事实放在一起，结构化为 事实/判断/待核实/建议。
   不编造数字；无事实数据时明确说明。可作为离线数据分析，也可作为 DeepSeek 的事实上下文。 */
function buildDecisionAnalysis(state, decision) {
  decision = decision || {};
  const asins = (decision.asins || []).filter(Boolean);
  const rels = state.competitorRelations || [];
  const products = state.competitorProducts || [];
  // 找到判断关联 ASIN 所属分组；没有关联时取第一个分组
  let group = null;
  if (asins.length) {
    const rel = rels.find(function (r) { return asins.indexOf(r.asin) >= 0; }) ||
      (state.competitorGroups || []).find(function (g) { return asins.indexOf(g.ownedAsin) >= 0; });
    if (rel) group = (state.competitorGroups || []).find(function (g) { return g.id === rel.groupId; });
  }
  if (!group) group = (state.competitorGroups || [])[0];

  const ai = buildAiAnalysis(state, group && group.id);
  const related = products.filter(function (p) { return !asins.length || asins.indexOf(p.asin) >= 0; });
  const lines = [];
  lines.push('【针对你的判断做的再分析】' + (decision.content || '').slice(0, 120));
  if ((decision.tags || []).length) lines.push('策略标签：' + decision.tags.join('、'));
  lines.push('');
  lines.push('一、真实数据事实（西柚 MCP 采集）');
  const facts = ai.facts.filter(function (f) {
    return !asins.length || asins.some(function (a) { return f.indexOf(a) >= 0; });
  });
  if (facts.length) facts.slice(0, 8).forEach(function (f) { lines.push('· ' + f); });
  else if (related.length) related.slice(0, 8).forEach(function (p) {
    lines.push('· ' + p.asin + ' / ' + p.site + '：当前价 ' + U.money(p.price, p.currency) +
      '，评分 ' + (p.stars === null ? '—' : p.stars) + '，采集于 ' + p.collectedAt + '（来源 ' + p.source + '）。');
  });
  else lines.push('· 暂无与这些 ASIN 对应的真实采集数据，请先执行采集；不对缺失字段做任何估算。');

  lines.push('');
  lines.push('二、需要你核实的前提');
  lines.push('· Coupon / 会员价字段当前西柚 MCP 返回空值，是否叠加、是否真实生效需在亚马逊后台人工确认。');
  lines.push('· 价格与 BSR 为时点快照，趋势判断请以多次采集的历史为准。');
  lines.push('');
  lines.push('三、可执行的下一步建议（需人工决策）');
  (ai.suggestions || []).slice(0, 3).forEach(function (s) { lines.push('· ' + s); });
  if (decision.executeDate) lines.push('· 你计划于 ' + decision.executeDate + ' 执行，执行前建议再采集一次最新价格与 BSR。');
  lines.push('');
  lines.push(ai.disclaimer || '事实来自真实数据，推测非结论。');
  return lines.join('\n');
}

/* 构造发给 DeepSeek 的事实上下文：真实数据 + 判断 + 历史对话由调用方追加 */
function buildChatSystem(state, decision) {
  const ai = buildAiAnalysis(state, null);
  const factsText = (ai.facts || []).slice(0, 12).join('\n') || '（暂无真实采集事实）';
  return '你是亚马逊竞品对标的运营分析助手。严格依据下面由西柚 MCP 真实采集的数据回答，不得编造价格、BSR、订单等数字；' +
    '字段缺失就说未知，不做估算。区分「事实」「推测」「建议」，推测需标注待验证，最终决策由运营做出。回答简洁，用中文。\n\n' +
    '【真实采集事实】\n' + factsText + '\n\n' +
    '【运营的判断】\n' + String((decision && decision.content) || '') + '\n' +
    '标签：' + ((decision && decision.tags) || []).join('、') + '\n\n' +
    '【免责声明】' + (ai.disclaimer || '相关不等于因果。');
}

module.exports = {
  STRATEGY_TAGS, LEVELS, normalizeProduct, calcChanges, computeKpis,
  buildAiAnalysis, buildReport, buildDecisionAnalysis, buildChatSystem
};
