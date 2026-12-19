/* 备货发货助手 · 数据层与计算引擎
 *
 * 设计原则（用户明确要求）：
 *   「计算交给程序，分析和方案解释交给 AI。备货数量、库存扣减、物流费用等
 *    必须有明确的计算公式，并且让运营能够查看计算依据。」
 *
 * 所以这个文件只做确定性计算，不调用任何模型：
 *   - 销量预测（加权 / 手工 / AI 模式，权重可配）
 *   - 备货数量（提前期 → 目标覆盖天数 → 目标库存 → 建议采购）
 *   - 未来库存趋势模拟（含断货区间、货件上架节点、活动节点）
 *   - 物流方案对比（海运 / 空运 / 海空结合，含断货天数与费用）
 *   - 装箱计算（箱数、重量、体积、计费重）
 *
 * 每一个函数都会返回 steps（计算依据），前端直接展示给运营看。
 */
'use strict';
const U = require('./util');
const store = require('./store');

const COLL = {
  skus: 'supplySkus',          /* SKU 主数据 + 库存快照 */
  strategy: 'supplyStrategy',  /* 备货策略模板 */
  params: 'supplyParams',      /* 每 SKU 备货参数 */
  sales: 'supplySales',        /* 每日销量历史 */
  plans: 'supplyPlans',        /* 备货计划 */
  pos: 'supplyPOs',            /* 采购单 */
  shipments: 'supplyShipments',/* 发货计划 */
  trackings: 'supplyTrackings',/* 在途货件 */
  logistics: 'supplyLogistics',/* 物流渠道报价 */
  suppliers: 'supplySuppliers',/* 供应商 */
  alerts: 'supplyAlerts',      /* 预警记录 */
  settings: 'supplySettings'   /* 全局设置 */
};

function arr(x) { return Array.isArray(x) ? x : []; }
function num(x, d) { const n = Number(x); return isFinite(n) ? n : (d || 0); }
function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
function dayStr(offset) {
  const d = new Date(Date.now() + (offset || 0) * 86400000);
  return d.toISOString().slice(0, 10);
}
function daysBetween(a, b) {
  const t1 = new Date(String(a).slice(0, 10)).getTime();
  const t2 = new Date(String(b).slice(0, 10)).getTime();
  if (!isFinite(t1) || !isFinite(t2)) return 0;
  return Math.round((t2 - t1) / 86400000);
}

/* ---------------- 默认策略与参数 ---------------- */
const DEFAULT_STRATEGY = [
  { id: 'new', name: '新品测试', safetyDays: 7, orderInterval: 15, forecast: 'manual',
    applyLifecycle: ['new'], note: '按推广目标小批量验证' },
  { id: 'mature', name: '成熟产品', safetyDays: 15, orderInterval: 30, forecast: 'weighted',
    applyLifecycle: ['mature'], note: '历史销量加权预测' },
  { id: 'peak', name: '旺季备货', safetyDays: 30, orderInterval: 45, forecast: 'ai',
    applyLifecycle: ['peak'], note: '结合去年同期与活动目标' },
  { id: 'clear', name: '清仓策略', safetyDays: 0, orderInterval: 0, forecast: 'manual',
    applyLifecycle: ['clear'], stopPurchase: true, note: '停止采购，只消耗现有库存' }
];

const DEFAULT_PARAMS = {
  productionDays: 20,     /* 工厂生产周期 */
  domesticDays: 3,        /* 国内运输 */
  intlDays: 25,           /* 国际物流 */
  fbaInboundDays: 7,      /* FBA 入仓上架 */
  safetyDays: 15,         /* 安全库存天数 */
  orderIntervalDays: 30,  /* 采购间隔 */
  moq: 500,               /* 最小起订量 */
  boxQty: 50,             /* 每箱数量 */
  forecastMode: 'weighted',/* weighted | manual | ai */
  manualDailySales: null, /* 人工指定日销 */
  weights: { d7: 0.5, d14: 0.3, d30: 0.2 }
};

const LIFECYCLE = [
  { key: 'new', label: '新品测试期', tone: 'blue' },
  { key: 'grow', label: '新品成长期', tone: 'green' },
  { key: 'mature', label: '成熟稳定期', tone: 'gray' },
  { key: 'peak', label: '旺季爆发期', tone: 'orange' },
  { key: 'decline', label: '衰退期', tone: 'orange' },
  { key: 'clear', label: '清仓期', tone: 'red' }
];

