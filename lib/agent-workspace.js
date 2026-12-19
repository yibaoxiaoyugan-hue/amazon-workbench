/* Agent 工作空间：每个 Agent 的「今日工作汇报 / 任务 / 记忆与技能」
 *
 * 核心原则（PRD 第三条最强调的）：
 *   员工打开一个 Agent，第一眼应该看到「它今天做了什么、发现什么问题、有什么要我处理」，
 *   而不是空白聊天框。但绝不能为了填满页面编造工作成果——
 *   没跑就说没跑，失败就说失败原因，只做了一部分就说清哪些没做完。
 *
 * 四种汇报状态：
 *   empty   今天还没执行 → 显示「今日任务未执行」+ 引导发起
 *   failed  数据源失败   → 显示失败原因
 *   partial 部分完成     → 明确列出哪些未完成
 *   done    正常完成     → 显示成果、发现、待办、推送状态
 */
'use strict';
const store = require('./store');
const U = require('./util');

function arr(x) { return Array.isArray(x) ? x : []; }
function num(x) { return (x === null || x === undefined || x === '') ? null : Number(x); }
function today() { return new Date().toISOString().slice(0, 10); }

/* Agent 注册表：id、名称、职责、能看哪些数据、有哪些技能 */
const AGENTS = {
  chief: {
    key: 'chief', name: 'AI 总司令', short: '总',
    role: '统筹、分配、监督、汇报',
    scope: '全部店铺与产品',
    views: ['home', 'ai-logs', 'goals'],
    isChief: true,
    skills: ['跨模块诊断', '任务派发', '汇总报告', '异常监督', '消息推送']
  },
  'competitor-monitor': {
    key: 'competitor-monitor', name: 'asin竞品监控助手', short: '竞',
    role: '价格、促销、Listing 变化监控',
    scope: '监控组内的竞品与自家产品',
    views: ['competitor-monitor'],
    skills: ['价格比对', '促销识别', 'Listing 差异', '竞争影响分析']
  },
  listing: {
    key: 'listing', name: 'Listing 优化专家', short: 'L',
    role: '诊断、建议、优化',
    scope: '已授权 ASIN 的 Listing',
    views: ['listing'],
    skills: ['Listing 诊断', '关键词覆盖', '文案改写', '主图建议']
  },
  analytics: {
    key: 'analytics', name: '广告优化助手', short: '广',
    role: '搜索词、ACoS、投放诊断',
    scope: '已授权店铺的广告账户',
    views: ['analytics'],
    skills: ['ACoS 诊断', '搜索词分析', '否定词建议', '竞价调整建议']
  },
  inventory: {
    key: 'inventory', name: '供应链助手', short: '供',
    role: '库存、补货与断货风险',
    scope: '已授权 ASIN 的库存',
    views: ['inventory'],
    skills: ['库存健康', '补货计算', '断货预警']
  },
  'keyword-monitor': {
    key: 'keyword-monitor', name: '关键词监控助手', short: '词',
    role: '自然排名、关键词变化',
    scope: '监控关键词库',
    views: ['keyword-monitor'],
    skills: ['排名追踪', '关键词发现', '流量分析']
  }
};

/* 每个 Agent 的「今日能干什么」——用于汇报空态引导，不虚构成果 */
const TODAY_SCOPE = {
  chief: ['汇总各子 Agent 的完成情况', '识别跨模块风险', '挑出需要人工决策的事项'],
  'competitor-monitor': ['检查监控组内竞品价格与促销', '比对 Listing 变化', '生成竞争影响分析'],
  listing: ['诊断 Listing 质量问题', '给出改写建议', '标记待审核项'],
  analytics: ['分析广告 ACoS 与搜索词', '找浪费投放', '给出否定词建议'],
  inventory: ['计算可售天数', '识别断货风险', '给出补货建议'],
  'keyword-monitor': ['采集关键词排名', '比对上一次检查点', '标记下跌词']
};

