/* 轻量 JSON 数据库：集合化存储，原子写入，字段迁移
 *
 * 数据空间（scope）隔离 —— 每个账号各自一个物理文件：
 *   - main           ：系统全局库（账号/会话/平台客户与收入等）→ DATA_DIR/db.json
 *   - demo           ：演示账号独占的演示空间                 → DATA_DIR/demo-db.json
 *   - acct_<userId>  ：真实账号各自的业务数据空间             → DATA_DIR/scopes/acct_<userId>.json
 * 账号之间、账号与演示之间互不共享业务数据。当前请求属于哪个空间由 AsyncLocalStorage 决定：
 * server.js 的 dispatch 按登录用户设置 scope；未设置时默认 main。
 * 账号/会话/平台等系统数据一律走 loadGlobal()/saveGlobal()（= main 空间）。 */
'use strict';
const fs = require('fs');
const path = require('path');
const U = require('./util');
const { AsyncLocalStorage } = require('async_hooks');

/* 数据目录选择（按优先级）：
 * 1) LI_DATA_DIR 环境变量 —— 测试与自托管
 * 2) 项目目录外的 .runtime-data/listing-inspection —— 发布时上传的是项目目录本身，
 *    放在同级的这个目录不会被覆盖，重新发布不会冲掉用户已保存的 API Key 与业务数据
 * 3) 项目内 data/ —— 父目录不可写时退化（保证仍能启动）
 * 首次切到外部目录时，把项目内 data/ 的既有数据复制过去，避免「升级即丢数据」。 */
const PROJECT_DIR = path.join(__dirname, '..');
const LEGACY_DIR = path.join(PROJECT_DIR, 'data');
function pickDataDir() {
  if (process.env.LI_DATA_DIR) return process.env.LI_DATA_DIR;
  const outside = path.join(PROJECT_DIR, '..', '.runtime-data', 'listing-inspection');
  try {
    fs.mkdirSync(outside, { recursive: true });
    const probe = path.join(outside, '.probe');
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
    if (!fs.existsSync(path.join(outside, 'db.json')) && fs.existsSync(path.join(LEGACY_DIR, 'db.json'))) {
      ['db.json', 'secrets.json', '.connector-key', 'connector-key'].forEach(function (f) {
        try {
          if (fs.existsSync(path.join(LEGACY_DIR, f)) && !fs.existsSync(path.join(outside, f))) {
            fs.copyFileSync(path.join(LEGACY_DIR, f), path.join(outside, f));
          }
        } catch (e) { /* 单个文件复制失败不阻塞启动 */ }
      });
    }
    return outside;
  } catch (e) {
    return LEGACY_DIR;
  }
}
const DATA_DIR = pickDataDir();
const DB_FILE = path.join(DATA_DIR, 'db.json');                 /* 主空间：真实账号 */
const DEMO_DB_FILE = path.join(DATA_DIR, 'demo-db.json');       /* 演示空间：仅演示账号 */
const SCOPES_DIR = path.join(DATA_DIR, 'scopes');               /* 真实账号各自的业务库 */
const SECRET_FILE = path.join(DATA_DIR, 'secrets.json');
const SCOPE_FILES = { main: DB_FILE, demo: DEMO_DB_FILE };

