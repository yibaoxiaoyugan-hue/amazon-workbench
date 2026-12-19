/* 身份与会话：邮箱 / 手机号 + 口令登录，角色决定进入哪一个工作台
 * 首次部署由使用者在登录页创建第一个 AI 管理员账号，之后由管理员在「用户权限」里分配运营账号。
 * 角色信息只用于路由与管理工作台，普通前台页面不展示任何权限字样。 */
'use strict';
const crypto = require('crypto');
const store = require('./store');
const U = require('./util');

const ROLES = [
  { key: 'ops', name: '亚马逊运营', home: 'home' },
  { key: 'admin', name: 'AI 管理员', home: 'admin-apps' },
  /* 创作者 = 平台方（只此一个身份可进 #admin-roi 平台管理中心） */
  { key: 'creator', name: '平台创作者', home: 'admin-roi' }
];
const SESSION_TTL = 30 * 24 * 60 * 60 * 1000;  // 30 天免登录
const MAX_FAIL = 5;                            // 同一账号连续失败 5 次
const LOCK_MS = 5 * 60 * 1000;                 // 锁定 5 分钟
const MIN_LEN = 8;

/* 失败计数只放内存，重启即清空，不落库 */
const fails = Object.create(null);

function arr(x) { return Array.isArray(x) ? x : []; }
function str(x) { return String(x === null || x === undefined ? '' : x).trim(); }
function roleOf(key) { return ROLES.find(function (r) { return r.key === key; }) || ROLES[0]; }

/* ---------- 口令 ---------- */
function hashPwd(pwd, salt) {
  return crypto.scryptSync(String(pwd), String(salt), 32).toString('hex');
}
function makePwd(pwd) {
  const salt = crypto.randomBytes(12).toString('hex');
  return { salt: salt, hash: hashPwd(pwd, salt), updatedAt: U.now() };
}
function checkPwd(pwd, u) {
  if (!u || !u.salt || !u.hash) return false;
  const h = Buffer.from(hashPwd(pwd, u.salt), 'hex');
  const t = Buffer.from(String(u.hash), 'hex');
  if (h.length !== t.length) return false;
  try { return crypto.timingSafeEqual(h, t); } catch (e) { return false; }
}

/* ---------- 账号识别：邮箱 / 手机号 / 用户名 ---------- */
const USERNAME_RE = /^[A-Za-z][A-Za-z0-9_.-]{2,31}$/;  /* 字母开头，3-32 位，允许数字/下划线/点/横线 */
function normalize(account) {
  const s = str(account).replace(/\s+/g, '');
  if (!s) return { type: '', value: '' };
  if (s.indexOf('@') > 0) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) ? { type: 'email', value: s.toLowerCase() } : { type: '', value: s };
  }
  const digits = s.replace(/[^\d]/g, '');
  if (digits) {
    /* +86 / 86 前缀统一去掉，只存 11 位手机号 */
    const bare = digits.length === 13 && digits.slice(0, 2) === '86' ? digits.slice(2) : digits;
    if (/^1[3-9]\d{9}$/.test(bare)) return { type: 'phone', value: bare };
  }
  /* 不是邮箱、不是手机号，按用户名识别（大小写不敏感，统一小写存储） */
  if (USERNAME_RE.test(s)) return { type: 'username', value: s.toLowerCase() };
  return { type: '', value: s };
}
function phoneOk(v) { return /^1[3-9]\d{9}$/.test(String(v || '')); }
function emailOk(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || '')); }
function usernameOk(v) { return USERNAME_RE.test(String(v || '')); }
function maskPhone(v) {
  const s = String(v || '');
  return s.length === 11 ? s.slice(0, 3) + '****' + s.slice(7) : s;
}
function maskEmail(v) {
  const s = String(v || '');
  const i = s.indexOf('@');
  if (i <= 0) return s;
  const head = s.slice(0, i);
  return (head.length <= 2 ? head.slice(0, 1) + '*' : head.slice(0, 2) + '***') + s.slice(i);
}

