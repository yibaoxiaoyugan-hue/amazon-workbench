/* 广告优化师 V4 · 效果复盘与知识库验收
 *
 * 文档要求：
 *   1) 复盘十项模板（背景/问题/原因/执行/效果/外部影响/结论/经验/范围/注意事项）
 *   2) 四类结论：验证有效 / 未达预期 / 证据不足 / 已回退
 *   3) **运营确认后**才进知识库
 *   4) 下次遇到相似问题能检索历史经验
 *
 * 额外防呆：
 *   5) 没有监控数据不能复盘（避免编造）
 *   6) 「可复用经验」为空不许进知识库（检索到也没用）
 */
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');

const TMP = path.join(os.tmpdir(), '_rvv4_'+Date.now());
process.env.LI_DATA_DIR = TMP;
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 首次 */ }

const assert = require('assert');
const ROOT = path.join(__dirname, '..');
const D = require(path.join(ROOT, 'lib/ads-data.js'));
const E = require(path.join(ROOT, 'lib/ads-exec.js'));
const M = require(path.join(ROOT, 'lib/ads-monitor.js'));
const R = require(path.join(ROOT, 'lib/ads-review.js'));
const store = require(path.join(ROOT, 'lib/store.js'));

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}
function arr(x) { return Array.isArray(x) ? x : []; }
function mk(rows) {
  return ['日期,广告活动ID,广告活动名称,曝光量,点击量,花费,广告销售额,广告订单']
    .concat(rows.map(function (r) { return r.join(','); })).join('\n');
}

/* 建一个项目：执行前 ACOS 恶化 */
const b = [];
[29, 30].forEach(function (d) { b.push(['2026-11-' + d, 'C1', '麦克风', 5000, 120, 12000, 50000, 12]); });
for (let d = 1; d <= 5; d++) b.push(['2026-12-0' + d, 'C1', '麦克风', 5000, 120, 12000, 50000, 12]);
for (let d = 6; d <= 12; d++) b.push(['2026-12-' + String(d).padStart(2, '0'), 'C1', '麦克风', 4500, 110, 15400, 26400, 6]);
D.importReport({ text: mk(b), fileName: 'b.csv' });
const dg = D.diagnose({ dim: 'campaign', days: 7, targetAcos: 0.3 });
E.generate({ items: dg.items, targetAcos: 0.3 });
const watchable = E.list({}).rows.filter(function (r) { return r.watchable; });
const ex = E.execute({ ids: watchable.map(function (r) { return r.id; }), ignoreConflicts: true });
const PID = ex.projects[0].id;

console.log('\n[复盘前置条件]');
t('没有监控数据时拒绝复盘', function () {
  const r = R.draft({ id: PID });
  assert.strictEqual(r.ok, false);
  assert(/还没有可用的监控数据/.test(r.error));
  assert(r.hint, '应提示先做什么');
});

console.log('\n[十项模板]');
t('准备执行后数据', function () {
  /* 有效场景：CPC 降、ACOS 降、订单基本不变 */
  const a = [];
  for (let d = 13; d <= 26; d++) a.push(['2026-12-' + String(d).padStart(2, '0'), 'C1', '麦克风', 4600, 108, 10600, 34000, 8]);
  D.importReport({ text: mk(a), fileName: 'a.csv' });
  M.evaluateProject({ id: PID });
  const pj = arr(store.load().adsProjects)[0];
  assert(pj.monitor && pj.monitor.status !== 'waiting', '应有监控结果');
});

t('十项字段齐全', function () {
  const r = R.draft({ id: PID });
  assert.strictEqual(r.ok, true, r.error);
  ['background', 'originalIssue', 'causeJudgement', 'execution', 'effect',
    'externalFactors', 'conclusion', 'reusable', 'scope', 'caution']
    .forEach(function (k) {
      assert(r.report[k], '缺字段 ' + k);
      assert(r.report[k].label, k + ' 缺中文名');
    });
  assert.strictEqual(Object.keys(r.report).length, 10, '应正好 10 项');
});

