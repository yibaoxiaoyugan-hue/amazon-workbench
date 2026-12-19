/* 业务聚合中心：为「每日运营 / 广告运营 / 关键词与搜索 / 客服与售后 / 库存与备货 / 利润与定价 / Listing与内容 / 数据分析」页面提供真实聚合数据。
   原则：全部复用已落库的真实数据与已有工具，不编造数字；没有来源的指标一律标记 no_source。 */
'use strict';
const store = require('./store');
const U = require('./util');
const mcp = require('./mcp');
const home = require('./home');
const calendar = require('./calendar');

function arr(x) { return Array.isArray(x) ? x : []; }
function num(x) { return (x === null || x === undefined || x === '' || isNaN(Number(x))) ? null : Number(x); }
function ymd(x) { return x ? String(x).slice(0, 10) : ''; }
function short(x, n) {
  const s = String(x === null || x === undefined ? '' : x).replace(/\s+/g, ' ').trim();
  return s.length > (n || 90) ? s.slice(0, n || 90) + '…' : s;
}
function uniqBy(list, key) {
  const seen = {}; return list.filter(function (x) {
    const k = typeof key === 'function' ? key(x) : x[key];
    if (seen[k]) return false; seen[k] = 1; return true;
  });
}
function daysAgo(iso) {
  if (!iso) return null;
  return Math.round((Date.now() - new Date(iso).getTime()) / 86400000);
}

const PAGES = {
  daily: { label: '店铺巡检助手', desc: 'Listing 巡检、竞品追踪、异常监控、合规预警', icon: 'daily' },
  listing: { label: 'Listing 生成专家', desc: 'Listing 生成、诊断、优化、图片、A+、版本管理', icon: 'listing' },
  'ads-ops': { label: '广告运营', desc: '广告分析、搜索词诊断、否词、竞价、预算优化', icon: 'ads' },
  'keyword-ops': { label: '关键词监控助手', desc: '关键词挖掘、反查、词库管理、排名追踪', icon: 'keyword' },
  service: { label: '客服与售后', desc: '多语言回复、评论分析、VOC、退货分析', icon: 'service' },
  inventory: { label: '供应链助手', desc: '库存监控、销量预测、补货测算', icon: 'stock' },
  pricing: { label: '利润与定价', desc: '利润核算、售价测算、促销利润、亏损预警', icon: 'profit' }
};

