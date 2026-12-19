/* AI 助手页头组件：机器人一句话总结（点击可对话）+ 工作成果（时间 / 项目筛选）
   所有数据来自 agent.brief 的真实聚合；对话走真实的 agent.task.create / step 执行链路。 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  Views.actions.agentBrief = Views.actions.agentBrief || {};
  Views.changes = Views.changes || {};
  const A = Views.actions.agentBrief;

  const META = {
    /* 原「店铺巡检助手」已删除；这里保留 daily 聚合键，只用于历史巡检数据的回看 */
    daily: { name: '我的 ASIN 巡检', key: 'daily', agentId: 'daily' },
    listing: { name: 'Listing 生成专家', key: 'listing', agentId: 'listing' },
    'keyword-monitor': { name: '关键词监控助手', key: 'keyword', agentId: 'keyword' },
    'keyword-ops': { name: '关键词监控助手', key: 'keyword', agentId: 'keyword' },
    inventory: { name: '供应链助手', key: 'inventory', agentId: 'inventory' },
    analytics: { name: '广告优化助手', key: 'ads', agentId: 'ads' },
    launch: { name: '新品开发助手', key: 'launch', agentId: 'launch' },
    'competitor-monitor': { name: 'asin竞品监控助手', key: 'monitor', agentId: 'monitor' }
  };
  const S = {};

  function esc(x) { return App.esc(x); }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function dt(x) { return x ? App.date(x) : ''; }
  function st(view) {
    if (!S[view]) S[view] = { data: null, loading: false, preset: '', from: '', to: '', projectId: '', custom: false, drawer: null };
    return S[view];
  }

  const TONE = { ok: 'green', warn: 'orange', bad: 'red', idle: 'gray' };

  /* ---------------- 加载 ---------------- */
  function load(view) {
    const s = st(view);
    if (s.loading) return;
    const meta = META[view];
    if (!meta) return;
    s.loading = true;
    const p = { agent: meta.key };
    if (s.custom) { p.preset = 'custom'; p.from = s.from || ''; p.to = s.to || ''; }
    else if (s.preset) p.preset = s.preset;
    if (s.projectId) p.projectId = s.projectId;
    App.call('agent.brief', p).then(function (r) {
      s.loading = false;
      if (!r || !r.ok) { s.error = (r && r.error) || '加载失败'; return; }
      s.error = null;
      s.data = r;
      s.preset = r.range.preset === 'custom' ? 'custom' : r.range.preset;
      s.custom = r.range.preset === 'custom';
      if (r.range.from) s.from = r.range.from;
      if (r.range.to) s.to = r.range.to;
      s.projectId = r.projectId || '';
      App.renderIf(view);
    }).catch(function (e) {
      s.loading = false;
      s.error = e && e.message ? e.message : '加载失败';
    });
  }
  function ensure(view) {
    const s = st(view);
    if (!s.data && !s.loading) load(view);
  }

  /* ---------------- 渲染 ---------------- */
  function head(view, opts) {
    const s = st(view);
    const meta = META[view];
    if (!meta) return '';
    opts = opts || {};
    /* 该页面已经挂了右侧常驻对话面板时，不再重复渲染摘要卡（否则出现两处「和 TA 对话」） */
    if (w.AgentPanelAuto && w.AgentPanelAuto.META && w.AgentPanelAuto.META[view]) return '';
    return '<section class="brief-card' + (s.data ? ' tone-' + (TONE[s.data.summary.tone] || 'gray') : '') +
      (opts.compact ? ' compact' : '') + '">' +
      (s.data ? body(view, s, opts) : skeleton(meta, s)) + '</section>' + drawer(view, s);
  }

  function skeleton(meta, s) {
    return '<div class="brief-top"><div class="brief-ava">✦</div>' +
      '<div class="brief-main"><div class="brief-name">' + esc(meta.name) + '</div>' +
      '<div class="brief-say muted">' + (s.error ? ('总结加载失败：' + esc(s.error)) : '正在汇总真实记录…') + '</div>' +
      '<div class="brief-basis">数据来自已落库记录，不消耗积分</div></div></div>';
  }

  function body(view, s, opts) {
    const d = s.data;
    const tone = TONE[d.summary.tone] || 'gray';
    const compact = !!(opts && opts.compact);
    return '<div class="brief-top">' +
      '<div class="brief-ava tone-' + tone + '">✦</div>' +
      '<div class="brief-main">' +
      '<div class="brief-name">' + esc(d.agent.name) +
      '<span class="brief-role">' + esc(d.agent.role) + '</span>' +
      '<span class="brief-dot tone-' + tone + '"></span></div>' +
      '<div class="brief-say" data-act="brief.talk" data-view="' + esc(view) + '" title="点击和 TA 继续聊">' + esc(d.summary.text) + '</div>' +
      '<div class="brief-basis">' + esc(d.summary.basis) + '</div>' +
      '</div>' +
      '<button class="btn sm primary brief-talk-btn" data-act="brief.talk" data-view="' + esc(view) + '">✦ 和 TA 对话</button>' +
      '</div>' +
      facts(d.summary.facts) +
      (compact ? '' : toolbar(view, d, s) + artifacts(view, d));
  }

  function facts(list) {
    if (!arr(list).length) return '';
    return '<div class="brief-facts">' + list.map(function (f) {
      const v = String(f.value === null || f.value === undefined ? '—' : f.value);
      return '<div class="brief-fact"><b' + (v.length > 6 ? ' class="long"' : '') + '>' + esc(v) +
        (f.unit ? '<i class="u">' + esc(f.unit) + '</i>' : '') + '</b>' +
        '<span>' + esc(f.label) + '</span></div>';
    }).join('') + '</div>';
  }

  function toolbar(view, d, s) {
    const presets = arr(d.presets).map(function (p) {
      return '<option value="' + esc(p.key) + '"' + (s.preset === p.key ? ' selected' : '') + '>' + esc(p.label) + '</option>';
    }).join('') + '<option value="custom"' + (s.custom ? ' selected' : '') + '>自定义时间段…</option>';

    let rangeExtra = '';
    if (s.custom) {
      rangeExtra = '<span class="brief-custom">' +
        '<input type="date" class="brief-date" data-field="briefFrom" data-view="' + esc(view) + '" value="' + esc(s.from || '') + '" />' +
        '<span>至</span>' +
        '<input type="date" class="brief-date" data-field="briefTo" data-view="' + esc(view) + '" value="' + esc(s.to || '') + '" />' +
        '<button class="btn sm primary" data-act="brief.apply" data-view="' + esc(view) + '">应用</button>' +
        '<button class="btn sm ghost" data-act="brief.cancelCustom" data-view="' + esc(view) + '">取消</button></span>';
    }

    let projSel = '';
    if (d.projects) {
      projSel = '<select class="brief-sel" data-field="briefProject" data-view="' + esc(view) + '" title="按项目看成果">' +
        d.projects.map(function (p) {
          return '<option value="' + esc(p.id) + '"' + ((s.projectId || '') === p.id ? ' selected' : '') + '>' +
            esc(p.name || '全部项目') + '</option>';
        }).join('') + '</select>';
    }

    return '<div class="brief-tools">' +
      '<span class="brief-tools-l">工作成果<em>' + d.count + '</em></span>' +
      '<span class="brief-tools-l sub">成果时间</span>' +
      '<select class="brief-sel" data-field="briefRange" data-view="' + esc(view) + '">' + presets + '</select>' +
      (d.projects ? '<span class="brief-tools-l sub">成果项目</span>' + projSel : '') +
      rangeExtra +
      '<span class="brief-range-label">' + esc(d.range.label) + '</span>' +
      '</div>';
  }

  function artifacts(view, d) {
    const list = arr(d.artifacts);
    if (!list.length) {
      let missing = '';
      if (arr(d.missing).length) {
        missing = '<div class="brief-missing">' + d.missing.map(function (m) {
          return '<div class="brief-missing-row"><b>' + esc(m.name) + '</b><span>需要：' + esc(m.need) + '</span></div>';
        }).join('') + '</div>';
      }
      return '<div class="brief-empty"><div class="brief-empty-t">' + esc(d.empty.title) + '</div>' +
        '<div class="brief-empty-s">' + esc(d.empty.hint) + '</div>' + missing + '</div>';
    }
    return '<div class="brief-grid">' + list.map(function (a) {
      const tone = TONE[a.tone] || 'gray';
      return '<button class="brief-art" data-act="brief.open" data-view="' + esc(view) + '" data-go="' + esc((a.open && a.open.view) || '') +
        '" data-id="' + esc((a.open && a.open.id) || a.id || '') + '" data-stage="' + esc((a.open && a.open.stage) || '') + '">' +
        '<div class="brief-art-h"><span class="brief-kind">' + esc(a.kindLabel || '成果') + '</span>' +
        '<span class="brief-art-status tone-' + tone + '">' + esc(a.status || '') + '</span></div>' +
        '<div class="brief-art-t">' + esc(a.title || '未命名成果') + '</div>' +
        '<div class="brief-art-s">' + esc(a.summary || '') + '</div>' +
        '<div class="brief-art-f"><span>' + dt(a.at) + '</span>' +
        (arr(a.tags).length ? '<span class="brief-tags">' + a.tags.slice(0, 3).map(esc).join(' · ') + '</span>' : '') +
        '</div></button>';
    }).join('') + '</div>';
  }

  /* ---------------- 对话抽屉 ---------------- */
  function drawer(view, s) {
    const dr = s.drawer;
    if (!dr || !dr.open) return '';
    const meta = META[view];
    const msgs = arr(dr.msgs).map(function (m) {
      if (m.role === 'user') return '<div class="brief-msg user"><div class="brief-bubble">' + esc(m.text) + '</div></div>';
      return '<div class="brief-msg bot"><div class="brief-bubble">' + esc(m.text) + '</div></div>';
    }).join('');
    const progress = dr.running && dr.stepsTotal ?
      '<div class="brief-thinking"><span class="brief-spin"></span>正在执行第 ' + Math.min((dr.stepsDone || 0) + 1, dr.stepsTotal) + ' / ' + dr.stepsTotal + ' 步…</div>' :
      (dr.running ? '<div class="brief-thinking"><span class="brief-spin"></span>正在理解你的问题…</div>' : '');
    const approval = dr.approval ?
      '<div class="brief-approval"><div><b>需要你确认：</b>' + esc(dr.approval.label || '该步骤') + '</div>' +
      '<div class="hint">' + esc(dr.approval.reason || '该步骤会调用外部数据或写入业务数据') + '</div>' +
      '<div class="brief-approval-btns"><button class="btn sm primary" data-act="brief.approve" data-view="' + esc(view) + '" data-decision="approve">同意执行</button>' +
      '<button class="btn sm" data-act="brief.approve" data-view="' + esc(view) + '" data-decision="reject">跳过</button></div></div>' : '';

    return '<div class="brief-drawer">' +
      '<div class="brief-drawer-h"><span class="brief-ava xs">✦</span><div><b>' + esc(meta.name) + '</b>' +
      '<span class="hint">真实执行链路 · 任务会同步到「AI 工作日志」</span></div>' +
      '<button class="brief-x" data-act="brief.close" data-view="' + esc(view) + '" title="关闭">✕</button></div>' +
      '<div class="brief-drawer-body">' + (msgs || '<div class="brief-hello">' + esc(s.data ? s.data.summary.text : '你好，有什么要我看的？') + '</div>') +
      approval + progress + (dr.error ? '<div class="brief-err">' + esc(dr.error) + '</div>' : '') + '</div>' +
      '<div class="brief-drawer-f"><input class="brief-input" id="briefInput" placeholder="直接说要我做什么，例如：' + esc(s.data ? s.data.agent.askHint : '帮我看看今天的问题') + '"' +
      (dr.running ? ' disabled' : '') + ' />' +
      '<button class="btn sm primary" data-act="brief.send" data-view="' + esc(view) + '"' + (dr.running ? ' disabled' : '') + '>发送</button></div>' +
      '</div>';
  }

  /* ---------------- 动作 ---------------- */
  A['brief.talk'] = function (ds) {
    const view = ds.view || App.view;
    const s = st(view);
    if (!s.drawer) s.drawer = { open: true, msgs: [], running: false, taskId: null, approval: null };
    s.drawer.open = true;
    App.render();
    const input = document.getElementById('briefInput');
    if (input) input.focus();
  };
  A['brief.close'] = function (ds) {
    const s = st(ds.view || App.view);
    if (s.drawer) s.drawer.open = false;
    App.render();
  };
  A['brief.apply'] = function (ds) {
    const view = ds.view || App.view;
    const s = st(view);
    if (!s.from || !s.to) { App.toast('请选择开始和结束日期', 'error'); return; }
    s.custom = true;
    load(view);
  };
  A['brief.cancelCustom'] = function (ds) {
    const view = ds.view || App.view;
    const s = st(view);
    s.custom = false;
    if (s.data) s.preset = s.data.range.preset === 'custom' ? 'today' : s.data.range.preset;
    load(view);
  };
  A['brief.open'] = function (ds) {
    const view = ds.view || App.view;
    const s = st(view);
    const go = ds.go || '';
    const id = ds.id || '';
    if (!go || go === view) {
      // 同页成果：跳到对应区块即可
      if (s.data && s.data.project) { /* 已在项目内 */ }
      return App.toast('该成果就在当前页面下方', 'ok');
    }
    if (go === 'listing') {
      if (w.App.navigateView) w.App.navigateView('listing');
      const LG = w.Views.actions.listingGen;
      if (id && LG && LG['lg.open']) {
        const r = LG['lg.open']({ id: id });
        if (ds.stage && LG['lg.stage']) {
          Promise.resolve(r).then(function () { LG['lg.stage']({ v: ds.stage }); }).catch(function () {});
        }
      }
      return;
    }
    if (go === 'my-tasks') {
      if (w.App.navigateView) w.App.navigateView('ai-logs');
      return;
    }
    if (w.App.navigateView) w.App.navigateView(go);
  };

  A['brief.send'] = async function (ds) {
    const view = ds.view || App.view;
    const s = st(view);
    const dr = s.drawer;
    if (!dr) return;
    const input = document.getElementById('briefInput');
    const q = String(input ? input.value : '').trim();
    if (!q || dr.running) return;
    dr.msgs.push({ role: 'user', text: q });
    dr.running = true;
    dr.error = null;
    dr.approval = null;
    App.render();
    const meta = META[view];
    try {
      let question = q;
      if (s.data && s.data.project) question += '\n\n[当前 Listing 项目] ' + s.data.project.name + '（' + s.data.project.id + '）';
      const created = await App.call('agent.task.create', { question: question, agentId: meta.agentId });
      if (!created.ok) {
        dr.msgs.push({ role: 'assistant', text: '任务创建失败：' + (created.error || '未知错误') });
        dr.running = false;
        App.render();
        return;
      }
      dr.taskId = created.task.id;
      dr.stepsTotal = created.task.steps.length;
      dr.stepsDone = 0;
      await drive(view, dr.taskId, 0, dr.stepsTotal);
    } catch (e) {
      dr.msgs.push({ role: 'assistant', text: '执行出错：' + (e && e.message ? e.message : '未知错误') });
      dr.running = false;
      App.render();
    }
  };

  async function drive(view, taskId, start, total) {
    const dr = st(view).drawer;
    for (let i = start; i < total; i++) {
      const r = await App.call('agent.task.step', { taskId: taskId, index: i });
      if (!r.ok) {
        dr.msgs.push({ role: 'assistant', text: '执行中断：' + (r.error || '未知错误') });
        dr.running = false;
        App.render();
        return;
      }
      if (r.awaitingApproval) {
        const ap = (r.task && r.task.approval) || {};
        dr.approval = { index: i, label: ap.label || '该步骤', reason: ap.reason || '' };
        dr.running = false;
        App.render();
        return;
      }
      if (r.task.status === 'cancelled' || r.task.status === 'paused') {
        dr.running = false;
        App.render();
        return;
      }
      dr.stepsDone = i + 1;
      dr.stepsTotal = total;
      App.render();
    }
    const g = await App.call('agent.task.get', { id: taskId });
    dr.running = false;
    dr.stepsDone = total;
    if (g.ok && g.task.status === 'done') {
      dr.msgs.push({ role: 'assistant', text: g.task.answer || '执行完成。', taskId: taskId });
      if (arr(g.task.followups).length) dr.follow = g.task.followups;
    } else if (g.ok) {
      dr.msgs.push({ role: 'assistant', text: '任务结束，状态：' + g.task.status });
    }
    App.render();
    // 回答里可能涉及成果，刷新一次页头
    load(view);
  }

  A['brief.approve'] = async function (ds) {
    const view = ds.view || App.view;
    const s = st(view);
    const dr = s.drawer;
    const ap = dr && dr.approval;
    if (!ap) return;
    dr.approval = null;
    const r = await App.call('agent.task.step', { taskId: dr.taskId, index: ap.index, decision: ds.decision });
    if (!r.ok) {
      dr.msgs.push({ role: 'assistant', text: '操作失败：' + (r.error || '') });
      App.render();
      return;
    }
    if (ds.decision === 'reject') {
      dr.msgs.push({ role: 'assistant', text: '已跳过该步骤，未执行。' });
      dr.running = false;
      App.render();
      return;
    }
    dr.running = true;
    App.render();
    await drive(view, dr.taskId, ap.index + 1, dr.stepsTotal || arr(r.task.steps).length);
  };

  /* ---------------- change 事件 ---------------- */
  Views.changes['briefRange'] = function (el) {
    const view = el.dataset.view;
    const s = st(view);
    if (el.value === 'custom') {
      s.custom = true;
      if (!s.from && s.data) s.from = s.data.range.from || '';
      if (!s.to && s.data) s.to = s.data.range.to || '';
      App.render();
      return;
    }
    s.custom = false;
    s.preset = el.value;
    load(view);
  };
  Views.changes['briefProject'] = function (el) {
    const view = el.dataset.view;
    const s = st(view);
    s.projectId = el.value;
    // Listing 页：切换成果项目时同步打开对应项目，避免页头与工作区不一致
    if (view === 'listing') {
      const LG = w.Views.actions.listingGen;
      if (el.value && LG && LG['lg.open']) LG['lg.open']({ id: el.value });
      else if (!el.value && LG && LG['lg.back']) LG['lg.back']();
    }
    // 竞品监控页：切换监控组时同步中间工作区
    if (view === 'competitor-monitor' && w.CompetitorMonitor && el.value) {
      w.CompetitorMonitor.activeId = el.value;
      w.CompetitorMonitor.detail = null;
      if (w.CompetitorMonitor.load) w.CompetitorMonitor.load();
    }
    load(view);
  };
  Views.changes['briefFrom'] = function (el) { st(el.dataset.view).from = el.value; };
  Views.changes['briefTo'] = function (el) { st(el.dataset.view).to = el.value; };

  /* 外部页面（如新品工作流）切换当前项目后，同步刷新总结 */
  function setProject(view, id) {
    const s = st(view);
    const next = id || '';
    if (s.projectId === next && s.data) return;
    s.projectId = next;
    s.data = null;
    load(view);
  }

  w.AgentBrief = { head: head, ensure: ensure, load: load, state: st, META: META, setProject: setProject };
})(window);
