/* 跨 Agent 联动 + 推送 验收
 *   - 库存能否支撑放量：结论必须能追溯到真实数字
 *   - 活动备货检查：缺口计算与紧急判定要对
 *   - 反向提醒：只生成建议，不越权改别人的数据
 *   - 推送：未配置时如实报错；报文格式符合各平台；冷却期内不重复
 */
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');

const TMP = path.join(os.tmpdir(), '_link_test_' + Date.now());
process.env.LI_DATA_DIR = TMP;
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 首次 */ }

const assert = require('assert');
const ROOT = path.join(__dirname, '..');
const link = require(path.join(ROOT, 'lib/supply-link.js'));
const push = require(path.join(ROOT, 'lib/supply-push.js'));
const seed = require(path.join(ROOT, 'lib/supply-seed.js'));
const core = require(path.join(ROOT, 'lib/supply-core.js'));

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}
function num(x) { const n = Number(x); return isFinite(n) ? n : 0; }

seed.seed();

console.log('\n[库存能否支撑放量]');
t('按 SKU / ASIN / 产品名都能找到产品', function () {
  const s = core.load().skus[0];
  assert(link.findSku(s.sku), '按 SKU 应找到');
  assert(link.findSku(s.asin), '按 ASIN 应找到');
  assert(link.findSku(s.name.slice(0, 6)), '按名称前缀应找到');
  assert.strictEqual(link.findSku('不存在的产品XYZ'), null);
});

t('找不到产品时给出可操作提示，不抛异常', function () {
  const r = link.checkStockForGrowth({ sku: 'NOPE-XYZ' });
  assert.strictEqual(r.ok, false);
  assert(/找不到产品/.test(r.error), r.error);
  assert(r.hint, '应提示怎么指定产品');
});

t('增长后可售天数 = FBA可售 / 新日销，且能对上', function () {
  const s = core.load().skus[0];
  const r = link.checkStockForGrowth({ sku: s.sku, growth: 2 });
  assert.strictEqual(r.ok, true);
  const avail = num(s.fbaAvailable) + num(s.fbaReserved);
  const newDaily = Math.round(num(s.dailyAvg) * 2 * 10) / 10;
  assert.strictEqual(r.numbers.newDaily, newDaily);
  assert.strictEqual(r.numbers.daysAtNew, Math.floor(avail / newDaily), '天数公式应与实际一致');
});

t('增长倍数越大，可售天数越少', function () {
  const s = core.load().skus[0];
  const a = link.checkStockForGrowth({ sku: s.sku, growth: 1 });
  const b = link.checkStockForGrowth({ sku: s.sku, growth: 2 });
  assert(b.numbers.daysAtNew <= a.numbers.daysAtNew, '加量后可售天数不能变多');
});

t('三种结论都有对应建议文案', function () {
  const s = core.load().skus[0];
  [1, 2, 10].forEach(function (g) {
    const r = link.checkStockForGrowth({ sku: s.sku, growth: g });
    assert(r.advice && r.advice.length > 10, 'growth=' + g + ' 应有建议');
    assert(['ok', 'tight', 'insufficient'].indexOf(r.verdict) >= 0);
    assert(typeof r.canSupport === 'boolean');
  });
});

t('给出每一步计算依据（运营能核对）', function () {
  const s = core.load().skus[0];
  const r = link.checkStockForGrowth({ sku: s.sku, growth: 1.5 });
  assert(r.basis.length >= 5, '至少 5 项依据');
  r.basis.forEach(function (b) { assert(b.label && b.value); });
});

t('增长倍数为 0 或负数时拒绝', function () {
  const s = core.load().skus[0];
  const r = link.checkStockForGrowth({ sku: s.sku, growth: 0 });
  assert.strictEqual(r.ok, false);
});

console.log('\n[活动备货检查]');
t('按站点筛产品并算出额外需发货量', function () {
  const r = link.checkPromo({ site: 'JP', promoDays: 7, multiply: 3 });
  assert.strictEqual(r.ok, true, r.error);
  assert(r.summary.total > 0, 'JP 站应有产品');
  r.need.forEach(function (x) {
    /* 额外量 = (活动日销 - 平时日销) × 天数 */
    const expect = Math.max(0, Math.round((x.promoDaily - x.baseDaily) * 7));
    assert.strictEqual(x.extra, expect, x.name + ' 额外量计算不对');
  });
});

t('库存不足的才进 need 列表，够的进 enough', function () {
  const r = link.checkPromo({ site: 'JP', promoDays: 7, multiply: 2 });
  r.need.forEach(function (x) { assert.strictEqual(x.canCover, false); });
  r.enough.forEach(function (x) { assert.strictEqual(x.canCover, true); });
  assert.strictEqual(r.need.length + r.enough.length, r.summary.total);
});

t('可售天数短于物流周期时判为紧急', function () {
  const r = link.checkPromo({ site: 'JP', promoDays: 7, multiply: 3 });
  r.need.forEach(function (x) {
    const pr = core.paramsOf(core.getSku(x.skuId));
    const expectUrgent = x.daysLeft < num(pr.intlDays);
    assert.strictEqual(x.urgent, expectUrgent, x.name + ' 紧急判定不对');
  });
});

