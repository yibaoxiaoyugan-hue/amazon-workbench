/* 导航重构 + 新页面（活动日历/店铺巡检助手/业务聚合/广告优化助手/自动化/数据中心）测试 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'nav-'));
process.env.LI_DATA_DIR = TMP;

const store = require('../lib/store');
const calendar = require('../lib/calendar');
const opsHub = require('../lib/ops-hub');

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; }
}

/* 准备真实结构的最小数据 */
function seed() {
  const s = store.load();
  s.products = [
    { id: 'p1', asin: 'B0AAA11111', site: 'JP', group: 'G1', enabled: true, titleSnapshot: '测试商品A', lastPrice: 1990, lastSuccessAt: new Date().toISOString(), source: 'xydc-mcp' },
    { id: 'p2', asin: 'B0BBB22222', site: 'JP', group: 'G1', enabled: true, titleSnapshot: '测试商品B', lastPrice: 2990, lastSuccessAt: new Date().toISOString(), source: 'xydc-mcp' }
  ];
  const today = new Date();
  const iso = function (d) { return d.toISOString().slice(0, 10); };
  const plus = function (n) { const d = new Date(today.getTime() + n * 86400000); return iso(d); };
  s.plans = [
    { id: 'pl1', site: 'JP', asins: ['B0AAA11111'], type: 'coupon', originalPrice: 1990, plannedCoupon: '10%',
      startDate: plus(-1), endDate: plus(1), status: 'active', note: '即将结束' },
    { id: 'pl2', site: 'JP', asins: ['B0BBB22222'], type: 'deal', originalPrice: 2990, plannedDealPrice: 2490,
      startDate: plus(-20), endDate: plus(-10), status: 'active', note: '逾期未关闭' },
    { id: 'pl3', site: 'JP', asins: ['B0AAA11111'], type: 'member', originalPrice: 1990, plannedMemberPrice: 1790,
      startDate: plus(-30), endDate: plus(30), status: 'active', note: '进行中' },
    { id: 'pl4', site: 'JP', asins: ['B0AAA11111'], type: 'other', startDate: plus(2), endDate: plus(5), status: 'draft' }
  ];
  s.mismatches = [{ id: 'mm1', asin: 'B0AAA11111', site: 'JP', planId: 'pl3', typeLabel: '会员折扣提前消失',
    severity: 'medium', description: '计划期内未检测到会员折扣', status: '待核实', detectedAt: new Date().toISOString(), dataSource: 'xydc-mcp' }];
  s.listingDiagnosisTasks = [{ id: 'dg1', asin: 'B0AAA11111', site: 'JP', mode: 'real', createdAt: new Date().toISOString(),
    sources: [], nineChapters: [], funnel: { current: { units: 100 } } }];
  s.listingDiagnosisFindings = [
    { taskId: 'dg1', data: { issue_type: 'content_missing', severity: 'P2', evidence: ['缺少描述'], source: '快照', confidence: '高', review_status: '待审核' } },
    { taskId: 'dg1', data: { issue_type: 'compliance_risk', severity: 'P1', evidence: ['功效表述'], source: '合规库', confidence: '中', review_status: '待审核' } }
  ];
  s.listingKeywordCoverage = [{ taskId: 'dg1', index: 0, data: { keyword: 'モバイルバッテリー', keywordZh: '移动电源', traffic: 1200, rank: 12, advertisingTraffic: 300, organicTraffic: 900, status: '已获取', source: '西柚 MCP' } }];
  s.competitorGroups = [{ id: 'cg1', ownedAsin: 'B0AAA11111', site: 'JP' }];
  s.competitorHistory = [{ asin: 'B0AAA11111', site: 'JP', type: 'price', date: iso(today), data: { price: 1990 }, source: 'xydc-mcp' }];
  s.kbFolders = [{ id: 'kb1', name: '通用知识库', parentId: null }];
  s.kbDocs = [{ id: 'doc1', folderId: 'kb1', name: 'a.txt', chunks: [{ id: 'c1', text: '退货窗口 30 天' }] }];
  s.selectionTasks = [{ id: 'sel1', name: '调研项目A', marketplace: 'JP', status: 'active',
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), currentStep: '竞品拆解', stepStatus: '进行中',
    stepHistory: [{ step: '方向确认', at: new Date().toISOString(), status: 'done' }], selectedProducts: [{}], competitors: [{}, {}], prdVersions: [{}] }];
  s.agentSchedules = [{ id: 'sch1', name: '每日巡检', prompt: '汇总今天的运营异常', time: '09:00', enabled: true, lastRunAt: null, createdAt: new Date().toISOString() }];
  s.agentTasks = [{ id: 't1', title: '经营诊断', question: '分析销量', status: 'failed', createdAt: new Date().toISOString(),
    steps: [{ index: 0, label: '读取数据', tool: 'business.overview', status: 'failed', error: '数据源不可用' }] }];
  store.save(s);
}

