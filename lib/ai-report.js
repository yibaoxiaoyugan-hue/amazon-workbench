/* AI 运营助手 · 结构化报告引擎
   按任务类型动态产出报告块（KPI / 趋势 / 关键问题 / 优化建议 / 数据表）。
   所有数值来自真实落库记录；缺数据的指标标记 unavailable 并说明原因，不编造。
   数值计算全部是确定性逻辑，模型只负责诊断与建议文字。 */
'use strict';
const store = require('./store');
const home = require('./home');

function arr(x) { return Array.isArray(x) ? x : []; }
function num(x) { return (x === null || x === undefined || x === '' || isNaN(Number(x))) ? null : Number(x); }
function round(x, d) { const p = Math.pow(10, d || 1); return Math.round(x * p) / p; }
function ymd(x) { return x ? String(x).slice(0, 10) : ''; }
function now() { return new Date().toISOString(); }

/* 报告类型识别：由意图 key 映射 */
const REPORT_BY_INTENT = {
  keyword: 'keyword', listing: 'listing', diagnosis: 'listing', competitor: 'competitor',
  inspection: 'inspection', business: 'business', selection: 'selection', report: 'business',
  ads: 'ads', inventory: 'inventory', profit: 'profit'
};

/* ---------- 基础取数 ---------- */
function pickListings(ctx) {
  const s = store.load();
  const products = arr(s.products);
  const wanted = arr(ctx && ctx.listings);
  if (wanted.length) return products.filter(function (p) { return wanted.indexOf(p.asin) >= 0; });
  if (ctx && ctx.store && ctx.store.site) return products.filter(function (p) { return p.site === ctx.store.site; });
  return products;
}
function pickCompetitors(ctx) {
  const s = store.load();
  const wanted = arr(ctx && ctx.competitors);
  const pool = arr(s.competitorProducts).concat(arr(s.competitorRelations));
  const seen = {};
  const out = [];
  pool.forEach(function (c) {
    if (!c.asin || seen[c.asin]) return;
    if (wanted.length && wanted.indexOf(c.asin) < 0) return;
    seen[c.asin] = 1; out.push(c);
  });
  return out;
}
function latestSnap(asin, site) {
  const s = store.load();
  return arr(s.snapshots).filter(function (x) { return x.asin === asin && (!site || x.site === site); })
    .sort(function (a, b) { return String(b.collectedAt).localeCompare(String(a.collectedAt)); })[0] || null;
}

/* ---------- 各报告构建 ---------- */

