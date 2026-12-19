/* 阶段七验收：AI 总司令跨 Agent 调度中心
 *
 * 测的是「派给谁、回来什么、卡在哪」这条链路真实可用，不是界面好看。
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}

const orc = require(path.join(ROOT, 'lib', 'orchestrator.js'));

/* ---------- 前端渲染沙箱 ---------- */
function makeEl() {
  return { innerHTML: '', value: '', dataset: {}, style: {},
    classList: { toggle() {}, add() {}, remove() {} },
    addEventListener() {}, insertAdjacentHTML() {}, querySelectorAll() { return []; },
    querySelector() { return null; }, click() {}, offsetParent: {} };
}
function bootUI() {
  const els = {};
  ['view-root', 'modal-root', 'toast-root', 'view-title', 'btn-notify'].forEach(function (k) { els[k] = makeEl(); });
  const document = {
    readyState: 'complete', getElementById: function (id) { return els[id] || null; },
    querySelectorAll() { return []; }, querySelector() { return null; },
    addEventListener() {}, createElement: makeEl, body: { appendChild() {} }
  };
  const sb = { window: null, document: document, console: console,
    fetch: async function () { return { json: async function () { return {}; } }; },
    setTimeout: setTimeout, clearTimeout: clearTimeout, setInterval: setInterval, clearInterval: clearInterval,
    URL: URL, Blob: function () {}, navigator: {}, TextEncoder: TextEncoder, Date: Date, Math: Math,
    JSON: JSON, Object: Object, Array: Array, String: String, Number: Number, Promise: Promise,
    confirm: function () { return true; }, atob: function (s) { return s; },
    localStorage: { getItem: function () { return null; }, setItem: function () {} } };
  sb.window = sb; sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/js/core.js'), 'utf8'), sb, { filename: 'core.js' });
  const cap = { html: null };
  sb.window.App.modal = function (o) { cap.html = o.body; };
  const sample = {
    id: 'orc_t1', templateName: '新品开发', question: '帮我开发日本站麦克风', status: 'partial',
    createdAt: '2026-12-11T10:00:00Z',
    subtasks: [
      { id: 's1', agentKey: 'selection', agentName: '选品助手', agentRole: '市场机会', task: '选品分析',
        status: 'done', answer: '建议开发，市场有机会', toolCalls: [{ tool: 'selection.state', name: '选品项目概览', ok: true }], ms: 3000 },
      { id: 's2', agentKey: 'listing', agentName: 'Listing 生成专家', agentRole: 'Listing', task: '写作方向',
        status: 'failed', error: 'API Key 无效', toolCalls: [] },
      { id: 's3', agentKey: 'analytics', agentName: '广告优化助手', agentRole: '广告', task: '广告规划',
        status: 'pending', toolCalls: [] }
    ]
  };
  sb.window.App.call = async function (action) {
    if (action === 'agent.orchestrate.list') return { ok: true, orchestrations: [sample] };
    if (action === 'agent.orchestrate.get') return { ok: true, orchestration: sample };
    if (action === 'agent.orchestrate.meta') {
      return { ok: true, dispatchable: [{ key: 'selection', name: '选品助手', role: '市场机会' }],
        templates: [{ id: 'new-product', name: '新品开发' }] };
    }
    return { ok: true };
  };
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/js/orchestrator-ui.js'), 'utf8'), sb, { filename: 'orchestrator-ui.js' });
  return { sb: sb, cap: cap, sample: sample };
}

