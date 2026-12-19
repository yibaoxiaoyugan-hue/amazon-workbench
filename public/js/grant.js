/* 授权中心（独立页面 /grant.html）
 * 只有 AI 管理员可进入：进入时用 auth.me 校验，运营账号或未登录都挡在门外。
 * 所有写操作走 admin.* 接口（服务端 adminOf 二次校验），前端不存任何明文口令。 */
(function (w) {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var S = { token: '', me: null, data: null, q: '', busy: false, toastTimer: null };

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function session() {
    try {
      var raw = w.localStorage.getItem('aiwb.session') || w.sessionStorage.getItem('aiwb.session');
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  async function rpc(action, payload) {
    try {
      var r = await fetch('/api/rpc', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: action, payload: payload || {} })
      });
      return await r.json();
    } catch (e) { return { ok: false, error: '网络异常：' + e.message }; }
  }
  function toast(msg, kind) {
    var el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'g-toast' + (kind ? ' ' + kind : '');
    el.hidden = false;
    clearTimeout(S.toastTimer);
    S.toastTimer = setTimeout(function () { el.hidden = true; }, 2800);
  }
  function gate(title, desc) {
    $('gate').hidden = false;
    $('app').hidden = true;
    if (title) $('gate-title').textContent = title;
    if (desc) $('gate-desc').textContent = desc;
  }
  function copyText(text) {
    if (w.navigator && w.navigator.clipboard && w.navigator.clipboard.writeText) {
      return w.navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); resolve(); } catch (e) { reject(e); }
      document.body.removeChild(ta);
    });
  }
  function itemKey(it) { return it.key || it.id; }

  /* ---------- 校验进入权限 ---------- */
  async function boot() {
    var s = session();
    if (!s || !s.token) { gate('需要管理员登录', '授权中心只有创作者（AI 管理员）可以打开。请先用管理员账号登录。'); return; }
    var r = await rpc('auth.me', { token: s.token });
    if (!r.ok) { gate('登录已过期', '会话已失效，请重新用管理员账号登录后再打开授权中心。'); return; }
    /* 创作者（平台方）与管理员都能开账号：创作者的定位就是平台负责人，
       开号发权限是它的核心职责，没理由把它挡在门外。运营账号仍不可访问。 */
    if (r.user.role !== 'admin' && r.user.role !== 'creator') {
      gate('无权访问授权中心', '这个页面只给平台创作者或管理员使用。运营账号无法打开，也不会显示任何成员信息。');
      return;
    }
    S.token = s.token;
    S.me = r.user;
    $('g-admin').textContent = (r.user.name || '管理员') + (r.user.role === 'creator' ? ' · 平台创作者' : ' · AI 管理员');
    $('app').hidden = false;
    bind();
    await load();
  }

  async function load() {
    var r = await rpc('admin.user.list', { token: S.token });
    if (!r.ok) { toast(r.error || '读取失败', 'error'); return; }
    S.data = r;
    paintStats();
    paintTable();
    paintNote();
  }
  function paintStats() {
    var st = (S.data && S.data.stats) || {};
    var cards = [
      { n: st.total || 0, l: '全部账号' },
      { n: st.active || 0, l: '正常使用' },
      { n: st.ops || 0, l: '运营成员' },
      { n: st.admin || 0, l: '管理员' }
    ];
    $('g-stats').innerHTML = cards.map(function (c) {
      return '<div class="g-stat"><b>' + c.n + '</b><span>' + c.l + '</span></div>';
    }).join('');
  }
  function paintNote() {
    $('g-note').textContent = '共 ' + ((S.data && S.data.users && S.data.users.length) || 0) +
      ' 个账号 · 点「复制凭证」把登录方式发给对方 · 停用或改口令会立即让对方掉线。';
  }
  function permText(u) {
    var p = u.perms || {};
    var n = function (k) { return (p[k] || []).indexOf('*') >= 0 ? '全部' : (p[k] || []).length; };
    return 'Agent ' + n('agents') + ' · Skill ' + n('skills') + ' · 数据 ' + n('data');
  }
  function paintTable() {
    var users = (S.data && S.data.users) || [];
    var q = S.q.toLowerCase();
    var rows = users.filter(function (u) {
      return !q || ((u.name || '') + ' ' + (u.username || '') + ' ' + (u.email || '') + ' ' + (u.phone || '')).toLowerCase().indexOf(q) >= 0;
    });
    if (!rows.length) {
      $('g-table').innerHTML = '<div class="g-empty">' + (users.length ? '没有匹配的成员' : '还没有成员账号，点右上角「新建账号」或「批量导入账号」开始') + '</div>';
      return;
    }
    var head = '<thead><tr><th>成员</th><th>登录方式</th><th>身份</th><th>权限范围</th><th>状态</th><th>最近登录</th><th style="width:250px">操作</th></tr></thead>';
    var body = rows.map(function (u) {
      var methods = [];
      if (u.username) methods.push('用户名 ' + esc(u.username));
      if (u.email) methods.push('邮箱 ' + esc(u.email));
      if (u.phone) methods.push('手机 ' + esc(u.phone));
      var isAdmin = u.role === 'admin';
      var status = u.status === 'disabled'
        ? '<span class="g-badge gray">已停用</span>'
        : (u.sessionAt ? '<span class="g-badge green">使用中</span>' : '<span class="g-badge green">正常</span>');
      var self = S.me && u.id === S.me.id;
      var ops = '<button class="btn sm" data-act="edit" data-id="' + esc(u.id) + '">编辑</button>' +
        '<button class="btn sm" data-act="cred" data-id="' + esc(u.id) + '">复制凭证</button>' +
        (self ? '' : '<button class="btn sm" data-act="toggle" data-id="' + esc(u.id) + '">' + (u.status === 'disabled' ? '启用' : '停用') + '</button>' +
          '<button class="btn sm danger" data-act="del" data-id="' + esc(u.id) + '">删除</button>');
      return '<tr>' +
        '<td><div class="g-user"><span class="g-avatar">' + esc(String(u.name || '?').slice(0, 1)) + '</span><div><b>' + esc(u.name || '—') + '</b><div class="g-hint">' + esc(u.title || (isAdmin ? 'AI 管理员' : '亚马逊运营')) + '</div></div></div></td>' +
        '<td>' + (methods.join('<br>') || '<span class="g-hint">未绑定</span>') + '</td>' +
        '<td><span class="g-badge ' + (isAdmin ? 'purple' : 'blue') + '">' + esc(u.roleName || (isAdmin ? 'AI 管理员' : '亚马逊运营')) + '</span></td>' +
        '<td class="g-hint">' + esc(permText(u)) + '</td>' +
        '<td>' + status + '</td>' +
        '<td class="g-hint">' + (u.sessionAt ? esc(String(u.sessionAt).slice(0, 16).replace('T', ' ')) : '从未登录') + '</td>' +
        '<td><div class="g-ops">' + ops + '</div></td>' +
        '</tr>';
    }).join('');
    $('g-table').innerHTML = '<table class="g-table">' + head + '<tbody>' + body + '</tbody></table>';
  }

  function findUser(id) {
    return ((S.data && S.data.users) || []).find(function (u) { return u.id === id; });
  }
  function permChecks(list, kind, cur) {
    var arr = Array.isArray(cur) ? cur : [];
    var all = arr.indexOf('*') >= 0;
    return '<div class="g-checks">' + list.map(function (it) {
      var key = itemKey(it);
      var on = all || arr.indexOf(key) >= 0;
      return '<label class="g-chk"><input type="checkbox" data-perm="' + kind + '" value="' + esc(key) + '"' + (on ? ' checked' : '') + '><span>' + esc(it.name) + '</span></label>';
    }).join('') + '</div>';
  }
  function openModal(title, body, footer, wide) {
    $('modal-root').innerHTML = '<div class="g-mask" data-mask="1"><div class="g-modal' + (wide ? ' wide' : '') + '">' +
      '<div class="g-modal-h"><b>' + title + '</b><button class="g-modal-x" data-act="close" aria-label="关闭">×</button></div>' +
      '<div class="g-modal-b">' + body + '</div>' +
      '<div class="g-modal-f">' + footer + '</div></div></div>';
  }
  function closeModal() { $('modal-root').innerHTML = ''; }
  function field(name) { var el = document.querySelector('[data-f="' + name + '"]'); return el ? el.value.trim() : ''; }
  function picked(kind) {
    return Array.prototype.slice.call(document.querySelectorAll('[data-perm="' + kind + '"]:checked')).map(function (el) { return el.value; });
  }

  /* ---------- 新建 / 编辑账号 ---------- */
  function userModal(u) {
    var editing = !!u;
    var c = (S.data && S.data.catalog) || { agents: [], skills: [], data: [] };
    var p = (u && u.perms) || {};
    var body =
      '<div class="g-tip">登录方式至少填一项（用户名 / 邮箱 / 手机号）。口令自己设置或由管理员填写，至少 8 位。姓名可留空，自动取登录名。</div>' +
      '<div class="g-grid2">' +
        '<div class="g-field"><label>用户名（登录名，可选）</label><input class="g-input" data-f="username" value="' + esc(u ? (u.username || '') : '') + '" placeholder="字母开头，3-32 位" autocomplete="off"></div>' +
        '<div class="g-field"><label>姓名 / 备注名（可选）</label><input class="g-input" data-f="name" value="' + esc(u ? u.name : '') + '" placeholder="留空自动取登录名"></div>' +
      '</div>' +
      '<div class="g-grid2">' +
        '<div class="g-field"><label>邮箱（登录名）</label><input class="g-input" data-f="email" value="' + esc(u ? u.email : '') + '" placeholder="name@company.com" autocomplete="off"></div>' +
        '<div class="g-field"><label>手机号（登录名）</label><input class="g-input" data-f="phone" value="' + esc(u ? u.phone : '') + '" placeholder="11 位手机号" autocomplete="off"></div>' +
      '</div>' +
      '<div class="g-grid2">' +
        '<div class="g-field"><label>' + (editing ? '重置口令（留空不改）' : '登录口令') + '</label><input class="g-input" type="password" data-f="pwd" placeholder="至少 8 位" autocomplete="new-password"></div>' +
        '<div class="g-field"><label>身份</label><select class="g-input" data-f="role">' +
          ((S.data && S.data.roles) || [{ key: 'ops', name: '亚马逊运营' }, { key: 'admin', name: 'AI 管理员' }]).map(function (r) {
            return '<option value="' + esc(r.key) + '"' + (u && u.role === r.key ? ' selected' : '') + '>' + esc(r.name) + '</option>';
          }).join('') + '</select></div>' +
      '</div>' +
      '<div class="g-field"><label>职务 / 备注</label><input class="g-input" data-f="title" value="' + esc(u ? u.title : '') + '" placeholder="如：亚马逊运营 · 日本站"></div>' +
      '<div class="g-sec">可用 Agent（不勾表示全部可见）</div>' + permChecks(c.agents, 'agents', p.agents) +
      '<div class="g-sec">可用 Skill</div>' + permChecks(c.skills, 'skills', p.skills) +
      '<div class="g-sec">可访问数据</div>' + permChecks(c.data, 'data', p.data) +
      '<div class="g-err" id="g-form-err"></div>';
    openModal(editing ? '编辑成员 · ' + esc(u.name) : '新建成员账号', body,
      '<button class="btn" data-act="close">取消</button><button class="btn primary" data-act="save" data-id="' + esc(editing ? u.id : '') + '">保存</button>', true);
  }

  async function saveUser(id) {
    var errEl = $('g-form-err');
    var user = {
      id: id || undefined, name: field('name'), title: field('title'), role: field('role'),
      username: field('username'), email: field('email'), phone: field('phone'), pwd: field('pwd'),
      perms: { agents: picked('agents'), skills: picked('skills'), data: picked('data') }
    };
    if (errEl) errEl.textContent = '';
    var r = await rpc('admin.user.save', { token: S.token, user: user });
    if (!r.ok) { if (errEl) errEl.textContent = r.error || '保存失败'; return; }
    closeModal();
    await load();
    toast(id ? '已更新成员' : '账号已创建', 'ok');
  }

  /* ---------- 批量导入 ---------- */
  function batchModal() {
    var c = (S.data && S.data.catalog) || { agents: [], skills: [], data: [] };
    var body =
      '<div class="g-tip">每行一个成员，用逗号分隔：<b>用户名, 口令, 姓名(可选)</b>。也可以用邮箱或手机号代替用户名。例：<br><code>zhangsan, Pass@1234, 张三</code><br><code>lisi@company.com, Pass@5678, 李四</code></div>' +
      '<div class="g-field"><textarea class="g-textarea" data-f="bulk" placeholder="zhangsan, Pass@1234, 张三&#10;lisi@company.com, Pass@5678, 李四" spellcheck="false"></textarea></div>' +
      '<div class="g-sec">统一授权（这些新账号共用）</div>' +
      '<div class="g-field"><label>身份</label><select class="g-input" data-f="role"><option value="ops">亚马逊运营</option><option value="admin">AI 管理员</option></select></div>' +
      '<div class="g-sec">可用 Agent</div>' + permChecks(c.agents, 'agents', []) +
      '<div class="g-sec">可用 Skill</div>' + permChecks(c.skills, 'skills', []) +
      '<div class="g-sec">可访问数据</div>' + permChecks(c.data, 'data', []) +
      '<div class="g-err" id="g-form-err"></div>';
    openModal('批量导入账号', body,
      '<button class="btn" data-act="close">取消</button><button class="btn primary" data-act="batch-run">开始创建</button>', true);
  }

  function parseBulk(text) {
    var out = [];
    String(text || '').split(/\r?\n/).forEach(function (line) {
      line = line.trim();
      if (!line || line.charAt(0) === '#') return;
      var parts = line.split(/[,，\t]/).map(function (x) { return x.trim(); }).filter(Boolean);
      if (parts.length < 2) return;
      var account = parts[0], pwd = parts[1], name = parts[2] || '';
      var item = { pwd: pwd, name: name };
      if (account.indexOf('@') > 0) item.email = account;
      else if (/^\+?86?\s*1\d/.test(account) || /^1\d{10}$/.test(account.replace(/\s/g, ''))) item.phone = account;
      else item.username = account;
      out.push(item);
    });
    return out;
  }

  async function runBatch() {
    var users = parseBulk(field('bulk'));
    var errEl = $('g-form-err');
    if (!users.length) { if (errEl) errEl.textContent = '没有解析到有效的账号，请检查每行格式'; return; }
    if (errEl) errEl.textContent = '';
    var template = {
      role: field('role'),
      perms: { agents: picked('agents'), skills: picked('skills'), data: picked('data') }
    };
    var r = await rpc('admin.users.batch', { token: S.token, users: users, template: template });
    if (!r.ok) { if (errEl) errEl.textContent = r.error || '批量创建失败'; return; }
    var lines = r.results.map(function (x) {
      return '<div class="g-result-row ' + (x.ok ? 'ok' : 'no') + '"><b>' + (x.ok ? '✓ 成功' : '✗ 失败') + '</b><span>' + esc(x.account || ('第 ' + (x.index + 1) + ' 行')) + (x.error ? ' · ' + esc(x.error) : '') + '</span></div>';
    }).join('');
    openModal('批量创建结果', '<div class="g-tip">成功 ' + r.created + ' 个，失败 ' + r.failed + ' 个。失败的行可修正后重新导入。</div><div>' + lines + '</div>',
      '<button class="btn primary" data-act="close">知道了</button>', true);
    await load();
  }

  /* ---------- 凭证 / 导出 ---------- */
  function credential(u) {
    var lines = [
      '【亚马逊 AI 工作台】你的账号已开通',
      '登录地址：' + w.location.origin + '/login.html',
      '登录方式：' + (u.username ? '用户名 ' + u.username : (u.email ? '邮箱 ' + u.email : '手机号 ' + u.phone)),
      '初始口令：请联系管理员获取（首次登录后建议自行修改）',
      '身份：' + (u.role === 'admin' ? 'AI 管理员' : '亚马逊运营')
    ];
    return lines.join('\n');
  }
  async function copyCredential(id) {
    var u = findUser(id);
    if (!u) { toast('成员不存在', 'error'); return; }
    try { await copyText(credential(u)); toast('登录说明已复制，发给对方即可', 'ok'); }
    catch (e) { toast('复制失败，请检查浏览器剪贴板权限', 'error'); }
  }
  function exportList() {
    var users = (S.data && S.data.users) || [];
    var head = ['姓名', '用户名', '邮箱', '手机号', '身份', '状态', '权限范围', '最近登录'];
    var lines = [head.join(',')];
    users.forEach(function (u) {
      var cell = function (v) { return '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"'; };
      lines.push([u.name, u.username, u.email, u.phone, u.roleName || u.role, u.status === 'disabled' ? '已停用' : '正常', permText(u), u.sessionAt || ''].map(cell).join(','));
    });
    var blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = '团队成员清单-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('账号清单已导出', 'ok');
  }

  /* ---------- 事件 ---------- */
  function bind() {
    $('g-q').addEventListener('input', function (e) { S.q = e.target.value.trim(); paintTable(); });
    document.addEventListener('click', function (e) {
      var mask = e.target.closest('[data-mask]');
      if (mask && e.target === mask) { closeModal(); return; }
      var btn = e.target.closest('[data-act]');
      if (!btn) return;
      var act = btn.getAttribute('data-act');
      var id = btn.getAttribute('data-id');
      if (S.busy) return;
      if (act === 'close') { closeModal(); return; }
      if (act === 'new') { userModal(null); return; }
      if (act === 'edit') { var u = findUser(id); if (u) userModal(u); return; }
      if (act === 'save') { S.busy = true; btn.disabled = true; awaitWrap(saveUser(id), btn); return; }
      if (act === 'batch') { batchModal(); return; }
      if (act === 'batch-run') { S.busy = true; btn.disabled = true; awaitWrap(runBatch(), btn); return; }
      if (act === 'export') { exportList(); return; }
      if (act === 'cred') { copyCredential(id); return; }
      if (act === 'toggle') { toggleUser(id); return; }
      if (act === 'del') { delUser(id); return; }
    });
  }
  function awaitWrap(promise, btn) {
    Promise.resolve(promise).catch(function (e) { toast(e.message || '操作失败', 'error'); })
      .finally(function () { S.busy = false; if (btn && btn.parentNode) btn.disabled = false; });
  }
  async function toggleUser(id) {
    var u = findUser(id);
    if (!u) return;
    var next = u.status === 'disabled' ? 'active' : 'disabled';
    if (next === 'disabled' && !w.confirm('停用「' + u.name + '」后对方立即无法登录，已登录会话会被踢出。确认停用？')) return;
    var r = await rpc('admin.user.save', { token: S.token, user: { id: u.id, name: u.name, role: u.role, title: u.title,
      username: u.username, email: u.email, phone: u.phone, perms: u.perms, status: next } });
    if (!r.ok) { toast(r.error || '操作失败', 'error'); return; }
    await load(); toast(next === 'disabled' ? '已停用' : '已启用', 'ok');
  }
  async function delUser(id) {
    var u = findUser(id);
    if (!u) return;
    if (!w.confirm('删除「' + u.name + '」后不可恢复，历史记录保留。确认删除？')) return;
    var r = await rpc('admin.user.remove', { token: S.token, id: u.id });
    if (!r.ok) { toast(r.error || '删除失败', 'error'); return; }
    await load(); toast('已删除', 'ok');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
