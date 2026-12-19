/* 广告优化师 V2 · 优化执行中心验收
 *
 * 文档要求：
 *   1) 每条建议含 问题来源/发现问题/当前参数/建议参数/目标/风险/回退/监控周期
 *   2) 执行前检查建议冲突（尤其同对象同时改多个变量）
 *   3) 确认执行后自动创建监控项目 + 保存执行前快照
 *
 * 额外加的判断（防呆）：
 *   4) 同对象同动作不生成两条重复建议
 *   5) 排查类建议不建监控项目（无参数变更，无法用报表衡量）
 */
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');

const TMP = path.join(os.tmpdir(), '_exv2_'+Date.now());
process.env.LI_DATA_DIR = TMP;
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 首次 */ }

const assert = require('assert');
const ROOT = path.join(__dirname, '..');
const D = require(path.join(ROOT, 'lib/ads-data.js'));
const E = require(path.join(ROOT, 'lib/ads-exec.js'));

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}
function arr(x) { return Array.isArray(x) ? x : []; }

/* 造数据：ACOS 从 24% 恶化到 58%，CPC 上涨 */
const L = ['日期,广告活动ID,广告活动名称,曝光量,点击量,花费,广告销售额,广告订单'];
const p = function (d, c, n, i, k, s, a, o) { L.push([d, c, n, i, k, s, a, o].join(',')); };
[29, 30].forEach(function (d) { p('2026-11-' + d, 'C1', '麦克风', 5000, 120, 12000, 50000, 12); });
for (let d = 1; d <= 5; d++) p('2026-12-0' + d, 'C1', '麦克风', 5000, 120, 12000, 50000, 12);
for (let d = 6; d <= 12; d++) {
  p('2026-12-' + String(d).padStart(2, '0'), 'C1', '麦克风', 4500, 110, 15400, 26400, 6);
}
D.importReport({ text: L.join('\n'), fileName: 't.csv' });
const dg = D.diagnose({ dim: 'campaign', days: 7, targetAcos: 0.3 });

console.log('\n[建议生成]');
t('诊断结果能生成建议', function () {
  const r = E.generate({ items: dg.items, targetAcos: 0.3 });
  assert.strictEqual(r.ok, true, r.error);
  assert(r.created >= 2, '应生成至少 2 条，实际 ' + r.created);
});

t('每条建议字段齐全（文档要求的 11 项）', function () {
  const rows = E.list({}).rows;
  assert(rows.length > 0);
  rows.forEach(function (r) {
    assert(r.source, '缺问题来源');
    assert(r.problem, '缺发现问题');
    assert(r.actionLabel, '缺动作名');
    assert(arr(r.monitorDays).length > 0, '缺监控周期');
    assert('before' in r, '缺当前参数');
    assert('after' in r, '缺建议参数');
    /* watchable 的建议必须有目标/风险/回退 */
    if (r.watchable) {
      assert(r.goal, r.ruleId + ' 缺优化目标');
      assert(r.risk, r.ruleId + ' 缺风险控制');
      assert(r.rollback, r.ruleId + ' 缺回退方案');
    }
  });
});

t('同对象同动作只生成一条（不重复降竞价）', function () {
  const rows = E.list({}).rows;
  const byAction = {};
  rows.forEach(function (r) {
    const k = r.asin + '|' + r.action;
    assert(!byAction[k], '同一对象的同一动作出现了两次：' + r.action);
    byAction[k] = 1;
  });
});

t('同一天重复生成不会翻倍', function () {
  const before = E.list({}).rows.length;
  E.generate({ items: dg.items, targetAcos: 0.3 });
  const after = E.list({}).rows.length;
  assert.strictEqual(after, before, '重复生成不该新增');
});

t('降竞价建议带具体前后数值', function () {
  const r = E.list({}).rows.find(function (x) { return x.action === 'update_bid'; });
  assert(r, '应有降竞价建议');
  assert(r.before.cpc > 0, '应有当前 CPC');
  assert(r.after.cpc > 0, '应有建议 CPC');
  assert(r.after.cpc < r.before.cpc, '建议值应低于当前值');
});

t('排查类建议标为不建项目', function () {
  const r = E.list({}).rows.find(function (x) { return x.action === 'fix_listing'; });
  assert(r, '应有排查类建议');
  assert.strictEqual(r.watchable, false, '排查类不该建项目');
});

t('低置信度建议明确说明为什么', function () {
  const r = E.list({}).rows.find(function (x) { return x.confidence === 'low'; });
  assert(r, '应有低置信度建议');
  assert(r.confidenceNote && r.confidenceNote.length > 10, '低置信度必须解释原因');
});

console.log('\n[冲突检测]');
t('排查类与改参数并存时报冲突', function () {
  const r = E.list({});
  assert(arr(r.conflicts).length > 0, '应检测到冲突');
  const c = arr(r.conflicts)[0];
  assert(c.message && c.advice, '冲突要有说明与建议');
});

t('只有一条建议时不报冲突', function () {
  const rows = E.list({}).rows.filter(function (x) { return x.action === 'update_bid'; });
  const cf = E.detectConflicts(rows);
  assert.strictEqual(arr(cf.conflicts).filter(function (c) { return c.type === 'mixVariables'; }).length, 0);
});

t('同对象降竞价+调预算判为高危冲突', function () {
  const cf = E.detectConflicts([
    { id: 'a', asin: 'X1', productName: '测试', action: 'update_bid', watchable: true },
    { id: 'b', asin: 'X1', productName: '测试', action: 'update_budget', watchable: true }
  ]);
  const hit = arr(cf.conflicts).find(function (c) { return c.type === 'mixVariables'; });
  assert(hit, '应识别混变量冲突');
  assert.strictEqual(hit.level, 'high');
  assert(/无法判断/.test(hit.advice), '应说明为什么不能同时改');
});

