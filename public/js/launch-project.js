/* 新品项目管理（六阶段）
 *
 * 页面结构：
 *   列表页：筛选栏 + 项目 × 六阶段矩阵（点箭头展开子任务，点项目名进详情）
 *   详情页：5 页签（工作计划 / 项目目标 / 项目资料 / 工作成果 / 工作记录）
 *
 * 数据全部来自 launchp.* 接口；进度由真实子任务算出，不手填。
 */
(function (w) {
  'use strict';
  const App = w.App;

  const S = {
    booted: false,
    loading: false,
    err: '',
    data: null,            /* 列表数据 */
    filters: { site: '', shop: '', owner: '', state: '' },
    openId: null,          /* 打开的项目 id */
    detail: null,          /* 详情数据 */
    tab: 'plan',
    expanded: {},          /* 展开的子任务：{ projectId_stageKey: true } */
    stageOpen: null,       /* 详情里展开的阶段 */
    fileView: null         /* 正在查看的成果 */
  };

  function arr(x) { return Array.isArray(x) ? x : []; }
  function esc(x) { return App.esc(x); }
  function num(x) { const n = Number(x); return isFinite(n) ? n : 0; }
  function d10(x) { return String(x || '').slice(0, 10); }
  function d516(x) { return String(x || '').replace(/-/g, '/').slice(5, 10); }

  /* ---------------- 列表页 ---------------- */
  function listView() {
    if (S.loading && !S.data) return '<div class="lp-page"><div class="lp-load">正在读取项目…</div></div>';
    if (S.err) {
      return '<div class="lp-page"><div class="lp-err"><b>无法读取项目</b><div>' + esc(S.err) + '</div>' +
        '<button class="btn sm primary" data-act="lp.refresh">重试</button></div></div>';
    }
    const d = S.data || {};
    const rows = arr(d.projects);
    const stages = arr(d.stages);
    const f = d.filters || {};

    return '<div class="lp-page">' +
      '<div class="lp-head"><h1 class="lp-h1">新品项目管理</h1>' +
      '<button class="btn primary" data-act="lp.new">＋ 新建项目</button></div>' +

      /* 筛选 */
      '<div class="lp-filters">' +
      sel('site', S.filters.site, '全部站点', arr(f.sites)) +
      sel('shop', S.filters.shop, '全部店铺', arr(f.shops)) +
      sel('owner', S.filters.owner, '全部负责人', arr(f.owners)) +
      sel('state', S.filters.state, '项目状态', [
        { key: 'completed', name: '已完成' }, { key: 'running', name: '进行中' },
        { key: 'pending', name: '待开始' }, { key: 'delayed', name: '已延期' }
      ]) +
      '</div>' +

      /* 矩阵 */
      (rows.length
        ? '<div class="lp-matrix">' +
          '<div class="lp-mrow lp-mhead">' +
          '<span class="lp-mname">新品项目</span>' +
          stages.map(function (s) { return '<span class="lp-mcell">' + esc(s.name) + '</span>'; }).join('') +
          '<span class="lp-mprog">进度</span></div>' +
          rows.map(function (p) { return matrixRow(p, stages); }).join('') +
          '</div>'
        : '<div class="lp-empty-box"><b>还没有项目</b><div>' + esc(d.note || '点右上角「＋ 新建项目」创建第一个新品项目。') + '</div></div>') +

      /* 图例 */
      '<div class="lp-legend">' +
      '<span><i class="lp-dot done"></i>已完成</span>' +
      '<span><i class="lp-dot running"></i>进行中</span>' +
      '<span><i class="lp-dot pending"></i>待开始</span>' +
      '<span><i class="lp-dot blocked"></i>已延期</span>' +
      '</div>' +
      '<div class="lp-hint">首页布局示意 · 点击箭头展开子任务 · 点击产品名称进入项目详情</div>' +
      '</div>';
  }

  function sel(key, cur, placeholder, opts) {
    return '<select class="lp-sel" data-chg="lp.f.' + key + '">' +
      '<option value="">' + esc(placeholder) + ' ⌄</option>' +
      opts.map(function (o) {
        return '<option value="' + esc(o.key) + '"' + (cur === o.key ? ' selected' : '') + '>' + esc(o.name) + '</option>';
      }).join('') + '</select>';
  }

  /* 一行项目：名称 + 六阶段单元格 + 进度 */
  function matrixRow(p, stages) {
    const isOpen = !!S.expanded[p.id + '_' + (S._rowStage || 'research')];
    const rowKey = p.id + '_row';
    const open = !!S.expanded[rowKey];
    const delayed = arr(p.stages).some(function (s) { return s.status === 'blocked'; });

    return '<div class="lp-mgroup">' +
      '<div class="lp-mrow' + (open ? ' open' : '') + '">' +
      '<span class="lp-mname">' +
      '<button class="lp-arrow" data-act="lp.toggleRow" data-id="' + esc(p.id) + '" title="展开子任务">' +
      (open ? '▾' : '▸') + '</button>' +
      '<span class="lp-pname" data-act="lp.open" data-id="' + esc(p.id) + '">' + esc(p.name) + '</span>' +
      '<small>' + esc(p.siteLabel) + ' · 预计 ' + esc(d516(p.expectLaunch) || '—') + ' 上市' +
      (p.status === 'launched' ? ' · 已上市 ' + esc(d516(p.actualLaunch)) : '') +
      (delayed ? ' · <b class="lp-delayed">已延期</b>' : '') + '</small></span>' +
      arr(p.stages).map(function (s) {
        return '<span class="lp-mcell"><span class="lp-chip ' + esc(s.tone) + '" data-act="lp.openStage" data-id="' + esc(p.id) + '" data-stage="' + esc(s.key) + '">' +
          esc(s.statusLabel) + (s.status !== 'done' && s.finishedAt ? '<i>' + esc(d516(s.finishedAt)) + '</i>' : '') +
          '</span></span>';
      }).join('') +
      '<span class="lp-mprog"><b>' + p.progress + '%</b></span>' +
      '</div>' +
      (open ? rowTasks(p, stages) : '') +
      '</div>';
  }

  /* 展开行：每阶段一列，列出该阶段子任务（可勾选） */
  function rowTasks(p, stages) {
    return '<div class="lp-mrow lp-mtasks">' +
      '<span class="lp-mname"></span>' +
      arr(p.stages).map(function (s) {
        return '<span class="lp-mcell lp-taskcol">' +
          arr(s.tasks).slice(0, 6).map(function (t) {
            const on = t.status === 'done';
            return '<button class="lp-tick' + (on ? ' on' : '') + '" data-act="lp.task" data-id="' + esc(p.id) +
              '" data-stage="' + esc(s.key) + '" data-task="' + esc(t.key) + '" title="' + esc(t.name) + '">' +
              (on ? '✓' : '○') + ' ' + esc(t.name.slice(0, 6)) + '</button>';
          }).join('') +
          (s.total > 6 ? '<span class="lp-more">+' + (s.total - 6) + '</span>' : '') +
          '</span>';
      }).join('') +
      '<span class="lp-mprog"></span></div>';
  }

  /* ---------------- 详情页 ---------------- */
  const TABS = [
    { id: 'plan', name: '工作计划' },
    { id: 'goal', name: '项目目标' },
    { id: 'files', name: '项目资料' },
    { id: 'outputs', name: '工作成果' },
    { id: 'logs', name: '工作记录' }
  ];

  function detailView() {
    const d = S.detail;
    if (!d) return '<div class="lp-page"><div class="lp-load">正在读取项目详情…</div></div>';
    const p = d.project || {};

    return '<div class="lp-page">' +
      '<button class="btn sm lp-back" data-act="lp.back">← 返回项目列表</button>' +
      '<div class="lp-dhead">' +
      '<div><h1 class="lp-h1">' + esc(p.name) + '</h1>' +
      '<p class="lp-dsub">' + esc(p.code) + ' · ' + esc(p.siteLabel) + ' · 预计 ' +
      esc(d10(p.expectLaunch) || '—') + ' 上市' +
      (p.actualLaunch ? ' · <b class="lp-ok">已上市 D0 ' + esc(d10(p.actualLaunch)) + '</b>' : '') + '</p></div>' +
      '<div class="lp-dhead-r">' +
      '<span class="lp-badge ' + (p.status === 'launched' ? 'green' : 'blue') + '">' +
      (p.status === 'launched' ? '已上市' : '筹备中') + '</span>' +
      '<button class="btn sm" data-act="lp.edit" data-id="' + esc(p.id) + '">编辑</button>' +
      (p.status !== 'launched'
        ? '<button class="btn sm primary" data-act="lp.launch" data-id="' + esc(p.id) + '"' +
          (p.canLaunch ? '' : ' disabled title="六大阶段全部完成后才能确认上市"') + '>确认上市</button>'
        : '') +
      '</div></div>' +

      /* 阶段进度条 */
      '<div class="lp-steps">' + arr(p.stages).map(function (s, i) {
        return '<div class="lp-step ' + esc(s.tone) + '">' +
          '<span class="lp-step-n">' + esc(s.code) + '</span>' +
          '<b>' + esc(s.name) + '</b>' +
          '<small>' + esc(s.statusLabel) + ' · ' + s.done + '/' + s.total + '</small></div>' +
          (i < arr(p.stages).length - 1 ? '<i class="lp-step-line"></i>' : '');
      }).join('') + '</div>' +

      '<div class="lp-tabs">' + TABS.map(function (t) {
        return '<button class="' + (S.tab === t.id ? 'on' : '') + '" data-act="lp.tab" data-v="' + t.id + '">' + t.name + '</button>';
      }).join('') + '</div>' +

      '<div class="lp-tabbody">' + tabBody(d, p) + '</div>' +
      '</div>';
  }

  function tabBody(d, p) {
    if (S.tab === 'plan') return planTab(d, p);
    if (S.tab === 'goal') return goalTab(d, p);
    if (S.tab === 'files') return filesTab(d, p);
    if (S.tab === 'outputs') return outputsTab(d, p);
    if (S.tab === 'logs') return logsTab(d, p);
    return '';
  }

  /* 工作计划：阶段表格 + 可展开子任务 */
  function planTab(d, p) {
    return '<div class="lp-table">' +
      '<div class="lp-tr lp-th"><span>工作阶段</span><span>执行工具</span><span>预计完成</span><span>状态</span><span>成果</span></div>' +
      arr(p.stages).map(function (s) {
        const open = S.stageOpen === s.key;
        return '<div class="lp-tr lp-trow' + (open ? ' open' : '') + '">' +
          '<span class="lp-stg"><button class="lp-arrow sm" data-act="lp.stageToggle" data-v="' + esc(s.key) + '">' +
          (open ? '▾' : '▸') + '</button>' + esc(s.name) +
          '<small>' + esc(s.desc) + '</small></span>' +
          '<span>' + esc(s.agent) + '</span>' +
          '<span>' + esc(d516(s.finishedAt) || (s.status === 'done' ? '—' : '—')) + '</span>' +
          '<span><i class="lp-chip ' + esc(s.tone) + '">' + esc(s.statusLabel) + '</i></span>' +
          '<span>' + (s.done > 0
            ? '<button class="lp-link" data-act="lp.outputs" data-stage="' + esc(s.key) + '">' + esc(s.expect.split('、')[0]) + '</button>'
            : '—') + '</span>' +
          '</div>' +
          (open ? stageTasks(p, s) : '');
      }).join('') + '</div>' +
      '<div class="lp-hint">点击阶段前的箭头展开子任务；子任务可自行增删。</div>';
  }

  function stageTasks(p, s) {
    return '<div class="lp-tr lp-tasks">' +
      '<div class="lp-tasklist">' +
      arr(s.tasks).map(function (t) {
        const on = t.status === 'done';
        return '<div class="lp-task' + (on ? ' on' : '') + '">' +
          '<button class="lp-tick' + (on ? ' on' : '') + '" data-act="lp.task" data-id="' + esc(p.id) +
          '" data-stage="' + esc(s.key) + '" data-task="' + esc(t.key) + '">' + (on ? '✓' : '○') + '</button>' +
          '<span>' + esc(t.name) + '</span>' +
          (t.custom ? '<i class="lp-custom">自定义</i>' : '') +
          '<button class="lp-del" data-act="lp.taskDel" data-id="' + esc(p.id) + '" data-stage="' + esc(s.key) +
          '" data-task="' + esc(t.key) + '" title="删除">×</button></div>';
      }).join('') +
      '<div class="lp-addtask">' +
      '<input class="lp-in" id="lpNewTask_' + esc(s.key) + '" placeholder="新增子任务名称" />' +
      '<button class="btn xs" data-act="lp.taskAdd" data-id="' + esc(p.id) + '" data-stage="' + esc(s.key) + '">添加</button>' +
      '</div></div></div>';
  }

  function goalTab(d, p) {
    const g = (d.tabs || {}).goal || {};
    return '<div class="lp-goal">' +
      '<div class="lp-fld"><span>项目目标</span><b>' + esc(g.goal || '未填写') + '</b></div>' +
      '<div class="lp-fld"><span>预计上市</span><b>' + esc(d10(g.expectLaunch) || '—') + '</b></div>' +
      '<div class="lp-fld"><span>实际上市（D0）</span><b>' + esc(d10(g.actualLaunch) || '待确认') + '</b></div>' +
      '<div class="lp-fld"><span>负责人</span><b>' + esc(p.owner || '未指定') + '</b></div>' +
      '<div class="lp-fld"><span>站点 / 店铺</span><b>' + esc(p.siteLabel) + ' / ' + esc(p.shop || '—') + '</b></div>' +
      '<div class="lp-fld"><span>整体进度</span><b>' + p.progress + '%（' + p.doneStages + '/' + p.totalStages + ' 阶段完成）</b></div>' +
      '</div>';
  }

  function filesTab(d, p) {
    const files = arr((d.tabs || {}).files);
    /* 按成果名分组，显示最新版本 */
    const byName = {};
    files.forEach(function (f) {
      const k = f.stageKey + '|' + f.name;
      if (!byName[k] || num(f.version) > num(byName[k].version)) byName[k] = f;
    });
    const list = Object.keys(byName).map(function (k) { return byName[k]; });
    if (!list.length) {
      return '<div class="lp-empty-box"><b>项目文件夹还是空的</b>' +
        '<div>让 Agent 产出成果后会自动归档到这里；同一份成果多次保存会形成新版本。</div></div>';
    }
    return '<div class="lp-files">' + list.map(function (f) {
      const vcount = files.filter(function (x) { return x.name === f.name; }).length;
      return '<div class="lp-file"><span class="lp-file-i">▤</span>' +
        '<div><b>' + esc(f.name) + '</b>' +
        '<small>' + esc(f.source) + ' · v' + num(f.version) + (vcount > 1 ? '（共 ' + vcount + ' 个版本）' : '') +
        ' · ' + esc(d10(f.at)) + '</small></div>' +
        '<button class="lp-link" data-act="lp.ver" data-name="' + esc(f.name) + '" data-stage="' + esc(f.stageKey) + '">查看版本</button>' +
        '</div>';
    }).join('') + '</div>';
  }

  function outputsTab(d, p) {
    const outs = arr((d.tabs || {}).outputs);
    if (!outs.length) return '<div class="lp-empty-box"><b>还没有产出成果</b><div>完成阶段内的子任务后，成果会出现在这里。</div></div>';
    return '<div class="lp-outs">' + outs.map(function (o) {
      const stage = arr(p.stages).find(function (x) { return x.key === o.stageKey; }) || {};
      return '<div class="lp-out">' +
        '<div class="lp-out-h"><b>' + esc(o.stageName) + '</b>' +
        '<i class="lp-chip ' + esc(stage.tone || 'gray') + '">' + esc(stage.statusLabel || '') + '</i></div>' +
        '<div class="lp-out-b"><span>' + esc(o.name) + '</span><small>' + o.pct + '% 完成</small></div>' +
        '<div class="lp-out-f">' +
        (arr(o.files).length
          ? arr(o.files).map(function (f) {
            return '<button class="lp-link" data-act="lp.ver" data-name="' + esc(f.name) + '" data-stage="' + esc(f.stageKey) + '">' +
              esc(f.name) + ' v' + num(f.version) + '</button>';
          }).join('')
          : '<button class="lp-link muted" data-act="lp.outputs" data-stage="' + esc(o.stageKey) + '">待生成</button>') +
        '</div></div>';
    }).join('') + '</div>';
  }

  function logsTab(d, p) {
    const logs = arr((d.tabs || {}).logs);
    if (!logs.length) return '<div class="lp-empty-box"><b>还没有工作记录</b><div>子任务变更、成果保存、确认上市都会记在这里。</div></div>';
    return '<div class="lp-logs">' + logs.map(function (l) {
      return '<div class="lp-log"><span class="lp-log-dot"></span>' +
        '<div><b>' + esc(l.text) + '</b>' +
        '<small>' + esc(l.actor || '我') + ' · ' + esc(String(l.at || '').replace('T', ' ').slice(0, 16)) + '</small></div></div>';
    }).join('') + '</div>' +
      '<div class="lp-addlog"><input class="lp-in" id="lpLogInput" placeholder="补充一条工作记录…" />' +
      '<button class="btn xs" data-act="lp.logAdd" data-id="' + esc(p.id) + '">记录</button></div>';
  }

  /* ---------------- 数据加载 ---------------- */
  async function loadList() {
    S.loading = true;
    if (App.view === 'launch') App.render();
    try {
      const r = await App.call('launchp.list', S.filters, true);
      if (!r || !r.ok) { S.err = (r && r.error) || '读取失败'; }
      else { S.data = r; S.err = ''; }
    } catch (e) { S.err = e.message || '网络异常'; }
    S.loading = false;
    if (App.view === 'launch') App.render();
  }

  async function open(id) {
    S.openId = id;
    S.detail = null;
    S.tab = 'plan';
    S.stageOpen = null;
    if (App.view === 'launch') App.render();
    const r = await App.call('launchp.detail', { id: id }, true);
    if (!r || !r.ok) { App.toast((r && r.error) || '读取项目失败', 'error'); S.openId = null; }
    else S.detail = r;
    if (App.view === 'launch') App.render();
  }

  /* ---------------- 动作 ---------------- */
  function bind() {
    w.Views = w.Views || {};
    w.Views.actions = w.Views.actions || {};
    const A = (w.Views.actions.lp = w.Views.actions.lp || w.Views.actions.launch || {});

    A['lp.refresh'] = function () { return loadList(); };

    A['lp.new'] = function () {
      App.modal({
        title: '新建新品项目',
        body: '<div class="lp-form">' +
          '<label>新品名称 *</label><input id="npName" class="au-in" placeholder="例如：EJoy Uni S USB 麦克风" />' +
          '<label>项目编号</label><input id="npCode" class="au-in" placeholder="留空自动生成" />' +
          '<label>站点</label><select id="npSite" class="au-in">' +
          [['JP', '日本站'], ['US', '美国站'], ['DE', '德国站'], ['UK', '英国站']].map(function (x) {
            return '<option value="' + x[0] + '">' + x[1] + '</option>';
          }).join('') + '</select>' +
          '<label>店铺</label><input id="npShop" class="au-in" placeholder="例如：主店" />' +
          '<label>负责人</label><input id="npOwner" class="au-in" placeholder="姓名" />' +
          '<label>预计上市日期</label><input id="npDate" class="au-in" type="date" />' +
          '<label>项目目标（可选）</label><input id="npGoal" class="au-in" placeholder="例如：首月 300 单，ACoS ≤ 25%" />' +
          '</div>',
        footer: '<button class="btn" data-act="modal-close">取消</button>' +
          '<button class="btn primary" data-act="lp.create">创建项目</button>'
      });
    };

    A['lp.create'] = async function () {
      const g = function (id) { const el = document.getElementById(id); return el ? el.value : ''; };
      const r = await App.call('launchp.create', {
        name: g('npName'), code: g('npCode'), site: g('npSite'), shop: g('npShop'),
        owner: g('npOwner'), expectLaunch: g('npDate'), goal: g('npGoal')
      }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '创建失败', 'error');
      App.closeModal();
      App.toast('已创建：' + r.project.name);
      await loadList();
      return open(r.project.id);
    };

    A['lp.toggleRow'] = function (ds) {
      const k = ds.id + '_row';
      S.expanded[k] = !S.expanded[k];
      App.render();
    };
    A['lp.open'] = function (ds) { return open(ds.id); };
    /* 点矩阵里的阶段胶囊 → 进详情并直接展开该阶段 */
    A['lp.openStage'] = function (ds) {
      S.stageOpen = ds.stage;
      return open(ds.id);
    };
    A['lp.back'] = function () { S.openId = null; S.detail = null; return loadList(); };
    A['lp.tab'] = function (ds) { S.tab = ds.v; App.render(); };
    A['lp.stageToggle'] = function (ds) { S.stageOpen = S.stageOpen === ds.v ? null : ds.v; App.render(); };

    /* 勾选/取消子任务 */
    A['lp.task'] = async function (ds) {
      const cur = findTask(ds);
      const next = cur === 'done' ? 'pending' : 'done';
      const r = await App.call('launchp.task.set', {
        id: ds.id, stageKey: ds.stage, taskKey: ds.task, status: next
      }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '更新失败', 'error');
      if (S.openId) return open(S.openId);
      return loadList();
    };

    function findTask(ds) {
      /* 从当前数据里找任务当前状态 */
      const src = S.detail && S.detail.project ? [S.detail.project] : arr((S.data || {}).projects);
      const p = src.find(function (x) { return x.id === ds.id; });
      if (!p) return 'pending';
      const sg = arr(p.stages).find(function (x) { return x.key === ds.stage; });
      const t = sg && arr(sg.tasks).find(function (x) { return x.key === ds.task; });
      return t ? t.status : 'pending';
    }

    A['lp.taskAdd'] = async function (ds) {
      const el = document.getElementById('lpNewTask_' + ds.stage);
      const name = el ? el.value : '';
      const r = await App.call('launchp.task.add', { id: ds.id, stageKey: ds.stage, name: name }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '添加失败', 'error');
      App.toast('已添加子任务');
      return open(ds.id);
    };

    A['lp.taskDel'] = async function (ds) {
      const r = await App.call('launchp.task.del', { id: ds.id, stageKey: ds.stage, taskKey: ds.task }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '删除失败', 'error');
      return open(ds.id);
    };

    A['lp.outputs'] = function (ds) { S.tab = 'outputs'; S.stageOpen = ds.stage; App.render(); };

    A['lp.ver'] = async function (ds) {
      const r = await App.call('launchp.file.versions', { id: S.openId, name: ds.name, stage: ds.stage }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '读取版本失败', 'error');
      App.modal({
        title: '成果版本 · ' + ds.name,
        body: '<div class="lp-vers">' + arr(r.versions).map(function (v, i) {
          return '<div class="lp-ver' + (i === 0 ? ' latest' : '') + '">' +
            '<b>v' + num(v.version) + (i === 0 ? ' · 最新' : '') + '</b>' +
            '<small>' + esc(v.by || 'Agent') + ' · ' + esc(String(v.at || '').replace('T', ' ').slice(0, 16)) + '</small>' +
            '<p>' + esc(String(v.content || '').slice(0, 300) || '（无正文）') + '</p></div>';
        }).join('') + '</div>',
        footer: '<button class="btn" data-act="modal-close">关闭</button>'
      });
    };

    A['lp.logAdd'] = async function (ds) {
      const el = document.getElementById('lpLogInput');
      const text = el ? el.value : '';
      const r = await App.call('launchp.log.add', { id: ds.id, text: text }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '记录失败', 'error');
      return open(ds.id);
    };

    A['lp.launch'] = function (ds) {
      App.modal({
        title: '确认正式上市',
        body: '<div class="lp-form"><p style="font-size:12px;color:#6B628F;line-height:1.8">' +
          '完成上市准备后，由负责人确认实际上市日期。确认后项目转为「已上市」，并记录 D0。' +
          'D0 是后续 7/14/30 天推广监控的起点。</p>' +
          '<label>实际上市日期（D0）</label>' +
          '<input id="lcdDate" class="au-in" type="date" value="' + esc(new Date().toISOString().slice(0, 10)) + '" />' +
          '</div>',
        footer: '<button class="btn" data-act="modal-close">取消</button>' +
          '<button class="btn primary" data-act="lp.launchDo" data-id="' + esc(ds.id) + '">确认上市</button>'
      });
    };
    A['lp.launchDo'] = async function (ds) {
      const el = document.getElementById('lcdDate');
      const r = await App.call('launchp.confirmLaunch', { id: ds.id, date: el ? el.value : '' }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '确认失败', 'error');
      App.closeModal();
      App.toast('已确认上市，D0 = ' + r.d0);
      return open(ds.id);
    };

    A['lp.edit'] = function (ds) {
      const p = (S.detail && S.detail.project) || {};
      App.modal({
        title: '编辑项目',
        body: '<div class="lp-form">' +
          '<label>新品名称</label><input id="epName" class="au-in" value="' + esc(p.name || '') + '" />' +
          '<label>店铺</label><input id="epShop" class="au-in" value="' + esc(p.shop || '') + '" />' +
          '<label>负责人</label><input id="epOwner" class="au-in" value="' + esc(p.owner || '') + '" />' +
          '<label>预计上市</label><input id="epDate" class="au-in" type="date" value="' + esc(p.expectLaunch || '') + '" />' +
          '<label>项目目标</label><input id="epGoal" class="au-in" value="' + esc(p.goal || '') + '" />' +
          '</div>',
        footer: '<button class="btn" data-act="modal-close">取消</button>' +
          '<button class="btn primary" data-act="lp.editDo" data-id="' + esc(ds.id) + '">保存</button>'
      });
    };
    A['lp.editDo'] = async function (ds) {
      const g = function (id) { const el = document.getElementById(id); return el ? el.value : ''; };
      const r = await App.call('launchp.update', {
        id: ds.id, name: g('epName'), shop: g('epShop'), owner: g('epOwner'),
        expectLaunch: g('epDate'), goal: g('epGoal')
      }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
      App.closeModal();
      App.toast('已保存');
      return open(ds.id);
    };
  }

  /* ---------------- 注册 ---------------- */
  w.Views = w.Views || {};
  w.Views['launch'] = function () {
    return S.openId ? detailView() : listView();
  };
  w.Views.bind = w.Views.bind || {};
  w.Views.bind['launch'] = function () {
    /* 支持 /#launch?p=项目id 直达详情（方便从通知/链接跳进来） */
    try {
      var q = (location.hash.split('?')[1] || '');
      var pid = new URLSearchParams(q).get('p');
      if (pid && S.openId !== pid && !S._opening) {
        S._opening = true;
        open(pid).then(function () { S._opening = false; });
        return;
      }
    } catch (e) { /* 忽略 */ }
    if (S.loading) return;
    if (S.openId) return;
    if (S.data) return;
    loadList();
  };

  w.LaunchProject = { bind: bind, loadList: loadList, open: open, S: S };
})(window);
