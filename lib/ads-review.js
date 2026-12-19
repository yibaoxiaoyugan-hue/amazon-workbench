/* 广告优化师 · 效果复盘与知识沉淀（V4）
 *
 * 用户文档「⑧ 效果复盘」要求：
 *   「复盘模块不仅记录最终数据，还要记录整个决策过程。」
 *   模板十项：项目背景/原始问题/原因判断/执行操作/效果对比/外部影响/
 *             最终结论/可复用经验/适用范围/注意事项
 *   结论四类：验证有效 / 未达预期 / 证据不足 / 已回退
 *   并强调：**运营确认后**才进知识库。
 *
 * 「⑨ 知识库」要求：
 *   下次遇到相似问题时，Agent 能自动检索历史经验。
 *   示例：「在历史广告项目中发现3个相似案例，其中2次降低10%基础竞价后，
 *          广告成本下降且订单基本稳定。」
 *
 * 所以这里做两件事：
 *   1) 从项目数据自动生成复盘草稿（数据部分自动填，判断部分留给运营）
 *   2) 存成可检索的案例，按「问题类型 + 站点 + 品类」检索相似案例
 */
'use strict';
const store = require('./store');
const U = require('./util');

function arr(x) { return Array.isArray(x) ? x : []; }
function num(x, d) { const n = Number(x); return isFinite(n) ? n : (d === undefined ? null : d); }
function r2(x) { return x === null || x === undefined ? null : Math.round(x * 100) / 100; }
function pct(x) { return x === null || x === undefined ? null : Math.round(x * 1000) / 10; }

const VERDICT = {
  effective: { key: 'effective', label: '验证有效', tone: 'green', next: '保留调整，提取成功经验' },
  underperformed: { key: 'underperformed', label: '未达预期', tone: 'orange', next: '重新分析，制定下一轮方案' },
  insufficient: { key: 'insufficient', label: '证据不足', tone: 'gray', next: '延长观察周期或补充数据' },
  reverted: { key: 'reverted', label: '已回退', tone: 'red', next: '保存失败原因及恢复结果' }
};

/* ================= 从项目生成复盘草稿 =================
 * 原则：数据部分（效果对比、时间线）自动填；判断部分（原因、经验）留空让运营写，
 * 因为"为什么有效/无效"报表算不出来，编出来的经验害人。
 */
