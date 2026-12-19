/* AI 选品与新品开发 · 后台 API 处理
 * 由 server.js 的 dispatch 委托调用。所有数据来自真实 MCP / 用户上传 / 人工录入。
 */
'use strict';
const U = require('./util');
const mcp = require('./mcp');
const store = require('./store');
const R = require('./selection-rules');
const SC = require('./selection-score');
const T = require('./selection-tasks');
const S = require('./selection-services');

const COLL = {
  tasks: 'selectionTasks', templates: 'selectionRuleTemplates', raw: 'selectionRawData', jobs: 'selectionJobs',
  categories: 'selectionCategories', products: 'selectionProducts', keywords: 'selectionKeywords',
  positions: 'selectionPositions', competitors: 'selectionCompetitors', profit: 'selectionProfitScenarios',
  reviews: 'selectionReviews', findings: 'selectionFindings', compliance: 'selectionCompliance',
  prds: 'selectionPRDs', checklists: 'selectionChecklists', suppliers: 'selectionSuppliers',
  logs: 'selectionAuditLogs', exports: 'selectionExports', cache: 'selectionCache'
};
const SEL_TASK = '从方向、类目节点或对标ASIN开始，完成 Amazon 选品研究、利润测算与新品开发资料交付';

function arr(s, k) { s[k] = s[k] || []; return s[k]; }
function getTask(s, id) { return arr(s, COLL.tasks).find(function (t) { return t.id === id; }); }
function persistTask(s, task) {
  const list = arr(s, COLL.tasks), i = list.findIndex(function (t) { return t.id === task.id; });
  task.updatedAt = U.now();
  if (i >= 0) list[i] = task; else list.unshift(task);
  return task;
}
function put(s, key, rows, taskId) {
  s[key] = (s[key] || []).filter(function (x) { return x.taskId !== taskId; });
  (rows || []).forEach(function (x) { arr(s, key).push(Object.assign({ taskId: taskId, at: U.now() }, x)); });
}
function credits(d) {
  if (!d) return 0;
  if (d._costCredits !== undefined) return d._costCredits;
  if (d.cost_credits !== undefined) return d.cost_credits;
  return 0;
}
function recordCost(s, task, tool, cost, note) {
  if (!task) return;
  task.dataSources = task.dataSources || [];
  task.dataSources.unshift({ name: tool, type: 'mcp', credits: cost, note: note || '', at: U.now() });
  if (task.dataSources.length > 120) task.dataSources = task.dataSources.slice(0, 120);
  s.collectLogs = s.collectLogs || [];
  s.collectLogs.unshift({ id: U.id('log'), level: 'info', action: 'selection.mcp', message: tool + ' 消耗 ' + cost + ' credits' + (note ? '：' + note : ''), at: U.now() });
  if (s.collectLogs.length > 400) s.collectLogs = s.collectLogs.slice(0, 400);
}

async function call(name, args, note, s, task) {
  const d = await mcp.callTool(name, Object.assign({}, args, { user_task: SEL_TASK }), note || '选品研究读取真实数据');
  recordCost(s, task, name, credits(d), note);
  return d;
}

/* MCP 采集：类目 */
async function collectCategories(task, p, s) {
  const site = String(p.site || task.marketplace || 'US').toUpperCase();
  const query = p.query || task.input.direction || '';
  const month = p.month || '2026-10-01';
  const job = task.job;
  if (job && job.rateLimitedUntil && Date.now() < job.rateLimitedUntil) throw new Error('MCP 处于限流冷却期，稍后重试，不重复调用');
  const args = { country: site, cycleFilter: { startDate: month }, pageSize: Math.min(Number(p.pageSize || 10), 20),
    user_task: SEL_TASK, intent_summary: '获取候选类目节点的市场规模、趋势与头部样本' };
  if (query) args.query = query;
  const d = await call('search_market_insight_categories', args, '类目搜索：' + (query || '推荐类目'), s, task);
  const rows = S.CategoryResearchService.fromMcp(d.list || [], site);
  arr(s, COLL.categories).forEach(function (x) { if (x.taskId === task.id) x.archived = true; });
  put(s, COLL.categories, rows, task.id);
  task.selectedCategories = rows;
  T.setStep(task, 'categories', rows.length ? T.STATUS.DONE : T.STATUS.INSUFFICIENT, { note: '西柚 MCP 类目搜索返回 ' + rows.length + ' 个类目' });
  if (job) { T.jobAdvance(job, 'categories', { count: rows.length }); T.jobCache(job, 'categories:' + site + ':' + query, rows, 30 * 60 * 1000); }
  return { rows: rows, credits: credits(d), screen: R.screenCategories(rows, task.rules) };
}