/* 可执行的 Skill / 工作流挂载（全部指向真实存在的工具或应用） */
const SKILLS = {
  daily: [
    { name: 'Listing 每日巡检', kind: '工作流', run: 'inspection.collect', real: true, note: '调用西柚 MCP 采集真实价格/促销/BSR，会花积分' },
    { name: '竞品数据采集', kind: '工作流', run: 'competitor.collect.group', real: true, note: '按竞品分组真实采集' },
    { name: '经营异常诊断', kind: 'Agent', ask: '帮我汇总今天的运营异常并给出优先处理顺序', real: true, note: '由主 Agent 调用已有工具' }
  ],
  listing: [
    { name: 'Listing 九章诊断', kind: 'Skill', view: 'listing', act: 'listing.startDiag', real: true, note: '创建真实诊断任务并采集 MCP 证据' },
    { name: 'Listing 关键词覆盖', kind: 'Skill', real: true, note: '读取诊断任务中的真实关键词排名数据' },
    { name: 'Listing 优化建议', kind: 'Skill', real: true, note: '基于诊断发现生成待审核建议，需人工确认' }
  ],
  'ads-ops': [
    { name: '广告分析', kind: 'Skill', real: false, note: '西柚 MCP 无广告报表字段；需导入 SP/SB/SD 报表后启用' },
    { name: '搜索词诊断 / 否词推荐', kind: 'Skill', real: false, note: '依赖广告搜索词报表，当前未接入' },
    { name: '竞价与预算优化', kind: 'Skill', real: false, note: '依赖广告报表与出价数据，当前未接入' }
  ],
  'keyword-ops': [
    { name: '新品关键词调研', kind: '工作流', view: 'selection', real: true, note: '真实调用西柚 MCP 三轮反查，会花积分' },
    { name: '关键词排名追踪', kind: 'Skill', real: true, note: '来自诊断任务 get_asin_keywords 真实返回' },
    { name: '关键词分类与价值评估', kind: 'Skill', real: true, note: '基于已建词库的 ABA/CVR 等真实字段' }
  ],
  service: [
    { name: '评论 VOC 分析', kind: 'Skill', real: true, note: '读取选品任务中的真实评论数据（如有导入）' },
    { name: '退货原因分析', kind: 'Skill', real: false, note: '需导入退货报表' },
    { name: '多语言客服回复', kind: 'Skill', real: true, note: '由已配置的大模型生成；未配置时不可用' }
  ],
  inventory: [
    { name: 'FBA 智能备货', kind: 'Skill', real: false, note: '需导入库存报表（可售库存、在途、日均销量）' },
    { name: '销量预测', kind: 'Skill', real: false, note: '需历史销量时间序列' },
    { name: '库存风险预警', kind: 'Skill', real: false, note: '依赖库存报表' }
  ],
  pricing: [
    { name: '利润测算', kind: '工作流', view: 'pricing', real: true, note: '基于真实售价与自填成本的确定性计算' },
    { name: '售价测算', kind: 'Skill', real: true, note: '按目标利润率反推售价，公式可核对' },
    { name: '促销利润测算', kind: 'Skill', real: true, note: '结合日历中的真实促销计划计算' }
  ]
};

/* 每日运营指标：从完整目录里挑真实可用的指标（o.metrics 只含用户选中的 8 项核心指标，
   真实来源的 monitored/anomalies 等都在 metricCatalog 里），再补上核心经营指标保持完整口径 */
function dailyMetrics(o) {
  const byId = {};
  arr(o.metricCatalog).forEach(function (m) { byId[m.id] = m; });
  const wanted = ['monitored', 'anomalies', 'diagFindings', 'traffic', 'keywordPool', 'compChanges'];
  const real = wanted.map(function (id) { return byId[id]; }).filter(Boolean);
  const core = arr(o.metrics).filter(function (m) { return ['sales', 'orders', 'adSpend', 'acos', 'cvr', 'profit'].indexOf(m.id) >= 0; });
  // 真实指标在前，核心经营指标在后，最多 8 张卡
  return real.concat(core).slice(0, 8);
}
function dailyPage() {
  const s = store.load();
  const o = home.overview();
  const mism = arr(s.mismatches).filter(function (m) { return m.status !== '已解决' && m.status !== '已忽略'; });
  const diagFindings = arr(s.listingDiagnosisFindings).map(function (f) { return f.data || {}; });
  const risks = arr(s.listingRiskFindings).map(function (f) { return f.data || {}; });
  const compHistory = arr(s.competitorHistory);
  const priceChanges = compHistory.filter(function (h) { return h.type === 'price'; }).slice(0, 12).map(function (h) {
    return { asin: h.asin, site: h.site, date: h.date, price: h.data && h.data.price, source: h.source };
  });
  return {
    ok: true, view: 'daily', meta: PAGES.daily,
    metrics: dailyMetrics(o),
    metricCatalog: o.metricCatalog,
    brief: o.brief,
    todos: o.todos,
    anomalies: mism.map(function (m) {
      return { id: m.id, asin: m.asin, site: m.site, typeLabel: m.typeLabel, severity: m.severity,
        description: m.description, status: m.status, detectedAt: m.detectedAt, source: m.dataSource || '西柚 MCP' };
    }),
    diagnostics: o.automation.list.filter(function (r) { return r.module === 'AI Listing 诊断' || r.module === 'Listing 巡检'; }),
    competitor: {
      groups: arr(s.competitorGroups).length,
      relations: arr(s.competitorRelations).length,
      priceChanges: priceChanges,
      note: priceChanges.length ? '来自竞品真实采集历史（西柚 MCP）' : '竞品历史为空，请先在竞品对标中采集'
    },
    compliance: {
      risks: risks.slice(0, 10),
      findings: diagFindings.filter(function (f) { return /合规|风险|政策|catalog/i.test(String(f.issue_type || '') + String(f.source || '')); }).slice(0, 10),
      note: risks.length || diagFindings.length ? '来自真实诊断与合规检查结果' : '暂无合规检查数据，需先运行 Listing 诊断'
    },
    /* 流量来源占比：基于诊断任务 get_asin_keywords 的真实广告/自然流量 */
    trends: o.trends,
    automation: o.automation,
    trafficShare: buildTrafficShare(s),
    /* 重点关注商品：监控商品 + 最新快照的真实价格/BSR/评分 */
    focusProducts: buildFocusProducts(s),
    /* 竞品动态：竞品历史里的真实价格/BSR 变化 */
    competitorFeed: buildCompetitorFeed(s),
    skills: SKILLS.daily
  };
}

