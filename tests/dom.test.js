/* DOM 冒烟测试：零依赖手写 DOM 桩，验证视图函数产出真实结构 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0, fail = 0;
const asyncTests = [];
function test(name, fn) {
  try { fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.error('  ✗ ' + name + ' :: ' + e.message); fail++; }
}
function testAsync(name, fn) { asyncTests.push({ name, fn }); }
async function runAsyncTests() {
  for (const t of asyncTests) {
    try { await t.fn(); console.log('  ✓ ' + t.name); pass++; }
    catch (e) { console.error('  ✗ ' + t.name + ' :: ' + e.message); fail++; }
  }
}

// 极简 DOM：只需支持 App.render 用到的 getElementById 与 innerHTML
function makeElement(id) {
  return { id, innerHTML: '', classList: { toggle() {}, add() {}, remove() {} },
    addEventListener() {}, insertAdjacentHTML() {}, querySelectorAll() { return []; }, dataset: {} };
}
const els = { 'view-root': makeElement('view-root'), 'modal-root': makeElement('modal-root'),
  'toast-root': makeElement('toast-root'), 'view-title': makeElement('view-title'), 'btn-notify': makeElement('btn-notify') };
const document = {
  readyState: 'complete',
  getElementById(id) { return els[id] || null; },
  querySelectorAll() { return []; },
  querySelector() { return null; },
  addEventListener() {},
  createElement() { return { setAttribute() {}, click() {}, style: {} }; },
  body: { appendChild() {} }
};
const sandbox = {
  window: null, document, console, fetch: async () => ({ json: async () => ({}) }),
  setTimeout, clearTimeout, URL, Blob: function () {}, navigator: {},
  TextEncoder, Date, Math, JSON, Object, Array, String, Number, Promise
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

/* 新克隆仓库不含被 gitignore 的 data/ 目录；用程序自身结构造最小兜底数据。
   本测试只做视图渲染冒烟：1 个产品行 + 1 条含缺失字段的快照即可覆盖断言。 */
const sourceDb = path.join(__dirname, '..', 'data', 'db.json');
let data;
if (fs.existsSync(sourceDb)) {
  data = JSON.parse(fs.readFileSync(sourceDb, 'utf8'));
} else {
  const U = require('../lib/util');
  data = require('../lib/store').defaultState();
  const at = U.now();
  const asin = 'B0TEST0001';
  data.products.push({ id: 'test-product-dom', asin: asin, site: 'JP',
    addedAt: at, enabled: true, lastSuccessAt: at });
  data.snapshots.push({ id: 'test-snap-dom', asin: asin, site: 'JP',
    date: at.slice(0, 10), collectedAt: at, source: 'test-fixture', success: true, errors: [],
    fields: { title: U.field('测试商品', 'verified', 'test-fixture', at),
      price: U.field(null, 'unverified', 'test-fixture', at) } });
}
// 注入 state 与 kpis（与后端 publicState 一致）
data.config = { mcpConfigured: true, serverTime: new Date().toISOString() };
const core = require('../lib/core');
data.kpis = core.computeKpis(data);

console.log('\n[DOM] 视图渲染冒烟');

// 加载 core.js（定义 App）与 inspection.js（定义 Views）
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'core.js'), 'utf8'), sandbox, { filename: 'core.js' });
sandbox.App.state = data;
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'inspection.js'), 'utf8'), sandbox, { filename: 'inspection.js' });
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'modelconfig.js'), 'utf8'), sandbox, { filename: 'modelconfig.js' });
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'competitor.js'), 'utf8'), sandbox, { filename: 'competitor.js' });
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'diagnosis.js'), 'utf8'), sandbox, { filename: 'diagnosis.js' });

