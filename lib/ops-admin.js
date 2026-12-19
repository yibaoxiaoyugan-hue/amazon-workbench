/* AI 运营管理工作台 · 只读聚合 + 少量管理写操作
 * 五个页面：应用中心维护 / Agent 运行监控 / 数据中心维护 / 连接与费用 ROI / 用户权限
 * 原则：只汇总真实已落库的数据；没有数据就显示空态与「怎么产生数据」，不编造运行记录。 */
'use strict';
const store = require('./store');
const U = require('./util');
const agentHub = require('./agent-hub');
const aiLogs = require('./ai-logs');
const connectors = require('./connectors');
const appRegistry = require('./app-registry');
const appCenter = require('./app-center');
const kb = require('./knowledge-base');
const opsHub = require('./ops-hub');
const auth = require('./auth');

function arr(x) { return Array.isArray(x) ? x : []; }
function str(x) { return String(x === null || x === undefined ? '' : x).trim(); }
function num(x) { const n = Number(x); return isFinite(n) ? n : 0; }
function round(x, d) { const p = Math.pow(10, d || 0); return Math.round(x * p) / p; }
function daysAgoIso(n) { return new Date(Date.now() - n * 86400000).toISOString(); }
function within(iso, days) { return !!iso && str(iso) >= daysAgoIso(days); }

/* 默认费用口径：可在页面上改，改完落到 settings.roiPricing */
const DEFAULT_PRICING = {
  inputPerM: 2,        // 元 / 百万 输入 tokens
  outputPerM: 8,       // 元 / 百万 输出 tokens
  minutesPerTask: 15,  // 一次 AI 任务平均替代的人工分钟数（估算）
  hourlyRate: 80,      // 人力成本 元/小时（估算）
  mcpCreditYuan: 0.05  // 西柚积分折人民币（未知时按 0 计）
};
function pricing() {
  const s = store.loadGlobal();
  /* 口径单独存在 s.roiPricing：settings 在 load 时会被默认值合并，不适合放用户改的计价参数 */
  return Object.assign({}, DEFAULT_PRICING, s.roiPricing || (s.settings && s.settings.roiPricing) || {});
}

/* ============ 1. AI 应用中心维护 ============ */
function apps() {
  const all = appRegistry.all();
  const stats = appRegistry.stats();
  const skills = all.filter(function (a) { return a.type === 'skill'; });
  const s = store.loadGlobal();
  const custom = arr(s.appCenterApps).filter(function (x) { return x && !x._overrideFor; });
  const cats = {};
  arr(appRegistry.CATEGORIES).forEach(function (c) { cats[c.id] = c.name; });
  const runs = appCenter.runs({});
  const rows = skills.map(function (a) {    const own = custom.find(function (x) { return x.id === a.id; });
    return {
      id: a.id, name: a.name, version: a.version || '1.0', status: a.status,
      description: a.description || '', category: a.category || '', categoryName: cats[a.category] || a.category || '', source: a.source || '',
      builtin: !!a.builtin, deps: arr(a.deps).length, runnable: !!(a.status === 'active' && a.invoke),
      versions: arr(own && own.versions).map(function (v) { return { version: v.version, savedAt: v.savedAt }; }),
      updatedAt: (own && own.updatedAt) || a.updatedAt || null
    };
  }).sort(function (a, b) { return (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1) || a.name.localeCompare(b.name); });

  return {
    ok: true,
    stats: {
      total: stats.total, skill: skills.length,
      online: skills.filter(function (a) { return a.status === 'active'; }).length,
      draft: skills.filter(function (a) { return a.status === 'draft'; }).length,
      planned: skills.filter(function (a) { return a.status === 'planned' || a.status === 'disabled'; }).length,
      custom: custom.length,
      runs7: arr(runs.runs).filter(function (r) { return within(r.startedAt, 7); }).length
    },
    skills: rows,
    recent: arr(runs.runs).slice(0, 12).map(function (r) {
      return { id: r.id, appId: r.appId, name: r.appName || r.appId, at: r.startedAt,
        status: r.status || '', ok: r.status === 'done',
        durationMs: num(r.durationMs), credits: num(r.credits), source: r.source || '', summary: r.summary || '' };
    }),
    note: '上线的 Skill 才能被 Agent 调用；草稿需要先测试运行通过再上线。内置 Skill 的版本随工作台发布，自定义 Skill 保留最近 20 个版本可回退。'
  };
}

