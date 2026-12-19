/* 新品工作流 · 12 阶段上市工作台
 * 定位：新品开发助手的项目工作台。不重复实现各助手能力，
 *       只把「立项 → 调研 → 定位利润 → 资料合规 → 关键词 → Listing → 备货 → 广告 → 站外 → 审核 → 上架 → 复盘」
 *       串起来，并如实显示每个阶段的真实状态与成果来源。
 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  Views.changes = Views.changes || {};

  const L = {
    list: null, detail: null, activeId: '', tab: 'flow', stageKey: '',
    loading: false, detailLoading: false, err: ''
  };
  w.LaunchFlow = L;

  const TABS = [
    { key: 'flow', label: '上市工作流' },
    { key: 'info', label: '项目资料' },
    { key: 'output', label: '工作成果' },
    { key: 'monitor', label: '推广监控' },
    { key: 'log', label: '工作记录' }
  ];

  /* 阶段 → 对应助手页面 */
  const AGENT_VIEW = {
    research: { view: 'selection', label: '打开选品工作台' },
    positioning: { view: 'selection', label: '打开选品工作台' },
    facts: { view: 'listing', label: '打开 Listing 生成专家' },
    keywords: { view: 'keyword-ops', label: '打开关键词监控助手' },
    listing: { view: 'listing', label: '打开 Listing 生成专家' },
    stock: { view: 'inventory', label: '打开供应链助手' },
    ads: { view: 'analytics', label: '打开广告优化助手' },
    offsite: { view: 'ai-assistant', label: '打开 AI 总司令' },
    readiness: { view: 'listing', label: '打开 Listing 审核' },
    launch: { view: 'monitor', label: '打开 我的 ASIN 巡检' },
    review: { view: 'ai-assistant', label: '打开 AI 总司令' },
    intake: null
  };

  const esc = function (v) { return App.esc(v); };
  function arr(x) { return Array.isArray(x) ? x : []; }
  function money(v, cur) {
    if (v === null || v === undefined || v === '') return '—';
    const sym = cur === 'JPY' ? '¥' : cur === 'EUR' ? '€' : cur === 'GBP' ? '£' : '$';
    return sym + Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  function pct(v) {
    if (v === null || v === undefined || v === '') return '—';
    const n = Number(v);
    if (!isFinite(n)) return '—';
    return (n <= 1 ? n * 100 : n).toFixed(1) + '%';
  }

  /* ---------------- 数据 ---------------- */
  async function loadList() {
    if (L.loading) return;
    L.loading = true;
    const r = await App.call('launch.list', {});
    L.loading = false;
    if (!r || !r.ok) { L.err = (r && r.error) || '加载失败'; App.renderIf('launch'); return; }
    L.err = '';
    L.list = r;
    const ids = r.projects.map(function (p) { return p.id; });
    if (!L.activeId || ids.indexOf(L.activeId) < 0) L.activeId = ids[0] || '';
    if (L.activeId) await loadDetail(L.activeId, true);
    App.renderIf('launch');
  }

  async function loadDetail(id, quiet) {
    if (!id) { L.detail = null; return; }
    L.detailLoading = true;
    const r = await App.call('launch.get', { id: id });
    L.detailLoading = false;
    if (r && r.ok) {
      L.detail = r;
      if (!L.stageKey || !arr(r.stages).some(function (s) { return s.key === L.stageKey; })) {
        const cur = r.project && r.project.currentStage;
        L.stageKey = cur ? cur.key : (arr(r.stages)[0] || {}).key || '';
      }
    } else {
      L.detail = null;
      if (!quiet) App.toast((r && r.error) || '读取项目失败', 'error');
    }
    if (w.AgentBrief) w.AgentBrief.setProject('launch', id);
    App.renderIf('launch');
  }

  function ensure() {
    if (!L.list && !L.loading) loadList();
  }

  /* ---------------- 头部 ---------------- */
  function head(hasProject) {
    return '<div class="ln-head">' +
      '<div class="ln-head-l">' +
      '<div class="ln-crumb">项目管理 <i>›</i> 新品工作流</div>' +
      '<h1 class="ln-title">新品工作流</h1>' +
      '<p class="ln-sub">从新品立项到上市推广的全流程协同管理 · 12 个阶段由对应 AI 助手接力完成，不重复录入资料</p>' +
      '</div>' +
      '<div class="ln-head-actions">' +
      '<button class="btn" data-act="launch.help">？ 阶段说明</button>' +
      (hasProject ? '<button class="btn" data-act="launch.export">↓ 导出阶段表</button>' : '') +
      '<button class="btn primary" data-act="launch.new">＋ 新建新品</button>' +
      '</div></div>';
  }

  function statsRow(st) {
    const cells = [
      { k: 'total', label: '新品项目', sub: '全部', tone: '' },
      { k: 'preparing', label: '准备中', sub: '上市前', tone: 'blue' },
      { k: 'promoting', label: '推广中', sub: '上市 30 天内', tone: 'purple' },
      { k: 'closed', label: '已结项', sub: '上市满 30 天', tone: 'green' }
    ];
    return '<div class="ln-stats">' + cells.map(function (c) {
      return '<div class="ln-stat">' +
        '<div class="ln-stat-v">' + (st[c.k] || 0) + '</div>' +
        '<div class="ln-stat-l">' + c.label + '<span>' + c.sub + '</span></div>' +
        '</div>';
    }).join('') + (st.demo ? '<div class="ln-demo-tip">含 ' + st.demo + ' 个演示项目（模拟数据）' +
      '<button class="link" data-act="launch.demo.clear">清除</button></div>' : '') + '</div>';
  }

  /* ---------------- 项目切换 ---------------- */
  function projectBar(d) {
    const p = L.detail && L.detail.project;
    const opts = d.projects.map(function (x) {
      return '<option value="' + esc(x.id) + '"' + (x.id === L.activeId ? ' selected' : '') + '>' +
        esc(x.code + ' · ' + x.name) + '　' + esc(x.siteName) + '</option>';
    }).join('');
    const cards = d.projects.slice(0, 6).map(function (x) {
      const on = x.id === L.activeId;
      return '<button class="ln-pcard' + (on ? ' on' : '') + '" data-act="launch.pick" data-id="' + esc(x.id) + '">' +
        '<div class="ln-pcard-h"><b>' + esc(x.name) + '</b>' +
        (x.demo ? '<span class="ln-demo">演示</span>' : '') + '</div>' +
        '<div class="ln-pcard-m">' + esc(x.code) + ' · ' + esc(x.siteName) +
        (x.targetDate ? ' · 上市 ' + esc(x.targetDate) : '') + '</div>' +
        '<div class="ln-pcard-prog"><i style="width:' + x.progress.pct + '%"></i></div>' +
        '<div class="ln-pcard-f"><span class="ln-phase tone-' + phaseTone(x.phase) + '">' + esc(x.phase) + '</span>' +
        '<span class="ln-pct">' + x.progress.pct + '%</span></div>' +
        '</button>';
    }).join('');
    return '<div class="ln-bar">' +
      '<div class="ln-bar-l"><span class="ln-bar-t">新品项目</span>' +
      '<select class="brief-sel ln-sel" data-field="lnProject">' + opts + '</select>' +
      (p && p.code ? '<span class="ln-bar-code">' + esc(p.code) + '</span>' : '') + '</div>' +
      '<div class="ln-bar-r">' + cards + '</div>' +
      '</div>';
  }
  function phaseTone(p) {
    return p === '推广中' ? 'purple' : p === '已结项' ? 'green' : 'blue';
  }

  /* ---------------- Tab ---------------- */
  function tabs(counts) {
    return '<div class="ln-tabs">' + TABS.map(function (t) {
      const n = counts && counts[t.key];
      return '<button class="ln-tab' + (L.tab === t.key ? ' on' : '') + '" data-act="launch.tab" data-tab="' + t.key + '">' +
        t.label + (n !== undefined && n !== null ? '<em>' + n + '</em>' : '') + '</button>';
    }).join('') + '</div>';
  }

  /* ---------------- 上市工作流 ---------------- */
  function flow(c) {
    const ss = arr(c.stages);
    const rows = ss.map(function (s) {
      const on = s.key === L.stageKey;
      const art = s.artifact;
      return '<tr class="ln-row' + (on ? ' on' : '') + '" data-act="launch.stage" data-key="' + esc(s.key) + '">' +
        '<td><div class="ln-stage"><span class="ln-code">' + esc(s.code) + '</span>' +
        '<div><b>' + esc(s.name) + '</b>' +
        (s.optional ? '<span class="ln-mini">可选</span>' : '') +
        (s.gate ? '<span class="ln-mini gate">关卡</span>' : '') +
        (s.manual ? '<span class="ln-mini">人工</span>' : '') + '</div></div></td>' +
        '<td><span class="ln-agent">' + esc(s.agent) + '</span></td>' +
        '<td>' + App.badge(s.statusLabel, s.tone) + '</td>' +
        '<td>' + (art ? '<span class="ln-art">' + esc(art.label) + '</span>' +
          (art.detail ? '<div class="ln-art-d">' + esc(art.detail) + '</div>' : '') : '<span class="ln-none">—</span>') + '</td>' +
        '</tr>';
    }).join('');

    const cur = ss.find(function (s) { return s.key === L.stageKey; }) || ss[0];
    const parallel = arr(L.list.parallel);
    return '<div class="card ln-card">' +
      '<div class="ln-card-h"><span class="ln-card-t">上市工作流</span>' +
      '<span class="hint">12 个阶段 · 按依赖推进，4 组阶段可并行</span></div>' +
      '<div class="tbl-wrap"><table class="tbl ln-tbl"><thead><tr>' +
      '<th style="width:34%">工作阶段</th><th style="width:20%">执行助手</th><th style="width:14%">状态</th><th>成果</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
      (parallel.length ? '<div class="ln-parallel">' + parallel.map(function (g) {
        return '<div class="ln-parallel-row"><span class="ln-parallel-i">⤳</span><b>' +
          g.keys.map(function (k) {
            const s = ss.find(function (x) { return x.key === k; });
            return s ? s.short : k;
          }).join(' + ') + '</b><span>' + esc(g.note) + '</span></div>';
      }).join('') + '</div>' : '') +
      '</div>' + stageDetail(cur);
  }

  function stageDetail(s) {
    if (!s) return '';
    const goto = AGENT_VIEW[s.key];
    const doneLike = s.status === 'done';
    return '<div class="card ln-detail">' +
      '<div class="ln-detail-h"><span class="ln-detail-t">' + esc(s.code) + ' ' + esc(s.name) + ' · 阶段详情</span>' +
      App.badge(s.statusLabel, s.tone) + '</div>' +
      '<div class="ln-detail-grid">' +
      '<div><label>执行助手</label><b>' + esc(s.agent) + '</b></div>' +
      '<div><label>预期交付</label><b>' + esc(s.deliverable) + '</b></div>' +
      '<div><label>当前状态</label><b>' + esc(s.statusLabel) + (s.at ? '<span class="hint"> · ' + esc(App.date(s.at)) + '</span>' : '') + '</b></div>' +
      '<div><label>数据来源</label><b>' + esc(s.source || '—') + '</b></div>' +
      '</div>' +
      (s.note ? '<div class="ln-note ' + (s.status === 'missing' || s.status === 'blocked' ? 'warn' : '') + '">' + esc(s.note) + '</div>' : '') +
      (s.artifact ? '<div class="ln-detail-art"><span>已产出</span><b>' + esc(s.artifact.label) + '</b>' +
        (s.artifact.detail ? '<em>' + esc(s.artifact.detail) + '</em>' : '') + '</div>' : '') +
      '<div class="ln-detail-btns">' +
      (goto ? '<button class="btn sm primary" data-act="launch.goto" data-view="' + esc(goto.view) + '">' + esc(goto.label) + ' →</button>' : '') +
      (doneLike && s.manual ? '<button class="btn sm" data-act="launch.stage.set" data-key="' + esc(s.key) + '" data-status="auto">撤销人工标记</button>' : '') +
      (!doneLike && s.status !== 'skipped' ? '<button class="btn sm" data-act="launch.stage.set" data-key="' + esc(s.key) + '" data-status="done">标记为已完成</button>' : '') +
      (s.status === 'skipped' ? '<button class="btn sm" data-act="launch.stage.set" data-key="' + esc(s.key) + '" data-status="pending">启用该阶段</button>' : '') +
      (s.status === 'blocked' ? '<button class="btn sm" data-act="launch.stage.set" data-key="' + esc(s.key) + '" data-status="pending">解除受阻</button>' : '') +
      '<button class="btn sm ghost" data-act="launch.design" data-key="' + esc(s.key) + '">阶段详细设计</button>' +
      '</div></div>';
  }

  /* ---------------- 项目资料 ---------------- */
  function info(c) {
    const p = c.project;
    const cur = p.currency;
    const field = function (label, key, val, opt) {
      opt = opt || {};
      if (opt.select) {
        return '<div class="ln-f"><label>' + label + '</label><select class="input" data-ln="' + key + '">' +
          opt.select.map(function (o) {
            return '<option value="' + esc(o[0]) + '"' + (String(val) === String(o[0]) ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
          }).join('') + '</select></div>';
      }
      return '<div class="ln-f"><label>' + label + '</label><div class="ln-fw">' +
        '<input class="input" type="' + (opt.type || 'text') + '" data-ln="' + key + '" value="' +
        esc(val === null || val === undefined ? '' : val) + '" placeholder="' + esc(opt.ph || '') + '" />' +
        (opt.unit ? '<span class="ln-unit">' + esc(opt.unit) + '</span>' : '') + '</div></div>';
    };
    const sites = arr(L.list.sites).map(function (s) { return [s.key, s.name]; });
    const sts = arr(L.list.productStatus).map(function (s) { return [s, s]; });
    const selOpts = [['', '不关联']].concat(arr(L.list.selectionTasks).map(function (t) { return [t.id, t.name]; }));
    const lgOpts = [['', '不关联']].concat(arr(L.list.listingProjects).map(function (t) { return [t.id, t.name]; }));

    return '<div class="card ln-card">' +
      '<div class="ln-card-h"><span class="ln-card-t">项目资料</span>' +
      '<span class="hint">产品已存在于企业产品库或已有调研成果时，直接关联复用，不需要重复填写</span>' +
      '<div class="ln-card-tools"><button class="btn sm primary" data-act="launch.save">保存资料</button></div></div>' +
      '<div class="ln-groups">' +
      '<section class="ln-group"><h4>产品信息</h4><div class="ln-fgrid">' +
      field('产品名称', 'name', p.name, { ph: '如：EJoy Uni S USB 麦克风' }) +
      field('型号', 'model', p.model) +
      field('SKU', 'sku', p.sku) +
      field('品牌', 'brand', p.brand) +
      field('类目', 'category', p.category, { ph: '如：乐器/麦克风' }) +
      '</div></section>' +
      '<section class="ln-group"><h4>销售市场</h4><div class="ln-fgrid">' +
      field('目标站点', 'site', p.site, { select: sites }) +
      field('目标店铺', 'shop', p.shop) +
      '</div></section>' +
      '<section class="ln-group"><h4>项目计划</h4><div class="ln-fgrid">' +
      field('预计上市时间', 'targetDate', p.targetDate, { type: 'date' }) +
      field('实际上市时间', 'launchDate', p.launchDate, { type: 'date' }) +
      field('项目负责人', 'owner', p.owner) +
      field('产品状态', 'productStatus', p.productStatus, { select: sts }) +
      '</div></section>' +
      '<section class="ln-group"><h4>经营目标</h4><div class="ln-fgrid">' +
      field('目标售价', 'targets.price', p.targets.price, { type: 'number', unit: cur }) +
      field('目标销量', 'targets.units', p.targets.units, { type: 'number', unit: '件' }) +
      field('目标利润率', 'targets.margin', p.targets.margin === null || p.targets.margin === undefined ? '' : (Number(p.targets.margin) <= 1 ? Math.round(Number(p.targets.margin) * 1000) / 10 : p.targets.margin), { type: 'number', unit: '%' }) +
      '</div></section>' +
      '<section class="ln-group"><h4>成本信息</h4><div class="ln-fgrid">' +
      field('采购成本', 'costs.purchase', p.costs.purchase, { type: 'number', unit: 'CNY' }) +
      field('包装成本', 'costs.packaging', p.costs.packaging, { type: 'number', unit: 'CNY' }) +
      field('物流成本', 'costs.logistics', p.costs.logistics, { type: 'number', unit: 'CNY' }) +
      '</div></section>' +
      '<section class="ln-group"><h4>推广资源</h4><div class="ln-fgrid">' +
      field('广告预算', 'budget.ads', p.budget.ads, { type: 'number', unit: cur }) +
      field('站外推广预算', 'budget.offsite', p.budget.offsite, { type: 'number', unit: cur }) +
      '<div class="ln-f"><label>是否启用站外推广</label><select class="input" data-ln="offsite">' +
      '<option value=""' + (!p.offsite ? ' selected' : '') + '>不启用（可选阶段）</option>' +
      '<option value="1"' + (p.offsite ? ' selected' : '') + '>启用</option></select></div>' +
      '</div></section>' +
      '<section class="ln-group"><h4>关联已有成果</h4><div class="ln-fgrid">' +
      field('选品任务（阶段 02 / 03 / 05）', 'link.selectionTaskId', p.link.selectionTaskId, { select: selOpts }) +
      field('Listing 项目（阶段 04 / 06 / 10）', 'link.listingProjectId', p.link.listingProjectId, { select: lgOpts }) +
      '</div><div class="ln-hint">关联后，阶段状态与成果会自动从这些真实记录里读取，不再重复生产。</div></section>' +
      '</div></div>';
  }

  /* ---------------- 工作成果 ---------------- */
  function output(c) {
    const list = arr(c.artifacts);
    if (!list.length) {
      return '<div class="card ln-card"><div class="ln-empty">' +
        '<div class="ln-empty-t">这个新品还没有可交付的阶段成果</div>' +
        '<div class="ln-empty-s">完成阶段后，成果会自动汇总到这里；已在选品任务或 Listing 项目里产出的成果，关联后会直接出现。</div>' +
        '<div class="ln-empty-b">' +
        '<button class="btn sm" data-act="launch.goto" data-view="selection">去选品工作台</button>' +
        '<button class="btn sm" data-act="launch.goto" data-view="listing">去 Listing 生成专家</button>' +
        '</div></div></div>';
    }
    const groups = {};
    list.forEach(function (a) { (groups[a.stageCode] = groups[a.stageCode] || []).push(a); });
    return Object.keys(groups).sort().map(function (code) {
      const items = groups[code];
      return '<div class="card ln-card"><div class="ln-card-h">' +
        '<span class="ln-card-t"><span class="ln-code">' + esc(code) + '</span> ' + esc(items[0].stageName) + '</span>' +
        '<span class="hint">' + items.length + ' 份成果 · 执行：' + esc(items[0].agent) + '</span></div>' +
        '<div class="ln-outs">' + items.map(function (a) {
          return '<div class="ln-out">' +
            '<div class="ln-out-h"><b>' + esc(a.label) + '</b>' +
            (a.at ? '<span class="ln-out-t">' + esc(App.date(a.at)) + '</span>' : '') + '</div>' +
            (a.detail ? '<div class="ln-out-d">' + esc(a.detail) + '</div>' : '') +
            (a.source ? '<div class="ln-out-s">来源：' + esc(a.source) + '</div>' : '') +
            '</div>';
        }).join('') + '</div></div>';
    }).join('');
  }

  /* ---------------- 推广监控 ---------------- */
  function monitor(c) {
    const m = c.monitor || {};
    const p = c.project;
    if (!m.base) {
      return '<div class="card ln-card"><div class="ln-empty">' +
        '<div class="ln-empty-t">还没有上市日期，排不出推广节奏</div>' +
        '<div class="ln-empty-s">在「项目资料」填写预计上市时间或实际上市时间后，这里会按 D-14 → D30 生成推广节奏与监控指标。</div>' +
        '<div class="ln-empty-b"><button class="btn sm" data-act="launch.tab" data-tab="info">去填上市时间</button></div>' +
        '</div></div>';
    }
    const dayLabel = m.dayOffset === null ? '—' :
      (m.dayOffset < 0 ? ('距上市 ' + (-m.dayOffset) + ' 天') :
        (m.dayOffset === 0 ? '今天上市' : ('上市第 ' + m.dayOffset + ' 天')));
    const phases = arr(m.phases).map(function (x) {
      return '<div class="ln-phase-card' + (x.active ? ' on' : '') + (x.passed ? ' passed' : '') + '">' +
        '<div class="ln-phase-h"><b>' + esc(x.name) + '</b><span>' + esc(x.range) + '</span></div>' +
        '<div class="ln-phase-f">' + esc(x.focus) + '</div>' +
        (x.active ? '<div class="ln-phase-now">当前阶段</div>' : '') + '</div>';
    }).join('');

    const metrics = arr(m.metrics).map(function (x) {
      return '<div class="ln-metric' + (x.value === null ? ' na' : '') + '">' +
        '<div class="ln-metric-l">' + esc(x.label) + '</div>' +
        '<div class="ln-metric-v">' + (x.value === null ? '—' : esc(x.value)) +
        (x.target !== null && x.target !== undefined ? '<i>目标 ' + esc(x.target) + '</i>' : '') + '</div>' +
        '<div class="ln-metric-n">' + esc(x.value === null ? x.note : '') + '</div>' +
        '</div>';
    }).join('');

    const sources = arr(m.missingSources).map(function (s) {
      return '<div class="ln-src-row"><b>' + esc(s.name) + '</b><span>需要：' + esc(s.need) + '</span></div>';
    }).join('');

    const plan = m.plan;
    const planBlock = plan ? '<div class="ln-plan"><div class="ln-plan-h"><b>30 天推广监控计划</b>' +
      '<span class="hint">生成于 ' + esc(App.date(plan.createdAt)) + '</span></div>' +
      '<div class="ln-plan-rows">' + arr(plan.phases).map(function (x) {
        return '<div class="ln-plan-row"><span class="ln-plan-n">' + esc(x.name) + '</span>' +
          '<span class="ln-plan-d">' + esc(x.from) + ' → ' + esc(x.to) + '</span>' +
          '<span class="ln-plan-f">' + esc(x.focus) + '</span>' +
          App.badge(x.status || '待启用', x.status === '已启用' ? 'green' : 'gray') + '</div>';
      }).join('') + '</div>' +
      '<div class="ln-note">' + esc(plan.note || '') + '</div></div>'
      : '<button class="btn sm primary" data-act="launch.monitor.plan">生成 30 天监控计划</button>';

    return '<div class="card ln-card">' +
      '<div class="ln-card-h"><span class="ln-card-t">新品推广节奏</span>' +
      '<span class="hint">基准日 ' + esc(m.base) + ' · 当前 ' + esc(dayLabel) +
      (m.phase ? (' · ' + esc(m.phase.name)) : '') + '</span></div>' +
      '<div class="ln-phases">' + phases + '</div></div>' +
      '<div class="card ln-card"><div class="ln-card-h"><span class="ln-card-t">新品推广表现</span>' +
      '<span class="hint">目标来自项目立项信息；实际值需要报表数据源</span></div>' +
      '<div class="ln-metrics">' + metrics + '</div>' +
      '<div class="ln-src"><div class="ln-src-h">还没接入的数据源</div>' + sources + '</div>' +
      '<div class="ln-plan-wrap">' + planBlock + '</div></div>';
  }

  /* ---------------- 工作记录 ---------------- */
  function logTab(c) {
    const rows = arr(c.log);
    if (!rows.length) return '<div class="card ln-card"><div class="ln-empty">' +
      '<div class="ln-empty-t">还没有操作记录</div>' +
      '<div class="ln-empty-s">立项、阶段标记、资料修改、监控计划生成都会留痕，便于交接和复盘。</div></div></div>';
    return '<div class="card ln-card"><div class="ln-card-h"><span class="ln-card-t">工作记录</span>' +
      '<span class="hint">共 ' + rows.length + ' 条</span></div><div class="ln-logs">' +
      rows.map(function (x) {
        return '<div class="ln-log"><span class="ln-log-t">' + esc(App.date(x.at)) + '</span>' +
          '<span class="ln-log-w">' + esc(x.who || '系统') + '</span>' +
          '<span class="ln-log-x">' + esc(x.text) + '</span></div>';
      }).join('') + '</div></div>';
  }

  /* ---------------- 空态 ---------------- */
  function emptyState(d) {
    const btns = ['<button class="btn primary" data-act="launch.new">＋ 新建新品</button>'];
    if (d.hasListingProjects) btns.push('<button class="btn" data-act="launch.fromListing">从已有 Listing 项目建立</button>');
    btns.push('<button class="btn ghost" data-act="launch.demo.seed">载入演示项目（模拟数据）</button>');
    return '<div class="card ln-card"><div class="ln-empty big">' +
      '<div class="ln-empty-t">还没有新品项目</div>' +
      '<div class="ln-empty-s">建立新品项目后，12 个上市阶段会按依赖顺序自动排列：<br>' +
      '市场调研 → 定位与利润 → 资料合规 → 关键词库 → Listing → 备货 → 广告 → 站外 → 上市审核 → 上架 → 复盘。<br>' +
      '每个阶段直接调用对应助手已有的能力，资料只录一次。</div>' +
      '<div class="ln-empty-b">' + btns.join('') + '</div></div></div>';
  }

  /* ---------------- 视图 ---------------- */
  Views.launch = function () {
    if (!L.list) {
      return head(false) + '<div class="card"><div class="empty">' +
        (L.err ? ('读取新品项目失败：' + esc(L.err)) : '正在读取新品项目…') + '</div></div>';
    }
    if (!L.list.projects.length) return head(false) + statsRow(L.list.stats) + emptyState(L.list);

    const c = L.detail;
    const counts = c ? {
      output: arr(c.artifacts).length,
      log: arr(c.log).length
    } : null;
    let body;
    if (!c) body = '<div class="card"><div class="empty">正在读取项目详情…</div></div>';
    else if (L.tab === 'info') body = info(c);
    else if (L.tab === 'output') body = output(c);
    else if (L.tab === 'monitor') body = monitor(c);
    else if (L.tab === 'log') body = logTab(c);
    else body = flow(c);

    return head(true) + statsRow(L.list.stats) + projectBar(L.list) +
      (w.AgentBrief ? w.AgentBrief.head('launch', { compact: true }) : '') +
      tabs(counts) + '<div class="ln-body">' + body + '</div>';
  };

  Views.bind.launch = function () { ensure(); if (!L.list) return; };

  /* ---------------- 动作 ---------------- */
  const A = Views.actions.launch = {};

  A['launch.tab'] = function (ds) {
    L.tab = ds.tab || 'flow';
    App.render();
  };
  A['launch.pick'] = function (ds) {
    if (!ds.id || ds.id === L.activeId) return;
    L.activeId = ds.id;
    L.stageKey = '';
    loadDetail(ds.id);
  };
  A['launch.stage'] = function (ds) {
    L.stageKey = ds.key;
    App.render();
  };
  A['launch.stage.set'] = async function (ds) {
    const r = await App.call('launch.stage.set', { id: L.activeId, key: ds.key, status: ds.status });
    if (!r || !r.ok) return App.toast((r && r.error) || '操作失败', 'error');
    L.detail = r;
    await loadList();
    App.toast(ds.status === 'done' ? '已标记完成' : '已恢复自动判定', 'ok');
  };
  A['launch.save'] = async function () {
    const get = function (k) { const el = document.querySelector('[data-ln="' + k + '"]'); return el ? el.value : undefined; };
    const numOrNull = function (v) { return v === '' || v === undefined ? null : Number(v); };
    const payload = {
      id: L.activeId,
      name: get('name'), model: get('model'), sku: get('sku'), brand: get('brand'),
      category: get('category'), site: get('site'), shop: get('shop'),
      targetDate: get('targetDate'), launchDate: get('launchDate'), owner: get('owner'),
      productStatus: get('productStatus'),
      targets: { price: numOrNull(get('targets.price')), units: numOrNull(get('targets.units')),
        margin: (function () { const v = get('targets.margin'); return v === '' || v === undefined ? null : Number(v) / 100; })() },
      costs: { purchase: numOrNull(get('costs.purchase')), packaging: numOrNull(get('costs.packaging')),
        logistics: numOrNull(get('costs.logistics')) },
      budget: { ads: numOrNull(get('budget.ads')), offsite: numOrNull(get('budget.offsite')) },
      offsite: get('offsite') === '1',
      link: { selectionTaskId: get('link.selectionTaskId') || null, listingProjectId: get('link.listingProjectId') || null },
      logText: '更新项目资料'
    };
    const r = await App.call('launch.update', payload);
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    await loadList();
    await loadDetail(L.activeId, true);
    App.toast('项目资料已保存', 'ok');
  };
  A['launch.monitor.plan'] = async function () {
    const r = await App.call('launch.monitor.plan', { id: L.activeId });
    if (!r || !r.ok) return App.toast((r && r.error) || '生成失败', 'error');
    L.detail = r;
    App.render();
    App.toast('已生成 30 天监控计划（待启用）', 'ok');
  };
  A['launch.goto'] = function (ds) {
    if (!ds.view) return;
    App.navigateView(ds.view);
  };
  A['launch.design'] = function (ds) {
    const s = (L.detail && arr(L.detail.stages)).find(function (x) { return x.key === ds.key; });
    const map = {
      research: { view: 'selection', tip: '市场调研在「选品工作台」的第 01~04 步（类目 → 商品 → 定位 → 对标）里完成，成果会自动回填这里。' },
      positioning: { view: 'selection', tip: '产品定位与利润测算在「选品工作台」的第 03~05 步完成后回填。' },
      facts: { view: 'listing', tip: '产品资料是 Listing 六阶段的第一阶段，填写后自动作为本阶段成果。' },
      keywords: { view: 'keyword-ops', tip: '关键词库来自选品关键词或 Listing 诊断覆盖，同一份词库同时供 Listing 与广告使用。' },
      listing: { view: 'listing', tip: 'Listing 内容生产在「Listing 生成专家」里按六阶段完成，本页只读取结果。' },
      stock: { view: 'inventory', tip: '备货测算需要 FBA 可售库存、日均销量、供应商交期三份数据，导入后在供应链助手里算。' },
      ads: { view: 'analytics', tip: '广告架构需要词库 + 利润测算 + 预算；实际创建广告需授权与人工审核。' },
      offsite: { view: 'ai-assistant', tip: '站外推广是可选阶段，涉及红人开发与社媒内容，可在 AI 总司令里编排。' },
      readiness: { view: 'listing', tip: '上架审核依赖 Listing 审核报告与 10 项 Readiness 清单，需人工逐项确认。' },
      launch: { view: 'monitor', tip: '上架后由 我的 ASIN 巡检核对可售状态、ASIN 生成与详情页展示。' },
      review: { view: 'ai-assistant', tip: '推广复盘按 7/14/30 天节点做，需要广告与业务报表数据。' }
    };
    const m = map[ds.key];
    App.modal({ title: '阶段详细设计 · ' + (s ? s.name : ds.key),
      body: '<div class="ln-detail-grid">' +
        '<div><label>执行助手</label><b>' + esc(s ? s.agent : '—') + '</b></div>' +
        '<div><label>预期交付</label><b>' + esc(s ? s.deliverable : '—') + '</b></div>' +
        '</div><div class="ln-note">' + esc(m ? m.tip : '该阶段暂无独立页面，可在对应助手里完成任务后回填。') + '</div>',
      footer: '<button class="btn" data-act="modal-close">关闭</button>' +
        (m ? '<button class="btn primary" data-act="launch.goto" data-view="' + esc(m.view) + '">前往执行 →</button>' : '') });
  };
  A['launch.help'] = function () {
    const ss = arr(L.list.stages);
    App.modal({ title: '12 个上市阶段与分工', cls: 'wide',
      body: '<div class="ln-help">' + ss.map(function (s) {
        return '<div class="ln-help-row"><span class="ln-code">' + esc(s.code) + '</span>' +
          '<div><b>' + esc(s.name) + '</b><span class="hint">' + esc(s.agent) + ' · ' + esc(s.deliverable) + '</span></div>' +
          (s.optional ? App.badge('可选', 'gray') : '') + (s.gate ? App.badge('关卡', 'orange') : '') + '</div>';
      }).join('') +
      '<div class="ln-note">实际执行时，关键词、内容生产、备货、广告策划及站外推广可按依赖关系并行，不必全部串行。' +
      '所有阶段都复用已有助手能力，本页只做编排与状态汇总，不重复实现功能。</div></div>',
      footer: '<button class="btn" data-act="modal-close">关闭</button>' });
  };

  A['launch.new'] = function () {
    const sites = arr(L.list.sites).map(function (s) { return '<option value="' + s.key + '">' + s.name + '</option>'; }).join('');
    const sts = arr(L.list.productStatus).map(function (s) { return '<option>' + esc(s) + '</option>'; }).join('');
    App.modal({ title: '新建新品项目', cls: 'wide',
      body: '<div class="notice">立项只填关键信息即可；产品已存在于企业产品库时，可在「项目资料」里直接关联复用。</div>' +
        '<div class="ln-fgrid">' +
        '<div class="ln-f"><label>产品名称 *</label><input class="input" id="ln-name" placeholder="如：EJoy Uni S USB 麦克风" /></div>' +
        '<div class="ln-f"><label>型号 / SKU</label><input class="input" id="ln-sku" placeholder="如：MIC-001" /></div>' +
        '<div class="ln-f"><label>品牌</label><input class="input" id="ln-brand" /></div>' +
        '<div class="ln-f"><label>目标站点</label><select class="input" id="ln-site">' + sites + '</select></div>' +
        '<div class="ln-f"><label>预计上市时间</label><input class="input" type="date" id="ln-date" /></div>' +
        '<div class="ln-f"><label>项目负责人</label><input class="input" id="ln-owner" /></div>' +
        '<div class="ln-f"><label>目标售价</label><input class="input" type="number" id="ln-price" /></div>' +
        '<div class="ln-f"><label>目标销量</label><input class="input" type="number" id="ln-units" /></div>' +
        '<div class="ln-f"><label>目标利润率（%）</label><input class="input" type="number" id="ln-margin" placeholder="如 26" /></div>' +
        '<div class="ln-f"><label>采购成本（CNY）</label><input class="input" type="number" id="ln-cost" /></div>' +
        '<div class="ln-f"><label>产品状态</label><select class="input" id="ln-status">' + sts + '</select></div>' +
        '<div class="ln-f"><label>广告预算</label><input class="input" type="number" id="ln-adsbudget" /></div>' +
        '</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="launch.new.confirm">创建并进入工作流</button>' });
  };
  A['launch.new.confirm'] = async function () {
    const v = function (id) { const el = document.getElementById(id); return el ? el.value : ''; };
    const n = function (id) { const x = v(id); return x === '' ? null : Number(x); };
    if (!v('ln-name')) return App.toast('请填写产品名称', 'error');
    const r = await App.call('launch.create', {
      name: v('ln-name'), sku: v('ln-sku'), model: v('ln-sku'), brand: v('ln-brand'),
      site: v('ln-site'), targetDate: v('ln-date'), owner: v('ln-owner'),
      productStatus: v('ln-status'),
      targets: { price: n('ln-price'), units: n('ln-units'),
        margin: n('ln-margin') === null ? null : n('ln-margin') / 100 },
      costs: { purchase: n('ln-cost') }, budget: { ads: n('ln-adsbudget') },
      baseCode: 'NP'
    });
    App.closeModal();
    if (!r || !r.ok) return App.toast((r && r.error) || '创建失败', 'error');
    L.activeId = r.project.id;
    L.tab = 'flow';
    await loadList();
    App.toast('新品项目已创建，从「新品立项」开始推进', 'ok');
  };
  A['launch.fromListing'] = function () {
    const opts = arr(L.list.listingProjects).map(function (x) {
      return '<option value="' + esc(x.id) + '">' + esc(x.name) + (arr(x.sites).length ? '（' + esc(arr(x.sites).join('/')) + '）' : '') + '</option>';
    }).join('');
    App.modal({ title: '从已有 Listing 项目建立新品',
      body: '<div class="notice">会复用该项目已确认的产品事实、卖点、站点文案与审核报告，阶段 04 / 06 / 10 直接点亮。</div>' +
        '<div class="ln-f"><label>选择 Listing 项目</label><select class="input" id="ln-lgpick">' + opts + '</select></div>' +
        '<div class="ln-f"><label>新品名称（可改）</label><input class="input" id="ln-lgname" placeholder="默认沿用项目名" /></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="launch.fromListing.confirm">建立</button>' });
  };
  A['launch.fromListing.confirm'] = async function () {
    const lg = (document.getElementById('ln-lgpick') || {}).value;
    const name = (document.getElementById('ln-lgname') || {}).value;
    if (!lg) return App.toast('请选择 Listing 项目', 'error');
    const r = await App.call('launch.fromListing', { listingProjectId: lg, name: name || undefined });
    App.closeModal();
    if (!r || !r.ok) return App.toast((r && r.error) || '建立失败', 'error');
    L.activeId = r.project.id;
    await loadList();
    App.toast('已建立新品项目，并复用 Listing 项目成果', 'ok');
  };
  A['launch.demo.seed'] = async function () {
    const r = await App.call('launch.demo.seed', {});
    if (!r || !r.ok) return App.toast('载入失败', 'error');
    L.list = null; L.activeId = '';
    await loadList();
    App.toast('已载入 ' + r.count + ' 个演示项目（模拟数据，随时可清除）', 'ok');
  };
  A['launch.demo.clear'] = async function () {
    const r = await App.call('launch.demo.clear', {});
    if (!r || !r.ok) return App.toast('清除失败', 'error');
    L.list = null; L.activeId = ''; L.detail = null;
    await loadList();
    App.toast('已清除 ' + r.removed + ' 个演示项目', 'ok');
  };
  A['launch.export'] = function () {
    const c = L.detail;
    if (!c) return App.toast('请先选择项目', 'error');
    const rows = [['阶段', '阶段名称', '执行助手', '状态', '成果', '说明', '数据来源']].concat(arr(c.stages).map(function (s) {
      return [s.code, s.name, s.agent, s.statusLabel, s.artifact ? s.artifact.label : '', s.note || '', s.source || ''];
    }));
    const csv = rows.map(function (r) {
      return r.map(function (v) { return '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"'; }).join(',');
    }).join('\n');
    const fname = (c.project.code || 'new-product') + '-launch-flow.csv';
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = fname; a.click();
    URL.revokeObjectURL(a.href);
    App.toast('已导出 ' + fname, 'ok');
  };

  Views.changes.lnProject = function (el) {
    const id = el.value;
    if (!id || id === L.activeId) return;
    L.activeId = id;
    L.stageKey = '';
    loadDetail(id);
  };

  async function init() {
    await loadList();
  }
  L.init = init;
  L.load = loadList;
})(window);
