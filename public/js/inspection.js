/* 我的 ASIN 巡检（原 Listing 巡检中心）：六 KPI + 三小模块 + 主表格 + 弹窗抽屉 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  Views.changes = Views.changes || {};

  const SITES = [['JP', '日本站 (JP)'], ['US', '美国站 (US)'], ['UK', '英国站 (UK)'], ['DE', '德国站 (DE)']];
  const TYPES = { member: ['会员折扣', 'purple'], coupon: ['Coupon 优惠券', 'orange'], deal: ['限时促销活动', 'red'], other: ['其他促销活动', 'blue'] };
  const COLS = [
    ['product', '商品信息 (SKU / ASIN)'], ['site', '站点'], ['price', '当前价格'], ['member', '会员价'],
    ['coupon', '优惠券'], ['deal', '活动'], ['tohand', '到手价'], ['bsr', 'BSR'],
    ['rating', '评分/评分数'], ['change', '7天变化'], ['plan', '巡检结果'], ['update', '更新时间'], ['ops', '操作']
  ];

  function st() { return App.state || {}; }
  function products() { return st().products || []; }
  function kpi() { return st().kpis || {}; }
  function snapshot(asin, site) {
    const list = (st().snapshots || []).filter(function (s) { return s.asin === asin && (!site || s.site === site); })
      .sort(function (a, b) { return String(b.collectedAt).localeCompare(String(a.collectedAt)); });
    return list[0] || null;
  }
  function f(snap, key) { return snap && snap.fields ? snap.fields[key] : null; }
  function statusOf(asin) {
    const ms = (st().mismatches || []).filter(function (m) { return m.asin === asin && m.status !== '已忽略' && m.status !== '已解决'; });
    if (!ms.length) return { label: '正常', tone: 'green' };
    if (ms.some(function (m) { return m.status === '数据待核实'; })) return { label: '待核实', tone: 'orange' };
    return { label: '计划不符', tone: 'red' };
  }
  function toHand(snap) {
    if (!snap || !snap.success) return { value: null, status: '待核实' };
    const price = f(snap, 'price'), member = f(snap, 'memberPrice'), coupon = f(snap, 'coupon');
    if (!price || price.status !== 'verified' || price.value === null) return { value: null, status: '待核实' };
    let v = Number(price.value);
    const rule = ((st().settings || {}).toHandRule || {});
    if (member && member.status === 'verified' && member.value !== null && Number(member.value) < v) v = Number(member.value);
    if (coupon && coupon.status === 'verified' && Array.isArray(coupon.value) && coupon.value.length) {
      if (member && member.status === 'verified' && !(rule.verified && rule.memberCouponStackable)) {
        return { value: null, status: '待核实' };
      }
      return { value: null, status: '待核实' };
    }
    return { value: v, status: '已计算' };
  }

  /* ============ 页面 ============ */
  /* 巡检组件本体：页头由外层容器（活动日历 › asin巡检）负责，这里只输出内容 */
  Views.inspection = function () {
    const s = st(), k = kpi();
    return (App.collectPanel ? App.collectPanel() : '') + dayBanner() + toolbar(s) + kpis(k) + trio(s) + table(s);
  };
  /* 按日回看提示条：告诉用户在看哪一天、那天巡检了多少、有没有失败与活动 */
  function dayBanner() {
    const d = App.ui.dayData;
    if (!d) return '';
    const runs = d.runs || [];
    return '<div class="insp-daybanner">' +
      '<div class="insp-dayb-title"><b>按日回看 · ' + App.esc(d.day) + '</b>' +
      '<span>当天巡检采集 <b>' + (d.count || 0) + '</b> 个商品' +
      (d.promoCount ? ' · 有活动 <b>' + d.promoCount + '</b> 个' : '') +
      (d.failCount ? ' · 采集失败 <b>' + d.failCount + '</b> 个' : '') + '</span>' +
      '<button class="btn xs" data-act="locate.clear">回到最近 ›</button></div>' +
      (runs.length ? '<div class="insp-dayb-runs">' + runs.map(function (r) {
        return '<span class="insp-dayb-run">' + App.date(r.at) + ' · ' + App.esc(r.triggerLabel || '巡检') +
          ' · 成功 ' + r.ok + '/' + r.total + (r.fail ? ' · 失败 ' + r.fail : '') + '</span>';
      }).join('') + '</div>'
        : '<div class="insp-dayb-note">这一天没有巡检执行记录' + (d.note ? '：' + App.esc(d.note) : '') + '</div>') +
      '</div>';
  }
  /* 独立访问时的完整页（保留兼容） */
  Views['inspection-standalone'] = function () {
    return '<div class="page-head"><div><h1 class="page-title">我的 ASIN 巡检</h1>' +
      '<p class="page-desc">监控商品价格、BSR、评分及促销计划执行偏差</p></div></div>' + Views.inspection();
  };

  function toolbar(s) {
    const days = ((s.settings || {}).dateRangeDays) || 7;
    const end = new Date(), start = new Date(); start.setDate(start.getDate() - days + 1);
    const fmt = function (d) { return d.toISOString().slice(0, 10); };
    const runs = s.inspectRuns || [];
    const last = runs[0];
    const loc = App.ui.dayLocate || '';
    return '<div class="toolbar">' +
      '<input class="input search" data-field="topSearch" placeholder="搜索 ASIN / SKU / 商品标题" value="' + App.esc(App.ui.search) + '" />' +
      '<select class="input" data-field="site"><option value="">站点：全部</option>' + SITES.map(function (x) {
        return '<option value="' + x[0] + '" ' + (App.ui.site === x[0] ? 'selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select>' +
      '<select class="input" data-field="group"><option value="">商品分组：全部</option>' + groups().map(function (g) {
        return '<option value="' + App.esc(g) + '" ' + (App.ui.group === g ? 'selected' : '') + '>' + App.esc(g) + '</option>'; }).join('') + '</select>' +
      /* 日期定位：选哪一天就回看那一天巡检到了什么。旁边显示「有巡检记录的天数」，选完日期可一键回到最近。 */
      '<span class="insp-locate"><label>巡检日期</label>' +
      '<input class="input" type="date" data-field="dayLocate" value="' + App.esc(loc || fmt(new Date())) + '" />' +
      (loc ? '<button class="btn xs" data-act="locate.clear">回到最近</button>' : '') +
      '<span class="insp-locate-hint">' + (runs.length ? '共 ' + runs.length + ' 次巡检记录' : '尚无巡检记录') + '</span></span>' +
      '<span class="spacer"></span>' +
      '<button class="update-info as-btn" data-act="inspect.runs" title="查看每次巡检的时间、成功数与失败原因">' +
      '最近更新：<b>' + App.date(s.lastCollectAt || ((s.config || {}).serverTime)) + '</b>' +
      (last ? '（' + App.esc(last.triggerLabel || '手动巡检') + ' · 成功 ' + last.ok + '/' + last.total + (last.anomalies ? ' · 异常 ' + last.anomalies : '') + '）' : '') +
      ' <i class="ui-more">巡检记录 ' + runs.length + ' ›</i></button>' +
      '</div>';
  }
  function groups() {
    return App.uniq ? App.uniq(products().map(function (p) { return p.group; })) :
      Array.from(new Set(products().map(function (p) { return p.group; })));
  }

  const KPI_ICONS = {
    cube: '<svg viewBox="0 0 24 24"><path d="M12 2L3 7v10l9 5 9-5V7l-9-5z"/><path d="M3 7l9 5 9-5M12 12v10"/></svg>',
    check: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-5"/></svg>',
    alert: '<svg viewBox="0 0 24 24"><path d="M10.3 3.9L2.6 17a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>',
    calendar: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
    tag: '<svg viewBox="0 0 24 24"><path d="M20.6 13.6L12.4 21.8a2 2 0 0 1-2.8 0l-7.4-7.4a2 2 0 0 1-.6-1.4V4a2 2 0 0 1 2-2h9a2 2 0 0 1 1.4.6l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1"/></svg>',
    trend: '<svg viewBox="0 0 24 24"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>'
  };
  const KPI_TONES = {
    purple: ['#F0EFFF', '#7872F6'], green: ['#E7F7F0', '#22A96F'],
    red: ['#FDECEC', '#E85757'], orange: ['#FFF3E0', '#F0A020'],
    pink: ['#FDECF3', '#EE6699'], blue: ['#EAF2FD', '#4A90E2']
  };

  function kpis(k) {
    k = k || {};
    /* 三张指标卡：巡检成功 / 发现异常 / 计划不符。
       「到手价平均」已按要求去掉（优惠数据经常取不到，放在概览里反而干扰判断，
       真实到手价在下方商品表格里按 ASIN 逐个看）。
       促销计划卡同样不在顶部：同一份计划只保留下方「促销计划日程」面板，
       完整月历通过面板右上角的「总日历」按钮打开。 */
    const items = [
      ['巡检成功', (k.success || {}).value || 0, '成功率 ' + ((k.success || {}).rate || 0) + '%', 'green', 'check'],
      ['发现异常', (k.anomalies || {}).value || 0, '需关注', 'red', 'alert'],
      ['计划不符', (k.mismatch || {}).value || 0, '需处理', 'pink', 'tag']
    ];
    return '<div class="kpis kpis-promo">' + items.map(function (it) {
      const tone = KPI_TONES[it[3]] || KPI_TONES.purple;
      return '<div class="kpi"><div class="kpi-head"><span class="kpi-ico" style="background:' + tone[0] + ';color:' + tone[1] + '">' + (KPI_ICONS[it[4]] || '') + '</span>' + it[0] + '</div>' +
        '<div class="kpi-val" style="color:' + tone[1] + '">' + it[1] + '</div><div class="kpi-sub">' + it[2] + '</div></div>';
    }).join('') + '</div>';
  }

  function trio(s) {
    /* 两栏：左「促销计划日程」主面板（唯一日程视图），右「异常与建议」。
       顶部不再重复放促销计划卡；整月日历从面板右上角「总日历」按钮打开。 */
    return '<div class="trio trio-2">' + calendar(s) + issuePanel(s) + '</div>';
  }

  /* 动作命名空间（原日程面板删除后仍需在这里挂载，否则后续登记会失败） */
  Views.actions.inspection = Views.actions.inspection || {};

  /* 日期工具：日历与周卡共用 */
  function ymd(d) {
    const p = function (n) { return n < 10 ? '0' + n : String(n); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function startOfWeek(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
  function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }


  /* ============ 促销计划日程（页面主面板：周/月视图 + ASIN×日期表） ============
     一份计划只在这里展示；右上角「总日历」按钮打开整月日历弹窗（节假日 + 亚马逊大促）。 */
  const CAL = { mode: 'week', offset: 0, anchor: null };
  const PLAN_COLOR = { member: '#8878F2', coupon: '#F5A623', deal: '#E85757', other: '#4A90E2' };

  /* 计算当前视图的日期序列与标题 */
  function calRange() {
    const base = CAL.anchor ? new Date(CAL.anchor) : new Date();
    if (CAL.mode === 'week') {
      const start = addDays(startOfWeek(base), CAL.offset * 7);
      const dates = [];
      for (let i = 0; i < 7; i++) dates.push(addDays(start, i));
      const end = dates[6];
      const sameMonth = start.getMonth() === end.getMonth();
      const title = start.getFullYear() + ' 年 ' + (start.getMonth() + 1) + ' 月 ' + start.getDate() + ' 日' +
        (sameMonth ? ' ~ ' + end.getDate() + ' 日' : ' ~ ' + (end.getMonth() + 1) + ' 月 ' + end.getDate() + ' 日');
      return { mode: 'week', dates: dates, title: title, hint: calHint(CAL.offset, 'week') };
    }
    const y = base.getFullYear(), m = base.getMonth() + CAL.offset;
    const first = new Date(y, m, 1);
    const gridStart = startOfWeek(first);
    const dates = [];
    for (let i = 0; i < 42; i++) dates.push(addDays(gridStart, i));
    return { mode: 'month', dates: dates, title: first.getFullYear() + ' 年 ' + (first.getMonth() + 1) + ' 月',
      monthOf: first.getMonth(), hint: calHint(CAL.offset, 'month') };
  }
  function calHint(off, unit) {
    const w = unit === 'week';
    if (off === 0) return w ? '本周' : '本月';
    if (off === 1) return w ? '下周' : '下月';
    if (off === -1) return w ? '上周' : '上月';
    return off > 0 ? (w ? off + ' 周后' : off + ' 个月后') : (w ? Math.abs(off) + ' 周前' : Math.abs(off) + ' 个月前');
  }

  function calendar(s) {
    const r = calRange();
    const plans = (s.plans || []).filter(function (p) { return p.status !== 'cancelled' && p.status !== 'deleted'; });
    const asins = Array.from(new Set(plans.reduce(function (a, p) { return a.concat(p.asins || []); }, [])));
    const BAR_ICON = { member: '♛', coupon: '券', deal: '火', other: '·' };
    const today = ymd(new Date());
    const isMonth = r.mode === 'month';

    let head;
    if (isMonth) {
      head = '<tr><th class="cal-asin-col">ASIN / SKU</th>' +
        ['一', '二', '三', '四', '五', '六', '日'].map(function (w) { return '<th class="cal-wd"><span>周' + w + '</span></th>'; }).join('') + '</tr>';
    } else {
      head = '<tr><th class="cal-asin-col">ASIN / SKU</th>' + r.dates.map(function (d) {
        const wd = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
        const ds = ymd(d);
        return '<th class="' + (ds === today ? 'cal-today-col' : '') + '"><b>' + (d.getMonth() + 1) + '-' + String(d.getDate()).padStart(2, '0') + '</b>' +
          '<br><span>周' + wd + '</span></th>';
      }).join('') + '</tr>';
    }

    const rows = asins.map(function (asin) {
      const prod = products().find(function (x) { return x.asin === asin; });
      const cells = r.dates.map(function (d) {
        const ds = ymd(d);
        const inMonth = !isMonth || d.getMonth() === r.monthOf;
        const hit = plans.filter(function (p) { return (p.asins || []).indexOf(asin) >= 0 && ds >= p.startDate && ds <= p.endDate; });
        const cls = 'cell' + (ds === today ? ' today' : '') + (inMonth ? '' : ' dim');
        if (!hit.length) return '<td class="' + (ds === today ? 'cal-today-cell' : '') + '"><div class="' + cls + '"></div></td>';
        const p = hit[hit.length - 1];
        const t = TYPES[p.type] || TYPES.other;
        const label = p.type === 'coupon' ? (p.couponValue ? '券 ' + p.couponValue : '优惠券') : p.type === 'member' ? '会员价' : t[0].replace('促销活动', '');
        const short = isMonth ? (p.type === 'coupon' ? '券' : p.type === 'member' ? '会' : p.type === 'deal' ? '促' : '·') : (BAR_ICON[p.type] + ' ' + label);
        return '<td class="' + (ds === today ? 'cal-today-cell' : '') + '"><div class="' + cls + '"><div class="bar ' + p.type + (isMonth ? ' tiny' : '') + '"' +
          ' data-act="plan.detail" data-id="' + App.esc(p.id) + '" title="' + App.esc(t[0] + '：' + p.startDate + ' ~ ' + p.endDate + (p.note ? ' | ' + p.note : '')) + '">' +
          short + '</div></div></td>';
      }).join('');
      return '<tr><td class="cal-asin-col" title="' + App.esc(asin) + '"><b>' + App.asinLinkByAsin(asin, prod && prod.site, asin) + '</b>' +
        '<span>' + App.esc(prod ? prod.sku : '') + '</span></td>' + cells + '</tr>';
    }).join('');

    const ctrl = '<div class="cal-ctrl">' +
      '<select class="cal-mode" data-field="calMode">' +
      '<option value="week" ' + (CAL.mode === 'week' ? 'selected' : '') + '>按周</option>' +
      '<option value="month" ' + (CAL.mode === 'month' ? 'selected' : '') + '>按月</option></select>' +
      '<button class="cal-nav" data-act="cal.prev" title="上一' + (isMonth ? '月' : '周') + '">‹</button>' +
      '<span class="cal-range"><b>' + App.esc(r.title) + '</b>' + (r.hint ? '<i>' + App.esc(r.hint) + '</i>' : '') + '</span>' +
      '<button class="cal-nav" data-act="cal.next" title="下一' + (isMonth ? '月' : '周') + '">›</button>' +
      (CAL.offset !== 0 ? '<button class="cal-today-btn" data-act="cal.reset">回到' + (isMonth ? '本月' : '本周') + '</button>' : '') +
      '</div>';

    return '<div class="panel"><div class="panel-head"><div class="panel-title"><span class="bar"></span>促销计划日程</div>' +
      '<div class="panel-tools">' +
      '<button class="link" data-act="promo.calendar" title="打开整月日历：各国节假日 + 亚马逊大促 + 已排计划">▦ 总日历 ›</button>' +
      '<button class="link" data-act="plan.create">+ 新建计划</button></div></div>' +
      '<div class="panel-body">' + ctrl +
      (asins.length ? '<div class="cal-scroll"><table class="cal' + (isMonth ? ' cal-month' : '') + '">' + head + rows + '</table></div>' :
        '<div class="empty" style="padding:26px">该时间范围内暂无促销计划，点击「新建计划」创建</div>') +
      '<div class="cal-legend">' + Object.keys(TYPES).map(function (k) {
        return '<span><i style="background:' + (PLAN_COLOR[k] || '#4A90E2') + '"></i>' + TYPES[k][0] + '</span>'; }).join('') +
      '<span class="cal-tip">点击色块查看计划详情；灰底为当月外日期</span></div></div></div>';
  }

  /* 日程交互：切换视图 / 翻页 / 回到当期 */
  Views.actions.inspection = Views.actions.inspection || {};
  Views.actions.inspection['cal.prev'] = function () { CAL.offset -= 1; App.render(); };
  Views.actions.inspection['cal.next'] = function () { CAL.offset += 1; App.render(); };
  Views.actions.inspection['cal.reset'] = function () { CAL.offset = 0; App.render(); };
  Views.changes.calMode = function (el) { CAL.mode = el.value; CAL.offset = 0; App.render(); };

  /* 计划不符 + AI 分析建议：合并为一个「异常与建议」模块
     左列列出计划不符明细（带缩略图、偏差类型），右列是针对同一批异常的 AI 分析建议 + 巡检报告入口 */
  function issuePanel(s) {
    const all = (s.mismatches || []).filter(function (m) { return m.status !== '已忽略'; });
    const pending = all.filter(function (m) { return m.status !== '已解决'; });
    const list = all.slice(0, 4);
    const analyzed = pending.slice(0, 3);

    const left = '<div class="ip-col"><div class="ip-col-h"><span class="ip-col-t">计划不符明细</span>' +
      '<span class="ip-count">' + pending.length + '</span></div>' +
      '<div class="mm-list">' + (list.length ? list.map(function (m) {
        const prod = products().find(function (x) { return x.asin === m.asin; });
        const img = prod && f(snapshot(m.asin, m.site), 'image');
        const shortLabel = m.type === 'not_started' ? '活动未生效' : m.type === 'member_early_end' ? '会员折扣消失' : m.typeLabel;
        return '<div class="mm-item" data-act="mismatch.detail" data-id="' + App.esc(m.id) + '">' +
          (img && img.value ? '<img class="mm-thumb" src="' + App.esc(img.value) + '" />' : '<div class="mm-thumb"></div>') +
          '<div class="mm-main"><div class="mm-asin">' + App.asinLinkByAsin(m.asin, m.site, m.asin) +
          ' <span class="chip ' + (m.status === '数据待核实' ? 'orange' : 'red') + '">' + App.esc(shortLabel) + '</span></div>' +
          '<div class="mm-type">计划 ' + App.esc(m.plannedStart) + ' 起，实际未检测到活动</div></div>' +
          '<span class="mm-right">›</span></div>'; }).join('') :
        '<div class="empty" style="padding:20px">当前无计划不符记录</div>') + '</div>' +
      (all.length > 4 ? '<button class="link ip-more" data-act="plan.calendar">查看全部 ' + all.length + ' 条 ›</button>' : '') +
      '</div>';

    const right = '<div class="ip-col ip-col-ai"><div class="ip-col-h"><span class="ip-col-t"><i class="ai-star">✦</i> AI 分析建议</span>' +
      '<span class="hint ip-hint">待核查假设</span></div>' +
      '<div class="ai-list">' + (analyzed.length ? analyzed.map(function (m) {
        return '<div class="ai-item" data-act="mismatch.detail" data-id="' + App.esc(m.id) + '"><span class="ai-dot"></span><div>' +
          '<b>' + App.asinLinkByAsin(m.asin, m.site, m.asin) + '</b>：' + App.esc(m.typeLabel) + '，' + App.esc(m.description) +
          '</div></div>'; }).join('') : '<div class="empty" style="padding:20px">暂无异常，无需分析</div>') + '</div>' +
      '<div class="ip-foot"><button class="btn primary sm" data-act="report.today">生成巡检报告（今日）</button>' +
      '<span class="hint">可能原因仅为待核查假设，未经数据源验证</span></div></div>';

    return '<div class="panel issue-panel"><div class="panel-head"><div class="panel-title"><span class="bar"></span>异常与建议（' + pending.length + '）</div>' +
      '<div class="panel-tools"><button class="link" data-act="report.today">生成报告 ›</button></div></div>' +
      '<div class="panel-body"><div class="ip-split">' + left + right + '</div></div></div>';
  }

  /* ============ 主表格 ============ */
  function table(s) {
    return '<div class="card" style="margin-top:12px">' +
      '<div class="card-head"><div class="card-title">监控商品列表（' + products().length + '）</div>' +
      '<div class="card-tools"><button class="btn primary sm" data-act="product.add">+ 添加 ASIN</button>' +
      '<button class="btn sm" data-act="product.import">批量导入</button>' +
      '<button class="btn sm" data-act="export">导出</button>' +
      '<button class="btn sm" data-act="columns">列设置</button></div></div>' +
      tabs() + filters() + tableBody() + '</div>';
  }

  function tabs() {
    const all = products().length;
    const counts = { all: all, normal: 0, mismatch: 0, price: 0, content: 0 };
    products().forEach(function (p) {
      const stt = statusOf(p.asin).label;
      if (stt === '正常') counts.normal++;
      if (stt === '计划不符' || stt === '待核实') counts.mismatch++;
    });
    const defs = [['all', '全部'], ['normal', '正常'], ['mismatch', '计划不符'], ['price', '价格异常'], ['content', 'Listing 变动']];
    return '<div class="tabs">' + defs.map(function (t) {
      return '<button class="tab ' + (App.ui.tab === t[0] ? 'active' : '') + '" data-act="tab" data-tab="' + t[0] + '">' + t[1] + '（' + (counts[t[0]] || 0) + '）</button>';
    }).join('') + '</div>';
  }

  function filters() {
    return '<div class="filters">' +
      '<input class="input search" data-field="search" placeholder="搜索 ASIN / SKU / 商品标题" value="' + App.esc(App.ui.search) + '" />' +
      '<select class="input" data-field="fMonitor"><option value="">监控状态：全部</option><option value="on" ' + (App.ui.monitor === 'on' ? 'selected' : '') + '>监控中</option><option value="off" ' + (App.ui.monitor === 'off' ? 'selected' : '') + '>已停</option></select>' +
      '<select class="input" data-field="fAnomaly"><option value="">异常类型：全部</option><option value="mismatch" ' + (App.ui.anomaly === 'mismatch' ? 'selected' : '') + '>计划不符</option><option value="verify" ' + (App.ui.anomaly === 'verify' ? 'selected' : '') + '>待核实</option><option value="none" ' + (App.ui.anomaly === 'none' ? 'selected' : '') + '>正常</option></select>' +
      '<select class="input" data-field="fPromo"><option value="">促销状态：全部</option><option value="active" ' + (App.ui.promo === 'active' ? 'selected' : '') + '>有计划</option><option value="none" ' + (App.ui.promo === 'none' ? 'selected' : '') + '>无计划</option></select>' +
      '<span class="spacer"></span><button class="btn sm" data-act="reset">重置筛选</button></div>';
  }

  function filtered() {
    let rows = products().slice();
    const q = App.ui.search.trim().toLowerCase();
    if (q) rows = rows.filter(function (p) {
      return [p.asin, p.sku, p.titleSnapshot, p.group].some(function (v) { return String(v || '').toLowerCase().indexOf(q) >= 0; });
    });
    if (App.ui.site) rows = rows.filter(function (p) { return p.site === App.ui.site; });
    if (App.ui.group) rows = rows.filter(function (p) { return p.group === App.ui.group; });
    if (App.ui.monitor) rows = rows.filter(function (p) { return App.ui.monitor === 'on' ? p.enabled !== false : p.enabled === false; });
    if (App.ui.tab === 'normal') rows = rows.filter(function (p) { return statusOf(p.asin).label === '正常'; });
    if (App.ui.tab === 'mismatch') rows = rows.filter(function (p) { return statusOf(p.asin).label !== '正常'; });
    if (App.ui.anomaly === 'none') rows = rows.filter(function (p) { return statusOf(p.asin).label === '正常'; });
    if (App.ui.anomaly === 'mismatch') rows = rows.filter(function (p) { return statusOf(p.asin).label === '计划不符'; });
    if (App.ui.anomaly === 'verify') rows = rows.filter(function (p) { return statusOf(p.asin).label === '待核实'; });
    if (App.ui.promo === 'active') rows = rows.filter(function (p) { return (st().plans || []).some(function (pl) { return (pl.asins || []).indexOf(p.asin) >= 0 && pl.status === 'active'; }); });
    if (App.ui.promo === 'none') rows = rows.filter(function (p) { return !(st().plans || []).some(function (pl) { return (pl.asins || []).indexOf(p.asin) >= 0 && pl.status === 'active'; }); });
    if (App.ui.sort) {
      const key = App.ui.sort, dir = App.ui.dir === 'desc' ? -1 : 1;
      rows.sort(function (a, b) {
        const va = key === 'price' ? (f(snapshot(a.asin, a.site), 'price') || {}).value : (a[key] || '');
        const vb = key === 'price' ? (f(snapshot(b.asin, b.site), 'price') || {}).value : (b[key] || '');
        return (Number(va) - Number(vb)) * dir || String(va).localeCompare(String(vb)) * dir;
      });
    }
    return rows;
  }

  function tableBody() {
    const all = filtered();
    const size = App.ui.pageSize || 20;
    const pages = Math.max(1, Math.ceil(all.length / size));
    if (App.ui.page > pages) App.ui.page = pages;
    const rows = all.slice((App.ui.page - 1) * size, App.ui.page * size);
    const enabled = App.ui.columns || COLS.map(function (c) { return c[0]; });
    if (!rows.length) return '<div class="empty"><div class="empty-ico">▤</div><div class="empty-title">没有符合条件的商品</div><div class="hint">请添加 ASIN 或调整筛选条件</div></div>';
    return '<div class="tbl-wrap"><table class="tbl"><thead><tr><th style="width:32px"><input type="checkbox" data-act="selectAll" /></th>' +
      enabled.map(function (key) {
        const c = COLS.find(function (x) { return x[0] === key; }); if (!c) return '';
        return '<th class="sortable" data-act="sort" data-key="' + key + '">' + c[1] + (App.ui.sort === key ? (App.ui.dir === 'desc' ? ' ↓' : ' ↑') : '') + '</th>';
      }).join('') + '</tr></thead><tbody>' + rows.map(function (p) { return row(p, enabled); }).join('') + '</tbody></table></div>' +
      '<div class="tbl-foot"><span>共 ' + all.length + ' 条　' +
      '<select class="input sm" data-field="pageSize" style="width:72px"><option value="10" ' + (size === 10 ? 'selected' : '') + '>10 条/页</option><option value="20" ' + (size === 20 ? 'selected' : '') + '>20 条/页</option><option value="50" ' + (size === 50 ? 'selected' : '') + '>50 条/页</option></select>　' +
      (App.ui.selected.length ? '<span class="insp-bulk">已选 <b>' + App.ui.selected.length + '</b> 个 ' +
        '<button class="btn sm" data-act="batch.toggle">批量启停监控</button> ' +
        '<button class="btn sm danger" data-act="batch.remove">删除监控</button> ' +
        '<button class="btn sm" data-act="batch.export">批量导出</button></span>' : '') + '</span>' +
      '<div class="pager"><button ' + (App.ui.page <= 1 ? 'disabled' : '') + ' data-act="page" data-d="-1">‹</button>' +
      Array.from({ length: Math.min(7, pages) }, function (_, i) { return '<button class="' + (App.ui.page === i + 1 ? 'active' : '') + '" data-act="page" data-p="' + (i + 1) + '">' + (i + 1) + '</button>'; }).join('') +
      '<button ' + (App.ui.page >= pages ? 'disabled' : '') + ' data-act="page" data-d="1">›</button></div></div>';
  }

  function row(p, enabled) {
    const dayMode = App.dayMode ? App.dayMode() : false;
    const dayRow = dayMode && App.dayRow ? App.dayRow(p) : null;
    const snap = dayRow ? { fields: {
      price: { value: dayRow.price, status: dayRow.price === null ? 'unverified' : 'verified' },
      memberPrice: { value: dayRow.memberPrice, status: dayRow.memberPrice === null ? 'empty' : 'verified' },
      coupon: { value: dayRow.coupon, status: (dayRow.coupon || []).length ? 'verified' : 'empty' },
      deal: { value: dayRow.deal, status: dayRow.deal ? 'verified' : 'empty' },
      bsr: { value: dayRow.bsr !== null && dayRow.bsr !== undefined ? { rank: dayRow.bsr, category: dayRow.bsrCategory || '' } : null, status: dayRow.bsr ? 'verified' : 'unverified' },
      stars: { value: dayRow.stars, status: dayRow.stars === null ? 'unverified' : 'verified' },
      ratings: { value: dayRow.ratings, status: dayRow.ratings === null ? 'unverified' : 'verified' }
    } } : snapshot(p.asin, p.site);
    const price = f(snap, 'price'), member = f(snap, 'memberPrice'), coupon = f(snap, 'coupon'),
      deal = f(snap, 'deal'), bsr = f(snap, 'bsr'), stars = f(snap, 'stars'), ratings = f(snap, 'ratings');
    const stt = statusOf(p.asin);
    const th = toHand(snap);
    const cell = function (key, html) { return enabled.indexOf(key) >= 0 ? '<td>' + html + '</td>' : ''; };
    const img = f(snap, 'image');
    const realUrl = f(snap, 'url');
    let trend = (snap && snap.trendDays && snap.trendDays.length > 1) ?
      (Number(snap.trendDays[snap.trendDays.length - 1].price || 0) - Number(snap.trendDays[0].price || 0)) : null;
    if (dayRow && dayRow.priceDelta !== null && dayRow.priceDelta !== undefined) trend = dayRow.priceDelta;
    /* 按日模式下，没有当天采集记录的行要如实标出来，不能拿今天的数据冒充那一天 */
    if (dayMode && !dayRow) {
      return '<tr class="insp-noday"><td><input type="checkbox" data-act="select" data-id="' + App.esc(p.id) + '" ' + (App.ui.selected.indexOf(p.id) >= 0 ? 'checked' : '') + ' /></td>' +
        cell('product', '<div class="prod"><div class="mm-thumb"></div><div><div class="t">' + App.asinLink(p.asin, p.site, null, p.titleSnapshot ? App.esc(p.titleSnapshot.slice(0, 26)) : p.asin) + '</div>' +
          '<div class="meta">SKU ' + App.esc(p.sku || '—') + ' · ' + App.asinLink(p.asin, p.site, null, p.asin) + '</div></div></div>') +
        cell('site', App.badge(p.site, 'blue')) +
        Array.from({ length: enabled.length - 2 }).map(function () { return '<td class="muted">—</td>'; }).join('') +
        '</tr>';
    }
    return '<tr><td><input type="checkbox" data-act="select" data-id="' + App.esc(p.id) + '" ' + (App.ui.selected.indexOf(p.id) >= 0 ? 'checked' : '') + ' /></td>' +
      cell('product', '<div class="prod" data-act="product.detail" data-asin="' + App.esc(p.asin) + '" data-site="' + App.esc(p.site) + '" style="cursor:pointer">' +
        (img && img.value ? '<img src="' + App.esc(img.value) + '" />' : '<div class="mm-thumb"></div>') +
        '<div><div class="t" title="' + App.esc(p.titleSnapshot) + '">' + (p.titleSnapshot ?
          App.asinLink(p.asin, p.site, realUrl && realUrl.value, App.esc(p.titleSnapshot.slice(0, 26))) :
          App.asinLink(p.asin, p.site, realUrl && realUrl.value, '暂不可获取')) + '</div>' +
        '<div class="meta">SKU ' + App.esc(p.sku || '—') + ' · ' + App.asinLink(p.asin, p.site, realUrl && realUrl.value, p.asin) + '</div></div></div>') +
      cell('site', App.badge(p.site, 'blue')) +
      cell('price', price && price.status === 'verified' ? '<span class="price-main">' + App.money(price.value, 'JPY') + '</span>' : '<span class="muted">' + (price ? (price.status === 'empty' ? '暂不可获取' : '待核实') : '暂不可获取') + '</span>') +
      cell('member', member && member.status === 'verified' ? '<span class="chip purple">' + App.money(member.value, 'JPY') + '</span>' : '<span class="muted">' + (member ? (member.status === 'empty' ? '未检测到' : '待核实') : '暂不可获取') + '</span>') +
      cell('coupon', coupon && coupon.status === 'verified' ? App.badge(String(coupon.value[0]), 'orange') : '<span class="muted">' + (coupon ? (coupon.status === 'empty' ? '未检测到' : '待核实') : '暂不可获取') + '</span>') +
      cell('deal', deal && deal.status === 'verified' ? App.badge(String(deal.value).slice(0, 8), 'red') : '<span class="muted">' + (deal ? (deal.status === 'empty' ? '未检测到' : '待核实') : '暂不可获取') + '</span>') +
      cell('tohand', th.value === null ? App.badge('待核实', 'orange') : '<span class="price-main">' + App.money(th.value, 'JPY') + '</span>') +
      cell('bsr', bsr && bsr.status === 'verified' ? '<b>#' + App.esc(bsr.value.rank) + '</b><div class="meta muted">' + App.esc(bsr.value.category) + '</div>' : '<span class="muted">' + (bsr ? '暂不可获取' : '暂不可获取') + '</span>') +
      cell('rating', stars && stars.status === 'verified' ? App.esc(stars.value) + ' / ' + (ratings && ratings.value !== null ? Number(ratings.value).toLocaleString() : '—') : '<span class="muted">暂不可获取</span>') +
      cell('change', trend === null ? '<span class="muted">—</span>' : '<span class="' + (trend >= 0 ? 'up' : 'down') + '">' + (trend >= 0 ? '↑' : '↓') + Math.abs(trend) + '</span>') +
      cell('plan', App.badge(stt.label, stt.tone)) +
      cell('update', '<span class="muted">' + App.date(p.lastSuccessAt) + '</span>') +
      cell('ops', '<span data-act="product.detail" data-asin="' + App.esc(p.asin) + '" data-site="' + App.esc(p.site) + '" class="link insp-view-link">查看</span> · <span data-act="plan.createFor" data-asin="' + App.esc(p.asin) + '" class="link">计划</span> · <span data-act="ai.diagnosis" data-asin="' + App.esc(p.asin) + '" data-site="' + App.esc(p.site) + '" class="link">AI 诊断</span> · <span data-act="product.more" data-id="' + App.esc(p.id) + '" class="link">···</span>') + '</tr>';
  }

  /* ============ 促销计划总日历（整月 + 各国节假日 + 亚马逊大促） ============ */
  const PCAL = { year: null, month: null, region: 'all', data: null };
  const REGION_LABEL = { JP: '日本', US: '美国', UK: '英国', DE: '德国', AMZ: '亚马逊大促' };
  const REGION_TONE = { JP: 'pink', US: 'blue', UK: 'green', DE: 'orange', AMZ: 'purple' };
  const PLAN_SHORT = { member: '会员', coupon: '券', deal: '促销', other: '其他' };

  function pcalTitle() { return '促销计划总日历 · ' + PCAL.year + ' 年 ' + PCAL.month + ' 月'; }
  function pcalShift(n) {
    const d = new Date(PCAL.year, PCAL.month - 1 + n, 1);
    PCAL.year = d.getFullYear(); PCAL.month = d.getMonth() + 1;
  }
  function pcalOpen(opt) {
    const t = new Date();
    if (!PCAL.year) { PCAL.year = t.getFullYear(); PCAL.month = t.getMonth() + 1; }
    if (opt && opt.year) { PCAL.year = Number(opt.year); PCAL.month = Number(opt.month || 1); }
    pcalDraw();
  }
  function pcalDraw() {
    App.modal({ title: pcalTitle(), cls: 'wide pcal-modal', body: '<div class="empty" style="padding:32px"><div class="empty-title">正在读取促销计划与节假日…</div></div>' });
    App.call('cal.overview', { year: PCAL.year, month: PCAL.month }).then(function (r) {
      PCAL.data = (r && r.ok) ? r : null;
      pcalPaint();
    }).catch(function () { PCAL.data = null; pcalPaint(); });
  }
  function pcalPaint() {
    const ov = PCAL.data;
    App.modal({
      title: pcalTitle(), cls: 'wide pcal-modal',
      body: ov ? pcalBody(ov) :
        '<div class="empty" style="padding:30px"><div class="empty-title">读取失败</div><div class="hint">服务端暂时不可用，请稍后重试；日历数据来自本地计划库，并非占位内容</div></div>',
      footer: '<button class="btn" data-act="pcal.close">关闭</button>'
    });
  }
  function regionSelect() {
    const defs = [['all', '全部国家 / 大促']].concat(Object.keys(REGION_LABEL).map(function (k) { return [k, REGION_LABEL[k]]; }));
    return '<select class="input sm" data-field="pcalRegion">' + defs.map(function (d) {
      return '<option value="' + d[0] + '" ' + (PCAL.region === d[0] ? 'selected' : '') + '>' + d[1] + '</option>';
    }).join('') + '</select>';
  }
  function pcalBody(ov) {
    const g = ov.month || {};
    const year = g.year || PCAL.year, month = g.month || PCAL.month;
    const byDay = {};
    (g.cells || []).forEach(function (c) { if (c.day) byDay[c.day] = c; });
    const first = new Date(year, month - 1, 1);
    const lead = (first.getDay() + 6) % 7;
    const total = new Date(year, month, 0).getDate();
    const today = ymd(new Date());
    const holShow = function (h) { return PCAL.region === 'all' || h.region === PCAL.region; };
    const planShow = function (it) { return PCAL.region === 'all' || PCAL.region === 'AMZ' || it.site === PCAL.region; };
    const allHols = (g.holidays || []).filter(holShow);
    const monthPlans = (ov.entries || []).filter(function (e) { return e.status !== 'cancelled' && e.status !== 'deleted'; });
    const now = new Date();
    const curHint = (year === now.getFullYear() && month === now.getMonth() + 1) ? '本月' :
      (new Date(year, month - 1, 1) > now ? '未来月份' : '历史月份');

    const cellsHtml = [];
    for (let i = 0; i < lead; i++) cellsHtml.push('<div class="pc-day is-blank"></div>');
    for (let d = 1; d <= total; d++) {
      const cell = byDay[d];
      const date = ymd(new Date(year, month - 1, d));
      const hol = ((cell && cell.holidays) || []).filter(holShow);
      const items = ((cell && cell.items) || []).filter(planShow);
      const wd = ['日', '一', '二', '三', '四', '五', '六'][new Date(year, month - 1, d).getDay()];
      const holHtml = hol.slice(0, 2).map(function (h) {
        const name = h.name.replace(/（第 \d 天）/, '');
        return '<span class="pc-hol ' + (REGION_TONE[h.region] || 'gray') + (h.kind === 'amazon' ? ' amz' : '') + '" title="' +
          App.esc(REGION_LABEL[h.region] + ' · ' + h.name + (h.estimate ? '（预计，以官方公告为准）' : '') + (h.note ? '｜' + h.note : '')) + '">' +
          (h.kind === 'amazon' ? '✦ ' : '') + App.esc(name) + '</span>';
      }).join('') + (hol.length > 2 ? '<span class="pc-more">+' + (hol.length - 2) + '</span>' : '');
      const planHtml = items.slice(0, 2).map(function (it) {
        return '<span class="pc-pp ' + App.esc(it.type) + (it.mismatch ? ' warn' : '') + '" data-act="plan.detail" data-id="' + App.esc(it.id) + '" title="' +
          App.esc((it.typeLabel || PLAN_SHORT[it.type] || '促销') + ' · ' + (it.asins || []).join('/') + ' · ' + it.site +
            (it.status === 'draft' ? ' · 草稿' : '') + (it.mismatch ? ' · 有计划不符' : '')) + '">' +
          (PLAN_SHORT[it.type] || '促') + ' ' + App.esc(String((it.asins || [])[0] || '').slice(-4)) + '</span>';
      }).join('') + (items.length > 2 ? '<span class="pc-more">+' + (items.length - 2) + ' 计划</span>' : '');
      cellsHtml.push('<div class="pc-day' + (date === today ? ' is-today' : '') + (items.length ? ' has-plan' : '') + (hol.length ? ' has-hol' : '') + '">' +
        '<div class="pc-date"><b>' + d + '</b><span>' + wd + '</span></div>' +
        (holHtml ? '<div class="pc-hols">' + holHtml + '</div>' : '') +
        (planHtml ? '<div class="pc-plans">' + planHtml + '</div>' : '') +
        '</div>');
    }
    while ((cellsHtml.length) % 7 !== 0) cellsHtml.push('<div class="pc-day is-blank"></div>');

    const holList = allHols.map(function (h) {
      const name = h.name.replace(/（第 \d 天）/, '');
      return '<div class="pc-hl"><b>' + h.date.slice(5) + '</b><span class="chip ' + (REGION_TONE[h.region] || 'gray') + '">' + (REGION_LABEL[h.region] || h.region) + '</span>' +
        '<span class="pc-hl-n">' + App.esc(name) + '</span>' +
        (h.estimate ? '<i class="pc-est">预计</i>' : '') + '</div>';
    }).join('');

    return '<div class="pcal-bar">' +
      '<button class="cal-nav" data-act="pcal.prev" title="上一月">‹</button>' +
      '<b class="pcal-cur">' + year + ' 年 ' + month + ' 月</b><i class="pcal-hint">' + curHint + '</i>' +
      '<button class="cal-nav" data-act="pcal.next" title="下一月">›</button>' +
      '<button class="cal-today-btn" data-act="pcal.today">回到本月</button>' +
      '<span class="spacer"></span>' + regionSelect() +
      '<span class="hint">计划 <b>' + monthPlans.length + '</b> 条 · 节假日/大促 <b>' + allHols.length + '</b> 个</span></div>' +
      '<div class="pc-wd">' + ['周一', '周二', '周三', '周四', '周五', '周六', '周日'].map(function (x) { return '<span>' + x + '</span>'; }).join('') + '</div>' +
      '<div class="pc-grid">' + cellsHtml.join('') + '</div>' +
      '<div class="pcal-foot">' +
      '<div class="pcal-legend">' + Object.keys(REGION_LABEL).map(function (k) {
        return '<span><i class="pc-dot ' + REGION_TONE[k] + '"></i>' + REGION_LABEL[k] + '</span>'; }).join('') +
      '<span><i class="pc-dot member"></i>会员折扣</span><span><i class="pc-dot coupon"></i>Coupon</span>' +
      '<span><i class="pc-dot deal"></i>限时促销</span></div>' +
      (holList ? '<div class="pc-hl-list"><div class="pc-hl-title">本月节假日与大促（' + allHols.length + '）</div>' + holList + '</div>' : '') +
      '<div class="pcal-note">' + App.esc(g.holidayNote || '节假日按各国公开日历规则推算；亚马逊 Prime Day / 春季大促等日期每年由官方公布，标注「预计」的仅供排期参考。') + '</div>' +
      '</div>';
  }

  Views.actions.inspection['pcal.prev'] = function () { pcalShift(-1); pcalDraw(); };
  Views.actions.inspection['pcal.next'] = function () { pcalShift(1); pcalDraw(); };
  Views.actions.inspection['pcal.today'] = function () {
    const t = new Date(); PCAL.year = t.getFullYear(); PCAL.month = t.getMonth() + 1; pcalDraw();
  };
  Views.actions.inspection['pcal.close'] = function () { App.closeModal(); };
  Views.changes.pcalRegion = function (el) {
    PCAL.region = el.value;
    if (PCAL.data) pcalPaint(); else pcalDraw();
  };

  /* ============ 巡检记录（每次「立刻巡检」留痕） ============ */
  function runsBody() {
    const runs = st().inspectRuns || [];
    if (!runs.length) return '<div class="empty" style="padding:28px"><div class="empty-title">还没有巡检记录</div>' +
      '<div class="hint">点「↻ 立刻巡检」后，每次执行的时间、成功数、失败原因与耗时都会记在这里，并同步更新页面上的「最近更新」</div></div>';
    const head = '<div class="notice">只记录真实执行过的巡检：数据来自西柚 MCP 采集返回，成功与失败按接口实际结果统计，失败原因原样保留。</div>';
    return head + runs.map(function (r) {
      const ms = (r.finishedAt && r.startedAt) ? (new Date(r.finishedAt).getTime() - new Date(r.startedAt).getTime()) : null;
      const fails = r.failures || [];
      return '<div class="run-item">' +
        '<div class="run-h"><b>' + App.date(r.at) + '</b>' +
        '<span class="chip ' + (r.fail ? 'orange' : 'green') + '">成功 ' + (r.ok || 0) + '/' + (r.total || 0) + '</span>' +
        (r.fail ? '<span class="chip red">失败 ' + r.fail + '</span>' : '') +
        '<span class="chip gray">' + App.esc(r.triggerLabel || '手动巡检') + '</span>' +
        (r.actor ? '<span class="run-actor">' + App.esc(r.actor) + '</span>' : '') + '</div>' +
        '<div class="run-m">' + (r.total || 0) + ' 个商品 · 耗时 ' + (ms === null ? '—' : (ms / 1000).toFixed(1) + ' 秒') +
        ' · 异常 ' + (r.anomalies || 0) + ' 条 · 来源 ' + App.esc(r.source || 'xydc-mcp') + '</div>' +
        (fails.length ? '<div class="run-fails">' + fails.map(function (x) {
          return '<div class="run-f"><b>' + App.esc(x.asin) + '</b> ' + App.esc((x.errors || []).join('；') || '接口返回失败，未取到有效数据') + '</div>';
        }).join('') + '</div>' : '') + '</div>';
    }).join('');
  }

  /* 本周促销计划卡：切上/下周、回到本周、进入总日历 */
  /* 促销日历入口：面板右上角按钮 → 弹窗「促销计划总日历」 */
  Views.actions.inspection['promo.calendar'] = function () { pcalOpen(); };

  /* 巡检记录抽屉：每次「立刻巡检」的真实留痕 */
  Views.actions.inspection['inspect.runs'] = function () {
    const runs = st().inspectRuns || [];
    App.modal({ title: '巡检记录（' + runs.length + '）', cls: 'drawer', body: runsBody() });
  };

  w.InspectionCalendar = { open: pcalOpen, draw: pcalDraw, state: PCAL };
  w.InspectionRuns = { body: runsBody };
  /* 促销计划日程面板的对外状态（周/月视图与翻页位置） */
  w.PromoCalendar = {
    state: CAL,
    shift: function (n) { CAL.offset += n; },
    reset: function () { CAL.offset = 0; },
    range: calRange
  };

  w.Views.inspection = Views.inspection;
  // 动作已在 app.js 中统一实现；此处不可覆盖 Views.actions.inspection（会冲掉 cal.* 等控件动作）
})(window);
