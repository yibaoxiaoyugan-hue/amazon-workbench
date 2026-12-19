/* 备货发货助手 · 对外接口
 * 只负责取数与组装，计算全部委托给 supply-core（确定性公式）。
 */
'use strict';
const core = require('./supply-core');
const U = require('./util');
const store = require('./store');

function arr(x) { return Array.isArray(x) ? x : []; }
function num(x, d) { const n = Number(x); return isFinite(n) ? n : (d || 0); }

/* 每次读取时按当前数据算一遍派生字段（建议采购 / 建议发货 / 状态），
   保证「库存总览」表里的数字与「智能备货」页算出来的完全一致。 */
function enrich(row) {
  const out = Object.assign({}, row);
  try {
    const calc = core.purchaseCalc(row);
    out.forecastDaily = calc.daily;
    out.targetStock = calc.targetStock;
    out.suggestPurchase = calc.suggest;
    /* 建议发货：国内有货、且 FBA 可售天数低于「国际物流+上架」天数时才需要发 */
    const p = calc.params;
    const intlCover = num(p.intlDays) + num(p.fbaInboundDays);
    const days = num(row.dailyAvg) > 0 ? Math.floor(num(row.fbaAvailable) / num(row.dailyAvg)) : 999;
    out.suggestShip = days < intlCover
      ? Math.min(num(row.domesticStock), Math.max(0, Math.round(num(row.dailyAvg) * (intlCover + num(p.safetyDays)) - num(row.fbaAvailable) - num(row.inTransit))))
      : 0;
  } catch (e) {
    out.suggestPurchase = 0;
    out.suggestShip = 0;
  }
  return out;
}

/* 今日简报：按优先级生成 3-5 条，每条带可执行动作 */
function buildBrief(rows) {
  const items = [];
  rows.filter(function (r) { return r.status === 'risk'; })
    .sort(function (a, b) { return a.daysLeft - b.daysLeft; })
    .slice(0, 2).forEach(function (r) {
      items.push({
        icon: '🔴', tone: 'red', kind: '断货风险',
        title: r.name + ' ' + r.site + '站预计 ' + r.daysLeft + ' 天后断货',
        detail: 'FBA 可售 ' + r.fbaAvailable + ' 件，预测日销 ' + r.dailyAvg + ' 件。' +
          (num(r.inTransit) ? '在途 ' + r.inTransit + ' 件，需确认上架时间是否赶得上。' : '当前没有在途货件。') +
          '建议尽快安排发货或空运补货。',
        skuId: r.id
      });
    });
  rows.filter(function (r) { return r.status === 'purchase' && num(r.suggestPurchase) > 0; })
    .slice(0, 2).forEach(function (r) {
      items.push({
        icon: '🟠', tone: 'orange', kind: '采购节点',
        title: r.name + ' 进入采购节点，建议采购 ' + r.suggestPurchase + ' 件',
        detail: '可售 ' + r.daysLeft + ' 天，已低于补货提前期。建议尽快向工厂下单。',
        skuId: r.id
      });
    });
  const transit = rows.filter(function (r) { return num(r.inTransit) > 0; });
  if (transit.length) {
    items.push({
      icon: '🔵', tone: 'blue', kind: '在途核查',
      title: '有 ' + transit.length + ' 个 SKU 有在途货件',
      detail: '建议核查上架进度，避免已签收但未上架造成隐性断货。',
      skuId: ''
    });
  }
  rows.filter(function (r) { return r.status === 'over'; })
    .slice(0, 1).forEach(function (r) {
      items.push({
        icon: '🟡', tone: 'amber', kind: '库存积压',
        title: r.name + ' 库存积压，可售 ' + r.daysLeft + ' 天',
        detail: '建议暂停采购，并结合活动日历制定清库存方案。',
        skuId: r.id
      });
    });
  return {
    date: core.dayStr(0),
    /* ai:false 表示这条简报是规则拼的，不是模型写的（前端据此显示「规则版」） */
    ai: false,
    lead: items.length
      ? '早上好，今天有 ' + items.length + ' 项库存问题需要优先处理。'
      : '早上好，今天所有产品库存健康，没有需要紧急处理的问题。',
    items: items
  };
}

/* 简报分层：
 *   第一层 buildBrief —— 纯规则，从真实数字里挑出"哪些事需要处理"。永远可算，不依赖模型。
 *   第二层 explainBrief —— 把第一层的事实交给模型，让它写成人话并解释"为什么急"。
 * 这样模型只做解释、不碰数字，杜绝编造；模型不可用时自动降级为规则文案。
 */