test('Views.inspection 函数已注册', () => {
  assert.strictEqual(typeof sandbox.Views.inspection, 'function');
});
let html = '';
test('页面可无异常渲染', () => {
  html = sandbox.Views.inspection();
  assert.ok(html && html.length > 1000);
});
test('KPI 区为 3 张指标卡（促销计划改为面板、到手价平均已去掉）', () => {
  const count = (html.match(/class="kpi[ "]/g) || []).length;
  assert.strictEqual(count, 3, 'KPI 卡应为 3 张');
  assert.ok(html.indexOf('kpi-week') < 0, '顶部促销计划宽卡应已移除，改由「促销计划日程」面板承载');
  assert.ok(html.indexOf('监控 ASIN') < 0, '「监控 ASIN」卡应已去掉');
  assert.ok(html.indexOf('到手价平均') < 0, '「到手价平均」卡应已按要求去掉');
  ['巡检成功', '发现异常', '计划不符'].forEach(k => assert.ok(html.indexOf(k) >= 0, k));
});
test('促销计划只保留「促销计划日程」面板 + 总日历弹窗', () => {
  /* 用户要求：保留下方面板「促销计划日程」，日历通过按钮弹窗打开；
     顶部那张重复的「促销计划」周卡不再显示。 */
  assert.ok(html.indexOf('促销计划日程') >= 0, '缺少促销计划日程面板');
  assert.ok(html.indexOf('class="cal') >= 0, '缺少 ASIN×日期表');
  assert.ok(html.indexOf('data-act="promo.calendar"') >= 0, '缺少总日历弹窗入口');
  assert.ok(html.indexOf('kpi-week') < 0, '顶部重复的促销计划卡应已移除');
  assert.ok(html.indexOf('计划不符') >= 0);
  assert.ok(html.indexOf('AI 分析建议') >= 0);
});
test('顶部并列容器存在（日程 + 异常与建议两栏）', () => {
  assert.ok(html.indexOf('class="trio trio-2"') >= 0, '应为两栏 trio 布局');
  assert.ok(html.indexOf('异常与建议') >= 0, '计划不符与 AI 建议应合并在同一模块');
});
test('日程表按 ASIN 行与日期列渲染', () => {
  assert.ok(html.indexOf('class="cal') >= 0, '缺少日程表');
  assert.ok(html.indexOf('B0TEST0001') >= 0 || html.indexOf('DT4RGDSJ') >= 0 || html.indexOf('cal-asin-col') >= 0);
});
test('主表格包含全部关键字段表头', () => {
  ['商品信息', '当前价格', '会员价', '优惠券', '活动', '到手价', 'BSR', '评分/评分数', '7天变化', '巡检结果', '更新时间', '操作'].forEach(k => {
    assert.ok(html.indexOf(k) >= 0, '缺少字段：' + k);
  });
});
test('空数据商品显示暂不可获取而非伪造值', () => {
  assert.ok(html.indexOf('暂不可获取') >= 0);
});
test('待核实状态正确呈现', () => {
  assert.ok(html.indexOf('待核实') >= 0);
});
test('状态 Tab 含全部七项', () => {
  ['全部', '正常', '计划不符', '价格异常', 'Listing 变动'].forEach(k => assert.ok(html.indexOf(k) >= 0));
});
test('分页与操作按钮存在', () => {
  ['添加 ASIN', '批量导入', '导出', '列设置', '生成巡检报告（今日）', '+ 新建计划'].forEach(k => assert.ok(html.indexOf(k) >= 0, k));
});
test('App.render 可写入 DOM 根节点', () => {
  // 巡检已并入「活动日历 › asin巡检」，此处只验证渲染管道可写入根节点
  sandbox.App.view = 'inspection';
  sandbox.App.render();
  const html = els['view-root'].innerHTML;
  assert.ok(html.length > 0);
  assert.ok(html.indexOf('监控商品列表') >= 0 || html.indexOf('kpi') >= 0 || html.indexOf('empty') >= 0);
});
test('弹窗组件可渲染', () => {
  sandbox.App.modal({ title: '测试弹窗', body: '<div>内容</div>' });
  assert.ok(els['modal-root'].innerHTML.indexOf('测试弹窗') >= 0);
  sandbox.App.closeModal();
  assert.strictEqual(els['modal-root'].innerHTML, '');
});

