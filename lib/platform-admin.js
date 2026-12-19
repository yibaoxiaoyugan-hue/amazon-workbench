/* 平台经营管理数据层（创作者后台）
 *
 * 这一层只服务「创作者/平台方」，跟客户自己的运营工作台完全分开。
 * 数据原则：
 *  1) 全部落在 store 里，重启不丢；
 *  2) 统计口径可解释（每项都能说清是算出来的还是导入的）；
 *  3) 没有真实数据的地方明确标「暂无」，不编造收入/客户。
 */
'use strict';
const store = require('./store');
const U = require('./util');

function arr(x) { return Array.isArray(x) ? x : []; }
function s(x) { return x == null ? '' : String(x); }
function num(x) { const n = Number(x); return isFinite(n) ? n : 0; }
function round(x, d) { const p = Math.pow(10, d || 0); return Math.round(num(x) * p) / p; }
function today() { return new Date().toISOString().slice(0, 10); }
function inDays(n) { return new Date(Date.now() + n * 86400000).toISOString().slice(0, 10); }
function daysLeft(iso) {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (!isFinite(t)) return null;
  return Math.ceil((t - Date.now()) / 86400000);
}

/* ---------------- 套餐定义 ---------------- */
const PLANS = [
  { id: 'trial', name: '试用版', price: 0, days: 7, seats: 1,
    desc: '体验核心能力', features: ['选品助手', 'Listing 生成', '单店铺'] },
  { id: 'personal', name: '个人版', price: 199, days: 30, seats: 1,
    desc: '个人运营者', features: ['全部 Agent', '3 个店铺', '知识库 2GB', '月 500 次任务'] },
  { id: 'team', name: '团队版', price: 399, days: 30, seats: 10,
    desc: '多人协作', features: ['全部 Agent', '10 个店铺', '成员管理', '团队知识库 20GB', '月 3000 次任务'] },
  { id: 'enterprise', name: '企业版', price: 999, days: 30, seats: 50,
    desc: '规模化运营', features: ['全部 Agent', '不限店铺', '成员与权限', '独立知识库 100GB', '专属支持'] }
];

function planById(id) { return PLANS.find(function (p) { return p.id === id; }) || PLANS[1]; }

/* ---------------- 客户（工作空间） ---------------- */
/* 一个客户 = 一个工作空间（个人或团队）。会员绑定空间，不绑设备。 */
function customers() {
  const st = store.loadGlobal();
  st.platformCustomers = arr(st.platformCustomers);
  return st.platformCustomers;
}

function customerById(id) {
  return customers().find(function (c) { return c.id === id; }) || null;
}

/* 新建客户工作空间 */
function createCustomer(p) {
  const name = s(p.name).trim();
  if (!name) return { ok: false, error: '请填写客户/公司名称' };
  const st = store.loadGlobal();
  st.platformCustomers = arr(st.platformCustomers);
  if (st.platformCustomers.some(function (c) { return c.name === name; })) {
    return { ok: false, error: '同名客户已存在' };
  }
  const plan = planById(p.planId || 'personal');
  const isTeam = (p.type || 'personal') === 'team';
  const seq = st.platformCustomers.length + 1;
  const row = {
    id: U.id('cus'),
    code: 'YF-' + String(seq).padStart(5, '0'),
    name: name,
    type: isTeam ? 'team' : 'personal',
    planId: plan.id,
    planName: plan.name,
    status: 'active',                    /* active | expired | paused */
    memberSince: today(),
    expireAt: p.expireAt || inDays(plan.days),
    seats: isTeam ? num(p.seats || 5) : 1,
    seatsMax: plan.seats,
    stores: 0,
    contact: s(p.contact || ''),
    phone: s(p.phone || ''),
    note: s(p.note || ''),
    /* 统计字段给真实任务/文件统计留位置，初始为 0，不预填假数 */
    stat: { tasks: 0, files: 0, spend: 0, logins: 0, lastLoginAt: null },
    createdBy: 'creator',
    createdAt: U.now(), updatedAt: U.now()
  };
  st.platformCustomers.unshift(row);
  store.saveGlobal(st);
  return { ok: true, customer: row };
}

function updateCustomer(p) {
  const st = store.loadGlobal();
  const c = arr(st.platformCustomers).find(function (x) { return x.id === p.id; });
  if (!c) return { ok: false, error: '客户不存在' };
  ['name', 'contact', 'phone', 'note'].forEach(function (k) {
    if (p[k] !== undefined) c[k] = s(p[k]);
  });
  if (p.type !== undefined) c.type = p.type === 'team' ? 'team' : 'personal';
  if (p.seats !== undefined) {
    const v = num(p.seats);
    if (v < 1 || v > 500) return { ok: false, error: '成员上限需在 1–500 之间' };
    c.seatsMax = v;
  }
  if (p.expireAt !== undefined) c.expireAt = s(p.expireAt);
  if (p.status !== undefined) c.status = s(p.status);
  if (p.planId !== undefined) {
    const plan = planById(p.planId);
    c.planId = plan.id; c.planName = plan.name;
    if (!p.expireAt) c.expireAt = inDays(plan.days);
  }
  c.updatedAt = U.now();
  store.saveGlobal(st);
  return { ok: true, customer: c };
}

function removeCustomer(id) {
  const st = store.loadGlobal();
  const before = arr(st.platformCustomers).length;
  st.platformCustomers = arr(st.platformCustomers).filter(function (x) { return x.id !== id; });
  if (st.platformCustomers.length === before) return { ok: false, error: '客户不存在' };
  store.saveGlobal(st);
  return { ok: true };
}

