/* 选品助手 · 对外接口
 *
 * 六页签：商机发现 / 候选产品池 / 市场调研 / 产品对比 / 选品决策 / 选品策略
 * 计算全部委托 selection-core，数据来源标记 source / calc / ai / missing。
 *
 * 重要原则（用户文档第十五节）：
 *   1) 控制调用费用：分层筛选 500 → 100 → 30 → 10 → 3，每层都记录数量
 *   2) 不让模型编数据：模型只写解释，不产出数字
 *   3) 连接器异常要能降级：接口失败时标缺失，不阻塞整页
 */
'use strict';
const core = require('./selection-core');
const store = require('./store');
const U = require('./util');
const ss = require('./sellersprite');

function arr(x) { return Array.isArray(x) ? x : []; }
function num(x, d) { const n = Number(x); return isFinite(n) ? n : (d === undefined ? 0 : d); }

const COLL = {
  candidates: 'selCandidates',
  tasks: 'selTasks',
  strategies: 'selStrategies',
  profiles: 'selProfiles',
  comparisons: 'selComparisons',
  decisions: 'selDecisions',
  monitors: 'selMonitors',
  logs: 'selToolLogs'
};

/* ================= 商机概览 ================= */
function overview() {
  const s = store.load();
  const cands = arr(s[COLL.candidates]);
  const tasks = arr(s[COLL.tasks]);
  const today = new Date().toISOString().slice(0, 10);

  const todayNew = tasks.filter(function (t) { return String(t.createdAt || '').slice(0, 10) === today; })
    .reduce(function (a, t) { return a + num(t.resultCount); }, 0);
  const highPot = cands.filter(function (c) { return num(c.score) >= 80; }).length;
  const pending = cands.filter(function (c) { return (c.status || '待调研') === '待调研'; }).length;
  const marketOpp = cands.filter(function (c) { return c.type === 'market'; }).length;
  const running = tasks.filter(function (t) { return t.status === 'running'; }).length;

  return {
    ok: true,
    kpis: [
      { key: 'new', label: '今日新增商机', value: todayNew, tone: '' },
      { key: 'high', label: '高潜力产品', value: highPot, tone: 'green' },
      { key: 'pending', label: '待调研产品', value: pending, tone: 'orange' },
      { key: 'market', label: '市场机会', value: marketOpp, tone: 'purple' },
      { key: 'running', label: '运行中任务', value: running, tone: 'blue' }
    ],
    modes: core.MODES,
    /* 数据源状态：没配 Key 时首页就要提示，别等用户点运行才发现 */
    sources: (function () {
      const st = ss.status();
      return [
        { key: 'sellersprite', name: '卖家精灵 API', ready: st.api.ready,
          note: st.api.ready ? '已配置' : '未配置（可先用演示数据或导入报表）' },
        { key: 'xiyou', name: '西柚 MCP', ready: true, note: '复用现有连接器' },
        { key: 'llm', name: '大模型', ready: (function () {
          try { return require('./llm').textConfigured(); } catch (e) { return false; }
        })(), note: '用于需求理解与推荐理由' },
        { key: 'file', name: 'Excel / CSV 导入', ready: true, note: '无需配置' }
      ];
    })(),
    recentTasks: tasks.slice(0, 5),
    candidates: cands.slice(0, 20)
  };
}

/* ================= 运行选品任务 =================
 * 这是首页最核心的接口。
 * 流程按用户文档第八节：获取 → 硬性筛选 → 去重 → 评分 → 排序 → 输出
 * 每一步都记 steps，前端「AI 执行进度」直接展开看。
 */
