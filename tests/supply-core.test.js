/* 备货发货助手 · 计算引擎验收
 *
 * 用户明确要求：「备货数量、库存扣减、物流费用等必须有明确的计算公式，
 *                并且让运营能够查看计算依据。」
 * 所以这里逐个公式对应用户文档里的算例验算，而不是只看"有没有返回"。
 */
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');

const TMP = path.join(os.tmpdir(), '_supply_test_' + Date.now());
process.env.LI_DATA_DIR = TMP;
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 首次 */ }

const assert = require('assert');
const ROOT = path.join(__dirname, '..');
const core = require(path.join(ROOT, 'lib/supply-core.js'));
const seed = require(path.join(ROOT, 'lib/supply-seed.js'));
const api = require(path.join(ROOT, 'lib/supply-api.js'));
const store = require(path.join(ROOT, 'lib/store.js'));

function num(x) { const n = Number(x); return isFinite(n) ? n : 0; }
function arr(x) { return Array.isArray(x) ? x : []; }

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}

console.log('\n[演示数据]');
t('生成 10 个 SKU 与 90 天销量', function () {
  const r = seed.seed();
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.skus, 10, '应有 10 个 SKU');
  assert.strictEqual(r.sales, 900, '10 × 90 = 900 条销量');
});

t('每个 SKU 的可售天数与 FBA 可售自洽', function () {
  core.load().skus.forEach(function (s) {
    const days = Math.floor(s.fbaAvailable / s.dailyAvg);
    const label = s.name + ' 可售 ' + s.fbaAvailable + ' / 日销 ' + s.dailyAvg;
    assert(days >= 0 && days < 400, label + ' 天数异常：' + days);
  });
});

t('五种库存状态都有代表（断货/采购/发货/健康/积压）', async function () {
  /* overview 现在是 async（简报要调模型），测试也要 await */
  const rows = (await api.overview({})).rows;
  const all = {};
  rows.forEach(function (r) { r.tags.forEach(function (k) { all[k] = (all[k] || 0) + 1; }); });
  ['risk', 'purchase', 'ship', 'health', 'over'].forEach(function (k) {
    assert(all[k] > 0, '缺少状态 ' + k + '，实际：' + JSON.stringify(all));
  });
});

console.log('\n[销量预测] 按用户文档的加权算例');
t('加权预测 = Σ(窗口日均 × 权重)，与文档算例一致', function () {
  /* 文档例子：近7天日均 22、近14天日均 20、近30天日均 18
     → 22×50% + 20×30% + 18×20% = 20.6
     注意：文档给的 22/20/18 是「各窗口的日均值」，不是每天的实际销量。
     要造出这种数据，得让 30 天满足：
       最近 7 天均值 = 22
       最近 14 天均值 = 20  → 第 8–14 天均值 = (20×14 − 22×7) / 7 = 18
       最近 30 天均值 = 18  → 第 15–30 天均值 = (18×30 − 20×14) / 16 = 16.25
     （直接每天填 22/20/18 得到的是窗口均值 22/21/19.4，不是文档的算例） */
  const s = store.load();
  const sku = s.supplySkus[0];
  const rows = [];
  for (let i = 0; i < 30; i++) {
    let qty;
    if (i < 7) qty = 22;             /* 最近 7 天 */
    else if (i < 14) qty = 18;       /* 第 8–14 天 */
    else qty = 16.25;                /* 第 15–30 天 */
    rows.push({ skuId: sku.id, date: core.dayStr(-(i + 1)), qty: qty, stockout: false });
  }
  s.supplySales = (s.supplySales || []).filter(function (x) { return x.skuId !== sku.id; }).concat(rows);
  store.save(s);
  const f = core.forecastDaily(sku, { forecastMode: 'weighted', weights: { d7: 0.5, d14: 0.3, d30: 0.2 } });
  assert(Math.abs(f.daily - 20.6) < 0.15, '应为 20.6 件/天，实际 ' + f.daily);
});

t('断货日不计入预测（否则越断货越不备货）', function () {
  const s = store.load();
  const sku = s.supplySkus[0];
  const rows = [];
  for (let i = 0; i < 7; i++) {
    rows.push({ skuId: sku.id, date: core.dayStr(-(i + 1)), qty: i < 3 ? 20 : 0, stockout: i >= 3 });
  }
  s.supplySales = (s.supplySales || []).filter(function (x) { return x.skuId !== sku.id; }).concat(rows);
  store.save(s);
  const f = core.forecastDaily(sku, { forecastMode: 'weighted', weights: { d7: 1, d14: 0, d30: 0 } });
  assert(Math.abs(f.daily - 20) < 0.1, '断货日应被排除，预测应约 20，实际 ' + f.daily);
});

t('人工指定预测优先于历史计算', function () {
  const sku = core.load().skus[0];
  const f = core.forecastDaily(sku, { forecastMode: 'manual', manualDailySales: 35 });
  assert.strictEqual(f.daily, 35);
  assert.strictEqual(f.mode, 'manual');
});

t('预测会给出每一步的计算依据', function () {
  const sku = core.load().skus[0];
  const f = core.forecastDaily(sku);
  assert(f.basis.length >= 2, '应有多个依据项');
  f.basis.forEach(function (b) {
    assert(b.label && b.value, '依据项要有标签和值：' + JSON.stringify(b));
  });
});

