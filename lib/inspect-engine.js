/* 我的 ASIN 巡检 · 执行引擎
 *
 * 解决的问题（都是用户在真实使用里踩到的）：
 *   1) 点「立刻巡检」没有任何进度反馈，几十个 ASIN 采集要等很久，只能干瞪眼
 *   2) 定时巡检发给飞书的内容，工作台上看不到 —— 两边数据源不同步
 *   3) 只能看到一个「当前值」，看不到某个 ASIN 的历史：价格怎么走的、哪天做的活动、
 *      折扣多少、券多少、排名怎么变、库存什么时候紧张
 *   4) 巡检只能看「最近」，没法定位到具体某一天
 *
 * 做法：
 *   - 巡检拆成 start → 逐条 step → finish 三段，进度落在 inspectJobs 里，
 *     前端轮询就能显示真实进度（第几个 / 共几个 / 当前 ASIN / 成功失败数）
 *   - 每条采集完立刻写入 asinDaily（按 ASIN + 站点 + 天 唯一，同日覆盖），
 *     这份数据同时被「工作台」「巡检页」「按日回看」「折线图」共用。
 *     所以「发给飞书」和「记到工作台」天然是同一份数据，不会再对不上。
 *   - 排名/库存等字段数据源没给就记 null + 原因，不估、不填 0。
 */
'use strict';
const store = require('./store');
const U = require('./util');
const mcp = require('./mcp');
const core = require('./core');

const RANK_TREND_TOOL = 'get_asin_bsr_trends';

function arr(x) { return Array.isArray(x) ? x : []; }
function num(x) {
  if (x === null || x === undefined || x === '') return null;
  const n = Number(x);
  return isNaN(n) ? null : n;
}
function dayOf(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso).slice(0, 10);
  const p = function (n) { return n < 10 ? '0' + n : String(n); };
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
function todayDay() { return dayOf(U.now()); }

