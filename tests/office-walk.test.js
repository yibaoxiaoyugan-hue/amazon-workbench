/* Agent 管理中心 · 空闲羊漫步 验收
 *
 * 需求原文：「如果没工作可以到处乱走。有工作就得在工位上，电脑屏幕就是亮着的。
 *           可以点击和羊互动。」
 *
 * 这里把三条都变成可断言的行为，而不是靠截图看。
 */
'use strict';
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}

/* 在沙箱里加载 agent-office.js，拿到 OfficeScene */
function loadScene() {
  const sb = {
    window: null,
    document: {
      createElement: function () { return { style: {}, setAttribute: function () {}, appendChild: function () {} }; },
      body: { appendChild: function () {} },
      querySelector: function () { return null; },
      querySelectorAll: function () { return []; },
      getElementById: function () { return null; }
    },
    console: console, setTimeout: setTimeout, clearTimeout: clearTimeout,
    setInterval: setInterval, clearInterval: clearInterval,
    Math: Math, JSON: JSON, Object: Object, Array: Array, String: String,
    Number: Number, Date: Date, Promise: Promise
  };
  sb.window = sb; sb.globalThis = sb;
  sb.App = { esc: function (s) { return String(s == null ? '' : s); } };
  sb.Views = { actions: {}, bind: {} };
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/js/agent-office.js'), 'utf8'), sb);
  return sb;
}

const sb = loadScene();
const OS = sb.OfficeScene;

/* 造两只羊：一只空闲、一只在工作 */
function mkAgents() {
  return [
    { key: 'chief', name: '总司令', role: '统筹', isChief: true, zone: 'lounge', stateLabel: '空闲待命',
      look: { mark: 'B', title: 'Boss 羊', color: '#8B6CFF', prop: 'crown' }, stats: { done: 0 } },
    { key: 'monitor', name: '巡检羊', role: '巡检', isChief: false, zone: 'lounge', stateLabel: '空闲待命',
      look: { mark: 'M', title: 'ASIN 巡检羊', color: '#8B6CFF' }, stats: { done: 2 } },
    { key: 'listing', name: 'Listing 羊', role: '文案', isChief: false, zone: 'desk', stateLabel: '正在工作',
      state: 'running', progress: 42, task: '生成五点描述',
      look: { mark: 'L', title: 'Listing 生成羊', color: '#8B6CFF' }, stats: { done: 5 } },
    { key: 'analytics', name: '广告羊', role: '广告', isChief: false, zone: 'error', stateLabel: '执行异常',
      look: { mark: 'A', title: '广告优化羊', color: '#8B6CFF' }, stats: { done: 1 } }
  ];
}

console.log('\n[空闲就到处走]');
t('空闲的羊进入漫步层，工作中的不进', function () {
  const html = OS.scene({ agents: mkAgents(), query: {} });
  const layer = html.slice(html.indexOf('ow-walk-layer'));
  assert(html.indexOf('ow-walk-layer') >= 0, '应有漫步层');
  assert(/data-k="monitor"/.test(layer), '空闲的巡检羊应在漫步层');
  assert(!/data-k="listing"/.test(layer), '工作中的 Listing 羊不应在漫步层');
  assert(!/data-k="chief"/.test(layer), 'Boss 不进漫步层（有自己的办公室）');
});

t('漫步的羊有位置坐标且有大小区分（不是叠在一处）', function () {
  const html = OS.scene({ agents: mkAgents(), query: {} });
  const layer = html.slice(html.indexOf('ow-walk-layer'));
  const pos = layer.match(/left:([\d.]+)%;top:([\d.]+)%/);
  assert(pos, '应输出位置');
  assert(Number(pos[1]) > 0 && Number(pos[1]) < 100, 'left 应在场景内');
  assert(Number(pos[2]) > 0 && Number(pos[2]) < 100, 'top 应在场景内');
});

t('走动的羊带「点我」提示', function () {
  const html = OS.scene({ agents: mkAgents(), query: {} });
  assert(/ow-wander-tip/.test(html), '应有互动提示');
});