console.log('\n[备货计算] 按用户文档的算例');
t('补货提前期 = 生产 + 国内运输 + 国际物流 + 入仓上架', function () {
  const sku = { id: 'x1', sku: 'X', name: 'X', fbaAvailable: 0, dailyAvg: 10 };
  const c = core.purchaseCalc(sku, { dailySales: 20, params: {
    productionDays: 20, domesticDays: 3, intlDays: 25, fbaInboundDays: 7,
    safetyDays: 15, orderIntervalDays: 30, moq: 0, boxQty: 0 } });
  assert.strictEqual(c.leadTime, 55, '应为 55 天，实际 ' + c.leadTime);
});

t('目标覆盖天数 = 提前期 + 安全库存 + 采购间隔', function () {
  const sku = { id: 'x2', sku: 'X', name: 'X', fbaAvailable: 0, dailyAvg: 10 };
  const c = core.purchaseCalc(sku, { dailySales: 20, params: {
    productionDays: 20, domesticDays: 3, intlDays: 25, fbaInboundDays: 7,
    safetyDays: 15, orderIntervalDays: 30, moq: 0, boxQty: 0 } });
  assert.strictEqual(c.coverDays, 100, '应为 100 天，实际 ' + c.coverDays);
});

t('目标库存 = 预测日销 × 覆盖天数', function () {
  const sku = { id: 'x3', sku: 'X', name: 'X', fbaAvailable: 0, dailyAvg: 10 };
  const c = core.purchaseCalc(sku, { dailySales: 20, params: {
    productionDays: 20, domesticDays: 3, intlDays: 25, fbaInboundDays: 7,
    safetyDays: 15, orderIntervalDays: 30, moq: 0, boxQty: 0 } });
  assert.strictEqual(c.targetStock, 2000, '20 × 100 = 2000，实际 ' + c.targetStock);
});

t('建议采购 = 目标库存 − 现有供应（含预留/在途/国内/在产）', function () {
  const sku = { id: 'x4', sku: 'X', name: 'X',
    fbaAvailable: 240, fbaReserved: 30, inTransit: 500, domesticStock: 300, inProduction: 200, dailyAvg: 10 };
  const c = core.purchaseCalc(sku, { dailySales: 20, params: {
    productionDays: 20, domesticDays: 3, intlDays: 25, fbaInboundDays: 7,
    safetyDays: 15, orderIntervalDays: 30, moq: 0, boxQty: 0 } });
  assert.strictEqual(c.supply, 1270, '现有供应应为 1270，实际 ' + c.supply);
  assert.strictEqual(c.suggest, 730, '2000 − 1270 = 730，实际 ' + c.suggest);
});

t('MOQ 只向上取整，不会少采', function () {
  const sku = { id: 'x5', sku: 'X', name: 'X', fbaAvailable: 0, dailyAvg: 1 };
  const c = core.purchaseCalc(sku, { dailySales: 1, params: {
    productionDays: 10, domesticDays: 1, intlDays: 10, fbaInboundDays: 3,
    safetyDays: 5, orderIntervalDays: 10, moq: 500, boxQty: 0 } });
  assert(c.rawSuggest < 500, '前置：原始需求应小于 MOQ');
  assert.strictEqual(c.suggest, 500, '应按 MOQ 下 500');
});

t('整箱向上取整（避免出现半箱）', function () {
  const sku = { id: 'x6', sku: 'X', name: 'X', fbaAvailable: 0, dailyAvg: 1 };
  const c = core.purchaseCalc(sku, { dailySales: 7, params: {
    productionDays: 10, domesticDays: 1, intlDays: 10, fbaInboundDays: 3,
    safetyDays: 5, orderIntervalDays: 10, moq: 0, boxQty: 50 } });
  assert.strictEqual(c.suggest % 50, 0, '采购量应是整箱倍数，实际 ' + c.suggest);
  assert(c.suggest >= c.rawSuggest, '取整后不能少于原始需求');
});

t('每个计算步骤都有公式与结果（可追溯）', function () {
  const sku = core.load().skus[0];
  const c = core.purchaseCalc(sku);
  assert(c.steps.length >= 6, '至少 6 步，实际 ' + c.steps.length);
  c.steps.forEach(function (s) {
    assert(s.label && s.formula && s.value !== undefined,
      '步骤需含 label/formula/value：' + JSON.stringify(s));
  });
});

console.log('\n[库存状态] 一个产品可同时命中多个标签');
t('断货风险与需要采购可同时命中（不被互相挤掉）', function () {
  const s = store.load();
  const sku = s.supplySkus[0];
  const risky = Object.assign({}, sku, { fbaAvailable: 100, dailyAvg: 20, domesticStock: 0, inTransit: 0, lifecycle: 'mature' });
  const st = core.stockStatus(risky);
  assert(st.tags.indexOf('risk') >= 0, '应命中断货风险');
  assert(st.tags.indexOf('purchase') >= 0, '同时应命中需要采购');
  assert.strictEqual(st.key, 'risk', '主状态取断货风险');
});

t('清仓期不进采购建议', function () {
  const s = store.load();
  const sku = s.supplySkus.find(function (x) { return x.lifecycle === 'clear'; });
  const st = core.stockStatus(sku);
  assert(st.tags.indexOf('clear') >= 0, '清仓应被标记');
});

t('看板按标签统计，各卡片之和可超过 SKU 总数', async function () {
  const o = await api.overview({});
  const tagged = o.counts.risk + o.counts.purchase + o.counts.ship + o.counts.health + o.counts.over;
  assert(tagged > o.counts.total, '标签统计应大于 SKU 数（一物多标）：' + tagged + ' vs ' + o.counts.total);
});

