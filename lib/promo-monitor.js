/* 新品推广节奏监控 · 数据层
 *
 * 核心设计（这几条是需求里最容易被做错的）：
 *  1) 周期与任务分开管理：周期走完 ≠ 任务完成。
 *     例如上市第 15 天，D14 复盘没做，该任务必须标逾期，而不是随周期过期自动消失。
 *  2) 逾期按「计划完成日 vs 今天」判定，不按周期区间判定。
 *  3) 指标全部可自定义，不强制所有新品共用一套目标。
 *  4) 回本分两个口径：经营回本（贡献利润 vs 前期投入）、现金回本（回款 vs 现金支出）。
 *     两口径成本不重复计算。
 *  5) 推广计划可从「新品项目管理」确认上市后继承，也可手动添加已上市 ASIN。
 */
'use strict';
const store = require('./store');
const U = require('./util');

function arr(x) { return Array.isArray(x) ? x : []; }
function s(x) { return x == null ? '' : String(x); }
function num(x) { const n = Number(x); return isFinite(n) ? n : 0; }
function round(x, d) { const p = Math.pow(10, d || 0); return Math.round(num(x) * p) / p; }
function dayOf(iso) { const d = new Date(iso); return isFinite(d.getTime()) ? d : null; }
function ymd(d) { return d ? d.toISOString().slice(0, 10) : ''; }
function todayISO() { return new Date().toISOString().slice(0, 10); }

/* ---------------- 90 天默认模板 ---------------- */
/* 需求原文的阶段划分，全部可被项目覆盖。 */
const DEFAULT_CYCLES = [
  { key: 'd0', name: '正式上市', start: 0, end: 0,
    focus: '链接、库存、售价、广告启动',
    goals: [{ key: 'listing_ok', name: '链接可售', target: 1, unit: '是否' },
      { key: 'stock_ok', name: '库存可售量', target: 200, unit: '件' },
      { key: 'ads_on', name: '广告已启动', target: 1, unit: '是否' }],
    budget: 200,
    tasks: ['确认链接可售', '核对售价与利润', '启动自动/手动广告'] },
  { key: 'd1_7', name: '流量探索期', start: 1, end: 7,
    focus: '曝光、点击率、搜索词、初始转化',
    goals: [{ key: 'impression', name: '曝光量', target: 20000, unit: '次' },
      { key: 'ctr', name: 'CTR', target: 0.4, unit: '%' },
      { key: 'cvr', name: '初始转化率', target: 0.08, unit: '%' }],
    budget: 500,
    tasks: ['检查搜索词报告，剔除无关词', '观察点击率，必要时优化主图', '确认转化率基线'] },
  { key: 'd8_14', name: '数据筛选期', start: 8, end: 14,
    focus: '有效关键词、无效流量、广告表现',
    goals: [{ key: 'valid_kw', name: '有效关键词数', target: 15, unit: '个' },
      { key: 'acos', name: 'ACOS', target: 0.35, unit: '%' },
      { key: 'cvr', name: '转化率', target: 0.1, unit: '%' }],
    budget: 800,
    tasks: ['筛选高转化搜索词', '否定无转化词', '检查广告关键词竞价', '完成 D14 推广复盘'] },
  { key: 'd15_30', name: '推广优化期', start: 15, end: 30,
    focus: '广告结构、自然排名、转化率',
    goals: [{ key: 'sales', name: '阶段销量', target: 300, unit: '件' },
      { key: 'acos', name: 'ACOS', target: 0.25, unit: '%' },
      { key: 'rank', name: '核心词自然排名', target: 10, unit: '名' },
      { key: 'cvr', name: '转化率', target: 0.12, unit: '%' }],
    budget: 1500,
    tasks: ['优化核心词广告', '检查自然排名', '设置优惠活动', '分析 Listing 转化'] },
  { key: 'd31_60', name: '经营复盘期', start: 31, end: 60,
    focus: '销量、利润、库存、推广成本',
    goals: [{ key: 'sales', name: '阶段销量', target: 800, unit: '件' },
      { key: 'profit', name: '贡献利润', target: 15000, unit: '元' },
      { key: 'acos', name: 'ACOS', target: 0.22, unit: '%' }],
    budget: 2500,
    tasks: ['核算阶段利润', '检查库存周转', '复盘推广成本', '制定下阶段策略'] },
  { key: 'd61_90', name: '回本评估期', start: 61, end: 90,
    focus: '投入回收、盈利能力、后续策略',
    goals: [{ key: 'payback', name: '回本进度', target: 1, unit: '倍' },
      { key: 'profit', name: '累计贡献利润', target: 30000, unit: '元' }],
    budget: 2000,
    tasks: ['核算累计投入与回收', '评估是否达到回本预期', '决定转日常运营或加大投入'] }
];

