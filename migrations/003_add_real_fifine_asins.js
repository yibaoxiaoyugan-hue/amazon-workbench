/* 迁移 003：补充两个真实 ASIN（B0BVVX5FBD / B09TN7QJ7Y）及其真实采集快照
 * 数据来源：2026-11-19 21:18 对 xydc-mcp 的 get_asin_info / get_asin_bsr /
 *           get_asin_variations / get_asin_info_trends 真实调用，逐字保留。
 * 不写入任何会员价 / Coupon / deal 的推测值 —— 接口这些字段为空数组。
 */
'use strict';
const store = require('../lib/store');
const seed = require('../lib/seed');
const core = require('../lib/core');

function run() {
  const s = store.load();
  const before = { products: s.products.length, snapshots: s.snapshots.length, plans: s.plans.length };
  const r = seed.seed(s);
  s.mismatches = core.detectMismatches(s);
  store.save(s);
  return { ok: true, added: r.added, before, products: s.products.length,
    snapshots: s.snapshots.length, plans: s.plans.length, mismatches: s.mismatches.length };
}
if (require.main === module) {
  console.log('迁移 003 完成：', JSON.stringify(run()));
}
module.exports = { run };
