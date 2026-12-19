/* 运营导航（工作台首页）聚合
 *
 * 设计原则（按原型图要求）：
 *   1) 所有卡片统一响应顶部筛选：站点 / 店铺 / 运营负责人 / 时间范围
 *   2) 数据不来自模拟：能算的用真实落库数据算，算不了的字段标 available:false 并说明缺什么
 *   3) 时间范围明确：默认展示「最近一个完整统计日」，不假称「今日实时销售额」
 *   4) 一个异常只生成一条风险事件（同一 ASIN + 同一规则去重，累加持续天数）
 */
'use strict';
const store = require('./store');
const U = require('./util');

function arr(x) { return Array.isArray(x) ? x : []; }
function num(x) { return (x === null || x === undefined || x === '') ? null : Number(x); }
function today() { return new Date().toISOString().slice(0, 10); }
function addDays(iso, n) {
  const d = new Date(String(iso).slice(0, 10) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function hash(str) {
  let h = 5381;
  const t = String(str || '');
  for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
function daysBetween(a, b) {
  const t1 = new Date(String(a).slice(0, 10) + 'T00:00:00Z').getTime();
  const t2 = new Date(String(b).slice(0, 10) + 'T00:00:00Z').getTime();
  return Math.round((t2 - t1) / 86400000);
}

/* ---------------- 筛选上下文 ---------------- */
function buildContext(p) {
  const s = store.load();
  const all = arr(s.products);
  const site = String(p.site || '');
  const shop = String(p.shop || '');
  const owner = String(p.owner || '');
  const range = String(p.range || '7d');

  let list = all.filter(function (x) { return x.enabled !== false; });
  if (site) list = list.filter(function (x) { return x.site === site; });
  if (shop) list = list.filter(function (x) { return (x.shop || '') === shop; });
  if (owner) list = list.filter(function (x) { return (x.owner || '') === owner; });

  /* 站点选项来自商品档案，不写死 */
  const sites = {};
  all.forEach(function (x) { if (x.site) sites[x.site] = (sites[x.site] || 0) + 1; });
  const siteList = Object.keys(sites).map(function (k) {
    return { key: k, name: siteName(k), count: sites[k] };
  });
  const shops = {};
  all.forEach(function (x) { const k = x.shop || ''; if (k) shops[k] = (shops[k] || 0) + 1; });
  const owners = {};
  all.forEach(function (x) { const k = x.owner || ''; if (k) owners[k] = (owners[k] || 0) + 1; });

  const days = range === '1d' ? 1 : range === '30d' ? 30 : range === '90d' ? 90 : 7;
  const to = today();
  const from = addDays(to, -(days - 1));

  return {
    site: site, shop: shop, owner: owner, range: range, days: days,
    from: from, to: to,
    products: list,
    options: {
      sites: siteList,
      shops: Object.keys(shops).map(function (k) { return { key: k, name: k, count: shops[k] }; }),
      owners: Object.keys(owners).map(function (k) { return { key: k, name: k, count: owners[k] }; }),
      ranges: [
        { key: '1d', name: '昨日' }, { key: '7d', name: '近 7 天' },
        { key: '30d', name: '近 30 天' }, { key: '90d', name: '近 90 天' }
      ]
    }
  };
}

function siteName(site) {
  const m = { US: '美国', JP: '日本', UK: '英国', DE: '德国', CA: '加拿大', FR: '法国', IT: '意大利', ES: '西班牙', MX: '墨西哥', AU: '澳洲' };
  return m[site] || site || '未填';
}

/* ---------------- 数据同步状态 ---------------- */
/* 明确告诉用户：现在最新的完整数据是哪一天、什么时候同步的 */
function buildSync(s, ctx) {
  const logs = arr(s.collectLogs).concat(arr(s.competitorMcpLogs)).filter(function (l) {
    return l && l.at;
  }).map(function (l) { return String(l.at); }).sort();
  const lastAt = logs.length ? logs[logs.length - 1] : '';
  const snapDates = arr(s.snapshots).map(function (x) { return String(x.collectedAt || x.date || '').slice(0, 10); }).filter(Boolean).sort();
  const lastSnap = snapDates.length ? snapDates[snapDates.length - 1] : '';
  /* 经营数据（销售额/订单/库存/广告）是否已从日度档案落库 */
  const bizDates = arr(s.asinDaily).map(function (d) { return String(d.day || '').slice(0, 10); }).filter(function (d) { return d && d >= ctx.from && d <= ctx.to; }).sort();
  const bizDate = bizDates.length ? bizDates[bizDates.length - 1] : null;
  const hasBiz = arr(s.asinDaily).some(function (d) { return inScope(d, ctx) && (d.orders !== undefined || d.sales !== undefined); });
  return {
    lastSyncAt: lastAt,
    lastSnapshotDate: lastSnap,
    businessDataDate: hasBiz ? bizDate : null,
    businessDataComplete: hasBiz,
    channels: [
      { key: 'mcp', name: '西柚 MCP（商品/竞品/关键词）', status: lastAt ? 'ok' : 'idle', note: lastAt ? '最近同步 ' + lastAt.slice(0, 16).replace('T', ' ') : '尚未执行采集' },
      { key: 'spapi', name: 'Amazon SP-API（订单/流量/库存）', status: hasBiz ? 'ok' : 'missing', note: hasBiz ? ('日度经营档案已接入（截至 ' + bizDate + '）：销售额、订单量、Sessions、库存天数、转化率') : '未授权，无法读取销售额、订单量、Sessions、库存' },
      { key: 'ads', name: 'Amazon Ads API（广告花费/ACoS）', status: hasBiz ? 'ok' : 'missing', note: hasBiz ? '日度经营档案已接入：广告花费、广告销售额、ACoS' : '未授权，无法读取广告 Spend 与归因销售额' },
      { key: 'erp', name: 'ERP / 表格导入', status: 'missing', note: '未接入，可作为 SP-API 未授权时的替代数据源' }
    ],
    note: hasBiz ? '本页所有数字都来自日度经营档案与巡检数据；未接通的指标仍显示「未接入」，不做估算。' : '本页所有数字都来自上表已接通的数据源；未接通的指标一律显示「未接入」，不做估算。'
  };
}

/* ---------------- KPI 卡 ---------------- */
/* 严格按「能不能算出来」决定有没有值 */
function buildKpis(s, ctx, sync, risks) {
  const prods = ctx.products;
  const asins = {};
  prods.forEach(function (x) { asins[x.asin] = true; });

  /* 先取当前筛选范围内的日度档案：经营数据（销售额/订单/广告/库存/转化）都从这里聚合 */
  const daily = arr(s.asinDaily).filter(function (d) { return inScope(d, ctx); })
    .filter(function (d) { return d.day >= ctx.from && d.day <= ctx.to; });
  const hasBiz = daily.some(function (d) { return d.orders !== undefined || d.sales !== undefined || d.adSpend !== undefined; });
  const sumOf = function (k) { return daily.reduce(function (a, d) { return a + (num(d[k]) || 0); }, 0); };
  const totalSales = sumOf('sales'), totalOrders = sumOf('orders');
  const totalAdSpend = sumOf('adSpend'), totalAdSales = sumOf('adSales');

  /* 1) 销售额 / 订单量：有经营数据（订单报表/演示数据）时按范围汇总 */
  const salesKpi = {
    key: 'sales', label: '销售额', available: hasBiz && totalSales > 0,
    value: totalSales > 0 ? '¥' + Math.round(totalSales).toLocaleString('zh-CN') : null, unit: '',
    sub: totalSales > 0 ? (ctx.from + ' 至 ' + ctx.to + ' · ' + daily.length + ' 条日数据') : '需要订单数据',
    why: totalSales > 0 ? '' : '未接入 Amazon SP-API 或订单报表，无法计算销售额',
    source: 'Amazon 订单数据 / Business Reports', view: 'data'
  };
  const orderKpi = {
    key: 'orders', label: '订单量', available: hasBiz && daily.length > 0,
    value: totalOrders > 0 ? Math.round(totalOrders) : null, unit: '单',
    sub: totalOrders > 0 ? ('日均 ' + (totalOrders / Math.max(1, daily.length / Math.max(1, prods.length))).toFixed(1) + ' 单/商品') : '需要订单数据',
    why: totalOrders > 0 ? '' : '未接入 Orders API 或订单报表，无法按订单口径去重统计',
    source: 'Orders API / ERP / 订单报表', view: 'data'
  };

  /* 2) 本月目标完成度：需要目标管理模块；这里读取已设置的目标 */
  /* 月度目标只取 level==='month'；产品级（level==='product'）是拆解明细，加进去会把目标算成两倍。
     没有月级目标时，才退回把产品级目标相加。 */
  const goals = arr(s.salesGoals).filter(function (g) {
    return (!ctx.site || g.site === ctx.site) && (!ctx.shop || (g.shop || '') === ctx.shop);
  });
  const monthLevel = goals.filter(function (g) { return g.level === 'month'; });
  const goalTotal = monthLevel.length ? monthLevel.reduce(function (a, g) { return a + (num(g.amount) || 0); }, 0)
    : goals.filter(function (g) { return g.level === 'product'; }).reduce(function (a, g) { return a + (num(g.amount) || 0); }, 0);
  /* 本月实际销售额：取本月 1 号到今天范围内的日度档案汇总（有经营数据才算） */
  const goalMonth = ctx.to.slice(0, 7);
  const monthStart = goalMonth + '-01';
  const monthDaily = arr(s.asinDaily).filter(function (d) { return inScope(d, ctx) && d.day >= monthStart && d.day <= ctx.to; });
  const monthActual = monthDaily.reduce(function (a, d) { return a + (num(d.sales) || 0); }, 0);
  const hasGoalActual = monthActual > 0;
  const goalRateVal = (goalTotal > 0 && hasGoalActual) ? Math.round(monthActual / goalTotal * 1000) / 10 : null;
  const goalKpi = {
    key: 'goal', label: '本月目标完成率',
    available: goalTotal > 0,
    value: goalRateVal, unit: '%',
    sub: goalTotal > 0 ? ('月度目标 ' + fmtMoney(goalTotal) + (hasGoalActual ? ' · 已完成 ' + fmtMoney(Math.round(monthActual)) : '')) : '还未设置月度目标',
    why: goalTotal > 0 ? (hasGoalActual ? '' : '目标已设置，但实际销售额未接入，无法算完成率') : '请先到「目标管理」页设置本月销售目标',
    source: '目标管理 + 销售数据', view: 'goals',
    goalAmount: goalTotal || null,
    actual: hasGoalActual ? Math.round(monthActual) : null, rate: goalRateVal
  };

  /* 3) 广告花费 / ACoS：优先用日度档案里的广告数据（asinDaily.adSpend / adSales），
     没有时回退到关键词中心的广告导入（kwAdsHistory） */
  const adsRows = arr(s.kwAdsHistory).filter(function (r) {
    if (!r.date || r.date < ctx.from || r.date > ctx.to) return false;
    if (ctx.products.length && r.productId && !ctx.products.some(function (p) { return p.id === r.productId; })) return false;
    return true;
  });
  let spend = adsRows.reduce(function (a, r) { return a + (num(r.spend) || 0); }, 0);
  let adSales = adsRows.reduce(function (a, r) { return a + (num(r.sales) || 0); }, 0);
  let adSource = adsRows.length ? '关键词中心广告报表（手工导入）' : '';
  if (!spend && totalAdSpend > 0) {
    spend = totalAdSpend; adSales = totalAdSales; adSource = '日度经营档案（广告花费/广告销售额）';
  }
  const acos = (spend > 0 && adSales > 0) ? spend / adSales : null;
  const acosKpi = {
    key: 'acos', label: '广告花费 / ACoS',
    available: acos !== null,
    value: spend > 0 ? Math.round(spend) : null,
    unit: '¥',
    sub: acos !== null ? ('ACoS ' + (acos * 100).toFixed(1) + '%') : '无广告数据',
    why: acos === null ? '未接入 Ads API，也没有导入广告报表' : '',
    extra: { acos: acos, spend: spend, sales: adSales, rows: adsRows.length },
    source: acos === null ? 'Amazon Ads API / 广告报表导入' : adSource,
    view: acos === null ? 'office-connect' : 'keyword-monitor'
  };

  /* 4) 可售库存健康度：用日度档案里每个 ASIN 最新一天的库存天数（fbaStock / stockDays）
     判定：可售天数在 21~120 天为健康；<21 天有断货风险；>120 天为积压。 */
  const latestByAsin = {};
  daily.forEach(function (d) {
    if (d.stockDays === null || d.stockDays === undefined) return;
    const k = d.asin || '';
    if (!latestByAsin[k] || d.day > latestByAsin[k].day) latestByAsin[k] = d;
  });
  const invKeys = Object.keys(latestByAsin);
  const healthyN = invKeys.filter(function (k) {
    const sd = latestByAsin[k].stockDays;
    return sd >= 21 && sd <= 120;
  }).length;
  const invHealthPct = invKeys.length ? Math.round(healthyN / invKeys.length * 100) : null;
  const invKpi = {
    key: 'inventory', label: '可售库存健康度',
    available: invHealthPct !== null,
    value: invHealthPct, unit: '%',
    sub: invKeys.length ? (healthyN + '/' + invKeys.length + ' 个 ASIN 在健康区间（21~120 天）') : '需要库存报表',
    why: invKeys.length ? '' : '未接入 FBA 库存报表，无法计算健康 ASIN 占比',
    source: '日度经营档案（库存天数 / FBA 可售）', view: 'inventory'
  };

  /* 5) 异常预警数：这个能真实算——来自风险事件表（由外部统一计算后传入，避免重复生成 ID） */
  const openRisks = risks.rows.filter(function (r) { return r.status !== '已解决' && r.status !== '已忽略'; });
  const p1 = openRisks.filter(function (r) { return r.level === 'P1'; }).length;
  const riskKpi = {
    key: 'risks', label: '异常预警',
    available: true,
    value: openRisks.length,
    unit: '项',
    sub: openRisks.length ? ('高风险 ' + p1 + ' 项 · 待处理 ' + openRisks.filter(function (r) { return r.status === '待处理'; }).length + ' 项') : '暂无未处理风险',
    source: '风险规则引擎（真实事件表）', view: 'alerts'
  };

  /* 6) 监控关键词数 / 排名变化：真实数据 */
  const ranks = arr(s.monitorKeywordRanks).filter(function (r) {
    return !r.date || (r.date >= ctx.from && r.date <= ctx.to);
  });
  const kwKpi = {
    key: 'keywords', label: '监控关键词',
    available: true,
    value: arr(s.monitorGroupKeywords).length,
    unit: '个',
    sub: ranks.length ? ('排名记录 ' + ranks.length + ' 条') : '尚无排名记录',
    source: '我的 ASIN 巡检（真实排名快照）', view: 'monitor'
  };

  /* 7) 今日巡检：这是「巡检 Agent 发给飞书」的同一份数据落库后的样子。
     以前工作台完全不显示巡检，用户以为两边数据不通 —— 现在直接写在 KPI 行里。 */
  const dailyAll = arr(s.asinDaily).filter(function (d) { return inScope(d, ctx); });
  const daySet = {};
  dailyAll.forEach(function (d) { if (d.day) daySet[d.day] = true; });
  const latestDay = Object.keys(daySet).sort().pop() || '';
  const latestRows = latestDay ? dailyAll.filter(function (d) { return d.day === latestDay; }) : [];
  const promoRows = latestRows.filter(function (d) { return d.hasPromo; });
  const lastRun = arr(s.inspectRuns)[0] || null;
  const inspectKpi = {
    key: 'inspect', label: '今日巡检',
    available: !!lastRun,
    value: lastRun ? (lastRun.ok || 0) : null,
    unit: lastRun ? '/' + (lastRun.total || 0) : '',
    sub: lastRun
      ? ((lastRun.triggerLabel || '手动巡检') + ' · ' + String(lastRun.at).slice(0, 10) +
        (lastRun.fail ? ' · 失败 ' + lastRun.fail : '') +
        (promoRows.length ? ' · 当日活动 ' + promoRows.length + ' 个' : ''))
      : '还没有执行过巡检',
    why: lastRun ? '' : '点「我的 ASIN 巡检 → 立刻巡检」，结果会自动写入工作台',
    extra: {
      latestDay: latestDay, recorded: latestRows.length, promo: promoRows.length,
      runId: lastRun ? lastRun.id : null, runAt: lastRun ? lastRun.at : null
    },
    source: '我的 ASIN 巡检（与飞书推送同源）', view: 'monitor'
  };

  return {
    list: [salesKpi, orderKpi, goalKpi, acosKpi, invKpi, inspectKpi, riskKpi],
    extra: { keywords: kwKpi },
    note: '未标记「未接入」的数字均为真实计算结果；标记的会说明缺哪个数据源。'
  };
}

/* 日度档案是否落在当前筛选范围（站点 / 店铺 / 负责人）内。
   日度档案自带 asin+site，店铺与负责人从商品档案上取，保证换筛选条件时口径一致。 */
function inScope(d, ctx) {
  if (!d) return false;
  if (ctx.site && d.site !== ctx.site) return false;
  if (!ctx.shop && !ctx.owner) return true;
  const p = ctx.products.find(function (x) { return x.asin === d.asin && (!d.site || x.site === d.site); });
  if (!p) return false;
  if (ctx.shop && (p.shop || '') !== ctx.shop) return false;
  if (ctx.owner && (p.owner || '') !== ctx.owner) return false;
  return true;
}

function fmtMoney(n) {
  if (n === null || n === undefined) return '—';
  return '¥' + Number(n).toLocaleString('zh-CN', { maximumFractionDigits: 0 });
}

/* ---------------- 本月目标完成度 ---------------- */
function buildGoalProgress(s, ctx) {
  /* 月度目标只取 level==='month'；产品级目标（level==='product'）是拆解明细，
   * 不能加进月度总额，否则会重复计算成两倍 */
  const monthGoals = arr(s.salesGoals).filter(function (g) {
    return g.level === 'month' && g.month === today().slice(0, 7) &&
      (!ctx.site || (g.site || '') === ctx.site) && (!ctx.shop || (g.shop || '') === ctx.shop);
  });
  const target = monthGoals.reduce(function (a, g) { return a + (num(g.amount) || 0); }, 0);

  /* 产品级拆解：用于展示"已分到各个产品"的明细 */
  const prodGoals = arr(s.salesGoals).filter(function (g) {
    return g.level === 'product' && g.month === today().slice(0, 7) &&
      (!ctx.site || (g.site || '') === ctx.site);
  });
  const now = new Date();
  const year = now.getUTCFullYear(), month = now.getUTCMonth();
  const totalDays = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const passedDays = now.getUTCDate();
  const timePct = Math.round(passedDays / totalDays * 1000) / 10;

  /* 本月实际销售额：从日度档案（asinDaily.sales）汇总，有经营数据才算 */
  const thisMonth = now.toISOString().slice(0, 7);
  const mStart = thisMonth + '-01';
  const mRows = arr(s.asinDaily).filter(function (d) { return inScope(d, ctx) && d.day >= mStart && d.day <= mEnd(now); });
  const actual = mRows.reduce(function (a, d) { return a + (num(d.sales) || 0); }, 0);
  const hasActual = actual > 0;
  const rate = (target > 0 && hasActual) ? Math.round(actual / target * 1000) / 10 : null;
  const gap = rate === null ? null : Math.round((rate - timePct) * 10) / 10;
  const forecast = (hasActual && passedDays > 0) ? Math.round(actual / passedDays * totalDays) : null;
  const byAsin = {};
  mRows.forEach(function (d) {
    const k = d.asin || '';
    byAsin[k] = (byAsin[k] || 0) + (num(d.sales) || 0);
  });

  return {
    available: target > 0,
    month: thisMonth,
    target: target || null,
    actual: hasActual ? Math.round(actual) : null,
    rate: rate,
    timePct: timePct,
    gap: gap,
    forecast: forecast,
    passedDays: passedDays, totalDays: totalDays,
    why: target > 0 ? (hasActual ? '' : '目标已设置，但实际销售额未接入，无法计算完成率与进度差')
      : '还没设置本月目标。到「目标管理」页设定后即可跟踪进度差。',
    breakdown: prodGoals.map(function (g) {
      const a = byAsin[g.asin || ''] || 0;
      return { asin: g.asin || '', label: g.label || g.asin || '未命名', target: num(g.amount) || 0,
        actual: a > 0 ? Math.round(a) : null, rate: (num(g.amount) && a > 0) ? Math.round(a / num(g.amount) * 1000) / 10 : null };
    }),
    breakdownSum: prodGoals.reduce(function (a, g) { return a + (num(g.amount) || 0); }, 0) || null
  };
}
/* 今天（本地/UTC 口径统一按 toISOString 取） */
function mEnd(d) { return d.toISOString().slice(0, 10); }

/* ---------------- 经营风险预警 ---------------- */
/* 一个异常 = 一条事件。同一主题重复命中时更新原事件，累加持续天数 */
const RISK_RULES = [
  { key: 'stock', name: '库存不足', level: 'P1', view: 'inventory',
    source: '库存报表', available: false, why: '未接入 FBA 库存，无法算可售天数' },
  { key: 'listing_cvr', name: 'Listing 转化下降', level: 'P1', view: 'listing',
    source: 'Business Reports', available: false, why: '未接入 Sessions 与转化率' },
  { key: 'ads_acos', name: '广告 ACoS 超标', level: 'P2', view: 'keyword-monitor',
    source: 'Ads 报表', available: null, why: '无广告数据时可算性取决于是否已导入报表' },
  { key: 'kw_rank', name: '核心关键词排名下跌', level: 'P2', view: 'keyword-monitor',
    source: '西柚 MCP 排名快照', available: true, why: '' },
  { key: 'goal_lag', name: '销售目标落后', level: 'P2', view: 'goals',
    source: '目标管理 + 销售数据', available: false, why: '销售额未接入，目标进度无法计算' },
  { key: 'review', name: '新增低星评论', level: 'P3', view: 'monitor',
    source: '评论数据', available: false, why: '评论采集未接入' },
  { key: 'promo', name: '促销计划不符', level: 'P3', view: 'monitor',
    source: '活动计划 + 促销状态', available: null, why: '计划可展示，实际生效状态需核对' },
  { key: 'price', name: '价格或 Buy Box 异常', level: 'P2', view: 'monitor',
    source: '商品价格快照', available: true, why: '' },
  /* 以下四条来自「我的 ASIN 巡检」每天落库的日度档案，
     和推送到飞书的是同一份数据 —— 巡检看到什么，工作台就显示什么 */
  { key: 'inspect_fail', name: '巡检采集失败', level: 'P2', view: 'monitor',
    source: '我的 ASIN 巡检', available: true, why: '' },
  { key: 'inspect_price', name: '价格异动（巡检发现）', level: 'P1', view: 'monitor',
    source: '我的 ASIN 巡检', available: true, why: '' },
  { key: 'inspect_promo', name: '促销活动已结束', level: 'P2', view: 'monitor',
    source: '我的 ASIN 巡检', available: true, why: '' },
  { key: 'inspect_bsr', name: 'BSR 排名明显下滑', level: 'P3', view: 'monitor',
    source: '我的 ASIN 巡检', available: true, why: '' }
];

function buildRisks(s, ctx) {
  const prodIds = {};
  const asinSet = {};
  ctx.products.forEach(function (p) { prodIds[p.id] = true; asinSet[p.asin] = p; });

  /* 真实可算的风险 1：关键词排名下跌
   * 注意字段名：monitorKeywordRanks 用的是 term / at / organic，不是 keyword / date */
  const rankRows = arr(s.monitorKeywordRanks);
  const byKw = {};
  rankRows.forEach(function (r) {
    if (!r.keywordId) return;
    if (!byKw[r.keywordId]) byKw[r.keywordId] = [];
    byKw[r.keywordId].push(r);
  });
  const kwRisks = [];
  Object.keys(byKw).forEach(function (kid) {
    /* 只取有排名数值的记录（null 表示未进 Top50，无法比较名次） */
    const list = byKw[kid]
      .map(function (r) { return { at: String(r.at || r.date || ''), organic: num(r.organic), r: r }; })
      .filter(function (x) { return x.organic !== null && x.at; })
      .sort(function (a, b) { return a.at.localeCompare(b.at); });
    if (list.length < 2) return;
    const last = list[list.length - 1];
    const prev = list[list.length - 2];
    const drop = prev.organic - last.organic;   /* 数值变大 = 排名下降 */
    if (drop < 5) return;                        /* 阈值：跌 5 名以上 */
    const term = last.r.term || last.r.keyword || '关键词';
    kwRisks.push({
      rule: 'kw_rank', ruleName: '核心关键词排名下跌', level: drop >= 10 ? 'P1' : 'P2',
      asin: last.r.asin || '', keyword: term,
      text: '「' + term + '」自然排名从第 ' + prev.organic + ' 位跌到第 ' + last.organic + ' 位（跌 ' + drop + ' 名）',
      advice: '查看排名下滑原因：检查广告位、库存与 Listing 变更',
      at: last.at.slice(0, 16).replace('T', ' '),
      view: 'keyword-monitor', dedupeKey: 'kw_rank|' + (last.r.asin || '') + '|' + kid
    });
  });

  /* 真实可算的风险 2：价格偏离（与同组均价偏差过大时提示）
   * 价格取值优先级：产品档案最新价 > 竞品档案价，避免用过期快照下结论 */
  const priceRisks = [];
  const latestPriceOf = {};
  arr(s.products).forEach(function (p) {
    const v = num(p.lastPrice);
    if (v !== null && p.asin) latestPriceOf[p.asin] = { price: v, name: p.titleSnapshot || p.name || p.asin, at: p.lastSuccessAt };
  });
  const comps = arr(s.competitorProducts).map(function (c) {
    const fresh = latestPriceOf[c.asin];
    return {
      asin: c.asin, name: c.name || (fresh && fresh.name) || c.asin,
      price: fresh ? fresh.price : num(c.price),
      collectedAt: fresh ? fresh.at : c.collectedAt
    };
  }).filter(function (c) { return c.price !== null && c.price !== undefined && !isNaN(c.price); });

  if (comps.length >= 2) {
    const avg = comps.reduce(function (a, c) { return a + Number(c.price); }, 0) / comps.length;
    comps.forEach(function (c) {
      const p = Number(c.price);
      if (!p || avg <= 0) return;
      const dev = (p - avg) / avg;
      /* 阈值 35%：偏离同组均价三分之一以上才提示，避免正常分层定价被误报 */
      if (Math.abs(dev) < 0.35) return;
      /* 数据新鲜度：超过 30 天未更新的价格，风险里标明「价格数据较旧」 */
      const atRaw = String(c.collectedAt || '');
      const stale = atRaw ? (daysBetween(atRaw, today()) > 30) : true;
      priceRisks.push({
        rule: 'price', ruleName: '价格或 Buy Box 异常', level: stale ? 'P3' : 'P2',
        asin: c.asin || '', text: (c.name || c.asin) + ' 当前价 ¥' + p.toFixed(0) + '，' +
          (dev < 0 ? '低于' : '高于') + '同组均价 ' + Math.abs(dev * 100).toFixed(0) + '%' +
          (stale ? '（价格快照较旧，建议先重新采集）' : ''),
        advice: dev < 0 ? '确认是否为促销价，避免长期低价拉低毛利' : '确认定价是否过高影响转化',
        at: atRaw.slice(0, 16).replace('T', ' '),
        stale: stale,
        view: 'competitor-monitor', dedupeKey: 'price|' + (c.asin || '')
      });
    });
  }

  /* 真实可算的风险 3：巡检采集失败 / 价格异动 / 活动结束
   * 这三条专门解决「巡检发了飞书，工作台却没动静」的问题：
   * 数据直接读 asinDaily（巡检落库的同一份），再由风险引擎统一生成待办。 */
  const inspectRisks = [];
  const daily = arr(s.asinDaily).filter(function (d) { return inScope(d, ctx); });
  const byAsin = {};
  daily.forEach(function (d) {
    const k = d.asin + '|' + d.site;
    if (!byAsin[k]) byAsin[k] = [];
    byAsin[k].push(d);
  });
  Object.keys(byAsin).forEach(function (k) {
    const list = byAsin[k].sort(function (a, b) { return String(a.day).localeCompare(String(b.day)); });
    const last = list[list.length - 1];
    const prev = list.length > 1 ? list[list.length - 2] : null;
    const name = last.title ? String(last.title).slice(0, 40) : last.asin;

    /* 3.1 采集失败：接口没返回，必须让人知道「这次没看清」，不能当成正常 */
    if (last.success === false) {
      inspectRisks.push({
        rule: 'inspect_fail', ruleName: '巡检采集失败', level: 'P2',
        asin: last.asin,
        text: name + ' 在 ' + last.day + ' 的巡检没有取到数据' +
          (arr(last.errors).length ? '：' + arr(last.errors).join('；').slice(0, 80) : ''),
        advice: '重新巡检该 ASIN；连续失败时检查 MCP Token 与接口配额',
        at: String(last.at || last.day).slice(0, 16).replace('T', ' '),
        view: 'monitor', dedupeKey: 'inspect_fail|' + last.asin + '|' + last.site + '|' + last.day
      });
    }

    /* 3.2 价格异动：与上一次有采集的日期比，涨跌超过 8% 才提示（正常促销幅度不误报） */
    if (prev && prev.price !== null && last.price !== null && prev.price > 0) {
      const pct = (last.price - prev.price) / prev.price;
      if (Math.abs(pct) >= 0.08) {
        inspectRisks.push({
          rule: 'inspect_price', ruleName: '价格异动（巡检发现）', level: Math.abs(pct) >= 0.2 ? 'P1' : 'P2',
          asin: last.asin,
          text: name + ' 价格由 ¥' + Number(prev.price).toLocaleString('zh-CN') + ' 变为 ¥' +
            Number(last.price).toLocaleString('zh-CN') + '（' + (pct > 0 ? '涨' : '降') +
            Math.abs(pct * 100).toFixed(1) + '%，' + prev.day + ' → ' + last.day + '）',
          advice: pct > 0 ? '确认是否误调价或友商提价带动机；涨价后盯紧转化与 Buy Box'
            : '确认是否活动价导致；若长期低价需复核毛利',
          at: String(last.at || last.day).slice(0, 16).replace('T', ' '),
          view: 'monitor', dedupeKey: 'inspect_price|' + last.asin + '|' + last.site + '|' + last.day
        });
      }
    }

    /* 3.3 活动结束：上次有促销、这次没有 —— 活动可能提前掉了（这是最容易亏钱的一种） */
    if (prev && prev.hasPromo && !last.hasPromo) {
      inspectRisks.push({
        rule: 'inspect_promo', ruleName: '促销活动已结束', level: 'P2',
        asin: last.asin,
        text: name + ' 的活动「' + (prev.promoText || '促销') + '」在 ' + last.day + ' 的巡检中已不再出现',
        advice: '核对是否为计划内结束；若计划仍在生效，说明活动提前掉线，需要立即重新提交',
        at: String(last.at || last.day).slice(0, 16).replace('T', ' '),
        view: 'monitor', dedupeKey: 'inspect_promo|' + last.asin + '|' + last.site + '|' + last.day
      });
    }

    /* 3.4 排名下滑：BSR 名次比上次变差 30% 以上（BSR 波动大，用比例阈值而不是名次差） */
    if (prev && prev.bsr !== null && last.bsr !== null && prev.bsr > 0) {
      const worse = (last.bsr - prev.bsr) / prev.bsr;
      if (worse >= 0.3) {
        inspectRisks.push({
          rule: 'inspect_bsr', ruleName: 'BSR 排名明显下滑', level: worse >= 0.6 ? 'P1' : 'P3',
          asin: last.asin,
          text: name + ' BSR 由 #' + prev.bsr + ' 掉到 #' + last.bsr + '（下滑 ' + Math.round(worse * 100) + '%）',
          advice: '检查销量、库存与广告位：排名下滑通常先由断货或广告曝光减少引起',
          at: String(last.at || last.day).slice(0, 16).replace('T', ' '),
          view: 'monitor', dedupeKey: 'inspect_bsr|' + last.asin + '|' + last.site + '|' + last.day
        });
      }
    }
  });

  /* 经营类风险（来自日度经营档案：库存 / 转化率 / 广告 ACoS / 目标进度）
   * 这四条原来标「未接入」——当 asinDaily 带上经营字段（orders/sales/adSpend/adSales/stockDays/cvr）时，
   * 按同一份数据算出对应风险，接入前不会出现。 */
  const bizRisks = [];
  const bizByAsin = {};
  arr(s.asinDaily).filter(function (d) { return inScope(d, ctx); }).forEach(function (d) {
    const k = d.asin + '|' + d.site;
    if (!bizByAsin[k]) bizByAsin[k] = [];
    bizByAsin[k].push(d);
  });
  Object.keys(bizByAsin).forEach(function (k) {
    const list = bizByAsin[k].slice().sort(function (a, b) { return String(a.day).localeCompare(String(b.day)); });
    const last = list[list.length - 1];
    const prev = list.length > 1 ? list[list.length - 2] : null;
    const nm = last.title || last.asin;
    /* 3.5 库存不足：可售天数 <= 21 天（断货风险），<= 15 天升 P1 */
    if (last.stockDays !== null && last.stockDays !== undefined && last.stockDays <= 21) {
      bizRisks.push({
        rule: 'stock', ruleName: '库存不足', level: last.stockDays <= 15 ? 'P1' : 'P2',
        asin: last.asin,
        text: nm + ' FBA 可售库存仅够 ' + last.stockDays + ' 天（库存 ' + (last.fbaStock || 0) + ' 件），已进入断货风险区',
        advice: '尽快安排补货或在途确认；同时降低广告预算避免断货前多花',
        at: String(last.at || last.day).slice(0, 16).replace('T', ' '),
        view: 'monitor', dedupeKey: 'stock|' + last.asin + '|' + last.site
      });
    }
    /* 3.6 广告 ACoS 超标：ACoS > 30%（按当天广告花费/广告销售额算） */
    const adAcos = (last.adSpend > 0 && last.adSales > 0) ? last.adSpend / last.adSales : null;
    if (adAcos !== null && adAcos > 0.30) {
      bizRisks.push({
        rule: 'ads_acos', ruleName: '广告 ACoS 超标', level: adAcos >= 0.40 ? 'P1' : 'P2',
        asin: last.asin,
        text: nm + ' 广告 ACoS ' + (adAcos * 100).toFixed(1) + '%（花费 ¥' + Math.round(last.adSpend) + ' / 广告销售额 ¥' + Math.round(last.adSales) + '），超过 30% 阈值',
        advice: '检查高花费低转化关键词，降低竞价或加否定词；确认是否活动期拉高',
        at: String(last.at || last.day).slice(0, 16).replace('T', ' '),
        view: 'keyword-monitor', dedupeKey: 'ads_acos|' + last.asin + '|' + last.site
      });
    }
    /* 3.7 Listing 转化下降：当日转化率比前一天下降 25% 以上（且前一天有足够样本） */
    if (prev && prev.cvr !== null && last.cvr !== null && prev.cvr > 0 && prev.sessions >= 50) {
      const dropCvr = (prev.cvr - last.cvr) / prev.cvr;
      if (dropCvr >= 0.25) {
        bizRisks.push({
          rule: 'listing_cvr', ruleName: 'Listing 转化下降', level: dropCvr >= 0.4 ? 'P1' : 'P2',
          asin: last.asin,
          text: nm + ' 转化率从 ' + (prev.cvr * 100).toFixed(1) + '% 降到 ' + (last.cvr * 100).toFixed(1) + '%（' + prev.day + ' → ' + last.day + '），下降 ' + Math.round(dropCvr * 100) + '%',
          advice: '检查主图/价格/评分/库存是否变化（断货或改价都会拉低转化）',
          at: String(last.at || last.day).slice(0, 16).replace('T', ' '),
          view: 'listing', dedupeKey: 'listing_cvr|' + last.asin + '|' + last.site + '|' + last.day
        });
      }
    }
  });

  /* 3.8 销售目标落后：本月完成率比时间进度低 10 个百分点以上 */
  (function () {
    const g = buildGoalProgress(s, ctx);
    if (g.target && g.rate !== null && g.timePct - g.rate >= 10) {
      bizRisks.push({
        rule: 'goal_lag', ruleName: '销售目标落后', level: (g.timePct - g.rate) >= 20 ? 'P1' : 'P2',
        asin: '',
        text: '本月目标完成率 ' + g.rate + '%，比时间进度 ' + g.timePct + '% 落后 ' + Math.round((g.timePct - g.rate) * 10) / 10 + ' 个百分点（已完成 ¥' + (g.actual || 0).toLocaleString('zh-CN') + ' / 目标 ¥' + g.target.toLocaleString('zh-CN') + '）',
        advice: '确认进度落后的产品，加推活动或调整广告预算；如目标本身不合理可与负责人确认调整',
        at: U.now().slice(0, 16).replace('T', ' '),
        view: 'goals', dedupeKey: 'goal_lag|' + (g.month || '')
      });
    }
  })();

  /* 给每条风险补「该做什么」——这是待办与今日重点要展示的动作，不是重复的说明 */
  const TODO_TEXT = {
    kw_rank: '核查排名下滑原因：广告位、库存、近期 Listing 变更',
    price: '核对定价与促销，确认是否需要调整',
    inspect_fail: '重新巡检该 ASIN，确认是接口问题还是商品真的取不到数据',
    inspect_price: '核对该次变价是手动调价、活动价还是友商带动的被动调价',
    inspect_promo: '确认活动是否提前掉线，需要就重新提交',
    inspect_bsr: '查库存与广告曝光，判断排名下滑是否由断货引起',
    stock: '确认可售库存并安排补货；断货前先收广告预算',
    ads_acos: '检查高花费低转化关键词，降价或加否定词',
    listing_cvr: '检查主图/价格/评分是否有变动',
    goal_lag: '确认本月进度差，必要时加推或调整目标'
  };
  kwRisks.concat(priceRisks, inspectRisks, bizRisks).forEach(function (r) {
    r.todo = TODO_TEXT[r.rule] || ('处理' + r.ruleName);
  });

  /* 与已存事件合并：同一 dedupeKey 只保留一条，累加持续天数 */
  const stored = arr(s.riskEvents);
  const merged = [...kwRisks, ...priceRisks, ...inspectRisks, ...bizRisks].map(function (r) {
    const old = stored.filter(function (x) { return x.dedupeKey === r.dedupeKey; })
      .sort(function (a, b) { return String(b.lastSeenAt).localeCompare(String(a.lastSeenAt)); })[0];
    return Object.assign({}, r, {
      /* 稳定 ID：同一 dedupeKey 永远得到同一个 id，刷新页面不会产生新事件 */
      id: (old && old.id) || ('risk_' + hash(r.dedupeKey)),
      status: (old && old.status) || '待处理',
      owner: (old && old.owner) || '',
      firstSeenAt: (old && old.firstSeenAt) || r.at,
      lastSeenAt: r.at,
      days: old && old.firstSeenAt ? Math.max(1, daysBetween(old.firstSeenAt, r.at) + 1) : 1
    });
  });

  /* 有日度经营数据时，库存/转化/ACoS/目标 这四条规则自动变为「可算」（不再是缺数据） */
  const hasBizData = arr(s.asinDaily).some(function (d) {
    return (d.orders !== undefined || d.sales !== undefined || d.adSpend !== undefined || d.stockDays !== undefined) && inScope(d, ctx);
  });
  const BIZ_RULES = { stock: 1, listing_cvr: 1, ads_acos: 1, goal_lag: 1 };
  const ruleRows = RISK_RULES.map(function (m) {
    const hit = merged.filter(function (x) { return x.rule === m.key; });
    let av = m.available === null ? hit.length > 0 : m.available;
    if (BIZ_RULES[m.key] && hasBizData) av = true;
    return {
      key: m.key, name: m.name, level: m.level, view: m.view, source: m.source,
      available: av, why: av ? '' : m.why, count: hit.length
    };
  });

  return { rows: merged, rules: ruleRows };
}

/* ---------------- 今日重点 / 今日待办 ---------------- */
function buildFocus(s, risks, ctx) {
  const list = [];
  risks.rows.filter(function (r) { return r.status === '待处理'; })
    .sort(function (a, b) { return (a.level > b.level ? 1 : a.level < b.level ? -1 : 0); })
    .slice(0, 3).forEach(function (r) {
      list.push({
        id: r.id, title: r.text, todo: r.todo || r.text,
        ruleName: r.ruleName, days: r.days,
        from: '自动风险', level: r.level,
        asin: r.asin, view: r.view, action: '去处理'
      });
    });
  return {
    list: list,
    empty: list.length ? '' : '暂无需要优先处理的风险。',
    note: '由风险事件按等级自动挑出，最多 3 条；不是另一份待办清单。'
  };
}

/* ---------------- 我负责的 ASIN ---------------- */
function buildAsinTable(s, ctx, risks) {
  const owners = {};
  arr(s.asinOwners).forEach(function (o) { owners[o.asin] = o; });

  const rows = ctx.products.map(function (p) {
    const myRisks = risks.rows.filter(function (r) { return r.asin === p.asin; });
    const openR = myRisks.filter(function (r) { return r.status !== '已解决' && r.status !== '已忽略'; });
    const maxLevel = openR.some(function (r) { return r.level === 'P1'; }) ? 'P1'
      : openR.some(function (r) { return r.level === 'P2'; }) ? 'P2'
      : openR.length ? 'P3' : '';

    /* 价格趋势：competitorHistory 的价格在 data.price 里（不是顶层），
     * 同时兼顾快照表里 fields.price 的写法 */
    const priceOf = function (h) {
      const v = (h.data && h.data.price !== undefined) ? h.data.price
        : (h.fields && h.fields.price && h.fields.price.value !== undefined) ? h.fields.price.value
        : h.price;
      return num(v);
    };
    /* 趋势 = 历史快照序列；若产品档案有更新的采集价，追加到末尾并去掉过期的重复点 */
    const hist = arr(s.competitorHistory)
      .filter(function (h) { return h.asin === p.asin && priceOf(h) !== null; })
      .map(function (h) { return { at: String(h.collectedAt || h.date), price: priceOf(h) }; })
      .sort(function (a, b) { return a.at.localeCompare(b.at); });

    /* 取当前价：产品档案优先（它的采集时间更近，包含最新一次成功采集） */
    let curPrice = num(p.lastPrice);
    const lastHistAt = hist.length ? hist[hist.length - 1].at : '';
    const archAt = String(p.lastSuccessAt || '');
    if (curPrice !== null && archAt && archAt > lastHistAt) {
      hist.push({ at: archAt, price: curPrice });
    }
    if (curPrice === null && hist.length) curPrice = hist[hist.length - 1].price;
    /* 去重：相邻两天价格相同时只保留一个点，避免趋势被压平 */
    const dedup = [];
    hist.forEach(function (h) {
      if (!dedup.length || dedup[dedup.length - 1].price !== h.price) dedup.push(h);
    });
    let priceHist = (dedup.length >= 2 ? dedup : hist).slice(-7).map(function (h) { return h.price; });

    /* 巡检日度档案优先：这是自家 ASIN 每天真实采集的价格序列，
       比竞品历史更贴近「我负责的 ASIN」这张表要回答的问题。
       有新数据就覆盖，没有就沿用上面的竞品历史，不混着凑。 */
    const myDaily = arr(s.asinDaily).filter(function (x) {
      return x.asin === p.asin && (!x.site || x.site === p.site) && x.price !== null && x.price !== undefined;
    }).sort(function (a, b) { return String(a.day).localeCompare(String(b.day)); });
    const lastDaily = myDaily.length ? myDaily[myDaily.length - 1] : null;
    if (myDaily.length >= 2) {
      const seen = {};
      priceHist = myDaily.filter(function (x) {
        const k = x.price;
        if (seen[k]) return false; seen[k] = true; return true;
      }).slice(-7).map(function (x) { return x.price; });
    }
    if (lastDaily && lastDaily.price !== null) curPrice = lastDaily.price;

    /* 经营指标：从 asinDaily 当前时间范围内的日度档案聚合（销售额/订单量/广告/库存/转化） */
    const bizRows = arr(s.asinDaily).filter(function (x) {
      return x.asin === p.asin && (!x.site || x.site === p.site) && x.day >= ctx.from && x.day <= ctx.to;
    });
    const bizSum = function (k) { return bizRows.reduce(function (a, x) { return a + (num(x[k]) || 0); }, 0); };
    const hasBiz = bizRows.some(function (x) { return x.orders !== undefined || x.sales !== undefined; });
    const rOrders = hasBiz ? bizSum('orders') : null;
    const rSales = hasBiz ? bizSum('sales') : null;
    const rAdSpend = hasBiz ? bizSum('adSpend') : 0;
    const rAdSales = hasBiz ? bizSum('adSales') : 0;
    const rAcos = (rAdSpend > 0 && rAdSales > 0) ? Math.round(rAdSpend / rAdSales * 1000) / 10 : null;
    const rSess = hasBiz ? bizSum('sessions') : 0;
    const rCvr = (rSess > 0 && rOrders !== null) ? Math.round(rOrders / rSess * 10000) / 100 : null;
    const latestBiz = bizRows.slice().sort(function (a, b) { return String(a.day).localeCompare(String(b.day)); }).pop();
    const rStockDays = latestBiz && latestBiz.stockDays !== undefined ? latestBiz.stockDays : null;
    /* 单 ASIN 目标完成率：本月产品级目标 vs 本月日度 sales */
    const gMonth = ctx.to.slice(0, 7);
    const pg = arr(s.salesGoals).find(function (g) { return g.level === 'product' && g.asin === p.asin && g.month === gMonth; });
    const mStart = gMonth + '-01';
    const mSales = arr(s.asinDaily).filter(function (x) { return x.asin === p.asin && x.day >= mStart && x.day <= ctx.to; }).reduce(function (a, x) { return a + (num(x.sales) || 0); }, 0);
    const rGoalRate = (pg && num(pg.amount) > 0 && mSales > 0) ? Math.round(mSales / num(pg.amount) * 1000) / 10 : null;

    return {
      id: p.id, asin: p.asin, sku: p.sku || '', site: p.site, siteName: siteName(p.site),
      name: (p.titleSnapshot || p.name || '').slice(0, 46) || '（未采集标题）',
      image: p.image || '',
      owner: (owners[p.asin] && owners[p.asin].owner) || p.owner || '',
      price: curPrice,
      bsr: lastDaily && lastDaily.bsr !== null ? lastDaily.bsr : num(p.lastBsr),
      stars: lastDaily && lastDaily.stars !== null ? lastDaily.stars : num(p.lastStars),
      ratings: lastDaily && lastDaily.ratings !== null ? lastDaily.ratings : num(p.lastRatings),
      priceTrend: priceHist,
      /* 巡检带来的「今天这个商品是什么状态」：活动、券、折扣、到手价、采集时间 */
      promotion: lastDaily ? {
        day: lastDaily.day, hasPromo: !!lastDaily.hasPromo, text: lastDaily.promoText || '',
        coupon: arr(lastDaily.coupon), deal: lastDaily.deal,
        discountPct: lastDaily.discountPct, toHand: lastDaily.toHand,
        toHandNote: lastDaily.toHandNote || '', listPrice: lastDaily.listPrice
      } : null,
      lastInspectAt: lastDaily ? lastDaily.at : (p.lastSuccessAt || null),
      /* 经营数据：有日度档案的经营字段时给值，没有则留空（不编） */
      orders: hasBiz ? Math.round(rOrders) : null,
      sales: hasBiz ? Math.round(rSales) : null,
      cvr: rCvr, acos: rAcos, stockDays: rStockDays, goalRate: rGoalRate,
      riskLevel: maxLevel, riskCount: openR.length,
      riskText: openR.length ? openR[0].ruleName : '正常',
      available: { orders: hasBiz, sales: hasBiz, cvr: rCvr !== null, acos: rAcos !== null, stockDays: rStockDays !== null, goalRate: rGoalRate !== null },
      why: hasBiz ? '' : '订单/销量/转化/ACoS/库存天数需要 SP-API、Ads API 与库存报表'
    };
  });

  return {
    rows: rows,
    total: rows.length,
    note: '价格、BSR、评分、排名来自真实采集；订单/ACoS/库存天数在接入经营数据（订单报表 / 广告 / 库存）后自动出现，未接入时留空，不做填充。'
  };
}

/* ---------------- 活动日历 ---------------- */
function buildAgenda(s, ctx) {
  const promos = arr(s.monitorPromotionHistory).filter(function (x) {
    return x.at || x.startAt;
  }).sort(function (a, b) { return String(b.at || b.startAt).localeCompare(String(a.at || a.startAt)); });

  /* 促销历史里真实存在的字段：deal 价、到手价、Coupon 文案、会员价
   * 同一天同一 ASIN 的多次采集只保留最后一条，避免同一活动重复占满 5 个名额 */
  const seenDay = {};
  const dedupPromos = [];
  promos.forEach(function (x) {
    const key = String(x.at || x.startAt || '').slice(0, 10) + '|' + (x.asin || '');
    if (seenDay[key]) return;
    seenDay[key] = true;
    dedupPromos.push(x);
  });
  const items = dedupPromos.slice(0, 5).map(function (x) {
    const parts = [];
    if (x.toHand) parts.push('到手价 ¥' + Number(x.toHand).toLocaleString('zh-CN'));
    if (x.deal && String(x.deal) !== String(x.toHand)) parts.push('活动价 ¥' + Number(x.deal).toLocaleString('zh-CN'));
    if (x.couponText) parts.push('Coupon ' + x.couponText);
    if (x.memberPrice) parts.push('会员价 ¥' + Number(x.memberPrice).toLocaleString('zh-CN'));
    let title = '价格快照';
    if (x.couponText) title = 'Coupon 变化';
    else if (x.deal && x.toHand && Number(x.deal) !== Number(x.toHand)) title = '活动价变化';
    else if (x.deal) title = 'Deal 价采集';
    return {
      at: String(x.at || x.startAt || '').slice(0, 16).replace('T', ' '),
      title: x.label || title,
      sub: [x.asin, x.site].filter(Boolean).join(' · ') + (parts.length ? ' · ' + parts.join(' · ') : ''),
      /* 采集到的只是当时的到手价，是否仍在生效需重新核对 */
      state: x.state || '已采集',
      confirmed: !!x.confirmed
    };
  });

  /* 巡检日度档案里的活动记录：与竞品监控同源合并，按天去重后按时间倒序。
     以前只读 monitorPromotionHistory，自家 ASIN 巡检出来的活动根本进不到这里。 */
  const fromInspect = arr(s.asinDaily).filter(function (d) {
    return d.hasPromo && inScope(d, ctx);
  }).sort(function (a, b) { return String(b.at || b.day).localeCompare(String(a.at || a.day)); })
    .slice(0, 8).map(function (d) {
      const parts = [];
      if (d.deal) parts.push('活动 ' + String(d.deal).slice(0, 24));
      if (arr(d.coupon).length) parts.push('券 ' + arr(d.coupon).join('、'));
      if (d.memberPrice) parts.push('会员价 ¥' + Number(d.memberPrice).toLocaleString('zh-CN'));
      if (d.discountPct) parts.push('折扣 ' + d.discountPct + '%');
      return {
        at: String(d.at || d.day).slice(0, 16).replace('T', ' '),
        day: d.day,
        title: d.deal ? 'Deal 活动' : (arr(d.coupon).length ? 'Coupon 活动' : '会员折扣'),
        sub: [d.asin, d.site].filter(Boolean).join(' · ') + (parts.length ? ' · ' + parts.join(' · ') : ''),
        state: d.day === today() ? '今日在架' : '已采集',
        confirmed: false,
        asin: d.asin, site: d.site, from: 'inspect'
      };
    })
    .filter(function (x) { return x.sub.replace(/\s/g, '').length > 12; });

  /* 两路合并：按 ASIN + 天 去重，巡检记录优先（它带站点与折扣，信息更全） */
  const mergedMap = {};
  fromInspect.concat(items.map(function (x) {
    return Object.assign({}, x, { from: 'competitor' });
  })).forEach(function (x) {
    const key = String(x.at || '').slice(0, 10) + '|' + (x.asin || x.sub.split('·')[0].trim());
    if (!mergedMap[key]) mergedMap[key] = x;
  });
  const merged = Object.keys(mergedMap).map(function (k) { return mergedMap[k]; })
    .sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); })
    .slice(0, 8);

  return {
    items: merged,
    promoCount: merged.length,
    note: '这里展示的是巡检采集到的活动状态记录，和推送到飞书的是同一份数据；「计划上线」与「实际生效」是两件事，未确认的会标注待核对。'
  };
}