/* ---------- 存储 ---------- */
function ensure() {
  const s = store.loadGlobal();
  if (!Array.isArray(s.users)) s.users = [];
  return s;
}
function users() { return arr(ensure().users); }
function needInit() { return users().length === 0; }

/* 运营账号能看到哪些 Agent 页面：由「用户权限」里勾选的 Agent 决定；
   没勾任何 Agent 时不过滤（避免把账号配成空工作台）。 */
function allowedViews(u) {
  /* 创作者进的是平台管理中心，不进客户的运营工作台 */
  if (u.role === 'creator') return ['admin-roi'];
  if (u.role === 'admin') return ['*'];
  const keys = arr((u.perms || {}).agents).map(str);
  if (!keys.length) return ['*'];
  if (keys.indexOf('*') >= 0) return ['*'];
  let hub = null;
  try { hub = require('./agent-hub'); } catch (e) { return ['*']; }
  const out = [];
  arr(hub.AGENTS).forEach(function (a) {
    if (keys.indexOf(a.key) >= 0) arr(a.views).forEach(function (v) { if (out.indexOf(v) < 0) out.push(v); });
  });
  return out;
}

function view(u) {
  const r = roleOf(u.role);
  return {
    id: u.id, name: u.name, role: u.role, roleName: r.name, title: u.title || '',
    email: u.email || '', phone: u.phone || '', username: u.username || '',
    emailMasked: maskEmail(u.email), phoneMasked: maskPhone(u.phone),
    loginMethods: [u.email ? '邮箱' : '', u.username ? '用户名' : '', u.phone ? '手机号' : ''].filter(Boolean),
    perms: u.perms || { agents: [], skills: [], data: [] },
    views: allowedViews(u),
    status: u.status || 'active', mustChangePwd: !!u.mustChangePwd,
    /* 演示账号标记：前端可据此显示「演示数据」提示，避免误当成真实经营数据 */
    isDemo: !!u.isDemo,
    createdAt: u.createdAt || null, updatedAt: u.updatedAt || null, lastLoginAt: u.lastLoginAt || null
  };
}

/* ---------- 首次初始化：创建第一个 AI 管理员 ---------- */
function bootstrap() {
  const s = ensure();
  return {
    ok: true, needInit: needInit(),
    roles: ROLES.map(function (r) { return { key: r.key, name: r.name }; }),
    note: needInit()
      ? '本机还没有任何账号，请先创建第一个 AI 管理员账号；之后可用邮箱 / 用户名 / 手机号自助注册，或由管理员在「用户权限」里分配。'
      : '可用邮箱 / 用户名 / 手机号登录；没有账号可自助注册，忘记口令请让管理员重置。'
  };
}

/* 姓名可省略：用用户名 / 邮箱前缀 / 手机号兜底展示名 */
function displayName(name, username, email, phone) {
  return str(name).slice(0, 24) || str(username).slice(0, 24) ||
    (email ? email.split('@')[0].slice(0, 24) : '') || str(phone).slice(0, 24) || '用户';
}
function init(p) {
  p = p || {};
  if (!needInit()) return { ok: false, error: '系统已初始化，请直接登录' };
  const email = str(p.email).toLowerCase();
  const phone = str(p.phone).replace(/[^\d]/g, '').replace(/^86(?=1\d{10}$)/, '');
  const usernameRaw = str(p.username);
  const username = usernameRaw.toLowerCase();
  const pwd = String(p.pwd || p.password || '');
  if (!email && !phone && !username) return { ok: false, error: '邮箱、用户名、手机号至少填一个，用于登录' };
  if (email && !emailOk(email)) return { ok: false, error: '邮箱格式不正确' };
  if (phone && !phoneOk(phone)) return { ok: false, error: '手机号需要是 11 位中国大陆号码' };
  if (username && !usernameOk(username)) return { ok: false, error: '用户名需字母开头、3-32 位，只能用字母/数字/下划线/点/横线' };
  if (pwd.length < MIN_LEN) return { ok: false, error: '口令至少 ' + MIN_LEN + ' 位' };

  const name = displayName(p.name, usernameRaw, email, phone);
  const ph = makePwd(pwd);
  const u = {
    id: U.id('usr'), name: name, role: 'admin', title: str(p.title) || 'AI 管理员',
    email: email, username: username, phone: phone, salt: ph.salt, hash: ph.hash,
    perms: { agents: ['*'], skills: ['*'], data: ['*'] },
    status: 'active', mustChangePwd: false,
    createdAt: U.now(), updatedAt: U.now(), lastLoginAt: U.now(), seeded: true
  };
  const s = ensure();
  s.users = [u];
  store.saveGlobal(s);
  const token = issue(u);
  return { ok: true, token: token, user: view(u), home: '#admin-apps', initialized: true };
}

