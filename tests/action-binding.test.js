/* 全站一致性：所有视图的 data-act 必须有对应动作实现
   这类问题（按钮写了 cal.goDiag，动作却注册成 goDiag）会导致"点了没反应"，且很难人工发现 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'acts-'));
process.env.LI_DATA_DIR = TMP;

let pass = 0, fail = 0;
function test(name, fn) { try { fn(); console.log('  ✓ ' + name); pass++; } catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; } }

function el(id) {
  return { id, innerHTML: '', dataset: {}, value: '', checked: false, files: [], options: [], selectedIndex: 0,
    style: {}, classList: { toggle() {}, add() {}, remove() {} }, addEventListener() {},
    querySelectorAll() { return []; }, querySelector() { return null; }, closest() { return null; },
    setAttribute() {}, insertAdjacentHTML() {}, remove() {}, focus() {}, reset() {} };
}
const els = {};
['view-root', 'modal-root', 'toast-root', 'view-title', 'side-nav', 'btn-nav-fold', 'btn-notify', 'nav']
  .forEach(function (k) { els[k] = el(k); });

const sandbox = {
  document: { readyState: 'complete', getElementById: function (i) { return els[i] || null; },
    querySelector() { return null; }, querySelectorAll() { return []; }, addEventListener() {},
    createElement() { return el('c'); }, body: { appendChild() {} } },
  console, setTimeout, clearTimeout, URL, Blob: function () {}, FileReader: function () {}, navigator: {},
  TextEncoder, atob: function (s) { return Buffer.from(s, 'base64').toString('binary'); },
  Date, Math, JSON, Object, Array, String, Number, Promise, Error, RegExp, Buffer,
  FormData: function () { this.get = function () { return ''; }; },
  location: { hash: '' }, localStorage: { getItem() { return null; }, setItem() {} },
  confirm: function () { return true; },
  fetch: async function () { return { json: async function () { return { ok: false }; } }; }
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
sandbox.window.addEventListener = function () {};
sandbox.window.dispatchEvent = function () {};
vm.createContext(sandbox);

// 必须与 index.html 的脚本顺序一致，否则动作注册会不完整导致误报
const ORDER = ['core.js', 'agent-panel.js', 'nav.js', 'agent-brief.js', 'knowledge-base.js', 'home.js', 'calendar.js', 'daily-ops.js',
  'listing-gen.js', 'supply.js', 'business-ops.js', 'analytics.js', 'data-center.js', 'kb-center.js', 'connect-center.js', 'team-center.js',
  'settings.js',
  'ai-assistant.js', 'ai-workbench.js', 'orchestrator-ui.js', 'automation-ui.js', 'selection-score-ui.js', 'platform-console.js', 'launch-project.js', 'promo-monitor.js', 'app-center.js', 'agent-center.js', 'ai-logs.js',
  'launch.js', 'competitor-monitor.js', 'keyword-center.js', 'workbench.js', 'goals.js', 'alert-rules.js', 'asin-owners.js',
  'inspection.js', 'modelconfig.js', 'competitor.js',
  'diagnosis.js', 'selection.js', 'selection-assistant.js', 'ads-pro.js', 'keyword-research.js', 'agent-panel-auto.js', 'ops-admin.js', 'app.js'];
ORDER.forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', f), 'utf8'), sandbox, { filename: f });
});

/* 与 app.js 的启动一致：调度中心的动作是在 bind() 里注册的，这里要显式跑一次，
   否则会把 orc.* 误判成"点了没反应"。 */
if (sandbox.window.OrchestratorUI && sandbox.window.OrchestratorUI.bind) sandbox.window.OrchestratorUI.bind();
if (sandbox.window.AutomationUI && sandbox.window.AutomationUI.bind) sandbox.window.AutomationUI.bind();
if (sandbox.window.SelectionScoreUI && sandbox.window.SelectionScoreUI.bind) sandbox.window.SelectionScoreUI.bind();
if (sandbox.window.PlatformConsole && sandbox.window.PlatformConsole.bind) sandbox.window.PlatformConsole.bind();
if (sandbox.window.LaunchProject && sandbox.window.LaunchProject.bind) sandbox.window.LaunchProject.bind();
if (sandbox.window.PromoMonitor && sandbox.window.PromoMonitor.bind) sandbox.window.PromoMonitor.bind();

sandbox.App.state = { config: {}, quota: null, products: [], plans: [], mismatches: [], kpis: {}, settings: {} };

// 汇总所有命名空间下的动作键
const ALL = {};
Object.keys(sandbox.Views.actions || {}).forEach(function (ns) {
  const o = sandbox.Views.actions[ns];
  if (o && typeof o === 'object') Object.keys(o).forEach(function (k) { ALL[k] = ns; });
});
// app.js 内联处理的全局动作
const GLOBAL_ACTS = ['nav-view', 'modal-close', 'modal-mask', 'nav-notifications'];

console.log('\n[全站按钮可点性]');
test('动作注册表已加载（>300 个）', function () {
  assert(Object.keys(ALL).length > 300, '实际 ' + Object.keys(ALL).length);
});

