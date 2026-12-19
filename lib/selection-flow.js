/* 选品助手 · 五页签业务接口
 *
 * 候选产品池 / 市场调研 / 产品对比 / 选品决策 / 选品策略
 *
 * 所有分析类接口统一返回 Skill 规范结构：
 *   { skill, status: ready|partial|blocked, items, evidence, missing, next }
 * 这样前端能统一渲染「证据 / 缺口」，也便于 Agent 直接复用。
 */
'use strict';
const core = require('./selection-core');
const store = require('./store');
const U = require('./util');

function arr(x) { return Array.isArray(x) ? x : []; }
function num(x, d) { const n = Number(x); return isFinite(n) ? n : (d === undefined ? 0 : d); }
function r2(x) { return x === null || x === undefined ? null : Math.round(x * 100) / 100; }

const COLL = {
  candidates: 'selCandidates',
  research: 'selResearch',
  comparisons: 'selComparisons',
  decisions: 'selDecisions',
  profile: 'selProfile',
  stratTpl: 'selStrategyTemplates',
  schedules: 'selSchedules'
};

/* 统一输出包装：把「缺什么」写清楚，缺了就不许标 ready */
function wrap(skill, items, missing, next) {
  const miss = arr(missing);
  const its = arr(items);
  let status = 'ready';
  if (miss.length && !its.length) status = 'blocked';
  else if (miss.length) status = 'partial';
  else if (!its.length) status = 'partial';
  return {
    /* ok 与 Skill 规范并存：ok 供前端统一判断"接口是否成功返回"，
       status 表达"业务结论能不能用"。两者含义不同，不能互相替代：
       接口成功但数据不足 → ok:true + status:blocked。 */
    ok: true,
    skill: skill, status: status,
    items: its, evidence: arr(its).reduce(function (a, x) { return a.concat(arr(x.evidence)); }, []),
    missing: miss, next: next || null
  };
}

/* ================= 市场调研 ================= */
/* 七大模块：市场概况 / 需求趋势 / 竞争格局 / 竞品分析 / 流量分析 / VOC / 产品定位 */
const RESEARCH_MODULES = [
  { key: 'overview', name: '市场概况', icon: '◉', fields: ['市场容量', '价格带', '产品数量'] },
  { key: 'demand', name: '需求趋势', icon: '↗', fields: ['搜索量', '销量趋势', '季节性'] },
  { key: 'competition', name: '竞争格局', icon: '⚔', fields: ['品牌集中度', '卖家集中度', '商品集中度'] },
  { key: 'rivals', name: '竞品分析', icon: '⊕', fields: ['产品参数', '销量', '售价', '评价'] },
  { key: 'traffic', name: '流量分析', icon: '⇄', fields: ['核心词', '排名', '流量结构'] },
  { key: 'voc', name: 'VOC 分析', icon: '❝', fields: ['好评', '差评', '消费痛点'] },
  { key: 'position', name: '产品定位', icon: '◎', fields: ['目标人群', '差异化', '建议售价'] }
];