async function explainBrief(rows, base) {
  let llm;
  try { llm = require('./llm'); } catch (e) { return { brief: base, ai: false, reason: '模型模块不可用' }; }
  if (!llm.textConfigured()) return { brief: base, ai: false, reason: '未配置文本模型' };
  if (!base.items.length) return { brief: base, ai: false, reason: '没有需要分析的问题' };

  /* 只把「已经算好的事实」喂给模型，明确禁止它自己编数字 */
  const facts = base.items.map(function (it, i) {
    return (i + 1) + '. [' + it.kind + '] ' + it.title + '｜' + it.detail;
  }).join('\n');

  const sys = '你是亚马逊运营的供应链助理。下面是程序算出来的库存事实，请把每条改写成一句人话，说明为什么这件事急、不处理会怎样。' +
    '硬性规则：1) 只能使用给定事实里的数字，禁止新增任何数字、库存量、天数、金额；' +
    '2) 不改判断结论（该断货就说断货，不要弱化）；3) 每条 40-70 字，运营能一眼看懂；' +
    '4) 不要客套话、不要重复标题。只输出 JSON：{"lead":"一句话总览，说明今天最该先处理什么","items":[{"why":"为什么急/会怎样"}]}，items 顺序与输入一致。';

  let r;
  try {
    r = await llm.json([
      { role: 'system', content: sys },
      { role: 'user', content: '今天共 ' + base.items.length + ' 项待处理：\n' + facts }
    ], { maxTokens: 1200 });
  } catch (e) {
    return { brief: base, ai: false, reason: '模型调用异常：' + e.message };
  }
  if (!r || !r.ok) return { brief: base, ai: false, reason: (r && r.error) || '模型返回失败' };

  const d = r.data || {};
  const whys = arr(d.items);
  const brief = {
    date: base.date,
    lead: String(d.lead || base.lead).slice(0, 120),
    /* 标题与数字仍用规则版本，模型只补 why，防止被改坏 */
    items: base.items.map(function (it, i) {
      const w = whys[i] && whys[i].why ? String(whys[i].why).slice(0, 200) : '';
      return Object.assign({}, it, { why: w });
    }),
    ai: true
  };
  return { brief: brief, ai: true, model: r.model || null };
}

async function overview(p) {
  p = p || {};
  let s = core.load();
  /* 首次进入且没有任何 SKU 时，自动准备一份演示数据，
     否则页面全是空表、运营根本看不出这个助手能干什么。
     只在空库时灌，绝不覆盖已有数据。 */
  if (!arr(s.skus).length) {
    try { require('./supply-seed').seed(); s = core.load(); } catch (e) { /* 忽略，按空表渲染 */ }
  }
  const rows = arr(s.skus).map(enrich).map(function (r) {
    const st = core.stockStatus(r);
    return Object.assign(r, {
      status: st.key, tags: st.tags, daysLeft: st.days,
      statusLabel: core.STATUS[st.key].label,
      statusTone: core.STATUS[st.key].tone,
      statusIcon: core.STATUS[st.key].icon
    });
  });
  /* 看板按 tags 统计：一个产品可能同时算进「断货风险」和「需要采购」，
     这样每个卡片的数字都代表"符合这个条件的产品数"，口径不再互相挤占。 */
  const counts = { total: rows.length, risk: 0, purchase: 0, ship: 0, transit: 0, over: 0, clear: 0, health: 0 };
  rows.forEach(function (r) {
    arr(r.tags).forEach(function (k) { if (counts[k] !== undefined) counts[k]++; });
    if (num(r.inTransit) > 0) counts.transit++;
  });

  /* 趋势图默认取最紧急的那个 SKU */
  const focus = rows.slice().sort(function (a, b) { return a.daysLeft - b.daysLeft; })[0];
  const trend = focus ? core.stockTrend(focus, { days: num(p.trendDays, 90) }) : null;

  return {
    ok: true,
    updatedAt: (s._state.meta && s._state.meta.supplyUpdatedAt) || new Date().toISOString().slice(0, 16).replace('T', ' '),
    rows: rows,
    counts: counts,
    lifecycle: core.LIFECYCLE,
    statusMap: core.STATUS,
    brief: await explainBrief(rows, buildBrief(rows)).then(function (x) { return x.brief; }),
    focusSku: focus ? { id: focus.id, name: focus.name } : null,
    trend: trend,
    strategy: arr(s.strategy).length ? s.strategy : core.DEFAULT_STRATEGY,
    params: core.DEFAULT_PARAMS
  };
}

/* 单品详情：备货计算依据 + 趋势 */
function skuDetail(p) {
  const sku = core.getSku(p.skuId || p.id);
  if (!sku) return { ok: false, error: 'SKU 不存在' };
  const calc = core.purchaseCalc(sku, { dailySales: p.dailySales, params: p.params });
  const trend = core.stockTrend(sku, { days: num(p.days, 90), dailySales: p.dailySales });
  return { ok: true, sku: sku, calc: calc, trend: trend };
}

/* 备货计算（批量）
 * 支持运营逐行覆盖：dailySales（预测日销）、actual（实际采购量）、params（周期参数）。
 * 覆盖值只影响本次计算，不写库 —— 保存草稿时才落盘，避免误改主数据。
 */
function calcBatch(p) {
  let s = core.load();
  if (!arr(s.skus).length) {
    try { require('./supply-seed').seed(); s = core.load(); } catch (e) { /* 忽略 */ }
  }
  const ids = arr(p.skuIds);
  const overrides = p.overrides || {};     /* { skuId: { dailySales, params } } */
  const actuals = p.actuals || {};         /* { skuId: 实际采购量 } */

  const rows = arr(s.skus).filter(function (x) { return !ids.length || ids.indexOf(x.id) >= 0; })
    .map(function (sku) {
      const ov = overrides[sku.id] || {};
      const calc = core.purchaseCalc(sku, { dailySales: ov.dailySales, params: ov.params });
      const f = calc.forecast;
      const actual = actuals[sku.id];
      const st = core.stockStatus(sku);
      return {
        id: sku.id, name: sku.name, sku: sku.sku, site: sku.site,
        lifecycle: sku.lifecycle, strategyId: sku.strategyId,
        d7: f.windows ? f.windows.d7 : null,
        d14: f.windows ? f.windows.d14 : null,
        d30: f.windows ? f.windows.d30 : null,
        weights: f.weights || null,
        daily: calc.daily,
        dailyManual: ov.dailySales !== undefined && ov.dailySales !== null && ov.dailySales !== '',
        targetStock: calc.targetStock,
        supply: calc.supply,
        leadTime: calc.leadTime,
        coverDays: calc.coverDays,
        suggest: calc.suggest,
        boxes: calc.boxes,
        actual: actual === undefined || actual === '' ? calc.suggest : num(actual),
        actualManual: actual !== undefined && actual !== '',
        unitCost: num(sku.unitCost),
        amount: (actual === undefined || actual === '' ? calc.suggest : num(actual)) * num(sku.unitCost),
        daysLeft: st.days,
        params: calc.params,
        forecast: f,
        steps: calc.steps
      };
    });
  return {
    ok: true, rows: rows,
    total: rows.reduce(function (a, r) { return a + r.suggest; }, 0),
    totalActual: rows.reduce(function (a, r) { return a + r.actual; }, 0),
    totalAmount: rows.reduce(function (a, r) { return a + r.amount; }, 0),
    selected: rows.filter(function (r) { return r.actual > 0; }).length
  };
}

