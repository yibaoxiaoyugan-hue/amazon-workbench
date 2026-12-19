/* asin竞品监控助手 · 后端逻辑测试
   原则：不伪造 MCP 返回；测试里的采集通过打桩 collector 验证「检测 → 分析 → 审核 → 推送」链路本身 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'monitor-'));
process.env.LI_DATA_DIR = TMP;

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; }
}

const store = require('../lib/store');
const collector = require('../lib/competitor-collector');

/* 打桩：不发起网络请求，直接写入真实结构的产品档案（仅用于测试链路） */
let prices = {};
let callCount = 0;
collector.collectAsin = async function (state, asin, site) {
  callCount++;
  const price = prices[asin] === undefined ? 5000 : prices[asin];
  const profile = {
    asin: asin, site: site, title: asin + ' 测试商品标题', image: 'https://example.com/' + asin + '.jpg',
    url: 'https://www.amazon.co.jp/dp/' + asin, brand: 'TEST', price: price, currency: 'JPY',
    stars: 4.3, ratings: 100, bulletPoints: ['卖点一', '卖点二'], streetDate: '',
    bsr: { rank: asin === 'B0COMP0001' ? 30 : 60, category: '测试类目' },
    coupon: [], memberPrice: null, deal: null, strikethrough: null,
    source: 'test-stub', collectedAt: new Date().toISOString(), keywords: null
  };
  state.competitorProducts = state.competitorProducts || [];
  const i = state.competitorProducts.findIndex(function (p) { return p.asin === asin && p.site === site; });
  if (i >= 0) state.competitorProducts[i] = profile; else state.competitorProducts.push(profile);
  return { ok: true, credits: 1, reused: false, product: profile };
};
collector.safeCall = async function () {
  return { ok: true, credits: 1, data: { list: [
    // 与西柚真实返回保持一致：position 是展示位枚举（or/sor/sp/sb/sbv），totalRank 才是位次
    { searchTerm: 'usb microphone', ranks: [
      { page: 1, pageRank: 8, position: 'or', totalRank: 8 },
      { page: 1, pageRank: 3, position: 'sp', totalRank: 3 }
    ], trafficSummary: { traffic: { total: 120 } } }
  ] } };
};

const mc = require('../lib/monitor-center');
const sk = require('../lib/monitor-skills');

const OWN = 'B0TEST0001', C1 = 'B0COMP0001', C2 = 'B0COMP0002';