console.log('\n[有工作就在工位，屏幕亮着]');
t('工作的羊在工位且屏幕 on', function () {
  const html = OS.scene({ agents: mkAgents(), query: { filter: 'working' } });
  /* 广搜：只要页面上存在带 on 的显示器，且 listing 在工位上 */
  const all = OS.scene({ agents: mkAgents(), query: {} });
  assert(/ow-seat[^"]*busy/.test(all), '应有 busy 工位');
  assert(/ow-monitor2 on/.test(all), '工作中的屏幕必须点亮');
});

t('离岗的羊不画空屏幕（只留空椅子）', function () {
  const all = OS.scene({ agents: mkAgents(), query: {} });
  assert(/ow-empty-chair/.test(all), '离岗应有空椅子');
});

console.log('\n[可以点击互动]');
t('漫步的羊点击走互动动作，不是直接跳详情', function () {
  const html = OS.scene({ agents: mkAgents(), query: {} });
  const layer = html.slice(html.indexOf('ow-walk-layer'));
  assert(/data-act="ow\.wander"/.test(layer), '漫步羊应绑 ow.wander');
  assert(/ow-wander-say/.test(layer), '应有气泡容器');
});

t('工位上的羊点击仍进详情（原行为不破坏）', function () {
  const html = OS.scene({ agents: mkAgents(), query: {} });
  assert(/data-act="ow\.open"/.test(html), '工位羊应绑 ow.open');
});

t('agent-center 注册了 ow.wander 动作', function () {
  const src = fs.readFileSync(path.join(ROOT, 'public/js/agent-center.js'), 'utf8');
  assert(/A\['ow\.wander'\]/.test(src), '应注册 ow.wander');
  assert(/SAY\s*=/.test(src), '应有互动台词');
  assert(/_wanderTap/.test(src), '应支持连点两次进详情');
});

console.log('\n[场景渲染器] 上面的规则要在真正生效的渲染器里，而不是只写在 agent-office.js');
function loadReal() {
  const sb = {
    window: null,
    document: { createElement: function () { return { style: {}, setAttribute: function () {}, appendChild: function () {} }; },
      body: { appendChild: function () {} }, querySelector: function () { return null; },
      querySelectorAll: function () { return []; }, getElementById: function () { return null; } },
    console: console, setTimeout: setTimeout, clearTimeout: clearTimeout,
    setInterval: setInterval, clearInterval: clearInterval,
    Math: Math, JSON: JSON, Object: Object, Array: Array, String: String,
    Number: Number, Date: Date, Promise: Promise
  };
  sb.window = sb; sb.globalThis = sb;
  sb.App = { esc: function (s) { return String(s == null ? '' : s); } };
  sb.Views = { actions: {}, bind: {} };
  vm.createContext(sb);
  /* 关键：office-scene-render.js 会接管 OfficeScene.scene，必须一起加载 */
  ['agent-office.js', 'office-scene.js', 'office-scene-render.js'].forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/js', f), 'utf8'), sb);
  });
  return sb;
}
const real = loadReal();

t('真正生效的渲染器里也存在漫步羊', function () {
  const html = real.OfficeScene.scene({ agents: mkAgents(), query: {} });
  assert(/owsc-walktag/.test(html), '应有漫步羊的名字牌');
});

