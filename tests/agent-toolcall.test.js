/* Agent 工具调用链路：用 mock 模型验证「会真的去调工具，而不是只聊天」 */
'use strict';
const assert = require('assert');
const path = require('path');

const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
(async function () {
  /* mock llm：第1段返回带 plan 的 JSON，第2段返回基于结果的回答 */
  const llmPath = require.resolve(path.join(ROOT, 'lib', 'llm.js'));
  const realLlm = require(llmPath);
  const calls = [];
  realLlm.textConfigured = function () { return true; };
  realLlm.json = async function (messages, opt) {
    calls.push({ stage: 'plan', sys: messages[0].content.slice(0, 80) });
    return { ok: true, data: { plan: [
      { tool: 'inspection.anomalies', args: {}, why: '要看真实异常' },
      { tool: 'product.list', args: {}, why: '统计监控商品' }
    ], answer: '' }, model: 'mock-model', tokens: 100 };
  };
  realLlm.text = async function (messages, opt) {
    calls.push({ stage: 'answer' });
    const body = messages[1].content;
    /* 回答必须基于工具真实结果：把结果里的关键字段带出来 */
    const hasReal = /巡检异常|products|anomalies|工具真实返回/.test(body);
    return { ok: true, content: hasReal ? '结论：已读取真实巡检数据。\n· 异常与商品均来自工作台落库记录。' : '没有拿到数据',
      model: 'mock-model', tokens: 80 };
  };

  /* mock agent-tools：记录被调了哪些工具 */
  const toolsPath = require.resolve(path.join(ROOT, 'lib', 'agent-tools.js'));
  const realTools = require(toolsPath);
  const called = [];
  const fakeRun = async function (id) {
    called.push(id);
    return { ok: true, summary: '读取到 3 条异常', data: { anomalies: [{ asin: 'B001', type: '价格' }] }, evidence: ['真实落库'] };
  };
  const origRun = realTools.runTool;
  realTools.runTool = fakeRun;

  const chat = require(path.join(ROOT, 'lib', 'agent-chat.js'));

  const r = await chat.ask({ view: 'monitor', question: '今天有哪些异常？', context: {} });

  assert.ok(r.ok, '对话应成功：' + (r.error || ''));
  assert.strictEqual(called.length, 2, '应真实调用 2 个工具，实际 ' + called.length);
  assert.ok(called.indexOf('inspection.anomalies') >= 0, '应调用巡检异常工具');
  assert.ok(called.indexOf('product.list') >= 0, '应调用产品库工具');
  assert.ok(Array.isArray(r.toolCalls) && r.toolCalls.length === 2, '应返回 toolCalls');
  assert.ok(r.toolCalls[0].name, '工具调用应带中文名');
  assert.ok(/真实巡检数据/.test(r.answer), '回答应基于工具结果');
  console.log('  ✓ 真实调用工具：' + called.join(', '));
  console.log('  ✓ 两段式执行：规划→执行→作答');
  pass += 2;

  /* 不调工具的闲聊：不应硬凑 */
  realLlm.json = async function () {
    return { ok: true, data: { plan: [], answer: 'ACoS 是广告花费占销售额的比例，通常越低越好。' }, model: 'mock', tokens: 20 };
  };
  const r2 = await chat.ask({ view: 'monitor', question: '什么是 ACoS？', context: {} });
  assert.ok(r2.ok && !r2.toolCalls.length, '闲聊不应调用工具');
  assert.ok(/ACoS/.test(r2.answer), '应直接回答');
  console.log('  ✓ 闲聊不硬凑工具调用');
  pass++;

  /* 付费/写操作工具：必须拦下来等用户确认，不能自动花钱 */
  const writeCall = [];
  realTools.runTool = async function (id) { writeCall.push(id); return { ok: true, summary: 'x', data: {} }; };
  realLlm.json = async function () {
    return { ok: true, data: { plan: [{ tool: 'workflow.inspection', args: { cap: 500 }, why: '要采集' }] }, model: 'mock', tokens: 20 };
  };
  const r3 = await chat.ask({ view: 'monitor', question: '帮我采集一下最新价格', context: {} });
  assert.ok(r3.ok, '应返回结果');
  assert.strictEqual(writeCall.length, 0, '付费工具不应被自动执行');
  assert.ok(/积分|确认/.test(r3.answer), '应提示需要确认预算');
  assert.ok((r3.pendingConfirm || []).length === 1, '应返回待确认列表');
  console.log('  ✓ 付费/写操作工具被拦下等确认，不自动花额度');
  pass++;

  /* 工具失败要如实说，不能编 */
  realLlm.json = async function () {
    return { ok: true, data: { plan: [{ tool: 'inspection.anomalies', args: {}, why: 'x' }] }, model: 'mock', tokens: 20 };
  };
  realTools.runTool = async function () { return { ok: false, error: '西柚 MCP 未授权' }; };
  realLlm.text = async function (messages) {
    const body = messages[1].content;
    return { ok: true, content: /失败|未授权/.test(body) ? '该数据源未授权，无法读取，需要先连接西柚 MCP。' : '正常', model: 'mock', tokens: 10 };
  };
  const r4 = await chat.ask({ view: 'monitor', question: '看看异常', context: {} });
  assert.ok(r4.ok && /未授权/.test(r4.answer), '失败要如实告知，实际：' + r4.answer);
  console.log('  ✓ 工具失败如实告知，不编造结果');
  pass++;

  /* 越界工具直接拒绝 */
  realTools.runTool = async function (id) { return { ok: true, summary: 'x', data: {} }; };
  realLlm.json = async function () {
    return { ok: true, data: { plan: [{ tool: 'some.fake.tool', args: {}, why: 'x' }] }, model: 'mock', tokens: 20 };
  };
  realLlm.text = async function () { return { ok: true, content: '无法执行', model: 'mock', tokens: 5 }; };
  const r5 = await chat.ask({ view: 'monitor', question: '调个不存在的工具', context: {} });
  const fake = (r5.toolCalls || []).find(function (x) { return x.tool === 'some.fake.tool'; });
  assert.ok(fake && fake.ok === false, '白名单外的工具必须被拒绝');
  console.log('  ✓ 白名单外的工具被拒绝');
  pass++;

  realTools.runTool = origRun;
  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exit(1);
})().catch(function (e) {
  console.error('  ✗ 测试异常：' + e.message);
  process.exit(1);
});
