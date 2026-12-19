/* 广告优化师 · 数据存储与报表导入
 *
 * 用户文档第二步「数据导入后的自动处理」要求：
 *   识别报表类型 → 字段映射 → 数据清洗 → 重复检查 → 保存
 * 并特别指出三个坑：
 *   1) 不同站点报表字段不同（中文/英文/日文）
 *   2) 重复导入不能累加，要按维度覆盖
 *   3) 不同报表粒度不同，无法准确关联时必须说明，不能强行分配
 */
'use strict';
const store = require('./store');
const U = require('./util');
const core = require('./ads-core');

function arr(x) { return Array.isArray(x) ? x : []; }
function num(x, d) {
  if (x === null || x === undefined || x === '') return d === undefined ? null : d;
  const n = Number(String(x).replace(/[¥$,\s%]/g, ''));
  return isFinite(n) ? n : (d === undefined ? null : d);
}

const COLL = {
  batches: 'adsBatches',      /* 导入批次 */
  daily: 'adsDaily',          /* 日粒度汇总（按对象+日期） */
  structure: 'adsStructure',  /* 广告结构快照（预算/竞价） */
  recs: 'adsRecs',            /* 优化建议 */
  projects: 'adsProjects',     /* 优化项目 */
  reviews: 'adsReviews'        /* 复盘 */
};

/* 报表类型 */
const REPORT_TYPES = {
  campaign: { key: 'campaign', name: '广告活动报告', dims: ['campaignId', 'campaignName'] },
  targeting: { key: 'targeting', name: '投放报告', dims: ['campaignId', 'adGroupId', 'keyword'] },
  searchTerm: { key: 'searchTerm', name: '搜索词报告', dims: ['campaignId', 'adGroupId', 'searchTerm'] },
  placement: { key: 'placement', name: '广告位报告', dims: ['campaignId', 'placement'] },
  product: { key: 'product', name: '推广商品报告', dims: ['asin', 'campaignId'] },
  purchased: { key: 'purchased', name: '已购买商品报告', dims: ['asin', 'campaignId'] },
  business: { key: 'business', name: '业务报告', dims: ['asin'] }
};

/* 字段映射：覆盖中/英/日三种表头（文档「问题一」） */
const FIELD_MAP = {
  date: ['日期', 'date', 'Date', 'デイリー', '日付', '開始日'],
  campaignId: ['广告活动ID', 'Campaign ID', 'キャンペーンID', 'campaign_id'],
  campaignName: ['广告活动名称', 'Campaign Name', 'キャンペーン名', 'campaign_name'],
  adGroupId: ['广告组ID', 'Ad Group ID', '広告グループID'],
  adGroupName: ['广告组名称', 'Ad Group Name', '広告グループ名'],
  keyword: ['关键词', 'キーワード', 'Keyword', '投放', 'Targeting'],
  matchType: ['匹配类型', 'Match Type', 'マッチタイプ'],
  searchTerm: ['客户搜索词', 'Customer Search Term', '検索語', 'Search Term'],
  asin: ['推广的商品', 'Advertised ASIN', 'ASIN', '広告商品', 'sku'],
  placement: ['广告位', 'Placement', '掲載場所'],
  impressions: ['曝光量', 'Impressions', 'インプレッション', '曝光'],
  clicks: ['点击量', 'Clicks', 'クリック数', '点击'],
  spend: ['花费', 'Spend', '広告費', '支出'],
  sales: ['广告销售额', '7 Day Total Sales', 'Sales', '売上', '销售额', '广告销售'],
  orders: ['广告订单', '7 Day Total Orders', 'Orders', '注文数', '订单'],
  budget: ['预算', 'Budget', '予算'],
  bid: ['竞价', 'Bid', '入札価格'],
  totalSales: ['总销售额', 'Total Sales', '総売上']
};

/* CSV 解析（带引号处理） */
function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  const src = String(text).replace(/\r\n?/g, '\n').replace(/^\ufeff/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += ch;
    } else {
      if (ch === '"') quoted = true;
      else if (ch === ',' || ch === '\t') { row.push(cell); cell = ''; }
      else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += ch;
    }
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(function (r) { return r.some(function (c) { return String(c).trim(); }); });
}

