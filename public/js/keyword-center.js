/* 关键词监控助手 · 页面
 * 两个一级页面：自然关键词（SEO）/ 广告关键词（SP），共用顶部筛选、重点产品切换与右侧 Agent 工作空间。
 *
 * 数据原则：所有数字来自后端返回；未接通的数据源显示「未接入」+ 需要什么权限，不用 0 或模拟值代替。
 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  Views.changes = Views.changes || {};
  const A = {};
  Views.actions.keywordCenter = A;
  /* 同时挂一份到 keywordCenterOPS，供 app.js 的 kc. 前缀别名转发使用 */
  Views.actions.keywordCenterOPS = A;

  const K = {
    tab: 'seo',            /* seo | ads */
    data: null, adsData: null, loading: false, err: '',
    /* AUD-004：记录已加载的筛选指纹，阻止渲染后重复拉取 */
    fingerprint: null,
    productId: '', site: '', shop: '', days: 30, from: '', to: '',
    category: '', importance: '', text: '',
    detail: null, ops: null, reviews: null,
    trendMetric: 'rank',
    calc: { price: '', marginRate: '', cvr: '', cpc: '', targetAcos: '' },
    alertsOpen: true
  };
  w.KeywordCenter = K;

  const TABS = [{ key: 'seo', label: '自然关键词', sub: 'SEO' }, { key: 'ads', label: '广告关键词', sub: 'SP' }];
  const DAY_OPTIONS = [1, 2, 7, 14, 30, 90];

  function esc(x) { return App.esc(x); }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function num(v) { return v === null || v === undefined || v === '' ? '—' : v; }
  function pct(v, d) { return v === null || v === undefined ? '—' : (Number(v) * 100).toFixed(d === undefined ? 1 : d) + '%'; }
  function money(v, site) {
    if (v === null || v === undefined || v === '' || isNaN(Number(v))) return '—';
    const d = K.tab === 'seo' ? K.data : K.adsData;
    const cur = site || (d && d.context && d.context.product && d.context.product.site) || (d && d.context && d.context.site) || 'JP';
    const sym = cur === 'JP' ? '¥' : '$';
    return sym + Number(v).toLocaleString('zh-CN', { maximumFractionDigits: 0 });
  }
  function rankText(v) { return v === null || v === undefined ? '—' : '#' + v; }
  function shortDate(s) { return s ? String(s).slice(5) : ''; }
  /* 把 kc.calc.price 这类字段名安全地转成 DOM id（所有点都换成连字符） */
  function idOf(chg) { return String(chg || '').split('.').join('-'); }

  /* ================= 页面骨架 ================= */
  Views['keyword-monitor'] = function () {
    const d = K.tab === 'seo' ? K.data : K.adsData;
    if (!d && !K.err) return skeleton('正在读取关键词监控数据…');
    if (K.err) return '<div class="page-head"><div><h1 class="page-title">关键词监控助手</h1></div></div>' +
      '<div class="card"><div class="notice warn">' + esc(K.err) + '</div></div>';

    return '<div class="ap-layout"><div class="ap-layout-main">' +
      pageHead(d) + filterBar(d) + productStrip(d) +
      (K.tab === 'seo' ? seoBody(d) : adsBody(d)) + '</div>' +
      agentSpace(d) + '</div>';
  };

  function skeleton(msg) {
    return '<div class="page-head"><div><h1 class="page-title">关键词监控助手</h1>' +
      '<p class="page-desc">' + esc(msg) + '</p></div></div><div class="card"><div class="empty">加载中</div></div>';
  }

  function pageHead(d) {
    const ctx = d.context || {};
    return '<div class="page-head kc-head"><div>' +
      '<h1 class="page-title">关键词监控助手</h1>' +
      '<p class="page-desc">追踪自然排名与广告表现，关联运营操作，评估每次优化的实际效果。</p></div>' +
      '<div class="home-head-actions">' +
      (ctx.lastCollectAt ? '<span class="hint">最近采集 ' + esc(App.date(ctx.lastCollectAt)) + '</span>' : '<span class="hint">尚未采集</span>') +
      '<button class="btn sm" data-act="kc.collect">⟳ 立即执行</button>' +
      '<button class="btn sm" data-act="kc.config">监控配置</button>' +
      '</div></div>' +
      '<div class="kc-tabs">' + TABS.map(function (t) {
        return '<button class="kc-tab' + (K.tab === t.key ? ' on' : '') + '" data-act="kc.tab" data-v="' + t.key + '">' +
          esc(t.label) + '<em>' + esc(t.sub) + '</em></button>';
      }).join('') + '</div>';
  }

  /* ---------- 顶部全局筛选 ---------- */
  function filterBar(d) {
    const ctx = d.context || {};
    const sites = [{ key: '', name: '全部站点' }, { key: 'JP', name: 'JP 日本' }, { key: 'US', name: 'US 美国' },
      { key: 'UK', name: 'UK 英国' }, { key: 'DE', name: 'DE 德国' }];
    const prod = ctx.product;
    return '<div class="kc-filter">' +
      sel('站点', 'kc.site', sites, K.site) +
      /* 店铺改成下拉：同页其它筛选项都是下拉，只有这里是文本框，用户会以为
         "必须手打店铺名"。选项来自本项目已登记的店铺；一个都没有时也保留
         "全部店铺"，不让人看到空壳。 */
      sel('店铺', 'kc.shop', buildShopOptions(ctx), K.shop) +
      sel('父体 ASIN', 'kc.parent', buildParentOptions(ctx.products), K.parentAsin || '') +
      sel('子 ASIN', 'kc.product', buildChildOptions(ctx.products), K.productId) +
      '<div class="kc-fitem"><label>时间</label><div class="kc-days">' + DAY_OPTIONS.map(function (n) {
        return '<button class="kc-day' + (K.days === n ? ' on' : '') + '" data-act="kc.days" data-v="' + n + '">' + dayLabel(n) + '</button>';
      }).join('') + '</div></div>' +
      (K.tab === 'seo' ? sel('关键词分组', 'kc.category', [{ key: '', name: '全部分组' }].concat(arr(d.categories)), K.category) : '') +
      (K.tab === 'seo' ? sel('重要性', 'kc.importance', [{ key: '', name: '全部' }, { key: 'high', name: '高' }, { key: 'mid', name: '中' }, { key: 'low', name: '低' }], K.importance) : '') +
      '<div class="kc-fitem kc-fsearch"><label>搜索关键词</label>' +
      '<input class="inp sm" id="kc-text" value="' + esc(K.text) + '" placeholder="关键词或中文释义" data-field="kc.text" />' +
      (K.text || K.category || K.importance ? '<button class="btn xs" data-act="kc.clearFilter">清除</button>' : '') + '</div>' +
      '</div>';
  }
  function dayLabel(n) { return n === 1 ? '今日' : n === 2 ? '昨日' : n + '天'; }
  function sel(label, chg, opts, val) {
    return '<div class="kc-fitem"><label>' + esc(label) + '</label>' +
      '<select class="inp sm" data-field="' + chg + '">' + arr(opts).map(function (o) {
        return '<option value="' + esc(o.key) + '"' + (String(o.key) === String(val) ? ' selected' : '') + '>' + esc(o.name) + '</option>';
      }).join('') + '</select></div>';
  }
  /* 店铺选项：从项目上下文里收集真实店铺名，去重后加「全部店铺」 */
  function buildShopOptions(ctx) {
    const out = [{ key: '', name: '全部店铺' }];
    const seen = {};
    const push = function (name) {
      const n = String(name || '').trim();
      if (!n || seen[n]) return;
      seen[n] = 1;
      out.push({ key: n, name: n });
    };
    arr((ctx || {}).shops).forEach(push);
    arr((ctx || {}).products).forEach(function (p) { push(p && p.shop); });
    arr((ctx || {}).products).forEach(function (p) { push(p && p.store); });
    return out;
  }
  function buildParentOptions(list) {
    const out = [{ key: '', name: '全部父体' }];
    const seen = {};
    arr(list).forEach(function (p) {
      const pa = p.parentAsin || '';
      if (!pa && p.group) { /* 无父体时用分组代替分组维度 */ }
      const k = pa || '__none';
      if (seen[k]) return;
      seen[k] = 1;
      out.push({ key: pa, name: pa || '（无父体）' });
    });
    return out;
  }
  function buildChildOptions(list) {
    const out = [];
    arr(list).forEach(function (p) {
      out.push({ key: p.id, name: p.name + ' · ' + p.asin });
    });
    return out.length ? out : [{ key: '', name: '暂无产品' }];
  }

  /* ---------- 我的重点产品 ---------- */
  function productStrip(d) {
    const list = arr(d.context && d.context.products);
    if (!list.length) {
      return '<div class="kc-prods"><div class="kc-prods-h"><b>我的重点产品</b></div>' +
        '<div class="kc-empty-inline">还没有重点产品。<button class="btn xs primary" data-act="kc.product.new">＋ 添加产品</button>' +
        '<span class="hint">支持从企业产品库导入，也可直接填 ASIN 建档案（无父体的独立 ASIN 同样支持）</span></div></div>';
    }
    return '<div class="kc-prods">' +
      '<div class="kc-prods-h"><b>我的重点产品</b><span class="hint">' + list.length + ' 个产品组</span>' +
      '<button class="btn xs" data-act="kc.product.new">＋ 产品管理</button></div>' +
      '<div class="kc-prods-row">' + list.map(function (p) {
        const on = String(p.id) === String(K.productId);
        return '<button class="kc-prod' + (on ? ' on' : '') + '" data-act="kc.product.pick" data-id="' + esc(p.id) + '">' +
          '<div class="kc-prod-n">' + esc(p.name) + '</div>' +
          '<div class="kc-prod-s">' + p.keywordCount + ' 个监控关键词</div>' +
          '<div class="kc-prod-x">' + (p.alertCount ? '<span class="kc-badge red">' + p.alertCount + ' 项异常</span>' : '<span class="kc-badge gray">0 项异常</span>') +
          (p.todoCount ? '<span class="kc-badge orange">' + p.todoCount + ' 待办</span>' : '') + '</div>' +
          '</button>';
      }).join('') + '</div></div>';
  }

  /* ================= 自然关键词 ================= */
  function seoBody(d) {
    const m = d.metrics || {};
    /* 一个关键词都没监控时，0 不是「统计结果」而是「还没数据」 */
    K.metricEmpty = (m.total || 0) === 0;
    return metricRow([
      { label: '监控关键词', value: m.total, sub: '核心词 ' + (m.coreCount || 0) + ' 个', tone: 'purple', act: 'kc.drill', v: 'all' },
      { label: '自然排名上升', value: m.up, sub: '较上一采集日改善', tone: 'green', act: 'kc.drill', v: 'up' },
      { label: '自然排名下降', value: m.down, sub: (m.downHigh || 0) + ' 个降幅超过 5 位', tone: 'red', act: 'kc.drill', v: 'down' },
      { label: 'Top 10 关键词', value: m.top10, sub: '占比 ' + (m.top10Pct === null ? '—' : m.top10Pct + '%'), tone: 'blue' },
      { label: 'ASIN 总 Sessions', value: trafficCell(m.traffic), sub: m.traffic && !m.traffic.available ? '未接入 SP-API' : '较上期', tone: 'teal', noSource: m.traffic && !m.traffic.available },
      { label: '待处理任务', value: m.todoCount || 0, sub: '来自异常与人工创建', tone: 'orange', act: 'kc.todo' }
    ]) + trendCard(d) + listingCoverageCard(d) + keywordTable(d) + alertConfigCard(d);
  }

  function trafficCell(t) {
    if (!t || !t.available) return null;
    return t.sessions;
  }

  function metricRow(list) {
    return '<div class="kc-metrics">' + list.map(function (x) {
      const noSrc = x.noSource || x.value === null || x.value === undefined;
      /* 空态（还没有任何关键词）时，0 不代表「真实统计为 0」，标成「无数据」更准确 */
      const empty = !noSrc && K.metricEmpty === true;
      const tagText = noSrc ? '未接入' : (empty ? '无数据' : '真实');
      const inner = '<div class="kc-m-top">' +
        '<span>' + esc(x.label) + '</span>' +
        '<span class="kc-metric-tag' + (noSrc || empty ? ' off' : '') + '">' + tagText + '</span>' +
        '</div>' +
        '<div class="kc-m-v tone-' + esc(x.tone || 'purple') + (noSrc || empty ? ' muted' : '') + '">' +
        (noSrc ? '—' : esc(typeof x.value === 'number' ? String(x.value) : x.value)) + '</div>' +
        '<div class="kc-m-s">' + esc(noSrc ? '数据源未接通' : (empty ? '还没有采集数据' : (x.sub || ''))) + '</div>';
      return x.act
        ? '<button class="kc-metric" data-act="' + esc(x.act) + '" data-v="' + esc(x.v || '') + '">' + inner + '</button>'
        : '<div class="kc-metric">' + inner + '</div>';
    }).join('') + '</div>';
  }

  /* ---------- 趋势图 ---------- */
  function trendCard(d) {
    const t = d.trend || { points: [], ops: [], hasData: false };
    const ctx = d.context || {};
    return '<section class="kc-card">' +
      '<div class="kc-card-h"><b>自然排名与流量关联趋势</b>' +
      '<div class="kc-card-tools">' +
      '<span class="hint">' + esc(periodLabel()) + '</span>' +
      '<select class="inp xs" data-field="kc.trendMetric">' +
      '<option value="rank"' + (K.trendMetric === 'rank' ? ' selected' : '') + '>自然排名（平均）</option>' +
      '<option value="ad"' + (K.trendMetric === 'ad' ? ' selected' : '') + '>广告位次（平均）</option>' +
      '</select></div></div>' +
      (t.hasData ? svgTrend(d) : '<div class="kc-empty-chart">' +
        '<svg viewBox="0 0 100 40"><path d="M0 30 L20 22 L40 26 L60 14 L80 18 L100 10" fill="none" stroke="#DCD9F5" stroke-width="1.2"/></svg>' +
        '<p>该时间段没有连续的排名数据</p><p class="hint">执行一次采集后趋势会显示；历史数据不会因为重新采集而丢失。</p></div>') +
      '<div class="kc-chart-note">' +
      '<span class="kc-lg"><i class="dot rank"></i>自然排名（数字越小越好）</span>' +
      ((t.ops || []).length ? '<span class="kc-lg"><i class="dot op"></i>运营操作（' + t.ops.length + ' 个）</span>' : '') +
      '<span class="hint" style="margin-left:auto">ASIN 总流量需 SP-API 业务报表，当前未接入</span>' +
      '</div>' +
      ((t.ops || []).length ? '<div class="kc-op-marks">' + t.ops.slice(0, 6).map(function (o) {
        return '<span class="kc-op-mark" data-act="kc.op.view" data-id="' + esc(o.id) + '">' +
          '<b>' + esc(shortDate(o.date)) + '</b>' + esc(o.name) + '</span>';
      }).join('') + '</div>' : '') +
      '</section>';
  }

  function periodLabel() {
    return '近 ' + K.days + ' 天';
  }

  /* 用 SVG 画折线：x=日期，y=排名（反向，1 在顶部）
   * 注意：只有 1 个数据点时折线画不出来，必须额外画点 + 提示，否则整块看起来是空白 */
  function svgTrend(d) {
    const all = arr(d.trend.points);
    if (!all.length) return '';
    const withData = all.filter(function (p) { return p.avgRank !== null; });
    if (!withData.length) {
      return '<div class="kc-empty-chart"><p>该时间段没有排名数据</p>' +
        '<p class="hint">执行一次采集后会有数据点；历史记录不会被覆盖。</p></div>';
    }
    const W = 900, H = 240, PL = 44, PR = 16, PT = 18, PB = 28;
    const vals = withData.map(function (p) { return p.avgRank; });
    const minV = Math.min.apply(null, vals), maxV = Math.max.apply(null, vals);
    const pad = Math.max(2, Math.round((maxV - minV) * 0.3));
    const lo = Math.max(1, minV - pad), hi = Math.max(lo + 2, maxV + pad);
    const x = function (i) { return PL + (W - PL - PR) * (all.length === 1 ? 0.5 : i / (all.length - 1)); };
    const y = function (v) { return PT + (H - PT - PB) * ((v - lo) / Math.max(1, hi - lo)); };

    let line = '', dots = '';
    all.forEach(function (p, i) {
      if (p.avgRank === null) return;
      const px = x(i), py = y(p.avgRank);
      line += (line ? ' L' : 'M') + px.toFixed(1) + ' ' + py.toFixed(1);
      dots += '<circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="4" fill="#8170ED" stroke="#fff" stroke-width="1.5"/>';
    });
    let ticks = '';
    for (let k = 0; k <= 4; k++) {
      const v = lo + (hi - lo) * k / 4;
      const py = y(v);
      ticks += '<line x1="' + PL + '" y1="' + py.toFixed(1) + '" x2="' + (W - PR) + '" y2="' + py.toFixed(1) + '" stroke="#F0F1F5"/>' +
        '<text x="' + (PL - 8) + '" y="' + (py + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="#8C8E9D">#' + Math.round(v) + '</text>';
    }
    let xlabels = '';
    const step = Math.max(1, Math.ceil(all.length / 8));
    all.forEach(function (p, i) {
      if (i % step !== 0 && i !== all.length - 1) return;
      xlabels += '<text x="' + x(i).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="10" fill="#8C8E9D">' + esc(shortDate(p.date)) + '</text>';
    });
    /* 单点情况：加一段水平虚线示意「尚无对比」 */
    const onlyOne = withData.length === 1;
    const solo = onlyOne
      ? '<line x1="' + PL + '" y1="' + y(withData[0].avgRank).toFixed(1) + '" x2="' + (W - PR) + '" y2="' + y(withData[0].avgRank).toFixed(1) +
        '" stroke="#C9C3F9" stroke-width="1" stroke-dasharray="4 4"/>'
      : '';
    return '<div class="kc-chart"><svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">' +
      ticks + solo + '<path d="' + line + '" fill="none" stroke="#8170ED" stroke-width="2" stroke-linejoin="round"/>' + dots + xlabels + '</svg>' +
      (onlyOne ? '<div class="kc-chart-tip">目前只有 1 次采集（' + esc(withData[0].date) + ' 平均第 ' + withData[0].avgRank +
        ' 位）。再执行几次采集后，这里会显示排名走势。</div>' : '') + '</div>';
  }

  /* ---------- Listing 覆盖 ---------- */
  function listingCoverageCard(d) {
    const rows = arr(d.keywords).filter(function (k) { return k.coverTitle !== null || k.coverPoints !== null || k.coverCheckedAt; });
    return '<section class="kc-card">' +
      '<div class="kc-card-h"><b>Listing 关键词覆盖分析</b>' +
      '<div class="kc-card-tools"><button class="btn xs" data-act="kc.coverage">检查覆盖</button></div></div>' +
      (rows.length ? '<table class="kc-tbl"><thead><tr><th>关键词</th><th>标题</th><th>五点</th><th>描述</th><th>Search Terms</th><th>建议</th></tr></thead><tbody>' +
        rows.map(function (k) {
          return '<tr><td>' + esc(k.keyword) + '<div class="hint">' + esc(k.keywordZh) + '</div></td>' +
            covCell(k.coverTitle) + covCell(k.coverPoints) + covCell(k.coverDesc) + covCell(k.coverST) +
            '<td class="hint">' + esc(k.coverSuggestion || '—') + '</td></tr>';
        }).join('') + '</tbody></table>'
        : '<div class="kc-empty-inline">还没有覆盖分析结果。点击「检查覆盖」会读取该 ASIN 最近一次采集的 Listing 内容做比对。' +
        '<span class="hint">描述与 Search Terms 西柚 MCP 不返回时为「—（未采集）」，不当作未覆盖。</span></div>') +
      '</section>';
  }
  function covCell(v) {
    if (v === null || v === undefined) return '<td class="hint">—（未采集）</td>';
    return '<td>' + (v ? '<span class="cov-yes">已覆盖</span>' : '<span class="cov-no">未覆盖</span>') + '</td>';
  }

  /* ---------- 关键词明细表 ---------- */
  function keywordTable(d) {
    const rows = arr(d.keywords);
    if (!rows.length) {
      return '<section class="kc-card"><div class="kc-card-h"><b>关键词监控明细</b>' +
        '<div class="kc-card-tools"><button class="btn xs primary" data-act="kc.keyword.new">＋ 添加关键词</button>' +
        '<button class="btn xs" data-act="kc.keyword.import">批量导入</button></div></div>' +
        '<div class="kc-empty-inline">还没有监控关键词。可以手动添加、批量粘贴，或从词库 / 广告搜索词报告导入。</div></section>';
    }
    return '<section class="kc-card">' +
      '<div class="kc-card-h"><b>关键词监控明细（' + rows.length + '）</b>' +
      '<div class="kc-card-tools">' +
      '<button class="btn xs primary" data-act="kc.keyword.new">＋ 添加关键词</button>' +
      '<button class="btn xs" data-act="kc.keyword.import">批量导入</button>' +
      '<button class="btn xs" data-act="kc.export">导出</button></div></div>' +
      '<div class="kc-tbl-wrap"><table class="kc-tbl kc-tbl-kw"><thead><tr>' +
      '<th>关键词</th><th>分类</th><th>搜索量</th><th>当前</th><th>较上次</th><th>7日前</th><th>30日前</th>' +
      '<th>变化</th><th>历史最佳</th><th>目标</th><th>广告位</th><th>CPC</th><th>最近操作</th><th>状态</th><th></th>' +
      '</tr></thead><tbody>' +
      rows.map(function (k) {
        return '<tr class="kc-row" data-act="kc.keyword.open" data-id="' + esc(k.id) + '">' +
          '<td class="kc-kw"><b>' + esc(k.keyword) + '</b><div class="hint">' + esc(k.keywordZh || '—') + '</div></td>' +
          '<td>' + App.badge(k.categoryName, k.category === 'core' ? 'purple' : k.category === 'exact' ? 'blue' : 'gray') + '</td>' +
          '<td class="num">' + (k.searchVolume === null ? '—' : k.searchVolume.toLocaleString()) + '</td>' +
          '<td class="num strong">' + rankText(k.current) + '</td>' +
          '<td class="num">' + rankText(k.yesterday) + '</td>' +
          '<td class="num">' + rankText(k.d7) + '</td>' +
          '<td class="num">' + rankText(k.d30) + '</td>' +
          '<td>' + deltaCell(k.delta) + '</td>' +
          '<td class="num">' + rankText(k.best) + '</td>' +
          '<td class="num">' + (k.targetRank ? 'Top ' + k.targetRank : '—') + '</td>' +
          '<td class="num">' + (k.adPos === null ? '—' : '#' + k.adPos) + '</td>' +
          '<td class="num">' + (k.adCpc === null ? '—' : money(k.adCpc)) + '</td>' +
          '<td class="hint">' + (k.lastOp ? esc(String(k.lastOp.at).slice(5, 10) + ' ' + k.lastOp.typeName) : '—') + '</td>' +
          '<td>' + App.badge(k.alertState, k.alertTone) + '</td>' +
          '<td><button class="btn xs" data-act="kc.keyword.open" data-id="' + esc(k.id) + '">详情</button></td>' +
          '</tr>';
      }).join('') + '</tbody></table></div></section>';
  }
  function deltaCell(d) {
    if (d === null || d === undefined) return '<span class="hint">—</span>';
    if (d === 0) return '<span class="kc-d flat">持平</span>';
    return '<span class="kc-d ' + (d > 0 ? 'up' : 'down') + '">' + (d > 0 ? '↑' : '↓') + Math.abs(d) + '</span>';
  }

  /* ---------- 异常监控配置 ---------- */
  function alertConfigCard(d) {
    const rules = arr(d.rules);
    const alerts = arr(d.alerts);
    return '<section class="kc-card">' +
      '<div class="kc-card-h"><b>自然关键词异常监控</b>' +
      '<div class="kc-card-tools">' +
      (alerts.length ? '<span class="kc-badge orange">' + alerts.length + ' 条待处理</span>' : '<span class="kc-badge gray">暂无异常</span>') +
      '<button class="btn xs" data-act="kc.alerts.detect">立即检测</button>' +
      '<button class="btn xs" data-act="kc.alerts.all">查看全部</button></div></div>' +
      '<div class="kc-rules">' + rules.map(function (r) {
        return '<span class="kc-rule' + (r.on ? ' on' : '') + '">' + esc(r.name) +
          (r.param ? '<em>' + r.param + r.unit + '</em>' : '') + '</span>';
      }).join('') + '</div>' +
      (alerts.length ? '<div class="kc-alert-list">' + alerts.slice(0, 5).map(function (a) {
        return '<div class="kc-alert"><span class="kc-alert-sev ' + (a.severity === 'high' ? 'high' : a.severity === 'mid' ? 'mid' : 'low') + '"></span>' +
          '<div><b>' + esc(a.ruleName) + '</b><div>' + esc(a.text) + '</div>' +
          '<div class="hint">' + esc(a.date) + '</div></div>' +
          '<div class="kc-alert-f">' + App.badge(a.state, 'orange') +
          '<button class="btn xs" data-act="kc.alert.handle" data-id="' + esc(a.id) + '">处理</button></div></div>';
      }).join('') + '</div>' : '') +
      '</section>';
  }

  /* ================= 广告关键词 ================= */
  function adsBody(d) {
    const m = d.metrics || {};
    K.metricEmpty = false;   /* 广告页的「—」已经由 noSource 表达，不再叠加无数据标记 */
    if (!m.available) {
      return sourceBlock('广告关键词数据未接入') +
        metricRow([
          { label: '广告花费', value: null, tone: 'purple', noSource: true },
          { label: '广告销售额', value: null, tone: 'blue', noSource: true },
          { label: 'ACoS', value: null, tone: 'red', noSource: true },
          { label: '平均 CPC', value: null, tone: 'teal', noSource: true },
          { label: '广告 CVR', value: null, tone: 'green', noSource: true },
          { label: 'ROAS', value: null, tone: 'indigo', noSource: true },
          { label: '利润 ROI', value: null, tone: 'orange', noSource: true }
        ]) + placementCard(d) + officialCard(d) + calculatorCard(d) + adsTable(d);
    }
    return metricRow([
      { label: '广告花费', value: money(m.spend), sub: periodLabel(), tone: 'purple' },
      { label: '广告销售额', value: money(m.sales), tone: 'blue' },
      { label: 'ACoS', value: pct(m.acos), sub: '目标 25%', tone: 'red' },
      { label: '平均 CPC', value: money(m.cpc), tone: 'teal' },
      { label: '广告 CVR', value: pct(m.cvr), tone: 'green' },
      { label: 'ROAS', value: num(m.roas), tone: 'indigo' },
      { label: '利润 ROI', value: pct(m.roi), sub: (d.margin && d.margin.assumed ? '按假设 35% 利润率' : '按产品设定 ' + Math.round((d.margin ? d.margin.rate : 0.35) * 100) + '% 利润率'), tone: 'orange' }
    ]) + placementCard(d) + officialCard(d) + calculatorCard(d) + adsTable(d);
  }

  function sourceBlock(title) {
    const src = (K.adsData && K.adsData.metrics && K.adsData.metrics.source) || {};
    return '<section class="kc-card kc-src-block">' +
      '<div class="kc-src-h">' + esc(title) + '</div>' +
      '<p>本页面需要 <b>Amazon Ads API</b> 才能读取真实的广告花费、曝光、点击、订单与 CPC。当前未授权，所以以下指标一律留空，不用模拟数据填充。</p>' +
      '<div class="kc-src-need"><b>接入需要：</b>' + esc(src.need || 'Amazon Ads API 授权：advertising::campaign_management 与 Report 权限、profileId、店铺授权') + '</div>' +
      '<div class="kc-src-need"><b>说明：</b>西柚 MCP 返回的「SP 广告位」是自然搜索结果中看到的广告位次，与 Amazon 官方以广告活动为粒度的归因排位不是同一口径，不能直接当作关键词级的广告收益。</div>' +
      '<div class="kc-src-act"><b>过渡方案：</b>从广告后台导出搜索词或关键词报表（含日期、关键词、匹配方式、曝光、点击、订单、花费），可直接粘贴导入，数据来源会标为「手工导入」，与 API 数据区分显示。' +
      '<button class="btn sm primary" data-act="kc.ads.import" style="margin-top:8px">手工导入广告报表</button></div>' +
      '</section>';
  }

  /* 手工导入广告报表（真实数据，来源标注 manual-import） */
  A['ads.import'] = function () {
    App.modal({
      title: '手工导入广告报表',
      cls: 'wide',
      body: '<div class="kc-hint">从 Amazon 广告后台导出「搜索词报表」或「关键词报表」，按下方格式粘贴。日期格式 YYYY-MM-DD；没有的字段留空即可。</div>' +
        '<div class="kc-hint" style="font-family:ui-monospace,monospace;background:#F7F8FC;padding:8px;border-radius:6px">' +
        '日期,关键词,实际搜索词,匹配方式,广告排位,竞价,曝光,点击,订单,花费,销售额</div>' +
        '<textarea class="inp kc-ta" id="kc-ads-ta" rows="9" placeholder="2026-12-08,ワイヤレスマイク,wireless microphone,精准匹配,2,150,1520,80,12,9800,240000"></textarea>' +
        '<div class="hint" style="margin-top:6px">导入后会写入广告历史档案，按 campaign/匹配方式/日期独立保存，不覆盖已有记录。</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="kc.ads.doImport">导入</button>'
    });
  };
  A['ads.doImport'] = async function () {
    const ta = document.getElementById('kc-ads-ta');
    const lines = String(ta ? ta.value : '').split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean);
    if (!lines.length) return App.toast('没有可导入的内容', 'error');
    const d = K.adsData || {};
    const prod = (d.context && d.context.product) || null;
    const rows = [];
    lines.forEach(function (line, i) {
      if (i === 0 && /日期|date/i.test(line)) return;   /* 跳过表头 */
      const p = line.split(/[,\t]/).map(function (x) { return x.trim(); });
      if (p.length < 3) return;
      rows.push({
        date: p[0], keyword: p[1], searchTerm: p[2] || '', matchType: p[3] || '',
        adPos: p[4] === '' || p[4] === undefined ? null : Number(p[4]),
        bid: p[5] === '' || p[5] === undefined ? null : Number(p[5]),
        impressions: Number(p[6] || 0), clicks: Number(p[7] || 0),
        orders: Number(p[8] || 0), spend: Number(p[9] || 0), sales: Number(p[10] || 0),
        productId: prod ? prod.id : '', asin: prod ? prod.asin : '',
        site: prod ? prod.site : 'JP', shop: prod ? prod.shop : ''
      });
    });
    if (!rows.length) return App.toast('没有解析到有效行，检查一下格式', 'error');
    const r = await App.call('kw.ads.import', { rows: rows });
    if (!r || !r.ok) return App.toast((r && r.error) || '导入失败', 'error');
    App.closeModal();
    App.toast('导入完成：新增 ' + r.added + ' 条，更新 ' + r.updated + ' 条（来源：手工导入）', 'ok');
    K.adsData = null;
    load();
  };

  /* ---------- 广告排位价值 ---------- */
  function placementCard(d) {
    const pv = d.placement || { bands: [], recommendation: '' };
    const bands = arr(pv.bands);
    const hasAny = bands.some(function (b) { return b.observations > 0; });
    return '<section class="kc-card">' +
      '<div class="kc-card-h"><b>广告排位价值评估</b><small>不同排位区间的成本与收益对比</small></div>' +
      (hasAny ? '<table class="kc-tbl"><thead><tr><th>排位</th><th>观测次数</th><th>点击</th><th>CPC</th><th>CVR</th><th>ACoS</th><th>利润 ROI</th><th>可信度</th></tr></thead><tbody>' +
        bands.map(function (b) {
          return '<tr><td><b>' + esc(b.name) + '</b></td><td class="num">' + b.observations + '</td>' +
            '<td class="num">' + b.clicks + '</td>' +
            '<td class="num">' + (b.cpc === null ? '—' : money(b.cpc)) + '</td>' +
            '<td class="num">' + pct(b.cvr) + '</td>' +
            '<td class="num">' + pct(b.acos) + '</td>' +
            '<td class="num">' + pct(b.roi) + '</td>' +
            '<td>' + App.badge(b.confidence, b.tone) + (b.note ? '<div class="hint">' + esc(b.note) + '</div>' : '') + '</td></tr>';
        }).join('') + '</tbody></table>' : '<div class="kc-empty-inline">暂无广告排位观测数据。<span class="hint">接入 Ads API 后，每次采集会累积各排位区间的点击/订单样本；点击样本 ≥ 50 才会给出可信度评级。</span></div>') +
      (pv.recommendation ? '<div class="kc-reco">' + esc(pv.recommendation) + '</div>' : '') +
      (pv.caveat ? '<div class="kc-caveat">' + esc(pv.caveat) + '</div>' : '') +
      '</section>';
  }

  function officialCard(d) {
    const o = d.official || {};
    return '<section class="kc-card">' +
      '<div class="kc-card-h"><b>官方广告位置效果分析</b>' +
      (o.available ? '' : '<small>' + App.badge('未接入', 'gray') + '</small>') + '</div>' +
      (o.available ? '' : '<div class="kc-empty-inline">' + esc(o.message || '') +
        '<div class="kc-src-need"><b>需要：</b>' + esc(o.need || '') + '</div></div>') +
      '</section>';
  }

  /* ---------- CPC 盈利测算器 ---------- */
  function calculatorCard(d) {
    const r = d.calculator || {};
    const inp = r.input || {};
    const prod = (d.context && d.context.product) || null;
    if ((inp.targetAcos === null || inp.targetAcos === undefined) && prod && prod.targetAcos) {
      K.calc = K.calc || {};
      if (K.calc.targetAcos === undefined || K.calc.targetAcos === '') inp.targetAcos = prod.targetAcos;
    }
    return '<section class="kc-card">' +
      '<div class="kc-card-h"><b>CPC 盈利测算器</b><small>输入参数实时计算</small></div>' +
      '<div class="kc-calc">' +
      calcField('产品售价（日元）', 'kc.calc.price', inp.price) +
      calcField('广告前贡献利润率 %', 'kc.calc.marginRate', inp.marginRate === null ? null : Math.round(inp.marginRate * 100)) +
      calcField('广告转化率 %', 'kc.calc.cvr', inp.cvr === null ? null : Math.round(inp.cvr * 1000) / 10) +
      calcField('实际 CPC', 'kc.calc.cpc', inp.cpc) +
      calcField('目标 ACoS %', 'kc.calc.targetAcos', inp.targetAcos === null ? null : Math.round(inp.targetAcos * 100)) +
      '<div class="kc-calc-f"><button class="btn sm primary" data-act="kc.calc.run">重新测算</button>' +
      '<button class="btn sm" data-act="kc.calc.reset">重置</button></div></div>' +
      '<div class="kc-calc-out">' +
      calcOut('目标 CPC 上限', r.targetCpc === null || r.targetCpc === undefined ? '—' : money(r.targetCpc), 'purple') +
      calcOut('盈亏平衡 CPC', r.breakEvenCpc === null || r.breakEvenCpc === undefined ? '—' : money(r.breakEvenCpc), 'blue') +
      calcOut('每单广告成本', r.costPerOrder === null || r.costPerOrder === undefined ? '—' : money(r.costPerOrder), 'teal') +
      calcOut('每单贡献利润', r.profitPerOrder === null || r.profitPerOrder === undefined ? '—' : money(r.profitPerOrder), 'indigo') +
      calcOut('测算 ACoS', pct(r.acosNow), 'orange') +
      calcOut('测算利润 ROI', pct(r.roiNow), 'green') +
      '</div>' +
      '<div class="kc-calc-verdict tone-' + esc(r.tone || 'gray') + '">' + esc(r.verdict || '') + '</div>' +
      (arr(r.missing).length ? '<div class="kc-caveat">缺少参数：' + esc(arr(r.missing).join('、')) + '</div>' : '') +
      '<details class="kc-formula"><summary>计算公式</summary><ul>' +
      arr(r.formula).map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('') + '</ul>' +
      '<p class="hint">' + esc(r.note || '') + '</p></details>' +
      '</section>';
  }
  function calcField(label, chg, v) {
    /* 优先用用户已输入的值（K.calc），避免重渲染后输入被清空 */
    const key = chg.split('.').pop();
    const raw = (K.calc && K.calc[key] !== undefined && K.calc[key] !== '') ? K.calc[key] : v;
    const val = (raw === null || raw === undefined || raw === '') ? '' : String(raw);
    return '<label class="kc-cf"><span>' + esc(label) + '</span>' +
      '<input class="inp sm" type="number" step="any" data-field="' + esc(chg) + '" id="' + esc(idOf(chg)) + '" value="' + esc(val) + '" placeholder="—" /></label>';
  }
  function calcOut(label, v, tone) {
    return '<div class="kc-co"><span>' + esc(label) + '</span><b class="tone-' + esc(tone) + '">' + esc(v) + '</b></div>';
  }

  /* ---------- 广告明细 ---------- */
  function adsTable(d) {
    const rows = arr(d.adsRows);
    if (!rows.length) {
      return '<section class="kc-card"><div class="kc-card-h"><b>广告关键词明细</b>' +
        '<small>投放关键词与消费者实际搜索词分开管理</small></div>' +
        '<div class="kc-empty-inline">还没有广告数据。接入 Amazon Ads API 后，或手工导入广告报表（含关键词、匹配方式、曝光、点击、订单、花费），这里会显示每个投放词的排位、CPC、ACoS 与价值评估。</div></section>';
    }
    return '<section class="kc-card"><div class="kc-card-h"><b>广告关键词明细（' + rows.length + '）</b>' +
      '<small>投放关键词与消费者实际搜索词分开管理</small></div>' +
      '<div class="kc-tbl-wrap"><table class="kc-tbl"><thead><tr>' +
      '<th>投放关键词</th><th>实际搜索词</th><th>匹配</th><th>广告排位</th><th>自然排名</th>' +
      '<th>竞价</th><th>CPC</th><th>曝光</th><th>点击</th><th>CTR</th><th>订单</th><th>CVR</th>' +
      '<th>花费</th><th>ACoS</th><th>ROI</th><th>价值评估</th></tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr><td><b>' + esc(r.keyword) + '</b></td>' +
          '<td class="hint">' + esc(r.searchTerm || '—') + '</td>' +
          '<td>' + App.badge(r.matchType, 'gray') + '</td>' +
          '<td class="num">' + rankText(r.adPos) + '</td>' +
          '<td class="num">' + rankText(r.natRank) + '</td>' +
          '<td class="num">' + (r.bid === null ? '—' : money(r.bid)) + '</td>' +
          '<td class="num">' + (r.cpc === null ? '—' : money(r.cpc)) + '</td>' +
          '<td class="num">' + (r.impressions || 0).toLocaleString() + '</td>' +
          '<td class="num">' + (r.clicks || 0).toLocaleString() + '</td>' +
          '<td class="num">' + pct(r.ctr) + '</td>' +
          '<td class="num">' + (r.orders || 0) + '</td>' +
          '<td class="num">' + pct(r.cvr) + '</td>' +
          '<td class="num">' + money(r.spend) + '</td>' +
          '<td class="num">' + pct(r.acos) + '</td>' +
          '<td class="num">' + pct(r.roi) + '</td>' +
          '<td>' + App.badge(r.value, r.tone) + '</td></tr>';
      }).join('') + '</tbody></table></div></section>';
  }

  /* ================= 右侧 Agent 面板（与其他 Agent 页统一，同一套组件） ================= */
  function agentSpace(d) {
    if (!w.AgentPanel) return '';
    const ctx = d.context || {};
    const p = ctx.product;
    const kws = arr(d.keywords);
    const alerts = arr(d.alerts);
    return w.AgentPanel.render({
      view: 'keyword-monitor',
      name: '关键词监控 Agent',
      role: '自然排名与广告关键词追踪',
      avatar: '词',
      hint: '我追踪 ' + kws.length + ' 个关键词的排名变化' +
        (alerts.length ? '，当前 ' + alerts.length + ' 条异常待处理' : '') +
        '，也能关联你的运营操作评估效果。',
      askHint: '问点什么，例如：这个核心词为什么排名下降？',
      quick: ['今天有哪些关键词异常？', '哪些关键词排名下降了？', '最近做过的运营操作效果如何？', '广告数据为什么是空的？'],
      flowName: '关键词巡检',
      steps: arr(K.flow).length ? K.flow : defaultFlow(),
      tasks: arr(d.todos).map(function (t) {
        return { title: t.title, status: t.status, at: t.at, source: t.source };
      }),
      logs: arr(K.logs)
    });
  }

  function defaultFlow() {
    return [
      { name: '读取监控配置', state: 'done' },
      { name: '采集自然排名', state: 'done' },
      { name: '采集广告数据', state: 'skip', detail: '广告数据源未接入' },
      { name: '数据清洗与指标计算', state: 'done' },
      { name: '关联运营操作', state: 'done' },
      { name: '异常识别', state: 'pending' },
      { name: '生成建议与待办', state: 'pending' },
      { name: '推送飞书 / 钉钉', state: 'pending' }
    ];
  }
  function stateLabel(s) {
    return ({ done: '已完成', running: '执行中', pending: '待执行', skip: '跳过', failed: '失败' })[s] || s;
  }

  /* ================= 数据绑定 =================
   * AUD-004：bind 在每次 render 后都会调用。以前无条件 load()，
   * load 完又 renderIf → bind → load，页面静止也会持续重复拉取。
   * 现在：数据已对应当前筛选条件就不再请求；并发去重；切页作废回调。 */
  Views.bind['keyword-monitor'] = function () {
    const G = w.LoadGuard;
    if (!G) return;                     /* 没有守卫时宁可不加载，也不制造死循环 */
    if (K.fingerprint && K.fingerprint === key()) return;   /* 数据已是当前筛选 → 不重复请求 */
    return G.dedupe('keyword:' + key(), function () { return load(); }, false);
  };

  /* 当前筛选条件指纹：任一条件变化都应重新加载一次 */
  function key() {
    return [K.tab, K.productId || '', K.site || '', K.shop || '', K.days || '',
      K.from || '', K.to || '', K.category || '', K.importance || '', K.text || ''].join('|');
  }

  async function load(quiet) {
    if (K.loading) return;
    K.loading = true;
    K.err = '';
    /* 记下发起请求时的筛选指纹，成功后写回；失败不写，便于重试 */
    const reqKey = key();
    const G = w.LoadGuard;
    const valid = G ? G.token('keyword-monitor') : function () { return true; };
    const payload = {
      productId: K.productId, site: K.site, shop: K.shop, days: K.days,
      from: K.from, to: K.to, category: K.category, importance: K.importance, text: K.text
    };
    try {
      if (K.tab === 'seo') {
        const r = await App.call('kw.seo', payload, true);
        if (r && r.ok) {
          K.data = r;
          if (!K.productId && r.context.product) K.productId = r.context.product.id;
        } else K.err = (r && r.error) || '读取失败';
      } else {
        const r = await App.call('kw.ads', payload, true);
        if (r && r.ok) { K.adsData = r; if (!K.productId && r.context.product) K.productId = r.context.product.id; }
        else K.err = (r && r.error) || '读取失败';
      }
      /* Agent 日志、工作流状态与操作记录 */
      const ag = await App.call('kw.agent.logs', { productId: K.productId }, true);
      if (ag && ag.ok) { K.logs = ag.logs; K.flow = ag.flow; K.runs = ag.runs; }
      const st = await App.call('kw.op.list', { productId: K.productId }, true);
      if (st && st.ok) K.ops = st.ops;
    } catch (e) { K.err = e.message; }
    K.loading = false;
    /* 已切走就不再回填，避免旧页数据覆盖当前页 */
    if (!valid()) return;
    if (!K.err) K.fingerprint = reqKey;
    App.renderIf('keyword-monitor');
  }
  /* AUD-004：统一由 bind 按需加载。
     这里清掉指纹表示"数据过期了"，再 render 让 bind 发起恰一轮请求。
     这样避免「动作直接 load + bind 又 load」一次筛选触发两轮。 */
  K.reload = function () { K.fingerprint = null; App.render(); };

  /* ================= 交互动作 ================= */
  A['tab'] = function (ds) {
    K.tab = ds.v;
    K.detail = null;
    K.fingerprint = null;
    App.render();
  };
  A['days'] = function (ds) { K.days = Number(ds.v); K.from = ''; K.to = ''; K.fingerprint = null; App.render(); };
  A['product.pick'] = function (ds) { K.productId = ds.id; K.fingerprint = null; App.render(); };
  A['drill'] = function (ds) {
    if (ds.v === 'up') K.text = '';
    if (ds.v === 'down') { K.sortBy = 'down'; }
    App.toast('已按「' + (ds.v === 'up' ? '上升' : ds.v === 'down' ? '下降' : '全部') + '」定位，明细表在下方');
  };
  A['clearFilter'] = function () { K.category = ''; K.importance = ''; K.text = ''; K.fingerprint = null; App.render(); };

  A['collect'] = async function () {
    if (!K.productId) return App.toast('请先选择产品', 'error');
    App.toast('正在真实调用西柚 MCP 采集排名…');
    const r = await App.call('kw.collect', { productId: K.productId });
    if (!r || !r.ok) return App.toast((r && r.error) || '采集失败', 'error');
    const s = r.summary || {};
    App.toast('采集完成：' + s.total + ' 词，有排名 ' + s.ranked + '，未进 Top50 ' + s.notInTop50 + '，新增异常 ' + s.alerts + '（' + (r.credits || 0) + ' credits）', 'ok');
    load();
  };

  A['keyword.open'] = async function (ds) {
    const r = await App.call('kw.keyword.detail', { id: ds.id });
    if (!r || !r.ok) return App.toast((r && r.error) || '读取失败', 'error');
    showKeywordDetail(r);
  };

  function showKeywordDetail(r) {
    const k = r.keyword;
    const hist = arr(k.trend);
    App.modal({
      title: '关键词档案 · ' + k.keyword, cls: 'wide',
      body: '<div class="kc-kd">' +
        '<div class="kc-kd-top">' +
        '<div><b>' + esc(k.keyword) + '</b><span class="hint">' + esc(k.keywordZh || '') + '</span></div>' +
        '<div>' + App.badge(k.categoryName, 'purple') + App.badge('重要性 ' + k.importanceName, 'gray') +
        App.badge(k.alertState, k.alertTone) + '</div></div>' +
        '<div class="kc-kd-metrics">' +
        kdMetric('当前排名', rankText(k.current)) + kdMetric('目标', k.targetRank ? 'Top ' + k.targetRank : '—') +
        kdMetric('历史最佳', rankText(k.best)) + kdMetric('7日前', rankText(k.d7)) +
        kdMetric('30日前', rankText(k.d30)) + kdMetric('广告位', rankText(k.adPos)) +
        '</div>' +
        '<div class="kc-kd-sec"><b>历史排名（全部记录，不覆盖）</b>' +
        (hist.length ? '<table class="kc-tbl"><thead><tr><th>日期</th><th>自然排名</th><th>所在页</th><th>广告位</th><th>状态</th><th>来源</th></tr></thead><tbody>' +
          hist.slice().reverse().map(function (h) {
            return '<tr><td>' + esc(h.date) + '</td>' +
              '<td class="num strong">' + rankText(h.rank) + '</td>' +
              '<td class="num">' + (h.page ? '第 ' + h.page + ' 页' : '—') + '</td>' +
              '<td class="num">' + rankText(h.adPos) + '</td>' +
              '<td class="hint">' + esc(h.status === 'ranked' ? '有排名' : h.status === 'found_no_rank' ? '出现但未返回位次' : '未进 Top50') + '</td>' +
              '<td class="hint">' + esc(h.source || '') + '</td></tr>';
          }).join('') + '</tbody></table>' : '<div class="hint">还没有排名历史</div>') + '</div>' +
        '<div class="kc-kd-sec"><b>运营操作（' + arr(r.ops).length + '）</b>' +
        (arr(r.ops).length ? arr(r.ops).map(function (o) {
          return '<div class="kc-op-row"><div><b>' + esc(o.typeName) + '</b> <span class="hint">' + esc(App.date(o.at)) + '</span>' +
            '<div>' + esc(o.before || '—') + ' → ' + esc(o.after || '—') + '</div>' +
            (o.reason ? '<div class="hint">原因：' + esc(o.reason) + '</div>' : '') + '</div>' +
            '<div>' + App.badge(o.reviewState || '观察中', 'orange') + '</div></div>';
        }).join('') : '<div class="hint">还没有运营操作记录</div>') +
        '<button class="btn xs" data-act="kc.op.new" data-kw="' + esc(k.id) + '">＋ 记录一次操作</button></div>' +
        '<div class="kc-kd-sec"><b>异常记录（' + arr(r.alerts).length + '）</b>' +
        (arr(r.alerts).length ? arr(r.alerts).map(function (a) {
          return '<div class="kc-op-row"><div><b>' + esc(a.ruleName) + '</b><div>' + esc(a.text) + '</div>' +
            '<div class="hint">' + esc(a.date) + '</div></div>' + App.badge(a.state, 'orange') + '</div>';
        }).join('') : '<div class="hint">无异常</div>') + '</div>' +
        '</div>',
      footer: '<button class="btn" data-act="modal-close">关闭</button>' +
        '<button class="btn primary" data-act="kc.ask.kw" data-kw="' + esc(k.id) + '">让 Agent 分析</button>'
    });
  }
  function kdMetric(label, v) {
    return '<div class="kc-kd-m"><span>' + esc(label) + '</span><b>' + esc(v) + '</b></div>';
  }

  /* ---- 产品 / 关键词维护 ---- */
  A['product.new'] = function () {
    App.modal({
      title: '添加重点产品',
      body: '<div class="kc-form">' +
        field('产品名称', 'kp-name', '', '例如：Vimo C') +
        field('ASIN', 'kp-asin', '', 'B0XXXXXXXX') +
        field('父体 ASIN（可选）', 'kp-parent', '', '独立 ASIN 可留空') +
        '<label class="kc-f"><span>站点</span><select class="inp" id="kp-site"><option value="JP">JP 日本</option><option value="US">US 美国</option><option value="UK">UK 英国</option><option value="DE">DE 德国</option></select></label>' +
        field('店铺', 'kp-shop', '', '例如：COMICA 官方店') +
        field('售价（用于 CPC 测算）', 'kp-price', '', '例如：7279') +
        field('广告前贡献利润率 %', 'kp-margin', '', '例如：35') +
        field('目标 ACoS %', 'kp-acos', '', '例如：25') +
        '</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="kc.product.save">保存</button>'
    });
  };
  function field(label, id, v, ph) {
    return '<label class="kc-f"><span>' + esc(label) + '</span>' +
      '<input class="inp" id="' + esc(id) + '" value="' + esc(v || '') + '" placeholder="' + esc(ph || '') + '" /></label>';
  }
  A['product.save'] = async function () {
    const g = function (id) { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
    const r = await App.call('kw.product.save', {
      name: g('kp-name'), asin: g('kp-asin'), parentAsin: g('kp-parent'), site: g('kp-site'),
      shop: g('kp-shop'), price: g('kp-price'),
      marginRate: g('kp-margin') ? Number(g('kp-margin')) / 100 : null,
      targetAcos: g('kp-acos') ? Number(g('kp-acos')) / 100 : null
    });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.closeModal();
    App.toast('产品已添加', 'ok');
    K.productId = r.product.id;
    load();
  };

  A['keyword.new'] = function () {
    if (!K.productId) return App.toast('请先选择产品', 'error');
    App.modal({
      title: '添加监控关键词',
      body: '<div class="kc-form">' +
        field('关键词（目标站点原始语言）', 'kk-word', '', '例如：ワイヤレスマイク') +
        field('中文释义', 'kk-zh', '', '方便运营理解') +
        '<label class="kc-f"><span>分类</span><select class="inp" id="kk-cat">' +
        ['core:核心词', 'exact:精准词', 'long:长尾词', 'ad:推广词'].map(function (x) {
          const p = x.split(':');
          return '<option value="' + p[0] + '">' + p[1] + '</option>';
        }).join('') + '</select></label>' +
        '<label class="kc-f"><span>重要性</span><select class="inp" id="kk-imp"><option value="high">高</option><option value="mid" selected>中</option><option value="low">低</option></select></label>' +
        field('月搜索量（可选）', 'kk-sv', '', '填了就标来源') +
        field('目标自然排名', 'kk-target', '10', '例如 10 表示 Top 10') +
        '</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="kc.keyword.save">保存</button>'
    });
  };
  A['keyword.save'] = async function () {
    const g = function (id) { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
    const r = await App.call('kw.keyword.save', {
      productId: K.productId, keyword: g('kk-word'), keywordZh: g('kk-zh'),
      category: g('kk-cat'), importance: g('kk-imp'),
      searchVolume: g('kk-sv') || null, searchVolumeSource: g('kk-sv') ? '手工录入' : '',
      targetRank: g('kk-target')
    });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.closeModal(); App.toast('关键词已添加', 'ok'); load();
  };

  A['keyword.import'] = function () {
    if (!K.productId) return App.toast('请先选择产品', 'error');
    App.modal({
      title: '批量导入关键词',
      body: '<div class="kc-hint">每行一个关键词；支持「关键词,中文释义,搜索量」三列（逗号或 Tab 分隔）。重复词会自动跳过。</div>' +
        '<textarea class="inp kc-ta" id="kk-bulk" rows="10" placeholder="USB マイク,USB麦克风,90500&#10;ゲーミングマイク,游戏麦克风,49100"></textarea>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="kc.keyword.doImport">导入</button>'
    });
  };
  A['keyword.doImport'] = async function () {
    const ta = document.getElementById('kk-bulk');
    const lines = String(ta ? ta.value : '').split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean);
    const list = lines.map(function (l) {
      const p = l.split(/[,\t]/).map(function (x) { return x.trim(); });
      return { keyword: p[0], keywordZh: p[1] || '', searchVolume: p[2] || null,
        searchVolumeSource: p[2] ? '批量导入' : '' };
    });
    const r = await App.call('kw.keyword.bulkAdd', { productId: K.productId, list: list, source: '批量导入' });
    if (!r || !r.ok) return App.toast((r && r.error) || '导入失败', 'error');
    App.closeModal();
    App.toast('导入完成：新增 ' + r.added + ' 个，跳过 ' + r.skipped + ' 个', 'ok');
    load();
  };

  A['coverage'] = async function () {
    if (!K.productId) return App.toast('请先选择产品', 'error');
    App.toast('正在读取 Listing 快照做覆盖比对…');
    const r = await App.call('kw.listingCoverage', { productId: K.productId });
    if (!r || !r.ok) return App.toast((r && r.error) || '覆盖检查失败', 'error');
    App.toast('已检查 ' + arr(r.rows).length + ' 个关键词', 'ok');
    load();
  };

  A['alerts.detect'] = async function () {
    if (!K.productId) return App.toast('请先选择产品', 'error');
    const r = await App.call('kw.alerts.detect', { productId: K.productId });
    if (!r || !r.ok) return App.toast((r && r.error) || '检测失败', 'error');
    App.toast('检测完成：命中 ' + r.found + ' 条异常，新增 ' + r.saved + ' 条', 'ok');
    load();
  };

  /* ---- CPC 测算 ---- */
  A['calc.run'] = async function () {
    const g = function (chg) { const el = document.getElementById(idOf(chg)); return el ? el.value.trim() : ''; };
    const input = {
      price: g('kc.calc.price') || null,
      marginRate: g('kc.calc.marginRate') ? Number(g('kc.calc.marginRate')) / 100 : null,
      cvr: g('kc.calc.cvr') ? Number(g('kc.calc.cvr')) / 100 : null,
      cpc: g('kc.calc.cpc') || null,
      targetAcos: g('kc.calc.targetAcos') ? Number(g('kc.calc.targetAcos')) / 100 : null
    };
    /* 记住用户输入，重渲染后仍保留 */
    K.calc = {
      price: input.price || '', marginRate: input.marginRate === null ? '' : input.marginRate * 100,
      cvr: input.cvr === null ? '' : input.cvr * 100, cpc: input.cpc || '',
      targetAcos: input.targetAcos === null ? '' : input.targetAcos * 100
    };
    const r = await App.call('kw.calc.cpc', input);
    if (!r || !r.ok) return App.toast((r && r.error) || '测算失败', 'error');
    if (K.adsData) K.adsData.calculator = r.result;
    App.render();
    App.toast('已重新测算：' + (r.result.verdict || ''), 'ok');
  };
  A['calc.reset'] = function () {
    K.calc = { price: '', marginRate: '', cvr: '', cpc: '', targetAcos: '' };
    App.render();
  };

  /* ---- 监控配置 ---- */
  A['config'] = function () {
    const d = K.data || {};
    const rules = arr(d.rules);
    App.modal({
      title: '监控配置',
      cls: 'wide',
      body: '<div class="kc-form">' +
        '<label class="kc-f"><span>采集频率</span><select class="inp" id="kcfg-freq">' +
        '<option value="daily">每日一次</option><option value="manual">仅手动执行</option>' +
        '</select><span class="hint">自动执行需要服务端持续运行；关闭服务后不会执行。</span></label>' +
        '<div class="kc-f"><span style="font-size:11.5px;color:var(--text-3);font-weight:600">自然排名异常规则</span>' +
        '<div class="kc-rules">' + rules.map(function (r) {
          return '<span class="kc-rule' + (r.on ? ' on' : '') + '">' + esc(r.name) + (r.param ? '<em>' + r.param + r.unit + '</em>' : '') + '</span>';
        }).join('') + '</div></div>' +
        '<div class="kc-f"><span style="font-size:11.5px;color:var(--text-3);font-weight:600">广告监控规则</span>' +
        '<div class="kc-rules">' + arr((K.adsData || {}).official || K.data ? [] : []).join('') +
        ['CPC 异常上涨 30%', '广告排位下降 3 位', 'ACoS 超标', '利润 ROI 不达标', '高花费无订单 3 天'].map(function (n) {
          return '<span class="kc-rule on">' + esc(n) + '</span>';
        }).join('') + '</div></div>' +
        '<div class="kc-src-need"><b>消息渠道：</b>飞书 / 钉钉 / 站内消息。当前飞书、钉钉的实际发送状态请在「办公软件连接」页查看；未连接时不会发送，也不会标记为已送达。</div>' +
        '<div class="kc-src-need"><b>说明：</b>本版本规则阈值按 PRD 默认值生效，按产品 / 关键词组分别配置阈值尚未开放。规则改动需在代码层变更。</div>' +
        '</div>',
      footer: '<button class="btn primary" data-act="modal-close">知道了</button>'
    });
  };

  /* ---- 运营操作：新增 / 查看 ---- */
  A['op.new'] = function (ds) {
    const d = K.data || {};
    const prod = (d.context && d.context.product) || null;
    const kws = arr(d.keywords);
    const types = ['ads_bid:调整广告竞价', 'ads_budget:调整广告预算', 'ads_placement:调整位置系数',
      'ads_exact:新增精准投放', 'ads_negative:添加否定词', 'coupon:Coupon', 'deal:Deal',
      'member:会员折扣', 'promo:限时促销', 'listing_title:修改标题', 'listing_points:修改五点',
      'listing_image:修改主图', 'listing_aplus:修改 A+', 'listing_st:修改 Search Terms',
      'price_up:涨价', 'price_down:降价', 'price_reset:恢复原价',
      'stock_out:缺货', 'stock_in:补货', 'offsite_aff:红人推广', 'offsite_social:社媒推广', 'offsite_other:站外引流'];
    App.modal({
      title: '记录一次运营操作',
      cls: 'wide',
      body: '<div class="kc-form">' +
        '<label class="kc-f"><span>操作类型</span><select class="inp" id="kop-type">' +
        types.map(function (t) { const p = t.split(':'); return '<option value="' + p[0] + '">' + p[1] + '</option>'; }).join('') +
        '</select></label>' +
        '<label class="kc-f"><span>影响范围</span><select class="inp" id="kop-scope" onchange="(function(v){var a=document.getElementById(\'kop-kw\');if(a)a.style.display=v===\'keyword\'?\'\':\'none\';})(this.value)">' +
        '<option value="product">整个 ASIN（' + esc(prod ? prod.name : '当前产品') + '）—— 自动关联该产品下全部 ' + kws.length + ' 个关键词</option>' +
        '<option value="keyword">单个关键词</option></select>' +
        '<span class="hint">选中整个 ASIN 时只需记录一次，系统会把这次操作关联到该 ASIN 下所有监控关键词的历史档案。</span></label>' +
        '<div id="kop-kw" style="display:none"><label class="kc-f"><span>选择关键词</span><select class="inp" id="kop-kwid">' +
        kws.map(function (k) { return '<option value="' + esc(k.id) + '">' + esc(k.keyword) + '</option>'; }).join('') +
        '</select></label></div>' +
        '<label class="kc-f"><span>调整前</span><input class="inp" id="kop-before" placeholder="例如：竞价 ¥120" /></label>' +
        '<label class="kc-f"><span>调整后</span><input class="inp" id="kop-after" placeholder="例如：竞价 ¥150" /></label>' +
        '<label class="kc-f"><span>操作原因</span><input class="inp" id="kop-reason" placeholder="为什么做这次调整" /></label>' +
        '<label class="kc-f"><span>预期目标</span><input class="inp" id="kop-expect" placeholder="希望达到什么效果" /></label>' +
        '<label class="kc-f"><span>复盘周期</span><select class="inp" id="kop-review">' +
        '<option value="3">3 天</option><option value="7" selected>7 天</option><option value="14">14 天</option><option value="30">30 天</option>' +
        '</select></label>' +
        '<label class="kc-f"><span>补充备注</span><input class="inp" id="kop-remark" placeholder="可选" /></label>' +
        '<div class="kc-src-need"><b>说明：</b>本系统只做记录与效果追踪，<b>不会修改任何真实售价、广告预算或 Listing</b>。</div>' +
        '</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="kc.op.save">保存并建立观察任务</button>'
    });
  };
  A['op.save'] = async function () {
    const g = function (id) { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
    const d = K.data || {};
    const prod = (d.context && d.context.product) || null;
    const scope = g('kop-scope') || 'product';
    const r = await App.call('kw.op.create', {
      productId: prod ? prod.id : '',
      scope: scope,
      keywordIds: scope === 'keyword' && g('kop-kwid') ? [g('kop-kwid')] : [],
      type: g('kop-type'), before: g('kop-before'), after: g('kop-after'),
      reason: g('kop-reason'), expect: g('kop-expect'),
      reviewDays: Number(g('kop-review')) || 7, remark: g('kop-remark')
    });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.closeModal();
    App.toast('已记录，关联 ' + r.affectedCount + ' 个关键词，并建立 ' + (Number(g('kop-review')) || 7) + ' 天观察任务', 'ok');
    load();
  };

  A['op.view'] = function (ds) {
    const op = arr(K.ops).find(function (o) { return o.id === ds.id; });
    if (!op) return App.toast('找不到这条操作记录', 'error');
    App.modal({
      title: '运营操作详情',
      body: '<div class="kc-kd"><div class="kc-kd-metrics">' +
        '<div class="kc-kd-m"><span>操作类型</span><b style="font-size:13px">' + esc(op.typeName) + '</b></div>' +
        '<div class="kc-kd-m"><span>操作时间</span><b style="font-size:13px">' + esc(App.date(op.at)) + '</b></div>' +
        '<div class="kc-kd-m"><span>影响关键词</span><b>' + arr(op.affected).length + '</b></div>' +
        '<div class="kc-kd-m"><span>复盘周期</span><b>' + op.reviewDays + ' 天</b></div>' +
        '</div>' +
        '<div class="kc-kd-sec"><b>调整内容</b><div class="kc-op-row"><div>' +
        '<div>' + esc(op.before || '—') + ' → ' + esc(op.after || '—') + '</div>' +
        (op.reason ? '<div class="hint">原因：' + esc(op.reason) + '</div>' : '') +
        (op.expect ? '<div class="hint">预期：' + esc(op.expect) + '</div>' : '') +
        (op.remark ? '<div class="hint">备注：' + esc(op.remark) + '</div>' : '') +
        '</div><div>' + App.badge(op.reviewState || '观察中', 'orange') + '</div></div></div>' +
        '</div>',
      footer: '<button class="btn" data-act="modal-close">关闭</button>'
    });
  };

  /* ---- 导出：生成 CSV 下载（真实数据） ---- */
  A['export'] = function () {
    const d = K.data;
    if (!d) return App.toast('没有可导出的数据', 'error');
    const rows = arr(d.keywords);
    if (!rows.length) return App.toast('没有可导出的关键词', 'error');
    const head = ['关键词', '中文释义', '分类', '重要性', '搜索量', '当前排名', '较上次', '7日前', '30日前',
      '变化', '历史最佳', '目标排名', '广告位', 'CPC', '状态', '最近操作'];
    const lines = [head.join(',')];
    rows.forEach(function (k) {
      const cells = [k.keyword, k.keywordZh, k.categoryName, k.importanceName,
        k.searchVolume === null ? '' : k.searchVolume,
        k.current === null ? '' : k.current, k.yesterday === null ? '' : k.yesterday,
        k.d7 === null ? '' : k.d7, k.d30 === null ? '' : k.d30,
        k.delta === null ? '' : k.delta, k.best === null ? '' : k.best,
        k.targetRank ? 'Top ' + k.targetRank : '', k.adPos === null ? '' : k.adPos,
        k.adCpc === null ? '' : k.adCpc, k.alertState,
        k.lastOp ? String(k.lastOp.at).slice(0, 10) + ' ' + k.lastOp.typeName : ''];
      lines.push(cells.map(function (c) {
        const s = String(c === null || c === undefined ? '' : c);
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(','));
    });
    /* BOM 让 Excel 正确识别 UTF-8 中文 */
    const csv = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const prod = d.context && d.context.product;
    a.href = url;
    a.download = '关键词监控_' + (prod ? prod.asin : 'all') + '_' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    App.toast('已导出 ' + rows.length + ' 个关键词', 'ok');
  };

  /* ---- 异常：查看全部 / 处理 ---- */
  A['alerts.all'] = function () {
    const d = K.data || {};
    const list = arr(d.alerts);
    App.modal({
      title: '自然关键词异常（' + list.length + '）',
      cls: 'wide',
      body: list.length ? '<table class="kc-tbl"><thead><tr><th>规则</th><th>关键词</th><th>说明</th><th>日期</th><th>状态</th><th></th></tr></thead><tbody>' +
        list.map(function (a) {
          return '<tr><td>' + App.badge(a.ruleName, a.severity === 'high' ? 'red' : a.severity === 'mid' ? 'orange' : 'gray') + '</td>' +
            '<td>' + esc(a.keyword) + '</td><td>' + esc(a.text) + '</td><td class="hint">' + esc(a.date) + '</td>' +
            '<td>' + App.badge(a.state, 'orange') + '</td>' +
            '<td><button class="btn xs" data-act="kc.alert.handle" data-id="' + esc(a.id) + '">处理</button></td></tr>';
        }).join('') + '</tbody></table>'
        : '<div class="kc-empty-inline">当前没有待处理异常。</div>',
      footer: '<button class="btn" data-act="modal-close">关闭</button>'
    });
  };
  A['alert.handle'] = async function (ds) {
    const r = await App.call('kw.alert.update', { id: ds.id, state: '处理中' });
    if (!r || !r.ok) return App.toast((r && r.error) || '更新失败', 'error');
    App.closeModal();
    App.toast('已标记为「处理中」', 'ok');
    load();
  };

  /* ---- Agent 交互：统一走标准面板（真实调用大模型 + 页面真实数据上下文） ---- */
  A['ask.kw'] = function (ds) {
    App.closeModal();
    const d = K.data;
    const k = arr(d && d.keywords).find(function (x) { return x.id === ds.kw; });
    if (w.AgentPanel) w.AgentPanel.ask('keyword-monitor', '分析一下「' + (k ? k.keyword : '该关键词') + '」的排名表现和原因');
  };

  /* ---- 输入变化 ---- */
  Views.changes['kc.site'] = function (el) { K.site = el.value; load(); };
  Views.changes['kc.shop'] = function (el) { K.shop = el.value; };
  Views.changes['kc.parent'] = function (el) { load(); };
  Views.changes['kc.product'] = function (el) { K.productId = el.value; load(); };
  Views.changes['kc.category'] = function (el) { K.category = el.value; load(); };
  Views.changes['kc.importance'] = function (el) { K.importance = el.value; load(); };
  Views.changes['kc.text'] = function (el) { K.text = el.value; };
  Views.changes['kc.trendMetric'] = function (el) { K.trendMetric = el.value; App.render(); };
  /* 测算器输入：change 时写入 K.calc，重渲染后不丢值 */
  ['price', 'marginRate', 'cvr', 'cpc', 'targetAcos'].forEach(function (k) {
    Views.changes['kc.calc.' + k] = function (el) { K.calc = K.calc || {}; K.calc[k] = el.value; };
  });
})(window);
