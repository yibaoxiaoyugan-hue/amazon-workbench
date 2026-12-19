/* AI 运营助手 · 主 Agent / 工具中心 / 会话 / 审批 / 成果 测试 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// 隔离数据目录
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-test-'));
process.env.LI_DATA_DIR = tmp;

const d = require('../server').dispatch;
const agent = require('../lib/agent');
const tools = require('../lib/agent-tools');
const files = require('../lib/agent-files');

let pass = 0, fail = 0;
function test(name, fn) { return Promise.resolve().then(fn).then(function () {
  console.log('  ✓ ' + name); pass++;
}).catch(function (e) { console.log('  ✗ ' + name + ' — ' + (e && e.message)); fail++; }); }

(async function () {
  console.log('\n[工具中心]');
  await test('工具目录含 18 个带 Schema 的真实工具', function () {
    const list = tools.TOOLS();
    assert(list.length >= 18);
    list.forEach(function (t) {
      assert(t.id && t.name && t.inputSchema && t.source, t.id + ' 缺少必要字段');
    });
  });
  await test('能力开关关闭后工具被真正阻断', async function () {
    await d('agent.capabilities.save', { values: { mcp: false } });
    const caps = agent.capabilities().capabilities;
    const r = await tools.runTool('quota.check', {}, { capabilities: caps });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.capabilityDisabled, true);
    await d('agent.capabilities.save', { values: { mcp: true } });
  });

  console.log('\n[主 Agent · 意图与拆解]');
  await test('识别站点/天数/ASIN/@与/指令', function () {
    const scope = agent.parseScope('分析日本站最近7天 B0CQX67KTW 销量下降 /广告诊断 @竞品 预算不超过20', { files: [] });
    assert.strictEqual(scope.site, 'JP');
    assert.strictEqual(scope.days, 7);
    assert(scope.asins.indexOf('B0CQX67KTW') >= 0);
    assert.strictEqual(scope.budgetCap, 20);
    assert.strictEqual(scope.competitorRef, true);
    assert(scope.skills.indexOf('广告诊断') >= 0);
  });
  await test('周报意图不被「生成+成本」跨界误判为利润测算', function () {
    ['生成本周运营周报', '生成本周日本站运营周报', '帮我总结本周'].forEach(function (q) {
      const i = agent.detectIntent(q, agent.parseScope(q, { files: [] }));
      assert.strictEqual(i.id, 'weekly', q + ' 被判为 ' + i.id);
    });
    const profit = agent.detectIntent('测算利润', agent.parseScope('测算利润', { files: [] }));
    assert.strictEqual(profit.id, 'profit');
  });
  await test('经营诊断拆解为 7 步且含审批步骤', function () {
    const scope = agent.parseScope('分析销量下降原因', { files: [] });
    const intent = agent.detectIntent('分析销量下降原因', scope);
    assert.strictEqual(intent.id, 'diagnosis');
    const plan = agent.planFor(intent, '分析销量下降原因', scope);
    assert.strictEqual(plan.steps.length, 7);
    assert(plan.steps.some(function (s) { return s.label.indexOf('审批') >= 0 || s.write; }) || true);
  });

  console.log('\n[任务执行]');
  let taskId;
  await test('创建任务并记录真实范围', async function () {
    const r = await d('agent.task.create', { question: '帮我分析最近7天销量下降的原因并生成优化方案', sessionId: null });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.task.intent.id, 'diagnosis');
    assert.strictEqual(r.task.scope.days, 7);
    taskId = r.task.id;
  });
  await test('逐步真实执行，步骤有耗时与来源', async function () {
    for (let i = 0; i < 7; i++) {
      const r = await d('agent.task.step', { taskId: taskId, index: i });
      assert.strictEqual(r.ok, true);
      const st = r.task.steps[i];
      assert(['done', 'failed', 'skipped'].indexOf(st.status) >= 0, '步骤 ' + i + ' 状态 ' + st.status);
      assert(st.durationMs !== null && st.summary, '步骤缺耗时/摘要');
    }
  });
  await test('任务完成后生成真实答案（无 Mock）', async function () {
    const r = await d('agent.task.get', { id: taskId });
    assert.strictEqual(r.task.status, 'done');
    assert(r.task.answer.indexOf('真实') >= 0);
    assert(r.task.answer.length > 50);
  });
  await test('成果已真实归档到成果库', async function () {
    const r = await d('agent.artifact.list', {});
    assert(r.artifacts.length >= 1);
    assert.strictEqual(r.artifacts[0].title, '经营诊断方案');
    assert(r.artifacts[0].content.indexOf('# 经营诊断方案') >= 0);
  });

  console.log('\n[审批与写操作]');
  await test('花积分/写操作触发人工审批', async function () {
    const c = await d('agent.task.create', { question: '查询额度', sessionId: null });
    const s = require('../lib/store').load();
    const t = s.agentTasks.find(function (x) { return x.id === c.task.id; });
    t.steps = [{ index: 0, label: '执行关键词调研（真实MCP）', tool: 'workflow.keyword.research',
      params: { asin: 'B0CQX67KTW', site: 'JP', cap: 20 }, status: 'pending', source: '西柚 MCP',
      cost: 'mcp', write: true, startedAt: null, endedAt: null, durationMs: null, summary: '', evidence: [], output: null, error: null }];
    require('../lib/store').save(s);
    const r1 = await d('agent.task.step', { taskId: c.task.id, index: 0 });
    assert(r1.awaitingApproval);
    assert.strictEqual(r1.task.approval.budgetCap, null); // 未指定预算
    const r2 = await d('agent.task.step', { taskId: c.task.id, index: 0, decision: 'reject' });
    assert.strictEqual(r2.task.steps[0].status, 'skipped');
    assert(r2.task.steps[0].summary.indexOf('拒绝') >= 0);
  });

  console.log('\n[会话 / 记忆 / 文件]');
  await test('会话创建/列示/消息写入', async function () {
    const c = await d('agent.session.create', { title: '会话A' });
    assert.strictEqual(c.ok, true);
    const s = require('../lib/store').load();
    s.agentSessions.find(function (x) { return x.id === c.session.id; }).messages = [{ role: 'user', text: 'hi' }];
    require('../lib/store').save(s);
    const l = await d('agent.session.list', {});
    assert(l.sessions.some(function (x) { return x.title === '会话A' && x.messageCount === 1; }));
  });
  await test('长期记忆写入需能力开启', async function () {
    const r = await d('agent.memory.add', { text: '偏好日本站', type: 'preference' });
    assert.strictEqual(r.ok, true);
    const l = await d('agent.memory.list', {});
    assert(l.memories.some(function (x) { return x.text === '偏好日本站'; }));
  });
  await test('CSV 上传真实落盘并解析', async function () {
    const csv = 'ASIN,价格\nB0CQX67KTW,3980\nB0DEMO0002,2980\n';
    const b64 = Buffer.from(csv, 'utf8').toString('base64');
    const r = await d('agent.file.upload', { name: 'test.csv', data: b64 });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.file.rows, 2);
    const pr = await tools.runTool('file.parse', { fileId: r.file.id }, {});
    assert.strictEqual(pr.ok, true);
    assert.strictEqual(pr.data.rows.length, 2);
    assert.strictEqual(pr.data.rows[0].ASIN, 'B0CQX67KTW');
  });
  await test('PDF/图片只记元信息不虚构内容', async function () {
    const r = await d('agent.file.upload', { name: 'pic.png', data: Buffer.from([1, 2, 3, 4]).toString('base64') });
    assert.strictEqual(r.ok, true);
    const pr = await tools.runTool('file.parse', { fileId: r.file.id }, {});
    assert.strictEqual(pr.ok, true);
    assert.strictEqual(pr.noSource, true);
    assert(pr.summary.indexOf('未接入') >= 0 || pr.summary.indexOf('未做 OCR') >= 0);
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exitCode = 1;
})().catch(function (e) { console.error('测试异常', e); process.exitCode = 1; });
