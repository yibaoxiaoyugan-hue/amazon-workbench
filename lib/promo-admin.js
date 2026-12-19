/* 新品推广节奏监控 · 增删改
 *
 * 与 promo-monitor.js 分工：
 *   promo-monitor 负责「算」（天档、周期、逾期、回本、预警）；
 *   这里负责「存」（新建产品、勾任务、录实际、记操作、写复盘）。
 */
'use strict';
const store = require('./store');
const U = require('./util');
const PM = require('./promo-monitor');

function arr(x) { return Array.isArray(x) ? x : []; }
function s(x) { return x == null ? '' : String(x); }
function num(x) { const n = Number(x); return isFinite(n) ? n : 0; }

/* 把默认模板展开成项目自己的周期 + 任务 + 计划 */
function buildCycles(custom) {
  const src = arr(custom).length ? custom : PM.DEFAULT_CYCLES;
  return src.map(function (c) {
    return {
      key: c.key, name: c.name, start: num(c.start), end: num(c.end),
      focus: s(c.focus), budget: num(c.budget)
    };
  });
}

function buildAll(cycles, customTasks, customGoals) {
  const tasks = {};
  const plans = {};
  const actual = {};
  cycles.forEach(function (c) {
    const tpl = PM.DEFAULT_CYCLES.find(function (x) { return x.key === c.key; });
    const ct = arr((customTasks || {})[c.key]);
    tasks[c.key] = (ct.length ? ct : arr(tpl && tpl.tasks)).map(function (t, i) {
      const o = typeof t === 'string' ? { name: t } : t;
      return {
        key: o.key || (c.key + '_t' + i),
        name: s(o.name), status: o.status || 'pending',
        dueDay: num(o.dueDay || c.end), owner: s(o.owner || ''),
        way: s(o.way || '人工'), note: s(o.note || '')
      };
    });
    const cg = arr((customGoals || {})[c.key]);
    plans[c.key] = (cg.length ? cg : arr(tpl && tpl.goals));
    actual[c.key] = {};
  });
  return { tasks: tasks, plans: plans, actual: actual };
}

/* ---------------- 新建产品 ---------------- */
function create(p) {
  p = p || {};
  const name = s(p.name).trim();
  if (!name) return { ok: false, error: '请填写产品名称' };
  const launchDate = s(p.launchDate || '') || new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(launchDate)) return { ok: false, error: '上市日期格式应为 YYYY-MM-DD' };

  const st = store.load();
  st.promoProducts = arr(st.promoProducts);
  if (p.asin && st.promoProducts.some(function (x) { return x.asin === p.asin && x.site === p.site; })) {
    return { ok: false, error: '该站点下这个 ASIN 已在监控中' };
  }

  const cycles = buildCycles(p.cycles);
  const built = buildAll(cycles, p.tasks, p.plans);

  const row = {
    id: U.id('promo'),
    name: name,
    site: s(p.site || 'US').toUpperCase(),
    shop: s(p.shop || ''),
    owner: s(p.owner || ''),
    asin: s(p.asin || ''),
    sku: s(p.sku || ''),
    launchDate: launchDate,
    /* 来源：manual 手动添加 / project 从新品项目管理继承 */
    source: s(p.source || 'manual'),
    sourceProjectId: s(p.sourceProjectId || ''),
    cycles: cycles,
    tasks: built.tasks,
    plans: built.plans,
    actual: built.actual,
    /* 经济数据 */
    cost: {
      upfrontInvest: num(p.upfrontInvest),   /* 前期投入（开发/认证/模具） */
      contribProfit: num(p.contribProfit),   /* 累计贡献利润 */
      dailyProfit: num(p.dailyProfit),       /* 近期日均贡献利润 */
      purchasePay: num(p.purchasePay),       /* 累计采购现金支出 */
      promoPay: num(p.promoPay),             /* 累计推广现金支出 */
      logisticsPay: num(p.logisticsPay),     /* 累计物流现金支出 */
      stockHolding: num(p.stockHolding),     /* 库存占款 */
      cashReceived: num(p.cashReceived)      /* 实际回款 */
    },
    keywords: [],
    ads: { budget: 0, spend: 0, impressions: 0, clicks: 0, orders: 0, sales: 0, adsSales: 0, cpc: 0, acos: 0, roas: 0, tacos: 0, periods: [] },
    ops: [],
    reviews: [],
    trend: [],   /* [{day, plan, actual, spend, budget, rank}] */
    createdAt: U.now(), updatedAt: U.now()
  };
  st.promoProducts.unshift(row);
  store.save(st);
  return { ok: true, product: row };
}

