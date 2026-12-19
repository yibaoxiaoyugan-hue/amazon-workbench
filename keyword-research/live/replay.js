'use strict';
/* 离线重放：用已落盘的西柚原始返回重新解析并补全词池，0 credits。
   用法：node live/replay.js [raw文件名]
   默认 raw/round2_keyword_info.json —— 用户保存的 ABA 周报原始报文。 */
const fs = require('node:fs');
const path = require('node:path');
const { listOf, parseInfoRow, mergeInfo, CTR_UNSOURCE } = require('./parse.js');
const rules = require('../contracts/rules.js');

const ROOT = __dirname;
const RAW = path.join(ROOT, '..', 'raw');
const STATE = path.join(ROOT, 'state.json');
const file = process.argv[2] || 'round2_keyword_info.json';

function run() {
  const fp = path.join(RAW, path.basename(file));
  if (!fs.existsSync(fp)) throw new Error('原始报文不存在：' + fp);
  const envelope = JSON.parse(fs.readFileSync(fp, 'utf8'));
  const inner = envelope.data || envelope;
  const rows = listOf(inner);
  if (!rows.length) throw new Error('原始报文未解析出数据行');
  const infos = rows.map(parseInfoRow).filter(Boolean);
  if (!infos.length) throw new Error('字段映射后无有效行');

  const s = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  const before = {
    abaRank: s.pool.filter(p => p.abaRank !== undefined).length,
    searchVolume: s.pool.filter(p => p.searchVolume !== undefined).length,
    top: s.pool.filter(p => p.topCompetitors && p.topCompetitors.length).length
  };
  mergeInfo(s.pool, infos, rules.normalizeKeyword);
  const after = {
    abaRank: s.pool.filter(p => p.abaRank !== undefined).length,
    searchVolume: s.pool.filter(p => p.searchVolume !== undefined).length,
    top: s.pool.filter(p => p.topCompetitors && p.topCompetitors.length).length
  };
  const first = infos[0] || {};
  s.replay = {
    source: 'raw/' + path.basename(file),
    rows: infos.length,
    cost: 0,
    reportFrom: first.reportFrom || null,
    reportTo: first.reportTo || null,
    ctrPolicy: CTR_UNSOURCE,
    at: new Date().toISOString()
  };
  s.ledger = s.ledger || [];
  s.ledger.push({
    round: 'replay', tool: '原始返回离线重放', cost: 0, ok: true,
    at: new Date().toISOString(), rows: infos.length,
    note: '使用已付费取得的原始报文重新解析，未新增 MCP 调用'
  });
  fs.writeFileSync(STATE, JSON.stringify(s, null, 2), 'utf8');
  console.log(JSON.stringify({ ok: true, file: path.basename(file), parsedRows: infos.length,
    reportFrom: first.reportFrom, reportTo: first.reportTo, before, after,
    poolSize: s.pool.length, spentTotal: s.spentTotal, addedCost: 0 }, null, 2));
}
try { run(); } catch (e) { console.error('重放失败：' + e.message); process.exit(1); }