/* 识别表头字段 */
function mapHeader(header) {
  const map = {};
  const cells = arr(header).map(function (h) {
    return String(h || '').trim().replace(/^"|"$/g, '').toLowerCase();
  });

  /* 两轮匹配：先精确等值，再包含。
     为什么不能一轮包含匹配：'7 Day Total Sales' 里既有 Sales 又不是"总销售额"，
     一轮匹配会让 sales 和 totalSales 抢同一列，导致指标算错。 */
  const tryMatch = function (key, exact) {
    if (map[key] !== undefined) return;
    const alias = FIELD_MAP[key];
    for (let i = 0; i < cells.length; i++) {
      const N = cells[i];
      if (!N) continue;
      /* 该列已被别的字段占用就跳过 */
      if (Object.keys(map).some(function (k) { return map[k] === i; })) continue;
      for (let j = 0; j < alias.length; j++) {
        const A = alias[j].toLowerCase();
        if (exact ? N === A : (N.indexOf(A) >= 0 && N !== A)) {
          map[key] = i;
          return;
        }
      }
    }
  };

  /* 第一轮：精确匹配，且总销售额优先（避免被 sales 抢走） */
  ['totalSales', 'date', 'campaignId', 'campaignName', 'adGroupId', 'adGroupName',
    'keyword', 'matchType', 'searchTerm', 'asin', 'placement',
    'impressions', 'clicks', 'spend', 'sales', 'orders', 'budget', 'bid'].forEach(function (k) {
    tryMatch(k, true);
  });
  /* 第二轮：包含匹配补齐 */
  ['date', 'campaignId', 'campaignName', 'adGroupId', 'adGroupName',
    'keyword', 'matchType', 'searchTerm', 'asin', 'placement',
    'impressions', 'clicks', 'spend', 'sales', 'orders', 'budget', 'bid', 'totalSales'].forEach(function (k) {
    tryMatch(k, false);
  });
  return map;
}

/* 识别报表类型：靠表头里有哪些维度字段 */
function detectType(map) {
  if (map.searchTerm !== undefined) return 'searchTerm';
  if (map.placement !== undefined) return 'placement';
  if (map.keyword !== undefined) return 'targeting';
  if (map.campaignName !== undefined && map.asin === undefined) return 'campaign';
  if (map.asin !== undefined && map.totalSales !== undefined) return 'business';
  if (map.asin !== undefined) return 'product';
  if (map.campaignName !== undefined) return 'campaign';
  return null;
}

