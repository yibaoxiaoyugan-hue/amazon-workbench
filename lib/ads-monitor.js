/* 广告优化师 · 项目监控自动对比（V3）
 *
 * 用户文档「⑦ 定时监控」的核心要求：
 *   「如果没有接入广告 API，依然可以定时检查项目是否到期，并提示用户上传最新报表。
 *     没有新数据时不能虚构监控结果。」
 *
 * 所以这里的逻辑是：
 *   1) 导入新报表后，自动找「该 ASIN 在项目执行日之后」的数据
 *   2) 拿它与执行前快照对比，算出 CPC/ACOS/CVR/订单的变化
 *   3) 按风险阈值判定：正常 / 预警 / 达标
 *   4) **没有执行后的数据，就明确说"待上传"**，绝不拿执行前的数据假装是执行后
 */
'use strict';
const store = require('./store');
const U = require('./util');

function arr(x) { return Array.isArray(x) ? x : []; }
function num(x, d) { const n = Number(x); return isFinite(n) ? n : (d === undefined ? null : d); }
function r2(x) { return x === null || x === undefined ? null : Math.round(x * 100) / 100; }
function pct(x) { return x === null || x === undefined ? null : Math.round(x * 1000) / 10; }

/* 风险阈值：默认与文档一致（日均订单下降 >10% 触发预警），允许按项目覆盖 */
const DEFAULT_THRESHOLD = {
  orderDropPct: -10,     /* 订单下降超过 10% → 预警 */
  cpcRisePct: 15,        /* CPC 上涨超过 15% → 预警（降价项目没降下来） */
  acosRisePct: 20,       /* ACOS 上涨超过 20% → 预警 */
  targetHitRatio: 0.8    /* 达到目标的 80% 视为基本达标 */
};

/* ================= 取执行后的数据 ================= */
/* 关键：必须严格晚于执行日，且用"执行后的天数"做同长度对比 */
function postExecutionData(project) {
  const s = store.load();
  const all = arr(s.adsDaily);
  if (!all.length) return { ok: false, code: 'NO_DATA', error: '还没有任何广告数据' };

  const execDate = String(project.executedAt || '').slice(0, 10);
  const asin = project.asin || '';
  if (!execDate) return { ok: false, code: 'NO_EXEC_DATE', error: '项目缺少执行日期' };

  /* 匹配该项目的对象：
     数据维度可能是 campaign 或 asin，两种都尝试。
     这里只认"执行日之后"的数据 —— 执行前的数据不能当效果。 */
  const match = all.filter(function (x) {
    if (String(x.date) <= execDate) return false;
    if (asin && (x.asin === asin || x.campaignId === asin)) return true;
    /* 项目按活动创建时，asin 字段存的是 campaignId */
    const name = (project.productName || '');
    if (name && x.campaignName === name) return true;
    return false;
  });

  if (!match.length) {
    return {
      ok: false, code: 'WAITING',
      error: '执行日（' + execDate + '）之后还没有数据',
      hint: '请导入执行后的广告报表。导入后系统会自动完成本次检查，不会用执行前的数据充当效果。',
      execDate: execDate
    };
  }

  const dates = match.map(function (x) { return x.date; }).sort();
  /* days = 实际有数据的天数（可能有空洞）；daysAfter = 距执行日的天数。
     两者不同：比如执行后过了 10 天但只导入了 4 天数据，days 是 4、daysAfter 是 10。
     做"是否有足够样本"判断要用 days。 */
  const uniqDays = Object.keys(match.reduce(function (a, x) { a[x.date] = 1; return a; }, {})).length;
  return {
    ok: true,
    rows: match,
    days: uniqDays,
    range: [dates[0], dates[dates.length - 1]],
    /* 执行后已过天数 */
    daysAfter: (function () {
      const t0 = new Date(execDate + 'T00:00:00Z');
      const t1 = new Date(dates[dates.length - 1] + 'T00:00:00Z');
      return Math.round((t1 - t0) / 86400000);
    })()
  };
}

