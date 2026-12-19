/* 运营工作台（运营导航）· 按原型图重建
 *
 * 结构：顶部统一筛选 → 六张 KPI 卡 →（左主区 / 右 Agent）
 *   左主区：本月目标完成度 / 今日重点 + 今日待办 / 经营风险预警 / 我负责的 ASIN / 活动日历
 *   右侧：AI 运营 Agent（复用统一 AgentPanel，可收起）
 *
 * 数据原则：home.dashboard 每个值都带 available 标记；
 *   不可用的显示「未接入」并说明缺哪个数据源，绝不填示例数字。
 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  Views.actions.wb = Views.actions.wb || {};
  const WB = Views.actions.wb;

  const H = { data: null, loading: false, todoTab: 'pending', asinSort: 'risk', rangeOpen: false };
  const FILTER = { site: '', shop: '', owner: '', range: '7d' };

  function esc(v) { return App.esc(v); }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function d(iso) { return App.date(iso); }
  function lvlTone(l) { return l === 'P1' ? 'red' : l === 'P2' ? 'orange' : l === 'P3' ? 'blue' : 'gray'; }
  function lvlName(l) { return l === 'P1' ? '高' : l === 'P2' ? '中' : l === 'P3' ? '低' : '—'; }
  function money(n) {
    if (n === null || n === undefined) return '—';
    return '¥' + Number(n).toLocaleString('zh-CN', { maximumFractionDigits: 0 });
  }

  /* ---------------- 页面 ---------------- */
  function view() {
    if (!H.data) {
      return '<div class="page-head"><div><h1 class="page-title">运营工作台</h1>' +
        '<p class="page-desc">正在汇总真实经营数据…</p></div></div>' +
        '<div class="card"><div class="empty">正在加载运营工作台' +
        '<div class="hint">只读取已落库的真实记录，不消耗积分</div></div></div>';
    }
    const x = H.data;
    return '<div class="og2">' +
      headSection(x) +
      kpiSection(x) +
      /* 筛选切换时只替换这个 #og2-body 的内部，不整页 render（否则会闪一下、丢滚动位置、关掉弹窗） */
      '<div id="og2-body" class="og2-swap">' + bodyHtml(x) + '</div>' +
      footSection(x) +
    '</div>';
  }

  /* 会随筛选变化的主体：KPI 下方到页脚之前的所有内容 */
  function bodyHtml(x) {
    const panel = w.AgentPanel ? w.AgentPanel.render({
      view: 'home',
      name: 'AI 运营 Agent',
      role: '基于真实数据回答商品的经营问题',
      avatar: '✦',
      hint: '你好！我已读取当前页面的真实数据。可以问我某条风险的原因、某个 ASIN 的情况，或让我生成今日简报。',
      askHint: '输入你的运营需求…',
      quick: ['生成今日简报', '分析昨日销量下降原因', '查看库存风险', '开始 Listing 诊断']
    }) : '';
    return '<div class="og2-body">' +
      '<div class="og2-main">' +
        '<div class="og2-row2 wide-left">' + goalSection(x) +
          '<div class="og2-kpi-note-card">' + readinessCard(x) + '</div>' +
        '</div>' +
        '<div class="og2-row2">' + focusSection(x) + todoSection(x) + '</div>' +
        riskSection(x) +
        asinSection(x) +
        agendaSection(x) +
      '</div>' +
      panel +
    '</div>';
  }

  /* 顶部：标题 + 筛选
     交互原则（用户明确要求）：站点 / 店铺 / 负责人就是下拉栏，一个原生 select 就够；
     时间范围是「下拉/分段切换」，不是刷新整页。所以：
       - 三个筛选用 change 事件（Views.changes.wbSite 等）触发，不走按钮点击
       - 切换筛选后只重绘内容区，不再 render 整页（避免闪一下、丢滚动位置、关掉正开着的弹窗） */
  function rangeMenuHtml(ranges, cur) {
    return '<div class="og2-range-menu">' + arr(ranges).map(function (r) {
      return '<button class="og2-range-opt' + (r.key === cur ? ' on' : '') + '" data-act="wb.range" data-range="' +
        esc(r.key) + '">' + esc(r.name) + (r.key === cur ? '<i>✓</i>' : '') + '</button>';
    }).join('') + '</div>';
  }

  function headSection(x) {
    const c = x.context || {};
    const o = c.options || {};
    const sel = function (opts, cur, field, allLabel) {
      return '<select class="og2-sel" data-field="' + field + '" title="' + allLabel + '">' +
        '<option value="">' + allLabel + '</option>' +
        arr(opts).map(function (it) {
          return '<option value="' + esc(it.key) + '"' + (it.key === cur ? ' selected' : '') + '>' +
            esc(it.name) + (it.count ? '（' + it.count + '）' : '') + '</option>';
        }).join('') + '</select>';
    };
    const syncNote = (x.sync && x.sync.lastSyncAt)
      ? '最近同步 ' + String(x.sync.lastSyncAt).slice(0, 16).replace('T', ' ')
      : '尚未同步';
    const ranges = arr(o.ranges);
    const curRange = ranges.find(function (r) { return r.key === c.range; }) || ranges[0] || { name: '近 7 天' };

    return '<div class="og2-head">' +
      '<div class="og2-head-l"><h1 class="og2-title">运营工作台</h1>' +
      '<p class="og2-sub">今日目标、风险预警与待办总览</p></div>' +
      '<div class="og2-filters">' +
        sel(o.sites, c.site, 'wbSite', '全部站点') +
        sel(o.shops, c.shop, 'wbShop', '全部店铺') +
        sel(o.owners, c.owner, 'wbOwner', '全部负责人') +
        /* 时间范围：一个下拉触发点 + 展开的选择条。默认收起，点一下才展开，
           选完立刻收起并把选中项写回触发点，不需要刷新整页。 */
        '<div class="og2-range-wrap' + (H.rangeOpen ? ' open' : '') + '">' +
          '<button class="og2-range-btn" data-act="wb.rangeToggle" aria-expanded="' + (H.rangeOpen ? 'true' : 'false') + '">' +
            '<span>' + esc(curRange.name) + '</span><i class="og2-caret">⌄</i></button>' +
          (H.rangeOpen ? rangeMenuHtml(ranges, c.range) : '') +
        '</div>' +
        '<button class="og2-ico" data-act="wb.refresh" title="重新汇总">↻</button>' +
      '</div>' +
    '</div>' +
    '<div class="og2-syncbar">' +
      '<span class="og2-syncbar-dot"></span>' +
      esc(c.from) + ' 至 ' + esc(c.to) + ' · ' + esc(syncNote) +
      ' · <button class="og2-link" data-act="wb.syncDetail">数据来源与同步状态 ›</button>' +
      (c.products !== undefined ? '<span class="og2-syncbar-n" id="og2-count">当前筛选 ' + c.products + ' 个商品</span>' : '') +
    '</div>';
  }

  /* 六张 KPI 卡 */
  function kpiSection(x) {
    const list = arr((x.kpis || {}).list);
    return '<div class="og2-kpis">' + list.map(function (k) {
      const tone = k.key === 'risks' ? 'red' : k.key === 'goal' ? 'orange' : 'purple';
      if (!k.available) {
        return '<div class="og2-kpi muted" title="' + esc(k.why || '') + '">' +
          '<div class="og2-kpi-h"><span>' + esc(k.label) + '</span>' +
          '<i class="og2-kpi-tag off">未接入</i></div>' +
          '<div class="og2-kpi-v muted">—</div>' +
          '<div class="og2-kpi-s">' + esc(k.sub || '') + '</div>' +
          '<button class="og2-kpi-why" data-act="wb.why" data-key="' + esc(k.key) + '">缺什么数据？</button>' +
        '</div>';
      }
      return '<div class="og2-kpi tone-' + tone + '">' +
        '<div class="og2-kpi-h"><span>' + esc(k.label) + '</span>' +
        '<i class="og2-kpi-tag">真实</i></div>' +
        '<div class="og2-kpi-v">' + esc(String(k.value)) + '<em>' + esc(k.unit || '') + '</em></div>' +
        '<div class="og2-kpi-s">' + esc(k.sub || '') + '</div>' +
      '</div>';
    }).join('') + '</div>' +
    '<div class="og2-note-line">' + esc((x.kpis || {}).note || '') + '</div>';
  }

  /* 本月销售目标完成度 */
  function goalSection(x) {
    const g = x.goal || {};
    if (!g.available) {
      const tp = g.timePct || 0;
      return card('本月销售目标完成度', '计划进度 vs 实际进度',
        '<div class="og2-goal-top">' +
          '<div><span class="og2-goal-l">月度目标</span><b class="og2-goal-v muted">未设置</b></div>' +
          '<div><span class="og2-goal-l">已完成</span><b class="og2-goal-v muted">—</b></div>' +
          '<div><span class="og2-goal-l">达成率</span><b class="og2-goal-v muted">—</b></div>' +
        '</div>' +
        /* 只有时间进度是真实可算的，单独画一条，明确它不是销售进度 */
        '<div class="og2-bar ghost"><i style="width:' + tp + '%"></i></div>' +
        '<div class="og2-goal-foot">' +
          '<span>本月已过 <b>' + tp + '%</b>（' + g.passedDays + '/' + g.totalDays + ' 天）· 上方进度条仅为时间进度</span>' +
        '</div>' +
        '<div class="og2-empty-block" style="padding:12px 0 0">' +
          '<div class="og2-empty-d">' + esc(g.why || '') + '</div>' +
          '<div class="og2-empty-act">' +
            '<button class="btn xs primary" data-act="nav-view" data-view="goals">去设置月度目标</button>' +
            '<button class="btn xs" data-act="wb.goalWhy">为什么需要设目标？</button>' +
          '</div>' +
        '</div>', 'goal',
        '<button class="og2-link" data-act="nav-view" data-view="goals">目标管理 ›</button>');
    }
    const pct = g.rate === null ? 0 : Math.max(0, Math.min(100, g.rate));
    const timePct = g.timePct || 0;
    return card('本月销售目标完成度', g.month + ' · 时间进度 ' + timePct + '%',
      '<div class="og2-goal-top">' +
        '<div><span class="og2-goal-l">月度目标</span><b class="og2-goal-v">' + esc(money(g.target)) + '</b></div>' +
        '<div><span class="og2-goal-l">已完成</span><b class="og2-goal-v">' + (g.actual === null ? '—' : esc(money(g.actual))) + '</b></div>' +
        '<div><span class="og2-goal-l">达成率</span><b class="og2-goal-v accent">' + (g.rate === null ? '—' : pct + '%') + '</b></div>' +
      '</div>' +
      '<div class="og2-bar"><i style="width:' + pct + '%"></i>' +
        '<span class="og2-bar-mark" style="left:' + Math.min(100, timePct) + '%" title="时间进度 ' + timePct + '%"></span></div>' +
      '<div class="og2-goal-foot">' +
        '<span>时间进度 <b>' + timePct + '%</b></span>' +
        '<span class="og2-lag">' + (g.rate === null ? '实际销售额未接入，无法计算进度差' : '') + '</span>' +
      '</div>' +
      '<div class="og2-goal-foot" style="margin-top:6px">' +
        '<span>目标按店铺 / 负责人 / 父 ASIN 拆解，支持年度与月度</span>' +
        '<button class="og2-link" data-act="nav-view" data-view="goals">查看目标管理 ›</button>' +
      '</div>', 'goal',
      '<button class="og2-link" data-act="nav-view" data-view="goals">目标管理 ›</button>');
  }

  /* 今日重点 */
  function focusSection(x) {
    const f = x.focus || {};
    const list = arr(f.list);
    /* 今日重点只讲「该做什么动作」，不重复下方风险表的完整描述 */
    return card('今日重点', '按等级挑出最该先动的 3 件事', list.length
      ? '<div class="og2-focus">' + list.map(function (it, i) {
          return '<div class="og2-focus-i">' +
            '<span class="og2-focus-n">' + (i + 1) + '</span>' +
            '<div class="og2-focus-m"><b>' + esc(it.todo) + '</b>' +
            '<span class="og2-focus-tag">' + esc(it.from) + ' · ' + esc(it.ruleName) +
            (it.days > 1 ? ' · 已持续 ' + it.days + ' 天' : '') + '</span></div>' +
            '<button class="og2-link" data-act="nav-view" data-view="' + esc(it.view) + '">' + esc(it.action) + ' ›</button>' +
          '</div>';
        }).join('') + '</div>'
      : '<div class="og2-empty-block">' +
          '<div class="og2-empty-t">当前没有需要优先处理的风险</div>' +
          '<div class="og2-empty-d">风险来自真实比对：关键词排名下跌、价格偏离同组均价。' +
          '接入库存、广告、转化率数据后，这里会自动出现对应的重点事项。</div>' +
          '<div class="og2-empty-act">' +
            '<button class="btn xs" data-act="nav-view" data-view="monitor">去采集商品数据</button>' +
            '<button class="btn xs" data-act="wb.syncDetail">看数据源状态</button>' +
          '</div></div>', 'focus');
  }

  /* 今日待办 */
  function todoSection(x) {
    const risks = arr((x.risks || {}).rows).filter(function (r) { return r.status !== '已解决' && r.status !== '已忽略'; });
    const tabs = [['pending', '待处理'], ['doing', '处理中'], ['done', '已关闭']];
    const cur = H.todoTab;
    const filtered = risks.filter(function (r) {
      if (cur === 'pending') return r.status === '待处理' || r.status === '已指派';
      if (cur === 'doing') return r.status === '处理中';
      return false;
    });
    return card('今日待办（' + risks.length + '）', '来源：风险事件 / Agent 建议',
      '<div class="og2-tabs">' + tabs.map(function (t) {
        return '<button class="og2-tab' + (cur === t[0] ? ' on' : '') + '" data-act="wb.todoTab" data-tab="' + t[0] + '">' + t[1] + '</button>';
      }).join('') + '</div>' +
      (filtered.length ? '<div class="og2-todos">' + filtered.slice(0, 6).map(function (r) {
        return '<div class="og2-todo">' +
          '<span class="og2-todo-cb"></span>' +
          '<div class="og2-todo-m"><b>' + esc(r.ruleName) + ' · ' + esc(r.asin || '') + '</b>' +
          '<span class="og2-todo-s">' + esc(r.todo) + '</span></div>' +
          '<span class="og2-todo-lv ' + lvlTone(r.level) + '">' + lvlName(r.level) + '</span>' +
          '<span class="og2-todo-d">' + (r.days > 1 ? r.days + ' 天' : '今日') + '</span>' +
          '<button class="btn xs" data-act="wb.riskHandle" data-id="' + esc(r.id) + '">处理</button>' +
        '</div>';
      }).join('') + '</div>'
      : '<div class="og2-empty-block">' +
          '<div class="og2-empty-t">' + (cur === 'doing' ? '没有正在处理的事项' : '没有待处理事项') + '</div>' +
          '<div class="og2-empty-d">待办只来自真实风险事件与 Agent 建议，系统不会虚构任务凑数。</div>' +
        '</div>'), 'todo');
  }

  /* 经营风险预警 */
  function riskSection(x) {
    const rows = arr((x.risks || {}).rows);
    const rules = arr((x.risks || {}).rules);
    const open = rows.filter(function (r) { return r.status !== '已解决' && r.status !== '已忽略'; });
    return card('经营风险预警（' + open.length + '）', '同一异常只保留一条事件，累计持续天数',
      '<div class="og2-tbl-wrap"><table class="og2-tbl">' +
      '<thead><tr><th>风险类型</th><th>等级</th><th>相关 ASIN</th><th>风险说明</th><th>建议动作</th><th>状态</th><th></th></tr></thead>' +
      '<tbody>' + (rows.length ? rows.map(function (r) {
        return '<tr>' +
          '<td><b>' + esc(r.ruleName) + '</b></td>' +
          '<td><span class="og2-lv ' + lvlTone(r.level) + '">' + lvlName(r.level) + '</span></td>' +
          '<td class="mono">' + esc(r.asin || '—') + '</td>' +
          '<td class="og2-td-text">' + esc(r.text) + (r.days > 1 ? '<i class="og2-days">持续 ' + r.days + ' 天</i>' : '') + '</td>' +
          '<td class="og2-td-text">' + esc(r.advice || '') + '</td>' +
          '<td>' + App.badge(r.status, r.status === '已解决' ? 'green' : r.status === '已忽略' ? 'gray' : 'orange') + '</td>' +
          '<td><button class="og2-link" data-act="nav-view" data-view="' + esc(r.view) + '">查看 ›</button></td>' +
        '</tr>';
      }).join('') : '<tr><td colspan="7" class="og2-td-empty">当前筛选范围内没有命中的风险事件，这是好事。' +
        '<div class="og2-td-hint">已生效的规则只有两条（关键词排名下跌 / 价格偏离同组均价）；' +
        '其余 6 条规则因缺少库存、Ads、转化率数据暂不会触发。</div></td></tr>') +
      '</tbody></table></div>' +
      '<div class="og2-td-hint">规则覆盖情况（灰底=缺数据，暂不生效）：</div>' +
      '<div class="og2-rules">' + rules.map(function (r) {
        return '<span class="og2-rule' + (r.available ? ' on' : ' off') + '" title="' + esc(r.why || '') + '">' +
          esc(r.name) + (r.available ? '<em>' + r.count + '</em>' : '<em>缺数据</em>') + '</span>';
      }).join('') + '</div>', 'risk');
  }

  /* 我负责的 ASIN */
  function asinSection(x) {
    const a = x.asins || {};
    const rows = arr(a.rows).slice().sort(function (m, n) {
      if (H.asinSort === 'risk') {
        const w = { P1: 3, P2: 2, P3: 1, '': 0 };
        return (w[n.riskLevel] || 0) - (w[m.riskLevel] || 0);
      }
      return String(m.asin).localeCompare(String(n.asin));
    });
    return card('我负责的 ASIN（' + (a.total || 0) + '）', '目标、趋势、风险集中在一张表',
      '<div class="og2-tbl-tools">' +
        '<button class="og2-chip' + (H.asinSort === 'risk' ? ' on' : '') + '" data-act="wb.asinSort" data-sort="risk">风险优先</button>' +
        '<button class="og2-chip' + (H.asinSort === 'asin' ? ' on' : '') + '" data-act="wb.asinSort" data-sort="asin">按 ASIN</button>' +
      '</div>' +
      '<div class="og2-tbl-wrap"><table class="og2-tbl asin">' +
      '<thead><tr><th>商品信息</th><th>售价 / BSR</th><th>近 7 天价格</th><th>订单</th><th>ACoS</th><th>库存天数</th><th>风险状态</th><th>操作</th></tr></thead>' +
      '<tbody>' + (rows.length ? rows.map(function (r) {
        return '<tr>' +
          '<td><div class="og2-prod"><div class="og2-prod-i">' + esc((r.name || 'A').slice(0, 1)) + '</div>' +
            '<div class="og2-prod-m"><b>' + esc(r.name) + '</b>' +
            '<span class="mono">' + esc(r.asin) + ' · ' + esc(r.sku || '无 SKU') + ' · ' + esc(r.siteName) + '</span></div></div></td>' +
          '<td>' + (r.price ? money(r.price) : '—') +
            (r.bsr ? '<div class="og2-mini">BSR ' + esc(r.bsr) + '</div>' : '') + '</td>' +
          '<td>' + spark(r.priceTrend) + '</td>' +
          '<td>' + (r.sales !== null && r.sales !== undefined ? '<b>' + money(r.sales) + '</b><div class="og2-mini">' + (r.orders || 0) + ' 单</div>' : '<span class="og2-na">未接入</span>') + '</td>' +
          '<td>' + (r.acos !== null && r.acos !== undefined ? '<b>' + r.acos + '%</b>' : '<span class="og2-na">未接入</span>') + '</td>' +
          '<td>' + (r.stockDays !== null && r.stockDays !== undefined ? '<b>' + r.stockDays + ' 天</b>' : '<span class="og2-na">未接入</span>') + '</td>' +
          '<td>' + (r.riskCount ? '<span class="og2-lv ' + lvlTone(r.riskLevel) + '">' + esc(r.riskText) + ' ×' + r.riskCount + '</span>'
            : '<span class="og2-ok">正常</span>') + '</td>' +
          '<td><button class="og2-link" data-act="nav-view" data-view="monitor">详情</button>' +
            '<button class="og2-link" data-act="nav-view" data-view="keyword-monitor">关键词</button></td>' +
        '</tr>';
      }).join('') : '<tr><td colspan="8" class="og2-td-empty">当前筛选条件下没有产品。' +
        ((FILTER.site || FILTER.shop || FILTER.owner)
          ? '<div class="og2-td-hint">已按「' + esc([FILTER.site || '全部站点', FILTER.shop || '全部店铺', FILTER.owner || '全部负责人'].join(' / ')) +
            '」过滤。换个条件或点右上角刷新试试。</div>'
          : '<div class="og2-td-hint">还没有纳入监控的产品，到「我的 ASIN 巡检」添加 ASIN 后会自动出现在这里。</div>') +
        '</td></tr>') +
      '</tbody></table></div>' +
      '<div class="og2-td-hint">' + esc(a.note || '') + '</div>', 'asin');
  }

  /* 价格迷你趋势 */
  function spark(list) {
    const v = arr(list).map(Number).filter(function (n) { return !isNaN(n); });
    if (v.length < 2) return '<span class="og2-mini">数据不足</span>';
    const min = Math.min.apply(null, v), max = Math.max.apply(null, v);
    const span = max - min || 1;
    const w0 = 62, h0 = 18;
    const pts = v.map(function (n, i) {
      return (i / (v.length - 1) * w0).toFixed(1) + ',' + (h0 - (n - min) / span * h0).toFixed(1);
    }).join(' ');
    const up = v[v.length - 1] >= v[0];
    /* 中国习惯：涨红跌绿 */
    const color = up ? '#F05A5A' : '#35C08B';
    return '<svg class="og2-spark" viewBox="0 0 ' + w0 + ' ' + h0 + '" width="' + w0 + '" height="' + h0 + '">' +
      '<polyline points="' + pts + '" fill="none" stroke="' + color + '" stroke-width="1.6"/></svg>';
  }

  /* 活动日历 */
  function agendaSection(x) {
    const a = x.agenda || {};
    const items = arr(a.items);
    const body = (items.length
      ? '<div class="og2-agenda">' + items.map(function (it) {
          return '<div class="og2-ag-item">' +
            '<div class="og2-ag-d">' + esc(String(it.at || '').slice(5, 10)) + '</div>' +
            '<div class="og2-ag-m"><b>' + esc(it.title) + '</b>' +
            '<span>' + esc(it.sub || '') + '</span></div>' +
            '<span class="og2-ag-s">' + esc(it.state) + '</span>' +
          '</div>';
        }).join('') + '</div>'
      : '<div class="og2-empty-block"><div class="og2-empty-t">暂无活动记录</div>' +
        '<div class="og2-empty-d">促销与 Deal 价格在「我的 ASIN 巡检」采集后会自动写入这里。</div></div>') +
      '<div class="og2-td-hint">' + esc(a.note || '') + '</div>';
    return card('活动日历 / 近期安排', '仅展示最近 5 条', body, 'agenda');
  }

  /* 数据完备度：告诉用户现在缺什么、下一步接什么 */
  function readinessCard(x) {
    const list = arr(x.readiness);
    return card('数据完备度', '按 P0→P3 顺序接入，越靠前收益越大',
      '<div class="og2-ready">' + list.map(function (r) {
        return '<div class="og2-ready-i' + (r.done ? ' done' : '') + '">' +
          '<span class="og2-ready-s">' + esc(r.stage) + '</span>' +
          '<div class="og2-ready-m"><b>' + esc(r.name) + '</b>' +
          '<span>' + esc(r.detail) + '</span></div>' +
        '</div>';
      }).join('') + '</div>', 'ready');
  }

  function card(title, sub, body, key, action) {
    return '<section class="og2-card' + (key === 'goal' ? ' og2-goal-card' : '') + '" data-card="' + esc(key) + '">' +
      '<div class="og2-card-h"><div class="og2-card-t"><b>' + esc(title) + '</b>' +
      (sub ? '<small>' + esc(sub) + '</small>' : '') + '</div>' +
      (action ? '<div class="og2-card-a">' + action + '</div>' : '') + '</div>' +
      '<div class="og2-card-b">' + body + '</div></section>';
  }

  function footSection(x) {
    return '<div class="og2-foot">生成于 ' + d(x.generatedAt) +
      ' · 所有数字来自已接通的数据源；未接通的一律显示「未接入」并说明缺什么，不做估算填充。</div>';
  }

  /* ---------------- 加载 ---------------- */
  /* 换筛选条件时不重建整页：只把 #og2-body 换掉、同步顶部筛选条的文字/选中态。
     这样滚动位置不跳、右侧 Agent 面板不重置、正在看的弹窗不会被关掉、下拉框也不会丢焦点。 */
  function paintBody() {
    const host = document.getElementById('og2-body');
    if (!host || !H.data) return false;
    const x = H.data;
    host.innerHTML = bodyHtml(x);
    /* 顶部筛选条里只更新「时间范围按钮文字 + 当前筛选商品数」，不重画整个头部 */
    const c = x.context || {};
    const ranges = arr((c.options || {}).ranges);
    const curRange = ranges.find(function (r) { return r.key === c.range; }) || ranges[0];
    const btn = document.querySelector && document.querySelector('.og2-range-btn span');
    if (btn && curRange) btn.textContent = curRange.name;
    const n = document.getElementById('og2-count');
    if (n && c.products !== undefined) n.textContent = '当前筛选 ' + c.products + ' 个商品';
    /* 下拉框选中态：只改值，不重建元素，保证键盘/焦点不丢 */
    const setSel = function (field, val) {
      const el = document.querySelector && document.querySelector('select[data-field="' + field + '"]');
      if (el) el.value = val || '';
    };
    setSel('wbSite', c.site); setSel('wbShop', c.shop); setSel('wbOwner', c.owner);
    /* 时间范围菜单如果开着，选完要收起（按钮已更新，菜单节点直接删掉即可） */
    if (H.rangeOpen) {
      const wrap = document.querySelector && document.querySelector('.og2-range-wrap');
      if (wrap) wrap.classList.remove('open');
    }
    return true;
  }

  function load(opts) {
    const silent = !!(opts && opts.silent);
    if (H.loading) return;
    H.loading = true;
    /* 首次加载给个轻提示；已经是页面内的筛选切换就不要再闪「正在汇总」 */
    if (!silent) App.renderIf('home');
    App.call('home.dashboard', {
      site: FILTER.site, shop: FILTER.shop, owner: FILTER.owner, range: FILTER.range
    }).then(function (r) {
      H.loading = false;
      if (r && r.ok) {
        H.data = r;
        FILTER.site = r.context.site || '';
        FILTER.shop = r.context.shop || '';
        FILTER.owner = r.context.owner || '';
        FILTER.range = r.context.range || '7d';
        /* 优先局部刷新；结构不在（首次进入 / 从别页切回）才整页重绘 */
        if (!paintBody()) App.renderIf('home');
      } else {
        App.toast((r && r.error) || '加载失败', 'error');
        if (H.data) paintBody(); else App.renderIf('home');
      }
    }).catch(function (e) {
      H.loading = false;
      App.toast('加载失败：' + e.message, 'error');
    });
  }
  function reload() { H.data = null; App.render(); load(); }
  /* 换筛选：保留旧数据先显示，新数据回来只换内容区 */
  function refilter() { H.rangeOpen = false; load({ silent: true }); }

  /* ---------------- 交互 ---------------- */
  WB['refresh'] = function () { refilter(); };
  /* 展开/收起时间范围菜单：直接操作 DOM，不重绘整页（下拉框本来就不该触发页面刷新） */
  WB['rangeToggle'] = function () {
    H.rangeOpen = !H.rangeOpen;
    const wrap = document.querySelector && document.querySelector('.og2-range-wrap');
    if (!wrap || !H.data) { if (!paintBody()) App.render(); return; }
    const c = (H.data.context || {});
    const ranges = arr((c.options || {}).ranges);
    const old = wrap.querySelector('.og2-range-menu');
    if (H.rangeOpen) {
      if (!old) wrap.insertAdjacentHTML('beforeend', rangeMenuHtml(ranges, c.range));
      wrap.classList.add('open');
    } else if (old) { old.remove(); wrap.classList.remove('open'); }
    const btn = wrap.querySelector('.og2-range-btn');
    if (btn) btn.setAttribute('aria-expanded', H.rangeOpen ? 'true' : 'false');
  };
  WB['range'] = function (ds) { FILTER.range = ds.range || '7d'; refilter(); };
  WB['todoTab'] = function (ds) { H.todoTab = ds.tab || 'pending'; App.render(); };
  WB['asinSort'] = function (ds) { H.asinSort = ds.sort || 'risk'; App.render(); };

  /* 下拉栏：走 change 事件（原生 select 就该这样），不再用带 data-act 的按钮 */
  Views.changes = Views.changes || {};
  Views.changes.wbSite = function (el) { FILTER.site = el.value; refilter(); };
  Views.changes.wbShop = function (el) { FILTER.shop = el.value; refilter(); };
  Views.changes.wbOwner = function (el) { FILTER.owner = el.value; refilter(); };

  WB['why'] = function (ds) {
    const k = arr(((H.data || {}).kpis || {}).list).find(function (x) { return x.key === ds.key; });
    if (!k) return;
    App.modal({
      title: k.label + ' · 数据说明',
      body: '<div class="og2-modal">' +
        '<div class="og2-modal-row"><span>当前状态</span><b>未接入，无法计算</b></div>' +
        '<div class="og2-modal-row"><span>原因</span><b>' + esc(k.why || '') + '</b></div>' +
        '<div class="og2-modal-row"><span>需要的数据源</span><b>' + esc(k.source || '') + '</b></div>' +
        '<div class="og2-modal-note">系统不会用示例数字或估算值填充这一格。接入对应数据源后，这里会自动显示真实计算结果。</div>' +
        '</div>',
      footer: '<button class="btn" data-act="modal-close">知道了</button>' +
        '<button class="btn primary" data-act="nav-view" data-view="data">去数据中心</button>'
    });
  };

  WB['goalWhy'] = function () {
    App.modal({
      title: '为什么要先设置月度目标',
      body: '<div class="og2-modal">' +
        '<div class="og2-modal-note" style="margin-top:0">目标完成率 = 累计销售额 ÷ 月度目标；' +
        '只显示完成率不够，必须同时看时间进度：已经过去 80% 的天数而只完成 60%，就是进度落后。</div>' +
        '<div class="og2-modal-row"><span>进度差</span><b>目标完成率 − 时间进度，为负说明落后</b></div>' +
        '<div class="og2-modal-row"><span>需要人工设</span><b>Amazon 不会自动返回一个目标金额，目标必须由运营设定</b></div>' +
        '<div class="og2-modal-row"><span>可支持</span><b>按站点 / 店铺 / 负责人 / 父 ASIN 分别设目标，支持非线性节奏（大促月按天分配）</b></div>' +
        '</div>',
      footer: '<button class="btn" data-act="modal-close">关闭</button>' +
        '<button class="btn primary" data-act="nav-view" data-view="goals">去设置目标</button>'
    });
  };

  WB['syncDetail'] = function () {
    const s = (H.data || {}).sync || {};
    App.modal({
      title: '数据来源与同步状态',
      cls: 'wide',
      body: '<div class="og2-modal">' +
        '<table class="og2-tbl"><thead><tr><th>数据源</th><th>状态</th><th>说明</th></tr></thead><tbody>' +
        arr(s.channels).map(function (c) {
          return '<tr><td><b>' + esc(c.name) + '</b></td><td>' +
            App.badge(c.status === 'ok' ? '已接通' : c.status === 'idle' ? '待采集' : '未接入',
              c.status === 'ok' ? 'green' : c.status === 'idle' ? 'orange' : 'gray') +
            '</td><td class="og2-td-text">' + esc(c.note) + '</td></tr>';
        }).join('') + '</tbody></table>' +
        '<div class="og2-modal-note">' + esc(s.note || '') + '</div>' +
        '</div>',
      footer: '<button class="btn" data-act="modal-close">关闭</button>'
    });
  };

  WB['riskHandle'] = function (ds) {
    const r = arr(((H.data || {}).risks || {}).rows).find(function (x) { return x.id === ds.id; });
    if (!r) return;
    App.modal({
      title: '处理风险：' + r.ruleName,
      body: '<div class="og2-modal">' +
        '<div class="og2-modal-row"><span>相关 ASIN</span><b class="mono">' + esc(r.asin || '—') + '</b></div>' +
        '<div class="og2-modal-row"><span>风险说明</span><b>' + esc(r.text) + '</b></div>' +
        '<div class="og2-modal-row"><span>建议动作</span><b>' + esc(r.advice || '') + '</b></div>' +
        '<div class="og2-modal-row"><span>持续时间</span><b>' + r.days + ' 天</b></div>' +
        '<label class="og2-modal-f"><span>处理状态</span><select class="inp" id="og2-risk-status">' +
        ['处理中', '已指派', '已解决', '已忽略'].map(function (t) { return '<option value="' + t + '">' + t + '</option>'; }).join('') +
        '</select></label>' +
        '<label class="og2-modal-f"><span>指派给</span><input class="inp" id="og2-risk-owner" placeholder="负责人姓名（可留空）" /></label>' +
        '<div class="og2-modal-note">同一异常再次命中时会更新这条事件并累加持续天数，不会重复新建。</div>' +
        '</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="wb.riskSave" data-id="' + esc(r.id) + '">保存</button>'
    });
  };

  WB['riskSave'] = async function (ds) {
    const el1 = document.getElementById('og2-risk-status');
    const el2 = document.getElementById('og2-risk-owner');
    const r = arr(((H.data || {}).risks || {}).rows).find(function (x) { return x.id === ds.id; });
    const res = await App.call('home.risk.update', {
      id: ds.id,
      status: el1 ? el1.value : '处理中',
      owner: el2 ? el2.value : '',
      seed: r ? {
        dedupeKey: r.dedupeKey, rule: r.rule, ruleName: r.ruleName, level: r.level,
        asin: r.asin, text: r.text, advice: r.advice, view: r.view, lastSeenAt: r.lastSeenAt
      } : null
    });
    if (!res || !res.ok) return App.toast((res && res.error) || '保存失败', 'error');
    App.closeModal();
    App.toast('已更新风险事件状态', 'ok');
    reload();
  };

  /* ---------------- 注册视图（接替旧的运营导航） ---------------- */
  Views.home = view;
  Views.bind.home = function () {
    if (!H.data) load();
  };

  /* Agent 面板：绑定动作 + 真实上下文 */
  if (w.AgentPanel) {
    w.AgentPanel.bindActions(WB);
    w.AgentPanel.context('home', function () {
      const x = H.data || {};
      return {
        页面: '运营工作台',
        筛选: x.context ? {
          站点: x.context.site || '全部', 店铺: x.context.shop || '全部',
          负责人: x.context.owner || '全部', 时间: x.context.from + ' 至 ' + x.context.to
        } : {},
        数据源状态: x.sync ? arr(x.sync.channels).map(function (c) {
          return c.name + '：' + (c.status === 'ok' ? '已接通' : c.status === 'idle' ? '待采集' : '未接入');
        }) : [],
        KPI: arr((x.kpis || {}).list).map(function (k) {
          return { 指标: k.label, 可算: k.available, 值: k.value, 说明: k.sub || k.why };
        }),
        目标: x.goal ? {
          月度目标: x.goal.target, 已完成: x.goal.actual, 达成率: x.goal.rate,
          时间进度: x.goal.timePct + '%', 说明: x.goal.why
        } : null,
        风险: arr((x.risks || {}).rows).slice(0, 10).map(function (r) {
          return { 类型: r.ruleName, 等级: r.level, ASIN: r.asin, 说明: r.text, 状态: r.status, 持续天数: r.days };
        }),
        ASIN: arr((x.asins || {}).rows).slice(0, 10).map(function (r) {
          return { ASIN: r.asin, SKU: r.sku, 售价: r.price, BSR: r.bsr, 风险: r.riskText, 风险数: r.riskCount };
        }),
        近期活动: arr((x.agenda || {}).items).slice(0, 5)
      };
    });
    w.AgentPanel.meta('home', {
      view: 'home', name: 'AI 运营 Agent', role: '基于真实数据回答商品的经营问题', avatar: '✦'
    });
  }

  w.OperaWorkbench = { H: H, FILTER: FILTER, reload: reload };
})(window);
