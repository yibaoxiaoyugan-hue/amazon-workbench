/* AI Listing 诊断：确定性计算 + 真实流程回归测试 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.error('  ✗ ' + name + ' :: ' + e.message); fail++; }
}
const diag = require('../lib/listing-diagnosis');

console.log('\n[AI Listing 诊断 · 确定性引擎]');

const baseSnapshot = {
  title: 'Northfield Shower Caddy Corner Shelf, 3 Tier Bathroom Organizer Shelves, Stainless Steel Storage Rack, Black',
  bullets: ['STAINLESS STEEL: Rust resistant material for wet areas', 'EASY INSTALL: Adhesive pads, no drilling required'],
  description: '', images: ['a', 'b'], aplus: { available: true, modules: 2 }, category: 'Bath > Shower Caddies'
};

test('漏斗四象限：流量稳定但转化下降判为 B', () => {
  const f = diag.analyzeFunnel({ current: { sessions: 9820, cvr: 0.098 }, previous: { sessions: 9640, cvr: 0.112 } });
  assert.ok(f.pattern.indexOf('B') === 0, f.pattern);
  assert.ok(f.detail.indexOf('Listing') >= 0);
});
test('漏斗四象限：流量下降但转化稳定判为 A', () => {
  const f = diag.analyzeFunnel({ current: { sessions: 8000, cvr: 0.1 }, previous: { sessions: 9800, cvr: 0.101 } });
  assert.ok(f.pattern.indexOf('A') === 0, f.pattern);
});
test('缺少 Sessions 或 CVR 时不做定性', () => {
  const f = diag.analyzeFunnel({ current: { cvr: 0.09 }, previous: {} });
  assert.strictEqual(f.pattern, '数据不足');
});
test('关键词覆盖识别高转化未覆盖词，支持词形近似', () => {
  const kws = diag.analyzeKeywords([
    { keyword: 'rustproof shower caddy', adOrders: 41, clicks: 380, status: '已获取' },
    { keyword: 'stainless steel shelf', adOrders: 12, clicks: 100, status: '已获取' }
  ], baseSnapshot);
  assert.strictEqual(kws[0].title, false, '标题未覆盖 rustproof');
  assert.strictEqual(kws[0].bullets, false, '五点未覆盖完整短语');
  assert.ok(kws[0].relevance === '高');
  assert.ok(kws[1].title === true || kws[1].bullets === true, '近义词组应被识别');
});
test('UTF-8 字节计算而非字符数', () => {
  assert.strictEqual(diag.utf8Bytes('搜索词'), 9);
  assert.strictEqual(diag.utf8Bytes('abc'), 3);
});
test('解析 Business Reports CSV 并读取真实 CVR', () => {
  const r = diag.parseFunnelCsv('Date,Sessions,Page Views,Units Ordered,Unit Session Percentage,Buy Box Percentage\n2026-11-01,1000,2500,120,12%,99%');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.current.sessions, 1000);
  assert.strictEqual(r.current.cvr, 0.12);
  assert.strictEqual(r.current.cvrEstimated, false);
});
test('两期 CSV 按日期间隔拆分并各自汇总真实指标', () => {
  const csv = 'Date,Sessions,Page Views,Units Ordered,Unit Session Percentage,Buy Box Percentage\n' +
    '2026-10-01,10000,25000,1120,11.2%,99%\n2026-10-02,9800,24000,1078,11%,98%\n' +
    '2026-11-01,10200,26000,1000,9.8%,99%\n2026-11-02,10100,25500,990,9.8%,99%\n';
  const r = diag.parseFunnelCsv(csv);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.hasTwoPeriods, true);
  assert.strictEqual(r.current.sessions, 20300);
  assert.strictEqual(r.previous.sessions, 19800);
  assert.strictEqual(r.current.units, 1990);
  assert.strictEqual(r.previous.units, 2198);
  assert.strictEqual(r.current.cvr, 0.098);
  assert.strictEqual(r.previous.cvr, 0.111);
  assert.ok(r.splitReason.indexOf('日期间隔') >= 0, r.splitReason);
});
test('独立前期 CSV 覆盖拆分结果', () => {
  const current = 'Date,Sessions,Units Ordered,Unit Session Percentage\n2026-11-01,10000,980,9.8%';
  const previous = 'Date,Sessions,Units Ordered,Unit Session Percentage\n2026-10-01,10000,1120,11.2%';
  const r = diag.parseFunnelCsv(current, previous);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.hasTwoPeriods, true);
  assert.strictEqual(r.previous.sessions, 10000);
  assert.strictEqual(r.previous.cvr, 0.112);
  assert.ok(r.splitReason.indexOf('独立前期') >= 0);
});
test('只有一期时 previous 为 null 且明确说明，不编造前期', () => {
  const r = diag.parseFunnelCsv('Date,Sessions,Units Ordered,Unit Session Percentage\n2026-11-01,10000,980,9.8%');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.previous, null);
  assert.strictEqual(r.hasTwoPeriods, false);
  assert.ok(r.splitReason.indexOf('未识别到两期') >= 0);
  const f = diag.analyzeFunnel({ current: r.current, previous: r.previous || {} });
  assert.strictEqual(f.pattern, '数据不足');
});
test('日期连续时按时间顺序对半拆分', () => {
  const csv = 'Date,Sessions,Units Ordered,Unit Session Percentage\n' +
    '2026-11-01,9000,900,10%\n2026-11-02,9100,910,10%\n2026-11-03,9200,920,10%\n2026-11-04,9300,930,10%';
  const r = diag.parseFunnelCsv(csv);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.hasTwoPeriods, true);
  assert.strictEqual(r.current.sessions, 18500);
  assert.strictEqual(r.previous.sessions, 18100);
  assert.ok(r.splitReason.indexOf('对半') >= 0, r.splitReason);
});
test('两期数据导入后漏斗按 ±3% 真正定性为 B', () => {
  const csv = 'Date,Sessions,Page Views,Units Ordered,Unit Session Percentage,Buy Box Percentage\n' +
    '2026-10-01,10000,25000,1120,11.2%,99%\n2026-10-02,9800,24000,1078,11%,98%\n' +
    '2026-11-01,10200,26000,1000,9.8%,99%\n2026-11-02,10100,25500,990,9.8%,99%\n';
  const r = diag.parseFunnelCsv(csv);
  const f = diag.analyzeFunnel({ current: r.current, previous: r.previous });
  assert.ok(f.pattern.indexOf('B') === 0, f.pattern + ' / ' + JSON.stringify({ s: f.rows[0].changePct, c: f.rows[3].changePct }));
});
test('CVR 列缺失时按 Units÷Sessions 计算并标注估算，不冒充官方口径', () => {
  const r = diag.parseFunnelCsv('Date,Sessions,Units Ordered\n2026-11-01,1000,120');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.current.cvrEstimated, true);
  assert.ok(r.current.cvrSource.indexOf('估算') >= 0);
});
test('解析 SP Search Term Report CSV', () => {
  const r = diag.parseSearchTermCsv('Customer Search Term,Impressions,Clicks,Orders\nshower caddy,1000,50,7');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.list[0].adOrders, 7);
});
test('AI Schema 校验拒绝缺字段与非法枚举', () => {
  const good = [{ finding_id: 'f1', issue_type: 'funnel', severity: 'P1', evidence: ['x'], source: 'mcp',
    confidence: '高', recommendation: 'r', proposed_content: null, risk: '', review_status: '待审核' }];
  assert.strictEqual(diag.validateAiPayload(good).ok, true);
  const bad = JSON.parse(JSON.stringify(good)); delete bad[0].risk;
  assert.strictEqual(diag.validateAiPayload(bad).ok, false);
  bad[0].risk = ''; bad[0].severity = 'P9';
  assert.strictEqual(diag.validateAiPayload(bad).ok, false);
});
test('无证据时禁止输出防锈声明', () => {
  const task = { snapshot: baseSnapshot, suggestions: { title: { proposed: 'Rustproof Shower Caddy' }, highlight: { proposed: '' }, bullets: [] },
    funnel: { rows: [] }, evidence: [] };
  const risks = diag.buildRisks(task);
  assert.ok(risks.some(function (r) { return r.id === 'risk_claim_rust'; }));
});

console.log('\n[AI Listing 诊断 · 端到端流程]');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'diag-test-'));
/* 新克隆仓库不含被 gitignore 的 data/ 目录；用程序自身的空库结构兜底。
   本测试自行创建诊断任务，不依赖历史业务数据。 */
