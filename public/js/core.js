/* 前端核心：状态、RPC、格式化、通用组件 */
(function (w) {
  'use strict';
  const App = {
    state: null, view: 'home', navCollapsed: false,
    ui: { tab: 'all', search: '', sort: null, dir: 'asc', page: 1, pageSize: 20,
      site: '', group: '', monitor: '', anomaly: '', promo: '', selected: [], columns: null },
    draft: {}
  };

  App.esc = function (v) {
    return String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; });
  };
  App.num = function (v, d) {
    if (v === null || v === undefined || v === '' || isNaN(Number(v))) return '—';
    return d === undefined ? String(Math.round(Number(v) * 100) / 100) : Number(v).toFixed(d);
  };
  App.money = function (v, cur) {
    if (v === null || v === undefined || v === '') return '—';
    const s = (cur === 'JPY') ? '¥' : '$';
    return s + Number(v).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
  };
  /* 时间统一按本地时区展示：后端存 UTC（ISO），页面上显示北京时间才有意义
     —— 「最近更新」这类字段必须让人一眼看出是刚刚刷新过 */
  App.date = function (iso) {
    if (!iso) return '—';
    const raw = String(iso);
    const m = /^(\d{4})-(\d{2})-(\d{2})[T ]?(\d{2})?:?(\d{2})?/.exec(raw);
    if (!m) return raw.slice(0, 16);
    if (!m[4] && !m[5]) return m[1] + '-' + m[2] + '-' + m[3];
    const d = new Date(raw);
    if (isNaN(d.getTime())) return m[1] + '-' + m[2] + '-' + m[3] + ' ' + (m[4] || '00') + ':' + (m[5] || '00');
    const p = function (n) { return n < 10 ? '0' + n : String(n); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  };

  // 各站点的亚马逊商品详情原始链接（作为兜底；优先使用西柚 MCP 返回的 amazonUrl）
  App.SITE_HOSTS = {
    US: 'www.amazon.com', CA: 'www.amazon.ca', MX: 'www.amazon.com.mx', BR: 'www.amazon.com.br',
    UK: 'www.amazon.co.uk', DE: 'www.amazon.de', FR: 'www.amazon.fr', IT: 'www.amazon.it', ES: 'www.amazon.es',
    JP: 'www.amazon.co.jp', AU: 'www.amazon.com.au', AE: 'www.amazon.ae', SA: 'www.amazon.sa'
  };
  App.asinUrl = function (asin, site, realUrl) {
    if (realUrl && /^https?:\/\//i.test(realUrl)) return realUrl;
    const host = App.SITE_HOSTS[site] || 'www.amazon.com';
    return 'https://' + host + '/dp/' + encodeURIComponent(asin || '');
  };
  App.asinLink = function (asin, site, realUrl, text) {
    const url = App.asinUrl(asin, site, realUrl);
    return '<a class="asin-link" href="' + App.esc(url) + '" target="_blank" rel="noopener noreferrer" ' +
      'title="打开亚马逊原始链接" onclick="event.stopPropagation()">' + App.esc(text || asin) + ' ↗</a>';
  };
  // 只拿到 ASIN 时，自动从监控商品推断站点，并优先使用已采集到的真实 amazonUrl
  App.productForAsin = function (asin) {
    return ((App.state && App.state.products) || []).find(function (p) { return p.asin === asin; });
  };
  App.asinLinkByAsin = function (asin, site, text) {
    if (!asin) return '—';
    const p = App.productForAsin(asin);
    const s = site || (p && p.site);
    let real = null;
    if (p) {
      const snaps = (App.state && App.state.snapshots || []).filter(function (x) {
        return x.asin === asin && (!s || x.site === s);
      });
      const hit = snaps.find(function (x) { return x.fields && x.fields.url && x.fields.url.value; });
      if (hit) real = hit.fields.url.value;
    }
    return App.asinLink(asin, s, real, text || asin);
  };
  App.asinLinkList = function (asins, site) {
    const arr = Array.isArray(asins) ? asins : String(asins || '').split(/[,，、\s]+/).filter(Boolean);
    return arr.length ? arr.map(function (a) { return App.asinLinkByAsin(a, site); }).join('、') : '—';
  };

  /* 使用人标识：只存在本浏览器，用于 AI 工作日志区分「谁在用」，不代表登录身份 */
  App.actor = function () {
    try { return String(w.localStorage.getItem('aiwb.actor') || '').trim(); }
    catch (e) { return ''; }
  };
  App.setActor = function (name) {
    try { w.localStorage.setItem('aiwb.actor', String(name || '').trim().slice(0, 20)); } catch (e) { /* 忽略 */ }
  };
  App.actorName = function () { return App.actor() || '工作台管理员'; };

  /* 登录会话：token 存在本地，随每次 RPC 带上；角色只影响进入哪个工作台，不展示在页面上 */
  App.session = function () {
    try {
      const raw = w.localStorage.getItem('aiwb.session') || w.sessionStorage.getItem('aiwb.session');
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  };
  App.token = function () { const s = App.session(); return (s && s.token) || ''; };
  App.user = null;
  App.scope = 'ops';
  /* 当前看到的是哪一套界面：管理工作台 admin / 运营工作台 ops。
     只有管理账号能在两者之间切换。 */
  App.surface = 'ops';
  App.allowedViews = null;
  App.clearSession = function () {
    try { w.localStorage.removeItem('aiwb.session'); } catch (e) { /* 忽略 */ }
    try { w.sessionStorage.removeItem('aiwb.session'); } catch (e) { /* 忽略 */ }
  };
  App.setSession = function (r) {
    const data = JSON.stringify({ token: r.token, user: r.user, at: new Date().toISOString() });
    try { w.localStorage.setItem('aiwb.session', data); } catch (e) { /* 忽略 */ }
    App.user = r.user || null;
    App.allowedViews = (r.user && r.user.views) || null;
    App.scope = (r.user && r.user.role === 'admin') ? 'admin' : 'ops';
  };

  /* 数据范围：用户权限里勾选了哪些数据资产就只看得到哪些；没勾表示不限 */
  App.canData = function (key) {
    const p = App.user && App.user.perms;
    if (!p) return true;
    const d = Array.isArray(p.data) ? p.data : [];
    if (!d.length || d.indexOf('*') >= 0) return true;
    return d.indexOf(key) >= 0;
  };

  App.call = async function (action, payload) {
    try {
      const data = Object.assign({}, payload || {});
      if (!data.actor) data.actor = App.actor();
      if (!data.token) { const tk = App.token(); if (tk) data.token = tk; }
      const r = await fetch('/api/rpc', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, payload: data }) });
      const j = await r.json();
      if (!j.ok) App.toast(j.error || '操作失败', 'error');
      return j;
    } catch (e) {
      /* fetch 在「请求根本没送到服务器」时抛 Failed to fetch。给中文可操作提示，别丢一句英文给用户。 */
      const raw = String(e && e.message || e || '');
      const msg = /Failed to fetch|NetworkError|Load failed/i.test(raw)
        ? '连接不到服务器（可能是网络断了、服务正在重启，或这次提交的数据太大）。请检查网络后重试；若持续出现，刷新页面再试。'
        : ('网络错误：' + raw);
      App.toast(msg, 'error');
      return { ok: false, error: msg };
    }
  };
  App.refresh = async function () {
    const r = await App.call('state', {}, true);
    if (r.ok) App.state = r.state;
    return r;
  };
  /* 解析 hash 查询串（如 #promo?p=xxx&t=plan），供各页面在 boot 时取用 */
  App.hashQuery = function () {
    try {
      const q = (location.hash.split('?')[1] || location.search.replace(/^\?/, ''));
      return new URLSearchParams(q);
    } catch (e) { return new URLSearchParams(''); }
  };

  App.render = function () {
    const root = document.getElementById('view-root');
    if (!root) return;
    /* AUD-003/004：切换页面时作废旧页面的未完成加载，避免"快速切页后旧数据回填"与请求残留 */
    if (w.LoadGuard) {
      if (App._lastRenderedView && App._lastRenderedView !== App.view) {
        w.LoadGuard.cancelAll(App._lastRenderedView);
      }
      App._lastRenderedView = App.view;
    }
    const fn = w.Views && w.Views[App.view];
    try { root.innerHTML = fn ? fn() : '<div class="empty">模块建设中</div>'; }
    catch (e) { root.innerHTML = '<div class="notice">渲染失败：' + App.esc(e.message) + '</div>'; }
    /* 某些页面要锁定视口（整页不滚、内部各区独立滚动），如 Agent 办公室 */
    const shell = document.querySelector('.app-shell');
    if (shell && shell.classList) {
      if (w.Views.LOCK_VIEWS && w.Views.LOCK_VIEWS[App.view]) shell.classList.add('ow-lock');
      else shell.classList.remove('ow-lock');
      /* 平台管理中心是创作者独立后台：占满整屏，不套客户工作台的外壳 */
      if (App.view === 'admin-roi') shell.classList.add('pc-full');
      else shell.classList.remove('pc-full');
    }
    if (w.Views && w.Views.bind && w.Views.bind[App.view]) w.Views.bind[App.view]();
  };
  /* 异步回调专用：仅当仍停留在发起请求的视图时才重绘，避免快速切页时旧数据覆盖当前页 */
  App.renderIf = function (view) {
    if (!view) return;
    /* App.embed：页面被嵌入数据中心时，异步数据回来了也要重绘宿主页面 */
    if (App.view === view || ((App.view === 'data' || App.view === 'team') && App.embed === view)) App.render();
  };
  App.modal = function (cfg) {
    const root = document.getElementById('modal-root');
    if (!root) return;
    root.innerHTML = '<div class="modal-mask" data-act="modal-mask"><div class="modal ' + (cfg.cls || '') + '">' +
      '<div class="modal-head"><span>' + App.esc(cfg.title || '详情') + '</span><button class="close-x" data-act="modal-close">✕</button></div>' +
      '<div class="modal-body">' + (cfg.body || '') + '</div>' +
      '<div class="modal-foot">' + (cfg.footer || '<button class="btn" data-act="modal-close">关闭</button>') + '</div></div></div>';
  };
  App.closeModal = function () { const r = document.getElementById('modal-root'); if (r) r.innerHTML = ''; };
  let tid = 0;
  App.toast = function (msg, level) {
    const root = document.getElementById('toast-root'); if (!root) return;
    const id = ++tid;
    root.insertAdjacentHTML('beforeend', '<div class="toast ' + (level || '') + '" id="t' + id + '">' + App.esc(msg) + '</div>');
    setTimeout(function () { const n = document.getElementById('t' + id); if (n) n.remove(); }, 3200);
  };
  App.badge = function (text, tone) { return '<span class="chip ' + (tone || '') + '">' + App.esc(text) + '</span>'; };

  w.App = App;
  w.Views = w.Views || {};
  w.Views.bind = w.Views.bind || {};
})(window);
