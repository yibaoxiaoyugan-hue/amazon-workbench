/* 跨 Agent 自动协作
 *
 * 目标（用户文档）：
 *   「选品助手调用市场调研助手、知识库、利润计算工具，最终将通过评审的产品转入新品项目管理。」
 *   「协同工作：调用市场调研助手、知识库、利润计算工具」
 *
 * 做法不是让 Agent 互相"聊天"，而是定义明确的**交接单（handoff）**：
 *   { from, to, type, payload, context, requireOk }
 * 每一跳都有状态（pending / accepted / done / failed / rejected），
 * 失败或拒绝就停在那里，不会假装整条链跑通了。
 *
 * 为什么不用"Agent 互相对话"：那样一旦某个 Agent 编了数据，下游全被污染，
 * 而且出错无法定位是哪一跳坏的。交接单可以逐步核对。
 */
'use strict';
const store = require('./store');
const U = require('./util');

function arr(x) { return Array.isArray(x) ? x : []; }
function num(x, d) { const n = Number(x); return isFinite(n) ? n : (d === undefined ? 0 : d); }
function nowISO() { return new Date().toISOString(); }

/* 可参与协作的 Agent（与 agent-profiles 的 id 对齐） */
const AGENTS = {
  selection: { id: 'selection', name: '选品分析师', icon: '◇', role: '选品与市场调研' },
  supply: { id: 'supply', name: '供应链助理', icon: '▦', role: '库存与备货' },
  ads: { id: 'ads', name: 'AI 广告优化师', icon: '◈', role: '广告投放与优化' },
  listing: { id: 'listing', name: 'Listing 助手', icon: '✎', role: 'Listing 内容生产' },
  monitor: { id: 'monitor', name: 'asin竞品监控助手', icon: '◎', role: '竞品监控' },
  daily: { id: 'daily', name: '店铺运营助手', icon: '▤', role: '店铺日常巡检' },
  analytics: { id: 'analytics', name: '数据分析师', icon: '▥', role: '经营分析' },
  chief: { id: 'chief', name: 'AI 总司令', icon: '✦', role: '汇总与汇报' }
};

/* 预置协作链路：每条链是有序的若干跳 */
const FLOWS = {
  /* 选品通过 → 交供应链算备货 → 交 Listing 做内容 → 交广告做冷启动
     这是用户文档里「通过评审的产品转入新品项目管理」的具体落地 */
  launch: {
    key: 'launch', name: '新品立项协同',
    desc: '选品决策通过后，自动让供应链算首批备货、Listing 准备文案、广告规划冷启动',
    steps: [
      { to: 'supply', label: '测算首批备货', need: ['candidate'], out: '备货建议' },
      { to: 'listing', label: '生成 Listing 草稿', need: ['candidate', 'research'], out: '文案草案' },
      { to: 'ads', label: '规划冷启动广告', need: ['candidate', 'budget'], out: '投放计划' }
    ]
  },
  /* 断货风险 → 通知广告降预算 */
  stockRisk: {
    key: 'stockRisk', name: '断货联动降预算',
    desc: '供应链发现断货风险，提醒广告助手暂停或降低该 ASIN 投放',
    steps: [
      { to: 'ads', label: '暂停/降低该 ASIN 投放', need: ['sku', 'daysLeft'], out: '调整建议' }
    ]
  },
  /* 竞品上新 → 选品评估 */
  rivalNew: {
    key: 'rivalNew', name: '竞品上新联动评估',
    desc: '竞品监控发现同款新品，交选品助手评估是否跟品',
    steps: [
      { to: 'selection', label: '评估是否跟品', need: ['asin'], out: '评估结论' }
    ]
  },
  /* 选品发现机会 → 让数据分析师验证市场 */
  verify: {
    key: 'verify', name: '市场可行性复核',
    desc: '选品初筛出机会后，交数据分析师用经营数据复核可行性',
    steps: [
      { to: 'analytics', label: '复核市场可行性', need: ['candidate'], out: '复核意见' }
    ]
  }
};

const STATUS = {
  pending: { label: '待接收', tone: 'gray', order: 0 },
  accepted: { label: '已接收', tone: 'blue', order: 1 },
  done: { label: '已完成', tone: 'green', order: 2 },
  failed: { label: '失败', tone: 'red', order: 3 },
  rejected: { label: '已拒绝', tone: 'orange', order: 4 }
};

