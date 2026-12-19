/* AI 工作日志：全公司 AI 使用记录
 * 只认真实落库的任务 / 应用运行 / 模型调用；空就是空，不编造成员与调用。
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ailogs-'));
process.env.LI_DATA_DIR = TMP;

const logs = require('../lib/ai-logs');
const store = require('../lib/store');

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; }
}

function iso(daysAgo, hour) {
  const d = new Date();
  d.setDate(d.getDate() - (daysAgo || 0));
  d.setHours(hour === undefined ? 10 : hour, 0, 0, 0);
  return d.toISOString();
}

(async function () {
  console.log('\n[AI 工作日志 · 空态]');
  await test('没有记录时不编造任何行与使用人', function () {
    const v = logs.view({});
    assert.strictEqual(v.ok, true);
    assert.strictEqual(v.rows.length, 0);
    assert.strictEqual(v.stats.total, 0);
    assert.strictEqual(v.stats.tokens, 0);
    assert.strictEqual(v.people.length, 0);
    assert(v.note.indexOf('不虚构') >= 0);
  });

  console.log('\n[真实记录聚合]');
  const s = store.load();
  s.agentTasks = [
    { id: 't1', agentId: 'chief', title: '每日运营巡检', question: '汇总今天的待办', status: 'done',
      actor: '小林', createdAt: iso(0), updatedAt: iso(0),
      steps: [{ index: 0, label: '读数据', tool: 'business.overview', status: 'done', durationMs: 120 }] },
    { id: 't2', agentId: 'daily', title: 'Listing 异常巡检', question: '巡检 Listing', status: 'failed',
      actor: '小李', createdAt: iso(2), updatedAt: iso(2),
      steps: [{ index: 0, label: '读数据', status: 'failed', durationMs: 80 }] }
  ];
  s.appCenterRuns = [
    { id: 'r1', appId: 'b.reports.today', appName: '今日简报', appType: 'tool', status: 'done',
      startedAt: iso(1), durationMs: 300, summary: '生成 5 条简报', actor: '小林' }
  ];
  s.connectorUsageLogs = [
    { id: 'u1', at: iso(1), type: 'model', refId: 'llm:deepseek', kind: 'agent', ok: true,
      usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 }, tokens: 150,
      provider: 'deepseek', model: 'deepseek-chat', actor: '小林', agentId: 'listing', durationMs: 900, source: 'AI 生成' },
    { id: 'u2', at: iso(0), type: 'model', refId: 'llm:deepseek', kind: 'agent', ok: false,
      provider: 'deepseek', model: 'deepseek-chat', actor: '小李', durationMs: 400, error: 'HTTPS 402 余额不足' }
  ];
  store.save(s);

  await test('三路记录合并，按时间倒序', function () {
    const v = logs.view({ range: 'all' });
    assert.strictEqual(v.rows.length, 5);
    for (let i = 1; i < v.rows.length; i++) {
      assert(String(v.rows[i - 1].at) >= String(v.rows[i].at), '应按时间倒序');
    }
    assert(v.rows.some(function (r) { return r.source === 'task'; }));
    assert(v.rows.some(function (r) { return r.source === 'app'; }));
    assert(v.rows.some(function (r) { return r.source === 'model'; }));
  });

  await test('Token 只统计模型真实返回的 usage', function () {
    const v = logs.view({ range: 'all' });
    assert.strictEqual(v.stats.tokens, 150);
    const failed = v.rows.find(function (r) { return r.id === 'call:u2'; });
    assert.strictEqual(failed.tokens, 0, '失败且无 usage 不应记 token');
    assert.strictEqual(failed.result, '失败');
    assert.strictEqual(failed.tone, 'red');
  });

  await test('按使用人筛选与汇总', function () {
    const v = logs.view({ range: 'all' });
    assert.strictEqual(v.stats.people, 2);
    const xl = v.people.find(function (p) { return p.name === '小林'; });
    assert.strictEqual(xl.count, 3);
    const only = logs.view({ range: 'all', actor: '小李' });
    assert.strictEqual(only.rows.length, 2);
    only.rows.forEach(function (r) { assert.strictEqual(r.actor, '小李'); });
  });

  await test('按来源筛选', function () {
    const m = logs.view({ range: 'all', source: 'model' });
    assert.strictEqual(m.rows.length, 2);
    m.rows.forEach(function (r) { assert.strictEqual(r.source, 'model'); });
  });

  await test('时间范围只取范围内的记录', function () {
    const today = logs.view({ range: 'today' });
    today.rows.forEach(function (r) { assert.strictEqual(String(r.at).slice(0, 10), new Date().toISOString().slice(0, 10)); });
    const week = logs.view({ range: '7' });
    assert.strictEqual(week.rows.length, 5);
  });

  await test('历史 agentId 归一到当前 Agent', function () {
    const v = logs.view({ range: 'all' });
    const legacy = v.rows.find(function (r) { return r.id === 'task:t2'; });
    assert.strictEqual(legacy.agentKey, 'monitor', 'daily 应归到 我的 ASIN 巡检');
    const chief = v.rows.find(function (r) { return r.id === 'task:t1'; });
    assert.strictEqual(chief.agentKey, 'chief');
  });

  await test('未记录使用人的历史数据如实标注，不冒充某人', function () {
    const s2 = store.load();
    s2.agentTasks.push({ id: 't3', agentId: 'chief', title: '旧任务', question: '旧问题', status: 'done',
      createdAt: iso(0), updatedAt: iso(0), steps: [] });
    store.save(s2);
    const v = logs.view({ range: 'all' });
    const old = v.rows.find(function (r) { return r.id === 'task:t3'; });
    assert.strictEqual(old.actor, '未记录使用人');
  });

  await test('按关键字搜索任务内容', function () {
    const v = logs.view({ range: 'all', q: 'listing' });
    assert(v.rows.length >= 1);
    v.rows.forEach(function (r) {
      assert([r.agentName, r.title, r.summary].join(' ').toLowerCase().indexOf('listing') >= 0);
    });
  });

  await test('新建任务会写入使用人，日志能按人统计', function () {
    const agent = require('../lib/agent');
    const r = agent.taskCreate({ question: '帮我看看今天的广告表现', agentId: 'chief', actor: '小王' });
    assert.strictEqual(r.ok, true);
    const v = logs.view({ range: 'all', actor: '小王' });
    assert.strictEqual(v.rows.length, 1);
    assert.strictEqual(v.rows[0].actor, '小王');
    assert.strictEqual(v.rows[0].agentName, 'AI 总司令');
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})();