/* 广告表现分析 */
function buildAds(ctx) {
  const s = store.load();
  const products = pickListings(ctx);
  const asins = products.map(function (p) { return p.asin; });
  const cov = arr(s.listingKeywordCoverage).filter(function (x) {
    return !arr(ctx && ctx.listings).length || asins.length === 0 ? true : arr(s.listingDiagnosisTasks).some(function (t) {
      return t.id === x.taskId && asins.indexOf(t.asin) >= 0;
    });
  }).map(function (x) { return Object.assign({ _task: x.taskId }, x.data || {}); });

  const withTraffic = cov.filter(function (c) { return num(c.traffic) !== null; });
  let adTraffic = 0, organicTraffic = 0, total = 0;
  withTraffic.forEach(function (c) {
    const t = num(c.traffic) || 0;
    const a = num(c.advertisingTraffic) || 0;
    adTraffic += a; organicTraffic += (num(c.organicTraffic) !== null ? num(c.organicTraffic) : Math.max(0, t - a)); total += t;
  });
  const adShare = total ? round(adTraffic / total * 100, 1) : null;

  const kpis = [
    { label: '广告花费', value: null, unit: '¥', status: 'unavailable', note: '无 SP/SB/SD 广告报表数据源' },
    { label: '广告销售额', value: null, unit: '¥', status: 'unavailable', note: '无广告报表数据源' },
    { label: 'ACOS', value: null, unit: '%', status: 'unavailable', note: '需要广告花费与广告销售额' },
    { label: 'ROAS', value: null, unit: 'x', status: 'unavailable', note: '需要广告销售额与花费' },
    { label: 'CTR', value: null, unit: '%', status: 'unavailable', note: '需要广告点击与曝光' },
    { label: '广告流量占比', value: adShare, unit: '%', status: adShare === null ? 'unavailable' : 'real',
      note: adShare === null ? '暂无关键词流量数据' : ('来自 ' + withTraffic.length + ' 个关键词真实流量拆分') }
  ];

  // 真实趋势：广告流量（来自诊断流量/关键词）
  const series = [];
  const task = arr(s.listingDiagnosisTasks)[0];
  const ev = (task && task.mcpEvidence) || {};
  const trafficTrend = arr(ev.trafficTrends && ev.trafficTrends.rows);
  if (trafficTrend.length) {
    const adsPts = trafficTrend.map(function (r) { return { date: ymd(r.date), value: num(r.advertising) }; }).filter(function (p) { return p.value !== null; });
    const orgPts = trafficTrend.map(function (r) { return { date: ymd(r.date), value: num(r.organic) }; }).filter(function (p) { return p.value !== null; });
    if (adsPts.length) series.push({ key: 'adTraffic', label: '广告流量趋势', unit: '次', points: adsPts, source: '西柚 MCP get_asin_traffic_trends' });
    if (orgPts.length) series.push({ key: 'organicTraffic', label: '自然流量趋势', unit: '次', points: orgPts, source: '西柚 MCP get_asin_traffic_trends' });
  }
  if (!series.length && withTraffic.length) {
    series.push({ key: 'kwTraffic', label: '关键词流量（广告 vs 自然）', unit: '次', kind: 'bar',
      points: withTraffic.slice(0, 10).map(function (c) {
        return { date: c.keyword || c.keywordZh || '-', value: num(c.advertisingTraffic) || 0, second: num(c.organicTraffic) || 0 };
      }), source: '西柚 MCP get_asin_keywords（广告流量 / 自然流量）' });
  }

  // 关键问题（真实数据推导）
  const issues = [];
  if (adShare !== null && adShare > 40) issues.push({ severity: 'P2', title: '广告流量占比偏高', detail: '关键词合计流量中广告流量占 ' + adShare + '%，自然流量偏弱（' + round(organicTraffic / total * 100, 1) + '%），对广告依赖较高。' });
  if (adShare !== null && adShare < 15 && adTraffic > 0) issues.push({ severity: 'P3', title: '广告流量占比偏低', detail: '广告流量仅占 ' + adShare + '%，可评估是否加大精准词投放。' });
  const lowAd = withTraffic.filter(function (c) { return num(c.advertisingTraffic) > 0 && num(c.cvr) !== null && num(c.cvr) < 0.05; });
  if (lowAd.length) issues.push({ severity: 'P2', title: '高花费低转化候选词 ' + lowAd.length + ' 个', detail: '以下关键词有广告流量但 CVR < 5%：' + lowAd.slice(0, 5).map(function (c) { return c.keyword || c.keywordZh; }).join('、') + '（建议列为否词候选，需广告报表确认花费后判断）' });
  issues.push({ severity: 'P1', title: '广告花费与 ACOS 无法计算', detail: '工作台尚未接入 SP/SB/SD 广告报表，无法给出真实 ACOS 与花费结论。请导入广告报表后再做优化决策，避免基于估算调整出价。' });

  // 优化建议（基于真实数据的可执行动作）
  const suggestions = [];
  suggestions.push({ type: '数据', text: '先导入最近 7/30 天 SP 广告报表（活动、关键词、搜索词三层），这是判断 ACOS 上升原因的唯一真实依据。' });
  if (lowAd.length) suggestions.push({ type: '否词', text: '对 ' + lowAd.slice(0, 5).map(function (c) { return '「' + (c.keyword || c.keywordZh) + '」'; }).join('') + ' 建立否定关键词候选清单，待广告报表确认花费后执行。' });
  if (adShare !== null) suggestions.push({ type: '结构', text: '当前广告流量占比 ' + adShare + '%，建议按「精准词 / 长尾词 / 竞品词」三档拆分活动结构，避免单一活动吃掉预算。' });
  suggestions.push({ type: '竞价', text: '竞价与预算调整属于外部写操作，需人工审批后在卖家后台执行，工作台不代提交。' });

  // 重点 ASIN 表（真实价格 / BSR / 评分 / 关键词流量）
  const asinRows = products.slice(0, 8).map(function (p) {
    const snap = latestSnap(p.asin, p.site);
    const bs = p.lastBsr && p.lastBsr.rank ? p.lastBsr.rank : null;
    const covRows = arr(s.listingKeywordCoverage).filter(function (x) {
      const t = arr(s.listingDiagnosisTasks).find(function (t) { return t.id === x.taskId; });
      return t && t.asin === p.asin;
    }).map(function (x) { return x.data || {}; });
    const adT = covRows.reduce(function (n, c) { return n + (num(c.advertisingTraffic) || 0); }, 0);
    const orgT = covRows.reduce(function (n, c) { return n + (num(c.organicTraffic) || 0); }, 0);
    return {
      asin: p.asin, site: p.site, name: String(p.titleSnapshot || p.asin).slice(0, 40),
      price: num(p.lastPrice), currency: (num(p.lastPrice) || 0) > 1000 ? 'JPY' : 'USD',
      bsr: bs, stars: num(p.lastStars), ratings: num(p.lastRatings),
      adTraffic: adT || null, organicTraffic: orgT || null,
      diagnosis: adT === 0 && orgT === 0 ? '无流量数据' : (orgT > adT ? '自然流量为主' : '广告流量为主')
    };
  });

  return {
    type: 'ads', title: '广告表现分析报告',
    subtitle: ctx && ctx.range ? ('（' + ctx.range.label + '：' + ctx.range.start + ' ~ ' + ctx.range.end + '）') : '',
    kpis: kpis, series: series, issues: issues, suggestions: suggestions,
    tables: [{ title: '重点 ASIN 表现（真实采集值）', columns: [
      { key: 'asin', label: 'ASIN' }, { key: 'name', label: '商品名称' }, { key: 'price', label: '当前价' },
      { key: 'bsr', label: 'BSR' }, { key: 'adTraffic', label: '广告流量' }, { key: 'organicTraffic', label: '自然流量' },
      { key: 'diagnosis', label: '流量结构' }
    ], rows: asinRows }],
    datanote: '本报告真实可用部分是流量结构与商品表现；广告花费、ACOS、ROAS、CTR 因缺少广告报表数据源而显示「未接入」，不做估算。',
    sources: ['西柚 MCP get_asin_keywords / get_asin_traffic_trends', '商品库真实采集值']
  };
}

