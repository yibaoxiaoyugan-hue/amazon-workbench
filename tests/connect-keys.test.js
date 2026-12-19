/* 连接中心：能否直接填文本 / 图片模型的 Key
 * 锁住三个真实需求：
 *   1) 连接中心有文本模型板块，常用供应商点「填 Key」就能填，填完真实测连通；
 *   2) 连接中心有图片模型板块，点「＋ 某个模型」就能填 Key（含 Cloudflare 账户 ID）；
 *   3) Key 存加密、列表只回掩码，绝不回传明文。
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'conn-'));
process.env.LI_DATA_DIR = TMP;

const ROOT = path.join(__dirname, '..');
const llm = require(path.join(ROOT, 'lib/llm'));
const store = require(path.join(ROOT, 'lib/store'));

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; }
}
async function testAsync(name, fn) {
  try { await fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; }
}

const src = fs.readFileSync(path.join(ROOT, 'public/js/connect-center.js'), 'utf8');

console.log('\n[连接中心：文本模型填 Key]');
test('页面有文本模型板块与「填 Key」按钮', function () {
  assert(src.indexOf('文本模型') >= 0, '缺少文本模型板块');
  assert(src.indexOf('conn.text.edit') >= 0, '缺少「填 Key」动作');
  assert(src.indexOf('>填 Key<') >= 0 || src.indexOf("'填 Key'") >= 0, '缺少「填 Key」按钮文案');
  assert(src.indexOf('cxTextKey') >= 0, '缺少 Key 输入框');
  assert(src.indexOf('conn.text.save') >= 0, '缺少保存动作');
});
test('常用供应商出现在默认列表（DeepSeek / 通义 / Kimi / 智谱）', function () {
  ['deepseek', 'qwen', 'kimi', 'zhipu'].forEach(function (k) {
    assert(src.indexOf("'" + k + "'") >= 0, '缺少常用供应商：' + k);
  });
});
test('保存后真实测连通，而不是只提示保存成功', function () {
  assert(src.indexOf('llm.testProvider') >= 0, '保存后必须发真实测试请求');
  assert(/测试请求未通过|已真实返回结果/.test(src), '必须给出真实的成功/失败结论');
});
test('供应商预设齐全且带 endpoint', function () {
  const keys = llm.PROVIDERS.map(function (p) { return p.key; });
  ['deepseek', 'qwen', 'kimi', 'zhipu', 'openai', 'custom'].forEach(function (k) {
    assert(keys.indexOf(k) >= 0, '缺少供应商预设：' + k);
  });
  llm.PROVIDERS.forEach(function (p) {
    if (!p.custom) assert(/^https?:\/\//.test(p.endpoint), p.key + ' 缺少接口地址');
  });
});
test('保存 Key 后状态变为已配置，明文不回传', function () {
  const r = llm.saveProvider({ provider: 'deepseek', apiKey: 'sk-test-plain-12345678', model: 'deepseek-chat', active: true });
  assert(r.ok, r.error);
  assert.strictEqual(llm.textConfigured(), true);
  const v = llm.status();
  const ds = v.providers.find(function (p) { return p.key === 'deepseek'; });
  assert(ds.configured, '应标记已配置');
  assert(ds.apiKeyMasked.indexOf('****') >= 0, 'Key 必须掩码');
  assert(ds.apiKeyMasked.indexOf('sk-test-plain-12345678') < 0, '不允许回传明文 Key');
});
test('没填 Key 时拒绝保存', function () {
  const r = llm.saveProvider({ provider: 'kimi', apiKey: '', model: 'moonshot-v1-8k' });
  assert.strictEqual(r.ok, false);
  assert(/API Key/.test(r.error || ''), '应提示需要 Key');
});

console.log('\n[连接中心：图片模型填 Key]');
test('页面有图片模型板块与常用模型添加按钮', function () {
  assert(src.indexOf('图片模型') >= 0, '缺少图片模型板块');
  assert(src.indexOf('conn.img.add') >= 0, '缺少添加动作');
  assert(src.indexOf('conn.img.save') >= 0, '缺少保存动作');
  assert(src.indexOf('cxImgKey') >= 0, '缺少图片 Key 输入框');
});
test('Cloudflare 模型要求账户 ID 并提供输入框', function () {
  assert(src.indexOf('cxImgAccount') >= 0, '缺少账户 ID 输入框');
  assert(/Account ID/.test(src), '应提示需要 Account ID');
  assert(/Cloudflare 模型需要 Account ID/.test(src), '缺账户 ID 时应明确拦截');
});
test('常用图片模型预设覆盖 Cloudflare / BFL / OpenAI / Gemini', function () {
  const types = llm.IMAGE_PRESETS.map(function (p) { return p.apiType; });
  ['cfai', 'bfl', 'openai', 'gemini'].forEach(function (t) {
    assert(types.indexOf(t) >= 0, '缺少图片模型类型：' + t);
  });
});
test('图片模型可并存多个并切换当前，Key 掩码', function () {
  const a = llm.saveImageModel({ preset: 'cf-flux-schnell', apiKey: 'cfut_secret_aaaa1111', accountId: 'acc0001' });
  assert(a.ok, a.error);
  const b = llm.saveImageModel({ preset: 'openai', apiKey: 'sk-secret-bbbb2222', active: false });
  assert(b.ok, b.error);
  const v = llm.imageModelsView();
  assert.strictEqual(v.list.length, 2, '应保存两条');
  v.list.forEach(function (m) {
    assert(m.apiKeyMasked.indexOf('****') >= 0, 'Key 必须掩码');
    assert(m.apiKeyMasked.indexOf('secret') < 0, '不允许回传明文');
  });
  const target = v.list[1].id;
  assert(llm.setActiveImageModel(target).ok);
  assert.strictEqual(llm.imageModelsView().activeId, target, '切换未生效');
});
test('编辑图片模型时留空 Key 不会清掉已有 Key', function () {
  const v = llm.imageModelsView();
  const id = v.list[0].id;
  const r = llm.saveImageModel({ id: id, preset: 'cf-flux-schnell', model: '@cf/black-forest-labs/flux-1-schnell', apiKey: '' });
  assert(r.ok, r.error);
  const row = llm.imageModelsView().list.find(function (x) { return x.id === id; });
  assert(row.configured, 'Key 被清空了');
});
test('Key 在磁盘上不是明文', function () {
  const raw = fs.readFileSync(path.join(TMP, 'secrets.json'), 'utf8');
  assert(raw.indexOf('sk-test-plain-12345678') < 0, '文本 Key 不应以明文落盘');
  assert(raw.indexOf('cfut_secret_aaaa1111') < 0, '图片 Key 不应以明文落盘');
});

(async function () {
  await testAsync('连通测试在未配置时如实返回失败，不假装成功', async function () {
    const t = await llm.testProvider('zhipu');
    assert.strictEqual(t.ok, false, '未配置却报成功');
    assert(/API Key/.test(t.error || ''), '应说明缺 Key：' + t.error);
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})();