/* ---------------- 备货计划（草稿 / 确认） ---------------- */
function listPlans() {
  const s = core.load();
  return { ok: true, plans: arr(s.plans).slice()
    .sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); }) };
}

function savePlan(p) {
  p = p || {};
  const s = store.load();
  const id = p.id || U.id('plan');
  const existing = arr(s[core.COLL.plans]).find(function (x) { return x.id === id; });
  const row = existing || { id: id, createdAt: new Date().toISOString(), status: 'draft' };
  row.name = p.name || row.name || ('备货计划 ' + core.dayStr(0));
  row.scope = p.scope || row.scope || '全部产品';
  row.forecastMode = p.forecastMode || row.forecastMode || 'weighted';
  row.forecastDays = num(p.forecastDays, row.forecastDays || 90);
  row.strategy = p.strategy || row.strategy || 'steady';
  row.considerPromo = p.considerPromo !== undefined ? !!p.considerPromo : (row.considerPromo !== false);
  row.considerProduction = p.considerProduction !== undefined ? !!p.considerProduction : (row.considerProduction !== false);
  row.items = arr(p.items).map(function (x) {
    return { skuId: x.skuId, name: x.name, sku: x.sku, daily: num(x.daily), targetStock: num(x.targetStock),
      supply: num(x.supply), suggest: num(x.suggest), actual: num(x.actual), amount: num(x.amount),
      dailyManual: !!x.dailyManual, actualManual: !!x.actualManual };
  });
  row.totalActual = row.items.reduce(function (a, x) { return a + x.actual; }, 0);
  row.totalAmount = row.items.reduce(function (a, x) { return a + x.amount; }, 0);
  row.updatedAt = new Date().toISOString();
  const list = arr(s[core.COLL.plans]).filter(function (x) { return x.id !== id; });
  list.unshift(row);
  s[core.COLL.plans] = list.slice(0, 100);
  store.save(s);
  return { ok: true, plan: row };
}

/* 确认备货计划 → 生成采购单草稿（不直接下单，等运营在采购跟进里确认） */
function confirmPlan(p) {
  const s = store.load();
  const plan = arr(s[core.COLL.plans]).find(function (x) { return x.id === p.id; });
  if (!plan) return { ok: false, error: '计划不存在' };
  if (!arr(plan.items).length) return { ok: false, error: '计划里没有产品，无法生成采购单' };
  const need = arr(plan.items).filter(function (x) { return num(x.actual) > 0; });
  if (!need.length) return { ok: false, error: '所有产品的采购量都是 0，无需生成采购单' };

  const now = new Date().toISOString();
  const pos = need.map(function (it, i) {
    const sku = arr(s[core.COLL.skus]).find(function (x) { return x.id === it.skuId; }) || {};
    const due = core.dayStr(20);
    return {
      id: U.id('po'),
      no: 'PO-' + now.slice(0, 10).replace(/-/g, '') + '-' + String(i + 1).padStart(2, '0'),
      skuId: it.skuId, skuName: it.name, sku: it.sku,
      qty: num(it.actual), delivered: 0,
      supplier: sku.supplier || '待指定', unitCost: num(sku.unitCost),
      amount: num(it.actual) * num(sku.unitCost),
      orderAt: now.slice(0, 10), dueAt: due, status: 'pending',
      owner: sku.owner || '', planId: plan.id,
      logs: [{ at: now, actor: '我', text: '由备货计划「' + plan.name + '」生成，数量 ' + num(it.actual) }],
      createdAt: now
    };
  });
  s[core.COLL.pos] = pos.concat(arr(s[core.COLL.pos]));
  plan.status = 'confirmed';
  plan.confirmedAt = now;
  plan.poCount = pos.length;
  store.save(s);
  return { ok: true, plans: plan, pos: pos };
}

/* ================= 智能发货 ================= */

/* 待发货产品池：国内有货、且 FBA 可售撑不到「国际物流 + 上架 + 10 天缓冲」的
   优先建议发货；其余标「可暂缓」。建议量 = 需要覆盖到「物流+上架+安全库存」的量。 */