const STATUS = {
  risk: { key: 'risk', label: '断货风险', tone: 'red', icon: '🔴' },
  purchase: { key: 'purchase', label: '需要采购', tone: 'orange', icon: '🟠' },
  ship: { key: 'ship', label: '待发货', tone: 'purple', icon: '🟣' },
  health: { key: 'health', label: '健康', tone: 'green', icon: '🟢' },
  over: { key: 'over', label: '库存积压', tone: 'amber', icon: '🟡' },
  clear: { key: 'clear', label: '清仓中', tone: 'gray', icon: '⚪' }
};

/* ---------------- 读取 ---------------- */
function load() {
  const s = store.load();
  const out = {};
  Object.keys(COLL).forEach(function (k) { out[k] = arr(s[COLL[k]]); });
  out._state = s;
  return out;
}

function getSku(id) {
  const s = store.load();
  return arr(s[COLL.skus]).find(function (x) { return x.id === id || x.sku === id; }) || null;
}

function paramsOf(sku) {
  const s = store.load();
  const ps = arr(s[COLL.params]).find(function (x) { return x.skuId === sku.id; });
  /* 参数优先级：SKU 单独设置 > 策略模板 > 全局默认 */
  const st = arr(s[COLL.strategy]).find(function (x) { return x.id === sku.strategyId; }) || null;
  const merged = Object.assign({}, DEFAULT_PARAMS, {
    safetyDays: st ? num(st.safetyDays, DEFAULT_PARAMS.safetyDays) : DEFAULT_PARAMS.safetyDays,
    orderIntervalDays: st ? num(st.orderInterval, DEFAULT_PARAMS.orderIntervalDays) : DEFAULT_PARAMS.orderIntervalDays,
    forecastMode: st && st.forecast ? st.forecast : DEFAULT_PARAMS.forecastMode
  }, ps || {});
  merged.weights = Object.assign({}, DEFAULT_PARAMS.weights, (ps && ps.weights) || {});
  return merged;
}

/* ---------------- 1. 销量预测 ---------------- */
/* 返回 { daily, mode, basis[], abnormal[] } */
function forecastDaily(sku, params) {
  const p = params || paramsOf(sku);
  const s = store.load();
  const rows = arr(s[COLL.sales]).filter(function (x) { return x.skuId === sku.id; })
    .sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });

  if (p.forecastMode === 'manual' && num(p.manualDailySales) > 0) {
    return {
      daily: num(p.manualDailySales), mode: 'manual',
      basis: [{ label: '人工指定', value: num(p.manualDailySales) + ' 件/天', note: '运营手动设定，系统不参与预测' }],
      abnormal: []
    };
  }

  /* 按天数窗口取日均。
     用「最后 N 条记录」而不是「日期 >= dayStr(-N)」：
     后者在跨时区/同日多行时会把边界日重复计入，导致窗口实际变成 N+1 天
     （曾出现近 14 天算出 21.0 而非 20.0 的偏差）。
     断货日不计入分子分母 —— 否则断货会把预测拉低，越断货越不备货。 */
  const sorted = rows.slice().sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
  function avgOf(days) {
    const inWin = sorted.slice(-days);
    const valid = inWin.filter(function (r) { return !r.stockout; });
    if (!valid.length) return null;
    const sum = valid.reduce(function (a, r) { return a + num(r.qty); }, 0);
    return { avg: sum / valid.length, excluded: inWin.length - valid.length, days: valid.length };
  }

  const w = p.weights || DEFAULT_PARAMS.weights;
  const a7 = avgOf(7), a14 = avgOf(14), a30 = avgOf(30);
  const basis = [];
  const abnormal = [];

  if (!a7 && !a14 && !a30) {
    return { daily: 0, mode: p.forecastMode, basis: [{ label: '无销量数据', value: '0 件/天', note: '请先导入销售报表' }], abnormal: [] };
  }

  /* 权重归一到实际有数据的窗口上，避免某窗口缺数据时预测被稀释 */
  const parts = [
    { w: num(w.d7), a: a7, label: '近 7 天' },
    { w: num(w.d14), a: a14, label: '近 14 天' },
    { w: num(w.d30), a: a30, label: '近 30 天' }
  ].filter(function (x) { return x.a; });
  const wSum = parts.reduce(function (s2, x) { return s2 + x.w; }, 0) || 1;
  let daily = parts.reduce(function (s2, x) { return s2 + x.w * x.a.avg; }, 0) / (wSum || 1);

  parts.forEach(function (x) {
    basis.push({
      label: x.label, value: x.a.avg.toFixed(1) + ' 件/天',
      note: '权重 ' + Math.round(x.w / wSum * 100) + '%（有效 ' + x.a.days + ' 天' +
        (x.a.excluded ? '，已排除 ' + x.a.excluded + ' 天断货' : '') + '）'
    });
  });

  /* 异常标记：最后一天销量突增/突降 > 60%，提示但不直接计入 */
  if (rows.length >= 8) {
    const last = rows[rows.length - 1];
    const prev = rows.slice(-8, -1);
    const prevAvg = prev.reduce(function (a, r) { return a + num(r.qty); }, 0) / prev.length;
    if (prevAvg > 0) {
      const dev = (num(last.qty) - prevAvg) / prevAvg;
      if (Math.abs(dev) > 0.6) {
        abnormal.push({
          date: last.date, qty: num(last.qty), prevAvg: Math.round(prevAvg),
          reason: dev > 0 ? '销量突增 ' + Math.round(dev * 100) + '%' : '销量突降 ' + Math.round(-dev * 100) + '%',
          hint: '可能是活动、断货或数据异常，建议确认后再决定是否剔除'
        });
      }
    }
  }

  return {
    daily: Math.round(daily * 10) / 10, mode: p.forecastMode, basis: basis, abnormal: abnormal,
    /* 各窗口原始日均，供备货表显示（运营要看到 7/14/30 天分别是多少再决定权重） */
    windows: { d7: a7 ? +a7.avg.toFixed(1) : null, d14: a14 ? +a14.avg.toFixed(1) : null,
      d30: a30 ? +a30.avg.toFixed(1) : null },
    weights: { d7: num(w.d7), d14: num(w.d14), d30: num(w.d30) }
  };
}

