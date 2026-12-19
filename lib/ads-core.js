/* 广告优化师 · 数据层与指标引擎
 *
 * 用户文档第二步明确要求：
 *   「不要每次都把几万条广告数据直接发给大模型分析…先 SQL/Python 算指标，
 *     规则引擎筛出异常对象，再把几十个重点对象交给 Agent 深入分析」
 * 所以这里的定位是：**确定性计算 + 规则判定**，不涉及任何 AI 推断。
 *
 * 指标口径严格按文档「基础指标计算规则」：
 *   CTR = 点击 ÷ 曝光｜CPC = 花费 ÷ 点击｜CVR = 订单 ÷ 点击
 *   ACOS = 花费 ÷ 广告销售额｜TACOS = 花费 ÷ 总销售额
 *   CPA = 花费 ÷ 订单｜ROAS = 广告销售额 ÷ 花费
 *   目标 CPA = 客单价 × 目标 ACOS｜目标 CPC = 目标 CPA × CVR
 *   分母为零显示"无转化/数据不足"，**不做 0 除也不填 0**
 */
'use strict';

function num(x, d) {
  if (x === null || x === undefined || x === '') return d === undefined ? null : d;
  const n = Number(String(x).replace(/[¥$,\s%]/g, ''));
  return isFinite(n) ? n : (d === undefined ? null : d);
}
function r2(x) { return x === null || x === undefined ? null : Math.round(x * 100) / 100; }
function r4(x) { return x === null || x === undefined ? null : Math.round(x * 10000) / 10000; }
function pct(x) { return x === null || x === undefined ? null : Math.round(x * 1000) / 10; }  /* 存小数，显示成 % */
function arr(x) { return Array.isArray(x) ? x : []; }

/* ================= 指标计算 =================
 * 全部返回 { value, note }，note 说明为什么算不出来。
 * 汇总指标必须用汇总后的分子分母重算，不能平均各行的比率（文档明确要求）。
 */
function metrics(row) {
  const imp = num(row.impressions);
  const click = num(row.clicks);
  const spend = num(row.spend);
  const sales = num(row.sales, 0);
  const orders = num(row.orders, 0);

  const safe = function (a, b, zeroNote) {
    if (a === null || b === null) return { value: null, note: '数据不足' };
    if (b === 0) return { value: null, note: zeroNote || '分母为 0' };
    return { value: a / b, note: null };
  };

  const ctr = safe(click, imp, '无曝光');
  const cpc = safe(spend, click, '无点击');
  const cvr = safe(orders, click, '无点击');
  const acos = safe(spend, sales, '无广告销售额');
  const cpa = safe(spend, orders, '无订单');
  const roas = safe(sales, spend, '无花费');

  return {
    impressions: imp,
    clicks: click,
    spend: r2(spend),
    sales: r2(sales),
    orders: orders,
    ctr: { value: r4(ctr.value), pct: ctr.value === null ? null : pct(ctr.value), note: ctr.note },
    cpc: { value: r2(cpc.value), note: cpc.note },
    cvr: { value: r4(cvr.value), pct: cvr.value === null ? null : pct(cvr.value), note: cvr.note },
    acos: { value: r4(acos.value), pct: acos.value === null ? null : pct(acos.value), note: acos.note },
    cpa: { value: r2(cpa.value), note: cpa.note },
    roas: { value: r2(roas.value), note: roas.note }
  };
}

/* 汇总一批行：先加总分子分母，再算比率 */
function aggregate(rows) {
  const acc = { impressions: 0, clicks: 0, spend: 0, sales: 0, orders: 0 };
  arr(rows).forEach(function (r) {
    acc.impressions += num(r.impressions, 0);
    acc.clicks += num(r.clicks, 0);
    acc.spend += num(r.spend, 0);
    acc.sales += num(r.sales, 0);
    acc.orders += num(r.orders, 0);
  });
  return metrics(acc);
}

/* 环比：需要同口径的两期数据 */
function compare(cur, prev) {
  const out = {};
  const keys = ['impressions', 'clicks', 'spend', 'sales', 'orders'];
  keys.forEach(function (k) {
    const a = num(cur[k]), b = num(prev[k]);
    out[k] = {
      cur: a, prev: b,
      change: (a === null || b === null || b === 0) ? null : r4((a - b) / b),
      changePct: (a === null || b === null || b === 0) ? null : pct((a - b) / b),
      /* 上期为 0 时不能算增长率，要说清楚是"新增" */
      note: (b === 0 && a > 0) ? '上期无数据，本期为新增' : null
    };
  });
  ['ctr', 'cpc', 'cvr', 'acos', 'cpa', 'roas'].forEach(function (k) {
    const a = cur[k] && cur[k].value, b = prev[k] && prev[k].value;
    out[k] = {
      cur: a, prev: b,
      change: (a === null || b === null || b === 0) ? null : r4((a - b) / b),
      changePct: (a === null || b === null || b === 0) ? null : pct((a - b) / b),
      note: (a === null || b === null) ? '两期数据不全，无法比较' : null
    };
  });
  return out;
}