async function runTask(p) {
  p = p || {};
  const modeKey = p.mode || 'newProduct';
  const mode = core.modeByKey(modeKey);
  if (!mode) return { ok: false, error: '未知选品模式：' + modeKey };

  const now = new Date().toISOString();
  const taskId = U.id('sel');
  const task = {
    id: taskId, mode: modeKey, modeName: mode.name,
    marketplace: p.marketplace || 'JP',
    filters: p.filters || {},
    status: 'running', createdAt: now, steps: [], resultCount: 0
  };

  const steps = [];
  const step = function (key, name, fn) {
    const t0 = Date.now();
    let r;
    try { r = fn(); } catch (e) { r = { ok: false, error: e.message }; }
    steps.push({
      key: key, name: name,
      ok: r.ok !== false,
      ms: Date.now() - t0,
      count: r.count === undefined ? null : r.count,
      source: r.source || null,
      error: r.error || null,
      note: r.note || null
    });
    return r;
  };

  /* ① 解析需求 */
  step('parse', '解析选品需求', function () {
    return { ok: true, note: mode.name + '｜' + (p.marketplace || 'JP') + '｜' + Object.keys(p.filters || {}).length + ' 个条件' };
  });

  /* ② 检查数据连接 */
  const srcCheck = step('conn', '检查数据连接', function () {
    const st = ss.status();
    return {
      ok: true,
      note: st.api.ready ? '卖家精灵 API 已连接' : '卖家精灵未配置，使用演示数据（结果将标注为演示）',
      source: st.api.ready ? 'sellersprite_api' : 'demo'
    };
  });

  /* ③ 获取候选（真实 API 或演示数据） */
  let raw = [];
  let dataSource = 'demo';
  const fetchRes = await (async function () {
    const t0 = Date.now();
    if (srcCheck.source === 'sellersprite_api') {
      const r = await ss.call('product_research', Object.assign({
        marketplace: p.marketplace || 'JP', page: 1, size: 100
      }, p.filters || {}));
      if (r.ok && arr(r.rows).length) {
        raw = r.rows.map(normalizeSsProduct);
        dataSource = 'sellersprite_api';
        return { ok: true, count: raw.length, ms: Date.now() - t0, source: 'sellersprite_api' };
      }
      return { ok: false, count: 0, ms: Date.now() - t0, error: r.error || '接口未返回数据',
        note: '已降级为演示数据' };
    }
    raw = demoProducts(p);
    return { ok: true, count: raw.length, ms: Date.now() - t0, source: 'demo',
      note: '演示数据（未配置数据源）' };
  })();
  steps.push({ key: 'fetch', name: '调用数据接口', ok: fetchRes.ok, ms: fetchRes.ms,
    count: fetchRes.count, source: fetchRes.source, error: fetchRes.error || null, note: fetchRes.note || null });

  /* 数据源为用户演示时，整条结果要标注出来，不能让人当成真实市场数据 */
  if (!fetchRes.ok) {
    raw = demoProducts(p);
    dataSource = 'demo';
  }

  /* ④ 清洗与去重（父子体） */
  const dedupe = step('dedupe', '数据清洗与去重', function () {
    const d = core.dedupeVariants(raw);
    raw = d.rows;
    return { ok: true, count: d.kept, note: '合并 ' + d.removed + ' 个同父体变体' };
  });

  /* ⑤ 硬性筛选
     注意：空条件绝不能变成 0 混进过滤条件。
     曾经把 num(f.maxRatingsCount, undefined) 传进去，而 num 的默认值参数收到
     undefined 会回落到 0，于是 maxRatingsCount=0 把所有有评分的产品全筛掉了
     —— 表现为"没填任何条件却筛掉全部"。这里改成"有值才加"。 */
  const filtered = step('filter', '硬性条件筛选', function () {
    const f = p.filters || {};
    const f2 = {};
    const put = function (key, v) {
      if (v === undefined || v === null || v === '') return;
      const n = Number(v);
      if (isFinite(n)) f2[key] = n;
    };
    put('minPrice', f.minPrice);
    put('maxPrice', f.maxPrice);
    put('minMonthlySales', f.minMonthlySales);
    put('maxRatingsCount', f.maxRatingsCount);
    put('minRating', f.minRating);
    put('minGrowthRate', f.minGrowthRate);
    if (Array.isArray(f.listingDaysRange)) {
      put('minListingDays', f.listingDaysRange[0]);
      put('maxListingDays', f.listingDaysRange[1]);
    } else {
      put('maxListingDays', f.maxListingDays);
    }
    if (arr(f.excludeBrands).length) f2.excludeBrands = arr(f.excludeBrands);

    const r = core.hardFilter(raw, f2);
    raw = r.rows;
    const condN = Object.keys(f2).length;
    return {
      ok: true, count: r.rows.length,
      /* 筛到 0 时要能解释清楚：是条件太严还是数据不够 */
      note: condN === 0
        ? ('未设置筛选条件，全部保留（' + r.rows.length + ' 个）')
        : ('按 ' + condN + ' 个条件筛掉 ' + r.droppedCount + ' 个' +
           (r.rows.length === 0 ? '，条件可能过严，建议放宽' : ''))
    };
  });

  /* ⑥ 评分 */
  step('score', '计算选品评分', function () {
    raw = raw.map(function (prod) {
      const sc = prod.type === 'market' ? core.scoreMarket(prod) : core.scoreProduct(prod);
      return Object.assign({}, prod, {
        score: sc.score, grade: sc.grade, completeness: sc.completeness,
        scoreDetail: sc, scoreCaveat: sc.caveat
      });
    });
    return { ok: true, count: raw.length };
  });

  /* ⑦ 排序（高分在前；分数相同按月销） */
  step('sort', '排序并截取', function () {
    raw.sort(function (a, b) {
      const d = num(b.score) - num(a.score);
      return d !== 0 ? d : (num(b.monthlySales) - num(a.monthlySales));
    });
    const limit = num(p.limit, 10);
    raw = raw.slice(0, limit);
    return { ok: true, count: raw.length, note: '保留前 ' + limit + ' 个' };
  });

  /* ⑧ 生成推荐理由（规则生成，不编数字） */
  step('reason', '生成推荐理由', function () {
    raw = raw.map(function (prod) {
      prod.reason = buildReason(prod, mode);
      prod.origin = dataSource === 'demo' ? 'demo' : 'source';
      return prod;
    });
    return { ok: true, count: raw.length };
  });

  task.status = 'done';
  task.finishedAt = new Date().toISOString();
  task.steps = steps;
  task.resultCount = raw.length;
  task.dataSource = dataSource;
  task.results = raw;
  task.funnel = steps.filter(function (x) { return x.count !== null; })
    .map(function (x) { return { name: x.name, count: x.count }; });

  const s = store.load();
  s[COLL.tasks] = arr(s[COLL.tasks]);
  s[COLL.tasks].unshift(Object.assign({}, task, { results: raw.slice(0, 50) }));
  s[COLL.tasks] = s[COLL.tasks].slice(0, 60);
  store.save(s);

  return { ok: true, task: task, results: raw, dataSource: dataSource };
}

