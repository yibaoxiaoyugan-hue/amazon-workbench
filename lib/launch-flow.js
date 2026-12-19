/* 新品上市工作流：12 阶段编排 / 阶段状态推导 / 上市 Readiness / 推广监控
 * 设计原则：只串联已有能力，不重复实现。
 *   每个阶段都映射到真实业务集合（选品任务、Listing 六阶段产物、诊断任务、关键词覆盖），
 *   没有数据源就如实标记「缺数据 / 待执行」，绝不填假数字。
 */
'use strict';
const store = require('./store');
const U = require('./util');

/* ---------------- 12 个上市阶段 ---------------- */
const STAGES = [
  { code: '01', key: 'intake', name: '新品立项', short: '立项',
    agent: '新品开发助手', agentId: 'dev', deliverable: '新品立项书 · 上市目标 · 任务计划', gate: true },
  { code: '02', key: 'research', name: '市场调研与竞品分析', short: '市场调研',
    agent: '选品分析师', agentId: 'selector', deliverable: '市场调研报告 · 竞品对比表 · 需求分析表' },
  { code: '03', key: 'positioning', name: '产品定位与利润测算', short: '定位与利润',
    agent: '利润分析师', agentId: 'profit', deliverable: '产品定位方案 · 利润测算表 · 定价策略' },
  { code: '04', key: 'facts', name: '产品资料与合规准备', short: '资料与合规',
    agent: '新品开发助手', agentId: 'dev', deliverable: '产品事实表 · 资料完整性报告 · 合规检查' },
  { code: '05', key: 'keywords', name: '新品关键词库建设', short: '关键词库',
    agent: '关键词助手', agentId: 'keyword', deliverable: '新品关键词库（供 Listing 与广告共用）' },
  { code: '06', key: 'listing', name: 'Listing 内容生产', short: 'Listing',
    agent: 'Listing 助手', agentId: 'listing', deliverable: 'Listing 上架素材包（多站点）' },
  { code: '07', key: 'stock', name: '备货与物流计划', short: '备货物流',
    agent: '供应链助理', agentId: 'supply', deliverable: '首批备货计划 · 物流计划 · 库存预测' },
  { code: '08', key: 'ads', name: '新品广告推广方案', short: '广告方案',
    agent: '广告优化师', agentId: 'ads', deliverable: '广告架构表 · 关键词分组 · 预算与 30 天计划' },
  { code: '09', key: 'offsite', name: '站外推广准备', short: '站外推广',
    agent: '海外推广助手 · 内容创作者', agentId: 'offsite', deliverable: '红人清单 · 合作计划 · 社媒内容', optional: true },
  { code: '10', key: 'readiness', name: '上架前综合审核', short: '上市审核',
    agent: '新品开发助手 · 人工审核', agentId: 'dev', deliverable: '上市 Readiness Check（10 项）', gate: true },
  { code: '11', key: 'launch', name: '正式上架与推广启动', short: '正式上架',
    agent: '店铺运营助手', agentId: 'ops', deliverable: '上架记录 · ASIN 档案 · 可售状态检查' },
  { code: '12', key: 'review', name: '新品推广监控与复盘', short: '监控复盘',
    agent: '运营总助手 · 各专业助手', agentId: 'chief', deliverable: '7/14/30 天监控 · 阶段复盘报告' }
];
const STAGE_MAP = {};
STAGES.forEach(function (s) { STAGE_MAP[s.key] = s; });

/* 哪些阶段可以并行（依赖解除后不必串行等待） */
const PARALLEL_GROUPS = [
  { keys: ['facts', 'keywords'], note: '产品资料与关键词库互不依赖，可同时推进' },
  { keys: ['listing', 'stock', 'ads', 'offsite'], note: '内容、备货、广告、站外共用同一份资料与词库，可并行筹备' }
];

/* 上市 Readiness 10 项检查；auto 指向可自动判定的真实来源 */
const READINESS = [
  { key: 'facts', label: '产品资料及参数已确认', auto: 'facts' },
  { key: 'compliance', label: '目标站点合规要求已核实', auto: 'compliance' },
  { key: 'copy', label: 'Listing 文案审核通过', auto: 'copy' },
  { key: 'images', label: '商品图片审核通过', auto: 'images' },
  { key: 'aplus', label: 'A+ 内容已准备（如适用）', auto: 'aplus' },
  { key: 'code', label: '商品编码及类目属性已确认', auto: null },
  { key: 'price', label: '销售价格及利润已审核', auto: 'profit' },
  { key: 'stock', label: '库存及物流状态已确认', auto: null },
  { key: 'ads', label: '广告推广方案已审核', auto: null },
  { key: 'service', label: '售后及客服资料已准备', auto: null }
];

/* 上市后 D-14 → D30 推广节奏 */
const PHASES = [
  { key: 'prep', from: -14, to: -1, name: '上市准备期',
    focus: '资料、Listing、关键词、备货、广告架构及推广计划' },
  { key: 'd0', from: 0, to: 0, name: '正式上市', focus: '可售状态检查、广告启动、建立数据监控' },
  { key: 'd1_7', from: 1, to: 7, name: '流量探索期', focus: '监控曝光、点击率、搜索词、初始转化及库存' },
  { key: 'd8_14', from: 8, to: 14, name: '数据筛选期', focus: '筛选有效搜索词、识别低效流量、优化 Listing 与广告' },
  { key: 'd15_30', from: 15, to: 30, name: '推广优化期', focus: '优化广告结构、关键词排名、转化率、利润及补货' },
  { key: 'review', from: 31, to: 9999, name: '新品阶段复盘', focus: '评估销售目标、推广成本、利润及后续经营策略' }
];

