/* Amazon Listing & A+ 合规审核 Skill：安装与可用性验收
 * 目标：证明「装到 Listing 生成专家这里」不是挂个名字——
 *  1) 能力中心里有这条 Skill，执行入口指向真实工具，依赖可校验；
 *  2) Listing Agent 的默认绑定里包含它；
 *  3) 通过应用中心真实测试运行、通过 Agent 工具层真实调用都能拿到结果；
 *  4) 规则本身能分辨红/黄，主图与副图不混用规则，参数冲突能定位到具体位置；
 *  5) 红色问题会阻断打包导出，且审核不修改任何内容。
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'compliance-'));
process.env.LI_DATA_DIR = TMP;

const store = require('../lib/store');
const dispatch = require('../server').dispatch;
const registry = require('../lib/app-registry');
const agentTools = require('../lib/agent-tools');
const cs = require('../lib/listing-compliance');

let pass = 0, fail = 0;
const queue = [];
function test(name, fn) { queue.push({ name, fn, async: false }); }
function testAsync(name, fn) { queue.push({ name, fn, async: true }); }
async function run() {
  for (const t of queue) {
    try { await t.fn(); console.log('  ✓ ' + t.name); pass++; }
    catch (e) { console.error('  ✗ ' + t.name + ' :: ' + e.message); fail++; }
  }
}

const SKILL_ID = 'b.listing.compliance';
const TOOL_ID = 'listing.compliance.audit';
let PID = '';

/* ---------- 一、安装：能力中心 + Agent 绑定 ---------- */
testAsync('Skill 已注册到能力中心，执行入口是真实工具', async function () {
  const a = registry.get(SKILL_ID);
  assert(a, '能力中心找不到 ' + SKILL_ID);
  assert.strictEqual(a.type, 'skill');
  assert.strictEqual(a.status, 'active', '应为可用状态，而不是规划中');
  assert.strictEqual(a.invoke.type, 'tool', '执行入口应为真实工具');
  assert.strictEqual(a.invoke.tool, TOOL_ID);
  assert(/amazon-listing-a-plus-compliance/.test(a.source), '来源应标注为导入的 Skill 文件');
  const tool = agentTools.tool(TOOL_ID);
  assert(tool, '依赖工具未注册');
  assert.strictEqual(tool.cost, 0, '审核为本地确定性计算，不应消耗积分');
});

testAsync('依赖校验通过，工具未被禁用', async function () {
  const dv = registry.validateDeps([{ type: 'tool', id: TOOL_ID }]);
  assert.strictEqual(dv.ok, true, (dv.problems || []).join('；'));
  const v = await dispatch('agentHub.deps.check', { agent: 'listing' });
  assert.strictEqual(v.ok, true);
  assert.strictEqual((v.missing || []).length, 0, '有依赖缺失：' + JSON.stringify(v.missing));
});

testAsync('Listing 生成专家的默认绑定包含这条 Skill', async function () {
  const v = await dispatch('agentHub.view', { agent: 'listing' });
  assert.strictEqual(v.ok, true);
  const hit = (v.skills || []).find(function (x) { return x.id === SKILL_ID; });
  assert(hit, 'Listing Agent 未绑定合规审核 Skill');
  assert.strictEqual(hit.missing, 0, '绑定但依赖缺失，等于不能用');
  const cat = (v.catalog || []).find(function (x) { return x.id === SKILL_ID; });
  assert(!cat, '已绑定的 Skill 不应同时出现在「可添加」列表里');
});

/* ---------- 二、造一个真实项目 ---------- */
testAsync('准备真实 Listing 项目（事实 / 文案 / 图片 / A+）', async function () {
  const c = await dispatch('lg.project.create', { name: 'Anker 充电宝 Listing', site: 'US' });
  assert.strictEqual(c.ok, true, c.error);
  PID = c.project.id;
  await dispatch('lg.fact.save', { projectId: PID, data: {
    name: 'Anker Power Bank 25000mAh', brand: 'Anker', sku: 'ANKER-002', category: 'Power Banks',
    specs: '容量=25000mAh；输出=27W；接口=USB-C；重量=480g',
    features: '支持多设备充电', packageList: '移动电源x1，USB-C线x1'
  } });
  await dispatch('lg.copy.save', { projectId: PID, site: 'US', contents: {
    title: 'Anker 25000mAh Power Bank Best Seller #1',
    bullets: ['25000mAh 大容量，支持多设备充电', '100% safe and lifetime warranty', '联系 support@anker.com 获取优惠'],
    description: 'See https://example.com for details', searchTerms: 'power bank,power bank,anker'
  } });
  await dispatch('lg.images.save', { projectId: PID, items: [
    { key: 'main', label: '产品主图（白底）', caption: '25000mAh', textMode: 'copy', prompt: 'white background with text overlay', status: 'planned' },
    { key: 'size', label: '尺寸图', caption: '20000mAh，480g', prompt: 'white background', status: 'generated' }
  ] });
  await dispatch('lg.aplus.save', { projectId: PID, modules: [
    { key: 'banner', label: '主图 Banner', title: '大容量', body: 'Best Seller No.1，30 天退款保证', imageCaption: '25000mAh' },
    { key: 'comparison', label: '产品对比', title: '对比', body: '优于 Belkin 与小米', imageCaption: '' },
    { key: 'carousel', label: '图片轮播', shots: [{}, {}] }
  ] });
});