/* ---------------- 今日工作汇报 ---------------- */
function buildReport(s, agent) {
  const d = today();
  const tasks = arr(s.agentTasks).concat(arr(s.tasks));
  /* 与该 Agent 相关的任务：Agent 自己执行的，或由它发起的 */
  const mine = tasks.filter(function (t) {
    if (agent.isChief) return true;   /* 总助手看全部 */
    return t.agentId === agent.key || t.source === 'agent' && (t.view || '').indexOf(agent.key) >= 0;
  });

  const todayTasks = mine.filter(function (t) {
    return String(t.createdAt || t.updatedAt || '').slice(0, 10) === d;
  });

  const doneTasks = todayTasks.filter(function (t) { return t.status === 'done'; });
  const runningTasks = todayTasks.filter(function (t) { return t.status === 'running'; });
  const failedTasks = todayTasks.filter(function (t) { return t.status === 'failed'; });
  const blockedTasks = todayTasks.filter(function (t) { return t.status === 'blocked' || t.status === 'awaiting_approval'; });

  /* 风险：与该 Agent 职责相关的未关闭事件 */
  const risks = arr(s.riskEvents).filter(function (r) {
    return r.status !== '已解决' && r.status !== '已忽略';
  });
  const myRisks = agent.isChief ? risks : risks.filter(function (r) {
    return (r.view || '').indexOf(agent.key) >= 0 || r.rule === agent.key;
  });

  /* 采集日志：判断今天有没有真的跑过 */
  const logs = arr(s.competitorMcpLogs).concat(arr(s.collectLogs)).filter(function (l) {
    return l && String(l.at || '').slice(0, 10) === d;
  });

  /* 决定汇报状态：这是「不编造」的关键 */
  let state = 'empty';
  let stateText = '';
  if (failedTasks.length && !doneTasks.length && !runningTasks.length) {
    state = 'failed';
    stateText = '今日执行失败';
  } else if (todayTasks.length && (runningTasks.length || blockedTasks.length)) {
    state = 'partial';
    stateText = '部分完成，仍有未结束的任务';
  } else if (doneTasks.length) {
    state = 'done';
    stateText = '今日已完成巡检';
  } else if (logs.length) {
    state = 'done';
    stateText = '今日有数据采集记录';
  } else {
    state = 'empty';
    stateText = '今日任务未执行';
  }

  /* 主要发现：从真实风险事件取，按等级排序 */
  const findings = myRisks.slice(0, 5).map(function (r) {
    return {
      id: r.id, level: r.level, title: r.ruleName, text: r.text,
      advice: r.advice || '', days: r.days || 1, view: r.view || '', asin: r.asin || ''
    };
  });

  /* 推送状态：从消息表取真实的发送状态 */
  const notes = arr(s.notifications || s.officeMessages || []).filter(function (n) {
    return String(n.at || n.createdAt || '').slice(0, 10) === d;
  });

  return {
    date: d,
    state: state,
    stateText: stateText,
    /* 统计卡：真实数字，没跑就是 0 */
    stats: [
      { label: agent.isChief ? '子 Agent 任务' : '已检查对象', value: todayTasks.length || logs.length || 0, unit: '项' },
      { label: '已完成', value: doneTasks.length, unit: '项' },
      { label: '待人工处理', value: myRisks.filter(function (r) { return r.status === '待处理'; }).length, unit: '项' },
      { label: '发现问题', value: myRisks.length, unit: '条' }
    ],
    findings: findings,
    pending: {
      running: runningTasks.map(function (t) { return { id: t.id, title: t.title, steps: arr(t.steps).length }; }),
      blocked: blockedTasks.map(function (t) { return { id: t.id, title: t.title, reason: t.error || '等待人工确认' }; }),
      failed: failedTasks.map(function (t) { return { id: t.id, title: t.title, reason: t.error || '执行失败' }; })
    },
    /* 空态时告诉用户这个 Agent 今天本该做什么 */
    canDo: TODAY_SCOPE[agent.key] || [],
    push: {
      sent: notes.filter(function (n) { return n.status === '已送达' || n.status === 'sent' || n.status === '平台已接受'; }).length,
      failed: notes.filter(function (n) { return n.status === '发送失败' || n.status === 'failed'; }).length,
      total: notes.length,
      note: notes.length ? '' : '今天还没有推送记录'
    },
    honestNote: state === 'empty'
      ? '这个 Agent 今天还没有执行任何任务。下面的「可以做什么」是它的能力范围，点「立即执行」才会真的开始工作。'
      : ''
  };
}

/* ---------------- 记忆与技能 ---------------- */
/* 四类内容：岗位知识 / Skill 与工具 / 工作经验 / Agent 偏好 */
function buildMemory(s, agent) {
  const all = arr(s.agentMemories);
  const mine = all.filter(function (m) { return m.agentKey === agent.key; });
  const byType = function (t) { return mine.filter(function (m) { return m.type === t; }); };

  /* 岗位知识：从工作台已有的知识库/规则读取 */
  const knowledge = byType('knowledge').map(function (m) {
    return { id: m.id, title: m.title, content: m.content, source: m.source || '手工录入', confirmed: true, updatedAt: m.updatedAt };
  });

  /* 技能：每个 Agent 声明的 skills + 工具能力开关 */
  const cap = arr(s.agentCapabilities)[0] || { values: {} };
  const skills = agent.skills.map(function (name) {
    return {
      name: name,
      /* 工具能力是全局开关，技能本身由 Agent 定义 */
      enabled: true,
      type: 'builtin'
    };
  });

  /* 工作经验：Agent 提议、人工确认后才生效 */
  const experience = byType('experience').map(function (m) {
    return {
      id: m.id, title: m.title, content: m.content,
      status: m.confirmed ? '已确认' : '待确认',
      confirmed: !!m.confirmed,
      source: m.source || 'Agent 提议',
      updatedAt: m.updatedAt
    };
  });

  /* 偏好：当前用户的设置 */
  const prefs = byType('preference').map(function (m) {
    return { id: m.id, title: m.title, content: m.content, updatedAt: m.updatedAt };
  });

  return {
    knowledge: knowledge,
    skills: skills,
    capabilities: cap.values || {},
    experience: experience,
    preferences: prefs,
    counts: {
      knowledge: knowledge.length,
      skills: skills.length,
      experience: experience.length,
      preferences: prefs.length
    },
    /* 明确告知：未确认的经验不会自动变成规则 */
    rule: '工作经验必须经人工确认后才会生效；未确认的只作为建议展示，不会影响判断。'
  };
}

