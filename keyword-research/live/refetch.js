'use strict';
/* 补拉 get_keyword_info：用修正后的解析器重新取指标（含完整原始报文落盘）。
   用法：node live/refetch.js --cap 30
   严格预算硬上限；只补指标，不新增关键词、不重新反查。 */
const path = require('node:path');
const fs = require('node:fs');
const { callTool } = require('./mcp-source.js');
const { listOf, parseInfoRow, mergeInfo } = require('./parse.js');
const rules = require('../contracts/rules.js');

const ROOT = __dirname;
const STATE = path.join(ROOT, 'state.json');
const RAW = path.join(ROOT, '..', 'raw');
const SITE_HINT = 'jp';

function chunk(a, n) { const out = []; for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n)); return out; }

async function refetch(cap) {
  const s = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  const site = (s.input && s.input.site) || SITE_HINT;
  const words = (s.pool || []).map(p => p.keyword).filter(Boolean);
  const batches = chunk(words, 100);
  const budget = { cap, spent: 0, calls: [] };
  const infos = [];
  const rawSaved = [];
  for (let i = 0; i < batches.length; i++) {
    if (budget.spent >= cap) {
      budget.calls.push({ batch: i + 1, skipped: '预算上限已达' });
      break;
    }
    const r = await callTool('get_keyword_info', { keywords: batches[i], country: site },
      '第3轮补拉：按真实字段重新获取 ABA 排名/搜索量/Top3 ASIN 与份额', cap - budget.spent);
    budget.spent += (r.cost || 0);
    budget.calls.push({ batch: i + 1, keywords: batches[i].length, cost: r.cost, ok: r.ok,
      overCap: !!r.overCap, error: r.error || null });
    s.ledger.push({ round: '3b', tool: 'get_keyword_info', cost: r.cost, ok: r.ok,
      at: new Date().toISOString(), rows: batches[i].length });
    if (r.ok && r.raw) {
      const rows = listOf(r.raw);
      const parsed = rows.map(parseInfoRow).filter(Boolean);
      infos.push(...parsed);
      rawSaved.push({ batch: i + 1, keywords: batches[i].length, raw: r.raw });
    }
  }
  mergeInfo(s.pool, infos, rules.normalizeKeyword);
  if (!fs.existsSync(RAW)) fs.mkdirSync(RAW, { recursive: true });
  fs.writeFileSync(path.join(RAW, 'round3b_keyword_info_full.json'),
    JSON.stringify({ savedAt: new Date().toISOString(), site, calls: budget.calls, payloads: rawSaved }, null, 2), 'utf8');
  s.spentTotal = (s.spentTotal || 0) + budget.spent;
  s.refetch = { at: new Date().toISOString(), cap, spent: budget.spent, rows: infos.length,
    source: 'raw/round3b_keyword_info_full.json' };
  fs.writeFileSync(STATE, JSON.stringify(s, null, 2), 'utf8');
  console.log(JSON.stringify({ ok: true, cap, spent: budget.spent, overCap: budget.calls.some(c => c.overCap),
    calls: budget.calls, parsedRows: infos.length, spentTotal: s.spentTotal,
    coverage: {
      abaRank: s.pool.filter(p => p.abaRank !== undefined).length,
      searchVolume: s.pool.filter(p => p.searchVolume !== undefined).length,
      top: s.pool.filter(p => p.topCompetitors && p.topCompetitors.length).length
    } }, null, 2));
}
const ci = process.argv.indexOf('--cap');
const cap = ci >= 0 ? Number(process.argv[ci + 1]) : NaN;
if (!isFinite(cap) || cap < 1 || cap > 200) { console.error('必须提供 --cap <1~200>'); process.exit(1); }
refetch(cap).catch(e => { console.error('补拉失败：' + e.message); process.exit(1); });