const COLLECTIONS = [
  'products', 'sites', 'groups', 'snapshots', 'plans', 'planItems',
  'planHistory', 'mismatches', 'alertLogs', 'notifications', 'settings', 'collectLogs',
  // 巡检执行记录（每次「立刻巡检」一条：时间 / 成功失败数 / 失败原因）
  'inspectRuns',
  // 巡检作业（进度条用：started → 逐条推进 → finished，前端轮询读进度）
  'inspectJobs',
  // 商品日度档案（每个 ASIN 每天一条：价格/折扣/券/排名/库存/活动，供折线与按日回看）
  'asinDaily',
  // 竞品对标
  'competitorGroups', 'competitorRelations', 'competitorProducts', 'competitorSnapshots',
  'competitorHistory', 'competitorNotes', 'competitorDecisions', 'competitorAiReports', 'competitorMcpLogs',
  'competitorAiChats',
  // AI Listing 诊断与优化
  'listingDiagnosisTasks', 'listingSnapshots', 'listingFunnelMetrics', 'listingKeywordCoverage',
  'listingDiagnosisFindings', 'listingOptimizationSuggestions', 'listingContentVersions',
  'listingImageRecommendations', 'listingCatalogChecks', 'listingExperimentPlans', 'listingRiskFindings',
  // 九章工作台新增集合
  'listingSourceFiles', 'listingThresholdRules', 'listingIndexChecks', 'listingBuyerObjections',
  'listingRewriteProposals', 'listingAssetRecommendations', 'listingReportExports',
  // AI 选品与新品开发
  'selectionTasks', 'selectionRuleTemplates', 'selectionRawData', 'selectionJobs',
  'selectionCategories', 'selectionProducts', 'selectionKeywords', 'selectionPositions',
  'selectionCompetitors', 'selectionProfitScenarios', 'selectionReviews', 'selectionFindings',
  'selectionCompliance', 'selectionPRDs', 'selectionChecklists', 'selectionSuppliers',
  'selectionAuditLogs', 'selectionExports', 'selectionCache',
  // AI 运营助手（主 Agent / 会话 / 任务 / 成果 / 文件 / 记忆 / 定时）
  'agentSessions', 'agentTasks', 'agentArtifacts', 'agentMemories', 'agentSchedules', 'agentFiles',
  // AI 运营团队（Agent 档案 / 消息汇报配置）与办公软件连接中心
  'agentProfiles', 'officeConnections', 'officeReportConfigs', 'officeMessages',
  // Agent 管理中心（能力绑定 / 自动化规则 / 汇报配置）
  'agentBindings', 'agentAutomations', 'agentReports',
  // AI 应用中心（统一能力注册 / 运行记录 / 工作流 / 自定义 Agent / Prompt / 连接器）
  'appCenterApps', 'appCenterRuns', 'appCenterWorkflows', 'appCenterAgents',
  'appCenterPrompts', 'appCenterConnectors', 'appCenterImports',
  // Listing 生成工作流：项目 / 事实 / 卖点 / 文案 / 图片 / A+ / 审核 / 版本
  'listingGenProjects', 'listingGenFacts', 'listingGenSellingPoints', 'listingGenCopies',
  'listingGenBriefs',
  'listingGenImages', 'listingGenImagesAplus', 'listingGenAudits', 'listingGenVersions', 'listingGenRuns',
  'complianceAudits',
  // 商品与知识库管理（文件夹 / 文档 / 切分片段 / 问答会话）
  'kbFolders', 'kbDocs', 'kbChunks', 'kbChats',
  // 新品上市工作流（12 阶段项目 / 阶段状态 / 上市审核 / 监控计划）
  'launchProjects',
  // asin竞品监控助手（监控组 / 竞品关联 / 关键词 / 快照 / 价格促销 / Listing 版本 / 排名 / 规则 / 事件 / 影响分析 / 通知 / 执行日志 / 市场候选）
  'monitorGroups', 'monitorGroupCompetitors', 'monitorGroupKeywords', 'monitorSnapshots',
  'monitorPriceHistory', 'monitorPromotionHistory', 'monitorListingSnapshots', 'monitorKeywordRanks',
  'monitorRules', 'monitorEvents', 'monitorImpact', 'monitorNotifications', 'monitorRuns', 'monitorCandidates',
  // 关键词监控助手（产品档案 / 关键词档案 / 自然排名史 / 广告表现史 / Listing 覆盖 / 运营操作 / 复盘 / 异常 / 待办）
  'kwProducts', 'kwKeywords', 'kwRankHistory', 'kwAdsHistory', 'kwListingCoverage',
  'kwOps', 'kwOpsAudit', 'kwReviews', 'kwAlerts', 'kwTodos', 'kwRuns', 'kwAgentLogs',
  // 账号与登录会话（邮箱 / 手机号登录，角色决定进入哪个工作台）
  'users', 'authSessions',
  /* ==== 数据中心：统一资源管理（产品 / 竞品 / 关键词 / 报表 / 导入） ==== */
  'products2',            // 产品库（统一主数据，含图片/品牌/型号/父子 ASIN/规格/BSR/评分）
  'productAsinLinks',     // 产品 ↔ ASIN 关系（多站点多 ASIN 共用一个产品型号）
  'dataImports',          // 导入记录（每次导入一条：来源/行数/成功失败/异常）
  'businessReports',      // 业务报表（销售/广告/搜索词/库存/ABA/利润）
  /* ==== 知识库：自生长（知识记录 / 版本 / 建议 / 生长日志 / 反馈 / 调用 / 设置） ==== */
  'kbItems',              // 知识记录（唯一 ID，一份原始文件只存一条）
  'kbItemLinks',          // 知识 ↔ 文件夹 多位置引用（不复制文件）
  'kbVersions',           // 知识版本
  'kbSuggestions',        // 待确认的归档建议
  'kbGrowthLogs',         // 知识生长记录（新增/归档/移动/纠错/撤销/删除）
  'kbConflicts',          // 冲突记录
  'kbCalls',              // Agent 知识调用记录（可追溯）
  'agentFeedback',        // Agent 回复反馈（点赞/点踩/纠错）
  'growthSettings'        // 知识沉淀设置（单行）
];

