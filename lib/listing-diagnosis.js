/* AI Listing 诊断：确定性计算 + 规则引擎，LLM 只做解释与建议，不编造事实 */
'use strict';
const U = require('./util');

const STATUS = { FETCHED: '已获取', MISSING: '未获取', ESTIMATED: '估算', DEMO: '演示数据', MANUAL: '已获取（人工导入）' };
const SYNONYM_GROUPS = [
  ['rustproof', 'rust proof', 'rust resistant', 'rust-resistant', 'anti rust', 'anti-rust'],
  ['no drilling', 'nodrilling', 'no-drilling', 'drill free', 'drill-free', 'adhesive'],
  ['shower caddy', 'shower shelf', 'shower rack', 'bathroom shelf', 'corner shelf'],
  ['stainless steel', '304 stainless', 'sus304', '304 stainless steel'],
  ['power bank', 'portable charger', 'mobile battery', 'モバイルバッテリー', 'ポータブル電源'],
  ['retractable cable', 'built in cable', 'built-in cable', '巻取り式ケーブル']
];

function norm(v) {
  return String(v === null || v === undefined ? '' : v).toLowerCase()
    .replace(/[’']/g, '').replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff]+/g, ' ')
    .replace(/\b(shelves|racks|boxes|caddies|batteries|charges|ports|lines|cables)\b/g, function (w) {
      return ({ shelves: 'shelf', racks: 'rack', boxes: 'box', caddies: 'caddy', batteries: 'battery',
        charges: 'charge', ports: 'port', lines: 'line', cables: 'cable' })[w];
    })
    .replace(/\s+/g, ' ').trim();
}
function tokens(v) { return norm(v).split(' ').filter(Boolean); }
function phraseIn(text, phrase) {
  const t = norm(text), p = norm(phrase);
  if (!p) return false;
  if (t.indexOf(p) >= 0) return true;
  const pt = p.split(' ').filter(Boolean);
  const tt = tokens(text);
  // 每个词元都要被覆盖：原词、单复数归一，或同义/近义组命中
  let hit = 0;
  pt.forEach(function (token) {
    if (tt.indexOf(token) >= 0) { hit++; return; }
    for (const group of SYNONYM_GROUPS) {
      const inGroup = group.some(function (g) { return norm(g).indexOf(token) >= 0 || token.indexOf(norm(g)) >= 0; });
      const textHas = group.some(function (g) { return t.indexOf(norm(g)) >= 0; });
      if (inGroup && textHas) { hit++; return; }
    }
  });
  return hit === pt.length;
}
function sourceText(snapshot) {
  return [snapshot.title, (snapshot.bullets || []).join(' '), snapshot.description, snapshot.highlight].filter(Boolean).join(' ');
}
function utf8Bytes(v) { return Buffer.byteLength(String(v === null || v === undefined ? '' : v), 'utf8'); }

function analyzeContent(snapshot) {
  const s = snapshot || {};
  const bullets = (s.bullets || []).filter(function (b) { return b && String(b).trim(); });
  const text = sourceText(s);
  const all = tokens(text);
  const counts = {};
  all.forEach(function (t) { if (t.length > 2) counts[t] = (counts[t] || 0) + 1; });
  const duplicates = Object.keys(counts).filter(function (k) { return counts[k] >= 4; }).slice(0, 12);
  const missing = [];
  if (!s.title) missing.push('标题');
  if (!bullets.length) missing.push('五点描述');
  if (!s.description) missing.push('商品描述');
  if (!s.images || !s.images.length) missing.push('商品图片');
  if (!s.category) missing.push('类目');
  if (s.searchTerms === undefined || s.searchTerms === null) missing.push('后台 Search Terms（公开页面通常无法获取，需授权或人工导入）');
  if (!s.aplus || s.aplus.available === undefined) missing.push('A+ 内容状态');
  return {
    titleChars: String(s.title || '').length,
    bulletCount: bullets.length,
    bulletChars: bullets.map(function (b) { return String(b).length; }),
    imageCount: (s.images || []).length,
    aplusModules: (s.aplus && s.aplus.modules) || 0,
    duplicates: duplicates,
    missing: missing,
    checkedAt: U.now()
  };
}

function pctChange(cur, prev) {
  if (cur === null || cur === undefined || prev === null || prev === undefined || !prev) return null;
  return U.round((cur - prev) / Math.abs(prev), 4);
}
function metricRow(label, cur, prev, status, source, estimated) {
  return { label, current: cur, previous: prev, change: cur !== null && prev !== null ? U.round(cur - prev, 4) : null,
    changePct: pctChange(cur, prev), status: status || STATUS.MISSING, source: source || null, estimated: !!estimated };
}
function analyzeFunnel(funnel) {
  const f = funnel || {};
  const cur = f.current || {}, prev = f.previous || {};
  const current = {
    sessions: metricRow('Sessions', cur.sessions !== undefined ? cur.sessions : null, prev.sessions !== undefined ? prev.sessions : null,
      (cur.sessionsStatus || STATUS.MISSING), cur.sessionsSource),
    pageViews: metricRow('Page Views', cur.pageViews !== undefined ? cur.pageViews : null, prev.pageViews !== undefined ? prev.pageViews : null,
      (cur.pageViewsStatus || STATUS.MISSING), cur.pageViewsSource),
    units: metricRow('Units Ordered', cur.units !== undefined ? cur.units : null, prev.units !== undefined ? prev.units : null,
      (cur.unitsStatus || STATUS.MISSING), cur.unitsSource),
    cvr: metricRow('Unit Session Percentage', cur.cvr !== undefined ? cur.cvr : null, prev.cvr !== undefined ? prev.cvr : null,
      (cur.cvrStatus || STATUS.MISSING), cur.cvrSource, cur.cvrEstimated),
    buyBox: metricRow('Buy Box Percentage', cur.buyBox !== undefined ? cur.buyBox : null, prev.buyBox !== undefined ? prev.buyBox : null,
      (cur.buyBoxStatus || STATUS.MISSING), cur.buyBoxSource),
    stars: metricRow('商品评分', cur.stars !== undefined ? cur.stars : null, prev.stars !== undefined ? prev.stars : null,
      (cur.starsStatus || STATUS.MISSING), cur.starsSource),
    ratings: metricRow('评论数量', cur.ratings !== undefined ? cur.ratings : null, prev.ratings !== undefined ? prev.ratings : null,
      (cur.ratingsStatus || STATUS.MISSING), cur.ratingsSource)
  };
  const sChange = current.sessions.changePct, cChange = current.cvr.changePct;
  let pattern = '数据不足', detail = '缺少 Sessions 或转化率的前后两期真实数据，不做漏斗定性。';
  if (sChange !== null && cChange !== null) {
    const T = 0.03;
    if (sChange <= -T && Math.abs(cChange) <= T) {
      pattern = 'A · 流量下降、转化稳定'; detail = '优先排查流量获取、关键词排名与广告曝光，不优先改文案。';
    } else if (Math.abs(sChange) <= T && cChange <= -T) {
      pattern = 'B · 流量稳定、转化下降'; detail = '优先排查 Listing、价格、评价、竞品与购买体验。';
    } else if (sChange <= -T && cChange <= -T) {
      pattern = 'C · 流量与转化同时下降'; detail = '综合排查流量、竞争与商品承接能力。';
    } else if (sChange >= T && cChange <= -T) {
      pattern = 'D · 流量上升、转化下降'; detail = '优先排查流量质量与搜索意图匹配。';
    } else { pattern = '基本稳定'; detail = '两期差异未超过阈值，暂不判定异常。'; }
  }
  return { rows: Object.keys(current).map(function (k) { return current[k]; }), pattern, detail, thresholds: '±3% 相对变化' };
}

function analyzeKeywords(keywords, snapshot) {
  const list = (keywords || []).map(function (k, i) {
    const keyword = k.keyword || k.searchTerm || '';
    const adOrders = U.num(k.adOrders !== undefined ? k.adOrders : k.orders);
    const clicks = U.num(k.clicks);
    const cvrRaw = U.num(k.cvr);
    const cvr = cvrRaw !== null ? cvrRaw : (adOrders !== null && clicks ? U.round(adOrders / clicks, 4) : null);
    const title = phraseIn(snapshot && snapshot.title, keyword);
    const bullets = phraseIn((snapshot && snapshot.bullets || []).join(' '), keyword);
    const st = phraseIn(snapshot && snapshot.searchTerms, keyword);
    const relevance = (adOrders !== null && adOrders >= 10) || (clicks !== null && clicks >= 50) ? '高' :
      (adOrders !== null && adOrders > 0) || clicks ? '中' : '低';
    let suggestion = '暂无覆盖缺口证据';
    if (relevance === '高' && !title && adOrders !== null) suggestion = '高价值词未覆盖标题，建议结合产品事实评估是否前置';
    else if (relevance === '高' && !bullets) suggestion = '高价值词未覆盖五点，建议在对应卖点中自然补充';
    else if (!st && relevance === '中') suggestion = '后台搜索词未覆盖，可评估补充（避免与前台重复）';
    return { id: k.id || 'kw_' + i, keyword, adOrders, clicks, cvr, title, bullets, searchTerms: st, relevance,
      suggestion, source: k.source || STATUS.MISSING, status: k.status || STATUS.MISSING };
  });
  return list.sort(function (a, b) { return (b.adOrders || 0) - (a.adOrders || 0); });
}

function buildRisks(task) {
  const s = task.snapshot || {}, sug = task.suggestions || {};
  const allText = [sug.title && sug.title.proposed, sug.highlight && sug.highlight.proposed,
    (sug.bullets || []).map(function (b) { return b.proposed; }).join(' ')].filter(Boolean).join(' ');
  const facts = sourceText(s);
  const risks = [];
  // 绝对防锈/防锈声明需要检测报告，即使 Listing 原文写了 rust resistant 也不能直接升级为 rustproof
  if (/rust\s?proof|防锈|rust resistant/i.test(allText) && !(s.evidence || []).some(function (e) { return /盐雾|salt spray|rust/i.test(e); })) {
    risks.push({ id: 'risk_claim_rust', level: '高', issue: '防锈声明缺少检测证据', detail: '建议文案含防锈表述，但产品资料未包含盐雾/防锈测试报告。', action: '取得检测报告后再使用，或改为材质描述。' });
  }
  if (/304/.test(allText) && !/304/.test(facts)) {
    risks.push({ id: 'risk_claim_304', level: '高', issue: '304 材质声明缺少依据', detail: '建议文案出现 304 不锈钢，但当前 Listing 内容未确认材质。', action: '需运营确认材质后再采用。' });
  }
  if (/hold|load|lb|kg|承重/i.test(allText) && !(s.evidence || []).some(function (e) { return /承重|load|lb|kg|测试/i.test(e); }) && !/hold|load|lb|kg|承重/i.test(facts)) {
    risks.push({ id: 'risk_claim_load', level: '中', issue: '承重声明缺少测试依据', detail: '建议文案含承重数值，未找到对应测试数据。', action: '补充测试报告或删除具体数值。' });
  }
  (task.funnel && task.funnel.rows || []).forEach(function (r) {
    if (r.estimated) risks.push({ id: 'risk_estimated_' + r.label, level: '中', issue: r.label + '为估算值', detail: '来源：' + (r.source || '第三方估算') + '，不能作为亚马逊官方基准。', action: '如需要官方口径，请导入 Business Reports。' });
    if (r.status === STATUS.MISSING) risks.push({ id: 'risk_missing_' + r.label, level: '低', issue: r.label + '未获取', detail: '缺少该数据会限制漏斗定性。', action: '导入对应报告后重新分析。' });
  });
  risks.push({ id: 'risk_human_review', level: '高', issue: '所有优化需人工审核', detail: '系统不会自动提交或修改线上 Listing。', action: '逐项审核后再执行。' });
  return risks;
}

function buildFindings(task) {
  const out = [];
  let n = 0;
  const add = function (f) { f.finding_id = 'f_' + (++n); f.review_status = f.review_status || '待审核'; out.push(f); };
  const pat = task.funnel && task.funnel.pattern;
  if (pat && pat.indexOf('数据不足') < 0) {
    const sRow = (task.funnel.rows || []).find(function (r) { return r.label === 'Sessions'; });
    const cRow = (task.funnel.rows || []).find(function (r) { return r.label === 'Unit Session Percentage'; });
    add({ issue_type: 'funnel', severity: pat.indexOf('B') === 0 || pat.indexOf('C') === 0 ? 'P1' : 'P2',
      evidence: [sRow && (sRow.label + ' ' + sRow.current + ' → ' + sRow.previous), cRow && (cRow.label + ' ' + cRow.current + ' → ' + cRow.previous)].filter(Boolean),
      source: '西柚 MCP / Business Reports 导入', confidence: '中',
      recommendation: task.funnel.detail, proposed_content: null, risk: '未排除价格、评价与竞品影响', related: ['funnel'] });
  }
  (task.keywords || []).slice(0, 6).forEach(function (k) {
    if (k.adOrders !== null && k.adOrders > 0 && (!k.title || !k.bullets)) {
      add({ issue_type: 'keyword_gap', severity: k.adOrders >= 10 ? 'P1' : 'P2',
        evidence: [k.keyword + ' 近30天广告订单 ' + k.adOrders + '，点击 ' + k.clicks, '标题覆盖：' + (k.title ? '是' : '否') + '，五点覆盖：' + (k.bullets ? '是' : '否')],
        source: k.source, confidence: k.adOrders >= 10 ? '高' : '中',
        recommendation: k.suggestion, proposed_content: null, risk: '需确认产品事实与类目规则', related: [k.id] });
    }
  });
  (task.content && task.content.missing || []).forEach(function (m) {
    add({ issue_type: 'content_missing', severity: m.indexOf('Search Terms') >= 0 ? 'P3' : 'P2',
      evidence: ['内容检查未发现：' + m], source: 'Listing 快照', confidence: '高',
      recommendation: '如该字段确实适用，补充真实内容；公开数据不可得时标注未获取。', proposed_content: null, risk: '不得推断缺失字段', related: ['content'] });
  });
  (task.risks || []).filter(function (r) { return r.level === '高' || r.level === '中'; }).forEach(function (r) {
    add({ issue_type: 'risk', severity: r.level === '高' ? 'P1' : 'P2', evidence: [r.detail], source: '规则引擎', confidence: '高',
      recommendation: r.action, proposed_content: null, risk: r.issue, related: [r.id] });
  });
  return out;
}

// 把 MCP 补齐的真实证据转成发现（结论层），每条都带来源与置信度，不推断因果
function buildMcpEvidenceFindings(task) {
  const ev = task.mcpEvidence || {}, out = [];
  let n = 0;
  const add = function (f) { f.finding_id = 'm_' + (++n); f.review_status = f.review_status || '待审核'; out.push(f); };
  const pct = function (v) { return v === null || v === undefined ? '未获取' : (v * 100).toFixed(1) + '%'; };
  const base = { proposed_content: null, related: ['mcp-evidence'] };
  // 价格与促销变化
  if (ev.infoTrends) {
    const it = ev.infoTrends;
    add(Object.assign({}, base, { issue_type: 'price_promotion', severity: 'P2',
      evidence: ['展示价 ' + it.priceStart + ' → ' + it.priceEnd + ' ' + ev.basic.currency + '（' + pct(it.priceChangePct) + '）',
        '评分数 ' + it.ratingsStart + ' → ' + it.ratingsEnd + '（+' + it.ratingsDelta + '）',
        '优惠券天数 ' + it.couponDays + '/' + it.points + '，Deal 天数 ' + it.dealDays + '，促销天数 ' + it.promoDays],
      source: '西柚 MCP get_asin_info_trends', confidence: '高',
      recommendation: '价格与促销为真实观测值；站内 Sessions/CVR 缺失，暂不将转化变化归因于文案，需导入 Business Reports 后再判定。',
      risk: '价格与促销同时变化，无法单独归因' }));
  }
  // 内容变更
  if (ev.contentChanges) {
    const cc = ev.contentChanges;
    add(Object.assign({}, base, { issue_type: 'content_change', severity: 'P3',
      evidence: ['观测窗口内标题变更 ' + cc.titleChanges + ' 次，主图变更 ' + cc.imageChanges + ' 次',
        '共扫描 ' + cc.rows.length + ' 个变更点'],
      source: '西柚 MCP get_asin_info_change_trends', confidence: '高',
      recommendation: cc.changeCount ? '存在内容变更，结合前后流量趋势复盘效果；当前站内漏斗数据不足，不做定性。' : '观测窗口内无标题/主图变更，无法据此解释流量或转化变化。',
      risk: '接口仅提供标题与主图变更，不含五点与 A+' }));
  }
  // 流量结构（自然/广告）
  if (ev.trafficTrends) {
    const tt = ev.trafficTrends;
    add(Object.assign({}, base, { issue_type: 'traffic_mix', severity: 'P2',
      evidence: ['自然流量合计 ' + tt.organicTotal + '，广告流量合计 ' + tt.advertisingTotal + '（广告占比 ' + pct(tt.adRatio) + '）',
        '自然流量日均前期 ' + tt.organicAvgEarly + ' → 后期 ' + tt.organicAvgLate,
        '广告流量日均前期 ' + tt.advertisingAvgEarly + ' → 后期 ' + tt.advertisingAvgLate,
        '位置流量：or=' + tt.positionTotals.or + ' sp=' + tt.positionTotals.sp + ' sb=' + tt.positionTotals.sb],
      source: '西柚 MCP get_asin_traffic_trends', confidence: '高',
      recommendation: '广告与自然流量均有真实趋势，可据此判断流量结构；口径为西柚估算流量，非 Amazon Sessions，不做漏斗定性。',
      risk: '西柚流量为估算值，非官方 Sessions' }));
  }
  // 订单趋势
  if (ev.orderTrends) {
    const ot = ev.orderTrends;
    add(Object.assign({}, base, { issue_type: 'order_trend', severity: 'P2',
      evidence: [ot.firstMonth + ' 订单 ' + ot.firstOrders + ' → ' + ot.lastMonth + ' 订单 ' + ot.lastOrders + '（' + pct(ot.changePct) + '）'],
      source: '西柚 MCP get_asin_order_trends', confidence: '高',
      recommendation: '订单为西柚估算值，可作趋势参考；站内 Units Ordered 官方口径缺失时不混用。',
      risk: '估算订单，非 Seller Central 官方数据' }));
  }
  // BSR 与类目
  if (ev.bsr) {
    const b = ev.bsr;
    add(Object.assign({}, base, { issue_type: 'category_bsr', severity: 'P3',
      evidence: ['主类目 ' + b.categoryName + (b.categoryTranslated ? '（' + b.categoryTranslated + '）' : '') + '，层级 ' + b.level,
        'BSR ' + b.ranks.map(function (r) { return r.name + ' #' + r.rank; }).join('；')],
      source: '西柚 MCP get_asin_bsr', confidence: '高',
      recommendation: '类目树与 BSR 为真实数据，可用于定位竞品与关键词研究范围。', risk: 'BSR 仅反映排名，不等于销量' }));
  }
  // 变体结构
  if (ev.variations) {
    const v = ev.variations;
    add(Object.assign({}, base, { issue_type: 'variation', severity: 'P3',
      evidence: ['父 ASIN ' + (v.parentAsin || '未返回') + '，子体数 ' + v.childAsins.length,
        '变体维度：' + v.dimensions.map(function (d) { return d.dimension + '(' + (d.options || []).join('/') + ')'; }).join('；') || '未返回',
        v.isChild ? '当前 ASIN 为变体子体，父体并非当前 ASIN' : '当前 ASIN 为父体或独立商品'],
      source: '西柚 MCP get_asin_variations', confidence: '高',
      recommendation: '变体结构为真实数据；评论与评分可能被变体合并，单 ASIN 诊断需注意口径。', risk: '评论聚合口径受变体影响' }));
  }
  // 关键词覆盖规模趋势
  if (ev.keywordCount) {
    const kc = ev.keywordCount;
    add(Object.assign({}, base, { issue_type: 'keyword_scale', severity: 'P2',
      evidence: ['反查自然关键词数 ' + kc.organicStart + ' → ' + kc.organicEnd + '（' + (kc.organicDelta >= 0 ? '+' : '') + kc.organicDelta + '）',
        '头部词数量 ' + kc.headStart + ' → ' + kc.headEnd + '（' + (kc.headDelta >= 0 ? '+' : '') + kc.headDelta + '）',
        '观测点数 ' + kc.points],
      source: '西柚 MCP get_asin_keyword_count_trends', confidence: '高',
      recommendation: '关键词规模变化为真实数据；结合关键词明细判断是否需要补词或调整文案覆盖。', risk: '反查关键词不等于后台 Search Terms' }));
  }
  // 顶层关键词
  if (ev.keywordSummary && ev.keywordSummary.top && ev.keywordSummary.top.length) {
    add(Object.assign({}, base, { issue_type: 'top_keywords', severity: 'P2',
      evidence: ev.keywordSummary.top.map(function (k) {
        return k.keyword + '：流量 ' + k.traffic + '，自然位 ' + (k.organicPosition || '未获取') + '，排名 #' + (k.rank || '未获取');
      }),
      source: '西柚 MCP get_asin_keywords', confidence: '高',
      recommendation: '这些为真实反查关键词及流量；广告订单/点击需广告后台数据，缺失时不推断。', risk: '无广告订单字段，不做广告归因' }));
  }
  return out;
}

function buildSuggestions(task) {
  const s = task.snapshot || {}, kw = task.keywords || [];
  const gaps = kw.filter(function (k) { return k.adOrders !== null && k.adOrders > 0 && !k.title; });
  const top = gaps[0];
  const factText = sourceText(s);
  const titleOriginal = s.title || '';
  let titleProposed = titleOriginal;
  let titleReason = '未发现必须修改的标题问题，默认保留原文。';
  if (top && phraseIn(factText, top.keyword)) {
    titleProposed = top.keyword + ' ' + titleOriginal;
    titleReason = '关键词「' + top.keyword + '」有真实广告订单且产品事实支持，建议前置；保留品牌与商品类型。';
  } else if (top) {
    titleReason = '关键词「' + top.keyword + '」有真实订单，但当前资料未证明产品具备对应属性，不建议直接写入标题。';
  }
  const highlightOriginal = s.highlight || '';
  let highlightProposed = highlightOriginal, highlightStatus = highlightOriginal ? '保留原文' : STATUS.MISSING;
  if (!highlightOriginal && s.material && s.weightCapacity) {
    highlightProposed = s.material + ', ' + s.weightCapacity;
    highlightStatus = '依据已确认事实生成';
  }
  const bullets = (s.bullets || []).map(function (b, i) {
    const gap = kw.find(function (k) { return k.adOrders !== null && k.adOrders >= 5 && !phraseIn(b, k.keyword) && phraseIn(factText, k.keyword); });
    return { index: i + 1, original: b, proposed: gap ? (gap.keyword.toUpperCase() + ': ' + b) : b,
      reason: gap ? '补充高价值词 ' + gap.keyword + '，且产品事实支持。' : '保留原文，未发现可证实的新增事实。',
      evidence: gap ? [gap.keyword + ' 广告订单 ' + gap.adOrders] : [], factSource: '当前 Listing 内容',
      keywordChanges: gap ? [gap.keyword] : [], riskCheck: '未引入未经证实的性能声明', status: gap ? '待审核' : '无需修改' };
  });
  const stOriginal = s.searchTerms || '';
  const titleTokens = tokens(titleOriginal);
  const extra = kw.filter(function (k) { return k.relevance === '高' && !k.title && !titleTokens.some(function (t) { return t === norm(k.keyword); }); })
    .map(function (k) { return k.keyword; }).slice(0, 8);
  const stProposed = [stOriginal].concat(extra).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  return {
    title: { field: '标题', original: titleOriginal, proposed: titleProposed, originalChars: titleOriginal.length,
      proposedChars: titleProposed.length, reason: titleReason, evidence: top ? [top.keyword + ' 广告订单 ' + top.adOrders] : [],
      status: titleProposed === titleOriginal ? '无需修改' : '待审核' },
    highlight: { field: 'Highlight', original: highlightOriginal, proposed: highlightProposed, bytes: utf8Bytes(highlightProposed),
      reason: highlightStatus, status: highlightStatus },
    bullets: bullets,
    searchTerms: { field: '后台 Search Terms', original: stOriginal, proposed: stProposed,
      originalBytes: utf8Bytes(stOriginal), proposedBytes: utf8Bytes(stProposed),
      duplicates: Array.from(new Set(extra)), note: '公开页面无法获取后台 Search Terms；未获取时仅展示建议版本，不可推断搜索量。',
      status: stOriginal ? '待审核' : STATUS.MISSING }
  };
}

function buildImages(task) {
  const s = task.snapshot || {};
  return (s.images || []).map(function (img, i) {
    return { id: 'img_' + (i + 1), position: i === 0 ? '主图' : '副图 ' + i, current: img,
      issue: i === 0 ? '检查是否为纯白背景与主体完整' : '检查是否展示功能、尺寸、安装与材质',
      suggestion: i === 0 ? '保持主图基础规范，不叠加未经证实的卖点文案。' : '补充真实使用场景或安装步骤图，需与产品事实一致。',
      evidence: 'Listing 图片数量 ' + (s.images || []).length, priority: i === 0 ? 'P1' : 'P2', status: '待人工确认' };
  });
}
function buildCatalog(task) {
  const s = task.snapshot || {};
  return [
    { item: '父子体关联', status: s.parentAsin || (s.childAsins || []).length ? '已检查（快照字段）' : '未检查', detail: s.parentAsin || '公开数据无法确认' },
    { item: '子体颜色/尺寸属性', status: s.color || s.size ? '已检查（快照字段）' : '未检查', detail: [s.color, s.size].filter(Boolean).join(' / ') || '公开数据无法确认' },
    { item: '关键属性缺失', status: (task.content && task.content.missing || []).length ? '已检查' : '已检查', detail: (task.content && task.content.missing || []).join('；') || '无' },
    { item: 'Listing 压制状态', status: '未检查', detail: '需卖家后台或授权接口，公开数据不可得' },
    { item: '商品可售状态', status: s.availability ? '已检查' : '未检查', detail: s.availability || '公开数据无法确认' }
  ];
}
function buildExperiments(task) {
  const p1 = (task.findings || []).filter(function (f) { return f.severity === 'P1'; });
  const plan = [
    { week: '第1周', items: p1.slice(0, 3).map(function (f) { return f.issue_type + '：' + f.recommendation; }),
      targetMetric: '转化率 / 点击率', observe: '7 天', status: '待执行', owner: '', before: '', after: '', result: '' },
    { week: '第2周', items: ['标题与五点逐项审核后小批量修改'], targetMetric: 'Unit Session Percentage', observe: '7 天', status: '待执行', owner: '', before: '', after: '', result: '' },
    { week: '第3周', items: ['图片与材质说明优化（需事实依据）'], targetMetric: '转化率', observe: '7 天', status: '待执行', owner: '', before: '', after: '', result: '' },
    { week: '第4周', items: ['综合观察转化率、评价与退货'], targetMetric: '转化率 / 退货率', observe: '14 天', status: '待执行', owner: '', before: '', after: '', result: '' }
  ];
  return plan;
}

const AI_FIELDS = ['finding_id', 'issue_type', 'severity', 'evidence', 'source', 'confidence', 'recommendation', 'proposed_content', 'risk', 'review_status'];
function validateAiPayload(json) {
  try {
    const parsed = typeof json === 'string' ? JSON.parse(json) : json;
    const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.findings) ? parsed.findings : null);
    if (!arr || !arr.length) return { ok: false, error: 'AI 输出不是 findings 数组' };
    for (const item of arr) {
      for (const key of AI_FIELDS) if (!(key in item)) return { ok: false, error: 'AI 输出缺少字段 ' + key };
      if (!Array.isArray(item.evidence)) return { ok: false, error: 'evidence 必须为数组' };
      if (['P1', 'P2', 'P3'].indexOf(item.severity) < 0) return { ok: false, error: 'severity 枚举不合法' };
    }
    return { ok: true, findings: arr };
  } catch (e) { return { ok: false, error: 'AI 输出不是合法 JSON：' + e.message }; }
}