/* 导入：解析 → 映射 → 清洗 → 去重 → 落库 */
function importReport(p) {
  p = p || {};
  const text = p.text;
  if (!text) return { ok: false, error: '没有文件内容' };

  const rows = parseCsv(text);
  if (rows.length < 2) return { ok: false, error: '文件内容太少，至少需要表头 + 1 行数据' };

  const header = rows[0];
  const map = mapHeader(header);
  const type = p.type || detectType(map);

  /* 必要字段检查：缺了就算不出指标 */
  const required = ['impressions', 'clicks', 'spend'];
  const missing = required.filter(function (k) { return map[k] === undefined; });
  if (missing.length) {
    return { ok: false,
      error: '缺少必要字段：' + missing.map(function (k) { return FIELD_MAP[k][0]; }).join('、'),
      hint: '广告报表至少要有曝光量、点击量、花费三列。可下载「广告活动报告」重新导出。',
      detected: { type: type, header: header.slice(0, 20) } };
  }

  const now = new Date().toISOString();
  const batchId = U.id('adsimp');
  const get = function (r, k) { return map[k] === undefined ? null : String(r[map[k]] || '').trim(); };

  const cleaned = [];
  const errors = [];
  rows.slice(1).forEach(function (r, i) {
    const rec = {
      date: get(r, 'date') || (p.defaultDate || now.slice(0, 10)),
      campaignId: get(r, 'campaignId') || '',
      campaignName: get(r, 'campaignName') || '',
      adGroupId: get(r, 'adGroupId') || '',
      adGroupName: get(r, 'adGroupName') || '',
      keyword: get(r, 'keyword') || '',
      matchType: get(r, 'matchType') || '',
      searchTerm: get(r, 'searchTerm') || '',
      asin: get(r, 'asin') || '',
      placement: get(r, 'placement') || '',
      impressions: num(get(r, 'impressions'), 0),
      clicks: num(get(r, 'clicks'), 0),
      spend: num(get(r, 'spend'), 0),
      sales: num(get(r, 'sales'), 0),
      orders: num(get(r, 'orders'), 0),
      totalSales: num(get(r, 'totalSales'), null),
      budget: num(get(r, 'budget'), null),
      bid: num(get(r, 'bid'), null),
      type: type, batchId: batchId, importedAt: now
    };
    /* 清洗：日期格式规范化，曝光点击花费不能为负 */
    const d = String(rec.date).replace(/[\/]/g, '-');
    const dm = d.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (dm) rec.date = dm[1] + '-' + (dm[2].length < 2 ? '0' : '') + dm[2] + '-' + (dm[3].length < 2 ? '0' : '') + dm[3];
    if (rec.impressions < 0 || rec.clicks < 0 || rec.spend < 0) {
      errors.push({ line: i + 2, error: '曝光/点击/花费出现负数，已跳过' });
      return;
    }
    if (rec.clicks > rec.impressions && rec.impressions > 0) {
      errors.push({ line: i + 2, error: '点击数大于曝光数，数据可能有误（已保留但标记）', warn: true });
    }
    /* 维度键：用于去重覆盖 */
    rec.dimKey = [rec.date, rec.campaignId, rec.adGroupId, rec.keyword, rec.searchTerm,
      rec.asin, rec.placement].join('|');
    cleaned.push(rec);
  });

  if (!cleaned.length) {
    return { ok: false, error: '所有行都未通过校验', errors: errors.slice(0, 20) };
  }

  const s = store.load();
  s[COLL.batches] = arr(s[COLL.batches]);
  s[COLL.daily] = arr(s[COLL.daily]);

  /* 去重：同一维度同一天，用新数据覆盖旧数据（不能累加 —— 文档明确要求） */
  const existing = {};
  s[COLL.daily].forEach(function (x, i) { existing[x.dimKey] = i; });
  let overwritten = 0, inserted = 0;
  cleaned.forEach(function (rec) {
    const idx = existing[rec.dimKey];
    if (idx !== undefined && s[COLL.daily][idx]) {
      s[COLL.daily][idx] = rec;
      overwritten++;
    } else {
      s[COLL.daily].push(rec);
      existing[rec.dimKey] = s[COLL.daily].length - 1;
      inserted++;
    }
  });

  const batch = {
    id: batchId, at: now, type: type,
    typeName: (REPORT_TYPES[type] && REPORT_TYPES[type].name) || '未识别',
    fileName: p.fileName || '未命名文件',
    rows: cleaned.length, inserted: inserted, overwritten: overwritten,
    errorCount: errors.filter(function (e) { return !e.warn; }).length,
    warnCount: errors.filter(function (e) { return e.warn; }).length,
    dateRange: (function () {
      const ds = cleaned.map(function (x) { return x.date; }).sort();
      return [ds[0], ds[ds.length - 1]];
    })()
  };
  s[COLL.batches].unshift(batch);
  s[COLL.batches] = s[COLL.batches].slice(0, 50);

  /* 结构快照：预算/竞价单独存，用于对比调整前后 */
  s[COLL.structure] = arr(s[COLL.structure]);
  const struct = {};
  cleaned.forEach(function (r) {
    if (r.budget === null && r.bid === null) return;
    const k = r.campaignId + '|' + r.adGroupId + '|' + r.keyword;
    struct[k] = { campaignId: r.campaignId, campaignName: r.campaignName,
      adGroupId: r.adGroupId, keyword: r.keyword, budget: r.budget, bid: r.bid, at: now };
  });
  if (Object.keys(struct).length) {
    s[COLL.structure].unshift({ id: batchId, at: now, rows: Object.keys(struct).map(function (k) { return struct[k]; }) });
    s[COLL.structure] = s[COLL.structure].slice(0, 30);
  }

  store.save(s);

  return {
    ok: true, batch: batch,
    message: '导入 ' + cleaned.length + ' 行（新增 ' + inserted + '，覆盖 ' + overwritten + '）' +
      (batch.errorCount ? '，' + batch.errorCount + ' 行有问题' : ''),
    errors: errors.slice(0, 20),
    /* 文档「问题三」：粒度不同不能强行关联 */
    caution: type === 'searchTerm'
      ? '搜索词报告通常不含 ASIN 维度，无法把花费准确分配到具体产品，请勿按产品汇总搜索词花费'
      : null
  };
}