/* ---------------- 交接单 ---------------- */
function createHandoff(p) {
  p = p || {};
  const from = String(p.from || '');
  const to = String(p.to || '');
  if (!AGENTS[from]) return { ok: false, error: '来源 Agent 不存在：' + from };
  if (!AGENTS[to]) return { ok: false, error: '目标 Agent 不存在：' + to };
  if (!p.type) return { ok: false, error: '缺少交接类型' };

  const s = store.load();
  s.selHandoffs = arr(s.selHandoffs);

  /* 去重：同一对 Agent、同一对象、同一类型，24 小时内不重复派单，
     否则定时任务一跑就刷出几十条重复交接 */
  const key = from + '|' + to + '|' + p.type + '|' + (p.subjectId || '');
  const recent = s.selHandoffs.find(function (h) {
    return h.dedupKey === key && (Date.now() - new Date(h.at).getTime()) < 24 * 3600 * 1000;
  });
  if (recent) {
    return { ok: true, deduped: true, handoff: recent,
      message: '24 小时内已派过同一条交接，未重复创建' };
  }

  const h = {
    id: U.id('hof'),
    dedupKey: key,
    from: from, fromName: AGENTS[from].name,
    to: to, toName: AGENTS[to].name,
    type: p.type,
    subjectId: p.subjectId || null,
    subjectName: p.subjectName || '',
    /* 交接内容：结构化，下游按需取用，不靠"对话记忆" */
    payload: p.payload || {},
    context: p.context || {},
    /* 下游必须满足才能接收的前置条件 */
    require: arr(p.require),
    status: 'pending',
    at: nowISO(),
    log: [{ at: nowISO(), actor: AGENTS[from].name, text: '发起交接：' + (p.note || p.type) }],
    result: null, error: null
  };
  s.selHandoffs.unshift(h);
  s.selHandoffs = s.selHandoffs.slice(0, 300);
  store.save(s);
  return { ok: true, handoff: h };
}

/* 接收 / 完成 / 拒绝 -- 下游 Agent 的动作 */
function updateHandoff(p) {
  p = p || {};
  const s = store.load();
  s.selHandoffs = arr(s.selHandoffs);
  const h = s.selHandoffs.find(function (x) { return x.id === p.id; });
  if (!h) return { ok: false, error: '交接单不存在' };

  const act = p.action;
  if (['accept', 'done', 'reject', 'fail'].indexOf(act) < 0) {
    return { ok: false, error: '未知动作：' + act };
  }
  const map = { accept: 'accepted', done: 'done', reject: 'rejected', fail: 'failed' };
  h.status = map[act];
  h.updatedAt = nowISO();
  h.log = arr(h.log);
  h.log.push({ at: h.updatedAt, actor: p.actor || h.toName,
    text: { accept: '已接收', done: '已完成', reject: '已拒绝：', fail: '执行失败：' }[act] + (p.note || '') });
  if (act === 'done') h.result = p.result || null;
  if (act === 'reject' || act === 'fail') h.error = p.note || null;

  /* 完成时把结果回写到候选 / 项目，形成闭环 */
  if (act === 'done' && p.result && h.subjectId) {
    applyResultToSubject(s, h, p.result);
  }
  store.save(s);
  return { ok: true, handoff: h };
}

/* 下游结果回写：比如供应链算出的备货量要回到候选档案里 */
function applyResultToSubject(s, h, result) {
  const cand = arr(s.selCandidates).find(function (x) { return x.id === h.subjectId; });
  if (!cand) return;
  cand.handoffResults = cand.handoffResults || {};
  cand.handoffResults[h.to + ':' + h.type] = { at: nowISO(), result: result };
  cand.updatedAt = nowISO();
  cand.logs = arr(cand.logs);
  cand.logs.push({ at: cand.updatedAt, actor: h.toName,
    text: '交接完成：' + (result.summary || h.type) });
}

