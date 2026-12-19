/* 关键词监控助手 · API 层
 * 供前端两个页面 + Agent 工作空间调用。所有返回都带 sources 状态，未接通的一律标明。
 */
'use strict';
const store = require('./store');
const U = require('./util');
const KC = require('./keyword-center');

function arr(x) { return Array.isArray(x) ? x : []; }

/* ---------------- 页面上下文：筛选条件 ---------------- */
function context(p) {
  const s = store.load();
  p = p || {};
  const products = KC.productCards(s, { site: p.site, shop: p.shop });
  const curProductId = p.productId || (products[0] && products[0].id) || '';
  const cur = products.find(function (x) { return x.id === curProductId; }) || null;
  const days = Number(p.days) || 30;
  const end = p.to || U.today();
  const start = p.from || U.daysAgo(days - 1);
  return { s: s, products: products, cur: cur, productId: curProductId, from: start, to: end, days: days, site: p.site || '' };
}

/* ---------------- 自然关键词页面 ---------------- */
function seoPage(p) {
  const c = context(p);
  const s = c.s, pid = c.productId;
  const kws = arr(s.kwKeywords).filter(function (k) { return !pid || k.productId === pid; });
  const views = kws.map(function (k) { return KC.keywordView(s, k); });

  /* 页面筛选：分类 / 重要性 / 文本 */
  let filtered = views;
  if (p.category) filtered = filtered.filter(function (v) { return v.category === p.category; });
  if (p.importance) filtered = filtered.filter(function (v) { return v.importance === p.importance; });
  if (p.text) {
    const t = KC.normKw(p.text);
    filtered = filtered.filter(function (v) { return KC.normKw(v.keyword).indexOf(t) >= 0 || String(v.keywordZh).indexOf(p.text) >= 0; });
  }

  /* 指标卡（PRD 5.2） */
  const total = views.length;
  const up = views.filter(function (v) { return v.delta !== null && v.delta > 0; }).length;
  const down = views.filter(function (v) { return v.delta !== null && v.delta < 0; }).length;
  const downHigh = views.filter(function (v) { return v.delta !== null && v.delta <= -5; }).length;
  const top10 = views.filter(function (v) { return v.current !== null && v.current <= 10; }).length;
  const coreCount = views.filter(function (v) { return v.category === 'core'; }).length;
  const alerts = arr(s.kwAlerts).filter(function (a) {
    return (!pid || a.productId === pid) && a.state !== '已关闭' && a.state !== '已解决';
  });
  const todos = arr(s.kwTodos).filter(function (t) {
    return (!pid || t.productId === pid) && t.status !== '已完成' && t.status !== '已关闭';
  });

  /* 流量来源：SP-API 业务报表未接入 → 如实返回 null */
  const traffic = {
    sessions: null,
    available: false,
    source: KC.SOURCES.businessReport,
    message: '未接入 SP-API 业务报表，ASIN Sessions 与转化率无真实数据。'
  };

  /* 趋势数据：按日期聚合平均排名 */
  const dates = [];
  const startMs = new Date(c.from).getTime(), endMs = new Date(c.to).getTime();
  for (let t = startMs; t <= endMs; t += 86400000) dates.push(new Date(t).toISOString().slice(0, 10));
  const trend = dates.map(function (d) {
    const pts = arr(s.kwRankHistory).filter(function (r) {
      return r.date === d && r.kind !== 'batch' && r.organic !== null &&
        kws.some(function (k) { return k.id === r.keywordId; });
    });
    const avg = pts.length ? Math.round(pts.reduce(function (a, r) { return a + r.organic; }, 0) / pts.length) : null;
    return { date: d, avgRank: avg, count: pts.length };
  });

  /* 运营操作落在趋势区间内的点（画在图上） */
  const opMarks = arr(s.kwOps).filter(function (o) {
    const d = String(o.at).slice(0, 10);
    return d >= c.from && d <= c.to && (!pid || o.productId === pid ||
      arr(o.affected).some(function (kid) { const k = arr(s.kwKeywords).find(function (x) { return x.id === kid; }); return k && k.productId === pid; }));
  }).map(function (o) { return { date: String(o.at).slice(0, 10), name: o.typeName, id: o.id }; });

  return {
    ok: true,
    context: {
      site: c.site, from: c.from, to: c.to, days: c.days,
      product: c.cur, products: c.products,
      lastCollectAt: c.cur ? c.cur.lastCollectAt : null
    },
    metrics: {
      total: total, coreCount: coreCount, up: up, down: down, downHigh: downHigh,
      top10: top10, top10Pct: total ? Math.round(top10 / total * 1000) / 10 : null,
      alertCount: alerts.length, todoCount: todos.length,
      traffic: traffic
    },
    trend: { points: trend, ops: opMarks, hasData: trend.some(function (t) { return t.avgRank !== null; }) },
    keywords: filtered,
    alerts: alerts.slice(0, 50),
    todos: todos.slice(0, 50),
    categories: KC.KW_CATEGORIES,
    rules: KC.SEO_RULES,
    sources: KC.SOURCES,
    notice: total === 0
      ? '当前产品还没有监控关键词。请先添加关键词，或从词库 / 广告搜索词报告导入。'
      : (c.cur && c.cur.lastCollectAt ? '最近采集：' + c.cur.lastCollectAt : '尚未采集过排名数据，请点「立即执行」。')
  };
}

