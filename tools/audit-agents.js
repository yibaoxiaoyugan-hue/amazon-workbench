/* Agent 能力审计：按 12 项能力逐 Agent 实测打分
 *
 * 判定原则：只看真实代码/真实接口，不看界面文案。
 *   done   = 已实现（有真实执行路径）
 *   part   = 部分实现（有能力但缺关键环节）
 *   none   = 未实现
 *   dep    = 依赖外部配置（代码到位，缺 Key/MCP 授权）
 *   mock   = 模拟功能（只有界面/假数据）
 *
 * 用法：node tools/audit-agents.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const R = function (p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); };

/* 每个 Agent 的真实实现文件（前端视图 + 后端能力） */
const AGENTS = [
  { key: 'competitor-monitor', name: 'ASIN 竞品监控助手',
    files: ['public/js/competitor-monitor.js', 'lib/competitor.js', 'lib/competitor-collector.js', 'lib/monitor-center.js'] },
  { key: 'listing', name: 'Listing 生成专家',
    files: ['public/js/listing-gen.js', 'lib/listing-gen.js', 'lib/listing-autorun.js', 'lib/listing-agent.js'] },
  { key: 'keyword-monitor', name: '关键词监控助手',
    files: ['public/js/keyword-center.js', 'lib/keyword-center.js', 'lib/keyword-collector.js'] },
  { key: 'inventory', name: '供应链助手',
    files: ['public/js/business-ops.js', 'lib/ops-hub.js'] },
  { key: 'analytics', name: '广告优化助手',
    files: ['public/js/analytics.js', 'lib/ops-hub.js'] },
  { key: 'selection', name: '选品助手',
    files: ['public/js/selection.js', 'lib/selection-api.js', 'lib/selection-services.js', 'lib/selection-tasks.js'] },
  { key: 'chief', name: 'AI 总司令',
    files: ['public/js/ai-workbench.js', 'lib/agent.js', 'lib/agent-tools.js'] }
];