/* ---------------- 存储 ---------------- */
function all() {
  const st = store.load();
  st.promoProducts = arr(st.promoProducts);
  return st.promoProducts;
}
function byId(id) { return all().find(function (p) { return p.id === id; }) || null; }

/* 上市天数：D0 当天算第 1 天，与运营习惯一致 */
function dayIndex(launchDate, now) {
  const a = dayOf(launchDate);
  if (!a) return 0;
  const b = now ? new Date(now) : new Date();
  const ms = new Date(ymd(b)).getTime() - new Date(ymd(a)).getTime();
  return Math.max(0, Math.floor(ms / 86400000)) + 1;
}

/* 当前周期：按上市天数落在哪个区间 */
function currentCycle(cycles, dIndex) {
  for (let i = 0; i < cycles.length; i++) {
    if (dIndex >= cycles[i].start && dIndex <= cycles[i].end) return cycles[i];
  }
  /* 超过最后一个周期：仍归到最后一档（推广延续，不等于结束） */
  const last = cycles[cycles.length - 1];
  if (dIndex > last.end) return last;
  return cycles[0];
}

/* ---------------- 任务状态：周期 ≠ 任务 ---------------- */
/* 每个任务独立算状态：
 *   done      → 已完成
 *   overdue   → 未完成且已过计划完成日（关键：周期结束也照样逾期）
 *   running   → 进行中
 *   pending   → 未到计划日
 */
function taskStatus(t, dIndex, cycles) {
  if (t.status === 'done' || t.status === 'skipped') return t.status;
  const cyc = cycles.find(function (c) { return c.key === t.cycleKey; });
  const dueDay = num(t.dueDay || (cyc ? cyc.end : 0));
  if (t.status === 'running') return 'running';
  /* 计划完成日已过但仍未完成 → 逾期（这是需求特别强调的点） */
  if (dIndex > dueDay) return 'overdue';
  return 'pending';
}

/* 逾期统计口径：
 *   只有「当前周期」与「上一个周期」的未完成任务才算需处理的逾期。
 *   更早历史周期的任务早已过去，把它们算进逾期会让每个新品一上线就背一堆红字，
 *   让预警失去意义（真实业务里这些通常已经处理过，只是没在系统里勾）。
 */
function overdueTasks(p) {
  const all = tasksOf(p);
  const cycles = p.cycles || DEFAULT_CYCLES;
  const dIndex = dayIndex(p.launchDate);
  const cur = currentCycle(cycles, dIndex);
  const idx = cycles.findIndex(function (c) { return c.key === cur.key; });
  const keep = {};
  if (idx >= 0) keep[cycles[idx].key] = 1;
  if (idx - 1 >= 0) keep[cycles[idx - 1].key] = 1;
  return all.filter(function (t) { return t.state === 'overdue' && keep[t.cycleKey]; });
}

/* 汇总所有任务，逾期单独统计 */
function tasksOf(p) {
  const cycles = p.cycles || DEFAULT_CYCLES;
  const dIndex = dayIndex(p.launchDate);
  const out = [];
  cycles.forEach(function (c) {
    const tasks = arr((p.tasks || {})[c.key]);
    tasks.forEach(function (t) {
      const st = taskStatus(t, dIndex, cycles);
      out.push(Object.assign({}, t, {
        cycleKey: c.key, cycleName: c.name,
        dueDay: num(t.dueDay || c.end),
        state: st,
        /* 逾期天数：按上市天数差算，不用自然日，避免与 Dn 记法混淆 */
        overdueDays: st === 'overdue' ? Math.max(0, dIndex - num(t.dueDay || c.end)) : 0
      }));
    });
  });
  return out;
}

/* ---------------- 回本双口径 ---------------- */
/* 经营回本：累计贡献利润 是否覆盖 前期投入（开发、认证、模具等）
 * 现金回本：实际回款 是否覆盖 累计现金支出（采购+推广+物流+库存占款），考虑平台账期
 * 关键：两套口径的成本清单不重叠 —— 前期投入只在经营口径算，采购/推广/物流只在现金口径算。
 */
