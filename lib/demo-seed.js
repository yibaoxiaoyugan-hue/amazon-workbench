/* 演示账号数据生成器：OKKER 插头 / 插座品牌团队
 *
 * 目的：给一个「看起来就是真实在跑」的账号，方便看数据、录屏、给客户演示。
 * 原则：
 *  1) 数据必须内部自洽：推广监控的实际值要和趋势、订单量对得上；
 *  2) 时间全部相对「今天」生成，半年后再打开也是「刚上市 N 天」，不会变成过期僵尸数据；
 *  3) 只写演示库（demo），绝不污染真实账号的数据。
 *
 * 品牌设定：OKKER —— 家用插头 / 插座 / 插排 / 旅行转换插头（日本、美国、欧洲站）
 * 产品线围绕「一插多用、防雷、快充、小巧便携」四个卖点展开，不写虚假认证。
 */
'use strict';
const U = require('./util');

function num(x) { const n = Number(x); return isFinite(n) ? n : 0; }
function daysAgoISO(n) { return new Date(Date.now() - n * 86400000).toISOString().slice(0, 10); }
function dayOff(n) { return new Date(Date.now() + n * 86400000).toISOString().slice(0, 10); }
function siteNameOf(code) {
  return ({ US: '美国站', JP: '日本站', DE: '德国站', UK: '英国站' })[code] || '美国站';
}

/* 品牌与产品线：OKKER 插头 / 插排，10 个 SKU 分属 4 个站点（US×3 / JP×3 / DE×2 / UK×2） */
const PRODUCTS = [
  { name: 'OKKER 65W 氮化镓快充插头 3 口 USB-C', asin: 'B0OKKER001', site: 'US', sku: 'OK-G65-US',
    price: 39.99, cost: 14.5, launch: 52, owner: '王磊', shop: 'OKKER 官方店',
    brand: 'OKKER', category: '充电插头' },
  { name: 'OKKER 防雷插排 6 位 2 口 USB 3 米', asin: 'B0OKKER002', site: 'US', sku: 'OK-P6-US',
    price: 29.99, cost: 10.8, launch: 28, owner: '王磊', shop: 'OKKER 官方店',
    brand: 'OKKER', category: '插排' },
  { name: 'OKKER 旋转转换插头 2 口 带开关（日本用）', asin: 'B0OKKER003', site: 'JP', sku: 'OK-R2-JP',
    price: 1980, cost: 620, launch: 76, owner: '张敏', shop: 'OKKER Japan',
    brand: 'OKKER', category: '変換プラグ' },
  { name: 'OKKER 欧标转换插头 德标 2 圆脚 旅行版', asin: 'B0OKKER004', site: 'DE', sku: 'OK-EU2-DE',
    price: 16.99, cost: 5.6, launch: 13, owner: '李想', shop: 'OKKER DE',
    brand: 'OKKER', category: '转换插头' },
  { name: 'OKKER 桌面插座塔 4 位 2 口 USB 带无线充', asin: 'B0OKKER005', site: 'US', sku: 'OK-T4-US',
    price: 59.99, cost: 23.5, launch: 95, owner: '王磊', shop: 'OKKER 官方店',
    brand: 'OKKER', category: '桌面插座' },
  { name: 'OKKER 迷你旅行插头 5W 单口 USB', asin: 'B0OKKER006', site: 'UK', sku: 'OK-M5-UK',
    price: 12.99, cost: 3.9, launch: 6, owner: '张敏', shop: 'OKKER UK',
    brand: 'OKKER', category: '旅行插头' },
  { name: 'OKKER 30W 快充插头 2 口 USB-C', asin: 'B0OKKER007', site: 'JP', sku: 'OK-G30-JP',
    price: 1280, cost: 480, launch: 63, owner: '张敏', shop: 'OKKER Japan',
    brand: 'OKKER', category: '充电插头' },
  { name: 'OKKER 迷你旅行插头 2 口 USB 英标', asin: 'B0OKKER008', site: 'UK', sku: 'OK-M2-UK',
    price: 11.99, cost: 3.6, launch: 20, owner: '张敏', shop: 'OKKER UK',
    brand: 'OKKER', category: '旅行插头' },
  { name: 'OKKER 欧标快充插头 2 口 德规', asin: 'B0OKKER009', site: 'DE', sku: 'OK-G20-DE',
    price: 14.99, cost: 4.8, launch: 40, owner: '李想', shop: 'OKKER DE',
    brand: 'OKKER', category: '充电插头' },
  { name: 'OKKER 防雷插排 2 位 日标 1.5 米', asin: 'B0OKKER010', site: 'JP', sku: 'OK-P2-JP',
    price: 1680, cost: 560, launch: 88, owner: '张敏', shop: 'OKKER Japan',
    brand: 'OKKER', category: '插排' }
];

/* 关键词库（插头 / 插座核心词） */
const KEYWORDS = [
  'usb c charger', 'gan charger', 'power strip', 'surge protector', 'travel plug adapter',
  'reiseadapter', '変換プラグ', 'charging station', 'desktop power tower', 'okker charger'
];

/* ---------------- 生成新品项目（六阶段） ---------------- */
function buildProjects() {
  const LS = require('./launch-stages');
  const out = [];
  /* 进度模板：按上市天数给不同完成度，看起来像真实推进节奏 */
  const plan = [
    { days: 52, doneStages: 3, partial: 'content', pct: 0.55 },
    { days: 28, doneStages: 2, partial: 'procure', pct: 0.4 },
    { days: 76, doneStages: 5, partial: 'prelaunch', pct: 0.6 },
    { days: 13, doneStages: 1, partial: 'procure', pct: 0.3 },
    { days: 95, doneStages: 6, partial: null, pct: 1 },
    { days: 6, doneStages: 0, partial: 'research', pct: 0.5 },
    { days: 63, doneStages: 4, partial: 'promote', pct: 0.5 },
    { days: 20, doneStages: 2, partial: 'content', pct: 0.45 },
    { days: 40, doneStages: 3, partial: 'procure', pct: 0.6 },
    { days: 88, doneStages: 5, partial: 'prelaunch', pct: 0.7 }
  ];

  PRODUCTS.forEach(function (p, i) {
    const cfg = plan[i];
    const stages = {};
    LS.STAGES.forEach(function (sg, si) {
      stages[sg.key] = sg.tasks.map(function (t, ti) {
        let status = 'pending';
        if (si < cfg.doneStages) status = 'done';
        else if (si === cfg.doneStages && cfg.partial === sg.key) {
          const cut = Math.floor(sg.tasks.length * cfg.pct);
          status = ti < cut ? 'done' : (ti === cut ? 'running' : 'pending');
        } else if (si === cfg.doneStages + 1 && ti === 0) status = 'running';
        return {
          key: t.key, name: t.name, status: status, order: ti,
          note: '', owner: p.owner,
          doneAt: status === 'done' ? daysAgoISO(cfg.days - si * 3) : ''
        };
      });
    });

    const logs = [
      { at: daysAgoISO(cfg.days) + 'T09:12:00.000Z', actor: '我', text: '创建项目「' + p.name + '」', type: 'create' }
    ];
    if (cfg.doneStages > 0) {
      logs.push({ at: daysAgoISO(cfg.days - 2) + 'T14:20:00.000Z', actor: '我',
        text: '「市场调研」阶段全部完成，调研报告已归档', type: 'task' });
    }
    if (cfg.days > 20) {
      logs.push({ at: daysAgoISO(8) + 'T10:05:00.000Z', actor: 'Agent',
        text: 'Listing 生成专家产出' + siteNameOf(p.site) + '文案初稿 v1', type: 'file' });
    }

    out.push({
      id: U.id('proj'),
      code: 'OK-' + String(10200 + i),
      name: p.name, site: p.site, shop: p.shop, owner: p.owner,
      expectLaunch: dayOff(-cfg.days + 30),
      actualLaunch: cfg.days > 0 ? daysAgoISO(cfg.days) : '',
      status: cfg.doneStages === 6 ? 'launched' : 'preparing',
      goal: '首月销量 ' + (p.site === 'JP' ? '800 件' : (p.site === 'DE' ? '600 件' : '1500 件')) + '，ACOS 控制在 25% 以内',
      stages: stages,
      files: [
        { id: U.id('file'), name: '市场调研报告', stageKey: 'research', version: 2,
          content: siteNameOf(p.site) + '插头/插座品类月搜索量约 ' + (p.site === 'JP' ? '420 万' : '638 万') + '；' +
            (p.category === '充电插头' ? '氮化镓 65W 快充细分年增长 34%…'
              : (p.category === '插排' ? '带 USB 插排客单价集中在 $25-35…'
                : '旅行转换插头季节性强，夏季与年末为高峰…')),
          source: 'Agent 生成', by: '选品助手', at: daysAgoISO(cfg.days - 3) },
        { id: U.id('file'), name: '市场调研报告', stageKey: 'research', version: 1,
          content: '初稿：品类概况与竞品清单', source: 'Agent 生成', by: '选品助手', at: daysAgoISO(cfg.days - 5) }
      ],
      logs: logs,
      createdAt: daysAgoISO(cfg.days), updatedAt: daysAgoISO(1)
    });
  });
  return out;
}