const views = Object.keys(sandbox.Views).filter(function (v) { return typeof sandbox.Views[v] === 'function'; });
const problems = [];
views.forEach(function (v) {
  let html = '';
  try { html = sandbox.Views[v](); } catch (e) { problems.push(v + ' 渲染异常：' + e.message); return; }
  if (typeof html !== 'string' || !html) return;
  const acts = [];
  const re = /data-act="([^"]+)"/g;
  let m;
  while ((m = re.exec(html))) { if (acts.indexOf(m[1]) < 0) acts.push(m[1]); }
  const missing = acts.filter(function (a) { return !ALL[a] && GLOBAL_ACTS.indexOf(a) < 0; });
  if (missing.length) problems.push(v + ' 缺动作：' + missing.join(', '));
});

test('每个视图的 data-act 都有已注册实现', function () {
  assert.deepStrictEqual(problems, [], '\n  ' + problems.join('\n  '));
});

/* 上面只覆盖「有数据时」渲染出来的按钮；加载态/空态里的按钮扫不到，容易漏检。
   这里直接扫源码里的全部 data-act，并按 app.js 的别名表（Views.actAlias）判定是否可分发。 */
test('源码中所有 data-act 都能被分发（含加载态、空态按钮）', function () {
  const alias = sandbox.Views.actAlias || {};
  const CHANGE_ACTS = ['diag.file'];   // 走 change 事件而非 click
  function canDispatch(act) {
    if (GLOBAL_ACTS.indexOf(act) >= 0 || CHANGE_ACTS.indexOf(act) >= 0) return true;
    if (ALL[act]) return true;
    const dot = act.indexOf('.');
    if (dot > 0) {
      const ns = alias[act.slice(0, dot)];
      const o = ns && sandbox.Views.actions[ns];
      if (o && typeof o[act.slice(dot + 1)] === 'function') return true;
    }
    return false;
  }
  const dir = path.join(__dirname, '..', 'public', 'js');
  /* 独立页面（登录页、授权中心）自带事件委托，不经过主 App 的 data-act 分发，
     其按钮在各自脚本的 bind() 里处理，不参与本检查。 */
  const STANDALONE = ['login.js', 'grant.js'];
  const bad = {};
  fs.readdirSync(dir).filter(function (f) { return /\.js$/.test(f) && STANDALONE.indexOf(f) < 0; }).forEach(function (f) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    const re = /data-act="([^"']+)"/g;
    let m;
    while ((m = re.exec(src))) {
      const act = m[1];
      if (!act || act.indexOf('+') >= 0) continue;   // 动态拼接的跳过
      if (!canDispatch(act)) (bad[act] = bad[act] || []).push(f);
    }
  });
  assert.deepStrictEqual(bad, {}, '以下按钮点了没反应：' +
    Object.keys(bad).map(function (a) { return a + '(' + bad[a].join(',') + ')'; }).join('、'));
});

console.log('\n[命名空间前缀]');
test('按模块使用前缀，不使用裸键名（防止跨页冲突）', function () {
  const bare = [];
  Object.keys(sandbox.Views.actions || {}).forEach(function (ns) {
    const o = sandbox.Views.actions[ns];
    if (!o || typeof o !== 'object') return;
    // calendar/automation/datacenter/settings/listingGen 必须带前缀
    const needPrefix = ['calendar', 'datacenter', 'settings', 'listingGen'];
    if (needPrefix.indexOf(ns) < 0) return;
    Object.keys(o).forEach(function (k) {
      if (k.indexOf('.') < 0 && bare.indexOf(ns + '.' + k) < 0) bare.push(ns + '.' + k);
    });
  });
  assert.deepStrictEqual(bare, [], '以下动作缺前缀：' + bare.join(', '));
});

console.log('\n[视图守卫]');
test('renderIf 只在当前视图匹配时重绘', function () {
  sandbox.Views.__a = function () { return '<div>PAGE_A</div>'; };
  sandbox.Views.__b = function () { return '<div>PAGE_B</div>'; };
  sandbox.App.view = '__b';
  sandbox.App.render();
  assert(els['view-root'].innerHTML.indexOf('PAGE_B') >= 0);
  sandbox.App.renderIf('__a');   // 旧页回调迟到
  assert(els['view-root'].innerHTML.indexOf('PAGE_B') >= 0, '旧页回调不应覆盖当前页');
  sandbox.App.view = '__a';
  sandbox.App.renderIf('__a');   // 当前页回调
  assert(els['view-root'].innerHTML.indexOf('PAGE_A') >= 0, '当前页回调应正常重绘');
});

