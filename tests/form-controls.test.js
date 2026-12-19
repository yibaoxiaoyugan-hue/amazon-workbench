/* 全站表单控件（下拉框 / 输入框）统一样式 验收
 *
 * 用户诉求：「关键词监控所有的下拉框、输入框都美化。你做检查所有的页面下拉框都要美化」
 *
 * 这类需求最容易出的问题是"改了一个模块，另一个模块又被模块自己的样式盖回去"。
 * 所以这里断言的不是"某一条 CSS 存在"，而是：
 *   1) 全站所有 select 都能被统一规则命中
 *   2) 没有模块用 background 简写把箭头洗掉
 *   3) 关键交互态（focus / disabled / multiple）都有明确样式
 */
'use strict';
const path = require('path');
const fs = require('fs');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const CSS_RAW = fs.readFileSync(path.join(ROOT, 'public/css/app.css'), 'utf8');
/* 解析前先剥掉注释：注释里的花括号和 url() 会干扰简易解析 */
const CSS = CSS_RAW.replace(/\/\*[\s\S]*?\*\//g, '');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}

/* 从 CSS 里抽出所有选择器块，便于按选择器判断 */
function blocks(css) {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) out.push({ sel: m[1].trim(), body: m[2] });
  return out;
}
const BLOCKS = blocks(CSS);

function rulesFor(selectorRe) {
  return BLOCKS.filter(function (b) { return selectorRe.test(b.sel); });
}

/* 收集全站所有的 select class */
function allSelectClasses() {
  const dir = path.join(ROOT, 'public/js');
  const set = {};
  fs.readdirSync(dir).filter(function (f) { return f.endsWith('.js'); }).forEach(function (f) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    const re = /<select([^>]*)>/g;
    let m;
    while ((m = re.exec(src))) {
      const cm = m[1].match(/class="([^"]*)"/);
      const cls = cm ? cm[1] : '';
      cls.split(/\s+/).filter(Boolean).forEach(function (c) {
        /* grow / wide / full 这类是布局修饰，不是控件类型，跳过 */
        if (/^(grow|wide|full|on|off)$/.test(c)) return;
        set[c] = (set[c] || 0) + 1;
      });
    }
  });
  return set;
}

console.log('\n[覆盖范围] 每个下拉框都要被美化');

