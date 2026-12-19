/* AI 运营团队：Agent 档案 / 消息与汇报 / 办公软件连接中心 / 我的任务 测试 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'aiteam-'));
process.env.LI_DATA_DIR = TMP;

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; }
}

/* ---------------- 后端 ---------------- */
const ap = require('../lib/agent-profiles');
const oc = require('../lib/office-connect');
const store = require('../lib/store');

async function backendSuite() {
  console.log('\n[Agent 档案]');
  await test('内置 9 个 Agent，包含总助手与竞品监控助手', function () {
    const r = ap.list();
    assert.strictEqual(r.profiles.length, 9);
    assert(r.profiles.some(function (p) { return p.id === 'monitor'; }));
    assert(r.profiles.some(function (p) { return p.isChief && p.id === 'chief'; }));
    assert(r.profiles.some(function (p) { return p.name === 'AI 广告优化师'; }));
  });

  await test('汇报内容为 6 类，办公软件为 3 家', function () {
    const r = ap.list();
    assert.strictEqual(r.contents.length, 6);
    assert.deepStrictEqual(r.offices.map(function (o) { return o.key; }), ['feishu', 'dingtalk', 'wecom']);
  });

  await test('预览文案含频率、办公软件、对象与内容数', function () {
    const r = ap.list();
    const pv = ap.preview({ id: 'ads', report: r.profiles[0].report });
    assert(pv.text.indexOf('每日 09:30') >= 0, pv.text);
    assert(pv.text.indexOf('飞书') >= 0, pv.text);
    assert(pv.text.indexOf('广告运营群') >= 0, pv.text);
    assert(pv.text.indexOf('6 类内容') >= 0, pv.text);
    assert(pv.text.indexOf('不会真实发送') >= 0, '必须提示未真实发送');
  });

  await test('每周 / 每月频率文案正确', function () {
    const base = ap.list().profiles[0].report;
    const w = ap.preview({ id: 'ads', report: Object.assign({}, base, { freq: 'weekly', weekday: 3, time: '10:15' }) });
    assert(w.text.indexOf('每周三 10:15') >= 0, w.text);
    const m = ap.preview({ id: 'ads', report: Object.assign({}, base, { freq: 'monthly', monthday: 5, time: '08:00' }) });
    assert(m.text.indexOf('每月 5 日 08:00') >= 0, m.text);
  });

  await test('保存汇报配置后持久化生效', function () {
    const base = ap.list().profiles[0].report;
    const r = ap.save({ id: 'ads', report: Object.assign({}, base, { target: '测试群', time: '07:45', freq: 'daily' }) });
    assert(r.ok);
    const after = ap.list().profiles.find(function (p) { return p.id === 'ads'; });
    assert.strictEqual(after.report.target, '测试群');
    assert.strictEqual(after.report.time, '07:45');
  });

  await test('未选办公软件时预览明确「不会发送」', function () {
    const base = ap.list().profiles[0].report;
    const pv = ap.preview({ id: 'ads', report: Object.assign({}, base, { office: 'none' }) });
    assert(pv.text.indexOf('尚未选择办公软件') >= 0, pv.text);
  });

  console.log('\n[办公软件连接中心]');
  await test('三家平台默认全部未连接，不伪造已连接', function () {
    const s = oc.status();
    assert.strictEqual(s.connectedCount, 0);
    s.platforms.forEach(function (p) { assert.strictEqual(p.connected, false, p.name + ' 不应显示已连接'); });
  });

  await test('未配置的平台不谎报模式，写「未配置」并给出示例地址', function () {
    const s = oc.status();
    s.platforms.forEach(function (p) {
      assert.strictEqual(p.modeName, '未配置', p.name + ' 未配置时应写未配置，而不是企业自建应用');
      assert(p.example && p.example.indexOf('https://') === 0, p.name + ' 要给出 Webhook 示例');
      assert(Array.isArray(p.steps) && p.steps.length >= 3, p.name + ' 要给出获取步骤');
    });
    const dt = s.platforms.find(function (p) { return p.key === 'dingtalk'; });
    assert(dt.security.secret && dt.security.keyword, '钉钉要支持签名密钥与关键词');
  });

  await test('企微消息内容归一化：text 与 markdown 都能取到正文，超长自动截断', function () {
    const t = oc.wecomContent({ msgtype: 'text', text: { content: '测试正文' } });
    assert.strictEqual(t, '测试正文');
    const m = oc.wecomContent({ msgtype: 'markdown', markdown: { content: '### 标题\n**粗体**' } });
    assert(m.indexOf('### 标题') >= 0);
    const legacy = oc.wecomContent({ msgtype: 'markdown', markdown: { text: '旧格式' } });
    assert.strictEqual(legacy, '旧格式');
    const long = oc.wecomContent({ msgtype: 'markdown', markdown: { content: '长'.repeat(3000) } });
    assert(Buffer.byteLength(long, 'utf8') <= 4096, '企微单条消息不能超过 4096 字节');
    assert(long.indexOf('已截断') >= 0);
  });

  await test('消息记录只来自真实调用，空态说明不伪造', function () {
    const s = oc.status();
    assert.strictEqual(s.messages.total, 0);
    assert(s.messages.note.indexOf('真实发送记录') >= 0, s.messages.note);
  });

  await test('消息预览为示例且标注非真实发送', function () {
    const s = oc.status();
    assert(s.samplePreview.length >= 1);
    s.samplePreview.forEach(function (m) {
      assert.strictEqual(m.sample, true);
      assert(m.dateLabel.indexOf('示例') >= 0, m.dateLabel);
    });
    const agents = s.samplePreview.map(function (m) { return m.agent; });
    assert(agents.indexOf('AI 广告优化师') >= 0);
    assert(agents.indexOf('AI 总司令') >= 0);
  });

  await test('连接缺 Webhook 时明确报错，不假装成功', async function () {
    const r = await oc.connect({ key: 'feishu', mode: 'webhook' });
    assert.strictEqual(r.ok, false);
    assert(r.error.indexOf('Webhook') >= 0, r.error);
  });

  await test('飞书自建应用缺 App ID / 接收对象时明确报错', async function () {
    const r1 = await oc.connect({ key: 'feishu', mode: 'app', appSecret: 'abcdefghijklmnop', receiveId: 'a@b.com' });
    assert.strictEqual(r1.ok, false);
    assert(r1.error.indexOf('App ID') >= 0, r1.error);
    const r2 = await oc.connect({ key: 'feishu', mode: 'app', appId: 'cli_a0000000000000', appSecret: 'abcdefghijklmnop' });
    assert.strictEqual(r2.ok, false);
    assert(r2.error.indexOf('接收对象') >= 0, r2.error);
    const r3 = await oc.connect({ key: 'feishu', mode: 'app', appId: 'not-cli', appSecret: 'abcdefghijklmnop', receiveId: 'a@b.com' });
    assert.strictEqual(r3.ok, false);
    assert(r3.error.indexOf('格式不对') >= 0, r3.error);
  });

  await test('连接校验平台域名，拒绝非开放平台地址', async function () {
    const r = await oc.connect({ key: 'feishu', mode: 'webhook', webhook: 'https://example.com/hook/abc' });
    assert.strictEqual(r.ok, false);
    assert(r.error.indexOf('域名不对') >= 0, r.error);
  });

  await test('Webhook 脱敏：不返回完整地址与 token', function () {
    const masked = oc.maskWebhook('https://open.feishu.cn/open-apis/bot/v2/hook/12345678-abcd-efgh');
    assert(masked.indexOf('12345678') < 0, masked);
    assert(masked.indexOf('已隐藏') >= 0, masked);
  });

  await test('能力清单区分 规划中 / 可配置 / 可用，不虚报', function () {
    const s = oc.status();
    const statuses = s.capabilities.map(function (c) { return c.status; });
    assert(statuses.indexOf('plan') >= 0, '应含规划中');
    assert(statuses.every(function (x) { return ['real', 'config', 'plan'].indexOf(x) >= 0; }));
    assert.strictEqual(s.capabilities.length, 10);
  });

  await test('任务可指派给指定 Agent', async function () {
    const d = require('../server').dispatch;
    const r = await d('agent.task.create', { question: '帮我分析最近7天广告表现', agentId: 'ads' });
    assert(r.ok);
    assert.strictEqual(r.task.agentId, 'ads');
  });
}