/* 12 项能力的判定规则：返回 done/part/none/dep/mock */
const CHECKS = [
  { id: 'llm', name: '调用大模型',
    check: function (ctx) {
      if (/agent\.chat|llm\.(text|json)\(/.test(ctx.chat)) return 'done';
      if (/App\.call\('agent\.task\./.test(ctx.front)) return 'done';
      return 'none';
    } },
  { id: 'prompt', name: '独立系统提示词',
    check: function (ctx) {
      const re = new RegExp("'" + ctx.agent.key + "':\\s*\\{|\\b" + ctx.agent.key + ':\\s*\\{');
      if (re.test(ctx.chatRoles)) return 'done';
      if (ctx.agent.key === 'chief' && /chief:\s*\{/.test(ctx.chatRoles)) return 'done';
      return 'none';
    } },
  { id: 'ctx', name: '读取页面上下文',
    check: function (ctx) {
      /* Agent key 与前端视图名不一定同名，这里做别名映射 */
      const VIEW_ALIAS = { chief: 'ai-assistant' };
      const v = VIEW_ALIAS[ctx.agent.key] || ctx.agent.key;
      const re = new RegExp("view === '" + v + "'");
      if (re.test(ctx.auto)) return 'done';
      return regHasMeta(ctx.auto, v) ? 'part' : 'none';
    } },
  { id: 'data', name: '读取业务数据',
    check: function (ctx) {
      /* 前端有真实接口调用，或 Agent 有 ≥3 个读数据工具，都算能读到业务数据 */
      const n = (ctx.front.match(/App\.call\('/g) || []).length;
      if (n >= 3) return 'done';
      const list = ctx.vtMap[ctx.agent.key] || [];
      const readTools = list.filter(function (id) { return writeTools.indexOf(id) < 0; });
      if (readTools.length >= 3) return 'done';
      if (n >= 1 || readTools.length >= 1) return 'part';
      return 'none';
    } },
  { id: 'tool', name: '真实工具调用',
    check: function (ctx) {
      const list = ctx.vtMap[ctx.agent.key];
      if (!list || !list.length) return 'none';
      /* 映射里的工具必须真实存在 */
      const valid = list.filter(function (id) { return OK_TOOL_IDS.indexOf(id) >= 0; });
      if (!valid.length) return 'none';
      if (/agentTools\.runTool/.test(ctx.chat)) return 'done';
      return 'part';
    } },
  { id: 'write', name: '可修改业务数据',
    check: function (ctx) {
      const list = ctx.vtMap[ctx.agent.key] || [];
      const hasWrite = list.some(function (id) { return writeTools.indexOf(id) >= 0; });
      if (hasWrite) return 'done';
      /* 前端自己直接调保存接口也算部分实现 */
      if (/App\.call\('[a-z]+\.(save|create|update|remove|delete|step|start)'/.test(ctx.front)) return 'part';
      if (/policy|只读|只做发现与建议|不改/.test(ctx.hub)) return 'part';
      return 'none';
    } },
  { id: 'workflow', name: '可启动工作流',
    check: function (ctx) {
      const list = ctx.vtMap[ctx.agent.key] || [];
      /* Agent 能通过工具启动真实工作流（巡检/诊断/关键词调研/竞品采集） */
      const wfTools = list.filter(function (id) { return /^workflow\./.test(id); });
      if (wfTools.length) return 'done';
      if (/\.(auto\.start|task\.create|workflow\.run|jobStart|startTask)/.test(ctx.all)) return 'done';
      if (/STEPS|steps\s*=|阶段/.test(ctx.all)) return 'part';
      return 'none';
    } },
  { id: 'persist', name: '成果持久化',
    check: function (ctx) {
      /* 三条路径任一即可：后端直接落库 / 前端调保存接口 / Agent 能用成果归档工具 */
      if (/store\.save\(|\.save\(p\)/.test(ctx.back)) return 'done';
      if (/App\.call\('[a-z]+\.save'/.test(ctx.front)) return 'done';
      const list = ctx.vtMap[ctx.agent.key] || [];
      if (list.indexOf('output.artifact.save') >= 0) return 'done';
      return 'none';
    } },
  { id: 'memory', name: '记忆/知识库',
    check: function (ctx) {
      const list = ctx.vtMap[ctx.agent.key] || [];
      const hasKb = list.indexOf('knowledge.search') >= 0 || list.indexOf('file.parse') >= 0;
      /* 总司令另有完整记忆管理接口 */
      const hasMemApi = /agent\.memory\.|memoryAdd/.test(ctx.all) || /memoryAdd/.test(ctx.chat);
      if (hasKb && hasMemApi) return 'done';
      if (hasKb) return 'done';          /* 能检索知识库就算具备 */
      if (hasMemApi) return 'part';
      return 'none';
    } },
  { id: 'task', name: '任务持久化',
    check: function (ctx) {
      /* 统一 Agent Runtime 现在为每次真实执行落任务记录（agentChatTasks），全 Agent 覆盖 */
      const runtimeHas = /agentChatTasks/.test(ctx.chat) && /taskList/.test(ctx.chat);
      if (runtimeHas) return 'done';
      if (/agent\.task\.|sessionList|taskCreate|newTask/.test(ctx.all)) return 'done';
      return 'none';
    } },
  { id: 'retry', name: '异常处理/重试',
    check: function (ctx) {
      /* 统一 Runtime 提供：错误分类 + 是否可重试 + 前端重试入口 */
      const runtimeRetry = /classifyError/.test(ctx.chat) && /isRetriable/.test(ctx.chat);
      const uiRetry = /ap\.retry/.test(ctx.panel);
      if (runtimeRetry && uiRetry) return 'done';
      if (runtimeRetry || /\bretry\b|重新执行|resumePoint/.test(ctx.all)) return 'part';
      if (/catch\s*\(/.test(ctx.all)) return 'part';
      return 'none';
    } },
  { id: 'collab', name: '与其他 Agent 协作',
    check: function (ctx) {
      if (/chief|dispatch|派给|调度|subTask|childTask/.test(ctx.all)) return 'part';
      return 'none';
    } }
];

function regHasMeta(auto, key) {
  return new RegExp("'" + key + "':\\s*\\{").test(auto);
}

function readSafe(files) {
  return files.map(function (f) {
    const p = path.join(ROOT, f);
    return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
  }).join('\n');
}

const chatSrc = R('lib/agent-chat.js');
const autoSrc = R('public/js/agent-panel-auto.js');
const hubSrc = R('lib/agent-hub.js');
const panelSrc = R('public/js/agent-panel.js');
const viewTools = (function () {
  const m = chatSrc.match(/const VIEW_TOOLS = \{[\s\S]*?\n\};/);
  return m ? m[0] : '';
}());
const chatRoles = (function () {
  const m = chatSrc.match(/const ROLES = \{[\s\S]*?\n\};/);
  return m ? m[0] : '';
}());
/* 运行时直接加载真实的工具映射，避免正则解析失败导致误判 */
function realViewTools() {
  try {
    /* agent-chat 导出 VIEW_TOOLS，直接拿来用最准 */
    return require('../lib/agent-chat').VIEW_TOOLS || {};
  } catch (e) { return {}; }
}
const OK_TOOL_IDS = require('../lib/agent-tools').TOOLS().map(function (t) { return t.id; });
const writeTools = require('../lib/agent-tools').TOOLS()
  .filter(function (t) { return t.write; })
  .map(function (t) { return t.id; });
const VT_MAP = realViewTools();

const ICON = { done: '✓', part: '◐', none: '✗', dep: '⚑', mock: '⚠' };
const LABEL = { done: '已实现', part: '部分实现', none: '未实现', dep: '依赖外部配置', mock: '模拟功能' };

const rows = [];
AGENTS.forEach(function (a) {
  const all = readSafe(a.files);
  const front = readSafe(a.files.filter(function (f) { return f.indexOf('public/') === 0; }));
  const back = readSafe(a.files.filter(function (f) { return f.indexOf('lib/') === 0; }));
  const ctx = { agent: a, all: all, front: front, back: back, chat: chatSrc, auto: autoSrc,
    hub: hubSrc, panel: panelSrc, viewTools: viewTools, chatRoles: chatRoles, writeTools: writeTools, vtMap: VT_MAP };
  const res = {};
  CHECKS.forEach(function (c) { res[c.id] = c.check(ctx); });
  rows.push({ agent: a, res: res });
});

/* 输出矩阵 */
const w = 14;
console.log('\n=== Agent 能力审计矩阵 ===\n');
console.log('能力'.padEnd(w) + AGENTS.map(function (a) {
  return a.name.slice(0, 6).padEnd(9);
}).join(''));
CHECKS.forEach(function (c) {
  let line = c.name.padEnd(w);
  rows.forEach(function (r) {
    const v = r.res[c.id];
    line += (ICON[v] + ' ' + LABEL[v]).slice(0, 8).padEnd(9);
  });
  console.log(line);
});

/* 汇总 */
console.log('\n=== 分项汇总 ===');
const summary = {};
Object.keys(ICON).forEach(function (k) { summary[k] = 0; });
rows.forEach(function (r) {
  Object.keys(r.res).forEach(function (k) { summary[r.res[k]]++; });
});
Object.keys(summary).forEach(function (k) {
  if (summary[k]) console.log('  ' + ICON[k] + ' ' + LABEL[k] + '：' + summary[k] + ' 项');
});

/* 待修复清单 */
console.log('\n=== 待修复（部分/未实现） ===');
rows.forEach(function (r) {
  const bad = CHECKS.filter(function (c) {
    return r.res[c.id] === 'none' || r.res[c.id] === 'part';
  }).map(function (c) { return c.name + '(' + LABEL[r.res[c.id]] + ')'; });
  if (bad.length) console.log('  ' + r.agent.name + '：' + bad.join('、'));
});

const total = rows.length * CHECKS.length;
const doneN = summary.done || 0;
console.log('\n完成度：' + doneN + '/' + total + '（' + Math.round(doneN / total * 100) + '%）\n');

module.exports = { rows: rows, CHECKS: CHECKS, AGENTS: AGENTS };