/* 续期：按套餐天数往后推 */
function renewCustomer(p) {
  const st = store.loadGlobal();
  const c = arr(st.platformCustomers).find(function (x) { return x.id === p.id; });
  if (!c) return { ok: false, error: '客户不存在' };
  const plan = planById(c.planId);
  const days = num(p.days || plan.days) || 30;
  const base = c.expireAt && new Date(c.expireAt).getTime() > Date.now()
    ? new Date(c.expireAt) : new Date();
  base.setDate(base.getDate() + days);
  c.expireAt = base.toISOString().slice(0, 10);
  c.status = 'active';
  c.updatedAt = U.now();
  /* 记一笔续费收入 */
  st.platformRevenue = arr(st.platformRevenue);
  st.platformRevenue.unshift({
    id: U.id('rev'), customerId: c.id, customerName: c.name,
    amount: num(p.amount !== undefined ? p.amount : plan.price),
    kind: 'renew', planId: plan.id, days: days, at: U.now()
  });
  store.saveGlobal(st);
  return { ok: true, customer: c };
}

/* ---------------- 兑换码 ---------------- */
function genCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 12; i++) {
    if (i > 0 && i % 4 === 0) out += '-';
    out += abc[Math.floor(Math.random() * abc.length)];
  }
  return out;
}

const CODES = function () {
  const st = store.loadGlobal();
  st.platformCodes = arr(st.platformCodes);
  return st.platformCodes;
};

function createCodes(p) {
  const count = Math.max(1, Math.min(200, num(p.count || 1)));
  const plan = planById(p.planId || 'personal');
  const st = store.loadGlobal();
  st.platformCodes = arr(st.platformCodes);
  const made = [];
  for (let i = 0; i < count; i++) {
    let code = genCode();
    while (st.platformCodes.some(function (x) { return x.code === code; })) code = genCode();
    const row = {
      id: U.id('code'), code: code,
      planId: plan.id, planName: plan.name,
      days: num(p.days || plan.days),
      status: 'unused',                  /* unused | used | void */
      batch: s(p.batch || today()),
      note: s(p.note || ''),
      usedBy: null, usedByName: null, usedAt: null,
      createdAt: U.now(), createdBy: 'creator'
    };
    st.platformCodes.unshift(row);
    made.push(row);
  }
  store.saveGlobal(st);
  return { ok: true, codes: made, count: made.length };
}

function redeemCode(p) {
  const code = s(p.code).trim().toUpperCase();
  if (!code) return { ok: false, error: '请输入兑换码' };
  const st = store.loadGlobal();
  const row = arr(st.platformCodes).find(function (x) { return x.code === code; });
  if (!row) return { ok: false, error: '兑换码不存在' };
  if (row.status === 'void') return { ok: false, error: '该兑换码已作废' };
  if (row.status === 'used') return { ok: false, error: '该兑换码已被使用（' + (row.usedByName || '') + '）' };
  const c = arr(st.platformCustomers).find(function (x) { return x.id === p.customerId; });
  if (!c) return { ok: false, error: '请先选择要激活的客户' };
  row.status = 'used';
  row.usedBy = c.id; row.usedByName = c.name; row.usedAt = U.now();
  /* 激活/续期客户 */
  const base = c.expireAt && new Date(c.expireAt).getTime() > Date.now()
    ? new Date(c.expireAt) : new Date();
  base.setDate(base.getDate() + num(row.days || 30));
  c.expireAt = base.toISOString().slice(0, 10);
  c.status = 'active';
  c.planId = row.planId; c.planName = row.planName;
  c.updatedAt = U.now();
  st.platformRevenue = arr(st.platformRevenue);
  st.platformRevenue.unshift({
    id: U.id('rev'), customerId: c.id, customerName: c.name,
    amount: num(planById(row.planId).price), kind: 'redeem',
    planId: row.planId, days: row.days, code: row.code, at: U.now()
  });
  store.saveGlobal(st);
  return { ok: true, code: row, customer: c };
}

function voidCode(p) {
  const st = store.loadGlobal();
  const row = arr(st.platformCodes).find(function (x) { return x.id === p.id || x.code === p.code; });
  if (!row) return { ok: false, error: '兑换码不存在' };
  if (row.status === 'used') return { ok: false, error: '已核销的兑换码不能作废' };
  row.status = 'void';
  row.voidedAt = U.now();
  store.saveGlobal(st);
  return { ok: true, code: row };
}

/* ---------------- 收入 ---------------- */
function revenueList(limit) {
  const st = store.loadGlobal();
  return arr(st.platformRevenue).slice(0, Math.max(1, Math.min(num(limit || 100), 500)));
}

/* 收入汇总：只统计真实记录，区分本月与累计 */
function revenueSummary() {
  const list = arr(store.loadGlobal().platformRevenue);
  const m = new Date().toISOString().slice(0, 7);
  const month = list.filter(function (x) { return s(x.at).slice(0, 7) === m; });
  return {
    total: round(list.reduce(function (a, x) { return a + num(x.amount); }, 0), 2),
    month: round(month.reduce(function (a, x) { return a + num(x.amount); }, 0), 2),
    count: list.length,
    monthCount: month.length
  };
}

module.exports = {
  PLANS, planById, customers, customerById, createCustomer, updateCustomer, removeCustomer,
  renewCustomer, CODES, createCodes, redeemCode, voidCode, revenueList, revenueSummary,
  daysLeft, today, inDays
};
