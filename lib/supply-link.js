/* 跨 Agent 联动
 *
 * 用户要解决的问题：
 *   「广告助手准备提高预算时，能不能先检查库存够不够支撑预计销量？
 *     备货助手发现某产品要断货，能不能提醒广告助手降预算？」
 *
 * 做法：不自作主张去改别人的数据，而是提供「可被调用的检查能力」+「双向告警」。
 *   - checkStockForGrowth：给定 ASIN/产品 + 预计增长比例，回答"库存撑不撑得住"
 *   - crossAlert：把本模块的断货风险推给其他 Agent（广告/活动/监控）
 *   - 所有结论都基于 supply-core 的真实计算，不估不猜。
 */
'use strict';
const core = require('./supply-core');
const store = require('./store');

function arr(x) { return Array.isArray(x) ? x : []; }
function num(x, d) { const n = Number(x); return isFinite(n) ? n : (d || 0); }

/* 找产品：支持按 SKU / ASIN / 名称模糊匹配 */
function findSku(q) {
  const s = core.load();
  const key = String(q || '').trim().toLowerCase();
  if (!key) return null;
  const list = arr(s.skus);
  return list.find(function (x) { return String(x.sku).toLowerCase() === key; }) ||
    list.find(function (x) { return String(x.asin || '').toLowerCase() === key; }) ||
    list.find(function (x) { return String(x.id) === String(q); }) ||
    list.find(function (x) { return String(x.name).toLowerCase().indexOf(key) >= 0; }) ||
    null;
}

/* ---------------- 核心能力：这个产品加量后库存撑得住吗 ----------------
 * 参数：
 *   skuOrAsin  产品标识
 *   growth     销量增长倍数（1.3 = 增长 30%），或 days 天数
 * 返回：能否支撑、能撑多少天、建议动作。
 * 这是让「广告助手加预算前先问一句」真正可用的接口。
 */
function checkStockForGrowth(p) {
  p = p || {};
  const sku = findSku(p.sku || p.asin || p.skuId);
  if (!sku) {
    return { ok: false, error: '找不到产品：' + (p.sku || p.asin || p.skuId || '（未提供）'),
      hint: '请用 SKU、ASIN 或产品名称指定，例如 "ANK-VIMOC-JP" 或 "VIMO"' };
  }
  const base = num(sku.dailyAvg);
  const growth = num(p.growth, 1);
  if (growth <= 0) return { ok: false, error: 'growth 必须大于 0' };
  const newDaily = Math.round(base * growth * 10) / 10;

  const pr = core.paramsOf(sku);
  const avail = num(sku.fbaAvailable) + num(sku.fbaReserved);
  const daysAtNew = newDaily > 0 ? Math.floor(avail / newDaily) : 999;
  const daysAtBase = base > 0 ? Math.floor(avail / base) : 999;
  const lead = num(pr.productionDays) + num(pr.domesticDays) + num(pr.intlDays) + num(pr.fbaInboundDays);

  /* 在途与在产会陆续到货，算上它们才算"能不能撑过去" */
  const inbound = num(sku.inTransit) + num(sku.inProduction);
  const totalSupply = avail + inbound;
  const daysWithAll = newDaily > 0 ? Math.floor(totalSupply / newDaily) : 999;

  const canSupport = daysAtNew >= lead;
  let verdict, advice;
  if (canSupport) {
    verdict = 'ok';
    advice = '按当前增长，FBA 可售能撑 ' + daysAtNew + ' 天，覆盖补货周期 ' + lead + ' 天，可以放量。';
  } else if (daysWithAll >= lead) {
    verdict = 'tight';
    advice = 'FBA 可售只够 ' + daysAtNew + ' 天，短于补货周期 ' + lead + ' 天；' +
      '算上在途与在产共 ' + inbound + ' 件后能撑 ' + daysWithAll + ' 天，可以放量但必须盯住到货时间。';
  } else {
    verdict = 'insufficient';
    advice = 'FBA 可售只够 ' + daysAtNew + ' 天，即使在途+在产全到齐也只能撑 ' + daysWithAll +
      ' 天，仍短于补货周期 ' + lead + ' 天。不建议此时提高预算或加大推广，先把货补上。';
  }

  /* 安全放量上限：让库存能撑住补货周期，反推日销上限 */
  const safeDaily = lead > 0 ? Math.floor(totalSupply / lead) : newDaily;
  const safeGrowth = base > 0 ? Math.round(safeDaily / base * 100) / 100 : null;

  return {
    ok: true,
    verdict: verdict, canSupport: canSupport,
    sku: { id: sku.id, sku: sku.sku, asin: sku.asin, name: sku.name, site: sku.site },
    numbers: {
      baseDaily: base, newDaily: newDaily, growth: growth,
      fbaAvailable: avail, inbound: inbound, totalSupply: totalSupply,
      daysAtBase: daysAtBase, daysAtNew: daysAtNew, daysWithAll: daysWithAll,
      leadTime: lead, safeDailyCap: safeDaily, safeGrowthCap: safeGrowth
    },
    advice: advice,
    basis: [
      { label: '当前日均销量', value: base + ' 件/天' },
      { label: '假设增长后日销', value: newDaily + ' 件/天（×' + growth + '）' },
      { label: 'FBA 可售（含预留）', value: avail + ' 件' },
      { label: '在途 + 在产', value: inbound + ' 件' },
      { label: '补货提前期', value: lead + ' 天' },
      { label: '增长后可售天数', value: daysAtNew + ' 天' }
    ]
  };
}

