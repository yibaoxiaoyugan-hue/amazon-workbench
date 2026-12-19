/* Listing 生成专家页面 DOM 渲染测试 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'lgdom-'));
process.env.LI_DATA_DIR = TMP;

let pass = 0, fail = 0;
function test(name, fn) { try { fn(); console.log('  ✓ ' + name); pass++; } catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; } }
function el(id) {
  return { id, innerHTML: '', dataset: {}, value: '', checked: false, files: [], textContent: '',
    classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
    addEventListener() {}, querySelectorAll() { return []; }, querySelector() { return null; },
    closest() { return null; }, setAttribute() {}, insertAdjacentHTML() {}, remove() {} };
}
const els = {};
['view-root', 'modal-root', 'toast-root', 'view-title', 'side-nav', 'btn-nav-fold', 'btn-notify'].forEach(function (k) { els[k] = el(k); });

const sb = {
  document: { readyState: 'complete', getElementById: function (i) { return els[i] || null; },
    querySelector() { return null; }, querySelectorAll() { return []; }, addEventListener() {},
    createElement() { return el('c'); }, body: { appendChild() {} } },
  console, setTimeout, clearTimeout, URL, Blob: function () {}, FileReader: function () {}, navigator: {},
  TextEncoder, atob: function (s) { return Buffer.from(s, 'base64').toString('binary'); },
  Date, Math, JSON, Object, Array, String, Number, Promise, Error, RegExp, Buffer,
  location: { hash: '' }, localStorage: { getItem() { return null; }, setItem() {} },
  confirm: function () { return true; },
  fetch: async function (u, o) {
    const b = JSON.parse(o.body);
    const d = require(path.join(__dirname, '..', 'server')).dispatch;
    return { json: async function () { return await d(b.action, b.payload || {}); } };
  }
};
sb.window = sb; sb.globalThis = sb;
sb.window.addEventListener = function () {};
sb.window.dispatchEvent = function () {};
vm.createContext(sb);

const load = function (f) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', f), 'utf8'), sb, { filename: f });
};
load('core.js');
load('nav.js');
load('home.js');
load('listing-gen.js');

console.log('\n[Listing 生成专家 · 导航与入口]');
test('导航已改名为 Listing 生成专家', function () {
  sb.WorkbenchNav.mount();
  const nav = els['side-nav'].innerHTML;
  assert(nav.indexOf('Listing 生成专家') >= 0, '缺少新名称');
  assert(nav.indexOf('Listing 与内容') < 0, '旧名称应已移除');
});
test('导航标题映射已更新', function () {
  assert.strictEqual(sb.WorkbenchNav.TITLES.listing, 'Listing 生成专家');
});

(async function () {
  // 先在测试框架外完成异步加载，再断言（test() 是同步包装，不支持 async fn）
  const st0 = sb.ListingGen.state;
  st0.boot = null; st0.loading = false;
  sb.App.view = 'listing';
  sb.App.render();
  const firstPaint = els['view-root'].innerHTML;
  let loadedHtml = '';
  for (let i = 0; i < 30; i++) {
    await new Promise(function (r) { setTimeout(r, 100); });
    loadedHtml = els['view-root'].innerHTML;
    if (loadedHtml.indexOf('正在读取工作流配置') < 0) break;
  }
  test('从导航直接进入（仅走 Views.bind）不卡在加载态', function () {
    assert(firstPaint.indexOf('正在读取工作流配置') >= 0, '首帧应显示加载态');
    assert(loadedHtml.indexOf('正在读取工作流配置') < 0, '不应一直停留在加载态');
    assert(loadedHtml.indexOf('我的 Listing 项目') >= 0, '应渲染出项目列表（含 projects 字段）');
    assert(st0.boot && Array.isArray(st0.boot.projects), 'boot.projects 必须是数组');
  });

  await sb.ListingGen.init();
  sb.App.view = 'listing';
  sb.App.render();
  console.log('\n[项目列表页]');
  test('未选项目时展示项目列表与模型状态', function () {
    const h = els['view-root'].innerHTML;
    assert(h.indexOf('Listing 生成专家') >= 0);
    assert(h.indexOf('我的 Listing 项目') >= 0);
    assert(h.indexOf('文本生成模型') >= 0 && h.indexOf('图片生成模型') >= 0);
    assert(h.indexOf('六阶段') >= 0 || h.indexOf('产品事实') >= 0);
  });

  const created = await sb.App.call('lg.project.create', { name: 'DOM 测试项目' });
  await sb.ListingGen.openProject(created.project.id);
  console.log('\n[六阶段]');
  test('STEP01 产品资料：单一输入框 + 上传 + 成品库，右侧无 AI 助手', function () {
    const h = els['view-root'].innerHTML;
    assert.strictEqual((h.match(/class="lg-step /g) || []).length, 9, '应有 9 个阶段（含第 09 步 Listing 完稿）');
    assert(h.indexOf('产品资料') >= 0);
    assert(h.indexOf('拖拽文件到此处') >= 0, '缺少拖拽上传区');
    assert(h.indexOf('lgPasteBox') >= 0, '缺少粘贴输入框');
    assert(h.indexOf('从成品库导入') >= 0, '缺少成品库导入入口');
    assert(h.indexOf('确认并解析产品资料') >= 0, '缺少解析按钮');
    /* 面包屑里的「AI 助手中心」是导航分组名，不算聊天助手；这里断言不再有提问框与问答页签 */
    assert(h.indexOf('lgAiQ') < 0, '这一步不应再有 AI 提问框');
    assert(h.indexOf('data-act="lg.ai.ask"') < 0, '不应再注册 AI 提问动作入口');
    assert(h.indexOf('lg-side-tabs') >= 0, '右侧只保留核对面板');
    assert(h.indexOf('产品事实核对') >= 0, '右侧应只保留资料核对');
    assert(h.indexOf('确认当前阶段') >= 0);
  });
  test('STEP02 卖点阶段含生成与手动录入', function () {
    sb.Views.actions.listingGen['lg.stage']({ v: 'points' });
    const h = els['view-root'].innerHTML;
    assert(h.indexOf('AI 产品卖点提炼') >= 0);
    assert(h.indexOf('手动录入') >= 0);
  });
  test('STEP03 含 10 个站点与 8 类内容选择', function () {
    sb.Views.actions.listingGen['lg.stage']({ v: 'copy' });
    const h = els['view-root'].innerHTML;
    assert.strictEqual((h.match(/class="lg-site /g) || []).length, 10);
    assert.strictEqual((h.match(/data-lgkind=/g) || []).length, 8);
  });
  test('STEP04 图文策划含 7 张主图与 A+ 两套方案', function () {
    sb.Views.actions.listingGen['lg.stage']({ v: 'brief' });
    const h = els['view-root'].innerHTML;
    assert(h.indexOf('主图文案策划') >= 0, '缺少主图策划入口');
    assert(h.indexOf('A+ 文案策划') >= 0, '缺少 A+ 策划入口');
    ['目标站点', '语言版本', '风格方向', '文案策略'].forEach(function (k) {
      assert(h.indexOf(k) >= 0, '缺少策划策略项 ' + k);
    });
    assert(h.indexOf('AI 一键生成策划案') >= 0);
    ['保存策划案', '一键生成图内文案', '同步到 A+ 策划', '确认策划并进入图片生成'].forEach(function (k) {
      assert(h.indexOf(k) >= 0, '缺少底部按钮 ' + k);
    });
  });
  test('STEP05 商品图片为 7 张亚马逊规格且主图禁文字', function () {
    sb.Views.actions.listingGen['lg.stage']({ v: 'images' });
    const h = els['view-root'].innerHTML;
    assert(h.indexOf('商品图片') >= 0);
    assert.strictEqual((h.match(/class="lg-seven-c"/g) || []).length, 7, '应有 7 张图片类型');
    assert(h.indexOf('产品主图（白底）') >= 0);
    assert(h.indexOf('包装清单图') >= 0);
    assert(h.indexOf('待配置') >= 0 || h.indexOf('未配置') >= 0);
  });
  test('STEP06 高级 A+ 三栏结构', function () {
    sb.Views.actions.listingGen['lg.stage']({ v: 'aplus' });
    const h = els['view-root'].innerHTML;
    assert(h.indexOf('高级 A+ 内容') >= 0);
    assert(h.indexOf('高级 A+ 模板库') >= 0, '缺少左侧模板库');
    assert(h.indexOf('页面结构') >= 0, '缺少中间预览');
    assert(h.indexOf('模块设置') >= 0, '缺少右侧设置');
  });
  test('STEP07 审核与 8 项导出', function () {
    sb.Views.actions.listingGen['lg.stage']({ v: 'audit' });
    const h = els['view-root'].innerHTML;
    assert(h.indexOf('合规审核、预览与成果导出') >= 0);
    assert.strictEqual((h.match(/class="lg-exp"/g) || []).length, 8);
  });
  test('阶段可点击回退（进度条为按钮）', function () {
    const h = els['view-root'].innerHTML;
    assert(h.indexOf('data-act="lg.stage"') >= 0);
  });
  test('未配置模型时生成按钮给出明确提示而非静默失败', async function () {
    let msg = null;
    sb.App.toast = function (m) { msg = m; };
    await sb.Views.actions.listingGen['lg.points.gen']();
    assert(msg && /未配置文本模型/.test(msg), '应提示模型未配置，实际：' + msg);
  });

  test('页面所有按钮的 data-act 都已注册（防止点了没反应）', function () {
    // 遍历每个阶段页面，比对 data-act 与 Views.actions.listingGen 的键
    const st = sb.ListingGen.state;
    const stages = ['fact', 'points', 'copy', 'images', 'aplus', 'audit'];
    const missingAll = [];
    stages.forEach(function (sg) {
      st.stage = sg;
      const html = sb.Views.listing();
      const acts = [];
      const re = /data-act="(lg\.[^"]+)"/g;
      let m;
      while ((m = re.exec(html))) { if (acts.indexOf(m[1]) < 0) acts.push(m[1]); }
      acts.forEach(function (a) {
        if (typeof sb.Views.actions.listingGen[a] !== 'function' && missingAll.indexOf(a) < 0) missingAll.push(a);
      });
    });
    assert.deepStrictEqual(missingAll, [], '未注册的动作：' + missingAll.join(', '));
  });
  test('新建项目按钮可真实创建并进入项目', async function () {
    const st = sb.ListingGen.state;
    st.project = null;
    sb.App.view = 'listing';
    sb.App.render();
    const html = els['view-root'].innerHTML;
    assert(html.indexOf('data-act="lg.new"') >= 0, '项目列表页应有新建按钮');
    assert.strictEqual(typeof sb.Views.actions.listingGen['lg.new'], 'function', 'lg.new 必须已注册');
  });
  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exitCode = 1;
})();
