/* 广告优化师 · 优化执行中心
 *
 * 用户文档「06 优化执行」要求：
 *   所有诊断模块生成的优化建议汇总到这里，运营审核、修改、确认执行。
 *   每条建议包含：优化产品/对象/问题来源/发现问题/原因分析/当前参数/建议参数/
 *                 优化目标/风险控制/回退方案/监控周期
 *   并特别要求：**执行前检查不同建议之间是否存在冲突**
 *     「例如商品诊断建议测试优惠券，同时竞价诊断建议降低竞价，
 *       就需要考虑是否应该分阶段执行，避免多个变量同时变化导致后续无法判断效果」
 *
 * 确认执行后自动创建监控项目（进 V3），这里先把项目建好并保存执行前快照。
 */
'use strict';
const store = require('./store');
const U = require('./util');
const core = require('./ads-core');

function arr(x) { return Array.isArray(x) ? x : []; }
function num(x, d) { const n = Number(x); return isFinite(n) ? n : (d === undefined ? null : d); }
function r2(x) { return x === null || x === undefined ? null : Math.round(x * 100) / 100; }
function pct(x) { return x === null || x === undefined ? null : Math.round(x * 1000) / 10; }

/* 建议动作类型：不同动作冲突判定不同 */
const ACTIONS = {
  update_bid: { label: '调整竞价', target: 'bid', impact: 'cost' },
  update_budget: { label: '调整预算', target: 'budget', impact: 'cost' },
  add_negative: { label: '添加否定词', target: 'keyword', impact: 'traffic' },
  add_keyword: { label: '新增精准投放', target: 'keyword', impact: 'traffic' },
  update_placement: { label: '调整广告位溢价', target: 'placement', impact: 'cost' },
  pause_target: { label: '暂停投放', target: 'target', impact: 'traffic' },
  fix_listing: { label: '优化 Listing/价格', target: 'listing', impact: 'conversion' }
};

/* 状态 */
const STATUS = ['待审核', '已采纳', '已执行', '已忽略', '暂不处理'];
const STATUS_TONE = { '待审核': 'orange', '已采纳': 'purple', '已执行': 'green', '已忽略': 'gray', '暂不处理': 'blue' };

/* ================= 从诊断生成建议 =================
 * 输入：诊断结果（ads-data.diagnose 的 items）
 * 输出：可执行的任务卡片
 *
 * 关键原则：没有当前参数（竞价/预算）就不生成"改参数"类建议，
 * 因为不知道改成多少。这类情况只生成"排查/观察"类建议。
 */