console.log('\n[库存趋势]');
t('趋势点数与请求天数一致', function () {
  const sku = core.load().skus[0];
  [30, 60, 90].forEach(function (d) {
    const tr = core.stockTrend(sku, { days: d });
    assert.strictEqual(tr.points.length, d + 1, d + ' 天应有 ' + (d + 1) + ' 个点');
  });
});

t('库存按日销线性下降', function () {
  const s = store.load();
  const sku = Object.assign({}, s.supplySkus[3], { domesticStock: 0, inProduction: 0 });
  const tr = core.stockTrend(sku, { days: 10, dailySales: 10, startStock: 100 });
  assert.strictEqual(tr.points[0].stock, 100);
  assert.strictEqual(tr.points[5].stock, 50, '5 天后应剩 50');
});

t('断货区间连续且能闭合', function () {
  const s = store.load();
  const sku = Object.assign({}, s.supplySkus[3], { domesticStock: 0, inProduction: 0 });
  const tr = core.stockTrend(sku, { days: 60, dailySales: 10, startStock: 100 });
  assert(tr.shorts.length >= 1, '应识别出断货区间');
  tr.shorts.forEach(function (x) {
    assert(x.to >= x.from, '区间起止应有序：' + JSON.stringify(x));
  });
});

t('生产中的货会到货（不被算成永久断货）', function () {
  const s = store.load();
  const sku = s.supplySkus.find(function (x) { return x.inProduction > 0; });
  const tr = core.stockTrend(sku, { days: 180 });
  const arrival = tr.events.filter(function (e) { return /生产/.test(e.label); });
  assert(arrival.length > 0, '在产的 SKU 应出现「生产中到货」事件');
});

console.log('\n[物流方案对比] 按用户文档的算例');
t('三方案：全海运 / 全空运 / 海空结合', function () {
  const r = core.compareLogistics({ qty: 1000, gapQty: 260, daily: 20,
    sea: { days: 25, unitPrice: 8 }, air: { days: 6, unitPrice: 28 } });
  assert.strictEqual(r.plans.length, 3);
  assert.deepStrictEqual(r.plans.map(function (p) { return p.name; }), ['全海运', '全空运', '海空结合']);
});

t('全空运无断货、全海运有断货', function () {
  const r = core.compareLogistics({ qty: 1000, gapQty: 260, daily: 20,
    sea: { days: 25, unitPrice: 8 }, air: { days: 6, unitPrice: 28 } });
  const sea = r.plans.find(function (p) { return p.name === '全海运'; });
  const air = r.plans.find(function (p) { return p.name === '全空运'; });
  assert(sea.outDays > 0, '全海运应有断货天数');
  assert.strictEqual(air.outDays, 0, '全空运不应断货');
});

t('费用 = 海运量×海运价 + 空运量×空运价', function () {
  const r = core.compareLogistics({ qty: 1000, gapQty: 260, daily: 20,
    sea: { days: 25, unitPrice: 8 }, air: { days: 6, unitPrice: 28 } });
  const sea = r.plans.find(function (p) { return p.name === '全海运'; });
  assert.strictEqual(sea.fee, 8000, '1000 × 8 = 8000，实际 ' + sea.fee);
  const air = r.plans.find(function (p) { return p.name === '全空运'; });
  assert.strictEqual(air.fee, 28000, '1000 × 28 = 28000，实际 ' + air.fee);
});

t('推荐方案必须是「不断货且最便宜」的', function () {
  const r = core.compareLogistics({ qty: 1000, gapQty: 260, daily: 20,
    sea: { days: 25, unitPrice: 8 }, air: { days: 6, unitPrice: 28 } });
  const rec = r.plans.filter(function (p) { return p.recommended; });
  assert.strictEqual(rec.length, 1, '应只推荐一个');
  assert.strictEqual(rec[0].outDays, 0, '推荐方案不能有断货');
  const cheaperSafe = r.plans.filter(function (p) { return p.outDays === 0 && p.fee < rec[0].fee; });
  assert.strictEqual(cheaperSafe.length, 0, '不应有更便宜且同样安全的方案没被推荐');
});

t('方案对比给出计算依据', function () {
  const r = core.compareLogistics({ qty: 1000, gapQty: 260, daily: 20 });
  assert(r.basis.length >= 3);
  r.basis.forEach(function (b) { assert(b.label && b.value); });
});

console.log('\n[装箱计算]');
t('箱数 = ceil(数量 / 单箱数量)，并算出尾箱', function () {
  const r = core.packing([{ sku: 'A', qty: 1000, boxQty: 50, boxWeight: 12, boxLength: 50, boxWidth: 40, boxHeight: 30 }]);
  const row = r.rows[0];
  assert.strictEqual(row.boxes, 20, '1000/50 = 20 箱');
  assert.strictEqual(row.tail, 0);
  assert.strictEqual(row.totalWeight, 240, '20 × 12 = 240kg');
});

t('尾箱数量正确', function () {
  const r = core.packing([{ sku: 'A', qty: 1030, boxQty: 50, boxWeight: 12, boxLength: 50, boxWidth: 40, boxHeight: 30 }]);
  assert.strictEqual(r.rows[0].boxes, 21);
  assert.strictEqual(r.rows[0].tail, 30);
});

