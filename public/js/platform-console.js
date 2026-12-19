/* 平台管理中心（创作者专属后台）
 *
 * 与客户运营工作台完全分开：这里管的是"生意"，不是"铺货"。
 * 九大模块：总览 / 客户 / 团队 / 兑换码 / 会员套餐 / Agent 运行 / 客户数据中心 / Skill 应用 / 连接费用 / 系统
 *
 * 数据原则：全部走 platform.* 接口（服务端校验 role=creator），
 * 页面上不写死任何统计数据，无数据显示 0 或「暂无」。
 */
(function (w) {
  'use strict';
  const App = w.App;

  const S = {
    nav: 'overview',        /* 当前模块 */
    boot: null,
    data: null,
    loading: false,
    err: '',
    /* 各模块自己的状态 */
    custQ: '', custStatus: '',
    openCustomer: null,     /* 客户详情 */
    custTab: 'profile',
    monitorFilter: { status: '', agent: '' },
    dc: { customerId: '', group: 'knowledge' },
    codeBatch: null
  };

  function arr(x) { return Array.isArray(x) ? x : []; }
  function esc(x) { return App.esc(x); }
  function num(x) { const n = Number(x); return isFinite(n) ? n : 0; }
  function yuan(x) { return '¥' + num(x).toLocaleString('zh-CN', { maximumFractionDigits: 0 }); }
  function pct(x) { return x === null || x === undefined ? '—' : x + '%'; }

  /* ---------------- 侧栏导航 ---------------- */
  const NAV = [
    { group: '平台经营', items: [
      { id: 'overview', name: '平台总览', icon: '◉', desc: '全平台经营及运行数据' },
      { id: 'customers', name: '客户管理', icon: '◔', desc: '所有注册及付费客户' },
      { id: 'teams', name: '团队管理', icon: '◑', desc: '团队空间及成员管理' },
      { id: 'grant', name: '授权中心', icon: '✦', desc: '给多少人开账号、发权限、复制凭证' },
      { id: 'codes', name: '兑换码管理', icon: '◈', desc: '生成、核销、续费、作废' },
      { id: 'plans', name: '会员与套餐', icon: '◇', desc: '会员权益、定价、有效期' }
    ] },
    { group: '平台运维', items: [
      { id: 'monitor', name: 'Agent 运行监控', icon: '◐', desc: '全平台任务及运行日志' },
      { id: 'datacenter', name: '客户数据中心', icon: '▤', desc: '客户文件、知识库及存储' },
      { id: 'preview', name: '客户工作台', icon: '▣', desc: '客户前后台及售后协助' },
      { id: 'apps', name: 'Skill 与应用管理', icon: '◆', desc: '统一维护平台应用' },
      { id: 'cost', name: '连接与费用', icon: '◌', desc: 'API、MCP 及模型成本' }
    ] },
    { group: '系统管理', items: [
      { id: 'audit', name: '安全与操作日志', icon: '◍', desc: '访问、权限及操作审计' },
      { id: 'settings', name: '平台设置', icon: '◎', desc: '系统配置与版本维护' }
    ] }
  ];

  function navHtml() {
    return '<aside class="pc-side">' +
      '<div class="pc-brand"><span class="pc-logo">✦</span><div><b>平台管理中心</b>' +
      '<small>羊帆出海 · 创作者</small></div></div>' +
      '<nav class="pc-nav">' + NAV.map(function (g) {
        return '<div class="pc-nav-g"><span class="pc-nav-t">' + esc(g.group) + '</span>' +
          g.items.map(function (it) {
            return '<button class="pc-nav-i' + (S.nav === it.id ? ' on' : '') + '" data-act="pc.go" data-v="' + it.id + '">' +
              '<i>' + esc(it.icon) + '</i><span>' + esc(it.name) + '</span></button>';
          }).join('') + '</div>';
      }).join('') + '</nav>' +
      '<div class="pc-side-f"><span>v1.0 · 创作者后台</span>' +
      '<button class="pc-logout" data-act="pc.logout">退出</button></div></aside>';
  }

  /* ---------------- 顶部 ---------------- */
  function headHtml() {
    const it = findNav(S.nav);
    return '<header class="pc-head">' +
      '<div><h1 class="pc-h1">' + esc(it ? it.name : '平台管理中心') + '</h1>' +
      '<p class="pc-sub">' + esc(it ? it.desc : '') + '</p></div>' +
      '<div class="pc-head-r">' +
      '<span class="pc-env">创作者后台</span>' +
      '<button class="btn sm" data-act="pc.refresh">↻ 刷新</button>' +
      '</div></header>';
  }

  function findNav(id) {
    for (let i = 0; i < NAV.length; i++) {
      const f = NAV[i].items.find(function (x) { return x.id === id; });
      if (f) return f;
    }
    return null;
  }

  /* ---------------- 渲染入口 ---------------- */
  function render() {
    if (S.err) {
      return '<div class="pc">' + navHtml() + '<main class="pc-main">' +
        '<div class="pc-err"><b>无法加载平台数据</b><div>' + esc(S.err) + '</div>' +
        '<button class="btn sm primary" data-act="pc.refresh">重试</button></div>' +
        '</main></div>';
    }
    return '<div class="pc">' + navHtml() + '<main class="pc-main">' +
      headHtml() + body() + '</main></div>';
  }

  function body() {
    if (S.loading) return '<div class="pc-load">正在读取平台数据…</div>';
    switch (S.nav) {
      case 'overview': return overviewView();
      case 'customers': return customersView();
      case 'teams': return teamsView();
      case 'grant': return grantView();
      case 'codes': return codesView();
      case 'plans': return plansView();
      case 'monitor': return monitorView();
      case 'datacenter': return dcView();
      case 'preview': return previewView();
      case 'apps': return appsView();
      case 'cost': return costView();
      case 'audit': return auditView();
      case 'settings': return settingsView();
      default: return overviewView();
    }
  }

  /* ================= 1. 平台总览 ================= */
  /* 授权中心：直接内嵌独立的 grant.html。
     为什么不重写：授权中心的表单、批量导入、凭证复制逻辑都在 grant.js 里，
     已经验证可用，重写一遍只会引入新 bug。内嵌后功能与独立页完全一致。 */
  function grantView() {
    const acc = S.data && S.data.kpi && S.data.kpi.accounts;
    const stat = acc
      ? '<div class="pc-kpis">' +
        card('全部账号', acc.total, '不含演示账号', '◉') +
        card('正常使用', acc.active, '', '✓', 'green') +
        card('运营成员', acc.ops, '', '◇') +
        card('管理员', acc.admin, '', '✦', 'orange') +
        card('本月新增', acc.newThisMonth, '', '◈') +
        '</div>'
      : '';
    return '<div class="pc-head"><div><h2>授权中心</h2>' +
      '<p class="pc-sub">给多少人开账号都在这里完成。账号凭证可一键复制发给对方，与运营工作台完全隔离。</p></div>' +
      '<button class="btn sm" data-act="pc.grantopen" title="在新标签页打开">在新窗口打开 ↗</button></div>' +
      stat +
      '<div class="pc-grant-wrap"><iframe class="pc-grant-frame" src="/grant.html?embed=1&sharecode=' +
      esc(sharecode()) + '" title="授权中心"></iframe></div>';
  }

  function card(label, value, sub, icon, tone) {
    return '<div class="pc-kpi' + (tone ? ' ' + tone : '') + '">' +
      '<div class="pc-kpi-h"><span>' + esc(label) + '</span><i>' + esc(icon || '') + '</i></div>' +
      '<div class="pc-kpi-v">' + esc(String(value == null ? 0 : value)) + '</div>' +
      (sub ? '<div class="pc-kpi-s">' + esc(sub) + '</div>' : '') + '</div>';
  }

  function sharecode() {
    try { return new URLSearchParams(location.search).get('sharecode') || ''; } catch (e) { return ''; }
  }

  function overviewView() {
    const d = S.data || {};
    const k = d.kpi || {};
    const trend = arr(d.trend);
    const todos = arr(d.todos);

    const cards = [
      { label: '累计注册客户', value: k.customers, sub: '其中团队 ' + num(k.teamCustomers) + ' · 个人 ' + num(k.personalCustomers), icon: '◔' },
      { label: '有效付费客户', value: k.paidCustomers, sub: '有效会员 ' + num(k.activeCustomers) + ' 个', icon: '◇' },
      { label: '本月收入', value: yuan(k.revenueMonth), sub: '累计 ' + yuan(k.revenueTotal), icon: '◈' },
      { label: '即将到期', value: k.expiring, sub: '7 天内需跟进续费', icon: '◎', warn: num(k.expiring) > 0 },
      { label: '今日 Agent 任务', value: k.taskToday, sub: '成功率 ' + pct(k.successRate), icon: '◐' },
      { label: '活跃客户', value: k.dau + ' / ' + k.mau, sub: '近 7 天 / 近 30 天登录', icon: '◑' },
      /* 已开授权账号：创作者最常问「我一共给多少人开了号」 */
      { label: '已开授权账号', value: (k.accounts && k.accounts.total) || 0,
        sub: (k.accounts ? '运营 ' + num(k.accounts.ops) + ' · 管理员 ' + num(k.accounts.admin) +
          (k.accounts.newThisMonth ? ' · 本月新增 ' + num(k.accounts.newThisMonth) : '') : ''), icon: '✦' }
    ];

    /* 趋势图：纯 SVG 折线，数据来自真实日志 */
    const max = Math.max(1, Math.max.apply(null, trend.map(function (t) { return t.value; }).concat([1])));
    const W = 640, H = 120, pad = 8;
    const pts = trend.map(function (t, i) {
      const x = pad + i * ((W - pad * 2) / Math.max(1, trend.length - 1));
      const y = H - pad - (t.value / max) * (H - pad * 2);
      return x + ',' + y;
    }).join(' ');

    return '<div class="pc-cards">' + cards.map(function (c) {
      return '<div class="pc-card' + (c.warn ? ' warn' : '') + '">' +
        '<div class="pc-card-h"><span>' + esc(c.label) + '</span><i>' + esc(c.icon) + '</i></div>' +
        '<div class="pc-card-v">' + esc(String(c.value)) + '</div>' +
        '<div class="pc-card-s">' + esc(c.sub) + '</div></div>';
    }).join('') + '</div>' +

      '<div class="pc-row">' +
      '<section class="pc-box">' +
      '<div class="pc-box-h"><b>Agent 运行趋势</b><span>近 7 天任务数</span></div>' +
      (trend.some(function (t) { return t.value > 0; })
        ? '<svg class="pc-spark" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">' +
          '<polyline points="' + pts + '" fill="none" stroke="#7C5CFF" stroke-width="2.4" stroke-linejoin="round"/>' +
          '<polyline points="' + pts + ' ' + (W - pad) + ',' + (H - pad) + ' ' + pad + ',' + (H - pad) + '" fill="rgba(124,92,255,.10)" stroke="none"/>' +
          '</svg>' +
          '<div class="pc-spark-x">' + trend.map(function (t) { return '<span>' + esc(t.day) + '</span>'; }).join('') + '</div>'
        : '<div class="pc-empty">近 7 天还没有任务执行记录</div>') +
      '</section>' +

      '<section class="pc-box">' +
      '<div class="pc-box-h"><b>平台待办</b><span>' + todos.length + ' 项</span></div>' +
      (todos.length
        ? '<div class="pc-todos">' + todos.map(function (t) {
          return '<div class="pc-todo ' + esc(t.tone) + '" data-act="pc.todo" data-v="' + esc(t.act) + '">' +
            '<b>' + esc(t.title) + '</b><span>' + esc(t.desc) + '</span></div>';
        }).join('') + '</div>'
        : '<div class="pc-empty">没有待处理事项</div>') +
      '</section></div>' +

      '<div class="pc-note">' + esc(d.note || '') + '</div>';
  }

  /* ================= 2. 客户管理 ================= */
  function customersView() {
    if (S.openCustomer) return customerDetailView();
    const list = arr((S.data || {}).customers);
    return '<div class="pc-toolbar">' +
      '<input class="pc-search" id="pcCustQ" placeholder="搜索客户名称 / 编号 / 联系人" value="' + esc(S.custQ) + '" data-chg="pc.custQ" />' +
      '<select class="pc-sel" data-chg="pc.custStatus">' +
      ['', 'active', 'expired', 'paused'].map(function (v) {
        const t = { '': '全部状态', active: '会员有效', expired: '已过期', paused: '已暂停' }[v];
        return '<option value="' + v + '"' + (S.custStatus === v ? ' selected' : '') + '>' + t + '</option>';
      }).join('') + '</select>' +
      '<span style="flex:1"></span>' +
      '<button class="btn sm primary" data-act="pc.custNew">＋ 新建客户</button>' +
      '</div>' +

      (list.length ? '<div class="pc-table"><div class="pc-tr pc-th">' +
        '<span>客户</span><span>类型</span><span>会员</span><span>到期</span><span>任务</span><span>资料</span><span>累计消费</span><span></span></div>' +
        list.map(function (c) {
          const dl = c.daysLeft;
          const tone = c.status !== 'active' ? 'gray' : (dl !== null && dl <= 7 ? 'orange' : 'green');
          const dlText = c.status !== 'active' ? '已失效' : (dl === null ? '—' : dl + ' 天');
          return '<div class="pc-tr" data-act="pc.custOpen" data-id="' + esc(c.id) + '">' +
            '<span class="pc-cust"><b>' + esc(c.name) + '</b><small>' + esc(c.code) + '</small></span>' +
            '<span>' + (c.type === 'team' ? '团队' : '个人') + '</span>' +
            '<span>' + esc(c.planName) + '</span>' +
            '<span class="pc-badge ' + tone + '">' + dlText + '</span>' +
            '<span>' + num(c.taskCount) + '</span>' +
            '<span>' + num(c.fileCount) + '</span>' +
            '<span>' + yuan(c.spend) + '</span>' +
            '<span class="pc-go">详情 ›</span></div>';
        }).join('') + '</div>'
        : '<div class="pc-empty-box"><b>还没有客户</b><div>用「新建客户」或「兑换码」开通第一个工作空间。</div></div>');
  }

  const CUST_TABS = [
    { id: 'profile', name: '客户概况' },
    { id: 'members', name: '成员权限' },
    { id: 'files', name: '上传资料' },
    { id: 'tasks', name: 'Agent 记录' },
    { id: 'revenue', name: '会员记录' },
    { id: 'audit', name: '操作记录' }
  ];

  function customerDetailView() {
    const d = S.data || {};
    const c = d.customer || {};
    const t = d.tabs || {};
    return '<button class="btn sm pc-back" data-act="pc.custBack">← 返回客户列表</button>' +
      '<div class="pc-cust-h">' +
      '<div class="pc-cust-h-l"><div class="pc-cust-ava">' + esc((c.name || '?').slice(0, 1)) + '</div>' +
      '<div><h2>' + esc(c.name) + '</h2>' +
      '<p>' + esc(c.code) + ' · ' + (c.type === 'team' ? '团队版' : '个人版') + ' · ' + esc(c.planName) + '</p></div></div>' +
      '<div class="pc-cust-h-r">' +
      '<span class="pc-badge ' + (c.status === 'active' ? 'green' : 'gray') + '">' +
      (c.status === 'active' ? '会员有效 · 剩 ' + (c.daysLeft === null ? '—' : c.daysLeft + ' 天') : '会员已失效') + '</span>' +
      '<button class="btn sm" data-act="pc.custRenew" data-id="' + esc(c.id) + '">续费</button>' +
      '<button class="btn sm" data-act="pc.custEdit" data-id="' + esc(c.id) + '">编辑</button>' +
      '</div></div>' +

      '<div class="pc-mini">' +
      [['团队成员', (arr(t.members).length) + '/' + num(c.seatsMax)],
        ['绑定店铺', num(c.stores)],
        ['Agent 任务', arr(t.tasks).length],
        ['上传资料', num((t.files || {}).total)],
        ['累计消费', yuan((t.revenue || {}).total)]
      ].map(function (x) {
        return '<div><span>' + x[0] + '</span><b>' + x[1] + '</b></div>';
      }).join('') + '</div>' +

      '<div class="pc-tabs">' + CUST_TABS.map(function (x) {
        return '<button class="' + (S.custTab === x.id ? 'on' : '') + '" data-act="pc.custTab" data-v="' + x.id + '">' + x.name + '</button>';
      }).join('') + '</div>' +

      '<div class="pc-tabbody">' + custTabBody(S.custTab, t, c) + '</div>';
  }

  function custTabBody(tab, t, c) {
    if (tab === 'profile') {
      return '<div class="pc-kv">' +
        [['客户编号', c.code], ['客户类型', c.type === 'team' ? '团队空间' : '个人空间'],
          ['当前套餐', c.planName], ['会员到期', c.expireAt || '—'],
          ['成员上限', num(c.seatsMax)], ['联系人', c.contact || '—'],
          ['联系电话', c.phone || '—'], ['加入时间', String(c.memberSince || '').slice(0, 10)],
          ['备注', c.note || '—']].map(function (x) {
          return '<div><span>' + esc(x[0]) + '</span><b>' + esc(String(x[1])) + '</b></div>';
        }).join('') + '</div>';
    }
    if (tab === 'members') {
      const ms = arr(t.members);
      if (!ms.length) return '<div class="pc-empty">该客户还没有绑定成员账号。团队版可添加成员并分配店铺与功能权限。</div>';
      return '<div class="pc-table"><div class="pc-tr pc-th"><span>成员</span><span>岗位</span><span>登录账号</span><span>最近登录</span></div>' +
        ms.map(function (m) {
          return '<div class="pc-tr"><span><b>' + esc(m.name) + '</b></span><span>' + esc(m.role) + '</span>' +
            '<span>' + esc(m.email || m.phone || '—') + '</span><span>' + esc(String(m.lastLoginAt || '—').slice(0, 16)) + '</span></div>';
        }).join('') + '</div>';
    }
    if (tab === 'files') {
      const f = t.files || { list: [] };
      if (!arr(f.list).length) return '<div class="pc-empty">该客户还没有上传资料或生成成果。</div>';
      return '<div class="pc-files">' + arr(f.list).map(function (x) {
        return '<div class="pc-file"><span class="pc-file-i">' + (x.kind === 'artifact' ? '◆' : '▤') + '</span>' +
          '<div><b>' + esc(x.name) + '</b><small>' + esc(x.source) + ' · ' + esc(String(x.at || '').slice(0, 10)) + '</small></div></div>';
      }).join('') + '</div>';
    }
    if (tab === 'tasks') {
      const ts = arr(t.tasks);
      if (!ts.length) return '<div class="pc-empty">暂无 Agent 执行记录。</div>';
      return '<div class="pc-table"><div class="pc-tr pc-th"><span>任务</span><span>状态</span><span>耗时</span><span>时间</span></div>' +
        ts.map(function (x) {
          return '<div class="pc-tr"><span>' + esc(x.question || x.name) + '</span>' +
            '<span class="pc-badge ' + (x.ok ? 'green' : 'red') + '">' + (x.ok ? '成功' : '失败') + '</span>' +
            '<span>' + Math.round(num(x.ms) / 1000) + 's</span>' +
            '<span>' + esc(String(x.at || '').slice(0, 16)) + '</span></div>';
        }).join('') + '</div>';
    }
    if (tab === 'revenue') {
      const r = t.revenue || { list: [], total: 0 };
      if (!arr(r.list).length) return '<div class="pc-empty">暂无消费记录。</div>';
      return '<div class="pc-table"><div class="pc-tr pc-th"><span>时间</span><span>类型</span><span>套餐</span><span>金额</span></div>' +
        arr(r.list).map(function (x) {
          return '<div class="pc-tr"><span>' + esc(String(x.at || '').slice(0, 16)) + '</span>' +
            '<span>' + (x.kind === 'renew' ? '续费' : '兑换激活') + '</span>' +
            '<span>' + esc(x.planId || '') + '</span><span>' + yuan(x.amount) + '</span></div>';
        }).join('') + '</div>';
    }
    if (tab === 'audit') {
      const au = arr(t.audit);
      if (!au.length) return '<div class="pc-empty">暂无操作记录。</div>';
      return '<div class="pc-list">' + au.map(function (x) {
        return '<div class="pc-li"><b>' + esc(x.action || '操作') + '</b><span>' + esc(String(x.at || '').slice(0, 16)) + '</span></div>';
      }).join('') + '</div>';
    }
    return '';
  }

  /* ================= 3. 团队管理 ================= */
  function teamsView() {
    const list = arr((S.data || {}).customers).filter(function (c) { return c.type === 'team'; });
    return '<div class="pc-note-top">团队版 = 个人版 + 成员管理、店铺分配、协作权限、团队共享知识库。' +
      '个人空间可直接升级为团队空间，原有资料与记忆保留。</div>' +
      (list.length
        ? '<div class="pc-cards pc-cards-3">' + list.map(function (c) {
          return '<div class="pc-card" data-act="pc.custOpen" data-id="' + esc(c.id) + '">' +
            '<div class="pc-card-h"><span>' + esc(c.name) + '</span><i>◑</i></div>' +
            '<div class="pc-card-v">' + num(c.seatsMax) + ' 座</div>' +
            '<div class="pc-card-s">' + esc(c.code) + ' · ' + esc(c.planName) + '</div></div>';
        }).join('') + '</div>'
        : '<div class="pc-empty-box"><b>还没有团队客户</b><div>在客户管理里新建时选择「团队」，或把个人客户升级为团队。</div></div>');
  }

  /* ================= 4. 兑换码 ================= */
  function codesView() {
    const d = S.data || {};
    const codes = arr(d.codes);
    const plans = arr(d.plans);
    const unused = codes.filter(function (c) { return c.status === 'unused'; }).length;
    const used = codes.filter(function (c) { return c.status === 'used'; }).length;
    return '<div class="pc-cards pc-cards-4">' +
      [['总兑换码', codes.length], ['未核销', unused], ['已核销', used],
        ['可作废', codes.filter(function (c) { return c.status !== 'used'; }).length]].map(function (x) {
        return '<div class="pc-card sm"><div class="pc-card-h"><span>' + x[0] + '</span></div>' +
          '<div class="pc-card-v">' + x[1] + '</div></div>';
      }).join('') + '</div>' +

      '<div class="pc-toolbar">' +
      '<select class="pc-sel" id="codePlan">' + plans.map(function (p) {
        return '<option value="' + esc(p.id) + '">' + esc(p.name) + ' · ' + esc(p.days) + ' 天 · ' + yuan(p.price) + '</option>';
      }).join('') + '</select>' +
      '<input class="pc-sel" id="codeCount" type="number" min="1" max="200" value="10" style="width:88px" />' +
      '<button class="btn sm primary" data-act="pc.codeGen">生成兑换码</button>' +
      '<span style="flex:1"></span>' +
      '<button class="btn sm" data-act="pc.codeRedeem">手动核销</button>' +
      '</div>' +

      (codes.length
        ? '<div class="pc-table"><div class="pc-tr pc-th"><span>兑换码</span><span>套餐</span><span>天数</span><span>状态</span><span>使用方</span><span>生成时间</span><span></span></div>' +
          codes.slice(0, 100).map(function (c) {
            const tone = c.status === 'unused' ? 'blue' : (c.status === 'used' ? 'green' : 'gray');
            const label = c.status === 'unused' ? '未核销' : (c.status === 'used' ? '已核销' : '已作废');
            return '<div class="pc-tr"><span class="pc-mono">' + esc(c.code) + '</span>' +
              '<span>' + esc(c.planName) + '</span><span>' + num(c.days) + '</span>' +
              '<span class="pc-badge ' + tone + '">' + label + '</span>' +
              '<span>' + esc(c.usedByName || '—') + '</span>' +
              '<span>' + esc(String(c.createdAt || '').slice(0, 10)) + '</span>' +
              '<span>' + (c.status === 'unused' ? '<button class="pc-link" data-act="pc.codeVoid" data-id="' + esc(c.id) + '">作废</button>' : '') + '</span></div>';
          }).join('') + '</div>'
        : '<div class="pc-empty-box"><b>还没有兑换码</b><div>选择套餐后点「生成兑换码」，把码发给客户即可激活会员。</div></div>');
  }

  /* ================= 5. 会员套餐 ================= */
  function plansView() {
    const plans = arr((S.data || {}).plans);
    return '<div class="pc-plans">' + plans.map(function (p) {
      return '<div class="pc-plan' + (p.id === 'team' ? ' hot' : '') + '">' +
        (p.id === 'team' ? '<span class="pc-plan-tag">推荐</span>' : '') +
        '<div class="pc-plan-h"><b>' + esc(p.name) + '</b><small>' + esc(p.desc) + '</small></div>' +
        '<div class="pc-plan-p">' + (p.price ? yuan(p.price) : '免费') + '<i>/ ' + p.days + ' 天</i></div>' +
        '<ul>' + arr(p.features).map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('') + '</ul>' +
        '<div class="pc-plan-f">成员上限 ' + p.seats + ' 人</div></div>';
    }).join('') + '</div>';
  }

  /* ================= 6. Agent 运行监控 ================= */
  function monitorView() {
    const d = S.data || {};
    const tasks = arr(d.tasks);
    const STATUS = { running: ['运行中', 'blue'], done: ['已完成', 'green'], failed: ['失败', 'red'] };
    return '<div class="pc-cards pc-cards-4">' +
      [['总任务', d.total], ['运行中', d.running], ['已完成', d.done], ['失败', d.failed]].map(function (x) {
        return '<div class="pc-card sm"><div class="pc-card-h"><span>' + x[0] + '</span></div>' +
          '<div class="pc-card-v">' + num(x[1]) + '</div></div>';
      }).join('') + '</div>' +

      '<div class="pc-toolbar">' +
      '<select class="pc-sel" data-chg="pc.monStatus">' +
      [['', '全部状态'], ['done', '已完成'], ['failed', '失败'], ['running', '运行中']].map(function (o) {
        return '<option value="' + o[0] + '"' + (S.monitorFilter.status === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select>' +
      '<button class="btn sm" data-act="pc.monReload">应用筛选</button>' +
      '<span style="flex:1"></span><span class="pc-hint">' + esc(d.note || '') + '</span></div>' +

      (tasks.length
        ? '<div class="pc-table"><div class="pc-tr pc-th"><span>Agent</span><span>任务</span><span>状态</span><span>耗时</span><span>时间</span><span>失败原因</span></div>' +
          tasks.map(function (t) {
            const st = STATUS[t.status] || ['未知', 'gray'];
            return '<div class="pc-tr"><span><b>' + esc(t.agentName || t.agent) + '</b></span>' +
              '<span class="pc-ellip">' + esc(String(t.question || '').slice(0, 40)) + '</span>' +
              '<span class="pc-badge ' + st[1] + '">' + st[0] + '</span>' +
              '<span>' + Math.round(num(t.ms) / 1000) + 's</span>' +
              '<span>' + esc(String(t.at || '').slice(5, 16)) + '</span>' +
              '<span class="pc-ellip pc-err-t">' + esc(String(t.error || '—').slice(0, 30)) + '</span></div>';
          }).join('') + '</div>'
        : '<div class="pc-empty-box"><b>暂无执行记录</b><div>' + esc(d.note || '') + '</div></div>');
  }

  /* ================= 7. 客户数据中心 ================= */
  function dcView() {
    const d = S.data || {};
    const custs = arr(d.customers);
    const groups = arr(d.groups);
    const files = (d.files || {})[S.dc.group] || [];
    const sum = d.summary || {};
    return '<div class="pc-cards pc-cards-4">' +
      [['客户空间', sum.customers], ['全平台文件', sum.files], ['知识库文件', sum.knowledge], ['Agent 成果', sum.artifacts]].map(function (x) {
        return '<div class="pc-card sm"><div class="pc-card-h"><span>' + x[0] + '</span></div>' +
          '<div class="pc-card-v">' + num(x[1]) + '</div></div>';
      }).join('') + '</div>' +

      '<div class="pc-dc">' +
      '<aside class="pc-dc-l"><div class="pc-dc-h">客户空间</div>' +
      custs.map(function (c) {
        return '<button class="pc-dc-i' + (S.dc.customerId === c.id ? ' on' : '') + '" data-act="pc.dcCust" data-id="' + esc(c.id) + '">' +
          '<span>' + esc(c.name) + '</span><i>' + num(c.files) + '</i></button>';
      }).join('') + (custs.length ? '' : '<div class="pc-empty sm">暂无客户</div>') + '</aside>' +

      '<aside class="pc-dc-m"><div class="pc-dc-h">文件分类</div>' +
      groups.map(function (g) {
        return '<button class="pc-dc-i' + (S.dc.group === g.key ? ' on' : '') + '" data-act="pc.dcGroup" data-v="' + esc(g.key) + '">' +
          '<span>' + esc(g.name) + '</span><i>' + num(g.count) + '</i></button>';
      }).join('') + '</aside>' +

      '<section class="pc-dc-r"><div class="pc-dc-h">文件详情</div>' +
      (files.length
        ? '<div class="pc-files">' + files.map(function (f) {
          return '<div class="pc-file"><span class="pc-file-i">' + (f.kind === 'artifact' ? '◆' : '▤') + '</span>' +
            '<div><b>' + esc(f.name) + '</b><small>' + esc(f.folder) + ' · ' + esc(f.source) + ' · ' + esc(String(f.at || '').slice(0, 10)) + '</small></div></div>';
        }).join('') + '</div>'
        : '<div class="pc-empty">' + esc(d.note || '这个分类下还没有文件。') + '</div>') +
      '</section></div>';
  }

  /* ================= 8. 客户工作台预览 ================= */
  function previewView() {
    const custs = arr((S.data || {}).customers);
    return '<div class="pc-note-top">这里可以查看某个客户的真实工作台，用于售后协助与问题定位。' +
      '以创作者身份进入时只做只读查看，不代替客户操作。</div>' +
      (custs.length
        ? '<div class="pc-cards pc-cards-3">' + custs.map(function (c) {
          return '<div class="pc-card" data-act="pc.custOpen" data-id="' + esc(c.id) + '">' +
            '<div class="pc-card-h"><span>' + esc(c.name) + '</span><i>▣</i></div>' +
            '<div class="pc-card-v" style="font-size:15px">' + esc(c.code) + '</div>' +
            '<div class="pc-card-s">' + esc(c.planName) + ' · ' + (c.status === 'active' ? '有效' : '已失效') + '</div></div>';
        }).join('') + '</div>'
        : '<div class="pc-empty-box"><b>还没有客户</b><div>创建客户后，可在这里预览其工作台。</div></div>');
  }

  /* ================= 9. Skill 与应用 ================= */
  function appsView() {
    const d = S.data || {};
    const s = d.summary || {};
    const agents = arr(d.agents);
    return '<div class="pc-cards pc-cards-4">' +
      [['Agent', s.agents], ['Skill / 能力', s.skills], ['工作流', s.workflows], ['已上线', s.live]].map(function (x) {
        return '<div class="pc-card sm"><div class="pc-card-h"><span>' + x[0] + '</span></div>' +
          '<div class="pc-card-v">' + num(x[1]) + '</div></div>';
      }).join('') + '</div>' +

      '<div class="pc-apps">' + agents.map(function (a) {
        return '<div class="pc-app">' +
          '<div class="pc-app-h"><span class="pc-app-i">' + esc(a.icon || '◆') + '</span>' +
          '<div><b>' + esc(a.name) + '</b><small>' + esc(a.role || '') + '</small></div>' +
          '<span class="pc-badge green">' + esc(a.version) + ' · 已上线</span></div>' +
          '<p>' + esc(a.desc || '') + '</p>' +
          '<div class="pc-app-m">' +
          '<span>Skill ' + num(a.skillCount) + '</span>' +
          '<span>工具 ' + num(a.toolCount) + '</span>' +
          '<span>' + esc(a.agentId || '') + '</span></div>' +
          '</div>';
      }).join('') + '</div>' +
      '<div class="pc-note">' + esc(d.note || '') + '</div>';
  }

  /* ================= 10. 连接与费用 ================= */
  function costView() {
    const d = S.data || {};
    const st = d.stats || {};
    const models = arr(d.models);
    const mcps = arr(d.mcps);
    const pr = d.pricing || {};
    return '<div class="pc-cards pc-cards-4">' +
      [['模型调用', num(st.calls) + ' 次'], ['Token 消耗', (num(st.tokens) / 1000).toFixed(1) + 'K'],
        ['模型成本', yuan(st.modelCost)], ['MCP 工具', num(st.mcpTools) + ' 个']].map(function (x) {
        return '<div class="pc-card sm"><div class="pc-card-h"><span>' + x[0] + '</span></div>' +
          '<div class="pc-card-v">' + esc(x[1]) + '</div></div>';
      }).join('') + '</div>' +

      '<div class="pc-row">' +
      '<section class="pc-box"><div class="pc-box-h"><b>模型连接</b><span>' + models.length + ' 个</span></div>' +
      (models.length ? '<div class="pc-list">' + models.map(function (m) {
        return '<div class="pc-li"><b>' + esc(m.name) + '</b>' +
          '<span class="pc-badge ' + (m.configured ? 'green' : 'orange') + '">' + (m.configured ? '已配置' : '未配置') + '</span></div>';
      }).join('') + '</div>' : '<div class="pc-empty">暂无模型配置</div>') + '</section>' +

      '<section class="pc-box"><div class="pc-box-h"><b>MCP 与第三方</b><span>' + mcps.length + ' 个</span></div>' +
      (mcps.length ? '<div class="pc-list">' + mcps.map(function (m) {
        return '<div class="pc-li"><b>' + esc(m.name) + '</b>' +
          '<span class="pc-hint">' + num(m.tools) + ' 工具 · ' + esc(m.status || '') + '</span></div>';
      }).join('') + '</div>' : '<div class="pc-empty">暂无 MCP 连接</div>') + '</section></div>' +

      '<div class="pc-note">计费口径：输入 ' + yuan(pr.inputPerM) + '/百万 token，输出 ' + yuan(pr.outputPerM) +
      '/百万 token，MCP 每次 ' + yuan(pr.mcpCreditYuan) + '。以上为按真实调用量估算，不是账单。</div>';
  }

  /* ================= 11. 安全与操作日志 ================= */
  function auditView() {
    const d = S.data || {};
    const users = arr(d.users);
    return '<div class="pc-note-top">平台访问与权限审计。所有管理员与创作者的登录、增删改操作都会记录在此。</div>' +
      '<div class="pc-table"><div class="pc-tr pc-th"><span>账号</span><span>身份</span><span>状态</span><span>最近登录</span></div>' +
      (users.length ? users.map(function (u) {
        return '<div class="pc-tr"><span><b>' + esc(u.name) + '</b><small style="display:block;color:#9A93C4;font-size:10px">' + esc(u.email || u.phone || '') + '</small></span>' +
          '<span>' + esc(u.role === 'creator' ? '创作者' : (u.role === 'admin' ? '管理员' : '运营')) + '</span>' +
          '<span class="pc-badge ' + (u.status === 'active' ? 'green' : 'gray') + '">' + (u.status === 'active' ? '正常' : '停用') + '</span>' +
          '<span>' + esc(String(u.lastLoginAt || '—').slice(0, 16)) + '</span></div>';
      }).join('') : '<div class="pc-empty-box">暂无账号记录</div>') + '</div>';
  }

  /* ================= 12. 平台设置 ================= */
  function settingsView() {
    const d = S.data || {};
    return '<div class="pc-note-top">系统配置与版本维护。这些设置影响全平台，改动前请确认。</div>' +
      '<div class="pc-kv">' +
      [['平台版本', d.version || 'v1.0.0'], ['运行环境', d.env || '生产'],
        ['数据存储', d.storage || '本地 JSON'], ['创作者账号', d.creator || '—'],
        ['客户总数', num((d.kpi || {}).customers)]].map(function (x) {
        return '<div><span>' + esc(x[0]) + '</span><b>' + esc(String(x[1])) + '</b></div>';
      }).join('') + '</div>';
  }

  /* ---------------- 数据加载 ---------------- */
  const CALLS = {
    overview: 'platform.overview',
    customers: 'platform.customers',
    teams: 'platform.customers',
    codes: 'platform.codes',
    plans: 'platform.plans',
    monitor: 'platform.monitor',
    datacenter: 'platform.datacenter',
    preview: 'platform.customers',
    apps: 'platform.apps',
    cost: 'admin.roi',
    audit: 'platform.audit',
    settings: 'platform.settings'
  };

  async function load() {
    S.loading = true;
    S.err = '';
    if (App.view === 'admin-roi') App.render();
    const act = CALLS[S.nav] || 'platform.overview';
    let payload = {};
    if (S.nav === 'customers' || S.nav === 'teams' || S.nav === 'preview') {
      payload = { q: S.custQ, status: S.custStatus };
    }
    if (S.nav === 'monitor') payload = { filter: S.monitorFilter };
    try {
      const r = await App.call(act, payload, true);
      if (!r || !r.ok) {
        S.err = (r && r.error) || '平台数据加载失败';
        S.loading = false;
        return;
      }
      S.data = r;
    } catch (e) {
      S.err = e && e.message ? e.message : '网络异常';
    }
    S.loading = false;
    if (App.view === 'admin-roi') App.render();
  }

  /* ---------------- 动作 ---------------- */
  function bind() {
    w.Views = w.Views || {};
    w.Views.actions = w.Views.actions || {};
    const A = (w.Views.actions.pc = w.Views.actions.pc || {});

    A['grantopen'] = function () {
      w.open('/grant.html?sharecode=' + sharecode(), '_blank');
    };

    A['go'] = A['pc.go'] = function (ds) {
      S.nav = ds.v;
      S.openCustomer = null;
      S.custTab = 'profile';
      if (S.nav === 'datacenter') S.dc = { customerId: '', group: 'knowledge' };
      return load();
    };
    A['pc.refresh'] = function () { return load(); };
    A['pc.todo'] = function (ds) { return A['pc.go']({ v: ds.v }); };

    /* 客户 */
    A['pc.custOpen'] = async function (ds) {
      S.loading = true; App.render();
      const r = await App.call('platform.customer.get', { id: ds.id }, true);
      S.loading = false;
      if (!r || !r.ok) { S.err = (r && r.error) || '读取客户失败'; App.render(); return; }
      S.openCustomer = r;
      S.data = r;
      S.custTab = 'profile';
      App.render();
    };
    A['pc.custBack'] = function () { S.openCustomer = null; return load(); };
    A['pc.custTab'] = function (ds) { S.custTab = ds.v; App.render(); };
    A['pc.custNew'] = function () {
      App.modal({
        title: '新建客户工作空间',
        body: '<div class="pc-form">' +
          '<label>客户/公司名称</label><input id="ncName" class="au-in" placeholder="例如：星海跨境科技" />' +
          '<label>空间类型</label><select id="ncType" class="au-in"><option value="personal">个人空间</option><option value="team">团队空间</option></select>' +
          '<label>套餐</label><select id="ncPlan" class="au-in">' +
          [['personal', '个人版 ¥199/月'], ['team', '团队版 ¥399/月'], ['trial', '试用版 7 天']].map(function (x) {
            return '<option value="' + x[0] + '">' + x[1] + '</option>';
          }).join('') + '</select>' +
          '<label>联系人（可选）</label><input id="ncContact" class="au-in" placeholder="姓名" />' +
          '</div>',
        footer: '<button class="btn" data-act="modal-close">取消</button>' +
          '<button class="btn primary" data-act="pc.custCreate">创建</button>'
      });
    };
    A['pc.custCreate'] = async function () {
      const g = function (id) { const el = document.getElementById(id); return el ? el.value : ''; };
      const r = await App.call('platform.customer.create', {
        name: g('ncName'), type: g('ncType'), planId: g('ncPlan'), contact: g('ncContact')
      }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '创建失败', 'error');
      App.closeModal();
      App.toast('已创建客户：' + r.customer.name);
      return load();
    };
    A['pc.custRenew'] = function (ds) {
      App.modal({
        title: '为客户续费',
        body: '<div class="pc-form"><p style="font-size:12px;color:#6B628F">按套餐天数往后顺延，当前有效期内会累加。</p>' +
          '<label>续费天数</label><input id="rnDays" class="au-in" type="number" value="30" />' +
          '<label>金额（¥）</label><input id="rnAmt" class="au-in" type="number" value="199" /></div>',
        footer: '<button class="btn" data-act="modal-close">取消</button>' +
          '<button class="btn primary" data-act="pc.custRenewDo" data-id="' + esc(ds.id) + '">确认续费</button>'
      });
    };
    A['pc.custRenewDo'] = async function (ds) {
      const g = function (id) { const el = document.getElementById(id); return el ? Number(el.value) : 0; };
      const r = await App.call('platform.customer.renew', { id: ds.id, days: g('rnDays'), amount: g('rnAmt') }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '续费失败', 'error');
      App.closeModal();
      App.toast('续费成功，到期 ' + r.customer.expireAt);
      return A['pc.custOpen']({ id: ds.id });
    };
    A['pc.custEdit'] = function (ds) {
      const c = (S.openCustomer && S.openCustomer.customer) || {};
      App.modal({
        title: '编辑客户',
        body: '<div class="pc-form">' +
          '<label>名称</label><input id="ecName" class="au-in" value="' + esc(c.name || '') + '" />' +
          '<label>成员上限</label><input id="ecSeats" class="au-in" type="number" value="' + num(c.seatsMax) + '" />' +
          '<label>到期日</label><input id="ecExp" class="au-in" type="date" value="' + esc(c.expireAt || '') + '" />' +
          '<label>状态</label><select id="ecStatus" class="au-in">' +
          [['active', '有效'], ['paused', '暂停'], ['expired', '过期']].map(function (x) {
            return '<option value="' + x[0] + '"' + (c.status === x[0] ? ' selected' : '') + '>' + x[1] + '</option>';
          }).join('') + '</select></div>',
        footer: '<button class="btn" data-act="modal-close">取消</button>' +
          '<button class="btn primary" data-act="pc.custEditDo" data-id="' + esc(ds.id) + '">保存</button>'
      });
    };
    A['pc.custEditDo'] = async function (ds) {
      const g = function (id) { const el = document.getElementById(id); return el ? el.value : undefined; };
      const r = await App.call('platform.customer.update', {
        id: ds.id, name: g('ecName'), seats: g('ecSeats'),
        expireAt: g('ecExp'), status: g('ecStatus')
      }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
      App.closeModal();
      App.toast('已保存');
      return A['pc.custOpen']({ id: ds.id });
    };

    /* 兑换码 */
    A['pc.codeGen'] = async function () {
      const plan = document.getElementById('codePlan');
      const count = document.getElementById('codeCount');
      const r = await App.call('platform.code.create', {
        planId: plan ? plan.value : 'personal', count: count ? Number(count.value) : 10
      }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '生成失败', 'error');
      App.toast('已生成 ' + r.count + ' 个兑换码');
      S.data.codes = r.codes.concat(arr(S.data.codes));
      App.render();
    };
    A['pc.codeVoid'] = async function (ds) {
      const r = await App.call('platform.code.void', { id: ds.id }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '作废失败', 'error');
      App.toast('已作废');
      return load();
    };
    A['pc.codeRedeem'] = async function () {
      const custs = arr((await App.call('platform.customers', {}, true)).customers);
      App.modal({
        title: '核销兑换码',
        body: '<div class="pc-form"><label>兑换码</label><input id="rdCode" class="au-in" placeholder="XXXX-XXXX-XXXX" />' +
          '<label>激活到哪个客户</label><select id="rdCust" class="au-in">' +
          custs.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.name) + ' · ' + esc(c.code) + '</option>'; }).join('') +
          '</select></div>',
        footer: '<button class="btn" data-act="modal-close">取消</button>' +
          '<button class="btn primary" data-act="pc.codeRedeemDo">确认核销</button>'
      });
    };
    A['pc.codeRedeemDo'] = async function () {
      const c = document.getElementById('rdCode');
      const u = document.getElementById('rdCust');
      const r = await App.call('platform.code.redeem', {
        code: c ? c.value : '', customerId: u ? u.value : ''
      }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '核销失败', 'error');
      App.closeModal();
      App.toast('已激活，到期 ' + r.customer.expireAt);
      return load();
    };

    /* 数据中心 */
    A['pc.dcCust'] = function (ds) { S.dc.customerId = ds.id; App.render(); };
    A['pc.dcGroup'] = function (ds) { S.dc.group = ds.v; App.render(); };

    /* 监控 */
    A['pc.monReload'] = function () { return load(); };

    /* 退出 */
    A['pc.logout'] = async function () {
      const s = App.session && App.session();
      if (s && s.token) await App.call('auth.logout', { token: s.token }, true).catch(function () {});
      try { localStorage.removeItem('aiwb.session'); } catch (e) { /* 忽略 */ }
      var sc = '';
      try { sc = new URLSearchParams(location.search).get('sharecode') || ''; } catch (e) { /* 忽略 */ }
      location.replace('/creator.html' + (sc ? '?sharecode=' + encodeURIComponent(sc) : ''));
    };
  }

  /* ---------------- 注册视图 ---------------- */
  w.Views = w.Views || {};
  w.Views['admin-roi'] = function () { return render(); };
  /* 进入页面时拉一次数据（只在没有数据或手动刷新时重拉，避免每次渲染都请求） */
  w.Views.bind = w.Views.bind || {};
  w.Views.bind['admin-roi'] = function () {
    /* 支持从外部带初始页（用于直达某个模块的链接） */
    try {
      /* 优先认 URL 里的 ?nav=，方便把「授权中心」这类页面直接发给别人 */
      var q = '';
      try { q = (location.hash.split('?')[1] || ''); } catch (e2) { q = ''; }
      var fromUrl = '';
      try { fromUrl = new URLSearchParams(q).get('nav') || ''; } catch (e3) { fromUrl = ''; }
      if (fromUrl && NAV.some(function (g) {
        return g.items.some(function (it) { return it.id === fromUrl; });
      })) {
        S.nav = fromUrl;
      } else {
        var want = localStorage.getItem('__pc_nav');
        if (want && want !== S.nav) { S.nav = want; localStorage.removeItem('__pc_nav'); }
      }
    } catch (e) { /* 忽略 */ }
    if (S.loading) return;
    if (S.data && !S.needReload) return;
    S.needReload = false;
    load();
  };

  w.PlatformConsole = {
    bind: bind,
    load: load,
    S: S,
    /* 首次进入时调用 */
    enter: function () {
      if (!S.booted) { S.booted = true; return load(); }
      return Promise.resolve();
    }
  };
})(window);