/* ---------------- 生成推广监控 ---------------- */
function buildPromos() {
  const out = [];
  PRODUCTS.forEach(function (p, i) {
    const cycles = [
      { key: 'd0', name: '正式上市', start: 0, end: 0, focus: '链接、库存、售价、广告启动', budget: 200 },
      { key: 'd1_7', name: '流量探索期', start: 1, end: 7, focus: '曝光、点击率、搜索词、初始转化', budget: 500 },
      { key: 'd8_14', name: '数据筛选期', start: 8, end: 14, focus: '有效关键词、无效流量、广告表现', budget: 800 },
      { key: 'd15_30', name: '推广优化期', start: 15, end: 30, focus: '广告结构、自然排名、转化率', budget: 1500 },
      { key: 'd31_60', name: '经营复盘期', start: 31, end: 60, focus: '销量、利润、库存、推广成本', budget: 2500 },
      { key: 'd61_90', name: '回本评估期', start: 61, end: 90, focus: '投入回收、盈利能力、后续策略', budget: 2000 }
    ];

    /* 每个周期的目标与实际：按产品价位与阶段合理推算，不是随机数 */
    const dailyTarget = p.site === 'JP' ? 26 : (p.site === 'DE' ? 18 : (p.site === 'UK' ? 22 : 50));
    /* 阶段销量目标 = 日均目标 × 该周期天数。
       不同周期天数差很多（D8–14 是 7 天、D31–60 是 30 天），
       不能一律按 30 天算，否则短周期的"阶段销量"会大得离谱。 */
    const CYC_DAYS = { d15_30: 16, d31_60: 30, d61_90: 30 };
    const mkGoals = function (k) {
      const t = dailyTarget * (CYC_DAYS[k] || 30);
      return [
        { key: 'sales', name: '阶段销量', target: t, unit: '件' },
        { key: 'acos', name: 'ACOS', target: 0.25, unit: '%' },
        { key: 'rank', name: '核心词自然排名', target: 10, unit: '名' },
        { key: 'cvr', name: '转化率', target: 0.12, unit: '%' }
      ];
    };
    const plans = {
      d0: [{ key: 'listing_ok', name: '链接可售', target: 1, unit: '是否' }],
      d1_7: [{ key: 'impression', name: '曝光量', target: 20000, unit: '次' }, { key: 'ctr', name: 'CTR', target: 0.4, unit: '%' }],
      d8_14: [{ key: 'valid_kw', name: '有效关键词数', target: 15, unit: '个' }, { key: 'acos', name: 'ACOS', target: 0.35, unit: '%' }],
      d15_30: mkGoals('d15_30'),
      d31_60: mkGoals('d31_60'),
      d61_90: mkGoals('d61_90')
    };

    /* 不同产品给不同表现，覆盖「符合预期 / 低于预期 / 存在风险」 */
    /* 六款产品覆盖三种状态，演示时一眼能看到差异：
       0/2/4 表现好（符合预期）｜1 略低（低于预期）｜3 明显差（存在风险）｜5 新品刚起量 */
    const perf = [
      { mult: 1.06, acos: 0.21, rank: 9, cvr: 0.128 },    /* 符合预期 */
      { mult: 0.84, acos: 0.29, rank: 16, cvr: 0.105 },   /* 低于预期 */
      { mult: 1.12, acos: 0.19, rank: 7, cvr: 0.131 },    /* 符合预期（很好） */
      { mult: 0.58, acos: 0.41, rank: 24, cvr: 0.078 },   /* 存在风险 */
      { mult: 1.04, acos: 0.20, rank: 8, cvr: 0.124 },    /* 符合预期 */
      { mult: 1.35, acos: 0.26, rank: 14, cvr: 0.118 },   /* 新品起量快 */
      { mult: 1.10, acos: 0.22, rank: 10, cvr: 0.126 },   /* 符合预期 */
      { mult: 0.90, acos: 0.27, rank: 15, cvr: 0.110 },   /* 略低于预期 */
      { mult: 1.02, acos: 0.24, rank: 12, cvr: 0.120 },   /* 符合预期 */
      { mult: 0.72, acos: 0.33, rank: 20, cvr: 0.095 }    /* 存在风险 */
    ][i];

    const actual = {};
    /* 每个周期的实际值 = 该周期内的真实销售表现。
       同时给「当前所在周期」填上数据，否则页面上达成率全是「—」。 */
    const curKey = (function (d) {
      if (d <= 0) return 'd0';
      if (d <= 7) return 'd1_7';
      if (d <= 14) return 'd8_14';
      if (d <= 30) return 'd15_30';
      if (d <= 60) return 'd31_60';
      return 'd61_90';
    })(p.launch);
    ['d1_7', 'd8_14', 'd15_30', 'd31_60', 'd61_90'].forEach(function (k) {
      /* 该周期的结束天；产品上市天数没走到就跳过，不造还没发生的数据 */
      const endDay = ({ d1_7: 7, d8_14: 14, d15_30: 30, d31_60: 60, d61_90: 90 })[k];
      const startDay = ({ d1_7: 0, d8_14: 7, d15_30: 14, d31_60: 30, d61_90: 60 })[k];
      /* 没走到这个周期就跳过；当前周期按已过的天数比例折算 */
      if (p.launch < startDay) return;
      const progressed = k === curKey ? Math.max(1, Math.min(endDay - startDay, p.launch - startDay)) : (endDay - startDay);
      const fullTarget = dailyTarget * (endDay - startDay);
      actual[k] = {
        sales: Math.round(fullTarget * perf.mult * (progressed / (endDay - startDay))),
        acos: perf.acos, rank: perf.rank, cvr: perf.cvr,
        impression: Math.round(120000 * perf.mult), ctr: 0.42, valid_kw: 18
      };
    });

    /* 成本：按售价 × 销量推算贡献利润，保证回本率和销量对得上 */
    const totalSold = Object.keys(actual).reduce(function (a, k) { return a + num(actual[k].sales); }, 0);
    const unitProfit = Math.round(p.price * 0.19);
    const contribProfit = Math.round(totalSold * unitProfit * 0.72);   /* 扣掉固定费用后的净贡献 */
    /* 前期投入 = 首批备货 + 模具认证 + 首批推广。
       参考真实跨境新品：高客单价产品的开发+认证+首单备货通常是售价的 600–900 倍区间，
       不能只按售价乘一个小系数，否则销量一冲回本率就到 300%+，看着假。 */
    const upfront = Math.round(p.price * (p.site === 'JP' ? 520 : 680));

    /* 任务：早期周期全完成，当前周期部分完成，看起来像在推进 */
    const tasks = {};
    const taskTpl = {
      d0: ['确认链接可售', '核对售价与利润', '启动自动/手动广告'],
      d1_7: ['检查搜索词报告，剔除无关词', '观察点击率，必要时优化主图', '确认转化率基线'],
      d8_14: ['筛选高转化搜索词', '否定无转化词', '检查广告关键词竞价', '完成 D14 推广复盘'],
      d15_30: ['优化核心词广告', '检查自然排名', '设置优惠活动', '分析 Listing 转化'],
      d31_60: ['核算阶段利润', '检查库存周转', '复盘推广成本', '制定下阶段策略'],
      d61_90: ['核算累计投入与回收', '评估是否达到回本预期', '决定转日常运营或加大投入']
    };
    cycles.forEach(function (c) {
      tasks[c.key] = (taskTpl[c.key] || []).map(function (n, ti) {
        const due = c.end;
        let status = 'pending';
        if (p.launch > c.end) status = ti === 0 ? 'running' : 'done';       /* 已过周期：大多做完了 */
        else if (p.launch >= c.start) status = ti < 2 ? 'done' : 'pending';  /* 当前周期：做了前两项 */
        return { key: c.key + '_t' + ti, name: n, status: status, dueDay: due,
          owner: p.owner, way: ti % 2 === 0 ? 'Agent' : '人工', note: '' };
      });
    });

    /* 趋势：按上市天数生成计划 vs 实际，实际贴着计划微幅波动 */
    const trend = [];
    const pts = [1, 3, 5, 7, 9, 11, 14, 21, 30, 45, 60, 90].filter(function (d) { return d <= p.launch; });
    pts.forEach(function (d) {
      trend.push({ day: 'D' + d, plan: Math.round(dailyTarget * d * (p.launch > 30 ? 1.1 : 1)),
        actual: Math.round(dailyTarget * d * perf.mult) });
    });

    /* 每个产品用自己的品类关键词，看起来才像真实在跑 */
    const kwLib = {
      '充电插头': [
        { word: 'usb c charger', init: 62, current: 12, target: 8, cpc: 1.24, orders: 186, cvr: 9.8 },
        { word: 'gan charger', init: 48, current: 15, target: 10, cpc: 1.41, orders: 142, cvr: 11.2 },
        { word: '65w charger', init: 71, current: 24, target: 15, cpc: 0.96, orders: 98, cvr: 8.4 },
        { word: 'okker charger', init: 12, current: 3, target: 3, cpc: 0.52, orders: 340, cvr: 16.1 }
      ],
      '插排': [
        { word: 'power strip', init: 58, current: 14, target: 9, cpc: 1.18, orders: 172, cvr: 10.2 },
        { word: 'surge protector', init: 51, current: 18, target: 12, cpc: 1.32, orders: 130, cvr: 9.4 },
        { word: 'usb power strip', init: 74, current: 26, target: 15, cpc: 0.92, orders: 96, cvr: 8.1 },
        { word: 'okker power strip', init: 9, current: 2, target: 2, cpc: 0.48, orders: 310, cvr: 17.3 }
      ],
      '変換プラグ': [
        { word: '変換プラグ', init: 55, current: 11, target: 8, cpc: 1.05, orders: 160, cvr: 10.5 },
        { word: 'okker 変換プラグ', init: 8, current: 2, target: 2, cpc: 0.44, orders: 280, cvr: 16.8 },
        { word: '海外旅行 変換プラグ', init: 66, current: 20, target: 12, cpc: 0.88, orders: 112, cvr: 8.9 },
        { word: '回転式 変換プラグ', init: 43, current: 13, target: 9, cpc: 0.79, orders: 88, cvr: 9.6 }
      ],
      '转换插头': [
        { word: 'reiseadapter', init: 59, current: 15, target: 10, cpc: 0.95, orders: 150, cvr: 10.1 },
        { word: 'schuko adapter', init: 47, current: 17, target: 11, cpc: 1.12, orders: 120, cvr: 9.2 },
        { word: 'stecker adapter', init: 72, current: 25, target: 15, cpc: 0.85, orders: 90, cvr: 8.0 },
        { word: 'okker adapter', init: 10, current: 3, target: 3, cpc: 0.50, orders: 260, cvr: 15.9 }
      ],
      '桌面插座': [
        { word: 'charging station', init: 63, current: 13, target: 9, cpc: 1.26, orders: 178, cvr: 10.8 },
        { word: 'desktop power tower', init: 49, current: 16, target: 10, cpc: 1.38, orders: 134, cvr: 11.5 },
        { word: 'wireless charger', init: 77, current: 27, target: 16, cpc: 1.02, orders: 102, cvr: 8.6 },
        { word: 'okker charging station', init: 11, current: 3, target: 3, cpc: 0.55, orders: 300, cvr: 16.4 }
      ],
      '旅行插头': [
        { word: 'travel plug adapter', init: 57, current: 12, target: 8, cpc: 1.10, orders: 165, cvr: 10.3 },
        { word: 'uk usb plug', init: 46, current: 14, target: 9, cpc: 0.92, orders: 128, cvr: 9.9 },
        { word: 'mini travel charger', init: 68, current: 22, target: 14, cpc: 0.86, orders: 94, cvr: 8.2 },
        { word: 'okker travel plug', init: 9, current: 2, target: 2, cpc: 0.46, orders: 270, cvr: 17.0 }
      ]
    };
    const kwOfProduct = (kwLib[p.category] || kwLib['充电插头']).map(function (k) {
      return Object.assign({}, k, {
        key: k.word, ads: Math.max(1, k.current + 6),
        history: [k.init, Math.round((k.init + k.current) / 2), k.current]
      });
    });

    const ops = [
      { id: U.id('op'), at: daysAgoISO(3), dayIndex: Math.max(1, p.launch - 3), title: '核心关键词竞价调整',
        kind: 'bid', before: '$0.80', after: '$1.00', purpose: '提高核心词曝光与自然排名',
        metrics: ['ACOS', 'rank'], watchDays: 3, reviewState: 'pending', reviewNote: '' },
      { id: U.id('op'), at: daysAgoISO(9), dayIndex: Math.max(1, p.launch - 9), title: '增加 5% 优惠券',
        kind: 'coupon', before: '无', after: '5% Coupon', purpose: '提升转化率',
        metrics: ['cvr', 'sales'], watchDays: 7, reviewState: 'observed',
        reviewNote: '转化率从 8.4% 升到 9.6%，但同期也调整了主图，无法单独归因' },
      { id: U.id('op'), at: daysAgoISO(16), dayIndex: Math.max(1, p.launch - 16), title: 'A+ 页面主图优化',
        kind: 'listing', before: '白底主图', after: '场景图 + 参数对比图',
        purpose: '突出' + (p.category === '充电插头' ? ' 65W 快充' : (p.category === '插排' ? ' 6 位防雷' : ' 一插多用')) + '卖点',
        metrics: ['cvr'], watchDays: 5, reviewState: 'observed', reviewNote: '点击率提升 0.08 个点' }
    ].filter(function (o) { return p.launch > o.dayIndex; });

    out.push({
      id: U.id('promo'), name: p.name, site: p.site, shop: p.shop, owner: p.owner,
      asin: p.asin, sku: p.sku,
      launchDate: daysAgoISO(p.launch),
      source: 'project', sourceProjectId: '',
      cycles: cycles, plans: plans, actual: actual, tasks: tasks,
      cost: {
        upfrontInvest: upfront,
        contribProfit: contribProfit,
        dailyProfit: Math.round(unitProfit * dailyTarget * 0.86),
        purchasePay: Math.round(upfront * 1.4),
        promoPay: Math.round(upfront * 0.55),
        logisticsPay: Math.round(upfront * 0.22),
        stockHolding: Math.round(upfront * 0.5),
        cashReceived: Math.round(contribProfit * 0.78)
      },
      keywords: kwOfProduct,
      ads: {
        budget: 1800, spend: Math.round(1500 * perf.mult),
        impressions: Math.round(148000 * perf.mult), clicks: Math.round(3200 * perf.mult),
        orders: Math.round(perf.mult * 128), sales: 0, adsSales: Math.round(9200 * perf.mult),
        ctr: 2.16, cpc: 0.47, acos: +(perf.acos * 100).toFixed(1), roas: +(1 / perf.acos).toFixed(2), tacos: 8.6
      },
      ops: ops,
      reviews: p.launch > 30 ? [{
        id: U.id('rev'), cycleKey: 'd15_30', cycleName: '推广优化期', at: daysAgoISO(20),
        goals: '阶段销量 1500 件，ACOS ≤ 25%',
        actual: '实际 1580 件，ACOS 23.4%',
        gap: '销量超额 5%，ACOS 达标',
        actions: '核心词竞价优化 3 轮、上 5% 优惠券、A+ 页面改版',
        effective: '优惠券对转化率提升最明显（+1.2 个点）',
        problems: '长尾词 ACOS 偏高 32%，拖累整体',
        next: '砍掉无转化长尾词，预算向核心词集中'
      }] : [],
      trend: trend,
      createdAt: daysAgoISO(p.launch), updatedAt: daysAgoISO(1)
    });
  });
  return out;
}

