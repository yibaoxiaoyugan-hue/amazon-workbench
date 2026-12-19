/* AI 助手页头：一句话总结 + 工作成果（时间 / 项目筛选）测试
   覆盖：真实数据聚合、时间范围、项目筛选、空态诚实说明、前端渲染与交互 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'brief-'));
process.env.LI_DATA_DIR = TMP;

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; }
}

const store = require('../lib/store');
const brief = require('../lib/agent-brief');

/* 造真实结构的数据（字段与生产落库一致） */
function iso(dayOffset, hour, min) {
  const d = new Date();
  d.setDate(d.getDate() - dayOffset);
  d.setHours(hour || 9, min || 0, 0, 0);
  return d.toISOString();
}
function seed() {
  const s = store.load();
  s.listingDiagnosisTasks = [
    { id: 'task_today', asin: 'B0AAA', site: 'JP', createdAt: iso(0, 9), status: 'done', source: '西柚 MCP' },
    { id: 'task_old', asin: 'B0BBB', site: 'US', createdAt: iso(3, 9), status: 'done', source: '西柚 MCP' }
  ];
  s.listingDiagnosisFindings = [
    { id: 'f1', taskId: 'task_today', data: { issue_type: '价格倒挂' } },
    { id: 'f2', taskId: 'task_today', data: { issue_type: '关键词缺失' } }
  ];
  s.mismatches = [
    { id: 'm1', asin: 'B0AAA', site: 'JP', typeLabel: '价格倒挂', severity: 'high',
      description: '会员价低于促销价 15%', status: '待处理', detectedAt: iso(0, 8), dataSource: '西柚 MCP' },
    { id: 'm2', asin: 'B0BBB', site: 'US', typeLabel: '促销失效', severity: 'medium',
      description: 'Deal 已过期仍在展示', status: '待处理', detectedAt: iso(2, 8), dataSource: '西柚 MCP' }
  ];
  s.snapshots = [{ asin: 'B0AAA', site: 'JP', collectedAt: iso(0, 9), source: '西柚 MCP', fields: {} }];
  s.listingGenProjects = [
    { id: 'p1', name: '无线麦克风 Pro', sites: ['US', 'JP'], stage: 'copy', stageStatus: 'generated',
      confirmed: { fact: true, points: true }, version: 2, createdAt: iso(4, 10), updatedAt: iso(0, 10) },
    { id: 'p2', name: '便携补光灯', sites: ['DE'], stage: 'audit', stageStatus: 'confirmed',
      confirmed: { fact: true }, version: 1, createdAt: iso(8, 10), updatedAt: iso(2, 10) }
  ];
  s.listingGenFacts = [
    { id: 'f_p1', projectId: 'p1', data: { name: '无线麦克风 Pro', markets: ['US', 'JP'], keywords: 'mic, lav' }, version: 2, createdAt: iso(4, 10), updatedAt: iso(4, 11) },
    { id: 'f_p2', projectId: 'p2', data: { name: '便携补光灯', markets: ['DE'], keywords: 'led light' }, version: 1, createdAt: iso(8, 10), updatedAt: iso(8, 11) }
  ];
  s.listingGenSellingPoints = [
    { id: 'sp1', projectId: 'p1', data: { positioning: '专业降噪', items: [{ text: 'a' }, { text: 'b' }] }, createdAt: iso(4, 12), updatedAt: iso(4, 12) }
  ];
  s.listingGenCopies = [
    { id: 'c1', projectId: 'p1', site: 'US', lang: 'en', version: 2, contents: { title: 'x', bullets: ['a'] }, createdAt: iso(4, 13), updatedAt: iso(0, 10) },
    { id: 'c2', projectId: 'p1', site: 'JP', lang: 'ja', version: 1, contents: { title: 'y' }, createdAt: iso(3, 13), updatedAt: iso(3, 13) }
  ];
  s.listingKeywordCoverage = [
    { taskId: 'task_today', data: { keyword: 'mic', keywordZh: '麦克风', traffic: 100, rank: 12 } },
    { taskId: 'task_today', data: { keyword: 'lav mic', keywordZh: '领夹麦', traffic: 50, rank: 88 } }
  ];
  s.selectionTasks = [{ id: 'sel1', name: '麦克风调研', marketplace: 'US', status: '已完成', createdAt: iso(6, 9), updatedAt: iso(5, 9) }];
  s.selectionKeywords = [{ taskId: 'sel1', keyword: 'mic' }];
  s.agentArtifacts = [{ id: 'a1', title: '运营简报', module: 'AI 助手', createdAt: iso(0, 9) }];
  s.agentTasks = [{ id: 't1', agentId: 'ads', intent: { id: 'ads', label: '广告诊断' }, title: '广告诊断', status: 'done',
    steps: [{ status: 'done' }, { status: 'done' }], question: '看我广告', createdAt: iso(0, 9), updatedAt: iso(0, 9) }];
  store.save(s);
}