const ST = {
  pending: { label: '待执行', tone: 'gray', order: 3 },
  running: { label: '执行中', tone: 'purple', order: 2 },
  review: { label: '待确认', tone: 'blue', order: 1 },
  done: { label: '已完成', tone: 'green', order: 0 },
  blocked: { label: '受阻', tone: 'red', order: 0 },
  missing: { label: '缺数据', tone: 'orange', order: 2 },
  skipped: { label: '未启用', tone: 'gray', order: 4 }
};

const SITES = { US: '美国站', UK: '英国站', DE: '德国站', FR: '法国站', JP: '日本站', CA: '加拿大站', IT: '意大利站', ES: '西班牙站', AU: '澳洲站' };
const PRODUCT_STATUS = ['待开发', '打样中', '已量产', '待上市'];
const CURRENCY = { JP: 'JPY', US: 'USD', UK: 'GBP', DE: 'EUR', FR: 'EUR', CA: 'CAD', AU: 'AUD' };

function arr(x) { return Array.isArray(x) ? x : []; }
function siteName(c) { return SITES[String(c || '').toUpperCase()] || (c || '未选站点'); }
function today() { return new Date().toISOString().slice(0, 10); }
function dayDiff(a, b) {
  if (!a || !b) return null;
  const d1 = new Date(String(a).slice(0, 10) + 'T00:00:00Z');
  const d2 = new Date(String(b).slice(0, 10) + 'T00:00:00Z');
  if (isNaN(d1) || isNaN(d2)) return null;
  return Math.round((d2 - d1) / 86400000);
}
function num(v) { return U.num(v); }
function byId(s, id) { return arr(s.launchProjects).find(function (x) { return x.id === id; }); }

/* ---------------- 项目规范化 ---------------- */
function normalize(p) {
  p = p || {};
  const site = String(p.site || 'US').toUpperCase();
  return {
    id: p.id || U.id('lnp'),
    code: p.code || '',
    name: p.name || '未命名新品',
    model: p.model || '',
    sku: p.sku || '',
    brand: p.brand || '',
    category: p.category || '',
    site: site,
    shop: p.shop || '',
    targetDate: p.targetDate || '',
    launchDate: p.launchDate || '',
    owner: p.owner || '',
    targets: Object.assign({ price: null, units: null, margin: null }, p.targets || {}),
    costs: Object.assign({ purchase: null, packaging: null, logistics: null }, p.costs || {}),
    budget: Object.assign({ ads: null, offsite: null }, p.budget || {}),
    productStatus: p.productStatus || '待开发',
    offsite: !!p.offsite,
    phase: p.phase || '', // 留空表示按阶段自动推导
    link: Object.assign({ listingProjectId: p.link && p.link.listingProjectId || null,
      selectionTaskId: p.link && p.link.selectionTaskId || null }, {}),
    stages: p.stages || {},
    readiness: p.readiness || {},
    monitor: p.monitor || null,
    log: arr(p.log),
    demo: !!p.demo,
    createdAt: p.createdAt || U.now(),
    updatedAt: U.now()
  };
}

function log(p, who, text, type) {
  p.log.unshift({ id: U.id('log'), at: U.now(), who: who || '系统', text: text, type: type || 'info' });
  p.log = p.log.slice(0, 80);
}

/* ---------------- 真实数据索引 ---------------- */
function index(s, p) {
  const sel = p.link.selectionTaskId ? arr(s.selectionTasks).find(function (x) { return x.id === p.link.selectionTaskId; }) : null;
  const lg = p.link.listingProjectId ? arr(s.listingGenProjects).find(function (x) { return x.id === p.link.listingProjectId; }) : null;
  const pid = lg ? lg.id : null;
  const facts = pid ? arr(s.listingGenFacts).filter(function (x) { return x.projectId === pid; }) : [];
  const points = pid ? arr(s.listingGenSellingPoints).filter(function (x) { return x.projectId === pid; }) : [];
  const copies = pid ? arr(s.listingGenCopies).filter(function (x) { return x.projectId === pid; }) : [];
  const images = pid ? arr(s.listingGenImages).filter(function (x) { return x.projectId === pid; }) : [];
  const aplus = pid ? arr(s.listingGenImagesAplus).filter(function (x) { return x.projectId === pid; }) : [];
  const audits = pid ? arr(s.listingGenAudits).filter(function (x) { return x.projectId === pid; }) : [];
  const selKeywords = sel ? arr(s.selectionKeywords).filter(function (x) { return x.taskId === sel.id; }) : [];
  const covKeywords = sel ? arr(s.listingKeywordCoverage).filter(function (x) { return x.taskId === sel.id; }) : [];
  return { sel: sel, lg: lg, facts: facts, points: points, copies: copies, images: images,
    aplus: aplus, audits: audits, selKeywords: selKeywords, covKeywords: covKeywords };
}