function generate(p) {
  p = p || {};
  const items = arr(p.items);
  if (!items.length) return { ok: false, error: '没有诊断结果，请先在「全店诊断」跑一次' };

  const s = store.load();
  s.adsRecs = arr(s.adsRecs);
  const now = new Date().toISOString();
  const targetAcos = num(p.targetAcos, 0.3);
  const created = [];
  const skipped = [];

  items.forEach(function (item) {
    /* 同一对象可能有两条规则都指向"降竞价"（ACOS 超标 + CPC 上涨）。
       如果都给建议，运营看到两个一模一样的"降竞价¥140→¥72"，会以为要改两次。
       这里按动作去重：同对象同 action 只保留优先级最高的那条，其余标注"已合并"。 */
    const seenAction = {};
    const hits = arr(item.hits).slice().sort(function (a, b) {
      const pr = { P0: 0, P1: 1, P2: 2, P3: 3 };
      return (pr[a.priority] === undefined ? 9 : pr[a.priority]) - (pr[b.priority] === undefined ? 9 : pr[b.priority]);
    });
    hits.forEach(function (h) {
      /* 去重：同一对象 + 同一规则 + 同一天，不重复生成 */
      const key = item.key + '|' + h.id;
      const exists = s.adsRecs.find(function (x) {
        return x.dedupKey === key && String(x.at || '').slice(0, 10) === now.slice(0, 10);
      });
      if (exists) { skipped.push({ name: item.name, rule: h.id, reason: '今天已生成过' }); return; }

      const rec = buildRec(item, h, targetAcos, now);
      rec.dedupKey = key;
      if (!rec) { skipped.push({ name: item.name, rule: h.id, reason: '缺少当前参数，无法给出具体改法' }); return; }
      if (seenAction[rec.action]) {
        /* 被合并掉的这条也要把 dedupKey 记下来，否则下次生成时它又"没被去过重"，
           会重新冒出来（真实 bug：第一次合并掉 AD002，第二次它又生成了一条，
           运营看到同一个对象出现两条降竞价建议）。 */
        const merged = Object.assign({}, rec, {
          dedupKey: key,
          status: '已忽略',
          mergedInto: seenAction[rec.action],
          mergedNote: '与 ' + seenAction[rec.action] + ' 是同一种动作，已合并'
        });
        s.adsRecs.unshift(merged);
        skipped.push({ name: item.name, rule: h.id,
          reason: '与 ' + seenAction[rec.action] + ' 是同一种动作，已合并（避免重复执行）' });
        return;
      }
      seenAction[rec.action] = h.id;
      s.adsRecs.unshift(rec);
      created.push(rec);
    });
  });

  s.adsRecs = s.adsRecs.slice(0, 300);
  store.save(s);

  return {
    ok: true, created: created.length, skipped: skipped.length, skippedDetail: skipped,
    recs: created,
    message: created.length
      ? ('生成 ' + created.length + ' 条优化建议' + (skipped.length ? '，' + skipped.length + ' 条未生成（见说明）' : ''))
      : '没有新建议可生成'
  };
}

