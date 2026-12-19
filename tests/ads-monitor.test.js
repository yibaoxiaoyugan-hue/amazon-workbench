/* 广告优化师 V3 · 项目监控自动对比验收
 *
 * 文档要求（最关键一条）：
 *   「没有新数据时不能虚构监控结果。」
 *   「如果没有接入广告 API，依然可以定时检查项目是否到期，并提示用户上传最新报表。」
 *
 * 重点验：
 *   1) 没有执行后数据 → 明确"待上传"，绝不拿执行前数据充当效果
 *   2) 有数据 → 对比执行前快照，按阈值判定风险
 *   3) 订单下降超阈值必须报风险（这是文档核心场景）
 *   4) 降价没降下来（CPC 反而涨）也要报风险
 *   5) 导入报表后自动检查，不用手动点
 */
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');

const TMP = path.join(os.tmpdir(), '_monv3_'+Date.now());
process.env.LI_DATA_DIR = TMP;
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 首次 */ }

const assert = require('assert');
const ROOT = path.join(__dirname, '..');
const D = require(path.join(ROOT, 'lib/ads-data.js'));
const E = require(path.join(ROOT, 'lib/ads-exec.js'));
const M = require(path.join(ROOT, 'lib/ads-monitor.js'));

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}
function arr(x) { return Array.isArray(x) ? x : []; }
function mk(rows) {
  const L = ['日期,广告活动ID,广告活动名称,曝光量,点击量,花费,广告销售额,广告订单'];
  rows.forEach(function (r) { L.push(r.join(',')); });
  return L.join('\n');
}

/* 执行前：ACOS 恶化，触发降竞价建议 */
const before = mk((function () {
  const rows = [];
  [29, 30].forEach(function (d) { rows.push(['2026-11-' + d, 'C1', '麦克风', 5000, 120, 12000, 50000, 12]); });
  for (let d = 1; d <= 5; d++) rows.push(['2026-12-0' + d, 'C1', '麦克风', 5000, 120, 12000, 50000, 12]);
  for (let d = 6; d <= 12; d++) rows.push(['2026-12-' + String(d).padStart(2, '0'), 'C1', '麦克风', 4500, 110, 15400, 26400, 6]);
  return rows;
})());
D.importReport({ text: before, fileName: 'before.csv' });

const dg = D.diagnose({ dim: 'campaign', days: 7, targetAcos: 0.3 });
E.generate({ items: dg.items, targetAcos: 0.3 });
const watchable = E.list({}).rows.filter(function (r) { return r.watchable; });
const ex = E.execute({ ids: watchable.map(function (r) { return r.id; }), ignoreConflicts: true });
const PID = ex.projects[0].id;

console.log('\n[快照完整性]');
t('快照含订单基线（判断风险的关键）', function () {
  const s = require(path.join(ROOT, 'lib/store.js')).load();
  const pj = arr(s.adsProjects)[0];
  const m = pj.baseline.metrics;
  assert(m.ordersPerDay !== null && m.ordersPerDay !== undefined, '必须有日均订单基线');
  assert(m.ordersPerDay > 0, '基线应大于 0，实际 ' + m.ordersPerDay);
  assert(m.spend !== null && m.spend > 0, '应有花费基线');
});

t('快照含真实 ACOS（不是 0）', function () {
  const s = require(path.join(ROOT, 'lib/store.js')).load();
  const m = arr(s.adsProjects)[0].baseline.metrics;
  assert(m.acos !== null && m.acos > 0, 'ACOS 基线不能是 0 或 null，实际 ' + m.acos);
});

t('未采集的字段明确列出', function () {
  const s = require(path.join(ROOT, 'lib/store.js')).load();
  const miss = arr(arr(s.adsProjects)[0].baseline.missing);
  assert(miss.length > 0, '应列出未采集项');
  assert(miss.some(function (x) { return /评分|竞品/.test(x); }), '应含外部数据项');
});

console.log('\n[无数据时不虚构]');
t('没有执行后数据 → 状态 waiting 并说明', function () {
  const r = M.evaluateProject({ id: PID });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.status, 'waiting', '应为 waiting，实际 ' + r.status);
  assert(/还没有数据/.test(r.message), r.message);
  assert(r.hint, '应提示去上传报表');
});

t('无数据时明确声明不做效果判断', function () {
  const r = M.evaluateProject({ id: PID });
  assert(/不做效果判断/.test(r.note || ''), '必须声明：' + r.note);
});

t('无数据时不能出现执行后的指标', function () {
  const r = M.evaluateProject({ id: PID });
  assert(!r.after, '不该有 after 数据');
  assert(!r.delta, '不该有变化数据');
});