/* 流量来源占比（真实：get_asin_keywords 的 advertisingTraffic / organicTraffic） */
function buildTrafficShare(s) {
  const cov = arr(s.listingKeywordCoverage).map(function (x) { return x.data || {}; });
  const rows = cov.filter(function (c) {
    return num(c.traffic) !== null && num(c.traffic) > 0 && (num(c.advertisingTraffic) !== null || num(c.organicTraffic) !== null);
  });
  if (!rows.length) return null;
  let organic = 0, ad = 0, total = 0;
  rows.forEach(function (c) {
    const t = num(c.traffic) || 0;
    const a = num(c.advertisingTraffic) || 0;
    const o = num(c.organicTraffic) !== null ? num(c.organicTraffic) : Math.max(0, t - a);
    organic += o; ad += a; total += t;
  });
  // 关键词数量有限时不代表全店流量，明确标注口径
  return {
    total: total,
    rows: rows.length,
    segments: [
      { key: 'organic', label: '自然搜索', value: organic, pct: total ? Math.round(organic / total * 1000) / 10 : null },
      { key: 'ad', label: '广告流量', value: ad, pct: total ? Math.round(ad / total * 1000) / 10 : null }
    ],
    source: '西柚 MCP get_asin_keywords（' + rows.length + ' 个关键词合计，非全店 Sessions）',
    note: '仅覆盖已查询的关键词流量，不等同于 Amazon Business Reports 的 Sessions 口径。'
  };
}

/* 重点关注商品：真实快照字段 */
function buildFocusProducts(s) {
  const products = arr(s.products).filter(function (p) { return p.enabled !== false; }).slice(0, 6);
  const snaps = arr(s.snapshots);
  return products.map(function (p) {
    const snap = snaps.filter(function (x) { return x.asin === p.asin && (!p.site || x.site === p.site); })
      .sort(function (a, b) { return String(b.collectedAt).localeCompare(String(a.collectedAt)); })[0];
    const f = function (k) { const v = snap && snap.fields ? snap.fields[k] : null; return (v && v.status === 'verified' && v.value !== null && v.value !== undefined) ? v.value : null; };
    const bsr = p.lastBsr && p.lastBsr.rank ? p.lastBsr.rank : (snap && snap.fields && snap.fields.bsr && snap.fields.bsr.value && snap.fields.bsr.value.rank);
    return {
      asin: p.asin, site: p.site, group: p.group || '',
      title: short(p.titleSnapshot || (f('title') || ''), 46),
      price: p.lastPrice !== null && p.lastPrice !== undefined ? p.lastPrice : f('price'),
      currency: (f('currency') || ((p.lastPrice || 0) > 1000 ? 'JPY' : 'USD')),
      bsr: bsr || null,
      stars: p.lastStars || f('stars') || null,
      ratings: p.lastRatings || f('ratings') || null,
      at: p.lastSuccessAt || (snap && snap.collectedAt) || null,
      source: p.source || (snap && snap.source) || '—'
    };
  });
}

