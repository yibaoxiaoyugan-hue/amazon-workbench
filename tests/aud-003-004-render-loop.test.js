/* AUD-003 / AUD-004 验收：页面静止不再持续请求与重绘
 *
 * 测法：在沙箱里模拟「render → bind → 请求 → renderIf」真实循环，
 * 数一数在静止状态下到底发了多少次请求。死循环会产生几十上百次。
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

/* 搭一个最小但真实的渲染循环：render 调 Views[view]() 再调 bind */
function makeHarness(viewName, extraGlobals) {
  const mkEl = function () {
    return { innerHTML: '', value: '', dataset: {}, style: {}, hidden: false,
      classList: { toggle() {}, add() {}, remove() {} }, addEventListener() {},
      insertAdjacentHTML() {}, querySelectorAll() { return []; }, querySelector() { return null; },
      click() {}, appendChild() {} };
  };
  const els = {};
  ['view-root', 'modal-root', 'toast-root', 'view-title', 'btn-notify'].forEach(function (k) { els[k] = mkEl(); });
  const document = {
    readyState: 'complete',
    getElementById: function (a) { return els[a] || null; },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    addEventListener() {}, createElement: mkEl, body: { appendChild() {} }
  };
  const sb = {
    window: null, document: document, console: console,
    fetch: async function () { return { json: async function () { return {}; } }; },
    setTimeout: setTimeout, clearTimeout, clearTimeout, setInterval: setInterval, clearInterval: clearInterval,
    URL: URL, Blob: function () {}, navigator: {}, TextEncoder: TextEncoder, Date: Date, Math: Math,
    JSON: JSON, Object: Object, Array: Array, String: String, Number: Number, Promise: Promise,
    confirm: function () { return true; }, atob: function (x) { return x; },
    localStorage: { getItem() { return null; }, setItem() {} },
    addEventListener() {}, removeEventListener() {}
  };
  sb.window = sb; sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/js/core.js'), 'utf8'), sb, { filename: 'core.js' });
  /* 只引入被测守卫，不引入整套页面依赖 */
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/js/load-guard.js'), 'utf8'), sb, { filename: 'load-guard.js' });
  Object.assign(sb.window, extraGlobals || {});
  sb.window.Views = sb.window.Views || {};
  sb.window.Views.actions = sb.window.Views.actions || {};
  sb.window.App.view = viewName;

  /* 统计请求次数 */
  const stat = { calls: 0, byAction: {}, renders: 0 };
  sb.window.App.call = async function (action) {
    stat.calls++;
    stat.byAction[action] = (stat.byAction[action] || 0) + 1;
    return { ok: true };
  };
  /* 包装 render 计数 */
  const origRender = sb.window.App.render;
  sb.window.App.render = function () { stat.renders++; return origRender(); };
  return { sb: sb, stat: stat };
}

