/* 业务核心：促销计划校验、计划不符检测、到手价计算、KPI 汇总、AI 建议 */
'use strict';
const U = require('./util');

const PLAN_TYPES = {
  member: { label: '会员折扣', color: 'purple' },
  coupon: { label: 'Coupon 优惠券', color: 'orange' },
  deal: { label: '限时促销活动', color: 'red' },
  other: { label: '其他促销活动', color: 'blue' }
};
const MISMATCH_TYPES = {
  not_started: '活动未按计划时间生效',
  coupon_early_end: 'Coupon 提前失效',
  member_early_end: '会员折扣提前消失',
  price_diff: '实际促销价格与计划不符',
  deal_early_end: '促销活动提前结束',
  delayed_start: '活动延迟生效'
};
const SEVERITY = { high: '高', medium: '中', low: '低' };
const HANDLE_STATUS = ['待核实', '待处理', '处理中', '已解决', '已忽略'];

/* 到手价：只能用已验证字段，且遵循已验证的叠加规则 */
function calcToHand(priceFields, rule) {
  const price = priceFields && priceFields.price;
  const member = priceFields && priceFields.memberPrice;
  const coupon = priceFields && priceFields.coupon;
  const deal = priceFields && priceFields.deal;

  if (!U.isVerified(price) || price.value === null) {
    return { value: null, status: '待核实', reason: '当前价未通过接口验证' };
  }
  let value = Number(price.value);
  const used = ['当前价 ' + U.money(value, 'JPY')];
  const stackable = !!(rule && rule.verified && rule.memberCouponStackable);

  const memberVal = U.isVerified(member) && U.num(member.value) !== null ? U.num(member.value) : null;
  const couponVal = U.isVerified(coupon) && Array.isArray(coupon.value) && coupon.value.length ? coupon.value[0] : null;
  const dealVerified = U.isVerified(deal) && deal.value !== null;

  if (memberVal !== null && memberVal < value) {
    value = memberVal;
    used.push('会员价 ' + U.money(memberVal, 'JPY'));
  }
  if (couponVal !== null) {
    // coupon 值可能是金额或百分比描述，未明确结构前不自动扣减
    const n = U.num(String(couponVal).replace(/[^\d.]/g, ''));
    if (memberVal !== null && !stackable) {
      return { value: null, status: '待核实', reason: '会员价与 Coupon 叠加规则未验证，不自动计算' };
    }
    if (n === null || /%|OFF|割引|折/i.test(String(couponVal))) {
      return { value: null, status: '待核实', reason: 'Coupon 面额结构未确认（可能为比例），不自动计算' };
    }
    value = Math.max(0, value - n);
    used.push('Coupon ' + U.money(n, 'JPY'));
  }
  if (dealVerified && used.length === 1) {
    // 只有促销描述、无明确可扣金额时不扣减
    return { value: Number(price.value), status: '待核实', reason: '检测到促销活动但无可验证的叠加金额，按当前价展示' };
  }
  return { value: U.round(value, 2), status: '已计算', reason: used.join(' + ') };
}

/* 计划校验：时间冲突、重复、价格合理性 */
function validatePlan(plan, state) {
  const errors = [];
  const asins = (plan.asins || []).map(String);
  if (!asins.length) errors.push('至少选择一个 ASIN');
  if (!plan.site) errors.push('请选择站点');
  if (!PLAN_TYPES[plan.type]) errors.push('促销类型无效');
  if (!plan.startDate || !plan.endDate) errors.push('请填写开始与结束日期');
  if (plan.startDate && plan.endDate && plan.startDate > plan.endDate) errors.push('开始日期晚于结束日期');
  const price = U.num(plan.originalPrice);
  if (price === null || price <= 0) errors.push('原始商品价格必须为正数');
  ['plannedPrice', 'plannedMemberPrice', 'plannedDealPrice'].forEach(k => {
    const v = U.num(plan[k]);
    if (plan[k] !== '' && plan[k] !== null && plan[k] !== undefined && (v === null || v < 0)) errors.push(k + ' 数值无效');
    if (v !== null && price !== null && v > price && k !== 'plannedPrice') errors.push(k + ' 不应高于原始价');
  });
  // 重复计划：同 ASIN + 同类型 + 时间段重叠
  (state.plans || []).forEach(p => {
    if (p.id === plan.id || p.status === 'deleted' || p.status === 'cancelled') return;
    if (p.site !== plan.site || p.type !== plan.type) return;
    const overlap = !(plan.endDate < p.startDate || plan.startDate > p.endDate);
    if (!overlap) return;
    (plan.asins || []).forEach(a => { if ((p.asins || []).indexOf(a) >= 0) errors.push('ASIN ' + a + ' 在 ' + p.startDate + '~' + p.endDate + ' 已有同类型计划'); });
  });
  return { ok: errors.length === 0, errors: U.uniq(errors) };
}