function parseCsv(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  const s = String(text || '').replace(/^\ufeff/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell.trim()); cell = ''; }
    else if (c === '\n') { row.push(cell.trim()); if (row.some(Boolean)) rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  row.push(cell.trim()); if (row.some(Boolean)) rows.push(row);
  return rows;
}
function findHeader(rows, keys) {
  for (let i = 0; i < rows.length; i++) {
    const line = rows[i].map(function (x) { return norm(x); }).join(' ');
    if (keys.every(function (k) { return line.indexOf(norm(k)) >= 0; })) return i;
  }
  return -1;
}
function parseDateCell(cell) {
  const s = String(cell === null || cell === undefined ? '' : cell).trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return m[1] + '-' + String(m[2]).padStart(2, '0') + '-' + String(m[3]).padStart(2, '0');
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) return m[3] + '-' + String(m[1]).padStart(2, '0') + '-' + String(m[2]).padStart(2, '0');
  m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return m[1] + '-' + m[2] + '-' + m[3];
  return null;
}
function dayNumber(iso) {
  const p = String(iso).split('-').map(Number);
  return Math.floor(Date.UTC(p[0], p[1] - 1, p[2]) / 86400000);
}
function percentValue(cell) {
  const s = String(cell === null || cell === undefined ? '' : cell).trim();
  if (!s || !/%|\d/.test(s)) return null;
  const v = Number(s.replace(/[,%\s]/g, ''));
  if (!isFinite(v)) return null;
  return s.indexOf('%') >= 0 ? U.round(v / 100, 4) : (v <= 1 ? U.round(v, 4) : U.round(v / 100, 4));
}
function aggregateFunnelRows(rows, cols) {
  let sessions = 0, views = 0, units = 0, n = 0;
  const cvrValues = [], bbValues = [];
  rows.forEach(function (r) {
    if (!r.length || r[cols.si] === undefined || !/^\d/.test(String(r[cols.si]).replace(/,/g, ''))) return;
    sessions += Number(String(r[cols.si]).replace(/,/g, '')) || 0;
    if (cols.vi >= 0) views += Number(String(r[cols.vi] || 0).replace(/,/g, '')) || 0;
    if (cols.ui >= 0) units += Number(String(r[cols.ui] || 0).replace(/,/g, '')) || 0;
    if (cols.ci >= 0) { const v = percentValue(r[cols.ci]); if (v !== null) cvrValues.push(v); }
    if (cols.bi >= 0) { const v = percentValue(r[cols.bi]); if (v !== null) bbValues.push(v); }
    n++;
  });
  if (!n) return null;
  const uniform = function (arr) { return arr.length && arr.every(function (x) { return Math.abs(x - arr[0]) < 0.0001; }); };
  const reportedCvr = uniform(cvrValues) ? cvrValues[0] : null;
  const reportedBb = uniform(bbValues) ? bbValues[0] : null;
  const cvr = reportedCvr !== null ? reportedCvr : (sessions ? U.round(units / sessions, 4) : null);
  const bb = reportedBb;
  return { sessions, pageViews: views || null, units, cvr, buyBox: bb,
    cvrEstimated: reportedCvr === null, buyBoxEstimated: reportedBb === null, rowCount: n,
    sessionsStatus: STATUS.MANUAL, pageViewsStatus: views ? STATUS.MANUAL : STATUS.MISSING,
    unitsStatus: STATUS.MANUAL, cvrStatus: cvr !== null ? STATUS.MANUAL : STATUS.MISSING,
    buyBoxStatus: bb !== null ? STATUS.MANUAL : STATUS.MISSING,
    sessionsSource: '人工导入 Business Reports',
    cvrSource: reportedCvr !== null ? '人工导入 Business Reports（Unit Session Percentage 原值）'
      : (cvr !== null ? '由 Units Ordered ÷ Sessions 计算（估算）' : '未获取') };
}
function periodSplit(dated) {
  const byDate = {};
  dated.forEach(function (x) { (byDate[x.date] = byDate[x.date] || []).push(x.r); });
  const dates = Object.keys(byDate).sort();
  if (dates.length < 2) return { currentRows: dated.map(function (x) { return x.r; }), previousRows: [], reason: '只有一个日期，无法拆分两期' };
  const nums = dates.map(dayNumber);
  let gapAt = -1, gap = 0;
  for (let i = 1; i < nums.length; i++) {
    const d = nums[i] - nums[i - 1];
    if (d > gap) { gap = d; gapAt = i; }
  }
  if (gap > 1) {
    return { currentRows: dates.slice(gapAt).reduce(function (a, d) { return a.concat(byDate[d]); }, []),
      previousRows: dates.slice(0, gapAt).reduce(function (a, d) { return a.concat(byDate[d]); }, []),
      reason: '按日期间隔拆分（' + dates[gapAt - 1] + ' → ' + dates[gapAt] + '）' };
  }
  const mid = Math.ceil(dates.length / 2);
  return { currentRows: dates.slice(mid).reduce(function (a, d) { return a.concat(byDate[d]); }, []),
    previousRows: dates.slice(0, mid).reduce(function (a, d) { return a.concat(byDate[d]); }, []),
    reason: '日期连续，按时间顺序对半拆分（' + dates[mid - 1] + ' → ' + dates[mid] + '）' };
}
function parseFunnelFromRows(rows, previousRows) {
  const parseOne = function (rs) {
    const h = findHeader(rs, ['sessions', 'units ordered']);
    if (h < 0) return { error: '未识别 Business Reports 表头（需包含 Sessions 与 Units Ordered）' };
    const head = rs[h].map(norm);
    const col = function (names) { return head.findIndex(function (x) { return names.some(function (n) { return x.indexOf(norm(n)) >= 0; }); }); };
    const cols = { si: col(['Sessions']), vi: col(['Page Views']), ui: col(['Units Ordered']),
      ci: col(['Unit Session Percentage']), bi: col(['Buy Box Percentage']), di: col(['Date', '日期']) };
    const data = rs.slice(h + 1);
    const dated = [];
    if (cols.di >= 0) data.forEach(function (r) {
      const d = parseDateCell(r[cols.di]);
      if (d && r[cols.si] !== undefined && /^\d/.test(String(r[cols.si]).replace(/,/g, ''))) dated.push({ date: d, r: r });
    });
    return { cols: cols, data: data, dated: dated, agg: aggregateFunnelRows(data, cols) };
  };
  const cur = parseOne(rows);
  if (cur.error) return { ok: false, error: cur.error };
  if (!cur.agg) return { ok: false, error: 'CSV/XLSX 中没有可解析的数据行' };
  let currentAgg = cur.agg, previousAgg = null, splitReason = null;
  if (previousRows && previousRows.length) {
    const prev = parseOne(previousRows);
    if (prev.error) return { ok: false, error: '前期数据：' + prev.error };
    if (!prev.agg) return { ok: false, error: '前期数据中没有可解析的数据行' };
    previousAgg = prev.agg;
    splitReason = '当期 + 独立前期数据';
  } else if (cur.dated.length >= 2) {
    const sp = periodSplit(cur.dated);
    currentAgg = aggregateFunnelRows(sp.currentRows, cur.cols);
    previousAgg = aggregateFunnelRows(sp.previousRows, cur.cols);
    splitReason = sp.reason;
    if (!currentAgg) return { ok: false, error: '当期区间没有可解析的数据行' };
  } else {
    splitReason = '未识别到两期数据（需 Date 列或单独上传前期数据）';
  }
  return { ok: true, current: currentAgg, previous: previousAgg, splitReason: splitReason,
    hasTwoPeriods: !!(previousAgg && previousAgg.sessions && currentAgg.sessions),
    fieldCount: cur.cols ? Object.values(cur.cols).filter(function (x) { return x >= 0; }).length : 0,
    dateRange: cur.dated.length ? { start: cur.dated.map(function (x) { return x.date; }).sort()[0],
      end: cur.dated.map(function (x) { return x.date; }).sort().slice(-1)[0] } : null };
}
function parseFunnelCsv(text, previousText) {
  const rows = parseCsv(text);
  const prevRows = previousText && String(previousText).trim() ? parseCsv(previousText) : null;
  return parseFunnelFromRows(rows, prevRows);
}
function parseSearchTermCsv(text) {
  const rows = parseCsv(text);
  const h = findHeader(rows, ['search term', 'orders']);
  if (h < 0) return { ok: false, error: '未识别 SP Search Term Report 表头（需包含 Search Term 与 Orders）' };
  const head = rows[h].map(norm);
  const col = function (names) { return head.findIndex(function (x) { return names.some(function (n) { return x.indexOf(norm(n)) >= 0; }); }); };
  const ti = col(['search term', 'customer search term']), oi = col(['orders']), ki = col(['clicks']);
  const list = [];
  for (let i = h + 1; i < rows.length; i++) {
    const r = rows[i]; const k = r[ti]; if (!k) continue;
    list.push({ keyword: k, adOrders: U.num(r[oi]), clicks: U.num(r[ki]), cvr: null,
      source: '人工导入 SP Search Term Report', status: STATUS.MANUAL });
  }
  return list.length ? { ok: true, list } : { ok: false, error: 'CSV 中没有可解析的搜索词' };
}