/* 竞品动态：真实竞品历史变化（价格 / BSR） */
function buildCompetitorFeed(s) {
  const hist = arr(s.competitorHistory);
  const byKey = {};
  hist.forEach(function (h) {
    const k = (h.asin || '') + '|' + (h.site || '') + '|' + (h.type || '');
    (byKey[k] = byKey[k] || []).push(h);
  });
  const feed = [];
  Object.keys(byKey).forEach(function (k) {
    const list = byKey[k].sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
    if (list.length < 2) return;
    const last = list[list.length - 1], prev = list[list.length - 2];
    const lv = num((last.data || {}).price) !== null ? num(last.data.price) : num((last.data || {}).rank);
    const pv = num((prev.data || {}).price) !== null ? num(prev.data.price) : num((prev.data || {}).rank);
    if (lv === null || pv === null || lv === pv) return;
    const diff = lv - pv;
    feed.push({
      asin: last.asin, site: last.site, type: last.type,
      label: last.type === 'price' ? '价格' : last.type === 'bsr' ? 'BSR' : last.type,
      from: pv, to: lv, diff: diff, pct: pv ? Math.round(diff / pv * 1000) / 10 : null,
      at: last.date, source: last.source || '西柚 MCP'
    });
  });
  return feed.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); }).slice(0, 8);
}

/* ---------- Listing 与内容 ---------- */
function listingPage() {
  const s = store.load();
  const tasks = arr(s.listingDiagnosisTasks);
  const latest = tasks.slice().sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); })[0] || null;
  const findings = latest ? arr(s.listingDiagnosisFindings).filter(function (f) { return f.taskId === latest.id; }).map(function (f) { return f.data || {}; }) : [];
  const suggestions = latest ? arr(s.listingOptimizationSuggestions).filter(function (x) { return x.taskId === latest.id; }) : [];
  const versions = latest ? arr(s.listingContentVersions).filter(function (x) { return x.taskId === latest.id; }) : [];
  const cov = latest ? arr(s.listingKeywordCoverage).filter(function (x) { return x.taskId === latest.id; }).map(function (x) { return x.data || {}; }) : [];
  const images = latest ? arr(s.listingImageRecommendations).filter(function (x) { return x.taskId === latest.id; }) : [];
  const bySeverity = { P0: 0, P1: 0, P2: 0, P3: 0 };
  findings.forEach(function (f) { if (bySeverity[f.severity] !== undefined) bySeverity[f.severity]++; });
  return {
    ok: true, view: 'listing', meta: PAGES.listing,
    latest: latest ? { id: latest.id, asin: latest.asin, site: latest.site, createdAt: latest.createdAt,
      nineChapters: arr(latest.nineChapters).length, sources: arr(latest.sources),
      content: latest.content || null, funnel: latest.funnel || null } : null,
    tasks: tasks.map(function (t) { return { id: t.id, asin: t.asin, site: t.site, createdAt: t.createdAt, mode: t.mode }; }),
    findings: findings.slice(0, 40).map(function (f) {
      return { issue: f.issue_type, severity: f.severity, evidence: arr(f.evidence), source: f.source,
        confidence: f.confidence, recommendation: f.recommendation, review: f.review_status };
    }),
    bySeverity: bySeverity,
    suggestions: suggestions.slice(0, 20),
    versions: versions.slice(0, 20),
    keywordCoverage: cov.slice(0, 30),
    images: images.slice(0, 12),
    skills: SKILLS.listing
  };
}