function draft(p) {
  p = p || {};
  const s = store.load();
  const proj = arr(s.adsProjects).find(function (x) { return x.id === (p && p.id); });
  if (!proj) return { ok: false, error: '项目不存在' };

  const mon = proj.monitor || {};
  if (!mon.status || mon.status === 'waiting') {
    return { ok: false,
      error: '这个项目还没有可用的监控数据',
      hint: '先导入执行后的报表完成检查，再来做复盘。没有数据时的复盘没有意义。' };
  }

  const b = mon.before || {}, a = mon.after || {}, d = mon.delta || {};

  /* 自动结论：只在证据足够时下判断，否则明确说证据不足 */
  const days = mon.daysAfter || 0;
  const autoVerdict = (function () {
    if (days < 7) return { key: 'insufficient', reason: '执行后仅 ' + days + ' 天数据，不足 7 天' };
    const cpcOk = d.cpc !== null && d.cpc < 0;
    const orderOk = d.orders !== null && d.orders > -10;
    const acosOk = d.acos !== null && d.acos < 0;
    if (cpcOk && orderOk && acosOk) return { key: 'effective', reason: 'CPC 与 ACOS 均下降，订单未明显受损' };
    if (cpcOk && !orderOk) return { key: 'underperformed', reason: 'CPC 降下来了，但订单下降超过阈值' };
    if (!cpcOk && orderOk) return { key: 'reverted', reason: '降价没生效（CPC 未降），订单未变' };
    return { key: 'underperformed', reason: '指标未朝预期方向变化' };
  })();

  return {
    ok: true,
    project: {
      id: proj.id, code: proj.code, name: proj.name, asin: proj.asin, site: proj.site || '',
      type: proj.type, executedAt: proj.executedAt, owner: proj.owner
    },
    /* 十项模板，能自动填的填上，填不了的标 needInput */
    report: {
      background: {
        label: '项目背景',
        auto: '针对 ' + (proj.productName || proj.asin) + ' 的' + proj.type + '优化，' +
          '于 ' + String(proj.executedAt || '').slice(0, 10) + ' 执行，共 ' + arr(proj.tasks).length + ' 项任务。',
        needInput: false
      },
      originalIssue: {
        label: '原始问题',
        auto: arr(proj.tasks).map(function (t) { return t.name + '（来源：' + t.source + '）'; }).join('；'),
        needInput: false
      },
      causeJudgement: {
        label: '原因判断',
        auto: arr(proj.tasks).map(function (t) { return t.goal || ''; }).filter(Boolean).join('；'),
        needInput: true,
        hint: '当时认为是什么导致问题？这条报表给不出来，需要你补充'
      },
      execution: {
        label: '执行操作',
        auto: arr(proj.tasks).map(function (t) {
          const before = t.before && t.before.cpc !== undefined ? '¥' + t.before.cpc : '—';
          const after = t.after && t.after.cpc !== undefined ? '¥' + t.after.cpc : '不改';
          return t.name + '：' + before + ' → ' + after;
        }).join('；'),
        needInput: false
      },
      effect: {
        label: '效果对比',
        auto: 'CPC ' + (b.cpc === null ? '—' : '¥' + b.cpc) + ' → ' + (a.cpc === null ? '—' : '¥' + a.cpc) +
          '（' + (d.cpc === null ? '—' : d.cpc + '%') + '）；' +
          'ACOS ' + (b.acos === null ? '—' : pct(b.acos) + '%') + ' → ' + (a.acos === null ? '—' : pct(a.acos) + '%') +
          '（' + (d.acos === null ? '—' : d.acos + '%') + '）；' +
          '日均订单 ' + (b.ordersPerDay === null ? '—' : b.ordersPerDay) + ' → ' +
          (a.ordersPerDay === null ? '—' : a.ordersPerDay) +
          '（' + (d.orders === null ? '—' : d.orders + '%') + '）',
        needInput: false,
        dataRange: mon.dataRange, daysAfter: mon.daysAfter
      },
      externalFactors: {
        label: '外部影响',
        auto: '',
        needInput: true,
        hint: '竞品是否降价/促销、平台活动、自身价格与库存变化。' +
          '这些系统没接入对应数据源，不知道就不能编。'
      },
      conclusion: {
        label: '最终结论',
        auto: VERDICT[autoVerdict.key].label,
        autoKey: autoVerdict.key,
        autoReason: autoVerdict.reason,
        needInput: true,
        hint: '系统给的是基于数据的初步判断，最终结论请你确认或修改'
      },
      reusable: {
        label: '可复用经验',
        auto: '',
        needInput: true,
        hint: '下次遇到类似情况，可以照做什么'
      },
      scope: {
        label: '适用范围',
        auto: (proj.site || '本站点') + '、' + (proj.type || '') + '类优化',
        needInput: true,
        hint: '这份经验在哪些站点/品类/推广阶段适用'
      },
      caution: {
        label: '注意事项',
        auto: '',
        needInput: true,
        hint: '哪些情况下不适用（例如新品期、清库存期、大促期）'
      }
    },
    /* 返回完整结论对象，界面要用 label/tone */
    verdict: Object.assign({}, VERDICT[autoVerdict.key], { reason: autoVerdict.reason }),
    findings: arr(mon.findings),
    /* 建议结论（供界面预选） */
    suggested: autoVerdict.key,
    evidence: {
      before: b, after: a, delta: d,
      threshold: mon.threshold,
      checkpoints: arr(proj.checkpoints)
    }
  };
}