/* 一天前 / 往前 N 天 */
function shiftDay(day, n) {
  const d = new Date(String(day).slice(0, 10) + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return dayOf(d);
}

/* ---------------- 目标集合 ---------------- */
function targetsOf(s, p) {
  p = p || {};
  const requested = Array.isArray(p.targets) && p.targets.length ? p.targets : null;
  return arr(s.products).filter(function (x) {
    if (requested) return requested.some(function (t) { return t.asin === x.asin && t.site === x.site; });
    if (p.asin && x.asin !== p.asin) return false;
    if (p.site && x.site !== p.site) return false;
    return true;
  });
}

/* ---------------- 从一次采集结果抽出「日度档案」 ----------------
 * 只放真实取到的值；取不到的字段写 null，并在 missing 里说明缺什么。
 * 下游（折线 / 工作台 / 飞书卡片）都用同一个结构，避免各算一遍口径不一。 */
function buildDaily(prod, r, at) {
  const basic = r.basic || {};
  const val = function (f) {
    if (!f) return null;
    if (f.status !== 'verified' && f.status !== 'empty') return null;
    return f.value === undefined ? null : f.value;
  };
  const price = num(val(basic.price));
  const member = num(val(r.priceFields && r.priceFields.memberPrice));
  const strike = num(val(r.priceFields && r.priceFields.strikethrough));
  const coupons = val(r.priceFields && r.priceFields.coupon);
  const couponList = arr(coupons).filter(Boolean);
  const deal = val(r.priceFields && r.priceFields.deal);
  const bsr = r.bsrField && r.bsrField.value ? r.bsrField.value : null;

  /* 到手价：会员价更低就取会员价；有券但叠加规则未验证 → 不给数字，标待核实 */
  let toHand = price;
  let toHandNote = '';
  if (member !== null && price !== null && member < price) { toHand = member; toHandNote = '会员价低于售价'; }
  if (couponList.length && toHand !== null) {
    toHandNote = (toHandNote ? toHandNote + '；' : '') + '有 ' + couponList.length + ' 张券，叠加规则未验证，到手价待核实';
    toHand = null;
  }
  const discount = (price !== null && strike !== null && strike > price)
    ? Math.round((1 - price / strike) * 1000) / 10 : null;

  /* 活动：deal / promotion / coupon 任一存在即视为当天有活动，并记录来源字段 */
  const promoParts = [];
  if (deal) promoParts.push('Deal ' + String(deal).slice(0, 40));
  if (couponList.length) promoParts.push('券 ' + couponList.join('、'));
  if (member !== null && price !== null && member < price) promoParts.push('会员价 ' + member);
  const hasPromo = !!(deal || couponList.length || (member !== null && price !== null && member < price));

  /* 库存：西柚 get_asin_info 不返回库存量，只有可售/配送相关字段时如实标注 */
  const availability = (r.info && (r.info.availability || r.info.stockStatus)) || null;
  const rankPoints = arr(r.rankTrend).filter(function (x) { return x && x.date && x.rank !== null; });
  return {
    id: 'ad_' + prod.asin + '_' + prod.site + '_' + dayOf(at),
    asin: prod.asin, site: prod.site, sku: prod.sku || '', group: prod.group || '',
    day: dayOf(at), at: at,
    success: !!r.ok, errors: arr(r.errors),
    title: (basic.title && basic.title.value) || prod.titleSnapshot || null,
    image: (basic.image && basic.image.value) || null,
    url: (basic.url && basic.url.value) || null,
    currency: (basic.currency && basic.currency.value) || null,
    price: price, listPrice: strike, memberPrice: member,
    coupon: couponList, deal: deal ? String(deal).slice(0, 60) : null,
    toHand: toHand, toHandNote: toHandNote,
    discountPct: discount,
    hasPromo: hasPromo, promoText: promoParts.join(' · '),
    bsr: bsr ? num(bsr.rank) : (num(prod.lastBsr && prod.lastBsr.rank)),
    bsrCategory: bsr ? (bsr.category || '') : ((prod.lastBsr && prod.lastBsr.category) || ''),
    stars: num(val(basic.stars)), ratings: num(val(basic.ratings)),
    availability: availability,
    stock: null, stockNote: 'get_asin_info 不返回库存数量，库存与可售天数需要 FBA 库存报表',
    source: r.source || 'xydc-mcp',
    /* 当天该商品的趋势点（近 N 天价格序列），供折线图快速取用；
       排名接口返回的日趋势单独存，图上的排名线优先用它（比天级 bsr 更细） */
    trendDays: arr(r.trendDays).slice(-60),
    rankTrend: rankPoints,
    raw: { rank: bsr, errors: arr(r.errors) }
  };
}

/* 写入/覆盖当天记录：同一 ASIN 同站点同一天只保留最后一条 */
function upsertDaily(s, row) {
  s.asinDaily = Array.isArray(s.asinDaily) ? s.asinDaily : [];
  const i = s.asinDaily.findIndex(function (x) {
    return x.asin === row.asin && x.site === row.site && x.day === row.day;
  });
  if (i >= 0) s.asinDaily[i] = row; else s.asinDaily.push(row);
  /* 保留最近 400 天窗口（约一年多），超出的丢最旧 */
  const cutoff = shiftDay(todayDay(), -400);
  if (s.asinDaily.length > 20000) {
    s.asinDaily = s.asinDaily.filter(function (x) { return x.day >= cutoff; }).slice(-20000);
  }
  return row;
}

/* ---------------- 排名趋势：BSR 日趋势（有就取，没有就记原因） ---------------- */
async function fetchBsrTrend(asin, site, days) {
  const end = todayDay();
  const start = shiftDay(end, -Math.max(1, (days || 7) - 1));
  try {
    const r = await mcp.callTool(RANK_TREND_TOOL, {
      asin: asin, country: site, start_date: start, end_date: end
    }, '获取该 ASIN 的 BSR 类目排名日趋势，用于巡检页排名折线');
    const list = arr(r && (r.trends || r.data || r.list));
    return {
      ok: true,
      points: list.map(function (x) {
        const rank = num(x.rank || (x.classificationRanks && x.classificationRanks[0] && x.classificationRanks[0].rank)
          || (arr(x.classificationRanks)[0] || {}).rank);
        return rank === null ? null : { date: String(x.date || x.day || '').slice(0, 10), rank: rank };
      }).filter(Boolean)
    };
  } catch (e) {
    return { ok: false, points: [], error: String(e && e.message || e || '排名趋势接口失败') };
  }
}

/* ---------------- 作业：开始 / 单条 / 结束 ---------------- */
function jobOf(s, id) {
  return arr(s.inspectJobs).find(function (j) { return j.id === id; }) || null;
}
function jobProgress(j) {
  if (!j) return null;
  const done = (j.done || 0);
  const total = (j.total || 0);
  return {
    id: j.id, status: j.status, total: total, done: done, rest: Math.max(0, total - done),
    ok: j.ok || 0, fail: j.fail || 0,
    pct: total ? Math.min(100, Math.round(done / total * 100)) : 0,
    current: j.current || null, currentLabel: j.currentLabel || '',
    startedAt: j.startedAt, finishedAt: j.finishedAt || null,
    triggerLabel: j.triggerLabel, actor: j.actor || '',
    results: arr(j.results), runId: j.runId || null,
    error: j.error || '',
    /* 已经处理过来的条目的真实明细，前端进度面板直接显示，不用再猜 */
    log: arr(j.log).slice(-30)
  };
}

function jobStart(p) {
  p = p || {};
  const s = store.load();
  const targets = targetsOf(s, p);
  if (!targets.length) return { ok: false, error: '没有可巡检的监控商品，请先添加 ASIN' };
  if (!mcp.token()) return { ok: false, error: 'MCP Token 未配置，请在「系统设置」中填写西柚 MCP Token 后再巡检' };
  /* 同一时间只允许一个作业在跑，避免重复点击把积分烧两遍 */
  const running = arr(s.inspectJobs).find(function (j) { return j.status === 'running'; });
  if (running) {
    /* 超过 30 分钟还在 running 的作业视为已中断（服务重启或页面被关掉），
       不再阻塞新的巡检，否则用户会一直被「有个巡检正在进行」挡住。 */
    const ageMin = (Date.now() - new Date(running.startedAt).getTime()) / 60000;
    if (ageMin > 30) {
      running.status = 'aborted';
      running.finishedAt = U.now();
      running.note = '作业超过 30 分钟没有进展，已判定中断';
      store.save(s);
    } else {
      return { ok: true, job: jobProgress(running), reused: true,
        note: '已有一个巡检正在进行，直接显示它的进度' };
    }
  }
  const job = {
    id: U.id('ijob'), status: 'running',
    startedAt: U.now(), finishedAt: null,
    total: targets.length, done: 0, ok: 0, fail: 0,
    current: null, currentLabel: '',
    trigger: p.trigger || 'manual',
    triggerLabel: p.trigger === 'auto' ? '定时巡检' : '手动巡检',
    actor: p._actor || p.actor || '',
    rangeDays: (s.settings && s.settings.dateRangeDays) || 7,
    targets: targets.map(function (t) { return { asin: t.asin, site: t.site }; }),
    results: [], log: [],
    withRankTrend: p.withRankTrend !== false
  };
  s.inspectJobs = arr(s.inspectJobs);
  s.inspectJobs.unshift(job);
  if (s.inspectJobs.length > 40) s.inspectJobs = s.inspectJobs.slice(0, 40);
  store.save(s);
  return { ok: true, job: jobProgress(job) };
}

/* 执行第 index 条：真正调用西柚 MCP，落快照 + 日度档案，并推进进度 */
async function jobStep(p) {
  p = p || {};
  const s = store.load();
  const job = jobOf(s, p.jobId);
  if (!job) return { ok: false, error: '巡检作业不存在或已过期，请重新发起' };
  if (job.status !== 'running') return { ok: true, job: jobProgress(job), finished: true };
  const idx = Number(p.index || 0);
  const t = arr(job.targets)[idx];
  if (!t) return { ok: false, error: '第 ' + (idx + 1) + ' 条超出本次巡检范围' };
  const prod = arr(s.products).find(function (x) { return x.asin === t.asin && x.site === t.site; });
  if (!prod) {
    /* 巡检过程中商品被删除：跳过并记账，不报错中断整批 */
    job.done = idx + 1; job.fail++;
    job.log.push({ at: U.now(), asin: t.asin, site: t.site, ok: false, error: '商品已从监控列表删除，已跳过' });
    job.current = null; job.currentLabel = '';
    store.save(s);
    return { ok: true, job: jobProgress(job), skipped: true };
  }
  job.current = t.asin;
  job.currentLabel = (prod.titleSnapshot || t.asin) + ' · ' + t.site;
  store.save(s);

  const at = U.now();
  let r;
  try {
    r = await mcp.collectProduct(prod.asin, prod.site, job.rangeDays || 7);
  } catch (e) {
    r = { asin: prod.asin, site: prod.site, ok: false, errors: [e.message], collectedAt: at,
      basic: {}, bsrField: U.field(null, 'unverified'), priceFields: {}, trendDays: [], source: 'xydc-mcp' };
  }

  /* 排名趋势：采集成功的才取，失败不额外烧积分 */
  let rank = { ok: false, points: [], error: '本次采集失败，未取排名趋势' };
  if (r.ok && job.withRankTrend !== false) {
    rank = await fetchBsrTrend(prod.asin, prod.site, job.rangeDays || 7);
  }

  const s2 = store.load();
  const job2 = jobOf(s2, job.id);
  if (!job2 || job2.status !== 'running') {
    return { ok: false, error: '巡检已被中止，本条结果不再写入' };
  }
  const prod2 = arr(s2.products).find(function (x) { return x.asin === t.asin && x.site === t.site; });
  if (prod2) {
    /* 1) 原始快照（历史兼容：原来的「最近更新 / 商品详情」还在读 snapshots） */
    const snapshot = {
      id: U.id('snap'), asin: prod2.asin, site: prod2.site, date: dayOf(at),
      collectedAt: r.collectedAt || at, source: r.source,
      success: !!r.ok, errors: r.errors || [],
      fields: Object.assign({}, r.basic, { bsr: r.bsrField }, r.priceFields),
      trendDays: r.trendDays || [], raw: { info: r.info, bsr: r.bsr, trends: r.trends }
    };
    s2.snapshots.push(snapshot);
    if (s2.snapshots.length > 3000) s2.snapshots = s2.snapshots.slice(-3000);

    if (r.ok && r.basic && r.basic.title && r.basic.title.value) {
      prod2.titleSnapshot = r.basic.title.value;
      prod2.lastSuccessAt = r.collectedAt || at;
      prod2.lastPrice = r.basic.price && r.basic.price.value;
      prod2.lastStars = r.basic.stars && r.basic.stars.value;
      prod2.lastRatings = r.basic.ratings && r.basic.ratings.value;
      prod2.lastBsr = r.bsrField && r.bsrField.value;
    }

    /* 2) 日度档案（工作台 / 折线 / 按日回看 的数据底座） */
    const daily = buildDaily(prod2, Object.assign({}, r, { rankTrend: rank.ok ? rank.points : [] }), r.collectedAt || at);
    daily.rankTrendError = rank.ok ? '' : rank.error;
    upsertDaily(s2, daily);
  }

  job2.done = idx + 1;
  if (r.ok) job2.ok++; else job2.fail++;
  const promoText = r.ok ? (buildDaily(prod2 || prod, r, at).promoText || '') : '';
  job2.results.push({ asin: t.asin, site: t.site, ok: !!r.ok, errors: r.errors || [],
    price: r.ok ? num(r.basic && r.basic.price && r.basic.price.value) : null });
  job2.log.push({
    at: at, asin: t.asin, site: t.site, ok: !!r.ok,
    price: r.ok ? num(r.basic && r.basic.price && r.basic.price.value) : null,
    promotion: promoText,
    error: r.ok ? '' : arr(r.errors).join('；')
  });
  job2.current = null; job2.currentLabel = '';
  s2.collectLogs = arr(s2.collectLogs);
  s2.collectLogs.unshift({
    id: U.id('log'), level: r.ok ? 'info' : 'warn', action: 'collect',
    message: (r.ok ? '采集成功 ' : '采集失败 ') + t.asin + (arr(r.errors).length ? '：' + arr(r.errors).join('；') : ''),
    refId: t.asin, at: at
  });
  if (s2.collectLogs.length > 400) s2.collectLogs = s2.collectLogs.slice(0, 400);
  store.save(s2);

  return { ok: true, job: jobProgress(job2), step: { index: idx, asin: t.asin, ok: !!r.ok, errors: r.errors || [] } };
}

/* 结束作业：重新检测异常、写巡检记录、更新最近更新时间 */
function jobFinish(p) {
  p = p || {};
  const s = store.load();
  const job = jobOf(s, p.jobId);
  if (!job) return { ok: false, error: '巡检作业不存在' };
  if (job.status === 'finished') {
    return { ok: true, job: jobProgress(job), run: (arr(s.inspectRuns).find(function (x) { return x.id === job.runId; })) || null,
      duplicate: true };
  }
  /* 一条都没跑成的作业（例如还没开始就被中止）：不写巡检记录、不动「最近更新」，
     否则工作台会显示一次「巡检成功 0/5」的假记录。 */
  if (!job.done) {
    job.status = 'aborted';
    job.finishedAt = U.now();
    job.note = '这次巡检没有执行任何商品，未写入巡检记录';
    store.save(s);
    return { ok: true, job: jobProgress(job), run: null, aborted: true, note: job.note };
  }
  const at = U.now();
  job.status = 'finished';
  job.finishedAt = at;
  /* 中途失败（网络断了 / 用户关页面）：把剩余条目记成未执行，不假装巡检过 */
  const rest = Math.max(0, (job.total || 0) - (job.done || 0));
  if (rest > 0) job.note = '本次巡检提前结束，还有 ' + rest + ' 个商品未执行';

  s.mismatches = core.detectMismatches(s);
  s.lastCollectAt = at;
  const pending = arr(s.mismatches).filter(function (m) {
    return m.status !== '已解决' && m.status !== '已忽略';
  }).length;
  s.inspectRuns = arr(s.inspectRuns);
  const run = {
    id: U.id('run'), at: at, startedAt: job.startedAt,
    finishedAt: at,
    trigger: job.trigger, triggerLabel: job.triggerLabel,
    actor: job.actor || null,
    total: job.total, ok: job.ok, fail: job.fail,
    skipped: rest,
    targets: arr(job.targets).map(function (t) { return t.asin; }),
    failures: arr(job.results).filter(function (x) { return !x.ok; })
      .map(function (x) { return { asin: x.asin, errors: x.errors || [] }; }),
    anomalies: pending, source: 'xydc-mcp',
    rangeDays: job.rangeDays,
    jobId: job.id,
    /* 本次巡检写入的日度档案条数：工作台与飞书都从这份数据读，口径一致 */
    recorded: arr(s.asinDaily).filter(function (x) { return x.at >= job.startedAt; }).length
  };
  s.inspectRuns.unshift(run);
  if (s.inspectRuns.length > 200) s.inspectRuns = s.inspectRuns.slice(0, 200);
  job.runId = run.id;
  store.save(s);
  return { ok: true, job: jobProgress(job), run: run };
}

function jobGet(p) {
  const s = store.load();
  const job = jobOf(s, (p || {}).id);
  if (!job) return { ok: false, error: '巡检作业不存在（可能已过期），页面会自动回到最近一次巡检记录' };
  return { ok: true, job: jobProgress(job) };
}

/* ---------------- 查询：历史折线 / 按日回看 / 某天列表 ---------------- */
function historyQuery(p) {
  p = p || {};
  const s = store.load();
  const asin = String(p.asin || '');
  const site = String(p.site || '');
  const days = Number(p.days || 30);
  const to = String(p.to || todayDay()).slice(0, 10);
  const from = String(p.from || shiftDay(to, -(days - 1))).slice(0, 10);

  const rows = arr(s.asinDaily).filter(function (x) {
    return x.asin === asin && (!site || x.site === site) && x.day >= from && x.day <= to;
  }).sort(function (a, b) { return String(a.day).localeCompare(String(b.day)); });

  const prod = arr(s.products).find(function (x) {
    return x.asin === asin && (!site || x.site === site);
  }) || null;

  /* 价格折线：日度档案优先；档案没有的日期，用采集快照里的 trendDays 补齐
     （新接入第一天就绘图，不至于空着一片） */
  const snapTrend = {};
  arr(s.snapshots).filter(function (x) { return x.asin === asin && (!site || x.site === site); })
    .forEach(function (sn) {
      arr(sn.trendDays).forEach(function (d) {
        const day = String(d.date || '').slice(0, 10);
        if (!day || day < from || day > to) return;
        if (!snapTrend[day] && d.price !== null && d.price !== undefined) snapTrend[day] = Number(d.price);
      });
    });

  const series = [];
  /* 完整日期轴：有数据的日期画点，没采集的日期留空（null），不做插值 */
  let cur = from;
  const byDay = {};
  rows.forEach(function (r) { byDay[r.day] = r; });
  while (cur <= to) {
    const r = byDay[cur];
    series.push({
      day: cur,
      price: r ? r.price : (snapTrend[cur] === undefined ? null : snapTrend[cur]),
      toHand: r ? r.toHand : null,
      listPrice: r ? r.listPrice : null,
      memberPrice: r ? r.memberPrice : null,
      bsr: r ? r.bsr : null,
      stock: r ? r.stock : null,
      discountPct: r ? r.discountPct : null,
      hasPromo: r ? !!r.hasPromo : false,
      promoText: r ? (r.promoText || '') : '',
      coupon: r ? arr(r.coupon) : [],
      deal: r ? r.deal : null,
      collected: !!r
    });
    cur = shiftDay(cur, 1);
  }

  /* 活动区间：把连续有促销的日期合并成区间，前端画色带 + 时间点 */
  const spans = [];
  let open = null;
  series.forEach(function (d) {
    if (d.hasPromo) {
      if (!open) open = { from: d.day, to: d.day, texts: [], days: 0 };
      open.to = d.day; open.days++;
      if (d.promoText && open.texts.indexOf(d.promoText) < 0) open.texts.push(d.promoText);
    } else if (open) { spans.push(open); open = null; }
  });
  if (open) spans.push(open);

  /* 排名：优先用日度档案里的 rankTrend（西柚 BSR 日趋势接口），其次用天级 bsr */
  const rankSeries = {};
  rows.forEach(function (r) {
    arr(r.rankTrend).forEach(function (pt) {
      const d = String(pt.date || '').slice(0, 10);
      if (d >= from && d <= to && pt.rank !== null) rankSeries[d] = pt.rank;
    });
    if (r.bsr !== null && r.bsr !== undefined && rankSeries[r.day] === undefined) rankSeries[r.day] = r.bsr;
  });

  /* 价格变动点：只在有采集的日期之间比较，缺数据的日子不判为「变价」 */
  const priceEvents = [];
  let last = null;
  series.forEach(function (d) {
    if (d.price === null) return;
    if (last !== null && d.price !== last) {
      priceEvents.push({
        day: d.day, before: last, after: d.price,
        delta: Math.round((d.price - last) * 100) / 100,
        pct: last ? Math.round((d.price - last) / last * 1000) / 10 : null
      });
    }
    last = d.price;
  });

  const collected = series.filter(function (d) { return d.collected; });
  const prices = series.map(function (d) { return d.price; }).filter(function (x) { return x !== null; });
  return {
    ok: true,
    asin: asin, site: site, title: prod ? prod.titleSnapshot : (rows.length ? rows[rows.length - 1].title : ''),
    sku: prod ? prod.sku : (rows.length ? rows[rows.length - 1].sku : ''),
    image: prod ? (rows.length ? rows[rows.length - 1].image : null) : null,
    url: rows.length ? rows[rows.length - 1].url : null,
    from: from, to: to,
    dayCount: collected.length,
    series: series,
    spans: spans,
    priceEvents: priceEvents,
    rank: Object.keys(rankSeries).sort().map(function (k) { return { day: k, rank: rankSeries[k] }; }),
    summary: {
      priceMin: prices.length ? Math.min.apply(null, prices) : null,
      priceMax: prices.length ? Math.max.apply(null, prices) : null,
      latestPrice: prices.length ? prices[prices.length - 1] : null,
      promoDays: series.filter(function (d) { return d.hasPromo; }).length,
      stockNote: rows.length ? (rows[rows.length - 1].stockNote || '') : '本区间没有采集记录',
      rankLatest: (function () {
        const ks = Object.keys(rankSeries).sort();
        return ks.length ? rankSeries[ks[ks.length - 1]] : null;
      })(),
      bsrBest: (function () {
        const v = Object.keys(rankSeries).map(function (k) { return rankSeries[k]; });
        return v.length ? Math.min.apply(null, v) : null;
      })()
    },
    /* 缺什么，直接讲清楚，不画一条假线 */
    missing: [
      (rows.length ? '' : '这段日期内没有该 ASIN 的巡检记录，折线为空是正常的 —— 巡检当天才会写入一条'),
      (rows.some(function (r) { return r.stock === null; }) ? '库存：数据源不返回库存量，需要 FBA 库存报表' : ''),
      (rows.some(function (r) { return arr(r.rankTrend).length === 0; }) ? '排名趋势：西柚 BSR 日趋势接口未返回数据' : '')
    ].filter(Boolean)
  };
}

/* 按日回看：某一天巡检了哪些 ASIN、结果如何、当天活动与价格 */
function dayQuery(p) {
  p = p || {};
  const s = store.load();
  const day = String(p.day || todayDay()).slice(0, 10);
  const rows = arr(s.asinDaily).filter(function (x) { return x.day === day; })
    .sort(function (a, b) { return String(a.asin).localeCompare(String(b.asin)); });
  const runs = arr(s.inspectRuns).filter(function (r) {
    return dayOf(r.at) === day;
  });
  const prevDay = shiftDay(day, -1);
  const prevRows = {};
  arr(s.asinDaily).filter(function (x) { return x.day === prevDay; }).forEach(function (x) {
    prevRows[x.asin + '|' + x.site] = x;
  });
  const items = rows.map(function (r) {
    const prev = prevRows[r.asin + '|' + r.site];
    const priceDelta = (prev && prev.price !== null && r.price !== null)
      ? Math.round((r.price - prev.price) * 100) / 100 : null;
    return {
      asin: r.asin, site: r.site, sku: r.sku, title: r.title, image: r.image,
      price: r.price, listPrice: r.listPrice, memberPrice: r.memberPrice,
      coupon: arr(r.coupon), deal: r.deal, toHand: r.toHand, discountPct: r.discountPct,
      hasPromo: !!r.hasPromo, promoText: r.promoText || '',
      bsr: r.bsr, bsrCategory: r.bsrCategory, stars: r.stars, ratings: r.ratings,
      stock: r.stock, stockNote: r.stockNote,
      success: !!r.success, errors: arr(r.errors),
      at: r.at, priceDelta: priceDelta
    };
  });
  return {
    ok: true, day: day, prevDay: prevDay,
    items: items, count: items.length,
    promoCount: items.filter(function (x) { return x.hasPromo; }).length,
    failCount: items.filter(function (x) { return x.success === false; }).length,
    runs: runs.map(function (r) {
      return { id: r.id, at: r.at, triggerLabel: r.triggerLabel, total: r.total, ok: r.ok, fail: r.fail,
        actor: r.actor, failures: arr(r.failures) };
    }),
    /* 巡检有记录但日度档案为空的日期，要说明原因，别让人以为丢了数据 */
    note: rows.length ? '' : (runs.length
      ? '这一天有巡检执行记录，但没有生成日度档案（记录来自旧版本巡检，当时还不写日度档案）'
      : '这一天没有巡检记录'),
    days: calendarDays(s)
  };
}

/* 近 90 天哪些天有巡检：给日期选择器上色 */
function calendarDays(s) {
  const out = {};
  arr(s.inspectRuns).forEach(function (r) {
    const d = dayOf(r.at);
    if (!d) return;
    if (!out[d]) out[d] = { day: d, runs: 0, ok: 0, fail: 0 };
    out[d].runs++;
    out[d].ok += (r.ok || 0);
    out[d].fail += (r.fail || 0);
  });
  return Object.keys(out).sort().map(function (k) { return out[k]; });
}

module.exports = {
  targetsOf, buildDaily, upsertDaily, fetchBsrTrend,
  jobStart, jobStep, jobFinish, jobGet, jobProgress,
  historyQuery, dayQuery, calendarDays, dayOf, shiftDay, todayDay
};
