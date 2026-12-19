/* AI 运营助手 · 主 Agent 引擎
 * 单一主 Agent：意图识别 → 任务拆解 → 工具选择 → 真实分步执行 → 结果汇总 → 成果归档。
 * 严格原则：
 *  1) 每个步骤只调用已注册的真实工具（agent-tools），不重写业务逻辑；
 *  2) 步骤状态/耗时/证据全部来自真实执行，不预设「思考中 / 已完成」假进度；
 *  3) 无数据源的步骤如实标注 no_source，不估算数字；
 *  4) 花积分（cost=mcp）与写操作（write=true）必须人工审批后才执行。
 */
'use strict';
const store = require('./store');
const U = require('./util');
const tools = require('./agent-tools');

function arr(x) { return Array.isArray(x) ? x : []; }
function clone(o) { return U.clone(o); }
function now() { return U.now(); }
function short(s, n) { const x = String(s === null || s === undefined ? '' : s).replace(/\s+/g, ' ').trim(); return x.length > (n || 120) ? x.slice(0, n || 120) + '…' : x; }

/* ---------------- 能力配置（原型中的 7 项 + 外部执行，默认关闭外部写） ---------------- */
const DEFAULT_CAPABILITIES = {
  productKnowledge: { name: '产品知识库', desc: '读取产品参数、卖点、说明书及FAQ', enabled: true },
  skills: { name: '运营 Skill', desc: '调用已开发的亚马逊专业技能', enabled: true },
  mcp: { name: '西柚 MCP', desc: '获取已验证支持的市场及关键词数据', enabled: true },
  python: { name: 'Python 数据处理', desc: '执行 Excel 分析、指标计算及文件生成', enabled: true },
  workflow: { name: '自动化工作流', desc: '执行工作台内已有的业务流程', enabled: true },
  policy: { name: '平台政策知识库', desc: '检索站点规则及合规要求', enabled: true },
  memory: { name: '长期运营记忆', desc: '保存运营目标及用户确认的业务经验', enabled: true },
  external: { name: '外部业务执行', desc: '授权后执行广告调整及商品操作（需审批）', enabled: false }
};
function capabilities() {
  const s = store.load();
  const saved = (s.agentCapabilities && s.agentCapabilities[0] && s.agentCapabilities[0].values) || {};
  const out = {};
  Object.keys(DEFAULT_CAPABILITIES).forEach(function (k) {
    out[k] = Object.assign({}, DEFAULT_CAPABILITIES[k], { enabled: saved[k] === undefined ? DEFAULT_CAPABILITIES[k].enabled : !!saved[k] });
  });
  return { ok: true, capabilities: out,
    note: '关闭某项能力后，依赖该能力的工具会被真正阻断；外部业务执行默认关闭，需显式开启且写操作仍需审批。' };
}
function saveCapabilities(values) {
  const s = store.load();
  const v = {};
  Object.keys(DEFAULT_CAPABILITIES).forEach(function (k) { v[k] = values && values[k] !== undefined ? !!values[k] : DEFAULT_CAPABILITIES[k].enabled; });
  s.agentCapabilities = [{ id: 'default', values: v, updatedAt: now() }];
  store.save(s);
  return { ok: true, capabilities: capabilities().capabilities };
}
function enabledFlags() {
  const c = capabilities().capabilities, out = {};
  Object.keys(c).forEach(function (k) { out[k] = c[k].enabled; });
  return out;
}

