/* 集中鉴权（AUD-001 / P0 修复）
 *
 * 漏洞背景：/api/rpc 曾完全不做会话校验，任何拿到分享链接的人都能直接读业务数据。
 *
 * 修复策略（默认拒绝 / 白名单放行）：
 *  1) RPC 分发前先判 action 是否属于「公开白名单」，不在白名单就必须有有效会话；
 *  2) 会话校验复用 auth.me（含过期、账号停用检查），失败即 401；
 *  3) 管理员专属 action 额外校验角色；
 *  4) 逐 action 做对象归属检查（跨用户/跨租户对象拒绝）；
 *  5) 错误信息不泄露内部细节（不告诉攻击者"这个 token 存在但过期"以外的信息）。
 *
 * 设计取舍：这里不做「每个 action 一张权限表」（易漏配），而是
 *   白名单公开 + 其余全部要求登录 + 敏感 action 额外要求管理员 +
 *   对象级归属校验。宁可误拒，不可误放。
 */
'use strict';

/* ---------- 公开 action：不需要登录即可调用 ---------- */
/* 只看得出「要不要登录」「能不能初始化管理员」这类信息，不含任何业务数据 */
const PUBLIC_ACTIONS = [
  'auth.bootstrap',   /* 首屏判断是否已初始化 */
  'auth.init',        /* 首次创建管理员 */
  'auth.register',    /* 注册（受团队开关控制） */
  'auth.login',
  'auth.creator.status',   /* 创作者入口：判断是否已有创作者账号 */
  'auth.creator.init',     /* 首次创建创作者账号 */
  'auth.demo.status',      /* 演示账号是否已就绪 */
  'auth.demo.init',        /* 首次创建演示账号并灌入演示数据 */
  /* auth.demo.reset 不在此列：重置演示口令需已登录会话，避免匿名篡改 */
  'auth.demo.enter',       /* 一键进入演示（仅演示账号，无真实数据） */
  'auth.me',          /* 前端用来校验会话 */
  'auth.logout'
];

/* ---------- 管理员专属 action ---------- */
/* 用前缀或精确名描述；命中即要求 role=admin */
const ADMIN_PATTERNS = [
  /^auth\.admin/,
  /^auth\.user/,        /* 用户增删改 */
  /^auth\.batch/,
  /^team\./,
  /^opsAdmin\./,
  /^ops\.admin/,
  /^config\./,          /* 密钥与全局配置 */
  /^modelConfig\./,
  /^connect\.save/,
  /^connect\.remove/,
  /^connector\.save/,
  /^connector\.remove/
];

/* 某些 action 前缀需要登录后按角色进一步判断的操作，统一在前缀表里标注 */
const ROLE_GUARDED = [
  { re: /^sec\.|^secret\.|^vault\./, reason: '密钥相关操作仅管理员可用' }
];

/* 创作者专属：平台管理中心的一切数据（客户、收入、全平台日志）都只对 creator 开放。
   管理员和运营账号即使已登录，也必须被拒绝 —— 这是商业化数据，不是业务数据。 */
const CREATOR_ONLY = [
  /^platform\./
];

function needsCreator(action) {
  return CREATOR_ONLY.some(function (re) { return re.test(action); });
}

function isPublic(action) {
  return PUBLIC_ACTIONS.indexOf(action) >= 0;
}

function needsAdmin(action) {
  return ADMIN_PATTERNS.some(function (re) { return re.test(action); });
}

/* ---------- 主体解析 ---------- */
/* 从请求体里取 token；兼容 payload.token 与顶层 token */
function extractToken(payload, headers) {
  if (payload && typeof payload.token === 'string' && payload.token) return payload.token;
  const h = headers || {};
  const auth = h['authorization'] || h['Authorization'];
  if (auth && /^Bearer\s+/i.test(auth)) return String(auth).replace(/^Bearer\s+/i, '').trim();
  if (h['x-session-token']) return String(h['x-session-token']);
  return '';
}

/* 校验并返回主体 { user, token } 或 { error, code } */
function authenticate(authMod, token) {
  if (!token) return { error: '未登录，请先登录后再操作', code: 401 };
  let r;
  try { r = authMod.me({ token: token }); }
  catch (e) { return { error: '会话校验失败', code: 401 }; }
  if (!r || !r.ok) return { error: (r && r.error) || '登录已失效，请重新登录', code: 401 };
  return { user: r.user, token: token };
}

/* ---------- 对象级归属校验 ---------- */
/* 检查某个资源是否属于当前用户/租户。
 * 说明：本系统的业务数据目前是"单组织单租户"模型（store 全局），
 * 因此归属校验的边界是：会话有效 = 可访问本组织数据；
 * 用户私有资源（如个人相关记录）通过 ownerId/actor 字段校验。
 * 这里给出统一入口，后续接入多租户时只需扩展本函数。 */
function canAccessResource(user, resource, opts) {
  if (!user) return { ok: false, error: '未登录' };
  if (!resource) return { ok: false, error: '对象不存在' };
  const o = opts || {};
  /* 租户校验：资源带 tenantId 时必须与用户租户一致 */
  if (resource.tenantId !== undefined && resource.tenantId !== null) {
    if (String(resource.tenantId) !== String(user.tenantId || '')) {
      return { ok: false, error: '无权访问该租户的数据' };
    }
  }
  /* 私有资源校验：明确标记 private 的，只有本人或管理员可读 */
  if (o.private && resource.ownerId) {
    const isOwner = String(resource.ownerId) === String(user.id);
    const isAdmin = user.role === 'admin';
    if (!isOwner && !isAdmin) return { ok: false, error: '无权访问他人数据' };
  }
  return { ok: true };
}

/* ---------- 主入口：在 dispatch 之前调用 ---------- */
/* 返回 { ok:true, user } 或 { ok:false, code, error } */
function guard(action, payload, headers, authMod) {
  const act = String(action || '').trim();
  if (!act) return { ok: false, code: 400, error: '缺少 action' };

  if (isPublic(act)) return { ok: true, user: null, public: true };

  const token = extractToken(payload, headers);
  const auth = authenticate(authMod, token);
  if (auth.error) return { ok: false, code: auth.code, error: auth.error };

  const user = auth.user;
  /* 创作者专属数据：先判 creator，再判管理员，避免 admin 越过平台数据边界 */
  if (needsCreator(act) && user.role !== 'creator') {
    return { ok: false, code: 403, error: '平台管理中心仅创作者可访问' };
  }
  if (needsAdmin(act) && user.role !== 'admin' && user.role !== 'creator') {
    return { ok: false, code: 403, error: '该操作需要管理员权限' };
  }
  const guarded = ROLE_GUARDED.find(function (g) { return g.re.test(act); });
  if (guarded && user.role !== 'admin' && user.role !== 'creator') {
    return { ok: false, code: 403, error: guarded.reason };
  }
  return { ok: true, user: user, token: auth.token };
}

module.exports = {
  PUBLIC_ACTIONS, ADMIN_PATTERNS, CREATOR_ONLY, isPublic, needsAdmin, needsCreator,
  extractToken, authenticate, canAccessResource, guard
};