function buildReport(task) {
  const t = task;
  const lines = ['# AI Listing 诊断报告', '', '- ASIN：' + t.asin + '（' + t.site + '）',
    '- 模式：' + (t.mode === 'demo' ? '演示数据（非真实经营数据）' : '真实数据'),
    '- 生成时间：' + t.updatedAt, '- 分析窗口：' + (t.dateRange.start || '—') + ' ~ ' + (t.dateRange.end || '—'),
    '- 对比窗口：' + (t.dateRange.compareStart || '—') + ' ~ ' + (t.dateRange.compareEnd || '—'), '',
    '## 一、AI 诊断总览', '', '漏斗判定：' + (t.funnel && t.funnel.pattern) + '。' + (t.funnel && t.funnel.detail), '',
    '## 二、关键指标对比', '', '| 指标 | 当前 | 前期 | 状态 | 来源 |', '|---|---|---|---|---|'];
  (t.funnel && t.funnel.rows || []).forEach(function (r) {
    lines.push('| ' + r.label + ' | ' + r.current + ' | ' + r.previous + ' | ' + r.status + (r.estimated ? '（估算）' : '') + ' | ' + (r.source || '—') + ' |');
  });
  lines.push('', '## 三、发现与建议', '');
  (t.findings || []).forEach(function (f) {
    lines.push('- [' + f.severity + '] ' + f.issue_type + '：' + f.recommendation);
    lines.push('  - 证据：' + f.evidence.join('；'));
    lines.push('  - 来源：' + f.source + '；置信度：' + f.confidence + '；状态：' + f.review_status);
  });
  lines.push('', '## 四、关键词覆盖', '', '| 关键词 | 广告订单 | 点击 | 标题 | 五点 | 后台词 | 建议 |', '|---|---|---|---|---|---|---|');
  (t.keywords || []).slice(0, 20).forEach(function (k) {
    lines.push('| ' + k.keyword + ' | ' + k.adOrders + ' | ' + k.clicks + ' | ' + (k.title ? '是' : '否') + ' | ' + (k.bullets ? '是' : '否') + ' | ' + (k.searchTerms ? '是' : '否') + ' | ' + k.suggestion + ' |');
  });
  lines.push('', '## 五、优化版本（需人工审核）', '');
  lines.push('- 标题：' + (t.suggestions && t.suggestions.title.proposed || '—'));
  lines.push('- Highlight：' + (t.suggestions && t.suggestions.highlight.proposed || '—'));
  (t.suggestions && t.suggestions.bullets || []).forEach(function (b) { lines.push('- 五点' + b.index + '：' + b.proposed); });
  lines.push('', '## 六、风险与限制', '');
  (t.risks || []).forEach(function (r) { lines.push('- [' + r.level + '] ' + r.issue + '：' + r.detail + ' → ' + r.action); });
  lines.push('', '## 七、实验计划', '');
  (t.experiments || []).forEach(function (e) { lines.push('- ' + e.week + '：' + e.items.join('；') + '（观察 ' + e.observe + '，状态 ' + e.status + '）'); });
  lines.push('', '> 所有优化结果必须人工审核；系统不会自动修改线上 Listing。');
  return lines.join('\n');
}

