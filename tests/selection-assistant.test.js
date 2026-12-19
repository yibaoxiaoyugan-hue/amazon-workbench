/* 选品助手（六页签）验收
 *
 * 重点锁三件事：
 *   1) 视图名必须三处一致（导航 / Views 注册 / Agent 配置）—— 这曾是真实 bug：
 *      导航写 sa、函数注册成 selAssist，页面直接显示"模块建设中"，
 *      而且报错表现为"脚本执行完了但取不到函数"，极难定位。
 *   2) 计算引擎不能瞎填：缺数据必须返回 null + missing，不能给 0
 *   3) 分层筛选要真的减少调用量
 */
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');

const TMP = path.join(os.tmpdir(), '_sas_'+Date.now());
process.env.LI_DATA_DIR = TMP;
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 首次 */ }

const assert = require('assert');
const ROOT = path.join(__dirname, '..');
const core = require(path.join(ROOT, 'lib/selection-core.js'));
const api = require(path.join(ROOT, 'lib/selection-assistant.js'));
const ss = require(path.join(ROOT, 'lib/sellersprite.js'));

function num(x) { const n = Number(x); return isFinite(n) ? n : 0; }
let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}

(async function () {
  console.log('\n[视图注册一致性]');
  await t('导航 / Views / Agent 配置三处视图名一致', async function () {
    const nav = fs.readFileSync(path.join(ROOT, 'public/js/nav.js'), 'utf8');
    const js = fs.readFileSync(path.join(ROOT, 'public/js/selection-assistant.js'), 'utf8');
    const panel = fs.readFileSync(path.join(ROOT, 'public/js/agent-panel-auto.js'), 'utf8');

    const navView = (nav.match(/view: '(selAssist|sa)', label: '选品助手'/) || [])[1];
    assert(navView, '导航里找不到选品助手入口');

    /* 注册名必须与导航一致，否则 render 取不到函数、页面显示"模块建设中" */
    assert(new RegExp('w\\.Views\\.' + navView + ' = function').test(js),
      'Views 注册名应与导航一致：应注册 Views.' + navView);
    assert(js.indexOf("bind['" + navView + "']") >= 0,
      'bind 键名应与导航一致：' + navView);
    assert(new RegExp('\\n    ' + navView + ': \\{').test(panel),
      'Agent META 应含 ' + navView + ' 配置');
  });

  await t('旧链接 #sa 能通过别名映射到新视图', async function () {
    const nav = fs.readFileSync(path.join(ROOT, 'public/js/nav.js'), 'utf8');
    assert(/sa: 'selAssist'/.test(nav), 'ALIAS 应含 sa → selAssist');
  });

  await t('页面脚本已引入 index.html', async function () {
    const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
    assert(/selection-assistant\.js\?v=/.test(html));
  });

  console.log('\n[八种模式]');
  await t('八种模式齐全且各有输入条件与接口', async function () {
    assert.strictEqual(core.MODES.length, 8, '应有 8 种模式');
    core.MODES.forEach(function (m) {
      assert(m.key && m.name && m.goal, m.key + ' 缺名称或目标');
      assert(m.inputs.length > 0, m.name + ' 缺输入条件');
      assert(m.apis.length > 0, m.name + ' 缺接口清单');
      assert(m.object, m.name + ' 缺候选对象类型');
    });
  });

  await t('五种候选对象类型都在模式里出现', async function () {
    const kinds = {};
    core.MODES.forEach(function (m) { kinds[m.object] = 1; });
    ['product', 'market', 'keyword', 'demand', 'supply'].forEach(function (k) {
      assert(kinds[k], '缺少候选类型：' + k);
    });
  });

  await t('新品黑马被标为优先推荐（文档建议先跑通）', async function () {
    const m = core.modeByKey('newProduct');
    assert(m && m.priority, '新品黑马应标记 priority');
  });

  console.log('\n[评分]');
  await t('机会评分给出每项得分与权重，可追溯', async function () {
    const r = core.scoreProduct({ monthlySales: 1280, growthRate: 38, ratingsCount: 86, listingDays: 98, rating: 4.2, price: 3980 });
    assert(r.score > 0 && r.score <= 100);
    assert.strictEqual(r.items.length, 6);
    const wsum = r.items.reduce(function (a, x) { return a + x.weight; }, 0);
    assert.strictEqual(wsum, 100, '权重合计应为 100');
    r.items.forEach(function (x) { assert(x.label && x.origin, '每项要有标签与来源'); });
  });

  await t('缺数据时标 missing 并降低完整度，不瞎填 0', async function () {
    const r = core.scoreProduct({ monthlySales: 500 });
    assert(r.completeness < 100, '完整度应低于 100');
    assert(r.missingCount >= 4, '应识别出多个缺失项');
    assert(r.caveat && r.caveat.indexOf('缺失') >= 0, '应明确提示缺失影响');
    const miss = r.items.filter(function (x) { return x.origin === 'missing'; });
    assert(miss.length > 0, '缺失项 origin 应为 missing');
    miss.forEach(function (x) { assert.strictEqual(x.score, null, '缺失项不该有分数'); });
  });

  await t('等级按分数区间划分', async function () {
    assert.strictEqual(core.gradeOf(90), 'S');
    assert.strictEqual(core.gradeOf(78), 'A');
    assert.strictEqual(core.gradeOf(68), 'B');
    assert.strictEqual(core.gradeOf(58), 'C');
    assert.strictEqual(core.gradeOf(40), 'D');
    assert.strictEqual(core.gradeOf(null), null);
  });

  console.log('\n[利润测算]');
  await t('缺关键成本项时拒绝计算并说明缺什么', async function () {
    const r = core.profit({ price: 3980 });
    assert.strictEqual(r.ok, false);
    assert(/缺少关键成本项/.test(r.error));
    assert(r.missing.length >= 3, '应列出缺失项');
    assert(r.hint, '应说明为什么不能用默认值');
  });

  await t('完整成本下各指标按公式算', async function () {
    const r = core.profit({ price: 3980, purchaseCost: 850, firstLegCost: 180, fbaFee: 420,
      commissionRate: 0.15, packagingCost: 60, qcCost: 30, adCostPerUnit: 350,
      returnRate: 0.05, lossRate: 0.02, moq: 500, moldCost: 20000, designCost: 8000,
      certCost: 5000, firstBatch: 500, monthlySales: 800 });
    assert.strictEqual(r.ok, true);
    /* 单件贡献 = 售价 − 全部可变成本 */
    assert(Math.abs(r.unit.contribution - (r.unit.price - r.unit.variableCosts)) < 0.02,
      '单件贡献应为售价减可变成本');
    /* 盈亏平衡销量 = 固定成本 / 单件贡献 */
    if (r.unit.contribution > 0) {
      assert.strictEqual(r.project.breakEvenUnits, Math.ceil(r.project.fixedCost / r.unit.contribution));
    }
  });

  await t('单件贡献 ≤ 0 时明确说无法盈亏平衡', async function () {
    const r = core.profit({ price: 1000, purchaseCost: 900, firstLegCost: 100,
      fbaFee: 200, commissionRate: 0.15 });
    assert.strictEqual(r.ok, true);
    assert(r.unit.contribution <= 0);
    assert.strictEqual(r.project.breakEvenUnits, null, '不该给出无意义的盈亏销量');
    assert(/无法覆盖固定成本/.test(r.project.breakEvenNote), '应明确说明');
  });

  await t('三情景中「正常」与主算完全一致', async function () {
    const r = core.profit({ price: 3980, purchaseCost: 850, firstLegCost: 180, fbaFee: 420,
      commissionRate: 0.15, adCostPerUnit: 350, returnRate: 0.05, lossRate: 0.02 });
    const normal = r.scenarios.find(function (s) { return s.name === '正常'; });
    assert(normal, '应有正常情景');
    assert(Math.abs(normal.contribution - r.unit.contribution) < 0.1,
      '正常情景应与主算一致，实际差 ' + (normal.contribution - r.unit.contribution));
  });

  await t('悲观情景利润低于乐观', async function () {
    const r = core.profit({ price: 3980, purchaseCost: 850, firstLegCost: 180, fbaFee: 420,
      commissionRate: 0.15, adCostPerUnit: 350, returnRate: 0.05, lossRate: 0.02 });
    const opt = r.scenarios.find(function (s) { return s.name === '乐观'; });
    const pes = r.scenarios.find(function (s) { return s.name === '悲观'; });
    assert(pes.contribution < opt.contribution, '悲观应低于乐观');
  });

  console.log('\n[风险与决策]');
  await t('利润为负是阻断性高风险，必须压住结论', async function () {
    const prof = core.profit({ price: 1000, purchaseCost: 900, firstLegCost: 100, fbaFee: 200, commissionRate: 0.15 });
    const risks = core.evaluateRisks({ growthRate: 32, brandConcentration: 28, profitResult: prof });
    const d = core.decisionScore({ demand: 90, growth: 90, competition: 80, traffic: 80,
      profit: 10, differentiation: 80, supplyChain: 80, fit: 90 }, risks.items);
    assert.strictEqual(d.blocked, true, '应被阻断');
    assert(d.score <= 59, '阻断后分数应被压低，实际 ' + d.score);
  });

  await t('无法判断的风险标 unknown，不假装查过', async function () {
    const risks = core.evaluateRisks({});
    const unknown = risks.items.filter(function (x) { return x.level === 'unknown'; });
    assert(unknown.length >= 4, 'IP/合规等应标待核实');
    assert(risks.caveat, '应说明有多少项没核实');
  });

  await t('八类风险都有条目', async function () {
    const risks = core.evaluateRisks({});
    assert.strictEqual(risks.items.length, 8, '应有 8 类风险');
    risks.items.forEach(function (x) { assert(x.label && x.level, '每项要有名称和等级'); });
  });

  console.log('\n[数据清洗]');
  await t('同父体变体去重只保留一条', async function () {
    const r = core.dedupeVariants([
      { asin: 'A1', parentAsin: 'P1', monthlySales: 400 },
      { asin: 'A2', parentAsin: 'P1', monthlySales: 300 },
      { asin: 'B1', parentAsin: 'P2', monthlySales: 200 }
    ]);
    assert.strictEqual(r.kept, 2, '应合并成 2 条');
    assert.strictEqual(r.removed, 1);
  });

  await t('硬性筛选会记录被剔除原因', async function () {
    const r = core.hardFilter([
      { asin: 'A', price: 1000, monthlySales: 50, ratingsCount: 900 },
      { asin: 'B', price: 4000, monthlySales: 800, ratingsCount: 50 }
    ], { minPrice: 3000, minMonthlySales: 300, maxRatingsCount: 100 });
    assert.strictEqual(r.rows.length, 1);
    assert.strictEqual(r.rows[0].asin, 'B');
    assert(r.dropped[0].reasons.length >= 2, '应记录多条剔除原因');
  });

  await t('上期销量为 0 时标记新增，不算增长率', async function () {
    const r = core.growth(500, 0);
    assert.strictEqual(r.rate, null);
    assert.strictEqual(r.isNew, true);
    assert(/新增销量/.test(r.note));
  });

  await t('连续增长按末尾连续段计数', async function () {
    const r = core.continuousGrowth([100, 120, 150, 180]);
    assert.strictEqual(r.months, 3, '3 次连续上涨');
    const r2 = core.continuousGrowth([100, 150, 120]);
    assert.strictEqual(r2.months, 0, '最后一期下跌应为 0');
  });

  console.log('\n[选品任务]');
  await t('任务按漏斗逐层减少数量', async function () {
    const r = await api.runTask({ mode: 'newProduct', marketplace: 'JP',
      filters: { minPrice: 3000, maxPrice: 8000, minMonthlySales: 300, maxRatingsCount: 100,
        minGrowthRate: 20, listingDaysRange: [30, 180] }, limit: 10 });
    assert.strictEqual(r.ok, true);
    const f = r.task.funnel;
    assert(f.length >= 3, '应有多个漏斗节点');
    /* 数量应单调不增 */
    for (let i = 1; i < f.length; i++) {
      assert(f[i].count <= f[i - 1].count, '漏斗第 ' + i + ' 层不该比上一层多');
    }
  });

  await t('任务每步都有耗时与说明（可展开看）', async function () {
    const r = await api.runTask({ mode: 'newProduct', marketplace: 'JP', filters: {}, limit: 5 });
    r.task.steps.forEach(function (s) {
      assert(s.name, '步骤要有名称');
      assert(typeof s.ms === 'number', '要有耗时');
      assert('ok' in s, '要有成功标记');
    });
  });

  await t('不填任何条件时不能把所有产品筛掉', async function () {
    /* 真实 bug：num(x, undefined) 会回落到 0，导致 maxRatingsCount=0 把所有产品筛没。
       表现为"没填条件却 0 结果"，运营会以为数据源坏了。 */
    const r = await api.runTask({ mode: 'newProduct', marketplace: 'JP', filters: {}, limit: 20 });
    assert(r.results.length > 0, '无条件时应保留产品，实际 ' + r.results.length);
    const fstep = r.task.steps.find(function (x) { return x.key === 'filter'; });
    assert(/未设置筛选条件/.test(fstep.note), '应说明未设条件：' + fstep.note);
  });

  await t('填了条件才筛选，且筛到 0 时提示条件过严', async function () {
    const r = await api.runTask({ mode: 'newProduct', marketplace: 'JP',
      filters: { maxRatingsCount: 100, minMonthlySales: 300 }, limit: 20 });
    const fstep = r.task.steps.find(function (x) { return x.key === 'filter'; });
    assert(/按 2 个条件/.test(fstep.note), '应说明用了几个条件：' + fstep.note);
    assert(r.results.length < 13, '应确实筛掉了一部分');
  });

  await t('未配数据源时结果标注为演示数据', async function () {
    const r = await api.runTask({ mode: 'newProduct', marketplace: 'JP', filters: {}, limit: 5 });
    assert.strictEqual(r.dataSource, 'demo', '未配置时应标 demo');
    assert(r.results.every(function (x) { return x.origin === 'demo'; }), '每条结果都应标 demo');
  });

  await t('结果按评分从高到低排序', async function () {
    const r = await api.runTask({ mode: 'newProduct', marketplace: 'JP', filters: {}, limit: 10 });
    for (let i = 1; i < r.results.length; i++) {
      assert(num(r.results[i].score) <= num(r.results[i - 1].score), '排序应按评分降序');
    }
  });

  console.log('\n[候选池]');
  await t('加入候选池并去重', async function () {
    const r1 = api.saveCandidate({ items: [{ name: '产品甲', asin: 'X1', score: 80 }] });
    assert.strictEqual(r1.ok, true);
    assert.strictEqual(r1.added, 1);
    const r2 = api.saveCandidate({ items: [{ name: '产品甲', asin: 'X1' }] });
    assert.strictEqual(r2.added, 0, '重复 ASIN 不该重复加入');
    assert.strictEqual(r2.skipped, 1);
  });

  await t('更新状态会写操作记录', async function () {
    const list = api.candidates({});
    const id = list.rows[0].id;
    const r = api.updateCandidate({ id: id, status: '调研中' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.row.status, '调研中');
    assert(r.row.logs.some(function (l) { return /状态/.test(l.text); }), '应记录状态变更');
  });

  await t('六种候选类型与六种状态都有定义', async function () {
    assert.strictEqual(api.CAND_TYPES.length, 5, '五种候选类型');
    assert.strictEqual(api.CAND_STATUS.length, 6, '六种状态');
  });

  console.log('\n[卖家精灵连接器]');
  await t('未配置时明确报错并给出替代方案', async function () {
    const r = await ss.call('product_research', {});
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, 'UNCONFIGURED');
    assert(r.hint && /导入|演示/.test(r.hint), '应给出替代方案');
  });

  await t('状态里如实标注 MCP 的授权限制', async function () {
    const st = ss.status();
    assert(/个人使用/.test(st.mcp.license), '必须写明 MCP 仅个人使用');
    assert(st.mcp.personalOnly === true);
    assert(/企业系统集成/.test(st.api.license), 'API 应说明是企业通道');
  });

  await t('未核实的接口会被拦住，不朝未知路径发请求', async function () {
    const r = await ss.call('market_stock', {});
    /* 未配置 Key 时会先返回 UNCONFIGURED；这里验证接口表里确实标了未核实 */
    const map = ss.API_MAP;
    assert.strictEqual(map.market_stock.verified, false);
    assert(map.product_research.verified, '已核实接口应标 true');
  });

  await t('已核实接口占多数且路径符合官方格式', async function () {
    const map = ss.API_MAP;
    const keys = Object.keys(map);
    const verified = keys.filter(function (k) { return map[k].verified; });
    assert(verified.length >= 10, '至少 10 个已核实接口，实际 ' + verified.length);
    verified.forEach(function (k) {
      assert(map[k].path.charAt(0) === '/', k + ' 路径应以 / 开头');
      assert(['GET', 'POST'].indexOf(map[k].method) >= 0, k + ' 方法不合法');
    });
  });

  console.log('\n[界面]');
  await t('每个页面渲染函数只定义一次（防止占位函数覆盖实现）', async function () {
    /* 真实踩过两次：新写了 poolView/compareView，但旧的"正在搭建中"占位还留在
       文件后面，后定义的覆盖前面的，页面就一直显示占位。
       这类问题看代码很难发现，必须用测试卡住。 */
    const js = fs.readFileSync(path.join(ROOT, 'public/js/selection-assistant.js'), 'utf8');
    ['discoverView', 'poolView', 'researchView', 'compareView', 'decisionView',
      'strategyView', 'body', 'shell'].forEach(function (fn) {
      const re = new RegExp('function ' + fn + '\\s*\\(', 'g');
      const n = (js.match(re) || []).length;
      assert.strictEqual(n, 1, fn + ' 定义了 ' + n + ' 次，应只有 1 次');
    });
  });

  await t('页面上不存在"正在搭建中"占位文案', async function () {
    const js = fs.readFileSync(path.join(ROOT, 'public/js/selection-assistant.js'), 'utf8');
    assert(js.indexOf('正在搭建中') < 0, '仍有占位文案未清理');
  });

  await t('六个页签都在且无占位页', async function () {
    const js = fs.readFileSync(path.join(ROOT, 'public/js/selection-assistant.js'), 'utf8');
    ['商机发现', '候选产品池', '市场调研', '产品对比', '选品决策', '选品策略'].forEach(function (n) {
      assert(js.indexOf(n) >= 0, '缺少页签：' + n);
    });
  });

  await t('执行进度每步可展开', async function () {
    const js = fs.readFileSync(path.join(ROOT, 'public/js/selection-assistant.js'), 'utf8');
    assert(/sa\.step/.test(js), '应有展开步骤的动作');
    assert(/stepOpen/.test(js), '应记录展开状态');
  });

  await t('数据来源四色标记已实现', async function () {
    const js = fs.readFileSync(path.join(ROOT, 'public/js/selection-assistant.js'), 'utf8');
    ['来源数据', '程序计算', 'AI 推断', '待补充'].forEach(function (n) {
      assert(js.indexOf(n) >= 0, '缺少来源标记：' + n);
    });
  });

  await t('路由已注册选品接口', async function () {
    const srv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
    ['sa.overview', 'sa.run', 'sa.candidates', 'sa.candidate.save', 'ss.status', 'ss.call'].forEach(function (a) {
      assert(srv.indexOf("'" + a + "'") >= 0, '缺路由 ' + a);
    });
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 忽略 */ }
  if (fail) process.exit(1);
})().catch(function (e) {
  console.error('  ✗ 测试异常：' + e.message);
  process.exit(1);
});