console.log('\n[我的 ASIN 巡检侧边 Agent]');
test('监控页默认收起 Agent，展开后有完整面板与分界线', function () {
  /* 默认收起：面板常驻会挤占内容区，需用户主动展开 */
  const folded = sandbox.Views.monitor();
  assert(folded.indexOf('ap-layout-main') >= 0 && folded.indexOf('监控商品列表') >= 0, '主内容应始终存在');

  /* 模拟用户展开 */
  const s = sandbox.AgentPanel.st('monitor');
  s.open = true;
  const html = sandbox.Views.monitor();
  assert(html.indexOf('我的 ASIN 巡检 Agent') >= 0, '缺少 Agent 名称');
  assert(html.indexOf('对话助手') >= 0 && html.indexOf('任务管理') >= 0 && html.indexOf('工作流') >= 0, '缺少三个 Tab');
  assert(html.indexOf('ap-divider') >= 0, '缺少可拖动分界线');
  s.open = false;
});
test('收起后显示机器人图标侧边栏，点击可展开', function () {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'agent-panel.js'), 'utf8');
  assert(src.indexOf('ROBOT_ICON') >= 0, '收起态应有机器人图标');
  assert(src.indexOf('data-act="ap.toggle"') >= 0, '收起态应可点击展开');
  assert(src.indexOf('pointerdown') >= 0 && src.indexOf('s.open = false') >= 0, '拖动分界线应能收起面板');
});

console.log('\n[Agent 面板统一]');
test('Listing 生成页带 Agent 面板（默认收起，展开后可用）', function () {
  sandbox.AgentPanelAuto.init();
  const s = sandbox.AgentPanel.st('listing');
  s.open = true;                       /* 展开后验证面板真实存在 */
  const html = sandbox.Views.listing();
  assert(/class="ap-layout[\s"]/.test(html), '应输出 ap-layout 容器');
  assert(html.indexOf('class="ap"') >= 0, '缺少右侧 Agent 面板');
  s.open = false;
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'listing-gen.js'), 'utf8');
  assert(src.indexOf('lg-ap-layout') < 0, 'A+ 三栏类名不得包含 ap-layout 子串（会被误判成已接入面板）');
});
test('关键词监控页改用标准 Agent 面板，不再有私有面板', function () {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'keyword-center.js'), 'utf8');
  assert(src.indexOf('w.AgentPanel.render') >= 0, '应调用标准面板渲染');
  assert(src.indexOf("class=\"kc-agent") < 0, '不应再输出私有 kc-agent 面板');
  assert(src.indexOf('data-act="kc.agent.toggle"') < 0, '不应再有私有收起按钮');
});
test('标准面板三个基础 Tab 常驻，执行日志只在有真实记录时才出现', function () {
  const P = sandbox.AgentPanel;
  /* 面板默认收起，先展开再验内容 */
  P.st('t-base').open = true;
  P.st('t-log').open = true;
  const base = P.render({ view: 't-base', name: 'A' });
  assert(base.indexOf('对话助手') >= 0 && base.indexOf('任务管理') >= 0 && base.indexOf('工作流') >= 0, '缺少三个基础 Tab');
  assert(base.indexOf('执行日志') < 0, '没有日志数据时不应出现执行日志页签');
  const withLogs = P.render({ view: 't-log', name: 'A',
    logs: [{ tool: 'kw.collect', ok: true, at: new Date().toISOString(), credits: 12, ms: 800 }] });
  assert(withLogs.indexOf('执行日志') >= 0, '有真实记录时应出现执行日志页签');
});
test('页面注册的数据上下文不会被渲染覆盖（否则模型拿不到真实数据）', function () {
  const P = sandbox.AgentPanel;
  P.context('t-ctx', function () { return { 真实: 1 }; });
  P.render({ view: 't-ctx', name: 'A' });
  assert(typeof P._meta['t-ctx'].context === 'function', '渲染后上下文取数函数应保留');
});
test('面板可接收页面提供的真实待办', function () {
  const P = sandbox.AgentPanel;
  P.st('t-task').open = true;          /* 默认收起，展开后验待办渲染 */
  P.st('t-task').tab = 'task';
  const html = P.render({ view: 't-task', name: 'A', tasks: [{ title: '核对核心词排名', status: '待处理' }] });
  assert(html.indexOf('核对核心词排名') >= 0, '应渲染页面提供的待办');
});

console.log('\n[独立授权页]');
test('授权页自带事件委托：全部 data-act 都有处理分支', function () {
  const p = path.join(__dirname, '..', 'public', 'js', 'grant.js');
  const src = fs.readFileSync(p, 'utf8');
  const acts = {};
  const re = /data-act="([^"']+)"/g;
  let m;
  while ((m = re.exec(src))) acts[m[1]] = true;
  assert(Object.keys(acts).length >= 5, '应扫描到授权页按钮');
  Object.keys(acts).forEach(function (a) {
    assert(src.indexOf("act === '" + a + "'") >= 0, '授权页按钮 ' + a + ' 没有处理分支');
  });
});
test('授权页与登录页都在服务端有独立静态入口', function () {
  const pub = path.join(__dirname, '..', 'public');
  ['grant.html', 'login.html'].forEach(function (f) {
    assert(fs.existsSync(path.join(pub, f)), f + ' 应存在');
  });
  const grant = fs.readFileSync(path.join(pub, 'grant.html'), 'utf8');
  assert(grant.indexOf('/js/grant.js') >= 0 && grant.indexOf('/css/grant.css') >= 0, '授权页应加载自己的脚本与样式');
  assert(grant.indexOf('gate') >= 0, '授权页应有未授权闸门');
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
if (fail) process.exitCode = 1;