/* ---------- 广告运营 ---------- */
function adsPage() {
  const s = store.load();
  const o = home.overview();
  const adMetrics = o.metrics.filter(function (m) { return ['adSpend', 'acos', 'tacos', 'orders', 'sales'].indexOf(m.id) >= 0; });
  // 诊断任务中的真实流量拆分（广告流量 vs 自然流量）作为唯一可得的真实广告相关数据
  const tasks = arr(s.listingDiagnosisTasks);
  const cov = arr(s.listingKeywordCoverage).filter(function (x) { return tasks.length && x.taskId === tasks[0].id; }).map(function (x) { return x.data || {}; });
  const adTraffic = cov.filter(function (c) { return num(c.advertisingTraffic) !== null; });
  const spendTokens = arr(s.collectLogs).filter(function (l) { return /get_asin_traffic|get_asin_keywords/.test(l.message || ''); });
  return {
    ok: true, view: 'ads-ops', meta: PAGES['ads-ops'],
    metrics: adMetrics,
    trafficSplit: adTraffic.length ? {
      rows: adTraffic.slice(0, 20).map(function (c) {
        return { keyword: c.keyword, keywordZh: c.keywordZh, adTraffic: c.advertisingTraffic, organicTraffic: c.organicTraffic, total: c.traffic, adOrders: c.adOrders };
      }),
      note: '来自西柚 MCP get_asin_keywords 的真实广告/自然流量拆分；广告花费、ACOS、点击、转化仍无来源。'
    } : null,
    reportSources: [
      { name: 'SP 商品推广报表', status: '未导入', need: '需要广告活动/关键词/搜索词报表' },
      { name: 'SB 品牌推广报表', status: '未导入', need: '需要品牌推广报表' },
      { name: 'SD 商品展示报表', status: '未导入', need: '需要展示型推广报表' }
    ],
    callLogs: spendTokens.slice(0, 8).map(function (l) { return { message: l.message, at: l.at }; }),
    notice: '广告报表类指标（花费、ACOS、点击、转化、搜索词）在本工作台中尚无数据源。页面不展示估算值；导入报表或接通 Amazon Ads API 后才会出现真实数据。',
    skills: SKILLS['ads-ops']
  };
}

/* ---------- 关键词与搜索 ---------- */
function keywordPage() {
  const s = store.load();
  const tasks = arr(s.listingDiagnosisTasks);
  const cov = arr(s.listingKeywordCoverage).map(function (x) { return x.data || {}; });
  const byTask = {};
  arr(s.listingKeywordCoverage).forEach(function (x) { byTask[x.taskId] = (byTask[x.taskId] || 0) + 1; });
  let kr = null;
  try { kr = require('./home').__kr ? require('./home').__kr() : null; } catch (e) { kr = null; }
  return {
    ok: true, view: 'keyword-ops', meta: PAGES['keyword-ops'],
    diagnostics: tasks.map(function (t) {
      return { id: t.id, asin: t.asin, site: t.site, createdAt: t.createdAt, keywords: byTask[t.id] || 0 };
    }),
    keywords: cov.slice(0, 60).map(function (c) {
      return { keyword: c.keyword, keywordZh: c.keywordZh, traffic: c.traffic, rank: c.rank, organic: c.organicTraffic,
        ad: c.advertisingTraffic, cvr: c.cvr, status: c.status, source: c.source };
    }),
    rankTrack: cov.filter(function (c) { return num(c.rank) !== null; }).slice(0, 30).map(function (c) {
      return { keyword: c.keyword, rank: c.rank, page: c.rankPage, at: c.rankAt };
    }),
    wordBanks: kr ? kr : null,
    skills: SKILLS['keyword-ops'],
    notice: '关键词数据全部来自诊断任务中 get_asin_keywords 的真实返回；未运行诊断的 ASIN 不会出现在这里。'
  };
}