/* MCP 采集：商品（search_products） */
async function collectProducts(task, p, s) {
  const site = String(p.site || task.marketplace || 'US').toUpperCase();
  const args = { country: site, pageSize: Math.min(Number(p.pageSize || 30), 100),
    user_task: SEL_TASK, intent_summary: '按类目与筛选条件获取候选商品样本（销量、价格、评分为第三方估算）' };
  if (p.query || task.input.direction) args.query = p.query || task.input.direction;
  if (p.categoryIds && p.categoryIds.length) args.filters = { categoryIds: p.categoryIds };
  if (p.rangeFilters) args.rangeFilters = p.rangeFilters;
  if (p.cycleFilter) args.cycleFilter = p.cycleFilter;
  const d = await call('search_products', args, '商品搜索：' + (args.query || '类目内商品'), s, task);
  const rows = S.ProductDiscoveryService.fromMcp(d.list || [], site);
  put(s, COLL.products, rows, task.id);
  task.selectedProducts = rows;
  const filtered = R.runFilters(rows, task.rules);
  T.staleDownstream(task, 'products', '重新采集商品 ' + rows.length + ' 条');
  T.setStep(task, 'products', rows.length ? T.STATUS.DONE : T.STATUS.INSUFFICIENT, { note: '西柚 MCP 商品搜索返回 ' + rows.length + ' 条，七套规则命中 ' + filtered.hitCount });
  if (task.job) T.jobAdvance(task.job, 'products', { count: rows.length });
  return { rows: rows, filtered: filtered, credits: credits(d) };
}

/* MCP 采集：关键词机会 */
async function collectKeywords(task, p, s) {
  const site = String(p.site || task.marketplace || 'US').toUpperCase();
  const args = { country: site, pageSize: Math.min(Number(p.pageSize || 20), 50),
    user_task: SEL_TASK, intent_summary: '获取类目关键词的搜索量、竞争度与趋势，用于细分市场研究' };
  if (p.categoryIds && p.categoryIds.length) args.filters = { categoryIds: p.categoryIds };
  if (p.query) args.query = p.query;
  const d = await call('find_keyword_opportunities', args, '关键词机会搜索', s, task);
  const rows = S.KeywordResearchService.fromMcp(d.list || d.keywords || [], site);
  put(s, COLL.keywords, rows, task.id);
  if (task.job) T.jobAdvance(task.job, 'keywords', { count: rows.length });
  return { rows: rows, credits: credits(d), mode: 'keyword' };
}

/* MCP 采集：对标 ASIN 详情 + 近30天订单 */
async function collectAsins(task, p, s) {
  const site = String(p.site || task.marketplace || 'US').toUpperCase();
  const asins = (p.asins || []).map(function (x) { return String(x).toUpperCase(); }).filter(function (x) { return /^B0[A-Z0-9]{8}$/.test(x); });
  if (!asins.length) return { ok: false, error: '未提供有效 ASIN' };
  const batch = asins.slice(0, 100);
  const info = await call('get_asin_info', { asins: batch, country: site }, '批量获取对标商品参数与图片', s, task);
  const ord = await call('get_asin_orders_last_30_days', { asins: batch, country: site }, '批量获取对标商品近30天订单（第三方估算）', s, task);
  const orders = {};
  (ord.entities || []).forEach(function (e) { orders[e.asin] = e; });
  const rows = (info.entities || []).map(function (e) {
    const d = S.ProductDetailService.fromMcp(e, site);
    const o = orders[d.asin] || {};
    d.monthlySales = R.num(o.orders !== undefined ? o.orders : (o.sales && o.sales.value));
    return d;
  });
  put(s, COLL.products, rows, task.id);
  if (task.job) T.jobAdvance(task.job, 'asinDetail', { count: rows.length });
  return { rows: rows, credits: credits(info) + credits(ord) };
}

