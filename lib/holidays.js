/* 节假日与大促日历：各国法定节假日 + 亚马逊大促节点
   原则：只写「可以按日历规则推算」的日期；日期每年浮动的亚马逊大促标注为预计，
   并明确「以亚马逊官方公告为准」，不伪造确切日期。 */
'use strict';

const REGIONS = {
  JP: { label: '日本', tone: 'pink' },
  US: { label: '美国', tone: 'blue' },
  UK: { label: '英国', tone: 'green' },
  DE: { label: '德国', tone: 'orange' },
  AMZ: { label: '亚马逊', tone: 'purple' }
};
const KINDS = { holiday: '节假日', amazon: '大促' };
const ESTIMATE_NOTE = '预计日期，以亚马逊官方公告为准';

function p2(n) { return n < 10 ? '0' + n : String(n); }
function ymd(d) { return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }
function D(y, m, d) { return new Date(y, m - 1, d); }
function addDays(d, n) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; }
/* 某月第 n 个星期 wd（0=周日 … 6=周六） */
function nthWeekday(y, m, wd, n) {
  const first = D(y, m, 1);
  const shift = (wd - first.getDay() + 7) % 7;
  return D(y, m, 1 + shift + (n - 1) * 7);
}
/* 某月最后一个星期 wd */
function lastWeekday(y, m, wd) {
  const last = new Date(y, m, 0);
  const shift = (last.getDay() - wd + 7) % 7;
  return D(y, m, last.getDate() - shift);
}
/* 复活节（格里高利历，Meeus 算法） */
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(y, month - 1, day);
}
/* 日本春分の日 / 秋分の日（1980–2099 公式） */
function equinoxDay(kind, y) {
  const base = kind === 'spring' ? 20.8431 : 23.2488;
  const v = base + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4);
  return Math.floor(v);
}