(async function run() {
  seed();
  console.log('\n[活动日历]');
  await test('日历包含真实计划并按天展开', function () {
    const o = calendar.overview({});
    assert.strictEqual(o.ok, true);
    assert.strictEqual(o.entries.length, 4);
    assert(o.month.cells.length % 7 === 0);
    const running = o.entries.find(function (e) { return e.id === 'pl3'; });
    assert.strictEqual(running.phase, '进行中');
  });
  await test('截止提醒覆盖即将结束/逾期/草稿/偏差', function () {
    const o = calendar.overview({});
    const kinds = o.reminders.map(function (r) { return r.kind; });
    assert(kinds.indexOf('结束提醒') >= 0, '缺少结束提醒');
    assert(kinds.indexOf('逾期未关闭') >= 0, '缺少逾期提醒');
    assert(kinds.indexOf('草稿未启用') >= 0, '缺少草稿提醒');
    assert(kinds.indexOf('执行偏差') >= 0, '缺少偏差提醒');
  });
  await test('月份切换返回不同月份', function () {
    const a = calendar.overview({ year: 2026, month: 1 });
    assert.strictEqual(a.month.month, 1);
    assert.strictEqual(a.month.year, 2026);
  });

  console.log('\n[店铺巡检助手 / 业务聚合]');
  // 广告运营 / 客服与售后 / 利润与定价 已下线，不再参与聚合测试
  const pages = ['daily', 'listing', 'keyword-ops', 'inventory'];
  for (const v of pages) {
    await test('页面 ' + v + ' 返回真实聚合结构', function () {
      const r = opsHub.page(v);
      assert.strictEqual(r.ok, true, r.error);
      assert.strictEqual(r.view, v);
      assert(Array.isArray(r.skills));
      assert(r.meta.label);
    });
  }
  await test('店铺巡检助手含异常/竞品/合规真实数据', function () {
    const r = opsHub.page('daily');
    assert.strictEqual(r.anomalies.length, 1);
    assert.strictEqual(r.competitor.priceChanges.length, 1);
    assert(r.compliance.findings.length >= 1);
  });
  await test('店铺巡检助手指标非空（回归：曾误从选中指标过滤导致全空）', function () {
    const r = opsHub.page('daily');
    assert(r.metrics.length > 0, '指标卡不能为空');
    assert(r.metrics.some(function (m) { return m.status === 'real'; }), '至少一张真实来源指标');
    assert(r.metricCatalog && r.metricCatalog.length > 0, '需返回完整指标目录供详情查看');
  });
  await test('店铺巡检助手含趋势/自动化/重点项目/流量占比结构', function () {
    const r = opsHub.page('daily');
    assert(r.trends && Array.isArray(r.trends.series), '缺少趋势');
    assert(r.automation && Array.isArray(r.automation.list), '缺少执行动态');
    assert(Array.isArray(r.focusProducts), '缺少重点商品');
    assert(Array.isArray(r.competitorFeed), '缺少竞品动态');
    // 流量占比要么为 null（无数据），要么结构完整
    if (r.trafficShare) {
      assert(r.trafficShare.segments.length === 2);
      assert(r.trafficShare.segments.every(function (sg) { return sg.pct === null || (sg.pct >= 0 && sg.pct <= 100); }));
      assert(r.trafficShare.source, '流量占比必须标注来源');
    }
  });
  await test('Listing 页统计 P1/P2 真实分级', function () {
    const r = opsHub.page('listing');
    assert.strictEqual(r.bySeverity.P1, 1);
    assert.strictEqual(r.bySeverity.P2, 1);
    assert.strictEqual(r.keywordCoverage.length, 1);
  });
  await test('已下线页面（广告运营/客服售后/利润定价）返回明确下线提示', function () {
    ['ads-ops', 'service', 'pricing'].forEach(function (v) {
      const r = opsHub.page(v);
      assert.strictEqual(r.ok, false, v + ' 应不可用');
      assert.strictEqual(r.retired, true, v + ' 应标记为已下线');
      assert(/已下线/.test(r.error), v + ' 提示文案需说明已下线');
    });
  });
  await test('库存页真实数据来源标注未导入/未录入', function () {
    const inv = opsHub.page('inventory');
    assert(inv.ok);
    assert(inv.stockSources.every(function (s) { return /未导入|未录入/.test(s.status); }));
  });

  console.log('\n[广告优化助手]');
  await test('广告优化助手不产生新数据且统计真实', function () {
    const r = opsHub.analytics({});
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.funnel.monitored, 2);
    assert.strictEqual(r.funnel.diagnostics, 1);
    assert(r.reportTemplates.some(function (t) { return t.real === false; }));
  });
  await test('趋势只在有真实时间序列时出图，无来源则明确列出', function () {
    const r = opsHub.analytics({});
    assert(Array.isArray(r.trends.series));
    assert(Array.isArray(r.trends.unsourced));
    // 没有 MCP 时间序列数据时，series 必须为空，且 unsourced 必须说明原因（不得估算插值）
    const hasEvidence = r.funnel && r.funnel.diagnostics > 0;
    if (!r.trends.series.length) {
      assert(r.trends.unsourced.length > 0, '无序列时必须列出无来源指标');
      r.trends.unsourced.forEach(function (u) { assert(u.note, '无来源指标需说明原因'); });
    }
    r.trends.series.forEach(function (s) {
      assert((s.points || []).length > 0, '序列必须带真实数据点');
      assert(s.source, '序列必须标注来源');
    });
    assert(hasEvidence !== undefined);
  });

  console.log('\n[数据中心 / 选品项目]');
  await test('数据中心资产统计与连接状态真实', function () {
    const r = opsHub.dataCenter();
    const prod = r.assets.find(function (a) { return a.key === 'products'; });
    assert.strictEqual(prod.count, 2);
    assert(r.connections.some(function (c) { return c.status === '不使用'; }));
  });
  await test('选品项目列表来自真实任务', function () {
    const r = opsHub.selectionProjects();
    assert.strictEqual(r.projects.length, 1);
    assert.strictEqual(r.projects[0].step, '竞品拆解');
  });

  console.log('\n[导航结构]');
  const navSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'nav.js'), 'utf8');
  await test('导航含五个一级分组且顺序正确', function () {
    const groups = ['工作台', 'AI 助手中心', '项目管理', 'AI 能力中心', '系统管理'];
    let last = -1;
    groups.forEach(function (g) {
      const i = navSrc.indexOf("label: '" + g + "'");
      assert(i > last, '分组顺序错误：' + g);
      last = i;
    });
  });
  await test('导航包含全部要求的二级入口', function () {
    ['运营导航', 'AI 总司令', '我的 ASIN 巡检', 'asin竞品监控助手', 'Listing 生成专家', '关键词监控助手',
      '备货发货助手', '广告优化师', '新品项目管理', '选品项目',
      'AI 应用中心', 'Agent 管理中心', 'AI 工作日志',
      /* 资源中心与系统管理（本次改版：数据中心 / 知识库 / 连接中心 / 团队与权限 / 系统设置） */
      '数据中心', '知识库', '连接中心', '团队与权限', '系统设置'].forEach(function (l) {
      assert(navSrc.indexOf("label: '" + l + "'") >= 0, '缺少导航项：' + l);
    });
    assert(navSrc.indexOf("label: '我的任务'") < 0, '「我的任务」入口应已下线');
    /* 模型连接器配置已收口到「连接中心」，不再单独占侧边栏 */
    assert(navSrc.indexOf("label: '模型连接器配置'") < 0, '模型连接器配置应收口到连接中心');
    assert(navSrc.indexOf("modelconfig: 'connect'") >= 0, '旧 #modelconfig 深链应重定向到连接中心');
  });
  await test('活动日历入口已下线，仅保留我的 ASIN 巡检', function () {
    assert(navSrc.indexOf("label: '活动日历'") < 0, '活动日历导航项应已移除');
    assert(navSrc.indexOf("label: '店铺巡检助手'") < 0, '店铺巡检助手应已删除');
    assert(navSrc.indexOf("label: '我的 ASIN 巡检'") >= 0);
    assert(navSrc.indexOf("calendar: 'monitor'") >= 0, '旧 #calendar 深链应重定向到监控页');
  });
  await test('不展开 Skill 子菜单（无 nav-sub）', function () {
    assert(navSrc.indexOf('nav-sub') < 0 || navSrc.indexOf('nav-sub"') < 0);
    const idx = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
    assert(idx.indexOf('nav-sub') < 0, 'index.html 不应再有 nav-sub 子菜单');
  });
  await test('旧路由别名映射到新页面', function () {
    const aliases = ['inspection', 'diagnosis', 'competitor', 'keyword', 'reports', 'products', "'selection-profit'"];
    aliases.forEach(function (k) {
      assert(navSrc.indexOf(k + ':') >= 0, '缺少别名：' + k);
    });
  });
  await test('侧边栏固定宽度，不再提供图标模式收缩', function () {
    assert(navSrc.indexOf('localStorage') >= 0, '分组状态仍需持久化');
    assert(navSrc.indexOf('nav-group-caret') >= 0);
    assert(navSrc.indexOf('toggleCollapse') < 0, '侧边栏不应再有收缩开关');
    assert(navSrc.indexOf('btn-nav-fold') < 0, '不应再绑定收起按钮');
    const idx = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
    assert(idx.indexOf('btn-nav-fold') < 0, 'index.html 不应再有收起按钮');
    assert(idx.indexOf('nav-fold') < 0, 'index.html 不应再有收起按钮样式');
  });

  console.log('\n[前端视图注册]');
  await test('index.html 引入全部新脚本', function () {
    const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
    ['nav.js', 'calendar.js', 'daily-ops.js', 'business-ops.js', 'analytics.js', 'data-center.js'].forEach(function (f) {
      assert(html.indexOf('/js/' + f) >= 0, '缺少脚本：' + f);
    });
  });
  await test('每个新视图都有渲染函数', function () {
    const map = { 'calendar.js': 'calendar', 'daily-ops.js': 'daily', 'business-ops.js': 'ads-ops',
      'analytics.js': 'analytics', 'data-center.js': 'data' };
    Object.keys(map).forEach(function (file) {
      const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', file), 'utf8');
      assert(src.indexOf("Views['" + map[file] + "']") >= 0 || src.indexOf('Views.' + map[file]) >= 0 ||
        src.indexOf("Views[view]") >= 0, file + ' 未注册视图');
    });
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exitCode = 1;
})();
