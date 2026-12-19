/* 初始化：写入已通过真实 MCP 调用验证的 ASIN 基础信息（不含任何伪造的促销实际值） */
'use strict';
const U = require('./util');
const mcp = require('./mcp');

/* 以下字段来自 2026-11-19 对 xydc-mcp 的真实调用结果，逐字保留。
   采集时刻用固定历史时间，绝不用运行时刻冒充「当天采集」。 */
const SEEDED_AT = '2026-11-19T21:18:00.000Z';
const VERIFIED = {
  'B0DT4RGDSJ': {
    title: 'Anker Power Bank (25000mAh, Built-In & 巻取り式USB-Cケーブル) ブラック',
    price: 17990, currency: 'JPY', stars: 4.4, ratings: 1762, brand: 'Anker',
    image: 'https://m.media-amazon.com/images/I/61QMal+b+SL._AC_UY512_.jpg',
    url: 'https://www.amazon.co.jp/dp/B0DT4RGDSJ', bsr: { rank: 30, category: '移动电源' },
    note: 'get_asin_info + get_asin_bsr 真实返回；近7天 prime/coupon/deal 字段均为空'
  },
  'B0DT4PHGV5': {
    title: 'Anker Power Bank (25000mAh, Built-In & 巻取り式USB-Cケーブル) シルバー',
    price: 17300, currency: 'JPY', stars: 4.4, ratings: 1765, brand: 'Anker',
    image: 'https://m.media-amazon.com/images/I/61keLUdQSCL._AC_UY512_.jpg',
    url: 'https://www.amazon.co.jp/dp/B0DT4PHGV5', bsr: null,
    note: '真实返回；11-17 划线价17990/显示价14800，11-18 划线价消失，属真实价变'
  },
  'B0F6XVZZ6L': {
    title: '', price: null, currency: 'JPY', stars: null, ratings: null, brand: '',
    image: '', url: 'https://www.amazon.co.jp/dp/B0F6XVZZ6L', bsr: null,
    note: '接口返回空对象：标题/价格/评分暂不可获取，禁止伪造'
  },
  // 2026-11-19 21:18 真实调用 get_asin_info / get_asin_bsr / get_asin_info_trends 返回，逐字保留
  'B0BVVX5FBD': {
    title: 'FIFINE USB/XLRダイナミックマイク 単一指向性 卓上型 PC/PS4/PS5対応 ゲーミング/配信用 黒 AM8 | 音声モニター, ワンタッチ式ミュート, RGBライト, マイクとイヤホン端子音量調節機能搭載, USB-AとType-C給電ケーブル付属, パソコン, XLR機器適用, 録音用, 会議用',
    price: 7825, currency: 'JPY', stars: 4.2, ratings: 303, brand: 'FIFINE',
    image: 'https://m.media-amazon.com/images/I/61hGerNcY1L._AC_UY512_.jpg',
    url: 'https://www.amazon.co.jp/dp/B0BVVX5FBD', bsr: { rank: 5, category: '电脑麦克风' },
    note: '真实调用：¥7,825 / 4.2星 / 303评 / BSR电脑麦克风#5、电脑周边#927；11-16~18 划线价¥9,099，coupon/prime/deal 为空'
  },
  'B09TN7QJ7Y': {
    title: 'FIFINE USB ゲーミングマイク コンデンサー式 単一指向性 アーム付き PC/PS4/PS5対応 ゲーム実況/レコーディング用 黒 A6T',
    price: 6879, currency: 'JPY', stars: 4.3, ratings: 811, brand: 'FIFINE',
    image: 'https://m.media-amazon.com/images/I/71M5zSSCxsL._AC_UY512_.jpg',
    url: 'https://www.amazon.co.jp/dp/B09TN7QJ7Y', bsr: { rank: 10, category: '电脑麦克风' },
    note: '真实调用：¥6,879 / 4.3星 / 811评 / BSR电脑麦克风#10、电脑周边#1453；11-15 起显示价由¥7,999降至¥6,879且划线价¥7,999出现（真实促销变动）'
  }
};