/* ---------------- 广告关键词页面 ---------------- */
function adsPage(p) {
  const c = context(p);
  const s = c.s, pid = c.productId;
  const kws = arr(s.kwKeywords).filter(function (k) { return !pid || k.productId === pid; });
  const views = kws.map(function (k) { return KC.keywordView(s, k); });

  const sum = KC.adsSummary(s, { productId: pid, from: c.from, to: c.to });
  const pv = KC.placementValue(s, pid);
  const official = KC.officialPlacements();

  /* 广告明细：投放词与搜索词分开 */
  let adsRows = arr(s.kwAdsHistory).filter(function (r) { return !pid || r.productId === pid; });
  if (p.text) {
    const t = KC.normKw(p.text);
    adsRows = adsRows.filter(function (r) { return KC.normKw(r.keyword).indexOf(t) >= 0 || KC.normKw(r.searchTerm).indexOf(t) >= 0; });
  }
  /* 产品级利润率：用于利润 ROI 计算；没有配置时用 35% 并在页面标明是假设值 */
  const prodCfg = c.cur || null;
  const marginRate = (prodCfg && prodCfg.marginRate) ? prodCfg.marginRate : 0.35;
  const marginIsAssumed = !(prodCfg && prodCfg.marginRate);
  const adViews = adsRows.map(function (r) {
    const kw = kws.find(function (k) { return k.id === r.keywordId; });
    const b = pv.bands.find(function (x) {
      return r.adPos !== null && (x.key === 'p1' ? r.adPos === 1 : x.key === 'p23' ? (r.adPos >= 2 && r.adPos <= 3)
        : x.key === 'p46' ? (r.adPos >= 4 && r.adPos <= 6) : (r.adPos >= 7 && r.adPos <= 10));
    });
    const acos = KC.CALC.acos(r.spend, r.sales);
    const roi = (r.spend && r.orders) ? KC.round((r.sales * marginRate - r.spend) / r.spend, 4) : null;
    let value = '样本不足', tone = 'gray';
    if (r.clicks >= 50 && r.orders >= 5) {
      if (roi !== null && roi > 0.5) { value = '值得维持'; tone = 'green'; }
      else if (roi !== null && roi >= 0) { value = '成本偏高'; tone = 'orange'; }
      else { value = '不达标'; tone = 'red'; }
    }
    const nat = kw ? KC.latestRank(s, kw.id, null, true) : null;
    return {
      id: r.id, keyword: r.keyword, searchTerm: r.searchTerm, matchType: r.matchType || '—',
      campaign: r.campaign, adgroup: r.adgroup,
      adPos: r.adPos, natRank: nat ? nat.organic : null,
      bid: r.bid, cpc: r.cpc,
      impressions: r.impressions, clicks: r.clicks,
      ctr: r.impressions ? KC.round(r.clicks / r.impressions, 4) : null,
      orders: r.orders, cvr: r.clicks ? KC.round(r.orders / r.clicks, 4) : null,
      sales: r.sales, spend: r.spend,
      acos: acos, roas: KC.CALC.roas(r.sales, r.spend), roi: roi,
      value: value, tone: tone,
      date: r.date
    };
  });

  return {
    ok: true,
    context: {
      site: c.site, from: c.from, to: c.to, days: c.days,
      product: c.cur, products: c.products,
      lastCollectAt: c.cur ? c.cur.lastCollectAt : null
    },
    metrics: sum,
    adsRows: adViews,
    margin: { rate: marginRate, assumed: marginIsAssumed },
    placement: pv,
    official: official,
    calculator: KC.cpcCalculator({
      price: c.cur && c.cur.price, marginRate: c.cur && c.cur.marginRate,
      cvr: sum.available ? sum.cvr : null, cpc: sum.available ? sum.cpc : null,
      targetAcos: c.cur && c.cur.targetAcos
    }),
    trend: (function () {
      const dates = [];
      const startMs = new Date(c.from).getTime(), endMs = new Date(c.to).getTime();
      for (let t = startMs; t <= endMs; t += 86400000) dates.push(new Date(t).toISOString().slice(0, 10));
      return dates.map(function (d) {
        const pts = adsRows.filter(function (r) { return r.date === d; });
        const clicks = pts.reduce(function (a, r) { return a + (r.clicks || 0); }, 0);
        const spend = pts.reduce(function (a, r) { return a + (r.spend || 0); }, 0);
        const pos = pts.filter(function (r) { return r.adPos !== null; });
        return {
          date: d,
          adPos: pos.length ? KC.round(pos.reduce(function (a, r) { return a + r.adPos; }, 0) / pos.length, 1) : null,
          cpc: clicks ? KC.round(spend / clicks, 2) : null
        };
      });
    })(),
    sources: KC.SOURCES,
    notice: sum.available ? '' : sum.message
  };
}