/* ---------- 创作者（平台方）账号 ---------- */
/* 平台管理中心只允许一个创作者身份。
   首次访问时若不存在，由这里创建；之后只能用它登录。 */
function creatorOf() {
  return users().find(function (u) { return u.role === 'creator'; }) || null;
}

function creatorStatus() {
  const c = creatorOf();
  return { ok: true, exists: !!c, needSetupCode: !c, name: c ? c.name : null,
    email: c ? maskEmail(c.email) : null, phone: c ? maskPhone(c.phone) : null };
}

/* ---------- 演示账号 ----------
 * 只给「看数据 / 录屏 / 给客户演示」用。口令固定、数据自动填充。
 * 与正常账号走同一套登录流程，只是数据是演示用的，且不开放创建其它账号。 */
function createDemo(p) {
  p = p || {};
  const email = str(p.email || 'demo@okker.example').toLowerCase();
  const pwd = String(p.pwd || 'Demo#2026');
  const s = ensure();
  s.users = arr(s.users);
  if (s.users.some(function (u) { return u.email === email; })) {
    return { ok: false, error: '演示账号已存在' };
  }
  const ph = makePwd(pwd);
  const u = {
    id: U.id('usr'), name: str(p.name || 'OKKER 插头团队'),
    role: 'ops', title: '运营主管',
    email: email, username: '', phone: '',
    salt: ph.salt, hash: ph.hash,
    perms: { agents: ['*'], skills: ['*'], data: ['*'] },
    status: 'active', mustChangePwd: false, isDemo: true,
    createdAt: U.now(), updatedAt: U.now(), lastLoginAt: null, seeded: true
  };
  s.users.unshift(u);
  store.saveGlobal(s);
  return { ok: true, user: view(u), credential: { account: email, pwd: pwd } };
}

/* 直接给某个账号发会话（仅供演示账号的一键进入使用） */
function sessionFor(userId) {
  const s = ensure();
  const u = arr(s.users).find(function (x) { return x.id === userId; });
  if (!u) return { ok: false, error: '账号不存在' };
  if (u.status !== 'active') return { ok: false, error: '账号已停用' };
  if (!u.isDemo) return { ok: false, error: '只允许演示账号免口令进入' };
  const token = issue(u);
  u.lastLoginAt = U.now();
  store.saveGlobal(s);
  return { ok: true, token: token, user: view(u) };
}

/* 重置演示账号的口令与用户名：方便对外给一个固定入口 */
function resetDemo(p) {
  p = p || {};
  const s = ensure();
  s.users = arr(s.users);
  const u = s.users.find(function (x) { return x.isDemo; });
  if (!u) return { ok: false, error: '演示账号不存在' };
  const pwd = String(p.pwd || 'demo');
  const uname = String(p.username || 'demo').toLowerCase();
  /* 用户名不能和别人撞 */
  const dup = s.users.find(function (x) { return x.id !== u.id && str(x.username).toLowerCase() === uname; });
  if (dup) return { ok: false, error: '用户名 ' + uname + ' 已被占用' };
  const ph = makePwd(pwd);
  u.username = uname;
  u.salt = ph.salt;
  u.hash = ph.hash;
  u.mustChangePwd = false;
  u.updatedAt = U.now();
  store.saveGlobal(s);
  return { ok: true, user: view(u), credential: { account: uname, pwd: pwd } };
}