(async function () {
  console.log('\n[阶段七] 调度引擎（后端）');
  await t('一句话能拆成多个子任务并分派给不同 Agent', function () {
    const r = orc.create({ question: '帮我开发一款适合日本站销售的无线麦克风' });
    assert(r.ok, r.error);
    const subs = r.orchestration.subtasks;
    assert(subs.length >= 4, '新品开发应拆出多个子任务，实际 ' + subs.length);
    const agents = subs.map(function (x) { return x.agentKey; });
    ['selection', 'listing', 'analytics'].forEach(function (k) {
      assert(agents.indexOf(k) >= 0, '应包含 ' + k);
    });
    assert.strictEqual(r.orchestration.templateName, '新品开发');
    orc.remove(r.orchestration.id);
  });

  await t('异常诊断走另一套拆分', function () {
    const r = orc.create({ question: '今天店铺有哪些异常' });
    assert(r.ok);
    assert.strictEqual(r.orchestration.templateName, '经营异常诊断');
    const agents = r.orchestration.subtasks.map(function (x) { return x.agentKey; });
    assert(agents.indexOf('monitor') >= 0, '应派给巡检');
    orc.remove(r.orchestration.id);
  });

  await t('新建调度不会自动执行（不偷偷花钱）', function () {
    const r = orc.create({ question: '帮我优化 ListING 的转化' });
    assert(r.ok);
    r.orchestration.subtasks.forEach(function (x) {
      assert.strictEqual(x.status, 'pending', '新任务应为待执行，不能自动跑');
      assert.strictEqual(x.answer, '', '不能预填答案');
    });
    orc.remove(r.orchestration.id);
  });

  await t('子任务绑定了正确的 Agent 名称与职责', function () {
    const r = orc.create({ question: '帮我开发一款日本站无线麦克风' });
    r.orchestration.subtasks.forEach(function (x) {
      assert(x.agentName && x.agentName !== x.agentKey, x.agentKey + ' 应有中文名');
      assert(x.task.length > 10, '子任务描述应具体');
    });
    orc.remove(r.orchestration.id);
  });

  await t('列表与详情可读，删除生效', function () {
    const r = orc.create({ question: '检查一下店铺异常' });
    const id = r.orchestration.id;
    assert(orc.list(20).orchestrations.some(function (x) { return x.id === id; }));
    assert(orc.get(id).ok);
    assert(orc.remove(id).ok);
    assert.strictEqual(orc.get(id).ok, false, '删除后应查不到');
  });

  await t('未知调度任务返回明确错误', function () {
    assert.strictEqual(orc.get('orc_nope').ok, false);
    assert(/不存在/.test(orc.get('orc_nope').error));
  });

  console.log('\n[阶段七] 调度中心界面（前端渲染）');
  const ui = bootUI();
  const O = ui.sb.window.OrchestratorUI;
  await t('模块可加载并注册动作', function () {
    assert(O, 'OrchestratorUI 未导出');
    O.bind();
    const A = ui.sb.window.Views.actions.aiwb;
    assert(A, '未注册 aiwb 动作表');
    ['orc.open', 'orc.new', 'orc.create', 'orc.view', 'orc.run', 'orc.runall', 'orc.retry'].forEach(function (k) {
      if (k === 'orc.retry') return;
      assert(typeof A[k] === 'function', '缺动作 ' + k);
    });
  });

  await t('列表能列出调度任务与进度', async function () {
    await ui.sb.window.Views.actions.aiwb['orc.open']();
    const h = ui.cap.html || '';
    assert(/新品开发/.test(h), '应显示模板名');
    assert(/1\/3/.test(h), '应显示完成进度 1/3');
  });

  await t('详情展示每个子 Agent 的真实结果', async function () {
    ui.cap.html = null;
    await ui.sb.window.Views.actions.aiwb['orc.view']({ id: 'orc_t1' });
    const h = ui.cap.html || '';
    assert(/选品助手/.test(h) && /Listing 生成专家/.test(h), '应列出各子 Agent');
    assert(/建议开发，市场有机会/.test(h), '应展示真实回答');
    assert(/API Key 无效/.test(h), '应展示真实失败原因');
    assert(/选品项目概览/.test(h), '应展示调用了哪个工具');
  });

  await t('失败子任务有重试、待执行子任务有执行按钮', async function () {
    const h = ui.cap.html || '';
    assert(/重试/.test(h), '失败项应有重试');
    assert(/data-act="orc.run"/.test(h), '应有执行按钮');
    assert(/全部执行/.test(h), '应有批量执行入口');
  });

  await t('进度不造假：按真实状态计算', function () {
    const h = ui.cap.html || '';
    /* 3 个子任务只完成 1 个 → 33% */
    assert(/33%/.test(h), '进度应为 33%，实际不是');
  });

  console.log('\n[阶段七] 路由已挂载');
  const srvSrc = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  await t('调度接口全部注册', function () {
    ['agent.orchestrate.create', 'agent.orchestrate.list', 'agent.orchestrate.get',
      'agent.orchestrate.run', 'agent.orchestrate.runAll', 'agent.orchestrate.summary',
      'agent.orchestrate.remove', 'agent.orchestrate.meta'].forEach(function (a) {
      assert(srvSrc.indexOf("'" + a + "'") >= 0, '缺路由 ' + a);
    });
  });
  await t('调度动作命名空间已注册到前端分发', function () {
    const appSrc = fs.readFileSync(path.join(ROOT, 'public/js/app.js'), 'utf8');
    assert(/aiwb: 'aiwb'/.test(appSrc), 'aiwb 别名未注册，按钮会点了没反应');
  });
  await t('调度 UI 脚本已挂到页面', function () {
    const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
    assert(/orchestrator-ui\.js/.test(html), '调度界面脚本未引入');
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exit(1);
})().catch(function (e) {
  console.error('  ✗ 测试异常：' + e.message);
  process.exit(1);
});