function events(year) {
  const out = [];
  const add = function (date, name, region, kind, opt) {
    const o = Object.assign({ date: ymd(date), name: name, region: region, kind: kind || 'holiday' }, opt || {});
    o.regionLabel = (REGIONS[region] || {}).label || region;
    o.kindLabel = KINDS[o.kind] || '';
    out.push(o);
    return o;
  };
  const span = function (date, days, name, region, kind, opt) {
    for (let i = 0; i < days; i++) add(addDays(date, i), name + (days > 1 ? '（第 ' + (i + 1) + ' 天）' : ''), region, kind, Object.assign({ span: i + 1 }, opt || {}));
  };

  /* ---------- 日本 ---------- */
  add(D(year, 1, 1), '元日', 'JP');
  add(nthWeekday(year, 1, 1, 2), '成人の日', 'JP');
  add(D(year, 2, 11), '建国記念の日', 'JP');
  add(D(year, 2, 23), '天皇誕生日', 'JP');
  add(D(year, 3, equinoxDay('spring', year)), '春分の日', 'JP');
  add(D(year, 4, 29), '昭和の日', 'JP');
  add(D(year, 5, 3), '憲法記念日', 'JP');
  add(D(year, 5, 4), 'みどりの日', 'JP');
  add(D(year, 5, 5), 'こどもの日', 'JP');
  add(nthWeekday(year, 7, 1, 3), '海の日', 'JP');
  add(D(year, 8, 11), '山の日', 'JP');
  const keiro = nthWeekday(year, 9, 1, 3);
  const shuubun = D(year, 9, equinoxDay('autumn', year));
  add(keiro, '敬老の日', 'JP');
  add(shuubun, '秋分の日', 'JP');
  if (Math.round((shuubun - keiro) / 86400000) === 2) add(addDays(keiro, 1), '国民の休日', 'JP');
  add(nthWeekday(year, 10, 1, 2), 'スポーツの日', 'JP');
  add(D(year, 11, 3), '文化の日', 'JP');
  add(D(year, 11, 23), '勤労感謝の日', 'JP');
  /* 振替休日：日本节假日落在周日时，下一个非假日补休 */
  const jpDates = out.filter(function (e) { return e.region === 'JP'; }).map(function (e) { return e.date; });
  out.filter(function (e) { return e.region === 'JP'; }).forEach(function (e) {
    const d = new Date(e.date + 'T00:00:00');
    if (d.getDay() !== 0) return;
    let x = addDays(d, 1);
    while (jpDates.indexOf(ymd(x)) >= 0) x = addDays(x, 1);
    jpDates.push(ymd(x));
    add(x, '振替休日（' + e.name + '）', 'JP');
  });

  /* ---------- 美国（联邦假日） ---------- */
  const us = [
    [D(year, 1, 1), 'New Year’s Day 新年'],
    [nthWeekday(year, 1, 1, 3), 'Martin Luther King Jr. Day'],
    [nthWeekday(year, 2, 1, 3), 'Presidents’ Day'],
    [lastWeekday(year, 5, 1), 'Memorial Day'],
    [D(year, 6, 19), 'Juneteenth 六月节'],
    [D(year, 7, 4), 'Independence Day 独立日'],
    [nthWeekday(year, 9, 1, 1), 'Labor Day 劳动节'],
    [nthWeekday(year, 10, 1, 2), 'Columbus Day'],
    [D(year, 11, 11), 'Veterans Day 退伍军人节'],
    [nthWeekday(year, 11, 4, 4), 'Thanksgiving 感恩节'],
    [D(year, 12, 25), 'Christmas Day 圣诞节']
  ];
  us.forEach(function (x) {
    const d = x[0];
    /* 联邦假日遇周六提前到周五、遇周日顺延到周一（官方 Observed 规则） */
    if (d.getDay() === 6) add(addDays(d, -1), x[1] + '（提前）', 'US', 'holiday', { observed: true });
    else if (d.getDay() === 0) add(addDays(d, 1), x[1] + '（顺延）', 'US', 'holiday', { observed: true });
    else add(d, x[1], 'US');
  });

  /* ---------- 英国（英格兰 / 威尔士 bank holiday） ---------- */
  const e = easter(year);
  const uk = [
    [D(year, 1, 1), 'New Year’s Day 新年'],
    [addDays(e, -2), 'Good Friday 耶稣受难日'],
    [addDays(e, 1), 'Easter Monday 复活节星期一'],
    [nthWeekday(year, 5, 1, 1), 'Early May Bank Holiday'],
    [lastWeekday(year, 5, 1), 'Spring Bank Holiday'],
    [lastWeekday(year, 8, 1), 'Summer Bank Holiday'],
    [D(year, 12, 25), 'Christmas Day 圣诞节'],
    [D(year, 12, 26), 'Boxing Day 节礼日']
  ];
  const ukTaken = uk.map(function (x) { return ymd(x[0]); });
  uk.forEach(function (x) {
    const d = x[0];
    if (d.getDay() !== 0 && d.getDay() !== 6) { add(d, x[1], 'UK'); return; }
    add(d, x[1], 'UK', 'holiday', { note: '落在周末，以英国政府公布的补假日期为准' });
    let s = addDays(d, 1);
    while (s.getDay() === 0 || s.getDay() === 6 || ukTaken.indexOf(ymd(s)) >= 0) s = addDays(s, 1);
    ukTaken.push(ymd(s));
    add(s, x[1] + '（补假）', 'UK', 'holiday', { observed: true });
  });

  /* ---------- 德国（全国法定假日） ---------- */
  add(D(year, 1, 1), 'Neujahr 元旦', 'DE');
  add(addDays(e, -2), 'Karfreitag 耶稣受难日', 'DE');
  add(addDays(e, 1), 'Ostermontag 复活节星期一', 'DE');
  add(D(year, 5, 1), 'Tag der Arbeit 劳动节', 'DE');
  add(addDays(e, 39), 'Christi Himmelfahrt 耶稣升天节', 'DE');
  add(addDays(e, 50), 'Pfingstmontag 圣灵降临节星期一', 'DE');
  add(D(year, 10, 3), 'Tag der Deutschen Einheit 德国统一日', 'DE');
  add(D(year, 12, 25), '1. Weihnachtstag 圣诞第一天', 'DE');
  add(D(year, 12, 26), '2. Weihnachtstag 圣诞第二天', 'DE');

  /* ---------- 亚马逊大促 ----------
     Prime Day / Prime Big Deal Days 的真实日期每年由官方公布，这里按历史规律推算并标注「预计」 */
  span(lastWeekday(year, 3, 2), 2, 'Big Spring Sale 春季大促', 'AMZ', 'amazon', { estimate: true, note: ESTIMATE_NOTE });
  span(nthWeekday(year, 7, 2, 2), 2, 'Prime Day 会员日', 'AMZ', 'amazon', { estimate: true, note: ESTIMATE_NOTE });
  span(nthWeekday(year, 10, 2, 2), 2, 'Prime Big Deal Days 秋季会员日', 'AMZ', 'amazon', { estimate: true, note: ESTIMATE_NOTE });
  const thanksgiving = nthWeekday(year, 11, 4, 4);
  const bf = addDays(thanksgiving, 1);
  add(bf, 'Black Friday 黑五', 'AMZ', 'amazon', { note: '按美国感恩节（11 月第 4 个周四）推算，全球站点同步' });
  add(addDays(bf, 3), 'Cyber Monday 网一', 'AMZ', 'amazon', { note: '黑五后的第一个周一' });
  /* 黑五网一窗口（黑五前一周起）在日历上不逐日铺开，避免盖住计划色块 */

  return out.filter(function (x) { return x.date; }).sort(function (a, b) {
    return a.date.localeCompare(b.date) || a.region.localeCompare(b.region);
  });
}

const CACHE = {};
function eventsOf(year) {
  if (!CACHE[year]) CACHE[year] = events(Number(year));
  return CACHE[year];
}

function forMonth(year, month) {
  const y = Number(year), m = Number(month);
  const prefix = y + '-' + p2(m);
  return eventsOf(y).filter(function (e) { return e.date.slice(0, 7) === prefix; });
}

function forDate(date) {
  const y = Number(String(date).slice(0, 4));
  if (!y) return [];
  return eventsOf(y).filter(function (e) { return e.date === date; });
}

function forRange(from, to) {
  const a = String(from || ''), b = String(to || '');
  const y1 = Number(a.slice(0, 4)), y2 = Number(b.slice(0, 4));
  if (!y1 || !y2) return [];
  let list = [];
  for (let y = y1; y <= y2; y++) list = list.concat(eventsOf(y));
  return list.filter(function (e) { return e.date >= a && e.date <= b; });
}

module.exports = { REGIONS, KINDS, ESTIMATE_NOTE, events, eventsOf, forMonth, forDate, forRange, easter, nthWeekday, lastWeekday, equinoxDay };