/* 计划不符检测：只有数据已验证才判定异常；未验证一律"数据待核实" */
function detectMismatches(state, today) {
  const day = today || U.today();
  const out = [];
  const plans = (state.plans || []).filter(p => p.status === 'active');
  const snapshots = state.snapshots || [];
  plans.forEach(p => {
    (p.asins || []).forEach(asin => {
      const product = (state.products || []).find(x => x.asin === asin);
      const snaps = snapshots.filter(s => s.asin === asin && s.site === p.site).sort((a, b) => a.date.localeCompare(b.date));
      const inRange = snaps.filter(s => s.date >= p.startDate && s.date <= p.endDate);
      const latest = snaps.length ? snaps[snaps.length - 1] : null;

      if (!snaps.length || !latest || !latest.success) {
        out.push(buildMismatch(p, product, asin, 'not_started', '数据待核实',
          '接口调用失败或无有效快照，无法确认活动是否生效；未据此判定促销失效。', day, '数据待核实'));
        return;
      }
      const f = latest.fields || {};
      const checkField = p.type === 'member' ? f.memberPrice : p.type === 'coupon' ? f.coupon : f.deal;
      if (!U.isVerified(checkField)) {
        out.push(buildMismatch(p, product, asin, 'not_started', '数据待核实',
          '实际活动字段未通过验证，无法确认执行状态；未据此判定促销失效。', day, '数据待核实'));
        return;
      }
      // 生效期内但未生效
      if (day >= p.startDate && day <= p.endDate) {
        const has = checkField.status === 'verified' && checkField.value !== null && !(Array.isArray(checkField.value) && !checkField.value.length);
        if (!has) {
          const type = p.type === 'coupon' ? 'coupon_early_end' : p.type === 'member' ? 'member_early_end' : 'not_started';
          out.push(buildMismatch(p, product, asin, type, 'medium',
            '计划期内未检测到' + PLAN_TYPES[p.type].label + '（数据源返回未检测到），建议人工复核后台。', day, '待核实'));
        } else if (p.plannedPrice && U.isVerified(f.price) && U.num(p.plannedPrice) !== null && Math.abs(U.num(p.plannedPrice) - Number(f.price.value)) > 0.01) {
          out.push(buildMismatch(p, product, asin, 'price_diff', 'medium',
            '计划价 ' + U.money(U.num(p.plannedPrice)) + '，实际检测价 ' + U.money(Number(f.price.value)) + '。', day, '待处理'));
        }
      }
      // 已过结束日期且仍有活动 = 提前结束判定需谨慎，这里只标记核实
      if (day > p.endDate && inRange.length && latest.date >= p.startDate) {
        const still = checkField.status === 'verified' && checkField.value !== null;
        if (still) out.push(buildMismatch(p, product, asin, 'deal_early_end', 'low',
          '计划已于 ' + p.endDate + ' 结束，最近一次采集仍检测到活动，需确认是否已停止。', day, '待核实'));
      }
    });
  });
  return out;
}

function buildMismatch(plan, product, asin, type, severity, desc, day, status) {
  return {
    id: U.id('mm'), asin, sku: product ? product.sku : (plan.sku || ''),
    title: product ? (product.titleSnapshot || '') : '', site: plan.site,
    planId: plan.id, type, typeLabel: MISMATCH_TYPES[type] || type,
    severity, description: desc,
    plannedStart: plan.startDate, plannedEnd: plan.endDate,
    detectedAt: U.now(), lastVerifiedAt: product ? product.lastSuccessAt : null,
    dataSource: 'xydc-mcp', status: status || '待核实',
    handlingNote: '', createdAt: U.now(), date: day
  };
}