/* ---------- 客服与售后 ---------- */
function servicePage() {
  const s = store.load();
  const reviews = [];
  arr(s.selectionReviews).forEach(function (r) {
    const d = r.data || r;
    if (d && (d.text || d.content || d.title)) reviews.push(d);
  });
  const vocFindings = arr(s.selectionFindings).filter(function (f) {
    const d = f.data || f; return /voc|review|评论|痛点|退货/i.test(String(d.category || d.type || ''));
  }).map(function (f) { return f.data || f; });
  return {
    ok: true, view: 'service', meta: PAGES.service,
    reviews: reviews.slice(0, 40).map(function (r) {
      return { rating: r.rating || r.stars || null, title: r.title || '', text: short(r.text || r.content || '', 200), date: r.date || r.at || null };
    }),
    reviewCount: reviews.length,
    voc: vocFindings.slice(0, 20),
    returnSources: [{ name: '退货报表', status: '未导入', need: '需要选择退货原因、退货率、ASIN 维度数据' }],
    notice: reviews.length ? '评论数据来自选品/诊断模块中真实导入或采集的内容。' : '当前没有真实评论数据。评论与 VOC 分析需要先在选品任务中导入评论或接通评论接口。',
    skills: SKILLS.service
  };
}

/* ---------- 库存与备货 ---------- */
function inventoryPage() {
  const s = store.load();
  const products = arr(s.products).filter(function (p) { return p.enabled !== false; });
  const diag = arr(s.listingDiagnosisTasks)[0] || null;
  const funnel = diag && diag.funnel ? (diag.data ? diag.data : diag.funnel) : null;
  return {
    ok: true, view: 'inventory', meta: PAGES.inventory,
    products: products.map(function (p) {
      return { asin: p.asin, site: p.site, group: p.group, title: short(p.titleSnapshot, 60), lastAt: p.lastSuccessAt,
        stale: daysAgo(p.lastSuccessAt) };
    }),
    stockSources: [
      { name: 'FBA 可售库存', status: '未导入', need: '需要库存报表（可售、在途、预留）' },
      { name: '日均销量', status: '未导入', need: '需要销售报表时间序列' },
      { name: '补货周期 / 供应商交期', status: '未录入', need: '需要录入供应商交期与头程时效' }
    ],
    salesHint: funnel && funnel.current ? { units: funnel.current.units, source: funnel.current.unitsSource } : null,
    notice: '库存可售天数 = 可售库存 ÷ 日均销量。两个输入在当前工作台都没有真实来源，因此不计算、不估算。导入库存与销售报表后该页会给出真实备货结论。',
    skills: SKILLS.inventory
  };
}

/* ---------- 利润与定价 ---------- */
function pricingPage() {
  const s = store.load();
  const products = arr(s.products);
  const plans = arr(s.plans);
  const prof = arr(s.selectionProfitScenarios);
  return {
    ok: true, view: 'pricing', meta: PAGES.pricing,
    products: products.map(function (p) {
      return { asin: p.asin, site: p.site, price: p.lastPrice, currency: (p.lastPrice && p.lastPrice > 1000) ? 'JPY' : 'USD',
        source: p.source, at: p.lastSuccessAt };
    }),
    plans: plans.slice(0, 20).map(function (p) {
      return { id: p.id, type: p.type, asins: p.asins, site: p.site, original: p.originalPrice,
        member: p.plannedMemberPrice, deal: p.plannedDealPrice || p.plannedPrice, start: p.startDate, end: p.endDate, status: p.status };
    }),
    scenarios: prof.slice(0, 20),
    costInputs: [
      { name: '采购成本', status: '未录入' }, { name: '头程运价', status: '未录入' },
      { name: 'FBA 配送费', status: '未录入' }, { name: '平台佣金率', status: '未录入' },
      { name: '退货率', status: '未录入' }
    ],
    notice: '利润测算需要售价（已有真实来源）+ 成本结构（需人工录入或导入）。成本未录入时不做利润结论，避免给出看似精确的错误数字。',
    skills: SKILLS.pricing
  };
}