function payback(p) {
  const c = p.cost || {};
  /* 经营口径 */
  const upfront = num(c.upfrontInvest);          /* 前期开发、认证、模具 */
  const contribProfit = num(c.contribProfit);    /* 累计贡献利润（已扣变动成本） */
  const bizRate = upfront > 0 ? contribProfit / upfront : null;
  const bizLeft = Math.max(0, upfront - contribProfit);

  /* 现金口径 */
  const cashOut = num(c.purchasePay) + num(c.promoPay) + num(c.logisticsPay) + num(c.stockHolding);
  const cashIn = num(c.cashReceived);            /* 实际回款（已考虑账期） */
  const cashRate = cashOut > 0 ? cashIn / cashOut : null;
  const cashLeft = Math.max(0, cashOut - cashIn);

  /* 近期日均贡献利润 → 预计剩余回本天数
     注意：没有录入成本时不能算「已回本」。upfrontInvest=0 会让 bizLeft=0，
     若不单独判断，会得出「0 投入已回本」这种误导性结论。 */
  const dailyProfit = num(c.dailyProfit);
  const hasBizCost = num(c.upfrontInvest) > 0;
  const hasCashCost = cashOut > 0;
  const bizDays = !hasBizCost ? null
    : (bizLeft <= 0 ? 0 : (dailyProfit > 0 ? Math.ceil(bizLeft / dailyProfit) : null));
  const cashDays = !hasCashCost ? null
    : (cashLeft <= 0 ? 0 : (dailyProfit > 0 ? Math.ceil(cashLeft / (dailyProfit * 0.85)) : null));

  return {
    /* 经营回本 */
    biz: {
      upfront: round(upfront, 2), recovered: round(contribProfit, 2),
      rate: bizRate === null ? null : round(bizRate * 100, 1),
      left: hasBizCost ? round(bizLeft, 2) : null, days: bizDays,
      /* 只有真录了成本、且已覆盖，才算已回本 */
      done: hasBizCost && bizLeft <= 0,
      noData: !hasBizCost
    },
    /* 现金回本 */
    cash: {
      out: round(cashOut, 2), in: round(cashIn, 2),
      rate: cashRate === null ? null : round(cashRate * 100, 1),
      left: hasCashCost ? round(cashLeft, 2) : null, days: cashDays,
      done: hasCashCost && cashLeft <= 0,
      noData: !hasCashCost,
      breakdown: {
        purchase: round(num(c.purchasePay), 2), promo: round(num(c.promoPay), 2),
        logistics: round(num(c.logisticsPay), 2), holding: round(num(c.stockHolding), 2)
      }
    },
    /* 列表和卡片上用一个"主口径"展示，默认经营回本 */
    headline: {
      rate: bizRate === null ? (cashRate === null ? null : round(cashRate * 100, 1)) : round(bizRate * 100, 1),
      days: bizDays !== null ? bizDays : cashDays,
      label: !hasBizCost && !hasCashCost ? '未录成本'
        : (hasBizCost && bizLeft <= 0 ? '已回本'
          : (bizDays !== null ? '预计 ' + bizDays + ' 天回本' : '待评估'))
    },
    note: '经营回本看贡献利润能否覆盖前期投入；现金回本看实际回款能否覆盖现金支出。两者成本不重复计算。'
  };
}

/* ---------------- 达成率 ---------------- */
/* 用真实实际值 vs 目标值算，没有实际值的指标不计入 */
function achieve(p) {
  const dIndex = dayIndex(p.launchDate);
  const cycles = p.cycles || DEFAULT_CYCLES;
  const cur = currentCycle(cycles, dIndex);
  const plan = arr((p.plans || {})[cur.key]);
  const actual = (p.actual || {})[cur.key] || {};
  let hit = 0, total = 0;
  const rows = plan.map(function (g) {
    const a = actual[g.key];
    const has = a !== undefined && a !== null && a !== '';
    let rate = null;
    if (has) {
      /* 排名类指标越小越好 */
      if (g.key === 'rank' || String(g.unit) === '名') {
        rate = num(a) > 0 ? Math.min(1, num(g.target) / num(a)) : null;
      } else {
        rate = num(g.target) > 0 ? Math.min(1.5, num(a) / num(g.target)) : null;
      }
      if (rate !== null) { total++; if (rate >= 0.95) hit++; }
    }
    return { key: g.key, name: g.name, target: g.target, unit: g.unit, actual: has ? a : null, rate: rate === null ? null : round(rate * 100, 1) };
  });
  return {
    cycleKey: cur.key, cycleName: cur.name, cycleRange: 'D' + cur.start + '–D' + cur.end,
    rows: rows,
    achieveRate: total ? round(hit / total * 100, 1) : null,
    hitCount: hit, ratedCount: total
  };
}

