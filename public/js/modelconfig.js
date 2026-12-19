/* 模型连接器配置中心：大模型 API / MCP / 办公软件 + 右侧入门指南
 * 所有数据来自后端 connectors.view（真实配置与真实调用结果），未配置/未测试如实显示。 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views = w.Views || {};
  Views.actions = Views.actions || {};
  const A = Views.actions.modelconfig = Views.actions.modelconfig || {};
  const S = { data: null, guide: 'models', provider: 'deepseek', platform: 'feishu',
    drawer: null, modal: null, tools: null, loading: false, health: null, copied: '', images: null };

  function esc(x) { return App.esc(x); }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function badge(text, tone) { return '<span class="cx-badge ' + (tone || 'gray') + '">' + esc(text || '—') + '</span>'; }
  function statusTone(s) {
    if (s === 'available' || s === 'connected' || s === 'normal') return 'green';
    if (s === 'unconfigured' || s === 'untested') return 'orange';
    if (s === 'paused') return 'gray';
    if (s === 'quota' || s === 'unauthorized' || s === 'expired' || s === 'failed') return 'red';
    return 'gray';
  }
  const STATUS_TEXT = { available: '可用', connected: '已连接', unconfigured: '未配置', untested: '未测试',
    failed: '连接失败', unauthorized: '授权失效', quota: '额度不足', expired: '授权过期', paused: '暂停使用' };
  function stText(x) { return (x && x.statusLabel) || STATUS_TEXT[x && x.status] || '未测试'; }
  function fmtMoney(v, cur) {
    if (v === null || v === undefined || v === '') return '—';
    const n = Number(v);
    if (!isFinite(n)) return '—';
    return (cur === 'CNY' ? '¥' : cur === 'JPY' ? '¥' : '$') + n.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
  }
  function fmtNum(v) { return (v === null || v === undefined || v === '') ? '—' : Number(v).toLocaleString('zh-CN'); }
  function dt(x) { return x ? String(x).replace('T', ' ').slice(0, 16) : '—'; }

  async function load(force) {
    if (S.loading && !force) return;
    S.loading = true;
    const r = await App.call('connectors.view', {});
    if (r.ok) S.data = r;
    const im = await App.call('llm.image.list', {});
    if (im && im.ok) S.images = im.imageModels;
    S.loading = false;
    App.renderIf('modelconfig');
  }
  async function reloadImages() {
    const im = await App.call('llm.image.list', {});
    if (im && im.ok) S.images = im.imageModels;
    App.render();
  }

  Views.modelconfig = function () {
    const d = S.data;
    if (!d) return '<div class="page-head"><div><h1 class="page-title">模型连接器配置</h1>' +
      '<p class="page-desc">连接大模型、MCP 服务器与办公软件，为 AI Agent 提供统一能力。</p></div></div>' +
      '<div class="card"><div class="empty">正在读取连接状态…</div></div>';
    return '<div class="cx-page">' + head(d) + stats(d) +
      '<div class="cx-layout"><div class="cx-main">' +
      modelSection(d) + imageSection() + mcpSection(d) + officeSection(d) +
      '</div>' + guidePanel(d) + '</div>' +
      (S.drawer ? drawer(d) : '') + (S.modal ? modal(d) : '') + '</div>';
  };

  function head(d) {
    const h = d.health;
    return '<div class="page-head cx-head"><div><h1 class="page-title">模型连接器配置</h1>' +
      '<p class="page-desc">' + esc(d.subtitle) + '</p></div>' +
      '<div class="cx-head-actions"><div class="cx-health-meta">' +
      '<span>最近检测：' + esc(dt(h && h.at)) + '</span>' +
      (h ? badge(({ normal: '正常', abnormal: '异常', quota: '配额不足', unauthorized: '授权过期' })[h.overall] || stText({ status: h.overall }),
        h.overall === 'normal' ? 'green' : h.overall === 'quota' || h.overall === 'unauthorized' ? 'red' : 'orange') : badge('未检测', 'gray')) +
      '</div><button class="btn sm primary" data-act="cx.health">⟳ 连接健康检测</button>' +
      '<button class="btn sm" data-act="cx.refresh">刷新</button></div></div>';
  }

  function stats(d) {
    const s = d.stats || {};
    const m = s.model || {}, p = s.mcp || {}, o = s.office || {};
    const lp = o.lastPush;
    const cards = [
      { ico: '✦', title: '大模型 API', color: '#7872F6', vals: [
        ['已配置模型数', m.total, ''], ['可用模型数', m.available, 'green'], ['异常模型数', m.abnormal, m.abnormal ? 'red' : ''] ] },
      { ico: '⊞', title: 'MCP 配置', color: '#3B82F6', vals: [
        ['已添加服务器数', p.total, ''], ['连接成功数量', p.connected, 'green'], ['已发现工具数量', p.tools, ''] ] },
      { ico: '▤', title: '办公软件', color: '#29B37A', vals: [
        ['已连接平台数', o.connected, 'green'], ['连接失败数', o.failed, o.failed ? 'red' : ''],
        ['最近推送', lp ? (lp.ok ? '成功' : '失败') : '无记录', lp ? (lp.ok ? 'green' : 'red') : ''] ] }
    ];
    return '<div class="cx-stats">' + cards.map(function (c) {
      return '<div class="cx-stat"><div class="cx-stat-h"><span class="cx-stat-ico" style="background:' + c.color + '18;color:' + c.color + '">' + c.ico + '</span>' +
        '<b>' + esc(c.title) + '</b></div><div class="cx-stat-vals">' + c.vals.map(function (v) {
          return '<div><span>' + esc(v[0]) + '</span><b class="' + (v[2] || '') + '">' + esc(v[1]) + '</b></div>';
        }).join('') + '</div></div>';
    }).join('') + '</div>';
  }

  function sectionHead(title, desc, ico, buttons) {
    return '<div class="cx-sec-head"><div class="cx-sec-title"><span class="cx-sec-ico">' + ico + '</span>' +
      '<div><b>' + esc(title) + '</b><small>' + esc(desc) + '</small></div></div>' +
      '<div class="cx-sec-actions">' + buttons + '</div></div>';
  }

  /* ---------- 大模型 API ---------- */
  function modelSection(d) {
    const rows = arr(d.models);
    const body = rows.length ? rows.map(function (m) {
      const bal = m.balance;
      let balCell = '<span class="cx-muted">—</span>';
      if (bal && bal.mode === 'unsupported' && !bal.data) {
        balCell = '<div class="cx-balance-none">余额暂不支持自动查询</div>' +
          (bal.billingUrl ? '<a class="cx-link" href="' + esc(bal.billingUrl) + '" target="_blank" rel="noopener">官方账单 ↗</a>' : '');
      } else if (bal && bal.data) {
        const x = bal.data;
        const val = x.remaining !== undefined && x.remaining !== null ? x.remaining : (x.cashBalance !== undefined ? x.cashBalance : x.totalAvailable);
        balCell = '<div class="cx-balance-num">' + fmtMoney(val, x.currency || 'USD') + '</div>' +
          '<div class="cx-balance-sub">' + (x.used !== undefined ? '已用 ' + fmtNum(x.used) : '可用额度') + ' · ' + esc(bal.label || '') + '</div>' +
          '<div class="cx-balance-sub">' + esc(dt(bal.at)) + '</div>';
      }
      return '<tr><td><div class="cx-model-name"><b>' + esc(m.name) + '</b>' +
        (m.isDefault || m.isActive ? badge('默认', 'purple') : '') + '</div>' +
        '<div class="cx-sub">' + esc(m.maskedKey || (m.keyUnreadable ? '凭证无法解密，需重新填写 Key' : '未配置密钥')) + '</div></td>' +
        '<td>' + esc(m.providerName) + '</td>' +
        '<td><code class="cx-code">' + esc(m.model) + '</code><div class="cx-sub">' + esc(m.apiType) + '</div></td>' +
        '<td><div class="cx-tags">' + arr(m.purposes).map(function (x) { return '<span class="cx-tag">' + esc(x) + '</span>'; }).join('') + '</div></td>' +
        '<td>' + badge(stText(m), statusTone(m.status)) +
        (m.status !== 'available' && m.lastErrorShort ? '<div class="cx-sub cx-red">' + esc(m.lastErrorShort) + '</div>' : '') +
        (m.lastSuccessAt ? '<div class="cx-sub">成功 ' + esc(dt(m.lastSuccessAt)) + '</div>' : '') + '</td>' +
        '<td>' + balCell + '</td>' +
        '<td><div class="cx-row-actions">' +
        '<button class="btn sm" data-act="cx.model.test" data-id="' + esc(m.id) + '">测试连接</button>' +
        '<button class="btn sm" data-act="cx.model.balance" data-id="' + esc(m.id) + '">查询余额</button>' +
        '<button class="btn sm" data-act="cx.model.config" data-id="' + esc(m.id) + '">查看配置</button>' +
        '<button class="btn sm" data-act="cx.model.edit" data-id="' + esc(m.id) + '">编辑</button>' +
        (m.enabled ? (m.isDefault ? '' : '<button class="btn sm" data-act="cx.model.default" data-id="' + esc(m.id) + '">设为默认</button>') : '') +
        '<button class="btn sm" data-act="cx.model.toggle" data-id="' + esc(m.id) + '" data-v="' + (m.enabled ? '0' : '1') + '">' + (m.enabled ? '停用' : '启用') + '</button>' +
        '<button class="btn sm" data-act="cx.model.remove" data-id="' + esc(m.id) + '">删除</button>' +
        '</div></td></tr>';
    }).join('') : '<tr><td colspan="8"><div class="empty">暂无模型连接，点击「添加模型」开始配置</div></td></tr>';
    return '<section class="cx-card">' + sectionHead('大模型 API', '配置各类大模型的 API 访问，支持商品分析、文案生成、运营决策等场景', '✦',
      '<button class="btn sm primary" data-act="cx.model.add">+ 添加模型</button>' +
      '<button class="btn sm" data-act="cx.model.testAll">测试连接</button>' +
      '<button class="btn sm" data-act="cx.model.configAll">查看配置</button>') +
      '<div class="cx-table-wrap"><table class="cx-table"><thead><tr>' +
      '<th>模型名称</th><th>供应商</th><th>模型 ID</th><th>用途</th><th>状态</th><th>账户余额</th><th>操作</th>' +
      '</tr></thead><tbody>' + body + '</tbody></table></div></section>';
  }

  /* ---------- 图片模型（多模型并存，选一条出图） ---------- */
  function imageSection() {
    const im = S.images;
    if (!im) return '';
    const rows = arr(im.list);
    const presets = arr(im.presets);
    const body = rows.length ? rows.map(function (m) {
      const pre = presets.find(function (p) { return p.key === m.preset; }) || {};
      return '<tr><td><div class="cx-model-name"><b>' + esc(m.name) + '</b>' +
        (m.active ? badge('当前出图', 'purple') : '') + '</div>' +
        '<div class="cx-sub">' + esc(m.apiKeyMasked || '未配置密钥') + '</div></td>' +
        '<td>' + esc(pre.name || (m.apiType || '').toUpperCase()) + '</td>' +
        '<td><code class="cx-code">' + esc(m.model) + '</code><div class="cx-sub">' + esc(m.endpoint) + '</div></td>' +
        '<td>' + badge('1024 方图', 'gray') + '</td>' +
        '<td>' + badge(m.configured ? (m.active ? '当前使用' : '已配置') : '缺 Key', m.configured ? (m.active ? 'green' : 'orange') : 'red') + '</td>' +
        '<td><div class="cx-row-actions">' +
        (m.active ? '' : '<button class="btn sm" data-act="cx.img.active" data-id="' + esc(m.id) + '">设为当前</button>') +
        '<button class="btn sm" data-act="cx.img.test" data-id="' + esc(m.id) + '">测试出图</button>' +
        '<button class="btn sm" data-act="cx.img.edit" data-id="' + esc(m.id) + '">改 Key</button>' +
        '<button class="btn sm" data-act="cx.img.remove" data-id="' + esc(m.id) + '">删除</button>' +
        '</div></td></tr>';
    }).join('') : '<tr><td colspan="6"><div class="empty">还没有图片模型。点「+ 添加图片模型」，先加入 FLUX.1 Schnell / gpt-image-1 / Gemini 三条，再逐条填 Key。</div></td></tr>';
    return '<section class="cx-card">' +
      sectionHead('图片模型（商品图片 / A+ 出图）', 'Listing 的 7 张主图与 A+ 图片用这里的模型真实生成；可并存多个，选一条作为当前出图模型', '▣',
        '<button class="btn sm primary" data-act="cx.img.add">+ 添加图片模型</button>') +
      '<div class="cx-table-wrap"><table class="cx-table"><thead><tr>' +
      '<th>模型</th><th>供应商</th><th>模型 ID / 地址</th><th>出图规格</th><th>状态</th><th>操作</th>' +
      '</tr></thead><tbody>' + body + '</tbody></table></div>' +
      '<div class="hint" style="padding:10px 0 0">未配置图片模型时，STEP05 的策划与英文提示词照常产出，图片位显示「未配置模型」，不会用占位图冒充已出图。</div></section>';
  }

  /* ---------- MCP ---------- */
  function mcpSection(d) {
    const rows = arr(d.mcps);
    const body = rows.length ? rows.map(function (m) {
      const q = m.quota;
      let qCell = '<span class="cx-muted">该 MCP 暂不支持余额查询</span>';
      if (q && q.data) {
        const x = q.data;
        const used = x.used !== undefined ? x.used : x.weeklyUsed;
        const limit = x.limit !== undefined ? x.limit : x.weeklyLimit;
        const pct = (used !== null && used !== undefined && limit) ? Math.min(100, Math.round(used / limit * 100)) : null;
        qCell = '<div class="cx-balance-num">' + fmtNum(x.remaining !== undefined ? x.remaining : x.totalAvailable) + ' <small>/ ' + fmtNum(limit) + ' ' + esc(x.unit || 'credits') + '</small></div>' +
          (pct !== null ? '<div class="cx-bar"><i style="width:' + pct + '%"></i></div><div class="cx-balance-sub">剩余额度 ' + (100 - pct) + '%</div>' : '') +
          '<div class="cx-balance-sub">' + esc(dt(m.quotaAt)) + '</div>';
      }
      return '<tr><td><div class="cx-model-name"><b>' + esc(m.name) + '</b>' +
        (m.id === 'mcp-xiyou' ? badge('官方', 'blue') : '') + '</div>' +
        '<div class="cx-sub">' + esc(m.transport) + '</div></td>' +
        '<td><code class="cx-code cx-code-sm">' + esc(m.endpoint) + '</code></td>' +
        '<td>' + esc(({ none: '无认证', bearer: 'Bearer Token', 'api-key': 'API Key', oauth: 'OAuth' })[m.auth] || m.auth) +
        (m.maskedToken ? '<div class="cx-sub">' + esc(m.maskedToken) + '</div>' : '') + '</td>' +
        '<td>' + badge(stText(m), statusTone(m.status)) + (m.lastTestAt ? '<div class="cx-sub">' + esc(dt(m.lastTestAt)) + '</div>' : '') + '</td>' +
        '<td><b class="' + (m.toolCount ? 'cx-green' : 'cx-muted') + '">' + m.toolCount + '</b></td>' +
        '<td>' + qCell + '</td>' +
        '<td><div class="cx-row-actions">' +
        '<button class="btn sm" data-act="cx.mcp.test" data-id="' + esc(m.id) + '">测试连接</button>' +
        '<button class="btn sm" data-act="cx.mcp.tools" data-id="' + esc(m.id) + '">查看工具</button>' +
        '<button class="btn sm" data-act="cx.mcp.quota" data-id="' + esc(m.id) + '">查询额度</button>' +
        '<button class="btn sm" data-act="cx.mcp.edit" data-id="' + esc(m.id) + '">编辑</button>' +
        '<button class="btn sm" data-act="cx.mcp.remove" data-id="' + esc(m.id) + '">删除</button>' +
        '</div></td></tr>';
    }).join('') : '<tr><td colspan="8"><div class="empty">暂无 MCP 服务器</div></td></tr>';
    return '<section class="cx-card">' + sectionHead('MCP 配置', '连接外部工具与服务（MCP Server），为 Agent 提供搜索、数据查询、运营工具等能力', '⊞',
      '<button class="btn sm primary" data-act="cx.mcp.add">+ 添加 MCP</button>' +
      '<button class="btn sm" data-act="cx.mcp.testAll">测试连接</button>' +
      '<button class="btn sm" data-act="cx.mcp.tools">查看工具</button>') +
      '<div class="cx-table-wrap"><table class="cx-table"><thead><tr>' +
      '<th>服务名称</th><th>地址</th><th>认证方式</th><th>状态</th><th>工具数</th><th>账户余额 / 配额</th><th>操作</th>' +
      '</tr></thead><tbody>' + body + '</tbody></table></div></section>';
  }

  /* ---------- 办公软件 ---------- */
  function officeSection(d) {
    const ps = arr(d.office.platforms);
    const ICO = { feishu: '飞', dingtalk: '钉', wecom: '企' };
    const COLOR = { feishu: '#3370ff', dingtalk: '#1677ff', wecom: '#07c160' };
    return '<section class="cx-card">' + sectionHead('办公软件连接', '连接企业常用办公软件，实现消息推送、任务通知与移动端交互', '▤',
      '<button class="btn sm" data-act="cx.office.logs">推送记录</button>') +
      '<div class="cx-office-grid">' + ps.map(function (p) {
        return '<div class="cx-office"><div class="cx-office-h">' +
          '<span class="cx-office-ico" style="background:' + (COLOR[p.key] || '#7872F6') + '">' + esc(ICO[p.key] || '◉') + '</span>' +
          '<div><b>' + esc(p.name) + '</b><div class="cx-sub">' + esc(p.modeName || '未配置') + '</div></div>' +
          badge(p.connected ? '已连接' : (p.savedConfig ? '待验证' : '未连接'), p.connected ? 'green' : (p.savedConfig ? 'orange' : 'gray')) + '</div>' +
          '<div class="cx-office-body"><div class="cx-kv"><span>用途</span><b>' + esc(p.scope || '—') + '</b></div>' +
          '<div class="cx-kv"><span>接收对象</span><b>' + esc(p.target || '未设置') + '</b></div>' +
          '<div class="cx-kv"><span>凭证</span><b>' + esc(p.savedConfig ? (p.webhookMasked || p.appMasked || '已保存') : '未配置') + '</b></div>' +
          '<div class="cx-kv"><span>最后测试</span><b>' + esc(dt(p.lastTestAt)) + '</b></div>' +
          '<div class="cx-kv"><span>最近推送</span><b class="' + (p.lastPush ? (p.lastPush.ok ? 'cx-green' : 'cx-red') : 'cx-muted') + '">' +
          (p.lastPush ? (p.lastPush.ok ? '平台已接受' : '失败：' + esc(p.lastPush.error || '')) : '无记录') + '</b></div>' +
          (p.lastError && !p.connected ? '<div class="cx-office-err">测试失败：' + esc(p.lastError) + '</div>' : '') + '</div>' +
          '<div class="cx-office-foot"><button class="btn sm ' + (p.connected ? '' : 'primary') + '" data-act="cx.office.config" data-id="' + esc(p.key) + '">' +
          (p.savedConfig ? '修改配置' : '去配置') + '</button>' +
          (p.savedConfig ? '<button class="btn sm" data-act="cx.office.test" data-id="' + esc(p.key) + '">发送测试消息</button>' : '') + '</div></div>';
      }).join('') + '</div></section>';
  }

  /* ---------- 右侧入门指南 ---------- */
  function guidePanel(d) {
    const g = d.guides || {};
    const tabs = [['models', '大模型 API'], ['mcp', 'MCP'], ['office', '办公软件']];
    return '<aside class="cx-guide"><div class="cx-guide-head"><b>入门指南 / 快速配置指南</b></div>' +
      '<div class="cx-guide-tabs">' + tabs.map(function (t) {
        return '<button class="cx-guide-tab ' + (S.guide === t[0] ? 'active' : '') + '" data-act="cx.guide.tab" data-v="' + t[0] + '">' + t[1] + '</button>';
      }).join('') + '</div><div class="cx-guide-body">' +
      (S.guide === 'models' ? guideModels(g) : S.guide === 'mcp' ? guideSteps(g.mcp, d) : guideOffice(g)) +
      '</div></aside>';
  }
  function guideSteps(g, d) {
    if (!g) return '';
    return '<h3>' + esc(g.title) + '</h3><div class="cx-guide-steps">' + arr(g.steps).map(function (s) {
      return '<div class="cx-step"><span class="cx-step-n">' + s.n + '</span><div><b>' + esc(s.title) + '</b>' +
        '<p>' + esc(s.text) + '</p>' + (arr(s.links).length ? '<div class="cx-guide-links">' + s.links.map(function (l) {
          return '<a href="' + esc(l.url) + '" target="_blank" rel="noopener">' + esc(l.label) + ' ↗</a>';
        }).join('') + '</div>' : '') + '</div></div>';
    }).join('') + '</div>' + (g.cta ? '<a class="cx-guide-cta" href="' + esc(g.cta.url) + '" target="_blank" rel="noopener">📖 ' + esc(g.cta.label) + ' ↗</a>' : '') +
      (arr(g.faq).length ? '<div class="cx-faq"><b>常见问题</b>' + g.faq.map(function (f) {
        return '<div class="cx-faq-item"><b>' + esc(f.q) + '</b><p>' + esc(f.a) + '</p></div>';
      }).join('') + '</div>' : '');
  }
  function guideModels(g) {
    const pg = (g.providers || {})[S.provider] || {};
    const options = arr(S.data && S.data.providers).filter(function (p) { return (g.providers || {})[p.key]; });
    return '<div class="cx-guide-select">当前供应商：<select data-act="cx.guide.provider">' + options.map(function (p) {
      return '<option value="' + esc(p.key) + '" ' + (S.provider === p.key ? 'selected' : '') + '>' + esc(p.name) + '</option>';
    }).join('') + '</select></div>' +
      '<div class="cx-provider-box"><b>' + esc(pg.name || '') + '</b>' +
      (pg.official ? '<a href="' + esc(pg.official) + '" target="_blank" rel="noopener">官方平台 ↗</a>' : '') +
      (pg.keyUrl ? '<a href="' + esc(pg.keyUrl) + '" target="_blank" rel="noopener">创建 API Key ↗</a>' : '') +
      (pg.models && pg.models.length ? '<div class="cx-sub">推荐模型：' + esc(pg.models.join('、')) + '</div>' : '') +
      (pg.balance ? '<div class="cx-sub">余额：' + esc(pg.balance) + '</div>' : '') +
      (pg.tips ? '<div class="cx-hint">' + esc(pg.tips) + '</div>' : '') + '</div>' +
      guideSteps(g.models) +
      '<button class="cx-guide-copy" data-act="cx.guide.copy" data-v="' + esc(JSON.stringify({ apiType: 'openai-compatible', baseUrl: (options.find(function (p) { return p.key === S.provider; }) || {}).endpoint || '', model: (pg.models || [])[0] || '' })) + '">复制非敏感配置示例</button>';
  }
  function guideOffice(g) {
    const pg = (g.platforms || {})[S.platform] || {};
    return '<div class="cx-guide-select">当前平台：<select data-act="cx.guide.platform">' +
      Object.keys(g.platforms || {}).map(function (k) {
        return '<option value="' + esc(k) + '" ' + (S.platform === k ? 'selected' : '') + '>' + esc(g.platforms[k].name) + '</option>';
      }).join('') + '</select></div>' +
      '<div class="cx-provider-box"><b>' + esc(pg.name || '') + '</b>' +
      (pg.official ? '<a href="' + esc(pg.official) + '" target="_blank" rel="noopener">开放平台 ↗</a>' : '') + '</div>' +
      '<h3>' + esc((g.office || {}).title || '') + '</h3>' +
      '<div class="cx-guide-steps">' + arr(pg.steps).map(function (s, i) {
        return '<div class="cx-step"><span class="cx-step-n">' + (i + 1) + '</span><div><p>' + esc(s) + '</p></div></div>';
      }).join('') + '</div>' + guideSteps((g.office || {}), null);
  }

  /* ---------- 抽屉 ---------- */
  function drawer(dg) {
    const kind = S.drawer;
    let title = '', body = '';
    if (kind === 'img.add' || kind === 'img.edit') {
      const im = S.images || { list: [], presets: [] };
      const m = kind === 'img.edit' ? (arr(im.list).find(function (x) { return x.id === S.editId; }) || {}) : {};
      const prov = S.imgPreset || m.preset || 'flux-schnell';
      const pdef = arr(im.presets).find(function (x) { return x.key === prov; }) || {};
      title = kind === 'img.edit' ? '修改图片模型' : '添加图片模型';
      body = '<form id="cx-img-form" class="cx-form">' +
        '<input type="hidden" name="id" value="' + esc(m.id || '') + '">' +
        field('模型供应商', '<select name="preset" data-act="cx.img.preset">' + arr(im.presets).map(function (x) {
          return '<option value="' + esc(x.key) + '" ' + (prov === x.key ? 'selected' : '') + '>' + esc(x.name) + '</option>';
        }).join('') + '</select>' + (pdef.note ? '<div class="cx-key-help">' + esc(pdef.note) + '</div>' : '')) +
        field('API Key', '<input name="apiKey" type="password" autocomplete="off" placeholder="' +
          (m.configured ? '当前：' + esc(m.apiKeyMasked || '') + '（留空则不修改）' : '粘贴该图片服务的 API Key') + '">') +
        field('名称（可选）', '<input name="name" value="' + esc(m.id ? m.name : '') + '" placeholder="' + esc(pdef.name || '不填则用供应商名称') + '">') +
        '<details class="cx-advanced"><summary>高级设置（默认已按供应商填好）</summary>' +
        field('模型 ID', '<input name="model" value="' + esc(m.model || pdef.model || '') + '" placeholder="如 flux-schnell / gpt-image-1">') +
        field('Base URL', '<input name="endpoint" value="' + esc(m.endpoint || pdef.endpoint || '') + '" placeholder="https://api.example.com/v1">') +
        field('出图尺寸', '<input name="size" value="' + esc(m.size || '1024x1024') + '" placeholder="1024x1024">') +
        '</details>' +
        '<div class="cx-form-foot"><button type="submit" class="btn primary">保存</button>' +
        '<button type="button" class="btn" data-act="cx.drawer.close">取消</button></div></form>';
    } else if (kind === 'model.add' || kind === 'model.edit') {
      const m = kind === 'model.edit' ? (arr(dg.models).find(function (x) { return x.id === S.editId; }) || {}) : {};
      const prov = S.formProvider || m.provider || 'deepseek';
      const presets = arr(dg.providers);
      const pdef = presets.find(function (x) { return x.key === prov; }) || {};
      const types = [['openai', 'openai（OpenAI 兼容协议）', 'DeepSeek、通义千问、Kimi、智谱、OpenAI 以及绝大多数国产模型都选这个'],
        ['anthropic', 'anthropic（Claude 官方协议）', '只有 Anthropic Claude 用这个'],
        ['gemini', 'gemini（Google 协议）', '只有 Google Gemini 用这个']];
      title = kind === 'model.edit' ? '编辑模型连接' : '添加模型';
      body = '<form id="cx-model-form" class="cx-form">' +
        '<input type="hidden" name="id" value="' + esc(m.id || '') + '">' +
        field('模型供应商', '<select name="provider" data-act="cx.form.provider">' + presets.map(function (x) {
          return '<option value="' + esc(x.key) + '" ' + (prov === x.key ? 'selected' : '') + '>' + esc(x.name) + '</option>';
        }).join('') + '</select>') +
        field('API Key', '<input name="apiKey" type="password" autocomplete="off" placeholder="' +
          (m.configured ? '当前：' + esc(m.maskedKey || '') + '（留空则不修改）' : (pdef.keyHint ? '粘贴你的 API Key（' + esc(pdef.keyHint) + '）' : '粘贴你的 API Key')) + '">') +
        '<div class="cx-key-help">填这一项就够了。模型 ID、Base URL、协议类型会按所选供应商自动配好，需要改动再展开下面的「高级设置」。</div>' +
        field('名称（可选）', '<input name="name" value="' + esc(m.id ? m.name : '') + '" placeholder="' + esc(pdef.name || '不填则用供应商名称') + '">') +
        '<details class="cx-advanced"' + (kind === 'model.edit' ? '' : '') + '><summary>高级设置（默认已按供应商填好，通常不用改）</summary>' +
        field('模型 ID', '<div class="cx-inline"><input name="model" value="' + esc(m.model || (pdef.models || [])[0] || '') + '" placeholder="如 deepseek-chat"><button type="button" class="btn sm" data-act="cx.model.models">读取模型列表</button></div>') +
        '<div id="cx-model-options" class="cx-sub">' + esc((pdef.models || []).join(' / ')) + '</div>' +
        field('Base URL', '<input name="endpoint" value="' + esc(m.endpoint || pdef.endpoint || '') + '" placeholder="https://api.example.com/v1">') +
        field('API 类型', '<select name="apiType">' + types.map(function (x) {
          return '<option value="' + x[0] + '" ' + ((m.apiType || pdef.apiType || 'openai') === x[0] ? 'selected' : '') + '>' + esc(x[1]) + '</option>';
        }).join('') + '</select><div class="cx-key-help" id="cx-api-type-hint">' + esc((types.find(function (x) {
          return x[0] === (m.apiType || pdef.apiType || 'openai'); }) || types[0])[2]) + '</div>') +
        field('最大输出 Token', '<input name="maxTokens" type="number" min="1" value="' + esc(m.maxTokens || 4000) + '">') +
        field('请求超时（ms）', '<input name="timeout" type="number" min="1000" value="' + esc(m.timeout || 20000) + '">') +
        field('用途标签', '<div class="cx-checks">' + arr(dg.purposes).map(function (x) {
          return '<label><input type="checkbox" name="purposes" value="' + esc(x) + '" ' + (arr(m.purposes).indexOf(x) >= 0 ? 'checked' : '') + '> ' + esc(x) + '</label>';
        }).join('') + '</div>') +
        field('选项', '<label class="cx-check"><input type="checkbox" name="enabled" ' + (m.id ? (m.enabled ? 'checked' : '') : 'checked') + '> 启用</label>' +
          '<label class="cx-check"><input type="checkbox" name="isDefault" ' + (m.isDefault ? 'checked' : '') + '> 设为默认模型</label>') +
        '</details>' +
        '<div class="cx-form-foot"><button type="submit" class="btn primary">保存并测试连接</button>' +
        '<button type="button" class="btn" data-act="cx.drawer.close">取消</button></div></form>';
    } else if (kind === 'mcp.add' || kind === 'mcp.edit') {
      const m = kind === 'mcp.edit' ? (arr(dg.mcps).find(function (x) { return x.id === S.editId; }) || {}) : {};
      title = kind === 'mcp.edit' ? '编辑 MCP 服务器' : '添加 MCP 服务器';
      body = '<form id="cx-mcp-form" class="cx-form">' +
        '<input type="hidden" name="id" value="' + esc(m.id || '') + '">' +
        field('MCP 名称', '<input name="name" value="' + esc(m.name || '') + '" placeholder="如 西柚洞察 MCP">') +
        field('Server URL', '<input name="endpoint" value="' + esc(m.endpoint || '') + '" placeholder="https://mcp.example.com/mcp">') +
        field('传输协议', '<select name="transport"><option value="streamable-http">Streamable HTTP</option><option value="sse">SSE（仅兼容既有服务）</option></select>') +
        field('认证类型', '<select name="auth">' + [['none', '无认证'], ['bearer', 'Bearer Token'], ['api-key', 'API Key'], ['oauth', 'OAuth']].map(function (x) {
          return '<option value="' + x[0] + '" ' + ((m.auth || 'bearer') === x[0] ? 'selected' : '') + '>' + x[1] + '</option>';
        }).join('') + '</select>') +
        field('API Key / Token', '<input name="token" type="password" autocomplete="off" placeholder="' + (m.maskedToken ? '当前：' + esc(m.maskedToken) + '（留空不修改）' : '如需要请填写') + '">') +
        field('自定义 Headers（JSON）', '<input name="headers" placeholder=\'{"X-Org":"..."}\'>') +
        field('超时（ms）', '<input name="timeout" type="number" value="' + esc(m.timeout || 30000) + '">') +
        field('额度查询工具（白名单）', '<input name="quotaTool" value="' + esc(m.quotaTool || '') + '" placeholder="仅填已确认只读的工具名">') +
        field('服务商后台（可选）', '<input name="manageUrl" value="' + esc(m.manageUrl || '') + '" placeholder="https://...">') +
        '<div class="cx-form-sec">配额保护</div>' +
        field('每日调用上限', '<input name="dailyLimit" type="number" min="0" value="' + esc(m.dailyLimit || 0) + '">') +
        field('单次任务上限', '<input name="perTaskLimit" type="number" min="0" value="' + esc(m.perTaskLimit || 0) + '">') +
        field('最低余额提醒', '<input name="minBalance" type="number" min="0" value="' + esc(m.minBalance || 0) + '">') +
        field('选项', '<label class="cx-check"><input type="checkbox" name="enabled" ' + (m.id ? (m.enabled ? 'checked' : '') : 'checked') + '> 启用</label>' +
          '<label class="cx-check"><input type="checkbox" name="autoStop" ' + (m.autoStop ? 'checked' : '') + '> 达到上限自动停止</label>') +
        '<div class="cx-form-foot"><button type="submit" class="btn primary">保存配置</button>' +
        '<button type="button" class="btn" data-act="cx.drawer.close">取消</button></div></form>';
    } else if (kind === 'office.config') {
      const p = arr(dg.office.platforms).find(function (x) { return x.key === S.editId; }) || {};
      const saved = !!p.savedConfig;
      const mode = S.officeMode || (saved && p.mode === 'app' ? 'app' : 'webhook');
      const sec = p.security || {};
      const keepHint = function (masked, what) {
        return saved ? '<div class="cx-field-note">' + esc(what) + '已保存：' + esc(masked || '（已隐藏）') +
          '。这里留空就是沿用原配置，只有要换才重新粘贴。</div>' : '';
      };
      title = p.name + ' 连接配置';
      body = '<div class="cx-mode-tabs"><button class="cx-mode-tab ' + (mode === 'webhook' ? 'active' : '') +
        '" data-act="cx.office.mode" data-v="webhook">群机器人 Webhook</button>' +
        (p.key === 'feishu' ? '<button class="cx-mode-tab ' + (mode === 'app' ? 'active' : '') + '" data-act="cx.office.mode" data-v="app">飞书自建应用</button>' : '') + '</div>' +
        '<div class="cx-office-state">' +
        badge(p.connected ? '已连接' : (saved ? '待验证' : '未配置'), p.connected ? 'green' : (saved ? 'orange' : 'gray')) +
        '<span class="cx-sub">' + esc(saved ? (p.lastError ? ('上次测试失败：' + p.lastError) : ('已保存：' + (p.webhookMasked || p.appMasked || '')))
          : ('还没有保存任何凭证，填入' + p.name + '的 Webhook 即可')) + '</span></div>' +
        '<form id="cx-office-form" class="cx-form" autocomplete="off" spellcheck="false"><input type="hidden" name="key" value="' + esc(p.key) + '">' +
        '<input type="hidden" name="mode" value="' + esc(mode) + '">' +
        '<input type="text" name="fake_user" style="display:none" autocomplete="username">' +
        '<input type="password" name="fake_pass" style="display:none" autocomplete="current-password">' +
        (mode === 'app' ?
          field('App ID', '<input name="appId" autocomplete="off" placeholder="' + esc(saved && p.appMasked ? p.appMasked : 'cli_...') + '">') +
          field('App Secret', '<input name="appSecret" type="password" autocomplete="new-password" placeholder="' + (saved && p.hasSecret ? '已保存，留空沿用' : '在开放平台「凭证与基础信息」里复制') + '">') +
          field('接收对象类型', '<select name="receiveIdType">' + [['email', '企业邮箱'], ['open_id', 'open_id'], ['user_id', 'user_id'], ['chat_id', 'chat_id']].map(function (x) {
            return '<option value="' + x[0] + '"' + (p.receiveIdType === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select>') +
          field('接收对象', '<input name="receiveId" autocomplete="off" placeholder="' + esc(saved && p.receiveIdMasked ? p.receiveIdMasked : '你的企业邮箱') + '">')
          : field('Webhook 地址', '<input name="webhook" autocomplete="off" inputmode="url" placeholder="' + esc(p.example || 'https://...') + '">') +
          keepHint(p.webhookMasked, 'Webhook ') +
          (sec.secret ? field('签名密钥（可选）', '<input name="secret" type="password" autocomplete="new-password" placeholder="' + (saved && p.hasSecret ? '已保存，留空沿用' : '没开启加签就留空') + '">') : '') +
          (sec.keyword ? field('自定义关键词（可选）', '<input name="keyword" autocomplete="off" placeholder="' + esc(saved && p.keywordMasked ? p.keywordMasked : '机器人安全设置里的关键词，没设就留空') + '">') : '')) +
        field('接收对象 / 群名（备注）', '<input name="target" autocomplete="off" value="' + esc(p.target || '') + '" placeholder="如：竞品监控群 / 运营部群">') +
        field('备注名称', '<input name="name" autocomplete="off" value="' + esc(p.connName || (p.name + '群机器人')) + '">') +
        '<div class="cx-office-steps"><b>' + esc(p.name) + ' 怎么拿 Webhook</b><ol>' +
        arr(p.steps).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
        (p.openUrl ? '<a class="cx-link" href="' + esc(p.openUrl) + '" target="_blank" rel="noopener">打开' + esc(p.name) + '开放平台 ↗</a>' : '') +
        (p.mode === 'app' ? '<div class="cx-hint">' + esc(p.help || '') + '</div>' : '') + '</div>' +
        '<div class="cx-hint">保存时会真实发一条测试消息，只有接口返回成功才标记为已连接；凭证只存服务端，页面只显示脱敏值。</div>' +
        '<div class="cx-form-foot"><button type="submit" class="btn primary">保存并测试连接</button>' +
        '<button type="button" class="btn" data-act="cx.drawer.close">取消</button></div></form>';
    }
    return '<div class="cx-drawer-mask" data-act="cx.drawer.close"></div><aside class="cx-drawer">' +
      '<div class="cx-drawer-head"><b>' + esc(title) + '</b><button class="cx-x" data-act="cx.drawer.close">✕</button></div>' +
      '<div class="cx-drawer-body">' + body + '</div></aside>';
  }
  function field(label, control) { return '<div class="cx-field"><label>' + esc(label) + '</label><div>' + control + '</div></div>'; }

  /* ---------- 弹窗 ---------- */
  function modal(dg) {
    const k = S.modal;
    let title = '详情', body = '';
    if (k === 'config') {
      const m = arr(dg.models).find(function (x) { return x.id === S.editId; });
      title = m ? m.name + ' 配置' : '全部模型配置';
      const list = m ? [m] : arr(dg.models);
      body = list.map(function (x) {
        return '<div class="cx-modal-row"><b>' + esc(x.name) + '</b>' +
          '<div class="cx-kv"><span>供应商</span><b>' + esc(x.providerName) + '</b></div>' +
          '<div class="cx-kv"><span>模型 ID</span><b>' + esc(x.model) + '</b></div>' +
          '<div class="cx-kv"><span>Base URL</span><b>' + esc(x.endpoint) + '</b></div>' +
          '<div class="cx-kv"><span>API Key</span><b>' + esc(x.maskedKey || '未配置') + '（已加密存储，不返回明文）</b></div>' +
          '<div class="cx-kv"><span>实际请求地址</span><b>' + esc(x.lastRequestUrl || ((x.endpoint || '').replace(/\/+$/, '') + (x.apiType === 'anthropic' ? '/messages' : x.apiType === 'gemini' ? '/models/' + x.model + ':generateContent' : '/chat/completions'))) + '</b></div>' +
          '<div class="cx-kv"><span>状态</span><b>' + esc(stText(x)) + '</b></div>' +
          '<div class="cx-kv"><span>最近错误</span><b>' + esc(x.lastError || '无') + '</b></div></div>';
      }).join('');
    } else if (k === 'health') {
      title = '连接健康检测';
      const c = S.health && S.health.check;
      body = c ? '<div class="cx-hint">检测时间：' + esc(dt(c.at)) + '　结果：' + esc(c.overall) + '</div>' +
        c.items.map(function (i) {
          return '<div class="cx-health-item">' + badge(i.name, statusTone(i.status)) + '<div>' + esc(i.detail) + '</div></div>';
        }).join('') : '<div class="empty">尚未检测</div>';
    } else if (k === 'tools') {
      title = 'MCP 工具清单';
      const t = S.tools || { tools: [] };
      body = '<div class="cx-hint">' + esc(t.note || '') + '</div>' +
        '<div class="cx-table-wrap"><table class="cx-table cx-table-sm"><thead><tr><th>工具名称</th><th>描述</th><th>参数 Schema</th><th>风险</th></tr></thead><tbody>' +
        arr(t.tools).map(function (x) {
          return '<tr><td><code class="cx-code">' + esc(x.name) + '</code></td><td>' + esc(String(x.description || '').slice(0, 160)) + '</td>' +
            '<td><code class="cx-code cx-code-sm">' + esc(JSON.stringify(x.inputSchema || {}).slice(0, 200)) + '</code></td>' +
            '<td>' + badge(({ read: '只读', write: '写入/外部', unknown: '未标注' })[x.risk] || x.risk, x.risk === 'read' ? 'green' : x.risk === 'write' ? 'red' : 'gray') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    } else if (k === 'logs') {
      title = '消息推送记录';
      const msgs = arr(dg.office.messages && dg.office.messages.rows);
      body = '<div class="cx-hint">' + esc((dg.office.messages || {}).note || '') + '</div>' +
        (msgs.length ? '<div class="cx-table-wrap"><table class="cx-table cx-table-sm"><thead><tr><th>时间</th><th>平台</th><th>类型</th><th>结果</th><th>状态</th></tr></thead><tbody>' +
          msgs.map(function (x) {
            return '<tr><td>' + esc(dt(x.at)) + '</td><td>' + esc(x.platform) + '</td><td>' + esc(x.kind) + '</td>' +
              '<td>' + badge(x.ok ? '平台已接受' : '发送失败', x.ok ? 'green' : 'red') + '</td><td>' + esc(x.status || x.error || '—') + '</td></tr>';
          }).join('') + '</tbody></table></div>' : '<div class="empty">暂无真实推送记录</div>');
    } else if (k === 'usage') {
      title = '使用记录';
      const rows = arr(S.usage && S.usage.rows);
      body = rows.length ? rows.map(function (x) {
        return '<div class="cx-kv"><span>' + esc(dt(x.at)) + '</span><b>' + esc(x.refId) + ' · ' + esc(x.kind) + ' · ' +
          (x.ok ? '成功' : '失败') + (x.usage && x.usage.total_tokens ? ' · ' + x.usage.total_tokens + ' tokens' : '') + '</b></div>';
      }).join('') : '<div class="empty">暂无记录</div>';
    }
    return '<div class="cx-modal-mask" data-act="cx.modal.close"><div class="cx-modal">' +
      '<div class="cx-modal-head"><b>' + esc(title) + '</b><button class="cx-x" data-act="cx.modal.close">✕</button></div>' +
      '<div class="cx-modal-body">' + body + '</div></div></div>';
  }

  /* ---------- 绑定 ---------- */
  Views.bind = Views.bind || {};
  Views.bind.modelconfig = function () {
    if (!S.data) load(true);
    const form = document.getElementById('cx-model-form');
    if (form) form.addEventListener('submit', function (e) {
      e.preventDefault();
      const fd = new FormData(form);
      const purposes = fd.getAll('purposes');
      A['cx.model.save']({ id: fd.get('id'), provider: fd.get('provider'), name: fd.get('name'),
        model: fd.get('model'), endpoint: fd.get('endpoint'), apiKey: fd.get('apiKey'),
        apiType: fd.get('apiType'), maxTokens: Number(fd.get('maxTokens')), timeout: Number(fd.get('timeout')),
        purposes: purposes, enabled: fd.get('enabled') === 'on', isDefault: fd.get('isDefault') === 'on' });
    });
    const iform = document.getElementById('cx-img-form');
    if (iform) iform.addEventListener('submit', function (e) {
      e.preventDefault();
      const fd = new FormData(iform);
      A['cx.img.save']({ id: fd.get('id'), preset: fd.get('preset'), name: fd.get('name'),
        model: fd.get('model'), endpoint: fd.get('endpoint'), apiKey: fd.get('apiKey'), size: fd.get('size') });
    });
    const mform = document.getElementById('cx-mcp-form');
    if (mform) mform.addEventListener('submit', function (e) {
      e.preventDefault();
      const fd = new FormData(mform);
      A['cx.mcp.save']({ id: fd.get('id'), name: fd.get('name'), endpoint: fd.get('endpoint'),
        transport: fd.get('transport'), auth: fd.get('auth'), token: fd.get('token'), headers: fd.get('headers'),
        timeout: Number(fd.get('timeout')), quotaTool: fd.get('quotaTool'), manageUrl: fd.get('manageUrl'),
        dailyLimit: Number(fd.get('dailyLimit')), perTaskLimit: Number(fd.get('perTaskLimit')),
        minBalance: Number(fd.get('minBalance')), enabled: fd.get('enabled') === 'on', autoStop: fd.get('autoStop') === 'on' });
    });
    const oform = document.getElementById('cx-office-form');
    if (oform) oform.addEventListener('submit', function (e) {
      e.preventDefault();
      const fd = new FormData(oform);
      const p = { key: fd.get('key'), mode: fd.get('mode'), name: fd.get('name'), target: fd.get('target'),
        appId: fd.get('appId'), appSecret: fd.get('appSecret'), receiveIdType: fd.get('receiveIdType'),
        receiveId: fd.get('receiveId'), webhook: fd.get('webhook'), secret: fd.get('secret'), keyword: fd.get('keyword') };
      A['cx.office.save'](p);
    });
  };

  /* ---------- 动作 ---------- */
  A['cx.refresh'] = async function () { await load(true); App.toast('连接器状态已刷新', 'ok'); };
  A['cx.health'] = async function () {
    App.toast('正在执行连接健康检测（不会发送业务消息或收费工具）…');
    const r = await App.call('connectors.health', {});
    if (!r.ok) return App.toast(r.error || '检测失败', 'error');
    S.health = r;
    S.modal = 'health';
    App.render();
  };
  A['cx.guide.tab'] = function (ds) { S.guide = ds.v; App.render(); };
  A['cx.guide.provider'] = function (ds, el) {
    const sel = el || document.querySelector('[data-act="cx.guide.provider"]');
    if (sel) S.provider = sel.value;
    App.render();
  };
  A['cx.guide.platform'] = function (ds, el) {
    const sel = el || document.querySelector('[data-act="cx.guide.platform"]');
    if (sel) S.platform = sel.value;
    App.render();
  };
  A['cx.guide.copy'] = function (ds) {
    try {
      const text = JSON.stringify(JSON.parse(ds.v), null, 2);
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text);
      App.toast('已复制非敏感配置示例', 'ok');
    } catch (e) { App.toast('复制失败', 'error'); }
  };
  A['cx.drawer.close'] = function () { S.drawer = null; App.render(); };
  A['cx.modal.close'] = function () { S.modal = null; App.render(); };

  A['cx.model.add'] = function () { S.formProvider = 'deepseek'; S.editId = ''; S.drawer = 'model.add'; App.render(); };
  A['cx.model.edit'] = function (ds) { S.editId = ds.id; S.drawer = 'model.edit'; App.render(); };

  /* ---- 图片模型动作 ---- */
  A['cx.img.add'] = function () { S.editId = ''; S.imgPreset = 'flux-schnell'; S.drawer = 'img.add'; App.render(); };
  A['cx.img.edit'] = function (ds) { S.editId = ds.id; S.imgPreset = ''; S.drawer = 'img.edit'; App.render(); };
  A['cx.img.preset'] = function (ds, el) {
    const sel = el || document.querySelector('[data-act="cx.img.preset"]');
    if (sel) S.imgPreset = sel.value;
    App.render();
  };
  A['cx.img.save'] = async function (p) {
    if (!p.apiKey && p.id) { /* 编辑时留空表示不修改 Key */ }
    const r = await App.call('llm.image.save', p);
    if (!r.ok) return App.toast(r.error || '保存失败', 'error');
    S.images = r.imageModels;
    S.drawer = null;
    App.toast('图片模型已保存', 'ok');
    App.render();
  };
  A['cx.img.active'] = async function (ds) {
    const r = await App.call('llm.image.active', { id: ds.id });
    if (!r.ok) return App.toast(r.error || '切换失败', 'error');
    S.images = r.imageModels;
    App.toast('已切为当前出图模型', 'ok');
    App.render();
  };
  A['cx.img.remove'] = async function (ds) {
    if (!w.confirm('删除这个图片模型？已生成的图片不受影响。')) return;
    const r = await App.call('llm.image.remove', { id: ds.id });
    if (!r.ok) return App.toast(r.error || '删除失败', 'error');
    S.images = r.imageModels;
    App.render();
  };
  A['cx.img.test'] = async function (ds) {
    App.toast('正在用该模型出一张测试图（会产生一次真实调用）…');
    const r = await App.call('llm.image.test', { id: ds.id });
    App.toast(r.ok ? '出图成功：' + (r.model || '') + ' 已返回测试图' : (r.error || '出图失败'), r.ok ? 'ok' : 'error');
  };
  const API_TYPE_HINT = {
    openai: 'OpenAI 兼容协议：DeepSeek、通义千问、Kimi、智谱、OpenAI 以及绝大多数国产模型都选这个',
    anthropic: 'Anthropic Claude 官方协议，只有 Claude 用这个',
    gemini: 'Google Gemini 官方协议，只有 Gemini 用这个'
  };
  A['cx.form.provider'] = function (ds, el) {
    const sel = el || document.querySelector('#cx-model-form [name="provider"]');
    S.formProvider = sel && sel.value;
    const form = document.getElementById('cx-model-form');
    const p = arr(S.data && S.data.providers).find(function (x) { return x.key === S.formProvider; });
    if (!form || !p) return;
    /* 切换供应商即按该供应商预设填好，用户不用管模型 ID / 地址 / 协议 */
    const box = document.getElementById('cx-model-options');
    if (box) box.textContent = (p.models || []).join(' / ') || '自定义服务请填写模型 ID';
    const modelEl = form.querySelector('[name="model"]');
    if (modelEl) modelEl.value = (p.models || [])[0] || '';
    const urlEl = form.querySelector('[name="endpoint"]');
    if (urlEl) urlEl.value = p.endpoint || '';
    const typeEl = form.querySelector('[name="apiType"]');
    if (typeEl) typeEl.value = p.apiType || 'openai';
    const hint = document.getElementById('cx-api-type-hint');
    if (hint) hint.textContent = API_TYPE_HINT[(p.apiType || 'openai')] || '';
  };
  A['cx.model.save'] = async function (p) {
    p.maxTokens = Number(p.maxTokens); p.timeout = Number(p.timeout);
    if (!isFinite(p.maxTokens) || !isFinite(p.timeout)) return App.toast('Token 与超时必须为数字', 'error');
    const r = await App.call('connectors.model.save', p);
    if (!r.ok) return App.toast(r.error || '保存失败', 'error');
    S.drawer = null;
    if (r.runtimeWarning) App.toast('已保存，但' + r.runtimeWarning, 'error');
    await load(true);
    if (p.apiType && p.apiType !== 'openai') {
      App.toast('已保存（该协议不经 AI Agent 运行时调用，请用「测试连接」验证）', 'ok');
      return;
    }
    /* 保存后立刻真实调用一次，省得用户自己猜「到底连上没有」 */
    App.toast('配置已保存，正在向服务商发一次最小请求验证…');
    const t = await App.call('connectors.model.test', { id: r.id });
    await load(true);
    if (t.ok) return App.toast('连接成功：' + (t.model || '') + '（' + t.ms + 'ms）', 'ok');
    App.toast('保存成功，但连接失败：' + (t.reason || '未知原因') + ' — ' + (t.hint || t.error || ''), 'error');
  };
  A['cx.model.test'] = async function (ds) {
    App.toast('正在向供应商发送最小测试请求…');
    const r = await App.call('connectors.model.test', { id: ds.id });
    if (!r.ok) return App.toast(r.message || r.error || '测试失败', 'error');
    App.toast(r.message, 'ok'); await load(true);
  };
  A['cx.model.testAll'] = async function () {
    const list = arr(S.data && S.data.models).filter(function (x) { return x.configured && x.enabled; });
    if (!list.length) return App.toast('没有已配置且启用的模型可测试', 'error');
    let ok = 0;
    for (const m of list) {
      const r = await App.call('connectors.model.test', { id: m.id });
      if (r.ok) ok++;
    }
    await load(true); App.toast('测试完成：' + ok + '/' + list.length + ' 通过', ok === list.length ? 'ok' : 'error');
  };
  A['cx.model.balance'] = async function (ds) {
    App.toast('正在查询余额 / 额度…');
    const r = await App.call('connectors.model.balance', { id: ds.id, force: true });
    if (!r.ok) return App.toast(r.error || '查询失败', 'error');
    App.toast(r.label + '：' + (r.data ? '已更新' : '暂无可用数据'), 'ok'); await load(true);
  };
  A['cx.model.default'] = async function (ds) {
    const r = await App.call('connectors.model.default', { id: ds.id });
    if (!r.ok) return App.toast(r.error || '设置失败', 'error');
    await load(true); App.toast('已设为默认模型', 'ok');
  };
  A['cx.model.toggle'] = async function (ds) {
    const r = await App.call('connectors.model.toggle', { id: ds.id, enabled: ds.v === '1' });
    if (!r.ok) return App.toast(r.error || '操作失败', 'error');
    await load(true); App.toast(ds.v === '1' ? '已启用' : '已停用', 'ok');
  };
  A['cx.model.remove'] = async function (ds) {
    if (!w.confirm('确认删除该模型连接？删除后 Agent 将无法调用该模型。')) return;
    let r = await App.call('connectors.model.remove', { id: ds.id });
    if (!r.ok && r.code === 'IN_USE') {
      if (!w.confirm(r.error + '\n\n仍要强制删除吗？')) return;
      r = await App.call('connectors.model.remove', { id: ds.id, force: true });
    }
    if (!r.ok) return App.toast(r.error || '删除失败', 'error');
    await load(true); App.toast('已删除', 'ok');
  };
  A['cx.model.models'] = async function () {
    const form = document.getElementById('cx-model-form');
    if (!form) return;
    const fd = new FormData(form);
    const r = await App.call('connectors.model.models', { id: fd.get('id'), endpoint: fd.get('endpoint'), apiKey: fd.get('apiKey') });
    if (!r.ok) return App.toast(r.error || '读取失败', 'error');
    const box = document.getElementById('cx-model-options');
    if (box) box.textContent = '接口返回：' + r.models.slice(0, 12).join(' / ') + (r.models.length > 12 ? ' …' : '');
    App.toast('已读取 ' + r.models.length + ' 个模型', 'ok');
  };
  A['cx.model.config'] = function (ds) { S.editId = ds.id || ''; S.modal = 'config'; App.render(); };
  A['cx.model.configAll'] = function () { S.editId = ''; S.modal = 'config'; App.render(); };
  A['cx.model.usage'] = async function (ds) {
    const r = await App.call('connectors.usage', { refId: ds.id });
    S.usage = r.ok ? r : { rows: [] }; S.modal = 'usage'; App.render();
  };

  A['cx.mcp.add'] = function () { S.editId = ''; S.drawer = 'mcp.add'; App.render(); };
  A['cx.mcp.edit'] = function (ds) { S.editId = ds.id; S.drawer = 'mcp.edit'; App.render(); };
  A['cx.mcp.save'] = async function (p) {
    const r = await App.call('connectors.mcp.save', p);
    if (!r.ok) return App.toast(r.error || '保存失败', 'error');
    S.drawer = null; App.toast('MCP 配置已保存，请点击「测试连接」完成初始化', 'ok'); await load(true);
  };
  A['cx.mcp.test'] = async function (ds) {
    App.toast('正在完成 MCP 初始化与工具发现…');
    const r = await App.call('connectors.mcp.test', { id: ds.id });
    if (!r.ok) return App.toast(r.message || r.error || '测试失败', 'error');
    App.toast(r.message, 'ok'); await load(true);
  };
  A['cx.mcp.testAll'] = async function () {
    const list = arr(S.data && S.data.mcps).filter(function (x) { return x.enabled; });
    if (!list.length) return App.toast('没有启用的 MCP', 'error');
    for (const m of list) await App.call('connectors.mcp.test', { id: m.id });
    await load(true); App.toast('MCP 测试完成', 'ok');
  };
  A['cx.mcp.tools'] = async function (ds) {
    const r = await App.call('connectors.mcp.tools', { id: ds.id || '' });
    if (!r.ok) return App.toast(r.error || '读取失败', 'error');
    S.tools = r; S.modal = 'tools'; App.render();
  };
  A['cx.mcp.quota'] = async function (ds) {
    App.toast('正在查询 MCP 额度…');
    const r = await App.call('connectors.mcp.quota', { id: ds.id, force: true });
    if (!r.ok) return App.toast(r.error || '查询失败', 'error');
    App.toast(r.label || '查询完成', 'ok'); await load(true);
  };
  A['cx.mcp.remove'] = async function (ds) {
    if (!w.confirm('确认删除该 MCP 连接及其工具清单？')) return;
    let r = await App.call('connectors.mcp.remove', { id: ds.id });
    if (!r.ok && r.code === 'IN_USE') {
      if (!w.confirm(r.error + '\n\n仍要强制删除吗？')) return;
      r = await App.call('connectors.mcp.remove', { id: ds.id, force: true });
    }
    if (!r.ok) return App.toast(r.error || '删除失败', 'error');
    await load(true); App.toast('已删除', 'ok');
  };

  A['cx.office.config'] = function (ds) { S.editId = ds.id; S.officeMode = null; S.drawer = 'office.config'; App.render(); };
  A['cx.office.mode'] = function (ds) { S.officeMode = ds.v; App.render(); };
  A['cx.office.save'] = async function (p) {
    App.toast('正在保存并真实发送测试消息…');
    const r = await App.call('connectors.office.connect', p);
    /* 只要落库了就先关抽屉：测试失败是「待验证」，不是「没保存」 */
    if (r && r.saved) {
      S.drawer = null;
      await load(true);
      App.toast(r.message || (r.connected ? '连接成功' : '配置已保存，等待验证'), r.connected ? 'ok' : 'error');
      return;
    }
    App.toast((r && (r.error || r.message)) || '保存失败', 'error');
  };
  /* 给「消息与汇报」等其它页面用：直接打开某个平台的连接抽屉 */
  w.OfficeConnect = {
    open: function (key) {
      S.editId = key; S.officeMode = null; S.drawer = 'office.config';
      if (!S.data) load(true); else App.render();
      if (String(w.location.hash || '').replace(/^#/, '') !== 'modelconfig') w.location.hash = '#modelconfig';
    }
  };
  A['cx.office.test'] = async function (ds) {
    App.toast('正在发送测试消息…');
    const r = await App.call('connectors.office.sendTest', { key: ds.id });
    App.toast(r.message || (r.ok ? '测试消息已发送' : '测试失败'), r.ok ? 'ok' : 'error');
    await load(true);
  };
  A['cx.office.logs'] = async function () { await load(true); S.modal = 'logs'; App.render(); };

  w.Views.modelconfig = Views.modelconfig;
})(window);
