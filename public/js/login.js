/* 登录页：邮箱 / 用户名 / 手机号 + 口令；可自助注册；首次部署时创建第一个管理账号
 * 登录成功后按服务端返回的 home 直接进入对应工作台，页面上不展示任何角色标签。 */
(function (w) {
  'use strict';
  const $ = function (id) { return document.getElementById(id); };
  const S = { method: 'email', mode: 'login', needInit: false, busy: false, me: null };

  async function rpc(action, payload) {
    const r = await fetch('/api/rpc', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: action, payload: payload || {} })
    });
    return r.json();
  }

  function err(msg) {
    const el = $('lg-err');
    if (!el) return;
    if (!msg) { el.hidden = true; el.textContent = ''; return; }
    el.hidden = false; el.textContent = msg;
  }

  function setBusy(on, label) {
    S.busy = on;
    const b = $('lg-submit');
    if (!b) return;
    b.disabled = on;
    b.textContent = on ? (label || '处理中…') : submitLabel();
  }
  function submitLabel() {
    if (S.needInit) return '创建并进入';
    return S.mode === 'register' ? '注册并进入' : '登录';
  }

  function switchMethod(m) {
    S.method = (m === 'username' || m === 'phone') ? m : 'email';
    Array.prototype.forEach.call(document.querySelectorAll('.lg-seg-btn'), function (b) {
      b.classList.toggle('active', b.dataset.method === S.method);
    });
    $('lg-field-email').hidden = S.method !== 'email';
    $('lg-field-username').hidden = S.method !== 'username';
    $('lg-field-phone').hidden = S.method !== 'phone';
    const input = S.method === 'phone' ? $('lg-phone') : (S.method === 'username' ? $('lg-username') : $('lg-account'));
    if (input) input.focus();
    err('');
  }

  /* 三种登录方式共用一个账号输入框的取值逻辑 */
  function accountPayload() {
    if (S.method === 'phone') return { phone: $('lg-phone').value.trim() };
    if (S.method === 'username') return { username: $('lg-username').value.trim() };
    return { email: $('lg-account').value.trim() };
  }
  function accountLabel() {
    return S.method === 'phone' ? '手机号' : (S.method === 'username' ? '用户名' : '邮箱');
  }
  function accountMissing() {
    return S.method === 'phone' ? '请输入 11 位手机号'
      : (S.method === 'username' ? '请输入用户名' : '请输入邮箱');
  }

  function paintMode() {
    const reg = S.mode === 'register';
    const init = S.needInit;
    $('lg-title').textContent = init ? '首次部署 · 创建管理账号' : (reg ? '注册运营账号' : '登录工作台');
    $('lg-desc').textContent = init ? '创建一个管理员账号，之后可自助注册或由管理员分配'
      : (reg ? '自己设置口令，注册后进入亚马逊 AI 智能工作台' : '用邮箱 / 用户名 / 手机号登录');
    $('lg-seg').hidden = init;
    $('lg-field-pwd2').hidden = !reg;
    $('lg-pwd-label').textContent = reg ? '设置口令' : '登录口令';
    $('lg-pwd').setAttribute('autocomplete', reg ? 'new-password' : 'current-password');
    $('lg-pwd').placeholder = reg ? '至少 8 位' : '输入登录口令';
    $('lg-submit').textContent = submitLabel();
    const sw = $('lg-switch');
    if (sw) sw.hidden = init;
    const txt = $('lg-switch-text');
    const toggle = $('lg-toggle');
    if (txt) txt.textContent = reg ? '已有账号？' : '没有账号？';
    if (toggle) toggle.textContent = reg ? '直接登录' : '注册账号';
    $('lg-note').textContent = init
      ? '先用邮箱或用户名创建第一个 AI 管理员；运营账号随后自助注册或在「用户权限」里添加。'
      : (reg ? '注册账号默认为「亚马逊运营」身份，进入亚马逊 AI 智能工作台；管理权限由管理员在后台分配。'
        : '没有账号可点「注册账号」自助开通；忘记口令请让管理员重置。');
  }

  function initMode() {
    S.needInit = true;
    S.mode = 'login';
    paintMode();
    switchMethod('email');
  }
  function loginMode(note) {
    S.needInit = false;
    paintMode();
    if (note) $('lg-note').textContent = note;
    switchMethod(S.method);
  }
  function setRegister(on) {
    S.mode = on ? 'register' : 'login';
    err('');
    paintMode();
    switchMethod(S.method);
  }

  function saveSession(r) {
    const data = JSON.stringify({ token: r.token, user: r.user, at: new Date().toISOString() });
    try {
      if ($('lg-remember') && !$('lg-remember').checked) w.sessionStorage.setItem('aiwb.session', data);
      else w.localStorage.setItem('aiwb.session', data);
      /* 使用人姓名同步到日志标识，AI 工作日志里显示真实姓名 */
      if (r.user && r.user.name) w.localStorage.setItem('aiwb.actor', r.user.name);
    } catch (e) { /* 隐私模式下写不进去也不阻塞登录 */ }
  }

  function go(home) {
    const q = w.location.search || '';
    const h = home || '#home';
    w.location.replace('/' + q + h);
  }

  async function submit(e) {
    if (e) e.preventDefault();
    if (S.busy) return;
    err('');
    const pwd = $('lg-pwd').value;

    if (S.needInit) {
      const cred = accountPayload();
      if (!cred.email && !cred.username && !cred.phone) return err('邮箱、用户名、手机号至少填一个');
      if (pwd.length < 8) return err('口令至少 8 位');
      setBusy(true, '创建中…');
      const r = await rpc('auth.init', Object.assign({}, cred, { pwd: pwd }))
        .catch(function (x) { return { ok: false, error: '网络异常：' + x.message }; });
      setBusy(false);
      if (!r.ok) return err(r.error || '创建失败');
      saveSession(r);
      return go(r.home);
    }

    if (!pwd) return err('请输入口令');

    if (S.mode === 'register') {
      const cred = accountPayload();
      if (!cred.email && !cred.username && !cred.phone) return err(accountLabel() + '不能为空');
      if (pwd.length < 8) return err('口令至少 8 位');
      if ($('lg-pwd2').value !== pwd) return err('两次输入的口令不一致');
      setBusy(true, '注册中…');
      const r = await rpc('auth.register', Object.assign({}, cred, { pwd: pwd }))
        .catch(function (x) { return { ok: false, error: '网络异常：' + x.message }; });
      setBusy(false);
      if (!r.ok) return err(r.error || '注册失败');
      saveSession(r);
      return go(r.home);
    }

    const cred = accountPayload();
    if (!cred.email && !cred.username && !cred.phone) return err(accountMissing());
    setBusy(true, '登录中…');
    const r = await rpc('auth.login', Object.assign({}, cred, { pwd: pwd }))
      .catch(function (x) { return { ok: false, error: '网络异常：' + x.message }; });
    setBusy(false);
    if (!r.ok) return err(r.error || '登录失败');
    saveSession(r);
    go(r.home);
  }

  function boot() {
    Array.prototype.forEach.call(document.querySelectorAll('.lg-seg-btn'), function (b) {
      b.addEventListener('click', function () { switchMethod(b.dataset.method); });
    });
    $('lg-form').addEventListener('submit', submit);
    $('lg-eye').addEventListener('click', function () {
      const i = $('lg-pwd');
      const show = i.type === 'password';
      i.type = show ? 'text' : 'password';
      this.textContent = show ? '隐藏' : '显示';
    });
    $('lg-toggle').addEventListener('click', function () { setRegister(S.mode !== 'register'); });

    /* 一键进入演示：免口令，仅演示账号可用（接口层也做了限制）。
       流程：先看演示账号是否存在（auth.demo.status）→ 不存在就先初始化（auth.demo.init，
       会建演示账号并灌演示数据）→ 再进（auth.demo.enter）。
       以前直接调了不存在的 call()，抛错后被 catch 兜成「网络异常」，看着像网络问题，其实是前端 bug。 */
    const demoBtn = $('lg-demo');
    function restoreDemoBtn(old) {
      demoBtn.disabled = false;
      demoBtn.innerHTML = old;
    }
    async function enterDemo() {
      if (demoBtn.disabled) return;
      const old = demoBtn.innerHTML;
      demoBtn.disabled = true;
      demoBtn.innerHTML = '<span class="lg-demo-t"><b>正在进入演示…</b></span>';
      err('');
      try {
        const st2 = await rpc('auth.demo.status', {});
        if (!st2 || !st2.ok) { err((st2 && st2.error) || '演示账号状态读取失败'); return restoreDemoBtn(old); }
        /* 演示账号不存在，或数据还是旧版（非 OKKER）→ 都先初始化/重灌 */
        if (!st2.exists || st2.needsSeed) {
          const ini = await rpc('auth.demo.init', {});
          if (!ini || !ini.ok) { err((ini && ini.error) || '演示数据初始化失败'); return restoreDemoBtn(old); }
        }
        const r = await rpc('auth.demo.enter', {});
        if (!r || !r.ok) { err((r && r.error) || '演示账号暂不可用'); return restoreDemoBtn(old); }
        saveSession(r);
        go('#home');
      } catch (e) {
        err('演示入口请求失败：' + ((e && e.message) || '未知错误'));
        restoreDemoBtn(old);
      }
    }
    if (demoBtn) demoBtn.addEventListener('click', enterDemo);
    /* 支持 ?demo=1 直接进入，方便发一条链接给别人 */
    try {
      if (new URLSearchParams(location.search).get('demo') === '1') enterDemo();
    } catch (e) { /* 忽略 */ }
    $('lg-help').addEventListener('click', function () {
      err('');
      if (S.needInit) return err('先创建第一个管理员账号即可');
      if (S.mode === 'register') return err('注册时自己设置口令即可');
      err('口令由企业 AI 管理员在「用户权限」里重置；没有账号可点「注册账号」自助开通。');
    });

    rpc('auth.bootstrap').then(function (r) {
      if (!r || !r.ok) return err('服务暂时不可用，请稍后刷新重试');
      if (r.needInit) initMode();
      else loginMode(r.note);
    }).catch(function () {
      err('无法连接服务，请确认工作台已启动');
      loginMode();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
