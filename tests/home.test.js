/* 首页驾驶舱与全局 AI 助手：真实数据聚合、无来源标注、任务分级 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'home-test-'));
process.env.LI_DATA_DIR = tmp;
const store = require('../lib/store');
const home = require('../lib/home');
const ai = require('../lib/ai-assistant');

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); console.log('  ✓ ' + name); pass++; } catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; } }

console.log('\n[首页驾驶舱] 真实数据聚合');
t('首页聚合返回八大功能区且不消耗积分', function () {
  const o = home.overview();
  assert.strictEqual(o.ok, true);
  assert(o.metrics.length >= 8);
  assert(o.brief.items.length >= 5);
  assert(Array.isArray(o.todos.list));
  assert(Array.isArray(o.automation.list));
  assert(Array.isArray(o.trends.series));
  assert(Array.isArray(o.projects.list));
  assert(Array.isArray(o.tools.list));
  assert(Array.isArray(o.sync.list));
  assert(o.sourceNote.indexOf('真实') >= 0);
});
t('核心经营指标无来源时标注未接入，不生成估算数字', function () {
  const o = home.overview();
  ['sales', 'orders', 'sessions', 'cvr', 'adSpend', 'acos', 'tacos', 'profit'].forEach(function (id) {
    const m = o.metrics.find(function (x) { return x.id === id; });
    assert(m, '缺少指标 ' + id);
    assert.strictEqual(m.status, 'no_source');
    assert.strictEqual(m.value, null);
    assert(m.display.indexOf('未接入') >= 0 || m.display === '—');
  });
});
t('真实指标来自已落库业务数据', function () {
  const o = home.overview();
  const monitored = o.metricCatalog.find(function (x) { return x.id === 'monitored'; });
  assert.strictEqual(monitored.status, 'real');
  assert.strictEqual(monitored.value, (store.load().products || []).length);
});
t('待办按 P1 优先且同 key 去重', function () {
  const o = home.overview();
  const keys = o.todos.list.map(function (x) { return x.key; });
  assert.strictEqual(new Set(keys).size, keys.length);
  const ranks = { P1: 0, P2: 1, P3: 2 };
  for (let i = 1; i < o.todos.list.length; i++) {
    assert(ranks[o.todos.list[i - 1].priority] <= ranks[o.todos.list[i].priority]);
  }
  assert(o.todos.note.indexOf('待核查假设') >= 0);
});
t('趋势仅使用真实时间序列，未接入字段单列', function () {
  const o = home.overview();
  assert(o.trends.series.every(function (s) { return s.points.length > 0 && s.source; }));
  assert(o.trends.unsourced.some(function (u) { return u.key === 'sales'; }));
  assert(o.trends.unsourced.some(function (u) { return u.key === 'adSpend'; }));
});
t('自定义指标、工具与待办状态可持久化', function () {
  const m = home.saveMetricIds(['sales', 'monitored']);
  assert.deepStrictEqual(m.homeMetricIds, ['sales', 'monitored']);
  const o1 = home.overview();
  assert.strictEqual(o1.metrics.length, 2);
  const tools = home.saveTools([{ id: 't_data', label: '数据中心', view: 'data', fav: true }]);
  assert.strictEqual(tools.homeTools[0].fav, true);
  const realKey = o1.todos.list[0].key;
  const u = home.updateTodo({ key: realKey, status: '处理中', owner: '运营A', dueAt: '2026-12-31' });
  assert.strictEqual(u.todo.owner, '运营A');
  const t2 = home.overview().todos.list.find(function (x) { return x.key === realKey; });
  assert.strictEqual(t2.status, '处理中');
  assert.strictEqual(t2.owner, '运营A');
});

console.log('\n[全局 AI 助手] 业务查询调用与能力边界');
t('AI 简报回答引用今日简报真实条目', function () {
  const r = ai.ask('帮我总结今天的运营情况');
  assert.strictEqual(r.ok, true);
  assert(r.answer.indexOf('今日运营情况') >= 0);
  assert(r.evidence.length >= 5);
  assert.strictEqual(r.view, 'home');
});
t('AI 对广告和库存问题明确说明无数据源，不编造数字', function () {
  const a = ai.ask('帮我检查所有商品的广告表现');
  assert(a.answer.indexOf('未接入') >= 0);
  assert.strictEqual(a.evidence.length, 0);
  const b = ai.ask('哪些产品需要补货？');
  assert(b.answer.indexOf('未接入') >= 0);
  assert(!/可售\s*\d+\s*天/.test(b.answer));
});
t('AI 销量归因不做确定结论', function () {
  const r = ai.ask('为什么昨天销量下降了？');
  assert(r.answer.indexOf('无法确认') >= 0);
  assert(r.answer.indexOf('不是销量下降的确定原因') >= 0);
});
t('AI 不会擅自执行消耗积分的任务', function () {
  const r = ai.ask('运行巡检');
  assert(r.answer.indexOf('积分') >= 0);
  assert(r.answer.indexOf('0 积分') >= 0);
});
t('AI 未连接的问题返回能力边界与建议', function () {
  const r = ai.ask('帮我写一首诗');
  assert(r.answer.indexOf('尚未连接') >= 0);
  assert(r.followups.length > 0);
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
fs.rmSync(tmp, { recursive: true, force: true });
if (fail) process.exitCode = 1;
