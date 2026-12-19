/* 阶段八验收：定时任务 + 推送全链路
 *
 * 重点验证「真跑、真记录、真报错」，不验证界面好看。
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}

const auto = require(path.join(ROOT, 'lib', 'automation.js'));

(async function () {
  console.log('\n[阶段八] 定时任务引擎');
  await t('三种任务类型齐备', function () {
    const ids = auto.KINDS.map(function (k) { return k.id; });
    ['report', 'agentAsk', 'collect'].forEach(function (k) { assert(ids.indexOf(k) >= 0, '缺类型 ' + k); });
  });

  await t('创建任务返回下次执行时间', function () {
    const r = auto.create({ name: '每日竞品检查', kind: 'report', agentKey: 'competitor-monitor',
      schedule: { freq: 'daily', hour: 9, minute: 30 } });
    assert(r.ok, r.error);
    assert(/09:30/.test(r.task.nextRunText), '下次执行应含 09:30，实际 ' + r.task.nextRunText);
    auto.remove(r.task.id);
  });

  await t('消耗积分的任务默认不开启（不擅自花钱）', function () {
    const r = auto.create({ name: '自动巡检', kind: 'collect', schedule: { freq: 'daily', hour: 8, minute: 0 } });
    assert(r.ok);
    assert.strictEqual(r.task.enabled, false, 'collect 类型默认必须关闭');
    auto.remove(r.task.id);
  });

  await t('非法时间被拒绝', function () {
    assert.strictEqual(auto.create({ name: 'x', kind: 'report', schedule: { hour: 25 } }).ok, false);
    assert.strictEqual(auto.create({ name: 'y', kind: 'report', schedule: { minute: 99 } }).ok, false);
  });

  await t('Agent 分析类型必须填问题', function () {
    const r = auto.create({ name: '空问题', kind: 'agentAsk', agentKey: 'monitor' });
    assert.strictEqual(r.ok, false);
    assert(/问题/.test(r.error));
  });

  await t('isDue 到点后宽限期内可补跑，超时/未到点不跑，且同一天不重复', function () {
    const task = { enabled: true, schedule: { freq: 'daily', hour: 9, minute: 0 }, runs: [] };
    const early = new Date(2026, 11, 14, 8, 59, 0);
    const hit = new Date(2026, 11, 14, 9, 0, 0);
    const late = new Date(2026, 11, 14, 9, 1, 0);
    const tooLate = new Date(2026, 11, 14, 10, 0, 0);
    assert.strictEqual(auto.isDue(task, early), false, '8:59 不应触发');
    assert.strictEqual(auto.isDue(task, hit), true, '9:00 应触发');
    assert.strictEqual(auto.isDue(task, late), true, '9:01 漏拍后应在宽限内补跑');
    assert.strictEqual(auto.isDue(task, tooLate), false, '超过宽限（30 分钟）不再补跑');
    /* 已跑过的不再跑（用本地日，避免 UTC 日期与时区错位） */
    const dayStr = hit.getFullYear() + '-' + (hit.getMonth() + 1) + '-' + hit.getDate();
    const done = { enabled: true, schedule: task.schedule,
      runs: [{ day: dayStr, slot: 'auto' }] };
    assert.strictEqual(auto.isDue(done, hit), false, '同一天不应重复执行');
  });

  await t('停用的任务不会触发', function () {
    const task = { enabled: false, schedule: { freq: 'daily', hour: 9, minute: 0 }, runs: [] };
    assert.strictEqual(auto.isDue(task, new Date(2026, 11, 14, 9, 0, 0)), false);
  });

  await t('工作日任务跳过周末', function () {
    const task = { enabled: true, schedule: { freq: 'weekday', hour: 9, minute: 0 }, runs: [] };
    /* 2026-12-13 是周日 */
    const sunday = new Date(2026, 11, 13, 9, 0, 0);
    assert.strictEqual(sunday.getDay(), 0, '前提：这天是周日');
    assert.strictEqual(auto.isDue(task, sunday), false, '周日不应触发');
    /* 2026-12-14 是周一 */
    assert.strictEqual(auto.isDue(task, new Date(2026, 11, 14, 9, 0, 0)), true, '周一应触发');
  });

  console.log('\n[阶段八] 真实执行与记录');
  await t('执行失败会如实记录原因（不假装成功）', async function () {
    const r = auto.create({ name: '未配渠道日报', kind: 'report', agentKey: 'monitor',
      schedule: { freq: 'daily', hour: 9, minute: 0 } });
    const run = await auto.runOnce(r.task.id, 'manual');
    assert(run.run, '应有执行记录');
    assert.strictEqual(run.run.ok, false, '没配渠道必须算失败');
    assert(run.run.error, '必须写明失败原因');
    assert(/汇报配置|推送|渠道/.test(run.run.error), '原因应可读，实际：' + run.run.error);
    auto.remove(r.task.id);
  });

  await t('执行记录被持久化，可查历史', async function () {
    const r = auto.create({ name: '记录测试', kind: 'report', agentKey: 'inventory',
      schedule: { freq: 'daily', hour: 9, minute: 0 } });
    await auto.runOnce(r.task.id, 'manual');
    const h = auto.history(r.task.id, 10);
    assert(h.ok);
    assert(h.runs.length >= 1, '应有记录');
    assert(h.runs[0].at, '记录应带时间');
    assert(typeof h.runs[0].ok === 'boolean');
    auto.remove(r.task.id);
  });

  await t('任务列表带下次执行提示与上次结果', function () {
    const r = auto.create({ name: '列表测试', kind: 'report', agentKey: 'listing',
      schedule: { freq: 'daily', hour: 15, minute: 0 } });
    const l = auto.list();
    const row = l.tasks.find(function (x) { return x.id === r.task.id; });
    assert(row, '列表应包含新任务');
    assert(row.nextRunText, '应带下次执行文本');
    auto.remove(r.task.id);
  });

  await t('启停可真实切换', function () {
    const r = auto.create({ name: '启停测试', kind: 'report', schedule: { freq: 'daily', hour: 9, minute: 0 } });
    assert.strictEqual(r.task.enabled, true);
    const u = auto.update({ id: r.task.id, enabled: false });
    assert(u.ok);
    assert.strictEqual(u.task.enabled, false);
    assert(/停用/.test(auto.nextRun(u.task)), '停用后不应再有下次执行');
    auto.remove(r.task.id);
  });

  await t('删除后查不到', function () {
    const r = auto.create({ name: '删我', kind: 'report', schedule: { freq: 'daily', hour: 9, minute: 0 } });
    assert(auto.remove(r.task.id).ok);
    assert.strictEqual(auto.history(r.task.id).ok, false);
  });

  await t('runDue 只跑到点任务', async function () {
    const at = new Date(2026, 11, 14, 7, 7, 0);
    const r1 = auto.create({ name: '到点', kind: 'report', agentKey: 'monitor',
      schedule: { freq: 'daily', hour: 7, minute: 7 } });
    const r2 = auto.create({ name: '不到点', kind: 'report', agentKey: 'monitor',
      schedule: { freq: 'daily', hour: 23, minute: 59 } });
    const out = await auto.runDue(at);
    assert(out.ok);
    const names = out.results.map(function (x) { return x.name; });
    assert(names.indexOf('到点') >= 0, '到点任务应被执行');
    assert(names.indexOf('不到点') < 0, '不到点任务不应执行');
    auto.remove(r1.task.id); auto.remove(r2.task.id);
  });

  console.log('\n[阶段八] 推送链路');
  await t('推送必须经过真实渠道，不假装发送', function () {
    const src = fs.readFileSync(path.join(ROOT, 'lib/report-scheduler.js'), 'utf8');
    assert(/officeConnect\.sendCard/.test(src), '推送应走真实 sendCard');
    assert(/channelReady/.test(src), '应先校验渠道是否已连接');
  });
  await t('未连接渠道时给出明确提示', function () {
    const src = fs.readFileSync(path.join(ROOT, 'lib/report-scheduler.js'), 'utf8');
    assert(/尚未验证连接|尚未配置/.test(src), '应提示去连接渠道');
  });

  console.log('\n[阶段八] 定时器与界面');
  const srv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  await t('服务启动了自动化定时器', function () {
    assert(/automation\.runDue/.test(srv), '定时器应调用 runDue');
    assert(/\[automation\]/.test(srv), '应有执行日志');
  });
  await t('自动化接口全部注册', function () {
    ['automation.list', 'automation.create', 'automation.update',
      'automation.remove', 'automation.run', 'automation.history'].forEach(function (a) {
      assert(srv.indexOf("'" + a + "'") >= 0, '缺路由 ' + a);
    });
  });
  await t('界面脚本已挂载且别名已注册', function () {
    const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
    assert(/automation-ui\.js/.test(html), '未引入界面脚本');
    const app = fs.readFileSync(path.join(ROOT, 'public/js/app.js'), 'utf8');
    assert(/au: 'au'/.test(app), 'au 别名未注册，按钮会点不动');
    assert(/AutomationUI\.bind/.test(app), '启动时未绑定动作');
  });

  /* 前端渲染 */
  await t('界面能列表、能展示失败原因', async function () {
    const mk = function () {
      return { innerHTML: '', value: '', dataset: {}, style: {},
        classList: { toggle() {}, add() {}, remove() {} }, addEventListener() {},
        insertAdjacentHTML() {}, querySelectorAll() { return []; }, querySelector() { return null; }, click() {} };
    };
    const els = {};
    ['view-root', 'modal-root', 'toast-root', 'view-title', 'btn-notify'].forEach(function (k) { els[k] = mk(); });
    const document = { readyState: 'complete', getElementById: function (a) { return els[a] || null; },
      querySelectorAll() { return []; }, querySelector() { return null; },
      addEventListener() {}, createElement: mk, body: { appendChild() {} } };
    const sb = { window: null, document: document, console: console,
      fetch: async function () { return { json: async function () { return {}; } }; },
      setTimeout: setTimeout, clearTimeout: clearTimeout, setInterval: setInterval, clearInterval: clearInterval,
      URL: URL, Blob: function () {}, navigator: {}, TextEncoder: TextEncoder, Date: Date, Math: Math,
      JSON: JSON, Object: Object, Array: Array, String: String, Number: Number, Promise: Promise,
      confirm: function () { return true; }, atob: function (x) { return x; },
      localStorage: { getItem() { return null; }, setItem() {} } };
    sb.window = sb; sb.globalThis = sb;
    vm.createContext(sb);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/js/core.js'), 'utf8'), sb, { filename: 'core.js' });
    const cap = { html: null };
    sb.window.App.modal = function (o) { cap.html = o.body; };
    sb.window.App.call = async function (action) {
      if (action === 'automation.list') {
        return { ok: true, kinds: [{ id: 'report', name: '经营日报', desc: 'd', cost: 0 }],
          freqs: [{ id: 'daily', name: '每天' }],
          tasks: [{ id: 'a1', name: '每日竞品检查', kind: 'report', agentKey: 'competitor-monitor',
            channel: 'none', enabled: true, nextRunText: '12月12日 09:30',
            schedule: { freq: 'daily', hour: 9, minute: 30 },
            lastRun: { at: '2026-12-11T09:30:00Z', ok: false, error: '该 Agent 尚未保存汇报配置' } }] };
      }
      return { ok: true };
    };
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/js/automation-ui.js'), 'utf8'), sb, { filename: 'automation-ui.js' });
    sb.window.AutomationUI.bind();
    await sb.window.Views.actions.au.open();
    const h = cap.html || '';
    assert(/每日竞品检查/.test(h), '应显示任务名');
    assert(/尚未保存汇报配置/.test(h), '应显示真实失败原因');
    assert(/未配推送/.test(h), '未配渠道应明确标出');
    assert(/12月12日 09:30/.test(h), '应显示下次执行');
    assert(/立即执行/.test(h), '应有手动执行入口');
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exit(1);
})().catch(function (e) {
  console.error('  ✗ 测试异常：' + e.message);
  process.exit(1);
});