/* ---------------- 会话 ---------------- */
function sessionList() {
  const s = store.load();
  return { ok: true, sessions: arr(s.agentSessions).slice().sort(function (a, b) {
    return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
  }).map(function (x) {
    return { id: x.id, title: x.title, createdAt: x.createdAt, updatedAt: x.updatedAt,
      messageCount: arr(x.messages).length, pinned: !!x.pinned };
  }) };
}
function sessionCreate(p) {
  const s = store.load();
  const row = { id: U.id('ses'), title: short(p && p.title || '新会话', 40),
    createdAt: now(), updatedAt: now(), pinned: false, messages: [] };
  s.agentSessions = arr(s.agentSessions); s.agentSessions.unshift(row);
  store.save(s);
  return { ok: true, session: { id: row.id, title: row.title, createdAt: row.createdAt } };
}
function sessionGet(id) {
  const s = store.load();
  const x = arr(s.agentSessions).find(function (r) { return r.id === id; });
  if (!x) return { ok: false, error: '会话不存在' };
  return { ok: true, session: x };
}
function sessionRename(p) {
  const s = store.load();
  const x = arr(s.agentSessions).find(function (r) { return r.id === p.id; });
  if (!x) return { ok: false, error: '会话不存在' };
  x.title = short(p.title || x.title, 40); x.updatedAt = now(); store.save(s);
  return { ok: true, title: x.title };
}
function sessionPin(p) {
  const s = store.load();
  const x = arr(s.agentSessions).find(function (r) { return r.id === p.id; });
  if (!x) return { ok: false, error: '会话不存在' };
  x.pinned = !!p.pinned; x.updatedAt = now(); store.save(s);
  return { ok: true, pinned: x.pinned };
}
function sessionDelete(id) {
  const s = store.load();
  s.agentSessions = arr(s.agentSessions).filter(function (r) { return r.id !== id; });
  store.save(s);
  return { ok: true, deleted: id };
}
function pushMessage(sessionId, msg, stateArg) {
  const s = stateArg || store.load();
  const x = arr(s.agentSessions).find(function (r) { return r.id === sessionId; });
  if (!x) return null;
  const row = Object.assign({ id: U.id('msg'), at: now() }, msg);
  x.messages = arr(x.messages); x.messages.push(row); x.updatedAt = now();
  if (!stateArg) store.save(s);
  return row;
}

/* ---------------- 记忆管理 ---------------- */
function memoryList() {
  const s = store.load();
  return { ok: true, memories: arr(s.agentMemories).map(function (m) {
    return { id: m.id, type: m.type, text: m.text, scope: m.scope || 'global', createdAt: m.createdAt };
  }) };
}
function memoryAdd(p) {
  const text = short(p.text || '', 240);
  if (!text) return { ok: false, error: '记忆内容不能为空' };
  if (!enabledFlags().memory) return { ok: false, error: '长期运营记忆能力已关闭，无法保存' };
  const s = store.load();
  const row = { id: U.id('mem'), type: p.type || 'preference', text: text,
    scope: p.scope || 'global', createdAt: now() };
  s.agentMemories = arr(s.agentMemories); s.agentMemories.unshift(row); store.save(s);
  return { ok: true, memory: row };
}
function memoryRemove(id) {
  const s = store.load();
  s.agentMemories = arr(s.agentMemories).filter(function (x) { return x.id !== id; });
  store.save(s);
  return { ok: true, removed: id };
}

/* ---------------- 定时任务（保存配置 + 立即运行；真实触发依赖服务端 cron，见 note） ---------------- */
function scheduleList() {
  const s = store.load();
  return { ok: true, schedules: arr(s.agentSchedules).map(function (x) { return clone(x); }),
    note: '定时任务配置已持久化；自动触发需要服务端常驻调度器，当前提供「立即运行一次」并在运行后记录真实结果。' };
}
function scheduleCreate(p) {
  const text = short(p.prompt || '', 300);
  if (!text) return { ok: false, error: '任务指令不能为空' };
  const s = store.load();
  const row = { id: U.id('sch'), name: short(p.name || text, 40), prompt: text,
    time: String(p.time || '09:00').slice(0, 5), enabled: p.enabled !== false,
    lastRunAt: null, lastStatus: null, createdAt: now() };
  s.agentSchedules = arr(s.agentSchedules); s.agentSchedules.unshift(row); store.save(s);
  return { ok: true, schedule: row };
}
function scheduleToggle(p) {
  const s = store.load();
  const x = arr(s.agentSchedules).find(function (r) { return r.id === p.id; });
  if (!x) return { ok: false, error: '任务不存在' };
  x.enabled = !!p.enabled; store.save(s);
  return { ok: true, enabled: x.enabled };
}
function scheduleRemove(id) {
  const s = store.load();
  s.agentSchedules = arr(s.agentSchedules).filter(function (x) { return x.id !== id; });
  store.save(s);
  return { ok: true, removed: id };
}
function scheduleMarkRun(id, status) {
  const s = store.load();
  const x = arr(s.agentSchedules).find(function (r) { return r.id === id; });
  if (!x) return;
  x.lastRunAt = now(); x.lastStatus = status; store.save(s);
}

