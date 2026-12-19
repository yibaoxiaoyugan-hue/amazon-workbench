/* AI 应用中心 · 统一能力注册表
 * 单一事实来源：六类能力（Skill / Workflow / Agent / AI实用工具 / MCP连接器 / Prompt模板）
 * 统一字段：id / name / type / version / description / category / inputSchema / outputSchema /
 *          deps(依赖工具) / invoke(执行入口) / permission / status / source
 * 原则：
 *  1) 内置应用从 agent-tools 的真实工具派生，invoke 指向真实工具，不重写业务逻辑；
 *  2) 用户规划目录中的能力按「规划中」注册，不冒充已开发；
 *  3) 自定义应用须经依赖校验 + 测试运行后才可启用；
 *  4) 收藏/启用状态与自定义应用落库，内置定义以代码为准、状态以用户数据覆盖。
 */
'use strict';
const store = require('./store');
const U = require('./util');
const agentTools = require('./agent-tools');
const monitorSkills = require('./monitor-skills');
const listingCompliance = require('./listing-compliance');

function arr(x) { return Array.isArray(x) ? x : []; }
function now() { return U.now(); }

/* ---------------- 六类能力类型 ---------------- */
const TYPES = [
  { id: 'skill', name: 'Skill 技能', desc: '封装专业业务知识、规则与操作方法', icon: '◆' },
  { id: 'workflow', name: 'Workflow 工作流', desc: '自动串联多个步骤及工具', icon: '⇄' },
  { id: 'agent', name: 'Agent 智能助手', desc: '自主拆解任务、选择工具及执行', icon: '✦' },
  { id: 'utility', name: 'AI 实用工具', desc: '完成单项具体任务', icon: '⚙' },
  { id: 'connector', name: 'MCP 与连接器', desc: '连接外部数据及业务系统', icon: '⊞' },
  { id: 'prompt', name: 'Prompt 模板', desc: '保存可重复使用的专业提示词', icon: '✎' }
];

/* ---------------- 业务分类（规划目录 10 类，合计 81 项） ---------------- */
const CATEGORIES = [
  { id: 'market', name: '市场调研与选品' },
  { id: 'keyword', name: '关键词与流量' },
  { id: 'listing', name: 'Listing 生成专家' },
  { id: 'ads', name: '广告与推广' },
  { id: 'competitor', name: '竞品监控' },
  { id: 'review', name: '评论与客服' },
  { id: 'stock', name: '库存与利润' },
  { id: 'image', name: '图片与素材' },
  { id: 'general', name: '通用效率工具' },
  { id: 'automation', name: '经营分析与自动化' }
];

/* 规划目录（用户提供的 81 项）。coveredBy 指向已注册的真实内置应用（表示已有基础能力，不等于全部完成）。 */
const PLANNED_SEED = [
  ['market', ['市场容量分析', '市场竞争格局分析', '产品机会挖掘', '竞品深度调研', '选品可行性评估', '产品差异化分析', '市场调研报告生成']],
  ['keyword', ['关键词挖掘', '竞品ASIN关键词反查', '新品三轮反查词库搭建', '关键词清洗去重', '关键词相关性分析', '关键词价值评估', '关键词角色分类', '关键词排名追踪']],
  ['listing', ['Listing智能诊断', 'Listing一键生成', '标题优化', '五点描述生成', 'Search Terms生成', 'A+内容生成', '多语言本地化', 'Listing合规审核', '商品FAQ生成', '上架模板自动填充']],
  ['ads', ['SP搜索词诊断', 'SD广告分析', 'SB广告分析', '否定关键词推荐', '高转化词挖掘', '广告竞价建议', '广告预算优化', '新品广告框架搭建', '广告异常监控', '广告周报生成']],
  ['competitor', ['竞品价格监控', '竞品促销监控', 'BSR排名追踪', '竞品Listing变更监控', '竞品策略分析', '竞品日报生成']],
  ['review', ['评论情感分析', '竞品VOC分析', '用户痛点提取', '退货原因分析', '多语言客服回复', '产品故障排查', '售后政策检索', '客服合规审核']],
  ['stock', ['FBA智能备货', '库存风险预警', '销量预测', 'SKU利润核算', '盈亏平衡ACOS计算', '促销利润测算', '智能定价测算']],
  ['image', ['商品图片抠图', '白底图处理', '商品场景图生成', '商品卖点图生成', 'A+图片策划', '图片文案本地化', '图片合规检查', '商品视频脚本生成']],
  ['general', ['Excel数据清洗', '多表合并', 'CSV格式转换', 'PDF内容提取', '图片文字识别', '多语言翻译', '数据可视化', '文档生成', '批量文件处理']],
  ['automation', ['每日经营巡检', '经营异常诊断', '运营日报生成', '运营周报生成', '运营待办生成', '新品上架全流程', '每日运营自动巡检', '每周运营优化复盘']]
];