/* ---------------- 查询 ---------------- */
function batches() {
  const s = store.load();
  return { ok: true, batches: arr(s[COLL.batches]) };
}

/* 按维度取两部分数据做环比 */
function periodData(p) {
  p = p || {};
  const s = store.load();
  const all = arr(s[COLL.daily]);
  if (!all.length) {
    return { ok: false, error: '还没有导入任何广告数据',
      hint: '到「数据接入」上传广告活动报告（Excel/CSV 均可）' };
  }
  const dates = all.map(function (x) { return x.date; }).sort();
  const latest = dates[dates.length - 1];

  const dim = p.dim || 'all';   /* all / campaign / asin / keyword / searchTerm / placement */
  const days = num(p.days, 7);

  const dayShift = function (d, n) {
    const t = new Date(d + 'T00:00:00Z');
    t.setUTCDate(t.getUTCDate() + n);
    return t.toISOString().slice(0, 10);
  };
  const curStart = dayShift(latest, -(days - 1));
  const prevEnd = dayShift(curStart, -1);
  const prevStart = dayShift(prevEnd, -(days - 1));

  const inRange = function (x, a, b) { return x.date >= a && x.date <= b; };
  const cur = all.filter(function (x) { return inRange(x, curStart, latest); });
  const prev = all.filter(function (x) { return inRange(x, prevStart, prevEnd); });

  return {
    ok: true,
    range: { cur: [curStart, latest], prev: [prevStart, prevEnd] },
    cur: cur, prev: prev,
    /* 数据完整性：两期天数不够就提醒，不能拿 3 天比 7 天 */
    warnings: (function () {
      const w = [];
      const cd = {}; cur.forEach(function (x) { cd[x.date] = 1; });
      const pd = {}; prev.forEach(function (x) { pd[x.date] = 1; });
      const cn = Object.keys(cd).length, pn = Object.keys(pd).length;
      if (cn && pn && cn !== pn) w.push('本期 ' + cn + ' 天 vs 上期 ' + pn + ' 天，天数不同会扭曲环比');
      if (cn < days) w.push('本期只有 ' + cn + ' 天数据（期望 ' + days + ' 天），结论强度有限');
      return w;
    })()
  };
}