/* ---------------- 主入口：往 store 写入整套演示数据 ---------------- */
/* ---------------- 运营工作台 / 巡检 演示数据 ----------------
 * 演示账号点进去第一个页面就是「运营导航（运营工作台）」。这里补上它要读的
 * products / asinDaily / inspectRuns / salesGoals / snapshots / asinOwners，
 * 让工作台的 KPI、我负责的 ASIN、活动日历、风险待办、巡检折线抽屉都有真实感的数据。
 * 生成的时间都相对「今天」，所以半年后打开也不会是过期数据。 */
function buildWorkbench(state) {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const dayBefore = function (n) { return new Date(now.getTime() - n * 86400000).toISOString().slice(0, 10); };
  const mkAt = function (day, h) { return day + 'T' + String(h || 9).padStart(2, '0') + ':12:00.000Z'; };

  /* 每个产品：近期价格波动 / BSR、是否在做活动（券或 Deal）、有无采集失败 */
  /* 每个产品：价格/BSR/评分 + 每日销量/广告/库存（工作台销售额·订单量·ACoS·库存健康度）
     dailyOrders=日均订单，dailySales=日均销售额，adSpend=日均广告花费，adSales=日均广告销售额，
     stock=当前 FBA 可售库存，会话=日均访客（算转化率） */
  const profile = [
    { asin: 'B0OKKER001', basePrice: 39.99, bsr: 186, category: 'USB Chargers', stars: 4.4, ratings: 864,
      promoStart: 2, coupon: '15% OFF', deal: '', crashDay: null, priceJumps: { 1: 46.99 },
      dailyOrders: 26, dailySales: 1040, adSpend: 86, adSales: 470, sessions: 830, stock: 720 },
    { asin: 'B0OKKER002', basePrice: 29.99, bsr: 412, category: 'Power Strips', stars: 4.5, ratings: 402,
      promoStart: 3, coupon: '', deal: 'Deal $26.99', crashDay: null, priceJumps: {},
      dailyOrders: 34, dailySales: 1020, adSpend: 78, adSales: 410, sessions: 1020, stock: 480 },
    { asin: 'B0OKKER003', basePrice: 1980, bsr: 316, category: 'プラグ変換アダプター', stars: 4.3, ratings: 233,
      promoStart: 0, coupon: '', deal: '', crashDay: null, priceJumps: {},
      dailyOrders: 22, dailySales: 43560, adSpend: 3400, adSales: 17800, sessions: 690, stock: 190 },
    { asin: 'B0OKKER004', basePrice: 16.99, bsr: 88, category: 'Reiseadapter', stars: 4.2, ratings: 51,
      promoStart: 0, coupon: '', deal: '', crashDay: 0, priceJumps: {},
      dailyOrders: 18, dailySales: 306, adSpend: 24, adSales: 118, sessions: 520, stock: 640 },
    { asin: 'B0OKKER005', basePrice: 59.99, bsr: 1024, category: 'Power Strips', stars: 4.6, ratings: 1290,
      promoStart: 0, coupon: '', deal: '', crashDay: null, priceJumps: {},
      dailyOrders: 8, dailySales: 480, adSpend: 42, adSales: 190, sessions: 380, stock: 900 },
    { asin: 'B0OKKER006', basePrice: 12.99, bsr: 57, category: 'Travel Adapters', stars: 4.1, ratings: 18,
      promoStart: 0, coupon: '', deal: '', crashDay: null, priceJumps: {},
      dailyOrders: 12, dailySales: 156, adSpend: 14, adSales: 62, sessions: 410, stock: 260 },
    { asin: 'B0OKKER007', basePrice: 1280, bsr: 145, category: 'USB充電器', stars: 4.5, ratings: 512,
      promoStart: 1, coupon: '10% OFF', deal: '', crashDay: null, priceJumps: {},
      dailyOrders: 30, dailySales: 38400, adSpend: 2400, adSales: 13500, sessions: 880, stock: 1650 },
    { asin: 'B0OKKER008', basePrice: 11.99, bsr: 96, category: 'Travel Adapters', stars: 4.2, ratings: 64,
      promoStart: 0, coupon: '', deal: '', crashDay: null, priceJumps: {},
      dailyOrders: 10, dailySales: 120, adSpend: 11, adSales: 46, sessions: 330, stock: 400 },
    { asin: 'B0OKKER009', basePrice: 14.99, bsr: 210, category: 'Ladegeräte', stars: 4.3, ratings: 188,
      promoStart: 0, coupon: '', deal: '', crashDay: null, priceJumps: {},
      dailyOrders: 14, dailySales: 210, adSpend: 16, adSales: 70, sessions: 420, stock: 510 },
    { asin: 'B0OKKER010', basePrice: 1680, bsr: 520, category: '電源タップ', stars: 4.4, ratings: 340,
      promoStart: 0, coupon: '', deal: '', crashDay: null, priceJumps: {},
      dailyOrders: 9, dailySales: 15120, adSpend: 900, adSales: 5200, sessions: 300, stock: 380 }
  ];
  const byAsin = {};
  PRODUCTS.forEach(function (p) { byAsin[p.asin] = p; });

  /* 1) products：监控商品档案 */
  state.products = PRODUCTS.map(function (p, i) {
    return {
      id: 'p_' + p.asin, asin: p.asin, sku: p.sku, site: p.site, group: p.category,
      enabled: true, monitored: true,
      titleSnapshot: p.name, name: p.name,
      brand: 'OKKER', shop: p.shop, owner: p.owner,
      createdAt: daysAgoISO(p.launch), lastSuccessAt: mkAt(today, 9),
      lastPrice: p.price, lastStars: profile[i].stars, lastRatings: profile[i].ratings,
      lastBsr: { rank: profile[i].bsr, category: profile[i].category },
      source: '演示数据', note: '演示账号数据，非真实采集'
    };
  });

  /* 2) asinDaily：近 7 天的巡检日度档案（价格、划线价、折扣、券、活动、BSR） */
  state.asinDaily = [];
  const days = [6, 5, 4, 3, 2, 1, 0];
  days.forEach(function (off, di) {
    const day = dayBefore(off);
    PRODUCTS.forEach(function (p, i) {
      const pf = profile[i];
      const isToday = off === 0;
      let price = pf.basePrice;
      if (pf.priceJumps && pf.priceJumps[off] !== undefined) price = pf.priceJumps[off];
      else if (pf.priceJumps && Object.keys(pf.priceJumps).length) { /* 有异动的产品用基准价 */ }
      else {
        /* 没有异动的产品：给 ±1.5% 的日间小波动（促销/汇率微调），让 7 天价格折线不是一条直线 */
        const wobble = 1 + Math.sin((di + i * 2.1)) * 0.015;
        price = Math.round(pf.basePrice * wobble * 100) / 100;
      }
      const hasPromo = (pf.promoStart && off <= pf.promoStart) || false;
      const coupon = (pf.coupon && off <= pf.promoStart && pf.promoStart) ? [pf.coupon] : [];
      const deal = (pf.deal && off <= pf.promoStart) ? pf.deal : '';
      const listPrice = (pf.coupon || pf.deal) ? Math.round(pf.basePrice * 1.35 * 100) / 100 : null;
      const discountPct = listPrice ? Math.round((1 - price / listPrice) * 1000) / 10 : null;
      let bsr = pf.bsr + ((di * 37 + i * 11) % 90) - 40;
      if (isToday && p.asin === 'B0OKKER003') bsr = Math.round(pf.bsr * 2.1);
      const crashed = isToday && pf.crashDay === 0;
      /* 经营数据（销售额/订单量/广告/库存）：按日均值 ± 波动生成，周末略高；
         让「销售额/订单量/ACoS/库存健康度/转化率」这些原本未接入的指标都有演示值 */
      const wave = 1 + ((di % 3) - 1) * 0.12 + (off === 0 ? 0.06 : 0);
      /* 各站点原币 → 人民币（¥）的统一口径：工作台 KPI 都是 ¥ 汇总，不能把 USD/EUR/JPY 直接相加 */
      const FX = { US: 7.2, JP: 0.048, DE: 7.8, UK: 9.1 };
      const fx = FX[p.site] || 7.2;
      const orders = crashed ? 0 : Math.max(0, Math.round(pf.dailyOrders * wave));
      const sales = crashed ? 0 : Math.round(pf.dailySales * fx * wave * 100) / 100;
      const sessions = crashed ? 0 : Math.max(1, Math.round(pf.sessions * wave));
      const adSpend = crashed ? 0 : Math.round(pf.adSpend * fx * wave * 100) / 100;
      const adSales = crashed ? 0 : Math.round(pf.adSales * fx * wave * 100) / 100;
      const cvr = sessions > 0 ? Math.round(orders / sessions * 10000) / 10000 : null;
      const stock = crashed ? pf.stock : Math.max(0, Math.round(pf.stock - (6 - off) * pf.dailyOrders * 0.5));
      const stockDays = pf.dailyOrders > 0 ? Math.round(stock / pf.dailyOrders * 10) / 10 : null;
      state.asinDaily.push({
        id: 'ad_' + p.asin + '_' + day, asin: p.asin, site: p.site, sku: p.sku,
        day: day, at: mkAt(day, 9), title: p.name,
        orders: orders, sales: sales, units: orders, sessions: sessions, cvr: cvr,
        adSpend: adSpend, adSales: adSales, fbaStock: stock, stockDays: stockDays,
        price: crashed ? null : price,
        listPrice: crashed ? null : listPrice,
        discountPct: crashed ? null : discountPct,
        coupon: crashed ? [] : coupon,
        deal: crashed ? '' : deal,
        hasPromo: crashed ? false : hasPromo,
        promoText: crashed ? '' : [deal, coupon.length ? '券 ' + coupon.join('、') : ''].filter(Boolean).join(' · '),
        bsr: crashed ? null : bsr, bsrCategory: pf.category,
        stars: pf.stars, ratings: pf.ratings,
        stock: null, stockNote: 'get_asin_info 不返回库存数量；库存与可售天数需要 FBA 库存报表（SP-API）。',
        toHand: null, toHandNote: '有券时叠加规则未验证，暂不给到手价',
        rankTrend: [{ date: day, rank: crashed ? null : bsr }],
        trendDays: days.map(function (o2) {
          const pj = pf.priceJumps && pf.priceJumps[o2] !== undefined ? pf.priceJumps[o2] : pf.basePrice;
          return { date: dayBefore(o2), price: pj };
        }),
        success: !crashed, errors: crashed ? ['接口返回为空（演示：模拟采集失败）'] : []
      });
    });
  });

  /* 3) inspectRuns：今天一次巡检（工作台 KPI「今日巡检」与巡检页记录） */
  const total = PRODUCTS.length, failN = 1;
  state.inspectRuns = [{
    id: 'run_demo_' + today, at: mkAt(today, 9), trigger: 'auto', triggerLabel: '演示：每日自动巡检',
    actor: '巡检 Agent', total: total, ok: total - failN, fail: failN,
    anomalies: 3, recorded: total, runDays: 7,
    durationSec: 12, file: 'demo',
    items: PRODUCTS.map(function (p, i) {
      const crashed = profile[i].crashDay === 0;
      return { asin: p.asin, site: p.site, ok: !crashed, price: crashed ? null : p.price,
        error: crashed ? '接口返回为空（演示：模拟采集失败）' : '' };
    })
  }];
  state.lastCollectAt = mkAt(today, 9);

  /* 4) salesGoals：本月目标（月度总额 + 每个产品的拆解） */
  const month = today.slice(0, 7);
  const monthTarget = 280000;
  state.salesGoals = [
    { id: 'sg_month_' + month, level: 'month', month: month, site: '', shop: '', amount: monthTarget,
      label: '本月销售目标', note: '演示数据：全部站点合计', createdAt: mkAt(today, 8) }
  ];
  PRODUCTS.forEach(function (p, i) {
    const weights = [0.257, 0.252, 0.072, 0.071, 0.119, 0.049, 0.063, 0.037, 0.056, 0.025];
    state.salesGoals.push({
      id: 'sg_prod_' + p.asin, level: 'product', month: month, site: p.site, shop: p.shop,
      asin: p.asin, label: p.name.slice(0, 30), amount: Math.round(monthTarget * weights[i] / 10) * 10,
      createdAt: mkAt(today, 8)
    });
  });

  /* 5) snapshots：每个产品最近一次采集快照（巡检页「查看 → 基础字段」用） */
  state.snapshots = PRODUCTS.map(function (p, i) {
    const pf = profile[i];
    return {
      id: 'snap_' + p.asin, asin: p.asin, site: p.site, collectedAt: mkAt(today, 9),
      success: pf.crashDay !== 0, source: '演示数据',
      fields: {
        title: { value: p.name, status: 'verified' },
        price: { value: pf.crashDay === 0 ? null : p.price, status: pf.crashDay === 0 ? 'unavailable' : 'verified' },
        memberPrice: { value: null, status: 'empty' },
        coupon: { value: pf.coupon ? [pf.coupon] : [], status: pf.coupon ? 'verified' : 'empty' },
        deal: { value: pf.deal || '', status: pf.deal ? 'verified' : 'empty' },
        bsr: { value: { rank: pf.bsr, category: pf.category }, status: pf.crashDay === 0 ? 'unavailable' : 'verified' },
        stars: { value: pf.stars, status: 'verified' },
        ratings: { value: pf.ratings, status: 'verified' }
      }
    };
  });

  /* 6) asinOwners：我负责的 ASIN 负责人 */
  state.asinOwners = PRODUCTS.map(function (p) { return { asin: p.asin, site: p.site, owner: p.owner }; });

  return {
    products: state.products.length, asinDaily: state.asinDaily.length,
    inspectRuns: state.inspectRuns.length, salesGoals: state.salesGoals.length
  };
}

