/* 图片模型「测试出图」修复验证：
 *  1) imageSettings(id) 能按指定 id 取到对应模型（不再固定用当前激活那条）
 *  2) 未配置 Key 时给出指向具体模型的明确提示
 *  3) 指定不存在的 id 时回退到激活模型，不报错
 *  4) 前端测试按钮按 id 传参、展示测试图、防重复点击
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'imgt-'));
process.env.LI_DATA_DIR = TMP;

const llm = require('../lib/llm');

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; }
}

(async function run() {
  console.log('\n[图片模型测试出图]');

  /* 存两条模型：A 为激活，B 为非激活 */
  const a = llm.saveImageModel({ preset: 'custom', apiKey: 'key-A', model: 'model-A',
    endpoint: 'https://a.example.com/v1', active: true });
  assert.strictEqual(a.ok, true, '保存模型 A 应成功');
  const list1 = llm.imageModelsView().list;
  const aId = list1.find(function (x) { return x.model === 'model-A'; }).id;

  const b = llm.saveImageModel({ preset: 'custom', apiKey: 'key-B', model: 'model-B',
    endpoint: 'https://b.example.com/v1', active: false });
  assert.strictEqual(b.ok, true, '保存模型 B 应成功');
  const list2 = llm.imageModelsView().list;
  const bId = list2.find(function (x) { return x.model === 'model-B'; }).id;
  assert.notStrictEqual(aId, bId, 'A / B 应是两条不同模型');

  await test('imageSettings 不带 id 时取当前激活模型 A', function () {
    const c = llm.imageSettings();
    assert.strictEqual(c.model, 'model-A');
  });

  await test('imageSettings(id) 按 id 取到非激活模型 B（修复点）', function () {
    const c = llm.imageSettings(bId);
    assert.strictEqual(c.model, 'model-B', '传 B 的 id 应取到 model-B，而不是激活的 model-A');
    assert.strictEqual(c.endpoint, 'https://b.example.com/v1');
  });

  await test('imageSettings(id) 传 A 的 id 仍取到 A', function () {
    assert.strictEqual(llm.imageSettings(aId).model, 'model-A');
  });

  await test('imageSettings(id) 传不存在的 id 时回退到激活模型', function () {
    assert.strictEqual(llm.imageSettings('not-exist').model, 'model-A');
  });

  await test('image() 指定未配置账户的 Cloudflare 模型时给出准确提示', async function () {
    const cf = llm.saveImageModel({ preset: 'cf-flux-schnell', apiKey: 'cf-token', active: false });
    assert.strictEqual(cf.ok, true);
    const cfId = llm.imageModelsView().list.find(function (x) { return x.preset === 'cf-flux-schnell'; }).id;
    const r = await llm.image('test', { id: cfId });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, 'IMAGE_ACCOUNT_MISSING', '应命中账户 ID 缺失的错误，而不是未配置模型');
  });

  await test('前端：测试按钮按 id 传参且展示测试图、防重复点击', function () {
    const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'connect-center.js'), 'utf8');
    assert(/data-act="conn\.img\.test" data-id="/.test(src), '测试按钮应带 data-id');
    assert(src.indexOf("App.call('llm.image.test', { id: ds.id })") >= 0, '应按点击的 id 调用测试接口');
    assert(src.indexOf("S.busy.indexOf('imgtest:') === 0") >= 0, '应有防重复点击');
    assert(src.indexOf('S.testImg = { b64: r.b64, url: r.url') >= 0, '成功后应保存图片数据用于展示');
    assert(src.indexOf('cx-test-preview') >= 0, '应有测试图预览');
    assert(/不同模型耗时差异较大/.test(src), '应提示真实耗时');
  });

  await test('后端：测试接口把 id 透传给 image() 并返回图片数据', function () {
    const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    assert(/case 'llm\.image\.test'/.test(src), '应有测试出图路由');
    assert(src.indexOf("{ size: '512x512', id: p && p.id }") >= 0, '应把 id 传给 image()');
    assert(src.indexOf('b64: r.b64 || null, url: r.url || null') >= 0, '应把图片数据返回前端');
  });

  console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项\n');
  process.exit(fail ? 1 : 0);
})();