/* ---------------- 产品与关键词维护 ---------------- */
function productSave(p) {
  p = p || {};
  const s = store.load();
  s.kwProducts = arr(s.kwProducts);
  if (p.id) {
    const hit = s.kwProducts.find(function (x) { return x.id === p.id; });
    if (!hit) return { ok: false, error: '产品不存在' };
    ['name', 'asin', 'parentAsin', 'site', 'shop', 'group', 'image', 'price', 'marginRate', 'targetAcos', 'targetCpc', 'order', 'enabled'].forEach(function (f) {
      if (p[f] !== undefined) hit[f] = p[f];
    });
    hit.updatedAt = U.now();
    store.save(s);
    return { ok: true, product: hit };
  }
  if (!p.asin) return { ok: false, error: '请填写 ASIN' };
  if (!p.site) return { ok: false, error: '请选择站点' };
  const exists = s.kwProducts.find(function (x) { return x.asin === p.asin && x.site === p.site && x.shop === (p.shop || ''); });
  if (exists) return { ok: false, error: '该 ASIN 已存在于当前站点店铺下' };
  const prod = {
    id: U.id('kwp'), name: String(p.name || p.asin).slice(0, 60),
    asin: String(p.asin).toUpperCase(), parentAsin: String(p.parentAsin || '').toUpperCase(),
    site: p.site, shop: String(p.shop || '').slice(0, 40),
    group: String(p.group || '重点产品').slice(0, 40),
    image: p.image || '', sku: p.sku || '',
    price: KC.num(p.price), marginRate: KC.num(p.marginRate),
    targetAcos: KC.num(p.targetAcos), targetCpc: KC.num(p.targetCpc),
    order: Number(p.order) || (s.kwProducts.length + 1),
    enabled: p.enabled !== false, createdAt: U.now()
  };
  s.kwProducts.push(prod);
  store.save(s);
  return { ok: true, product: prod };
}

function productRemove(p) {
  const s = store.load();
  s.kwProducts = arr(s.kwProducts).filter(function (x) { return x.id !== (p && p.id); });
  const kwIds = arr(s.kwKeywords).filter(function (k) { return k.productId === (p && p.id); }).map(function (k) { return k.id; });
  s.kwKeywords = arr(s.kwKeywords).filter(function (k) { return k.productId !== (p && p.id); });
  s.kwRankHistory = arr(s.kwRankHistory).filter(function (r) { return kwIds.indexOf(r.keywordId) < 0; });
  store.save(s);
  return { ok: true, removedKeywords: kwIds.length };
}

