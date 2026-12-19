/* 目标管理：年度 / 月度 / 产品维度
 *
 * 核心概念：
 *   1) 目标必须由人设定——Amazon 不会返回一个「目标金额」
 *   2) 三种维度分开存：年度目标、月度目标（可按站点/店铺）、产品目标（按 ASIN）
 *   3) 进度差 = 达成率 − 时间进度，负数表示落后，这是比"只看完成率"更有用的指标
 *   4) 实际销售额当前未接入（无 SP-API / 订单报表），所以 actual 一律为 null 并说明原因
 *   5) 支持非线性节奏：月度目标可拆到每日（大促日高、平日低），不强制日均
 *
 * 数据表（store 集合）：
 *   salesGoals       月度/产品目标  { id, level:'month'|'product', month, year, site, shop, asin, amount, createdAt, updatedAt }
 *   salesGoalsYear   年度目标      { id, year, site, amount, createdAt, updatedAt }
 *   salesGoalsDaily  每日节奏      { id, month, site, day, amount }
 *   salesGoalsLog    变更记录      { id, at, targetId, level, field, before, after, by, reason }
 */
'use strict';
const store = require('./store');
const U = require('./util');

function arr(x) { return Array.isArray(x) ? x : []; }
function num(x) { return (x === null || x === undefined || x === '') ? null : Number(x); }
function today() { return new Date().toISOString().slice(0, 10); }
function thisMonth() { return today().slice(0, 7); }
function thisYear() { return today().slice(0, 4); }

