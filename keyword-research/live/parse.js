'use strict';
/* 西柚 MCP 返回解析：真实返回是列式结构 { columns:[...], rows:[[...]] }，
   而非对象数组。字段名带点号（abaReport.searchFrequencyRank），Top3 也是嵌套列式。
   本模块只做字段映射，不计算、不估算、不填补。 */

const PLACEHOLDER = '待补';
const CTR_UNSOURCE = '未查（无来源）';

function pick(o, keys) {
  for (const k of keys) {
    // 列式表展开后键名本身带点号：o['abaReport.searchFrequencyRank']
    if (o && o[k] !== undefined && o[k] !== null && o[k] !== '') return o[k];
    if (k.indexOf('.') >= 0) {
      // 嵌套对象：x.abaReport.searchFrequencyRank
      let v = o;
      for (const part of k.split('.')) { v = v && v[part]; }
      if (v !== undefined && v !== null && v !== '') return v;
    }
  }
  return undefined;
}
function num(v) {
  if (v === undefined || v === null || v === '') return undefined;
  const n = Number(v);
  return isFinite(n) ? n : undefined;
}
function isTabular(o) { return !!o && Array.isArray(o.columns) && Array.isArray(o.rows); }
// 列式 → 对象数组；嵌套列式同样展开
function tabularRows(o) {
  if (!isTabular(o)) return [];
  const cols = o.columns;
  return o.rows.map(function (r) {
    const obj = {};
    cols.forEach(function (c, i) { obj[c] = r[i]; });
    return obj;
  });
}
function listOf(raw) {
  if (isTabular(raw)) return tabularRows(raw);
  const keys = ['list', 'keywords', 'items', 'entities', 'results', 'records', 'data'];
  let o = raw;
  for (let d = 0; d < 4 && o; d++) {
    for (const k of keys) if (isTabular(o[k])) return tabularRows(o[k]);
    for (const k of keys) if (Array.isArray(o[k])) return o[k];
    o = o.data || o.result;
  }
  return [];
}
// Top3 ASIN 列式：{columns:['asin','clickShare','conversionShare'], rows:[...]}
function parseTopAsins(v) {
  // 两种真实形态：列式 {columns,rows} / 对象数组 [{asin,clickShare,...}]
  const rows = Array.isArray(v) ? v : tabularRows(v);
  const out = [];
  rows.slice(0, 3).forEach(function (r) {
    const asin = pick(r, ['asin', 'primaryAsin']);
    if (!asin) return;
    out.push({
      asin: String(asin).trim(),
      clickShare: pick(r, ['clickShare', 'click_share']) || null,
      conversionShare: pick(r, ['conversionShare', 'conversion_share']) || null
    });
  });
  return out;
}
function parseReverseRow(x) {
  const kw = pick(x, ['searchTerm', 'keyword', 'term', 'word', 'searchTermText', 'query', 'searchTermName']);
  if (!kw) return null;
  const ranks = tabularRows(x.ranks);
  const firstRank = ranks[0] || {};
  return {
    keyword: String(kw).trim(),
    keywordZh: pick(x, ['searchTermZh', 'zh', 'translation', 'chinese']) || null,
    orRank: num(pick(firstRank, ['totalRank', 'orRank', 'organicRank', 'naturalRank', 'ranking'])),
    spRank: num(pick(x, ['spRank', 'adRank', 'advertisingRank'])),
    traffic: num(pick(x, ['trafficSummary.traffic.total', 'traffic', 'totalTraffic', 'trafficVolume', 'trafficShare']))
  };
}
function parseInfoRow(x) {
  const kw = pick(x, ['searchTerm', 'keyword', 'term', 'word', 'searchTermText']);
  if (!kw) return null;
  const top = parseTopAsins(pick(x, ['abaReport.topAsins', 'topAsins', 'topCompetitors', 'top3']));
  return {
    keyword: String(kw).trim(),
    keywordZh: pick(x, ['searchTermZh', 'zh', 'translation', 'chinese']) || null,
    abaRank: num(pick(x, ['abaReport.searchFrequencyRank', 'searchFrequencyRank', 'abaRank', 'ranking', 'rank'])),
    searchVolume: num(pick(x, ['abaReport.weeklySearchVolume', 'weeklySearchVolume', 'searchVolume', 'volume', 'searchFrequency'])),
    competition: num(pick(x, ['competitiveDifficulty', 'competition'])) !== undefined
      ? num(pick(x, ['competitiveDifficulty', 'competition']))
      : (pick(x, ['competitiveDifficultyTier', 'competitionLevel', 'competition']) || null),
    competitionTier: pick(x, ['competitiveDifficultyTier', 'competitionTier']) || null,
    cvr: num(pick(x, ['clickConversionRate', 'cvr', 'conversionRate'])),
    cpc: num(pick(x, ['costPerClick.value', 'cpc', 'costPerClick'])),
    organicRotation: num(pick(x, ['organicRotation'])),
    reportFrom: pick(x, ['abaReport.reportFromDate', 'reportFromDate']) || null,
    reportTo: pick(x, ['abaReport.reportToDate', 'reportToDate']) || null,
    topCompetitors: top.map(function (t) { return t.asin; }),
    topClickShares: top.map(function (t) { return t.clickShare || ''; }),
    topConversionShares: top.map(function (t) { return t.conversionShare || ''; }),
    // 参考 CTR = 点击 ÷ 曝光；当前西柚 MCP 62 个工具无曝光量字段，无来源，绝不估算
    ctr: CTR_UNSOURCE
  };
}
function mergePool(pool, rows, round, asin, normalizeKeyword) {
  const norm = normalizeKeyword || function (s) { return String(s || '').trim().toLowerCase().replace(/\s+/g, ''); };
  const map = new Map(pool.map(function (p) { return [norm(p.keyword), p]; }));
  rows.forEach(function (r) {
    if (!r || !r.keyword) return;
    const k = norm(r.keyword);
    let p = map.get(k);
    if (!p) { p = { keyword: r.keyword, rounds: [], sourceAsins: [], upstreamKeywords: [] }; map.set(k, p); pool.push(p); }
    if (p.rounds.indexOf(round) < 0) p.rounds.push(round);
    if (asin && p.sourceAsins.indexOf(asin) < 0) p.sourceAsins.push(asin);
    if (r.orRank !== undefined && p.orRank === undefined) p.orRank = r.orRank;
    if (r.spRank !== undefined && p.spRank === undefined) p.spRank = r.spRank;
    if (r.traffic !== undefined && p.traffic === undefined) p.traffic = r.traffic;
    if (r.keywordZh && !p.keywordZh) p.keywordZh = r.keywordZh;
  });
  return pool;
}
function mergeInfo(pool, infos, normalizeKeyword) {
  const norm = normalizeKeyword || function (s) { return String(s || '').trim().toLowerCase().replace(/\s+/g, ''); };
  const map = new Map(infos.map(function (i) { return [norm(i.keyword), i]; }));
  const fields = ['abaRank', 'searchVolume', 'competition', 'competitionTier', 'cvr', 'cpc',
    'organicRotation', 'reportFrom', 'reportTo', 'ctr'];
  pool.forEach(function (p) {
    const i = map.get(norm(p.keyword));
    if (!i) return;
    fields.forEach(function (k) {
      if (i[k] !== undefined && i[k] !== null && i[k] !== '') p[k] = i[k];
    });
    if (i.keywordZh && !p.keywordZh) p.keywordZh = i.keywordZh;
    if (i.topCompetitors && i.topCompetitors.length) {
      p.topCompetitors = i.topCompetitors;
      p.topClickShares = i.topClickShares;
      p.topConversionShares = i.topConversionShares;
    }
  });
}
module.exports = {
  PLACEHOLDER, CTR_UNSOURCE, pick, num, isTabular, tabularRows, listOf,
  parseReverseRow, parseInfoRow, parseTopAsins, mergePool, mergeInfo
};
