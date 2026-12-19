/* Listing 巡检中心 - HTTP 服务：静态资源 + /api/rpc 统一入口 */
'use strict';
const http = require('http');
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');
const store = require('./lib/store');
const mcp = require('./lib/mcp');
const core = require('./lib/core');
const U = require('./lib/util');
const vault = require('./lib/crypto-vault');
const quotaRules = require('./lib/quota-rules');
const connectors = require('./lib/connectors');
const comp = require('./lib/competitor');
const collector = require('./lib/competitor-collector');
const deepseek = require('./lib/deepseek');
const diag = require('./lib/listing-diagnosis');
const svc = require('./lib/listing-services');
const selRules = require('./lib/selection-rules');
const selTasks = require('./lib/selection-tasks');
const selSvc = require('./lib/selection-services');
const selApi = require('./lib/selection-api');
const krApi = require('./lib/keyword-research-api');
const launchFlow = require('./lib/launch-flow');
const calendar = require('./lib/calendar');
const opsHub = require('./lib/ops-hub');
const listingGen = require('./lib/listing-gen');
const listingAgent = require('./lib/listing-agent');
const listingCompliance = require('./lib/listing-compliance');
const listingAuto = require('./lib/listing-autorun');
const listingExport = require('./lib/listing-export');
const llm = require('./lib/llm');
const aiContext = require('./lib/ai-context');
const aiReport = require('./lib/ai-report');
const home = require('./lib/home');
const aiAssistant = require('./lib/ai-assistant');
const agent = require('./lib/agent');
const agentTools = require('./lib/agent-tools');
const agentFiles = require('./lib/agent-files');
const agentProfiles = require('./lib/agent-profiles');
const agentHub = require('./lib/agent-hub');
const agentOffice = require('./lib/agent-office');
const aiLogs = require('./lib/ai-logs');
const agentBrief = require('./lib/agent-brief');
const reportScheduler = require('./lib/report-scheduler');
const officeConnect = require('./lib/office-connect');
const monitorCenter = require('./lib/monitor-center');
const keywordApi = require('./lib/keyword-api');
const keywordCollector = require('./lib/keyword-collector');
const agentChat = require('./lib/agent-chat');
const orchestrator = require('./lib/orchestrator');
const automation = require('./lib/automation');
const platformAdmin = require('./lib/platform-admin');
const platformConsole = require('./lib/platform-console');
const launchProject = require('./lib/launch-project');
const promoMonitor = require('./lib/promo-monitor');
const promoAdmin = require('./lib/promo-admin');
const demoSeed = require('./lib/demo-seed');
const supplyApi = require('./lib/supply-api');
const supplySeed = require('./lib/supply-seed');
const supplyPush = require('./lib/supply-push');
const supplyLink = require('./lib/supply-link');
const sellersprite = require('./lib/sellersprite');
const mcpHub = require('./lib/mcp-hub');
const selAssist = require('./lib/selection-assistant');
const selSkills = require('./lib/selection-skills');
const selFlow = require('./lib/selection-flow');
const selWs = require('./lib/selection-workspace');
const selCollab = require('./lib/selection-collab');
const selProj = require('./lib/selection-project');
const adsCore = require('./lib/ads-core');
const adsData = require('./lib/ads-data');
const adsExec = require('./lib/ads-exec');
const adsMon = require('./lib/ads-monitor');
const adsRev = require('./lib/ads-review');
const workbench = require('./lib/workbench');
const goals = require('./lib/goals');
const taskCenter = require('./lib/tasks');
const alertRules = require('./lib/alert-rules');
const asinOwners = require('./lib/asin-owners');
const agentWorkspace = require('./lib/agent-workspace');
const monitorSkills = require('./lib/monitor-skills');
/* 巡检执行引擎：进度作业 + 日度档案（工作台 / 折线 / 按日回看共用同一份数据） */
const inspectEngine = require('./lib/inspect-engine');
/* Listing 与视觉 9 Skill 规范层（提示词模板 + 确定性校验 + 决策闸门③） */
const listingSkills = require('./lib/listing-skills-api');
const appRegistry = require('./lib/app-registry');
const appCenter = require('./lib/app-center');
const auth = require('./lib/auth');
const authGuard = require('./lib/auth-guard');
const opsAdmin = require('./lib/ops-admin');
const kb = require('./lib/knowledge-base');
/* 数据中心的统一资源管理 + 知识自生长引擎（所有 Agent 共用，不各自实现一套） */
const resources = require('./lib/resources');
const kg = require('./lib/knowledge-growth');
const kbAssistant = require('./lib/kb-assistant');
const DIAG_TASK = '开发一个真正可以使用的 AI Listing 诊断与优化页面，读取真实 Listing、流量、订单与关键词数据，诊断转化问题并生成可执行优化方案。';

const PORT = Number(process.env.PORT || process.env.LI_PORT || 3000);
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon' };

function send(res, code, body, type) {
  /* 不返回 Access-Control-Allow-Origin：前端与接口同源，同源请求无需 CORS 头；
     通配 * 会让任意站点在用户浏览器里直接调用本服务（P2 安全项已移除）。 */
  res.writeHead(code, { 'Content-Type': type || 'application/json; charset=utf-8',
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '', bytes = 0;
    /* 按真实字节数限流：中文在 UTF-8 下占 3 字节，用字符串长度会低估约 3 倍。 */
    req.on('data', c => {
      bytes += Buffer.isBuffer(c) ? c.length : Buffer.byteLength(String(c), 'utf8');
      data += c;
      if (bytes > 20e6) { reject(new Error('请求体过大')); req.destroy(); }
    });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(new Error('JSON 格式错误')); } });
    req.on('error', reject);
  });
}
function mask(v) {
  const s = String(v || '');
  if (!s) return '';
  if (s.length <= 12) return s.slice(0, 3) + '****' + s.slice(-3);
  return s.slice(0, 7) + '****' + s.slice(-4);
}
function publicState() {
  const s = U.clone(store.load());
  /* 账号/会话/平台财务数据属于全局库，绝不下发到任何业务空间的状态里 */
  ['users', 'authSessions', 'platformCustomers', 'platformCodes', 'platformRevenue', 'platformAudit']
    .forEach(function (k) { delete s[k]; });
  const sec = store.getSecrets();
  const ds = sec.deepseek || {};
  s.config = {
    mcpConfigured: mcp.tokenConfigured(),
    mcpEndpoint: mcp.endpoint(),
    mcpTokenMasked: mask(mcp.token().replace(/^Bearer\s+/, '')),
    deepseekConfigured: !!(ds.apiKey),
    deepseekEndpoint: ds.endpoint || 'https://api.deepseek.com',
    deepseekModel: ds.model || 'deepseek-chat',
    deepseekKeyMasked: mask(vault.open(ds.apiKey)),
    imageConfigured: llm.imageConfigured(),
    imageEndpoint: (sec.imageModel || {}).endpoint || '',
    imageModelName: (sec.imageModel || {}).model || '',
    imageKeyMasked: mask(vault.open((sec.imageModel || {}).apiKey || '')),
    llmProvider: llm.textSettings().provider,
    llmProviderName: llm.textSettings().providerName,
    llmModel: llm.textSettings().model,
    llmConfigured: llm.textConfigured(),
    llmProviders: llm.status().providers.map(function (p) {
      return { key: p.key, name: p.name, configured: p.configured, active: p.active, model: p.model };
    }),
    quotaRules: quotaRules.RULES,
    quotaNote: quotaRules.NOTE,
    serverTime: U.now()
  };
  s.kpis = core.computeKpis(s);
  s.competitorKpis = comp.computeKpis(s);
  return s;
}
function addLog(state, level, action, message, refId) {
  state.collectLogs = state.collectLogs || [];
  state.collectLogs.unshift({ id: U.id('log'), level, action, message, refId: refId || null, at: U.now() });
  if (state.collectLogs.length > 400) state.collectLogs = state.collectLogs.slice(0, 400);
}

