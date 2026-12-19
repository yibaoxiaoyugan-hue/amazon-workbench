'use strict';
// 逐轮执行器：每轮独立命令，严格按 --cap 预算上限调用西柚 MCP，调用后如实上报消耗。
// 用法：
//   node live/run.js round1 --cap 10
//   node live/run.js round2 --cap 30
//   node live/run.js round3 --cap 30
//   node live/run.js status
const path = require('node:path');
const fs = require('node:fs');
const { callTool } = require('./mcp-source.js');
const { PLACEHOLDER } = require('../contracts/adapters.js');
const rules = require('../contracts/rules.js');

const ROOT = __dirname;
const STATE = path.join(ROOT, 'state.json');
const SITE = 'jp';
const ASIN = 'B0DT4RGDSJ';
const PRODUCT = '25000mAh 笔记本充电宝（未上架）';

function load() {
  if (fs.existsSync(STATE)) return JSON.parse(fs.readFileSync(STATE, 'utf8'));
  return {
    input: { site: SITE, asin: ASIN, product: PRODUCT, createdAt: new Date().toISOString() },
    rounds: {},
    pool: [],
    expandedAsins: [ASIN],
    spentTotal: 0,
    ledger: []
  };
}
function save(s) { fs.writeFileSync(STATE, JSON.stringify(s, null, 2), 'utf8'); }

// 统一解析器：西柚返回为列式表（columns/rows），字段带点号，Top3 为嵌套列式
const P = require('./parse.js');
const { pick, num, listOf, parseReverseRow, parseInfoRow } = P;
const mergePool = (pool, rows, round, asin) => P.mergePool(pool, rows, round, asin, rules.normalizeKeyword);
const mergeInfo = (pool, infos) => P.mergeInfo(pool, infos, rules.normalizeKeyword);
function chunk(a, n) { const out = []; for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n)); return out; }

async function runRound(n, cap) {
  const s = load();
  const input = s.input || {};
  const site = input.site || SITE;
  const asin = input.asin || ASIN;
  if (s.rounds[String(n)] && s.rounds[String(n)].status === 'done') {
    console.log(JSON.stringify({ round: n, alreadyDone: true, spent: s.rounds[String(n)].spent }));
    return;
  }
  const budget = { cap, spent: 0, calls: [] };
  const doCall = async (tool, args, intent) => {
    if (budget.spent >= cap) { budget.calls.push({ tool, skipped: '预算上限已达，跳过' }); return null; }
    const r = await callTool(tool, args, intent, cap - budget.spent);
    budget.spent += (r.cost || 0);
    budget.calls.push({
      tool, cost: r.cost, ok: r.ok, error: r.error || null,
      overCap: !!r.overCap, keywords: (args.keywords || []).length || undefined, asin: args.asin
    });
    s.ledger.push({ round: n, tool, cost: r.cost, ok: r.ok, at: new Date().toISOString() });
    return r.ok ? r.raw : null;
  };

  if (n === 1) {
    // Step1：反查竞品 ASIN 近 7 天流量词
    const raw = await doCall('get_asin_keywords', { asin, country: site, page_size: 200 },
      '第1轮：反查竞品 ASIN 近7天流量词，建立初始词池');
    if (raw) {
      const rows = listOf(raw).map(parseReverseRow).filter(Boolean);
      mergePool(s.pool, rows, 1, asin);
      s.rounds['1'] = { status: 'done', cap, spent: budget.spent, calls: budget.calls,
        rawKeys: Object.keys(raw || {}).slice(0, 12), parsed: rows.length,
        sample: listOf(raw).slice(0, 2) };
    } else {
      s.rounds['1'] = { status: 'failed', cap, spent: budget.spent, calls: budget.calls };
    }
  } else {
    // Step2：先批量查指标 + Top3 竞品（D2/D3 同源），再对 Top3 新竞品反查扩词
    const words = s.pool.map(p => p.keyword).filter(Boolean);
    const batches = chunk(words, 100).slice(0, 3);
    let infos = [];
    for (const b of batches) {
      const raw = await doCall('get_keyword_info', { keywords: b, country: site },
        '第' + n + '轮：批量补齐 ABA 排名/搜索量/竞争度/点击率/转化率并取 Top3 竞品');
      if (raw) {
        infos.push(...listOf(raw).map(parseInfoRow).filter(Boolean));
        // 保存真实字段结构样本，供字段映射修正时核对（不再重复盲猜）
        s.rawSamples = (s.rawSamples || []).concat([{
          tool: 'get_keyword_info', keys: Object.keys(raw), sample: listOf(raw).slice(0, 2)
        }]).slice(-4);
      }
    }
    mergeInfo(s.pool, infos);
    const expanded = new Set(s.expandedAsins || [asin]);
    const newAsins = [];
    infos.forEach(i => (i.topCompetitors || []).forEach(a => {
      if (a && !expanded.has(a) && newAsins.indexOf(a) < 0) newAsins.push(a);
    }));
    const picked = newAsins.slice(0, 5);
    for (const a of picked) {
      const raw = await doCall('get_asin_keywords', { asin: a, country: site, page_size: 100 },
        '第' + n + '轮：反查 ABA Top3 新竞品的流量词，继续扩展词池');
      if (raw) mergePool(s.pool, listOf(raw).map(parseReverseRow).filter(Boolean), n, a);
      expanded.add(a);
    }
    s.expandedAsins = Array.from(expanded);
    s.rounds[String(n)] = { status: 'done', cap, spent: budget.spent, calls: budget.calls,
      infoRows: infos.length, newAsins: picked,
      rawKeys: infos.length ? Object.keys(infos[0]).slice(0, 14) : [] };
  }
  s.spentTotal += budget.spent;
  save(s);
  console.log(JSON.stringify({
    round: n, cap, spent: budget.spent,
    overCap: budget.calls.some(c => c.overCap),
    calls: budget.calls,
    poolSize: s.pool.length,
    spentTotal: s.spentTotal
  }, null, 2));
}

const cmd = process.argv[2];
const ci = process.argv.indexOf('--cap');
const cap = ci >= 0 ? Number(process.argv[ci + 1]) : null;
if (/^round[123]$/.test(cmd || '')) {
  if (!cap || cap <= 0) { console.error('必须提供 --cap <积分上限>'); process.exit(1); }
  runRound(Number(cmd.slice(5)), cap).catch(e => { console.error('执行失败: ' + e.message); process.exit(1); });
} else if (cmd === 'status') {
  const s = load();
  console.log(JSON.stringify({ input: s.input, spentTotal: s.spentTotal, poolSize: s.pool.length,
    expandedAsins: s.expandedAsins, rounds: s.rounds, ledger: s.ledger }, null, 2));
} else {
  console.log('用法: node live/run.js round1|round2|round3 --cap <上限> | status');
}
