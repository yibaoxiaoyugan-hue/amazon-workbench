'use strict';

const { PLACEHOLDER } = require('./adapters');

const CATEGORIES = ['核心词', '属性词', '场景词', '泛词', '待定'];

function normalizeKeyword(value) {
  return String(value === undefined || value === null ? '' : value).trim().toLowerCase();
}

function pick(source, key) {
  if (!source) return PLACEHOLDER;
  const value = source[key];
  if (value === undefined || value === null || value === '') return PLACEHOLDER;
  return value;
}

function dedupe(pools) {
  const map = new Map();
  pools.forEach((pool) => {
    (pool.rows || []).forEach((row) => {
      const key = normalizeKeyword(row.keyword);
      if (!key) return;
      if (!map.has(key)) {
        map.set(key, { keyword: row.keyword, rounds: new Set(), sourceAsins: new Set(),
          upstreamKeywords: new Set(), abaRank: undefined, hits: 0 });
      }
      const entry = map.get(key);
      entry.rounds.add(pool.round);
      if (row.sourceAsin) entry.sourceAsins.add(row.sourceAsin);
      if (row.upstreamKeyword) entry.upstreamKeywords.add(row.upstreamKeyword);
      if (row.abaRank !== undefined) entry.abaRank = row.abaRank;
      entry.hits += 1;
    });
  });
  return Array.from(map.values()).map((entry) => ({
    keyword: entry.keyword,
    rounds: Array.from(entry.rounds).sort(),
    sourceAsins: Array.from(entry.sourceAsins),
    upstreamKeywords: Array.from(entry.upstreamKeywords),
    abaRank: entry.abaRank === undefined ? PLACEHOLDER : entry.abaRank,
    hits: entry.hits
  }));
}

function splitNegatives(rows, rules) {
  const options = rules || {};
  const patterns = options.irrelevantPatterns || [];
  const known = new Set((options.knownNegatives || []).map(normalizeKeyword));
  const relevant = [];
  const negatives = [];
  rows.forEach((row) => {
    const key = normalizeKeyword(row.keyword);
    if (known.has(key)) {
      negatives.push({ keyword: row.keyword, reason: options.knownNegativeReason || '用户提供',
        origin: 'user', rounds: row.rounds || [] });
      return;
    }
    const matched = patterns.find((p) => key.indexOf(normalizeKeyword(p)) >= 0);
    if (matched) {
      negatives.push({ keyword: row.keyword, reason: '命中无关词规则: ' + matched,
        origin: 'rule', rounds: row.rounds || [] });
      return;
    }
    relevant.push(row);
  });
  return { relevant, negatives };
}

function classify(rows, rules) {
  const options = rules || {};
  const groups = [['核心词', options.core || []], ['属性词', options.attribute || []],
    ['场景词', options.scene || []], ['泛词', options.generic || []]];
  return rows.map((row) => {
    const key = normalizeKeyword(row.keyword);
    for (const [label, patterns] of groups) {
      const matched = patterns.find((p) => key.indexOf(normalizeKeyword(p)) >= 0);
      if (matched) {
        return Object.assign({}, row, { category: label,
          categoryReason: '命中分类规则: ' + matched, dataStatus: dataStatus(row) });
      }
    }
    return Object.assign({}, row, { category: '待定',
      categoryReason: '未命中任何分类规则', dataStatus: dataStatus(row) });
  });
}

function dataStatus(row) {
  const missing = ['abaRank', 'searchVolume', 'competition', 'ctr', 'cvr']
    .filter((k) => row[k] === PLACEHOLDER || row[k] === undefined || row[k] === null || row[k] === '');
  if (missing.length === 0) return '完整';
  if (missing.length === 5) return '无外部数据';
  return '部分待补';
}

function attachMetrics(rows, metricsResult) {
  const byKeyword = new Map();
  ((metricsResult && metricsResult.rows) || []).forEach((row) => {
    byKeyword.set(normalizeKeyword(row.keyword), row);
  });
  const source = (metricsResult && metricsResult.source) || PLACEHOLDER;
  return rows.map((row) => {
    const metric = byKeyword.get(normalizeKeyword(row.keyword));
    const out = Object.assign({}, row, {
      searchVolume: pick(metric, 'searchVolume'),
      competition: pick(metric, 'competition'),
      ctr: pick(metric, 'ctr'),
      cvr: pick(metric, 'cvr'),
      metricsSource: metric ? source : PLACEHOLDER
    });
    out.dataStatus = dataStatus(out);
    return out;
  });
}

// 3 轮反查：已展开的 ASIN 不重复展开；ABA 前 3 竞品进入下一轮 frontier
async function runRounds(options) {
  const registry = options.registry;
  const maxRounds = options.maxRounds || 3;
  const pools = [];
  const expandedAsins = new Set();
  let frontier = (options.competitorAsins || []).map((asin) => ({ asin, viaKeyword: null }));

  for (let round = 1; round <= maxRounds; round += 1) {
    const rows = [];
    for (const item of frontier) {
      if (expandedAsins.has(item.asin)) continue;
      expandedAsins.add(item.asin);
      const result = await registry.fetch('D1-reverse-asin', { asin: item.asin, round });
      result.rows.forEach((row) => {
        rows.push(Object.assign({}, row, { sourceAsin: item.asin,
          upstreamKeyword: item.viaKeyword, round }));
      });
    }
    if (round === 1 && (options.seeds || []).length > 0) {
      const seedResult = await registry.fetch('D1-reverse-asin', { seeds: options.seeds, round });
      seedResult.rows.forEach((row) => {
        rows.push(Object.assign({}, row, { sourceAsin: row.sourceAsin || 'seed', round }));
      });
    }
    pools.push({ round, rows });

    const nextFrontier = [];
    for (const row of rows) {
      const abaResult = await registry.fetch('D2-aba-rank', { keyword: row.keyword, round });
      abaResult.rows.forEach((aba) => {
        if (aba.abaRank !== undefined) row.abaRank = aba.abaRank;
        (aba.topCompetitors || []).forEach((asin) => {
          if (expandedAsins.has(asin)) return;
          if (nextFrontier.some((item) => item.asin === asin)) return;
          nextFrontier.push({ asin, viaKeyword: row.keyword });
        });
      });
    }
    frontier = nextFrontier;
  }
  return { pools, expandedAsins: Array.from(expandedAsins) };
}

module.exports = { CATEGORIES, normalizeKeyword, dedupe, splitNegatives, classify,
  attachMetrics, runRounds, dataStatus };