/* 初始化邀请码：防止匿名访客抢占唯一的创作者账号（平台商业数据入口）。
 * 取值优先级：环境变量 LI_SETUP_CODE > 首次自动生成并保存在全局 meta 的随机码；
 * 服务端启动时若还没有创作者，会把邀请码打印到启动日志里，只有能看到服务端输出的人能拿到。 */
function creatorSetupCode() {
  if (process.env.LI_SETUP_CODE) return String(process.env.LI_SETUP_CODE);
  const s = ensure();
  s.meta = s.meta || {};
  if (!s.meta.creatorSetupCode) {
    s.meta.creatorSetupCode = crypto.randomBytes(4).toString('hex');
    store.saveGlobal(s);
  }
  return String(s.meta.creatorSetupCode);
}
function checkSetupCode(given) {
  const a = Buffer.from(String(given || '').trim());
  const b = Buffer.from(creatorSetupCode());
  if (!a.length || a.length !== b.length) return false;
  try { return crypto.timingSafeEqual(a, b); } catch (e) { return false; }
}

function initCreator(p) {
  p = p || {};
  const exist = creatorOf();
  if (exist) return { ok: false, error: '创作者账号已存在，请直接登录' };
  /* 先校验初始化邀请码：没有邀请码的人不能创建创作者 */
  if (!checkSetupCode(p.setupCode || p.code)) {
    return { ok: false, code: 'SETUP_CODE_REQUIRED',
      error: '需要初始化邀请码：请查看服务端启动日志里的「创作者初始化邀请码」，或部署时设置环境变量 LI_SETUP_CODE' };
  }
  const email = str(p.email).toLowerCase();
  const phone = str(p.phone).replace(/[^\d]/g, '');
  const username = str(p.username).toLowerCase();
  const pwd = String(p.pwd || p.password || '');
  if (!email && !phone && !username) return { ok: false, error: '邮箱、用户名、手机号至少填一个' };
  if (email && !emailOk(email)) return { ok: false, error: '邮箱格式不正确' };
  if (phone && !phoneOk(phone)) return { ok: false, error: '手机号需要是 11 位中国大陆号码' };
  if (username && !usernameOk(username)) return { ok: false, error: '用户名需字母开头、3-32 位' };
  if (pwd.length < MIN_LEN) return { ok: false, error: '口令至少 ' + MIN_LEN + ' 位' };

  const ph = makePwd(pwd);
  const s = ensure();
  s.users = arr(s.users);
  const u = {
    id: U.id('usr'), name: displayName(p.name || '创作者', username, email, phone),
    role: 'creator', title: '平台创作者',
    email: email, username: username, phone: phone, salt: ph.salt, hash: ph.hash,
    perms: { agents: ['*'], skills: ['*'], data: ['*'] },
    status: 'active', mustChangePwd: false,
    createdAt: U.now(), updatedAt: U.now(), lastLoginAt: U.now(), seeded: true
  };
  s.users.unshift(u);
  store.saveGlobal(s);
  const token = issue(u);
  return { ok: true, token: token, user: view(u), home: '#admin-roi', created: true };
}

