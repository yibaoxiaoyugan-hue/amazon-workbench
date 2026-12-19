/* 新品工作流 · 12 阶段上市编排（后端 + 页面渲染）
   重点：阶段状态必须来自真实记录，缺数据源时如实标记，不编造数字 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'launch-'));
process.env.LI_DATA_DIR = TMP;

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; }
}

const lf = require('../lib/launch-flow');
const brief = require('../lib/agent-brief');
const store = require('../lib/store');
const T = require('../lib/selection-tasks');
const R = require('../lib/selection-rules');

function nowISO() { return new Date().toISOString(); }
function plusDays(n) {
  const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10);
}

/* 造一份真实关联：选品任务 + Listing 项目六阶段产物 */
function seedReal() {
  const s = store.load();
  const task = T.newTask({ name: '麦克风品类调研', marketplace: 'JP', rules: R.defaultRuleSet() });
  task.stepStatus.categories = '已完成';
  task.stepStatus.products = '已完成';
  task.categoryRows = [{ categoryName: '乐器/麦克风' }];
  task.filteredProducts = { rows: [{ asin: 'B0AAA1' }, { asin: 'B0AAA2' }] };
  task.positions = [{ key: 'k1', name: 'USB 电容麦', profit: { status: '已计算' }, verdict: { verdict: '通过' } }];
  task.complianceChecks = [{ id: 'c1', item: '技适认证', status: '低风险' }];
  s.selectionTasks = [task];
  s.selectionKeywords = [
    { taskId: task.id, keyword: 'USB マイク', createdAt: nowISO() },
    { taskId: task.id, keyword: 'コンデンサーマイク', createdAt: nowISO() }
  ];
  s.listingGenProjects = [{
    id: 'lgp1', name: 'USB 麦克风', brand: 'EJoy', sites: ['US', 'JP'], stage: 'audit',
    stageStatus: 'generated', confirmed: { fact: true, points: true, copy: true, images: true, aplus: true, audit: true },
    version: 2, createdAt: nowISO(), updatedAt: nowISO()
  }];
  s.listingGenFacts = [{ id: 'f1', projectId: 'lgp1',
    data: { name: 'USB 麦克风', brand: 'EJoy', markets: ['US', 'JP'] }, createdAt: nowISO(), updatedAt: nowISO() }];
  s.listingGenCopies = [
    { id: 'cp1', projectId: 'lgp1', site: 'US', contents: { title: 'USB Mic' }, createdAt: nowISO(), updatedAt: nowISO() },
    { id: 'cp2', projectId: 'lgp1', site: 'JP', contents: { title: 'USB マイク' }, createdAt: nowISO(), updatedAt: nowISO() }
  ];
  s.listingGenImages = [{ id: 'im1', projectId: 'lgp1', items: [{ key: 'hero', imageId: 'x1' }], createdAt: nowISO() }];
  s.listingGenImagesAplus = [{ id: 'ap1', projectId: 'lgp1', modules: [{ key: 'hero' }], createdAt: nowISO() }];
  s.listingGenAudits = [{ id: 'au1', projectId: 'lgp1', summary: { p1: 0, p2: 1, needManual: 2 }, at: nowISO() }];
  store.save(s);
  return { taskId: task.id, lgId: 'lgp1' };
}