function defaultState() {
  const s = {};
  COLLECTIONS.forEach(k => { s[k] = []; });
  s.meta = { createdAt: U.now(), app: 'listing-inspection-center', schemaVersion: 1 };
  s.settings = {
    monitored: [],
    toHandRule: {
      // 已验证的叠加规则。未验证前不允许把会员价与 Coupon 相加。
      memberCouponStackable: false,
      verified: false,
      note: '西柚 MCP 当前仅返回价格分布字段，会员价与 Coupon 是否可叠加尚未验证。默认不可叠加；可叠加需人工在系统设置中确认。'
    },
    dateRangeDays: 7,
    site: 'JP'
  };
  return s;
}

/* ---------------- 数据空间（scope） ----------------
 * 用 AsyncLocalStorage 保存「当前请求属于哪个数据空间」，
 * 这样并发请求之间的 scope 不会互相串。 */
const _scope = new AsyncLocalStorage();
/* 合法的业务空间名：main / demo / acct_<userId>（只允许字母数字下划线，防止路径穿越） */
function normalizeScope(scope) {
  const v = String(scope == null ? '' : scope).trim();
  if (!v || v === 'main') return 'main';
  if (v === 'demo') return 'demo';
  if (/^acct_[A-Za-z0-9_]{1,80}$/.test(v)) return v;
  return 'main';
}
function currentScope() { return normalizeScope(_scope.getStore()); }
function runScope(scope, fn) { return _scope.run(normalizeScope(scope), fn); }
function scopeFile(scope) {
  const sc = normalizeScope(scope);
  if (SCOPE_FILES[sc]) return SCOPE_FILES[sc];
  return path.join(SCOPES_DIR, sc + '.json');
}

let _dirReady = false;
/* 目录只需建一次：之前每次 load/save 都 mkdir，占了约 19% 的 CPU */
function ensureDir() {
  if (_dirReady) return;
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); _dirReady = true; } catch (e) {}
}

/* ---------------- 读缓存 ----------------
 * db.json 会有几 MB，而一个请求里（如 agentHub.view）会调用 load() 几十次。
 * 每次都同步读文件 + JSON.parse 会让单次请求涨到 3 秒以上。
 * 这里按「文件 mtime + size」做缓存：只要文件没被外部改过就直接复用解析结果。
 * save() 会主动更新缓存，保证写后读一致；本模块外的写入也能靠 mtime 兜底。
 * 两个空间各有一份缓存，互不影响。 */
const _caches = new Map();
function _cacheFor(sc) {
  if (!_caches.has(sc)) _caches.set(sc, { state: null, key: '' });
  return _caches.get(sc);
}
let _cacheHits = 0, _cacheMiss = 0;

function _statKey(file) {
  try {
    /* 用纳秒级 mtimeNs + ctimeNs + ino + size 作为缓存键：
       仅靠 mtimeMs:size 时，同一毫秒内被重写成同样大小的内容（精度粗的文件系统、
       外部脚本快速改写）会撞键读到旧数据。BigInt stat 在 Node 18+ 均可用。 */
    const st = fs.statSync(file, { bigint: true });
    return String(st.mtimeNs) + ':' + String(st.ctimeNs) + ':' + String(st.ino) + ':' + String(st.size);
  } catch (e) { return ''; }
}

function _normalize(raw) {
  const base = defaultState();
  if (!raw || typeof raw !== 'object') return base;
  COLLECTIONS.forEach(k => { if (!Array.isArray(raw[k])) raw[k] = base[k]; });
  raw.meta = Object.assign({}, base.meta, raw.meta || {});
  raw.settings = Object.assign({}, base.settings, raw.settings || {});
  raw.settings.toHandRule = Object.assign({}, base.settings.toHandRule, raw.settings.toHandRule || {});
  return raw;
}

/* 按指定空间读取（不会改变当前 scope） */
function loadScope(scope) {
  ensureDir();
  const sc = normalizeScope(scope);
  const file = scopeFile(sc);
  const c = _cacheFor(sc);
  const key = _statKey(file);
  /* key 为空表示文件还不存在：此时也该复用缓存（空库场景不必反复读盘失败） */
  if (c.state && key === c.key) { _cacheHits++; return c.state; }
  _cacheMiss++;
  let raw = null;
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { raw = null; }
  c.state = _normalize(raw);
  c.key = _statKey(file);
  return c.state;
}

