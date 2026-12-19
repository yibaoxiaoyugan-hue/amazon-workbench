/* 运营导航：按原型重排的运营驾驶舱（左右两栏 + AI 助手侧栏）
   数据全部来自 home.overview 真实聚合，无来源字段标注「未接入」 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  Views.actions.home = Views.actions.home || {};
  const HA = Views.actions.home;
  const H = { data: null, loading: false, todoFilter: 'all', trendKey: 'price', trendDays: 7, customDays: 30, sideTab: 'run', toolGroup: 'all' };

  function esc(v) { return App.esc(v); }
  function d(iso) { return App.date(iso); }
  function data() { return H.data; }
  function pTone(p) { return p === 'P1' ? 'red' : p === 'P2' ? 'orange' : 'blue'; }

  /* ---------- 页面骨架 ---------- */
  Views.home = function () {
    if (!data()) {
      return '<div class="page-head"><div><h1 class="page-title">运营导航</h1>' +
        '<p class="page-desc">正在从真实业务数据汇总今日经营情况…</p></div></div>' +
        '<div class="card"><div class="empty">正在加载运营导航（不消耗积分）' +
        '<div class="hint">读取本地真实记录：巡检、诊断、竞品、词库、采集日志</div></div></div>';
    }
    const x = data();
    return '<div class="og-head"><div>' +
      '<div class="og-crumb">工作台 <i>›</i> 运营导航</div>' +
      '<h1 class="og-title">运营导航</h1>' +
      '<p class="og-sub">' + esc(x.date) + ' · 业务快捷入口、今日待办、经营概览与项目进度集中在这里；所有数字来自真实落库记录。</p></div>' +
      '<div class="og-head-actions">' +
      '<button class="btn sm" data-act="home.refresh">↻ 重新汇总</button>' +
      '<button class="btn sm" data-act="nav-view" data-view="monitor">我的 ASIN 巡检 ›</button>' +
      '<button class="btn primary sm" data-act="ai.open">✦ AI 总司令</button></div></div>' +
      sectionMetrics(x) +
      '<div class="og-layout">' +
      '<div class="og-main">' +
      sectionBrief(x) +
      '<div class="og-row">' + sectionTrend(x) + sectionTodo(x) + '</div>' +
      '<div class="og-row">' + sectionRun(x) + sectionProjects(x) + '</div>' +
      '</div>' +
      '<aside class="og-side">' + sideAssistant(x) + '</aside>' +
      '</div>' +
      sectionTools(x) +
      sectionSync(x) +
      '<div class="home-foot-note">生成于 ' + d(x.generatedAt) + ' · 自动巡检结论基于各业务模块最近一次真实执行结果；需要每日定时触发请在「自动化任务」中配置。运营导航不会替你花积分查询数据。</div>';
  };

  Views.bind.home = function () {
    if (data() || H.loading) return;
    H.loading = true;
    App.call('home.overview').then(function (r) {
      H.loading = false;
      if (r && r.ok) { H.data = r; App.renderIf('home'); }
    }).catch(function () { H.loading = false; });
  };

  function secHead(title, sub, right) {
    return '<div class="og-card-h"><div class="og-card-t"><b>' + esc(title) + '</b>' +
      (sub ? '<small>' + esc(sub) + '</small>' : '') + '</div>' +
      '<div class="og-card-tools">' + (right || '') + '</div></div>';
  }

  /* ---------- 核心经营指标（横排） ---------- */
  function sectionMetrics(x) {
    const cards = x.metrics.map(function (m) {
      const no = m.status === 'no_source';
      return '<button class="og-metric ' + (no ? 'nosource' : '') + '" data-act="home.metric.open" data-id="' + esc(m.id) + '" title="' + esc(m.note || '') + '">' +
        '<div class="og-m-top"><span class="og-m-ico tone-' + esc(m.tone) + '">' + metricIcon(m.id) + '</span>' +
        '<span class="og-m-label">' + esc(m.label) + '</span></div>' +
        '<div class="og-m-value ' + (no ? 'muted' : '') + '">' + esc(m.display) + '</div>' +
        '<div class="og-m-sub">' + (no ? '<span class="og-m-tag">未接入</span>点击查看接入说明' : esc(m.source || '')) + '</div>' +
        '</button>';
    }).join('');
    return '<div class="og-metrics">' + cards + '</div>';
  }
  function metricIcon(id) {
    const M = {
      sales: '¥', orders: '▤', sessions: '◎', cvr: '↗', adSpend: '◈', acos: '◎', tacos: '◍', profit: '◉',
      monitored: '▦', anomalies: '!', diagFindings: '✦', competitorProducts: '⇄', keywordRows: '⌕', projects: '◇'
    };
    return M[id] || '·';
  }

  /* ---------- AI 今日运营简报 ---------- */
  function sectionBrief(x) {
    const b = x.brief;
    const items = b.items.slice(0, 5).map(function (it) {
      return '<li class="og-brief-li"><span class="og-brief-dot t-' + esc(it.priority) + '"></span>' +
        '<div><b>' + esc(it.title) + '</b>' +
        '<span class="og-brief-what">' + esc(it.what) + '</span>' +
        '<span class="og-brief-src">来源：' + esc(it.source) + '</span></div></li>';
    }).join('');
    return '<section class="og-card og-brief">' + secHead('AI 今日运营简报', '各模块真实结论汇总 · 发生了什么 / 可能原因 / 优先处理',
      '<button class="btn sm" data-act="ai.ask" data-q="帮我总结今天的运营情况">让 AI 解读</button>') +
      '<ul class="og-brief-list">' + (items || '<li class="og-empty">暂无简报</li>') + '</ul>' +
      '<div class="og-disclaimer">' + esc(b.disclaimer) + '</div></section>';
  }

  /* ---------- 近 7 天经营趋势 ---------- */
  function sectionTrend(x) {
    const t = x.trends;
    const ranges = [[7, '近 7 天'], [14, '近 14 天'], [30, '近 30 天']];
    const rangeBtns = ranges.map(function (r) {
      return '<button class="og-chip ' + (H.trendDays === r[0] ? 'active' : '') + '" data-act="home.trend.range" data-v="' + r[0] + '">' + r[1] + '</button>';
    }).join('');
    const seriesBtns = t.series.map(function (s) {
      return '<button class="og-chip ' + (H.trendKey === s.key ? 'active' : '') + '" data-act="home.trend.series" data-v="' + esc(s.key) + '">' + esc(s.label) + '</button>';
    }).join('');
    const cur = t.series.find(function (s) { return s.key === H.trendKey; }) || t.series[0];
    let chart = '<div class="og-empty-block">该指标暂无真实时间序列<div class="hint">缺少数据源时不做估算或插值</div></div>';
    let meta = '';
    if (cur) {
      const pts = cur.basis === 'months' ? cur.points : (H.trendDays > 30 ? cur.points : cur.points.slice(-H.trendDays));
      chart = lineChart(pts, cur.label);
      const first = pts[0], last = pts[pts.length - 1];
      const delta = (first && last && first.value) ? ((last.value - first.value) / Math.abs(first.value) * 100).toFixed(1) : null;
      meta = '<div class="og-trend-meta"><span>' + pts.length + ' 个数据点</span>' +
        (delta !== null ? '<span class="' + (Number(delta) >= 0 ? 'up' : 'down') + '">区间 ' + (Number(delta) >= 0 ? '+' : '') + delta + '%</span>' : '') +
        '<span>' + esc(cur.source) + '</span></div>';
    }
    return '<section class="og-card og-trend">' + secHead('经营趋势', '', '<div class="og-chips">' + rangeBtns + '</div>') +
      '<div class="og-chips og-chips-series">' + (seriesBtns || '<span class="hint">暂无可用序列</span>') + '</div>' +
      '<div class="og-trend-chart">' + chart + '</div>' + meta + '</section>';
  }

  function lineChart(points, label) {
    if (!points || !points.length) return '<div class="og-empty-block">无真实数据点</div>';
    const W = 620, Hh = 168, L = 44, R = 12, T = 12, B = 24;
    const vals = points.map(function (p) { return p.value; });
    let min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
    if (min === max) { min -= 1; max += 1; }
    const pad = (max - min) * 0.14; min -= pad; max += pad;
    const x = function (i) { return L + (points.length === 1 ? (W - L - R) / 2 : i * (W - L - R) / (points.length - 1)); };
    const y = function (v) { return T + (max - v) * (Hh - T - B) / (max - min); };
    const path = points.map(function (p, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(p.value).toFixed(1); }).join(' ');
    const area = path + ' L' + x(points.length - 1).toFixed(1) + ',' + (Hh - B) + ' L' + x(0).toFixed(1) + ',' + (Hh - B) + ' Z';
    const grid = [0, 0.5, 1].map(function (f) {
      const yy = T + f * (Hh - T - B), vv = max - f * (max - min);
      return '<line x1="' + L + '" y1="' + yy + '" x2="' + (W - R) + '" y2="' + yy + '" stroke="var(--border)" stroke-width="1"/>' +
        '<text x="' + (L - 5) + '" y="' + (yy + 3) + '" text-anchor="end" font-size="8" fill="var(--text-3)">' + Math.round(vv).toLocaleString('zh-CN') + '</text>';
    }).join('');
    const step = Math.max(1, Math.ceil(points.length / 7));
    const xlabels = points.map(function (p, i) {
      if (i % step !== 0 && i !== points.length - 1) return '';
      return '<text x="' + x(i) + '" y="' + (Hh - 7) + '" text-anchor="middle" font-size="8" fill="var(--text-3)">' + esc(String(p.date).slice(5)) + '</text>';
    }).join('');
    const dots = points.map(function (p, i) {
      if (points.length > 20 && i % 2) return '';
      return '<circle cx="' + x(i).toFixed(1) + '" cy="' + y(p.value).toFixed(1) + '" r="1.8" fill="var(--primary)"><title>' +
        esc(p.date) + '：' + esc(p.value) + '</title></circle>';
    }).join('');
    return '<svg viewBox="0 0 ' + W + ' ' + Hh + '" class="og-trend-svg" role="img" aria-label="' + esc(label) + '真实趋势">' +
      '<defs><linearGradient id="ogTrendFill" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="var(--primary)" stop-opacity=".2"/><stop offset="100%" stop-color="var(--primary)" stop-opacity="0"/></linearGradient></defs>' +
      grid + '<path d="' + area + '" fill="url(#ogTrendFill)"/>' +
      '<path d="' + path + '" fill="none" stroke="var(--primary)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>' +
      dots + xlabels + '</svg>';
  }

  /* ---------- 今日运营待办 ---------- */
  function sectionTodo(x) {
    const all = x.todos.list;
    const open = all.filter(function (t) { return t.status !== '已完成' && t.status !== '已忽略'; });
    const p1 = open.filter(function (t) { return t.priority === 'P1'; }).length;
    const shown = (H.todoFilter === 'all' ? open : open.filter(function (t) { return t.priority === H.todoFilter; })).slice(0, 6);
    const filters = [['all', '全部'], ['P1', 'P1'], ['P2', 'P2'], ['P3', 'P3']];
    const chips = filters.map(function (f) {
      return '<button class="og-chip ' + (H.todoFilter === f[0] ? 'active' : '') + '" data-act="home.todo.filter" data-v="' + f[0] + '">' + f[1] + '</button>';
    }).join('');
    const rows = shown.map(function (t) {
      return '<div class="og-todo" data-act="home.todo.detail" data-key="' + esc(t.key) + '">' +
        '<span class="og-todo-p t-' + esc(t.priority) + '">' + esc(t.priority) + '</span>' +
        '<div class="og-todo-main"><b>' + esc(t.title) + '</b>' +
        '<span>' + esc(t.module) + (t.dueAt ? ' · 截止 ' + esc(t.dueAt) : '') + '</span></div>' +
        '<span class="og-todo-go">›</span></div>';
    }).join('');
    return '<section class="og-card og-todos">' + secHead('今日运营待办', '', '<div class="og-chips">' + chips + '</div>') +
      '<div class="og-todo-sum">待处理 <b>' + open.length + '</b> 项' + (p1 ? ' · <b class="red">P1 ' + p1 + ' 项</b>' : '') + '</div>' +
      '<div class="og-todo-list">' + (rows || '<div class="og-empty">当前筛选下暂无待办</div>') + '</div>' +
      '<div class="og-card-f"><button class="btn sm" data-act="home.todo.export">导出清单</button>' +
      '<button class="btn sm" data-act="nav-view" data-view="ai-logs">AI 工作日志 ›</button></div></section>';
  }

  /* ---------- 自动化执行动态 ---------- */
  function sectionRun(x) {
    const a = x.automation, sm = a.summary;
    const tone = { done: 'green', running: 'blue', manual: 'orange', needs_review: 'red' };
    const label = { done: '已完成', running: '执行中', manual: '待补数', needs_review: '需复核' };
    const rows = a.list.slice(0, 6).map(function (r) {
      return '<div class="og-run"><span class="og-run-ico ' + (tone[r.status] || 'gray') + '">' +
        (r.status === 'done' ? '✓' : r.status === 'running' ? '◷' : '!') + '</span>' +
        '<div class="og-run-main"><b>' + esc(r.name) + '</b><span>' + esc(r.detail) + '</span></div>' +
        '<span class="og-run-time">' + (r.today ? '今天 ' : '') + d(r.at) + '</span>' +
        App.badge(label[r.status] || r.status, tone[r.status] || 'gray') + '</div>';
    }).join('');
    return '<section class="og-card og-runs">' + secHead('自动化执行动态', '', '<button class="btn sm" data-act="nav-view" data-view="agent-center">运行记录 ›</button>') +
      '<div class="og-run-sum">今日完成 <b>' + sm.doneToday + '</b> · 执行中 <b>' + sm.running + '</b> · 待补数 <b>' + sm.manual + '</b></div>' +
      '<div class="og-run-list">' + (rows || '<div class="og-empty">尚无真实执行记录</div>') + '</div></section>';
  }

  /* ---------- 新品项目进度 ---------- */
  function sectionProjects(x) {
    const list = x.projects.list.slice(0, 4);
    const rows = list.map(function (p) {
      return '<div class="og-proj" data-act="home.proj.detail" data-id="' + esc(p.id) + '">' +
        '<div class="og-proj-ico">' + (p.kind === 'keyword' ? '⌕' : p.kind === 'diagnosis' ? '✦' : '◇') + '</div>' +
        '<div class="og-proj-main"><b>' + esc(p.name) + '</b>' +
        '<span>' + (p.asin ? esc(p.asin) + ' · ' : '') + esc(p.site || '') + ' · ' + esc(p.currentStage) + '</span>' +
        '<div class="og-proj-bar"><i style="width:' + p.percent + '%"></i></div></div>' +
        '<span class="og-proj-pct">' + p.percent + '%</span></div>';
    }).join('');
    return '<section class="og-card og-projs">' + secHead('新品项目进度', '', '<button class="btn sm" data-act="nav-view" data-view="research">全部项目 ›</button>') +
      '<div class="og-proj-list">' + (rows || '<div class="og-empty">暂无新品项目<div class="hint">在「新品工作流」中创建项目后会出现在这里</div></div>') + '</div></section>';
  }

  /* ---------- 右侧 AI 助手侧栏 ---------- */
  function sideAssistant(x) {
    const open = x.todos.list.filter(function (t) { return t.status !== '已完成' && t.status !== '已忽略'; });
    const top = open.slice(0, 3);
    const runRows = (x.automation.list || []).slice(0, 3).map(function (r) {
      return '<div class="og-side-run"><span class="og-side-dot ' + (r.status === 'done' ? 'green' : r.status === 'manual' ? 'orange' : 'blue') + '"></span>' +
        '<div><b>' + esc(r.name) + '</b><span>' + esc(r.detail) + '</span></div></div>';
    }).join('');
    const recos = [
      { name: '流量结构分析', view: 'keyword-ops', ico: '◈' },
      { name: 'Listing 诊断', view: 'listing', ico: '✦' },
      { name: '竞品监控', view: 'competitor-monitor', ico: '⇄' },
      { name: '库存补货', view: 'inventory', ico: '▦' },
      { name: '运营周报', view: 'analytics', ico: '▤' },
      { name: '新品上架', view: 'selection', ico: '◇' }
    ];
    const recosHtml = recos.map(function (r) {
      return '<button class="og-reco" data-act="home.nav" data-view="' + esc(r.view) + '">' +
        '<span class="og-reco-ico">' + r.ico + '</span>' + esc(r.name) + '</button>';
    }).join('');
    return '<div class="og-side-card">' +
      '<div class="og-side-head"><span class="og-side-avatar">✦</span><div><b>AI 总司令</b>' +
      '<span>你的亚马逊专属运营助手</span></div></div>' +
      '<div class="og-side-tabs">' +
      '<button class="og-side-tab ' + (H.sideTab === 'run' ? 'active' : '') + '" data-act="home.side" data-v="run">任务执行</button>' +
      '<button class="og-side-tab ' + (H.sideTab === 'todo' ? 'active' : '') + '" data-act="home.side" data-v="todo">优先待办</button>' +
      '</div>' +
      '<div class="og-side-body">' +
      (H.sideTab === 'todo'
        ? (top.length ? top.map(function (t) {
          return '<div class="og-side-todo" data-act="home.todo.detail" data-key="' + esc(t.key) + '">' +
            '<span class="og-todo-p t-' + esc(t.priority) + '">' + esc(t.priority) + '</span>' +
            '<div><b>' + esc(t.title) + '</b><span>' + esc(t.module) + '</span></div></div>';
        }).join('') : '<div class="og-side-empty">暂无未处理待办</div>')
        : (runRows || '<div class="og-side-empty">暂无执行记录</div>')) +
      '<div class="og-side-sub">为你推荐</div>' +
      '<div class="og-reco-grid">' + recosHtml + '</div>' +
      '</div>' +
      '<div class="og-side-input"><button class="btn primary sm" data-act="ai.open">打开助手对话框</button>' +
      '<div class="hint">可直接问：为什么昨天销量下降？哪些产品需要补货？</div></div>' +
      '</div>';
  }

  /* ---------- 常用功能快捷入口 ---------- */
  function sectionTools(x) {
    const list = x.tools.list;
    const cards = list.map(function (t) {
      return '<div class="og-tool ' + (t.fav ? 'fav' : '') + '">' +
        '<button class="og-tool-main" data-act="home.nav" data-view="' + esc(t.view) + '">' +
        '<span class="og-tool-ico">' + esc(t.icon || '◇') + '</span>' +
        '<span class="og-tool-label">' + esc(t.label) + '</span></button>' +
        '<span class="og-tool-ops">' +
        '<button data-act="home.tool.fav" data-id="' + esc(t.id) + '" title="收藏">' + (t.fav ? '★' : '☆') + '</button>' +
        '<button data-act="home.tool.up" data-id="' + esc(t.id) + '" title="上移">↑</button>' +
        '<button data-act="home.tool.down" data-id="' + esc(t.id) + '" title="下移">↓</button>' +
        '<button data-act="home.tool.remove" data-id="' + esc(t.id) + '" title="移除">✕</button>' +
        '</span></div>';
    }).join('');
    return '<section class="og-card og-tools"><div class="og-card-h"><div class="og-card-t"><b>常用功能快捷入口</b>' +
      '<small>可收藏、排序或移除；配置保存在本地</small></div>' +
      '<div class="og-card-tools"><button class="btn sm" data-act="home.tool.add">＋ 添加应用</button></div></div>' +
      '<div class="og-tool-grid">' + (cards || '<div class="og-empty">暂无快捷入口</div>') +
      '<button class="og-tool og-tool-add" data-act="home.tool.add"><span class="og-tool-ico">＋</span><span class="og-tool-label">添加应用</span></button>' +
      '</div></section>';
  }

  /* ---------- 数据同步状态 ---------- */
  function sectionSync(x) {
    const tone = { connected: 'green', ok: 'green', idle: 'gray', disconnected: 'red', no_source: 'orange' };
    const label = { connected: '已连接', ok: '已同步', idle: '无记录', disconnected: '未连接', no_source: '未接入' };
    const rows = x.sync.list.map(function (r) {
      return '<div class="og-sync"><span class="sync-dot ' + (tone[r.status] || 'gray') + '"></span>' +
        '<div class="og-sync-main"><b>' + esc(r.name) + '</b><span>' + esc(r.detail) + '</span></div>' +
        '<span class="og-sync-src">' + esc(r.source) + '</span>' +
        '<span class="og-sync-time">' + (r.lastAt ? d(r.lastAt) : '—') + '</span>' +
        App.badge(label[r.status] || r.status, tone[r.status] || 'gray') + '</div>';
    }).join('');
    return '<section class="og-card og-sync-card"><div class="og-card-h"><div class="og-card-t"><b>数据同步状态</b>' +
      '<small>避免用过期数据做运营判断；未接入字段不参与指标计算</small></div>' +
      '<div class="og-card-tools"><button class="btn sm" data-act="nav-view" data-view="data">数据中心 ›</button></div></div>' +
      '<div class="og-sync-list">' + rows + '</div></section>';
  }

  /* ---------- 交互 ---------- */
  HA.refresh = async function () {
    App.toast('正在重新汇总各模块真实数据（0 积分）…');
    const r = await App.call('home.overview');
    if (r.ok) { H.data = r; App.render(); App.toast('已按最新真实记录重新汇总', 'ok'); }
  };
  HA.nav = function (ds) {
    if (w.App && w.App.navigateView) return w.App.navigateView(ds.view);
    if (location.hash !== ('#' + ds.view)) location.hash = ds.view;
  };
  HA.side = function (ds) { H.sideTab = ds.v; App.render(); };
  HA['proj.detail'] = function (ds) {
    const x = data(); const p = x.projects.list.find(function (v) { return v.id === ds.id; });
    if (!p) return;
    const body = '<dl class="kv"><dt>项目</dt><dd>' + esc(p.name) + '</dd>' +
      (p.asin ? '<dt>ASIN</dt><dd>' + App.asinLinkByAsin(p.asin, p.site) + '</dd>' : '') +
      (p.site ? '<dt>站点</dt><dd>' + esc(p.site) + '</dd>' : '') +
      '<dt>进度</dt><dd>' + p.done + '/' + p.total + ' 阶段 · ' + p.percent + '%</dd></dl>' +
      '<div class="sec-title">阶段明细</div>' + p.stages.map(function (s) {
        const tone = s.status === 'done' ? 'green' : s.status === 'review' ? 'orange' : 'gray';
        return '<div class="form-row"><b>' + esc(s.label) + '</b> ' + App.badge(s.status === 'done' ? '已完成' : s.status === 'review' ? '待审核' : '未开始', tone) +
          '<div class="hint">' + esc(s.detail) + (s.source ? ' · 来源 ' + esc(s.source) : '') + '</div></div>';
      }).join('');
    App.modal({ title: '项目进度', cls: 'drawer', body: body,
      footer: '<button class="btn" data-act="modal-close">关闭</button>' +
        '<button class="btn primary" data-act="home.nav" data-view="research">进入选品与市场调研 ›</button>' });
  };
  HA['metric.config'] = function () {
    const x = data(); if (!x) return;
    const selected = x.metrics.map(function (m) { return m.id; });
    const rows = x.metricCatalog.map(function (m) {
      return '<label class="check-line"><input type="checkbox" data-metric="' + esc(m.id) + '" ' +
        (selected.indexOf(m.id) >= 0 ? 'checked' : '') + ' /> <b>' + esc(m.label) + '</b>' +
        '<span class="hint">' + (m.status === 'no_source' ? '未接入 · ' : '真实来源 · ') + esc(m.note || '') + '</span></label>';
    }).join('');
    App.modal({ title: '自定义指标卡片', cls: 'wide',
      body: '<div class="notice">未接入指标仍可展示，但会明确标注「未接入」，不会填入估算值。点击卡片可进入对应业务页面。</div>' + rows,
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="home.metric.save">保存</button>' });
  };
  HA['metric.save'] = async function () {
    const ids = Array.prototype.slice.call(document.querySelectorAll('[data-metric]:checked')).map(function (x) { return x.dataset.metric; });
    if (!ids.length) return App.toast('至少选择一个指标', 'error');
    const r = await App.call('home.metrics.save', { ids: ids });
    if (!r.ok) return;
    App.closeModal();
    const o = await App.call('home.overview');
    if (o.ok) H.data = o;
    App.render(); App.toast('指标卡片已更新', 'ok');
  };
  HA['metric.open'] = function (ds) {
    const x = data(); const m = x.metricCatalog.find(function (v) { return v.id === ds.id; });
    if (!m) return;
    const body = '<div class="notice">' + (m.status === 'no_source' ? '该指标当前没有真实数据源，工作台不会估算或填充演示数字。' : '该指标来自真实已落库数据。') + '</div>' +
      '<dl class="kv"><dt>指标</dt><dd>' + esc(m.label) + '</dd><dt>当前值</dt><dd><b style="font-size:16px">' + esc(m.display) + '</b></dd>' +
      '<dt>数据源</dt><dd>' + esc(m.source || '无') + '</dd><dt>说明</dt><dd>' + esc(m.note || '—') + '</dd>' +
      '<dt>对应页面</dt><dd>' + esc(m.view || '—') + '</dd></dl>';
    App.modal({ title: m.label, body, footer: '<button class="btn" data-act="modal-close">关闭</button>' +
      (m.view ? '<button class="btn primary" data-act="home.nav" data-view="' + esc(m.view) + '">进入 ' + esc(m.view) + '</button>' : '') });
  };
  HA['todo.filter'] = function (ds) { H.todoFilter = ds.v; App.render(); };
  HA['todo.detail'] = function (ds) {
    const x = data(); const t = x.todos.list.find(function (v) { return v.key === ds.key; });
    if (!t) return;
    const body = '<div class="notice">' + esc(t.module) + ' · ' + esc(t.priority) + ' · 来源：' + esc(t.source) + '</div>' +
      '<div class="todo-drawer-title">' + esc(t.title) + '</div>' +
      '<div class="sec-title">发现</div><div>' + esc(t.detail) + '</div>' +
      '<div class="sec-title">证据</div><div class="hint">' + esc(t.evidence) + '</div>' +
      '<div class="sec-title">可能原因（待核查假设）</div><ul class="home-ul">' + (t.possible || []).map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ul>' +
      '<div class="sec-title">处理</div>' +
      '<div class="grid-2"><div class="form-row"><label>状态</label><select class="input" data-field="todoStatus">' +
      ['待处理', '处理中', '已完成', '已忽略'].map(function (s) { return '<option ' + (s === t.status ? 'selected' : '') + '>' + s + '</option>'; }).join('') + '</select></div>' +
      '<div class="form-row"><label>负责人</label><input class="input" data-field="todoOwner" value="' + esc(t.owner) + '" placeholder="填写负责人" /></div></div>' +
      '<div class="form-row"><label>截止时间</label><input class="input" type="date" data-field="todoDue" value="' + esc(t.dueAt) + '" /></div>' +
      '<div class="form-row"><label>处理备注</label><textarea class="input" data-field="todoNote" rows="2" placeholder="记录核查结果">' + esc(t.note || '') + '</textarea></div>';
    App.modal({ title: '今日待办', cls: 'drawer', body,
      footer: '<button class="btn" data-act="modal-close">关闭</button>' +
        '<button class="btn" data-act="home.nav" data-view="' + esc(t.target.view) + '">跳转业务页</button>' +
        '<button class="btn primary" data-act="home.todo.save" data-key="' + esc(t.key) + '">保存处理</button>' });
  };
  HA['todo.save'] = async function (ds) {
    const g = function (n) { const el = document.querySelector('[data-field="' + n + '"]'); return el ? el.value : ''; };
    const r = await App.call('home.todo.update', { key: ds.key, status: g('todoStatus'), owner: g('todoOwner'), dueAt: g('todoDue'), note: g('todoNote') });
    if (!r.ok) return;
    const o = await App.call('home.overview'); if (o.ok) H.data = o;
    App.closeModal(); App.render(); App.toast('待办已更新', 'ok');
  };
  HA['todo.export'] = function () {
    const x = data();
    const rows = [['优先级', '状态', '模块', '标题', '发现', '负责人', '截止时间', '来源']].concat(x.todos.list.map(function (t) {
      return [t.priority, t.status, t.module, t.title, t.detail, t.owner, t.dueAt, t.source];
    }));
    const csv = rows.map(function (r) { return r.map(function (v) { return '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"'; }).join(','); }).join('\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = '今日运营待办-' + x.date + '.csv'; a.click(); URL.revokeObjectURL(a.href);
    App.toast('已导出待办清单', 'ok');
  };
  HA['trend.range'] = function (ds) {
    if (ds.v === 'custom') {
      App.modal({ title: '自定义趋势周期', body: '<div class="form-row"><label>天数</label><input class="input" type="number" min="2" max="365" data-field="trendCustomDays" value="' + H.customDays + '" /></div>' +
        '<div class="hint">趋势只展示真实数据点；超出数据范围时按已有天数显示。</div>',
        footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="home.trend.custom.save">应用</button>' });
      return;
    }
    H.trendDays = Number(ds.v); App.render();
  };
  HA['trend.custom.save'] = function () {
    const el = document.querySelector('[data-field="trendCustomDays"]');
    const n = Number(el && el.value);
    if (!n || n < 2) return App.toast('请输入有效天数', 'error');
    H.customDays = Math.min(365, n); H.trendDays = H.customDays; App.closeModal(); App.render();
  };
  HA['trend.series'] = function (ds) { H.trendKey = ds.v; App.render(); };
  HA['tool.fav'] = async function (ds) { return saveToolsWith('fav', ds.id); };
  HA['tool.up'] = async function (ds) { return moveTool(ds.id, -1); };
  HA['tool.down'] = async function (ds) { return moveTool(ds.id, 1); };
  HA['tool.remove'] = async function (ds) {
    const list = data().tools.list.filter(function (t) { return t.id !== ds.id; });
    return commitTools(list);
  };
  HA['tool.add'] = function () {
    const x = data();
    const cur = x.tools.list.map(function (t) { return t.id; });
    const candidates = (x.tools.catalog || []).filter(function (c) { return cur.indexOf(c.id) < 0; });
    const body = candidates.length ? candidates.map(function (c) {
      return '<label class="check-line"><input type="checkbox" data-tool-add="' + esc(c.id) + '" /> <b>' + esc(c.label) + '</b>' +
        '<span class="hint">' + esc(c.desc || '') + '</span></label>';
    }).join('') : '<div class="hint">所有可用工具都已添加。</div>';
    App.modal({ title: '添加常用工具', body: body,
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="home.tool.add.save">添加</button>' });
  };
  HA['tool.add.save'] = async function () {
    const ids = Array.prototype.slice.call(document.querySelectorAll('[data-tool-add]:checked')).map(function (x) { return x.dataset.toolAdd; });
    if (!ids.length) return App.toast('请选择要添加的工具', 'error');
    const list = data().tools.list.concat(ids.map(function (id) { return { id: id }; }));
    return commitTools(list);
  };
  async function saveToolsWith(kind, id) {
    const list = data().tools.list.map(function (t) {
      if (t.id !== id) return { id: t.id, fav: !!t.fav };
      if (kind === 'fav') return { id: t.id, fav: !t.fav };
      return { id: t.id, fav: !!t.fav };
    });
    return commitTools(list);
  }
  async function moveTool(id, dir) {
    const list = data().tools.list.map(function (t) { return { id: t.id, fav: !!t.fav }; });
    const i = list.findIndex(function (t) { return t.id === id; });
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    const tmp = list[i]; list[i] = list[j]; list[j] = tmp;
    return commitTools(list);
  }
  async function commitTools(list) {
    const r = await App.call('home.tools.save', { list: list });
    if (!r.ok) return App.toast(r.error || '保存失败', 'error');
    const o = await App.call('home.overview'); if (o.ok) H.data = o;
    App.render(); App.toast('快捷入口已更新', 'ok');
  }
  HA['ai.ask'] = function (ds) { if (w.AIAssistant) w.AIAssistant.ask(ds.q || ''); };

  w.Views.home = Views.home;
  w.AIAssistant = w.AIAssistant || {};
})(window);