/* ================= 对比与判定 ================= */
function evaluateProject(p) {
  p = p || {};
  const s = store.load();
  s.adsProjects = arr(s.adsProjects);
  const proj = s.adsProjects.find(function (x) { return x.id === p.id; });
  if (!proj) return { ok: false, error: '项目不存在' };

  const post = postExecutionData(proj);
  const th = Object.assign({}, DEFAULT_THRESHOLD, proj.threshold || {});

  if (!post.ok) {
    /* 没有执行后数据 → 只更新"是否到期"，不虚构结果 */
    const due = arr(proj.checkpoints).filter(function (c) {
      return c.status === '待检查' && c.dueAt <= new Date().toISOString().slice(0, 10);
    });
    proj.monitor = {
      status: 'waiting',
      message: post.error,
      hint: post.hint,
      execDate: post.execDate || null,
      checkedAt: new Date().toISOString(),
      overdue: due.map(function (c) { return 'D+' + c.day; })
    };
    proj.updatedAt = new Date().toISOString();
    store.save(s);
    return {
      ok: true, status: 'waiting',
      message: post.error, hint: post.hint,
      overdue: proj.monitor.overdue,
      /* 明确告知不会假装有数据 */
      note: '没有执行后的数据，本次不做效果判断'
    };
  }

  /* 有数据：聚合执行后表现，与快照对比 */
  const agg = (function () {
    let imp = 0, clk = 0, sp = 0, sa = 0, od = 0;
    post.rows.forEach(function (x) {
      imp += num(x.impressions, 0);
      clk += num(x.clicks, 0);
      sp += num(x.spend, 0);
      sa += num(x.sales, 0);
      od += num(x.orders, 0);
    });
    return {
      impressions: imp, clicks: clk, spend: sp, sales: sa, orders: od,
      cpc: clk > 0 ? sp / clk : null,
      acos: sa > 0 ? sp / sa : null,
      cvr: clk > 0 ? od / clk : null,
      ctr: imp > 0 ? clk / imp : null,
      days: (function () {
        const d = {}; post.rows.forEach(function (x) { d[x.date] = 1; });
        return Object.keys(d).length;
      })()
    };
  })();

  const base = (proj.baseline && proj.baseline.metrics) || {};
  const before = {
    cpc: num(base.cpc),
    acos: num(base.acos),
    cvr: num(base.cvr),
    ctr: num(base.ctr),
    /* 日均订单是判断"降价有没有把订单搞掉"的关键基线 */
    ordersPerDay: num(base.ordersPerDay),
    spendPerDay: num(base.spendPerDay),
    salesPerDay: num(base.salesPerDay)
  };
  const after = {
    cpc: r2(agg.cpc),
    acos: agg.acos === null ? null : Math.round(agg.acos * 10000) / 10000,
    cvr: agg.cvr === null ? null : Math.round(agg.cvr * 10000) / 10000,
    ctr: agg.ctr === null ? null : Math.round(agg.ctr * 10000) / 10000,
    ordersPerDay: agg.days ? r2(agg.orders / agg.days) : null
  };

  const change = function (a, b) {
    if (a === null || b === null || b === 0) return null;
    return Math.round((a - b) / b * 1000) / 10;
  };
  const delta = {
    cpc: change(after.cpc, before.cpc),
    acos: change(after.acos, before.acos),
    cvr: change(after.cvr, before.cvr),
    orders: (before.ordersPerDay !== null && after.ordersPerDay !== null)
      ? change(after.ordersPerDay, before.ordersPerDay) : null
  };

  /* ---- 判定 ---- */
  const findings = [];
  let level = 'ok';

  const setLevel = function (lv) {
    const rank = { ok: 0, watch: 1, risk: 2 };
    if (rank[lv] > rank[level]) level = lv;
  };

  /* ① 订单是否掉太多（文档核心阈值） */
  if (delta.orders !== null) {
    if (delta.orders <= th.orderDropPct) {
      setLevel('risk');
      findings.push({ kind: 'orderDrop', level: 'risk',
        text: '日均订单下降 ' + Math.abs(delta.orders) + '%，超过风险阈值 ' + Math.abs(th.orderDropPct) + '%' });
    } else if (delta.orders < 0) {
      setLevel('watch');
      findings.push({ kind: 'orderDrop', level: 'watch',
        text: '日均订单下降 ' + Math.abs(delta.orders) + '%，在阈值内但需关注' });
    }
  } else {
    findings.push({ kind: 'noBaseline', level: 'info',
      text: '快照里没有订单基线（执行前未采集日均订单），无法判断订单变化' });
  }

  /* ② 降价项目：CPC 有没有降下来 */
  const isBidProject = arr(proj.tasks).some(function (t) {
    return /竞价|CPC/i.test(t.name || '');
  });
  if (isBidProject && delta.cpc !== null) {
    if (delta.cpc >= th.cpcRisePct) {
      setLevel('risk');
      findings.push({ kind: 'cpcNotDown', level: 'risk',
        text: 'CPC 反而上涨 ' + delta.cpc + '%，降价措施可能未生效（检查是否真的改到广告后台）' });
    } else if (delta.cpc < 0) {
      findings.push({ kind: 'cpcDown', level: 'good',
        text: 'CPC 下降 ' + Math.abs(delta.cpc) + '%，降价生效' });
    }
  }

  /* ③ ACOS 方向 */
  if (delta.acos !== null) {
    if (delta.acos >= th.acosRisePct) {
      setLevel('risk');
      findings.push({ kind: 'acosUp', level: 'risk', text: 'ACOS 上涨 ' + delta.acos + '%' });
    } else if (delta.acos < 0) {
      findings.push({ kind: 'acosDown', level: 'good', text: 'ACOS 下降 ' + Math.abs(delta.acos) + '%' });
    }
  }

  /* ④ 目标达成度 */
  const target = (function () {
    /* 从任务的 goal 文本里抽数字，抽取失败就跳过 */
    const t = arr(proj.tasks).find(function (x) { return /CPC 控制在/.test(x.goal || ''); });
    if (!t) return null;
    const m0 = String(t.goal).match(/¥(\d+(\.\d+)?)/);
    return m0 ? Number(m0[1]) : null;
  })();
  let hit = null;
  if (target !== null && after.cpc !== null) {
    hit = after.cpc <= target;
    const ratio = after.cpc / target;
    findings.push({
      kind: 'target', level: hit ? 'good' : (ratio <= 1 / th.targetHitRatio ? 'watch' : 'info'),
      text: 'CPC ¥' + after.cpc + ' vs 目标 ¥' + target + (hit ? '，已达成' : '，达成 ' + Math.round(1 / ratio * 100) + '%')
    });
    if (!hit && ratio > 1 / th.targetHitRatio) setLevel('watch');
  }

  /* ⑤ 样本量提醒 —— 天数太少时结论不可靠 */
  /* 样本提醒：文档里 D+7 才算"效果评估"，不足 7 天只能算初步观察 */
  const sampleWarning = null;
  if (post.days < 7) {
    findings.push({ kind: 'sample', level: 'info',
      text: '执行后只有 ' + post.days + ' 天数据（D+' + post.days + '），' +
        '按文档节奏 D+7 才做效果评估，当前结论仅供初步观察' });
  }

  /* ---- 推进监控节点 ----
     判断依据是「执行后已经拿到多少天数据」（post.daysAfter），
     而不是真实日历的今天。
     为什么：执行日可能是几天前，报表可能补传历史；用真实今天会导致
     "数据都够了但节点还显示待检查"。反过来，没有数据时也不会误判完成。 */
  arr(proj.checkpoints).forEach(function (c) {
    if (c.status !== '待检查') return;
    /* 只有真的过了这个节点且有数据，才标记完成 */
    if (post.daysAfter >= c.day) {
      c.status = '已完成';
      c.result = 'CPC ' + (after.cpc === null ? '—' : '¥' + after.cpc) +
        '，ACOS ' + (after.acos === null ? '—' : pct(after.acos) + '%') +
        '，判定 ' + ({ ok: '正常', watch: '需观察', risk: '风险预警' })[level];
      c.checkedAt = new Date().toISOString();
      c.snapshot = { cpc: after.cpc, acos: after.acos, cvr: after.cvr, orders: agg.orders, days: post.days };
    }
  });

  proj.monitor = {
    status: level,
    checkedAt: new Date().toISOString(),
    dataRange: post.range,
    daysAfter: post.daysAfter,
    before: before, after: after, delta: delta,
    findings: findings,
    target: target, targetHit: hit,
    threshold: th,
    sampleWarning: sampleWarning
  };

  /* 状态推进：有风险 → 风险预警；全部节点完成 → 待复盘 */
  if (level === 'risk') proj.status = '风险预警';
  else if (arr(proj.checkpoints).every(function (c) { return c.status === '已完成'; })) proj.status = '待复盘';
  else proj.status = '监控中';

  proj.updatedAt = new Date().toISOString();
  proj.logs = arr(proj.logs);
  proj.logs.push({ at: proj.updatedAt, actor: '系统',
    text: '自动检查：' + ({ ok: '正常', watch: '需观察', risk: '风险预警' })[level] +
      '（CPC ' + (after.cpc === null ? '—' : '¥' + after.cpc) +
      '，订单变化 ' + (delta.orders === null ? '无基线' : delta.orders + '%') + '）' });

  store.save(s);

  return {
    ok: true, status: level, project: proj,
    message: ({ ok: '本次调整表现正常', watch: '需要继续观察', risk: '出现风险预警' })[level],
    findings: findings, delta: delta, after: after, before: before,
    dataRange: post.range, daysAfter: post.daysAfter,
    overdue: []
  };
}