/* ---------------- 阶段状态推导 ---------------- */
function manualOf(p, key) {
  const m = p.stages && p.stages[key];
  return m && m.status ? m : null;
}

function deriveStages(s, p) {
  const ix = index(s, p);
  const out = [];

  function push(stage, status, opt) {
    opt = opt || {};
    const manual = manualOf(p, stage.key);
    let st = status;
    let artifact = opt.artifact || null;
    let note = opt.note || '';
    if (manual) {
      // 人工标记优先于自动推导；标记完成时不再保留「缺什么」类提示
      if (manual.status === 'done' || manual.status === 'skipped') {
        st = manual.status;
        note = manual.note || '';
        if (st === 'done' && !artifact) {
          artifact = { label: manual.artifactLabel || String(stage.deliverable).split('·')[0].trim(),
            detail: manual.note || '人工确认完成' };
        }
      } else if (manual.status === 'blocked' || manual.status === 'review') {
        st = manual.status;
        note = manual.note || note;
      } else if (manual.status === 'pending' || manual.status === 'running') {
        st = manual.status;
        note = manual.note || note;
      }
    }
    const meta = ST[st] || ST.pending;
    out.push({
      code: stage.code, key: stage.key, name: stage.name, short: stage.short,
      agent: stage.agent, agentId: stage.agentId, deliverable: stage.deliverable,
      optional: !!stage.optional, gate: !!stage.gate,
      status: st, statusLabel: meta.label, tone: meta.tone,
      artifact: artifact,
      note: note,
      manual: !!manual,
      source: opt.source || '',
      at: (manual && manual.at) || opt.at || ''
    });
  }

  /* 01 立项：关键字段齐了才算完成 */
  const intakeMissing = [];
  if (!p.name || p.name === '未命名新品') intakeMissing.push('产品名称');
  if (!p.site) intakeMissing.push('目标站点');
  if (!p.targetDate) intakeMissing.push('计划上市时间');
  if (p.targets.price === null || p.targets.price === undefined || p.targets.price === '') intakeMissing.push('目标售价');
  if (p.targets.units === null || p.targets.units === undefined || p.targets.units === '') intakeMissing.push('目标销量');
  push(STAGE_MAP.intake, intakeMissing.length ? 'review' : 'done', {
    artifact: { label: '新品立项书', detail: [p.code, siteName(p.site), p.targetDate].filter(Boolean).join(' · ') },
    note: intakeMissing.length ? ('还缺：' + intakeMissing.join('、')) : '',
    at: p.createdAt, source: '本页立项信息'
  });

  /* 02 市场调研：来自选品任务的类目 / 商品 / 竞品 */
  const sel = ix.sel;
  const catDone = sel && (sel.stepStatus || {}).categories === '已完成';
  const prodDone = sel && (sel.stepStatus || {}).products === '已完成';
  if (!sel) {
    push(STAGE_MAP.research, 'pending', { note: '未关联选品任务；已有历史调研报告可直接导入复用', source: '选品任务' });
  } else if (catDone && prodDone) {
    const nCat = arr(sel.categoryRows).length;
    const nProd = arr(sel.filteredProducts && sel.filteredProducts.rows).length;
    push(STAGE_MAP.research, 'done', {
      artifact: { label: '市场调研报告', detail: [nCat ? '类目 ' + nCat + ' 个' : '', nProd ? '商品 ' + nProd + ' 款' : '',
        arr(sel.competitors).length ? '对标 ' + arr(sel.competitors).length + ' 个' : ''].filter(Boolean).join(' · ') },
      source: '选品任务「' + sel.name + '」',
      at: sel.updatedAt
    });
  } else if (catDone || prodDone) {
    push(STAGE_MAP.research, 'running', { note: catDone ? '已完成类目筛选，商品筛选进行中' : '已完成商品采集，类目筛选未完成', source: '选品任务「' + sel.name + '」' });
  } else {
    push(STAGE_MAP.research, 'pending', { note: '选品任务已建立但尚未完成采集', source: '选品任务「' + sel.name + '」' });
  }

  /* 03 定位与利润 */
  if (!sel) {
    push(STAGE_MAP.positioning, 'pending', { note: '需要选品任务的定位与利润测算结果', source: '选品任务' });
  } else {
    const pos = arr(sel.positions);
    const profited = pos.filter(function (x) { return (x.profit || {}).status === '已计算'; });
    const passed = pos.filter(function (x) { return (x.verdict || {}).verdict === '通过'; });
    if (pos.length && profited.length) {
      push(STAGE_MAP.positioning, 'done', {
        artifact: { label: '利润测算表', detail: pos.length + ' 个定位 · ' + passed.length + ' 个通过' },
        source: '选品任务利润测算', at: sel.updatedAt
      });
    } else if (pos.length) {
      push(STAGE_MAP.positioning, 'running', { note: '已梳理 ' + pos.length + ' 个定位，利润测算未完成（缺成本或参数）', source: '选品任务' });
    } else {
      push(STAGE_MAP.positioning, 'pending', { note: '尚未生成产品定位', source: '选品任务' });
    }
  }

  /* 04 产品资料与合规 */
  const fact = ix.facts[0];
  const highRisk = sel ? arr(sel.complianceChecks).filter(function (c) { return c.status === '高风险'; }) : [];
  if (fact) {
    const d = fact.data || {};
    const filled = ['name', 'brand', 'markets'].filter(function (k) { return d[k] && (!Array.isArray(d[k]) || d[k].length); }).length;
    push(STAGE_MAP.facts, highRisk.length ? 'blocked' : 'done', {
      artifact: { label: '产品事实表', detail: '字段完成 ' + filled + '/3' + (highRisk.length ? ' · 合规高风险 ' + highRisk.length + ' 项' : '') },
      note: highRisk.length ? ('合规初筛有 ' + highRisk.length + ' 项高风险，需先处理') : '',
      source: 'Listing 项目产品事实', at: fact.updatedAt || fact.createdAt
    });
  } else {
    push(STAGE_MAP.facts, 'pending', { note: ix.lg ? 'Listing 项目已建立，产品事实尚未填写' : '未关联 Listing 项目，也没有产品事实表', source: 'Listing 产品事实' });
  }

  /* 05 关键词库 */
  const kwCount = ix.selKeywords.length + ix.covKeywords.length;
  if (kwCount) {
    const kw = ix.selKeywords[0] || {};
    push(STAGE_MAP.keywords, 'done', {
      artifact: { label: '新品关键词库', detail: kwCount + ' 个词' + (ix.covKeywords.length ? ' · 覆盖监控 ' + ix.covKeywords.length + ' 个' : '') },
      source: '选品关键词 / 诊断关键词覆盖', at: kw.createdAt || sel.updatedAt
    });
  } else {
    push(STAGE_MAP.keywords, 'pending', { note: '还没有关键词库；此阶段产出会同时供给 Listing 与广告使用', source: '关键词集合' });
  }

  /* 06 Listing 内容生产 */
  const lg = ix.lg;
  if (lg) {
    const st = String(lg.stage || 'fact');
    const stDone = (lg.confirmed || {});
    const nCopy = ix.copies.length;
    const sites = arr(lg.sites);
    if (nCopy && (st === 'images' || st === 'aplus' || st === 'audit' || stDone.copy)) {
      push(STAGE_MAP.listing, 'done', {
        artifact: { label: 'Listing 上架素材包', detail: (sites.length ? sites.join('/') + ' · ' : '') + nCopy + ' 份站点文案' },
        source: 'Listing 项目「' + lg.name + '」', at: lg.updatedAt
      });
    } else if (nCopy || ix.points.length) {
      push(STAGE_MAP.listing, 'running', { note: nCopy ? ('已生成 ' + nCopy + ' 份站点文案，图片 / A+ 待推进') : '卖点已提炼，文案未生成', source: 'Listing 项目「' + lg.name + '」' });
    } else {
      push(STAGE_MAP.listing, 'pending', { note: 'Listing 项目已建立，内容生产未开始', source: 'Listing 项目「' + lg.name + '」' });
    }
  } else {
    push(STAGE_MAP.listing, 'pending', { note: '未关联 Listing 项目；此阶段会复用已确认的产品资料与词库，不需要重复上传', source: 'Listing 六阶段产物' });
  }

  /* 07 备货与物流：没有库存 / 销量 / 交期数据源，只能人工或导入 */
  push(STAGE_MAP.stock, 'missing', {
    note: '缺 FBA 可售库存、日均销量、供应商交期三份数据，可售天数与备货量算不出来',
    source: '库存报表 / 销售报表 / 供应商交期（均未接入）'
  });

  /* 08 广告方案：广告报表未接入，方案需要人工或广告助手产出 */
  push(STAGE_MAP.ads, 'pending', {
    note: '广告架构可以用词库与利润测算生成；实际创建广告需授权与人工审核',
    source: '关键词库 + 利润测算 + 广告预算'
  });

  /* 09 站外：可选工作流 */
  if (p.offsite) push(STAGE_MAP.offsite, 'pending', { note: '已启用站外推广，需要红人清单与合作计划', source: '海外推广' });
  else push(STAGE_MAP.offsite, 'skipped', { note: '可选阶段，未启用（不是所有新品都需要站外）', source: '—' });

  /* 10 上架前审核 */
  const rd = readinessOf(s, p, ix);
  if (rd.valid && rd.done === rd.total) {
    push(STAGE_MAP.readiness, 'done', {
      artifact: { label: '上市 Readiness Check', detail: '10 项全部确认' }, source: 'Readiness 清单', at: p.updatedAt
    });
  } else if (ix.audits.length) {
    const a = ix.audits[0];
    const sum = a.summary || {};
    push(STAGE_MAP.readiness, 'review', {
      artifact: { label: 'Listing 审核报告', detail: 'P1 ' + (sum.p1 || 0) + ' · P2 ' + (sum.p2 || 0) + ' · 待人工 ' + (sum.needManual || 0) },
      note: '还有 ' + (rd.total - rd.done) + ' 项上市准备事项未确认', source: 'Listing 审核 + Readiness 清单', at: a.at
    });
  } else {
    push(STAGE_MAP.readiness, 'review', {
      note: '还有 ' + (rd.total - rd.done) + ' 项上市准备事项未确认', source: 'Readiness 清单'
    });
  }

  /* 11 正式上架 */
  if (p.launchDate) {
    push(STAGE_MAP.launch, 'done', {
      artifact: { label: '上架记录', detail: p.launchDate + ' 上市 · ' + siteName(p.site) }, source: '项目上市记录', at: p.launchDate
    });
  } else {
    push(STAGE_MAP.launch, 'pending', { note: '未登记上市日期；上架后需确认可售状态与 ASIN 生成', source: '人工确认' });
  }

  /* 12 监控与复盘 */
  if (p.launchDate) {
    const dd = dayDiff(p.launchDate, today());
    if (dd !== null && dd > 30) push(STAGE_MAP.review, 'review', { note: '已上市 ' + dd + ' 天，可做阶段复盘', source: '上市日期' });
    else push(STAGE_MAP.review, 'running', { note: dd === null ? '上市监控进行中' : '上市第 ' + (dd === 0 ? '0' : dd) + ' 天，按 7/14/30 天节点监控', source: '上市日期' });
  } else {
    push(STAGE_MAP.review, 'pending', { note: '上架后才开始 7/14/30 天监控', source: '—' });
  }

  return out;
}