function daysInMonth(month) {
  const y = Number(String(month).slice(0, 4));
  const m = Number(String(month).slice(5, 7));
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
function daysPassedInMonth(month) {
  const cur = thisMonth();
  if (month < cur) return daysInMonth(month);
  if (month > cur) return 0;
  return new Date().getUTCDate();
}
function siteName(site) {
  const m = { US: '美国', JP: '日本', UK: '英国', DE: '德国', CA: '加拿大', FR: '法国', IT: '意大利', ES: '西班牙', MX: '墨西哥', AU: '澳洲' };
  return m[site] || site || '未填';
}

/* ---------------- 变更记录 ---------------- */
function logChange(s, entry) {
  s.salesGoalsLog = arr(s.salesGoalsLog);
  s.salesGoalsLog.unshift(Object.assign({ id: U.id('glog'), at: U.now() }, entry));
  if (s.salesGoalsLog.length > 500) s.salesGoalsLog = s.salesGoalsLog.slice(0, 500);
}

/* ---------------- 计算：达成率与进度差 ---------------- */
/* actual 目前恒为 null（销售额未接入）。这里保留完整算法，
 * 一旦接入销售数据，只要把 actual 传进来就能直接算出所有派生指标。 */
function calcProgress(target, actual, month) {
  const dim = daysInMonth(month);
  const passed = daysPassedInMonth(month);
  const timePct = dim > 0 ? Math.round(passed / dim * 1000) / 10 : 0;
  if (!target || target <= 0) {
    return { target: target || null, actual: actual, rate: null, timePct: timePct,
      gap: null, remaining: null, forecast: null, passed: passed, dim: dim, status: 'no_target' };
  }
  if (actual === null || actual === undefined) {
    return { target: target, actual: null, rate: null, timePct: timePct,
      gap: null, remaining: target, forecast: null, passed: passed, dim: dim, status: 'no_actual' };
  }
  const rate = Math.round(actual / target * 1000) / 10;
  const gap = Math.round((rate - timePct) * 10) / 10;
  /* 预计月底：按当前日均线性外推。大促等非线性节奏会偏，需人工判断 */
  const forecast = passed > 0 ? Math.round(actual / passed * dim) : null;
  return {
    target: target, actual: actual, rate: rate, timePct: timePct, gap: gap,
    remaining: Math.max(0, target - actual), forecast: forecast,
    passed: passed, dim: dim,
    status: gap < -5 ? 'behind' : gap > 5 ? 'ahead' : 'ontrack'
  };
}

/* ---------------- 年度概览 ---------------- */
function yearView(s, year, site) {
  const y = String(year || thisYear());
  const siteF = String(site || '');
  const yearGoals = arr(s.salesGoalsYear).filter(function (g) {
    return String(g.year) === y && (!siteF || (g.site || '') === siteF);
  });
  const yearTarget = yearGoals.reduce(function (a, g) { return a + (num(g.amount) || 0); }, 0);

  /* 12 个月的月度目标汇总 */
  const months = [];
  for (let m = 1; m <= 12; m++) {
    const mm = y + '-' + String(m).padStart(2, '0');
    const list = arr(s.salesGoals).filter(function (g) {
      return g.level === 'month' && g.month === mm && (!siteF || (g.site || '') === siteF);
    });
    const t = list.reduce(function (a, g) { return a + (num(g.amount) || 0); }, 0);
    months.push({
      month: mm, label: m + ' 月', target: t || null,
      actual: null, rate: null,
      isPast: mm < thisMonth(), isCurrent: mm === thisMonth()
    });
  }
  const monthSum = months.reduce(function (a, m) { return a + (m.target || 0); }, 0);

  return {
    year: y,
    target: yearTarget || null,
    monthSum: monthSum || null,
    /* 月度目标合计与年度目标的差额：正数=还剩没分配 */
    unassigned: yearTarget > 0 ? yearTarget - monthSum : null,
    consistency: yearTarget > 0 && monthSum > 0
      ? (Math.abs(yearTarget - monthSum) <= yearTarget * 0.01 ? 'ok' : 'mismatch')
      : 'unknown',
    months: months,
    goals: yearGoals.map(function (g) {
      return { id: g.id, year: g.year, site: g.site || '', amount: num(g.amount) || 0 };
    }),
    /* 年度进度：按已过天数算时间进度 */
    timePct: (function () {
      const start = new Date(y + '-01-01T00:00:00Z').getTime();
      const end = new Date(y + '-12-31T00:00:00Z').getTime();
      const now = Date.now();
      if (now <= start) return 0;
      if (now >= end) return 100;
      return Math.round((now - start) / (end - start) * 1000) / 10;
    })()
  };
}

/* ---------------- 月度视图 ---------------- */
function monthView(s, month, site, shop) {
  const mm = String(month || thisMonth());
  const siteF = String(site || '');
  const shopF = String(shop || '');

  const goals = arr(s.salesGoals).filter(function (g) {
    return g.level === 'month' && g.month === mm &&
      (!siteF || (g.site || '') === siteF) && (!shopF || (g.shop || '') === shopF);
  });
  const target = goals.reduce(function (a, g) { return a + (num(g.amount) || 0); }, 0);

  /* 产品目标（拆解） */
  const prodGoals = arr(s.salesGoals).filter(function (g) {
    return g.level === 'product' && g.month === mm &&
      (!siteF || (g.site || '') === siteF);
  });
  const prodSum = prodGoals.reduce(function (a, g) { return a + (num(g.amount) || 0); }, 0);

  const products = arr(s.products).filter(function (p) {
    if (siteF && p.site !== siteF) return false;
    return true;
  });

  const breakdown = products.map(function (p) {
    const g = prodGoals.filter(function (x) { return x.asin === p.asin; })[0];
    const t = g ? (num(g.amount) || 0) : 0;
    return {
      asin: p.asin, sku: p.sku || '', site: p.site, siteName: siteName(p.site),
      label: (p.titleSnapshot || p.name || p.asin).slice(0, 40),
      targetId: g ? g.id : null,
      target: t || null,
      actual: null, rate: null,
      /* 未分配目标的 ASIN 单独标出来，避免「看起来都拆完了」 */
      assigned: !!g
    };
  }).sort(function (a, b) { return (b.target || 0) - (a.target || 0); });

  /* 每日节奏：有自定义就展示，否则说明是均摊 */
  const daily = arr(s.salesGoalsDaily).filter(function (x) { return x.month === mm && (!siteF || (x.site || '') === siteF); })
    .sort(function (a, b) { return a.day - b.day; });
  const dim = daysInMonth(mm);
  const dailyPlan = [];
  if (daily.length) {
    for (let d = 1; d <= dim; d++) {
      const hit = daily.filter(function (x) { return Number(x.day) === d; })[0];
      dailyPlan.push({ day: d, amount: hit ? (num(hit.amount) || 0) : 0, custom: !!hit });
    }
  } else if (target > 0) {
    /* 没有自定义节奏时按日均均摊，并明确标注这是均摊值 */
    const avg = target / dim;
    for (let d = 1; d <= dim; d++) dailyPlan.push({ day: d, amount: Math.round(avg), custom: false });
  }

  const prog = calcProgress(target, null, mm);

  return {
    month: mm,
    hasCustomDaily: daily.length > 0,
    target: target || null,
    progress: prog,
    /* 目标拆解一致性：产品目标合计 vs 月度目标 */
    breakdownSum: prodSum || null,
    breakdownGap: target > 0 ? target - prodSum : null,
    breakdownStatus: target > 0
      ? (Math.abs(target - prodSum) <= target * 0.01 ? 'ok' : prodSum === 0 ? 'none' : 'mismatch')
      : 'unknown',
    breakdown: breakdown,
    unassignedCount: breakdown.filter(function (b) { return !b.assigned; }).length,
    dailyPlan: dailyPlan,
    goals: goals.map(function (g) {
      return { id: g.id, month: g.month, site: g.site || '', shop: g.shop || '', amount: num(g.amount) || 0 };
    })
  };
}

/* ---------------- 完整视图 ---------------- */
function view(p) {
  p = p || {};
  const s = store.load();
  const year = String(p.year || thisYear());
  const month = String(p.month || thisMonth());
  const site = String(p.site || '');
  const shop = String(p.shop || '');

  /* 站点选项来自真实产品档案 */
  const sites = {};
  arr(s.products).forEach(function (x) { if (x.site) sites[x.site] = (sites[x.site] || 0) + 1; });

  const months = [];
  const now = new Date();
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    months.push(d.toISOString().slice(0, 7));
  }

  return {
    ok: true,
    generatedAt: U.now(),
    filter: { year: year, month: month, site: site, shop: shop },
    options: {
      sites: Object.keys(sites).map(function (k) { return { key: k, name: siteName(k), count: sites[k] }; }),
      years: [String(Number(thisYear()) - 1), thisYear(), String(Number(thisYear()) + 1)],
      months: months
    },
    year: yearView(s, year, site),
    month: monthView(s, month, site, shop),
    log: arr(s.salesGoalsLog).slice(0, 30),
    /* 数据能力说明：目标可设，实际值待接入 */
    capability: {
      canSetGoal: true,
      canCalcActual: false,
      why: '实际销售额需要接入 Amazon SP-API 或导入订单报表；现在可以设目标、看时间进度与拆解一致性，达成率要等销售数据接入后才有值。',
      nextStep: '接入销售数据后，本页的达成率、进度差、月度预测会自动出现'
    }
  };
}

