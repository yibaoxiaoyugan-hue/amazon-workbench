/* 目标管理：年度 / 月度 / 产品维度
 *
 * 三个 Tab：
 *   年度目标 —— 设年目标、看 12 个月分布、检查"年目标 vs 月度合计"是否对得上
 *   月度目标 —— 设月目标、看时间进度与实际进度、编辑每日节奏（支持非线性）
 *   产品拆解 —— 把月目标分到各 ASIN，检查拆解是否分完
 *
 * 诚实原则：实际销售额未接入（无 SP-API），达成率/进度差一律显示「待接入销售数据」，
 * 不编造数字。凡是能算的（时间进度、拆解一致性、目标差额）都真实计算。
 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  Views.actions.goals = Views.actions.goals || {};
  const G = Views.actions.goals;

  const S = { data: null, loading: false, tab: 'year', year: '', month: '', site: '', dailyEdit: false };

  function esc(v) { return App.esc(v); }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function money(n) {
    if (n === null || n === undefined || n === '') return '—';
    return '¥' + Number(n).toLocaleString('zh-CN', { maximumFractionDigits: 0 });
  }
  function pct(n) { return (n === null || n === undefined) ? '—' : n + '%'; }

  /* ---------------- 页面 ---------------- */
  Views.goals = function () {
    if (!S.data) {
      return '<div class="page-head"><div><h1 class="page-title">目标管理</h1>' +
        '<p class="page-desc">销售目标制定、拆解、跟踪与复盘</p></div></div>' +
        '<div class="card"><div class="empty">正在读取目标数据…</div></div>';
    }
    const d = S.data;
    return '<div class="gl">' +
      head(d) +
      (d.capability && !d.capability.canCalcActual ? capBanner(d.capability) : '') +
      tabs() +
      (S.tab === 'year' ? yearPane(d) : S.tab === 'month' ? monthPane(d) : productPane(d)) +
      logPane(d) +
    '</div>';
  };

  function head(d) {
    const f = d.filter || {};
    const o = d.options || {};
    return '<div class="gl-head">' +
      '<div><h1 class="gl-title">目标管理</h1>' +
      '<p class="gl-sub">销售目标制定、拆解、跟踪与复盘</p></div>' +
      '<div class="gl-filters">' +
        '<select class="gl-sel" data-act="goals.site"><option value="">全部站点</option>' +
        arr(o.sites).map(function (s) {
          return '<option value="' + esc(s.key) + '"' + (s.key === f.site ? ' selected' : '') + '>' +
            esc(s.name) + '（' + s.count + '）</option>';
        }).join('') + '</select>' +
        '<select class="gl-sel" data-act="goals.year">' +
        arr(o.years).map(function (y) {
          return '<option value="' + esc(y) + '"' + (y === f.year ? ' selected' : '') + '>' + esc(y) + ' 年</option>';
        }).join('') + '</select>' +
        '<button class="gl-ico" data-act="goals.refresh" title="刷新">↻</button>' +
      '</div>' +
    '</div>';
  }

  function capBanner(c) {
    return '<div class="gl-cap">' +
      '<span class="gl-cap-i">i</span>' +
      '<div><b>目标可以设，达成率要等销售数据接入</b>' +
      '<span>' + esc(c.why) + '</span></div>' +
      '<button class="gl-link" data-act="nav-view" data-view="data">去数据中心 ›</button>' +
    '</div>';
  }

  function tabs() {
    const list = [['year', '年度目标'], ['month', '月度目标'], ['product', '产品拆解']];
    return '<div class="gl-tabs">' + list.map(function (t) {
      return '<button class="gl-tab' + (S.tab === t[0] ? ' on' : '') + '" data-act="goals.tab" data-tab="' + t[0] + '">' + t[1] + '</button>';
    }).join('') + '</div>';
  }

  /* ---------------- 年度 ---------------- */
  function yearPane(d) {
    const y = d.year || {};
    const months = arr(y.months);
    const maxT = Math.max.apply(null, months.map(function (m) { return m.target || 0; }).concat([1]));

    const cons = y.consistency;
    const consText = cons === 'ok' ? '年度目标与月度合计一致'
      : cons === 'mismatch' ? '年度目标与月度合计不一致，相差 ' + money(Math.abs(y.unassigned || 0))
      : '还没设置年度目标或月度目标';

    return '<div class="gl-pane">' +
      '<div class="gl-cards">' +
        metricCard('年度目标', money(y.target), y.target ? '已设置' : '未设置', y.target ? 'ok' : 'none') +
        metricCard('月度合计', money(y.monthSum), months.filter(function (m) { return m.target; }).length + ' 个月已设', y.monthSum ? 'ok' : 'none') +
        metricCard('还没分配到月度', y.unassigned === null ? '—' : money(y.unassigned),
          y.unassigned === 0 ? '已全部分配' : y.unassigned > 0 ? '还有余量' : '月度合计超出年目标',
          y.unassigned === 0 ? 'ok' : y.unassigned > 0 ? 'warn' : 'bad') +
        metricCard('年度时间进度', pct(y.timePct), y.year + ' 年已过', 'info') +
      '</div>' +

      '<div class="gl-card">' +
        '<div class="gl-card-h"><div class="gl-card-t"><b>' + esc(y.year) + ' 年目标分布</b>' +
        '<small>月度目标相对高低，柱高=目标金额</small></div>' +
        '<div class="gl-card-a">' +
          '<button class="btn xs" data-act="goals.yearEdit">设置年度目标</button>' +
          '<button class="btn xs primary" data-act="goals.splitYear">均分到 12 个月</button>' +
        '</div></div>' +
        '<div class="gl-bars">' + months.map(function (m) {
          const h = m.target ? Math.max(6, Math.round(m.target / maxT * 100)) : 2;
          return '<div class="gl-bar-i' + (m.isCurrent ? ' cur' : '') + (m.isPast ? ' past' : '') + '">' +
            '<div class="gl-bar-v">' + (m.target ? money(m.target) : '') + '</div>' +
            '<div class="gl-bar-col" style="height:' + h + '%"><i></i></div>' +
            '<div class="gl-bar-m">' + esc(m.label) + '</div>' +
          '</div>';
        }).join('') + '</div>' +
        '<div class="gl-cons ' + (cons === 'ok' ? 'ok' : cons === 'mismatch' ? 'bad' : 'gray') + '">' +
          (cons === 'ok' ? '✓ ' : cons === 'mismatch' ? '! ' : '') + esc(consText) +
        '</div>' +
      '</div>' +

      '<div class="gl-card">' +
        '<div class="gl-card-h"><div class="gl-card-t"><b>逐月目标</b></div></div>' +
        '<div class="gl-tbl-wrap"><table class="gl-tbl">' +
        '<thead><tr><th>月份</th><th>目标</th><th>实际</th><th>达成率</th><th>时间进度</th><th>进度差</th><th></th></tr></thead>' +
        '<tbody>' + months.map(function (m) {
          return '<tr' + (m.isCurrent ? ' class="cur"' : '') + '>' +
            '<td><b>' + esc(m.label) + '</b>' + (m.isCurrent ? '<i class="gl-now">本月</i>' : '') + '</td>' +
            '<td>' + money(m.target) + '</td>' +
            '<td class="gl-na">待接入</td>' +
            '<td class="gl-na">待接入</td>' +
            '<td>' + (m.isPast ? '100%' : m.isCurrent ? pct((d.month.progress || {}).timePct) : '0%') + '</td>' +
            '<td class="gl-na">—</td>' +
            '<td><button class="gl-link" data-act="goals.monthSet" data-month="' + esc(m.month) + '">' +
              (m.target ? '改目标' : '设目标') + '</button></td>' +
          '</tr>';
        }).join('') + '</tbody></table></div>' +
      '</div>' +
    '</div>';
  }

  /* ---------------- 月度 ---------------- */
  function monthPane(d) {
    const m = d.month || {};
    const p = m.progress || {};
    const planned = arr(m.dailyPlan);
    const maxDay = Math.max.apply(null, planned.map(function (x) { return x.amount || 0; }).concat([1]));

    return '<div class="gl-pane">' +
      '<div class="gl-month-head">' +
        '<select class="gl-sel" data-act="goals.month">' +
        arr((d.options || {}).months).map(function (mm) {
          return '<option value="' + esc(mm) + '"' + (mm === m.month ? ' selected' : '') + '>' + esc(mm.replace('-', ' 年 ') + ' 月') + '</option>';
        }).join('') + '</select>' +
        '<button class="btn xs" data-act="goals.monthEdit">设置本月目标</button>' +
        '<button class="btn xs" data-act="goals.dailyEdit">' + (m.hasCustomDaily ? '编辑每日节奏' : '设置非线性节奏') + '</button>' +
        (m.hasCustomDaily ? '<button class="btn xs ghost" data-act="goals.dailyClear">恢复均摊</button>' : '') +
      '</div>' +

      '<div class="gl-cards">' +
        metricCard('本月目标', money(m.target), m.month, m.target ? 'ok' : 'none') +
        metricCard('已完成', p.actual === null ? '待接入' : money(p.actual),
          p.actual === null ? '缺销售数据' : '', p.actual === null ? 'none' : 'ok') +
        metricCard('达成率', p.rate === null ? '待接入' : p.rate + '%',
          p.rate === null ? '需要实际销售额' : '', p.rate === null ? 'none' : (p.status === 'behind' ? 'bad' : 'ok')) +
        metricCard('进度差', p.gap === null ? '待接入' : (p.gap > 0 ? '+' : '') + p.gap + '%',
          p.gap === null ? '达成率 − 时间进度' : (p.gap < 0 ? '进度落后' : '进度正常'),
          p.gap === null ? 'none' : (p.gap < -5 ? 'bad' : p.gap > 5 ? 'ok' : 'warn')) +
      '</div>' +

      /* 实际 vs 计划进度 */
      '<div class="gl-card">' +
        '<div class="gl-card-h"><div class="gl-card-t"><b>实际进度 vs 计划进度</b>' +
        '<small>时间进度是真实值；实际进度需接入销售额</small></div></div>' +
        '<div class="gl-prog">' +
          '<div class="gl-prog-row"><span>时间进度</span>' +
            '<div class="gl-prog-bar"><i class="time" style="width:' + (p.timePct || 0) + '%"></i></div>' +
            '<b>' + pct(p.timePct) + '</b></div>' +
          '<div class="gl-prog-row"><span>实际达成</span>' +
            '<div class="gl-prog-bar"><i class="actual" style="width:' + (p.rate || 0) + '%"></i>' +
            (p.rate === null ? '<em class="gl-prog-na">待接入销售数据</em>' : '') + '</div>' +
            '<b>' + (p.rate === null ? '待接入' : p.rate + '%') + '</b></div>' +
          '<div class="gl-prog-foot">本月已过 <b>' + (p.passed || 0) + ' / ' + (p.dim || 0) + ' 天</b>' +
            (p.remaining !== null && p.remaining !== undefined && m.target ? ' · 还差 ' + money(p.remaining) : '') + '</div>' +
        '</div>' +
      '</div>' +

      /* 每日节奏 */
      '<div class="gl-card">' +
        '<div class="gl-card-h"><div class="gl-card-t"><b>每日目标节奏</b>' +
        '<small>' + (m.hasCustomDaily ? '已按自定义节奏分配' : '未自定义，当前为按天均摊（真实计算值）') + '</small></div></div>' +
        (m.target ? '<div class="gl-daily">' + planned.map(function (x) {
          /* 柱子高度按「相对最高日」的比例，均摊时全等高是正常结果 */
          const h = Math.max(4, Math.round((x.amount || 0) / maxDay * 100));
          return '<div class="gl-day' + (x.custom ? ' custom' : '') + '" title="' + esc(x.day + ' 日 · ' + money(x.amount)) + '">' +
            '<div class="gl-day-col" style="height:' + h + '%"></div></div>';
        }).join('') + '</div>' +
        '<div class="gl-daily-x"><span>1 日</span><span>15 日</span><span>' + (p.dim || 30) + ' 日</span></div>' +
        '<div class="gl-daily-sum">' +
          '每日目标：' + (m.hasCustomDaily ? '自定义，最高 ' + money(maxDay) + ' / 最低 ' + money(Math.min.apply(null, planned.map(function (x) { return x.amount || 0; }))) : money(Math.round(m.target / (planned.length || 30))) + '（均摊）') +
          ' · 合计 ' + money(planned.reduce(function (a, x) { return a + (x.amount || 0); }, 0)) +
        '</div>' +
        (m.hasCustomDaily
          ? '<div class="gl-hint">深色柱为你自定义过的日期；大促月可以把流量高峰日目标调高。</div>'
          : '<div class="gl-hint">当前所有日期目标相同（均摊），所以柱高一致。大促月可点「设置非线性节奏」单独调高某几天。</div>')
        : '<div class="gl-empty">先设置本月目标，才能生成每日节奏。</div>') +
      '</div>' +
    '</div>';
  }

  /* ---------------- 产品拆解 ---------------- */
  function productPane(d) {
    const m = d.month || {};
    const rows = arr(m.breakdown);
    const st = m.breakdownStatus;
    const stText = st === 'ok' ? '拆解已分完，与月度目标一致'
      : st === 'none' ? '还没有做产品级拆解'
      : st === 'mismatch' ? '拆解合计与月度目标不一致，相差 ' + money(Math.abs(m.breakdownGap || 0))
      : '先设置月度目标';

    return '<div class="gl-pane">' +
      '<div class="gl-cards">' +
        metricCard('月度目标', money(m.target), m.month, m.target ? 'ok' : 'none') +
        metricCard('已拆解到产品', money(m.breakdownSum), (rows.filter(function (r) { return r.target; }).length) + ' 个 ASIN', m.breakdownSum ? 'ok' : 'none') +
        metricCard('未分配差额', m.breakdownGap === null ? '—' : money(m.breakdownGap),
          m.breakdownGap === 0 ? '已分完' : m.breakdownGap > 0 ? '还有余量' : '超出月目标',
          m.breakdownGap === 0 ? 'ok' : m.breakdownGap > 0 ? 'warn' : 'bad') +
        metricCard('未设目标的 ASIN', m.unassignedCount + ' 个',
          m.unassignedCount ? '建议补上' : '全部已设', m.unassignedCount ? 'warn' : 'ok') +
      '</div>' +

      '<div class="gl-cons ' + (st === 'ok' ? 'ok' : st === 'mismatch' ? 'bad' : 'gray') + '" style="margin:0 0 12px">' +
        esc(stText) + '</div>' +

      '<div class="gl-card">' +
        '<div class="gl-card-h"><div class="gl-card-t"><b>产品目标拆解</b>' +
        '<small>按 ASIN 分配；合计需等于月度目标，避免重复或漏算</small></div>' +
        '<div class="gl-card-a">' +
          '<button class="btn xs" data-act="goals.splitMonth">月目标均分到产品</button>' +
          '<button class="btn xs" data-act="goals.productEdit">逐个设置</button>' +
        '</div></div>' +
        '<div class="gl-tbl-wrap"><table class="gl-tbl">' +
        '<thead><tr><th>产品</th><th>站点</th><th>月目标</th><th>实际</th><th>达成率</th><th>占比</th><th></th></tr></thead>' +
        '<tbody>' + (rows.length ? rows.map(function (r) {
          const share = m.target && r.target ? Math.round(r.target / m.target * 1000) / 10 : null;
          return '<tr>' +
            '<td><div class="gl-prod"><b>' + esc(r.label) + '</b>' +
              '<span class="mono">' + esc(r.asin) + (r.sku ? ' · ' + esc(r.sku) : '') + '</span></div></td>' +
            '<td>' + esc(r.siteName) + '</td>' +
            '<td>' + (r.target ? money(r.target) : '<span class="gl-ung">未设</span>') + '</td>' +
            '<td class="gl-na">待接入</td>' +
            '<td class="gl-na">待接入</td>' +
            '<td>' + (share === null ? '—' : share + '%') + '</td>' +
            '<td><button class="gl-link" data-act="goals.productSet" data-asin="' + esc(r.asin) + '">' +
              (r.target ? '修改' : '设置') + '</button></td>' +
          '</tr>';
        }).join('') : '<tr><td colspan="7" class="gl-empty-td">当前站点下没有产品。</td></tr>') +
        '</tbody></table></div>' +
      '</div>' +
    '</div>';
  }

  /* ---------------- 变更记录 ---------------- */
  function logPane(d) {
    const log = arr(d.log);
    return '<div class="gl-card" style="margin-top:12px">' +
      '<div class="gl-card-h"><div class="gl-card-t"><b>目标变更记录</b>' +
      '<small>保留调整前后数值，便于复盘为什么没达成</small></div></div>' +
      (log.length ? '<div class="gl-log">' + log.slice(0, 12).map(function (l) {
        const lvl = { year: '年度', month: '月度', product: '产品', daily: '节奏' }[l.level] || l.level;
        return '<div class="gl-log-i">' +
          '<span class="gl-log-t">' + esc(String(l.at || '').slice(5, 16).replace('T', ' ')) + '</span>' +
          '<span class="gl-log-l">' + esc(lvl) + '</span>' +
          '<div class="gl-log-m"><b>' + esc(l.targetId || '') + '</b>' +
          '<span>' + (l.before === null || l.before === undefined ? '新建' : money(l.before) + ' → ') +
          (typeof l.after === 'number' ? money(l.after) : esc(String(l.after))) +
          (l.reason ? ' · ' + esc(l.reason) : '') + '</span></div>' +
        '</div>';
      }).join('') + '</div>' : '<div class="gl-empty">还没有变更记录。</div>') +
    '</div>';
  }

  function metricCard(label, value, sub, tone) {
    return '<div class="gl-metric tone-' + (tone || 'info') + '">' +
      '<span class="gl-metric-l">' + esc(label) + '</span>' +
      '<b class="gl-metric-v">' + esc(String(value)) + '</b>' +
      (sub ? '<span class="gl-metric-s">' + esc(sub) + '</span>' : '') +
    '</div>';
  }

  /* ---------------- 加载 ---------------- */
  function load() {
    if (S.loading) return;
    S.loading = true;
    App.call('goals.view', {
      year: S.year || undefined, month: S.month || undefined, site: S.site || undefined
    }).then(function (r) {
      S.loading = false;
      if (r && r.ok) {
        S.data = r;
        S.year = r.filter.year;
        S.month = r.filter.month;
        S.site = r.filter.site;
        App.renderIf('goals');
      } else App.toast((r && r.error) || '加载失败', 'error');
    }).catch(function (e) {
      S.loading = false;
      App.toast('加载失败：' + e.message, 'error');
    });
  }
  function reload() { S.data = null; App.render(); load(); }

  Views.bind.goals = function () { if (!S.data) load(); };

  /* ---------------- 交互 ---------------- */
  G['goals.refresh'] = function () { reload(); };
  G['goals.tab'] = function (ds) { S.tab = ds.tab || 'year'; App.render(); };
  G['goals.site'] = function (el) { S.site = el.value; reload(); };
  G['goals.year'] = function (el) { S.year = el.value; reload(); };
  G['goals.month'] = function (el) { S.month = el.value; reload(); };

  /* 年度目标弹窗 */
  G['goals.yearEdit'] = function () {
    const y = (S.data || {}).year || {};
    App.modal({
      title: '设置 ' + y.year + ' 年销售目标',
      body: '<div class="gl-form">' +
        '<label><span>年度目标金额（¥）</span>' +
        '<input class="inp" id="gl-year-amount" type="number" min="0" step="1000" value="' + (y.target || '') + '" placeholder="例如 2400000" /></label>' +
        '<div class="gl-form-note">目标必须由运营设定，Amazon 不会自动返回一个目标金额。' +
        '设置后可以一键均分到 12 个月，也可以逐月单独调整（大促月给高目标）。</div>' +
        (y.target ? '<button class="btn sm ghost" data-act="goals.yearDel">删除该年度目标</button>' : '') +
        '</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="goals.yearSave">保存</button>'
    });
  };
  G['goals.yearSave'] = async function () {
    const el = document.getElementById('gl-year-amount');
    const v = el ? el.value : '';
    if (v === '' || isNaN(Number(v))) return App.toast('请输入有效金额', 'error');
    const r = await App.call('goals.year.save', { year: (S.data || {}).year.year, site: S.site, amount: Number(v) });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.closeModal(); App.toast('年度目标已保存', 'ok'); reload();
  };
  G['goals.yearDel'] = async function () {
    const r = await App.call('goals.year.save', { year: (S.data || {}).year.year, site: S.site, delete: true });
    if (!r || !r.ok) return App.toast((r && r.error) || '删除失败', 'error');
    App.closeModal(); App.toast('已删除年度目标', 'ok'); reload();
  };
  G['goals.splitYear'] = async function () {
    const r = await App.call('goals.split.year', { year: (S.data || {}).year.year, site: S.site });
    if (!r || !r.ok) return App.toast((r && r.error) || '操作失败', 'error');
    App.toast('已均分：每月 ' + money(r.monthly), 'ok'); reload();
  };

  /* 月度目标 */
  G['goals.monthSet'] = function (ds) {
    S.month = ds.month || S.month;
    G['goals.monthEdit']();
  };
  G['goals.monthEdit'] = function () {
    const m = (S.data || {}).month || {};
    App.modal({
      title: '设置 ' + m.month + ' 月度目标',
      body: '<div class="gl-form">' +
        '<label><span>月度目标金额（¥）</span>' +
        '<input class="inp" id="gl-month-amount" type="number" min="0" step="1000" value="' + (m.target || '') + '" placeholder="例如 200000" /></label>' +
        '<div class="gl-form-note">月度目标可以独立于年度目标设置，不必等于年度目标 ÷ 12。' +
        '设置后本页会算出时间进度，并在接入销售数据后自动给出达成率与进度差。</div>' +
        (m.target ? '<button class="btn sm ghost" data-act="goals.monthDel">删除该月目标</button>' : '') +
        '</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="goals.monthSave">保存</button>'
    });
  };
  G['goals.monthSave'] = async function () {
    const el = document.getElementById('gl-month-amount');
    const v = el ? el.value : '';
    if (v === '' || isNaN(Number(v))) return App.toast('请输入有效金额', 'error');
    const r = await App.call('goals.month.save', { month: S.month, site: S.site, amount: Number(v) });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.closeModal(); App.toast('月度目标已保存', 'ok'); reload();
  };
  G['goals.monthDel'] = async function () {
    const r = await App.call('goals.month.save', { month: S.month, site: S.site, delete: true });
    if (!r || !r.ok) return App.toast((r && r.error) || '删除失败', 'error');
    App.closeModal(); App.toast('已删除月度目标', 'ok'); reload();
  };

  /* 产品目标 */
  G['goals.productEdit'] = function () {
    const m = (S.data || {}).month || {};
    const rows = arr(m.breakdown);
    App.modal({
      title: '逐个设置产品月目标',
      cls: 'wide',
      body: '<div class="gl-form">' +
        '<div class="gl-form-note">合计 ' + money(m.breakdownSum) + ' / 月度目标 ' + money(m.target) + '。' +
        '留空或填 0 表示不设目标。</div>' +
        '<div class="gl-prod-form">' + rows.map(function (r) {
          return '<div class="gl-pf-row"><div class="gl-pf-m"><b>' + esc(r.label) + '</b>' +
            '<span class="mono">' + esc(r.asin) + '</span></div>' +
            '<input class="inp gl-pf-in" data-asin="' + esc(r.asin) + '" type="number" min="0" step="1000" ' +
            'value="' + (r.target || '') + '" placeholder="0" /></div>';
        }).join('') + '</div></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="goals.productSaveAll">全部保存</button>'
    });
  };
  G['goals.productSaveAll'] = async function () {
    const inputs = Array.prototype.slice.call(document.querySelectorAll('.gl-pf-in'));
    let ok = 0, fail = 0;
    for (let i = 0; i < inputs.length; i++) {
      const asin = inputs[i].getAttribute('data-asin');
      const v = inputs[i].value;
      const amount = (v === '' || isNaN(Number(v))) ? 0 : Number(v);
      const r = await App.call('goals.product.save', { month: S.month, asin: asin, amount: amount });
      if (r && r.ok) ok++; else fail++;
    }
    App.closeModal();
    App.toast('已保存 ' + ok + ' 个产品目标' + (fail ? '，' + fail + ' 个失败' : ''), fail ? 'error' : 'ok');
    reload();
  };
  G['goals.productSet'] = function (ds) {
    const m = (S.data || {}).month || {};
    const r = arr(m.breakdown).filter(function (x) { return x.asin === ds.asin; })[0];
    if (!r) return;
    App.modal({
      title: '设置产品月目标：' + r.asin,
      body: '<div class="gl-form">' +
        '<label><span>' + esc(r.label) + '</span>' +
        '<input class="inp" id="gl-prod-amount" type="number" min="0" step="1000" value="' + (r.target || '') + '" placeholder="例如 40000" /></label>' +
        '<div class="gl-form-note">月度目标 ' + money(m.target) + '，已拆解 ' + money(m.breakdownSum) + '。' +
        '所有产品目标之和应等于月度目标，否则会出现重复计算或漏算。</div>' +
        '</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="goals.productSave" data-asin="' + esc(ds.asin) + '">保存</button>'
    });
  };
  G['goals.productSave'] = async function (ds) {
    const el = document.getElementById('gl-prod-amount');
    const v = el ? el.value : '';
    if (v === '' || isNaN(Number(v))) return App.toast('请输入有效金额', 'error');
    const r = await App.call('goals.product.save', { month: S.month, asin: ds.asin, amount: Number(v) });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.closeModal(); App.toast('已保存', 'ok'); reload();
  };
  G['goals.splitMonth'] = async function () {
    const r = await App.call('goals.split.month', { month: S.month, site: S.site });
    if (!r || !r.ok) return App.toast((r && r.error) || '操作失败', 'error');
    App.toast('已均分：' + r.count + ' 个产品各 ' + money(r.each), 'ok'); reload();
  };

  /* 每日节奏编辑 */
  G['goals.dailyEdit'] = function () {
    const m = (S.data || {}).month || {};
    const plan = arr(m.dailyPlan);
    if (!m.target) return App.toast('请先设置本月目标', 'error');
    App.modal({
      title: '设置每日目标节奏：' + m.month,
      cls: 'wide',
      body: '<div class="gl-form">' +
        '<div class="gl-form-note">默认按天均摊（每月 ' + money(Math.round(m.target / (plan.length || 30))) + '）。' +
        '大促月可以给特定日期更高目标。留空表示该日不单独分配。</div>' +
        '<div class="gl-daily-form">' + plan.map(function (d) {
          return '<label class="gl-df"><span>' + d.day + '</span>' +
            '<input class="inp gl-df-in" data-day="' + d.day + '" type="number" min="0" step="100" ' +
            'value="' + (d.custom ? d.amount : '') + '" placeholder="' + Math.round(m.target / (plan.length || 30)) + '" /></label>';
        }).join('') + '</div></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="goals.dailySave">保存节奏</button>'
    });
  };
  G['goals.dailySave'] = async function () {
    const inputs = Array.prototype.slice.call(document.querySelectorAll('.gl-df-in'));
    const days = inputs.map(function (i) {
      return { day: Number(i.getAttribute('data-day')), amount: i.value === '' ? 0 : Number(i.value) };
    }).filter(function (d) { return d.amount > 0; });
    if (!days.length) return App.toast('至少填一天的金额，或点「恢复均摊」', 'error');
    const r = await App.call('goals.daily.save', { month: S.month, site: S.site, days: days });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.closeModal(); App.toast('已保存 ' + days.length + ' 天自定义节奏', 'ok'); reload();
  };
  G['goals.dailyClear'] = async function () {
    const r = await App.call('goals.daily.clear', { month: S.month, site: S.site });
    if (!r || !r.ok) return App.toast((r && r.error) || '操作失败', 'error');
    App.toast('已恢复按天均摊', 'ok'); reload();
  };

  /* Agent 上下文 */
  if (w.AgentPanel) {
    w.AgentPanel.bindActions(G);
    w.AgentPanel.context('goals', function () {
      const d = S.data || {};
      const y = d.year || {}, m = d.month || {}, p = m.progress || {};
      return {
        页面: '目标管理',
        当前: { 年: y.year, 月: m.month, 站点: (d.filter || {}).site || '全部' },
        年度: { 目标: y.target, 月度合计: y.monthSum, 未分配: y.unassigned, 一致性: y.consistency, 时间进度: y.timePct + '%' },
        月度: { 目标: m.target, 实际: p.actual, 达成率: p.rate, 时间进度: p.timePct + '%', 进度差: p.gap, 剩余: p.remaining },
        拆解: {
          已拆解合计: m.breakdownSum, 差额: m.breakdownGap, 状态: m.breakdownStatus,
          未设目标的ASIN数: m.unassignedCount,
          明细: arr(m.breakdown).slice(0, 10).map(function (r) {
            return { ASIN: r.asin, 目标: r.target, 已设: r.assigned };
          })
        },
        说明: '实际销售额未接入，达成率与进度差暂无值'
      };
    });
    w.AgentPanel.meta('goals', { view: 'goals', name: '目标管理 Agent', role: '销售目标拆解与达成跟踪', avatar: '◎' });
  }

  w.GoalsPage = { S: S, reload: reload };
})(window);
