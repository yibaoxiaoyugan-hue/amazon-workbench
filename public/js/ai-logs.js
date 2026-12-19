/* AI 工作日志
 *
 * 回答一个问题：公司里每个人到底怎么在用 AI —— 谁、什么时候、用哪个 Agent、
 * 做了什么、花了多少 token、成功还是失败。
 *
 * 数据全部来自真实记录（Agent 任务 / AI 应用运行 / 模型调用），没有记录就空着。
 * 「使用人」来自每次请求带的本地标识；系统没有成员登录，页面会如实说明。
 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  Views.changes = Views.changes || {};
  const A = Views.actions.aiLogs = Views.actions.aiLogs || {};

  const S = { data: null, range: '7', source: 'all', actor: '', q: '', loading: false };

  function esc(x) { return App.esc(x); }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function dt(x) { return x ? String(x).replace('T', ' ').slice(0, 16) : '—'; }
  function dur(ms) {
    const n = Number(ms) || 0;
    if (!n) return '—';
    if (n < 1000) return n + ' ms';
    if (n < 60000) return (n / 1000).toFixed(1) + ' s';
    return Math.round(n / 60000) + ' 分';
  }

  function load() {
    if (S.loading) return Promise.resolve();
    S.loading = true;
    return App.call('aiLogs.view', { range: S.range, source: S.source, actor: S.actor, q: S.q }).then(function (r) {
      S.loading = false;
      if (r && r.ok) S.data = r;
      else App.toast((r && r.error) || '读取 AI 工作日志失败', 'error');
      App.renderIf('ai-logs');
      return r;
    }).catch(function (e) {
      S.loading = false;
      App.toast('读取失败：' + e.message, 'error');
    });
  }

  Views['ai-logs'] = function () {
    if (!S.data) return '<div class="page-head"><div><h1 class="page-title">AI 工作日志</h1>' +
      '<p class="page-desc">正在读取真实 AI 使用记录…</p></div></div><section class="home-card"><div class="empty">加载中</div></section>';
    const d = S.data;
    return '<div class="page-head"><div><h1 class="page-title">AI 工作日志</h1>' +
      '<p class="page-desc">' + esc(d.subtitle) + '</p></div>' +
      '<div class="home-head-actions">' +
      '<button class="btn sm" data-act="al.actor.edit">我的名字：' + esc(App.actorName ? App.actorName() : '工作台管理员') + '</button>' +
      '<button class="btn sm" data-act="al.refresh">↻ 刷新</button></div></div>' +
      '<div class="notice-card">' + esc(d.note) + '</div>' +
      cards(d) + filters(d) + peoplePanel(d) + rows(d);
  };

  function cards(d) {
    const st = d.stats;
    return '<div class="ops-cards">' +
      '<div class="ops-card tone-purple"><div class="ops-card-t">AI 记录</div><div class="ops-card-v">' + st.total + '</div>' +
      '<div class="hint">当前筛选范围</div></div>' +
      '<div class="ops-card tone-green"><div class="ops-card-t">成功</div><div class="ops-card-v">' + st.done + '</div></div>' +
      '<div class="ops-card tone-red"><div class="ops-card-t">失败</div><div class="ops-card-v">' + st.failed + '</div></div>' +
      '<div class="ops-card tone-blue"><div class="ops-card-t">Token 用量</div><div class="ops-card-v">' + (st.tokens ? st.tokens.toLocaleString('zh-CN') : '0') + '</div>' +
      '<div class="hint">' + (d.modelReady ? '来自模型真实返回' : '未配置可用模型，暂无调用记录') + '</div></div>' +
      '<div class="ops-card tone-orange"><div class="ops-card-t">使用人 / Agent</div><div class="ops-card-v">' + st.people + ' / ' + st.agents + '</div></div></div>';
  }

  function filters(d) {
    return '<div class="al-filters">' +
      '<div class="daily-tabs">' + arr(d.ranges).map(function (r) {
        return '<button class="daily-tab ' + (d.range === r.key ? 'active' : '') + '" data-act="al.range" data-v="' + esc(r.key) + '">' + esc(r.name) + '</button>';
      }).join('') + '</div>' +
      '<div class="al-filter-right">' +
      '<select class="al-sel" data-field="alSource">' + arr(d.sources).map(function (x) {
        return '<option value="' + esc(x.key) + '" ' + (d.source === x.key ? 'selected' : '') + '>' + esc(x.name) + '</option>';
      }).join('') + '</select>' +
      '<select class="al-sel" data-field="alActor"><option value="">全部使用人</option>' +
      arr(d.actors).map(function (x) {
        return '<option value="' + esc(x.name) + '" ' + (d.actor === x.name ? 'selected' : '') + '>' + esc(x.name) + '（' + x.count + '）</option>';
      }).join('') + '</select>' +
      '<input class="al-q" data-field="alQ" placeholder="搜索 Agent / 任务 / 内容" value="' + esc(d.q) + '">' +
      '</div></div>';
  }

  function peoplePanel(d) {
    const ppl = arr(d.people);
    const agents = arr(d.agentStats);
    if (!ppl.length) return '';
    return '<div class="al-two">' +
      '<section class="home-card"><div class="home-sec-head"><div class="home-sec-title"><b>按使用人</b>' +
      '<small>同一浏览器算一个人；未填写名字记为「工作台管理员」</small></div></div>' +
      '<div class="al-people">' + ppl.map(function (p) {
        return '<button class="al-person" data-act="al.person" data-name="' + esc(p.name) + '">' +
          '<span class="al-person-n">' + esc(p.name) + '</span>' +
          '<span class="al-person-v">' + p.count + ' 次' + (p.tokens ? ' · ' + p.tokens.toLocaleString('zh-CN') + ' tokens' : '') +
          (p.failed ? ' · <b class="red">' + p.failed + ' 失败</b>' : '') + '</span>' +
          '<span class="al-person-t">' + esc(dt(p.lastAt)) + '</span></button>';
      }).join('') + '</div></section>' +
      '<section class="home-card"><div class="home-sec-head"><div class="home-sec-title"><b>按 Agent</b>' +
      '<small>哪个助手被用得最多</small></div></div>' +
      (agents.length ? '<div class="al-people">' + agents.map(function (a) {
        return '<div class="al-person static"><span class="al-person-n">' + esc(a.name) + '</span>' +
          '<span class="al-person-v">' + a.count + ' 次' + (a.failed ? ' · <b class="red">' + a.failed + ' 失败</b>' : '') + '</span></div>';
      }).join('') + '</div>' : '<div class="empty">当前范围内没有 Agent 任务</div>') +
      '</section></div>';
  }

  function rows(d) {
    const list = arr(d.rows);
    return '<section class="home-card"><div class="home-sec-head"><div class="home-sec-title"><b>使用明细（' + d.totalRows + '）</b>' +
      '<small>' + (d.totalRows > list.length ? '最多显示最近 ' + list.length + ' 条' : '按时间倒序') + '</small></div></div>' +
      (list.length ? '<div class="am-table-wrap"><table class="am-table"><thead><tr>' +
        '<th>时间</th><th>使用人</th><th>来源</th><th>Agent / 应用</th><th>做了什么</th><th>结果</th><th>耗时</th><th>Token</th><th></th>' +
        '</tr></thead><tbody>' + list.map(function (r) {
          return '<tr><td>' + esc(dt(r.at)) + '</td>' +
            '<td>' + esc(r.actor) + '</td>' +
            '<td>' + esc(r.sourceName) + '</td>' +
            '<td>' + esc(r.agentName) + '</td>' +
            '<td><b>' + esc(r.title) + '</b>' + (r.summary ? '<div class="hint am-note">' + esc(r.summary) + '</div>' : '') + '</td>' +
            '<td>' + App.badge(r.result, r.tone) + '</td>' +
            '<td>' + esc(dur(r.durationMs)) + '</td>' +
            '<td>' + (r.tokens ? r.tokens.toLocaleString('zh-CN') : '—') + '</td>' +
            '<td><button class="btn xs" data-act="al.detail" data-id="' + esc(r.id) + '">详情</button></td></tr>';
        }).join('') + '</tbody></table></div>'
        : '<div class="empty">这段时间没有 AI 使用记录' +
          '<div class="hint">到「AI 总司令」或各 Agent 对话下发任务，或运行 AI 应用后，真实记录会出现在这里。</div></div>') +
      '</section>';
  }

  function detail(id) {
    const r = arr(S.data && S.data.rows).find(function (x) { return x.id === id; });
    if (!r) return App.toast('记录已更新，请刷新后重试', 'error');
    App.modal({
      title: 'AI 使用明细', cls: 'drawer',
      body: '<dl class="kv">' +
        '<dt>时间</dt><dd>' + esc(dt(r.at)) + '</dd>' +
        '<dt>使用人</dt><dd>' + esc(r.actor) + '</dd>' +
        '<dt>来源</dt><dd>' + esc(r.sourceName) + '</dd>' +
        '<dt>Agent / 应用</dt><dd>' + esc(r.agentName) + '</dd>' +
        '<dt>内容</dt><dd>' + esc(r.title) + '</dd>' +
        '<dt>详情</dt><dd>' + esc(r.summary || '—') + '</dd>' +
        '<dt>结果</dt><dd>' + App.badge(r.result, r.tone) + '</dd>' +
        '<dt>耗时</dt><dd>' + esc(dur(r.durationMs)) + '</dd>' +
        '<dt>Token</dt><dd>' + (r.tokens ? r.tokens.toLocaleString('zh-CN') : '—') + '</dd>' +
        (r.steps ? '<dt>执行步骤</dt><dd>' + r.steps + ' 步</dd>' : '') +
        '</dl>' +
        '<div class="hint">记录原样展示，不对缺失内容做补全或估算。</div>',
      footer: '<button class="btn" data-act="modal-close">关闭</button>'
    });
  }

  A['al.range'] = function (ds) { S.range = ds.v; S.data = null; App.render(); load(); };
  A['al.refresh'] = function () { return load(); };
  A['al.person'] = function (ds) {
    S.actor = S.actor === ds.name ? '' : ds.name;
    S.data = null; App.render(); load();
  };
  A['al.detail'] = function (ds) { return detail(ds.id); };
  A['al.actor.edit'] = function () {
    const cur = App.actor ? App.actor() : '';
    App.modal({
      title: '设置我的名字', cls: 'drawer',
      body: '<div class="al-actor-form">' +
        '<p class="hint">这个名字会记在 AI 工作日志的「使用人」里，方便区分谁在用 AI。' +
        '只保存在当前浏览器，不代表登录身份。</p>' +
        '<label class="al-field"><span>我的名字</span><input id="alActorName" value="' + esc(cur) + '" placeholder="如：小林 / 运营-李"></label>' +
        '</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="al.actor.save">保存</button>'
    });
  };
  A['al.actor.save'] = function () {
    const el = document.getElementById('alActorName');
    const name = String(el ? el.value : '').trim().slice(0, 20);
    if (App.setActor) App.setActor(name || '工作台管理员');
    App.closeModal();
    App.toast('已记录：' + (name || '工作台管理员'), 'ok');
    App.render();
    return load();
  };

  Views.changes['alSource'] = function (el) { S.source = el.value; S.data = null; App.render(); load(); };
  Views.changes['alActor'] = function (el) { S.actor = el.value; S.data = null; App.render(); load(); };
  Views.changes['alQ'] = function (el) {
    S.q = el.value;
    clearTimeout(S.qt);
    S.qt = setTimeout(function () { S.data = null; App.render(); load(); }, 320);
  };

  w.AILogsPage = { init: function () { return load(); } };
})(window);