/* 演示数据集完整重置：把「业务数据类」集合全部清空（保留系统/配置类集合），
 * 再由 seedDemo 重新生成 OKKER 演示数据。这样旧版 Anker / 早期真实操作留下的
 * 竞品、促销计划、备货、Listing 诊断等历史残留都会被清掉，不会混在演示账号里。
 * 保留的集合（不改）：账号与会话、连接中心配置、模型、MCP 工具缓存、系统设置。 */
const SYSTEM_KEEP = [
  'users', 'authSessions', 'settings', 'meta', 'config',
  'mcpServers', 'mcpTools', 'mcpProviders', 'mcpQuotaSnapshots', 'modelInstances',
  'connectorHealthChecks', 'connectorAuditLogs', 'connectorConfigHistory', 'connectorGrants', 'connectorUsageLogs',
  'officeConnections', 'officeMessages', 'officeReportConfigs',
  'agentBindings', 'agentCapabilities', 'agentProfiles', 'agentAutomations', 'agentReports', 'agentSchedules',
  'growthSettings', 'platformCustomers', 'platformCodes', 'homeMetricIds', 'homeTools', 'riskRules'
];
function resetDemoData(state) {
  const keep = {};
  SYSTEM_KEEP.forEach(function (k) { keep[k] = true; });
  let cleared = 0;
  Object.keys(state).forEach(function (k) {
    if (keep[k] === true) return;          /* 系统/配置类不碰 */
    if (Array.isArray(state[k])) { if (state[k].length) cleared++; state[k] = []; }
    else if (state[k] && typeof state[k] === 'object' && k !== 'settings' && k !== 'meta') {
      /* 非数组业务对象（如 kpis）清成空对象 */
      if (!keep[k]) { state[k] = {}; }
    } else { /* 标量业务字段（如 lastCollectAt）在前面按需重置 */ }
  });
  delete state.lastCollectAt;
  delete state.asinChangeBaseline;
  /* store.COLLECTIONS 里那些默认空数组的集合也一并清（它们上面已在 Object.keys(state) 里覆盖） */
  return { cleared: cleared };
}

