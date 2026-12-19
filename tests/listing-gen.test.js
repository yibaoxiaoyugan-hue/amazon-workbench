/* Listing 生成：六阶段引擎 / 上游变更标记 / 校验 / 导出 / 注册表 测试 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'lg-'));
process.env.LI_DATA_DIR = TMP;

const gen = require('../lib/listing-gen');
const ex = require('../lib/listing-export');
const llm = require('../lib/llm');
const registry = require('../lib/app-registry');

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; }
}

(async function run() {
  console.log('\n[模型状态]');
  await test('未配置模型时不伪造生成结果', function () {
    const st = llm.status();
    assert.strictEqual(st.text.configured, false);
    assert.strictEqual(st.image.configured, false);
  });
  await test('文本生成在未配置时返回明确状态码', async function () {
    const r = await llm.text([{ role: 'user', content: 'hi' }]);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, 'TEXT_MODEL_NOT_CONFIGURED');
  });
  await test('图片生成在未配置时返回明确状态码', async function () {
    const r = await llm.image('a white background product photo');
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, 'IMAGE_MODEL_NOT_CONFIGURED');
  });

  console.log('\n[六阶段引擎]');
  const p = gen.createProject({ name: '测试项目' });
  const pid = p.project.id;
  await test('创建项目默认进入 STEP01', function () {
    assert.strictEqual(p.project.stage, 'fact');
    assert.strictEqual(p.project.stageStatus, 'draft');
    assert.strictEqual(gen.STAGES.length, 9);
    assert.deepStrictEqual(gen.STAGES.map(function (x) { return x.key; }),
      ['fact', 'points', 'copy', 'brief', 'images', 'aplus', 'audit', 'preview', 'final']);
    assert.strictEqual(gen.SITES.length, 10);
  });
  await test('缺少产品名称无法保存事实', function () {
    const r = gen.saveFact({ projectId: pid, data: { brand: 'X' } });
    assert.strictEqual(r.ok, false);
  });
  await test('未完成事实不能确认 STEP01', function () {
    const r = gen.confirmStage({ id: pid, stage: 'fact' });
    assert.strictEqual(r.ok, false);
  });
  await test('保存产品事实后可确认进入 STEP02', function () {
    const r = gen.saveFact({ projectId: pid, data: { name: 'USB 麦克风', brand: 'ACME', specs: '48kHz/24bit', features: '即插即用', keywords: 'usb microphone,microphone' } });
    assert.strictEqual(r.ok, true);
    const c = gen.confirmStage({ id: pid, stage: 'fact' });
    assert.strictEqual(c.ok, true);
    assert.strictEqual(c.project.stage, 'points');
    assert.strictEqual(c.project.confirmed.fact, true);
  });
  await test('未录入卖点不能确认 STEP02', function () {
    const r = gen.confirmStage({ id: pid, stage: 'points' });
    assert.strictEqual(r.ok, false);
  });
  await test('无模型时可手动录入卖点（标记为 manual）', function () {
    const r = gen.savePoints({ projectId: pid, data: { positioning: '入门创作', items: [{ text: '即插即用', type: 'core' }, { text: '独立增益', type: 'differentiation' }] } });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.points.author, 'manual');
    assert.strictEqual(r.points.data.items.length, 2);
  });
  await test('卖点可勾选停用并保持顺序', function () {
    const r = gen.savePoints({ projectId: pid, data: { items: [{ text: 'B', type: 'core', enabled: false }, { text: 'A', type: 'core' }] } });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.points.data.items[0].enabled, false);
    assert.strictEqual(r.points.data.items[1].order, 1);
  });
  await test('确认 STEP02 进入文案阶段', function () {
    const r = gen.confirmStage({ id: pid, stage: 'points' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.project.stage, 'copy');
  });
  await test('无模型可直接撰写文案（首次即建立记录）', function () {
    const r = gen.saveCopy({ projectId: pid, site: 'US', contents: { title: 'USB Microphone Plug and Play', bullets: ['a', 'b', 'c'], description: 'desc', searchTerms: 'usb microphone' } });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.copy.author, 'manual');
  });
  await test('未知站点拒绝保存', function () {
    const r = gen.saveCopy({ projectId: pid, site: 'ZZ', contents: { title: 'x' } });
    assert.strictEqual(r.ok, false);
  });
  await test('字符/字节/关键词覆盖校验为确定性计算', function () {
    const r = gen.checkCopy({ projectId: pid, site: 'US' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.checks.length, 4);
    const title = r.checks.find(function (c) { return c.name === '标题字符数'; });
    assert.strictEqual(title.pass, true);
    assert(title.limit === 200);
    assert(r.keywords.indexOf('usb microphone') >= 0);
    assert(r.covered.indexOf('usb microphone') >= 0, '标题里的关键词应判定为已覆盖');
  });
  await test('日本站标题上限为 50 字符', function () {
    gen.saveCopy({ projectId: pid, site: 'JP', contents: { title: 'あ'.repeat(60) } });
    const r = gen.checkCopy({ projectId: pid, site: 'JP' });
    const t = r.checks.find(function (c) { return c.name === '标题字符数'; });
    assert.strictEqual(t.limit, 50);
    assert.strictEqual(t.pass, false);
  });
  await test('确认 STEP03 进入图片阶段', function () {
    assert.strictEqual(gen.confirmStage({ id: pid, stage: 'copy' }).ok, true);
  });
  await test('图片策划 7 张亚马逊规格图片齐全，主图禁止文字', function () {
    assert.strictEqual(gen.IMAGE_PLAN_TYPES.length, 7);
    const keys = gen.IMAGE_PLAN_TYPES.map(function (t) { return t.key; });
    assert.deepStrictEqual(keys, ['main', 'selling', 'feature', 'compat', 'scene', 'size', 'package']);
    const main = gen.IMAGE_PLAN_TYPES[0];
    assert.strictEqual(main.allowText, false, '主图必须禁止文字');
    assert(/白底/.test(main.spec), '主图规格应写明白底');
    const items = gen.IMAGE_PLAN_TYPES.map(function (t) {
      return { key: t.key, label: t.label, caption: t.allowText ? '销量印字' : '不该有的文字' };
    });
    const r = gen.saveImagePlan({ projectId: pid, items: items });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.plan.items.length, 7);
    assert.strictEqual(r.plan.items[0].caption, '', '主图文案必须被清空');
  });
  await test('图片模型未配置时生成返回待配置而非报错', async function () {
    const r = await gen.generateImage({ projectId: pid, key: 'main' });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, 'IMAGE_MODEL_NOT_CONFIGURED');
  });
  await test('确认 STEP04 进入 A+ 阶段', function () {
    assert.strictEqual(gen.confirmStage({ id: pid, stage: 'images' }).ok, true);
  });
  await test('A+ 策划可手动建立并可排序', function () {
    const mods = gen.APLUS_TEMPLATES.map(function (t) { return { key: t.key, title: t.label }; });
    const r = gen.saveAplus({ projectId: pid, modules: mods });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.plan.modules.length, gen.APLUS_TEMPLATES.length);   /* 跟模板走，不写死数字 */
    const reversed = r.plan.modules.slice().reverse();
    const r2 = gen.saveAplus({ projectId: pid, modules: reversed });
    assert.strictEqual(r2.plan.modules[0].order, 0);
  });
  await test('确认 STEP05 进入审核阶段', function () {
    assert.strictEqual(gen.confirmStage({ id: pid, stage: 'aplus' }).ok, true);
  });

  console.log('\n[合规审核]');
  let audit = null;
  await test('审核产出真实发现并标注需人工项', async function () {
    const r = await gen.runAudit({ id: pid });
    assert.strictEqual(r.ok, true);
    audit = r.audit;
    assert(audit.findings.length > 0);
    assert(audit.summary.total === audit.findings.length);
    assert(audit.summary.needManual > 0, '未配置模型时应有需人工审核项');
  });
  await test('未配置文本模型时明确标注审核未执行而非通过', function () {
    const f = audit.findings.find(function (x) { return x.type === '模型审核'; });
    assert(f, '缺少模型审核项');
    assert(/未配置|人工/.test(f.title + f.detail));
  });
  await test('平台规则带来源与更新时间', function () {
    assert(audit.rules.length >= 2);
    audit.rules.forEach(function (r) { assert(r.source, '规则需标注来源'); assert(r.updatedAt, '规则需标注更新时间'); });
  });
  await test('日本站超长标题在审核中判为 P2', function () {
    const hit = audit.findings.find(function (f) { return f.scope === '文案 · JP' && /标题字符数/.test(f.title); });
    assert(hit, '应检出不通过的标题限制');
    assert.strictEqual(hit.severity, 'P2');
  });

  console.log('\n[上游变更标记]');
  await test('产品事实变更将下游标记为需重审', function () {
    const r = gen.saveFact({ projectId: pid, data: { name: 'USB 麦克风 v2', brand: 'ACME', specs: '48kHz/24bit', features: '即插即用', keywords: 'usb microphone' } });
    assert.strictEqual(r.changed, true);
    assert(r.downstream.length > 0, '应返回受影响的下游成果');
    const c = gen.getCopies(pid).copies;
    assert(c.every(function (x) { return x.stale; }), '所有站点文案都应被标记');
  });
  await test('上游变更不覆盖人工修改内容', function () {
    const before = gen.getCopies(pid).copies.find(function (c) { return c.site === 'US'; }).contents.title;
    assert.strictEqual(before, 'USB Microphone Plug and Play');
  });

  console.log('\n[成果导出]');
  const kinds = ['fact', 'points', 'copy', 'keywords', 'images', 'aplus', 'audit'];
  for (const k of kinds) {
    await test('导出 ' + k + ' 生成真实文件', function () {
      const r = ex.build({ projectId: pid, kind: k });
      assert.strictEqual(r.ok, true, r.error);
      assert(r.files.length === 1);
      assert(r.files[0].name.length > 0);
      assert(r.files[0].data.length > 0, '文件内容不能为空');
    });
  }
  await test('按站点打包 ZIP 且签名正确', function () {
    const r = ex.build({ projectId: pid, kind: 'package' });
    assert.strictEqual(r.ok, true, r.error);
    const f = r.files[0];
    assert(/\.zip$/.test(f.name));
    const buf = Buffer.from(f.base64, 'base64');
    assert.strictEqual(buf.slice(0, 2).toString(), 'PK', 'ZIP 魔数应为 PK');
    assert(buf.length > 200);
  });
  await test('CSV 带 UTF-8 BOM 便于 Excel 打开', function () {
    const r = ex.build({ projectId: pid, kind: 'copy' });
    assert.strictEqual(r.files[0].data.slice(0, 1), '\ufeff');
  });

  console.log('\n[注册表]');
  await test('25 个 Listing 生成 Skill 已注册且指向真实实现（16 内置 + 9 Listing 与视觉）', function () {
    const apps = registry.listingGenApps();
    assert.strictEqual(apps.length, 25);
    apps.forEach(function (a) {
      assert.strictEqual(a.type, 'skill');
      assert.strictEqual(a.invoke.type, 'listingGen');
      assert(typeof gen[a.invoke.action] === 'function', '动作 ' + a.invoke.action + ' 未实现');
    });
  });
  await test('注册表总数包含新增 Skill', function () {
    const all = registry.all();
    assert(all.filter(function (a) { return a.id.indexOf('lg.') === 0; }).length === 25);
  });

  console.log('\n[项目列表与删除]');
  await test('项目列表返回阶段与进度信息', function () {
    const r = gen.listProjects();
    assert.strictEqual(r.projects.length, 1);
    assert.strictEqual(r.projects[0].stage, 'audit');
  });
  await test('删除项目同时清理关联数据', function () {
    gen.removeProject(pid);
    assert.strictEqual(gen.listProjects().projects.length, 0);
    assert.strictEqual(gen.getFact(pid).fact, null);
    assert.strictEqual(gen.getCopies(pid).copies.length, 0);
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exitCode = 1;
})();