/* ---------- 自助注册：只能注册普通运营，口令自己设 ---------- */
function register(p) {
  p = p || {};
  if (needInit()) return { ok: false, error: '系统尚未初始化，请先创建第一个 AI 管理员账号' };
  const email = str(p.email).toLowerCase();
  const phone = str(p.phone).replace(/[^\d]/g, '').replace(/^86(?=1\d{10}$)/, '');
  const usernameRaw = str(p.username);
  const username = usernameRaw.toLowerCase();
  const pwd = String(p.pwd || p.password || '');
  if (!email && !phone && !username) return { ok: false, error: '邮箱、用户名、手机号至少填一个，用于登录' };
  if (email && !emailOk(email)) return { ok: false, error: '邮箱格式不正确' };
  if (phone && !phoneOk(phone)) return { ok: false, error: '手机号需要是 11 位中国大陆号码' };
  if (username && !usernameOk(username)) return { ok: false, error: '用户名需字母开头、3-32 位，只能用字母/数字/下划线/点/横线' };
  if (pwd.length < MIN_LEN) return { ok: false, error: '口令至少 ' + MIN_LEN + ' 位' };

  const s = ensure();
  const list = arr(s.users);
  const taken = function (type, value) {
    if (!value) return false;
    return list.some(function (x) {
      if (type === 'email') return str(x.email).toLowerCase() === value;
      if (type === 'phone') return str(x.phone) === value;
      return str(x.username).toLowerCase() === value;
    });
  };
  if (taken('email', email)) return { ok: false, error: '该邮箱已注册，请直接登录' };
  if (taken('phone', phone)) return { ok: false, error: '该手机号已注册，请直接登录' };
  if (taken('username', username)) return { ok: false, error: '该用户名已被使用，请换一个' };

  const name = displayName(p.name, usernameRaw, email, phone);
  const ph = makePwd(pwd);
  const u = {
    id: U.id('usr'), name: name, role: 'ops', title: str(p.title) || '亚马逊运营',
    email: email, username: username, phone: phone, salt: ph.salt, hash: ph.hash,
    perms: { agents: [], skills: [], data: [] },
    status: 'active', mustChangePwd: false,
    createdAt: U.now(), updatedAt: U.now(), lastLoginAt: U.now(), selfRegistered: true
  };
  list.unshift(u);
  s.users = list;
  store.saveGlobal(s);
  const token = issue(u);
  return { ok: true, token: token, user: view(u), home: '#home', registered: true };
}

/* ---------- 会话 ---------- */
function cleanSessions(s) {
  const now = Date.now();
  s.authSessions = arr(s.authSessions).filter(function (x) {
    return x && x.token && (!x.exp || new Date(x.exp).getTime() > now);
  });
}
function issue(u) {
  const s = ensure();
  cleanSessions(s);
  const token = crypto.randomBytes(24).toString('hex');
  s.authSessions.unshift({ token: token, userId: u.id, at: U.now(),
    exp: new Date(Date.now() + SESSION_TTL).toISOString() });
  s.authSessions = s.authSessions.slice(0, 200);
  store.saveGlobal(s);
  return token;
}

function findByAccount(type, value) {
  return users().find(function (u) {
    if (type === 'phone') return str(u.phone) === value;
    if (type === 'username') return str(u.username).toLowerCase() === String(value).toLowerCase();
    return str(u.email).toLowerCase() === String(value).toLowerCase();
  });
}

function login(p) {
  p = p || {};
  /* 登录页按所选方式分别提交 email / username / phone，这里一并兼容；
     老调用方仍可只传 account。 */
  const acc = normalize(p.account || p.email || p.username || p.phone);
  const pwd = String(p.pwd || p.password || '');
  if (!acc.type) return { ok: false, error: '请输入邮箱、用户名或 11 位手机号' };
  if (!pwd) return { ok: false, error: '请输入登录口令' };

  const u = findByAccount(acc.type, acc.value);
  const k = acc.type + ':' + acc.value;
  const f = fails[k];
  if (f && f.count >= MAX_FAIL && Date.now() - f.at < LOCK_MS) {
    const left = Math.ceil((LOCK_MS - (Date.now() - f.at)) / 60000);
    return { ok: false, error: '尝试次数过多，请 ' + left + ' 分钟后再试，或联系 AI 管理员重置' };
  }
  if (!u) {
    fails[k] = { count: ((f && f.count) || 0) + 1, at: Date.now() };
    return { ok: false, error: '账号或口令不正确' };
  }
  if ((u.status || 'active') !== 'active') return { ok: false, error: '该账号已停用，请联系 AI 管理员' };
  /* 创作者入口：只允许 creator 身份登录，其他账号一律拒绝 */
  if (p.onlyCreator && u.role !== 'creator') {
    fails[k] = { count: ((f && f.count) || 0) + 1, at: Date.now() };
    return { ok: false, error: '该账号无权进入平台管理中心' };
  }
  if (!checkPwd(pwd, u)) {
    fails[k] = { count: ((f && f.count) || 0) + 1, at: Date.now() };
    const left = MAX_FAIL - fails[k].count;
    return { ok: false, error: left > 0 ? '账号或口令不正确，还可尝试 ' + left + ' 次' : '尝试次数过多，请 5 分钟后再试' };
  }
  delete fails[k];

  const s = ensure();
  const rec = arr(s.users).find(function (x) { return x.id === u.id; });
  if (rec) { rec.lastLoginAt = U.now(); store.saveGlobal(s); }
  const token = issue(u);
  return {
    ok: true, token: token, user: view(u),
    home: homeOf(u)
  };
}