/* ---------------- 成果归档 ---------------- */
function artifactList(module) {
  const s = store.load();
  let rows = arr(s.agentArtifacts);
  if (module) rows = rows.filter(function (x) { return x.module === module; });
  return { ok: true, artifacts: rows.slice(0, 80).map(function (x) { return clone(x); }) };
}
function saveArtifact(p, stateArg) {
  const title = short(p.title || '未命名成果', 80);
  const content = String(p.content || '');
  if (!content) return { ok: false, error: '成果内容为空' };
  const s = stateArg || store.load();
  const row = { id: U.id('art'), title: title, kind: p.kind || 'report',
    module: p.module || 'AI 助手', asin: p.asin || null, product: p.product || null,
    content: content.slice(0, 200000), taskId: p.taskId || null, sessionId: p.sessionId || null,
    createdAt: now() };
  s.agentArtifacts = arr(s.agentArtifacts); s.agentArtifacts.unshift(row);
  if (s.agentArtifacts.length > 300) s.agentArtifacts = s.agentArtifacts.slice(0, 300);
  if (!stateArg) store.save(s);
  return { ok: true, artifact: { id: row.id, title: row.title, module: row.module, createdAt: row.createdAt } };
}

/* ---------------- 意图识别与任务拆解 ---------------- */
const SITE_MAP = { '日本': 'JP', '日本站': 'JP', 'jp': 'JP', '美国': 'US', '美国站': 'US', 'us': 'US',
  '英国': 'UK', '英国站': 'UK', 'uk': 'UK', '德国': 'DE', '德国站': 'DE', 'de': 'DE',
  '法国': 'FR', '法国站': 'FR', 'fr': 'FR' };
function parseScope(text, ctx) {
  const q = String(text || '');
  const scope = { site: null, days: null, asins: [], product: null, files: [],
    productRef: false, competitorRef: false, knowledgeRef: false, reportRef: false, skills: [], budgetCap: null };
  const siteM = q.match(/(日本站?|美国站?|英国站?|德国站?|法国站?|\b(?:JP|US|UK|DE|FR)\b)/i);
  if (siteM) scope.site = SITE_MAP[siteM[1].toLowerCase()] || SITE_MAP[siteM[1]] || siteM[1].toUpperCase();
  const daysM = q.match(/(近|最近|过去)?\s*(\d{1,3})\s*天/);
  if (daysM) scope.days = Math.min(Number(daysM[2]), 90);
  const asins = q.toUpperCase().match(/B0[A-Z0-9]{8}/g);
  if (asins) scope.asins = Array.from(new Set(asins));
  const budgetM = q.match(/(?:预算|上限|不超过|最多)\s*(\d{1,5})\s*(?:分|credits?|积分)?/i);
  if (budgetM) scope.budgetCap = Number(budgetM[1]);
  // @ 引用
  if (/@产品/.test(q)) scope.productRef = true;
  if (/@竞品/.test(q)) scope.competitorRef = true;
  if (/@知识库/.test(q)) scope.knowledgeRef = true;
  if (/@报表/.test(q)) scope.reportRef = true;
  const skillM = q.match(/\/(广告诊断|关键词调研|Listing优化|智能备货|经营周报|竞品分析|经营诊断)/g);
  if (skillM) scope.skills = skillM.map(function (x) { return x.slice(1); });
  const files = (ctx && ctx.files) || [];
  scope.files = files.slice();
  if (files.length) scope.product = files[0].name;
  return scope;
}