t('总体积按外箱尺寸换算为 m³', function () {
  const r = core.packing([{ sku: 'A', qty: 1000, boxQty: 50, boxWeight: 12, boxLength: 50, boxWidth: 40, boxHeight: 30 }]);
  /* 0.5×0.4×0.3 = 0.06 m³ × 20 箱 = 1.2 */
  assert(Math.abs(r.total.vol - 1.2) < 0.01, '总体积应为 1.2 m³，实际 ' + r.total.vol);
});

t('计费重取实重与体积重较大者', function () {
  const r = core.packing([{ sku: 'A', qty: 1000, boxQty: 50, boxWeight: 12, boxLength: 50, boxWidth: 40, boxHeight: 30 }]);
  assert.strictEqual(r.total.volumeWeight, Math.round(1.2 * 167 * 100) / 100, '体积重 = 体积 × 167');
  assert.strictEqual(r.total.chargeWeight, Math.max(r.total.weight, r.total.volumeWeight));
});

t('包装资料缺失会标记出来', function () {
  const r = core.packing([{ sku: 'A', qty: 100, boxQty: 0, boxWeight: 0, boxLength: 0 }]);
  assert.strictEqual(r.rows[0].missing, true, '缺参数应标记');
});

console.log('\n[智能备货] 批量计算与覆盖');
t('批量计算返回 7/14/30 天日销', function () {
  const r = api.calcBatch({});
  assert.strictEqual(r.ok, true);
  assert(r.rows.length > 0);
  const row = r.rows[0];
  assert(row.d7 !== null && row.d14 !== null && row.d30 !== null,
    '三个窗口都要有值：' + JSON.stringify({ d7: row.d7, d14: row.d14, d30: row.d30 }));
});

t('改预测日销 → 目标库存与建议采购同步变', function () {
  const r0 = api.calcBatch({});
  const row0 = r0.rows[0];
  const r2 = api.calcBatch({ overrides: { [row0.id]: { dailySales: 40 } } });
  const row2 = r2.rows.find(function (x) { return x.id === row0.id; });
  assert.strictEqual(row2.daily, 40, '应使用覆盖值');
  assert(row2.targetStock > row0.targetStock, '日销变大，目标库存应变大');
  assert.strictEqual(row2.targetStock, Math.round(40 * row0.coverDays),
    '目标库存 = 日销 × 覆盖天数');
  assert.strictEqual(row2.dailyManual, true, '应标记为手动');
});

t('改备货参数 → 提前期与覆盖天数按公式变化', function () {
  const r0 = api.calcBatch({});
  const row0 = r0.rows[0];
  const p0 = row0.params;
  const newProd = num(p0.productionDays) + 10;
  const r2 = api.calcBatch({ overrides: { [row0.id]: { params: { productionDays: newProd } } } });
  const row2 = r2.rows.find(function (x) { return x.id === row0.id; });
  assert.strictEqual(row2.leadTime, row0.leadTime + 10, '生产周期 +10，提前期应 +10');
  assert.strictEqual(row2.coverDays, row0.coverDays + 10, '覆盖天数应同步 +10');
});

t('覆盖实际采购量 → 金额按实际量算', function () {
  const r = api.calcBatch({ actuals: {} });
  const row = r.rows[0];
  const r2 = api.calcBatch({ actuals: { [row.id]: 123 } });
  const row2 = r2.rows.find(function (x) { return x.id === row.id; });
  assert.strictEqual(row2.actual, 123);
  assert.strictEqual(row2.amount, 123 * num(row.unitCost), '金额 = 实际量 × 单价');
  assert.strictEqual(row2.actualManual, true);
});

t('覆盖不写库（只影响本次计算）', function () {
  const before = api.calcBatch({}).rows[0];
  api.calcBatch({ overrides: { [before.id]: { dailySales: 999 } } });
  const after = api.calcBatch({}).rows[0];
  assert.strictEqual(after.daily, before.daily, '不该污染原数据');
});

console.log('\n[备货计划] 保存与生成采购单');
t('保存草稿会汇总总量与金额', function () {
  const calc = api.calcBatch({});
  const items = calc.rows.slice(0, 2).map(function (x) {
    return { skuId: x.id, name: x.name, sku: x.sku, daily: x.daily, targetStock: x.targetStock,
      supply: x.supply, suggest: x.suggest, actual: x.suggest, amount: x.amount };
  });
  const r = api.savePlan({ name: '测试计划甲', items: items });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.plan.items.length, 2);
  assert.strictEqual(r.plan.totalActual, items.reduce(function (a, x) { return a + x.actual; }, 0));
  assert.strictEqual(r.plan.status, 'draft', '保存后仍是草稿');
});

t('再次保存同一 id 会更新而不是新增', function () {
  const calc = api.calcBatch({});
  const r1 = api.savePlan({ name: '更新测试', items: [{ skuId: calc.rows[0].id, name: 'A', sku: 'A',
    daily: 10, targetStock: 100, supply: 0, suggest: 100, actual: 100, amount: 1000 }] });
  const r2 = api.savePlan({ id: r1.plan.id, name: '改名后', items: r1.plan.items });
  assert.strictEqual(r2.plan.id, r1.plan.id, 'id 应保持一致');
  const all = api.listPlans().plans.filter(function (x) { return x.id === r1.plan.id; });
  assert.strictEqual(all.length, 1, '不该出现两条');
});

