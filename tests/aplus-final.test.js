/* A+ 模块补齐 + 复用商品图 + 完稿/复制资料 验收
 *
 * 用户报的问题：
 *  1) 「A+ 策划 7 个模块，但生出来的图只有 4 模块 4 图」
 *  2) 「没有用到前面图文策划出来的图」
 *  3) 「点一键修正危险点重新审核还是没变」
 * 这三条都要用可断言的行为钉住。
 */
'use strict';
const path = require('path');
const fs = require('fs');
const assert = require('assert');

const TMP = path.join(require('os').tmpdir(), '_aplus_test_' + Date.now());
process.env.LI_DATA_DIR = TMP;
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 首次 */ }

const ROOT = path.join(__dirname, '..');
const gen = require(path.join(ROOT, 'lib/listing-gen.js'));
const store = require(path.join(ROOT, 'lib/store.js'));

let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}
const NOW = new Date().toISOString();

function mkProject(name) {
  return gen.createProject({ name: name || '测试充电宝' }).project;
}
function setRow(coll, row) {
  const s = store.load();
  s[coll] = (s[coll] || []).filter(function (x) { return x.projectId !== row.projectId; });
  s[coll].unshift(Object.assign({ createdAt: NOW, updatedAt: NOW }, row));
  store.save(s);
}
function getMods(pid) {
  const p = gen.getAplus(pid).plan;
  return p ? p.modules : [];
}

