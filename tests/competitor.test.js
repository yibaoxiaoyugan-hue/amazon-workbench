/* 竞品对标逻辑测试：KPI 计算、AI 分析口径、字段真伪、历史不覆盖 */
'use strict';
const assert = require('assert');
const comp = require('../lib/competitor');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.error('  ✗ ' + name + ' :: ' + e.message); fail++; }
}

console.log('\n[竞品逻辑]');

const base = {
  competitorGroups: [{ id: 'g1', ownedAsin: 'B0DT4RGDSJ', site: 'JP' }],
  competitorRelations: [
    { id: 'r1', groupId: 'g1', asin: 'B0COMP1', site: 'JP', enabled: true, highlight: true },
    { id: 'r2', groupId: 'g1', asin: 'B0COMP2', site: 'JP', enabled: true, highlight: false }
  ],
  competitorProducts: [
    { asin: 'B0DT4RGDSJ', site: 'JP', price: 17990, stars: 4.4, ratings: 1765, currency: 'JPY',
      bsr: { rank: 28, category: '移动电源' }, traffic: { total: 337934, organicRatio: 0.708, advertisingRatio: 0.292, totalGrowth: -0.145 },
      orders30d: 4000, coupon: [], memberPrice: null, deal: null, source: 'xydc-mcp', collectedAt: '2026-11-20T10:00:00Z' },
    { asin: 'B0COMP1', site: 'JP', price: 16990, stars: 4.5, ratings: 2304, currency: 'JPY',
      bsr: { rank: 15, category: '移动电源' }, traffic: { total: 300000, organicRatio: 0.6, advertisingRatio: 0.4, totalGrowth: -0.05 },
      orders30d: 5000, coupon: [], memberPrice: null, deal: null, source: 'xydc-mcp', collectedAt: '2026-11-20T10:01:00Z' }
  ],
  competitorHistory: [
    { asin: 'B0COMP1', site: 'JP', type: 'price', date: '2026-11-18', data: { price: 17990 } },
    { asin: 'B0COMP1', site: 'JP', type: 'price', date: '2026-11-19', data: { price: 16990 } },
    { asin: 'B0COMP1', site: 'JP', type: 'ratings', date: '2026-11-18', data: { ratings: 2280 } },
    { asin: 'B0COMP1', site: 'JP', type: 'ratings', date: '2026-11-19', data: { ratings: 2304 } }
  ]
};