/* 把卖家精灵返回的产品字段映射成内部结构（字段名可能有差异，做容错） */
function normalizeSsProduct(x) {
  const g = function () {
    for (let i = 0; i < arguments.length; i++) {
      const v = x[arguments[i]];
      if (v !== undefined && v !== null && v !== '') return v;
    }
    return null;
  };
  return {
    asin: g('asin', 'ASIN'),
    parentAsin: g('parentAsin', 'parent_asin'),
    name: g('title', 'productTitle', 'name'),
    brand: g('brand', 'brandName'),
    image: g('image', 'imageUrl'),
    price: num(g('price', 'buyBoxPrice'), null),
    currency: g('currency') || 'JPY',
    monthlySales: num(g('monthlySales', 'sales', 'units'), null),
    ratingsCount: num(g('ratingsCount', 'reviews', 'ratingCount'), null),
    rating: num(g('rating', 'stars'), null),
    listingDays: num(g('listingDays', 'availableDays'), null),
    growthRate: num(g('growthRate'), null),
    category: g('category', 'nodeLabel'),
    bsr: num(g('bsr', 'rank'), null),
    type: 'product'
  };
}

/* 规则生成推荐理由：只说数据里有的，不推测原因 */
function buildReason(prod, mode) {
  const bits = [];
  if (num(prod.monthlySales) > 0) bits.push('月销约 ' + Math.round(prod.monthlySales) + ' 件');
  if (num(prod.growthRate) !== null && prod.growthRate !== null) bits.push('增长 ' + prod.growthRate + '%');
  if (num(prod.ratingsCount) !== null && prod.ratingsCount !== null) bits.push('评分数 ' + prod.ratingsCount + ' 条');
  if (num(prod.listingDays) !== null && prod.listingDays !== null) bits.push('上架 ' + prod.listingDays + ' 天');
  if (num(prod.price) !== null && prod.price !== null) bits.push('售价 ' + prod.price);
  if (!bits.length) return '数据不足，无法给出推荐理由';
  return mode.name + '：' + bits.join('，') + '。';
}