/* ---------------- 主入口 ---------------- */
function dashboard(p) {
  p = p || {};
  const s = store.load();
  const ctx = buildContext(p);
  const sync = buildSync(s, ctx);
  /* 风险只算一次：同一 ASIN 同一规则必须复用同一条事件，不能每次生成新 ID */
  const risks = buildRisks(s, ctx);
  const kpis = buildKpis(s, ctx, sync, risks);
  const goal = buildGoalProgress(s, ctx);
  const focus = buildFocus(s, risks, ctx);
  const asins = buildAsinTable(s, ctx, risks);
  const agenda = buildAgenda(s, ctx);
  /* 是否有经营数据（日度档案带 orders/sales/adSpend）：决定就绪卡片与规则是否已接通 */
  const hasBiz = arr(s.asinDaily).some(function (d) { return inScope(d, ctx) && (d.orders !== undefined || d.sales !== undefined || d.adSpend !== undefined); });

  return {
    ok: true,
    generatedAt: U.now(),
    context: {
      site: ctx.site, shop: ctx.shop, owner: ctx.owner, range: ctx.range,
      from: ctx.from, to: ctx.to, days: ctx.days,
      products: ctx.products.length,
      options: ctx.options
    },
    sync: sync,
    kpis: kpis,
    goal: goal,
    risks: { rows: risks.rows, rules: risks.rules },
    focus: focus,
    asins: asins,
    agenda: agenda,
    /* 数据完备度：告诉用户现在处于哪个阶段 */
    readiness: [
      { stage: 'P0', name: '商品档案 / 负责人 / 销售报表 / 目标管理', done: hasBiz,
        detail: hasBiz ? ('商品档案 ' + ctx.products.length + ' 个；销售日报、订单量、目标完成率已接通') : ('商品档案已有 ' + ctx.products.length + ' 个；销售报表与目标管理待接入') },
      { stage: 'P1', name: '库存 / 广告阈值 / 异常事件 / 任务中心', done: hasBiz,
        detail: hasBiz ? '风险事件引擎 + 库存/广告/转化/目标规则已接通（日度经营档案）' : '风险事件引擎已可用；库存与广告数据待接入' },
      { stage: 'P2', name: 'Listing / 关键词 / 评论 / 活动状态', done: false,
        detail: '关键词排名与活动记录已接入；Listing 转化与评论待接入' },
      { stage: 'P3', name: 'Agent 编排 / 推送 / 自动复盘', done: false,
        detail: 'Agent 对话与飞书/钉钉/企微推送已具备，待配置密钥' }
    ]
  };
}