const INTENTS = [
  { id: 'diagnosis', test: /(销量|销售).*(下降|下跌|下滑|为什么|原因)|经营诊断|为什么.*(低|差|降)/, label: '跨模块经营诊断' },
  { id: 'ads', test: /广告|ACOS|TACOS|曝光|CTR|花费/, label: '广告诊断' },
  { id: 'listing', test: /listing|文案|五点|标题|转化.*描述/i, label: 'Listing 优化' },
  { id: 'competitor', test: /竞品|对手|调价|对手促销/, label: '竞品分析' },
  { id: 'keyword', test: /关键词|词库|ABA|搜索量|排名.*词/, label: '关键词分析' },
  { id: 'stock', test: /补货|库存|可售天数|缺货|断货|备货/, label: '智能备货' },
  // 周报优先于利润：避免「生成本周周报」被 /成本/ 跨界误匹配为利润测算
  { id: 'weekly', test: /周报|周总结|本周|上周/, label: '运营周报' },
  { id: 'profit', test: /利润|毛利|成本(?!周)|测算/, label: '利润测算' },
  { id: 'brief', test: /简报|今天.*(怎么样|情况)|总结|日报|待办|优先|异常/, label: '今日运营简报' },
  { id: 'quota', test: /额度|积分|credits|预算还剩/i, label: '额度查询' },
  { id: 'knowledge', test: /政策|规则|sop|知识库|怎么做|规范/i, label: '知识库检索' }
];
function detectIntent(q, scope) {
  if (scope.skills.length) {
    const map = { '广告诊断': 'ads', '关键词调研': 'keyword', 'Listing优化': 'listing', '智能备货': 'stock',
      '经营周报': 'weekly', '竞品分析': 'competitor', '经营诊断': 'diagnosis' };
    return { id: map[scope.skills[0]] || 'general', label: scope.skills[0] };
  }
  for (let i = 0; i < INTENTS.length; i++) if (INTENTS[i].test.test(q)) return { id: INTENTS[i].id, label: INTENTS[i].label };
  return { id: 'general', label: '通用运营问答' };
}