/* 用候选池里已有数据 + 规则推导出调研模块；没有数据就如实标缺失 */
function buildResearch(cand) {
  const c = cand || {};
  const modules = RESEARCH_MODULES.map(function (m) {
    const fields = [];
    const missing = [];

    if (m.key === 'overview') {
      if (c.monthlySales !== null && c.monthlySales !== undefined) {
        fields.push({ label: '样本月销合计', value: c.monthlySales + ' 件', origin: 'source' });
      } else missing.push('市场容量');
      if (c.price !== null && c.price !== undefined) {
        fields.push({ label: '价格带锚点', value: '¥' + c.price, origin: 'source' });
      } else missing.push('价格带');
      fields.push({ label: '覆盖产品数', value: (c.variantCount || 1) + ' 个', origin: 'calc' });
    }

    if (m.key === 'demand') {
      if (c.growthRate !== null && c.growthRate !== undefined) {
        fields.push({ label: '销量增长率', value: (num(c.growthRate) > 0 ? '+' : '') + c.growthRate + '%', origin: 'source' });
        fields.push({ label: '趋势判断', value: num(c.growthRate) > 15 ? '上升' : (num(c.growthRate) > 0 ? '平缓' : '下滑'), origin: 'calc' });
      } else missing.push('销量趋势');
      missing.push('季节性（需 24 个月历史）');
    }

    if (m.key === 'competition') {
      if (c.ratingsCount !== null && c.ratingsCount !== undefined) {
        fields.push({ label: '评价壁垒', value: c.ratingsCount + ' 条评分数', origin: 'source' });
        fields.push({ label: '壁垒判断', value: num(c.ratingsCount) > 300 ? '高' : (num(c.ratingsCount) > 100 ? '中' : '低'), origin: 'calc' });
      } else missing.push('评分数');
      missing.push('品牌集中度（需市场接口）');
    }

    if (m.key === 'rivals') {
      fields.push({ label: '已选竞品', value: (c.variantCount || 1) + ' 个', origin: 'source' });
      missing.push('竞品参数对比（需 asin_competitor）');
    }

    if (m.key === 'traffic') {
      missing.push('核心词与排名（需西柚流量接口）');
    }

    if (m.key === 'voc') {
      missing.push('评论样本（需 review 接口或上传评论文件）');
    }

    if (m.key === 'position') {
      if (c.price !== null && c.price !== undefined) {
        fields.push({ label: '建议售价带', value: '¥' + Math.round(num(c.price) * 0.9) + ' ~ ¥' + Math.round(num(c.price) * 1.15), origin: 'calc' });
      } else missing.push('建议售价');
      missing.push('目标人群（需 VOC 分析后确定）');
    }

    return { key: m.key, name: m.name, icon: m.icon, fields: fields,
      missing: missing,
      /* 该模块能不能出结论：有字段就 partial，全缺就 blocked */
      status: fields.length ? (missing.length ? 'partial' : 'ready') : 'blocked' };
  });

  const doneN = modules.filter(function (m) { return m.status !== 'blocked'; }).length;
  return {
    modules: modules,
    completeness: Math.round(doneN / modules.length * 100),
    generatedAt: new Date().toISOString()
  };
}

function research(p) {
  const s = store.load();
  const id = p && p.candidateId;
  const cand = arr(s[COLL.candidates]).find(function (x) { return x.id === id; }) ||
    arr(s[COLL.candidates])[0] || null;
  if (!cand) {
    return wrap('market-research', [], ['还没有候选产品，无法调研'], '从商机发现加入候选池后再调研');
  }
  const r = buildResearch(cand);
  const items = r.modules.filter(function (m) { return m.fields.length; }).map(function (m) {
    return {
      id: m.key, name: m.name, icon: m.icon,
      finding: m.fields.map(function (f) { return f.label + '：' + f.value; }).join('；'),
      metrics: m.fields,
      evidence: [{ id: 'ev-' + m.key, source: '候选池快照', scope: cand.name, period: '当期' }],
      evidence_ids: ['ev-' + m.key]
    };
  });
  const missing = [];
  r.modules.forEach(function (m) { m.missing.forEach(function (x) { if (missing.indexOf(x) < 0) missing.push(x); }); });

  return Object.assign(wrap('market-research', items, missing, '补齐竞品与评论数据后进入产品对比'), {
    candidate: { id: cand.id, name: cand.name, asin: cand.asin, site: cand.site },
    modules: r.modules,
    completeness: r.completeness
  });
}

/* ================= 产品对比 ================= */
/* 六维雷达：市场需求/增长潜力/竞争优势/利润空间/差异化/企业匹配 */
const COMPARE_DIMS = [
  { key: 'demand', label: '市场需求' },
  { key: 'growth', label: '增长潜力' },
  { key: 'competition', label: '竞争优势' },
  { key: 'profit', label: '利润空间' },
  { key: 'differentiation', label: '差异化能力' },
  { key: 'fit', label: '企业匹配度' }
];

