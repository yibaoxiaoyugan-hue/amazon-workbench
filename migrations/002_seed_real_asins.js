/* 迁移 002：写入初始化数据 */
'use strict';
const store = require('../lib/store');
const seed = require('../lib/seed');
const U = require('../lib/util');
const core = require('../lib/core');

function run() {
  const s = store.load();
  const r = seed.seed(s);
  s.mismatches = core.detectMismatches(s);
  store.save(s);
  return { ok: true, added: r.added, products: s.products.length, plans: s.plans.length, mismatches: s.mismatches.length };
}
if (require.main === module) {
  console.log('初始化完成：', JSON.stringify(run()));
}
module.exports = { run };