/* 步骤构造器 */
function step(label, tool, params, extra) {
  return Object.assign({ index: 0, label: label, tool: tool, params: params || {},
    status: 'pending', source: (tools.tool(tool) || {}).source || null,
    cost: (tools.tool(tool) || {}).cost || 0, write: !!(tools.tool(tool) || {}).write,
    startedAt: null, endedAt: null, durationMs: null, summary: '', evidence: [], output: null, error: null }, extra || {});
}
function planFor(intent, q, scope) {
  const site = scope.site || 'JP';
  const asin = scope.asins[0] || null;
  switch (intent.id) {
    case 'diagnosis':
      return { title: '跨模块经营诊断', view: 'diagnosis', steps: [
        step('识别任务及分析范围', 'business.overview', {}, { note: (site) + ' · ' + (scope.days ? scope.days + '天' : '近期') + ' · ' + intent.label, pure: true }),
        step('读取产品及销售数据', 'product.list', { asin: scope.asins[0] || undefined }),
        step('检查广告数据源', 'sync.status', {}),
        step('调用西柚 MCP 补证（需审批）', 'quota.check', {}, { approvalHint: '补证会消耗积分，先查询额度' }),
        step('执行跨模块异常诊断', 'business.overview', {}),
        step('生成优化方案', 'knowledge.search', { query: 'listing 优化 诊断', scope: 'sop' }),
        step('保存分析成果', 'output.artifact.save', { title: '经营诊断方案', kind: 'report', module: 'AI Listing 诊断' })
      ]};
    case 'ads':
      return { title: '广告诊断', view: 'ads', steps: [
        step('检查广告数据源', 'sync.status', {}),
        step('读取经营概览中的广告指标', 'business.overview', {}),
        step('生成广告诊断结论', 'knowledge.search', { query: '广告 ACOS TACOS 优化', scope: 'sop' }),
        step('保存诊断成果', 'output.artifact.save', { title: '广告诊断结论', kind: 'report', module: '广告分析' })
      ]};
    case 'listing':
      return { title: 'Listing 优化', view: 'diagnosis', steps: [
        step('读取 Listing 诊断发现', 'diagnosis.findings', { asin: scope.asins[0] || undefined }),
        step('检索 Listing 优化 SOP', 'knowledge.search', { query: 'listing 五点 标题 优化', scope: 'sop' }),
        step('保存文案建议', 'output.artifact.save', { title: 'Listing 优化建议', kind: 'copy', module: 'AI Listing 诊断', asin: asin })
      ]};
    case 'competitor':
      return { title: '竞品分析', view: 'competitor', steps: [
        step('读取竞品对标数据', 'competitor.state', { asin: scope.asins[0] || undefined }),
        step('读取关联产品库', 'product.list', {}),
        step('生成竞品分析结论', 'knowledge.search', { query: '竞品 对标 调价 促销', scope: 'sop' }),
        step('保存分析成果', 'output.artifact.save', { title: '竞品分析结论', kind: 'report', module: '竞品对标' })
      ]};
    case 'keyword':
      return { title: '关键词分析', view: 'keyword-research', steps: [
        step('读取关键词词库', 'keyword.state', { limit: 200 }),
        step('检查词库字段覆盖', 'keyword.state', { limit: 20 }),
        step('保存分析成果', 'output.artifact.save', { title: '关键词分析结论', kind: 'report', module: '关键词分析' })
      ]};
    case 'stock':
      return { title: '智能备货', view: 'data', steps: [
        step('检查库存数据源', 'sync.status', {}),
        step('读取产品库', 'product.list', {}),
        step('保存备货评估', 'output.artifact.save', { title: '备货评估', kind: 'report', module: '库存与利润' })
      ]};
    case 'profit':
      return { title: '利润测算', view: 'selection-profit', steps: [
        step('读取选品与利润数据', 'selection.state', {}),
        step('检索利润测算 SOP', 'knowledge.search', { query: '利润 毛利 头程 测算', scope: 'sop' }),
        step('保存测算结论', 'output.artifact.save', { title: '利润测算结论', kind: 'table', module: '库存与利润' })
      ]};
    case 'weekly':
      return { title: '运营周报', view: 'home', steps: [
        step('读取经营概览', 'business.overview', {}),
        step('检索运营 SOP', 'knowledge.search', { query: '运营 周报 SOP', scope: 'sop' }),
        step('保存周报', 'output.artifact.save', { title: '运营周报', kind: 'report', module: '运营报表' })
      ]};
    case 'brief':
      return { title: '今日运营简报', view: 'home', steps: [
        step('读取经营概览与待办', 'business.overview', {}),
        step('读取高优先级待办', 'business.todos', { priority: 'P1' }),
        step('保存简报', 'output.artifact.save', { title: '今日运营简报', kind: 'report', module: '运营报表' })
      ]};
    case 'quota':
      return { title: '额度查询', view: 'modelconfig', steps: [
        step('查询西柚额度（免费）', 'quota.check', {}),
        step('读取同步状态', 'sync.status', {})
      ]};
    case 'knowledge':
      return { title: '知识库检索', view: 'data', steps: [
        step('检索真实知识条目', 'knowledge.search', { query: q, scope: 'all' })
      ]};
    default:
      return { title: '运营问答', view: 'home', steps: [
        step('识别能力边界', 'business.overview', {}, { pure: true }),
        step('检索相关知识', 'knowledge.search', { query: q, scope: 'all' })
      ]};
  }
}

/* ---------------- 任务创建 / 执行 / 审批 ---------------- */
/* 明确指定助手时，以助手职责决定意图：避免问题文本里出现「广告花费」就被判成广告任务 */
const AGENT_INTENT = { profit: 'profit', ads: 'ads', listing: 'listing', keyword: 'keyword',
  ops: 'diagnosis', product: 'competitor', chief: 'brief', service: 'general' };