/* ---------------- Readiness ---------------- */
function readinessOf(s, p, ix) {
  ix = ix || index(s, p);
  const items = READINESS.map(function (r) {
    const manual = (p.readiness || {})[r.key] || {};
    let done = !!manual.done;
    let autoNote = '';
    let autoable = false;
    if (r.auto === 'facts') { autoable = true; done = done || ix.facts.length > 0; autoNote = ix.facts.length ? '产品事实表已填写' : ''; }
    if (r.auto === 'compliance') {
      autoable = true;
      const checks = ix.sel ? arr(ix.sel.complianceChecks) : [];
      const high = checks.filter(function (c) { return c.status === '高风险'; }).length;
      done = done || (checks.length > 0 && high === 0);
      autoNote = checks.length ? (high ? '合规初筛有 ' + high + ' 项高风险' : '合规初筛无高风险') : '';
    }
    if (r.auto === 'copy') {
      autoable = true;
      const audits = ix.audits;
      const p1 = audits.reduce(function (n, a) { return n + Number((a.summary || {}).p1 || 0); }, 0);
      done = done || (audits.length > 0 && p1 === 0);
      autoNote = audits.length ? (p1 ? '审核报告 P1 问题 ' + p1 + ' 项' : 'Listing 审核无 P1 问题') : '';
    }
    if (r.auto === 'images') {
      autoable = true;
      const plan = ix.images[0];
      const items2 = plan ? arr(plan.items) : [];
      done = done || (items2.length > 0 && items2.every(function (x) { return !!x.imageId; }));
      autoNote = items2.length ? (items2.filter(function (x) { return !!x.imageId; }).length + '/' + items2.length + ' 张已上传') : '';
    }
    if (r.auto === 'aplus') {
      autoable = true;
      done = done || ix.aplus.length > 0;
      autoNote = ix.aplus.length ? 'A+ 方案已生成' : '';
    }
    if (r.auto === 'profit') {
      autoable = true;
      const pos = ix.sel ? arr(ix.sel.positions) : [];
      const passed = pos.filter(function (x) { return (x.verdict || {}).verdict === '通过'; }).length;
      done = done || passed > 0;
      autoNote = pos.length ? (passed + '/' + pos.length + ' 个定位利润过线') : '';
    }
    return { key: r.key, label: r.label, done: !!done, auto: autoable, autoNote: autoNote,
      note: manual.note || '', at: manual.at || '' };
  });
  const done = items.filter(function (x) { return x.done; }).length;
  return { items: items, done: done, total: items.length, valid: true };
}