/* ---------------- 其余主要页面的演示数据 ----------------
 * 演示账号「数据要全」：把导航里每个主要页面（促销计划 / 竞品监控 / 广告优化师 /
 * 选品助手 / Listing 生成 / 关键词监控 / 知识库）都填上 OKKER 的演示数据，
 * 不留给用户一片空白。全部相对「今天」生成，标注在演示数据里。 */
function buildPages(state) {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const mkAt = function (day, h) { return day + 'T' + String(h || 9).padStart(2, '0') + ':12:00.000Z'; };
  const month = today.slice(0, 7);
  const dayOff = function (n) { return new Date(now.getTime() + n * 86400000).toISOString().slice(0, 10); };
  const byAsin = {};
  PRODUCTS.forEach(function (p) { byAsin[p.asin] = p; });

  /* 1) 促销计划 plans / planHistory / mismatches */
  const planDefs = [
    { asin: 'B0OKKER001', site: 'US', sku: 'OK-G65-US', type: 'coupon', originalPrice: 39.99, plannedCoupon: '15% OFF', start: -2, end: 5, status: 'active', note: '新品期 Coupon 拉转化' },
    { asin: 'B0OKKER002', site: 'US', sku: 'OK-P6-US', type: 'deal', originalPrice: 29.99, plannedDealPrice: 26.99, start: -3, end: 2, status: 'active', note: 'Deal 冲 BSR' },
    { asin: 'B0OKKER003', site: 'JP', sku: 'OK-R2-JP', type: 'member', originalPrice: 1980, plannedMemberPrice: 1780, start: -10, end: -3, status: 'active', note: '会员折扣（已规划结束）' },
    { asin: 'B0OKKER004', site: 'DE', sku: 'OK-EU2-DE', type: 'coupon', originalPrice: 16.99, plannedCoupon: '10% OFF', start: 2, end: 12, status: 'planned', note: '下周上线 Coupon' },
    { asin: 'B0OKKER006', site: 'UK', sku: 'OK-M5-UK', type: 'deal', originalPrice: 12.99, plannedDealPrice: 10.99, start: -5, end: -1, status: 'ended', note: '新品上线首波 Deal' }
  ];
  state.plans = planDefs.map(function (p, i) {
    const o = { id: 'plan_okker_' + (i + 1), site: p.site, asins: [p.asin], sku: p.sku, type: p.type,
      originalPrice: p.originalPrice, plannedMemberPrice: p.plannedMemberPrice || null,
      plannedPrice: p.plannedDealPrice || null, plannedDealPrice: p.plannedDealPrice || null,
      plannedCoupon: p.plannedCoupon || '', startDate: dayOff(p.start), endDate: dayOff(p.end),
      status: p.status, note: '演示数据：' + p.note, changeNote: '', createdAt: daysAgoISO(14 + i) + 'T08:00:00.000Z',
      updatedAt: daysAgoISO(5) + 'T08:00:00.000Z', source: 'demo' };
    return o;
  });
  state.planHistory = [];
  state.plans.forEach(function (pl) {
    state.planHistory.push({ id: 'ph_demo_' + pl.id, planId: pl.id, at: pl.createdAt, action: 'create', before: null, after: pl });
  });
  state.mismatches = [{
    id: 'mm_demo_1', asin: 'B0OKKER003', sku: 'OK-R2-JP', title: byAsin['B0OKKER003'].name, site: 'JP',
    planId: 'plan_okker_3', type: 'deal_early_end', typeLabel: '促销活动提前结束', severity: 'low',
    description: '计划已于 ' + dayOff(-3) + ' 结束，最近一次采集仍检测到活动，需确认是否已停止。',
    planned: { start: dayOff(-10), end: dayOff(-3) }, detectedAt: mkAt(today, 9), view: 'monitor'
  }];

  /* 2) 竞品监控 monitorSets：1 个监控组（自家 OKKER vs 2 个竞品）+ 关键词排名 */
  const ownG = byAsin['B0OKKER001'];
  const groupId = 'mg_demo_okker';
  state.monitorGroups = [{
    id: groupId, name: 'OKKER 快充插头 · 核心竞品组', site: 'US', shop: ownG.shop,
    ownAsin: ownG.asin, ownSku: ownG.sku, purpose: '核心竞品组', demo: true, enabled: true,
    notify: { channel: 'feishu', target: '竞品监控群', quiet: '' },
    auto: { enabled: false, freq: 'manual' }, createdAt: daysAgoISO(10) + 'T08:00:00.000Z', updatedAt: mkAt(today, 9)
  }];
  state.monitorGroupCompetitors = [
    { id: 'mgc_demo_1', groupId: groupId, asin: 'B0COMP001', site: 'US', type: '核心竞品', label: '竞品A · 65W充电器', enabled: true, createdAt: mkAt(today, 9) },
    { id: 'mgc_demo_2', groupId: groupId, asin: 'B0COMP002', site: 'US', type: '头部标杆', label: '竞品B · 65W充电器', enabled: true, createdAt: mkAt(today, 9) }
  ];
  const kwDefs = ['gan charger', 'usb c charger', '65w charger'];
  state.monitorGroupKeywords = kwDefs.map(function (t, i) {
    return { id: 'mgk_demo_' + (i + 1), groupId: groupId, term: t, termZh: ['氮化镓充电器', 'USB-C 充电器', '65W 充电器'][i],
      site: 'US', priority: i === 0 ? 'high' : 'mid', createdAt: mkAt(today, 9) };
  });
  state.monitorKeywordRanks = [];
  ['B0OKKER001', 'B0COMP001', 'B0COMP002'].forEach(function (asin, ai) {
    kwDefs.forEach(function (t, ki) {
      [3, 2, 1].forEach(function (d) {
        state.monitorKeywordRanks.push({
          id: 'mkr_demo_' + ai + '_' + ki + '_' + d, groupId: groupId, keywordId: 'mgk_demo_' + (ki + 1),
          term: t, asin: asin, site: 'US', organic: 8 + (ai + 1) * 4 + d * 2 + ki, ad: null,
          rank: 8 + (ai + 1) * 4 + d * 2 + ki, traffic: 100 - d * 10, status: 'top50',
          at: mkAt(dayOff(-d), 9), source: 'demo'
        });
      });
    });
  });
  state.monitorPriceHistory = [];
  PRODUCTS.forEach(function (p, i) {
    [6, 5, 4, 3, 2, 1, 0].forEach(function (d) {
      state.monitorPriceHistory.push({
        id: 'mph_demo_' + p.asin + '_' + d, asin: p.asin, site: p.site, price: p.price,
        currency: p.site === 'JP' ? 'JPY' : (p.site === 'DE' ? 'EUR' : (p.site === 'UK' ? 'GBP' : 'USD')),
        at: mkAt(dayOff(-d), 9), source: 'demo'
      });
    });
  });
  state.monitorSnapshots = [];
  PRODUCTS.forEach(function (p, i) {
    state.monitorSnapshots.push({
      id: 'ms_demo_' + p.asin, asin: p.asin, site: p.site, title: p.name, price: p.price,
      bsr: 100 + i * 120, stars: 4.4, ratings: 100 + i * 40, at: mkAt(today, 9), source: 'demo'
    });
  });

  /* 3) 广告优化师 adsDaily：30 天 × 6 个 ASIN 的日投放数据 */
  state.adsDaily = [];
  state.adsBatches = [{ id: 'batch_demo_1', at: mkAt(today, 9), type: 'product', typeName: '推广商品报告',
    fileName: 'OKKER-广告报表-演示.csv', rows: 180, inserted: 180, overwritten: 0, errorCount: 0, warnCount: 0 }];
  PRODUCTS.forEach(function (p, i) {
    [30, 29, 28, 27, 26, 25, 24, 23, 22, 21, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1].forEach(function (d) {
      const imp = 800 + ((i * 13 + d * 7) % 400);
      const clicks = Math.round(imp * 0.006 + 3);
      const spend = Math.round(clicks * (p.price > 15 ? 0.82 : 0.28) * 100) / 100;
      const orders = Math.max(0, Math.round(clicks * 0.08 + ((i + d) % 3 === 0 ? 1 : 0)));
      const sales = Math.round(orders * p.price * 100) / 100;
      state.adsDaily.push({
        id: 'ad_demo_' + p.asin + '_' + d, dimKey: ['date', p.site, 'camp_demo_' + i, '', '', p.asin, ''].join('|'),
        date: dayOff(-d), campaignId: 'camp_demo_' + i, campaignName: 'OKKER 自动广告 · ' + p.name.slice(0, 16),
        adGroupId: 'ag_demo_' + i, adGroupName: '默认广告组', keyword: '', searchTerm: '',
        matchType: '', asin: p.asin, placement: '', impressions: imp, clicks: clicks, spend: spend,
        sales: sales, orders: orders, totalSales: null, budget: null, bid: null, type: 'product',
        batchId: 'batch_demo_1', importedAt: mkAt(today, 9)
      });
    });
  });

  /* 3b) 广告优化项目 adsProjects：1 个监控中的优化项目（D+1 待检查） */
  const adOwn = byAsin['B0OKKER001'];
  state.adsProjects = [{
    id: 'adp_demo_okker', code: 'AD-DEMO-001', name: adOwn.name + ' · 下调关键词竞价', asin: 'B0OKKER001',
    productName: adOwn.name, type: '下调关键词竞价', status: '监控中',
    createdAt: daysAgoISO(2) + 'T09:00:00.000Z', executedAt: daysAgoISO(2) + 'T09:00:00.000Z', owner: '王磊',
    demo: true,
    baseline: { at: daysAgoISO(2) + 'T09:00:00.000Z',
      metrics: { cpc: 0.46, acos: 0.31, ctr: 0.007, cvr: 0.08, orders: 5, ordersPerDay: 2.5,
        spend: 12.4, spendPerDay: 6.2, sales: 39.99, salesPerDay: 19.99, impressions: 1600, clicks: 11, days: 2 },
      params: { bid: 0.46 }, missing: ['评分', '竞品价', '库存'] },
    tasks: [{ id: 'rec_demo_1', name: '下调关键词竞价', source: '演示数据', before: { cpc: 0.46 },
      after: { cpc: 0.38 }, goal: '降低 CPC，把 ACoS 压到 25% 以下', risk: '曝光可能下降', rollback: '恢复到 0.46',
      monitorDays: [1, 3, 7, 14] }],
    checkpoints: [1, 3, 7, 14].map(function (d, i) {
      return { day: d, dueAt: new Date(Date.now() + d * 86400000).toISOString().slice(0, 10), status: i === 0 ? '待检查' : '待检查', result: null };
    }),
    logs: [{ at: daysAgoISO(2) + 'T09:00:00.000Z', actor: '演示数据', text: '确认执行 1 条优化任务，创建监控项目' }]
  }];

  /* 4) 选品助手 selCandidates：3 个 OKKER 插头品类的选品候选 */
  state.selCandidates = [
    { id: 'cand_okker_1', type: 'product', name: '多国通用旅行转换插头 3 合 1', asin: 'B0OKKER101', parentAsin: '', site: 'US',
      status: '待调研', score: 74.2, grade: 'B', price: 18.99, monthlySales: 1240, growthRate: 34, ratingsCount: 66,
      source: '新品黑马选品（演示）', reason: '旅行复苏带动转换插头需求；月销约 1240 件，评分数少、增长快，适合切入。', note: '', owner: '',
      origin: 'demo', createdAt: daysAgoISO(6) + 'T08:00:00.000Z', updatedAt: daysAgoISO(6) + 'T08:00:00.000Z' },
    { id: 'cand_okker_2', type: 'product', name: '防雷插排 4 位 带 USB-C 快充', asin: 'B0OKKER102', parentAsin: '', site: 'US',
      status: '待决策', score: 81.5, grade: 'A', price: 26.99, monthlySales: 960, growthRate: 22, ratingsCount: 128,
      source: '新品黑马选品（演示）', reason: '带 USB-C 的插排渗透率仍低；价格带 20-30 美元，毛利空间充足。', note: '', owner: '王磊',
      origin: 'demo', createdAt: daysAgoISO(12) + 'T08:00:00.000Z', updatedAt: daysAgoISO(4) + 'T08:00:00.000Z' },
    { id: 'cand_okker_3', type: 'product', name: '儿童安全门 插座防触电保护罩', asin: 'B0OKKER103', parentAsin: '', site: 'JP',
      status: '已立项', score: 86.3, grade: 'A', price: 1280, monthlySales: 2100, growthRate: 18, ratingsCount: 310,
      source: '新品黑马选品（演示）', reason: '日本站安全类目需求稳定；转化高、退货低，已立项进入新品项目。', note: '', owner: '张敏',
      origin: 'demo', createdAt: daysAgoISO(20) + 'T08:00:00.000Z', updatedAt: daysAgoISO(2) + 'T08:00:00.000Z' }
  ];

  /* 4b) 选品项目 spProjects：从选品候选来的权威项目（选品项目页/评估流程） */
  state.spProjects = [
    { id: 'sp_okker_1', candidateId: 'cand_okker_2', name: '防雷插排 4 位 带 USB-C 快充', asin: 'B0OKKER102', site: 'US',
      image: '', status: '已立项',
      fromSelection: { mode: '新品黑马选品（演示）', score: 81.5, grade: 'A', price: 26.99, monthlySales: 960, growthRate: 22,
        ratingsCount: 128, listingDays: 120, reason: '带 USB-C 的插排渗透率仍低；价格带 20-30 美元，毛利空间充足。', origin: 'demo',
        pushedAt: daysAgoISO(12) + 'T09:00:00.000Z' },
      cost: { price: 26.99, purchaseCost: 6.2, firstLegCost: 1.9, fbaFee: 4.6, commissionRate: 0.15, adCostPerUnit: 1.2,
        returnRate: 0.03, lossRate: 0.02, moq: 500, budget: 60000, keywordDifficulty: 38, fit: 82 },
      profit: null, risks: null, decision: null, verdict: 'go',
      note: '已立项进入新品项目', owner: '王磊',
      createdAt: daysAgoISO(12) + 'T09:00:00.000Z', updatedAt: daysAgoISO(4) + 'T09:00:00.000Z',
      logs: [{ at: daysAgoISO(12) + 'T09:00:00.000Z', actor: '选品助手', text: '从选品助手推送（初筛 81.5 分，来源：新品黑马选品（演示））' }] },
    { id: 'sp_okker_2', candidateId: 'cand_okker_1', name: '多国通用旅行转换插头 3 合 1', asin: 'B0OKKER101', site: 'US',
      image: '', status: '待决策',
      fromSelection: { mode: '新品黑马选品（演示）', score: 74.2, grade: 'B', price: 18.99, monthlySales: 1240, growthRate: 34,
        ratingsCount: 66, listingDays: 96, reason: '旅行复苏带动转换插头需求；月销约 1240 件，评分数少、增长快，适合切入。', origin: 'demo',
        pushedAt: daysAgoISO(6) + 'T09:00:00.000Z' },
      cost: { price: 18.99, purchaseCost: 4.3, firstLegCost: 1.3, fbaFee: 3.2, commissionRate: 0.15, adCostPerUnit: 0.9,
        returnRate: 0.03, lossRate: 0.02, moq: 300, budget: 40000, keywordDifficulty: 42, fit: 78 },
      profit: null, risks: null, decision: null, verdict: null,
      note: '', owner: '',
      createdAt: daysAgoISO(6) + 'T09:00:00.000Z', updatedAt: daysAgoISO(6) + 'T09:00:00.000Z',
      logs: [{ at: daysAgoISO(6) + 'T09:00:00.000Z', actor: '选品助手', text: '从选品助手推送（初筛 74.2 分，来源：新品黑马选品（演示））' }] }
  ];

  /* 4c) 数据中心 res：产品库 products2 + 导入记录 + 业务报表 */
  state.products2 = PRODUCTS.map(function (p, i) {
    return { id: 'prd_demo_' + p.asin, name: p.name, brand: 'OKKER', group: p.category, model: p.sku, site: p.site,
      store: p.shop, parentAsin: '', asin: p.asin.toUpperCase(), sku: p.sku, attributes: '', specs: '',
      price: p.price, bsr: 100 + i * 120, rating: 4.4, reviews: 100 + i * 40, owner: p.owner, image: '',
      source: '演示数据', createdAt: daysAgoISO(30 - i * 3) + 'T08:00:00.000Z', updatedAt: mkAt(today, 9) };
  });
  state.dataImports = [{ id: 'imp_demo_1', at: mkAt(today, 9), source: '演示数据', kind: 'products',
    fileName: 'OKKER 产品主数据.xlsx', rows: 6, ok: 6, fail: 0, note: '演示数据导入' }];
  state.businessReports = [{ id: 'br_demo_1', at: mkAt(today, 9), kind: '业务报告', period: month + ' 部分',
    fileName: 'OKKER 业务报告-演示.csv', rows: 180, note: '演示数据' }];

  /* 5) Listing 生成 listingGenProjects：1 个已经在文案阶段的 OKKER 项目 */
  state.listingGenProjects = [{
    id: 'lgp_demo_okker', name: 'OKKER 65W 氮化镓快充插头 · Listing 生成', productId: null, sites: ['US'],
    contentKinds: ['title', 'bullets', 'description', 'searchTerms'], stage: 'copy', stageStatus: 'draft',
    confirmed: { fact: true, points: true, copy: false, images: false, aplus: false, audit: false },
    version: 1, createdAt: daysAgoISO(9) + 'T09:00:00.000Z', updatedAt: mkAt(today, 9), demo: true
  }];
  state.listingGenFacts = [{
    id: 'fact_demo_okker', projectId: 'lgp_demo_okker', data: {
      name: 'OKKER 65W 氮化镓快充插头 3 口 USB-C', brand: 'OKKER', material: 'PC 阻燃外壳',
      dimensions: '5.4 × 5.2 × 3.0 cm', color: '黑色', scene: '手机/平板/笔记本桌面快充',
      keywords: 'gan charger, usb c charger, 65w charger', description: '65W 氮化镓三口快充插头，USB-C ×2 + USB-A ×1'
    }, updatedAt: mkAt(today, 9)
  }];
  state.listingGenCopies = [{
    id: 'copy_demo_okker', projectId: 'lgp_demo_okker', site: 'US',
    contents: {
      title: 'OKKER 65W USB C Charger, 3-Port GaN Fast Charging Plug for iPhone, MacBook, iPad, Compact Travel Wall Charger',
      bullets: ['【65W GAN FAST CHARGING】Charge a laptop or phone at full speed in one plug.',
        '【3 PORTS】2 USB-C + 1 USB-A charge three devices at once.',
        '【COMPACT & TRAVEL READY】Folds down to fit in any pocket or bag.',
        '【SAFE & RELIABLE】Built-in protection against overcharge and short circuit.',
        '【WIDE COMPATIBILITY】Works with iPhone, Samsung, MacBook, iPad and more.'],
      description: 'OKKER 65W GaN charger with 3 ports for desktop and travel use.',
      searchTerms: 'gan charger usbc wall plug fast charging'
    }, updatedAt: mkAt(today, 9)
  }];

  /* 6) 关键词监控 kwProducts / kwKeywords / kwRankHistory / kwRuns */
  const kwpId = 'kwp_demo_okker';
  state.kwProducts = [{ id: kwpId, name: 'OKKER 65W 氮化镓快充插头', asin: 'B0OKKER001', parentAsin: '', site: 'US',
    shop: 'OKKER 官方店', group: '重点产品', image: '', sku: 'OK-G65-US', price: 39.99, marginRate: 0.38,
    targetAcos: 0.2, targetCpc: 0.35, order: 1, enabled: true, createdAt: daysAgoISO(10) + 'T08:00:00.000Z', lastCollectAt: mkAt(today, 9) }];
  state.kwKeywords = ['gan charger', 'usb c charger', '65w charger'].map(function (t, i) {
    return { id: 'kw_demo_' + (i + 1), productId: kwpId, asin: 'B0OKKER001', site: 'US', shop: 'OKKER 官方店',
      keyword: t, norm: t, keywordZh: ['氮化镓充电器', 'USB-C 充电器', '65W 充电器'][i], category: 'core',
      importance: 'high', searchVolume: 12000 - i * 2000, searchVolumeSource: 'demo', targetRank: 10,
      targetAdPos: '', targetCpc: 0.35, targetAcos: 0.2, createdAt: mkAt(today, 9) };
  });
  state.kwRankHistory = [];
  ['gan charger', 'usb c charger', '65w charger'].forEach(function (t, ki) {
    [3, 2, 1].forEach(function (d) {
      const day = dayOff(-d);
      /* date 必填：keywordView 用 new Date(latest.date) 算 7/30 天前排名，缺了会 RangeError */
      state.kwRankHistory.push({ id: 'kwrh_demo_' + ki + '_' + d, keywordId: 'kw_demo_' + (ki + 1), term: t,
        asin: 'B0OKKER001', site: 'US', date: day, kind: 'daily', organic: 12 + ki * 5 + d * 2, ad: null,
        at: mkAt(day, 9), collectedAt: mkAt(day, 9), source: 'demo' });
    });
  });
  state.kwRuns = [{ id: 'kwrun_demo_1', at: mkAt(today, 9), type: 'collect', count: 3, ok: 3, fail: 0, note: '演示数据' }];

  /* 7) 知识库 kbFolders / kbDocs：给文档中心一些内容（kbDocuments 老集合也保留） */
  state.kbFolders = [{ id: 'kbf_demo_1', name: 'OKKER 产品资料', parentId: '', kind: 'custom', productAsin: null,
    site: null, description: 'OKKER 插头/插排产品参数与卖点资料', auto: false, createdAt: daysAgoISO(20) + 'T08:00:00.000Z' }];
  state.kbDocs = PRODUCTS.slice(0, 4).map(function (p, i) {
    return { id: 'kbd_demo_' + (i + 1), folderId: 'kbf_demo_1', name: p.name + ' - 产品参数表.pdf',
      size: 1024 * (240 + i * 60), createdAt: daysAgoISO(20 - i * 3) + 'T08:00:00.000Z', source: 'manual', status: 'indexed' };
  });

  return { plans: state.plans.length, monitorGroups: state.monitorGroups.length,
    adsDaily: state.adsDaily.length, selCandidates: state.selCandidates.length,
    listingGenProjects: state.listingGenProjects.length, kwProducts: state.kwProducts.length,
    kbDocs: state.kbDocs.length };
}