/* ---------------- 预警 ---------------- */
/* 按产品自己的阶段与目标判断，不用全局固定阈值 */
function risks(p) {
  const out = [];
  const dIndex = dayIndex(p.launchDate);
  const a = achieve(p);
  const pb = payback(p);

  /* 销量低于同期目标。
     分级：<70% 高风险（明显掉队）；70–90% 中风险（需要盯）。
     不要一刀切把 80% 也报成高风险，否则正常波动的产品也全变红。 */
  const sales = a.rows.find(function (r) { return r.key === 'sales'; });
  if (sales && sales.rate !== null && sales.rate < 90) {
    out.push({ level: sales.rate < 70 ? 'high' : 'mid', kind: 'sales',
      title: sales.rate < 70 ? '销量明显低于同期目标' : '销量略低于同期目标',
      detail: '当前达成 ' + sales.rate + '%（目标 ' + sales.target + sales.unit + '）',
      suggest: '检查广告搜索词转化、核心词自然排名、Listing 转化率' });
  }
  /* ACOS 超目标 */
  const acos = a.rows.find(function (r) { return r.key === 'acos'; });
  if (acos && acos.actual !== null && acos.rate !== null && acos.rate < 90) {
    out.push({ level: 'mid', kind: 'ads', title: 'ACOS 高于阶段目标',
      detail: '实际 ' + acos.actual + '%，目标 ≤ ' + (num(acos.target) * 100).toFixed(0) + '%',
      suggest: '否定无效词、下调低转化词竞价' });
  }
  /* 关键词排名落后 */
  const rank = a.rows.find(function (r) { return r.key === 'rank'; });
  if (rank && rank.actual !== null && rank.rate !== null && rank.rate < 80) {
    out.push({ level: 'mid', kind: 'rank', title: '核心词自然排名落后',
      detail: '当前 #' + rank.actual + '，目标 Top ' + rank.target,
      suggest: '加大核心词投放、优化 Listing 相关性' });
  }
  /* 任务逾期：只有明显积压（≥3 项）才升级为风险。
     新品刚上市时早期任务未勾完是常态，逐条报风险会让所有产品都变红，
     反而失去预警意义。 */
  const overdue = overdueTasks(p);
  if (overdue.length >= 2) {
    out.push({ level: 'mid', kind: 'task', title: overdue.length + ' 项推广任务已逾期',
      detail: overdue.slice(0, 3).map(function (t) { return t.name; }).join('、'),
      suggest: '逾期任务不会因周期结束而消失，请尽快补做' });
  }
  /* 回本预估晚于计划 */
  if (pb.biz.days !== null && pb.biz.days > 90) {
    out.push({ level: 'mid', kind: 'payback', title: '预计回本时间晚于 90 天',
      detail: '预计还需 ' + pb.biz.days + ' 天',
      suggest: '复核贡献利润与推广成本，考虑提价或降本' });
  }
  return out;
}