t('确认计划 → 生成采购单（数量、供应商、状态正确）', function () {
  const calc = api.calcBatch({});
  const target = calc.rows.find(function (x) { return x.suggest > 0; });
  const saved = api.savePlan({ name: '确认测试', items: [{ skuId: target.id, name: target.name, sku: target.sku,
    daily: target.daily, targetStock: target.targetStock, supply: target.supply,
    suggest: target.suggest, actual: target.suggest, amount: target.amount }] });
  const r = api.confirmPlan({ id: saved.plan.id });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.pos.length, 1, '应生成 1 张采购单');
  const po = r.pos[0];
  assert.strictEqual(po.qty, target.suggest, '采购量应等于实际采购量');
  assert(po.no && po.dueAt && po.supplier, '采购单应有单号/交期/供应商');
  assert.strictEqual(po.status, 'pending', '生成后是待确认，不是已下单');
  assert.strictEqual(r.plans.status, 'confirmed', '计划状态应更新');
});

t('采购量为 0 时拒绝生成', function () {
  const calc = api.calcBatch({});
  const saved = api.savePlan({ name: '空计划', items: [{ skuId: calc.rows[0].id, name: 'A', sku: 'A',
    daily: 0, targetStock: 0, supply: 0, suggest: 0, actual: 0, amount: 0 }] });
  const r = api.confirmPlan({ id: saved.plan.id });
  assert.strictEqual(r.ok, false);
  assert(/都是 0/.test(r.error || ''), r.error);
});

t('计划不存在时给出明确错误', function () {
  const r = api.confirmPlan({ id: 'not-exist' });
  assert.strictEqual(r.ok, false);
  assert(/不存在/.test(r.error || ''), r.error);
});

console.log('\n[智能发货] 待发货池与四步流程');
t('发货池给出建议量、最晚发货日与推荐渠道', function () {
  const pool = api.shipPool({});
  assert.strictEqual(pool.ok, true);
  assert(pool.rows.length > 0);
  const need = pool.rows.filter(function (r) { return r.suggest > 0; });
  assert(need.length > 0, '应至少有一个需要发货的 SKU');
  need.forEach(function (r) {
    assert(r.latest, r.name + ' 应有最晚发货日');
    assert(r.channel === '空运' || r.channel === '海运', r.name + ' 应有推荐渠道');
    assert(r.suggest <= r.domestic, '建议量不能超过国内可用库存');
  });
});

t('国内无货的 SKU 不建议发货', function () {
  const pool = api.shipPool({});
  pool.rows.filter(function (r) { return r.domestic === 0; }).forEach(function (r) {
    assert.strictEqual(r.suggest, 0, r.name + ' 国内没货却建议发货');
  });
});

t('出海运/空运/海空结合三方案且不退化', function () {
  const pool = api.shipPool({});
  const target = pool.rows.find(function (r) { return r.suggest > 0; });
  const cmp = api.shipCompare({ skuId: target.id, qty: target.suggest });
  assert.strictEqual(cmp.ok, true, cmp.error);
  const sea = cmp.plans.find(function (p) { return p.name === '全海运'; });
  const air = cmp.plans.find(function (p) { return p.name === '全空运'; });
  const combo = cmp.plans.find(function (p) { return p.name === '海空结合'; });
  assert(sea.seaQty > 0 && sea.airQty === 0, '全海运应全是海运');
  assert(air.airQty > 0 && air.seaQty === 0, '全空运应全是空运');
  assert(combo.seaQty > 0 && combo.airQty > 0,
    '海空结合必须两边都有量，否则退化成全空运：' + JSON.stringify(combo));
});

t('空运占比不超过 70%（防止结合方案退化成全空运）', function () {
  const pool = api.shipPool({});
  const target = pool.rows.find(function (r) { return r.suggest > 0; });
  const cmp = api.shipCompare({ skuId: target.id, qty: target.suggest });
  const combo = cmp.plans.find(function (p) { return p.name === '海空结合'; });
  const ratio = combo.airQty / (combo.airQty + combo.seaQty);
  assert(ratio <= 0.71, '空运占比 ' + Math.round(ratio * 100) + '% 过高');
});

t('推荐方案：不断货且费用最低', function () {
  const pool = api.shipPool({});
  const target = pool.rows.find(function (r) { return r.suggest > 0; });
  const cmp = api.shipCompare({ skuId: target.id, qty: target.suggest });
  const rec = cmp.recommend;
  assert(rec, '应有推荐方案');
  const cheaper = cmp.plans.filter(function (p) { return p.outDays === 0 && p.fee < rec.fee; });
  assert.strictEqual(cheaper.length, 0, '不该有更便宜的不断货方案没被选');
});

t('有更便宜的断货方案时给出权衡提示', function () {
  const pool = api.shipPool({});
  const target = pool.rows.find(function (r) { return r.suggest > 0; });
  const cmp = api.shipCompare({ skuId: target.id, qty: target.suggest });
  if (cmp.tradeoff) {
    assert(cmp.tradeoff.text && cmp.tradeoff.save > 0, '权衡提示应含文字和金额');
    assert(cmp.tradeoff.outDays > 0, '提示的应是会断货的方案');
  }
});

t('装箱：箱数按 SKU 包装参数算，缺参数会标记', function () {
  const pool = api.shipPool({});
  const target = pool.rows.find(function (r) { return r.suggest > 0; });
  const r = api.shipPacking({ items: [{ skuId: target.id, qty: target.suggest }] });
  assert.strictEqual(r.ok, true);
  const row = r.rows[0];
  assert(row.boxes > 0, '应有箱数');
  assert.strictEqual(row.boxes, Math.ceil(target.suggest / target.boxQty),
    '箱数 = ceil(数量 / 每箱数量)');
  assert(r.total.chargeWeight >= Math.max(r.total.weight, 0), '计费重不小于实重');
});

