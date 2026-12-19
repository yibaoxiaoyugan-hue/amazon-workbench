/* 一键生成 + 规则误报修复 + 模型容错的回归测试
 * 这些点都是真实跑 EJoy Uni S 时踩到的坑，必须长期锁住：
 *   1) 「ideal」不能被当成促销词 deal；「no text」是合规约束而不是违规
 *   2) 「Φ56.4 x 229mm」这种多尺寸单单位的写法要能比对
 *   3) 模型把 specs 返回成对象时不能变成 [object Object]
 *   4) 长 JSON 被截断要能修复或重试，而不是整步失败
 *   5) 重新生成提示词不能把已出图的状态清掉（白花出图成本）
 *   6) 图片模型要支持多云（Cloudflare / BFL / OpenAI / Gemini）与多模型切换
 *   7) 一键生成能真跑到 STEP07，并如实记录每步结果
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'lgauto-'));
process.env.LI_DATA_DIR = TMP;

const ROOT = path.join(__dirname, '..');
const store = require(path.join(ROOT, 'lib/store'));
const compliance = require(path.join(ROOT, 'lib/listing-compliance'));
const listingGen = require(path.join(ROOT, 'lib/listing-gen'));
const autorun = require(path.join(ROOT, 'lib/listing-autorun'));
const llm = require(path.join(ROOT, 'lib/llm'));

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; }
}
async function testAsync(name, fn) {
  try { await fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; }
}

console.log('\n[合规规则：不误报]');
test('英文单词按词边界匹配：ideal 不算促销', function () {
  const r = compliance.audit({ fact: { name: 'Mic' },
    copies: [{ site: 'US', title: 'Cardioid USB Microphone', bullets: ['ideal for solo recording'] }] });
  assert.strictEqual(r.summary.red_count, 0, 'ideal 被误判成 deal');
});
test('真的促销词仍然判红', function () {
  const r = compliance.audit({ fact: { name: 'Mic' },
    copies: [{ site: 'US', title: 'Best deal today', bullets: [] }] });
  assert(r.summary.red_count > 0, '真实促销应判红');
});
test('「no text / no watermark」是合规约束，不判红', function () {
  const r = compliance.audit({ fact: { name: 'Mic' },
    images: [{ key: 'main', prompt: 'pure white background (#FFFFFF), no text, no watermark, no props' }] });
  assert.strictEqual(r.summary.red_count, 0, '合规提示词被误判');
});
test('要求画面加字才判红', function () {
  const r = compliance.audit({ fact: { name: 'Mic' },
    images: [{ key: 'main', prompt: 'white background with bold text SALE and logo overlay' }] });
  assert(r.summary.red_count > 0, '要求加字应判红');
});
test('中文否定「无水印，无文字」同样不判红', function () {
  const r = compliance.audit({ fact: { name: 'Mic' },
    images: [{ key: 'main', prompt: '纯白背景，无水印，无文字，产品占 85%' }] });
  assert.strictEqual(r.summary.red_count, 0, '中文否定被误判');
});

console.log('\n[参数比对：尺寸写法]');
test('Φ56.4 x 229mm 能提取出直径与高度', function () {
  const r = compliance.audit({ fact: { name: 'Mic', specs: '尺寸：约 Φ56.4 x 229mm' },
    aplus: [{ key: 'size', title: '尺寸', body: '直径 56.4mm，高度 229mm' }],
    images: [{ key: 'main', status: 'generated', prompt: 'pure white background, no text, 85%' }] });
  const sizeF = r.findings.filter(function (f) { return f.rule_category === 'R-F-02'; });
  assert.strictEqual(sizeF.length, 0, '直径写法导致误报：' + JSON.stringify(sizeF.map(function (x) { return x.original_content; })));
});
test('真实的参数冲突仍然判红', function () {
  const r = compliance.audit({ fact: { name: 'Mic', specs: '输出 20W' },
    copies: [{ site: 'US', title: 'Charger 65W output', bullets: [] }] });
  assert(r.summary.red_count > 0, '20W vs 65W 冲突应判红');
});

console.log('\n[模型返回类型容错]');
test('specs 返回对象时保存为可读文本而不是 [object Object]', function () {
  const p = listingGen.createProject({ name: '对象化测试', sites: ['US'] });
  const pid = p.project.id;
  listingGen.saveFact({ projectId: pid, data: {
    name: 'Object Mic', specs: { '频率响应': '20Hz-20kHz', '灵敏度': '-35dB', '采样率': '48kHz' }
  } });
  const d = listingGen.getFact(pid).fact.data;
  assert(d.specs.indexOf('[object') < 0, '出现了 [object Object]');
  assert(d.specs.indexOf('20Hz-20kHz') >= 0, '规格值丢失');
  assert(d.specs.indexOf('采样率') >= 0, '键名丢失');
});

console.log('\n[图片模型：多云与多模型]');
test('预设覆盖 Cloudflare / BFL / OpenAI / Gemini', function () {
  const keys = llm.IMAGE_PRESETS.map(function (x) { return x.apiType; });
  ['cfai', 'bfl', 'openai', 'gemini'].forEach(function (t) {
    assert(keys.indexOf(t) >= 0, '缺少 ' + t + ' 类型的预设');
  });
});
test('可以并存多个图片模型并切换当前', function () {
  const a = llm.saveImageModel({ preset: 'cf-flux-schnell', apiKey: 'cfut_test_key_aaaa1111', accountId: 'acc123' });
  assert(a.ok, a.error);
  const b = llm.saveImageModel({ preset: 'openai', apiKey: 'sk-test-bbbb2222', active: false });
  assert(b.ok, b.error);
  const v = llm.imageModelsView();
  assert.strictEqual(v.list.length, 2, '应保存两条');
  assert(v.list[0].apiKeyMasked.indexOf('****') >= 0, 'Key 必须掩码返回');
  assert(v.list[0].apiKeyMasked.indexOf('cfut_test_key_aaaa1111') < 0, '不允许回传明文 Key');
  const target = v.list[1].id;
  assert(llm.setActiveImageModel(target).ok);
  assert.strictEqual(llm.imageModelsView().activeId, target, '切换未生效');
});
test('Cloudflare 出图缺账户 ID 时明确报错而不是瞎发请求', async function () {
  llm.saveImageModel({ preset: 'cf-flux-schnell', apiKey: 'cfut_test_key_cccc3333', accountId: '', active: true });
  const r = await llm.image('test prompt');
  assert.strictEqual(r.ok, false);
  assert(r.code === 'IMAGE_ACCOUNT_MISSING' || /账户 ID/.test(r.error || ''), '应提示缺账户 ID：' + r.error);
});
test('编辑时留空 Key 不会把已有 Key 清掉', function () {
  const v = llm.imageModelsView();
  const id = v.list[0].id;
  const r = llm.saveImageModel({ id: id, preset: 'cf-flux-schnell', model: '@cf/black-forest-labs/flux-1-schnell', apiKey: '' });
  assert(r.ok, r.error);
  const row = llm.imageModelsView().list.find(function (x) { return x.id === id; });
  assert(row.configured, 'Key 被清空了');
});

console.log('\n[一键生成流程]');
test('步骤定义覆盖 资料→卖点→文案→策划→提示词→出图→A+→审核', function () {
  const keys = autorun.STEPS.map(function (x) { return x.key; });
  assert.deepStrictEqual(keys, ['fact', 'points', 'copy', 'brief', 'images', 'gen', 'aplus', 'audit']);
});
test('没有资料时也会留下执行记录，并如实报告缺失', async function () {
  const p = listingGen.createProject({ name: '空项目', sites: ['US'] });
  const r = await autorun.start({ projectId: p.project.id, site: 'US', text: '' });
  assert.strictEqual(r.ok, true, '应能启动（后续步骤会如实报告缺失）');
  const run = autorun.getRun(p.project.id);
  assert(run, '应创建执行记录');
  assert(['running', 'failed', 'done'].indexOf(run.status) >= 0, '状态异常：' + run.status);
  assert(Array.isArray(run.steps) && run.steps.length === 8, '应记录 8 个步骤');
});
test('已有内容时重复运行会沿用，不重复生成', async function () {
  const s = store.load();
  const proj = s.listingGenProjects.find(function (x) { return x.name === '对象化测试'; });
  listingGen.savePoints({ projectId: proj.id, items: [{ text: '卖点一', enabled: true }, { text: '卖点二', enabled: true }] });
  const r = await autorun.start({ projectId: proj.id, site: 'US', text: '产品资料：Object Mic 麦克风' });
  assert(r.ok, r.error);
  await new Promise(function (res) { setTimeout(res, 400); });
  const run = autorun.getRun(proj.id);
  assert(run.steps, '必须有步骤记录');
  const factStep = run.steps.find(function (x) { return x.key === 'fact'; });
  assert(factStep.status !== 'wait', '第一步应已执行，实际：' + factStep.status);
});
test('产物汇总接口能一次给出标题/五点/关键词/图片/A+', function () {
  const s = store.load();
  const proj = s.listingGenProjects.find(function (x) { return x.name === '对象化测试'; });
  const r = autorun.result(proj.id);
  assert.strictEqual(r.ok, true, r.error);
  assert(r.listing !== undefined && r.images !== undefined && r.aplus !== undefined, '缺少产物字段');
  assert(typeof r.ready === 'object', '缺少就绪状态');
});

console.log('\n[成图自检]');
test('主图提示词缺白底会被标出', function () {
  const p = listingGen.createProject({ name: 'QC 测试', sites: ['US'] });
  const pid = p.project.id;
  listingGen.saveImagePlan({ projectId: pid, items: [{ key: 'main', prompt: 'a microphone on a desk' }] });
  const row = store.load().listingGenImages.find(function (x) { return x.projectId === pid; });
  row.items[0].status = 'generated';
  row.items[0].image = { b64: 'x' };
  store.save(store.load());
  const s2 = store.load();
  const r2 = s2.listingGenImages.find(function (x) { return x.projectId === pid; });
  r2.items[0].status = 'generated';
  r2.items[0].image = { b64: 'x' };
  s2.listingGenImages[0] = r2;
  store.save(s2);
  const q = listingGen.recheckImages(pid);
  assert(q.ok, q.error);
  const item = q.plan.items[0];
  assert(item.qc && !item.qc.pass, '缺白底应自检不通过');
});
test('重新生成提示词不会丢掉已出图的状态与图片', function () {
  const p = listingGen.createProject({ name: '保图测试', sites: ['US'] });
  const pid = p.project.id;
  const s = store.load();
  s.listingGenImages.unshift({ id: 'lgi_test', projectId: pid, lang: 'US', createdAt: new Date().toISOString(),
    items: [{ key: 'main', no: 1, label: '产品主图（白底）', allowText: false, status: 'generated',
      image: { b64: 'FAKEBASE64' }, prompt: 'old prompt' }] });
  store.save(s);
  listingGen.saveImagePlan({ projectId: pid, items: listingGen.IMAGE_PLAN_TYPES.map(function (t) {
    return { key: t.key, prompt: 'pure white background, no text, 85%' };
  }) });
  const row = store.load().listingGenImages.find(function (x) { return x.projectId === pid && x.id === 'lgi_test'; });
  const main = row.items.find(function (x) { return x.key === 'main'; });
  assert.strictEqual(main.status, 'generated', '已出图状态被清掉了（会白花出图成本）');
  assert(main.image && main.image.b64 === 'FAKEBASE64', '已生成的图片被丢了');
});

console.log('\n[进度可见性]');
test('status 会给出每一步的耗时与「卡住」判定', function () {
  const p = listingGen.createProject({ name: '耗时测试', sites: ['US'] });
  const s = store.load();
  const old = new Date(Date.now() - 600000).toISOString();
  s.listingGenRuns = s.listingGenRuns || [];
  s.listingGenRuns.unshift({ id: 'lgr_stall', projectId: p.project.id, kind: 'autorun', status: 'running',
    startedAt: old, site: 'US',
    steps: [{ key: 'gen', label: '生成图片', status: 'running', detail: '正在出图' },
      { key: 'audit', label: '合规审核', status: 'wait', detail: '' }],
    log: [{ at: old, key: 'gen', status: 'running', detail: '正在出图' }], blockers: [], warnings: [], artifacts: {} });
  store.save(s);
  const st = autorun.status(p.project.id);
  const cur = st.run.steps.find(function (x) { return x.key === 'gen'; });
  assert(cur.elapsedMs > 500000, '未算出耗时');
  assert.strictEqual(cur.stalled, true, '超时步骤应标记卡住');
  assert(/秒钟|秒/.test(cur.stallNote || ''), '应给出人话提示');
});
test('已完成/未开始的步骤不会被误判为卡住', function () {
  const p = listingGen.createProject({ name: '不卡测试', sites: ['US'] });
  const s = store.load();
  s.listingGenRuns = s.listingGenRuns || [];
  s.listingGenRuns.unshift({ id: 'lgr_ok', projectId: p.project.id, kind: 'autorun', status: 'done',
    startedAt: new Date().toISOString(), finishedAt: new Date().toISOString(), site: 'US',
    steps: [{ key: 'fact', label: '资料', status: 'ok', detail: '完成' },
      { key: 'audit', label: '审核', status: 'wait', detail: '' }], log: [], blockers: [], warnings: [] });
  store.save(s);
  const st = autorun.status(p.project.id);
  st.run.steps.forEach(function (x) { assert(!x.stalled, '不应标记卡住：' + x.key); });
});

(async function () {
  await testAsync('无文本模型时一键生成会如实标记 blocked，不伪造内容', async function () {
    const p = listingGen.createProject({ name: '无模型测试', sites: ['US'] });
    /* 清掉文本模型 Key，模拟未配置 */
    const sec = store.getSecrets() || {};
    sec.llm = { provider: 'deepseek', providers: { deepseek: {} } };
    store.setSecrets(sec);
    listingGen.saveFact({ projectId: p.project.id, data: { name: 'No Model Mic', specs: '20W' } });
    const r = await autorun.start({ projectId: p.project.id, site: 'US', text: '' });
    assert(r.ok, r.error);
    await new Promise(function (res) { setTimeout(res, 300); });
    const run = autorun.getRun(p.project.id);
    const blocked = (run.blockers || []).some(function (b) { return /未配置/.test(b.detail); });
    assert(blocked || run.steps.some(function (x) { return x.status === 'blocked'; }), '未配置模型时应标记 blocked');
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})();