function taskCreate(p) {
  const question = String(p.question || '').trim();
  if (!question) return { ok: false, error: '请输入运营需求' };
  const ctx = { files: arr(p.files), capabilities: enabledFlags() };
  const scope = parseScope(question, ctx);
  let intent = detectIntent(question, scope);
  const forced = p.agentId && AGENT_INTENT[p.agentId];
  if (forced) {
    const def = INTENTS.find(function (x) { return x.id === forced; });
    if (def) intent = { id: def.id, label: def.label };
  }
  const plan = planFor(intent, question, scope);
  plan.steps.forEach(function (s, i) { s.index = i; });
  const s = store.load();
  const task = { id: U.id('task'), sessionId: p.sessionId || null, agentId: p.agentId || null, question: question,
    actor: String(p._actor || p.actor || '').slice(0, 20),
    intent: intent, scope: scope, title: plan.title, view: plan.view,
    status: 'running', steps: plan.steps, answer: '', followups: [],
    approval: null, createdAt: now(), updatedAt: now() };
  s.agentTasks = arr(s.agentTasks); s.agentTasks.unshift(task); store.save(s);
  const pub = publicTask(task);
  return { ok: true, task: pub };
}
function publicTask(t) {
  return { id: t.id, sessionId: t.sessionId, agentId: t.agentId || null, question: t.question, intent: t.intent,
    title: t.title, view: t.view, scope: t.scope, status: t.status, steps: t.steps,
    answer: t.answer, followups: t.followups, approval: t.approval,
    createdAt: t.createdAt, updatedAt: t.updatedAt };
}
function taskGet(id) {
  const s = store.load();
  const t = arr(s.agentTasks).find(function (x) { return x.id === id; });
  if (!t) return { ok: false, error: '任务不存在' };
  return { ok: true, task: publicTask(t) };
}
function taskList(sessionId) {
  const s = store.load();
  let rows = arr(s.agentTasks);
  if (sessionId) rows = rows.filter(function (x) { return x.sessionId === sessionId; });
  return { ok: true, tasks: rows.slice(0, 40).map(publicTask) };
}

/* 执行单步：前端驱动逐步调用，保证「看到真实执行」 */
async function taskStep(p) {
  const s = store.load();
  const t = arr(s.agentTasks).find(function (x) { return x.id === p.taskId; });
  if (!t) return { ok: false, error: '任务不存在' };
  if (t.status === 'cancelled' || t.status === 'done') return { ok: true, task: publicTask(t) };
  const index = Number(p.index);
  const st = t.steps[index];
  if (!st || st.status === 'done' || st.status === 'skipped') return { ok: true, task: publicTask(t) };

  const decision = p.decision || null; // 'approve' | 'reject'
  const needApproval = (st.cost === 'mcp' || st.write) && !st.pure;
  if (needApproval && !st.approved && decision !== 'approve' && decision !== 'reject') {
    st.status = 'awaiting_approval';
    t.status = 'awaiting_approval';
    t.approval = { stepIndex: index, tool: st.tool, label: st.label, cost: st.cost, write: st.write,
      reason: st.cost === 'mcp' ? '该步骤会调用西柚 MCP 并消耗积分，请确认预算上限' :
        '该步骤会写入业务数据，请确认后执行',
      budgetCap: t.scope.budgetCap || null };
    t.updatedAt = now(); store.save(s);
    return { ok: true, task: publicTask(t), awaitingApproval: true };
  }
  if (decision === 'reject') {
    st.status = 'skipped'; st.summary = '用户拒绝了此步骤，未执行。'; st.endedAt = now(); st.durationMs = 0;
    t.approval = null; t.status = 'running'; t.updatedAt = now(); store.save(s);
    return { ok: true, task: publicTask(t) };
  }
  if (decision === 'approve') { st.approved = true; t.approval = null; t.status = 'running'; }

  // 真正执行
  st.status = 'running'; st.startedAt = now(); t.status = 'running'; t.updatedAt = now(); store.save(s);
  const t0 = Date.now();
  const caps = enabledFlags();
  const ctx = { capabilities: caps, files: arr(t.scope.files) };
  let r;
  if (st.pure) {
    r = { ok: true, summary: st.note || ('已识别：' + st.label), data: null, evidence: [] };
  } else if (st.tool === 'output.artifact.save') {
    const content = buildArtifactContent(t, s, st.params.title || t.title);
    r = await tools.runTool(st.tool, Object.assign({}, st.params, {
      content: content, sessionId: t.sessionId, taskId: t.id,
      asin: st.params.asin || (t.scope.asins[0] || null)
    }), ctx);
    // 真正写入成果库（工具的 run 只返回待归档内容，落库在这里统一完成）
    if (r.ok) {
      const a = saveArtifact({ title: st.params.title || t.title, kind: st.params.kind || 'report',
        module: st.params.module || t.title, content: content, taskId: t.id, sessionId: t.sessionId,
        asin: st.params.asin || (t.scope.asins[0] || null) }, s);
      r.data = a.artifact || null;
      r.summary = (a.artifact ? '成果「' + a.artifact.title + '」已归档到「' + a.artifact.module + '」' : r.summary);
    }
  } else {
    r = await tools.runTool(st.tool, st.params, ctx);
  }
  const ms = Date.now() - t0;
  st.endedAt = now(); st.durationMs = ms;
  st.output = r.data || null;
  st.evidence = arr(r.evidence);
  st.noSource = !!r.noSource;
  if (r.ok) {
    st.status = 'done'; st.summary = short(r.summary || '执行完成', 240);
  } else {
    st.status = 'failed'; st.error = r.error || '工具执行失败'; st.summary = '执行失败：' + short(st.error, 160);
  }
  t.updatedAt = now();
  // 终态判定：所有步骤都到达 done / skipped / failed 之一即视为执行结束（失败步骤在答案中如实列出，可重试）
  const allDone = t.steps.every(function (x) { return ['done', 'skipped', 'failed'].indexOf(x.status) >= 0; });
  if (allDone) {
    t.status = 'done';
    t.answer = buildAnswer(t);
    t.followups = buildFollowups(t);
    if (t.sessionId) pushMessage(t.sessionId, { role: 'user', text: t.question }, s);
    if (t.sessionId) pushMessage(t.sessionId, { role: 'assistant', text: t.answer, taskId: t.id }, s);
  }
  store.save(s);
  return { ok: true, task: publicTask(t) };
}