/* ============ 2. Agent 运行监控 ============ */
function monitor(p) {
  p = p || {};
  const s = store.loadGlobal();
  const hub = agentHub.view({ agent: 'chief' });
  const logs = aiLogs.view({ range: p.range || '7' });
  const cat = agentHub.skillCatalog();
  const bindings = arr(s.agentBindings);
  const cv = connectors.view();
  const models = arr(cv.models);
  const modelReady = models.some(function (m) { return m.enabled && m.configured && m.status === 'available'; });
  const mcpReady = arr(cv.mcps).some(function (m) { return m.enabled && /^(connected|available)$/.test(str(m.status)); });

  function modelOf(agentKey) {
    const b = bindings.find(function (x) { return x.agentKey === agentKey; });
    if (!b || !b.modelId) return { name: '跟随全局默认', mode: 'global', ok: modelReady };
    const m = models.find(function (x) { return x.id === b.modelId; });
    return m ? { name: m.name, mode: 'pinned', ok: !!(m.enabled && m.configured && m.status === 'available') }
      : { name: '已指定（连接已移除）', mode: 'pinned', ok: false };
  }

  const agents = arr(hub.agents).map(function (a) {
    const mm = modelOf(a.key);
    const stale = !a.lastAt || str(a.lastAt) < daysAgoIso(7);
    const level = a.missing > 0 || !mm.ok ? 'warn' : (stale ? 'idle' : (a.lastResult === '失败' ? 'err' : 'ok'));
    return {
      key: a.key, name: a.name, role: a.role, icon: a.icon, tone: a.tone, isChief: !!a.isChief,
      skills: a.skills, missing: a.missing, automations: a.automations, automationsOn: a.automationsOn,
      lastAt: a.lastAt, lastResult: a.lastResult || '', modelName: mm.name, modelOk: mm.ok,
      level: level,
      stateText: level === 'ok' ? '正常' : level === 'warn' ? '依赖待补' : level === 'err' ? '最近一次失败' : '近 7 天未运行'
    };
  });

  function autoRow(r) {
    const nx = agentHub.nextRun(r);
    const ag = arr(hub.agents).find(function (a) { return a.key === r.agentKey; });
    return {
      id: r.id, name: r.name || r.title || '未命名规则', agentKey: r.agentKey, agentName: ag ? ag.name : r.agentKey,
      trigger: agentHub.triggerLabel(r), enabled: !!r.enabled, nextRun: nx.text, nextRunAt: nx.at || null,
      lastStatus: r.lastStatus || '', lastAt: r.lastRunAt || r.lastAt || null, lastError: r.lastError || '',
      skillName: (cat.find(function (c) { return c.id === r.skillId; }) || {}).name || ''
    };
  }
  const automations = arr(s.agentAutomations).map(autoRow);

  const boundCount = {};
  bindings.forEach(function (b) { arr(b.skills).forEach(function (id) { boundCount[id] = (boundCount[id] || 0) + 1; }); });
  const skills = cat.map(function (c) {
    return {
      id: c.id, name: c.name, type: c.type, version: c.version || '1.0', group: c.group || '',
      requiresModel: !!c.requiresModel, status: c.status || 'active', deps: arr(c.deps).length,
      agents: boundCount[c.id] || 0
    };
  });

  const runs = arr(logs.rows).slice(0, 100);
  const failed = arr(logs.rows).filter(function (r) { return r.tone === 'red'; }).length;

  const alerts = [];
  agents.forEach(function (a) {
    if (a.missing > 0) alerts.push({ level: 'warn', text: a.name + '：' + a.missing + ' 个技能缺依赖（工具未连接或未授权）', target: 'agent-center' });
    if (a.lastResult === '失败') alerts.push({ level: 'err', text: a.name + '：最近一次执行失败，请查看运行日志', target: 'ai-logs' });
  });
  automations.forEach(function (r) {
    if (r.lastStatus === 'failed') alerts.push({ level: 'err', text: '自动化「' + r.name + '」上次执行失败：' + (r.lastError || '原因未记录'), target: 'agent-center' });
  });
  if (!modelReady) alerts.push({ level: 'err', text: '没有可用的文本模型：AI 生成、诊断归纳类任务会直接失败', target: 'modelconfig' });
  if (!mcpReady) alerts.push({ level: 'err', text: '西柚 MCP 未连接：采集、巡检、竞品快照无法取到真实数据', target: 'modelconfig' });
  if (!automations.some(function (r) { return r.enabled; })) {
    alerts.push({ level: 'info', text: '当前没有启用中的定时规则：Agent 只会在你手动点击时运行', target: 'agent-center' });
  }

  const groups = arr(s.monitorGroups).map(function (g) {
    return { id: g.id, name: g.name || '未命名监控组', auto: !!g.auto, frequency: g.frequency || 'manual',
      lastAt: g.lastRunAt || null, competitors: arr(g.competitors).length };
  });
  const inspectRuns = arr(s.inspectRuns).slice(0, 10).map(function (r) {
    return { at: r.at, ok: num(r.ok), total: num(r.total), failed: num(r.failed), durationMs: num(r.durationMs),
      trigger: r.trigger || 'manual', actor: r.actor || '' };
  });

  return {
    ok: true,
    range: logs.range,
    stats: {
      agents: agents.length,
      agentsOk: agents.filter(function (a) { return a.level === 'ok'; }).length,
      agentsWarn: agents.filter(function (a) { return a.level !== 'ok'; }).length,
      skills: skills.length,
      automations: automations.length,
      automationsOn: automations.filter(function (r) { return r.enabled; }).length,
      runs: arr(logs.rows).length,
      failed: failed,
      failRate: arr(logs.rows).length ? round(failed / arr(logs.rows).length * 100, 1) : 0,
      tokens: num(logs.stats && logs.stats.tokens),
      modelReady: modelReady, mcpReady: mcpReady
    },
    agents: agents, skills: skills, automations: automations, runs: runs,
    alerts: alerts, groups: groups, inspectRuns: inspectRuns,
    ranges: logs.ranges,
    note: '运行记录来自真实的 Agent 任务、应用运行与模型调用。定时规则需要在常驻服务运行时才会触发；服务关闭期间不会补跑。'
  };
}

