'use strict';
/* 新品关键词调研：真实执行器接入层。
   所有数据来自工作台内的 keyword-research/live 执行器（西柚 MCP）或用户上传 CSV；
   不生成、不估算任何关键词指标；查询必须在前端报备预算并确认后才会调用。 */
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const mcp = require('./mcp');
const rules = require('../keyword-research/contracts/rules.js');

const ROOT = path.join(__dirname, '..', 'keyword-research');
const LIVE = path.join(ROOT, 'live');
const STATE = path.join(LIVE, 'state.json');
const OUT = path.join(LIVE, 'output');
const FILES = {
  'keyword-library.csv': 'text/csv; charset=utf-8',
  'negative-keywords.csv': 'text/csv; charset=utf-8',
  'pending-confirmation.csv': 'text/csv; charset=utf-8',
  'report.html': 'text/html; charset=utf-8'
};
let running = false;

function loadState() {
  if (!fs.existsSync(STATE)) return { input: {}, rounds: {}, pool: [], spentTotal: 0, ledger: [] };
  return JSON.parse(fs.readFileSync(STATE, 'utf8'));
}
function saveState(s) { fs.writeFileSync(STATE, JSON.stringify(s, null, 2), 'utf8'); }
function fileInfo(name) {
  const p = path.join(OUT, name);
  if (!fs.existsSync(p)) return { name, exists: false, size: 0, updatedAt: null };
  const st = fs.statSync(p);
  return { name, exists: true, size: st.size, updatedAt: st.mtime.toISOString() };
}
function execNode(args) {
  return new Promise((resolve, reject) => {
    cp.execFile(process.execPath, args, { cwd: LIVE, maxBuffer: 24e6, timeout: 240000 },
      function (err, stdout, stderr) {
        if (err) return reject(new Error((stderr || err.message || '执行失败').trim().slice(0, 500)));
        resolve(String(stdout || ''));
      });
  });
}
function metricCoverage(pool) {
  const fields = ['abaRank', 'searchVolume', 'competition', 'competitionTier', 'cvr', 'topCompetitors', 'topClickShares'];
  const out = {};
  fields.forEach(function (f) {
    out[f] = pool.filter(function (p) {
      const v = p[f];
      return v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);
    }).length;
  });
  // CTR 无曝光量来源，恒标「未查（无来源）」，不得计入有来源覆盖
  out.ctr = pool.filter(function (p) { return p.ctr && String(p.ctr).indexOf('未查') < 0; }).length;
  out.ctrUnsourced = pool.filter(function (p) { return !p.ctr || String(p.ctr).indexOf('未查') >= 0; }).length;
  out.reportPeriod = pool.filter(function (p) { return p.reportFrom && p.reportTo; }).length;
  return out;
}
function categories(pool) {
  const m = {};
  pool.forEach(function (p) { const c = p.category || '未分类'; m[c] = (m[c] || 0) + 1; });
  return m;
}
function summary() {
  const s = loadState();
  const pool = s.pool || [];
  return {
    ok: true,
    input: s.input || {},
    spentTotal: s.spentTotal || 0,
    rounds: s.rounds || {},
    poolSize: pool.length,
    sampleRows: pool.slice(0, 12),
    expandedAsins: s.expandedAsins || [],
    coverage: metricCoverage(pool),
    categories: categories(pool),
    ledger: (s.ledger || []).slice(-40).reverse(),
    replay: s.replay || null,
    rawSampleNote: (s.rawSamples || []).length ? ('已保存 ' + s.rawSamples.length + ' 份真实字段样本') : (s.replay ? ('已按原始报文离线重放 ' + s.replay.rows + ' 行，0 credits') : '尚无字段样本'),
    files: Object.keys(FILES).map(fileInfo),
    source: '西柚 MCP（get_asin_keywords / get_keyword_info）＋ 用户 CSV 平替导入',
    ruleStatus: '相关性/否定词/分类规则为技能推断项，非官方口径，需人工复核'
  };
}
function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  const src = String(text || '').replace(/^\ufeff/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell.trim()); cell = ''; }
    else if (c === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows.filter(function (r) { return r.some(function (x) { return x !== ''; }); });
}
const FIELD_ALIAS = {
  keyword: ['keyword', '关键词', '搜索词', 'search term', 'searchterm', '搜索词文本', 'キーワード'],
  keywordZh: ['keywordzh', '中文', '中文翻译', 'chinese', '翻译'],
  searchVolume: ['searchvolume', '搜索量', 'volume', '周搜索量', 'searchfrequency'],
  abaRank: ['abaranke', 'aba排名', 'abarank', 'rank', '排名', 'searchfrequencyrank'],
  competition: ['competition', '竞争度', '竞争程度', 'competitivedifficulty'],
  ctr: ['ctr', '点击率', 'clickthroughrate'],
  cvr: ['cvr', '转化率', 'conversionrate'],
  topCompetitors: ['topcompetitors', 'top3竞品', '竞品', 'top3', 'topasins']
};
function findField(head, key) {
  const aliases = FIELD_ALIAS[key] || [];
  for (let i = 0; i < head.length; i++) {
    const h = String(head[i]).toLowerCase().replace(/\s|\(.*\)/g, '');
    if (aliases.some(function (a) { return h === a.toLowerCase() || h.indexOf(a.toLowerCase()) >= 0; })) return i;
  }
  return -1;
}
async function importCsv(p) {
  const text = String(p.text || '');
  if (!text.trim()) return { ok: false, error: 'CSV 内容为空' };
  const rows = parseCsv(text);
  if (rows.length < 2) return { ok: false, error: 'CSV 至少需要表头和一行数据' };
  const head = rows[0];
  const idx = {};
  Object.keys(FIELD_ALIAS).forEach(function (f) { idx[f] = findField(head, f); });
  if (idx.keyword < 0) return { ok: false, error: '未识别到关键词列（支持 keyword / 关键词 / 搜索词 / search term）' };
  const s = loadState();
  const pool = s.pool || [];
  const map = new Map(pool.map(function (x) { return [rules.normalizeKeyword(x.keyword), x]; }));
  let added = 0, updated = 0;
  for (let i = 1; i < rows.length; i++) {
    const cells = rows[i];
    const kw = String(cells[idx.keyword] || '').trim();
    if (!kw) continue;
    const k = rules.normalizeKeyword(kw);
    let item = map.get(k);
    if (!item) {
      item = { keyword: kw, rounds: [], sourceAsins: [], upstreamKeywords: [], source: '手工CSV' };
      map.set(k, item); pool.push(item); added++;
    } else updated++;
    if (item.rounds.indexOf('csv') < 0) item.rounds.push('csv');
    ['keywordZh', 'searchVolume', 'abaRank', 'competition', 'ctr', 'cvr'].forEach(function (f) {
      const v = idx[f] >= 0 ? String(cells[idx[f]] || '').trim() : '';
      if (v && (item[f] === undefined || item[f] === null || item[f] === '')) item[f] = v;
    });
    if (idx.topCompetitors >= 0 && cells[idx.topCompetitors]) {
      item.topCompetitors = String(cells[idx.topCompetitors]).split(/[|；;、]/).map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 3);
    }
  }
  s.pool = pool;
  s.ledger = s.ledger || [];
  s.ledger.push({ round: 'csv', tool: '手工CSV导入', cost: 0, ok: true, at: new Date().toISOString(), rows: added + updated });
  saveState(s);
  await regenerate();
  return { ok: true, added, updated, total: pool.length, cost: 0, files: Object.keys(FILES).map(fileInfo) };
}
async function regenerate() {
  try { await execNode([path.join(LIVE, 'export.js')]); } catch (e) { /* 导出失败由文件状态反映 */ }
}
async function runRound(p) {
  if (running) return { ok: false, error: '已有轮次正在执行，请等待完成' };
  const n = Number(p.round);
  const cap = Number(p.cap);
  if ([1, 2, 3].indexOf(n) < 0) return { ok: false, error: '轮次只能是 1、2 或 3' };
  if (!isFinite(cap) || cap < 1 || cap > 200) return { ok: false, error: '积分上限须为 1~200 之间的数字' };
  if (p.input && typeof p.input === 'object') {
    const s = loadState();
    const inp = s.input || {};
    ['asin', 'site', 'product'].forEach(function (k) {
      if (p.input[k] !== undefined) inp[k] = String(p.input[k]).trim();
    });
    s.input = inp;
    saveState(s);
  }
  running = true;
  try {
    const out = await execNode([path.join(LIVE, 'run.js'), 'round' + n, '--cap', String(cap)]);
    let result;
    try {
      // 执行器输出是多行 pretty JSON，须整体解析，不能只取最后一行
      result = JSON.parse(out.trim());
    } catch (e) { return { ok: false, error: '执行器返回无法解析：' + out.slice(0, 300) }; }
    await regenerate();
    return { ok: true, result, files: Object.keys(FILES).map(fileInfo), summary: summary() };
  } finally { running = false; }
}
async function replay(p) {
  if (running) return { ok: false, error: '已有任务在执行，请稍后' };
  const name = path.basename(String(p.file || 'round2_keyword_info.json'));
  if (!/^[A-Za-z0-9_.-]+\.json$/.test(name)) return { ok: false, error: '文件名不合法' };
  const fp = path.join(ROOT, 'raw', name);
  if (!fs.existsSync(fp)) return { ok: false, error: '原始报文不存在：' + name };
  running = true;
  try {
    const out = await execNode([path.join(LIVE, 'replay.js'), name]);
    let result;
    try { result = JSON.parse(out.trim()); }
    catch (e) { return { ok: false, error: '重放返回无法解析：' + out.slice(0, 300) }; }
    await regenerate();
    return { ok: true, result, summary: summary() };
  } finally { running = false; }
}
async function quota() {
  try {
    const raw = await mcp.getQuota();
    const d = raw || {}, monthly = d.monthly || {}, weekly = d.weekly || {};
    return {
      ok: true,
      quota: {
        planName: d.planName || d.planId || '—',
        monthly: { limit: monthly.limit, used: monthly.used, remaining: monthly.remaining, resetTime: monthly.resetTime },
        weekly: { limit: weekly.limit, used: weekly.used, remaining: weekly.remaining, resetTime: weekly.resetTime },
        maxSingleCall: d.maxSingleCall,
        totalAvailable: d.totalAvailable
      }
    };
  } catch (e) { return { ok: false, error: '额度查询失败：' + e.message }; }
}
function exportFile(p) {
  const name = String(p.file || '');
  if (!Object.prototype.hasOwnProperty.call(FILES, name)) return { ok: false, error: '不支持的文件' };
  const fp = path.join(OUT, name);
  if (!fs.existsSync(fp)) return { ok: false, error: '文件尚未生成，请先执行调研或导入 CSV' };
  return { ok: true, file: name, mime: FILES[name], content: fs.readFileSync(fp, 'utf8') };
}
function allRows() {
  const s = loadState();
  return { ok: true, rows: s.pool || [], spentTotal: s.spentTotal || 0 };
}

async function handle(action, p) {
  p = p || {};
  switch (action) {
    case 'keyword-research.state': return summary();
    case 'keyword-research.quota': return quota();
    case 'keyword-research.run': return runRound(p);
    case 'keyword-research.importCsv': return importCsv(p);
    case 'keyword-research.export': return exportFile(p);
    case 'keyword-research.rows': return allRows();
    case 'keyword-research.replay': return replay(p);
    default: return null;
  }
}

module.exports = { handle, summary, ROOT, LIVE };
