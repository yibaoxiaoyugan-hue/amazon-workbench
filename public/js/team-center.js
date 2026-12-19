/* 团队与权限：成员管理 + 角色权限 + ASIN 责任分配 + 授权中心入口
 * 授权（开账号 / 发权限）在独立的授权中心 /grant.html 完成，这里只做团队配置总览。
 * ASIN 责任分配复用已实现的 asin-owners 视图（同一份数据，不重复建设）。 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  Views.actions.team = Views.actions.team || {};
  const T = Views.actions.team;
  const S = { tab: 'asins', users: null };

  function esc(x) { return App.esc(x); }
  function arr(x) { return Array.isArray(x) ? x : []; }

  Views.team = function () {
    const tabs = [['asins', 'ASIN 责任分配'], ['members', '成员与角色'], ['perms', '数据与知识权限']];
    /* 内嵌页异步刷新靠 App.embed 找到正确的重绘目标（与数据中心同一机制） */
    App.embed = S.tab === 'asins' ? 'asin-owners' : null;
    const head = '<div class="page-head"><div><h1 class="page-title">团队与权限</h1>' +
      '<p class="page-desc">管理谁能使用哪些 Agent、Skill 和数据；ASIN 责任在这里统一分配，避免目标重复计算。</p></div>' +
      '<div class="home-head-actions"><button class="btn primary sm" data-act="team.grant">打开授权中心 ↗</button></div></div>';
    const tabsEl = '<div class="daily-tabs">' + tabs.map(function (t) {
      return '<button class="daily-tab' + (S.tab === t[0] ? ' active' : '') + '" data-act="team.tab" data-v="' + t[0] + '">' + t[1] + '</button>';
    }).join('') + '</div>';
    return head + tabsEl + body();
  };

  function body() {
    if (S.tab === 'asins') {
      const inner = Views['asin-owners'] ? Views['asin-owners']() : '<div class="card"><div class="empty">正在读取…</div></div>';
      return '<div class="team-embed">' + inner + '</div>';
    }
    if (S.tab === 'members') return members();
    return perms();
  }

  function members() {
    if (!S.users) return '<div class="card"><div class="empty">正在读取成员…</div></div>';
    const rows = arr(S.users.users);
    return '<section class="card dc-card"><div class="home-sec-head"><div class="home-sec-title">' +
      '<b>成员与角色</b><small>共 ' + rows.length + ' 人 · 新增/停用成员请到授权中心</small></div>' +
      '<div class="card-tools"><button class="btn sm" data-act="team.grant">＋ 去授权中心添加</button></div></div>' +
      '<div class="dc-table-wrap"><table class="dc-table"><thead><tr>' +
      '<th>成员</th><th>登录方式</th><th>角色</th><th>最近登录</th><th>状态</th></tr></thead><tbody>' +
      rows.map(function (u) {
        return '<tr><td><b>' + esc(u.name || u.username || u.email) + '</b>' +
          '<div class="hint">' + esc(u.username ? '@' + u.username : '') + '</div></td>' +
          '<td class="hint">' + esc(arr(u.loginMethods).join(' / ') || u.email || u.phone || '—') + '</td>' +
          '<td>' + App.badge(u.roleName || u.role, u.role === 'admin' ? 'purple' : 'gray') + '</td>' +
          '<td class="hint">' + esc(u.lastLoginAt ? (App.dt ? App.dt(u.lastLoginAt) : u.lastLoginAt) : '从未') + '</td>' +
          '<td>' + App.badge(u.disabled ? '已停用' : '使用中', u.disabled ? 'gray' : 'green') + '</td></tr>';
      }).join('') + '</tbody></table></div></section>';
  }

  function perms() {
    return '<section class="card"><div class="home-sec-head"><div class="home-sec-title"><b>数据与知识权限</b>' +
      '<small>权限范围决定 Agent 能检索到哪些业务数据与知识</small></div></div>' +
      '<div class="adm-rule"><b>权限粒度</b><p>每位成员可单独授权：产品数据、竞品数据、关键词数据、业务报表、各类知识库目录、以及可使用的 Agent / Skill。</p></div>' +
      '<div class="adm-rule"><b>知识可见范围</b><p>「仅自己」的知识只有本人及本人授权的 Agent 能检索；「团队共享」的知识在团队成员之间可见。跨工作空间严格隔离。</p></div>' +
      '<div class="adm-rule"><b>ASIN 责任</b><p>责任人在「ASIN 责任分配」里维护，AI 巡检、目标与日报都引用这一份归属关系。</p></div>' +
      '<div class="kbc-set-ops"><button class="btn primary" data-act="team.grant">去授权中心配置成员权限</button></div></section>';
  }

  Views.bind.team = function () {
    if (S.tab === 'asins' && Views.bind['asin-owners']) { Views.bind['asin-owners'](); return; }
    if (S.tab === 'members' && !S.users) {
      App.call('admin.user.list', {}).then(function (r) { if (r && r.ok) { S.users = r; App.renderIf('team'); } })
        .catch(function () { S.users = { users: [] }; App.renderIf('team'); });
    }
  };

  T['team.tab'] = function (ds) {
    S.tab = ds.v; App.render(); Views.bind.team();
  };
  T['team.grant'] = function () { w.open('/grant.html' + (w.location.search || ''), '_blank'); };

  w.TeamCenter = { state: S };
})(window);
