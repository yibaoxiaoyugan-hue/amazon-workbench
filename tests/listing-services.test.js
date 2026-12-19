/* 自建数据服务与九章规则引擎测试 */
'use strict';
const assert = require('assert');
const svc = require('../lib/listing-services');
const diag = require('../lib/listing-diagnosis');
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); console.log('  ✓ ' + name); pass++; } catch (e) { console.error('  ✗ ' + name + ' — ' + e.message); fail++; } }

console.log('\n[SERVICES] 自建数据工具');
test('十项服务全部具名且可调用', () => {
  const names = ['ListingDataService', 'SalesTrafficService', 'AdsSearchTermService', 'KeywordCoverageService',
    'IndexVerificationService', 'CompetitorResearchService', 'ReviewInsightService',
    'CatalogHealthService', 'ListingOptimizationService', 'ReportExportService'];
  names.forEach(n => { assert.ok(svc[n], n + ' 不存在'); assert.strictEqual(typeof svc[n].name, 'string'); });
});
test('Business Reports CSV 解析区分 Unit Session Percentage 与计算 CVR', () => {
  const r = svc.SalesTrafficService.parse({ name: 'br.csv', content: 'Date,Sessions,Page Views,Units Ordered,Unit Session Percentage,Buy Box Percentage\n2026-11-01,1000,2500,120,12%,99%' });
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.current.sessions, 1000);
  assert.strictEqual(r.current.cvr, 0.12);
  assert.strictEqual(r.current.cvrEstimated, false);
  assert.strictEqual(r.current.buyBox, 0.99);
  const r2 = svc.SalesTrafficService.parse({ name: 'br2.csv', content: 'Sessions,Units Ordered\n1000,120' });
  assert.ok(r2.ok); assert.strictEqual(r2.current.cvrEstimated, true);
  assert.ok(r2.current.cvrSource.indexOf('估算') >= 0);
  assert.ok(r2.current.cvrSource.indexOf('Units Ordered') >= 0);
});
test('SP 搜索词报告计算 CTR/CPC/CVR/ACoS 并校验 ASIN 归属', () => {
  const csv = 'Search Term,Impressions,Clicks,Spend,Orders,Sales,Advertised ASIN\nrustproof caddy,1000,100,50,10,200,B0D1NFH001\nunattributed,500,50,25,5,100,\n';
  const r = svc.AdsSearchTermService.parse({ name: 'sp.csv', content: csv });
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.list.length, 1);
  assert.strictEqual(r.unattributed.length, 1);
  assert.strictEqual(r.list[0].ctr, 0.1);
  assert.strictEqual(r.list[0].cpc, 0.5);
  assert.strictEqual(r.list[0].cvr, 0.1);
  assert.strictEqual(r.list[0].acos, 0.25);
  const r2 = svc.AdsSearchTermService.parse({ name: 'sp.csv', content: csv, asinMap: { unattributed: 'B0D1NFH001' } });
  assert.strictEqual(r2.list.length, 2);
});
test('关键词覆盖矩阵含意图集群与索引状态', () => {
  const cov = svc.KeywordCoverageService.matrix([
    { keyword: 'shower caddy', adOrders: 20 }, { keyword: 'rustproof caddy', adOrders: 10 }
  ], { title: 'Shower Caddy', bullets: [], searchTerms: '' }, []);
  assert.strictEqual(cov[0].intent, '核心品类词');
  assert.strictEqual(cov[0].coverage, '部分');
  assert.strictEqual(cov[1].indexed, '未验证');
  assert.strictEqual(svc.KeywordCoverageService.cluster('no drilling shelf'), '功能词');
});
test('索引验证记录方式与结果且拒绝非法枚举', () => {
  const r = svc.IndexVerificationService.add([], { keyword: 'caddy', method: '前台搜索', result: '已直接验证' });
  assert.ok(r.ok); assert.strictEqual(r.checks[0].result, '已直接验证');
  const bad = svc.IndexVerificationService.add([], { keyword: 'x', method: 'm', result: '随便' });
  assert.strictEqual(bad.ok, false);
});
test('评论分析保留原文证据与样本分母', () => {
  const r = svc.ReviewInsightService.parse({ name: 'reviews.csv', content: 'Review Text,Rating,Date\nRust after two weeks,2,2026-11-01\nNo drilling needed,5,2026-11-02\nRusty again,1,2026-11-03' });
  assert.ok(r.ok); assert.strictEqual(r.sampleSize, 3);
  const rust = r.objections.find(o => o.theme === '生锈/材质');
  assert.ok(rust); assert.strictEqual(rust.mentions, 2); assert.ok(rust.evidence[0].text.indexOf('Rust') >= 0);
});
test('目录健康对公开不可得字段显示未检查', () => {
  const rows = svc.CatalogHealthService.check({ snapshot: {}, content: { missing: [] }, funnel: { rows: [] } });
  assert.strictEqual(rows.length, 12);
  assert.ok(rows.every(r => ['正常', '异常', '未检查', '需要人工确认'].indexOf(r.status) >= 0));
  assert.ok(rows.find(r => r.item === 'Suppressed Status').status === '未检查');
});
test('改写引擎保留原当无证据且按 UTF-8 字节校验 Search Terms', () => {
  const r = svc.ListingOptimizationService.rewrite({ snapshot: { title: 'Brand Caddy Black', bullets: ['A'] }, keywordCoverage: [], keywords: [] });
  assert.strictEqual(r.title.proposed, 'Brand Caddy Black');
  assert.strictEqual(r.searchTerms.originalBytes, 0);
  assert.ok(r.searchTerms.note.indexOf('UTF-8') >= 0);
});