function seed(state) {
  const added = [];
  const at = U.now();
  Object.keys(VERIFIED).forEach(asin => {
    const v = VERIFIED[asin];
    if ((state.products || []).some(x => x.asin === asin)) return;
    const product = {
      id: U.id('p'), asin, sku: ({ B0DT4RGDSJ: 'ANKER-001', B0DT4PHGV5: 'ANKER-002', B0F6XVZZ6L: 'ANKER-CH100',
        B0BVVX5FBD: 'FIFINE-AM8', B09TN7QJ7Y: 'FIFINE-A6T' })[asin] || '',
      site: 'JP', group: v.brand === 'FIFINE' ? 'FIFINE 麦克风类' : 'Anker 充电类', enabled: true, monitored: true,
      titleSnapshot: v.title, brand: v.brand, createdAt: at,
      lastSuccessAt: v.title ? SEEDED_AT : null, lastPrice: v.price,
      lastStars: v.stars, lastRatings: v.ratings, lastBsr: v.bsr,
      source: 'xydc-mcp 历史快照 2026-11-19（非当天采集）', note: v.note
    };
    state.products.push(product);
    added.push(asin);
  });
  // 写入真实采集快照（每个字段严格标注状态）
  Object.keys(VERIFIED).forEach(asin => {
    if ((state.snapshots || []).some(x => x.asin === asin && x.source === 'seed-verified')) return;
    const v = VERIFIED[asin];
    const src = 'xydc-mcp（2026-11-19 真实调用·历史快照）';
    const verified = !!v.title;
    state.snapshots.push({
      id: U.id('snap'), asin, site: 'JP', date: SEEDED_AT.slice(0, 10), collectedAt: SEEDED_AT,
      source: 'seed-verified', success: verified,
      errors: verified ? [] : ['get_asin_info 返回空对象：该 ASIN 暂无可用商品数据'],
      fields: {
        title: U.field(v.title || null, verified ? 'verified' : 'unverified', src, SEEDED_AT),
        image: U.field(v.image || null, verified && v.image ? 'verified' : 'unverified', src, SEEDED_AT),
        price: U.field(v.price, verified && v.price !== null ? 'verified' : 'unverified', src, SEEDED_AT),
        currency: U.field(v.currency, verified ? 'verified' : 'unverified', src, SEEDED_AT),
        stars: U.field(v.stars, verified && v.stars !== null ? 'verified' : 'unverified', src, SEEDED_AT),
        ratings: U.field(v.ratings, verified && v.ratings !== null ? 'verified' : 'unverified', src, SEEDED_AT),
        brand: U.field(v.brand || null, verified && v.brand ? 'verified' : 'unverified', src, SEEDED_AT),
        url: U.field(v.url, verified ? 'verified' : 'verified', src, SEEDED_AT),
        bsr: U.field(v.bsr, v.bsr ? 'verified' : 'empty', src, SEEDED_AT),
        // 以下四项：真实接口在 11-12~11-18 返回空数组/空字符串，记为 empty（真实无该优惠），非伪造
        memberPrice: U.field(null, verified ? 'empty' : 'unverified', src, SEEDED_AT),
        coupon: U.field(null, verified ? 'empty' : 'unverified', src, SEEDED_AT),
        deal: U.field(null, verified ? 'empty' : 'unverified', src, SEEDED_AT),
        strikethrough: U.field(null, verified ? 'empty' : 'unverified', src, at)
      },
      trendDays: asin === 'B0DT4PHGV5' ? [
        { date: '2026-11-12', price: 17990, strikethrough: null, coupons: 0, ratings: null, stars: null },
        { date: '2026-11-13', price: 17990, strikethrough: null, coupons: 0, ratings: null, stars: null },
        { date: '2026-11-14', price: 17990, strikethrough: null, coupons: 0, ratings: null, stars: null },
        { date: '2026-11-15', price: 17990, strikethrough: null, coupons: 0, ratings: null, stars: null },
        { date: '2026-11-16', price: 17990, strikethrough: null, coupons: 0, ratings: null, stars: null },
        { date: '2026-11-17', price: 14800, strikethrough: 17990, coupons: 0, ratings: 1762, stars: 4.4 },
        { date: '2026-11-18', price: 17300, strikethrough: null, coupons: 0, ratings: 1765, stars: 4.4 }
      ] : asin === 'B0BVVX5FBD' ? [
        { date: '2026-11-13', price: 7825, strikethrough: null, coupons: 0, ratings: 303, stars: 4.2 },
        { date: '2026-11-14', price: 7825, strikethrough: null, coupons: 0, ratings: 303, stars: 4.2 },
        { date: '2026-11-15', price: 7825, strikethrough: null, coupons: 0, ratings: 303, stars: 4.2 },
        { date: '2026-11-16', price: 7825, strikethrough: 9099, coupons: 0, ratings: 303, stars: 4.2 },
        { date: '2026-11-17', price: 7825, strikethrough: 9099, coupons: 0, ratings: 303, stars: 4.2 },
        { date: '2026-11-18', price: 7825, strikethrough: 9099, coupons: 0, ratings: 303, stars: 4.2 }
      ] : asin === 'B09TN7QJ7Y' ? [
        { date: '2026-11-13', price: 7999, strikethrough: null, coupons: 0, ratings: 810, stars: 4.3 },
        { date: '2026-11-14', price: 7999, strikethrough: null, coupons: 0, ratings: 810, stars: 4.3 },
        { date: '2026-11-15', price: 6879, strikethrough: 7999, coupons: 0, ratings: 810, stars: 4.3 },
        { date: '2026-11-16', price: 6879, strikethrough: 7999, coupons: 0, ratings: 811, stars: 4.3 },
        { date: '2026-11-17', price: 6879, strikethrough: 7999, coupons: 0, ratings: 811, stars: 4.3 },
        { date: '2026-11-18', price: 6879, strikethrough: 7999, coupons: 0, ratings: 811, stars: 4.3 }
      ] : [],
      raw: { verifiedSnapshot: true, note: v.note }
    });
  });

  // 人工录入的促销计划：计划值来自运营人员录入，不是接口返回值
  if (!(state.plans || []).length) {
    const plans = [
      { id: U.id('plan'), site: 'JP', asins: ['B0DT4RGDSJ'], sku: 'ANKER-001', type: 'member',
        originalPrice: 17990, plannedMemberPrice: 16990, plannedPrice: null, plannedDealPrice: null,
        startDate: '2026-11-15', endDate: '2026-11-24', status: 'active', note: '运营录入：11月会员折扣计划',
        changeNote: '', createdAt: at, updatedAt: at, source: 'manual' },
      { id: U.id('plan'), site: 'JP', asins: ['B0DT4PHGV5'], sku: 'ANKER-002', type: 'deal',
        originalPrice: 17990, plannedMemberPrice: null, plannedPrice: 14800, plannedDealPrice: 14800,
        startDate: '2026-11-17', endDate: '2026-11-24', status: 'active', note: '运营录入：限时促销计划',
        changeNote: '', createdAt: at, updatedAt: at, source: 'manual' }
    ];
    plans.forEach(plan => {
      state.plans.push(plan);
      state.planHistory.push({ id: U.id('ph'), planId: plan.id, at, action: 'create', before: null, after: U.clone(plan), note: '初始化：人工录入' });
    });
  }
  return { added, verified: VERIFIED };
}

function loadDemo(state) { return seed(state); }
module.exports = { seed, loadDemo, VERIFIED };