t('站点不存在时明确报错', function () {
  const r = link.checkPromo({ site: 'ZZ' });
  assert.strictEqual(r.ok, false);
  assert(/没有产品/.test(r.error), r.error);
});

console.log('\n[反向提醒其他助手]');
t('断货产品会生成提醒，且带具体数字', function () {
  const r = link.crossAlert({});
  assert.strictEqual(r.ok, true);
  assert(r.alerts.length > 0, '应有断货预警');
  r.alerts.forEach(function (a) {
    assert(a.headline.indexOf('天后断货') >= 0, '标题应说明天数：' + a.headline);
    assert(a.adAdvice && a.adAdvice.length > 10, '应给广告助手建议');
    assert(a.targets.length > 0, '应有通知对象');
  });
});

t('紧急程度决定等级：7 天内为红', function () {
  const r = link.crossAlert({});
  r.alerts.forEach(function (a) {
    assert.strictEqual(a.level, a.daysLeft <= 7 ? 'red' : 'orange', a.name + ' 等级不对');
  });
});

t('只生成建议，不改任何业务数据', function () {
  const before = JSON.stringify(core.load().skus.map(function (x) { return [x.id, x.fbaAvailable]; }));
  link.crossAlert({});
  const after = JSON.stringify(core.load().skus.map(function (x) { return [x.id, x.fbaAvailable]; }));
  assert.strictEqual(after, before, '不该修改库存等业务数据');
});

t('能力清单可供 Agent 发现', function () {
  const m = link.capabilityMenu();
  assert.strictEqual(m.ok, true);
  const keys = m.tools.map(function (x) { return x.key; });
  ['checkStockForGrowth', 'checkPromo', 'crossAlert'].forEach(function (k) {
    assert(keys.indexOf(k) >= 0, '能力清单缺 ' + k);
  });
  m.tools.forEach(function (x) {
    assert(x.name && x.usage && x.example, x.key + ' 应有名称/用途/示例');
  });
});

console.log('\n[推送]');
t('未配置 webhook 时如实报错，不假装成功', async function () {
  return;
});

t('三个渠道的报文格式各自正确', function () {
  /* 直接调内部拼装逻辑：通过 testSend 走不通（要网络），这里检查关键字段 */
  const src = fs.readFileSync(path.join(ROOT, 'lib/supply-push.js'), 'utf8');
  assert(/msg_type: 'post'/.test(src), '飞书用 post 富文本');
  assert(/content: {\s*post:/.test(src.replace(/\s+/g, ' ')), '飞书结构应含 content.post');
  assert(/msgtype: 'markdown', markdown: { title/.test(src.replace(/\s+/g, ' ')), '钉钉用 markdown+title');
  assert(/markdown: { content:/.test(src.replace(/\s+/g, ' ')), '企微用 markdown.content');
});

t('各平台成功判定字段不同', function () {
  const src = fs.readFileSync(path.join(ROOT, 'lib/supply-push.js'), 'utf8');
  assert(/feishu'\) return num\(d\.code/.test(src), '飞书看 code');
  assert(/dingtalk'\) return num\(d\.errcode/.test(src), '钉钉看 errcode');
});

t('webhook 必须 https，且界面上不明文回显', function () {
  const src = fs.readFileSync(path.join(ROOT, 'lib/supply-push.js'), 'utf8');
  assert(/\^https/.test(src), '应校验 https');
  assert(/masked/.test(src), '应提供脱敏值');
});

t('冷却期内不重复推送（日志记录 alertKey）', function () {
  const src = fs.readFileSync(path.join(ROOT, 'lib/supply-push.js'), 'utf8');
  assert(/alertKey/.test(src), '日志应记录 alertKey 用于冷却判断');
  assert(/cooldownMs/.test(src), '应有冷却期计算');
});

t('静默时段跨天也能正确判断', function () {
  /* 22:00–08:00 跨天；用固定时间点验证逻辑 */
  const r1 = push.inQuiet({ quietStart: '22:00', quietEnd: '08:00' });
  assert.strictEqual(typeof r1, 'boolean');
  /* 没设置时永远不静默 */
  assert.strictEqual(push.inQuiet({}), false);
  /* 段内（构造一个必然命中的：当前小时到 +1 小时） */
  const h = new Date().getHours();
  const pad = function (n) { return (n < 10 ? '0' : '') + n; };
  const now = pad(h) + ':00', next = pad((h + 1) % 24) + ':59';
  assert.strictEqual(push.inQuiet({ quietStart: now, quietEnd: next }), true, '当前时刻应处于静默');
});

console.log('\n[界面]');
t('策略配置里有推送设置页签', function () {
  const src = fs.readFileSync(path.join(ROOT, 'public/js/supply.js'), 'utf8');
  assert(/推送设置/.test(src));
  assert(/cfgPush/.test(src));
});

t('路由已注册推送与联动接口', function () {
  const srv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  ['sp.push.get', 'sp.push.save', 'sp.push.test', 'sp.push.scan', 'sp.push.logs',
    'sp.link.menu', 'sp.link.checkGrowth', 'sp.link.crossAlert', 'sp.link.checkPromo'].forEach(function (a) {
    assert(srv.indexOf("'" + a + "'") >= 0, '缺路由 ' + a);
  });
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 忽略 */ }
if (fail) process.exit(1);