console.log('\n[ENGINE] 九章规则');
test('3b 阈值表四指标齐备且标注经验值', () => {
  const f = diag.analyzeFunnel({ current: { sessions: 1000, cvr: 0.08 }, previous: { sessions: 1100, cvr: 0.1 } });
  const t = diag.buildThresholdTable(f);
  assert.deepStrictEqual(t.map(x => x.metric), ['CTR', 'Unit Session Percentage', 'Sessions', 'Buy Box Percentage']);
  assert.ok(t.every(x => x.basis.indexOf('经验值') >= 0));
  // Sessions 1000→1100 为 +10%（上升），未触发下降 Watch Band，结论应为未触发
  assert.ok(t.find(x => x.metric === 'Sessions').verdict.indexOf('未触发') >= 0);
  const down = diag.buildThresholdTable(diag.analyzeFunnel({ current: { sessions: 750, cvr: 0.08 }, previous: { sessions: 1000, cvr: 0.1 } }));
  assert.ok(down.find(x => x.metric === 'Sessions').verdict.indexOf('超过 Problem Band') >= 0);
});
test('意图聚类选出主要集群', () => {
  const r = diag.pickPrimaryIntent([{ keyword: 'a', intent: '功能词', adOrders: 50 }, { keyword: 'b', intent: '属性词', adOrders: 10 }]);
  assert.strictEqual(r.primary, '功能词');
});
test('数字化回滚包含指标阈值窗口样本量与动作', () => {
  const e = diag.buildExperimentsV2({ findings: [], experiments: [{ week: '第1周', items: ['标题'] }] });
  assert.strictEqual(e.length, 1);
  ['rollback', 'minSample', 'window', 'readoutDate', 'check2472'].forEach(k => assert.ok(e[0][k], k));
  assert.ok(e[0].rollback.indexOf('Unit Session Percentage') >= 0);
});
test('九章结构完整且导出 HTML 含九章正文', () => {
  const t = { asin: 'B0X', site: 'US', mode: 'demo', updatedAt: new Date().toISOString(), dateRange: {},
    snapshot: {}, funnel: { rows: [], thresholdTable: [] }, keywordCoverage: [], suggestions: {}, images: [], catalog: [], experiments: [], risks: [] };
  const chapters = diag.buildNineChapters(t);
  assert.strictEqual(Object.keys(chapters).length, 9);
  const html = svc.ReportExportService.html(chapters && t);
  assert.strictEqual((html.match(/第[一二三四五六七八九]章/g) || []).length, 9);
  assert.ok(html.indexOf('<!DOCTYPE html>') === 0);
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
process.exit(fail ? 1 : 0);