/* seedDemo 会写入的全部集合（演示数据专属）。演示空间隔离后的旧版清理只清这些集合，
 * 不会碰用户/会话/模型配置等系统集合。 */
const DEMO_COLLECTIONS = ['adsBatches', 'adsDaily', 'adsProjects', 'agentArtifacts', 'asinDaily', 'asinOwners',
  'businessReports', 'dataImports', 'inspectRuns', 'kbDocs', 'kbDocuments', 'kbFolders', 'kwKeywords',
  'kwProducts', 'kwRankHistory', 'kwRuns', 'launchProjects2', 'listingGenCopies', 'listingGenFacts',
  'listingGenProjects', 'mismatches', 'monitorGroupCompetitors', 'monitorGroupKeywords', 'monitorGroups',
  'monitorKeywordRanks', 'monitorPriceHistory', 'monitorSnapshots', 'planHistory', 'plans', 'products',
  'products2', 'promoProducts', 'salesGoals', 'selCandidates', 'snapshots', 'spProjects',
  /* demo-activity 补齐的活动数据集合（仅演示种子会写的业务集合；automations / officeMessages /
     agentTasks / appCenterRuns / connectorUsageLogs 等通用集合不列入，避免旧版清理误伤真实数据） */
  'adsKnowledge', 'adsRecs', 'adsReviews', 'kwAdsHistory', 'kwAgentLogs', 'kwAlerts',
  'kwListingCoverage', 'kwOps', 'kwReviews', 'kwTodos', 'monitorEvents', 'monitorImpact',
  'monitorListingSnapshots', 'monitorNotifications', 'monitorPromotionHistory', 'monitorRules', 'monitorRuns'];