/* Listing 诊断 / 优化 */
function buildListing(ctx) {
  const s = store.load();
  const products = pickListings(ctx);
  const asins = products.map(function (p) { return p.asin; });
  const tasks = arr(s.listingDiagnosisTasks).filter(function (t) { return !asins.length || asins.indexOf(t.asin) >= 0; });
  const task = tasks[0] || arr(s.listingDiagnosisTasks)[0];
  const findings = task ? arr(s.listingDiagnosisFindings).filter(function (f) { return f.taskId === task.id; }).map(function (f) { return f.data || {}; }) : [];
  const sev = { P0: 0, P1: 0, P2: 0, P3: 0 };
  findings.forEach(function (f) { if (sev[f.severity] !== undefined) sev[f.severity]++; });
  const cov = task ? arr(s.listingKeywordCoverage).filter(function (x) { return x.taskId === task.id; }).map(function (x) { return x.data || {}; }) : [];
  const ranked = cov.filter(function (c) { return num(c.rank) !== null; });

  return {
    type: 'listing', title: 'Listing 诊断分析报告',
    subtitle: task ? ('（' + task.asin + ' · ' + task.site + '）') : '',
    kpis: [
      { label: '诊断发现', value: findings.length, unit: '项', status: task ? 'real' : 'unavailable', note: task ? '来自真实诊断任务' : '尚无诊断任务' },
      { label: 'P1 高危', value: sev.P1, unit: '项', status: task ? 'real' : 'unavailable', note: '需优先处理' },
      { label: 'P2 中危', value: sev.P2, unit: '项', status: task ? 'real' : 'unavailable', note: '建议处理' },
      { label: '关键词覆盖', value: cov.length, unit: '词', status: task ? 'real' : 'unavailable', note: 'get_asin_keywords 真实返回' },
      { label: '有排名关键词', value: ranked.length, unit: '词', status: task ? 'real' : 'unavailable', note: '自然排名可查' }
    ],
    series: [],
    issues: findings.slice(0, 8).map(function (f) {
      return { severity: f.severity || 'P2', title: f.issue_type || '诊断发现',
        detail: arr(f.evidence).join('；') || f.recommendation || '' };
    }),
    suggestions: (task ? arr(s.listingOptimizationSuggestions).filter(function (x) { return x.taskId === task.id; }) : [])
      .slice(0, 6).map(function (x) {
        const d = x.data || x;
        return { type: '优化', text: (d.field || d.type || 'Listing') + '：' + (d.content || d.suggestion || d.text || '') };
      }),
    tables: [{
      title: '关键词排名与流量', columns: [
        { key: 'keyword', label: '关键词' }, { key: 'keywordZh', label: '中文' },
        { key: 'traffic', label: '流量' }, { key: 'rank', label: '自然排名' },
        { key: 'advertisingTraffic', label: '广告流量' }
      ], rows: cov.slice(0, 15)
    }],
    datanote: task ? '数据来自真实诊断任务与 MCP 返回；建议需人工审核后采用。' : '尚无诊断任务，请先在「Listing 生成专家」或监控中心发起诊断。',
    sources: ['西柚 MCP get_asin_info / get_asin_keywords', 'Listing 诊断任务']
  };
}

