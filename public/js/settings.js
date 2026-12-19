/* 系统设置：真实读写 config.* 接口（到手价规则、数据窗口、连接状态） */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  Views.actions.settings = Views.actions.settings || {};
  const S = Views.actions.settings;

  function esc(x) { return App.esc(x); }

  Views.settings = function () {
    const st = App.state;
    if (!st) return '<div class="page-head"><div><h1 class="page-title">系统设置</h1></div></div><div class="card"><div class="empty">正在读取配置…</div></div>';
    const cfg = st.config || {};
    const set = st.settings || {};
    const rule = set.toHandRule || {};
    return '<div class="page-head"><div><h1 class="page-title">系统设置</h1>' +
      '<p class="page-desc">到手价计算口径、数据窗口与连接状态。保存后立即生效，不需要重启。</p></div></div>' +
      '<section class="home-card"><div class="home-sec-head"><div class="home-sec-title"><b>到手价规则</b><small>巡检判定偏差时使用的比较口径</small></div></div>' +
      '<div class="form-row"><label class="check-line"><input type="checkbox" id="setStackable" ' + (rule.memberCouponStackable ? 'checked' : '') + ' /> 会员价与 Coupon 可叠加</label>' +
      '<div class="hint">' + esc(rule.note || '') + '</div></div>' +
      '<div class="form-row"><label class="check-line"><input type="checkbox" id="setVerified" ' + (rule.verified ? 'checked' : '') + ' /> 我已人工确认真实促销可叠加</label>' +
      '<div class="hint">未勾选时到手价按「当前价 → 会员价 / 活动价取更低」计算，不叠加 Coupon。</div></div>' +
      '<div class="form-row"><label>数据窗口（天）</label><input class="input" type="number" id="setDays" value="' + esc(set.dateRangeDays || 7) + '" /></div>' +
      '<button class="btn primary sm" data-act="settings.save">保存设置</button></section>' +
      '<section class="home-card"><div class="home-sec-head"><div class="home-sec-title"><b>连接与凭据</b><small>敏感信息只展示掩码</small></div></div>' +
      '<dl class="kv"><dt>西柚 MCP</dt><dd>' + (cfg.mcpConfigured ? App.badge('已配置', 'green') : App.badge('未配置', 'orange')) +
      ' <span class="hint">' + esc(cfg.mcpTokenMasked || '—') + '</span></dd>' +
      '<dt>MCP Endpoint</dt><dd class="hint">' + esc(cfg.mcpEndpoint || '—') + '</dd>' +
      '<dt>DeepSeek</dt><dd>' + (cfg.deepseekConfigured ? App.badge('已配置', 'green') : App.badge('未配置', 'orange')) +
      ' <span class="hint">' + esc(cfg.deepseekModel || '—') + ' · ' + esc(cfg.deepseekKeyMasked || '—') + '</span></dd>' +
      '<dt>服务端时间</dt><dd>' + App.date(cfg.serverTime) + '</dd></dl>' +
      '<button class="btn sm" data-act="nav-view" data-view="modelconfig">前往模型连接器配置 ›</button></section>';
  };

  S['settings.save'] = async function () {
    const days = document.getElementById('setDays');
    const stack = document.getElementById('setStackable');
    const verified = document.getElementById('setVerified');
    const r = await App.call('config.save', {
      toHandRule: { memberCouponStackable: !!(stack && stack.checked), verified: !!(verified && verified.checked) },
      dateRangeDays: Number(days ? days.value : 7) || 7
    });
    if (!r.ok) return App.toast(r.error || '保存失败', 'error');
    await App.refresh(); App.render(); App.toast('设置已保存', 'ok');
  };

  w.Views.settings = Views.settings;
})(window);
