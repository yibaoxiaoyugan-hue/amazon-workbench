/* 逻辑测试：到手价 / 计划校验 / 异常检测不误判 / KPI */
'use strict';
const assert = require('assert');
const U = require('../lib/util');
const core = require('../lib/core');
const mcp = require('../lib/mcp');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.error('  ✗ ' + name + ' :: ' + e.message); fail++; }
}

console.log('\n[1] 字段状态与展示');
test('unverified 字段显示为待核实', () => assert.strictEqual(U.displayField(U.field(null, 'unverified')), '待核实'));
test('unavailable 字段显示为暂不可获取', () => assert.strictEqual(U.displayField(U.field(null, 'unavailable')), '暂不可获取'));
test('empty 字段显示为无（不是失效）', () => assert.strictEqual(U.displayField(U.field(null, 'empty')), '无'));
test('isVerified 只接受已验证状态', () => {
  assert.strictEqual(U.isVerified(U.field(1, 'verified')), true);
  assert.strictEqual(U.isVerified(U.field(null, 'unverified')), false);
});

console.log('\n[2] 到手价计算（不估算）');
const rule = { verified: false, memberCouponStackable: false };
test('只有当前价时到手价=当前价', () => {
  const f = { price: U.field(17990, 'verified'), memberPrice: U.field(null, 'empty'), coupon: U.field(null, 'empty') };
  assert.strictEqual(core.calcToHand(f, rule).value, 17990);
});
test('会员价已验证则采用会员价', () => {
  const f = { price: U.field(17990, 'verified'), memberPrice: U.field(16990, 'verified'), coupon: U.field(null, 'empty') };
  assert.strictEqual(core.calcToHand(f, rule).value, 16990);
});
test('会员价与Coupon共存且叠加未验证 → 待核实', () => {
  const f = { price: U.field(17990, 'verified'), memberPrice: U.field(16990, 'verified'), coupon: U.field(['10% OFF'], 'verified') };
  assert.strictEqual(core.calcToHand(f, rule).value, null);
  assert.strictEqual(core.calcToHand(f, rule).status, '待核实');
});
test('当前价未验证 → 待核实，不输出数字', () => {
  const f = { price: U.field(null, 'unverified') };
  assert.strictEqual(core.calcToHand(f, rule).value, null);
});
test('Coupon为比例描述时不自动扣减', () => {
  const f = { price: U.field(17990, 'verified'), memberPrice: U.field(null, 'empty'), coupon: U.field(['10% OFF'], 'verified') };
  assert.strictEqual(core.calcToHand(f, rule).value, null);
});

console.log('\n[3] 计划校验');
const baseState = { plans: [] };
test('缺少ASIN时校验失败', () => {
  const r = core.validatePlan({ site: 'JP', type: 'member', startDate: '2026-11-15', endDate: '2026-11-24', originalPrice: 17990, asins: [] }, baseState);
  assert.strictEqual(r.ok, false);
});
test('结束早于开始时校验失败', () => {
  const r = core.validatePlan({ site: 'JP', type: 'member', startDate: '2026-11-25', endDate: '2026-11-20', originalPrice: 17990, asins: ['B0TEST'] }, baseState);
  assert.strictEqual(r.ok, false);
});
test('同ASIN同类型时间重叠被拒绝', () => {
  const s = { plans: [{ id: 'p1', site: 'JP', type: 'member', startDate: '2026-11-15', endDate: '2026-11-24', status: 'active', asins: ['B0TEST'] }] };
  const r = core.validatePlan({ id: 'p2', site: 'JP', type: 'member', startDate: '2026-11-20', endDate: '2026-11-30', originalPrice: 17990, asins: ['B0TEST'] }, s);
  assert.strictEqual(r.ok, false);
});
test('不同促销类型可共存', () => {
  const s = { plans: [{ id: 'p1', site: 'JP', type: 'member', startDate: '2026-11-15', endDate: '2026-11-24', status: 'active', asins: ['B0TEST'] }] };
  const r = core.validatePlan({ id: 'p2', site: 'JP', type: 'coupon', startDate: '2026-11-20', endDate: '2026-11-30', originalPrice: 17990, asins: ['B0TEST'] }, s);
  assert.strictEqual(r.ok, true);
});

console.log('\n[4] 异常检测（核心：不误报）');
function mkState(snapFields, success) {
  return {
    products: [{ asin: 'B0TEST', sku: 'SKU1', site: 'JP' }],
    plans: [{ id: 'pl1', site: 'JP', asins: ['B0TEST'], type: 'member', startDate: '2026-11-15',
      endDate: '2026-11-24', status: 'active', plannedMemberPrice: 16990, originalPrice: 17990 }],
    snapshots: [{ id: 's1', asin: 'B0TEST', site: 'JP', date: '2026-11-19', collectedAt: '2026-11-19T10:00:00Z',
      success: success !== false, source: 'xydc-mcp', fields: snapFields }],
    mismatches: [], settings: { toHandRule: rule, site: 'JP' }
  };
}
test('接口失败 → 数据待核实，不判促销失效', () => {
  const s = mkState({}, false);
  const mm = core.detectMismatches(s, '2026-11-19');
  assert.strictEqual(mm.length, 1);
  assert.strictEqual(mm[0].status, '数据待核实');
  assert.ok(mm[0].description.indexOf('未据此判定') >= 0);
});
test('字段unverified → 数据待核实', () => {
  const s = mkState({ memberPrice: U.field(null, 'unverified') }, true);
  const mm = core.detectMismatches(s, '2026-11-19');
  assert.strictEqual(mm[0].status, '数据待核实');
});
test('字段empty（接口确认无优惠）→ 生成待核实记录，不直接判失效', () => {
  const s = mkState({ memberPrice: U.field(null, 'empty') }, true);
  const mm = core.detectMismatches(s, '2026-11-19');
  assert.strictEqual(mm.length, 1);
  assert.strictEqual(mm[0].status, '待核实');
  assert.ok(mm[0].description.indexOf('人工复核') >= 0);
});
test('已解决/已忽略不计入待处理异常', () => {
  const s = mkState({ memberPrice: U.field(null, 'empty') }, true);
  s.mismatches = [{ status: '已解决' }, { status: '已忽略' }, { status: '待处理' }];
  const k = core.computeKpis(s);
  assert.strictEqual(k.anomalies.value, 1);
});

console.log('\n[5] MCP 字段归一化');
test('display有值→price verified', () => {
  const f = mcp.normalizePriceDistribution({ display: '17990.00', coupon: [], prime: '', deal: '', promotion: [] }, 'test', 'now');
  assert.strictEqual(f.price.status, 'verified');
  assert.strictEqual(f.price.value, 17990);
});
test('coupon空数组→empty而非unverified', () => {
  const f = mcp.normalizePriceDistribution({ display: '17990', coupon: [], prime: '', deal: '' }, 'test', 'now');
  assert.strictEqual(f.coupon.status, 'empty');
});
test('coupon缺失字段→unverified', () => {
  const f = mcp.normalizePriceDistribution({ display: '17990' }, 'test', 'now');
  assert.strictEqual(f.coupon.status, 'unverified');
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
process.exit(fail ? 1 : 0);