/* ---------------- 反向提醒：断货风险 → 通知其他 Agent ----------------
 * 只生成"提醒内容"，不直接改广告预算（那是越权）。
 * 由 Agent 或用户决定要不要执行。
 */
const TARGET_AGENTS = {
  ads: { key: 'ads', name: '广告优化助手', why: '断货期间继续投放会浪费预算，且拉低 listing 权重' },
  promo: { key: 'promo', name: '新品推广助手', why: '推广节奏需要同步放缓，避免给断货链接引流' },
  keyword: { key: 'keyword', name: '关键词监控助手', why: '断货会导致排名下滑，需要记录基线便于恢复' },
  calendar: { key: 'calendar', name: '活动日历', why: '活动前库存不足要提前调整活动计划' }
};

function crossAlert(p) {
  p = p || {};
  const s = core.load();
  const rows = arr(s.skus).map(function (sku) {
    const st = core.stockStatus(sku);
    return Object.assign({}, sku, { tags: st.tags, daysLeft: st.days });
  });
  const risky = rows.filter(function (r) { return r.tags.indexOf('risk') >= 0; })
    .sort(function (a, b) { return a.daysLeft - b.daysLeft; });

  if (!risky.length) {
    return { ok: true, alerts: [], message: '当前没有断货风险产品，无需通知其他助手' };
  }

  const alerts = risky.map(function (r) {
    /* 按紧急程度推荐要通知谁 */
    const targets = [];
    if (r.daysLeft <= 15) targets.push(TARGET_AGENTS.ads);
    if (r.lifecycle === 'new' || r.lifecycle === 'grow') targets.push(TARGET_AGENTS.promo);
    targets.push(TARGET_AGENTS.keyword);
    if (r.daysLeft <= 30) targets.push(TARGET_AGENTS.calendar);

    return {
      skuId: r.id, sku: r.sku, asin: r.asin, name: r.name, site: r.site,
      daysLeft: r.daysLeft, fbaAvailable: r.fbaAvailable, dailyAvg: r.dailyAvg,
      level: r.daysLeft <= 7 ? 'red' : 'orange',
      headline: r.name + '（' + r.site + '）预计 ' + r.daysLeft + ' 天后断货',
      targets: targets,
      /* 给广告助手的具体建议，带数字，Agent 可直接引用 */
      adAdvice: r.daysLeft <= 7
        ? '建议立即降低该 ASIN 广告预算或暂停投放：只剩 ' + r.daysLeft + ' 天库存，继续放量只会把预算花在无法交付的流量上。'
        : '建议暂缓提高该 ASIN 预算：库存可售 ' + r.daysLeft + ' 天，加量前请先确认补货到货时间。'
    };
  });
  return { ok: true, alerts: alerts, count: alerts.length };
}