const COVERED = {
  '竞品深度调研': 'b.competitor.state', '选品可行性评估': 'b.selection.state',
  '市场调研报告生成': 'b.selection.state', '关键词挖掘': 'b.keyword.state',
  '新品三轮反查词库搭建': 'b.workflow.keyword.research', '关键词排名追踪': 'b.keyword.state',
  'Listing智能诊断': 'b.diagnosis.findings', 'SKU利润核算': 'b.selection.state',
  '每日经营巡检': 'b.workflow.inspection', '每日运营自动巡检': 'b.workflow.inspection',
  '运营日报生成': 'b.reports.today', '运营待办生成': 'b.business.todos',
  '竞品价格监控': 'b.competitor.state', '数据可视化': 'b.business.overview',
  'Excel数据清洗': 'b.file.parse', 'PDF内容提取': 'b.file.parse',
  '经营异常诊断': 'b.inspection.anomalies', '竞品促销监控': 'b.competitor.state'
};

/* 内置应用：从 agent-tools 真实工具派生，invoke 指向工具 id。
 * 分类映射：把工具挂到最贴近的业务分类，type 按其实际能力归类。 */
const BUILTIN_MAP = {
  'business.overview':         { type: 'utility',   category: 'automation', version: '1.0' },
  'business.todos':            { type: 'utility',   category: 'automation', version: '1.0' },
  'product.list':              { type: 'utility',   category: 'market',     version: '1.0' },
  'inspection.anomalies':      { type: 'skill',     category: 'automation', version: '1.0' },
  'diagnosis.findings':        { type: 'skill',     category: 'listing',    version: '1.0' },
  'competitor.state':          { type: 'skill',     category: 'competitor', version: '1.0' },
  'keyword.state':             { type: 'skill',     category: 'keyword',    version: '1.0' },
  'selection.state':           { type: 'skill',     category: 'market',     version: '1.0' },
  'reports.today':             { type: 'skill',     category: 'automation', version: '1.0' },
  'sync.status':               { type: 'utility',   category: 'automation', version: '1.0' },
  'quota.check':               { type: 'connector', category: 'general',    version: '1.0' },
  'file.parse':                { type: 'utility',   category: 'general',    version: '1.0' },
  'knowledge.search':          { type: 'utility',   category: 'general',    version: '1.0' },
  'workflow.keyword.research': { type: 'workflow',  category: 'keyword',    version: '1.0' },
  'workflow.diagnosis':        { type: 'workflow',  category: 'listing',    version: '1.0' },
  'workflow.inspection':       { type: 'workflow',  category: 'automation', version: '1.0' },
  'workflow.competitor.collect':{ type: 'workflow', category: 'competitor', version: '1.0' },
  'output.artifact.save':      { type: 'utility',   category: 'general',    version: '1.0' }
};

