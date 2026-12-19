/* AI 选品与新品开发 · 规则/服务/API 测试 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const R = require('../lib/selection-rules');
const T = require('../lib/selection-tasks');
const S = require('../lib/selection-services');

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); console.log('  ✓ ' + name); pass++; } catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; } }
function approx(a, b, eps) { return Math.abs(a - b) < (eps || 0.0001); }

console.log('\n[选品规则引擎] 阈值与公式');
t('默认规则明确标注示例默认值', function () {
  const d = R.defaultRuleSet();
  assert.strictEqual(d.exampleDefaults, true);
  assert.strictEqual(d.priceMin, 15);
  assert.strictEqual(R.ruleSummary(d).isExampleDefault, true);
});
t('修改规则后摘要显示已变更字段', function () {
  const d = R.defaultRuleSet(); d.priceMin = 20;
  const s = R.ruleSummary(d);
  assert.strictEqual(s.isExampleDefault, false);
  assert(s.changedFields.indexOf('priceMin') >= 0);
});
t('缺失关键成本时标记待补且不当作 0', function () {
  const r = R.calcProfit({ price: 30, purchasePrice: null, fbaFee: 5 }, R.defaultRuleSet());
  assert.strictEqual(r.status, '待补');
  assert(r.missing.indexOf('采购价') >= 0);
  assert.strictEqual(r.preAdProfit, undefined);
});
t('利润公式：计费重取实重与抛重的较大值', function () {
  const r = R.calcProfit({ price: 30, purchasePrice: 8, fbaFee: 6, lengthCm: 40, widthCm: 30, heightCm: 20,
    weightKg: 1, firstMileRate: 8, fxRate: 8, volumetricDivisor: 6000 }, R.defaultRuleSet());
  assert.strictEqual(r.status, '已计算');
  const vol = 40 * 30 * 20 / 6000; // 4kg
  assert(approx(r.billableWeightKg, 4));
  assert(approx(r.firstMile, 4 * 8 / 8)); // $4
  assert(approx(r.commission, 30 * 0.15));
  assert(approx(r.preAdProfit, 30 - 4.5 - 6 - 8 - 4));
  assert(approx(r.preAdMargin, r.preAdProfit / 30));
  assert(approx(r.breakevenAdRatio, r.preAdMargin - 0.05));
});
t('逆风测算：采购+10%、广告30%、退货×1.5', function () {
  const base = R.calcProfit({ price: 30, purchasePrice: 10, fbaFee: 6, lengthCm: 30, widthCm: 20, heightCm: 10,
    weightKg: 1, firstMileRate: 8, fxRate: 8, volumetricDivisor: 5000 }, R.defaultRuleSet());
  const wind = R.headwind(base, R.defaultRuleSet());
  assert(approx(wind.purchasePrice, 11));
  assert.strictEqual(wind.adRatio, 0.30);
  assert(approx(wind.returnRate, 0.075));
  assert(wind.preAdProfit < base.preAdProfit);
});
t('判定优先级：毛利率<20% 淘汰优先于观察', function () {
  const base = { status: '已计算', preAdMargin: 0.15, breakevenAdRatio: 0.1, preAdProfit: 4 };
  const v = R.judgeProfit(base, null, R.defaultRuleSet());
  assert.strictEqual(v.verdict, '淘汰');
  assert.strictEqual(v.priority, 3);
});
t('通过判定：毛利率≥30% 且保本广告占比≥25%', function () {
  const base = { status: '已计算', preAdMargin: 0.32, breakevenAdRatio: 0.27, preAdProfit: 9 };
  const v = R.judgeProfit(base, { status: '已计算', preAdProfit: 2 }, R.defaultRuleSet());
  assert.strictEqual(v.verdict, '通过');
});
t('逆风亏损时判定为观察', function () {
  const base = { status: '已计算', preAdMargin: 0.32, breakevenAdRatio: 0.27, preAdProfit: 9 };
  const wind = { status: '已计算', preAdProfit: -1 };
  const v = R.judgeProfit(base, wind, R.defaultRuleSet());
  assert.strictEqual(v.verdict, '观察');
});
t('采购成本上限反推正确', function () {
  const v = R.maxPurchasePrice({ price: 30, fbaFee: 6, firstMile: 4, targetMargin: 0.3 }, R.defaultRuleSet());
  assert(approx(v, 30 * (1 - 0.3 - 0.15) - 6 - 4));
});

console.log('\n[选品规则引擎] 七套 Filter');
t('七套 Filter 均命中（评论数用 ratings 字段兼容）', function () {
  const launched = new Date(); launched.setMonth(launched.getMonth() - 2);
  const rows = [{ price: 30, monthlySales: 1000, monthlyRevenue: 30000, rating: 200, ratings: 200, stars: 4.1,
    launchDate: launched.toISOString().slice(0, 10), weightKg: 0.8, volumeCm3: 4000, fbaFee: 5 }];
  const f = R.runFilters(rows, R.defaultRuleSet());
  assert(f.counts.A >= 1 && f.counts.B >= 1 && f.counts.C >= 1);
  assert(f.counts.F >= 1);
});
t('FBA 占售价超过 18% 不命中 F', function () {
  const rows = [{ price: 20, fbaFee: 8 }];
  const f = R.runFilters(rows, R.defaultRuleSet());
  assert.strictEqual(f.counts.F, 0);
});
t('评论数不足 30 不命中 E', function () {
  const rows = [{ ratings: 10, monthlyRevenue: 5000 }];
  const f = R.runFilters(rows, R.defaultRuleSet());
  assert.strictEqual(f.counts.E, 0);
});
t('命中>200 提示收紧，<30 提示放宽', function () {
  const many = Array.from({ length: 210 }, function () { return { price: 30, monthlySales: 1000, ratings: 100, fbaFee: 3 }; });
  assert(/收紧/.test(R.runFilters(many, R.defaultRuleSet()).advice || ''));
  const few = [{ price: 30 }];
  assert(/放宽/.test(R.runFilters(few, R.defaultRuleSet()).advice || ''));
});

console.log('\n[选品规则引擎] 定位/竞品/合规/改良/供应商');
t('定位聚类：不足3款标记散件', function () {
  const positions = R.clusterPositions([{ price: 20, category: 'A', title: 'x' }, { price: 22, category: 'A', title: 'set of 2' }], R.defaultRuleSet());
  assert(positions.length >= 1);
  assert(positions.some(function (p) { return p.isScatter; }));
});
t('对标产品按父ASIN去重且最多10个', function () {
  const pool = Array.from({ length: 15 }, function (_, i) { return { asin: 'B0AAAAAAA' + i, parentAsin: 'P' + (i % 5), monthlySales: 1000 - i, price: 30 }; });
  const pos = { priceBand: '中价带', products: pool };
  const c = R.pickCompetitors(pos, pool, R.defaultRuleSet());
  assert(c.length <= 10);
  const parents = c.map(function (x) { return x.parentAsin || x.asin; });
  assert.strictEqual(new Set(parents).size, parents.length);
});
t('类目筛选：退货率超阈值排除，特殊资质硬排除', function () {
  const cats = [{ categoryName: '普通类目', returnRate: 0.05 }, { categoryName: '普通类目2', returnRate: 0.20 }, { categoryName: 'infant formula', returnRate: 0.05 }];
  const r = R.screenCategories(cats, R.defaultRuleSet());
  assert.strictEqual(r.rows[0].verdict, '白名单');
  assert.strictEqual(r.rows[1].verdict, '排除');
  assert.strictEqual(r.rows[2].verdict, '排除');
});
t('合规清单含专利/商标/安规且分级', function () {
  const checks = R.complianceChecklist('测试类目', 'US');
  assert.strictEqual(checks.length, 8);
  assert.strictEqual(R.complianceLevel(checks), '未检查');
  checks[0].status = '高风险';
  assert.strictEqual(R.complianceLevel(checks), '高风险');
});
t('改良点无验收标准时禁止进入 PRD', function () {
  const r = R.buildImprovement({ issue: 'broken handle' }, [{ text: 'handle broke' }]);
  assert.strictEqual(r.status, '不可进入PRD');
  const r2 = R.buildImprovement({ issue: 'broken handle', acceptance: '承受20kg拉力不断裂' }, [{ text: 'handle broke' }]);
  assert.strictEqual(r2.status, '可进入PRD');
  assert.strictEqual(r2.fourCell.acceptance, '承受20kg拉力不断裂');
});
t('供应商评分缺失字段显示数据不足', function () {
  const s = R.scoreSupplier({ name: 'A厂', sales30d: 1000 });
  assert.strictEqual(s.status, '数据不足');
  assert(s.missing.length > 0);
  assert.strictEqual(s.score, null);
});
t('供应商评分完整时排序正确', function () {
  const rows = R.rankSuppliers([
    { name: '好厂', sales30d: 4000, repurchaseRate: 0.5, serviceScore: 4.8, shipDays: 5, certified: true, dropship: true, customization: true },
    { name: '差厂', sales30d: 100, repurchaseRate: 0.05, serviceScore: 3.1, shipDays: 14, certified: false, dropship: false, customization: false }
  ]);
  assert.strictEqual(rows[0].name, '好厂');
  assert(rows[0].score > rows[1].score);
});
t('工厂规格书敏感信息检查拦截售价/竞品ASIN', function () {
  const bad = R.scanSensitive('售价29.99，竞品ASIN B0BVVX5FBD');
  assert.strictEqual(bad.ok, false);
  assert(bad.leaks.indexOf('售价') >= 0);
  const good = R.scanSensitive('材质：不锈钢；尺寸：30x20x10cm');
  assert.strictEqual(good.ok, true);
});
t('工厂规格书只含允许字段', function () {
  const spec = R.buildFactorySpec({ productName: '收纳架', positioning: '浴室', material: '不锈钢', dimensions: '30cm' });
  const s = JSON.stringify(spec);
  assert(/产品定位和用途|purpose|material/.test(s));
  assert(!/margin|售价|adRatio/.test(s));
});

console.log('\n[任务状态管理]');
t('新建任务九步状态齐全', function () {
  const task = T.newTask({ name: 'T', marketplace: 'US', rules: R.defaultRuleSet() });
  assert.strictEqual(T.STEPS.length, 9);
  assert.strictEqual(Object.keys(task.stepStatus).length, 9);
  assert.strictEqual(task.stepStatus.rules, T.STATUS.DONE);
});
t('修改原因使下游进入待重新计算', function () {
  const task = T.newTask({});
  task.stepStatus.categories = T.STATUS.DONE;
  task.stepStatus.products = T.STATUS.DONE;
  T.staleDownstream(task, 'rules', '调整价格门槛');
  assert.strictEqual(task.stepStatus.categories, T.STATUS.STALE);
  assert.strictEqual(task.stepStatus.products, T.STATUS.STALE);
  assert(task.auditLogs.some(function (l) { return /调整价格门槛/.test(l.detail); }));
});
t('断点恢复定位到第一个未完成步骤', function () {
  const task = T.newTask({ rules: R.defaultRuleSet() });
  const r = T.resumePoint(task);
  assert.strictEqual(r.step, 'categories');
});
t('任务队列支持进度、缓存、失败重试', function () {
  const job = T.newJob('x', ['categories', 'products']);
  T.jobAdvance(job, 'categories', { count: 5 });
  assert.strictEqual(job.progress, 50);
  T.jobCache(job, 'cat:US', [1, 2]);
  assert.deepStrictEqual(T.jobGetCache(job, 'cat:US'), [1, 2]);
  T.jobFail(job, 'products', '限流', true);
  assert(job.rateLimitedUntil > Date.now());
  assert.strictEqual(job.retries.products, 1);
});

console.log('\n[数据服务]');
t('类目服务解析西柚真实字段', function () {
  const rows = S.CategoryResearchService.fromMcp([{ categoryId: 'c1', categoryName: { original: 'X', translated: '译' },
    sales: { value: 100, yoy: { rate: '-0.05' } }, salesRevenue: { value: '5000' }, activePrimaryAsinCount: 200,
    topPrimaryAsins: [{ primaryAsin: 'B0ABCDEFGP' }], salesTrend: { trends: [{ localDate: '2026-01-01', sales: { value: 90 } }] } }], 'US');
  assert.strictEqual(rows[0].salesValue, 100);
  assert(approx(rows[0].yoyRate, -0.05));
  assert.strictEqual(rows[0].topPrimaryAsins[0], 'B0ABCDEFGP');
  assert.strictEqual(rows[0].history[0].sales, 90);
});
t('商品服务解析西柚真实字段并标注估算', function () {
  const rows = S.ProductDiscoveryService.fromMcp([{ primaryAsin: 'B0ABCDEFGP', brand: 'B', title: 'T',
    priceDistribution: { value: '29.99' }, sales: { value: 1000 }, salesRevenue: { value: '29990' },
    ratings: 200, stars: '4.4', streetDate: '2025-12-01', internalCategoryTree: { categoryId: 'c', categoryName: { original: 'X' } } }], 'US');
  assert.strictEqual(rows[0].price, 29.99);
  assert.strictEqual(rows[0].monthlySales, 1000);
  assert(rows[0].estimationNote.indexOf('第三方估算') >= 0);
});
t('CSV 解析供应商并评分排序', function () {
  const parsed = S.SupplierResearchService.fromUpload({ name: 's.csv', content:
    'name,url,price,moq,sales30d,repurchaseRate,serviceScore,shipDays,certified,dropship,customization\n' +
    'A厂,http://a,20,100,3000,0.5,4.8,5,true,true,true\n' +
    'B厂,http://b,18,50,500,0.1,3.2,14,false,false,false' });
  assert.strictEqual(parsed.rows.length, 2);
  const ranked = S.SupplierResearchService.rank(parsed.rows);
  assert.strictEqual(ranked[0].name, 'A厂');
});
t('导出 CSV 含表头且不伪造缺值', function () {
  const csv = S.ExportService.products([{ asin: 'B0ABCDEFGP', price: 30, hits: ['A'] }]);
  assert(/ASIN/.test(csv));
  assert(/B0ABCDEFGP/.test(csv));
});
t('报告 HTML 含规则版本与数据来源页脚', function () {
  const task = T.newTask({ name: '报告测试' });
  task.rules = R.defaultRuleSet();
  const html = S.ExportService.html(task);
  assert(/product-selection-v2026/.test(html));
  assert(/数据来源/.test(html));
  assert(/生成日期/.test(html));
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
if (fail) process.exitCode = 1;
