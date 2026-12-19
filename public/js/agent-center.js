/* Agent 管理中心
 *
 * 一个页面回答五个问题（按运营的真实关心顺序排）：
 *   自动化工作      它什么时候自己干活（定时 / 条件触发），规则一条条写清楚
 *   Agent 技能与工具 它是什么、会做什么、用什么模型、需要什么能力
 *   消息与汇报      做完向谁汇报、从已连接渠道里选
 *   记忆与知识      它该记住什么（未确认的经验不生效）
 *   运行日志        它实际执行了什么、卡在哪
 *
 * 原则：能力来自 AI 应用中心与模型连接器，本页只做绑定；没有真实执行记录就空着，不编造。
 * 模型只显示「这个 Agent 用哪个、能不能换」，不再堆一张全公司的可用性大表。
 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  Views.changes = Views.changes || {};
  const A = Views.actions.aiTeam = Views.actions.aiTeam || {};

  const S = {
    agents: [], agent: 'chief', data: null, tab: 'overview', reportChannel: null,
    loading: false, showAllTools: false, draft: null, draftId: null, sched: null,
    view: 'office', filter: '', search: '', office: null, agentOpen: true,
    /* 详情面板默认收起，让办公室场景占满宽度 */
    panelOpen: false,
    chat: {}, chatBusy: '', chatDraft: ''
  };

  const WEEK = ['', '一', '二', '三', '四', '五', '六', '日'];
  const TRIGGER_KEYS = ['daily', 'weekly', 'condition', 'manual'];

  function esc(x) { return App.esc(x); }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function val(id) { const el = document.getElementById(id); return el ? el.value : ''; }
  function chk(id) { const el = document.getElementById(id); return !!(el && el.checked); }
  function dt(x) { return x ? String(x).replace('T', ' ').slice(0, 16) : '—'; }
  function clone(o) { return JSON.parse(JSON.stringify(o || {})); }

  /* ---------------- 数据加载 ---------------- */
  function load(agent) {
    if (S.loading) return S.pending || Promise.resolve();
    S.loading = true;
    const target = agent || S.agent;
    S.pending = Promise.all([
      App.call('agentHub.view', { agent: target }),
      App.call('agentOffice.dashboard', {})
    ]).then(function (res) {
      const r = res[0], off = res[1];
      if (off && off.ok) { S.office = off; S.officeAt = Date.now(); }
      S.loading = false;
      if (r && r.ok) {
        S.data = r;
        S.agent = r.selected;
        S.agents = r.agents;
        S.reportChannel = r.report.channel;
        S.sched = null; /* 重新读取真实配置后，丢掉未保存的汇报时间编辑态 */
        if (S.tab === 'capability' || S.tab === 'automation') S.showAllTools = false;
      } else {
        App.toast((r && r.error) || '读取 Agent 配置失败', 'error');
      }
      App.renderIf('agent-center');
      return r;
    }).catch(function (e) { S.loading = false; App.toast('读取失败：' + e.message, 'error'); });
    return S.pending;
  }

  function reload() { S.loading = false; return load(S.agent); }

  /* 某只羊在办公室场景里的真实状态 */
  function officeOf(key) {
    return arr(S.office && S.office.agents).find(function (a) { return a.key === key; }) || null;
  }
  function refreshOffice() {
    return App.call('agentOffice.dashboard', {}).then(function (r) {
      if (r && r.ok) { S.office = r; S.officeAt = Date.now(); App.renderIf('agent-center'); }
    }).catch(function () {});
  }

  /* 锁定视口的页面：整页不滚动，内部各区独立滚动 */
  Views.LOCK_VIEWS = Views.LOCK_VIEWS || {};
  Views.LOCK_VIEWS['agent-center'] = true;

  /* ---------------- 视图 ---------------- */
  Views['agent-center'] = function () {
    if (!S.data) {
      return '<div class="page-head"><div><h1 class="page-title">Agent 管理中心</h1>' +
        '<p class="page-desc">正在读取 Agent 能力、自动化规则与运行记录…</p></div></div>' +
        '<div class="home-card"><div class="empty">加载中</div></div>';
    }
    const d = S.data;
    if (S.view === 'list') return listView(d);
    /* 固定视口布局：整页不滚，只有「工位区」与「右侧面板内容」各自内部滚动。
       右侧固定占 32%（约三分之一），左侧羊工作区自适应。 */
    return '<div class="ow-page">' +
      '<div class="ow-top">' +
      '<div class="ow-top-l"><h1 class="ow-title">Agent 管理中心 <span>AI 羊羊办公室</span></h1>' +
      '<p class="ow-sub">统一调度 · 实时执行 · 员工管理 · 工作追踪</p></div>' +
      '<div class="ow-top-r">' +
      '<div class="ow-search"><span>🔍</span><input id="owSearch" class="ow-search-in" placeholder="搜索 Agent / 任务 / 知识…" ' +
      'value="' + esc(S.search || '') + '" data-chg="ow.search" /></div>' +
      '<button class="btn sm" data-act="ow.view" data-v="list">▤ 员工列表</button>' +
      '<button class="btn sm" data-act="ac.refresh" title="重新读取真实状态">↻ 刷新</button>' +
      '</div></div>' +
      '<div class="ow-kpis">' + kpiCards() + '</div>' +
      /* 办公室是主视图：默认让场景占满宽度，详情面板按需展开，
         避免右侧固定占三分之一把场景挤小。 */
      '<div class="ow-main' + (S.panelOpen ? ' with-panel' : '') + '">' +
      '<div class="ow-stage">' + (w.OfficeScene ? w.OfficeScene.scene(Object.assign({},
        S.office || { agents: [], kpi: {} }, { query: { filter: S.filter || '', search: S.search || '' } })) : '') +
      '</div>' +
      (S.panelOpen ? detailPanel(d) : panelToggleBar(d)) +
      '</div></div>';
  };

  /* 顶部 6 张 KPI：全部来自 agentOffice.dashboard 的真实统计 */
  function kpiCards() {
    const k = (S.office && S.office.kpi) || {};
    const cur = S.filter || '';
    const cards = [
      ['total', '员工总数', k.total, 'purple', '👥'],
      ['working', '正在工作', k.working, 'green', '▶'],
      ['idle', '空闲待命', k.idle, 'blue', '☕'],
      ['error', '异常处理', k.error, 'red', '⚠'],
      ['done', '今日完成任务', k.doneToday, 'teal', '✓'],
      ['saved', '节省工时', (k.savedHours || 0) + ' h', 'orange', '⏱']
    ];
    return cards.map(function (c) {
      const on = cur === c[0];
      return '<button class="ow-kpi' + (on ? ' on' : '') + '" data-act="ow.filter" data-v="' + c[0] + '" ' +
        'title="' + esc(c[0] === 'saved' ? (k.savedBasis || '') : '点击筛选办公室里的对应员工') + '">' +
        '<span class="ow-kpi-ico ' + c[3] + '">' + c[4] + '</span>' +
        '<div class="ow-kpi-tx"><span>' + esc(c[1]) + '</span><b>' + esc(c[2] === undefined || c[2] === null ? '—' : c[2]) + '</b></div>' +
        '</button>';
    }).join('') + (cur ? '<button class="ow-kpi-clear" data-act="ow.filter" data-v="">✕ 取消筛选</button>' : '');
  }

  /* 右侧详情面板：头 + 6 个独立 Tab */
  /* 面板收起时的底部条：让人知道详情去哪了，而不是"面板消失了" */
  function panelToggleBar(d) {
    const o = officeOf(d.agent.key) || {};
    return '<div class="ow-pbar" data-act="ow.panel">' +
      '<span class="ow-pbar-dot"></span>' +
      '<b>' + esc(d.agent.name) + '</b>' +
      '<span class="ow-pbar-st">' + esc(o.stateLabel || '空闲待命') + '</span>' +
      '<span class="ow-pbar-more">查看详情 ›</span></div>';
  }

  function detailPanel(d) {
    const o = officeOf(d.agent.key) || {};
    return '<aside class="ow-panel">' +
      '<div class="ow-p-head">' +
      '<div class="ow-p-ava tone-' + esc(d.agent.tone || 'blue') + '">' +
      (w.OfficeScene ? w.OfficeScene.sheep({ state: o.state || 'idle', color: (o.look || {}).color,
        prop: (o.look || {}).prop, crown: (o.look || {}).crown }) : esc(d.agent.icon)) +
      '</div>' +
      '<div class="ow-p-id"><div class="ow-p-name">' + esc(d.agent.name) +
      '<span class="ow-p-st ' + esc(o.tone || 'gray') + '">● ' + esc(o.stateLabel || '空闲待命') + '</span></div>' +
      '<div class="ow-p-meta"><span>ID <b>' + esc(d.agent.agentId || '—') + '</b></span>' +
      '<span>类型 <b>' + esc(d.agent.isChief ? '总控 Agent' : '业务 Agent') + '</b></span>' +
      '<span>团队 <b>' + esc(d.agent.market || '全部站点') + '</b></span>' +
      '<span>汇报给 <b>' + esc(d.agent.isChief ? '用户' : 'AI 总司令') + '</b></span></div></div>' +
      '</div>' +
      tabs(d) +
      '<div class="ow-p-body">' + content(d) + '</div>' +
      chatBox(d) +
      '</aside>';
  }

  /* 右侧面板底部对话框：直接对这只羊下指令。
     走真实 Agent 任务链路（agentHub.run），不做纯前端的假对话。 */
  function chatBox(d) {
    const msgs = arr(S.chat && S.chat[ d.agent.key ]);
    const busy = S.chatBusy === d.agent.key;
    const quick = [
      ['检查当前任务', '帮我看看你现在的任务进展到哪了，卡在哪一步'],
      ['优化我的 Listing', '帮我优化在跑的 Listing，突出核心卖点'],
      ['汇报今天的工作', '汇报你今天做了什么、结果如何'],
      ['配置一条自动化', '帮我配一条每天 9:30 自动执行的任务']
    ];
    return '<div class="ow-chat">' +
      '<div class="ow-chat-log">' +
      (msgs.length ? msgs.map(function (m) {
        if (m.role === 'user') return '<div class="ow-msg me"><div class="ow-bub">' + esc(m.text) + '</div></div>';
        if (m.role === 'err') return '<div class="ow-msg sys"><div class="ow-bub err">' + esc(m.text) + '</div></div>';
        return '<div class="ow-msg ai"><div class="ow-bub">' + esc(m.text) + '</div></div>';
      }).join('') : '<div class="ow-chat-empty">对 ' + esc(d.agent.name) + ' 说话，它会用真实任务链路执行并回报结果。</div>') +
      (busy ? '<div class="ow-msg ai"><div class="ow-bub typing">正在执行…</div></div>' : '') +
      '</div>' +
      '<div class="ow-chat-quick">' + quick.map(function (q) {
        return '<button class="ow-qk" data-act="ow.ask" data-t="' + esc(q[1]) + '">' + esc(q[0]) + '</button>';
      }).join('') + '</div>' +
      '<div class="ow-chat-in">' +
      '<input id="owChatIn" class="ow-chat-field" placeholder="输入指令，或点上面快捷操作…" ' +
      'value="' + esc(S.chatDraft || '') + '" data-chg="ow.draft" />' +
      '<button class="ow-send" data-act="ow.send" title="发送">➤</button></div>' +
      '</div>';
  }

  /* 员工列表视图：保留原来的左侧列表 + 详情，便于批量管理 */
  function listView(d) {
    return '<div class="page-head"><div><h1 class="page-title">' + esc(d.title) + '</h1>' +
      '<p class="page-desc">' + esc(d.subtitle) + '</p></div>' +
      '<div class="home-head-actions">' +
      '<button class="btn sm" data-act="ow.view" data-v="office">🐑 返回办公室</button>' +
      '<button class="btn sm" data-act="ac.refresh" title="重新读取真实配置">↻ 刷新</button>' +
      '<button class="btn sm" data-act="ac.check">依赖检查</button>' +
      '</div></div>' +
      '<div class="notice-card">' + esc(d.schedulerNote) + '</div>' +
      '<div class="ac-grid">' + agentList(d) + '<section class="ac-panel am-panel">' +
      agentHero(d) + tabs(d) + '<div class="am-body">' + content(d) + '</div></section></div>';
  }

  function agentList(d) {
    return '<aside class="ac-list am-list">' + arr(d.agents).map(function (a) {
      const active = a.key === d.selected;
      const badge = a.isChief ? App.badge('总控', 'purple')
        : (a.missing ? App.badge(a.missing + ' 项缺依赖', 'red')
          : (a.automationsOn ? App.badge(a.automationsOn + ' 条自动化', 'green') : App.badge('未安排', 'gray')));
      return '<button class="ac-item' + (active ? ' active' : '') + '" data-act="ac.select" data-id="' + esc(a.key) + '">' +
        '<span class="ac-item-ico tone-' + esc(a.tone || 'blue') + '">' + esc(a.icon || '✦') + '</span>' +
        '<span class="ac-item-t"><b>' + esc(a.name) + '</b><small>' + esc(a.role) + '</small></span>' + badge +
        '</button>';
    }).join('') + '</aside>';
  }

  /* 详情头：对齐「AI 每日巡店官」这类智能体详情页的信息密度
   * 名称 / Agent ID / 版本 / 市场 / 发布者 / 简介 / 用途标签 / 依赖准备 */
  function agentHero(d) {
    const a = d.agent, m = d.model || {};
    const on = arr(d.automations).filter(function (x) { return x.enabled; }).length;
    const deps = d.depsMissing;
    const tags = [a.role, a.scope, d.skills.length + ' 个 Skill',
      on + ' / ' + d.automations.length + ' 条自动化', d.memory.total + ' 条记忆'];
    const modelBadge = m.usable ? App.badge('模型可用', 'green')
      : (m.configured ? App.badge('模型待测', 'orange') : App.badge('未配置模型', 'gray'));
    return '<div class="agx-hero">' +
      '<span class="agx-ava tone-' + esc(a.tone || 'blue') + '">' + esc(a.icon) + '</span>' +
      '<div class="agx-main">' +
      '<div class="agx-name">' + esc(a.name) + (a.isChief ? App.badge('总控 Agent', 'purple') : '') + modelBadge + '</div>' +
      '<div class="agx-meta">' +
      '<span>Agent ID <b>' + esc(a.agentId || '—') + '</b></span>' +
      '<span>版本 <b>v' + esc(a.version || '1.0') + '</b></span>' +
      '<span>市场 <b>' + esc(a.market || '全部站点') + '</b></span>' +
      '<span>发布者 <b>' + esc(a.publisher || '—') + '</b></span>' +
      '</div>' +
      '<p class="agx-desc">' + esc(a.desc) + '</p>' +
      '<div class="agx-tags">' + tags.map(function (t) {
        return '<span class="agx-tag">' + esc(t) + '</span>';
      }).join('') + '</div>' +
      '<div class="agx-ready' + (deps ? ' bad' : '') + '">' +
      '<span class="agx-ready-ico">' + (deps ? '!' : '✓') + '</span>' +
      '<div><b>' + (deps ? '依赖准备：' + deps + ' 个 Skill 缺少依赖' : '依赖准备：全部就绪') + '</b>' +
      '<div class="agx-ready-sub">' + (deps
        ? '缺依赖的 Skill 运行时会被拦住，到「Agent 技能与工具」看是哪一项工具没授权。'
        : '技能、工具授权与模型连接都已就绪，可以直接对话或安排自动化。') + '</div></div>' +
      '</div>' +
      '</div></div>';
  }

  /* Tab 顺序：自动化工作在最前——每个 Agent 都有「什么时候自己干活」，这是配置的起点 */
  /* 右侧面板面板页签：对齐运营的实际问题顺序
     概览（在干什么）→ 计划（什么时候干）→ 配置（能干什么、怎么通知）→ 知识 → 日志 */
  const TABS = [
    ['overview', '工作概览'],
    ['automation', '工作计划'],
    ['capability', 'Agent 配置'],
    ['report', '消息与汇报'],
    ['memory', '记忆与知识库'],
    ['logs', '工作日志']
  ];
  function tabs(d) {
    return '<div class="daily-tabs am-tabs agx-tabs">' + TABS.map(function (t) {
      let badge = '';
      if (t[0] === 'automation' && arr(d.automations).length) badge = '<i>' + arr(d.automations).length + '</i>';
      if (t[0] === 'memory' && d.memory.pending) badge = '<i class="warn">' + d.memory.pending + '</i>';
      return '<button class="daily-tab' + (S.tab === t[0] ? ' active' : '') + '" data-act="ac.tab" data-v="' + esc(t[0]) + '">' +
        esc(t[1]) + badge + '</button>';
    }).join('') + '</div>';
  }

  function content(d) {
    if (S.tab === 'overview') return tabOverview(d);
    if (S.tab === 'capability') return tabCapability(d);
    if (S.tab === 'report') return tabReport(d);
    if (S.tab === 'memory') return tabMemory(d);
    if (S.tab === 'logs') return tabLogs(d);
    return tabAutomation(d);
  }


  function pageName(v) {
    const T = (w.WorkbenchNav && w.WorkbenchNav.TITLES) || {};
    return T[v] || v;
  }
  function channelName(d, key) {
    const c = arr(d.channels).find(function (x) { return x.key === key; });
    return c ? c.name + (c.connected ? '' : '（未连接）') : '未选择';
  }

  /* ---------------- Tab 2：Agent 技能与工具（原「概览 + 技能与工具」合并） ---------------- */
  function tabCapability(d) {
    const missing = arr(d.skills).filter(function (x) { return x.missing; });
    return usageCard(d) + modelCard(d) + execCard(d) +
      (missing.length ? '<div class="am-alert">' +
        '<b>' + missing.length + ' 个 Skill 缺少依赖，运行时会被拦住：</b>' +
        missing.map(function (x) { return '<div class="am-alert-row">' + esc(x.name) + ' — ' + esc(x.note) + '</div>'; }).join('') +
        '<div class="hint">补齐方式：在下面「可用工具」里授权对应工具，或到「模型连接器配置」修复 MCP 连接。</div></div>' : '') +
      skillsCard(d) + toolsCard(d) + workflowCard(d);
  }

  /* 使用说明：怎么用 / 要什么数据 / 产出什么 / 不做什么 */
  function usageCard(d) {
    const u = d.usage || {};
    const rows = [['怎么用', u.how], ['需要的数据', u.data], ['输出什么', u.out], ['边界', u.limit]]
      .filter(function (r) { return r[1]; });
    if (!rows.length) return '';
    return '<section class="am-card"><div class="am-card-h"><b>使用说明</b>' +
      '<span class="hint">怎么用、要什么数据、产出什么、不做什么</span></div>' +
      '<div class="agx-usage">' + rows.map(function (r) {
        return '<div class="agx-usage-item"><b>' + esc(r[0]) + '</b><span>' + esc(r[1]) + '</span></div>';
      }).join('') + '</div>' +
      '<div class="agx-links">可访问页面：' + arr(d.agent.views).map(function (v) {
        return '<button class="am-link" data-act="nav-view" data-view="' + esc(v) + '">' + esc(pageName(v)) + ' ↗</button>';
      }).join('') + '</div></section>';
  }

  /* 使用模型：只回答「现在用哪个、能不能换」 */
  function modelCard(d) {
    const m = d.model || {};
    const opts = arr(m.options);
    const global = opts.find(function (o) { return o.isDefault; }) || opts.find(function (o) { return o.selectable; }) || null;
    /* 全局默认那个不必再单独列一次——选它和「跟随全局默认」是同一件事 */
    const others = opts.filter(function (o) {
      return (!o.isDefault && o.selectable) || (m.source === 'agent' && o.id === m.id);
    });
    const tone = m.usable ? 'green' : (m.configured ? 'orange' : 'red');
    const label = m.usable ? '可用' : (m.configured ? '未测试通过' : '未配置');
    /* 只有一条连接时也给下拉，但多一个「连接其他模型…」入口，避免控件看起来是死的 */
    const picker = m.id
      ? '<label class="agx-model-pick"><span>切换模型</span>' +
        '<select class="input agx-model-sel" data-field="amModel">' +
        '<option value=""' + (m.source !== 'agent' ? ' selected' : '') + '>跟随全局默认' +
        (global ? '（' + esc(global.name) + '）' : '') + '</option>' +
        others.map(function (o) {
          return '<option value="' + esc(o.id) + '"' + (m.source === 'agent' && m.id === o.id ? ' selected' : '') + '>' +
            esc(o.name) + '</option>';
        }).join('') +
        (others.length ? '' : '<option value="__connect">＋ 连接其他模型…</option>') +
        '</select></label>'
      : '<button class="btn sm" data-act="nav-view" data-view="modelconfig">去连接模型 ›</button>';
    return '<section class="am-card"><div class="am-card-h"><b>使用模型</b>' +
      '<div class="am-h-actions">' +
      (m.id && m.configured ? '<button class="btn sm" data-act="ac.model.test">测试连接</button>' : '') +
      '<button class="btn sm" data-act="nav-view" data-view="modelconfig">连接其他模型 ›</button></div></div>' +
      '<div class="agx-model">' + App.badge(label, tone) +
      '<span class="agx-model-name">' + esc(m.name || '还没有可用模型') + '</span>' +
      (m.model ? '<span class="hint">' + esc(m.providerName) + ' · ' + esc(m.model) + '</span>' : '') +
      '<span class="agx-model-spacer"></span>' + picker +
      '</div>' +
      '<div class="hint am-note">' + esc(m.note || '') + '</div>' +
      '<div class="hint am-note">' + (opts.length <= 1
        ? '现在只连了一个模型。要换别的模型，先到「模型连接器配置」再连一个（同一家换模型名，或换一家供应商），回来这里就能选。'
        : '只有填了 Key 且协议为 OpenAI 兼容的连接能被指定；其余不会出现在下拉里。') + '</div></section>';
  }

  /* 今日执行：原来「概览」里的四个数合并到这里 */
  function execCard(d) {
    const st = d.stats;
    const cards = [
      { t: '今日执行', v: st.today, s: '次真实执行', tone: 'purple' },
      { t: '成功', v: st.done, s: '今日完成', tone: 'green' },
      { t: '失败 / 部分完成', v: st.failed, s: '需要处理', tone: st.failed ? 'red' : 'blue' },
      { t: '等待确认', v: st.waiting, s: '人工审批中的步骤', tone: st.waiting ? 'orange' : 'blue' }
    ];
    return '<section class="am-card"><div class="am-card-h"><b>今日执行</b>' +
      '<button class="btn sm" data-act="ac.tab" data-v="logs">运行日志 ›</button></div>' +
      '<div class="ops-cards am-cards">' + cards.map(function (c) {
        return '<div class="ops-card tone-' + c.tone + '"><div class="ops-card-t">' + esc(c.t) + '</div>' +
          '<div class="ops-card-v">' + c.v + '</div><div class="ops-card-s">' + esc(c.s) + '</div></div>';
      }).join('') + '</div>' +
      (st.today ? '' : '<div class="hint am-note">今天还没有真实执行记录；跑一次自动化规则或向它发任务后才会出现。</div>') +
      '</section>';
  }

  function skillsCard(d) {
    return '<section class="am-card"><div class="am-card-h"><b>已安装 Skill（' + d.skills.length + '）</b>' +
      '<div class="am-h-actions"><button class="btn sm" data-act="ac.skill.add">＋ 添加 Skill</button>' +
      '<button class="btn sm" data-act="nav-view" data-view="ai-apps">去 AI 应用中心 ›</button></div></div>' +
      (d.skills.length ? '<div class="am-table-wrap"><table class="am-table"><thead><tr>' +
        '<th>Skill</th><th>版本</th><th>用途</th><th>依赖工具</th><th>测试状态</th><th>操作</th></tr></thead><tbody>' +
        d.skills.map(function (s) {
          return '<tr><td><b>' + esc(s.name) + '</b>' + (s.requiresModel ? App.badge('需模型', 'orange') : '') + '</td>' +
            '<td>v' + esc(s.version) + '</td>' +
            '<td class="am-td-desc">' + esc(s.description) + '</td>' +
            '<td>' + (s.deps.length ? s.deps.map(function (x) {
              return '<span class="am-dep' + (x.ok ? '' : ' bad') + '" title="' + esc(x.reason || '已授权') + '">' + esc(x.name) + '</span>';
            }).join(' ') : '<span class="hint">无需外部工具</span>') + '</td>' +
            '<td>' + App.badge(s.status, s.tone) + (s.note ? '<div class="hint am-note">' + esc(s.note) + '</div>' : '') + '</td>' +
            '<td><button class="btn xs" data-act="ac.skill.unbind" data-id="' + esc(s.id) + '">移除</button></td></tr>';
        }).join('') + '</tbody></table></div>'
        : '<div class="empty">还没有绑定 Skill<div class="hint">点「添加 Skill」从 AI 应用中心的能力里选，不用重复配置。</div></div>') + '</section>';
  }

  function toolsCard(d) {
    return '<section class="am-card"><div class="am-card-h"><b>可用工具（' + d.toolSummary.authorized + ' / ' + d.toolSummary.total + ' 已授权）</b>' +
      '<span class="hint">内置 ' + d.toolSummary.builtin + ' · MCP ' + d.toolSummary.mcp +
      (d.toolSummary.mcpDisconnected ? '（' + d.toolSummary.mcpDisconnected + ' 未连接）' : '') + '</span></div>' +
      toolGroup(d, 'builtin', '内置工具', '来自工作台真实数据与计算，不消耗外部额度') +
      toolGroup(d, 'mcp', 'MCP 工具', '来自「模型连接器配置」里已连接的 MCP，本页不重复填 Key') + '</section>';
  }

  function toolGroup(d, type, title, sub) {
    const rows = arr(d.tools).filter(function (t) { return t.type === type; });
    if (!rows.length) return '';
    const show = S.showAllTools || type === 'builtin' ? rows : rows.slice(0, 8);
    return '<div class="am-tool-head"><b>' + esc(title) + '</b><span class="hint">' + esc(sub) + '</span></div>' +
      '<div class="am-table-wrap"><table class="am-table"><thead><tr><th>工具</th><th>来源</th><th>权限</th><th>授权</th></tr></thead><tbody>' +
      show.map(function (t) {
        return '<tr><td><b>' + esc(t.name) + '</b>' + (t.type === 'mcp' && t.status !== 'connected' ? App.badge('服务器未连接', 'red') : '') +
          '<div class="hint am-note">' + esc(t.description || '') + '</div></td>' +
          '<td>' + esc(t.source || t.group) + '</td>' +
          '<td>' + App.badge(t.permission, t.permission === '写入' ? 'orange' : 'gray') + '</td>' +
          '<td><label class="am-switch"><input type="checkbox" data-act="ac.tool.toggle" data-id="' + esc(t.id) + '"' +
          (t.authorized ? ' checked' : '') + (t.type === 'mcp' && t.status !== 'connected' ? ' disabled' : '') + ' /> <span>' +
          (t.authorized ? '已授权' : '未授权') + '</span></label></td></tr>';
      }).join('') + '</tbody></table></div>' +
      (rows.length > 8 && type === 'mcp' ? '<button class="btn sm am-more" data-act="ac.tools.more">' +
        (S.showAllTools ? '收起' : '显示全部 ' + rows.length + ' 个 MCP 工具') + '</button>' : '');
  }

  function workflowCard(d) {
    return '<section class="am-card"><div class="am-card-h"><b>工作流模板（' + d.workflows.length + ' 已绑定）</b>' +
      '<span class="hint">把多步流程挂到当前 Agent，自动化规则可直接引用</span></div>' +
      (d.workflows.length ? '<div class="am-wf">' + d.workflows.map(function (x) {
        return '<div class="am-wf-card"><div><b>' + esc(x.name) + '</b>' + App.badge(x.status, x.tone) +
          '<div class="hint">' + esc(x.description) + '</div></div>' +
          '<button class="btn xs" data-act="ac.wf.unbind" data-id="' + esc(x.id) + '">解除</button></div>';
      }).join('') + '</div>' : '<div class="empty">还没有绑定工作流</div>') +
      '<div class="am-suggest">' + arr(d.catalog).filter(function (x) { return x.type === 'workflow'; }).slice(0, 4).map(function (x) {
        return '<button class="am-chip" data-act="ac.wf.bind" data-id="' + esc(x.id) + '">＋ ' + esc(x.name) + '</button>';
      }).join('') + '</div></section>';
  }

  /* ---------------- Tab 1：自动化工作 ----------------
   * 每个 Agent 都有「什么时候自己干活」：有的定时，有的条件触发。
   * 所以规则不用表格，而是一条条写成一句人话：什么时候、做什么、管哪个范围、要不要审批。
   */
  /* ================= Tab 0：工作概览（默认首页） =================
     只显示真实数据：当前任务来自 running 记录，今日统计来自今日运行记录，
     没有数据就显示「—」而不是 0% / 编造的进度。 */
  function tabOverview(d) {
    /* 总司令看到的是「团队」视角：成员状态、调度、协作、需要决策的事 */
    if (d.agent.isChief) return chiefTeam(d);
    const o = officeOf(d.agent.key) || {};
    const st = o.stats || {};
    const now = o.task && (o.zone === 'desk' || o.state === 'waiting') ? o.task : '';
    const pct = o.progress === null || o.progress === undefined ? null : o.progress;
    const kpi = [
      ['今日工作次数', st.todayRuns === undefined ? '—' : st.todayRuns, '次'],
      ['今日完成', st.done === undefined ? '—' : st.done, '个'],
      ['任务成功率', st.successRate === null || st.successRate === undefined ? '—' : st.successRate + '%', ''],
      ['平均执行时间', st.avgMs ? fmtDur(st.avgMs) : '—', ''],
      ['最近一次工作', st.lastAt ? dt(st.lastAt).slice(5) : '—', ''],
      ['下次自动执行', o.nextAuto ? dt(o.nextAuto.at).slice(5) : '未配置', '']
    ];

    const cur = now
      ? '<div class="ow-cur"><div class="ow-cur-h"><b>当前任务</b>' +
        App.badge(o.stateLabel, o.tone === 'green' ? 'green' : 'blue') + '</div>' +
        '<div class="ow-cur-t">' + esc(now) + '</div>' +
        (pct === null ? '' : '<div class="ow-bar"><i style="width:' + pct + '%"></i></div>' +
          '<div class="ow-cur-m"><span>执行进度</span><b>' + pct + '%</b></div>') +
        (o.startedAt ? '<div class="ow-cur-m"><span>开始</span><b>' + dt(o.startedAt) + '</b></div>' : '') +
        '</div>'
      : '<div class="ow-cur idle"><div class="ow-cur-h"><b>当前任务</b>' + App.badge(o.stateLabel || '空闲待命', 'gray') + '</div>' +
        '<div class="ow-cur-t muted">' + (o.state === 'error' ? '上次执行异常，待处理：' + esc(o.reason || '')
          : (o.nextAuto ? '等待下一次定时任务：' + esc(o.nextAuto.text) : '当前没有正在执行的任务')) + '</div></div>';

    const timeline = arr(o.timeline).length
      ? '<div class="ow-tl">' + arr(o.timeline).map(function (x) {
        return '<div class="ow-tl-row"><span class="ow-tl-t">' + esc(String(x.at || '').slice(11, 16)) + '</span>' +
          '<i class="ow-tl-dot ' + esc(x.tone) + '"></i>' +
          '<div class="ow-tl-tx"><b>' + esc(x.title) + '</b><span class="' + esc(x.tone) + '">' + esc(x.status) + '</span></div></div>';
      }).join('') + '</div>'
      : '<div class="empty" style="padding:16px">今天还没有执行记录。配一条自动化，或到「AI 助手中心」手动跑一次。</div>';

    const errs = arr(o.errors).length
      ? arr(o.errors).map(function (e) {
        return '<div class="ow-err-row"><b>' + esc(e.title) + '</b><span>' + esc(e.reason) + '</span>' +
          '<em>' + dt(e.at) + '</em></div>';
      }).join('')
      : '<div class="ow-ok-row">✓ 最近没有异常</div>';

    return '<div class="ow-ov">' +
      '<div class="ow-ov-kpi">' + kpi.map(function (k) {
        return '<div class="ow-ov-k"><span>' + esc(k[0]) + '</span><b>' + esc(k[1]) + '</b><iz>' + esc(k[2]) + '</iz></div>';
      }).join('') + '</div>' +
      cur +
      '<div class="ow-ov-sec"><div class="ow-ov-h"><b>今日工作时间轴</b>' +
      '<span>共 ' + arr(o.timeline).length + ' 条真实记录</span></div>' + timeline + '</div>' +
      '<div class="ow-ov-sec"><div class="ow-ov-h"><b>最近异常</b>' +
      '<button class="btn xs" data-act="ac.tab" data-v="logs">查看运行日志 ›</button></div>' + errs + '</div>' +
      '<div class="ow-ov-sec"><div class="ow-ov-h"><b>这个员工在管什么</b>' +
      (arr(o.views).length ? '<button class="btn xs" data-act="ac.goto" data-v="' + esc(o.views[0]) + '">打开对应页面 ›</button>' : '') +
      '</div><div class="ow-resp">' +
      '<div><span>职责</span><b>' + esc(o.role || '—') + '</b></div>' +
      '<div><span>范围</span><b>' + esc(o.scope || '—') + '</b></div>' +
      '<div><span>Skill</span><b>' + (arr(o.skills).length ? esc(arr(o.skills).join('、')) : '未绑定') + '</b></div>' +
      '<div><span>工具</span><b>' + (o.toolCount || 0) + ' 个已绑定</b></div>' +
      '</div></div>' +
      '</div>';
  }

  /* ---- 总司令专属：团队管理面板 ---- */
  function chiefTeam(d) {
    const agents = arr(S.office && S.office.agents).filter(function (a) { return !a.isChief; });
    const k = (S.office && S.office.kpi) || {};
    const working = agents.filter(function (a) { return a.zone === 'desk'; });
    const badOnes = agents.filter(function (a) { return a.zone === 'error' || a.state === 'waiting'; });
    const idle = agents.filter(function (a) { return a.zone === 'lounge'; });
    const doneToday = agents.reduce(function (n, a) { return n + ((a.stats || {}).done || 0); }, 0);

    const member = function (a) {
      const st = a.stats || {};
      return '<div class="ct-row" data-act="ow.open" data-k="' + esc(a.key) + '">' +
        '<span class="ct-st ' + esc(a.tone) + '"></span>' +
        '<div class="ct-tx"><b>' + esc(a.look.title) + '</b><span>' + esc(a.role || '') + '</span></div>' +
        '<div class="ct-num"><b>' + (st.done || 0) + '</b><span>今日完成</span></div>' +
        '<span class="ow-st ' + esc(a.tone) + '">' + esc(a.stateLabel) + '</span></div>';
    };

    /* 正在协作：多个 Agent 同时在跑，按真实任务列出，不臆造依赖关系 */
    const collab = working.length
      ? '<div class="ct-collab">' + working.map(function (a) {
        return '<div class="ct-col"><b>' + esc(a.look.title) + '</b><span>' + esc(a.task || '') + '</span>' +
          (a.progress === null ? '' : '<div class="ow-bar"><i style="width:' + a.progress + '%"></i></div>') + '</div>';
      }).join('') + '</div>'
      : '<div class="empty" style="padding:14px">当前没有正在协作的任务。在「AI 助手中心」给某个助手下达任务后，这里会显示并行执行情况。</div>';

    /* 需要用户决策：真实异常与待审批 */
    const need = badOnes.length
      ? badOnes.map(function (a) {
        return '<div class="ow-err-row"><b>' + esc(a.look.title) + ' · ' + esc(a.stateLabel) + '</b>' +
          '<span>' + esc(a.reason || a.task || '') + '</span></div>';
      }).join('')
      : '<div class="ow-ok-row">✓ 没有需要你决策的事项</div>';

    return '<div class="ow-ov">' +
      '<div class="ow-ov-kpi">' +
      [['团队成员', agents.length, '个'], ['正在工作', working.length, '个'], ['空闲待命', idle.length, '个'],
        ['今日完成', doneToday, '个'], ['异常待处理', badOnes.length, '个'], ['节省工时', (k.savedHours || 0) + ' h', '']]
        .map(function (x) {
          return '<div class="ow-ov-k"><span>' + esc(x[0]) + '</span><b>' + esc(x[1]) + '</b><iz>' + esc(x[2]) + '</iz></div>';
        }).join('') + '</div>' +
      '<div class="ow-ov-sec"><div class="ow-ov-h"><b>团队成员</b><span>点击任一成员查看其详情</span></div>' +
      agents.map(member).join('') + '</div>' +
      '<div class="ow-ov-sec"><div class="ow-ov-h"><b>任务调度与协作</b>' +
      '<span>' + (working.length ? working.length + ' 个并行执行' : '暂无并行任务') + '</span></div>' + collab + '</div>' +
      '<div class="ow-ov-sec"><div class="ow-ov-h"><b>需要你决策</b>' +
      '<button class="btn xs" data-act="ac.tab" data-v="logs">运行日志 ›</button></div>' + need + '</div>' +
      '<div class="ow-ov-sec"><div class="ow-ov-h"><b>团队日报</b><span>基于今日真实执行记录</span></div>' +
      '<div class="ow-ov-kpi">' +
      [['今日分配', k.total || 0, ''], ['今日完成', k.doneToday || 0, ''], ['失败', badOnes.length, '']]
        .map(function (x) { return '<div class="ow-ov-k"><span>' + esc(x[0]) + '</span><b>' + esc(x[1]) + '</b></div>'; }).join('') +
      '</div></div>' +
      '</div>';
  }

  function fmtDur(ms) {
    if (!ms) return '—';
    if (ms < 60000) return Math.round(ms / 1000) + ' 秒';
    return Math.round(ms / 60000) + ' 分';
  }

  function tabAutomation(d) {
    const rows = arr(d.automations);
    const on = rows.filter(function (r) { return r.enabled; }).length;
    const timed = rows.filter(function (r) { return r.trigger === 'daily' || r.trigger === 'weekly'; }).length;
    const cond = rows.filter(function (r) { return r.trigger === 'condition'; }).length;
    const manual = rows.filter(function (r) { return r.trigger === 'manual'; }).length;
    return '<section class="am-card"><div class="am-card-h"><b>自动化规则（' + rows.length + ' 条 · ' + on + ' 条启用）</b>' +
      '<div class="am-h-actions"><button class="btn sm" data-act="ac.auto.template">从模板新建</button>' +
      '<button class="btn primary sm" data-act="ac.auto.new">＋ 新建自动化工作</button></div></div>' +
      '<div class="hint am-lead">定时 ' + timed + ' 条 · 条件触发 ' + cond + ' 条 · 仅人工 ' + manual + ' 条。' +
      '同一个 Agent 可以同时跑多条规则；点「配置」能改时间、范围、关联 Skill 与审批方式。</div>' +
      (rows.length ? rows.map(function (r) { return ruleCard(d, r); }).join('')
        : '<div class="empty">还没有自动化规则<div class="hint">例如：每天 09:30 巡检广告、每周一 10:00 复盘、ACoS 超阈值时检查。</div>' +
        '<button class="btn primary sm" data-act="ac.auto.template">从模板新建</button></div>') +
      '</section>' +
      '<div class="am-tip">执行时间和日报推送时间是两件事：巡检可以 09:30 跑，日报 18:00 汇总发送，不用为日报再建一份巡检。</div>';
  }

  /* 一条规则 = 一句人话 + 可核对的细节 + 可执行的操作 */
  function ruleCard(d, r) {
    return '<div class="rule">' +
      '<div class="rule-l">' +
      '<div class="rule-t"><b>' + esc(r.name) + '</b>' +
      '<span class="rule-when">' + esc(ruleWhen(d, r)) + '</span>' +
      App.badge(r.enabled ? '启用' : '暂停', r.enabled ? 'green' : 'gray') +
      (r.lastRunAt ? App.badge(r.lastResult || '已运行', r.resultTone) : App.badge('未运行', 'gray')) +
      '</div>' +
      '<div class="rule-p">' + esc(r.prompt) + '</div>' +
      '<div class="rule-meta">' +
      '<span>范围 <b>' + esc(r.scopeName || '—') + '</b>' + (r.scopeValue ? ' · ' + esc(r.scopeValue) : '') + '</span>' +
      '<span>关联 <b>' + esc(r.skillName || '按指令执行') + '</b></span>' +
      '<span>审批 <b>' + (r.approval === false ? '自动执行' : '写入前需确认') + '</b></span>' +
      '<span>写入汇报 <b>' + (r.writeToReport === false ? '否' : '是') + '</b></span>' +
      '<span>执行后推送 <b>' + esc(r.pushName || '不推送') + (r.pushChannel && r.pushChannel !== 'none' ? ' · ' + esc(r.pushOnName || '') : '') + '</b></span>' +
      (r.lastPushAt ? '<span>最近推送 <b>' + esc(dt(r.lastPushAt)) + '</b>' + (r.lastPushStatus === 'failed' ? '（失败）' : '') + '</span>' : '') +
      '<span>下次执行 <b>' + esc(nextText(r)) + '</b></span>' +
      (r.lastRunAt ? '<span>最近 <b>' + esc(dt(r.lastRunAt)) + '</b></span>' : '') +
      '</div></div>' +
      '<div class="rule-act">' +
      '<button class="btn xs primary" data-act="ac.auto.run" data-id="' + esc(r.id) + '">立即运行</button>' +
      '<button class="btn xs" data-act="ac.auto.toggle" data-id="' + esc(r.id) + '" data-on="' + (r.enabled ? '0' : '1') + '">' + (r.enabled ? '暂停' : '启用') + '</button>' +
      '<button class="btn xs" data-act="ac.auto.edit" data-id="' + esc(r.id) + '">配置</button>' +
      '<button class="btn xs" data-act="ac.auto.copy" data-id="' + esc(r.id) + '">复制</button>' +
      '<button class="btn xs danger" data-act="ac.auto.remove" data-id="' + esc(r.id) + '">删除</button>' +
      '</div></div>';
  }

  /* 下次执行：条件触发与人工触发没有固定时间，别拿「达到 xx 时」重复一遍上面的条件 */
  function nextText(r) {
    if (!r.enabled) return '已暂停';
    if (r.trigger === 'condition') return '条件满足时（需常驻调度器）';
    if (r.trigger === 'manual') return '人工触发';
    return r.nextRun || '—';
  }

  /* 何时执行：把 trigger/time/weekday/condition 拼成一句完整的话，而不是「每天定时 09:30」这种术语 */
  function ruleWhen(d, r) {
    if (r.trigger === 'condition') {
      const c = r.condition || {};
      const meta = arr(d.conditions).find(function (x) { return x.key === c.metric; }) || {};
      const unit = meta.unit || '';
      const val = (c.value === null || c.value === undefined || c.value === '') ? '阈值' : c.value + unit;
      return '当 ' + (meta.name || c.metric || '指标') + ' ' + (c.op || '>') + ' ' + val + ' 时自动执行';
    }
    if (r.trigger === 'weekly') return '每周' + (WEEK[Number(r.weekday) || 1] || '一') + ' ' + (r.time || '') + ' 自动执行';
    if (r.trigger === 'manual') return '仅人工触发（不自动跑）';
    return '每天 ' + (r.time || '') + ' 自动执行';
  }

  /* 自动化配置抽屉 */
  function drawAutomation(rule, isNew) {
    const d = S.data;
    const r = rule || {
      name: '', prompt: '', trigger: 'daily', time: '09:30', weekday: 1, scope: 'agent', scopeValue: '',
      skillId: '', condition: { metric: 'acoS', op: '>', value: '' }, writeToReport: true,
      pushChannel: 'none', pushTarget: '', pushOn: 'always',
      retry: 1, approval: true, enabled: true
    };
    S.draft = clone(r); S.draftId = isNew ? null : r.id;
    const skills = arr(d.skills).concat(arr(d.workflows)).map(function (s) {
      return '<option value="' + esc(s.id) + '"' + (r.skillId === s.id ? ' selected' : '') + '>' + esc(s.name) + '</option>';
    }).join('');
    const body =
      '<div class="am-form">' +
      '<div class="form-row"><label>任务名称</label><input class="input" id="amName" value="' + esc(r.name) + '" placeholder="每日广告巡检" /></div>' +
      '<div class="form-row"><label>执行方式</label><select class="input" id="amTrigger" data-field="amTrigger">' +
      arr(d.triggers).map(function (t) {
        return '<option value="' + t.key + '"' + (r.trigger === t.key ? ' selected' : '') + '>' + esc(t.name) + '</option>';
      }).join('') + '</select></div>' +
      '<div id="amTimeRow"><div class="form-row"><label>执行时间</label><input class="input" type="time" id="amTime" value="' + esc(r.time) + '" /></div>' +
      '<div class="form-row"><label>星期（每周定时用）</label><select class="input" id="amWeekday">' +
      [1, 2, 3, 4, 5, 6, 7].map(function (n) {
        return '<option value="' + n + '"' + (Number(r.weekday) === n ? ' selected' : '') + '>周' + WEEK[n] + '</option>';
      }).join('') + '</select></div></div>' +
      '<div id="amCondBox" style="display:' + (r.trigger === 'condition' ? 'block' : 'none') + '">' +
      '<div class="form-row"><label>条件指标</label><select class="input" id="amCondMetric">' +
      arr(d.conditions).map(function (c) {
        return '<option value="' + c.key + '"' + (r.condition && r.condition.metric === c.key ? ' selected' : '') + '>' + esc(c.name) + '</option>';
      }).join('') + '</select></div>' +
      '<div class="form-row"><label>阈值</label><div class="am-inline">' +
      '<select class="input" id="amCondOp">' + ['>', '>=', '<', '<='].map(function (o) {
        return '<option' + (r.condition && r.condition.op === o ? ' selected' : '') + '>' + o + '</option>';
      }).join('') + '</select>' +
      '<input class="input" id="amCondValue" type="number" value="' + esc(r.condition && r.condition.value !== null ? r.condition.value : '') + '" placeholder="25" /></div></div>' +
      '<div class="hint">阈值必须是数字；条件触发依赖服务端调度器，当前只能人工运行验证。</div></div>' +
      '<div class="form-row"><label>执行范围</label><select class="input" id="amScope">' +
      arr(d.scopes).map(function (s) {
        return '<option value="' + s.key + '"' + (r.scope === s.key ? ' selected' : '') + '>' + esc(s.name) + '</option>';
      }).join('') + '</select></div>' +
      '<div class="form-row"><label>范围说明（分组名或 ASIN）</label><input class="input" id="amScopeValue" value="' + esc(r.scopeValue) + '" placeholder="如：广告重点组 / B0XXXXXXX" /></div>' +
      '<div class="form-row"><label>关联 Skill / 流程（可选）</label><select class="input" id="amSkill"><option value="">不指定，按指令执行</option>' + skills + '</select></div>' +
      '<div class="form-row"><label>执行内容（Agent 会按这段指令真实执行）</label><textarea class="input" id="amPrompt" rows="3" placeholder="检查广告活动 ACoS 异常的搜索词，列出否词建议">' + esc(r.prompt) + '</textarea></div>' +
      '<div class="am-checks"><label class="ac-chk"><input type="checkbox" id="amWrite"' + (r.writeToReport ? ' checked' : '') + ' /> 完成后写入 Agent 今日工作汇报</label>' +
      '<label class="ac-chk"><input type="checkbox" id="amApproval"' + (r.approval !== false ? ' checked' : '') + ' /> 需要人工确认才执行写入/收费步骤</label></div>' +
      '<div class="form-row"><label>失败重试次数</label><input class="input" id="amRetry" type="number" min="0" max="5" value="' + esc(r.retry) + '" /></div>' +
      '<div class="am-sub">执行后推送到办公软件</div>' +
      '<div class="am-form-grid">' +
      '<div class="form-row"><label>推送渠道</label><select class="input" id="amPushChannel" data-field="amPushChannel">' +
      arr(d.channels).map(function (c) {
        const off = c.key !== 'none' && !c.connected;
        return '<option value="' + esc(c.key) + '"' + ((r.pushChannel || 'none') === c.key ? ' selected' : '') +
          (off ? ' disabled' : '') + '>' + esc(c.name) + (off ? '（未连接）' : '') + '</option>';
      }).join('') + '</select></div>' +
      '<div class="form-row"><label>推送时机</label><select class="input" id="amPushOn" data-field="amPushOn">' +
      arr(d.pushOn).map(function (o) {
        return '<option value="' + esc(o.key) + '"' + ((r.pushOn || 'always') === o.key ? ' selected' : '') + '>' + esc(o.name) + '</option>';
      }).join('') + '</select></div></div>' +
      '<div class="form-row"><label>接收对象（可选，留空按机器人绑定的群）</label><input class="input" id="amPushTarget" data-field="amPushTarget" value="' + esc(r.pushTarget || '') + '" placeholder="如：广告运营群 / 张三" /></div>' +
      '<div class="am-preview" id="amPushPreview">' + esc(pushText()) + '</div>' +
      '<div class="hint">只有「模型连接器配置 → 办公软件连接」里已验证的渠道可选；规则真实执行后，按上面的时机把执行结果推送到办公群。时区固定 Asia/Shanghai；规则真实落库，服务关闭期间不自动执行，可用「立即运行」验证。</div></div>';

    App.modal({
      title: (isNew ? '新建自动化工作 · ' : '配置自动化工作 · ') + d.agent.name,
      cls: 'drawer',
      body: body,
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="ac.auto.save" data-new="' + (isNew ? '1' : '0') + '">保存规则</button>'
    });
  }

  /* ---------------- Tab 4 消息与汇报 ---------------- */
  function tabReport(d) {
    const r = d.report;
    const cur = S.reportChannel || r.channel;
    const chs = arr(d.channels);
    const noConn = chs.filter(function (c) { return c.key !== 'none' && !c.connected; }).length;
    return '<section class="am-card"><div class="am-card-h"><b>向谁汇报</b>' +
      (noConn ? App.badge(noConn + ' 个渠道未连接', 'orange') : App.badge('渠道已就绪', 'green')) + '</div>' +
      '<div class="hint am-lead">这里只选「模型连接器配置」里已经连上的消息渠道，不再重复填 App ID / Secret。</div>' +
      '<div class="am-seg">' + chs.map(function (c) {
        const off = c.key !== 'none' && !c.connected;
        return '<button class="am-seg-btn' + (cur === c.key ? ' active' : '') + (off ? ' am-seg-off' : '') + '"' +
          ' data-act="ac.channel" data-v="' + esc(c.key) + '" title="' +
          esc(off ? ('尚未验证连接，点一下直接去配置 ' + c.name) : c.name) + '">' +
          esc(c.name) + (off ? ' <span class="am-seg-tag">未连接 · 去配置</span>' : '') + '</button>';
      }).join('') + '</div>' +

      '<div class="am-form-grid">' +
      '<div class="form-row"><label>接收对象</label><input class="input" id="amTarget" data-field="amReportText" value="' + esc(r.target) + '" placeholder="如：广告运营群 / 张三 / 运营部" /></div>' +
      '<div class="form-row"><label>对象类型</label><select class="input" id="amTargetType" data-field="amReportText">' +
      [['group', '群聊'], ['user', '个人'], ['dept', '部门']].map(function (t) {
        return '<option value="' + t[0] + '"' + (r.targetType === t[0] ? ' selected' : '') + '>' + t[1] + '</option>';
      }).join('') + '</select></div>' +
      '<div class="form-row"><label>汇报方式</label><select class="input" id="amFreq" data-field="amFreq">' +
      arr(d.reportFreq).map(function (f) {
        return '<option value="' + f.key + '"' + (r.freq === f.key ? ' selected' : '') + '>' + esc(f.name) + '</option>';
      }).join('') + '</select></div>' +
      '</div>' +
      /* 时间/日期区随汇报方式切换：daily=单点、multi=多点、weekly=多选星期、monthly=几号、其余=无需时间 */
      '<div id="amSchedBox">' + schedFields(r) + '</div>' +

      '<div class="am-sub">汇报内容（' + arr(d.contents).filter(function (c) { return r.contents[c.key]; }).length + ' 类）</div>' +
      '<div class="am-checks">' + arr(d.contents).map(function (c) {
        return '<label class="ac-chk"><input type="checkbox" id="amC_' + c.key + '" data-field="amReportText"' + (r.contents[c.key] ? ' checked' : '') + ' /> ' + esc(c.label) + '</label>';
      }).join('') + '</div>' +
      '<div class="am-checks am-checks-gap">' +
      '<label class="ac-chk"><input type="checkbox" id="amInstant"' + (r.instantAlert ? ' checked' : '') + ' data-field="amReportText" /> 发现重大异常时立即推送</label>' +
      '<label class="ac-chk"><input type="checkbox" id="amSync"' + (r.syncChief ? ' checked' : '') + ' data-field="amReportText" /> 同时同步给 AI 总司令</label>' +
      '</div>' +

      '<div class="am-sub">当前配置预览</div>' +
      '<div class="am-preview" id="amPreview">' + esc(reportText()) + '</div>' +
      '<div class="am-hint-line">服务常驻时按上面时间自动推送真实日报；关闭服务期间不会发送，也不会补发。</div>' +
      '<div class="am-actions"><button class="btn primary" data-act="ac.report.save">保存汇报配置</button>' +
      '<button class="btn" data-act="ac.report.send">立即发送真实日报</button>' +
      '<button class="btn" data-act="ac.report.asinTest">验证 ASIN 变动推送</button>' +
      '<span class="hint">' + (r.lastSentAt ? '上次发送 ' + esc(dt(r.lastSentAt)) + (r.lastStatus === 'failed' ? '（失败）' : '') : '尚未发送过') + '</span></div>' +
      '</section>' +

      '<section class="am-card am-channel-state"><div class="am-card-h"><b>渠道推送</b>' +
      '<span class="hint">状态与「模型连接器配置 → 办公软件连接」实时一致</span></div>' +
      chs.filter(function (c) { return c.key !== 'none'; }).map(function (c) {
        const push = c.lastPush
          ? ('最近推送 ' + esc(dt(c.lastPush.at)) + ' · ' + (c.lastPush.ok ? '平台已接受' : ('失败：' + esc(c.lastPush.error || '未知'))))
          : esc(c.note || '尚无推送记录');
        return '<div class="am-line"><div><b>' + esc(c.name) + ' · ' + esc(c.mode || '未配置') + '</b>' +
          '<div class="hint">' + (c.target ? '接收对象 ' + esc(c.target) + ' · ' : '') + push + '</div></div>' +
          '<div class="am-line-actions">' + App.badge(c.connected ? '已连接' : '未连接', c.connected ? 'green' : 'orange') +
          '<button class="btn xs" data-act="ac.channel.config" data-v="' + esc(c.key) + '">' + (c.connected ? '修改配置' : '去配置') + '</button>' +
          (c.connected ? '<button class="btn xs" data-act="ac.channel.test" data-v="' + esc(c.key) + '">发送测试</button>' : '') +
          '</div></div>';
      }).join('') + '</section>';
  }

  /* 按当前频率渲染时间/日期控件。r 为默认配置；若 S.sched 已编辑则用编辑态。 */
  function schedState(r) {
    if (!S.sched || S.sched._agent !== S.agent) {
      S.sched = {
        _agent: S.agent, freq: r.freq, time: r.time,
        times: arr(r.times).length ? arr(r.times).slice() : [r.time],
        weekdays: arr(r.weekdays).length ? arr(r.weekdays).slice() : [r.weekday],
        weekday: r.weekday, monthday: r.monthday || 1
      };
    }
    return S.sched;
  }
  function schedFields(r) {
    const st = schedState(r);
    const f = st.freq;
    let h = '';
    if (f === 'daily') {
      h += '<div class="form-row"><label>汇报时间</label><input class="input" type="time" id="amRTime" data-field="amRTime" value="' + esc(st.time) + '" /></div>';
    } else if (f === 'multi') {
      h += '<div class="am-sub am-sub-inline">一天推送 ' + st.times.length + ' 次（可增删时间点）</div>' +
        '<div class="am-times" id="amTimes">' + st.times.map(function (t, i) {
          return '<div class="am-time-row"><input class="input" type="time" data-field="amTimeItem" data-i="' + i + '" value="' + esc(t) + '" />' +
            '<button class="btn xs" data-act="ac.time.remove" data-i="' + i + '">删除</button></div>';
        }).join('') + '</div>' +
        '<button class="btn xs" data-act="ac.time.add">＋ 增加一个时间点</button>';
    } else if (f === 'weekly') {
      h += '<div class="am-sub am-sub-inline">每周哪几天（可多选）</div>' +
        '<div class="am-checks am-weekdays">' + [1, 2, 3, 4, 5, 6, 7].map(function (n) {
          return '<label class="ac-chk"><input type="checkbox" data-field="amWD" data-v="' + n + '"' +
            (st.weekdays.indexOf(n) >= 0 ? ' checked' : '') + ' /> 周' + WEEK[n] + '</label>';
        }).join('') + '</div>' +
        '<div class="form-row"><label>汇报时间</label><input class="input" type="time" id="amRTime" data-field="amRTime" value="' + esc(st.time) + '" /></div>';
    } else if (f === 'monthly') {
      h += '<div class="am-form-grid">' +
        '<div class="form-row"><label>每月第几天</label><select class="input" id="amMonthday" data-field="amMonthday">' +
        Array.from({ length: 31 }, function (_, i) { return i + 1; }).map(function (n) {
          return '<option value="' + n + '"' + (Number(st.monthday) === n ? ' selected' : '') + '>' + n + ' 日</option>';
        }).join('') + '</select></div>' +
        '<div class="form-row"><label>汇报时间</label><input class="input" type="time" id="amRTime" data-field="amRTime" value="' + esc(st.time) + '" /></div>' +
        '</div>';
    } else {
      h += '<div class="hint">' + (f === 'onChange'
        ? '按「ASIN 变动时」推送：巡检发现新的真实异常时立即推送，不用设定时间。'
        : '按「任务完成后」推送：每次自动化任务执行完立即推送，不用设定时间。') + '</div>';
    }
    return h;
  }
  function refreshSched() { const el = document.getElementById('amSchedBox'); if (el && S.data) el.innerHTML = schedFields(S.data.report); }

  function reportText() {
    const d = S.data;
    const channel = S.reportChannel || d.report.channel;
    const ch = arr(d.channels).find(function (c) { return c.key === channel; });
    const target = val('amTarget') || d.report.target;
    const st = schedState(d.report);
    const freq = st.freq;
    const count = arr(d.contents).filter(function (c) { return chk('amC_' + c.key) || (!document.getElementById('amC_' + c.key) && d.report.contents[c.key]); }).length;
    const time = st.time || d.report.time;
    let freqText;
    if (freq === 'onComplete') freqText = '任务完成后立即';
    else if (freq === 'onChange') freqText = 'ASIN 发生变动时立即';
    else if (freq === 'multi') freqText = '每日 ' + arr(st.times).join('、') + '（一天 ' + arr(st.times).length + ' 次）';
    else if (freq === 'monthly') freqText = '每月 ' + (Number(st.monthday) || 1) + ' 日 ' + time;
    else if (freq === 'weekly') freqText = '每周' + arr(st.weekdays).map(function (n) { return WEEK[n]; }).join('、') + ' ' + time;
    else freqText = '每日 ' + time;
    if (!ch || channel === 'none') return d.agent.name + ' 当前不向外部推送，汇报只保存在工作台内（包含 ' + count + ' 类内容，' + freqText + '生成）。';
    if (!ch.connected) return d.agent.name + ' 计划在 ' + freqText + ' 向' + ch.name + '推送，但该渠道尚未在「模型连接器配置」中验证连接，保存后不会真实发送。';
    return d.agent.name + ' 将于 ' + freqText + ' 通过' + ch.name + '向' + (target ? '「' + target + '」' : '（尚未指定接收对象）') + '发送工作汇报，包含 ' + count + ' 类内容。' +
      (chk('amInstant') ? '发现异常时立即推送。' : '');
  }
  function refreshReportText() { const el = document.getElementById('amPreview'); if (el) el.textContent = reportText(); }

  /* 自动化推送配置预览（草稿阶段也要读到草稿值，而不是页面上的下拉） */
  function pushText() {
    const ch = (S.draft && S.draft.pushChannel) || 'none';
    const on = (S.draft && S.draft.pushOn) || 'always';
    const target = (S.draft && S.draft.pushTarget) || '';
    const d = S.data || {};
    const chName = (arr(d.channels).find(function (x) { return x.key === ch; }) || {}).name || '不推送';
    const onName = (arr(d.pushOn).find(function (x) { return x.key === on; }) || {}).name || '每次执行后都推送';
    if (ch === 'none') return '当前不推送：规则执行结果只写入工作台运行日志，不发送到办公软件。';
    return '每次执行后，按「' + onName + '」把真实执行结果推送到' + chName + (target ? '「' + target + '」' : '（机器人绑定的群）') + '。';
  }
  function refreshPushText() { const el = document.getElementById('amPushPreview'); if (el) el.textContent = pushText(); }

  /* ---------------- Tab 5 记忆与知识 ---------------- */
  function tabMemory(d) {
    const m = d.memory;
    return '<section class="am-card"><div class="am-card-h"><b>记忆与知识（' + m.total + ' 条' + (m.pending ? ' · ' + m.pending + ' 待确认' : '') + '）</b>' +
      '<div class="am-h-actions"><button class="btn sm" data-act="nav-view" data-view="data">知识库（' + m.kbDocs + ' 篇）›</button>' +
      '<button class="btn primary sm" data-act="ac.mem.new">＋ 添加记忆</button></div></div>' +
      '<div class="hint am-lead">' + esc(m.rule) + '</div>' +
      arr(m.groups).map(function (g) {
        return '<div class="am-mem-group"><div class="am-mem-h"><b>' + esc(g.name) + '</b>' +
          '<span class="hint">' + esc(g.desc) + ' · ' + esc(g.rule) + '</span>' +
          (g.rows.length ? App.badge(g.rows.length + ' 条', 'gray') : '') + '</div>' +
          (g.rows.length ? g.rows.map(function (r) {
            return '<div class="am-mem-row"><div class="am-mem-body"><b>' + esc(r.title) + '</b>' +
              (r.confirmed ? '' : App.badge('待确认', 'orange')) +
              '<div class="hint">' + esc(r.content) + '</div>' +
              '<div class="hint am-note">来源 ' + esc(r.source) + ' · ' + esc(dt(r.updatedAt)) + '</div></div>' +
              '<div class="am-row-actions">' +
              (r.confirmed ? '' : '<button class="btn xs primary" data-act="ac.mem.confirm" data-id="' + esc(r.id) + '" data-v="1">确认生效</button>') +
              '<button class="btn xs" data-act="ac.mem.confirm" data-id="' + esc(r.id) + '" data-off="1">停用</button>' +
              '<button class="btn xs danger" data-act="ac.mem.remove" data-id="' + esc(r.id) + '">删除</button></div></div>';
          }).join('') : '<div class="am-mem-empty">暂无' + esc(g.name) + '</div>') + '</div>';
      }).join('') + '</section>';
  }

  /* ---------------- Tab 6 运行日志 ---------------- */
  function tabLogs(d) {
    const st = d.stats;
    return '<div class="ops-cards am-cards">' +
      '<div class="ops-card tone-purple"><div class="ops-card-t">今日执行</div><div class="ops-card-v">' + st.today + '</div></div>' +
      '<div class="ops-card tone-green"><div class="ops-card-t">成功</div><div class="ops-card-v">' + st.done + '</div></div>' +
      '<div class="ops-card tone-red"><div class="ops-card-t">失败 / 部分</div><div class="ops-card-v">' + st.failed + '</div></div>' +
      '<div class="ops-card tone-orange"><div class="ops-card-t">等待确认</div><div class="ops-card-v">' + st.waiting + '</div></div></div>' +
      '<section class="am-card"><div class="am-card-h"><b>运行日志（' + d.logs.length + '）</b>' +
      '<span class="hint">只显示当前 Agent；全公司汇总见「AI 工作日志」</span></div>' +
      (d.logs.length ? '<div class="am-table-wrap"><table class="am-table"><thead><tr>' +
        '<th>时间</th><th>任务</th><th>触发来源</th><th>结果</th><th>推送</th><th></th></tr></thead><tbody>' +
        d.logs.map(function (r) {
          return '<tr><td>' + esc(dt(r.at)) + '</td>' +
            '<td><b>' + esc(r.title) + '</b>' + (r.detail.totalSteps ? '<div class="hint am-note">步骤 ' + r.detail.doneSteps + '/' + r.detail.totalSteps + '</div>' : '') + '</td>' +
            '<td>' + esc(r.trigger) + '<div class="hint am-note">' + esc(r.triggerSrc) + '</div></td>' +
            '<td>' + App.badge(r.result, r.tone) + '</td>' +
            '<td>' + App.badge(r.push.status, r.push.tone) + '</td>' +
            '<td><button class="btn xs" data-act="ac.log.view" data-id="' + esc(r.id) + '">详情</button></td></tr>';
        }).join('') + '</tbody></table></div>'
        : '<div class="empty">还没有执行记录<div class="hint">运行自动化规则或向这个 Agent 发任务后，真实步骤会出现在这里。</div></div>') + '</section>';
  }

  /* 日志详情 */
  function logDetail(id) {
    const r = arr(S.data && S.data.logs).find(function (x) { return x.id === id; });
    if (!r) return App.toast('日志已更新，请刷新后重试', 'error');
    const d = r.detail;
    const stepHtml = arr(d.steps).length ? arr(d.steps).map(function (s) {
      return '<div class="am-step"><div class="am-step-h"><b>' + (s.index + 1) + '. ' + esc(s.label) + '</b>' +
        App.badge(s.status, s.status === 'done' ? 'green' : (s.status === 'failed' ? 'red' : (s.status === 'awaiting_approval' ? 'orange' : 'gray'))) + '</div>' +
        '<div class="hint">' + esc(s.summary || s.error || '—') + '</div>' +
        '<div class="hint am-note">工具 ' + esc(s.tool || '—') + ' · ' + (s.durationMs || 0) + 'ms</div></div>';
    }).join('') : '<div class="hint">该记录没有步骤明细。</div>';
    const body =
      '<dl class="kv"><dt>时间</dt><dd>' + esc(dt(r.at)) + '</dd><dt>任务</dt><dd>' + esc(r.title) + '</dd>' +
      '<dt>触发</dt><dd>' + esc(r.trigger) + ' · ' + esc(r.triggerSrc) + '</dd>' +
      '<dt>结果</dt><dd>' + App.badge(r.result, r.tone) + '</dd>' +
      '<dt>输入</dt><dd>' + esc(d.input || '—') + '</dd>' +
      '<dt>调用能力</dt><dd>' + (d.tools.length ? esc(d.tools.join('、')) : '—') + '</dd>' +
      '<dt>输出摘要</dt><dd>' + esc(d.output || '—') + '</dd>' +
      '<dt>成果文件</dt><dd>' + (d.artifacts.length ? d.artifacts.map(function (a) { return esc(a.title || a.id); }).join('、') : '无') + '</dd>' +
      '<dt>消息推送</dt><dd>' + esc(r.push.status) + (r.push.error ? '（' + esc(r.push.error) + '）' : '') + '</dd></dl>' +
      (d.failure || d.approval ? '<div class="am-stop-card"><b>卡点</b>' +
        (d.failure ? '<div class="hint">失败原因：' + esc(d.failure) + '</div>' : '') +
        (d.approval ? '<div class="hint">等待确认：' + esc(d.approval.label) + '（' + esc(d.approval.reason) + '）</div>' : '') +
        (d.retryable.length ? '<div class="hint">可重试步骤：' + d.retryable.map(function (i) { return '第 ' + (i + 1) + ' 步'; }).join('、') + '</div>' : '') +
        '</div>' : '') +
      '<div class="sec-title">执行步骤</div>' + stepHtml +
      (d.honestNote ? '<div class="hint am-note">' + esc(d.honestNote) + '</div>' : '');
    App.modal({ title: '运行详情 · ' + r.title, cls: 'wide', body: body,
      footer: '<button class="btn" data-act="modal-close">关闭</button>' });
  }

  /* ---------------- 绑定 / 依赖 ---------------- */
  async function patchBinding(patch, okMsg) {
    const r = await App.call('agentHub.binding.save', Object.assign({ agentKey: S.agent }, patch));
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    if (r.missing && r.missing.length) {
      App.toast('已保存，但 ' + r.missing.length + ' 个 Skill 仍缺少依赖', 'error');
    } else {
      App.toast(okMsg || r.note || '已保存', 'ok');
    }
    await reload();
  }

  /* ---------------- 动作 ---------------- */
  A['ac.tab'] = function (ds) { S.tab = ds.v; App.render(); };
  A['ac.select'] = function (ds) {
    if (ds.id === S.agent) return;
    S.agent = ds.id; S.tab = 'overview'; S.showAllTools = false; S.data = null; App.render();
    load(ds.id);
  };
  A['ac.refresh'] = function () { S.loading = false; load(S.agent); App.toast('已重新读取真实配置', 'ok'); };

  /* ---- 右侧对话框：走真实 Agent 任务链路 ---- */
  async function ask(toolText) {
    const q = String(toolText || '').trim();
    if (!q) return App.toast('请先输入指令', 'error');
    const key = S.agent;
    const d = S.data;
    if (!d) return;
    S.chat = S.chat || {};
    S.chat[key] = arr(S.chat[key]);
    S.chat[key].push({ role: 'user', text: q });
    S.chatDraft = '';
    S.chatBusy = key;
    App.render();
    const push = function (m) { S.chat[key].push(m); };
    try {
      /* 1) 真实创建任务（带该 Agent 的 agentId，任务会归属到它名下） */
      const a = d.agent || {};
      const created = await App.call('agent.task.create', {
        question: q, agentId: a.agentId || undefined, _actor: '运营'
      });
      if (!created || !created.ok) {
        push({ role: 'err', text: (created && created.error) || '任务创建失败' });
        S.chatBusy = ''; return App.render();
      }
      const task = created.task;
      push({ role: 'ai', text: '已接到指令：' + (task.title || q) + '。正在按步骤执行，共 ' +
        arr(task.steps).length + ' 步。' });
      S.chatBusy = ''; App.render();
      /* 2) 逐步推进真实执行（每步都是后端真实动作） */
      for (let i = 0; i < arr(task.steps).length; i++) {
        const r = await App.call('agent.task.step', { taskId: task.id, index: i });
        if (!r || !r.ok) { push({ role: 'err', text: (r && r.error) || '第 ' + (i + 1) + ' 步执行失败' }); break; }
        if (r.awaitingApproval) {
          push({ role: 'err', text: '第 ' + (i + 1) + ' 步需要你确认：' + (r.task.approval && r.task.approval.reason || '') });
          break;
        }
        const st = arr(r.task.steps)[i] || {};
        push({ role: 'ai', text: '第 ' + (i + 1) + '/' + arr(task.steps).length + ' 步 · ' +
          (st.label || '') + (st.status === 'done' ? ' ✓' : (st.status === 'failed' ? ' ✕ ' + (st.summary || '') : ' …')) });
        if (st.status === 'failed') break;
        if (i % 2 === 1) { App.render(); await new Promise(function (x) { setTimeout(x, 60); }); }
      }
      /* 3) 汇报最终结果（用后端任务真实状态） */
      const fin = await App.call('agent.task.get', { id: task.id });
      const t2 = fin && fin.task;
      if (t2) {
        if (t2.status === 'done') push({ role: 'ai', text: '完成。' + (t2.answer ? String(t2.answer).slice(0, 400) : '结果已写入运行记录。') });
        else if (t2.status === 'failed') push({ role: 'err', text: '执行失败：' + (t2.answer || '见运行日志') });
        else if (t2.status === 'awaiting_approval') push({ role: 'err', text: '等你确认后才能继续（有消耗或写入型步骤）。' });
        else push({ role: 'ai', text: '任务状态：' + t2.status });
      }
    } catch (e) {
      push({ role: 'err', text: '执行异常：' + e.message });
    }
    S.chatBusy = '';
    App.render();
    refreshOffice();
  }

  A['ow.ask'] = function (ds) { return ask(ds.t); };
  A['ow.send'] = function () {
    const el = document.getElementById('owChatIn');
    return ask((el && el.value) || S.chatDraft || '');
  };
  A['ow.draft'] = function (ds, el) { S.chatDraft = (el && el.value) || ''; };

  /* ---- 办公室场景动作 ---- */
  /* 点羊 / 点工位 / 点休息区 / 点异常区 → 右侧打开该员工详情，不跳页面 */
  /* 点空闲的羊：先说句话（轻互动），连点两次再进详情。
     这样"点着玩"和"看详情"不会互相干扰 —— 直接跳详情会让人觉得
     "我只是想逗它一下，怎么把页面切走了"。 */
  const SAY = {
    idle: ['我在待命，有事随时派给我', '这会儿没活，正好溜达一圈', '刚忙完，歇一会儿', '要不要给我派个任务？'],
    walk: ['出来活动活动筋骨', '正要去茶水间接杯咖啡', '别看我，我在摸鱼'],
    done: ['今天已经干了不少活', '效率还行吧']
  };
  A['ow.wander'] = function (ds) {
    const key = ds.k;
    if (!key) return;
    const el = document.querySelector('[data-say="' + key + '"]');
    if (!el) { return A['ow.open'](ds); }
    const now = Date.now();
    const last = S._wanderTap && S._wanderTap[key];
    /* 500ms 内连点两下 = 想看详情 */
    if (last && now - last < 500) { S._wanderTap[key] = 0; return A['ow.open'](ds); }
    S._wanderTap = S._wanderTap || {};
    S._wanderTap[key] = now;
    const a = ((S.data && S.data.agents) || []).find(function (x) { return x.key === key; }) || {};
    const pool = SAY[a.zone === 'walk' ? 'walk' : ((a.stats && a.stats.done) ? 'done' : 'idle')] || SAY.idle;
    el.textContent = pool[Math.floor(Math.random() * pool.length)];
    el.classList.add('on');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove('on'); }, 2400);
    /* 轻轻跳一下，给个反馈 */
    const host = el.parentNode;
    if (host) {
      host.classList.remove('hop');
      void host.offsetWidth;
      host.classList.add('hop');
      setTimeout(function () { host.classList.remove('hop'); }, 620);
    }
  };

  A['ow.open'] = function (ds) {
    const key = ds.k || ds.id;
    if (!key) return;
    S.agentOpen = true;
    if (key === S.agent && S.data) { App.render(); return; }
    S.agent = key; S.tab = 'overview'; S.showAllTools = false; S.data = null;
    App.render();
    load(key);
  };
  A['ow.close'] = function () {
    S.agentOpen = false;
    App.render();
    /* 关掉详情后补一次真实状态，避免场景停在打开时的快照 */
    refreshOffice();
  };
  /* 详情面板开合：默认收起让场景铺满，点开才展开 */
  A['ow.panel'] = function () { S.panelOpen = !S.panelOpen; App.render(); };
  A['ow.view'] = function (ds) {
    S.view = ds.v === 'list' ? 'list' : 'office';
    App.render();
  };
  /* KPI 卡片筛选：只高亮并过滤场景里的员工，不改变真实状态 */
  A['ow.filter'] = function (ds) {
    const v = ds.v || '';
    S.filter = S.filter === v ? '' : v;
    App.render();
  };
  A['ow.search'] = function (ds, el) {
    S.search = (el && el.value) || '';
    App.render();
  };
  /* Tab 内的小跳转（如「打开对应页面」） */
  A['ac.goto'] = function (ds) {
    if (ds.v && w.App && App.navigateView) App.navigateView(ds.v);
  };

  /* 测试这个 Agent 实际使用的模型（用户点按钮才发请求） */
  A['ac.model.test'] = async function () {
    const m = (S.data && S.data.model) || {};
    App.toast('正在向 ' + (m.name || '模型') + ' 发送最小测试请求…');
    const r = await App.call('agentHub.model.test', { agentKey: S.agent });
    if (!r || !r.ok) return App.toast((r && (r.message || r.error)) || '测试失败', 'error');
    App.toast(r.message || '测试通过', 'ok');
    S.loading = false;
    return load(S.agent);
  };

  A['ac.check'] = async function () {
    App.toast('正在校验依赖（不执行 Skill，不产生费用）…');
    const r = await App.call('agentHub.deps.check', { agentKey: S.agent });
    if (!r || !r.ok) return App.toast((r && r.error) || '校验失败', 'error');
    App.modal({ title: '依赖检查 · ' + S.data.agent.name, cls: 'wide',
      body: '<div class="notice">' + esc(r.note) + '</div>' +
        arr(r.rows).map(function (x) {
          return '<div class="am-line"><div><b>' + esc(x.name) + '</b><div class="hint">' + esc(x.note || '') + '</div></div>' +
            App.badge(x.status, x.tone) + '</div>';
        }).join('') +
        '<div class="hint">共 ' + r.summary.total + ' 个，缺少依赖 ' + r.summary.bad + ' 个。</div>',
      footer: '<button class="btn" data-act="modal-close">关闭</button>' });
  };

  A['ac.tools.more'] = function () { S.showAllTools = !S.showAllTools; App.render(); };

  A['ac.skill.add'] = function () {
    const cat = arr(S.data.catalog);
    const groups = {};
    cat.forEach(function (x) {
      const k = x.type === 'workflow' ? '工作流' : (x.group ? groupName(x.group) : '其他 Skill');
      (groups[k] = groups[k] || []).push(x);
    });
    const body = '<div class="notice">只列出真实可执行、且当前未绑定的能力。绑定后若依赖工具未授权，会立即标红「缺少依赖」。</div>' +
      '<div class="am-pick">' + Object.keys(groups).map(function (k) {
        return '<div class="am-pick-group"><div class="am-pick-h">' + esc(k) + '</div>' +
          groups[k].map(function (x) {
            return '<div class="am-pick-row"><div><b>' + esc(x.name) + '</b>' + (x.requiresModel ? App.badge('需模型', 'orange') : '') +
              '<div class="hint">' + esc(x.description) + '</div></div>' +
              '<button class="btn xs primary" data-act="ac.skill.bind" data-id="' + esc(x.id) + '">添加</button></div>';
          }).join('') + '</div>';
      }).join('') + '</div>';
    App.modal({ title: '从 AI 应用中心添加 Skill', cls: 'drawer', body: body,
      footer: '<button class="btn" data-act="modal-close">关闭</button>' });
  };

  A['ac.skill.bind'] = async function (ds) {
    const ids = arr(S.data.skills).map(function (x) { return x.id; });
    if (ids.indexOf(ds.id) < 0) ids.push(ds.id);
    App.closeModal();
    await patchBinding({ skills: ids }, '已添加 Skill');
  };
  A['ac.skill.unbind'] = async function (ds) {
    const ids = arr(S.data.skills).map(function (x) { return x.id; }).filter(function (id) { return id !== ds.id; });
    await patchBinding({ skills: ids }, '已移除 Skill');
  };
  A['ac.wf.bind'] = async function (ds) {
    const ids = arr(S.data.workflows).map(function (x) { return x.id; });
    if (ids.indexOf(ds.id) < 0) ids.push(ds.id);
    await patchBinding({ workflows: ids }, '已绑定工作流');
  };
  A['ac.wf.unbind'] = async function (ds) {
    const ids = arr(S.data.workflows).map(function (x) { return x.id; }).filter(function (id) { return id !== ds.id; });
    await patchBinding({ workflows: ids }, '已解除工作流');
  };

  A['ac.tool.toggle'] = async function (ds, el) {
    const on = el && el.checked !== undefined ? el.checked : ds.on !== '0';
    const ids = arr(S.data.tools).filter(function (t) { return t.authorized; }).map(function (t) { return t.id; });
    const idx = ids.indexOf(ds.id);
    if (on && idx < 0) ids.push(ds.id);
    if (!on && idx >= 0) ids.splice(idx, 1);
    await patchBinding({ tools: ids }, on ? '已授权工具' : '已取消授权');
  };

  /* 自动化 */
  A['ac.auto.new'] = function () { drawAutomation(null, true); };
  A['ac.auto.template'] = function () {
    const d = S.data;
    const tpl = [
      { name: '每日广告巡检', prompt: '检查今天的广告 ACoS 与搜索词，列出异常与否词建议', trigger: 'daily', time: '09:30' },
      { name: '每周广告复盘', prompt: '汇总本周广告表现与上周对比，给出下周调整建议', trigger: 'weekly', time: '10:00', weekday: 1 },
      { name: 'ACoS 异常检查', prompt: '检查 ACoS 超过阈值的广告活动，定位浪费投放', trigger: 'condition', condition: { metric: 'acoS', op: '>', value: 25 } },
      { name: 'Listing 每日巡检', prompt: '巡检我负责的 ASIN 的 Listing 异常并生成待办', trigger: 'daily', time: '09:00' },
      { name: '竞品价格巡检', prompt: '检查监控组内竞品价格与促销变化，生成影响分析', trigger: 'daily', time: '10:00' },
      { name: '每周竞品复盘', prompt: '汇总本周竞品动作与竞争影响，给出应对建议', trigger: 'weekly', time: '11:00', weekday: 1 }
    ];
    App.modal({ title: '从模板新建 · ' + d.agent.name,
      body: '<div class="notice">模板只填好触发方式与执行内容，保存前可以逐项修改。</div>' +
        tpl.map(function (t, i) {
          const when = t.trigger === 'daily' ? '每天 ' + t.time : (t.trigger === 'weekly' ? '每周' + WEEK[t.weekday || 1] + ' ' + t.time : '达到阈值时');
          return '<div class="am-line"><div><b>' + esc(t.name) + '</b><div class="hint">' + esc(when) + ' · ' + esc(t.prompt) + '</div></div>' +
            '<button class="btn xs primary" data-act="ac.auto.tplpick" data-i="' + i + '">用这个模板</button></div>';
        }).join(''),
      footer: '<button class="btn" data-act="modal-close">取消</button>' });
    S.tpl = tpl;
  };
  A['ac.auto.tplpick'] = function (ds) {
    const t = arr(S.tpl)[Number(ds.i)];
    if (!t) return;
    App.closeModal();
    drawAutomation(Object.assign({ scope: 'agent', writeToReport: true, retry: 1, approval: true, enabled: true }, t), true);
  };
  A['ac.auto.edit'] = function (ds) {
    const r = arr(S.data.automations).find(function (x) { return x.id === ds.id; });
    if (r) drawAutomation(r, false);
  };
  A['ac.auto.save'] = async function (ds) {
    const trigger = val('amTrigger');
    const payload = {
      id: S.draftId || undefined,
      agentKey: S.agent,
      name: val('amName'), prompt: val('amPrompt'), trigger: trigger,
      time: val('amTime'), weekday: Number(val('amWeekday')) || 1,
      scope: val('amScope'), scopeValue: val('amScopeValue'), skillId: val('amSkill'),
      condition: { metric: val('amCondMetric'), op: val('amCondOp'), value: val('amCondValue') },
      writeToReport: chk('amWrite'), approval: chk('amApproval'), retry: Number(val('amRetry')) || 0,
      pushChannel: val('amPushChannel'), pushTarget: val('amPushTarget'), pushOn: val('amPushOn'),
      enabled: true
    };
    const r = await App.call('agentHub.automation.save', payload);
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.closeModal();
    App.toast('规则已保存：' + (r.automation.nextRun || ''), 'ok');
    S.tab = 'automation';
    await reload();
  };
  A['ac.auto.toggle'] = async function (ds) {
    const r = await App.call('agentHub.automation.toggle', { id: ds.id, enabled: ds.on === '1' });
    if (!r || !r.ok) return App.toast((r && r.error) || '操作失败', 'error');
    await reload();
  };
  A['ac.auto.remove'] = function (ds) {
    const r = arr(S.data.automations).find(function (x) { return x.id === ds.id; });
    if (!r) return;
    App.modal({ title: '删除自动化规则', body: '<div class="notice">将删除「' + esc(r.name) + '」。已产生的运行日志不会删除。</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="ac.auto.remove2" data-id="' + esc(ds.id) + '">确认删除</button>' });
  };
  A['ac.auto.remove2'] = async function (ds) {
    const r = await App.call('agentHub.automation.remove', { id: ds.id });
    if (!r || !r.ok) return App.toast((r && r.error) || '删除失败', 'error');
    App.closeModal(); App.toast('已删除', 'ok'); await reload();
  };
  A['ac.auto.copy'] = async function (ds) {
    const r = await App.call('agentHub.automation.duplicate', { id: ds.id });
    if (!r || !r.ok) return App.toast((r && r.error) || '复制失败', 'error');
    App.toast('已复制（副本默认暂停）', 'ok'); await reload();
  };
  A['ac.auto.run'] = async function (ds) {
    const r0 = arr(S.data.automations).find(function (x) { return x.id === ds.id; });
    App.toast('正在真实执行' + (r0 ? '「' + r0.name + '」' : '') + '…');
    const r = await App.call('agentHub.automation.run', { id: ds.id });
    if (!r || !r.ok) return App.toast((r && r.error) || '执行失败', 'error');
    App.toast(r.note || '执行完成', r.pausedForApproval ? 'error' : 'ok');
    S.tab = 'logs';
    await reload();
  };

  /* 汇报 */
  A['ac.channel'] = function (ds) {
    const c = arr(S.data.channels).find(function (x) { return x.key === ds.v; });
    if (!c) return;
    /* 未连接不再「点了没反应」：直接打开该平台的连接抽屉，填完回来就能选 */
    if (!c.connected && c.key !== 'none') {
      App.toast(c.name + ' 还没连上，先填 Webhook 验证一下', 'error');
      return openOffice(c.key);
    }
    S.reportChannel = ds.v;
    S.data.report.channel = ds.v;
    App.render();
  };
  function openOffice(key) {
    if (w.OfficeConnect && w.OfficeConnect.open) return w.OfficeConnect.open(key);
    w.location.hash = '#modelconfig';
  }
  A['ac.channel.config'] = function (ds) { openOffice(ds.v); };
  A['ac.channel.test'] = async function (ds) {
    App.toast('正在向' + ds.v + '发送测试消息…');
    const r = await App.call('connectors.office.sendTest', { key: ds.v });
    App.toast((r && (r.message || r.error)) || (r && r.ok ? '测试消息已发送' : '测试失败'), r && r.ok ? 'ok' : 'error');
    await reload();
  };
  A['ac.report.save'] = async function () {
    const st = schedState(S.data.report);
    const report = {
      channel: S.reportChannel || S.data.report.channel,
      target: val('amTarget'), targetType: val('amTargetType'),
      freq: st.freq, time: st.time,
      times: arr(st.times).slice(), weekdays: arr(st.weekdays).slice(),
      weekday: Number(st.weekdays[0]) || 1, monthday: Number(st.monthday) || 1,
      contents: {}, instantAlert: chk('amInstant'), syncChief: chk('amSync')
    };
    arr(S.data.contents).forEach(function (c) { report.contents[c.key] = chk('amC_' + c.key); });
    const r = await App.call('agentHub.report.save', { agentKey: S.agent, report: report });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    if (r.warning) App.toast(r.warning, 'error'); else App.toast('汇报配置已保存', 'ok');
    await reload();
  };
  A['ac.report.send'] = async function () {
    App.toast('正在生成真实日报并推送…');
    const r = await App.call('agentHub.report.sendNow', { agentKey: S.agent });
    if (!r || !r.ok) return App.toast((r && r.error) || '发送失败', 'error');
    App.toast(r.message || '日报已推送，请到群内确认', 'ok');
    await reload();
  };
  A['ac.time.add'] = function () {
    if (!S.data) return;
    const st = schedState(S.data.report);
    if (st.times.length >= 8) return App.toast('一天最多 8 个时间点', 'error');
    st.times.push('18:00');
    st.times.sort();
    refreshSched(); refreshReportText();
  };
  A['ac.time.remove'] = function (ds) {
    if (!S.data) return;
    const st = schedState(S.data.report);
    const i = Number(ds.i);
    if (st.times.length <= 1) return App.toast('至少保留一个时间点', 'error');
    st.times.splice(i, 1);
    refreshSched(); refreshReportText();
  };
  A['ac.report.asinTest'] = async function () {
    App.toast('正在检测 ASIN 变动并按订阅真实推送…');
    const r = await App.call('agentHub.report.asinChange', { source: '手工验证', force: true });
    if (!r || !r.ok) return App.toast((r && r.error) || '触发失败', 'error');
    if (!r.scanned) return App.toast('当前没有 Agent 订阅「ASIN 变动时」推送，或渠道未连接', 'error');
    const ok = arr(r.results).filter(function (x) { return x.ok; }).length;
    App.toast('已向 ' + r.scanned + ' 个订阅 Agent 推送（成功 ' + ok + '），请到群内确认', ok ? 'ok' : 'error');
    await reload();
  };

  /* 记忆 */
  A['ac.mem.new'] = function () {
    const types = arr(S.data.memoryTypes);
    App.modal({ title: '添加记忆 · ' + S.data.agent.name,
      body: '<div class="notice">工作经验类默认「待确认」，确认后才影响判断；不要把未验证的 AI 判断写成公司规则。</div>' +
        '<div class="form-row"><label>记忆类型</label><select class="input" id="amMemType">' +
        types.map(function (t) { return '<option value="' + t.key + '">' + esc(t.name) + ' — ' + esc(t.desc) + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="form-row"><label>标题</label><input class="input" id="amMemTitle" placeholder="如：ACoS 突增先查泛词" /></div>' +
        '<div class="form-row"><label>内容</label><textarea class="input" id="amMemContent" rows="4" placeholder="具体规则、参数或上次处理结论"></textarea></div>' +
        '<div class="form-row"><label>来源</label><input class="input" id="amMemSource" value="手工录入" /></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="ac.mem.save">保存</button>' });
  };
  A['ac.mem.save'] = async function () {
    const r = await App.call('agentHub.memory.save', {
      agentKey: S.agent, type: val('amMemType'), title: val('amMemTitle'),
      content: val('amMemContent'), source: val('amMemSource')
    });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.closeModal(); App.toast(r.note || '已保存', 'ok'); await reload();
  };
  A['ac.mem.confirm'] = async function (ds) {
    const r = await App.call('agentHub.memory.confirm', { id: ds.id, confirmed: ds.v === '1', disabled: ds.off === '1' });
    if (!r || !r.ok) return App.toast((r && r.error) || '操作失败', 'error');
    App.toast(ds.off === '1' ? '已停用' : '已确认生效', 'ok'); await reload();
  };
  A['ac.mem.remove'] = async function (ds) {
    const r = await App.call('agentHub.memory.confirm', { id: ds.id, remove: true });
    if (!r || !r.ok) return App.toast((r && r.error) || '删除失败', 'error');
    App.toast('已删除', 'ok'); await reload();
  };

  A['ac.log.view'] = function (ds) { logDetail(ds.id); };

  function groupName(g) {
    return ({ competitor: '竞品监控 Skill', listing: 'Listing Skill', '': '其他 Skill' })[g] || g + ' Skill';
  }

  /* ---------------- 绑定 ---------------- */
  Views.bind['agent-center'] = function () {
    /* 让空闲的羊动起来：只托管当前页面上真正在场景里的那几只。
       有活干的羊不走（后端 zone='desk'），所以不会出现"边工作边乱逛"。 */
    try {
      const d = S.data;
      if (w.OfficeScene && w.OfficeScene.syncWalk && d && d.agents) {
        const walkers = d.agents
          .filter(function (a) { return !a.isChief && (a.zone === 'lounge' || a.zone === 'walk'); })
          .map(function (a) { return a.key; });
        w.OfficeScene.syncWalk(walkers);
      }
    } catch (e) { /* 场景没渲染时不影响主流程 */ }
    if (S.data || S.loading) return;
    load(S.agent);
  };

  /* 切换这个 Agent 使用的模型：空值 = 跟随全局默认，指定 id = 只对它生效 */
  Views.changes['amModel'] = async function (el) {
    const id = (el && el.value) || '';
    if (id === '__connect') {           /* 下拉里的「连接其他模型…」：直接去配，不改绑定 */
      el.value = '';
      location.hash = '#modelconfig';
      return;
    }
    const r = await App.call('agentHub.binding.save', { agentKey: S.agent, modelId: id });
    if (!r || !r.ok) {
      App.toast((r && r.error) || '切换模型失败', 'error');
      return App.render();
    }
    App.toast(id ? '已只对这个 Agent 指定模型' : '已改回跟随全局默认模型', 'ok');
    await reload();
  };

  /* 表单联动：切换触发方式显示条件区，汇报表单实时预览 */
  Views.changes['amTrigger'] = function (el) {
    const box = document.getElementById('amCondBox');
    if (box) box.style.display = el.value === 'condition' ? 'block' : 'none';
  };
  ['amReportText'].forEach(function (f) { Views.changes[f] = function () { refreshReportText(); }; });
  ['amChannel', 'amTarget', 'amTargetType'].forEach(function (id) {
    Views.changes[id] = function () { refreshReportText(); };
  });
  /* 切换汇报方式：重绘时间/日期控件 + 更新预览 */
  Views.changes['amFreq'] = function (el) {
    if (S.data && el) schedState(S.data.report).freq = el.value;
    refreshSched();
    refreshReportText();
  };
  Views.changes['amRTime'] = function (el) {
    if (S.data && el) schedState(S.data.report).time = el.value;
    refreshReportText();
  };
  Views.changes['amMonthday'] = function (el) {
    if (S.data && el) schedState(S.data.report).monthday = Number(el.value) || 1;
    refreshReportText();
  };
  Views.changes['amTimeItem'] = function (el) {
    if (!S.data || !el) return;
    const st = schedState(S.data.report);
    const i = Number(el.dataset.i);
    if (st.times[i] !== undefined) st.times[i] = el.value;
    refreshReportText();
  };
  Views.changes['amWD'] = function (el) {
    if (!S.data || !el) return;
    const st = schedState(S.data.report);
    const n = Number(el.dataset.v), idx = st.weekdays.indexOf(n);
    if (el.checked && idx < 0) st.weekdays.push(n);
    if (!el.checked && idx >= 0) st.weekdays.splice(idx, 1);
    st.weekdays.sort();
    refreshReportText();
  };
  /* 自动化推送预览：草稿随下拉/输入实时更新 */
  ['amPushChannel', 'amPushOn', 'amPushTarget'].forEach(function (id) {
    Views.changes[id] = function (el) {
      if (S.draft && el) S.draft[el.id === 'amPushChannel' ? 'pushChannel' : (el.id === 'amPushOn' ? 'pushOn' : 'pushTarget')] = el.value;
      refreshPushText();
    };
  });
  // 汇报内容勾选走 amReportText 之外的独立 id，这里统一补齐
  (function () {
    const old = Views.changes['amReportText'];
    Views.changes['amReportText'] = function (el) {
      old(el);
      const cnt = document.querySelector('.am-sub');
      if (cnt && S.data) {
        const n = arr(S.data.contents).filter(function (c) { return chk('amC_' + c.key); }).length;
        cnt.textContent = '汇报内容（' + n + ' 类）';
      }
    };
  })();

  w.AgentCenterPage = {
    init: function () { return load(S.agent); },
    state: S
  };
})(window);