/* 竞品对比 */
function buildCompetitor(ctx) {
  const s = store.load();
  const comps = pickCompetitors(ctx);
  const mine = pickListings(ctx);
  const rows = [];
  const push = function (o) {
    const snap = latestSnap(o.asin, o.site);
    rows.push({
      asin: o.asin, site: o.site, role: o.role,
      name: String(o.title || o.titleSnapshot || o.asin).slice(0, 36),
      price: num(o.price !== undefined ? o.price : (o.lastPrice)),
      bsr: (o.lastBsr && o.lastBsr.rank) || (snap && snap.fields && snap.fields.bsr && snap.fields.bsr.value && snap.fields.bsr.value.rank) || null,
      stars: num(o.lastStars) || (snap && snap.fields && snap.fields.stars && snap.fields.stars.value) || null,
      ratings: num(o.lastRatings) || (snap && snap.fields && snap.fields.ratings && snap.fields.ratings.value) || null
    });
  };
  mine.forEach(function (p) { push({ asin: p.asin, site: p.site, role: '自家', title: p.titleSnapshot, price: p.lastPrice, lastBsr: p.lastBsr, lastStars: p.lastStars, lastRatings: p.lastRatings }); });
  comps.forEach(function (c) { push({ asin: c.asin, site: c.site, role: '竞品', title: c.title, price: c.price, lastPrice: c.lastPrice }); });

  const hist = arr(s.competitorHistory);
  const changes = hist.filter(function (h) { return h.type === 'price' || h.type === 'bsr'; }).slice(0, 20).map(function (h) {
    return { date: h.date, asin: h.asin, type: h.type === 'price' ? '价格' : 'BSR', value: (h.data || {}).price !== undefined ? h.data.price : (h.data || {}).rank };
  });

  const myPrice = rows.filter(function (r) { return r.role === '自家' && r.price; });
  const compPrice = rows.filter(function (r) { return r.role === '竞品' && r.price; });
  const avgMine = myPrice.length ? round(myPrice.reduce(function (n, r) { return n + r.price; }, 0) / myPrice.length, 0) : null;
  const avgComp = compPrice.length ? round(compPrice.reduce(function (n, r) { return n + r.price; }, 0) / compPrice.length, 0) : null;

  const issues = [];
  if (avgMine !== null && avgComp !== null) {
    const diff = round((avgMine - avgComp) / avgComp * 100, 1);
    issues.push({ severity: Math.abs(diff) > 15 ? 'P2' : 'P3', title: '价格定位差异 ' + (diff > 0 ? '+' : '') + diff + '%',
      detail: '自家均价 ' + avgMine + '，竞品均价 ' + avgComp + '。' + (diff > 0 ? '定价偏高，需强化差异化卖点或评估促销空间。' : '定价偏低，需注意利润空间与品牌定位。') });
  }
  if (!comps.length) issues.push({ severity: 'P2', title: '尚未选择竞品', detail: '请在右侧「竞品维度」选择竞品后重新分析。' });

  return {
    type: 'competitor', title: '竞品对比分析报告', subtitle: '',
    kpis: [
      { label: '自家商品', value: myPrice.length, unit: '个', status: 'real', note: '' },
      { label: '竞品数量', value: comps.length, unit: '个', status: comps.length ? 'real' : 'unavailable', note: comps.length ? '来自竞品库' : '未选择竞品' },
      { label: '自家均价', value: avgMine, unit: '', status: avgMine === null ? 'unavailable' : 'real', note: '' },
      { label: '竞品均价', value: avgComp, unit: '', status: avgComp === null ? 'unavailable' : 'real', note: '' },
      { label: '采集变化', value: changes.length, unit: '条', status: changes.length ? 'real' : 'idle', note: '价格 / BSR 历史' }
    ],
    series: [], issues: issues,
    suggestions: [
      { type: 'Listing', text: '对比竞品标题与五点中的高频卖点，补齐自家缺失的差异化表述。' },
      { type: '关键词', text: '找出竞品有排名、自家缺失的关键词，加入下一轮布局。' },
      { type: '价格', text: '价格调整属于外部写操作，需人工审批后在后台执行。' }
    ],
    tables: [{ title: '自家 vs 竞品（真实采集值）', columns: [
      { key: 'role', label: '类型' }, { key: 'asin', label: 'ASIN' }, { key: 'name', label: '商品' },
      { key: 'price', label: '价格' }, { key: 'bsr', label: 'BSR' }, { key: 'stars', label: '评分' }, { key: 'ratings', label: '评分数' }
    ], rows: rows }],
    datanote: '价格、BSR、评分来自真实采集；未采集字段显示为空，不做推算。',
    sources: ['竞品库', '西柚 MCP 采集历史']
  };
}