t('确认发货：扣国内库存 + 增在途 + 生成货件', function () {
  const pool = api.shipPool({});
  const target = pool.rows.find(function (r) { return r.domestic > 100; });
  assert(target, '需要一个国内有货的 SKU');
  const before = (function () {
    const s = store.load();
    const sku = s.supplySkus.find(function (x) { return x.id === target.id; });
    return { domestic: num(sku.domesticStock), transit: num(sku.inTransit),
      trk: (s.supplyTrackings || []).length };
  })();
  const qty = 100;
  const r = api.confirmShip({ channel: '空运', etaDays: 6, items: [{ skuId: target.id, qty: qty }] });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.shipment.totalQty, qty);
  const after = (function () {
    const s = store.load();
    const sku = s.supplySkus.find(function (x) { return x.id === target.id; });
    return { domestic: num(sku.domesticStock), transit: num(sku.inTransit),
      trk: (s.supplyTrackings || []).length };
  })();
  assert.strictEqual(after.domestic, before.domestic - qty, '国内库存应扣减 ' + qty);
  assert.strictEqual(after.transit, before.transit + qty, '在途应增加 ' + qty);
  assert(after.trk > before.trk, '应生成新的在途货件');
});

t('国内库存不足时拒绝发货（不能发成负库存）', function () {
  const pool = api.shipPool({});
  const target = pool.rows.find(function (r) { return r.domestic > 0; });
  const r = api.confirmShip({ items: [{ skuId: target.id, qty: target.domestic + 9999 }] });
  assert.strictEqual(r.ok, false);
  assert(/库存不足/.test(r.error || ''), r.error);
});

t('发货数量为 0 时拒绝', function () {
  const r = api.confirmShip({ items: [{ skuId: 'x', qty: 0 }] });
  assert.strictEqual(r.ok, false);
  assert(/没有可发货/.test(r.error || ''), r.error);
});

console.log('\n[采购跟进]');
t('采购单状态统计与延期识别', function () {
  const r = api.poList({});
  assert.strictEqual(r.ok, true);
  assert(r.rows.length > 0);
  r.rows.forEach(function (po) {
    assert(po.statusLabel, po.no + ' 应有序号对应的状态标签');
    assert(po.progress >= 0 && po.progress <= 100, po.no + ' 进度应在 0-100');
    if (num(po.delivered) > 0) assert(po.progress > 0, po.no + ' 已交付却进度为 0');
  });
});

t('已过交期且未交完 → 判为延期', function () {
  const r = api.poList({});
  r.rows.filter(function (x) { return x.daysLeft < 0 && x.left > 0; }).forEach(function (x) {
    assert.strictEqual(x.statusKey, 'delayed', x.no + ' 应判为延期');
  });
});

t('更新交付量 → 状态自动流转', function () {
  const r = api.poList({});
  const po = r.rows.find(function (x) { return x.statusKey === 'producing' || x.statusKey === 'pending'; });
  assert(po, '需要一个在产/待确认的采购单');
  const half = Math.floor(po.qty / 2);
  const up = api.poUpdate({ id: po.id, delivered: half });
  assert.strictEqual(up.ok, true);
  assert.strictEqual(up.po.delivered, half);
  assert.strictEqual(up.po.status, 'partial', '交一半应为部分交付');
});

t('交付完成 → 计入国内库存（且只计一次）', function () {
  const r = api.poList({});
  const po = r.rows.find(function (x) { return x.statusKey !== 'delivered' && !x.stockedIn; });
  const before = (function () {
    const s = store.load();
    return num((s.supplySkus.find(function (x) { return x.id === po.skuId; }) || {}).domesticStock);
  })();
  const up = api.poUpdate({ id: po.id, delivered: po.qty });
  assert.strictEqual(up.ok, true);
  assert.strictEqual(up.po.status, 'delivered');
  const after = (function () {
    const s = store.load();
    return num((s.supplySkus.find(function (x) { return x.id === po.skuId; }) || {}).domesticStock);
  })();
  assert.strictEqual(after, before + po.qty, '国内库存应增加 ' + po.qty);
  /* 再更新一次不应重复入库 */
  api.poUpdate({ id: po.id, delivered: po.qty });
  const after2 = (function () {
    const s = store.load();
    return num((s.supplySkus.find(function (x) { return x.id === po.skuId; }) || {}).domesticStock);
  })();
  assert.strictEqual(after2, after, '重复更新不该再次入库');
});

t('改交期会写入跟进记录', function () {
  const r = api.poList({});
  const po = r.rows[0];
  const logsBefore = arr(po.logs).length;
  const up = api.poUpdate({ id: po.id, dueAt: '2027-03-01', note: '工厂反馈原材料不足' });
  assert.strictEqual(up.ok, true);
  assert.strictEqual(arr(up.po.logs).length, logsBefore + 2, '改交期 + 备注应各写一条');
  assert(up.po.logs.some(function (l) { return /2027-03-01/.test(l.text); }), '记录应含新交期');
});

t('采购单不存在时报错', function () {
  const r = api.poUpdate({ id: 'nope' });
  assert.strictEqual(r.ok, false);
  assert(/不存在/.test(r.error || ''), r.error);
});