/* ---------- AI Listing 诊断：持久化、真实采集、确定性分析 ---------- */
const DIAG_COLL = {
  tasks: 'listingDiagnosisTasks', snap: 'listingSnapshots', funnel: 'listingFunnelMetrics', kw: 'listingKeywordCoverage',
  findings: 'listingDiagnosisFindings', suggestions: 'listingOptimizationSuggestions', versions: 'listingContentVersions',
  images: 'listingImageRecommendations', catalog: 'listingCatalogChecks', experiments: 'listingExperimentPlans', risks: 'listingRiskFindings',
  files: 'listingSourceFiles', thresholds: 'listingThresholdRules', index: 'listingIndexChecks',
  objections: 'listingBuyerObjections', rewrites: 'listingRewriteProposals', assets: 'listingAssetRecommendations'
};
function diagOnly(s, key) { s[key] = s[key] || []; return s[key]; }
function diagAssemble(s, id) {
  const task = diagOnly(s, DIAG_COLL.tasks).find(function (x) { return x.id === id; });
  if (!task) return null;
  const get = function (key) { return diagOnly(s, key).filter(function (x) { return x.taskId === id; }); };
  return Object.assign({}, task, {
    snapshot: (get(DIAG_COLL.snap)[0] || {}).data || {},
    funnelRaw: (get(DIAG_COLL.funnel)[0] || {}).data || {},
    keywordsRaw: get(DIAG_COLL.kw).map(function (x) { return x.data; }),
    findings: get(DIAG_COLL.findings).map(function (x) { return x.data; }),
    suggestions: (function () {
      const out = {};
      get(DIAG_COLL.suggestions).forEach(function (x) { out[x.module] = x.data; });
      out.bullets = get(DIAG_COLL.suggestions).filter(function (x) { return x.module === 'bullets'; })
        .sort(function (a, b) { return a.index - b.index; }).map(function (x) { return x.data; });
      return out;
    })(),
    versions: get(DIAG_COLL.versions).map(function (x) { return x.data; }),
    images: get(DIAG_COLL.images).map(function (x) { return x.data; }),
    catalog: get(DIAG_COLL.catalog).map(function (x) { return x.data; }),
    experiments: get(DIAG_COLL.experiments).map(function (x) { return x.data; }),
    risks: get(DIAG_COLL.risks).map(function (x) { return x.data; }),
    files: get(DIAG_COLL.files).map(function (x) { return x.data; }),
    indexChecks: get(DIAG_COLL.index).map(function (x) { return x.data; }),
    buyerObjections: get(DIAG_COLL.objections).map(function (x) { return x.data; }),
    assetBrief: (get(DIAG_COLL.assets)[0] || {}).data || null,
    thresholdTable: (get(DIAG_COLL.thresholds)[0] || {}).data || null
  });
}
function diagPersist(s, task) {
  const replace = function (key, rows) {
    s[key] = (s[key] || []).filter(function (x) { return x.taskId !== task.id; }).concat(rows);
  };
  replace(DIAG_COLL.snap, [{ taskId: task.id, data: task.snapshot }]);
  replace(DIAG_COLL.funnel, [{ taskId: task.id, data: task.funnelRaw }]);
  replace(DIAG_COLL.kw, (task.keywordsRaw || []).map(function (k, i) { return { taskId: task.id, index: i, data: k }; }));
  replace(DIAG_COLL.findings, (task.findings || []).map(function (f) { return { taskId: task.id, data: f }; }));
  const sug = task.suggestions || {};
  const sugRows = ['title', 'highlight', 'searchTerms'].filter(function (m) { return sug[m]; })
    .map(function (m) { return { taskId: task.id, module: m, index: 0, data: sug[m] }; })
    .concat((sug.bullets || []).map(function (b, i) { return { taskId: task.id, module: 'bullets', index: i + 1, data: b }; }));
  // 已审核的文案不被重新分析覆盖
  const approved = (s[DIAG_COLL.suggestions] || []).filter(function (x) { return x.taskId === task.id && x.data && /已接受|已编辑/.test(x.data.status || ''); });
  approved.forEach(function (a) {
    const i = sugRows.findIndex(function (r) { return r.module === a.module && r.index === a.index; });
    if (i >= 0) sugRows[i] = a;
  });
  replace(DIAG_COLL.suggestions, sugRows);
  replace(DIAG_COLL.images, (task.images || []).map(function (x) { return { taskId: task.id, data: x }; }));
  replace(DIAG_COLL.catalog, (task.catalog || []).map(function (x) { return { taskId: task.id, data: x }; }));
  replace(DIAG_COLL.risks, (task.risks || []).map(function (x) { return { taskId: task.id, data: x }; }));
  const oldExp = (s[DIAG_COLL.experiments] || []).filter(function (x) { return x.taskId === task.id; });
  const mergedExp = (task.experiments || []).map(function (e, i) {
    const old = oldExp[i] && oldExp[i].data;
    return { taskId: task.id, data: old ? Object.assign({}, e, { status: old.status, owner: old.owner, result: old.result, before: old.before, after: old.after, items: old.items && old.items.length ? old.items : e.items }) : e };
  });
  s[DIAG_COLL.experiments] = (s[DIAG_COLL.experiments] || []).filter(function (x) { return x.taskId !== task.id; }).concat(mergedExp);
  replace(DIAG_COLL.thresholds, task.funnel && task.funnel.thresholdTable ? [{ taskId: task.id, data: task.funnel.thresholdTable }] : []);
  replace(DIAG_COLL.index, (task.indexChecks || []).map(function (x) { return { taskId: task.id, data: x }; }));
  replace(DIAG_COLL.objections, (task.buyerObjections || []).map(function (x) { return { taskId: task.id, data: x }; }));
  replace(DIAG_COLL.assets, task.assetBrief ? [{ taskId: task.id, data: task.assetBrief }] : []);
  replace(DIAG_COLL.rewrites, (task.suggestions && task.suggestions.bullets || []).map(function (b, i) {
    return { taskId: task.id, index: i, data: b };
  }));
  const tasks = diagOnly(s, DIAG_COLL.tasks);
  const i = tasks.findIndex(function (x) { return x.id === task.id; });
  const meta = U.clone(task);
  delete meta.snapshot; delete meta.funnelRaw; delete meta.keywordsRaw;
  if (i >= 0) tasks[i] = Object.assign({}, tasks[i], meta); else tasks.unshift(meta);
}
async function diagCollectReal(asin, site, range) {
  const result = { snapshot: {}, funnelRaw: { current: {}, previous: {} }, keywordsRaw: [], sources: [], errors: [], costs: 0,
    mcpEvidence: { collectedAt: U.now(), site: site, asin: asin } };
  const ev = result.mcpEvidence;
  const win = range || {};
  const sd = win.start || U.daysAgo(29), ed = win.end || U.today();
  const sm = String(sd).slice(0, 7), em = String(ed).slice(0, 7);
  const call = async function (name, args) {
    const d = await mcp.callTool(name, Object.assign({}, args, { user_task: DIAG_TASK }), 'AI Listing 诊断读取真实商品、流量、订单与关键词数据');
    result.costs += (d && d._costCredits) || 0;
    return d;
  };
  try {
    const info = await call('get_asin_info', { asins: [asin], country: site });
    const e = (info.entities || [])[0] || {};
    result.snapshot = {
      title: e.title || '', asin: e.asin || asin, site: e.country || site, brand: e.brand || '',
      bullets: e.bulletPoint || [], description: e.productDescription || e.description || '', highlight: '',
      searchTerms: undefined, images: [e.bigPicUrl, e.smallPicUrl].filter(Boolean),
      aplus: { available: undefined, modules: 0 }, category: e.internalCategoryTree && e.internalCategoryTree.categoryName && e.internalCategoryTree.categoryName.original || '',
      parentAsin: null, childAsins: [], color: null,
      size: (e.size && e.size.product) || '', packageSize: (e.size && e.size.package) || '',
      weight: (e.weight && e.weight.product) || '', packageWeight: (e.weight && e.weight.package) || '',
      fbaFee: U.num(e.fbaFee), referralFeeRatio: U.num(e.referralFeeRatio),
      streetDate: e.streetDate || '', fulfillmentType: e.fulfillmentType || '',
      price: U.num(e.price), currency: e.currency || '', stars: U.num(e.stars), ratings: U.num(e.ratings),
      url: e.amazonUrl || '', collectedAt: U.now(), source: 'xydc-mcp:get_asin_info'
    };
    ev.basic = { brand: e.brand || '', price: U.num(e.price), currency: e.currency || '', stars: U.num(e.stars),
      ratings: U.num(e.ratings), streetDate: e.streetDate || '', size: result.snapshot.size,
      packageSize: result.snapshot.packageSize, weight: result.snapshot.weight,
      fbaFee: result.snapshot.fbaFee, referralFeeRatio: result.snapshot.referralFeeRatio,
      fulfillmentType: e.fulfillmentType || '', url: e.amazonUrl || '',
      image: e.bigPicUrl || '', bulletCount: (e.bulletPoint || []).length,
      descriptionLength: String(e.productDescription || e.description || '').length };
    result.sources.push({ name: 'Listing 内容', status: diag.STATUS.FETCHED, detail: '西柚 MCP get_asin_info', at: U.now() });
  } catch (e) {
    result.errors.push('get_asin_info: ' + e.message);
    result.sources.push({ name: 'Listing 内容', status: diag.STATUS.MISSING, detail: e.message, at: U.now() });
  }
  try {
    const tr = await call('get_asin_traffic', { asins: [asin], country: site });
    const e = (tr.entities || [])[0] || {};
    result.funnelRaw.trafficRow = { current: U.num(e.totalTraffic), previous: U.num(e.previous7DaysTotalTraffic),
      status: diag.STATUS.FETCHED, source: '西柚 MCP get_asin_traffic', label: '访问量（西柚总流量）' };
    result.sources.push({ name: '流量', status: diag.STATUS.FETCHED, detail: '西柚 MCP get_asin_traffic（非 Amazon Sessions）', at: U.now() });
  } catch (e) {
    result.errors.push('get_asin_traffic: ' + e.message);
    result.sources.push({ name: '流量', status: diag.STATUS.MISSING, detail: e.message, at: U.now() });
  }
  try {
    const od = await call('get_asin_orders_last_30_days', { asins: [asin], country: site });
    const e = (od.entities || [])[0] || {};
    result.funnelRaw.current.units = U.num(e.orders);
    result.funnelRaw.current.unitsStatus = diag.STATUS.FETCHED;
    result.funnelRaw.current.unitsSource = '西柚 MCP get_asin_orders_last_30_days（近30天）';
    result.sources.push({ name: '订单', status: diag.STATUS.FETCHED, detail: '西柚 MCP get_asin_orders_last_30_days', at: U.now() });
  } catch (e) {
    result.errors.push('get_asin_orders_last_30_days: ' + e.message);
    result.sources.push({ name: '订单', status: diag.STATUS.MISSING, detail: e.message, at: U.now() });
  }
  try {
    const kw = await call('get_asin_keywords', { asin, country: site, page: 1, page_size: 20, sort_field: 'traffic' });
    result.keywordsRaw = (kw.list || []).map(function (k) {
      const ts = k.trafficSummary || {}, traffic = ts.traffic || {}, acq = ts.trafficAcquisitionRate || {};
      const rank = (k.ranks || [])[0] || {};
      return { keyword: k.searchTerm, keywordZh: k.searchTermZh || '', adOrders: null, clicks: null, cvr: null,
        traffic: U.num(traffic.total), organicTraffic: U.num(traffic.organic), advertisingTraffic: U.num(traffic.advertising),
        trafficGrowth: U.num(traffic.totalGrowthRate), acquisitionRate: U.num(acq.total),
        organicPosition: rank.position || '', rank: U.num(rank.totalRank), rankPage: U.num(rank.pageRank),
        rankAt: rank.rankTime || '',
        status: diag.STATUS.FETCHED, source: '西柚 MCP get_asin_keywords' };
    });
    ev.keywordSummary = { total: U.num(kw.total), returned: (kw.list || []).length,
      top: result.keywordsRaw.slice(0, 5).map(function (k) { return { keyword: k.keyword, traffic: k.traffic, rank: k.rank, organicPosition: k.organicPosition }; }) };
    result.sources.push({ name: '关键词', status: diag.STATUS.FETCHED, detail: '西柚 MCP get_asin_keywords（含自然流量/排名/获取率，无广告订单字段）', at: U.now() });
  } catch (e) {
    result.errors.push('get_asin_keywords: ' + e.message);
    result.sources.push({ name: '关键词', status: diag.STATUS.MISSING, detail: e.message, at: U.now() });
  }
  // ===== 补齐：MCP 可提供的其他真实数据（站内漏斗字段仍保持缺失） =====
  const collect = async function (name, sourceName, args, mapper) {
    try {
      const d = await call(name, args);
      const mapped = mapper(d);
      if (mapped === null) {
        result.sources.push({ name: sourceName, status: diag.STATUS.MISSING, detail: '西柚 MCP ' + name + ' 未返回数据', at: U.now() });
        return null;
      }
      result.sources.push({ name: sourceName, status: diag.STATUS.FETCHED, detail: '西柚 MCP ' + name, at: U.now() });
      return mapped;
    } catch (e) {
      result.errors.push(name + ': ' + e.message);
      result.sources.push({ name: sourceName, status: diag.STATUS.MISSING, detail: e.message, at: U.now() });
      return null;
    }
  };
  const dateArgs = { asin, country: site, start_date: sd, end_date: ed };
  ev.infoTrends = await collect('get_asin_info_trends', '商品信息趋势',
    Object.assign({}, dateArgs), function (d) {
      const rows = (d.trends || []).map(function (t) {
        const pd = t.priceDistribution || {};
        const price = U.num(pd.display);
        const hasCoupon = (pd.coupon || []).length > 0, hasDeal = !!pd.deal, hasPromo = (pd.promotion || []).length > 0;
        return { date: t.date, price: price, stars: U.num(t.stars), ratings: U.num(t.ratings),
          coupon: hasCoupon, deal: hasDeal, promotion: hasPromo,
          priceNotes: [hasCoupon ? '优惠券' : '', hasDeal ? 'Deal' : '', hasPromo ? '促销' : ''].filter(Boolean) };
      });
      if (!rows.length) return null;
      const first = rows[0], last = rows[rows.length - 1];
      return { rows: rows, points: rows.length,
        priceStart: first.price, priceEnd: last.price,
        priceChangePct: first.price ? U.round((last.price - first.price) / Math.abs(first.price), 4) : null,
        ratingsStart: first.ratings, ratingsEnd: last.ratings,
        ratingsDelta: last.ratings !== null && first.ratings !== null ? last.ratings - first.ratings : null,
        starsStart: first.stars, starsEnd: last.stars,
        couponDays: rows.filter(function (r) { return r.coupon; }).length,
        dealDays: rows.filter(function (r) { return r.deal; }).length,
        promoDays: rows.filter(function (r) { return r.promotion; }).length };
    });
  ev.contentChanges = await collect('get_asin_info_change_trends', '标题与主图变更',
    Object.assign({}, dateArgs), function (d) {
      const rows = (d.trends || []).filter(function (t) {
        const c = t.current || {}, p = t.previous || {};
        return (c.title && c.title !== p.title) || (c.image && c.image.url && c.image.url !== (p.image && p.image.url));
      }).map(function (t) {
        const c = t.current || {}, p = t.previous || {};
        return { date: t.date, titleChanged: !!(c.title && c.title !== p.title), imageChanged: !!(c.image && c.image.url && c.image.url !== (p.image && p.image.url)),
          titleBefore: p.title || '', titleAfter: c.title || '' };
      });
      return { rows: rows, changeCount: rows.length, titleChanges: rows.filter(function (r) { return r.titleChanged; }).length,
        imageChanges: rows.filter(function (r) { return r.imageChanged; }).length };
    });
  ev.trafficTrends = await collect('get_asin_traffic_trends', '流量趋势（自然/广告）',
    Object.assign({}, dateArgs), function (d) {
      const rows = (d.trends || []).map(function (t) {
        const s = t.summaryTraffic || {}, ps = t.positionTraffic || {};
        return { date: t.date, organic: U.num(s.organic), advertising: U.num(s.advertising),
          or: U.num(ps.or), sp: U.num(ps.sp), sb: U.num(ps.sb), sor: U.num(ps.sor), ac: U.num(ps.ac) };
      });
      if (!rows.length) return null;
      const sum = function (key) { return rows.reduce(function (a, r) { return a + (r[key] || 0); }, 0); };
      const organic = sum('organic'), advertising = sum('advertising');
      const half = Math.max(1, Math.floor(rows.length / 2));
      const avg = function (arr, key) { return arr.length ? U.round(arr.reduce(function (a, r) { return a + (r[key] || 0); }, 0) / arr.length, 2) : null; };
      const early = rows.slice(0, half), late = rows.slice(-half);
      return { rows: rows, points: rows.length, organicTotal: organic, advertisingTotal: advertising,
        adRatio: organic + advertising ? U.round(advertising / (organic + advertising), 4) : null,
        organicAvgEarly: avg(early, 'organic'), organicAvgLate: avg(late, 'organic'),
        advertisingAvgEarly: avg(early, 'advertising'), advertisingAvgLate: avg(late, 'advertising'),
        positionTotals: { or: sum('or'), sp: sum('sp'), sb: sum('sb'), sor: sum('sor'), ac: sum('ac') } };
    });
  // 月度订单固定取近 6 个月（不跟随 29 天诊断窗口，避免只剩 1 个点）
  const monthBack = function (n) {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - n);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  };
  ev.orderTrends = await collect('get_asin_order_trends', '月度订单趋势',
    { asin, country: site, start_month: monthBack(5), end_month: monthBack(0) }, function (d) {
      const rows = (d.trends || []).map(function (t) { return { month: t.date, orders: U.num(t.orders) }; });
      if (!rows.length) return null;
      const first = rows[0], last = rows[rows.length - 1];
      return { rows: rows, points: rows.length, firstMonth: first.month, lastMonth: last.month,
        firstOrders: first.orders, lastOrders: last.orders,
        changePct: first.orders ? U.round((last.orders - first.orders) / Math.abs(first.orders), 4) : null };
    });
  ev.bsr = await collect('get_asin_bsr', 'BSR 与类目树',
    { asin, country: site }, function (d) {
      const ranks = d.classificationRanks || [], tree = d.amzCategoryTree || {};
      if (!ranks.length && !tree.categoryId) return null;
      return { ranks: ranks.map(function (r) { return { rank: U.num(r.rank), name: (r.rankingName && r.rankingName.original) || r.displayName || '',
        translated: (r.rankingName && r.rankingName.translated) || '', categoryId: r.classificationId || '' }; }),
        primaryRank: ranks.length ? U.num(ranks[0].rank) : null,
        categoryName: (tree.browseName && tree.browseName.original) || '', categoryId: tree.categoryId || '',
        categoryTranslated: (tree.browseName && tree.browseName.translated) || '',
        level: U.num(tree.level), url: tree.directUrl || '' };
    });
  ev.variations = await collect('get_asin_variations', '变体结构',
    { asin, country: site }, function (d) {
      if (!d.parentAsin && !(d.childAsins || []).length) return null;
      return { parentAsin: d.parentAsin || '', childAsins: d.childAsins || [],
        dimensions: (d.variationDimensions || []).map(function (x) { return { dimension: x.dimension, options: x.options || [] }; }),
        isChild: !!d.parentAsin && d.parentAsin !== asin, lastUpdated: d.lastUpdatedTime || '',
        note: '接口返回的是该 ASIN 所属变体组信息，父体可能不等于当前 ASIN' };
    });
  ev.keywordCount = await collect('get_asin_keyword_count_trends', '关键词数量趋势',
    { asins: [asin], country: site, start_date: sd, end_date: ed }, function (d) {
      const ent = (d.entities || [])[0] || {}, rows = ent.trends || [];
      if (!rows.length) return null;
      const unpack = function (arr, key) { const hit = (arr || []).find(function (x) { return x.position === key || x.tier === key; }); return hit ? U.num(hit.count) : null; };
      const series = rows.map(function (t) {
        const cd = t.cycleDate || {};
        return { date: cd.startDate || '', organic: unpack(t.summary, 'organic'), advertising: unpack(t.summary, 'advertising'),
          head: unpack(t.rankTier, 'head'), or: unpack(t.positions, 'or'), sp: unpack(t.positions, 'sp') };
      });
      const first = series[0], last = series[series.length - 1];
      return { rows: series, points: series.length,
        organicStart: first.organic, organicEnd: last.organic,
        headStart: first.head, headEnd: last.head,
        organicDelta: last.organic !== null && first.organic !== null ? last.organic - first.organic : null,
        headDelta: last.head !== null && first.head !== null ? last.head - first.head : null };
    });
  ['Sessions', 'Page Views', 'Buy Box Percentage', 'Unit Session Percentage'].forEach(function (name) {
    result.sources.push({ name, status: diag.STATUS.MISSING, detail: '西柚 MCP 不提供该字段，需导入 Business Reports', at: U.now() });
  });
  result.sources.push({ name: '后台 Search Terms', status: diag.STATUS.MISSING, detail: '公开页面不可获取，需授权或人工导入', at: U.now() });
  result.sources.push({ name: '评论原文 / 退货原因', status: diag.STATUS.MISSING, detail: '西柚 MCP 不提供 ASIN 级评论原文与退货数据，需合法接口或人工导入', at: U.now() });
  result.sources.push({ name: '图片组 / A+ 内容', status: diag.STATUS.MISSING, detail: '西柚 MCP 仅提供主图，图片组与 A+ 模块需人工导入', at: U.now() });
  return result;
}
async function diagBuild(task, useAi) {
  task.content = diag.analyzeContent(task.snapshot);
  const f = diag.analyzeFunnel(task.funnelRaw || {});
  if (task.funnelRaw && task.funnelRaw.trafficRow) {
    const r = task.funnelRaw.trafficRow;
    f.rows.push({ label: r.label, current: r.current, previous: r.previous,
      change: r.current !== null && r.previous !== null ? U.round(r.current - r.previous, 2) : null,
      changePct: diag.norm ? U.round((r.current - r.previous) / Math.abs(r.previous || 1), 4) : null,
      status: r.status, source: r.source, estimated: false });
  }
  task.funnel = f;
  // Skill 第 3b 章：阈值表（经验值需以自有账户历史校准，不冒充官方基准）
  f.thresholdTable = diag.buildThresholdTable(f);
  task.keywords = diag.analyzeKeywords(task.keywordsRaw || [], task.snapshot);
  // Skill 第 4 章：意图聚类 + 覆盖矩阵 + 索引验证
  task.keywordCoverage = svc.KeywordCoverageService.matrix(task.keywordsRaw || [], task.snapshot, task.indexChecks || []);
  task.intentClusters = diag.pickPrimaryIntent(task.keywordCoverage);
  task.suggestions = diag.buildSuggestions(task);
  const rw = svc.ListingOptimizationService.rewrite(Object.assign({}, task, { keywordCoverage: task.keywordCoverage }));
  ['title', 'highlight', 'aplus', 'searchTerms'].forEach(function (m) {
    if (rw[m]) task.suggestions[m] = Object.assign({}, task.suggestions[m] || {}, rw[m]);
  });
  task.suggestions.bullets = (task.suggestions.bullets || []).map(function (b, i) {
    return Object.assign({}, b, rw.bullets[i] || {});
  });
  // Skill 第 6 章：买家疑虑驱动的七图与 A+ Brief
  task.buyerObjections = diag.buildBuyerObjections(task.reviewInsight, task.returnsRaw || []);
  task.assetBrief = diag.buildAssetBrief(task);
  task.images = task.assetBrief.images;
  task.catalog = svc.CatalogHealthService.check(task);
  task.risks = diag.buildRisksV2(task);
  task.findings = diag.buildFindings(task).concat(diag.buildMcpEvidenceFindings(task));
  task.experiments = diag.buildExperimentsV2(Object.assign({}, task, { experiments: diag.buildExperiments(task) }));
  task.nineChapters = diag.buildNineChapters(task);
  task.ai = { status: 'not_configured', note: '未配置 DeepSeek API Key，本次结论由规则引擎基于真实数据生成' };
  if (useAi && task.mode !== 'demo' && deepseek.configured()) {
    const facts = JSON.stringify({ asin: task.asin, site: task.site, funnel: task.funnel, findings: task.findings.map(function (x) {
      return { issue_type: x.issue_type, severity: x.severity, evidence: x.evidence, recommendation: x.recommendation };
    }) }).slice(0, 12000);
    const sys = { role: 'system', content: '你是 Amazon Listing 诊断助手。只能使用给定事实，不得编造数据或产品性能。输出 JSON 数组，每项字段：finding_id,issue_type,severity,evidence,source,confidence,recommendation,proposed_content,risk,review_status。severity 只能 P1/P2/P3，evidence 为数组，review_status 固定 待审核。不要输出其他文字。' };
    const user = { role: 'user', content: '真实事实：\n' + facts + '\n请为已证实的问题补充运营解释与建议，不要新增事实。' };
    const r = await deepseek.chat([sys, user]);
    if (r.ok) {
      const checked = diag.validateAiPayload(r.content);
      if (checked.ok) {
        const extra = checked.findings.map(function (x, i) { return Object.assign({}, x, { finding_id: 'ai_' + (i + 1), source: 'DeepSeek ' + r.model, review_status: '待审核' }); });
        task.findings = task.findings.concat(extra);
        task.ai = { status: 'ok', model: r.model, count: extra.length };
      } else task.ai = { status: 'invalid', error: checked.error };
    } else task.ai = { status: 'failed', error: r.error };
  }
  task.updatedAt = U.now();
  return task;
}

/* 注入工具中心：所有 AI 工具复用本服务的真实业务接口 */
agentTools.setDispatcher(function (action, payload) { return dispatch(action, payload); });

/* 巡检结束的一句话摘要：前端进度面板和飞书推送共用这句，口径一致 */
function runSummary(run) {
  if (!run) return '';
  const parts = ['巡检 ' + (run.total || 0) + ' 个商品', '成功 ' + (run.ok || 0)];
  if (run.fail) parts.push('失败 ' + run.fail);
  if (run.skipped) parts.push('未执行 ' + run.skipped);
  if (run.recorded) parts.push('写入日度档案 ' + run.recorded + ' 条');
  if (run.anomalies) parts.push('待处理异常 ' + run.anomalies);
  return parts.join(' · ') + '（' + (run.triggerLabel || '手动巡检') + '）';
}

/* 每个账号一个独立数据空间：
 *   演示账号（isDemo）→ demo（demo-db.json）
 *   真实账号          → acct_<userId>（scopes/acct_<userId>.json），账号之间互不可见
 * 未登录/系统级动作（登录、初始化、平台全局读写）→ main（db.json，只放全局系统数据）。 */
function scopeOfUser(u) {
  if (!u) return null;
  if (u.isDemo) return 'demo';
  const id = String(u.id || '').replace(/[^A-Za-z0-9_]/g, '');
  return id ? ('acct_' + id) : null;
}

/* 全局库专属集合：只放 main，不随账号业务数据下发/复制 */
const GLOBAL_ONLY_KEYS = {
  users: 1, authSessions: 1, platformCustomers: 1, platformCodes: 1,
  platformRevenue: 1, platformAudit: 1, meta: 1
};

/* 一次性迁移：旧版所有真实账号共用 main 里的业务数据。
 * 升级后把这份历史业务数据归到最早创建的运营/管理员账号（不含平台创作者）名下，
 * 其余真实账号从空白空间开始；此后每个账号只读写自己的 acct_<userId>.json。
 * 原 main 里的历史数据保留不动（作为归档与兜底），不会丢。 */
function ensureAccountScopes() {
  const g = store.loadGlobal();
  g.meta = g.meta || {};
  if (g.meta.accountScopesVersion >= 2) return;
  const real = arr0(g.users).filter(function (u) { return u && !u.isDemo; });
  const businessNonEmpty = Object.keys(g).some(function (k) {
    return !GLOBAL_ONLY_KEYS[k] && Array.isArray(g[k]) && g[k].length > 0;
  });
  if (!real.length) {
    if (!businessNonEmpty) { g.meta.accountScopesVersion = 2; store.saveGlobal(g); }
    return;
  }
  const opsLike = real.filter(function (u) { return u.role !== 'creator'; });
  const pool = opsLike.length ? opsLike : real;
  pool.sort(function (a, b) { return String(a.createdAt || '').localeCompare(String(b.createdAt || '')); });
  const primary = pool[0];
  if (businessNonEmpty && primary) {
    const target = scopeOfUser(primary);
    if (target && !fs.existsSync(store.scopeFile(target))) {
      const copy = JSON.parse(JSON.stringify(g));
      Object.keys(GLOBAL_ONLY_KEYS).forEach(function (k) { delete copy[k]; });
      copy.meta = { accountScopeOwner: primary.id, migratedFrom: 'main', migratedAt: U.now() };
      store.saveScope(target, copy);
      g.meta.accountScopeOwner = primary.id;
      g.meta.accountScopeMigratedAt = U.now();
    }
  }
  g.meta.accountScopesVersion = 2;
  store.saveGlobal(g);
}

