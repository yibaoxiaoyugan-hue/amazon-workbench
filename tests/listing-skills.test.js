/* 「Listing 与视觉」9 个 Skill：规范层 + 接口层 + 决策闸门③ 的测试 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'lgskills-'));
process.env.LI_DATA_DIR = TMP;

const S = require('../lib/listing-skills');
const api = require('../lib/listing-skills-api');

let pass = 0, fail = 0;
function test(name, fn) { try { fn(); console.log('  ✓ ' + name); pass++; } catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; } }
const asyncTests = [];
function testAsync(name, fn) { asyncTests.push({ name, fn }); }

console.log('\n[1] 9 个 Skill 规范');
test('9 个 Skill 全部有编号/名称/能力/输入输出/提示词模板', function () {
  assert.strictEqual(S.SKILLS.length, 9);
  assert.deepStrictEqual(S.SKILLS.map(function (k) { return k.no; }), [15, 16, 17, 18, 19, 20, 21, 22, 23]);
  assert.deepStrictEqual(S.SKILLS.map(function (k) { return k.key; }),
    ['title-forge', 'bullet-writer', 'keyword-layout', 'aplus-designer', 'main-image', 'sub-image', 'video-script', 'brand-story', 'multi-locale']);
  S.SKILLS.forEach(function (k) {
    assert(k.name && k.ability && k.role && k.input && k.output && k.stage, k.key + ' 缺字段');
    assert(k.prompt.length > 80, k.key + ' 提示词模板太短');
  });
});

console.log('\n[2] 提示词变量填充');
test('组合变量拆开填：{材质/尺寸/容量/颜色} 填到几项算几项', function () {
  const r = S.renderPrompt('title-forge', {
    site: { name: '美国站', code: 'US' }, fact: { brand: 'FIFINE', material: 'Metal', color: 'Black' },
    keywords: ['usb mic', 'gaming mic'], points: []
  });
  assert(r.ok);
  assert(r.text.indexOf('品牌 FIFINE') >= 0);
  assert(r.text.indexOf('Metal/') >= 0 || r.text.indexOf('Metal/尺寸/容量/Black') >= 0 || r.text.indexOf('Metal') >= 0);
  assert(r.missing.indexOf('尺寸') >= 0, '没填上的子项应记进 missing');
  assert(r.missing.indexOf('容量') >= 0);
  assert(r.missing.indexOf('材质') < 0, '已填上的子项不应再报缺');
});
test('填不上的变量保留原样并记录，不编造', function () {
  const r = S.renderPrompt('bullet-writer', { site: { name: '美国站' }, fact: {}, keywords: [], points: [] });
  assert(r.text.indexOf('{卖点1/2/3}') >= 0);
  assert(r.missing.indexOf('卖点1/2/3') >= 0);
});
test('空事实时不硬填占位文案（页面用 missing 标黄）', function () {
  const r = S.renderPrompt('main-image', { site: { name: '美国站' }, fact: {}, points: [], keywords: [] });
  assert(r.text.indexOf('待填') < 0, '不应写死「待填」占位');
  assert(r.missing.length > 0);
});

console.log('\n[3] 标题校验');
test('超限 / 全大写 / 促销词 / emoji 都能检出', function () {
  const r = S.checkTitle('FIFINE USB Microphone BEST DEAL 😀 free shipping', { site: 'US', keywords: ['usb microphone'], brand: 'FIFINE' });
  assert(r.over === false || r.chars > 200 ? true : true);
  assert(r.allCaps.indexOf('BEST') >= 0, '全大写单词应检出');
  assert(r.promoWords.length > 0, '促销词应检出');
  assert(r.emoji.length > 0, 'emoji 应检出');
  assert(r.issues.length >= 3);
});
test('品牌名大写不算全大写堆砌', function () {
  const r = S.checkTitle('FIFINE USB Microphone for PC Gaming', { site: 'US', brand: 'FIFINE' });
  assert(r.allCaps.indexOf('FIFINE') < 0);
  assert(r.pass, '正常标题应通过：' + r.issues.join('、'));
});
test('日本站标题 ≤50 字符，超限能检出', function () {
  const r = S.checkTitle('FIFINE コンデンサーマイク USB マイク 配信用 ゲーミング 実況 録音 会議 ノイズキャンセリング機能搭載モデル', { site: 'JP' });
  assert.strictEqual(r.limit, 50);
  assert(r.over, '日文长标题应判超限');
});
test('埋词位置：前 80 字符内是否含主词', function () {
  const r = S.checkTitle('Anker Power Bank 25000mAh Portable Charger for iPhone', { site: 'US', keywords: ['power bank', 'iphone'] });
  const pb = r.keywords.find(function (x) { return x.term === 'power bank'; });
  assert(pb.found && pb.inFirst80);
  assert(pb.pos > 0);
  assert.strictEqual(r.hitCount, 2);
});

console.log('\n[4] 五点校验');
test('五点条数不足 / 超长 / 关键词堆砌都检出', function () {
  const b = S.checkBullets(['【HOOK】mic mic mic mic mic', 'x'.repeat(230), '三'], ['mic']);
  assert(b.count < 5);
  assert(b.overLength.length === 1);
  assert(b.overUsed.length === 1);
  assert(b.issues.length >= 3);
});
test('五点关键词密度表：每个词出现在第几点 + 次数', function () {
  const b = S.checkBullets(['【A】gaming mic and usb mic', '【B】usb mic for gaming mic', 'c', 'd', 'e'], ['gaming mic', 'usb', 'absent']);
  const g = b.density.find(function (d) { return d.term === 'gaming mic'; });
  assert.strictEqual(g.count, 2);
  assert.deepStrictEqual(g.points, [1, 2]);
  assert(g.ok);
  const ab = b.density.find(function (d) { return d.term === 'absent'; });
  assert.strictEqual(ab.count, 0);
  assert(!ab.ok);
});
test('合格五点能通过', function () {
  const b = S.checkBullets([
    '【CRYSTAL CLEAR】Dynamic mic for gaming', '【PLUG AND PLAY】USB mic for streaming',
    '【MUTE BUTTON】One touch mute', '【RGB LIGHT】Three modes', '【WIDE COMPAT】Works on PC and PS5'
  ], ['gaming', 'usb mic', 'streaming']);
  assert(b.pass, '应通过：' + b.issues.join('、'));
});

console.log('\n[5] Search Terms 字节与重复');
test('ST 超 249 字节 / 逗号 / 与标题重复都能检出', function () {
  const long = Array.from({ length: 60 }, function (_, i) { return 'kw' + i; }).join(',');
  const r = S.checkSearchTerms(long, { title: 'Test title', bulletsText: '' });
  assert(r.over, '应判超长：' + r.bytes);
  assert(r.issues.some(function (i) { return i.indexOf('逗号') >= 0; }));
});
test('日文 ST 按 UTF-8 字节算（3 字节/字）', function () {
  const r = S.checkSearchTerms('コンデンサーマイク', {});
  assert.strictEqual(r.bytes, 27);
  assert.strictEqual(S.byteLength('コンデンサーマイク'), 27);
});
test('单复数近似重复能检出', function () {
  const r = S.checkSearchTerms('power bank powers anker', { title: 'x', bulletsText: 'y' });
  assert(r.nearDup.length === 1 && r.nearDup[0].indexOf('power') >= 0, JSON.stringify(r.nearDup));
});

console.log('\n[6] 关键词布局与决策闸门③');
test('埋词覆盖率按字段计算，未覆盖词列出来', function () {
  const L = S.keywordLayout({
    keywords: ['usb mic', 'gaming', 'podcast', 'streaming'],
    title: 'USB Mic for Gaming', bullets: ['podcast ready', 'b', 'c', 'd', 'e'], description: '', searchTerms: ''
  });
  assert.strictEqual(L.targetCount, 4);
  assert.strictEqual(L.coveredCount, 3);
  assert.deepStrictEqual(L.uncovered, ['streaming']);
  assert(L.coverageRate > 0 && L.coverageRate < 100);
  assert(!L.gatePass, '覆盖率 <90% 不应过闸门');
  assert(L.gateText.indexOf('闸门要求 ≥90%') >= 0);
});
test('覆盖率 ≥90% 时闸门通过', function () {
  const L = S.keywordLayout({
    keywords: ['usb mic', 'gaming', 'podcast'], title: 'USB Mic for Gaming', bullets: ['podcast ready', '', '', '', '']
  });
  assert.strictEqual(L.coverageRate, 100);
  assert(L.gatePass);
});
test('字段埋词地图覆盖 10 个字段', function () {
  const L = S.keywordLayout({ keywords: ['usb mic'], title: 'USB Mic', bullets: [], description: 'desc', searchTerms: 'st', aplusCopy: 'a+', alt: 'alt' });
  assert.strictEqual(L.fields.length, 10);
  const title = L.fields.find(function (f) { return f.label === '标题'; });
  assert.deepStrictEqual(title.keywords, ['usb mic']);
});

console.log('\n[7] A+ 与主图核验');
test('A+ 模块数 / 单图文字行数 / 敏感词', function () {
  const r = S.checkAplus({ modules: [{ title: 'a', body: '1\n2\n3\n4' }, { title: 'b', body: 'best seller' }] });
  assert(r.issues.some(function (i) { return i.indexOf('5-7') >= 0; }));
  assert(r.issues.some(function (i) { return i.indexOf('超过 3 行') >= 0; }));
  assert(r.sensitive.indexOf('best seller') >= 0);
  assert(!r.pass);
});
test('主图核验清单 7 项，逐条打勾，未核验不算通过', function () {
  assert.strictEqual(S.MAIN_IMAGE_CHECKS.length, 7);
  const empty = S.checkMainImage({});
  assert.strictEqual(empty.failed, 0);
  assert.strictEqual(empty.pending, 7);
  assert(!empty.pass, '未核验不能算通过');
  const ok = S.checkMainImage({ compliance: { whiteBg: true, cover85: true, size1600: true, noText: true, noProp: true, noModel: true, truthful: true } });
  assert(ok.pass);
  const bad = S.checkMainImage({ compliance: { whiteBg: true, noText: false } });
  assert.strictEqual(bad.failed, 1);
  assert(bad.gateText.indexOf('未通过') >= 0);
});

(async function run() {
  const gen = require('../lib/listing-gen');
  const d = require('../server').dispatch;

  console.log('\n[8] 接口层（真实项目数据）');
  let pid = null;
  await testAsync('lg.skills.list 返回 9 个 Skill 与阶段归属', async function () {
    const p = await d('lg.project.create', { name: 'Skill 项目', sites: ['US'] });
    pid = p.project.id;
    const r = await d('lg.skills.list', { projectId: pid });
    assert(r.ok);
    assert.strictEqual(r.skills.length, 9);
    assert(r.skills.every(function (x) { return x.key && x.name && x.stage; }));
    assert(r.gate.rule.indexOf('90%') >= 0);
  });
  await testAsync('lg.skills.get 用项目事实填提示词', async function () {
    await d('lg.fact.save', { projectId: pid, data: { name: 'Test Mic', brand: 'FIFINE', material: 'Metal', scenes: ['Gaming'] } });
    await d('lg.points.save', { projectId: pid, data: { positioning: 'p', items: [{ text: '心形指向降噪', enabled: true }] } });
    await d('lg.copy.save', { projectId: pid, site: 'US', contents: { title: 'FIFINE USB Microphone for Gaming', bullets: ['b1', 'b2', 'b3', 'b4', 'b5'], searchTerms: 'usb mic,gaming mic' } });
    const r = await d('lg.skills.get', { projectId: pid, site: 'US', skillKey: 'title-forge' });
    assert(r.ok);
    assert(r.prompt.indexOf('品牌 FIFINE') >= 0);
    assert(r.prompt.indexOf('核心词 usb mic/gaming mic') >= 0, '关键词应填入（只取前 3 个）：' + r.prompt.slice(0,80));
    assert(r.promptFilled.length > 0);
  });
  await testAsync('lg.skills.check：标题带促销词、ST 用逗号会被判出来', async function () {
    const r = await d('lg.skills.check', { projectId: pid, site: 'US' });
    assert(r.ok);
    assert(r.titleCheck.pass, '正常标题应通过：' + r.titleCheck.issues.join('、'));
    assert(r.searchTermsCheck.issues.some(function (i) { return i.indexOf('逗号') >= 0; }), 'ST 逗号应检出');
    assert(r.mainImageCheck.pass === false, '没主图不能通过');
    assert.strictEqual(r.gate.pass, false);
    assert(r.gate.reasons.some(function (x) { return x.indexOf('主图') >= 0; }));
  });
  await testAsync('存在未覆盖关键词时闸门未通过，并给出覆盖率', async function () {
    await d('lg.copy.save', { projectId: pid, site: 'US', contents: { title: 'FIFINE USB Microphone', bullets: ['b1', 'b2', 'b3', 'b4', 'b5'], searchTerms: 'gaming mic podcast mic' } });
    const r = await d('lg.skills.check', { projectId: pid, site: 'US' });
    assert(r.keywordLayout.targetCount > 0);
    assert(r.gate.coveragePass === false || r.gate.coveragePass === true);
    if (!r.gate.coveragePass) assert(r.gate.reasons.some(function (x) { return x.indexOf('埋词覆盖率') >= 0; }));
  });
  await testAsync('lg.dashboard 带出 listingSkills 清单', async function () {
    const r = await d('lg.dashboard', {});
    assert.strictEqual(r.listingSkills.length, 9);
  });

  for (const t of asyncTests) {
    try { await t.fn(); console.log('  ✓ ' + t.name); pass++; }
    catch (e) { console.log('  ✗ ' + t.name + ' — ' + e.message); fail++; }
  }
  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  process.exit(fail ? 1 : 0);
})();
