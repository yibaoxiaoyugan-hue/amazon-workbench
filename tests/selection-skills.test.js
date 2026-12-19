/* 14 个选品 Skill 接入验收
 * 数据来源：用户提供的 Yangfan-Selection-14-Skills.zip
 *
 * 重点验：
 *   1) 14 个 SKILL.md 都真实存在且解析成功（不是空壳）
 *   2) 页面绑定关系与 Routing.json 一致
 *   3) 输出结构校验能拦住不合规的 Agent 输出（这是 14 个 Skill 共同的硬要求）
 */
'use strict';
const path = require('path');
const fs = require('fs');
const assert = require('assert');
const S = require(path.join(__dirname, '..', 'lib/selection-skills.js'));
const ROOT = path.join(__dirname, '..');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}

console.log('\n[Skill 文件]');
t('14 个 Skill 目录与 SKILL.md 都存在', function () {
  assert.strictEqual(S.SELECTION_SKILLS.length, 14);
  S.SELECTION_SKILLS.forEach(function (k) {
    const f = path.join(ROOT, 'skills', k, 'SKILL.md');
    assert(fs.existsSync(f), '缺文件：' + k + '/SKILL.md');
    const md = fs.readFileSync(f, 'utf8');
    assert(md.length > 500, k + ' 内容太短，可能是空壳');
  });
});

t('每个 Skill 都有 frontmatter 的 name 与 description', function () {
  const all = S.loadAll();
  assert.strictEqual(all.skills.length, 14);
  all.skills.forEach(function (s) {
    assert(s.hasFile, s.key + ' 未加载');
    assert(s.name === s.key, s.key + ' 的 frontmatter name 应为目录名，实际 ' + s.name);
    assert(s.description && s.description.length > 20, s.key + ' 缺描述');
  });
});

t('每个 Skill 都能解析出执行步骤与自检用例', function () {
  const all = S.loadAll();
  all.skills.forEach(function (s) {
    assert(s.stepCount >= 3, s.key + ' 执行步骤过少：' + s.stepCount);
    assert(s.acceptance && s.acceptance.length > 10, s.key + ' 缺自检用例');
  });
});

t('核心八与通用六分组正确', function () {
  const all = S.loadAll();
  const core = all.skills.filter(function (x) { return x.group === 'core'; });
  const common = all.skills.filter(function (x) { return x.group === 'common'; });
  assert.strictEqual(core.length, 8, '核心选品应 8 个');
  assert.strictEqual(common.length, 6, '通用分析应 6 个');
});

t('每个 Skill 都有中文名与图标（不留英文 key 裸奔）', function () {
  const all = S.loadAll();
  all.skills.forEach(function (s) {
    assert(s.label && s.label !== s.key, s.key + ' 缺中文名');
    assert(s.icon && s.icon !== '◆', s.key + ' 缺图标');
  });
});

console.log('\n[页面绑定]');
t('六个页面都有 Skill 绑定', function () {
  S.PAGE_ORDER.forEach(function (p) {
    const list = S.skillsForPage(p);
    assert(list.length > 0, p + ' 没绑定任何 Skill');
  });
});

t('商机发现绑定八个核心 Skill', function () {
  const list = S.skillsForPage('商机发现');
  assert.strictEqual(list.length, 8, '应绑定 8 个');
  assert.deepStrictEqual(list, S.CORE_EIGHT);
});

t('选品决策绑定利润/风险/决策/报告四个', function () {
  const list = S.skillsForPage('选品决策');
  ['profit-analysis', 'selection-risk-review', 'selection-decision', 'selection-report'].forEach(function (k) {
    assert(list.indexOf(k) >= 0, '选品决策应含 ' + k);
  });
});

t('产品对比只绑对比与利润（不绑无关 Skill）', function () {
  const list = S.skillsForPage('产品对比');
  assert.deepStrictEqual(list.sort(), ['product-comparison', 'profit-analysis'].sort());
});

t('绑定里不出现非选品 Skill', function () {
  S.PAGE_ORDER.forEach(function (p) {
    S.skillsForPage(p).forEach(function (k) {
      assert(S.SELECTION_SKILLS.indexOf(k) >= 0, p + ' 绑定了非选品 Skill：' + k);
    });
  });
});