function shipPool(p) {
  const s = core.load();
  if (!arr(s.skus).length) {
    try { require('./supply-seed').seed(); } catch (e) { /* 忽略 */ }
  }
  const s2 = core.load();
  const rows = arr(s2.skus).map(function (sku) {
    const pr = core.paramsOf(sku);
    const daily = num(sku.dailyAvg);
    const days = daily > 0 ? Math.floor(num(sku.fbaAvailable) / daily) : 999;
    const intlCover = num(pr.intlDays) + num(pr.fbaInboundDays) + 10;
    const needShip = days < intlCover && num(sku.domesticStock) > 0;
    const coverDays = num(pr.intlDays) + num(pr.fbaInboundDays) + num(pr.safetyDays);
    const suggest = needShip
      ? Math.min(num(sku.domesticStock),
        Math.max(0, Math.round(daily * coverDays - num(sku.fbaAvailable) - num(sku.inTransit))))
      : 0;
    /* 最晚发货日 = 今天 + (可售天数 − 物流+上架天数)，负值代表今天就得发 */
    const buffer = days - (num(pr.intlDays) + num(pr.fbaInboundDays));
    const latest = buffer < 0 ? '今天' : core.dayStr(buffer);
    /* 推荐渠道：缓冲不足 7 天走空运，否则海运 */
    const channel = needShip ? (buffer < 7 ? '空运' : '海运') : '—';
    return {
      id: sku.id, name: sku.name, sku: sku.sku, site: sku.site,
      domestic: num(sku.domesticStock), fbaAvailable: num(sku.fbaAvailable),
      inTransit: num(sku.inTransit), daily: daily, daysLeft: days,
      suggest: suggest, latest: latest, channel: channel,
      urgent: needShip && buffer < 7,
      unitWeight: num(sku.unitWeight),
      boxQty: num(sku.boxQty), boxWeight: num(sku.boxWeight),
      boxLength: num(sku.boxLength), boxWidth: num(sku.boxWidth), boxHeight: num(sku.boxHeight),
      unitCost: num(sku.unitCost)
    };
  }).sort(function (a, b) { return a.daysLeft - b.daysLeft; });
  return { ok: true, rows: rows, logistics: arr(s2.logistics) };
}

/* 物流方案对比：读渠道报价 + 当前缺口，交给 core.compareLogistics 算 */
function shipCompare(p) {
  p = p || {};
  const sku = core.getSku(p.skuId);
  if (!sku) return { ok: false, error: 'SKU 不存在' };
  const s = core.load();
  const pr = core.paramsOf(sku);
  const daily = num(p.daily, num(sku.dailyAvg)) || 1;
  const qty = num(p.qty, 0);
  /* 缺口 = 到货前这段时间要卖掉的量 − 现有可售（不含本次发货） */
  const gap = Math.max(0, Math.round(daily * (num(pr.intlDays) + num(pr.fbaInboundDays)) - num(sku.fbaAvailable)));

  /* 从报价表里取该站点最便宜的海运与最快的空运 */
  const chs = arr(s.logistics).filter(function (x) { return !x.country || x.country === sku.site; });
  const seaCh = chs.filter(function (x) { return /海运/.test(x.channel); })
    .sort(function (a, b) { return num(a.price) - num(b.price); })[0];
  const airCh = chs.filter(function (x) { return /空运/.test(x.channel); })
    .sort(function (a, b) { return num(a.days) - num(b.days); })[0];

  /* 按重量把「元/kg」换算成「元/件」，体积计费的按单件体积折算 */
  const unitW = num(sku.unitWeight) || 0.2;
  const toPerUnit = function (ch, dftDays, dftPrice) {
    if (!ch) return { days: dftDays, unitPrice: dftPrice, name: ch ? ch.channel : '' };
    const price = num(ch.price);
    const perUnit = ch.unit === 'cbm'
      ? price * (num(sku.boxQty) > 0 ? (num(sku.boxLength) * num(sku.boxWidth) * num(sku.boxHeight) / 1000000) / num(sku.boxQty) : 0.01)
      : price * unitW;
    return { days: num(ch.days, dftDays), unitPrice: +perUnit.toFixed(2),
      name: ch.carrier + ' ' + ch.channel, raw: ch };
  };
  const sea = toPerUnit(seaCh, 25, 8);
  const air = toPerUnit(airCh, 6, 28);

  const cmp = core.compareLogistics({ qty: qty, gapQty: gap, daily: daily, sea: sea, air: air });
  cmp.sku = { id: sku.id, name: sku.name, sku: sku.sku, site: sku.site };
  cmp.channels = { sea: sea, air: air };
  /* 附：每个方案到货后的库存曲线，前端直接画 */
  cmp.curves = {};
  arr(cmp.plans).forEach(function (plan) {
    const key = plan.name === '全海运' ? 'allSea' : (plan.name === '全空运' ? 'allAir' : 'combo');
    const arrivals = [];
    if (plan.seaQty > 0) arrivals.push({ day: sea.days, qty: plan.seaQty });
    if (plan.airQty > 0) arrivals.push({ day: air.days, qty: plan.airQty });
    const tr = core.stockTrend(sku, { days: 60, dailySales: daily });
    /* 叠加本次发货的到货，重算一条曲线 */
    let stock = num(sku.fbaAvailable) + num(sku.fbaReserved);
    const pts = [];
    for (let d = 0; d <= 60; d++) {
      if (d > 0) stock -= daily;
      arrivals.forEach(function (a) { if (a.day === d) stock += a.qty; });
      const inboundTr = arr(tr.events).filter(function (e) { return e.day === d; });
      inboundTr.forEach(function (e) { stock += num(e.qty); });
      pts.push(Math.max(0, Math.round(stock)));
    }
    cmp.curves[key] = pts;
  });
  return cmp;
}