/* ---------------- 跑一条完整链路 ---------------- */
function runFlow(p) {
  p = p || {};
  const flow = FLOWS[p.flow];
  if (!flow) return { ok: false, error: '未知协作链路：' + p.flow,
    hint: '可用：' + Object.keys(FLOWS).join('、') };
  if (!p.subjectId) return { ok: false, error: '缺少协作对象（候选产品 ID）' };

  const s = store.load();

  /* 不同链路的对象不是同一种东西：
   *   launch / verify  → 选品候选（selCandidates）
   *   stockRisk        → 库存 SKU（supplySkus）
   *   rivalNew         → 竞品 ASIN
   * 之前一律按候选去找，结果断货联动永远报"候选项不存在"。 */
  let cand = null;
  const subjectKind = (flow.key === 'stockRisk') ? 'sku'
    : (flow.key === 'rivalNew') ? 'asin' : 'candidate';

  if (subjectKind === 'candidate') {
    cand = arr(s.selCandidates).find(function (x) { return x.id === p.subjectId; });
    if (!cand) return { ok: false, error: '候选项不存在' };
  } else if (subjectKind === 'sku') {
    const sku = arr(s.supplySkus).find(function (x) { return x.id === p.subjectId; });
    if (!sku) return { ok: false, error: '库存 SKU 不存在：' + p.subjectId,
      hint: '断货联动需要先在供应链模块里有这个 SKU' };
    const daily = num(sku.dailyAvg) || 1;
    cand = { id: sku.id, name: sku.name, asin: sku.asin || '', site: sku.site || '',
      price: null, monthlySales: null, sku: sku.sku,
      fbaAvailable: num(sku.fbaAvailable), daysLeft: Math.floor(num(sku.fbaAvailable) / daily) };
  } else {
    cand = { id: p.subjectId, name: p.subjectName || p.subjectId, asin: p.subjectId,
      site: p.site || '', price: null, monthlySales: null };
  }

  /* 前置检查：只有"立项协同"要求已立项 */
  if (flow.key === 'launch' && cand.status !== '已立项') {
    return { ok: false, error: '该产品还没通过立项审批（当前：' + cand.status + '）',
      hint: '先在「选品决策」里点「同意立项」，再发起立项协同' };
  }

  /* 逐跳创建交接单。前一步没结果也照常派单，但会标 require，
     下游可以看到"上游还没给这些东西"，而不是拿空数据硬算。 */
  const created = [];
  const deduped = [];
  flow.steps.forEach(function (step) {
    const need = step.need || [];
    const have = {};
    need.forEach(function (k) {
      if (k === 'candidate') have[k] = { id: cand.id, name: cand.name, asin: cand.asin,
        price: cand.price, monthlySales: cand.monthlySales, site: cand.site };
      else if (k === 'research') have[k] = cand.handoffResults && cand.handoffResults['market-research'] || null;
      else if (k === 'budget' || k === 'sku' || k === 'daysLeft' || k === 'asin') {
        have[k] = cand[k] === undefined ? null : cand[k];
      } else have[k] = null;
    });
    const missing = need.filter(function (k) { return have[k] === null || have[k] === undefined; });

    const r = createHandoff({
      from: 'selection', to: step.to, type: flow.key + '.' + step.to,
      subjectId: cand.id, subjectName: cand.name,
      payload: { label: step.label, out: step.out, data: have },
      context: { flow: flow.key, flowName: flow.name },
      require: missing,
      note: step.label
    });
    /* 被去重的不能算作"本次新建"。
       否则用户点两次会看到"派了 3 个"，实际一个都没新建，日志也对不上。 */
    if (r.ok && !r.deduped) created.push(r.handoff);
    else if (r.ok && r.deduped) deduped.push(r.handoff);
  });

  /* 只有真候选才写操作记录（SKU 对象是临时构造的，写回去会把库存数据弄脏） */
  if (subjectKind === 'candidate') {
    cand.workflow = cand.workflow || [];
    cand.workflow.push({ flow: flow.key, name: flow.name, at: nowISO(),
      handoffs: created.map(function (x) { return x.id; }) });
    cand.updatedAt = nowISO();
    cand.logs = arr(cand.logs);
    cand.logs.push({ at: cand.updatedAt, actor: '选品助手',
      text: '发起「' + flow.name + '」，派出 ' + created.length + ' 个协作任务' });
  }
  store.save(s);

  const all = created.concat(deduped);
  return {
    ok: true, flow: flow, handoffs: created, dedupedCount: deduped.length,
    summary: created.length
      ? ('已发起「' + flow.name + '」，' + created.length + ' 个任务已派给 ' +
         created.map(function (x) { return x.toName; }).join('、'))
      : ('「' + flow.name + '」的相关任务 24 小时内已派过，未重复派发'),
    /* 前置缺口：让运营知道下游拿到的是不完整信息 */
    warnings: all.filter(function (x) { return arr(x.require).length; }).map(function (x) {
      return x.toName + ' 缺少：' + arr(x.require).join('、');
    })
  };
}