test('KPI 由真实关联数据计算', () => {
  const k = comp.computeKpis(base);
  assert.strictEqual(k.ownedAsins.value, 1);
  assert.strictEqual(k.competitors.value, 2);
  assert.strictEqual(k.highlights.value, 1);
  assert.strictEqual(k.priceDown.value, 1, '竞品降价应为1');
  assert.strictEqual(k.ratingChange.value, 1, '评价变化应为1');
});
test('KPI 空数据时全部为 0，不伪造', () => {
  const k = comp.computeKpis({ competitorGroups: [], competitorRelations: [], competitorProducts: [], competitorHistory: [] });
  assert.strictEqual(k.ownedAsins.value, 0);
  assert.strictEqual(k.competitors.value, 0);
});
test('AI 事实引用真实数据与采集时间来源', () => {
  const ai = comp.buildAiAnalysis(base, 'g1');
  assert.ok(ai.facts.length >= 2);
  assert.ok(ai.facts.some(f => f.indexOf('xydc-mcp') >= 0), '事实需含来源');
  assert.ok(ai.facts.some(f => f.indexOf('2026-11-20') >= 0 || f.indexOf('采集于') >= 0), '事实需含采集时间');
});
test('AI 推测使用谨慎措辞，不把相关当因果', () => {
  const ai = comp.buildAiAnalysis(base, 'g1');
  assert.ok(ai.guesses.length >= 1);
  assert.ok(ai.guesses.some(g => g.indexOf('可能') >= 0 || g.indexOf('未验证') >= 0), '推测需谨慎措辞');
  assert.ok(ai.disclaimer.indexOf('相关性不等于因果') >= 0);
});
test('AI 建议指向人工决策', () => {
  const ai = comp.buildAiAnalysis(base, 'g1');
  assert.ok(ai.suggestions.length >= 1);
  assert.ok(ai.suggestions.some(s => s.indexOf('判断') >= 0 || s.indexOf('人工') >= 0));
});
test('Coupon 空数组不得被 AI 说成有优惠券', () => {
  const ai = comp.buildAiAnalysis(base, 'g1');
  assert.ok(!ai.facts.some(f => f.indexOf('检测到优惠券') >= 0), '空数组不应报优惠券');
});
test('7天变化只用真实历史两点计算', () => {
  const ch = comp.calcChanges(base.competitorHistory, 'B0COMP1');
  assert.strictEqual(ch.price.delta, -1000);
  assert.strictEqual(ch.ratings.delta, 24);
});
test('无历史时不编造变化', () => {
  const ch = comp.calcChanges(base.competitorHistory, 'B0NOHIST');
  assert.strictEqual(ch.price, null);
});
test('normalizeProduct 正确区分空优惠与缺失字段', () => {
  const norm = comp.normalizeProduct({
    info: { entities: [{ asin: 'B0X', title: 'T', price: '1000', stars: '4.5', ratings: 10, currency: 'JPY' }] },
    bsr: { classificationRanks: [{ rank: 5 }], amzCategoryTree: { browseName: { translated: '类目' } } },
    infoTrends: { trends: [{ date: '2026-11-19', priceDistribution: { display: '1000', coupon: [], prime: '', deal: '', promotion: [], strikethrough: '' } }] }
  });
  assert.strictEqual(norm.price, 1000);
  assert.deepStrictEqual(norm.coupon, [], '空数组保留为空');
  assert.strictEqual(norm.memberPrice, null, 'prime 空字符串→null');
  assert.strictEqual(norm.deal, null);
  assert.strictEqual(norm.bsr.rank, 5);
});
test('报告包含事实/推测/建议三段与来源', () => {
  const r = comp.buildReport(base, 'g1');
  assert.ok(r.content.indexOf('事实') >= 0);
  assert.ok(r.content.indexOf('推测') >= 0);
  assert.ok(r.content.indexOf('建议') >= 0);
  assert.ok(r.content.indexOf('xydc-mcp') >= 0 || r.content.indexOf('来源') >= 0);
});
test('我的判断再分析引用真实数据与判断内容', () => {
  const d = { id: 'cd1', content: '若竞品继续低价则跟进调价', tags: ['调整价格'], asins: ['B0DT4RGDSJ'], executeDate: '2026-11-25' };
  const text = comp.buildDecisionAnalysis(base, d);
  assert.ok(text.indexOf('再分析') >= 0);
  assert.ok(text.indexOf(d.content) >= 0, '包含判断内容');
  assert.ok(text.indexOf('B0DT4RGDSJ') >= 0, '包含关联 ASIN 事实');
  assert.ok(text.indexOf('真实数据事实') >= 0);
  assert.ok(text.indexOf('人工') >= 0 || text.indexOf('需人工决策') >= 0);
});
test('我的判断再分析在无数据时明确说明，不估算', () => {
  const text = comp.buildDecisionAnalysis({ competitorGroups: [], competitorRelations: [], competitorProducts: [] },
    { content: '测试', asins: ['B0NOPE'] });
  assert.ok(text.indexOf('暂无') >= 0 || text.indexOf('请先执行采集') >= 0);
});
test('AI 对话系统提示词注入真实事实与免责声明', () => {
  const sys = comp.buildChatSystem(base, { content: '我的判断', tags: ['继续观察'] });
  assert.ok(sys.indexOf('真实采集事实') >= 0);
  assert.ok(sys.indexOf('B0DT4RGDSJ') >= 0, '注入真实 ASIN 数据');
  assert.ok(sys.indexOf('不得编造') >= 0);
  assert.ok(sys.indexOf('我的判断') >= 0);
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
process.exit(fail ? 1 : 0);