/* 单条建议的构造：这是最核心的映射逻辑 */
function buildRec(item, hit, targetAcos, now) {
  const m = item.cur || {};
  const base = {
    id: U.id('rec'),
    at: now,
    asin: item.key,
    productName: item.name,
    source: hit.name,           /* 问题来源 */
    ruleId: hit.id,
    priority: hit.priority,
    problem: hit.detail,        /* 发现问题 */
    reason: hit.detail,         /* 原因分析（V1 阶段只给规则判断，不含推测） */
    evidence: arr(hit.evidence),
    status: '待审核',
    before: null, after: null,
    goal: null, risk: null, rollback: null,
    monitorDays: [1, 3, 7, 14],
    action: null, actionLabel: null,
    note: '',
    /* 数据充分性：样本太少时不建议动参数 */
    sampleOk: (item.days || 0) >= 3
  };

  /* --- 按规则映射成具体动作 --- */
  if (hit.id === 'AD004' || hit.id === 'AD003') {
    /* CPC 上涨 / ACOS 超标 → 降竞价。
       目标 CPC 需要客单价和转化率，这里用当前 CPC × 目标ACOS/当前ACOS 估算降幅，
       并明确标注这是估算，不是理论最优值。 */
    const curCpc = m.cpc && m.cpc.value;
    const curAcos = m.acos && m.acos.value;
    if (curCpc === null || curCpc === undefined) return null;
    if (!base.sampleOk) return null;

    let suggest = null;
    let basis = '';
    if (curAcos && curAcos > 0) {
      /* 按 ACOS 超标比例等比降价：简单地假设 CPC 与前 ACOS 同比例影响 */
      const ratio = targetAcos / curAcos;
      suggest = Math.max(1, Math.round(curCpc * ratio));
      basis = '按当前 ACOS ' + pct(curAcos) + '% 与目标 ' + pct(targetAcos) + '% 的比例估算降价幅度';
    } else {
      suggest = Math.round(curCpc * 0.9);
      basis = '无 ACOS 数据，保守降 10%';
    }

    base.action = 'update_bid';
    base.actionLabel = '降低竞价';
    base.before = { cpc: r2(curCpc) };
    base.after = { cpc: suggest };
    base.goal = 'CPC 控制在 ¥' + suggest + ' 以内，ACOS 回落到 ' + pct(targetAcos) + '% 附近';
    base.risk = '日均广告订单下降超过 10% 时复查';
    base.rollback = '恢复到竞价 ¥' + r2(curCpc) + '（或原基础竞价）';
    base.basis = basis;
    base.confidence = 'low';
    base.confidenceNote = '降幅是按 ACOS 比例估算的，实际最优值需要用真实客单价与转化率反推，建议小幅试探而非一次到位';
    base.monitorDays = [1, 3, 7, 14];
    base.watchable = true;   /* 改了参数，值得建项目跟踪效果 */
    return base;
  }

  if (hit.id === 'AD001' || hit.id === 'AD002') {
    /* 销售下降 → 先排查，不盲目改参数 */
    base.action = 'fix_listing';
    base.actionLabel = '排查转化因素（不改参数）';
    base.before = { acos: m.acos ? r2(m.acos.value) : null };
    base.after = null;
    base.goal = '先确认是价格/评分/竞品/库存哪个因素，再决定是否调整';
    base.risk = '盲目降价或改竞价可能让损失扩大';
    base.rollback = '无需回退（不改参数）';
    base.confidence = 'medium';
    base.confidenceNote = '报表只能证明"变差了"，不能证明"为什么"。竞品降价、评分变化、库存需接入对应数据源确认';
    /* 排查类没有可量化的参数变更，建"监控项目"没有意义（改什么都不知道）。
       这类只作为待办提醒，不创建项目。 */
    base.watchable = false;
    return base;
  }

  if (hit.id === 'AD006' || hit.id === 'AD005') {
    /* CTR / CVR 下降 → 优化 Listing，不改广告参数 */
    base.action = 'fix_listing';
    base.actionLabel = '优化 Listing（主图/价格/评论）';
    base.before = { ctr: m.ctr ? r2(m.ctr.pct) : null, cvr: m.cvr ? r2(m.cvr.pct) : null };
    base.after = null;
    base.goal = hit.id === 'AD006' ? 'CTR 回到下降前水平' : 'CVR 回到下降前水平';
    base.risk = 'Listing 改动后需要重新观察转化，短期内 CVR 可能继续波动';
    base.rollback = '保存修改前的文案与主图，必要时恢复';
    base.confidence = 'medium';
    base.confidenceNote = '需结合主图、价格、评分变化判断，单看报表无法定位具体原因';
    /* Listing 改动不在广告后台，无法用广告报表衡量 → 不建广告监控项目 */
    base.watchable = false;
    return base;
  }

  if (hit.id === 'AD007') {
    base.action = 'update_budget';
    base.actionLabel = '检查预算是否被耗尽';
    base.before = { impressions: m.impressions };
    base.after = null;
    base.goal = '确认是否因预算耗尽导致曝光下降';
    base.risk = '如果是竞争加剧导致的曝光下降，加预算只会推高 CPC';
    base.rollback = '恢复原预算';
    base.confidence = 'low';
    base.watchable = false;
    return base;
  }

  if (hit.id === 'AD010') {
    /* 正向：建议扩量 */
    base.action = 'update_budget';
    base.actionLabel = '考虑扩大投放（正向复盘）';
    base.before = { acos: m.acos ? r2(m.acos.value) : null };
    base.after = null;
    base.goal = '在 ACOS 可控前提下放量';
    base.risk = '放量后 ACOS 可能升高，需监控边际效率';
    base.rollback = '恢复到原预算';
    base.confidence = 'medium';
    base.status = '待审核';
    base.watchable = true;
    return base;
  }

  /* 其他规则：仅作观察项 */
  base.action = 'pause_target';
  base.actionLabel = '复查该对象';
  base.confidence = 'low';
  base.watchable = false;
  return base;
}