function builtinApps() {
  return agentTools.TOOLS().map(function (t) {
    const m = BUILTIN_MAP[t.id] || { type: 'utility', category: 'general', version: '1.0' };
    return {
      id: 'b.' + t.id, name: t.name, type: m.type, version: m.version,
      description: t.description, category: m.category,
      inputSchema: t.inputSchema, outputSchema: t.outputSchema,
      deps: [{ type: 'tool', id: t.id }],
      invoke: { type: 'tool', tool: t.id },
      permission: (t.cost === 'mcp' || t.write) ? 'approval' : 'read',
      status: 'active', builtin: true,
      source: t.source, cost: t.cost, write: t.write, capability: t.capability,
      group: t.group
    };
  });
}

/* Listing 生成工作流的 16 个真实 Skill：全部指向 lib/listing-gen.js 的真实实现
   real=true 表示已实现可调用；未配置模型时运行会返回明确的待配置状态，不算失败 */
const LISTING_GEN_SKILLS = [
  ['产品资料解析', 'factFromKnowledge', '提取说明书及规格参数，形成产品事实表', 'skill'],
  ['产品事实校验', 'checkFact', '校验参数、功能与适用条件是否完整一致', 'skill'],
  ['产品卖点提炼', 'generatePoints', '提取核心卖点、差异化卖点与营销定位', 'skill'],
  ['竞品卖点分析', 'generatePoints', '结合竞品资料分析定位差异', 'skill'],
  ['关键词布局', 'checkCopy', '将词库分配至 Listing 各字段并检查覆盖', 'skill'],
  ['Listing 标题生成', 'generateCopy', '生成站点本地化标题', 'skill'],
  ['Listing 五点生成', 'generateCopy', '生成营销卖点描述', 'skill'],
  ['产品描述生成', 'generateCopy', '生成完整产品介绍', 'skill'],
  ['Search Terms 生成', 'generateCopy', '后台搜索词优化', 'skill'],
  ['多语言本地化', 'generateCopy', '文案本地化及一致性检查', 'skill'],
  ['商品图片策划', 'planImages', '生成图片内容方案与卖点映射', 'skill'],
  ['图片提示词生成', 'planImages', '生成图片模型提示词', 'skill'],
  ['商品图片生成', 'generateImage', '调用已配置图片模型生成图片', 'skill'],
  ['A+ 内容策划', 'planAplus', '规划品牌内容模块与文案', 'skill'],
  ['A+ 图片生成', 'generateImage', '生成 A+ 模块视觉素材', 'skill'],
  ['Listing 合规审核', 'runAudit', '产品事实、平台规则及风险检查', 'skill'],
  /* 「Listing 与视觉」9 个 Skill（用户提供的规范定义，编号 15-23）：
     每个都指向 listing-skills.js 的确定性校验入口（不调用模型），页面里同时给出提示词模板 */
  ['标题生成', 'checkCopy', 'title-forge · 5 个候选标题、字符数、埋词位置与可读性', 'skill'],
  ['五点描述', 'checkCopy', 'bullet-writer · 钩子+利益+支撑，回应差评痛点并自然埋词', 'skill'],
  ['关键词布局', 'checkCopy', 'keyword-layout · ST 249 字节方案、字段埋词地图与覆盖率', 'skill'],
  ['A+ 页面设计', 'planAplus', 'aplus-designer · 5-7 个模块结构、文案与版式稿', 'skill'],
  ['主图规划', 'planImages', 'main-image · 白底规范、3-5 个候选方案与合规核验清单', 'skill'],
  ['附图与场景图', 'planImages', 'sub-image · 6-7 张附图说服链路与构图说明', 'skill'],
  ['主图视频脚本', 'planImages', 'video-script · 15-30 秒分镜脚本与视频提示词', 'skill'],
  ['品牌故事与旗舰店', 'planAplus', 'brand-story · 品牌故事文案与旗舰店页面结构', 'skill'],
  ['多站点本地化', 'generateCopy', 'multi-locale · 按站点语言习惯本地化与本地化检查报告', 'skill']
];
function listingGenApps() {
  return LISTING_GEN_SKILLS.map(function (x, i) {
    return {
      id: 'lg.' + (i + 1), name: x[0], type: 'skill', version: '1.0',
      description: x[2] + '（Listing 生成工作流内置能力）',
      category: 'listing',
      inputSchema: { type: 'object', properties: { projectId: { type: 'string' } }, required: ['projectId'] },
      outputSchema: { type: 'object' },
      deps: [{ type: 'tool', id: 'listing.gen.' + x[1] }],
      invoke: { type: 'listingGen', action: x[1] },
      permission: 'read', status: 'active', builtin: true,
      source: /生成|策划|提炼|解析/.test(x[0]) ? '文本/图片模型（需在模型连接器配置中启用）' : '确定性校验（本地计算）',
      cost: 0, write: false, capability: 'workflow', group: 'listing',
      requiresModel: /解析|提炼|生成|策划|审核/.test(x[0])
    };
  });
}