function productReorder(p) {
  const s = store.load();
  const ids = arr(p && p.ids);
  ids.forEach(function (id, i) {
    const hit = arr(s.kwProducts).find(function (x) { return x.id === id; });
    if (hit) hit.order = i + 1;
  });
  store.save(s);
  return { ok: true };
}

function keywordSave(p) {
  p = p || {};
  const s = store.load();
  s.kwKeywords = arr(s.kwKeywords);
  const prod = arr(s.kwProducts).find(function (x) { return x.id === p.productId; });
  if (!prod) return { ok: false, error: '请先选择产品' };
  const kwText = String(p.keyword || '').trim();
  if (!kwText) return { ok: false, error: '请填写关键词' };
  const norm = KC.normKw(kwText);
  const dup = s.kwKeywords.find(function (k) {
    return k.productId === p.productId && KC.normKw(k.keyword) === norm && k.id !== p.id;
  });
  if (dup) return { ok: false, error: '该关键词已在当前产品下存在：' + dup.keyword };

  if (p.id) {
    const hit = s.kwKeywords.find(function (k) { return k.id === p.id; });
    if (!hit) return { ok: false, error: '关键词不存在' };
    ['keyword', 'keywordZh', 'category', 'importance', 'searchVolume', 'searchVolumeSource',
      'targetRank', 'targetAdPos', 'targetCpc', 'targetAcos', 'targetRoi', 'freq', 'owner', 'status'].forEach(function (f) {
      if (p[f] !== undefined) hit[f] = p[f];
    });
    hit.updatedAt = U.now();
    store.save(s);
    return { ok: true, keyword: hit };
  }
  const rec = {
    id: U.id('kw'), productId: p.productId, asin: prod.asin, site: prod.site, shop: prod.shop,
    keyword: kwText, norm: norm,
    keywordZh: String(p.keywordZh || '').slice(0, 80),
    category: p.category || 'core',
    importance: p.importance || 'mid',
    searchVolume: KC.num(p.searchVolume),
    searchVolumeSource: String(p.searchVolumeSource || '').slice(0, 60),
    targetRank: KC.num(p.targetRank) || 10,
    targetAdPos: String(p.targetAdPos || '').slice(0, 20),
    targetCpc: KC.num(p.targetCpc),
    targetAcos: KC.num(p.targetAcos),
    targetRoi: KC.num(p.targetRoi),
    freq: p.freq || 'daily',
    owner: String(p.owner || '').slice(0, 30),
    status: 'enabled', createdAt: U.now()
  };
  s.kwKeywords.push(rec);
  store.save(s);
  return { ok: true, keyword: rec };
}

function keywordBulkAdd(p) {
  p = p || {};
  const s = store.load();
  const prod = arr(s.kwProducts).find(function (x) { return x.id === p.productId; });
  if (!prod) return { ok: false, error: '请先选择产品' };
  const list = arr(p.list);
  if (!list.length) return { ok: false, error: '没有可导入的关键词' };
  s.kwKeywords = arr(s.kwKeywords);
  const existing = {};
  s.kwKeywords.filter(function (k) { return k.productId === p.productId; })
    .forEach(function (k) { existing[KC.normKw(k.keyword)] = 1; });
  let added = 0, skipped = 0;
  list.forEach(function (item) {
    const text = typeof item === 'string' ? item : String((item && (item.keyword || item.term)) || '');
    const t = String(text || '').trim();
    if (!t) { skipped++; return; }
    const n = KC.normKw(t);
    if (existing[n]) { skipped++; return; }
    existing[n] = 1;
    s.kwKeywords.push({
      id: U.id('kw'), productId: p.productId, asin: prod.asin, site: prod.site, shop: prod.shop,
      keyword: t, norm: n,
      keywordZh: String((item && item.keywordZh) || '').slice(0, 80),
      category: (item && item.category) || p.category || 'core',
      importance: (item && item.importance) || 'mid',
      searchVolume: KC.num(item && item.searchVolume),
      searchVolumeSource: String((item && item.searchVolumeSource) || p.source || '').slice(0, 60),
      targetRank: KC.num(item && item.targetRank) || 10,
      targetAdPos: '', targetCpc: null, targetAcos: null, targetRoi: null,
      freq: 'daily', owner: '', status: 'enabled', createdAt: U.now()
    });
    added++;
  });
  store.save(s);
  return { ok: true, added: added, skipped: skipped, total: arr(s.kwKeywords).filter(function (k) { return k.productId === p.productId; }).length };
}

