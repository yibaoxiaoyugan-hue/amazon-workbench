/* 选品评分卡（阶段五）
 *
 * 设计原则（继承 selection-rules 的供应商评分范式）：
 *  1) 每个维度都从真实字段确定性计算，不让模型"感觉"给分；
 *  2) 缺关键字段 → 该维度标「数据不足」，整个综合分标「不完整」，绝不补齐假数据；
 *  3) 权重公开可见、可调整；扣分/加分都写清依据，用户能看懂为什么是这个分；
 *  4) 综合分只是参考，最终必须给「是否建议继续调研」的判断与下一步动作。
 *
 * 9 个维度（对应需求文档 F 节）：
 *   市场需求 / 竞争强度 / 利润空间 / 产品差异化 / 供应链可行性 /
 *   合规风险 / 运营难度 / 资金占用 / 季节性风险
 */
'use strict';

const DEFAULT_WEIGHTS = {
  demand: 0.18,          /* 市场需求 */
  competition: 0.18,     /* 竞争强度（分高=竞争没那么激烈） */
  profit: 0.20,          /* 利润空间 */
  differentiation: 0.12, /* 产品差异化 */
  supply: 0.10,          /* 供应链可行性 */
  compliance: 0.08,      /* 合规风险（分高=风险低） */
  operation: 0.06,       /* 运营难度（分高=难度低） */
  capital: 0.05,         /* 资金占用（分高=占用少） */
  seasonality: 0.03      /* 季节性风险（分高=波动小） */
};

const DIM_NAMES = {
  demand: '市场需求', competition: '竞争强度', profit: '利润空间',
  differentiation: '产品差异化', supply: '供应链可行性', compliance: '合规风险',
  operation: '运营难度', capital: '资金占用', seasonality: '季节性风险'
};

function num(x) {
  if (x === null || x === undefined || x === '' || isNaN(Number(x))) return null;
  return Number(x);
}
function clamp01(x) { return Math.max(0, Math.min(1, x)); }
/* 把数值映射到 0-1；超过范围截断。dir=-1 表示越小越好 */
function band(v, good, bad) {
  const n = num(v);
  if (n === null) return null;
  if (good === bad) return n === good ? 1 : 0;
  return clamp01((n - bad) / (good - bad));
}

/* 各维度评分器：返回 { score(0-1|null), why, missing } */
const SCORERS = {
  /* 市场需求：月销越高越好；类目搜索热度作为加分 */
  demand: function (p) {
    const sales = num(p.monthlySales);
    if (sales === null) return { score: null, missing: '月销量' };
    /* 月销 3000+ 视为满需求；300 以下接近 0 */
    let sc = band(sales, 3000, 300);
    const why = ['月销 ' + sales];
    if (num(p.monthlyRevenue) !== null) why.push('月销额 $' + Math.round(num(p.monthlyRevenue)));
    if (num(p.searchVolume) !== null) {
      const sv = band(num(p.searchVolume), 50000, 2000);
      sc = sc * 0.75 + sv * 0.25;
      why.push('主词搜索量 ' + num(p.searchVolume));
    }
    return { score: sc, why: why.join(' · ') };
  },

  /* 竞争强度：分高 = 竞争较缓和。看评论数、头部集中度、星级分布 */
  competition: function (p) {
    const reviews = num(p.reviews !== undefined ? p.reviews : p.reviewCount);
    if (reviews === null) return { score: null, missing: '竞品评论数' };
    /* 评论数越少越容易切入：<100 满分，>3000 接近 0 */
    let sc = band(reviews, 100, 3000);
    const why = ['头部评论数 ' + reviews];
    if (num(p.topBrandShare) !== null) {
      const share = num(p.topBrandShare);
      const b = band(share, 0.35, 0.85);   /* 头部占比越低越好 */
      sc = sc * 0.7 + b * 0.3;
      why.push('头部品牌占比 ' + Math.round(share * 100) + '%');
    }
    return { score: sc, why: why.join(' · ') };
  },

  /* 利润空间：直接用确定性利润测算的毛利率 */
  profit: function (p) {
    const margin = num(p.margin !== undefined ? p.margin : p.grossMargin);
    if (margin === null) return { score: null, missing: '毛利率（需先做利润测算）' };
    /* 毛利率 >=45% 满分，<=10% 接近 0 */
    const sc = band(margin, 0.45, 0.10);
    return { score: sc, why: '毛利率 ' + Math.round(margin * 100) + '%' };
  },

  /* 差异化：有明确差异点加分；差异点越多分越高 */
  differentiation: function (p) {
    const pts = Array.isArray(p.diffPoints) ? p.diffPoints.filter(function (x) { return String(x || '').trim(); }) : [];
    const pain = Array.isArray(p.painPoints) ? p.painPoints.filter(function (x) { return String(x || '').trim(); }) : [];
    if (!pts.length && !pain.length) return { score: null, missing: '差异化点或差评痛点' };
    /* 每个差异点 0.35，最多 3 个到满；差评痛点每个补 0.15 */
    const sc = clamp01(pts.length * 0.35 + pain.length * 0.15);
    const why = [];
    if (pts.length) why.push('差异点 ' + pts.length + ' 个');
    if (pain.length) why.push('可切入痛点 ' + pain.length + ' 个');
    return { score: sc, why: why.join(' · ') };
  },

  /* 供应链可行性：交期、MOQ、是否可定制 */
  supply: function (p) {
    const moq = num(p.moq);
    const lead = num(p.leadDays !== undefined ? p.leadDays : p.shipDays);
    if (moq === null && lead === null) return { score: null, missing: 'MOQ 或交期' };
    const parts = [];
    if (moq !== null) parts.push(band(moq, 100, 3000));       /* MOQ 越小越好 */
    if (lead !== null) parts.push(band(lead, 15, 60));        /* 交期越短越好 */
    const sc = parts.reduce(function (a, b) { return a + b; }, 0) / parts.length;
    const why = [];
    if (moq !== null) why.push('MOQ ' + moq);
    if (lead !== null) why.push('交期 ' + lead + ' 天');
    if (p.customizable) why.push('可定制');
    return { score: sc, why: why.join(' · ') };
  },

  /* 合规风险：分高 = 风险低。看是否受限类目、是否有认证 */
  compliance: function (p) {
    const flags = Array.isArray(p.complianceFlags) ? p.complianceFlags.filter(function (x) { return String(x || '').trim(); }) : [];
    const restricted = p.restricted === true;
    if (!p.complianceChecked && !flags.length && p.restricted === undefined) {
      return { score: null, missing: '合规检查结果' };
    }
    /* 受限直接 0；每个待办认证扣 0.25 */
    let sc = 1 - flags.length * 0.25;
    if (restricted) sc = 0;
    sc = clamp01(sc);
    const why = restricted ? '属于受限类目（合规分 0）'
      : (flags.length ? '待办合规项 ' + flags.length + ' 个，已扣 ' + (flags.length * 25) + ' 分'
        : '合规项 0 个待办');
    return { score: sc, why: why };
  },

  /* 运营难度：分高 = 好运营。看是否需复杂售后、是否易碎/带电/大件 */
  operation: function (p) {
    const hard = [];
    if (p.fragile) hard.push('易碎');
    if (p.battery) hard.push('带电');
    if (p.oversize) hard.push('大件');
    if (p.needsInstall) hard.push('需安装');
    const known = p.fragile !== undefined || p.battery !== undefined ||
      p.oversize !== undefined || p.needsInstall !== undefined;
    if (!known) return { score: null, missing: '产品属性（易碎/带电/大件等）' };
    const sc = clamp01(1 - hard.length * 0.25);
    return { score: sc, why: hard.length ? ('运营难点 ' + hard.length + ' 项：' + hard.join('、')) : '运营难点 0 项' };
  },

  /* 资金占用：分高 = 占用少。看首批备货金额 */
  capital: function (p) {
    const amt = num(p.firstBatchCost !== undefined ? p.firstBatchCost : p.budget);
    if (amt === null) return { score: null, missing: '首批备货金额' };
    /* 1 万以内满分，20 万以上接近 0 */
    const sc = band(amt, 10000, 200000);
    return { score: sc, why: '首批备货约 ¥' + Math.round(amt) };
  },

  /* 季节性：分高 = 波动小。有明确旺季且旺季短则扣分 */
  seasonality: function (p) {
    const spike = num(p.peakMonths !== undefined ? p.peakMonths : (Array.isArray(p.peakMonths) ? p.peakMonths.length : null));
    if (spike === null) {
      if (p.seasonal === false) return { score: 1, why: '旺季 12 个月（无季节性）' };
      return { score: null, missing: '季节性判断' };
    }
    /* 旺季月份数 >= 8 视为全年稳定；<=2 视为强季节品 */
    const sc = band(spike, 8, 2);
    return { score: sc, why: '旺季约 ' + spike + ' 个月' };
  }
};

