/* AI 选品与新品开发 · 单页面工作台 */
(function (w) {
  'use strict';
  const App = w.App;
  w.Views = w.Views || {};
  w.Views.actions = w.Views.actions || {};
  const SEL = {
    task: null, state: null, step: 'rules', activePosition: null,
    profitTab: 'base', tab: 'overview', loading: false,
    form: {}, templates: [], defaults: null,
    /* AUD-002：三态加载标记，避免失败后永久停留在"正在加载" */
    loadError: null
  };
  w.SEL = SEL;

  const STEPS = [
    { code: '00', key: 'rules', name: '选品规则' },
    { code: '01', key: 'categories', name: '选择类目' },
    { code: '02', key: 'products', name: '筛选产品' },
    { code: '03', key: 'positions', name: '梳理产品定位' },
    { code: '04', key: 'competitors', name: '拓展对标产品' },
    { code: '05', key: 'profit', name: '利润测算与筛选' },
    { code: '06', key: 'improvement', name: '差评改良分析' },
    { code: '07', key: 'compliance', name: '合规初筛' },
    { code: '08', key: 'prd', name: '生成开品资料' }
  ];
  const esc = function (v) { return App.esc(v); };
  const num = function (v, d) {
    if (v === null || v === undefined || v === '') return '—';
    const n = Number(v); if (!isFinite(n)) return String(v);
    return d === undefined ? String(Math.round(n * 100) / 100) : n.toFixed(d);
  };
  const pct = function (v, d) { return (v === null || v === undefined || v === '') ? '—' : (Number(v) * 100).toFixed(d === undefined ? 1 : d) + '%'; };
  const money = function (v) { return (v === null || v === undefined || v === '') ? '—' : '$' + Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 }); };
  const badge = function (text, tone) { return App.badge(text, tone); };
  function statusTone(s) {
    return ({ '已完成': 'green', '进行中': 'purple', '数据不足': 'orange', '待人工确认': 'blue', '执行失败': 'red', '待重新计算': 'orange', '未开始': 'gray' })[s] || 'gray';
  }
  function verdictTone(v) { return ({ '通过': 'green', '观察': 'orange', '淘汰': 'red', '待补': 'gray' })[v] || 'gray'; }

  /* ---------- 数据加载 ----------
   * AUD-002：以前 loadTask 失败时 SEL.task 永远是 null，
   * 页面就一直停在"正在加载…"，用户没有任何重试入口。
   * 现在把加载状态显式记下来，区分 loading / failed / empty 三态。 */
  async function loadState() {
    SEL.loading = true; SEL.loadError = null;
    try {
      const r = await App.call('selection.state', {});
      if (r && r.ok) {
        SEL.state = r; SEL.defaults = r.defaults; SEL.templates = r.templates || [];
        SEL.loading = false;
        return r;
      }
      SEL.loading = false;
      SEL.loadError = (r && r.error) || '选品数据加载失败';
      return r || { ok: false, error: SEL.loadError };
    } catch (e) {
      SEL.loading = false;
      SEL.loadError = e && e.message ? e.message : '选品数据加载失败';
      return { ok: false, error: SEL.loadError };
    }
  }
  async function loadTask(id) {
    SEL.loading = true; SEL.loadError = null;
    try {
      const r = await App.call('selection.task.get', { id: id });
      if (r && r.ok && r.task) {
        SEL.task = r.task;
        SEL.step = (r.resume && r.resume.step) || 'rules';
        SEL.loading = false;
        return r;
      }
      SEL.loading = false;
      SEL.task = null;
      SEL.loadError = (r && r.error) || '这个选品任务打不开（可能已被删除）';
      return r || { ok: false, error: SEL.loadError };
    } catch (e) {
      SEL.loading = false;
      SEL.task = null;
      SEL.loadError = e && e.message ? e.message : '这个选品任务打不开';
      return { ok: false, error: SEL.loadError };
    }
  }
  async function ensureTask() {
    if (SEL.task) return SEL.task;
    const st = await loadState();
    if (!st || !st.ok) return null;   /* 状态都读不到，不要继续瞎创建 */
    const list = (SEL.state && SEL.state.tasks) || [];
    if (list.length) { await loadTask(list[0].id); return SEL.task; }
    const created = await App.call('selection.task.create', { name: '默认选品任务', marketplace: 'US', researchType: 'direction' });
    if (created && created.ok) {
      SEL.task = created.task;
      await loadState();
      return SEL.task;
    }
    SEL.loadError = (created && created.error) || '新建选品任务失败';
    return null;
  }

  /* 失败态：给出明确原因 + 重试按钮，绝不无限加载 */
  function renderTaskError() {
    return '<div class="card"><div class="sel-fail">' +
      '<div class="sel-fail-t">选品任务加载失败</div>' +
      '<div class="sel-fail-m">' + App.esc(SEL.loadError || '未知原因') + '</div>' +
      '<div class="sel-fail-a">' +
      '<button class="btn sm" data-act="sel.reload">重试</button>' +
      '<button class="btn sm primary" data-act="sel.new">新建选品任务</button>' +
      '</div></div></div>';
  }

  /* ---------- 主渲染 ---------- */
  function renderSelection(mode) {
    const isProfit = mode === 'profit', isPrd = mode === 'prd';
    const task = SEL.task;
    const rules = (task && task.rules) || SEL.defaults || {};
    const head =
      '<div class="page-head">' +
      '<div><h1 class="page-title">AI 选品与新品开发</h1><p class="page-desc">从市场机会发现到产品规格书交付的一站式选品工作台。</p></div>' +
      '<div class="sel-actions">' +
      '<button class="btn" data-act="sc.open">评分卡</button>' +
      '<button class="btn" data-act="sel.data">数据管理</button>' +
      '<button class="btn" data-act="sel.save">保存任务</button>' +
      '<button class="btn primary" data-act="sel.new">+ 新建选品</button>' +
      '<div class="sel-dropdown"><button class="btn" data-act="sel.export.menu">导出报告 ▾</button>' +
      '<div class="sel-dropdown-menu" id="sel-export-menu" hidden>' +
      '<button data-act="sel.export" data-type="html">完整分析报告 HTML</button>' +
      '<button data-act="sel.export" data-type="products">商品筛选表 Excel(CSV)</button>' +
      '<button data-act="sel.export" data-type="competitors">竞品对比 Excel(CSV)</button>' +
      '<button data-act="sel.export" data-type="profit">利润测算 Excel(CSV)</button>' +
      '</div></div></div></div>';
    /* AUD-002：三态明确分开，不再一律显示"正在加载…" */
    if (!task) {
      if (SEL.loadError) return head + renderTaskError();
      if (SEL.loading) {
        return head + '<div class="card"><div class="empty"><div class="empty-title">正在加载选品任务…</div>' +
          '<div class="sel-hint">如果长时间没有反应，可以点下面的按钮重试。</div>' +
          '<div style="margin-top:10px"><button class="btn sm" data-act="sel.reload">重试</button></div>' +
          '</div></div>';
      }
      /* 没有任务也没报错 = 确实没有任务，引导新建 */
      return head + '<div class="card"><div class="sel-fail">' +
        '<div class="sel-fail-t">还没有选品任务</div>' +
        '<div class="sel-fail-m">新建一个选品任务，从选品规则开始逐步推进研究。</div>' +
        '<div class="sel-fail-a"><button class="btn sm primary" data-act="sel.new">新建选品任务</button></div>' +
        '</div></div>';
    }
    const stepNav = renderStepNav();
    const config = (isProfit || isPrd) ? '' : renderConfig(rules);
    const body = isProfit ? renderProfitFull(task) : (isPrd ? renderPrdFull(task) : renderCurrentStep(task));
    return '<div class="sel-page">' + head + config + stepNav + body + '</div>';
  }

  function renderStepNav() {
    const task = SEL.task;
    const cur = SEL.step;
    return '<div class="sel-steps">' + STEPS.map(function (s) {
      const st = (task.stepStatus || {})[s.key] || '未开始';
      const active = s.key === cur || (cur === 'selection-profit' && s.key === 'profit') || (cur === 'selection-prd' && s.key === 'prd');
      return '<button class="sel-step ' + (active ? 'active' : '') + '" data-act="sel.step" data-step="' + s.key + '">' +
        '<span class="sel-step-code">' + s.code + '</span>' +
        '<span class="sel-step-name">' + s.name + '</span>' +
        '<span class="sel-step-status chip ' + statusTone(st) + '">' + (st === '未开始' ? '未开始' : st) + '</span></button>';
    }).join('') + '</div>';
  }

  function renderConfig(rules) {
    const mk = function (label, field, opts) {
      opts = opts || {};
      const v = rules[field] !== undefined ? rules[field] : '';
      if (opts.select) {
        return '<div class="sel-field"><label>' + label + '</label><select class="input" data-field="' + field + '">' +
          opts.select.map(function (o) { return '<option value="' + o[0] + '" ' + (String(v) === String(o[0]) ? 'selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>';
      }
      const unit = opts.unit ? '<span class="sel-unit">' + opts.unit + '</span>' : '';
      return '<div class="sel-field"><label>' + label + '</label><div class="sel-input-wrap"><input class="input" type="' + (opts.type || 'text') + '" data-field="' + field + '" value="' + esc(v) + '" placeholder="' + esc(opts.ph || '') + '" />' + unit + '</div></div>';
    };
    const siteOpts = [['US', 'US（美国站）'], ['UK', 'UK（英国站）'], ['DE', 'DE（德国站）'], ['FR', 'FR（法国站）'], ['JP', 'JP（日本站）'], ['CA', 'CA（加拿大站）']];
    return '<div class="card sel-config">' +
      '<div class="sel-config-grid">' +
      mk('目标 Marketplace', 'marketplace', { select: siteOpts }) +
      mk('研究方向', 'researchType', { select: [['direction', '品类方向'], ['category', '类目节点'], ['asin', '对标 ASIN']] }) +
      mk('类目节点', 'browseNode', { ph: '可选，如 Home & Kitchen' }) +
      mk('对标 ASIN', 'benchmarkAsin', { ph: '可选，多个用逗号分隔' }) +
      '</div>' +
      '<div class="sel-config-grid">' +
      mk('首批资金预算', 'budget', { ph: '$5,000 ~ $20,000' }) +
      mk('目标售价范围', 'priceRange', { ph: '$15.00 ~ $39.99' }) +
      mk('目标广告前毛利率', 'targetPreAdMargin', { unit: '%', type: 'number' }) +
      mk('最低保本广告占比', 'minBreakevenAdRatio', { unit: '%', type: 'number' }) +
      '</div>' +
      '<div class="sel-config-grid">' +
      mk('月销售量门槛', 'minMonthlySales', { type: 'number' }) +
      mk('最大评论数', 'maxReviewCount', { type: 'number' }) +
      mk('首批数量约束', 'firstOrder', { ph: '300 ~ 1000' }) +
      mk('头程运输方式', 'shippingMethod', { select: [['海运', '海运'], ['空运', '空运'], ['铁路', '铁路']] }) +
      '</div>' +
      '<div class="sel-config-foot">' +
      '<button class="btn primary" data-act="sel.analyze">开始分析 →</button>' +
      '<span class="sel-hint">未设置的字段使用示例默认值，可在「数据管理 → 选品规则」中修改并保存为模板。</span>' +
      '</div></div>';
  }

  function renderCurrentStep(task) {
    const key = SEL.step;
    let html = '';
    if (key === 'rules') html = renderRulesStep(task);
    else if (key === 'categories') html = renderCategoriesStep(task);
    else if (key === 'products') html = renderProductsStep(task);
    else if (key === 'positions') html = renderPositionsStep(task);
    else if (key === 'competitors') html = renderCompetitorsStep(task);
    else if (key === 'profit') html = renderProfitStep(task);
    else if (key === 'improvement') html = renderImprovementStep(task);
    else if (key === 'compliance') html = renderComplianceStep(task);
    else if (key === 'prd') html = renderPrdStep(task);
    return html;
  }

  /* ---------- 顶部结论层 ---------- */
  function conclusion(title, kpis, evidence, ai, ops) {
    return '<div class="sel-conclusion"><div class="sel-conclusion-title">' + title + '</div>' +
      (kpis ? '<div class="sel-kpis">' + kpis.map(function (k) {
        return '<div class="sel-kpi"><div class="sel-kpi-label">' + esc(k.label) + '</div><div class="sel-kpi-val ' + (k.tone || '') + '">' + esc(k.value) + '</div><div class="sel-kpi-sub">' + esc(k.sub || '') + '</div></div>';
      }).join('') + '</div>' : '') + '</div>' +
      (evidence || '') + (ai ? '<div class="sel-ai">' + ai + '</div>' : '') + (ops ? '<div class="sel-ops">' + ops + '</div>' : '');
  }
  function aiBlock(title, items) {
    return '<div class="sel-ai"><div class="sel-ai-head">◆ AI 分析结论 · ' + esc(title) + '</div>' +
      (items || []).map(function (x) { return '<div class="sel-ai-item"><span class="sel-ai-dot"></span><div><b>' + esc(x.title) + '</b> ' + esc(x.text || '') + '</div></div>'; }).join('') + '</div>';
  }

  /* ---------- 第0步：选品规则 ---------- */
  function renderRulesStep(task) {
    const rules = task.rules || {};
    const absFields = [
      ['目标售价范围', '$' + num(rules.priceMin) + ' ~ $' + num(rules.priceMax)],
      ['首批资金预算', '$' + num(rules.budgetMin) + ' ~ $' + num(rules.budgetMax)],
      ['目标广告前毛利率', pct(rules.targetPreAdMargin)],
      ['最低保本广告占比', pct(rules.minBreakevenAdRatio)],
      ['月销售量门槛', num(rules.minMonthlySales)],
      ['最大评论数', num(rules.maxReviewCount)],
      ['重量/体积限制', num(rules.maxWeightKg) + 'kg / ' + num(rules.maxVolumeCm3) + 'cm³'],
      ['退货率容忍上限', pct(rules.returnRateLimit)]
    ];
    const relFields = [
      ['类目价格分布', '进入类目时重算'], ['类目销量分布', '进入类目时重算'],
      ['评论数分位', 'P75 ≤ ' + num((rules.relative || {}).reviewP75Cap)],
      ['Top3 集中度警戒', pct((rules.relative || {}).top3ConcentrationWarn)],
      ['单品平均效率', '按当前样本计算']
    ];
    return conclusion('选品规则摘要 · 绝对阈值在任务内保持一致，相对阈值每进入新类目重算',
      [{ label: '规则版本', value: esc(rules.version || '—') }, { label: '示例默认', value: rules.exampleDefaults ? '是' : '已修改' }],
      '<div class="sel-two-col"><div class="card"><div class="card-head"><span class="card-title">绝对阈值</span><button class="link" data-act="sel.data" data-tab="rules">编辑规则</button></div><div class="card-body">' +
      '<table class="tbl sel-tbl"><thead><tr><th>字段</th><th>当前值</th><th>口径</th></tr></thead><tbody>' +
      absFields.map(function (f) { return '<tr><td>' + f[0] + '</td><td><b>' + f[1] + '</b></td><td>' + (rules.exampleDefaults ? '示例默认' : '用户自定义') + '</td></tr>'; }).join('') +
      '</tbody></table></div></div>' +
      '<div class="card"><div class="card-head"><span class="card-title">相对阈值（进入类目重算）</span></div><div class="card-body">' +
      '<table class="tbl sel-tbl"><thead><tr><th>字段</th><th>规则</th></tr></thead><tbody>' +
      relFields.map(function (f) { return '<tr><td>' + f[0] + '</td><td>' + f[1] + '</td></tr>'; }).join('') +
      '</tbody></table></div></div></div>',
      aiBlock('规则完整性', [
        { title: '绝对阈值已记录', text: '共 ' + absFields.length + ' 项，修改需填写原因并使下游失效。' },
        { title: '相对阈值待计算', text: '进入具体类目后基于真实样本重新计算，不在任务开始前臆测。' }
      ]),
      '<button class="btn primary" data-act="sel.step" data-step="categories">确认规则，进入类目选择 →</button>');
  }

  /* ---------- 第1步：选择类目 ---------- */
  function renderCategoriesStep(task) {
    const cats = task.selectedCategories || [];
    const rows = task.categoryRows || [];
    const screen = rows.length ? { rows: rows } : null;
    const white = rows.filter(function (r) { return r.verdict === '白名单'; }).length;
    const excluded = rows.filter(function (r) { return r.verdict === '排除'; }).length;
    const risk = rows.filter(function (r) { return r.verdict === '风险待确认'; }).length;
    const table = '<div class="card"><div class="card-head"><span class="card-title">类目白名单与风险节点</span>' +
      '<div class="card-tools"><button class="btn sm" data-act="sel.mcp.categories">西柚 MCP 搜索类目</button>' +
      '<button class="btn sm" data-act="sel.data" data-tab="categories">导入类目数据</button></div></div>' +
      '<div class="tbl-wrap"><table class="tbl sel-tbl"><thead><tr><th>类目</th><th>月销量</th><th>同比</th><th>Top3集中度</th><th>自营占比</th><th>退货率</th><th>判定</th><th>原因/风险</th></tr></thead><tbody>' +
      (rows.length ? rows.map(function (r) {
        const m = r.metrics || {};
        return '<tr><td><b>' + esc(r.categoryName) + '</b><div class="hint">' + esc(r.sampleNote || '') + '</div></td>' +
          '<td>' + num(m.sales) + '</td><td>' + pct(m.yoyRate) + '</td><td>' + pct(m.top3Concentration) + '</td>' +
          '<td>' + pct(m.amazonShare) + '</td><td>' + pct(m.returnRate) + '</td>' +
          '<td>' + badge(r.verdict, r.verdict === '白名单' ? 'green' : (r.verdict === '排除' ? 'red' : 'orange')) + '</td>' +
          '<td>' + esc((r.reasons || []).concat(r.risks || []).join('；') || '—') + '</td></tr>';
      }).join('') : '<tr><td colspan="8"><div class="empty">尚未采集类目数据。点击「西柚 MCP 搜索类目」或导入类目数据。</div></td></tr>') +
      '</tbody></table></div></div>';
    return conclusion('本轮筛选 ' + rows.length + ' 个类目节点，' + white + ' 个进入白名单，' + risk + ' 个待确认，' + excluded + ' 个排除',
      [{ label: '白名单', value: String(white), tone: 'up' }, { label: '待确认', value: String(risk), tone: '' },
       { label: '排除', value: String(excluded), tone: 'down' }, { label: '推荐研究节点', value: String(white || '待定') }],
      table,
      aiBlock('类目判断', [
        { title: '榜单样本口径', text: 'TOP100 样本不可视为类目全部在售商品，所有类目指标均标注样本来源。' },
        { title: '趋势计算', text: '类目趋势使用完整月份，剔除最后一个未结束月份。' },
        { title: '集中度用于排序', text: 'Top3 集中度不单独作为硬性淘汰条件。' }
      ]),
      '<button class="btn" data-act="sel.step" data-step="rules">← 返回修改规则</button> <button class="btn primary" data-act="sel.step" data-step="products">进入产品筛选 →</button>');
  }

  /* ---------- 第2步：筛选产品 ---------- */
  function renderProductsStep(task) {
    const filtered = task.filteredProducts || {};
    const rows = filtered.rows || [];
    const counts = filtered.counts || {};
    const hit = rows.filter(function (p) { return (p.hits || []).length; });
    const filterDefs = { A: '评论门槛洼地', B: '差评改良位', C: '新品已验证', D: '近期攒评快', E: '评论转化效率', F: 'FBA占售价', J: '大盘子低门槛' };
    const kpis = Object.keys(filterDefs).map(function (k) {
      return { label: k + ' · ' + filterDefs[k], value: String(counts[k] || 0), sub: '命中商品数' };
    });
    const table = '<div class="card"><div class="card-head"><span class="card-title">命中商品列表 (' + hit.length + ')</span>' +
      '<div class="card-tools"><button class="btn sm" data-act="sel.mcp.products">西柚 MCP 搜索商品</button>' +
      '<button class="btn sm" data-act="sel.data" data-tab="products">导入商品数据</button>' +
      '<button class="btn sm" data-act="sel.product.filter">重新执行七套规则</button></div></div>' +
      '<div class="tbl-wrap"><table class="tbl sel-tbl"><thead><tr><th style="width:180px">商品</th><th>ASIN</th><th>价格</th><th>月销量</th><th>评分</th><th>评论数</th><th>上架时间</th><th>命中标签</th><th>入选理由</th></tr></thead><tbody>' +
      (hit.length ? hit.slice(0, 100).map(function (p) {
        const img = p.image ? '<img src="' + esc(p.image) + '" onerror="this.style.display=\'none\'" />' : '<span class="sel-noimg">图</span>';
        return '<tr><td><div class="prod">' + img + '<div class="t" title="' + esc(p.title) + '">' + esc(p.title || '—') + '</div></div></td>' +
          '<td>' + App.asinLink(p.asin, p.site, null, p.asin) + '</td>' +
          '<td>' + money(p.price) + '</td><td>' + num(p.monthlySales) + '</td><td>' + num(p.stars) + '</td>' +
          '<td>' + num(p.reviewCount !== undefined ? p.reviewCount : p.ratings) + '</td><td>' + esc(p.launchDate || '—') + '</td>' +
          '<td>' + (p.hits || []).map(function (h) { return badge(h, 'purple'); }).join(' ') + '</td>' +
          '<td>' + esc((p.reasons || []).join('；')) + '</td></tr>';
      }).join('') : '<tr><td colspan="9"><div class="empty">尚未命中商品。导入商品数据或调用西柚 MCP 搜索后执行筛选。</div></td></tr>') +
      '</tbody></table></div></div>';
    return conclusion('七套 Filter 命中 ' + hit.length + ' 款商品，多规则同时命中 ' + (filtered.multiCount || 0) + ' 款',
      kpis.slice(0, 7), table,
      filtered.advice ? aiBlock('筛选建议', [{ title: '样本量提示', text: filtered.advice }]) : aiBlock('筛选说明', [
        { title: '不提前利润淘汰', text: '本步骤只执行筛选，不做最终利润淘汰。' },
        { title: '每次只调整一个条件', text: '修改前后命中数量会记录，便于对比。' }
      ]),
      '<button class="btn" data-act="sel.step" data-step="categories">← 返回类目</button> <button class="btn primary" data-act="sel.step" data-step="positions">进入产品定位 →</button>');
  }

  /* ---------- 第3步：产品定位 ---------- */
  function renderPositionsStep(task) {
    const positions = task.positions || [];
    const cards = positions.map(function (pos, i) {
      const v = pos.verdict || {};
      return '<div class="sel-pos-card" data-act="sel.pos.select" data-key="' + esc(pos.key) + '">' +
        '<div class="sel-pos-head"><b>' + esc(pos.name) + '</b>' + badge(v.verdict || '待补', verdictTone(v.verdict)) + '</div>' +
        '<div class="sel-pos-meta">' + (pos.isScatter ? '散件，不强行组成定位' :
          '价格带 ' + esc(pos.priceBand) + ' · 核心形态 ' + esc(pos.formFactor) + ' · ' + pos.count + ' 款') + '</div>' +
        '<div class="sel-pos-stats"><span>价格中位数 ' + money(pos.medianPrice) + '</span><span>评论中位数 ' + num(pos.medianReviews) + '</span></div>' +
        '<div class="sel-pos-tags">' + Object.keys(pos.hitDistribution || {}).map(function (k) { return badge(k + ' ×' + pos.hitDistribution[k], 'purple'); }).join(' ') + '</div>' +
        '</div>';
    }).join('');
    return conclusion('梳理出 ' + positions.length + ' 个产品定位/散件，本步骤不做利润淘汰',
      [{ label: '定位数', value: String(positions.filter(function (p) { return !p.isScatter; }).length) },
       { label: '散件', value: String(positions.filter(function (p) { return p.isScatter; }).length) },
       { label: '通过筛选', value: String(positions.filter(function (p) { return (p.verdict || {}).verdict === '通过'; }).length), tone: 'up' }],
      '<div class="sel-pos-grid">' + (cards || '<div class="empty">尚未生成定位，请先完成产品筛选。</div>') + '</div>' +
      '<div class="card" style="margin-top:10px"><div class="card-head"><span class="card-title">定位明细</span>' +
      '<div class="card-tools"><button class="btn sm" data-act="sel.position.build">重新聚类</button></div></div>' +
      '<div class="tbl-wrap"><table class="tbl sel-tbl"><thead><tr><th>定位</th><th>价格带</th><th>核心形态</th><th>商品数</th><th>价格中位数</th><th>评论中位数</th><th>规则命中分布</th><th>标签</th></tr></thead><tbody>' +
      (positions.length ? positions.map(function (p) {
        return '<tr><td><b>' + esc(p.name) + '</b></td><td>' + esc(p.priceBand || '—') + '</td><td>' + esc(p.formFactor || '—') + '</td>' +
          '<td>' + p.count + '</td><td>' + money(p.medianPrice) + '</td><td>' + num(p.medianReviews) + '</td>' +
          '<td>' + esc(Object.keys(p.hitDistribution || {}).map(function (k) { return k + ':' + p.hitDistribution[k]; }).join('，') || '—') + '</td>' +
          '<td>' + esc((p.tags || []).join('，') || '—') + '</td></tr>';
      }).join('') : '<tr><td colspan="8"><div class="empty">暂无定位</div></td></tr>') + '</tbody></table></div></div>',
      aiBlock('定位说明', [
        { title: '一个定位对应一个价格带与形态', text: '跨价格带产品已拆开，不足 3 款的零散商品标记为散件。' },
        { title: '聚类依据', text: '类目节点 + 价格带 + 产品形态，来自真实商品样本。' }
      ]),
      '<button class="btn" data-act="sel.step" data-step="products">← 返回产品筛选</button> <button class="btn primary" data-act="sel.step" data-step="competitors">进入对标产品 →</button>');
  }

  /* ---------- 第4步：对标产品 ---------- */
  function renderCompetitorsStep(task) {
    const comps = task.competitors || [];
    const table = '<div class="card"><div class="card-head"><span class="card-title">对标商品对比表 (' + comps.length + ')</span>' +
      '<div class="card-tools"><button class="btn sm" data-act="sel.competitor.build">智能生成对标</button>' +
      '<button class="btn sm" data-act="sel.data" data-tab="competitors">导入/管理竞品</button></div></div>' +
      '<div class="tbl-wrap"><table class="tbl sel-tbl"><thead><tr><th>定位</th><th>商品</th><th>ASIN</th><th>品牌</th><th>价格</th><th>月销量</th><th>评论数</th><th>评分</th><th>商品尺寸</th><th>包装尺寸</th><th>实重</th><th>FBA费</th><th>选入原因</th><th>操作</th></tr></thead><tbody>' +
      (comps.length ? comps.slice(0, 100).map(function (p, i) {
        return '<tr><td>' + esc(p.positionName || '—') + '</td><td><div class="prod">' +
          (p.image ? '<img src="' + esc(p.image) + '" onerror="this.style.display=\'none\'" />' : '<span class="sel-noimg">图</span>') +
          '<div class="t" title="' + esc(p.title) + '">' + esc(p.title || '—') + '</div></div></td>' +
          '<td>' + App.asinLink(p.asin, p.site, null, p.asin) + '</td><td>' + esc(p.brand || '—') + '</td>' +
          '<td>' + money(p.price) + '</td><td>' + num(p.monthlySales) + '</td><td>' + num(p.reviewCount !== undefined ? p.reviewCount : p.ratings) + '</td>' +
          '<td>' + num(p.stars) + '</td><td>' + esc(p.productDimensions || p.dimensions || '待补') + '</td>' +
          '<td>' + esc(p.packageDimensions || '待补') + '</td><td>' + esc(p.weightKg || '待补') + '</td>' +
          '<td>' + money(p.fbaFee) + '</td><td>' + esc(p.selectedReason || '—') + '</td>' +
          '<td><button class="link" data-act="sel.competitor.remove" data-asin="' + esc(p.asin) + '" data-position="' + esc(p.positionKey) + '">删除</button></td></tr>';
      }).join('') : '<tr><td colspan="14"><div class="empty">尚未生成对标商品。</div></td></tr>') + '</tbody></table></div></div>';
    return conclusion('每个定位默认寻找 10 个对标产品：定位内头部 4 + 新品 3 + 相邻价格带头部 3，按父 ASIN 去重',
      [{ label: '对标商品', value: String(comps.length) }, { label: '定位覆盖', value: String((task.positions || []).length) }],
      table,
      aiBlock('数据完整性', [
        { title: '尺寸/实重/FBA 费待补', text: '不允许从图片或标题编造精确尺寸和重量；缺失字段标记为待补。' },
        { title: '人工可替换', text: '支持手动删除或替换竞品，并记录选入原因。' }
      ]),
      '<button class="btn" data-act="sel.step" data-step="positions">← 返回定位</button> <button class="btn primary" data-act="sel.step" data-step="profit">进入利润测算 →</button>');
  }

  /* ---------- 第5步：利润测算 ---------- */
  function profitTable(task, compact) {
    const positions = task.positions || [];
    const wind = SEL.profitTab === 'wind';
    return '<div class="card"><div class="card-head"><span class="card-title">动态利润表 · ' + (wind ? '逆风情景' : '基准情景') + '</span>' +
      '<div class="card-tools">' +
      '<button class="btn sm ' + (SEL.profitTab === 'base' ? 'primary' : '') + '" data-act="sel.profit.tab" data-tab="base">基准</button>' +
      '<button class="btn sm ' + (wind ? 'primary' : '') + '" data-act="sel.profit.tab" data-tab="wind">逆风</button>' +
      '<button class="btn sm" data-act="sel.profit.defaults">恢复默认参数</button>' +
      '<button class="btn sm" data-act="sel.profit.saveVersion">保存版本</button>' +
      '</div></div>' +
      '<div class="sel-profit-note">' + (wind ? '逆风：采购价 +10%，广告占比升至 30%，退货率 ×1.5。' : '所有默认参数为示例值，修改后即时重算；缺失成本标记为待补，不当作 0。') + '</div>' +
      '<div class="tbl-wrap"><table class="tbl sel-tbl"><thead><tr><th>定位</th><th>售价</th><th>采购价</th><th>FBA费</th><th>头程</th><th>佣金</th><th>广告占比</th><th>退货率</th><th>计费重</th><th>广告前毛利</th><th>毛利率</th><th>保本广告占比</th><th>判定</th><th>操作</th></tr></thead><tbody>' +
      (positions.length ? positions.map(function (pos) {
        const x = wind ? (pos.headwind || {}) : (pos.profit || {});
        const v = pos.verdict || {};
        if (x.status === '待补') return '<tr><td><b>' + esc(pos.name) + '</b></td><td colspan="12">' + badge('待补', 'orange') + ' 缺少：' + esc((x.missing || []).join('、')) + '，不显示虚假利润</td><td><button class="link" data-act="sel.profit.edit" data-key="' + esc(pos.key) + '">补数据</button></td></tr>';
        return '<tr><td><b>' + esc(pos.name) + '</b></td><td>' + money(x.price) + '</td><td>' + money(x.purchasePrice) + '</td>' +
          '<td>' + money(x.fbaFee) + '</td><td>' + money(x.firstMile) + '</td><td>' + money(x.commission) + '</td>' +
          '<td>' + pct(x.adRatio) + '</td><td>' + pct(x.returnRate) + '</td><td>' + num(x.billableWeightKg) + 'kg</td>' +
          '<td>' + money(x.preAdProfit) + '</td><td class="' + (x.preAdMargin >= 0.3 ? 'up' : (x.preAdMargin < 0.2 ? 'down' : '')) + '">' + pct(x.preAdMargin) + '</td>' +
          '<td>' + pct(x.breakevenAdRatio) + '</td><td>' + badge(v.verdict || '—', verdictTone(v.verdict)) + '</td>' +
          '<td><button class="link" data-act="sel.profit.edit" data-key="' + esc(pos.key) + '">编辑</button></td></tr>';
      }).join('') : '<tr><td colspan="14"><div class="empty">尚未生成利润测算。请先完成产品定位。</div></td></tr>') + '</tbody></table></div></div>';
  }
  function renderProfitStep(task) {
    const positions = task.positions || [];
    const passed = positions.filter(function (p) { return (p.verdict || {}).verdict === '通过'; }).length;
    const watching = positions.filter(function (p) { return (p.verdict || {}).verdict === '观察'; }).length;
    const rejected = positions.filter(function (p) { return (p.verdict || {}).verdict === '淘汰'; }).length;
    return conclusion('利润测算完成：' + passed + ' 个通过、' + watching + ' 个观察、' + rejected + ' 个淘汰',
      [{ label: '通过', value: String(passed), tone: 'up' }, { label: '观察', value: String(watching), tone: '' },
       { label: '淘汰', value: String(rejected), tone: 'down' }, { label: '待补成本', value: String(positions.filter(function (p) { return (p.profit || {}).status === '待补'; }).length) }],
      profitTable(task),
      aiBlock('利润判定规则', [
        { title: '通过', text: '毛利率 ≥30% 且保本广告占比 ≥25%。' },
        { title: '观察', text: '毛利率 20%~30%，或逆风情景出现亏损。' },
        { title: '淘汰', text: '毛利率 <20%，或顺风仍为负；风险优先级：淘汰 > 观察 > 通过。' },
        { title: '全部不过线', text: '建议调整产品定位或供应链成本，不自动降低用户目标利润率。' }
      ]),
      '<button class="btn" data-act="sel.step" data-step="competitors">← 返回对标</button> <button class="btn primary" data-act="sel.step" data-step="improvement">进入差评改良 →</button>');
  }
  function renderProfitFull(task) {
    return '<div class="page-head"><div><h1 class="page-title">利润测算</h1><p class="page-desc">动态可编辑利润表、逆风情景与采购成本上限，来自「' + esc(task.name) + '」。</p></div>' +
      '<button class="btn" data-act="nav-view" data-view="selection">← 返回选品工作台</button></div>' + renderStepNav() + renderProfitStep(task);
  }

  /* ---------- 第6步：差评改良 ---------- */
  function renderImprovementStep(task) {
    const findings = task.reviewFindings || [];
    const table = '<div class="card"><div class="card-head"><span class="card-title">核心四格表 · 改良点 → 设计方向 → 规格材质 → 验收标准</span>' +
      '<div class="card-tools"><button class="btn sm" data-act="sel.data" data-tab="reviews">导入评论数据</button>' +
      '<button class="btn sm" data-act="sel.review.analyze">AI 归类分析</button></div></div>' +
      '<div class="tbl-wrap"><table class="tbl sel-tbl"><thead><tr><th>改良点</th><th>问题分类</th><th>次数/样本</th><th>原始英文评论</th><th>设计方向</th><th>规格建议</th><th>验收标准</th><th>状态</th></tr></thead><tbody>' +
      (findings.length ? findings.map(function (f) {
        const c = f.fourCell || {};
        return '<tr><td><b>' + esc(f.issue) + '</b></td><td>' + esc(f.group) + '</td><td>' + f.count + '/' + f.sampleSize + '</td>' +
          '<td>' + esc((f.englishQuotes || []).join(' ') || '待补') + '</td><td>' + esc(c.design || '待补') + '</td>' +
          '<td>' + esc(c.spec || '待补') + '</td><td>' + esc(c.acceptance || '待补') + '</td>' +
          '<td>' + badge(f.status || '待确认', f.status === '可进入PRD' ? 'green' : 'red') + '</td></tr>';
      }).join('') : '<tr><td colspan="8"><div class="empty">尚未导入评论样本。请上传评论 CSV/Excel 或人工补充后执行分析。</div></td></tr>') + '</tbody></table></div></div>';
    return conclusion('基于真实评论样本，输出可测试的产品改良方向与验收标准',
      [{ label: '改良点', value: String(findings.length) }, { label: '可进入PRD', value: String(findings.filter(function (f) { return f.status === '可进入PRD'; }).length), tone: 'up' }],
      table,
      aiBlock('三类问题', [
        { title: '改产品可解决', text: '破损、生锈、缺件等质量问题进入产品改良。' },
        { title: '改 Listing 可解决', text: '描述不符、尺寸误解等进入文案与图片优化。' },
        { title: '非产品本身问题', text: '物流与包装问题不计入产品改良；若差评集中于此，提示重新评估定位。' }
      ]),
      '<button class="btn" data-act="sel.step" data-step="profit">← 返回利润</button> <button class="btn primary" data-act="sel.step" data-step="compliance">进入合规初筛 →</button>');
  }

  /* ---------- 第7步：合规初筛 ---------- */
  function renderComplianceStep(task) {
    const checks = task.complianceChecks || [];
    const level = task.complianceLevel || '未检查';
    const table = '<div class="card"><div class="card-head"><span class="card-title">合规风险检查模块</span>' +
      '<div class="card-tools"><button class="btn sm" data-act="sel.compliance.create">初始化清单</button></div></div>' +
      '<div class="notice sel-disclaimer">本项仅为初步筛查，不替代专业法律意见；高风险事项需要专业人员复核。</div>' +
      '<div class="tbl-wrap"><table class="tbl sel-tbl"><thead><tr><th>类型</th><th>检查项</th><th>目标国家</th><th>状态</th><th>证据/复核记录</th><th>操作</th></tr></thead><tbody>' +
      (checks.length ? checks.map(function (c) {
        return '<tr><td>' + esc(c.type) + '</td><td>' + esc(c.item) + '</td><td>' + esc(c.country || '—') + '</td>' +
          '<td>' + badge(c.status, c.status === '高风险' ? 'red' : (c.status === '低风险' ? 'green' : (c.status === '未检查' ? 'gray' : 'orange'))) + '</td>' +
          '<td>' + esc(c.note || c.evidence || '未核实') + '</td>' +
          '<td><button class="link" data-act="sel.compliance.edit" data-id="' + esc(c.id) + '">人工复核</button></td></tr>';
      }).join('') : '<tr><td colspan="6"><div class="empty">点击「初始化清单」生成专利、商标、安规检查项。</div></td></tr>') + '</tbody></table></div></div>';
    return conclusion('合规初筛：' + level + '，共 ' + checks.length + ' 项检查',
      [{ label: '风险等级', value: level, tone: level === '高风险' ? 'down' : (level === '低风险' ? 'up' : '') },
       { label: '检查项', value: String(checks.length) }],
      table,
      aiBlock('合规说明', [
        { title: '未核实状态', text: '没有可靠检索数据时显示未核实，不伪造连接成功。' },
        { title: 'AI 不做确定结论', text: '系统不会由 AI 直接给出无侵权的确定结论。' },
        { title: '高风险处理', text: '高风险需停止推进或回到产品改良步骤。' }
      ]),
      '<button class="btn" data-act="sel.step" data-step="improvement">← 返回改良</button> <button class="btn primary" data-act="sel.step" data-step="prd">进入开品资料 →</button>');
  }

  /* ---------- 第8步：开品资料 ---------- */
  function renderPrdStep(task) {
    const prds = task.prdVersions || [];
    const suppliers = task.supplierCandidates || [];
    return conclusion('为每个通过筛选的定位分别生成开品资料，不合并为笼统 PRD',
      [{ label: 'PRD', value: String(prds.length) }, { label: '供应商候选', value: String(suppliers.length) }],
      '<div class="card"><div class="card-head"><span class="card-title">内部开品 PRD · 打样检查表 · 供应商 · 工厂规格书</span></div>' +
      '<div class="card-body"><div class="sel-prd-grid">' +
      (task.positions || []).filter(function (p) { return (p.verdict || {}).verdict === '通过'; }).map(function (pos) {
        const prd = prds.find(function (x) { return x.positionKey === pos.key; });
        return '<div class="sel-prd-card"><div class="sel-pos-head"><b>' + esc(pos.name) + '</b>' + (prd ? badge('已生成', 'green') : badge('未生成', 'gray')) + '</div>' +
          '<div class="sel-pos-meta">内部售价/广告/成本仅存在于内部 PRD，不进入工厂版。</div>' +
          '<div class="sel-prd-actions">' +
          '<button class="btn sm primary" data-act="sel.prd.generate" data-key="' + esc(pos.key) + '" ' + (prd ? 'disabled' : '') + '>生成 PRD</button>' +
          (prd ? '<button class="btn sm" data-act="sel.prd.view" data-id="' + esc(prd.id) + '">查看/编辑</button>' +
            '<button class="btn sm" data-act="sel.checklist.view" data-id="' + esc(prd.id) + '">打样检查表</button>' +
            '<button class="btn sm" data-act="sel.factory.spec" data-id="' + esc(prd.id) + '">工厂规格书</button>' : '') +
          '</div></div>';
      }).join('') || '<div class="empty">没有「通过」的定位。请先在利润测算中确认通过的产品定位。</div>' +
      '</div></div></div>' +
      '<div class="card" style="margin-top:10px"><div class="card-head"><span class="card-title">供应商候选池 (' + suppliers.length + ')</span>' +
      '<div class="card-tools"><button class="btn sm" data-act="sel.data" data-tab="suppliers">导入供应商</button>' +
      '<button class="btn sm" data-act="sel.supplier.rank">按评分排序</button></div></div>' +
      '<div class="tbl-wrap"><table class="tbl sel-tbl"><thead><tr><th>厂家</th><th>商品链接</th><th>产地</th><th>报价</th><th>起订量</th><th>30天销量</th><th>复购率</th><th>服务分</th><th>发货时效</th><th>一件代发</th><th>评分</th></tr></thead><tbody>' +
      (suppliers.length ? suppliers.slice(0, 20).map(function (s) {
        return '<tr><td>' + esc(s.name) + '</td><td>' + (s.url ? '<a href="' + esc(s.url) + '" target="_blank">查看 ↗</a>' : '—') + '</td>' +
          '<td>' + esc(s.origin || '—') + '</td><td>' + esc(s.price || '—') + '</td><td>' + esc(s.moq || '—') + '</td>' +
          '<td>' + num(s.sales30d) + '</td><td>' + pct(s.repurchaseRate) + '</td><td>' + esc(s.serviceScore || '—') + '</td>' +
          '<td>' + esc(s.shipDays || '—') + '</td><td>' + (s.dropship === true || s.dropship === '是' ? '是' : '否') + '</td>' +
          '<td>' + esc(s.score === null || s.score === undefined ? '数据不足' : s.score) + '</td></tr>';
      }).join('') : '<tr><td colspan="11"><div class="empty">尚未导入供应商。</div></td></tr>') + '</tbody></table></div></div>',
      aiBlock('开品资料说明', [
        { title: '人工确认节点', text: '打样下单、备货、上架发布均需人工确认，系统不自动执行采购、付款或发布。' },
        { title: '工厂版规格书', text: '导出前自动敏感信息检查，排除售价、广告成本、毛利率、竞品 ASIN/品牌等。' },
        { title: '供应商不足5家', text: '如实说明，不用假数据补齐；相似产品不等于同规格产品。' }
      ]),
      '<button class="btn" data-act="sel.step" data-step="compliance">← 返回合规</button>');
  }
  function renderPrdFull(task) { return '<div class="page-head"><div><h1 class="page-title">开品资料</h1><p class="page-desc">内部 PRD、打样检查表、供应商候选池与工厂规格书。</p></div>' +
    '<button class="btn" data-act="nav-view" data-view="selection">← 返回选品工作台</button></div>' + renderStepNav() + renderPrdStep(task); }

  /* ---------- 视图入口 ---------- */
  w.Views.selection = function () { return renderSelection('workbench'); };
  w.Views['selection-profit'] = function () { return SEL.task ? renderProfitFull(SEL.task) : renderSelection('profit'); };
  w.Views['selection-prd'] = function () { return SEL.task ? renderPrdFull(SEL.task) : renderSelection('prd'); };
  /* 暴露状态供右侧 Agent 读取真实上下文（选品任务/候选产品） */
  w.SelectionPage = { state: SEL };

  /* ---------- 动作 ---------- */
  const A = w.Views.actions.selection = {};
  async function refresh() {
    await loadState();
    if (SEL.task) await loadTask(SEL.task.id);
    App.render();
  }
  /* AUD-002：失败后重试——重新拉取状态与任务，不刷新整页 */
  A['sel.reload'] = async function () {
    SEL.loadError = null;
    SEL.loading = true;
    App.render();
    const st = await loadState();
    if (st && st.ok) {
      const list = (SEL.state && SEL.state.tasks) || [];
      if (list.length) await loadTask(list[0].id);
    }
    App.render();
    if (SEL.loadError) App.toast('仍然失败：' + SEL.loadError, 'error');
    else App.toast('已重新加载');
  };

  A['sel.step'] = async function (ds) {
    if (SEL.task && ds.reason) {
      await App.call('selection.rule.update', { id: SEL.task.id, reason: ds.reason, rules: {} });
    }
    SEL.step = ds.step;
    if (SEL.step === 'profit' && App.view !== 'selection') { App.view = 'selection'; App.render(); }
    else App.render();
  };
  A['sel.new'] = async function () {
    App.modal({ title: '新建选品任务', body: '<div class="form-row"><label>任务名称</label><input class="input" id="sel-new-name" placeholder="如：浴室收纳选品" /></div>' +
      '<div class="form-row"><label>目标站点</label><select class="input" id="sel-new-site"><option>US</option><option>UK</option><option>DE</option><option>JP</option></select></div>' +
      '<div class="form-row"><label>规则模板（可选）</label><select class="input" id="sel-new-template"><option value="">默认模板</option>' +
      (SEL.templates || []).map(function (t) { return '<option value="' + esc(t.id) + '">' + esc(t.name) + '</option>'; }).join('') + '</select></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="sel.new.confirm">创建</button>' });
  };
  A['sel.new.confirm'] = async function () {
    const name = (document.getElementById('sel-new-name') || {}).value || '新选品任务';
    const site = (document.getElementById('sel-new-site') || {}).value || 'US';
    const tid = (document.getElementById('sel-new-template') || {}).value;
    const r = await App.call('selection.task.create', { name: name, marketplace: site, researchType: 'direction', templateId: tid });
    App.closeModal();
    if (r.ok) { SEL.task = r.task; SEL.step = 'rules'; SEL.profitTab = 'base'; await refresh(); App.toast('选品任务已创建', 'ok'); }
  };
  A['sel.save'] = async function () {
    if (!SEL.task) return App.toast('请先创建任务', 'error');
    const rules = SEL.task.rules || {};
    document.querySelectorAll('[data-field]').forEach(function (el) {
      const f = el.dataset.field;
      if (rules[f] !== undefined) rules[f] = el.value;
    });
    const r = await App.call('selection.rule.update', { id: SEL.task.id, rules: rules, reason: '编辑顶部参数' });
    if (r.ok) { SEL.task = r.task; await refresh(); App.toast('任务规则已保存', 'ok'); }
  };
  A['sel.analyze'] = async function () {
    if (!SEL.task) return App.toast('请先创建任务', 'error');
    App.toast('开始分析：将按当前任务配置采集真实数据…');
    SEL.loading = true; App.render();
    // 依次尝试类目与商品真实采集（有方向/类目时）
    const cat = await App.call('selection.category.search', { id: SEL.task.id, query: SEL.task.input.direction || '', pageSize: 10 });
    if (!cat.ok) App.toast('类目搜索：' + cat.error, 'error');
    const prod = await App.call('selection.product.search', { id: SEL.task.id, query: SEL.task.input.direction || '', pageSize: 30 });
    if (!prod.ok) App.toast('商品搜索：' + prod.error, 'error');
    SEL.loading = false;
    await refresh();
    App.toast('分析完成，已进入类目结果', 'ok');
  };
  A['sel.data'] = async function (ds) { await openDataDrawer(ds.tab); };
  A['sel.export.menu'] = function () {
    const m = document.getElementById('sel-export-menu');
    if (m) m.hidden = !m.hidden;
  };
  A['sel.export'] = async function (ds) {
    if (!SEL.task) return App.toast('请先创建任务', 'error');
    const r = await App.call('selection.export', { id: SEL.task.id, type: ds.type });
    if (!r.ok) return App.toast(r.error, 'error');
    const blob = new Blob([r.type === 'html' ? r.content : '\ufeff' + r.content],
      { type: r.type === 'html' ? 'text/html;charset=utf-8' : 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = r.filename; a.click();
    URL.revokeObjectURL(a.href);
    const m = document.getElementById('sel-export-menu'); if (m) m.hidden = true;
    App.toast('已导出 ' + r.filename, 'ok');
  };
  A['sel.mcp.categories'] = async function () {
    const r = await App.call('selection.category.search', { id: SEL.task.id, query: SEL.task.input.direction || '', pageSize: 10 });
    if (!r.ok) return App.toast(r.error, 'error');
    App.toast('已采集 ' + r.rows.length + ' 个类目，消耗 ' + r.credits + ' credits', 'ok');
    await refresh();
  };
  A['sel.mcp.products'] = async function () {
    const r = await App.call('selection.product.search', { id: SEL.task.id, query: SEL.task.input.direction || '', pageSize: 30 });
    if (!r.ok) return App.toast(r.error, 'error');
    App.toast('已采集 ' + r.rows.length + ' 个商品，消耗 ' + r.credits + ' credits', 'ok');
    await refresh();
  };
  A['sel.product.filter'] = async function () {
    const r = await App.call('selection.product.filter', { id: SEL.task.id });
    if (r.ok) { await refresh(); App.toast('七套规则已重新执行', 'ok'); }
  };
  A['sel.position.build'] = async function () {
    const r = await App.call('selection.position.build', { id: SEL.task.id });
    if (!r.ok) return App.toast(r.error, 'error');
    await refresh(); App.toast('已生成 ' + r.positions.length + ' 个定位', 'ok');
  };
  A['sel.pos.select'] = function (ds) { SEL.activePosition = ds.key; SEL.step = 'profit'; App.render(); };
  A['sel.competitor.build'] = async function () {
    const r = await App.call('selection.competitor.build', { id: SEL.task.id });
    if (!r.ok) return App.toast(r.error, 'error');
    await refresh(); App.toast('已生成 ' + r.competitors.length + ' 个对标商品', 'ok');
  };
  A['sel.competitor.remove'] = async function (ds) {
    const r = await App.call('selection.competitor.update', { id: SEL.task.id, action: 'remove', asin: ds.asin, positionKey: ds.position });
    if (r.ok) { await refresh(); App.toast('已删除对标商品', 'ok'); }
  };
  A['sel.profit.tab'] = function (ds) { SEL.profitTab = ds.tab; App.render(); };
  A['sel.profit.edit'] = async function (ds) {
    const pos = (SEL.task.positions || []).find(function (p) { return p.key === ds.key; });
    if (!pos) return;
    const c = pos.cost || {};
    const f = function (key, label, unit) { return '<div class="form-row"><label>' + label + '</label><input class="input" type="number" step="0.01" id="pc-' + key + '" value="' + esc(c[key] !== undefined ? c[key] : '') + '" />' + (unit ? '<span class="hint">' + unit + '</span>' : '') + '</div>'; };
    App.modal({ title: '编辑成本 · ' + pos.name, cls: 'wide', body: '<div class="grid-2">' +
      f('price', '目标售价', 'USD') + f('purchasePrice', '采购价', 'CNY') + f('fbaFee', 'FBA费用', 'USD') +
      f('lengthCm', '包装长', 'cm') + f('widthCm', '包装宽', 'cm') + f('heightCm', '包装高', 'cm') +
      f('weightKg', '实重', 'kg') + f('firstMileRate', '头程运价', 'CNY/kg') + f('fxRate', '汇率', 'CNY/USD') +
      f('commissionRate', '佣金费率', '0-1') + f('adRatio', '广告占比', '0-1') + f('returnRate', '退货率', '0-1') +
      '</div><div class="form-row"><label>修改原因（必填，用于下游失效追踪）</label><input class="input" id="pc-reason" placeholder="如：更新供应商报价" /></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="sel.profit.save" data-key="' + esc(ds.key) + '">保存并重算</button>' });
  };
  A['sel.profit.save'] = async function (ds) {
    const keys = ['price', 'purchasePrice', 'fbaFee', 'lengthCm', 'widthCm', 'heightCm', 'weightKg', 'firstMileRate', 'fxRate', 'commissionRate', 'adRatio', 'returnRate'];
    const cost = {};
    keys.forEach(function (k) { const el = document.getElementById('pc-' + k); if (el && el.value !== '') cost[k] = Number(el.value); });
    const reason = (document.getElementById('pc-reason') || {}).value || '';
    if (!reason) return App.toast('请填写修改原因', 'error');
    const r = await App.call('selection.profit.save', { id: SEL.task.id, key: ds.key, cost: cost, reason: reason });
    App.closeModal();
    if (r.ok) { await refresh(); App.toast('已保存并重新计算', 'ok'); }
  };
  A['sel.profit.defaults'] = async function () {
    const r = await App.call('selection.rule.update', { id: SEL.task.id, rules: SEL.defaults, reason: '恢复利润默认参数' });
    if (r.ok) { await refresh(); App.toast('已恢复示例默认参数', 'ok'); }
  };
  A['sel.profit.saveVersion'] = async function () {
    App.modal({ title: '保存利润计算版本', body: '<div class="form-row"><label>版本说明/修改原因</label><input class="input" id="pv-reason" placeholder="如：按海运报价重新测算" /></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="sel.profit.version.confirm">保存</button>' });
    SEL._versionKey = SEL.activePosition || (SEL.task.positions[0] || {}).key;
  };
  A['sel.profit.version.confirm'] = async function () {
    const reason = (document.getElementById('pv-reason') || {}).value || '';
    const r = await App.call('selection.profit.save', { id: SEL.task.id, key: SEL._versionKey, cost: {}, reason: reason || '保存计算版本' });
    App.closeModal(); if (r.ok) { await refresh(); App.toast('版本已保存', 'ok'); }
  };
  A['sel.review.analyze'] = async function () {
    const r = await App.call('selection.review.analyze', { id: SEL.task.id });
    if (!r.ok) return App.toast(r.error, 'error');
    await refresh(); App.toast('评论分析完成', 'ok');
  };
  A['sel.compliance.create'] = async function () {
    const r = await App.call('selection.compliance.create', { id: SEL.task.id, category: (SEL.task.input || {}).direction });
    if (r.ok) { await refresh(); App.toast('合规清单已生成', 'ok'); }
  };
  A['sel.compliance.edit'] = function (ds) {
    const item = (SEL.task.complianceChecks || []).find(function (x) { return x.id === ds.id; });
    if (!item) return;
    App.modal({ title: '人工复核 · ' + item.item, body: '<div class="form-row"><label>风险等级</label><select class="input" id="cq-status">' +
      ['未检查', '低风险', '中风险', '高风险'].map(function (s) { return '<option ' + (item.status === s ? 'selected' : '') + '>' + s + '</option>'; }).join('') + '</select></div>' +
      '<div class="form-row"><label>检索证据 / 复核记录</label><textarea class="input" id="cq-note" rows="4">' + esc(item.note || '') + '</textarea></div>' +
      '<div class="notice sel-disclaimer">本项仅为初步筛查，不替代专业法律意见；高风险事项需要专业人员复核。</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="sel.compliance.save" data-id="' + esc(item.id) + '">保存复核</button>' });
  };
  A['sel.compliance.save'] = async function (ds) {
    const status = (document.getElementById('cq-status') || {}).value;
    const note = (document.getElementById('cq-note') || {}).value;
    const r = await App.call('selection.compliance.update', { id: SEL.task.id, checkId: ds.id, status: status, note: note, reviewedAt: new Date().toISOString() });
    App.closeModal(); if (r.ok) { await refresh(); App.toast('复核记录已保存', 'ok'); }
  };
  A['sel.prd.generate'] = async function (ds) {
    const r = await App.call('selection.prd.generate', { id: SEL.task.id, key: ds.key });
    if (!r.ok) return App.toast(r.error, 'error');
    await refresh(); App.toast('PRD 与打样检查表已生成', 'ok');
  };
  A['sel.prd.view'] = function (ds) {
    const prd = (SEL.task.prdVersions || []).find(function (x) { return x.id === ds.id; });
    if (!prd) return;
    const names = ['产品定位', '核心卖点和用户痛点', '产品规格', '到岸成本上限', '验收标准', '合规要求', '变体规划', '交付节点'];
    App.modal({ title: '内部开品 PRD · v' + prd.version, cls: 'wide', body: names.map(function (n) {
      const s = prd.sections[n] || {};
      return '<div class="form-row"><label>' + n + ' <span class="hint">来源：' + esc(s.source || '—') + '</span></label>' +
        '<textarea class="input" rows="2" data-prd-section="' + esc(n) + '">' + esc(s.content || '') + '</textarea></div>';
    }).join('') + '<div class="form-row"><label>修改原因</label><input class="input" id="prd-reason" placeholder="填写本次修改原因" /></div>',
      footer: '<button class="btn" data-act="modal-close">关闭</button><button class="btn primary" data-act="sel.prd.save" data-id="' + esc(prd.id) + '">保存新版本</button>' });
  };
  A['sel.prd.save'] = async function (ds) {
    const sections = {};
    document.querySelectorAll('[data-prd-section]').forEach(function (el) { sections[el.dataset.prdSection] = { content: el.value }; });
    const reason = (document.getElementById('prd-reason') || {}).value || '';
    const r = await App.call('selection.prd.save', { id: SEL.task.id, prdId: ds.id, sections: sections, reason: reason });
    App.closeModal(); if (r.ok) { await refresh(); App.toast('PRD 新版本已保存', 'ok'); }
  };
  A['sel.checklist.view'] = async function (ds) {
    const r = await App.call('selection.state', {});
    const state = r.state || {};
    const chk = (state.selectionChecklists || []).find(function (x) { return x.prdId === ds.id; });
    if (!chk) return App.toast('未找到打样检查表', 'error');
    SEL._checklistId = chk.id;
    App.modal({ title: '打样检查表 · ' + (chk.canBatchProduce ? '可批量生产（待人工确认）' : '必要检查未完成'), cls: 'wide', body:
      chk.items.map(function (it) {
        return '<div class="check-line"><input type="checkbox" data-chk-item="' + esc(it.id) + '" ' + (it.done ? 'checked' : '') + ' /> <b>' + esc(it.label) + '</b>' +
          (it.required ? ' <span class="chip red">必需</span>' : '') +
          '<div class="hint">负责人 <input class="input sm" data-chk-owner="' + esc(it.id) + '" value="' + esc(it.owner || '') + '" style="width:120px" /> ' +
          '附件名 <input class="input sm" data-chk-attach="' + esc(it.id) + '" value="' + esc(it.attachment || '') + '" style="width:140px" /></div></div>';
      }).join('') + '<div class="notice">未完成全部必需检查项及附件时，不允许标记为可批量生产。</div>',
      footer: '<button class="btn" data-act="modal-close">关闭</button><button class="btn primary" data-act="sel.checklist.save">保存检查记录</button>' });
  };
  A['sel.checklist.save'] = async function () {
    const items = [];
    document.querySelectorAll('[data-chk-item]').forEach(function (el) {
      const id = el.dataset.chkItem;
      items.push({ id: id, done: el.checked,
        owner: (document.querySelector('[data-chk-owner="' + id + '"]') || {}).value || '',
        attachment: (document.querySelector('[data-chk-attach="' + id + '"]') || {}).value || '' });
    });
    for (const it of items) {
      await App.call('selection.checklist.update', { id: SEL.task.id, checklistId: SEL._checklistId, itemId: it.id, done: it.done, owner: it.owner, attachment: it.attachment });
    }
    App.closeModal(); await refresh(); App.toast('打样检查记录已保存', 'ok');
  };
  A['sel.factory.spec'] = async function (ds) {
    const r = await App.call('selection.factory.spec', { id: SEL.task.id, prdId: ds.id });
    if (!r.ok) return App.toast(r.error, 'error');
    const res = r.result;
    App.modal({ title: '工厂版规格书 · 人工预览与批准', cls: 'wide', body:
      '<div class="notice ' + (res.sensitiveScan.ok ? '' : 'sel-danger') + '">敏感信息检查：' + esc(res.sensitiveScan.note) + '</div>' +
      '<pre class="sel-spec">' + esc(JSON.stringify(res.spec, null, 2)) + '</pre>' +
      '<div class="form-row"><label>批准人（人工）</label><input class="input" id="fs-approver" placeholder="输入批准人姓名" /></div>',
      footer: '<button class="btn" data-act="modal-close">关闭</button><button class="btn primary" data-act="sel.factory.approve" ' + (res.sensitiveScan.ok ? '' : 'disabled') + '>批准导出</button>' });
  };
  A['sel.factory.approve'] = async function () {
    const approver = (document.getElementById('fs-approver') || {}).value || '';
    const r = await App.call('selection.factory.approve', { id: SEL.task.id, approver: approver });
    if (!r.ok) return App.toast(r.error, 'error');
    App.closeModal(); await refresh(); App.toast('工厂规格书已批准，可导出', 'ok');
  };
  A['sel.supplier.rank'] = async function () {
    const r = await App.call('selection.supplier.rank', { id: SEL.task.id });
    if (!r.ok) return App.toast(r.error, 'error');
    if (r.warning) App.toast(r.warning, 'error');
    else App.toast('供应商已按评分排序', 'ok');
    await refresh();
  };
  A['sel.pos.select'] = A['sel.pos.select'] || function () {};

  /* ---------- 数据管理抽屉 ---------- */
  async function openDataDrawer(tab) {
    const tabs = [
      ['rules', '选品规则'], ['categories', '类目数据'], ['products', '商品数据'], ['keywords', '关键词数据'],
      ['competitors', '竞品数据'], ['reviews', '评论数据'], ['suppliers', '供应商数据']
    ];
    const cur = tab || 'rules';
    const dataTypes = {
      categories: '类目统计 CSV/XLSX', products: '商品列表 CSV/XLSX', keywords: '关键词 CSV/XLSX',
      competitors: '竞品商品 CSV/XLSX', reviews: '评论原文 CSV/XLSX', suppliers: '供应商 CSV/XLSX'
    };
    let body = '';
    if (cur === 'rules') {
      const r = SEL.task.rules || {};
      body = '<div class="notice">规则修改需填写原因，下游分析将进入「待重新计算」。可保存为规则模板供后续任务复用。</div>' +
        '<div class="grid-2">' +
        field('价格下限', 'priceMin', r.priceMin) + field('价格上限', 'priceMax', r.priceMax) +
        field('最低月销', 'minMonthlySales', r.minMonthlySales) + field('最大评论数', 'maxReviewCount', r.maxReviewCount) +
        field('广告前毛利率', 'targetPreAdMargin', r.targetPreAdMargin) + field('保本广告占比', 'minBreakevenAdRatio', r.minBreakevenAdRatio) +
        field('退货率上限', 'returnRateLimit', r.returnRateLimit) + field('汇率', 'fxRate', r.fxRate) +
        '</div>' +
        '<div class="form-row"><label>规则模板名称</label><input class="input" id="sel-tmpl-name" placeholder="保存为模板" />' +
        '<button class="btn sm" data-act="sel.template.save" style="margin-top:6px">保存为模板</button></div>' +
        '<div class="sel-templates">' + (SEL.templates || []).map(function (t) {
          return '<div class="sel-tpl"><span>' + esc(t.name) + '</span><button class="link" data-act="sel.template.delete" data-id="' + esc(t.id) + '">删除</button></div>';
        }).join('') + '</div>';
    } else {
      body = '<div class="notice">支持 ' + esc(dataTypes[cur] || 'CSV/XLSX') + ' 导入。数据标注来源、获取时间与口径；缺失字段显示为待补，不伪造数字。</div>' +
        '<div class="form-row"><label>文件（CSV/XLSX）</label><input type="file" class="input" id="sel-file" accept=".csv,.xlsx" /></div>' +
        '<button class="btn primary" data-act="sel.import" data-type="' + cur + '">导入数据</button>' +
        '<div class="sel-source-list"><div class="sec-title">已接入数据源</div>' +
        (SEL.task.dataSources || []).map(function (d) {
          return '<div class="form-row"><b>' + esc(d.name) + '</b> ' + badge(d.credits + ' credits', 'purple') +
            '<div class="hint">' + esc(d.note || '') + ' · ' + App.date(d.at) + '</div></div>';
        }).join('') + '</div>';
    }
    App.modal({ title: '数据管理 · 选品任务', cls: 'drawer', body:
      '<div class="sel-data-tabs">' + tabs.map(function (t) { return '<button class="tab ' + (t[0] === cur ? 'active' : '') + '" data-act="sel.data.tab" data-tab="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' +
      '<div class="sel-data-body">' + body + '</div>',
      footer: '<button class="btn" data-act="modal-close">关闭</button>' });
  }
  function field(label, key, value) {
    return '<div class="form-row"><label>' + label + '</label><input class="input" type="number" step="0.01" data-rule-field="' + key + '" value="' + esc(value !== undefined ? value : '') + '" /></div>';
  }
  A['sel.data.tab'] = function (ds) { openDataDrawer(ds.tab); };
  A['sel.template.save'] = async function () {
    const name = (document.getElementById('sel-tmpl-name') || {}).value || '';
    if (!name) return App.toast('请填写模板名称', 'error');
    const rules = {};
    document.querySelectorAll('[data-rule-field]').forEach(function (el) { rules[el.dataset.ruleField] = Number(el.value); });
    const r = await App.call('selection.template.save', { name: name, rules: Object.assign({}, SEL.task.rules, rules) });
    if (r.ok) { await refresh(); App.toast('规则模板已保存', 'ok'); }
  };
  A['sel.template.delete'] = async function (ds) {
    const r = await App.call('selection.template.delete', { id: ds.id });
    if (r.ok) { await refresh(); openDataDrawer('rules'); }
  };
  A['sel.import'] = async function (ds) {
    const fileEl = document.getElementById('sel-file');
    const file = fileEl && fileEl.files && fileEl.files[0];
    if (!file) return App.toast('请选择文件', 'error');
    const text = await file.text();
    const actions = { categories: 'selection.category.import', products: 'selection.product.import', keywords: 'selection.keyword.import',
      competitors: 'selection.product.import', reviews: 'selection.review.import', suppliers: 'selection.supplier.import' };
    const r = await App.call(actions[ds.type], { id: SEL.task.id, name: file.name, content: text });
    if (!r.ok) return App.toast(r.error, 'error');
    App.closeModal(); await refresh(); App.toast('已导入 ' + (r.rows || []).length + ' 行数据', 'ok');
  };

  /* ---------- 初始化 ---------- */
  async function init() {
    if (App.view === 'selection' || App.view === 'selection-profit' || App.view === 'selection-prd') {
      await ensureTask();
      if (App.view === 'selection-profit') SEL.step = 'profit';
      if (App.view === 'selection-prd') SEL.step = 'prd';
    }
  }
  const origRender = App.render;
  App.render = function () {
    origRender.call(App);
  };
  w.addEventListener('hashchange', function () { setTimeout(init, 10); });
  SEL.init = init;
})(window);