/* 已下线页面：广告运营 / 客服与售后 / 利润与定价 */
const RETIRED = { 'ads-ops': '广告运营', service: '客服与售后', pricing: '利润与定价' };

function page(view) {
  if (RETIRED[view]) return { ok: false, retired: true, error: '「' + RETIRED[view] + '」页面已下线' };
  const fn = { daily: dailyPage, listing: listingPage,
    'keyword-ops': keywordPage, inventory: inventoryPage }[view];
  if (!fn) return { ok: false, error: '未知业务页面：' + view };
  try { return fn(); } catch (e) { return { ok: false, error: e.message }; }
}

/* ---------- 数据分析：跨模块经营分析 / 复盘 / 报告 ---------- */
function analytics(p) {
  const s = store.load();
  const o = home.overview();
  const days = Number(p && p.days) || 30;
  const logs = arr(s.collectLogs);
  const credits = logs.reduce(function (n, l) {
    const m = /消耗\s*(\d+)\s*credits/i.exec(l.message || '');
    return n + (m ? Number(m[1]) : 0);
  }, 0);
  const collectByAction = {};
  logs.forEach(function (l) { collectByAction[l.action || 'other'] = (collectByAction[l.action || 'other'] || 0) + 1; });
  const diag = arr(s.listingDiagnosisTasks);
  const findings = arr(s.listingDiagnosisFindings).map(function (f) { return f.data || {}; });
  const mism = arr(s.mismatches);
  const snapshotDays = {};
  arr(s.snapshots).forEach(function (x) { snapshotDays[ymd(x.date || x.collectedAt)] = (snapshotDays[ymd(x.date || x.collectedAt)] || 0) + 1; });
  return {
    ok: true, days: days,
    metrics: o.metrics,
    trends: o.trends,
    funnel: {
      monitored: arr(s.products).length,
      snapshots: arr(s.snapshots).length,
      collectTimes: logs.length,
      creditsUsed: credits,
      diagnostics: diag.length,
      findings: findings.length,
      anomalies: mism.length,
      resolved: mism.filter(function (m) { return m.status === '已解决'; }).length
    },
    collectByAction: Object.keys(collectByAction).map(function (k) { return { action: k, count: collectByAction[k] }; }),
    snapshotDays: Object.keys(snapshotDays).sort().map(function (d) { return { date: d, count: snapshotDays[d] }; }),
    moduleHealth: o.sync,
    reportTemplates: [
      { key: 'daily', name: '运营日报', real: true, source: 'listings 巡检 + 待办 + 简报（真实聚合）' },
      { key: 'weekly', name: '运营周报', real: true, source: '主 Agent 周报工作流：汇总各模块真实结论' },
      { key: 'listing', name: 'Listing 诊断报告', real: true, source: '诊断任务九章结构 + 审核建议' },
      { key: 'keyword', name: '关键词调研报告', real: true, source: '关键词调研导出的 17 列报表' },
      { key: 'ads', name: '广告分析报告', real: false, source: '待接入广告报表后启用' }
    ],
    calendar: { running: calendar.reminders(s).length },
    note: '数据分析不产生新数据，只对已落存的真实记录做跨模块汇总。缺少来源的指标保持「未接入」，不做推算。'
  };
}