/* 按登录账号所属数据空间分发请求；同一进程内嵌套调用（Agent 工具再调 dispatch，
 * payload 里通常没有 _user/token）会沿用外层已经设置好的空间；后台定时任务没有外层空间时走 main。 */
async function dispatch(action, p) {
  p = p || {};
  let scope = null;
  if (p._user) scope = scopeOfUser(p._user);
  else if (p.token) {
    try {
      const m = auth.me({ token: p.token });
      if (m && m.ok && m.user) scope = scopeOfUser(m.user);
    } catch (e) { /* token 无效就交给具体 action 报错 */ }
  }
  if (!scope) scope = store.currentScope();
  try { ensureAccountScopes(); } catch (e) { /* 迁移失败不阻塞请求 */ }
  return store.runScope(scope, function () { return dispatchInner(action, p); });
}

async function dispatchInner(action, p) {
  const s = store.load();
  p = p || {};
  /* 使用人标识：前端每次请求带上浏览器本地名字，写进任务 / 运行 / 调用记录，供 AI 工作日志区分 */
  p._actor = String(p.actor || '').trim().slice(0, 20);
  if (String(action).indexOf('selection.') === 0) {
    const selResult = await selApi.handle(action, p, s);
    if (selResult !== null) return selResult;
  }
  if (String(action).indexOf('keyword-research.') === 0) {
    const krResult = await krApi.handle(action, p);
    if (krResult !== null) return krResult;
  }
  switch (action) {
    case 'state': return { ok: true, state: publicState() };

    /* ===== 身份与登录（邮箱 / 手机号 + 口令；角色决定进入哪个工作台） ===== */
    case 'auth.bootstrap': return auth.bootstrap();
    case 'auth.init': return auth.init(p);
    case 'auth.creator.status': return auth.creatorStatus();
    case 'auth.creator.init': return auth.initCreator(p);
    case 'auth.demo.status': return demoStatus();
    case 'auth.demo.init': return initDemo(p);
    case 'auth.demo.reset': return auth.resetDemo(p);
    case 'auth.demo.enter': return enterDemo(p);
    case 'auth.register': return auth.register(p);
    case 'auth.login': return auth.login(p);
    case 'auth.me': return auth.me(p);
    case 'auth.logout': return auth.logout(p);
    case 'auth.changePwd': return auth.changePwd(p);

    /* ===== AI 运营管理工作台（仅 AI 管理员可用） ===== */
    case 'admin.guard': return auth.adminOf(p);
    case 'admin.apps': {
      const g = auth.adminOf(p); if (!g.ok) return g;
      return opsAdmin.apps(p);
    }
    case 'admin.monitor': {
      const g = auth.adminOf(p); if (!g.ok) return g;
      return opsAdmin.monitor(p);
    }
    case 'admin.data': {
      const g = auth.adminOf(p); if (!g.ok) return g;
      return opsAdmin.dataCenter(p);
    }
    case 'admin.roi': {
      const g = auth.adminOf(p); if (!g.ok) return g;
      return opsAdmin.roi(p);
    }
    case 'admin.roi.pricing.save': return opsAdmin.savePricing(p);

    /* ===== 平台管理中心（创作者专属，仅 creator 可访问） ===== */
    case 'platform.overview': return platformConsole.overview();
    case 'platform.customers': return platformConsole.customerList(p);
    case 'platform.customer.get': return platformConsole.customerDetail(p.id);
    case 'platform.customer.create': return platformAdmin.createCustomer(p);
    case 'platform.customer.update': return platformAdmin.updateCustomer(p);
    case 'platform.customer.remove': return platformAdmin.removeCustomer(p.id);
    case 'platform.customer.renew': return platformAdmin.renewCustomer(p);
    case 'platform.plans': return { ok: true, plans: platformAdmin.PLANS };
    case 'platform.codes': return { ok: true, codes: platformAdmin.CODES(), plans: platformAdmin.PLANS };
    case 'platform.code.create': return platformAdmin.createCodes(p);
    case 'platform.code.redeem': return platformAdmin.redeemCode(p);
    case 'platform.code.void': return platformAdmin.voidCode(p);
    case 'platform.revenue': return { ok: true, summary: platformAdmin.revenueSummary(), list: platformAdmin.revenueList(p.limit) };
    case 'platform.monitor': return platformConsole.monitor(p);
    case 'platform.datacenter': return platformConsole.dataCenter(p);
    case 'platform.apps': return platformConsole.apps();
    case 'platform.audit': return platformConsole.audit();
    case 'platform.settings': return platformConsole.settings();
    case 'admin.user.list': return auth.listUsers(p);
    case 'admin.user.save': return auth.saveUser(p);
    case 'admin.users.batch': return auth.batchSaveUsers(p);
    case 'admin.user.remove': return auth.removeUser(p);

    /* ===== 首页 · 每日运营驾驶舱（只读聚合，不消耗积分） ===== */
    case 'home.overview': return home.overview();
    /* 运营导航（按原型重建）：统一筛选 + 真实数据聚合 */
    case 'home.dashboard': return workbench.dashboard(p);
    case 'home.risk.update': return workbench.updateRisk(p);
    /* 目标管理：年度 / 月度 / 产品维度 */
    case 'goals.view': return goals.view(p);
    case 'goals.year.save': return goals.saveYear(p);
    case 'goals.month.save': return goals.saveMonth(p);
    case 'goals.product.save': return goals.saveProduct(p);
    case 'goals.daily.save': return goals.saveDaily(p);
    case 'goals.daily.clear': return goals.clearDaily(p);
    case 'goals.split.year': return goals.splitYear(p);
    case 'goals.split.month': return goals.splitMonthToProducts(p);
    /* 任务中心：Agent / 人工 / 定时任务统一 */
    case 'tasks.view': return taskCenter.view(p);
    case 'tasks.create': return taskCenter.create(p);
    case 'tasks.update': return taskCenter.update(p);
    case 'tasks.remove': return taskCenter.remove(p);
    case 'tasks.fromRisk': return taskCenter.fromRisk(p);
    /* 预警规则中心 */
    case 'alertRules.view': return alertRules.view(p);
    case 'alertRules.save': return alertRules.save(p);
    case 'alertRules.reset': return alertRules.reset(p);
    case 'alertRules.resetAll': return alertRules.resetAll();
    /* ASIN 责任与目标分配 */
    case 'asinOwners.view': return asinOwners.view(p);
    case 'asinOwners.save': return asinOwners.save(p);
    case 'asinOwners.assign': return asinOwners.assign(p);
    case 'asinOwners.clear': return asinOwners.clear(p);
    /* Agent 统一工作空间：今日汇报 / 任务 / 记忆与技能 */
    case 'agentWorkspace.view': return agentWorkspace.view(p);
    case 'agentWorkspace.saveMemory': return agentWorkspace.saveMemory(p);
    case 'agentWorkspace.confirmMemory': return agentWorkspace.confirmMemory(p);
    case 'home.metrics.save': return home.saveMetricIds(p.ids);
    case 'home.tools.save': return home.saveTools(p.list);
    case 'home.todo.update': return home.updateTodo(p);

    /* ===== Listing 生成工作流（六阶段） ===== */
    case 'lg.dashboard': return listingGen.dashboard();
    case 'lg.projects': return listingGen.listProjects();
    case 'lg.agent.chat': return await listingAgent.chat(p);
    case 'lg.project.get': return listingGen.getProject(p.id);
    case 'lg.project.create': return listingGen.createProject(p);
    case 'lg.project.update': return listingGen.updateProject(p);
    case 'lg.project.remove': return listingGen.removeProject(p.id);
    case 'lg.stage.confirm': return listingGen.confirmStage(p);
    /* ===== 一键生成：STEP01 资料 → STEP07 完整交付物 ===== */
    case 'lg.auto.start': return listingAuto.start(p);
    case 'lg.auto.status': return listingAuto.status(p.projectId);
    case 'lg.auto.stop': return listingAuto.requestStop(p.runId);
    case 'lg.auto.result': return listingAuto.result(p.projectId);
    case 'lg.fact.get': return listingGen.getFact(p.projectId);
    case 'lg.fact.save': return listingGen.saveFact(p);
    case 'lg.fact.fromProduct': return listingGen.factFromProduct(p);
    case 'lg.fact.fromKnowledge': return await listingGen.factFromKnowledge(p);
    case 'lg.fact.fromSources': return await listingGen.factFromSources(p);
    case 'lg.project.copyFacts': return listingGen.copyFactsToNewProject(p);
    case 'lg.final.overview': return listingGen.finalOverview(p.projectId);
    case 'lg.final.export': return listingGen.exportFinal(p);

    /* ===== 备货发货助手 ===== */
    case 'sp.overview': return await supplyApi.overview(p);
    case 'sp.brief': return await supplyApi.refreshBrief(p);
    case 'sp.sku': return supplyApi.skuDetail(p);
    case 'sp.calc': return supplyApi.calcBatch(p);
    case 'sp.plan.list': return supplyApi.listPlans();
    case 'sp.plan.save': return supplyApi.savePlan(p);
    case 'sp.plan.confirm': return supplyApi.confirmPlan(p);
    case 'sp.ship.pool': return supplyApi.shipPool(p);
    case 'sp.ship.compare': return supplyApi.shipCompare(p);
    case 'sp.ship.packing': return supplyApi.shipPacking(p);
    case 'sp.ship.confirm': return supplyApi.confirmShip(p);
    case 'sp.po.list': return supplyApi.poList(p);
    case 'sp.po.update': return supplyApi.poUpdate(p);
    case 'sp.track.list': return supplyApi.trackList(p);
    case 'sp.track.update': return supplyApi.trackUpdate(p);
    case 'sp.config.get': return supplyApi.configGet(p);
    case 'sp.config.save': return supplyApi.configSave(p);
    /* 推送 */
    case 'sp.push.get': return supplyPush.getSettings();
    case 'sp.push.save': return supplyPush.saveSettings(p);
    case 'sp.push.test': return await supplyPush.testSend(p);
    case 'sp.push.scan': return await supplyPush.scanAndPush(p);
    case 'sp.push.logs': return supplyPush.logs();
    /* 跨 Agent 联动 */
    case 'sp.link.menu': return supplyLink.capabilityMenu();
    case 'sp.link.checkGrowth': return supplyLink.checkStockForGrowth(p);
    case 'sp.link.crossAlert': return supplyLink.crossAlert(p);
    case 'sp.link.checkPromo': return supplyLink.checkPromo(p);
    /* 卖家精灵（API + MCP） */
    case 'ss.status': return sellersprite.status();
    case 'ss.save': return sellersprite.save(p);
    case 'ss.test': return await sellersprite.test();
    case 'ss.call': return await sellersprite.call(p.tool, p.params);
    /* MCP 多服务商 */
    case 'mcp.list': return mcpHub.allStatus();
    case 'mcp.status': return mcpHub.status(p.key);
    case 'mcp.save': return mcpHub.saveSettings(p.key, p);
    case 'mcp.tools': return await mcpHub.listTools(p.key);
    case 'mcp.call': return await mcpHub.callTool(p.key, p.tool, p.args);
    case 'mcp.test': return await mcpHub.test(p.key);
    /* 选品助手 */
    case 'sa.overview': return selAssist.overview();
    case 'sa.run': return await selAssist.runTask(p);
    case 'sa.candidates': return selAssist.candidates(p);
    case 'sa.candidate.save': return selAssist.saveCandidate(p);
    case 'sa.candidate.update': return selAssist.updateCandidate(p);
    case 'sa.tasks': return selAssist.taskList();
    case 'sa.task.get': return selAssist.taskGet(p);
    case 'sa.seed': return selAssist.seedCandidates();
    /* 14 个选品 Skill */
    case 'sa.skills': return selSkills.menu();
    case 'sa.skill': return selSkills.detail(p.key);
    /* 五个页签业务 */
    case 'sa.research': return selFlow.research(p);
    case 'sa.compare': return selFlow.compare(p);
    case 'sa.decision': return selFlow.decision(p);
    case 'sa.approval': return selFlow.submitApproval(p);
    case 'sa.project': return selFlow.createProject(p);
    case 'sa.strategy': return selFlow.strategy(p);
    case 'sa.strategy.save': return selFlow.saveStrategy(p);
    case 'sa.monitor.save': return selFlow.saveMonitor(p);
    /* Agent 工作区控制 */
    case 'sa.ws.menu': return selWs.commandMenu();
    case 'sa.ws.parse': return selWs.parseInstruction(p.text, p.context);
    case 'sa.ws.exec': return selWs.execute(p.commands, { confirmed: !!p.confirmed });
    case 'sa.ws.logs': return selWs.logs();
    /* 跨 Agent 协作 */
    case 'sa.collab.list': return selCollab.list(p);
    case 'sa.collab.scan': return selCollab.scanOpportunities();
    case 'sa.collab.run': return selCollab.runFlow(p);
    case 'sa.collab.act': return selCollab.actOnOpportunity(p);
    case 'sa.collab.update': return selCollab.updateHandoff(p);
    case 'sa.collab.handoff': return selCollab.handoffDetail(p);
    /* 选品项目（接收推送 + 可行性评估） */
    case 'sp.projects': return selProj.list(p);
    case 'sp.push': return selProj.push(p);
    case 'sp.detail': return selProj.detail(p);
    case 'sp.evaluate': return selProj.evaluate(p);
    case 'sp.update': return selProj.update(p);
    case 'sp.launch': return selProj.toLaunch(p);
    case 'sp.remove': return selProj.remove(p);
    case 'sp.suggestCost': return selProj.suggestCost(p);
    /* 广告优化师 */
    case 'ad.import': {
      const r = adsData.importReport(p);
      /* 导入成功后立刻检查运行中的项目 —— 用户导完新报表就该看到效果，
         不必再去点一次"检查"。检查失败不影响导入结果本身。 */
      if (r && r.ok) {
        try {
          const chk = adsMon.evaluateAll();
          r.monitorCheck = chk;
        } catch (e) {
          r.monitorCheck = { ok: false, error: '监控检查失败：' + e.message };
        }
      }
      return r;
    }
    case 'ad.batches': return adsData.batches();
    case 'ad.diagnose': return adsData.diagnose(p);
    case 'ad.period': return adsData.periodData(p);
    case 'ad.targetBid': return adsCore.targetBid(p);
    case 'ad.reallocate': return adsCore.reallocateBudget(p.campaigns || [], p.totalBudget);
    /* 优化执行 */
    case 'ad.rec.generate': return adsExec.generate(p);
    case 'ad.rec.list': return adsExec.list(p);
    case 'ad.rec.update': return adsExec.update(p);
    case 'ad.rec.execute': return adsExec.execute(p);
    case 'ad.rec.dismiss': return adsExec.dismiss(p);
    case 'ad.projects': return (function () {
      const st = require('./lib/store').load();
      return { ok: true, projects: (st.adsProjects || []) };
    })();
    /* 项目监控自动对比 */
    case 'ad.monitor.eval': return adsMon.evaluateProject(p);
    case 'ad.monitor.all': return adsMon.evaluateAll();
    case 'ad.monitor.alerts': return adsMon.alerts();
    /* 效果复盘与知识库 */
    case 'ad.review.draft': return adsRev.draft(p);
    case 'ad.review.list': return adsRev.list(p);
    case 'ad.review.save': return adsRev.save(p);
    case 'ad.review.confirm': return adsRev.confirm(p);
    case 'ad.review.reject': return adsRev.reject(p);
    case 'ad.kb.search': return adsRev.searchKnowledge(p);
    case 'ad.kb.list': return adsRev.knowledge(p);
    case 'sp.seed': return supplySeed.seed();
    case 'lg.fact.gaps': return { ok: true, gaps: listingGen.factGaps(listingGen.getFact(p.projectId).fact) };
    case 'lg.points.get': return listingGen.getPoints(p.projectId);
    case 'lg.points.generate': return await listingGen.generatePoints(p);
    case 'lg.points.save': return listingGen.savePoints(p);
    case 'lg.copy.list': return listingGen.getCopies(p.projectId);
    case 'lg.copy.generate': return await listingGen.generateCopy(p);
    case 'lg.copy.save': return listingGen.saveCopy(p);
    case 'lg.copy.check': return listingGen.checkCopy(p);
    /* ===== Listing 与视觉 9 Skill：清单 / 详情 / 校验 ===== */
    case 'lg.skills.list': return listingSkills.list(p);
    case 'lg.skills.get': return listingSkills.get(p);
    case 'lg.skills.check': return listingSkills.check(p);
    case 'lg.images.get': return listingGen.getImages(p.projectId);
    case 'lg.brief.get': return listingGen.getBrief(p.projectId);
    case 'lg.brief.plan': return await listingGen.planBrief(p);
    case 'lg.brief.save': return listingGen.saveBrief(p);
    case 'lg.brief.captions': return await listingGen.briefCaptions(p);
    case 'lg.brief.syncAplus': return listingGen.briefSyncAplus(p);
    case 'lg.img.bulkText': return await listingGen.bulkText(p);
    case 'lg.img.region': return listingGen.regionEdit(p);
    case 'lg.img.style': return listingGen.styleTune(p);
    case 'lg.images.plan': return await listingGen.planImages(p);
    case 'lg.images.save': return listingGen.saveImagePlan(p);
    case 'lg.images.generate': return await listingGen.generateImage(p);
    case 'lg.images.qc': return listingGen.recheckImages(p.projectId);
    case 'lg.images.upload': return listingGen.uploadImage(p);
    case 'lg.aplus.get': return listingGen.getAplus(p.projectId);
    case 'lg.aplus.plan': return await listingGen.planAplus(p);
    case 'lg.aplus.save': return listingGen.saveAplus(p);
    case 'lg.aplus.image': return await listingGen.generateAplusImage(p);
    case 'lg.aplus.imageAll': return await listingGen.generateAplusAll(p);
    case 'lg.aplus.imageRegen': return await listingGen.regenerateAplusImages(p);
    case 'lg.audit.run': return await listingGen.runAudit(p);
    case 'lg.audit.get': return listingGen.getAudit(p.projectId);
    case 'lg.audit.autofix': return await listingGen.autoFixAudit(p);
    /* ===== Amazon Listing & A+ 合规审核 Skill（amazon-listing-a-plus-compliance） ===== */
    case 'cs.rules': return listingCompliance.rules();
    case 'cs.audit': return listingCompliance.audit(p.content || p);
    case 'cs.auditProject': return listingCompliance.auditProject(p.projectId || p.id);
    case 'cs.history': return listingCompliance.history(p.projectId);
    case 'lg.versions': return listingGen.versions(p.projectId);
    case 'lg.version.snapshot': return listingGen.snapshotVersion(p);
    case 'lg.version.restore': return listingGen.restoreVersion(p);
    case 'lg.export': {
      /* 合规闸门：最近一次审核有红色问题时，阻断打包导出（文案单项仍可导出，便于修改） */
      const stAudit = require('./lib/store').load();
      const latest = (stAudit.complianceAudits || []).find(function (x) { return x.projectId === p.projectId; });
      if (latest && latest.summary && latest.summary.red_count > 0 && p.kind === 'package') {
        return { ok: false, blocked: true,
          error: '合规审核存在 ' + latest.summary.red_count + ' 项红色问题，已阻断打包导出。请先修正后再执行「合规审核」。',
          blocking: latest.findings.filter(function (f) { return f.risk_level === 'red'; })
            .map(function (f) { return f.finding_id + ' ' + f.location + '：' + f.reason; }) };
      }
      const r = listingExport.build(p);
      if (!r.ok) return r;
      return { ok: true, files: r.files.map(function (f) {
        return { name: f.name, mime: f.mime, size: (f.data && f.data.length) || 0,
          base64: f.base64 || (f.data ? Buffer.from(f.data).toString('base64') : null) };
      }) };
    }
    case 'lg.models': return { ok: true, models: llm.status() };
    /* ===== 多模型选择与配置 ===== */
    case 'llm.providers': return { ok: true, status: llm.status(), providers: llm.PROVIDERS };
    case 'llm.save': return llm.saveProvider(p);
    /* 图片模型：多模型并存，选一条作为当前出图模型 */
    case 'llm.image.list': return { ok: true, imageModels: llm.imageModelsView() };
    case 'llm.image.save': return llm.saveImageModel(p);
    case 'llm.image.remove': return llm.removeImageModel(p.id);
    case 'llm.image.active': return llm.setActiveImageModel(p.id);
    case 'llm.image.test': {
      /* 按用户在连接中心点击的那一条模型测试（p.id），而不是固定用当前激活模型；
         成功后把图片数据一并返回，前端直接展示，避免「点了却看不到图」被当成没反应。 */
      const r = await llm.image('a clean product photo studio background, soft light, no subject',
        { size: '512x512', id: p && p.id });
      return r.ok
        ? { ok: true, model: r.model, size: r.size, b64: r.b64 || null, url: r.url || null,
            note: '图片模型连通，已返回一张测试图（不计入项目）。' }
        : r;
    }
    case 'llm.active': return llm.setActive(String(p.provider || ''));
    case 'llm.select': return llm.selectModel(p);
    /* 供应商连通测试：真实发一次最小请求，失败给出真实原因 */
    case 'llm.testProvider': return await llm.testProvider(p && p.provider);
    /* ===== 统一模型连接器配置中心（大模型 / MCP / 办公软件） ===== */
    case 'connectors.view': return connectors.view();
    case 'connectors.resources': return connectors.resources();
    case 'connectors.grant': return connectors.grant(p);
    case 'connectors.health': return await connectors.health();
    case 'connectors.model.save': return connectors.saveModel(p);
    case 'connectors.model.default': return connectors.setDefault(p);
    case 'connectors.model.toggle': return connectors.toggleModel(p);
    case 'connectors.model.remove': return connectors.removeModel(p);
    case 'connectors.model.test': return await connectors.testModel(p);
    case 'connectors.model.models': return await connectors.fetchModels(p);
    case 'connectors.model.balance': return await connectors.modelBalance(p);
    case 'connectors.mcp.save': return connectors.saveMcp(p);
    case 'connectors.mcp.remove': return connectors.removeMcp(p);
    case 'connectors.mcp.test': return await connectors.testMcp(p);
    case 'connectors.mcp.tools': return connectors.mcpToolList(p);
    case 'connectors.mcp.quota': return await connectors.mcpQuota(p);
    case 'connectors.office.view': return connectors.officeView();
    case 'connectors.office.connect': return await connectors.office.connect(p);
    case 'connectors.office.sendTest': return await connectors.office.sendTest(p);
    case 'connectors.usage': return connectors.usage(p);
    case 'connectors.guides': return { ok: true, guides: connectors.guides.view() };
    case 'llm.projectAsk': {
      const ctx = JSON.stringify(p.context || {}).slice(0, 12000);
      const r = await llm.text([
        { role: 'system', content: '你是亚马逊 Listing 运营顾问。只依据用户提供的项目上下文回答，不得编造产品参数或平台规则。回答简洁、可执行。' },
        { role: 'user', content: '【项目上下文】\n' + ctx + '\n\n【问题】\n' + String(p.question || '') }
      ], { maxTokens: 1200 });
      return r.ok ? { ok: true, answer: r.content } : r;
    }

    /* ===== 活动日历 / 业务聚合中心（真实数据，不花积分） ===== */
    case 'cal.overview': return calendar.overview(p);
    case 'ops.pages': return { ok: true, pages: opsHub.PAGES };
    case 'ops.page': return opsHub.page(p.view);
    case 'ops.analytics': return opsHub.analytics(p);
    case 'ops.dataCenter': return opsHub.dataCenter();
    case 'selection.projects': return opsHub.selectionProjects();

    /* ===== 全局 AI 运营助手（悬浮，只读问答，不额外消耗积分） ===== */
    case 'ai.assistant.ask': return aiAssistant.ask(p.question);
    case 'ai.assistant.suggestions': return { ok: true, suggestions: aiAssistant.SUGGESTIONS };

    /* ===== AI 运营助手 · 独立工作台（主 Agent / 工具中心 / 会话 / 任务 / 成果） ===== */
    case 'agent.bootstrap': {
      const ov = home.overview();
      return {
      ok: true,
      overview: { sync: ov.sync && ov.sync.list, inspectionRun: ov.inspectionRun, date: ov.date },
      capabilities: agent.capabilities().capabilities,
      tools: agentTools.TOOLS(),
      suggestions: agent.suggestions().suggestions,
      sessions: agent.sessionList().sessions,
      artifacts: agent.artifactList().artifacts,
      memories: agent.memoryList().memories,
      schedules: agent.scheduleList().schedules,
      files: agentFiles.list(p.sessionId).files,
      callableApps: appRegistry.callableApps(),
      sourceNote: '工具中心全部复用工作台真实业务接口；花积分与写操作需人工审批。AI 助手可自动发现应用中心中已启用的应用。'
      };
    }
    case 'agent.capabilities': return agent.capabilities();
    case 'agent.capabilities.save': return agent.saveCapabilities(p.values);
    case 'agent.tools': return { ok: true, tools: agentTools.TOOLS() };
    /* ===== AI 运营助手 · 数据上下文与分析报告 ===== */
    case 'ai.context.options': return aiContext.options();
    case 'ai.context.summary': return aiContext.summarize(p.context);
    case 'ai.context.snapshot': return { ok: true, snapshot: aiContext.snapshot(p.context) };
    case 'ai.report.build': {
      const type = p.type || aiReport.detect(p.question, p.intent);
      const report = aiReport.build(type, p.context || {});
      return { ok: true, type: type, report: report };
    }
    case 'agent.suggestions': return agent.suggestions();
    case 'agent.knowledge.search': return agentTools.runTool('knowledge.search', p, { capabilities: agent.capabilities().capabilities });
    case 'agent.session.list': return agent.sessionList();
    case 'agent.session.create': return agent.sessionCreate(p);
    case 'agent.session.get': return agent.sessionGet(p.id);
    case 'agent.session.rename': return agent.sessionRename(p);
    case 'agent.session.pin': return agent.sessionPin(p);
    case 'agent.session.delete': return agent.sessionDelete(p.id);
    case 'agent.memory.list': return agent.memoryList();
    case 'agent.memory.add': return agent.memoryAdd(p);
    case 'agent.memory.remove': return agent.memoryRemove(p.id);
    case 'agent.schedule.list': return agent.scheduleList();
    case 'agent.schedule.create': return agent.scheduleCreate(p);
    case 'agent.schedule.toggle': return agent.scheduleToggle(p);
    case 'agent.schedule.remove': return agent.scheduleRemove(p.id);
    case 'agent.schedule.run': {
      const r = await agent.runScheduled(p.prompt);
      if (r.ok) agent.scheduleMarkRun(p.id, r.pausedForApproval ? 'awaiting_approval' : 'done');
      return r;
    }
    case 'agent.artifact.list': return agent.artifactList(p.module);
    case 'agent.artifact.save': return agent.saveArtifact(p);
    case 'agent.file.upload': return agentFiles.upload(p);
    case 'agent.file.list': return agentFiles.list(p.sessionId);
    case 'agent.file.remove': return agentFiles.remove(p.id);
    case 'agent.task.create': return agent.taskCreate(p);
    case 'agent.task.get': return agent.taskGet(p.id);
    case 'agent.task.list': return agent.taskList(p.sessionId);
    case 'agent.task.step': return agent.taskStep(p);
    case 'agent.task.control': return agent.taskControl(p);

    /* ===== 新品上市工作流（12 阶段串联已有助手能力） ===== */
    case 'launch.list': return launchFlow.list();
    case 'launch.get': return launchFlow.get(p.id);
    case 'launch.create': return launchFlow.create(p);
    case 'launch.update': return launchFlow.update(p);
    case 'launch.remove': return launchFlow.remove(p);
    case 'launch.stage.set': return launchFlow.stageSet(p);
    case 'launch.readiness.toggle': return launchFlow.readinessToggle(p);
    case 'launch.monitor.plan': return launchFlow.monitorPlan(p);
    case 'launch.fromListing': return launchFlow.fromListing(p);
    case 'launch.demo.seed': return launchFlow.seedDemo();

    /* ===== 新品项目管理（六阶段） ===== */
    case 'launchp.list': return launchProject.list(p);
    case 'launchp.detail': return launchProject.detail(p.id);
    case 'launchp.create': return launchProject.create(p);
    case 'launchp.update': return launchProject.update(p);
    case 'launchp.remove': return launchProject.remove(p.id);
    case 'launchp.task.set': return launchProject.setTask(p);
    case 'launchp.task.add': return launchProject.addTask(p);
    case 'launchp.task.del': return launchProject.delTask(p);
    case 'launchp.log.add': return launchProject.addLog(p);
    case 'launchp.file.save': return launchProject.saveFile(p);
    case 'launchp.file.versions': return launchProject.fileVersions(p);
    case 'launchp.confirmLaunch': return launchProject.confirmLaunch(p);

    /* ===== 新品推广节奏监控 ===== */
    case 'promo.list': return promoList(p);
    case 'promo.detail': return promoDetail(p);
    case 'promo.create': return promoAdmin.create(p);
    case 'promo.fromProject': return promoAdmin.createFromProject(p);
    case 'promo.update': return promoAdmin.update(p);
    case 'promo.remove': return promoAdmin.remove(p.id);
    case 'promo.task.set': return promoAdmin.setTask(p);
    case 'promo.task.add': return promoAdmin.addTask(p);
    case 'promo.actual.set': return promoAdmin.setActual(p);
    case 'promo.cost.set': return promoAdmin.setCost(p);
    case 'promo.keywords.set': return promoAdmin.setKeywords(p);
    case 'promo.ads.set': return promoAdmin.setAds(p);
    case 'promo.op.add': return promoAdmin.addOp(p);
    case 'promo.op.review': return promoAdmin.reviewOp(p);
    case 'promo.review.add': return promoAdmin.addReview(p);
    case 'launch.demo.clear': return launchFlow.clearDemo();

    /* ===== asin竞品监控助手（监控组 / 真实采集 / 变化检测 / 影响分析 / 提醒推送） ===== */
    case 'monitor.overview': return monitorCenter.overview();
    case 'monitor.group.get': return monitorCenter.groupDetail(p);
    case 'monitor.group.save': return monitorCenter.saveGroup(p);
    case 'monitor.group.remove': return monitorCenter.removeGroup(p);
    case 'monitor.group.toggle': return monitorCenter.toggleGroup(p);
    case 'monitor.group.copy': return monitorCenter.copyGroup(p);
    case 'monitor.collect': return await monitorCenter.collect(p);
    case 'monitor.keywords.collect': return await monitorCenter.collectKeywords(p);
    case 'monitor.rule.save': return monitorCenter.ruleSave(p);
    case 'monitor.rule.remove': return monitorCenter.ruleRemove(p);
    case 'monitor.rule.copy': return monitorCenter.ruleCopy(p);
    case 'monitor.event.update': return monitorCenter.eventUpdate(p);
    case 'monitor.notification.push': return monitorCenter.notificationPush(p);

    /* ---------------- 关键词监控助手 ---------------- */
    case 'kw.seo': return keywordApi.seoPage(p);
    case 'kw.ads': return keywordApi.adsPage(p);
    case 'kw.product.save': return keywordApi.productSave(p);
    case 'kw.product.remove': return keywordApi.productRemove(p);
    case 'kw.product.reorder': return keywordApi.productReorder(p);
    case 'kw.product.detail': return keywordApi.productDetail(p);
    case 'kw.keyword.save': return keywordApi.keywordSave(p);
    case 'kw.keyword.bulkAdd': return keywordApi.keywordBulkAdd(p);
    case 'kw.keyword.remove': return keywordApi.keywordRemove(p);
    case 'kw.keyword.detail': return keywordApi.keywordDetail(p);
    case 'kw.alerts': return keywordApi.alertsList(p);
    case 'kw.alert.update': return keywordApi.alertUpdate(p);
    case 'kw.todos': return keywordApi.todosList(p);
    case 'kw.todo.save': return keywordApi.todoSave(p);
    case 'kw.op.create': return keywordApi.opCreate(p);
    case 'kw.op.list': return keywordApi.opList(p);
    case 'kw.op.update': return keywordApi.opUpdate(p);
    case 'kw.review.list': return keywordApi.reviewList(p);
    case 'kw.review.report': return keywordApi.reviewReport(p);
    case 'kw.calc.cpc': return keywordApi.cpcCalculator(p);
    case 'kw.placement': return keywordApi.placementValue(p);
    case 'kw.alerts.detect': return keywordApi.detectAlerts(p);
    case 'kw.collect': return await keywordCollector.collectProduct(p);
    case 'kw.collect.all': return await keywordCollector.collectAll();
    case 'kw.listingCoverage': return keywordCollector.checkListingCoverage(p && p.productId);
    case 'kw.agent.logs': return keywordApi.agentLogs(p);
    case 'kw.ads.import': return keywordApi.adsImport(p);
    case 'monitor.notification.test': return monitorCenter.notificationTest(p);
    case 'monitor.task.create': return monitorCenter.taskCreate(p);
    case 'monitor.report': return monitorCenter.reportMarkdown(p);
    case 'monitor.demo.seed': return monitorCenter.seedDemo();
    case 'monitor.demo.clear': return monitorCenter.clearDemo();
    case 'monitor.scheduler.run': return await monitorCenter.runDue();
    case 'monitor.skill.list': return monitorSkills.list();
    case 'monitor.skill.run': return await monitorSkills.run(p);
    case 'monitor.review': return monitorSkills.review(p);
    // 验收模拟（仅 LI_ACCEPTANCE=1 时启用，数据全部标记 TEST）
    case 'monitor.test.change': return monitorCenter.simulateTestChange(p);
    case 'monitor.test.keyword': return monitorCenter.simulateTestKeyword(p);
    case 'monitor.test.failure': return monitorCenter.simulateTestFailure(p);

    /* ===== AI 运营团队 · Agent 档案与「消息与汇报」配置 ===== */
    case 'agent.profile.list': return agentProfiles.list();
    case 'agent.profile.save': return agentProfiles.save(p);
    case 'agent.profile.preview': return agentProfiles.preview(p);

    /* ===== Agent 管理中心：能力绑定 / 自动化规则 / 汇报渠道 / 记忆 / 运行日志 ===== */
    case 'agentHub.view': return agentHub.view(p);
    /* AI 羊羊办公室：真实状态聚合（状态/位置/今日表现/下次执行） */
    case 'agentOffice.dashboard': return agentOffice.dashboard(p);
    case 'agentHub.binding.save': return agentHub.saveBinding(p);
    case 'agentHub.deps.check': return agentHub.checkDeps(p);
    case 'agentHub.automation.save': return agentHub.saveAutomation(p);
    case 'agentHub.automation.toggle': return agentHub.toggleAutomation(p);
    case 'agentHub.automation.remove': return agentHub.removeAutomation(p);
    case 'agentHub.automation.duplicate': return agentHub.duplicateAutomation(p);
    case 'agentHub.automation.run': {
      const run = await agentHub.runAutomation(p);
      /* 规则配置了推送渠道时，执行完把真实结果推送到办公群；推送失败不影响执行结果 */
      let push = { ok: true, skipped: 'no-channel' };
      if (run && run.ok && (p && p.id)) {
        try { push = await reportScheduler.pushAutomationResult({ id: p.id, result: run, force: !!(p && p.force) }); }
        catch (e) { push = { ok: false, error: e.message || '推送失败' }; }
      }
      return Object.assign({}, run, { push: push });
    }
    case 'agentHub.report.save': return agentHub.saveReport(p);
    case 'agentHub.report.sendNow': return await reportScheduler.sendNow(p);
    case 'agentHub.report.status': return reportScheduler.status(p);
    /* ASIN 变动推送：巡检后自动调用；force=1 可手动验证（按订阅渠道真实发送） */
    case 'agentHub.report.asinChange': return await reportScheduler.onAsinChange({ source: p && p.source || '手动验证', force: !!(p && p.force) });
    case 'agentHub.memory.save': return agentHub.saveMemory(p);
    case 'agentHub.memory.confirm': return agentHub.confirmMemory(p);
    case 'agentHub.logs': {
      const hv = agentHub.view({ agent: p.agent });
      return { ok: true, logs: hv.logs, stats: hv.stats };
    }
    case 'agentHub.models.check': return await agentHub.checkModels(p);
    case 'agentHub.model.test': return await agentHub.testAgentModel(p);

    /* ===== AI 工作日志：全公司 AI 使用记录（任务 / 应用运行 / 模型调用） ===== */
    case 'aiLogs.view': return aiLogs.view(p);

    /* ===== AI 助手页头：一句话总结 + 工作成果（时间 / 项目筛选） ===== */
    case 'agent.brief': return agentBrief.brief(p);

    /* ===== 办公软件连接中心（配置原型，未对接真实开放平台） ===== */
    case 'office.status': return officeConnect.status();
    case 'office.connect': return await officeConnect.connect(p);
    case 'office.sendTest': return await officeConnect.sendTest(p);
    case 'office.sendCard': return await officeConnect.sendCard(p);
    case 'office.messages': return { ok: true, messages: officeConnect.messageList() };
    /* Agent 对话：大模型 + 页面真实数据上下文 */
    case 'agent.chat': return await agentChat.ask(p);
    case 'agent.chat.tasks': return agentChat.taskList(p.agentKey, p.limit);
    case 'agent.chat.workflows': return agentChat.workflowsFor(p.view);

    /* ===== AI 总司令：跨 Agent 调度 ===== */
    case 'agent.orchestrate.create': return orchestrator.create(p);
    case 'agent.orchestrate.list': return orchestrator.list(p.limit);
    case 'agent.orchestrate.get': return orchestrator.get(p.id);
    case 'agent.orchestrate.run': return await orchestrator.runSubtask(p);
    case 'agent.orchestrate.runAll': return await orchestrator.runAll(p);
    case 'agent.orchestrate.summary': return orchestrator.summary(p.id);
    case 'agent.orchestrate.remove': return orchestrator.remove(p.id);
    case 'agent.orchestrate.meta': return { ok: true, dispatchable: orchestrator.DISPATCHABLE, templates: orchestrator.TEMPLATES.map(function (t) { return { id: t.id, name: t.name }; }) };

    /* ===== 自动化：定时任务 ===== */
    case 'automation.list': return automation.list();
    case 'automation.create': return automation.create(p);
    case 'automation.update': return automation.update(p);
    case 'automation.remove': return automation.remove(p.id);
    case 'automation.run': return await automation.runOnce(p.id, 'manual');
    case 'automation.history': return automation.history(p.id, p.limit);
    case 'automation.runDue': return await automation.runDue();
    case 'agent.chat.model': return { ok: true, configured: llm.textConfigured(), status: llm.status() };
    case 'office.appProbe': {
      const aid = (p && p.appId) || '';
      const asec = (p && p.appSecret) || '';
      if (!aid || !asec) return { ok: false, error: '请提供 App ID 与 App Secret' };
      try {
        return Object.assign({ ok: true }, await officeConnect.appProbe(aid, asec));
      } catch (e) {
        return { ok: false, error: '探测失败：' + e.message };
      }
    }

    /* ===== 商品与知识库管理（真实文件夹 / 导入切分 / 知识库问答，不消耗积分） ===== */
    case 'kb.bootstrap': {
      kb.ensureProductFolders();
      return { ok: true, tree: kb.tree(), folders: kb.folders(), stats: kb.stats(),
        deepseek: deepseek.configured(), chatSessions: kbAssistant.chatList(p.folderId).sessions };
    }
    case 'kb.folders': return { ok: true, tree: kb.tree(), folders: kb.folders() };
    case 'kb.folder.ensure': return kb.ensureProductFolders();
    case 'kb.folder.create': return kb.folderCreate(p);
    case 'kb.folder.rename': return kb.folderRename(p);
    case 'kb.folder.delete': return kb.folderDelete(p.id);
    case 'kb.import': return kb.addDoc(p);
    case 'kb.docs': return kb.docs(p.folderId);
    case 'kb.doc.get': return kb.docGet(p.id);
    case 'kb.doc.remove': return kb.docRemove(p.id);
    case 'kb.doc.move': return kb.docMove(p);
    case 'kb.search': return { ok: true, hits: kb.search(p.query, p.folderId, p.limit) };
    case 'kb.ask': return kbAssistant.ask(p);
    case 'kb.chat.list': return kbAssistant.chatList(p.folderId);
    case 'kb.chat.get': return kbAssistant.chatGet(p.id);
    case 'kb.chat.new': return kbAssistant.chatNew(p.folderId, p.title);
    case 'kb.chat.remove': return kbAssistant.chatRemove(p.id);

    /* ===== 数据中心：统一资源管理（产品 / 竞品 / 关键词 / 报表 / 数据源 / 导入） ===== */
    case 'res.overview': return resources.overview();
    case 'res.products': return resources.products(p);
    case 'res.product.get': return resources.productGet(p.id);
    case 'res.product.save': return resources.productSave(p);
    case 'res.product.remove': return resources.productRemove(p);
    case 'res.competitors': return resources.competitors(p);
    case 'res.competitor.history': return resources.competitorHistory(p);
    case 'res.keywords': return resources.keywords(p);
    case 'res.reports': return resources.reports(p);
    case 'res.imports': return resources.importRecords(p);
    case 'res.dataSources': return resources.dataSources();
    case 'res.report.import': return resources.importReport(p);
    case 'res.products.import': return resources.importProducts(p);

    /* ===== 知识自生长引擎（反馈 / 建议 / 归档 / 版本 / 生长记录 / 设置 / 检索） ===== */
    case 'kg.settings': return { ok: true, settings: kg.settings(), modes: kg.MODES, reasons: kg.DISLIKE_REASONS };
    case 'kg.settings.save': return kg.saveSettings(p);
    case 'kg.stats': return kg.stats();
    case 'kg.items': return kg.items(p);
    case 'kg.item.get': return kg.itemGet(p.id);
    case 'kg.item.move': return kg.moveItem(p);
    case 'kg.item.revoke': return kg.revokeItem(p);
    case 'kg.item.restore': return kg.restoreItem(p);
    case 'kg.item.delete': return kg.deleteItem(p);
    case 'kg.suggestions': return kg.suggestions(p);
    case 'kg.suggestion.create': return kg.createSuggestion(p);
    case 'kg.suggestion.archive': return kg.archive(p);
    case 'kg.suggestion.ignore': return kg.ignoreSuggestion(p);
    case 'kg.suggestion.batch': return kg.batchDecide(p);
    case 'kg.suggestion.reinterpret': return kg.reinterpret(p);
    case 'kg.feedback': return kg.feedback(p);
    case 'kg.like': return kg.onLike(p);
    case 'kg.dislike': return kg.onDislike(p);
    case 'kg.extract': return kg.extractFromChat(p);
    case 'kg.search': return kg.searchKnowledge(p);
    case 'kg.retrieve': return kg.retrieve(p);
    case 'kg.logs': return kg.growthLogs(p);

    /* ===== AI 应用中心（统一能力注册 / 运行 / 导入 / 编排 / 自定义） ===== */
    case 'app.bootstrap': {
      const caps = agent.capabilities().capabilities;
      const flags = {}; Object.keys(caps).forEach(function (k) { flags[k] = caps[k].enabled; });
      return {
        ok: true,
        types: appRegistry.TYPES, categories: appRegistry.CATEGORIES,
        apps: appRegistry.all(p.filters),
        stats: appRegistry.stats(),
        nodeTypes: appCenter.NODE_TYPES,
        workflows: appCenter.workflowList().workflows,
        runs: appCenter.runs({}).runs.slice(0, 30),
        runSummary: appCenter.runs({}).summary,
        agents: appCenter.crudList('appCenterAgents').items,
        prompts: appCenter.crudList('appCenterPrompts').items,
        connectors: appCenter.connectors().connectors,
        imports: appCenter.importList().imports,
        callableApps: appRegistry.callableApps(),
        sourceNote: '应用中心与 AI 运用总助手共享同一套注册与执行引擎；内置应用复用工作台真实工具，规划能力不冒充可用。'
      };
    }
    case 'app.types': return { ok: true, types: appRegistry.TYPES, categories: appRegistry.CATEGORIES };
    case 'app.list': return { ok: true, apps: appRegistry.all(p.filters), stats: appRegistry.stats() };
    case 'app.get': { const a = appRegistry.get(p.id); return a ? { ok: true, app: a } : { ok: false, error: '应用不存在' }; }
    case 'app.favorite': return appRegistry.favorite(p.id, p.on !== false);
    case 'app.status': return appRegistry.setStatus(p.id, p.status);
    case 'app.upsert': return appRegistry.upsertCustom(p.app);
    case 'app.remove': return appRegistry.remove(p.id);
    case 'app.versions': return appRegistry.versions(p.id);
    case 'app.restore': return appRegistry.restore(p.id, p.version);
    case 'app.validateDeps': return appRegistry.validateDeps(p.deps);
    case 'app.preview': return appCenter.previewRun(p.id);
    case 'app.run': {
      const caps = agent.capabilities().capabilities;
      const flags = {}; Object.keys(caps).forEach(function (k) { flags[k] = caps[k].enabled; });
      return appCenter.runApp(p.id, p.params, { approved: p.approved !== false, capabilities: flags, trigger: p.trigger || 'manual', actor: p._actor });
    }
    case 'app.test': {
      const caps = agent.capabilities().capabilities;
      const flags = {}; Object.keys(caps).forEach(function (k) { flags[k] = caps[k].enabled; });
      return appCenter.testApp(p.id, p.params, { approved: p.approved !== false, capabilities: flags });
    }
    case 'app.runs': return appCenter.runs(p.filters);
    case 'app.import.skill': return appCenter.importSkill(p);
    case 'app.import.list': return appCenter.importList();
    case 'app.import.register': return appCenter.registerImported(p.importId, p);
    case 'app.workflow.list': return appCenter.workflowList();
    case 'app.workflow.detail': {
      const s = store.load();
      const wf = (Array.isArray(s.appCenterWorkflows) ? s.appCenterWorkflows : []).find(function (x) { return x.id === p.id; });
      if (!wf) return { ok: false, error: '工作流不存在' };
      return { ok: true, workflow: Object.assign({}, wf, { executable: appCenter.isWorkflowExecutable(wf) }) };
    }
    case 'app.workflow.save': return appCenter.saveWorkflow(p);
    case 'app.workflow.delete': return appCenter.deleteWorkflow(p.id);
    case 'app.workflow.run': {
      const caps = agent.capabilities().capabilities;
      const flags = {}; Object.keys(caps).forEach(function (k) { flags[k] = caps[k].enabled; });
      return appCenter.runWorkflow(p.id, { capabilities: flags, trigger: p.trigger || 'manual', actor: p._actor });
    }
    case 'app.agent.list': return appCenter.crudList('appCenterAgents');
    case 'app.agent.save': return appCenter.crudSave('appCenterAgents', p.item);
    case 'app.agent.remove': return appCenter.crudRemove('appCenterAgents', p.id);
    case 'app.prompt.list': return appCenter.crudList('appCenterPrompts');
    case 'app.prompt.save': return appCenter.crudSave('appCenterPrompts', p.item);
    case 'app.prompt.remove': return appCenter.crudRemove('appCenterPrompts', p.id);
    case 'app.connector.list': return appCenter.connectors();
    case 'app.connector.save': return appCenter.crudSave('appCenterConnectors', p.item);
    case 'app.connector.remove': return appCenter.crudRemove('appCenterConnectors', p.id);

    case 'config.save': {
      const sec = store.getSecrets();
      sec.xiyou = Object.assign({}, sec.xiyou, { endpoint: p.endpoint || mcp.DEFAULT_ENDPOINT });
      if (p.token) sec.xiyou.token = vault.seal(p.token);
      store.setSecrets(sec);
      if (p.toHandRule) s.settings.toHandRule = Object.assign({}, s.settings.toHandRule, p.toHandRule);
      store.save(s);
      return { ok: true, config: publicState().config };
    }
    case 'config.tokenStatus': return { ok: true, configured: !!mcp.token(), endpoint: mcp.endpoint() };
    case 'config.quota': {
      try {
        const raw = await mcp.getQuota();
        const d = raw || {};
        const monthly = d.monthly || {}, weekly = d.weekly || {};
        return {
          ok: true,
          quota: {
            planName: d.planName || d.planId || '—',
            accountStatus: d.accountStatus || '—',
            monthly: { limit: monthly.limit, used: monthly.used, remaining: monthly.remaining, resetTime: monthly.resetTime },
            weekly: { limit: weekly.limit, used: weekly.used, remaining: weekly.remaining, resetTime: weekly.resetTime },
            totalAvailable: d.totalAvailable,
            maxSingleCall: d.maxSingleCall,
            creditPacks: d.creditPacks || { count: 0, remaining: 0 },
            cost: (d._costCredits !== undefined ? d._costCredits : (d.cost_credits !== undefined ? d.cost_credits : null)),
            queriedAt: d.queriedAt || U.now(),
            note: d.note || ''
          }
        };
      } catch (e) { return { ok: false, error: '额度查询失败：' + e.message }; }
    }
    case 'config.deepseek.save': {
      const sec = store.getSecrets();
      const cur = sec.deepseek || {};
      const next = {
        endpoint: String(p.endpoint || cur.endpoint || 'https://api.deepseek.com').trim(),
        model: String(p.model || cur.model || 'deepseek-chat').trim(),
        apiKey: vault.seal(p.apiKey ? String(p.apiKey).trim() : vault.open(cur.apiKey || ''))
      };
      if (!/^https?:\/\//i.test(next.endpoint)) return { ok: false, error: 'API 地址必须以 http(s):// 开头' };
      sec.deepseek = next;
      store.setSecrets(sec);
      return { ok: true, config: publicState().config };
    }

    case 'config.image.save': {
      const sec = store.getSecrets();
      const cur = sec.imageModel || {};
      const next = {
        provider: String(p.provider || cur.provider || 'openai-compatible').trim(),
        endpoint: String(p.endpoint || cur.endpoint || '').trim(),
        model: String(p.model || cur.model || '').trim(),
        size: String(p.size || cur.size || '1024x1024').trim(),
        apiKey: vault.seal(p.apiKey ? String(p.apiKey).trim() : vault.open(cur.apiKey || ''))
      };
      if (next.endpoint && !/^https?:\/\//i.test(next.endpoint)) return { ok: false, error: 'API 地址必须以 http(s):// 开头' };
      sec.imageModel = next;
      store.setSecrets(sec);
      return { ok: true, models: llm.status() };
    }
    case 'config.text.save': {
      const sec = store.getSecrets();
      const cur = sec.deepseek || {};
      const next = {
        endpoint: String(p.endpoint || cur.endpoint || 'https://api.deepseek.com').trim(),
        model: String(p.model || cur.model || 'deepseek-chat').trim(),
        maxTokens: Number(p.maxTokens) || cur.maxTokens || 4000,
        temperature: (p.temperature === undefined || p.temperature === '') ? (cur.temperature === undefined ? 0.4 : cur.temperature) : Number(p.temperature),
        apiKey: vault.seal(p.apiKey ? String(p.apiKey).trim() : vault.open(cur.apiKey || ''))
      };
      if (!/^https?:\/\//i.test(next.endpoint)) return { ok: false, error: 'API 地址必须以 http(s):// 开头' };
      sec.deepseek = next;
      store.setSecrets(sec);
      return { ok: true, models: llm.status() };
    }

    case 'product.add': {
      const asins = U.uniq((p.asins || (p.asin ? [p.asin] : [])).map(x => String(x).trim().toUpperCase()).filter(Boolean));
      if (!asins.length) return { ok: false, error: '请填写 ASIN' };
      // 站点支持多选：为每个 ASIN × 每个站点各建立一条监控记录
      const sites = U.uniq((Array.isArray(p.sites) && p.sites.length ? p.sites : [p.site || 'JP'])
        .map(x => String(x).trim().toUpperCase()).filter(Boolean));
      let added = 0, skipped = 0;
      const targets = [];
      asins.forEach(asin => {
        sites.forEach(site => {
          if ((s.products || []).some(x => x.asin === asin && x.site === site)) { skipped++; return; }
          const prod = { id: U.id('p'), asin, sku: p.sku || '', site,
            category: p.category || '', group: p.group || '默认分组', enabled: true,
            titleSnapshot: p.title || '', createdAt: U.now(), lastSuccessAt: null, monitored: true };
          s.products.push(prod);
          targets.push({ asin, site });
          added++;
        });
      });
      addLog(s, 'info', 'product.add', '添加监控 ASIN ' + asins.join('、') + '（站点：' + sites.join('/') + '）', null);
      store.save(s);
      return { ok: true, added, skipped, targets, state: publicState() };
    }
    case 'product.remove': {
      s.products = (s.products || []).filter(x => x.id !== p.id);
      store.save(s); return { ok: true, state: publicState() };
    }
    case 'product.toggle': {
      const prod = (s.products || []).find(x => x.id === p.id);
      if (!prod) return { ok: false, error: '商品不存在' };
      prod.enabled = !!(p.enabled);
      store.save(s); return { ok: true, state: publicState() };
    }
    case 'batch.toggle': {
      const ids = p.ids || [];
      let changed = 0;
      (s.products || []).forEach(x => {
        if (ids.indexOf(x.id) >= 0) { x.enabled = !(p.enabled !== undefined ? p.enabled : x.enabled); changed++; }
      });
      store.save(s); return { ok: true, changed, state: publicState() };
    }

    case 'collect': {
      /* 兼容路径：一次性跑完整轮巡检（旧前端 / 脚本调用）。
         新前端走 collect.start → collect.step → collect.finish，能看到真实进度条。
         这里复用同一套引擎，保证两条路径写入的数据结构完全一致。 */
      const st = inspectEngine.jobStart(p);
      if (!st.ok) return st;
      try {
        for (let i = 0; i < st.job.total; i++) {
          const stepRes = await inspectEngine.jobStep({ jobId: st.job.id, index: i });
          if (!stepRes.ok) break;
        }
      } catch (e) {
        console.error('[collect] 巡检失败：' + e.message);
      }
      const fin = inspectEngine.jobFinish({ jobId: st.job.id });
      if (!fin.ok) return fin;
      const job = fin.job;
      /* ASIN 变动推送：巡检结束后若异常集合有变化，向订阅「ASIN 变动时」的 Agent 真实推送。
         不阻塞巡检响应，推送失败只记日志，不影响巡检结果。 */
      try {
        Promise.resolve(reportScheduler.onAsinChange({ source: '巡检自动检测' }))
          .then(function (rr) { if (rr && rr.scanned) console.log('[report] ASIN 变动推送 ' + rr.scanned + ' 个 Agent'); })
          .catch(function (e) { console.error('[report] ASIN 变动推送失败：' + e.message); });
      } catch (e) { /* 触发失败不影响巡检 */ }
      return { ok: true, results: job.results, run: fin.run, job: job, state: publicState() };
    }

    /* ===== 巡检作业（进度条）：开始 / 单条 / 结束 / 查询 ===== */
    case 'collect.start': return inspectEngine.jobStart(p);
    case 'collect.step': {
      const r = await inspectEngine.jobStep(p);
      /* 最后一条跑完时自动收尾：前端即使中途断掉，也不会留下永远 running 的空作业 */
      if (r && r.ok && r.job && r.job.total > 0 && r.job.done >= r.job.total) {
        const fin = inspectEngine.jobFinish({ jobId: p.jobId });
        if (fin && fin.ok) { r.job = fin.job; r.run = fin.run; r.finished = true; r.summary = runSummary(fin.run); }
      }
      return r;
    }
    case 'collect.finish': {
      const fin = inspectEngine.jobFinish(p);
      if (!fin.ok) return fin;
      try {
        Promise.resolve(reportScheduler.onAsinChange({ source: '巡检自动检测' }))
          .then(function (rr) { if (rr && rr.scanned) console.log('[report] ASIN 变动推送 ' + rr.scanned + ' 个 Agent'); })
          .catch(function (e) { console.error('[report] ASIN 变动推送失败：' + e.message); });
      } catch (e) { /* 触发失败不影响巡检 */ }
      return Object.assign({}, fin, { summary: runSummary(fin.run), state: publicState() });
    }
    case 'collect.progress': return inspectEngine.jobGet(p);

    /* ===== 巡检历史：折线 / 按日回看 / 日期选择 ===== */
    case 'asin.history': return inspectEngine.historyQuery(p);
    case 'inspect.day': return inspectEngine.dayQuery(p);
    case 'inspect.days': {
      const st0 = store.load();
      return { ok: true, days: inspectEngine.calendarDays(st0), today: inspectEngine.todayDay() };
    }
    /* 批量删除监控：勾选后一次移除，返回实际删掉的 ASIN 列表，不静默忽略 */
    case 'products.remove': {
      const ids = Array.isArray(p.ids) ? p.ids.map(String) : (p.id ? [String(p.id)] : []);
      if (!ids.length) return { ok: false, error: '请先勾选要删除监控的商品' };
      const before = (s.products || []).length;
      const removed = (s.products || []).filter(x => ids.indexOf(x.id) >= 0)
        .map(x => ({ asin: x.asin, site: x.site, sku: x.sku || '' }));
      s.products = (s.products || []).filter(x => ids.indexOf(x.id) < 0);
      /* 促销计划里引用这些 ASIN 的保留原状（历史计划不销毁），但异常要重算 */
      s.mismatches = core.detectMismatches(s);
      store.save(s);
      addLog(s, 'info', 'product.remove', '移除监控 ' + removed.length + ' 条（' +
        removed.map(x => x.asin + '/' + x.site).join('、') + '）');
      return { ok: true, removed: removed, removedCount: before - s.products.length, state: publicState() };
    }

    case 'plan.save': {
      const plan = Object.assign({}, p.plan);
      plan.id = plan.id || U.id('plan');
      plan.asins = U.uniq((plan.asins || []).map(String));
      const v = core.validatePlan(plan, s);
      if (!v.ok) return { ok: false, errors: v.errors };
      const old = (s.plans || []).find(x => x.id === plan.id);
      if (old) {
        s.planHistory.push({ id: U.id('ph'), planId: plan.id, at: U.now(), action: 'edit',
          before: U.clone(old), after: U.clone(plan), note: plan.changeNote || '' });
        Object.assign(old, plan, { updatedAt: U.now() });
      } else {
        plan.createdAt = U.now();
        plan.updatedAt = plan.createdAt;
        s.plans.push(plan);
        s.planHistory.push({ id: U.id('ph'), planId: plan.id, at: plan.createdAt, action: 'create', before: null, after: U.clone(plan), note: '' });
      }
      s.mismatches = core.detectMismatches(s);
      store.save(s);
      return { ok: true, plan, state: publicState() };
    }
    case 'plan.status': {
      const plan = (s.plans || []).find(x => x.id === p.id);
      if (!plan) return { ok: false, error: '计划不存在' };
      const before = U.clone(plan);
      plan.status = p.status;
      plan.updatedAt = U.now();
      s.planHistory.push({ id: U.id('ph'), planId: plan.id, at: U.now(), action: 'status', before, after: U.clone(plan), note: p.note || '' });
      s.mismatches = core.detectMismatches(s);
      store.save(s); return { ok: true, state: publicState() };
    }
    case 'plan.delete': {
      const plan = (s.plans || []).find(x => x.id === p.id);
      if (!plan) return { ok: false, error: '计划不存在' };
      s.planHistory.push({ id: U.id('ph'), planId: plan.id, at: U.now(), action: 'delete', before: U.clone(plan), after: null, note: '' });
      plan.status = 'deleted'; plan.updatedAt = U.now();
      s.mismatches = core.detectMismatches(s);
      store.save(s); return { ok: true, state: publicState() };
    }
    case 'plan.detail': {
      const plan = (s.plans || []).find(x => x.id === p.id);
      if (!plan) return { ok: false, error: '计划不存在' };
      return { ok: true, plan, history: (s.planHistory || []).filter(h => h.planId === plan.id) };
    }

    case 'mismatch.update': {
      const m = (s.mismatches || []).find(x => x.id === p.id);
      if (!m) return { ok: false, error: '异常不存在' };
      if (p.status) m.status = p.status;
      if (p.note !== undefined) m.handlingNote = String(p.note);
      m.updatedAt = U.now();
      store.save(s); return { ok: true, state: publicState() };
    }
    case 'mismatch.detail': {
      const m = (s.mismatches || []).find(x => x.id === p.id);
      if (!m) return { ok: false, error: '异常不存在' };
      const product = (s.products || []).find(x => x.asin === m.asin);
      const snap = core.latestSnapshot(s, m.asin, m.site);
      return { ok: true, mismatch: m, product, snapshot: snap, plan: (s.plans || []).find(x => x.id === m.planId) };
    }

    case 'ai.advice': return { ok: true, advice: core.buildAiAdvice(s) };
    case 'report.today': {
      const report = core.buildReport(s);
      return { ok: true, report };
    }
    case 'product.detail': {
      let product = (s.products || []).find(x => x.id === p.id);
      if (!product && p.asin) {
        const candidates = (s.products || []).filter(x => x.asin === p.asin);
        product = (p.site ? candidates.find(x => x.site === p.site) : candidates[0]) || candidates[0];
      }
      if (!product) return { ok: false, error: '商品不存在' };
      const snaps = (s.snapshots || []).filter(x => x.asin === product.asin && x.site === product.site)
        .sort((a, b) => b.collectedAt.localeCompare(a.collectedAt));
      const plans = (s.plans || []).filter(x => (x.asins || []).indexOf(product.asin) >= 0);
      const mismatch = (s.mismatches || []).filter(x => x.asin === product.asin);
      return { ok: true, product, snapshots: snaps.slice(0, 20), plans, mismatches: mismatch };
    }
    case 'demo.load': {
      const r = require('./lib/seed').loadDemo(s);
      store.save(s); return { ok: true, state: publicState() };
    }
    /* ===== 竞品对标 ===== */
    case 'competitor.state': {
      const pub = publicState();
      return { ok: true, state: {
        groups: pub.competitorGroups || [], relations: pub.competitorRelations || [],
        products: pub.competitorProducts || [], snapshots: pub.competitorSnapshots || [],
        history: pub.competitorHistory || [], notes: pub.competitorNotes || [],
        decisions: pub.competitorDecisions || [], reports: pub.competitorAiReports || [],
        chats: pub.competitorAiChats || [],
        aiConfigured: pub.config.deepseekConfigured,
        logs: (pub.competitorMcpLogs || []).slice(0, 80), kpis: pub.competitorKpis
      } };
    }
    case 'competitor.group.add': {
      const asin = String(p.ownedAsin || '').trim().toUpperCase();
      if (!asin) return { ok: false, error: '请填写自有子 ASIN' };
      if ((s.competitorGroups || []).some(function (g) { return g.ownedAsin === asin && g.site === (p.site || 'JP'); }))
        return { ok: false, error: '该自有 ASIN 分组已存在' };
      const g = { id: U.id('cg'), ownedAsin: asin, site: p.site || 'JP', sku: p.sku || '',
        parentAsin: p.parentAsin || '', label: p.label || '', createdAt: U.now(), collapsed: false };
      s.competitorGroups.push(g);
      store.save(s);
      return { ok: true, group: g };
    }
    case 'competitor.group.remove': {
      s.competitorGroups = (s.competitorGroups || []).filter(function (g) { return g.id !== p.id; });
      s.competitorRelations = (s.competitorRelations || []).filter(function (r) { return r.groupId !== p.id; });
      store.save(s); return { ok: true };
    }
    case 'competitor.group.toggle': {
      const g = (s.competitorGroups || []).find(function (x) { return x.id === p.id; });
      if (g) { g.collapsed = !g.collapsed; store.save(s); }
      return { ok: true };
    }
    case 'competitor.relation.add': {
      const asin = String(p.asin || '').trim().toUpperCase();
      if (!asin) return { ok: false, error: '请填写竞品 ASIN' };
      if (!p.groupId) return { ok: false, error: '缺少分组' };
      const rels = s.competitorRelations || [];
      if (rels.some(function (r) { return r.groupId === p.groupId && r.asin === asin && r.site === (p.site || 'JP'); }))
        return { ok: false, error: '该竞品已在此分组中' };
      const count = rels.filter(function (r) { return r.groupId === p.groupId; }).length;
      if (count >= 5) return { ok: false, error: '每个自有 ASIN 最多关联 5 个竞品' };
      const rel = { id: U.id('cr'), groupId: p.groupId, asin, site: p.site || 'JP',
        name: p.name || ('竞品 ' + String.fromCharCode(65 + count)),
        priority: p.priority || 'secondary', highlight: !!p.highlight, enabled: p.enabled !== false,
        createdAt: U.now() };
      rels.push(rel);
      store.save(s);
      return { ok: true, relation: rel };
    }
    case 'competitor.relation.import': {
      const items = Array.isArray(p.items) ? p.items : [];
      if (!p.groupId) return { ok: false, error: '缺少分组' };
      const rels = s.competitorRelations || [];
      let added = 0;
      items.forEach(function (it) {
        const asin = String(it.asin || '').trim().toUpperCase();
        if (!asin || rels.some(function (r) { return r.groupId === p.groupId && r.asin === asin; })) return;
        const count = rels.filter(function (r) { return r.groupId === p.groupId; }).length;
        if (count >= 5) return;
        rels.push({ id: U.id('cr'), groupId: p.groupId, asin, site: it.site || 'JP',
          name: it.name || ('竞品 ' + String.fromCharCode(65 + count)),
          priority: it.priority || 'secondary', highlight: !!it.highlight, enabled: true, createdAt: U.now() });
        added++;
      });
      store.save(s);
      return { ok: true, added };
    }
    case 'competitor.relation.update': {
      const r = (s.competitorRelations || []).find(function (x) { return x.id === p.id; });
      if (!r) return { ok: false, error: '关联不存在' };
      if (p.name !== undefined) r.name = p.name;
      if (p.priority !== undefined) r.priority = p.priority;
      if (p.highlight !== undefined) r.highlight = !!p.highlight;
      if (p.enabled !== undefined) r.enabled = !!p.enabled;
      store.save(s); return { ok: true, relation: r };
    }
    case 'competitor.relation.replace': {
      const r = (s.competitorRelations || []).find(function (x) { return x.id === p.id; });
      if (!r) return { ok: false, error: '关联不存在' };
      const asin = String(p.asin || '').trim().toUpperCase();
      if (!asin) return { ok: false, error: '请填写新竞品 ASIN' };
      r.asin = asin; if (p.name) r.name = p.name; if (p.site) r.site = p.site;
      store.save(s); return { ok: true, relation: r };
    }
    case 'competitor.relation.remove': {
      s.competitorRelations = (s.competitorRelations || []).filter(function (r) { return r.id !== p.id; });
      store.save(s); return { ok: true };
    }
    case 'competitor.collect': {
      if (!p.asin) return { ok: false, error: '请提供 ASIN' };
      const r = await collector.collectAsin(s, String(p.asin).toUpperCase(), p.site || 'JP', p.level || 'basic', !!p.force);
      store.save(s);
      return { ok: r.ok, result: { asin: p.asin, reused: r.reused, credits: r.credits, errors: r.errors, detail: r.detail } };
    }
    case 'competitor.collect.group': {
      const group = (s.competitorGroups || []).find(function (g) { return g.id === p.groupId; });
      if (!group) return { ok: false, error: '分组不存在' };
      const rels = (s.competitorRelations || []).filter(function (r) { return r.groupId === group.id && r.enabled !== false; });
      const targets = [{ asin: group.ownedAsin, site: group.site }].concat(rels.map(function (r) { return { asin: r.asin, site: r.site }; }));
      const results = []; let totalCredits = 0;
      for (const t of targets) {
        const r = await collector.collectAsin(s, t.asin, t.site, p.level || 'basic', !!p.force);
        results.push({ asin: t.asin, ok: r.ok, reused: !!r.reused, credits: r.credits, errors: r.errors });
        totalCredits += r.credits;
      }
      store.save(s);
      return { ok: true, results, totalCredits };
    }
    case 'competitor.keywords.compare': {
      const r = await collector.compareKeywords(s, p.asins || [], p.site || 'JP');
      if (r.ok) {
        s.competitorAiReports = s.competitorAiReports || [];
        s.competitorAiReports.push({ id: U.id('kwc'), type: 'keyword_compare', ...r });
      }
      store.save(s);
      return r;
    }
    case 'competitor.note.save': {
      s.competitorNotes = s.competitorNotes || [];
      if (p.id) {
        const n = s.competitorNotes.find(function (x) { return x.id === p.id; });
        if (n) Object.assign(n, { content: p.content, asins: p.asins || [], at: U.now() });
      } else {
        s.competitorNotes.unshift({ id: U.id('cn'), content: p.content, asins: p.asins || [],
          author: '运营团队', at: U.now() });
      }
      store.save(s); return { ok: true };
    }
    case 'competitor.note.remove': {
      s.competitorNotes = (s.competitorNotes || []).filter(function (n) { return n.id !== p.id; });
      store.save(s); return { ok: true };
    }
    case 'competitor.decision.save': {
      s.competitorDecisions = s.competitorDecisions || [];
      if (p.id) {
        const d = s.competitorDecisions.find(function (x) { return x.id === p.id; });
        if (d) Object.assign(d, { content: p.content, tags: p.tags || [], asins: p.asins || [], executeDate: p.executeDate || '', effect: p.effect || '', at: U.now() });
      } else {
        s.competitorDecisions.unshift({ id: U.id('cd'), content: p.content, tags: p.tags || [],
          asins: p.asins || [], executeDate: p.executeDate || '', effect: p.effect || '', author: '运营团队', at: U.now() });
      }
      store.save(s); return { ok: true };
    }
    case 'competitor.ai.analysis': {
      const ai = comp.buildAiAnalysis(s, p.groupId);
      return { ok: true, analysis: ai };
    }
    case 'competitor.ai.report': {
      const report = comp.buildReport(s, p.groupId);
      s.competitorAiReports = s.competitorAiReports || [];
      s.competitorAiReports.unshift(Object.assign({ id: U.id('car') }, report));
      store.save(s);
      return { ok: true, report };
    }
    case 'competitor.ai.saveAsNote': {
      const ai = comp.buildAiAnalysis(s, p.groupId);
      const text = '【AI 竞品分析】\n事实：\n' + ai.facts.join('\n') + '\n推测：\n' + ai.guesses.join('\n') + '\n建议：\n' + ai.suggestions.join('\n');
      s.competitorNotes = s.competitorNotes || [];
      s.competitorNotes.unshift({ id: U.id('cn'), content: text, asins: [ai.ownedAsin], author: 'AI 生成（人工可编辑）', at: U.now() });
      store.save(s); return { ok: true };
    }

    /* ===== 我的判断 → AI 再分析与对话 ===== */
    case 'competitor.decision.analyze': {
      const d = (s.competitorDecisions || []).find(function (x) { return x.id === p.id; });
      if (!d) return { ok: false, error: '判断记录不存在' };
      return { ok: true, analysis: comp.buildDecisionAnalysis(s, d), decisionId: d.id };
    }
    case 'competitor.ai.chat.history': {
      const chats = s.competitorAiChats || [];
      const c = p.decisionId ? chats.find(function (x) { return x.decisionId === p.decisionId; }) : null;
      return { ok: true, chat: c || null, aiConfigured: !!(store.getSecrets().deepseek || {}).apiKey };
    }
    case 'competitor.ai.chat.send': {
      const d = (s.competitorDecisions || []).find(function (x) { return x.id === p.decisionId; });
      if (!d) return { ok: false, error: '判断记录不存在' };
      const question = String(p.message || '').trim();
      if (!question) return { ok: false, error: '请输入要交流的问题' };
      s.competitorAiChats = s.competitorAiChats || [];
      let chat = s.competitorAiChats.find(function (x) { return x.decisionId === d.id; });
      if (!chat) {
        chat = { id: U.id('chat'), decisionId: d.id, asins: d.asins || [], createdAt: U.now(), messages: [] };
        s.competitorAiChats.unshift(chat);
      }
      chat.messages.push({ role: 'user', content: question, at: U.now() });

      const grounded = comp.buildDecisionAnalysis(s, d);
      let reply, source;
      if (deepseek.configured()) {
        const history = chat.messages.slice(-12).filter(function (m) { return m.role === 'user' || m.role === 'assistant'; })
          .map(function (m) { return { role: m.role, content: m.content }; });
        const sys = { role: 'system', content: comp.buildChatSystem(s, d) };
        const r = await deepseek.chat([sys].concat(history));
        if (r.ok) { reply = r.content; source = 'DeepSeek ' + r.model; }
        else { reply = grounded + '\n\n【提示】大模型调用失败（' + r.error + '），以上为基于真实数据的本地分析。'; source = '本地真实数据分析（大模型调用失败）'; }
      } else {
        reply = grounded + '\n\n【提示】当前未配置 DeepSeek API Key，以上为基于西柚真实数据的本地分析。如需自由追问大模型，请到「模型配置 → API 配置 · DeepSeek」填写密钥。';
        source = '本地真实数据分析（未配置大模型）';
      }
      chat.messages.push({ role: 'assistant', content: reply, source, at: U.now() });
      store.save(s);
      return { ok: true, chat, source };
    }
    case 'competitor.ai.chat.clear': {
      s.competitorAiChats = (s.competitorAiChats || []).filter(function (x) { return x.decisionId !== p.decisionId; });
      store.save(s); return { ok: true };
    }
    case 'competitor.export': {
      const pub = publicState();
      const rows = [];
      (pub.competitorGroups || []).forEach(function (g) {
        const own = (pub.competitorProducts || []).find(function (x) { return x.asin === g.ownedAsin && x.site === g.site; });
        rows.push(['自有商品', '', g.ownedAsin, own && own.title || '', own && own.price || '', own && own.stars || '',
          own && own.ratings || '', own && own.bsr && own.bsr.rank || '']);
        (pub.competitorRelations || []).filter(function (r) { return r.groupId === g.id; }).forEach(function (r) {
          const cp = (pub.competitorProducts || []).find(function (x) { return x.asin === r.asin && x.site === r.site; });
          rows.push(['竞品', r.name, r.asin, cp && cp.title || '', cp && cp.price || '', cp && cp.stars || '',
            cp && cp.ratings || '', cp && cp.bsr && cp.bsr.rank || '']);
        });
      });
      const csv = ['监控类型,竞品,ASIN,商品,原价,星级,评价,BSR'].concat(rows.map(function (r) {
        return r.map(function (v) { return '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"'; }).join(',');
      })).join('\n');
      return { ok: true, csv: '\ufeff' + csv };
    }
    /* ---------- AI Listing 诊断与优化 ---------- */
    case 'diagnosis.sources': {
      const task = p.id ? diagAssemble(s, p.id) : null;
      const sec = store.getSecrets();
      const files = (task && task.files) || [];
      const status = function (key) {
        const f = files.filter(function (x) { return x.type === key; });
        if (key === 'mcp') return { key, label: svc.SOURCE_LABELS[key], status: mcp.tokenConfigured() ? '已连接' : '连接失败',
          detail: mcp.tokenConfigured() ? '西柚 MCP 已配置（工具列表以 tools/list 为准）' : '未配置 Token，无法调用',
          fields: 0, lastAt: null, range: null, files: [] };
        const last = f[0];
        return { key, label: svc.SOURCE_LABELS[key], status: last ? '已导入' : '未导入',
          detail: last ? last.name + ' · ' + last.fieldCount + ' 字段' : '未提供',
          fields: last ? last.fieldCount : 0, lastAt: last ? last.at : null,
          range: last && last.dateRange || null, files: f.map(function (x) { return { id: x.id, name: x.name, at: x.at, fieldCount: x.fieldCount, error: x.error || null }; }) };
      };
      return { ok: true, sources: svc.SOURCE_KEYS.map(status), taskId: task ? task.id : null };
    }
    case 'diagnosis.source.upload': {
      const task = diagAssemble(s, p.id);
      if (!task) return { ok: false, error: '诊断任务不存在' };
      const type = String(p.type || '');
      if (svc.SOURCE_KEYS.indexOf(type) < 0) return { ok: false, error: '未知数据源类型' };
      if (!p.name || !p.content) return { ok: false, error: '缺少文件名或内容' };
      let parsed = { ok: true, rows: svc.parseCsv(p.content).length, fieldCount: (svc.parseCsv(p.content)[0] || []).length };
      let payload = null;
      if (type === 'business') {
        const r = svc.SalesTrafficService.parse(p);
        if (!r.ok) return r;
        payload = r; parsed = { ok: true, rows: r.current ? 1 : 0, fieldCount: r.fieldCount, dateRange: r.dateRange,
          attributionNote: (r.splitReason || '') + (r.hasTwoPeriods ? ' · 含前后两期' : ' · 仅当期') };
      } else if (type === 'searchTerms') {
        const r = svc.AdsSearchTermService.parse(Object.assign({}, p, { asinMap: task.asinMap || {} }));
        if (!r.ok) return r;
        payload = r; parsed = { ok: true, rows: r.list.length + r.unattributed.length, fieldCount: r.fieldCount,
          attributionNote: r.attributionNote };
      } else if (type === 'reviews') {
        const r = svc.ReviewInsightService.parse(p);
        if (!r.ok) return r;
        payload = r; parsed = { ok: true, rows: r.sampleSize, fieldCount: r.objections.length };
      } else if (type === 'listing' || type === 'facts' || type === 'aba') {
        const d = svc.decodeFile(p);
        if (!d.ok) return d;
        payload = { rows: d.rows.slice(0, 10), total: d.rows.length };
        parsed = { ok: true, rows: d.rows.length, fieldCount: (d.rows[0] || []).length };
        if (type === 'listing' && d.rows.length > 1) {
          const head = d.rows[0].map(diag.norm);
          const ti = svc.colIndex(head, ['title', '商品标题']), bi = svc.colIndex(head, ['bullet', '五点']);
          if (ti >= 0) task.snapshot.title = d.rows[1][ti] || task.snapshot.title;
          if (bi >= 0) task.snapshot.bullets = String(d.rows[1][bi] || '').split(/[;\n]/).map(function (x) { return x.trim(); }).filter(Boolean);
        }
        if (type === 'facts' && d.rows.length > 1) {
          const head = d.rows[0].map(diag.norm);
          const fi = svc.colIndex(head, ['field', '字段']), vi = svc.colIndex(head, ['value', '值']);
          task.productFacts = d.rows.slice(1).map(function (r) { return { field: r[fi] || '', value: r[vi] || '', status: '已确认（人工导入）', at: U.now() }; });
          const material = (task.productFacts || []).find(function (x) { return /材质|material/i.test(x.field); });
          if (material) task.snapshot.material = material.value;
        }
      }
      s[DIAG_COLL.files] = s[DIAG_COLL.files] || [];
      s[DIAG_COLL.files].unshift({ taskId: task.id, data: { id: U.id('src'), type, name: String(p.name), at: U.now(),
        fieldCount: parsed.fieldCount, rowCount: parsed.rows, dateRange: parsed.dateRange || null,
        note: parsed.attributionNote || '', error: null } });
      if (type === 'business' && payload) {
        task.funnelRaw.current = Object.assign({}, task.funnelRaw.current, payload.current);
        if (payload.previous) task.funnelRaw.previous = Object.assign({}, task.funnelRaw.previous, payload.previous);
        task.sources = (task.sources || []).filter(function (x) {
          return ['Sessions', 'Units Ordered', 'Page Views', 'Buy Box Percentage', 'Unit Session Percentage'].indexOf(x.name) < 0;
        }).concat([{ name: 'Business Reports', status: diag.STATUS.MANUAL,
          detail: '上传文件：' + p.name + ' · ' + (payload.splitReason || '') + (payload.hasTwoPeriods ? ' · 含前后两期' : ' · 仅当期'), at: U.now() }]);
      } else if (type === 'searchTerms' && payload) {
        const incoming = payload.list;
        task.keywordsRaw = (task.keywordsRaw || []).filter(function (k) {
          return !incoming.some(function (x) { return diag.norm(x.keyword) === diag.norm(k.keyword); });
        }).concat(incoming);
        task.sources = (task.sources || []).concat([{ name: 'SP Search Term Report', status: diag.STATUS.MANUAL, detail: p.name + ' · ' + payload.attributionNote, at: U.now() }]);
      } else if (type === 'reviews' && payload) {
        task.reviewInsight = { sampleSize: payload.sampleSize, objections: payload.objections, at: U.now(), source: p.name };
        task.sources = (task.sources || []).concat([{ name: '评论/Q&A/退货', status: diag.STATUS.MANUAL, detail: p.name, at: U.now() }]);
      }
      if (type === 'business' || type === 'searchTerms' || type === 'reviews' || type === 'listing' || type === 'facts') {
        await diagBuild(task, false);
        diagPersist(s, task);
      }
      store.save(s);
      return { ok: true, parsed: { type, fieldCount: parsed.fieldCount, rowCount: parsed.rows,
        attributionNote: parsed.attributionNote || null, preview: payload && payload.rows ? payload.rows.slice(0, 5) : null },
        task: diagAssemble(s, task.id) };
    }
    case 'diagnosis.source.delete': {
      s[DIAG_COLL.files] = (s[DIAG_COLL.files] || []).filter(function (x) {
        return !(x.taskId === p.id && x.data && x.data.id === p.fileId);
      });
      store.save(s);
      return { ok: true, sources: dispatch('diagnosis.sources', { id: p.id }).sources };
    }
    case 'diagnosis.source.testMcp': {
      try {
        const r = await mcp.post({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }, 60000);
        const tools = (r.result && r.result.tools || []).map(function (t) { return t.name; });
        return { ok: true, connected: true, toolCount: tools.length,
          tools: tools.filter(function (n) { return /asin_info|asin_traffic|asin_orders|asin_keywords|asin_bsr|credit/.test(n); }) };
      } catch (e) { return { ok: true, connected: false, error: e.message }; }
    }
    case 'diagnosis.index.add': {
      const task = diagAssemble(s, p.id);
      if (!task) return { ok: false, error: '诊断任务不存在' };
      const r = svc.IndexVerificationService.add(task.indexChecks || [], p);
      if (!r.ok) return r;
      task.indexChecks = r.checks;
      await diagBuild(task, false); diagPersist(s, task); store.save(s);
      return { ok: true, task: diagAssemble(s, task.id) };
    }
    case 'diagnosis.fact.save': {
      const task = diagAssemble(s, p.id);
      if (!task) return { ok: false, error: '诊断任务不存在' };
      if (!p.field || !p.value) return { ok: false, error: '字段与值不能为空' };
      task.productFacts = task.productFacts || [];
      task.productFacts.unshift({ id: U.id('fact'), field: String(p.field), value: String(p.value),
        unit: p.unit || '', source: p.source || '', status: p.status || '待确认', confirmer: p.confirmer || '', at: U.now() });
      if (/材质|material/i.test(p.field) && p.status === '已确认') task.snapshot.material = p.value;
      if (/承重|load/i.test(p.field) && p.status === '已确认') task.snapshot.weightCapacity = p.value;
      if (/highlight|差异化标题/i.test(p.field)) task.snapshot.highlightSupported = p.value === true || p.value === '支持';
      task.sources = (task.sources || []).concat([{ name: '产品事实资料', status: diag.STATUS.MANUAL, detail: p.field + ' · ' + (p.status || '待确认'), at: U.now() }]);
      await diagBuild(task, false); diagPersist(s, task); store.save(s);
      return { ok: true, task: diagAssemble(s, task.id) };
    }
    case 'diagnosis.version.restore': {
      const task = diagAssemble(s, p.id);
      if (!task) return { ok: false, error: '诊断任务不存在' };
      const v = (s[DIAG_COLL.versions] || []).find(function (x) { return x.taskId === p.id && x.data.id === p.versionId; });
      if (!v) return { ok: false, error: '版本不存在' };
      const m = v.data.module, i = Number(v.data.index || 0);
      const target = m === 'bullets' ? (task.suggestions.bullets || [])[i - 1] : task.suggestions[m];
      if (target) target.proposed = v.data.before;
      store.save(s);
      return { ok: true, task: diagAssemble(s, p.id) };
    }
    case 'diagnosis.exportHtml': {
      const task = diagAssemble(s, p.id);
      if (!task) return { ok: false, error: '诊断任务不存在' };
      const html = svc.ReportExportService.html(task);
      const name = 'listing诊断-' + task.asin + '-' + U.today().replace(/-/g, '') + '.html';
      s.listingReportExports = (s.listingReportExports || []).filter(function (x) { return x.taskId !== p.id; });
      s.listingReportExports.unshift({ taskId: p.id, name, at: U.now(), bytes: diag.utf8Bytes(html) });
      store.save(s);
      return { ok: true, html, filename: name };
    }
    case 'diagnosis.tasks': {
      return { ok: true, tasks: diagOnly(s, DIAG_COLL.tasks).map(function (t) {
        return { id: t.id, asin: t.asin, site: t.site, mode: t.mode, createdAt: t.createdAt, updatedAt: t.updatedAt,
          pattern: t.funnel && t.funnel.pattern || '—', findingCount: (t.findings || []).length };
      }) };
    }
    case 'diagnosis.start':
    case 'diagnosis.reanalyze': {
      const isDemo = p.mode === 'demo';
      const asin = String(p.asin || '').trim().toUpperCase();
      const site = String(p.site || '').trim().toUpperCase();
      if (!asin || !site) return { ok: false, error: '缺少 ASIN 或站点' };
      const end = U.today(), start = U.daysAgo(29), compareEnd = U.daysAgo(30), compareStart = U.daysAgo(59);
      const range = { start: p.start || start, end: p.end || end, compareStart: p.compareStart || compareStart, compareEnd: p.compareEnd || compareEnd };
      let task;
      if (action === 'diagnosis.reanalyze') {
        const old = diagAssemble(s, p.id);
        if (!old) return { ok: false, error: '诊断任务不存在' };
        task = old;
      } else {
        task = { id: U.id('diag'), asin, site, mode: isDemo ? 'demo' : 'real', createdAt: U.now(),
          versions: [], sources: [], costs: 0, errors: [], ai: null };
      }
      task.dateRange = range;
      if (isDemo) {
        task.snapshot = p.snapshot || {};
        task.funnelRaw = p.funnelRaw || { current: {}, previous: {} };
        task.keywordsRaw = p.keywordsRaw || [];
        task.sources = [{ name: '演示数据', status: diag.STATUS.DEMO,
          detail: '用户提供，仅用于 UI 与流程验证，不写入正式经营数据', at: U.now() }];
        task.costs = 0; task.errors = [];
      } else {
        const got = await diagCollectReal(asin, site, range);
        task.mcpEvidence = got.mcpEvidence || {};
        task.snapshot = Object.assign({}, got.snapshot, { asin, site });
        // 保留人工导入的漏斗字段（含前后两期），不被 MCP 覆盖
        const imported = task.funnelRaw && task.funnelRaw.current || {};
        const importedPrev = task.funnelRaw && task.funnelRaw.previous || {};
        task.funnelRaw = Object.assign({}, got.funnelRaw, {
          current: Object.assign({}, got.funnelRaw.current, imported),
          previous: Object.assign({}, got.funnelRaw.previous || {}, importedPrev)
        });
        const oldKw = (task.keywordsRaw || []).filter(function (k) { return k.status === diag.STATUS.MANUAL; });
        task.keywordsRaw = oldKw.concat(got.keywordsRaw.filter(function (k) {
          return !oldKw.some(function (o) { return diag.norm(o.keyword) === diag.norm(k.keyword); });
        }));
        task.sources = got.sources; task.errors = got.errors; task.costs = got.costs;
      }
      await diagBuild(task, true);
      diagPersist(s, task); store.save(s);
      return { ok: true, task: diagAssemble(s, task.id) };
    }
    case 'diagnosis.get': {
      const task = diagAssemble(s, p.id);
      return task ? { ok: true, task } : { ok: false, error: '诊断任务不存在' };
    }
    case 'diagnosis.import': {
      const task = diagAssemble(s, p.id);
      if (!task) return { ok: false, error: '诊断任务不存在' };
      if (p.type === 'funnel') {
        const parsed = diag.parseFunnelCsv(p.csv, p.previousCsv);
        if (!parsed.ok) return parsed;
        task.funnelRaw.current = Object.assign({}, task.funnelRaw.current, parsed.current);
        if (parsed.previous) task.funnelRaw.previous = Object.assign({}, task.funnelRaw.previous, parsed.previous);
        task.sources = (task.sources || []).filter(function (x) {
          return ['Sessions', 'Units Ordered', 'Page Views', 'Buy Box Percentage', 'Unit Session Percentage'].indexOf(x.name) < 0;
        }).concat([{ name: 'Sessions / Units Ordered', status: diag.STATUS.MANUAL,
          detail: '用户粘贴 Business Reports CSV · ' + (parsed.splitReason || '') + (parsed.hasTwoPeriods ? ' · 含前后两期' : ' · 仅当期'), at: U.now() }]);
      } else if (p.type === 'searchterms') {
        const parsed = diag.parseSearchTermCsv(p.csv);
        if (!parsed.ok) return parsed;
        task.keywordsRaw = (task.keywordsRaw || []).filter(function (k) {
          return !parsed.list.some(function (x) { return diag.norm(x.keyword) === diag.norm(k.keyword); });
        }).concat(parsed.list);
        task.sources = (task.sources || []).concat([{ name: 'SP Search Term Report', status: diag.STATUS.MANUAL, detail: '用户粘贴搜索词报告 CSV', at: U.now() }]);
      } else return { ok: false, error: '未知导入类型' };
      await diagBuild(task, false);
      diagPersist(s, task); store.save(s);
      return { ok: true, task: diagAssemble(s, task.id) };
    }
    case 'diagnosis.suggestion.review': {
      const task = diagAssemble(s, p.id);
      if (!task) return { ok: false, error: '诊断任务不存在' };
      const module = p.module, index = Number(p.index || 0);
      if (!task.suggestions[module]) return { ok: false, error: '建议模块不存在' };
      const target = module === 'bullets' ? task.suggestions.bullets[index - 1] : task.suggestions[module];
      if (!target) return { ok: false, error: '建议项不存在' };
      const before = target.proposed;
      if (p.content !== undefined && p.content !== null) target.proposed = String(p.content);
      target.status = p.decision === 'accepted' ? '已接受' : p.decision === 'rejected' ? '已拒绝' : '已编辑';
      task.suggestions[module] = module === 'bullets' ? (function () { const arr = task.suggestions.bullets; arr[index - 1] = target; return arr; })() : target;
      s[DIAG_COLL.versions] = s[DIAG_COLL.versions] || [];
      s[DIAG_COLL.versions].unshift({ taskId: task.id, index: s[DIAG_COLL.versions].length,
        data: { id: U.id('ver'), module, index, before, after: target.proposed, decision: target.status,
          reviewer: '运营团队', at: U.now(), note: p.note || '', autoSubmitted: false } });
      task.versions = s[DIAG_COLL.versions].filter(function (x) { return x.taskId === task.id; }).map(function (x) { return x.data; });
      task.updatedAt = U.now();
      const tasks = diagOnly(s, DIAG_COLL.tasks), i = tasks.findIndex(function (x) { return x.id === task.id; });
      if (i >= 0) tasks[i].updatedAt = task.updatedAt;
      store.save(s);
      return { ok: true, task: diagAssemble(s, task.id) };
    }
    case 'diagnosis.experiment.update': {
      const list = diagOnly(s, DIAG_COLL.experiments).filter(function (x) { return x.taskId === p.id && x.data.week === p.week; });
      if (!list.length) return { ok: false, error: '实验计划不存在' };
      ['items', 'status', 'owner', 'before', 'after', 'result', 'targetMetric', 'readoutDate', 'minSample', 'rollback', 'concurrentChanges'].forEach(function (k) {
        if (p[k] !== undefined) list[0].data[k] = p[k];
      });
      if (p.minSample !== undefined) list[0].data.minSample = U.num(p.minSample);
      store.save(s);
      return { ok: true, task: diagAssemble(s, p.id) };
    }
    case 'diagnosis.export': {
      const task = diagAssemble(s, p.id);
      if (!task) return { ok: false, error: '诊断任务不存在' };
      return { ok: true, markdown: diag.buildReport(task) };
    }
    default: return { ok: false, error: '未知操作：' + action };
  }
}

/* ---------------- 静态资源压缩与缓存 ----------------
 * 首屏要加载 40+ 个脚本、合计 1.5MB，不压缩就是十几秒。
 * 这里对文本类资源做 gzip（JS/CSS/HTML/SVG），并把结果缓存在内存里，
 * 避免每次请求都重新压缩。二进制资源（图片/字体）不压缩，本来就没多少可压。
 */
const GZ_CACHE = new Map();          /* abs路径+mtime → gzip Buffer */
const GZ_MAX = 60 * 1024 * 1024;     /* 缓存上限，防止吃内存 */
let gzSize = 0;
const COMPRESSIBLE = /^(text\/|application\/(javascript|json|xml)|image\/svg)/i;
const TEXT_EXT = { '.js': 1, '.css': 1, '.html': 1, '.htm': 1, '.json': 1, '.svg': 1, '.map': 1 };

function sendMaybeGzip(req, res, abs, buf, type) {
  const ext = path.extname(abs).toLowerCase();
  const accepts = String(req.headers['accept-encoding'] || '').indexOf('gzip') >= 0;
  const shouldZip = accepts && buf.length > 1024 && (TEXT_EXT[ext] || COMPRESSIBLE.test(type || ''));
  if (!shouldZip) {
    res.writeHead(200, { 'Content-Type': type || 'application/octet-stream', 'Content-Length': buf.length });
    return res.end(buf);
  }
  let st;
  try { st = fs.statSync(abs); } catch (e) { st = null; }
  const key = abs + ':' + (st ? st.mtimeMs : 0) + ':' + buf.length;
  let gz = GZ_CACHE.get(key);
  if (!gz) {
    try { gz = zlib.gzipSync(buf, { level: 6 }); } catch (e) { gz = null; }
    if (gz && gzSize + gz.length < GZ_MAX) {
      GZ_CACHE.set(key, gz);
      gzSize += gz.length;
    }
  }
  if (!gz) {
    res.writeHead(200, { 'Content-Type': type || 'application/octet-stream', 'Content-Length': buf.length });
    return res.end(buf);
  }
  res.writeHead(200, {
    'Content-Type': type || 'application/octet-stream',
    'Content-Encoding': 'gzip',
    'Content-Length': gz.length,
    /* 静态资源带 ?v= 版本号，可以长缓存；没有版本号就短缓存 */
    'Cache-Control': /[?&]v=/.test(req.url || '') ? 'public, max-age=604800' : 'public, max-age=300',
    'Vary': 'Accept-Encoding'
  });
  res.end(gz);
}

function serveStatic(pathname, res, req) {
  let rel;
  try {
    rel = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
  } catch (e) {
    /* 如 /% 这类残缺百分号编码会让 decodeURIComponent 抛 URIError，
       未捕获会让服务进程退出。畸形编码统一按 400 处理。 */
    return send(res, 400, 'Bad Request', 'text/plain');
  }
  if (rel.indexOf('..') >= 0) return send(res, 403, 'Forbidden', 'text/plain');
  const abs = path.resolve(PUBLIC, '.' + rel);
  if (!abs.startsWith(PUBLIC)) return send(res, 403, 'Forbidden', 'text/plain');
  fs.readFile(abs, (err, buf) => {
    if (err) return send(res, 404, 'Not found', 'text/plain; charset=utf-8');
    const type = MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream';
    if (req) return sendMaybeGzip(req, res, abs, buf, type);
    send(res, 200, buf, type);
  });
}


/* 推广监控的列表与详情：统一在 server 层组装，避免前端拼装出错 */
function promoList(p) {
  const q = p || {};
  let rows = promoMonitor.all().map(promoMonitor.listView);
  if (q.site) rows = rows.filter(function (x) { return x.site === String(q.site).toUpperCase(); });
  if (q.shop) rows = rows.filter(function (x) { return x.shop === q.shop; });
  if (q.owner) rows = rows.filter(function (x) { return x.owner === q.owner; });
  if (q.state) rows = rows.filter(function (x) { return x.state === q.state; });
  if (q.q) {
    const k = String(q.q).toLowerCase();
    rows = rows.filter(function (x) {
      return (x.name + x.asin + x.owner + x.shop).toLowerCase().indexOf(k) >= 0;
    });
  }
  const allRows = promoMonitor.all().map(promoMonitor.listView);
  return {
    ok: true,
    products: rows,
    summary: {
      total: allRows.length,
      normal: allRows.filter(function (x) { return x.state === 'normal'; }).length,
      low: allRows.filter(function (x) { return x.state === 'low'; }).length,
      risk: allRows.filter(function (x) { return x.state === 'risk'; }).length,
      overdue: allRows.reduce(function (a, x) { return a + (x.overdue || 0); }, 0)
    },
    filters: {
      sites: uniqK(allRows.map(function (x) { return x.site; })).map(function (k) { return { key: k, name: promoMonitor.siteName(k) }; }),
      shops: uniqK(allRows.map(function (x) { return x.shop; })),
      owners: uniqK(allRows.map(function (x) { return x.owner; }))
    },
    cycles: promoMonitor.DEFAULT_CYCLES.map(function (c) {
      return { key: c.key, name: c.name, start: c.start, end: c.end, focus: c.focus };
    }),
    note: allRows.length ? '' : '还没有推广中的新品。可从「新品项目管理」确认上市后同步，或手动添加已上市的 ASIN。'
  };
}
function uniqK(a) {
  const o = [];
  a.forEach(function (x) { if (x && o.indexOf(x) < 0) o.push(x); });
  return o;
}

function promoDetail(p) {
  const x = promoMonitor.byId(p.id);
  if (!x) return { ok: false, error: '产品不存在' };
  return { ok: true, product: promoMonitor.detailView(x), cycles: promoMonitor.DEFAULT_CYCLES };
}


/* ---------------- 演示账号 ----------------
 * 首次访问时若没有演示账号，就建一个并灌入 OKKER 插头团队的全套演示数据。
 * 只写入演示库，和真实客户数据完全隔开。
 */
function demoStatus() {
  /* 演示账号记录在全局库；演示数据在独立的 demo 空间（demo-db.json），与主空间无关 */
  const g = store.loadGlobal();
  const u = arr0(g.users).find(function (x) { return x.isDemo; });
  const ds = store.loadScope('demo');
  const projN = arr0(ds.launchProjects2).length;
  const promoN = arr0(ds.promoProducts).length;
  const lp = arr0(g.launchProjects2);
  return { ok: true, exists: !!u, account: u ? u.email : null,
    seededProjects: projN, seededPromos: promoN,
    currentBrand: demoDataCurrentBrand(ds),
    needsSeed: !(projN >= 3 && promoN >= 3) || !demoDataCurrentBrand(ds),
    /* 迁移可观测性：主空间是否还残留旧版共享库的演示数据 / 是否已完成隔离迁移 */
    mainDemoPolluted: lp.length > 0 && lp.every(function (x) { return /OKKER/.test(String((x && x.name) || '')); }),
    legacyPurgedAt: (g.meta && g.meta.demoLegacyPurgedAt) || null };
}
/* 当前演示数据集是不是 OKKER 这一版：
 *  ① 第一个项目/推广产品名里要有 OKKER；
 *  ② 演示空间里不能残留旧版 Anker 数据；
 *  ③ 主要页面的演示数据要齐（竞品监控 / 促销计划 / 广告 / 选品 / Listing / 关键词 / 知识库），缺一块就算不完整。 */
function demoDataCurrentBrand(st) {
  const p = arr0(st.launchProjects2)[0] || arr0(st.promoProducts)[0];
  if (!p) return false;
  const name = String(p.name || p.title || '');
  if (name.indexOf('OKKER') < 0) return false;
  try { if (/anker/i.test(JSON.stringify(st))) return false; } catch (e) { /* 循环引用等忽略 */ }
  const pageChecks = ['monitorGroups', 'plans', 'adsDaily', 'adsProjects', 'selCandidates',
    'listingGenProjects', 'kwProducts', 'kbDocs',
    /* 页面活动数据也要齐：竞品监控事件/运行、关键词广告历史/预警、广告建议与复盘、AI 日志 */
    'monitorEvents', 'monitorRuns', 'kwAdsHistory', 'adsRecs', 'adsReviews', 'agentTasks', 'appCenterRuns'];
  const missing = pageChecks.filter(function (k) { return !arr0(st[k]).length; });
  if (missing.length) return false;
  return true;
}
function arr0(x) { return Array.isArray(x) ? x : []; }

/* 旧版是「演示数据和真实数据共用一个 db.json」。升级到演示空间隔离后，
 * 主空间里若还残留整套 OKKER 演示数据（上次演示重置灌进主库的），把它从主空间清掉。
 * 只有主空间的新品项目清一色是 OKKER 演示项目时才判为旧版污染，避免误清真实业务数据。 */
function purgeLegacyDemoFromMain() {
  const g = store.loadGlobal();
  g.meta = g.meta || {};
  if (g.meta.demoWorkspaceVersion) return false;
  const lp = arr0(g.launchProjects2);
  const promos = arr0(g.promoProducts);
  const demoPlans = arr0(g.plans);
  const isOkker = function (x) { return /OKKER/.test(String((x && (x.name || x.title)) || '')); };
  /* 更严格的判据：新品项目、推广产品、促销计划「全部」是 OKKER 演示种子才算旧版演示污染。
     早先只看新品项目一个集合，真实用户若恰好只有 OKKER 项目就会被误清。 */
  const polluted = lp.length > 0 && lp.every(isOkker) &&
    (promos.length === 0 || promos.every(isOkker)) &&
    (demoPlans.length === 0 || demoPlans.every(function (x) { return /^plan_okker_/.test(String((x && x.id) || '')); }));
  if (polluted) {
    /* 清理前先留一份主库备份（data/backups/db-prelegacy-<时间>.json），误清可人工回滚 */
    try {
      const fs = require('fs');
      const path = require('path');
      if (fs.existsSync(store.DB_FILE)) {
        const dir = path.join(store.DATA_DIR, 'backups');
        fs.mkdirSync(dir, { recursive: true });
        fs.copyFileSync(store.DB_FILE, path.join(dir, 'db-prelegacy-' + Date.now() + '.json'));
      }
    } catch (e) { /* 备份失败不阻塞，但记录下来 */ }
    demoSeed.DEMO_COLLECTIONS.forEach(function (k) { if (Array.isArray(g[k])) g[k] = []; });
    g.meta.demoLegacyPurgedAt = new Date().toISOString();
  }
  g.meta.demoWorkspaceVersion = 1;
  store.saveGlobal(g);
  return polluted;
}

function initDemo(p) {
  p = p || {};
  const r = auth.createDemo({ email: p.email, pwd: p.pwd, name: p.name });
  if (!r.ok && !/已存在/.test(String(r.error))) return r;
  /* 演示账号元信息统一为当前品牌（全局库只保留一个演示账号） */
  const g = store.loadGlobal();
  const demoUsers = arr0(g.users).filter(function (x) { return x.isDemo; });
  const current = demoUsers.find(function (x) { return String(x.email || '').toLowerCase() === 'demo@okker.example'; }) || demoUsers[0];
  if (current) {
    current.email = 'demo@okker.example';
    current.name = 'OKKER 插头团队';
    current.title = '运营主管';
    current.updatedAt = new Date().toISOString();
    g.users = arr0(g.users).filter(function (x) { return !x.isDemo || x.id === current.id; });
    store.saveGlobal(g);
  }
  /* 演示数据只写 demo 空间：从干净的默认状态重建，绝不碰主空间（真实账号数据） */
  const ds = store.loadScope('demo');
  const projN = arr0(ds.launchProjects2).length;
  const promoN = arr0(ds.promoProducts).length;
  const complete = projN >= 3 && promoN >= 3 && demoDataCurrentBrand(ds);
  if (!complete || p.force) {
    const st = store.defaultState();
    const info = demoSeed.seedDemo(st);
    store.saveScope('demo', st);
    /* 活动数据补齐：竞品监控快照/事件/通知、关键词广告历史/预警/待办、广告建议与复盘、AI 日志、自动化、办公消息。
       全部通过各模块真实管线生成并在 demo 空间内写入，标注演示来源。 */
    try {
      const act = store.runScope('demo', function () { return require('./lib/demo-activity').fill(); });
      info.activity = act;
    } catch (e) { info.activityError = e && e.message; }
    /* 选品项目演示种子带的是成本项，利润/评分要走真实评估引擎在 demo 空间里算出来 */
    try {
      store.runScope('demo', function () {
        arr0(st.spProjects).forEach(function (sp) { if (sp && sp.id) selProj.evaluate({ id: sp.id }); });
      });
    } catch (e) { /* 评估失败不影响演示账号初始化 */ }
    /* 一次性迁移：旧版共享库里遗留的演示数据从主空间清出去（只清演示种子写过的集合） */
    try { purgeLegacyDemoFromMain(); } catch (e) { /* 迁移失败不阻塞演示初始化 */ }
    const u = current ? { id: current.id, name: current.name, email: current.email, isDemo: true } : (r.user || null);
    return { ok: true, created: true, user: u, credential: r.credential || null, seeded: info, replaced: !!complete };
  }
  return { ok: true, created: false, user: r.user || null,
    credential: r.credential || { account: p.email || 'demo@okker.example', pwd: '(已存在，使用原口令)' } };
}

/* 一键进入演示：不需要输口令。
 * 为什么可以免口令：演示账号里只有演示数据，没有任何真实客户信息，
 * 给客户/同事发个链接就能看。真实账号仍必须输口令。 */
function enterDemo(p) {
  p = p || {};
  const st = store.loadGlobal();
  const u = arr0(st.users).find(function (x) { return x.isDemo; });
  if (!u) return { ok: false, error: '演示账号还没创建' };
  const r = auth.sessionFor(u.id);
  if (!r || !r.ok) return { ok: false, error: (r && r.error) || '创建会话失败' };
  return { ok: true, token: r.token, user: r.user, demo: true };
}

function createServer() {
  return http.createServer(async (req, res) => {
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch (e) {
      /* 畸形请求地址不应让请求处理器抛出未捕获异常（否则整个进程退出）。 */
      return send(res, 400, { ok: false, error: '请求地址格式错误' });
    }
    if (url.pathname.indexOf('/api/') === 0) {
      if (req.method === 'OPTIONS') return send(res, 204, '');
      if (req.method !== 'POST') return send(res, 405, { ok: false, error: '仅支持 POST' });
      try {
        const body = await readBody(req);
        /* AUD-001：分发前集中鉴权，默认拒绝。只有白名单 action 可匿名调用。 */
        const g = authGuard.guard(body.action, body.payload, req.headers, auth);
        if (!g.ok) {
          return send(res, g.code === 401 ? 401 : (g.code === 403 ? 403 : 400),
            { ok: false, code: g.code, error: g.error });
        }
        /* 把已校验的主体带进业务层，供对象归属判断与审计使用 */
        const payload = Object.assign({}, body.payload || {});
        payload._user = g.user || null;
        /* 前端可能把 token 放在 Authorization 头而非 payload；补齐后，
           adminOf/me 等依赖 p.token 的业务函数也能识别已鉴权的会话。 */
        payload.token = payload.token || g.token || '';
        const out = await dispatch(body.action, payload);
        return send(res, 200, out);
      } catch (e) {
        /* 服务端异常是系统故障，用 500 让客户端与监控能区分「业务拒绝」和「系统出错」；
           body 仍保持 {ok:false,error} 结构，前端按 JSON 解析不受影响。 */
        return send(res, 500, { ok: false, error: e.message || '服务器错误' });
      }
    }
    return serveStatic(url.pathname, res, req);
  });
}

if (require.main === module) {
  /* 默认只监听本机回环：自托管时外部设备无法直接访问，需要对外提供服务时显式设 LI_HOST=0.0.0.0
     （云端发布 startCmd 已带 LI_HOST=0.0.0.0，由平台反向代理转发）。 */
  const HOST = process.env.LI_HOST || '127.0.0.1';
  createServer().listen(PORT, HOST, () => {
    console.log('Listing 巡检中心已启动: http://localhost:' + PORT + '（监听 ' + HOST + '）');
    /* 首次创建创作者需要初始化邀请码：把邀请码打到启动日志，只有能看到服务端输出的人拿得到 */
    try {
      if (!auth.creatorOf()) {
        console.log('[初始化] 平台创作者初始化邀请码：' + auth.creatorSetupCode() +
          '（首次进入 /creator.html 创建创作者账号时填写；可用环境变量 LI_SETUP_CODE 固定）');
      }
    } catch (e) { /* 打印失败不影响启动 */ }
  });
  /* 竞品监控自动执行：仅当监控组显式开启「自动执行」时才按频率运行；
     依赖本进程常驻，关闭服务或电脑关机后不会执行（云端部署为后续能力）。 */
  let monitorBusy = false;
  setInterval(async () => {
    if (monitorBusy) return;
    try {
      const due = monitorCenter.dueGroups();
      if (!due.length) return;
      monitorBusy = true;
      const r = await monitorCenter.runDue();
      monitorBusy = false;
      if (r.ran) console.log('[monitor] 自动执行 ' + r.ran + ' 个监控组');
    } catch (e) {
      monitorBusy = false;
      console.error('[monitor] 自动执行失败：' + e.message);
    }
  }, 60 * 1000).unref();
  /* 定时日报：常驻服务每 60 秒检查一次到点配置；服务关闭不执行也不补发 */
  let reportBusy = false;
  setInterval(async () => {
    if (reportBusy) return;
    try {
      const list = reportScheduler.due();
      if (!list.length) return;
      reportBusy = true;
      const r = await reportScheduler.runDue();
      reportBusy = false;
      if (r.scanned) console.log('[report] 定时日报 ' + r.results.filter(x => x.ok).length + '/' + r.scanned + ' 发送成功');
    } catch (e) {
      reportBusy = false;
      console.error('[report] 定时日报失败：' + e.message);
    }
  }, 60 * 1000).unref();

  /* 自动化任务：每 60 秒检查一次到点任务并真实执行。
     依赖本进程常驻；服务停止期间不会补跑（记录里能看出漏跑）。 */
  let autoBusy = false;
  setInterval(async () => {
    if (autoBusy) return;
    try {
      const list = automation.list().tasks.filter(function (t) { return t.enabled; });
      if (!list.length) return;
      autoBusy = true;
      const r = await automation.runDue();
      autoBusy = false;
      if (r.scanned) {
        const ok = r.results.filter(function (x) { return x.ok; }).length;
        console.log('[automation] 执行 ' + ok + '/' + r.scanned + ' 个定时任务');
      }
    } catch (e) {
      autoBusy = false;
      console.error('[automation] 定时任务执行失败：' + e.message);
    }
  }, 60 * 1000).unref();
}
module.exports = { createServer, dispatch, publicState };
