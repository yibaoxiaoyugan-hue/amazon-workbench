/* 活动日历：月历排期 + 截止提醒 + 真实计划明细 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  Views.actions.calendar = Views.actions.calendar || {};
  const CA = Views.actions.calendar;
  const S = { data: null, loading: false, mode: 'calendar', year: null, month: null, filter: 'all', selectedDay: null, tab: 'calendar' };

  function esc(x) { return App.esc(x); }
  function tone(t) { return t === 'high' ? 'red' : t === 'medium' ? 'orange' : 'blue'; }
  function typeTone(t) { return t === 'member' ? 'purple' : t === 'coupon' ? 'blue' : t === 'deal' ? 'orange' : 'gray'; }

  function tabBar() { return ''; }

  /* 活动日历页已下线：入口统一为「我的 ASIN 巡检」；旧 #calendar 深链自动落到监控页 */
  Views.calendar = function () {
    return monitorView();
  };

  /* ===== asin巡检（原 Listing 巡检中心，迁入活动日历） ===== */
  function monitorBody() {
    // 直接渲染巡检组件本身（不带它自己的页头），避免依赖页签状态
    return w.Views.inspection ? w.Views.inspection() : '<div class="empty">监控视图未注册</div>';
  }
  function monitorView() {
    const busy = !!(w.App && w.App.ui && w.App.ui.collecting);
    return '<div class="page-head"><div><h1 class="page-title">我的 ASIN 巡检</h1>' +
      '<p class="page-desc">监控自家商品的价格、会员价、Coupon、活动与 BSR，自动比对促销计划并告警执行偏差。</p></div>' +
      '<div class="home-head-actions">' +
      '<button class="btn sm" data-act="inspect.runs">巡检记录</button>' +
      '<button class="btn sm" data-act="cal.goDiag">✦ 发起 AI 诊断</button>' +
      '<button class="btn primary sm" data-act="collect" ' + (busy ? 'disabled' : '') + '>' +
      (busy ? '正在巡检…' : '↻ 立刻巡检') + '</button></div></div>' +
      (w.App && w.App.collectPanel ? w.App.collectPanel() : '') +
      '<div class="monitor-wrap">' + monitorBody() + '</div>';
  }

  Views.bind.calendar = function () {
    if (S.data || S.loading) return;
    S.loading = true;
    App.call('cal.overview', { year: S.year, month: S.month }).then(function (r) {
      S.loading = false;
      if (r && r.ok) { S.data = r; S.year = r.month.year; S.month = r.month.month; App.renderIf('calendar'); }
    }).catch(function () { S.loading = false; });
  };

  /* ---- 交互 ---- */
  CA['cal.tab'] = function () { App.render(); };
  /* 发起 AI 诊断：需要选定一个监控商品，走真实的 diagnosis.start */
  CA['cal.goDiag'] = function () {
    const products = (w.App.state && w.App.state.products) || [];
    if (!products.length) return App.toast('请先在「asin巡检」中添加 ASIN', 'error');
    App.modal({ title: '发起 AI Listing 诊断', body:
      '<div class="notice">诊断会真实调用西柚 MCP 采集 Listing 内容、流量、订单与关键词，按各接口实际消耗 credits。</div>' +
      '<div class="form-row"><label>选择商品</label><select class="input" id="calDiagAsin">' +
      products.map(function (p) { return '<option value="' + esc(p.asin) + '|' + esc(p.site) + '">' + esc(p.asin) + ' · ' + esc(p.site) + ' · ' + esc((p.titleSnapshot || '').slice(0, 30)) + '</option>'; }).join('') +
      '</select></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="cal.doDiag">开始诊断</button>' });
  };
  CA['cal.doDiag'] = function () {
    const el = document.getElementById('calDiagAsin');
    if (!el || !el.value) return App.toast('请选择商品', 'error');
    const parts = el.value.split('|');
    App.closeModal();
    const A = (w.Views.actions.inspection || {});
    if (A['ai.diagnosis']) return A['ai.diagnosis']({ asin: parts[0], site: parts[1] });
    App.toast('诊断入口不可用', 'error');
  };
  CA['cal.create'] = function (ds) {
    App.closeModal();
    // 复用现有促销计划表单（真实写入 plans 集合，不另建一套）
    const A = (w.Views.actions.inspection || {});
    if (ds && ds.id) {
      const e = (S.data.entries || []).filter(function (x) { return x.id === ds.id; })[0];
      if (e && e.asins && e.asins[0] && A['plan.createFor']) return A['plan.createFor']({ asin: e.asins[0] });
    }
    if (A['plan.create']) return A['plan.create']({});
    App.modal({ title: '新建活动计划', body: '<div class="notice">促销计划表单由 我的 ASIN 巡检提供，请在商品列表里选择商品后创建促销计划。</div>',
      footer: '<button class="btn primary" data-act="modal-close">知道了</button>' });
  };

  w.CalendarPage = {
    init: function () {
      return new Promise(function (resolve) {
        App.call('cal.overview', { year: S.year, month: S.month }).then(function (r) {
          if (r && r.ok) { S.data = r; S.year = r.month.year; S.month = r.month.month; }
          resolve();
        }).catch(function () { resolve(); });
      });
    },
    state: S
  };
  w.Views.calendar = Views.calendar;

  /* 「我的 ASIN 巡检」也可作为独立路由 #monitor 直接访问（旧 #inspection 自动跳转过来） */
  Views.monitor = function () {
    return monitorView();
  };
  Views.bind.monitor = function () {
    if (w.App.state) return;
    w.App.refresh().then(function () { App.renderIf('monitor'); });
  };
})(window);