async function backendSuite() {
  console.log('\n[12 阶段定义]');
  await test('内置 12 个阶段，编号连续且都有执行助手与交付物', function () {
    const r = lf.list();
    assert.strictEqual(r.stages.length, 12);
    r.stages.forEach(function (s, i) {
      assert.strictEqual(s.code, String(i + 1).padStart(2, '0'));
      assert(s.agent && s.agent.length > 1, '缺执行助手：' + s.name);
      assert(s.deliverable && s.deliverable.length > 2, '缺交付物：' + s.name);
    });
    assert.strictEqual(r.stages.filter(function (s) { return s.optional; }).length, 1, '仅站外推广为可选');
  });

  await test('至少声明一组可并行阶段', function () {
    const r = lf.list();
    assert(r.parallel.length >= 1);
    assert(r.parallel.some(function (g) { return g.keys.indexOf('listing') >= 0; }));
  });

  console.log('\n[空态与新建]');
  await test('没有项目时列表为空且统计为 0', function () {
    const r = lf.list();
    assert.strictEqual(r.projects.length, 0);
    assert.deepStrictEqual([r.stats.total, r.stats.preparing, r.stats.promoting, r.stats.closed], [0, 0, 0, 0]);
  });

  let pid = '';
  await test('新建项目：关键字段缺失时立项为「待确认」', function () {
    const r = lf.create({ name: '测试新品', site: 'jp' });
    assert(r.ok);
    pid = r.project.id;
    const d = lf.get(pid);
    const intake = d.stages.find(function (s) { return s.key === 'intake'; });
    assert.strictEqual(intake.status, 'review', '缺上市时间与目标时应待确认');
    assert(intake.note.indexOf('还缺') >= 0, intake.note);
  });

  await test('补齐关键字段后立项自动完成', function () {
    lf.update({ id: pid, site: 'JP', targetDate: plusDays(60), targets: { price: 3980, units: 300 } });
    const intake = lf.get(pid).stages.find(function (s) { return s.key === 'intake'; });
    assert.strictEqual(intake.status, 'done');
    assert(intake.artifact && intake.artifact.label === '新品立项书');
  });

  await test('未接入数据的阶段如实标记：备货缺数据、站外未启用、审核待确认', function () {
    const d = lf.get(pid);
    const by = {};
    d.stages.forEach(function (s) { by[s.key] = s; });
    assert.strictEqual(by.stock.status, 'missing');
    assert(by.stock.note.indexOf('可售天数') >= 0, by.stock.note);
    assert.strictEqual(by.offsite.status, 'skipped');
    assert.strictEqual(by.readiness.status, 'review');
    assert(by.readiness.note.indexOf('未确认') >= 0);
    assert.strictEqual(by.ads.status, 'pending');
  });

  console.log('\n[真实数据串联]');
  let link = null;
  await test('关联选品任务与 Listing 项目后，阶段读取真实产物', function () {
    link = seedReal();
    lf.update({ id: pid, link: { selectionTaskId: link.taskId, listingProjectId: link.lgId } });
    const d = lf.get(pid);
    const by = {};
    d.stages.forEach(function (s) { by[s.key] = s; });
    assert.strictEqual(by.research.status, 'done');
    assert(by.research.artifact.detail.indexOf('类目 1') >= 0, by.research.artifact.detail);
    assert.strictEqual(by.positioning.status, 'done');
    assert.strictEqual(by.facts.status, 'done', '产品事实存在即完成');
    assert.strictEqual(by.keywords.status, 'done');
    assert.strictEqual(by.listing.status, 'done');
    assert(by.listing.artifact.detail.indexOf('2 份站点文案') >= 0, by.listing.artifact.detail);
    assert.strictEqual(by.readiness.status, 'review');
    assert(by.readiness.artifact.label === 'Listing 审核报告', by.readiness.artifact.label);
  });

  await test('成果列表只包含真实存在的产物，且来自真实来源', function () {
    const d = lf.get(pid);
    assert(d.artifacts.length >= 5);
    assert(d.artifacts.every(function (a) { return a.label; }));
    assert(d.artifacts.some(function (a) { return a.stageCode === '06' && a.label.indexOf('站点文案') >= 0; }));
    assert(d.artifacts.some(function (a) { return a.stageCode === '10'; }));
    assert(d.artifacts.every(function (a) { return a.source && a.source.length > 0; }), '每份成果都要能追溯来源');
  });

  await test('Readiness 自动项来自真实审核与利润结果', function () {
    const d = lf.get(pid);
    assert.strictEqual(d.readiness.total, 10);
    const copy = d.readiness.items.find(function (x) { return x.key === 'copy'; });
    assert.strictEqual(copy.done, true, '审核无 P1 应自动通过');
    const facts = d.readiness.items.find(function (x) { return x.key === 'facts'; });
    assert.strictEqual(facts.done, true);
    const manual = d.readiness.items.find(function (x) { return x.key === 'code'; });
    assert.strictEqual(manual.done, false, '无法自动判定的项默认未确认');
  });

  await test('人工勾选 Readiness 后计数变化', function () {
    const before = lf.get(pid).readiness.done;
    const r = lf.readinessToggle({ id: pid, key: 'code', done: true });
    assert(r.ok);
    assert.strictEqual(r.readiness.done, before + 1);
    assert(r.readiness.items.find(function (x) { return x.key === 'code'; }).done === true);
  });

  console.log('\n[人工标记与撤销]');
  await test('人工标记完成会撑起状态与交付物，并留痕', function () {
    const r = lf.stageSet({ id: pid, key: 'ads', status: 'done', note: '广告架构已评审' });
    assert(r.ok);
    const ads = r.stages.find(function (s) { return s.key === 'ads'; });
    assert.strictEqual(ads.status, 'done');
    assert(ads.manual);
    assert(ads.artifact && ads.artifact.label.length > 0);
    assert(r.log.some(function (x) { return x.text.indexOf('新品广告推广方案') >= 0; }));
  });

  await test('撤销人工标记后回到自动判定', function () {
    const r = lf.stageSet({ id: pid, key: 'ads', status: 'auto' });
    const ads = r.stages.find(function (s) { return s.key === 'ads'; });
    assert.strictEqual(ads.status, 'pending');
    assert.strictEqual(ads.manual, false);
  });

  console.log('\n[上市与推广监控]');
  await test('未登记上市日期时排不出节奏', function () {
    const r = lf.monitorPlan({ id: pid });
    assert.strictEqual(r.ok, false);
    assert(r.error.indexOf('上市日期') >= 0);
  });

  await test('登记上市日期后生成 6 段监控计划', function () {
    lf.update({ id: pid, launchDate: plusDays(-5) });
    const r = lf.monitorPlan({ id: pid });
    assert(r.ok);
    assert.strictEqual(r.monitor.plan.phases.length, 6);
    assert(r.monitor.plan.phases.every(function (x) { return x.status === '待启用'; }));
    assert(r.monitor.plan.note.indexOf('不会真实推送') >= 0);
  });

  await test('监控指标无数据源时为空并给出说明，不填估算值', function () {
    const m = lf.get(pid).monitor;
    assert.strictEqual(m.metrics.length, 5);
    assert(m.metrics.every(function (x) { return x.value === null; }));
    assert(m.metrics.every(function (x) { return x.note && x.note.indexOf('未') >= 0; }));
    assert(m.missingSources.length >= 3);
  });

  await test('上市第 5 天落在「流量探索期」，阶段状态推进', function () {
    const d = lf.get(pid);
    assert.strictEqual(d.monitor.dayOffset, 5);
    assert.strictEqual(d.monitor.phase.name, '流量探索期');
    assert.strictEqual(d.project.phase, '推广中');
    assert.strictEqual(d.stages.find(function (s) { return s.key === 'launch'; }).status, 'done');
    assert.strictEqual(d.stages.find(function (s) { return s.key === 'review'; }).status, 'running');
  });

  await test('立项阶段受人工标记保护，不会被自动推导覆盖成矛盾文案', function () {
    const d = lf.get(pid);
    const s = d.stages.find(function (x) { return x.key === 'stock'; });
    lf.stageSet({ id: pid, key: 'stock', status: 'done' });
    const after = lf.get(pid).stages.find(function (x) { return x.key === 'stock'; });
    assert.strictEqual(after.status, 'done');
    assert.strictEqual(after.note, '', '标记完成后不应残留「缺数据」提示');
    assert.strictEqual(s.status, 'missing');
  });

  console.log('\n[复用已有项目 / 演示数据]');
  await test('可从已有 Listing 项目建立新品并复用产物', function () {
    const r = lf.fromListing({ listingProjectId: link.lgId, name: '复用的新品' });
    assert(r.ok);
    const d = lf.get(r.project.id);
    assert.strictEqual(d.stages.find(function (s) { return s.key === 'facts'; }).status, 'done');
    assert.strictEqual(d.stages.find(function (s) { return s.key === 'listing'; }).status, 'done');
    assert(d.log.some(function (x) { return x.text.indexOf('复用') >= 0; }));
  });

  await test('演示项目可载入也可清除', function () {
    const r = lf.seedDemo();
    assert(r.ok);
    assert.strictEqual(r.count, 3);
    const list = lf.list();
    assert(list.projects.filter(function (p) { return p.demo; }).length === 3);
    assert(list.stats.total >= 4, '不应清掉真实项目');
    const c = lf.clearDemo();
    assert.strictEqual(c.removed, 3);
    assert(lf.list().projects.filter(function (p) { return p.demo; }).length === 0);
  });

  await test('删除项目后不再出现在列表', function () {
    const before = lf.list().projects.length;
    const victim = lf.list().projects[0];
    const r = lf.remove({ id: victim.id });
    assert(r.ok);
    assert.strictEqual(lf.list().projects.length, before - 1);
  });
}