/* ================= 冲突检测 =================
 * 文档明确要求：执行前检查建议之间是否冲突。
 * 三类冲突：
 *   1) 同一对象同时"降竞价"和"加预算" —— 变量混杂，无法归因
 *   2) 同一对象同时"加否定词"和"加精准投放" —— 可能互相抵消
 *   3) 同一对象有"排查类"建议时又改参数 —— 先排查再动
 */
function detectConflicts(recs) {
  const list = arr(recs);
  const conflicts = [];
  const byObj = {};
  list.forEach(function (r) {
    byObj[r.asin] = byObj[r.asin] || [];
    byObj[r.asin].push(r);
  });

  Object.keys(byObj).forEach(function (asin) {
    const group = byObj[asin];
    const name = group[0].productName || asin;
    const acts = group.map(function (r) { return r.action; });

    /* ① 降竞价 + 加预算 */
    const hasBid = acts.indexOf('update_bid') >= 0;
    const hasBudget = acts.indexOf('update_budget') >= 0;
    if (hasBid && hasBudget) {
      conflicts.push({
        type: 'mixVariables', level: 'high', asin: asin, name: name,
        message: name + ' 同时有「降低竞价」和「调整预算」两条建议',
        advice: '两个变量同时改，事后无法判断是哪一个起的作用。建议先执行降竞价，观察 7 天后再动预算',
        involved: group.filter(function (r) { return ['update_bid', 'update_budget'].indexOf(r.action) >= 0; })
          .map(function (r) { return r.id; })
      });
    }

    /* ② 否定词 + 新增精准 */
    const hasNeg = acts.indexOf('add_negative') >= 0;
    const hasAdd = acts.indexOf('add_keyword') >= 0;
    if (hasNeg && hasAdd) {
      conflicts.push({
        type: 'offset', level: 'mid', asin: asin, name: name,
        message: name + ' 同时有「添加否定词」和「新增精准投放」',
        advice: '先确认否定的词与新增的词不是同一批，否则会互相抵消',
        involved: group.filter(function (r) { return ['add_negative', 'add_keyword'].indexOf(r.action) >= 0; })
          .map(function (r) { return r.id; })
      });
    }

    /* ③ 排查类 + 改参数 */
    const hasFix = acts.indexOf('fix_listing') >= 0;
    if (hasFix && (hasBid || hasBudget)) {
      conflicts.push({
        type: 'order', level: 'mid', asin: asin, name: name,
        message: name + ' 既有「先排查转化因素」又有「调整竞价/预算」',
        advice: '建议先排查（价格/评分/竞品/库存），确认不是转化问题再动广告参数。否则可能白花钱',
        involved: group.filter(function (r) { return ['fix_listing', 'update_bid', 'update_budget'].indexOf(r.action) >= 0; })
          .map(function (r) { return r.id; })
      });
    }

    /* ④ 样本不足仍要改参数 */
    group.forEach(function (r) {
      if (!r.sampleOk && ['update_bid', 'update_budget'].indexOf(r.action) >= 0) {
        conflicts.push({
          type: 'sample', level: 'mid', asin: asin, name: name,
          message: name + ' 数据天数不足，不建议现在就调参数',
          advice: '样本太少时调整，效果无法归因。建议再观察几天',
          involved: [r.id]
        });
      }
    });
  });

  return {
    ok: true, conflicts: conflicts,
    highCount: conflicts.filter(function (c) { return c.level === 'high'; }).length,
    note: conflicts.length
      ? ('发现 ' + conflicts.length + ' 处冲突，建议按提示顺序执行')
      : '没有发现建议冲突'
  };
}