console.log('\n[有数据时自动对比]');
t('导入执行后数据并对比', function () {
  /* 执行日取项目实际 executedAt（代码用 Date.now()，会随时间变），after 数据必须
     严格晚于执行日；写死日期会随时间推移失效，导致被判为 waiting。 */
  const s0 = require(path.join(ROOT, 'lib/store.js')).load();
  const pj0 = arr(s0.adsProjects).find(function (x) { return x.id === PID; });
  const execDay = String(pj0.executedAt || '').slice(0, 10);
  const afterDate = function (n) {
    const d = new Date(execDay + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  /* 执行日之后：CPC 从 140 降到 110，但订单从 6/天 掉到 4/天 */
  const after = mk([1, 2, 3, 4].map(function (n) {
    return [afterDate(n), 'C1', '麦克风', 4200, 100, 11000, 20000, 4];
  }));
  const im = D.importReport({ text: after, fileName: 'after.csv' });
  assert.strictEqual(im.ok, true);

  const r = M.evaluateProject({ id: PID });
  assert.strictEqual(r.ok, true);
  assert.notStrictEqual(r.status, 'waiting', '有数据后不该还是 waiting');
  assert(r.after && r.after.cpc !== null, '应有执行后 CPC');
  assert(r.delta && r.delta.cpc !== null, '应有 CPC 变化');
  assert(r.delta.cpc < 0, 'CPC 应下降');
});

t('订单下降超阈值 → 风险预警', function () {
  const r = M.evaluateProject({ id: PID });
  assert.strictEqual(r.status, 'risk', '订单大跌应判风险，实际 ' + r.status);
  const f = arr(r.findings).find(function (x) { return x.kind === 'orderDrop'; });
  assert(f, '应有订单下降的判定');
  assert.strictEqual(f.level, 'risk');
  assert(/超过风险阈值/.test(f.text), f.text);
});

t('同时指出 CPC 降价生效（不能只报坏消息）', function () {
  const r = M.evaluateProject({ id: PID });
  const f = arr(r.findings).find(function (x) { return x.kind === 'cpcDown'; });
  assert(f, '应给出 CPC 下降的正向结论');
});

t('判定明细每条都有 level 和 text', function () {
  const r = M.evaluateProject({ id: PID });
  arr(r.findings).forEach(function (f) {
    assert(f.level && f.text, '判定项缺字段');
  });
});

t('数据天数不足时给出样本提醒', function () {
  const r = M.evaluateProject({ id: PID });
  const f = arr(r.findings).find(function (x) { return x.kind === 'sample'; });
  assert(f, '4 天数据应提示样本偏少');
});

console.log('\n[项目状态推进]');
t('风险项目状态变为风险预警', function () {
  const s = require(path.join(ROOT, 'lib/store.js')).load();
  const pj = arr(s.adsProjects).find(function (x) { return x.id === PID; });
  assert.strictEqual(pj.status, '风险预警');
  assert(arr(pj.logs).some(function (l) { return /自动检查/.test(l.text); }), '应有自动检查记录');
});

t('监控节点按天数推进', function () {
  const s = require(path.join(ROOT, 'lib/store.js')).load();
  const pj = arr(s.adsProjects).find(function (x) { return x.id === PID; });
  const done = arr(pj.checkpoints).filter(function (c) { return c.status === '已完成'; });
  assert(done.length > 0, '执行的 D+1/D+3 应已完成');
  done.forEach(function (c) {
    assert(c.result, '完成节点要有结果');
    assert(c.checkedAt, '完成节点要有检查时间');
  });
});

console.log('\n[批量检查与预警]');
t('批量检查汇总四类结果', function () {
  const r = M.evaluateAll();
  assert.strictEqual(r.ok, true);
  assert(typeof r.summary === 'string' && r.summary.length > 5);
  assert(typeof r.okCount === 'number');
  assert(typeof r.riskCount === 'number');
  assert(typeof r.waitingCount === 'number');
});

t('预警列表列出风险项', function () {
  const a = M.alerts();
  assert.strictEqual(a.ok, true);
  assert(a.count > 0, '应至少有 1 条预警');
  assert(arr(a.alerts).some(function (x) { return x.kind === 'orderDrop'; }), '应有订单下降预警');
});

t('逾期节点也会进预警', function () {
  const s = require(path.join(ROOT, 'lib/store.js')).load();
  const pj = arr(s.adsProjects)[0];
  /* 造一个已逾期的待检查节点 */
  pj.checkpoints.push({ day: 99, dueAt: '2020-01-01', status: '待检查', result: null });
  require(path.join(ROOT, 'lib/store.js')).save(s);
  const a = M.alerts();
  assert(arr(a.alerts).some(function (x) { return x.kind === 'overdue'; }), '应报逾期');
});

console.log('\n[导入即自动检查]');
t('导入报表会自动触发监控检查', function () {
  const srv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert(/monitorCheck/.test(srv), '导入结果里应带监控检查');
  assert(/evaluateAll/.test(srv), '导入后应调用批量检查');
});

t('导入结果的监控检查失败不影响导入本身', function () {
  const srv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert(/catch[\s\S]{0,120}monitorCheck[\s\S]{0,60}失败/.test(srv), '应有 try/catch 兜底');
});

console.log('\n[界面]');
t('监控页展示预警面板与对比', function () {
  const js = fs.readFileSync(path.join(ROOT, 'public/js/ads-pro.js'), 'utf8');
  assert(/风险预警/.test(js), '应有预警面板');
  assert(/monitorCompare/.test(js), '应有对比渲染');
  assert(/效果对比/.test(js), '应有对比标题');
  assert(/待上传/.test(js), '应有待上传提示');
});

t('对比区区分"执行前/执行后"并标注数据范围', function () {
  const js = fs.readFileSync(path.join(ROOT, 'public/js/ads-pro.js'), 'utf8');
  assert(/执行前/.test(js) && /执行后/.test(js), '要能看出前后');
  assert(/执行后 .* 天/.test(js) || /daysAfter/.test(js), '应标注执行后天数');
});

t('路由已注册监控接口', function () {
  const srv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  ['ad.monitor.eval', 'ad.monitor.all', 'ad.monitor.alerts'].forEach(function (a) {
    assert(srv.indexOf("'" + a + "'") >= 0, '缺路由 ' + a);
  });
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 忽略 */ }
if (fail) process.exit(1);