/* 目标值反推（文档「竞价与位置」部分的公式） */
function targetBid(p) {
  const price = num(p.price);          /* 客单价 */
  const cvr = num(p.cvr);              /* 小数，如 0.08 */
  const targetAcos = num(p.targetAcos); /* 小数，如 0.30 */
  const curCpc = num(p.currentCpc);
  if (price === null || cvr === null || targetAcos === null) {
    return { ok: false, error: '缺少客单价 / 转化率 / 目标 ACOS，无法反推',
      missing: [!price && '客单价', cvr === null && '转化率', targetAcos === null && '目标ACOS'].filter(Boolean) };
  }
  const targetCpa = price * targetAcos;
  const targetCpc = targetCpa * cvr;
  return {
    ok: true,
    targetCpa: r2(targetCpa),
    targetCpc: r2(targetCpc),
    currentCpc: r2(curCpc),
    gap: curCpc === null ? null : r2(curCpc - targetCpc),
    gapPct: curCpc === null || targetCpc === 0 ? null : pct((curCpc - targetCpc) / targetCpc),
    formula: '目标CPA = 客单价 × 目标ACOS；目标CPC = 目标CPA × 转化率',
    /* 文档要求每条建议明确调整前后、依据、风险 */
    suggestion: curCpc === null ? null : (curCpc > targetCpc
      ? '当前 CPC 高于理论值，可考虑下调竞价至 ¥' + r2(targetCpc)
      : '当前 CPC 低于理论值，仍有加价空间')
  };
}

/* ================= 诊断规则库 =================
 * 文档「初始诊断规则库」14 条，这里先实现能靠报表算出来的核心规则。
 * 每条规则都带：触发条件、优先级、需要什么数据、缺数据时怎么办。
 */
const RULES = [
  {
    id: 'AD001', name: '广告销售额环比下降', priority: 'P0', scope: 'asin',
    cond: function (c) { return c.sales && c.sales.changePct !== null && c.sales.changePct <= -20; },
    detail: function (c) { return '广告销售额环比下降 ' + Math.abs(c.sales.changePct) + '%'; },
    need: ['sales'],
    next: 'asin-diagnosis'
  },
  {
    id: 'AD002', name: '花费上涨但销售下降', priority: 'P0', scope: 'asin',
    cond: function (c) {
      return c.spend && c.sales && c.spend.changePct !== null && c.sales.changePct !== null &&
        c.spend.changePct >= 20 && c.sales.changePct < 0;
    },
    detail: function (c) { return '花费 +' + c.spend.changePct + '%，销售 ' + c.sales.changePct + '%'; },
    need: ['spend', 'sales'],
    next: 'asin-diagnosis'
  },
  {
    id: 'AD003', name: 'ACOS 超出目标', priority: 'P0', scope: 'asin',
    /* 这条规则必须知道目标 ACOS，所以只用 condWithTarget */

    condWithTarget: function (c, targetAcos) {
      const cur = c.acos && c.acos.cur;
      if (cur === null || cur === undefined || !targetAcos) return false;
      return cur > targetAcos * 1.3;
    },
    detail: function (c, extra) {
      /* 注意：这里收到的是 opts 对象，不是裸的 targetAcos。
         之前按位置参数写，导致文案出现"超过目标 NaN 的 30%"。 */
      const ta = extra && extra.targetAcos;
      return 'ACOS ' + pct(c.acos.cur) + '%' + (ta ? '，目标是 ' + pct(ta) + '%（超出 ' +
        Math.round((c.acos.cur / ta - 1) * 100) + '%）' : '');
    },
    need: ['acos', '目标ACOS'],
    next: 'cost-diagnosis'
  },
  {
    id: 'AD004', name: 'CPC 上涨', priority: 'P1', scope: 'asin',
    cond: function (c) { return c.cpc && c.cpc.changePct !== null && c.cpc.changePct >= 15; },
    detail: function (c) { return 'CPC 上涨 ' + c.cpc.changePct + '%'; },
    need: ['cpc'],
    next: 'bid-optimization'
  },
  {
    id: 'AD005', name: 'CVR 下降', priority: 'P1', scope: 'asin',
    cond: function (c) { return c.cvr && c.cvr.changePct !== null && c.cvr.changePct <= -20; },
    detail: function (c) { return '转化率下降 ' + Math.abs(c.cvr.changePct) + '%'; },
    need: ['cvr'],
    next: 'conversion-diagnosis'
  },
  {
    id: 'AD006', name: 'CTR 下降', priority: 'P1', scope: 'asin',
    cond: function (c) { return c.ctr && c.ctr.changePct !== null && c.ctr.changePct <= -20; },
    detail: function (c) { return '点击率下降 ' + Math.abs(c.ctr.changePct) + '%'; },
    need: ['ctr'],
    next: 'conversion-diagnosis'
  },
  {
    id: 'AD007', name: '曝光下降', priority: 'P1', scope: 'asin',
    cond: function (c) { return c.impressions && c.impressions.changePct !== null && c.impressions.changePct <= -30; },
    detail: function (c) { return '曝光下降 ' + Math.abs(c.impressions.changePct) + '%'; },
    need: ['impressions'],
    next: 'traffic-diagnosis'
  },
  {
    id: 'AD008', name: '零订单高花费', priority: 'P0', scope: 'targeting',
    cond: function (c, extra) {
      const m = extra && extra.metrics;
      if (!m) return false;
      const targetCpa = extra.targetCpa;
      if (!targetCpa) return false;
      return m.spend > targetCpa * 1.5 && m.orders === 0;
    },
    detail: function (c, extra) {
      return '花费 ¥' + (extra.metrics.spend) + ' 但零订单（超过目标 CPA 的 1.5 倍）';
    },
    need: ['spend', 'orders', '目标CPA'],
    next: 'search-term-optimization'
  },
  {
    id: 'AD009', name: 'ACOS 优但预算耗尽', priority: 'P2', scope: 'campaign',
    cond: function (c, extra) {
      const m = extra && extra.metrics;
      if (!m || !extra.targetAcos) return false;
      return m.acos.value !== null && m.acos.value < extra.targetAcos && extra.budgetExhausted;
    },
    detail: function (c, extra) {
      return 'ACOS ' + pct(extra.metrics.acos.value) + '% 优于目标，但预算经常提前耗尽，有扩量空间';
    },
    need: ['acos', '预算消耗', '目标ACOS'],
    next: 'budget-optimization'
  },
  {
    id: 'AD010', name: '销售增长且 ACOS 下降', priority: 'P3', scope: 'asin',
    cond: function (c) {
      return c.sales && c.acos && c.sales.changePct !== null && c.sales.changePct >= 20 &&
        c.acos.changePct !== null && c.acos.changePct < 0;
    },
    detail: function (c) { return '销售 +' + c.sales.changePct + '%，ACOS ' + c.acos.changePct + '%'; },
    need: ['sales', 'acos'],
    next: 'ads-performance-review'
  }
];

/* 运行规则：只返回命中的，附带证据 */
function runRules(comp, opts) {
  const o = opts || {};
  const hits = [];
  const skipped = [];
  RULES.forEach(function (r) {
    /* 有目标值依赖的规则单独判断 */
    let hit = false;
    if (r.condWithTarget) {
      if (o.targetAcos === undefined || o.targetAcos === null) {
        skipped.push({ id: r.id, name: r.name, reason: '缺少目标 ACOS，无法判断' });
        return;
      }
      hit = r.condWithTarget(comp, o.targetAcos);
    } else {
      hit = r.cond(comp, o);
    }
    if (hit) {
      hits.push({
        id: r.id, name: r.name, priority: r.priority, scope: r.scope,
        detail: r.detail(comp, o), next: r.next,
        /* 证据：让运营能核对，不是黑箱结论 */
        evidence: buildEvidence(r, comp, o)
      });
    }
  });
  return { hits: hits, skipped: skipped,
    note: skipped.length ? ('有 ' + skipped.length + ' 条规则因缺目标值未参与判断') : null };
}

function buildEvidence(rule, comp, opts) {
  const ev = [];
  ['impressions', 'clicks', 'spend', 'sales', 'orders'].forEach(function (k) {
    if (comp[k] && comp[k].changePct !== null && comp[k].changePct !== undefined) {
      ev.push(k + '：' + comp[k].prev + ' → ' + comp[k].cur + '（' + comp[k].changePct + '%）');
    }
  });
  ['ctr', 'cpc', 'cvr', 'acos'].forEach(function (k) {
    if (comp[k] && comp[k].changePct !== null && comp[k].changePct !== undefined) {
      ev.push(k + '：' + pct(comp[k].prev) + '% → ' + pct(comp[k].cur) + '%');
    }
  });
  if (opts.targetAcos) ev.push('目标 ACOS：' + pct(opts.targetAcos) + '%');
  return ev;
}

/* ================= 搜索词分类（关键词诊断用） ================= */
/* 文档「Agent 自动分类」八类，这里按确定性规则分，AI 只负责解释 */
function classifySearchTerm(m, opts) {
  const o = opts || {};
  const targetAcos = o.targetAcos || 0.3;
  const minClicks = o.minClicks || 10;

  if (m.clicks < minClicks) {
    return { key: 'lowData', label: '数据不足词', action: '持续观察',
      reason: '点击 ' + m.clicks + ' 次，样本不足以判断（建议 ≥' + minClicks + '）' };
  }
  if (m.orders === 0) {
    if (m.spend > (o.targetCpa || 1000)) {
      return { key: 'waste', label: '高花费未出单词', action: '排查搜索意图，考虑否定',
        reason: '花费 ¥' + m.spend + ' 零订单' };
    }
    return { key: 'noOrder', label: '未出单词', action: '继续观察', reason: '花费较小，暂不处理' };
  }
  if (m.acos.value !== null && m.acos.value < targetAcos * 0.7) {
    return { key: 'star', label: '高转化低成本词', action: '考虑扩大投入（提价/扩词）',
      reason: 'ACOS ' + pct(m.acos.value) + '%，明显优于目标 ' + pct(targetAcos) + '%' };
  }
  if (m.acos.value !== null && m.acos.value > targetAcos * 1.5) {
    return { key: 'highAcos', label: '高 ACOS 核心词', action: '结合排名目标判断是否降竞价',
      reason: 'ACOS ' + pct(m.acos.value) + '%，远高于目标' };
  }
  if (o.isCore) {
    return { key: 'core', label: '核心关键词', action: '保护性投放，不轻易降价',
      reason: '核心词，优先保证排名与曝光' };
  }
  return { key: 'normal', label: '表现正常', action: '维持现状', reason: '各指标在合理区间' };
}

/* ================= 预算重分配建议 =================
 * 文档「预算与结构」：总预算不变的前提下按效率重分。
 * 只给建议，不直接改；每条都说明为什么。
 */
function reallocateBudget(campaigns, totalBudget) {
  const list = arr(campaigns).map(function (c) {
    const m = metrics(c);
    return Object.assign({ id: c.id, name: c.name, budget: num(c.budget, 0), metrics: m });
  });
  if (!list.length) return { ok: false, error: '没有广告活动数据' };

  const total = totalBudget || list.reduce(function (a, x) { return a + x.budget; }, 0);
  if (!total) return { ok: false, error: '总预算为 0，无法分配' };

  /* 效率分：ACOS 越低、ROAS 越高，越值得加预算；零销售直接降 */
  const scored = list.map(function (c) {
    const acos = c.metrics.acos.value;
    const roas = c.metrics.roas.value;
    let score = 0;
    if (c.metrics.orders === 0 && c.metrics.spend > 0) score = -1;          /* 纯烧钱 */
    else if (acos === null) score = 0.2;                                     /* 数据不足，谨慎 */
    else if (acos < 0.2) score = 1.0;
    else if (acos < 0.3) score = 0.8;
    else if (acos < 0.4) score = 0.5;
    else if (acos < 0.6) score = 0.25;
    else score = 0.1;
    return Object.assign({}, c, { score: score, acos: acos, roas: roas });
  });

  const sumScore = scored.reduce(function (a, x) { return a + Math.max(0, x.score); }, 0);
  const rows = scored.map(function (c) {
    /* 低效的保留底仓（30% 原预算），其余按效率分分配 */
    const floor = c.budget * 0.3;
    const pool = total - scored.reduce(function (a, x) { return a + (x.score > 0.3 ? 0 : x.budget * 0.3); }, 0);
    const share = sumScore > 0 ? Math.max(0, c.score) / sumScore : 1 / scored.length;
    const suggest = c.score <= 0.3 ? Math.round(floor) : Math.round(pool * share);
    return {
      id: c.id, name: c.name,
      current: c.budget, suggest: suggest,
      delta: suggest - c.budget,
      deltaPct: c.budget ? pct((suggest - c.budget) / c.budget) : null,
      acos: c.acos === null ? null : pct(c.acos),
      roas: c.roas,
      reason: c.score === -1 ? '零订单，建议大幅压缩'
        : (c.score >= 0.8 ? '效率高，值得加预算'
          : (c.score <= 0.25 ? '效率低，建议压缩' : '表现一般，维持'))
    };
  });
  const sumSuggest = rows.reduce(function (a, x) { return a + x.suggest; }, 0);
  return {
    ok: true, total: total, sumCurrent: list.reduce(function (a, x) { return a + x.budget; }, 0),
    sumSuggest: sumSuggest, rows: rows,
    /* 总额必须对得上，否则运营会怀疑 */
    balanced: Math.abs(sumSuggest - total) <= rows.length,
    note: '总预算不变的前提下的分配建议。实际调整还需考虑库存与利润空间。'
  };
}

module.exports = { RULES, metrics, aggregate, compare, targetBid, runRules,
  classifySearchTerm, reallocateBudget, num, r2, pct };