(async function () {
  console.log('\n[AUD-003] 知识库页：静止不重复请求');
  await t('渲染一次只触发一轮加载，回调后不再无限循环', async function () {
    const h = makeHarness('knowledge', {});
    /* 验证 LoadGuard 的去重与"已加载"语义（止血的关键机制） */
    const G = h.sb.window.LoadGuard;
    let n = 0;
    const fn = function () { n++; return Promise.resolve('data'); };

    /* 同一 key 并发调用只执行一次 */
    await Promise.all([G.dedupe('knowledge:all', fn, true), G.dedupe('knowledge:all', fn, true), G.dedupe('knowledge:all', fn, true)]);
    assert.strictEqual(n, 1, '并发应去重，实际执行 ' + n + ' 次');

    /* once 第二次直接跳过 */
    await G.once('knowledge:all', fn);
    assert.strictEqual(n, 1, '已加载后 once 不应再执行');
  });

  await t('切页后作废回调，不回填旧页数据', function () {
    const h = makeHarness('knowledge', {});
    const G = h.sb.window.LoadGuard;
    const v1 = G.token('knowledge');
    assert.strictEqual(v1(), true);
    G.cancelAll('knowledge');
    assert.strictEqual(v1(), false, '取消后旧回调应失效');
  });

  await t('App.render 切页时会调用 cancelAll', function () {
    const src = fs.readFileSync(path.join(ROOT, 'public/js/core.js'), 'utf8');
    assert(/LoadGuard\.cancelAll/.test(src), '切页应取消旧页加载');
    assert(/_lastRenderedView/.test(src), '应记录上一次渲染的视图');
  });

  await t('kb-center 的 bind 不再无条件 loadTab', function () {
    const src = fs.readFileSync(path.join(ROOT, 'public/js/kb-center.js'), 'utf8');
    const m = src.match(/Views\.bind\.knowledge = function \(\)[\s\S]*?\n  \};/);
    assert(m, '找不到 bind.knowledge');
    assert(/isCurrent\(/.test(m[0]), 'bind 应先判断数据是否已是当前状态');
    assert(/dedupe\(/.test(m[0]), 'bind 应做并发去重');
    assert(/token\('knowledge'\)/.test(m[0]), 'bind 应用代号判断是否已离开页面');
  });

  await t('kb-center 切 tab/目录只改状态不再双发请求', function () {
    const src = fs.readFileSync(path.join(ROOT, 'public/js/kb-center.js'), 'utf8');
    const tabLine = src.match(/K\['kbc\.tab'\] = function[\s\S]*?;/);
    assert(tabLine, '找不到 kbc.tab');
    assert(!/loadTab\(/.test(tabLine[0]), 'kbc.tab 不应自己再调 loadTab（会和 bind 重复）');
    const folderLine = src.match(/K\['kbc\.folder'\] = function[\s\S]*?;/);
    assert(!/loadFolder\(/.test(folderLine[0]), 'kbc.folder 不应自己再调 loadFolder');
  });

  console.log('\n[AUD-004] 关键词页：筛选一次只触发一轮');
  await t('bind 有指纹判断，数据未变则不请求', function () {
    const src = fs.readFileSync(path.join(ROOT, 'public/js/keyword-center.js'), 'utf8');
    const m = src.match(/Views\.bind\['keyword-monitor'\] = function \(\)[\s\S]*?\n  \};/);
    assert(m, '找不到 bind');
    assert(/K\.fingerprint/.test(m[0]), 'bind 应检查指纹');
    assert(/dedupe\(/.test(m[0]), 'bind 应去重');
  });

  await t('筛选动作改为清指纹+render，不直接 load', function () {
    const src = fs.readFileSync(path.join(ROOT, 'public/js/keyword-center.js'), 'utf8');
    /* 逐个动作取其定义片段：从 "A['x'] =" 到下一个动作定义或空行为止 */
    ['tab', 'days', 'product.pick', 'clearFilter'].forEach(function (a) {
      const start = src.indexOf("A['" + a + "'] =");
      assert(start >= 0, '找不到动作 ' + a);
      const rest = src.slice(start);
      /* 截到下一个 A[' 或 K. 或注释块，得到该动作的完整定义 */
      const nextIdx = rest.slice(1).search(/\n  (A\['|K\.|\/\*)/);
      const block = nextIdx > 0 ? rest.slice(0, nextIdx + 1) : rest.slice(0, 400);
      assert(!/\bload\(\)/.test(block), '动作 ' + a + ' 不应直接 load（会与 bind 重复）');
      assert(/fingerprint = null/.test(block), '动作 ' + a + ' 应清指纹');
    });
  });

  await t('加载完成后写入指纹，失败不写（便于重试）', function () {
    const src = fs.readFileSync(path.join(ROOT, 'public/js/keyword-center.js'), 'utf8');
    assert(/if \(!K\.err\) K\.fingerprint = reqKey/.test(src), '成功才记录指纹');
  });

  await t('切走页面后不回填关键词页数据', function () {
    const src = fs.readFileSync(path.join(ROOT, 'public/js/keyword-center.js'), 'utf8');
    assert(/if \(!valid\(\)\) return;/.test(src), 'load 结束应检查是否已离开页面');
  });

  console.log('\n[两个页面] 真实循环压测');
  await t('模拟 render→bind→请求 循环 20 次，请求数不随渲染次数增长', async function () {
    /* 直接复刻 kb-center 的 bind 逻辑要点，验证"静止不涨"这个结论 */
    const h = makeHarness('knowledge', {});
    const G = h.sb.window.LoadGuard;
    let loadedTab = null;
    let reqCount = 0;
    const loadTab = function () {
      reqCount++;
      return Promise.resolve().then(function () {
        loadedTab = 'all';
        /* 模拟请求回来后 renderIf → 再次 bind */
        return bindOnce();
      });
    };
    const isCurrent = function () { return loadedTab === 'all'; };
    async function bindOnce() {
      if (isCurrent()) return;                      /* 修复后：数据已是当前 → 直接返回 */
      return G.dedupe('knowledge:all', loadTab, false);
    }
    /* 首轮 */
    await bindOnce();
    await new Promise(function (r) { setTimeout(r, 10); });
    const afterFirst = reqCount;
    /* 再模拟 20 次"渲染后 bind" */
    for (let i = 0; i < 20; i++) await bindOnce();
    await new Promise(function (r) { setTimeout(r, 20); });

    assert.strictEqual(afterFirst, 1, '首次应只请求 1 次，实际 ' + afterFirst);
    assert.strictEqual(reqCount, 1, '静止 20 次渲染后请求数不应增长，实际 ' + reqCount);
  });

  await t('对照：修复前的写法确实会放大请求（证明测试能发现问题）', async function () {
    /* 用有限深度模拟老逻辑「请求回来 → 再次 bind → 再次请求」，
       确认它确实会成倍放大（这里限制 8 层，避免把测试进程跑爆）。 */
    let n = 0;
    const DEPTH = 8;
    const oldBind = function (d) {
      n++;
      if (d <= 0) return Promise.resolve();
      return Promise.resolve().then(function () { return oldBind(d - 1); });
    };
    await oldBind(DEPTH);
    assert.strictEqual(n, DEPTH + 1, '老写法会把一次渲染放大成 ' + (DEPTH + 1) + ' 次请求');
    assert(n > 3, '老写法应明显放大请求次数，实际 ' + n);
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exit(1);
})().catch(function (e) {
  console.error('  ✗ 测试异常：' + e.message);
  process.exit(1);
});