/* ---------------- 写入：年度目标 ---------------- */
function saveYear(p) {
  p = p || {};
  const s = store.load();
  const year = String(p.year || thisYear());
  const site = String(p.site || '');
  const amount = num(p.amount);

  if (p.delete) {
    s.salesGoalsYear = arr(s.salesGoalsYear).filter(function (g) {
      return !(String(g.year) === year && (g.site || '') === site);
    });
    logChange(s, { level: 'year', field: 'amount', before: null, after: '已删除', by: p.by || '当前用户', reason: p.reason || '删除年度目标' });
    store.save(s);
    return { ok: true, deleted: true };
  }
  /* Number('abc') 是 NaN，用 isFinite 才能真正拦住非法输入 */
  if (amount === null || !isFinite(amount) || amount < 0) return { ok: false, error: '目标金额必须是非负数字' };
  if (amount > 1e10) return { ok: false, error: '目标金额过大，请检查单位' };

  s.salesGoalsYear = arr(s.salesGoalsYear);
  const idx = s.salesGoalsYear.findIndex(function (g) {
    return String(g.year) === year && (g.site || '') === site;
  });
  const before = idx >= 0 ? num(s.salesGoalsYear[idx].amount) : null;
  if (idx >= 0) {
    s.salesGoalsYear[idx].amount = amount;
    s.salesGoalsYear[idx].updatedAt = U.now();
  } else {
    s.salesGoalsYear.push({ id: U.id('sgy'), year: year, site: site, amount: amount, createdAt: U.now(), updatedAt: U.now() });
  }
  logChange(s, {
    level: 'year', targetId: year + '|' + site, field: 'amount',
    before: before, after: amount, by: p.by || '当前用户', reason: p.reason || ''
  });
  store.save(s);
  return { ok: true, year: { year: year, site: site, amount: amount } };
}