function me(p) {
  const token = str((p && p.token) || '');
  if (!token) return { ok: false, error: '未登录' };
  const s = ensure();
  const sess = arr(s.authSessions).find(function (x) { return x.token === token; });
  if (!sess) return { ok: false, error: '登录已过期，请重新登录' };
  if (sess.exp && new Date(sess.exp).getTime() < Date.now()) return { ok: false, error: '登录已过期，请重新登录' };
  const u = arr(s.users).find(function (x) { return x.id === sess.userId; });
  if (!u) return { ok: false, error: '账号不存在' };
  if ((u.status || 'active') !== 'active') return { ok: false, error: '该账号已停用' };
  return { ok: true, user: view(u), home: homeOf(u) };
}

/* 不同身份的落地页：创作者进平台管理中心，管理员进应用中心，运营进工作台 */
function homeOf(u) {
  if (!u) return '#home';
  if (u.role === 'creator') return '#admin-roi';
  if (u.role === 'admin') return '#admin-apps';
  return '#home';
}

function logout(p) {
  const token = str((p && p.token) || '');
  const s = ensure();
  s.authSessions = arr(s.authSessions).filter(function (x) { return x.token !== token; });
  store.saveGlobal(s);
  return { ok: true };
}

/* ---------- 账号管理鉴权 ----------
 * 谁能开账号：管理员 + 平台创作者。
 * 创作者（平台方）的定位就是负责给客户开号发权限，把它挡在外面会造成
 * 「AI 管理员和创作者职责重复」的错觉 —— 现在创作者直接就能管。
 * 运营账号仍然不能。
 */
function adminOf(p) {
  const r = me(p);
  if (!r.ok) return { ok: false, error: r.error };
  if (r.user.role !== 'admin' && r.user.role !== 'creator') {
    return { ok: false, error: '只有平台创作者或 AI 管理员可以执行此操作' };
  }
  return { ok: true, user: r.user };
}

/* ---------- 用户管理（仅 AI 管理员） ---------- */
function permCatalog() {
  let agents = [], skills = [];
  try {
    const hub = require('./agent-hub');
    agents = hub.AGENTS.map(function (a) { return { key: a.key, name: a.name }; });
    skills = hub.skillCatalog().map(function (x) { return { id: x.id, name: x.name, type: x.type }; });
  } catch (e) { /* 读取失败时留空，不编造清单 */ }
  return {
    agents: agents,
    skills: skills,
    data: [
      { key: 'products', name: '产品库 / ASIN 监控' },
      { key: 'knowledge', name: '知识库文件' },
      { key: 'competitor', name: '竞品库' },
      { key: 'keywords', name: '关键词库' },
      { key: 'reports', name: '业务报表' }
    ]
  };
}

function listUsers(p) {
  const auth = adminOf(p);
  if (!auth.ok) return auth;
  const s = ensure();
  const rows = arr(s.users).map(view);
  const recent = arr(s.authSessions).filter(function (x) { return x && x.token; });
  rows.forEach(function (r) {
    const t = recent.filter(function (x) { return x.userId === r.id; })
      .sort(function (a, b) { return str(b.at).localeCompare(str(a.at)); })[0];
    r.sessionAt = t ? t.at : null;
  });
  return {
    ok: true, users: rows, roles: ROLES,
    catalog: permCatalog(),
    stats: {
      total: rows.length,
      active: rows.filter(function (r) { return r.status === 'active'; }).length,
      ops: rows.filter(function (r) { return r.role === 'ops'; }).length,
      admin: rows.filter(function (r) { return r.role === 'admin'; }).length,
      online: rows.filter(function (r) { return r.sessionAt; }).length
    },
    me: auth.user
  };
}