/* 装箱计算：直接读 SKU 包装参数 */
function shipPacking(p) {
  const items = arr(p.items).map(function (x) {
    const sku = core.getSku(x.skuId) || {};
    return {
      sku: sku.sku || x.skuId, name: sku.name,
      qty: num(x.qty),
      boxQty: num(sku.boxQty), boxWeight: num(sku.boxWeight),
      boxLength: num(sku.boxLength), boxWidth: num(sku.boxWidth), boxHeight: num(sku.boxHeight),
      unitWeight: num(sku.unitWeight)
    };
  });
  const r = core.packing(items);
  /* 带电/含磁等运输属性，从 SKU 上取（没有就不标） */
  r.rows.forEach(function (row, i) {
    const sku = core.getSku(items[i] && items[i].sku) || {};
    row.attrs = arr(sku.transportAttrs);
  });
  return r;
}

/* 确认发货：锁定国内库存 → 生成在途货件 → 扣减国内库存 */
function confirmShip(p) {
  p = p || {};
  const items = arr(p.items).filter(function (x) { return num(x.qty) > 0; });
  if (!items.length) return { ok: false, error: '没有可发货的产品' };
  /* 先校验国内库存够不够，避免发成负库存 */
  const lacking = [];
  items.forEach(function (it) {
    const sku = core.getSku(it.skuId);
    if (!sku) return;
    if (num(it.qty) > num(sku.domesticStock)) {
      lacking.push(sku.name + '（需发 ' + num(it.qty) + '，国内仅 ' + num(sku.domesticStock) + '）');
    }
  });
  if (lacking.length) return { ok: false, error: '国内库存不足：' + lacking.join('；') };

  const s = store.load();
  const now = new Date().toISOString();
  const shipment = {
    id: U.id('shp'),
    no: 'SHIP-' + now.slice(0, 10).replace(/-/g, '') + '-' + String(arr(s.supplyShipments).length + 1).padStart(2, '0'),
    plan: p.planName || ('发货计划 ' + core.dayStr(0)),
    channel: p.channel || '海运',
    carrier: p.carrier || '',
    etaDays: num(p.etaDays, 25),
    eta: core.dayStr(num(p.etaDays, 25)),
    items: items.map(function (x) {
      const sku = core.getSku(x.skuId) || {};
      return { skuId: x.skuId, sku: sku.sku, name: sku.name, qty: num(x.qty), site: sku.site };
    }),
    totalQty: items.reduce(function (a, x) { return a + num(x.qty); }, 0),
    status: 'confirmed', createdAt: now
  };
  s.supplyShipments = arr(s.supplyShipments); s.supplyShipments.unshift(shipment);

  /* 扣国内库存 + 生成在途货件（这样「在途追踪」马上能看到） */
  s[core.COLL.skus] = arr(s[core.COLL.skus]);
  const trackings = arr(s[core.COLL.trackings]);
  items.forEach(function (it, i) {
    const sku = arr(s[core.COLL.skus]).find(function (x) { return x.id === it.skuId; });
    if (!sku) return;
    sku.domesticStock = Math.max(0, num(sku.domesticStock) - num(it.qty));
    sku.inTransit = num(sku.inTransit) + num(it.qty);
    sku.updatedAt = now;
    trackings.unshift({
      id: U.id('trk'),
      code: shipment.no + '-' + String(i + 1).padStart(2, '0'),
      skuId: sku.id, skuName: sku.name, sku: sku.sku, site: sku.site,
      qty: num(it.qty), listedQty: 0, pendingQty: num(it.qty),
      carrier: p.carrier || shipment.channel, channel: shipment.channel,
      status: 'transit', etaListed: shipment.eta, shippedAt: now.slice(0, 10),
      shipmentId: shipment.id,
      nodes: [
        { key: 'outbound', label: '国内仓出库', at: now.slice(0, 10), done: true },
        { key: 'pickup', label: '物流商揽收', at: core.dayStr(1), done: false },
        { key: 'intl', label: '国际运输', at: core.dayStr(3), done: false },
        { key: 'clear', label: '清关', at: core.dayStr(shipment.etaDays - 5), done: false },
        { key: 'deliver', label: '预约派送', at: core.dayStr(shipment.etaDays - 2), done: false },
        { key: 'sign', label: 'FBA 签收', at: shipment.eta, done: false },
        { key: 'listing', label: '接收上架', at: shipment.eta, done: false }
      ],
      createdAt: now
    });
  });
  s[core.COLL.trackings] = trackings;
  store.save(s);
  return { ok: true, shipment: shipment, trackings: trackings.slice(0, items.length) };
}

/* ================= 采购跟进 ================= */
const PO_STATUS = {
  pending: { label: '待确认', tone: 'gray', order: 0 },
  ordered: { label: '已下单', tone: 'blue', order: 1 },
  producing: { label: '生产中', tone: 'purple', order: 2 },
  partial: { label: '部分交付', tone: 'orange', order: 3 },
  delivered: { label: '已入库', tone: 'green', order: 4 },
  delayed: { label: '延期', tone: 'red', order: 5 }
};