t('数据类字段自动填，判断类字段标需填写', function () {
  const r = R.draft({ id: PID });
  ['background', 'originalIssue', 'execution', 'effect'].forEach(function (k) {
    assert.strictEqual(r.report[k].needInput, false, k + ' 应自动填');
    assert(r.report[k].auto, k + ' 自动内容不能为空');
  });
  ['causeJudgement', 'externalFactors', 'reusable', 'caution'].forEach(function (k) {
    assert.strictEqual(r.report[k].needInput, true, k + ' 应标记需人来判断');
  });
});

t('外部影响必须人工填（系统不知道竞品动作）', function () {
  const r = R.draft({ id: PID });
  assert.strictEqual(r.report.externalFactors.needInput, true);
  assert(/不能编/.test(r.report.externalFactors.hint || ''), '要说明为什么不能自动填');
});

t('自动结论有 label 与理由', function () {
  const r = R.draft({ id: PID });
  assert(r.verdict && r.verdict.label, '应有结论标签');
  assert(r.verdict.reason, '应说明依据');
  assert(R.VERDICT[r.verdict.key], '结论应在四类之内');
});

console.log('\n[四类结论]');
t('四类结论都有定义与后续处理', function () {
  const keys = Object.keys(R.VERDICT);
  assert.strictEqual(keys.length, 4);
  keys.forEach(function (k) {
    assert(R.VERDICT[k].label && R.VERDICT[k].tone && R.VERDICT[k].next, k + ' 定义不完整');
  });
});

t('证据不足：天数不够时自动判该类', function () {
  const s = store.load();
  s.adsProjects[0].monitor.daysAfter = 3;
  store.save(s);
  const r = R.draft({ id: PID });
  assert.strictEqual(r.verdict.key, 'insufficient', '3 天应判证据不足');
  assert(/不足 7 天/.test(r.verdict.reason));
  s.adsProjects[0].monitor.daysAfter = 14;
  store.save(s);
});

console.log('\n[保存复盘]');
t('未选结论时拒绝保存', function () {
  const r = R.save({ projectId: PID });
  assert.strictEqual(r.ok, false);
  assert(/请选择复盘结论/.test(r.error));
});

t('保存成功并标记项目已完成', function () {
  const r = R.save({
    projectId: PID, verdict: 'effective',
    fields: {
      background: '日本站麦克风 ACOS 恶化', originalIssue: 'ACOS 从 24% 涨到 58%',
      causeJudgement: 'CPC 上涨且转化下滑', execution: '竞价 140→72',
      effect: 'CPC 降 21%，ACOS 降', externalFactors: '竞品同期提价',
      conclusion: '验证有效', reusable: '降价 10-15% 试探比一步到位更安全，先观察 3 天',
      scope: '日本站电子配件类，成熟期产品', caution: '新品期不适用，需先保证曝光'
    },
    ruleIds: ['AD003', 'AD004'], site: 'JP', category: '电子配件', stage: '成熟期',
    outcome: { cpc: -21, acos: -13 }
  });
  assert.strictEqual(r.ok, true, r.error);
  assert(r.review.id);
  const pj = arr(store.load().adsProjects)[0];
  assert.strictEqual(pj.status, '已完成');
});

t('同一项目重复保存只保留一份', function () {
  const before = R.list({}).rows.length;
  R.save({ projectId: PID, verdict: 'effective', fields: { reusable: '再试一次' } });
  const after = R.list({}).rows.length;
  assert.strictEqual(after, before, '不该产生第二份复盘');
});

console.log('\n[纳入知识库]');
t('可复用经验为空时拒绝纳入', function () {
  const rev = R.list({}).rows.find(function (x) { return x.projectId === PID; });
  rev.fields = { reusable: '' };
  const s = store.load();
  const r0 = arr(s.adsReviews).find(function (x) { return x.id === rev.id; });
  r0.fields = { reusable: '  ' };
  store.save(s);
  const r = R.confirm({ id: rev.id });
  assert.strictEqual(r.ok, false);
  assert(/可复用经验/.test(r.error));
  assert(r.hint, '应说明为什么');
});