/* ---------------- 写入：月度目标 ---------------- */
function saveMonth(p) {
  p = p || {};
  const s = store.load();
  const month = String(p.month || thisMonth());
  const site = String(p.site || '');
  const shop = String(p.shop || '');
  const amount = num(p.amount);

  if (!/^\d{4}-\d{2}$/.test(month)) return { ok: false, error: '月份格式应为 YYYY-MM' };
  if (p.delete) {
    s.salesGoals = arr(s.salesGoals).filter(function (g) {
      return !(g.level === 'month' && g.month === month && (g.site || '') === site && (g.shop || '') === shop);
    });
    logChange(s, { level: 'month', targetId: month + '|' + site, field: 'amount', before: null, after: '已删除', by: p.by || '当前用户', reason: '删除月度目标' });
    store.save(s);
    return { ok: true, deleted: true };
  }
  /* Number('abc') 是 NaN，用 isFinite 才能真正拦住非法输入 */
  if (amount === null || !isFinite(amount) || amount < 0) return { ok: false, error: '目标金额必须是非负数字' };

  s.salesGoals = arr(s.salesGoals);
  const idx = s.salesGoals.findIndex(function (g) {
    return g.level === 'month' && g.month === month && (g.site || '') === site && (g.shop || '') === shop;
  });
  const before = idx >= 0 ? num(s.salesGoals[idx].amount) : null;
  if (idx >= 0) {
    s.salesGoals[idx].amount = amount;
    s.salesGoals[idx].updatedAt = U.now();
  } else {
    s.salesGoals.push({
      id: U.id('sgm'), level: 'month', month: month, year: month.slice(0, 4),
      site: site, shop: shop, amount: amount, createdAt: U.now(), updatedAt: U.now()
    });
  }
  logChange(s, {
    level: 'month', targetId: month + '|' + site, field: 'amount',
    before: before, after: amount, by: p.by || '当前用户', reason: p.reason || ''
  });
  store.save(s);
  return { ok: true };
}

/* ---------------- 写入：产品目标（拆解） ---------------- */
function saveProduct(p) {
  p = p || {};
  const s = store.load();
  const month = String(p.month || thisMonth());
  const asin = String(p.asin || '');
  const amount = num(p.amount);
  if (!asin) return { ok: false, error: '缺少 ASIN' };
  if (!/^\d{4}-\d{2}$/.test(month)) return { ok: false, error: '月份格式应为 YYYY-MM' };

  s.salesGoals = arr(s.salesGoals);
  const idx = s.salesGoals.findIndex(function (g) {
    return g.level === 'product' && g.month === month && g.asin === asin;
  });

  if (p.delete || amount === 0) {
    const before = idx >= 0 ? num(s.salesGoals[idx].amount) : null;
    s.salesGoals = s.salesGoals.filter(function (g) { return !(g.level === 'product' && g.month === month && g.asin === asin); });
    logChange(s, { level: 'product', targetId: asin, field: 'amount', before: before, after: '已删除', by: p.by || '当前用户', reason: '清除产品目标' });
    store.save(s);
    return { ok: true, deleted: true };
  }
  /* Number('abc') 是 NaN，用 isFinite 才能真正拦住非法输入 */
  if (amount === null || !isFinite(amount) || amount < 0) return { ok: false, error: '目标金额必须是非负数字' };

  const prod = arr(s.products).filter(function (x) { return x.asin === asin; })[0];
  const before = idx >= 0 ? num(s.salesGoals[idx].amount) : null;
  if (idx >= 0) {
    s.salesGoals[idx].amount = amount;
    s.salesGoals[idx].updatedAt = U.now();
  } else {
    s.salesGoals.push({
      id: U.id('sgp'), level: 'product', month: month, year: month.slice(0, 4),
      asin: asin, site: prod ? prod.site : '', sku: prod ? prod.sku : '',
      amount: amount, createdAt: U.now(), updatedAt: U.now()
    });
  }
  logChange(s, {
    level: 'product', targetId: asin, field: 'amount',
    before: before, after: amount, by: p.by || '当前用户', reason: p.reason || ''
  });
  store.save(s);
  return { ok: true };
}

/* ---------------- 写入：每日节奏 ---------------- */
function saveDaily(p) {
  p = p || {};
  const s = store.load();
  const month = String(p.month || thisMonth());
  const site = String(p.site || '');
  const list = arr(p.days);   /* [{day:1, amount:2000}, ...] */

  s.salesGoalsDaily = arr(s.salesGoalsDaily).filter(function (x) {
    return !(x.month === month && (x.site || '') === site);
  });
  list.forEach(function (d) {
    const a = num(d.amount);
    if (a === null || a <= 0) return;
    s.salesGoalsDaily.push({ id: U.id('sgd'), month: month, site: site, day: Number(d.day), amount: a });
  });
  logChange(s, {
    level: 'daily', targetId: month + '|' + site, field: 'dailyPlan',
    before: null, after: list.length + ' 天自定义', by: p.by || '当前用户', reason: '设置非线性节奏'
  });
  store.save(s);
  return { ok: true };
}