/* 演示数据：只在未配置真实数据源时使用，且整条结果都会标注"演示" */
function demoProducts(p) {
  const mk = function (asin, name, price, sales, ratings, days, growth, rating, parent) {
    return {
      asin: asin, parentAsin: parent || asin, name: name, brand: 'DemoBrand',
      price: price, currency: 'JPY', monthlySales: sales, ratingsCount: ratings,
      rating: rating, listingDays: days, growthRate: growth, type: 'product',
      category: '摄影器材', image: ''
    };
  };
  return [
    mk('B0DEMO001', '磁吸补光灯 手机摄影用', 3980, 1280, 86, 98, 38, 4.3),
    mk('B0DEMO002', '手机摄影手柄 蓝牙快门', 5980, 860, 65, 120, 32, 4.1),
    mk('B0DEMO003', '麦克风收纳盒 防震硬壳', 3280, 620, 48, 96, 28, 4.5),
    mk('B0DEMO004', '无线麦克风 防风毛套套装', 4580, 1450, 210, 420, 15, 4.2),
    mk('B0DEMO005', '桌面三脚架 铝合金便携', 2680, 380, 32, 76, 45, 4.0),
    mk('B0DEMO006', '领夹麦克风 Type-C 直连', 4980, 920, 118, 240, 22, 4.4),
    mk('B0DEMO007', '摄影补光灯 双色温口袋款', 3680, 540, 78, 150, 12, 3.9),
    mk('B0DEMO008', '手机麦克风 直播专用', 6980, 1100, 320, 600, 8, 4.6),
    mk('B0DEMO009', '防震麦克风支架 桌面夹', 1980, 260, 24, 60, 52, 4.1),
    mk('B0DEMO010', '便携摄影灯 磁吸可调色', 4280, 730, 92, 110, 31, 4.3),
    /* 同一父体的两个变体，用来验证去重 */
    mk('B0DEMO011', '无线麦克风 单麦版', 4280, 400, 60, 100, 20, 4.2, 'B0DEMOPARENT'),
    mk('B0DEMO012', '无线麦克风 双麦版', 5280, 520, 70, 100, 25, 4.3, 'B0DEMOPARENT'),
    /* 不满足常见条件，会被筛掉 */
    mk('B0DEMO013', '老款补光灯 清仓', 1280, 90, 890, 900, -35, 3.5)
  ];
}

/* ================= 候选产品池 ================= */
const CAND_STATUS = ['待调研', '调研中', '待决策', '持续观察', '已立项', '已淘汰'];
const CAND_TYPES = [
  { key: 'product', label: '产品型', desc: '某个具体 ASIN' },
  { key: 'market', label: '市场型', desc: '某细分市场' },
  { key: 'keyword', label: '关键词型', desc: '某需求关键词' },
  { key: 'demand', label: '需求型', desc: '消费者某痛点' },
  { key: 'supply', label: '供应链型', desc: '工厂某型号' }
];

