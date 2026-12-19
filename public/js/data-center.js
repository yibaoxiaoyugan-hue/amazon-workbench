/* 数据中心：只管理结构化业务数据（产品 / 竞品 / 关键词 / 业务报表 / 数据源状态 / 导入记录）
 * 定位说明：知识文档、运营目标、人员、预警规则都不在这里，已分别迁到知识库 / 巡检 / 团队与权限。
 * 所有数据来自 res.* 真实接口，未接入的数据源如实标注。 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  Views.actions.datacenter = Views.actions.datacenter || {};
  const D = Views.actions.datacenter;
  const S = { tab: 'products', q: '', products: null, competitors: null, keywords: null,
    reports: null, sources: null, imports: null, detail: null, kwType: '' };

  const TABS = [
    ['products', '产品库'], ['competitors', '竞品库'], ['keywords', '关键词库'],
    ['reports', '业务报表'], ['sources', '数据源状态'], ['imports', '导入记录']
  ];
  function esc(x) { return App.esc(x); }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function fmtPrice(v) { return (v === null || v === undefined || v === '') ? '—' : ('¥' + Number(v).toLocaleString()); }
  function fmtNum(v) { return (v === null || v === undefined || v === '') ? '—' : Number(v).toLocaleString(); }
  function pctTone(p) { return p >= 80 ? 'green' : p >= 50 ? 'orange' : 'red'; }

  /* ---------------- 页面骨架 ---------------- */
  Views.data = function () {
    const head = '<div class="page-head"><div><h1 class="page-title">数据中心</h1>' +
      '<p class="page-desc">统一管理业务数据资产，为 AI 助手与工作流提供数据支持。</p></div>' +
      '<div class="home-head-actions">' +
      '<input class="input sm dc-search" id="dcQ" placeholder="搜索产品 / ASIN / 关键词…" value="' + esc(S.q) + '" data-field="dcQ" />' +
      '<button class="btn sm" data-act="dc.refresh">↻ 刷新数据</button>' +
      '<button class="btn primary sm" data-act="dc.import">＋ 导入数据</button></div></div>';
    const tabs = '<div class="daily-tabs">' + TABS.map(function (t) {
      return '<button class="daily-tab' + (S.tab === t[0] ? ' active' : '') + '" data-act="dc.tab" data-v="' + t[0] + '">' + t[1] + '</button>';
    }).join('') + '</div>';
    return head + tabs + '<div class="dc-body">' + body() + '</div>';
  };

  function body() {
    if (S.tab === 'products') return tabProducts();
    if (S.tab === 'competitors') return tabCompetitors();
    if (S.tab === 'keywords') return tabKeywords();
    if (S.tab === 'reports') return tabReports();
    if (S.tab === 'sources') return tabSources();
    if (S.tab === 'imports') return tabImports();
    return '';
  }

  /* ---------------- 产品库 ---------------- */
  function tabProducts() {
    const x = S.products;
    if (!x) return loading('正在读取产品库…');
    const rows = arr(x.products);
    if (!rows.length) {
      return '<section class="card"><div class="empty">产品库还没有数据。<div class="hint">可以手动新增，或在「导入数据」里粘贴表格批量导入（表头支持：产品名称 / 品牌 / 子体ASIN / 站点 / 售价 等）。</div>' +
        '<div style="margin-top:10px"><button class="btn primary sm" data-act="dc.product.new">＋ 新增产品</button> ' +
        '<button class="btn sm" data-act="dc.import">导入数据</button></div></div></section>';
    }
    const trs = rows.map(function (p) {
      const c = p.completeness || { pct: 0, missing: [] };
      return '<tr>' +
        '<td><div class="dc-prod"><div class="dc-prod-nm">' + esc(p.name) + '</div>' +
        '<div class="hint">' + esc([p.brand, p.group, p.model].filter(Boolean).join(' · ') || '未填品牌/分组') + '</div></div></td>' +
        '<td><b>' + esc(p.asin) + '</b><div class="hint">' + esc(p.parentAsin ? '父：' + p.parentAsin : '单体') + '</div></td>' +
        '<td>' + esc(p.site || '—') + '<div class="hint">' + esc(p.store || '未指定店铺') + '</div></td>' +
        '<td>' + (p.price === null || p.price === undefined ? '—' : fmtPrice(p.price)) + '</td>' +
        '<td>' + fmtNum(p.bsr) + '</td>' +
        '<td>' + (p.rating === null || p.rating === undefined ? '—' : p.rating) + '<div class="hint">' + fmtNum(p.reviews) + ' 评</div></td>' +
        '<td>' + esc(p.owner || '未分配') + '</td>' +
        '<td><span class="badge ' + pctTone(c.pct) + '">' + c.pct + '%</span></td>' +
        '<td class="dc-ops">' +
        '<button class="btn xs" data-act="dc.product.open" data-id="' + esc(p.id) + '">详情</button>' +
        '<button class="btn xs" data-act="dc.product.edit" data-id="' + esc(p.id) + '">编辑</button>' +
        '</td></tr>';
    }).join('');
    return '<section class="card dc-card"><div class="home-sec-head">' +
      '<div class="home-sec-title"><b>产品库</b><small>共 ' + rows.length + ' 个产品 · 同一产品多站点多 ASIN 可共用一份资料</small></div>' +
      '<div class="card-tools"><button class="btn primary sm" data-act="dc.product.new">＋ 新增产品</button></div></div>' +
      '<div class="dc-table-wrap"><table class="dc-table"><thead><tr>' +
      '<th>产品</th><th>子体 ASIN</th><th>站点 / 店铺</th><th>售价</th><th>BSR</th><th>评分</th><th>负责人</th><th>完整度</th><th>操作</th>' +
      '</tr></thead><tbody>' + trs + '</tbody></table></div></section>' + (S.detail ? productDetail() : '');
  }

  function productDetail() {
    const x = S.detail;
    if (!x || !x.product) return '';
    const p = x.product, c = p.completeness || { missing: [], pct: 0 };
    const kbRows = arr(x.kbDocs);
    return '<div class="dc-drawer-mask" data-act="dc.detail.close"></div>' +
      '<aside class="dc-drawer"><div class="dc-drawer-h"><b>' + esc(p.name) + '</b>' +
      '<button class="icon-btn" data-act="dc.detail.close">✕</button></div><div class="dc-drawer-b">' +
      '<div class="dc-kv"><span>ASIN</span><b>' + esc(p.asin) + '</b></div>' +
      '<div class="dc-kv"><span>父体 ASIN</span><b>' + esc(p.parentAsin || '—') + '</b></div>' +
      '<div class="dc-kv"><span>品牌 / 分组 / 型号</span><b>' + esc([p.brand, p.group, p.model].filter(Boolean).join(' / ') || '—') + '</b></div>' +
      '<div class="dc-kv"><span>站点 / 店铺</span><b>' + esc((p.site || '—') + ' / ' + (p.store || '—')) + '</b></div>' +
      '<div class="dc-kv"><span>SKU</span><b>' + esc(p.sku || '—') + '</b></div>' +
      '<div class="dc-kv"><span>售价 / BSR / 评分</span><b>' + fmtPrice(p.price) + ' · ' + fmtNum(p.bsr) + ' · ' + (p.rating || '—') + '</b></div>' +
      '<div class="dc-kv"><span>规格参数</span><b>' + esc(p.specs || '未填写') + '</b></div>' +
      '<div class="dc-kv"><span>数据来源</span><b>' + esc(p.source || '手动录入') + '</b></div>' +
      '<div class="dc-kv"><span>最后更新</span><b>' + esc(App.dt ? App.dt(p.updatedAt) : p.updatedAt) + '</b></div>' +
      (c.missing && c.missing.length ? '<div class="dc-warn">数据完整度 ' + c.pct + '%，缺：' + esc(c.missing.join('、')) + '</div>' : '') +
      '<div class="dc-sub"><b>关联知识（' + kbRows.length + '）</b>' +
      (kbRows.length ? kbRows.map(function (d) {
        return '<div class="dc-link-row"><span>' + esc(d.name) + '</span><span class="hint">' + esc(d.kind) + '</span></div>';
      }).join('') : '<div class="hint">该产品的知识库目录已自动建好，可直接在「知识库」里上传说明书 / 规格 / FAQ。此处只做引用，不重复保存文件。</div>') +
      '<button class="btn xs" data-act="dc.go" data-view="knowledge">前往知识库 ›</button></div>' +
      '<div class="dc-sub"><b>关联竞品（' + arr(x.competitors).length + '）</b>' +
      (arr(x.competitors).length ? arr(x.competitors).map(function (c2) {
        return '<div class="dc-link-row"><span>' + esc(c2.asin) + '</span><span class="hint">' + esc(c2.site || '') + '</span></div>';
      }).join('') : '<div class="hint">尚未建立竞品关系，可在竞品监控中采集后自动关联。</div>') + '</div>' +
      '</div></aside>';
  }

  /* ---------------- 竞品库 ---------------- */
  function tabCompetitors() {
    const x = S.competitors;
    if (!x) return loading('正在读取竞品库…');
    const rows = arr(x.competitors);
    if (!rows.length) {
      return '<section class="card"><div class="empty">竞品库还没有数据。<div class="hint">竞品监控助手采集到的竞品会自动进入这里，不会另建一套竞品数据库。</div>' +
        '<div style="margin-top:10px"><button class="btn sm" data-act="dc.go" data-view="competitor-monitor">前往竞品监控采集 ›</button></div></div></section>';
    }
    return '<section class="card dc-card"><div class="home-sec-head"><div class="home-sec-title">' +
      '<b>竞品库</b><small>共 ' + rows.length + ' 个竞品 · 自家 ASIN 可关联多个竞品，同一竞品也可关联多个自家商品</small></div></div>' +
      '<div class="dc-table-wrap"><table class="dc-table"><thead><tr>' +
      '<th>竞品 ASIN</th><th>标题 / 品牌</th><th>站点</th><th>价格</th><th>BSR</th><th>评分</th><th>自家 ASIN</th><th>监控</th><th>最后同步</th><th></th>' +
      '</tr></thead><tbody>' + rows.map(function (c) {
        return '<tr><td><b>' + esc(c.asin) + '</b></td>' +
          '<td>' + esc(c.title || '—') + '<div class="hint">' + esc(c.brand || '') + '</div></td>' +
          '<td>' + esc(c.site || '—') + '</td>' +
          '<td>' + fmtPrice(c.price) + '</td><td>' + fmtNum(c.bsr) + '</td>' +
          '<td>' + (c.rating || '—') + '<div class="hint">' + fmtNum(c.reviews) + ' 评</div></td>' +
          '<td>' + esc(c.ownAsin || '—') + '</td>' +
          '<td>' + App.badge(c.monitored ? '监控中' : '已暂停', c.monitored ? 'green' : 'gray') + '</td>' +
          '<td class="hint">' + esc(c.lastSyncAt ? (App.dt ? App.dt(c.lastSyncAt) : c.lastSyncAt) : '未采集') + '</td>' +
          '<td><button class="btn xs" data-act="dc.comp.history" data-asin="' + esc(c.asin) + '" data-site="' + esc(c.site) + '">历史</button></td></tr>';
      }).join('') + '</tbody></table></div></section>';
  }

  /* ---------------- 关键词库 ---------------- */
  function tabKeywords() {
    const x = S.keywords;
    if (!x) return loading('正在读取关键词库…');
    const rows = arr(x.keywords);
    const types = arr(x.types);
    const filterBar = types.length ? '<div class="dc-chips">' +
      '<button class="dc-chip' + (!S.kwType ? ' on' : '') + '" data-act="dc.kw.type" data-v="">全部</button>' +
      types.map(function (t) {
        return '<button class="dc-chip' + (S.kwType === t ? ' on' : '') + '" data-act="dc.kw.type" data-v="' + esc(t) + '">' + esc(t) + '</button>';
      }).join('') + '</div>' : '';
    if (!rows.length) {
      return '<section class="card"><div class="empty">关键词库还没有数据。<div class="hint">' + esc(x.note || '') + '</div></div></section>';
    }
    const list = rows.filter(function (k) { return !S.kwType || k.type === S.kwType; });
    return '<section class="card dc-card"><div class="home-sec-head"><div class="home-sec-title">' +
      '<b>关键词库</b><small>共 ' + rows.length + ' 个关键词 · 关键词监控、Listing 生成与广告优化统一引用同一份词库</small></div></div>' +
      filterBar + '<div class="dc-table-wrap"><table class="dc-table"><thead><tr>' +
      '<th>关键词</th><th>类型</th><th>关联 ASIN</th><th>搜索量</th><th>自然排名</th><th>广告排名</th><th>CPC</th><th>来源</th>' +
      '</tr></thead><tbody>' + list.map(function (k) {
        return '<tr><td><b>' + esc(k.keyword) + '</b></td><td>' + App.badge(k.type, 'purple') + '</td>' +
          '<td>' + esc(k.asin || '—') + '</td><td>' + fmtNum(k.searchVolume) + '</td>' +
          '<td>' + fmtNum(k.rank) + '</td><td>' + fmtNum(k.adsRank) + '</td>' +
          '<td>' + (k.cpc ? '$' + k.cpc : '—') + '</td>' +
          '<td class="hint">' + esc(arr(k.sources).join(' / ') || k.source || '') + '</td></tr>';
      }).join('') + '</tbody></table></div></section>';
  }

  /* ---------------- 业务报表 ---------------- */
  function tabReports() {
    const x = S.reports;
    if (!x) return loading('正在读取业务报表…');
    const rows = arr(x.reports);
    const types = arr(x.types);
    return '<section class="card dc-card"><div class="home-sec-head"><div class="home-sec-title">' +
      '<b>业务报表</b><small>销售 / 广告 / 搜索词 / FBA 库存 / ABA / 利润；导入时真实识别字段并查重</small></div>' +
      '<div class="card-tools"><button class="btn primary sm" data-act="dc.report.import">＋ 导入报表</button></div></div>' +
      '<div class="dc-chips">' + types.map(function (t) {
        return '<span class="dc-chipro">' + esc(t.name) + '<i>' + esc(t.hint) + '</i></span>';
      }).join('') + '</div>' +
      (rows.length ? '<div class="dc-table-wrap"><table class="dc-table"><thead><tr>' +
        '<th>报表名称</th><th>类型</th><th>站点</th><th>行数</th><th>字段</th><th>导入时间</th></tr></thead><tbody>' +
        rows.map(function (r) {
          return '<tr><td><b>' + esc(r.name) + '</b></td><td>' + esc(r.typeName) + '</td><td>' + esc(r.site || '—') + '</td>' +
            '<td>' + fmtNum(r.rows) + '</td><td class="hint">' + esc(arr(r.columns).slice(0, 5).join(' / ')) + '</td>' +
            '<td class="hint">' + esc(App.dt ? App.dt(r.createdAt) : r.createdAt) + '</td></tr>';
        }).join('') + '</tbody></table></div>'
        : '<div class="empty">还没有导入任何业务报表。<div class="hint">点「导入报表」粘贴 CSV 内容即可，系统会识别表头、校验并查重。</div></div>') +
      '</section>';
  }

  /* ---------------- 数据源状态 ---------------- */
  function tabSources() {
    const x = S.sources;
    if (!x) return loading('正在读取数据源状态…');
    return '<section class="card dc-card"><div class="home-sec-head"><div class="home-sec-title">' +
      '<b>数据源状态</b><small>如实展示每个数据源是否可用；密钥与连接配置统一在「连接中心」维护</small></div>' +
      '<div class="card-tools"><button class="btn sm" data-act="dc.go" data-view="connect">前往连接中心 ›</button></div></div>' +
      '<div class="src-list">' + arr(x.sources).map(function (c) {
        return '<div class="src-row"><span class="src-dot ' + (c.connected ? 'on' : 'off') + '"></span>' +
          '<div class="src-main"><b>' + esc(c.name) + '</b><span>' + esc(c.detail) + '</span>' +
          (c.reason ? '<span class="dc-reason">异常：' + esc(c.reason) + '</span>' : '') + '</div>' +
          '<div class="dc-src-meta">' + App.badge(c.status, c.connected ? 'green' : c.status === '未接入' ? 'gray' : 'orange') +
          '<span class="hint">' + esc(c.lastSyncAt ? (App.dt ? App.dt(c.lastSyncAt) : c.lastSyncAt) : '未同步') + '</span></div></div>';
      }).join('') + '</div></section>';
  }

  /* ---------------- 导入记录 ---------------- */
  function tabImports() {
    const x = S.imports;
    if (!x) return loading('正在读取导入记录…');
    const rows = arr(x.imports);
    if (!rows.length) return '<section class="card"><div class="empty">还没有导入记录。<div class="hint">每次导入都会留一条记录：来源、行数、成功/失败数量与失败原因。</div></div></section>';
    return '<section class="card dc-card"><div class="home-sec-head"><div class="home-sec-title"><b>导入记录</b><small>共 ' + x.total + ' 条</small></div></div>' +
      '<div class="dc-table-wrap"><table class="dc-table"><thead><tr>' +
      '<th>时间</th><th>内容</th><th>类型</th><th>行数</th><th>成功 / 失败</th><th>说明</th></tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr><td class="hint">' + esc(App.dt ? App.dt(r.at) : r.at) + '</td>' +
          '<td><b>' + esc(r.name) + '</b></td><td>' + esc(r.kind === 'products' ? '产品' : '报表') + '</td>' +
          '<td>' + fmtNum(r.rows) + '</td>' +
          '<td>' + (r.ok || 0) + ' / ' + (r.failed ? '<span class="dc-fail">' + r.failed + '</span>' : '0') + '</td>' +
          '<td class="hint">' + esc(r.note || '') + '</td></tr>';
      }).join('') + '</tbody></table></div></section>';
  }

  function loading(msg) { return '<section class="card"><div class="empty">' + esc(msg) + '</div></section>'; }

  /* ---------------- 数据加载 ---------------- */
  const LOADER = {
    products: function () { return App.call('res.products', { q: S.q }).then(function (r) { if (r.ok) S.products = r; }); },
    competitors: function () { return App.call('res.competitors', { q: S.q }).then(function (r) { if (r.ok) S.competitors = r; }); },
    keywords: function () { return App.call('res.keywords', { q: S.q, type: S.kwType }).then(function (r) { if (r.ok) S.keywords = r; }); },
    reports: function () { return App.call('res.reports', {}).then(function (r) { if (r.ok) S.reports = r; }); },
    sources: function () { return App.call('res.dataSources', {}).then(function (r) { if (r.ok) S.sources = r; }); },
    imports: function () { return App.call('res.imports', {}).then(function (r) { if (r.ok) S.imports = r; }); }
  };
  function load(tab) {
    const t = tab || S.tab;
    if (!LOADER[t]) return Promise.resolve();
    return LOADER[t]().then(function () { App.renderIf('data'); }).catch(function (e) {
      App.toast('读取失败：' + e.message, 'error');
    });
  }

  Views.bind.data = function () {
    if (!S.products) load('products');
    else if (!S[S.tab]) load(S.tab);
  };

  /* ---------------- 交互 ---------------- */
  D['dc.tab'] = function (ds) {
    S.tab = ds.v; S.detail = null;
    App.render();
    load(ds.v);
  };
  D['dc.refresh'] = function () {
    S.products = S.competitors = S.keywords = S.reports = S.sources = S.imports = null;
    App.render();
    load(S.tab).then(function () { App.toast('已刷新', 'ok'); });
  };
  D['dc.go'] = function (ds) { if (ds.view) App.navigateView(ds.view); };
  D['dc.detail.close'] = function () { S.detail = null; App.renderIf('data'); };
  D['dc.kw.type'] = function (ds) { S.kwType = ds.v; App.render(); load('keywords'); };

  /* 产品新增 / 编辑 */
  function productForm(p) {
    const v = p || {};
    const f = function (k, label, ph, type) {
      return '<div class="form-row"><label>' + label + '</label><input class="input" data-field="pf_' + k + '" type="' + (type || 'text') + '" value="' +
        esc(v[k] === null || v[k] === undefined ? '' : v[k]) + '" placeholder="' + (ph || '') + '"></div>';
    };
    return '<div class="grid-2">' + f('name', '产品名称 *', '如：FIFINE K669 电容麦克风') + f('brand', '品牌', '如：FIFINE') + '</div>' +
      '<div class="grid-2">' + f('group', '商品分组', '如：麦克风') + f('model', '产品型号', '如：K669') + '</div>' +
      '<div class="grid-2">' + f('site', '站点', 'JP / US / DE') + f('store', '店铺', '如：COMICA官方店') + '</div>' +
      '<div class="grid-2">' + f('parentAsin', '父体 ASIN', '可选') + f('asin', '子体 ASIN *', 'B0XXXXXXXX') + '</div>' +
      '<div class="grid-2">' + f('sku', 'SKU', '可选') + f('owner', '负责人', '如：羊帆出海') + '</div>' +
      '<div class="grid-3">' + f('price', '售价', '0', 'number') + f('bsr', 'BSR', '0', 'number') + f('rating', '评分', '4.5', 'number') + '</div>' +
      '<div class="grid-2">' + f('reviews', 'Review 数', '0', 'number') + f('image', '产品图片链接', 'https://') + '</div>' +
      '<div class="form-row"><label>产品属性</label><input class="input" data-field="pf_attributes" value="' + esc(v.attributes || '') + '" placeholder="颜色 / 材质 / 适用场景"></div>' +
      '<div class="form-row"><label>核心规格参数</label><textarea class="input" data-field="pf_specs" rows="2" placeholder="如：采样率=48kHz；接口=USB-C">' + esc(v.specs || '') + '</textarea></div>' +
      '<div class="hint">保存后会自动在「知识库 / 产品知识库」下建立对应产品的资料目录（引用同一产品，不重复创建）。</div>';
  }
  D['dc.product.new'] = function () {
    App.modal({ title: '新增产品', body: productForm(null),
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="dc.product.save" data-id="">保存产品</button>' });
  };
  D['dc.product.edit'] = function (ds) {
    const p = arr(S.products && S.products.products).find(function (x) { return x.id === ds.id; });
    if (!p) return App.toast('产品不存在', 'error');
    App.modal({ title: '编辑产品 · ' + p.name, body: productForm(p),
      footer: '<button class="btn danger" data-act="dc.product.del" data-id="' + esc(p.id) + '">删除</button>' +
        '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="dc.product.save" data-id="' + esc(p.id) + '">保存</button>' });
  };
  D['dc.product.open'] = function (ds) {
    App.call('res.product.get', { id: ds.id }).then(function (r) {
      if (!r.ok) return App.toast(r.error || '读取失败', 'error');
      S.detail = r; App.renderIf('data');
    });
  };
  D['dc.product.save'] = async function (ds) {
    const g = function (k) { const e = document.querySelector('[data-field="pf_' + k + '"]'); return e ? e.value.trim() : ''; };
    const payload = { id: ds.id || undefined };
    ['name', 'brand', 'group', 'model', 'site', 'store', 'parentAsin', 'asin', 'sku', 'owner',
      'attributes', 'specs', 'image'].forEach(function (k) { payload[k] = g(k); });
    ['price', 'bsr', 'rating', 'reviews'].forEach(function (k) { const v = g(k); payload[k] = v === '' ? null : Number(v); });
    if (!payload.name) return App.toast('请填写产品名称', 'error');
    if (!payload.asin) return App.toast('请填写子体 ASIN', 'error');
    const r = await App.call('res.product.save', payload);
    if (!r.ok) return App.toast(r.error || '保存失败', 'error');
    App.modalClose();
    S.products = null; S.detail = null;
    App.toast('产品已保存，知识库目录已同步', 'ok');
    load('products');
  };
  D['dc.product.del'] = async function (ds) {
    if (!w.confirm('确定删除该产品？知识库中的历史资料会保留，不会被删除。')) return;
    const r = await App.call('res.product.remove', { id: ds.id });
    if (!r.ok) return App.toast(r.error || '删除失败', 'error');
    App.modalClose(); S.products = null; App.toast('产品已删除', 'ok'); load('products');
  };
  D['dc.comp.history'] = function (ds) {
    App.call('res.competitor.history', { asin: ds.asin, site: ds.site }).then(function (r) {
      if (!r.ok) return App.toast('读取失败', 'error');
      const h = arr(r.history);
      App.modal({ title: '竞品历史 · ' + ds.asin,
        body: h.length ? '<div class="dc-table-wrap"><table class="dc-table"><thead><tr><th>时间</th><th>价格</th><th>BSR</th><th>评分</th><th>来源</th></tr></thead><tbody>' +
          h.slice().reverse().map(function (x) {
            return '<tr><td class="hint">' + esc(App.dt ? App.dt(x.at) : x.at) + '</td><td>' + fmtPrice(x.price) + '</td>' +
              '<td>' + fmtNum(x.bsr) + '</td><td>' + (x.rating || '—') + '</td><td class="hint">' + esc(x.source || '') + '</td></tr>';
          }).join('') + '</tbody></table></div>'
          : '<div class="empty">' + esc(r.note || '暂无历史快照') + '</div>',
        footer: '<button class="btn" data-act="modal-close">关闭</button>' });
    });
  };

  /* 导入：产品批量 或 报表 */
  D['dc.import'] = function () {
    App.modal({ title: '导入数据',
      body: '<div class="hint" style="margin-bottom:8px">粘贴 CSV / TSV 内容（第一行为表头）。系统会真实解析、校验并查重，不会编造数据。</div>' +
        '<div class="form-row"><label>导入类型</label><select class="input" data-field="impType">' +
        '<option value="products">产品批量导入</option>' +
        '<option value="sales">销售报表</option><option value="ads">广告报表</option>' +
        '<option value="searchTerm">搜索词报表</option><option value="inventory">FBA 库存报表</option>' +
        '<option value="aba">ABA 品牌分析</option><option value="profit">利润报表</option>' +
        '<option value="other">其他报表</option></select></div>' +
        '<div class="form-row"><label>名称（可选）</label><input class="input" data-field="impName" placeholder="留空自动命名"></div>' +
        '<div class="form-row"><label>内容</label><textarea class="input" data-field="impText" rows="8" placeholder="产品名称,品牌,子体ASIN,站点,售价&#10;FIFINE 麦克风,FIFINE,B0ABC12345,JP,3999"></textarea></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="dc.import.run">开始导入</button>' });
  };
  D['dc.import.run'] = async function () {
    const g = function (n) { const e = document.querySelector('[data-field="' + n + '"]'); return e ? e.value : ''; };
    const type = g('impType'), text = g('impText'), name = g('impName').trim();
    if (!text.trim()) return App.toast('请粘贴要导入的内容', 'error');
    const r = type === 'products'
      ? await App.call('res.products.import', { text: text })
      : await App.call('res.report.import', { type: type, text: text, name: name });
    if (!r.ok) return App.toast(r.error || '导入失败', 'error');
    App.modalClose();
    if (r.duplicate) App.toast(r.message, 'ok');
    else if (type === 'products') App.toast('导入完成：成功 ' + r.imported + ' 行' + (r.failed ? '，失败 ' + r.failed + ' 行（见原因）' : ''), r.failed ? 'error' : 'ok');
    else App.toast('报表已导入：' + r.report.rows + ' 行，' + r.report.columns.length + ' 个字段', 'ok');
    S.products = S.reports = S.imports = null;
    App.render(); load(S.tab === 'imports' || S.tab === 'reports' ? S.tab : 'products');
  };
  D['dc.report.import'] = function () { S.tab = 'reports'; D['dc.import'](); };

  Views.changes.dcQ = function (el) {
    S.q = el.value.trim();
    clearTimeout(S._t);
    S._t = setTimeout(function () {
      if (S.tab === 'products') { S.products = null; load('products'); }
      else if (S.tab === 'competitors') { S.competitors = null; load('competitors'); }
      else if (S.tab === 'keywords') { S.keywords = null; load('keywords'); }
      else App.render();
    }, 260);
  };

  w.DataCenter = { state: S, load: load };
})(window);
