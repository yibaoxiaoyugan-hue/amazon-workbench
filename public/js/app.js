/* 全局事件、筛选、弹窗、抽屉、表单交互 */
(function (w) {
  'use strict';
  const App = w.App;
  const A = w.Views.actions.inspection;
  const C = w.Views.changes;

  async function handleClick(e) {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act, ds = el.dataset;
    if (act === 'modal-close') { e.preventDefault(); return App.closeModal(); }
    if (act === 'modal-mask') { if (e.target === el) return App.closeModal(); }
    if (act === 'nav-view') { e.preventDefault(); return navigate(ds.view); }
    if (act === 'nav-notifications') { e.preventDefault(); return showNotes(); }
    const HA = w.Views.actions && w.Views.actions.home;
    if (HA && HA[act]) { e.preventDefault(); return HA[act](ds, el); }
    // AI 助手页头：总结 / 成果筛选 / 对话抽屉
    const ABA = w.Views.actions && w.Views.actions.agentBrief;
    if (ABA && ABA[act]) { e.preventDefault(); return ABA[act](ds, el); }
    const AA = w.Views.actions && w.Views.actions.aiAssistant;
    if (AA && AA[act]) { e.preventDefault(); return AA[act](ds, el); }
    const WA = w.Views.actions && w.Views.actions.aiWorkbench;
    if (WA && WA[act]) { e.preventDefault(); return WA[act](ds, el); }
    const PA = w.Views.actions && w.Views.actions.appCenter;
    if (PA && PA[act]) { e.preventDefault(); return PA[act](ds, el); }
    const LGA = w.Views.actions && w.Views.actions.listingGen;
    if (LGA && LGA[act]) { e.preventDefault(); return LGA[act](ds, el); }
    // 监控中心（原活动日历容器）的动作：cal.goDiag / cal.tab / cal.create 等
    const CAA = w.Views.actions && w.Views.actions.calendar;
    if (CAA && CAA[act]) { e.preventDefault(); return CAA[act](ds, el); }
    const AUA = w.Views.actions && w.Views.actions.automation;
    if (AUA && AUA[act]) { e.preventDefault(); return AUA[act](ds, el); }
    // AI 工作日志：全公司 AI 使用记录
    const TA = w.Views.actions && w.Views.actions.aiTeam;
    if (TA && TA[act]) { e.preventDefault(); return TA[act](ds, el); }
    const DCA = w.Views.actions && w.Views.actions.datacenter;
    if (DCA && DCA[act]) { e.preventDefault(); return DCA[act](ds, el); }
    const STA = w.Views.actions && w.Views.actions.settings;
    if (STA && STA[act]) { e.preventDefault(); return STA[act](ds, el); }
    const KBA = w.Views.actions && w.Views.actions.knowledgeBase;
    if (KBA && KBA[act]) { e.preventDefault(); return KBA[act](ds, el); }
    /* 知识库中心（资源中心）与连接中心、团队与权限 */
    const KBCA = w.Views.actions && w.Views.actions.kbcenter;
    if (KBCA && KBCA[act]) { e.preventDefault(); return KBCA[act](ds, el); }
    const CONA = w.Views.actions && w.Views.actions.connect;
    if (CONA && CONA[act]) { e.preventDefault(); return CONA[act](ds, el); }
    const TEA = w.Views.actions && w.Views.actions.team;
    if (TEA && TEA[act]) { e.preventDefault(); return TEA[act](ds, el); }
    const LA = w.Views.actions && w.Views.actions.aiLogs;
    if (LA && LA[act]) { e.preventDefault(); return LA[act](ds, el); }
    const MA = w.Views.actions.modelconfig;
    if (App.view === 'modelconfig' && MA && MA[act]) { e.preventDefault(); return MA[act](ds, el); }
    const CA = w.Views.actions.competitor;
    if (App.view === 'competitor' && CA && CA[act]) { e.preventDefault(); return CA[act](ds, el); }
    const DA = w.Views.actions.diagnosis;
    if (App.view === 'diagnosis' && DA && DA[act]) { e.preventDefault(); return DA[act](ds, el); }
    const SA = w.Views.actions.selection;
    if ((App.view === 'selection' || App.view === 'selection-profit' || App.view === 'selection-prd') && SA && SA[act]) { e.preventDefault(); return SA[act](ds, el); }
    // 新品工作流（12 阶段上市编排）
    const LFA = w.Views.actions.launch;
    if (App.view === 'launch' && LFA && LFA[act]) { e.preventDefault(); return LFA[act](ds, el); }
    // asin竞品监控助手（监控组 / 采集 / 规则 / 事件 / 消息推送）
    const CMA = w.Views.actions && w.Views.actions.cm;
    if (App.view === 'competitor-monitor' && CMA && CMA[act]) { e.preventDefault(); return CMA[act](ds, el); }
    const KA = w.Views.actions['keyword-research'];
    if (App.view === 'keyword-research' && KA && KA[act]) { e.preventDefault(); return KA[act](ds, el); }
    // 简写前缀兜底：daily.tab / an.refresh / bizops.nav / kr.run / diag.file 等
    // 页面里沿用历史简写前缀，动作按模块注册成裸键名，这里统一按别名表拆前缀转发
    const fwd = forwardAlias(act, ds, el);
    if (fwd) { e.preventDefault(); return fwd; }
    if (App.view === 'inspection' && A[act]) { e.preventDefault(); return A[act](ds, el); }
    if (A[act]) { e.preventDefault(); return A[act](ds, el); }
  }
  /* 简写前缀 → 动作命名空间。测试与实现共用同一张表（挂在 Views.actAlias 上）
     这些页面历史上用 daily. / an. / bizops. / research. / kr. 前缀，动作却按模块注册成裸键名 */
  const NS_ALIAS = { home: 'home', daily: 'daily', an: 'analytics', bizops: 'bizops', research: 'research', an: 'adsPro', kr: 'keyword-research', kc: 'keywordCenterOPS', ap: 'agentPanel', wb: 'wb', goals: 'goals', tasks: 'tasks', rules: 'rules', asin: 'asin', aw: 'aw', adm: 'opsAdmin', dc: 'datacenter', kbc: 'kbcenter', conn: 'connect', team: 'team', aiwb: 'aiwb', au: 'au', sc: 'sc', pc: 'pc', lp: 'lp', pm: 'pm', sp: 'supply', sa: 'selAssist' };
  if (w.Views) w.Views.actAlias = NS_ALIAS;
  function forwardAlias(act, ds, el) {
    const dot = act.indexOf('.');
    if (dot <= 0) return null;
    const ns = NS_ALIAS[act.slice(0, dot)];
    if (!ns) return null;
    const o = w.Views.actions && w.Views.actions[ns];
    if (!o) return null;
    /* 两种注册风格都要支持：
     *   A['tab']         —— 历史写法，动作名不带前缀
     *   A['goals.tab']   —— 新模块写法，动作名保留完整名便于阅读 */
    let fn = o[act.slice(dot + 1)];
    if (typeof fn !== 'function') fn = o[act];
    return typeof fn === 'function' ? fn(ds, el) : null;
  }
  function handleChange(e) {
    const el = e.target;
    if (!el.dataset || !el.dataset.field) return;
    if (C[el.dataset.field]) C[el.dataset.field](el);
  }
  function navDef() { return w.WorkbenchNav || { ALIAS: {}, TITLES: {} }; }
  function canonical(view) { return (navDef().ALIAS || {})[view] || view; }
  function titleOf(view) { return (navDef().TITLES || {})[canonical(view)] || '运营导航'; }

  function navigate(view) {
    view = canonical(view);
    /* 管理工作台的页面只对管理账号开放；普通账号访问时按不存在处理，不提示权限差异 */
    if (view === 'admin-roi' && App.scope !== 'creator') { return 'home'; }
    if (view.indexOf('admin-') === 0 && view !== 'admin-roi' && App.scope !== 'admin' && App.scope !== 'creator') {
      App.toast('页面不存在', 'error');
      view = 'home';
    }
    Array.prototype.forEach.call(document.querySelectorAll('[data-nav]'), function (b) {
      b.classList.toggle('active', b.dataset.nav === view);
    });
    if (w.WorkbenchNav && w.WorkbenchNav.paint) w.WorkbenchNav.paint(view);
    App.view = view;
    try { if (location.hash !== ('#' + view)) location.hash = view; } catch (e) {}
    const title = document.getElementById('view-title');
    if (title) title.textContent = titleOf(view);
    /* 管理工作台：先取真实数据再渲染 */
    if (view.indexOf('admin-') === 0 && w.OpsAdmin && w.OpsAdmin.open) {
      return w.OpsAdmin.open(view).then(function () { App.render(); });
    }
    const AW = w.AIWorkbench;
    if (AW && AW.init && view === 'ai-assistant') {
      return AW.init().then(function () { App.render(); });
    }
    const ALX = w.AILogsPage;
    if (ALX && ALX.init && view === 'ai-logs') {
      return ALX.init().then(function () { App.render(); });
    }
    const ACX = w.AppCenter;
    if (ACX && ACX.init && view === 'ai-apps') {
      return ACX.init().then(function () { App.render(); });
    }
    const KBX = w.KnowledgeBase;
    if (KBX && KBX.init && view === 'data') {
      return KBX.init().then(function () { App.render(); });
    }
    const CAL = w.CalendarPage;
    if (CAL && CAL.init && (view === 'calendar' || view === 'monitor')) {
      return CAL.init().then(function () { App.render(); });
    }
    const BO = w.BusinessOps;
    if (BO && BO.init && BO.PAGES[view]) {
      return BO.init(view).then(function () { App.render(); });
    }
    const LG = w.ListingGen;
    if (LG && LG.init && view === 'listing') {
      return LG.init().then(function () { App.render(); });
    }
    const DA = w.DailyOps;
    if (DA && DA.init && view === 'daily') {
      return DA.init().then(function () { App.render(); });
    }
    const AN = w.AnalyticsPage;
    if (AN && AN.init && view === 'analytics') {
      return AN.init().then(function () { App.render(); });
    }
    const AGC = w.AgentCenterPage;
    if (AGC && AGC.init && view === 'agent-center') {
      return AGC.init().then(function () { App.render(); });
    }
    const SM = w.SEL;
    if (SM && SM.init && view === 'selection') {
      return SM.init().then(function () { App.render(); });
    }
    const LF = w.LaunchFlow;
    if (LF && LF.init && view === 'launch') {
      return LF.init().then(function () { App.render(); });
    }
    const CM = w.CompetitorMonitor;
    if (CM && CM.init && view === 'competitor-monitor') {
      return CM.init().then(function () { App.render(); });
    }
    App.render();
  }
  App.navigateView = navigate;
  function showNotes() {
    const ms = (App.state.mismatches || []).filter(function (m) { return m.status !== '已忽略'; });
    App.modal({ title: '通知中心（' + ms.length + '）', body: ms.length ? ms.map(function (m) {
      return '<div class="form-row"><b>' + App.esc(m.asin) + ' · ' + App.esc(m.typeLabel) + '</b><div class="hint">' + App.esc(m.description) + '</div></div>';
    }).join('') : '<div class="empty">暂无通知</div>' });
  }

  /* ---- 动作实现 ---- */
  /* 巡检进度：真实进度条
     流程：collect.start → 逐条 collect.step（每采完一个 ASIN 就推进一格）→ 自动收尾。
     进度面板渲染在「我的 ASIN 巡检」页里（calendar.js 调 App.collectPanel()），
     点开始后立刻能看到「第几个 / 共几个 / 当前 ASIN / 成功失败数」，不再干等。
     数据来源就是后端 inspectJobs 的 jobProgress()，不靠前端估算。 */
  App.ui.collectJob = null;    /* 当前进度对象 {total,done,ok,fail,pct,current,currentLabel,status,log,...} */
  App.ui.collectTimer = null;  /* 轮询定时器（后端 collect.progress 兜底） */

  function collectBusy() { return !!(App.ui.collecting); }
  App.collectBusy = collectBusy;

  function paintCollectPanel() {
    /* 只重画巡检页；不在巡检页时不做任何事，别把别的页面刷掉 */
    if (App.view === 'monitor' || App.view === 'calendar') App.renderIf(App.view);
  }

  function setCollectJob(job) {
    if (!job) return;
    App.ui.collectJob = job;
    paintCollectPanel();
  }

  async function pollProgress(jobId) {
    /* 兜底轮询：如果 step 调用的响应丢了（网络抖动），靠它把进度追回来 */
    try {
      const r = await App.call('collect.progress', { id: jobId });
      if (r && r.ok && r.job) {
        if (r.job.status === 'running') setCollectJob(r.job);
      }
    } catch (e) { /* 轮询失败不影响主流程 */ }
  }

  A.collect = async function () {
    if (collectBusy()) {
      /* 再点一次不该什么也不发生：给当前进度一句提示，比冷冰冰的 toast 有用 */
      const j = App.ui.collectJob;
      return App.toast(j ? ('正在巡检：第 ' + Math.min(j.done + 1, j.total) + '/' + j.total + ' 个商品…') : '正在巡检中，请稍候…');
    }
    App.ui.collecting = true;
    App.ui.collectJob = { total: 0, done: 0, ok: 0, fail: 0, pct: 0, status: 'starting', current: '', currentLabel: '', log: [] };
    App.render();

    const st = await App.call('collect.start', { trigger: 'manual' });
    if (!st || !st.ok) {
      App.ui.collecting = false; App.ui.collectJob = null; App.render();
      return App.toast((st && st.error) || '巡检无法开始', 'error');
    }
    let job = st.job;
    setCollectJob(job);
    if (st.reused) App.toast(st.note || '已有一个巡检在进行，正在显示它的进度');

    const t0 = Date.now();
    try {
      for (let i = 0; i < job.total; i++) {
        if (!collectBusy()) break; /* 用户点了停止 */
        const step = await App.call('collect.step', { jobId: job.id, index: i });
        if (!step || !step.ok) {
          App.toast((step && step.error) || '巡检中断', 'error');
          break;
        }
        job = step.job;
        if (i % 3 === 2) pollProgress(job.id); /* 每 3 条兜底对一次进度 */
        setCollectJob(job);
        if (step.finished) break;
      }
      const fin = await App.call('collect.finish', { jobId: job.id });
      if (fin && fin.ok) {
        job = fin.job;
        App.ui.collectJob = Object.assign({}, job, { finished: true });
        if (fin.state) App.state = fin.state;
        else await App.refresh();
      }
      App.ui.collecting = false;
      App.render();
      if (fin && fin.ok && fin.run) {
        const secs = ((Date.now() - t0) / 1000).toFixed(1);
        const run = fin.run;
        App.toast('巡检完成：' + run.total + ' 个商品，成功 ' + run.ok +
          (run.fail ? '，失败 ' + run.fail : '') + '，耗时 ' + secs + ' 秒' +
          (fin.summary ? '（' + fin.summary + '）' : ''), run.fail ? 'error' : 'ok');
        /* 进度面板保留 5 秒后再收掉，让用户看清最后结果 */
        const keep = job.id;
        setTimeout(function () {
          if (App.ui.collectJob && App.ui.collectJob.id === keep && !collectBusy()) {
            App.ui.collectJob = null;
            paintCollectPanel();
          }
        }, 5000);
      } else {
        App.toast('巡检已结束，但这次没有产生巡检记录（可能没有可巡检的商品）', 'error');
        App.ui.collectJob = null;
        App.render();
      }
    } catch (e) {
      App.ui.collecting = false;
      App.toast('巡检中断：' + (e && e.message || e), 'error');
      App.render();
    }
  };

  /* 停止巡检：把当前作业标记结束（已采到的保留），不静默丢掉进度 */
  A.collectStop = async function () {
    const j = App.ui.collectJob;
    if (!j || !App.ui.collecting) return;
    App.ui.collecting = false; /* 让 for 循环在下一步自然退出 */
    App.toast('正在停止巡检（已采集的结果会保留）…');
    const r = await App.call('collect.finish', { jobId: j.id });
    if (r && r.ok && r.state) App.state = r.state;
    App.ui.collectJob = null;
    App.render();
  };

  /* 进度面板 HTML：被巡检页引用（App.collectPanel()） */
  App.collectPanel = function () {
    const j = App.ui.collectJob;
    if (!j) return '';
    const pct = j.pct || 0;
    const running = collectBusy() || j.status === 'running' || j.status === 'starting';
    const cur = j.current ? ('正在采集 <b>' + App.esc(j.current) + '</b>' + (j.currentLabel ? ' · ' + App.esc(j.currentLabel) : '')) : '';
    const logs = (j.log || []).slice(-6).reverse();
    return '<div class="insp-prog' + (running ? '' : ' done') + '">' +
      '<div class="insp-prog-h"><b>' + (running ? '正在巡检…' : (j.finished ? '巡检已完成' : '巡检结束')) + '</b>' +
      '<span>' + (j.done || 0) + ' / ' + (j.total || 0) + ' 个商品</span>' +
      '<span class="insp-prog-stat"><i class="ok">成功 ' + (j.ok || 0) + '</i>' +
      ((j.fail || 0) ? '<i class="fail">失败 ' + j.fail + '</i>' : '') + '</span>' +
      (running ? '<button class="btn xs" data-act="collectStop">停止</button>' : '') +
      '</div>' +
      '<div class="insp-prog-bar"><i style="width:' + pct + '%"></i></div>' +
      '<div class="insp-prog-meta"><span>' + pct + '%</span>' + (cur ? '<span>' + cur + '</span>' : '') +
      (running && !j.current ? '<span>准备采集下一个商品…</span>' : '') + '</div>' +
      (logs.length ? '<div class="insp-prog-log">' + logs.map(function (x) {
        return '<div class="insp-prog-row ' + (x.ok ? 'ok' : 'fail') + '">' +
          '<span>' + (x.ok ? '✓' : '✗') + '</span><b>' + App.esc(x.asin) + '</b>' +
          '<em>' + (x.ok ? '¥' + (x.price === null || x.price === undefined ? '—' : Number(x.price).toLocaleString('zh-CN')) +
            (x.promotion ? ' · ' + App.esc(x.promotion) : '') : App.esc(x.error || '采集失败')) + '</em></div>';
      }).join('') + '</div>' : '') +
      '</div>';
  };

  /* 巡检记录 / 本周促销计划卡的动作已随页注册在 inspection.js 的 Views.actions.inspection 上 */
  A.tab = function (ds) { App.ui.tab = ds.tab; App.ui.page = 1; App.render(); };
  A.sort = function (ds) { if (App.ui.sort === ds.key) App.ui.dir = App.ui.dir === 'asc' ? 'desc' : 'asc'; else { App.ui.sort = ds.key; App.ui.dir = 'asc'; } App.render(); };
  A.page = function (ds) { if (ds.p) App.ui.page = Number(ds.p); else App.ui.page = Math.max(1, App.ui.page + Number(ds.d)); App.render(); };
  A.reset = function () { App.ui.search = ''; App.ui.site = ''; App.ui.group = ''; App.ui.monitor = ''; App.ui.anomaly = ''; App.ui.promo = ''; App.ui.tab = 'all'; App.ui.page = 1; App.render(); };
  A.select = function (ds) {
    const id = ds.id, arr = App.ui.selected;
    const i = arr.indexOf(id); if (i >= 0) arr.splice(i, 1); else arr.push(id);
    App.render();
  };
  A.selectAll = function (ds, el) {
    const boxes = Array.prototype.slice.call(document.querySelectorAll('[data-act="select"]'));
    if (el.checked) boxes.forEach(function (b) { if (App.ui.selected.indexOf(b.dataset.id) < 0) App.ui.selected.push(b.dataset.id); });
    else App.ui.selected = [];
    App.render();
  };
  A['batch.toggle'] = async function () {
    const r = await App.call('batch.toggle', { ids: App.ui.selected });
    if (r.ok) { App.toast('已更新监控状态', 'ok'); App.ui.selected = []; await App.refresh(); App.render(); }
  };
  /* 批量删除监控：勾选 → 二次确认 → products.remove
     删除前把 ASIN 列表原样列出来，让人看清删的是哪几个，避免手滑。
     只删监控关系（products），不销毁已采的快照/日度档案，历史还能在数据里回看。 */
  A['batch.remove'] = function () {
    const ids = App.ui.selected.slice();
    if (!ids.length) return App.toast('请先勾选要删除监控的商品', 'error');
    const prods = (App.state.products || []).filter(function (p) { return ids.indexOf(p.id) >= 0; });
    const names = prods.map(function (p) { return '<div class="insp-confirm-row"><b>' + App.esc(p.asin) + '</b> <span>' + App.esc(p.site) +
      ' · ' + App.esc(p.sku || '无 SKU') + '</span><em>' + App.esc(String(p.titleSnapshot || '').slice(0, 36)) + '</em></div>'; }).join('');
    App.modal({
      title: '删除监控（' + prods.length + ' 个）',
      body: '<div class="notice">将从监控列表移除下面这些商品，之后不会再被巡检，也不会出现在工作台。' +
        '<div class="hint">已采集的历史快照与日度档案不会被删除，仍保留在数据里。</div></div>' +
        '<div class="insp-confirm">' + names + '</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn danger" data-act="batch.remove.confirm">确认删除 ' + prods.length + ' 个监控</button>'
    });
  };
  A['batch.remove.confirm'] = async function () {
    const ids = App.ui.selected.slice();
    if (!ids.length) return App.closeModal();
    const r = await App.call('products.remove', { ids: ids });
    if (!r.ok) return App.toast(r.error || '删除失败', 'error');
    App.closeModal();
    App.ui.selected = [];
    if (r.state) App.state = r.state; else await App.refresh();
    App.render();
    App.toast('已删除 ' + (r.removedCount || 0) + ' 个监控', 'ok');
  };
  /* 单个删除：商品行「···」里的移除也走这个确认，避免误点 */
  A['batch.export'] = function () { A.export(); };
  A.export = function () {
    const rows = (App.state.products || []).map(function (p) { return [p.asin, p.sku, p.site, p.group, p.titleSnapshot, p.lastPrice, p.lastBsr && p.lastBsr.rank, p.lastSuccessAt]; });
    const csv = ['ASIN,SKU,站点,分组,标题,当前价,BSR,更新时间'].concat(rows.map(function (r) { return r.map(function (v) { return '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"'; }).join(','); })).join('\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'listing-inspection.csv'; a.click(); URL.revokeObjectURL(a.href);
    App.toast('已导出 CSV', 'ok');
  };
  A.columns = function () {
    const enabled = App.ui.columns || ['product','site','price','member','coupon','deal','tohand','bsr','rating','change','plan','update','ops'];
    const defs = [['product','商品信息'],['site','站点'],['price','当前价格'],['member','会员价'],['coupon','优惠券'],['deal','活动'],['tohand','到手价'],['bsr','BSR'],['rating','评分/评分数'],['change','近7天变化'],['plan','计划状态'],['update','更新时间'],['ops','操作']];
    App.modal({ title: '列设置', body: defs.map(function (d) {
      return '<label class="check-line"><input type="checkbox" data-col="' + d[0] + '" ' + (enabled.indexOf(d[0]) >= 0 ? 'checked' : '') + ' />' + d[1] + '</label>';
    }).join(''), footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="columns.save">保存</button>' });
  };
  A['columns.save'] = function () {
    App.ui.columns = Array.prototype.slice.call(document.querySelectorAll('[data-col]:checked')).map(function (x) { return x.dataset.col; });
    App.closeModal(); App.render();
  };

  /* ---- 商品 / 计划 / 异常 ---- */
  A['ai.diagnosis'] = async function (ds) {
    App.toast('正在创建 AI 诊断任务（将真实调用西柚 MCP 读取 Listing、流量、订单与关键词）…');
    const r = await App.call('diagnosis.start', { asin: ds.asin, site: ds.site, mode: 'real' });
    if (!r.ok) return App.toast(r.error, 'error');
    App.diagnosisTask = r.task; App.diagnosisId = r.task.id;
    navigate('diagnosis');
    App.toast('诊断完成，已生成可审核的优化建议', 'ok');
  };
  /* 商品详情：升级为「历史详情」
     用户原话：「点击每个 ASIN 后面的查看，我可以看到采集到的价格、活动的折线图和日期，
     做活动的时间点，库存情况，折扣，优惠券，排名等等情况」
     —— 所以「查看」不再是几个字段的快照，而是：
       1) 概览（最新价 / 折扣 / 券 / 活动 / 排名 / 库存）
       2) 价格 & 到手价折线（带日期轴；有活动/优惠券的日期标色带）
       3) 活动时间点（合并连续有促销的日期成区间，列出哪天、什么活动、折扣多少）
       4) 排名（BSR）折线
       5) 库存情况（数据源没给就如实说明缺什么，不画假线）
       6) 变动记录（价格变动点 + 采集失败的日子）
       7) 基础字段（原来的字段状态表折叠保留）
     区间可切 7/30/90 天，默认 30 天。 */
  const PD = { asin: '', site: '', days: 30, tab: 'history', data: null, base: null };

  /* 极简折线（纯 SVG，不引图表库）：只画有值的点，缺数据的日子留空，不插值 */
  function pdLine(points, opt) {
    const o = opt || {};
    const vals = points.filter(function (p) { return p.y !== null && p.y !== undefined && !isNaN(p.y); });
    const W = 640, H = 170, PAD_L = 46, PAD_B = 22, PAD_T = 12, PAD_R = 8;
    const innerW = W - PAD_L - PAD_R, innerH = H - PAD_T - PAD_B;
    if (!vals.length) {
      return '<div class="pd-empty">' + App.esc(o.empty || '这段时间还没有采集数据') + '</div>';
    }
    const min = Math.min.apply(null, vals.map(function (v) { return v.y; }));
    const max = Math.max.apply(null, vals.map(function (v) { return v.y; }));
    const span = (max - min) || 1;
    /* 排名图：名次越小越好，所以 Y 轴上下翻转（小名次在上） */
    const invert = !!o.invert;
    const yOf = function (v) {
      const t = (v - min) / span;
      return PAD_T + (invert ? t : (1 - t)) * innerH;
    };
    const n = points.length;
    const xOf = function (i) { return PAD_L + (n <= 1 ? 0 : (i / (n - 1)) * innerW); };
    const color = o.color || '#7872F6';

    /* 色带：活动区间 */
    let bands = '';
    (o.bands || []).forEach(function (b) {
      const i0 = points.findIndex(function (p) { return p.x === b.from; });
      const i1 = points.findIndex(function (p) { return p.x === b.to; });
      if (i0 < 0 || i1 < 0) return;
      const x0 = xOf(i0) - 2, w = Math.max(3, xOf(i1) - x0 + 4);
      bands += '<rect x="' + x0.toFixed(1) + '" y="' + PAD_T + '" width="' + w.toFixed(1) + '" height="' + innerH +
        '" fill="#F0A020" fill-opacity="0.14"></rect>';
    });

    /* 折线：段与段之间如果中间缺数据，就断开（不拿一条直线连过去骗人） */
    let path = '';
    let seg = [];
    const flush = function () {
      if (!seg.length) return;
      path += '<polyline fill="none" stroke="' + color + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="' +
        seg.map(function (s) { return s.x.toFixed(1) + ',' + s.y.toFixed(1); }).join(' ') + '"></polyline>';
      seg = [];
    };
    points.forEach(function (p, i) {
      if (p.y === null || p.y === undefined || isNaN(p.y)) { flush(); return; }
      seg.push({ x: xOf(i), y: yOf(p.y), v: p.y, x0: p.x });
    });
    flush();

    /* 点：每个有值的日子画一个点；活动日期的点用橙色强调 */
    const dots = points.map(function (p, i) {
      if (p.y === null || p.y === undefined || isNaN(p.y)) return '';
      const isPromo = p.promo;
      return '<circle cx="' + xOf(i).toFixed(1) + '" cy="' + yOf(p.y).toFixed(1) + '" r="' + (isPromo ? 3.6 : 2.6) + '" fill="' +
        (isPromo ? '#F0A020' : color) + '" stroke="#fff" stroke-width="1">' +
        '<title>' + App.esc(p.x + '：' + (o.fmt ? o.fmt(p.y) : p.y) + (p.promoText ? ' · ' + p.promoText : '')) + '</title></circle>';
    }).join('');

    /* 网格线 + Y 轴刻度（取 3 个：max / mid / min） */
    const ticks = [max, (max + min) / 2, min].map(function (v) {
      const y = yOf(v);
      return '<line x1="' + PAD_L + '" y1="' + y.toFixed(1) + '" x2="' + (W - PAD_R) + '" y2="' + y.toFixed(1) +
        '" stroke="#ECEEF6" stroke-width="1"></line>' +
        '<text x="' + (PAD_L - 6) + '" y="' + (y + 3).toFixed(1) + '" text-anchor="end" font-size="9" fill="#9BA2B5">' +
        App.esc(o.fmt ? o.fmt(v) : Math.round(v)) + '</text>';
    }).join('');

    /* X 轴：只标首、中、尾三个日期，避免挤成一团 */
    const xTicks = [0, Math.floor((n - 1) / 2), n - 1].filter(function (v, i, a) { return a.indexOf(v) === i; }).map(function (i) {
      return '<text x="' + xOf(i).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="' + (i === 0 ? 'start' : (i === n - 1 ? 'end' : 'middle')) +
        '" font-size="9" fill="#9BA2B5">' + App.esc(String(points[i].x).slice(5)) + '</text>';
    }).join('');

    return '<div class="pd-chart">' +
      '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet" role="img" aria-label="' + App.esc(o.label || '折线图') + '">' +
      bands + ticks + path + dots + xTicks + '</svg>' +
      '<div class="pd-chart-legend">' +
      '<span><i style="background:' + color + '"></i>' + App.esc(o.label || '') + '</span>' +
      ((o.bands || []).length ? '<span><i style="background:#F0A020;opacity:.5"></i>有活动 / 优惠券的日期</span>' : '') +
      '</div></div>';
  }

  function pdRangeBar() {
    return '<div class="pd-ranges">' + [7, 30, 90].map(function (d) {
      return '<button class="og-chip' + (PD.days === d ? ' active' : '') + '" data-act="product.detail.range" data-days="' + d + '">近 ' + d + ' 天</button>';
    }).join('') + '</div>';
  }

  A['product.detail'] = async function (ds) {
    PD.asin = ds.asin; PD.site = ds.site || '';
    PD.days = PD.days || 30;
    PD.tab = 'history';
    const [h, base] = await Promise.all([
      App.call('asin.history', { asin: ds.asin, site: ds.site, days: PD.days }),
      App.call('product.detail', { asin: ds.asin, site: ds.site, id: ds.id })
    ]);
    PD.data = (h && h.ok) ? h : null;
    PD.base = (base && base.ok) ? base : null;
    paintProductDetail(ds.asin);
  };

  A['product.detail.range'] = async function (ds) {
    PD.days = Number(ds.days) || 30;
    const h = await App.call('asin.history', { asin: PD.asin, site: PD.site, days: PD.days });
    if (h && h.ok) PD.data = h;
    paintProductDetail(PD.asin);
  };
  A['product.detail.tab'] = function (ds) { PD.tab = ds.tab || 'history'; paintProductDetail(PD.asin); };

  function paintProductDetail(asin) {
    const d = PD.data || { series: [], spans: [], rank: [], summary: {}, missing: [], asin: PD.asin };
    const base = PD.base;
    const p = base ? base.product : null;
    const title = (d.title || (p && p.titleSnapshot) || '') || asin;
    const money = function (v) { return v === null || v === undefined ? '—' : App.money(v, 'JPY'); };

    /* 价格 & 到手价折线 */
    const pricePts = d.series.map(function (x) { return { x: x.day, y: x.price, promo: x.hasPromo, promoText: x.promoText }; });
    const toHandPts = d.series.map(function (x) { return { x: x.day, y: x.toHand, promo: x.hasPromo }; });
    const rankPts = d.series.map(function (x) {
      const r = (d.rank || []).find(function (k) { return k.day === x.day; });
      return { x: x.day, y: r ? r.rank : null, promo: false };
    });

    const priceChart = pdLine(pricePts, { label: '售价（采集价）', color: '#7872F6', bands: d.spans, fmt: function (v) { return '¥' + Number(v).toLocaleString('zh-CN'); } });
    const toHandChart = pdLine(toHandPts, { label: '到手价（会员价/券后，无券时才给数）', color: '#4A90E2', bands: d.spans, fmt: function (v) { return '¥' + Number(v).toLocaleString('zh-CN'); }, empty: '到手价需要确认会员价与优惠券是否可叠加，暂无数' });
    const rankChart = pdLine(rankPts, { label: 'BSR 类目排名（越往上越好）', color: '#35C08B', invert: true, fmt: function (v) { return '#' + Math.round(v); }, empty: '排名趋势接口未返回数据；有 BSR 采集的日期才会出点' });

    /* 活动时间点：合并后的区间 + 明细 */
    const promoDays = d.series.filter(function (x) { return x.hasPromo; });
    const spansHtml = (d.spans && d.spans.length)
      ? d.spans.map(function (s) {
          return '<div class="pd-span"><b>' + App.esc(s.from) + (s.to !== s.from ? ' ~ ' + App.esc(s.to) : '') + '</b>' +
            '<span>' + s.days + ' 天</span><em>' + App.esc((s.texts || []).slice(0, 3).join('；')) + '</em></div>';
        }).join('')
      : '<div class="pd-empty">这段时间没有采集到活动 / 优惠券 / 折扣变化</div>';
    const dayList = (d.series || []).filter(function (x) { return x.collected; }).slice().reverse().map(function (x) {
      const bits = [];
      if (x.hasPromo) bits.push('<i class="pd-tag promo">' + App.esc(x.promoText || '活动') + '</i>');
      if (x.discountPct) bits.push('<i class="pd-tag">折扣 ' + x.discountPct + '%</i>');
      if (x.listPrice && x.price !== null) bits.push('<i class="pd-tag">划线价 ¥' + Number(x.listPrice).toLocaleString('zh-CN') + '</i>');
      if (x.coupon && x.coupon.length) bits.push('<i class="pd-tag coupon">券 ' + App.esc(x.coupon.join('、')) + '</i>');
      if (x.deal) bits.push('<i class="pd-tag deal">' + App.esc(String(x.deal).slice(0, 20)) + '</i>');
      return '<div class="pd-day"><b>' + App.esc(x.day) + '</b>' +
        '<span class="pd-day-p">' + money(x.price) + '</span>' +
        (bits.length ? bits.join('') : '<i class="pd-tag none">无活动</i>') +
        (x.bsr ? '<span class="pd-day-b">BSR #' + x.bsr + '</span>' : '') + '</div>';
    }).join('') || '<div class="pd-empty">这段时间还没有采集记录（巡检过的日期才会有一条）</div>';

    /* 变动记录 */
    const events = [];
    (d.priceEvents || []).forEach(function (e) {
      events.push('<div class="pd-ev"><b>' + App.esc(e.day) + '</b><span class="pd-up">' +
        (e.delta > 0 ? '↑' : '↓') + ' 价格由 ¥' + Number(e.before).toLocaleString('zh-CN') + ' → ¥' + Number(e.after).toLocaleString('zh-CN') +
        '（' + (e.delta > 0 ? '+' : '') + e.pct + '%）</span></div>');
    });
    const failDays = (d.series || []).filter(function (x) { return x.collected && x.price === null; });
    if (failDays.length) events.push('<div class="pd-ev"><b>采集失败 ' + failDays.length + ' 天</b><span>' + failDays.map(function (x) { return x.day; }).join('、') + '</span></div>');
    const evHtml = events.length ? events.join('') : '<div class="pd-empty">这段时间价格没有超过 0.01 的变动记录</div>';

    /* 库存：数据源不返回库存量，如实说明 */
    const stockHtml = '<div class="pd-stock">' +
      '<div class="pd-stock-row"><span>库存数量</span><b class="muted">数据源未提供</b></div>' +
      '<div class="pd-stock-row"><span>可售状态 / 配送</span><b>' + App.esc((d.series.find(function (x) { return x.stock !== null && x.stock !== undefined; }) ? '已采集' : '—') || '—') + '</b></div>' +
      '<div class="pd-stock-note">' + App.esc((d.summary && d.summary.stockNote) || '西柚 get_asin_info 不返回库存量；库存与可售天数需要 FBA 库存报表（SP-API）。') + '</div>' +
      '</div>';

    /* 基础字段（原字段状态，折叠为第二页签） */
    const baseHtml = (function () {
      if (!base) return '<div class="pd-empty">基础字段读取失败</div>';
      const snaps = base.snapshots || [];
      const f0 = function (k) { const s = snaps[0]; return s && s.fields ? s.fields[k] : null; };
      const show = function (key, label) {
        const v = f0(key); if (!v) return '<dt>' + label + '</dt><dd>暂不可获取</dd>';
        const text = v.status === 'unverified' ? '待核实' : v.status === 'unavailable' ? '暂不可获取' :
          v.status === 'empty' ? '未检测到（数据源返回空）' : (typeof v.value === 'object' ? JSON.stringify(v.value) : v.value);
        return '<dt>' + label + '</dt><dd>' + App.esc(text) + ' <span class="hint">（' + App.esc(v.status) + '）</span></dd>';
      };
      return '<dl class="kv">' + show('price', '当前价格') + show('memberPrice', '会员价（实际）') + show('coupon', 'Coupon（实际）') +
        show('deal', '活动（实际）') + show('bsr', 'BSR') + show('stars', '星级') + show('ratings', '评分数') +
        '<dt>最近成功采集</dt><dd>' + App.date(p && p.lastSuccessAt) + '</dd></dl>' +
        '<div class="sec-title">历史快照（' + snaps.length + '）</div>' +
        (snaps.length ? snaps.slice(0, 8).map(function (s) {
          return '<div class="form-row"><b>' + App.date(s.collectedAt) + '</b> ' + (s.success ? App.badge('成功', 'green') : App.badge('失败', 'red')) +
            '<div class="hint">来源：' + App.esc(s.source) + '</div></div>';
        }).join('') : '<div class="empty">暂无快照</div>');
    })();

    const s = d.summary || {};
    const hist = PD.tab === 'base' ? baseHtml :
      '<div class="pd-head"><div class="pd-cover">' + (d.url ? App.asinLink(asin, PD.site, d.url, '↗ AWS') : '') + '</div>' +
      '<div class="pd-title">' + App.esc(String(title).slice(0, 90)) + '</div>' +
      '<div class="pd-sub">' + App.esc(PD.site || '') + ' · ' + App.esc(asin) + (d.sku ? ' · SKU ' + App.esc(d.sku) : '') +
      ' · 区间 ' + App.esc(d.from || '') + ' ~ ' + App.esc(d.to || '') + '</div></div>' +
      '<div class="pd-kpis">' +
      '<div class="pd-kpi"><span>最新价</span><b>' + money(s.latestPrice) + '</b></div>' +
      '<div class="pd-kpi"><span>区间最低 / 最高</span><b>' + money(s.priceMin) + ' / ' + money(s.priceMax) + '</b></div>' +
      '<div class="pd-kpi"><span>活动天数</span><b>' + (s.promoDays || 0) + ' 天</b></div>' +
      '<div class="pd-kpi"><span>BSR 最新 / 最好</span><b>' + (s.rankLatest ? '#' + s.rankLatest : '—') + ' / ' + (s.bsrBest ? '#' + s.bsrBest : '—') + '</b></div>' +
      '</div>' +
      '<div class="pd-sec"><div class="pd-sec-h"><b>价格折线</b><span class="hint">橙色点 / 色带 = 当天有活动或优惠券</span></div>' + priceChart + '</div>' +
      '<div class="pd-sec"><div class="pd-sec-h"><b>到手价折线</b></div>' + toHandChart + '</div>' +
      '<div class="pd-sec"><div class="pd-sec-h"><b>排名折线（BSR）</b></div>' + rankChart + '</div>' +
      '<div class="pd-sec"><div class="pd-sec-h"><b>活动时间点</b><span class="hint">连续有促销的日期合并成区间</span></div>' + spansHtml + '</div>' +
      '<div class="pd-sec"><div class="pd-sec-h"><b>按天明细</b></div><div class="pd-days">' + dayList + '</div></div>' +
      '<div class="pd-sec"><div class="pd-sec-h"><b>变动记录</b></div>' + evHtml + '</div>' +
      '<div class="pd-sec"><div class="pd-sec-h"><b>库存情况</b></div>' + stockHtml + '</div>' +
      ((d.missing || []).length ? '<div class="pd-miss"><b>数据缺口（如实说明，不画假线）</b>' + d.missing.map(function (m) { return '<div>· ' + App.esc(m) + '</div>'; }).join('') + '</div>' : '');

    const html = '<div class="pd-tabs"><button class="og-chip' + (PD.tab !== 'base' ? ' active' : '') + '" data-act="product.detail.tab" data-tab="history">历史详情</button>' +
      '<button class="og-chip' + (PD.tab === 'base' ? ' active' : '') + '" data-act="product.detail.tab" data-tab="base">基础字段</button>' +
      pdRangeBar() + '</div>' + hist;
    App.modal({ title: 'ASIN 历史详情 · ' + asin, cls: 'drawer wide', body: html, footer: '<button class="btn" data-act="modal-close">关闭</button>' });
  }

  A['product.more'] = async function (ds) {
    App.modal({ title: '更多操作', body: '<div class="form-row"><button class="btn sm" data-act="product.toggle" data-id="' + ds.id + '" data-enabled="false">停止监控</button></div>' +
      '<div class="form-row"><button class="btn sm danger" data-act="product.remove" data-id="' + ds.id + '">移除 ASIN</button></div>' });
  };
  A['product.toggle'] = async function (ds) {
    const r = await App.call('product.toggle', { id: ds.id, enabled: ds.enabled !== 'false' });
    if (r.ok) { App.closeModal(); await App.refresh(); App.render(); }
  };
  A['product.remove'] = async function (ds) {
    const r = await App.call('product.remove', { id: ds.id });
    if (r.ok) { App.closeModal(); await App.refresh(); App.render(); }
  };
  const ADD_SITES = [['JP', '日本站'], ['US', '美国站'], ['UK', '英国站'], ['DE', '德国站']];
  const ADD_CATS = ['家居用品', '消费电子', '美妆个护', '服饰鞋包', '母婴用品', '运动户外', '宠物用品', '办公文具', '其他'];
  A['product.add'] = function () {
    const siteBoxes = ADD_SITES.map(function (s, i) {
      return '<label class="check-line"><input type="checkbox" class="add-site" value="' + s[0] + '" ' + (i === 0 ? 'checked' : '') + ' /> ' + s[1] + ' (' + s[0] + ')</label>';
    }).join('');
    const catOpts = ADD_CATS.map(function (c) { return '<option value="' + c + '">' + c + '</option>'; }).join('');
    App.modal({ title: '添加监控 ASIN', cls: 'wide', body:
      '<div class="notice">录入 ASIN 后可直接采集。价格、BSR、评分、促销实际状态全部由西柚 MCP 真实接口返回，不在此处填写；接口未返回的字段显示「暂不可获取 / 待核实」。</div>' +
      '<div class="form-row"><label>ASIN（多个用逗号或换行分隔）</label><input class="input" data-field="addAsins" placeholder="B0XXXXXXXX, B0YYYYYYYY" /></div>' +
      '<div class="form-row"><label>站点（可多选，每个站点单独建立监控）</label><div class="inline-checks">' + siteBoxes + '</div></div>' +
      '<div class="grid-2"><div class="form-row"><label>类目</label><select class="input" data-field="addCategory"><option value="">未分类</option>' + catOpts + '</select></div>' +
      '<div class="form-row"><label>SKU（选填）</label><input class="input" data-field="addSku" /></div></div>' +
      '<div class="form-row"><label>商品分组</label><input class="input" data-field="addGroup" value="默认分组" /></div>' +
      '<div class="hint">「确定并采集」会立即调用西柚 MCP 拉取真实数据并生成快照，按各接口实际消耗 Credits。</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn" data-act="product.add.save">仅添加</button>' +
        '<button class="btn primary" data-act="product.add.collect">确定并采集</button>' });
  };
  function readAddForm() {
    const g = function (n) { const el = document.querySelector('[data-field="' + n + '"]'); return el ? el.value : ''; };
    const sites = Array.prototype.slice.call(document.querySelectorAll('.add-site:checked')).map(function (x) { return x.value; });
    return { asins: g('addAsins').split(/[,，\n\s]+/).filter(Boolean), sites,
      sku: g('addSku'), category: g('addCategory'), group: g('addGroup') };
  }
  async function submitAdd(doCollect) {
    const form = readAddForm();
    if (!form.asins.length) return App.toast('请填写 ASIN', 'error');
    if (!form.sites.length) return App.toast('请至少选择一个站点', 'error');
    const r = await App.call('product.add', form);
    if (!r.ok) return App.toast(r.error || '添加失败', 'error');
    App.closeModal();
    await App.refresh(); App.render();
    if (!doCollect) return App.toast('已添加 ' + r.added + ' 条监控' + (r.skipped ? '（跳过重复 ' + r.skipped + '）' : ''), 'ok');
    if (!(r.targets || []).length) return App.toast('这些 ASIN/站点已在监控中，请直接用「立即巡检」刷新', 'ok');
    App.toast('正在调用西柚 MCP 采集 ' + r.targets.length + ' 条真实数据…');
    const c = await App.call('collect', { targets: r.targets });
    await App.refresh(); App.render();
    if (!c.ok) return App.toast('采集失败：' + (c.error || '未知错误'), 'error');
    const fail = (c.results || []).filter(function (x) { return !x.ok; });
    App.toast('采集完成 ' + c.results.length + ' 条' + (fail.length ? '，其中 ' + fail.length + ' 条失败' : '，全部成功'), fail.length ? 'error' : 'ok');
  }
  A['product.add.save'] = function () { return submitAdd(false); };
  A['product.add.collect'] = function () { return submitAdd(true); };
  A['product.import'] = function () {
    App.modal({ title: '批量导入 ASIN', body: '<div class="form-row"><label>粘贴 ASIN（每行一个）</label><textarea class="input" data-field="importText" rows="8" placeholder="B0XXXXXXXX\nB0YYYYYYYY"></textarea></div>' +
      '<div class="hint">导入后需点击「立即巡检」才会从西柚 MCP 取数。</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="product.import.save">导入</button>' });
  };
  A['product.import.save'] = async function () {
    const el = document.querySelector('[data-field="importText"]');
    const asins = String(el ? el.value : '').split(/[,，\n\s]+/).filter(Boolean);
    if (!asins.length) return App.toast('请填写 ASIN', 'error');
    const r = await App.call('product.add', { asins, site: 'JP', group: '批量导入' });
    if (r.ok) { App.closeModal(); await App.refresh(); App.render(); App.toast('已导入 ' + r.added + ' 个', 'ok'); }
  };

  /* 促销计划 */
  A['plan.create'] = function () { planForm({}); };
  A['plan.createFor'] = function (ds) { planForm({ asins: [ds.asin], site: 'JP' }); };
  function planForm(plan) {
    const products = App.state.products || [];
    const list = products.map(function (p) {
      return '<label class="check-line"><input type="checkbox" data-plan-asin="' + App.esc(p.asin) + '" ' +
        ((plan.asins || []).indexOf(p.asin) >= 0 ? 'checked' : '') + ' />' + App.esc(p.asin) + ' ' + App.badge(p.site, 'blue') + '</label>';
    }).join('');
    App.modal({ title: plan.id ? '编辑促销计划' : '新建促销计划', cls: 'wide',
      body: '<div class="notice">此处填写的是运营人员的<strong>计划值</strong>；实际执行结果由西柚巡检采集，两者分离存储，不会互相覆盖。</div>' +
        '<div class="grid-2"><div class="form-row"><label>站点</label><select class="input" data-field="pSite"><option value="JP" ' + (plan.site === 'JP' ? 'selected' : '') + '>日本站</option><option value="US" ' + (plan.site === 'US' ? 'selected' : '') + '>美国站</option><option value="UK" ' + (plan.site === 'UK' ? 'selected' : '') + '>英国站</option></select></div>' +
        '<div class="form-row"><label>促销类型</label><select class="input" data-field="pType">' +
        [['member','会员折扣'],['coupon','Coupon 优惠券'],['deal','限时促销活动'],['other','其他促销活动']].map(function (t) {
          return '<option value="' + t[0] + '" ' + (plan.type === t[0] ? 'selected' : '') + '>' + t[1] + '</option>'; }).join('') + '</select></div></div>' +
        '<div class="form-row"><label>适用 ASIN（可多选）</label><div style="max-height:110px;overflow:auto;border:1px solid #E9EAF3;border-radius:7px;padding:8px">' + (list || '<span class="muted">请先在商品管理添加 ASIN</span>') + '</div></div>' +
        '<div class="grid-3"><div class="form-row"><label>原始商品价格</label><input class="input" data-field="pOriginal" value="' + App.esc(plan.originalPrice || '') + '" placeholder="17990" /></div>' +
        '<div class="form-row"><label>计划会员价</label><input class="input" data-field="pMember" value="' + App.esc(plan.plannedMemberPrice || '') + '" placeholder="留空表示不设" /></div>' +
        '<div class="form-row"><label>计划促销价</label><input class="input" data-field="pDeal" value="' + App.esc(plan.plannedDealPrice || plan.plannedPrice || '') + '" placeholder="留空表示不设" /></div></div>' +
        '<div class="form-row"><label>计划 Coupon</label><input class="input" data-field="pCoupon" value="' + App.esc(plan.plannedCoupon || '') + '" placeholder="例：10% OFF 或 1000 日元，留空表示不设" /></div>' +
        '<div class="grid-2"><div class="form-row"><label>开始日期</label><input class="input" type="date" data-field="pStart" value="' + App.esc(plan.startDate || new Date().toISOString().slice(0,10)) + '" /></div>' +
        '<div class="form-row"><label>结束日期</label><input class="input" type="date" data-field="pEnd" value="' + App.esc(plan.endDate || new Date().toISOString().slice(0,10)) + '" /></div></div>' +
        '<div class="form-row"><label>计划备注</label><textarea class="input" data-field="pNote" rows="2">' + App.esc(plan.note || '') + '</textarea></div>',
      footer: (plan.id ? '<button class="btn danger" data-act="plan.delete" data-id="' + App.esc(plan.id) + '">删除计划</button>' : '') +
        '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn" data-act="plan.save" data-id="' + App.esc(plan.id || '') + '" data-status="draft">保存草稿</button>' +
        '<button class="btn primary" data-act="plan.save" data-id="' + App.esc(plan.id || '') + '" data-status="active">保存并启用</button>' });
  }
  A['plan.save'] = async function (ds) {
    const g = function (n) { const el = document.querySelector('[data-field="' + n + '"]'); return el ? el.value : ''; };
    const asins = Array.prototype.slice.call(document.querySelectorAll('[data-plan-asin]:checked')).map(function (x) { return x.dataset.planAsin; });
    const plan = { id: ds.id || undefined, site: g('pSite'), type: g('pType'), asins,
      originalPrice: g('pOriginal'), plannedMemberPrice: g('pMember'), plannedDealPrice: g('pDeal'),
      plannedCoupon: g('pCoupon'), startDate: g('pStart'), endDate: g('pEnd'), note: g('pNote'),
      status: ds.status, source: 'manual', changeNote: '' };
    const r = await App.call('plan.save', { plan });
    if (r.ok) { App.closeModal(); await App.refresh(); App.render(); App.toast('计划已保存', 'ok'); }
  };
  A['plan.detail'] = async function (ds) {
    const r = await App.call('plan.detail', { id: ds.id });
    if (!r.ok) return;
    const p = r.plan;
    const body = '<dl class="kv"><dt>站点</dt><dd>' + App.esc(p.site) + '</dd><dt>促销类型</dt><dd>' + App.esc(p.type) + '</dd>' +
      '<dt>适用 ASIN</dt><dd>' + App.asinLinkList(p.asins, p.site) + '</dd><dt>原始价格</dt><dd>' + App.esc(p.originalPrice) + '</dd>' +
      '<dt>计划会员价</dt><dd>' + App.esc(p.plannedMemberPrice || '未设置') + '</dd><dt>计划促销价</dt><dd>' + App.esc(p.plannedDealPrice || p.plannedPrice || '未设置') + '</dd>' +
      '<dt>计划 Coupon</dt><dd>' + App.esc(p.plannedCoupon || '未设置') + '</dd><dt>生效时间</dt><dd>' + App.esc(p.startDate) + ' ~ ' + App.esc(p.endDate) + '</dd>' +
      '<dt>状态</dt><dd>' + App.badge(p.status, p.status === 'active' ? 'green' : 'gray') + '</dd><dt>备注</dt><dd>' + App.esc(p.note || '—') + '</dd></dl>' +
      '<div class="sec-title">修改记录</div>' + ((r.history || []).length ? r.history.map(function (h) {
        return '<div class="form-row"><b>' + App.date(h.at) + ' · ' + App.esc(h.action) + '</b><div class="hint">' + App.esc(h.note || '—') + '</div></div>';
      }).join('') : '<div class="hint">暂无修改记录</div>');
    App.modal({ title: '促销计划详情', cls: 'drawer', body, footer:
      '<button class="btn" data-act="modal-close">关闭</button>' +
      '<button class="btn primary" data-act="plan.edit" data-id="' + App.esc(p.id) + '">编辑</button>' +
      (p.status === 'active' ? '<button class="btn" data-act="plan.status" data-id="' + App.esc(p.id) + '" data-status="cancelled">取消</button>' :
        '<button class="btn" data-act="plan.status" data-id="' + App.esc(p.id) + '" data-status="active">启用</button>') });
  };
  A['plan.edit'] = async function (ds) {
    const r = await App.call('plan.detail', { id: ds.id });
    if (r.ok) planForm(r.plan);
  };
  A['plan.status'] = async function (ds) {
    const r = await App.call('plan.status', { id: ds.id, status: ds.status });
    if (r.ok) { App.closeModal(); await App.refresh(); App.render(); App.toast('计划状态已更新', 'ok'); }
  };
  A['plan.delete'] = async function (ds) {
    const r = await App.call('plan.delete', { id: ds.id });
    if (r.ok) { App.closeModal(); await App.refresh(); App.render(); App.toast('计划已删除', 'ok'); }
  };
  A['plan.calendar'] = function () {
    /* 完整月历：真实计划 + 各国节假日 + 亚马逊大促，可切月 */
    if (w.InspectionCalendar) return w.InspectionCalendar.open();
    App.toast('日历组件未加载', 'error');
  };

  /* 异常详情 */
  A['mismatch.detail'] = async function (ds) {
    const r = await App.call('mismatch.detail', { id: ds.id });
    if (!r.ok) return;
    const m = r.mismatch, p = r.plan, s = r.snapshot;
    const f = function (k) { return s && s.fields ? s.fields[k] : null; };
    const v = function (key, label) {
      const x = f(key); if (!x) return '<dt>' + label + '</dt><dd>暂不可获取</dd>';
      return '<dt>' + label + '</dt><dd>' + App.esc(x.status === 'unverified' ? '待核实' : x.status === 'empty' ? '未检测到（接口返回空）' : (typeof x.value === 'object' ? JSON.stringify(x.value) : x.value)) + '</dd>';
    };
    const body = '<div class="notice">' + App.esc(m.description) + '</div><dl class="kv">' +
      '<dt>ASIN / SKU</dt><dd>' + App.asinLinkByAsin(m.asin, m.site, m.asin) + ' / ' + App.esc(m.sku || '—') + '</dd>' +
      '<dt>异常类型</dt><dd>' + App.esc(m.typeLabel) + '</dd>' +
      '<dt>严重程度</dt><dd>' + App.esc(m.severity === 'high' ? '高' : m.severity === 'medium' ? '中' : '低') + '</dd>' +
      '<dt>原计划</dt><dd>' + (p ? (App.esc(p.type) + ' · 计划价 ' + App.esc(p.plannedPrice || p.plannedMemberPrice || '—') + ' · ' + App.asinLinkList(p.asins, p.site)) : '—') + '</dd>' +
      '<dt>计划开始</dt><dd>' + App.esc(m.plannedStart) + '</dd><dt>计划结束</dt><dd>' + App.esc(m.plannedEnd) + '</dd>' +
      '<dt>实际检测时间</dt><dd>' + App.date(m.detectedAt) + '</dd>' +
      '<dt>最后成功核验</dt><dd>' + App.date(m.lastVerifiedAt) + '</dd>' +
      '<dt>数据来源</dt><dd>' + App.esc(m.dataSource || '—') + '</dd>' +
      v('price','实际当前价') + v('memberPrice','实际会员价') + v('coupon','实际 Coupon') + v('deal','实际活动') +
      '<dt>处理状态</dt><dd>' + App.badge(m.status, m.status === '已解决' ? 'green' : m.status === '数据待核实' ? 'orange' : 'red') + '</dd>' +
      '<dt>人工处理记录</dt><dd>' + App.esc(m.handlingNote || '暂无') + '</dd></dl>' +
      '<div class="sec-title">处理</div><div class="form-row"><label>状态</label><select class="input" data-field="mMStatus">' +
      ['待核实','待处理','处理中','已解决','已忽略'].map(function (x) { return '<option ' + (m.status === x ? 'selected' : '') + '>' + x + '</option>'; }).join('') + '</select></div>' +
      '<div class="form-row"><label>处理记录</label><textarea class="input" data-field="mMNote" rows="2">' + App.esc(m.handlingNote || '') + '</textarea></div>';
    App.modal({ title: '异常详情 · ' + m.asin, cls: 'drawer', body, footer:
      '<button class="btn" data-act="modal-close">关闭</button><button class="btn primary" data-act="mismatch.save" data-id="' + App.esc(m.id) + '">保存处理</button>' });
  };
  A['mismatch.save'] = async function (ds) {
    const g = function (n) { const el = document.querySelector('[data-field="' + n + '"]'); return el ? el.value : ''; };
    const r = await App.call('mismatch.update', { id: ds.id, status: g('mMStatus'), note: g('mMNote') });
    if (r.ok) { App.closeModal(); await App.refresh(); App.render(); App.toast('已保存', 'ok'); }
  };

  A['report.today'] = async function () {
    const r = await App.call('report.today', {});
    if (!r.ok) return;
    const rep = r.report;
    const body = '<div class="notice">数据来源：' + App.esc(rep.source) + '；生成时间 ' + App.date(rep.generatedAt) + '。' + App.esc(rep.disclaimer) + '</div>' +
      '<dl class="kv"><dt>监控 ASIN</dt><dd>' + rep.summary.monitored + '</dd><dt>巡检成功</dt><dd>' + rep.summary.success + '</dd>' +
      '<dt>异常数</dt><dd>' + rep.summary.anomalies + '</dd><dt>有效计划</dt><dd>' + rep.summary.activePlans + '</dd>' +
      '<dt>计划不符</dt><dd>' + rep.summary.mismatch + '</dd></dl>' +
      '<div class="sec-title">异常明细</div>' + (rep.anomalies.length ? rep.anomalies.map(function (a) {
        return '<div class="form-row"><b>' + App.asinLinkByAsin(a.asin) + ' · ' + App.esc(a.type) + '</b><div class="hint">' + App.esc(a.description) + '（' + App.esc(a.status) + '）</div></div>';
      }).join('') : '<div class="hint">今日无异常</div>') +
      '<div class="sec-title">AI 建议</div>' + (rep.advice.length ? rep.advice.map(function (a) {
        return '<div class="form-row"><b>' + App.asinLinkByAsin(a.asin) + ' · 优先级' + App.esc(a.priority) + '</b><div class="hint">建议：' + App.esc(a.suggestion) + '</div></div>'; }).join('') : '<div class="hint">无</div>');
    App.modal({ title: '巡检报告 · ' + rep.date, cls: 'wide', body, footer: '<button class="btn" data-act="modal-close">关闭</button>' });
  };

  /* 筛选变更 */
  C.topSearch = function (el) { App.ui.search = el.value; App.render(); };
  C.search = function (el) { App.ui.search = el.value; App.render(); };
  C.site = function (el) { App.ui.site = el.value; App.render(); };
  C.group = function (el) { App.ui.group = el.value; App.render(); };
  C.days = async function (el) {
    const r = await App.call('config.save', { toHandRule: App.state.settings.toHandRule, dateRangeDays: Number(el.value) });
    if (r.ok) { await App.refresh(); App.render(); }
  };
  /* 巡检日期定位：选某一天 → 回看那天的巡检结果、活动与价格。
     选今天＝最近状态；选历史日期＝进入「按日回看」模式（表格显示当天采到的价格/活动/排名）。 */
  C.dayLocate = async function (el) {
    const v = el.value || '';
    App.ui.dayLocate = v;
    App.ui.dayData = null;
    if (!v) return App.render();
    const r = await App.call('inspect.day', { day: v });
    if (r && r.ok) App.ui.dayData = r;
    App.render();
  };
  /* 按日回看模式：把「某一天巡检到的值」套到商品行上（价格/活动/BSR/折扣/券），
     没有当天采集记录的行如实显示「当日无采集」，不拿今天的数据冒充那一天。 */
  App.dayRow = function (p) {
    const d = App.ui.dayData;
    if (!d || !Array.isArray(d.items)) return null;
    return d.items.find(function (x) { return x.asin === p.asin && (!x.site || x.site === p.site); }) || null;
  };
  App.dayMode = function () {
    const d = App.ui.dayData;
    return !!(d && App.ui.dayLocate && !d.isToday);
  };
  C.fMonitor = function (el) { App.ui.monitor = el.value; App.render(); };
  /* 回到最近：清掉日期定位，恢复实时视图 */
  A['locate.clear'] = function () { App.ui.dayLocate = ''; App.ui.dayData = null; App.ui.page = 1; App.render(); };
  C.fAnomaly = function (el) { App.ui.anomaly = el.value; App.render(); };
  C.fPromo = function (el) { App.ui.promo = el.value; App.render(); };
  C.pageSize = function (el) { App.ui.pageSize = Number(el.value); App.ui.page = 1; App.render(); };

  /* ---- 登录身份 ---- */
  function goLogin() {
    App.clearSession();
    if (!w.location || typeof w.location.replace !== 'function') return false;
    w.location.replace('/login.html' + (w.location.search || ''));
    return true;
  }
  /* 有本地会话就向服务端确认一次：会话过期或账号被停用都回登录页 */
  async function bootAuth() {
    const s = App.session();
    if (!s || !s.token) {
      if (goLogin()) return false;
      return true;
    }
    const r = await App.call('auth.me', { token: s.token });
    if (!r.ok) {
      if (goLogin()) return false;
      return true;
    }
    App.user = r.user;
    App.allowedViews = r.user.views || null;
    /* 创作者是独立的平台方身份，不是客户侧的管理员 */
    App.scope = r.user.role === 'creator' ? 'creator' : (r.user.role === 'admin' ? 'admin' : 'ops');
    App.surface = App.scope;
    if (r.user.name) App.setActor(r.user.name);
    return true;
  }
  function paintUser() {
    const chip = document.getElementById('user-chip');
    if (!chip) return;
    const u = App.user || {};
    const name = u.name || '运营团队';
    const first = String(name).slice(0, 1);
    chip.innerHTML = '<span class="avatar">' + App.esc(first) + '</span><span class="chip-name">' + App.esc(name) + '</span><span class="caret">⌄</span>';
    chip.setAttribute('title', (u.title || name) + '（点击可退出登录）');
    const tb = document.querySelector('.top-brand');
    if (tb) tb.textContent = App.scope === 'admin' ? 'AI 运营管理工作台' : '';
  }
  function userMenu() {
    const u = App.user || {};
    const body = '<div class="adm-me"><span class="adm-avatar lg">' + App.esc(String(u.name || '运').slice(0, 1)) + '</span>' +
      '<div><b>' + App.esc(u.name || '运营团队') + '</b><div class="hint">' + App.esc(u.title || '') + '</div></div></div>' +
      '<dl class="kv"><dt>登录邮箱</dt><dd>' + App.esc(u.email || '—') + '</dd>' +
      '<dt>手机号</dt><dd>' + App.esc(u.phone || '—') + '</dd>' +
      '<dt>本次登录</dt><dd>' + App.esc(App.date((App.session() || {}).at)) + '</dd></dl>' +
      '<div class="hint">退出后需要重新输入邮箱或手机号登录。切换账号请先退出。</div>';
    App.modal({ title: '账号', body: body,
      footer: '<button class="btn" data-act="modal-close">关闭</button><button class="btn danger" id="doLogout">退出登录</button>' });
    const btn = document.getElementById('doLogout');
    if (btn) btn.addEventListener('click', doLogout);
  }
  async function doLogout() {
    const s = App.session();
    if (s && s.token) {
      try { await fetch('/api/rpc', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'auth.logout', payload: { token: s.token } }) }); } catch (e) { /* 网络失败也要退出 */ }
    }
    App.clearSession();
    if (w.location && typeof w.location.replace === 'function') {
      w.location.replace('/login.html' + (w.location.search || ''));
    }
  }

  async function boot() {
    /* 先确认登录身份：没有会话直接去登录页，避免把工作台渲染给未登录的人。
       无会话时走同步分支，保证后续初始化（含各页面面板包装）不被推迟。 */
    const s0 = App.session();
    if (!s0 || !s0.token) {
      if (goLogin()) return;
    } else {
      const okAuth = await bootAuth();
      if (!okAuth) return;
      paintUser();
    }
    /* 先给各 Agent 页面挂上右侧对话面板（包装 render，必须在首次 render 前完成） */
    if (w.AgentPanelAuto && w.AgentPanelAuto.init) {
      try { w.AgentPanelAuto.init(); } catch (err) { console.error('agent panel init failed', err); }
    }
    /* 调度中心：把跨 Agent 协作的动作注册到统一动作表 */
    if (w.OrchestratorUI && w.OrchestratorUI.bind) {
      try { w.OrchestratorUI.bind(); } catch (err) { console.error('orchestrator init failed', err); }
    }
    /* 自动化中心：定时任务与推送 */
    if (w.AutomationUI && w.AutomationUI.bind) {
      try { w.AutomationUI.bind(); } catch (err) { console.error('automation init failed', err); }
    }
    /* 选品评分卡 */
    if (w.SelectionScoreUI && w.SelectionScoreUI.bind) {
      try { w.SelectionScoreUI.bind(); } catch (err) { console.error('selection score init failed', err); }
    }
    /* 新品项目管理（六阶段） */
    if (w.LaunchProject && w.LaunchProject.bind) {
      try { w.LaunchProject.bind(); } catch (err) { console.error('launch project init failed', err); }
    }
    /* 新品推广节奏监控 */
    if (w.PromoMonitor && w.PromoMonitor.bind) {
      try { w.PromoMonitor.bind(); } catch (err) { console.error('promo monitor init failed', err); }
    }
    /* 平台管理中心（创作者后台） */
    if (w.PlatformConsole && w.PlatformConsole.bind) {
      try { w.PlatformConsole.bind(); } catch (err) { console.error('platform console init failed', err); }
    }
    document.addEventListener('click', function (e) { handleClick(e).catch(function (err) { App.toast(err.message, 'error'); }); });
    document.addEventListener('change', handleChange);
    if (w.WorkbenchNav && w.WorkbenchNav.mount) w.WorkbenchNav.mount();
    const btn = document.getElementById('btn-notify'); if (btn) btn.addEventListener('click', showNotes);
    const chip = document.getElementById('user-chip'); if (chip) chip.addEventListener('click', userMenu);
    window.addEventListener('hashchange', function () {
      const v = (location.hash || '').replace('#', '').split('?')[0];
      if (v && v !== App.view) navigate(v);
    });
    /* hash 可带查询串（如 #launch?p=xxx），解析视图名时先剥掉，避免被判成未知页面 */
    const initial = (location.hash || '').replace('#', '');
    const initialView = initial.split('?')[0];
    if (initialView) App.view = canonical(initialView);
    /* 管理账号直接访问根地址时落到管理台第一页，不需要手动找入口 */
    if (App.scope === 'admin' && !initial) App.view = 'admin-apps';
    if (App.scope === 'creator' && !initial) App.view = 'admin-roi';
    /* 平台管理中心（admin-roi）只有创作者能进；其它 admin- 页面只给管理员 */
    if (App.view === 'admin-roi' && App.scope !== 'creator') App.view = App.scope === 'admin' ? 'admin-apps' : 'home';
    if (App.view.indexOf('admin-') === 0 && App.view !== 'admin-roi' && App.scope !== 'admin' && App.scope !== 'creator') App.view = 'home';
    await App.refresh();
    if (w.WorkbenchNav && w.WorkbenchNav.paint) w.WorkbenchNav.paint(App.view);
    const t = document.getElementById('view-title');
    if (t) t.textContent = titleOf(App.view);
    const selInit = w.SEL;
    if (selInit && selInit.init && App.view === 'selection') {
      try { await selInit.init(); } catch (e) { console.error('selection init failed', e); }
    }
    const lfInit = w.LaunchFlow;
    if (lfInit && lfInit.init && App.view === 'launch') {
      try { await lfInit.init(); } catch (e) { console.error('launch init failed', e); }
    }
    const AW0 = w.AIWorkbench;
    if (AW0 && AW0.init && App.view === 'ai-assistant') {
      try { await AW0.init(); } catch (e) { console.error('ai workbench init failed', e); }
    }
    const AC0 = w.AppCenter;
    if (AC0 && AC0.init && App.view === 'ai-apps') {
      try { await AC0.init(); } catch (e) { console.error('app center init failed', e); }
    }
    const AL0 = w.AILogsPage;
    if (AL0 && AL0.init && App.view === 'ai-logs') {
      try { await AL0.init(); } catch (e) { console.error('ai logs init failed', e); }
    }
    const KB0 = w.KnowledgeBase;
    if (KB0 && KB0.init && App.view === 'data') {
      try { await KB0.init(); } catch (e) { console.error('knowledge base init failed', e); }
    }
    const CAL0 = w.CalendarPage;
    if (CAL0 && CAL0.init && (App.view === 'calendar' || App.view === 'monitor')) {
      try { await CAL0.init(); } catch (e) { console.error('calendar init failed', e); }
    }
    const DA0 = w.DailyOps;
    if (DA0 && DA0.init && App.view === 'daily') {
      try { await DA0.init(); } catch (e) { console.error('daily ops init failed', e); }
    }
    const BO0 = w.BusinessOps;
    if (BO0 && BO0.init && BO0.PAGES[App.view]) {
      try { await BO0.init(App.view); } catch (e) { console.error('business ops init failed', e); }
    }
    const LG0 = w.ListingGen;
    if (LG0 && LG0.init && App.view === 'listing') {
      try { await LG0.init(); } catch (e) { console.error('listing gen init failed', e); }
    }
    const AN0 = w.AnalyticsPage;
    if (AN0 && AN0.init && App.view === 'analytics') {
      try { await AN0.init(); } catch (e) { console.error('analytics init failed', e); }
    }
    /* 地址栏与当前视图保持一致，直接复制链接给别人也能进同一页。
       注意：hash 可能带查询串（#promo?p=xxx&t=plan），视图名相同就不要覆盖，
       否则会丢掉参数，导致「直达详情」失效。 */
    try {
      const cur = location.hash || '';
      const curView = cur.replace('#', '').split('?')[0];
      const curQuery = cur.indexOf('?') >= 0 ? cur.slice(cur.indexOf('?')) : '';
      if (w.history && w.history.replaceState) {
        if (!curView) {
          w.history.replaceState(null, '', '#' + App.view + curQuery);
        } else if (curView !== App.view) {
          /* 视图变了才改地址，且保留原查询串 */
          w.history.replaceState(null, '', '#' + App.view + curQuery);
        }
        /* 视图相同：一个字都不动 */
      }
    } catch (e) { /* 忽略：不影响渲染 */ }
    /* 管理工作台首屏：先拉真实数据，再渲染页面 */
    if (App.view.indexOf('admin-') === 0 && w.OpsAdmin && w.OpsAdmin.open) {
      try { await w.OpsAdmin.open(App.view); } catch (e) { console.error('ops admin init failed', e); }
    }
    App.render();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})(window);