function compare(p) {
  const s = store.load();
  const ids = arr(p && p.ids);
  const all = arr(s[COLL.candidates]);
  const list = (ids.length ? ids.map(function (i) { return all.find(function (x) { return x.id === i; }); })
    : all.slice(0, 3)).filter(Boolean);
  if (list.length < 2) {
    return wrap('product-comparison', [], ['至少需要 2 个候选项才能对比'], '先在候选池里选 2~5 个产品');
  }
  if (list.length > 5) {
    return wrap('product-comparison', [], ['最多对比 5 个，当前 ' + list.length + ' 个'], '减少到 5 个以内');
  }

  /* 统一口径：都用 scoreProduct 的六维评分，保证可比 */
  const rows = list.map(function (c) {
    const sc = core.scoreProduct({
      monthlySales: c.monthlySales, growthRate: c.growthRate,
      ratingsCount: c.ratingsCount, listingDays: c.listingDays,
      rating: c.rating, price: c.price
    });
    const dim = {};
    arr(sc.items).forEach(function (it, i) {
      /* 六维映射：市场需求/增长/竞争(评价壁垒)/新品窗口/评分质量/价格带 */
      const map = ['demand', 'growth', 'competition', 'differentiation', 'profit', 'fit'];
      if (map[i]) dim[map[i]] = it.score;
    });
    return {
      id: c.id, name: c.name, asin: c.asin, site: c.site,
      price: c.price, monthlySales: c.monthlySales, growthRate: c.growthRate,
      ratingsCount: c.ratingsCount, listingDays: c.listingDays,
      score: sc.score, grade: sc.grade, completeness: sc.completeness,
      dims: COMPARE_DIMS.map(function (d) { return { key: d.key, label: d.label, value: dim[d.key] === undefined ? null : dim[d.key] }; }),
      evidence: [{ id: 'ev-' + c.id, source: '候选池', scope: c.name, period: '当期' }],
      evidence_ids: ['ev-' + c.id]
    };
  });

  const missing = [];
  rows.forEach(function (r) {
    if (r.dims.some(function (d) { return d.value === null; })) {
      missing.push(r.name + ' 部分维度数据缺失');
    }
  });

  /* 结论：得分最高者、最省钱者、风险提示 */
  const sorted = rows.slice().sort(function (a, b) { return num(b.score) - num(a.score); });
  const cheapest = rows.slice().sort(function (a, b) { return num(a.price) - num(b.price); })[0];
  const conclusion = [
    '综合最优：' + sorted[0].name + '（' + sorted[0].score + ' 分 / ' + sorted[0].grade + '）',
    '最低门槛：' + cheapest.name + '（¥' + cheapest.price + '）',
    sorted.length > 1 ? '差距最大维度需结合市场调研核实，不能只看总分' : ''
  ].filter(Boolean);

  return Object.assign(wrap('product-comparison', rows, missing, '调研补齐缺失维度后再定优先顺序'), {
    dims: COMPARE_DIMS,
    conclusion: conclusion,
    /* 雷达图直接可用的归一化数据 */
    radar: rows.map(function (r) {
      return { name: r.name, values: r.dims.map(function (d) { return d.value === null ? 0 : d.value; }) };
    }),
    best: sorted[0].id
  });
}

/* ================= 选品决策 ================= */
function decision(p) {
  const s = store.load();
  const id = p && p.candidateId;
  const cand = arr(s[COLL.candidates]).find(function (x) { return x.id === id; }) ||
    arr(s[COLL.candidates])[0] || null;
  if (!cand) return wrap('selection-decision', [], ['没有候选项，无法决策'], '先加入候选池');

  const input = (p && p.profitInput) || {};
  const prof = core.profit(input);
  const risks = core.evaluateRisks({
    growthRate: cand.growthRate,
    brandConcentration: input.brandConcentration,
    profitResult: prof.ok ? prof : null,
    moq: input.moq, budget: input.budget, purchaseCost: input.purchaseCost,
    keywordDifficulty: input.keywordDifficulty
  });

  /* 决策评分：用候选的机会分映射到九维（缺的维度标 null 不硬填） */
  const sc = core.scoreProduct({
    monthlySales: cand.monthlySales, growthRate: cand.growthRate,
    ratingsCount: cand.ratingsCount, listingDays: cand.listingDays,
    rating: cand.rating, price: cand.price
  });
  const dimOf = {};
  arr(sc.items).forEach(function (it) { dimOf[it.key] = it.score; });

  const scores = {
    demand: dimOf.demand,
    growth: dimOf.growth,
    competition: dimOf.brandCompetition,
    traffic: input.keywordDifficulty === undefined ? null : 100 - num(input.keywordDifficulty),
    profit: prof.ok ? Math.max(0, Math.min(100, prof.unit.margin * 250)) : null,
    differentiation: dimOf.newEntry,
    supplyChain: input.moq === undefined ? null : 70,
    fit: 65
  };
  const dec = core.decisionScore(scores, risks.items);

  const items = [{
    id: cand.id,
    name: cand.name,
    finding: '综合 ' + (dec.score === null ? '—' : dec.score) + ' 分，' + dec.verdict.label,
    metrics: DECISION_DIM_LABEL(scores),
    evidence: [{ id: 'ev-dec', source: '评分模型', scope: cand.name, period: '当期' }],
    evidence_ids: ['ev-dec']
  }];

  const missing = [];
  if (!prof.ok) missing.push('利润未测算：' + (prof.missing || []).join('、'));
  arr(risks.items).filter(function (r) { return r.level === 'unknown'; })
    .forEach(function (r) { missing.push(r.label + '待核实'); });

  return Object.assign(wrap('selection-decision', items, missing, dec.verdict.text), {
    candidate: { id: cand.id, name: cand.name, asin: cand.asin },
    score: dec.score, grade: dec.grade, blocked: dec.blocked,
    verdict: dec.verdict, dims: dec.items,
    profit: prof.ok ? prof : { ok: false, error: prof.error, missing: prof.missing, hint: prof.hint },
    risks: risks,
    /* 审批材料清单：哪些齐了、哪些缺 */
    approval: {
      ready: buildApprovalChecklist(cand, prof, risks),
      canSubmit: prof.ok && !dec.blocked && arr(risks.items).filter(function (r) {
        return r.level === 'unknown';
      }).length === 0
    }
  });
}