/* 清除自定义节奏，回到按天均摊 */
function clearDaily(p) {
  p = p || {};
  const s = store.load();
  const month = String(p.month || thisMonth());
  const site = String(p.site || '');
  s.salesGoalsDaily = arr(s.salesGoalsDaily).filter(function (x) {
    return !(x.month === month && (x.site || '') === site);
  });
  logChange(s, { level: 'daily', targetId: month + '|' + site, field: 'dailyPlan', before: '自定义', after: '按天均摊', by: p.by || '当前用户', reason: '恢复均摊' });
  store.save(s);
  return { ok: true };
}

/* ---------------- 一键：把年度目标均分到 12 个月 ---------------- */
function splitYear(p) {
  p = p || {};
  const s = store.load();
  const year = String(p.year || thisYear());
  const site = String(p.site || '');
  const yg = arr(s.salesGoalsYear).filter(function (g) {
    return String(g.year) === year && (g.site || '') === site;
  })[0];
  if (!yg || !num(yg.amount)) return { ok: false, error: '该年度还没有设置目标' };
  const monthly = Math.round(num(yg.amount) / 12);
  s.salesGoals = arr(s.salesGoals);
  for (let m = 1; m <= 12; m++) {
    const mm = year + '-' + String(m).padStart(2, '0');
    const idx = s.salesGoals.findIndex(function (g) {
      return g.level === 'month' && g.month === mm && (g.site || '') === site && !(g.shop || '');
    });
    if (idx >= 0) { s.salesGoals[idx].amount = monthly; s.salesGoals[idx].updatedAt = U.now(); }
    else {
      s.salesGoals.push({
        id: U.id('sgm'), level: 'month', month: mm, year: year, site: site, shop: '',
        amount: monthly, createdAt: U.now(), updatedAt: U.now()
      });
    }
  }
  logChange(s, { level: 'year', targetId: year + '|' + site, field: 'split', before: null, after: monthly + '/月 × 12', by: p.by || '当前用户', reason: '年度目标均分到月度' });
  store.save(s);
  return { ok: true, monthly: monthly };
}

/* ---------------- 一键：月度目标按产品均分 ---------------- */
function splitMonthToProducts(p) {
  p = p || {};
  const s = store.load();
  const month = String(p.month || thisMonth());
  const site = String(p.site || '');
  const mg = arr(s.salesGoals).filter(function (g) {
    return g.level === 'month' && g.month === month && (g.site || '') === site && !(g.shop || '');
  })[0];
  if (!mg || !num(mg.amount)) return { ok: false, error: '该月份还没设置目标' };
  const prods = arr(s.products).filter(function (x) { return !site || x.site === site; });
  if (!prods.length) return { ok: false, error: '没有可分配的产品' };
  const each = Math.round(num(mg.amount) / prods.length);

  s.salesGoals = arr(s.salesGoals);
  prods.forEach(function (pr) {
    const idx = s.salesGoals.findIndex(function (g) {
      return g.level === 'product' && g.month === month && g.asin === pr.asin;
    });
    if (idx >= 0) { s.salesGoals[idx].amount = each; s.salesGoals[idx].updatedAt = U.now(); }
    else {
      s.salesGoals.push({
        id: U.id('sgp'), level: 'product', month: month, year: month.slice(0, 4),
        asin: pr.asin, site: pr.site, sku: pr.sku || '', amount: each,
        createdAt: U.now(), updatedAt: U.now()
      });
    }
  });
  logChange(s, { level: 'product', targetId: month, field: 'split', before: null, after: each + ' × ' + prods.length, by: p.by || '当前用户', reason: '月度目标均分到产品' });
  store.save(s);
  return { ok: true, each: each, count: prods.length };
}

module.exports = {
  view: view, saveYear: saveYear, saveMonth: saveMonth, saveProduct: saveProduct,
  saveDaily: saveDaily, clearDaily: clearDaily, splitYear: splitYear, splitMonthToProducts: splitMonthToProducts
};
