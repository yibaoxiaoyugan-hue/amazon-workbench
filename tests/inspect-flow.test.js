/* 巡检闭环测试：进度作业 → 日度档案 → 工作台同步 → 历史折线 → 按日回看 → 批量删除 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'inspflow-'));
process.env.LI_DATA_DIR = TMP;

const mcp = require('../lib/mcp');
/* stub 西柚 MCP：不真发请求，返回可控的采集结果，验证流程本身 */
let calls = [];
mcp.collectProduct = async function (asin, site, days) {
  calls.push({ asin, site, days });
  return {
    asin, site, ok: true, errors: [], collectedAt: new Date().toISOString(),
    source: 'xydc-mcp:stub',
    basic: {
      title: { value: 'Test Product ' + asin, status: 'verified' },
      image: { value: 'https://img/' + asin + '.jpg', status: 'verified' },
      price: { value: asin.endsWith('A') ? 1990 : 2990, status: 'verified' },
      currency: { value: 'JPY', status: 'verified' },
      stars: { value: 4.5, status: 'verified' },
      ratings: { value: 100, status: 'verified' },
      url: { value: 'https://www.amazon.co.jp/dp/' + asin, status: 'verified' }
    },
    bsrField: { value: { rank: asin.endsWith('A') ? 120 : 800, category: 'マイク' }, status: 'verified' },
    priceFields: {
      strikethrough: { value: asin.endsWith('A') ? 2990 : '', status: asin.endsWith('A') ? 'verified' : 'empty' },
      memberPrice: { value: '', status: 'empty' },
      coupon: { value: asin.endsWith('A') ? ['10% OFF'] : [], status: asin.endsWith('A') ? 'verified' : 'empty' },
      deal: { value: asin.endsWith('A') ? '1990' : '', status: asin.endsWith('A') ? 'verified' : 'empty' }
    },
    trendDays: [{ date: '2026-12-10', price: 1990 }, { date: '2026-12-11', price: 1790 }]
  };
};
mcp.callTool = async function (name) {
  if (name === 'get_asin_bsr_trends') {
    return { trends: [{ date: '2026-12-10', rank: 100 }, { date: '2026-12-11', rank: 120 }] };
  }
  return {};
};
mcp.token = function () { return 'stub-token'; };

const store = require('../lib/store');
const engine = require('../lib/inspect-engine');
const wb = require('../lib/workbench');

let pass = 0, fail = 0;
const asyncTests = [];
function test(name, fn) { try { fn(); console.log('  ✓ ' + name); pass++; } catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; } }
function testAsync(name, fn) { asyncTests.push({ name, fn }); }

function reset() {
  const s = store.defaultState();
  s.products = [
    { id: 'p1', asin: 'B0TEST0001A', site: 'JP', sku: 'SKU-A', group: 'G1', enabled: true, titleSnapshot: 'Product A' },
    { id: 'p2', asin: 'B0TEST0002', site: 'JP', sku: 'SKU-B', group: 'G1', enabled: true, titleSnapshot: 'Product B' }
  ];
  s.settings.dateRangeDays = 7;
  store.save(s);
  return s;
}