/* ================= 保存复盘 ================= */
function save(p) {
  p = p || {};
  const s = store.load();
  s.adsProjects = arr(s.adsProjects);
  s.adsReviews = arr(s.adsReviews);

  const proj = s.adsProjects.find(function (x) { return x.id === p.projectId; });
  if (!proj) return { ok: false, error: '项目不存在' };
  if (!p.verdict || !VERDICT[p.verdict]) {
    return { ok: false, error: '请选择复盘结论（验证有效 / 未达预期 / 证据不足 / 已回退）' };
  }

  const now = new Date().toISOString();
  /* 一条项目只保留一份复盘，重复保存则覆盖（避免同一项目堆多份互相矛盾的复盘） */
  const exist = s.adsReviews.find(function (x) { return x.projectId === proj.id; });
  const rec = {
    id: exist ? exist.id : U.id('rev'),
    projectId: proj.id,
    code: proj.code,
    name: proj.name,
    asin: proj.asin,
    site: proj.site || '',
    type: proj.type,
    /* 十项模板内容 */
    fields: p.fields || {},
    verdict: p.verdict,
    verdictLabel: VERDICT[p.verdict].label,
    /* 知识库检索用的标签 */
    tags: {
      ruleIds: arr(p.ruleIds),
      action: proj.type,
      site: proj.site || '',
      category: p.category || '',
      stage: p.stage || ''
    },
    /* 效果数字留档，便于以后统计"这类调整成功率" */
    outcome: p.outcome || null,
    confirmed: false,          /* 运营确认后才进知识库 */
    createdAt: exist ? exist.createdAt : now,
    updatedAt: now
  };
  if (exist) Object.assign(exist, rec);
  else s.adsReviews.unshift(rec);

  /* 项目状态：复盘完成 */
  if (p.markDone !== false) {
    proj.status = '已完成';
    proj.reviewId = rec.id;
    proj.updatedAt = now;
    proj.logs = arr(proj.logs);
    proj.logs.push({ at: now, actor: '我', text: '已提交复盘：' + VERDICT[p.verdict].label });
  }
  store.save(s);
  return { ok: true, review: rec, message: '复盘已保存' };
}

/* 运营确认 → 进知识库 */
function confirm(p) {
  p = p || {};
  const s = store.load();
  s.adsReviews = arr(s.adsReviews);
  const r = s.adsReviews.find(function (x) { return x.id === (p && p.id); });
  if (!r) return { ok: false, error: '复盘不存在' };
  /* 进入知识库前必须有关键经验，否则检索到也没用 */
  const f = r.fields || {};
  if (!(f.reusable && String(f.reusable).trim())) {
    return { ok: false,
      error: '「可复用经验」不能为空',
      hint: '知识库要有可复用的结论才有意义。如果这次没总结出经验，可以先不纳入。' };
  }
  r.confirmed = true;
  r.confirmedAt = new Date().toISOString();
  s.adsKnowledge = arr(s.adsKnowledge);
  const k = {
    id: U.id('kb'),
    reviewId: r.id,
    projectId: r.projectId,
    code: r.code,
    title: (r.name || '') + ' · ' + r.verdictLabel,
    verdict: r.verdict, verdictLabel: r.verdictLabel,
    tags: r.tags,
    /* 检索时最常引用的是这两段 */
    summary: (f.causeJudgement || '') + '｜' + (f.effect || ''),
    experience: f.reusable || '',
    caution: f.caution || '',
    scope: f.scope || '',
    outcome: r.outcome,
    at: r.confirmedAt
  };
  const dup = s.adsKnowledge.find(function (x) { return x.reviewId === r.id; });
  if (dup) Object.assign(dup, k);
  else s.adsKnowledge.unshift(k);
  store.save(s);
  return { ok: true, knowledge: k, message: '已纳入广告知识库' };
}

function reject(p) {
  p = p || {};
  const s = store.load();
  s.adsReviews = arr(s.adsReviews);
  const r = s.adsReviews.find(function (x) { return x.id === (p && p.id); });
  if (!r) return { ok: false, error: '复盘不存在' };
  r.confirmed = false;
  r.rejectedAt = new Date().toISOString();
  r.rejectReason = p.reason || '';
  store.save(s);
  return { ok: true, message: '已标记为不纳入知识库' };
}