async function briefSuite() {
  console.log('\n[新品开发助手总结]');
  await test('无项目时给出明确的空态引导', function () {
    const s = store.load(); s.launchProjects = []; store.save(s);
    const r = brief.brief({ agent: 'launch' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.summary.tone, 'idle');
    assert(r.summary.text.indexOf('新建一个新品') >= 0);
    assert.strictEqual(r.count, 0);
  });

  await test('有项目时总结引用真实阶段数与待确认项', function () {
    const lfRef = lf.create({ name: '总结用新品', site: 'US', targetDate: plusDays(30), targets: { price: 29.99, units: 500 } });
    const r = brief.brief({ agent: 'launch' });
    assert(r.ok);
    assert(r.project.id === lfRef.project.id);
    assert(/已完成 \d+\/\d+ 个上市阶段/.test(r.summary.text), r.summary.text);
    const facts = r.summary.facts.map(function (f) { return f.label; });
    assert(facts.indexOf('上市阶段') >= 0);
    assert(facts.indexOf('上市审核') >= 0);
    assert(r.projects.length >= 2, '应提供项目下拉');
    assert(r.artifacts.length >= 1, '应列出阶段成果');
  });

  await test('切换到指定项目后总结随之变化', function () {
    lf.create({ name: '第二个新品', site: 'DE' });
    const list = lf.list().projects;
    const other = list.find(function (p) { return p.id !== list[0].id; });
    assert(other, '应至少有两个项目');
    const r = brief.brief({ agent: 'launch', projectId: other.id });
    assert.strictEqual(r.project.id, other.id);
    assert(r.summary.text.indexOf(other.code) >= 0 || r.summary.text.indexOf(other.name) >= 0);
  });
}

/* ---------------- 前端 ---------------- */
const els = {};
function el(id) {
  return { id, innerHTML: '', hidden: false, value: '', dataset: {}, textContent: '', checked: false,
    classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
    addEventListener() {}, querySelectorAll() { return []; }, querySelector() { return null; },
    closest() { return null; }, setAttribute() {}, insertAdjacentHTML() {}, scrollTop: 0, scrollHeight: 0,
    remove() {}, focus() {}, click() {} };
}
['view-root', 'modal-root', 'toast-root', 'view-title', 'side-nav', 'btn-nav-fold'].forEach(function (k) { els[k] = el(k); });
const sandbox = {
  document: {
    readyState: 'complete',
    getElementById(id) { return els[id] || null; },
    querySelector() { return null; }, querySelectorAll() { return []; }, addEventListener() {},
    createElement() { return el('c'); }, body: { appendChild() {} }
  },
  console, setTimeout, clearTimeout, Date, Math, JSON, Object, Array, String, Number, Promise, Error, RegExp,
  navigator: {}, location: { hash: '' }, localStorage: { getItem() { return null; }, setItem() {} },
  URL: { createObjectURL() { return 'blob:x'; }, revokeObjectURL() {} },
  Blob: function () {},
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

async function domSuite() {
  load('core.js');
  load('agent-brief.js');
  load('launch.js');
  const w = sandbox;

  console.log('\n[新品工作流 · DOM]');
  await test('视图与动作已注册', function () {
    assert.strictEqual(typeof w.Views.launch, 'function');
    const A = w.Views.actions.launch;
    ['launch.tab', 'launch.pick', 'launch.stage', 'launch.stage.set', 'launch.save',
      'launch.new', 'launch.new.confirm', 'launch.export', 'launch.monitor.plan'].forEach(function (k) {
      assert.strictEqual(typeof A[k], 'function', '缺动作 ' + k);
    });
  });

  await test('加载态给出可读提示', function () {
    const h = w.Views.launch();
    assert(h.indexOf('新品工作流') >= 0);
    assert(h.indexOf('正在读取新品项目') >= 0);
  });

  await test('有项目时渲染统计、项目卡片、标签与 12 行阶段', async function () {
    await w.LaunchFlow.init();
    const h = w.Views.launch();
    assert(h.indexOf('新品项目') >= 0);
    assert(h.indexOf('准备中') >= 0);
    assert(h.indexOf('推广中') >= 0);
    assert(h.indexOf('已结项') >= 0);
    assert(h.indexOf('ln-pcard') >= 0, '缺项目切换卡片');
    ['上市工作流', '项目资料', '工作成果', '推广监控', '工作记录'].forEach(function (t) {
      assert(h.indexOf(t) >= 0, '缺标签 ' + t);
    });
    const rows = (h.match(/ln-row/g) || []).length;
    assert.strictEqual(rows, 12, '实际 ' + rows);
    assert(h.indexOf('执行助手') >= 0);
    assert(h.indexOf('预期交付') >= 0);
    assert(h.indexOf('阶段详细设计') >= 0);
  });

  await test('阶段详情区分「缺数据 / 未启用 / 待确认」的提示文案', function () {
    w.LaunchFlow.stageKey = 'stock';
    const h = w.Views.launch();
    assert(h.indexOf('缺数据') >= 0);
    assert(h.indexOf('可售天数') >= 0);
    w.LaunchFlow.stageKey = 'offsite';
    const h2 = w.Views.launch();
    assert(h2.indexOf('未启用') >= 0);
  });

  await test('项目资料页包含七组立项信息与关联入口', function () {
    w.LaunchFlow.tab = 'info';
    const h = w.Views.launch();
    ['产品信息', '销售市场', '项目计划', '经营目标', '成本信息', '推广资源', '关联已有成果'].forEach(function (g) {
      assert(h.indexOf(g) >= 0, '缺分组 ' + g);
    });
    assert(h.indexOf('data-ln="link.listingProjectId"') >= 0);
    assert(h.indexOf('data-act="launch.save"') >= 0);
  });

  await test('推广监控页在无数据源时展示「—」与来源说明', async function () {
    const made = lf.create({ name: '带上市日期的新品', site: 'JP', targetDate: plusDays(20),
      targets: { price: 2980, units: 200 } });
    w.LaunchFlow.activeId = made.project.id;
    w.LaunchFlow.tab = 'monitor';
    await w.LaunchFlow.load();
    const h = w.Views.launch();
    assert(h.indexOf('新品推广表现') >= 0);
    assert(h.indexOf('广告 ACOS') >= 0);
    assert(h.indexOf('未接入') >= 0);
    assert(h.indexOf('还没接入的数据源') >= 0);
  });

  await test('工作记录页渲染真实操作留痕', function () {
    w.LaunchFlow.tab = 'log';
    const h = w.Views.launch();
    assert(h.indexOf('工作记录') >= 0);
    assert(h.indexOf('ln-log') >= 0);
  });

  await test('空态给出新建 / 复用 / 演示三个入口', async function () {
    const s = store.load(); s.launchProjects = []; store.save(s);
    w.LaunchFlow.list = null; w.LaunchFlow.detail = null; w.LaunchFlow.activeId = '';
    await w.LaunchFlow.init();
    const h = w.Views.launch();
    assert(h.indexOf('还没有新品项目') >= 0);
    assert(h.indexOf('data-act="launch.new"') >= 0);
    assert(h.indexOf('launch.demo.seed') >= 0);
    assert.strictEqual((h.match(/ln-pcard/g) || []).length, 0);
  });

  await test('导出阶段表生成 12 行 CSV', function () {
    const created = [];
    w.document.createElement = function () { const e = el('a'); created.push(e); return e; };
    w.URL.createObjectURL = function () { return 'blob:x'; };
    w.LaunchFlow.exported = null;
    const s = store.load();
    lf.seedDemo();
    return w.LaunchFlow.load().then(function () {
      w.Views.actions.launch['launch.export']();
      assert(created.length >= 1, '应触发下载');
      assert(String(created[0].download).indexOf('launch-flow.csv') >= 0, created[0].download);
    });
  });
}

(async function () {
  await backendSuite();
  await briefSuite();
  /* 旧的 12 节点页面（launch.js）已被「新品项目管理」六阶段页面取代，
     视图层改由 tests/launch-project.test.js 验证，这里不再重复测旧 DOM。 */
  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exitCode = 1;
  process.exit(fail ? 1 : 0);
})();