/* 注意：返回的是缓存对象本身。调用方都是「读—改—save」，故与真实文件语义一致；
   但不要跨请求长期持有并就地修改，需要改就 load → 改 → save。 */
function load() { return loadScope(currentScope()); }
/* 全局库（主空间）读取：账号/会话这类系统数据即使在演示空间请求里也要读写主库 */
function loadGlobal() { return loadScope('main'); }

/* 每日首写前留一份主空间快照：一旦再遇到误清（不是演示重置写错库就是人工误操作），
 * 也能回滚到当天开始时的样子。只保留最近 14 天。 */
function backupDaily(sc, file) {
  /* 演示空间可随时重建，不必备份；global 与各账号空间每天首写前各留一份快照 */
  if (sc === 'demo') return;
  try {
    if (!fs.existsSync(file)) return;
    const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const dir = path.join(DATA_DIR, 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const prefix = sc === 'main' ? 'db-' : (sc + '-');
    const dest = path.join(dir, prefix + day + '.json');
    if (!fs.existsSync(dest)) {
      fs.copyFileSync(file, dest);
      const re = new RegExp('^' + prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\d{8}\\.json$');
      const olds = fs.readdirSync(dir).filter(function (n) { return re.test(n); }).sort();
      while (olds.length > 14) {
        try { fs.unlinkSync(path.join(dir, olds.shift())); } catch (e) { /* 清理旧备份失败忽略 */ }
      }
    }
  } catch (e) { /* 备份失败不影响保存 */ }
}

function saveScope(scope, state) {
  ensureDir();
  const sc = normalizeScope(scope);
  const file = scopeFile(sc);
  if (sc !== 'main' && sc !== 'demo') {
    try { fs.mkdirSync(SCOPES_DIR, { recursive: true }); } catch (e) { /* 目录创建失败交给写文件报错 */ }
  }
  backupDaily(sc, file);
  const tmp = file + '.tmp.' + process.pid;
  const json = JSON.stringify(state, null, 2);
  fs.writeFileSync(tmp, json, 'utf8');
  /* Windows 上 rename 偶尔会被杀毒/索引占用而报 EPERM/EBUSY，
     短暂重试即可；重试仍失败才抛出，避免静默丢数据。 */
  let lastErr = null;
  for (let i = 0; i < 5; i++) {
    try { fs.renameSync(tmp, file); lastErr = null; break; }
    catch (e) {
      lastErr = e;
      if (e.code !== 'EPERM' && e.code !== 'EBUSY' && e.code !== 'EACCES') break;
      const until = Date.now() + 30 + i * 40;
      while (Date.now() < until) { /* 短暂等待，避免依赖 async */ }
    }
  }
  if (lastErr) {
    try { fs.unlinkSync(tmp); } catch (e) { /* 清理失败忽略 */ }
    throw lastErr;
  }
  /* 写后立刻同步对应空间的缓存，避免「刚保存又读回旧值」 */
  const c = _cacheFor(sc);
  c.state = state;
  c.key = _statKey(file);
  return true;
}
function save(state) { return saveScope(currentScope(), state); }
function saveGlobal(state) { return saveScope('main', state); }

/* 供诊断用：命中率能直接说明缓存是否生效 */
function cacheStats() {
  return { hits: _cacheHits, misses: _cacheMiss, total: _cacheHits + _cacheMiss,
    rate: (_cacheHits + _cacheMiss) ? Math.round(_cacheHits / (_cacheHits + _cacheMiss) * 100) : 0,
    scope: currentScope(), key: _cacheFor(currentScope()).key };
}
function cacheReset() {
  _caches.clear();
  _cacheHits = 0; _cacheMiss = 0;
}

function getSecrets() {
  ensureDir();
  try {
    const s = JSON.parse(fs.readFileSync(SECRET_FILE, 'utf8'));
    return s && typeof s === 'object' ? s : {};
  } catch (e) { return {}; }
}

function setSecrets(obj) {
  ensureDir();
  fs.writeFileSync(SECRET_FILE, JSON.stringify(obj, null, 2), 'utf8');
  /* 密钥文件只应是当前用户可读；Windows 下 chmod 可能无效，忽略即可。 */
  try { fs.chmodSync(SECRET_FILE, 0o600); } catch (e) { /* 平台不支持 */ }
}

module.exports = {
  DATA_DIR, DB_FILE, DEMO_DB_FILE, SCOPES_DIR, SECRET_FILE, COLLECTIONS,
  defaultState, load, save, loadGlobal, saveGlobal,
  loadScope, saveScope, currentScope, runScope, scopeFile, normalizeScope,
  getSecrets, setSecrets, cacheStats, cacheReset
};
