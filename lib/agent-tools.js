/* AI 运营助手 · 统一工具中心
 * 把工作台已有业务能力封装为「有明确输入输出 Schema」的可调用工具。
 * 每个工具的 run 只做两件事：调用现有真实业务接口 + 整理真实返回；不重写业务逻辑，不生成假数据。
 * cost 字段：0=纯本地读取不花积分；mcp=会触发西柚 MCP（需预算确认/审批）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const store = require('./store');
const U = require('./util');
const home = require('./home');
const userKb = require('./knowledge-base');

const KR_ROOT = path.join(__dirname, '..', 'keyword-research');

function arr(x) { return Array.isArray(x) ? x : []; }
function ok(data, summary, evidence) {
  return { ok: true, summary: summary || '', data: data || null, evidence: evidence || [] };
}
function fail(error) { return { ok: false, error: String(error || '工具执行失败'), data: null, evidence: [] }; }
function noSource(summary, evidence) {
  return { ok: true, summary: summary, data: { noSource: true }, evidence: evidence || [], noSource: true };
}

/* ---------------- 工具定义 ----------------
 * id / name / group / description / inputSchema / outputSchema / source / cost / write / capability
 * capability 对应能力开关；write=true 或 cost=mcp 的工具执行前需要人工审批。
 */
