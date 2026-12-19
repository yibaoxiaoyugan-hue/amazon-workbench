/* 竞品对标中心：工具栏、KPI、三卡片、分组表格、详情抽屉、关联管理 */
(function (w) {
  'use strict';
  const App = w.App;
  const Views = w.Views = w.Views || {};
  Views.actions = Views.actions || {};
  const A = Views.actions.competitor = Views.actions.competitor || {};
  let CD = null; // 竞品数据缓存
  let aiCache = null;

  function st() { return App.state || {}; }
  function cfg() { return st().config || {}; }
  function groups() { return (CD && CD.groups) || []; }
  function rels() { return (CD && CD.relations) || []; }
  function products() { return (CD && CD.products) || []; }
  function history() { return (CD && CD.history) || []; }
  function prod(asin, site) { return products().find(function (p) { return p.asin === asin && p.site === site; }); }
  function esc(v) { return App.esc(v === null || v === undefined ? '' : v); }
  function money(v, cur) { return v === null || v === undefined ? '待核实' : App.money(v, cur || 'JPY'); }
  function badge(text, tone) { return App.badge(text, tone); }
  function time(v) { return v ? App.date(v) : '—'; }

  /* ---------- 顶部工具栏 ---------- */
  function toolbar() {
    const c = cfg();
    const sites = ['JP', 'US', 'UK', 'DE'];
    return '<div class="cmp-toolbar">' +
      '<div class="tb-left">' +
        '<input class="input tb-search" id="cmp-search" placeholder="搜索 ASIN / SKU / 商品名称" value="' + esc(App.ui.cmpSearch || '') + '" />' +
        '<select class="input tb-sel" data-field="cmpSite"><option value="">站点：全部</option>' +
          sites.map(function (s) { return '<option value="' + s + '" ' + (App.ui.cmpSite === s ? 'selected' : '') + '>' + s + '</option>'; }).join('') + '</select>' +
        '<select class="input tb-sel" data-field="cmpRange"><option value="7" ' + (App.ui.cmpRange !== '30' ? 'selected' : '') + '>近7天</option><option value="30" ' + (App.ui.cmpRange === '30' ? 'selected' : '') + '>近30天</option></select>' +
        '<span class="tb-dates">2026-11-14 ~ 2026-11-20</span>' +
      '</div>' +
      '<div class="tb-right">' +
        '<span class="update-info">最近更新：<b>' + time(c.serverTime) + '</b></span>' +
        '<button class="btn sm" data-act="cmp.refresh">↻ 刷新</button>' +
      '</div></div>';
  }

  /* ---------- 6 KPI ---------- */
  function kpis(k) {
    k = k || {};
    const items = [
      ['监控子ASIN', k.ownedAsins, 'purple', '分组数'],
      ['监控竞品', k.competitors, 'green', '在监控'],
      ['竞品降价', k.priceDown, 'red', (k.priceDown && k.priceDown.sub) || '近7天'],
      ['促销变化', k.promoChange, 'orange', (k.promoChange && k.promoChange.sub) || '优惠波动'],
      ['评价变化', k.ratingChange, 'blue', (k.ratingChange && k.ratingChange.sub) || '评分数量'],
      ['重点关注', k.highlights, 'purple', (k.highlights && k.highlights.sub) || '重点跟进']
    ];
    return '<div class="kpis">' + items.map(function (it) {
      const v = it[1] && it[1].value !== undefined ? it[1].value : 0;
      const fg = { purple: '#7872F6', green: '#29B37A', red: '#E85757', orange: '#F5A623', blue: '#4A90E2' }[it[2]];
      const bg = { purple: '#F0EFFF', green: '#E6F7EF', red: '#FDEDED', orange: '#FFF4E2', blue: '#EAF3FD' }[it[2]];
      const ico = { purple: '◈', green: '◎', red: '↘', orange: '⚑', blue: '☆' }[it[2]];
      return '<div class="kpi"><div class="kpi-head"><span class="kpi-ico" style="background:' + bg + ';color:' + fg + '">' + ico + '</span>' + it[0] + '</div>' +
        '<div class="kpi-val" style="color:' + fg + '">' + v + '</div><div class="kpi-sub">' + it[3] + '</div></div>';
    }).join('') + '</div>';
  }

  /* ---------- 三卡片 ---------- */
  function triCards() {
    const notes = (CD && CD.notes) || [];
    const decisions = (CD && CD.decisions) || [];
    const ai = aiCache;
    const facts = ai && ai.facts || [];
    return '<div class="trio cmp-trio">' +
      // 运营笔记
      '<section class="panel"><div class="panel-head"><h3>运营笔记</h3><button class="btn primary sm" data-act="cmp.note.new">+ 新增笔记</button></div>' +
      '<div class="panel-body cmp-card-body">' +
        (notes.length ? notes.slice(0, 3).map(function (n) {
          return '<div class="note-item"><div class="note-text">' + esc(n.content) + '</div>' +
            '<div class="note-meta">' + time(n.at) + ' · ' + esc(n.author || '运营团队') +
            ((n.asins || []).length ? ' · 关联 ' + App.asinLinkList(n.asins) : '') +
            ' <a href="javascript:;" data-act="cmp.note.edit" data-id="' + n.id + '">编辑</a> ' +
            '<a href="javascript:;" data-act="cmp.note.del" data-id="' + n.id + '">删除</a></div></div>';
        }).join('') : '<div class="empty">暂无笔记，点击「新增笔记」记录竞品观察</div>') +
      '</div></section>' +
      // AI 竞品分析
      '<section class="panel"><div class="panel-head"><h3>AI 竞品分析</h3><span class="mini-badge">基于真实数据</span></div>' +
      '<div class="panel-body cmp-card-body">' +
        (facts.length ? '<ul class="ai-list">' + facts.slice(0, 4).map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('') + '</ul>' +
          (ai.suggestions && ai.suggestions.length ? '<div class="ai-sug">建议：' + esc(ai.suggestions[0]) + '</div>' : '') :
          '<div class="empty">点击「生成竞品分析报告」，基于真实采集数据生成分析</div>') +
      '</div>' +
      '<div class="panel-foot"><button class="btn primary sm" data-act="cmp.ai.report">生成竞品分析报告</button>' +
      (facts.length ? '<button class="btn sm" data-act="cmp.ai.saveNote">保存为笔记</button>' : '') + '</div></section>' +
      // 我的判断
      '<section class="panel"><div class="panel-head"><h3>我的判断</h3><button class="btn sm" data-act="cmp.decision.new">+ 记录</button></div>' +
      '<div class="panel-body cmp-card-body">' +
        (decisions.length ? decisions.slice(0, 2).map(function (d) {
          const hasChat = ((CD && CD.chats) || []).some(function (c) { return c.decisionId === d.id && (c.messages || []).length; });
          return '<div class="note-item decision-item"><div class="note-text">' + esc(d.content) + '</div>' +
            '<div class="tag-row">' + (d.tags || []).map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('') + '</div>' +
            '<div class="note-meta">' + time(d.at) + ' · ' + esc(d.author || '运营团队') + '</div>' +
            '<div class="decision-actions"><a href="javascript:;" data-act="cmp.decision.ai" data-id="' + esc(d.id) + '">✦ 提交给 AI 再分析' + (hasChat ? ' · 继续交流' : '') + '</a></div></div>';
        }).join('') : '<div class="empty">AI 建议不替代人工决策，在此记录你的判断</div>') +
      '</div></section></div>';
  }

  /* ---------- 分组表格 ---------- */
  function tableBlock() {
    const gs = groups();
    const q = (App.ui.cmpSearch || '').toLowerCase();
    const siteF = App.ui.cmpSite || '';
    const filtered = gs.filter(function (g) {
      if (siteF && g.site !== siteF) return false;
      if (q) {
        const own = prod(g.ownedAsin, g.site);
        const hit = g.ownedAsin.toLowerCase().indexOf(q) >= 0 ||
          (own && own.title && own.title.toLowerCase().indexOf(q) >= 0) ||
          (own && own.brand && own.brand.toLowerCase().indexOf(q) >= 0) ||
          rels().some(function (r) { return r.groupId === g.id && (r.asin.toLowerCase().indexOf(q) >= 0 || (r.name || '').toLowerCase().indexOf(q) >= 0); });
        if (!hit) return false;
      }
      return true;
    });
    const HEAD = ['监控类型', '竞品', 'ASIN', '站点', '商品', '原价', '到手价', '促销类型', '优惠券', 'BSR', '星级', '评价', '7天变化', '操作'];
    let html = '<section class="panel cmp-table-panel"><div class="panel-head"><h3>竞品对标分组（' + gs.length + '）</h3>' +
      '<div class="panel-tools">' +
        '<button class="btn primary sm" data-act="cmp.group.new">+ 自有商品分组</button>' +
        '<button class="btn sm" data-act="cmp.rel.new">+ 添加竞品</button>' +
        '<button class="btn sm" data-act="cmp.import">批量导入</button>' +
        '<button class="btn sm" data-act="cmp.export">导出</button>' +
      '</div></div><div class="panel-body cmp-tbl-wrap"><table class="cmp-table"><thead><tr>' +
      HEAD.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr></thead><tbody>';

    if (!filtered.length) {
      html += '<tr><td colspan="14"><div class="empty">暂无自有商品分组。点击「+ 自有商品分组」开始，例如先添加 B0DT4RGDSJ / JP，再手动添加竞品。</div></td></tr>';
    }
    filtered.forEach(function (g) {
      const own = prod(g.ownedAsin, g.site);
      const children = rels().filter(function (r) { return r.groupId === g.id && r.enabled !== false; });
      html += '<tr class="group-row"><td colspan="14"><span class="group-toggle" data-act="cmp.group.toggle" data-id="' + g.id + '">' +
        (g.collapsed ? '▸' : '▾') + '</span> 自有商品：' + App.asinLinkByAsin(g.ownedAsin, g.site, g.ownedAsin) + badge(g.site, 'blue') + (own ? ' ' + esc((own.title || '').slice(0, 46)) : '') +
        ' <span class="hint">关联竞品 ' + children.length + ' 个</span>' +
        '<span class="grp-actions"><button class="btn xs" data-act="cmp.rel.new" data-gid="' + g.id + '">+ 竞品</button>' +
        '<button class="btn xs" data-act="cmp.group.collect" data-id="' + g.id + '">采集</button>' +
        '<button class="btn xs" data-act="cmp.group.del" data-id="' + g.id + '">删除分组</button></span></td></tr>';
      if (g.collapsed) return;
      html += rowHtml('自有商品', '—', g.ownedAsin, own, g.site, true, null);
      children.forEach(function (r) {
        const cp = prod(r.asin, r.site);
        html += rowHtml('竞品', r.name, r.asin, cp, r.site, false, r);
      });
    });
    html += '</tbody></table></div></section>';
    return html;
  }

  function rowHtml(type, name, asin, p, site, isOwn, rel) {
    site = site || 'JP';
    const ch = p ? chChanges(asin, site) : null;
    const promo = p && ((p.deal) || (p.memberPrice !== null) || (p.coupon && p.coupon.length));
    let promoText = '—';
    if (promo) {
      const parts = [];
      if (p.deal) parts.push('Deal');
      if (p.memberPrice !== null) parts.push('会员价');
      if (p.coupon && p.coupon.length) parts.push('Coupon');
      promoText = parts.join('/');
    }
    const couponText = p && p.coupon && p.coupon.length ? esc(JSON.stringify(p.coupon).slice(0, 24)) : '—';
    const changeHtml = ch && ch.price && ch.price.pct !== null
      ? '<span class="' + (ch.price.delta < 0 ? 'down' : 'up') + '">' + (ch.price.delta > 0 ? '+' : '') + ch.price.pct + '%</span>'
      : '—';
    const realUrl = p && p.url;
    const titleText = p && p.title ? (p.title.length > 34 ? p.title.slice(0, 34) + '…' : p.title) : '暂不可获取';
    return '<tr class="cmp-row" data-act="cmp.detail" data-asin="' + esc(asin) + '" data-site="' + esc(site) + '">' +
      '<td><span class="' + (isOwn ? 'own-tag' : 'comp-tag') + '">' + type + '</span></td>' +
      '<td>' + (rel ? (rel.highlight ? badge(esc(name), 'orange') : esc(name)) : '—') + '</td>' +
      '<td class="asin-cell">' + App.asinLink(asin, site, realUrl, asin) + '</td>' +
      '<td>' + badge(site, 'blue') + '</td>' +
      '<td class="prod-cell">' + (p && p.image ? '<img src="' + esc(p.image) + '" class="thumb" />' : '<span class="thumb-ph"></span>') +
        '<span class="prod-title">' + (p && p.title ? App.asinLink(asin, site, realUrl, titleText) : App.asinLink(asin, site, realUrl, '暂不可获取')) + '</span></td>' +
      '<td>' + (p ? money(p.price, p.currency) : '待核实') + '</td>' +
      '<td><span class="tohand">' + (p ? money(p.price, p.currency) : '待核实') + '</span><span class="hint"> 优惠字段空</span></td>' +
      '<td>' + (promoText === '—' ? '—' : badge(promoText, 'orange')) + '</td>' +
      '<td>' + couponText + '</td>' +
      '<td>' + (p && p.bsr ? '#' + p.bsr.rank + '<div class="hint">' + esc((p.bsr.category || '').slice(0, 8)) + '</div>' : '待核实') + '</td>' +
      '<td>' + (p && p.stars !== null ? esc(p.stars) : '—') + '</td>' +
      '<td>' + (p && p.ratings !== null ? Number(p.ratings).toLocaleString('zh-CN') : '—') + '</td>' +
      '<td>' + changeHtml + '</td>' +
      '<td><button class="btn xs" data-act="cmp.detail" data-asin="' + esc(asin) + '" data-site="' + esc(site || 'JP') + '">详情</button> ' +
        (rel ? (rel.highlight ? '<button class="btn xs" data-act="cmp.unhighlight" data-id="' + rel.id + '">取消重点</button>' :
          '<button class="btn xs" data-act="cmp.highlight" data-id="' + rel.id + '">设重点</button>') +
          '<button class="btn xs" data-act="cmp.rel.remove" data-id="' + rel.id + '">移除</button>' : '') + '</td></tr>';
  }

  function chChanges(asin, site) {
    const rows = (history() || []).filter(function (h) { return h.asin === asin && (!site || h.site === site); });
    const pr = rows.filter(function (h) { return h.type === 'price'; }).sort(function (a, b) { return a.date.localeCompare(b.date); });
    if (pr.length < 2) return null;
    const a = pr[pr.length - 2].data.price, b = pr[pr.length - 1].data.price;
    if (a == null || b == null) return null;
    return { price: { from: a, to: b, delta: b - a, pct: a ? ((b - a) / a * 100).toFixed(1) : null } };
  }

  Views.competitor = function () {
    const k = (CD && CD.kpis) || st().competitorKpis || {};
    return '<div class="page-head"><div><h1 class="page-title">竞品对标中心</h1>' +
      '<p class="page-desc">持续追踪直接竞品，比较价格、促销、评分与 BSR，所有数据来自西柚 MCP 真实采集</p></div></div>' +
      toolbar() + kpis(k) + triCards() + tableBlock();
  };

  Views.bind = Views.bind || {};
  Views.bind.competitor = function () {
    const s = document.getElementById('cmp-search');
    if (s) s.addEventListener('input', function () {
      App.ui.cmpSearch = s.value;
      App.render();
      const again = document.getElementById('cmp-search');
      if (again) { again.focus(); again.setSelectionRange(s.value.length, s.value.length); }
    });
    if (!CD) A['cmp.refresh']();
  };

  function loadData() {
    return App.call('competitor.state', {}).then(function (r) {
      if (r.ok) { CD = r.state; }
      return r;
    });
  }

  A['cmp.refresh'] = async function () {
    App.toast('正在加载竞品对标数据…');
    const r = await loadData();
    if (!r.ok) return App.toast(r.error || '加载失败', 'error');
    const a = await App.call('competitor.ai.analysis', {});
    if (a.ok) aiCache = a.analysis;
    App.render();
    App.toast('已加载 ' + (CD.groups || []).length + ' 个分组', 'ok');
  };
  A['cmpSite'] = function (el) { App.ui.cmpSite = el.value; App.render(); };
  A['cmpRange'] = function (el) { App.ui.cmpRange = el.value; App.render(); };

  /* 分组 / 关联 */
  A['cmp.group.new'] = function () {
    App.modal({ title: '新增自有商品分组', body:
      '<div class="form-row"><label>自有子 ASIN</label><input id="g-asin" class="input" placeholder="例如 B0DT4RGDSJ" /></div>' +
      '<div class="form-row"><label>站点</label><select id="g-site" class="input"><option>JP</option><option>US</option><option>UK</option><option>DE</option></select></div>' +
      '<div class="form-row"><label>自定义 SKU（选填）</label><input id="g-sku" class="input" /></div>' +
      '<div class="form-row"><label>父 ASIN（选填）</label><input id="g-parent" class="input" /></div>' +
      '<div class="hint">一个自有子 ASIN 一个分组，可关联 3～5 个直接竞品。竞品由运营手动添加，系统不会自动指定。</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="cmp.group.save">保存</button>' });
  };
  A['cmp.group.save'] = async function () {
    const g = (id) => { const e = document.getElementById(id); return e ? e.value.trim() : ''; };
    const r = await App.call('competitor.group.add', { ownedAsin: g('g-asin'), site: g('g-site'), sku: g('g-sku'), parentAsin: g('g-parent') });
    if (!r.ok) return App.toast(r.error, 'error');
    App.closeModal();
    await A['cmp.refresh']();
    // 自动采集自有商品基础数据
    App.toast('分组已创建，正在采集自有商品真实数据…');
    const c = await App.call('competitor.collect', { asin: g('g-asin'), site: g('g-site'), level: 'basic' });
    if (c.ok) App.toast('采集完成，Credits ' + c.result.credits, 'ok');
    await A['cmp.refresh']();
  };
  A['cmp.group.del'] = async function (ds, el) {
    el.stopPropagation && el.stopPropagation();
    App.modal({ title: '删除分组', body: '<div class="notice">删除后该分组的竞品关联也会移除，历史数据保留。确认删除？</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn danger" data-act="cmp.group.del.confirm" data-id="' + ds.id + '">确认删除</button>' });
  };
  A['cmp.group.del.confirm'] = async function (ds) {
    await App.call('competitor.group.remove', { id: ds.id });
    App.closeModal(); await A['cmp.refresh']();
  };
  A['cmp.group.toggle'] = async function (ds) {
    await App.call('competitor.group.toggle', { id: ds.id }); await loadData(); App.render();
  };
  A['cmp.group.collect'] = async function (ds) {
    App.toast('正在采集该分组全部 ASIN 的真实数据（按基础巡检级别）…');
    const r = await App.call('competitor.collect.group', { groupId: ds.id, level: 'basic' });
    if (r.ok) { await A['cmp.refresh'](); App.toast('采集完成，本次消耗 ' + r.totalCredits + ' Credits', 'ok'); }
    else App.toast(r.error, 'error');
  };

  A['cmp.rel.new'] = function (ds) {
    const gid = ds.gid || (groups()[0] && groups()[0].id);
    if (!gid) return App.toast('请先创建自有商品分组', 'error');
    const g = groups().find(function (x) { return x.id === gid; });
    App.modal({ title: '添加竞品', body:
      '<div class="form-row"><label>所属分组</label><div class="hint">' + esc(g.ownedAsin) + ' / ' + esc(g.site) + '</div></div>' +
      '<div class="form-row"><label>竞品名称</label><input id="r-name" class="input" placeholder="例如 竞品 A" /></div>' +
      '<div class="form-row"><label>竞品 ASIN</label><input id="r-asin" class="input" placeholder="真实竞品 ASIN" /></div>' +
      '<div class="form-row"><label>站点（该竞品所属站点）</label><select id="r-site" class="input">' +
      ['JP', 'US', 'UK', 'DE'].map(function (s) { return '<option ' + (g.site === s ? 'selected' : '') + '>' + s + '</option>'; }).join('') + '</select></div>' +
      '<div class="form-row"><label>优先级</label><select id="r-pri" class="input"><option value="primary">主要竞品</option><option value="secondary" selected>次要竞品</option></select></div>' +
      '<label class="check-line"><input type="checkbox" id="r-hl" /> 设为重点竞品</label>' +
      '<div class="hint">每个分组最多 5 个竞品。请提供真实 ASIN，系统不会自动编造竞品。</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="cmp.rel.save" data-gid="' + gid + '">保存并采集</button>' });
  };
  A['cmp.rel.save'] = async function (ds) {
    const val = (id) => { const e = document.getElementById(id); return e ? e.value.trim() : ''; };
    const asin = val('r-asin');
    const r = await App.call('competitor.relation.add', { groupId: ds.gid, asin: asin, name: val('r-name'),
      site: val('r-site'), priority: val('r-pri'), highlight: document.getElementById('r-hl') && document.getElementById('r-hl').checked });
    if (!r.ok) return App.toast(r.error, 'error');
    App.closeModal();
    App.toast('竞品已添加，正在采集真实数据…');
    await App.call('competitor.collect', { asin: asin, site: val('r-site'), level: 'basic' });
    await A['cmp.refresh']();
  };
  A['cmp.rel.remove'] = async function (ds, el) {
    el.stopPropagation && el.stopPropagation();
    await App.call('competitor.relation.remove', { id: ds.id }); await A['cmp.refresh']();
  };
  A['cmp.highlight'] = async function (ds, el) {
    el.stopPropagation && el.stopPropagation();
    await App.call('competitor.relation.update', { id: ds.id, highlight: true }); await A['cmp.refresh']();
  };
  A['cmp.unhighlight'] = async function (ds, el) {
    el.stopPropagation && el.stopPropagation();
    await App.call('competitor.relation.update', { id: ds.id, highlight: false }); await A['cmp.refresh']();
  };
  A['cmp.import'] = function () {
    App.modal({ title: '批量导入竞品', body:
      '<div class="notice">每行一个：竞品名称,ASIN,站点。例如：竞品 A,B0XXXXXX,JP</div>' +
      '<textarea id="imp-text" class="input" rows="8" placeholder="竞品 A,B0XXXXXX,JP&#10;竞品 B,B0YYYYYY,JP"></textarea>' +
      '<div class="form-row"><label>导入到分组</label><select id="imp-g" class="input">' +
        groups().map(function (g) { return '<option value="' + g.id + '">' + esc(g.ownedAsin) + ' / ' + esc(g.site) + '</option>'; }).join('') + '</select></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="cmp.import.save">导入</button>' });
  };
  A['cmp.import.save'] = async function () {
    const t = document.getElementById('imp-text'); const g = document.getElementById('imp-g');
    if (!t || !g) return;
    const items = t.value.split('\n').map(function (line) {
      const parts = line.split(',').map(function (x) { return x.trim(); });
      return { name: parts[0], asin: parts[1], site: parts[2] || 'JP' };
    }).filter(function (x) { return x.asin; });
    const r = await App.call('competitor.relation.import', { groupId: g.value, items: items });
    if (!r.ok) return App.toast(r.error, 'error');
    App.closeModal(); await A['cmp.refresh'](); App.toast('已导入 ' + r.added + ' 个竞品', 'ok');
  };
  A['cmp.export'] = async function () {
    const r = await App.call('competitor.export', {});
    if (!r.ok) return App.toast(r.error, 'error');
    const blob = new Blob([r.csv], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'competitor-benchmark.csv'; a.click(); URL.revokeObjectURL(a.href);
    App.toast('已导出 CSV', 'ok');
  };

  /* 详情抽屉 */
  A['cmp.detail'] = async function (ds, el) {
    if (el && el.closest && el.closest('button')) return;
    const p = prod(ds.asin, ds.site);
    if (!p) return App.toast('该 ASIN 尚未采集数据，请先点分组的「采集」', 'error');
    const tabs = ['商品信息', '价格与促销', 'BSR 排名', '流量与订单', '关键词分析'];
    const site = ds.site || p.site || 'JP';
    const hist = history().filter(function (h) { return h.asin === ds.asin && h.site === site; });
    const body =
      '<div class="cmp-tabs">' + tabs.map(function (t, i) {
        return '<button class="cmp-tab ' + (i === 0 ? 'active' : '') + '" data-act="cmp.tab" data-tab="' + i + '">' + t + '</button>';
      }).join('') + '</div>' +
      '<div class="cmp-tab-body">' +
      '<div class="cmp-pane active" data-pane="0"><dl class="kv">' +
        '<dt>标题</dt><dd>' + App.asinLink(p.asin, site, p.url, p.title || '打开亚马逊原始链接') + '</dd>' +
        '<dt>品牌</dt><dd>' + esc(p.brand || '—') + '</dd>' +
        '<dt>ASIN</dt><dd>' + App.asinLink(p.asin, site, p.url, p.asin) + '</dd>' +
        '<dt>站点</dt><dd>' + badge(site, 'blue') + '</dd>' +
        '<dt>价格</dt><dd>' + money(p.price, p.currency) + '</dd>' +
        '<dt>评分</dt><dd>' + (p.stars !== null ? esc(p.stars) : '—') + ' / ' + (p.ratings !== null ? Number(p.ratings).toLocaleString('zh-CN') : '—') + ' 条' + '</dd>' +
        '<dt>上架日</dt><dd>' + esc(p.streetDate || '—') + '</dd>' +
        '<dt>采集时间</dt><dd>' + time(p.collectedAt) + '</dd>' +
        '</dl><div class="sec-title">五点描述</div>' +
        (p.bulletPoints && p.bulletPoints.length ? '<ul class="bp-list">' + p.bulletPoints.map(function (b) { return '<li>' + esc(b) + '</li>'; }).join('') + '</ul>' : '<div class="hint">暂不可获取</div>') +
        (p.variations ? '<div class="sec-title">变体关系</div><div class="hint">父 ASIN ' + esc(p.variations.parentAsin) + ' · 子 ASIN ' + esc((p.variations.childAsins || []).join(', ')) + '</div>' : '') +
      '</div>' +
      '<div class="cmp-pane" data-pane="1"><div class="notice">西柚 MCP 的 coupon/prime/deal 字段当前返回空值，按规则显示「待核实」，不估算到手价。</div><dl class="kv">' +
        '<dt>当前价</dt><dd>' + money(p.price, p.currency) + '</dd>' +
        '<dt>划线价</dt><dd>' + (p.strikethrough !== null ? money(p.strikethrough, p.currency) : '待核实') + '</dd>' +
        '<dt>会员价</dt><dd>' + (p.memberPrice !== null ? money(p.memberPrice, p.currency) : '待核实（接口空值）') + '</dd>' +
        '<dt>Coupon</dt><dd>' + (p.coupon && p.coupon.length ? esc(JSON.stringify(p.coupon)) : '待核实（接口空值）') + '</dd>' +
        '<dt>Deal</dt><dd>' + (p.deal || '待核实') + '</dd>' +
        '<dt>到手价</dt><dd>待核实（优惠叠加规则未验证）</dd>' +
        '</dl><div class="sec-title">价格历史（真实）</div>' + histSeries(hist, 'price', 'price', p.currency) + '</div>' +
      '<div class="cmp-pane" data-pane="2">' + (p.bsr ? '<dl class="kv"><dt>当前排名</dt><dd>#' + p.bsr.rank + ' · ' + esc(p.bsr.category) + '</dd>' +
        '<dt>类目路径</dt><dd>' + esc((p.categoryPath || []).join(' > ')) + '</dd></dl>' : '<div class="empty">BSR 暂不可获取</div>') +
        '<div class="sec-title">BSR 历史（真实）</div>' + histSeries(hist, 'bsr', 'rank', '') + '</div>' +
      '<div class="cmp-pane" data-pane="3">' + (p.traffic ? '<dl class="kv">' +
        '<dt>近7天总流量</dt><dd>' + Number(p.traffic.total || 0).toLocaleString('zh-CN') + '</dd>' +
        '<dt>自然流量</dt><dd>' + Number(p.traffic.organic || 0).toLocaleString('zh-CN') + '（' + (p.traffic.organicRatio !== null ? App.pct(p.traffic.organicRatio) : '—') + '）</dd>' +
        '<dt>广告流量</dt><dd>' + Number(p.traffic.advertising || 0).toLocaleString('zh-CN') + '（' + (p.traffic.advertisingRatio !== null ? App.pct(p.traffic.advertisingRatio) : '—') + '）</dd>' +
        '<dt>流量环比</dt><dd>' + (p.traffic.totalGrowth !== null ? App.pct(p.traffic.totalGrowth) : '—') + '</dd>' +
        '<dt>近30天订单</dt><dd>' + (p.orders30d !== null ? Number(p.orders30d).toLocaleString('zh-CN') : '待核实') + '</dd>' +
        '</dl>' : '<div class="empty">流量/订单尚未采集，请在分组上执行深度分析采集</div>') +
        '<div class="sec-title">订单历史（真实）</div>' + histSeries(hist, 'order', 'orders', '') + '</div>' +
      '<div class="cmp-pane" data-pane="4">' + (p.keywords && p.keywords.length ?
        '<table class="mini-table"><thead><tr><th>关键词</th><th>中文</th><th>流量</th><th>排名</th><th>位置</th></tr></thead><tbody>' +
        p.keywords.slice(0, 15).map(function (kw) {
          return '<tr><td>' + esc(kw.term) + '</td><td>' + esc(kw.termZh || '—') + '</td><td>' + (kw.traffic !== null ? Number(kw.traffic).toLocaleString('zh-CN') : '—') + '</td><td>' + (kw.rank !== null ? '#' + kw.rank : '—') + '</td><td>' + esc(kw.position || '—') + '</td></tr>';
        }).join('') + '</tbody></table>' : '<div class="empty">关键词尚未采集，请在分组上执行深度分析采集</div>') +
        '<div class="sec-title">多 ASIN 关键词对比</div><div class="hint">给分组添加至少 2 个竞品后，可执行多 ASIN 关键词对比。</div>' +
        '<button class="btn sm primary" style="margin-top:8px" data-act="cmp.kw.compare" data-site="' + esc(site) + '">执行关键词对比（5 Credits）</button><div id="kw-compare-out"></div>' +
      '</div></div>';
    App.modal({ title: '竞品详情 · ' + ds.asin, cls: 'drawer', body: body, footer: '<button class="btn" data-act="modal-close">关闭</button>' });
  };

  function histSeries(hist, type, field, currency) {
    const rows = hist.filter(function (h) { return h.type === type; }).sort(function (a, b) { return a.date.localeCompare(b.date); });
    if (!rows.length) return '<div class="hint">暂无该类型历史数据</div>';
    return '<div class="hist-list">' + rows.slice(-8).map(function (h) {
      const v = h.data[field];
      const text = field === 'price' ? money(v, currency) : (v === null || v === undefined ? '—' : '#' + v);
      return '<div class="hist-row"><span>' + esc(h.date) + '</span><b>' + text + '</b></div>';
    }).join('') + '</div>';
  }
  A['cmp.tab'] = function (ds) {
    Array.prototype.forEach.call(document.querySelectorAll('.cmp-tab'), function (b) { b.classList.toggle('active', b.dataset.tab === ds.tab); });
    Array.prototype.forEach.call(document.querySelectorAll('.cmp-pane'), function (p) { p.classList.toggle('active', p.dataset.pane === ds.tab); });
  };
  A['cmp.kw.compare'] = async function (ds) {
    const site = ds.site || (groups()[0] && groups()[0].site) || 'JP';
    // 关键词对比要求同一站点；按当前站点筛选自有与竞品 ASIN
    const asins = groups().filter(function (g) { return g.site === site; }).map(function (g) { return g.ownedAsin; })
      .concat(rels().filter(function (r) { return r.site === site; }).map(function (r) { return r.asin; }));
    App.toast('正在调用 ' + site + ' 站点的多 ASIN 关键词对比（5 Credits）…');
    const r = await App.call('competitor.keywords.compare', { asins: asins.slice(0, 20), site: site });
    const out = document.getElementById('kw-compare-out');
    if (!out) return;
    if (!r.ok) { out.innerHTML = '<div class="notice">' + esc(r.error) + '</div>'; return; }
    const termCount = Array.isArray(r.searchTermCount)
      ? (r.searchTermCount.find(function (x) { return x.type === 'all'; }) || r.searchTermCount[0] || {}).count
      : r.searchTermCount;
    out.innerHTML = '<div class="hint">对比 ' + r.asins.length + ' 个 ASIN，覆盖 ' + (termCount || '—') + ' 个关键词，消耗 ' + r.credits + ' Credits</div>' +
      '<table class="mini-table"><thead><tr><th>关键词</th><th>中文</th><th>覆盖ASIN</th><th>总流量</th></tr></thead><tbody>' +
      r.rows.slice(0, 12).map(function (x) { return '<tr><td>' + esc(x.term) + '</td><td>' + esc(x.termZh || '—') + '</td><td>' + x.asinCount + '</td><td>' + (x.totalTraffic !== null ? Number(x.totalTraffic).toLocaleString('zh-CN') : '—') + '</td></tr>'; }).join('') +
      '</tbody></table>';
  };

  /* 笔记 / 判断 / AI */
  A['cmp.note.new'] = function () { noteForm(null); };
  A['cmp.note.edit'] = function (ds) {
    const n = ((CD && CD.notes) || []).find(function (x) { return x.id === ds.id; });
    noteForm(n);
  };
  function noteForm(n) {
    App.modal({ title: n ? '编辑运营笔记' : '新增运营笔记', body:
      '<div class="form-row"><label>观察事项</label><textarea id="n-content" class="input" rows="5">' + esc(n && n.content) + '</textarea></div>' +
      '<div class="form-row"><label>关联 ASIN（逗号分隔）</label><input id="n-asins" class="input" value="' + esc(n && (n.asins || []).join(',')) + '" placeholder="B0DT4RGDSJ,B0XXXXXX" /></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="cmp.note.save" data-id="' + (n ? n.id : '') + '">保存</button>' });
  }
  A['cmp.note.save'] = async function (ds) {
    const c = document.getElementById('n-content'), a = document.getElementById('n-asins');
    if (!c || !c.value.trim()) return App.toast('请填写观察事项', 'error');
    const r = await App.call('competitor.note.save', { id: ds.id || null, content: c.value,
      asins: a ? a.value.split(',').map(function (x) { return x.trim(); }).filter(Boolean) : [] });
    if (!r.ok) return App.toast(r.error, 'error');
    App.closeModal(); await A['cmp.refresh'](); App.toast('笔记已保存', 'ok');
  };
  A['cmp.note.del'] = async function (ds) {
    await App.call('competitor.note.remove', { id: ds.id }); await A['cmp.refresh']();
  };
  A['cmp.decision.new'] = function () {
    const tags = ['继续观察', '调整价格', '增加促销', '优化 Listing', '优化关键词', '调整广告', '暂不处理'];
    App.modal({ title: '记录我的判断', body:
      '<div class="form-row"><label>判断内容</label><textarea id="d-content" class="input" rows="4"></textarea></div>' +
      '<div class="form-row"><label>策略标签</label><div class="tag-pick">' + tags.map(function (t) {
        return '<label class="check-line"><input type="checkbox" class="d-tag" value="' + t + '" /> ' + t + '</label>';
      }).join('') + '</div></div>' +
      '<div class="form-row"><label>关联竞品</label><input id="d-asins" class="input" placeholder="逗号分隔 ASIN" /></div>' +
      '<div class="form-row"><label>执行日期</label><input id="d-date" class="input" type="date" /></div>' +
      '<div class="form-row"><label>后续效果</label><input id="d-effect" class="input" placeholder="选填" /></div>' +
      '<div class="hint">AI 建议不自动替代人工决策，此处由运营最终拍板。</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="cmp.decision.save">保存判断</button>' });
  };
  A['cmp.decision.save'] = async function () {
    const v = (id) => { const e = document.getElementById(id); return e ? e.value.trim() : ''; };
    const tags = Array.prototype.slice.call(document.querySelectorAll('.d-tag:checked')).map(function (x) { return x.value; });
    if (!v('d-content')) return App.toast('请填写判断内容', 'error');
    const r = await App.call('competitor.decision.save', { content: v('d-content'), tags: tags,
      asins: v('d-asins').split(',').filter(Boolean), executeDate: v('d-date'), effect: v('d-effect') });
    if (!r.ok) return App.toast(r.error, 'error');
    App.closeModal(); await A['cmp.refresh'](); App.toast('判断已记录', 'ok');
  };

  /* ---- 我的判断 → AI 再分析与交流 ---- */
  let aiChatDecision = null;
  let aiChatIntro = '';
  function chatMarkup(decision, chat) {
    const msgs = (chat && chat.messages) || [];
    const configured = cfg().deepseekConfigured;
    const context = '<div class="ai-chat-context"><b>我的判断：</b>' + esc(decision.content) +
      ((decision.tags || []).length ? '<br><b>标签：</b>' + esc(decision.tags.join('、')) : '') +
      ((decision.asins || []).length ? '<br><b>关联 ASIN：</b>' + App.asinLinkList(decision.asins) : '') + '</div>';
    const intro = aiChatIntro ? '<div class="chat-msg assistant"><div class="chat-bubble">' + esc(aiChatIntro) + '</div>' +
      '<div class="chat-meta">基于西柚真实数据的本地再分析' + (configured ? '（可作为大模型上下文）' : '') + '</div></div>' : '';
    const log = msgs.map(function (m) {
      return '<div class="chat-msg ' + m.role + '"><div class="chat-bubble">' + esc(m.content) + '</div>' +
        '<div class="chat-meta">' + time(m.at) + (m.source ? ' · ' + esc(m.source) : '') + '</div></div>';
    }).join('');
    return '<div class="ai-chat"><div class="notice">AI 再分析基于西柚 MCP 真实采集数据；事实与推测分离，不做数字估算，最终决策由运营做出。' +
      (configured ? '' : ' 当前未配置 DeepSeek，可用本地数据分析；如需自由对话请到「模型配置」填写 API Key。') + '</div>' +
      context + '<div class="ai-chat-log" id="ai-chat-log">' + intro + log + '</div>' +
      '<div class="ai-chat-input"><textarea class="input" id="ai-chat-text" rows="2" placeholder="追问，例如：这个判断有哪些数据支撑？风险在哪里？" ' +
      'onkeydown="if(event.key===\'Enter\'&&!event.shiftKey){event.preventDefault();var b=document.getElementById(\'ai-send\');if(b)b.click();}"></textarea>' +
      '<button class="btn primary" id="ai-send" data-act="cmp.chat.send">发送</button></div></div>';
  }
  function paintChat() {
    const body = document.querySelector('#modal-root .modal-body');
    if (body && aiChatDecision) body.innerHTML = chatMarkup(aiChatDecision, aiChatChat);
    const log = document.getElementById('ai-chat-log');
    if (log) log.scrollTop = log.scrollHeight;
  }
  let aiChatChat = null;
  A['cmp.decision.ai'] = async function (ds) {
    const d = ((CD && CD.decisions) || []).find(function (x) { return x.id === ds.id; });
    if (!d) return App.toast('判断记录不存在', 'error');
    aiChatDecision = d;
    aiChatChat = null; aiChatIntro = '';
    App.modal({ title: 'AI 再分析 · 我的判断', cls: 'wide', body: '<div class="loading-block">正在生成基于真实数据的分析…</div>',
      footer: '<button class="btn" data-act="ai.chat.clear" data-id="' + esc(d.id) + '">清空对话</button><button class="btn primary" data-act="modal-close">关闭</button>' });
    const h = await App.call('competitor.ai.chat.history', { decisionId: d.id });
    aiChatChat = h.ok ? h.chat : null;
    if (!aiChatChat || !(aiChatChat.messages || []).length) {
      const a = await App.call('competitor.decision.analyze', { id: d.id });
      aiChatIntro = a.ok ? a.analysis : (a.error || '分析生成失败');
    }
    paintChat();
  };
  A['cmp.chat.send'] = async function () {
    const t = document.getElementById('ai-chat-text');
    const msg = t ? t.value.trim() : '';
    if (!msg || !aiChatDecision) return;
    if (t) t.value = '';
    App.toast('正在分析…');
    const r = await App.call('competitor.ai.chat.send', { decisionId: aiChatDecision.id, message: msg });
    if (!r.ok) return App.toast(r.error || '发送失败', 'error');
    aiChatChat = r.chat; aiChatIntro = '';
    paintChat();
  };
  A['ai.chat.clear'] = async function (ds) {
    const r = await App.call('competitor.ai.chat.clear', { decisionId: ds.id });
    if (!r.ok) return;
    aiChatChat = null;
    const a = await App.call('competitor.decision.analyze', { id: ds.id });
    aiChatIntro = a.ok ? a.analysis : '';
    paintChat(); App.toast('对话已清空', 'ok');
  };
  A['cmp.ai.report'] = async function () {
    App.toast('正在基于真实数据生成竞品分析报告…');
    const r = await App.call('competitor.ai.report', {});
    if (!r.ok) return App.toast(r.error, 'error');
    App.modal({ title: '竞品分析报告', cls: 'wide', body: '<pre class="report-pre">' + esc(r.report.content) + '</pre>',
      footer: '<button class="btn" data-act="modal-close">关闭</button><button class="btn primary" data-act="cmp.ai.saveNote">保存为笔记</button>' });
  };
  A['cmp.ai.saveNote'] = async function () {
    const r = await App.call('competitor.ai.saveAsNote', {});
    if (r.ok) { App.closeModal(); await A['cmp.refresh'](); App.toast('已保存为运营笔记', 'ok'); }
  };

  w.Views.competitor = Views.competitor;
})(window);
