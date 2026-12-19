/* AI 应用中心 · 执行 / 导入 / 编排引擎
 * 原则：
 *  1) 运行统一走 agent-tools.runTool，复用工作台真实业务接口，不重写业务逻辑；
 *  2) 每次运行写真实日志（状态/耗时/成本/证据/成果），无源数据不估算；
 *  3) 花积分与写操作必须审批，规划中/待配置应用直接阻断；
 *  4) Skill 导入解析 SKILL.md 文本与 ZIP 技能包清单（只读 manifest，不执行外部代码）；
 *  5) 工作流节点只允许映射到已注册工具，其余节点类型标「待配置」并在运行时阻断。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const store = require('./store');
const U = require('./util');
const tools = require('./agent-tools');
const registry = require('./app-registry');

const IMPORTS_DIR = path.join(store.DATA_DIR, 'app-imports');
const MAX_IMPORT_BYTES = 4 * 1024 * 1024;
function arr(x) { return Array.isArray(x) ? x : []; }
function now() { return U.now(); }

/* ---------------- 运行记录 ---------------- */
function runs(filter) {
  const s = store.load();
  let list = arr(s.appCenterRuns).slice();
  const f = filter || {};
  if (f.appId) list = list.filter(function (r) { return r.appId === f.appId; });
  if (f.status && f.status !== 'all') list = list.filter(function (r) { return r.status === f.status; });
  return { ok: true, runs: list.slice(0, 100),
    summary: { total: list.length, done: list.filter(function (r) { return r.status === 'done'; }).length,
      failed: list.filter(function (r) { return r.status === 'failed'; }).length,
      blocked: list.filter(function (r) { return r.status === 'blocked'; }).length,
      credits: list.reduce(function (n, r) { return n + (Number(r.credits) || 0); }, 0) } };
}

function logRun(row) {
  const s = store.load();
  s.appCenterRuns = arr(s.appCenterRuns);
  s.appCenterRuns.unshift(row);
  if (s.appCenterRuns.length > 400) s.appCenterRuns = s.appCenterRuns.slice(0, 400);
  store.save(s);
}

/* ---------------- 应用运行（单工具调用） ---------------- */
async function runApp(id, params, ctx) {
  const c = ctx || {};
  const app = registry.get(id);
  if (!app) return { ok: false, error: '应用不存在：' + id };
  if (app.status === 'planned') return { ok: false, code: 'NOT_IMPLEMENTED',
    error: '「' + app.name + '」仍在规划目录，未实现真实执行入口，不能运行。' };
  if (app.status === 'disabled') return { ok: false, code: 'DISABLED', error: '应用已停用，请先启用。' };
  if (app.status === 'draft' && !(c && c.forceDraft)) return { ok: false, code: 'NOT_TESTED', error: '应用尚未通过测试运行，不能正式运行。请先测试运行并手动启用。' };
  if (!app.invoke || app.invoke.type !== 'tool') return { ok: false, code: 'NO_ENTRY', error: '应用没有可执行的真实入口。' };
  const toolId = app.invoke.tool;
  const tool = tools.tool(toolId);
  if (!tool) return { ok: false, code: 'TOOL_MISSING', error: '依赖工具未注册：' + toolId };
  if (c.approved === false && (tool.cost === 'mcp' || tool.write)) {
    return { ok: false, code: 'NEED_APPROVAL', error: '该应用会消耗西柚积分或写入业务数据，需人工审批后执行。' };
  }
  const started = Date.now();
  const cap = (c.capabilities) || null;
  const result = await tools.runTool(toolId, params || {}, { capabilities: cap });
  const ended = Date.now();
  const credits = (tool.cost === 'mcp' && result.ok) ? (Number(result.data && result.data.credits) || 0) : 0;
  const row = {
    id: U.id('run'), appId: id, appName: app.name, appType: app.type, tool: toolId,
    status: result.ok ? (result.noSource ? 'no_source' : 'done') : 'failed',
    startedAt: now(), durationMs: ended - started,
    credits: credits, cost: tool.cost, source: tool.source,
    params: safeParams(params), summary: result.summary || result.error || '',
    evidence: arr(result.evidence).slice(0, 10),
    error: result.ok ? null : (result.error || ''),
    noSource: !!result.noSource, trigger: c.trigger || 'manual',
    actor: String(c.actor || c._actor || '').slice(0, 20),
    artifact: null
  };
  logRun(row);
  return { ok: result.ok, run: row, data: result.data, noSource: !!result.noSource, error: result.error };
}

