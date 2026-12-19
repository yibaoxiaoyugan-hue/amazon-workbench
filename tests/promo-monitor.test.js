/* 新品推广节奏监控 · 验收
 *
 * 重点验证需求里最容易做错的四条：
 *  1) 周期结束 ≠ 任务完成 —— D15 时 D14 的任务必须逾期
 *  2) 回本两个口径不混用，且未录成本不能算「已回本」
 *  3) 达成率只按已录入的实际值算，没录就显示 null（不编造 0%）
 *  4) 推广状态不因历史任务未勾就误报风险
 */
'use strict';
process.env.LI_DATA_DIR = require('path').join(require('os').tmpdir(), '_pm_test_' + Date.now());
try { require('fs').rmSync(process.env.LI_DATA_DIR, { recursive: true, force: true }); } catch (e) { /* 首次 */ }

const assert = require('assert');
const path = require('path');
const fs = require('fs');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}

const PM = require(path.join(ROOT, 'lib/promo-monitor.js'));
const PA = require(path.join(ROOT, 'lib/promo-admin.js'));

function daysAgo(n) { return new Date(Date.now() - n * 86400000).toISOString().slice(0, 10); }

(async function () {
  console.log('\n[周期模板] 90 天六阶段');
  await t('六个周期与原需求一致', function () {
    const names = PM.DEFAULT_CYCLES.map(function (c) { return c.name; });
    assert.deepStrictEqual(names, ['正式上市', '流量探索期', '数据筛选期', '推广优化期', '经营复盘期', '回本评估期']);
    const ranges = PM.DEFAULT_CYCLES.map(function (c) { return c.start + '-' + c.end; });
    assert.deepStrictEqual(ranges, ['0-0', '1-7', '8-14', '15-30', '31-60', '61-90']);
  });

  await t('每个周期都有目标、预算、任务', function () {
    PM.DEFAULT_CYCLES.forEach(function (c) {
      assert(c.goals.length > 0, c.name + ' 缺目标');
      assert(c.tasks.length > 0, c.name + ' 缺任务');
      assert(c.budget > 0, c.name + ' 缺预算');
      assert(c.focus, c.name + ' 缺关注点');
    });
  });

  console.log('\n[天档] 上市天数按 Dn 记');
  await t('上市当天是 D1', function () {
    assert.strictEqual(PM.dayIndex(daysAgo(0)), 1);
  });
  await t('第 15 天是 D15', function () {
    assert.strictEqual(PM.dayIndex(daysAgo(14)), 15);
  });

  console.log('\n[核心] 周期结束 ≠ 任务完成');
  let pid = '';
  await t('上市 D15，D14 及之前的未完成任务全部逾期', function () {
    const r = PA.create({ name: 'Mini 无线领夹麦克风', site: 'US', launchDate: daysAgo(14), owner: '运营A' });
    assert.strictEqual(r.ok, true, r.error);
    pid = r.product.id;
    const v = PM.listView(PM.byId(pid));
    assert.strictEqual(v.dayIndex, 15);
    assert.strictEqual(v.cycleName, '推广优化期', '当前应是推广优化期 D15–D30');

    const d14 = v.tasks.filter(function (x) { return x.cycleKey === 'd8_14'; });
    assert(d14.length > 0);
    assert(d14.every(function (x) { return x.state === 'overdue'; }), 'D8–D14 的任务应全部逾期');
    assert.strictEqual(d14[0].overdueDays, 1, 'D14 的任务在 D15 应是逾期 1 天');

    /* 当前周期（D15–D30）的任务不应算逾期 */
    const cur = v.tasks.filter(function (x) { return x.cycleKey === 'd15_30'; });
    assert(cur.every(function (x) { return x.state === 'pending'; }), '当前周期任务不应标逾期');
  });

  await t('完成任务后不再算逾期', function () {
    const v = PM.listView(PM.byId(pid));
    const task = v.tasks.find(function (x) { return x.state === 'overdue'; });
    PA.setTask({ id: pid, cycleKey: task.cycleKey, taskKey: task.key, status: 'done' });
    const after = PM.listView(PM.byId(pid)).tasks.find(function (x) { return x.key === task.key; });
    assert.strictEqual(after.state, 'done');
  });

  console.log('\n[达成率] 只按已录实际算');
  await t('没录实际 → 达成率为 null，不是 0', function () {
    const a = PM.achieve(PM.byId(pid));
    assert.strictEqual(a.ratedCount, 0);
    assert.strictEqual(a.achieveRate, null, '没数据时应为 null，不能是 0');
  });

  await t('录入实际后按目标算达成率', function () {
    PA.setActual({ id: pid, cycleKey: 'd15_30', values: { sales: 150, acos: 0.25, rank: 12, cvr: 0.12 } });
    const a = PM.achieve(PM.byId(pid));
    assert.strictEqual(a.ratedCount, 4);
    /* 逐项验算：销量 150/300=50% ✗；ACOS 0.25/0.25=100% ✓；
       排名 12 vs 目标 10（越小越好）→ 10/12=83.3% ✗；CVR 0.12/0.12=100% ✓
       命中 2/4 = 50% */
    assert.strictEqual(a.hitCount, 2, '应命中 2 项（ACOS、CVR），实际 ' + a.hitCount);
    assert.strictEqual(a.achieveRate, 50);
  });

  await t('排名类指标越小越好', function () {
    const a = PM.achieve(PM.byId(pid));
    const rank = a.rows.find(function (r) { return r.key === 'rank'; });
    assert(rank.rate > 0 && rank.rate < 100, '排名 12 vs 目标 10 应小于 100%，实际 ' + rank.rate);
  });

  console.log('\n[回本] 两个口径不能混');
  await t('未录成本时不能说「已回本」', function () {
    const pb = PM.payback(PM.byId(pid));
    assert.strictEqual(pb.biz.noData, true, '未录前期投入应标记 noData');
    assert.strictEqual(pb.biz.done, false, '未录成本不能算已回本');
    assert.strictEqual(pb.headline.label, '未录成本');
  });

  await t('经营口径：贡献利润 / 前期投入', function () {
    PA.setCost({ id: pid, upfrontInvest: 30000, contribProfit: 21500, dailyProfit: 340 });
    const pb = PM.payback(PM.byId(pid));
    assert.strictEqual(pb.biz.rate, 71.7, '21500/30000 应为 71.7%');
    assert.strictEqual(pb.biz.left, 8500);
    assert.strictEqual(pb.biz.days, 25, '8500/340 应约 25 天');
    assert.strictEqual(pb.biz.done, false);
  });

  await t('现金口径独立计算，含库存占款', function () {
    PA.setCost({ id: pid, purchasePay: 28000, promoPay: 9000, logisticsPay: 4000, stockHolding: 12000, cashReceived: 33000 });
    const pb = PM.payback(PM.byId(pid));
    assert.strictEqual(pb.cash.out, 53000, '28000+9000+4000+12000 = 53000');
    assert.strictEqual(pb.cash.in, 33000);
    assert.strictEqual(pb.cash.rate, 62.3, '33000/53000 应为 62.3%');
    assert.strictEqual(pb.cash.left, 20000);
    /* 关键：现金回本比经营回本慢 —— 这正是需求要区分两者的原因 */
    assert(pb.cash.days > pb.biz.days, '现金回本应晚于经营回本');
  });

  await t('成本覆盖后标记已回本', function () {
    PA.setCost({ id: pid, contribProfit: 35000 });
    const pb = PM.payback(PM.byId(pid));
    assert.strictEqual(pb.biz.done, true);
    assert.strictEqual(pb.biz.days, 0);
  });

  console.log('\n[预警] 不误报');
  await t('未录数据不因任务逾期就报高风险', function () {
    const r = PA.create({ name: '新上架测试款', site: 'JP', launchDate: daysAgo(2) });
    const v = PM.listView(PM.byId(r.product.id));
    assert.strictEqual(v.state, 'normal', '没录数据不该判风险，实际 ' + v.state);
  });

  await t('销量严重不达标 → 预警', function () {
    PA.setActual({ id: pid, cycleKey: 'd15_30', values: { sales: 30 } });
    const rs = PM.risks(PM.byId(pid));
    assert(rs.some(function (x) { return x.kind === 'sales'; }), '应提示销量不达标');
  });

  await t('历史逾期不刷屏（只看当前与上一周期）', function () {
    const v = PM.listView(PM.byId(pid));
    const checked = PM.overdueTasks(PM.byId(pid));
    assert(checked.length <= v.tasks.filter(function (x) { return x.state === 'overdue'; }).length,
      '需处理逾期应少于等于全部逾期');
    assert(checked.every(function (x) { return x.cycleKey === 'd15_30' || x.cycleKey === 'd8_14'; }),
      '只应统计当前与上一周期');
  });

  console.log('\n[操作记录] 记录目的与观察期，不自动归因');
  await t('添加操作记录带目的与观察周期', function () {
    const r = PA.addOp({ id: pid, title: '核心关键词竞价调整', kind: 'bid',
      before: '$0.80', after: '$1.00', purpose: '提高核心词曝光', watchDays: 3 });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.op.reviewState, 'pending', '新记录应为待复盘');
    assert.strictEqual(r.op.watchDays, 3);
    assert(r.op.purpose, '应记录操作目的');
  });

  await t('复盘结论由人填写，系统不自动判定有效', function () {
    const op = PM.byId(pid).ops[0];
    PA.reviewOp({ id: pid, opId: op.id, state: 'observed', note: '排名改善但同期有优惠券，无法单独归因' });
    const after = PM.byId(pid).ops[0];
    assert.strictEqual(after.reviewState, 'observed');
    assert(/无法单独归因/.test(after.reviewNote));
  });

  console.log('\n[复盘与筛选]');
  await t('阶段复盘可归档', function () {
    const r = PA.addReview({ id: pid, cycleKey: 'd15_30', cycleName: '推广优化期',
      goals: '销量 300', actual: '销量 150', gap: '差 150', next: '加大核心词投放' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(PM.detailView(PM.byId(pid)).reviews.length, 1);
  });

  await t('按站点筛选', function () {
    PA.create({ name: '德站测试', site: 'DE', launchDate: daysAgo(1) });
    const de = PM.all().map(PM.listView).filter(function (x) { return x.site === 'DE'; });
    assert(de.length >= 1);
  });

  console.log('\n[详情] 七个页签数据齐');
  await t('detailView 返回 7 个模块数据', function () {
    const d = PM.detailView(PM.byId(pid));
    ['overview', 'plan', 'keywords', 'ads', 'payback', 'ops', 'reviews'].forEach(function (k) {
      assert(d[k] !== undefined, '缺 ' + k);
    });
    assert.strictEqual(d.plan.cycles.length, 6, '推广计划应有 6 个周期');
    assert(d.overview.goals.length > 0, '总览应有目标');
  });

  console.log('\n[界面] 列表与详情渲染');
  await t('视图渲染出关键内容', async function () {
    function mkEl() {
      return { innerHTML: '', value: '', dataset: {}, style: {},
        classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {},
        querySelectorAll() { return []; }, querySelector() { return null; },
        appendChild() {}, click() {} };
    }
    const els = {};
    ['view-root', 'modal-root', 'toast-root', 'view-title', 'btn-notify', 'sidebar'].forEach(function (k) { els[k] = mkEl(); });
    const document = { readyState: 'complete', getElementById: function (a) { return els[a] || null; },
      querySelectorAll() { return []; }, querySelector() { return null; },
      addEventListener() {}, createElement: mkEl, body: { appendChild() {} } };
    const sb = { window: null, document: document, console: console,
      setTimeout: setTimeout, clearTimeout: clearTimeout, setInterval: setInterval, clearInterval: clearInterval,
      URL: URL, URLSearchParams: URLSearchParams, Date: Date, Math: Math, JSON: JSON, Object: Object,
      Array: Array, String: String, Number: Number, Promise: Promise,
      localStorage: { getItem() { return null; }, setItem() {} },
      location: { hash: '' }, addEventListener() {} };
    sb.window = sb; sb.globalThis = sb;
    vm.createContext(sb);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/js/core.js'), 'utf8'), sb, { filename: 'core.js' });
    sb.window.App.view = 'promo';
    sb.window.App.call = async function (a, p) {
      if (a === 'promo.list') {
        const rows = PM.all().map(PM.listView);
        return { ok: true, products: rows,
          summary: { total: rows.length, normal: rows.filter(function (x) { return x.state === 'normal'; }).length,
            low: 0, risk: 0, overdue: 0 },
          filters: { sites: [], shops: [], owners: [] }, note: '' };
      }
      if (a === 'promo.detail') {
        const x = PM.byId(p.id);
        return x ? { ok: true, product: PM.detailView(x) } : { ok: false, error: '不存在' };
      }
      return { ok: true };
    };
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/js/promo-monitor.js'), 'utf8'), sb, { filename: 'promo-monitor.js' });
    sb.window.PromoMonitor.bind();

    await sb.window.Views.actions.pm['pm.refresh']();
    const listHtml = sb.window.Views['promo']();
    assert(/新品推广节奏监控/.test(listHtml), '缺标题');
    assert(/添加推广产品/.test(listHtml), '缺添加按钮');
    assert(/正式上市/.test(listHtml) && /回本评估期/.test(listHtml), '缺周期列');
    assert(/达成率/.test(listHtml) && /回本/.test(listHtml), '缺达成率/回本列');

    await sb.window.PromoMonitor.open(pid);
    const dHtml = sb.window.Views['promo']();
    ['推广总览', '推广计划', '关键词追踪', '广告表现', '回本核算', '操作记录', '复盘与成果']
      .forEach(function (x) { assert(dHtml.indexOf(x) >= 0, '缺页签 ' + x); });
    assert(/D15/.test(dHtml), '详情应显示当前 Dn');
  });

  console.log('\n[入口] 导航与脚本');
  await t('导航有新品推广监控并挂载脚本', function () {
    const nav = fs.readFileSync(path.join(ROOT, 'public/js/nav.js'), 'utf8');
    assert(/新品推广监控/.test(nav), '导航缺新品推广监控');
    const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
    assert(/promo-monitor\.js/.test(html), '未引入 promo-monitor.js');
    assert(!/__autotoken/.test(html), '调试脚本应已清理');
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exit(1);
})().catch(function (e) {
  console.error('  ✗ 测试异常：' + e.message);
  process.exit(1);
});