/* ---------------- 阶段进度 / 当前阶段 ---------------- */
function progressOf(stages) {
  const active = stages.filter(function (x) { return x.status !== 'skipped'; });
  const done = active.filter(function (x) { return x.status === 'done'; }).length;
  const pct = active.length ? Math.round(done / active.length * 100) : 0;
  const current = active.find(function (x) { return x.status === 'running'; }) ||
    active.find(function (x) { return x.status === 'review'; }) ||
    active.find(function (x) { return x.status === 'blocked'; }) ||
    active.find(function (x) { return x.status === 'missing'; }) ||
    active.find(function (x) { return x.status === 'pending'; }) || null;
  return { done: done, total: active.length, pct: pct, current: current };
}

function phaseOf(p, stages) {
  if (p.phase) return p.phase;
  if (p.launchDate) {
    const dd = dayDiff(p.launchDate, today());
    if (dd !== null && dd > 30) return '已结项';
    return '推广中';
  }
  return '准备中';
}

/* ---------------- 监控 ---------------- */
function monitorOf(p) {
  const base = p.launchDate || p.targetDate;
  const dd = base ? dayDiff(base, today()) : null;
  let phase = null;
  if (dd !== null) {
    phase = PHASES.find(function (x) { return dd >= x.from && dd <= x.to; }) ||
      (dd < -14 ? PHASES[0] : PHASES[PHASES.length - 1]);
  }
  const plan = p.monitor;
  const metrics = [
    { key: 'units', label: '累计销量', value: null, target: num(p.targets.units), note: '需要销售报表（未接入）' },
    { key: 'acos', label: '广告 ACOS', value: null, target: null, note: '需要 SP/SB/SD 广告报表（未接入）' },
    { key: 'cvr', label: '转化率', value: null, target: null, note: '需要业务报表 Session / 订单（未接入）' },
    { key: 'rank', label: '核心词排名', value: null, target: null, note: '需要关键词排名监控（未配置）' },
    { key: 'stock', label: '可售库存', value: null, target: null, note: '需要 FBA 库存报表（未接入）' }
  ];
  return {
    base: base || '', dayOffset: dd, phase: phase,
    phases: PHASES.map(function (x) {
      return { key: x.key, name: x.name, range: x.from === x.to ? ('D' + (x.from === 0 ? '0' : x.from)) :
        ('D' + x.from + ' ~ ' + (x.to >= 9999 ? 'D30+' : 'D' + x.to)), focus: x.focus,
        active: !!(phase && phase.key === x.key), passed: dd !== null && dd > x.to };
    }),
    metrics: metrics,
    plan: plan || null,
    missingSources: [
      { name: '销售 / 业务报表', need: '累计销量、转化率、销售额' },
      { name: 'SP/SB/SD 广告报表', need: '广告花费、ACOS、搜索词表现' },
      { name: '关键词排名监控', need: '核心词自然排名与广告排名' },
      { name: 'FBA 库存报表', need: '可售库存、在途、补货点' }
    ]
  };
}