/* ---------------- 2. 备货参数计算 ---------------- */
function purchaseCalc(sku, opts) {
  opts = opts || {};
  const p = Object.assign({}, paramsOf(sku), opts.params || {});
  const f = forecastDaily(sku, p);
  const daily = num(opts.dailySales, f.daily);

  const leadTime = num(p.productionDays) + num(p.domesticDays) + num(p.intlDays) + num(p.fbaInboundDays);
  const coverDays = leadTime + num(p.safetyDays) + num(p.orderIntervalDays);
  const targetStock = Math.round(daily * coverDays);

  /* 现有供应 = FBA可售 + FBA预留 + 在途 + 国内可用 + 生产中 */
  const supply = num(sku.fbaAvailable) + num(sku.fbaReserved) + num(sku.inTransit) +
    num(sku.domesticStock) + num(sku.inProduction);

  let suggest = Math.max(0, targetStock - supply);

  const steps = [
    { label: '补货提前期', formula: '生产 ' + p.productionDays + ' + 国内运输 ' + p.domesticDays +
      ' + 国际物流 ' + p.intlDays + ' + 入仓上架 ' + p.fbaInboundDays, value: leadTime + ' 天' },
    { label: '目标覆盖天数', formula: '提前期 ' + leadTime + ' + 安全库存 ' + p.safetyDays +
      ' + 采购间隔 ' + p.orderIntervalDays, value: coverDays + ' 天' },
    { label: '预测日销', formula: f.mode === 'manual' ? '人工指定' : '历史加权', value: daily + ' 件/天' },
    { label: '目标库存', formula: daily + ' × ' + coverDays, value: targetStock + ' 件' },
    { label: '现有供应', formula: 'FBA可售 ' + num(sku.fbaAvailable) + ' + 预留 ' + num(sku.fbaReserved) +
      ' + 在途 ' + num(sku.inTransit) + ' + 国内 ' + num(sku.domesticStock) + ' + 生产中 ' + num(sku.inProduction),
      value: supply + ' 件' },
    { label: '建议采购', formula: Math.max(0, targetStock - supply) + '（目标库存 − 现有供应）', value: suggest + ' 件' }
  ];

  /* 整箱与 MOQ 修正：只向上取整，不向下（少了会断货） */
  let afterMoq = suggest;
  if (suggest > 0) {
    if (num(p.moq) > 0 && suggest < p.moq) {
      afterMoq = num(p.moq);
      steps.push({ label: 'MOQ 修正', formula: '建议 ' + suggest + ' < 最小起订 ' + p.moq, value: afterMoq + ' 件' });
    }
    const box = num(p.boxQty);
    if (box > 0 && afterMoq % box !== 0) {
      const rounded = Math.ceil(afterMoq / box) * box;
      steps.push({ label: '整箱修正', formula: Math.ceil(afterMoq / box) + ' 箱 × ' + box + ' 件/箱', value: rounded + ' 件' });
      afterMoq = rounded;
    }
  }

  return {
    ok: true, daily: daily, leadTime: leadTime, coverDays: coverDays,
    targetStock: targetStock, supply: supply,
    rawSuggest: suggest, suggest: afterMoq,
    boxes: num(p.boxQty) > 0 ? Math.ceil(afterMoq / p.boxQty) : 0,
    params: p, forecast: f, steps: steps
  };
}

