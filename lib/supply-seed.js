/* 备货发货助手 · 演示数据
 * 沿用 OKKER 插头 / 插座产品线，覆盖断货风险 / 待采购 / 待发货 / 健康 / 积压五种状态，
 * 保证「库存总览」的六个卡片都有数、简报有内容可讲。
 * 数字内部自洽：日均销量 × 可售天数 = FBA 可售，不会出现 12 天却 400 件的情况。
 */
'use strict';
const U = require('./util');
const store = require('./store');
const core = require('./supply-core');

function arr(x) { return Array.isArray(x) ? x : []; }
function dayStr(offset) {
  return new Date(Date.now() + (offset || 0) * 86400000).toISOString().slice(0, 10);
}

/* 产品定义：daily 为日均销量，days 决定 FBA 可售（两者相乘保持自洽） */
const DEMO_SKUS = [
  { sku: 'OKK-R2-JP', name: 'OKKER 旋转转换插头 2 口 带开关', asin: 'B0OKKER003', site: 'JP',
    shop: 'OKKER Japan', owner: '张敏', parent: '旋转系列', lifecycle: 'mature',
    daily: 20, fbaDays: 12, inTransit: 500, domestic: 300, inProduction: 0,
    weight: 0.24, box: { qty: 50, weight: 12, l: 50, w: 40, h: 30 }, cost: 620 },
  { sku: 'OKK-P6-US', name: 'OKKER 防雷插排 6 位 2 口 USB', asin: 'B0OKKER002', site: 'US',
    shop: 'OKKER 官方店', owner: '王磊', parent: '防雷系列', lifecycle: 'mature',
    daily: 15, fbaDays: 30, inTransit: 300, domestic: 500, inProduction: 0,
    weight: 0.19, box: { qty: 60, weight: 11.4, l: 48, w: 38, h: 28 }, cost: 240 },
  { sku: 'OKK-G65-US', name: 'OKKER 65W 氮化镓快充插头 3 口', asin: 'B0OKKER001', site: 'US',
    shop: 'OKKER 官方店', owner: '王磊', parent: '快充系列', lifecycle: 'decline',
    daily: 5, fbaDays: 156, inTransit: 0, domestic: 300, inProduction: 0,
    weight: 0.08, box: { qty: 100, weight: 8, l: 45, w: 35, h: 25 }, cost: 145 },
  { sku: 'OKK-T4-US', name: 'OKKER 桌面插座塔 4 位 带无线充', asin: 'B0OKKER005', site: 'US',
    shop: 'OKKER 官方店', owner: '李想', parent: '桌面系列', lifecycle: 'mature',
    daily: 8, fbaDays: 90, inTransit: 200, domestic: 0, inProduction: 0,
    weight: 0.31, box: { qty: 40, weight: 12.4, l: 46, w: 36, h: 30 }, cost: 235 },
  { sku: 'OKK-EU2-DE', name: 'OKKER 欧标转换插头 德标 2 圆脚', asin: 'B0OKKER004', site: 'DE',
    shop: 'OKKER DE', owner: '李想', parent: '欧标系列', lifecycle: 'peak',
    daily: 26, fbaDays: 9, inTransit: 400, domestic: 0, inProduction: 1200,
    weight: 0.46, box: { qty: 30, weight: 13.8, l: 52, w: 40, h: 32 }, cost: 56 },
  { sku: 'OKK-M5-UK', name: 'OKKER 迷你旅行插头 5W 单口 USB', asin: 'B0OKKER006', site: 'UK',
    shop: 'OKKER UK', owner: '张敏', parent: '旅行系列', lifecycle: 'new',
    daily: 12, fbaDays: 18, inTransit: 0, domestic: 800, inProduction: 0,
    weight: 0.13, box: { qty: 80, weight: 10.4, l: 44, w: 34, h: 26 }, cost: 39 },
  { sku: 'OKK-G30-JP', name: 'OKKER 30W 快充插头 2 口 USB-C', asin: 'B0OKKER007', site: 'JP',
    shop: 'OKKER Japan', owner: '张敏', parent: '快充系列', lifecycle: 'mature',
    daily: 30, fbaDays: 55, inTransit: 0, domestic: 0, inProduction: 2000,
    weight: 0.21, box: { qty: 50, weight: 10.5, l: 47, w: 37, h: 28 }, cost: 480 },
  { sku: 'OK-M2-UK', name: 'OKKER 迷你旅行插头 2 口 USB 英标', asin: 'B0OKKER008', site: 'UK',
    shop: 'OKKER UK', owner: '张敏', parent: '旅行系列', lifecycle: 'new',
    daily: 10, fbaDays: 40, inTransit: 0, domestic: 400, inProduction: 0,
    weight: 0.09, box: { qty: 100, weight: 9, l: 43, w: 33, h: 24 }, cost: 26 },
  { sku: 'OK-G20-DE', name: 'OKKER 欧标快充插头 2 口 德规', asin: 'B0OKKER009', site: 'DE',
    shop: 'OKKER DE', owner: '李想', parent: '快充系列', lifecycle: 'mature',
    daily: 14, fbaDays: 36, inTransit: 0, domestic: 300, inProduction: 0,
    weight: 0.12, box: { qty: 80, weight: 9.6, l: 44, w: 34, h: 25 }, cost: 34 },
  { sku: 'OK-P2-JP', name: 'OKKER 防雷插排 2 位 日标 1.5 米', asin: 'B0OKKER010', site: 'JP',
    shop: 'OKKER Japan', owner: '张敏', parent: '防雷系列', lifecycle: 'clear',
    daily: 9, fbaDays: 42, inTransit: 0, domestic: 200, inProduction: 0,
    weight: 0.3, box: { qty: 40, weight: 12, l: 40, w: 32, h: 26 }, cost: 560 }
];