/* ============ 3. 数据中心维护 ============ */
function dataCenter(p) {
  p = p || {};
  const s = store.loadGlobal();
  const kbs = kb.stats();
  const docs = arr(kb.docs().docs).map(function (d) {
    return { id: d.id, folderId: d.folderId, name: d.name, kind: d.kind, ext: d.ext, size: num(d.size),
      status: d.status, chunkCount: num(d.chunkCount), source: d.source || '', uploadedAt: d.uploadedAt,
      truncated: !!d.truncated };
  }).sort(function (a, b) { return str(b.uploadedAt).localeCompare(str(a.uploadedAt)); });

  const assets = opsHub.dataCenter().assets || [];
  const business = [
    { key: 'products', name: '监控 ASIN', count: arr(s.products).length, unit: '个', owner: '运营录入' },
    { key: 'snapshots', name: '巡检快照', count: arr(s.snapshots).length, unit: '条', owner: '西柚 MCP 采集' },
    { key: 'competitorProducts', name: '竞品商品', count: arr(s.competitorProducts).length, unit: '个', owner: '竞品监控采集' },
    { key: 'competitorSnapshots', name: '竞品快照', count: arr(s.competitorSnapshots).length, unit: '条', owner: '竞品监控采集' },
    { key: 'keywords', name: '关键词档案', count: arr(s.kwKeywords).length + arr(s.selectionKeywords).length, unit: '个', owner: '关键词 / 选品' },
    { key: 'plans', name: '促销计划', count: arr(s.plans).length, unit: '条', owner: '运营录入' },
    { key: 'selection', name: '选品项目', count: arr(s.selectionTasks).length, unit: '个', owner: '选品工作台' },
    { key: 'listingDiagnosis', name: 'Listing 诊断任务', count: arr(s.listingDiagnosisTasks).length, unit: '个', owner: 'Listing 诊断' }
  ];

  /* 提交记录：知识文件上传、选品项目创建、竞品采集批次，按时间合并 */
  const subs = [];
  docs.slice(0, 40).forEach(function (d) {
    subs.push({ at: d.uploadedAt, who: d.source === 'folder-scan' ? '系统扫描' : '工作台成员', what: '上传知识文件 ' + d.name,
      kind: '知识文件', size: d.size, ref: d.id });
  });
  arr(s.selectionTasks).slice(0, 20).forEach(function (t) {
    subs.push({ at: t.createdAt, who: t.owner || '工作台成员', what: '新建选品项目 ' + (t.name || t.id), kind: '选品项目', ref: t.id });
  });
  arr(s.monitorRuns).slice(0, 20).forEach(function (r) {
    subs.push({ at: r.at || r.startedAt, who: r.actor || '系统', what: '竞品采集 ' + (r.groupName || r.groupId || '') + '（' + num(r.fetched) + ' 条）',
      kind: '采集批次', ref: r.id });
  });
  subs.sort(function (a, b) { return str(b.at).localeCompare(str(a.at)); });

  const totalSize = docs.reduce(function (n, d) { return n + d.size; }, 0);
  return {
    ok: true,
    stats: {
      docs: kbs.docs, chunks: kbs.chunks, indexed: kbs.indexed, pending: kbs.stored,
      folders: kbs.folders, sizeKb: Math.round(totalSize / 1024),
      business: business.reduce(function (n, b) { return n + b.count; }, 0),
      submissions: subs.length
    },
    docs: docs.slice(0, 200), assets: assets, business: business, submissions: subs.slice(0, 60),
    note: '知识文件删除后不可恢复；业务数据来自各业务页面的真实写入，删除需回到对应页面操作。'
  };
}