const TOOLS = [
  {
    id: 'business.overview', name: '经营概览', group: '数据读取',
    description: '读取首页经营概览：真实指标、待办、自动简报、同步状态。不花积分。',
    inputSchema: { type: 'object', properties: {}, required: [] },
    outputSchema: { metrics: 'array', todos: 'array', brief: 'array', sync: 'array' },
    source: '工作台真实落库数据', cost: 0, write: false, capability: 'knowledge'
  },
  {
    id: 'business.todos', name: '待办查询', group: '数据读取',
    description: '读取今日自动生成的运营待办，可按优先级筛选。不花积分。',
    inputSchema: { type: 'object', properties: { priority: { type: 'string', enum: ['P1', 'P2', 'P3', 'ALL'] } }, required: [] },
    outputSchema: { todos: 'array' },
    source: '首页自动待办引擎', cost: 0, write: false, capability: 'knowledge'
  },
  {
    id: 'product.list', name: '产品库引用', group: '数据读取',
    description: '读取已录入的监控产品与关联竞品（@产品/@竞品 指令底层工具）。不花积分。',
    inputSchema: { type: 'object', properties: { asin: { type: 'string' }, group: { type: 'string' } }, required: [] },
    outputSchema: { products: 'array' },
    source: '商品管理（本地真实录入）', cost: 0, write: false, capability: 'knowledge'
  },
  {
    id: 'inspection.anomalies', name: '巡检异常查询', group: '数据读取',
    description: '读取 Listing 巡检真实异常与历史快照。不花积分。',
    inputSchema: { type: 'object', properties: { asin: { type: 'string' } }, required: [] },
    outputSchema: { anomalies: 'array' },
    source: 'Listing 巡检 / 西柚 MCP', cost: 0, write: false, capability: 'knowledge'
  },
  {
    id: 'diagnosis.findings', name: 'Listing 诊断发现', group: '数据读取',
    description: '读取已完成的 Listing 诊断任务、九章发现与待审建议。不花积分。',
    inputSchema: { type: 'object', properties: { asin: { type: 'string' } }, required: [] },
    outputSchema: { tasks: 'array', findings: 'array' },
    source: 'AI Listing 诊断 / 西柚 MCP', cost: 0, write: false, capability: 'skills'
  },
  {
    id: 'competitor.state', name: '竞品对标数据', group: '数据读取',
    description: '读取竞品对标组、真实采集历史与人工判断。不花积分。',
    inputSchema: { type: 'object', properties: { asin: { type: 'string' } }, required: [] },
    outputSchema: { groups: 'array', history: 'array', notes: 'array' },
    source: '竞品对标中心 / 西柚 MCP', cost: 0, write: false, capability: 'skills'
  },
  {
    id: 'keyword.state', name: '关键词词库', group: '数据读取',
    description: '读取新品关键词调研真实词库、字段覆盖与积分明细。不花积分。',
    inputSchema: { type: 'object', properties: { category: { type: 'string' }, limit: { type: 'integer' } }, required: [] },
    outputSchema: { rows: 'array', summary: 'object' },
    source: '新品关键词调研 / 西柚 MCP', cost: 0, write: false, capability: 'skills'
  },
  {
    id: 'selection.state', name: '选品与利润数据', group: '数据读取',
    description: '读取选品任务、候选商品、利润测算场景。不花积分。',
    inputSchema: { type: 'object', properties: { taskId: { type: 'string' } }, required: [] },
    outputSchema: { tasks: 'array', products: 'array', profit: 'array' },
    source: 'AI 选品工作台（本地真实数据）', cost: 0, write: false, capability: 'skills'
  },
  {
    id: 'reports.today', name: '运营报表', group: '数据读取',
    description: '生成今日巡检报告（监控数、异常、AI 建议）。不花积分。',
    inputSchema: { type: 'object', properties: {}, required: [] },
    outputSchema: { report: 'object' },
    source: 'Listing 巡检报告', cost: 0, write: false, capability: 'knowledge'
  },
  {
    id: 'sync.status', name: '数据同步状态', group: '数据读取',
    description: '读取西柚 MCP、销售/广告/库存报表等数据源的连接与更新时间。不花积分。',
    inputSchema: { type: 'object', properties: {}, required: [] },
    outputSchema: { sources: 'array' },
    source: '首页数据同步状态', cost: 0, write: false, capability: 'knowledge'
  },
  {
    id: 'quota.check', name: '额度查询', group: 'MCP 能力',
    description: '查询西柚 MCP 积分额度（免费接口，不消耗积分）。花积分调用前必须先查额度。',
    inputSchema: { type: 'object', properties: {}, required: [] },
    outputSchema: { quota: 'object' },
    source: '西柚 MCP get_account_credit_quota（免费）', cost: 0, write: false, capability: 'mcp'
  },
  {
    id: 'file.parse', name: '文件解析', group: '文件与知识',
    description: '读取并解析用户上传的报表/资料（CSV 逐行解析，图片与 PDF 记录元信息，不虚构内容）。不花积分。',
    inputSchema: { type: 'object', properties: { fileId: { type: 'string' } }, required: ['fileId'] },
    outputSchema: { name: 'string', rows: 'array', preview: 'string' },
    source: '用户真实上传文件', cost: 0, write: false, capability: 'files'
  },
  {
    id: 'knowledge.search', name: '知识库检索', group: '文件与知识',
    description: '检索平台政策、运营 SOP、产品知识以及「商品与知识库管理」中用户导入的真实资料片段，不联网编造。不花积分。',
    inputSchema: { type: 'object', properties: { query: { type: 'string' }, scope: { type: 'string', enum: ['policy', 'sop', 'product', 'user', 'all'] } }, required: ['query'] },
    outputSchema: { hits: 'array' },
    source: '工作台真实文档、业务规则与用户知识库', cost: 0, write: false, capability: 'knowledge'
  },
  {
    id: 'workflow.keyword.research', name: '关键词调研工作流', group: '工作流执行',
    description: '执行新品关键词调研（会消耗西柚积分，必须用户确认预算上限后执行）。',
    inputSchema: { type: 'object', properties: { asin: { type: 'string' }, site: { type: 'string' }, cap: { type: 'integer' } }, required: ['asin', 'site', 'cap'] },
    outputSchema: { result: 'object' },
    source: '西柚 MCP get_asin_keywords / get_keyword_info', cost: 'mcp', write: true, capability: 'workflow'
  },
  {
    id: 'workflow.diagnosis', name: 'Listing 诊断工作流', group: '工作流执行',
    description: '对指定 ASIN 启动真实 Listing 诊断（会消耗西柚积分，需确认预算）。',
    inputSchema: { type: 'object', properties: { asin: { type: 'string' }, site: { type: 'string' }, mode: { type: 'string' } }, required: ['asin', 'site'] },
    outputSchema: { task: 'object' },
    source: '西柚 MCP + 诊断规则引擎', cost: 'mcp', write: true, capability: 'workflow'
  },
  {
    id: 'workflow.inspection', name: 'Listing 巡检工作流', group: '工作流执行',
    description: '对监控商品执行真实巡检采集（会消耗西柚积分，需确认预算）。',
    inputSchema: { type: 'object', properties: { asins: { type: 'array' }, cap: { type: 'integer' } }, required: [] },
    outputSchema: { results: 'array' },
    source: '西柚 MCP', cost: 'mcp', write: true, capability: 'workflow'
  },
  {
    id: 'workflow.competitor.collect', name: '竞品采集工作流', group: '工作流执行',
    description: '对竞品对标组执行真实采集（会消耗西柚积分，需确认预算）。',
    inputSchema: { type: 'object', properties: { groupId: { type: 'string' }, cap: { type: 'integer' } }, required: ['groupId'] },
    outputSchema: { results: 'array' },
    source: '西柚 MCP', cost: 'mcp', write: true, capability: 'workflow'
  },
  {
    id: 'listing.compliance.audit', name: 'Listing 与 A+ 合规审核', group: 'Listing 能力',
    description: '按 Amazon Listing/图片/A+ 规范审核一个 Listing 项目的文案、7 张商品图片与 A+ 模块，输出红色/黄色问题、证据要求与发布建议。只读，不花积分。',
    inputSchema: { type: 'object', properties: { projectId: { type: 'string' } }, required: ['projectId'] },
    outputSchema: { summary: 'object', findings: 'array' },
    source: 'Skill：amazon-listing-a-plus-compliance（本地规则引擎）', cost: 0, write: false, capability: 'listing'
  },
  {
    id: 'output.artifact.save', name: '成果归档', group: '成果交付',
    description: '把分析结果保存为成果（报告/表格/文案），关联到产品与业务模块。不花积分。',
    inputSchema: { type: 'object', properties: { title: { type: 'string' }, kind: { type: 'string' }, content: { type: 'string' }, module: { type: 'string' }, asin: { type: 'string' } }, required: ['title', 'content'] },
    outputSchema: { artifact: 'object' },
    source: '工作台成果库', cost: 0, write: false, capability: 'workflow'
  },

  /* ---------- 业务数据写入（让 Agent 能真正改数据，而不只是看） ---------- */
  {
    id: 'project.list', name: '查询 Listing 项目', group: '业务写入',
    description: '查询 Listing 生成项目列表（名称、阶段、站点、更新时间）。不花积分。',
    inputSchema: { type: 'object', properties: { keyword: { type: 'string' } }, required: [] },
    outputSchema: { projects: 'array' },
    source: 'Listing 生成 / 本地真实项目', cost: 0, write: false, capability: 'listing'
  },
  {
    id: 'project.create', name: '新建 Listing 项目', group: '业务写入',
    description: '新建一个 Listing 生成项目并返回项目 ID。属于写操作，需要用户确认。',
    inputSchema: { type: 'object', properties: { name: { type: 'string' }, site: { type: 'string' } }, required: ['name'] },
    outputSchema: { project: 'object' },
    source: 'Listing 生成 / 本地真实项目', cost: 0, write: true, capability: 'listing'
  },
  {
    id: 'project.detail', name: '读取项目详情', group: '业务写入',
    description: '读取某个 Listing 项目的事实、卖点、各站点文案、图片计划、A+ 与审核状态。不花积分。',
    inputSchema: { type: 'object', properties: { projectId: { type: 'string' }, site: { type: 'string' } }, required: ['projectId'] },
    outputSchema: { project: 'object', fact: 'object', points: 'array', copies: 'array', images: 'array', aplus: 'array' },
    source: 'Listing 生成 / 本地真实项目', cost: 0, write: false, capability: 'listing'
  },
  {
    id: 'copy.update', name: '修改站点文案', group: '业务写入',
    description: '修改某站点 Listing 的标题/五点/描述/Search Terms，只改传入的字段并保存。属于写操作。',
    inputSchema: { type: 'object', properties: { projectId: { type: 'string' }, site: { type: 'string' },
      title: { type: 'string' }, bullets: { type: 'array' }, description: { type: 'string' }, searchTerms: { type: 'string' } },
      required: ['projectId', 'site'] },
    outputSchema: { copy: 'object' },
    source: 'Listing 生成 / 本地真实项目', cost: 0, write: true, capability: 'listing'
  },
  {
    id: 'points.update', name: '修改卖点', group: '业务写入',
    description: '整体替换某项目的卖点列表。属于写操作。',
    inputSchema: { type: 'object', properties: { projectId: { type: 'string' },
      items: { type: 'array', description: '[{text,type}]' } }, required: ['projectId', 'items'] },
    outputSchema: { points: 'object' },
    source: 'Listing 生成 / 本地真实项目', cost: 0, write: true, capability: 'listing'
  },
  {
    id: 'image.update', name: '修改图片策划', group: '业务写入',
    description: '修改第 N 张商品图的策划（主题/重点/画面/文案/提示词），不动已出好的图。属于写操作。',
    inputSchema: { type: 'object', properties: { projectId: { type: 'string' }, index: { type: 'integer' },
      theme: { type: 'string' }, focus: { type: 'string' }, visual: { type: 'string' },
      caption: { type: 'string' }, prompt: { type: 'string' } }, required: ['projectId', 'index'] },
    outputSchema: { plan: 'object' },
    source: 'Listing 生成 / 本地真实项目', cost: 0, write: true, capability: 'listing'
  },
  {
    id: 'aplus.update', name: '修改 A+ 模块', group: '业务写入',
    description: '修改 A+ 第 N 个模块的标题/正文/图片说明/提示词。属于写操作。',
    inputSchema: { type: 'object', properties: { projectId: { type: 'string' }, index: { type: 'integer' },
      title: { type: 'string' }, body: { type: 'string' }, imageBrief: { type: 'string' }, prompt: { type: 'string' } },
      required: ['projectId', 'index'] },
    outputSchema: { plan: 'object' },
    source: 'Listing 生成 / 本地真实项目', cost: 0, write: true, capability: 'listing'
  },

  /* ---------- 工作空间控制：让 Agent 能主动切页/定位内容 ---------- */
  {
    id: 'workspace.open', name: '打开工作空间页面', group: '工作空间',
    description: '让前端切换到指定业务页面并可选定位到某个模块，用于"把它打开给我看"。不花积分。',
    inputSchema: { type: 'object', properties: {
      view: { type: 'string', description: '页面：monitor|competitor-monitor|listing|keyword-monitor|inventory|analytics|selection|ai-assistant' },
      stage: { type: 'string' }, projectId: { type: 'string' }, focus: { type: 'string' } }, required: ['view'] },
    outputSchema: { opened: 'object' },
    source: '前端受控导航（非任意 JS）', cost: 0, write: false, capability: 'workflow'
  },
  {
    id: 'workspace.focus', name: '定位并高亮内容', group: '工作空间',
    description: '在当前页面把指定模块滚动到视野并高亮，用于回答"给我看看第三张图"。不花积分。',
    inputSchema: { type: 'object', properties: { target: { type: 'string' }, index: { type: 'integer' } }, required: ['target'] },
    outputSchema: { focused: 'object' },
    source: '前端受控定位（非任意 JS）', cost: 0, write: false, capability: 'workflow'
  },

  /* ---------- 选品能力 ---------- */
  {
    /* 注意：原 id 也叫 selection.state，与上面「数据读取」组的工具重名，
       导致 TOOLS() 里两条同 id、TOOL_MAP 与 switch 命中不一致（项目概览分支永远不会执行）。
       这里改为唯一 id：selection.project.overview。 */
    id: 'selection.project.overview', name: '选品项目概览', group: '选品能力',
    description: '读取选品项目的真实状态：选品任务、候选产品池、规则集。不花积分。',
    inputSchema: { type: 'object', properties: { taskId: { type: 'string' } }, required: [] },
    outputSchema: { tasks: 'array', products: 'array', templates: 'array' },
    source: 'AI 选品工作台（本地真实数据）', cost: 0, write: false, capability: 'workflow'
  },
  {
    id: 'selection.task.create', name: '新建选品任务', group: '选品能力',
    description: '按选品条件（站点、类目、目标售价、利润率等）新建一个选品任务。属于写操作。',
    inputSchema: { type: 'object', properties: { name: { type: 'string' }, site: { type: 'string' },
      category: { type: 'string' }, priceMin: { type: 'number' }, priceMax: { type: 'number' },
      profitRate: { type: 'number' } }, required: ['name'] },
    outputSchema: { task: 'object' },
    source: 'AI 选品工作台', cost: 0, write: true, capability: 'workflow'
  },
  {
    id: 'selection.profit.calculate', name: '利润测算', group: '选品能力',
    description: '按采购成本、运费、佣金等计算单件总成本、毛利、毛利率、盈亏平衡售价。不花积分。',
    inputSchema: { type: 'object', properties: {
      price: { type: 'number' }, cost: { type: 'number' }, shipping: { type: 'number' },
      fbaFee: { type: 'number' }, referralRate: { type: 'number' } }, required: ['price', 'cost'] },
    outputSchema: { profit: 'object' },
    source: '选品规则引擎（确定性计算）', cost: 0, write: false, capability: 'workflow'
  },
  {
    id: 'selection.category.screen', name: '类目筛选', group: '选品能力',
    description: '按类目与规则筛选候选市场，返回符合条件的类目列表。不花积分。',
    inputSchema: { type: 'object', properties: { keyword: { type: 'string' }, site: { type: 'string' } }, required: [] },
    outputSchema: { categories: 'array' },
    source: '选品规则引擎 + 已导入类目数据', cost: 0, write: false, capability: 'workflow'
  },
  {
    id: 'selection.product.filter', name: '候选产品筛选', group: '选品能力',
    description: '按选品条件筛选候选产品池，返回通过筛选的产品。不花积分。',
    inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, site: { type: 'string' } }, required: [] },
    outputSchema: { products: 'array' },
    source: 'AI 选品工作台', cost: 0, write: false, capability: 'workflow'
  },
  {
    id: 'selection.keyword.search', name: '选品关键词查询', group: '选品能力',
    description: '查询某类目的关键词机会（搜索量、竞争度排序）。不花积分。',
    inputSchema: { type: 'object', properties: { keyword: { type: 'string' }, taskId: { type: 'string' } }, required: [] },
    outputSchema: { keywords: 'array' },
    source: 'AI 选品工作台 / 关键词库', cost: 0, write: false, capability: 'workflow'
  },
  {
    id: 'selection.score', name: '选品评分卡', group: '选品能力',
    description: '按 9 个维度（需求/竞争/利润/差异化/供应链/合规/运营/资金/季节性）加权打分。' +
      '每个维度都从真实字段确定性计算，缺数据会标"数据不足"，不会瞎给分。不花积分。',
    inputSchema: { type: 'object', properties: {
      product: { type: 'object', description: '产品数据：name/asin/site/monthlySales/reviews/margin/diffPoints/painPoints/moq/leadDays/firstBatchCost/seasonal 等' },
      weights: { type: 'object', description: '可选，覆盖默认权重' } }, required: ['product'] },
    outputSchema: { total: 'number', grade: 'string', coverage: 'number', dims: 'array', missing: 'array', nextSteps: 'array' },
    source: '选品评分规则引擎（确定性计算）', cost: 0, write: false, capability: 'workflow'
  },

  /* ---------- 供应链与广告：真实经营数据 ---------- */
  {
    id: 'inventory.state', name: '库存与补货数据', group: '经营数据',
    description: '读取库存页面真实数据：库存数据源接入状态、监控商品、数据新鲜度。不花积分。',
    inputSchema: { type: 'object', properties: { asin: { type: 'string' } }, required: [] },
    outputSchema: { products: 'array', stockSources: 'array', notice: 'string' },
    source: '供应链页面（本地真实落库）', cost: 0, write: false, capability: 'knowledge'
  },
  {
    id: 'ads.state', name: '广告经营数据', group: '经营数据',
    description: '读取广告页面真实数据：指标、广告活动表现、异常提示。没有导入报表时如实返回空。不花积分。',
    inputSchema: { type: 'object', properties: { asin: { type: 'string' } }, required: [] },
    outputSchema: { metrics: 'object', campaigns: 'array', notice: 'string' },
    source: '广告运营页（本地真实落库）', cost: 0, write: false, capability: 'knowledge'
  },

  /* ---------- 版本管理（Listing 标准实现的一部分） ---------- */
  {
    id: 'version.list', name: '查看版本历史', group: '版本管理',
    description: '列出某 Listing 项目的历史版本（每次修改前自动打快照）。不花积分。',
    inputSchema: { type: 'object', properties: { projectId: { type: 'string' } }, required: ['projectId'] },
    outputSchema: { versions: 'array' },
    source: 'Listing 生成 / 版本快照', cost: 0, write: false, capability: 'listing'
  },
  {
    id: 'version.snapshot', name: '创建版本快照', group: '版本管理',
    description: '给当前 Listing 项目打一个版本快照，便于以后回退。属于写操作。',
    inputSchema: { type: 'object', properties: { projectId: { type: 'string' }, note: { type: 'string' } }, required: ['projectId'] },
    outputSchema: { version: 'object' },
    source: 'Listing 生成 / 版本快照', cost: 0, write: true, capability: 'listing'
  },
  {
    id: 'version.restore', name: '回退到历史版本', group: '版本管理',
    description: '把某 Listing 项目回退到指定版本（会覆盖当前文案/卖点/图片策划）。属于写操作，需确认。',
    inputSchema: { type: 'object', properties: { projectId: { type: 'string' }, versionId: { type: 'string' } }, required: ['projectId', 'versionId'] },
    outputSchema: { restored: 'object' },
    source: 'Listing 生成 / 版本快照', cost: 0, write: true, capability: 'listing'
  },

  /* ---------- 跨 Agent 调度（总司令专用） ---------- */
  {
    id: 'agent.dispatch', name: '派发子 Agent 任务', group: '跨 Agent 协作',
    description: '把一个子任务派给指定业务 Agent，它会用真实的工具与数据执行并回传结果。属于写操作，需确认。',
    inputSchema: { type: 'object', properties: {
      agent: { type: 'string', description: 'monitor|competitor-monitor|listing|keyword-monitor|inventory|analytics|selection' },
      question: { type: 'string', description: '派给该 Agent 的具体任务' } }, required: ['agent', 'question'] },
    outputSchema: { answer: 'string', toolCalls: 'array' },
    source: 'Agent 运行时（真实执行，复用各 Agent 工具）', cost: 0, write: true, capability: 'workflow'
  }
];