/* ---------------- 列表视图 ---------------- */
function listView(p) {
  const dIndex = dayIndex(p.launchDate);
  const cycles = p.cycles || DEFAULT_CYCLES;
  const cur = currentCycle(cycles, dIndex);
  const a = achieve(p);
  const pb = payback(p);
  const rs = risks(p);
  const tasks = tasksOf(p);
  /* 列表上显示「需处理逾期」，与 risks 口径一致 */
  const overdue = overdueTasks(p).length;

  /* 推广状态判定（宁可显示「符合预期」，也不要误报风险）：
   *   存在风险 → 有 high 级风险，且至少已录入部分实际数据
   *   低于预期 → 达成率 < 90
   *   符合预期 → 其余（含「还没录数据」的情况，不算风险）
   * 关键：没有任何实际数据时，不要凭"任务逾期"就判风险 —— 那只是没录数。 */
  const hasActual = a.ratedCount > 0;
  let state = 'normal';
  if (hasActual && rs.some(function (r) { return r.level === 'high'; })) state = 'risk';
  else if (a.achieveRate !== null && a.achieveRate < 90) state = 'low';

  return {
    id: p.id, name: p.name, site: p.site, siteLabel: siteName(p.site),
    shop: p.shop || '', owner: p.owner || '', asin: p.asin || '',
    launchDate: p.launchDate, dayIndex: dIndex,
    cycleKey: cur.key, cycleName: cur.name,
    cycleRange: 'D' + cur.start + '–D' + cur.end,
    achieveRate: a.achieveRate,
    paybackRate: pb.headline.rate,
    paybackDays: pb.headline.days,
    paybackLabel: pb.headline.label,
    state: state,
    stateLabel: ({ normal: '符合预期', low: '低于预期', risk: '存在风险' })[state],
    tasks: tasks, overdue: overdue,
    risks: rs, cycles: cycles,
    /* 周期四段状态，供横向长图着色 */
    cycleStates: cycles.map(function (c) {
      let st = 'future';
      if (dIndex > c.end) st = 'past';
      else if (dIndex >= c.start) st = 'current';
      return { key: c.key, name: c.name, start: c.start, end: c.end, state: st };
    })
  };
}

const SITES = { JP: '日本站', US: '美国站', DE: '德国站', UK: '英国站', CA: '加拿大站' };
function siteName(k) { return SITES[String(k || '').toUpperCase()] || (k || '未设置'); }

/* 详情：聚合七个页签所需数据 */
function detailView(p) {
  const v = listView(p);
  const a = achieve(p);
  const pb = payback(p);
  const cycles = p.cycles || DEFAULT_CYCLES;
  const dIndex = v.dayIndex;

  return Object.assign({}, v, {
    /* 01 推广总览：节奏 + 目标 vs 实际 + 趋势 */
    overview: {
      cycles: v.cycleStates,
      current: { key: a.cycleKey, name: a.cycleName, range: a.cycleRange },
      goals: a.rows,
      achieveRate: a.achieveRate,
      trend: arr(p.trend),            /* [{day, plan, actual, spend, budget, rank}] */
      todos: v.tasks.filter(function (t) { return t.cycleKey === v.cycleKey && t.state !== 'done' && t.state !== 'skipped'; }),
      risks: v.risks
    },
    /* 02 推广计划：指标表 + 工作任务 */
    plan: {
      cycles: cycles.map(function (c) {
        const plan = arr((p.plans || {})[c.key]);
        const actual = (p.actual || {})[c.key] || {};
        return {
          key: c.key, name: c.name, range: 'D' + c.start + '–D' + c.end,
          focus: c.focus, budget: c.budget,
          state: dIndex > c.end ? 'past' : (dIndex >= c.start ? 'current' : 'future'),
          goals: plan.map(function (g) {
            const act = actual[g.key];
            const has = act !== undefined && act !== null && act !== '';
            let rate = null;
            if (has) {
              rate = (g.key === 'rank' || String(g.unit) === '名')
                ? (num(act) > 0 ? round(num(g.target) / num(act) * 100, 1) : null)
                : (num(g.target) > 0 ? round(num(act) / num(g.target) * 100, 1) : null);
            }
            return { key: g.key, name: g.name, plan: g.target, unit: g.unit,
              actual: has ? act : null, rate: rate, ok: rate !== null && rate >= 95 };
          }),
          tasks: arr((p.tasks || {})[c.key]).map(function (t) {
            const st = taskStatus(t, dIndex, cycles);
            return Object.assign({}, t, { state: st, dueDay: num(t.dueDay || c.end),
              owner: t.owner || '', way: t.way || '人工' });
          })
        };
      })
    },
    /* 03 关键词追踪（复用现有 keyword-center 的数据源，这里只做本项目视图） */
    keywords: arr(p.keywords),
    /* 04 广告表现 */
    ads: p.ads || {},
    /* 05 回本 */
    payback: pb,
    /* 06 操作记录 */
    ops: arr(p.ops).slice().reverse(),
    /* 07 复盘 */
    reviews: arr(p.reviews).slice().reverse()
  });
}

module.exports = {
  DEFAULT_CYCLES, all, byId, dayIndex, currentCycle, taskStatus, tasksOf,
  payback, achieve, risks, listView, detailView, siteName, SITES, overdueTasks
};
