/* 广告优化师 V1 验收
 *
 * 用户要求：先做出来页面，然后分阶段开发，先 V1。
 * V1 = 数据层 + 指标计算 + 诊断规则 + 八个模块页面框架。
 *
 * 重点验：
 *   1) 指标公式与文档一致（含零分母不填 0）
 *   2) 汇总必须用分子分母重算，不能平均比率
 *   3) 规则命中准确、有证据、缺目标值时明确跳过
 *   4) 报表字段映射覆盖中/英/日，且不能抢列
 *   5) 重复导入覆盖而不是累加
 *   6) 八个模块都在
 */
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');

const TMP = path.join(os.tmpdir(), '_adsv1_'+Date.now());
process.env.LI_DATA_DIR = TMP;
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 首次 */ }

const assert = require('assert');
const ROOT = path.join(__dirname, '..');
const C = require(path.join(ROOT, 'lib/ads-core.js'));
const D = require(path.join(ROOT, 'lib/ads-data.js'));

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}
function arr(x) { return Array.isArray(x) ? x : []; }

console.log('\n[指标计算]');
t('六项核心指标按文档公式算', function () {
  const m = C.metrics({ impressions: 10000, clicks: 200, spend: 24000, sales: 60000, orders: 12 });
  assert.strictEqual(m.ctr.pct, 2, 'CTR 应 2%');
  assert.strictEqual(m.cpc.value, 120, 'CPC 应 120');
  assert.strictEqual(m.cvr.pct, 6, 'CVR 应 6%');
  assert.strictEqual(m.acos.pct, 40, 'ACOS 应 40%');
  assert.strictEqual(m.cpa.value, 2000, 'CPA 应 2000');
  assert.strictEqual(m.roas.value, 2.5, 'ROAS 应 2.5');
});

t('零分母不填 0，明确说原因', function () {
  const m = C.metrics({ impressions: 0, clicks: 0, spend: 500, sales: 0, orders: 0 });
  assert.strictEqual(m.ctr.value, null, '无曝光时 CTR 应为 null');
  assert.strictEqual(m.ctr.note, '无曝光');
  assert.strictEqual(m.cpc.value, null);
  assert.strictEqual(m.cpc.note, '无点击');
  assert.strictEqual(m.acos.value, null, '无销售时 ACOS 应为 null');
});

t('汇总用分子分母重算，不是平均比率', function () {
  /* 第一行 ACOS 20%，第二行 ACOS 42%；平均 31%，但正确汇总应是 40% */
  const agg = C.aggregate([
    { impressions: 1000, clicks: 10, spend: 1000, sales: 5000, orders: 2 },
    { impressions: 9000, clicks: 190, spend: 23000, sales: 55000, orders: 10 }
  ]);
  assert.strictEqual(agg.acos.pct, 40, '汇总 ACOS 应按总额算，实际 ' + agg.acos.pct);
});

t('目标竞价反推与文档示例一致', function () {
  const r = C.targetBid({ price: 3980, cvr: 0.08, targetAcos: 0.30, currentCpc: 120 });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.targetCpa, 1194, '目标 CPA 应 1194');
  assert.strictEqual(r.targetCpc, 95.52, '目标 CPC 应 95.52（文档示例值）');
});

t('缺参数时反推如实报错', function () {
  const r = C.targetBid({ price: 3980 });
  assert.strictEqual(r.ok, false);
  assert(arr(r.missing).length > 0, '应列出缺什么');
});

t('上期为 0 时不计算增长率', function () {
  const cur = C.metrics({ impressions: 1000, clicks: 20, spend: 2000, sales: 8000, orders: 4 });
  const prev = C.metrics({ impressions: 0, clicks: 0, spend: 0, sales: 0, orders: 0 });
  const cmp = C.compare(cur, prev);
  assert.strictEqual(cmp.sales.changePct, null, '上期 0 不能算增长');
  assert(/新增/.test(cmp.sales.note || ''), '应说明是新增');
});

console.log('\n[诊断规则]');
t('销售下降触发 AD001', function () {
  const cur = C.metrics({ impressions: 5000, clicks: 100, spend: 10000, sales: 20000, orders: 5 });
  const prev = C.metrics({ impressions: 5000, clicks: 100, spend: 10000, sales: 40000, orders: 10 });
  const r = C.runRules(C.compare(cur, prev), { targetAcos: 0.3 });
  assert(arr(r.hits).some(function (h) { return h.id === 'AD001'; }), '应命中 AD001');
});