const TOOL_MAP = {};
TOOLS.forEach(function (t) { TOOL_MAP[t.id] = t; });

/* ---------------- 真实执行器 ----------------
 * dispatch: server.js 注入的 dispatch(action, payload)，复用所有现有业务接口。
 */
let dispatch = null;
function setDispatcher(fn) { dispatch = fn; }
async function call(action, payload) {
  if (typeof dispatch !== 'function') return fail('业务接口未就绪（dispatch 未注入）');
  return dispatch(action, payload || {});
}

async function runTool(id, params, ctx) {
  const tool = TOOL_MAP[id];
  if (!tool) return fail('未注册的工具：' + id);
  const caps = (ctx && ctx.capabilities) || {};
  const capVal = caps[tool.capability];
  const disabled = capVal === false || (capVal && typeof capVal === 'object' && capVal.enabled === false);
  if (tool.capability && disabled) {
    return { ok: false, capabilityDisabled: true,
      error: '能力「' + tool.capability + '」已在能力管理中关闭，工具「' + tool.name + '」被阻断。', data: null, evidence: [] };
  }
  const p = params || {};
  try {
    switch (id) {
      case 'business.overview': {
        const r = await call('home.overview');
        if (!r.ok) return fail(r.error);
        return ok({ metrics: r.metrics, todos: r.todos && r.todos.list, brief: r.brief && r.brief.items, sync: r.sync && r.sync.list },
          '已读取 ' + r.metrics.length + ' 项指标、' + ((r.todos && r.todos.list) || []).length + ' 条待办、' +
          ((r.brief && r.brief.items) || []).length + ' 条简报。',
          ['数据来源：' + r.sourceNote]);
      }
      case 'business.todos': {
        const r = await call('home.overview');
        if (!r.ok) return fail(r.error);
        let list = (r.todos && r.todos.list) || [];
        const pri = (p.priority || 'ALL').toUpperCase();
        if (pri !== 'ALL') list = list.filter(function (x) { return (x.priority || '').toUpperCase() === pri; });
        return ok({ todos: list }, '读取到 ' + list.length + ' 条' + (pri === 'ALL' ? '' : ' ' + pri) + ' 待办。',
          list.slice(0, 5).map(function (t) { return t.priority + ' · ' + t.title; }));
      }
      case 'product.list': {
        const r = await call('state');
        if (!r.ok) return fail(r.error);
        let list = (r.state.products || []).slice();
        if (p.asin) list = list.filter(function (x) { return x.asin === p.asin; });
        if (p.group) list = list.filter(function (x) { return x.group === p.group; });
        const comps = r.state.competitorRelations || [];
        return ok({ products: list, competitorRelations: comps.slice(0, 20) },
          '产品库 ' + list.length + ' 个商品，竞品关联 ' + comps.length + ' 条。',
          list.slice(0, 5).map(function (x) { return x.asin + ' / ' + x.site + ' · ' + (x.titleSnapshot || '无标题'); }));
      }
      case 'inspection.anomalies': {
        const r = await call('state');
        if (!r.ok) return fail(r.error);
        let list = (r.state.mismatches || []).slice();
        if (p.asin) list = list.filter(function (x) { return x.asin === p.asin; });
        return ok({ anomalies: list }, '巡检异常 ' + list.length + ' 条。',
          list.slice(0, 5).map(function (x) { return x.asin + ' · ' + (x.typeLabel || x.type) + ' · ' + x.status; }));
      }
      case 'diagnosis.findings': {
        const r = await call('state');
        if (!r.ok) return fail(r.error);
        let tasks = (r.state.listingDiagnosisTasks || []).slice();
        if (p.asin) tasks = tasks.filter(function (x) { return x.asin === p.asin; });
        let findings = (r.state.listingDiagnosisFindings || []).slice();
        if (p.asin && tasks.length) {
          const ids = tasks.map(function (t) { return t.id; });
          findings = findings.filter(function (f) { return ids.indexOf(f.taskId) >= 0; });
        }
        return ok({ tasks: tasks.map(function (t) { return { id: t.id, asin: t.asin, site: t.site, createdAt: t.createdAt }; }), findings: findings.slice(0, 30) },
          '诊断任务 ' + tasks.length + ' 个，发现 ' + findings.length + ' 条。',
          findings.slice(0, 5).map(function (f) { return (f.data && f.data.issue_type) + ' · ' + (f.data && f.data.severity); }));
      }
      case 'competitor.state': {
        const r = await call('state');
        if (!r.ok) return fail(r.error);
        const st = r.state;
        return ok({ groups: st.competitorGroups || [], relations: st.competitorRelations || [], history: (st.competitorHistory || []).slice(0, 50), notes: st.competitorNotes || [] },
          '竞品组 ' + (st.competitorGroups || []).length + ' 个，历史 ' + (st.competitorHistory || []).length + ' 条。',
          (st.competitorHistory || []).slice(0, 5).map(function (h) { return h.asin + ' · ' + h.type + ' · ' + String(h.date || '').slice(0, 10); }));
      }
      case 'keyword.state': {
        const r = await call('keyword-research.rows');
        if (!r.ok) return fail(r.error);
        let rows = arr(r.rows);
        const st = await call('keyword-research.state');
        if (p.category) rows = rows.filter(function (x) { return (x.category || '') === p.category; });
        const limit = Math.max(1, Math.min(Number(p.limit || 200), 500));
        return ok({ rows: rows.slice(0, limit), summary: st.summary || st },
          '词库 ' + rows.length + ' 词' + (p.category ? '（' + p.category + '）' : '') + '，展示前 ' + Math.min(limit, rows.length) + ' 条。',
          ['字段口径：ABA/搜索量/Top3 来自真实报文；CTR 无来源；CVR 原始报文缺失 92 个，未估算。']);
      }
      case 'selection.state': {
        const r = await call('selection.state');
        if (!r.ok) return fail(r.error);
        const st = await call('state');
        const products = st.ok ? ((st.state.selectionProducts || []).filter(function (x) { return !p.taskId || x.taskId === p.taskId; })) : [];
        return ok({ tasks: r.tasks || [], products: products.slice(0, 50), profit: (st.state && st.state.selectionProfitScenarios || []).slice(0, 30) },
          '选品任务 ' + (r.tasks || []).length + ' 个，候选商品 ' + products.length + ' 个。',
          (r.tasks || []).slice(0, 5).map(function (t) { return t.name || t.id; }));
      }
      case 'reports.today': {
        const r = await call('report.today');
        if (!r.ok) return fail(r.error);
        const rep = r.report || {};
        const sm = rep.summary || {};
        return ok({ report: rep },
          '今日报告：监控 ' + (sm.monitored || 0) + '，异常 ' + (sm.anomalies || 0) + '，有效计划 ' + (sm.activePlans || 0) + '。',
          ['来源：' + (rep.source || '巡检报告'), rep.disclaimer || '']);
      }
      case 'sync.status': {
        const r = await call('home.overview');
        if (!r.ok) return fail(r.error);
        const list = (r.sync && r.sync.list) || [];
        return ok({ sources: list }, '读取 ' + list.length + ' 个数据源状态。',
          list.map(function (x) { return x.name + '：' + x.status; }).slice(0, 8));
      }
      case 'quota.check': {
        const r = await call('config.quota');
        if (!r.ok) {
          // 未配置 Token 属于「数据源不可用」，不是工具故障，如实标注而非判失败
          if (/TokenMissing|not configured|未配置|401/i.test(r.error || '')) {
            return noSource('西柚 MCP 未配置 Token，无法查询额度与补证。请先在「模型配置」中填写 Token 后再执行需要 MCP 的步骤。', ['额度接口：get_account_credit_quota（免费）']);
          }
          return fail(r.error);
        }
        const q = r.quota || {};
        const m = q.monthly || {}, w = q.weekly || {};
        return ok({ quota: q },
          '额度：月 ' + (m.remaining !== undefined ? m.remaining : '—') + '/' + (m.limit !== undefined ? m.limit : '—') +
          '，周 ' + (w.remaining !== undefined ? w.remaining : '—') + '/' + (w.limit !== undefined ? w.limit : '—') +
          '（本次查询免费）。',
          ['查询时间：' + (q.queriedAt || U.now())]);
      }
      case 'file.parse': {
        const s = store.load();
        const f = arr(s.agentFiles).find(function (x) { return x.id === p.fileId; });
        if (!f) return fail('文件不存在或已被移除：' + p.fileId);
        if (f.parse && f.parse.headers) {
          return ok({ name: f.name, rows: f.parse.rows || [], headers: f.parse.headers, previewText: f.parse.previewText || '' },
            '已解析「' + f.name + '」：' + (f.parse.rows || []).length + ' 行（展示前 20 行）。',
            (f.parse.rows || []).slice(0, 3).map(function (row) { return JSON.stringify(row).slice(0, 160); }));
        }
        return noSource('「' + f.name + '」已真实上传并保存（' + f.size + ' 字节），但当前版本未接入该格式的内容解析，我不会猜测文件内容。' +
          (f.kind === 'image' || f.kind === 'pdf' ? ' 已记录文件类型与元信息，可作为资料引用。' : ''),
          ['文件路径：' + f.path, '文件类型：' + (f.mime || 'unknown')]);
      }
      case 'knowledge.search': {
        const q = String(p.query || '').trim();
        if (!q) return fail('缺少检索关键词');
        const hits = searchKnowledge(q, (p.scope || 'all'));
        if (!hits.length) return noSource('知识库中未检索到与「' + q + '」相关的真实条目。', []);
        return ok({ hits: hits }, '检索到 ' + hits.length + ' 条真实知识条目。',
          hits.slice(0, 5).map(function (h) { return h.title + ' · ' + h.snippet; }));
      }
      case 'workflow.keyword.research': {
        if (!p.asin || !p.site || !p.cap) return fail('关键词调研需要 ASIN、站点与积分预算上限');
        const r = await call('keyword-research.run', { asin: p.asin, site: p.site, cap: p.cap });
        if (!r.ok) return fail(r.error);
        return ok({ result: r.result || r },
          '关键词调研完成：' + JSON.stringify(r.result || {}).slice(0, 200),
          ['积分消耗以工作台实际账单为准；预算上限 ' + p.cap + ' credits。']);
      }
      case 'workflow.diagnosis': {
        if (!p.asin || !p.site) return fail('诊断需要 ASIN 与站点');
        const r = await call('diagnosis.start', { asin: p.asin, site: p.site, mode: p.mode || 'real' });
        if (!r.ok) return fail(r.error);
        return ok({ task: r.task }, '诊断完成：' + r.task.id + '，发现 ' + arr(r.task.findings).length + ' 项。',
          ['ASIN ' + p.asin + ' / ' + p.site, '来源：西柚 MCP + 规则引擎']);
      }
      case 'workflow.inspection': {
        const r = await call('collect', { targets: p.asins && p.asins.length ? p.asins : undefined });
        if (!r.ok) return fail(r.error);
        const results = r.results || [];
        const fails = results.filter(function (x) { return !x.ok; });
        return ok({ results: results }, '巡检采集 ' + results.length + ' 条，其中 ' + fails.length + ' 条失败。',
          results.slice(0, 5).map(function (x) { return (x.asin || x.target || '?') + ' · ' + (x.ok ? '成功' : '失败'); }));
      }
      case 'workflow.competitor.collect': {
        if (!p.groupId) return fail('缺少竞品对标组 ID');
        const r = await call('competitor.collect.group', { groupId: p.groupId });
        if (!r.ok) return fail(r.error);
        return ok({ results: r.results || r }, '竞品采集完成。', ['组 ' + p.groupId]);
      }
      case 'listing.compliance.audit': {
        const r = await call('cs.auditProject', { projectId: p.projectId });
        if (!r.ok) return fail(r.error);
        const sum = r.compliance.summary;
        return ok({ summary: sum, findings: r.compliance.findings, humanReview: r.compliance.human_review_required },
          '合规审核完成：红色 ' + sum.red_count + ' 项、黄色 ' + sum.yellow_count + ' 项，状态 ' + sum.status +
          '。自动检查通过不代表 Amazon 审核通过。',
          r.compliance.findings.slice(0, 6).map(function (f) {
            return f.risk_level + ' · ' + f.location + ' · ' + f.reason;
          }));
      }
      case 'output.artifact.save': {
        if (!p.title || !p.content) return fail('成果需要标题与内容');
        const r = await call('agent.artifact.save', { title: p.title, content: p.content,
          kind: p.kind || 'report', module: p.module || 'AI 助手', asin: p.asin || null });
        if (!r || r.ok === false) return fail((r && r.error) || '成果保存失败');
        return ok({ artifact: r.artifact }, '成果「' + p.title + '」已保存到成果库（' +
          ((r.artifact && r.artifact.id) || '') + '）。',
          ['可在 AI 总司令 / 成果列表里查看']);
      }

      /* ---------- 业务写入 ---------- */
      case 'project.list': {
        const r = await call('lg.projects');
        if (!r.ok) return fail(r.error);
        let list = arr(r.projects);
        if (p.keyword) {
          const k = String(p.keyword).toLowerCase();
          list = list.filter(function (x) { return String(x.name || '').toLowerCase().indexOf(k) >= 0; });
        }
        return ok({ projects: list },
          '找到 ' + list.length + ' 个 Listing 项目。',
          list.slice(0, 6).map(function (x) { return x.name + '（' + x.id + '）· ' + (x.stage || '-'); }));
      }
      case 'project.create': {
        if (!p.name) return fail('新建项目需要名称');
        const r = await call('lg.project.create', { name: p.name });
        if (!r.ok) return fail(r.error);
        const id = r.project && r.project.id;
        if (p.site && id) {
          await call('lg.project.update', { id: id, sites: [String(p.site).toUpperCase()] });
        }
        return ok({ project: r.project }, '已新建项目「' + p.name + '」（' + id + '）。',
          ['项目 ID：' + id]);
      }
      case 'project.detail': {
        if (!p.projectId) return fail('需要项目 ID');
        const r = await call('lg.project.get', { id: p.projectId });
        if (!r.ok) return fail(r.error);
        const fact = await call('lg.fact.get', { projectId: p.projectId });
        const pts = await call('lg.points.get', { projectId: p.projectId });
        const cp = await call('lg.copy.list', { projectId: p.projectId });
        const img = await call('lg.images.get', { projectId: p.projectId });
        const ap = await call('lg.aplus.get', { projectId: p.projectId });
        const site = String(p.site || '').toUpperCase();
        let copies = arr(cp.copies).map(function (c) {
          return { site: c.site, title: (c.contents && c.contents.title) || '',
            bullets: arr(c.contents && c.contents.bullets),
            description: (c.contents && c.contents.description) || '',
            searchTerms: (c.contents && c.contents.searchTerms) || '' };
        });
        if (site) copies = copies.filter(function (c) { return c.site === site; });
        return ok({
          project: { id: r.project.id, name: r.project.name, stage: r.project.stage, sites: arr(r.project.sites) },
          fact: (fact.fact && fact.fact.data) || null,
          points: arr(pts.points && pts.points.data && pts.points.data.items).filter(function (x) { return x.enabled !== false; })
            .map(function (x, i) { return { index: i, text: x.text, type: x.type }; }),
          copies: copies,
          images: arr(img.plan && img.plan.items).map(function (x, i) {
            return { index: i + 1, label: x.label, theme: x.theme, caption: x.caption,
              hasImage: !!(x.image && (x.image.b64 || x.image.url)) };
          }),
          aplus: arr(ap.plan && ap.plan.modules).map(function (x, i) {
            return { index: i, title: x.title, body: String(x.body || '').slice(0, 200) };
          })
        }, '已读取项目「' + r.project.name + '」：卖点 ' +
          arr(pts.points && pts.points.data && pts.points.data.items).length + ' 条，文案 ' +
          arr(cp.copies).length + ' 个站点，图 ' + arr(img.plan && img.plan.items).length + ' 张。',
          ['阶段：' + (r.project.stage || '-')]);
      }
      case 'copy.update': {
        if (!p.projectId || !p.site) return fail('修改文案需要项目 ID 与站点');
        const contents = {};
        if (p.title !== undefined) contents.title = String(p.title);
        if (p.bullets !== undefined) contents.bullets = arr(p.bullets).map(String).slice(0, 5);
        if (p.description !== undefined) contents.description = String(p.description);
        if (p.searchTerms !== undefined) contents.searchTerms = String(p.searchTerms);
        if (!Object.keys(contents).length) return fail('没有要修改的字段');
        const r = await call('lg.copy.save', { projectId: p.projectId, site: String(p.site).toUpperCase(), contents: contents });
        if (!r.ok) return fail(r.error);
        return ok({ copy: r.copy }, '已更新 ' + p.site + ' 站文案：' + Object.keys(contents).join('、') + '。',
          ['只改了传入字段，其余保持原样']);
      }
      case 'points.update': {
        if (!p.projectId) return fail('需要项目 ID');
        const items = arr(p.items).filter(function (x) { return x && String(x.text || '').trim(); })
          .map(function (x, i) {
            return { id: 'pt_' + i, text: String(x.text), type: x.type === 'differentiation' ? 'differentiation' : 'core',
              enabled: true, order: i };
          });
        if (!items.length) return fail('卖点列表为空');
        const r = await call('lg.points.save', { projectId: p.projectId, data: { items: items } });
        if (!r.ok) return fail(r.error);
        return ok({ points: r.points }, '已更新 ' + items.length + ' 条卖点。');
      }
      case 'image.update': {
        if (!p.projectId) return fail('需要项目 ID');
        const cur = await call('lg.images.get', { projectId: p.projectId });
        if (!cur.ok) return fail(cur.error);
        const items = arr(cur.plan && cur.plan.items).map(function (x) { return Object.assign({}, x); });
        const idx = Math.max(0, Math.min(items.length - 1, Number(p.index || 1) - 1));
        if (!items[idx]) return fail('找不到第 ' + p.index + ' 张图');
        ['theme', 'focus', 'visual', 'caption', 'prompt'].forEach(function (k) {
          if (p[k] !== undefined) items[idx][k] = String(p[k]);
        });
        const r = await call('lg.images.save', { projectId: p.projectId, items: items });
        if (!r.ok) return fail(r.error);
        return ok({ plan: r.plan }, '已更新第 ' + (idx + 1) + ' 张图的策划（未重新出图）。',
          ['如需重新出图，请到 Listing 生成 · 商品图片 页点生成']);
      }
      case 'aplus.update': {
        if (!p.projectId) return fail('需要项目 ID');
        const cur = await call('lg.aplus.get', { projectId: p.projectId });
        if (!cur.ok) return fail(cur.error);
        const mods = arr(cur.plan && cur.plan.modules).map(function (x) { return Object.assign({}, x); });
        const idx = Math.max(0, Math.min(mods.length - 1, Number(p.index || 0)));
        if (!mods[idx]) return fail('找不到 A+ 第 ' + p.index + ' 个模块');
        ['title', 'body', 'imageBrief', 'prompt'].forEach(function (k) {
          if (p[k] !== undefined) mods[idx][k] = String(p[k]);
        });
        const r = await call('lg.aplus.save', { projectId: p.projectId, modules: mods });
        if (!r.ok) return fail(r.error);
        return ok({ plan: r.plan }, '已更新 A+ 第 ' + (idx + 1) + ' 个模块。');
      }

      /* ---------- 工作空间控制（返回指令，由前端受控执行） ---------- */
      case 'workspace.open': {
        if (!p.view) return fail('需要指定页面');
        const ALLOW = ['monitor', 'competitor-monitor', 'listing', 'keyword-monitor', 'inventory',
          'analytics', 'selection', 'ai-assistant', 'ai-logs', 'agent-center'];
        if (ALLOW.indexOf(p.view) < 0) return fail('不允许打开该页面：' + p.view);
        return ok({ workspace: { view: p.view, stage: p.stage || '', projectId: p.projectId || '', focus: p.focus || '' } },
          '已定位到「' + (p.view) + '」工作空间。', ['前端执行受控导航']);
      }
      case 'workspace.focus': {
        if (!p.target) return fail('需要指定要定位的内容');
        return ok({ focus: { target: p.target, index: p.index || null } },
          '已定位到「' + p.target + '」。', ['前端执行受控定位与高亮']);
      }

      /* ---------- 选品能力 ---------- */
      case 'selection.project.overview': {
        const r = await call('selection.state');
        if (!r.ok) return fail(r.error);
        let tasks = arr(r.tasks);
        if (p.taskId) tasks = tasks.filter(function (t) { return t.id === p.taskId; });
        return ok({ tasks: tasks, templates: arr(r.templates), rulesVersion: r.rulesVersion },
          '选品任务 ' + tasks.length + ' 个，模板 ' + arr(r.templates).length + ' 个。',
          tasks.slice(0, 5).map(function (t) {
            return (t.name || t.id) + ' · ' + (t.site || '-') + ' · ' + (t.status || '-');
          }));
      }
      case 'selection.task.create': {
        if (!p.name) return fail('新建选品任务需要名称');
        const cond = {};
        if (p.site) cond.site = String(p.site).toUpperCase();
        if (p.category) cond.category = String(p.category);
        if (p.priceMin !== undefined) cond.priceMin = Number(p.priceMin);
        if (p.priceMax !== undefined) cond.priceMax = Number(p.priceMax);
        if (p.profitRate !== undefined) cond.profitRate = Number(p.profitRate);
        const r = await call('selection.task.create', { name: p.name, conditions: cond });
        if (!r.ok) return fail(r.error);
        return ok({ task: r.task }, '已新建选品任务「' + p.name + '」。',
          ['任务 ID：' + (r.task && r.task.id)]);
      }
      case 'selection.profit.calculate': {
        if (p.price === undefined || p.cost === undefined) return fail('利润测算需要售价与采购成本');
        const price = Number(p.price);
        const cost = Number(p.cost);
        const shipping = Number(p.shipping || 0);
        const fbaFee = Number(p.fbaFee || 0);
        const referralRate = Number(p.referralRate === undefined ? 15 : p.referralRate);
        const referral = price * referralRate / 100;
        const total = cost + shipping + fbaFee + referral;
        const profit = price - total;
        const margin = price ? (profit / price * 100) : 0;
        const breakEven = (1 - referralRate / 100) ? ((cost + shipping + fbaFee) / (1 - referralRate / 100)) : null;
        return ok({
          price: price, cost: cost, shipping: shipping, fbaFee: fbaFee, referralRate: referralRate,
          referral: Math.round(referral * 100) / 100, totalCost: Math.round(total * 100) / 100,
          profit: Math.round(profit * 100) / 100, margin: Math.round(margin * 10) / 10,
          breakEven: breakEven ? Math.round(breakEven * 100) / 100 : null,
          note: '以上为确定性计算，未含广告费、退货损耗与仓储；这些需你按实际填入才准确。'
        }, '测算完成：单件成本 ¥' + (Math.round(total * 100) / 100) + '，毛利 ¥' + (Math.round(profit * 100) / 100) +
          '，毛利率 ' + (Math.round(margin * 10) / 10) + '%。',
          ['盈亏平衡售价：' + (breakEven ? '¥' + Math.round(breakEven * 100) / 100 : '—'),
            '未含广告费/退货损耗，不是最终净利润']);
      }
      case 'selection.category.screen': {
        const r = await call('selection.category.screen', { taskId: p.taskId || '', keyword: p.keyword || '', site: p.site || '' });
        if (!r.ok) return fail(r.error);
        return ok({ categories: arr(r.categories || r.rows) },
          '筛选到 ' + arr(r.categories || r.rows).length + ' 个候选类目。');
      }
      case 'selection.product.filter': {
        const r = await call('selection.product.filter', { taskId: p.taskId || '', site: p.site || '' });
        if (!r.ok) return fail(r.error);
        return ok({ products: arr(r.products || r.rows) },
          '候选产品 ' + arr(r.products || r.rows).length + ' 个。');
      }
      case 'selection.keyword.search': {
        const r = await call('selection.keyword.search', { taskId: p.taskId || '', keyword: p.keyword || '' });
        if (!r.ok) return fail(r.error);
        return ok({ keywords: arr(r.keywords || r.rows) },
          '关键词 ' + arr(r.keywords || r.rows).length + ' 个。');
      }

      case 'selection.score': {
        if (!p.product || typeof p.product !== 'object') return fail('需要产品数据才能评分');
        const r = await call('selection.score.calc', { product: p.product, weights: p.weights });
        if (!r || !r.ok) return fail((r && r.error) || '评分失败');
        const dims = arr(r.dims);
        const lines = dims.map(function (d) {
          return d.name + '：' + (d.score === null ? '数据不足（缺' + (d.missing || '数据') + '）' : d.score + ' 分' + (d.why ? '｜' + d.why : ''));
        });
        const head = r.total === null
          ? '数据覆盖仅 ' + r.coverage + '%，暂不给综合分（' + r.grade + '）。'
          : '综合 ' + r.total + ' 分（' + r.grade + '），数据覆盖 ' + r.coverage + '%。';
        return ok({ total: r.total, grade: r.grade, coverage: r.coverage,
          dims: dims, missing: arr(r.missing), nextSteps: arr(r.nextSteps) },
          head + (r.missing && r.missing.length ? '缺 ' + r.missing.length + ' 项数据。' : ''),
          lines.concat(arr(r.nextSteps).map(function (x) { return '下一步：' + x; })));
      }

      case 'inventory.state': {
        const r = await call('ops.page', { view: 'inventory' });
        if (!r.ok) return fail(r.error);
        let products = arr(r.products);
        if (p.asin) products = products.filter(function (x) { return x.asin === p.asin; });
        return ok({ products: products, stockSources: arr(r.stockSources), notice: r.notice || '' },
          '监控商品 ' + products.length + ' 个，库存数据源 ' + arr(r.stockSources).length + ' 个。' +
          (r.notice ? '（' + String(r.notice).slice(0, 60) + '）' : ''),
          arr(r.stockSources).slice(0, 4).map(function (x) {
            return (x.name || x.label) + '：' + (x.connected || x.ok ? '已接入' : '未接入');
          }));
      }
      case 'ads.state': {
        const r = await call('ops.page', { view: 'ads' });
        if (!r.ok) return fail(r.error);
        const metrics = r.metrics || r.kpis || null;
        const campaigns = arr(r.campaigns || r.rows);
        return ok({ metrics: metrics, campaigns: campaigns, notice: r.notice || '' },
          '广告指标 ' + (metrics ? Object.keys(metrics).length + ' 项' : '无') + '，活动 ' + campaigns.length + ' 条。' +
          (campaigns.length ? '' : '（尚未导入广告报表，需先导入才能分析真实投放）'),
          campaigns.slice(0, 5).map(function (x) {
            return (x.campaign || x.name) + ' · ACoS ' + (x.acos === undefined ? '—' : x.acos);
          }));
      }

      /* ---------- 版本管理 ---------- */
      case 'version.list': {
        if (!p.projectId) return fail('需要项目 ID');
        const r = await call('lg.versions', { projectId: p.projectId });
        if (!r.ok) return fail(r.error);
        const list = arr(r.versions);
        return ok({ versions: list },
          '该项目有 ' + list.length + ' 个历史版本。',
          list.slice(0, 5).map(function (v) {
            return (v.note || v.stage || '版本') + ' · ' + (v.at || v.createdAt || '');
          }));
      }
      case 'version.snapshot': {
        if (!p.projectId) return fail('需要项目 ID');
        const r = await call('lg.version.snapshot', { projectId: p.projectId, note: p.note || 'Agent 快照' });
        if (!r.ok) return fail(r.error);
        return ok({ version: r.version }, '已创建版本快照（' + ((r.version && r.version.id) || '') + '）。');
      }
      case 'version.restore': {
        if (!p.projectId || !p.versionId) return fail('需要项目 ID 与版本 ID');
        const r = await call('lg.version.restore', { projectId: p.projectId, versionId: p.versionId });
        if (!r.ok) return fail(r.error);
        return ok({ restored: r.restored }, '已回退到指定版本。');
      }

      case 'agent.dispatch': {
        const key = String(p.agent || '').trim();
        const ALLOW_AGENTS = ['monitor', 'competitor-monitor', 'listing', 'keyword-monitor',
          'inventory', 'analytics', 'selection'];
        if (ALLOW_AGENTS.indexOf(key) < 0) return fail('不认识的 Agent：' + key);
        if (!p.question) return fail('需要说明派给它的任务');
        /* 复用统一 Agent 运行时真实执行；子 Agent 会在自己的工具白名单内跑 */
        const chat = require('./agent-chat');
        const r = await chat.ask({ view: key, question: String(p.question).slice(0, 600), context: null });
        if (!r || !r.ok) return fail((r && r.error) || '子 Agent 执行失败');
        const calls = arr(r.toolCalls).map(function (x) { return x.tool + (x.ok ? '✓' : '✗'); });
        return ok({ agent: key, answer: r.answer, toolCalls: arr(r.toolCalls) },
          '已派发给「' + key + '」并完成：' + String(r.answer || '').slice(0, 80),
          calls.length ? ['子 Agent 调用：' + calls.join('、')] : ['子 Agent 未调用额外工具']);
      }

      default:
        return fail('工具尚未实现：' + id);
    }
  } catch (e) {
    return fail('工具执行异常：' + (e && e.message ? e.message : e));
  }
}