function seedDemo(state) {
  resetDemoData(state);
  state.launchProjects2 = buildProjects();
  state.promoProducts = buildPromos();

  /* 知识库/资料：给数据中心一些真实感 */
  state.kbDocuments = PRODUCTS.slice(0, 4).map(function (p, i) {
    return {
      id: U.id('kbd'), name: p.name + ' - 产品参数表.pdf',
      folderName: '产品资料', size: 1024 * (240 + i * 60),
      createdAt: daysAgoISO(30 - i * 5), updatedAt: daysAgoISO(20 - i * 3),
      source: 'manual', status: 'indexed'
    };
  }).concat(KEYWORDS.slice(0, 3).map(function (k, i) {
    return {
      id: U.id('kbd'), name: k + ' 关键词调研报告.xlsx',
      folderName: '关键词与竞品', size: 1024 * (88 + i * 30),
      createdAt: daysAgoISO(18 - i * 4), updatedAt: daysAgoISO(10 - i * 2),
      source: 'agent', status: 'indexed'
    };
  }));

  state.agentArtifacts = PRODUCTS.slice(0, 3).map(function (p, i) {
    return {
      id: U.id('art'), title: p.name + ' ' + siteNameOf(p.site) + ' Listing 文案 v' + (i + 1),
      module: 'listing', createdAt: daysAgoISO(12 - i * 3)
    };
  });

  const wb = buildWorkbench(state);
  const pg = buildPages(state);
  return { projects: state.launchProjects2.length, promos: state.promoProducts.length,
    products: wb.products, asinDaily: wb.asinDaily, inspectRuns: wb.inspectRuns, salesGoals: wb.salesGoals,
    pages: pg };
}

module.exports = { seedDemo, buildWorkbench, buildPages, PRODUCTS, KEYWORDS, DEMO_COLLECTIONS };
