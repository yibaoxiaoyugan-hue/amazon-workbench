/* 新品项目管理（六阶段）验收
 *
 * 重点：
 *  1) 六阶段与默认子任务数量符合规格（10/8/9/9/9/10）；
 *  2) 进度由真实子任务算出，不手填；
 *  3) 未完成阶段不得确认上市；完成后能记 D0；
 *  4) 成果可版本迭代；工作记录留痕。
 */
'use strict';
process.env.LI_DATA_DIR = require('path').join(require('os').tmpdir(), '_lp_test_' + Date.now());
try { require('fs').rmSync(process.env.LI_DATA_DIR, { recursive: true, force: true }); } catch (e) { /* 首次 */ }

const assert = require('assert');
const path = require('path');
const fs = require('fs');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}

const LS = require(path.join(ROOT, 'lib/launch-stages.js'));
const LP = require(path.join(ROOT, 'lib/launch-project.js'));

function allDone(id, stageKey) {
  const d = LP.detail(id);
  const s = d.tabs.plan.stages.find(function (x) { return x.key === stageKey; });
  s.tasks.forEach(function (tk) {
    LP.setTask({ id: id, stageKey: stageKey, taskKey: tk.key, status: 'done' });
  });
}

(async function () {
  console.log('\n[阶段体系] 六大阶段符合规格');
  await t('恰好 6 个阶段，名称正确', function () {
    assert.strictEqual(LS.STAGES.length, 6);
    const names = LS.STAGES.map(function (s) { return s.name; });
    ['市场调研', '采购生产', '内容制作', '推广计划', '物流入仓', '新品上市准备']
      .forEach(function (n, i) { assert.strictEqual(names[i], n, '第 ' + (i + 1) + ' 阶段应为 ' + n); });
  });

  await t('默认子任务数量为 10/8/9/9/9/10', function () {
    const want = [10, 8, 9, 9, 9, 10];
    LS.STAGES.forEach(function (s, i) {
      assert.strictEqual(s.tasks.length, want[i], s.name + ' 应有 ' + want[i] + ' 个默认子任务，实际 ' + s.tasks.length);
    });
  });

  await t('每阶段配了执行 Agent 与预期成果', function () {
    LS.STAGES.forEach(function (s) {
      assert(s.agent, s.name + ' 缺执行 Agent');
      assert(s.agentId, s.name + ' 缺 Agent id');
      assert(s.expect, s.name + ' 缺预期成果');
    });
  });

  await t('不再有 12 个固定节点：对外只有 6 个', function () {
    const v = LP.list();
    assert.strictEqual(v.stages.length, 6);
  });

  console.log('\n[项目] 创建与默认子任务');
  let pid = '';
  await t('新建项目自动展开六阶段的默认子任务', function () {
    const r = LP.create({ name: 'EJoy Uni S USB 麦克风', site: 'JP', expectLaunch: '2027-01-19', owner: '小林' });
    assert.strictEqual(r.ok, true, r.error);
    pid = r.project.id;
    const v = LP.projectView(r.project);
    assert.strictEqual(v.stages.length, 6);
    assert.strictEqual(v.progress, 0, '新项目进度应为 0');
    assert.strictEqual(v.canLaunch, false, '新项目不能直接上市');
    v.stages.forEach(function (s) { assert.strictEqual(s.status, 'pending'); });
  });

  await t('缺名称时拒绝创建', function () {
    assert.strictEqual(LP.create({}).ok, false);
  });

  console.log('\n[进度] 由真实子任务算出');
  await t('完成一个阶段 → 进度 1/6', function () {
    allDone(pid, 'research');
    const v = LP.detail(pid).project;
    assert.strictEqual(v.stages[0].status, 'done', '市场调研应已完成');
    assert.strictEqual(v.progress, 17, '2/6 之前应是 17%，实际 ' + v.progress);
    assert.strictEqual(v.doneStages, 1);
  });

  await t('部分完成 → 阶段显示进行中', function () {
    const d = LP.detail(pid);
    const s = d.tabs.plan.stages.find(function (x) { return x.key === 'content'; });
    LP.setTask({ id: pid, stageKey: 'content', taskKey: s.tasks[0].key, status: 'running' });
    const v = LP.detail(pid).project;
    const c = v.stages.find(function (x) { return x.key === 'content'; });
    assert.strictEqual(c.status, 'running', '内容制作应为进行中');
  });

  await t('任一子任务延期 → 阶段标记已延期', function () {
    const d = LP.detail(pid);
    const s = d.tabs.plan.stages.find(function (x) { return x.key === 'promo'; });
    LP.setTask({ id: pid, stageKey: 'promo', taskKey: s.tasks[0].key, status: 'blocked' });
    const v = LP.detail(pid).project;
    const p = v.stages.find(function (x) { return x.key === 'promo'; });
    assert.strictEqual(p.status, 'blocked', '推广计划应为已延期');
  });

  await t('完成时写入完成时间（供「预计完成」列）', function () {
    const d = LP.detail(pid);
    const s = d.tabs.plan.stages[0];
    assert(s.finishedAt, '已完成阶段应有完成时间');
  });

  console.log('\n[子任务] 可按项目增删');
  await t('可新增自定义子任务', function () {
    const before = LP.detail(pid).project.stages[0].total;
    const r = LP.addTask({ id: pid, stageKey: 'research', name: '线下渠道调研' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(LP.detail(pid).project.stages[0].total, before + 1);
  });

  await t('可删除子任务', function () {
    const d = LP.detail(pid);
    const s = d.tabs.plan.stages[0];
    const custom = s.tasks.find(function (x) { return x.custom; });
    assert(custom, '应有自定义任务');
    const before = s.total;
    LP.delTask({ id: pid, stageKey: 'research', taskKey: custom.key });
    assert.strictEqual(LP.detail(pid).project.stages[0].total, before - 1);
  });

  await t('非法状态被拒绝', function () {
    const d = LP.detail(pid);
    const s = d.tabs.plan.stages[0];
    const r = LP.setTask({ id: pid, stageKey: 'research', taskKey: s.tasks[0].key, status: 'hacked' });
    assert.strictEqual(r.ok, false);
  });

  console.log('\n[上市] 必须先完成六阶段');
  await t('未完成时确认上市被拒绝，并说明缺哪些', function () {
    const r = LP.confirmLaunch({ id: pid });
    assert.strictEqual(r.ok, false);
    assert(/还有阶段未完成/.test(r.error), '错误信息应说明原因，实际：' + r.error);
    assert(/采购生产|内容制作/.test(r.error));
  });

  await t('六阶段全部完成 → 可上市并记 D0', function () {
    ['procure', 'content', 'promo', 'logistics', 'prelaunch'].forEach(function (k) { allDone(pid, k); });
    const v = LP.detail(pid).project;
    /* promo 之前被标记过 blocked，这里重设为 done 覆盖 */
    assert.strictEqual(v.canLaunch, true, '全部完成后应可上市，进度 ' + v.progress);
    const r = LP.confirmLaunch({ id: pid, date: '2027-01-19' });
    assert.strictEqual(r.ok, true, r.error);
    assert.strictEqual(r.d0, '2027-01-19');
    assert.strictEqual(LP.detail(pid).project.status, 'launched');
  });

  console.log('\n[成果] 版本迭代 + 工作记录');
  await t('同名成果多次保存形成多版本', function () {
    LP.saveFile({ id: pid, name: '市场调研报告', stageKey: 'research', content: 'v1 初稿' });
    LP.saveFile({ id: pid, name: '市场调研报告', stageKey: 'research', content: 'v2 增补竞品' });
    const v = LP.fileVersions({ id: pid, name: '市场调研报告' });
    assert.strictEqual(v.versions.length, 2);
    assert.strictEqual(v.latest.version, 2, '最新版本应是 v2');
    assert.strictEqual(v.latest.content, 'v2 增补竞品');
  });

  await t('工作记录自动留痕（建项目/改任务/确认上市）', function () {
    const logs = LP.detail(pid).tabs.logs;
    assert(logs.length >= 3, '至少应有建项目、改任务、确认上市记录，实际 ' + logs.length);
    const txt = logs.map(function (l) { return l.text; }).join(' ');
    assert(/创建项目/.test(txt), '缺创建记录');
    assert(/确认正式上市/.test(txt), '缺上市记录');
  });

  await t('可手工补充工作记录', function () {
    const before = LP.detail(pid).tabs.logs.length;
    LP.addLog({ id: pid, text: '和供应商确认了首批交期' });
    assert.strictEqual(LP.detail(pid).tabs.logs.length, before + 1);
  });

  console.log('\n[筛选] 列表按站点/状态过滤');
  await t('站点筛选生效', function () {
    LP.create({ name: '美站测试款', site: 'US' });
    assert.strictEqual(LP.list({ site: 'US' }).projects.length, 1);
    assert(LP.list({ site: 'JP' }).projects.every(function (p) { return p.site === 'JP'; }));
  });

  await t('状态筛选：已完成只返回已上市', function () {
    const r = LP.list({ state: 'completed' });
    assert(r.projects.every(function (p) { return p.status === 'launched'; }));
    assert(r.projects.length >= 1);
  });

  await t('筛选项来自真实数据', function () {
    const f = LP.list().filters;
    assert(f.sites.length >= 2, '应有至少两个站点');
    assert(f.sites.every(function (x) { return x.name; }), '站点要有中文名');
  });

  console.log('\n[界面] 视图能渲染');
  await t('列表页与详情页都渲染出关键内容', async function () {
    function mkEl() {
      return { innerHTML: '', value: '', dataset: {}, style: {},
        classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {},
        querySelectorAll() { return []; }, querySelector() { return null; },
        appendChild() {}, click() {} };
    }
    const els = {};
    ['view-root', 'modal-root', 'toast-root', 'view-title', 'btn-notify', 'sidebar'].forEach(function (k) { els[k] = mkEl(); });
    const document = { readyState: 'complete', getElementById: function (a) { return els[a] || null; },
      querySelectorAll() { return []; }, querySelector() { return null; },
      addEventListener() {}, createElement: mkEl, body: { appendChild() {} } };
    const sb = { window: null, document: document, console: console,
      setTimeout: setTimeout, clearTimeout: clearTimeout, setInterval: setInterval, clearInterval: clearInterval,
      URL: URL, URLSearchParams: URLSearchParams, Date: Date, Math: Math, JSON: JSON, Object: Object,
      Array: Array, String: String, Number: Number, Promise: Promise,
      localStorage: { getItem() { return null; }, setItem() {} },
      location: { hash: '' }, addEventListener() {} };
    sb.window = sb; sb.globalThis = sb;
    vm.createContext(sb);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/js/core.js'), 'utf8'), sb, { filename: 'core.js' });
    sb.window.App.view = 'launch';
    sb.window.App.call = async function (a, p) {
      if (a === 'launchp.list') return LP.list(p);
      if (a === 'launchp.detail') return LP.detail(p.id);
      return { ok: true };
    };
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/js/launch-project.js'), 'utf8'), sb, { filename: 'launch-project.js' });
    sb.window.LaunchProject.bind();

    await sb.window.Views.actions.lp['lp.refresh']();
    const listHtml = sb.window.Views['launch']();
    assert(/新品项目管理/.test(listHtml), '缺标题');
    assert(/＋ 新建项目/.test(listHtml), '缺新建按钮');
    LS.STAGES.forEach(function (s) { assert(listHtml.indexOf(s.name) >= 0, '矩阵缺阶段列 ' + s.name); });
    assert(/已完成/.test(listHtml) && /进度/.test(listHtml), '缺状态与进度列');

    await sb.window.LaunchProject.open(pid);
    const dHtml = sb.window.Views['launch']();
    assert(dHtml.indexOf('EJoy') >= 0, '详情页应显示项目名');
    ['工作计划', '项目目标', '项目资料', '工作成果', '工作记录']
      .forEach(function (x) { assert(dHtml.indexOf(x) >= 0, '缺页签 ' + x); });
    ['工作阶段', '执行工具', '预计完成', '状态', '成果']
      .forEach(function (x) { assert(dHtml.indexOf(x) >= 0, '表格缺列 ' + x); });
  });

  console.log('\n[入口] 导航与脚本');
  await t('导航改名并挂载脚本', function () {
    const nav = fs.readFileSync(path.join(ROOT, 'public/js/nav.js'), 'utf8');
    assert(/新品项目管理/.test(nav), '导航应改名为「新品项目管理」');
    assert(!/新品工作流/.test(nav), '不应再有「新品工作流」');
    const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
    assert(/launch-project\.js/.test(html), '未引入 launch-project.js');
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exit(1);
})().catch(function (e) {
  console.error('  ✗ 测试异常：' + e.message);
  process.exit(1);
});
