/* 按需加载守卫（AUD-003 / AUD-004 修复）
 *
 * 问题背景：
 *   App.render() 结束会调用 Views.bind[view]()。若 bind 里无条件发请求，
 *   请求回来又 App.renderIf() → 再次 bind → 再次请求，形成"页面静止却持续请求"的死循环。
 *
 * 本模块提供三件事：
 *   1) once(key, fn)       —— 同一份数据只加载一次（幂等）
 *   2) dedupe(key, fn)     —— 同一个 key 正在加载时不重复发起（并发去重）
 *   3) cancelAll(scope)    —— 离开页面时取消未完成加载，且回调不再生效
 *
 * 注意：这里不伪造数据，只是控制"什么时候该去拿"。
 */
(function (w) {
  'use strict';

  const inflight = {};      /* key -> Promise */
  const loaded = {};        /* key -> true（已成功加载过） */
  const gens = {};          /* scope -> generation，用于离开页面后作废回调 */

  function genOf(scope) {
    gens[scope] = gens[scope] || 0;
    return gens[scope];
  }

  /* 只在从未加载过时执行；返回 Promise */
  function once(key, fn) {
    if (loaded[key]) return Promise.resolve({ skipped: true });
    return dedupe(key, fn, true);
  }

  /* 并发去重：同一 key 正在跑就复用同一个 Promise */
  function dedupe(key, fn, markLoaded) {
    if (inflight[key]) return inflight[key];
    const p = Promise.resolve().then(fn).then(function (r) {
      if (markLoaded) loaded[key] = true;
      delete inflight[key];
      return r;
    }).catch(function (e) {
      delete inflight[key];
      throw e;
    });
    inflight[key] = p;
    return p;
  }

  /* 强制重载（用户点了刷新/改了筛选时用） */
  function force(key, fn) {
    delete loaded[key];
    return dedupe(key, fn, true);
  }

  function isLoaded(key) { return !!loaded[key]; }
  function isLoading(key) { return !!inflight[key]; }

  /* 作废某个 scope 的所有未完成回调（离开页面时调用） */
  function cancelAll(scope) {
    gens[scope] = genOf(scope) + 1;
    Object.keys(inflight).forEach(function (k) {
      if (k.indexOf(scope + ':') === 0) delete inflight[k];
    });
  }

  /* 生成一个「是否仍然有效」的检查函数：回调用它判断自己是否该被丢弃 */
  function token(scope) {
    const g = genOf(scope);
    return function stillValid() { return gens[scope] === g; };
  }

  /* 进入页面时重置该 scope 的加载记录（允许重新加载一次） */
  function resetScope(scope) {
    Object.keys(loaded).forEach(function (k) {
      if (k.indexOf(scope + ':') === 0) delete loaded[k];
    });
  }

  w.LoadGuard = {
    once: once, dedupe: dedupe, force: force,
    isLoaded: isLoaded, isLoading: isLoading,
    cancelAll: cancelAll, token: token, resetScope: resetScope,
    _state: { inflight: inflight, loaded: loaded }
  };
})(window);