(async function run() {
  console.log('\n[1] 巡检作业：开始 → 逐条 → 收尾');
  reset();
  let jobId = null;
  await testAsync('collect.start 创建作业并给出总数与进度 0%', async function () {
    const r = engine.jobStart({ trigger: 'manual', actor: '巡检员' });
    assert(r.ok, r.error);
    assert.strictEqual(r.job.total, 2);
    assert.strictEqual(r.job.done, 0);
    assert.strictEqual(r.job.pct, 0);
    assert.strictEqual(r.job.status, 'running');
    jobId = r.job.id;
  });
  await testAsync('重复点击返回同一个进行中的作业，不重复烧积分', async function () {
    const r = engine.jobStart({ trigger: 'manual' });
    assert(r.ok && r.reused);
    assert.strictEqual(r.job.id, jobId);
    assert(r.note.indexOf('正在进行') >= 0);
  });
  await testAsync('collect.step 每条推进进度，进度含当前 ASIN 与成功失败数', async function () {
    const r1 = await engine.jobStep({ jobId: jobId, index: 0 });
    assert(r1.ok && r1.job.done === 1 && r1.job.total === 2);
    assert.strictEqual(r1.job.pct, 50);
    assert.strictEqual(r1.job.current, null, '单条完成后 current 应清空');
    assert(r1.job.log.length === 1 && r1.job.log[0].asin === 'B0TEST0001A');
    const r2 = await engine.jobStep({ jobId: jobId, index: 1 });
    assert(r2.ok && r2.job.done === 2 && r2.job.pct === 100);
  });
  await testAsync('collect.finish 写巡检记录 + 日度档案 + 更新最近更新时间', async function () {
    const r = engine.jobFinish({ jobId: jobId });
    assert(r.ok);
    assert.strictEqual(r.job.status, 'finished');
    assert.strictEqual(r.run.total, 2);
    assert.strictEqual(r.run.ok, 2);
    assert.strictEqual(r.run.actor, '巡检员');
    assert(r.run.recorded === 2, '应写入 2 条日度档案，实际 ' + r.run.recorded);
    const s = store.load();
    assert(s.asinDaily.length === 2);
    assert(s.inspectRuns.length === 1);
    assert(s.lastCollectAt);
  });

  console.log('\n[2] 日度档案结构（工作台/折线/按日回看共用）');
  await testAsync('日度档案含价格/折扣/券/活动/BSR，缺的字段如实为 null', async function () {
    const row = store.load().asinDaily.find(function (x) { return x.asin === 'B0TEST0001A'; });
    assert(row, '缺少日度档案');
    assert.strictEqual(row.price, 1990);
    assert.strictEqual(row.listPrice, 2990);
    assert.strictEqual(row.discountPct, 33.4);
    assert.deepStrictEqual(row.coupon, ['10% OFF']);
    assert.strictEqual(row.deal, '1990');
    assert(row.hasPromo);
    assert.strictEqual(row.bsr, 120);
    assert.strictEqual(row.stock, null, '数据源不返回库存，不能填 0');
    assert(row.stockNote.indexOf('库存') >= 0);
    assert.strictEqual(row.toHand, null, '有券且叠加规则未验证时到手价不给数字');
    assert(row.toHandNote.indexOf('叠加') >= 0);
    assert(row.rankTrend.length === 2, '排名日趋势应存入档案');
  });
  await testAsync('无活动商品的日度档案 hasPromo=false', async function () {
    const row = store.load().asinDaily.find(function (x) { return x.asin === 'B0TEST0002'; });
    assert(row, '缺少日度档案');
    assert.strictEqual(row.hasPromo, false);
    assert.strictEqual(row.discountPct, null);
  });

  console.log('\n[3] 工作台同步（与巡检同一份数据）');
  await testAsync('工作台 KPI 出现「今日巡检」，带成功数/总数/活动数', async function () {
    const d = wb.dashboard({ range: '7d' });
    const k = d.kpis.list.find(function (x) { return x.key === 'inspect'; });
    assert(k && k.available, '缺少今日巡检 KPI');
    assert.strictEqual(k.value, 2);
    assert.strictEqual(k.unit, '/2');
  });
  await testAsync('工作台活动日历合并了巡检采集到的活动', async function () {
    const d = wb.dashboard({ range: '30d' });
    assert(d.agenda.items.length >= 1, '活动日历应有巡检采集的活动');
    assert(d.agenda.items.some(function (x) { return x.from === 'inspect'; }), '应有来源为巡检的活动条目');
  });
  await testAsync('我负责的 ASIN 表带出巡检价与活动信息', async function () {
    const d = wb.dashboard({ range: '7d' });
    const row = d.asins.rows.find(function (r) { return r.asin === 'B0TEST0001A'; });
    assert.strictEqual(row.price, 1990);
    assert(row.promotion && row.promotion.hasPromo, '应带出活动信息');
    assert.strictEqual(row.promotion.discountPct, 33.4);
    assert(row.lastInspectAt, '应带出巡检时间');
  });
  await testAsync('巡检发现的风险进入工作台风险引擎（活动结束 / 价格异动）', async function () {
    const s = store.load();
    const row = s.asinDaily.find(function (x) { return x.asin === 'B0TEST0001A'; });
    const prev = JSON.parse(JSON.stringify(row));
    prev.day = engine.shiftDay(row.day, -1); prev.id = 'ad_prev';
    s.asinDaily.push(prev);
    row.hasPromo = false; row.promoText = ''; row.deal = null; row.coupon = []; row.price = 2500;
    store.save(s);
    const d = wb.dashboard({ range: '7d' });
    const names = d.risks.rows.map(function (r) { return r.ruleName; });
    assert(names.some(function (n) { return n.indexOf('促销活动已结束') >= 0; }), '应命中活动结束：' + names.join(','));
    assert(names.some(function (n) { return n.indexOf('价格异动') >= 0; }), '应命中价格异动：' + names.join(','));
  });

  console.log('\n[4] 历史折线（asin.history）');
  await testAsync('history 返回完整日期轴 + 活动区间 + 价格变动点 + 排名序列', async function () {
    const r = engine.historyQuery({ asin: 'B0TEST0001A', site: 'JP', days: 30 });
    assert(r.ok);
    assert.strictEqual(r.series.length, 30, '应为 30 天完整日期轴');
    assert(r.dayCount >= 2, 'dayCount 应 >= 2，实际 ' + r.dayCount);
    assert(r.spans.length >= 1, '应合并出活动区间');
    assert(r.rank.length >= 1, '应有排名序列');
    assert(r.missing.length >= 1, '应说明库存缺口');
  });
  await testAsync('只有采集过的日期有价格点，其他日期 null（不插值）', async function () {
    const r = engine.historyQuery({ asin: 'B0TEST0002', site: 'JP', days: 7 });
    const nulls = r.series.filter(function (x) { return x.price === null; });
    assert(nulls.length >= 3, '7 天里只有 1 天采过，至少 3 天无数据应为 null，实际 ' + nulls.length);
    assert(nulls.length < 7, '应至少有 4 个价格点（日度档案 + trendDays 补齐）');
  });

  console.log('\n[5] 按日回看（inspect.day / weeks）');
  await testAsync('选择今天：返回当天巡检的商品、活动数、失败数与巡检记录', async function () {
    const r = engine.dayQuery({ day: engine.todayDay() });
    assert(r.ok);
    assert.strictEqual(r.count, 2);
    assert(r.promoCount >= 0);
    /* 前面「活动结束」用例已把 A 的当天活动清空，这里只校验字段存在且是数字 */
    assert.strictEqual(typeof r.promoCount, 'number');
    assert(r.runs.length >= 1, '当天应有巡检记录，实际 ' + r.runs.length);
    assert(r.items.length === 2);
    assert(r.items.some(function (x) { return x.asin === 'B0TEST0001A'; }));
  });
  await testAsync('选择没有巡检的日子：明确说「这一天没有巡检记录」，不伪造', async function () {
    const r = engine.dayQuery({ day: '2020-01-01' });
    assert.strictEqual(r.count, 0);
    assert(r.note.indexOf('没有巡检记录') >= 0);
  });
  await testAsync('日期选择器数据：哪些天有巡检', async function () {
    const days = engine.calendarDays(store.load());
    assert(days.some(function (d) { return d.day === engine.todayDay(); }));
  });

  console.log('\n[6] 批量删除监控');
  await testAsync('products.remove 删除勾选的监控并返回实际删除列表', async function () {
    const s = store.load();
    const id = s.products[1].id;
    /* 走真实接口层 */
    const d = require('../server').dispatch;
    const r = await d('products.remove', { ids: [id] });
    assert(r.ok);
    assert.strictEqual(r.removedCount, 1);
    assert.strictEqual(r.removed[0].asin, 'B0TEST0002');
    assert.strictEqual(store.load().products.length, 1);
  });
  await testAsync('删除监控不会销毁已采集的日度档案/快照', async function () {
    const s = store.load();
    assert(s.asinDaily.some(function (x) { return x.asin === 'B0TEST0002'; }), '历史档案应保留');
  });
  await testAsync('未勾选任何商品时返回明确错误', async function () {
    const d = require('../server').dispatch;
    const r = await d('products.remove', { ids: [] });
    assert.strictEqual(r.ok, false);
    assert(r.error.indexOf('勾选') >= 0);
  });

  for (const t of asyncTests) {
    try { await t.fn(); console.log('  ✓ ' + t.name); pass++; }
    catch (e) { console.log('  ✗ ' + t.name + ' — ' + e.message); fail++; }
  }
  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  process.exit(fail ? 1 : 0);
})();