t('填好经验后可纳入', function () {
  const rev = R.list({}).rows.find(function (x) { return x.projectId === PID; });
  R.save({ projectId: PID, verdict: 'effective',
    fields: { reusable: '降价 10-15% 试探比一步到位更安全，先观察 3 天',
      caution: '新品期不适用', effect: 'CPC 降 21%' },
    ruleIds: ['AD003', 'AD004'], site: 'JP', category: '电子配件' });
  const r = R.confirm({ id: rev.id });
  assert.strictEqual(r.ok, true, r.error);
  assert(r.knowledge && r.knowledge.id);
  assert(r.knowledge.experience, '知识条目要有经验内容');
});

t('未确认的复盘不进知识库', function () {
  const kb = R.knowledge({});
  arr(kb.items).forEach(function (k) {
    const rev = arr(store.load().adsReviews).find(function (x) { return x.id === k.reviewId; });
    assert(rev.confirmed, '知识库里不应有未确认的复盘');
  });
});

console.log('\n[知识检索]');
t('按问题类型能检索到相似案例', function () {
  const r = R.searchKnowledge({ ruleId: 'AD003', action: '降低竞价', site: 'JP' });
  assert.strictEqual(r.ok, true);
  assert(r.count > 0, '应命中');
  assert(/相似案例/.test(r.message), r.message);
  assert(arr(r.hits[0].matchReasons).length > 0, '应说明为什么匹配');
});

t('检索结论包含参考经验（文档要求的表达）', function () {
  const r = R.searchKnowledge({ ruleId: 'AD003' });
  assert(/参考经验/.test(r.message), '应给出参考经验：' + r.message);
});

t('无关查询返回空并说明', function () {
  const r = R.searchKnowledge({ ruleId: 'AD999' });
  assert.strictEqual(r.count, 0);
  assert(/没有找到相似案例/.test(r.message));
  assert(/建议做复盘沉淀/.test(r.message), '应给出下一步建议');
});

t('知识库为空时检索给友好提示', function () {
  const s = store.load();
  s.adsKnowledge = [];
  store.save(s);
  const r = R.searchKnowledge({ ruleId: 'AD003' });
  assert.strictEqual(r.count, 0);
  assert(/还没有案例/.test(r.message));
});

console.log('\n[列表与待复盘]');
t('列表统计四类结论与已纳入数', function () {
  const s = store.load();
  const l = R.list({});
  assert.strictEqual(l.ok, true);
  assert(typeof l.counts['全部'] === 'number');
  assert(typeof l.counts['已纳入'] === 'number');
  Object.keys(R.VERDICT).forEach(function (k) {
    assert(typeof l.counts[k] === 'number', '缺统计 ' + k);
  });
});

t('待复盘列表只含没有复盘的待复盘项目', function () {
  const s = store.load();
  s.adsProjects.push({ id: 'p2', code: 'AD-2', name: '测试', asin: 'X', status: '待复盘', tasks: [], checkpoints: [] });
  store.save(s);
  const l = R.list({});
  assert(arr(l.pending).some(function (x) { return x.id === 'p2'; }), '应出现在待复盘');
});

console.log('\n[界面]');
t('复盘页有十项模板编辑器与知识库入口', function () {
  const js = fs.readFileSync(path.join(ROOT, 'public/js/ads-pro.js'), 'utf8');
  assert(/revEditor/.test(js), '应有编辑器');
  assert(/kbPanel/.test(js), '应有知识库面板');
  assert(/需填写/.test(js) && /自动/.test(js), '应区分自动填与人填');
  assert(/纳入知识库/.test(js), '应有纳入操作');
});

t('路由已注册复盘接口', function () {
  const srv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  ['ad.review.draft', 'ad.review.list', 'ad.review.save', 'ad.review.confirm',
    'ad.review.reject', 'ad.kb.search', 'ad.kb.list'].forEach(function (a) {
    assert(srv.indexOf("'" + a + "'") >= 0, '缺路由 ' + a);
  });
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 忽略 */ }
if (fail) process.exit(1);
