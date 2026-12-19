/* AI 总司令 · 调度中心（可视化跨 Agent 协作）
 *
 * 解决的是"看得见"：一句话被拆成几个子任务、派给了谁、谁回来了、谁卡住了。
 * 数据全部来自后端 orchestrator 真实记录，不编进度、不编结果。
 */
(function (w) {
  'use strict';
  const App = w.App;

  const S = { list: [], open: null, loading: false, running: false, meta: null };

  function arr(x) { return Array.isArray(x) ? x : []; }
  function esc(x) { return App.esc(x); }

  const AGENT_ICO = {
    selection: '◍', 'competitor-monitor': '◎', 'keyword-monitor': '⌕',
    inventory: '▦', listing: '✎', analytics: '◈', monitor: '◆', chief: '✦'
  };
  const STATUS = {
    pending: { label: '待执行', tone: 'orange' },
    running: { label: '执行中', tone: 'blue' },
    done: { label: '已完成', tone: 'green' },
    failed: { label: '失败', tone: 'red' },
    need_confirm: { label: '待确认', tone: 'orange' },
    partial: { label: '部分完成', tone: 'orange' }
  };

  function badge(st) {
    const d = STATUS[st] || { label: st || '—', tone: 'gray' };
    return App.badge(d.label, d.tone);
  }

  /* ---------------- 列表视图 ---------------- */
  function listHtml() {
    if (!S.list.length) {
      return '<div class="orc-empty"><b>还没有调度任务</b>' +
        '<div class="orc-hint">说说你要做的事，比如「帮我开发一款适合日本站的无线麦克风」，' +
        '总司令会把它拆成几件事，派给对应的 Agent 去做，每个 Agent 的真实结论都会回到这里。</div></div>';
    }
    return '<div class="orc-list">' + S.list.map(function (o) {
      const subs = arr(o.subtasks);
      const done = subs.filter(function (x) { return x.status === 'done'; }).length;
      const failed = subs.filter(function (x) { return x.status === 'failed'; }).length;
      const pct = subs.length ? Math.round(done / subs.length * 100) : 0;
      return '<div class="orc-item" data-act="orc.view" data-id="' + esc(o.id) + '">' +
        '<div class="orc-item-h"><b>' + esc(o.templateName) + '</b>' + badge(o.status) + '</div>' +
        '<div class="orc-q">' + esc(String(o.question).slice(0, 60)) + '</div>' +
        '<div class="orc-bar"><i style="width:' + pct + '%"></i></div>' +
        '<div class="orc-meta">' + done + '/' + subs.length + ' 完成' +
        (failed ? ' · <span style="color:#C24450">' + failed + ' 失败</span>' : '') +
        ' · ' + esc(App.date(o.createdAt)) + '</div>' +
        '</div>';
    }).join('') + '</div>';
  }

  /* ---------------- 详情视图 ---------------- */
  function detailHtml(o) {
    const subs = arr(o.subtasks);
    const done = subs.filter(function (x) { return x.status === 'done'; }).length;
    const failed = subs.filter(function (x) { return x.status === 'failed'; }).length;
    const pending = subs.filter(function (x) { return x.status === 'pending'; }).length;
    const pct = subs.length ? Math.round(done / subs.length * 100) : 0;

    const head = '<div class="orc-d-h"><button class="btn sm" data-act="orc.back">← 返回</button>' +
      '<div style="flex:1"><b>' + esc(o.templateName) + '</b> ' + badge(o.status) +
      '<div class="orc-hint">' + esc(o.question) + '</div></div>' +
      (pending || failed ? '<button class="btn primary sm" data-act="orc.runall" data-id="' + esc(o.id) + '">' +
        (S.running ? '执行中…' : '全部执行') + '</button>' : '') +
      '</div>';

    const progress = '<div class="orc-prog"><div class="orc-prog-t">' + done + '/' + subs.length + ' 完成' +
      (failed ? ' · ' + failed + ' 失败' : '') +
      '<span>' + pct + '%</span></div><div class="orc-bar"><i style="width:' + pct + '%"></i></div></div>';

    const cards = '<div class="orc-subs">' + subs.map(function (t) {
      const st = t.status;
      const tools = arr(t.toolCalls);
      const running = st === 'running';
      const answer = String(t.answer || '');
      return '<div class="orc-sub ' + esc(st) + '">' +
        '<div class="orc-sub-h">' +
          '<span class="orc-ico">' + esc(AGENT_ICO[t.agentKey] || '◆') + '</span>' +
          '<div style="flex:1;min-width:0"><b>' + esc(t.agentName) + '</b>' +
          '<div class="orc-hint">' + esc(t.agentRole || '') + '</div></div>' +
          badge(st) +
        '</div>' +
        '<div class="orc-sub-task">' + esc(t.task) + '</div>' +
        (tools.length ? '<div class="orc-tools">' + tools.map(function (x) {
          return '<span class="ap-tool ' + (x.ok ? 'ok' : 'fail') + '">' + (x.ok ? '✓ ' : '✕ ') + esc(x.name) + '</span>';
        }).join('') + '</div>' : '') +
        (running ? '<div class="orc-run"><i></i>正在执行，真实调用工具中…</div>' : '') +
        (answer ? '<div class="orc-ans">' + esc(answer).replace(/\n/g, '<br>') + '</div>' : '') +
        (t.error ? '<div class="ap-task-err">' + esc(t.error) + '</div>' : '') +
        '<div class="orc-sub-f">' +
          (st === 'pending' || st === 'failed'
            ? '<button class="btn xs primary" data-act="orc.run" data-id="' + esc(o.id) +
              '" data-sub="' + esc(t.id) + '">' + (st === 'failed' ? '重试' : '执行') + '</button>' : '') +
          (t.ms ? '<span class="orc-hint">耗时 ' + Math.round(t.ms / 1000) + 's</span>' : '') +
        '</div>' +
        '</div>';
    }).join('') + '</div>';

    return head + progress + cards;
  }

  /* ---------------- 新建视图 ---------------- */
  function newHtml() {
    const tpls = arr(S.meta && S.meta.templates);
    const agents = arr(S.meta && S.meta.dispatchable);
    return '<div class="orc-new">' +
      '<label class="orc-label">要做的事</label>' +
      '<textarea class="orc-ta" data-field="orcInput" placeholder="例如：帮我开发一款适合日本站销售的无线麦克风">' +
      '</textarea>' +
      '<div class="orc-label">套用模板（不选就只交给总司令自己判断）</div>' +
      '<div class="orc-tpls">' + tpls.map(function (t) {
        return '<button class="orc-tpl" data-act="orc.tpl" data-q="' + esc(TEMPLATE_ASK[t.id] || '') + '">' +
          esc(t.name) + '</button>';
      }).join('') + '</div>' +
      '<div class="orc-label">可调度的 Agent（' + agents.length + ' 个）</div>' +
      '<div class="orc-agents">' + agents.map(function (a) {
        return '<span class="orc-agent"><i>' + esc(AGENT_ICO[a.key] || '◆') + '</i>' +
          esc(a.name) + '<small>' + esc(a.role) + '</small></span>';
      }).join('') + '</div>' +
      '<div class="orc-actions">' +
        '<button class="btn" data-act="orc.back">取消</button>' +
        '<button class="btn primary" data-act="orc.create">拆解任务</button>' +
      '</div></div>';
  }

  const TEMPLATE_ASK = {
    'new-product': '帮我开发一款适合日本站销售的无线麦克风',
    anomaly: '今天店铺有哪些异常',
    'listing-upgrade': '帮我优化一下现在的 Listing'
  };

  /* ---------------- 渲染 ---------------- */
  function body() {
    if (S.loading) return '<div class="orc-empty">正在读取调度记录…</div>';
    if (S.open) return detailHtml(S.open);
    if (S.creating) return newHtml();
    return '<div class="orc-top"><div class="orc-hint">把一句话拆给多个 Agent 一起做，各自的真实结论都汇总在这里。</div>' +
      '<button class="btn primary sm" data-act="orc.new">＋ 新建调度</button></div>' + listHtml();
  }

  function render() {
    App.modal({
      title: 'AI 总司令 · 调度中心', cls: 'drawer wide',
      body: '<div class="orc">' + body() + '</div>',
      footer: '<button class="btn" data-act="modal-close">关闭</button>'
    });
  }

  /* ---------------- 动作 ---------------- */
  function bind() {
    /* 动作表可能还没被其它模块创建，这里兜底，避免初始化顺序问题 */
    w.Views = w.Views || {};
    w.Views.actions = w.Views.actions || {};
    const A = (w.Views.actions.aiwb = w.Views.actions.aiwb || {});
    A['orc.open'] = async function () {
      S.creating = false; S.open = null; S.loading = true;
      render();
      const [l, m] = await Promise.all([
        App.call('agent.orchestrate.list', { limit: 20 }, true),
        App.call('agent.orchestrate.meta', {}, true)
      ]);
      S.loading = false;
      S.list = arr(l && l.orchestrations);
      S.meta = m || null;
      render();
    };
    A['orc.new'] = function () { S.creating = true; S.open = null; render(); };
    A['orc.back'] = function () { S.creating = false; S.open = null; render(); };
    A['orc.tpl'] = function (ds) {
      const ta = document.querySelector('[data-field="orcInput"]');
      if (ta) ta.value = ds.q || '';
    };
    A['orc.create'] = async function () {
      const ta = document.querySelector('[data-field="orcInput"]');
      const q = ta ? String(ta.value || '').trim() : '';
      if (!q) return App.toast('请先说明要做的事', 'error');
      const r = await App.call('agent.orchestrate.create', { question: q }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '拆解失败', 'error');
      S.creating = false;
      S.open = r.orchestration;
      await reloadList();
      render();
      App.toast('已拆成 ' + arr(r.orchestration.subtasks).length + ' 个子任务');
    };
    A['orc.view'] = async function (ds) {
      const r = await App.call('agent.orchestrate.get', { id: ds.id }, true);
      if (!r || !r.ok) return App.toast('读取失败', 'error');
      S.open = r.orchestration;
      S.creating = false;
      render();
    };
    A['orc.run'] = async function (ds) {
      if (S.running) return App.toast('正在执行中，请稍候');
      S.running = true;
      /* 先把本地这条标成执行中，让人看到真实反馈 */
      const sub = S.open && arr(S.open.subtasks).find(function (x) { return x.id === ds.sub; });
      if (sub) sub.status = 'running';
      render();
      const r = await App.call('agent.orchestrate.run', { orchestrationId: ds.id, subtaskId: ds.sub }, true);
      S.running = false;
      if (!r || !r.ok) {
        if (sub) sub.status = 'failed';
        render();
        return App.toast((r && r.error) || '执行失败', 'error');
      }
      /* 重新拉取真实结果，不用本地推测 */
      const g = await App.call('agent.orchestrate.get', { id: ds.id }, true);
      if (g && g.ok) S.open = g.orchestration;
      await reloadList();
      render();
      const t = arr(r.subtask && [r.subtask]).find(Boolean);
      App.toast(t && t.status === 'done' ? '该 Agent 已完成' : '执行结束，请看结果',
        t && t.status === 'done' ? 'ok' : 'error');
    };
    A['orc.runall'] = async function (ds) {
      if (S.running) return App.toast('正在执行中，请稍候');
      S.running = true;
      render();
      const r = await App.call('agent.orchestrate.runAll', { orchestrationId: ds.id }, true);
      S.running = false;
      if (!r || !r.ok) { render(); return App.toast((r && r.error) || '执行失败', 'error'); }
      if (r.orchestration) S.open = r.orchestration;
      await reloadList();
      render();
      App.toast('已执行 ' + r.ran + ' 个子任务');
    };
  }

  async function reloadList() {
    const l = await App.call('agent.orchestrate.list', { limit: 20 }, true);
    S.list = arr(l && l.orchestrations);
  }

  w.OrchestratorUI = { bind: bind, S: S };
})(window);