async function backend() {
  console.log('\n[监控组与规则]');
  await test('默认模板 13 条，覆盖价格/会员价/Coupon/Deal/Listing/关键词/BSR/评分/状态/新品', function () {
    assert.strictEqual(mc.RULE_TEMPLATES.length, 13);
    const keys = mc.RULE_TEMPLATES.map(function (r) { return r.key; });
    ['price', 'member', 'coupon', 'deal', 'title', 'bullets', 'mainImage', 'imagesAplus', 'keyword', 'bsr', 'rating', 'availability', 'newProduct'].forEach(function (k) {
      assert(keys.indexOf(k) >= 0, '缺少规则：' + k);
    });
  });

  await test('ASIN 校验与监控组创建：自动带入 13 条规则、竞品与关键词', function () {
    const bad = mc.saveGroup({ name: 'x', ownAsin: 'abc' });
    assert.strictEqual(bad.ok, false);
    const r = mc.saveGroup({ name: '移动电源核心竞品组', site: 'JP', ownAsin: OWN,
      competitors: [{ asin: C1 }, { asin: C2 }], keywords: ['モバイルバッテリー', 'usb microphone'],
      purpose: '核心竞品组', channel: 'feishu', target: '竞品群' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.group.competitorCount, 2);
    assert.strictEqual(r.group.keywordCount, 2);
    const d = mc.groupDetail({ id: r.group.id });
    assert.strictEqual(d.rules.length, 13);
    assert.strictEqual(d.matrix.length, 5);
  });

  await test('同一竞品可属于多个监控组，且各自独立分析', function () {
    const g1 = mc.overview().groups[0];
    const r = mc.saveGroup({ name: '低价竞争组', site: 'JP', ownAsin: 'B0TEST0002',
      competitors: [{ asin: C1 }], keywords: ['モバイルバッテリー'] });
    assert.strictEqual(r.ok, true);
    const s = store.load();
    const rels = (s.monitorGroupCompetitors || []).filter(function (x) { return x.asin === C1; });
    assert.strictEqual(rels.length, 2);
    const d1 = mc.groupDetail({ id: g1.id });
    const d2 = mc.groupDetail({ id: r.group.id });
    assert.notStrictEqual(d1.group.id, d2.group.id);
  });

  console.log('\n[快照比较与阈值]');
  await test('Coupon 解析：支持百分比与金额，解析不了返回 null，不猜', function () {
    assert.deepStrictEqual(mc.parseCoupon('10%'), { type: 'pct', value: 10 });
    assert.deepStrictEqual(mc.parseCoupon('500円'), { type: 'amount', value: 500 });
    assert.strictEqual(mc.parseCoupon('限时优惠'), null);
  });

  await test('到手价：会员价与券取较低值，不相加', function () {
    const r = mc.toHandPrice(5000, 4800, ['10%']);
    assert.strictEqual(r.value, 4500);
    const r2 = mc.toHandPrice(5000, 4200, ['10%']);
    assert.strictEqual(r2.value, 4200);
    assert(/未相加/.test(r2.note));
  });

  await test('变化检测：售价 5%、会员价、Coupon、标题、主图、BSR、评分', function () {
    const prev = { price: 5000, memberPrice: null, coupons: [], deal: null, title: 'A', bullets: ['x'], image: 'a.jpg', bsr: 30, stars: 4.4, ratings: 100 };
    const cur = { price: 4500, memberPrice: 4300, coupons: ['10%'], deal: '限时', title: 'B', bullets: ['y'], image: 'b.jpg', bsr: 45, stars: 4.1, ratings: 112 };
    const keys = mc.diffSnapshots(prev, cur).map(function (c) { return c.key; });
    ['price', 'member', 'coupon', 'deal', 'title', 'bullets', 'mainImage', 'bsr', 'rating', 'ratings'].forEach(function (k) {
      assert(keys.indexOf(k) >= 0, '未检出：' + k);
    });
  });

  await test('阈值：售价 5% 才触发、关键词 10 位、评分下降 0.2、BSR 30%', function () {
    const rule = { metric: 'price', kind: 'pct', threshold: 5, enabled: true };
    assert.strictEqual(mc.ruleMatches(rule, { key: 'price', pct: 4.9 }, 'competitor'), false);
    assert.strictEqual(mc.ruleMatches(rule, { key: 'price', pct: -5.1 }, 'competitor'), true);
    const kw = { metric: 'keyword', kind: 'rank', threshold: 10, enabled: true };
    assert.strictEqual(mc.ruleMatches(kw, { key: 'keyword', delta: 9 }, 'competitor'), false);
    assert.strictEqual(mc.ruleMatches(kw, { key: 'keyword', delta: -10 }, 'competitor'), true);
    const rating = { metric: 'rating', kind: 'drop', threshold: 0.2, enabled: true };
    assert.strictEqual(mc.ruleMatches(rating, { key: 'rating', delta: -0.1 }, 'competitor'), false);
    assert.strictEqual(mc.ruleMatches(rating, { key: 'rating', delta: -0.2 }, 'competitor'), true);
    const bsr = { metric: 'bsr', kind: 'pct', threshold: 30, enabled: true };
    assert.strictEqual(mc.ruleMatches(bsr, { key: 'bsr', pct: 31 }, 'competitor'), true);
  });

  console.log('\n[采集 → 事件 → 影响 → 通知]');
  await test('首次采集只建立基线，不生成变化事件', async function () {
    const g = mc.overview().groups[0];
    prices = { B0TEST0001: 4500, B0COMP0001: 5000, B0COMP0002: 5200 };
    const r = await mc.collect({ id: g.id, level: 'price' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.run.changes, 0, '首次采集不应有变化');
    assert.strictEqual(r.results.filter(function (x) { return x.ok; }).length, 3);
    const s = store.load();
    assert((s.monitorSnapshots || []).length >= 3);
    assert.strictEqual((s.monitorEvents || []).length, 0);
  });

  await test('竞品降价 16%：生成价格事件、风险分级、消息卡片与待推送记录', async function () {
    const g = mc.overview().groups[0];
    await new Promise(function (r) { setTimeout(r, 8); });
    prices.B0COMP0001 = 4200;
    const r = await mc.collect({ id: g.id, level: 'price' });
    assert.strictEqual(r.run.events, 1, '应触发 1 条提醒');
    const s = store.load();
    const ev = (s.monitorEvents || []).find(function (x) { return x.triggered; });
    assert(ev, '未生成事件');
    assert.strictEqual(ev.type, 'price');
    assert(ev.impact, '缺少影响分析');
    assert(['high', 'medium'].indexOf(ev.risk) >= 0, '风险等级异常：' + ev.risk);
    assert(ev.impact.observed.length > 0 && ev.impact.computed.length > 0);
    assert(ev.impact.missing.length > 0, '必须标注缺失的自家经营数据');
    assert(!/自家销量(已经|必然)?(下降|下滑)/.test(ev.impact.inferred.join('')));
    const note = (s.monitorNotifications || []).find(function (x) { return x.eventId === ev.id; });
    assert(note, '缺少消息记录');
    assert.strictEqual(note.status, '待推送');
    assert(note.card.sections.length >= 4);
    global.__eventId = ev.id;
    global.__noteId = note.id;
    global.__groupId = g.id;
  });

  await test('重复采集相同变化：事件去重，不重复推送', async function () {
    const before = (store.load().monitorEvents || []).length;
    await new Promise(function (r) { setTimeout(r, 8); });
    const r = await mc.collect({ id: global.__groupId, level: 'price' });
    assert.strictEqual(r.run.events, 0, '相同变化不应重复触发');
    assert.strictEqual((store.load().monitorEvents || []).length, before);
  });

  await test('审核机制：真实事件通过；把推测改成「自家销量已下降」会被阻断', function () {
    const ok = sk.review({ eventId: global.__eventId });
    assert.strictEqual(ok.ok, true, '审核未通过：' + ok.blocking.join('；'));
    assert(ok.checks.length >= 10);

    const s = store.load();
    const ev = s.monitorEvents.find(function (x) { return x.id === global.__eventId; });
    ev.impact.inferred.push('自家销量已经明显下降');
    store.save(s);
    const bad = sk.review({ eventId: global.__eventId });
    assert.strictEqual(bad.ok, false);
    assert(bad.blocking.some(function (x) { return /推测/.test(x); }));
    // 还原，避免影响后续
    const s2 = store.load();
    const ev2 = s2.monitorEvents.find(function (x) { return x.id === global.__eventId; });
    ev2.impact.inferred = ev2.impact.inferred.filter(function (x) { return x !== '自家销量已经明显下降'; });
    store.save(s2);
  });

  await test('办公软件未配置：推送返回未推送与原因，不伪造成功', async function () {
    const r = await mc.notificationPush({ id: global.__noteId });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.note.status, '未推送');
    assert(/未配置|未连接/.test(r.error), r.error);
    assert.strictEqual(r.note.sentAt, null);
  });

  await test('站内消息通道可直接送达工作台', async function () {
    mc.saveGroup({ id: global.__groupId, channel: 'inapp' });
    const s = store.load();
    const note = s.monitorNotifications.find(function (x) { return x.id === global.__noteId; });
    note.status = '待推送'; note.channel = 'inapp'; store.save(s);
    const r = await mc.notificationPush({ id: global.__noteId });
    assert.strictEqual(r.ok, true);
    assert(/已送达/.test(r.note.status));
  });

  await test('事件处理状态：标记已处理后不再计入待处理', function () {
    const r = mc.eventUpdate({ id: global.__eventId, status: '已处理' });
    assert.strictEqual(r.ok, true);
    const d = mc.groupDetail({ id: global.__groupId });
    assert.strictEqual(d.events.find(function (e) { return e.id === global.__eventId; }).status, '已处理');
    assert.strictEqual(mc.overview().report.stats.actionable, 0);
  });

  console.log('\n[关键词、报告、协同]');
  await test('关键词采集：已排名 / 未进前 50 / 未采集分别标注', async function () {
    const r = await mc.collectKeywords({ id: global.__groupId });
    assert.strictEqual(r.ok, true);
    const d = mc.groupDetail({ id: global.__groupId });
    const row = d.keywords.rows.find(function (x) { return x.term === 'usb microphone'; });
    assert(row, '缺少关键词行');
    const ownRank = row.ranks.find(function (x) { return x.role === 'own'; });
    assert.strictEqual(ownRank.organic, 8);
    assert.strictEqual(ownRank.ad, 3, 'SP 广告位应解析出真实位次，而不是写「未提供」');
    assert.strictEqual(ownRank.status, 'ranked');
    const other = d.keywords.rows.find(function (x) { return x.term === 'モバイルバッテリー'; });
    assert.strictEqual(other.ranks[0].status, 'not_in_top50');
  });

  await test('监控报告包含真实价格、事件、缺失数据说明', function () {
    const r = mc.reportMarkdown({ id: global.__groupId });
    assert.strictEqual(r.ok, true);
    assert(/asin竞品监控报告/.test(r.markdown));
    assert(/缺失/.test(r.markdown));
    assert(r.markdown.length > 300);
  });

  await test('协同任务携带事件的真实数据与缺失数据，不伪造经营数据', function () {
    const r = mc.taskCreate({ groupId: global.__groupId, eventId: global.__eventId, agent: 'ads' });
    assert.strictEqual(r.ok, true);
    assert(/数据来源：/.test(r.question));
    assert(/缺失数据：/.test(r.question));
    assert(/不得编造/.test(r.question));
  });

  await test('复制监控组：复制竞品、关键词与规则，不复制历史事件', function () {
    const before = mc.overview().groups.length;
    const r = mc.copyGroup({ id: global.__groupId, name: '副本组' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(mc.overview().groups.length, before + 1);
    const d = mc.groupDetail({ id: r.group.id });
    assert.strictEqual(d.competitors.length, 2);
    assert.strictEqual(d.rules.length, 13);
    assert.strictEqual(d.events.length, 0);
  });

  await test('删除监控组：配置移除、历史事件保留用于审计', function () {
    const g = mc.overview().groups.find(function (x) { return x.name === '副本组'; });
    const r = mc.removeGroup({ id: g.id });
    assert.strictEqual(r.ok, true);
    assert(!mc.overview().groups.some(function (x) { return x.id === g.id; }));
    const s = store.load();
    assert(s.monitorGroups.find(function (x) { return x.id === g.id; }).removed);
  });

  console.log('\n[Skill 与调度]');
  await test('主 Skill + 13 个子 Skill 均已注册且有真实执行入口', function () {
    const l = sk.list();
    assert.strictEqual(l.main.id, 'amazon-competitive-market-monitor');
    assert.strictEqual(l.subskills.length, 13);
    l.subskills.forEach(function (s) {
      assert(s.impl && typeof sk.run === 'function');
      assert(s.steps.length >= 3);
      assert(s.error && s.error.length > 5);
    });
  });

  await test('Skill 执行：价格监控返回真实事件，市场扫描对日本站明确返回不支持', async function () {
    const price = await sk.run({ skill: 'competitor-price-monitor', groupId: global.__groupId });
    assert.strictEqual(price.ok, true);
    assert(price.events.length >= 1);
    const radar = await sk.run({ skill: 'market-new-product-radar', groupId: global.__groupId });
    assert.strictEqual(radar.ok, false);
    assert(/仅支持/.test(radar.radar.error));
  });

  await test('自动执行：默认关闭；开启后按频率计算下次执行时间', function () {
    const g = mc.overview().groups[0];
    assert.strictEqual(g.auto.enabled, false);
    const r = mc.saveGroup({ id: g.id, freq: '6h', autoEnabled: true });
    assert.strictEqual(r.ok, true);
    const g2 = mc.overview().groups.find(function (x) { return x.id === g.id; });
    assert.strictEqual(g2.auto.enabled, true);
    assert(g2.nextRunAt);
    mc.saveGroup({ id: g.id, freq: '6h', autoEnabled: false });
    assert.strictEqual(mc.dueGroups().length, 0);
  });
}

backend().then(function () {
  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exitCode = 1;
});