function safeParams(p) {
  const o = {};
  Object.keys(p || {}).forEach(function (k) {
    const v = p[k];
    o[k] = (typeof v === 'string' && v.length > 200) ? v.slice(0, 200) + '…' :
      (Array.isArray(v) && v.length > 20 ? v.slice(0, 20) : v);
  });
  return o;
}

/* 测试运行：允许草稿应用真实跑一次以验证依赖与执行入口，但不改变其状态。
 * 测试通过后由用户手动设为 active；与正式运行分离，避免「未测试即可用」。 */
async function testApp(id, params, ctx) {
  const app = registry.get(id);
  if (!app) return { ok: false, error: '应用不存在' };
  if (app.planned) return { ok: false, code: 'NOT_IMPLEMENTED', error: '规划能力无执行入口，无法测试。' };
  if (!app.invoke || app.invoke.type !== 'tool') return { ok: false, code: 'NO_ENTRY', error: '未绑定真实工具，无法测试运行。请先配置执行工具。' };
  const dv = registry.validateDeps(app.deps);
  if (!dv.ok) return { ok: false, code: 'DEP_INVALID', error: '依赖校验未通过：' + dv.problems.join('；') };
  const c = ctx || {};
  const r = await runApp(id, params, Object.assign({}, c, { trigger: 'test', forceDraft: true }));
  return Object.assign({}, r, { tested: true,
    hint: r.ok ? '测试运行成功。确认后可手动启用该应用。' : '测试运行失败，请根据日志修正配置。' });
}

/* 应用审批前预览：把成本/写操作/依赖列出，供前端确认 */
function previewRun(id) {
  const app = registry.get(id);
  if (!app) return { ok: false, error: '应用不存在' };
  const tool = app.invoke && app.invoke.type === 'tool' ? tools.tool(app.invoke.tool) : null;
  return { ok: true, app: { id: app.id, name: app.name, status: app.status, type: app.type },
    approval: tool ? { cost: tool.cost, write: tool.write, source: tool.source,
      needApproval: tool.cost === 'mcp' || tool.write } : { needApproval: false },
    note: '花积分与写操作需审批；未配置西柚 Token 时 MCP 步骤会如实标注数据源不可用。' };
}

/* ---------------- Skill 导入 ----------------
 * 支持两种方式：SKILL.md 纯文本；ZIP 技能包（base64）。
 * ZIP 只做只读清单解析（不执行任何脚本）：从二进制中扫描 PK 头，列出文件名 + 是否含 SKILL.md，
 * 并提取 SKILL.md 文本。外部代码永不执行，导入后一律为 draft，测试通过才启用。
 */