function keywordRemove(p) {
  const s = store.load();
  const id = p && p.id;
  s.kwKeywords = arr(s.kwKeywords).filter(function (k) { return k.id !== id; });
  s.kwRankHistory = arr(s.kwRankHistory).filter(function (r) { return r.keywordId !== id; });
  store.save(s);
  return { ok: true };
}

function keywordDetail(p) {
  const s = store.load();
  const kw = arr(s.kwKeywords).find(function (k) { return k.id === (p && p.id); });
  if (!kw) return { ok: false, error: '关键词不存在' };
  const view = KC.keywordView(s, kw);
  const ops = KC.listOps(s, { keywordId: kw.id });
  const alerts = arr(s.kwAlerts).filter(function (a) { return a.keywordId === kw.id; })
    .sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
  const reviews = arr(s.kwReviews).filter(function (r) { return arr(r.keywordIds).indexOf(kw.id) >= 0; });
  return { ok: true, keyword: view, ops: ops, alerts: alerts, reviews: reviews };
}

/* ---------------- 异常 / 待办 ---------------- */
function alertsList(p) {
  const s = store.load();
  let rows = arr(s.kwAlerts);
  if (p && p.productId) rows = rows.filter(function (a) { return a.productId === p.productId; });
  if (p && p.state) rows = rows.filter(function (a) { return a.state === p.state; });
  if (p && p.kind) rows = rows.filter(function (a) { return a.kind === p.kind; });
  return { ok: true, alerts: rows.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); }) };
}

function alertUpdate(p) {
  const s = store.load();
  const hit = arr(s.kwAlerts).find(function (a) { return a.id === (p && p.id); });
  if (!hit) return { ok: false, error: '异常不存在' };
  if (p.state) hit.state = p.state;
  if (p.note !== undefined) hit.note = String(p.note).slice(0, 400);
  hit.updatedAt = U.now();
  store.save(s);
  return { ok: true, alert: hit };
}

function todosList(p) {
  const s = store.load();
  let rows = arr(s.kwTodos);
  if (p && p.productId) rows = rows.filter(function (t) { return t.productId === p.productId; });
  return { ok: true, todos: rows.sort(function (a, b) { return (a.priority === 'high' ? 0 : 1) - (b.priority === 'high' ? 0 : 1); }) };
}

function todoSave(p) {
  p = p || {};
  const s = store.load();
  s.kwTodos = arr(s.kwTodos);
  if (p.id) {
    const hit = s.kwTodos.find(function (t) { return t.id === p.id; });
    if (!hit) return { ok: false, error: '待办不存在' };
    ['status', 'priority', 'owner', 'dueAt', 'note'].forEach(function (f) { if (p[f] !== undefined) hit[f] = p[f]; });
    hit.updatedAt = U.now();
    store.save(s);
    return { ok: true, todo: hit };
  }
  const rec = {
    id: U.id('kwt'), productId: p.productId || '', keywordId: p.keywordId || '',
    title: String(p.title || '关键词任务').slice(0, 120),
    type: p.type || 'manual', priority: p.priority || 'mid',
    source: String(p.source || '人工创建').slice(0, 60),
    owner: String(p.owner || '').slice(0, 30),
    dueAt: p.dueAt || '', status: p.status || '待处理',
    note: String(p.note || '').slice(0, 400), createdAt: U.now()
  };
  s.kwTodos.push(rec);
  store.save(s);
  return { ok: true, todo: rec };
}

/* ---------------- 运营操作与复盘 ---------------- */
function opCreate(p) { return KC.createOp(p); }

function opList(p) {
  const s = store.load();
  const rows = KC.listOps(s, p || {});
  return { ok: true, ops: rows, types: KC.OP_TYPES };
}