function poList(p) {
  let s = core.load();
  if (!arr(s.skus).length) {
    try { require('./supply-seed').seed(); s = core.load(); } catch (e) { /* 忽略 */ }
  }
  const rows = arr(s.pos).map(function (po) {
    const left = num(po.qty) - num(po.delivered);
    const daysLeft = core.daysBetween(core.dayStr(0), po.dueAt);
    /* 延期判定：已过交期但没交完 */
    const status = (left > 0 && daysLeft < 0) ? 'delayed' : po.status;
    return Object.assign({}, po, {
      left: left, daysLeft: daysLeft, statusKey: status,
      statusLabel: (PO_STATUS[status] || PO_STATUS.pending).label,
      statusTone: (PO_STATUS[status] || PO_STATUS.pending).tone,
      progress: num(po.qty) > 0 ? Math.round(num(po.delivered) / num(po.qty) * 100) : 0
    });
  }).sort(function (a, b) {
    const oa = (PO_STATUS[a.statusKey] || {}).order || 0;
    const ob = (PO_STATUS[b.statusKey] || {}).order || 0;
    if (oa !== ob) return ob - oa;
    return String(a.dueAt).localeCompare(String(b.dueAt));
  });

  const counts = { total: rows.length, pending: 0, ordered: 0, producing: 0, partial: 0, delivered: 0, delayed: 0 };
  rows.forEach(function (r) { if (counts[r.statusKey] !== undefined) counts[r.statusKey]++; });
  return { ok: true, rows: rows, counts: counts, statusMap: PO_STATUS,
    suppliers: arr(s.suppliers), plans: arr(s.plans).filter(function (x) { return x.status === 'confirmed'; }) };
}

/* 更新采购进度：记录交付量 / 改交期 / 加跟进记录 */
function poUpdate(p) {
  p = p || {};
  const s = store.load();
  const po = arr(s[core.COLL.pos]).find(function (x) { return x.id === p.id; });
  if (!po) return { ok: false, error: '采购单不存在' };
  const now = new Date().toISOString();
  const logs = arr(po.logs);

  let deliveredDelta = 0;
  if (p.delivered !== undefined && p.delivered !== null && p.delivered !== '') {
    const d = Math.max(0, Math.min(num(po.qty), num(p.delivered)));
    const diff = d - num(po.delivered);
    deliveredDelta = diff;          /* 正数=新入库，负数=回退（不回冲库存，只记日志） */
    po.delivered = d;
    if (diff !== 0) {
      logs.push({ at: now, actor: '我', text: '更新已交付 ' + d + ' / ' + po.qty + ' 件（' + (diff > 0 ? '+' : '') + diff + '）' });
    }
    if (d >= num(po.qty)) po.status = 'delivered';
    else if (d > 0) po.status = 'partial';
    else if (po.status === 'pending') po.status = 'ordered';
  }
  if (p.dueAt) {
    const old = po.dueAt;
    po.dueAt = p.dueAt;
    if (old !== p.dueAt) logs.push({ at: now, actor: '我', text: '交期由 ' + old + ' 调整为 ' + p.dueAt });
  }
  if (p.supplier) po.supplier = p.supplier;
  if (p.note) logs.push({ at: now, actor: '我', text: String(p.note).slice(0, 500) });
  if (p.status && PO_STATUS[p.status]) po.status = p.status;

  /* 交付入库 → 按「本次新增的交付量」计入国内库存。
     两个易错点：
     1) 判断要用 po.status（实际流转后的状态），不能用 p.status（请求参数，
        用户只填交付数量时 p.status 是 undefined，永远不进这个分支）；
     2) 只加增量（本次 delivered 与上次的差值），不是整单数量 ——
        否则分两次交付会把同一批货算两遍。 */
  if (num(deliveredDelta) > 0) {
    const sku = arr(s[core.COLL.skus]).find(function (x) { return x.id === po.skuId; });
    if (sku) {
      sku.domesticStock = num(sku.domesticStock) + num(deliveredDelta);
      /* 生产中的数量相应减少（这部分已经产完并入库） */
      sku.inProduction = Math.max(0, num(sku.inProduction) - num(deliveredDelta));
      sku.updatedAt = now;
      logs.push({ at: now, actor: '系统',
        text: '入库 ' + num(deliveredDelta) + ' 件，国内库存 ' + num(sku.domesticStock) });
    }
  }
  if (num(po.delivered) >= num(po.qty) && !po.stockedIn) po.stockedIn = true;

  po.logs = logs;
  po.updatedAt = now;
  store.save(s);

  /* 延期会冲击库存：给出影响提示（不自动改计划，等运营确认） */
  let impact = null;
  const left = num(po.qty) - num(po.delivered);
  const daysLeft = core.daysBetween(core.dayStr(0), po.dueAt);
  if (left > 0 && daysLeft < 0) {
    const sku = arr(s[core.COLL.skus]).find(function (x) { return x.id === po.skuId; });
    if (sku) {
      const daily = num(sku.dailyAvg) || 1;
      impact = {
        skuId: sku.id, skuName: sku.name,
        text: sku.name + ' 交期已过 ' + Math.abs(daysLeft) + ' 天仍有 ' + left + ' 件未交付，' +
          '按日销 ' + daily + ' 件估算，可能造成约 ' + Math.ceil(left / daily) + ' 天的供应缺口'
      };
    }
  }
  return { ok: true, po: po, impact: impact };
}