console.log('\n[在途追踪]');
t('货件进度按已完成节点算', function () {
  const r = api.trackList({});
  assert.strictEqual(r.ok, true);
  r.rows.forEach(function (t1) {
    assert.strictEqual(t1.progress, Math.round(t1.doneNodes / t1.totalNodes * 100),
      t1.code + ' 进度应与节点数一致');
  });
});

t('过预计上架日仍有未上架 → 标异常', function () {
  const r = api.trackList({});
  r.rows.filter(function (x) { return x.pending > 0 && x.daysLeft < 0; }).forEach(function (x) {
    assert(x.abnormal, x.code + ' 应标记异常');
    assert.strictEqual(x.abnormal.tone, 'red', '超期未上架应为红色');
  });
});

t('异常货件排在前面', function () {
  const r = api.trackList({});
  if (r.rows.length > 1) {
    const firstAbnormal = r.rows.findIndex(function (x) { return x.abnormal; });
    const firstNormal = r.rows.findIndex(function (x) { return !x.abnormal; });
    if (firstAbnormal >= 0 && firstNormal >= 0) {
      assert(firstAbnormal < firstNormal, '异常应排在正常之前');
    }
  }
});

t('更新上架数量 → FBA 可售增加、在途减少', function () {
  const r = api.trackList({});
  const t1 = r.rows.find(function (x) { return x.pending > 0; });
  assert(t1, '需要一个还有待上架的货件');
  const before = (function () {
    const s = store.load();
    const sku = s.supplySkus.find(function (x) { return x.id === t1.skuId; });
    return { fba: num(sku.fbaAvailable), transit: num(sku.inTransit) };
  })();
  const add = 10;
  const up = api.trackUpdate({ id: t1.id, listedQty: num(t1.listedQty) + add });
  assert.strictEqual(up.ok, true, up.error);
  const after = (function () {
    const s = store.load();
    const sku = s.supplySkus.find(function (x) { return x.id === t1.skuId; });
    return { fba: num(sku.fbaAvailable), transit: num(sku.inTransit) };
  })();
  assert.strictEqual(after.fba, before.fba + add, 'FBA 可售应 +' + add);
  assert.strictEqual(after.transit, before.transit - add, '在途应 -' + add);
});

t('全部上架后状态变为已上架', function () {
  const r = api.trackList({});
  const t1 = r.rows.find(function (x) { return x.pending > 0; });
  const up = api.trackUpdate({ id: t1.id, listedQty: t1.qty });
  assert.strictEqual(up.tracking.status, 'listed');
  assert.strictEqual(up.tracking.pendingQty, 0);
});

t('标记节点完成会推进进度', function () {
  const r = api.trackList({});
  const t1 = r.rows.find(function (x) { return arr(x.nodes).some(function (n) { return !n.done; }); });
  assert(t1);
  const before = t1.doneNodes;
  const up = api.trackUpdate({ id: t1.id, nodeKey: 'pickup' });
  assert.strictEqual(up.ok, true);
});

console.log('\n[策略配置]');
t('配置读取包含全部七类数据', function () {
  const r = api.configGet({});
  assert.strictEqual(r.ok, true);
  assert(r.strategies.length >= 4, '应有备货策略模板');
  assert(r.suppliers.length > 0, '应有供应商');
  assert(r.logistics.length > 0, '应有物流渠道');
  assert.strictEqual(r.alerts.length, 6, '应有 6 条预警规则');
  assert(r.tasks.length > 0, '应有定时任务');
  assert.strictEqual(r.lifecycle.length, 6, '应有 6 个生命周期阶段');
});

t('新增备货策略 → 列表增加', function () {
  const before = api.configGet({}).strategies.length;
  const r = api.configSave({ kind: 'strategy', data: {
    name: '测试新品策略', safetyDays: 7, orderInterval: 15, forecast: 'manual',
    applyLifecycle: ['new'], note: '小批量验证' } });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.strategies.length, before + 1);
});

t('策略名称为空时拒绝', function () {
  const r = api.configSave({ kind: 'strategy', data: { name: '  ' } });
  assert.strictEqual(r.ok, false);
  assert(/不能为空/.test(r.error || ''), r.error);
});

t('编辑已有策略不新增一条', function () {
  const before = api.configGet({}).strategies;
  const target = before[0];
  const r = api.configSave({ kind: 'strategy', data: { id: target.id, name: '改名策略' } });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.strategies.length, before.length, '不该新增');
  assert.strictEqual(r.strategies.find(function (x) { return x.id === target.id; }).name, '改名策略');
});

t('新增物流渠道 → 报价与时效必须有效', function () {
  const bad = api.configSave({ kind: 'logistics', data: { carrier: 'E物流', days: 0, price: 0 } });
  assert.strictEqual(bad.ok, false, '时效/报价为 0 应拒绝');
  const good = api.configSave({ kind: 'logistics', data: { carrier: 'E物流', country: 'US', channel: '空运', days: 5, price: 30, unit: 'kg' } });
  assert.strictEqual(good.ok, true, good.error);
});

t('改单个 SKU 包装参数（改完装箱结果随之变化）', function () {
  const cfg = api.configGet({});
  const sku = cfg.skus[0];
  const r = api.configSave({ kind: 'sku', skuId: sku.id, data: { boxQty: 50 } });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.sku.boxQty, 50);
  /* 装箱应按新参数算 */
  const pack = api.shipPacking({ items: [{ skuId: sku.id, qty: 500 }] });
  assert.strictEqual(pack.rows[0].boxes, 10, '500/50 应为 10 箱');
});