/* 经营总览 / 日报周报 */
function buildBusiness(ctx) {
  const ov = home.overview();
  const metrics = arr(ov.metrics);
  const real = metrics.filter(function (m) { return m.status !== 'no_source'; });
  const noSrc = metrics.filter(function (m) { return m.status === 'no_source'; });
  const todos = arr(ov.todos.list);
  return {
    type: 'business', title: '店铺经营分析报告', subtitle: '（' + (ov.date || '') + '）',
    kpis: metrics.slice(0, 6).map(function (m) {
      return { label: m.label, value: m.status === 'no_source' ? null : m.display, unit: m.unit || '',
        status: m.status === 'no_source' ? 'unavailable' : 'real', note: m.status === 'no_source' ? '无数据源' : (m.source || '') };
    }),
    series: arr(ov.trends && ov.trends.series).slice(0, 3).map(function (sr) {
      return { key: sr.key, label: sr.label, unit: sr.unit, points: sr.points, source: sr.source };
    }),
    issues: arr(ov.brief && ov.brief.items).slice(0, 6).map(function (b) {
      return { severity: b.priority || 'P2', title: b.title, detail: b.what };
    }),
    suggestions: todos.filter(function (t) { return t.status !== '已完成'; }).slice(0, 6).map(function (t) {
      return { type: t.priority, text: t.title + '：' + (t.detail || '') };
    }),
    tables: [{ title: '待处理事项', columns: [
      { key: 'priority', label: '优先级' }, { key: 'module', label: '模块' }, { key: 'title', label: '事项' }, { key: 'status', label: '状态' }
    ], rows: todos.slice(0, 12) }],
    datanote: '销售额、订单、CVR、广告花费、利润等指标因缺少报表数据源而标注「未接入」，不使用估算值。已接入指标（' + real.length + ' 项）为真实落库数据。',
    sources: ['真实落库业务数据（巡检 / 诊断 / 竞品 / 词库）']
  };
}

