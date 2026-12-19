/* 平台管理中心 · 数据聚合（创作者后台）
 *
 * 目标：让创作者一眼看到「有多少客户、赚了多少、用得怎么样、系统有没有问题」。
 * 原则：所有数字都有出处；没有数据的项目明确显示 0 或「暂无」，不编造。
 */
'use strict';
const store = require('./store');
const pa = require('./platform-admin');
const hub = require('./agent-hub');

function arr(x) { return Array.isArray(x) ? x : []; }
function s(x) { return x == null ? '' : String(x); }
function num(x) { const n = Number(x); return isFinite(n) ? n : 0; }
function round(x, d) { const p = Math.pow(10, d || 0); return Math.round(num(x) * p) / p; }
function todayStr() { return new Date().toISOString().slice(0, 10); }
function daysAgo(n) { return new Date(Date.now() - n * 86400000).toISOString().slice(0, 10); }

/* ---------------- 总览 ---------------- */
function overview() {
  const st = store.loadGlobal();
  const custs = pa.customers();
  const rev = pa.revenueSummary();
  const logs = arr(st.kwAgentLogs);
  const chatTasks = arr(st.agentChatTasks);

  const active = custs.filter(function (c) { return c.status === 'active'; });
  const team = custs.filter(function (c) { return c.type === 'team'; });
  const personal = custs.filter(function (c) { return c.type !== 'team'; });

  /* 会员即将到期（7 天内） */
  const expiring = active.filter(function (c) {
    const d = pa.daysLeft(c.expireAt);
    return d !== null && d >= 0 && d <= 7;
  });

  /* 今日任务：真实日志 + 对话任务 */
  const today = todayStr();
  const todayLogs = logs.filter(function (l) { return s(l.at).slice(0, 10) === today; });
  const todayTasks = chatTasks.filter(function (t) { return s(t.startedAt).slice(0, 10) === today; });
  const taskTotal = todayLogs.length + todayTasks.length;
  const taskFail = todayLogs.filter(function (l) { return !l.ok; }).length +
    todayTasks.filter(function (t) { return t.status === 'failed'; }).length;
  const successRate = taskTotal ? round((taskTotal - taskFail) / taskTotal * 100, 1) : null;

  /* 活跃度：按最近登录（无则按最近任务） */
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
  const monthAgo = new Date(Date.now() - 30 * 86400000).toISOString();
  const dau = custs.filter(function (c) { return s((c.stat || {}).lastLoginAt) >= weekAgo; }).length;
  const mau = custs.filter(function (c) { return s((c.stat || {}).lastLoginAt) >= monthAgo; }).length;

  /* 趋势：最近 7 天每日任务数（真实记录） */
  const trend = [];
  for (let i = 6; i >= 0; i--) {
    const d = daysAgo(i);
    const c1 = logs.filter(function (l) { return s(l.at).slice(0, 10) === d; }).length;
    const c2 = chatTasks.filter(function (t) { return s(t.startedAt).slice(0, 10) === d; }).length;
    trend.push({ day: d.slice(5), value: c1 + c2 });
  }

  /* 待办：只列需要创作者动手的真事 */
  const todos = [];
  if (expiring.length) {
    todos.push({ kind: 'expire', tone: 'orange', title: expiring.length + ' 个客户会员 7 天内到期',
      desc: expiring.slice(0, 3).map(function (c) { return c.name; }).join('、') + (expiring.length > 3 ? ' 等' : ''),
      act: 'customer' });
  }
  if (taskFail) {
    const failed = chatTasks.filter(function (t) { return t.status === 'failed'; }).slice(0, 3);
    todos.push({ kind: 'fail', tone: 'red', title: taskFail + ' 个任务执行失败',
      desc: failed.length ? failed.map(function (t) { return s(t.question).slice(0, 16); }).join('、') : '去运行监控看失败原因',
      act: 'monitor' });
  }
  const unusedCodes = pa.CODES().filter(function (c) { return c.status === 'unused'; }).length;
  if (unusedCodes > 0) {
    todos.push({ kind: 'code', tone: 'blue', title: unusedCodes + ' 个兑换码未核销',
      desc: '可用于开通新客户或续费', act: 'codes' });
  }
  if (!custs.length) {
    todos.push({ kind: 'empty', tone: 'gray', title: '还没有客户',
      desc: '先用兑换码或客户管理创建一个工作空间', act: 'customer' });
  }

  /* 授权账号统计：只看真实开出来的号，不含演示账号 */
  let accountsStat = { total: 0, active: 0, ops: 0, admin: 0, creator: 0, demo: 0, newThisMonth: 0 };
  try {
    const st = store.loadGlobal();
    const us = arr(st.users);
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const real = us.filter(function (u) { return !u.isDemo; });
    accountsStat = {
      total: real.length,
      active: real.filter(function (u) { return (u.status || 'active') === 'active'; }).length,
      ops: real.filter(function (u) { return u.role === 'ops'; }).length,
      admin: real.filter(function (u) { return u.role === 'admin'; }).length,
      creator: real.filter(function (u) { return u.role === 'creator'; }).length,
      demo: us.filter(function (u) { return u.isDemo; }).length,
      newThisMonth: real.filter(function (u) {
        return new Date(u.createdAt || 0).getTime() >= monthStart;
      }).length
    };
  } catch (e) { /* 读不到就保持 0，不影响总览其它卡片 */ }

  return {
    ok: true,
    kpi: {
      customers: custs.length,
      activeCustomers: active.length,
      paidCustomers: custs.filter(function (c) { return c.planId !== 'trial' && c.status === 'active'; }).length,
      teamCustomers: team.length,
      personalCustomers: personal.length,
      expiring: expiring.length,
      revenueMonth: rev.month,
      revenueTotal: rev.total,
      taskToday: taskTotal,
      successRate: successRate,
      dau: dau, mau: mau,
      /* 已开授权账号数：创作者最关心的运营指标之一 —— 给多少人开了号 */
      accounts: accountsStat
    },
    trend: trend,
    todos: todos,
    /* 口径说明：让创作者知道这些数是怎么来的 */
    note: '客户/收入/兑换码来自平台库；任务数来自真实执行日志与对话任务记录；'
      + (custs.length ? '' : '当前还没有客户数据，所以客户类指标为 0。')
  };
}