/* asin竞品监控 Skill（主 Skill + 13 个子 Skill）：全部指向 lib/monitor-skills.js 的真实执行入口
   real=true 表示已实现；partial=true 表示依赖的数据源当前不完整（页面上会明确标注缺口）。 */
/* 合规审核 Skill：规则来自用户安装的 amazon-listing-a-plus-compliance，执行入口指向真实审核引擎 */
function complianceApps() {
  return [{
    id: 'b.listing.compliance',
    name: listingCompliance.SKILL.name,
    type: 'skill', version: listingCompliance.SKILL.version,
    description: listingCompliance.SKILL.desc + '（Listing 生成专家内置 Skill：amazon-listing-a-plus-compliance）',
    category: 'listing', group: 'listing',
    inputSchema: { type: 'object', properties: { projectId: { type: 'string' } }, required: ['projectId'] },
    outputSchema: { type: 'object', properties: { summary: { type: 'object' }, findings: { type: 'array' } } },
    deps: [{ type: 'tool', id: 'listing.compliance.audit' }],
    invoke: { type: 'tool', tool: 'listing.compliance.audit' },
    permission: 'read', status: 'active', builtin: true,
    source: '导入 Skill：amazon-listing-a-plus-compliance（用户上传 SKILL.md）· 本地规则引擎 ' + listingCompliance.RULES.length + ' 条规则 · 核验状态：待核实',
    cost: 0, write: false, capability: 'listing', requiresModel: false,
    steps: ['读取项目事实、7 张图片策划、Listing 文案与 A+ 模块', '按站点与内容位置分主图/副图/A+ 应用不同规则',
      '促销与导流类判红，功效/认证/对比类判黄并要求补证', '参数与已确认事实比对，同单位冲突判红',
      '输出可定位问题清单、待人工确认项与发布建议'],
    errorPolicy: '规则库状态为「待核实」时不作为确定性拦截依据，报告中明确标注；资料缺失不补写参数。'
  }];
}

function monitorApps() {
  const list = monitorSkills.SUBS.map(function (s, i) {
    return {
      id: 'cm.' + s.id, name: s.name, type: 'skill', version: '1.0',
      description: s.desc + '（asin竞品监控助手内置 Skill）',
      category: 'competitor',
      inputSchema: { type: 'object', properties: (s.input || []).reduce(function (o, k) { o[k] = { type: 'string' }; return o; }, {}), required: [] },
      outputSchema: { type: 'object', properties: (s.output || []).reduce(function (o, k) { o[k] = { type: 'array' }; return o; }, {}), required: [] },
      deps: s.tools.map(function (t) { return { type: 'tool', id: t }; }),
      invoke: { type: 'monitorSkill', id: s.id, action: 'monitor.skill.run' },
      permission: 'read', status: s.real ? 'active' : 'planned', builtin: true,
      source: s.tools.length ? ('西柚 MCP：' + s.tools.join(' / ')) : '本地确定性计算（不消耗积分）',
      cost: s.tools.length ? 'mcp' : 0, write: false, capability: 'workflow', group: 'competitor',
      partial: !!s.partial, steps: s.steps, errorPolicy: s.error
    };
  });
  list.unshift({
    id: 'cm.' + monitorSkills.MAIN_ID,
    name: monitorSkills.MAIN.name,
    type: 'workflow', version: '1.0',
    description: monitorSkills.MAIN.desc + '（主 Skill：15 步完整闭环）',
    category: 'competitor',
    inputSchema: { type: 'object', properties: { groupId: { type: 'string' } }, required: ['groupId'] },
    outputSchema: { type: 'object', properties: { monitorEvents: { type: 'array' }, impactAnalysis: { type: 'array' } }, required: [] },
    deps: [{ type: 'tool', id: 'inspection.collect' }],
    invoke: { type: 'monitorSkill', id: monitorSkills.MAIN_ID, action: 'monitor.skill.run' },
    permission: 'approval', status: 'active', builtin: true,
    source: '西柚 MCP + 本地规则与审核', cost: 'mcp', write: false, capability: 'workflow', group: 'competitor',
    steps: monitorSkills.MAIN.steps
  });
  return list;
}