console.log('\n[执行与项目]');
t('只选排查类时拒绝建项目并说明', function () {
  const rows = E.list({}).rows.filter(function (x) { return !x.watchable; });
  assert(rows.length > 0);
  const r = E.execute({ ids: rows.map(function (x) { return x.id; }) });
  assert.strictEqual(r.ok, false);
  assert(/没有可量化的参数变更/.test(r.error));
  assert(r.hint, '应提示怎么做');
});

t('执行可监控建议会创建项目', function () {
  const rows = E.list({}).rows.filter(function (x) { return x.watchable; });
  assert(rows.length > 0, '需要可监控建议');
  const r = E.execute({ ids: rows.map(function (x) { return x.id; }), ignoreConflicts: true });
  assert.strictEqual(r.ok, true, r.error);
  assert(arr(r.projects).length >= 1, '应创建项目');
});

t('项目含编号、任务、监控节点、执行前快照', function () {
  const s = require(path.join(ROOT, 'lib/store.js')).load();
  const pj = arr(s.adsProjects)[0];
  assert(pj, '应有项目');
  assert(/^AD-\d{8}-\d{3}$/.test(pj.code), '编号格式应为 AD-YYYYMMDD-NNN，实际 ' + pj.code);
  assert(arr(pj.tasks).length > 0, '应有任务');
  assert(arr(pj.checkpoints).length === 4, '应有 D+1/3/7/14 四个节点');
  assert(pj.baseline && pj.baseline.metrics, '应保存执行前快照');
  assert(arr(pj.baseline.missing).length > 0, '未采集的数据要标出来，不能假装有');
});

t('执行后建议状态变已执行并回指项目', function () {
  const rows = E.list({}).rows.filter(function (x) { return x.status === '已执行'; });
  assert(rows.length > 0);
  rows.forEach(function (r) {
    assert(r.projectId, '已执行建议应回指项目 ID');
    assert(arr(r.logs).some(function (l) { return /已确认执行/.test(l.text); }), '应有执行记录');
  });
});

t('高危冲突未确认时拦住执行', function () {
  /* 造两条同对象冲突建议 */
  const s = require(path.join(ROOT, 'lib/store.js')).load();
  s.adsRecs = [
    { id: 'r1', asin: 'Z1', productName: '测试', action: 'update_bid', actionLabel: '降竞价',
      status: '待审核', watchable: true, priority: 'P0', ruleId: 'AD003', source: 'x',
      problem: 'x', before: { cpc: 100 }, after: { cpc: 80 }, goal: 'g', risk: 'r', rollback: 'b',
      monitorDays: [1, 3], note: '', logs: [], at: new Date().toISOString() },
    { id: 'r2', asin: 'Z1', productName: '测试', action: 'update_budget', actionLabel: '调预算',
      status: '待审核', watchable: true, priority: 'P1', ruleId: 'AD007', source: 'x',
      problem: 'x', before: {}, after: {}, goal: 'g', risk: 'r', rollback: 'b',
      monitorDays: [1, 3], note: '', logs: [], at: new Date().toISOString() }
  ];
  s.adsProjects = [];
  require(path.join(ROOT, 'lib/store.js')).save(s);
  const r = E.execute({ ids: ['r1', 'r2'] });
  assert.strictEqual(r.ok, false, '应被拦住');
  assert(arr(r.conflicts).length > 0, '应返回冲突详情');
  /* 强制可执行 */
  const r2 = E.execute({ ids: ['r1', 'r2'], ignoreConflicts: true });
  assert.strictEqual(r2.ok, true, '强制后应可执行');
});

console.log('\n[忽略与暂不处理]');
t('可标记忽略且记录原因', function () {
  const s = require(path.join(ROOT, 'lib/store.js')).load();
  const id = arr(s.adsRecs)[0].id;
  const r = E.dismiss({ ids: [id], status: '已忽略', note: '不值得做' });
  assert.strictEqual(r.ok, true);
  const row = E.list({}).rows.find(function (x) { return x.id === id; });
  assert.strictEqual(row.status, '已忽略');
  assert(arr(row.logs).some(function (l) { return /不值得做/.test(l.text); }), '应记录原因');
});

console.log('\n[界面]');
t('执行页展示冲突面板与建议卡片', function () {
  const js = fs.readFileSync(path.join(ROOT, 'public/js/ads-pro.js'), 'utf8');
  assert(/conflictPanel/.test(js), '应有冲突面板');
  assert(/recList/.test(js), '应有建议列表');
  ['问题来源', '发现问题', '参数变更', '优化目标', '风险控制', '回退方案', '监控周期'].forEach(function (k) {
    assert(js.indexOf(k) >= 0, '建议卡片缺字段：' + k);
  });
});

t('不建项目的建议在界面上有标记', function () {
  const js = fs.readFileSync(path.join(ROOT, 'public/js/ads-pro.js'), 'utf8');
  assert(/不建项目/.test(js), '应标明哪些建议不建项目');
});

t('项目监控页展示真实项目与快照', function () {
  const js = fs.readFileSync(path.join(ROOT, 'public/js/ads-pro.js'), 'utf8');
  assert(/projTable/.test(js), '应有项目表格');
  assert(/执行前快照/.test(js), '应展示快照');
  assert(/未采集/.test(js), '未采集的数据要标出来');
});

t('路由已注册执行接口', function () {
  const srv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  ['ad.rec.generate', 'ad.rec.list', 'ad.rec.update', 'ad.rec.execute', 'ad.rec.dismiss', 'ad.projects']
    .forEach(function (a) {
      assert(srv.indexOf("'" + a + "'") >= 0, '缺路由 ' + a);
    });
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 忽略 */ }
if (fail) process.exit(1);