function buildArtifactContent(t, s, artifactTitle) {
  const lines = ['# ' + (artifactTitle || t.title), '', '生成时间：' + now(), '问题：' + t.question,
    '识别意图：' + t.intent.label, '分析范围：' + [t.scope.site || '未指定站点',
      t.scope.days ? t.scope.days + '天' : null, t.scope.asins.join('、') || null].filter(Boolean).join(' · '), ''];
  t.steps.forEach(function (st) {
    lines.push('## ' + st.label);
    lines.push('状态：' + st.status + '；工具：' + st.tool + '；耗时：' + (st.durationMs === null ? '—' : st.durationMs + 'ms') + '；来源：' + (st.source || '—'));
    lines.push(st.summary || '—');
    arr(st.evidence).forEach(function (e) { lines.push('- ' + e); });
    if (st.error) lines.push('错误：' + st.error);
    lines.push('');
  });
  lines.push('> 数据边界：全部结论来自工作台已落库的真实数据与已授权接口；无来源字段标注「未接入 / 无数据源」，不做估算。');
  return lines.join('\n');
}
function buildAnswer(t) {
  const done = t.steps.filter(function (x) { return x.status === 'done'; });
  const noSrc = t.steps.filter(function (x) { return x.noSource; });
  const failed = t.steps.filter(function (x) { return x.status === 'failed'; });
  const skipped = t.steps.filter(function (x) { return x.status === 'skipped'; });
  const lines = ['任务「' + t.title + '」已执行完成（' + done.length + '/' + t.steps.length + ' 步成功）。', ''];
  done.forEach(function (st) {
    lines.push('· ' + st.label + '：' + st.summary + '（来源：' + (st.source || '—') + '，耗时 ' + st.durationMs + 'ms）');
  });
  if (noSrc.length) {
    lines.push('', '数据边界：以下环节未接入真实数据源，未做估算——');
    noSrc.forEach(function (st) { lines.push('· ' + st.label + '：' + st.summary); });
  }
  if (failed.length) { lines.push('', '执行失败的步骤：'); failed.forEach(function (st) { lines.push('· ' + st.label + '：' + st.error); }); }
  if (skipped.length) { lines.push('', '已跳过的步骤：'); skipped.forEach(function (st) { lines.push('· ' + st.label + '：' + st.summary); }); }
  const arts = done.filter(function (x) { return x.tool === 'output.artifact.save' && x.output; });
  if (arts.length) lines.push('', '成果已归档：' + arts.map(function (x) { return '「' + ((x.output && x.output.title) || '') + '」'; }).join('、'));
  lines.push('', '说明：以上均为真实工具执行结果，无 Mock 数据；缺失数据已明确标注，不会用估算值替代。');
  return lines.join('\n');
}
function buildFollowups(t) {
  const map = { diagnosis: ['帮我检查所有商品的广告表现', '最近竞品的促销策略有什么变化？'],
    ads: ['销售报表未接入，怎么导入？', '生成今日运营简报'],
    listing: ['读取这条 Listing 的诊断发现', '生成 Listing 优化建议'],
    competitor: ['最近竞品有哪些价格变化？', '分析关键词排名'],
    keyword: ['查看词库字段覆盖', '导出关键词报告'],
    stock: ['库存报表未接入，怎么导入？', '查看待办优先级'],
    profit: ['读取选品利润场景', '查看头程测算规则'],
    weekly: ['生成今日运营简报', '查看待办优先级'],
    brief: ['哪些待办最优先？', '生成今日运营周报'] };
  return (map[t.intent.id] || ['帮我总结今天的运营情况', '查询西柚额度']).slice(0, 4);
}

