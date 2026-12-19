/* 选品项目（新）
 *
 * 定位变更（用户明确要求）：
 *   这个页面**不找产品**，只接收「选品助手」里运营觉得好、主动推送过来的项目。
 *   接收之后在这里认真评估可行性：能不能做、利润够不够、风险能不能扛。
 *
 * 与选品助手的边界：
 *   选品助手 = 广泛找商机 + 初筛（八种模式、14 个 Skill）
 *   选品项目 = 对少数重点项目做深度可行性评估，最终决定立项或淘汰
 *
 * 所以这里的数据只有两个来源：
 *   1) 选品助手一键推送（唯一入口，不自己抓数据）
 *   2) 推送后的评估结果（利润/风险/结论）
 */
'use strict';
const store = require('./store');
const U = require('./util');
const core = require('./selection-core');
const flow = require('./selection-flow');

function arr(x) { return Array.isArray(x) ? x : []; }
function num(x, d) { const n = Number(x); return isFinite(n) ? n : (d === undefined ? null : d); }
function r2(x) { return x === null || x === undefined ? null : Math.round(x * 100) / 100; }

const COLL = 'spProjects';   /* 选品项目（与选品助手的 selCandidates 分开存） */

/* 项目状态：接收 → 评估中 → 待决策 → 已立项 / 已放弃 / 暂缓 */
const STATUS = ['待评估', '评估中', '待决策', '已立项', '已放弃', '暂缓观察'];

const STATUS_TONE = {
  '待评估': 'gray', '评估中': 'purple', '待决策': 'orange',
  '已立项': 'green', '已放弃': 'red', '暂缓观察': 'blue'
};

/* ---------------- 从选品助手推送过来 ---------------- */
function push(p) {
  p = p || {};
  const items = arr(p.items);
  if (!items.length) return { ok: false, error: '没有要推送的产品' };

  const s = store.load();
  s[COLL] = arr(s[COLL]);
  const now = new Date().toISOString();
  const added = [];
  const skipped = [];

  items.forEach(function (x) {
    /* 同一 ASIN 已在项目里就不再重复建，避免运营点两次出现两个项目 */
    const dup = s[COLL].find(function (e) {
      return (x.asin && e.asin === x.asin) || (!x.asin && e.name === x.name);
    });
    if (dup) { skipped.push({ name: dup.name, projectId: dup.id, status: dup.status }); return; }

    const row = {
      id: U.id('sp'),
      candidateId: x.candidateId || null,
      name: x.name || x.asin || '未命名',
      asin: x.asin || '',
      site: x.site || x.marketplace || '',
      image: x.image || '',
      /* 从选品助手带过来的初筛信息，作为评估起点 */
      fromSelection: {
        mode: x.mode || '',
        score: x.score === undefined ? null : x.score,
        grade: x.grade || null,
        price: x.price === undefined ? null : x.price,
        monthlySales: x.monthlySales === undefined ? null : x.monthlySales,
        growthRate: x.growthRate === undefined ? null : x.growthRate,
        ratingsCount: x.ratingsCount === undefined ? null : x.ratingsCount,
        listingDays: x.listingDays === undefined ? null : x.listingDays,
        reason: x.reason || '',
        origin: x.origin || 'source',
        pushedAt: now
      },
      status: '待评估',
      /* 评估数据：运营填的成本、系统算的利润与风险 */
      cost: x.cost || null,
      profit: null,
      risks: null,
      verdict: null,
      note: '',
      owner: x.owner || '',
      createdAt: now, updatedAt: now,
      logs: [{ at: now, actor: '选品助手',
        text: '从选品助手推送（初筛 ' + (x.score === null || x.score === undefined ? '—' : x.score) + ' 分' +
          (x.mode ? '，来源：' + x.mode : '') + '）' }]
    };
    s[COLL].unshift(row);
    added.push(row);
  });

  store.save(s);

  /* 把推送记录写回候选，方便在选品助手里看到"已推送" */
  if (added.length) {
    const st2 = store.load();
    arr(st2.selCandidates).forEach(function (c) {
      const hit = added.find(function (a) { return a.candidateId === c.id || (a.asin && a.asin === c.asin); });
      if (hit) {
        c.projectId = hit.id;
        c.pushedAt = now;
        c.logs = arr(c.logs);
        c.logs.push({ at: now, actor: '我', text: '已推送为选品项目' });
      }
    });
    store.save(st2);
  }

  return {
    ok: true, added: added.length, skipped: skipped.length, skippedDetail: skipped,
    rows: added,
    message: added.length
      ? ('已推送 ' + added.length + ' 个项目' + (skipped.length ? '，' + skipped.length + ' 个已在项目里' : ''))
      : '这些产品已经在选品项目里了'
  };
}