function seed() {
  const s = store.load();
  /* 只在空库时灌，避免覆盖运营已有数据 */
  if (arr(s[core.COLL.skus]).length) return { ok: true, skipped: true };

  const now = new Date().toISOString();
  const strategy = core.DEFAULT_STRATEGY.map(function (x) { return Object.assign({}, x, { id: x.id, createdAt: now }); });

  const skus = DEMO_SKUS.map(function (d) {
    const fba = Math.round(d.daily * d.fbaDays);
    return {
      id: U.id('sku'),
      sku: d.sku, name: d.name, asin: d.asin, site: d.site, shop: d.shop, owner: d.owner,
      parent: d.parent, lifecycle: d.lifecycle,
      strategyId: d.lifecycle === 'new' ? 'new' : (d.lifecycle === 'clear' ? 'clear' : (d.lifecycle === 'peak' ? 'peak' : 'mature')),
      dailyAvg: d.daily,
      fbaAvailable: fba,
      fbaReserved: Math.round(fba * 0.06),
      inTransit: d.inTransit,
      domesticStock: d.domestic,
      inProduction: d.inProduction,
      unitWeight: d.weight,
      boxQty: d.box.qty, boxWeight: d.box.weight,
      boxLength: d.box.l, boxWidth: d.box.w, boxHeight: d.box.h,
      unitCost: d.cost,
      supplier: d.sku.indexOf('JP') > 0 ? 'A工厂' : (d.sku.indexOf('US') > 0 ? 'B工厂' : 'C工厂'),
      createdAt: now, updatedAt: now
    };
  });

  /* 每日销量：按日均值 ±小波动生成 90 天，制造 1-2 天断货用于演示「异常排除」 */
  const sales = [];
  skus.forEach(function (sku, si) {
    for (let i = 89; i >= 0; i--) {
      const base = sku.dailyAvg;
      const wave = Math.sin((i + si * 7) / 6) * base * 0.18;
      const noise = (Math.random() - 0.5) * base * 0.22;
      let qty = Math.max(0, Math.round(base + wave + noise));
      const stockout = (si === 0 && (i === 30 || i === 31)) || (si === 4 && i === 15);
      if (stockout) qty = 0;
      sales.push({ id: U.id('sale'), skuId: sku.id, date: dayStr(-i), qty: qty, stockout: stockout });
    }
  });

  /* 采购单：覆盖 生产中 / 部分交付 / 延期 */
  const pos = [
    { no: 'PO-2026-1201', skuIdx: 0, qty: 800, delivered: 0, supplier: 'A工厂', orderAt: dayStr(-11), dueAt: dayStr(13), status: 'producing' },
    { no: 'PO-2026-1203', skuIdx: 1, qty: 500, delivered: 300, supplier: 'B工厂', orderAt: dayStr(-9), dueAt: dayStr(6), status: 'partial' },
    { no: 'PO-2026-1120', skuIdx: 3, qty: 300, delivered: 0, supplier: 'C工厂', orderAt: dayStr(-22), dueAt: dayStr(-2), status: 'delayed' },
    { no: 'PO-2026-1205', skuIdx: 4, qty: 1200, delivered: 0, supplier: 'C工厂', orderAt: dayStr(-7), dueAt: dayStr(22), status: 'producing' }
  ].map(function (x) {
    const sku = skus[x.skuIdx];
    return {
      id: U.id('po'), no: x.no, skuId: sku.id, skuName: sku.name, sku: sku.sku,
      qty: x.qty, delivered: x.delivered, supplier: x.supplier,
      unitCost: sku.unitCost, amount: x.qty * sku.unitCost,
      orderAt: x.orderAt, dueAt: x.dueAt, status: x.status,
      owner: sku.owner,
      logs: [{ at: x.orderAt, actor: '我', text: '创建采购单，向' + x.supplier + '下单 ' + x.qty + ' 件' }],
      createdAt: x.orderAt + 'T09:00:00.000Z'
    };
  });

  /* 在途货件 */
  const trackings = [
    { code: 'FBA-JP-001', skuIdx: 0, qty: 500, listed: 0, eta: 13, carrier: 'A物流', channel: '空运', status: 'transit', site: 'JP' },
    { code: 'FBA-US-002', skuIdx: 1, qty: 300, listed: 240, eta: 5, carrier: 'B物流', channel: '海运', status: 'receiving', site: 'US' },
    { code: 'FBA-DE-003', skuIdx: 4, qty: 400, listed: 0, eta: -2, carrier: 'C物流', channel: '铁路', status: 'delayed', site: 'DE' },
    { code: 'FBA-US-004', skuIdx: 3, qty: 200, listed: 0, eta: 9, carrier: 'B物流', channel: '海运', status: 'transit', site: 'US' }
  ].map(function (x) {
    const sku = skus[x.skuIdx];
    return {
      id: U.id('trk'), code: x.code, skuId: sku.id, skuName: sku.name, sku: sku.sku,
      site: x.site, qty: x.qty, listedQty: x.listed, pendingQty: x.qty - x.listed,
      carrier: x.carrier, channel: x.channel, status: x.status,
      etaListed: dayStr(x.eta), shippedAt: dayStr(-8),
      nodes: [
        { key: 'outbound', label: '国内仓出库', at: dayStr(-8), done: true },
        { key: 'pickup', label: '物流商揽收', at: dayStr(-7), done: true },
        { key: 'intl', label: '国际运输', at: dayStr(-3), done: true },
        { key: 'clear', label: '清关', at: dayStr(-1), done: x.status !== 'transit' },
        { key: 'deliver', label: '预约派送', at: dayStr(1), done: x.status === 'receiving' || x.status === 'delayed' },
        { key: 'sign', label: 'FBA 签收', at: dayStr(2), done: x.listed > 0 },
        { key: 'listing', label: '接收上架', at: dayStr(x.eta), done: false }
      ],
      createdAt: now
    };
  });

  /* 物流渠道报价 */
  const logistics = [
    { id: U.id('lg'), carrier: 'A物流', country: 'JP', channel: '空运', days: 6, price: 28, unit: 'kg', note: '带电可走' },
    { id: U.id('lg'), carrier: 'B物流', country: 'JP', channel: '海运', days: 22, price: 8, unit: 'kg', note: '' },
    { id: U.id('lg'), carrier: 'C物流', country: 'US', channel: '海运', days: 30, price: 850, unit: 'cbm', note: '按体积计费' },
    { id: U.id('lg'), carrier: 'D物流', country: 'US', channel: '空运', days: 5, price: 32, unit: 'kg', note: '带电需申报' }
  ];

  const suppliers = [
    { id: U.id('sup'), name: 'A工厂', products: 'VIMO 系列', leadDays: 20, moq: 500, domesticDays: 2, contact: '张先生' },
    { id: U.id('sup'), name: 'B工厂', products: 'UNI / 7RIG 系列', leadDays: 15, moq: 300, domesticDays: 3, contact: '李女士' },
    { id: U.id('sup'), name: 'C工厂', products: 'RGB / Prime 系列', leadDays: 25, moq: 400, domesticDays: 3, contact: '王先生' }
  ];

  s[core.COLL.strategy] = strategy;
  s[core.COLL.skus] = skus;
  s[core.COLL.sales] = sales;
  s[core.COLL.pos] = pos;
  s[core.COLL.trackings] = trackings;
  s[core.COLL.logistics] = logistics;
  s[core.COLL.suppliers] = suppliers;
  s.meta = s.meta || {};
  s.meta.supplyUpdatedAt = new Date().toISOString().slice(0, 16).replace('T', ' ');
  store.save(s);
  return { ok: true, skus: skus.length, sales: sales.length, pos: pos.length, trackings: trackings.length };
}

module.exports = { seed, DEMO_SKUS };
