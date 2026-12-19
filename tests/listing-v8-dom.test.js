/* 第08步预览 / 上传 / 跟随跳页 前端 DOM 冒烟 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.error('  ✗ ' + name + ' :: ' + e.message); fail++; }
}

function makeElement(id) {
  return { id, innerHTML: '', value: '', dataset: {}, style: {},
    classList: { toggle() {}, add() {}, remove() {} },
    addEventListener() {}, insertAdjacentHTML() {}, querySelectorAll() { return []; },
    click() { this.clicked = true; } };
}
const els = { 'view-root': makeElement('view-root'), 'modal-root': makeElement('modal-root'),
  'toast-root': makeElement('toast-root'), 'view-title': makeElement('view-title'),
  'btn-notify': makeElement('btn-notify'),
  lgFileInput: makeElement('lgFileInput') };
els.lgFileInput.files = [];
const document = {
  readyState: 'complete', getElementById(id) { return els[id] || null; },
  querySelectorAll() { return []; }, querySelector() { return null; }, addEventListener() {},
  createElement() { return { setAttribute() {}, click() {}, style: {} }; }, body: { appendChild() {} }
};
const sandbox = { window: null, document, console, fetch: async () => ({ json: async () => ({}) }),
  setTimeout, clearTimeout, setInterval, clearInterval, URL, Blob: function () {}, navigator: {},
  TextEncoder, Date, Math, JSON, Object, Array, String, Number, Promise, confirm: () => true };
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);

const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'listing-gen.js'), 'utf8');
const coreSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'core.js'), 'utf8');
vm.runInContext(coreSrc, sandbox, { filename: 'core.js' });
vm.runInContext(src, sandbox, { filename: 'listing-gen.js' });

console.log('\n[DOM] Listing 第08步与工作流');

test('上传区使用覆盖式原生 file input（点击必弹文件框）', function () {
  assert(/class="lg-file-input"/.test(src), '缺少覆盖式文件输入样式');
  assert(/id="lgFileInput" class="lg-file-input"/.test(src), 'input 未使用 lg-file-input');
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'app.css'), 'utf8');
  assert(/\.lg-file-input\s*\{[^}]*position:\s*absolute/.test(css), '缺少覆盖定位样式');
  assert(/\.lg-file-input\s*\{[^}]*opacity:\s*0/.test(css), '缺少透明样式');
});

test('一键跟随：步骤变化时自动切页并刷新', function () {
  assert(src.indexOf("AUTO_FOLLOW = {") >= 0, '缺少步骤→页面映射');
  assert(src.indexOf('if (S.autoFollow && AUTO_FOLLOW[cur.key]) S.stage') >= 0, '未自动切换阶段');
  assert(src.indexOf('await loadStage()') >= 0, '未刷新阶段成果');
});

test('完成后自动打开第08步预览', function () {
  assert(src.indexOf("S.stage = 'preview'") >= 0, '完成后未跳到预览');
});

test('叫停与跟随开关动作已注册', function () {
  const L = sandbox.Views.actions.listingGen;
  assert.strictEqual(typeof L['lg.auto.stop'], 'function');
  assert.strictEqual(typeof L['lg.auto.follow'], 'function');
});

test('第08步两 Tab：买家预览 + 质量合规报告', function () {
  assert(src.indexOf("function stepPreview()") >= 0, '缺少预览主函数');
  assert(src.indexOf("完整 Listing 预览 · 买家视角") >= 0, '缺少买家视角 Tab');
  assert(src.indexOf("质量与合规报告 · 审核视角") >= 0, '缺少审核视角 Tab');
  assert(src.indexOf('lg-pv-gallery') >= 0, '缺图片画廊');
  assert(src.indexOf('lg-pv-bullets') >= 0, '缺五点描述');
  assert(src.indexOf('lg-pv-apmod') >= 0, '缺 A+ 预览');
  assert(src.indexOf('一键修正危险点并重新审核') >= 0, '缺一键修正入口');
});

test('质量报告 8 项指标齐全', function () {
  ['关键词覆盖率', '关键词相关性', '标题长度', '五点描述完整度',
    '产品事实一致性', '违禁词及夸大宣传', '图片合规性', '缺失信息提醒'].forEach(function (k) {
    assert(src.indexOf(k) >= 0, '缺指标：' + k);
  });
});

test('每个模块可点击修改 + 最后可导出', function () {
  assert(src.indexOf('data-act="lg.preview.edit"') >= 0, '缺模块修改入口');
  assert(src.indexOf('data-kind="package"') >= 0, '缺导出入口');
  assert(src.indexOf("data-act=\"lg.preview.gotoaplus\"") >= 0, '缺 A+ 跳转编辑');
});

test('A+ 模块真实出图按钮与预览已接入', function () {
  assert(src.indexOf('data-act="lg.ap.image"') >= 0, '缺单模块出图按钮');
  assert(src.indexOf('data-act="lg.ap.imageAll"') >= 0, '缺一键出图按钮');
  assert(src.indexOf('lg-ap-cm-img') >= 0, '缺配图预览');
});

test('Failed to fetch 有中文可操作提示', function () {
  const c = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'core.js'), 'utf8');
  assert(/Failed to fetch/.test(c), '未识别 Failed to fetch');
  assert(/连接不到服务器/.test(c), '缺中文提示');
});

console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项\n');
process.exit(fail ? 1 : 0);
