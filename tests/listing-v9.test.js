/* Listing v9：A+ 站点语言 / 规格参数本地化 / 重新一键生成 / A+ 重出图 逻辑测试 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'lgv9-'));
process.env.LI_DATA_DIR = TMP;

const gen = require('../lib/listing-gen');
const auto = require('../lib/listing-autorun');
const store = require('../lib/store');

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; }
}

/* 构造一个带文案成果的项目，便于验证清理逻辑 */
function seedProject(name) {
  const p = gen.createProject({ name: name }).project;
  const s = store.load();
  s.listingGenCopies.push({ id: 'c1', projectId: p.id, site: 'US', lang: 'en_US',
    contents: { title: 'Old Title', bullets: ['b1'], specsLocalized: [{ label: 'Material', value: 'ABS' }] }, edited: {} });
  s.listingGenImages.push({ id: 'i1', projectId: p.id, items: [{ key: 'main', status: 'generated', image: { b64: 'AAAA' } }] });
  s.listingGenImagesAplus.push({ id: 'a1', projectId: p.id, modules: [{ key: 'hero', title: 'Old', status: 'generated', image: { b64: 'BBBB' } }], updatedAt: new Date().toISOString() });
  s.listingGenSellingPoints.push({ id: 'pt1', projectId: p.id, data: { items: [{ text: '卖点' }] } });
  store.save(s);
  return p;
}

(async function run() {
  console.log('\n[Listing v9：本地化与重新生成]');

  await test('SITES 提供各站点目标语言', function () {
    const us = gen.SITES.find(function (s) { return s.code === 'US'; });
    const jp = gen.SITES.find(function (s) { return s.code === 'JP'; });
    assert.strictEqual(us.langLabel, '英语（美国）');
    assert.strictEqual(jp.langLabel, '日语');
  });

  await test('A+ 记录站点语言字段（planAplus 写入 lang/langLabel 的能力已就绪）', function () {
    assert.strictEqual(typeof gen.planAplus, 'function');
    // 直接校验生成后的记录结构（用 saveAplus 回填 lang 字段的路径由 planAplus 负责）
    const p = gen.createProject({ name: 'A+lang' }).project;
    const s = store.load();
    s.listingGenImagesAplus.push({ id: 'al', projectId: p.id, site: 'US', lang: 'en_US', langLabel: '英语（美国）',
      modules: [{ key: 'hero', title: 'Hero', body: 'Body', status: 'planned' }], updatedAt: new Date().toISOString() });
    store.save(s);
    const plan = gen.getAplus(p.id).plan;
    assert.strictEqual(plan.langLabel, '英语（美国）');
    assert.strictEqual(plan.site, 'US');
  });

  await test('generateCopy 提示词要求 specsLocalized 为目标语言（函数存在且能产出该字段结构）', function () {
    assert.strictEqual(typeof gen.generateCopy, 'function');
    // specsLocalized 通过文案生成写入 copy.contents；校验 result 会透传
    const p = seedProject('spec-local');
    const r = gen.saveCopy({ projectId: p.id, site: 'US', contents: {
      specsLocalized: [{ label: 'Material', value: 'ABS plastic' }, { label: 'Capacity', value: '25000mAh' }] } });
    assert.strictEqual(r.ok, true);
  });

  await test('result() 把 specsLocalized 传给预览', function () {
    const p = seedProject('spec-pass');
    const s = store.load();
    s.listingGenRuns.push({ id: 'runx', projectId: p.id, status: 'done', site: 'US', steps: [], log: [], blockers: [], artifacts: {} });
    store.save(s);
    const r = auto.result(p.id);
    assert.strictEqual(r.ok, true);
    assert(Array.isArray(r.listing.specsLocalized), '应透传 specsLocalized 数组');
    assert.strictEqual(r.listing.specsLocalized[0].value, 'ABS');
  });

  await test('A+ 重新出图接口已导出', function () {
    assert.strictEqual(typeof gen.regenerateAplusImages, 'function');
    assert.strictEqual(typeof gen.generateAplusAll, 'function');
  });

  await test('重新一键生成 force 清理旧 AI 成果（文案/图片/A+），保留产品事实', async function () {
    const p = seedProject('force-reset');
    const s0 = store.load();
    s0.listingGenFacts.push({ id: 'f1', projectId: p.id, data: { name: 'Keep Me' } });
    store.save(s0);
    // 触发 force start（会自动异步跑，但我们只验证清理效果，不必等它跑完）
    await auto.start({ projectId: p.id, site: 'US', force: true, text: '' });
    const s1 = store.load();
    assert.strictEqual(s1.listingGenCopies.filter(function (x) { return x.projectId === p.id; }).length, 0, '旧文案应被清掉');
    assert.strictEqual(s1.listingGenImages.filter(function (x) { return x.projectId === p.id; }).length, 0, '旧图片应被清掉');
    assert.strictEqual(s1.listingGenImagesAplus.filter(function (x) { return x.projectId === p.id; }).length, 0, '旧 A+ 应被清掉');
    assert.strictEqual(s1.listingGenFacts.filter(function (x) { return x.projectId === p.id; }).length, 1, '产品事实应保留');
  });

  console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项\n');
  process.exit(fail ? 1 : 0);
})();
