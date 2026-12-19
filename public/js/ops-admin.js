/* AI 运营管理工作台 · 五个核心页面
 * 1 AI 应用中心维护（与前台应用中心同一套能力清单，另加管理动作）
 * 2 Agent 运行监控（Agent / Skill / 自动化任务是否正常执行）
 * 3 数据中心维护（知识文件、业务数据、提交记录）
 * 4 连接与费用 ROI（模型 / MCP / 办公软件连接、AI 成本与提效）
 * 5 用户权限（谁能用哪些 Agent、Skill 和数据）
 * 所有数据来自服务端真实落库记录，没有数据就显示空态，不编造运行结果。 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  const A = Views.actions.opsAdmin = Views.actions.opsAdmin || {};
  const OA = w.OpsAdmin = w.OpsAdmin || {};
  const S = {
    apps: null, monitor: null, data: null, roi: null, users: null,
    range: '7', dataTab: 'docs', docQ: '', userQ: '', busy: {}
  };
  const esc = function (v) { return App.esc(v); };
  const arr = function (v) { return Array.isArray(v) ? v : []; };

  function head(title, desc, tools) {
    return '<div class="page-head"><div><h1 class="page-title">' + esc(title) + '</h1>' +
      '<p class="page-desc">' + desc + '</p></div>' +
      '<div class="adm-tools">' + (tools || '') + '</div></div>';
  }
  function kpi(ico, label, val, sub, tone) {
    return '<div class="kpi adm-kpi"><div class="kpi-head"><span class="kpi-ico" style="background:' +
      (tone === 'green' ? 'var(--green-light)' : tone === 'red' ? 'var(--red-light)' : tone === 'orange' ? 'var(--orange-light)' : 'var(--primary-light)') +
      ';color:' + (tone === 'green' ? 'var(--green)' : tone === 'red' ? 'var(--red)' : tone === 'orange' ? '#C98612' : 'var(--primary-dark)') +
      '">' + ico + '</span>' + esc(label) + '</div>' +
      '<div class="kpi-val">' + val + '</div><div class="kpi-sub">' + esc(sub || '') + '</div></div>';
  }
  function loading(text) {
    return '<div class="card"><div class="empty">' + esc(text || '正在读取真实数据…') + '</div></div>';
  }
  function emptyBox(title, sub) {
    return '<div class="empty"><div class="empty-title">' + esc(title) + '</div>' +
      (sub ? '<div class="hint" style="margin-top:6px">' + esc(sub) + '</div>' : '') + '</div>';
  }
  function tbl(cols, rows, cls) {
    return '<div class="tbl-wrap"><table class="tbl adm-tbl' + (cls ? ' ' + cls : '') + '"><thead><tr>' +
      cols.map(function (c) { return '<th' + (c.w ? ' style="width:' + c.w + '"' : '') + (c.c ? ' class="adm-c"' : '') + '>' + esc(c.t) + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>';
  }
  function str(x) { return String(x === null || x === undefined ? '' : x); }

  /* ================= 数据加载 ================= */
  const LOADERS = {
    'admin-apps': function (force) {
      if (S.apps && !force) return Promise.resolve();
      return App.call('admin.apps').then(function (r) { if (r.ok) S.apps = r; });
    },
    'admin-monitor': function (force) {
      if (S.monitor && !force) return Promise.resolve();
      return App.call('admin.monitor', { range: S.range }).then(function (r) { if (r.ok) S.monitor = r; });
    },
    'admin-data': function (force) {
      if (S.data && !force) return Promise.resolve();
      return App.call('admin.data').then(function (r) { if (r.ok) S.data = r; });
    },
    'admin-cost': function (force) {
      if (S.roi && !force) return Promise.resolve();
      return App.call('admin.roi', { days: 30 }).then(function (r) { if (r.ok) S.roi = r; });
    },
    'admin-users': function (force) {
      if (S.users && !force) return Promise.resolve();
      return App.call('admin.user.list').then(function (r) { if (r.ok) S.users = r; });
    }
  };
  OA.open = async function (view, force) {
    const fn = LOADERS[view];
    if (!fn) return;
    try { await fn(force); } catch (e) { /* App.call 已提示网络错误 */ }
    if (view === 'admin-apps' && w.AppCenter && w.AppCenter.init) {
      try { await w.AppCenter.init(force); } catch (e) { /* 应用中心自身会展示失败态 */ }
    }
  };
  OA.state = S;

  /* ================= 1. AI 应用中心维护 ================= */
  Views['admin-apps'] = function () {
    const x = S.apps;
    const bar = '<div class="adm-bar">' +
      '<div class="adm-bar-l">' +
      (x
        ? '<b class="adm-bar-n">' + x.stats.online + '</b> 个 Skill 已上线' +
          '<span class="adm-sep">·</span>草稿 ' + x.stats.draft +
          '<span class="adm-sep">·</span>规划 / 停用 ' + x.stats.planned +
          '<span class="adm-sep">·</span>近 7 天运行 ' + x.stats.runs7 + ' 次'
        : '正在统计 Skill 状态…') +
      '</div>' +
      '<div class="adm-bar-r">' +
      '<button class="btn sm" data-act="adm.versions">版本与状态</button>' +
      '<button class="btn sm" data-act="appc.new" data-type="skill">＋ 新建 Skill</button>' +
      '<button class="btn sm primary" data-act="appc.import">⇩ 导入 Skill 包</button>' +
      '</div></div>';
    /* 直接复用前台的 AI 应用中心渲染，保证「和 AI 应用中心一模一样」 */
    const body = (w.Views['ai-apps'] ? w.Views['ai-apps']() : loading('应用中心尚未就绪'));
    return bar + body;
  };

  /* 版本与状态：已上线 Skill 的清单、上下线与版本回退 */
  A['adm.versions'] = function () {
    const x = S.apps;
    if (!x) return App.toast('正在读取 Skill 清单，请稍候', 'error');
    const rows = arr(x.skills).map(function (s) {
      const tone = s.status === 'active' ? 'green' : s.status === 'draft' ? 'orange' : 'gray';
      const name = s.status === 'active' ? '已上线' : s.status === 'draft' ? '草稿' : s.status === 'disabled' ? '已停用' : '规划中';
      const acts = s.status === 'active'
        ? '<button class="btn sm" data-act="adm.skill.off" data-id="' + esc(s.id) + '">下线</button>'
        : (s.runnable || s.status === 'disabled'
          ? '<button class="btn sm" data-act="adm.skill.on" data-id="' + esc(s.id) + '">上线</button>'
          : '<span class="hint">未接执行器</span>');
      return '<tr><td><b>' + esc(s.name) + '</b><div class="hint">' + esc(s.id) + '</div></td>' +
        '<td>v' + esc(s.version) + '</td>' +
        '<td>' + App.badge(name, tone) + '</td>' +
        '<td>' + esc(s.categoryName || s.category || '—') + '</td>' +
        '<td>' + (s.deps || 0) + ' 项</td>' +
        '<td>' + (s.versions.length ? s.versions.length + ' 个历史版本' : '—') + '</td>' +
        '<td>' + esc(App.date(s.updatedAt)) + '</td>' +
        '<td>' + acts + '</td></tr>';
    }).join('');
    App.modal({
      title: 'Skill 版本与上线状态（' + arr(x.skills).length + '）', cls: 'wide',
      body: '<div class="notice">上线前会真实运行一次做校验，可能消耗西柚积分；下线立即停止被 Agent 调用。内置 Skill 的版本随工作台发布，自定义 Skill 保留最近 20 个版本可回退。</div>' +
        '<div class="adm-scroll">' + tbl([
          { t: 'Skill', w: '30%' }, { t: '版本' }, { t: '状态' }, { t: '分类' }, { t: '依赖' }, { t: '历史' }, { t: '更新时间' }, { t: '操作' }
        ], rows) + '</div>',
      footer: '<button class="btn" data-act="modal-close">关闭</button>'
    });
  };

  A['adm.skill.on'] = async function (ds) {
    const id = ds.id;
    const g = await App.call('app.get', { id: id });
    if (!g.ok) return App.toast(g.error || '读取应用失败', 'error');
    if (!g.app.invoke) return App.toast('该 Skill 还没有绑定可执行工具，上线后也无法运行，请先在应用中心编辑并绑定工具', 'error');
    if (!w.confirm('上线前会真实运行一次校验，可能消耗西柚积分。确认上线「' + g.app.name + '」？')) return;
    App.toast('正在测试运行…');
    const t = await App.call('app.test', { id: id, params: {}, approved: true });
    if (!t.ok) return App.toast('测试未通过，未上线：' + (t.error || ''), 'error');
    const r = await App.call('app.status', { id: id, status: 'active' });
    if (!r.ok) return App.toast(r.error || '上线失败', 'error');
    App.toast('已上线：' + g.app.name, 'ok');
    await OA.open('admin-apps', true); App.render();
  };
  A['adm.skill.off'] = async function (ds) {
    const x = S.apps && arr(S.apps.skills).find(function (s) { return s.id === ds.id; });
    if (!w.confirm('下线后 Agent 无法再调用「' + ((x && x.name) || ds.id) + '」，历史运行记录保留。确认下线？')) return;
    const r = await App.call('app.status', { id: ds.id, status: 'disabled' });
    if (!r.ok) return App.toast(r.error || '下线失败', 'error');
    App.toast('已下线', 'ok');
    await OA.open('admin-apps', true); App.render();
  };

  /* ================= 2. Agent 运行监控 ================= */
  Views['admin-monitor'] = function () {
    const x = S.monitor;
    const tools = '<select class="input adm-sel" data-field="admRange">' +
      arr(x && x.ranges || []).map(function (r) {
        return '<option value="' + esc(r.key) + '"' + (S.range === r.key ? ' selected' : '') + '>' + esc(r.name) + '</option>';
      }).join('') + '</select>' +
      '<button class="btn sm" data-act="adm.refresh">↻ 刷新</button>';
    if (!x) return head('Agent 运行监控', '正在读取 Agent、Skill 与自动化任务的真实执行记录…', tools) + loading();
    const st = x.stats;

    const alertHtml = x.alerts.length ? x.alerts.map(function (a) {
      const tone = a.level === 'err' ? 'red' : a.level === 'warn' ? 'orange' : 'blue';
      const ico = a.level === 'err' ? '✕' : a.level === 'warn' ? '!' : 'i';
      return '<div class="adm-alert ' + tone + '"><span class="adm-alert-i">' + ico + '</span><span>' + esc(a.text) + '</span>' +
        (a.target ? '<button class="btn sm ghost" data-act="nav-view" data-view="' + esc(a.target) + '">去处理</button>' : '') + '</div>';
    }).join('') : '<div class="adm-alert green"><span class="adm-alert-i">✓</span><span>当前没有发现异常：依赖齐全、最近执行没有失败</span></div>';

    const agentRows = x.agents.map(function (a) {
      const tone = a.level === 'ok' ? 'green' : a.level === 'err' ? 'red' : a.level === 'idle' ? 'gray' : 'orange';
      return '<tr><td><div class="adm-agent"><span class="adm-agent-ico t-' + esc(a.tone || 'purple') + '">' + esc(a.icon || '◆') + '</span>' +
        '<div><b>' + esc(a.name) + '</b><div class="hint">' + esc(a.role || '') + '</div></div></div></td>' +
        '<td class="adm-c">' + a.skills + (a.missing ? ' <span class="chip red">缺 ' + a.missing + '</span>' : '') + '</td>' +
        '<td class="adm-c">' + a.automationsOn + ' / ' + a.automations + '</td>' +
        '<td>' + esc(a.modelName) + (a.modelOk ? '' : ' <span class="chip red">不可用</span>') + '</td>' +
        '<td>' + esc(a.lastAt ? App.date(a.lastAt) : '从未运行') + '</td>' +
        '<td>' + App.badge(a.stateText, tone) + '</td>' +
        '<td><button class="btn sm" data-act="adm.agent" data-key="' + esc(a.key) + '">详情</button></td></tr>';
    }).join('');

    const autoRows = x.automations.length ? x.automations.map(function (r) {
      const tone = !r.enabled ? 'gray' : r.lastStatus === 'failed' ? 'red' : r.lastStatus === 'done' ? 'green' : 'orange';
      const txt = !r.enabled ? '已停用' : r.lastStatus === 'failed' ? '上次失败' : r.lastStatus === 'done' ? '执行成功' : '待运行';
      return '<tr><td><b>' + esc(r.name) + '</b><div class="hint">' + esc(r.agentName) + (r.skillName ? ' · ' + esc(r.skillName) : '') + '</div></td>' +
        '<td>' + esc(r.trigger) + '</td>' +
        '<td>' + esc(r.nextRun || '—') + '</td>' +
        '<td>' + esc(r.lastAt ? App.date(r.lastAt) : '—') + '</td>' +
        '<td>' + App.badge(txt, tone) + '</td>' +
        '<td>' + (r.lastError ? '<span class="adm-err-t" title="' + esc(r.lastError) + '">' + esc(str(r.lastError).slice(0, 24)) + '</span>' : '—') + '</td></tr>';
    }).join('') : '<tr><td colspan="6">' + emptyBox('还没有配置自动化任务', '到「Agent 管理中心 → 自动化工作」新建定时或触发规则；服务关闭期间不会执行。') + '</td></tr>';

    const runRows = x.runs.length ? x.runs.slice(0, 24).map(function (r) {
      return '<tr><td>' + esc(App.date(r.at)) + '</td>' +
        '<td>' + esc(r.actor || '—') + '</td>' +
        '<td>' + esc(r.sourceName || '') + '</td>' +
        '<td>' + esc(r.agentName || '—') + '</td>' +
        '<td><div class="adm-run-t">' + esc(r.title || '') + '</div><div class="hint">' + esc(str(r.summary).slice(0, 70)) + '</div></td>' +
        '<td>' + App.badge(r.result, r.tone === 'red' ? 'red' : 'green') + '</td>' +
        '<td>' + (r.durationMs ? (r.durationMs / 1000).toFixed(1) + 's' : '—') + '</td></tr>';
    }).join('') : '<tr><td colspan="7">' + emptyBox('近 ' + (x.range === 'today' ? '今天' : x.range === 'all' ? '一段时间' : ' ' + x.range + ' 天') + '还没有执行记录', '在任意页面发起一次 AI 任务或运行一个应用，这里会出现真实记录。') + '</td></tr>';

    const inspectRows = x.inspectRuns.length ? x.inspectRuns.map(function (r) {
      const okAll = r.failed === 0;
      return '<tr><td>' + esc(App.date(r.at)) + '</td><td>' + esc(r.trigger === 'manual' ? '手动' : r.trigger) + '</td>' +
        '<td>' + r.ok + ' / ' + r.total + '</td><td>' + App.badge(okAll ? '全部成功' : '失败 ' + r.failed, okAll ? 'green' : 'orange') + '</td>' +
        '<td>' + (r.durationMs ? (r.durationMs / 1000).toFixed(1) + 's' : '—') + '</td></tr>';
    }).join('') : '<tr><td colspan="5">' + emptyBox('还没有巡检记录', '到「我的 ASIN 巡检」点一次「立刻巡检」。') + '</td></tr>';

    const groupRows = x.groups.length ? x.groups.map(function (g) {
      return '<tr><td><b>' + esc(g.name) + '</b><div class="hint">' + g.competitors + ' 个竞品</div></td>' +
        '<td>' + App.badge(g.auto ? '自动执行' : '手动', g.auto ? 'green' : 'gray') + '</td>' +
        '<td>' + esc(App.date(g.lastAt)) + '</td></tr>';
    }).join('') : '<tr><td colspan="3">' + emptyBox('还没有监控组') + '</td></tr>';

    return head('Agent 运行监控', '看每个 Agent、Skill 与自动化任务是不是真的在跑：依赖是否齐、最近一次成功还是失败、失败原因是什么。', tools) +
      '<div class="kpis adm-kpis">' +
      kpi('◆', 'Agent 正常', st.agentsOk + '<span class="adm-of">/' + st.agents + '</span>', st.agentsWarn ? st.agentsWarn + ' 个待处理' : '全部正常', st.agentsWarn ? 'orange' : 'green') +
      kpi('◇', 'Skill 总数', st.skills, st.automationsOn + ' 条自动化在用') +
      kpi('↻', '自动化任务', st.automationsOn + '<span class="adm-of">/' + st.automations + '</span>', '启用 / 总数') +
      kpi('✓', '周期内执行', st.runs, '失败 ' + st.failed + ' 次', st.failed ? 'orange' : 'green') +
      kpi('%', '失败率', st.failRate + '%', '真实执行统计', st.failRate > 10 ? 'red' : 'green') +
      kpi('✦', 'Token 用量', (st.tokens || 0).toLocaleString('zh-CN'), '模型真实返回') +
      '</div>' +
      '<div class="adm-grid">' +
      '<div class="adm-col">' +
      '<section class="card"><div class="card-head"><span class="card-title">Agent 运行状态</span>' +
      '<span class="card-tools"><button class="btn sm" data-act="nav-view" data-view="agent-center">打开 Agent 管理中心</button></span></div>' +
      tbl([{ t: 'Agent', w: '26%' }, { t: '技能', w: '7%', c: 1 }, { t: '自动化', w: '8%', c: 1 }, { t: '使用模型' }, { t: '最近执行' }, { t: '状态' }, { t: '' }], agentRows) + '</section>' +
      '<section class="card adm-mt"><div class="card-head"><span class="card-title">自动化任务</span>' +
      '<span class="card-tools"><span class="hint">定时规则依赖常驻服务，关闭期间不补跑</span></span></div>' +
      tbl([{ t: '规则', w: '30%' }, { t: '触发方式' }, { t: '下次' }, { t: '上次' }, { t: '结果' }, { t: '错误' }], autoRows) + '</section>' +
      '<section class="card adm-mt"><div class="card-head"><span class="card-title">最近执行（' + (x.range === 'all' ? '全部' : x.range === 'today' ? '今天' : '近 ' + x.range + ' 天') + '）</span>' +
      '<span class="card-tools"><button class="btn sm" data-act="nav-view" data-view="ai-logs">完整日志</button></span></div>' +
      tbl([{ t: '时间' }, { t: '使用人' }, { t: '来源' }, { t: 'Agent' }, { t: '做了什么', w: '30%' }, { t: '结果' }, { t: '耗时' }], runRows) + '</section>' +
      '</div>' +
      '<div class="adm-col adm-col-side">' +
      '<section class="card"><div class="card-head"><span class="card-title">异常与提醒（' + x.alerts.length + '）</span></div>' +
      '<div class="adm-alerts">' + alertHtml + '</div></section>' +
      '<section class="card adm-mt"><div class="card-head"><span class="card-title">巡检执行记录</span></div>' +
      tbl([{ t: '时间' }, { t: '触发' }, { t: '成功 / 总数' }, { t: '结果' }, { t: '耗时' }], inspectRows) + '</section>' +
      '<section class="card adm-mt"><div class="card-head"><span class="card-title">竞品监控组</span></div>' +
      tbl([{ t: '监控组' }, { t: '执行方式' }, { t: '最近采集' }], groupRows) + '</section>' +
      '</div></div>' +
      '<div class="adm-foot-note">' + esc(x.note) + '</div>';
  };

  A['adm.refresh'] = async function () {
    const v = App.view;
    App.toast('正在刷新…');
    await OA.open(v, true);
    App.render();
    App.toast('已刷新', 'ok');
  };
  A['adm.agent'] = function (ds) {
    const a = S.monitor && arr(S.monitor.agents).find(function (x) { return x.key === ds.key; });
    if (!a) return;
    const x = S.monitor;
    const autos = arr(x.automations).filter(function (r) { return r.agentKey === a.key; });
    const runs = arr(x.runs).filter(function (r) { return r.agentKey === a.key; }).slice(0, 8);
    const body = '<div class="adm-agent-big"><span class="adm-agent-ico t-' + esc(a.tone || 'purple') + ' lg">' + esc(a.icon || '◆') + '</span>' +
      '<div><b>' + esc(a.name) + '</b><div class="hint">' + esc(a.role || '') + '</div></div>' +
      '<div class="adm-agent-badges">' + App.badge(a.stateText, a.level === 'ok' ? 'green' : a.level === 'err' ? 'red' : 'orange') + '</div></div>' +
      '<dl class="kv"><dt>技能</dt><dd>' + a.skills + ' 个绑定（缺依赖 ' + a.missing + '）</dd>' +
      '<dt>自动化</dt><dd>' + a.automationsOn + ' / ' + a.automations + ' 启用</dd>' +
      '<dt>使用模型</dt><dd>' + esc(a.modelName) + (a.modelOk ? '' : '（当前不可用）') + '</dd>' +
      '<dt>最近执行</dt><dd>' + esc(a.lastAt ? App.date(a.lastAt) : '从未运行') + ' ' + esc(a.lastResult || '') + '</dd></dl>' +
      '<div class="sec-title">自动化规则</div>' +
      (autos.length ? autos.map(function (r) {
        return '<div class="form-row"><b>' + esc(r.name) + '</b><div class="hint">' + esc(r.trigger) + ' · 下次 ' + esc(r.nextRun || '—') +
          ' · 上次 ' + esc(r.lastStatus || '未运行') + '</div></div>';
      }).join('') : '<div class="hint">该 Agent 没有配置自动化规则</div>') +
      '<div class="sec-title">最近执行</div>' +
      (runs.length ? runs.map(function (r) {
        return '<div class="form-row"><b>' + esc(r.title || '') + '</b><div class="hint">' + esc(App.date(r.at)) + ' · ' + esc(r.result) +
          ' · ' + esc(str(r.summary).slice(0, 80)) + '</div></div>';
      }).join('') : '<div class="hint">周期内没有执行记录</div>');
    App.modal({ title: 'Agent 运行详情 · ' + a.name, cls: 'wide', body: body,
      footer: '<button class="btn" data-act="modal-close">关闭</button>' +
        '<button class="btn primary" data-act="nav-view" data-view="agent-center">去管理这个 Agent</button>' });
  };

  /* 数据资产概览：知识文件为空时也能看到业务数据在哪些库里 */
  function assetsCard(x) {
    const list = arr(x.assets);
    if (!list.length) return '';
    return '<section class="card adm-mt"><div class="card-head"><span class="card-title">数据资产（来自数据中心）</span>' +
      '<span class="card-tools"><span class="hint">业务页面引用同一份数据，不重复录入</span></span></div>' +
      '<div class="adm-assets">' + list.map(function (a) {
        return '<div class="adm-asset"><div class="adm-asset-h"><b>' + esc(a.name) + '</b>' +
          App.badge(a.real ? (a.count || 0) + ' 条' : '未接入', a.real ? 'green' : 'gray') + '</div>' +
          '<div class="hint">' + esc(a.desc || '') + '</div>' +
          '<div class="adm-asset-f">' + esc(a.fields || '') + '</div></div>';
      }).join('') + '</div></section>';
  }

  /* ================= 3. 数据中心维护 ================= */
  Views['admin-data'] = function () {
    const x = S.data;
    const tools = '<button class="btn sm" data-act="nav-view" data-view="data">打开数据中心</button>' +
      '<button class="btn sm" data-act="adm.refresh">↻ 刷新</button>';
    if (!x) return head('数据中心维护', '正在读取知识文件与业务数据…', tools) + loading();
    const st = x.stats;
    const q = S.docQ.toLowerCase();
    const docs = arr(x.docs).filter(function (d) { return !q || (d.name + ' ' + d.kind).toLowerCase().indexOf(q) >= 0; });
    const docRows = docs.length ? docs.map(function (d) {
      const tone = d.status === 'indexed' ? 'green' : 'orange';
      return '<tr><td><b>' + esc(d.name) + '</b><div class="hint">' + esc(d.kind) + (d.truncated ? ' · 已截断' : '') + '</div></td>' +
        '<td>' + (d.size ? (d.size / 1024).toFixed(0) + ' KB' : '—') + '</td>' +
        '<td>' + d.chunkCount + '</td>' +
        '<td>' + App.badge(d.status === 'indexed' ? '已索引' : '已存未解析', tone) + '</td>' +
        '<td>' + esc(App.date(d.uploadedAt)) + '</td>' +
        '<td><button class="btn sm" data-act="adm.doc.view" data-id="' + esc(d.id) + '">查看</button> ' +
        '<button class="btn sm danger" data-act="adm.doc.del" data-id="' + esc(d.id) + '" data-name="' + esc(d.name) + '">删除</button></td></tr>';
    }).join('') : '<tr><td colspan="6">' + emptyBox('还没有知识文件', '到「数据中心 → 知识库」上传 TXT / MD / CSV / XLSX / DOCX；上传后这里能看到文件、切片与索引状态。') + '</td></tr>';

    const bizRows = x.business.map(function (b) {
      return '<tr><td><b>' + esc(b.name) + '</b><div class="hint">' + esc(b.owner) + '</div></td>' +
        '<td class="adm-num">' + b.count.toLocaleString('zh-CN') + '</td><td>' + esc(b.unit) + '</td>' +
        '<td>' + (b.count ? App.badge('有数据', 'green') : App.badge('空', 'gray')) + '</td></tr>';
    }).join('');

    const subRows = arr(x.submissions).length ? x.submissions.map(function (s) {
      return '<tr><td>' + esc(App.date(s.at)) + '</td><td>' + esc(s.who) + '</td>' +
        '<td>' + App.badge(s.kind, 'blue') + '</td><td>' + esc(s.what) + '</td></tr>';
    }).join('') : '<tr><td colspan="4">' + emptyBox('还没有提交记录', '上传知识文件、新建选品项目或执行竞品采集后，这里会按时间列出。') + '</td></tr>';

    const tabs = [['docs', '知识文件'], ['business', '业务数据'], ['subs', '提交记录']];
    const body = S.dataTab === 'business'
      ? '<section class="card"><div class="card-head"><span class="card-title">业务数据（' + st.business.toLocaleString('zh-CN') + ' 条）</span></div>' + tbl([{ t: '数据资产', w: '40%' }, { t: '数量' }, { t: '单位' }, { t: '状态' }], bizRows) + '</section>'
      : S.dataTab === 'subs'
        ? '<section class="card"><div class="card-head"><span class="card-title">提交记录（' + st.submissions + '）</span></div>' + tbl([{ t: '时间' }, { t: '提交人' }, { t: '类型' }, { t: '内容' }], subRows) + '</section>'
        : '<section class="card"><div class="card-head"><span class="card-title">知识文件（' + st.docs + '）</span>' +
          '<span class="card-tools"><input class="input adm-search" data-field="admDocQ" placeholder="搜索文件名…" value="' + esc(S.docQ) + '" />' +
          '<button class="btn sm primary" data-act="nav-view" data-view="data">上传文件</button></span></div>' +
          tbl([{ t: '文件', w: '34%' }, { t: '大小' }, { t: '片段' }, { t: '状态' }, { t: '上传时间' }, { t: '操作' }], docRows) + '</section>' +
          assetsCard(x);

    return head('数据中心维护', '每一个提交上来的资料都在这里：知识文件、业务数据、谁在什么时候提交了什么，可直接删除或回到数据中心继续维护。', tools) +
      '<div class="kpis adm-kpis">' +
      kpi('▤', '知识文件', st.docs, st.folders + ' 个文件夹') +
      kpi('◈', '可检索片段', st.chunks, '已索引 ' + st.indexed) +
      kpi('◎', '业务数据', st.business.toLocaleString('zh-CN'), '条真实记录', 'green') +
      kpi('⇧', '提交记录', st.submissions, '按时间归档') +
      kpi('◱', '占用空间', st.sizeKb + ' KB', '知识文件合计') +
      '</div>' +
      '<div class="daily-tabs adm-tabs">' + tabs.map(function (t) {
        return '<button class="daily-tab' + (S.dataTab === t[0] ? ' active' : '') + '" data-act="adm.doc.tab" data-v="' + t[0] + '">' + t[1] + '</button>';
      }).join('') + '</div>' + body +
      '<div class="adm-foot-note">' + esc(x.note) + '</div>';
  };

  A['adm.doc.tab'] = function (ds) { S.dataTab = ds.v; App.render(); };
  A['adm.doc.view'] = async function (ds) {
    const r = await App.call('kb.doc.get', { id: ds.id });
    if (!r.ok) return App.toast(r.error || '读取失败', 'error');
    const chunks = arr(r.chunks).slice(0, 6);
    App.modal({ title: r.doc.name, cls: 'wide',
      body: '<dl class="kv"><dt>类型</dt><dd>' + esc(r.doc.kind) + '</dd><dt>大小</dt><dd>' +
        (r.doc.size ? (r.doc.size / 1024).toFixed(1) + ' KB' : '—') + '</dd><dt>切片</dt><dd>' + arr(r.chunks).length + ' 段</dd>' +
        '<dt>状态</dt><dd>' + esc(r.doc.status) + '</dd><dt>上传时间</dt><dd>' + esc(App.date(r.doc.uploadedAt)) + '</dd></dl>' +
        '<div class="sec-title">内容预览</div>' +
        (chunks.length ? chunks.map(function (c) { return '<div class="form-row"><div class="hint">#' + c.index + '</div>' + esc(str(c.text).slice(0, 300)) + '</div>'; }).join('')
          : '<div class="hint">该文件已存但未解析出文本，无法预览。</div>'),
      footer: '<button class="btn" data-act="modal-close">关闭</button>' });
  };
  A['adm.doc.del'] = async function (ds) {
    if (!w.confirm('删除「' + (ds.name || ds.id) + '」后不可恢复，确认删除？')) return;
    const r = await App.call('kb.doc.remove', { id: ds.id });
    if (!r.ok) return App.toast(r.error || '删除失败', 'error');
    App.toast('已删除', 'ok');
    await OA.open('admin-data', true); App.render();
  };

  /* ================= 4. 连接与费用 ROI ================= */
  /* 连接与费用 ROI：改名为 admin-cost，把 admin-roi 让给创作者平台管理中心 */
  Views['admin-cost'] = function () {
    const x = S.roi;
    const tools = '<button class="btn sm" data-act="nav-view" data-view="modelconfig">管理连接</button>' +
      '<button class="btn sm" data-act="adm.refresh">↻ 刷新</button>';
    if (!x) return head('连接与费用 ROI', '正在读取模型、MCP、办公软件连接与真实用量…', tools) + loading();
    const st = x.stats;

    const modelRows = x.models.length ? x.models.map(function (m) {
      const tone = m.enabled && m.configured && m.status === 'available' ? 'green' : m.configured ? 'orange' : 'gray';
      return '<tr><td><b>' + esc(m.name) + '</b><div class="hint">' + esc(m.provider) + ' · ' + esc(m.model) + '</div></td>' +
        '<td>' + esc(arr(m.purposes).join('、') || '—') + '</td>' +
        '<td>' + App.badge(tone === 'green' ? '可用' : tone === 'orange' ? '待验证' : '未配置', tone) + '</td>' +
        '<td>' + (m.isDefault ? App.badge('默认', 'purple') : '—') + '</td></tr>';
    }).join('') : '<tr><td colspan="4">' + emptyBox('还没有接入模型', '到「模型连接器配置」填写供应商与 API Key。') + '</td></tr>';

    const mcpRows = x.mcps.length ? x.mcps.map(function (m) {
      const ok = /^(connected|available)$/.test(str(m.status));
      return '<tr><td><b>' + esc(m.name) + '</b><div class="hint">' + esc(m.endpoint) + '</div></td>' +
        '<td>' + esc(m.transport || '—') + '</td><td>' + (m.tools || 0) + ' 个工具</td>' +
        '<td>' + App.badge(ok ? '已连接' : '异常', ok ? 'green' : 'red') + '</td></tr>';
    }).join('') : '<tr><td colspan="4">' + emptyBox('还没有 MCP 连接') + '</td></tr>';

    const officeRows = x.platforms.map(function (p) {
      const lp = p.lastPush;
      return '<tr><td><b>' + esc(p.name) + '</b><div class="hint">' + esc(p.modeName) + '</div></td>' +
        '<td>' + esc(p.target || '未设置') + '</td>' +
        '<td>' + App.badge(p.connected ? '已连接' : '未连接', p.connected ? 'green' : 'orange') + '</td>' +
        '<td>' + (lp ? esc(App.date(lp.at)) + ' · ' + (lp.ok ? '平台已接受' : '失败') : '无记录') + '</td></tr>';
    }).join('');

    const agentRows = x.agentUsage.length ? x.agentUsage.map(function (a) {
      return '<tr><td><b>' + esc(a.name) + '</b></td><td class="adm-num">' + a.calls + '</td>' +
        '<td class="adm-num">' + a.tokens.toLocaleString('zh-CN') + '</td>' +
        '<td>' + (a.fails ? App.badge('失败 ' + a.fails, 'red') : App.badge('正常', 'green')) + '</td></tr>';
    }).join('') : '<tr><td colspan="4">' + emptyBox('近 ' + x.days + ' 天没有模型调用', '发起一次 AI 对话或诊断后会记录真实 token 用量。') + '</td></tr>';

    return head('连接与费用 ROI', '模型、MCP、办公软件是否连上；AI 用了多少 tokens、折算多少钱、省下多少人工。', tools) +
      '<div class="kpis adm-kpis">' +
      kpi('◉', '模型可用', st.modelsOk + '<span class="adm-of">/' + st.modelsTotal + '</span>', '可调用的文本模型', st.modelsOk ? 'green' : 'red') +
      kpi('☍', 'MCP 连接', st.mcpOk + '<span class="adm-of">/' + st.mcpTotal + '</span>', st.mcpTools + ' 个可用工具') +
      kpi('✉', '办公软件', st.officeOk + '<span class="adm-of">/' + st.officeTotal + '</span>', '已连接渠道', st.officeOk ? 'green' : 'orange') +
      kpi('✦', 'Token 用量', st.tokens.toLocaleString('zh-CN'), '近 ' + x.days + ' 天 · ' + st.calls + ' 次调用') +
      kpi('¥', '模型成本', '¥' + st.modelCost, '按填写单价估算', 'orange') +
      kpi('⏱', '节省工时', (st.savedMin / 60).toFixed(1) + 'h', '≈ ¥' + st.savedYuan + (st.roiX ? ' · ROI ' + st.roiX + 'x' : ''), 'green') +
      '</div>' +
      '<div class="adm-grid">' +
      '<div class="adm-col">' +
      '<section class="card"><div class="card-head"><span class="card-title">模型连接</span>' +
      '<span class="card-tools"><button class="btn sm" data-act="nav-view" data-view="modelconfig">添加 / 测试</button></span></div>' +
      tbl([{ t: '模型', w: '32%' }, { t: '用途' }, { t: '状态' }, { t: '默认' }], modelRows) + '</section>' +
      '<section class="card adm-mt"><div class="card-head"><span class="card-title">MCP 能力</span></div>' +
      tbl([{ t: '服务', w: '40%' }, { t: '传输' }, { t: '工具' }, { t: '状态' }], mcpRows) + '</section>' +
      '<section class="card adm-mt"><div class="card-head"><span class="card-title">办公软件推送</span></div>' +
      tbl([{ t: '平台' }, { t: '接收对象' }, { t: '状态' }, { t: '最近推送' }], officeRows) + '</section>' +
      '<section class="card adm-mt"><div class="card-head"><span class="card-title">按 Agent 的用量</span></div>' +
      tbl([{ t: 'Agent', w: '40%' }, { t: '调用次数' }, { t: 'Tokens' }, { t: '结果' }], agentRows) + '</section>' +
      '</div>' +
      '<div class="adm-col adm-col-side">' +
      '<section class="card"><div class="card-head"><span class="card-title">费用与提效口径</span></div>' +
      '<div class="adm-form">' +
      '<label>输入单价（元 / 百万 tokens）<input class="input" data-field="roiInput" type="number" min="0" step="0.1" value="' + x.pricing.inputPerM + '"></label>' +
      '<label>输出单价（元 / 百万 tokens）<input class="input" data-field="roiOutput" type="number" min="0" step="0.1" value="' + x.pricing.outputPerM + '"></label>' +
      '<label>一次 AI 任务替代人工（分钟）<input class="input" data-field="roiMinutes" type="number" min="0" step="1" value="' + x.pricing.minutesPerTask + '"></label>' +
      '<label>人力成本（元 / 小时）<input class="input" data-field="roiRate" type="number" min="0" step="1" value="' + x.pricing.hourlyRate + '"></label>' +
      '<button class="btn primary" data-act="adm.pricing.save">保存口径</button>' +
      '</div>' +
      '<div class="hint" style="padding:0 13px 13px">' + esc(x.note) + '</div></section>' +
      '<section class="card adm-mt"><div class="card-head"><span class="card-title">这次统计里的事实</span></div>' +
      '<dl class="kv adm-kv"><dt>调用次数</dt><dd>' + st.calls + ' 次（失败 ' + st.fails + '）</dd>' +
      '<dt>平均耗时</dt><dd>' + (st.avgMs || 0) + ' ms</dd>' +
      '<dt>输入 / 输出 tokens</dt><dd>' + (st.inTok || 0).toLocaleString('zh-CN') + ' / ' + (st.outTok || 0).toLocaleString('zh-CN') + '</dd>' +
      '<dt>成功 AI 任务</dt><dd>' + st.tasks + ' 个</dd></dl></section>' +
      '</div></div>';
  };

  A['adm.pricing.save'] = async function () {
    const g = function (n) { const el = document.querySelector('[data-field="' + n + '"]'); return el ? el.value : ''; };
    const r = await App.call('admin.roi.pricing.save', {
      inputPerM: g('roiInput'), outputPerM: g('roiOutput'),
      minutesPerTask: g('roiMinutes'), hourlyRate: g('roiRate')
    });
    if (!r.ok) return App.toast(r.error || '保存失败', 'error');
    App.toast('口径已保存，成本与提效按新单价重算', 'ok');
    await OA.open('admin-cost', true); App.render();
  };

  /* ================= 5. 用户权限 ================= */
  Views['admin-users'] = function () {
    /* 授权已独立为单独页面 /grant.html：管理台只保留入口，不再内嵌授权表单 */
    const gstat = S.users && S.users.stats ? S.users.stats : null;
    const gtools = '<button class="btn sm" data-act="nav-view" data-view="agent-center">查看 Agent 权限绑定</button>' +
      '<button class="btn sm primary" data-act="adm.openGrant">打开授权中心 ↗</button>';
    const gsummary = gstat
      ? '<div class="kpis adm-kpis">' +
        kpi('◎', '全部账号', gstat.total, '') + kpi('✓', '正常使用', gstat.active, '', 'green') +
        kpi('◇', '运营成员', gstat.ops, '') + kpi('✦', '管理员', gstat.admin, '', 'orange') + '</div>'
      : loading();
    return head('成员与权限', '授权中心已独立成单独页面，与运营工作台完全隔离。给成员开账号、发权限、导出清单都在那里完成。', gtools) +
      gsummary +
      '<section class="card adm-mt"><div class="card-head"><span class="card-title">授权中心</span></div>' +
      '<div style="padding:30px;text-align:center">' +
      '<div style="font-size:42px;line-height:1;margin-bottom:12px;color:var(--primary,#7872F6)">✦</div>' +
      '<h3 style="margin:0 0 8px;font-size:18px">成员账号与权限，已搬到独立页面</h3>' +
      '<p class="hint" style="max-width:560px;margin:0 auto 18px">' +
      '只有创作者（AI 管理员）能打开；运营账号无法访问。支持单个新建、批量导入、一键复制账号凭证发给对方、导出账号清单。' +
      '</p>' +
      '<button class="btn primary" data-act="adm.openGrant">打开授权中心 ↗</button>' +
      '<div class="hint" style="margin-top:14px">如需查看每个 Agent 授权给了谁，可用右上角「查看 Agent 权限绑定」。</div>' +
      '</div></section>';
    /* 旧授权表单代码保留但不渲染 */
    const x = S.users;
    const tools = '<button class="btn sm" data-act="nav-view" data-view="agent-center">查看 Agent 权限绑定</button>' +
      '<button class="btn sm primary" data-act="adm.user.new">＋ 新建用户</button>';
    if (!x) return head('用户权限', '正在读取账号与授权范围…', tools) + loading();
    const st = x.stats;
    const q = S.userQ.toLowerCase();
    const rows = arr(x.users).filter(function (u) {
      return !q || (u.name + ' ' + u.username + ' ' + u.email + ' ' + u.phone + ' ' + u.roleName).toLowerCase().indexOf(q) >= 0;
    }).map(function (u) {
      const perms = u.perms || {};
      const all = function (k) { return arr(perms[k]).indexOf('*') >= 0; };
      const scope = function (k, cat) { return all(k) ? '全部' : arr(perms[k]).length + ' / ' + cat + ' 项'; };
      const online = u.sessionAt && (Date.now() - new Date(u.sessionAt).getTime() < 30 * 60000);
      return '<tr><td><div class="adm-user"><span class="adm-avatar">' + esc(str(u.name).slice(0, 1)) + '</span>' +
        '<div><b>' + esc(u.name) + '</b><div class="hint">' + esc(u.title || '—') + '</div></div></div></td>' +
        '<td>' + esc(u.email || '—') + '<div class="hint">' + (u.username ? esc(u.username) + ' · ' : '') + esc(u.phone || '未绑手机') + '</div></td>' +
        '<td>' + App.badge(u.roleName, u.role === 'admin' ? 'purple' : 'blue') + '</td>' +
        '<td>' + esc(scope('agents', x.catalog.agents.length)) + '</td>' +
        '<td>' + esc(scope('skills', x.catalog.skills.length)) + '</td>' +
        '<td>' + esc(scope('data', x.catalog.data.length)) + '</td>' +
        '<td>' + (u.status === 'active' ? App.badge(online ? '在线' : '可登录', online ? 'green' : 'gray') : App.badge('已停用', 'red')) + '</td>' +
        '<td>' + esc(u.lastLoginAt ? App.date(u.lastLoginAt) : '从未登录') + '</td>' +
        '<td><button class="btn sm" data-act="adm.user.edit" data-id="' + esc(u.id) + '">编辑</button> ' +
        '<button class="btn sm" data-act="adm.user.toggle" data-id="' + esc(u.id) + '">' + (u.status === 'active' ? '停用' : '启用') + '</button>' +
        (u.id === (x.me && x.me.id) ? '' : ' <button class="btn sm danger" data-act="adm.user.del" data-id="' + esc(u.id) + '" data-name="' + esc(u.name) + '">删除</button>') +
        '</td></tr>';
    }).join('');

    /* 权限矩阵：每个 Agent 授权给了谁 */
    const matrix = arr(x.catalog.agents).map(function (a) {
      const who = arr(x.users).filter(function (u) { return arr((u.perms || {}).agents).indexOf('*') >= 0 || arr((u.perms || {}).agents).indexOf(a.key) >= 0; });
      return '<tr><td><b>' + esc(a.name) + '</b><div class="hint">' + esc(a.key) + '</div></td>' +
        '<td>' + (who.length ? who.map(function (u) { return '<span class="adm-tag">' + esc(u.name) + '</span>'; }).join('') : '<span class="hint">未授权给任何运营</span>') + '</td>' +
        '<td class="adm-num">' + who.length + '</td></tr>';
    }).join('');

    return head('用户权限', '管谁能登录、能进哪个工作台、能用哪些 Agent / Skill / 数据。前台页面不会显示权限标签。', tools) +
      '<div class="kpis adm-kpis">' +
      kpi('◎', '账号总数', st.total, st.online + ' 个有活跃会话') +
      kpi('✓', '正常可用', st.active, '未停用', 'green') +
      kpi('◇', '运营账号', st.ops, '进入运营工作台') +
      kpi('✦', '管理账号', st.admin, '进入管理工作台', 'orange') +
      kpi('◷', '最近活跃', st.online, '30 分钟内有会话') +
      '</div>' +
      '<div class="adm-grid adm-grid-wide">' +
      '<div class="adm-col">' +
      '<section class="card"><div class="card-head"><span class="card-title">账号（' + arr(x.users).length + '）</span>' +
      '<span class="card-tools"><input class="input adm-search" data-field="admUserQ" placeholder="搜索用户名 / 邮箱 / 手机号…" value="' + esc(S.userQ) + '" /></span></div>' +
      tbl([{ t: '成员', w: '18%' }, { t: '登录方式', w: '20%' }, { t: '身份' }, { t: 'Agent' }, { t: 'Skill' }, { t: '数据' }, { t: '状态' }, { t: '最近登录' }, { t: '操作', w: '16%' }], rows) + '</section>' +
      '<section class="card adm-mt"><div class="card-head"><span class="card-title">Agent 授权矩阵</span>' +
      '<span class="card-tools"><span class="hint">「全部」表示该账号可用所有 Agent</span></span></div>' +
      tbl([{ t: 'Agent', w: '34%' }, { t: '已授权给' }, { t: '人数' }], matrix) + '</section>' +
      '</div>' +
      '<div class="adm-col adm-col-side">' +
      '<section class="card"><div class="card-head"><span class="card-title">权限规则</span></div>' +
      '<div class="adm-rules">' +
      '<div class="adm-rule"><b>运营账号</b><p>登录后直接进入亚马逊 AI 智能工作台，只能看到分配给自己的 Agent、Skill 与数据。页面不出现角色标签。</p></div>' +
      '<div class="adm-rule"><b>管理账号</b><p>登录后进入 AI 运营管理工作台，可维护应用、监控运行、管理数据与成本、分配权限。</p></div>' +
      '<div class="adm-rule"><b>登录方式</b><p>邮箱 / 用户名 / 手机号共用同一份口令，至少填一项即可登录；姓名可留空，自动取登录名。运营也可在登录页自助注册。停用账号或重置口令会立即踢掉已登录会话。</p></div>' +
      '<div class="adm-rule"><b>保底约束</b><p>最后一个管理账号不能被降级、停用或删除，避免管理台被锁死。</p></div>' +
      '</div></section>' +
      '<section class="card adm-mt"><div class="card-head"><span class="card-title">数据范围说明</span></div>' +
      '<div class="adm-rules">' + arr(x.catalog.data).map(function (d) {
        return '<div class="adm-rule slim"><b>' + esc(d.name) + '</b><span class="hint">' + esc(d.key) + '</span></div>';
      }).join('') + '</div></section>' +
      '</div></div>';
  };

  /* 用户编辑弹窗 */
  function userModal(u) {
    const x = S.users;
    const editing = !!u;
    const perms = (u && u.perms) || { agents: [], skills: [], data: [] };
    const has = function (k, key) { return arr(perms[k]).indexOf('*') >= 0 || arr(perms[k]).indexOf(key) >= 0; };
    const checks = function (k, list) {
      return '<div class="adm-checks">' + list.map(function (it) {
        const key = it.key || it.id;
        return '<label class="adm-check"><input type="checkbox" data-perm="' + k + '" value="' + esc(key) + '"' +
          (has(k, key) ? ' checked' : '') + '><span>' + esc(it.name) + '</span></label>';
      }).join('') + '</div>';
    };
    const body = '<div class="grid-2"><div class="form-row"><label>用户名（登录名，可选）</label><input class="input" data-field="uUsername" value="' + esc(u ? (u.username || '') : '') + '" placeholder="字母开头，3-32 位"></div>' +
      '<div class="form-row"><label>身份</label><select class="input" data-field="uRole">' +
      arr(x.roles).map(function (r) { return '<option value="' + esc(r.key) + '"' + (u && u.role === r.key ? ' selected' : '') + '>' + esc(r.name) + '</option>'; }).join('') +
      '</select></div></div>' +
      '<div class="grid-2"><div class="form-row"><label>邮箱（登录名）</label><input class="input" data-field="uEmail" value="' + esc(u ? u.email : '') + '" placeholder="name@company.com"></div>' +
      '<div class="form-row"><label>手机号（登录名）</label><input class="input" data-field="uPhone" value="' + esc(u ? u.phone : '') + '" placeholder="11 位手机号"></div></div>' +
      '<div class="form-row"><label>姓名 / 备注名（可选，留空自动取登录名）</label><input class="input" data-field="uName" value="' + esc(u ? u.name : '') + '" placeholder="留空即可"></div>' +
      '<div class="grid-2"><div class="form-row"><label>职务 / 备注</label><input class="input" data-field="uTitle" value="' + esc(u ? u.title : '') + '" placeholder="如：亚马逊运营 · 日本站"></div>' +
      '<div class="form-row"><label>' + (editing ? '重置口令（留空不改）' : '初始口令') + '</label><input class="input" type="password" autocomplete="new-password" data-field="uPwd" placeholder="至少 8 位"></div></div>' +
      '<div class="sec-title">可用 Agent</div>' + checks('agents', x.catalog.agents) +
      '<div class="sec-title">可用 Skill（不勾表示跟随 Agent 权限）</div>' + checks('skills', arr(x.catalog.skills).slice(0, 60)) +
      '<div class="sec-title">可访问数据</div>' + checks('data', x.catalog.data) +
      '<div class="notice">运营账号登录后只看得到这里勾选的内容；管理账号默认拥有全部权限。权限只影响入口与数据范围，不改变已有历史记录。</div>';
    App.modal({
      title: editing ? '编辑用户 · ' + u.name : '新建用户', cls: 'wide', body: body,
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="adm.user.save" data-id="' + esc(editing ? u.id : '') + '">保存</button>'
    });
  }

  A['adm.openGrant'] = function () {
    const q = w.location.search || '';
    w.open('/grant.html' + q, '_blank');
  };

  A['adm.user.new'] = function () { if (!S.users) return App.toast('数据未就绪', 'error'); userModal(null); };
  A['adm.user.edit'] = function (ds) {
    const u = S.users && arr(S.users.users).find(function (x) { return x.id === ds.id; });
    if (u) userModal(u);
  };
  A['adm.user.save'] = async function (ds) {
    const g = function (n) { const el = document.querySelector('[data-field="' + n + '"]'); return el ? el.value.trim() : ''; };
    const pick = function (k) {
      return Array.prototype.slice.call(document.querySelectorAll('[data-perm="' + k + '"]:checked')).map(function (el) { return el.value; });
    };
    const user = {
      id: ds.id || undefined, name: g('uName'), role: g('uRole'), title: g('uTitle'),
      username: g('uUsername'), email: g('uEmail'), phone: g('uPhone'), pwd: g('uPwd'),
      perms: { agents: pick('agents'), skills: pick('skills'), data: pick('data') }
    };
    const r = await App.call('admin.user.save', { user: user });
    if (!r.ok) return App.toast(r.error || '保存失败', 'error');
    App.closeModal();
    await OA.open('admin-users', true); App.render();
    App.toast(r.created ? '已创建账号，可把登录方式发给对方' : '已更新', 'ok');
  };
  A['adm.user.toggle'] = async function (ds) {
    const u = S.users && arr(S.users.users).find(function (x) { return x.id === ds.id; });
    if (!u) return;
    const next = u.status === 'active' ? 'disabled' : 'active';
    if (next === 'disabled' && !w.confirm('停用「' + u.name + '」后该账号立即无法登录，已登录会话会被踢出。确认停用？')) return;
    const r = await App.call('admin.user.save', { user: { id: u.id, name: u.name, role: u.role, title: u.title,
      email: u.email, phone: u.phone, perms: u.perms, status: next } });
    if (!r.ok) return App.toast(r.error || '操作失败', 'error');
    await OA.open('admin-users', true); App.render();
    App.toast(next === 'disabled' ? '已停用' : '已启用', 'ok');
  };
  A['adm.user.del'] = async function (ds) {
    if (!w.confirm('删除「' + (ds.name || ds.id) + '」后不可恢复，历史记录保留。确认删除？')) return;
    const r = await App.call('admin.user.remove', { id: ds.id });
    if (!r.ok) return App.toast(r.error || '删除失败', 'error');
    await OA.open('admin-users', true); App.render();
    App.toast('已删除', 'ok');
  };

  /* 输入即时筛选（走 change 事件，避免每输入一次就重绘整个页面） */
  Views.changes = Views.changes || {};
  Views.changes.admRange = function (el) {
    S.range = el.value;
    OA.open('admin-monitor', true).then(function () { App.render(); });
  };
  Views.changes.admDocQ = function (el) { S.docQ = el.value; App.render(); };
  Views.changes.admUserQ = function (el) { S.userQ = el.value; App.render(); };
})(window);