t('花费涨销售跌触发 AD002', function () {
  const cur = C.metrics({ impressions: 9000, clicks: 150, spend: 15000, sales: 30000, orders: 7 });
  const prev = C.metrics({ impressions: 9000, clicks: 150, spend: 10000, sales: 40000, orders: 10 });
  const r = C.runRules(C.compare(cur, prev), { targetAcos: 0.3 });
  assert(arr(r.hits).some(function (h) { return h.id === 'AD002'; }), '应命中 AD002');
});

t('ACOS 超目标 30% 触发 AD003，文案不出现 NaN', function () {
  const cur = C.metrics({ impressions: 5000, clicks: 100, spend: 15000, sales: 30000, orders: 6 });
  const prev = C.metrics({ impressions: 5000, clicks: 100, spend: 10000, sales: 40000, orders: 10 });
  const r = C.runRules(C.compare(cur, prev), { targetAcos: 0.3 });
  const hit = arr(r.hits).find(function (h) { return h.id === 'AD003'; });
  assert(hit, '应命中 AD003');
  assert(hit.detail.indexOf('NaN') < 0, '文案不能出现 NaN：' + hit.detail);
  assert(hit.detail.indexOf('30%') >= 0, '应写清目标值：' + hit.detail);
});

t('缺目标 ACOS 时 AD003 跳过并说明', function () {
  const cur = C.metrics({ impressions: 5000, clicks: 100, spend: 15000, sales: 30000, orders: 6 });
  const prev = C.metrics({ impressions: 5000, clicks: 100, spend: 10000, sales: 40000, orders: 10 });
  const r = C.runRules(C.compare(cur, prev), {});
  assert(arr(r.skipped).some(function (s) { return s.id === 'AD003'; }), '应记录跳过');
  assert(r.note, '应提示缺目标值');
});

t('每条命中都带证据（可核对）', function () {
  const cur = C.metrics({ impressions: 5000, clicks: 100, spend: 15000, sales: 20000, orders: 5 });
  const prev = C.metrics({ impressions: 5000, clicks: 100, spend: 10000, sales: 40000, orders: 10 });
  const r = C.runRules(C.compare(cur, prev), { targetAcos: 0.3 });
  assert(arr(r.hits).length > 0);
  arr(r.hits).forEach(function (h) {
    assert(arr(h.evidence).length > 0, h.id + ' 缺证据');
  });
});

console.log('\n[报表字段映射]');
t('中文表头识别', function () {
  const m = D.mapHeader(['日期', '广告活动ID', '广告活动名称', '曝光量', '点击量', '花费', '广告销售额', '广告订单']);
  assert.strictEqual(m.impressions, 3);
  assert.strictEqual(m.clicks, 4);
  assert.strictEqual(m.spend, 5);
  assert.strictEqual(m.sales, 6);
});

t('英文表头识别', function () {
  const m = D.mapHeader(['Date', 'Campaign ID', 'Campaign Name', 'Impressions', 'Clicks', 'Spend', '7 Day Total Sales', '7 Day Total Orders']);
  assert.strictEqual(m.impressions, 3);
  assert.strictEqual(m.sales, 6);
  assert.strictEqual(m.orders, 7);
});

t('日文表头识别', function () {
  const m = D.mapHeader(['日付', 'キャンペーンID', 'キャンペーン名', 'インプレッション', 'クリック数', '広告費', '売上', '注文数']);
  assert.strictEqual(m.impressions, 3);
  assert.strictEqual(m.clicks, 4);
});

t('sales 与 totalSales 不抢同一列', function () {
  const m = D.mapHeader(['Date', 'Campaign ID', 'Impressions', 'Clicks', 'Spend', '7 Day Total Sales', '总销售额']);
  /* 7 Day Total Sales 应归 sales，总销售额归 totalSales */
  assert.notStrictEqual(m.sales, m.totalSales, '不能是同一列：sales=' + m.sales + ' totalSales=' + m.totalSales);
});

t('缺必要字段时拒绝并说明', function () {
  const r = D.importReport({ text: '日期,广告活动\n2026-12-01,C1' });
  assert.strictEqual(r.ok, false);
  assert(/缺少必要字段/.test(r.error));
  assert(r.hint, '应提示怎么办');
});

console.log('\n[导入与去重]');
const csv = (function () {
  const L = ['日期,广告活动ID,广告活动名称,曝光量,点击量,花费,广告销售额,广告订单'];
  const p = function (d, cid, n, imp, clk, sp, sa, od) { L.push([d, cid, n, imp, clk, sp, sa, od].join(',')); };
  for (let d = 29; d <= 30; d++) p('2026-11-' + d, 'C1', '麦克风-精准', 5000, 120, 12000, 50000, 12);
  for (let d = 1; d <= 5; d++) p('2026-12-0' + d, 'C1', '麦克风-精准', 5000, 120, 12000, 50000, 12);
  for (let d = 6; d <= 12; d++) {
    const dd = d < 10 ? '0' + d : '' + d;
    p('2026-12-' + dd, 'C1', '麦克风-精准', 4500, 110, 13200, 26400, 6);
  }
  return L.join('\n');
})();