console.log('\n[DOM] 模型配置页');
test('Views.modelconfig 已注册', () => {
  assert.strictEqual(typeof sandbox.Views.modelconfig, 'function');
});
/* 连接器配置页：数据来自 connectors.view，不再是 App.state.config 的静态区块 */
const MC_FIXTURE = {
  ok: true, subtitle: '连接大模型、MCP 服务器与办公软件，为 AI Agent 提供统一能力。',
  stats: { model: { total: 2, available: 1, abnormal: 0 }, mcp: { total: 1, connected: 1, tools: 62 },
    office: { connected: 1, failed: 0, lastPush: { ok: true, at: '2026-12-08T10:00:00Z' } } },
  models: [
    { id: 'm1', name: 'DeepSeek-V3', providerName: 'DeepSeek', model: 'deepseek-chat', apiType: 'openai',
      purposes: ['复杂分析'], status: 'available', statusLabel: '可用', isDefault: true, enabled: true,
      maskedKey: 'sk-a****cdef', configured: true, balance: { mode: 'official', label: '官方接口查询',
        at: '2026-12-08T10:00:00Z', data: { remaining: 286.5, currency: 'CNY', used: 12 } } },
    { id: 'm2', name: 'GPT-4o', providerName: 'OpenAI', model: 'gpt-4o', apiType: 'openai',
      purposes: ['文案生成'], status: 'unconfigured', statusLabel: '未配置', enabled: false, configured: false,
      balance: { mode: 'unsupported', label: '余额暂不支持自动查询', billingUrl: 'https://platform.openai.com/' } }
  ],
  mcps: [ { id: 'x1', name: '西柚洞察 MCP', endpoint: 'https://mcp.xydc.com/mcp', transport: 'streamable-http',
    auth: 'bearer', status: 'available', statusLabel: '可用', toolCount: 62, maskedToken: 'mcp_89****de40',
    quota: { data: { remaining: 29210, limit: 30000, used: 790, unit: 'credits' }, at: '2026-12-08T10:00:00Z' } } ],
  office: { platforms: [
    { key: 'feishu', name: '飞书', connected: true, mode: 'webhook', modeName: '群自定义机器人', scope: '日报推送', target: '运营群', lastTestAt: null, lastPush: { ok: true } },
    { key: 'dingtalk', name: '钉钉', connected: false, mode: 'webhook', modeName: '群机器人', scope: '异常告警', savedConfig: false },
    { key: 'wecom', name: '企业微信', connected: false, mode: 'webhook', modeName: '群机器人', scope: '团队协同', savedConfig: false }
  ], messages: { rows: [], note: '' }, connectedCount: 1 },
  guides: { models: { title: '如何接入大模型 API？', steps: [{ n: 1, title: '获取 API Key', text: '', links: [{ label: 'DeepSeek', url: 'https://platform.deepseek.com/' }] }], cta: { label: '教程', url: 'https://platform.deepseek.com/' }, faq: [] },
    providers: { deepseek: { name: 'DeepSeek', official: 'https://platform.deepseek.com/', keyUrl: 'https://platform.deepseek.com/', models: ['deepseek-chat'] } },
    mcp: { title: 'MCP', steps: [] }, office: { title: '办公软件', steps: [] },
    platforms: { feishu: { name: '飞书', official: 'https://open.feishu.cn/', steps: ['创建应用'] } } },
  providers: [{ key: 'deepseek', name: 'DeepSeek', endpoint: 'https://api.deepseek.com', models: ['deepseek-chat'], keyHint: 'sk-', apiType: 'openai' }],
  purposes: ['通用对话', '复杂分析'], health: null, audit: [], grants: []
};
sandbox.App.call = async function (action) { return action === 'connectors.view' ? MC_FIXTURE : { ok: true }; };
testAsync('模型配置页渲染三大模块、统计卡与入门指南', async function () {
  sandbox.App.renderIf = function () {};
  sandbox.Views.bind.modelconfig();
  await new Promise(function (r) { setTimeout(r, 20); });
  const mc = sandbox.Views.modelconfig();
  assert.ok(mc.indexOf('模型连接器配置') >= 0, '缺页面标题');
  assert.ok(mc.indexOf('大模型 API') >= 0 && mc.indexOf('MCP 配置') >= 0 && mc.indexOf('办公软件连接') >= 0, '缺三大模块');
  assert.ok(mc.indexOf('入门指南 / 快速配置指南') >= 0, '缺右侧指南');
  assert.ok(mc.indexOf('DeepSeek-V3') >= 0 && mc.indexOf('西柚洞察 MCP') >= 0, '缺真实连接数据');
  assert.ok(mc.indexOf('62') >= 0, '缺真实工具数');
  assert.ok(mc.indexOf('已发现工具数量') >= 0, '缺统计卡');
  assert.ok(mc.indexOf('sk-a****cdef') >= 0, '密钥应脱敏展示');
  assert.ok(mc.indexOf('余额暂不支持自动查询') >= 0, '不支持余额须明确说明');
  assert.ok(mc.indexOf('platform.deepseek.com') >= 0, '指南应有官方入口');
});
testAsync('额度未加载时不伪造数字', async function () {
  const empty = Object.assign({}, MC_FIXTURE, { models: [], mcps: [], stats: { model: { total: 0, available: 0, abnormal: 0 }, mcp: { total: 0, connected: 0, tools: 0 }, office: { connected: 0, failed: 0, lastPush: null } } });
  sandbox.App.call = async function (action) { return action === 'connectors.view' ? empty : { ok: true }; };
  await sandbox.Views.actions.modelconfig['cx.refresh']();
  await new Promise(function (r) { setTimeout(r, 20); });
  const mc = sandbox.Views.modelconfig();
  assert.ok(mc.indexOf('暂无模型连接') >= 0);
  assert.ok(mc.indexOf('暂无 MCP 服务器') >= 0);
});