/* ---------- 三、能不能用：三条真实调用路径 ---------- */
testAsync('应用中心「测试运行」真实跑通', async function () {
  const r = await dispatch('app.test', { id: SKILL_ID, params: { projectId: PID } });
  assert.strictEqual(r.ok, true, r.error || (r.run && r.run.error));
  assert(r.run, '未产生运行记录');
  assert.strictEqual(r.run.status, 'done', '运行状态应为 done');
  assert(r.data && r.data.summary, '未返回审核结论');
  assert(r.data.findings.length > 0, '没有任何问题，说明规则没跑起来');
});

testAsync('Agent 工具层可以直接调用（Agent 能自主使用）', async function () {
  const r = await agentTools.runTool(TOOL_ID, { projectId: PID }, { capabilities: { listing: true } });
  assert.strictEqual(r.ok, true, r.error);
  assert(/合规审核完成/.test(r.summary), r.summary);
  assert(r.evidence.length > 0, '应给出可核查的证据行');
});

testAsync('自助页面接口 cs.auditProject 同样返回完整报告', async function () {
  const r = await dispatch('cs.auditProject', { projectId: PID });
  assert.strictEqual(r.ok, true, r.error);
  const c = r.compliance;
  assert(c.audit_meta, '缺少 audit_meta');
  assert(c.summary && c.release_recommendation, '缺少 summary / release_recommendation');
  assert.strictEqual(c.summary.red_count + c.summary.yellow_count, c.findings.length,
    '红黄数量应与问题清单一致');
  assert.strictEqual(c.release_recommendation.can_proceed, c.summary.red_count === 0);
});

/* ---------- 四、规则是否真的分得清 ---------- */
testAsync('主图文案判红，副图不套用主图规则', async function () {
  const r = await dispatch('cs.auditProject', { projectId: PID });
  const main = r.compliance.findings.filter(function (f) { return f.location.indexOf('主图') >= 0; });
  assert(main.some(function (f) { return f.risk_level === 'red' && f.rule_category === 'R-I-01'; }),
    '主图有文字却没有判红');
  const size = r.compliance.findings.filter(function (f) { return f.location.indexOf('尺寸图') >= 0; });
  assert(!size.some(function (f) { return f.rule_category === 'R-I-01'; }), '副图被错套了主图规则');
});

testAsync('文案参数与已确认事实冲突时判红，并能定位原文', async function () {
  const r = await dispatch('cs.auditProject', { projectId: PID });
  const f = r.compliance.findings.find(function (x) { return x.rule_category === 'R-F-01'; });
  assert(f, '20000mAh 与事实 25000mAh 冲突未被发现');
  assert.strictEqual(f.risk_level, 'red');
  assert(f.original_content.indexOf('20000mAh') >= 0, '问题应能定位到具体原文');
  assert(f.location.indexOf('尺寸图') >= 0, '问题应能定位到具体位置');
});

testAsync('促销/导流判红，功效与认证类判黄并要求补证据', async function () {
  const r = await dispatch('cs.auditProject', { projectId: PID });
  const promo = r.compliance.findings.filter(function (f) { return f.rule_category === 'R-T-01' || f.rule_category === 'R-B-01'; });
  assert(promo.length && promo.every(function (f) { return f.risk_level === 'red'; }), '促销类应统一判红');
  const warranty = r.compliance.findings.find(function (f) { return /lifetime warranty|退款/.test(f.reason); });
  assert(warranty, '质保/退款承诺未被识别');
  assert.strictEqual(warranty.risk_level, 'yellow', '质保承诺不能直接判违规，应为黄色待确认');
  assert(warranty.evidence_required.length > 0, '黄色问题必须写清需要什么证据');
});

testAsync('A+ 对比模块出现第三方品牌判黄，调整建议指向同品牌型号', async function () {
  const r = await dispatch('cs.auditProject', { projectId: PID });
  const f = r.compliance.findings.find(function (x) { return x.rule_category === 'R-A-04'; });
  assert(f, '对比模块里的 Belkin / 小米 未被识别');
  assert.strictEqual(f.risk_level, 'yellow');
  assert(/同品牌/.test(f.recommended_action), '建议应给出更安全的做法');
});

testAsync('图片轮播不足 3 张、模块结构问题能被发现', async function () {
  const r = await dispatch('cs.auditProject', { projectId: PID });
  const f = r.compliance.findings.find(function (x) { return /轮播/.test(x.reason); });
  assert(f, '轮播只有 2 张却未报');
  assert.strictEqual(f.risk_level, 'yellow');
});