/* ---------------- 列表与看板 ---------------- */
function list(p) {
  p = p || {};
  const s = store.load();
  let rows = arr(s.selHandoffs);
  if (p.status && p.status !== '全部') rows = rows.filter(function (x) { return x.status === p.status; });
  if (p.agent) rows = rows.filter(function (x) { return x.from === p.agent || x.to === p.agent; });

  const counts = { total: arr(s.selHandoffs).length, pending: 0, accepted: 0, done: 0, failed: 0, rejected: 0 };
  arr(s.selHandoffs).forEach(function (x) { if (counts[x.status] !== undefined) counts[x.status]++; });

  return {
    ok: true, rows: rows.slice(0, 80), counts: counts,
    statuses: Object.keys(STATUS).map(function (k) {
      return { key: k, label: STATUS[k].label, tone: STATUS[k].tone };
    }),
    agents: Object.keys(AGENTS).map(function (k) { return AGENTS[k]; }),
    flows: Object.keys(FLOWS).map(function (k) {
      const f = FLOWS[k];
      return { key: f.key, name: f.name, desc: f.desc,
        steps: f.steps.map(function (x) {
          return { to: x.to, toName: AGENTS[x.to].name, label: x.label, out: x.out, need: x.need };
        }) };
    })
  };
}

/* ---------------- 主动协作：让 Agent 自己发现该联动的事 ----------------
 * 定时或手动触发，扫描业务数据，生成建议（不直接派单，避免刷屏）。
 */
function scanOpportunities() {
  const s = store.load();
  const out = [];

  /* ① 已立项但还没派协同的候选 → 建议发起立项协同 */
  arr(s.selCandidates).filter(function (c) {
    return c.status === '已立项' && !(c.workflow && c.workflow.length);
  }).forEach(function (c) {
    out.push({
      key: 'launch:' + c.id, flow: 'launch', subjectId: c.id, subjectName: c.name,
      level: 'red', title: c.name + ' 已立项，建议立即发起协同',
      detail: '供应链算备货、Listing 备文案、广告规划冷启动，三件事可并行',
      action: '发起立项协同'
    });
  });

  /* ② 断货风险 SKU → 建议提醒广告降预算 */
  arr(s.supplySkus || []).forEach(function (sku) {
    const daily = num(sku.dailyAvg);
    if (!daily) return;
    const days = Math.floor(num(sku.fbaAvailable) / daily);
    if (days <= 15) {
      out.push({
        key: 'stockRisk:' + sku.id, flow: 'stockRisk', subjectId: sku.id,
        subjectName: sku.name, level: days <= 7 ? 'red' : 'orange',
        title: sku.name + ' 只剩 ' + days + ' 天库存',
        detail: '建议提醒广告助手暂停或降低该 ASIN 投放，避免把预算花在无法交付的流量上',
        action: '通知广告助手降预算',
        payload: { sku: sku.sku, daysLeft: days }
      });
    }
  });

  /* ③ 待决策但数据齐的候选 → 建议复核可行性 */
  arr(s.selCandidates).filter(function (c) {
    return c.status === '待决策' && c.score !== null && c.score !== undefined;
  }).slice(0, 5).forEach(function (c) {
    out.push({
      key: 'verify:' + c.id, flow: 'verify', subjectId: c.id, subjectName: c.name,
      level: 'orange', title: c.name + ' 待决策，可先让数据分析师复核',
      detail: '用现有经营数据复核市场可行性，避免立项后才发现不匹配',
      action: '发起复核'
    });
  });

  return {
    ok: true,
    opportunities: out,
    summary: out.length ? ('发现 ' + out.length + ' 个可联动事项') : '当前没有需要自动联动的事项'
  };
}

/* 把一条建议变成真实交接 */
function actOnOpportunity(p) {
  p = p || {};
  if (!FLOWS[p.flow]) return { ok: false, error: '未知链路' };
  return runFlow({ flow: p.flow, subjectId: p.subjectId });
}

function handoffDetail(p) {
  const s = store.load();
  const h = arr(s.selHandoffs).find(function (x) { return x.id === (p && p.id); });
  if (!h) return { ok: false, error: '交接单不存在' };
  return { ok: true, handoff: h };
}

module.exports = { AGENTS, FLOWS, STATUS, createHandoff, updateHandoff, runFlow,
  list, scanOpportunities, actOnOpportunity, handoffDetail };