async function backendSuite() {
  console.log('\n[AI 助手页头 · 后端]');
  await test('五个助手都能给出总结、依据与成果结构', function () {
    ['daily', 'listing', 'keyword', 'inventory', 'ads'].forEach(function (k) {
      const r = brief.brief({ agent: k });
      assert(r.ok, k);
      assert(r.summary.text.length > 10, k + ' 总结过短');
      assert(r.summary.basis.indexOf('依据') >= 0, k + ' 缺依据');
      assert(Array.isArray(r.summary.facts), k + ' facts 非数组');
      assert(Array.isArray(r.artifacts), k + ' artifacts 非数组');
      assert(r.empty && r.empty.title, k + ' 缺空态说明');
    });
  });

  await test('店铺巡检默认今天：只统计今天的巡检与异常', function () {
    const r = brief.brief({ agent: 'daily' });
    assert.strictEqual(r.range.preset, 'today');
    assert(r.summary.facts[0].value === 1, '今天巡检应为 1 次');
    assert(r.artifacts.some(function (a) { return a.id === 'm1'; }), '应包含今天的异常');
    assert(!r.artifacts.some(function (a) { return a.id === 'm2'; }), '不应包含前天的异常');
  });

  await test('切到昨天只剩昨天的记录；近 7 天包含更多', function () {
    const y = brief.brief({ agent: 'daily', preset: 'yesterday' });
    assert.strictEqual(y.range.preset, 'yesterday');
    assert(y.range.label.indexOf('昨天') >= 0);
    const w = brief.brief({ agent: 'daily', preset: '7d' });
    assert(w.count >= y.count, '近 7 天不应少于昨天');
    assert(w.artifacts.some(function (a) { return a.id === 'm2'; }), '近 7 天应包含较早的异常');
  });

  await test('自定义时间段按 from/to 过滤', function () {
    const from = iso(3, 0).slice(0, 10);
    const to = iso(1, 23).slice(0, 10);
    const r = brief.brief({ agent: 'daily', preset: 'custom', from: from, to: to });
    assert.strictEqual(r.range.preset, 'custom');
    assert(r.range.label.indexOf('—') >= 0, '自定义范围应显示区间：' + r.range.label);
    assert(r.artifacts.every(function (a) {
      const d = String(a.at).slice(0, 10);
      return d >= from && d <= to;
    }), '不应超出所选区间');
  });

  await test('Listing 默认全部项目，并列出项目下拉', function () {
    const r = brief.brief({ agent: 'listing' });
    assert(Array.isArray(r.projects) && r.projects.length === 3, '应含「全部项目」+ 2 个项目');
    assert.strictEqual(r.projects[0].id, '');
    assert.strictEqual(r.count, 2, '两个项目各一条成果');
  });

  await test('选定项目后只返回该项目的阶段成果', function () {
    const r = brief.brief({ agent: 'listing', projectId: 'p1' });
    assert(r.project && r.project.id === 'p1');
    const kinds = r.artifacts.map(function (a) { return a.kind; });
    assert(kinds.indexOf('fact') >= 0, '应含产品事实');
    assert(kinds.indexOf('points') >= 0, '应含卖点');
    assert.strictEqual(kinds.filter(function (k) { return k === 'copy'; }).length, 2, '应含两份站点文案');
    assert.strictEqual(r.project.done, 3, 'p1 已完成 3 个阶段');
  });

  await test('非法项目 id 回退到全部项目，不报错', function () {
    const r = brief.brief({ agent: 'listing', projectId: 'nope' });
    assert(r.ok);
    assert.strictEqual(r.projectId, '');
    assert.strictEqual(r.count, 2);
  });

  await test('Listing 总结点出卡住的阶段与数量', function () {
    const r = brief.brief({ agent: 'listing' });
    assert(r.summary.text.indexOf('卡在待确认') >= 0, r.summary.text);
    assert(/图文策划|商品图片/.test(r.summary.text), '应说明下一步阶段：' + r.summary.text);
  });

  await test('关键词成果来自真实诊断覆盖与调研任务', function () {
    const r = brief.brief({ agent: 'keyword', preset: 'all' });
    assert(r.summary.facts[0].value === 2, '应收录 2 个关键词');
    assert(r.artifacts.some(function (a) { return a.kind === 'coverage'; }), '应有覆盖成果');
    assert(r.artifacts.some(function (a) { return a.kind === 'research'; }), '应有调研成果');
  });

  await test('供应链无数据时明确说明缺什么，不编造成果', function () {
    const r = brief.brief({ agent: 'inventory' });
    assert.strictEqual(r.count, 0, '没有库存数据不应产出成果');
    assert(r.summary.text.indexOf('可售天数') >= 0);
    assert(r.summary.text.indexOf('编的') >= 0, '必须说明不给假数字');
    assert(r.summary.facts.every(function (f) { return f.label.indexOf('库存数据') < 0 || f.value === 0; }));
  });

  await test('广告助手汇总真实快照、异常与报告', function () {
    const r = brief.brief({ agent: 'ads', preset: '7d' });
    assert(r.summary.text.indexOf('未接入广告报表') >= 0, '必须说明广告报表未接入');
    const labels = r.summary.facts.map(function (f) { return f.label; });
    assert(labels.indexOf('采集快照') >= 0);
  });

  await test('未知助手返回可读错误', function () {
    const r = brief.brief({ agent: 'unknown' });
    assert.strictEqual(r.ok, false);
    assert(r.error.indexOf('未知助手') >= 0);
  });
}