/* 批量检查所有运行中的项目（导入数据后或定时任务调用） */
function evaluateAll() {
  const s = store.load();
  const active = arr(s.adsProjects).filter(function (x) {
    return ['监控中', '风险预警'].indexOf(x.status) >= 0;
  });
  const results = active.map(function (p) {
    const r = evaluateProject({ id: p.id });
    return { id: p.id, code: p.code, name: p.name,
      status: r.status || (r.message && /还没有数据/.test(r.message) ? 'waiting' : 'unknown'),
      message: r.message, waiting: r.status === 'waiting' || !!(r.note && /不做效果判断/.test(r.note)),
      findings: r.findings || [] };
  });

  const waiting = results.filter(function (x) { return x.waiting || x.status === 'waiting'; });
  const risk = results.filter(function (x) { return x.status === 'risk'; });
  const ok = results.filter(function (x) { return x.status === 'ok'; });
  const watch = results.filter(function (x) { return x.status === 'watch'; });

  return {
    ok: true, results: results,
    summary: results.length
      ? ('检查 ' + results.length + ' 个运行中项目：' + ok.length + ' 个正常，' +
         watch.length + ' 个需观察，' + risk.length + ' 个风险预警，' +
         waiting.length + ' 个待上传数据')
      : '没有运行中的项目',
    watchCount: watch.length,
    waitingCount: waiting.length, riskCount: risk.length, okCount: ok.length,
    /* 有待上传的，要提示用户上传报表，而不是静默 */
    hint: waiting.length
      ? (waiting.length + ' 个项目缺少执行后的数据，请到「数据接入」上传最新广告报表')
      : null
  };
}

/* 预警列表：给顶部红点 / 消息推送用 */
function alerts() {
  const s = store.load();
  const list = [];
  arr(s.adsProjects).forEach(function (p) {
    if (p.status === '风险预警' && p.monitor) {
      arr(p.monitor.findings).filter(function (f) { return f.level === 'risk'; }).forEach(function (f) {
        list.push({ projectId: p.id, code: p.code, name: p.name, asin: p.asin,
          kind: f.kind, text: f.text, at: p.monitor.checkedAt });
      });
    }
    /* 节点逾期没数据也要提醒 */
    const today = new Date().toISOString().slice(0, 10);
    arr(p.checkpoints).forEach(function (c) {
      if (c.status === '待检查' && c.dueAt < today) {
        list.push({ projectId: p.id, code: p.code, name: p.name,
          kind: 'overdue', text: 'D+' + c.day + ' 检查节点已逾期（应于 ' + c.dueAt + ' 检查），且没有执行后的数据',
          at: c.dueAt });
      }
    });
  });
  return { ok: true, alerts: list, count: list.length };
}

module.exports = { DEFAULT_THRESHOLD, postExecutionData, evaluateProject, evaluateAll, alerts };
