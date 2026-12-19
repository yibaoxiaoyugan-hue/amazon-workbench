/* 登录守卫：在页面渲染前同步判断有没有会话，没有就直接去登录页
 * 必须放在 head 里同步执行，避免未登录时先闪一下工作台再跳走。 */
(function (w) {
  'use strict';
  var raw = null;
  try {
    raw = w.localStorage.getItem('aiwb.session') || w.sessionStorage.getItem('aiwb.session');
  } catch (e) { raw = null; }
  var ok = false;
  if (raw) {
    try {
      var s = JSON.parse(raw);
      /* 本地粗过滤：超过 30 天直接视为过期（服务端 auth.me 仍会再校验一次 exp） */
      var TTL = 30 * 24 * 60 * 60 * 1000;
      var at = s && s.at ? new Date(s.at).getTime() : 0;
      ok = !!(s && s.token && at && Date.now() - at < TTL);
    } catch (e) { ok = false; }
  }
  if (ok) return;
  var q = w.location.search || '';
  try { document.documentElement.style.visibility = 'hidden'; } catch (e) { /* 忽略 */ }
  w.location.replace('/login.html' + q);
})(window);