/* ================= 列表 ================= */
function list(p) {
  p = p || {};
  const s = store.load();
  /* 被合并的建议只是去重用的锚点，不该出现在列表里干扰运营；
     需要追溯时可以传 includeMerged:true 查看。 */
  let rows = arr(s.adsRecs).filter(function (x) { return p.includeMerged || !x.mergedInto; });
  if (p.status && p.status !== '全部') rows = rows.filter(function (x) { return x.status === p.status; });
  if (p.priority && p.priority !== '全部') rows = rows.filter(function (x) { return x.priority === p.priority; });

  const visible = arr(s.adsRecs).filter(function (x) { return !x.mergedInto; });
  const counts = { '全部': visible.length };
  STATUS.forEach(function (k) {
    counts[k] = visible.filter(function (x) { return x.status === k; }).length;
  });

  /* 只对"待审核"的做冲突检测，已处理的不再提示 */
  const pending = rows.filter(function (x) { return x.status === '待审核'; });
  const cf = detectConflicts(pending);

  return {
    ok: true, rows: rows, counts: counts, statuses: STATUS, tone: STATUS_TONE,
    conflicts: cf.conflicts, conflictNote: cf.note,
    actions: Object.keys(ACTIONS).map(function (k) {
      return { key: k, label: ACTIONS[k].label };
    })
  };
}

/* 改建议（运营可以修改建议参数、加备注） */
function update(p) {
  p = p || {};
  const s = store.load();
  s.adsRecs = arr(s.adsRecs);
  const r = s.adsRecs.find(function (x) { return x.id === p.id; });
  if (!r) return { ok: false, error: '建议不存在' };

  const now = new Date().toISOString();
  const log = [];
  if (p.status && p.status !== r.status) {
    if (STATUS.indexOf(p.status) < 0) return { ok: false, error: '状态不存在：' + p.status };
    log.push('状态 ' + r.status + ' → ' + p.status);
    r.status = p.status;
  }
  if (p.after && typeof p.after === 'object') {
    log.push('修改建议参数：' + JSON.stringify(r.after) + ' → ' + JSON.stringify(p.after));
    r.after = Object.assign({}, r.after || {}, p.after);
    r.edited = true;
  }
  if (p.note !== undefined && p.note !== r.note) {
    r.note = p.note;
    log.push('备注已更新');
  }
  if (p.monitorDays && Array.isArray(p.monitorDays)) r.monitorDays = p.monitorDays;

  r.updatedAt = now;
  r.logs = arr(r.logs);
  if (log.length) r.logs.push({ at: now, actor: '我', text: log.join('；') });
  store.save(s);
  return { ok: true, rec: r };
}

/* ================= 确认执行 → 创建监控项目 =================
 * 文档要求：区分执行方式。
 *   仅生成建议 → 不启动监控
 *   API/Bulk/手动 → 确认后才启动
 * 这里保守处理：必须显式传 executed=true 才建项目，
 * 避免"只是下载了建议"就开始算效果。
 */