/* ---------------- 对外接口 ---------------- */
function publicProject(s, p) {
  const stages = deriveStages(s, p);
  const prog = progressOf(stages);
  const rd = readinessOf(s, p);
  return {
    id: p.id, code: p.code, name: p.name, model: p.model, sku: p.sku, brand: p.brand,
    category: p.category, site: p.site, siteName: siteName(p.site), shop: p.shop,
    targetDate: p.targetDate, launchDate: p.launchDate, owner: p.owner,
    targets: p.targets, costs: p.costs, budget: p.budget, productStatus: p.productStatus,
    offsite: p.offsite, demo: p.demo, currency: CURRENCY[p.site] || 'USD',
    phase: phaseOf(p, stages), progress: prog,
    currentStage: prog.current ? { code: prog.current.code, key: prog.current.key, name: prog.current.name,
      agent: prog.current.agent, status: prog.current.statusLabel, note: prog.current.note } : null,
    readiness: { done: rd.done, total: rd.total, pct: Math.round(rd.done / rd.total * 100) },
    link: p.link, createdAt: p.createdAt, updatedAt: p.updatedAt
  };
}

function list() {
  const s = store.load();
  const rows = arr(s.launchProjects).map(function (p) { return publicProject(s, p); });
  const stats = {
    total: rows.length,
    preparing: rows.filter(function (x) { return x.phase === '准备中'; }).length,
    promoting: rows.filter(function (x) { return x.phase === '推广中'; }).length,
    closed: rows.filter(function (x) { return x.phase === '已结项'; }).length,
    demo: rows.filter(function (x) { return x.demo; }).length
  };
  return {
    ok: true, projects: rows, stats: stats,
    stages: STAGES.map(function (x) { return { code: x.code, key: x.key, name: x.name, short: x.short,
      agent: x.agent, deliverable: x.deliverable, optional: !!x.optional, gate: !!x.gate }; }),
    parallel: PARALLEL_GROUPS,
    sites: Object.keys(SITES).map(function (k) { return { key: k, name: SITES[k] }; }),
    productStatus: PRODUCT_STATUS,
    readinessDefs: READINESS,
    hasListingProjects: arr(s.listingGenProjects).length > 0,
    hasSelectionTasks: arr(s.selectionTasks).length > 0,
    listingProjects: arr(s.listingGenProjects).slice(0, 20).map(function (x) { return { id: x.id, name: x.name, sites: x.sites, stage: x.stage }; }),
    selectionTasks: arr(s.selectionTasks).slice(0, 20).map(function (x) { return { id: x.id, name: x.name, marketplace: x.marketplace }; })
  };
}

function get(id) {
  const s = store.load();
  const p = byId(s, id);
  if (!p) return { ok: false, error: '新品项目不存在' };
  const base = publicProject(s, p);
  const ix = index(s, p);
  const stages = deriveStages(s, p);
  const rd = readinessOf(s, p, ix);
  return {
    ok: true, project: base, stages: stages, readiness: rd,
    monitor: monitorOf(p), log: arr(p.log).slice(0, 40),
    artifacts: artifactsOf(s, p, ix, stages),
    links: {
      listing: ix.lg ? { id: ix.lg.id, name: ix.lg.name, stage: ix.lg.stage } : null,
      selection: ix.sel ? { id: ix.sel.id, name: ix.sel.name, marketplace: ix.sel.marketplace } : null
    }
  };
}