/* ---------------- 活动备货：活动前库存够不够 ----------------
 * 用户文档里的场景：日本站做 7 天活动，预计销量翻 3 倍，库存够不够。
 */
function checkPromo(p) {
  p = p || {};
  const site = String(p.site || '').toUpperCase();
  const promoDays = num(p.promoDays, 7);
  const multiply = num(p.multiply, 3);
  const s = core.load();
  const list = arr(s.skus).filter(function (x) { return !site || String(x.site).toUpperCase() === site; });
  if (!list.length) return { ok: false, error: '该站点下没有产品：' + (site || '（未指定）') };

  const need = [];
  const enough = [];
  let totalExtra = 0;
  list.forEach(function (sku) {
    const st = core.stockStatus(sku);
    const base = num(sku.dailyAvg);
    const promoDaily = base * multiply;
    const extra = Math.max(0, Math.round((promoDaily - base) * promoDays));
    const avail = num(sku.fbaAvailable) + num(sku.fbaReserved);
    const canCover = avail >= promoDaily * promoDays;
    const row = {
      skuId: sku.id, sku: sku.sku, name: sku.name, site: sku.site,
      baseDaily: base, promoDaily: Math.round(promoDaily * 10) / 10,
      fbaAvailable: avail, daysLeft: st.days,
      promoNeed: Math.round(promoDaily * promoDays), extra: extra,
      canCover: canCover, inbound: num(sku.inTransit) + num(sku.inProduction)
    };
    if (canCover) enough.push(row); else { need.push(row); totalExtra += extra; }
  });

  /* 活动期的补货建议：缺口按空运时效倒推能不能赶上 */
  need.forEach(function (r) {
    r.urgent = r.daysLeft < num(core.paramsOf(core.getSku(r.skuId)).intlDays);
    r.advice = r.urgent
      ? '可售仅 ' + r.daysLeft + ' 天，赶上海运已来不及，建议空运 ' + r.extra + ' 件'
      : '建议提前海运补 ' + r.extra + ' 件，并确认能在活动开始前上架';
  });

  return {
    ok: true, site: site, promoDays: promoDays, multiply: multiply,
    summary: {
      total: list.length, enough: enough.length, needShip: need.length,
      totalExtra: totalExtra
    },
    need: need, enough: enough,
    message: need.length
      ? '活动期共 ' + list.length + ' 个 SKU，' + enough.length + ' 个库存充足，' +
        need.length + ' 个需要提前补货，合计需额外发货 ' + totalExtra + ' 件。'
      : '活动期共 ' + list.length + ' 个 SKU，库存均充足。'
  };
}

/* ---------------- 统一入口：给 Agent 用 ----------------
 * Agent 说「广告要加 30% 预算，库存够吗」→ 调这个。
 */
function capabilityMenu() {
  return {
    ok: true,
    tools: [
      { key: 'checkStockForGrowth', name: '库存能否支撑放量',
        usage: '当准备提高广告预算、加大推广、参加活动导致销量上涨前调用',
        params: { sku: 'SKU 或 ASIN 或产品名', growth: '预计增长倍数，默认 1' },
        example: '问：VIMO C 广告要加 30% 预算，库存撑得住吗？' },
      { key: 'checkPromo', name: '活动备货检查',
        usage: '当要安排促销活动、秒杀、Prime Day 时调用',
        params: { site: '站点代码', promoDays: '活动天数', multiply: '预计销量倍数' },
        example: '问：日本站下月做 7 天活动，销量翻 3 倍，库存够不够？' },
      { key: 'crossAlert', name: '断货风险通知其他助手',
        usage: '当本模块发现断货风险，需要提醒广告/推广/关键词助手时调用',
        params: {},
        example: '问：哪些产品要断货了，需要提醒广告助手降预算？' }
    ]
  };
}

module.exports = { checkStockForGrowth, crossAlert, checkPromo, capabilityMenu, findSku, TARGET_AGENTS };
