/* asin竞品监控助手 · 页面
 * 三栏工作台：我的监控组 / 自家产品 × 竞品对照与详情 / 提醒设置 + 最新变化 + 飞书推送预览
 * 所有数字来自后端真实快照；未采集、采集失败、数据源不提供分别展示，不用 0 或「无」代替。
 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  Views.changes = Views.changes || {};

  const CM = {
    list: null, detail: null, activeId: '', tab: 'compare', loading: false, detailLoading: false,
    err: '', search: '', sort: 'recent', filter: '', period: 30, eventFilter: 'all', groupFilter: 'all',
    rpTab: 'rules'
  };
  w.CompetitorMonitor = CM;

  const TABS = [
    { key: 'compare', label: '商品对照' },
    { key: 'price', label: '价格趋势' },
    { key: 'listing', label: 'Listing 变动' },
    { key: 'keywords', label: '关键词监控' },
    { key: 'voc', label: '评论与 VOC' },
    { key: 'market', label: '市场情报' },
    { key: 'alerts', label: '提醒记录' }
  ];
  const STAT_CARDS = [
    { key: 'groups', label: '监控组数量', tone: 'purple', filter: '' },
    { key: 'competitors', label: '监控竞品数量', tone: 'blue', filter: '' },
    { key: 'keywords', label: '监控关键词数量', tone: 'teal', filter: '' },
    { key: 'changes', label: '今日市场变化', tone: 'orange', filter: 'all', tab: 'alerts' },
    { key: 'pricePromo', label: '价格及促销变化', tone: 'red', filter: 'price', tab: 'alerts' },
    { key: 'listing', label: 'Listing 变化', tone: 'indigo', filter: 'listing', tab: 'alerts' },
    { key: 'newProduct', label: '市场新品发现', tone: 'green', filter: 'newProduct', tab: 'market' }
  ];
  const RISK_TONE = { high: 'red', medium: 'orange', low: 'green', opportunity: 'purple', info: 'gray' };
  const DATA_TONE = { verified: '', computed: 'blue', empty: 'gray', missing: 'gray', unavailable: 'gray', failed: 'red', baseline: 'gray', info: 'gray' };

  function esc(x) { return App.esc(x); }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function money(v, cur) {
    if (v === null || v === undefined || v === '') return '—';
    const sym = cur === 'JPY' ? '¥' : '$';
    return sym + Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  function dt(x) { return x ? String(x).replace('T', ' ').slice(0, 16) : '—'; }
  function th(t) { return '<div class="cm-th">' + esc(t) + '</div>'; }
  function metricName(r) {
    if (!r) return '';
    if (r.metricLabel) return r.metricLabel;
    const t = arr(CM.detail && CM.detail.ruleTemplates).find(function (x) { return x.key === r.metric; });
    return (t && t.metric) || r.metric;
  }

  /* ---------------- 加载 ---------------- */
  async function loadList() {
    if (CM.loading) return;
    CM.loading = true;
    const r = await App.call('monitor.overview', {});
    CM.loading = false;
    if (!r || !r.ok) { CM.err = (r && r.error) || '加载失败'; App.renderIf('competitor-monitor'); return; }
    CM.err = '';
    CM.list = r;
    const ids = r.groups.map(function (g) { return g.id; });
    if (!CM.activeId || ids.indexOf(CM.activeId) < 0) CM.activeId = ids[0] || '';
    if (CM.activeId) await loadDetail(CM.activeId, true);
    App.renderIf('competitor-monitor');
    if (w.AgentBrief) w.AgentBrief.ensure('competitor-monitor');
  }
  async function loadDetail(id, quiet) {
    if (!id) { CM.detail = null; return; }
    CM.detailLoading = true;
    const r = await App.call('monitor.group.get', { id: id });
    CM.detailLoading = false;
    if (r && r.ok) CM.detail = r;
    else { CM.detail = null; if (!quiet) App.toast((r && r.error) || '读取监控组失败', 'error'); }
    if (w.AgentBrief) w.AgentBrief.setProject('competitor-monitor', id);
    App.renderIf('competitor-monitor');
  }
  function ensure() { if (!CM.list && !CM.loading) loadList(); }

  /* ---------------- 头部 ---------------- */
  function head() {
    const o = CM.list || {};
    const rep = o.report || {};
    const running = (o.groups || []).some(function (g) { return g.enabled; });
    return '<div class="cm-head">' +
      '<div class="cm-head-l">' +
      '<div class="cm-crumb">AI 助手中心 <i>›</i> asin竞品监控助手</div>' +
      '<h1 class="cm-title">asin竞品监控助手</h1>' +
      '<p class="cm-sub">持续追踪竞争对手动态，识别市场变化与运营机会，支持异常提醒与飞书推送</p>' +
      '</div>' +
      '<div class="cm-head-r">' +
      '<span class="cm-state ' + (running ? 'on' : 'off') + '"><i></i>' + (running ? '运行中' : '未启用监控组') + '</span>' +
      '<span class="cm-time">最近执行：<b>' + dt(rep.lastRunAt) + '</b></span>' +
      '<span class="cm-time">下次执行：<b>' + (rep.nextRunAt ? dt(rep.nextRunAt) : '未开启自动执行') + '</b></span>' +
      '<button class="btn sm" data-act="cm.settings">监控配置</button>' +
      '<button class="btn sm primary" data-act="cm.collect" id="cmRun">立即执行</button>' +
      '<button class="btn sm" data-act="cm.new">＋ 新建监控组</button>' +
      '</div></div>';
  }

  function stats() {
    const st = (CM.list && CM.list.stats) || {};
    return '<div class="cm-stats">' + STAT_CARDS.map(function (c) {
      const on = CM.filter === c.filter && c.filter;
      return '<button class="cm-stat tone-' + c.tone + (on ? ' on' : '') + '" data-act="cm.stat" data-filter="' + esc(c.filter) + '" data-tab="' + esc(c.tab || '') + '">' +
        '<span class="cm-stat-v">' + (st[c.key] === undefined ? 0 : st[c.key]) + '</span>' +
        '<span class="cm-stat-l">' + esc(c.label) + '</span>' +
        '</button>';
    }).join('') + '</div>';
  }

  /* ---------------- 左栏：监控组 ---------------- */
  function productAvatar(g, cls) {
    return g.image ? '<img class="' + (cls || 'cm-ava') + '" src="' + esc(g.image) + '" alt="" />'
      : '<span class="' + (cls || 'cm-ava') + ' ph">' + esc(String(g.title || g.name || '?').slice(0, 2)) + '</span>';
  }
  function groupList() {
    const groups = arr(CM.list && CM.list.groups).filter(function (g) {
      if (CM.search && (g.name + g.ownAsin + g.siteName).toLowerCase().indexOf(CM.search.toLowerCase()) < 0) return false;
      if (CM.groupFilter === 'paused' && g.enabled) return false;
      if (CM.groupFilter === 'alert' && !g.unread) return false;
      return true;
    }).sort(function (a, b) {
      if (CM.sort === 'name') return String(a.name).localeCompare(String(b.name));
      if (CM.sort === 'unread') return b.unread - a.unread;
      return String(b.lastRunAt || b.createdAt || '').localeCompare(String(a.lastRunAt || a.createdAt || ''));
    });
    return '<aside class="card cm-panel cm-left">' +
      '<div class="cm-panel-h"><span class="cm-panel-t">我的监控组 <em>' + arr(CM.list && CM.list.groups).length + '</em></span>' +
      '<button class="cm-plus" data-act="cm.new" title="新建监控组">＋</button></div>' +
      '<div class="cm-left-tools">' +
      '<input class="input cm-search" data-field="cmSearch" placeholder="搜索监控组 / ASIN" value="' + esc(CM.search) + '" />' +
      '<select class="cm-mini-sel" data-field="cmSort">' +
      [['recent', '最近执行'], ['unread', '未读优先'], ['name', '名称']].map(function (x) {
        return '<option value="' + x[0] + '"' + (CM.sort === x[0] ? ' selected' : '') + '>' + x[1] + '</option>';
      }).join('') + '</select></div>' +
      '<div class="cm-left-tools">' +
      '<select class="cm-mini-sel grow" data-field="cmGroupFilter">' +
      [['all', '全部状态'], ['alert', '有待处理'], ['paused', '已暂停']].map(function (x) {
        return '<option value="' + x[0] + '"' + (CM.groupFilter === x[0] ? ' selected' : '') + '>' + x[1] + '</option>';
      }).join('') + '</select></div>' +
      '<div class="cm-group-list">' + (groups.length ? groups.map(function (g) {
        const on = g.id === CM.activeId;
        return '<button class="cm-group' + (on ? ' on' : '') + '" data-act="cm.pick" data-id="' + esc(g.id) + '">' +
          productAvatar(g, 'cm-ava sm') +
          '<div class="cm-group-b"><div class="cm-group-t">' + esc(g.name) + (g.demo ? '<span class="cm-mini">演示</span>' : '') + '</div>' +
          '<div class="cm-group-s">' + esc(g.siteName) + ' · ' + g.competitorCount + ' 个竞品 · ' + g.keywordCount + ' 个关键词</div>' +
          '<div class="cm-group-f"><span class="cm-dot ' + (g.enabled ? 'on' : 'off') + '"></span>' +
          (g.lastRunAt ? ('最近 ' + esc(String(g.lastRunAt).slice(5, 10))) : '待执行') +
          (g.unread ? '<b class="cm-unread">' + g.unread + ' 未处理</b>' : '') + '</div></div>' +
          '</button>';
      }).join('') : '<div class="cm-empty-s">' + (arr(CM.list && CM.list.groups).length ? '没有符合条件的监控组' : '还没有监控组，点「新建监控组」开始') + '</div>') +
      '</div></aside>';
  }

  /* ---------------- 中栏：产品头 + tabs ---------------- */
  function ownHead() {
    const d = CM.detail;
    if (!d) return '';
    const o = d.own, g = d.group;
    const evs = arr(d.events);
    const risk = evs.some(function (e) { return e.risk === 'high'; }) ? 'high' : evs.some(function (e) { return e.risk === 'medium'; }) ? 'medium' : '';
    return '<div class="cm-product">' +
      (o.image ? '<img class="cm-pimg" src="' + esc(o.image) + '" alt="" />' : '<div class="cm-pimg ph">' + esc(String(o.title || '?').slice(0, 2)) + '</div>') +
      '<div class="cm-pinfo"><div class="cm-pname">' + esc(o.title) + (risk ? ' <span class="cm-risk ' + risk + '">' + (risk === 'high' ? '高风险' : '中风险') + '</span>' : '') + '</div>' +
      '<div class="cm-psub">SKU：' + esc(o.sku || '—') + ' · ASIN：' + esc(o.asin) + ' · 店铺：' + esc(g.shop || '未设置') + '</div>' +
      '<div class="cm-ptags"><span class="cm-tag">' + esc(g.siteName) + '</span><span class="cm-tag">' + esc(g.purpose || '核心竞品组') + '</span>' +
      '<span class="cm-tag">类目：' + esc(o.brand || '未获取') + '</span></div></div>' +
      '<div class="cm-pkpis">' +
      kpi('当前售价', money(o.price, o.currency), '') +
      kpi('近 7 天销量', '—', '未接入') +
      kpi('BSR', o.bsr === null ? '—' : '#' + o.bsr, '') +
      kpi('评分', o.stars === null ? '—' : o.stars, o.ratings === null ? '' : '(' + o.ratings + ')') +
      '</div><div class="cm-pmeta">最近采集<br /><b>' + dt(o.collectedAt) + '</b></div></div>';
  }
  function kpi(label, value, sub) {
    return '<div class="cm-kpi"><span>' + esc(label) + '</span><b>' + esc(value) + '</b><i>' + esc(sub) + '</i></div>';
  }
  function tabs() {
    const d = CM.detail;
    const counts = d ? {
      alerts: arr(d.events).filter(function (e) { return e.status === '待处理'; }).length,
      listing: arr(d.listing).reduce(function (a, x) { return a + arr(x.events).length; }, 0),
      keywords: arr(d.keywords && d.keywords.rows).length
    } : {};
    return '<div class="cm-tabs">' + TABS.map(function (t) {
      return '<button class="cm-tab' + (CM.tab === t.key ? ' on' : '') + '" data-act="cm.tab" data-tab="' + t.key + '">' +
        esc(t.label) + (counts[t.key] ? '<em>' + counts[t.key] + '</em>' : '') + '</button>';
    }).join('') + '</div>';
  }

  /* ---------------- Tab：商品对照 ---------------- */
  function compareTab() {
    const d = CM.detail;
    if (!d) return '';
    const cols = [d.own].concat(arr(d.competitors));
    const headCells = cols.map(function (c, i) {
      const own = i === 0;
      return '<th class="cm-col' + (own ? ' own' : '') + '">' +
        '<div class="cm-ch">' + (c.image ? '<img src="' + esc(c.image) + '" alt="" />' : '<span class="cm-chph">' + esc(String(c.title || '?').slice(0, 1)) + '</span>') +
        '<div><b>' + esc(own ? '自家产品' : (c.type || '竞品')) + '</b>' +
        '<span>' + esc(String(c.title || '未采集').slice(0, 26)) + '</span>' +
        '<em>' + esc(c.asin) + '</em></div></div></th>';
    }).join('');
    const rows = [];
    arr(d.matrix).forEach(function (group) {
      rows.push('<tr class="cm-mgroup"><td colspan="' + (cols.length + 1) + '">' + esc(group.title) + '</td></tr>');
      arr(group.rows).forEach(function (r) {
        rows.push('<tr><th class="cm-mlabel">' + esc(r.label) + '</th>' + arr(r.cells).map(function (cell) {
          const tone = DATA_TONE[cell.status] || '';
          let inner;
          if (cell.extra && cell.extra.asin && (r.key === 'asin' || r.key === 'url')) {
            inner = '<a class="asin-link" href="' + esc(App.asinUrl(cell.extra.asin, d.group.site, cell.extra.url)) + '" target="_blank" rel="noopener noreferrer">' + esc(String(cell.value || '')) + ' ↗</a>';
          } else if (cell.extra && cell.extra.image !== undefined) {
            inner = cell.extra.image ? '<img class="cm-tdimg" src="' + esc(cell.extra.image) + '" alt="" />' : '<span class="cm-na">未采集</span>';
          } else {
            inner = '<span class="cm-v ' + tone + '">' + esc(String(cell.value === null || cell.value === undefined ? '—' : cell.value)) + '</span>';
          }
          return '<td class="' + (cell.changed ? 'cm-changed' : '') + '"' + (cell.changed ? ' title="最近一次采集发现变化，点开对应事件查看详情"' : '') + '>' + inner +
            (cell.extra && cell.extra.note ? '<i class="cm-cellnote">' + esc(cell.extra.note) + '</i>' : '') + '</td>';
        }).join('') + '</tr>');
      });
    });
    return '<div class="card cm-panel"><div class="cm-panel-h"><span class="cm-panel-t">商品对照矩阵</span>' +
      '<span class="cm-hint">' + cols.length + ' 个商品 · 变化单元格高亮</span>' +
      '<div class="cm-panel-tools"><button class="btn sm" data-act="cm.export">↓ 导出 Excel(CSV)</button>' +
      '<button class="btn sm" data-act="cm.competitor.add">＋ 添加竞品</button></div></div>' +
      '<div class="cm-matrix-wrap"><table class="cm-matrix"><thead><tr><th class="cm-mlabel">对照指标</th>' + headCells + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>' +
      '<div class="cm-hintline">说明：售价、会员价、Coupon、Deal、BSR、评分均来自西柚 MCP 真实返回；「—」表示已确认无该优惠，「未采集 / 数据源不提供」分别标注。参考到手价按 Coupon 计算，会员价与券是否叠加未验证，未相加。</div></div>';
  }

  /* ---------------- Tab：价格趋势 ---------------- */
  function chart() {
    const d = CM.detail;
    const ps = d && d.priceSeries;
    if (!ps) return '';
    const days = Number(CM.period) || 30;
    const cutoff = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    const series = arr(ps.series).map(function (s) {
      return Object.assign({}, s, { points: arr(s.points).filter(function (p) { return p.date >= cutoff; }) });
    });
    const all = series.reduce(function (a, s) { return a.concat(arr(s.points)); }, []);
    const chartHead = '<div class="cm-chart-h"><div class="cm-chart-t">价格趋势（' + days + ' 天）</div>' +
      '<div class="cm-seg">' + [7, 14, 30, 90].map(function (n) {
        return '<button class="' + (CM.period === n ? 'on' : '') + '" data-act="cm.period" data-days="' + n + '">' + n + ' 天</button>';
      }).join('') + '</div></div>';
    if (!all.length) return '<div class="cm-chart">' + chartHead +
      '<div class="cm-empty">所选周期内没有价格历史。执行一次真实采集后才有价格点；首次采集只建立一个点，不能画出趋势。</div></div>';
    const prices = all.map(function (p) { return p.price; }).filter(function (x) { return x !== null; });
    const min = Math.min.apply(null, prices), max = Math.max.apply(null, prices);
    const wd = 640, ht = 220, pad = 34;
    const dates = Array.from(new Set(all.map(function (p) { return p.date; }))).sort();
    const x = function (date) { return dates.length <= 1 ? wd / 2 : pad + (wd - pad * 2) * (dates.indexOf(date) / (dates.length - 1)); };
    const y = function (v) { return max === min ? ht / 2 : pad + (ht - pad * 2) * (1 - (v - min) / (max - min)); };
    const colors = ['#6C5CE7', '#0EA5E9', '#F59E0B', '#EF4444', '#10B981'];
    const lines = series.map(function (s, i) {
      const pts = arr(s.points).filter(function (p) { return p.price !== null; });
      if (!pts.length) return '';
      const poly = pts.map(function (p) { return x(p.date) + ',' + y(p.price); }).join(' ');
      return '<polyline points="' + poly + '" fill="none" stroke="' + colors[i % 5] + '" stroke-width="2" />' +
        pts.map(function (p) { return '<circle cx="' + x(p.date) + '" cy="' + y(p.price) + '" r="2.6" fill="' + colors[i % 5] + '" />'; }).join('');
    }).join('');
    const marks = arr(ps.events).filter(function (e) {
      return dates.indexOf(String(e.at).slice(0, 10)) >= 0 && ['price', 'member', 'coupon', 'deal'].indexOf(e.type) >= 0;
    }).map(function (e) {
      const s = series.find(function (x2) { return x2.asin === e.asin; });
      const p = s && arr(s.points).find(function (p2) { return p2.date === String(e.at).slice(0, 10); });
      if (!p || p.price === null) return '';
      return '<circle class="cm-mark" cx="' + x(p.date) + '" cy="' + y(p.price) + '" r="5" fill="#fff" stroke="#EF4444" stroke-width="2"><title>' + esc(e.text) + '</title></circle>';
    }).join('');
    const legend = series.map(function (s, i) {
      return '<span class="cm-lg"><i style="background:' + colors[i % 5] + '"></i>' + esc(s.role === 'own' ? '自家' : '竞品') + ' ' + esc(s.asin) +
        (arr(s.points).length ? '（' + arr(s.points).length + ' 点）' : '（无数据）') + '</span>';
    }).join('');
    return '<div class="cm-chart">' + chartHead +
      '<svg viewBox="0 0 ' + wd + ' ' + ht + '" class="cm-svg">' +
      '<line x1="' + pad + '" y1="' + (ht - pad) + '" x2="' + (wd - pad) + '" y2="' + (ht - pad) + '" stroke="#E7E8F0" />' +
      '<line x1="' + pad + '" y1="' + pad + '" x2="' + pad + '" y2="' + (ht - pad) + '" stroke="#E7E8F0" />' +
      lines + marks +
      '<text x="' + pad + '" y="' + (pad - 8) + '" class="cm-axis">' + money(max, 'JPY') + '</text>' +
      '<text x="' + pad + '" y="' + (ht - pad + 16) + '" class="cm-axis">' + money(min, 'JPY') + '</text>' +
      '</svg>' +
      '<div class="cm-legend">' + legend + '</div></div>';
  }
  function priceTab() {
    const d = CM.detail;
    if (!d) return '';
    const evs = arr(d.priceSeries && d.priceSeries.events);
    const cards = evs.slice(0, 6).map(function (e) { return impactMini(e); }).join('');
    return '<div class="card cm-panel">' + chart() +
      '<div class="cm-note">价格与促销事件的判定：与同站点上一次有效快照比较，售价涨跌 ≥5%、会员价新增/取消/变化、Coupon 或 Deal 变化才生成事件；首次采集只建立基线。</div>' +
      '<div class="cm-section-t">价格与促销变化记录</div>' +
      (cards || '<div class="cm-empty-s">暂无价格/促销变化。执行采集后，达到规则阈值的变化会出现在这里。</div>') +
      '</div>';
  }
  function impactMini(e) {
    return '<div class="cm-imp" data-act="cm.event.open" data-id="' + esc(e.id || '') + '" data-eid="' + esc(e.id) + '">' +
      '<div class="cm-imp-h"><b>' + esc(e.label || '变化') + '</b><span class="cm-risk ' + (e.risk || 'info') + '">' + esc(e.riskLabel || '普通信息') + '</span></div>' +
      '<div class="cm-imp-t">' + esc(e.text || '') + '</div>' +
      '<div class="cm-imp-f">' + esc(e.competitor || '') + ' · ' + dt(e.at) + '</div></div>';
  }

  /* ---------------- Tab：Listing 变动 ---------------- */
  function listingTab() {
    const d = CM.detail;
    if (!d) return '';
    const blocks = arr(d.listing).map(function (x) {
      const vs = arr(x.versions);
      const latest = vs[0], prev = vs[1];
      const evs = arr(x.events).slice(0, 4);
      let diff = '';
      if (latest && prev) {
        diff = '<div class="cm-diff">' +
          diffRow('标题', prev.title, latest.title) +
          diffRow('五点描述', arr(prev.bullets).join('\n'), arr(latest.bullets).join('\n')) +
          (prev.image !== latest.image ? '<div class="cm-diff-row"><span>主图</span><div class="cm-imgcmp"><img src="' + esc(prev.image || '') + '" alt="" /><i>→</i><img src="' + esc(latest.image || '') + '" alt="" /></div></div>' : '') +
          '</div>';
      } else if (latest) {
        diff = '<div class="cm-empty-s">已建立 1 个 Listing 版本（' + dt(latest.capturedAt) + '）。至少两次采集后才能做版本对比。</div>';
      } else {
        diff = '<div class="cm-empty-s">还没有 Listing 快照。执行一次采集即可建立基线。</div>';
      }
      const lastE = evs[0];
      return '<div class="cm-lblock">' +
        '<div class="cm-lblock-h"><div><b>' + esc(x.role === 'own' ? '自家产品' : '竞品') + ' · ' + esc(x.asin) + '</b>' +
        '<span>' + (vs.length ? ('最新版本 ' + dt(latest.capturedAt)) : '未采集') + '</span></div>' +
        (x.role !== 'own' ? '<button class="btn sm" data-act="cm.task" data-agent="listing" data-eid="' + esc(lastE ? lastE.id : '') + '">创建 Listing 诊断任务</button>' : '') +
        '</div>' + diff +
        (evs.length ? '<div class="cm-levents">' + evs.map(function (e) {
          return '<button class="cm-lev" data-act="cm.event.open" data-eid="' + esc(e.id) + '"><b>' + esc(e.label) + '</b>' +
            '<span>' + esc((e.change || {}).text || '') + '</span><em>' + dt(e.at) + '</em></button>';
        }).join('') + '</div>' : '') +
        (lastE && lastE.impact ? '<div class="cm-lana"><b>助手分析：</b>' + esc(arr(lastE.impact.inferred)[0] || '') +
          '<div class="cm-hint">' + esc(arr(lastE.impact.missing).slice(0, 1).join('；')) + '</div></div>' : '') +
        '</div>';
    }).join('');
    return '<div class="card cm-panel"><div class="cm-panel-h"><span class="cm-panel-t">Listing 历史版本与差异</span>' +
      '<span class="cm-hint">标题 / 五点 / 主图 · 每次采集与上一次有效快照比较</span></div>' +
      (blocks || '<div class="cm-empty">该监控组还没有采集记录。执行一次采集后建立首个 Listing 版本。</div>') +
      '<div class="cm-hintline">Listing 修改与销量变化之间没有已证实的因果关系。助手只提炼「竞品强化了哪些卖点」与「自家是否内容不足」，不把修改直接当作销量变化的原因。</div></div>';
  }
  function diffRow(label, a, b) {
    if (String(a || '') === String(b || '')) {
      return '<div class="cm-diff-row"><span>' + esc(label) + '</span><div class="cm-same">无变化</div></div>';
    }
    return '<div class="cm-diff-row"><span>' + esc(label) + '</span><div class="cm-diff-c">' +
      '<div class="cm-before">' + esc(String(a || '（空）').slice(0, 400)) + '</div>' +
      '<div class="cm-after">' + esc(String(b || '（空）').slice(0, 400)) + '</div></div></div>';
  }

  /* ---------------- Tab：关键词 ---------------- */
  function keywordTab() {
    const d = CM.detail;
    if (!d) return '';
    const k = d.keywords || { rows: [], cols: [] };
    const cols = arr(k.cols);
    if (!arr(k.rows).length) {
      return '<div class="card cm-panel"><div class="cm-empty">还没有监控关键词。点「添加关键词」录入，或从企业关键词库导入。</div>' +
        '<div class="cm-empty-b"><button class="btn sm primary" data-act="cm.keywords.edit">添加关键词</button></div></div>';
    }
    const head = '<tr><th class="cm-mlabel">关键词</th>' + cols.map(function (c) {
      return '<th class="' + (c.role === 'own' ? 'cm-col own' : '') + '">' + esc(c.role === 'own' ? '自家产品' : c.asin) + '</th>';
    }).join('') + '</tr>';
    const rows = arr(k.rows).map(function (r) {
      return '<tr><th class="cm-mlabel">' + esc(r.term) + (r.core ? '<span class="cm-mini">核心</span>' : '') + '</th>' +
        arr(r.ranks).map(function (x) {
          if (x.status === 'not_collected') return '<td><span class="cm-v gray">未采集</span></td>';
          if (x.status === 'not_in_top50') return '<td><span class="cm-v gray">未进入采集范围</span></td>';
          const rankCell = x.organic === null
            ? '<span class="cm-v gray">自然位未返回位次</span>'
            : ((x.role === 'own' ? '<b class="cm-rank">#' + x.organic + '</b>' : '#' + x.organic));
          const d2 = x.delta;
          const adText = x.ad !== null && x.ad !== undefined ? ('SP 广告位 #' + x.ad) : 'SP 广告位未出现';
          const sbText = x.sb !== null && x.sb !== undefined ? (' · 品牌位 #' + x.sb) : '';
          return '<td>' + rankCell +
            (d2 ? '<i class="cm-delta ' + (d2 > 0 ? 'down' : 'up') + '">' + (d2 > 0 ? '↓' : '↑') + Math.abs(d2) + '</i>' : '') +
            '<div class="cm-ad">' + esc(adText + sbText) + '</div></td>';
        }).join('') + '</tr>';
    }).join('');
    return '<div class="card cm-panel"><div class="cm-panel-h"><span class="cm-panel-t">关键词排名对照</span>' +
      '<span class="cm-hint">自然排名越小越靠前 · 未采集/未获取分别标注</span>' +
      '<div class="cm-panel-tools"><button class="btn sm" data-act="cm.keywords.collect">采集排名</button>' +
      '<button class="btn sm" data-act="cm.keywords.edit">管理关键词</button></div></div>' +
      '<div class="tbl-wrap"><table class="tbl cm-kwtbl"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table></div>' +
      '<div class="cm-hintline">' + esc(k.note || '') + '</div>' +
      (!k.collected ? '<div class="cm-note">该监控组尚未采集关键词排名。点「采集排名」会真实调用 get_asin_keywords（消耗 credits）。</div>' : '') + '</div>';
  }

  /* ---------------- Tab：VOC ---------------- */
  function vocTab() {
    const d = CM.detail;
    if (!d) return '';
    const v = d.voc || {};
    const cards = [Object.assign({ role: 'own' }, v.own || {})].concat(arr(v.competitors).map(function (x) { return Object.assign({ role: 'competitor' }, x); }));
    return '<div class="card cm-panel"><div class="cm-panel-h"><span class="cm-panel-t">评分与评论数量</span>' +
      '<span class="cm-hint">来自真实快照 · 评论明细未接入</span></div>' +
      '<div class="cm-voc">' + cards.map(function (c) {
        return '<div class="cm-vocc' + (c.role === 'own' ? ' own' : '') + '">' +
          '<div class="cm-vocc-t">' + esc(c.role === 'own' ? '自家产品' : c.asin) + '</div>' +
          '<div class="cm-vocc-v">' + (c.stars === null ? '—' : c.stars) + '<i>/5</i></div>' +
          '<div class="cm-vocc-s">' + (c.ratings === null ? '未采集' : (c.ratings + ' 条评论')) + '</div>' +
          '<div class="cm-vocc-d">' + (c.ratingDelta === null || c.ratingDelta === undefined ? '暂无对比' :
            ('较首次采集 ' + (c.ratingDelta > 0 ? '+' : '') + c.ratingDelta + ' 条' +
              (c.starDelta === null || c.starDelta === undefined ? '' : '，评分 ' + (c.starDelta > 0 ? '+' : '') + c.starDelta))) + '</div>' +
          '</div>';
      }).join('') + '</div>' +
      '<div class="cm-note warn">' + esc(v.note || '') + '</div>' +
      '<div class="cm-sec"><b>可确认的结论</b><ul class="cm-ul">' +
      '<li>评分与评论数量为真实采集值，可对比变化趋势。</li>' +
      '<li>竞品评分变化只能说明口碑波动，无法据此确认具体产品缺陷或购买原因。</li>' +
      '<li>要生成痛点和购买原因分析，需要接入评论明细数据源（当前未接入，不生成任何评论内容）。</li></ul></div>' +
      '</div>';
  }

  /* ---------------- Tab：市场情报 ---------------- */
  function marketTab() {
    const d = CM.detail;
    if (!d) return '';
    const m = d.market || {};
    return '<div class="card cm-panel"><div class="cm-panel-h"><span class="cm-panel-t">市场价格带与品牌格局</span>' +
      '<span class="cm-hint">由当前监控组真实竞品价格计算</span></div>' +
      '<div class="cm-market">' +
      '<div class="cm-mbox"><b>价格带分布</b>' + (arr(m.priceBands).length ? arr(m.priceBands).map(function (x) {
        return '<div class="cm-bar"><span>' + esc(x.band) + '</span><i style="width:' + Math.max(8, x.count * 26) + 'px"></i><em>' + x.count + ' 个</em></div>';
      }).join('') : '<div class="cm-empty-s">暂无竞品价格</div>') + '</div>' +
      '<div class="cm-mbox"><b>品牌竞争格局</b>' + (arr(m.brands).length ? arr(m.brands).map(function (x) {
        return '<div class="cm-bar"><span>' + esc(x.brand) + '</span><i style="width:' + Math.max(8, x.count * 26) + 'px"></i><em>' + x.count + ' 个</em></div>';
      }).join('') : '<div class="cm-empty-s">暂无品牌信息</div>') + '</div></div>' +
      '<div class="cm-sec"><b>市场新品发现</b><div class="cm-note">' + esc(m.note || '') + '</div></div>' +
      '<div class="cm-sec"><b>潜在竞品</b>' +
      (arr(m.candidates).length ? arr(m.candidates).map(function (c) {
        return '<div class="cm-cand"><b>' + esc(c.title || c.asin) + '</b><span>相关度 ' + esc(c.relevance || '—') + '</span>' +
          '<button class="btn sm" data-act="cm.candidate.add" data-asin="' + esc(c.asin) + '">加入监控组</button></div>';
      }).join('') : '<div class="cm-empty-s">暂无候选竞品。可点「手动扫描」尝试类目榜单（日本站不支持），或手动添加竞品 ASIN。</div>') +
      '<div class="cm-empty-b"><button class="btn sm" data-act="cm.market.scan">手动扫描类目</button>' +
      '<button class="btn sm" data-act="cm.competitor.add">手动添加竞品</button></div></div></div>';
  }

  /* ---------------- Tab：提醒记录 ---------------- */
  function alertsTab() {
    const d = CM.detail;
    if (!d) return '';
    let evs = arr(d.events);
    if (CM.eventFilter !== 'all') {
      const map = { price: ['price', 'member', 'coupon', 'deal'], listing: ['title', 'bullets', 'mainImage'], keyword: ['keyword'], rating: ['rating'], bsr: ['bsr'] };
      const keys = map[CM.eventFilter] || [CM.eventFilter];
      evs = evs.filter(function (e) { return keys.indexOf(e.type) >= 0; });
    }
    return '<div class="card cm-panel"><div class="cm-panel-h"><span class="cm-panel-t">提醒记录 <em>' + evs.length + '</em></span>' +
      '<div class="cm-panel-tools"><select class="cm-mini-sel" data-field="cmEventFilter">' +
      [['all', '全部变化'], ['price', '价格/促销'], ['listing', 'Listing'], ['keyword', '关键词'], ['rating', '评分'], ['bsr', 'BSR']].map(function (x) {
        return '<option value="' + x[0] + '"' + (CM.eventFilter === x[0] ? ' selected' : '') + '>' + x[1] + '</option>';
      }).join('') + '</select>' +
      '<button class="btn sm" data-act="cm.report">查看详细报告</button></div></div>' +
      (evs.length ? '<div class="tbl-wrap"><table class="tbl cm-evtbl"><thead><tr>' +
        '<th>变化时间</th><th>竞品</th><th>变化类型</th><th>变化内容</th><th>风险</th><th>状态</th><th>操作</th></tr></thead><tbody>' +
        evs.map(function (e) {
          return '<tr><td>' + dt(e.at) + '</td><td>' + esc(e.competitor || e.ownAsin) + '</td>' +
            '<td>' + esc(e.label) + '</td><td>' + esc((e.change || {}).text || '') + '</td>' +
            '<td><span class="cm-risk ' + (e.risk || 'info') + '">' + esc(e.riskLabel || '普通信息') + '</span></td>' +
            '<td>' + App.badge(e.status || '待处理', e.status === '已处理' ? 'green' : e.status === '已忽略' ? 'gray' : 'orange') + '</td>' +
            '<td><button class="btn sm" data-act="cm.event.open" data-eid="' + esc(e.id) + '">详情</button></td></tr>';
        }).join('') + '</tbody></table></div>' :
        '<div class="cm-empty">该筛选条件下暂无提醒记录。执行采集后，达到规则阈值的变化会出现在这里。首次采集只建立基线。</div>') +
      '</div>';
  }

  /* ---------------- 右栏 ---------------- */
  function rightPanel() {
    const d = CM.detail;
    const rules = arr(d && d.rules);
    const notes = arr(d && d.notifications);
    const evs = arr(d && d.events);
    const card = d && (d.latestCard || null);
    const t = CM.rpTab || 'rules';
    const TABS = [['rules', '监控提醒设置'], ['changes', '最新变化']];
    return '<aside class="cm-right">' +
      '<div class="card cm-panel"><div class="cm-panel-h"><span class="cm-panel-t">' +
      esc((TABS.find(function (x) { return x[0] === t; }) || TABS[0])[1]) + '</span>' +
      (t === 'rules' ? '<button class="cm-link" data-act="cm.rules.manage">查看全部规则 ›</button>' : '') + '</div>' +
      '<div class="cm-rp-tabs">' + TABS.map(function (x) {
        return '<button class="cm-rp-tab' + (t === x[0] ? ' on' : '') + '" data-act="cm.rp.tab" data-tab="' + x[0] + '">' +
          (x[0] === 'rules' ? '规则' : '最新变化') + '</button>';
      }).join('') + '</div>' +
      (t === 'rules' ? rulesPane(rules) : changesPane(evs)) +
      '</div>' +
      /* 飞书推送始终保留在右栏底部，不藏在 Tab 里 */
      '<div class="card cm-panel cm-feishu"><div class="cm-panel-h"><span class="cm-panel-t">飞书推送预览</span>' +
      '<span class="cm-office ' + (d && d.office && d.office.connected ? 'on' : 'off') + '">' +
      (d && d.office && d.office.connected ? '已连接' : '未连接') + '</span></div>' +
      pushPane(d, notes, card) + '</div>' +
      '</aside>';
  }

  function rulesPane(rules) {
    return '<div class="cm-rules">' + (rules.length ? rules.slice(0, 7).map(function (r) {
      return '<div class="cm-rule">' +
        '<div class="cm-rule-b"><b>' + esc(metricName(r)) + '</b><span>' + esc(r.condition) + '</span>' +
        '<em>' + esc(r.push === 'instant' ? '立即推送' : r.push === 'daily' ? '每日汇总' : r.push === 'weekly' ? '每周汇总' : '不推送') + '</em></div>' +
        '<label class="cm-switch"><input type="checkbox" data-act="cm.rule.toggle" data-id="' + esc(r.id) + '"' + (r.enabled !== false ? ' checked' : '') + ' /><i></i></label>' +
        '</div>';
    }).join('') : '<div class="cm-empty-s">该监控组还没有规则，新建监控组会自动带入 13 条默认模板。</div>') + '</div>' +
      '<div class="cm-rule-foot"><button class="btn sm" data-act="cm.rule.new">＋ 新增规则</button>' +
      '<button class="btn sm ghost" data-act="cm.rule.copy">复制到其他监控组</button></div>';
  }

  function changesPane(evs) {
    return '<div class="cm-changes">' + (evs.length ? evs.slice(0, 8).map(function (e) {
      return '<button class="cm-change" data-act="cm.event.open" data-eid="' + esc(e.id) + '">' +
        '<div class="cm-change-h"><b>' + esc(e.label) + ' · ' + esc(e.competitor || e.ownAsin) + '</b><span>' + dt(e.at).slice(5) + '</span></div>' +
        '<div class="cm-change-t">' + esc((e.change || {}).text || '') + '</div>' +
        '<span class="cm-risk ' + (e.risk || 'info') + '">' + esc(e.riskLabel || '普通信息') + '</span></button>';
    }).join('') : '<div class="cm-empty-s">暂无变化。执行采集后，达到规则阈值的变化会推送给我。</div>') + '</div>';
  }

  function pushPane(d, notes, card) {
    return '<div class="cm-feishu-note">' + esc(d && d.office && d.office.connected
      ? (d.office.note || '已连接：推送会真实调用群机器人接口。')
      : '未连接：不会真实发送。' + ((d && d.office && d.office.note) || '') ) + '</div>' +
      (card ? feishuCard(card, notes[0]) : '<div class="cm-empty-s">还没有可预览的消息。执行采集并产生变化后，这里会用真实数据生成飞书卡片。</div>') +
      '<div class="cm-feishu-foot">' +
      '<button class="btn sm" data-act="cm.testPush">测试推送</button>' +
      '<button class="btn sm primary" data-act="cm.push" data-id="' + esc(notes.length ? notes[0].id : '') + '">推送到飞书</button>' +
      '</div>';
  }

  function feishuCard(card, note) {
    return '<div class="cm-card">' +
      '<div class="cm-card-h"><span class="cm-card-logo">竞</span><div><b>' + esc(card.title) + '</b>' +
      '<span>' + esc(card.agent) + ' · ' + dt(card.generatedAt) + '</span></div>' +
      (note ? '<i class="cm-card-status ' + (note.status === '待推送' ? 'wait' : 'sent') + '">' + esc(note.status) + '</i>' : '') + '</div>' +
      '<div class="cm-card-sum">' + esc(card.summary).replace(/\n/g, '<br />') + '</div>' +
      arr(card.sections).map(function (s) {
        return '<div class="cm-card-sec"><b>' + esc(s.title) + '</b>' + arr(s.items).map(function (x) {
          return '<div class="cm-card-li">' + esc(x) + '</div>';
        }).join('') + '</div>';
      }).join('') +
      '<div class="cm-card-actions">' + arr(card.actions).slice(0, 3).map(function (a, i) {
        return '<span class="cm-card-act' + (i === 0 ? ' primary' : '') + '">' + esc(a) + '</span>';
      }).join('') + '</div>' +
      '<div class="cm-card-tip">卡片由真实监控事件生成；快捷交互需要飞书应用事件回调，当前未配置，点按不会在飞书内执行。</div>' +
      '</div>';
  }

  /* ---------------- 视图 ---------------- */
  Views['competitor-monitor'] = function () {
    if (!CM.list) {
      return head() + '<div class="card"><div class="empty">' + (CM.err ? ('读取监控数据失败：' + esc(CM.err)) : '正在读取监控组…') + '</div></div>';
    }
    /* 右侧常驻对话面板（可收起），替代原来的摘要卡。
       注意：不传 steps —— 工作流进度只在真实执行时由对话流程浮现，
       以前这里硬编码了「数据采集 done / 影响分析 running」这类假进度，
       页面一打开就永远显示 60%，属于摆设。 */
    const panel = w.AgentPanel ? w.AgentPanel.render({
      view: 'competitor-monitor',
      name: 'asin竞品监控 Agent',
      role: '竞品变化监控与竞争影响分析',
      avatar: '竞',
      hint: '我会盯着 ' + (CM.list ? arr(CM.list.groups).length : 0) + ' 个监控组的价格、促销与 Listing 变化，有异常直接告诉你。',
      askHint: '例如：B0XXXXXXXX 最近改了什么？',
      quick: ['检查我的所有竞品今天有没有变化', '有哪些竞品最近降价了？',
        '这个竞品改过哪些 Listing 内容？', '竞品变化对我的产品有什么影响？']
    }) : '';
    if (!arr(CM.list.groups).length) {
      return '<div class="ap-layout"><div class="ap-layout-main">' + head() + stats() + emptyState() + '</div>' + panel + '</div>';
    }
    let body;
    if (!CM.detail) body = '<div class="card cm-panel"><div class="empty">正在读取监控组详情…</div></div>';
    else if (CM.tab === 'price') body = priceTab();
    else if (CM.tab === 'listing') body = listingTab();
    else if (CM.tab === 'keywords') body = keywordTab();
    else if (CM.tab === 'voc') body = vocTab();
    else if (CM.tab === 'market') body = marketTab();
    else if (CM.tab === 'alerts') body = alertsTab();
    else body = compareTab();

    return '<div class="ap-layout">' +
      '<div class="ap-layout-main">' + head() + stats() +
      '<div class="cm-workspace">' + groupList() +
      '<section class="cm-center">' + (CM.detail ? ownHead() + tabs() : '') + body + '</section>' +
      '</div>' +
      /* 右信息栏放在主内容下方（宽屏时由 CSS 提回右侧），避免挤占对照表宽度 */
      '<div class="cm-right-wrap">' + rightPanel() + '</div>' +
      '</div>' + panel + '</div>';
  };
  Views.bind['competitor-monitor'] = function () { ensure(); };

  function emptyState() {
    return '<div class="card cm-empty-big"><div class="cm-empty-t">还没有竞品监控组</div>' +
      '<div class="cm-empty-p">以自家产品为中心建立监控组，添加竞品 ASIN 后，我会按规则持续追踪价格、促销、Listing、关键词和评分变化，并分析对自家产品的影响。' +
      '数据只有在执行采集时才真实获取，不会预填演示数值。</div>' +
      '<div class="cm-empty-b"><button class="btn primary" data-act="cm.new">＋ 新建监控组</button>' +
      '<button class="btn" data-act="cm.demo">从企业产品库载入示例组</button>' +
      '<button class="btn ghost" data-act="cm.help">查看监控规则说明</button></div>' +
      '<div class="cm-hintline">示例组只建立监控配置（使用企业产品库里的真实 ASIN），不含任何模拟监控数据。</div></div>';
  }

  /* ---------------- 动作 ---------------- */
  const A = Views.actions.cm = {};

  A['cm.pick'] = function (ds) {
    if (!ds.id || ds.id === CM.activeId) return;
    CM.activeId = ds.id;
    CM.detail = null;
    CM.tab = 'compare';
    loadDetail(ds.id);
  };
  A['cm.tab'] = function (ds) {
    CM.tab = ds.tab || 'compare';
    if (ds.tab === 'alerts' && CM.filter) CM.eventFilter = CM.filter;
    App.render();
  };
  /* 右侧信息面板 Tab（提醒设置 / 最新变化 / 飞书推送） */
  A['cm.rp.tab'] = function (ds) { CM.rpTab = ds.tab || 'rules'; App.render(); };

  /* ---------------- 右侧 Agent 对话 ---------------- */
  if (w.AgentPanel) {
    w.AgentPanel.bindActions(A);
    /* 上下文：把当前监控组与变化事件的真实数据交给大模型 */
    w.AgentPanel.context('competitor-monitor', function () {
      const d = CM.detail || {};
      return {
        页面: 'asin竞品监控助手',
        监控组数: arr(CM.list && CM.list.groups).length,
        当前监控组: CM.activeId || null,
        自家产品: d.own ? { ASIN: d.own.asin, 标题: (d.own.title || '').slice(0, 50), 售价: d.own.price } : null,
        竞品: arr(d.competitors).slice(0, 6).map(function (x) {
          return { ASIN: x.asin, 标题: (x.title || '').slice(0, 40), 售价: x.price };
        }),
        变化事件: arr(d.events).slice(0, 10).map(function (e) {
          return { 标签: e.label, 内容: (e.change || {}).text, 风险: e.riskLabel, 时间: e.at };
        }),
        飞书已连接: !!(d.office && d.office.connected),
        数据说明: '价格与促销来自西柚 MCP 真实快照；广告花费与销量未接入'
      };
    });
  }
  A['cm.period'] = function (ds) { CM.period = Number(ds.days) || 30; App.render(); };
  A['cm.stat'] = function (ds) {
    CM.filter = ds.filter || '';
    if (ds.tab) { CM.tab = ds.tab; CM.eventFilter = ds.filter === 'price' ? 'price' : ds.filter === 'listing' ? 'listing' : 'all'; }
    if (CM.activeId) loadDetail(CM.activeId, true); else App.render();
  };

  A['cm.collect'] = async function () {
    if (!CM.activeId) return App.toast('请先选择监控组', 'error');
    const btn = document.getElementById('cmRun');
    if (btn) { btn.disabled = true; btn.textContent = '执行中…'; }
    App.toast('正在调用西柚 MCP 采集自家产品与竞品数据…');
    const r = await App.call('monitor.collect', { id: CM.activeId, level: 'price' });
    if (btn) { btn.disabled = false; btn.textContent = '立即执行'; }
    if (!r || !r.ok) return App.toast((r && r.error) || '采集失败', 'error');
    await loadList();
    App.toast(r.summary, r.run && r.run.errors.length ? 'error' : 'ok');
    if (r.warning) console.warn('monitor.collect', r.warning);
  };
  A['cm.new'] = function () {
    const o = CM.list || {};
    const products = arr(o.products);
    const opts = products.map(function (p) {
      return '<option value="' + esc(p.asin) + '" data-site="' + esc(p.site) + '">' + esc(p.asin + ' · ' + p.site + ' · ' + String(p.title || '').slice(0, 30)) + '</option>';
    }).join('');
    App.modal({ title: '新建竞品监控组', cls: 'wide',
      body: '<div class="notice">以自家产品为中心建立监控组。一个自家产品可以建多个不同用途的组（核心竞品组 / 头部标杆组 / 低价竞争组），同一竞品可属于多个组。' +
        '相同站点与 ASIN 的采集数据会复用，但每个组独立分析对自家产品的影响。</div>' +
        '<div class="cm-form">' +
        '<div class="cm-f"><label>监控组名称</label><input class="input" id="cm-name" placeholder="如：USB 麦克风核心竞品组" /></div>' +
        '<div class="cm-f"><label>目标站点</label><select class="input" id="cm-site">' + arr(o.sites).map(function (s) { return '<option value="' + s.key + '">' + s.name + ' (' + s.key + ')</option>'; }).join('') + '</select></div>' +
        '<div class="cm-f"><label>所属店铺</label><input class="input" id="cm-shop" placeholder="可选" /></div>' +
        '<div class="cm-f"><label>自家产品（从企业产品库选择，或下方手动填 ASIN）</label>' +
        (products.length ? '<select class="input" id="cm-ownPick"><option value="">— 手动填写 ASIN —</option>' + opts + '</select>' : '<div class="hint">企业产品库为空，请手动填写 ASIN。</div>') + '</div>' +
        '<div class="cm-f"><label>自家产品 ASIN</label><input class="input" id="cm-ownAsin" placeholder="B0XXXXXXXX" /></div>' +
        '<div class="cm-f"><label>自家 SKU（选填）</label><input class="input" id="cm-ownSku" /></div>' +
        '<div class="cm-f"><label>竞品 ASIN（多个用逗号或换行分隔）</label><textarea class="input" id="cm-comps" rows="3" placeholder="B0AAA11111\nB0BBB22222"></textarea></div>' +
        '<div class="cm-f"><label>监控关键词（逗号或换行分隔）</label><textarea class="input" id="cm-kws" rows="2" placeholder="USB マイク"></textarea></div>' +
        '<div class="cm-f"><label>监控组用途</label><select class="input" id="cm-purpose">' + ['核心竞品组', '头部标杆组', '低价竞争组', '新品观察组'].map(function (x) { return '<option>' + x + '</option>'; }).join('') + '</select></div>' +
        '<div class="cm-f"><label>采集频率</label><select class="input" id="cm-freq">' + arr(o.freqs).map(function (f) { return '<option value="' + f.key + '">' + f.label + '</option>'; }).join('') + '</select></div>' +
        '<div class="cm-f"><label>消息接收人 / 群</label><input class="input" id="cm-target" placeholder="如：竞品监控群" /></div>' +
        '<div class="cm-f"><label>推送渠道</label><select class="input" id="cm-channel">' +
        [['feishu', '飞书'], ['dingtalk', '钉钉'], ['wecom', '企业微信'], ['inapp', '工作台站内'], ['none', '不推送']].map(function (x) { return '<option value="' + x[0] + '">' + x[1] + '</option>'; }).join('') +
        '</select></div></div>' +
        '<div class="hint">新建后自动带入 13 条默认提醒规则（可编辑）。默认不开启自动执行，点「立即执行」才会真实采集并消耗 credits。</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="cm.new.save">创建监控组</button>' });
    const pick = document.getElementById('cm-ownPick');
    if (pick) pick.addEventListener('change', function () {
      const asin = document.getElementById('cm-ownAsin');
      if (pick.value && asin) asin.value = pick.value;
      const site = document.getElementById('cm-site');
      const opt = pick.options[pick.selectedIndex];
      if (opt && opt.dataset.site && site) site.value = opt.dataset.site;
    });
  };
  function splitList(v) { return String(v || '').split(/[,，\n\s]+/).filter(Boolean); }
  A['cm.new.save'] = async function () {
    const v = function (id) { const el = document.getElementById(id); return el ? el.value : ''; };
    const ownAsin = v('cm-ownAsin') || v('cm-ownPick');
    if (!ownAsin) return App.toast('请选择或填写自家产品 ASIN', 'error');
    const comps = splitList(v('cm-comps')).map(function (a) { return { asin: a }; });
    const kws = splitList(v('cm-kws'));
    const r = await App.call('monitor.group.save', {
      name: v('cm-name'), site: v('cm-site'), shop: v('cm-shop'), ownAsin: ownAsin, ownSku: v('cm-ownSku'),
      competitors: comps, keywords: kws, purpose: v('cm-purpose'), freq: v('cm-freq'),
      target: v('cm-target'), channel: v('cm-channel'), autoEnabled: false
    });
    if (!r || !r.ok) return App.toast((r && r.error) || '创建失败', 'error');
    App.closeModal();
    CM.activeId = r.group.id;
    CM.tab = 'compare';
    await loadList();
    App.toast('监控组已创建。添加竞品后点「立即执行」采集真实数据。', 'ok');
  };
  A['cm.settings'] = function () {
    const d = CM.detail;
    if (!d) return App.toast('请先选择监控组', 'error');
    const g = d.group;
    App.modal({ title: '监控配置 · ' + g.name, cls: 'wide',
      body: '<div class="cm-form">' +
        '<div class="cm-f"><label>监控组名称</label><input class="input" id="cs-name" value="' + esc(g.name) + '" /></div>' +
        '<div class="cm-f"><label>用途</label><select class="input" id="cs-purpose">' + ['核心竞品组', '头部标杆组', '低价竞争组', '新品观察组'].map(function (x) {
          return '<option' + (g.purpose === x ? ' selected' : '') + '>' + x + '</option>';
        }).join('') + '</select></div>' +
        '<div class="cm-f"><label>采集频率</label><select class="input" id="cs-freq">' + arr(d.freqs).map(function (f) {
          return '<option value="' + f.key + '"' + (g.auto && g.auto.freq === f.key ? ' selected' : '') + '>' + f.label + '</option>';
        }).join('') + '</select></div>' +
        '<div class="cm-f"><label>自动执行</label><select class="input" id="cs-auto">' +
        '<option value="0"' + (!(g.auto && g.auto.enabled) ? ' selected' : '') + '>关闭（仅手动执行）</option>' +
        '<option value="1"' + (g.auto && g.auto.enabled ? ' selected' : '') + '>开启（服务端按频率执行）</option></select>' +
        '<div class="hint">开启后服务端会按频率真实调用 MCP 并消耗 credits；服务未运行或电脑关机时不会执行。</div></div>' +
        '<div class="cm-f"><label>推送渠道</label><select class="input" id="cs-channel">' +
        [['feishu', '飞书'], ['dingtalk', '钉钉'], ['wecom', '企业微信'], ['inapp', '工作台站内'], ['none', '不推送']].map(function (x) {
          return '<option value="' + x[0] + '"' + ((g.notify && g.notify.channel) === x[0] ? ' selected' : '') + '>' + x[1] + '</option>';
        }).join('') + '</select></div>' +
        '<div class="cm-f"><label>消息接收人 / 群</label><input class="input" id="cs-target" value="' + esc((g.notify && g.notify.target) || '') + '" /></div>' +
        '<div class="cm-f"><label>免打扰时间（HH:MM-HH:MM）</label><input class="input" id="cs-quiet" value="' + esc((g.notify && g.notify.quiet) || '') + '" placeholder="如 22:00-08:00" /></div>' +
        '</div>',
      footer: '<button class="btn danger" data-act="cm.remove" data-id="' + esc(g.id) + '">删除监控组</button>' +
        '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="cm.settings.save" data-id="' + esc(g.id) + '">保存配置</button>' });
  };
  A['cm.settings.save'] = async function (ds) {
    const v = function (id) { const el = document.getElementById(id); return el ? el.value : ''; };
    const r = await App.call('monitor.group.save', { id: ds.id,
      name: v('cs-name'), purpose: v('cs-purpose'), freq: v('cs-freq'),
      autoEnabled: v('cs-auto') === '1', channel: v('cs-channel'), target: v('cs-target'), quiet: v('cs-quiet') });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.closeModal();
    await loadList();
    App.toast('监控配置已保存', 'ok');
  };
  A['cm.remove'] = async function (ds) {
    if (!w.confirm('删除监控组？历史事件与快照会保留用于审计，但不再展示。')) return;
    const r = await App.call('monitor.group.remove', { id: ds.id });
    if (!r || !r.ok) return App.toast((r && r.error) || '删除失败', 'error');
    App.closeModal();
    CM.activeId = ''; CM.detail = null;
    await loadList();
    App.toast('监控组已删除', 'ok');
  };
  A['cm.copy'] = async function () {
    if (!CM.activeId) return;
    const r = await App.call('monitor.group.copy', { id: CM.activeId });
    if (!r || !r.ok) return App.toast((r && r.error) || '复制失败', 'error');
    CM.activeId = r.group.id;
    await loadList();
    App.toast('已复制监控组（含竞品、关键词、规则，不含历史事件）', 'ok');
  };
  A['cm.toggle'] = async function () {
    if (!CM.activeId) return;
    const cur = CM.detail && CM.detail.group ? CM.detail.group.enabled : true;
    const r = await App.call('monitor.group.toggle', { id: CM.activeId, enabled: !cur });
    if (r && r.ok) { await loadList(); App.toast(cur ? '已暂停监控' : '已恢复监控', 'ok'); }
  };
  A['cm.demo'] = async function () {
    const r = await App.call('monitor.demo.seed', {});
    if (!r || !r.ok) return App.toast((r && r.error) || '载入失败', 'error');
    await loadList();
    App.toast(r.note || '已载入示例监控组', 'ok');
  };

  /* 竞品 / 关键词管理 */
  A['cm.competitor.add'] = function () {
    if (!CM.detail) return;
    const cur = arr(CM.detail.competitors).map(function (c) { return c.asin; }).join('\n');
    App.modal({ title: '管理竞品 ASIN',
      body: '<div class="notice">同一竞品可属于多个监控组；相同站点与 ASIN 的采集会复用，避免重复消耗积分。</div>' +
        '<div class="cm-f"><label>竞品 ASIN（每行一个，保存后以此为准）</label><textarea class="input" id="cca-list" rows="7">' + esc(cur) + '</textarea></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="cm.competitor.save">保存竞品</button>' });
  };
  A['cm.competitor.save'] = async function () {
    const el = document.getElementById('cca-list');
    const comps = splitList(el ? el.value : '').map(function (a) { return { asin: a }; });
    const d = CM.detail;
    const r = await App.call('monitor.group.save', { id: CM.activeId, ownAsin: d.own.asin, site: d.group.site,
      competitors: comps });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.closeModal();
    await loadList();
    App.toast('竞品列表已更新（' + comps.length + ' 个）', 'ok');
  };
  A['cm.keywords.edit'] = function () {
    if (!CM.detail) return;
    const cur = arr(CM.detail.keywords && CM.detail.keywords.rows).map(function (k) { return k.term; }).join('\n');
    App.modal({ title: '管理监控关键词',
      body: '<div class="cm-f"><label>关键词（每行一个，保存后以此为准）</label><textarea class="input" id="ckw-list" rows="8">' + esc(cur) + '</textarea></div>' +
        '<div class="hint">采集排名会调用 get_asin_keywords（消耗 credits）。词库导入可在「选品工作台 / 关键词调研」完成后复制到此处。</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="cm.keywords.save">保存关键词</button>' });
  };
  A['cm.keywords.save'] = async function () {
    const el = document.getElementById('ckw-list');
    const kws = splitList(el ? el.value : '');
    const d = CM.detail;
    const r = await App.call('monitor.group.save', { id: CM.activeId, ownAsin: d.own.asin, site: d.group.site, keywords: kws });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.closeModal();
    await loadList();
    App.toast('关键词已更新（' + kws.length + ' 个）', 'ok');
  };
  A['cm.keywords.collect'] = async function () {
    if (!CM.activeId) return;
    App.toast('正在调用 get_asin_keywords 采集真实排名…');
    const r = await App.call('monitor.keywords.collect', { id: CM.activeId });
    if (!r || !r.ok) return App.toast((r && r.error) || '关键词采集失败', 'error');
    await loadDetail(CM.activeId, true);
    App.toast('关键词排名已更新（' + r.rows + ' 条），消耗 ' + r.credits + ' credits', 'ok');
  };

  /* 规则 */
  A['cm.rules.manage'] = function () {
    const d = CM.detail;
    if (!d) return;
    App.modal({ title: '监控提醒规则 · ' + d.group.name, cls: 'wide',
      body: '<div class="notice">规则是模板，可自行新增/编辑/停用。采集频率控制「多久看一次」；推送方式控制「什么时候发消息」。立即推送指采集并确认变化后立即推送，不是实时获取亚马逊所有变化。</div>' +
        '<div class="cm-rule-tbl">' + arr(d.rules).map(function (r) {
          return '<div class="cm-rule-row"><div class="cm-rule-b"><b>' + esc(metricName(r)) + '</b><span>' + esc(r.condition) + '</span>' +
            '<em>' + esc(r.push === 'instant' ? '立即推送' : r.push === 'daily' ? '每日汇总' : r.push === 'weekly' ? '每周汇总' : '不推送') + '</em>' +
            (r.trackOwn ? '<em class="own">含自家</em>' : '') + '</div>' +
            '<div class="cm-rule-acts">' +
            '<label class="cm-switch"><input type="checkbox" data-act="cm.rule.toggle" data-id="' + esc(r.id) + '"' + (r.enabled !== false ? ' checked' : '') + ' /><i></i></label>' +
            '<button class="btn sm" data-act="cm.rule.new" data-id="' + esc(r.id) + '">编辑</button>' +
            '<button class="btn sm ghost" data-act="cm.rule.remove" data-id="' + esc(r.id) + '">删除</button></div></div>';
        }).join('') + '</div>',
      footer: '<button class="btn" data-act="modal-close">关闭</button>' +
        '<button class="btn primary" data-act="cm.rule.new">＋ 新增规则</button>' });
  };
  A['cm.rule.new'] = function (ds) {
    const d = CM.detail;
    if (!d) return;
    const edit = ds.id ? arr(d.rules).find(function (r) { return r.id === ds.id; }) : null;
    const tpl = arr(d.ruleTemplates);
    App.modal({ title: edit ? '编辑提醒规则' : '新增提醒规则',
      body: '<div class="cm-form">' +
        '<div class="cm-f"><label>规则名称</label><input class="input" id="cr-name" value="' + esc(edit ? edit.name : '') + '" placeholder="如：核心竞品降价 5%" /></div>' +
        '<div class="cm-f"><label>监控指标</label><select class="input" id="cr-metric">' + tpl.map(function (t) {
          return '<option value="' + t.key + '"' + (edit && edit.metric === t.key ? ' selected' : '') + '>' + t.metric + '</option>';
        }).join('') + '</select></div>' +
        '<div class="cm-f"><label>触发条件</label><input class="input" id="cr-cond" value="' + esc(edit ? edit.condition : '') + '" /></div>' +
        '<div class="cm-f"><label>变化阈值（百分比或排名位数，可留空）</label><input class="input" id="cr-th" value="' + esc(edit && edit.threshold !== null ? edit.threshold : '') + '" /></div>' +
        '<div class="cm-f"><label>推送方式</label><select class="input" id="cr-push">' +
        [['instant', '立即推送'], ['daily', '每日汇总'], ['weekly', '每周汇总'], ['off', '不推送，仅记录']].map(function (x) {
          return '<option value="' + x[0] + '"' + (edit && edit.push === x[0] ? ' selected' : '') + '>' + x[1] + '</option>';
        }).join('') + '</select></div>' +
        '<div class="cm-f"><label>是否同时监控自家产品</label><select class="input" id="cr-own">' +
        '<option value="0"' + (!(edit && edit.trackOwn) ? ' selected' : '') + '>只看竞品</option>' +
        '<option value="1"' + (edit && edit.trackOwn ? ' selected' : '') + '>自家与竞品都看</option></select></div>' +
        '<div class="cm-f"><label>自动创建分析任务</label><select class="input" id="cr-task">' +
        '<option value="0"' + (!(edit && edit.createTask) ? ' selected' : '') + '>否（人工决定）</option>' +
        '<option value="1"' + (edit && edit.createTask ? ' selected' : '') + '>是（触发时创建）</option></select></div>' +
        '</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="cm.rule.save" data-id="' + esc(edit ? edit.id : '') + '">保存规则</button>' });
  };
  A['cm.rule.save'] = async function (ds) {
    const v = function (id) { const el = document.getElementById(id); return el ? el.value : ''; };
    const r = await App.call('monitor.rule.save', { id: ds.id || undefined, groupId: CM.activeId,
      name: v('cr-name'), metric: v('cr-metric'), condition: v('cr-cond'), threshold: v('cr-th'),
      push: v('cr-push'), trackOwn: v('cr-own') === '1', createTask: v('cr-task') === '1' });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.closeModal();
    await loadDetail(CM.activeId, true);
    App.toast('规则已保存', 'ok');
  };
  A['cm.rule.toggle'] = async function (ds, el) {
    const on = el && el.checked !== undefined ? el.checked : ds.enabled !== 'false';
    const r = await App.call('monitor.rule.save', { id: ds.id, groupId: CM.activeId, enabled: on });
    if (r && r.ok) {
      if (CM.detail && r.rules) CM.detail.rules = r.rules;
      App.renderIf('competitor-monitor');
      App.toast(on ? '规则已启用' : '规则已停用', 'ok');
    }
  };
  A['cm.rule.remove'] = async function (ds) {
    const r = await App.call('monitor.rule.remove', { id: ds.id });
    if (!r || !r.ok) return App.toast((r && r.error) || '删除失败', 'error');
    if (CM.detail) CM.detail.rules = r.rules;
    App.closeModal();
    App.renderIf('competitor-monitor');
    App.toast('规则已删除', 'ok');
  };
  A['cm.rule.copy'] = function () {
    const groups = arr(CM.list && CM.list.groups).filter(function (g) { return g.id !== CM.activeId; });
    if (!groups.length) return App.toast('没有其他监控组可复制', 'error');
    App.modal({ title: '复制规则到其他监控组',
      body: '<div class="cm-f"><label>目标监控组</label><select class="input" id="crc-to">' +
        groups.map(function (g) { return '<option value="' + esc(g.id) + '">' + esc(g.name) + '</option>'; }).join('') + '</select></div>' +
        '<div class="hint">同名指标的规则不会重复添加。</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="cm.rule.copy.save">复制</button>' });
  };
  A['cm.rule.copy.save'] = async function () {
    const el = document.getElementById('crc-to');
    const r = await App.call('monitor.rule.copy', { groupId: CM.activeId, toGroupId: el ? el.value : '' });
    if (!r || !r.ok) return App.toast((r && r.error) || '复制失败', 'error');
    App.closeModal();
    App.toast('已复制 ' + r.added + ' 条规则' + (r.skipped ? '，跳过 ' + r.skipped + ' 条重复' : ''), 'ok');
  };

  /* 事件 */
  A['cm.event.open'] = async function (ds) {
    const eid = ds.eid || ds.id;
    if (!eid) return;
    const d = CM.detail;
    const e = d ? arr(d.events).find(function (x) { return x.id === eid; }) : null;
    if (!e) return App.toast('事件不在当前监控组中，请切换监控组后再看', 'error');
    const imp = e.impact || {};
    const rv = await App.call('monitor.review', { eventId: eid });
    const checks = (rv && rv.checks) || [];
    const reviewHtml = '<div class="cm-review"><b>推送前审核</b><span class="cm-review-state ' + ((rv && rv.ok) ? 'ok' : 'bad') + '">' + ((rv && rv.ok) ? '通过' : '未通过') + '</span>' +
      (checks.length ? '<div class="cm-checks">' + checks.map(function (c) {
        return '<div class="cm-check ' + (c.pass ? 'ok' : 'bad') + '"><i>' + (c.pass ? '✓' : '✕') + '</i>' + esc(c.name) + '<em>' + esc(c.detail) + '</em></div>';
      }).join('') + '</div>' : '') +
      '<div class="cm-hint">' + esc((rv && rv.note) || '') + '</div></div>';
    const body = '<div class="cm-ev"><div class="cm-ev-h"><span class="cm-risk ' + (e.risk || 'info') + '">' + esc(e.riskLabel || '普通信息') + '</span>' +
      '<span class="cm-ev-t">' + esc(e.label) + ' · ' + esc(e.competitor || e.ownAsin) + '</span>' +
      '<span class="cm-ev-at">' + dt(e.at) + '</span></div>' +
      '<div class="cm-ev-box fact"><b>发生了什么（事实）</b>' + arr(imp.observed).map(function (x) { return '<div>' + esc(x) + '</div>'; }).join('') +
      '<div class="cm-hint">变化前：' + esc((e.change || {}).before) + ' → 变化后：' + esc((e.change || {}).after) + ' · 来源 ' + esc(e.source || 'xydc-mcp') + '</div></div>' +
      '<div class="cm-ev-box calc"><b>计算结果</b>' + (arr(imp.computed).length ? arr(imp.computed).map(function (x) { return '<div>' + esc(x) + '</div>'; }).join('') : '<div class="cm-hint">无可计算项（缺少可比字段）</div>') + '</div>' +
      '<div class="cm-ev-box guess"><b>推测（不是结论）</b>' + (arr(imp.inferred).length ? arr(imp.inferred).map(function (x) { return '<div>' + esc(x) + '</div>'; }).join('') : '<div class="cm-hint">暂无推测</div>') + '</div>' +
      '<div class="cm-ev-box sug"><b>运营建议</b><ol>' + arr(imp.suggestions).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ol></div>' +
      '<div class="cm-ev-box watch"><b>建议继续观察</b>' + arr(imp.watch).map(function (x) { return '<span class="cm-tag">' + esc(x) + '</span>'; }).join('') +
      '<div class="cm-hint">协同助手：' + (arr(imp.agents).map(function (a) { return a.name; }).join('、') || '暂无') + '</div></div>' +
      '<div class="cm-ev-box missing"><b>当前缺失的数据</b>' + arr(imp.missing).map(function (x) { return '<div>· ' + esc(x) + '</div>'; }).join('') + '</div>' +
      (function () {
        const au = e.audit || {};
        const m = au.model;
        const rv2 = au.review;
        return '<div class="cm-ev-box audit"><b>执行留痕（Skill / 模型 / 审核）</b>' +
          '<div>Skill 链：' + esc(arr(au.chain).length ? arr(au.chain).join(' → ') : 'amazon-competitive-market-monitor → competitive-impact-analysis') + '</div>' +
          '<div>模型调用：' + (m ? (m.called ? ('已调用 ' + esc(m.provider || '') + ' / ' + esc(m.model || '') + '，Token ' + (m.tokens || 0)) : ('未调用（' + esc(m.error || '未配置') + '）')) : '尚未推送前分析，未产生模型调用记录') + '</div>' +
          '<div>审核记录：' + (rv2 ? (esc(String(rv2.checks || 0)) + ' 项检查，通过 ' + esc(String(rv2.passed || 0)) + ' 项' + (arr(rv2.failed).length ? ('，未通过：' + esc(arr(rv2.failed).join('；'))) : '，无阻塞项') + ' · ' + esc(dt(rv2.at))) : '本次为实时审核，未留痕（推送后自动留痕）') + '</div>' +
          '<div class="cm-hint">留痕由后端在推送链路中写入，页面不生成任何模拟记录。</div></div>';
      })() +
      '<div class="cm-ev-actions">' +
      '<button class="btn sm" data-act="cm.push" data-id="' + esc(e.notificationId || '') + '">推送到飞书</button>' +
      '<button class="btn sm" data-act="cm.task" data-agent="ads" data-eid="' + esc(e.id) + '">创建分析任务</button>' +
      '<button class="btn sm" data-act="cm.event.status" data-eid="' + esc(e.id) + '" data-status="已处理">标记已处理</button>' +
      '<button class="btn sm ghost" data-act="cm.event.status" data-eid="' + esc(e.id) + '" data-status="已忽略">暂时忽略</button>' +
      '</div>' +
      '<div class="cm-hint">' + esc(imp.disclaimer || '') + '</div>' +
      reviewHtml + '</div>';
    App.modal({ title: '监控事件详情', cls: 'drawer wide', body: body,
      footer: '<button class="btn" data-act="modal-close">关闭</button>' });
  };
  A['cm.event.status'] = async function (ds) {
    const r = await App.call('monitor.event.update', { id: ds.eid, status: ds.status });
    if (!r || !r.ok) return App.toast((r && r.error) || '更新失败', 'error');
    App.closeModal();
    await loadDetail(CM.activeId, true);
    App.toast(ds.status === '已处理' ? '已标记处理' : '已忽略该提醒', 'ok');
  };
  A['cm.push'] = async function (ds) {
    if (!ds.id) return App.toast('该事件还没有可推送的消息记录', 'error');
    const r = await App.call('monitor.notification.push', { id: ds.id });
    if (r && r.ok) {
      await loadDetail(CM.activeId, true);
      return App.toast(r.message || '已送达工作台站内消息', 'ok');
    }
    App.toast((r && r.error) || '推送失败：办公软件未连接', 'error');
    if (CM.detail) await loadDetail(CM.activeId, true);
  };
  A['cm.testPush'] = async function () {
    if (!CM.activeId) return;
    const r = await App.call('monitor.notification.test', { groupId: CM.activeId });
    if (r && r.card) {
      App.modal({ title: '测试消息（未发送）', cls: 'wide',
        body: '<div class="notice">' + esc(r.error || '测试消息不会真实发送。') + '</div>' + feishuCard(r.card, { status: '未推送' }),
        footer: '<button class="btn" data-act="modal-close">关闭</button>' });
    } else App.toast((r && r.error) || '无法生成测试消息', 'error');
  };
  A['cm.task'] = async function (ds) {
    if (!ds.eid) return App.toast('请先选择一条监控事件', 'error');
    const r = await App.call('monitor.task.create', { groupId: CM.activeId, eventId: ds.eid, agent: ds.agent || 'ads' });
    if (!r || !r.ok) return App.toast((r && r.error) || '创建失败', 'error');
    App.closeModal();
    const t = await App.call('agent.task.create', { question: r.question, agentId: r.agentId });
    if (!t || !t.ok) return App.toast((t && t.error) || '任务创建失败', 'error');
    App.toast('已创建协同任务，可在「AI 工作日志」查看', 'ok');
    if (w.App.navigateView) w.App.navigateView('ai-logs');
  };
  A['cm.report'] = async function () {
    if (!CM.activeId) return;
    const r = await App.call('monitor.report', { id: CM.activeId });
    if (!r || !r.ok) return App.toast((r && r.error) || '生成失败', 'error');
    App.modal({ title: 'asin竞品监控报告', cls: 'wide drawer',
      body: '<pre class="cm-report">' + esc(r.markdown) + '</pre>',
      footer: '<button class="btn" data-act="cm.report.download">↓ 下载 Markdown</button><button class="btn" data-act="modal-close">关闭</button>' });
    CM.lastReport = r;
  };
  A['cm.report.download'] = function () {
    const r = CM.lastReport;
    if (!r) return;
    const blob = new Blob([r.markdown], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = (CM.detail ? CM.detail.group.name : 'monitor') + '-报告.md'; a.click();
    URL.revokeObjectURL(a.href);
  };
  A['cm.market.scan'] = async function () {
    if (!CM.activeId) return;
    App.toast('正在检查类目榜单接口支持范围…');
    const r = await App.call('monitor.skill.run', { skill: 'competitor-discovery', groupId: CM.activeId });
    const msg = r && (r.error || (r.radar && r.radar.error));
    if (msg) App.modal({ title: '潜在竞品发现', body: '<div class="notice warn">' + esc(msg) + '</div>' });
    else App.toast('已完成扫描', 'ok');
  };
  A['cm.candidate.add'] = async function (ds) {
    if (!ds.asin) return;
    const d = CM.detail;
    const comps = arr(d.competitors).map(function (c) { return { asin: c.asin }; }).concat([{ asin: ds.asin }]);
    const r = await App.call('monitor.group.save', { id: CM.activeId, ownAsin: d.own.asin, site: d.group.site, competitors: comps });
    if (r && r.ok) { await loadList(); App.toast('已加入监控组，执行采集后获取真实数据', 'ok'); }
  };
  A['cm.help'] = function () {
    const tpl = arr(CM.list && CM.list.ruleTemplates);
    App.modal({ title: '监控规则与数据说明', cls: 'wide',
      body: '<div class="cm-help"><b>默认提醒规则（可编辑）</b>' +
        '<div class="cm-rule-tbl">' + tpl.map(function (t) {
          return '<div class="cm-rule-row"><div class="cm-rule-b"><b>' + esc(t.metric) + '</b><span>' + esc(t.condition) + '</span>' +
            '<em>' + esc(t.push === 'instant' ? '立即推送' : '每日汇总') + '</em></div></div>';
        }).join('') + '</div>' +
        '<div class="cm-note">采集与推送分开设置：「立即推送」是采集并确认变化后立即发送，不代表能实时拿到亚马逊所有变更；首次采集只建立基线，没有历史快照就没有变化事件。</div>' +
        '<div class="cm-note warn">当前数据能力：价格、BSR、评分/评论数、Listing 标题与五点、关键词自然排名可采集；库存/可售状态、评论明细、广告排名、日本站类目榜单暂不支持，页面会明确标注，不用 0 或「无」代替。</div></div>',
      footer: '<button class="btn" data-act="modal-close">关闭</button>' });
  };
  A['cm.export'] = function () {
    const d = CM.detail;
    if (!d) return;
    const cols = [d.own].concat(arr(d.competitors));
    const rows = [['对照指标'].concat(cols.map(function (c) { return c.asin + (c === d.own ? '(自家)' : ''); }))];
    arr(d.matrix).forEach(function (g) {
      rows.push([g.title]);
      arr(g.rows).forEach(function (r) {
        rows.push([r.label].concat(arr(r.cells).map(function (c) { return c.value; })));
      });
    });
    const csv = rows.map(function (r) {
      return r.map(function (v) { return '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"'; }).join(',');
    }).join('\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = (d.group.name || 'competitor') + '-对照.csv'; a.click();
    URL.revokeObjectURL(a.href);
    App.toast('已导出 CSV（可直接用 Excel 打开）', 'ok');
  };

  /* ---------------- change 事件 ---------------- */
  Views.changes.cmSearch = function (el) { CM.search = el.value; App.render(); };
  Views.changes.cmSort = function (el) { CM.sort = el.value; App.render(); };
  Views.changes.cmGroupFilter = function (el) { CM.groupFilter = el.value; App.render(); };
  Views.changes.cmEventFilter = function (el) { CM.eventFilter = el.value; App.render(); };

  async function init() { await loadList(); }
  CM.init = init;
  CM.load = loadList;
})(window);