t('存在兜底所有原生 select 的基础规则', function () {
  /* 元素选择器（不带 class）才能兜住"没有 class"的下拉框 */
  const hit = BLOCKS.filter(function (b) {
    return /(^|,)\s*select\s*(,|\{|$)/.test(b.sel) && /appearance:\s*none/.test(b.body);
  });
  assert(hit.length > 0, '应有 select{appearance:none} 这类兜底规则');
});

t('自绘箭头已定义（SVG background-image）', function () {
  const hit = BLOCKS.filter(function (b) {
    return /^select/.test(b.sel) && /background-image:\s*url\("data:image\/svg/.test(b.body);
  });
  assert(hit.length > 0, '应有自绘箭头的规则');
  assert(CSS.indexOf("stroke='%238B85A8'") >= 0, '箭头颜色应与主题灰一致');
});

t('全站出现的每个 select class 都有对应样式规则', function () {
  const classes = allSelectClasses();
  const missing = [];
  Object.keys(classes).forEach(function (c) {
    /* 有 class 的：既要能被基础 select{} 兜住，也允许有专属规则 */
    const hasBase = BLOCKS.some(function (b) {
      return b.sel.split(',').some(function (x) { return x.trim() === 'select'; });
    });
    const hasOwn = BLOCKS.some(function (b) {
      return new RegExp('select\\.' + c.replace(/[-]/g, '\\-') + '\\b').test(b.sel);
    });
    if (!hasBase && !hasOwn) missing.push(c);
  });
  assert.strictEqual(missing.length, 0, '这些 class 没有样式：' + missing.join(', '));
});

t('常见 class 都在统一清单里（防止新增模块漏掉）', function () {
  const classes = allSelectClasses();
  const known = ['input', 'inp', 'pc-sel', 'gl-sel', 'au-in', 'g-input',
    'cm-mini-sel', 'tb-sel', 'appc-sel'];
  const lost = known.filter(function (c) { return !classes[c]; });
  assert.strictEqual(lost.length, 0, '这些 class 在代码里已不存在，清单应更新：' + lost.join(','));
  /* 已知类应出现在统一规则里 */
  /* 统一清单是最后追加的那批规则：从第一次出现「一长串 select.xxx 并列」处截取 */
  const uniStart = CSS.indexOf('select.pc-sel, select.cm-mini-sel');
  assert(uniStart > 0, '找不到统一清单规则');
  const uni = CSS.slice(uniStart);
  /* input / inp 在别处已有 select.input / select.inp 规则，这里只校验
     那批"只在统一清单里出现"的模块私有类。 */
  ['pc-sel', 'gl-sel', 'au-in', 'g-input', 'tb-sel', 'appc-sel'].forEach(function (c) {
    assert(uni.indexOf('select.' + c) >= 0, '统一清单应含 select.' + c);
  });
});

console.log('\n[防回退] 模块样式不能把箭头洗掉');

t('没有模块用 background 简写覆盖 select 的背景图', function () {
  const bad = [];
  BLOCKS.forEach(function (b) {
    if (!/select/.test(b.sel)) return;
    /* 只检查"下拉框本体"的选择器；select option / select optgroup 是下拉列表项，
       它们用 background 简写不影响箭头 */
    if (/\boption\b|\boptgroup\b/.test(b.sel)) return;
    /* background: xxx 这种简写会重置 background-image */
    if (/(^|[;\s])background:\s*(?!none)/.test(b.body)) bad.push(b.sel.slice(0, 80));
  });
  /* 允许 background-image / background-color / background-size 这类长写法 */
  const realBad = bad.filter(function (s) { return !/background-(image|color|size|position|repeat)/.test(s); });
  assert.strictEqual(realBad.length, 0,
    '这些规则用 background 简写会把箭头冲掉，应改成 background-color：\n    ' + realBad.join('\n    '));
});

t('多选框不画箭头', function () {
  const hit = rulesFor(/select\[multiple\]/);
  assert(hit.length > 0, '应有 select[multiple] 规则');
  assert(hit.some(function (b) { return /background-image:\s*none/.test(b.body); }), '多选应去掉箭头');
});

console.log('\n[交互态] 状态要能看出来');

t('有 hover 态', function () {
  assert(/select:hover/.test(CSS), '缺 select:hover');
});

t('有 focus 态且带聚焦环', function () {
  const hit = rulesFor(/select:focus/);
  assert(hit.length > 0, '缺 select:focus');
  assert(hit.some(function (b) { return /box-shadow/.test(b.body); }), 'focus 应有聚焦环');
});

t('有 disabled 态', function () {
  const hit = rulesFor(/select:disabled/);
  assert(hit.length > 0, '缺 select:disabled');
  assert(hit.some(function (b) { return /not-allowed/.test(b.body); }), '禁用应显示 not-allowed');
});

t('输入框与文本域共用同一套边框与聚焦效果', function () {
  assert(/input:focus|textarea\):focus/.test(CSS), '输入框应有 focus 态');
  assert(/::placeholder/.test(CSS), '应有 placeholder 颜色');
});

t('小尺寸控件有独立规格（高度/字号更紧凑）', function () {
  const hit = rulesFor(/select\.input\.sm|select\.inp\.sm|select\.xs|\.sm\s*>\s*select/);
  assert(hit.length > 0, '缺小尺寸规格');
  assert(hit.some(function (b) { return /height:\s*2[0-9]px/.test(b.body); }), '小尺寸应更矮');
});

console.log('\n[关键词监控] 控件一致性');

t('店铺已从输入框改为下拉框', function () {
  const src = fs.readFileSync(path.join(ROOT, 'public/js/keyword-center.js'), 'utf8');
  assert(src.indexOf('id="kc-shop"') < 0, '不该再有 kc-shop 输入框');
  assert(/sel\('店铺', 'kc\.shop'/.test(src), '店铺应使用统一的下拉组件');
});

t('店铺选项来自真实数据，且保留「全部店铺」', function () {
  const src = fs.readFileSync(path.join(ROOT, 'public/js/keyword-center.js'), 'utf8');
  assert(/function buildShopOptions/.test(src), '应有店铺选项构造');
  assert(/全部店铺/.test(src), '应有"全部店铺"选项');
});

t('店铺切换仍能触发现有的 kc.shop 处理', function () {
  const src = fs.readFileSync(path.join(ROOT, 'public/js/keyword-center.js'), 'utf8');
  assert(/Views\.changes\['kc\.shop'\]/.test(src), 'kc.shop 的 change 处理应保留');
});

t('趋势指标下拉仍走统一 class', function () {
  const src = fs.readFileSync(path.join(ROOT, 'public/js/keyword-center.js'), 'utf8');
  assert(/data-field="kc\.trendMetric"/.test(src), '趋势下拉应保留');
  assert(/class="inp xs"/.test(src), '应使用 inp xs（已纳入统一规格）');
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
if (fail) process.exit(1);