function candidates(p) {
  const s = store.load();
  let rows = arr(s[COLL.candidates]);
  if (p && p.status && p.status !== '全部') rows = rows.filter(function (x) { return x.status === p.status; });
  if (p && p.type) rows = rows.filter(function (x) { return x.type === p.type; });
  if (p && p.q) {
    const q = String(p.q).toLowerCase();
    rows = rows.filter(function (x) {
      return [x.name, x.asin, x.note].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  const counts = { 全部: arr(s[COLL.candidates]).length };
  CAND_STATUS.forEach(function (k) {
    counts[k] = arr(s[COLL.candidates]).filter(function (x) { return x.status === k; }).length;
  });
  return { ok: true, rows: rows, counts: counts, statuses: CAND_STATUS, types: CAND_TYPES };
}

function saveCandidate(p) {
  p = p || {};
  const list = arr(p.items);
  if (!list.length) return { ok: false, error: '没有要加入的产品' };
  const s = store.load();
  const now = new Date().toISOString();
  const existing = arr(s[COLL.candidates]);
  const added = [];
  const skipped = [];
  list.forEach(function (x) {
    /* 同一 ASIN / 同一名称不重复加入 */
    const dup = existing.find(function (e) {
      return (x.asin && e.asin === x.asin) || (!x.asin && e.name === x.name);
    });
    if (dup) { skipped.push(dup.name); return; }
    const row = {
      id: U.id('cand'),
      type: x.type || 'product',
      name: x.name || x.asin || '未命名',
      asin: x.asin || '', parentAsin: x.parentAsin || '',
      site: x.site || x.marketplace || '',
      status: x.status || '待调研',
      score: x.score === undefined ? null : x.score,
      grade: x.grade || null,
      price: x.price === undefined ? null : x.price,
      monthlySales: x.monthlySales === undefined ? null : x.monthlySales,
      growthRate: x.growthRate === undefined ? null : x.growthRate,
      ratingsCount: x.ratingsCount === undefined ? null : x.ratingsCount,
      source: x.source || '商机发现',
      reason: x.reason || '',
      note: x.note || '',
      owner: x.owner || '',
      origin: x.origin || 'source',
      createdAt: now, updatedAt: now,
      logs: [{ at: now, actor: '我', text: '加入候选池（来源：' + (x.source || '商机发现') + '）' }]
    };
    existing.unshift(row);
    added.push(row);
  });
  s[COLL.candidates] = existing;
  store.save(s);
  return { ok: true, added: added.length, skipped: skipped.length, skippedNames: skipped, rows: added };
}

function updateCandidate(p) {
  p = p || {};
  const s = store.load();
  const list = arr(s[COLL.candidates]);
  const row = list.find(function (x) { return x.id === p.id; });
  if (!row) return { ok: false, error: '候选项不存在' };
  const now = new Date().toISOString();
  const changes = [];
  ['status', 'note', 'owner'].forEach(function (k) {
    if (p[k] !== undefined && p[k] !== row[k]) {
      if (k === 'status') changes.push('状态 ' + row.status + ' → ' + p[k]);
      else changes.push({ note: '备注', owner: '负责人' }[k] + '已更新');
      row[k] = p[k];
    }
  });
  row.updatedAt = now;
  row.logs = arr(row.logs);
  if (changes.length) row.logs.push({ at: now, actor: '我', text: changes.join('；') });
  store.save(s);
  return { ok: true, row: row };
}

/* ================= 任务与策略 ================= */
function taskList() {
  const s = store.load();
  return { ok: true, tasks: arr(s[COLL.tasks]).slice(0, 30) };
}

function taskGet(p) {
  const s = store.load();
  const t = arr(s[COLL.tasks]).find(function (x) { return x.id === (p && p.id); });
  if (!t) return { ok: false, error: '任务不存在' };
  return { ok: true, task: t };
}

/* 一键准备演示候选（只在候选池为空时用，避免污染真实数据）
   目的：让用户第一次进来就能看到调研/对比/决策长什么样，而不是四个空页。 */
function seedCandidates() {
  const s = store.load();
  if (arr(s[COLL.candidates]).length) {
    return { ok: true, skipped: true, message: '候选池已有数据，未重复写入',
      count: arr(s[COLL.candidates]).length };
  }
  const demo = demoProducts({});
  const picked = demo.filter(function (x) {
    return ['B0DEMO001', 'B0DEMO002', 'B0DEMO003'].indexOf(x.asin) >= 0;
  }).map(function (x) {
    const sc = core.scoreProduct(x);
    return {
      type: 'product', name: x.name, asin: x.asin, site: 'JP',
      score: sc.score, grade: sc.grade, price: x.price,
      monthlySales: x.monthlySales, growthRate: x.growthRate, ratingsCount: x.ratingsCount,
      listingDays: x.listingDays, rating: x.rating,
      reason: buildReason(x, core.modeByKey('newProduct')),
      source: '新品黑马选品（演示）', origin: 'demo'
    };
  });
  const r = saveCandidate({ items: picked });
  return { ok: true, added: r.added, message: '已准备 ' + r.added + ' 个演示候选' };
}

module.exports = {
  COLL, CAND_STATUS, CAND_TYPES, seedCandidates,
  overview, runTask, candidates, saveCandidate, updateCandidate, taskList, taskGet,
  demoProducts, buildReason
};