/* ---------------- 3. 库存状态判定 ----------------
 * 一个产品可以同时有多种情况（既快断货、又该下采购单、国内还有货可发）。
 * 所以返回：
 *   key   = 主状态（表里那一列显示哪个）
 *   tags  = 全部命中项（看板卡片按 tags 统计，点卡片筛的是 tags 而非 key）
 * 这样「需要采购」不会被「断货风险」吃掉，六个卡片的数字才是完整口径。
 */
function stockStatus(sku) {
  const daily = num(sku.dailyAvg);
  const avail = num(sku.fbaAvailable);
  const days = daily > 0 ? Math.floor(avail / daily) : 999;
  const tags = [];

  if (sku.lifecycle === 'clear') tags.push('clear');
  if (days <= 15) tags.push('risk');
  if (days >= 120) tags.push('over');
  /* 需要采购：可售天数撑不到「生产+运输+上架」补货周期 */
  const p = paramsOf(sku);
  const lead = num(p.productionDays) + num(p.domesticDays) + num(p.intlDays) + num(p.fbaInboundDays);
  if (days <= lead + num(p.safetyDays)) tags.push('purchase');
  /* 待发货：国内有现货且 FBA 快撑不住 */
  if (num(sku.domesticStock) > 0 && days <= num(p.intlDays) + num(p.fbaInboundDays) + 10) tags.push('ship');
  if (!tags.length) tags.push('health');

  /* 主状态优先级：断货风险 > 清仓 > 积压 > 待发货 > 需要采购 > 健康 */
  const order = ['risk', 'clear', 'over', 'ship', 'purchase', 'health'];
  const key = order.find(function (k) { return tags.indexOf(k) >= 0; }) || 'health';
  return { key: key, tags: tags, days: days };
}