function execute(p) {
  p = p || {};
  const ids = arr(p.ids);
  if (!ids.length) return { ok: false, error: '没有选中要执行的建议' };

  const s = store.load();
  s.adsRecs = arr(s.adsRecs);
  s.adsProjects = arr(s.adsProjects);
  const now = new Date().toISOString();

  const picked = ids.map(function (id) {
    return s.adsRecs.find(function (x) { return x.id === id; });
  }).filter(Boolean);

  if (!picked.length) return { ok: false, error: '选中的建议都不存在' };

  /* 只对"改了参数"的建议建监控项目。
     排查类/Listing 类建议没有可量化的广告参数变更，建项目无法衡量效果，
     硬建会产出一堆永远"待检查"的空项目。 */
  const watchable = picked.filter(function (x) { return x.watchable; });
  const notWatchable = picked.filter(function (x) { return !x.watchable; });
  if (!watchable.length) {
    return { ok: false,
      error: '选中的建议都属于「排查类」，没有可量化的参数变更',
      hint: '这类建议请按提示先排查价格/评分/竞品/库存，确认后再回来调整参数。' +
        '监控项目只对"改了竞价/预算"这类操作有意义。',
      notWatchable: notWatchable.map(function (x) { return { id: x.id, name: x.actionLabel }; }) };
  }

  /* 执行前再查一次冲突：有高危冲突就拦住，让运营确认 */
  const cf = detectConflicts(watchable.filter(function (x) { return x.status !== '已执行'; }));
  if (cf.highCount > 0 && !p.ignoreConflicts) {
    return { ok: false, error: '存在 ' + cf.highCount + ' 处高危冲突，请先处理',
      conflicts: cf.conflicts.filter(function (c) { return c.level === 'high'; }),
      hint: '同一对象不要同时改多个变量，否则事后无法判断效果来源。也可以强制执行（ignoreConflicts）' };
  }

  /* 按 ASIN 聚合成项目：同一次优化里的多个任务挂在一个项目下 */
  const byAsin = {};
  watchable.forEach(function (r) {
    byAsin[r.asin] = byAsin[r.asin] || [];
    byAsin[r.asin].push(r);
  });

  const projects = [];
  Object.keys(byAsin).forEach(function (asin) {
    const recs = byAsin[asin];
    const projId = U.id('adp');
    const proj = {
      id: projId,
      code: 'AD-' + now.slice(0, 10).replace(/-/g, '') + '-' + String(s.adsProjects.length + projects.length + 1).padStart(3, '0'),
      name: (recs[0].productName || asin) + ' ' + recs[0].actionLabel,
      asin: asin,
      productName: recs[0].productName,
      type: recs[0].actionLabel,
      status: '监控中',
      createdAt: now,
      executedAt: now,
      owner: p.owner || '',
      /* 执行前快照：文档要求"不能被新导入的数据覆盖" */
      baseline: (function () {
        const c = recs[0];
        /* 关键：快照必须来自**执行前的真实经营数据**（adsDaily），
           不能只用建议卡片里的参数。之前只存了 before 里的 cpc/acos，
           结果订单基线是空的 —— 而"订单有没有掉"恰恰是文档里最重要的风险指标，
           没有基线就没法判断调整是不是把订单搞掉了。 */
        const raw = arr(s.adsDaily).filter(function (x) {
          return x.date <= now.slice(0, 10) &&
            (x.asin === asin || x.campaignId === asin || x.campaignName === recs[0].productName);
        });
        const agg = (function () {
          let imp = 0, clk = 0, sp = 0, sa = 0, od = 0;
          raw.forEach(function (x) {
            imp += Number(x.impressions) || 0;
            clk += Number(x.clicks) || 0;
            sp += Number(x.spend) || 0;
            sa += Number(x.sales) || 0;
            od += Number(x.orders) || 0;
          });
          const days = (function () {
            const d = {}; raw.forEach(function (x) { d[x.date] = 1; }); return Object.keys(d).length;
          })();
          return {
            impressions: imp, clicks: clk, spend: sp, sales: sa, orders: od, days: days,
            cpc: clk > 0 ? Math.round(sp / clk * 100) / 100 : null,
            acos: sa > 0 ? Math.round(sp / sa * 10000) / 10000 : null,
            cvr: clk > 0 ? Math.round(od / clk * 10000) / 10000 : null,
            ctr: imp > 0 ? Math.round(clk / imp * 10000) / 10000 : null,
            ordersPerDay: days ? Math.round(od / days * 100) / 100 : null,
            spendPerDay: days ? Math.round(sp / days * 100) / 100 : null,
            salesPerDay: days ? Math.round(sa / days * 100) / 100 : null
          };
        })();

        const missing = [];
        if (!agg.days) missing.push('执行前订单/花费基线（该对象在执行日前没有数据）');
        if (c.before && c.before.cpc === undefined && agg.cpc === null) missing.push('竞价参数');
        ['售价', '评分', '竞品价', '库存', '自然排名', '广告排名'].forEach(function (x) {
          missing.push(x);
        });

        return {
          at: now,
          /* 完整经营基线：执行后对比全靠这个 */
          metrics: {
            cpc: c.before && c.before.cpc !== undefined ? c.before.cpc : agg.cpc,
            acos: agg.acos !== null ? agg.acos : (c.before && c.before.acos !== undefined ? c.before.acos : null),
            ctr: agg.ctr !== null ? agg.ctr : (c.before && c.before.ctr !== undefined ? c.before.ctr : null),
            cvr: agg.cvr !== null ? agg.cvr : (c.before && c.before.cvr !== undefined ? c.before.cvr : null),
            orders: agg.orders, ordersPerDay: agg.ordersPerDay,
            spend: agg.spend, spendPerDay: agg.spendPerDay,
            sales: agg.sales, salesPerDay: agg.salesPerDay,
            impressions: agg.impressions, clicks: agg.clicks,
            days: agg.days
          },
          params: {
            bid: c.before && c.before.cpc !== undefined ? c.before.cpc : null
          },
          /* 未采集的必须列出来，不能假装有 */
          missing: missing
        };
      })(),
      /* 任务列表：一个项目可含多条任务 */
      tasks: recs.map(function (r) {
        return {
          id: r.id, name: r.actionLabel, source: r.source,
          before: r.before, after: r.after, goal: r.goal,
          risk: r.risk, rollback: r.rollback,
          monitorDays: r.monitorDays || [1, 3, 7, 14]
        };
      }),
      /* 监控节点：按 D+1/3/7/14 生成待检查点 */
      checkpoints: (recs[0].monitorDays || [1, 3, 7, 14]).map(function (d) {
        const t = new Date(now);
        t.setDate(t.getDate() + d);
        return { day: d, dueAt: t.toISOString().slice(0, 10), status: '待检查', result: null };
      }),
      logs: [
        { at: now, actor: '我', text: '确认执行 ' + recs.length + ' 条优化任务，创建监控项目' },
        { at: now, actor: '系统', text: '已保存执行前快照（' + recs.length + ' 条任务）' }
      ]
    };

    /* 建议标为已执行 */
    recs.forEach(function (r) {
      r.status = '已执行';
      r.executedAt = now;
      r.projectId = projId;
      r.logs = arr(r.logs);
      r.logs.push({ at: now, actor: '我', text: '已确认执行，项目 ' + proj.code });
    });

    s.adsProjects.unshift(proj);
    projects.push(proj);
  });

  store.save(s);
  return {
    ok: true, projects: projects,
    executed: watchable.length,
    skippedNotWatchable: notWatchable.length,
    message: '已确认执行 ' + watchable.length + ' 条，创建 ' + projects.length + ' 个监控项目' +
      (notWatchable.length ? '；' + notWatchable.length + ' 条排查类建议未建项目（无参数变更，无法用报表衡量）' : ''),
    note: '监控项目会在 D+1 / D+3 / D+7 / D+14 提醒检查。执行前快照已保存，不会被后续导入覆盖。'
  };
}

/* 忽略 / 暂不处理 */
function dismiss(p) {
  p = p || {};
  const ids = arr(p.ids);
  const s = store.load();
  s.adsRecs = arr(s.adsRecs);
  const now = new Date().toISOString();
  const status = p.status || '已忽略';
  let n = 0;
  ids.forEach(function (id) {
    const r = s.adsRecs.find(function (x) { return x.id === id; });
    if (!r) return;
    r.status = status;
    r.updatedAt = now;
    r.logs = arr(r.logs);
    r.logs.push({ at: now, actor: '我', text: '标记为 ' + status + (p.note ? '（' + p.note + '）' : '') });
    n++;
  });
  store.save(s);
  return { ok: true, count: n };
}

module.exports = { ACTIONS, STATUS, STATUS_TONE, generate, buildRec, detectConflicts,
  list, update, execute, dismiss };