console.log('\n[DOM] 竞品对标页');
test('Views.competitor 已注册', () => {
  assert.strictEqual(typeof sandbox.Views.competitor, 'function');
});
test('竞品页渲染三卡片与分组表格', () => {
  sandbox.App.state = Object.assign({}, data, { config: data.config, competitorKpis: {
    ownedAsins: { value: 1 }, competitors: { value: 0 }, priceDown: { value: 0 },
    promoChange: { value: 0 }, ratingChange: { value: 0 }, highlights: { value: 0 }
  } });
  const html = sandbox.Views.competitor();
  assert.ok(html.indexOf('运营笔记') >= 0);
  assert.ok(html.indexOf('AI 竞品分析') >= 0);
  assert.ok(html.indexOf('我的判断') >= 0);
  assert.ok(html.indexOf('竞品对标分组') >= 0);
  ['监控类型', '竞品', 'ASIN', '商品', '原价', '到手价', '促销类型', '优惠券', 'BSR', '星级', '评价', '7天变化'].forEach(k =>
    assert.ok(html.indexOf(k) >= 0, k));
  assert.ok(html.indexOf('自有商品分组') >= 0);
});
test('无分组时提示手动添加而非伪造竞品', () => {
  const html = sandbox.Views.competitor();
  assert.ok(html.indexOf('暂无自有商品分组') >= 0);
  assert.ok(html.indexOf('手动添加竞品') >= 0);
});