/* 从「新品项目管理」确认上市的项目一键同步 */
function createFromProject(p) {
  let LP;
  try { LP = require('./launch-project'); } catch (e) { return { ok: false, error: '项目管理模块不可用' }; }
  const pr = LP.byId(p.projectId);
  if (!pr) return { ok: false, error: '项目不存在' };
  if (pr.status !== 'launched') return { ok: false, error: '该项目尚未确认上市，暂不能加入推广监控' };
  const st = store.load();
  st.promoProducts = arr(st.promoProducts);
  if (st.promoProducts.some(function (x) { return x.sourceProjectId === pr.id; })) {
    return { ok: false, error: '该项目已在推广监控中' };
  }
  return create({
    name: pr.name, site: pr.site, shop: pr.shop, owner: pr.owner,
    launchDate: pr.actualLaunch || new Date().toISOString().slice(0, 10),
    source: 'project', sourceProjectId: pr.id
  });
}

function update(p) {
  const st = store.load();
  const x = arr(st.promoProducts).find(function (r) { return r.id === p.id; });
  if (!x) return { ok: false, error: '产品不存在' };
  ['name', 'shop', 'owner', 'asin', 'sku', 'launchDate'].forEach(function (k) {
    if (p[k] !== undefined) x[k] = s(p[k]);
  });
  if (p.site !== undefined) x.site = s(p.site).toUpperCase();
  x.updatedAt = U.now();
  store.save(st);
  return { ok: true, product: x };
}

function remove(id) {
  const st = store.load();
  const before = arr(st.promoProducts).length;
  st.promoProducts = arr(st.promoProducts).filter(function (r) { return r.id !== id; });
  if (st.promoProducts.length === before) return { ok: false, error: '产品不存在' };
  store.save(st);
  return { ok: true };
}

/* ---------------- 任务 ---------------- */
function setTask(p) {
  const st = store.load();
  const x = arr(st.promoProducts).find(function (r) { return r.id === p.id; });
  if (!x) return { ok: false, error: '产品不存在' };
  const list = arr((x.tasks || {})[p.cycleKey]);
  const t = list.find(function (k) { return k.key === p.taskKey; });
  if (!t) return { ok: false, error: '任务不存在' };
  if (['pending', 'running', 'done', 'skipped'].indexOf(p.status) < 0) return { ok: false, error: '状态不合法' };
  t.status = p.status;
  /* 完成任务时记录实际完成日（用于对比计划） */
  if (p.status === 'done') t.doneAt = t.doneAt || new Date().toISOString().slice(0, 10);
  else t.doneAt = '';
  x.updatedAt = U.now();
  store.save(st);
  return { ok: true, product: x };
}

function addTask(p) {
  const st = store.load();
  const x = arr(st.promoProducts).find(function (r) { return r.id === p.id; });
  if (!x) return { ok: false, error: '产品不存在' };
  const name = s(p.name).trim();
  if (!name) return { ok: false, error: '请填写任务名称' };
  x.tasks = x.tasks || {};
  x.tasks[p.cycleKey] = arr(x.tasks[p.cycleKey]);
  const cyc = arr(x.cycles).find(function (c) { return c.key === p.cycleKey; });
  x.tasks[p.cycleKey].push({
    key: 'x' + Date.now().toString(36),
    name: name, status: 'pending',
    dueDay: num(p.dueDay || (cyc ? cyc.end : 0)),
    owner: s(p.owner || ''), way: s(p.way || '人工'), note: '', custom: true
  });
  x.updatedAt = U.now();
  store.save(st);
  return { ok: true, product: x };
}

/* ---------------- 录入实际表现 ---------------- */
function setActual(p) {
  const st = store.load();
  const x = arr(st.promoProducts).find(function (r) { return r.id === p.id; });
  if (!x) return { ok: false, error: '产品不存在' };
  x.actual = x.actual || {};
  x.actual[p.cycleKey] = Object.assign({}, x.actual[p.cycleKey] || {});
  Object.keys(p.values || {}).forEach(function (k) {
    const v = p.values[k];
    if (v === '' || v === null || v === undefined) delete x.actual[p.cycleKey][k];
    else x.actual[p.cycleKey][k] = num(v);
  });
  x.updatedAt = U.now();
  store.save(st);
  return { ok: true, product: x };
}