/* ================= 在途追踪 ================= */
function trackList(p) {
  let s = core.load();
  if (!arr(s.skus).length) {
    try { require('./supply-seed').seed(); s = core.load(); } catch (e) { /* 忽略 */ }
  }
  const rows = arr(s.trackings).map(function (t) {
    const nodes = arr(t.nodes);
    const doneN = nodes.filter(function (x) { return x.done; }).length;
    const daysLeft = core.daysBetween(core.dayStr(0), t.etaListed);
    const pending = num(t.pendingQty, num(t.qty) - num(t.listedQty));
    /* 异常判定：过了预计上架日还没上完 / 签收超期未上架 */
    let abnormal = null;
    if (pending > 0 && daysLeft < 0) {
      abnormal = { tone: 'red', text: '已过预计上架日 ' + Math.abs(daysLeft) + ' 天，仍有 ' + pending + ' 件未上架' };
    } else if (t.status === 'receiving' && num(t.listedQty) > 0 && num(t.listedQty) < num(t.qty)) {
      abnormal = { tone: 'orange', text: '部分上架，剩余 ' + pending + ' 件待接收' };
    }
    return Object.assign({}, t, {
      progress: arr(t.nodes).length ? Math.round(doneN / arr(t.nodes).length * 100) : 0,
      doneNodes: doneN, totalNodes: arr(t.nodes).length,
      pending: pending, daysLeft: daysLeft, abnormal: abnormal
    });
  }).sort(function (a, b) {
    /* 异常的排前面 */
    if (!!a.abnormal !== !!b.abnormal) return a.abnormal ? -1 : 1;
    return a.daysLeft - b.daysLeft;
  });
  const counts = { total: rows.length, pending: 0, transit: 0, clear: 0, deliver: 0, receiving: 0, abnormal: 0 };
  rows.forEach(function (r) {
    if (r.abnormal) counts.abnormal++;
    if (r.status === 'transit') counts.transit++;
    else if (r.status === 'receiving') counts.receiving++;
    else if (r.status === 'delayed') counts.delayed = (counts.delayed || 0) + 1;
  });
  return { ok: true, rows: rows, counts: counts };
}

/* 更新货件：推进节点 / 更新已上架数量 */
function trackUpdate(p) {
  p = p || {};
  const s = store.load();
  const t = arr(s[core.COLL.trackings]).find(function (x) { return x.id === p.id; });
  if (!t) return { ok: false, error: '货件不存在' };
  const now = new Date().toISOString();

  if (p.listedQty !== undefined && p.listedQty !== null && p.listedQty !== '') {
    const n = Math.max(0, Math.min(num(t.qty), num(p.listedQty)));
    const diff = n - num(t.listedQty);
    t.listedQty = n;
    t.pendingQty = num(t.qty) - n;
    if (diff > 0) {
      /* 上架量计入 FBA 可售 */
      const sku = arr(s[core.COLL.skus]).find(function (x) { return x.id === t.skuId; });
      if (sku) {
        sku.fbaAvailable = num(sku.fbaAvailable) + diff;
        sku.inTransit = Math.max(0, num(sku.inTransit) - diff);
        sku.updatedAt = now;
      }
    }
    t.status = n >= num(t.qty) ? 'listed' : (n > 0 ? 'receiving' : t.status);
    arr(t.nodes).forEach(function (nd) {
      if (nd.key === 'listing') nd.done = n >= num(t.qty);
      if (nd.key === 'sign') nd.done = n > 0 || nd.done;
    });
  }
  if (p.nodeKey) {
    arr(t.nodes).forEach(function (nd) {
      if (nd.key === p.nodeKey) { nd.done = true; nd.at = now.slice(0, 10); }
    });
  }
  if (p.etaListed) t.etaListed = p.etaListed;
  if (p.note) {
    t.logs = arr(t.logs);
    t.logs.push({ at: now, actor: '我', text: String(p.note).slice(0, 500) });
  }
  t.updatedAt = now;
  store.save(s);
  return { ok: true, tracking: t };
}

/* ================= 策略配置 ================= */
function configGet() {
  let s = core.load();
  if (!arr(s.skus).length) {
    try { require('./supply-seed').seed(); s = core.load(); } catch (e) { /* 忽略 */ }
  }
  const st = arr(s.strategy);
  return {
    ok: true,
    strategies: st.length ? st : core.DEFAULT_STRATEGY,
    defaults: core.DEFAULT_PARAMS,
    lifecycle: core.LIFECYCLE,
    suppliers: arr(s.suppliers),
    logistics: arr(s.logistics),
    skus: arr(s.skus).map(function (x) {
      return { id: x.id, name: x.name, sku: x.sku, site: x.site, lifecycle: x.lifecycle,
        strategyId: x.strategyId, supplier: x.supplier,
        boxQty: x.boxQty, boxWeight: x.boxWeight,
        boxLength: x.boxLength, boxWidth: x.boxWidth, boxHeight: x.boxHeight,
        unitWeight: x.unitWeight, transportAttrs: arr(x.transportAttrs),
        missingPack: !num(x.boxQty) || !num(x.boxWeight) || !num(x.boxLength) };
    }),
    alerts: arr(s.alerts).length ? s.alerts : DEFAULT_ALERTS,
    tasks: arr(s.tasks).length ? s.tasks : DEFAULT_TASKS
  };
}

/* 预警规则默认值（用户文档里的 6 条） */
const DEFAULT_ALERTS = [
  { id: 'a1', cond: '可售库存低于 7 天', level: 'red', action: '立即推送', en: true },
  { id: 'a2', cond: '预计货件上架前断货', level: 'red', action: '生成补货建议', en: true },
  { id: 'a3', cond: '工厂延期超过 3 天', level: 'orange', action: '重新计算风险', en: true },
  { id: 'a4', cond: '库存超过 120 天', level: 'amber', action: '生成清库存建议', en: true },
  { id: 'a5', cond: '签收 7 天未完成上架', level: 'orange', action: '提醒核查', en: true },
  { id: 'a6', cond: '活动前 30 天库存不足', level: 'red', action: '生成活动备货计划', en: true }
];