function saveUser(p) {
  const auth = adminOf(p);
  if (!auth.ok) return auth;
  p = p || {};
  const item = p.user || {};
  const s = ensure();
  const list = arr(s.users);
  const editing = item.id ? list.find(function (x) { return x.id === item.id; }) : null;
  if (item.id && !editing) return { ok: false, error: '用户不存在' };

  const role = ROLES.some(function (r) { return r.key === item.role; }) ? item.role : (editing ? editing.role : 'ops');
  const email = item.email === undefined && editing ? str(editing.email).toLowerCase() : str(item.email).toLowerCase();
  const phone = item.phone === undefined && editing ? str(editing.phone) : str(item.phone).replace(/[^\d]/g, '').replace(/^86(?=1\d{10}$)/, '');
  const usernameRaw = item.username === undefined && editing ? str(editing.username) : str(item.username);
  const username = usernameRaw.toLowerCase();
  if (!email && !phone && !username) return { ok: false, error: '邮箱、用户名、手机号至少填一个，否则无法登录' };
  if (email && !emailOk(email)) return { ok: false, error: '邮箱格式不正确' };
  if (phone && !phoneOk(phone)) return { ok: false, error: '手机号需要是 11 位中国大陆号码' };
  if (username && !usernameOk(username)) return { ok: false, error: '用户名需字母开头、3-32 位，只能用字母/数字/下划线/点/横线' };
  const dupE = email && list.find(function (x) { return x.id !== (item.id || '') && str(x.email).toLowerCase() === email; });
  if (dupE) return { ok: false, error: '邮箱 ' + email + ' 已被「' + dupE.name + '」使用' };
  const dupP = phone && list.find(function (x) { return x.id !== (item.id || '') && str(x.phone) === phone; });
  if (dupP) return { ok: false, error: '手机号 ' + phone + ' 已被「' + dupP.name + '」使用' };
  const dupU = username && list.find(function (x) { return x.id !== (item.id || '') && str(x.username).toLowerCase() === username; });
  if (dupU) return { ok: false, error: '用户名 ' + username + ' 已被「' + dupU.name + '」使用' };
  const name = displayName(item.name, usernameRaw, email, phone);

  const pwd = String(item.pwd || item.password || '');
  if (!editing && !pwd) return { ok: false, error: '新用户需要设置初始口令' };
  if (pwd && pwd.length < MIN_LEN) return { ok: false, error: '口令至少 ' + MIN_LEN + ' 位' };

  const perms = item.perms || (editing && editing.perms) || { agents: [], skills: [], data: [] };
  const row = {
    id: editing ? editing.id : U.id('usr'),
    name: name, role: role, title: str(item.title).slice(0, 30),
    email: email, username: username, phone: phone,
    perms: {
      agents: arr(perms.agents).map(str).filter(Boolean),
      skills: arr(perms.skills).map(str).filter(Boolean),
      data: arr(perms.data).map(str).filter(Boolean)
    },
    status: item.status === 'disabled' ? 'disabled' : 'active',
    mustChangePwd: item.mustChangePwd !== undefined ? !!item.mustChangePwd : (editing ? !!editing.mustChangePwd : true),
    salt: editing ? editing.salt : null, hash: editing ? editing.hash : null,
    createdAt: editing ? editing.createdAt : U.now(),
    updatedAt: U.now(),
    lastLoginAt: editing ? editing.lastLoginAt : null,
    seeded: editing ? !!editing.seeded : false
  };
  if (pwd) {
    const ph = makePwd(pwd);
    row.salt = ph.salt; row.hash = ph.hash;
  }
  /* 不允许把最后一个 AI 管理员降级或停用，否则管理台会锁死 */
  if (editing && editing.role === 'admin' && (role !== 'admin' || row.status === 'disabled')) {
    const admins = list.filter(function (x) { return x.role === 'admin' && (x.status || 'active') === 'active' && x.id !== editing.id; });
    if (!admins.length) return { ok: false, error: '这是最后一个 AI 管理员，不能改成普通运营或停用' };
  }
  if (editing) {
    const i = list.findIndex(function (x) { return x.id === editing.id; });
    list[i] = row;
  } else {
    list.unshift(row);
  }
  s.users = list;
  /* 停用或改口令后，踢掉旧会话 */
  if (row.status === 'disabled' || pwd) {
    s.authSessions = arr(s.authSessions).filter(function (x) { return x.userId !== row.id; });
  }
  store.saveGlobal(s);
  return { ok: true, user: view(row), created: !editing };
}