const sourceDb = path.join(__dirname, '..', 'data', 'db.json');
const sourceSec = path.join(__dirname, '..', 'data', 'secrets.json');
if (fs.existsSync(sourceDb)) fs.copyFileSync(sourceDb, path.join(tmp, 'db.json'));
else fs.writeFileSync(path.join(tmp, 'db.json'), JSON.stringify(require('../lib/store').defaultState()));
if (fs.existsSync(sourceSec)) fs.copyFileSync(sourceSec, path.join(tmp, 'secrets.json'));
process.env.LI_DATA_DIR = tmp;
const { dispatch } = require('../server');
let taskId = '';

(async function () {
  const demo = {
    asin: 'B0D1NFH001', site: 'US', mode: 'demo',
    snapshot: Object.assign({}, baseSnapshot, { parentAsin: 'B0D1NFH000', childAsins: ['B0D1NFH001'], searchTerms: 'shower caddy corner shelf' }),
    funnelRaw: { current: { sessions: 9820, pageViews: 21000, units: 962, cvr: 0.098, buyBox: 0.98,
      sessionsStatus: '演示数据', cvrStatus: '演示数据' }, previous: { sessions: 9640, cvr: 0.112 } },
    keywordsRaw: [{ keyword: 'rustproof shower caddy', adOrders: 41, clicks: 380, status: '演示数据' }]
  };
  const started = await dispatch('diagnosis.start', demo);
  test('演示诊断任务创建成功且标记 demo', function () {
    assert.strictEqual(started.ok, true, started.error || '');
    assert.strictEqual(started.task.mode, 'demo');
    taskId = started.task.id;
    assert.ok(started.task.funnel.pattern.indexOf('B') === 0);
    assert.ok(started.task.findings.length >= 2);
  });
  const exported = await dispatch('diagnosis.export', { id: taskId });
  test('报告导出包含演示数据警告与证据', function () {
    assert.strictEqual(exported.ok, true);
    assert.ok(exported.markdown.indexOf('演示数据') >= 0);
    assert.ok(exported.markdown.indexOf('rustproof shower caddy') >= 0);
  });
  const reviewed = await dispatch('diagnosis.suggestion.review', { id: taskId, module: 'title', decision: 'accepted' });
  test('人工审核保存版本，不自动提交线上', function () {
    assert.strictEqual(reviewed.ok, true);
    assert.strictEqual(reviewed.task.versions.length, 1);
    assert.strictEqual(reviewed.task.versions[0].autoSubmitted, false);
  });
  const imported = await dispatch('diagnosis.import', { id: taskId, type: 'funnel',
    csv: 'Date,Sessions,Page Views,Units Ordered,Unit Session Percentage,Buy Box Percentage\n2026-11-01,1000,2500,120,12%,99%' });
  test('导入真实报告后重算并保留审核版本', function () {
    assert.strictEqual(imported.ok, true, imported.error || '');
    assert.strictEqual(imported.task.funnelRaw.current.sessions, 1000);
    assert.strictEqual(imported.task.versions.length, 1);
  });
  const exp = await dispatch('diagnosis.experiment.update', { id: taskId, week: '第1周', status: '执行中', owner: '张三' });
  test('实验计划可人工调整状态与负责人', function () {
    assert.strictEqual(exp.ok, true);
    assert.strictEqual(exp.task.experiments[0].status, '执行中');
    assert.strictEqual(exp.task.experiments[0].owner, '张三');
  });
  const t = await dispatch('diagnosis.tasks', {});
  test('任务列表仅展示元信息', function () {
    assert.strictEqual(t.ok, true);
    assert.ok(t.tasks.some(function (x) { return x.id === taskId; }));
  });
  test('MCP 补齐证据转成结构化发现且带来源', function () {
    const task = { mcpEvidence: {
      basic: { currency: 'JPY' },
      infoTrends: { priceStart: 17990, priceEnd: 14390, priceChangePct: -0.2, ratingsStart: 1680,
        ratingsEnd: 1780, ratingsDelta: 100, couponDays: 3, dealDays: 1, promoDays: 0, points: 29 },
      trafficTrends: { organicTotal: 1262162, advertisingTotal: 895097, adRatio: 0.415,
        organicAvgEarly: 43000, organicAvgLate: 44000, advertisingAvgEarly: 30000, advertisingAvgLate: 32000,
        positionTotals: { or: 100, sp: 50, sb: 20, sor: 10, ac: 0 }, points: 29 },
      bsr: { categoryName: '移动电源', primaryRank: 17, level: 5, ranks: [{ name: '移动电源', rank: 17 }] },
      variations: { parentAsin: 'B0F6XV2Z6L', childAsins: ['B0DT4RGDSJ', 'B0DT4PHGV5'], dimensions: [], isChild: true },
      keywordCount: { organicStart: 702, organicEnd: 528, organicDelta: -174, headStart: 33, headEnd: 30, points: 29 },
      keywordSummary: { total: 900, returned: 20, top: [{ keyword: 'ポータブル電源', traffic: 38402, rank: 31, organicPosition: 'or' }] }
    } };
    const list = diag.buildMcpEvidenceFindings(task);
    assert.ok(list.length >= 6);
    assert.ok(list.every(function (f) { return /^m_/.test(f.finding_id) && f.source && f.evidence.length && f.confidence; }));
    assert.ok(list.some(function (f) { return f.issue_type === 'price_promotion' && f.evidence.join('').indexOf('-20.0%') >= 0; }));
    assert.ok(list.some(function (f) { return f.issue_type === 'traffic_mix' && f.evidence.join('').indexOf('41.5%') >= 0; }));
    assert.ok(list.some(function (f) { return f.issue_type === 'variation' && f.evidence.join('').indexOf('B0F6XV2Z6L') >= 0; }));
    // 站内漏斗字段不因 MCP 证据被误判为已获取
    assert.ok(!list.some(function (f) { return f.issue_type === 'funnel'; }));
  });
  test('无 MCP 证据时不生成补齐发现', function () {
    assert.strictEqual(diag.buildMcpEvidenceFindings({}).length, 0);
  });
  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });
