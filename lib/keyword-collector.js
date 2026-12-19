/* 关键词监控助手 · 真实采集器
 *
 * 自然排名：调用西柚 MCP get_asin_keywords（信源真实，一次返回该 ASIN 在 Top50 内的全部关键词位次）
 * 广告排位：西柚返回的 sp（SP 广告位）是「自然搜索结果里看到的广告位次」，
 *           与 Amazon Ads API 的活动级归因排位不是一回事 —— 必须区分记录，不混用。
 *
 * 没有授权的数据（Ads API / SP-API 业务报表）不伪造：采集结果里明确写 unavailable。
 */
'use strict';
const U = require('./util');
const mcp = require('./mcp');
const KC = require('./keyword-center');

const USER_TASK = '追踪自有 ASIN 的自然关键词排名与广告位次，识别排名异常并给出运营建议';

function arr(x) { return Array.isArray(x) ? x : []; }
function n(v) { const x = Number(v); return isNaN(x) ? null : x; }

/* 单次 MCP 调用并记日志（直接落库，避免与主流程的 save 互相覆盖） */
async function callWithLog(state, tool, args, meta) {
  const store = require('./store');
  const t0 = Date.now();
  let res;
  try {
    const data = await mcp.callTool(tool, Object.assign({ user_task: USER_TASK }, args),
      '获取关键词监控所需的真实排名数据');
    const credits = (data && data._costCredits !== undefined) ? data._costCredits
      : ((data && data.cost_credits !== undefined) ? data.cost_credits : 0);
    res = { ok: true, data: data, credits: credits, ms: Date.now() - t0 };
  } catch (e) {
    res = { ok: false, error: e.message, credits: 0, ms: Date.now() - t0 };
  }
  const s2 = store.load();
  s2.kwAgentLogs = arr(s2.kwAgentLogs);
  s2.kwAgentLogs.unshift({
    id: U.id('kwl'), at: U.now(), tool: tool, params: args, ok: res.ok,
    credits: res.credits || 0, ms: res.ms, error: res.error || null,
    asin: meta && meta.asin, source: 'xydc-mcp'
  });
  if (s2.kwAgentLogs.length > 300) s2.kwAgentLogs = s2.kwAgentLogs.slice(0, 300);
  store.save(s2);
  return res;
}

/* 解析 get_asin_keywords 的 ranks[] */
function parseRanks(k) {
  const ranks = arr(k.ranks);
  const or = ranks.find(function (x) { return x.position === 'or'; }) || null;
  const sor = ranks.find(function (x) { return x.position === 'sor'; }) || null;
  const sp = ranks.find(function (x) { return x.position === 'sp'; }) || null;
  const sb = ranks.find(function (x) { return x.position === 'sb' || x.position === 'sbv'; }) || null;
  return {
    organic: or ? n(or.totalRank) : null,
    organicPage: or ? n(or.page) : (sor ? n(sor.page) : null),
    organicSeen: !!(or || sor),
    adPos: sp ? n(sp.totalRank) : null,
    adPage: sp ? n(sp.page) : null,
    sb: sb ? n(sb.totalRank) : null,
    positions: ranks.map(function (x) { return x.position; })
  };
}