/* ---------------- 客户列表 ---------------- */
function customerList(p) {
  const q = s((p && p.q) || '').toLowerCase();
  const st = s((p && p.status) || '');
  let list = pa.customers();
  if (q) list = list.filter(function (c) {
    return (c.name + c.code + c.contact).toLowerCase().indexOf(q) >= 0;
  });
  if (st) list = list.filter(function (c) { return c.status === st; });
  return {
    ok: true,
    customers: list.map(function (c) {
      return Object.assign({}, c, {
        daysLeft: pa.daysLeft(c.expireAt),
        taskCount: num((c.stat || {}).tasks),
        fileCount: num((c.stat || {}).files),
        spend: num((c.stat || {}).spend)
      });
    })
  };
}

/* ---------------- 客户详情（7 个页签） ---------------- */
function customerDetail(id) {
  const c = pa.customerById(id);
  if (!c) return { ok: false, error: '客户不存在' };
  const g = store.loadGlobal();

  /* 团队：从用户表按 workspaceId 归属到该客户 */
  const memberUsers = arr(g.users).filter(function (u) { return u.workspaceId === c.id; });
  const members = memberUsers.map(function (u) {
    return { id: u.id, name: u.name, role: u.role, email: u.email, phone: u.phone, lastLoginAt: u.lastLoginAt };
  });

  /* 关键：该客户名下的任务/资料只在「成员各自账号自己的数据空间」里读取。
   * 没有绑定成员时这些页签就是空 —— 绝不读取当前登录人所在空间，
   * 否则点开别的账号会看到当前登录人自己的内容。 */
  const scopes = memberUsers.filter(function (u) { return !u.isDemo; }).map(function (u) {
    return store.loadScope('acct_' + String(u.id).replace(/[^A-Za-z0-9_]/g, ''));
  });
  function collect(fn) {
    const out = [];
    scopes.forEach(function (stx) {
      const part = fn(stx);
      if (Array.isArray(part)) out.push.apply(out, part);
    });
    return out;
  }

  /* 任务记录：成员空间里的真实日志 + 对话任务 */
  const logs = collect(function (stx) {
    return arr(stx.kwAgentLogs).map(function (l) {
      return { at: l.at, name: s((l.params || {}).view || l.tool || '任务'), ok: !!l.ok,
        ms: num(l.ms), error: l.error || null, tool: l.tool };
    });
  }).slice(0, 50);
  const chat = collect(function (stx) {
    return arr(stx.agentChatTasks).map(function (t) {
      return { at: t.startedAt, name: t.agentKey, question: t.question, ok: t.status === 'completed',
        ms: num(t.ms), error: t.error || null, tools: arr(t.tools) };
    });
  }).slice(0, 50);

  /* 资料：成员空间里的知识库文件 + Agent 生成成果 */
  const kbDocs = collect(function (stx) { return arr(stx.kbDocuments || stx.knowledgeDocs); });
  const artifacts = collect(function (stx) { return arr(stx.agentArtifacts); });

  const files = {
    total: kbDocs.length + artifacts.length,
    knowledge: kbDocs.length,
    artifacts: artifacts.length,
    list: kbDocs.slice(0, 30).map(function (d) {
      return { id: d.id, name: d.name || d.title, kind: 'knowledge', at: d.createdAt || d.updatedAt,
        size: d.size || 0, source: '客户上传/知识库' };
    }).concat(artifacts.slice(0, 20).map(function (a) {
      return { id: a.id, name: a.title, kind: 'artifact', at: a.createdAt,
        size: 0, source: 'Agent 生成' };
    }))
  };

  /* 会员与消费（平台全局账目） */
  const revList = arr(g.platformRevenue).filter(function (r) { return r.customerId === c.id; });

  /* 操作记录：平台侧维护记录（全局） */
  const ops = arr(g.platformAudit).filter(function (a) { return a.customerId === c.id; }).slice(0, 30);

  return {
    ok: true,
    customer: Object.assign({}, c, { daysLeft: pa.daysLeft(c.expireAt) }),
    tabs: {
      members: members,
      tasks: chat.concat(logs).sort(function (a, b) { return s(b.at).localeCompare(s(a.at)); }).slice(0, 50),
      files: files,
      revenue: { list: revList, total: round(revList.reduce(function (a, r) { return a + num(r.amount); }, 0), 2) },
      audit: ops,
      plan: pa.planById(c.planId),
      plans: pa.PLANS
    }
  };
}

