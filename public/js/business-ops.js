/* 业务聚合页：Listing 与内容 / 广告运营 / 关键词与搜索 / 客服与售后 / 库存与备货 / 利润与定价
   统一渲染范式：指标 → 真实数据区 → 未接入说明 → 可调用能力（不可用的明确禁用） */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  Views.actions.bizops = Views.actions.bizops || {};
  const B = Views.actions.bizops;
  const S = { data: {}, loading: {}, tab: {} };

  function esc(x) { return App.esc(x); }
  function dt(iso) { return App.date(iso); }
  function has(v) { return v !== null && v !== undefined && v !== ''; }

  const RENDER = {
    'keyword-ops': renderKeyword,
    inventory: renderInventory
  };

  function head(x, extra, view) {
    return '<div class="page-head"><div><h1 class="page-title">' + esc(x.meta.label) + '</h1>' +
      '<p class="page-desc">' + esc(x.meta.desc) + '</p></div>' +
      '<div class="home-head-actions">' + (extra || '') +
      '<button class="btn primary sm" data-act="ai.open">✦ 让 AI 助手处理</button></div></div>' +
      (view && w.AgentBrief ? w.AgentBrief.head(view) : '');
  }

  function metricCards(list) {
    if (!list || !list.length) return '';
    return '<div class="home-metrics daily-metrics">' + list.map(function (m) {
      const no = m.status === 'no_source';
      return '<button class="home-metric ' + (no ? 'nosource' : '') + '" data-act="home.metric.open" data-id="' + esc(m.id) + '">' +
        '<div class="hm-top"><span class="hm-ico tone-' + esc(m.tone) + '">' + (no ? '—' : '#') + '</span><span class="hm-label">' + esc(m.label) + '</span>' +
        (no ? '<span class="hm-tag">未接入</span>' : '') + '</div>' +
        '<div class="hm-value ' + (no ? 'muted' : '') + '">' + esc(m.display) + '</div>' +
        '<div class="hm-sub">' + esc(no ? '点击查看接入说明' : (m.source || '')) + '</div></button>';
    }).join('') + '</div>';
  }

  function skillRow(list) {
    return '<div class="skill-grid">' + (list || []).map(function (s) {
      const dis = !s.real;
      return '<div class="skill-card ' + (dis ? 'off' : '') + '">' +
        '<div class="skill-h"><b>' + esc(s.name) + '</b>' + App.badge(s.kind, s.kind === 'Skill' ? 'purple' : s.kind === 'Agent' ? 'blue' : 'green') + '</div>' +
        '<div class="hint">' + esc(s.note) + '</div>' +
        '<div class="skill-f">' + (dis ? '<span class="skill-off">未接入 · 不可运行</span>' :
          '<button class="btn sm" data-act="bizops.skill" data-view="' + esc(s.view || '') + '" data-ask="' + esc(s.ask || '') + '">进入</button>') +
        '</div></div>';
    }).join('') + '</div>';
  }

  function sourceList(list) {
    return '<div class="src-list">' + (list || []).map(function (r) {
      const ok = /已连接|可用/.test(r.status);
      return '<div class="src-row"><span class="src-dot ' + (ok ? 'on' : 'off') + '"></span>' +
        '<div class="src-main"><b>' + esc(r.name) + '</b><span>' + esc(r.need || r.detail || '') + '</span></div>' +
        App.badge(r.status, ok ? 'green' : 'orange') + '</div>';
    }).join('') + '</div>';
  }

  /* ---------- Listing 与内容 ---------- */
  function renderListing(x) {
    const l = x.latest;
    const sev = x.bySeverity || {};
    const headExtra = '<button class="btn sm" data-act="bizops.diagNew">＋ 新建 Listing 诊断</button>' +
      (l ? '<button class="btn sm" data-act="bizops.nav" data-view="diagnosis">打开九章工作台 ›</button>' : '');
    let body = head(x, headExtra);
    if (!l) {
      body += '<div class="card"><div class="empty">还没有 Listing 诊断记录<div class="hint">诊断会真实调用西柚 MCP 采集 Listing 内容、流量、订单与关键词，按接口消耗 credits</div>' +
        '<button class="btn primary" style="margin-top:12px" data-act="bizops.diagNew">为监控商品创建诊断</button></div></div>';
      return body + skillsCard(x);
    }
    body += '<div class="ops-cards">' +
      card('最新诊断', l.asin + ' · ' + l.site, dt(l.createdAt), 'purple') +
      card('待审发现', (sev.P1 || 0) + ' P1 / ' + (sev.P2 || 0) + ' P2', 'P3 ' + (sev.P3 || 0) + ' 项', 'orange') +
      card('关键词覆盖', (x.keywordCoverage || []).length + ' 个', '来自真实排名查询', 'blue') +
      card('优化建议', (x.suggestions || []).length + ' 条', '需人工审核后采用', 'green') + '</div>';
    const findings = (x.findings || []).map(function (f) {
      return '<div class="ops-row"><div class="ops-row-l">' + App.badge(f.severity || '—', f.severity === 'P1' ? 'red' : f.severity === 'P2' ? 'orange' : 'blue') +
        '<div><b>' + esc(f.issue || '发现') + '</b><div class="hint">' + esc((f.evidence || []).join('；') || f.recommendation || '') + '</div>' +
        '<div class="hint">来源 ' + esc(f.source || '—') + ' · 置信度 ' + esc(f.confidence || '—') + '</div></div></div>' +
        '<div class="ops-row-r">' + App.badge(f.review || '待审核', f.review === '已采纳' ? 'green' : 'orange') + '</div></div>';
    }).join('');
    body += '<section class="home-card"><div class="home-sec-head"><div class="home-sec-title"><b>诊断发现（' + (x.findings || []).length + '）</b><small>每条都带来源与置信度，待人工审核</small></div></div>' +
      (findings || '<div class="empty">暂无发现</div>') + '</section>';
    const cov = (x.keywordCoverage || []).map(function (c) {
      return '<tr><td>' + esc(c.keyword || '') + '</td><td>' + esc(c.keywordZh || '—') + '</td><td>' + (has(c.traffic) ? esc(c.traffic) : '—') + '</td>' +
        '<td>' + (has(c.rank) ? esc(c.rank) : '—') + '</td><td>' + (has(c.advertisingTraffic) ? esc(c.advertisingTraffic) : '—') + '</td>' +
        '<td class="hint">' + esc(c.status || '—') + '</td></tr>';
    }).join('');
    if (cov) body += '<section class="home-card"><div class="home-sec-head"><div class="home-sec-title"><b>关键词覆盖</b><small>get_asin_keywords 真实返回</small></div></div>' +
      '<table class="table"><thead><tr><th>关键词</th><th>中文</th><th>流量</th><th>自然排名</th><th>广告流量</th><th>状态</th></tr></thead><tbody>' + cov + '</tbody></table></section>';
    body += '<section class="home-card"><div class="home-sec-head"><div class="home-sec-title"><b>版本与素材</b><small>内容版本、图片建议均由诊断任务生成</small></div></div>' +
      '<div class="ops-cards">' + card('内容版本', (x.versions || []).length + ' 个', '可回滚', 'purple') +
      card('图片建议', (x.images || []).length + ' 条', '不含生成图', 'blue') + '</div>' +
      '<div class="home-disclaimer">Listing 生成类能力需要大模型；未配置模型时不会产出文案。所有 A+ / 图片建议均为「建议」，不代表已上线。</div></section>';
    return body + skillsCard(x);
  }

  /* ---------- 广告运营 ---------- */
  /* ---------- 关键词与搜索 ---------- */
  function renderKeyword(x) {
    let body = head(x, '<button class="btn sm" data-act="bizops.nav" data-view="selection">去建词库 ›</button>', 'keyword-ops');
    body += '<div class="notice-card">' + esc(x.notice) + '</div>';
    body += '<section class="home-card"><div class="home-sec-head"><div class="home-sec-title"><b>诊断关键词（' + (x.keywords || []).length + '）</b><small>含真实流量、排名与广告/自然拆分</small></div></div>';
    if ((x.keywords || []).length) {
      body += '<table class="table"><thead><tr><th>关键词</th><th>中文</th><th>流量</th><th>排名</th><th>广告流量</th><th>CVR</th></tr></thead><tbody>' +
        x.keywords.map(function (k) {
          return '<tr><td>' + esc(k.keyword || '') + '</td><td>' + esc(k.keywordZh || '—') + '</td>' +
            '<td>' + (has(k.traffic) ? esc(k.traffic) : '—') + '</td><td>' + (has(k.rank) ? esc(k.rank) : '—') + '</td>' +
            '<td>' + (has(k.ad) ? esc(k.ad) : '—') + '</td><td>' + (has(k.cvr) ? esc(k.cvr) : '—') + '</td></tr>';
        }).join('') + '</tbody></table>';
    } else body += '<div class="empty">暂无关键词数据<div class="hint">运行 Listing 诊断或将关键词调研结果导入后会出现</div></div>';
    body += '</section>';
    if ((x.rankTrack || []).length) {
      body += '<section class="home-card"><div class="home-sec-head"><div class="home-sec-title"><b>排名追踪</b><small>排名时间点来自真实查询</small></div></div>' +
        '<table class="table"><thead><tr><th>关键词</th><th>排名</th><th>页</th><th>查询时间</th></tr></thead><tbody>' +
        x.rankTrack.map(function (r) { return '<tr><td>' + esc(r.keyword) + '</td><td>' + esc(r.rank) + '</td><td>' + esc(r.page || '—') + '</td><td class="nowrap">' + dt(r.at) + '</td></tr>'; }).join('') +
        '</tbody></table></section>';
    }
    return body + skillsCard(x);
  }

  /* ---------- 客服与售后 ---------- */
  /* ---------- 库存与备货 ---------- */
  function renderInventory(x) {
    let body = head(x, '', 'inventory');
    body += '<div class="notice-card">' + esc(x.notice) + '</div>';
    body += '<section class="home-card"><div class="home-sec-head"><div class="home-sec-title"><b>库存数据源</b><small>缺任一输入都无法计算可售天数</small></div></div>' + sourceList(x.stockSources) + '</section>';
    if ((x.products || []).length) {
      body += '<section class="home-card"><div class="home-sec-head"><div class="home-sec-title"><b>监控商品（' + x.products.length + '）</b><small>最近一次真实采集时间，用于判断数据是否过期</small></div></div>' +
        '<table class="table"><thead><tr><th>ASIN</th><th>站点</th><th>分组</th><th>最近采集</th><th>数据新鲜度</th></tr></thead><tbody>' +
        x.products.map(function (p) {
          const stale = p.stale === null ? '无记录' : (p.stale > 7 ? p.stale + ' 天前' : p.stale + ' 天前');
          return '<tr><td>' + App.asinLinkByAsin(p.asin, p.site) + '</td><td>' + esc(p.site) + '</td><td>' + esc(p.group || '—') + '</td>' +
            '<td class="nowrap">' + dt(p.lastAt) + '</td><td>' + App.badge(stale, p.stale === null ? 'gray' : p.stale > 7 ? 'orange' : 'green') + '</td></tr>';
        }).join('') + '</tbody></table></section>';
    }
    return body + skillsCard(x);
  }

  /* ---------- 利润与定价 ---------- */
  function card(t, v, s, tone) {
    return '<div class="ops-card tone-' + esc(tone) + '"><div class="ops-card-t">' + esc(t) + '</div>' +
      '<div class="ops-card-v">' + esc(v) + '</div><div class="ops-card-s">' + esc(s) + '</div></div>';
  }
  function skillsCard(x) {
    return '<section class="home-card"><div class="home-sec-head"><div class="home-sec-title"><b>本页能力</b><small>注册在 AI 应用中心，与助手共享同一执行引擎</small></div>' +
      '<div class="home-sec-tools"><button class="btn sm" data-act="bizops.nav" data-view="ai-apps">打开 AI 应用中心 ›</button></div></div>' +
      skillRow(x.skills) + '</section>';
  }

  /* ---- 视图注册 ---- */
  Object.keys(RENDER).forEach(function (view) {
    Views[view] = function () {
      const x = S.data[view];
      if (!x) {
        return '<div class="page-head"><div><h1 class="page-title">' + esc((w.WorkbenchNav && w.WorkbenchNav.TITLES[view]) || view) + '</h1>' +
          '<p class="page-desc">正在读取真实业务数据…</p></div></div>' +
          '<div class="card"><div class="empty">正在加载<div class="hint">数据来自本工作台真实落库记录，不消耗积分</div></div></div>';
      }
      if (x.ok === false) return '<div class="card"><div class="notice">加载失败：' + esc(x.error || '未知错误') + '</div></div>';
      return RENDER[view](x);
    };
    Views.bind[view] = function () {
      if (w.AgentBrief) w.AgentBrief.ensure(view);
      if (S.data[view] || S.loading[view]) return;
      S.loading[view] = true;
      App.call('ops.page', { view: view }).then(function (r) {
        S.loading[view] = false;
        if (r) { S.data[view] = r; App.render(); }
      }).catch(function () { S.loading[view] = false; });
    };
  });

  /* ---- 交互 ---- */
  B.nav = function (ds) { if (w.App.navigateView) w.App.navigateView(ds.view); };
  B.skill = function (ds) {
    if (ds.view) return w.App.navigateView(ds.view);
    if (ds.ask && w.AIAssistant && w.AIAssistant.ask) return w.AIAssistant.ask(ds.ask);
    return w.App.navigateView('ai-apps');
  };
  B.diagNew = function () {
    // 复用巡检模块的 AI 诊断入口
    const d = S.data.listing;
    if (d && d.latest) {
      const A = (w.Views.actions.inspection || {});
      if (A['ai.diagnosis']) return A['ai.diagnosis']({ asin: d.latest.asin, site: d.latest.site });
    }
    if (w.App.navigateView) return w.App.navigateView('monitor');
    App.toast('请先在 我的 ASIN 巡检 中选择商品发起诊断', 'error');
  };
  B.traffic = function () {
    // 广告运营页已下线，流量拆分改由运营聚合数据提供（原店铺巡检已下线）
    const t = (S.data.daily && S.data.daily.trafficShare) || null;
    if (!t) return App.toast('暂无流量拆分数据', 'error');
    App.modal({ title: '流量拆分（真实）', cls: 'wide', body: '<div class="notice">' + esc(t.note) + '</div>' +
      '<table class="table"><thead><tr><th>来源</th><th>流量</th><th>占比</th></tr></thead><tbody>' +
      (t.segments || t.rows || []).map(function (r) {
        return '<tr><td>' + esc(r.label || r.keyword) + '</td><td>' + esc(r.value !== undefined ? r.value : r.total) +
          '</td><td>' + esc(r.pct !== undefined ? r.pct + '%' : '—') + '</td></tr>';
      }).join('') +
      '</tbody></table>', footer: '<button class="btn" data-act="modal-close">关闭</button>' });
  };

  w.BusinessOps = {
    PAGES: { 'keyword-ops': 1, inventory: 1 },
    init: function (view) {
      if (!RENDER[view]) return Promise.resolve();
      return new Promise(function (resolve) {
        App.call('ops.page', { view: view }).then(function (r) {
          if (r) S.data[view] = r;
          resolve();
        }).catch(function () { resolve(); });
      });
    },
    state: S
  };
})(window);