/* ---------------- 前端 DOM ---------------- */
const created = [];
const els = {};
function el(id) {
  return { id, innerHTML: '', hidden: false, value: '', dataset: {}, textContent: '', checked: false,
    classList: { _s: {}, toggle() {}, add() {}, remove() {}, contains() { return false; } },
    addEventListener() {}, querySelectorAll() { return []; }, querySelector() { return null; },
    closest() { return null; }, setAttribute() {}, insertAdjacentHTML() {}, scrollTop: 0, scrollHeight: 0 };
}
['view-root', 'modal-root', 'toast-root', 'view-title', 'side-nav', 'btn-nav-fold'].forEach(function (k) { els[k] = el(k); });
const sandbox = {
  document: {
    readyState: 'complete',
    getElementById(id) { return els[id] || null; },
    querySelector() { return null; }, querySelectorAll() { return []; }, addEventListener() {},
    createElement(tag) { const e = el('c'); e.tag = tag; created.push(e); return e; },
    body: { appendChild() {} }
  },
  console, setTimeout, clearTimeout, Date, Math, JSON, Object, Array, String, Number, Promise, Error, RegExp,
  navigator: {}, location: { hash: '' }, localStorage: { getItem() { return null; }, setItem() {} },
  fetch: async function (url, opt) {
    const b = JSON.parse(opt.body);
    const d = require('../server').dispatch;
    return { json: async function () { return await d(b.action, b.payload || {}); } };
  }
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
sandbox.window.addEventListener = function () {};
vm.createContext(sandbox);
function load(f) { vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', f), 'utf8'), sandbox, { filename: f }); }
const wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms || 40); }); };