/* 阶段成果（只列真实存在的产物） */
function artifactsOf(s, p, ix, stages) {
  const out = [];
  stages.forEach(function (st) {
    if (st.status !== 'done' || !st.artifact) return;
    out.push({ id: 'art_' + st.key, stage: st.key, stageCode: st.code, stageName: st.name,
      label: st.artifact.label, detail: st.artifact.detail || '', agent: st.agent,
      at: st.at || st.artifact.at || '', source: st.source });
  });
  if (ix.lg) {
    arr(ix.copies).forEach(function (c) {
      out.push({ id: 'copy_' + c.id, stage: 'listing', stageCode: '06', stageName: 'Listing 内容生产',
        label: '站点文案 · ' + String(c.site || '').toUpperCase(), detail: (c.contents && c.contents.title) || '',
        agent: 'Listing 助手', at: c.updatedAt || c.createdAt, source: 'Listing 项目「' + ix.lg.name + '」' });
    });
  }
  arr(ix.audits).forEach(function (a) {
    const sum = a.summary || {};
    out.push({ id: 'audit_' + a.id, stage: 'readiness', stageCode: '10', stageName: '上架前综合审核',
      label: 'Listing 审核报告', detail: 'P1 ' + (sum.p1 || 0) + ' · P2 ' + (sum.p2 || 0) + ' · 待人工 ' + (sum.needManual || 0),
      agent: 'Listing 助手', at: a.at, source: 'Listing 项目「' + ix.lg.name + '」' });
  });
  return out;
}

function create(p) {
  p = p || {};
  const s = store.load();
  const row = normalize(p);
  if (!row.code) {
    const n = arr(s.launchProjects).length + 1;
    row.code = (String(p.baseCode || 'NP') + '-' + String(n).padStart(3, '0'));
  }
  log(row, p.owner || '我', '创建新品项目「' + row.name + '」', 'create');
  s.launchProjects.unshift(row);
  store.save(s);
  return { ok: true, project: publicProject(s, row) };
}

function update(p) {
  const s = store.load();
  const row = byId(s, p.id);
  if (!row) return { ok: false, error: '新品项目不存在' };
  ['name', 'model', 'sku', 'brand', 'category', 'site', 'shop', 'targetDate', 'launchDate',
    'owner', 'productStatus', 'phase', 'offsite', 'monitor'].forEach(function (k) {
    if (p[k] !== undefined) row[k] = p[k];
  });
  ['targets', 'costs', 'budget'].forEach(function (k) {
    if (p[k]) row[k] = Object.assign({}, row[k] || {}, p[k]);
  });
  if (p.link) row.link = Object.assign({}, row.link || {}, p.link);
  if (p.site) row.site = String(p.site).toUpperCase();
  row.updatedAt = U.now();
  log(row, p.by || '我', p.logText || '更新项目资料', 'update');
  store.save(s);
  return { ok: true, project: publicProject(s, row) };
}

function remove(p) {
  const s = store.load();
  const i = arr(s.launchProjects).findIndex(function (x) { return x.id === p.id; });
  if (i < 0) return { ok: false, error: '新品项目不存在' };
  s.launchProjects.splice(i, 1);
  store.save(s);
  return { ok: true };
}

function stageSet(p) {
  const s = store.load();
  const row = byId(s, p.id);
  if (!row) return { ok: false, error: '新品项目不存在' };
  const key = p.key;
  if (!STAGE_MAP[key]) return { ok: false, error: '未知阶段' };
  if (!row.stages) row.stages = {};
  const status = p.status || 'done';
  if (status === 'auto') delete row.stages[key];
  else {
    row.stages[key] = { status: status, note: p.note || '', at: U.now(), by: p.by || '我',
      artifactLabel: p.artifactLabel || '' };
  }
  if (key === 'launch' && status === 'done' && !row.launchDate) row.launchDate = p.launchDate || today();
  row.updatedAt = U.now();
  log(row, p.by || '我', '阶段「' + STAGE_MAP[key].name + '」标记为 ' + (status === 'auto' ? '自动判定' : (ST[status] || ST.pending).label) +
    (p.note ? '：' + p.note : ''), 'stage');
  store.save(s);
  return get(row.id);
}

function readinessToggle(p) {
  const s = store.load();
  const row = byId(s, p.id);
  if (!row) return { ok: false, error: '新品项目不存在' };
  if (!row.readiness) row.readiness = {};
  const cur = row.readiness[p.key] || {};
  row.readiness[p.key] = { done: p.done === undefined ? !cur.done : !!p.done, note: p.note || cur.note || '', at: U.now(), by: '我' };
  row.updatedAt = U.now();
  const def = READINESS.find(function (x) { return x.key === p.key; });
  log(row, '我', '上市审核项「' + (def ? def.label : p.key) + '」' + (row.readiness[p.key].done ? '已确认' : '取消确认'), 'check');
  store.save(s);
  return get(row.id);
}

function monitorPlan(p) {
  const s = store.load();
  const row = byId(s, p.id);
  if (!row) return { ok: false, error: '新品项目不存在' };
  if (!row.launchDate) return { ok: false, error: '还没有登记上市日期，无法排监控节奏' };
  row.monitor = {
    createdAt: U.now(), base: row.launchDate,
    phases: PHASES.map(function (x) {
      const d = function (n) {
        const t = new Date(row.launchDate + 'T00:00:00Z');
        t.setUTCDate(t.getUTCDate() + n);
        return t.toISOString().slice(0, 10);
      };
      return { key: x.key, name: x.name, from: d(x.from), to: d(x.to >= 9999 ? 30 : x.to),
        focus: x.focus, status: '待启用' };
    }),
    note: '监控任务需在「自动化任务」中授权后才会每日执行；办公软件未连接时只生成记录，不会真实推送。'
  };
  row.updatedAt = U.now();
  log(row, '我', '生成上市后 30 天推广监控节奏（待启用）', 'monitor');
  store.save(s);
  return get(row.id);
}