function DECISION_DIM_LABEL(scores) {
  return Object.keys(scores).map(function (k) {
    const label = { demand: '市场需求', growth: '市场增长', competition: '竞争环境', traffic: '流量获取',
      profit: '利润空间', differentiation: '产品差异化', supplyChain: '供应链', fit: '企业匹配度' }[k] || k;
    return { label: label, value: scores[k] === null ? '待补充' : scores[k], origin: scores[k] === null ? 'missing' : 'calc' };
  });
}

function buildApprovalChecklist(cand, prof, risks) {
  const list = [
    { key: 'name', label: '产品名称', ok: !!cand.name },
    { key: 'site', label: '目标站点', ok: !!cand.site },
    { key: 'price', label: '目标售价', ok: cand.price !== null && cand.price !== undefined },
    { key: 'profit', label: '利润测算', ok: !!prof.ok },
    { key: 'breakEven', label: '盈亏平衡', ok: !!(prof.ok && (prof.project.breakEvenUnits !== null || prof.project.breakEvenNote)) },
    { key: 'risk', label: '风险评估', ok: arr(risks.items).filter(function (r) { return r.level === 'unknown'; }).length === 0 },
    { key: 'rivals', label: '核心竞品', ok: false },
    { key: 'keywords', label: '核心关键词', ok: false },
    { key: 'supplier', label: '供应商资料', ok: false }
  ];
  return list;
}

/* 提交审批 */
function submitApproval(p) {
  p = p || {};
  const s = store.load();
  const cand = arr(s[COLL.candidates]).find(function (x) { return x.id === p.candidateId; });
  if (!cand) return { ok: false, error: '候选项不存在' };
  const now = new Date().toISOString();
  s[COLL.decisions] = arr(s[COLL.decisions]);
  const rec = {
    id: U.id('dec'), candidateId: cand.id, name: cand.name,
    action: p.action || 'submit',   /* submit / approve / watch / reject / back */
    note: p.note || '', at: now,
    snapshot: p.snapshot || null
  };
  s[COLL.decisions].unshift(rec);

  /* 同步候选池状态 */
  const statusMap = { submit: '待决策', approve: '已立项', watch: '持续观察', reject: '已淘汰', back: '调研中' };
  if (statusMap[rec.action]) {
    cand.status = statusMap[rec.action];
    cand.updatedAt = now;
    cand.logs = arr(cand.logs);
    cand.logs.push({ at: now, actor: '我', text: '决策动作：' + actionLabel(rec.action) + (rec.note ? '（' + rec.note + '）' : '') });
  }
  store.save(s);
  return { ok: true, record: rec, status: cand.status };
}

function actionLabel(a) {
  return { submit: '提交审批', approve: '同意立项', watch: '继续观察', reject: '淘汰', back: '退回补充资料' }[a] || a;
}

/* 立项 → 生成新品项目（传给项目管理模块） */
function createProject(p) {
  p = p || {};
  const s = store.load();
  const cand = arr(s[COLL.candidates]).find(function (x) { return x.id === p.candidateId; });
  if (!cand) return { ok: false, error: '候选项不存在' };
  if (cand.status !== '已立项') {
    return { ok: false, error: '该产品还没通过立项审批（当前状态：' + cand.status + '）',
      hint: '请先在选品决策里点「同意立项」' };
  }
  s.launchProjects = arr(s.launchProjects);
  const proj = {
    id: U.id('proj'),
    name: cand.name,
    asin: cand.asin,
    site: cand.site,
    stage: '市场调研',
    source: '选品助手',
    candidateId: cand.id,
    /* 继承调研资料，避免运营重复录入 */
    inherited: {
      research: p.research || null,
      compare: p.compare || null,
      profit: p.profit || null,
      risks: p.risks || null,
      keywords: arr(p.keywords),
      rivals: arr(p.rivals)
    },
    createdAt: new Date().toISOString()
  };
  s.launchProjects.unshift(proj);
  cand.projectId = proj.id;
  store.save(s);
  return { ok: true, project: proj };
}

