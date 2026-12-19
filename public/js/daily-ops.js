/* 店铺巡检助手 · 日常运营驾驶舱（对齐原型：筛选栏 + 6 指标 + 多栏卡片矩阵）
   数据全部来自 ops.page({view:'daily'}) 真实聚合，无来源字段标注「未接入」 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  Views.actions.daily = Views.actions.daily || {};
  const D = Views.actions.daily;
  const S = { data: null, loading: false, tab: 'overview', days: 7, site: '', trendKey: 'price', todoTab: 'all' };

  function esc(x) { return App.esc(x); }
  function dt(iso) { return App.date(iso); }
  function tone(sv) { return sv === 'high' ? 'red' : sv === 'medium' ? 'orange' : 'blue'; }
  function has(v) { return v !== null && v !== undefined && v !== ''; }

  const TABS = [['overview', '运营概览'], ['anomaly', '异常监控'], ['todos', '待办任务'], ['competitor', '竞品动态'], ['compliance', '合规风控'], ['reports', '运营简报']];
  const RANGES = [[1, '今日'], [7, '近 7 天'], [30, '近 30 天']];

  /* ---------------- 页面骨架 ---------------- */
  Views.daily = function () {
    if (!S.data) {
      return '<div class="page-head"><div><h1 class="page-title">店铺巡检助手</h1>' +
        '<p class="page-desc">店铺日常运营驾驶舱 · 自动巡检 · 异常预警 · 运营待办 · 经营简报</p></div></div>' +
        (w.AgentBrief ? w.AgentBrief.head('daily') : '') +
        '<div class="card"><div class="empty">正在汇总真实运营数据' +
        '<div class="hint">来源：asin巡检、AI 诊断、竞品采集、关键词覆盖</div></div></div>';
    }
    const x = S.data;
    return head(x) + (w.AgentBrief ? w.AgentBrief.head('daily') : '') + filterBar(x) +
      '<div class="daily-tabs">' + TABS.map(function (t) {
        return '<button class="daily-tab ' + (S.tab === t[0] ? 'active' : '') + '" data-act="daily.tab" data-v="' + t[0] + '">' + t[1] + '</button>';
      }).join('') + '</div>' +
      (S.tab === 'overview' ? tabOverview(x) : S.tab === 'anomaly' ? tabAnomaly(x) : S.tab === 'todos' ? tabTodos(x) :
        S.tab === 'competitor' ? tabCompetitor(x) : S.tab === 'compliance' ? tabCompliance(x) : tabReports(x)) +
      '<div class="home-foot-note">「执行每日巡检」会真实调用西柚 MCP 采集，按各接口实际消耗 credits；这里的指标全部来自已落库的真实记录，无来源的一律标注「未接入」。</div>';
  };

  Views.bind.daily = function () {
    if (w.AgentBrief) w.AgentBrief.ensure('daily');
    if (S.data || S.loading) return;
    S.loading = true;
    App.call('ops.page', { view: 'daily' }).then(function (r) {
      S.loading = false;
      if (r && r.ok) { S.data = r; App.renderIf('daily'); }
    }).catch(function () { S.loading = false; });
  };

  function head(x) {
    return '<div class="og-head"><div>' +
      '<div class="og-crumb">AI 助手中心 <i>›</i> 店铺巡检助手</div>' +
      '<h1 class="og-title">店铺巡检助手</h1>' +
      '<p class="og-sub">' + esc(x.meta.desc) + ' · 全部指标来自真实落库记录，无来源字段标注「未接入」</p></div>' +
      '<div class="og-head-actions">' +
      '<button class="btn sm" data-act="daily.refresh">↻ 重新汇总</button>' +
      '<button class="btn sm" data-act="ai.open">✦ AI 总司令</button>' +
      '<button class="btn primary sm" data-act="daily.collect">▷ 执行每日巡检</button></div></div>';
  }

  /* 筛选栏：站点 / 范围 / 日期 */
  function filterBar(x) {
    const sites = [{ v: '', t: '全部站点' }];
    (x.focusProducts || []).forEach(function (p) {
      if (p.site && !sites.some(function (s) { return s.v === p.site; })) sites.push({ v: p.site, t: siteName(p.site) });
    });
    const siteSel = '<select class="daily-sel" data-field="dailySite">' + sites.map(function (s) {
      return '<option value="' + esc(s.v) + '" ' + (S.site === s.v ? 'selected' : '') + '>' + esc(s.t) + '</option>';
    }).join('') + '</select>';
    const range = RANGES.map(function (r) {
      return '<button class="og-chip ' + (S.days === r[0] ? 'active' : '') + '" data-act="daily.range" data-v="' + r[0] + '">' + r[1] + '</button>';
    }).join('');
    return '<div class="daily-filter">' +
      '<span class="daily-filter-l">范围</span>' + siteSel +
      '<span class="daily-filter-l">周期</span><div class="og-chips">' + range + '</div>' +
      '<span class="daily-date">' + esc(x.today || '') + ' · 数据截至最近一次真实采集</span></div>';
  }
  function siteName(code) {
    return ({ JP: '日本站', US: '美国站', UK: '英国站', DE: '德国站', FR: '法国站', IT: '意大利站', ES: '西班牙站', CA: '加拿大站' })[code] || code;
  }

  /* ---------------- 运营概览 ---------------- */
  function tabOverview(x) {
    return metricRow(x) +
      '<div class="dy-grid-3">' + cardBrief(x) + cardAnomaly(x) + cardTodos(x) + '</div>' +
      '<div class="dy-grid-3">' + cardTrend(x) + cardTraffic(x) + cardCompetitor(x) + '</div>' +
      '<div class="dy-grid-3">' + cardCompliance(x) + cardFocus(x) + cardRun(x) + '</div>';
  }

  function metricRow(x) {
    const list = (x.metrics || []).slice(0, 6);
    if (!list.length) return '<div class="card"><div class="empty">暂无真实指标</div></div>';
    return '<div class="dy-metrics">' + list.map(function (m) {
      const no = m.status === 'no_source';
      return '<button class="dy-metric ' + (no ? 'nosource' : '') + '" data-act="daily.metric" data-id="' + esc(m.id) + '" title="' + esc(m.note || '') + '">' +
        '<div class="dy-m-top"><span class="dy-m-ico tone-' + esc(m.tone) + '">' + icoOf(m.id) + '</span>' +
        '<span class="dy-m-label">' + esc(m.label) + '</span></div>' +
        '<div class="dy-m-value ' + (no ? 'muted' : '') + '">' + esc(m.display) + (no ? '' : '<i>' + esc(m.unit || '') + '</i>') + '</div>' +
        '<div class="dy-m-sub">' + (no ? '<span class="og-m-tag">未接入</span>点击查看说明' : esc(m.source || '')) + '</div></button>';
    }).join('') + '</div>';
  }
  function icoOf(id) {
    return ({ sales: '¥', orders: '▤', sessions: '◎', cvr: '↗', adSpend: '◈', acos: '◎', tacos: '◍', profit: '◉',
      monitored: '▦', anomalies: '!', diagFindings: '✦', traffic: '◎', keywordPool: '⌕', compChanges: '⇄' })[id] || '·';
  }

  function card(title, sub, right, body, cls) {
    return '<section class="dy-card ' + (cls || '') + '"><div class="dy-card-h"><div class="dy-card-t"><b>' + esc(title) + '</b>' +
      (sub ? '<small>' + esc(sub) + '</small>' : '') + '</div><div class="dy-card-tools">' + (right || '') + '</div></div>' +
      '<div class="dy-card-b">' + body + '</div></section>';
  }

  /* 01 AI 今日运营简报 */
  function cardBrief(x) {
    const items = (x.brief.items || []).slice(0, 5).map(function (it) {
      return '<li class="dy-brief-li"><span class="dy-dot t-' + esc(it.priority) + '"></span>' +
        '<span class="dy-brief-tx"><b>' + esc(it.title) + '</b>' + esc(it.what) + '</span></li>';
    }).join('');
    return card('AI 今日运营简报', '自动生成 · 各模块真实结论', '<button class="btn sm" data-act="ai.ask" data-q="帮我解读今天的运营简报">查看完整简报</button>',
      (items ? '<ul class="dy-brief">' + items + '</ul>' : '<div class="dy-empty">暂无简报</div>') +
      '<div class="dy-disclaim">' + esc(x.brief.disclaimer || '') + '</div>', 'brief');
  }

  /* 02 异常预警 */
  function cardAnomaly(x) {
    const all = x.anomalies || [];
    const rows = all.slice(0, 4).map(function (a) {
      return '<div class="dy-ano" data-act="daily.ano" data-id="' + esc(a.id) + '">' +
        '<span class="dy-ano-t t-' + esc(a.severity) + '">' + (a.severity === 'high' ? '高' : a.severity === 'medium' ? '中' : '低') + '</span>' +
        '<div class="dy-ano-main"><b>' + esc(a.asin) + ' · ' + esc(a.typeLabel) + '</b>' +
        '<span>' + esc(a.description) + '</span></div><span class="dy-go">›</span></div>';
    }).join('');
    // 诊断 P1/P2 发现也作为预警项展示
    const diag = (x.compliance && x.compliance.findings || []).slice(0, 2).map(function (f) {
      return '<div class="dy-ano"><span class="dy-ano-t t-' + esc(f.severity) + '">' + esc(f.severity || 'P2') + '</span>' +
        '<div class="dy-ano-main"><b>' + esc(f.issue_type || '诊断发现') + '</b>' +
        '<span>' + esc((f.evidence || []).join('；') || f.recommendation || '') + '</span></div></div>';
    }).join('');
    return card('异常预警', all.length + ' 项待处理', '<button class="btn sm" data-act="daily.tab" data-v="anomaly">全部异常 ›</button>',
      (rows + diag) ? '<div class="dy-ano-list">' + rows + diag + '</div>' : '<div class="dy-empty">当前没有未处理的异常</div>', 'ano');
  }

  /* 03 今日待办 */
  function cardTodos(x) {
    const all = (x.todos.list || []);
    const open = all.filter(function (t) { return t.status !== '已完成' && t.status !== '已忽略'; });
    const list = (S.todoTab === 'all' ? open : open.filter(function (t) { return t.priority === S.todoTab; })).slice(0, 5);
    const rows = list.map(function (t) {
      return '<label class="dy-todo" data-act="daily.todo" data-key="' + esc(t.key) + '">' +
        '<span class="dy-check"></span>' +
        '<span class="dy-todo-tx"><b>' + esc(t.title) + '</b><span>' + esc(t.module) + (t.dueAt ? ' · ' + esc(t.dueAt) : '') + '</span></span>' +
        '<span class="dy-p t-' + esc(t.priority) + '">' + esc(t.priority) + '</span></label>';
    }).join('');
    const chips = [['all', '全部'], ['P1', 'P1'], ['P2', 'P2']].map(function (c) {
      return '<button class="og-chip ' + (S.todoTab === c[0] ? 'active' : '') + '" data-act="daily.todoTab" data-v="' + c[0] + '">' + c[1] + '</button>';
    }).join('');
    return card('今日待办', '待处理 ' + open.length + ' 项', '<div class="og-chips">' + chips + '</div>',
      (rows ? '<div class="dy-todos">' + rows + '</div>' : '<div class="dy-empty">当前筛选下暂无待办</div>') +
      '<div class="dy-card-f"><button class="btn sm" data-act="daily.tab" data-v="todos">全部待办 ›</button>' +
      '<button class="btn sm" data-act="home.todo.export">导出</button></div>', 'todos');
  }

  /* 04 销售与流量趋势 */
  function cardTrend(x) {
    const t = x.trends || { series: [] };
    const btns = (t.series || []).slice(0, 4).map(function (s) {
      return '<button class="og-chip ' + (S.trendKey === s.key ? 'active' : '') + '" data-act="daily.trendKey" data-v="' + esc(s.key) + '">' + esc(s.label) + '</button>';
    }).join('');
    const cur = (t.series || []).find(function (s) { return s.key === S.trendKey; }) || (t.series || [])[0];
    let chart = '<div class="dy-empty-block">暂无真实时间序列<div class="hint">缺少数据源时不做估算</div></div>';
    if (cur) {
      const days = S.days >= 9999 ? cur.points : cur.points.slice(-S.days);
      chart = dyLine(days, cur.label);
    }
    return card('销售与流量趋势', cur ? cur.source : '', '<div class="og-chips">' + (btns || '<span class="hint">无序列</span>') + '</div>',
      '<div class="dy-chart">' + chart + '</div>', 'trend');
  }

  function dyLine(points, label) {
    if (!points || !points.length) return '<div class="dy-empty-block">无真实数据点</div>';
    const W = 460, Hh = 150, L = 38, R = 8, T = 10, B = 22;
    const vals = points.map(function (p) { return p.value; });
    let min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
    if (min === max) { min -= 1; max += 1; }
    const pad = (max - min) * 0.15; min -= pad; max += pad;
    const x = function (i) { return L + (points.length === 1 ? (W - L - R) / 2 : i * (W - L - R) / (points.length - 1)); };
    const y = function (v) { return T + (max - v) * (Hh - T - B) / (max - min); };
    const path = points.map(function (p, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(p.value).toFixed(1); }).join(' ');
    const area = path + ' L' + x(points.length - 1).toFixed(1) + ',' + (Hh - B) + ' L' + x(0).toFixed(1) + ',' + (Hh - B) + ' Z';
    const grid = [0, 0.5, 1].map(function (f) {
      const yy = T + f * (Hh - T - B), vv = max - f * (max - min);
      return '<line x1="' + L + '" y1="' + yy + '" x2="' + (W - R) + '" y2="' + yy + '" stroke="var(--border)"/>' +
        '<text x="' + (L - 4) + '" y="' + (yy + 3) + '" text-anchor="end" font-size="7.5" fill="var(--text-3)">' + Math.round(vv).toLocaleString('zh-CN') + '</text>';
    }).join('');
    const step = Math.max(1, Math.ceil(points.length / 6));
    const xl = points.map(function (p, i) {
      if (i % step !== 0 && i !== points.length - 1) return '';
      return '<text x="' + x(i) + '" y="' + (Hh - 6) + '" text-anchor="middle" font-size="7.5" fill="var(--text-3)">' + esc(String(p.date).slice(5)) + '</text>';
    }).join('');
    return '<svg viewBox="0 0 ' + W + ' ' + Hh + '" class="dy-svg" role="img" aria-label="' + esc(label || '') + '">' +
      '<defs><linearGradient id="dyFill" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="var(--primary)" stop-opacity=".2"/><stop offset="100%" stop-color="var(--primary)" stop-opacity="0"/></linearGradient></defs>' +
      grid + '<path d="' + area + '" fill="url(#dyFill)"/>' +
      '<path d="' + path + '" fill="none" stroke="var(--primary)" stroke-width="2" stroke-linejoin="round"/></svg>';
  }

  /* 05 流量来源占比 */
  function cardTraffic(x) {
    const t = x.trafficShare;
    if (!t) {
      return card('流量来源占比', '', '', '<div class="dy-empty-block">暂无真实流量拆分<div class="hint">需先运行 Listing 诊断获取关键词流量</div></div>', 'traffic');
    }
    const C = 2 * Math.PI * 42;
    let acc = 0;
    const colors = ['#7872F6', '#F5A623'];
    const arcs = t.segments.map(function (sg, i) {
      const frac = (sg.pct || 0) / 100;
      const seg = '<circle cx="60" cy="60" r="42" fill="none" stroke="' + colors[i % 2] + '" stroke-width="12" ' +
        'stroke-dasharray="' + (C * frac).toFixed(1) + ' ' + C.toFixed(1) + '" stroke-dashoffset="' + (-C * acc).toFixed(1) + '" ' +
        'transform="rotate(-90 60 60)"><title>' + esc(sg.label) + ' ' + sg.pct + '%</title></circle>';
      acc += frac; return seg;
    }).join('');
    const legend = t.segments.map(function (sg, i) {
      return '<div class="dy-leg"><i style="background:' + colors[i % 2] + '"></i><span>' + esc(sg.label) + '</span><b>' + (has(sg.pct) ? sg.pct + '%' : '—') + '</b></div>';
    }).join('');
    return card('流量来源占比', '', '',
      '<div class="dy-donut-wrap"><svg viewBox="0 0 120 120" class="dy-donut">' +
      '<circle cx="60" cy="60" r="42" fill="none" stroke="#F0F1F7" stroke-width="12"/>' + arcs +
      '<text x="60" y="57" text-anchor="middle" font-size="12" font-weight="700" fill="var(--text)">' + (t.total || 0).toLocaleString('zh-CN') + '</text>' +
      '<text x="60" y="70" text-anchor="middle" font-size="7" fill="var(--text-3)">关键词总流量</text></svg>' +
      '<div class="dy-legs">' + legend + '</div></div>' +
      '<div class="dy-disclaim">' + esc(t.note || '') + '</div>', 'traffic');
  }

  /* 06 竞品动态 */
  function cardCompetitor(x) {
    const feed = x.competitorFeed || [];
    const rows = feed.slice(0, 4).map(function (f) {
      const up = f.diff > 0;
      return '<div class="dy-comp"><span class="dy-dot c-' + esc(f.type) + '"></span>' +
        '<div class="dy-comp-tx"><b>' + esc(f.asin) + '</b><span>' + esc(f.label) + ' ' + esc(f.from) + ' → ' + esc(f.to) + '</span></div>' +
        '<span class="dy-comp-d ' + (up ? 'up' : 'down') + '">' + (up ? '+' : '') + (f.pct !== null ? f.pct + '%' : f.diff) + '</span></div>';
    }).join('');
    return card('竞品动态', feed.length + ' 条真实变化', '<button class="btn sm" data-act="daily.tab" data-v="competitor">更多 ›</button>',
      (rows ? '<div class="dy-comp-list">' + rows + '</div>' : '<div class="dy-empty">暂无竞品变化<div class="hint">在竞品对标中采集后会出现在这里</div></div>'), 'comp');
  }

  /* 07 平台合规风险 */
  function cardCompliance(x) {
    const c = x.compliance || { risks: [], findings: [] };
    const items = (c.risks || []).slice(0, 2).map(function (r) {
      return '<div class="dy-comp"><span class="dy-dot c-risk"></span><div class="dy-comp-tx"><b>' +
        esc(r.rule || r.title || r.issue_type || '合规风险') + '</b><span>' + esc(r.detail || r.description || '') + '</span></div></div>';
    }).join('');
    const f = (c.findings || []).filter(function (it) { return it.severity === 'P1' || it.severity === 'P2'; }).slice(0, 3).map(function (it) {
      return '<div class="dy-comp"><span class="dy-dot c-risk"></span><div class="dy-comp-tx"><b>' +
        esc(it.issue_type || '诊断发现') + '</b><span>' + esc((it.evidence || []).join('；') || it.recommendation || '') + '</span></div>' +
        '<span class="dy-sev t-' + esc(it.severity) + '">' + esc(it.severity) + '</span></div>';
    }).join('');
    return card('平台合规风险', '', '<button class="btn sm" data-act="daily.tab" data-v="compliance">全部风险 ›</button>',
      (items + f) ? '<div class="dy-comp-list">' + items + f + '</div>' : '<div class="dy-empty">暂无合规检查结果<div class="hint">运行 Listing 诊断后会出现真实合规发现</div></div>', 'risk');
  }

  /* 08 今日重点关注商品 */
  function cardFocus(x) {
    const list = x.focusProducts || [];
    const rows = list.map(function (p) {
      return '<tr data-act="daily.product" data-asin="' + esc(p.asin) + '" data-site="' + esc(p.site) + '">' +
        '<td class="dy-asin">' + esc(p.asin) + '</td>' +
        '<td class="dy-title" title="' + esc(p.title) + '">' + esc(p.title || '—') + '</td>' +
        '<td class="dy-num">' + (has(p.price) ? App.money(p.price, p.currency) : '—') + '</td>' +
        '<td class="dy-num">' + (has(p.stars) ? p.stars : '—') + '</td>' +
        '<td class="dy-num">' + (has(p.bsr) ? '#' + p.bsr : '—') + '</td></tr>';
    }).join('');
    return card('今日重点关注商品', list.length + ' 个监控中', '<button class="btn sm" data-act="nav-view" data-view="data">查看全部 ›</button>',
      list.length ? '<table class="dy-table"><thead><tr><th>ASIN</th><th>商品标题</th><th>价格</th><th>评分</th><th>BSR</th></tr></thead><tbody>' + rows + '</tbody></table>' +
        '<div class="dy-disclaim">价格、评分、BSR 均为西柚 MCP 真实采集值；采集时间 ' + esc(list[0].at ? dt(list[0].at) : '—') + '</div>'
        : '<div class="dy-empty">暂无监控商品</div>', 'focus');
  }

  /* 09 自动化任务执行 */
  function cardRun(x) {
    const a = x.automation || { list: [], summary: {} };
    const rows = (a.list || []).slice(0, 5).map(function (r) {
      const tn = r.status === 'done' ? 'green' : r.status === 'running' ? 'blue' : r.status === 'manual' ? 'orange' : 'red';
      return '<div class="dy-run"><span class="dy-run-ico ' + tn + '">' + (r.status === 'done' ? '✓' : r.status === 'running' ? '◷' : '!') + '</span>' +
        '<div class="dy-run-tx"><b>' + esc(r.name) + '</b><span>' + esc(r.detail) + '</span></div>' +
        '<span class="dy-run-t">' + (r.today ? '今天 ' : '') + dt(r.at) + '</span></div>';
    }).join('');
    return card('自动化任务执行', '今日完成 ' + (a.summary.doneToday || 0) + ' · 待补数 ' + (a.summary.manual || 0),
      '<button class="btn sm" data-act="nav-view" data-view="agent-center">运行记录 ›</button>',
      (rows ? '<div class="dy-run-list">' + rows + '</div>' : '<div class="dy-empty">尚无真实执行记录</div>'), 'run');
  }

  /* ---------------- 其他页签 ---------------- */
  function tabAnomaly(x) {
    const rows = (x.anomalies || []).map(function (a) {
      return '<div class="ops-row"><div class="ops-row-l">' + App.badge(a.severity === 'high' ? '高' : a.severity === 'medium' ? '中' : '低', tone(a.severity)) +
        '<div><b>' + esc(a.asin) + ' · ' + esc(a.typeLabel) + '</b><div class="hint">' + esc(a.description) + '</div>' +
        '<div class="hint">检测 ' + dt(a.detectedAt) + ' · 来源 ' + esc(a.source) + '</div></div></div>' +
        '<div class="ops-row-r">' + App.badge(a.status, a.status === '已解决' ? 'green' : 'orange') + '</div></div>';
    }).join('');
    return '<section class="home-card"><div class="home-sec-head"><div class="home-sec-title"><b>异常预警（' + (x.anomalies || []).length + '）</b>' +
      '<small>计划执行偏差，已排除已解决与已忽略</small></div>' +
      '<div class="home-sec-tools"><button class="btn sm" data-act="nav-view" data-view="monitor">在asin巡检中处理 ›</button></div></div>' +
      (rows ? '<div class="ops-list">' + rows + '</div>' : '<div class="empty">当前没有未处理的异常</div>') + '</section>';
  }
  function tabTodos(x) {
    const rows = (x.todos.list || []).map(function (t) {
      return '<div class="todo-row ' + (t.status === '已完成' ? 'done' : '') + '" data-act="daily.todo" data-key="' + esc(t.key) + '">' +
        '<div class="todo-l">' + App.badge(t.priority, t.priority === 'P1' ? 'red' : t.priority === 'P2' ? 'orange' : 'blue') +
        '<div class="todo-main"><b>' + esc(t.title) + '</b><div class="todo-detail">' + esc(t.detail) + '</div>' +
        '<div class="todo-meta"><span>' + esc(t.module) + '</span><span>来源：' + esc(t.source) + '</span>' +
        (t.owner ? '<span>负责人：' + esc(t.owner) + '</span>' : '') + (t.dueAt ? '<span>截止：' + esc(t.dueAt) + '</span>' : '') + '</div></div></div>' +
        '<div class="todo-r">' + App.badge(t.status, t.status === '已完成' ? 'green' : 'orange') + '<span class="todo-go">›</span></div></div>';
    }).join('');
    return '<section class="home-card">' + (rows ? '<div class="todo-list">' + rows + '</div>' : '<div class="empty">暂无待办</div>') +
      '<div class="home-disclaimer">' + esc(x.todos.note) + '</div></section>';
  }
  function tabCompetitor(x) {
    const feed = x.competitorFeed || [];
    const rows = feed.map(function (f) {
      return '<tr><td>' + App.asinLinkByAsin(f.asin, f.site) + '</td><td>' + esc(f.site) + '</td><td>' + esc(f.label) + '</td>' +
        '<td>' + esc(f.from) + ' → ' + esc(f.to) + '</td><td class="' + (f.diff > 0 ? '' : '') + '">' + (f.diff > 0 ? '+' : '') + (f.pct !== null ? f.pct + '%' : f.diff) + '</td>' +
        '<td class="nowrap">' + esc(f.at) + '</td><td class="hint">' + esc(f.source) + '</td></tr>';
    }).join('');
    return '<section class="home-card"><div class="home-sec-head"><div class="home-sec-title"><b>竞品动态（' + feed.length + '）</b>' +
      '<small>价格 / BSR 真实变化，来自西柚 MCP 采集</small></div></div>' +
      (rows ? '<table class="table"><thead><tr><th>ASIN</th><th>站点</th><th>类型</th><th>变化</th><th>幅度</th><th>日期</th><th>来源</th></tr></thead><tbody>' + rows + '</tbody></table>'
        : '<div class="empty">暂无竞品变化记录<div class="hint">先在竞品对标中建立竞品关系并执行采集</div></div>') + '</section>';
  }
  function tabCompliance(x) {
    const c = x.compliance || { risks: [], findings: [] };
    const all = [].concat(
      (c.risks || []).map(function (r) { return { title: r.rule || r.title || r.issue_type || '合规风险', detail: r.detail || r.description || '', sev: r.severity }; }),
      (c.findings || []).map(function (f) { return { title: f.issue_type || '诊断发现', detail: (f.evidence || []).join('；') || f.recommendation || '', sev: f.severity }; })
    );
    const rows = all.map(function (it) {
      return '<div class="ops-row"><div class="ops-row-l"><span class="ops-ico warn">!</span><div><b>' + esc(it.title) + '</b>' +
        '<div class="hint">' + esc(it.detail) + '</div></div></div><div class="ops-row-r">' + App.badge(it.sev || '待评估', tone(it.sev)) + '</div></div>';
    }).join('');
    return '<section class="home-card"><div class="home-sec-head"><div class="home-sec-title"><b>平台合规风险（' + all.length + '）</b>' +
      '<small>' + esc(c.note || '来自真实诊断与合规检查结果') + '</small></div></div>' +
      (rows || '<div class="empty">暂无合规检查结果<div class="hint">运行 Listing 诊断后会出现真实合规发现</div></div>') + '</section>';
  }
  function tabReports(x) {
    const f = { monitored: (x.focusProducts || []).length, findings: (x.compliance && x.compliance.findings || []).length,
      anomalies: (x.anomalies || []).length, todos: (x.todos.list || []).filter(function (t) { return t.status !== '已完成'; }).length };
    const body = '<dl class="kv"><dt>监控商品</dt><dd>' + f.monitored + ' 个</dd>' +
      '<dt>待处理异常</dt><dd>' + f.anomalies + ' 项</dd>' +
      '<dt>未完成待办</dt><dd>' + f.todos + ' 项</dd>' +
      '<dt>诊断发现</dt><dd>' + f.findings + ' 条</dd>' +
      '<dt>关键词总流量</dt><dd>' + (x.trafficShare ? (x.trafficShare.total || 0).toLocaleString('zh-CN') + '（' + x.trafficShare.rows + ' 个关键词合计）' : '未接入') + '</dd></dl>';
    return '<section class="home-card"><div class="home-sec-head"><div class="home-sec-title"><b>运营简报</b>' +
      '<small>基于当前真实数据自动汇总，可导出或交给 AI 生成周报</small></div>' +
      '<div class="home-sec-tools"><button class="btn sm" data-act="daily.report">生成日报</button>' +
      '<button class="btn sm primary" data-act="daily.weekly">生成周报</button></div></div>' + body + '</section>';
  }

  /* ---------------- 交互 ---------------- */
  D.tab = function (ds) { S.tab = ds.v; App.render(); };
  D.range = function (ds) { S.days = Number(ds.v); App.render(); };
  D.trendKey = function (ds) { S.trendKey = ds.v; App.render(); };
  D.todoTab = function (ds) { S.todoTab = ds.v; App.render(); };
  D.refresh = function () {
    App.call('ops.page', { view: 'daily' }).then(function (r) {
      if (r && r.ok) { S.data = r; App.render(); App.toast('已按最新真实记录重新汇总（0 积分）', 'ok'); }
    });
  };
  D.collect = async function () {
    const ok = w.confirm('「执行每日巡检」将真实调用西柚 MCP 采集所有监控商品的价格/促销/BSR，会消耗 credits。继续？');
    if (!ok) return App.toast('已取消，未消耗积分', 'error');
    App.toast('正在调用西柚 MCP 采集真实数据…');
    const r = await App.call('collect', {});
    if (r.ok) {
      App.toast('巡检完成：' + (r.results || []).length + ' 条', 'ok');
      await App.refresh(); return D.refresh();
    }
    App.toast(r.error || '巡检失败', 'error');
  };
  D.metric = function (ds) {
    const x = S.data; const m = (x.metricCatalog || x.metrics || []).find(function (v) { return v.id === ds.id; });
    if (!m) return;
    App.modal({ title: m.label, body:
      '<div class="notice">' + (m.status === 'no_source' ? '该指标当前没有真实数据源，工作台不会估算或填充演示数字。' : '该指标来自真实已落库数据。') + '</div>' +
      '<dl class="kv"><dt>指标</dt><dd>' + esc(m.label) + '</dd><dt>当前值</dt><dd><b style="font-size:16px">' + esc(m.display) + '</b></dd>' +
      '<dt>数据源</dt><dd>' + esc(m.source || '无') + '</dd><dt>说明</dt><dd>' + esc(m.note || '—') + '</dd></dl>',
      footer: '<button class="btn" data-act="modal-close">关闭</button>' +
        (m.view ? '<button class="btn primary" data-act="nav-view" data-view="' + esc(m.view) + '">进入对应页面</button>' : '') });
  };
  D.ano = function (ds) {
    const a = (S.data.anomalies || []).find(function (v) { return v.id === ds.id; });
    if (!a) return;
    App.modal({ title: '异常详情 · ' + a.asin, cls: 'drawer', body:
      '<div class="notice">' + esc(a.description) + '</div><dl class="kv">' +
      '<dt>ASIN</dt><dd>' + App.asinLinkByAsin(a.asin, a.site) + '</dd>' +
      '<dt>类型</dt><dd>' + esc(a.typeLabel) + '</dd><dt>严重程度</dt><dd>' + App.badge(a.severity, tone(a.severity)) + '</dd>' +
      '<dt>检测时间</dt><dd>' + dt(a.detectedAt) + '</dd><dt>处理状态</dt><dd>' + esc(a.status) + '</dd>' +
      '<dt>数据来源</dt><dd>' + esc(a.source) + '</dd></dl>',
      footer: '<button class="btn" data-act="modal-close">关闭</button>' +
        '<button class="btn primary" data-act="nav-view" data-view="monitor">去asin巡检处理 ›</button>' });
  };
  D.todo = function (ds) { return w.Views.actions.home['todo.detail'](ds); };
  D.product = function (ds) {
    const p = (S.data.focusProducts || []).find(function (v) { return v.asin === ds.asin && v.site === ds.site; });
    if (!p) return;
    App.modal({ title: '商品数据 · ' + p.asin, cls: 'drawer', body:
      '<div class="notice">以下全部为西柚 MCP 真实采集值，未取到的字段显示为空。</div><dl class="kv">' +
      '<dt>ASIN</dt><dd>' + App.asinLinkByAsin(p.asin, p.site) + '</dd>' +
      '<dt>标题</dt><dd>' + esc(p.title || '—') + '</dd><dt>站点</dt><dd>' + esc(p.site) + '</dd>' +
      '<dt>分组</dt><dd>' + esc(p.group || '—') + '</dd>' +
      '<dt>当前价格</dt><dd>' + (has(p.price) ? App.money(p.price, p.currency) : '—') + '</dd>' +
      '<dt>评分</dt><dd>' + (has(p.stars) ? p.stars + ' / ' + (p.ratings || 0) + ' 条' : '—') + '</dd>' +
      '<dt>BSR</dt><dd>' + (has(p.bsr) ? '#' + p.bsr : '—') + '</dd>' +
      '<dt>最近采集</dt><dd>' + dt(p.at) + '</dd><dt>来源</dt><dd>' + esc(p.source) + '</dd></dl>',
      footer: '<button class="btn" data-act="modal-close">关闭</button>' +
        '<button class="btn primary" data-act="nav-view" data-view="data">在数据中心查看 ›</button>' });
  };
  D.report = async function () {
    App.toast('正在创建真实日报任务…');
    const r = await App.call('agent.task.create', { question: '生成今日运营日报' });
    if (!r.ok) return App.toast(r.error || '创建失败', 'error');
    await runTask(r.task.id);
  };
  D.weekly = async function () {
    App.toast('正在创建真实周报任务…');
    const r = await App.call('agent.task.create', { question: '生成本周运营周报' });
    if (!r.ok) return App.toast(r.error || '创建失败', 'error');
    await runTask(r.task.id);
  };
  async function runTask(id) {
    const g = await App.call('agent.task.get', { id: id });
    if (!g.ok) return App.toast('任务不存在', 'error');
    for (let i = 0; i < g.task.steps.length; i++) {
      const r = await App.call('agent.task.step', { taskId: id, index: i });
      if (r.awaitingApproval) { App.toast('需要人工审批，请到 AI 总司令确认', 'error'); break; }
    }
    const f = await App.call('agent.task.get', { id: id });
    App.toast(f.ok ? '已完成：' + f.task.title : '执行结束', f.ok && f.task.status === 'done' ? 'ok' : 'error');
  }

  /* 筛选栏 change */
  Views.changes = Views.changes || {};
  Views.changes.dailySite = function (el) { S.site = el.value; App.render(); };

  w.DailyOps = {
    init: function () {
      return new Promise(function (resolve) {
        App.call('ops.page', { view: 'daily' }).then(function (r) {
          if (r && r.ok) S.data = r;
          resolve();
        }).catch(function () { resolve(); });
      });
    }, state: S
  };
  w.Views.daily = Views.daily;
})(window);