testAsync('不伪造政策来源：只写规范名与「待核实」，不编条款号/链接', async function () {
  const r = await dispatch('cs.auditProject', { projectId: PID });
  r.compliance.findings.forEach(function (f) {
    assert(f.policy_source, '缺少规则依据');
    assert(/待核实/.test(f.policy_source), '规则状态必须标明待核实：' + f.policy_source);
    assert(!/https?:\/\//.test(f.policy_source), '不得编造官方链接');
  });
  const rules = await dispatch('cs.rules', {});
  assert(rules.rules.length >= 20, '规则库过少');
  rules.rules.forEach(function (x) { assert.strictEqual(x.status, '待核实'); });
});

/* ---------- 五、闸门与副作用 ---------- */
testAsync('红色问题阻断打包导出，但单项导出仍可用（便于修改）', async function () {
  const pkg = await dispatch('lg.export', { projectId: PID, kind: 'package' });
  assert.strictEqual(pkg.ok, false, '有红色问题却允许打包，闸门失效');
  assert.strictEqual(pkg.blocked, true);
  assert(/红色问题/.test(pkg.error));
  assert(pkg.blocking.length > 0, '阻断时应列出具体问题');
  const one = await dispatch('lg.export', { projectId: PID, kind: 'copy' });
  assert.strictEqual(one.ok, true, '单项导出不应被阻断：' + one.error);
});

testAsync('审核只读：不修改 Listing 文案、图片与 A+', async function () {
  const before = JSON.stringify({
    copies: store.load().listingGenCopies,
    images: store.load().listingGenImages,
    aplus: store.load().listingGenImagesAplus
  });
  await dispatch('cs.auditProject', { projectId: PID });
  const after = JSON.stringify({
    copies: store.load().listingGenCopies,
    images: store.load().listingGenImages,
    aplus: store.load().listingGenImagesAplus
  });
  assert.strictEqual(after, before, '审核改动了内容，违反只读约定');
});

testAsync('审核结果落库，历史可查（刷新后不丢）', async function () {
  const h = await dispatch('cs.history', { projectId: PID });
  assert.strictEqual(h.ok, true);
  assert(h.history.length >= 3, '多次审核应留历史，实际 ' + h.history.length);
  const rec = store.load().complianceAudits[0];
  assert(rec && rec.summary && rec.findings.length, '审核记录未落库');
  const flat = (store.load().listingGenAudits || []).find(function (x) { return x.projectId === PID; });
  assert(flat && flat.compliance, '步骤 07 刷新后应还能看到报告');
});

testAsync('干净内容不误报：只写事实的项目应通过自动检查', async function () {
  const clean = cs.audit({
    marketplace: 'US',
    fact: { name: 'Anker Power Bank 25000mAh', brand: 'Anker', specs: '容量=25000mAh；输出=27W；接口=USB-C；重量=480g' },
    copies: [{ site: 'US', contents: {
      title: 'Anker 25000mAh Portable Power Bank with USB-C', 
      bullets: ['25000mAh 大容量可为手机多次充电', '27W USB-C 输出', '兼容 iPhone 与 Android 设备'],
      description: 'Designed for travel and daily use.', searchTerms: 'power bank portable charger'
    } }],
    images: [
      { key: 'main', label: '主图', caption: '', textMode: 'visual', prompt: 'pure white background, product centered, 85% of frame', status: 'generated' },
      { key: 'selling', label: '核心卖点图', caption: '25000mAh 大容量', prompt: 'white background', status: 'generated' },
      { key: 'feature', label: '功能性能图', caption: '27W USB-C 输出', prompt: '', status: 'generated' },
      { key: 'compat', label: '兼容性图', caption: '兼容手机与平板', prompt: '', status: 'generated' },
      { key: 'scene', label: '场景图', caption: '出行随行', prompt: '', status: 'generated' },
      { key: 'size', label: '尺寸图', caption: '重量 480g', prompt: '', status: 'generated' },
      { key: 'package', label: '包装清单图', caption: '移动电源x1，USB-C线x1', prompt: '', status: 'generated' }
    ],
    aplus: { modules: [{ key: 'banner', label: '主图 Banner', title: '大容量，随行不断电', body: '25000mAh 可为手机多次充电', imageCaption: '25000mAh' }] }
  });
  assert.strictEqual(clean.summary.red_count, 0, '干净内容被误判：' +
    clean.findings.filter(function (f) { return f.risk_level === 'red'; }).map(function (f) { return f.reason; }).join(' | '));
  assert.strictEqual(clean.release_recommendation.can_proceed, true);
  assert(/不代表 Amazon 官方审核通过/.test(clean.summary.note), '必须保留自动审核的免责说明');
});

run().then(function () {
  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
});