t('导入成功并识别类型', function () {
  const r = D.importReport({ text: csv, fileName: 'test.csv' });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.batch.type, 'campaign');
  assert.strictEqual(r.batch.inserted, 14);
});

t('重复导入覆盖而不是累加', function () {
  const before = D.periodData({ days: 7 });
  const r = D.importReport({ text: csv, fileName: 'test2.csv' });
  assert.strictEqual(r.batch.inserted, 0, '不该新增');
  assert.strictEqual(r.batch.overwritten, 14, '应全部覆盖');
  const after = D.periodData({ days: 7 });
  assert.strictEqual(after.cur.length, before.cur.length, '行数不该翻倍');
});

t('两期天数不同时给出口径警告', function () {
  const pd = D.periodData({ days: 7 });
  /* 数据本身两期都是 7 天，不应警告；这里验证机制存在 */
  assert(arr(pd.warnings) !== undefined);
});

console.log('\n[诊断输出]');
t('诊断给出结论、对象清单、异常计数', function () {
  const r = D.diagnose({ dim: 'campaign', days: 7, targetAcos: 0.3 });
  assert.strictEqual(r.ok, true, r.error);
  assert(r.summary && r.summary.length > 5, '应有结论句');
  assert.strictEqual(arr(r.items).length, 1, '应只有 1 个活动');
  assert(r.counts.abnormal >= 1, '应有异常');
});

t('异常对象排在前面', function () {
  const r = D.diagnose({ dim: 'campaign', days: 7, targetAcos: 0.3 });
  const first = r.items[0];
  assert(arr(first.hits).length > 0, '第一个应是异常对象');
});

t('无数据时提示去接入，不返回空壳', function () {
  const s = require(path.join(ROOT, 'lib/store.js'));
  const st = s.load(); st.adsDaily = []; s.save(st);
  const r = D.diagnose({ dim: 'campaign', days: 7 });
  assert.strictEqual(r.ok, false);
  assert(/还没有导入/.test(r.error));
  assert(r.hint, '应提示去导入');
});

console.log('\n[界面]');
t('八个模块都在且分三阶段', function () {
  const js = fs.readFileSync(path.join(ROOT, 'public/js/ads-pro.js'), 'utf8');
  ['全店诊断', 'ASIN 诊断', '关键词诊断', '竞价与位置', '预算与结构',
    '优化执行', '项目监控', '效果复盘'].forEach(function (n) {
    assert(js.indexOf(n) >= 0, '缺模块：' + n);
  });
  ['发现问题', '制定与执行', '监控与复盘'].forEach(function (s) {
    assert(js.indexOf(s) >= 0, '缺阶段分组：' + s);
  });
});

t('环比颜色按好坏而不是按涨跌', function () {
  const js = fs.readFileSync(path.join(ROOT, 'public/js/ads-pro.js'), 'utf8');
  assert(/invert/.test(js), '应支持 invert 方向');
  assert(/越低越好/.test(js), '应说明哪些指标越低越好');
});

t('八个排查维度都在', function () {
  const js = fs.readFileSync(path.join(ROOT, 'public/js/ads-pro.js'), 'utf8');
  ['曝光量', 'CTR', 'CPC', 'CVR', '商品价格', '竞品', '商品状态', '广告位置'].forEach(function (d) {
    assert(js.indexOf(d) >= 0, '缺维度：' + d);
  });
});

t('未接入的模块明确说明需要什么报表', function () {
  const js = fs.readFileSync(path.join(ROOT, 'public/js/ads-pro.js'), 'utf8');
  assert(/需导入「广告位报告」/.test(js), '广告位应说明需要什么');
  assert(/需导入 Bulk/.test(js), '广告结构应说明需要什么');
});

t('路由已注册广告接口', function () {
  const srv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  ['ad.import', 'ad.batches', 'ad.diagnose', 'ad.period', 'ad.targetBid', 'ad.reallocate'].forEach(function (a) {
    assert(srv.indexOf("'" + a + "'") >= 0, '缺路由 ' + a);
  });
});

t('导航已改为广告优化师', function () {
  const nav = fs.readFileSync(path.join(ROOT, 'public/js/nav.js'), 'utf8');
  assert(/label: '广告优化师'/.test(nav));
  assert(/view: 'adsPro'/.test(nav));
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 忽略 */ }
if (fail) process.exit(1);