/* 从已有 Listing 项目快速建立新品项目（复用真实产物，不重复录入） */
function fromListing(p) {
  const s = store.load();
  const lg = arr(s.listingGenProjects).find(function (x) { return x.id === p.listingProjectId; });
  if (!lg) return { ok: false, error: 'Listing 项目不存在' };
  const sites = arr(lg.sites);
  const row = normalize({
    name: p.name || lg.name, brand: lg.brand || '', site: sites[0] || 'US',
    code: p.code, productStatus: '待上市',
    link: { listingProjectId: lg.id, selectionTaskId: p.selectionTaskId || null }
  });
  log(row, '我', '从 Listing 项目「' + lg.name + '」建立新品项目，复用已确认的产品事实与文案', 'create');
  s.launchProjects.unshift(row);
  store.save(s);
  return { ok: true, project: publicProject(s, row) };
}

/* ---------------- 演示数据（明确标注，可一键清除） ---------------- */
function seedDemo() {
  const s = store.load();
  s.launchProjects = arr(s.launchProjects).filter(function (x) { return !x.demo; });
  const d = new Date();
  const plus = function (n) {
    const t = new Date(d); t.setDate(t.getDate() + n); return t.toISOString().slice(0, 10);
  };
  const demos = [
    normalize({ demo: true, code: 'MIC-001', name: 'EJoy Uni S USB 麦克风', model: 'Uni S', sku: 'MIC-001',
      brand: 'EJoy', category: '乐器/麦克风', site: 'JP', shop: 'EJoy 日本店', targetDate: plus(39), owner: '小周',
      targets: { price: 3980, units: 300, margin: 0.26 },
      costs: { purchase: 62, packaging: 4, logistics: 9 }, budget: { ads: 120000, offsite: 30000 },
      productStatus: '待上市',
      stages: { research: { status: 'done', note: '', at: U.now() }, positioning: { status: 'done', note: '', at: U.now() },
        facts: { status: 'done', note: '', at: U.now() }, keywords: { status: 'done', note: '', at: U.now() },
        listing: { status: 'running', note: '多站点文案生成中', at: U.now() } } }),
    normalize({ demo: true, code: 'MIC-002', name: 'Mini 无线领夹麦克风', model: 'Lav Mini', sku: 'MIC-002',
      brand: 'EJoy', category: '乐器/麦克风', site: 'US', shop: 'EJoy US', targetDate: plus(68), owner: '小林',
      targets: { price: 29.99, units: 600, margin: 0.31 },
      costs: { purchase: 8.5, packaging: 0.6, logistics: 1.4 }, budget: { ads: 4000, offsite: 1500 },
      productStatus: '打样中',
      stages: { research: { status: 'done', note: '', at: U.now() }, listing: { status: 'done', note: '', at: U.now() },
        readiness: { status: 'review', note: '还有 4 项上市准备未确认', at: U.now() } } }),
    normalize({ demo: true, code: 'ARM-003', name: '桌面麦克风支架', model: 'ARM-3', sku: 'ARM-003',
      brand: 'EJoy', category: '乐器配件', site: 'JP', shop: 'EJoy 日本店', targetDate: plus(-12), launchDate: plus(-12), owner: '小周',
      targets: { price: 2480, units: 200, margin: 0.34 },
      costs: { purchase: 41, packaging: 3, logistics: 7 }, budget: { ads: 60000, offsite: 0 },
      productStatus: '已量产',
      stages: { research: { status: 'done', note: '', at: U.now() }, positioning: { status: 'done', note: '', at: U.now() },
        facts: { status: 'done', note: '', at: U.now() }, keywords: { status: 'done', note: '', at: U.now() },
        listing: { status: 'done', note: '', at: U.now() }, readiness: { status: 'done', note: '', at: U.now() },
        launch: { status: 'done', note: '', at: U.now() } } })
  ];
  demos.forEach(function (r) { log(r, '演示数据', '这是演示项目，用于展示完整工作流，可一键清除', 'demo'); });
  s.launchProjects = demos.concat(arr(s.launchProjects));
  store.save(s);
  return { ok: true, count: demos.length };
}

function clearDemo() {
  const s = store.load();
  const before = arr(s.launchProjects).length;
  s.launchProjects = arr(s.launchProjects).filter(function (x) { return !x.demo; });
  store.save(s);
  return { ok: true, removed: before - s.launchProjects.length };
}

module.exports = {
  STAGES: STAGES, STAGE_MAP: STAGE_MAP, READINESS: READINESS, PHASES: PHASES, ST: ST,
  SITES: SITES, PRODUCT_STATUS: PRODUCT_STATUS, CURRENCY: CURRENCY,
  list: list, get: get, create: create, update: update, remove: remove,
  stageSet: stageSet, readinessToggle: readinessToggle, monitorPlan: monitorPlan,
  fromListing: fromListing, seedDemo: seedDemo, clearDemo: clearDemo,
  deriveStages: deriveStages, progressOf: progressOf, monitorOf: monitorOf,
  readinessOf: readinessOf, phaseOf: phaseOf, siteName: siteName
};