/* ================= 列表 ================= */
function list(p) {
  p = p || {};
  const s = store.load();
  let rows = arr(s.adsReviews);
  if (p.verdict && p.verdict !== '全部') rows = rows.filter(function (x) { return x.verdict === p.verdict; });

  const counts = { '全部': arr(s.adsReviews).length, '已纳入': 0 };
  Object.keys(VERDICT).forEach(function (k) {
    counts[k] = arr(s.adsReviews).filter(function (x) { return x.verdict === k; }).length;
  });
  counts['已纳入'] = arr(s.adsReviews).filter(function (x) { return x.confirmed; }).length;

  /* 待复盘的项目：状态是待复盘但还没有复盘记录 */
  const pending = arr(s.adsProjects).filter(function (pj) {
    return pj.status === '待复盘' && !arr(s.adsReviews).some(function (r) { return r.projectId === pj.id; });
  });

  return {
    ok: true, rows: rows, counts: counts, verdicts: VERDICT,
    pending: pending.map(function (x) {
      return { id: x.id, code: x.code, name: x.name, asin: x.asin,
        status: x.status, monitor: x.monitor ? x.monitor.status : null };
    }),
    knowledgeCount: arr(s.adsKnowledge).length
  };
}

/* ================= 知识检索 =================
 * 文档示例：当前产品 CPC 上涨时，找出历史相似案例。
 * 检索维度：问题类型（规则 ID）优先，再看动作类型/站点/品类。
 */
function searchKnowledge(p) {
  p = p || {};
  const s = store.load();
  const kb = arr(s.adsKnowledge);
  if (!kb.length) {
    return { ok: true, hits: [], count: 0,
      message: '知识库里还没有案例。完成几个项目的复盘并纳入知识库后，这里就能检索到历史经验。' };
  }

  const qRule = p.ruleId || '';
  const qAction = p.action || '';
  const qSite = p.site || '';

  const scored = kb.map(function (k) {
    let score = 0;
    const reasons = [];
    if (qRule && arr(k.tags && k.tags.ruleIds).indexOf(qRule) >= 0) { score += 5; reasons.push('同一问题类型（' + qRule + '）'); }
    if (qAction && k.tags && k.tags.action === qAction) { score += 3; reasons.push('同类优化动作'); }
    if (qSite && k.tags && k.tags.site === qSite) { score += 2; reasons.push('同一站点'); }
    /* 关键词兜底：经验文本里出现查询词 */
    if (p.keyword && ((k.experience || '') + (k.summary || '')).indexOf(p.keyword) >= 0) {
      score += 1; reasons.push('经验含「' + p.keyword + '」');
    }
    return { k: k, score: score, reasons: reasons };
  }).filter(function (x) { return x.score > 0; })
    .sort(function (a, b) { return b.score - a.score; });

  const hits = scored.slice(0, 5).map(function (x) {
    return Object.assign({}, x.k, { matchScore: x.score, matchReasons: x.reasons });
  });

  /* 按文档口吻给一句可读的结论 */
  let message = '';
  if (hits.length) {
    const eff = hits.filter(function (h) { return h.verdict === 'effective'; });
    message = '在历史广告项目中发现 ' + hits.length + ' 个相似案例' +
      (eff.length ? '，其中 ' + eff.length + ' 次验证有效' : '') +
      '。' + (hits[0].experience ? '参考经验：' + hits[0].experience : '');
  } else {
    message = '没有找到相似案例。这可能是新类型的问题，处理完后建议做复盘沉淀。';
  }

  return { ok: true, hits: hits, count: hits.length, message: message };
}

function knowledge(p) {
  const s = store.load();
  return { ok: true, items: arr(s.adsKnowledge), count: arr(s.adsKnowledge).length };
}

module.exports = { VERDICT, draft, save, confirm, reject, list, searchKnowledge, knowledge };