async function taskControl(p) {
  const s = store.load();
  const t = arr(s.agentTasks).find(function (x) { return x.id === p.taskId; });
  if (!t) return { ok: false, error: '任务不存在' };
  const act = p.action; // pause | cancel | retry
  if (act === 'cancel') {
    t.status = 'cancelled'; t.steps.forEach(function (st) { if (st.status === 'pending' || st.status === 'awaiting_approval') st.status = 'skipped'; });
    t.approval = null;
  } else if (act === 'pause') {
    t.status = 'paused';
  } else if (act === 'resume') {
    t.status = 'running';
  } else if (act === 'retry') {
    const st = t.steps[Number(p.index)];
    if (!st) return { ok: false, error: '步骤不存在' };
    st.status = 'pending'; st.error = null; st.summary = ''; st.approved = false;
    t.status = 'running';
  } else return { ok: false, error: '未知操作：' + act };
  t.updatedAt = now(); store.save(s);
  return { ok: true, task: publicTask(t) };
}

function suggestions() {
  return { ok: true, suggestions: [
    '帮我分析最近7天销量下降的原因，并生成优化方案',
    '帮我检查所有商品的广告表现',
    '最近竞品的促销策略有什么变化？',
    '哪些产品需要补货？',
    '生成本周日本站运营周报',
    '查看西柚 MCP 剩余额度',
    '查询关键词词库字段覆盖'
  ], note: '这些是真实可执行的任务模板，点击后会创建任务并逐步调用工作台工具。' };
}

/* 供定时任务调用：创建任务并同步执行所有非审批步骤 */
async function runScheduled(prompt) {
  const created = taskCreate({ question: prompt });
  if (!created.ok) return created;
  const id = created.task.id;
  for (let i = 0; i < created.task.steps.length; i++) {
    const r = await taskStep({ taskId: id, index: i });
    if (r.awaitingApproval) return { ok: true, task: r.task, pausedForApproval: true };
  }
  const final = taskGet(id);
  return { ok: true, task: final.task };
}

module.exports = {
  capabilities, saveCapabilities,
  sessionList, sessionCreate, sessionGet, sessionRename, sessionPin, sessionDelete,
  memoryList, memoryAdd, memoryRemove,
  scheduleList, scheduleCreate, scheduleToggle, scheduleRemove, scheduleMarkRun,
  artifactList, saveArtifact,
  taskCreate, taskGet, taskList, taskStep, taskControl, suggestions, runScheduled,
  parseScope, detectIntent, planFor
};