/* ---------------- 总助手：团队汇报 ---------------- */
function buildTeamReport(s) {
  const keys = Object.keys(AGENTS).filter(function (k) { return !AGENTS[k].isChief; });
  return keys.map(function (k) {
    const a = AGENTS[k];
    const rep = buildReport(s, a);
    return {
      key: k, name: a.name, short: a.short,
      state: rep.state, stateText: rep.stateText,
      done: rep.stats[1].value, findings: rep.findings.length,
      pending: rep.pending.running.length + rep.pending.blocked.length + rep.pending.failed.length
    };
  });
}

/* ---------------- 主入口 ---------------- */
function view(p) {
  p = p || {};
  const key = String(p.agent || 'chief');
  const agent = AGENTS[key] || AGENTS.chief;
  const s = store.load();
  const report = buildReport(s, agent);
  const memory = buildMemory(s, agent);

  return {
    ok: true,
    generatedAt: U.now(),
    agent: {
      key: agent.key, name: agent.name, short: agent.short,
      role: agent.role, scope: agent.scope, isChief: !!agent.isChief, views: agent.views
    },
    report: report,
    memory: memory,
    team: agent.isChief ? buildTeamReport(s) : null,
    agents: Object.keys(AGENTS).map(function (k) {
      const a = AGENTS[k];
      return { key: a.key, name: a.name, short: a.short, role: a.role, isChief: !!a.isChief };
    }),
    /* 三种显示形态：工作空间 / 右侧抽屉 / 全屏，共用同一份数据 */
    modes: [
      { key: 'workspace', name: '完整工作空间' },
      { key: 'drawer', name: '右侧抽屉' },
      { key: 'fullscreen', name: '全屏' }
    ]
  };
}

/* 新增/更新记忆 */
function saveMemory(p) {
  p = p || {};
  const agentKey = String(p.agentKey || '');
  const type = String(p.type || '');
  if (!AGENTS[agentKey]) return { ok: false, error: '未知 Agent' };
  if (['knowledge', 'experience', 'preference'].indexOf(type) < 0) {
    return { ok: false, error: '记忆类型应为 knowledge / experience / preference' };
  }
  const title = String(p.title || '').trim();
  if (!title) return { ok: false, error: '标题不能为空' };

  const s = store.load();
  s.agentMemories = arr(s.agentMemories);
  const idx = s.agentMemories.findIndex(function (m) {
    return m.agentKey === agentKey && m.id === p.id;
  });
  /* 经验类默认待确认，防止 Agent 单方面把判断写成永久规则 */
  const confirmed = type === 'experience' ? !!p.confirmed : true;

  const rec = {
    id: p.id || U.id('mem'),
    agentKey: agentKey,
    type: type,
    title: title.slice(0, 120),
    content: String(p.content || '').slice(0, 2000),
    source: String(p.source || '手工录入'),
    confirmed: confirmed,
    updatedAt: U.now()
  };
  if (idx >= 0) s.agentMemories[idx] = Object.assign(s.agentMemories[idx], rec);
  else s.agentMemories.push(rec);
  store.save(s);
  return { ok: true, memory: rec };
}

function confirmMemory(p) {
  p = p || {};
  const s = store.load();
  s.agentMemories = arr(s.agentMemories);
  const m = s.agentMemories.filter(function (x) { return x.id === p.id; })[0];
  if (!m) return { ok: false, error: '找不到该条记忆' };
  if (p.remove) {
    s.agentMemories = s.agentMemories.filter(function (x) { return x.id !== p.id; });
  } else {
    m.confirmed = p.confirmed !== false;
    m.updatedAt = U.now();
  }
  store.save(s);
  return { ok: true };
}

module.exports = { view: view, saveMemory: saveMemory, confirmMemory: confirmMemory, AGENTS: AGENTS, TODAY_SCOPE: TODAY_SCOPE };