/* ---------------- 运行监控 ---------------- */
function monitor(p) {
  const st = store.loadGlobal();
  const limit = Math.max(1, Math.min(num((p && p.limit) || 80), 300));
  const tasks = [];

  arr(st.agentChatTasks).forEach(function (t) {
    tasks.push({
      id: t.id, kind: 'chat',
      agent: t.agentKey, agentName: nameOfAgent(t.agentKey),
      customer: s((t.customerName || '')),
      question: s(t.question).slice(0, 120),
      status: t.status === 'completed' ? 'done' : (t.status === 'failed' ? 'failed' : (t.status || 'running')),
      at: t.startedAt || t.endedAt, ms: num(t.ms),
      tokens: num(t.tokens), error: t.error || null,
      tools: arr(t.tools), errorKind: t.errorKind || null
    });
  });
  arr(st.kwAgentLogs).forEach(function (l) {
    tasks.push({
      id: l.id, kind: 'tool',
      agent: s((l.params || {}).view || 'tool'), agentName: s((l.params || {}).view || l.tool || '工具调用'),
      customer: '',
      question: s((l.params || {}).q || l.tool),
      status: l.ok ? 'done' : 'failed',
      at: l.at, ms: num(l.ms), tokens: num(l.credits), error: l.error || null,
      tools: arr((l.params || {}).tools), errorKind: null
    });
  });

  tasks.sort(function (a, b) { return s(b.at).localeCompare(s(a.at)); });

  /* 筛选 */
  const f = (p && p.filter) || {};
  let out = tasks;
  if (f.status) out = out.filter(function (t) { return t.status === f.status; });
  if (f.agent) out = out.filter(function (t) { return t.agent === f.agent; });
  if (f.customer) out = out.filter(function (t) { return t.customer === f.customer; });

  const all = tasks;
  return {
    ok: true,
    total: all.length,
    running: all.filter(function (t) { return t.status === 'running'; }).length,
    failed: all.filter(function (t) { return t.status === 'failed'; }).length,
    done: all.filter(function (t) { return t.status === 'done'; }).length,
    tasks: out.slice(0, limit),
    /* 真实记录才有；没有记录时明确告知 */
    note: all.length ? '以上为真实执行记录（对话任务 + 工具调用日志）'
      : '暂无执行记录：还没有 Agent 真正跑过任务，这里不会显示模拟日志。'
  };
}