function plannedApps() {  const out = [];
  PLANNED_SEED.forEach(function (entry) {
    entry[1].forEach(function (name, i) {
      out.push({
        id: 'p.' + entry[0] + '.' + (i + 1), name: name, type: inferPlannedType(name, entry[0]),
        version: '0.1', description: '规划能力目录项：尚未在工作台实现，不能运行。' +
          (COVERED[name] ? ' 当前已有基础能力「' + (builtinName(COVERED[name]) || COVERED[name]) + '」可部分覆盖。' : ''),
        category: entry[0], inputSchema: { type: 'object', properties: {}, required: [] },
        outputSchema: {}, deps: [], invoke: null,
        coveredBy: COVERED[name] || null,
        permission: 'read', status: 'planned', builtin: false, planned: true,
        source: 'AI 应用规划库（81 项目录）', cost: 0, write: false
      });
    });
  });
  return out;
}
function inferPlannedType(name, category) {
  if (/工作流|全流程|自动巡检|复盘/.test(name)) return 'workflow';
  if (/客服|分析|诊断|识别|提取|审核|转化|预测|优化/.test(name)) return 'skill';
  if (/翻译|转换|合并|清洗|可视化|文档生成|文件处理|抠图|白底图|脚本/.test(name)) return 'utility';
  if (/监控|追踪|连接器|API|ERP/.test(name)) return 'connector';
  return 'skill';
}
function builtinName(id) { const t = agentTools.tool(String(id).replace(/^b\./, '')); return t && t.name; }

/* ---------------- 用户状态覆盖 + 自定义应用 ---------------- */
function userApps() { return arr(store.load().appCenterApps); }

function saveUserApps(list) { const s = store.load(); s.appCenterApps = list; store.save(s); }

function mergeState(app, override) {
  if (!override) return app;
  const out = Object.assign({}, app);
  if (override.favorite !== undefined) out.favorite = !!override.favorite;
  if (override.status && !app.builtin) out.status = override.status;
  if (override.status && app.builtin && (override.status === 'disabled' || override.status === 'active')) out.status = override.status;
  if (override.installedAt) out.installedAt = override.installedAt;
  if (override.runs !== undefined) out.runs = override.runs;
  return out;
}