/* 风险事件状态更新（确认 / 指派 / 关闭 / 忽略） */
function updateRisk(p) {
  p = p || {};
  if (!p.id) return { ok: false, error: '缺少风险事件 ID' };
  const s = store.load();
  s.riskEvents = arr(s.riskEvents);
  const ALLOW = ['待处理', '处理中', '已指派', '已解决', '已忽略'];
  const status = String(p.status || '');
  if (status && ALLOW.indexOf(status) < 0) return { ok: false, error: '状态无效：' + status };

  const idx = s.riskEvents.findIndex(function (x) { return x.id === p.id; });
  if (idx < 0) {
    /* 首次落库：把当前实时算出的事件快照存下来，后续才有持续天数 */
    if (!p.seed) return { ok: false, error: '找不到该风险事件' };
    const seed = p.seed || {};
    s.riskEvents.push(Object.assign({}, seed, {
      id: p.id, status: status || '处理中', owner: p.owner || '',
      firstSeenAt: seed.lastSeenAt || U.now(), updatedAt: U.now()
    }));
    store.save(s);
    return { ok: true, event: s.riskEvents[s.riskEvents.length - 1] };
  }
  const ev = s.riskEvents[idx];
  if (status) ev.status = status;
  if (p.owner !== undefined) ev.owner = String(p.owner || '');
  if (p.note !== undefined) ev.note = String(p.note || '');
  ev.updatedAt = U.now();
  store.save(s);
  return { ok: true, event: ev };
}

module.exports = { dashboard, updateRisk, RISK_RULES, siteName };