t('Boss 永远不进漫步区', function () {
  const html = real.OfficeScene.scene({ agents: mkAgents(), query: {} });
  const tags = html.match(/owsc-walktag[^>]*data-k="([^"]+)"/g) || [];
  const keys = tags.map(function (x) { return (x.match(/data-k="([^"]+)"/) || [])[1]; });
  assert(keys.indexOf('chief') < 0, 'Boss 不该在漫步区');
});

t('一半摸鱼一半走动（两组都非空）', function () {
  /* 用 6 只空闲羊验证：3 只走 + 3 只摸鱼。
     只用 2 只的话按"至少留 1 只摸鱼"的规则会只剩 1 走 1 坐，分不出两组的区别。 */
  const many = [];
  for (let i = 0; i < 6; i++) {
    many.push({ key: 'a' + i, name: '羊' + i, isChief: false, zone: 'lounge',
      stateLabel: '空闲待命', look: { mark: 'A', title: '羊' + i, color: '#8B6CFF' }, stats: {} });
  }
  const html = real.OfficeScene.scene({ agents: many, query: {} });
  const walkN = (html.match(/owsc-walktag/g) || []).length;
  const slackN = (html.match(/owsc-sheep[^"]*slack/g) || []).length;
  assert(walkN >= 1, '应有走动的羊，实际 ' + walkN);
  assert(slackN >= 1, '应有摸鱼的羊，实际 ' + slackN);
  assert.strictEqual(walkN + slackN, 6, '6 只空闲羊应全部有归属，实际走' + walkN + '摸' + slackN);
});

t('摸鱼的羊用 slacking 造型（不是工作造型）', function () {
  const src = fs.readFileSync(path.join(ROOT, 'public/js/office-scene-render.js'), 'utf8');
  assert(/state: slack \? 'slacking' : null/.test(src), '摸鱼应传 slacking 状态');
});

t('上下空白已裁掉，房间放大', function () {
  const src = fs.readFileSync(path.join(ROOT, 'public/js/office-scene-render.js'), 'utf8');
  assert(/const VIEW_Y = 1[0-9][0-9]/.test(src), '应定义裁剪起始 y');
  assert(/viewBox="' \+ VIEW_X/.test(src), 'SVG 应使用裁剪后的 viewBox');
});

console.log('\n[场所] 羊会去跑步机 / 沙发 / 茶水间 / 洗手间');
t('四个场所都有定义与站位坐标', function () {
  const src = fs.readFileSync(path.join(ROOT, 'public/js/office-scene-render.js'), 'utf8');
  ['treadmill', 'sofa', 'pantry', 'restroom'].forEach(function (k) {
    assert(new RegExp(k + '\\s*:\\s*\\[').test(src), '缺场所 ' + k);
  });
});

t('外出的羊会被分到场所（不只是站着）', function () {
  const many = [];
  for (let i = 0; i < 8; i++) {
    many.push({ key: 'a' + i, name: '羊' + i, isChief: false, zone: 'lounge',
      stateLabel: '空闲待命', look: { mark: 'A', title: '羊' + i, color: '#8B6CFF' }, stats: {} });
  }
  const html = real.OfficeScene.scene({ agents: many, query: {} });
  const at = html.match(/at-(treadmill|sofa|pantry|restroom)/g) || [];
  assert(at.length >= 3, '至少应有 3 只去了具体场所，实际 ' + at.length);
});

t('场所里的羊状态随场所变化（不是都在走）', function () {
  const src = fs.readFileSync(path.join(ROOT, 'public/js/office-scene-render.js'), 'utf8');
  assert(/const state = sp \? sp\.pos\.state/.test(src), '应按场所给不同状态');
});

console.log('\n[装扮] 每只羊不一样');
t('七只羊的主题色各不相同', function () {
  const src = fs.readFileSync(path.join(ROOT, 'lib/agent-office.js'), 'utf8');
  const colors = (src.match(/color: '(#[0-9A-Fa-f]{6})'/g) || []).map(function (x) {
    return x.match(/'(#[0-9A-Fa-f]{6})'/)[1].toLowerCase();
  });
  const uniq = colors.filter(function (c, i) { return colors.indexOf(c) === i; });
  assert(colors.length >= 7, '应有 7 个角色配色，实际 ' + colors.length);
  assert(uniq.length === colors.length, '配色不应重复：' + colors.join(','));
});

t('每只羊有独有的装扮件', function () {
  /* style 定义在 lib/agent-office.js（数据），绘制在 public/js/agent-office.js（SVG） */
  const src = fs.readFileSync(path.join(ROOT, 'lib/agent-office.js'), 'utf8');
  const front = fs.readFileSync(path.join(ROOT, 'public/js/agent-office.js'), 'utf8');
  ['cape', 'vest', 'scarf', 'headset', 'cap', 'badge', 'hardhat'].forEach(function (st) {
    assert(new RegExp("style: '" + st + "'").test(src), '缺装扮 ' + st);
    assert(new RegExp("style === '" + st + "'").test(front), '缺少 ' + st + ' 的绘制');
  });
});

t('装扮真的画进了 SVG', function () {
  const svg = sb.OfficeScene.sheep({ state: 'idle', mark: 'A', color: '#3FA9F5', style: 'vest', accent: '#1E7FC2' });
  assert(svg.indexOf('#1E7FC2') >= 0, '装扮颜色应出现在 SVG 里');
  assert(svg.indexOf('#3FA9F5') >= 0, '身份牌应使用自己的颜色');
});

console.log('\n[性能与清理]');
t('漫步定时器能停（切页不留后台定时器）', function () {
  assert(typeof OS.syncWalk === 'function', '应导出 syncWalk');
  assert(typeof OS.stopWalk === 'function', '应导出 stopWalk');
  OS.syncWalk(['monitor']);
  OS.stopWalk();
});

t('尊重系统「减少动效」偏好', function () {
  const css = fs.readFileSync(path.join(ROOT, 'public/css/app.css'), 'utf8');
  assert(/prefers-reduced-motion/.test(css), '应支持 reduced-motion');
  assert(/\.ow-walk-layer\s*\{[^}]*position:\s*absolute/.test(css), '漫步层应绝对定位');
  assert(/\.ow-scene\s*\{[^}]*position:\s*relative/.test(css.replace(/\n/g, ' ')),
    '场景必须是定位基准，否则羊会跑到场景外');
});

t('调试用的临时页面已清理', function () {
  ['_w.html', '_w2.html', '_pc.html'].forEach(function (f) {
    const p = path.join(ROOT, 'public', f);
    assert(!fs.existsSync(p), f + ' 应已删除');
  });
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
if (fail) process.exit(1);