/* ---------- Skill 九章规则引擎（3b 阈值、意图聚类、买家疑虑、数字化回滚） ---------- */
// 3b 阈值表：优先使用账号历史数据；无历史数据时明确标为经验值，需自有账户校准
const THRESHOLD_3B = [
  { metric: 'CTR', watch: '较自身历史 -10% ~ -20%', problem: '较自身历史下降 >20%',
    implication: '流量相关性或主图/标题吸引力下降', nextCheck: '查关键词意图、主图、价格与 Coupon', basis: '经验值，需以自有账户历史校准' },
  { metric: 'Unit Session Percentage', watch: '较自身历史 -10% ~ -15%', problem: '较自身历史下降 >15%',
    implication: '商品详情承接或购买顾虑未解决', nextCheck: '查五点、图片、A+、评论、价格与竞品', basis: '经验值，需以自有账户历史校准' },
  { metric: 'Sessions', watch: '较自身历史 -10% ~ -20%', problem: '较自身历史下降 >20%',
    implication: '流量获取或关键词排名下降', nextCheck: '查自然排名、广告曝光与关键词覆盖', basis: '经验值，需以自有账户历史校准' },
  { metric: 'Buy Box Percentage', watch: '95% ~ 98%', problem: '<95%',
    implication: '购买框丢失，转化受抑制', nextCheck: '查价格、库存、卖家与配送承诺', basis: '经验值，需以自有账户历史校准' }
];
function buildThresholdTable(funnel) {
  const rows = (funnel && funnel.rows) || [];
  const hist = {};
  rows.forEach(function (r) { hist[r.label] = r.changePct; });
  return THRESHOLD_3B.map(function (t) {
    const ch = hist[t.metric];
    const verdict = ch === null || ch === undefined ? '历史数据不足，未判定' :
      (t.metric === 'Buy Box Percentage' ? (ch < -0.03 ? '下降，需检查' : '基本稳定') :
        (ch <= -0.2 ? '超过 Problem Band' : ch <= -0.1 ? '位于 Watch Band' : '未触发阈值'));
    return Object.assign({}, t, { currentChange: ch, verdict,
      calibrated: false, basisNote: '当前阈值表为经验值，需以自有账户历史数据校准' });
  });
}
// 主搜索意图集群：相关性优先于流量；搜索量缺失留空，不猜
function pickPrimaryIntent(coverage) {
  const list = coverage || [];
  const scored = list.map(function (c) {
    const w = (c.adOrders || 0) * 3 + (c.clicks || 0) * 0.1;
    return { intent: c.intent, score: w };
  });
  const sums = {};
  scored.forEach(function (x) { sums[x.intent] = (sums[x.intent] || 0) + x.score; });
  const keys = Object.keys(sums).sort(function (a, b) { return sums[b] - sums[a]; });
  return { primary: keys[0] || '核心品类词', secondary: keys.slice(1, 4),
    note: '按真实广告订单/点击加权推断；若有人工指定，以人工为准' };
}
function buildBuyerObjections(reviewData, returns) {
  const themes = (reviewData && reviewData.objections) || [];
  const extra = (returns || []).map(function (r) {
    return { theme: r.reason || r.theme || '退货原因', mentions: U.num(r.count), sampleSize: U.num(r.sampleSize),
      evidence: [{ text: r.detail || r.reason || '', date: r.date || null }],
      inference: '来自退货原因报告', status: diagStatus() };
  });
  function diagStatus() { return STATUS.MANUAL; }
  return themes.concat(extra).map(function (x) {
    return { theme: x.theme, mentions: x.mentions, sampleSize: x.sampleSize || null,
      evidence: x.evidence || [], placement: /安装|打孔/.test(x.theme) ? ['图片6 操作图', '五点第4条', 'A+ FAQ'] :
        /材质|生锈/.test(x.theme) ? ['标题', '五点第2条', '图片3', 'A+'] : ['五点', '图片', 'A+'],
      status: x.status || STATUS.MISSING };
  });
}
// 七图与 A+ Brief：只按已证实顾虑提出修改，不输出纯装饰性建议
function buildAssetBrief(task) {
  const s = (task && task.snapshot) || {}, objections = (task && task.buyerObjections) || [];
  const slots = [
    { position: '主图', question: '这是什么，实收几件', issue: '检查纯白背景、主体完整', suggestion: '保持主图基础规范，不叠加未经证实的文案', fact: '图片规则待复核', priority: 'P1' },
    { position: '图2 核心卖点', question: '为什么买', issue: '核心卖点是否一眼可见', suggestion: '用真实卖点表达，避免无证效果', fact: 'Listing 原文', priority: 'P1' },
    { position: '图3 功能/材质', question: '怎么解决问题', issue: '材质/功能证据不足', suggestion: '展示已确认材质与结构，未确认的性能不展示', fact: '产品事实表', priority: 'P1' },
    { position: '图4 规格/兼容', question: '是否适合我', issue: '尺寸兼容顾虑', suggestion: '增加尺寸与兼容对照，需核实数据', fact: '规格表', priority: 'P2' },
    { position: '图5 场景', question: '在哪里用', issue: '使用场景缺失', suggestion: '补真实使用场景', fact: '产品资料', priority: 'P2' },
    { position: '图6 操作', question: '怎么用', issue: '安装疑问', suggestion: '如产品资料证实免打孔，改为三步安装说明图', fact: '安装说明', priority: 'P2' },
    { position: '图7 包装/限制', question: '会收到什么，需注意什么', issue: '漏配件预期', suggestion: '实收清单与限制说明', fact: '包装清单', priority: 'P3' }
  ];
  const images = slots.map(function (x, i) {
    const hit = objections.find(function (o) {
      return (/安装|打孔/.test(o.theme) && i === 5) || (/材质|生锈/.test(o.theme) && i === 2) ||
        (/尺寸|兼容/.test(o.theme) && i === 3) || (/包装|配件/.test(o.theme) && i === 6);
    });
    return Object.assign({}, x, { current: (s.images || [])[i] || '未提供', concern: hit ? hit.theme : x.question,
      evidence: hit && hit.evidence && hit.evidence.length ? JSON.stringify(hit.evidence[0]).slice(0, 160) : x.fact,
      status: '待人工确认' });
  });
  const aplus = s.aplus && s.aplus.available === true ? [
    { module: '品牌与定位', topic: '品牌故事', copy: '需提供 A+ 原文后逐行改写', material: '品牌资料', concern: '信任', status: '数据不足' },
    { module: '材质与耐用', topic: '材质说明', copy: '仅写有证据的材质', material: '产品事实表', concern: '生锈顾虑', status: '待补充' },
    { module: 'FAQ', topic: '安装与兼容', copy: '按真实安装与兼容事实撰写', material: '说明书', concern: '安装疑问', status: '待补充' }
  ] : [];
  return { images, aplus, note: 'A+ 未提供原文时不生成虚构改写；图片建议仅对应已记录顾虑' };
}
// 数字化回滚条件：每个实验必须有指标、阈值、窗口、样本量、动作
function buildExperimentsV2(task) {
  const p1 = ((task && task.findings) || []).filter(function (f) { return f.severity === 'P1'; });
  const base = (task && task.experiments) || [];
  return base.map(function (e, i) {
    const week = i + 1;
    return Object.assign({}, e, {
      week: e.week || '第' + week + '周',
      changeShipped: (e.items || []).join('；'),
      metricWatched: e.targetMetric || 'Unit Session Percentage',
      readoutDate: e.readoutDate || U.daysAgo(-7 * week),
      rollback: e.rollback || '在可比流量与促销条件下，观察期达到最低样本量后，Unit Session Percentage 连续 7 天低于基线 10%（相对值）即启动回滚评审',
      minSample: e.minSample || 300,
      window: e.observe || '7 天',
      check2472: e.check2472 || ['目标关键词索引', 'Listing 压制状态', '属性冲突', '商品可售状态', '目录一致性'],
      concurrentChanges: e.concurrentChanges || '',
      resultNote: e.result || '',
      status: e.status || '待执行'
    });
  }).map(function (e, i) { if (i === 0 && p1.length) e.items = p1.slice(0, 3).map(function (f) { return f.issue_type + '：' + f.recommendation; }); return e; });
}
function buildRisksV2(task) {
  const risks = buildRisks(task || {}).slice();
  const s = (task && task.snapshot) || {};
  const cov = (task && task.keywordCoverage) || [];
  const checks = (task && task.catalog) || [];
  risks.push({ id: 'risk_title_change', level: '中', issue: '标题修改风险', detail: '在售标题修改可能影响收录与流量，需小批量并观察索引。', action: '先备份旧版，观察 7~14 天。', evidence: '规则引擎' });
  risks.push({ id: 'risk_index', level: '中', issue: '关键词索引风险', detail: '关键词出现在标题不等于已索引，需以实际验证为准。', action: '记录验证方式与时间。', evidence: (cov.filter(function (c) { return c.indexed === '未验证'; }).length) + ' 个词未验证' });
  risks.push({ id: 'risk_catalog', level: '中', issue: '目录属性与变体一致性风险', detail: '公开数据无法确认压制、Stranded、Inactive 与跨变体一致性。', action: '由运营在后台检查。', evidence: checks.filter(function (c) { return c.status === '未检查'; }).length + ' 项未检查' });
  risks.push({ id: 'risk_attribution', level: '中', issue: '实验归因限制', detail: '指标改善不能直接认定为某次 Listing 修改造成。', action: '记录同期价格、广告、促销与库存变化。', evidence: '规则引擎第 9 章' });
  if (!s.highlightSupported) risks.push({ id: 'risk_highlight_field', level: '低', issue: 'Highlight 字段适用性未知', detail: '未确认类目是否支持 title_differentiation。', action: '确认后再生成约 100 字符建议。', evidence: '数据不足' });
  return risks;
}
function buildNineChapters(task) {
  return { chapter1: { title: '报告头与任务配置', data: { asin: task.asin, site: task.site, dateRange: task.dateRange, sources: task.sources } },
    chapter2: { title: 'AI 诊断结论 Verdict', data: { pattern: task.funnel && task.funnel.pattern, detail: task.funnel && task.funnel.detail } },
    chapter3: { title: '漏斗诊断与 3b 阈值', data: { funnel: task.funnel, thresholdTable: task.funnel && task.funnel.thresholdTable } },
    chapter4: { title: '关键词意图聚类与覆盖矩阵', data: { coverage: task.keywordCoverage, intent: task.intentClusters, indexChecks: task.indexChecks } },
    chapter5: { title: '逐行改写建议', data: task.suggestions },
    chapter6: { title: '图片与 A+ 修改清单', data: task.assetBrief },
    chapter7: { title: '目录健康检查', data: task.catalog },
    chapter8: { title: '2–4 周实验计划与数字化回滚', data: task.experiments },
    chapter9: { title: '风险与回滚', data: task.risks } };
}

module.exports = {
  STATUS, norm, tokens, phraseIn, utf8Bytes, analyzeContent, analyzeFunnel, analyzeKeywords,
  buildRisks, buildFindings, buildMcpEvidenceFindings, buildSuggestions, buildImages, buildCatalog, buildExperiments,
  validateAiPayload, parseFunnelFromRows, parseFunnelCsv, parseSearchTermCsv, buildReport,
  THRESHOLD_3B, buildThresholdTable, pickPrimaryIntent, buildBuyerObjections,
  buildAssetBrief, buildExperimentsV2, buildRisksV2, buildNineChapters
};