/* 采集一个产品：真实调用 MCP，写排名历史。返回明细，不抛异常 */
async function collectProduct(p) {
  const store = require('./store');
  const s = store.load();
  const prod = arr(s.kwProducts).find(function (x) { return x.id === (p && p.productId); });
  if (!prod) return { ok: false, error: '产品不存在' };
  const kws = arr(s.kwKeywords).filter(function (k) { return k.productId === prod.id && (k.status || 'enabled') === 'enabled'; });
  if (!kws.length) return { ok: false, error: '该产品没有启用的监控关键词' };

  const date = p && p.date ? String(p.date) : U.today();
  const res = await callWithLog(s, 'get_asin_keywords',
    { asin: prod.asin, country: prod.site, page: 1, page_size: 50 }, { asin: prod.asin });

  if (!res.ok) {
    prod.lastCollectAt = U.now();
    prod.lastStatus = 'failed';
    s.kwRuns = arr(s.kwRuns);
    s.kwRuns.unshift({
      id: U.id('kwrun'), productId: prod.id, asin: prod.asin, date: date, ok: false,
      error: res.error, credits: 0, at: U.now(), source: 'xydc-mcp'
    });
    store.save(s);
    return { ok: false, error: '西柚 MCP 调用失败：' + res.error, productId: prod.id };
  }

  const list = arr(res.data && res.data.list);
  const byTerm = {};
  list.forEach(function (k) {
    const key = KC.normKw(k.searchTerm);
    byTerm[key] = k;
  });

  /* 逐关键词匹配。MCP 只返回 Top50 内出现过的词；未出现 = 未进入采集范围，不填 0 */
  const rows = [];
  const detail = [];
  kws.forEach(function (kw) {
    const hit = byTerm[KC.normKw(kw.keyword)];
    let rec;
    if (!hit) {
      rec = {
        keywordId: kw.id, keyword: kw.keyword, productId: prod.id,
        site: prod.site, shop: prod.shop, asin: prod.asin, date: date,
        organic: null, organicPage: null, adPos: null,
        status: 'not_in_top50', source: 'xydc-mcp:get_asin_keywords'
      };
    } else {
      const r = parseRanks(hit);
      const hasRank = r.organic !== null || r.adPos !== null;
      rec = {
        keywordId: kw.id, keyword: kw.keyword, productId: prod.id,
        site: prod.site, shop: prod.shop, asin: prod.asin, date: date,
        organic: r.organic, organicPage: r.organicPage, adPos: r.adPos,
        status: hasRank ? 'ranked' : 'found_no_rank',
        source: 'xydc-mcp:get_asin_keywords'
      };
    }
    rows.push(rec);
    detail.push(Object.assign({ statusText: statusText(rec.status) }, rec));
  });

  const saved = KC.saveRankRows(rows, { productId: prod.id, status: 'ok' });

  /* 采集后立即做异常识别 */
  const s2 = store.load();
  const alerts = KC.detectAlerts(s2, prod.id, {});
  const savedAlerts = KC.saveAlerts(alerts);

  /* 记录执行 */
  const s3 = store.load();
  s3.kwRuns = arr(s3.kwRuns);
  const run = {
    id: U.id('kwrun'), productId: prod.id, asin: prod.asin, date: date, ok: true,
    keywordCount: kws.length, matched: rows.filter(function (r) { return r.status !== 'not_in_top50'; }).length,
    ranked: rows.filter(function (r) { return r.status === 'ranked'; }).length,
    credits: res.credits, ms: res.ms, at: U.now(), source: 'xydc-mcp',
    alerts: savedAlerts.added, rowsAdded: saved.added, rowsUpdated: saved.updated,
    /* 未接通的指标如实标注 */
    unavailable: {
      adsApi: KC.SOURCES.amazonAds.need,
      businessReport: KC.SOURCES.businessReport.need
    }
  };
  s3.kwRuns.unshift(run);
  if (s3.kwRuns.length > 200) s3.kwRuns = s3.kwRuns.slice(0, 200);
  store.save(s3);

  return {
    ok: true, run: run, rows: detail,
    summary: {
      total: kws.length,
      matched: run.matched, ranked: run.ranked,
      notInTop50: rows.filter(function (r) { return r.status === 'not_in_top50'; }).length,
      foundNoRank: rows.filter(function (r) { return r.status === 'found_no_rank'; }).length,
      alerts: savedAlerts.added
    },
    credits: res.credits,
    sources: { xydc: 'ok', adsApi: 'unavailable', businessReport: 'unavailable' }
  };
}

function statusText(st) {
  if (st === 'ranked') return '有排名';
  if (st === 'found_no_rank') return '出现但未返回位次';
  return '未进入 Top50 采集范围';
}

