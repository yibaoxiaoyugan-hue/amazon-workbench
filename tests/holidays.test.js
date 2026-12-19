/* 节假日与大促日历：只验证可由日历规则推算的日期，防止伪造确切日期 */
'use strict';
const assert = require('assert');
const H = require('../lib/holidays');
const cal = require('../lib/calendar');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.error('  ✗ ' + name + ' :: ' + e.message); fail++; }
}

console.log('\n[1] 各国法定节假日按规则推算');
const y2026 = H.eventsOf(2026);
const find = function (date, region) {
  return y2026.find(function (e) { return e.date === date && e.region === region; });
};
test('日本：元日 / 成人の日（1 月第 2 个周一）', function () {
  assert.ok(find('2026-01-01', 'JP'), '缺少元日');
  assert.ok(find('2026-01-12', 'JP'), '成人の日应为 1 月第 2 个周一');
});
test('日本：春分の日与国民の休日（9/22）', function () {
  assert.ok(find('2026-03-20', 'JP'), '春分の日应为 3/20');
  assert.ok(find('2026-09-23', 'JP'), '秋分の日应为 9/23');
  assert.ok(find('2026-09-22', 'JP'), '9/21 敬老の日与 9/23 秋分之间应为国民の休日');
});
test('日本：节假日落在周日时补休（5/6 振替休日）', function () {
  assert.ok(find('2026-05-06', 'JP'), '5/3 落在周日，5/6 应为振替休日');
});
test('美国：感恩节为 11 月第 4 个周四，独立日遇周六提前', function () {
  assert.ok(find('2026-11-26', 'US'), '感恩节应为 11/26');
  assert.ok(find('2026-07-03', 'US'), '7/4 为周六，联邦假日应提前到 7/3');
});
test('英国：Good Friday 与 Boxing Day 补假', function () {
  assert.ok(find('2026-04-03', 'UK'), 'Good Friday 应为复活节前 2 天');
  assert.ok(find('2026-12-28', 'UK'), 'Boxing Day 落在周六，补假应为 12/28');
});
test('德国：耶稣升天节 = 复活节 + 39 天，统一日 10/3', function () {
  assert.ok(find('2026-05-14', 'DE'), '耶稣升天节应为 5/14');
  assert.ok(find('2026-10-03', 'DE'), '缺少德国统一日');
});
test('复活节算法与公开日历一致（2026-04-05）', function () {
  const e = H.easter(2026);
  assert.strictEqual(e.getMonth() + 1, 4);
  assert.strictEqual(e.getDate(), 5);
});

console.log('\n[2] 亚马逊大促：确定的写死规则，浮动的标注预计');
const amz = y2026.filter(function (e) { return e.kind === 'amazon'; });
test('黑五 = 感恩节次日，网一 = 黑五 + 3 天', function () {
  assert.ok(amz.some(function (e) { return e.date === '2026-11-27' && /Black Friday/.test(e.name); }));
  assert.ok(amz.some(function (e) { return e.date === '2026-11-30' && /Cyber Monday/.test(e.name); }));
});
test('Prime Day / 秋季会员日 / 春季大促标注为预计，并带官方公告提示', function () {
  ['Prime Day', 'Prime Big Deal Days', 'Big Spring Sale'].forEach(function (kw) {
    const hit = amz.filter(function (e) { return e.name.indexOf(kw) >= 0; });
    assert.ok(hit.length, kw + ' 应存在');
    hit.forEach(function (e) {
      assert.strictEqual(e.estimate, true, kw + ' 必须标注预计');
      assert.ok(/官方公告/.test(e.note || ''), kw + ' 需提示以官方公告为准');
    });
  });
});
test('大促不写入无法核实的日期：所有条目都带日期与地区', function () {
  amz.forEach(function (e) {
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(e.date), e.name + ' 缺少日期');
    assert.ok(e.region, e.name + ' 缺地区');
  });
});

console.log('\n[3] 月历网格带节假日与计划（真实数据）');
const state = { products: [], mismatches: [], snapshots: [], settings: {},
  plans: [{ id: 'p1', site: 'JP', type: 'coupon', asins: ['B0TEST'], startDate: '2026-12-10', endDate: '2026-12-12', status: 'active' }] };
const grid = cal.monthGrid(state, 2026, 12);
test('12 月网格覆盖整月并按周一开头', function () {
  assert.strictEqual(grid.firstWeekday, 2, '2026-12-01 为周二');
  assert.strictEqual(grid.cells.filter(function (c) { return c.day; }).length, 31);
  assert.strictEqual(grid.cells.length % 7, 0);
});
test('12 月节假日包含圣诞与节礼日', function () {
  assert.ok(grid.holidays.some(function (h) { return h.date === '2026-12-25'; }));
  assert.ok(grid.holidays.some(function (h) { return h.date === '2026-12-26'; }));
  const day25 = grid.cells.find(function (c) { return c.day === 25; });
  assert.ok(day25.holidays.length >= 2, '12/25 当格应挂上各国节假日');
});
test('计划条目落在对应日期格且带站点与类型', function () {
  const d11 = grid.cells.find(function (c) { return c.day === 11; });
  assert.strictEqual(d11.items.length, 1);
  assert.strictEqual(d11.items[0].site, 'JP');
  assert.strictEqual(d11.items[0].type, 'coupon');
});
test('月历附带免责说明，不把预计日期说成确定', function () {
  assert.ok(/预计/.test(grid.holidayNote));
});
test('已删除的计划不进日历（软删除不继续占排期格）', function () {
  const st2 = { products: [], mismatches: [], snapshots: [], settings: {},
    plans: [
      { id: 'ok', site: 'JP', type: 'coupon', asins: ['B0A'], startDate: '2026-12-10', endDate: '2026-12-10', status: 'active' },
      { id: 'gone', site: 'JP', type: 'deal', asins: ['B0B'], startDate: '2026-12-10', endDate: '2026-12-10', status: 'deleted' }
    ] };
  const g2 = cal.monthGrid(st2, 2026, 12);
  const d10 = g2.cells.find(function (c) { return c.day === 10; });
  assert.strictEqual(d10.items.length, 1, '只应保留未删除的计划');
  assert.strictEqual(d10.items[0].id, 'ok');
});

console.log('\n[4] 指定月份只返回该月事件');
test('forMonth 返回值全部落在该月', function () {
  H.forMonth(2026, 11).forEach(function (e) { assert.strictEqual(e.date.slice(0, 7), '2026-11'); });
  assert.ok(H.forMonth(2026, 11).length > 0, '11 月应有事件');
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
process.exit(fail ? 1 : 0);