/* 关键词调研 */
function buildKeyword(ctx) {
  const s = store.load();
  const cov = arr(s.listingKeywordCoverage).map(function (x) { return x.data || {}; }).filter(function (c) { return c.keyword; });
  const withRank = cov.filter(function (c) { return num(c.rank) !== null; });
  const noRank = cov.length - withRank.length;
  const totalTraffic = cov.reduce(function (n, c) { return n + (num(c.traffic) || 0); }, 0);
  return {
    type: 'keyword', title: '关键词分析报告', subtitle: '',
    kpis: [
      { label: '关键词总数', value: cov.length, unit: '词', status: cov.length ? 'real' : 'unavailable', note: 'get_asin_keywords 真实返回' },
      { label: '有自然排名', value: withRank.length, unit: '词', status: 'real', note: '' },
      { label: '无排名', value: noRank, unit: '词', status: 'real', note: '潜在拓展词' },
      { label: '合计流量', value: totalTraffic, unit: '次', status: 'real', note: '关键词流量合计' }
    ],
    series: [], issues: [],
    suggestions: [
      { type: '布局', text: '优先把有排名、流量高的词放进标题；无排名但相关的长尾词放五点与 Search Terms。' },
      { type: '拓展', text: '在「关键词监控助手 → 新品关键词调研」中做反查拓词，补充竞品高流量词。' }
    ],
    tables: [{ title: '关键词明细', columns: [
      { key: 'keyword', label: '关键词' }, { key: 'keywordZh', label: '中文' },
      { key: 'traffic', label: '流量' }, { key: 'rank', label: '排名' }, { key: 'advertisingTraffic', label: '广告流量' }
    ], rows: cov.slice(0, 30) }],
    datanote: '关键词数据来自诊断任务真实返回；无排名表示当前未查到自然排名，不等于零曝光。',
    sources: ['西柚 MCP get_asin_keywords']
  };
}

function build(type, ctx) {
  switch (type) {
    case 'ads': return buildAds(ctx);
    case 'listing': return buildListing(ctx);
    case 'competitor': return buildCompetitor(ctx);
    case 'keyword': return buildKeyword(ctx);
    default: return buildBusiness(ctx);
  }
}

/* 推断报告类型：意图 + 问题文本 */
function detect(question, intentKey) {
  const q = String(question || '');
  if (/广告|ACOS|acos|ROAS|投放|竞价|否词|搜索词/.test(q)) return 'ads';
  if (/竞品|对比|对手/.test(q)) return 'competitor';
  if (/关键词|词库|拓词|排名/.test(q)) return 'keyword';
  if (/listing|Listing|五点|标题|优化|诊断/.test(q)) return 'listing';
  if (/库存|备货|补货/.test(q)) return 'inventory';
  if (/利润|成本|定价|毛利/.test(q)) return 'profit';
  const mapped = REPORT_BY_INTENT[intentKey];
  return mapped || 'business';
}

module.exports = { build, detect, REPORT_BY_INTENT };
