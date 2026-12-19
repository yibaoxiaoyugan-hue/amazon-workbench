/* AUD-002 验收：选品任务加载报错并且卡在 loading
 *
 * 两个层面都要测：
 *  1) 服务端：旧任务/缺字段不能让 selection.task.get 崩；
 *  2) 前端：必须区分 loading / failed / empty，失败要有重试，不能无限转圈。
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

const T = require(path.join(ROOT, 'lib', 'selection-tasks.js'));
const selApi = require(path.join(ROOT, 'lib/selection-api.js'));
const store = require(path.join(ROOT, 'lib/store.js'));

(async function () {
  console.log('\n[AUD-002] 服务端容错（原异常点）');
  await t('resumePoint 不再因缺 stepStatus 崩溃', function () {
    assert.doesNotThrow(function () { T.resumePoint({}); });
    assert.doesNotThrow(function () { T.resumePoint({ stepStatus: null }); });
    assert.doesNotThrow(function () { T.resumePoint(null); });
    assert.doesNotThrow(function () { T.resumePoint(); });
  });

  await t('缺失字段时返回第一步而不是乱指', function () {
    const r = T.resumePoint({});
    assert.strictEqual(r.step, T.STEPS[0].key, '没有进展时应回到第一步');
    assert.strictEqual(r.index, 0);
  });

  await t('已有进展时仍能正确定位当前步骤', function () {
    const ss = {};
    ss[T.STEPS[0].key] = T.STATUS.DONE;
    ss[T.STEPS[1].key] = T.STATUS.DONE;
    ss[T.STEPS[2].key] = T.STATUS.RUNNING;
    const r = T.resumePoint({ stepStatus: ss });
    assert.strictEqual(r.index, 2, '应定位到第 3 步（进行中）');
    assert.strictEqual(r.status, T.STATUS.RUNNING);
  });

  await t('失败步骤优先恢复', function () {
    const ss = {};
    ss[T.STEPS[0].key] = T.STATUS.DONE;
    ss[T.STEPS[3].key] = T.STATUS.FAILED;
    const r = T.resumePoint({ stepStatus: ss });
    assert.strictEqual(r.index, 3, '应定位到失败的那一步');
    assert.strictEqual(r.status, T.STATUS.FAILED);
  });

  await t('新增的 status() 汇总不会崩，且状态可读', function () {
    assert.doesNotThrow(function () { T.status({}); });
    const s = T.status({});
    assert.strictEqual(s.label, T.STATUS.NOT_STARTED);
    assert.strictEqual(s.done, 0);
    assert.strictEqual(s.total, T.STEPS.length);
    assert.strictEqual(s.percent, 0);
  });

  await t('status() 能算进度百分比', function () {
    const ss = {};
    ss[T.STEPS[0].key] = T.STATUS.DONE;
    ss[T.STEPS[1].key] = T.STATUS.DONE;
    const s = T.status({ stepStatus: ss });
    assert.strictEqual(s.done, 2);
    assert(s.percent > 0 && s.percent < 100, '进度应在 0-100 之间，实际 ' + s.percent);
  });

  await t('selection.task.get 对旧任务返回 ok（不再整体失败）', async function () {
    const s = store.load();
    const col = 'selectionTasks';
    s[col] = s[col] || [];
    const legacy = { id: 'sel_legacy_' + Date.now(), name: '历史任务',
      createdAt: '2026-01-01T00:00:00Z' };   /* 故意不带 stepStatus / rules */
    s[col].unshift(legacy);
    store.save(s);

    const r = await selApi.handle('selection.task.get', { id: legacy.id }, store.load());
    assert(r, '应返回结果而不是 null');
    assert.strictEqual(r.ok, true, '旧任务应能打开，实际：' + JSON.stringify(r).slice(0, 120));
    assert(r.task, '应返回 task');
    assert(r.resume, '应返回 resume 定位');
    assert(r.summary, '应返回状态汇总');

    /* 清理 */
    const s2 = store.load();
    s2[col] = (s2[col] || []).filter(function (x) { return x.id !== legacy.id; });
    store.save(s2);
  });

  await t('任务不存在时返回明确错误（而不是崩溃）', async function () {
    const r = await selApi.handle('selection.task.get', { id: 'not_exist_xx' }, store.load());
    assert.strictEqual(r.ok, false);
    assert(/不存在/.test(r.error));
  });

  console.log('\n[AUD-002] 前端三态');
  const src = fs.readFileSync(path.join(ROOT, 'public/js/selection.js'), 'utf8');
  await t('前端有 loadError 状态，区分加载与失败', function () {
    assert(/loadError/.test(src), '应有 loadError 字段');
    assert(/SEL\.loading = true/.test(src), '应显式管理 loading');
  });
  await t('失败态有原因与重试按钮', function () {
    assert(/renderTaskError/.test(src), '应有失败态渲染');
    assert(/data-act="sel\.reload"/.test(src), '应有重试按钮');
    assert(/sel-fail-m/.test(src), '应展示失败原因');
  });
  await t('仍保留 loading 态（不是直接隐藏）', function () {
    assert(/正在加载选品任务/.test(src), '应保留加载提示');
  });
  await t('没有任务时引导新建，而不是一直加载', function () {
    assert(/还没有选品任务/.test(src), '应区分"确实没有任务"这一态');
  });

  /* DOM 沙箱：验证三种状态真的渲染出不同内容 */
  await t('界面三种状态渲染互不相同', async function () {
    const mk = function () {
      return { innerHTML: '', value: '', dataset: {}, style: {},
        classList: { toggle() {}, add() {}, remove() {} }, addEventListener() {},
        insertAdjacentHTML() {}, querySelectorAll() { return []; }, querySelector() { return null; }, click() {} };
    };
    const els = {};
    ['view-root', 'modal-root', 'toast-root', 'view-title', 'btn-notify'].forEach(function (k) { els[k] = mk(); });
    const document = { readyState: 'complete', getElementById: function (a) { return els[a] || null; },
      querySelectorAll() { return []; }, querySelector() { return null; },
      addEventListener() {}, createElement: mk, body: { appendChild() {} } };
    const sb = { window: null, document: document, console: console,
      fetch: async function () { return { json: async function () { return {}; } }; },
      setTimeout: setTimeout, clearTimeout: clearTimeout, setInterval: setInterval, clearInterval: clearInterval,
      URL: URL, Blob: function () {}, navigator: {}, TextEncoder: TextEncoder, Date: Date, Math: Math,
      JSON: JSON, Object: Object, Array: Array, String: String, Number: Number, Promise: Promise,
      confirm: function () { return true; }, atob: function (x) { return x; },
      localStorage: { getItem() { return null; }, setItem() {} } };
    sb.window = sb; sb.globalThis = sb;
    sb.addEventListener = function () {};
    sb.removeEventListener = function () {};
    vm.createContext(sb);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/js/core.js'), 'utf8'), sb, { filename: 'core.js' });

    /* mock 掉依赖视图，只测 selection 的空/失败/加载三态 */
    sb.window.Views = sb.window.Views || {};
    sb.window.Views.actions = sb.window.Views.actions || {};
    let callBehavior = 'fail';
    sb.window.App.call = async function (action) {
      if (action === 'selection.state') {
        if (callBehavior === 'fail') return { ok: false, error: '模拟服务端故障' };
        return { ok: true, tasks: [], defaults: {}, templates: [] };
      }
      return { ok: true };
    };
    vm.runInContext(src, sb, { filename: 'selection.js' });

    const SEL = sb.window.SEL;
    assert(SEL, 'SEL 应可访问');

    /* 1) 失败态 */
    SEL.task = null; SEL.loading = false; SEL.loadError = '模拟服务端故障';
    let html = sb.window.Views.selection();
    assert(/选品任务加载失败/.test(html), '失败态应显示失败标题');
    assert(/模拟服务端故障/.test(html), '应显示具体原因');
    assert(/sel\.reload/.test(html), '失败态应有重试按钮');
    assert(!/正在加载选品任务/.test(html), '失败时不应再显示遥遥无期的加载文案');

    /* 2) 加载态 */
    SEL.task = null; SEL.loading = true; SEL.loadError = null;
    html = sb.window.Views.selection();
    assert(/正在加载选品任务/.test(html), '加载态应显示加载提示');
    assert(/sel\.reload/.test(html), '加载态也应提供重试兜底');

    /* 3) 空态 */
    SEL.task = null; SEL.loading = false; SEL.loadError = null;
    html = sb.window.Views.selection();
    assert(/还没有选品任务/.test(html), '空态应引导新建');
    assert(/sel\.new/.test(html), '空态应有新建按钮');
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exit(1);
})().catch(function (e) {
  console.error('  ✗ 测试异常：' + e.message);
  process.exit(1);
});
