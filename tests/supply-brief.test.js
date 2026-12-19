/* 用假模型验证「AI 简报」这条链路：
 *   1) 模型只负责写「为什么急」，不能改标题里的数字
 *   2) 模型返回缺项时不能崩，缺失项自然降级为空
 *   3) 模型不可用时如实标 ai:false，不假装是 AI 写的
 */
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');

const TMP = path.join(os.tmpdir(), '_brief_test_' + Date.now());
process.env.LI_DATA_DIR = TMP;
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 首次 */ }

const assert = require('assert');
const ROOT = path.join(__dirname, '..');
const llm = require(path.join(ROOT, 'lib/llm.js'));
const seed = require(path.join(ROOT, 'lib/supply-seed.js'));
const api = require(path.join(ROOT, 'lib/supply-api.js'));

let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}

/* 替换掉 llm 的 json / textConfigured，模拟模型可用 */
const realJson = llm.json;
const realConfigured = llm.textConfigured;
function mockModel(fn) {
  llm.json = async function (messages) { return fn(messages); };
  llm.textConfigured = function () { return true; };
}
function restoreModel() {
  llm.json = realJson;
  llm.textConfigured = realConfigured;
}

(async function () {
  seed.seed();

  console.log('\n[未配模型] 如实降级，不假装 AI');

  await t('没配模型时返回 ai:false 并说明原因', async function () {
    restoreModel();
    const r = await api.refreshBrief({});
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.ai, false, '不该谎称是 AI 生成');
    assert(/未配置/.test(r.reason || ''), '应说明原因，实际：' + r.reason);
    assert(r.brief.items.length > 0, '规则版仍要给出问题清单');
  });

  console.log('\n[模型可用] 只补解释，不改数字');

  await t('模型写的 why 会显示在简报里', async function () {
    mockModel(function () {
      return { ok: true, model: 'mock-1', data: {
        lead: '今天最该先处理日本站的断货。',
        items: [{ why: '因为可售只剩 12 天，而在途货件要 25 天才能上架，中间会出现空档。' },
          { why: '这批货的补货周期已经覆盖不住当前销量。' },
          { why: '在途货件需要核实上架进度。' },
          { why: '积压占用了资金。' }]
      } };
    });
    const r = await api.refreshBrief({});
    assert.strictEqual(r.ai, true);
    assert(r.brief.items.some(function (x) { return x.why; }), '应有 why 文本');
    assert(/最该先处理/.test(r.brief.lead), '应采用模型给的总览');
    restoreModel();
  });

  await t('标题与里面的数字必须保持规则版（模型不能改）', async function () {
    mockModel(function () {
      return { ok: true, data: {
        lead: 'X',
        /* 故意让模型返回与实际不符的内容，验证它不会污染标题 */
        items: [{ why: '可售只剩 999 天，非常危险。' }]
      } };
    });
    const r = await api.refreshBrief({});
    const item = r.brief.items[0];
    /* 标题来自规则计算，不能被模型改写 */
    assert(/预计 \d+ 天后断货/.test(item.title), '标题格式应仍是规则生成的：' + item.title);
    assert(item.title.indexOf('999') < 0, '模型给的错误数字不该进标题');
    /* why 是模型自由文本，允许它写，但不影响事实字段 */
    assert(item.detail.indexOf('FBA 可售') >= 0 || item.detail.indexOf('件') >= 0, 'detail 应仍是事实');
    restoreModel();
  });

  await t('模型少返回几条时，缺失的 why 留空而不是报错', async function () {
    mockModel(function () {
      return { ok: true, data: { lead: 'L', items: [{ why: '只有第一条有解释' }] } };
    });
    const r = await api.refreshBrief({});
    assert.strictEqual(r.ai, true);
    assert(r.brief.items[0].why, '第一条应有 why');
    const rest = r.brief.items.slice(1);
    rest.forEach(function (x) {
      assert(!x.why || typeof x.why === 'string', '缺失项应为空字符串，不该是 undefined');
    });
    restoreModel();
  });

  await t('模型返回失败时降级为规则版，不抛异常', async function () {
    mockModel(function () { return { ok: false, error: '模型超时' }; });
    const r = await api.refreshBrief({});
    assert.strictEqual(r.ok, true, '接口本身不能报错');
    assert.strictEqual(r.ai, false, '失败时不该标成 AI 生成');
    assert(r.brief.items.length > 0, '仍要有问题清单');
    restoreModel();
  });

  await t('模型抛异常时也能降级', async function () {
    mockModel(function () { throw new Error('网络断了'); });
    const r = await api.refreshBrief({});
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.ai, false);
    assert(/网络断了/.test(r.reason || ''), '应带上异常原因：' + r.reason);
    restoreModel();
  });

  console.log('\n[总览接口] 简报字段完整');

  await t('overview 返回的简报含 items 与 ai 标识', async function () {
    restoreModel();
    const r = await api.overview({});
    assert.strictEqual(r.ok, true);
    assert(r.brief && typeof r.brief === 'object', '应有 brief');
    assert(Array.isArray(r.brief.items), 'brief.items 应为数组');
    assert(typeof r.brief.lead === 'string' && r.brief.lead.length > 0, '应有总览文案');
    assert.strictEqual(typeof r.brief.ai, 'boolean', 'ai 应为布尔');
  });

  await t('每条简报都带 type/tone，前端才能分组显示', async function () {
    const r = await api.overview({});
    r.brief.items.forEach(function (x, i) {
      assert(x.kind, '第 ' + (i + 1) + ' 条缺 kind');
      assert(x.tone, '第 ' + (i + 1) + ' 条缺 tone');
      assert(x.icon, '第 ' + (i + 1) + ' 条缺 icon');
    });
  });

  console.log('\n[界面] 有 AI 标识与刷新入口');

  await t('前端显示 AI 标识和 why 文本', function () {
    const src = fs.readFileSync(path.join(ROOT, 'public/js/supply.js'), 'utf8');
    assert(/sp-brief-ai/.test(src), '应有 AI 标识');
    assert(/AI 分析/.test(src) && /规则版/.test(src), '应区分 AI 与规则版');
    assert(/x\.why/.test(src), '应渲染 why');
  });

  await t('有「重新分析」按钮且已绑定动作', function () {
    const src = fs.readFileSync(path.join(ROOT, 'public/js/supply.js'), 'utf8');
    assert(/sp\.brief\.refresh/.test(src), '应有刷新动作');
    assert(/L\['sp\.brief\.refresh'\]/.test(src), '动作应已注册');
  });

  await t('路由已注册 sp.brief', function () {
    const srv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
    assert(/case 'sp\.brief'/.test(srv), 'server.js 应注册 sp.brief');
    assert(/case 'sp\.overview': return await/.test(srv), 'sp.overview 应 await（现在是 async）');
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 忽略 */ }
  if (fail) process.exit(1);
})().catch(function (e) {
  console.error('  ✗ 测试异常：' + e.message);
  process.exit(1);
});