t('menu() 返回结构与路由元数据完整', function () {
  const m = S.menu();
  assert.strictEqual(m.ok, true);
  assert.strictEqual(m.total, 14);
  assert.strictEqual(m.pages.length, 6);
  assert(m.routes.length > 0, '应带路由元数据');
  m.routes.forEach(function (r) {
    assert(r.skill && r.trigger && r.inputs, r.skill + ' 路由缺字段');
    assert(Array.isArray(r.capability_hints), r.skill + ' 缺能力提示');
  });
});

console.log('\n[输出结构校验]');
t('合规输出通过校验', function () {
  const r = S.validateOutput('new-product-selection', {
    skill: 'new-product-selection', status: 'ready',
    items: [{ id: 'B0X', evidence_ids: ['e1'] }],
    evidence: [{ id: 'e1' }], missing: []
  });
  assert.strictEqual(r.ok, true, JSON.stringify(r.errors));
});

t('status 非法被拦住', function () {
  const r = S.validateOutput('market-research', { skill: 'market-research', status: 'done', items: [], evidence: [], missing: [] });
  assert.strictEqual(r.ok, false);
  assert(r.errors.some(function (e) { return /status/.test(e); }));
});

t('skill 字段不匹配被拦住（防止张冠李戴）', function () {
  const r = S.validateOutput('profit-analysis', { skill: 'market-research', status: 'ready', items: [], evidence: [], missing: [] });
  assert.strictEqual(r.ok, false);
  assert(r.errors.some(function (e) { return /skill 字段/.test(e); }));
});

t('blocked 却返回 items 被拦住', function () {
  const r = S.validateOutput('new-product-selection', {
    skill: 'new-product-selection', status: 'blocked',
    items: [{ id: 'A', evidence_ids: [] }], evidence: [], missing: ['缺站点']
  });
  assert.strictEqual(r.ok, false);
  assert(r.errors.some(function (e) { return /blocked 却返回了 items/.test(e); }));
});

t('ready 却有 missing 被拦住（应标 partial）', function () {
  const r = S.validateOutput('market-research', {
    skill: 'market-research', status: 'ready', items: [], evidence: [], missing: ['缺数据']
  });
  assert.strictEqual(r.ok, false);
  assert(r.errors.some(function (e) { return /应为 partial/.test(e); }));
});

t('items 缺 evidence_ids 被拦住（结论无法追溯）', function () {
  const r = S.validateOutput('profit-analysis', {
    skill: 'profit-analysis', status: 'ready', items: [{ id: 'A' }], evidence: [], missing: []
  });
  assert.strictEqual(r.ok, false);
  assert(r.errors.some(function (e) { return /evidence_ids/.test(e); }));
});

t('normalizeOutput 对残缺输出做容错，不抛异常', function () {
  const r = S.normalizeOutput('profit-analysis', null);
  assert.strictEqual(r.skill, 'profit-analysis');
  assert.strictEqual(r.status, 'blocked', '无输出应判 blocked');
  assert(Array.isArray(r.items) && r.items.length === 0);
  assert(r.missing.length > 0, '应说明缺什么');
  assert(r.valid && r.valid.ok === false, '应带校验结果');
});

console.log('\n[界面]');
t('前端有 Skill 库入口与详情', function () {
  const js = fs.readFileSync(path.join(ROOT, 'public/js/selection-assistant.js'), 'utf8');
  assert(/sa\.skilllib/.test(js), '应有 Skill 库入口');
  assert(/sa\.skill\b/.test(js), '应能打开 Skill 详情');
  assert(/skillPageMap/.test(js), '应展示页面绑定关系');
});

t('八种模式都映射到了对应 Skill', function () {
  const js = fs.readFileSync(path.join(ROOT, 'public/js/selection-assistant.js'), 'utf8');
  Object.keys({ growth: 1, blueOcean: 1, newProduct: 1, keyword: 1,
    competitorStore: 1, reviewFix: 1, supplyChain: 1, lineExtend: 1 }).forEach(function (k) {
    assert(new RegExp(k + ": '").test(js), '模式 ' + k + ' 未映射 Skill');
  });
});

t('路由已注册 Skill 接口', function () {
  const srv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert(srv.indexOf("'sa.skills'") >= 0);
  assert(srv.indexOf("'sa.skill'") >= 0);
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
if (fail) process.exit(1);