/* ============ 4. 连接与费用 ROI ============ */
function roi(p) {
  p = p || {};
  const s = store.loadGlobal();
  const cv = connectors.view();
  const pr = pricing();
  const usage = arr(s.connectorUsageLogs);
  const from = daysAgoIso(num(p.days) || 30);
  const rows = usage.filter(function (u) { return str(u.at) >= from; });

  let inTok = 0, outTok = 0, totalTok = 0, calls = 0, fails = 0, dur = 0;
  rows.forEach(function (u) {
    calls++;
    if (!u.ok) fails++;
    dur += num(u.durationMs);
    const us = u.usage || {};
    const pin = num(us.prompt_tokens), pout = num(us.completion_tokens);
    if (pin || pout) { inTok += pin; outTok += pout; }
    totalTok += num(u.tokens) || (pin + pout);
  });
  const cost = (inTok / 1e6) * num(pr.inputPerM) + (outTok / 1e6) * num(pr.outputPerM);
  /* 没有分项 tokens 时按总 tokens 计一档，避免把成本算成 0 */
  const costLoose = (!inTok && !outTok) ? (totalTok / 1e6) * num(pr.inputPerM) : 0;
  const modelCost = round(cost + costLoose, 2);

  const logs = aiLogs.view({ range: String(num(p.days) || 30) });
  const tasks = arr(logs.rows).filter(function (r) { return r.tone === 'green'; }).length;
  const savedMin = tasks * num(pr.minutesPerTask);
  const savedYuan = round(savedMin / 60 * num(pr.hourlyRate), 0);
  const roiX = modelCost > 0 ? round(savedYuan / modelCost, 1) : null;

  /* 按 Agent 汇总用量 */
  const byAgent = {};
  rows.forEach(function (u) {
    const k = u.agentId || u.agentKey || '_';
    if (!byAgent[k]) byAgent[k] = { key: k, calls: 0, tokens: 0, fails: 0 };
    byAgent[k].calls++;
    byAgent[k].tokens += num(u.tokens);
    if (!u.ok) byAgent[k].fails++;
  });
  const agentNames = {};
  arr(agentHub.AGENTS).forEach(function (a) { agentNames[a.key] = a.name; });
  const agentUsage = Object.keys(byAgent).map(function (k) {
    const r = byAgent[k];
    return { key: k, name: agentNames[k] || (k === '_' ? '未指定 Agent' : k), calls: r.calls, tokens: r.tokens, fails: r.fails };
  }).sort(function (a, b) { return b.tokens - a.tokens; });

  const office = cv.office || {};
  const platforms = arr(office.platforms).map(function (x) {
    return { key: x.key, name: x.name, connected: !!x.connected, modeName: x.modeName || '',
      lastPush: x.lastPush || null, target: x.target || '', lastError: x.lastError || '' };
  });

  return {
    ok: true,
    days: num(p.days) || 30,
    pricing: pr,
    stats: {
      modelsTotal: arr(cv.models).length,
      modelsOk: arr(cv.models).filter(function (m) { return m.enabled && m.configured && m.status === 'available'; }).length,
      mcpTotal: arr(cv.mcps).length,
      mcpOk: arr(cv.mcps).filter(function (m) { return m.enabled && /^(connected|available)$/.test(str(m.status)); }).length,
      mcpTools: arr(cv.mcps).reduce(function (n, m) { return n + num(m.toolCount); }, 0) || num(cv.stats && cv.stats.mcp && cv.stats.mcp.tools),
      officeOk: platforms.filter(function (x) { return x.connected; }).length,
      officeTotal: platforms.length,
      calls: calls, fails: fails, tokens: totalTok, inTok: inTok, outTok: outTok,
      modelCost: modelCost, avgMs: calls ? Math.round(dur / calls) : 0,
      tasks: tasks, savedMin: savedMin, savedYuan: savedYuan, roiX: roiX
    },
    models: arr(cv.models).map(function (m) {
      return { id: m.id, name: m.name, provider: m.provider, model: m.model, enabled: !!m.enabled,
        configured: !!m.configured, status: m.status, isDefault: !!m.isDefault, purposes: arr(m.purposes) };
    }),
    mcps: arr(cv.mcps).map(function (m) {
      return { id: m.id, name: m.name, status: m.status, enabled: !!m.enabled, transport: m.transport,
        tools: num(m.toolCount), endpoint: m.endpoint || '' };
    }),
    platforms: platforms,
    agentUsage: agentUsage,
    note: '成本按页面上填的单价与真实 tokens 估算；提效按「成功任务数 × 单任务人工分钟数」估算。两者都是估算口径，可随实际单价调整。'
  };
}

function savePricing(p) {
  const auth1 = auth.adminOf(p);
  if (!auth1.ok) return auth1;
  const s = store.loadGlobal();
  const cur = Object.assign({}, DEFAULT_PRICING, s.roiPricing || {});
  ['inputPerM', 'outputPerM', 'minutesPerTask', 'hourlyRate'].forEach(function (k) {
    if (p[k] !== undefined && p[k] !== '') {
      const n = Number(p[k]);
      if (isFinite(n) && n >= 0) cur[k] = n;
    }
  });
  s.roiPricing = cur;
  store.saveGlobal(s);
  return { ok: true, pricing: cur };
}

module.exports = { apps, monitor, dataCenter, roi, savePricing, pricing, DEFAULT_PRICING };