async function domSuite() {
  load('core.js');
  load('agent-brief.js');
  const w = sandbox;
  w.Views.actions.daily = { 'daily.tab': function () {} };

  await test('页头渲染总结、指标、时间下拉与成果卡', async function () {
    w.App.view = 'daily';
    w.App.render = function () {};  // 隔离：只测 head 输出
    w.AgentBrief.ensure('daily');
    await wait();
    const html = w.AgentBrief.head('daily');
    assert(html.indexOf('我的 ASIN 巡检') >= 0);
    assert(html.indexOf('完成 1 次巡检') >= 0, '应显示真实巡检次数：' + html.slice(0, 200));
    assert(html.indexOf('brief-facts') >= 0);
    assert(html.indexOf('data-field="briefRange"') >= 0, '应有时间下拉');
    assert(html.indexOf('brief-art') >= 0, '应有成果卡');
    assert(html.indexOf('依据：') >= 0, '应显示数据依据');
  });

  await test('通过 change 切换时间范围会重新加载并更新文案', async function () {
    w.Views.changes['briefRange']({ dataset: { view: 'daily' }, value: '7d' });
    await wait(80);
    const html = w.AgentBrief.head('daily');
    assert(html.indexOf('近 7 天') >= 0, '应切到近 7 天：' + html.slice(0, 160));
    assert.strictEqual(w.AgentBrief.state('daily').preset, '7d');
  });

  await test('选择「自定义」显示两个日期框与应用按钮', function () {
    w.Views.changes['briefRange']({ dataset: { view: 'daily' }, value: 'custom' });
    const html = w.AgentBrief.head('daily');
    assert.strictEqual((html.match(/brief-date/g) || []).length >= 2, true, '应有开始/结束日期框');
    assert(html.indexOf('data-act="brief.apply"') >= 0);
  });

  await test('点击总结打开对话抽屉，含输入框与问候', function () {
    w.Views.changes['briefRange']({ dataset: { view: 'daily' }, value: 'today' });
    w.Views.actions.agentBrief['brief.talk']({ view: 'daily' });
    const html = w.AgentBrief.head('daily');
    assert(html.indexOf('brief-drawer') >= 0, '应出现抽屉');
    assert(html.indexOf('id="briefInput"') >= 0);
    assert(html.indexOf('data-act="brief.send"') >= 0);
    assert(html.indexOf('任务会同步到') >= 0);
  });

  await test('关闭抽屉后不再渲染浮层', function () {
    w.Views.actions.agentBrief['brief.close']({ view: 'daily' });
    const html = w.AgentBrief.head('daily');
    assert(html.indexOf('brief-drawer') < 0);
  });

  await test('Listing 项目下拉渲染并带项目名', async function () {
    w.AgentBrief.ensure('listing');
    await wait();
    const html = w.AgentBrief.head('listing');
    assert(html.indexOf('data-field="briefProject"') >= 0, '应有项目下拉');
    assert(html.indexOf('全部项目') >= 0);
    assert(html.indexOf('无线麦克风 Pro') >= 0);
  });

  await test('切换项目后列出该项目的阶段成果', async function () {
    w.Views.changes['briefProject']({ dataset: { view: 'listing' }, value: 'p1' });
    await wait(80);
    const html = w.AgentBrief.head('listing');
    assert(html.indexOf('产品事实') >= 0);
    assert(html.indexOf('卖点提炼') >= 0);
    assert(html.indexOf('美国站文案') >= 0);
  });

  await test('无成果时显示空态而不是空白', async function () {
    const html = w.AgentBrief.head('inventory') || '';
    w.AgentBrief.ensure('inventory');
    await wait();
    const h2 = w.AgentBrief.head('inventory');
    assert(h2.indexOf('还没有库存类成果') >= 0, h2.slice(0, 300));
  });
}

(async function () {
  seed();
  await backendSuite();
  await domSuite();
  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})();