function opUpdate(p) {
  const s = store.load();
  const hit = arr(s.kwOps).find(function (o) { return o.id === (p && p.id); });
  if (!hit) return { ok: false, error: '操作记录不存在' };
  /* 审计日志：修改操作记录时保留原值 */
  s.kwOpsAudit = arr(s.kwOpsAudit);
  s.kwOpsAudit.push({ id: U.id('kwoa'), opId: hit.id, at: U.now(), before: U.clone(hit) });
  ['before', 'after', 'reason', 'expect', 'remark', 'reviewDays', 'operator'].forEach(function (f) {
    if (p[f] !== undefined) hit[f] = p[f];
  });
  hit.updatedAt = U.now();
  store.save(s);
  return { ok: true, op: hit };
}

function reviewList(p) {
  const s = store.load();
  const rows = arr(s.kwReviews).filter(function (r) { return !p || !p.productId || r.productId === p.productId; });
  return { ok: true, reviews: rows };
}

function reviewReport(p) { return KC.reviewReport(p); }

module.exports = {
  seoPage, adsPage, context,
  productSave, productRemove, productReorder, productDetail: function (p) {
    const s = store.load();
    return KC.productDetail(s, p && p.id);
  },
  keywordSave, keywordBulkAdd, keywordRemove, keywordDetail,
  alertsList, alertUpdate, todosList, todoSave,
  opCreate, opList, opUpdate, reviewList, reviewReport,
  cpcCalculator: function (p) { return { ok: true, result: KC.cpcCalculator(p) }; },
  placementValue: function (p) {
    const s = store.load();
    return { ok: true, result: KC.placementValue(s, p && p.productId) };
  },
  detectAlerts: function (p) {
    const s = store.load();
    const list = KC.detectAlerts(s, p && p.productId, p && p.rules);
    const saved = KC.saveAlerts(list);
    return { ok: true, found: list.length, saved: saved.added };
  },
  /* Agent 执行日志与工作流状态：都来自真实调用记录 */
  agentLogs: function (p) {
    const s = store.load();
    const logs = arr(s.kwAgentLogs).slice(0, 40);
    const runs = arr(s.kwRuns).slice(0, 20);
    /* 工作流节点状态：按最近一次执行推算，未接通的节点如实标 skip */
    const last = runs[0] || null;
    const kws = arr(s.kwKeywords).filter(function (k) { return !p || !p.productId || k.productId === p.productId; });
    const flow = [
      { name: '读取监控配置', state: kws.length ? 'done' : 'pending', detail: kws.length + ' 个启用关键词' },
      { name: '采集自然排名', state: last ? (last.ok ? 'done' : 'failed') : 'pending',
        detail: last ? (last.ok ? (last.ranked || 0) + ' 个词有排名 · ' + (last.credits || 0) + ' credits' : (last.error || '采集失败')) : '' },
      { name: '采集广告数据', state: 'skip', detail: '未接入 Amazon Ads API' },
      { name: '数据清洗与指标计算', state: last && last.ok ? 'done' : 'pending' },
      { name: '关联运营操作', state: arr(s.kwOps).length ? 'done' : 'pending', detail: arr(s.kwOps).length + ' 条操作记录' },
      { name: '异常识别', state: last && last.ok ? 'done' : 'pending', detail: last && last.ok ? '新增 ' + (last.alerts || 0) + ' 条' : '' },
      { name: '生成建议与待办', state: arr(s.kwTodos).length ? 'done' : 'pending', detail: arr(s.kwTodos).length + ' 条待办' },
      { name: '推送飞书 / 钉钉', state: 'pending', detail: '需在办公软件连接页配置' }
    ];
    return { ok: true, logs: logs, runs: runs, flow: flow };
  },
  /* 保存广告报表导入（手工导入也是真实数据来源，必须标明） */
  adsImport: function (p) {
    p = p || {};
    const rows = arr(p.rows).map(function (r) { return Object.assign({}, r, { source: 'manual-import' }); });
    if (!rows.length) return { ok: false, error: '没有可导入的广告数据' };
    return Object.assign({ ok: true }, KC.saveAdsRows(rows));
  }
};