/* ---------------- 知识库：检索工作台内真实文档与规则 ---------------- */
const KB_DOCS = [
  { title: '促销字段能力说明', scope: 'policy', file: 'mcp-capability-test/MCP能力测试报告.md',
    tags: ['会员价', '优惠券', 'coupon', 'prime', 'deal', '促销', 'bsr', '字段'] },
  { title: '西柚 MCP 额度与积分规则', scope: 'policy', file: 'mcp-capability-test/MCP能力测试报告.md',
    tags: ['额度', '积分', 'credit', '预算', '上限', '查询'] },
  { title: 'AI Listing 九章诊断规则', scope: 'sop', file: 'AI-Listing九章工作台-交付报告.md',
    tags: ['listing', '诊断', '九章', '文案', '优化', '五点'] },
  { title: 'AI 选品与利润测算 SOP', scope: 'sop', file: 'AI-选品与新品开发-交付报告.md',
    tags: ['选品', '利润', '测算', '头程', '毛利', '退货'] },
  { title: '竞品对标操作规范', scope: 'sop', file: '竞品对标-交付报告.md',
    tags: ['竞品', '对标', 'bsr', '调价', '监控'] },
  { title: 'Listing 巡检与计划校验', scope: 'sop', file: '交付报告.md',
    tags: ['巡检', '异常', '计划', '促销', '校验', 'asin'] },
  { title: '关键词调研字段口径', scope: 'product', file: 'keyword-research/templates/report.html',
    tags: ['关键词', 'aba', '搜索量', 'cvr', 'ctr', '词库', 'top3'] }
];
function searchKnowledge(query, scope) {
  const q = String(query || '').toLowerCase();
  const terms = q.split(/[\s，,、。；;]+/).filter(function (x) { return x.length >= 2; });
  const hits = [];
  KB_DOCS.forEach(function (doc) {
    if (scope && scope !== 'all' && doc.scope !== scope) return;
    let score = 0;
    const matched = [];
    terms.forEach(function (t) {
      if (q.indexOf(t) >= 0 && (doc.title.toLowerCase().indexOf(t) >= 0 || doc.tags.some(function (g) { return g.indexOf(t) >= 0 || t.indexOf(g) >= 0; }))) {
        score += 1; matched.push(t);
      }
    });
    if (!score) return;
    const fp = path.join(__dirname, '..', doc.file);
    let snippet = '（文档存在，正文未在检索结果中展开）';
    try {
      if (fs.existsSync(fp)) {
        const text = fs.readFileSync(fp, 'utf8').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        const low = text.toLowerCase();
        let pos = -1;
        for (let i = 0; i < matched.length; i++) { pos = low.indexOf(matched[i]); if (pos >= 0) break; }
        if (pos < 0) pos = 0;
        snippet = text.slice(Math.max(0, pos - 40), pos + 160);
      }
    } catch (e) { /* 文件读取失败不影响命中判定 */ }
    hits.push({ title: doc.title, scope: doc.scope, file: doc.file, snippet: snippet, score: score });
  });
  // 用户知识库：来自「商品与知识库管理」真实导入并切分的片段
  if (!scope || scope === 'all' || scope === 'user') {
    try {
      userKb.search(q, null, 8).forEach(function (h) {
        hits.push({ title: '用户知识库 · ' + h.docName + '（' + h.folderName + '）', scope: 'user',
          file: h.docId, snippet: h.snippet, score: h.score + 1 });
      });
    } catch (e) { /* 知识库不可用时仍返回内置文档命中 */ }
  }
  return hits.sort(function (a, b) { return b.score - a.score; }).slice(0, 8);
}

function catalog() {
  return TOOLS.map(function (t) {
    return {
      id: t.id, name: t.name, group: t.group, description: t.description,
      inputSchema: t.inputSchema, outputSchema: t.outputSchema, source: t.source,
      cost: t.cost, write: t.write, capability: t.capability
    };
  });
}

module.exports = {
  TOOLS: catalog, tool: function (id) { return TOOL_MAP[id] || null; },
  runTool, setDispatcher, searchKnowledge
};