/* ---------------- 列表 ---------------- */
function list(p) {
  p = p || {};
  const s = store.load();
  let rows = arr(s[COLL]);
  if (p.status && p.status !== '全部') rows = rows.filter(function (x) { return x.status === p.status; });
  if (p.q) {
    const q = String(p.q).toLowerCase();
    rows = rows.filter(function (x) {
      return [x.name, x.asin, x.note].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  const counts = { '全部': arr(s[COLL]).length };
  STATUS.forEach(function (k) {
    counts[k] = arr(s[COLL]).filter(function (x) { return x.status === k; }).length;
  });
  return { ok: true, rows: rows, counts: counts, statuses: STATUS, tone: STATUS_TONE };
}

/* ---------------- 可行性评估 ----------------
 * 这是本页核心：把成本填进去，算出利润、风险、结论。
 * 所有计算走 selection-core，和选品助手用同一套口径，避免两处结论不一致。
 */
function evaluate(p) {
  p = p || {};
  const s = store.load();
  s[COLL] = arr(s[COLL]);
  const proj = s[COLL].find(function (x) { return x.id === p.id; });
  if (!proj) return { ok: false, error: '项目不存在' };

  const fs0 = proj.fromSelection || {};
  /* 成本：运营填；未填的用推荐默认值（价格从初筛带过来） */
  const cost = Object.assign({
    price: fs0.price, commissionRate: 0.15
  }, p.cost || proj.cost || {});

  const prof = core.profit(cost);
  const risks = core.evaluateRisks({
    growthRate: fs0.growthRate,
    brandConcentration: cost.brandConcentration,
    profitResult: prof.ok ? prof : null,
    moq: cost.moq, budget: cost.budget, purchaseCost: cost.purchaseCost,
    keywordDifficulty: cost.keywordDifficulty
  });

  /* 决策评分：初筛分作为"市场/增长"维度的参考，其余按评估数据补 */
  const base = num(fs0.score);
  const scores = {
    demand: base,
    growth: base,
    competition: fs0.ratingsCount !== null && fs0.ratingsCount !== undefined
      ? Math.max(0, 100 - Math.min(100, num(fs0.ratingsCount) / 3)) : null,
    traffic: cost.keywordDifficulty === undefined ? null : 100 - num(cost.keywordDifficulty),
    profit: prof.ok ? Math.max(0, Math.min(100, prof.unit.margin * 250)) : null,
    differentiation: base,
    supplyChain: cost.moq === undefined ? null : 70,
    fit: cost.fit === undefined ? null : num(cost.fit)
  };
  const dec = core.decisionScore(scores, risks.items);

  proj.cost = cost;
  proj.profit = prof.ok ? {
    ok: true, unit: prof.unit, project: prof.project, verdict: prof.verdict,
    scenarios: prof.scenarios, basis: prof.basis, assumptions: prof.assumptions
  } : { ok: false, error: prof.error, missing: prof.missing, hint: prof.hint };
  proj.risks = risks;
  proj.decision = { score: dec.score, grade: dec.grade, blocked: dec.blocked,
    verdict: dec.verdict, dims: dec.items, missingRatio: dec.missingRatio };
  proj.updatedAt = new Date().toISOString();

  /* 评完自动进"待决策"，除非已经立项/放弃 */
  if (['待评估', '评估中'].indexOf(proj.status) >= 0) {
    proj.status = prof.ok && !dec.blocked ? '待决策' : '评估中';
  }
  proj.logs = arr(proj.logs);
  proj.logs.push({ at: proj.updatedAt, actor: '我',
    text: '可行性评估：' + (prof.ok ? ('贡献利润率 ' + r2(prof.unit.margin * 100) + '%') : '利润未测算') +
      (dec.score === null ? '' : '，综合 ' + dec.score + ' 分') });

  store.save(s);
  return { ok: true, project: proj };
}

/* 只取详情（含已算好的评估） */
function detail(p) {
  const s = store.load();
  const proj = arr(s[COLL]).find(function (x) { return x.id === (p && p.id); });
  if (!proj) return { ok: false, error: '项目不存在' };
  return { ok: true, project: proj };
}

/* ---------------- 状态流转 ---------------- */
function update(p) {
  p = p || {};
  const s = store.load();
  s[COLL] = arr(s[COLL]);
  const proj = s[COLL].find(function (x) { return x.id === p.id; });
  if (!proj) return { ok: false, error: '项目不存在' };

  const now = new Date().toISOString();
  const changes = [];
  if (p.status && p.status !== proj.status) {
    if (STATUS.indexOf(p.status) < 0) return { ok: false, error: '状态不存在：' + p.status };
    /* 立项前必须有评估结论，不能空着手立项 */
    if (p.status === '已立项') {
      if (!proj.profit || !proj.profit.ok) {
        return { ok: false, error: '还没完成利润测算，不能立项',
          hint: '先在「可行性评估」里填好成本并测算，看到利润率后再决定立项' };
      }
      if (proj.decision && proj.decision.blocked) {
        return { ok: false, error: '存在阻断性风险，不能直接立项',
          hint: '先解决阻断项（如单件利润为负），再重新评估' };
      }
    }
    changes.push('状态 ' + proj.status + ' → ' + p.status);
    proj.status = p.status;
  }
  ['note', 'owner'].forEach(function (k) {
    if (p[k] !== undefined && p[k] !== proj[k]) {
      proj[k] = p[k];
      changes.push({ note: '备注已更新', owner: '负责人已更新' }[k]);
    }
  });
  proj.updatedAt = now;
  proj.logs = arr(proj.logs);
  if (changes.length) proj.logs.push({ at: now, actor: '我', text: changes.join('；') });
  store.save(s);
  return { ok: true, project: proj };
}

/* 立项 → 转新品项目（带全部评估资料，避免重复录入） */
function toLaunch(p) {
  p = p || {};
  const s = store.load();
  const proj = arr(s[COLL]).find(function (x) { return x.id === (p && p.id); });
  if (!proj) return { ok: false, error: '项目不存在' };
  if (proj.status !== '已立项') {
    return { ok: false, error: '项目还没立项（当前：' + proj.status + '）',
      hint: '评估完成后把状态改为「已立项」，再转新品项目' };
  }
  s.launchProjects = arr(s.launchProjects);
  const dup = s.launchProjects.find(function (x) { return x.spProjectId === proj.id; });
  if (dup) return { ok: true, skipped: true, project: dup,
    message: '该选品项目已转过新品项目：' + dup.name };

  const np = {
    id: U.id('proj'),
    name: proj.name,
    asin: proj.asin,
    site: proj.site,
    stage: '市场调研',
    source: '选品项目',
    spProjectId: proj.id,
    inherited: {
      fromSelection: proj.fromSelection,
      cost: proj.cost,
      profit: proj.profit,
      risks: proj.risks,
      decision: proj.decision
    },
    createdAt: new Date().toISOString()
  };
  s.launchProjects.unshift(np);
  proj.launchProjectId = np.id;
  proj.updatedAt = new Date().toISOString();
  proj.logs = arr(proj.logs);
  proj.logs.push({ at: proj.updatedAt, actor: '我', text: '转入新品项目管理（' + np.id + '）' });
  store.save(s);
  return { ok: true, project: np };
}

/* 删除项目（运营判定不值得留） */
function remove(p) {
  const s = store.load();
  const before = arr(s[COLL]).length;
  s[COLL] = arr(s[COLL]).filter(function (x) { return x.id !== (p && p.id); });
  if (s[COLL].length === before) return { ok: false, error: '项目不存在' };
  store.save(s);
  return { ok: true };
}

/* 成本默认值建议：基于初筛价格给一套可用的起点，但明确标注是"建议值" */
function suggestCost(p) {
  const s = store.load();
  const proj = arr(s[COLL]).find(function (x) { return x.id === (p && p.id); });
  if (!proj) return { ok: false, error: '项目不存在' };
  const price = num(proj.fromSelection && proj.fromSelection.price) || 3980;
  return {
    ok: true,
    cost: {
      price: price,
      purchaseCost: Math.round(price * 0.22),
      packagingCost: Math.round(price * 0.015),
      qcCost: Math.round(price * 0.008),
      firstLegCost: Math.round(price * 0.045),
      fbaFee: Math.round(price * 0.105),
      commissionRate: 0.15,
      adCostPerUnit: Math.round(price * 0.09),
      returnRate: 0.05,
      lossRate: 0.02,
      moq: 500,
      budget: 50000,
      monthlySales: num(proj.fromSelection && proj.fromSelection.monthlySales) || 800
    },
    note: '按售价比例推算的建议值，必须按供应商真实报价修改后才可信'
  };
}

module.exports = { COLL, STATUS, STATUS_TONE, push, list, evaluate, detail, update, toLaunch, remove, suggestCost };