/* 评分等级 */
function gradeOf(score) {
  if (score === null) return { grade: '数据不足', tone: 'gray' };
  if (score >= 0.75) return { grade: '推荐开发', tone: 'green' };
  if (score >= 0.60) return { grade: '值得调研', tone: 'blue' };
  if (score >= 0.45) return { grade: '谨慎评估', tone: 'orange' };
  return { grade: '不建议', tone: 'red' };
}

/* 主入口：给一个候选产品打分 */
function scoreProduct(product, weights) {
  const p = product || {};
  const w = Object.assign({}, DEFAULT_WEIGHTS, weights || {});
  const dims = [];
  let gotW = 0;
  let sum = 0;
  const missing = [];

  Object.keys(DEFAULT_WEIGHTS).forEach(function (k) {
    const fn = SCORERS[k];
    const r = fn ? fn(p) : { score: null, missing: '未定义' };
    const weight = w[k];
    const item = {
      key: k, name: DIM_NAMES[k], weight: weight,
      score: r.score === null || r.score === undefined ? null : Math.round(r.score * 100),
      why: r.why || '', missing: r.missing || null
    };
    if (item.score === null) {
      missing.push(DIM_NAMES[k] + '（缺 ' + (r.missing || '数据') + '）');
    } else {
      sum += r.score * weight;
      gotW += weight;
    }
    dims.push(item);
  });

  /* 关键原则：不把缺数据的维度当 0 分算，而是标注「不完整」。
     但覆盖率太低（<60% 权重）时不允许给出综合分，避免误判。 */
  const coverage = gotW;
  const total = coverage > 0 ? sum / coverage : null;
  const complete = missing.length === 0;
  const usable = coverage >= 0.6;

  const g = complete ? gradeOf(total) : (usable ? gradeOf(total) : { grade: '数据不足', tone: 'gray' });

  return {
    ok: true,
    name: p.name || p.asin || '未命名产品',
    asin: p.asin || null,
    site: p.site || null,
    total: total === null || !usable ? null : Math.round(total * 100),
    coverage: Math.round(coverage * 100),
    complete: complete,
    usable: usable,
    grade: g.grade,
    tone: g.tone,
    dims: dims,
    missing: missing,
    /* 下一步建议：按缺失项给出该补什么 */
    nextSteps: buildNextSteps(dims, missing, total, usable),
    weights: w
  };
}

function buildNextSteps(dims, missing, total, usable) {
  const steps = [];
  if (missing.length) {
    steps.push('补齐数据后再评估：' + missing.slice(0, 4).join('；') + (missing.length > 4 ? ' 等' : ''));
  }
  if (!usable) {
    steps.push('数据覆盖不足 60%，暂不给综合建议——先导入类目/产品报表或做一次利润测算');
    return steps;
  }
  const low = dims.filter(function (d) { return d.score !== null && d.score < 45; })
    .sort(function (a, b) { return a.score - b.score; });
  if (low.length) {
    steps.push('明显短板：' + low.slice(0, 3).map(function (d) { return d.name + ' ' + d.score + ' 分'; }).join('、'));
  }
  if (total >= 0.60) {
    steps.push('建议继续调研：先找 2–3 家供应商报价，验证成本与交期');
  } else if (total >= 0.45) {
    steps.push('先做小范围验证：补差评分析、确认差异化是否站得住');
  } else {
    steps.push('建议换方向：当前市场或利润不足以支撑投入');
  }
  return steps;
}

/* 批量评估：给候选产品池排序（数据不足的排最后，不冒充高分） */
function scoreList(list, weights) {
  const rows = (Array.isArray(list) ? list : []).map(function (p) {
    const r = scoreProduct(p, weights);
    return Object.assign({}, p, { card: r });
  });
  rows.sort(function (a, b) {
    const av = a.card.total === null ? -1 : a.card.total;
    const bv = b.card.total === null ? -1 : b.card.total;
    return bv - av;
  });
  return { ok: true, rows: rows, weights: Object.assign({}, DEFAULT_WEIGHTS, weights || {}) };
}

module.exports = { DEFAULT_WEIGHTS, DIM_NAMES, scoreProduct, scoreList, gradeOf, SCORERS };
