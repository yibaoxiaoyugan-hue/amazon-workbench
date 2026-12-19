/* 备货发货助手（AI 供应链助手）
 * 六个页签：库存总览 / 智能备货 / 采购跟进 / 智能发货 / 在途追踪 / 策略配置
 * 页面结构延续工作台：顶部页签切换，只换中间工作区；右侧 Agent 由统一面板提供。
 * 所有数字都由 lib/supply-core.js 算出，并附带「计算依据」供运营核对。
 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  Views.actions.supply = Views.actions.supply || {};
  const L = Views.actions.supply;

  const TABS = [
    { key: 'overview', name: '库存总览', icon: '▤', desc: '每天先看这里：谁快断货、谁该采购' },
    { key: 'purchase', name: '智能备货', icon: '◈', desc: '算清楚该采购多少、什么时候下单' },
    { key: 'po', name: '采购跟进', icon: '◐', desc: '跟进工厂生产、交期与到货' },
    { key: 'ship', name: '智能发货', icon: '➤', desc: '发多少、走什么渠道、怎么装箱' },
    { key: 'track', name: '在途追踪', icon: '◉', desc: '从出库一路追到 FBA 上架' },
    { key: 'config', name: '策略配置', icon: '⚙', desc: '告诉 Agent 按什么标准备货发货' }
  ];

  const S = {
    boot: null, loading: false, tab: 'overview',
    data: null, busy: false,
    /* 筛选 */
    f: { site: '', shop: '', owner: '', parent: '', child: '', lifecycle: '', status: '', q: '' },
    /* 表格 */
    expanded: {}, selected: {}, cols: null, sort: { key: 'daysLeft', dir: 'asc' },
    /* 备货 */
    plan: null, planDetail: null, calc: null, detail: null, planCfg: null,
    overrides: {}, actuals: {}, planFocus: '', analysisTab: 'basis', calculating: false,
    /* 发货 */
    briefBusy: false,
    shipStep: 1, shipSel: {}, shipPlans: null, shipPool: null, shipCompare: null,
    shipPacking: null, shipPick: '', shipCarrier: '', shipEta: null,
    /* 采购 / 在途 */
    poView: 'list', poDetail: null, trackDetail: null,
    po: null, poOpen: '', poFilter: '', track: null, trackOpen: '', trackFilter: '',
    cfg: null, push: null, pushLogs: [], cfgTab: 'strategy', cfgEditing: null, cfgSupEdit: null, cfgLogiEdit: null, cfgWeights: [],
    /* 策略 */
    cfgTab: 'strategy'
  };

  function esc(x) { return App.esc(x); }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function num(x) { const n = Number(x); return isFinite(n) ? n : 0; }
  function fmt(n) { return String(Math.round(num(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function money(n) { return '¥' + fmt(n); }

  /* ================= 页面骨架 ================= */
  Views.supply = function () {
    /* 骨架始终先渲染出来（标题 + 六个页签），数据没到就在工作区显示加载态。
       好处：切进页面立刻有结构，不会白屏；也方便无障碍与测试定位。 */
    return '<div class="sp-page">' +
      head() + tabBar() +
      '<div class="sp-body" id="spBody">' + (S.boot ? body() : loadingBlock()) + '</div>' +
      '</div>';
  };

  function loadingBlock() {
    return '<div class="sp-loading">正在读取库存与采购数据…</div>';
  }

  function head() {
    const c = (S.data && S.data.counts) || {};
    return '<div class="sp-head">' +
      '<div class="sp-head-l"><h1 class="sp-title">备货发货助手</h1>' +
      '<p class="sp-sub">' + esc(TABS.find(function (t) { return t.key === S.tab; }).desc) + '</p></div>' +
      '<div class="sp-head-r">' +
      '<span class="sp-updated">数据更新 ' + esc((S.data && S.data.updatedAt) || '—') + '</span>' +
      '<button class="btn sm" data-act="sp.refresh">↻ 同步数据</button>' +
      '<button class="btn sm" data-act="sp.import">⬆ 导入数据</button>' +
      '</div></div>';
  }

  function tabBar() {
    return '<div class="sp-tabs">' + TABS.map(function (t) {
      return '<button class="sp-tab' + (S.tab === t.key ? ' on' : '') + '" data-act="sp.tab" data-k="' + t.key + '">' +
        '<i>' + t.icon + '</i><span>' + esc(t.name) + '</span>' +
        (t.key === 'overview' && S.data && S.data.counts && S.data.counts.risk
          ? '<em class="sp-tab-badge">' + S.data.counts.risk + '</em>' : '') +
        '</button>';
    }).join('') + '</div>';
  }

  function body() {
    switch (S.tab) {
      case 'overview': return overviewView();
      case 'purchase': return purchaseView();
      case 'po': return poView();
      case 'ship': return shipView();
      case 'track': return trackView();
      case 'config': return configView();
      default: return '<div class="sp-empty">未知页签</div>';
    }
  }

  /* ================= 01 库存总览 ================= */
  function overviewView() {
    return filterBar() + kpiBoard() + '<div class="sp-grid">' +
      '<div class="sp-col-main">' + stockTable() + '</div>' +
      '<div class="sp-col-side">' + briefCard() + trendCard() + '</div>' +
      '</div>';
  }

  /* 第一层：全局筛选 */
  function filterBar() {
    const rows = arr(S.data && S.data.rows);
    const uniq = function (key) {
      const out = [];
      rows.forEach(function (r) { const v = r[key]; if (v && out.indexOf(v) < 0) out.push(v); });
      return out;
    };
    const f = S.f;
    return '<div class="sp-filters">' +
      sel('站点', 'site', uniq('site'), f.site, '全部站点') +
      sel('店铺', 'shop', uniq('shop'), f.shop, '全部店铺') +
      sel('负责人', 'owner', uniq('owner'), f.owner, '全部负责人') +
      sel('产品系列', 'parent', uniq('parent'), f.parent, '全部系列') +
      sel('生命周期', 'lifecycle', arr(S.data && S.data.lifecycle).map(function (x) { return x.key; }),
        f.lifecycle, '全部阶段', lifecycleLabel) +
      sel('库存状态', 'status', Object.keys(S.data && S.data.statusMap || {}), f.status, '全部状态',
        function (k) { return (S.data.statusMap[k] || {}).label || k; }) +
      '<div class="sp-fitem sp-fq"><input class="input" id="spQ" placeholder="搜索产品 / SKU / ASIN" value="' +
        esc(f.q) + '" data-act="sp.q" /></div>' +
      '<button class="sp-fclear" data-act="sp.clear">清空筛选</button>' +
      '</div>';
  }

  function lifecycleLabel(k) {
    const hit = arr(S.data && S.data.lifecycle).find(function (x) { return x.key === k; });
    return hit ? hit.label : k;
  }

  function sel(label, field, opts, val, allLabel, labelfn) {
    const list = arr(opts);
    return '<div class="sp-fitem"><label>' + esc(label) + '</label>' +
      '<select class="input" data-act="sp.filter" data-f="' + field + '">' +
      '<option value="">' + esc(allLabel || '全部') + '</option>' +
      list.map(function (o) {
        const v = typeof o === 'string' ? o : o.key;
        const t = typeof o === 'string' ? (labelfn ? labelfn(o) : o) : (labelfn ? labelfn(o.key) : (o.label || o.key));
        return '<option value="' + esc(v) + '"' + (String(v) === String(val) ? ' selected' : '') + '>' + esc(t) + '</option>';
      }).join('') + '</select></div>';
  }

  /* 第二层：库存健康看板 */
  function kpiBoard() {
    const c = (S.data && S.data.counts) || {};
    const cards = [
      { key: '', label: '管理 SKU', value: c.total || 0, icon: '▤', tone: '' },
      { key: 'risk', label: '断货风险', value: c.risk || 0, icon: '🔴', tone: 'red' },
      { key: 'purchase', label: '需要采购', value: c.purchase || 0, icon: '🟠', tone: 'orange' },
      { key: 'ship', label: '待发货', value: c.ship || 0, icon: '🟣', tone: 'purple' },
      { key: '_transit', label: '在途货件', value: c.transit || 0, icon: '🔵', tone: 'blue' },
      { key: 'over', label: '库存积压', value: c.over || 0, icon: '🟡', tone: 'amber' }
    ];
    return '<div class="sp-kpis">' + cards.map(function (k) {
      const on = (S.f.status === k.key || (k.key === '' && !S.f.status));
      return '<button class="sp-kpi' + (k.tone ? ' ' + k.tone : '') + (on ? ' on' : '') +
        '" data-act="sp.kpi" data-k="' + k.key + '">' +
        '<div class="sp-kpi-h"><span>' + esc(k.label) + '</span><i>' + k.icon + '</i></div>' +
        '<div class="sp-kpi-v">' + fmt(k.value) + '</div></button>';
    }).join('') + '</div>';
  }

  /* AI 今日工作简报 */
  function briefCard() {
    const b = S.data && S.data.brief;
    if (!b) return '';
    const items = arr(b.items);
    return '<div class="sp-card sp-brief">' +
      '<div class="sp-card-h"><b>✦ 今日工作简报</b>' +
      '<span class="sp-brief-ai">' + (b.ai ? 'AI 分析' : '规则版') + '</span>' +
      '<span>' + esc(b.date || '') + '</span>' +
      '<button class="sp-link" data-act="sp.brief.refresh" title="让 AI 重新分析一遍">↻ 重新分析</button></div>' +
      '<div class="sp-brief-lead">' + esc(b.lead) + '</div>' +
      (items.length ? '<div class="sp-brief-list">' + items.map(function (x, i) {
        return '<div class="sp-brief-item ' + esc(x.tone || '') + '">' +
          '<span class="sp-brief-ico">' + (x.icon || '•') + '</span>' +
          '<div class="sp-brief-tx"><b>' + esc(x.title) + '</b>' +
          '<p>' + esc(x.detail) + '</p>' +
          /* 模型写的「为什么急」单独一块，和事实分开，避免混在一起看不清 */
          (x.why ? '<p class="sp-brief-why">' + esc(x.why) + '</p>' : '') +
          '<div class="sp-brief-ops">' +
          '<button class="sp-mini" data-act="sp.brief.act" data-i="' + i + '" data-do="analyze">查看分析</button>' +
          '<button class="sp-mini" data-act="sp.brief.act" data-i="' + i + '" data-do="plan">生成计划</button>' +
          '<button class="sp-mini ghost" data-act="sp.brief.act" data-i="' + i + '" data-do="skip">暂不处理</button>' +
          '</div></div></div>';
      }).join('') + '</div>' : '<div class="sp-empty-sm">今天没有需要处理的库存问题</div>') +
      '</div>';
  }

  /* 第四层：库存预测趋势 */
  function trendCard() {
    const t = S.data && S.data.trend;
    if (!t) return '';
    return '<div class="sp-card sp-trend">' +
      '<div class="sp-card-h"><b>库存预测趋势</b>' +
      '<div class="sp-trend-days">' + [30, 60, 90].map(function (d) {
        return '<button class="sp-day' + ((S.trendDays || 90) === d ? ' on' : '') +
          '" data-act="sp.trendDays" data-d="' + d + '">' + d + '天</button>';
      }).join('') + '</div></div>' +
      trendSvg(t) + '</div>';
  }

  function trendSvg(t) {
    const pts = arr(t.points);
    if (!pts.length) return '<div class="sp-empty-sm">暂无预测数据</div>';
    const W = 460, H = 120, pad = 6;
    const maxY = Math.max.apply(null, pts.map(function (p) { return Math.max(p.stock, p.safety); }).concat([1]));
    const x = function (i) { return pad + i * (W - pad * 2) / Math.max(1, pts.length - 1); };
    const y = function (v) { return H - pad - (v / maxY) * (H - pad * 2); };
    const line = pts.map(function (p, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.stock).toFixed(1); }).join(' ');
    const area = line + ' L' + x(pts.length - 1).toFixed(1) + ' ' + H + ' L' + pad + ' ' + H + ' Z';
    /* 断货区间底色 */
    const shorts = arr(t.shorts).map(function (s) {
      const x1 = x(Math.max(0, s.from)), x2 = x(Math.min(pts.length - 1, s.to));
      return '<rect x="' + x1.toFixed(1) + '" y="' + pad + '" width="' + Math.max(1, x2 - x1).toFixed(1) +
        '" height="' + (H - pad) + '" fill="#E45C69" opacity="0.10"/>';
    }).join('');
    const events = arr(t.events).map(function (e) {
      return '<circle cx="' + x(e.day).toFixed(1) + '" cy="' + y(pts[e.day] ? pts[e.day].stock : 0).toFixed(1) +
        '" r="3" fill="#2FB58A"/>';
    }).join('');
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="sp-trend-svg" preserveAspectRatio="none">' +
      shorts +
      '<line x1="' + pad + '" y1="' + y(t.safety).toFixed(1) + '" x2="' + (W - pad) + '" y2="' + y(t.safety).toFixed(1) +
      '" stroke="#E8A33F" stroke-width="1" stroke-dasharray="4 3"/>' +
      '<path d="' + area + '" fill="#6C5CE7" opacity="0.08"/>' +
      '<path d="' + line + '" fill="none" stroke="#6C5CE7" stroke-width="1.8"/>' + events +
      '</svg>' +
      '<div class="sp-trend-legend">' +
      '<span><i style="background:#6C5CE7"></i>预测库存</span>' +
      '<span><i style="background:#E8A33F"></i>安全库存 ' + fmt(t.safety) + '</span>' +
      '<span><i style="background:#2FB58A"></i>货件上架</span>' +
      (t.stockoutIn !== null ? '<span class="bad"><i style="background:#E45C69"></i>' + t.stockoutIn + ' 天后断货</span>' : '') +
      '</div>';
  }

  /* 第三层：库存明细表 */
  const COLS = [
    { key: 'name', label: '产品', w: 'wide', fixed: true },
    { key: 'dailyAvg', label: '日均销量', num: true },
    { key: 'fbaAvailable', label: 'FBA可售', num: true },
    { key: 'fbaReserved', label: 'FBA预留', num: true },
    { key: 'inTransit', label: '在途', num: true },
    { key: 'domesticStock', label: '国内库存', num: true },
    { key: 'inProduction', label: '生产中', num: true },
    { key: 'daysLeft', label: '可售天数', num: true },
    { key: 'suggestPurchase', label: '建议采购', num: true },
    { key: 'suggestShip', label: '建议发货', num: true },
    { key: 'statusLabel', label: '状态' }
  ];

  function visibleRows() {
    const f = S.f;
    let rows = arr(S.data && S.data.rows);
    if (f.site) rows = rows.filter(function (r) { return r.site === f.site; });
    if (f.shop) rows = rows.filter(function (r) { return r.shop === f.shop; });
    if (f.owner) rows = rows.filter(function (r) { return r.owner === f.owner; });
    if (f.parent) rows = rows.filter(function (r) { return r.parent === f.parent; });
    if (f.lifecycle) rows = rows.filter(function (r) { return r.lifecycle === f.lifecycle; });
    if (f.status === '_transit') rows = rows.filter(function (r) { return num(r.inTransit) > 0; });
    else if (f.status) rows = rows.filter(function (r) { return arr(r.tags).indexOf(f.status) >= 0; });
    if (f.q) {
      const q = f.q.toLowerCase();
      rows = rows.filter(function (r) {
        return [r.name, r.sku, r.asin, r.parent].join(' ').toLowerCase().indexOf(q) >= 0;
      });
    }
    const sk = S.sort.key, dir = S.sort.dir === 'asc' ? 1 : -1;
    rows = rows.slice().sort(function (a, b) {
      const va = a[sk], vb = b[sk];
      if (typeof va === 'number' || typeof vb === 'number') return (num(va) - num(vb)) * dir;
      return String(va || '').localeCompare(String(vb || '')) * dir;
    });
    return rows;
  }

  function stockTable() {
    const rows = visibleRows();
    const selN = Object.keys(S.selected).filter(function (k) { return S.selected[k]; }).length;
    if (!rows.length) {
      return '<div class="sp-card sp-table-card">' +
        '<div class="sp-card-h"><b>全产品库存</b></div>' +
        '<div class="sp-empty">没有符合条件的产品<div class="hint">换个筛选条件，或先从别的页面导入库存数据</div></div></div>';
    }
    const totalSuggestPurchase = rows.reduce(function (a, r) { return a + num(r.suggestPurchase); }, 0);
    const totalSuggestShip = rows.reduce(function (a, r) { return a + num(r.suggestShip); }, 0);

    const thead = '<div class="sp-tr sp-th">' +
      '<span class="sp-td-ck"><input type="checkbox" data-act="sp.selAll"' +
      (selN && selN === rows.length ? ' checked' : '') + ' /></span>' +
      COLS.map(function (c) {
        return '<span class="sp-td' + (c.w === 'wide' ? ' sp-td-wide' : '') + (c.num ? ' sp-td-num' : '') +
          '" data-act="sp.sort" data-k="' + c.key + '">' + esc(c.label) +
          (S.sort.key === c.key ? (S.sort.dir === 'asc' ? ' ↑' : ' ↓') : '') + '</span>';
      }).join('') + '</div>';

    const body = rows.map(function (r) {
      const isSel = !!S.selected[r.id];
      const tone = r.statusTone;
      return '<div class="sp-tr sp-row' + (isSel ? ' on' : '') + '" data-act="sp.row" data-id="' + esc(r.id) + '">' +
        '<span class="sp-td-ck"><input type="checkbox" data-act="sp.sel" data-id="' + esc(r.id) + '"' +
        (isSel ? ' checked' : '') + ' /></span>' +
        COLS.map(function (c) {
          if (c.key === 'name') {
            return '<span class="sp-td sp-td-wide"><b>' + esc(r.name) + '</b>' +
              '<em>' + esc(r.sku) + ' · ' + esc(r.site) + '</em></span>';
          }
          if (c.key === 'statusLabel') {
            return '<span class="sp-td"><i class="sp-tag ' + tone + '">' + esc(r.statusIcon) + ' ' + esc(r.statusLabel) + '</i></span>';
          }
          if (c.key === 'daysLeft') {
            const d = num(r.daysLeft);
            return '<span class="sp-td sp-td-num' + (d <= 15 ? ' bad' : (d >= 120 ? ' warn' : '')) + '">' +
              (d >= 999 ? '—' : d + '天') + '</span>';
          }
          const v = r[c.key];
          return '<span class="sp-td' + (c.num ? ' sp-td-num' : '') + '">' +
            (c.num ? (num(v) ? fmt(v) : '—') : esc(v || '—')) + '</span>';
        }).join('') + '</div>';
    }).join('');

    const foot = selN ? '<div class="sp-bulk">' +
      '已选 <b>' + selN + '</b> 个 SKU' +
      '<span class="sp-bulk-sp">建议采购 <b>' + fmt(totalSuggestPurchase) + '</b> 件</span>' +
      '<span class="sp-bulk-sp">建议发货 <b>' + fmt(totalSuggestShip) + '</b> 件</span>' +
      '<div class="sp-bulk-ops">' +
      '<button class="btn sm" data-act="sp.bulk.po">批量生成采购单</button>' +
      '<button class="btn sm" data-act="sp.bulk.ship">批量生成发货计划</button>' +
      '<button class="btn sm ghost" data-act="sp.bulk.export">导出</button>' +
      '</div></div>' : '';

    return '<div class="sp-card sp-table-card">' +
      '<div class="sp-card-h"><b>全产品库存</b><span>' + rows.length + ' 个 SKU</span>' +
      '<button class="sp-link" data-act="sp.cols">自定义列</button></div>' +
      '<div class="sp-table">' + thead + body + '</div>' + foot + '</div>';
  }

  /* ================= 其余页签（骨架占位，后续逐个实现） ================= */
  /* ================= 02 智能备货 =================
   * 四层：① 计划设置 ② 备货计算表 ③ 单品分析 ④ 底部固定操作栏
   * 表格里「预测日销」和「实际采购」都可改，改完立刻按公式重算（不是等保存）。
   */
  function purchaseView() {
    const d = S.calc;
    if (!d) return '<div class="sp-card"><div class="sp-loading">正在计算备货需求…</div></div>';
    return planSettings() +
      '<div class="sp-grid">' +
      '<div class="sp-col-main">' + calcTable() + analysisPanel() + '</div>' +
      '<div class="sp-col-side">' + planSummary() + '</div>' +
      '</div>' + bottomBar();
  }

  /* 第一层：备货计划设置 */
  function planSettings() {
    const cfg = S.planCfg || {};
    return '<div class="sp-card sp-plancfg">' +
      '<div class="sp-card-h"><b>备货计划</b><span>设置范围与预测方式，下面会按这个口径重算</span></div>' +
      '<div class="sp-cfggrid">' +
      cfgField('计划名称', '<input class="input" id="spPlanName" value="' + esc(cfg.name || defaultPlanName()) + '" data-act="sp.plan.name" />') +
      cfgField('备货范围', '<select class="input" data-act="sp.plan.scope">' +
        ['全部产品', '仅需采购', '仅断货风险'].map(function (x) {
          return '<option' + ((cfg.scope || '全部产品') === x ? ' selected' : '') + '>' + x + '</option>';
        }).join('') + '</select>') +
      cfgField('销量预测方式', '<select class="input" data-act="sp.plan.mode">' +
        [['weighted', '历史加权'], ['ai', 'AI 综合'], ['manual', '人工指定']].map(function (x) {
          return '<option value="' + x[0] + '"' + ((cfg.forecastMode || 'weighted') === x[0] ? ' selected' : '') + '>' + x[1] + '</option>';
        }).join('') + '</select>') +
      cfgField('预测周期', '<select class="input" data-act="sp.plan.days">' +
        [30, 60, 90, 180].map(function (x) {
          return '<option value="' + x + '"' + (num(cfg.forecastDays, 90) === x ? ' selected' : '') + '>' + x + ' 天</option>';
        }).join('') + '</select>') +
      cfgField('备货策略', '<select class="input" data-act="sp.plan.strategy">' +
        [['steady', '稳健型（推荐）'], ['aggressive', '激进型'], ['light', '轻库存']].map(function (x) {
          return '<option value="' + x[0] + '"' + ((cfg.strategy || 'steady') === x[0] ? ' selected' : '') + '>' + x[1] + '</option>';
        }).join('') + '</select>') +
      cfgField('考虑活动', checkBox('sp.plan.promo', cfg.considerPromo !== false, '活动日历销量')) +
      cfgField('考虑在产', checkBox('sp.plan.prod', cfg.considerProduction !== false, '生产中库存')) +
      '</div>' +
      '<div class="sp-cfgops">' +
      '<button class="btn sm" data-act="sp.plan.history">历史计划</button>' +
      '<button class="btn sm" data-act="sp.plan.reset">↻ 重新计算</button>' +
      '</div></div>';
  }

  function cfgField(label, inner) {
    return '<div class="sp-cfgf"><label>' + esc(label) + '</label>' + inner + '</div>';
  }
  function checkBox(act, on, label) {
    return '<label class="sp-cb"><input type="checkbox" data-act="' + act + '"' + (on ? ' checked' : '') + ' />' +
      '<span>' + esc(label) + '</span></label>';
  }
  function defaultPlanName() {
    const d = new Date();
    return d.getFullYear() + '年' + (d.getMonth() + 1) + '月备货计划';
  }

  /* 第二层：备货计算表 */
  function calcTable() {
    const rows = arr(S.calc.rows);
    if (!rows.length) return '<div class="sp-card"><div class="sp-empty">没有需要备货的产品</div></div>';
    const selN = rows.filter(function (r) { return num(r.actual) > 0; }).length;

    const th = '<div class="sp-tr sp-th sp-tr-plan">' +
      '<span class="sp-td-ck"><input type="checkbox" data-act="sp.plan.selAll"' +
      (selN && selN === rows.length ? ' checked' : '') + ' /></span>' +
      '<span class="sp-td sp-td-wide">产品</span>' +
      '<span class="sp-td sp-td-num">7天日销</span>' +
      '<span class="sp-td sp-td-num">14天日销</span>' +
      '<span class="sp-td sp-td-num">30天日销</span>' +
      '<span class="sp-td sp-td-num">预测日销 ✎</span>' +
      '<span class="sp-td sp-td-num">目标库存</span>' +
      '<span class="sp-td sp-td-num">现有供应</span>' +
      '<span class="sp-td sp-td-num">建议采购</span>' +
      '<span class="sp-td sp-td-num">实际采购 ✎</span>' +
      '<span class="sp-td sp-td-num">金额</span>' +
      '</div>';

    const body = rows.map(function (r) {
      const focus = S.planFocus === r.id;
      return '<div class="sp-tr sp-row sp-tr-plan' + (focus ? ' on' : '') + '" data-act="sp.plan.focus" data-id="' + esc(r.id) + '">' +
        '<span class="sp-td-ck"><input type="checkbox" data-act="sp.plan.sel" data-id="' + esc(r.id) + '"' +
        (num(r.actual) > 0 ? ' checked' : '') + ' /></span>' +
        '<span class="sp-td sp-td-wide"><b>' + esc(r.name) + '</b><em>' + esc(r.sku) + '</em></span>' +
        '<span class="sp-td sp-td-num">' + (r.d7 === null ? '—' : r.d7) + '</span>' +
        '<span class="sp-td sp-td-num">' + (r.d14 === null ? '—' : r.d14) + '</span>' +
        '<span class="sp-td sp-td-num">' + (r.d30 === null ? '—' : r.d30) + '</span>' +
        '<span class="sp-td sp-td-num"><input class="sp-cell' + (r.dailyManual ? ' manual' : '') +
          '" value="' + r.daily + '" data-act="sp.plan.daily" data-id="' + esc(r.id) + '" title="可改，改完按新日销重算" /></span>' +
        '<span class="sp-td sp-td-num">' + fmt(r.targetStock) + '</span>' +
        '<span class="sp-td sp-td-num">' + fmt(r.supply) + '</span>' +
        '<span class="sp-td sp-td-num' + (r.suggest > 0 ? ' bad' : '') + '">' + fmt(r.suggest) + '</span>' +
        '<span class="sp-td sp-td-num"><input class="sp-cell' + (r.actualManual ? ' manual' : '') +
          '" value="' + r.actual + '" data-act="sp.plan.actual" data-id="' + esc(r.id) + '" title="可改，实际下单量" /></span>' +
        '<span class="sp-td sp-td-num">' + (r.amount ? money(r.amount) : '—') + '</span>' +
        '</div>';
    }).join('');

    return '<div class="sp-card sp-table-card">' +
      '<div class="sp-card-h"><b>备货需求计算</b><span>共 ' + rows.length + ' 个 SKU</span>' +
      '<span class="sp-hint-r">点行展开单品分析</span></div>' +
      '<div class="sp-table sp-table-plan">' + th + body + '</div></div>';
  }

  /* 第三层：单品分析（销量趋势 / 预测 / 参数 / 计算依据） */
  function analysisPanel() {
    const id = S.planFocus;
    if (!id) return '<div class="sp-card"><div class="sp-empty-sm">点表格里的某一行，查看单品备货分析</div></div>';
    const d = S.detail;
    if (!d || !d.ok) return '<div class="sp-card"><div class="sp-loading">正在分析…</div></div>';
    const c = d.calc;
    const tabs = [['basis', '计算依据'], ['param', '备货参数'], ['trend', '库存趋势']];
    const tab = S.analysisTab || 'basis';
    const tabBar = '<div class="sp-subtabs">' + tabs.map(function (t) {
      return '<button class="sp-subtab' + (tab === t[0] ? ' on' : '') + '" data-act="sp.analysisTab" data-k="' + t[0] + '">' +
        esc(t[1]) + '</button>';
    }).join('') + '</div>';

    let inner = '';
    if (tab === 'basis') {
      inner = '<div class="sp-steps">' + arr(c.steps).map(function (st, i) {
        return '<div class="sp-step"><span class="sp-step-n">' + (i + 1) + '</span>' +
          '<div class="sp-step-b"><b>' + esc(st.label) + '</b>' +
          '<em>' + esc(st.formula) + '</em></div>' +
          '<span class="sp-step-v">' + esc(st.value) + '</span></div>';
      }).join('') + '</div>' +
        (c.rawSuggest !== c.suggest ? '<div class="sp-step-note">原始需求 ' + c.rawSuggest +
          ' 件，按 MOQ / 整箱规则向上取整为 ' + c.suggest + ' 件（只向上，不会少采）</div>' : '');
    } else if (tab === 'param') {
      const p = c.params;
      inner = '<div class="sp-paramgrid">' +
        paramField('工厂生产周期', 'productionDays', p.productionDays, '天') +
        paramField('国内运输周期', 'domesticDays', p.domesticDays, '天') +
        paramField('国际物流周期', 'intlDays', p.intlDays, '天') +
        paramField('FBA入仓上架', 'fbaInboundDays', p.fbaInboundDays, '天') +
        paramField('安全库存', 'safetyDays', p.safetyDays, '天') +
        paramField('采购间隔', 'orderIntervalDays', p.orderIntervalDays, '天') +
        paramField('最小起订量 MOQ', 'moq', p.moq, '件') +
        paramField('每箱数量', 'boxQty', p.boxQty, '件/箱') +
        '</div>' +
        '<div class="sp-paramhint">改完参数会自动重算上表的建议采购量。' +
        '这些参数默认继承策略模板，改这里只影响当前 SKU。</div>';
    } else {
      inner = trendSvg(d.trend);
    }

    return '<div class="sp-card sp-analysis">' +
      '<div class="sp-card-h"><b>' + esc(d.sku.name) + '</b><span>' + esc(d.sku.sku) + ' · ' + esc(d.sku.site) + '</span>' +
      '<span class="sp-ana-days">可售 ' + num(d.trend.stockoutIn) + ' 天后断货</span></div>' +
      tabBar + '<div class="sp-ana-body">' + inner + '</div></div>';
  }

  function paramField(label, key, val, unit) {
    return '<div class="sp-pf"><label>' + esc(label) + '</label>' +
      '<div class="sp-pf-in"><input class="sp-cell" value="' + num(val) + '" data-act="sp.plan.param" data-k="' + key + '" />' +
      '<span>' + esc(unit) + '</span></div></div>';
  }

  /* 侧栏：计划汇总 */
  function planSummary() {
    const d = S.calc;
    const need = arr(d.rows).filter(function (r) { return num(r.actual) > 0; });
    return '<div class="sp-card sp-summary">' +
      '<div class="sp-card-h"><b>本计划汇总</b></div>' +
      '<div class="sp-sum-body">' +
      sumRow('涉及 SKU', fmt(need.length) + ' 个') +
      sumRow('采购总量', fmt(d.totalActual) + ' 件', 'big') +
      sumRow('预计金额', money(d.totalAmount), 'big') +
      '</div>' +
      (need.length ? '<div class="sp-sum-list">' + need.slice(0, 8).map(function (r) {
        return '<div class="sp-sum-item"><span>' + esc(r.name.slice(0, 16)) + '</span><b>' + fmt(r.actual) + '</b></div>';
      }).join('') + '</div>' : '') +
      '</div>';
  }

  function sumRow(label, val, cls) {
    return '<div class="sp-sumrow"><span>' + esc(label) + '</span>' +
      '<b class="' + (cls || '') + '">' + esc(val) + '</b></div>';
  }

  /* 第四层：底部固定操作栏 */
  function bottomBar() {
    const d = S.calc;
    const need = arr(d.rows).filter(function (r) { return num(r.actual) > 0; });
    return '<div class="sp-bottom">' +
      '<span>已选 <b>' + need.length + '</b> 个 SKU</span>' +
      '<span class="sp-bsep">｜</span>' +
      '<span>建议采购 <b>' + fmt(d.total) + '</b> 件</span>' +
      '<span class="sp-bsep">｜</span>' +
      '<span>实际采购 <b>' + fmt(d.totalActual) + '</b> 件</span>' +
      '<span class="sp-bsep">｜</span>' +
      '<span>预计金额 <b>' + money(d.totalAmount) + '</b></span>' +
      '<div class="sp-bops">' +
      '<button class="btn sm" data-act="sp.plan.export">导出 Excel</button>' +
      '<button class="btn sm" data-act="sp.plan.save">保存草稿</button>' +
      '<button class="btn primary sm" data-act="sp.plan.confirm">确认并生成采购单</button>' +
      '</div></div>';
  }
  /* ================= 03 采购跟进 ================= */
  function poView() {
    const d = S.po;
    if (!d) return '<div class="sp-card"><div class="sp-loading">正在读取采购单…</div></div>';
    const c = d.counts;
    const kpis = [
      { k: '', label: '全部', v: c.total, tone: '' },
      { k: 'pending', label: '待确认', v: c.pending, tone: 'gray' },
      { k: 'producing', label: '生产中', v: c.producing, tone: 'purple' },
      { k: 'partial', label: '部分交付', v: c.partial, tone: 'orange' },
      { k: 'delivered', label: '已入库', v: c.delivered, tone: 'green' },
      { k: 'delayed', label: '延期', v: c.delayed, tone: 'red' }
    ];
    return '<div class="sp-kpis sp-kpis-po">' + kpis.map(function (x) {
      const on = (S.poFilter || '') === x.k;
      return '<button class="sp-kpi' + (x.tone ? ' ' + x.tone : '') + (on ? ' on' : '') +
        '" data-act="sp.po.filter" data-k="' + x.k + '">' +
        '<div class="sp-kpi-h"><span>' + esc(x.label) + '</span></div>' +
        '<div class="sp-kpi-v">' + fmt(x.v) + '</div></button>';
    }).join('') + '</div>' + poTable();
  }

  function poTable() {
    const all = arr(S.po.rows);
    const f = S.poFilter || '';
    const rows = f ? all.filter(function (r) { return r.statusKey === f; }) : all;
    if (!rows.length) return '<div class="sp-card"><div class="sp-empty">没有符合条件的采购单</div></div>';
    const th = '<div class="sp-tr sp-th sp-tr-po">' +
      '<span class="sp-td">采购单号</span>' +
      '<span class="sp-td sp-td-wide">产品</span>' +
      '<span class="sp-td">供应商</span>' +
      '<span class="sp-td sp-td-num">采购量</span>' +
      '<span class="sp-td sp-td-num">已交付</span>' +
      '<span class="sp-td">预计交期</span>' +
      '<span class="sp-td sp-td-num">剩余天数</span>' +
      '<span class="sp-td">状态</span>' +
      '<span class="sp-td">操作</span></div>';
    const body = rows.map(function (r) {
      return '<div class="sp-tr sp-row sp-tr-po" data-act="sp.po.open" data-id="' + esc(r.id) + '">' +
        '<span class="sp-td sp-td-mono">' + esc(r.no) + '</span>' +
        '<span class="sp-td sp-td-wide"><b>' + esc(r.skuName) + '</b><em>' + esc(r.sku) + '</em>' +
        '<div class="sp-po-prog"><i style="width:' + r.progress + '%"></i></div></span>' +
        '<span class="sp-td">' + esc(r.supplier) + '</span>' +
        '<span class="sp-td sp-td-num">' + fmt(r.qty) + '</span>' +
        '<span class="sp-td sp-td-num">' + fmt(r.delivered) + '</span>' +
        '<span class="sp-td">' + esc(r.dueAt) + '</span>' +
        '<span class="sp-td sp-td-num' + (r.daysLeft < 0 ? ' bad' : (r.daysLeft <= 5 ? ' warn' : '')) + '">' +
          (r.daysLeft < 0 ? '逾期 ' + Math.abs(r.daysLeft) : r.daysLeft) + ' 天</span>' +
        '<span class="sp-td"><i class="sp-tag ' + r.statusTone + '">' + esc(r.statusLabel) + '</i></span>' +
        '<span class="sp-td"><button class="sp-mini" data-act="sp.po.open" data-id="' + esc(r.id) + '">跟进</button></span>' +
        '</div>';
    }).join('');
    return '<div class="sp-card sp-table-card">' +
      '<div class="sp-card-h"><b>采购订单</b><span>共 ' + rows.length + ' 张</span>' +
      '<span class="sp-hint-r">点行查看详情与跟进记录</span></div>' +
      '<div class="sp-table sp-table-po">' + th + body + '</div></div>' + poDrawer();
  }

  /* 采购单详情抽屉 */
  function poDrawer() {
    const id = S.poOpen;
    if (!id) return '';
    const po = arr(S.po && S.po.rows).find(function (x) { return x.id === id; });
    if (!po) return '';
    const logs = arr(po.logs);
    return '<div class="sp-drawer-mask" data-act="sp.po.close"></div>' +
      '<div class="sp-drawer">' +
      '<div class="sp-dr-h"><b>' + esc(po.no) + '</b>' +
      '<button class="sp-dr-x" data-act="sp.po.close">✕</button></div>' +
      '<div class="sp-dr-body">' +
      '<div class="sp-dr-sec"><div class="sp-dr-t">基本信息</div>' +
      drRow('产品', po.skuName + '（' + po.sku + '）') +
      drRow('供应商', po.supplier) +
      drRow('采购量', fmt(po.qty) + ' 件') +
      drRow('已交付', fmt(po.delivered) + ' 件（' + po.progress + '%）') +
      drRow('下单日期', po.orderAt) +
      drRow('预计交期', po.dueAt + (po.daysLeft < 0 ? '（逾期 ' + Math.abs(po.daysLeft) + ' 天）' : '')) +
      drRow('采购金额', money(po.amount)) +
      drRow('状态', po.statusLabel) +
      '</div>' +
      '<div class="sp-dr-sec"><div class="sp-dr-t">更新进度</div>' +
      '<div class="sp-dr-form">' +
      '<label>已交付数量<input class="input" id="spPoDelivered" value="' + num(po.delivered) + '" /></label>' +
      '<label>预计交期<input class="input" type="date" id="spPoDue" value="' + esc(po.dueAt) + '" /></label>' +
      '</div>' +
      '<textarea class="input sp-dr-note" id="spPoNote" rows="2" placeholder="跟进记录，例如：工厂反馈原材料不足，预计延期 5 天，已协商先交付 300 件"></textarea>' +
      '<div class="sp-dr-ops">' +
      '<button class="btn sm" data-act="sp.po.record" data-id="' + esc(po.id) + '">记录到货</button>' +
      '<button class="btn primary sm" data-act="sp.po.save" data-id="' + esc(po.id) + '">保存跟进</button>' +
      '</div></div>' +
      '<div class="sp-dr-sec"><div class="sp-dr-t">跟进记录（' + logs.length + '）</div>' +
      (logs.length ? '<div class="sp-timeline">' + logs.slice().reverse().map(function (l) {
        return '<div class="sp-tl-item"><span class="sp-tl-dot"></span>' +
          '<div class="sp-tl-b"><em>' + esc(String(l.at).slice(0, 16).replace('T', ' ')) + ' · ' + esc(l.actor) + '</em>' +
          '<p>' + esc(l.text) + '</p></div></div>';
      }).join('') + '</div>' : '<div class="sp-empty-sm">还没有跟进记录</div>') +
      '</div>' +
      (po.impact ? '<div class="sp-dr-impact">⚠ ' + esc(po.impact) + '</div>' : '') +
      '</div></div>';
  }

  function drRow(label, val) {
    return '<div class="sp-dr-row"><span>' + esc(label) + '</span><b>' + esc(val) + '</b></div>';
  }

  /* ================= 05 在途追踪 ================= */
  function trackView() {
    const d = S.track;
    if (!d) return '<div class="sp-card"><div class="sp-loading">正在读取在途货件…</div></div>';
    const c = d.counts;
    const kpis = [
      { k: '', label: '全部货件', v: c.total, tone: '' },
      { k: 'transit', label: '运输中', v: c.transit, tone: 'blue' },
      { k: 'receiving', label: '接收中', v: c.receiving, tone: 'purple' },
      { k: 'abnormal', label: '异常货件', v: c.abnormal, tone: 'red' }
    ];
    const all = arr(d.rows);
    const f = S.trackFilter || '';
    const rows = f === 'abnormal' ? all.filter(function (r) { return r.abnormal; })
      : (f ? all.filter(function (r) { return r.status === f; }) : all);
    const list = rows.map(function (r) {
      return '<div class="sp-tr sp-row sp-tr-track" data-act="sp.track.open" data-id="' + esc(r.id) + '">' +
        '<span class="sp-td sp-td-mono">' + esc(r.code) + '</span>' +
        '<span class="sp-td sp-td-wide"><b>' + esc(r.skuName) + '</b><em>' + esc(r.site) + ' · ' + esc(r.carrier || r.channel) + '</em></span>' +
        '<span class="sp-td sp-td-num">' + fmt(r.qty) + '</span>' +
        '<span class="sp-td sp-td-num">' + fmt(r.listedQty) + '</span>' +
        '<span class="sp-td sp-td-num">' + fmt(r.pending) + '</span>' +
        '<span class="sp-td">' + esc(r.etaListed) + '</span>' +
        '<span class="sp-td"><div class="sp-po-prog"><i style="width:' + r.progress + '%"></i></div>' +
          '<em class="sp-trk-p">' + r.progress + '%</em></span>' +
        '<span class="sp-td">' + (r.abnormal
          ? '<i class="sp-tag ' + r.abnormal.tone + '">⚠ 异常</i>'
          : '<i class="sp-tag ' + (r.status === 'listed' ? 'green' : (r.status === 'receiving' ? 'purple' : 'blue')) + '">' +
            esc(r.status === 'listed' ? '已上架' : (r.status === 'receiving' ? '接收中' : '运输中')) + '</i>') + '</span>' +
        '</div>';
    }).join('');
    return '<div class="sp-kpis sp-kpis-po">' + kpis.map(function (x) {
      const on = (S.trackFilter || '') === x.k;
      return '<button class="sp-kpi' + (x.tone ? ' ' + x.tone : '') + (on ? ' on' : '') +
        '" data-act="sp.track.filter" data-k="' + x.k + '">' +
        '<div class="sp-kpi-h"><span>' + esc(x.label) + '</span></div>' +
        '<div class="sp-kpi-v">' + fmt(x.v) + '</div></button>';
    }).join('') + '</div>' +
      '<div class="sp-card sp-table-card">' +
      '<div class="sp-card-h"><b>货件追踪</b><span>' + rows.length + ' 个货件</span></div>' +
      '<div class="sp-table sp-table-track">' +
      '<div class="sp-tr sp-th sp-tr-track"><span class="sp-td">货件编号</span>' +
      '<span class="sp-td sp-td-wide">产品</span>' +
      '<span class="sp-td sp-td-num">发货量</span>' +
      '<span class="sp-td sp-td-num">已上架</span>' +
      '<span class="sp-td sp-td-num">待上架</span>' +
      '<span class="sp-td">预计上架</span>' +
      '<span class="sp-td">进度</span>' +
      '<span class="sp-td">状态</span></div>' + list + '</div></div>' + trackDrawer();
  }

  function trackDrawer() {
    const id = S.trackOpen;
    if (!id) return '';
    const t = arr(S.track && S.track.rows).find(function (x) { return x.id === id; });
    if (!t) return '';
    const nodes = arr(t.nodes);
    return '<div class="sp-drawer-mask" data-act="sp.track.close"></div>' +
      '<div class="sp-drawer">' +
      '<div class="sp-dr-h"><b>' + esc(t.code) + '</b>' +
      '<button class="sp-dr-x" data-act="sp.track.close">✕</button></div>' +
      '<div class="sp-dr-body">' +
      (t.abnormal ? '<div class="sp-dr-impact">⚠ ' + esc(t.abnormal.text) + '</div>' : '') +
      '<div class="sp-dr-sec"><div class="sp-dr-t">基本信息</div>' +
      drRow('产品', t.skuName + '（' + t.sku + '）') +
      drRow('站点', t.site) +
      drRow('物流商 / 渠道', (t.carrier || '—') + ' · ' + (t.channel || '—')) +
      drRow('发货量', fmt(t.qty) + ' 件') +
      drRow('已上架 / 待上架', fmt(t.listedQty) + ' / ' + fmt(t.pending) + ' 件') +
      drRow('预计上架', t.etaListed) +
      '</div>' +
      '<div class="sp-dr-sec"><div class="sp-dr-t">物流轨迹</div>' +
      '<div class="sp-track-nodes">' + nodes.map(function (n) {
        return '<div class="sp-node' + (n.done ? ' done' : '') + '">' +
          '<span class="sp-node-dot">' + (n.done ? '✓' : '') + '</span>' +
          '<div class="sp-node-b"><b>' + esc(n.label) + '</b><em>' + esc(n.at || '') + '</em></div>' +
          (!n.done ? '<button class="sp-mini" data-act="sp.track.node" data-id="' + esc(t.id) +
            '" data-k="' + esc(n.key) + '">标记完成</button>' : '') +
          '</div>';
      }).join('') + '</div></div>' +
      '<div class="sp-dr-sec"><div class="sp-dr-t">更新上架数量</div>' +
      '<div class="sp-dr-form"><label>已上架数量<input class="input" id="spTrkListed" value="' + num(t.listedQty) + '" /></label>' +
      '<label>预计上架日<input class="input" type="date" id="spTrkEta" value="' + esc(t.etaListed) + '" /></label></div>' +
      '<div class="sp-dr-ops"><button class="btn primary sm" data-act="sp.track.save" data-id="' + esc(t.id) + '">保存</button></div>' +
      '</div>' +
      '</div></div>';
  }
  /* ================= 04 智能发货 =================
   * 四步工作流：① 选择产品 → ② 制定方案 → ③ 装箱计算 → ④ 确认发货
   * 每一步都能回退改，改完影响会同步到后面的步骤。
   */
  function shipView() {
    const pool = S.shipPool;
    if (!pool) return '<div class="sp-card"><div class="sp-loading">正在读取待发货产品…</div></div>';
    const step = num(S.shipStep, 1);
    return stepBar(step) +
      (step === 1 ? shipStep1() : '') +
      (step === 2 ? shipStep2() : '') +
      (step === 3 ? shipStep3() : '') +
      (step === 4 ? shipStep4() : '');
  }

  function stepBar(cur) {
    const steps = ['选择产品', '制定方案', '装箱计算', '确认发货'];
    return '<div class="sp-steps_bar">' + steps.map(function (n, i) {
      const no = i + 1;
      const cls = no < cur ? 'done' : (no === cur ? 'on' : '');
      return '<button class="sp-stepb ' + cls + '" data-act="sp.ship.goto" data-n="' + no + '">' +
        '<span class="sp-stepb-n">' + (no < cur ? '✓' : no) + '</span>' +
        '<span>' + esc(n) + '</span></button>' +
        (i < steps.length - 1 ? '<i class="sp-stepb-line' + (no < cur ? ' done' : '') + '"></i>' : '');
    }).join('') + '</div>';
  }

  /* 第一步：选择发货产品 */
  function shipStep1() {
    const rows = arr(S.shipPool.rows);
    const sel = S.shipSel || {};
    const selN = rows.filter(function (r) { return sel[r.id] && num(r.qty) > 0; }).length;
    const th = '<div class="sp-tr sp-th sp-tr-ship">' +
      '<span class="sp-td-ck"><input type="checkbox" data-act="sp.ship.selAll"' +
      (selN && selN === rows.length ? ' checked' : '') + ' /></span>' +
      '<span class="sp-td sp-td-wide">产品</span>' +
      '<span class="sp-td sp-td-num">国内可用</span>' +
      '<span class="sp-td sp-td-num">FBA可售</span>' +
      '<span class="sp-td sp-td-num">在途</span>' +
      '<span class="sp-td sp-td-num">日均销量</span>' +
      '<span class="sp-td sp-td-num">可售天数</span>' +
      '<span class="sp-td sp-td-num">建议发货</span>' +
      '<span class="sp-td">最晚发货日</span>' +
      '<span class="sp-td">推荐渠道</span>' +
      '<span class="sp-td sp-td-num">本次发货 ✎</span></div>';
    const body = rows.map(function (r) {
      const qty = sel[r.id] ? num(sel[r.id]) : 0;
      const on = qty > 0;
      return '<div class="sp-tr sp-row sp-tr-ship' + (on ? ' on' : '') + '">' +
        '<span class="sp-td-ck"><input type="checkbox" data-act="sp.ship.sel" data-id="' + esc(r.id) + '"' +
        (on ? ' checked' : '') + ' /></span>' +
        '<span class="sp-td sp-td-wide"><b>' + esc(r.name) + '</b><em>' + esc(r.sku) + ' · ' + esc(r.site) + '</em></span>' +
        '<span class="sp-td sp-td-num">' + fmt(r.domestic) + '</span>' +
        '<span class="sp-td sp-td-num">' + fmt(r.fbaAvailable) + '</span>' +
        '<span class="sp-td sp-td-num">' + fmt(r.inTransit) + '</span>' +
        '<span class="sp-td sp-td-num">' + r.daily + '</span>' +
        '<span class="sp-td sp-td-num' + (r.daysLeft <= 15 ? ' bad' : '') + '">' + r.daysLeft + '天</span>' +
        '<span class="sp-td sp-td-num' + (r.suggest > 0 ? ' bad' : '') + '">' + fmt(r.suggest) + '</span>' +
        '<span class="sp-td' + (r.latest === '今天' ? ' bad' : '') + '">' + esc(r.latest) + '</span>' +
        '<span class="sp-td"><i class="sp-tag ' + (r.channel === '空运' ? 'orange' : (r.channel === '海运' ? 'blue' : 'gray')) + '">' +
          esc(r.channel) + '</i></span>' +
        '<span class="sp-td sp-td-num"><input class="sp-cell" value="' + (qty || '') + '" placeholder="' +
          (r.suggest || 0) + '" data-act="sp.ship.qty" data-id="' + esc(r.id) + '" /></span>' +
        '</div>';
    }).join('');
    const total = rows.reduce(function (a, r) { return a + (sel[r.id] ? num(sel[r.id]) : 0); }, 0);
    return '<div class="sp-card sp-table-card">' +
      '<div class="sp-card-h"><b>待发货产品池</b><span>勾选要发的产品，填写本次发货数量</span>' +
      '<span class="sp-hint-r">共 ' + rows.length + ' 个 SKU</span></div>' +
      '<div class="sp-table sp-table-ship">' + th + body + '</div>' +
      '<div class="sp-bottom">' +
      '<span>已选 <b>' + selN + '</b> 个 SKU</span><span class="sp-bsep">｜</span>' +
      '<span>本次发货 <b>' + fmt(total) + '</b> 件</span>' +
      '<div class="sp-bops">' +
      '<button class="btn sm" data-act="sp.ship.auto">⚡ 自动挑选需要发货的</button>' +
      '<button class="btn primary sm" data-act="sp.ship.goto" data-n="2"' + (total > 0 ? '' : ' disabled') + '>下一步：制定方案</button>' +
      '</div></div></div>';
  }

  /* 第二步：物流方案对比 */
  function shipStep2() {
    const cmp = S.shipCompare;
    if (!cmp) return '<div class="sp-card"><div class="sp-loading">正在计算物流方案…</div></div>';
    if (!cmp.ok) return '<div class="sp-card"><div class="sp-empty">' + esc(cmp.error || '计算失败') + '</div></div>';
    const plans = arr(cmp.plans);
    const cards = plans.map(function (p) {
      const icon = p.name === '全海运' ? '🚢' : (p.name === '全空运' ? '✈️' : '⭐');
      return '<div class="sp-plan-card' + (p.recommended ? ' rec' : '') + '">' +
        (p.recommended ? '<span class="sp-rec-tag">优先推荐</span>' : '') +
        '<div class="sp-pc-h"><i>' + icon + '</i><b>' + esc(p.name) + '</b></div>' +
        '<div class="sp-pc-rows">' +
        pcRow('海运数量', fmt(p.seaQty) + ' 件') +
        pcRow('空运数量', fmt(p.airQty) + ' 件') +
        pcRow('预计费用', money(p.fee), 'strong') +
        pcRow('预计断货', p.outDays > 0 ? p.outDays + ' 天' : '0 天', p.outDays > 0 ? 'bad' : 'good') +
        pcRow('到齐时效', p.arriveDays + ' 天') +
        '</div>' +
        '<button class="btn sm' + (p.recommended ? ' primary' : '') + '" data-act="sp.ship.pick" data-k="' +
          esc(p.name) + '">选择此方案</button></div>';
    }).join('');

    const rec = cmp.recommend;
    const reason = '当前可售约 ' + Math.floor(num(cmp.sku && cmp.sku.fbaAvailable) / Math.max(1, num(cmp.basis[0] && 0) + 1)) +
      '，' + '到上架前缺口 ' + fmt(cmp.gapQty) + ' 件。建议空运 ' + fmt(rec.airQty) + ' 件覆盖缺口，其余 ' +
      fmt(rec.seaQty) + ' 件走海运' +
      (cmp.saving > 0 ? '，相比全部空运省 ' + money(cmp.saving) : '') + '。';

    /* 三方案库存曲线叠在一张图里对比 */
    const curve = shipCurve(cmp);

    return '<div class="sp-card"><div class="sp-card-h"><b>AI 物流方案对比</b>' +
      '<span>' + esc(cmp.sku.name) + ' · 本次发货 ' + fmt(cmp.qty) + ' 件</span></div>' +
      '<div class="sp-plans">' + cards + '</div>' +
      '<div class="sp-reason"><b>✦ AI 建议</b><p>' + esc(reason) + '</p>' +
      (cmp.tradeoff ? '<p class="sp-tradeoff">⚖ ' + esc(cmp.tradeoff.text) + '，是否接受由你决定。</p>' : '') +
      '</div>' +
      curve +
      '<div class="sp-bottom"><span>物流预算 <b>' + money(rec.fee) + '</b></span>' +
      '<span class="sp-bsep">｜</span><span>预计断货 <b>' + (rec.outDays || 0) + '</b> 天</span>' +
      '<div class="sp-bops"><button class="btn sm" data-act="sp.ship.goto" data-n="1">← 上一步</button>' +
      '<button class="btn primary sm" data-act="sp.ship.goto" data-n="3">下一步：装箱计算</button></div></div></div>';
  }

  function pcRow(label, val, cls) {
    return '<div class="sp-pcrow"><span>' + esc(label) + '</span><b class="' + (cls || '') + '">' + esc(val) + '</b></div>';
  }

  /* 三方案库存曲线对比 */
  function shipCurve(cmp) {
    const curves = cmp.curves || {};
    const keys = ['allSea', 'combo', 'allAir'];
    const colors = { allSea: '#8B85A8', combo: '#6C5CE7', allAir: '#E8A33F' };
    const names = { allSea: '全海运', combo: '海空结合', allAir: '全空运' };
    const len = Math.max.apply(null, keys.map(function (k) { return (curves[k] || []).length; }).concat([1]));
    if (!len) return '';
    const maxY = Math.max.apply(null, keys.reduce(function (a, k) {
      return a.concat(curves[k] || []);
    }, []).concat([1]));
    const W = 520, H = 110, pad = 5;
    const x = function (i) { return pad + i * (W - pad * 2) / Math.max(1, len - 1); };
    const y = function (v) { return H - pad - (v / maxY) * (H - pad * 2); };
    const paths = keys.map(function (k) {
      const c = curves[k] || [];
      const d = c.map(function (v, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1); }).join(' ');
      return '<path d="' + d + '" fill="none" stroke="' + colors[k] + '" stroke-width="1.6"' +
        (k === 'combo' ? ' stroke-width="2.2"' : ' opacity="0.75"') + '/>';
    }).join('');
    return '<div class="sp-curve"><div class="sp-curve-h">未来 60 天库存对比</div>' +
      '<svg viewBox="0 0 ' + W + ' ' + H + '" class="sp-curve-svg">' + paths + '</svg>' +
      '<div class="sp-curve-legend">' + keys.map(function (k) {
        return '<span><i style="background:' + colors[k] + '"></i>' + names[k] + '</span>';
      }).join('') + '</div></div>';
  }

  /* 第三步：装箱计算 */
  function shipStep3() {
    const pk = S.shipPacking;
    if (!pk) return '<div class="sp-card"><div class="sp-loading">正在计算装箱…</div></div>';
    if (!pk.ok) return '<div class="sp-card"><div class="sp-empty">装箱计算失败</div></div>';
    const rows = arr(pk.rows);
    const t = pk.total;
    const th = '<div class="sp-tr sp-th sp-tr-pack">' +
      '<span class="sp-td sp-td-wide">产品</span>' +
      '<span class="sp-td sp-td-num">发货数量</span>' +
      '<span class="sp-td sp-td-num">每箱数量</span>' +
      '<span class="sp-td sp-td-num">箱数</span>' +
      '<span class="sp-td sp-td-num">尾箱</span>' +
      '<span class="sp-td sp-td-num">单箱重量</span>' +
      '<span class="sp-td">外箱尺寸</span>' +
      '<span class="sp-td sp-td-num">总重量</span>' +
      '<span class="sp-td sp-td-num">总体积</span></div>';
    const body = rows.map(function (r) {
      return '<div class="sp-tr sp-tr-pack' + (r.missing ? ' miss' : '') + '">' +
        '<span class="sp-td sp-td-wide"><b>' + esc(r.name || r.sku) + '</b>' +
        (r.attrs && r.attrs.length ? '<em>' + esc(r.attrs.join(' · ')) + '</em>' : '') + '</span>' +
        '<span class="sp-td sp-td-num">' + fmt(r.qty) + '</span>' +
        '<span class="sp-td sp-td-num">' + (r.boxQty || '—') + '</span>' +
        '<span class="sp-td sp-td-num">' + fmt(r.boxes) + '</span>' +
        '<span class="sp-td sp-td-num">' + (r.tail || '—') + '</span>' +
        '<span class="sp-td sp-td-num">' + (r.boxWeight ? r.boxWeight + 'kg' : '—') + '</span>' +
        '<span class="sp-td">' + (r.boxQty ? (r.boxLength + '×' + r.boxWidth + '×' + r.boxHeight) : '—') + '</span>' +
        '<span class="sp-td sp-td-num">' + (r.totalWeight ? r.totalWeight + 'kg' : '—') + '</span>' +
        '<span class="sp-td sp-td-num">' + (r.totalVol ? r.totalVol + 'm³' : '—') + '</span>' +
        '</div>';
    }).join('');
    const miss = rows.filter(function (r) { return r.missing; });
    return '<div class="sp-card sp-table-card">' +
      '<div class="sp-card-h"><b>装箱计算</b><span>包装参数取自产品资料库</span></div>' +
      (miss.length ? '<div class="sp-warn">⚠ ' + miss.length + ' 个产品缺少包装参数（每箱数量/单箱重量/外箱尺寸），已标黄，建议补充后再发货</div>' : '') +
      '<div class="sp-table sp-table-pack">' + th + body + '</div>' +
      '<div class="sp-packsum">' +
      psItem('发货总数', fmt(t.qty) + ' 件') +
      psItem('总箱数', fmt(t.boxes) + ' 箱') +
      psItem('实际总重', t.weight + ' kg') +
      psItem('总体积', t.vol + ' m³') +
      psItem('体积重', t.volumeWeight + ' kg') +
      psItem('计费重量', t.chargeWeight + ' kg', 'strong') +
      '</div>' +
      '<div class="sp-packhint">计费重量取「实际重量」与「体积重量（体积×167）」较大者，这是物流商的实际计费口径。</div>' +
      '<div class="sp-bottom"><span>总箱数 <b>' + fmt(t.boxes) + '</b></span><span class="sp-bsep">｜</span>' +
      '<span>计费重 <b>' + t.chargeWeight + ' kg</b></span>' +
      '<div class="sp-bops"><button class="btn sm" data-act="sp.ship.goto" data-n="2">← 上一步</button>' +
      '<button class="btn primary sm" data-act="sp.ship.goto" data-n="4">下一步：确认发货</button></div></div></div>';
  }

  function psItem(label, val, cls) {
    return '<div class="sp-ps"><span>' + esc(label) + '</span><b class="' + (cls || '') + '">' + esc(val) + '</b></div>';
  }

  /* 第四步：确认发货 */
  function shipStep4() {
    const pk = S.shipPacking;
    const cmp = S.shipCompare;
    if (!pk || !cmp) return '<div class="sp-card"><div class="sp-empty">请先完成前面步骤</div></div>';
    const picked = S.shipPick || (cmp.recommend && cmp.recommend.name) || '海空结合';
    const plan = (cmp.plans || []).find(function (x) { return x.name === picked; }) || cmp.recommend;
    const carrier = (S.shipCarrier || (cmp.channels && cmp.channels.air && /空运/.test(picked) ? cmp.channels.air.name : (cmp.channels && cmp.channels.sea ? cmp.channels.sea.name : ''))) || '待指定';
    const etaDays = num(S.shipEta, /空运/.test(picked) ? (cmp.channels.air ? cmp.channels.air.days : 6) : (cmp.channels.sea ? cmp.channels.sea.days : 25));

    const list = arr(pk.rows).map(function (r) {
      return '<div class="sp-cf-row"><span>' + esc(r.name || r.sku) + '</span>' +
        '<b>' + fmt(r.qty) + ' 件</b><em>' + fmt(r.boxes) + ' 箱</em></div>';
    }).join('');

    return '<div class="sp-card sp-confirm">' +
      '<div class="sp-card-h"><b>确认发货</b><span>确认后会扣减国内库存并生成在途货件</span></div>' +
      '<div class="sp-cf-grid">' +
      '<div class="sp-cf-block"><div class="sp-cf-h">发货内容</div>' + list +
      '<div class="sp-cf-total">合计 <b>' + fmt(pk.total.qty) + '</b> 件 · <b>' + fmt(pk.total.boxes) + '</b> 箱 · ' +
      pk.total.chargeWeight + ' kg 计费重</div></div>' +
      '<div class="sp-cf-block"><div class="sp-cf-h">物流信息</div>' +
      '<div class="sp-cf-field"><label>物流方案</label><b>' + esc(picked) + '</b></div>' +
      '<div class="sp-cf-field"><label>物流商</label>' +
        '<input class="input" value="' + esc(carrier) + '" data-act="sp.ship.carrier" /></div>' +
      '<div class="sp-cf-field"><label>预计时效</label>' +
        '<input class="input" value="' + etaDays + '" data-act="sp.ship.eta" /><span>天</span></div>' +
      '<div class="sp-cf-field"><label>预计上架</label><b>' + esc(core0.dayStr(etaDays)) + '</b></div>' +
      '<div class="sp-cf-field"><label>预计物流费</label><b>' + money(plan.fee) + '</b></div>' +
      '</div></div>' +
      '<div class="sp-bottom"><span>本次发货 <b>' + fmt(pk.total.qty) + '</b> 件</span>' +
      '<span class="sp-bsep">｜</span><span>物流费 <b>' + money(plan.fee) + '</b></span>' +
      '<div class="sp-bops">' +
      '<button class="btn sm" data-act="sp.ship.exportPack">导出装箱单</button>' +
      '<button class="btn sm" data-act="sp.ship.goto" data-n="3">← 上一步</button>' +
      '<button class="btn primary sm" data-act="sp.ship.confirm">确认发货</button></div></div></div>';
  }

  /* 前端也需要 dayStr，避免依赖后端 */
  const core0 = {
    dayStr: function (n) { return new Date(Date.now() + (n || 0) * 86400000).toISOString().slice(0, 10); }
  };
  /* ================= 06 策略配置 =================
   * 左侧二级菜单 + 右侧配置表单。这里是整个助手的「规则中心」：
   * 备货策略、销量预测权重、供应商、物流渠道、包装参数、预警、定时任务。
   */
  const CFG_TABS = [
    { k: 'strategy', n: '备货策略', icon: '◈' },
    { k: 'forecast', n: '销量预测', icon: '◔' },
    { k: 'supplier', n: '供应商', icon: '▤' },
    { k: 'logistics', n: '物流渠道', icon: '➤' },
    { k: 'pack', n: '包装参数', icon: '▥' },
    { k: 'alert', n: '异常预警', icon: '⚑' },
    { k: 'task', n: '定时任务', icon: '◷' },
    { k: 'push', n: '推送设置', icon: '✈' }
  ];

  function configView() {
    const d = S.cfg;
    if (!d) return '<div class="sp-card"><div class="sp-loading">正在读取配置…</div></div>';
    const cur = S.cfgTab || 'strategy';
    return '<div class="sp-cfgwrap">' +
      '<div class="sp-cfgmenu">' + CFG_TABS.map(function (t) {
        return '<button class="sp-cfgm' + (cur === t.k ? ' on' : '') +
          '" data-act="sp.cfg.tab" data-k="' + t.k + '"><i>' + t.icon + '</i>' + esc(t.n) + '</button>';
      }).join('') + '</div>' +
      '<div class="sp-cfgmain">' + cfgBody(cur, d) + '</div></div>';
  }

  function cfgBody(k, d) {
    if (k === 'strategy') return cfgStrategy(d);
    if (k === 'forecast') return cfgForecast(d);
    if (k === 'supplier') return cfgSupplier(d);
    if (k === 'logistics') return cfgLogistics(d);
    if (k === 'pack') return cfgPack(d);
    if (k === 'alert') return cfgAlert(d);
    if (k === 'task') return cfgTask(d);
    if (k === 'push') return cfgPush(d);
    return '';
  }

  function cfgCard(title, sub, body, ops) {
    return '<div class="sp-card"><div class="sp-card-h"><b>' + esc(title) + '</b>' +
      (sub ? '<span>' + esc(sub) + '</span>' : '') +
      (ops ? '<div class="sp-cfgops-r">' + ops + '</div>' : '') + '</div>' +
      '<div class="sp-cfgbody">' + body + '</div></div>';
  }

  /* ① 备货策略模板 */
  function cfgStrategy(d) {
    const list = arr(d.strategies);
    const rows = list.map(function (x) {
      return '<tr>' +
        '<td><b>' + esc(x.name) + '</b>' + (x.stopPurchase ? ' <i class="sp-tag red">停止采购</i>' : '') + '</td>' +
        '<td>' + num(x.safetyDays) + ' 天</td>' +
        '<td>' + (num(x.orderInterval) ? num(x.orderInterval) + ' 天' : '—') + '</td>' +
        '<td>' + esc({ weighted: '历史加权', manual: '人工指定', ai: 'AI 综合' }[x.forecast] || x.forecast) + '</td>' +
        '<td>' + esc((x.applyLifecycle || []).map(lifecycleLabel).join('、') || '—') + '</td>' +
        '<td>' + esc(x.note || '') + '</td>' +
        '<td><button class="sp-mini" data-act="sp.cfg.strategy.edit" data-id="' + esc(x.id) + '">编辑</button></td>' +
        '</tr>';
    }).join('');
    return cfgCard('备货策略模板', '不同生命周期用不同备货逻辑，避免新品也按老品的量备货',
      '<table class="sp-table-simple"><thead><tr>' +
      '<th>策略名称</th><th>安全库存</th><th>采购间隔</th><th>销量预测</th><th>适用阶段</th><th>说明</th><th></th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table>',
      '<button class="btn sm" data-act="sp.cfg.strategy.add">＋ 新建策略</button>') +
      (S.cfgEditing ? strategyForm(S.cfgEditing, d) : '');
  }

  function strategyForm(x, d) {
    const isNew = !x.id;
    return '<div class="sp-card sp-cfgform"><div class="sp-card-h"><b>' +
      (isNew ? '新建备货策略' : '编辑策略：' + esc(x.name)) + '</b>' +
      '<button class="sp-dr-x" data-act="sp.cfg.cancel">✕</button></div>' +
      '<div class="sp-cfgbody"><div class="sp-cfggrid">' +
      cfgField('策略名称', '<input class="input" id="cfgName" value="' + esc(x.name || '') + '" />') +
      cfgField('安全库存（天）', '<input class="input" id="cfgSafety" value="' + num(x.safetyDays) + '" />') +
      cfgField('采购间隔（天）', '<input class="input" id="cfgInterval" value="' + num(x.orderInterval) + '" />') +
      cfgField('销量预测', '<select class="input" id="cfgForecast">' +
        [['weighted', '历史加权'], ['manual', '人工指定'], ['ai', 'AI 综合']].map(function (o) {
          return '<option value="' + o[0] + '"' + (x.forecast === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') + '</select>') +
      cfgField('适用阶段', '<select class="input" id="cfgLife" multiple size="4">' +
        arr(d.lifecycle).map(function (l) {
          const on = arr(x.applyLifecycle).indexOf(l.key) >= 0;
          return '<option value="' + l.key + '"' + (on ? ' selected' : '') + '>' + esc(l.label) + '</option>';
        }).join('') + '</select>') +
      cfgField('说明', '<input class="input" id="cfgNote" value="' + esc(x.note || '') + '" />') +
      '</div>' +
      '<label class="sp-cb sp-cb-line"><input type="checkbox" id="cfgStop"' + (x.stopPurchase ? ' checked' : '') + ' />' +
      '<span>该策略下停止采购（清仓期用）</span></label>' +
      '<div class="sp-cfgops"><button class="btn sm" data-act="sp.cfg.cancel">取消</button>' +
      '<button class="btn primary sm" data-act="sp.cfg.strategy.save" data-id="' + esc(x.id || '') + '">保存策略</button></div>' +
      '</div></div>';
  }

  /* ② 销量预测权重 */
  function cfgForecast(d) {
    const w = arr(S.cfgWeights).length ? S.cfgWeights : [
      { k: 'd7', label: '近 7 天销量', v: 50 },
      { k: 'd14', label: '近 14 天销量', v: 30 },
      { k: 'd30', label: '近 30 天销量', v: 20 }
    ];
    const sum = w.reduce(function (a, x) { return a + num(x.v); }, 0);
    const toggles = [
      ['排除断货期间销量影响', true],
      ['识别异常订单', true],
      ['单独处理促销期间销量', true],
      ['关联未来活动日历', true],
      ['关联新品推广计划', true],
      ['考虑季节性变化', true],
      ['参考广告预算变化', false]
    ];
    return cfgCard('销量预测配置', '预测日销 = Σ(各窗口日均 × 权重)，权重之和应为 100%',
      '<div class="sp-weight-list">' + w.map(function (x) {
        return '<div class="sp-weight"><label>' + esc(x.label) + '</label>' +
          '<input class="input sp-weight-n" value="' + num(x.v) + '" data-act="sp.cfg.weight" data-k="' + x.k + '" />' +
          '<span>%</span></div>';
      }).join('') +
      '<div class="sp-weight-sum' + (sum === 100 ? ' ok' : ' bad') + '">合计 <b>' + sum + '%</b>' +
      (sum === 100 ? '（正确）' : '（应为 100%，当前偏差 ' + (sum - 100) + '%）') + '</div></div>' +
      '<div class="sp-demo">示例：22 × 50% + 20 × 30% + 18 × 20% = <b>20.6 件/天</b></div>' +
      '<div class="sp-cfgtoggles">' + toggles.map(function (t, i) {
        return '<label class="sp-cb sp-cb-line"><input type="checkbox" data-act="sp.cfg.flag" data-i="' + i + '"' +
          (t[1] ? ' checked' : '') + ' /><span>' + esc(t[0]) + '</span></label>';
      }).join('') + '</div>',
      '<button class="btn primary sm" data-act="sp.cfg.forecast.save">保存预测配置</button>');
  }

  /* ③ 供应商 */
  function cfgSupplier(d) {
    const rows = arr(d.suppliers).map(function (x) {
      return '<tr><td><b>' + esc(x.name) + '</b></td><td>' + esc(x.products || '') + '</td>' +
        '<td>' + num(x.leadDays) + ' 天</td><td>' + fmt(x.moq) + '</td>' +
        '<td>' + num(x.domesticDays) + ' 天</td><td>' + esc(x.contact || '') + '</td></tr>';
    }).join('');
    return cfgCard('供应商管理', '生产周期直接影响补货提前期，务必填准',
      '<table class="sp-table-simple"><thead><tr><th>供应商</th><th>对应产品</th><th>生产周期</th>' +
      '<th>MOQ</th><th>国内运输</th><th>联系人</th></tr></thead><tbody>' + rows + '</tbody></table>',
      '<button class="btn sm" data-act="sp.cfg.supplier.add">＋ 新增供应商</button>') +
      (S.cfgSupEdit ? supplierForm(S.cfgSupEdit) : '');
  }

  function supplierForm(x) {
    return '<div class="sp-card sp-cfgform"><div class="sp-card-h"><b>' + (x.id ? '编辑供应商' : '新增供应商') + '</b>' +
      '<button class="sp-dr-x" data-act="sp.cfg.cancel">✕</button></div>' +
      '<div class="sp-cfgbody"><div class="sp-cfggrid">' +
      cfgField('供应商名称', '<input class="input" id="supName" value="' + esc(x.name || '') + '" />') +
      cfgField('对应产品', '<input class="input" id="supProducts" value="' + esc(x.products || '') + '" />') +
      cfgField('生产周期（天）', '<input class="input" id="supLead" value="' + num(x.leadDays) + '" />') +
      cfgField('MOQ（件）', '<input class="input" id="supMoq" value="' + num(x.moq) + '" />') +
      cfgField('国内运输（天）', '<input class="input" id="supDom" value="' + num(x.domesticDays) + '" />') +
      cfgField('联系人', '<input class="input" id="supContact" value="' + esc(x.contact || '') + '" />') +
      '</div><div class="sp-cfgops"><button class="btn sm" data-act="sp.cfg.cancel">取消</button>' +
      '<button class="btn primary sm" data-act="sp.cfg.supplier.save" data-id="' + esc(x.id || '') + '">保存</button></div>' +
      '</div></div>';
  }

  /* ④ 物流渠道 */
  function cfgLogistics(d) {
    const rows = arr(d.logistics).map(function (x) {
      return '<tr><td><b>' + esc(x.carrier) + '</b></td><td>' + esc(x.country || '全部') + '</td>' +
        '<td><i class="sp-tag ' + (/空运/.test(x.channel) ? 'orange' : 'blue') + '">' + esc(x.channel) + '</i></td>' +
        '<td>' + num(x.days) + ' 天</td>' +
        '<td>¥' + num(x.price) + ' / ' + esc(x.unit || 'kg') + '</td>' +
        '<td>' + esc(x.note || '') + '</td></tr>';
    }).join('');
    return cfgCard('物流渠道管理', '报价按 元/kg 或 元/m³ 填，系统会按产品重量折算到单件成本',
      '<table class="sp-table-simple"><thead><tr><th>物流商</th><th>目的国</th><th>渠道</th>' +
      '<th>时效</th><th>报价</th><th>备注</th></tr></thead><tbody>' + rows + '</tbody></table>',
      '<button class="btn sm" data-act="sp.cfg.logi.add">＋ 新增渠道</button>') +
      (S.cfgLogiEdit ? logisticsForm(S.cfgLogiEdit) : '');
  }

  function logisticsForm(x) {
    return '<div class="sp-card sp-cfgform"><div class="sp-card-h"><b>' + (x.id ? '编辑渠道' : '新增物流渠道') + '</b>' +
      '<button class="sp-dr-x" data-act="sp.cfg.cancel">✕</button></div>' +
      '<div class="sp-cfgbody"><div class="sp-cfggrid">' +
      cfgField('物流商', '<input class="input" id="lgCarrier" value="' + esc(x.carrier || '') + '" />') +
      cfgField('目的国', '<input class="input" id="lgCountry" value="' + esc(x.country || '') + '" placeholder="如 US / JP" />') +
      cfgField('渠道', '<select class="input" id="lgChannel">' +
        ['海运', '空运', '铁路'].map(function (c) {
          return '<option' + (x.channel === c ? ' selected' : '') + '>' + c + '</option>';
        }).join('') + '</select>') +
      cfgField('时效（天）', '<input class="input" id="lgDays" value="' + num(x.days) + '" />') +
      cfgField('报价', '<input class="input" id="lgPrice" value="' + num(x.price) + '" />') +
      cfgField('计价单位', '<select class="input" id="lgUnit">' +
        [['kg', '元/kg'], ['cbm', '元/m³']].map(function (u) {
          return '<option value="' + u[0] + '"' + ((x.unit || 'kg') === u[0] ? ' selected' : '') + '>' + u[1] + '</option>';
        }).join('') + '</select>') +
      '</div><div class="sp-cfgops"><button class="btn sm" data-act="sp.cfg.cancel">取消</button>' +
      '<button class="btn primary sm" data-act="sp.cfg.logi.save" data-id="' + esc(x.id || '') + '">保存</button></div>' +
      '</div></div>';
  }

  /* ⑧ 推送设置（飞书 / 钉钉 / 企业微信） */
  function cfgPush() {
    const p = S.push;
    if (!p) return '<div class="sp-card"><div class="sp-loading">正在读取推送配置…</div></div>';
    const chs = arr(p.channels);
    const cards = chs.map(function (c) {
      return '<div class="sp-push-ch">' +
        '<div class="sp-push-ch-h"><b>' + esc(c.name) + '</b>' +
        (c.enabled ? '<i class="sp-tag green">已启用</i>' : '<i class="sp-tag gray">未启用</i>') + '</div>' +
        '<input class="input sp-push-url" data-act="sp.push.url" data-k="' + esc(c.key) + '" ' +
        'value="' + esc(c.webhook) + '" placeholder="粘贴 ' + esc(c.name) + ' 机器人 Webhook 地址" />' +
        '<div class="sp-push-hint">' + esc(c.hint) + '</div>' +
        '<div class="sp-push-ops">' +
        '<button class="btn sm" data-act="sp.push.test" data-k="' + esc(c.key) + '">发送测试消息</button>' +
        (c.webhook ? '<button class="sp-mini ghost" data-act="sp.push.clear" data-k="' + esc(c.key) + '">清除地址</button>' : '') +
        '</div></div>';
    }).join('');

    const levels = [['red', '🔴 紧急'], ['orange', '🟠 重要'], ['amber', '🟡 提醒']];
    const lv = arr(p.levels);
    const logs = arr(S.pushLogs);

    return cfgCard('推送设置', '预警会按等级推送到群机器人；同一个预警在冷却期内不重复打扰',
      '<div class="sp-push-grid">' + cards + '</div>' +
      '<div class="sp-cfgsec"><div class="sp-cfgsec-t">推送哪些等级</div>' +
      '<div class="sp-cfgtoggles">' + levels.map(function (x) {
        return '<label class="sp-cb sp-cb-line"><input type="checkbox" data-act="sp.push.level" data-k="' + x[0] + '"' +
          (lv.indexOf(x[0]) >= 0 ? ' checked' : '') + ' /><span>' + x[1] + '</span></label>';
      }).join('') + '</div></div>' +
      '<div class="sp-cfgsec"><div class="sp-cfgsec-t">节流与静默</div><div class="sp-cfggrid">' +
      cfgField('同一预警冷却（小时）', '<input class="input" data-act="sp.push.cooldown" value="' + num(p.cooldownHours, 6) + '" />') +
      cfgField('静默开始', '<input class="input" type="time" data-act="sp.push.quietStart" value="' + esc(p.quietStart || '') + '" />') +
      cfgField('静默结束', '<input class="input" type="time" data-act="sp.push.quietEnd" value="' + esc(p.quietEnd || '') + '" />') +
      '</div><div class="sp-cfgbody-hint">静默时段内不推送，避免半夜打扰；留空表示不静默。</div></div>' +
      '<div class="sp-cfgops"><button class="btn primary sm" data-act="sp.push.save">保存推送设置</button>' +
      '<button class="btn sm" data-act="sp.push.scan">⚡ 立即扫描并推送</button></div>' +
      (logs.length ? '<div class="sp-cfgsec"><div class="sp-cfgsec-t">推送记录（最近 ' + logs.length + ' 条）</div>' +
        '<div class="sp-push-logs">' + logs.slice(0, 10).map(function (l) {
          return '<div class="sp-push-log"><em>' + esc(String(l.at).slice(0, 16).replace('T', ' ')) + '</em>' +
            '<span>' + esc(l.title) + '</span>' +
            '<b class="' + (l.okCount ? 'ok' : 'bad') + '">' + (l.okCount ? '已推送 ' + l.okCount + ' 个渠道' : '推送失败') + '</b></div>';
        }).join('') + '</div></div>' : ''));
  }

  /* ⑤ 包装参数 */
  function cfgPack(d) {
    const miss = arr(d.skus).filter(function (x) { return x.missingPack; });
    const rows = arr(d.skus).map(function (x) {
      return '<tr class="' + (x.missingPack ? 'miss' : '') + '">' +
        '<td><b>' + esc(x.name) + '</b><em>' + esc(x.sku) + '</em></td>' +
        '<td><input class="sp-cell" value="' + num(x.unitWeight) + '" data-act="sp.cfg.pack" data-sku="' + esc(x.id) + '" data-k="unitWeight" /></td>' +
        '<td><input class="sp-cell" value="' + num(x.boxQty) + '" data-act="sp.cfg.pack" data-sku="' + esc(x.id) + '" data-k="boxQty" /></td>' +
        '<td><input class="sp-cell" value="' + num(x.boxWeight) + '" data-act="sp.cfg.pack" data-sku="' + esc(x.id) + '" data-k="boxWeight" /></td>' +
        '<td class="sp-boxdim">' +
        '<input class="sp-cell" value="' + num(x.boxLength) + '" data-act="sp.cfg.pack" data-sku="' + esc(x.id) + '" data-k="boxLength" />×' +
        '<input class="sp-cell" value="' + num(x.boxWidth) + '" data-act="sp.cfg.pack" data-sku="' + esc(x.id) + '" data-k="boxWidth" />×' +
        '<input class="sp-cell" value="' + num(x.boxHeight) + '" data-act="sp.cfg.pack" data-sku="' + esc(x.id) + '" data-k="boxHeight" />' +
        '</td>' +
        '<td>' + esc(arr(x.transportAttrs).join('、') || '—') + '</td></tr>';
    }).join('');
    return cfgCard('产品包装参数', '用于装箱计算与物流计费重；缺失项会标黄',
      (miss.length ? '<div class="sp-warn">⚠ ' + miss.length + ' 个 SKU 包装参数不完整，会导致装箱计算不准</div>' : '') +
      '<table class="sp-table-simple sp-table-pack2"><thead><tr>' +
      '<th>产品</th><th>单件重 kg</th><th>每箱数量</th><th>单箱重 kg</th><th>外箱尺寸 cm</th><th>运输属性</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table>' +
      '<div class="sp-cfgbody-hint">改完直接生效，不用点保存。包装参数与产品资料库共享。</div>');
  }

  /* ⑥ 异常预警 */
  function cfgAlert(d) {
    const list = arr(d.alerts);
    const rows = list.map(function (x, i) {
      return '<tr><td><input class="sp-cell2" value="' + esc(x.cond) + '" data-act="sp.cfg.alert.cond" data-i="' + i + '" /></td>' +
        '<td><select class="input" data-act="sp.cfg.alert.level" data-i="' + i + '">' +
        [['red', '🔴 紧急'], ['orange', '🟠 重要'], ['amber', '🟡 提醒']].map(function (o) {
          return '<option value="' + o[0] + '"' + (x.level === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') + '</select></td>' +
        '<td><input class="sp-cell2" value="' + esc(x.action) + '" data-act="sp.cfg.alert.action" data-i="' + i + '" /></td>' +
        '<td><label class="sp-cb"><input type="checkbox" data-act="sp.cfg.alert.en" data-i="' + i + '"' +
        (x.en ? ' checked' : '') + ' /><span>启用</span></label></td></tr>';
    }).join('');
    return cfgCard('异常预警设置', '满足条件时按等级推送；紧急项会同时进「今日简报」',
      '<table class="sp-table-simple"><thead><tr><th>触发条件</th><th>预警等级</th><th>执行动作</th><th>状态</th></tr>' +
      '</thead><tbody>' + rows + '</tbody></table>',
      '<button class="btn primary sm" data-act="sp.cfg.alert.save">保存预警规则</button>');
  }

  /* ⑦ 定时任务 */
  function cfgTask(d) {
    const list = arr(d.tasks);
    const rows = list.map(function (x, i) {
      return '<tr><td><input class="sp-cell2" value="' + esc(x.when) + '" data-act="sp.cfg.task.when" data-i="' + i + '" /></td>' +
        '<td><input class="sp-cell2" value="' + esc(x.what) + '" data-act="sp.cfg.task.what" data-i="' + i + '" /></td>' +
        '<td><label class="sp-cb"><input type="checkbox" data-act="sp.cfg.task.en" data-i="' + i + '"' +
        (x.en ? ' checked' : '') + ' /><span>启用</span></label></td></tr>';
    }).join('');
    return cfgCard('定时任务与汇报', '启用后会同步到「我的任务」，推送渠道可在系统设置里选飞书/钉钉/企业微信',
      '<table class="sp-table-simple"><thead><tr><th>执行时间</th><th>自动任务</th><th>状态</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table>',
      '<button class="btn primary sm" data-act="sp.cfg.task.save">保存定时任务</button>');
  }

  /* ================= 交互 ================= */
  L['sp.tab'] = function (ds) {
    S.tab = ds.k || 'overview';
    App.render();
    if (S.tab === 'purchase' && !S.calc) loadCalc();
    if (S.tab === 'ship' && !S.shipPool) loadPool();
    if (S.tab === 'po' && !S.po) loadPo();
    if (S.tab === 'track' && !S.track) loadTrack();
    if (S.tab === 'config' && !S.cfg) loadCfg();
    if (S.tab === 'config' && !S.push) loadPush();
  };
  L['sp.refresh'] = function () { loadData(true); };
  L['sp.filter'] = function (ds) {
    S.f[ds.f] = ds.el.value;
    App.render();
  };
  L['sp.q'] = function (ds) {
    S.f.q = ds.el.value;
    /* 搜索不整页重绘，避免输入框失焦 */
    const bodyEl = document.getElementById('spBody');
    if (bodyEl) bodyEl.innerHTML = body();
    const inp = document.getElementById('spQ');
    if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
  };
  L['sp.kpi'] = function (ds) {
    S.f.status = (ds.k === '' ? '' : (S.f.status === ds.k ? '' : ds.k));
    App.render();
  };
  L['sp.clear'] = function () {
    S.f = { site: '', shop: '', owner: '', parent: '', child: '', lifecycle: '', status: '', q: '' };
    App.render();
  };
  L['sp.sort'] = function (ds) {
    if (S.sort.key === ds.k) S.sort.dir = S.sort.dir === 'asc' ? 'desc' : 'asc';
    else { S.sort.key = ds.k; S.sort.dir = 'asc'; }
    App.render();
  };
  L['sp.sel'] = function (ds) {
    S.selected[ds.id] = !S.selected[ds.id];
    App.render();
  };
  L['sp.selAll'] = function () {
    const rows = visibleRows();
    const allOn = rows.every(function (r) { return S.selected[r.id]; });
    rows.forEach(function (r) { S.selected[r.id] = !allOn; });
    App.render();
  };
  L['sp.trendDays'] = function (ds) {
    S.trendDays = num(ds.d);
    loadData();
  };

  /* 重新让 AI 分析简报 */
  L['sp.brief.refresh'] = async function () {
    if (S.briefBusy) return;
    S.briefBusy = true;
    App.toast('正在让 AI 重新分析…');
    try {
      const r = await App.call('sp.brief', {});
      if (r && r.ok) {
        if (S.data) S.data.brief = r.brief;
        App.toast(r.ai ? 'AI 已重新分析' : ('已更新（' + (r.reason || '未配置模型') + '，当前为规则版）'));
      } else {
        App.toast((r && r.reason) || '分析失败', 'error');
      }
    } catch (e) { App.toast('分析失败：' + e.message, 'error'); }
    S.briefBusy = false;
    App.render();
  };

  /* 简报动作：查看分析 / 生成计划 / 暂不处理 */
  L['sp.brief.act'] = function (ds) {
    const item = arr(S.data && S.data.brief && S.data.brief.items)[num(ds.i)];
    const doWhat = ds.do || 'analyze';
    if (doWhat === 'skip') {
      S.data.brief.items.splice(num(ds.i), 1);
      App.render();
      return;
    }
    if (doWhat === 'plan') {
      /* 生成计划：带着这个 SKU 跳到「智能备货」 */
      S.tab = 'purchase';
      if (item && item.skuId) S.planFocus = item.skuId;
      App.render();
      App.toast('已按该产品打开备货工作台');
      return;
    }
    /* 查看分析：跳到库存总览并选中该产品，趋势图随之切换 */
    if (item && item.skuId) S.selected[item.skuId] = true;
    S.tab = 'overview';
    App.render();
    App.toast(item ? ('已定位到 ' + item.title) : '没有可分析的明细');
  };

  /* 点行：切换选中并把趋势图切到这个 SKU */
  L['sp.row'] = function (ds) {
    const id = ds.id;
    if (!id) return;
    if (ds.el && ds.el.tagName === 'INPUT') return;
    S.focusId = (S.focusId === id ? '' : id);
    App.render();
    loadTrend(S.focusId);
  };

  L['sp.import'] = function () {
    App.toast('导入库存：支持亚马逊业务报表、FBA 库存报表、库龄报表、国内仓库存表（CSV/Excel）');
  };
  L['sp.cols'] = function () {
    App.toast('自定义列：先显示核心列，后续可在这里勾选更多字段');
  };
  L['sp.bulk.po'] = function () {
    const ids = Object.keys(S.selected).filter(function (k) { return S.selected[k]; });
    if (!ids.length) return App.toast('请先勾选产品', 'error');
    S.tab = 'purchase';
    S.planFocus = ids[0];
    App.render();
    App.toast('已把 ' + ids.length + ' 个 SKU 带入备货工作台');
  };
  L['sp.bulk.ship'] = function () {
    const ids = Object.keys(S.selected).filter(function (k) { return S.selected[k]; });
    if (!ids.length) return App.toast('请先勾选产品', 'error');
    S.tab = 'ship';
    S.shipSel = {};
    ids.forEach(function (k) { S.shipSel[k] = true; });
    App.render();
    App.toast('已把 ' + ids.length + ' 个 SKU 带入发货工作台');
  };
  L['sp.bulk.export'] = function () {
    const ids = Object.keys(S.selected).filter(function (k) { return S.selected[k]; });
    const rows = arr(S.data && S.data.rows).filter(function (r) { return ids.indexOf(r.id) >= 0; });
    if (!rows.length) return App.toast('请先勾选产品', 'error');
    const head = ['产品', 'SKU', '站点', '日均销量', 'FBA可售', '在途', '国内库存', '可售天数', '建议采购', '建议发货', '状态'];
    const lines = [head.join(',')].concat(rows.map(function (r) {
      return [r.name, r.sku, r.site, r.dailyAvg, r.fbaAvailable, r.inTransit, r.domesticStock,
        r.daysLeft, r.suggestPurchase, r.suggestShip, r.statusLabel]
        .map(function (x) { return '"' + String(x == null ? '' : x).replace(/"/g, '""') + '"'; }).join(',');
    }));
    const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '库存明细_' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    App.toast('已导出 ' + rows.length + ' 条');
  };

  /* 趋势图跟随选中的 SKU */
  async function loadTrend(skuId) {
    if (!skuId) return;
    try {
      const r = await App.call('sp.sku', { skuId: skuId, days: num(S.trendDays, 90) });
      if (r && r.ok && S.data) S.data.trend = r.trend;
    } catch (e) { /* 忽略 */ }
    App.render();
  }

  /* ================= 智能备货交互 ================= */
  L['sp.plan.name'] = function (ds) { S.planCfg.name = ds.el.value; };
  L['sp.plan.scope'] = function (ds) { S.planCfg.scope = ds.el.value; recalc(); };
  L['sp.plan.mode'] = function (ds) { S.planCfg.forecastMode = ds.el.value; recalc(); };
  L['sp.plan.days'] = function (ds) { S.planCfg.forecastDays = num(ds.el.value); recalc(); };
  L['sp.plan.strategy'] = function (ds) { S.planCfg.strategy = ds.el.value; recalc(); };
  L['sp.plan.promo'] = function (ds) { S.planCfg.considerPromo = ds.el.checked; recalc(); };
  L['sp.plan.prod'] = function (ds) { S.planCfg.considerProduction = ds.el.checked; recalc(); };
  L['sp.plan.reset'] = function () { S.overrides = {}; S.actuals = {}; recalc(); App.toast('已按当前参数重新计算'); };
  L['sp.plan.history'] = function () { S.tab = 'po'; S.poView = 'plan'; App.render(); };

  /* 改预测日销：只覆盖这一行，立刻重算 */
  L['sp.plan.daily'] = function (ds) {
    const v = Number(ds.el.value);
    if (!isFinite(v) || v < 0) return App.toast('请输入有效数字', 'error');
    S.overrides[ds.id] = Object.assign({}, S.overrides[ds.id], { dailySales: v });
    recalc();
  };
  L['sp.plan.actual'] = function (ds) {
    const v = Number(ds.el.value);
    if (!isFinite(v) || v < 0) return App.toast('请输入有效数字', 'error');
    S.actuals[ds.id] = v;
    recalc();
  };
  /* 改备货参数（季节/周期），作用到当前 SKU */
  L['sp.plan.param'] = function (ds) {
    if (!S.planFocus) return;
    const v = Number(ds.el.value);
    if (!isFinite(v) || v < 0) return App.toast('请输入有效数字', 'error');
    const ov = S.overrides[S.planFocus] || {};
    ov.params = Object.assign({}, ov.params, { [ds.k]: v });
    S.overrides[S.planFocus] = ov;
    S.analysisTab = 'param';
    recalc();
  };
  L['sp.plan.focus'] = function (ds) {
    if (ds.el && ds.el.tagName === 'INPUT') return;
    S.planFocus = (S.planFocus === ds.id ? '' : ds.id);
    if (S.planFocus) loadDetail(S.planFocus);
    else App.render();
  };
  L['sp.plan.sel'] = function (ds) {
    const row = arr(S.calc && S.calc.rows).find(function (r) { return r.id === ds.id; });
    if (!row) return;
    /* 勾选 = 采用建议量；取消 = 本行不下单 */
    S.actuals[ds.id] = num(row.actual) > 0 ? 0 : num(row.suggest);
    recalc();
  };
  L['sp.plan.selAll'] = function () {
    const rows = arr(S.calc && S.calc.rows);
    const allOn = rows.every(function (r) { return num(r.actual) > 0; });
    rows.forEach(function (r) { S.actuals[r.id] = allOn ? 0 : num(r.suggest); });
    recalc();
  };
  L['sp.analysisTab'] = function (ds) {
    S.analysisTab = ds.k;
    App.render();
  };
  L['sp.plan.save'] = async function () {
    const d = S.calc;
    if (!d) return;
    const r = await App.call('sp.plan.save', {
      name: (S.planCfg && S.planCfg.name) || defaultPlanName(),
      scope: (S.planCfg && S.planCfg.scope) || '全部产品',
      forecastMode: (S.planCfg && S.planCfg.forecastMode) || 'weighted',
      forecastDays: num(S.planCfg && S.planCfg.forecastDays, 90),
      strategy: (S.planCfg && S.planCfg.strategy) || 'steady',
      items: arr(d.rows).map(function (x) {
        return { skuId: x.id, name: x.name, sku: x.sku, daily: x.daily, targetStock: x.targetStock,
          supply: x.supply, suggest: x.suggest, actual: x.actual, amount: x.amount,
          dailyManual: x.dailyManual, actualManual: x.actualManual };
      })
    });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.toast('草稿已保存：' + r.plan.name);
  };
  L['sp.plan.confirm'] = async function () {
    const d = S.calc;
    if (!d) return;
    const need = arr(d.rows).filter(function (r) { return num(r.actual) > 0; });
    if (!need.length) return App.toast('没有需要采购的产品', 'error');
    /* 先存草稿，再确认生成采购单，避免计划与采购单口径不一致 */
    const saved = await App.call('sp.plan.save', {
      name: (S.planCfg && S.planCfg.name) || defaultPlanName(),
      scope: (S.planCfg && S.planCfg.scope) || '全部产品',
      forecastMode: (S.planCfg && S.planCfg.forecastMode) || 'weighted',
      forecastDays: num(S.planCfg && S.planCfg.forecastDays, 90),
      strategy: (S.planCfg && S.planCfg.strategy) || 'steady',
      items: arr(d.rows).map(function (x) {
        return { skuId: x.id, name: x.name, sku: x.sku, daily: x.daily, targetStock: x.targetStock,
          supply: x.supply, suggest: x.suggest, actual: x.actual, amount: x.amount };
      })
    });
    if (!saved || !saved.ok) return App.toast((saved && saved.error) || '保存失败', 'error');
    const r = await App.call('sp.plan.confirm', { id: saved.plan.id });
    if (!r || !r.ok) return App.toast((r && r.error) || '生成失败', 'error');
    App.toast('已生成 ' + r.pos.length + ' 张采购单，可在「采购跟进」查看');
    S.tab = 'po';
    App.render();
  };
  L['sp.plan.export'] = function () {
    const rows = arr(S.calc && S.calc.rows);
    if (!rows.length) return App.toast('没有可导出的数据', 'error');
    const head = ['产品', 'SKU', '7天日销', '14天日销', '30天日销', '预测日销', '目标库存', '现有供应', '建议采购', '实际采购', '金额'];
    const lines = [head.join(',')].concat(rows.map(function (r) {
      return [r.name, r.sku, r.d7, r.d14, r.d30, r.daily, r.targetStock, r.supply, r.suggest, r.actual, r.amount]
        .map(function (x) { return '"' + String(x == null ? '' : x).replace(/"/g, '""') + '"'; }).join(',');
    }));
    downloadCsv(lines, '备货计划_' + new Date().toISOString().slice(0, 10) + '.csv');
  };

  function downloadCsv(lines, filename) {
    const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
  }

  /* 重算：把当前覆盖值带给后端，拿到新的建议量 */
  let recalcTimer = null;
  async function recalc() {
    try {
      const r = await App.call('sp.calc', {
        overrides: S.overrides || {}, actuals: S.actuals || {},
        skuIds: (S.planCfg && S.planCfg.scope === '仅需采购') ? null : null
      });
      if (r && r.ok) S.calc = r;
    } catch (e) { /* 保持旧数据 */ }
    if (S.planFocus) await loadDetail(S.planFocus, true);
    App.render();
  }

  async function loadDetail(skuId, silent) {
    try {
      const ov = (S.overrides || {})[skuId] || {};
      const r = await App.call('sp.sku', { skuId: skuId, days: num(S.planCfg && S.planCfg.forecastDays, 90),
        dailySales: ov.dailySales, params: ov.params });
      if (r && r.ok) S.detail = r;
    } catch (e) { /* 忽略 */ }
    if (!silent) App.render();
  }

  async function loadCalc() {
    if (S.calculating) return;
    S.calculating = true;
    try {
      const r = await App.call('sp.calc', { overrides: S.overrides || {}, actuals: S.actuals || {} });
      if (r && r.ok) {
        S.calc = r;
        /* 首次进入：默认选中第一个高优先级 SKU，右下面板不空着 */
        if (!S.planFocus && arr(r.rows).length) {
          const first = arr(r.rows).slice().sort(function (a, b) { return a.daysLeft - b.daysLeft; })[0];
          S.planFocus = first.id;
          await loadDetail(first.id, true);
        }
      }
    } catch (e) { /* 忽略 */ }
    S.calculating = false;
    App.render();
  }

  /* ================= 智能发货交互 ================= */
  L['sp.ship.goto'] = function (ds) {
    const n = num(ds.n, 1);
    S.shipStep = n;
    App.render();
    if (n === 2 && !S.shipCompare) loadCompare();
    if (n === 3 && !S.shipPacking) loadPacking();
  };
  L['sp.ship.sel'] = function (ds) {
    S.shipSel = S.shipSel || {};
    const row = arr(S.shipPool && S.shipPool.rows).find(function (r) { return r.id === ds.id; });
    if (!row) return;
    if (num(S.shipSel[ds.id]) > 0) delete S.shipSel[ds.id];
    else S.shipSel[ds.id] = num(row.suggest) || Math.min(num(row.domestic), 100);
    S.shipCompare = null; S.shipPacking = null;
    App.render();
  };
  L['sp.ship.selAll'] = function () {
    const rows = arr(S.shipPool && S.shipPool.rows);
    const on = rows.every(function (r) { return num((S.shipSel || {})[r.id]) > 0; });
    S.shipSel = {};
    if (!on) rows.forEach(function (r) { if (num(r.suggest) > 0) S.shipSel[r.id] = num(r.suggest); });
    S.shipCompare = null; S.shipPacking = null;
    App.render();
  };
  L['sp.ship.qty'] = function (ds) {
    const v = Number(ds.el.value);
    S.shipSel = S.shipSel || {};
    if (!isFinite(v) || v <= 0) delete S.shipSel[ds.id];
    else S.shipSel[ds.id] = v;
    S.shipCompare = null; S.shipPacking = null;
    App.render();
  };
  /* 自动挑选：把「建议发货 > 0」的全部选中 */
  L['sp.ship.auto'] = function () {
    S.shipSel = {};
    arr(S.shipPool && S.shipPool.rows).forEach(function (r) {
      if (num(r.suggest) > 0) S.shipSel[r.id] = num(r.suggest);
    });
    S.shipCompare = null; S.shipPacking = null;
    const n = Object.keys(S.shipSel).length;
    App.toast(n ? ('已自动选中 ' + n + ' 个需要发货的 SKU') : '当前没有需要立即发货的产品');
    App.render();
  };
  L['sp.ship.pick'] = function (ds) {
    S.shipPick = ds.k;
    S.shipStep = 3;
    App.render();
    if (!S.shipPacking) loadPacking();
  };
  L['sp.ship.carrier'] = function (ds) { S.shipCarrier = ds.el.value; };
  L['sp.ship.eta'] = function (ds) { S.shipEta = Number(ds.el.value) || 25; App.render(); };
  L['sp.ship.exportPack'] = function () {
    const pk = S.shipPacking;
    if (!pk) return App.toast('还没有装箱数据', 'error');
    const head = ['产品', '发货数量', '每箱数量', '箱数', '尾箱', '单箱重量kg', '外箱尺寸', '总重量kg', '总体积m3'];
    const lines = [head.join(',')].concat(arr(pk.rows).map(function (r) {
      return [r.name || r.sku, r.qty, r.boxQty, r.boxes, r.tail, r.boxWeight,
        r.boxQty ? (r.boxLength + 'x' + r.boxWidth + 'x' + r.boxHeight) : '', r.totalWeight, r.totalVol]
        .map(function (x) { return '"' + String(x == null ? '' : x).replace(/"/g, '""') + '"'; }).join(',');
    }));
    downloadCsv(lines, '装箱单_' + new Date().toISOString().slice(0, 10) + '.csv');
  };
  L['sp.ship.confirm'] = async function () {
    const pk = S.shipPacking, cmp = S.shipCompare;
    if (!pk || !cmp) return App.toast('请先完成前面步骤', 'error');
    const picked = S.shipPick || (cmp.recommend && cmp.recommend.name) || '海空结合';
    const plan = (cmp.plans || []).find(function (x) { return x.name === picked; }) || cmp.recommend;
    const items = arr(pk.rows).map(function (r) { return { skuId: r.skuId || r.id, qty: r.qty }; });
    /* pk.rows 里没有 skuId，用第一选中 SKU 兜底 */
    const selIds = Object.keys(S.shipSel || {});
    const fixed = items.map(function (it, i) { return { skuId: selIds[i] || it.skuId, qty: it.qty }; })
      .filter(function (x) { return x.skuId; });
    if (!fixed.length) return App.toast('没有可发货的产品', 'error');

    const etaDays = num(S.shipEta, /空运/.test(picked) ? 6 : 25);
    const r = await App.call('sp.ship.confirm', {
      planName: '发货计划 ' + core0.dayStr(0),
      channel: picked,
      carrier: S.shipCarrier || '',
      etaDays: etaDays,
      items: fixed
    });
    if (!r || !r.ok) return App.toast((r && r.error) || '发货失败', 'error');
    App.toast('已确认发货 ' + r.shipment.no + '，国内库存已扣减，可在「在途追踪」查看');
    S.shipSel = {}; S.shipCompare = null; S.shipPacking = null; S.shipStep = 1;
    S.shipPool = null;
    S.tab = 'track';
    loadPool();
  };

  async function loadPool() {
    try {
      const r = await App.call('sp.ship.pool', {});
      if (r && r.ok) S.shipPool = r;
    } catch (e) { /* 忽略 */ }
    App.render();
  }

  async function loadCompare() {
    const ids = Object.keys(S.shipSel || {});
    if (!ids.length) { S.shipStep = 1; App.render(); return App.toast('请先选择要发货的产品', 'error'); }
    /* 用第一个选中的 SKU 做方案对比（多 SKU 时按总量算一个合并方案） */
    const firstId = ids[0];
    const row = arr(S.shipPool && S.shipPool.rows).find(function (x) { return x.id === firstId; });
    const totalQty = ids.reduce(function (a, k) { return a + num(S.shipSel[k]); }, 0);
    try {
      const r = await App.call('sp.ship.compare', { skuId: firstId, qty: totalQty, daily: row ? row.daily : null });
      if (r) S.shipCompare = r;
    } catch (e) { /* 忽略 */ }
    App.render();
  }

  async function loadPacking() {
    const ids = Object.keys(S.shipSel || {});
    const items = ids.map(function (k) { return { skuId: k, qty: num(S.shipSel[k]) }; });
    try {
      const r = await App.call('sp.ship.packing', { items: items });
      if (r && r.ok) {
        /* 把 skuId 补回行里，确认发货时要用 */
        arr(r.rows).forEach(function (row, i) { row.skuId = ids[i]; });
        S.shipPacking = r;
      }
    } catch (e) { /* 忽略 */ }
    App.render();
  }

  /* ================= 采购跟进 / 在途追踪交互 ================= */
  L['sp.po.filter'] = function (ds) { S.poFilter = (S.poFilter === ds.k ? '' : ds.k); App.render(); };
  L['sp.po.open'] = function (ds) { S.poOpen = ds.id; App.render(); };
  L['sp.po.close'] = function () { S.poOpen = ''; App.render(); };
  L['sp.po.record'] = async function (ds) {
    /* 记录到货：读取表单里的已交付数量 */
    const el = document.getElementById('spPoDelivered');
    const po = arr(S.po && S.po.rows).find(function (x) { return x.id === ds.id; });
    if (!el || !po) return;
    const r = await App.call('sp.po.update', { id: ds.id, delivered: Number(el.value) });
    if (!r || !r.ok) return App.toast((r && r.error) || '更新失败', 'error');
    App.toast('已记录到货 ' + r.po.delivered + ' / ' + r.po.qty + ' 件');
    await reloadPo();
  };
  L['sp.po.save'] = async function (ds) {
    const dl = document.getElementById('spPoDelivered');
    const due = document.getElementById('spPoDue');
    const note = document.getElementById('spPoNote');
    const r = await App.call('sp.po.update', {
      id: ds.id,
      delivered: dl ? Number(dl.value) : undefined,
      dueAt: due ? due.value : undefined,
      note: note ? note.value.trim() : ''
    });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.toast('已保存跟进记录');
    await reloadPo();
  };
  async function reloadPo() {
    try {
      const r = await App.call('sp.po.list', {});
      if (r && r.ok) S.po = r;
    } catch (e) { /* 忽略 */ }
    App.render();
  }

  L['sp.track.filter'] = function (ds) { S.trackFilter = (S.trackFilter === ds.k ? '' : ds.k); App.render(); };
  L['sp.track.open'] = function (ds) { S.trackOpen = ds.id; App.render(); };
  L['sp.track.close'] = function () { S.trackOpen = ''; App.render(); };
  L['sp.track.node'] = async function (ds) {
    const r = await App.call('sp.track.update', { id: ds.id, nodeKey: ds.k });
    if (!r || !r.ok) return App.toast((r && r.error) || '更新失败', 'error');
    App.toast('已标记该节点完成');
    await reloadTrack();
  };
  L['sp.track.save'] = async function (ds) {
    const listed = document.getElementById('spTrkListed');
    const eta = document.getElementById('spTrkEta');
    const r = await App.call('sp.track.update', {
      id: ds.id,
      listedQty: listed ? Number(listed.value) : undefined,
      etaListed: eta ? eta.value : undefined
    });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.toast('已更新上架进度：' + r.tracking.listedQty + ' / ' + r.tracking.qty + ' 件');
    await reloadTrack();
  };
  async function reloadTrack() {
    try {
      const r = await App.call('sp.track.list', {});
      if (r && r.ok) S.track = r;
    } catch (e) { /* 忽略 */ }
    App.render();
  }

  async function loadPo() {
    try {
      const r = await App.call('sp.po.list', {});
      if (r && r.ok) S.po = r;
    } catch (e) { /* 忽略 */ }
    App.render();
  }
  async function loadTrack() {
    try {
      const r = await App.call('sp.track.list', {});
      if (r && r.ok) S.track = r;
    } catch (e) { /* 忽略 */ }
    App.render();
  }

  /* ================= 策略配置交互 ================= */
  L['sp.cfg.tab'] = function (ds) { S.cfgTab = ds.k; S.cfgEditing = null; S.cfgSupEdit = null; S.cfgLogiEdit = null; App.render(); };
  L['sp.cfg.cancel'] = function () { S.cfgEditing = null; S.cfgSupEdit = null; S.cfgLogiEdit = null; App.render(); };

  L['sp.cfg.strategy.add'] = function () {
    S.cfgEditing = { name: '', safetyDays: 15, orderInterval: 30, forecast: 'weighted', applyLifecycle: [], note: '' };
    App.render();
  };
  L['sp.cfg.strategy.edit'] = function (ds) {
    const hit = arr(S.cfg && S.cfg.strategies).find(function (x) { return x.id === ds.id; });
    if (hit) S.cfgEditing = hit;
    App.render();
  };
  L['sp.cfg.strategy.save'] = async function (ds) {
    const val = function (id) { const e = document.getElementById(id); return e ? e.value : ''; };
    const lifeEl = document.getElementById('cfgLife');
    const life = lifeEl ? Array.prototype.filter.call(lifeEl.options, function (o) { return o.selected; }).map(function (o) { return o.value; }) : [];
    const stopEl = document.getElementById('cfgStop');
    const name = val('cfgName').trim();
    if (!name) return App.toast('请填写策略名称', 'error');
    const r = await App.call('sp.config.save', {
      kind: 'strategy',
      data: {
        id: ds.id || undefined, name: name,
        safetyDays: Number(val('cfgSafety')) || 0,
        orderInterval: Number(val('cfgInterval')) || 0,
        forecast: val('cfgForecast') || 'weighted',
        applyLifecycle: life,
        note: val('cfgNote'),
        stopPurchase: !!(stopEl && stopEl.checked)
      }
    });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.toast('策略已保存');
    S.cfgEditing = null;
    await loadCfg();
  };

  L['sp.cfg.weight'] = function (ds) {
    S.cfgWeights = arr(S.cfgWeights).length ? S.cfgWeights : [
      { k: 'd7', label: '近 7 天销量', v: 50 }, { k: 'd14', label: '近 14 天销量', v: 30 }, { k: 'd30', label: '近 30 天销量', v: 20 }
    ];
    const hit = S.cfgWeights.find(function (x) { return x.k === ds.k; });
    if (hit) hit.v = Number(ds.el.value) || 0;
    App.render();
  };
  L['sp.cfg.flag'] = function () { App.toast('已记录该选项，保存后生效'); };
  L['sp.cfg.forecast.save'] = function () {
    const w = arr(S.cfgWeights);
    const sum = w.reduce(function (a, x) { return a + num(x.v); }, 0);
    if (sum !== 100) return App.toast('权重合计应为 100%，当前 ' + sum + '%', 'error');
    App.toast('预测权重已保存：' + w.map(function (x) { return x.label.replace('销量', '') + ' ' + x.v + '%'; }).join(' / '));
  };

  L['sp.cfg.supplier.add'] = function () {
    S.cfgSupEdit = { name: '', products: '', leadDays: 20, moq: 500, domesticDays: 3, contact: '' };
    App.render();
  };
  L['sp.cfg.supplier.save'] = async function (ds) {
    const v = function (id) { const e = document.getElementById(id); return e ? e.value : ''; };
    const name = v('supName').trim();
    if (!name) return App.toast('请填写供应商名称', 'error');
    const r = await App.call('sp.config.save', {
      kind: 'supplier',
      data: { id: ds.id || undefined, name: name, products: v('supProducts'),
        leadDays: Number(v('supLead')) || 0, moq: Number(v('supMoq')) || 0,
        domesticDays: Number(v('supDom')) || 0, contact: v('supContact') }
    });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.toast('供应商已保存');
    S.cfgSupEdit = null;
    await loadCfg();
  };

  L['sp.cfg.logi.add'] = function () {
    S.cfgLogiEdit = { carrier: '', country: '', channel: '海运', days: 25, price: 8, unit: 'kg' };
    App.render();
  };
  L['sp.cfg.logi.save'] = async function (ds) {
    const v = function (id) { const e = document.getElementById(id); return e ? e.value : ''; };
    const carrier = v('lgCarrier').trim();
    if (!carrier) return App.toast('请填写物流商', 'error');
    const r = await App.call('sp.config.save', {
      kind: 'logistics',
      data: { id: ds.id || undefined, carrier: carrier, country: v('lgCountry').toUpperCase(),
        channel: v('lgChannel'), days: Number(v('lgDays')) || 0,
        price: Number(v('lgPrice')) || 0, unit: v('lgUnit') }
    });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.toast('物流渠道已保存');
    S.cfgLogiEdit = null;
    await loadCfg();
  };

  /* 包装参数：改完直接存（表格里逐格编辑，加保存按钮反而打断） */
  L['sp.cfg.pack'] = async function (ds) {
    const v = Number(ds.el.value);
    if (!isFinite(v) || v < 0) return App.toast('请输入有效数字', 'error');
    const data = {}; data[ds.k] = v;
    const r = await App.call('sp.config.save', { kind: 'sku', skuId: ds.sku, data: data });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    await loadCfg(true);
  };

  /* 预警 / 定时任务：先在本地改，点保存一起提交 */
  L['sp.cfg.alert.cond'] = function (ds) { editList('alerts', ds.i, 'cond', ds.el.value); };
  L['sp.cfg.alert.level'] = function (ds) { editList('alerts', ds.i, 'level', ds.el.value); };
  L['sp.cfg.alert.action'] = function (ds) { editList('alerts', ds.i, 'action', ds.el.value); };
  L['sp.cfg.alert.en'] = function (ds) { editList('alerts', ds.i, 'en', ds.el.checked); };
  L['sp.cfg.alert.save'] = async function () {
    const r = await App.call('sp.config.save', { kind: 'alert', list: arr(S.cfg && S.cfg.alerts) });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.toast('预警规则已保存');
    await loadCfg();
  };
  L['sp.cfg.task.when'] = function (ds) { editList('tasks', ds.i, 'when', ds.el.value); };
  L['sp.cfg.task.what'] = function (ds) { editList('tasks', ds.i, 'what', ds.el.value); };
  L['sp.cfg.task.en'] = function (ds) { editList('tasks', ds.i, 'en', ds.el.checked); };
  L['sp.cfg.task.save'] = async function () {
    const r = await App.call('sp.config.save', { kind: 'task', list: arr(S.cfg && S.cfg.tasks) });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.toast('定时任务已保存，会同步到「我的任务」');
    await loadCfg();
  };

  function editList(key, i, field, val) {
    if (!S.cfg) return;
    const list = arr(S.cfg[key]);
    if (!list[num(i)]) return;
    list[num(i)][field] = val;
  }

  async function loadCfg(silent) {
    try {
      const r = await App.call('sp.config.get', {});
      if (r && r.ok) S.cfg = r;
    } catch (e) { /* 忽略 */ }
    if (!silent) App.render();
  }

  /* ================= 推送设置交互 ================= */
  L['sp.push.url'] = function (ds) {
    if (!S.push) return;
    const ch = arr(S.push.channels).find(function (c) { return c.key === ds.k; });
    if (ch) ch.webhook = ds.el.value.trim();
  };
  L['sp.push.clear'] = async function (ds) {
    const ch = arr(S.push && S.push.channels).find(function (c) { return c.key === ds.k; });
    if (ch) ch.webhook = '__clear__';
    await savePush();
    App.toast('已清除地址');
  };
  L['sp.push.level'] = function (ds) {
    if (!S.push) return;
    S.push.levels = arr(S.push.levels);
    const i = S.push.levels.indexOf(ds.k);
    if (ds.el.checked && i < 0) S.push.levels.push(ds.k);
    if (!ds.el.checked && i >= 0) S.push.levels.splice(i, 1);
  };
  L['sp.push.cooldown'] = function (ds) { if (S.push) S.push.cooldownHours = Number(ds.el.value) || 0; };
  L['sp.push.quietStart'] = function (ds) { if (S.push) S.push.quietStart = ds.el.value; };
  L['sp.push.quietEnd'] = function (ds) { if (S.push) S.push.quietEnd = ds.el.value; };
  L['sp.push.save'] = async function () {
    const r = await App.call('sp.push.save', {
      channels: arr(S.push && S.push.channels).map(function (c) { return { key: c.key, webhook: c.webhook, enabled: c.enabled }; }),
      levels: arr(S.push && S.push.levels),
      cooldownHours: num(S.push && S.push.cooldownHours, 6),
      quietStart: (S.push && S.push.quietStart) || '',
      quietEnd: (S.push && S.push.quietEnd) || ''
    });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    S.push = r.settings;
    App.toast('推送设置已保存');
    await loadPushLogs();
  };
  L['sp.push.test'] = async function (ds) {
    /* 先把当前输入框里的地址存下来，否则用户填了没保存就点测试会报"未配置" */
    await L['sp.push.save']();
    App.toast('正在发送测试消息…');
    const r = await App.call('sp.push.test', { channel: ds.k });
    if (r && r.ok) App.toast(r.channel + ' 测试消息已发送，请到群里确认');
    else App.toast((r && r.error) || '发送失败', 'error');
    await loadPushLogs();
  };
  L['sp.push.scan'] = async function () {
    App.toast('正在扫描库存并推送…');
    const r = await App.call('sp.push.scan', {});
    if (r && r.quiet) App.toast(r.message);
    else if (r && r.ok) App.toast((r.message || '') + (r.sent ? '，已推送 ' + r.sent + ' 条' : ''));
    else App.toast((r && r.error) || '推送失败', 'error');
    await loadPushLogs();
  };

  async function loadPush() {
    try {
      const r = await App.call('sp.push.get', {});
      if (r && r.ok) S.push = r;
    } catch (e) { /* 忽略 */ }
    await loadPushLogs();
  }
  async function loadPushLogs() {
    try {
      const r = await App.call('sp.push.logs', {});
      if (r && r.ok) S.pushLogs = r.logs;
    } catch (e) { /* 忽略 */ }
    App.render();
  }

  /* ================= 加载 ================= */
  async function loadData(force) {
    if (S.loading) return;
    S.loading = true;
    try {
      const r = await App.call('sp.overview', {});
      if (r && r.ok) {
        S.boot = r;
        S.data = r;
        if (!S.planCfg) S.planCfg = { name: '', scope: '全部产品', forecastMode: 'weighted', forecastDays: 90, strategy: 'steady', considerPromo: true, considerProduction: true };
      }
    } catch (e) { /* 保持已有数据 */ }
    S.loading = false;
    App.render();
  }

  Views.bind = Views.bind || {};
  Views.bind['supply'] = function () {
    /* 支持 #supply?tab=purchase 直达某个页签（分享/快捷入口用） */
    const m = String(location.hash || '').match(/[?&]tab=(\w+)/);
    if (m && TABS.some(function (t) { return t.key === m[1]; })) S.tab = m[1];
    if (!S.boot && !S.loading) loadData();
    if (S.boot && S.tab === 'purchase' && !S.calc) loadCalc();
    if (S.boot && S.tab === 'ship' && !S.shipPool) loadPool();
    if (S.boot && S.tab === 'po' && !S.po) loadPo();
    if (S.boot && S.tab === 'track' && !S.track) loadTrack();
    if (S.boot && S.tab === 'config' && !S.cfg) loadCfg();
  };
  w.SupplyUI = { S: S, loadData: loadData };
})(window);