const DEFAULT_TASKS = [
  { id: 't1', when: '每天 09:00', what: '检查库存健康情况', en: true },
  { id: 't2', when: '每天 09:30', what: '检查在途货件异常', en: true },
  { id: 't3', when: '每周一', what: '生成未来 90 天备货计划', en: true },
  { id: 't4', when: '每周三', what: '生成本周发货建议', en: false },
  { id: 't5', when: '活动前 30 天', what: '检查活动备货情况', en: false }
];

/* 保存某一类配置：strategy / supplier / logistics / alert / task / skuStrategy */
function configSave(p) {
  p = p || {};
  const kind = p.kind;
  const s = store.load();
  const now = new Date().toISOString();

  if (kind === 'strategy') {
    const row = Object.assign({}, p.data || {});
    row.name = String(row.name || '').trim();
    /* trim 后再判空：只有空格也算空 */
    if (!row.name) return { ok: false, error: '策略名称不能为空' };
    const list = arr(s[core.COLL.strategy]);
    if (row.id) {
      const i = list.findIndex(function (x) { return x.id === row.id; });
      if (i >= 0) list[i] = Object.assign({}, list[i], row, { updatedAt: now });
      else list.push(Object.assign({ id: U.id('stg'), createdAt: now }, row));
    } else {
      row.id = U.id('stg');
      row.createdAt = now;
      list.push(row);
    }
    s[core.COLL.strategy] = list;
    store.save(s);
    return { ok: true, strategies: list };
  }

  if (kind === 'supplier') {
    const row = Object.assign({}, p.data || {});
    row.name = String(row.name || '').trim();
    if (!row.name) return { ok: false, error: '供应商名称不能为空' };
    const list = arr(s[core.COLL.suppliers]);
    if (row.id) {
      const i = list.findIndex(function (x) { return x.id === row.id; });
      if (i >= 0) list[i] = Object.assign({}, list[i], row);
    } else {
      row.id = U.id('sup');
      list.push(row);
    }
    s[core.COLL.suppliers] = list;
    store.save(s);
    return { ok: true, suppliers: list };
  }

  if (kind === 'logistics') {
    const row = Object.assign({}, p.data || {});
    row.carrier = String(row.carrier || '').trim();
    if (!row.carrier) return { ok: false, error: '物流商不能为空' };
    if (!num(row.days) || !num(row.price)) return { ok: false, error: '时效与报价必须大于 0' };
    const list = arr(s[core.COLL.logistics]);
    if (row.id) {
      const i = list.findIndex(function (x) { return x.id === row.id; });
      if (i >= 0) list[i] = Object.assign({}, list[i], row);
    } else {
      row.id = U.id('lg');
      list.push(row);
    }
    s[core.COLL.logistics] = list;
    store.save(s);
    return { ok: true, logistics: list };
  }

  if (kind === 'alert') {
    const list = arr(p.list);
    s[core.COLL.alerts] = list.map(function (x, i) {
      return Object.assign({}, x, { id: x.id || ('a' + (i + 1)) });
    });
    store.save(s);
    return { ok: true, alerts: s[core.COLL.alerts] };
  }

  if (kind === 'task') {
    const list = arr(p.list);
    s[core.COLL.tasks] = list.map(function (x, i) {
      return Object.assign({}, x, { id: x.id || ('t' + (i + 1)) });
    });
    store.save(s);
    return { ok: true, tasks: s[core.COLL.tasks] };
  }

  /* 单个 SKU 绑定策略 / 改包装参数 */
  if (kind === 'sku') {
    const row = arr(s[core.COLL.skus]).find(function (x) { return x.id === p.skuId; });
    if (!row) return { ok: false, error: 'SKU 不存在' };
    ['strategyId', 'supplier'].forEach(function (k) {
      if (p.data && p.data[k] !== undefined) row[k] = p.data[k];
    });
    ['boxQty', 'boxWeight', 'boxLength', 'boxWidth', 'boxHeight', 'unitWeight'].forEach(function (k) {
      if (p.data && p.data[k] !== undefined) row[k] = num(p.data[k]);
    });
    if (p.data && p.data.transportAttrs !== undefined) row.transportAttrs = arr(p.data.transportAttrs);
    row.updatedAt = now;
    store.save(s);
    return { ok: true, sku: row };
  }

  return { ok: false, error: '未知配置类型：' + kind };
}

/* 单独刷新简报（用户点「重新分析」时用，不必重算整个总览） */
async function refreshBrief(p) {
  const s = core.load();
  if (!arr(s.skus).length) {
    try { require('./supply-seed').seed(); } catch (e) { /* 忽略 */ }
  }
  const s2 = core.load();
  const rows = arr(s2.skus).map(enrich).map(function (r) {
    const st = core.stockStatus(r);
    return Object.assign(r, { status: st.key, tags: st.tags, daysLeft: st.days,
      statusLabel: core.STATUS[st.key].label });
  });
  const base = buildBrief(rows);
  const res = await explainBrief(rows, base);
  return { ok: true, brief: res.brief, ai: res.ai, reason: res.reason || null, at: new Date().toISOString() };
}

module.exports = { overview, skuDetail, calcBatch, listPlans, savePlan, confirmPlan, refreshBrief,
  shipPool, shipCompare, shipPacking, confirmShip,
  poList, poUpdate, trackList, trackUpdate,
  configGet, configSave, DEFAULT_ALERTS, DEFAULT_TASKS };