(async function () {
  console.log('\n[A+ 模块数] 必须是 7 个');
  await t('高级 A+ 模板：7 模块 / 11 张图，顺序与官方一致', function () {
    const M = gen.APLUS_MODULE_TYPES;
    assert.strictEqual(M.length, 7, '应正好 7 个模块');
    assert.deepStrictEqual(M.map(function (x) { return x.key; }),
      ['hero', 'pain', 'threePoints', 'tech', 'detail', 'scene', 'faq'], '顺序错了：' + M.map(function (x) { return x.key; }).join(','));
    assert.strictEqual(M.reduce(function (a, m) { return a + m.shots; }, 0), 11, '图数合计应为 11');
  });

  await t('模块类型与图数完全按官方模板', function () {
    const M = gen.APLUS_MODULE_TYPES;
    const want = [
      ['品牌与产品首屏', '全幅图片', 1],
      ['用户痛点与解决方案', '全幅图片', 1],
      ['三大核心卖点', '导航轮播', 3],
      ['核心技术与差异化优势', '全幅图片', 1],
      ['产品细节与功能展示', '全幅图片', 1],
      ['多场景使用展示', '导航轮播', 3],
      ['品牌一年售后和常见问题 FAQ', 'Q&A', 1]
    ];
    want.forEach(function (w, i) {
      assert.strictEqual(M[i].label, w[0], '第 ' + (i + 1) + ' 个模块名');
      assert.strictEqual(M[i].type, w[1], w[0] + ' 的模块类型');
      assert.strictEqual(M[i].shots, w[2], w[0] + ' 的图片数量');
      assert(M[i].purpose, w[0] + ' 应有营销目的');
      assert.strictEqual(M[i].no, i + 1, '序号应连续');
    });
  });

  await t('对外接口的 templates 与模块定义一致（不能两套口径）', function () {
    assert.strictEqual(gen.APLUS_TEMPLATES.length, 7, '接口应返回 7 个模板');
    assert.deepStrictEqual(gen.APLUS_TEMPLATES.map(function (t) { return t.key; }),
      gen.APLUS_MODULE_TYPES.map(function (m) { return m.key; }), 'key 应与模块定义一致');
    gen.APLUS_TEMPLATES.forEach(function (t) {
      assert(t.type && t.shots && t.purpose, t.label + ' 应带类型/图数/目的');
    });
  });

  await t('轮播模块默认带 3 个图位，全幅带 1 个', function () {
    const p = mkProject('图位');
    const r = gen.briefSyncAplus({ projectId: p.id });
    assert.strictEqual(r.ok, true, r.error);
    const mods = getMods(p.id);
    const byKey = {};
    mods.forEach(function (m) { byKey[m.key] = m; });
    assert.strictEqual(byKey.threePoints.shots.length, 3, '三大核心卖点应有 3 个图位');
    assert.strictEqual(byKey.scene.shots.length, 3, '多场景应有 3 个图位');
    assert.strictEqual(byKey.hero.shots.length, 1, '首屏应 1 个图位');
    assert.strictEqual(byKey.faq.shots.length, 1, 'FAQ 应 1 个图位');
    const total = mods.reduce(function (a, m) { return a + m.shots.length; }, 0);
    assert.strictEqual(total, 11, '图位合计应为 11，实际 ' + total);
  });

  await t('老项目只有 4 个模块时，会被补齐到 7 个', function () {
    const p = mkProject();
    setRow('listingGenImagesAplus', { projectId: p.id, modules: [
      { key: 'hero', title: 'Hero' }, { key: 'pain', title: '痛点' },
      { key: 'threePoints', title: '三点' }, { key: 'tech', title: '技术' }
    ] });
    assert.strictEqual(getMods(p.id).length, 4, '前置：应有 4 个');
    const r = gen.briefSyncAplus({ projectId: p.id });
    assert.strictEqual(r.ok, true, r.error);
    const mods = getMods(p.id);
    assert.strictEqual(mods.length, 7, '补齐后应为 7 个，实际 ' + mods.length);
    assert.deepStrictEqual(mods.map(function (m) { return m.key; }),
      ['hero', 'pain', 'threePoints', 'tech', 'detail', 'scene', 'faq'], '顺序应符合标准');
  });

  await t('没有图文策划时也能补齐（补齐是结构问题，不依赖策划）', function () {
    const p = mkProject('无策划项目');
    setRow('listingGenImagesAplus', { projectId: p.id, modules: [{ key: 'hero', title: 'H' }] });
    const r = gen.briefSyncAplus({ projectId: p.id });
    assert.strictEqual(r.ok, true, r.error);
    assert.strictEqual(getMods(p.id).length, 7);
  });

  await t('已有 7 个时不重复添加', function () {
    const p = mkProject('完整的');
    gen.briefSyncAplus({ projectId: p.id });
    gen.briefSyncAplus({ projectId: p.id });
    assert.strictEqual(getMods(p.id).length, 7, '不该变成 14 个');
  });

  console.log('\n[A+ 出图] 复用图文策划的商品图');
  await t('有可复用商品图时，不调用图片模型也能出图', async function () {
    const p = mkProject('复用测试');
    setRow('listingGenImages', { projectId: p.id, items: [
      { key: 'main', label: '产品主图', image: { b64: 'AAA' } },
      { key: 'selling', label: '核心卖点图', image: { b64: 'BBB' } },
      { key: 'feature', label: '功能性能图', image: { b64: 'CCC' } }
    ] });
    setRow('listingGenImagesAplus', { projectId: p.id, modules: [
      { key: 'hero', title: 'Hero' }, { key: 'pain', title: '痛点' }, { key: 'detail', title: '细节' }
    ] });
    const g = await gen.generateAplusAll({ projectId: p.id });
    assert.strictEqual(g.ok, true, g.error);
    assert.strictEqual(g.reused, 3, '3 个模块都应复用，实际复用 ' + g.reused);
    const mods = getMods(p.id);
    mods.forEach(function (m) {
      assert(m.image && (m.image.b64 || m.image.url), m.key + ' 应有图');
      assert(m.image.reusedFrom, m.key + ' 应标记复用来源');
    });
  });

  await t('复用的图与商品图是同一张（不是重新画的）', async function () {
    const p = mkProject('同图校验');
    setRow('listingGenImages', { projectId: p.id, items: [
      { key: 'selling', label: '核心卖点图', image: { b64: 'SAME_B64' } }
    ] });
    setRow('listingGenImagesAplus', { projectId: p.id, modules: [{ key: 'hero', title: 'Hero' }] });
    const g = await gen.generateAplusImage({ projectId: p.id, index: 0 });
    assert.strictEqual(g.ok, true, g.error);
    assert.strictEqual(g.reused, true, '应走复用分支');
    const m = getMods(p.id)[0];
    assert.strictEqual(m.image.b64, 'SAME_B64', '必须就是商品图那张');
  });

  await t('已存在的图不重复生成', async function () {
    const p = mkProject('已有图');
    setRow('listingGenImages', { projectId: p.id, items: [{ key: 'main', image: { b64: 'X' } }] });
    setRow('listingGenImagesAplus', { projectId: p.id, modules: [
      { key: 'hero', title: 'H', image: { b64: 'EXIST' }, status: 'generated' }
    ] });
    const g = await gen.generateAplusAll({ projectId: p.id });
    assert.strictEqual(g.done, 1);
    assert.strictEqual(getMods(p.id)[0].image.b64, 'EXIST', '原有图不该被覆盖');
  });

  await t('没有可复用图且没配模型时，如实报错（不伪造出图）', async function () {
    const p = mkProject('无图无模型');
    setRow('listingGenImagesAplus', { projectId: p.id, modules: [{ key: 'hero', title: 'H' }] });
    const g = await gen.generateAplusAll({ projectId: p.id });
    assert.strictEqual(g.ok, false);
    assert.strictEqual(g.code, 'IMAGE_MODEL_NOT_CONFIGURED');
    assert(/复用/.test(g.error || ''), '错误信息应说明可先出商品图：' + g.error);
  });

  await t('同一张商品图不会被两个模块重复占用', async function () {
    const p = mkProject('不重复占用');
    setRow('listingGenImages', { projectId: p.id, items: [
      { key: 'main', image: { b64: 'M1' } },
      { key: 'selling', image: { b64: 'S1' } }
    ] });
    setRow('listingGenImagesAplus', { projectId: p.id, modules: [
      { key: 'hero', title: 'H' }, { key: 'pain', title: 'F' }
    ] });
    const g = await gen.generateAplusAll({ projectId: p.id });
    assert.strictEqual(g.ok, true, g.error);
    const mods = getMods(p.id);
    const froms = mods.map(function (m) { return m.image && m.image.reusedFrom; }).filter(Boolean);
    const uniq = froms.filter(function (x, i) { return froms.indexOf(x) === i; });
    assert.strictEqual(uniq.length, froms.length, '不同模块应复用不同图：' + froms.join(','));
  });

  console.log('\n[一键修正] 必须真的重跑');
  await t('autoFixAudit 在无审核记录时明确报错', async function () {
    const p = mkProject('未审核');
    const r = await gen.autoFixAudit({ projectId: p.id });
    assert.strictEqual(r.ok, false);
    assert(/先执行合规审核/.test(r.error || ''), r.error);
  });

  await t('没有红色危险点时，直接说明无需修正', async function () {
    const p = mkProject('无红点');
    const s = store.load();
    s.complianceAudits = (s.complianceAudits || []);
    s.complianceAudits.unshift({ id: 'ca1', projectId: p.id, at: NOW,
      findings: [{ risk_level: 'yellow', location: 'US 标题', reason: '长度偏长' }] });
    store.save(s);
    const r = await gen.autoFixAudit({ projectId: p.id });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.fixed, 0);
    assert(/没有红色危险点/.test(r.message || ''), r.message);
  });

  console.log('\n[Listing 完稿] 新阶段');
  await t('阶段列表包含 final（第 9 步）', function () {
    const keys = gen.STAGES.map(function (x) { return x.key; });
    assert.strictEqual(keys.length, 9);
    assert.strictEqual(keys[keys.length - 1], 'final');
    assert(/完稿/.test(gen.STAGES[8].label));
  });

  await t('完稿总览返回各国文案与导出记录', function () {
    const p = mkProject('完稿');
    const s = store.load();
    s.listingGenCopies = (s.listingGenCopies || []);
    s.listingGenCopies.unshift({ id: 'c1', projectId: p.id, site: 'US', lang: 'en_US',
      contents: { title: 'A', bullets: ['1', '2'], description: 'D' },
      zh: { title: '甲', bullets: ['一'], description: '丁' }, updatedAt: NOW });
    store.save(s);
    const r = gen.finalOverview(p.id);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.copies.length, 1);
    assert.strictEqual(r.copies[0].zh.title, '甲', '应带中文对照');
  });

  await t('生成多国完稿包', function () {
    const p = mkProject('导出');
    const s = store.load();
    s.listingGenCopies = (s.listingGenCopies || []);
    ['US', 'JP'].forEach(function (site, i) {
      s.listingGenCopies.unshift({ id: 'c' + i, projectId: p.id, site: site, lang: site === 'US' ? 'en_US' : 'ja_JP',
        contents: { title: 'T' + i, bullets: ['a'], description: 'D' }, updatedAt: NOW });
    });
    store.save(s);
    const r = gen.exportFinal({ projectId: p.id });
    assert.strictEqual(r.ok, true, r.error);
    assert.strictEqual(r.packs.length, 2, '应含 2 个国家');
    assert(/2 个国家/.test(r.export.summary), r.export.summary);
  });

  await t('没有文案时不能导出', function () {
    const p = mkProject('空项目');
    const r = gen.exportFinal({ projectId: p.id });
    assert.strictEqual(r.ok, false);
    assert(/还没有/.test(r.error || ''), r.error);
  });

  console.log('\n[复制产品资料到新项目]');
  await t('复制产品事实（不含 AI 产物）', function () {
    const src = mkProject('源项目');
    gen.saveFact({ projectId: src.id, data: { name: 'VOTORLA 充电宝', brand: 'VOTORLA',
      markets: ['US'], specs: '20000mAh', material: 'ABS', dimensions: '142x68x27mm',
      weight: '365g', compatible: 'iPhone', package: '充电宝+线', keywords: 'power bank', price: '29.99' } });
    const r = gen.copyFactsToNewProject({ projectId: src.id, markets: ['US', 'JP'] });
    assert.strictEqual(r.ok, true, r.error);
    assert.notStrictEqual(r.project.id, src.id, '应是新项目');
    assert.deepStrictEqual(r.project.sites, ['US', 'JP'], '应带上目标国家');
    assert.strictEqual(r.fact.data.name, 'VOTORLA 充电宝', '产品资料应带过去');
    assert.strictEqual(r.fact.copiedFrom, src.id);
    /* 新项目不应带着旧文案 */
    const s = store.load();
    const copiedCopies = (s.listingGenCopies || []).filter(function (c) { return c.projectId === r.project.id; });
    assert.strictEqual(copiedCopies.length, 0, '不该复制旧文案');
  });

  await t('源项目没有产品资料时拒绝复制', function () {
    const p = mkProject('空资料');
    const r = gen.copyFactsToNewProject({ projectId: p.id });
    assert.strictEqual(r.ok, false);
    assert(/还没有产品资料/.test(r.error || ''), r.error);
  });

  console.log('\n[界面] 关键元素已接上');
  await t('文案页有中英对照双栏', function () {
    const src = fs.readFileSync(path.join(ROOT, 'public/js/listing-gen.js'), 'utf8');
    assert(/lg-bi-body/.test(src), '应有双语容器');
    assert(/中文对照/.test(src), '应有对照提示');
    assert(/biField\(/.test(src), '标题与描述应复用双语字段');
  });

  await t('产品资料页有目标国家选择与一键生成', function () {
    const src = fs.readFileSync(path.join(ROOT, 'public/js/listing-gen.js'), 'utf8');
    assert(/marketPicker/.test(src), '应有国家选择器');
    assert(/lg\.mk\.gen/.test(src), '应有一键生成动作');
    assert(/lg\.mk\.copy/.test(src), '应有复制产品资料动作');
  });

  await t('产品资料上传区与文本框左右双排', function () {
    const css = fs.readFileSync(path.join(ROOT, 'public/css/app.css'), 'utf8');
    assert(/\.lg-dual\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*minmax\(0,\s*1fr\)/.test(css),
      '双排栅格应存在');
  });

  await t('解析有百分比进度条', function () {
    const src = fs.readFileSync(path.join(ROOT, 'public/js/listing-gen.js'), 'utf8');
    assert(/startParseProgress/.test(src), '应有进度逻辑');
    assert(/lg-prog-bar/.test(src), '应有进度条元素');
    assert(/lg-prog-p/.test(src), '应显示百分比');
  });

  await t('重复的 Listing Agent 标签已删除', function () {
    const src = fs.readFileSync(path.join(ROOT, 'public/js/listing-gen.js'), 'utf8');
    const side = src.slice(src.indexOf('function sidePanel()'), src.indexOf('function sidePanel()') + 900);
    assert(side.indexOf('✦ Listing Agent') < 0, '侧栏不该再有 Listing Agent 标签');
    assert(/产品事实核对/.test(side), '应保留产品事实核对');
  });

  await t('完稿页有图片换语言与多国导出', function () {
    const src = fs.readFileSync(path.join(ROOT, 'public/js/listing-gen.js'), 'utf8');
    assert(/lg\.fin\.imgLang/.test(src), '应有图片换语言');
    assert(/lg\.fin\.export/.test(src), '应有生成多国完稿');
    assert(/lg\.fin\.open/.test(src), '应能点国家卡片进文案');
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 忽略 */ }
  if (fail) process.exit(1);
})().catch(function (e) {
  console.error('  ✗ 测试异常：' + e.message);
  process.exit(1);
});