function nameOfAgent(key) {
  const a = arr(hub.AGENTS).find(function (x) { return x.key === key; });
  return a ? a.name : key;
}

/* ---------------- 客户数据中心（三栏） ---------------- */
function dataCenter(p) {
  const st = store.loadGlobal();
  const custs = pa.customers();
  const kbDocs = arr(st.kbDocuments || st.knowledgeDocs);
  const artifacts = arr(st.agentArtifacts);

  const groups = [
    { key: 'knowledge', name: '知识库文件', desc: '客户上传与成果沉淀', count: kbDocs.length },
    { key: 'artifact', name: 'Agent 成果', desc: 'Agent 生成并归档的成果', count: artifacts.length }
  ];

  const total = kbDocs.length + artifacts.length;
  return {
    ok: true,
    summary: {
      customers: custs.length,
      files: total,
      knowledge: kbDocs.length,
      artifacts: artifacts.length,
      storage: '—'      /* 真实存储大小需要文件服务统计，没有就标 —，不编造 */
    },
    customers: custs.map(function (c) {
      return { id: c.id, name: c.name, code: c.code, type: c.type, files: num((c.stat || {}).files) };
    }),
    groups: groups,
    files: {
      knowledge: kbDocs.slice(0, 100).map(function (d) {
        return { id: d.id, name: d.name || d.title, kind: 'knowledge',
          folder: d.folderName || '未分组', at: d.createdAt || d.updatedAt,
          size: d.size || 0, source: '客户上传 / 知识库' };
      }),
      artifact: artifacts.slice(0, 100).map(function (a) {
        return { id: a.id, name: a.title, kind: 'artifact',
          folder: a.module || 'AI 助手', at: a.createdAt, size: 0, source: 'Agent 生成' };
      })
    },
    note: total ? '' : '暂无文件：客户还没有上传资料或生成成果。'
  };
}

/* ---------------- 应用与 Skill 统一维护 ---------------- */
function apps() {
  const st = store.loadGlobal();
  const agents = arr(hub.AGENTS).map(function (a) {
    return {
      id: a.key, name: a.name, role: a.role, icon: a.icon, tone: a.tone,
      version: a.version || '1.0', status: 'live',
      agentId: a.agentId, desc: a.desc,
      skillCount: num(a.skillCount), toolCount: num(a.toolCount),
      plans: arr((a.usage && a.usage.plans) || []),
      usage: a.usage || null
    };
  });
  const registry = require('./app-registry');
  const builtin = registry.builtinApps();
  const skills = builtin.filter(function (x) { return x.type === 'skill' || x.category; });
  const workflows = builtin.filter(function (x) { return x.type === 'workflow'; });
  return {
    ok: true,
    summary: {
      agents: agents.length,
      skills: builtin.length,
      workflows: workflows.length,
      live: agents.length
    },
    agents: agents,
    items: builtin.slice(0, 60).map(function (x) {
      return { id: x.id, name: x.name, type: x.type || 'skill', status: x.status, category: x.category || '' };
    }),
    note: 'Skill 与工作流来自统一能力注册表；状态与线上下发版本一致。'
  };
}

/* ---------------- 账号审计 ---------------- */
function audit() {
  const st = store.loadGlobal();
  const users = arr(st.users).map(function (u) {
    return { id: u.id, name: u.name, role: u.role, email: u.email, phone: u.phone,
      status: u.status || 'active', lastLoginAt: u.lastLoginAt, createdAt: u.createdAt };
  });
  return { ok: true, users: users, total: users.length,
    note: users.length ? '以上为平台账号清单（创作者 / 管理员 / 运营）。' : '暂无账号；请先在创作者入口或登录页创建。' };
}

/* ---------------- 平台设置 ---------------- */
function settings() {
  const st = store.loadGlobal();
  const auth = require('./auth');
  const c = auth.creatorOf();
  return {
    ok: true,
    version: 'v1.0.0',
    env: process.env.NODE_ENV || '生产',
    storage: process.env.LI_DATA_DIR ? '自定义目录' : '本地 data/',
    creator: c ? (c.name + (c.email ? ' · ' + c.email : '')) : '尚未创建',
    kpi: { customers: pa.customers().length }
  };
}

module.exports = { overview, customerList, customerDetail, monitor, dataCenter, apps, audit, nameOfAgent, settings };