/* 采集全部启用产品（供自动任务用） */
async function collectAll() {
  const store = require('./store');
  const s = store.load();
  const prods = arr(s.kwProducts).filter(function (p) { return p.enabled !== false; });
  const out = [];
  let credits = 0;
  for (const p of prods) {
    const r = await collectProduct({ productId: p.id });
    out.push({ productId: p.id, name: p.name, ok: r.ok, error: r.error || '', credits: r.credits || 0 });
    credits += r.credits || 0;
  }
  return { ok: true, products: out.length, credits: credits, results: out };
}

/* Listing 关键词覆盖检查（基于真实 Listing 文本，不调用模型） */
function checkListingCoverage(productId) {
  const store = require('./store');
  const s = store.load();
  const prod = arr(s.kwProducts).find(function (x) { return x.id === productId; });
  if (!prod) return { ok: false, error: '产品不存在' };
  /* 取最近一次竞品监控快照里的自家 Listing（真实采集内容），没有就明确说没有 */
  const snap = arr(s.monitorSnapshots).filter(function (x) { return x.asin === prod.asin && x.site === prod.site; })
    .sort(function (a, b) { return String(b.collectedAt).localeCompare(String(a.collectedAt)); })[0];
  if (!snap) {
    return {
      ok: false,
      error: '未找到该 ASIN 的 Listing 快照。Listing 覆盖分析需要先采集一次 Listing 内容（竞品监控助手的采集会把标题/五点/描述存下来）。',
      need: '请先在asin竞品监控助手里对 ' + prod.asin + ' 执行一次深度采集'
    };
  }
  const title = String(snap.title || '');
  const points = Array.isArray(snap.bullets) ? snap.bullets.join(' ') : String(snap.bullets || '');
  /* 西柚 MCP 的 get_asin_info 不返回描述与 Search Terms：这两列如实标 unavailable，不填 false 冒充「未覆盖」 */
  const descKnown = typeof snap.description === 'string' && snap.description.length > 0;
  const stKnown = typeof snap.searchTerms === 'string' && snap.searchTerms.length > 0;
  const desc = descKnown ? snap.description : '';
  const st = stKnown ? snap.searchTerms : '';
  const kws = arr(s.kwKeywords).filter(function (k) { return k.productId === productId; });
  const s2 = store.load();
  s2.kwListingCoverage = arr(s2.kwListingCoverage);
  const out = [];
  kws.forEach(function (kw) {
    const t = KC.normKw(kw.keyword);
    const inTitle = KC.normKw(title).indexOf(t) >= 0;
    const inPoints = KC.normKw(points).indexOf(t) >= 0;
    const inDesc = descKnown ? (KC.normKw(desc).indexOf(t) >= 0) : null;
    const inST = stKnown ? (KC.normKw(st).indexOf(t) >= 0) : null;
    let suggestion = '保持';
    if (!inTitle && !inPoints && inDesc === null && inST === null) suggestion = '标题与五点均未覆盖，建议补充';
    else if (!inTitle && inPoints) suggestion = '评估标题布局';
    else if (!inTitle && !inPoints) suggestion = '评估内容补充';
    else if (!inPoints) suggestion = '评估五点补充';
    const rec = {
      id: U.id('kwlc'), keywordId: kw.id, productId: productId, asin: prod.asin,
      title: inTitle, points: inPoints, desc: inDesc, searchTerms: inST,
      suggestion: suggestion, checkedAt: U.now(), snapshotId: snap.id,
      dataStatus: {
        title: 'verified', points: 'verified',
        desc: descKnown ? 'verified' : 'unavailable',
        searchTerms: stKnown ? 'verified' : 'unavailable'
      }
    };
    s2.kwListingCoverage.push(rec);
    out.push({ keyword: kw.keyword, keywordZh: kw.keywordZh, title: inTitle, points: inPoints,
      desc: inDesc, searchTerms: inST, suggestion: suggestion,
      descKnown: descKnown, stKnown: stKnown });
  });
  if (s2.kwListingCoverage.length > 2000) s2.kwListingCoverage = s2.kwListingCoverage.slice(-2000);
  store.save(s2);
  return { ok: true, rows: out, snapshotAt: snap.collectedAt, listingTitle: title };
}

module.exports = { collectProduct, collectAll, checkListingCoverage, parseRanks, statusText };
