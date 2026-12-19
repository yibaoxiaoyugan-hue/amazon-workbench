/* AI 应用中心 · 统一能力发现与管理（九页）
 * 所有数据与操作走 app.* 真实接口；内置应用复用工作台真实工具，规划能力明确标注不可运行。 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  const A = Views.actions.appCenter = Views.actions.appCenter || {};
  const AC = w.AppCenter = w.AppCenter || {};
  const S = {
    boot: null, tab: 'plaza', filters: { type: 'all', category: 'all', status: 'all', q: '', scope: 'all' },
    detail: null, runResult: null, editor: null, wf: null, loading: false
  };
  const esc = function (v) { return App.esc(v); };
  const TABS = [
    ['plaza', '应用广场'], ['skill', 'Skill 技能库'], ['workflow', '工作流中心'], ['agent', 'Agent 中心'],
    ['utility', 'AI 工具箱'], ['connector', 'MCP 连接器'], ['prompt', 'Prompt 模板库'],
    ['mine', '我的应用'], ['runs', '运行记录']
  ];

  async function boot(force) {
    if (S.boot && !force) return S.boot;
    S.loading = true; App.render();
    const r = await App.call('app.bootstrap', { filters: S.filters });
    if (r.ok) S.boot = r;
    S.loading = false;
    return S.boot;
  }
  AC.init = async function (force) { await boot(force); App.render(); };

  Views['ai-apps'] = function () {
    if (!S.boot) {
      return '<div class="page-head"><div><h1 class="page-title">AI 应用中心</h1>' +
        '<p class="page-desc">正在加载统一能力注册表与真实运行状态…</p></div></div>' +
        '<div class="card"><div class="empty">正在连接工作台能力注册表（不消耗积分）</div></div>';
    }
    return '<div class="appc">' + head() + tabs() + '<div class="appc-body">' + body() + '</div></div>';
  };

  function head() {
    const st = S.boot.stats;
    return '<div class="page-head"><div><h1 class="page-title">AI 应用中心</h1>' +
      '<p class="page-desc">集中发现、使用、创建、导入与管理所有 AI 能力。同一能力可被应用中心直接运行、被 AI 助手调用、嵌入业务页面——底层只维护一套。</p></div>' +
      '<div class="appc-head-actions">' +
      '<span class="appc-badge">已注册 ' + st.total + ' · 可运行 ' + st.runnable + ' · 规划 ' + (st.byStatus.planned || 0) + '</span>' +
      '<button class="btn sm" data-act="appc.refresh">↻ 刷新</button>' +
      '<button class="btn sm primary" data-act="appc.new">＋ 新建应用</button>' +
      '</div></div>';
  }

  function tabs() {
    return '<div class="appc-tabs">' + TABS.map(function (t) {
      return '<button class="appc-tab' + (S.tab === t[0] ? ' active' : '') + '" data-act="appc.tab" data-tab="' + t[0] + '">' + t[1] + '</button>';
    }).join('') + '</div>';
  }

  function body() {
    switch (S.tab) {
      case 'plaza': return plaza();
      case 'skill': return library('skill');
      case 'workflow': return workflowCenter();
      case 'agent': return agentCenter();
      case 'utility': return library('utility');
      case 'connector': return connectorCenter();
      case 'prompt': return promptCenter();
      case 'mine': return mine();
      case 'runs': return runsPage();
      default: return plaza();
    }
  }

  /* ---- 应用广场 ---- */
  function plaza() {
    const apps = S.boot.apps;
    const f = S.filters;
    const list = apps.filter(function (a) {
      if (f.type !== 'all' && a.type !== f.type) return false;
      if (f.category !== 'all' && a.category !== f.category) return false;
      if (f.status !== 'all' && a.status !== f.status) return false;
      if (f.q && [a.name, a.description, a.category].join(' ').toLowerCase().indexOf(f.q.toLowerCase()) < 0) return false;
      return true;
    });
    const typeOpts = [['all','全部类型']].concat(S.boot.types.map(function (t) { return [t.id, t.name]; }));
    const catOpts = [['all','全部业务分类']].concat(S.boot.categories.map(function (c) { return [c.id, c.name]; }));
    return '<div class="appc-toolbar">' +
      '<input class="input appc-search" data-field="appcQ" placeholder="搜索应用名称、描述或分类…" value="' + esc(f.q) + '" />' +
      '<select class="input appc-sel" data-field="appcType">' + typeOpts.map(function (o) { return '<option value="' + o[0] + '" ' + (f.type === o[0] ? 'selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
      '<select class="input appc-sel" data-field="appcCat">' + catOpts.map(function (o) { return '<option value="' + o[0] + '" ' + (f.category === o[0] ? 'selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
      '<select class="input appc-sel" data-field="appcStatus">' + [['all','全部状态'],['active','可运行'],['planned','规划中'],['draft','草稿'],['disabled','已停用']].map(function (o) { return '<option value="' + o[0] + '" ' + (f.status === o[0] ? 'selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
      '<button class="btn sm" data-act="appc.import">⇩ 导入 Skill</button>' +
      '</div>' +
      '<div class="appc-notice">' + esc(S.boot.sourceNote) + '</div>' +
      '<div class="appc-section-t">应用列表（' + list.length + '）</div>' +
      '<div class="appc-grid">' + (list.length ? list.map(appCard).join('') : '<div class="empty">无匹配应用</div>') + '</div>';
  }

  function appCard(a) {
    const type = (S.boot.types.find(function (t) { return t.id === a.type; }) || { name: a.type });
    const cat = (S.boot.categories.find(function (c) { return c.id === a.category; }) || { name: a.category || '未分类' });
    const statusTone = a.status === 'active' ? 'green' : a.status === 'planned' ? 'gray' : a.status === 'draft' ? 'orange' : 'red';
    const statusText = a.status === 'active' ? '可运行' : a.status === 'planned' ? '规划中' : a.status === 'draft' ? '草稿' : a.status === 'disabled' ? '已停用' : a.status;
    return '<div class="appc-card" data-act="appc.detail" data-id="' + esc(a.id) + '">' +
      '<div class="appc-card-top"><span class="appc-type-icon">' + esc(type.icon || '◆') + '</span>' +
      '<span class="appc-card-type">' + esc(type.name) + '</span>' +
      '<button class="appc-star ' + (a.favorite ? 'on' : '') + '" data-act="appc.favorite" data-id="' + esc(a.id) + '" title="收藏">' + (a.favorite ? '★' : '☆') + '</button></div>' +
      '<div class="appc-card-name">' + esc(a.name) + '</div>' +
      '<div class="appc-card-desc">' + esc((a.description || '').slice(0, 90)) + '</div>' +
      '<div class="appc-card-meta"><span>' + esc(cat.name) + '</span>' +
      '<span class="chip ' + statusTone + '">' + statusText + '</span>' +
      (a.cost === 'mcp' ? '<span class="chip orange">消耗积分</span>' : '') +
      (a.write ? '<span class="chip red">写操作</span>' : '') + '</div>' +
      '<div class="appc-card-foot"><span>v' + esc(a.version) + ' · ' + esc((a.source || '').slice(0, 18)) + '</span>' +
      (a.status === 'active' && a.invoke ? '<button class="btn sm primary" data-act="appc.run" data-id="' + esc(a.id) + '">运行</button>' :
        '<button class="btn sm" data-act="appc.detail" data-id="' + esc(a.id) + '">查看</button>') + '</div></div>';
  }

  /* ---- Skill / 工具箱通用库 ---- */
  function library(type) {
    const def = (S.boot.types.find(function (t) { return t.id === type; }) || { name: type });
    let list = S.boot.apps.filter(function (a) { return a.type === type; });
    return '<div class="appc-subhead"><div><h2>' + esc(def.name) + '</h2><p>' + esc(def.desc) + '（' + list.length + ' 项）</p></div>' +
      '<div><button class="btn sm" data-act="appc.import">⇩ 导入 SKILL.md / ZIP</button> ' +
      '<button class="btn sm primary" data-act="appc.new" data-type="' + type + '">＋ 新建</button></div></div>' +
      (type === 'skill' ? '<div class="appc-notice">Skill 导入后为草稿，须通过测试运行且依赖校验通过才能启用；ZIP 技能包只读取 SKILL.md 与文件清单，不执行任何外部脚本。</div>' : '') +
      '<div class="appc-grid">' + (list.length ? list.map(appCard).join('') : '<div class="empty">该类暂无应用</div>') + '</div>';
  }

  /* ---- 工作流中心 ---- */
  function workflowCenter() {
    const wfs = S.boot.workflows || [];
    return '<div class="appc-subhead"><div><h2>Workflow 工作流中心</h2><p>可视化节点编排（Skill / 工具 / MCP / Python / AI 模型 / 知识库 / 条件 / 循环 / 人工审核 / 消息推送）</p></div>' +
      '<button class="btn sm primary" data-act="appc.wf.new">＋ 新建工作流</button></div>' +
      '<div class="appc-notice">当前仅工具 / Skill / 知识库节点有真实执行器；MCP / Python / AI 模型 / 条件 / 循环 / 人工审核 / 消息推送节点可编排但会阻断运行，不冒充自动化能力。</div>' +
      '<div class="appc-list">' + (wfs.length ? wfs.map(function (f) {
        return '<div class="appc-list-row"><div><b>' + esc(f.name) + '</b> ' + App.badge(f.executable ? '可执行' : '含待配置节点', f.executable ? 'green' : 'orange') +
          '<div class="hint">' + esc(f.description || '无描述') + ' · ' + f.nodeCount + ' 节点 / ' + f.edgeCount + ' 连线 · 触发：' + esc(f.trigger) + '</div></div>' +
          '<div class="appc-row-ops"><button class="btn sm" data-act="appc.wf.edit" data-id="' + esc(f.id) + '">编辑</button>' +
          '<button class="btn sm primary" data-act="appc.wf.run" data-id="' + esc(f.id) + '" ' + (f.executable ? '' : 'disabled title="含待配置节点，不可运行"') + '>运行</button>' +
          '<button class="btn sm danger" data-act="appc.wf.delete" data-id="' + esc(f.id) + '">删除</button></div></div>';
      }).join('') : '<div class="empty">暂无工作流，点击右上角新建</div>') + '</div>';
  }

  /* ---- Agent 中心 ---- */
  function agentCenter() {
    const agents = S.boot.agents || [];
    return '<div class="appc-subhead"><div><h2>Agent 智能助手中心</h2><p>创建并配置专属助手：角色、Prompt、模型、Skill、工具、工作流、知识库与记忆</p></div>' +
      '<button class="btn sm primary" data-act="appc.agent.new">＋ 创建 Agent</button></div>' +
      '<div class="appc-list">' + (agents.length ? agents.map(function (a) {
        return '<div class="appc-list-row"><div><b>' + esc(a.name) + '</b> ' + App.badge(a.status || 'draft', a.status === 'active' ? 'green' : 'orange') +
          '<div class="hint">' + esc(a.role || a.description || '无描述') + ' · 模型：' + esc(a.model || '默认') + ' · Skill ' + (a.skills || []).length + ' / 工具 ' + (a.tools || []).length + '</div></div>' +
          '<div class="appc-row-ops"><button class="btn sm" data-act="appc.agent.edit" data-id="' + esc(a.id) + '">编辑</button>' +
          '<button class="btn sm danger" data-act="appc.agent.remove" data-id="' + esc(a.id) + '">删除</button></div></div>';
      }).join('') : '<div class="empty">暂无自定义 Agent</div>') + '</div>';
  }

  /* ---- MCP 连接器 ---- */
  function connectorCenter() {
    const list = S.boot.connectors || [];
    return '<div class="appc-subhead"><div><h2>MCP 与连接器</h2><p>连接外部数据与业务系统；保留西柚 MCP，不使用多宝鱼 MCP</p></div>' +
      '<button class="btn sm" data-act="appc.connector.new">＋ 添加连接</button></div>' +
      '<div class="appc-list">' + list.map(function (c) {
        const tone = c.status === 'connected' ? 'green' : c.status === 'not_used' ? 'gray' : 'orange';
        return '<div class="appc-list-row"><div><b>' + esc(c.name) + '</b> ' + App.badge(c.status, tone) +
          '<div class="hint">' + esc(c.desc || '') + (c.tools ? ' · 已接入 ' + c.tools + ' 个 MCP 相关工具' : '') + '</div></div>' +
          '<div class="appc-row-ops">' + (c.builtin ? '<button class="btn sm" data-act="appc.connector.test" data-id="' + esc(c.id) + '">测试连接</button>' :
            '<button class="btn sm" data-act="appc.connector.edit" data-id="' + esc(c.id) + '">配置</button>') + '</div></div>';
      }).join('') + '</div>';
  }

  /* ---- Prompt 模板库 ---- */
  function promptCenter() {
    const items = S.boot.prompts || [];
    return '<div class="appc-subhead"><div><h2>Prompt 模板库</h2><p>保存可重复使用的专业提示词，如日语客服、卖点提炼、周报撰写</p></div>' +
      '<button class="btn sm primary" data-act="appc.prompt.new">＋ 新建模板</button></div>' +
      '<div class="appc-list">' + (items.length ? items.map(function (p) {
        return '<div class="appc-list-row"><div><b>' + esc(p.name) + '</b> ' + App.badge(p.category || '通用') +
          '<div class="hint">' + esc((p.content || '').slice(0, 120)) + '</div></div>' +
          '<div class="appc-row-ops"><button class="btn sm" data-act="appc.prompt.copy" data-id="' + esc(p.id) + '">复制</button>' +
          '<button class="btn sm" data-act="appc.prompt.edit" data-id="' + esc(p.id) + '">编辑</button>' +
          '<button class="btn sm danger" data-act="appc.prompt.remove" data-id="' + esc(p.id) + '">删除</button></div></div>';
      }).join('') : '<div class="empty">暂无 Prompt 模板</div>') + '</div>';
  }

  /* ---- 我的应用 ---- */
  function mine() {
    const list = S.boot.apps.filter(function (a) { return a.favorite || !a.builtin; });
    return '<div class="appc-subhead"><div><h2>我的应用</h2><p>自建、收藏及已安装应用（' + list.length + '）</p></div></div>' +
      '<div class="appc-grid">' + (list.length ? list.map(appCard).join('') : '<div class="empty">尚未收藏或创建应用。在应用广场点击 ☆ 收藏。</div>') + '</div>';
  }

  /* ---- 运行记录 ---- */
  function runsPage() {
    const runs = S.boot.runs || [], sum = S.boot.runSummary || {};
    return '<div class="appc-subhead"><div><h2>应用运行记录</h2><p>真实执行日志、耗时、成本与成果，不展示虚假次数与成功率</p></div></div>' +
      '<div class="appc-stats">' +
      statBox('运行总数', sum.total || 0) + statBox('成功', sum.done || 0) + statBox('失败', sum.failed || 0) +
      statBox('已阻断', sum.blocked || 0) + statBox('消耗积分', sum.credits || 0) + '</div>' +
      '<div class="appc-list">' + (runs.length ? runs.map(function (r) {
        const tone = r.status === 'done' ? 'green' : r.status === 'failed' ? 'red' : r.status === 'blocked' ? 'orange' : 'gray';
        return '<div class="appc-list-row"><div><b>' + esc(r.appName) + '</b> ' + App.badge(r.status, tone) +
          '<div class="hint">' + App.date(r.startedAt) + ' · ' + r.durationMs + 'ms · 工具 ' + esc(r.tool) + ' · 积分 ' + (r.credits || 0) + ' · 来源 ' + esc(r.source || '') + '</div>' +
          '<div class="hint">' + esc((r.summary || '').slice(0, 150)) + '</div></div></div>';
      }).join('') : '<div class="empty">暂无运行记录。运行一个应用后会在此显示真实日志。</div>') + '</div>';
  }
  function statBox(label, val) {
    return '<div class="appc-stat"><div class="appc-stat-v">' + esc(val) + '</div><div class="appc-stat-l">' + esc(label) + '</div></div>';
  }

  /* ---- 应用详情 / 运行弹窗 ---- */
  A['appc.detail'] = async function (ds) {
    const r = await App.call('app.get', { id: ds.id });
    if (!r.ok) return;
    const a = r.app;
    const type = (S.boot.types.find(function (t) { return t.id === a.type; }) || { name: a.type });
    const cat = (S.boot.categories.find(function (c) { return c.id === a.category; }) || { name: a.category });
    const ins = Object.keys((a.inputSchema && a.inputSchema.properties) || {});
    const steps = a.steps || [];
    const canRun = a.status === 'active' && a.invoke;
    const body = '<div class="appc-detail-head"><span class="appc-type-icon">' + esc(type.icon || '◆') + '</span>' +
      '<div><b>' + esc(a.name) + '</b><div class="hint">' + esc(type.name) + ' · ' + esc(cat.name) + ' · v' + esc(a.version) + ' · ' + esc(a.source || '') + '</div></div></div>' +
      '<div class="notice">' + esc(a.description || '') + '</div>' +
      '<dl class="kv"><dt>运行状态</dt><dd>' + App.badge(a.status, a.status === 'active' ? 'green' : a.status === 'planned' ? 'gray' : 'orange') + '</dd>' +
      '<dt>执行方式</dt><dd>' + (a.invoke ? '手动 / Agent 调用 / 工作流调用' : '未配置执行入口') + '</dd>' +
      '<dt>依赖工具</dt><dd>' + (a.deps && a.deps.length ? a.deps.map(function (d) { return esc(d.type + ':' + d.id); }).join('、') : '无') + '</dd>' +
      '<dt>成本与权限</dt><dd>' + (a.cost === 'mcp' ? '消耗西柚积分 · ' : '不消耗积分 · ') + (a.write ? '写操作需审批' : '只读') + '</dd></dl>' +
      (ins.length ? '<div class="sec-title">输入参数</div><div class="hint">' + ins.map(function (k) {
        const p = a.inputSchema.properties[k]; return k + '（' + esc(p.type || 'string') + (p.required ? '，必填' : '') + '）'; }).join(' · ') + '</div>' : '') +
      (steps.length ? '<div class="sec-title">Skill 执行逻辑</div>' + steps.map(function (s, i) { return '<div class="form-row">' + (i + 1) + '. ' + esc(s) + '</div>'; }).join('') : '') +
      (a.manifest ? '<div class="sec-title">技能包清单</div><div class="hint">' + a.manifest.files.length + ' 个文件' + (a.manifest.hasScripts ? ' · 含脚本（不执行）' : '') + '</div>' : '') +
      (a.versions && a.versions.length ? '<div class="sec-title">版本管理</div>' + a.versions.map(function (v) {
        return '<div class="form-row">' + esc(v.version) + ' · ' + App.date(v.savedAt) + ' <button class="btn sm" data-act="appc.version.restore" data-id="' + esc(a.id) + '" data-version="' + esc(v.version) + '">回退</button></div>'; }).join('') : '') +
      '<div class="sec-title">测试运行</div><div id="appcRunBox" class="appc-runbox"><div class="hint">' +
      (canRun ? '点击下方「运行」将真实调用业务工具并记录日志。' : a.status === 'planned' ? '规划中能力未实现执行入口，无法运行。' : '该应用尚不可运行。') + '</div></div>';
    const foot = '<button class="btn" data-act="modal-close">关闭</button>' +
      '<button class="btn" data-act="appc.favorite" data-id="' + esc(a.id) + '">' + (a.favorite ? '取消收藏' : '收藏') + '</button>' +
      (canRun ? '<button class="btn primary" data-act="appc.run" data-id="' + esc(a.id) + '">运行应用</button>' : '') +
      (!a.builtin && !a.planned && a.status === 'draft' ? '<button class="btn" data-act="appc.test" data-id="' + esc(a.id) + '">测试运行</button>' : '') +
      (!a.builtin && !a.planned && a.status === 'draft' ? '<button class="btn primary" data-act="appc.enable" data-id="' + esc(a.id) + '">启用</button>' : '') +
      (!a.builtin && !a.planned ? '<button class="btn" data-act="appc.edit" data-id="' + esc(a.id) + '">编辑</button>' : '');
    App.modal({ title: '应用详情 · ' + a.name, cls: 'wide', body: body, footer: foot });
  };

  async function executeApp(ds, action) {
    const pv = await App.call('app.preview', { id: ds.id });
    if (!pv.ok) return;
    if (!pv.app || pv.app.status === 'planned') return App.toast('规划能力不可运行', 'error');
    if (pv.approval.needApproval && action !== 'app.test') {
      const go = w.confirm('该应用会' + (pv.approval.cost === 'mcp' ? '消耗西柚积分' : '写入业务数据') +
        '（来源：' + pv.approval.source + '）。确认执行？\n\n建议先在「模型配置」中查看剩余额度。');
      if (!go) return App.toast('已取消，未执行', 'error');
    }
    App.toast(action === 'app.test' ? '正在测试运行…' : '正在真实运行应用…');
    const r = await App.call(action, { id: ds.id, params: {}, approved: true });
    const box = document.getElementById('appcRunBox');
    if (r.ok) {
      const run = r.run;
      if (box) box.innerHTML = '<div class="appc-runresult"><b>✓ ' + (action === 'app.test' ? '测试' : '') + '运行完成</b>' +
        '<div class="hint">' + esc(run.summary) + '</div>' +
        '<div class="hint">耗时 ' + run.durationMs + 'ms · 积分 ' + (run.credits || 0) + ' · 来源 ' + esc(run.source || '') + '</div>' +
        (r.hint ? '<div class="hint">' + esc(r.hint) + '</div>' : '') +
        (r.data ? '<details class="appc-ev"><summary>查看真实返回数据</summary><pre>' + esc(JSON.stringify(r.data, null, 2).slice(0, 3000)) + '</pre></details>' : '') + '</div>';
      App.toast((action === 'app.test' ? '测试' : '') + '运行完成：' + run.summary.slice(0, 40), 'ok');
    } else {
      if (box) box.innerHTML = '<div class="appc-runresult err"><b>✗ ' + (action === 'app.test' ? '测试' : '') + '运行失败</b><div class="hint">' + esc(r.error || '') + '</div></div>';
      App.toast(r.error || '运行失败', 'error');
    }
    await boot(true);
  }
  A['appc.run'] = function (ds) { return executeApp(ds, 'app.run'); };
  A['appc.test'] = function (ds) { return executeApp(ds, 'app.test'); };
  A['appc.enable'] = async function (ds) {
    const t = await App.call('app.test', { id: ds.id, params: {}, approved: true });
    if (!t.ok) return App.toast('测试未通过，不能启用：' + (t.error || ''), 'error');
    const r = await App.call('app.status', { id: ds.id, status: 'active' });
    if (r.ok) { App.closeModal(); await boot(true); App.toast('测试通过，应用已启用', 'ok'); }
  };

  A['appc.favorite'] = async function (ds) {
    const a = S.boot.apps.find(function (x) { return x.id === ds.id; });
    const r = await App.call('app.favorite', { id: ds.id, on: !(a && a.favorite) });
    if (r.ok) { await boot(true); App.toast(r.favorite ? '已收藏' : '已取消收藏', 'ok'); }
  };

  A['appc.tab'] = function (ds) { S.tab = ds.tab; App.render(); };
  A['appc.refresh'] = async function () { await boot(true); App.toast('已刷新', 'ok'); };
  A['appc.new'] = function (ds) { openAppEditor(null, ds.type || 'skill'); };
  A['appc.edit'] = function (ds) {
    const a = S.boot.apps.find(function (x) { return x.id === ds.id; });
    if (a) openAppEditor(a, a.type);
  };
  A['appc.version.restore'] = async function (ds) {
    const r = await App.call('app.restore', { id: ds.id, version: ds.version });
    if (r.ok) { App.toast('已回退到 v' + ds.version + '（状态重置为草稿）', 'ok'); App.closeModal(); await boot(true); }
  };

  /* ---- 应用编辑器（创建/编辑自定义应用） ---- */
  function openAppEditor(app, type) {
    const a = app || {};
    const body = '<div class="grid-2"><div class="form-row"><label>应用名称</label><input class="input" data-field="aeName" value="' + esc(a.name || '') + '" /></div>' +
      '<div class="form-row"><label>类型</label><select class="input" data-field="aeType">' +
      S.boot.types.map(function (t) { return '<option value="' + t.id + '" ' + (type === t.id ? 'selected' : '') + '>' + t.name + '</option>'; }).join('') + '</select></div></div>' +
      '<div class="form-row"><label>业务分类</label><select class="input" data-field="aeCat">' +
      S.boot.categories.map(function (c) { return '<option value="' + c.id + '" ' + ((a.category || 'general') === c.id ? 'selected' : '') + '>' + c.name + '</option>'; }).join('') + '</select></div>' +
      '<div class="form-row"><label>描述</label><textarea class="input" data-field="aeDesc" rows="2">' + esc(a.description || '') + '</textarea></div>' +
      '<div class="form-row"><label>执行工具（必须是已注册的真实工具）</label><select class="input" data-field="aeTool"><option value="">不绑定（草稿）</option>' +
      S.boot.callableApps.map(function (t) { return '<option value="' + esc(t.tool) + '" ' + ((a.invoke && a.invoke.tool) === t.tool ? 'selected' : '') + '>' + esc(t.name) + ' · ' + esc(t.tool) + '</option>'; }).join('') + '</select></div>' +
      '<div class="form-row"><label>依赖工具（逗号分隔的工具 ID）</label><input class="input" data-field="aeDeps" value="' + esc((a.deps || []).filter(function (d) { return d.type === 'tool'; }).map(function (d) { return d.id; }).join(', ')) + '" placeholder="keyword.state, knowledge.search" /></div>' +
      '<div class="notice">新建应用默认为草稿。绑定真实工具并通过依赖校验后才能运行；运行成功可手动启用。不会执行任何外部代码。</div>';
    App.modal({ title: app ? '编辑应用 · ' + a.name : '新建 AI 应用', cls: 'wide', body: body,
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        (app ? '<button class="btn danger" data-act="appc.delete" data-id="' + esc(a.id) + '">删除</button>' : '') +
        '<button class="btn primary" data-act="appc.save" data-id="' + esc(a.id || '') + '">保存</button>' });
  }
  A['appc.save'] = async function (ds) {
    const g = function (n) { const el = document.querySelector('[data-field="' + n + '"]'); return el ? el.value.trim() : ''; };
    const tool = g('aeTool');
    const deps = g('aeDeps').split(/[,，\s]+/).filter(Boolean).map(function (id) { return { type: 'tool', id: id }; });
    const payload = {
      id: ds.id || undefined, name: g('aeName'), type: g('aeType'), category: g('aeCat'),
      description: g('aeDesc'), deps: deps,
      invoke: tool ? { type: 'tool', tool: tool } : null,
      inputSchema: (S.boot.apps.find(function (a) { return a.id === ds.id; }) || {}).inputSchema || { type: 'object', properties: {}, required: [] },
      outputSchema: {}, status: 'draft'
    };
    const r = await App.call('app.upsert', { app: payload });
    if (r.ok) { App.closeModal(); await boot(true); App.toast('应用已保存（草稿）', 'ok'); }
  };
  A['appc.delete'] = async function (ds) {
    if (!w.confirm('确认删除该自定义应用？')) return;
    const r = await App.call('app.remove', { id: ds.id });
    if (r.ok) { App.closeModal(); await boot(true); App.toast('已删除', 'ok'); }
  };

  /* ---- Skill 导入 ---- */
  A['appc.import'] = function () {
    const body = '<div class="notice">支持 SKILL.md 文本或完整 ZIP 技能包。导入后自动识别依赖；ZIP 只读取 SKILL.md 与文件清单，不执行任何脚本。导入结果为草稿。</div>' +
      '<div class="form-row"><label>文件（.md / .zip）</label><input type="file" id="appcImportFile" accept=".md,.zip" /></div>' +
      '<div class="hint">文件在浏览器读取后以 base64 上传，落盘到工作台 data/app-imports/ 目录。</div>';
    App.modal({ title: '导入 Skill', body: body, footer: '<button class="btn" data-act="modal-close">取消</button>' +
      '<button class="btn primary" data-act="appc.import.submit">导入</button>' });
  };
  A['appc.import.submit'] = function () {
    const input = document.getElementById('appcImportFile');
    const file = input && input.files && input.files[0];
    if (!file) return App.toast('请选择文件', 'error');
    const reader = new FileReader();
    reader.onload = async function () {
      const b64 = String(reader.result).replace(/^data:[^;]+;base64,/, '');
      const r = await App.call('app.import.skill', { name: file.name, data: b64 });
      if (!r.ok) return App.toast(r.error || '导入失败', 'error');
      const imp = r.import;
      const reg = await App.call('app.import.register', { importId: imp.id });
      App.closeModal(); await boot(true);
      if (reg.ok) App.toast('已导入「' + imp.name + '」为草稿应用，依赖：' + (imp.deps.length ? imp.deps.map(function (d) { return d.id; }).join('、') : '无'), 'ok');
      else App.toast('导入成功但注册失败：' + reg.error, 'error');
    };
    reader.readAsDataURL(file);
  };

  /* ---- 工作流编排器 ---- */
  A['appc.wf.new'] = function () { openWorkflowEditor(null); };
  A['appc.wf.edit'] = function (ds) {
    const wf = (S.boot.workflows || []).find(function (x) { return x.id === ds.id; });
    openWorkflowEditor(wf, ds.id);
  };
  async function openWorkflowEditor(wf, id) {
    // 读取完整节点数据：服务端 save 不提供 get，改用临时 RPC
    const detail = await App.call('app.workflow.detail', { id: id });
    const full = detail.ok ? detail.workflow : wf;
    S.wf = full ? JSON.parse(JSON.stringify(full)) : { id: null, name: '', description: '', nodes: [], edges: [], trigger: 'manual', status: 'draft' };
    renderWorkflowEditor();
  }
  function renderWorkflowEditor() {
    const wf = S.wf;
    const body = '<div class="grid-2"><div class="form-row"><label>工作流名称</label><input class="input" data-field="wfName" value="' + esc(wf.name) + '" /></div>' +
      '<div class="form-row"><label>触发方式</label><select class="input" data-field="wfTrigger">' +
      [['manual','手动触发'],['schedule','定时触发'],['event','事件触发']].map(function (o) { return '<option value="' + o[0] + '" ' + (wf.trigger === o[0] ? 'selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div></div>' +
      '<div class="form-row"><label>描述</label><input class="input" data-field="wfDesc" value="' + esc(wf.description || '') + '" /></div>' +
      '<div class="sec-title">节点编排</div>' +
      '<div class="appc-wf-palette">' + S.boot.nodeTypes.map(function (n) {
        return '<button class="appc-node-pal ' + (n.executable ? '' : 'muted') + '" data-act="appc.wf.addNode" data-type="' + n.id + '" title="' + esc(n.desc) + '">' + esc(n.name) + (n.executable ? '' : ' ⚠') + '</button>';
      }).join('') + '</div>' +
      '<div class="appc-wf-canvas">' + (wf.nodes.length ? wf.nodes.map(function (n, i) {
        const def = S.boot.nodeTypes.find(function (t) { return t.id === n.type; }) || { name: n.type, executable: false };
        const toolOpts = S.boot.callableApps.map(function (t) { return '<option value="' + esc(t.tool) + '" ' + (n.tool === t.tool ? 'selected' : '') + '>' + esc(t.name) + '</option>'; }).join('');
        return '<div class="appc-wf-node ' + (def.executable ? '' : 'muted') + '">' +
          '<div class="appc-wf-node-h"><b>' + (i + 1) + '. ' + esc(def.name) + '</b>' +
          '<button class="btn sm danger" data-act="appc.wf.removeNode" data-index="' + i + '">✕</button></div>' +
          (n.type === 'tool' ? '<select class="input appc-wf-sel" data-wf-node="' + i + '" data-wf-key="tool">' + toolOpts + '</select>' : '') +
          (n.type === 'knowledge' ? '<input class="input appc-wf-sel" data-wf-node="' + i + '" data-wf-key="params" placeholder=\'{"query":"关键词"}\' value=\'' + esc(JSON.stringify(n.params || {})) + '\' />' : '') +
          (n.type === 'tool' ? '<input class="input appc-wf-sel" data-wf-node="' + i + '" data-wf-key="params" placeholder=\'{"query":"促销"}\' value=\'' + esc(JSON.stringify(n.params || {})) + '\' />' : '') +
          (!def.executable ? '<div class="hint">待配置节点：运行会被阻断，不执行任何步骤。</div>' : '') +
          '</div>';
      }).join('') : '<div class="hint">点击上方节点类型添加到画布。当前仅工具 / Skill / 知识库节点可真实运行。</div>') + '</div>' +
      '<div class="notice">连线按节点添加顺序自动串联（上一步 → 下一步）。复杂分支、循环与人工审核节点可编排但当前版本会阻断运行。</div>';
    App.modal({ title: wf.id ? '编辑工作流' : '新建工作流', cls: 'wide', body: body,
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn" data-act="appc.wf.save">保存草稿</button>' +
        '<button class="btn primary" data-act="appc.wf.saveRun">保存并运行</button>' });
  }
  function syncWfForm() {
    const g = function (n) { const el = document.querySelector('[data-field="' + n + '"]'); return el ? el.value.trim() : ''; };
    S.wf.name = g('wfName'); S.wf.description = g('wfDesc'); S.wf.trigger = g('wfTrigger');
    document.querySelectorAll('[data-wf-node]').forEach(function (el) {
      const i = Number(el.dataset.wfNode), key = el.dataset.wfKey;
      if (key === 'params') { try { S.wf.nodes[i].params = JSON.parse(el.value || '{}'); } catch (e) { S.wf.nodes[i].params = {}; } }
      else S.wf.nodes[i][key] = el.value;
    });
    S.wf.edges = S.wf.nodes.slice(1).map(function (n, i) { return { from: S.wf.nodes[i].id, to: n.id }; });
  }
  A['appc.wf.addNode'] = function (ds) {
    syncWfForm();
    const def = S.boot.nodeTypes.find(function (t) { return t.id === ds.type; });
    const node = { id: U_id(), type: ds.type, label: def ? def.name : ds.type, params: {} };
    if (ds.type === 'tool') node.tool = (S.boot.callableApps[0] || {}).tool || 'knowledge.search';
    S.wf.nodes.push(node);
    renderWorkflowEditor();
  };
  A['appc.wf.removeNode'] = function (ds) { syncWfForm(); S.wf.nodes.splice(Number(ds.index), 1); renderWorkflowEditor(); };
  function U_id() { return 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  async function saveWf(thenRun) {
    syncWfForm();
    if (!S.wf.name) return App.toast('请填写工作流名称', 'error');
    const r = await App.call('app.workflow.save', S.wf);
    if (!r.ok) return App.toast(r.error || '保存失败', 'error');
    S.wf = r.workflow;
    if (thenRun) {
      if (!r.workflow.executable) return App.toast('含待配置节点，无法运行', 'error');
      const rr = await App.call('app.workflow.run', { id: r.workflow.id });
      App.closeModal(); await boot(true);
      App.toast(rr.ok ? '工作流运行完成：' + rr.summary : (rr.error || '运行失败'), rr.ok ? 'ok' : 'error');
    } else { App.closeModal(); await boot(true); App.toast('工作流已保存', 'ok'); }
  }
  A['appc.wf.save'] = function () { return saveWf(false); };
  A['appc.wf.saveRun'] = function () { return saveWf(true); };
  A['appc.wf.run'] = async function (ds) {
    const r = await App.call('app.workflow.run', { id: ds.id });
    App.toast(r.ok ? '工作流运行完成：' + r.summary : (r.error || '运行失败'), r.ok ? 'ok' : 'error');
    await boot(true);
  };
  A['appc.wf.delete'] = async function (ds) {
    if (!w.confirm('确认删除该工作流？')) return;
    const r = await App.call('app.workflow.delete', { id: ds.id });
    if (r.ok) { await boot(true); App.toast('已删除', 'ok'); }
  };

  /* ---- Agent / Prompt / 连接器 ---- */
  A['appc.agent.new'] = function () { openAgentEditor(null); };
  A['appc.agent.edit'] = function (ds) {
    const a = (S.boot.agents || []).find(function (x) { return x.id === ds.id; });
    openAgentEditor(a);
  };
  function openAgentEditor(a) {
    a = a || {};
    const body = '<div class="grid-2"><div class="form-row"><label>Agent 名称</label><input class="input" data-field="agName" value="' + esc(a.name || '') + '" /></div>' +
      '<div class="form-row"><label>模型</label><select class="input" data-field="agModel">' +
      [['default','工作台默认'],['deepseek','DeepSeek（需配置）']].map(function (o) { return '<option value="' + o[0] + '" ' + ((a.model || 'default') === o[0] ? 'selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div></div>' +
      '<div class="form-row"><label>角色定位</label><input class="input" data-field="agRole" value="' + esc(a.role || '') + '" placeholder="例：广告运营助手" /></div>' +
      '<div class="form-row"><label>Prompt</label><textarea class="input" data-field="agPrompt" rows="4">' + esc(a.prompt || '') + '</textarea></div>' +
      '<div class="form-row"><label>可用 Skill（逗号分隔）</label><input class="input" data-field="agSkills" value="' + esc((a.skills || []).join(', ')) + '" /></div>' +
      '<div class="form-row"><label>可用工具（逗号分隔工具 ID）</label><input class="input" data-field="agTools" value="' + esc((a.tools || []).join(', ')) + '" /></div>' +
      '<div class="notice">自定义 Agent 配置保存后可被 AI 助手发现。模型调用需在模型配置中接入；未接入时助手走确定性意图识别，不编造数据。</div>';
    App.modal({ title: a.id ? '编辑 Agent' : '创建 Agent', cls: 'wide', body: body,
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="appc.agent.save" data-id="' + esc(a.id || '') + '">保存</button>' });
  }
  A['appc.agent.save'] = async function (ds) {
    const g = function (n) { const el = document.querySelector('[data-field="' + n + '"]'); return el ? el.value.trim() : ''; };
    const item = { id: ds.id || undefined, name: g('agName'), role: g('agRole'), model: g('agModel'),
      prompt: g('agPrompt'), skills: g('agSkills').split(/[,，\s]+/).filter(Boolean), tools: g('agTools').split(/[,，\s]+/).filter(Boolean),
      status: 'draft' };
    const r = await App.call('app.agent.save', { item: item });
    if (r.ok) { App.closeModal(); await boot(true); App.toast('Agent 已保存', 'ok'); }
  };
  A['appc.agent.remove'] = async function (ds) {
    if (!w.confirm('确认删除该 Agent？')) return;
    const r = await App.call('app.agent.remove', { id: ds.id });
    if (r.ok) { await boot(true); App.toast('已删除', 'ok'); }
  };

  A['appc.prompt.new'] = function () { openPromptEditor(null); };
  A['appc.prompt.edit'] = function (ds) {
    const p = (S.boot.prompts || []).find(function (x) { return x.id === ds.id; });
    openPromptEditor(p);
  };
  function openPromptEditor(p) {
    p = p || {};
    const body = '<div class="form-row"><label>模板名称</label><input class="input" data-field="pmName" value="' + esc(p.name || '') + '" /></div>' +
      '<div class="form-row"><label>分类</label><input class="input" data-field="pmCat" value="' + esc(p.category || '通用') + '" /></div>' +
      '<div class="form-row"><label>提示词内容</label><textarea class="input" data-field="pmContent" rows="8">' + esc(p.content || '') + '</textarea></div>' +
      '<div class="hint">可用 {{变量}} 占位符，复制后手动替换。</div>';
    App.modal({ title: p.id ? '编辑 Prompt 模板' : '新建 Prompt 模板', body: body,
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="appc.prompt.save" data-id="' + esc(p.id || '') + '">保存</button>' });
  }
  A['appc.prompt.save'] = async function (ds) {
    const g = function (n) { const el = document.querySelector('[data-field="' + n + '"]'); return el ? el.value : ''; };
    const r = await App.call('app.prompt.save', { item: { id: ds.id || undefined, name: g('pmName').trim(), category: g('pmCat').trim(), content: g('pmContent') } });
    if (r.ok) { App.closeModal(); await boot(true); App.toast('模板已保存', 'ok'); }
  };
  A['appc.prompt.copy'] = function (ds) {
    const p = (S.boot.prompts || []).find(function (x) { return x.id === ds.id; });
    if (p && navigator.clipboard) navigator.clipboard.writeText(p.content || '').then(function () { App.toast('已复制', 'ok'); });
    else App.toast('当前环境不支持剪贴板', 'error');
  };
  A['appc.prompt.remove'] = async function (ds) {
    if (!w.confirm('确认删除该模板？')) return;
    const r = await App.call('app.prompt.remove', { id: ds.id });
    if (r.ok) { await boot(true); App.toast('已删除', 'ok'); }
  };

  A['appc.connector.new'] = function () { openConnectorEditor(null); };
  A['appc.connector.edit'] = function (ds) {
    const c = (S.boot.connectors || []).find(function (x) { return x.id === ds.id; });
    openConnectorEditor(c);
  };
  function openConnectorEditor(c) {
    c = c || {};
    const body = '<div class="form-row"><label>连接名称</label><input class="input" data-field="cnName" value="' + esc(c.name || '') + '" /></div>' +
      '<div class="form-row"><label>类型</label><select class="input" data-field="cnType">' +
      [['mcp','MCP'],['api','API'],['erp','ERP'],['database','数据库']].map(function (o) { return '<option value="' + o[0] + '" ' + ((c.type || 'mcp') === o[0] ? 'selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' +
      '<div class="form-row"><label>描述</label><input class="input" data-field="cnDesc" value="' + esc(c.desc || '') + '" /></div>' +
      '<div class="notice">此处只保存连接配置元数据，不存储密钥。实际凭据请在「模型配置」中按项目约定填写；未授权的连接不会发起外部调用。</div>';
    App.modal({ title: c.id ? '编辑连接' : '添加连接', body: body,
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="appc.connector.save" data-id="' + esc(c.id || '') + '">保存配置</button>' });
  }
  A['appc.connector.save'] = async function (ds) {
    const g = function (n) { const el = document.querySelector('[data-field="' + n + '"]'); return el ? el.value.trim() : ''; };
    const r = await App.call('app.connector.save', { item: { id: ds.id || undefined, name: g('cnName'), type: g('cnType'), desc: g('cnDesc'), status: 'pending_config' } });
    if (r.ok) { App.closeModal(); await boot(true); App.toast('连接配置已保存（待配置）', 'ok'); }
  };
  A['appc.connector.test'] = async function (ds) {
    const r = await App.call('app.preview', { id: 'b.quota.check' });
    const q = await App.call('app.run', { id: 'b.quota.check', params: {} });
    App.modal({ title: '连接测试 · 西柚 MCP', body: q.ok ?
      '<div class="notice">真实调用额度接口成功（免费）：</div><pre class="appc-pre">' + esc(JSON.stringify(q.data || {}, null, 2).slice(0, 1500)) + '</pre>' :
      '<div class="notice">额度接口返回：' + esc(q.error || '数据源不可用') + '</div>',
      footer: '<button class="btn" data-act="modal-close">关闭</button>' });
  };

  /* ---- 输入与键盘绑定 ---- */
  function bindInput() {
    document.addEventListener('change', function (e) {
      if (!e.target || !e.target.dataset) return;
      if (e.target.dataset.field === 'appcQ') { S.filters.q = e.target.value; boot(true); }
      if (e.target.dataset.field === 'appcType') { S.filters.type = e.target.value; boot(true); }
      if (e.target.dataset.field === 'appcCat') { S.filters.category = e.target.value; boot(true); }
      if (e.target.dataset.field === 'appcStatus') { S.filters.status = e.target.value; boot(true); }
    });
  }
  function init() { bindInput(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  w.Views['ai-apps'] = Views['ai-apps'];
  w.Views.actions.appCenter = A;
})(window);