/* ---------- API 处理 ---------- */
async function handle(action, p, s) {
  p = p || {};
  switch (action) {
    case 'selection.state': {
      const tasks = (s[COLL.tasks] || []).slice().sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); });
      return { ok: true, tasks: tasks.map(function (t) { return U.clone(t); }),
        templates: (s[COLL.templates] || []).slice(), rulesVersion: R.RULES_VERSION,
        defaults: R.defaultRuleSet(), steps: T.STEPS, statuses: T.STATUS };
    }
    case 'selection.template.save': {
      const name = String(p.name || '').trim();
      if (!name) return { ok: false, error: '请填写模板名称' };
      const list = arr(s, COLL.templates);
      const t = { id: U.id('tmpl'), name: name, rules: p.rules || R.defaultRuleSet(), createdAt: U.now(), updatedAt: U.now() };
      const i = list.findIndex(function (x) { return x.name === name; });
      if (i >= 0) { t.id = list[i].id; list[i] = t; } else list.unshift(t);
      store.save(s);
      return { ok: true, template: t, templates: list };
    }
    case 'selection.template.delete': {
      s[COLL.templates] = (s[COLL.templates] || []).filter(function (x) { return x.id !== p.id; });
      store.save(s); return { ok: true };
    }
    case 'selection.task.create': {
      const task = T.newTask(p);
      if (p.templateId) {
        const t = (s[COLL.templates] || []).find(function (x) { return x.id === p.templateId; });
        if (t) task.rules = U.clone(t.rules);
      }
      persistTask(s, task); store.save(s);
      return { ok: true, task: U.clone(task) };
    }
    case 'selection.task.get': {
      const t = getTask(s, p.id);
      if (!t) return { ok: false, error: '任务不存在' };
      return { ok: true, task: U.clone(t), resume: T.resumePoint(t), summary: T.status(t) };
    }
    case 'selection.task.delete': {
      s[COLL.tasks] = (s[COLL.tasks] || []).filter(function (x) { return x.id !== p.id; });
      Object.keys(COLL).forEach(function (k) {
        if (k === 'tasks' || k === 'templates' || k === 'cache') return;
        s[COLL[k]] = (s[COLL[k]] || []).filter(function (x) { return x.taskId !== p.id; });
      });
      store.save(s); return { ok: true };
    }
    case 'selection.rule.update': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const reason = String(p.reason || '').trim();
      const fields = p.rules || {};
      Object.keys(fields).forEach(function (k) { if (fields[k] !== undefined && k !== 'relative' && k !== 'filters') t.rules[k] = fields[k]; });
      if (fields.relative) t.rules.relative = Object.assign({}, t.rules.relative, fields.relative);
      if (fields.filters) t.rules.filters = Object.assign({}, t.rules.filters, fields.filters);
      t.rules.exampleDefaults = false;
      if (reason) { T.staleDownstream(t, 'rules', reason); T.log(t, 'rules.update', reason); }
      persistTask(s, t); store.save(s);
      return { ok: true, task: U.clone(t), summary: R.ruleSummary(t.rules) };
    }
    case 'selection.category.search': {
      const t = getTask(s, p.id || p.taskId); if (!t) return { ok: false, error: '任务不存在' };
      return await collectCategories(t, p, s).then(function (r) { persistTask(s, t); store.save(s); return Object.assign({ ok: true }, r); }).catch(function (e) { return { ok: false, error: e.message }; });
    }
    case 'selection.category.import': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const r = S.CategoryResearchService.fromUpload(p);
      if (!r.ok) return r;
      put(s, COLL.categories, r.rows, t.id);
      t.selectedCategories = r.rows;
      T.log(t, 'category.import', r.source + '，' + r.rows.length + ' 行');
      T.setStep(t, 'categories', r.rows.length ? T.STATUS.REVIEW : T.STATUS.INSUFFICIENT, { note: r.source });
      persistTask(s, t); store.save(s);
      return { ok: true, rows: r.rows, screen: R.screenCategories(r.rows, t.rules) };
    }
    case 'selection.category.screen': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const rows = p.rows || t.selectedCategories || [];
      const result = R.screenCategories(rows, t.rules);
      t.categoryRows = result.rows;
      persistTask(s, t); store.save(s);
      return { ok: true, result: result };
    }
    case 'selection.product.search': {
      const t = getTask(s, p.id || p.taskId); if (!t) return { ok: false, error: '任务不存在' };
      return await collectProducts(t, p, s).then(function (r) { persistTask(s, t); store.save(s); return Object.assign({ ok: true }, r); }).catch(function (e) { return { ok: false, error: e.message }; });
    }
    case 'selection.product.import': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const r = S.ProductDiscoveryService.fromUpload(p); if (!r.ok) return r;
      put(s, COLL.products, r.rows, t.id);
      t.selectedProducts = r.rows;
      const filtered = R.runFilters(r.rows, t.rules);
      T.staleDownstream(t, 'products', '导入商品 ' + r.rows.length + ' 条');
      T.setStep(t, 'products', r.rows.length ? T.STATUS.REVIEW : T.STATUS.INSUFFICIENT, { note: r.source });
      persistTask(s, t); store.save(s);
      return { ok: true, rows: r.rows, filtered: filtered };
    }
    case 'selection.product.filter': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const rows = p.rows || t.selectedProducts || [];
      const result = R.runFilters(rows, p.rules || t.rules);
      t.filteredProducts = result;
      persistTask(s, t); store.save(s);
      return { ok: true, result: result };
    }
    case 'selection.keyword.search': {
      const t = getTask(s, p.id || p.taskId); if (!t) return { ok: false, error: '任务不存在' };
      return await collectKeywords(t, p, s).then(function (r) { persistTask(s, t); store.save(s); return Object.assign({ ok: true }, r); }).catch(function (e) { return { ok: false, error: e.message }; });
    }
    case 'selection.keyword.import': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const r = S.KeywordResearchService.fromUpload(p); if (!r.ok) return r;
      put(s, COLL.keywords, r.rows.map(function (x) { return Object.assign({}, x, { intent: x.intent || S.inferIntent(x.keyword) }); }), t.id);
      T.log(t, 'keyword.import', r.source + '，' + r.rows.length + ' 行');
      persistTask(s, t); store.save(s);
      return { ok: true, rows: r.rows };
    }
    case 'selection.asin.collect': {
      const t = getTask(s, p.id || p.taskId); if (!t) return { ok: false, error: '任务不存在' };
      return await collectAsins(t, p, s).then(function (r) { persistTask(s, t); store.save(s); return Object.assign({ ok: true }, r); }).catch(function (e) { return { ok: false, error: e.message }; });
    }
    case 'selection.position.build': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const source = (t.filteredProducts && t.filteredProducts.rows || t.selectedProducts || []).filter(function (x) {
        return !p.onlyHits || (x.hits && x.hits.length);
      });
      const positions = R.clusterPositions(source, t.rules);
      const withVerdict = positions.map(function (pos) {
        const base = R.calcProfit(pos.cost || {}, t.rules);
        const wind = R.headwind(base, t.rules);
        return Object.assign({}, pos, { profit: base, headwind: wind, verdict: R.judgeProfit(base, wind, t.rules) });
      });
      put(s, COLL.positions, withVerdict, t.id);
      t.positions = withVerdict;
      T.staleDownstream(t, 'products', '重新生成定位 ' + withVerdict.length + ' 个');
      T.setStep(t, 'positions', withVerdict.length ? T.STATUS.DONE : T.STATUS.INSUFFICIENT, { note: '生成 ' + withVerdict.length + ' 个定位/散件' });
      persistTask(s, t); store.save(s);
      return { ok: true, positions: withVerdict };
    }
    case 'selection.position.update': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const pos = (t.positions || []).find(function (x) { return x.key === p.key; });
      if (!pos) return { ok: false, error: '定位不存在' };
      ['name', 'targetAudience', 'formFactor', 'priceBand', 'note', 'tags'].forEach(function (k) { if (p[k] !== undefined) pos[k] = p[k]; });
      if (p.cost) pos.cost = Object.assign({}, pos.cost, p.cost);
      const base = R.calcProfit(pos.cost || {}, t.rules), wind = R.headwind(base, t.rules);
      pos.profit = base; pos.headwind = wind; pos.verdict = R.judgeProfit(base, wind, t.rules);
      if (p.reason) T.staleDownstream(t, 'positions', p.reason);
      put(s, COLL.positions, t.positions, t.id);
      persistTask(s, t); store.save(s);
      return { ok: true, position: pos };
    }
    case 'selection.competitor.build': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const pool = t.selectedProducts || [];
      const all = [];
      (t.positions || []).forEach(function (pos) {
        S.CompetitorAnalysisService.pick(pos, pool, t.rules).forEach(function (c) {
          all.push(Object.assign({ positionKey: pos.key, positionName: pos.name }, c));
        });
      });
      put(s, COLL.competitors, all, t.id);
      t.competitors = all;
      T.setStep(t, 'competitors', all.length ? T.STATUS.DONE : T.STATUS.INSUFFICIENT, { note: '生成 ' + all.length + ' 个对标商品，缺口详见字段检查' });
      persistTask(s, t); store.save(s);
      return { ok: true, competitors: all, gaps: S.CompetitorAnalysisService.gaps(all) };
    }
    case 'selection.competitor.update': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const list = t.competitors || [];
      const i = list.findIndex(function (x) { return x.asin === p.asin && x.positionKey === p.positionKey; });
      if (i < 0) return { ok: false, error: '对标商品不存在' };
      if (p.action === 'remove') list.splice(i, 1);
      else if (p.action === 'replace' && p.replacement) {
        const rep = (t.selectedProducts || []).find(function (x) { return x.asin === p.replacement; });
        if (!rep) return { ok: false, error: '替换商品不在候选池中' };
        list[i] = Object.assign({}, rep, { positionKey: p.positionKey, positionName: list[i].positionName, selectedReason: '人工替换' });
      } else if (p.note !== undefined) list[i].note = p.note;
      put(s, COLL.competitors, list, t.id);
      persistTask(s, t); store.save(s);
      return { ok: true, competitors: list };
    }
    case 'selection.score.calc': {
      if (!p.product) return { ok: false, error: '缺少要评分的产品数据' };
      return SC.scoreProduct(p.product, p.weights);
    }
    case 'selection.score.batch': {
      return SC.scoreList(p.products, p.weights);
    }
    case 'selection.score.weights': {
      return { ok: true, weights: SC.DEFAULT_WEIGHTS, names: SC.DIM_NAMES };
    }
    case 'selection.profit.calculate': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const base = R.calcProfit(p.cost || {}, p.rules || t.rules);
      const wind = R.headwind(base, p.rules || t.rules);
      const verdict = R.judgeProfit(base, wind, p.rules || t.rules);
      return { ok: true, base: base, headwind: wind, verdict: verdict,
        maxPurchase: R.maxPurchasePrice(p.cost || {}, p.rules || t.rules) };
    }
    case 'selection.profit.save': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const pos = (t.positions || []).find(function (x) { return x.key === p.key; });
      if (!pos) return { ok: false, error: '定位不存在' };
      pos.cost = Object.assign({}, pos.cost || {}, p.cost || {});
      const base = R.calcProfit(pos.cost, t.rules), wind = R.headwind(base, t.rules);
      pos.profit = base; pos.headwind = wind; pos.verdict = R.judgeProfit(base, wind, t.rules);
      const version = { id: U.id('profit'), positionKey: p.key, cost: U.clone(pos.cost), base: base,
        headwind: wind, verdict: pos.verdict, reason: p.reason || '', at: U.now() };
      arr(s, COLL.profit).push(Object.assign({ taskId: t.id }, version));
      t.profitScenarios = arr(s, COLL.profit).filter(function (x) { return x.taskId === t.id; });
      T.setStep(t, 'profit', '已完成', { note: p.reason ? '修改原因：' + p.reason : '保存利润版本' });
      if (p.reason) T.staleDownstream(t, 'profit', p.reason);
      put(s, COLL.positions, t.positions, t.id);
      persistTask(s, t); store.save(s);
      return { ok: true, position: pos, version: version };
    }
    case 'selection.profit.restore': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const v = arr(s, COLL.profit).find(function (x) { return x.taskId === t.id && x.id === p.versionId; });
      if (!v) return { ok: false, error: '版本不存在' };
      const pos = (t.positions || []).find(function (x) { return x.key === v.positionKey; });
      if (pos) { pos.cost = U.clone(v.cost); pos.profit = v.base; pos.headwind = v.headwind; pos.verdict = v.verdict; }
      put(s, COLL.positions, t.positions, t.id);
      persistTask(s, t); store.save(s);
      return { ok: true, position: pos };
    }
    case 'selection.review.import': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const r = S.ReviewAnalysisService.fromUpload(p); if (!r.ok) return r;
      put(s, COLL.reviews, r.rows, t.id);
      T.log(t, 'review.import', r.source + '，' + r.rows.length + ' 条评论');
      persistTask(s, t); store.save(s);
      return { ok: true, rows: r.rows };
    }
    case 'selection.review.analyze': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const reviews = arr(s, COLL.reviews).filter(function (x) { return x.taskId === t.id; });
      if (!reviews.length) return { ok: false, error: '暂无评论样本，请先上传评论 CSV/Excel 或人工补充' };
      const result = S.ReviewAnalysisService.analyze(reviews, p.improvements || t.reviewFindings || []);
      put(s, COLL.findings, result.improvements, t.id);
      t.reviewFindings = result.improvements;
      T.setStep(t, 'improvement', result.improvements.every(function (x) { return x.status === '可进入PRD'; }) ? T.STATUS.DONE : T.STATUS.REVIEW,
        { note: '评论 ' + result.summary.total + ' 条，改良点 ' + result.improvements.length + ' 个' });
      persistTask(s, t); store.save(s);
      return { ok: true, result: result };
    }
    case 'selection.compliance.create': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const checks = S.ComplianceChecklistService.create(p.category || '', t.marketplace);
      put(s, COLL.compliance, checks, t.id);
      t.complianceChecks = checks;
      persistTask(s, t); store.save(s);
      return { ok: true, checks: checks, links: S.ComplianceChecklistService.officialLinks(t.marketplace), disclaimer: S.ComplianceChecklistService.disclaimer };
    }
    case 'selection.compliance.update': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const item = arr(s, COLL.compliance).find(function (x) { return x.taskId === t.id && x.id === p.checkId; });
      if (!item) return { ok: false, error: '检查项不存在' };
      ['status', 'note', 'owner', 'evidence', 'reviewedAt'].forEach(function (k) { if (p[k] !== undefined) item[k] = p[k]; });
      t.complianceChecks = arr(s, COLL.compliance).filter(function (x) { return x.taskId === t.id; });
      const level = S.ComplianceChecklistService.level(t.complianceChecks);
      t.complianceLevel = level;
      if (level === '高风险') {
        T.staleDownstream(t, 'compliance', '合规高风险，停止推进并回到产品改良步骤');
        T.setStep(t, 'compliance', T.STATUS.FAILED, { note: '高风险：' + (p.note || '') });
      } else T.setStep(t, 'compliance', T.STATUS.DONE, { note: '合规等级：' + level });
      T.log(t, 'compliance.review', p.checkId + ' → ' + p.status);
      persistTask(s, t); store.save(s);
      return { ok: true, checks: t.complianceChecks, level: level };
    }
    case 'selection.supplier.import': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const r = S.SupplierResearchService.fromUpload(p); if (!r.ok) return r;
      const rows = S.SupplierResearchService.dedupe(r.rows);
      put(s, COLL.suppliers, rows.map(function (x) { return Object.assign({}, x, { positionKey: p.positionKey || null }); }), t.id);
      t.supplierCandidates = arr(s, COLL.suppliers).filter(function (x) { return x.taskId === t.id; });
      persistTask(s, t); store.save(s);
      return { ok: true, rows: rows, ranking: S.SupplierResearchService.rank(rows) };
    }
    case 'selection.supplier.add': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const item = Object.assign({}, p.supplier || {}, { positionKey: p.positionKey || null });
      arr(s, COLL.suppliers).push(Object.assign({ taskId: t.id, at: U.now() }, item));
      t.supplierCandidates = arr(s, COLL.suppliers).filter(function (x) { return x.taskId === t.id; });
      persistTask(s, t); store.save(s);
      return { ok: true, suppliers: t.supplierCandidates };
    }
    case 'selection.supplier.rank': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const rows = arr(s, COLL.suppliers).filter(function (x) { return x.taskId === t.id && (!p.positionKey || x.positionKey === p.positionKey); });
      return { ok: true, rows: S.SupplierResearchService.rank(rows), warning: rows.length < 5 ? '候选供应商不足 5 家，需如实说明，不用假数据补齐' : null };
    }
    case 'selection.prd.generate': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const pos = (t.positions || []).find(function (x) { return x.key === p.key; });
      if (!pos) return { ok: false, error: '定位不存在' };
      if ((pos.verdict || {}).verdict !== '通过') return { ok: false, error: '仅对「通过」的定位生成正式开品 PRD；当前判定：' + ((pos.verdict || {}).verdict || '待补') };
      const prd = S.ProductPRDService.generate(pos, t, t.rules);
      arr(s, COLL.prds).push(Object.assign({ taskId: t.id }, prd));
      const chk = S.ProductPRDService.checklist(prd);
      arr(s, COLL.checklists).push(Object.assign({ taskId: t.id }, chk));
      t.prdVersions = arr(s, COLL.prds).filter(function (x) { return x.taskId === t.id; });
      T.setStep(t, 'prd', T.STATUS.REVIEW, { note: '已生成 ' + prd.id + '，待人工编辑与确认' });
      persistTask(s, t); store.save(s);
      return { ok: true, prd: prd, checklist: chk };
    }
    case 'selection.prd.save': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const prd = arr(s, COLL.prds).find(function (x) { return x.taskId === t.id && x.id === p.prdId; });
      if (!prd) return { ok: false, error: 'PRD 不存在' };
      Object.keys(p.sections || {}).forEach(function (k) {
        if (prd.sections[k]) {
          if (p.sections[k].content !== undefined) prd.sections[k].content = p.sections[k].content;
          if (p.sections[k].source !== undefined) prd.sections[k].source = p.sections[k].source;
        }
      });
      const next = U.clone(prd); next.version = prd.version + 1; next.updatedAt = U.now(); next.status = '已编辑';
      if (p.reason) next.revisionReason = p.reason;
      arr(s, COLL.prds).push(Object.assign({ taskId: t.id }, next));
      t.prdVersions = arr(s, COLL.prds).filter(function (x) { return x.taskId === t.id; });
      T.log(t, 'prd.save', p.prdId + ' v' + next.version + (p.reason ? '：' + p.reason : ''));
      persistTask(s, t); store.save(s);
      return { ok: true, prd: next };
    }
    case 'selection.checklist.update': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const chk = arr(s, COLL.checklists).find(function (x) { return x.taskId === t.id && x.id === p.checklistId; });
      if (!chk) return { ok: false, error: '打样检查表不存在' };
      const item = chk.items.find(function (x) { return x.id === p.itemId; });
      if (!item) return { ok: false, error: '检查项不存在' };
      ['done', 'owner', 'dueDate', 'attachment', 'note', 'result'].forEach(function (k) { if (p[k] !== undefined) item[k] = p[k]; });
      const updated = S.ProductPRDService.updateChecklist(chk);
      persistTask(s, t); store.save(s);
      return { ok: true, checklist: updated };
    }
    case 'selection.factory.spec': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const prd = arr(s, COLL.prds).find(function (x) { return x.taskId === t.id && x.id === p.prdId; });
      if (!prd) return { ok: false, error: 'PRD 不存在' };
      const result = S.ProductPRDService.factorySpec(prd, p.approver);
      arr(s, COLL.exports).push({ taskId: t.id, type: 'factorySpec', prdId: prd.id, result: result, at: U.now() });
      persistTask(s, t); store.save(s);
      return { ok: true, result: result };
    }
    case 'selection.factory.approve': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const ex = arr(s, COLL.exports).filter(function (x) { return x.taskId === t.id && x.type === 'factorySpec'; }).pop();
      if (!ex) return { ok: false, error: '尚未生成工厂规格书' };
      const r = S.ProductPRDService.approveFactorySpec(ex.result, p.approver);
      if (!r.ok) return r;
      T.log(t, 'factory.approve', '人工批准：' + p.approver);
      persistTask(s, t); store.save(s);
      return r;
    }
    case 'selection.job.start': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const steps = p.steps && p.steps.length ? p.steps : ['categories', 'products'];
      t.job = T.newJob(t.id, steps);
      T.setStep(t, steps[0], T.STATUS.RUNNING, { note: '长任务启动，记录中间结果，可断点恢复' });
      persistTask(s, t); store.save(s);
      return { ok: true, job: t.job };
    }
    case 'selection.job.status': {
      const t = getTask(s, p.id || p.taskId); if (!t) return { ok: false, error: '任务不存在' };
      return { ok: true, job: t.job || null, resume: T.resumePoint(t) };
    }
    case 'selection.job.abort': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      if (t.job) { t.job.aborted = true; t.job.status = 'aborted'; t.job.updatedAt = U.now(); }
      T.setStep(t, t.currentStep, T.STATUS.FAILED, { note: '用户中止任务，已保存中间结果' });
      persistTask(s, t); store.save(s);
      return { ok: true, job: t.job };
    }
    case 'selection.export': {
      const t = getTask(s, p.id); if (!t) return { ok: false, error: '任务不存在' };
      const type = p.type || 'html';
      let content = '';
      if (type === 'products') content = S.ExportService.products(t.filteredProducts && t.filteredProducts.rows || t.selectedProducts);
      else if (type === 'competitors') content = S.ExportService.competitors(t.competitors);
      else if (type === 'profit') content = S.ExportService.profit(t.positions);
      else content = S.ExportService.html(t);
      arr(s, COLL.exports).push({ taskId: t.id, type: type, at: U.now(), length: content.length });
      T.log(t, 'export', type);
      persistTask(s, t); store.save(s);
      return { ok: true, content: content, type: type, filename: (t.name || 'selection').replace(/[\\/:*?"<>|]/g, '') + '-' + type + (type === 'html' ? '.html' : '.csv') };
    }
    default: return null; // 非选品 action，交回 dispatch
  }
}

module.exports = { handle, COLL, SEL_TASK };