/* ---------------- 成本（回本核算） ---------------- */
function setCost(p) {
  const st = store.load();
  const x = arr(st.promoProducts).find(function (r) { return r.id === p.id; });
  if (!x) return { ok: false, error: '产品不存在' };
  x.cost = x.cost || {};
  ['upfrontInvest', 'contribProfit', 'dailyProfit', 'purchasePay', 'promoPay',
    'logisticsPay', 'stockHolding', 'cashReceived'].forEach(function (k) {
    if (p[k] !== undefined) x.cost[k] = num(p[k]);
  });
  x.updatedAt = U.now();
  store.save(st);
  return { ok: true, product: x };
}

/* ---------------- 关键词 ---------------- */
function setKeywords(p) {
  const st = store.load();
  const x = arr(st.promoProducts).find(function (r) { return r.id === p.id; });
  if (!x) return { ok: false, error: '产品不存在' };
  x.keywords = arr(p.keywords).map(function (k) {
    return {
      key: s(k.key || k.word), word: s(k.word || k.key),
      init: num(k.init), current: num(k.current), ads: num(k.ads), target: num(k.target),
      cpc: num(k.cpc), orders: num(k.orders), cvr: num(k.cvr),
      history: arr(k.history), note: s(k.note || '')
    };
  });
  x.updatedAt = U.now();
  store.save(st);
  return { ok: true, product: x };
}

/* ---------------- 广告 ---------------- */
function setAds(p) {
  const st = store.load();
  const x = arr(st.promoProducts).find(function (r) { return r.id === p.id; });
  if (!x) return { ok: false, error: '产品不存在' };
  x.ads = Object.assign({}, x.ads || {}, p.ads || {});
  x.updatedAt = U.now();
  store.save(st);
  return { ok: true, product: x };
}

/* ---------------- 运营操作记录 ---------------- */
/* 关键：记录「操作目的」与「效果观察周期」，不直接下结论说有效 */
function addOp(p) {
  const st = store.load();
  const x = arr(st.promoProducts).find(function (r) { return r.id === p.id; });
  if (!x) return { ok: false, error: '产品不存在' };
  const title = s(p.title).trim();
  if (!title) return { ok: false, error: '请填写操作内容' };
  x.ops = arr(x.ops);
  x.ops.push({
    id: U.id('op'),
    at: s(p.at || new Date().toISOString().slice(0, 10)),
    dayIndex: PM.dayIndex(x.launchDate, new Date(s(p.at || new Date().toISOString().slice(0, 10)))),
    title: title,
    kind: s(p.kind || 'other'),          /* bid | coupon | listing | ads | price | other */
    before: s(p.before || ''), after: s(p.after || ''),
    purpose: s(p.purpose || ''),
    metrics: arr(p.metrics),             /* 关联指标 key */
    watchDays: num(p.watchDays || 3),
    /* 效果观察结果：pending 待观察 / observed 已观察（人为判断，不自动归因） */
    reviewState: 'pending',
    reviewNote: ''
  });
  x.updatedAt = U.now();
  store.save(st);
  return { ok: true, product: x, op: x.ops[x.ops.length - 1] };
}

/* 更新操作的效果观察结论 —— 这里只记录人的判断，不做自动归因 */
function reviewOp(p) {
  const st = store.load();
  const x = arr(st.promoProducts).find(function (r) { return r.id === p.id; });
  if (!x) return { ok: false, error: '产品不存在' };
  const op = arr(x.ops).find(function (o) { return o.id === p.opId; });
  if (!op) return { ok: false, error: '操作记录不存在' };
  op.reviewState = s(p.state || 'observed');
  op.reviewNote = s(p.note || '');
  x.updatedAt = U.now();
  store.save(st);
  return { ok: true, product: x };
}

/* ---------------- 阶段复盘 ---------------- */
function addReview(p) {
  const st = store.load();
  const x = arr(st.promoProducts).find(function (r) { return r.id === p.id; });
  if (!x) return { ok: false, error: '产品不存在' };
  x.reviews = arr(x.reviews);
  x.reviews.push({
    id: U.id('rev'),
    cycleKey: s(p.cycleKey || ''),
    cycleName: s(p.cycleName || ''),
    at: new Date().toISOString().slice(0, 10),
    goals: s(p.goals || ''),
    actual: s(p.actual || ''),
    gap: s(p.gap || ''),
    actions: s(p.actions || ''),
    effective: s(p.effective || ''),
    problems: s(p.problems || ''),
    next: s(p.next || '')
  });
  x.updatedAt = U.now();
  store.save(st);
  return { ok: true, product: x };
}

module.exports = {
  create, createFromProject, update, remove,
  setTask, addTask, setActual, setCost, setKeywords, setAds, addOp, reviewOp, addReview,
  buildCycles
};