/* 按维度分组求指标 + 环比 */
function diagnose(p) {
  p = p || {};
  const pd = periodData(p);
  if (!pd.ok) return pd;

  const dim = p.dim || 'asin';
  const keyOf = function (x) {
    if (dim === 'asin') return x.asin || '(无ASIN)';
    if (dim === 'campaign') return x.campaignId || x.campaignName || '(无活动)';
    if (dim === 'keyword') return x.keyword || '(无关键词)';
    if (dim === 'searchTerm') return x.searchTerm || '(无搜索词)';
    if (dim === 'placement') return x.placement || '(无广告位)';
    return 'all';
  };
  const nameOf = function (x) {
    if (dim === 'campaign') return x.campaignName || x.campaignId;
    if (dim === 'asin') return x.asin;
    if (dim === 'keyword') return (x.keyword || '') + (x.matchType ? ' (' + x.matchType + ')' : '');
    if (dim === 'searchTerm') return x.searchTerm;
    if (dim === 'placement') return x.placement;
    return '全店';
  };

  const group = function (list) {
    const g = {};
    list.forEach(function (x) {
      const k = keyOf(x);
      g[k] = g[k] || { key: k, name: nameOf(x), rows: [] };
      g[k].rows.push(x);
    });
    return g;
  };

  const gc = group(pd.cur);
  const gp = group(pd.prev);
  const keys = Object.keys(gc);
  const targetAcos = num(p.targetAcos, null);

  const items = keys.map(function (k) {
    const curM = core.aggregate(gc[k].rows);
    const prevM = gp[k] ? core.aggregate(gp[k].rows) : core.aggregate([]);
    const comp = core.compare(curM, prevM);
    const rules = core.runRules(comp, { targetAcos: targetAcos });
    return {
      key: k, name: gc[k].name,
      cur: curM, prev: prevM, compare: comp,
      hits: rules.hits, skippedRules: rules.skipped,
      /* 该对象在数据里出现的天数，用于判断样本是否足够 */
      days: (function () {
        const d = {}; gc[k].rows.forEach(function (x) { d[x.date] = 1; }); return Object.keys(d).length;
      })()
    };
  });

  /* 排序：有 P0 命中的优先，再按花费降序 */
  const prio = { P0: 0, P1: 1, P2: 2, P3: 3 };
  items.sort(function (a, b) {
    const ap = Math.min.apply(null, a.hits.map(function (h) { return prio[h.priority]; }).concat([9]));
    const bp = Math.min.apply(null, b.hits.map(function (h) { return prio[h.priority]; }).concat([9]));
    if (ap !== bp) return ap - bp;
    return (b.cur.spend || 0) - (a.cur.spend || 0);
  });

  const store0 = core.aggregate(pd.cur);
  const storePrev = core.aggregate(pd.prev);

  return {
    ok: true,
    dim: dim,
    range: pd.range,
    warnings: pd.warnings,
    store: { cur: store0, prev: storePrev, compare: core.compare(store0, storePrev) },
    items: items,
    counts: {
      total: items.length,
      abnormal: items.filter(function (x) {
        return x.hits.some(function (h) { return h.priority === 'P0' || h.priority === 'P1'; });
      }).length,
      opportunity: items.filter(function (x) {
        return x.hits.some(function (h) { return h.priority === 'P2' || h.priority === 'P3'; });
      }).length
    },
    /* 文档要求：先给一句结论和关键限制 */
    summary: buildSummary(store0, storePrev, items, targetAcos)
  };
}

/* 一句话结论：说清"卖得好不好"和"钱花得值不值" */
function buildSummary(cur, prev, items, targetAcos) {
  const bits = [];
  const salesCh = prev.sales > 0 ? ((cur.sales - prev.sales) / prev.sales) * 100 : null;
  const spendCh = prev.spend > 0 ? ((cur.spend - prev.spend) / prev.spend) * 100 : null;

  if (salesCh !== null) {
    bits.push('广告销售额 ' + (salesCh >= 0 ? '增长 ' : '下降 ') + Math.abs(salesCh).toFixed(1) + '%');
  } else {
    bits.push('上期无销售数据，无法判断增长');
  }
  if (spendCh !== null) {
    bits.push('花费 ' + (spendCh >= 0 ? '增加 ' : '减少 ') + Math.abs(spendCh).toFixed(1) + '%');
  }
  if (cur.acos.pct !== null) {
    bits.push('ACOS ' + cur.acos.pct + '%' + (targetAcos ? '（目标 ' + Math.round(targetAcos * 100) + '%）' : ''));
  }
  const p0 = items.filter(function (x) { return x.hits.some(function (h) { return h.priority === 'P0'; }); });
  if (p0.length) bits.push('有 ' + p0.length + ' 个对象触发最高优先级异常，建议先处理');
  return bits.join('；');
}

module.exports = { COLL, REPORT_TYPES, FIELD_MAP, parseCsv, mapHeader, detectType,
  importReport, batches, periodData, diagnose };