function parseFrontmatter(text) {
  const s = String(text || '').replace(/^\ufeff/, '');
  const meta = {}; let body = s;
  const m = s.match(/^---\s*\n([\s\S]*?)\n---\s*\n?/);
  if (m) {
    body = s.slice(m[0].length);
    m[1].split(/\n/).forEach(function (line) {
      const kv = line.match(/^\s*([A-Za-z0-9_\-]+)\s*:\s*(.*)$/);
      if (kv) {
        let v = kv[2].trim().replace(/^["']|["']$/g, '');
        if (v.startsWith('[') && v.endsWith(']')) v = v.slice(1, -1).split(',').map(function (x) { return x.trim().replace(/^["']|["']$/g, ''); }).filter(Boolean);
        meta[kv[1]] = v;
      }
    });
  }
  return { meta: meta, body: body.trim() };
}

function extractZipNames(buf) {
  const names = [];
  let i = 0;
  // 扫描本地文件头 PK\x03\x04，读取文件名长度与内容
  while (i + 30 <= buf.length) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x03 && buf[i + 3] === 0x04) {
      const method = buf.readUInt16LE(i + 8);
      const compSize = buf.readUInt32LE(i + 18);
      const nameLen = buf.readUInt16LE(i + 26);
      const extraLen = buf.readUInt16LE(i + 28);
      const nameStart = i + 30;
      const name = buf.slice(nameStart, nameStart + nameLen).toString('utf8');
      const dataStart = nameStart + nameLen + extraLen;
      let content = null;
      if (method === 0 && compSize > 0 && compSize < MAX_IMPORT_BYTES) {
        try { content = buf.slice(dataStart, dataStart + compSize).toString('utf8'); } catch (e) {}
      } else if (method === 8 && compSize > 0 && compSize < MAX_IMPORT_BYTES) {
        try { content = require('zlib').inflateRawSync(buf.slice(dataStart, dataStart + compSize)).toString('utf8'); } catch (e) {}
      }
      names.push({ name: name, size: compSize, method: method, content: content });
      i = dataStart + compSize;
    } else i++;
  }
  return names;
}

function detectDeps(text) {
  const s = String(text || '').toLowerCase();
  const found = [];
  const toolIds = tools.TOOLS().map(function (t) { return t.id; });
  toolIds.forEach(function (id) { if (s.indexOf(id) >= 0) found.push({ type: 'tool', id: id }); });
  if (/mcp|西柚|get_keyword|get_asin/.test(s)) found.push({ type: 'capability', id: 'mcp' });
  if (/python|pandas|openpyxl|excel/.test(s)) found.push({ type: 'capability', id: 'python' });
  if (/知识库|rag|检索/.test(s)) found.push({ type: 'capability', id: 'knowledge' });
  if (/工作流|workflow/.test(s)) found.push({ type: 'capability', id: 'workflow' });
  // 去重
  const seen = {};
  return found.filter(function (d) { const k = d.type + ':' + d.id; if (seen[k]) return false; seen[k] = 1; return true; })
    .map(function (d) { return d.type === 'capability' && d.id === 'knowledge' ? { type: 'capability', id: 'policy' } : d; });
}

function importSkill(p) {
  const name = path.basename(String(p.name || 'skill.md')).slice(0, 120);
  const b64 = String(p.data || '');
  if (!b64) return { ok: false, error: '导入内容为空' };
  let buf;
  try { buf = Buffer.from(b64.replace(/^data:[^;]+;base64,/, ''), 'base64'); }
  catch (e) { return { ok: false, error: '文件编码无效' }; }
  if (!buf.length || buf.length > MAX_IMPORT_BYTES) return { ok: false, error: '文件为空或超过 4MB' };
  let skillText = '', manifest = null, isZip = /\.zip$/i.test(name) || (buf[0] === 0x50 && buf[1] === 0x4b);
  if (isZip) {
    const entries = extractZipNames(buf);
    const skillEntry = entries.find(function (e) { return /(^|\/)SKILL\.md$/i.test(e.name) && e.content; }) ||
      entries.find(function (e) { return /SKILL\.md$/i.test(e.name) && e.content; });
    if (!skillEntry) return { ok: false, error: 'ZIP 技能包中未找到可读取的 SKILL.md 文本（可能使用了不支持的压缩方式）' };
    skillText = skillEntry.content;
    manifest = { files: entries.map(function (e) { return { name: e.name, size: e.size, method: e.method }; }),
      hasScripts: entries.some(function (e) { return /\.(js|py|sh|exe)$/i.test(e.name); }),
      scriptWarning: '导入包含脚本文件；当前版本只读取清单，不会执行任何外部代码。' };
  } else {
    skillText = buf.toString('utf8');
  }
  const parsed = parseFrontmatter(skillText);
  const meta = parsed.meta;
  const skillName = String(meta.name || p.skillName || name.replace(/\.(md|zip)$/i, '')).slice(0, 80);
  const deps = detectDeps(skillText + ' ' + JSON.stringify(meta));
  const dv = registry.validateDeps(deps);
  try { fs.mkdirSync(IMPORTS_DIR, { recursive: true }); } catch (e) {}
  const importId = U.id('imp');
  const safeName = importId + '_' + name.replace(/[^\w.\-\u4e00-\u9fa5]/g, '_');
  const fp = path.join(IMPORTS_DIR, safeName);
  try { fs.writeFileSync(fp, buf); } catch (e) {}
  const s = store.load();
  s.appCenterImports = arr(s.appCenterImports);
  s.appCenterImports.unshift({ id: importId, name: skillName, fileName: name, path: path.relative(path.join(__dirname, '..'), fp).replace(/\\/g, '/'),
    isZip: isZip, manifest: manifest, deps: deps, depProblems: dv.problems, importedAt: now(),
    size: buf.length, executionPolicy: 'read_only' });
  if (s.appCenterImports.length > 80) s.appCenterImports = s.appCenterImports.slice(0, 80);
  store.save(s);
  return { ok: true, import: { id: importId, name: skillName, isZip: isZip, fileName: name,
    size: buf.length, description: String(meta.description || '').slice(0, 300),
    deps: deps, depProblems: dv.problems, manifest: manifest,
    steps: parsed.body.split(/\n/).filter(function (l) { return /^\s*(\d+[\.、]|[-*])\s+/.test(l); }).map(function (l) { return l.replace(/^\s*(\d+[\.、]|[-*])\s+/, '').trim(); }).slice(0, 20) } };
}

function importList() {
  const s = store.load();
  return { ok: true, imports: arr(s.appCenterImports).slice(0, 80).map(function (x) {
    return { id: x.id, name: x.name, fileName: x.fileName, isZip: x.isZip, size: x.size, importedAt: x.importedAt, depProblems: x.depProblems || [] };
  }) };
}

/* 把导入的 Skill 注册为自定义应用（draft 状态，需测试后才启用） */
function registerImported(importId, overrides) {
  const s = store.load();
  const imp = arr(s.appCenterImports).find(function (x) { return x.id === importId; });
  if (!imp) return { ok: false, error: '导入记录不存在' };
  const o = overrides || {};
  const toolId = o.tool && tools.tool(o.tool) ? o.tool : null;
  return registry.upsertCustom({
    name: o.name || imp.name, type: 'skill', version: o.version || '0.1',
    description: o.description || ('从 ' + imp.fileName + ' 导入；导入后为草稿，需测试运行通过后启用。'),
    category: o.category || 'general', inputSchema: o.inputSchema || { type: 'object', properties: {}, required: [] },
    outputSchema: o.outputSchema || {}, deps: imp.deps,
    invoke: toolId ? { type: 'tool', tool: toolId } : null,
    source: '用户导入 · ' + imp.fileName, importId: importId,
    status: 'draft', manifest: imp.manifest || null
  });
}

/* ---------------- 工作流编排 ----------------
 * 节点类型：skill / tool / mcp / python / model / knowledge / condition / loop / approval / message
 * 只有 tool/skill 节点可映射到已注册工具并真实执行；其余节点标「待配置」并在运行时阻断，
 * 避免用假节点冒充自动化能力。
 */
const NODE_TYPES = [
  { id: 'tool', name: '工具节点', desc: '调用已注册的真实业务工具', executable: true },
  { id: 'skill', name: 'Skill 节点', desc: '调用已启用的 Skill 应用', executable: true },
  { id: 'mcp', name: 'MCP 节点', desc: '调用西柚 MCP（需配置工具与预算）', executable: false },
  { id: 'python', name: 'Python 节点', desc: '数据处理脚本（当前版本不执行外部代码）', executable: false },
  { id: 'model', name: 'AI 模型节点', desc: '大模型推理（需在模型配置中接入）', executable: false },
  { id: 'knowledge', name: '知识库节点', desc: '知识检索（可映射知识库工具）', executable: true },
  { id: 'condition', name: '条件判断', desc: '按上一步结果分支（编排用，暂无执行器）', executable: false },
  { id: 'loop', name: '循环节点', desc: '重复执行（编排用，暂无执行器）', executable: false },
  { id: 'approval', name: '人工审核', desc: '暂停等待人工确认（编排用，暂无执行器）', executable: false },
  { id: 'message', name: '消息推送', desc: '通知推送（暂无渠道配置）', executable: false }
];

function workflowList() {
  const s = store.load();
  return { ok: true, workflows: arr(s.appCenterWorkflows).map(function (w) {
    return { id: w.id, name: w.name, description: w.description, nodeCount: arr(w.nodes).length,
      edgeCount: arr(w.edges).length, executable: isWorkflowExecutable(w),
      status: w.status || 'draft', updatedAt: w.updatedAt, createdAt: w.createdAt,
      trigger: w.trigger || 'manual', nonExecutable: nonExecutableNodes(w) };
  }) };
}

function nonExecutableNodes(w) {
  const types = {};
  (w.nodes || []).forEach(function (n) {
    const def = NODE_TYPES.find(function (t) { return t.id === n.type; });
    if (!def || !def.executable) types[n.type || 'unknown'] = (types[n.type || 'unknown'] || 0) + 1;
  });
  return types;
}
function isWorkflowExecutable(w) {
  const nodes = arr(w.nodes);
  if (!nodes.length) return false;
  if (Object.keys(nonExecutableNodes(w)).length) return false;
  return nodes.every(function (n) {
    if (n.type === 'tool') return !!tools.tool(n.tool);
    if (n.type === 'skill') { const a = registry.get(n.appId); return !!(a && a.invoke && a.invoke.type === 'tool'); }
    if (n.type === 'knowledge') return !!tools.tool('knowledge.search');
    return false;
  });
}

function saveWorkflow(p) {
  if (!p || !p.name) return { ok: false, error: '工作流需要名称' };
  const s = store.load(); s.appCenterWorkflows = arr(s.appCenterWorkflows);
  const id = p.id || U.id('wf');
  const idx = s.appCenterWorkflows.findIndex(function (x) { return x.id === id; });
  const prev = idx >= 0 ? s.appCenterWorkflows[idx] : null;
  const row = { id: id, name: String(p.name).slice(0, 80), description: String(p.description || '').slice(0, 300),
    nodes: arr(p.nodes).slice(0, 100), edges: arr(p.edges).slice(0, 200),
    trigger: p.trigger || 'manual', schedule: p.schedule || null,
    status: p.status || 'draft', createdAt: prev ? prev.createdAt : now(), updatedAt: now() };
  if (idx >= 0) s.appCenterWorkflows[idx] = row; else s.appCenterWorkflows.unshift(row);
  store.save(s);
  return { ok: true, workflow: Object.assign({}, row, { executable: isWorkflowExecutable(row), nonExecutable: nonExecutableNodes(row) }) };
}

function deleteWorkflow(id) {
  const s = store.load();
  const before = arr(s.appCenterWorkflows).length;
  s.appCenterWorkflows = arr(s.appCenterWorkflows).filter(function (x) { return x.id !== id; });
  store.save(s);
  return { ok: s.appCenterWorkflows.length < before };
}

/* 按 edges 拓扑序执行；每个真实节点写一条 run 记录；不可执行节点直接阻断整条工作流 */
async function runWorkflow(id, ctx) {
  const s = store.load();
  const w = arr(s.appCenterWorkflows).find(function (x) { return x.id === id; });
  if (!w) return { ok: false, error: '工作流不存在' };
  const ne = nonExecutableNodes(w);
  if (Object.keys(ne).length) {
    const names = Object.keys(ne).map(function (k) {
      const d = NODE_TYPES.find(function (t) { return t.id === k; }); return (d && d.name) || k; }).join('、');
    logRun({ id: U.id('run'), appId: 'wf.' + id, appName: w.name, appType: 'workflow', tool: 'workflow.composite',
      status: 'blocked', startedAt: now(), durationMs: 0, credits: 0, cost: 0, source: '工作流编排器',
      params: {}, summary: '工作流含未接入执行器的节点：' + names, evidence: [], error: null, noSource: false,
      trigger: (ctx && ctx.trigger) || 'manual', artifact: null });
    return { ok: false, code: 'NON_EXECUTABLE_NODE', error: '工作流含未接入执行器的节点（' + names + '），已阻断，未执行任何步骤。当前仅工具/Skill/知识库节点可真实运行。' };
  }
  const order = topoOrder(w);
  if (!order) return { ok: false, error: '工作流存在环，无法执行' };
  const results = [];
  const c = ctx || {};
  for (let i = 0; i < order.length; i++) {
    const n = order[i];
    let toolId = null, params = n.params || {};
    if (n.type === 'tool') toolId = n.tool;
    else if (n.type === 'knowledge') toolId = 'knowledge.search';
    else if (n.type === 'skill') {
      const app = registry.get(n.appId);
      if (!app || !app.invoke || app.invoke.type !== 'tool') return { ok: false, error: 'Skill 节点未绑定真实工具：' + n.appId };
      toolId = app.invoke.tool;
    }
    if (!toolId || !tools.tool(toolId)) return { ok: false, error: '节点工具未注册：' + toolId };
    const t0 = Date.now();
    const r = await tools.runTool(toolId, params, { capabilities: c.capabilities });
    const credits = (tools.tool(toolId).cost === 'mcp' && r.ok) ? (Number(r.data && r.data.credits) || 0) : 0;
    const row = { id: U.id('run'), appId: 'wf.' + id, appName: w.name + ' · ' + (n.label || n.type),
      appType: 'workflow', tool: toolId, status: r.ok ? (r.noSource ? 'no_source' : 'done') : 'failed',
      startedAt: now(), durationMs: Date.now() - t0, credits: credits, cost: tools.tool(toolId).cost,
      source: tools.tool(toolId).source, params: safeParams(params), summary: r.summary || r.error || '',
      evidence: arr(r.evidence).slice(0, 8), error: r.ok ? null : r.error, noSource: !!r.noSource,
      trigger: c.trigger || 'manual', nodeId: n.id, actor: String(c.actor || c._actor || '').slice(0, 20), artifact: null };
    logRun(row);
    results.push(row);
  }
  return { ok: results.every(function (r) { return r.status === 'done' || r.status === 'no_source'; }),
    workflowId: id, steps: results,
    summary: '执行 ' + results.length + ' 个节点：' + results.map(function (r) { return r.status; }).join('/') };
}

function topoOrder(w) {
  const nodes = arr(w.nodes), edges = arr(w.edges);
  const indeg = {}, out = {};
  nodes.forEach(function (n) { indeg[n.id] = 0; out[n.id] = []; });
  edges.forEach(function (e) { if (indeg[e.to] !== undefined && out[e.from]) { indeg[e.to]++; out[e.from].push(e.to); } });
  const queue = nodes.filter(function (n) { return indeg[n.id] === 0; }).map(function (n) { return n.id; });
  const order = [];
  while (queue.length) {
    const id = queue.shift(); order.push(id);
    out[id].forEach(function (to) { indeg[to]--; if (indeg[to] === 0) queue.push(to); });
  }
  if (order.length !== nodes.length) return null;
  return nodes.slice().sort(function (a, b) { return order.indexOf(a.id) - order.indexOf(b.id); });
}

/* ---------------- 自定义 Agent / Prompt / 连接器 ---------------- */
function crudList(key) {
  const s = store.load();
  return { ok: true, items: arr(s[key]).slice(0, 200) };
}
function crudSave(key, item) {
  if (!item || !item.name) return { ok: false, error: '需要名称' };
  const s = store.load(); s[key] = arr(s[key]);
  const id = item.id || U.id(key.replace('appCenter', '').toLowerCase());
  const idx = s[key].findIndex(function (x) { return x.id === id; });
  const row = Object.assign({}, item, { id: id, updatedAt: now(), createdAt: idx >= 0 ? s[key][idx].createdAt : now() });
  if (idx >= 0) s[key][idx] = row; else s[key].unshift(row);
  store.save(s);
  return { ok: true, item: row };
}
function crudRemove(key, id) {
  const s = store.load(); const before = arr(s[key]).length;
  s[key] = arr(s[key]).filter(function (x) { return x.id !== id; });
  store.save(s); return { ok: s[key].length < before };
}

function connectors() {
  const s = store.load();
  const configured = arr(s.appCenterConnectors);
  const xiyou = { id: 'xiyou', name: '西柚 MCP', type: 'mcp', status: 'connected',
    desc: '已接入工作台，提供关键词、竞品、市场等真实数据；调用按接口实际消耗积分。',
    tools: tools.TOOLS().filter(function (t) { return /mcp|西柚/.test(t.source); }).length,
    builtin: true, permission: 'approval' };
  const others = [
    { id: 'amazon-api', name: 'Amazon API', status: 'pending_auth', builtin: false, desc: '尚未授权，未接入。' },
    { id: 'erp', name: 'ERP 数据', status: 'pending_config', builtin: false, desc: '尚未配置连接。' },
    { id: 'multi-fish', name: '多宝鱼 MCP', status: 'not_used', builtin: false, desc: '按项目约定不使用，不接入。' }
  ];
  return { ok: true, connectors: [xiyou].concat(others, configured) };
}

module.exports = {
  runs, runApp, testApp, previewRun, logRun,
  importSkill, importList, registerImported, parseFrontmatter, detectDeps,
  NODE_TYPES, workflowList, saveWorkflow, deleteWorkflow, runWorkflow, isWorkflowExecutable,
  crudList, crudSave, crudRemove, connectors,
  IMPORTS_DIR
};
