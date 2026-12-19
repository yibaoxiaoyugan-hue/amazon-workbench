/* 活动日历：真实促销计划 + 巡检实测的排期、截止提醒与执行偏差 */
'use strict';
const store = require('./store');
const U = require('./util');
const holidays = require('./holidays');

function arr(x) { return Array.isArray(x) ? x : []; }
function ymd(x) { return x ? String(x).slice(0, 10) : ''; }
function parseDay(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''));
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}
function dstr(d) {
  const p = function (n) { return n < 10 ? '0' + n : String(n); };
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
function daysBetween(a, b) {
  const x = parseDay(a), y = parseDay(b);
  if (!x || !y) return null;
  return Math.round((y - x) / 86400000);
}
const TYPE_LABEL = { member: '会员折扣', coupon: 'Coupon 优惠券', deal: '限时促销', other: '其他促销' };
const STATUS_LABEL = { active: '进行中', draft: '草稿', cancelled: '已取消' };

/* 排期：把每个计划拆成日历条目 */
function entries(s, from, to) {
  /* 已删除的计划不进日历：删除只是软删（status=deleted），不能继续占着排期格 */
  const plans = arr(s.plans).filter(function (p) { return p.status !== 'deleted'; });
  const mismatches = arr(s.mismatches);
  return plans.map(function (p) {
    const start = ymd(p.startDate), end = ymd(p.endDate);
    const mm = mismatches.filter(function (m) { return m.planId === p.id && m.status !== '已解决' && m.status !== '已忽略'; });
    const today = U.today();
    let phase = '未开始';
    if (p.status === 'cancelled') phase = '已取消';
    else if (p.status === 'draft') phase = '草稿';
    else if (start && end && today >= start && today <= end) phase = '进行中';
    else if (end && today > end) phase = '已结束';
    const remain = end ? daysBetween(today, end) : null;
    return {
      id: p.id, type: p.type, typeLabel: TYPE_LABEL[p.type] || p.type || '促销',
      site: p.site, asins: arr(p.asins), title: (TYPE_LABEL[p.type] || '促销') + ' · ' + arr(p.asins).join('/'),
      startDate: start, endDate: end, status: p.status, statusLabel: STATUS_LABEL[p.status] || p.status,
      phase: phase, days: (start && end) ? (daysBetween(start, end) + 1) : null,
      daysToEnd: remain, daysToStart: start ? daysBetween(today, start) : null,
      originalPrice: p.originalPrice, plannedMemberPrice: p.plannedMemberPrice,
      plannedDealPrice: p.plannedDealPrice || p.plannedPrice, plannedCoupon: p.plannedCoupon,
      note: p.note || '', mismatchCount: mm.length,
      mismatches: mm.map(function (m) { return { id: m.id, typeLabel: m.typeLabel, severity: m.severity, status: m.status, description: m.description }; }),
      source: '运营录入的计划值（执行结果以巡检实测为准）'
    };
  }).filter(function (e) {
    if (!from || !to) return true;
    return !(e.endDate && e.endDate < from) && !(e.startDate && e.startDate > to);
  }).sort(function (a, b) { return String(a.startDate).localeCompare(String(b.startDate)); });
}

/* 截止提醒：即将结束 / 即将开始 / 执行偏差 / 已逾期未处理 */
function reminders(s) {
  const list = [];
  const today = U.today();
  const pl = arr(s.plans);
  pl.forEach(function (p) {
    const end = ymd(p.endDate), start = ymd(p.startDate);
    if (p.status === 'active' && end) {
      const r = daysBetween(today, end);
      if (r !== null && r >= 0 && r <= 3) {
        list.push({ level: r === 0 ? 'high' : 'medium', kind: '结束提醒', planId: p.id,
          title: (TYPE_LABEL[p.type] || '促销') + ' ' + arr(p.asins).join('/') + (r === 0 ? ' 今天结束' : ' 还有 ' + r + ' 天结束'),
          detail: '计划周期 ' + ymd(p.startDate) + ' ~ ' + ymd(p.endDate) + '；请确认后台活动是否需要延续或恢复原价。',
          link: { view: 'calendar', id: p.id } });
      }
      if (r !== null && r < 0) {
        list.push({ level: 'high', kind: '逾期未关闭', planId: p.id,
          title: (TYPE_LABEL[p.type] || '促销') + ' ' + arr(p.asins).join('/') + ' 已结束 ' + Math.abs(r) + ' 天但仍为启用状态',
          detail: '请核对后台活动是否已结束，并在日历中更新计划状态，避免后续巡检误判。',
          link: { view: 'calendar', id: p.id } });
      }
    }
    if (p.status === 'active' && start) {
      const rs = daysBetween(today, start);
      if (rs !== null && rs > 0 && rs <= 3) {
        list.push({ level: 'low', kind: '开始提醒', planId: p.id,
          title: (TYPE_LABEL[p.type] || '促销') + ' ' + arr(p.asins).join('/') + ' 将于 ' + rs + ' 天后开始', 
          detail: '请提前在卖家后台提交活动，否则计划开始时巡检将判定为「计划未执行」。',
          link: { view: 'calendar', id: p.id } });
      }
    }
    if (p.status === 'draft') {
      list.push({ level: 'low', kind: '草稿未启用', planId: p.id,
        title: (TYPE_LABEL[p.type] || '促销') + ' ' + arr(p.asins).join('/') + ' 仍是草稿', 
        detail: '草稿计划不会参与巡检比对；确认后请启用或删除。', link: { view: 'calendar', id: p.id } });
    }
  });
  arr(s.mismatches).filter(function (m) { return m.status !== '已解决' && m.status !== '已忽略'; }).forEach(function (m) {
    list.push({ level: m.severity === 'high' ? 'high' : 'medium', kind: '执行偏差', planId: m.planId,
      title: (m.asin || '') + ' · ' + (m.typeLabel || '计划不符'),
      detail: m.description || '', link: { view: 'calendar', planId: m.planId } });
  });
  const order = { high: 0, medium: 1, low: 2 };
  list.sort(function (a, b) { return (order[a.level] || 9) - (order[b.level] || 9); });
  return list;
}

/* 月历网格 */
function monthGrid(s, year, month) {
  const first = new Date(year, month - 1, 1);
  const startWeekday = first.getDay();
  const daysInMonth = new Date(year, month, 0).getDate();
  const today = U.today();
  const all = entries(s, dstr(first), dstr(new Date(year, month - 1, daysInMonth)));
  const monthHolidays = holidays.forMonth(year, month);
  const cells = [];
  for (let i = 0; i < startWeekday; i++) cells.push({ day: null });
  for (let d = 1; d <= daysInMonth; d++) {
    const date = dstr(new Date(year, month - 1, d));
    const dayEntries = all.filter(function (e) { return e.startDate <= date && e.endDate >= date; });
    cells.push({ day: d, date: date, isToday: date === today,
      items: dayEntries.map(function (e) { return { id: e.id, title: e.typeLabel + ' ' + (e.asins[0] || ''),
        type: e.type, typeLabel: e.typeLabel, site: e.site, asins: e.asins,
        status: e.status, mismatch: e.mismatchCount > 0, start: e.startDate === date, end: e.endDate === date }; }),
      holidays: monthHolidays.filter(function (h) { return h.date === date; }) });
  }
  while (cells.length % 7 !== 0) cells.push({ day: null });
  return { year: year, month: month, cells: cells, firstWeekday: startWeekday, holidays: monthHolidays,
    holidayRegions: holidays.REGIONS, holidayNote: '节假日按各国公开日历规则推算；亚马逊 Prime Day / 春季大促等日期每年由官方公布，标注「预计」的仅供排期参考。' };
}

function overview(p) {
  const s = store.load();
  const today = U.today();
  const year = p && p.year ? Number(p.year) : Number(today.slice(0, 4));
  const month = p && p.month ? Number(p.month) : Number(today.slice(5, 7));
  const list = entries(s, null, null);
  const active = list.filter(function (e) { return e.status === 'active' && e.phase === '进行中'; });
  return {
    ok: true, today: today,
    month: monthGrid(s, year, month),
    entries: list,
    reminders: reminders(s),
    stats: {
      total: list.length,
      running: active.length,
      upcoming: list.filter(function (e) { return e.phase === '未开始'; }).length,
      ended: list.filter(function (e) { return e.phase === '已结束'; }).length,
      draft: list.filter(function (e) { return e.phase === '草稿'; }).length,
      mismatch: list.reduce(function (n, e) { return n + e.mismatchCount; }, 0)
    },
    types: TYPE_LABEL,
    note: '日历条目全部来自运营录入的真实促销计划，并与 Listing 巡检采集到的实际促销状态比对；未录入计划的活动不会凭空出现在日历中。'
  };
}

module.exports = { overview, entries, reminders, monthGrid, TYPE_LABEL };