/* ---------- 数据中心 ---------- */
function dataCenter() {
  const s = store.load();
  const kb = require('./knowledge-base');
  const kbs = kb.stats();
  const secret = store.getSecrets ? store.getSecrets() : {};
  const mcpCfg = mcp.tokenConfigured();
  return {
    ok: true,
    assets: [
      { key: 'products', name: '产品库', count: arr(s.products).length, desc: '监控中的 ASIN × 站点', view: 'data',
        fields: '价格 / 会员价 / Coupon / BSR / 评分（西柚 MCP 实测）', real: true },
      { key: 'competitor', name: '竞品库', count: arr(s.competitorProducts).length, desc: '已建立竞品关系的商品',
        fields: '价格 / BSR / 促销 / Listing 变更（真实采集）', real: true },
      { key: 'keywords', name: '关键词库', count: arr(s.listingKeywordCoverage).length + arr(s.selectionKeywords).length,
        desc: '诊断关键词覆盖 + 选品词库', fields: '流量 / 排名 / CVR / ABA', real: true },
      { key: 'knowledge', name: '知识库', count: kbs.docs, desc: kbs.chunks + ' 个可检索片段', fields: '文件夹 / 文档 / 切分片段', real: true },
      { key: 'plans', name: '促销计划', count: arr(s.plans).length, desc: '运营录入的计划值', fields: '计划价 / 期间 / 状态', real: true },
      { key: 'reports', name: '业务报表', count: 0, desc: '销售 / 广告 / 库存报表', fields: '未导入', real: false }
    ],
    connections: [
      { name: '西柚 MCP', status: mcpCfg ? '已连接' : '未配置', detail: mcpCfg ? 'Token 已保存，可真实调用' : '请在模型连接器配置中填写 Token', real: mcpCfg, view: 'modelconfig' },
      { name: 'DeepSeek 大模型', status: (secret.deepseek && secret.deepseek.apiKey) ? '已连接' : '未配置',
        detail: '用于意图识别与报告归纳，不影响数据真实性', real: !!(secret.deepseek && secret.deepseek.apiKey), view: 'modelconfig' },
      { name: '多宝鱼 MCP', status: '不使用', detail: '按约定不接入该供应商', real: false },
      { name: 'Amazon Ads / SP-API', status: '未接入', detail: '需要授权后方可读取广告与销售数据', real: false }
    ],
    kb: { folders: arr(s.kbFolders).length, docs: kbs.docs, chunks: kbs.chunks },
    importSources: [
      { name: '知识库文件导入', status: '可用', detail: 'TXT/MD/CSV/TSV/JSON/XLSX/DOCX 真实解析', view: 'data' },
      { name: '评论 / 退货报表导入', status: '可用（选品模块内）', detail: '在选品与市场调研中导入', view: 'research' },
      { name: '广告报表', status: '可用', detail: '广告后台 CSV 可导入并自动对比（广告优化师页）', view: 'ads' },
      { name: '销售 / 库存报表', status: '待开发', detail: '解析器尚未实现，页面不会展示假数据' }
    ]
  };
}

/* ---------- 选品与市场调研项目 ---------- */
function selectionProjects() {
  const s = store.load();
  const tasks = arr(s.selectionTasks);
  return {
    ok: true,
    projects: tasks.map(function (t) {
      const c = t.currentStep || {};
      return {
        id: t.id, name: t.name, marketplace: t.marketplace, status: t.status,
        createdAt: t.createdAt, updatedAt: t.updatedAt,
        step: c.key || t.currentStep || '—', stepStatus: t.stepStatus || '—',
        steps: arr(t.stepHistory).map(function (h) { return { key: h.step || h.key, at: h.at, status: h.status }; }),
        progress: t.progress || null,
        products: arr(t.selectedProducts).length,
        competitors: arr(t.competitors).length,
        keywords: arr(t.selectionKeywords).filter(function (k) { return k.taskId === t.id; }).length,
        prds: arr(t.prdVersions).length
      };
    }),
    stages: ['方向确认', '市场规模', '细分品类', '竞品拆解', '利润测算', '合规审核', '开品资料', '供应商'],
    note: '项目列表直接取自选品工作台的真实任务；新建与推进请在选品工作台中操作，本页只做跨项目汇总与成果查看。'
  };
}

module.exports = { PAGES, page, analytics, dataCenter, selectionProjects, SKILLS };