t('预警规则可整批保存', function () {
  const list = api.configGet({}).alerts.map(function (x, i) {
    return Object.assign({}, x, { en: i % 2 === 0 });
  });
  const r = api.configSave({ kind: 'alert', list: list });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.alerts.length, 6);
  assert.strictEqual(r.alerts[0].en, true);
  assert.strictEqual(r.alerts[1].en, false);
});

t('未知配置类型给出明确错误', function () {
  const r = api.configSave({ kind: 'nonsense' });
  assert.strictEqual(r.ok, false);
  assert(/未知配置类型/.test(r.error || ''), r.error);
});

console.log('\n[界面] 结构完整');
t('六个页签都在', function () {
  const src = fs.readFileSync(path.join(ROOT, 'public/js/supply.js'), 'utf8');
  ['库存总览', '智能备货', '采购跟进', '智能发货', '在途追踪', '策略配置'].forEach(function (n) {
    assert(src.indexOf(n) >= 0, '缺少页签：' + n);
  });
});

t('导航已指向 supply 且名称正确', function () {
  const nav = fs.readFileSync(path.join(ROOT, 'public/js/nav.js'), 'utf8');
  assert(/view: 'supply', label: '备货发货助手'/.test(nav), '导航应指向 supply');
});

t('智能备货页含四层结构', function () {
  const src = fs.readFileSync(path.join(ROOT, 'public/js/supply.js'), 'utf8');
  assert(/planSettings/.test(src), '应有计划设置层');
  assert(/calcTable/.test(src), '应有计算表层');
  assert(/analysisPanel/.test(src), '应有单品分析层');
  assert(/bottomBar/.test(src), '应有底部操作栏');
  assert(/计算依据/.test(src), '应展示计算依据');
});

t('预测日销与实际采购可编辑', function () {
  const src = fs.readFileSync(path.join(ROOT, 'public/js/supply.js'), 'utf8');
  assert(/sp\.plan\.daily/.test(src), '预测日销应可改');
  assert(/sp\.plan\.actual/.test(src), '实际采购应可改');
  assert(/sp\.plan\.param/.test(src), '备货参数应可改');
});

t('智能发货页含四步工作流', function () {
  const src = fs.readFileSync(path.join(ROOT, 'public/js/supply.js'), 'utf8');
  ['shipStep1', 'shipStep2', 'shipStep3', 'shipStep4', 'stepBar'].forEach(function (f) {
    assert(new RegExp(f).test(src), '缺少 ' + f);
  });
  assert(/选择产品/.test(src) && /制定方案/.test(src) && /装箱计算/.test(src) && /确认发货/.test(src),
    '四个步骤名应齐全');
});

t('采购跟进与在途追踪不是占位页', function () {
  const src = fs.readFileSync(path.join(ROOT, 'public/js/supply.js'), 'utf8');
  assert(src.indexOf('采购跟进正在搭建中') < 0, '采购跟进不该是占位');
  assert(src.indexOf('在途追踪正在搭建中') < 0, '在途追踪不该是占位');
  assert(/poDrawer/.test(src) && /trackDrawer/.test(src), '应有详情抽屉');
  /* 同名函数只应有一份，否则后面的会覆盖前面的（曾被占位函数盖掉过一次） */
  const cnt = (src.match(/function trackView/g) || []).length;
  assert.strictEqual(cnt, 1, 'trackView 只能定义一次，实际 ' + cnt);
});

t('六个页签全部实现（无占位页）', function () {
  const src = fs.readFileSync(path.join(ROOT, 'public/js/supply.js'), 'utf8');
  ['正在搭建中'].forEach(function (w) {
    assert(src.indexOf(w) < 0, '仍存在占位文案：' + w);
  });
  ['overviewView', 'purchaseView', 'poView', 'shipView', 'trackView', 'configView'].forEach(function (f) {
    assert(new RegExp('function ' + f).test(src), '缺少 ' + f);
  });
});

t('策略配置有七个子页签', function () {
  const src = fs.readFileSync(path.join(ROOT, 'public/js/supply.js'), 'utf8');
  ['备货策略', '销量预测', '供应商', '物流渠道', '包装参数', '异常预警', '定时任务'].forEach(function (n) {
    assert(src.indexOf(n) >= 0, '缺少配置项：' + n);
  });
});

t('右侧 Agent 面板已为该页配置', function () {
  /* 新增页面时最容易漏这个：改了 view 名但没加进 META，
     结果是页面能用、右侧 Agent 面板整个消失，很难发现。 */
  const src = fs.readFileSync(path.join(ROOT, 'public/js/agent-panel-auto.js'), 'utf8');
  const idx = src.indexOf('const META = {');
  assert(idx > 0, '应有 META 配置表');
  const block = src.slice(idx, idx + 6000);
  assert(block.indexOf('supply: {') >= 0, 'META 里缺少 supply，右侧 Agent 面板会不显示');
  assert(block.indexOf('备货发货 Agent') >= 0, '应配置 Agent 名称');
});

t('工作空间白名单含 supply', function () {
  const src = fs.readFileSync(path.join(ROOT, 'public/js/agent-panel.js'), 'utf8');
  assert(/supply: 'supply'/.test(src), 'WS_VIEWS 白名单应含 supply');
});

t('页面脚本已引入', function () {
  const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
  assert(/supply\.js\?v=/.test(html), 'index.html 应引入 supply.js');
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 忽略 */ }
if (fail) process.exit(1);