/* 全量应用：内置 + 规划 + 自定义，应用用户收藏与状态覆盖 */
function all(filters) {
  const overrides = {};
  userApps().forEach(function (x) {
    if (x && x._overrideFor) overrides[x._overrideFor] = x;
  });
  const base = builtinApps().concat(listingGenApps(), complianceApps(), monitorApps(), plannedApps()).map(function (a) { return mergeState(a, overrides[a.id]); });
  const custom = userApps().filter(function (x) { return !x._overrideFor; });
  let list = base.concat(custom);
  const f = filters || {};
  if (f.type && f.type !== 'all') list = list.filter(function (a) { return a.type === f.type; });
  if (f.category && f.category !== 'all') list = list.filter(function (a) { return a.category === f.category; });
  if (f.status && f.status !== 'all') list = list.filter(function (a) { return a.status === f.status; });
  if (f.scope === 'mine') list = list.filter(function (a) { return a.favorite || !a.builtin; });
  if (f.q) {
    const q = String(f.q).toLowerCase().trim();
    list = list.filter(function (a) {
      return [a.name, a.description, a.type, a.category, (a.tags || []).join(' ')].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  return list;
}

function get(id) { return all().find(function (a) { return a.id === id; }) || null; }

/* 收藏（内置/规划用 _overrideFor 记录状态，自定义直接改本体） */
function favorite(id, on) {
  const s = store.load();
  s.appCenterApps = arr(s.appCenterApps);
  const builtinOrPlanned = builtinApps().concat(listingGenApps(), complianceApps(), monitorApps(), plannedApps()).some(function (a) { return a.id === id; });
  let idx = -1;
  if (builtinOrPlanned) idx = s.appCenterApps.findIndex(function (x) { return x && x._overrideFor === id; });
  else idx = s.appCenterApps.findIndex(function (x) { return x && x.id === id; });
  const row = idx >= 0 ? s.appCenterApps[idx] : (builtinOrPlanned ? { _overrideFor: id } : null);
  if (!row) return { ok: false, error: '应用不存在：' + id };
  row.favorite = !!on;
  if (builtinOrPlanned && !row._overrideFor) row._overrideFor = id;
  if (idx < 0) s.appCenterApps.unshift(row);
  store.save(s);
  return { ok: true, id: id, favorite: !!on };
}

/* 启停：内置仅允许 active/disabled，规划中不可启用 */
function setStatus(id, status) {
  const app = get(id);
  if (!app) return { ok: false, error: '应用不存在：' + id };
  if (app.planned && status === 'active') return { ok: false, error: '该应用仍在规划中，未实现真实执行入口，不能启用。' };
  if (['active', 'disabled', 'draft', 'planned', 'pending_auth'].indexOf(status) < 0) return { ok: false, error: '未知状态：' + status };
  const s = store.load(); s.appCenterApps = arr(s.appCenterApps);
  let row;
  if (app.builtin || app.planned) {
    row = s.appCenterApps.find(function (x) { return x && x._overrideFor === id; });
    if (!row) { row = { _overrideFor: id }; s.appCenterApps.unshift(row); }
    row.status = status;
  } else {
    row = s.appCenterApps.find(function (x) { return x && x.id === id; });
    if (!row) return { ok: false, error: '自定义应用不存在' };
    row.status = status;
  }
  store.save(s);
  return { ok: true, id: id, status: status };
}

/* 依赖校验：工具必须在工具中心存在；能力开关必须在 Agent 能力表存在；连接器必须已配置 */
const AGENT_CAPS = ['productKnowledge','skills','mcp','python','workflow','policy','memory','external'];
function validateDeps(deps) {
  const problems = [];
  const toolIds = agentTools.TOOLS().map(function (t) { return t.id; });
  arr(deps).forEach(function (d) {
    if (!d || !d.type || !d.id) { problems.push('存在空依赖项'); return; }
    if (d.type === 'tool' && toolIds.indexOf(d.id) < 0) problems.push('工具未注册：' + d.id);
    if (d.type === 'capability' && AGENT_CAPS.indexOf(d.id) < 0) problems.push('能力未注册：' + d.id);
    if (d.type === 'connector' && !get('b.' + d.id) && !(d.id === 'xiyou')) problems.push('连接器未配置：' + d.id);
  });
  return { ok: problems.length === 0, problems: problems };
}

/* 自定义应用创建/编辑（含版本快照与回退） */
function upsertCustom(app) {
  if (!app || !app.name || !app.type) return { ok: false, error: '应用需要名称与类型' };
  if (!TYPES.some(function (t) { return t.id === app.type; })) return { ok: false, error: '未知应用类型：' + app.type };
  const dv = validateDeps(app.deps);
  if (!dv.ok) return { ok: false, error: '依赖校验未通过：' + dv.problems.join('；') };
  const s = store.load(); s.appCenterApps = arr(s.appCenterApps);
  const id = app.id || U.id('app');
  const idx = s.appCenterApps.findIndex(function (x) { return x && x.id === id && !x._overrideFor; });
  const prev = idx >= 0 ? s.appCenterApps[idx] : null;
  const versions = prev ? arr(prev.versions).slice(0, 20) : [];
  if (prev) versions.unshift({ version: prev.version || '1.0', savedAt: now(), snapshot: Object.assign({}, prev, { versions: undefined }) });
  const row = Object.assign({}, app, {
    id: id, builtin: false, version: app.version || (prev ? prev.version : '1.0'),
    versions: versions, createdAt: prev ? prev.createdAt : now(), updatedAt: now(),
    status: app.status || (prev ? prev.status : 'draft'),
    favorite: app.favorite !== undefined ? !!app.favorite : (prev ? !!prev.favorite : false)
  });
  if (idx >= 0) s.appCenterApps[idx] = row; else s.appCenterApps.unshift(row);
  store.save(s);
  return { ok: true, app: get(id) };
}

function versions(id) {
  const row = userApps().find(function (x) { return x && x.id === id && !x._overrideFor; });
  if (!row) return { ok: false, error: '应用不存在或无版本历史' };
  return { ok: true, versions: (row.versions || []).map(function (v) { return { version: v.version, savedAt: v.savedAt }; }) };
}

function restore(id, version) {
  const s = store.load(); s.appCenterApps = arr(s.appCenterApps);
  const idx = s.appCenterApps.findIndex(function (x) { return x && x.id === id && !x._overrideFor; });
  if (idx < 0) return { ok: false, error: '应用不存在' };
  const row = s.appCenterApps[idx];
  const v = arr(row.versions).find(function (x) { return x.version === version; });
  if (!v) return { ok: false, error: '版本不存在：' + version };
  const restored = Object.assign({}, v.snapshot, { id: id, updatedAt: now(), status: 'draft' });
  const versions = [{ version: row.version || '1.0', savedAt: now(), snapshot: Object.assign({}, row, { versions: undefined }) }].concat(arr(row.versions).filter(function (x) { return x.version !== version; }));
  s.appCenterApps[idx] = Object.assign(restored, { versions: versions.slice(0, 20) });
  store.save(s);
  return { ok: true, app: get(id) };
}

function remove(id) {
  const app = get(id);
  if (!app) return { ok: false, error: '应用不存在' };
  if (app.builtin || app.planned) return { ok: false, error: '内置与规划应用不可删除，只能停用或收藏' };
  const s = store.load(); s.appCenterApps = arr(s.appCenterApps).filter(function (x) { return !(x && x.id === id && !x._overrideFor); });
  store.save(s);
  return { ok: true };
}

/* 供 AI 运营助手发现：仅已启用且可运行（有 invoke）的应用 */
function callableApps() {
  return all({ status: 'active' }).filter(function (a) { return a.invoke && a.invoke.type === 'tool'; }).map(function (a) {
    return { id: a.id, name: a.name, tool: a.invoke.tool, category: a.category, type: a.type };
  });
}

function stats() {
  const list = all();
  const byType = {}, byStatus = {};
  TYPES.forEach(function (t) { byType[t.id] = 0; });
  list.forEach(function (a) {
    byType[a.type] = (byType[a.type] || 0) + 1;
    byStatus[a.status] = (byStatus[a.status] || 0) + 1;
  });
  return {
    total: list.length, byType: byType, byStatus: byStatus,
    favorite: list.filter(function (a) { return a.favorite; }).length,
    runnable: list.filter(function (a) { return a.invoke && a.status === 'active'; }).length
  };
}

module.exports = {
  TYPES, CATEGORIES, builtinApps, plannedApps, listingGenApps, complianceApps, all, get, favorite, setStatus,
  validateDeps, upsertCustom, versions, restore, remove, callableApps, stats,
  builtinName
};
