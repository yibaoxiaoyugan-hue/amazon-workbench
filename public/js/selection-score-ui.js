/* 选品评分卡 UI（阶段五）
 *
 * 展示要求：
 *  - 9 个维度各自给分 + 依据，权重可见；
 *  - 缺数据的维度明确标「数据不足」，综合分也标「不完整」，绝不糊弄；
 *  - 权重可调，实时重算（确定性重算，不是重新问模型）。
 */
(function (w) {
  'use strict';
  const App = w.App;

  const S = { open: false, product: null, card: null, weights: null, names: null, editing: false };

  function arr(x) { return Array.isArray(x) ? x : []; }
  function esc(x) { return App.esc(x); }

  const TONE_COLOR = { green: '#29B37A', blue: '#4A90E2', orange: '#F5A623', red: '#E85757', gray: '#9BA2B5' };

  /* 环形分数 */
  function ring(score, tone) {
    const v = score === null ? 0 : score;
    const color = TONE_COLOR[tone] || TONE_COLOR.gray;
    const R = 34, C = 2 * Math.PI * R;
    const dash = C * v / 100;
    return '<div class="sc-ring">' +
      '<svg viewBox="0 0 80 80" width="80" height="80">' +
      '<circle cx="40" cy="40" r="' + R + '" fill="none" stroke="#F0EFF7" stroke-width="7"/>' +
      '<circle cx="40" cy="40" r="' + R + '" fill="none" stroke="' + color + '" stroke-width="7" ' +
      'stroke-linecap="round" stroke-dasharray="' + dash + ' ' + C + '" ' +
      'transform="rotate(-90 40 40)"/>' +
      '</svg>' +
      '<div class="sc-ring-t"><b style="color:' + color + '">' + (score === null ? '—' : score) + '</b>' +
      '<small>' + (score === null ? '不足' : '分') + '</small></div></div>';
  }

  /* 单维条形 */
  function dimRow(d) {
    const null_ = d.score === null;
    const color = null_ ? '#C9CCD8' : (d.score >= 75 ? '#29B37A' : d.score >= 60 ? '#4A90E2' : d.score >= 45 ? '#F5A623' : '#E85757');
    return '<div class="sc-dim">' +
      '<div class="sc-dim-h"><span class="sc-dim-n">' + esc(d.name) + '</span>' +
      '<span class="sc-dim-w">权重 ' + Math.round(d.weight * 100) + '%</span>' +
      '<span class="sc-dim-s" style="color:' + color + '">' + (null_ ? '数据不足' : d.score + ' 分') + '</span></div>' +
      '<div class="sc-dim-bar"><i style="width:' + (null_ ? 0 : d.score) + '%;background:' + color + '"></i></div>' +
      '<div class="sc-dim-why">' + esc(null_ ? ('缺：' + (d.missing || '数据')) : d.why) + '</div>' +
      '</div>';
  }

  function cardHtml(c) {
    if (!c) return '<div class="sc-empty">还没有评分结果。可以点「用示例数据试算」先看看效果，' +
      '或让选品助手给你的候选产品打分。</div>';
    const head = '<div class="sc-head">' +
      ring(c.total, c.tone) +
      '<div class="sc-head-r"><div class="sc-name">' + esc(c.name) + '</div>' +
      '<div class="sc-badge ' + esc(c.tone) + '">' + esc(c.grade) + '</div>' +
      '<div class="sc-meta">数据覆盖 ' + c.coverage + '%' +
      (c.complete ? ' · 9 项齐全' : ' · 缺 ' + arr(c.missing).length + ' 项') +
      (c.usable ? '' : ' · <b style="color:#C24450">覆盖不足，不给综合分</b>') + '</div>' +
      '</div></div>';

    const dims = '<div class="sc-dims">' + arr(c.dims).map(dimRow).join('') + '</div>';

    const miss = arr(c.missing).length
      ? '<div class="sc-miss"><b>需要补的数据</b><ul>' +
        arr(c.missing).map(function (m) { return '<li>' + esc(m) + '</li>'; }).join('') + '</ul></div>'
      : '';

    const steps = arr(c.nextSteps).length
      ? '<div class="sc-steps"><b>下一步</b><ul>' +
        arr(c.nextSteps).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>'
      : '';

    return head + dims + miss + steps;
  }

  function body() {
    const c = S.card;
    return '<div class="sc">' +
      '<div class="sc-top"><div class="ap-hint">' +
      '9 个维度各自从真实数据算分，缺数据就标「数据不足」，不会瞎给分。权重可调，改完立即重算。</div>' +
      '<div style="display:flex;gap:7px">' +
      '<button class="btn sm" data-act="sc.sample">用示例试算</button>' +
      '<button class="btn sm" data-act="sc.weights">调权重</button>' +
      '</div></div>' +
      (S.editing ? weightsHtml() : cardHtml(c)) +
      '</div>';
  }

  function weightsHtml() {
    const ws = S.weights || {};
    const names = S.names || {};
    return '<div class="sc-w"><div class="ap-hint" style="margin-bottom:10px">' +
      '调整各维度权重（合计建议 100%）。这会真实影响综合分。</div>' +
      Object.keys(ws).map(function (k) {
        return '<div class="sc-w-row"><span>' + esc(names[k] || k) + '</span>' +
          '<input type="range" min="0" max="40" value="' + Math.round(ws[k] * 100) + '" data-field="scw_' + k + '">' +
          '<b data-wv="' + k + '">' + Math.round(ws[k] * 100) + '%</b></div>';
      }).join('') +
      '<div class="sc-w-sum">当前合计：<b data-field="scwTotal">' + totalPct() + '%</b></div>' +
      '<div class="sc-actions">' +
      '<button class="btn" data-act="sc.weightsReset">恢复默认</button>' +
      '<button class="btn primary" data-act="sc.weightsApply">应用并重算</button>' +
      '</div></div>';
  }

  function totalPct() {
    const ws = S.weights || {};
    return Math.round(Object.keys(ws).reduce(function (a, k) { return a + ws[k]; }, 0) * 100);
  }

  const SAMPLE = {
    name: '便携无线麦克风（日本站）', asin: '示例', site: 'JP',
    monthlySales: 2500, monthlyRevenue: 75000, searchVolume: 40000,
    reviews: 180, topBrandShare: 0.45, margin: 0.42,
    diffPoints: ['双麦降噪', '超长续航', '收纳小巧'], painPoints: ['易断连'],
    moq: 500, leadDays: 20, customizable: true,
    complianceChecked: true, complianceFlags: [], restricted: false,
    fragile: false, battery: true, oversize: false, needsInstall: false,
    firstBatchCost: 30000, seasonal: false
  };

  function bind() {
    w.Views = w.Views || {};
    w.Views.actions = w.Views.actions || {};
    const A = (w.Views.actions.sc = w.Views.actions.sc || {});

    A['open'] = A['sc.open'] = function (ds) {
      S.open = true;
      if (ds && ds.product) S.product = ds.product;
      if (S.product) recalc();
      render();
    };
    A['sc.sample'] = function () {
      S.product = SAMPLE;
      recalc();
      render();
      App.toast('已用示例数据试算');
    };
    A['sc.weights'] = function () {
      if (!S.weights) {
        App.call('selection.score.weights', {}, true).then(function (r) {
          S.weights = (r && r.weights) || {};
          S.names = (r && r.names) || {};
          S.editing = true;
          render();
        });
      } else {
        S.editing = true;
        render();
      }
    };
    A['sc.weightsApply'] = function () {
      /* 从滑块读真实值 */
      const ws = {};
      Object.keys(S.weights || {}).forEach(function (k) {
        const el = document.querySelector('[data-field="scw_' + k + '"]');
        ws[k] = el ? Number(el.value) / 100 : S.weights[k];
      });
      const sum = Object.keys(ws).reduce(function (a, k) { return a + ws[k]; }, 0);
      if (sum <= 0) return App.toast('权重不能全为 0', 'error');
      S.weights = ws;
      S.editing = false;
      recalc();
      render();
      App.toast('权重合计 ' + Math.round(sum * 100) + '%，已重算');
    };
    A['sc.weightsReset'] = function () {
      App.call('selection.score.weights', {}, true).then(function (r) {
        S.weights = (r && r.weights) || {};
        S.names = (r && r.names) || {};
        if (S.product) recalc();
        render();
        App.toast('已恢复默认权重');
      });
    };
    A['sc.weightSlide'] = function () { /* change 事件里更新显示 */ };
  }

  /* 真实重算：调后端规则引擎，本地不做算术 */
  function recalc() {
    if (!S.product) return;
    App.call('selection.score.calc', { product: S.product, weights: S.weights }, true).then(function (r) {
      if (r && r.ok) { S.card = r; render(); }
      else App.toast((r && r.error) || '评分失败', 'error');
    });
  }

  function render() {
    App.modal({
      title: '选品评分卡', cls: 'drawer wide',
      body: body(),
      footer: '<button class="btn" data-act="modal-close">关闭</button>'
    });
  }

  w.SelectionScoreUI = { bind: bind, S: S, SAMPLE: SAMPLE };
})(window);