/* 批量建账号：一次给多人开权限。复用 saveUser 的全部校验，逐条返回结果，
   某条失败不影响其它条；不伪造成功——每条都带真实 ok / error / user。 */
function batchSaveUsers(p) {
  const auth = adminOf(p);
  if (!auth.ok) return auth;
  p = p || {};
  const items = arr(p.users);
  if (!items.length) return { ok: false, error: '没有要创建的账号' };
  if (items.length > 200) return { ok: false, error: '一次最多创建 200 个账号' };
  const template = p.template || {};                 /* 统一权限模板 { role, perms: {...} } */
  const results = [];
  items.forEach(function (item, i) {
    item = item || {};
    const merged = {
      name: item.name, username: item.username, email: item.email, phone: item.phone,
      pwd: item.pwd || item.password, title: item.title,
      role: item.role || template.role || 'ops',
      perms: item.perms || template.perms || { agents: [], skills: [], data: [] },
      status: item.status
    };
    /* 复用单条保存的全部校验；带 token 通过 adminOf */
    const r = saveUser({ token: p.token, user: merged });
    results.push({
      index: i, ok: !!r.ok, error: r.ok ? '' : (r.error || '创建失败'),
      user: r.ok ? r.user : null, account: merged.username || merged.email || merged.phone || ''
    });
  });
  const created = results.filter(function (x) { return x.ok; }).length;
  return { ok: true, created: created, failed: results.length - created, total: results.length, results: results };
}

function removeUser(p) {
  const auth = adminOf(p);
  if (!auth.ok) return auth;
  const id = str(p.id);
  if (!id) return { ok: false, error: '缺少用户 ID' };
  if (id === auth.user.id) return { ok: false, error: '不能删除当前登录的账号' };
  const s = ensure();
  const list = arr(s.users);
  const u = list.find(function (x) { return x.id === id; });
  if (!u) return { ok: false, error: '用户不存在' };
  if (u.role === 'admin' && list.filter(function (x) { return x.role === 'admin' && x.id !== id; }).length === 0) {
    return { ok: false, error: '这是最后一个 AI 管理员，不能删除' };
  }
  s.users = list.filter(function (x) { return x.id !== id; });
  s.authSessions = arr(s.authSessions).filter(function (x) { return x.userId !== id; });
  store.saveGlobal(s);
  return { ok: true };
}

function changePwd(p) {
  const r = me(p);
  if (!r.ok) return r;
  const pwd = String((p && p.newPassword) || '');
  if (pwd.length < MIN_LEN) return { ok: false, error: '新口令至少 ' + MIN_LEN + ' 位' };
  const s = ensure();
  const u = arr(s.users).find(function (x) { return x.id === r.user.id; });
  if (!u) return { ok: false, error: '账号不存在' };
  if (!checkPwd(String(p.oldPassword || ''), u)) return { ok: false, error: '原口令不正确' };
  const ph = makePwd(pwd);
  u.salt = ph.salt; u.hash = ph.hash; u.mustChangePwd = false; u.updatedAt = U.now();
  store.saveGlobal(s);
  return { ok: true };
}

module.exports = {
  ROLES, normalize, emailOk, phoneOk, usernameOk, ensure, needInit, bootstrap, init, register, allowedViews,
  login, me, logout, adminOf, listUsers, saveUser, batchSaveUsers, removeUser, changePwd,
  creatorOf, creatorStatus, creatorSetupCode, initCreator, createDemo, resetDemo, sessionFor, homeOf, issue,
  hashPwd, makePwd, checkPwd, view,
  /* 供测试与受信任的内部调用签发会话（不经过密码校验） */
  issueSessionFor: function (userId) {
    const u = arr(ensure().users).find(function (x) { return x.id === userId; });
    if (!u) return '';
    return issue(u);
  }
};
