/* 预警规则中心：配置每条风险的阈值、生效范围、通知渠道
 *
 * 重要：每条规则都要明确标出「能不能真触发」。
 *   生效中（绿）—— 数据源已接通，到阈值会真报警
 *   待接入（灰）—— 缺数据源，开关打开也不会报警
 *   部分可用（橙）—— 依赖人工核对
 * 这样用户不会误以为打开开关就万事大吉。
 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  Views.actions.rules = Views.actions.rules || {};
  const R = Views.actions.rules;

  const S = { data: null, loading: false, expand: '' };

  function esc(v) { return App.esc(v); }
  function arr(x) { return Array.isArray(x) ? x : []; }

  const STATE = {
    active: { label: '生效中', tone: 'green', note: '数据源已接通，达到阈值会生成风险事件' },
    partial: { label: '部分可用', tone: 'orange', note: '依赖人工核对，不会自动判定' },
    waiting: { label: '待接入', tone: 'gray', note: '缺数据源，开关打开也不会触发' },
    off: { label: '已关闭', tone: 'gray', note: '不参与检测' }
  };

  Views['alert-rules'] = function () {
    if (!S.data) {
      return '<div class="page-head"><div><h1 class="page-title">预警规则中心</h1>' +
        '<p class="page-desc">管理库存、广告、Listing、关键词等预警规则</p></div></div>' +
        '<div class="card"><div class="empty">正在读取规则…</div></div>';
    }
    const d = S.data;
    return '<div class="ar">' +
      head(d) + summary(d) + list(d) +
    '</div>';
  };

  function head(d) {
    return '<div class="ar-head"><div><h1 class="ar-title">预警规则中心</h1>' +
      '<p class="ar-sub">规则是模板，可按站点与 ASIN 覆盖；同一异常只生成一条事件</p></div>' +
      '<div class="ar-head-r">' +
        '<button class="tk-ico" data-act="rules.refresh" title="刷新">↻</button>' +
        '<button class="btn sm" data-act="rules.resetAll">全部恢复默认</button>' +
      '</div></div>';
  }

  function summary(d) {
    const s = d.summary || {};
    const c = function (label, v, tone, sub) {
      return '<div class="ar-sum tone-' + tone + '"><b>' + v + '</b><span>' + esc(label) + '</span>' +
        (sub ? '<em>' + esc(sub) + '</em>' : '') + '</div>';
    };
    return '<div class="ar-sums">' +
      c('生效中', s.active || 0, 'green', '会真报警') +
      c('部分可用', s.partial || 0, 'orange', '需人工核对') +
      c('待接入', s.waiting || 0, 'gray', '缺数据源') +
      c('已关闭', s.off || 0, 'gray', '不参与检测') +
    '</div>';
  }

  function list(d) {
    return '<div class="ar-list">' + arr(d.rules).map(function (r) {
      const st = STATE[r.state] || STATE.off;
      const open = S.expand === r.key;
      return '<div class="ar-card' + (open ? ' open' : '') + '">' +
        '<div class="ar-row" data-act="rules.expand" data-key="' + esc(r.key) + '">' +
          '<span class="ar-dot ' + st.tone + '"></span>' +
          '<div class="ar-row-m">' +
            '<div class="ar-row-t"><b>' + esc(r.name) + '</b>' +
              '<span class="ar-lv ' + (r.level === 'P1' ? 'red' : r.level === 'P2' ? 'orange' : 'blue') + '">' + r.level + '</span>' +
              App.badge(st.label, st.tone) +
              (r.customized ? '<i class="ar-mod">已自定义</i>' : '') +
            '</div>' +
            '<div class="ar-row-s">' + esc(r.desc) + '</div>' +
            '<div class="ar-row-meta">' +
              '<span>阈值：' + esc(r.metric) + ' ' + opText(r.op) + ' ' + esc(String(r.threshold)) + esc(r.unit || '') + '</span>' +
              '<span>数据源：' + esc(r.source) + '</span>' +
              (r.sites.length ? '<span>站点：' + esc(r.sites.join('/')) + '</span>' : '<span>站点：全部</span>') +
              (r.asins.length ? '<span>ASIN：' + r.asins.length + ' 个</span>' : '') +
              '<span>命中 ' + r.hitCount + ' 次' + (r.openCount ? '（未关闭 ' + r.openCount + '）' : '') + '</span>' +
            '</div>' +
            (r.state === 'waiting' ? '<div class="ar-why">' + esc(r.why) + '</div>' : '') +
          '</div>' +
          '<label class="ar-switch" onclick="event.stopPropagation()">' +
            '<input type="checkbox" data-act="rules.toggle" data-key="' + esc(r.key) + '"' + (r.enabled ? ' checked' : '') + ' />' +
            '<i></i></label>' +
          '<span class="ar-caret">' + (open ? '︿' : '﹀') + '</span>' +
        '</div>' +
        (open ? editor(r) : '') +
      '</div>';
    }).join('') + '</div>';
  }

  function opText(op) {
    return ({ lt: '低于', gt: '高于', drop: '较历史下降超过', eq: '等于' })[op] || op;
  }

  function editor(r) {
    const o = (S.data || {}).options || {};
    return '<div class="ar-edit">' +
      '<div class="ar-edit-row">' +
        '<label><span>阈值（' + esc(r.metric) + '，单位 ' + esc(r.unit || '无') + '）</span>' +
        '<input class="inp" id="ar-th-' + esc(r.key) + '" type="number" step="any" value="' + esc(String(r.threshold)) + '" /></label>' +
        '<label><span>防重复提醒间隔（小时）</span>' +
        '<input class="inp" id="ar-cd-' + esc(r.key) + '" type="number" min="1" step="1" value="' + esc(String(r.cooldown)) + '" /></label>' +
      '</div>' +
      '<div class="ar-edit-row">' +
        '<label><span>适用站点（不选=全部）</span>' +
        '<div class="ar-checks">' + (arr(o.sites).length ? arr(o.sites).map(function (s) {
          return '<label class="ar-chk"><input type="checkbox" data-site="' + esc(s.key) + '" data-key="' + esc(r.key) + '"' +
            (r.sites.indexOf(s.key) >= 0 ? ' checked' : '') + ' /><span>' + esc(s.name) + '</span></label>';
        }).join('') : '<span class="ar-none">还没有产品站点</span>') + '</div></label>' +
      '</div>' +
      '<div class="ar-edit-row">' +
        '<label><span>指定 ASIN（不填=全部产品）</span>' +
        '<input class="inp" id="ar-as-' + esc(r.key) + '" placeholder="多个用英文逗号分隔，留空表示全部" value="' + esc(r.asins.join(',')) + '" /></label>' +
      '</div>' +
      '<div class="ar-edit-row">' +
        '<label><span>通知渠道</span>' +
        '<div class="ar-checks">' + arr(o.channels).map(function (c) {
          return '<label class="ar-chk"><input type="checkbox" data-ch="' + esc(c.key) + '" data-key="' + esc(r.key) + '"' +
            (r.channels.indexOf(c.key) >= 0 ? ' checked' : '') + ' /><span>' + esc(c.name) + '</span></label>';
        }).join('') + '</div></label>' +
      '</div>' +
      (r.available === true ? '' : '<div class="ar-edit-note">' +
        (r.available === null ? '这条规则依赖手工核对或导入报表，暂时只能提示、不能自动判定。'
          : '数据源未接入，即使保存了阈值也不会触发。先到「数据中心」接入对应报表。') + '</div>') +
      '<div class="ar-edit-foot">' +
        '<button class="btn xs ghost" data-act="rules.reset" data-key="' + esc(r.key) + '">恢复默认阈值</button>' +
        '<button class="btn xs primary" data-act="rules.save" data-key="' + esc(r.key) + '">保存</button>' +
      '</div>' +
    '</div>';
  }

  /* ---------------- 加载 ---------------- */
  function load() {
    if (S.loading) return;
    S.loading = true;
    App.call('alertRules.view', {}).then(function (r) {
      S.loading = false;
      if (r && r.ok) { S.data = r; App.renderIf('alert-rules'); }
      else App.toast((r && r.error) || '加载失败', 'error');
    }).catch(function (e) {
      S.loading = false;
      App.toast('加载失败：' + e.message, 'error');
    });
  }
  function reload() { S.data = null; App.render(); load(); }

  Views.bind['alert-rules'] = function () { if (!S.data) load(); };

  /* ---------------- 交互 ---------------- */
  R['rules.refresh'] = function () { reload(); };
  R['rules.expand'] = function (ds) { S.expand = S.expand === ds.key ? '' : ds.key; App.render(); };

  R['rules.toggle'] = async function (el) {
    const key = el.getAttribute('data-key');
    const on = el.checked;
    const r = await App.call('alertRules.save', { key: key, enabled: on });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    /* 打开一条缺数据的规则时，要明确告诉用户它暂时不会报警 */
    const rule = arr((S.data || {}).rules).filter(function (x) { return x.key === key; })[0];
    if (on && rule && rule.available === false) {
      App.toast('已开启，但该规则缺数据源，暂不会实际报警', 'error');
    } else {
      App.toast(on ? '已开启' : '已关闭', 'ok');
    }
    reload();
  };

  R['rules.save'] = async function (ds) {
    const key = ds.key;
    const th = document.getElementById('ar-th-' + key);
    const cd = document.getElementById('ar-cd-' + key);
    const as = document.getElementById('ar-as-' + key);
    const sites = Array.prototype.slice.call(document.querySelectorAll('[data-site][data-key="' + key + '"]'))
      .filter(function (i) { return i.checked; }).map(function (i) { return i.getAttribute('data-site'); });
    const chans = Array.prototype.slice.call(document.querySelectorAll('[data-ch][data-key="' + key + '"]'))
      .filter(function (i) { return i.checked; }).map(function (i) { return i.getAttribute('data-ch'); });
    const asins = String(as ? as.value : '').split(/[,，\s]+/).map(function (x) { return x.trim(); }).filter(Boolean);

    if (!chans.length) return App.toast('至少要选一个通知渠道', 'error');

    const r = await App.call('alertRules.save', {
      key: key, threshold: th ? Number(th.value) : undefined,
      cooldown: cd ? Number(cd.value) : undefined,
      sites: sites, asins: asins, channels: chans
    });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.toast('规则已保存', 'ok');
    reload();
  };

  R['rules.reset'] = async function (ds) {
    const r = await App.call('alertRules.reset', { key: ds.key });
    if (!r || !r.ok) return App.toast((r && r.error) || '操作失败', 'error');
    App.toast('已恢复默认阈值', 'ok'); reload();
  };

  R['rules.resetAll'] = async function () {
    App.modal({
      title: '全部恢复默认',
      body: '<div class="tk-form"><div class="tk-form-note">所有规则的阈值、站点、ASIN、通知渠道都会回到出厂默认值。已生成的风险事件不受影响。</div></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="rules.resetAllOk">确认恢复</button>'
    });
  };
  R['rules.resetAllOk'] = async function () {
    const r = await App.call('alertRules.resetAll', {});
    if (!r || !r.ok) return App.toast((r && r.error) || '操作失败', 'error');
    App.closeModal(); App.toast('已全部恢复默认', 'ok'); reload();
  };

  if (w.AgentPanel) {
    w.AgentPanel.bindActions(R);
    w.AgentPanel.context('alert-rules', function () {
      const d = S.data || {};
      return {
        页面: '预警规则中心',
        汇总: d.summary || {},
        规则: arr(d.rules).map(function (r) {
          return {
            名称: r.name, 等级: r.level, 开关: r.enabled, 状态: (STATE[r.state] || {}).label,
            阈值: r.metric + ' ' + opText(r.op) + ' ' + r.threshold + (r.unit || ''),
            数据源: r.source, 缺什么: r.why, 命中次数: r.hitCount
          };
        })
      };
    });
    w.AgentPanel.meta('alert-rules', { view: 'alert-rules', name: '预警配置 Agent', role: '风险规则设计建议', avatar: '⚠' });
  }

  w.RulesPage = { S: S, reload: reload };
})(window);
