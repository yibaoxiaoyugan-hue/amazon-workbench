/* Agent 管理中心：能力绑定 / 自动化规则 / 汇报渠道 / 记忆 / 运行日志
 * 重点验证「不编造」与「依赖缺失必须报错」这两条底线。
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'agenthub-'));
process.env.LI_DATA_DIR = TMP;

const hub = require('../lib/agent-hub');
const store = require('../lib/store');

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; }
}

(async function () {
  console.log('\n[Agent 注册表]');
  await test('8 个 Agent，覆盖侧边栏所有助手且只有一个总控', function () {
    assert.strictEqual(hub.AGENTS.length, 8);
    const names = hub.AGENTS.map(function (a) { return a.name; });
    ['AI 总司令', '我的 ASIN 巡检', 'ASIN 竞品监控助手', 'Listing 生成专家',
      '关键词监控助手', '广告优化助手', '备货发货助手'].forEach(function (n) {
      assert(names.indexOf(n) >= 0, '缺少 ' + n);
    });
    assert.strictEqual(hub.AGENTS.filter(function (a) { return a.isChief; }).length, 1);
  });

  await test('每个 Agent 都有默认技能绑定与依赖结论', function () {
    hub.AGENTS.forEach(function (a) {
      const v = hub.view({ agent: a.key });
      assert.strictEqual(v.ok, true);
      assert(v.skills.length > 0, a.name + ' 应有默认技能');
      assert.strictEqual(v.depsMissing, 0, a.name + ' 默认绑定不应缺依赖');
      v.skills.forEach(function (s) {
        assert(['未测试', '测试通过', '测试失败', '缺少依赖', '待配置模型'].indexOf(s.status) >= 0, s.status);
      });
    });
  });

  await test('默认技能不重复绑定（同一能力只出现一次）', function () {
    hub.AGENTS.forEach(function (a) {
      const v = hub.view({ agent: a.key });
      const ids = v.skills.map(function (s) { return s.id; });
      const dup = ids.filter(function (x, i) { return ids.indexOf(x) !== i; });
      assert.deepStrictEqual(dup, [], a.name + ' 出现重复绑定：' + dup.join(','));
      /* 历史数据里有重复时，读取一次应自动去重 */
      const s = store.load();
      const row = s.agentBindings.find(function (b) { return b.agentKey === a.key; });
      if (row) {
        row.skills.push(row.skills[0]);
        store.save(s);
        const v2 = hub.view({ agent: a.key });
        const ids2 = v2.skills.map(function (x) { return x.id; });
        assert.deepStrictEqual(ids2.filter(function (x, i) { return ids2.indexOf(x) !== i; }), [],
          a.name + ' 旧数据重复绑定没有被清理');
      }
    });
  });

  console.log('\n[技能与工具依赖]');
  await test('工具被撤销授权后，依赖它的 Skill 立即标缺少依赖', function () {
    const v0 = hub.view({ agent: 'monitor' });
    const skill = v0.skills.find(function (s) { return s.deps.length > 0; });
    assert(skill, '应至少有一个带依赖的 Skill');
    const tools = v0.tools.filter(function (t) { return t.authorized; }).map(function (t) { return t.id; })
      .filter(function (id) { return id !== skill.deps[0].id; });
    const r = hub.saveBinding({ agentKey: 'monitor', tools: tools });
    assert.strictEqual(r.ok, true);
    assert(r.missing.length >= 1, '应报告缺依赖');
    const v1 = hub.view({ agent: 'monitor' });
    const after = v1.skills.find(function (s) { return s.id === skill.id; });
    assert.strictEqual(after.status, '缺少依赖');
    assert(after.note.indexOf('未授权') >= 0, after.note);
  });

  await test('恢复授权后依赖回到满足状态', function () {
    const v = hub.view({ agent: 'monitor' });
    const all = v.tools.map(function (t) { return t.id; });
    const r = hub.saveBinding({ agentKey: 'monitor', tools: all });
    assert.strictEqual(r.missing.length, 0);
  });

  await test('绑定不存在的 Skill / 工具会被过滤', function () {
    const r = hub.saveBinding({ agentKey: 'chief', skills: ['not-exist'], tools: ['not-a-tool'] });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.binding.skills.length, 0);
    assert.strictEqual(r.binding.tools.length, 0);
    hub.view({ agent: 'chief' }); // 恢复默认视图不报错
  });

  await test('依赖检查只做校验，不执行 Skill', async function () {
    const r = hub.checkDeps({ agentKey: 'listing' });
    assert.strictEqual(r.ok, true);
    assert(r.rows.length > 0);
    assert.strictEqual(r.summary.total, r.rows.length);
    assert(r.note.indexOf('不会产生 MCP 费用') >= 0);
  });

  console.log('\n[自动化规则]');
  await test('缺少名称 / 执行内容 / 非数字阈值均被拒绝', function () {
    assert.strictEqual(hub.saveAutomation({ agentKey: 'chief', name: '', prompt: 'x' }).ok, false);
    assert.strictEqual(hub.saveAutomation({ agentKey: 'chief', name: 'x', prompt: '' }).ok, false);
    const bad = hub.saveAutomation({ agentKey: 'chief', name: 'x', prompt: 'x', trigger: 'condition',
      condition: { metric: 'acoS', op: '>', value: 'abc' } });
    assert.strictEqual(bad.ok, false);
    assert(bad.error.indexOf('数字') >= 0);
  });

  await test('未知 Agent 不能建规则', function () {
    const r = hub.saveAutomation({ agentKey: 'nope', name: 'x', prompt: 'x' });
    assert.strictEqual(r.ok, false);
  });

  await test('同一 Agent 可保存多条规则，时间与星期正确', function () {
    const a = hub.saveAutomation({ agentKey: 'analytics', name: '每日广告巡检', prompt: '检查广告 ACoS', trigger: 'daily', time: '09:30' });
    const b = hub.saveAutomation({ agentKey: 'analytics', name: '每周广告复盘', prompt: '汇总本周广告', trigger: 'weekly', weekday: 1, time: '10:00' });
    const c = hub.saveAutomation({ agentKey: 'analytics', name: 'ACoS 异常检查', prompt: '检查异常 ACoS', trigger: 'condition', condition: { metric: 'acoS', op: '>', value: 25 } });
    assert.strictEqual(a.ok && b.ok && c.ok, true);
    assert(a.automation.nextRun.match(/^\d{4}-\d{2}-\d{2} 09:30$/), a.automation.nextRun);
    assert(b.automation.nextRun.match(/^\d{4}-\d{2}-\d{2} 10:00$/), b.automation.nextRun);
    assert(c.automation.nextRun.indexOf('ACoS') >= 0 && c.automation.nextRun.indexOf('25') >= 0, c.automation.nextRun);
    const v = hub.view({ agent: 'analytics' });
    assert.strictEqual(v.automations.length, 3);
    assert(v.automations.every(function (r) { return r.triggerName && r.nextRun; }));
  });

  await test('暂停 / 复制 / 删除规则生效', function () {
    const v = hub.view({ agent: 'analytics' });
    const id = v.automations[0].id;
    assert.strictEqual(hub.toggleAutomation({ id: id }).enabled, false);
    assert.strictEqual(hub.nextRun(Object.assign({}, v.automations[0], { enabled: false })).text, '已暂停');
    const cp = hub.duplicateAutomation({ id: id });
    assert.strictEqual(cp.ok, true);
    assert.strictEqual(cp.automation.enabled, false, '副本应默认暂停');
    assert.strictEqual(hub.removeAutomation({ id: cp.automation.id }).ok, true);
    assert.strictEqual(hub.duplicateAutomation({ id: 'none' }).ok, false);
  });

  await test('立即运行会真实创建任务并写回最近结果', async function () {
    const v = hub.view({ agent: 'inventory' });
    const rule = hub.saveAutomation({ agentKey: 'inventory', name: '库存巡检', prompt: '查看今天的库存与待办', trigger: 'manual' });
    assert.strictEqual(rule.ok, true);
    const run = await hub.runAutomation({ id: rule.automation.id });
    assert.strictEqual(run.ok, true);
    assert(run.task && run.task.id, '应返回真实任务');
    await new Promise(function (r) { setTimeout(r, 20); });
    const after = hub.view({ agent: 'inventory' });
    const saved = after.automations.find(function (x) { return x.id === rule.automation.id; });
    assert(saved.lastRunAt, '最近运行时间应写回');
    assert(after.logs.some(function (l) { return l.id === run.task.id; }), '运行日志应出现该任务');
    assert(after.logs[0].trigger === '自动化');
  });

  console.log('\n[自动化推送配置]');
  await test('自动化规则可保存推送渠道/时机/对象，默认不推送', function () {
    const r0 = hub.saveAutomation({ agentKey: 'inventory', name: '默认推送', prompt: 'x', trigger: 'manual' });
    assert.strictEqual(r0.automation.pushChannel, 'none');
    assert.strictEqual(r0.automation.pushOn, 'always');
    const v0 = hub.view({ agent: 'inventory' });
    const row0 = v0.automations.find(function (x) { return x.id === r0.automation.id; });
    assert.strictEqual(row0.pushName, '不推送');
    hub.removeAutomation({ id: r0.automation.id });
  });
  await test('未连接的推送渠道被拒绝，不会存脏数据', function () {
    const r = hub.saveAutomation({ agentKey: 'inventory', name: '推送测试', prompt: 'x', trigger: 'manual',
      pushChannel: 'feishu', pushOn: 'onChange', pushTarget: '运营群' });
    assert.strictEqual(r.ok, false, '未连接飞书时不应允许保存');
    assert.ok(r.error.indexOf('连接') >= 0, r.error);
  });
  await test('view 暴露 pushChannels/pushOn 选项给前端', function () {
    const v = hub.view({ agent: 'inventory' });
    assert.ok(Array.isArray(v.pushChannels) && v.pushChannels.length >= 4);
    assert.ok(v.pushChannels.some(function (c) { return c.key === 'dingtalk'; }));
    assert.ok(v.pushOn.some(function (o) { return o.key === 'onChange'; }));
  });

  console.log('\n[消息与汇报]');
  await test('只从渠道清单里选；未连接渠道保存后明确警告不会发送', function () {
    const v = hub.view({ agent: 'chief' });
    assert(v.channels.some(function (c) { return c.key === 'none'; }));
    assert(v.channels.filter(function (c) { return c.key !== 'none'; }).every(function (c) { return c.key && c.name; }));
    const r = hub.saveReport({ agentKey: 'chief', report: { channel: 'feishu', target: '管理层群', freq: 'daily', time: '18:00' } });
    assert.strictEqual(r.ok, true);
    if (!r.report.channelConnected) {
      assert(r.warning && r.warning.indexOf('不会真实发送') >= 0, r.warning);
      assert(r.report.preview.indexOf('尚未') >= 0, r.report.preview);
    }
  });

  await test('选「不推送」时汇报只保存在工作台内', function () {
    const r = hub.saveReport({ agentKey: 'chief', report: { channel: 'none', freq: 'daily', time: '18:00' } });
    assert.strictEqual(r.ok, true);
    assert(r.report.preview.indexOf('不向外部推送') >= 0, r.report.preview);
  });

  await test('未知渠道被拒绝，非法时间回落到合法值', function () {
    assert.strictEqual(hub.saveReport({ agentKey: 'chief', report: { channel: 'wechat' } }).ok, false);
    const r = hub.saveReport({ agentKey: 'chief', report: { channel: 'none', time: '99:99' } });
    assert.strictEqual(r.report.time, '09:00');
  });

  await test('汇报时间与自动化执行时间相互独立', function () {
    const saved = hub.saveReport({ agentKey: 'analytics', report: { channel: 'none', freq: 'daily', time: '18:00' } });
    assert.strictEqual(saved.ok, true);
    const v = hub.view({ agent: 'analytics' });
    const autoTimes = v.automations.map(function (a) { return a.time; });
    assert(autoTimes.indexOf('09:30') >= 0, '巡检规则应为 09:30');
    assert.strictEqual(v.report.time, '18:00', '日报时间独立保存');
    assert(v.note.indexOf('不虚构') >= 0);
  });

  console.log('\n[记忆与知识]');
  await test('工作经验默认待确认，确认后才生效', function () {
    const r = hub.saveMemory({ agentKey: 'listing', type: 'experience', title: '五点第一条先写核心卖点', content: '上周验证点击率提升' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.memory.confirmed, false);
    const v1 = hub.view({ agent: 'listing' });
    assert.strictEqual(v1.memory.pending, 1);
    assert.strictEqual(hub.confirmMemory({ id: r.memory.id, confirmed: true }).ok, true);
    const v2 = hub.view({ agent: 'listing' });
    assert.strictEqual(v2.memory.pending, 0);
    assert.strictEqual(hub.confirmMemory({ id: r.memory.id, remove: true }).ok, true);
    assert.strictEqual(hub.view({ agent: 'listing' }).memory.total, 0);
  });

  await test('未知类型 / 空标题被拒绝', function () {
    assert.strictEqual(hub.saveMemory({ agentKey: 'listing', type: 'chat', title: 'x' }).ok, false);
    assert.strictEqual(hub.saveMemory({ agentKey: 'listing', type: 'knowledge', title: '' }).ok, false);
  });

  await test('五个记忆类型齐全且说明「未确认不生效」', function () {
    const v = hub.view({ agent: 'chief' });
    assert.strictEqual(v.memory.groups.length, 5);
    assert(v.memory.rule.indexOf('人工确认') >= 0);
  });

  console.log('\n[运行日志]');
  /* 运行日志按「今天」统计，日期必须相对当前时间，否则跨零点会假失败 */
  const NOW = new Date().toISOString();
  const AGO = new Date(Date.now() - 60 * 1000).toISOString();
  await test('只显示当前 Agent 的记录，总助手汇总全部', async function () {
    const s = store.load();
    s.agentTasks = [
      { id: 't_listing', title: 'Listing 诊断', agentId: 'listing', status: 'done', question: '诊断',
        steps: [{ label: '解析', tool: 'b.diagnosis.findings', status: 'done', durationMs: 120 }],
        createdAt: AGO, updatedAt: NOW }
    ];
    store.save(s);
    const listing = hub.view({ agent: 'listing' });
    assert.strictEqual(listing.logs.length, 1);
    assert.strictEqual(listing.logs[0].detail.steps.length, 1);
    assert.strictEqual(listing.logs[0].push.status, '未推送');
    const inventory = hub.view({ agent: 'inventory' });
    assert(inventory.logs.every(function (l) { return l.id !== 't_listing'; }), '库存助手不应看到 Listing 任务');
    const chief = hub.view({ agent: 'chief' });
    assert(chief.logs.some(function (l) { return l.id === 't_listing'; }));
  });

  await test('失败步骤如实展示，不做「当前无卡点」占位', async function () {
    const s = store.load();
    s.agentTasks.push({ id: 't_fail', title: '竞品采集', agentId: 'competitor-monitor', status: 'failed',
      question: '采集竞品', error: 'MCP 超时',
      steps: [{ label: '采集', tool: 'get_asin_info', status: 'failed', error: 'MCP 超时' }],
      createdAt: AGO, updatedAt: NOW });
    store.save(s);
    const v = hub.view({ agent: 'competitor-monitor' });
    const row = v.logs.find(function (l) { return l.id === 't_fail'; });
    assert.strictEqual(row.result, '失败');
    assert(row.detail.failure.indexOf('MCP 超时') >= 0);
    assert.deepStrictEqual(row.detail.retryable, [0]);
    assert.strictEqual(v.stats.failed >= 1, true);
  });

  await test('无记录时不编造成功', function () {
    const v = hub.view({ agent: 'keyword-monitor' });
    assert.strictEqual(v.logs.length, 0);
    assert.strictEqual(v.stats.today, 0);
    assert.strictEqual(v.stats.done, 0);
  });

  console.log('\n[DeepSeek 模型可用性]');
  await test('未配置 Key 时，8 个 Agent 全部判定不可用并说明原因', function () {
    const v = hub.view({ agent: 'chief' });
    assert.strictEqual(v.models.deepseek.configured, false);
    assert.strictEqual(v.models.deepseek.usable, false);
    assert.strictEqual(v.models.agents.length, 8);
    v.models.agents.forEach(function (a) {
      assert.strictEqual(a.verdict, '不可用', a.name);
      assert.strictEqual(a.verdictTone, 'red');
      assert(a.note.indexOf('未填写 API Key') >= 0, a.note);
    });
    assert(v.models.deepseek.reason.indexOf('未填写 API Key') >= 0);
  });

  await test('配置 Key 但未测试通过，仍然不算可用', async function () {
    const c = require('../lib/connectors');
    const r = c.saveModel({ provider: 'deepseek', apiKey: 'sk-test-aaaaaaaaaaaaaaaa', isDefault: true, enabled: true });
    assert.strictEqual(r.ok, true);
    const v = hub.view({ agent: 'listing' });
    assert.strictEqual(v.models.deepseek.configured, true);
    assert.strictEqual(v.models.deepseek.usable, false);
    assert(v.models.deepseek.reason.indexOf('尚未测试通过') >= 0);
  });

  await test('测试通过后 8 个 Agent 全部变为可用', async function () {
    const s = store.load();
    const c = require('../lib/connectors');
    const conf = c.view().models.filter(function (x) { return x.provider === 'deepseek' && x.configured; });
    assert(conf.length >= 1, '应有一条已配置的 DeepSeek 连接');
    s.modelInstances.forEach(function (m) {
      if (m.provider === 'deepseek' && conf.some(function (x) { return x.id === m.id; })) {
        m.status = 'available'; m.statusLabel = '可用';
      }
    });
    store.save(s);
    const v = hub.view({ agent: 'listing' });
    assert.strictEqual(v.models.deepseek.usable, true);
    v.models.agents.forEach(function (a) {
      assert.strictEqual(a.verdict, '可用', a.name);
      assert.strictEqual(a.verdictTone, 'green');
    });
  });

  await test('检查模型可用性不会自动发请求（不产生费用）', async function () {
    const r = await hub.checkModels({});
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.test, null);
    assert.strictEqual(r.agents.length, 8);
  });

  console.log('\n[每个 Agent 用哪个模型]');
  await test('未指定时跟随全局默认模型，并给出可选项', function () {
    const v = hub.view({ agent: 'chief' });
    assert(v.model.id, '应能取到当前模型');
    assert.strictEqual(v.model.source, 'global');
    assert(v.model.options.length >= 1);
    assert(v.model.options.some(function (o) { return o.selectable; }), '应有可指定的模型');
  });

  await test('可以只给某个 Agent 指定另一个模型，其它 Agent 不受影响', function () {
    const c = require('../lib/connectors');
    const second = c.saveModel({ provider: 'deepseek', apiKey: 'sk-test-bbbbbbbbbbbbbbbb',
      model: 'deepseek-reasoner', isDefault: false });
    assert.strictEqual(second.ok, true);
    const r = hub.saveBinding({ agentKey: 'listing', modelId: second.id });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.model.source, 'agent');
    assert.strictEqual(r.model.id, second.id);
    const v = hub.view({ agent: 'listing' });
    assert.strictEqual(v.model.model, 'deepseek-reasoner');
    assert.strictEqual(hub.view({ agent: 'monitor' }).model.source, 'global', '其它 Agent 不应被改动');
  });

  await test('指定不存在的模型会被拒绝，不写脏数据', function () {
    const before = hub.view({ agent: 'listing' }).model.id;
    const r = hub.saveBinding({ agentKey: 'listing', modelId: 'model-not-exist' });
    assert.strictEqual(r.ok, false);
    assert(r.error.indexOf('找不到') >= 0, r.error);
    assert.strictEqual(hub.view({ agent: 'listing' }).model.id, before);
  });

  await test('运行时能取到该 Agent 的模型配置（含 Key、地址、模型名）', function () {
    const cfg = hub.modelRuntime('listing');
    assert(cfg, '指定模型后应返回运行时配置');
    assert(cfg.apiKey && cfg.endpoint && cfg.model === 'deepseek-reasoner');
    assert.strictEqual(hub.modelRuntime('chief'), null, '未指定时跟随全局，不应返回覆盖配置');
  });

  await test('清空指定后回到跟随全局默认', function () {
    const r = hub.saveBinding({ agentKey: 'listing', modelId: '' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.model.source, 'global');
    assert.strictEqual(hub.modelRuntime('listing'), null);
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})().catch(function (e) {
  console.error('测试崩溃：', e);
  process.exit(1);
});