/* KPI：全部由业务数据计算 */
function computeKpis(state) {
  const products = state.products || [];
  const plans = (state.plans || []).filter(p => p.status === 'active');
  const mismatches = state.mismatches || [];
  const success = products.filter(p => p.lastSuccessAt).length;
  const pending = mismatches.filter(m => !['已解决', '已忽略'].includes(m.status));
  const toHands = products.map(p => {
    const snap = latestSnapshot(state, p.asin, p.site);
    if (!snap || !snap.success) return null;
    return calcToHand(snap.fields, state.settings.toHandRule).value;
  }).filter(v => v !== null);
  const avg = toHands.length ? U.round(toHands.reduce((a, b) => a + b, 0) / toHands.length, 0) : null;
  const prev = state.lastKpi || {};
  const delta = (cur, base) => (base && base !== 0) ? U.round((cur - base) / Math.abs(base) * 100, 1) : null;
  return {
    monitored: { value: products.length, delta: prev.monitored !== undefined ? delta(products.length, prev.monitored) : null },
    success: { value: success, rate: products.length ? U.round(success / products.length * 100, 1) : null },
    anomalies: { value: pending.length, delta: prev.anomalies !== undefined ? delta(pending.length, prev.anomalies) : null },
    plans: { value: plans.length, active: plans.length },
    mismatch: { value: pending.length },
    avgToHand: { value: avg, currency: state.settings.site === 'JP' ? 'JPY' : 'USD',
      delta: prev.avgToHand !== undefined && avg !== null ? delta(avg, prev.avgToHand) : null,
      sample: toHands.length }
  };
}

function latestSnapshot(state, asin, site) {
  const list = (state.snapshots || []).filter(s => s.asin === asin && (!site || s.site === site)).sort((a, b) => (b.collectedAt || '').localeCompare(a.collectedAt || ''));
  return list[0] || null;
}

/* AI 建议：只基于真实异常与真实字段，原因一律表述为"可能" */
function buildAiAdvice(state) {
  const mismatches = (state.mismatches || []).filter(m => m.status !== '已忽略');
  const groups = {};
  mismatches.forEach(m => {
    const k = m.asin + '|' + m.type;
    if (!groups[k]) groups[k] = { asin: m.asin, sku: m.sku, type: m.typeLabel, count: 0, items: [] };
    groups[k].count++; groups[k].items.push(m);
  });
  const list = Object.keys(groups).map(k => {
    const g = groups[k];
    const m = g.items[0];
    const possible = [];
    if (m.status === '数据待核实') {
      possible.push('接口调用失败或数据源尚未更新');
      possible.push('查询条件（站点 / 日期）与实际不符');
    } else {
      possible.push('活动审核未通过');
      possible.push('活动时间配置错误');
      possible.push('活动尚未生效或已提前结束');
      possible.push('数据源尚未更新');
    }
    return {
      asin: g.asin, sku: g.sku, type: g.type, count: g.count,
      found: '计划 ' + (m.plannedStart || '—') + ' 起' + g.type + '，' + (m.description || ''),
      evidence: '数据来源 ' + (m.dataSource || '—') + '；计划时间 ' + (m.plannedStart || '—') + ' ~ ' + (m.plannedEnd || '—'),
      possible, suggestion: '核对促销后台的审核状态与实际生效时间，并确认数据源更新时间。',
      priority: m.severity === 'high' ? '高' : m.severity === 'medium' ? '中' : '低',
      status: m.status
    };
  });
  return { generatedAt: U.now(), count: list.length, list,
    disclaimer: '以上可能原因仅为待核查假设，未经数据源验证，不作为确定结论。' };
}

function buildReport(state) {
  const k = computeKpis(state);
  const ai = buildAiAdvice(state);
  return {
    date: U.today(), generatedAt: U.now(), source: 'xydc-mcp（真实调用）',
    summary: {
      monitored: k.monitored.value, success: k.success.value, anomalies: k.anomalies.value,
      activePlans: k.plans.value, mismatch: k.mismatch.value
    },
    anomalies: (state.mismatches || []).map(m => ({
      asin: m.asin, sku: m.sku, site: m.site, type: m.typeLabel, description: m.description,
      severity: SEVERITY[m.severity] || m.severity, status: m.status,
      plannedStart: m.plannedStart, plannedEnd: m.plannedEnd, detectedAt: m.detectedAt
    })),
    advice: ai.list, disclaimer: ai.disclaimer
  };
}

module.exports = {
  PLAN_TYPES, MISMATCH_TYPES, SEVERITY, HANDLE_STATUS,
  calcToHand, validatePlan, detectMismatches, computeKpis, buildAiAdvice, buildReport, latestSnapshot
};
