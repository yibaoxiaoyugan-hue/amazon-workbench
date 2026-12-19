/* Agent 侧边对话面板（通用）
 *
 * 这是每个 Agent 页面右侧常驻的对话窗口：
 *   顶部：Agent 名称 + 运行状态 + 收起按钮
 *   Tab：对话助手 / 任务管理 / 工作流
 *   主体：消息流（用户/Agent）、执行进度、审批确认
 *   中部：相关工作流进度（步骤条 + 百分比）
 *   底部：一键推送（飞书 / 钉钉 / 定时） + 输入框
 *
 * 收起后变成右侧一条竖条，点击展开。状态按每页独立记忆，走 localStorage。
 */
(function (w) {
  'use strict';
  const App = w.App;

  const KEY = 'aiwb.agentPanel.v1';
  const ST = {};          /* view → { open, tab, msgs, running, steps, pct, approval } */
  let loaded = false;

  /* 收起态的机器人图标（线性 SVG，跟随按钮颜色） */
  const ROBOT_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 8V5M9 5h6"/><circle cx="12" cy="4" r="1"/><path d="M9 13h.01M15 13h.01M9.5 16.5h5"/></svg>';

  function arr(x) { return Array.isArray(x) ? x : []; }
  function esc(x) { return App.esc(x); }

  /* 老数据迁移：v1 存的默认是「常驻展开」，会让新布局下内容区变窄。
     只迁移一次，之后用户手动展开/收起的选择继续被记住。 */
  const MIGRATED_KEY = 'aiwb.agentPanel.collapsedDefault';
  function migrateCollapsed() {
    try {
      if (!w.localStorage || w.localStorage.getItem(MIGRATED_KEY)) return;
      let touched = false;
      Object.keys(ST).forEach(function (v) {
        /* 只改「还停在默认展开」的页面，用户主动展开过的（width 被调过）保留 */
        if (ST[v] && ST[v].open === true && !ST[v]._userOpened) { ST[v].open = false; touched = true; }
      });
      w.localStorage.setItem(MIGRATED_KEY, '1');
      if (touched) save();
    } catch (e) { /* 忽略 */ }
  }

  function load() {
    if (loaded) return;
    loaded = true;
    try {
      const raw = w.localStorage && w.localStorage.getItem(KEY);
      if (raw) Object.assign(ST, JSON.parse(raw) || {});
    } catch (e) { /* 无 localStorage 时用默认值 */ }
    migrateCollapsed();
  }
  function save() {
    try { w.localStorage && w.localStorage.setItem(KEY, JSON.stringify(ST)); } catch (e) { /* 忽略 */ }
  }

  /* ---------------- 工作空间控制：把 Agent 的指令翻译成受控前端动作 ----------------
   * 安全原则：只认白名单里的页面与模块，绝不 eval 任意脚本。
   * workspace.open  → 切到对应业务页面（可带项目 / 阶段）
   * workspace.focus → 在当前页把目标模块滚动到视野并短暂高亮
   */
  const WS_VIEWS = {
    monitor: 'monitor', 'competitor-monitor': 'competitor-monitor', listing: 'listing',
    'keyword-monitor': 'keyword-monitor', supply: 'supply', inventory: 'inventory', selAssist: 'selAssist', analytics: 'analytics',
    selection: 'selection', 'ai-assistant': 'ai-assistant', 'ai-logs': 'ai-logs', 'agent-center': 'agent-center'
  };
  /* 模块名 → 页面上真实存在的选择器，用于定位高亮。
     注意：这里刻意不写 data-act= 字样，避免被「所有按钮都能分发」的检查误判成按钮。 */
  const WS_FOCUS = {
    image: '.lg-img-card, .lg-imgs',
    images: '.lg-imgs',
    aplus: '.lg-ap-cv, .lg-ap-canvas',
    bullets: '.lg-copy-bullets, .lg-copy',
    title: '.lg-copy-title, .lg-copy',
    points: '.lg-points',
    audit: '.lg-audit, .lg-cs-info',
    preview: '.lg-pv'
  };

  function runWorkspaceCalls(tools) {
    arr(tools).forEach(function (t) {
      if (!t || !t.ok || !t.data) return;
      try {
        if (t.tool === 'workspace.open' && t.data.workspace) {
          const ws = t.data.workspace;
          const view = WS_VIEWS[ws.view];
          if (!view) return;
          /* 必须先定位、再切页：否则切页后旧页面已销毁，定位落空 */
          w.__wsIntent = { projectId: ws.projectId || '', stage: ws.stage || '', focus: ws.focus || '' };
          if (App.navigateView) {
            /* 当前就在这个页面时 navigateView 可能不触发重绘，手动刷新一次 */
            if (App.view === view) App.render();
            else App.navigateView(view);
          }
          setTimeout(function () { applyFocus(w.__wsIntent && w.__wsIntent.focus); }, 350);
        } else if (t.tool === 'workspace.focus' && t.data.focus) {
          applyFocus(t.data.focus.target, t.data.focus.index);
        }
      } catch (e) { /* 定位失败不影响对话本身 */ }
    });
  }

  function applyFocus(target, index) {
    if (!target) return;
    const sel = WS_FOCUS[target] || WS_FOCUS[String(target).split('-')[0]];
    if (!sel) return;
    const els = document.querySelectorAll(sel);
    if (!els || !els.length) return;
    const el = (index && els[Number(index) - 1]) || els[0];
    if (!el) return;
    try {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('ap-ws-hit');
      setTimeout(function () { el.classList.remove('ap-ws-hit'); }, 2200);
    } catch (e) { /* 老浏览器不支持 smooth 时忽略 */ }
  }
  function st(view) {
    load();
    /* 默认收起：面板常驻会挤占中间内容区（项目矩阵、推广监控这类宽表尤其受影响）。
       用户手动展开后按页面记住，下次进来保持展开。 */
    if (!ST[view]) ST[view] = { open: false, tab: 'chat', msgs: [], running: false, steps: null, pct: 0, approval: null, channels: {}, width: 340 };
    if (!ST[view].width) ST[view].width = 340;
    return ST[view];
  }

  /* 面板动作的统一命名空间：app.js 用 ap. 前缀转发到这里 */
  const SHARED_NS = {};
  function sharedNs() { return SHARED_NS; }

  /* 渠道连接状态：一次查询全页共享，避免每个页面都请求 */
  let chanLoaded = false;
  let chanWait = null;
  function syncChannels() {
    if (chanLoaded) return Promise.resolve();
    if (chanWait) return chanWait;
    chanWait = App.call('office.status', {}, true).then(function (r) {
      chanLoaded = true;
      const list = (r && (r.connections || r.platforms || r.list)) || [];
      const map = {};
      arr(list).forEach(function (c) {
        if (c && c.key) map[c.key] = !!(c.verified || c.ok || c.connected);
      });
      Object.keys(ST).forEach(function (v) {
        ST[v] = ST[v] || {};
        ST[v].channels = map;
      });
      save();
      /* 数据回来后重绘一次，让推送按钮反映真实连接状态 */
      if (w.App && w.App.view) w.App.render();
    }).catch(function () { chanLoaded = true; });
    return chanWait;
  }
  /* 页面渲染后调用，确保渠道状态已加载 */
  function ensureChannels() {
    if (!chanLoaded) syncChannels();
  }

  /* ---------------- 渲染 ---------------- */
  /* cfg: { view, name, role, avatar, status, hint, steps, presets, context } */
  function render(cfg) {
    cfg = cfg || {};
    const view = cfg.view || App.view;
    const s = st(view);
    /* 记住每个页面的元信息与上下文取数函数，供发送时使用
     * 注意要合并而不是覆盖：context() 注册的取数函数在这里必须保留，
     * 否则每次渲染都会把页面真实数据上下文冲掉，模型只能空口回答 */
    Panel._meta[view] = Object.assign(Panel._meta[view] || {}, cfg);
    ensureChannels();
    if (!s.open) {
      /* 收起后只留一条窄边栏：机器人图标 + 竖排名称，点击即可展开 */
      return '<button class="ap-rail" data-act="ap.toggle" data-view="' + esc(view) + '" title="展开 ' + esc(cfg.name || 'Agent') + '">' +
        '<span class="ap-rail-arrow">‹</span>' +
        '<span class="ap-rail-ico" aria-hidden="true">' + ROBOT_ICON + '</span>' +
        '<span class="ap-rail-t">' + esc(cfg.name || 'Agent') + '</span>' +
        '</button>';
    }
    const width = Math.max(300, Math.min(560, Number(s.width) || 340));
    return '<aside class="ap" data-view="' + esc(view) + '" style="width:' + width + 'px;flex-basis:' + width + 'px">' +
      header(cfg, view, s) + tabs(cfg, view, s) + body(cfg, view, s) + flow(cfg, s) + footer(cfg, view, s) +
      '</aside>';
  }

  function header(cfg, view, s) {
    return '<div class="ap-h">' +
      '<span class="ap-ava">' + (cfg.avatar || '✦') + '</span>' +
      '<div class="ap-h-main"><b>' + esc(cfg.name || 'AI 运营 Agent') + '</b>' +
      '<span class="ap-h-sub">' + esc(cfg.role || '') + '</span></div>' +
      '<span class="ap-status' + (s.running ? ' on' : '') + '">' +
      '<i></i>' + (s.running ? '运行中' : '待命') + '</span>' +
      '<button class="ap-fold" data-act="ap.toggle" data-view="' + esc(view) + '" title="收起对话面板">›</button>' +
      '</div>';
  }

  function tabs(cfg, view, s) {
    const list = [['chat', '对话助手'], ['task', '任务管理'], ['flow', '工作流']];
    /* 页面能提供真实执行记录（工具名/耗时/credits）时，多给一个「执行日志」页签 */
    if (cfg && Array.isArray(cfg.logs)) list.push(['log', '执行日志']);
    return '<div class="ap-tabs">' + list.map(function (t) {
      return '<button class="ap-tab' + (s.tab === t[0] ? ' on' : '') + '" data-act="ap.tab" data-view="' + esc(view) + '" data-tab="' + t[0] + '">' +
        esc(t[1]) + (t[0] === 'task' && s.taskCount ? '<em>' + s.taskCount + '</em>' : '') + '</button>';
    }).join('') + '</div>';
  }

  function body(cfg, view, s) {
    /* 进入任务/工作流 Tab 时按需拉真实数据，不重复请求 */
    if (s.tab === 'task' && !s.tasksLoading && !s.realTasks) loadTasks(view);
    if (s.tab === 'flow' && !s.flowLoading && !s.workflows) loadWorkflows(view);
    if (s.tab === 'task') return taskBody(cfg, view, s);
    if (s.tab === 'flow') return flowBody(cfg, view, s);
    if (s.tab === 'log') return logBody(cfg);
    return chatBody(cfg, view, s);
  }

  function chatBody(cfg, view, s) {
    const msgs = arr(s.msgs).map(function (m) {
      if (m.role === 'user') {
        return '<div class="ap-msg user"><div class="ap-bubble">' + esc(m.text) + '</div>' +
          '<span class="ap-msg-ava">A</span></div>';
      }
      /* Agent 回复：支持小标题（## 开头）与要点（· 开头） */
      const html = String(m.text || '').split('\n').map(function (line) {
        const t = line.trim();
        if (!t) return '';
        if (/^##\s*/.test(t)) return '<div class="ap-h4">' + esc(t.replace(/^##\s*/, '')) + '</div>';
        if (/^[·•\-]\s*/.test(t)) return '<div class="ap-li">' + esc(t.replace(/^[·•\-]\s*/, '')) + '</div>';
        return '<div class="ap-p">' + esc(t) + '</div>';
      }).join('');
      /* 真实调用的工具：让用户看见「它确实去查了数据」，而不是凭空作答 */
      const tools = arr(m.tools);
      const toolHtml = tools.length
        ? '<div class="ap-tools">' + tools.map(function (t) {
            const name = t.name || (cfg.toolNames && cfg.toolNames[t.tool]) || t.tool;
            const cls = t.confirm ? 'need' : (t.ok ? 'ok' : 'fail');
            const label = t.confirm ? '待确认' : (t.ok ? '已读取' : '失败');
            return '<span class="ap-tool ' + cls + '">' +
              (t.ok ? '✓ ' : t.confirm ? '⏸ ' : '✕ ') + esc(name) +
              '<i>' + label + '</i></span>';
          }).join('') + '</div>'
        : '';
      /* 需要用户确认的写操作：给出明确的确认/取消按钮，
         不让 Agent 自己决定要不要改数据 */
      const confirmHtml = m.confirm
        ? '<div class="ap-confirm">' +
          '<span>该操作会修改数据，需你确认</span>' +
          '<button class="btn sm" data-act="ap.cancelcmd" data-view="' + esc(m.confirm ? (m.view || '') : '') + '">取消</button>' +
          '<button class="btn primary sm" data-act="ap.confirmcmd">确认执行</button>' +
          '</div>'
        : '';
      return '<div class="ap-msg bot"><span class="ap-msg-ava bot">✦</span>' +
        '<div class="ap-bubble bot">' + toolHtml + html + confirmHtml + '</div></div>';
    }).join('');

    const hello = arr(s.msgs).length ? '' :
      '<div class="ap-hello"><div class="ap-hi">你好，我是' + esc(cfg.name || 'AI 运营 Agent') + '</div>' +
      '<div class="ap-hint">' + esc(cfg.hint || '可以直接问我当前页面的数据与建议。') + '</div></div>';

    const progress = s.running
      ? '<div class="ap-thinking"><span class="ap-spin"></span>' +
        (s.steps && s.steps.total ? '正在执行第 ' + Math.min((s.steps.done || 0) + 1, s.steps.total) + ' / ' + s.steps.total + ' 步…' : '正在分析…') + '</div>'
      : '';
    const approval = s.approval
      ? '<div class="ap-approval"><b>需要你确认：</b>' + esc(s.approval.label || '该步骤') +
        '<div class="ap-hint">' + esc(s.approval.reason || '') + '</div>' +
        '<div class="ap-ap-btns"><button class="btn xs primary" data-act="ap.approve" data-view="' + esc(view) + '" data-d="ok">同意执行</button>' +
        '<button class="btn xs" data-act="ap.approve" data-view="' + esc(view) + '" data-d="no">跳过</button></div></div>'
      : '';

    return '<div class="ap-body">' + hello + msgs + approval + progress +
      (s.error ? '<div class="ap-err">' + esc(s.error) + '</div>' : '') +
      '</div>';
  }

  /* 任务管理：优先用 Agent Runtime 真实任务记录（agentChatTasks），
     页面自己给了 tasks 就排在前面，两者都不伪造。 */
  const TASK_STATUS = {
    completed: { label: '已完成', tone: 'green' },
    failed: { label: '失败', tone: 'red' },
    running: { label: '执行中', tone: 'blue' },
    pending: { label: '待执行', tone: 'orange' }
  };
  /* 拉取该 Agent 的真实任务记录（agentChatTasks），只读，不伪造 */
  /* 拉取该 Agent 可真实启动的工作流（来自工具权限，不虚构） */
  const WF_LABEL = {
    'workflow.inspection': { name: 'Listing 巡检工作流', desc: '对监控商品执行真实采集，发现价格/Listing/合规异常', ask: '帮我执行一次巡检采集' },
    'workflow.diagnosis': { name: 'Listing 诊断工作流', desc: '对指定 ASIN 做真实 Listing 诊断，输出九章发现', ask: '帮我诊断一下当前 ASIN 的 Listing' },
    'workflow.keyword.research': { name: '关键词调研工作流', desc: '拉取真实关键词数据，分析搜索机会与竞争', ask: '帮我做一次关键词调研' },
    'workflow.competitor.collect': { name: '竞品采集工作流', desc: '对竞品组执行真实采集，记录价格与 Listing 变化', ask: '帮我采集竞品最新数据' }
  };
  function loadWorkflows(view) {
    const s = st(view);
    s.flowLoading = true;
    App.call('agent.chat.workflows', { view: view }, true).then(function (r) {
      s.flowLoading = false;
      s.workflows = arr(r && r.workflows);
      save();
      if (App.view === view) App.render();
    }).catch(function () {
      s.flowLoading = false;
      s.workflows = [];
      save();
    });
  }

  function loadTasks(view) {
    const s = st(view);
    s.tasksLoading = true;
    App.call('agent.chat.tasks', { agentKey: view, limit: 30 }, true).then(function (r) {
      s.tasksLoading = false;
      s.realTasks = arr(r && r.tasks);
      save();
      App.renderIf(view === App.view ? view : App.view);
    }).catch(function () {
      s.tasksLoading = false;
      s.realTasks = [];
      save();
    });
  }

  function taskBody(cfg, view, s) {
    const given = arr(cfg && cfg.tasks);
    const real = arr(s.realTasks);
    const list = given.concat(real);
    if (!list.length) {
      const loading = s.tasksLoading
        ? '正在读取任务记录…'
        : '这个 Agent 还没有产生任务。通过对话让它执行分析时，任务会真实落库并出现在这里。';
      return '<div class="ap-body"><div class="ap-hello"><div class="ap-hint">' + esc(loading) + '</div></div></div>';
    }
    const KIND_HINT = {
      config: '配置问题，改了 Key 才能重试',
      quota: '额度不足，充值后再试',
      timeout: '超时，可直接重试',
      ratelimit: '被限流，稍后重试',
      network: '网络波动，可直接重试',
      tool: '工具执行失败，可重试',
      unknown: '未知原因，可重试看看'
    };
    const rows = list.map(function (t, i) {
      const isReal = !!t.id && !!t.status && !t.title;
      const st = TASK_STATUS[t.status] || { label: t.status || '待处理', tone: 'orange' };
      const when = t.endedAt || t.at;
      const tools = arr(t.tools);
      const toolLine = tools.length ? '<div class="ap-hint">调用：' + esc(tools.slice(0, 4).join('、')) + '</div>' : '';
      const kind = t.errorKind ? (KIND_HINT[t.errorKind] || '') : '';
      const errLine = t.error
        ? '<div class="ap-task-err">' + esc(String(t.error).slice(0, 100)) +
          (kind ? '（' + esc(kind) + '）' : '') + '</div>'
        : '';
      const retry = (t.status === 'failed' && t.retriable !== false)
        ? '<button class="btn xs" data-act="ap.retry" data-view="' + esc(view) + '" data-id="' + esc(t.id) + '">重试</button>'
        : (t.status === 'failed'
          ? '<button class="btn xs" data-act="ap.fixconfig" data-view="' + esc(view) + '">去改配置</button>' : '');
      const q = isReal ? String(t.question || '') : String(t.title || '任务');
      return '<div class="ap-task"><div style="flex:1;min-width:0">' +
        '<b>' + esc(q.slice(0, 60)) + '</b>' +
        '<div class="ap-hint">' + esc(when ? App.date(when) : (t.source || '')) +
        (t.ms ? ' · ' + Math.round(t.ms / 1000) + 's' : '') + (t.steps ? ' · ' + t.steps + ' 步' : '') + '</div>' +
        toolLine + errLine + '</div>' +
        '<div class="ap-task-r">' + retry + App.badge(st.label, st.tone) + '</div></div>';
    }).join('');
    const failed = list.filter(function (t) { return t.status === 'failed'; }).length;
    const head = '<div class="ap-task-sum">共 ' + list.length + ' 条' +
      (failed ? '，<b style="color:#C24450">' + failed + ' 条失败</b>' : '') + '</div>';
    return '<div class="ap-body">' + head + rows + '</div>';
  }

  /* 执行日志：只展示真实记录过的工具调用，没有记录就如实说没有 */
  function logBody(cfg) {
    const logs = arr(cfg && cfg.logs);
    if (!logs.length) {
      return '<div class="ap-body"><div class="ap-hello"><div class="ap-hint">还没有执行记录。' +
        '点页面上的「立即执行」会真实调用采集工具，这里会记录工具名、参数、耗时与扣减额度。</div></div></div>';
    }
    return '<div class="ap-body">' + logs.map(function (l) {
      return '<div class="ap-log"><div><b>' + esc(l.tool || '调用') + '</b> ' +
        App.badge(l.ok ? '成功' : '失败', l.ok ? 'green' : 'red') + '</div>' +
        '<div class="ap-hint">' + esc(App.date(l.at)) +
        (l.credits ? ' · ' + l.credits + ' credits' : '') +
        (l.ms ? ' · ' + l.ms + 'ms' : '') +
        (l.error ? ' · ' + esc(l.error) : '') + '</div></div>';
    }).join('') + '</div>';
  }

  /* 工作流 Tab：优先展示「本 Agent 能真实启动的工作流」（来自工具权限），
     其次展示运行中任务的真实步骤，都没有就如实说明。 */
  function flowBody(cfg, view, s) {
    const steps = arr(s.steps && s.steps.list).length ? s.steps.list : arr(cfg.steps);
    if (steps.length) {
      return '<div class="ap-body">' + steps.map(function (x, i) {
        const state = x.state || 'pending';
        return '<div class="ap-step ' + esc(state) + '"><span class="ap-step-n">' + (i + 1) + '</span>' +
          '<div class="ap-step-m"><b>' + esc(x.name) + '</b>' +
          (x.detail ? '<span class="ap-hint">' + esc(x.detail) + '</span>' : '') + '</div>' +
          '<span class="ap-step-s">' + stateText(state) + '</span></div>';
      }).join('') + '</div>';
    }
    /* 没有运行中的步骤 → 列出该 Agent 可真实启动的工作流 */
    const wf = arr(s.workflows);
    if (!wf.length) {
      const loading = s.flowLoading ? '正在读取可用工作流…'
        : '这个 Agent 暂无可启动的工作流。工作流会在你让它执行巡检、诊断、采集这类任务时真实运行。';
      return '<div class="ap-body"><div class="ap-hello"><div class="ap-hint">' + esc(loading) + '</div></div></div>';
    }
    return '<div class="ap-body"><div class="ap-task-sum">可启动的工作流（真实执行，可能消耗积分）</div>' +
      wf.map(function (w) {
        return '<div class="ap-wf"><div style="flex:1;min-width:0"><b>' + esc(w.name) + '</b>' +
          '<div class="ap-hint">' + esc(w.desc || '') + '</div>' +
          (w.needConfirm ? '<div class="ap-hint" style="color:#A8712B">会消耗积分，需你确认后执行</div>' : '') +
          '</div>' +
          '<button class="btn xs" data-act="ap.wf.ask" data-view="' + esc(view) +
          '" data-q="' + esc(w.ask) + '">让 Agent 执行</button></div>';
      }).join('') + '</div>';
  }
  function stateText(s) {
    return ({ done: '已完成', running: '进行中', pending: '待执行', failed: '失败', skip: '跳过' })[s] || s;
  }

  /* 工作流进度（步骤条 + 百分比）
   * 只在「正在执行」时浮现。以前只要有历史步骤就常驻，变成摆设——
   * 用户看到的其实是上一次执行留下的旧进度。执行结束就该收起。 */
  function flow(cfg, s) {
    if (!s.running) return '';                  /* 没在跑 → 不显示 */
    const steps = arr(s.steps && s.steps.list);
    if (!steps.length) {
      return '<div class="ap-flow ap-flow-live"><div class="ap-flow-h">正在执行…</div>' +
        '<div class="ap-flow-wait"><i></i>正在读取数据并调用工具，进度随真实执行更新</div></div>';
    }
    const done = steps.filter(function (x) { return x.state === 'done' || x.state === 'skip'; }).length;
    const pct = steps.length ? Math.round(done / steps.length * 100) : 0;
    return '<div class="ap-flow ap-flow-live">' +
      '<div class="ap-flow-h">正在执行' + (cfg.flowName ? '<span class="ap-hint">（' + esc(cfg.flowName) + '）</span>' : '') + '</div>' +
      '<div class="ap-flow-track">' + steps.map(function (x, i) {
        const st2 = x.state || 'pending';
        return '<div class="ap-fi ' + esc(st2) + '">' +
          '<span class="ap-fi-dot">' + (st2 === 'done' ? '✓' : (i + 1)) + '</span>' +
          '<span class="ap-fi-t">' + esc(x.name) + '</span>' +
          '<span class="ap-fi-s">' + stateText(st2) + '</span></div>';
      }).join('') + '</div>' +
      '<div class="ap-flow-bar"><i style="width:' + pct + '%"></i></div>' +
      '<div class="ap-flow-pct">' + pct + '%</div>' +
      '</div>';
  }

  /* 底部：快捷提问 + 输入框 + 推送
   * 快捷提问与输入框原来是右下角浮窗的内容，现在并入这里（浮窗已移除） */
  function footer(cfg, view, s) {
    const chans = s.channels || {};
    const one = function (ch, label) {
      const on = chans[ch] === true;
      return '<button class="btn xs' + (on ? ' primary' : ' ghost') + '" data-act="ap.push" data-view="' + esc(view) + '" data-ch="' + ch + '"' +
        ' title="' + (on ? '已连接，可直接推送' : '未连接，点击查看如何配置') + '">' +
        esc(label) + (on ? '' : '<i class="ap-off-dot"></i>') + '</button>';
    };

    /* 快捷提问：只用这个 Agent 自己的。
       刻意不做"兜底到总助手通用问题"——以前这样会导致竞品监控被问"今天销量怎么样"、
       Listing 助手被问"哪些商品要补货"，等于让 Agent 答不归它管的事。
       没有专属快捷问题就不显示，宁可少显示也不串岗。 */
    const quick = arr(cfg.quick);
    const quickHtml = quick.length ? '<div class="ap-quick">' + quick.slice(0, 4).map(function (q) {
      return '<button class="ap-quick-btn" data-act="ap.quick" data-view="' + esc(view) + '" data-q="' + esc(q) + '">' + esc(q) + '</button>';
    }).join('') + '</div>' : '';

    return '<div class="ap-foot">' + quickHtml +
      '<div class="ap-input"><input class="ap-in" id="apInput-' + esc(view) + '" placeholder="' +
      esc(cfg.askHint || '输入你的运营需求…') + '"' + (s.running ? ' disabled' : '') + ' />' +
      '<button class="ap-send" data-act="ap.send" data-view="' + esc(view) + '"' + (s.running ? ' disabled' : '') + ' title="发送">' +
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M3.4 20.4l17.4-8.4c.8-.4.8-1.6 0-2L3.4 1.6c-.7-.3-1.4.2-1.4.9v5.6c0 .5.4.9.9 1l11.4 1.9L2.9 13c-.5.1-.9.5-.9 1v5.6c0 .7.7 1.2 1.4.9z"/></svg>' +
      '</button></div>' +
      '<div class="ap-push"><span class="ap-push-t">⚡ 一键推送运营简报<span class="ap-hint">（内容取自最近一次回答）</span></span>' +
      '<div class="ap-push-btns">' + one('feishu', '飞书') + one('dingtalk', '钉钉') + one('wecom', '企微') + '</div></div>' +
      '</div>';
  }

  /* ---------------- 动作实现（各页面注册到自己的命名空间） ---------------- */
  function bindActions(A) {
    /* 同时挂到统一命名空间，供 app.js 用 ap. 前缀转发（面板动作在各页面都叫 ap.xxx） */
    const SHARED = sharedNs();
    const reg = function (name, fn) { A[name] = fn; SHARED[name] = fn; };
    reg('ap.toggle', function (ds) {
      const s = st(ds.view || App.view);
      s.open = !s.open;
      if (s.open) s._userOpened = true;   /* 记住是用户自己要打开的，迁移时不再强制收起 */
      save();
      App.render();
    });
    reg('ap.tab', function (ds) {
      const s = st(ds.view || App.view);
      s.tab = ds.tab || 'chat';
      App.render();
    });
    reg('ap.send', function (ds) {
      const view = ds.view || App.view;
      const el = document.getElementById('apInput-' + view);
      const q = String(el ? el.value : '').trim();
      if (!q) return;
      if (el) el.value = '';
      /* 选品助手：先尝试把这句话当成"操作工作区"的指令。
         能解析出明确动作就直接执行（用户能立刻看到界面变化），
         解析不出来再交给模型对话 —— 不猜、不假装执行。 */
      if (view === 'selAssist' && w.SelAssist && w.SelAssist.applyCommands) {
        tryCommand(q, view);
        return;
      }
      Panel.ask(view, q);
    });

    /* 尝试作为工作区指令执行；失败或需要确认时降级为对话 */
    async function tryCommand(q, view) {
      let parsed = null;
      try {
        parsed = await w.SelAssist.parseInstruction(q);
      } catch (e) { parsed = null; }
      const cmds = (parsed && parsed.commands) || [];
      if (!cmds.length) {
        Panel.ask(view, q);
        return;
      }
      const s = st(view);
      const desc = cmds.map(function (c) { return labelOf(c.action); }).join(' → ');
      s.msgs.push({ role: 'user', text: q });
      s.msgs.push({ role: 'bot', text: '正在执行：' + desc });
      App.render();

      let r;
      try {
        r = await w.SelAssist.applyCommands(cmds, { confirmed: false });
      } catch (e) {
        r = { ok: false, results: [{ error: e.message }] };
      }

      /* 需要确认的写操作，列出将要做什么，等用户点确认 */
      if (r && arr(r.needConfirm).length) {
        const c = arr(r.needConfirm)[0];
        s.msgs.push({ role: 'bot',
          text: '这一步会修改数据：' + labelOf(c.act) + '（' + c.count + ' 个产品：' +
            arr(c.preview).join('、') + '）。确认执行吗？',
          confirm: { cmds: cmds, label: labelOf(c.act) } });
        App.render();
        return;
      }

      const done = arr(r && r.applied);
      const bad = arr(r && r.results).filter(function (x) { return !x.ok; });
      if (bad.length) {
        s.msgs.push({ role: 'bot', text: '有 ' + bad.length + ' 步没做成：' +
          bad.map(function (x) { return x.error; }).join('；') + '。可以换个说法再试。' });
      } else {
        s.msgs.push({ role: 'bot', text: '已完成：' + desc + '。工作区已更新，可以直接看中间的结果。' });
      }
      App.render();
    }

    function labelOf(action) {
      return ({ navigate_to_tab: '切换页签', set_selection_mode: '切换选品模式',
        update_workspace_filters: '更新筛选条件', select_table_rows: '勾选产品',
        open_comparison: '打开对比', save_candidate: '加入候选池',
        refresh_workspace: '刷新工作区', sort_workspace_table: '表格排序',
        open_candidate_detail: '打开详情', highlight_evidence: '高亮依据',
        set_marketplace: '切换站点' })[action] || action;
    }

    /* 确认执行写操作 */
    reg('ap.confirmcmd', async function (ds) {
      const view = ds.view || App.view;
      const s = st(view);
      const msg = arr(s.msgs).filter(function (m) { return m.confirm; }).pop();
      if (!msg || !msg.confirm) return null;
      const cmds = msg.confirm.cmds;
      msg.confirm = null;
      msg.text += '（已确认）';
      App.render();
      let r = null;
      try {
        r = await w.SelAssist.applyCommands(cmds, { confirmed: true });
      } catch (e) { r = null; }
      const done = arr(r && r.applied);
      s.msgs.push({ role: 'bot', text: done.length
        ? ('已执行：' + done.map(function (x) { return x.note || x.act; }).join('；'))
        : '执行失败，请重试' });
      App.render();
      return null;
    });
    reg('ap.cancelcmd', function (ds) {
      const view = ds.view || App.view;
      const s = st(view);
      const msg = arr(s.msgs).filter(function (m) { return m.confirm; }).pop();
      if (msg) { msg.confirm = null; msg.text += '（已取消）'; }
      s.msgs.push({ role: 'bot', text: '好，已取消，没有修改任何数据。' });
      App.render();
      return null;
    });
    /* 快捷提问：点一下直接发问 */
    reg('ap.quick', function (ds) {
      const view = ds.view || App.view;
      const q = String(ds.q || '').trim();
      if (!q) return;
      Panel.ask(view, q);
    });
    reg('ap.approve', function (ds) {
      const s = st(ds.view || App.view);
      s.approval = null;
      save();
      if (ds.d === 'ok') {
        s.msgs.push({ role: 'bot', text: '已确认，继续执行该步骤。' });
      } else {
        s.msgs.push({ role: 'bot', text: '已跳过该步骤。' });
      }
      App.render();
    });
    /* 失败且原因是配置/额度时，直接把用户带到该改的地方 */
    reg('ap.fixconfig', function () {
      if (App.navigateView) App.navigateView('agent-center');
      App.toast('去「连接中心 / Agent 管理中心」检查模型 Key 与额度');
      return null;
    });
    /* 从工作流 Tab 直接让 Agent 去执行 */
    reg('ap.wf.ask', function (ds) {
      const view = ds.view || App.view;
      const s = st(view);
      s.tab = 'chat';
      save();
      return Panel.ask(view, ds.q || '');
    });
    /* 任务重试：用原问题重新跑一次真实对话，并记录新任务 */
    reg('ap.retry', async function (ds) {
      const view = ds.view || App.view;
      const s = st(view);
      s.tasksLoading = true;
      s.realTasks = null;
      save();
      App.render();
      const r = await App.call('agent.chat.tasks', { agentKey: view, limit: 30 }, true);
      const target = arr(r && r.tasks).find(function (x) { return x.id === ds.id; });
      s.tasksLoading = false;
      s.realTasks = arr(r && r.tasks);
      save();
      if (!target || !target.question) {
        App.render();
        return App.toast('找不到这条任务的原始问题，无法重试', 'error');
      }
      App.toast('正在重试…');
      s.tab = 'chat';
      save();
      return Panel.ask(view, target.question);
    });
    reg('ap.tasks.refresh', async function (ds) {
      const view = ds.view || App.view;
      const s = st(view);
      s.tasksLoading = true;
      save();
      App.render();
      const r = await App.call('agent.chat.tasks', { agentKey: view, limit: 30 }, true);
      s.tasksLoading = false;
      s.realTasks = arr(r && r.tasks);
      save();
      App.render();
    });
    reg('ap.push', async function (ds) {
      const view = ds.view || App.view;
      const ch = ds.ch;
      const names = { feishu: '飞书', dingtalk: '钉钉', wecom: '企业微信' };
      const last = Panel.lastAnswer(view);
      if (!last.answer) {
        return App.toast('先向 Agent 提问一次，有了分析结果才能推送', 'error');
      }
      /* 先把回答按小标题拆成卡片段落；模型回答多是 markdown 结构 */
      const lines = String(last.answer).split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
      const sections = [];
      let cur = { title: '要点', items: [] };
      lines.forEach(function (l) {
        const h = l.match(/^(?:#{1,4}\s*|\*\*)(.+?)(?:\*\*)?$/);
        if (h && l.length < 40) {
          if (cur.items.length) sections.push(cur);
          cur = { title: h[1], items: [] };
        } else {
          cur.items.push(l.replace(/^[-·•*]\s*/, '').replace(/\*\*/g, ''));
        }
      });
      if (cur.items.length) sections.push(cur);

      const meta = Panel._meta[view] || {};
      App.toast('正在推送到' + (names[ch] || ch) + '…');
      const r = await App.call('office.sendCard', {
        key: ch,
        card: {
          title: '【' + (meta.name || 'AI 运营') + '】' + (last.question ? '回答：' + String(last.question).slice(0, 24) : '运营简报'),
          sections: sections.slice(0, 5)
        }
      });
      if (r && r.ok) App.toast('已推送成功，请到' + (names[ch] || ch) + '群确认', 'ok');
      else {
        const msg = (r && (r.error || r.errmsg)) || '未知原因';
        App.toast('推送失败：' + msg, 'error');
        /* 未配置时直接把用户带到配置页，省得自己找 */
        if (/未配置|尚未配置|未通过|未连接/.test(msg) && App.navigateView) {
          setTimeout(function () { App.navigateView('agent-center'); }, 900);
        }
      }
    });
  }

  /* ---------------- 对外 API ---------------- */
  const Panel = {
    render: render,
    st: st,
    save: save,
    bindActions: bindActions,
    /* 发问：先落用户消息并渲染，再调用大模型（带页面真实数据上下文） */
    ask: function (view, text) {
      const s = st(view);
      s.msgs = arr(s.msgs);
      s.msgs.push({ role: 'user', text: text });
      s.running = true;
      s.tab = 'chat';
      s.error = null;
      save();
      App.render();

      const meta = Panel._meta[view] || {};
      /* 收集当前页面真实数据作为上下文；取数失败就传空，不让模型瞎猜 */
      let context = null;
      try {
        context = typeof meta.context === 'function' ? meta.context() : (meta.context || null);
      } catch (e) { context = { 说明: '页面数据读取失败：' + e.message }; }

      return App.call('agent.chat', { view: view, question: text, context: context }, true)
        .then(function (r) {
          s.running = false;
          s.steps = null;   /* 执行结束即收起工作流进度，不留旧进度在界面上 */
          if (!r || !r.ok) {
            s.error = (r && r.error) || '模型调用失败';
            /* 未配置模型时给一条可操作的提示，而不是空白 */
            if (r && r.unavailable) {
              s.msgs.push({ role: 'bot', text: '## 大模型未配置\n请到「模型连接器配置」页填写 API Key 并选择模型，之后我就能基于当前页面数据回答。\n· 配置完成后回到这里可以直接提问；\n· 回答会带上当前页面的真实数据，不会编造数字。' });
              s.error = null;
            }
          } else {
            /* 把真实调用过的工具一起存下来，界面上要让人看见「它确实去查了数据」 */
            s.msgs.push({ role: 'bot', text: r.answer, tools: arr(r.toolCalls) });
            /* 工作空间控制：Agent 说要打开某页 → 前端执行受控导航（不跑任意 JS） */
            runWorkspaceCalls(r.toolCalls);
          }
          save();
          App.renderIf(view);
        })
        .catch(function (e) {
          s.running = false;
          s.steps = null;
          s.error = e.message;
          save();
          App.renderIf(view);
        });
    },
    /* 页面注册自定义上下文（返回可 JSON 序列化的对象） */
    context: function (view, fn) {
      if (!Panel._meta[view]) Panel._meta[view] = {};
      Panel._meta[view].context = fn;
    },
    onAsk: function (view, fn) { Panel._handler[view] = fn; },
    _handler: {},
    nameOf: function (view) { return (Panel._meta[view] || {}).name || ''; },
    meta: function (view, m) {
      Panel._meta[view] = Object.assign(Panel._meta[view] || {}, m);
    },
    _meta: {},
    /* 最近一条 Agent 回答，供推送使用 */
    lastAnswer: function (view) {
      const s = st(view);
      const bot = arr(s.msgs).filter(function (m) { return m.role === 'bot'; }).pop();
      const user = arr(s.msgs).filter(function (m) { return m.role === 'user'; }).pop();
      return { answer: bot ? bot.text : '', question: user ? user.text : '' };
    },
    /* 追加一条 Agent 消息（供页面主动推送结果用） */
    say: function (view, text, opts) {
      const s = st(view);
      s.msgs = arr(s.msgs);
      s.msgs.push({ role: 'bot', text: text });
      if (opts && opts.steps) s.steps = opts.steps;
      save();
      if (opts && opts.render !== false) App.renderIf(view);
    }
  };

  /* ---------------- 拖动分界线调整宽度 / 拖到底收起 ---------------- */
  let drag = null;
  function onDividerDown(e) {
    if (e.button !== undefined && e.button !== 0) return;
    const d = e.target && e.target.closest ? e.target.closest('[data-ap-divider]') : null;
    if (!d) return;
    const layout = d.closest('.ap-layout');
    const panel = layout && layout.querySelector('.ap');
    if (!panel) return;
    e.preventDefault();
    drag = {
      view: d.dataset.apDivider, panel: panel,
      startX: e.clientX, lastX: e.clientX,
      startW: panel.getBoundingClientRect().width || st(d.dataset.apDivider).width
    };
    document.body.classList.add('ap-dragging');
    document.addEventListener('pointermove', onDividerMove);
    document.addEventListener('pointerup', onDividerUp);
    document.addEventListener('pointercancel', onDividerUp);
  }
  function onDividerMove(e) {
    if (!drag) return;
    drag.lastX = e.clientX;
    const raw = drag.startW + (drag.startX - e.clientX);
    if (raw < 180) {
      drag.panel.classList.add('ap-will-close');
      drag.panel.style.width = '180px';
      drag.panel.style.flexBasis = '180px';
      return;
    }
    drag.panel.classList.remove('ap-will-close');
    const width = Math.max(300, Math.min(560, raw));
    drag.panel.style.width = width + 'px';
    drag.panel.style.flexBasis = width + 'px';
  }
  function onDividerUp(e) {
    if (!drag) return;
    const d = drag;
    drag = null;
    document.removeEventListener('pointermove', onDividerMove);
    document.removeEventListener('pointerup', onDividerUp);
    document.removeEventListener('pointercancel', onDividerUp);
    document.body.classList.remove('ap-dragging');
    const endX = e && typeof e.clientX === 'number' ? e.clientX : d.lastX;
    const raw = d.startW + (d.startX - endX);
    const s = st(d.view);
    if (raw < 180) {
      s.open = false;                       /* 分界线拖到最里面：收起为机器人侧边栏 */
      s.width = Math.max(300, d.startW);    /* 记住上次宽度，展开时恢复 */
      save();
      App.render();
      return;
    }
    s.width = Math.max(300, Math.min(560, raw));
    save();
    d.panel.classList.remove('ap-will-close');
    d.panel.style.width = s.width + 'px';
    d.panel.style.flexBasis = s.width + 'px';
  }
  /* 通过事件委托绑定一次，后续重绘不需要重新挂 */
  if (document.addEventListener) document.addEventListener('pointerdown', onDividerDown);

  /* 统一命名空间：app.js 用 ap. 前缀转发到这里，
   * 这样任何页面上的面板按钮都能被分发（不用逐个页面去注册） */
  if (w.Views) {
    w.Views.actions = w.Views.actions || {};
    w.Views.actions.agentPanel = sharedNs();
  }
  w.AgentPanel = Panel;
})(window);