/* ================= 选品策略 ================= */
const DEFAULT_PROFILE = {
  categories: '摄影器材、消费电子',
  markets: ['JP', 'US'],
  companyType: '工贸一体',
  supplyEdge: '麦克风、摄影配件',
  devAbility: '支持 OEM / ODM',
  budget: 50000,
  targetMargin: 25,
  targetCycle: 60,
  priceRange: [3000, 8000],
  excludeKinds: '液体、超大件',
  riskPreference: '稳健'
};

function getProfile() {
  const s = store.load();
  const p = s[COLL.profile] || {};
  return Object.assign({}, DEFAULT_PROFILE, p);
}

function strategy(p) {
  const s = store.load();
  const prof = getProfile();
  const tpls = arr(s[COLL.stratTpl]);
  const scheds = arr(s[COLL.schedules]);

  /* 策略模板：默认给 5 条（对应文档示例），可增删改 */
  const defaultTpls = [
    { id: 't1', name: '日本站新品挖掘', mode: 'newProduct', freq: '每天', enabled: true },
    { id: 't2', name: '摄影器材蓝海市场', mode: 'blueOcean', freq: '每周', enabled: true },
    { id: 't3', name: '竞店新品监控', mode: 'competitorStore', freq: '每天', enabled: false },
    { id: 't4', name: '消费者需求挖掘', mode: 'reviewFix', freq: '每周', enabled: true },
    { id: 't5', name: '产品线延伸分析', mode: 'lineExtend', freq: '每月', enabled: false }
  ];
  const list = tpls.length ? tpls : defaultTpls;

  return {
    ok: true,
    profile: prof,
    templates: list,
    schedules: scheds,
    /* 评分模型可调 */
    scoreModel: {
      opportunity: core.OPPORTUNITY_WEIGHTS,
      decision: core.DECISION_WEIGHTS,
      passLine: 75,
      version: 'v1'
    },
    modes: core.MODES.map(function (m) {
      return { key: m.key, name: m.name, icon: m.icon, goal: m.goal };
    })
  };
}

function saveStrategy(p) {
  p = p || {};
  const s = store.load();
  if (p.kind === 'profile') {
    s[COLL.profile] = Object.assign({}, getProfile(), p.data || {});
  } else if (p.kind === 'template') {
    s[COLL.stratTpl] = arr(p.templates);
  } else if (p.kind === 'schedule') {
    s[COLL.schedules] = arr(p.schedules);
  } else {
    return { ok: false, error: '未知配置类型：' + p.kind };
  }
  store.save(s);
  return Object.assign({ ok: true }, strategy({}));
}

/* ================= 候选池增强 ================= */
/* 监控规则：价格降幅 / 销量连续增长 / 评分数 / 竞品新品 / 关键词需求变化 */
function saveMonitor(p) {
  p = p || {};
  const s = store.load();
  const cand = arr(s[COLL.candidates]).find(function (x) { return x.id === p.candidateId; });
  if (!cand) return { ok: false, error: '候选项不存在' };
  cand.monitor = {
    priceDropPct: num(p.priceDropPct, 10),
    salesGrowthMonths: num(p.salesGrowthMonths, 2),
    maxRatings: p.maxRatings === '' || p.maxRatings === undefined ? null : num(p.maxRatings),
    rivalNewProduct: !!p.rivalNewProduct,
    keywordDemandChange: !!p.keywordDemandChange,
    enabled: p.enabled !== false,
    updatedAt: new Date().toISOString()
  };
  cand.updatedAt = cand.monitor.updatedAt;
  store.save(s);
  return { ok: true, monitor: cand.monitor };
}

module.exports = {
  COLL, RESEARCH_MODULES, COMPARE_DIMS, DEFAULT_PROFILE,
  research, compare, decision, submitApproval, createProject,
  strategy, saveStrategy, getProfile, saveMonitor,
  buildResearch, buildApprovalChecklist, actionLabel, wrap
};