/* ---------------- 前端 DOM ---------------- */
const created = [];
const els = {};
function el(id) {
  return { id, innerHTML: '', hidden: false, value: '', dataset: {}, textContent: '', checked: false,
    classList: { _s: {}, toggle() {}, add() {}, remove() {}, contains() { return false; } },
    addEventListener() {}, querySelectorAll() { return []; }, querySelector() { return null; },
    closest() { return null; }, setAttribute() {}, insertAdjacentHTML() {}, scrollTop: 0, scrollHeight: 0 };
}
['view-root', 'modal-root', 'toast-root', 'view-title', 'side-nav', 'btn-nav-fold'].forEach(function (k) { els[k] = el(k); });
const sandbox = {
  document: {
    readyState: 'complete',
    getElementById(id) { return els[id] || null; },
    querySelector() { return null; }, querySelectorAll() { return []; }, addEventListener() {},
    createElement(tag) { const e = el('c'); e.tag = tag; created.push(e); return e; },
    body: { appendChild() {} }
  },
  console, setTimeout, clearTimeout, Date, Math, JSON, Object, Array, String, Number, Promise, Error, RegExp,
  navigator: {}, location: { hash: '' }, localStorage: { getItem() { return null; }, setItem() {} },
  fetch: async function (url, opt) {
    const b = JSON.parse(opt.body);
    const d = require('../server').dispatch;
    return { json: async function () { return await d(b.action, b.payload || {}); } };
  }
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
sandbox.window.addEventListener = function () {};
vm.createContext(sandbox);
function load(f) { vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', f), 'utf8'), sandbox, { filename: f }); }

async function domSuite() {
  load('core.js');
  load('agent-office.js');
  load('agent-center.js');
  const w = sandbox;

  /* 这一组断言的是「详情内容」——办公室视图只渲染场景 + 右侧面板骨架，
     所以统一切到列表视图取整页内容（两个视图共用同一套 Tab 与内容实现）。 */
  const pageHtml = function () {
    const st = w.Views.actions.aiTeam;
    const prev = w.AgentCenterPage.state.view;
    w.AgentCenterPage.state.view = 'list';
    const h = w.Views['agent-center']();
    w.AgentCenterPage.state.view = prev;
    return h;
  };
  /* 需要「当前 Tab 的内容」时，用列表视图渲染 */
  const withTab = function (tab) {
    return pageHtml();
  };

  /* 造两个真实任务：一个完成、一个进行中 */
  const st = store.load();
  st.agentTasks = [
    { id: 't1', title: '广告诊断', question: '分析广告', agentId: 'ads', status: 'done', intent: { label: '广告诊断' },
      steps: [{ label: 'a', status: 'done' }], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
    { id: 't2', title: '备货评估', question: '需要备多少货', agentId: 'supply', status: 'running', intent: { label: '智能备货' },
      steps: [{ label: 'a', status: 'done' }, { label: 'b', status: 'pending' }], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
  ];
  store.save(st);

  console.log('\n[Agent 管理中心 · DOM]');
  await test('渲染 Agent 列表、详情头与依赖状态', async function () {
    await w.AgentCenterPage.init();
    const html = pageHtml();
    assert(html.indexOf('Agent 管理中心') >= 0);
    assert(html.indexOf('AI 总司令') >= 0);
    assert(html.indexOf('Agent ID') >= 0, '详情头要写清 Agent ID');
    assert(html.indexOf('发布者') >= 0);
    assert(html.indexOf('依赖准备') >= 0);
    /* 自动化工作必须排在最前：每个 Agent 都有「什么时候自己干活」 */
    const iOv = html.indexOf('data-v="overview"');
    const iAuto = html.indexOf('data-v="automation"');
    const iCap = html.indexOf('data-v="capability"');
    const iLogs = html.indexOf('data-v="logs"');
    assert(iOv > 0, '缺少「工作概览」Tab');
    assert(iOv < iAuto && iAuto < iCap && iCap < iLogs, 'Tab 顺序应为 工作概览 → 工作计划 → Agent 配置 → … → 工作日志');
    assert(html.indexOf('Agent 配置') >= 0);
  });

  await test('Agent 配置 Tab 展示使用说明、使用模型、Skill、工具与工作流', async function () {
    await w.AgentCenterPage.init();
    w.Views.actions.aiTeam['ac.tab']({ v: 'capability' });
    const html = pageHtml();
    assert(html.indexOf('使用说明') >= 0);
    assert(html.indexOf('使用模型') >= 0);
    assert(html.indexOf('今日执行') >= 0);
    assert(html.indexOf('已安装 Skill') >= 0);
    assert(html.indexOf('可用工具') >= 0);
    assert(html.indexOf('工作流模板') >= 0);
    assert(html.indexOf('测试状态') >= 0);
    /* 模型区块只回答「用哪个、能不能换」，不再有全公司可用性大表 */
    assert(html.indexOf('模型可用性') < 0, '不应再有模型可用性大表');
    assert(html.indexOf('切换模型') >= 0 || html.indexOf('跟随全局默认') >= 0, '要有换模型的入口或明确的跟随说明');
  });

  await test('消息与汇报 Tab 只从已连接渠道选，未连接明确标注', async function () {
    await w.AgentCenterPage.init();
    w.Views.actions.aiTeam['ac.tab']({ v: 'report' });
    const html = pageHtml();
    ['飞书', '钉钉', '企业微信', '不推送'].forEach(function (n) { assert(html.indexOf(n) >= 0, '缺少 ' + n); });
    assert(html.indexOf('未连接') >= 0, '未连接渠道必须标注');
    /* 未连接不能是死按钮：点一下要能直接打开该平台的连接配置 */
    assert(html.indexOf('未连接 · 去配置') >= 0, '未连接渠道要给出「去配置」入口');
    assert(html.indexOf('ac.channel.config') >= 0, '渠道卡片要有配置按钮');
    assert(html.indexOf('渠道推送') >= 0);
    assert(html.indexOf('当前配置预览') >= 0);
    assert(html.indexOf('不会真实发送') >= 0 || html.indexOf('只保存在工作台内') >= 0);
    ['今日完成任务', '业务核心指标', '异常问题与风险', '工作成果文件', '待人工审核事项', '下一步工作计划'].forEach(function (n) {
      assert(html.indexOf(n) >= 0, '缺少内容项 ' + n);
    });
  });

  await test('自动化 Tab 支持多条规则并显示下次执行', async function () {
    await w.AgentCenterPage.init();
    const created = await sandbox.fetch('/api/rpc', { body: JSON.stringify({ action: 'agentHub.automation.save',
      payload: { agentKey: 'chief', name: '每日运营巡检', prompt: '汇总今天的运营异常并生成待办', trigger: 'daily', time: '09:30' } }) });
    const r = await created.json();
    assert.strictEqual(r.ok, true);
    w.state && (w.AgentCenterPage.state.loading = false);
    await w.AgentCenterPage.init();
    w.Views.actions.aiTeam['ac.tab']({ v: 'automation' });
    const html = pageHtml();
    assert(html.indexOf('每日运营巡检') >= 0);
    assert(html.indexOf('下次执行') >= 0);
    assert(html.indexOf('立即运行') >= 0);
  });

  await test('消息与汇报 Tab 提供一日多次/指定星期/每月/ASIN变动四种新频率', async function () {
    await w.AgentCenterPage.init();
    w.Views.actions.aiTeam['ac.tab']({ v: 'report' });
    const html = pageHtml();
    ['每日多次', '每周（可多选星期）', '每月指定日期', 'ASIN 变动时'].forEach(function (n) {
      assert(html.indexOf(n) >= 0, '缺少汇报方式 ' + n);
    });
    assert(html.indexOf('验证 ASIN 变动推送') >= 0, '要有 ASIN 变动推送验证入口');
    assert(html.indexOf('amSchedBox') >= 0, '要有随时间方式切换的调度区');
  });

  await test('自动化抽屉含推送渠道/时机/对象与预览', async function () {
    await w.AgentCenterPage.init();
    w.Views.actions.aiTeam['ac.tab']({ v: 'automation' });
    w.Views.actions.aiTeam['ac.auto.new']();
    const html = els['modal-root'].innerHTML;
    assert(html.indexOf('执行后推送到办公软件') >= 0, '抽屉要有推送区块');
    assert(html.indexOf('amPushChannel') >= 0 && html.indexOf('amPushOn') >= 0 && html.indexOf('amPushTarget') >= 0,
      '缺少推送渠道/时机/对象控件');
    assert(html.indexOf('每次执行后都推送') >= 0 && html.indexOf('仅 ASIN 发生变动时') >= 0,
      '缺少推送时机选项');
    assert(html.indexOf('amPushPreview') >= 0, '缺少推送配置预览');
  });

  await test('运行日志 Tab 空态诚实，不编造成果', async function () {
    await w.AgentCenterPage.init();
    w.Views.actions.aiTeam['ac.tab']({ v: 'logs' });
    const html = pageHtml();
    assert(html.indexOf('运行日志') >= 0);
    assert(html.indexOf('还没有执行记录') >= 0 || html.indexOf('步骤') >= 0);
  });
}

(async function () {
  await backendSuite();
  await domSuite();
  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})().catch(function (e) {
  console.error('测试崩溃：', e);
  process.exit(1);
});
