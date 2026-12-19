/* 新品推广节奏监控 · 前端
 *
 * 两个页面：
 *   首页：横向长图矩阵（产品 × 六周期），点箭头展开待办，点产品名进详情
 *   详情：7 个页签（推广总览/推广计划/关键词追踪/广告表现/回本核算/操作记录/复盘与成果）
 *
 * 视觉延续羊帆出海紫白配色。
 */
(function (w) {
  'use strict';
  const App = w.App;

  const S = {
    loading: false, err: '', data: null,
    filters: { site: '', shop: '', owner: '', state: '', q: '' },
    openId: null, detail: null, tab: 'overview',
    expanded: {}, opForm: false
  };

  function arr(x) { return Array.isArray(x) ? x : []; }
  function esc(x) { return App.esc(x); }
  function num(x) { const n = Number(x); return isFinite(n) ? n : 0; }
  function d10(x) { return String(x || '').slice(0, 10).replace(/-/g, '/'); }
  function yuan(x) { return '¥' + num(x).toLocaleString('zh-CN', { maximumFractionDigits: 0 }); }
  function pct(x) { return x === null || x === undefined ? '—' : x + '%'; }

  /* ================= 首页 ================= */
  function listView() {
    if (S.loading && !S.data) return '<div class="pm-page"><div class="pm-load">正在读取推广数据…</div></div>';
    if (S.err) {
      return '<div class="pm-page"><div class="pm-err"><b>无法读取推广数据</b><div>' + esc(S.err) + '</div>' +
        '<button class="btn sm primary" data-act="pm.refresh">重试</button></div></div>';
    }
    const d = S.data || {};
    const rows = arr(d.products);
    const sum = d.summary || {};
    const f = d.filters || {};

    return '<div class="pm-page">' +
      '<div class="pm-head"><h1 class="pm-h1">新品推广节奏监控</h1>' +
      '<button class="btn primary" data-act="pm.new">＋ 添加推广产品</button></div>' +

      /* 统计 */
      '<div class="pm-stats">' +
      statCard('推广中新品', num(sum.total), 'in', '') +
      statCard('符合预期', num(sum.normal), 'ok', 'green') +
      statCard('低于预期', num(sum.low), 'low', 'orange') +
      statCard('存在风险', num(sum.risk), 'risk', 'red') +
      '</div>' +

      /* 筛选 */
      '<div class="pm-filters">' +
      sel('site', S.filters.site, '站点', arr(f.sites)) +
      sel('shop', S.filters.shop, '店铺', arr(f.shops)) +
      sel('owner', S.filters.owner, '负责人', arr(f.owners)) +
      sel('state', S.filters.state, '推广状态', [
        { key: 'normal', name: '符合预期' }, { key: 'low', name: '低于预期' }, { key: 'risk', name: '存在风险' }
      ]) +
      '<input class="pm-search" id="pmSearch" placeholder="产品搜索" value="' + esc(S.filters.q) + '" data-chg="pm.f.q" />' +
      '</div>' +

      /* 矩阵 */
      (rows.length ? matrix(rows) :
        '<div class="pm-empty"><b>还没有推广中的新品</b><div>' +
        esc(d.note || '从「新品项目管理」确认上市后自动同步，或手动添加已上市的 ASIN。') + '</div>' +
        '<button class="btn primary sm" data-act="pm.new" style="margin-top:14px">＋ 添加推广产品</button></div>') +

      '<div class="pm-legend">' +
      '<span><i class="pm-dot past"></i>已过周期</span>' +
      '<span><i class="pm-dot current"></i>当前推广周期</span>' +
      '<span><i class="pm-dot future"></i>未到周期</span>' +
      '</div>' +
      '<div class="pm-hint">点左侧箭头展开当前周期待办；点产品名称进入推广详情。</div>' +
      '</div>';
  }

  function statCard(label, val, kind, tone) {
    return '<div class="pm-stat ' + (tone || '') + '">' +
      '<div class="pm-stat-h"><span>' + esc(label) + '</span><i class="pm-stat-i ' + esc(kind) + '"></i></div>' +
      '<div class="pm-stat-v">' + val + '</div></div>';
  }

  function sel(key, cur, ph, opts) {
    return '<select class="pm-sel" data-chg="pm.f.' + key + '">' +
      '<option value="">' + esc(ph) + ' ⌄</option>' +
      opts.map(function (o) {
        return '<option value="' + esc(o.key) + '"' + (cur === o.key ? ' selected' : '') + '>' + esc(o.name) + '</option>';
      }).join('') + '</select>';
  }

  /* 横向长图矩阵 */
  function matrix(rows) {
    const cycles = arr(rows[0].cycles);
    return '<div class="pm-matrix">' +
      '<div class="pm-mrow pm-mhead">' +
      '<span class="pm-mname">产品</span>' +
      '<span class="pm-mcell">上市</span>' +
      cycles.map(function (c) { return '<span class="pm-mcell pm-ccell">' + esc(c.name) + '</span>'; }).join('') +
      '<span class="pm-mcell">达成率</span>' +
      '<span class="pm-mcell">回本</span>' +
      '</div>' +
      rows.map(function (p) { return row(p, cycles); }).join('') +
      '</div>';
  }

  function row(p, cycles) {
    const open = !!S.expanded[p.id];
    return '<div class="pm-mgroup">' +
      '<div class="pm-mrow' + (open ? ' open' : '') + '">' +
      '<span class="pm-mname">' +
      '<button class="pm-arrow" data-act="pm.toggle" data-id="' + esc(p.id) + '" title="展开待办">' + (open ? '▾' : '▸') + '</button>' +
      '<span class="pm-pn"><b data-act="pm.open" data-id="' + esc(p.id) + '">' + esc(p.name) + '</b>' +
      '<small>' + esc(p.siteLabel) + (p.shop ? ' · ' + esc(p.shop) : '') +
      (p.owner ? ' · ' + esc(p.owner) : '') + ' · D' + p.dayIndex + '</small></span>' +
      '</span>' +
      '<span class="pm-mcell pm-date">' + esc(d10(p.launchDate)) + '</span>' +
      cycles.map(function (c) {
        const cs = arr(p.cycleStates).find(function (x) { return x.key === c.key; }) || {};
        const isCur = cs.state === 'current';
        return '<span class="pm-mcell"><span class="pm-cbox ' + esc(cs.state) + '" title="D' + c.start + '–D' + c.end + '">' +
          (isCur ? '<em>' + esc(p.cycleName) + '</em>' : '') + '</span></span>';
      }).join('') +
      '<span class="pm-mcell pm-rate">' + rateChip(p.achieveRate) + '</span>' +
      '<span class="pm-mcell pm-pb">' +
      '<b>' + (p.paybackRate === null ? '—' : p.paybackRate + '%') + '</b>' +
      '<small>' + esc(p.paybackLabel || '') + '</small></span>' +
      '</div>' +
      (open ? todoRow(p) : '') +
      '</div>';
  }

  function rateChip(r) {
    if (r === null || r === undefined) return '<span class="pm-chip gray">—</span>';
    const tone = r >= 95 ? 'green' : (r >= 70 ? 'orange' : 'red');
    return '<span class="pm-chip ' + tone + '">' + r + '%</span>';
  }

  /* 展开：当前周期待办 */
  function todoRow(p) {
    const todos = arr(p.tasks).filter(function (t) {
      return t.cycleKey === p.cycleKey && t.state !== 'done' && t.state !== 'skipped';
    });
    const overdue = arr(p.tasks).filter(function (t) { return t.state === 'overdue'; });
    return '<div class="pm-mrow pm-todos">' +
      '<div class="pm-todolist">' +
      '<div class="pm-todoh">当前周期待办（' + esc(p.cycleName) + ' ' + esc(p.cycleRange) + '）' +
      (overdue.length ? '<b class="pm-ovd">' + overdue.length + ' 项已逾期</b>' : '') + '</div>' +
      (todos.length ? todos.map(function (t) {
        return '<button class="pm-todo' + (t.state === 'overdue' ? ' od' : '') + '" data-act="pm.task" data-id="' + esc(p.id) +
          '" data-cycle="' + esc(t.cycleKey) + '" data-task="' + esc(t.key) + '">' +
          '<i>' + (t.state === 'overdue' ? '!' : '○') + '</i>' +
          '<span>' + esc(t.name) + '</span>' +
          '<em>D' + t.dueDay + (t.state === 'overdue' ? ' · 逾期' + t.overdueDays + '天' : '') + '</em></button>';
      }).join('') : '<div class="pm-nodod">当前周期没有待办，做得不错。</div>') +
      (arr(p.risks).length ? '<div class="pm-riskbox">' + arr(p.risks).map(function (r) {
        return '<div class="pm-risk ' + esc(r.level) + '"><b>' + esc(r.title) + '</b><span>' + esc(r.detail) + '</span></div>';
      }).join('') + '</div>' : '') +
      '</div></div>';
  }

  /* ================= 详情 ================= */
  const TABS = [
    { id: 'overview', name: '推广总览' },
    { id: 'plan', name: '推广计划' },
    { id: 'keywords', name: '关键词追踪' },
    { id: 'ads', name: '广告表现' },
    { id: 'payback', name: '回本核算' },
    { id: 'ops', name: '操作记录' },
    { id: 'reviews', name: '复盘与成果' }
  ];

  function detailView() {
    const d = S.detail;
    if (!d) return '<div class="pm-page"><div class="pm-load">正在读取推广详情…</div></div>';
    const p = d.product || {};
    const tone = p.state === 'risk' ? 'red' : (p.state === 'low' ? 'orange' : 'green');

    return '<div class="pm-page">' +
      '<button class="btn sm pm-back" data-act="pm.back">← 返回列表</button>' +
      '<div class="pm-dhead">' +
      '<div><h1 class="pm-h1">' + esc(p.name) + '</h1>' +
      '<p class="pm-dsub">' + esc(p.siteLabel) + ' · ASIN：' + esc(p.asin || '—') +
      ' · 负责人：' + esc(p.owner || '—') + '<br>实际上市：' + esc(d10(p.launchDate)) + '</p></div>' +
      '<div class="pm-dhead-r">' +
      '<div class="pm-daybg"><b>D' + p.dayIndex + '</b><span>' + esc(p.cycleName) + '</span></div>' +
      '<span class="pm-chip ' + tone + '">' + esc(p.stateLabel) + '</span></div></div>' +

      '<div class="pm-tabs">' + TABS.map(function (t) {
        return '<button class="' + (S.tab === t.id ? 'on' : '') + '" data-act="pm.tab" data-v="' + t.id + '">' + t.name + '</button>';
      }).join('') + '</div>' +

      '<div class="pm-tabbody">' + tabBody(d, p) + '</div></div>';
  }

  function tabBody(d, p) {
    if (S.tab === 'overview') return overviewTab(d, p);
    if (S.tab === 'plan') return planTab(d, p);
    if (S.tab === 'keywords') return keywordsTab(d, p);
    if (S.tab === 'ads') return adsTab(d, p);
    if (S.tab === 'payback') return paybackTab(d, p);
    if (S.tab === 'ops') return opsTab(d, p);
    if (S.tab === 'reviews') return reviewsTab(d, p);
    return '';
  }

  /* 01 推广总览 */
  function overviewTab(d, p) {
    const o = p.overview || {};
    const goals = arr(o.goals);
    const trend = arr(o.trend);
    return '<div class="pm-sec">' +
      '<div class="pm-sec-h"><b>新品推广节奏</b><span>' + esc(o.current ? o.current.range : '') + '</span></div>' +
      '<div class="pm-rail">' + arr(o.cycles).map(function (c, i) {
        return '<div class="pm-rail-i ' + esc(c.state) + '">' +
          '<span class="pm-rail-d">D' + c.start + '–D' + c.end + '</span>' +
          '<b>' + esc(c.name) + '</b></div>' +
          (i < arr(o.cycles).length - 1 ? '<i class="pm-rail-l"></i>' : '');
      }).join('') + '</div></div>' +

      '<div class="pm-sec">' +
      '<div class="pm-sec-h"><b>推广目标与实际表现</b><span>' + esc(o.current ? o.current.name : '') +
      ' · 达成 ' + pct(o.achieveRate) + '</span></div>' +
      '<div class="pm-goals">' + goals.map(function (g) {
        return '<div class="pm-goal">' +
          '<span>' + esc(g.name) + '</span>' +
          '<b>' + (g.actual === null ? '—' : g.actual) + '</b>' +
          '<small>目标 ' + g.target + (g.unit === '%' ? '%' : '') + '</small>' +
          '<div class="pm-gbar"><i class="' + (g.rate === null ? 'na' : (g.rate >= 95 ? 'ok' : (g.rate >= 70 ? 'mid' : 'bad'))) +
          '" style="width:' + Math.min(100, num(g.rate)) + '%"></i></div></div>';
      }).join('') + '</div></div>' +

      (trend.length ? '<div class="pm-sec"><div class="pm-sec-h"><b>计划销量 vs 实际销量</b></div>' + trendChart(trend) + '</div>'
        : '<div class="pm-sec"><div class="pm-sec-h"><b>计划销量 vs 实际销量</b></div>' +
          '<div class="pm-empty-s">还没有趋势数据。录入每日实际销量后，这里会画出计划与实际的对比曲线。</div></div>') +

      '<div class="pm-row">' +
      '<div class="pm-sec pm-half"><div class="pm-sec-h"><b>当前待办事项</b></div>' +
      (arr(o.todos).length ? arr(o.todos).map(function (t) {
        return '<button class="pm-todo" data-act="pm.task" data-id="' + esc(p.id) + '" data-cycle="' + esc(t.cycleKey) +
          '" data-task="' + esc(t.key) + '"><i>' + (t.state === 'overdue' ? '!' : '○') + '</i>' +
          '<span>' + esc(t.name) + '</span><em>D' + t.dueDay + '</em></button>';
      }).join('') : '<div class="pm-empty-s">当前周期没有待办。</div>') + '</div>' +

      '<div class="pm-sec pm-half"><div class="pm-sec-h"><b>异常与风险提醒</b></div>' +
      (arr(o.risks).length ? arr(o.risks).map(function (r) {
        return '<div class="pm-risk ' + esc(r.level) + '"><b>' + esc(r.title) + '</b>' +
          '<span>' + esc(r.detail) + '</span>' +
          (r.suggest ? '<em>建议：' + esc(r.suggest) + '</em>' : '') + '</div>';
      }).join('') : '<div class="pm-empty-s">暂无异常。</div>') + '</div>' +
      '</div>';
  }

  /* 趋势折线：计划 vs 实际。
     带 Y 轴刻度与网格线 —— 没有刻度就无法判断差距有多大，只能看出"有两条线"。 */
  function trendChart(trend) {
    const W = 720, H = 170, padL = 40, padR = 12, padT = 12, padB = 26;
    const iw = W - padL - padR, ih = H - padT - padB;
    const max = Math.max(1, Math.max.apply(null, trend.map(function (t) {
      return Math.max(num(t.plan), num(t.actual));
    })));
    /* 取整到好看的刻度（1/2/5 × 10^n） */
    const rough = max / 4;
    const mag = Math.pow(10, Math.floor(Math.log10(rough || 1)));
    const step = Math.ceil(rough / mag) * mag;
    const top = step * 4;
    const px = function (i) { return padL + i * (iw / Math.max(1, trend.length - 1)); };
    const py = function (v) { return padT + ih - (num(v) / top) * ih; };
    const line = function (key) {
      return trend.map(function (t, i) { return px(i) + ',' + py(t[key]); }).join(' ');
    };
    /* 网格与刻度 */
    let grid = '';
    for (let g = 0; g <= 4; g++) {
      const y = padT + ih - (g / 4) * ih;
      grid += '<line x1="' + padL + '" y1="' + y + '" x2="' + (W - padR) + '" y2="' + y +
        '" stroke="#F1EEFA" stroke-width="1"/>' +
        '<text x="' + (padL - 6) + '" y="' + (y + 3.5) + '" font-size="9" fill="#B0A9CE" text-anchor="end">' +
        Math.round(step * g) + '</text>';
    }
    return '<svg class="pm-chart" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">' +
      grid +
      /* 计划线用虚线 + 更浅的颜色，实际线实心 */
      '<polyline points="' + line('plan') + '" fill="none" stroke="#B9AEF5" stroke-width="2" stroke-dasharray="6 4"/>' +
      '<polyline points="' + line('actual') + '" fill="none" stroke="#6C5CE7" stroke-width="2.6" stroke-linejoin="round"/>' +
      trend.map(function (t, i) {
        return '<circle cx="' + px(i) + '" cy="' + py(t.actual) + '" r="3.2" fill="#fff" stroke="#6C5CE7" stroke-width="2"/>';
      }).join('') +
      '</svg>' +
      '<div class="pm-chart-x" style="padding-left:' + (padL / W * 100) + '%">' +
      trend.map(function (t) { return '<span>' + esc(t.day) + '</span>'; }).join('') + '</div>' +
      '<div class="pm-chart-lg"><span><i class="pl"></i>计划销量</span><span><i class="ac"></i>实际销量</span></div>';
  }

  /* 02 推广计划 */
  function planTab(d, p) {
    const cycles = arr((p.plan || {}).cycles);
    return cycles.map(function (c) {
      return '<div class="pm-sec">' +
        '<div class="pm-sec-h"><b>' + esc(c.name) + '</b>' +
        '<span>D' + esc(c.range.replace('D', '')) + ' · ' + esc(c.focus || '') +
        (c.state === 'current' ? ' · <b class="pm-cur">当前</b>' : '') + '</span></div>' +
        '<div class="pm-tbl">' +
        '<div class="pm-tr pm-th"><span>推广指标</span><span>计划目标</span><span>实际表现</span><span>达成状态</span></div>' +
        arr(c.goals).map(function (g) {
          const tone = g.rate === null ? 'gray' : (g.rate >= 95 ? 'green' : (g.rate >= 70 ? 'orange' : 'red'));
          return '<div class="pm-tr"><span>' + esc(g.name) + '</span>' +
            '<span>' + g.plan + (g.unit === '%' ? '%' : ' ' + (g.unit || '')) + '</span>' +
            '<span>' + (g.actual === null ? '—' : (g.actual + (g.unit === '%' ? '%' : ' ' + (g.unit || '')))) + '</span>' +
            '<span><i class="pm-chip ' + tone + '">' + (g.rate === null ? '未录入' : g.rate + '%') + '</i></span></div>';
        }).join('') +
        '</div>' +
        '<div class="pm-mini-h">工作计划</div>' +
        '<div class="pm-tbl">' +
        '<div class="pm-tr pm-th"><span>工作任务</span><span>计划完成</span><span>执行方式</span><span>状态</span></div>' +
        arr(c.tasks).map(function (t) {
          const st = ({ done: ['已完成', 'green'], running: ['进行中', 'blue'], pending: ['待开始', 'gray'], overdue: ['已逾期', 'red'], skipped: ['已跳过', 'gray'] })[t.state] || ['待开始', 'gray'];
          return '<div class="pm-tr"><span>' + esc(t.name) + '</span>' +
            '<span>D' + t.dueDay + '</span><span>' + esc(t.way || '人工') + '</span>' +
            '<span><i class="pm-chip ' + st[1] + '">' + st[0] + '</i></span></div>';
        }).join('') +
        '</div>' +
        '<div class="pm-addtask"><input class="pm-in" id="pmNewTask_' + esc(c.key) + '" placeholder="新增任务" />' +
        '<button class="btn xs" data-act="pm.taskAdd" data-id="' + esc(p.id) + '" data-cycle="' + esc(c.key) + '">添加</button>' +
        '<button class="btn xs" data-act="pm.actual" data-id="' + esc(p.id) + '" data-cycle="' + esc(c.key) + '">录入实际</button>' +
        '</div></div>';
    }).join('');
  }

  /* 03 关键词追踪 */
  function keywordsTab(d, p) {
    const kws = arr(p.keywords);
    if (!kws.length) {
      return '<div class="pm-sec"><div class="pm-sec-h"><b>新品核心关键词排名追踪</b></div>' +
        '<div class="pm-empty-s">还没有关键词数据。录入初始排名与目标后，这里会显示排名变化与运营操作标记。</div>' +
        '<button class="btn xs" data-act="pm.kw" data-id="' + esc(p.id) + '" style="margin-top:10px">录入关键词</button></div>';
    }
    return '<div class="pm-sec"><div class="pm-sec-h"><b>新品核心关键词排名追踪</b>' +
      '<span>自然排名 · 数字越小越靠前</span></div>' +
      '<div class="pm-tbl pm-tbl-5">' +
      '<div class="pm-tr pm-th"><span>核心关键词</span><span>初始排名</span><span>当前排名</span><span>目标</span><span>变化</span></div>' +
      kws.map(function (k) {
        const diff = num(k.init) - num(k.current);
        return '<div class="pm-tr"><span>' + esc(k.word) + '</span>' +
          '<span>#' + num(k.init) + '</span><span><b>#' + num(k.current) + '</b></span>' +
          '<span>Top ' + num(k.target) + '</span>' +
          '<span><i class="pm-chip ' + (diff > 0 ? 'green' : (diff < 0 ? 'red' : 'gray')) + '">' +
          (diff > 0 ? '↑' + diff : (diff < 0 ? '↓' + Math.abs(diff) : '—')) + '</i></span></div>';
      }).join('') + '</div>' +
      '<div class="pm-hint">排名变化不代表某次操作一定有效，需结合操作记录与观察周期判断。</div></div>';
  }

  /* 04 广告表现 */
  function adsTab(d, p) {
    const a = p.ads || {};
    const cells = [
      ['曝光量', num(a.impressions)], ['点击量', num(a.clicks)],
      ['CTR', a.ctr ? a.ctr + '%' : '—'], ['CPC', a.cpc ? '$' + a.cpc : '—'],
      ['广告花费', a.spend ? '$' + num(a.spend) : '—'], ['广告订单', num(a.orders)],
      ['ACOS', a.acos ? a.acos + '%' : '—'], ['ROAS', a.roas || '—'],
      ['TACOS', a.tacos ? a.tacos + '%' : '—']
    ];
    return '<div class="pm-sec"><div class="pm-sec-h"><b>广告表现</b><span>复用现有广告分析模块数据</span></div>' +
      '<div class="pm-apreps">' + cells.map(function (c) {
        return '<div class="pm-ap"><span>' + esc(c[0]) + '</span><b>' + esc(String(c[1])) + '</b></div>';
      }).join('') + '</div>' +
      '<div class="pm-hint">预算 ' + yuan(a.budget) + ' · 已花 ' + yuan(a.spend) +
      ' · 剩余 ' + yuan(Math.max(0, num(a.budget) - num(a.spend))) + '</div>' +
      '<button class="btn xs" data-act="pm.ads" data-id="' + esc(p.id) + '" style="margin-top:10px">录入广告数据</button></div>';
  }

  /* 05 回本核算 */
  function paybackTab(d, p) {
    const pb = p.payback || {};
    const biz = pb.biz || {}, cash = pb.cash || {};
    return '<div class="pm-sec"><div class="pm-sec-h"><b>经营回本</b><span>贡献利润 vs 前期投入</span></div>' +
      '<div class="pm-pbrow">' +
      pbBar('前期投入', yuan(biz.upfront)) +
      pbBar('累计贡献利润', yuan(biz.recovered)) +
      pbBar('已回收比例', pct(biz.rate), biz.rate) +
      pbBar('尚需回收', yuan(biz.left)) +
      pbBar('预计剩余', biz.days === 0 ? '已回本' : (biz.days === null ? '待评估' : biz.days + ' 天')) +
      '</div></div>' +

      '<div class="pm-sec"><div class="pm-sec-h"><b>现金回本</b><span>实际回款 vs 现金支出</span></div>' +
      '<div class="pm-pbrow">' +
      pbBar('现金支出', yuan(cash.out)) +
      pbBar('实际回款', yuan(cash.in)) +
      pbBar('已回收比例', pct(cash.rate), cash.rate) +
      pbBar('尚需回收', yuan(cash.left)) +
      pbBar('预计剩余', cash.days === 0 ? '已回本' : (cash.days === null ? '待评估' : cash.days + ' 天')) +
      '</div>' +
      '<div class="pm-break">' + ['purchase|采购', 'promo|推广', 'logistics|物流', 'holding|库存占款'].map(function (x) {
        const k = x.split('|');
        return '<span>' + k[1] + ' ' + yuan((cash.breakdown || {})[k[0]]) + '</span>';
      }).join('') + '</div>' +
      '<div class="pm-hint">' + esc(pb.note || '') + '</div>' +
      '<button class="btn xs" data-act="pm.cost" data-id="' + esc(p.id) + '" style="margin-top:10px">修改数据模拟</button></div>';
  }

  function pbBar(label, val, rate) {
    return '<div class="pm-pb"><span>' + esc(label) + '</span><b>' + esc(val) + '</b>' +
      (rate !== undefined && rate !== null ? '<div class="pm-gbar"><i class="ok" style="width:' + Math.min(100, num(rate)) + '%"></i></div>' : '') +
      '</div>';
  }

  /* 06 操作记录 */
  function opsTab(d, p) {
    const ops = arr(p.ops);
    return '<div class="pm-sec"><div class="pm-sec-h"><b>新品运营操作日志</b>' +
      '<span>记录操作目的与观察周期，不直接断言效果</span></div>' +
      (ops.length ? '<div class="pm-ops">' + ops.map(function (o) {
        return '<div class="pm-op"><div class="pm-op-h"><b>' + esc(d10(o.at)) + ' · D' + o.dayIndex + ' ' + esc(o.title) + '</b>' +
          '<i class="pm-chip ' + (o.reviewState === 'pending' ? 'orange' : 'green') + '">' +
          (o.reviewState === 'pending' ? '待复盘' : '已观察') + '</i></div>' +
          (o.before || o.after ? '<div class="pm-op-v">' + esc(o.before) + ' → ' + esc(o.after) + '</div>' : '') +
          (o.purpose ? '<div class="pm-op-p">操作目的：' + esc(o.purpose) + '</div>' : '') +
          '<div class="pm-op-f">观察 ' + num(o.watchDays) + ' 天' +
          (arr(o.metrics).length ? ' · 关联 ' + arr(o.metrics).join('、') : '') + '</div>' +
          (o.reviewState === 'pending'
            ? '<button class="btn xs" data-act="pm.opReview" data-id="' + esc(p.id) + '" data-op="' + esc(o.id) + '">填写观察结论</button>'
            : (o.reviewNote ? '<div class="pm-op-n">结论：' + esc(o.reviewNote) + '</div>' : '')) +
          '</div>';
      }).join('') + '</div>' : '<div class="pm-empty-s">还没有操作记录。每次调整竞价、优惠券、Listing 都建议记一笔。</div>') +
      '<button class="btn xs primary" data-act="pm.op" data-id="' + esc(p.id) + '" style="margin-top:12px">＋ 添加操作记录</button></div>';
  }

  /* 07 复盘与成果 */
  function reviewsTab(d, p) {
    const rv = arr(p.reviews);
    return '<div class="pm-sec"><div class="pm-sec-h"><b>阶段复盘</b><span>每个推广周期结束时做一次</span></div>' +
      (rv.length ? rv.map(function (r) {
        return '<div class="pm-review"><div class="pm-review-h"><b>' + esc(r.cycleName || r.cycleKey) + '</b>' +
          '<span>' + esc(d10(r.at)) + '</span></div>' +
          [['本阶段目标', r.goals], ['实际表现', r.actual], ['目标差距', r.gap],
            ['已执行操作', r.actions], ['有效策略', r.effective], ['存在问题', r.problems], ['下阶段计划', r.next]]
            .filter(function (x) { return x[1]; })
            .map(function (x) { return '<div class="pm-rv-row"><span>' + x[0] + '</span><p>' + esc(x[1]) + '</p></div>'; }).join('') +
          '</div>';
      }).join('') : '<div class="pm-empty-s">还没有复盘报告。</div>') +
      '<button class="btn xs primary" data-act="pm.review" data-id="' + esc(p.id) + '" style="margin-top:12px">＋ 写阶段复盘</button></div>';
  }

  /* ---------------- 数据加载 ---------------- */
  async function loadList() {
    S.loading = true;
    if (App.view === 'promo') App.render();
    try {
      const r = await App.call('promo.list', S.filters, true);
      if (!r || !r.ok) S.err = (r && r.error) || '读取失败';
      else { S.data = r; S.err = ''; }
    } catch (e) { S.err = e.message || '网络异常'; }
    S.loading = false;
    if (App.view === 'promo') App.render();
  }

  async function open(id) {
    S.openId = id; S.detail = null; S.tab = 'overview';
    if (App.view === 'promo') App.render();
    const r = await App.call('promo.detail', { id: id }, true);
    if (!r || !r.ok) { App.toast((r && r.error) || '读取失败', 'error'); S.openId = null; }
    else S.detail = r;
    if (App.view === 'promo') App.render();
  }

  async function reload() {
    await loadList();
    if (S.openId) {
      const r = await App.call('promo.detail', { id: S.openId }, true);
      if (r && r.ok) S.detail = r;
    }
    App.render();
  }

  /* ---------------- 动作 ---------------- */
  function bind() {
    w.Views = w.Views || {}; w.Views.actions = w.Views.actions || {};
    const A = (w.Views.actions.pm = w.Views.actions.pm || {});

    A['pm.refresh'] = function () { return loadList(); };
    A['pm.toggle'] = function (ds) { S.expanded[ds.id] = !S.expanded[ds.id]; App.render(); };
    A['pm.open'] = function (ds) { return open(ds.id); };
    A['pm.back'] = function () { S.openId = null; S.detail = null; return loadList(); };
    A['pm.tab'] = function (ds) { S.tab = ds.v; App.render(); };

    A['pm.task'] = async function (ds) {
      const r = await App.call('promo.task.set', {
        id: ds.id, cycleKey: ds.cycle, taskKey: ds.task, status: 'done'
      }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '更新失败', 'error');
      App.toast('已标记完成');
      return reload();
    };

    A['pm.new'] = function () {
      App.modal({
        title: '添加推广产品',
        body: '<div class="pm-form">' +
          '<label>产品名称 *</label><input id="npName" class="au-in" placeholder="例如：Mini 无线领夹麦克风" />' +
          '<label>站点</label><select id="npSite" class="au-in">' +
          [['US', '美国站'], ['JP', '日本站'], ['DE', '德国站'], ['UK', '英国站']].map(function (x) {
            return '<option value="' + x[0] + '">' + x[1] + '</option>';
          }).join('') + '</select>' +
          '<label>ASIN</label><input id="npAsin" class="au-in" placeholder="B0XXXXXXXX" />' +
          '<label>店铺</label><input id="npShop" class="au-in" />' +
          '<label>负责人</label><input id="npOwner" class="au-in" />' +
          '<label>实际上市日期 *</label><input id="npDate" class="au-in" type="date" value="' +
          new Date().toISOString().slice(0, 10) + '" />' +
          '</div>',
        footer: '<button class="btn" data-act="modal-close">取消</button>' +
          '<button class="btn primary" data-act="pm.create">开始监控</button>'
      });
    };

    A['pm.create'] = async function () {
      const g = function (id) { const el = document.getElementById(id); return el ? el.value : ''; };
      const r = await App.call('promo.create', {
        name: g('npName'), site: g('npSite'), asin: g('npAsin'),
        shop: g('npShop'), owner: g('npOwner'), launchDate: g('npDate')
      }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '创建失败', 'error');
      App.closeModal();
      App.toast('已加入推广监控');
      await loadList();
      return open(r.product.id);
    };

    A['pm.taskAdd'] = async function (ds) {
      const el = document.getElementById('pmNewTask_' + ds.cycle);
      const r = await App.call('promo.task.add', { id: ds.id, cycleKey: ds.cycle, name: el ? el.value : '' }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '添加失败', 'error');
      return reload();
    };

    A['pm.actual'] = function (ds) {
      const p = (S.detail || {}).product || {};
      const cyc = arr((p.plan || {}).cycles).find(function (c) { return c.key === ds.cycle; }) || { goals: [] };
      App.modal({
        title: '录入实际表现 · ' + (cyc.name || ''),
        body: '<div class="pm-form">' + arr(cyc.goals).map(function (g) {
          return '<label>' + esc(g.name) + '（目标 ' + g.plan + (g.unit === '%' ? '%' : '') + '）</label>' +
            '<input class="au-in" data-k="' + esc(g.key) + '" value="' + (g.actual === null ? '' : g.actual) + '" />';
        }).join('') + '</div>',
        footer: '<button class="btn" data-act="modal-close">取消</button>' +
          '<button class="btn primary" data-act="pm.actualDo" data-id="' + esc(ds.id) + '" data-cycle="' + esc(ds.cycle) + '">保存</button>'
      });
    };

    A['pm.actualDo'] = async function (ds) {
      const vals = {};
      document.querySelectorAll('.pm-form [data-k]').forEach(function (el) {
        vals[el.getAttribute('data-k')] = el.value;
      });
      const r = await App.call('promo.actual.set', { id: ds.id, cycleKey: ds.cycle, values: vals }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
      App.closeModal(); App.toast('已保存'); return reload();
    };

    A['pm.cost'] = function (ds) {
      const pb = (S.detail || {}).product && (S.detail.product.payback || {}) || {};
      const c = (S.detail.product || {}).cost || {};
      const fields = [
        ['upfrontInvest', '前期投入（开发/认证/模具）'], ['contribProfit', '累计贡献利润'],
        ['dailyProfit', '近期日均贡献利润'], ['purchasePay', '累计采购支出'],
        ['promoPay', '累计推广支出'], ['logisticsPay', '累计物流支出'],
        ['stockHolding', '库存占款'], ['cashReceived', '实际回款']
      ];
      App.modal({
        title: '修改数据模拟回本',
        body: '<div class="pm-form"><p style="font-size:11.5px;color:#8E87B0;line-height:1.8;margin:0 0 10px">' +
          '经营口径：前期投入 vs 贡献利润；现金口径：采购+推广+物流+库存占款 vs 实际回款。两套成本不重复计算。</p>' +
          fields.map(function (f) {
            return '<label>' + f[1] + '</label><input class="au-in" data-k="' + f[0] + '" type="number" value="' + num(c[f[0]]) + '" />';
          }).join('') + '</div>',
        footer: '<button class="btn" data-act="modal-close">取消</button>' +
          '<button class="btn primary" data-act="pm.costDo" data-id="' + esc(ds.id) + '">保存并重算</button>'
      });
    };

    A['pm.costDo'] = async function (ds) {
      const payload = { id: ds.id };
      document.querySelectorAll('.pm-form [data-k]').forEach(function (el) {
        payload[el.getAttribute('data-k')] = el.value;
      });
      const r = await App.call('promo.cost.set', payload, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
      App.closeModal(); App.toast('已重算'); return reload();
    };

    A['pm.kw'] = function (ds) {
      App.modal({
        title: '录入核心关键词',
        body: '<div class="pm-form">' +
          '<p style="font-size:11.5px;color:#8E87B0;margin:0 0 10px">每行一个：关键词,初始排名,当前排名,目标排名</p>' +
          '<textarea class="au-in" id="kwBox" rows="6" placeholder="wireless microphone,48,18,10\nlavalier microphone,43,26,10"></textarea></div>',
        footer: '<button class="btn" data-act="modal-close">取消</button>' +
          '<button class="btn primary" data-act="pm.kwDo" data-id="' + esc(ds.id) + '">保存</button>'
      });
    };
    A['pm.kwDo'] = async function (ds) {
      const box = document.getElementById('kwBox');
      const lines = String(box ? box.value : '').split('\n').filter(function (x) { return x.trim(); });
      const kws = lines.map(function (l) {
        const p = l.split(',');
        return { word: (p[0] || '').trim(), init: num(p[1]), current: num(p[2]), target: num(p[3]) };
      });
      const r = await App.call('promo.keywords.set', { id: ds.id, keywords: kws }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
      App.closeModal(); App.toast('已保存'); return reload();
    };

    A['pm.ads'] = function (ds) {
      const a = (S.detail.product || {}).ads || {};
      App.modal({
        title: '录入广告数据',
        body: '<div class="pm-form">' +
          [['impressions', '曝光量'], ['clicks', '点击量'], ['orders', '广告订单'],
            ['spend', '广告花费($)'], ['adsSales', '广告销售额($)'], ['budget', '阶段预算($)']]
            .map(function (f) {
              return '<label>' + f[1] + '</label><input class="au-in" data-k="' + f[0] + '" type="number" value="' + num(a[f[0]]) + '" />';
            }).join('') + '</div>',
        footer: '<button class="btn" data-act="modal-close">取消</button>' +
          '<button class="btn primary" data-act="pm.adsDo" data-id="' + esc(ds.id) + '">保存</button>'
      });
    };
    A['pm.adsDo'] = async function (ds) {
      const ads = {};
      document.querySelectorAll('.pm-form [data-k]').forEach(function (el) {
        ads[el.getAttribute('data-k')] = num(el.value);
      });
      /* 派生指标由服务端/前端按真实分子分母算，避免手填出错 */
      ads.ctr = ads.impressions > 0 ? +(ads.clicks / ads.impressions * 100).toFixed(2) : 0;
      ads.cpc = ads.clicks > 0 ? +(ads.spend / ads.clicks).toFixed(2) : 0;
      ads.acos = ads.adsSales > 0 ? +(ads.spend / ads.adsSales * 100).toFixed(1) : 0;
      ads.roas = ads.spend > 0 ? +(ads.adsSales / ads.spend).toFixed(2) : 0;
      const r = await App.call('promo.ads.set', { id: ds.id, ads: ads }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
      App.closeModal(); App.toast('已保存'); return reload();
    };

    A['pm.op'] = function (ds) {
      App.modal({
        title: '添加操作记录',
        body: '<div class="pm-form">' +
          '<label>操作内容 *</label><input id="opTitle" class="au-in" placeholder="例如：核心关键词竞价调整" />' +
          '<label>类型</label><select id="opKind" class="au-in">' +
          [['bid', '竞价调整'], ['coupon', '优惠券'], ['listing', 'Listing 优化'], ['ads', '广告结构'], ['price', '价格'], ['other', '其他']]
            .map(function (x) { return '<option value="' + x[0] + '">' + x[1] + '</option>'; }).join('') + '</select>' +
          '<label>调整前</label><input id="opBefore" class="au-in" placeholder="例如：$0.80" />' +
          '<label>调整后</label><input id="opAfter" class="au-in" placeholder="例如：$1.00" />' +
          '<label>操作目的</label><input id="opPurpose" class="au-in" placeholder="例如：提高核心词曝光与排名" />' +
          '<label>效果观察周期（天）</label><input id="opWatch" class="au-in" type="number" value="3" />' +
          '</div>',
        footer: '<button class="btn" data-act="modal-close">取消</button>' +
          '<button class="btn primary" data-act="pm.opDo" data-id="' + esc(ds.id) + '">保存</button>'
      });
    };
    A['pm.opDo'] = async function (ds) {
      const g = function (id) { const el = document.getElementById(id); return el ? el.value : ''; };
      const r = await App.call('promo.op.add', {
        id: ds.id, title: g('opTitle'), kind: g('opKind'),
        before: g('opBefore'), after: g('opAfter'),
        purpose: g('opPurpose'), watchDays: g('opWatch')
      }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
      App.closeModal(); App.toast('已记录'); return reload();
    };

    A['pm.opReview'] = function (ds) {
      App.modal({
        title: '填写观察结论',
        body: '<div class="pm-form"><label>观察结论</label>' +
          '<textarea class="au-in" id="opRevNote" rows="4" placeholder="例如：排名从 #26 升至 #18，同时优惠券生效，无法单独归因"></textarea></div>',
        footer: '<button class="btn" data-act="modal-close">取消</button>' +
          '<button class="btn primary" data-act="pm.opReviewDo" data-id="' + esc(ds.id) + '" data-op="' + esc(ds.op) + '">保存</button>'
      });
    };
    A['pm.opReviewDo'] = async function (ds) {
      const el = document.getElementById('opRevNote');
      const r = await App.call('promo.op.review', {
        id: ds.id, opId: ds.op, state: 'observed', note: el ? el.value : ''
      }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
      App.closeModal(); return reload();
    };

    A['pm.review'] = function (ds) {
      const p = (S.detail || {}).product || {};
      App.modal({
        title: '写阶段复盘',
        body: '<div class="pm-form">' +
          '<label>阶段</label><select id="rvCycle" class="au-in">' +
          arr(p.plan && p.plan.cycles).map(function (c) {
            return '<option value="' + esc(c.key) + '">' + esc(c.name) + '（D' + c.range.replace('D', '') + '）</option>';
          }).join('') + '</select>' +
          [['rvGoals', '本阶段目标'], ['rvActual', '实际表现'], ['rvGap', '目标差距'],
            ['rvActions', '已执行的操作'], ['rvEffective', '有效策略'], ['rvProblems', '存在的问题'], ['rvNext', '下阶段计划']]
            .map(function (f) {
              return '<label>' + f[1] + '</label><textarea class="au-in" id="' + f[0] + '" rows="2"></textarea>';
            }).join('') + '</div>',
        footer: '<button class="btn" data-act="modal-close">取消</button>' +
          '<button class="btn primary" data-act="pm.reviewDo" data-id="' + esc(ds.id) + '">保存</button>'
      });
    };
    A['pm.reviewDo'] = async function (ds) {
      const g = function (id) { const el = document.getElementById(id); return el ? el.value : ''; };
      const sel = document.getElementById('rvCycle');
      const key = sel ? sel.value : '';
      const p = (S.detail || {}).product || {};
      const cyc = arr(p.plan && p.plan.cycles).find(function (c) { return c.key === key; }) || {};
      const r = await App.call('promo.review.add', {
        id: ds.id, cycleKey: key, cycleName: cyc.name || key,
        goals: g('rvGoals'), actual: g('rvActual'), gap: g('rvGap'),
        actions: g('rvActions'), effective: g('rvEffective'),
        problems: g('rvProblems'), next: g('rvNext')
      }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
      App.closeModal(); App.toast('复盘已归档'); return reload();
    };
  }

  /* ---------------- 注册 ---------------- */
  w.Views = w.Views || {};
  w.Views['promo'] = function () { return S.openId ? detailView() : listView(); };
  w.Views.bind = w.Views.bind || {};
  w.Views.bind['promo'] = function () {
    /* 支持 /#promo?p=产品id 直达详情，?t=页签 */
    try {
      const usp = App.hashQuery ? App.hashQuery() : new URLSearchParams('');
      const pid = usp.get('p');
      const tab = usp.get('t');
      if (tab) S.tab = tab;
      if (pid && S.openId !== pid && !S._opening) {
        S._opening = true;
        /* 先同步置位，保证首帧就渲染详情骨架而不是列表 */
        S.openId = pid;
        if (tab) S.tab = tab;
        App.call('promo.detail', { id: pid }, true).then(function (r) {
          S._opening = false;
          if (r && r.ok) S.detail = r;
          else { S.openId = null; App.toast((r && r.error) || '读取失败', 'error'); }
          if (tab) S.tab = tab;
          App.render();
        });
        return;
      }
    } catch (e) { /* 忽略 */ }
    if (S.loading) return;
    if (S.openId) return;
    if (S.data) return;
    loadList();
  };

  w.PromoMonitor = { bind: bind, loadList: loadList, open: open, S: S };
})(window);