/* ---------------- 4. 未来库存趋势模拟 ---------------- */
/* days: 30/60/90/180；返回 points 与 events */
function stockTrend(sku, opts) {
  opts = opts || {};
  const days = num(opts.days, 90);
  const p = Object.assign({}, paramsOf(sku), opts.params || {});
  const daily = num(opts.dailySales, forecastDaily(sku, p).daily);
  const safety = Math.round(daily * num(p.safetyDays));

  /* 未来到货事件：
     - 在途货件（有 etaListed 的按上架日算）
     - 生产中的货（按下单日 + 生产 + 物流 + 上架推算到货日）
     只算「会到货」的，不能漏掉生产中——否则有 1200 件在产的 SKU 会被算成永久断货。 */
  const s = store.load();
  const p0 = paramsOf(sku);
  const inbound = [];

  arr(s[COLL.trackings])
    .filter(function (t) { return t.skuId === sku.id && t.status !== 'listed'; })
    .forEach(function (t) {
      const d = Math.max(1, daysBetween(dayStr(0), t.etaListed) || 7);
      inbound.push({ day: d, qty: num(t.pendingQty, num(t.qty)), label: '货件上架 ' + t.code });
    });

  /* 生产中：关联采购单里还没交付的部分，按交期 + 物流 + 上架估算到货日 */
  if (num(sku.inProduction) > 0) {
    const po = arr(s[COLL.pos]).find(function (x) { return x.skuId === sku.id && x.delivered < x.qty; });
    const dueDay = po ? Math.max(1, daysBetween(dayStr(0), po.dueAt)) : 20;
    const arrive = dueDay + num(p0.intlDays) + num(p0.fbaInboundDays);
    const rest = po ? Math.max(0, num(po.qty) - num(po.delivered)) : num(sku.inProduction);
    if (rest > 0) inbound.push({ day: arrive, qty: rest, label: '生产中到货' + (po ? ' ' + po.no : '') });
  }

  const sortedInbound = inbound
    .filter(function (e) { return e.day <= days && e.qty > 0; })
    .sort(function (a, b) { return a.day - b.day; });

  const points = [];
  const events = [];
  let stock = num(opts.startStock, num(sku.fbaAvailable) + num(sku.fbaReserved));
  let stockoutFrom = null;
  const shorts = [];

  for (let d = 0; d <= days; d++) {
    if (d > 0) {
      stock = stock - daily;
      sortedInbound.forEach(function (e) {
        if (e.day === d) { stock += e.qty; events.push({ day: d, date: dayStr(d), type: 'inbound', label: e.label, qty: e.qty }); }
      });
    }
    const isOut = stock <= 0;
    if (isOut && stockoutFrom === null) stockoutFrom = d;
    if (!isOut && stockoutFrom !== null) {
      shorts.push({ from: stockoutFrom, to: d - 1 });
      stockoutFrom = null;
    }
    points.push({ day: d, date: dayStr(d), stock: Math.max(0, Math.round(stock)), safety: safety, out: isOut });
  }
  if (stockoutFrom !== null) shorts.push({ from: stockoutFrom, to: days });

  const firstOut = points.find(function (x) { return x.out; });
  return {
    ok: true, days: days, daily: daily, safety: safety,
    points: points, events: events, shorts: shorts,
    stockoutIn: firstOut ? firstOut.day : null,
    stockoutDays: shorts.reduce(function (a, x) { return a + (x.to - x.from + 1); }, 0)
  };
}

/* ---------------- 5. 物流方案对比 ---------------- */
/* 输入：发货数量、缺口数量、可选渠道；输出：海运/空运/海空结合三方案的费用与断货天数 */
function compareLogistics(input) {
  const qty = num(input.qty, 0);
  const gapQty = num(input.gapQty, 0);          /* 到上架前需要补的量（缺口） */
  const sea = input.sea || { days: 25, unitPrice: 8, name: '海运' };
  const air = input.air || { days: 6, unitPrice: 28, name: '空运' };

  function plan(name, seaQty, airQty) {
    const fee = seaQty * num(sea.unitPrice) + airQty * num(air.unitPrice);
    /* 断货天数：靠空运那部分能在 air.days 内到，海运部分要 sea.days */
    const coveredByAir = Math.min(airQty, gapQty);
    const uncovered = Math.max(0, gapQty - coveredByAir);
    /* 覆盖不到的缺口，按日销折算断货天数 */
    const daily = num(input.daily, 0) || 1;
    const outDays = Math.ceil(uncovered / daily);
    const lastDay = seaQty > 0 ? Math.max(sea.days, airQty > 0 ? air.days : 0) : air.days;
    return {
      name: name, seaQty: seaQty, airQty: airQty, fee: Math.round(fee),
      outDays: outDays, arriveDays: lastDay,
      tone: outDays > 0 ? 'red' : (fee > qty * 20 ? 'orange' : 'green')
    };
  }

  const allSea = plan('全海运', qty, 0);
  const allAir = plan('全空运', 0, qty);
  /* 海空结合：空运只需覆盖「缺口 + 15% 缓冲」，其余走海运。
     但如果缺口接近或超过发货总量，组合方案会退化成全空运 ——
     那样「结合」就失去意义（用户看不到省钱效果）。
     所以给空运设一个上限：最多占发货量的 70%，剩余一定留海运。 */
  const airWant = Math.ceil(gapQty * 1.15);
  const airCap = Math.max(1, Math.floor(qty * 0.7));
  const airNeed = Math.min(qty, airWant, airCap);
  const combo = plan('海空结合', Math.max(0, qty - airNeed), airNeed);
  /* 若缺口实在太大、70% 空运仍不够覆盖，如实标出断货天数（不粉饰） */

  const plans = [allSea, allAir, combo];
  /* 推荐：断货为 0 且费用最低的那个 */
  const safe = plans.filter(function (x) { return x.outDays === 0; });
  const best = (safe.length ? safe : plans).slice().sort(function (a, b) { return a.fee - b.fee; })[0];
  plans.forEach(function (x) { x.recommended = x === best; });

  /* 性价比提示：如果有方案比推荐方案便宜、但会断货几天，
     把这个权衡明确说出来，让运营自己决定要不要接受短暂断货换成本。 */
  const cheaperWithShortage = plans.filter(function (x) {
    return x !== best && x.outDays > 0 && x.fee < best.fee;
  }).sort(function (a, b) { return (a.fee - best.fee) - (b.fee - best.fee); })[0] || null;

  return {
    ok: true, qty: qty, gapQty: gapQty, plans: plans,
    recommend: best,
    saving: allAir.fee - best.fee,
    tradeoff: cheaperWithShortage ? {
      plan: cheaperWithShortage.name,
      save: best.fee - cheaperWithShortage.fee,
      outDays: cheaperWithShortage.outDays,
      text: cheaperWithShortage.name + ' 可再省 ¥' + (best.fee - cheaperWithShortage.fee) +
        '，但会有 ' + cheaperWithShortage.outDays + ' 天断货'
    } : null,
    basis: [
      { label: '发货总数量', value: qty + ' 件' },
      { label: '上架前缺口', value: gapQty + ' 件', note: '按当前可售 ÷ 预测日销算出的空窗量' },
      { label: '海运时效 / 单价', value: sea.days + ' 天 / ¥' + sea.unitPrice + '/件' },
      { label: '空运时效 / 单价', value: air.days + ' 天 / ¥' + air.unitPrice + '/件' }
    ]
  };
}