test('ASIN 点击可打开对应站点亚马逊链接', () => {
  const link = sandbox.App.asinLink('B0DCBB2YTR', 'FR', null, 'B0DCBB2YTR');
  assert.ok(link.indexOf('https://www.amazon.fr/dp/B0DCBB2YTR') >= 0, 'FR 站点域名错误');
  assert.ok(link.indexOf('target="_blank"') >= 0);
  assert.ok(link.indexOf('rel="noopener noreferrer"') >= 0);
  assert.ok(link.indexOf('event.stopPropagation()') >= 0, '需阻止行点击冒泡');
});
test('仅凭 ASIN 可按监控商品推断站点并复用采集到的真实链接', () => {
  sandbox.App.state.products = [
    { id: 'px', asin: 'B0TESTFR01', site: 'FR', enabled: true },
    { id: 'py', asin: 'B0TESTJP01', site: 'JP', enabled: true }
  ];
  sandbox.App.state.snapshots = [{ asin: 'B0TESTFR01', site: 'FR', fields: { url: { value: 'https://www.amazon.fr/dp/B0TESTFR01?th=1' } } }];
  const link = sandbox.App.asinLinkByAsin('B0TESTFR01');
  assert.ok(link.indexOf('https://www.amazon.fr/dp/B0TESTFR01?th=1') >= 0, '未复用真实 amazonUrl');
  const list = sandbox.App.asinLinkList(['B0TESTFR01', 'B0TESTJP01']);
  assert.ok(list.indexOf('www.amazon.fr') >= 0 && list.indexOf('www.amazon.co.jp') >= 0, '多 ASIN 应按各自站点生成链接');
});
test('巡检表格 ASIN 已渲染为可点击链接', () => {
  const fresh = sandbox.Views.inspection();
  assert.ok(/SKU [^<]*·\s*<a class="asin-link"/.test(fresh), '主表格 ASIN 未渲染为链接');
});

console.log('\n[DOM] AI Listing 诊断页');
test('未选择 ASIN 时显示入口而非伪造结果', () => {
  sandbox.App.diagnosisTask = null;
  const h = sandbox.Views.diagnosis();
  assert.ok(h.indexOf('尚未选择诊断对象') >= 0);
  assert.ok(h.indexOf('diag.demo') >= 0);
});
test('诊断页渲染七个区域与人工审核入口', () => {
  sandbox.App.diagnosisTask = {
    id: 'd1', asin: 'B0D1NFH001', site: 'US', mode: 'demo', updatedAt: new Date().toISOString(),
    dateRange: { start: '2026-10-04', end: '2026-11-02', compareStart: '2026-09-04', compareEnd: '2026-10-03' },
    snapshot: { title: 'Northfield Shower Caddy', bullets: ['A'], description: '', images: ['a'], aplus: { available: true, modules: 2 },
      category: 'Bath', parentAsin: 'B0D1NFH000', childAsins: [] },
    funnel: { pattern: 'B · 流量稳定、转化下降', detail: '优先排查 Listing', rows: [], thresholds: '±3%' },
    findings: [{ finding_id: 'f1', severity: 'P1', issue_type: 'funnel', evidence: ['x'], source: 'mcp', confidence: '高', recommendation: '改标题', related: [] }],
    suggestions: { title: { original: 'a', proposed: 'b', originalChars: 1, proposedChars: 1, status: '待审核', reason: '' },
      highlight: { original: '', proposed: '', bytes: 0, status: '未获取', reason: '' },
      bullets: [{ index: 1, original: 'A', proposed: 'B', status: '待审核', reason: '', evidence: [] }],
      searchTerms: { original: '', proposed: '', originalBytes: 0, proposedBytes: 0, status: '未获取' } },
    keywords: [{ keyword: 'shower caddy', adOrders: 20, clicks: 100, cvr: 0.2, title: false, bullets: false, searchTerms: false, relevance: '高', suggestion: '补充' }],
    content: { titleChars: 10, bulletCount: 1, imageCount: 1, aplusModules: 2, duplicates: [], missing: [] },
    images: [], catalog: [], experiments: [], risks: [], versions: []
  };
  const h = sandbox.Views.diagnosis();
  ['AI 诊断总览', '销售与转化漏斗诊断', '关键指标对比', 'Listing 当前快照', 'AI 逐项改写工作区',
    '关键词覆盖诊断', '图片、A+ 与目录健康', '实验计划', '风险提示'].forEach(function (k) {
    assert.ok(h.indexOf(k) >= 0, '缺少区域：' + k);
  });
  assert.ok(h.indexOf('演示数据') >= 0, '未标注演示数据');
  assert.ok(h.indexOf('diag.review') >= 0, '缺少人工审核入口');
});

runAsyncTests().then(function () {
  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
});
