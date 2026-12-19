/* Listing 第08步 / 可视化工作流 / A+ 出图 / 合规拦截 逻辑测试 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'lgv8-'));
process.env.LI_DATA_DIR = TMP;

const gen = require('../lib/listing-gen');
const auto = require('../lib/listing-autorun');
const store = require('../lib/store');

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; }
}

(async function run() {
  console.log('\n[Listing 可视化与第08步]');

  await test('阶段包含第08步完整预览与第09步完稿', function () {
    const keys = gen.STAGES.map(function (x) { return x.key; });
    assert.deepStrictEqual(keys.slice(-3), ['audit', 'preview', 'final']);
    assert.strictEqual(gen.STAGES[7].label, '完整预览');
    assert.strictEqual(gen.STAGES[8].label, 'Listing 完稿');
  });

  await test('合规未审核时禁止从STEP07进入预览', function () {
    const p = gen.createProject({ name: '拦截测试' }).project;
    const r = gen.confirmStage({ id: p.id, stage: 'audit' });
    assert.strictEqual(r.ok, false, '未审核应被拦在 STEP07');
    assert(/合规审核/.test(r.error));
  });

  await test('红色危险点未清零时禁止进入预览', function () {
    const p = gen.createProject({ name: '红线测试' }).project;
    const s = store.load();
    s.complianceAudits = [{ id: 'ca1', projectId: p.id, at: new Date().toISOString(),
      summary: { status: 'blocked', red_count: 2, yellow_count: 0 },
      findings: [ { risk_level: 'red', location: '标题', reason: '促销词' },
        { risk_level: 'red', location: '五点', reason: '联系方式' } ] }];
    store.save(s);
    const r = gen.confirmStage({ id: p.id, stage: 'audit' });
    assert.strictEqual(r.ok, false);
    assert(/红色危险点/.test(r.error));
  });

  await test('红色清零后允许从STEP07进入预览', function () {
    const p = gen.createProject({ name: '放行测试' }).project;
    const s = store.load();
    s.complianceAudits = [{ id: 'ca2', projectId: p.id, at: new Date().toISOString(),
      summary: { status: 'passed_auto_check', red_count: 0, yellow_count: 0 }, findings: [] }];
    store.save(s);
    const r = gen.confirmStage({ id: p.id, stage: 'audit' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.project.stage, 'preview');
  });

  await test('一键生成导出叫停接口', function () {
    assert.strictEqual(typeof auto.requestStop, 'function');
    const r = auto.requestStop('not-exist-run');
    assert.strictEqual(r.ok, false);
  });

  await test('A+ 出图接口已导出（真调图片模型，未配置时返回明确错误）', async function () {
    assert.strictEqual(typeof gen.generateAplusImage, 'function');
    assert.strictEqual(typeof gen.generateAplusAll, 'function');
    const p = gen.createProject({ name: 'A+出图测试' }).project;
    const r = await gen.generateAplusImage({ projectId: p.id, index: 0 });
    assert.strictEqual(r.ok, false);
    assert(/A\+ 策划|图片模型/.test(r.error));
  });

  await test('合规自动修正接口已导出', function () {
    assert.strictEqual(typeof gen.autoFixAudit, 'function');
  });

  console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项\n');
  process.exit(fail ? 1 : 0);
})();
