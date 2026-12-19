/* 通用工具：ID、时间、数值、字段状态 */
'use strict';
const crypto = require('crypto');

const U = {
  id(prefix) { return (prefix || 'id') + '_' + crypto.randomBytes(6).toString('hex'); },
  now() { return new Date().toISOString(); },
  today() { return new Date().toISOString().slice(0, 10); },
  daysAgo(n, base) {
    const d = base ? new Date(base) : new Date();
    d.setDate(d.getDate() - n);
    return d.toISOString().slice(0, 10);
  },
  dateRange(days) { return { end: U.today(), start: U.daysAgo(days - 1) }; },
  num(v) {
    if (v === null || v === undefined || v === '' || isNaN(Number(v))) return null;
    return Number(v);
  },
  round(v, d) { return v === null || v === undefined ? null : Math.round(v * Math.pow(10, d || 0)) / Math.pow(10, d || 0); },
  money(v, currency) {
    if (v === null || v === undefined) return '—';
    const symbol = currency === 'JPY' || currency === 'JP' ? '¥' : '$';
    return symbol + Number(v).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
  },
  pct(v) { return v === null || v === undefined ? '—' : (Number(v) * 100).toFixed(1) + '%'; },
  clone(o) { return JSON.parse(JSON.stringify(o)); },
  uniq(a) { return Array.from(new Set(a)); },
  clamp(v, a, b) { return Math.max(a, Math.min(b, v)); },

  // 字段状态：verified=真实取到值 / empty=真实返回但无该优惠 / unverified=接口失败或无法确认 / manual=人工录入 / unavailable=数据源不提供
  field(value, status, source, collectedAt) {
    return { value: value === undefined ? null : value, status: status || 'unverified',
      source: source || null, collectedAt: collectedAt || null };
  },
  isVerified(f) { return !!f && (f.status === 'verified' || f.status === 'empty' || f.status === 'manual'); },
  displayField(f, emptyText) {
    if (!f) return '暂不可获取';
    if (f.status === 'unavailable') return '暂不可获取';
    if (f.status === 'unverified') return '待核实';
    if (f.status === 'empty') return emptyText || '无';
    if (f.value === null || f.value === '') return '待核实';
    return f.value;
  }
};

module.exports = U;