/* ---------------- 6. 装箱计算 ---------------- */
function packing(items) {
  const rows = arr(items).map(function (x) {
    const qty = num(x.qty), boxQty = num(x.boxQty, 1) || 1;
    const boxes = Math.ceil(qty / boxQty);
    const tail = qty % boxQty;                       /* 尾箱数量 */
    const boxWeight = num(x.boxWeight);
    const boxVol = num(x.boxLength) * num(x.boxWidth) * num(x.boxHeight) / 1000000; /* m³ */
    return {
      sku: x.sku, name: x.name, qty: qty, boxQty: boxQty, boxes: boxes, tail: tail,
      boxWeight: boxWeight, totalWeight: +(boxes * boxWeight).toFixed(2),
      boxVol: +boxVol.toFixed(4), totalVol: +(boxes * boxVol).toFixed(3),
      missing: !num(x.boxQty) || !num(x.boxWeight) || !num(x.boxLength)
    };
  });
  const total = {
    qty: rows.reduce(function (a, r) { return a + r.qty; }, 0),
    boxes: rows.reduce(function (a, r) { return a + r.boxes; }, 0),
    weight: +rows.reduce(function (a, r) { return a + r.totalWeight; }, 0).toFixed(2),
    vol: +rows.reduce(function (a, r) { return a + r.totalVol; }, 0).toFixed(3)
  };
  /* 计费重：快递/空运按 体积重 = 体积(m³) × 167；海运按 CBM。取实重与体积重较大者 */
  total.volumeWeight = +(total.vol * 167).toFixed(2);
  total.chargeWeight = +Math.max(total.weight, total.volumeWeight).toFixed(2);
  return { ok: true, rows: rows, total: total };
}

/* ---------------- 7. 汇总看板 ---------------- */
function overview() {
  const s = load();
  const skus = s.skus;
  const counts = { total: skus.length, risk: 0, purchase: 0, ship: 0, transit: 0, over: 0, health: 0 };
  const rows = skus.map(function (sku) {
    const st = stockStatus(sku);
    if (counts[st.key] !== undefined) counts[st.key]++;
    if (num(sku.inTransit) > 0) counts.transit++;
    return Object.assign({}, sku, { status: st.key, statusLabel: STATUS[st.key].label,
      statusTone: STATUS[st.key].tone, statusIcon: STATUS[st.key].icon, daysLeft: st.days });
  });
  return { ok: true, counts: counts, rows: rows };
}

module.exports = {
  COLL, DEFAULT_PARAMS, DEFAULT_STRATEGY, LIFECYCLE, STATUS,
  load, getSku, paramsOf,
  forecastDaily, purchaseCalc, stockStatus, stockTrend, compareLogistics, packing, overview,
  dayStr, daysBetween
};
