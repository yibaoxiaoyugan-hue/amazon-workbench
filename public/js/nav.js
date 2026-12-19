/* 侧边栏导航：分组折叠 / 纯图标收缩 / 状态持久化 / 统一图标 */
(function (w) {
  'use strict';
  const App = w.App;
  const KEY = 'aiwb.nav.v1';

  /* 统一图标：24x24 stroke 线性图标 */
  const ICO = {
    compas: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5 5-2z"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M8 14h2M14 14h2M8 17h2"/>',
    spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z"/><path d="M18 16l.9 2.1L21 19l-2.1.9L18 22l-.9-2.1L15 19l2.1-.9L18 16z"/>',
    daily: '<rect x="3.5" y="4.5" width="17" height="16" rx="2.5"/><path d="M7.5 9h9M7.5 13h6M7.5 17h4"/><circle cx="17" cy="16" r="3"/>',
    listing: '<path d="M5 4.5h9l5 5v10a1.5 1.5 0 0 1-1.5 1.5h-12A1.5 1.5 0 0 1 4 19.5v-13A1.5 1.5 0 0 1 5.5 5z"/><path d="M14 4.5v5h5"/><path d="M7.5 13h9M7.5 16.5h6"/>',
    ads: '<path d="M4 9.5l10-4.5v13L4 13.5z"/><path d="M14 7a5 5 0 0 1 0 9"/><path d="M6.5 13.5v4a1.5 1.5 0 0 0 3 0v-3"/>',
    keyword: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/><path d="M8 9h5M8 12h3"/>',
    service: '<path d="M4 12a8 8 0 0 1 16 0"/><rect x="3" y="12" width="4" height="6" rx="2"/><rect x="17" y="12" width="4" height="6" rx="2"/><path d="M20 18v1.5a2.5 2.5 0 0 1-2.5 2.5H13"/>',
    stock: '<path d="M3.5 8l8.5-4 8.5 4v8l-8.5 4-8.5-4V8z"/><path d="M3.5 8l8.5 4 8.5-4M12 12v8"/><path d="M7 6.2l8.5 4"/>',
    profit: '<path d="M4 19V9M9 19V5M14 19v-6M19 19v-9"/><path d="M3 21h18"/>',
    analysis: '<path d="M4 19.5h16"/><path d="M6.5 16V11M11 16V6.5M15.5 16v-3.5M20 16v-8"/><path d="M4.5 8.5l5-4 4 2.5 5.5-4.5"/>',
    project: '<rect x="4" y="4.5" width="16" height="15" rx="2"/><path d="M4 9.5h16M9 9.5v10"/><path d="M12.5 13h4M12.5 16.5h3"/>',
    research: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/><path d="M8.5 11h5M11 8.5v5"/>',
    apps: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.8"/>',
    auto: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>',
    data: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
    model: '<rect x="6.5" y="6.5" width="11" height="11" rx="2.5"/><path d="M10 3.5v3M14 3.5v3M10 17.5v3M14 17.5v3M3.5 10h3M3.5 14h3M17.5 10h3M17.5 14h3"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2 2-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6V21h-3v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1-2-2 .1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.6-1H4v-3h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1 2-2 .1.1a1.7 1.7 0 0 0 1.9.3H10a1.7 1.7 0 0 0 1-1.6V3h3v.1a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1 2 2-.1.1a1.7 1.7 0 0 0-.3 1.9V10a1.7 1.7 0 0 0 1.6 1H21v3h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    warehouse: '<path d="M3 21V9l9-5 9 5v12"/><path d="M7 21v-7h10v7"/><path d="M7 17h10"/>',
    shield: '<path d="M12 3l7.5 3v5.5c0 5-3.2 8.4-7.5 9.5-4.3-1.1-7.5-4.5-7.5-9.5V6L12 3z"/><path d="M9 12l2 2 4-4"/>',
    task: '<path d="M9 5h11M9 12h11M9 19h11"/><path d="M3.5 5l1.5 1.5L7.5 4M3.5 12l1.5 1.5L7.5 11M3.5 19l1.5 1.5L7.5 18"/>',
    alert: '<path d="M12 3.5l9 15.5H3L12 3.5z"/><path d="M12 9.5v4.5M12 17h.01"/>',
    assign: '<circle cx="8" cy="8" r="3"/><path d="M2.5 20c0-3 2.5-5.5 5.5-5.5s5.5 2.5 5.5 5.5"/><path d="M16 8h6M19 5v6"/>',
    agent: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-3.3 3.1-6 7-6s7 2.7 7 6"/>',
    link: '<path d="M10 13.5a3.5 3.5 0 0 0 5 0l2.5-2.5a3.5 3.5 0 0 0-5-5L11 7.5"/><path d="M14 10.5a3.5 3.5 0 0 0-5 0L6.5 13a3.5 3.5 0 0 0 5 5l1.5-1.5"/>'
  };

  /* 导航结构：严格对照需求文档 */
  const NAV = [
    { id: 'workbench', label: '工作台', items: [
      { view: 'home', label: '运营导航', icon: 'compas' },
      { view: 'monitor', label: '我的 ASIN 巡检', icon: 'shield' },
      { view: 'ai-assistant', label: 'AI 总司令', icon: 'spark' }
    ] },
    { id: 'tools', label: 'AI 助手中心', items: [
      { view: 'competitor-monitor', label: 'asin竞品监控助手', icon: 'research' },
      { view: 'listing', label: 'Listing 生成专家', icon: 'listing' },
      { view: 'keyword-monitor', label: '关键词监控助手', icon: 'keyword' },
      { view: 'supply', label: '备货发货助手', icon: 'stock' },
      { view: 'adsPro', label: '广告优化师', icon: 'chart' },
      { view: 'selAssist', label: '选品助手', icon: 'compas' }
    ] },
    { id: 'projects', label: '项目管理', items: [
      { view: 'launch', label: '新品项目管理', icon: 'project' },
      { view: 'promo', label: '新品推广监控', icon: 'trend' },
      /* 原来这里指向旧选品模块（research），那个页面数据已停用、打开是空的，
         用户以为整个选品功能没了。现在统一指向新的六页签选品助手。 */
      { view: 'research', label: '选品项目', icon: 'research' }
      /* 「选品工作台」与「AI 助手中心 → 选品助手」是同一个页面（都指向 selection），
         这里不再重复列入口，避免两处名字不同让人以为是两个功能。 */
    ] },
    { id: 'ai', label: 'AI 能力中心', items: [
      { view: 'agent-center', label: 'Agent 管理中心', icon: 'agent' },
      { view: 'ai-apps', label: 'AI 应用中心', icon: 'apps' },
      { view: 'ai-logs', label: 'AI 工作日志', icon: 'task' }
    ] },
    { id: 'resources', label: '资源中心', items: [
      { view: 'data', label: '数据中心', icon: 'data' },
      { view: 'knowledge', label: '知识库', icon: 'warehouse' }
    ] },
    { id: 'system', label: '系统管理', items: [
      { view: 'connect', label: '连接中心', icon: 'link' },
      { view: 'team', label: '团队与权限', icon: 'shield' },
      { view: 'settings', label: '系统设置', icon: 'settings' }
    ] }
  ];

  /* AI 运营管理工作台的导航：5 个核心页面，只有管理账号会看到 */
  const ADMIN_NAV = [
    { id: 'adm-app', label: '应用与运行', items: [
      { view: 'admin-apps', label: 'AI 应用中心', icon: 'apps' },
      { view: 'admin-monitor', label: 'Agent 运行监控', icon: 'auto' }
    ] },
    { id: 'adm-data', label: '数据与成本', items: [
      { view: 'admin-data', label: '数据中心维护', icon: 'data' },
      { view: 'admin-cost', label: '连接与费用 ROI', icon: 'profit' }
    ] },
    { id: 'adm-people', label: '成员与权限', items: [
      { view: 'admin-users', label: '授权中心（独立页）', icon: 'shield' }
    ] }
  ];
  const ADMIN_VIEWS = ADMIN_NAV.reduce(function (list, g) {
    return list.concat(g.items.map(function (i) { return i.view; }));
  }, []);

  /* 旧链接兼容：旧 hash / 旧视图名 → 新视图 */
  const ALIAS = {
    inspection: 'monitor', calendar: 'monitor', diagnosis: 'listing', competitor: 'competitor-monitor', daily: 'monitor', keyword: 'keyword-monitor', 'keyword-ops': 'keyword-monitor',
    'ads-ops': 'analytics', service: 'analytics', pricing: 'analytics', ads: 'analytics', profit: 'analytics',
    reports: 'analytics', products: 'data', selection: 'selection', sa: 'selAssist', research: 'research',
    'selection-profit': 'pricing', 'selection-prd': 'selection', 'keyword-research': 'selection',
    /* 旧页面已合并进 Agent 管理中心 */
    'agent-workspace': 'agent-center', automation: 'agent-center', 'office-connect': 'connect',
    /* 我的任务入口已下线，历史链接统一落到 AI 工作日志 */
    'my-tasks': 'ai-logs', tasks: 'ai-logs',
    /* 资源中心 / 系统管理改版：旧入口统一收口 */
    kb: 'knowledge', 'kb-products': 'knowledge', knowledgeBase: 'knowledge',
    'product-kb': 'knowledge', 'kb-doc': 'knowledge',
    modelconfig: 'connect', connectors: 'connect', 'connect-center': 'connect',
    users: 'team', 'grant-users': 'team', permissions: 'team',
    /* 目标 / 预警 / 责任分配：归属调整后落到对应业务页 */
    'goals': 'monitor', 'sales-goals': 'monitor',
    'alert-rules-center': 'monitor',
    'asin-owners-assign': 'team'
  };
  /* 页面标题 */
  const TITLES = {
    home: '运营导航', goals: '目标管理', 'alert-rules': '预警规则中心', 'asin-owners': 'ASIN 责任分配', monitor: '我的 ASIN 巡检', 'ai-assistant': 'AI 总司令',
    'ai-logs': 'AI 工作日志',
    listing: 'Listing 生成专家', 'keyword-monitor': '关键词监控助手', 'keyword-ops': '关键词监控助手',
    inventory: '供应链助手', analytics: '广告优化助手', 'competitor-monitor': 'asin竞品监控助手',
    selection: '选品助手', research: '选品项目', launch: '新品项目管理', promo: '新品推广监控',
    'ai-apps': 'AI 应用中心',
    'agent-center': 'Agent 管理中心',
    data: '数据中心', knowledge: '知识库', connect: '连接中心', team: '团队与权限',
    modelconfig: '连接中心', settings: '系统设置',
    /* AI 运营管理工作台 */
    'admin-apps': 'AI 应用中心 · 维护', 'admin-monitor': 'Agent 运行监控',
    'admin-data': '数据中心 · 维护', 'admin-cost': '连接与费用 ROI', 'admin-users': '授权中心'
  };

  /* 侧边栏固定宽度，不提供图标模式收缩；只持久化分组展开状态 */
  const N = { groups: {} };

  function load() {
    try {
      const raw = w.localStorage && w.localStorage.getItem(KEY);
      if (!raw) return;
      const o = JSON.parse(raw);
      N.groups = o.groups || {};
    } catch (e) { /* 忽略：无 localStorage 时用默认值 */ }
  }
  function save() {
    try {
      w.localStorage && w.localStorage.setItem(KEY, JSON.stringify({ groups: N.groups }));
    } catch (e) { /* 忽略 */ }
  }
  function isOpen(g) { return N.groups[g.id] !== false; }

  function svg(name) {
    return '<svg class="nav-ico" viewBox="0 0 24 24" aria-hidden="true">' + (ICO[name] || ICO.compas) + '</svg>';
  }

  function navList() {
    /* 管理员默认也看完整业务导航：管理入口作为附加一组挂在末尾，
       而不是替换整条侧边栏。这样既能看到全部业务页面，
       也不会因为切换 surface 而"侧边栏突然少一大半"。 */
    if (App.scope !== 'admin') return NAV;
    if (App.surface === 'admin') return NAV.concat(ADMIN_NAV);
    return NAV;
  }

  /* 运营账号的 Agent 入口按「用户权限」里勾选的范围收敛；
     其它业务模块入口保持原样，权限只管 Agent 与数据范围。 */
  const AGENT_SCOPED = ['monitor', 'ai-assistant', 'competitor-monitor', 'listing', 'keyword-monitor', 'inventory', 'analytics'];
  function itemVisible(it) {
    if (App.scope === 'admin') return true;
    const av = App.allowedViews;
    if (av && av.indexOf('*') < 0 && AGENT_SCOPED.indexOf(it.view) >= 0 && av.indexOf(it.view) < 0) return false;
    return true;
  }
  function visibleGroups() {
    return navList().map(function (g) {
      return Object.assign({}, g, { items: g.items.filter(itemVisible) });
    }).filter(function (g) { return g.items.length > 0; });
  }

  function html() {
    const groups = visibleGroups().map(function (g) {
      const open = isOpen(g);
      const items = g.items.map(function (it) {
        return '<button class="nav-link" data-nav="' + it.view + '" title="' + App.esc(it.label) + '">' +
          svg(it.icon) + '<span class="nav-label">' + App.esc(it.label) + '</span></button>';
      }).join('');
      return '<div class="nav-group' + (open ? '' : ' closed') + '" data-group="' + g.id + '">' +
        '<button class="nav-group-h" data-nav-group="' + g.id + '" title="' + App.esc(g.label) + '">' +
        '<span class="nav-group-t">' + App.esc(g.label) + '</span>' +
        '<svg class="nav-group-caret" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button>' +
        '<div class="nav-group-body">' + items + '</div></div>';
    }).join('');
    /* 管理账号可以在两套工作台之间直接切换 */
    let sw = '';
    if (App.scope === 'admin') {
      sw = App.surface === 'ops'
        ? '<button class="nav-switch" data-goto-scope="admin" title="回到 AI 运营管理工作台">⚙ AI 运营管理工作台</button>'
        : '<button class="nav-switch" data-goto-scope="ops" title="进入亚马逊 AI 智能工作台">↩ 运营工作台</button>';
    }
    return groups + (sw ? '<div class="nav-switch-wrap">' + sw + '</div>' : '');
  }

  /* 根据当前视图高亮。侧边栏宽度固定，这里不再切换任何收缩状态。 */
  function paint(view) {
    const root = document.getElementById('side-nav');
    if (!root) return;
    const current = ALIAS[view] || view;
    Array.prototype.forEach.call(root.querySelectorAll('[data-nav]'), function (b) {
      b.classList.toggle('active', b.dataset.nav === current);
    });
    Array.prototype.forEach.call(root.querySelectorAll('.nav-group'), function (g) {
      g.classList.toggle('closed', N.groups[g.dataset.group] === false);
    });
  }

  function toggleGroup(id) {
    N.groups[id] = N.groups[id] === false ? true : false;
    save(); paint(App.view);
  }

  /* 品牌区随工作台切换：管理台显示不同的名字，避免两套导航看起来像同一个页面 */
  function paintBrand() {
    const bt = document.querySelector('.brand-text');
    if (!bt) return;
    if (App.surface === 'admin') {
      bt.innerHTML = 'AI 运营管理工作台<span> 羊帆出海</span>';
    } else {
      bt.innerHTML = '亚马逊ai智能工作台<span> 羊帆出海</span>';
    }
    const ver = document.querySelector('.side-version');
    if (ver) ver.textContent = App.surface === 'admin' ? 'v1.0 · AI 运营管理工作台' : 'v1.0 · 亚马逊ai智能工作台 羊帆出海';
  }

  function mount() {
    load();
    const root = document.getElementById('side-nav');
    if (!root) return;
    root.innerHTML = html();
    paintBrand();
    paint(App.view);
    root.addEventListener('click', function (e) {
      const sw = e.target.closest('[data-goto-scope]');
      if (sw) {
        e.preventDefault();
        App.surface = sw.dataset.gotoScope;
        remount();
        if (App.navigateView) App.navigateView(App.surface === 'ops' ? 'home' : 'admin-apps');
        return;
      }
      const gh = e.target.closest('[data-nav-group]');
      if (gh) { e.preventDefault(); return toggleGroup(gh.dataset.navGroup); }
      const link = e.target.closest('[data-nav]');
      if (link) { e.preventDefault(); if (App.navigateView) App.navigateView(link.dataset.nav); }
    });
  }
  /* 登录身份确定后再挂一次，保证侧边栏是当前工作台那一套 */
  function remount() {
    const root = document.getElementById('side-nav');
    if (!root) return;
    root.innerHTML = html();
    paintBrand();
    paint(App.view);
  }

  w.WorkbenchNav = { mount: mount, remount: remount, paint: paint, NAV: NAV, ADMIN_NAV: ADMIN_NAV,
    ADMIN_VIEWS: ADMIN_VIEWS, ALIAS: ALIAS, TITLES: TITLES, state: N, toggleGroup: toggleGroup };
})(window);
