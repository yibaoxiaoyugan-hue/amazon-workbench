/* 广告优化师（按用户文档重构）
 *
 * 八个模块，三个阶段：
 *   发现问题：全店诊断 → ASIN 诊断 → 关键词诊断 → 竞价与位置 → 预算与结构
 *   制定执行：优化执行
 *   监控复盘：项目监控 → 效果复盘
 *
 * V1 原则（用户要求"先做出来页面，然后分阶段开发"）：
 *   页面框架全部做出来、可点击切换；有数据的模块展示真实计算，
 *   没数据的模块明确显示"待接入哪份报表"，绝不用假数据占位。
 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  Views.actions.adsPro = Views.actions.adsPro || {};
  const L = Views.actions.adsPro;

  const MODULES = [
    { key: 'store', name: '全店诊断', icon: '◉', stage: 'A', desc: '今天全店广告表现如何，先处理哪些产品' },
    { key: 'asin', name: 'ASIN 诊断', icon: '◎', stage: 'A', desc: '为什么这个产品广告表现变差/变好' },
    { key: 'keyword', name: '关键词诊断', icon: '⌕', stage: 'A', desc: '广告费花在哪些词上，值不值得继续投' },
    { key: 'bid', name: '竞价与位置', icon: '¥', stage: 'A', desc: '点击成本是否合理，广告位置值不值得' },
    { key: 'budget', name: '预算与结构', icon: '◫', stage: 'A', desc: '预算有没有花在正确的地方' },
    { key: 'exec', name: '优化执行', icon: '✓', stage: 'B', desc: '今天到底要改哪些广告' },
    { key: 'monitor', name: '项目监控', icon: '◔', stage: 'C', desc: '调整之后有没有效果' },
    { key: 'review', name: '效果复盘', icon: '↺', stage: 'C', desc: '这次优化有没有价值，下次怎么做' }
  ];

  const S = {
    mod: 'store', dim: 'campaign', days: 7, targetAcos: 0.3,
    data: null, loading: false, err: null,
    asinKey: '', batches: null, importOpen: false, importRes: null,
    bidForm: { price: 3980, cvr: 0.08, targetAcos: 0.3, currentCpc: 120 },
    recs: null, recFilter: '全部', recSel: {}, projects: null, projOpen: '',
    alerts: null, chkResult: null,
    reviews: null, revDraft: null, revFields: null, revVerdict: null, revVerdicts: null,
    kbOpen: false, kb: null, kbQuery: {}, kbResult: null,
    bidRes: null
  };

  function esc(x) { return App.esc(x); }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function num(x, d) { const n = Number(x); return isFinite(n) ? n : (d === undefined ? null : d); }
  function m(v) { return v === null || v === undefined ? '—' : String(Math.round(Number(v) * 100) / 100); }
  function p(v) { return v === null || v === undefined ? '—' : v + '%'; }
  function cur(v) { return v === null || v === undefined ? '—' : '¥' + Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 }); }
  /* 环比标记。
     invert=false（默认）：涨是好事（销售、ROAS、CTR、CVR、订单）
     invert=true：涨是坏事（花费、CPC、ACOS、CPA）
     颜色必须按"好坏"给，不能按"涨跌"给 —— 否则花费涨 6.7% 显示绿色会误导。 */
  function chg(v, invert) {
    if (v === null || v === undefined) return '<i class="ad-chg na">—</i>';
    const n = Number(v);
    const good = invert ? n < 0 : n > 0;
    const tone = n === 0 ? 'flat' : (good ? 'up' : 'down');
    return '<i class="ad-chg ' + tone + '">' + (n > 0 ? '+' : '') + v + '%</i>';
  }
  function prioTag(pz) {
    return '<i class="ad-pri ' + String(pz).toLowerCase() + '">' + pz + '</i>';
  }

  /* ================= 页面 ================= */
  Views.adsPro = function () {
    return '<div class="ad-page">' + head() + moduleBar() + '<div class="ad-body">' + body() + '</div></div>';
  };

  function head() {
    return '<div class="ad-head"><div><h1 class="ad-title">广告优化师</h1>' +
      '<p class="ad-sub">从广告诊断到优化执行、项目监控与效果复盘</p></div>' +
      '<div class="ad-head-r">' +
      '<select class="input ad-sel" data-act="ad.days">' +
      [7, 14, 30].map(function (d) {
        return '<option value="' + d + '"' + (S.days === d ? ' selected' : '') + '>近 ' + d + ' 天</option>';
      }).join('') + '</select>' +
      '<label class="ad-tacos">目标 ACOS <input class="input" data-act="ad.acos" value="' +
      Math.round(S.targetAcos * 100) + '" />%</label>' +
      '<button class="btn sm" data-act="ad.import.open">数据接入</button>' +
      '</div></div>';
  }

  function moduleBar() {
    const g = { A: '发现问题', B: '制定与执行', C: '监控与复盘' };
    return '<div class="ad-mods">' + ['A', 'B', 'C'].map(function (st) {
      return '<div class="ad-modgroup"><div class="ad-mg-t">' + g[st] + '</div>' +
        '<div class="ad-mg-items">' + MODULES.filter(function (x) { return x.stage === st; }).map(function (x) {
          return '<button class="ad-mod' + (S.mod === x.key ? ' on' : '') + '" data-act="ad.mod" data-k="' + x.key + '">' +
            '<i>' + x.icon + '</i><span>' + esc(x.name) + '</span></button>';
        }).join('') + '</div></div>';
    }).join('') + '</div>';
  }

  function body() {
    if (S.importOpen) return importPanel();
    switch (S.mod) {
      case 'store': return storeView();
      case 'asin': return asinView();
      case 'keyword': return keywordView();
      case 'bid': return bidView();
      case 'budget': return budgetView();
      case 'exec': return execView();
      case 'monitor': return monitorView();
      case 'review': return reviewView();
      default: return '';
    }
  }

  /* ---------------- 数据接入 ---------------- */
  function importPanel() {
    const r = S.importRes;
    return '<div class="ad-card"><div class="ad-card-h"><b>数据接入</b>' +
      '<span>上传亚马逊广告报表（Excel 另存为 CSV，或直接粘贴表格）</span>' +
      '<button class="ad-link" data-act="ad.import.close">返回</button></div>' +
      '<div class="ad-import">' +
      '<div class="ad-imp-sup">支持：广告活动报告 / 投放报告 / 搜索词报告 / 广告位报告 / 推广商品报告 / 业务报告<br>' +
      '表头支持中文、英文、日文（自动识别）</div>' +
      '<textarea class="input ad-imp-ta" id="adImpText" rows="6" ' +
      'placeholder="把 CSV 内容粘贴到这里，或点下面的按钮选择文件"></textarea>' +
      '<div class="ad-imp-ops">' +
      '<input type="file" id="adImpFile" accept=".csv,.txt,.tsv" style="display:none" />' +
      '<button class="btn sm" data-act="ad.import.file">选择文件</button>' +
      '<button class="btn primary sm" data-act="ad.import.run">开始导入</button>' +
      (r ? '<button class="btn sm ghost" data-act="ad.import.demo">用演示报表试跑</button>' : '') +
      '</div>' +
      (r ? importResult(r) : '') +
      batchesList() +
      '</div></div>';
  }

  function importResult(r) {
    if (!r.ok) {
      return '<div class="ad-res bad"><b>导入失败</b><p>' + esc(r.error || '') + '</p>' +
        (r.hint ? '<p class="ad-hint">' + esc(r.hint) + '</p>' : '') +
        (arr(r.errors).length ? '<ul>' + arr(r.errors).slice(0, 5).map(function (e) {
          return '<li>第 ' + e.line + ' 行：' + esc(e.error) + '</li>';
        }).join('') + '</ul>' : '') + '</div>';
    }
    return '<div class="ad-res ok"><b>' + esc(r.message) + '</b>' +
      '<p>识别为：' + esc((r.batch || {}).typeName || '') +
      '　日期范围：' + esc((arr((r.batch || {}).dateRange) || []).join(' ~ ')) + '</p>' +
      (r.caution ? '<p class="ad-hint">⚠ ' + esc(r.caution) + '</p>' : '') +
      (arr(r.errors).length ? '<p class="ad-hint">' + r.errors.length + ' 行有提示：' +
        esc(arr(r.errors).slice(0, 3).map(function (e) { return '第' + e.line + '行 ' + e.error; }).join('；')) + '</p>' : '') +
      '</div>';
  }

  function batchesList() {
    const bs = arr(S.batches);
    if (!bs.length) return '<div class="ad-empty-sm">还没有导入记录</div>';
    return '<div class="ad-batches"><div class="ad-bh">导入记录</div>' +
      bs.map(function (b) {
        return '<div class="ad-brow"><b>' + esc(b.fileName) + '</b>' +
          '<span>' + esc(b.typeName) + '</span>' +
          '<span>' + b.rows + ' 行（新增 ' + b.inserted + ' / 覆盖 ' + b.overwritten + '）</span>' +
          '<span>' + esc((arr(b.dateRange) || []).join(' ~ ')) + '</span>' +
          '<em>' + esc(String(b.at || '').slice(0, 16).replace('T', ' ')) + '</em></div>';
      }).join('') + '</div>';
  }

  /* ---------------- 01 全店诊断 ---------------- */
  function storeView() {
    if (S.loading) return '<div class="ad-card"><div class="ad-loading">正在计算指标…</div></div>';
    if (S.err) return emptyState(S.err);
    const d = S.data;
    if (!d) return emptyState('还没有广告数据');
    const st = d.store || {};
    const c = st.cur || {};
    return summaryCard(d) + kpiRow(c, st.compare) + warningsBox(d.warnings) +
      abnormalList(d) + '<div class="ad-card"><div class="ad-card-h"><b>全部对象</b>' +
      '<span>' + arr(d.items).length + ' 个</span></div>' + itemTable(d) + '</div>';
  }

  function summaryCard(d) {
    return '<div class="ad-card ad-sum"><div class="ad-sum-h"><b>AI 全店诊断</b>' +
      '<span>本期 ' + esc((arr(d.range.cur) || []).join(' ~ ')) + '　对比 ' +
      esc((arr(d.range.prev) || []).join(' ~ ')) + '</span></div>' +
      '<p class="ad-sum-t">' + esc(d.summary || '') + '</p></div>';
  }

  function kpiRow(c, cmp) {
    /* 第三项 invert=true 表示"越低越好" */
    const cells = [
      ['广告销售额', cur(c.sales), cmp && cmp.sales ? cmp.sales.changePct : null, false],
      ['广告花费', cur(c.spend), cmp && cmp.spend ? cmp.spend.changePct : null, true],
      ['ACOS', p(c.acos && c.acos.pct), cmp && cmp.acos ? cmp.acos.changePct : null, true],
      ['ROAS', m(c.roas && c.roas.value), cmp && cmp.roas ? cmp.roas.changePct : null, false],
      ['CPC', cur(c.cpc && c.cpc.value), cmp && cmp.cpc ? cmp.cpc.changePct : null, true],
      ['CTR', p(c.ctr && c.ctr.pct), cmp && cmp.ctr ? cmp.ctr.changePct : null, false],
      ['CVR', p(c.cvr && c.cvr.pct), cmp && cmp.cvr ? cmp.cvr.changePct : null, false],
      ['广告订单', m(c.orders), cmp && cmp.orders ? cmp.orders.changePct : null, false]
    ];
    return '<div class="ad-kpis">' + cells.map(function (x) {
      return '<div class="ad-kpi"><span>' + x[0] + '</span><b>' + x[1] + '</b>' + chg(x[2], x[3]) + '</div>';
    }).join('') + '</div>';
  }

  function warningsBox(ws) {
    const list = arr(ws);
    if (!list.length) return '';
    return '<div class="ad-card ad-warnbox"><b>⚠ 数据口径提醒</b>' +
      list.map(function (x) { return '<p>' + esc(x) + '</p>'; }).join('') + '</div>';
  }

  function abnormalList(d) {
    const items = arr(d.items).filter(function (x) { return arr(x.hits).length; });
    if (!items.length) {
      return '<div class="ad-card"><div class="ad-card-h"><b>异常与机会</b></div>' +
        '<div class="ad-empty-sm">本期没有触发诊断规则的对象</div></div>';
    }
    return '<div class="ad-card"><div class="ad-card-h"><b>异常与机会</b>' +
      '<span>按优先级排序，点击进入 ASIN 诊断</span></div>' +
      '<div class="ad-abn">' + items.slice(0, 8).map(function (x) {
        const top = arr(x.hits).filter(function (h) { return h.priority === 'P0' || h.priority === 'P1'; });
        const oppo = arr(x.hits).filter(function (h) { return h.priority === 'P2' || h.priority === 'P3'; });
        return '<div class="ad-abn-i' + (top.length ? '' : ' oppo') + '" data-act="ad.openAsin" data-k="' + esc(x.key) + '">' +
          '<div class="ad-abn-h">' + (arr(x.hits)[0] ? prioTag(arr(x.hits)[0].priority) : '') +
          '<b>' + esc(x.name || x.key) + '</b>' +
          '<em>花费 ' + cur(x.cur.spend) + ' · ACOS ' + p(x.cur.acos.pct) + '</em></div>' +
          arr(x.hits).slice(0, 3).map(function (h) {
            return '<div class="ad-abn-r"><i class="ad-rule">' + h.id + '</i>' + esc(h.detail) + '</div>';
          }).join('') +
          '</div>';
      }).join('') + '</div></div>';
  }

  function itemTable(d) {
    const items = arr(d.items);
    if (!items.length) return '<div class="ad-empty-sm">没有数据</div>';
    return '<div class="ad-table"><div class="ad-tr ad-th">' +
      '<span>对象</span><span>花费</span><span>销售</span><span>ACOS</span><span>CPC</span>' +
      '<span>CVR</span><span>规则命中</span><span></span></div>' +
      items.map(function (x) {
        return '<div class="ad-tr" data-act="ad.openAsin" data-k="' + esc(x.key) + '">' +
          '<span class="ad-name"><b>' + esc(x.name || x.key) + '</b><em>' + x.days + ' 天数据</em></span>' +
          '<span class="ad-num">' + cur(x.cur.spend) + '</span>' +
          '<span class="ad-num">' + cur(x.cur.sales) + '</span>' +
          '<span class="ad-num">' + p(x.cur.acos.pct) + '</span>' +
          '<span class="ad-num">' + cur(x.cur.cpc.value) + '</span>' +
          '<span class="ad-num">' + p(x.cur.cvr.pct) + '</span>' +
          '<span class="ad-rules">' + (arr(x.hits).length
            ? arr(x.hits).map(function (h) { return prioTag(h.priority); }).join('') : '—') + '</span>' +
          '<span></span></div>';
      }).join('') + '</div>';
  }

  /* ---------------- 02 ASIN 诊断 ---------------- */
  function asinView() {
    const d = S.data;
    if (!d) return emptyState('还没有广告数据');
    const items = arr(d.items);
    if (!items.length) return emptyState('没有可选对象');
    const cur0 = items.find(function (x) { return x.key === S.asinKey; }) || items[0];
    if (!S.asinKey) S.asinKey = cur0.key;
    const c = cur0.cur || {};
    const cmp = cur0.compare || {};
    return '<div class="ad-card"><div class="ad-card-h"><b>选择对象</b>' +
      '<select class="input ad-sel" data-act="ad.pickAsin">' + items.map(function (x) {
        return '<option value="' + esc(x.key) + '"' + (x.key === cur0.key ? ' selected' : '') + '>' +
          esc(x.name || x.key) + '</option>';
      }).join('') + '</select></div>' +
      '<div class="ad-attr">' +
      attrRow('广告销售额', cur(c.sales), cmp.sales && cmp.sales.changePct, false) +
      attrRow('广告花费', cur(c.spend), cmp.spend && cmp.spend.changePct, true) +
      attrRow('曝光量', m(c.impressions), cmp.impressions && cmp.impressions.changePct, false) +
      attrRow('点击量', m(c.clicks), cmp.clicks && cmp.clicks.changePct, false) +
      attrRow('CTR', p(c.ctr && c.ctr.pct), cmp.ctr && cmp.ctr.changePct, false) +
      attrRow('CPC', cur(c.cpc && c.cpc.value), cmp.cpc && cmp.cpc.changePct, true) +
      attrRow('CVR', p(c.cvr && c.cvr.pct), cmp.cvr && cmp.cvr.changePct, false) +
      attrRow('ACOS', p(c.acos && c.acos.pct), cmp.acos && cmp.acos.changePct, true) +
      '</div></div>' +
      diagSteps(cur0) + causeGuess(cur0) + recList(cur0);
  }

  function attrRow(k, v, ch, invert) {
    return '<div class="ad-attr-r"><span>' + esc(k) + '</span><b>' + v + '</b>' + chg(ch, invert) + '</div>';
  }

  /* 文档「Agent 的诊断逻辑」八个排查维度 */
  const DIMS = [
    { key: 'impressions', name: '曝光量', ask: '是否出现流量下降' },
    { key: 'ctr', name: 'CTR', ask: '商品吸引力是否下降' },
    { key: 'cpc', name: 'CPC', ask: '点击成本是否上涨' },
    { key: 'cvr', name: 'CVR', ask: '商品转化能力是否下降' },
    { key: 'price', name: '商品价格', ask: '是否失去价格优势' },
    { key: 'rival', name: '竞品', ask: '是否出现降价、促销、新品' },
    { key: 'status', name: '商品状态', ask: '评分、评论、库存是否异常' },
    { key: 'placement', name: '广告位置', ask: '流量来源是否发生变化' }
  ];

  function diagSteps(item) {
    const cmp = item.compare || {};
    /* 能靠报表判断的维度给结论；判断不了的明确标"需外部数据" */
    const judge = function (key) {
      if (key === 'impressions' || key === 'ctr' || key === 'cpc' || key === 'cvr') {
        const c = cmp[key];
        if (!c || c.changePct === null || c.changePct === undefined) return { s: 'unknown', t: '两期数据不全' };
        const v = c.changePct;
        if (key === 'cvr' || key === 'ctr') {
          return v <= -15 ? { s: 'bad', t: '明显下降 ' + v + '%' }
            : (v >= 15 ? { s: 'good', t: '提升 ' + v + '%' } : { s: 'ok', t: '基本持平' });
        }
        return v >= 15 ? { s: 'bad', t: '上涨 ' + v + '%' } : (v <= -15 ? { s: 'good', t: '下降 ' + Math.abs(v) + '%' } : { s: 'ok', t: '基本持平' });
      }
      return { s: 'ext', t: '需外部数据（价格/竞品/评分/库存）' };
    };
    return '<div class="ad-card"><div class="ad-card-h"><b>诊断拆解</b>' +
      '<span>八个排查维度，报表能判的直接给结论，判不了的如实标注</span></div>' +
      '<div class="ad-dims">' + DIMS.map(function (d) {
        const j = judge(d.key);
        return '<div class="ad-dim ' + j.s + '"><div class="ad-dim-h"><b>' + esc(d.name) + '</b>' +
          '<i>' + esc(j.t) + '</i></div><p>' + esc(d.ask) + '</p></div>';
      }).join('') + '</div></div>';
  }

  function causeGuess(item) {
    const hits = arr(item.hits);
    if (!hits.length) return '';
    const p0 = hits.filter(function (h) { return h.priority === 'P0'; });
    return '<div class="ad-card ad-cause"><div class="ad-card-h"><b>综合判断</b></div>' +
      '<p>' + esc(hits.map(function (h) { return h.name + '（' + h.detail + '）'; }).join('；')) + '</p>' +
      '<div class="ad-hint">这是基于报表数据的规则判断，不含推测。' +
      '竞品降价、评分变化、库存等外部因素需接入对应数据源后才能确认，未确认前不建议归因。</div></div>';
  }

  function recList(item) {
    const hits = arr(item.hits).filter(function (h) { return h.next; });
    return '<div class="ad-card"><div class="ad-card-h"><b>对应优化方向</b>' +
      '<span>按规则命中给出，可在「优化执行」里生成可执行任务</span></div>' +
      (hits.length ? '<div class="ad-recs">' + hits.map(function (h) {
        return '<div class="ad-rec">' + prioTag(h.priority) +
          '<b>' + esc(h.name) + '</b><p>' + esc(h.detail) + '</p>' +
          '<em>建议 Skill：' + esc(h.next) + '</em></div>';
      }).join('') + '</div>' : '<div class="ad-empty-sm">该对象本期没有触发优化规则</div>') + '</div>';
  }

  /* ---------------- 03 关键词诊断 ---------------- */
  function keywordView() {
    const d = S.data;
    if (!d) return emptyState('还没有广告数据');
    return '<div class="ad-card"><div class="ad-card-h"><b>关键词 / 搜索词诊断</b>' +
      '<span>数据来源：投放报告、搜索词报告</span>' +
      '<select class="input ad-sel" data-act="ad.kwDim">' +
      [['keyword', '按关键词'], ['searchTerm', '按搜索词']].map(function (x) {
        return '<option value="' + x[0] + '"' + (S.dim === x[0] ? ' selected' : '') + '>' + x[1] + '</option>';
      }).join('') + '</select></div>' +
      kwNotice(d) + kwTable(d) + '</div>';
  }

  function kwNotice(d) {
    if (S.dim !== 'searchTerm') return '';
    return '<div class="ad-warnbox in"><b>⚠ 粒度提醒</b>' +
      '<p>搜索词报告通常不含 ASIN 维度，无法把花费准确分配到具体产品。' +
      '这里只做搜索词层面的分类，不参与产品级汇总。</p></div>';
  }

  function kwTable(d) {
    const items = arr(d.items);
    if (!items.length) return '<div class="ad-empty-sm">本期没有关键词数据（需导入投放报告或搜索词报告）</div>';
    /* 分类：按 ACOS 与花费做确定性分档 */
    const cls = function (x) {
      const m0 = x.cur;
      if (m0.clicks < 10) return { k: 'low', label: '数据不足', tone: 'gray' };
      if (m0.orders === 0) return { k: 'waste', label: '未出单', tone: 'red' };
      const acos = m0.acos.value;
      if (acos === null) return { k: 'na', label: '无销售', tone: 'orange' };
      if (acos < S.targetAcos * 0.7) return { k: 'star', label: '高效词', tone: 'green' };
      if (acos > S.targetAcos * 1.5) return { k: 'high', label: '高 ACOS', tone: 'orange' };
      return { k: 'normal', label: '正常', tone: 'blue' };
    };
    const groups = {};
    items.forEach(function (x) {
      const c = cls(x);
      groups[c.k] = groups[c.k] || { label: c.label, tone: c.tone, rows: [] };
      groups[c.k].rows.push(Object.assign({}, x, { cls: c }));
    });
    return '<div class="ad-kwgroups">' + Object.keys(groups).map(function (k) {
      const g = groups[k];
      return '<div class="ad-kwg"><div class="ad-kwg-h"><i class="ad-tag ' + g.tone + '">' + g.label + '</i>' +
        '<b>' + g.rows.length + ' 个</b></div>' +
        '<div class="ad-table"><div class="ad-tr ad-th ad-tr-kw">' +
        '<span>关键词</span><span>点击</span><span>花费</span><span>订单</span><span>ACOS</span><span>建议</span></div>' +
        g.rows.slice(0, 10).map(function (x) {
          return '<div class="ad-tr ad-tr-kw"><span class="ad-name"><b>' + esc(x.name) + '</b></span>' +
            '<span class="ad-num">' + m(x.cur.clicks) + '</span>' +
            '<span class="ad-num">' + cur(x.cur.spend) + '</span>' +
            '<span class="ad-num">' + m(x.cur.orders) + '</span>' +
            '<span class="ad-num">' + p(x.cur.acos.pct) + '</span>' +
            '<span class="ad-kwadv">' + esc(kwAdvice(x)) + '</span></div>';
        }).join('') + '</div></div>';
    }).join('') + '</div>';
  }

  function kwAdvice(x) {
    const k = x.cls.k;
    const m0 = x.cur;
    if (k === 'waste') return '排查意图，考虑否定';
    if (k === 'star') return '加预算 / 提价扩量';
    if (k === 'high') return '降竞价或优化 Listing';
    if (k === 'low') return '继续观察';
    if (k === 'na') return '检查转化路径';
    return '维持';
  }

  /* ---------------- 04 竞价与位置 ---------------- */
  function bidView() {
    const f = S.bidForm;
    const r = S.bidRes;
    return '<div class="ad-card"><div class="ad-card-h"><b>目标竞价测算</b>' +
      '<span>按「目标CPA = 客单价 × 目标ACOS；目标CPC = 目标CPA × 转化率」反推</span></div>' +
      '<div class="ad-bid">' +
      bf('产品售价', 'price', f.price) +
      bf('广告转化率(%)', 'cvrPct', Math.round(f.cvr * 100)) +
      bf('目标 ACOS(%)', 'acosPct', Math.round(f.targetAcos * 100)) +
      bf('当前 CPC', 'currentCpc', f.currentCpc) +
      '<button class="btn primary sm" data-act="ad.calcBid">测算</button>' +
      '</div>' +
      (r ? bidResult(r) : '') +
      '</div>' +
      '<div class="ad-card"><div class="ad-card-h"><b>广告位置分析</b>' +
      '<span>需导入「广告位报告」才能对比各位置表现</span></div>' +
      '<div class="ad-empty-sm">导入广告位报告后，这里会展示：搜索结果顶部 / 其余搜索位置 / 商品页面 的' +
      '曝光、点击、ACOS 对比，以及各位置的溢价建议</div></div>';
  }

  function bf(label, key, val) {
    return '<div class="ad-bf"><label>' + esc(label) + '</label>' +
      '<input class="input" data-act="ad.bidf" data-k="' + key + '" value="' + (val === null ? '' : val) + '" /></div>';
  }

  function bidResult(r) {
    if (!r.ok) {
      return '<div class="ad-res bad"><b>无法测算</b><p>' + esc(r.error) + '</p>' +
        (arr(r.missing).length ? '<p class="ad-hint">缺：' + esc(arr(r.missing).join('、')) + '</p>' : '') + '</div>';
    }
    return '<div class="ad-res ok"><div class="ad-bidres">' +
      '<div><span>目标 CPA</span><b>¥' + r.targetCpa + '</b></div>' +
      '<div><span>理论目标 CPC</span><b class="hl">¥' + r.targetCpc + '</b></div>' +
      '<div><span>当前 CPC</span><b>¥' + r.currentCpc + '</b></div>' +
      '<div><span>差距</span><b class="' + (r.gap > 0 ? 'bad' : 'good') + '">' +
      (r.gap === null ? '—' : (r.gap > 0 ? '+' : '') + '¥' + r.gap + '（' + r.gapPct + '%）') + '</b></div>' +
      '</div>' +
      '<p>' + esc(r.suggestion || '') + '</p>' +
      '<div class="ad-hint">公式：' + esc(r.formula) + '。' +
      '实际调整还要看排名目标与库存，不能只按理论值一刀切。</div></div>';
  }

  /* ---------------- 05 预算与结构 ---------------- */
  function budgetView() {
    const d = S.data;
    if (!d) return emptyState('还没有广告数据');
    const items = arr(d.items);
    if (!items.length) return emptyState('没有广告活动数据');
    const campaigns = items.map(function (x) {
      return { id: x.key, name: x.name, budget: x.cur.spend, impressions: x.cur.impressions,
        clicks: x.cur.clicks, spend: x.cur.spend, sales: x.cur.sales, orders: x.cur.orders };
    });
    const total = campaigns.reduce(function (a, x) { return a + x.budget; }, 0);
    const re = calcRealloc(campaigns, total);
    return '<div class="ad-card"><div class="ad-card-h"><b>预算重分配建议</b>' +
      '<span>总预算 ¥' + total.toLocaleString() + ' 不变的前提下的分配方案</span></div>' +
      (re.ok ? reallocTable(re) : '<div class="ad-empty-sm">' + esc(re.error) + '</div>') + '</div>' +
      '<div class="ad-card"><div class="ad-card-h"><b>广告结构诊断</b>' +
      '<span>需导入 Bulk 文件或广告结构快照</span></div>' +
      '<div class="ad-empty-sm">接入后检查：自动广告是否承担拓词、优质词是否转精准、' +
      '广告组是否重复投放、否定词是否冲突、品牌词/核心词/长尾词是否合理分组</div></div>';
  }

  /* 前端做一份简化计算，避免多一次请求；口径与后端一致 */
  function calcRealloc(list, total) {
    if (!list.length) return { ok: false, error: '没有数据' };
    const scored = list.map(function (c) {
      const acos = c.spend > 0 && c.sales > 0 ? c.spend / c.sales : null;
      let score;
      if (c.orders === 0 && c.spend > 0) score = 0;
      else if (acos === null) score = 0.2;
      else if (acos < 0.2) score = 1.0;
      else if (acos < 0.3) score = 0.8;
      else if (acos < 0.4) score = 0.5;
      else if (acos < 0.6) score = 0.25;
      else score = 0.1;
      return Object.assign({}, c, { score: score, acos: acos });
    });
    const sumScore = scored.reduce(function (a, x) { return a + Math.max(0.05, x.score); }, 0);
    const rows = scored.map(function (c) {
      const share = Math.max(0.05, c.score) / sumScore;
      const suggest = Math.round(total * share);
      return {
        name: c.name, current: c.budget, suggest: suggest,
        delta: suggest - c.budget,
        deltaPct: c.budget ? Math.round((suggest - c.budget) / c.budget * 1000) / 10 : null,
        acos: c.acos === null ? null : Math.round(c.acos * 1000) / 10,
        reason: c.orders === 0 ? '零订单，建议压缩'
          : (c.score >= 0.8 ? '效率高，可加预算' : (c.score <= 0.25 ? '效率低，建议压缩' : '维持'))
      };
    });
    return { ok: true, total: total, rows: rows,
      sumSuggest: rows.reduce(function (a, x) { return a + x.suggest; }, 0) };
  }

  function reallocTable(re) {
    return '<div class="ad-table"><div class="ad-tr ad-th ad-tr-bg">' +
      '<span>广告活动</span><span>ACOS</span><span>当前预算</span><span>建议预算</span>' +
      '<span>变化</span><span>理由</span></div>' +
      re.rows.map(function (x) {
        return '<div class="ad-tr ad-tr-bg">' +
          '<span class="ad-name"><b>' + esc(x.name) + '</b></span>' +
          '<span class="ad-num">' + p(x.acos) + '</span>' +
          '<span class="ad-num">' + cur(x.current) + '</span>' +
          '<span class="ad-num">' + cur(x.suggest) + '</span>' +
          '<span class="ad-num">' + (x.delta === 0 ? '—' :
            '<i class="ad-chg ' + (x.delta > 0 ? 'up' : 'down') + '">' + (x.delta > 0 ? '+' : '') + cur(x.delta) + '</i>') + '</span>' +
          '<span class="ad-kwadv">' + esc(x.reason) + '</span></div>';
      }).join('') + '</div>' +
      '<div class="ad-hint">合计：当前 ' + cur(re.total) + ' → 建议 ' + cur(re.sumSuggest) +
      '（差额来自取整）。这是按效率分的机械分配，实际还要看库存、利润和目标排名。</div>';
  }

  /* ---------------- 06 优化执行 ---------------- */
  function execView() {
    const d = S.recs;
    if (!d) return '<div class="ad-card"><div class="ad-loading">正在读取优化建议…</div></div>';
    const counts = d.counts || {};
    const keys = ['全部'].concat(d.statuses || []);
    const rows = arr(d.rows);
    const selN = Object.keys(S.recSel).filter(function (k) { return S.recSel[k]; }).length;

    return '<div class="ad-card ad-exec-top"><div class="ad-card-h"><b>优化执行中心</b>' +
      '<span>所有诊断生成的建议汇总到这里，审核后确认执行</span>' +
      '<button class="btn primary sm" data-act="ad.rec.gen">从诊断生成建议</button></div>' +
      '<div class="ad-stat-row">' + keys.map(function (k) {
        return '<button class="ad-sbtn' + (S.recFilter === k ? ' on' : '') + '" data-act="ad.rec.filter" data-k="' + esc(k) + '">' +
          '<span>' + esc(k) + '</span><b>' + (counts[k] || 0) + '</b></button>';
      }).join('') + '</div></div>' +
      conflictPanel(d) +
      (rows.length ? recList(rows) : '<div class="ad-card"><div class="ad-empty-sm">' +
        '还没有优化建议。先去「全店诊断」跑一次，再点上面的「从诊断生成建议」。</div></div>') +
      (rows.length ? '<div class="ad-card ad-bulkbar"><span>共 ' + rows.length + ' 条' +
        (selN ? '，已选 <b>' + selN + '</b> 条' : '') + '</span>' +
        '<div class="ad-bulk-ops">' +
        '<button class="btn sm" data-act="ad.rec.dismiss" data-s="暂不处理"' + (selN ? '' : ' disabled') + '>暂不处理</button>' +
        '<button class="btn sm" data-act="ad.rec.dismiss" data-s="已忽略"' + (selN ? '' : ' disabled') + '>忽略</button>' +
        '<button class="btn primary sm" data-act="ad.rec.exec"' + (selN ? '' : ' disabled') + '>确认执行并建监控项目</button>' +
        '</div></div>' : '');
  }

  /* 冲突面板：文档要求执行前检查冲突，这里显式摆出来 */
  function conflictPanel(d) {
    const cf = arr(d.conflicts);
    if (!cf.length) {
      return '<div class="ad-card ad-noConflict">✓ 没有发现建议冲突，可以按顺序执行</div>';
    }
    return '<div class="ad-card ad-conflict"><div class="ad-card-h"><b>⚠ 建议冲突（' + cf.length + ' 处）</b>' +
      '<span>先按提示顺序执行，避免多个变量同时变导致无法归因</span></div>' +
      '<div class="ad-cflist">' + cf.map(function (c) {
        return '<div class="ad-cf ' + esc(c.level) + '">' +
          '<div class="ad-cf-h"><i class="ad-tag ' + (c.level === 'high' ? 'red' : 'orange') + '">' +
          (c.level === 'high' ? '高' : '中') + '</i><b>' + esc(c.message) + '</b></div>' +
          '<p>' + esc(c.advice) + '</p></div>';
      }).join('') + '</div></div>';
  }

  function recList(rows) {
    return '<div class="ad-card"><div class="ad-card-h"><b>优化建议</b><span>' + rows.length + ' 条</span>' +
      '<button class="ad-link" data-act="ad.rec.selall">全选/取消</button></div>' +
      '<div class="ad-reclist">' + rows.map(function (r) {
        const on = !!S.recSel[r.id];
        const st = (S.recTone || {})[r.status] || 'gray';
        const canExec = r.watchable;
        return '<div class="ad-recitem' + (on ? ' on' : '') + '">' +
          '<div class="ad-ri-head">' +
          '<input type="checkbox" data-act="ad.rec.sel" data-k="' + esc(r.id) + '"' + (on ? ' checked' : '') +
          (r.status === '已执行' ? ' disabled' : '') + ' />' +
          '<i class="ad-pri ' + String(r.priority || 'p3').toLowerCase() + '">' + esc(r.priority || 'P3') + '</i>' +
          '<b>' + esc(r.actionLabel || '') + '</b>' +
          '<em class="ad-ri-prod">' + esc(r.productName || r.asin) + '</em>' +
          '<i class="ad-tag ' + st + '">' + esc(r.status) + '</i>' +
          (canExec ? '' : '<i class="ad-tag gray">不建项目</i>') +
          '</div>' +
          '<div class="ad-ri-body">' +
          '<div class="ad-ri-row"><span>问题来源</span><b>' + esc(r.source) + '（' + esc(r.ruleId) + '）</b></div>' +
          '<div class="ad-ri-row"><span>发现问题</span><b>' + esc(r.problem) + '</b></div>' +
          (r.before || r.after
            ? '<div class="ad-ri-row"><span>参数变更</span><b class="ad-param">' +
              paramText(r.before) + ' <i>→</i> ' + (r.after ? paramText(r.after) : '不改参数') + '</b></div>'
            : '') +
          (r.goal ? '<div class="ad-ri-row"><span>优化目标</span><b>' + esc(r.goal) + '</b></div>' : '') +
          (r.risk ? '<div class="ad-ri-row"><span>风险控制</span><b>' + esc(r.risk) + '</b></div>' : '') +
          (r.rollback ? '<div class="ad-ri-row"><span>回退方案</span><b>' + esc(r.rollback) + '</b></div>' : '') +
          '<div class="ad-ri-row"><span>监控周期</span><b>' +
          arr(r.monitorDays).map(function (x) { return 'D+' + x; }).join(' / ') + '</b></div>' +
          (r.confidenceNote ? '<div class="ad-ri-note">置信度 ' + esc(r.confidence || '') + '：' +
            esc(r.confidenceNote) + '</div>' : '') +
          '</div></div>';
      }).join('') + '</div></div>';
  }

  function paramText(o) {
    if (!o) return '—';
    const parts = [];
    if (o.cpc !== undefined && o.cpc !== null) parts.push('CPC ¥' + o.cpc);
    if (o.acos !== undefined && o.acos !== null) parts.push('ACOS ' + o.acos + '%');
    if (o.ctr !== undefined && o.ctr !== null) parts.push('CTR ' + o.ctr + '%');
    if (o.cvr !== undefined && o.cvr !== null) parts.push('CVR ' + o.cvr + '%');
    if (o.impressions !== undefined && o.impressions !== null) parts.push('曝光 ' + o.impressions);
    return parts.length ? parts.join(' / ') : '—';
  }

  /* ---------------- 07 项目监控 ---------------- */
  function monitorView() {
    const ps = arr(S.projects);
    const cnt = {
      '监控中': ps.filter(function (x) { return x.status === '监控中'; }).length,
      '风险预警': ps.filter(function (x) { return x.status === '风险预警'; }).length,
      '待复盘': ps.filter(function (x) { return x.status === '待复盘'; }).length,
      '已复盘': ps.filter(function (x) { return x.status === '已完成'; }).length
    };
    const al = arr(S.alerts);
    const chk = S.chkResult;
    return (al.length ? '<div class="ad-card ad-alertbar"><div class="ad-card-h"><b>⚠ 风险预警（' +
      al.length + '）</b><span>来自自动检查</span>' +
      '<button class="ad-link" data-act="ad.monitor.recheck">重新检查</button></div>' +
      '<div class="ad-alertlist">' + al.map(function (a) {
        return '<div class="ad-alert" data-act="ad.proj.open" data-k="' + esc(a.projectId) + '">' +
          '<i class="ad-tag red">' + (a.kind === 'overdue' ? '逾期' : '风险') + '</i>' +
          '<b>' + esc(a.code) + '</b><p>' + esc(a.text) + '</p></div>';
      }).join('') + '</div></div>' : '') +
      (chk ? '<div class="ad-card ad-chkresult"><div class="ad-card-h"><b>上次检查结果</b>' +
        '<button class="ad-link" data-act="ad.chk.close">关闭</button></div>' +
        '<p>' + esc(chk.summary) + '</p>' +
        (chk.hint ? '<p class="ad-hint">' + esc(chk.hint) + '</p>' : '') + '</div>' : '') +
      '<div class="ad-card"><div class="ad-card-h"><b>优化项目监控</b>' +
      '<span>每次确认执行后自动创建，按 D+1 / D+3 / D+7 / D+14 检查</span>' +
      '<button class="btn sm" data-act="ad.monitor.recheck">立即检查全部</button></div>' +
      '<div class="ad-stat4">' + Object.keys(cnt).map(function (k) {
        return '<div class="ad-s4"><span>' + k + '</span><b>' + cnt[k] + '</b></div>';
      }).join('') + '</div>' +
      (ps.length ? projTable(ps) : '<div class="ad-empty-sm">还没有监控项目。' +
        '在「优化执行」里勾选建议 → 确认执行，就会自动创建。</div>') + '</div>' +
      '<div class="ad-card"><div class="ad-card-h"><b>监控时间轴</b>' +
      '<span>每个项目的检查节点</span></div>' +
      '<div class="ad-timeline">' + [
        ['D0', '执行调整', '保存调整前数据和原始参数'],
        ['D+1', '投放检查', '检查修改是否成功、投放是否异常'],
        ['D+3', '流量检查', '检查曝光、点击量、CPC 变化'],
        ['D+7', '效果评估', '检查订单、ACOS、CVR 及归因完整性'],
        ['D+14', '持续性复盘', '验证效果能否持续，生成最终复盘']
      ].map(function (x) {
        return '<div class="ad-tl"><i>' + x[0] + '</i><div><b>' + x[1] + '</b><span>' + x[2] + '</span></div></div>';
      }).join('') + '</div>' +
      '<div class="ad-hint" style="padding:0 12px 11px">' +
      'V2 阶段项目已能创建、快照已保存、节点已排期。' +
      '自动对比数据需要等下一份报表导入后匹配（V3 实现）。' +
      '没有新数据时系统不会虚构监控结果。</div></div>';
  }

  function projTable(ps) {
    return '<div class="ad-table"><div class="ad-tr ad-th ad-tr-pr">' +
      '<span>项目</span><span>编号</span><span>优化类型</span><span>最新检查</span>' +
      '<span>下一节点</span><span>状态</span><span></span></div>' +
      ps.map(function (x) {
        const next = arr(x.checkpoints).find(function (c) { return c.status === '待检查'; });
        const mon = x.monitor || {};
        /* 最新检查结果：让运营一眼看到"上次对比是什么结论" */
        const last = mon.status
          ? ({ ok: '正常', watch: '需观察', risk: '风险预警', waiting: '待数据' }[mon.status] || mon.status)
          : '未检查';
        const tone = { ok: 'green', watch: 'orange', risk: 'red', waiting: 'gray' }[mon.status] || 'gray';
        return '<div class="ad-tr ad-tr-pr" data-act="ad.proj.open" data-k="' + esc(x.id) + '">' +
          '<span class="ad-name"><b>' + esc(x.name) + '</b><em>' + esc(x.asin || '') + '</em></span>' +
          '<span class="ad-num">' + esc(x.code) + '</span>' +
          '<span>' + esc(x.type) + '</span>' +
          '<span><i class="ad-tag ' + tone + '">' + last + '</i></span>' +
          '<span>' + (next ? ('D+' + next.day + ' · ' + esc(next.dueAt)) : '—') + '</span>' +
          '<span><i class="ad-tag ' + (x.status === '监控中' ? 'blue' : (x.status === '风险预警' ? 'red' : 'orange')) + '">' +
          esc(x.status) + '</i></span>' +
          '<span></span></div>';
      }).join('') + '</div>' + projDetail();
  }

  function projDetail() {
    const id = S.projOpen;
    if (!id) return '';
    const x = arr(S.projects).find(function (y) { return y.id === id; });
    if (!x) return '';
    return '<div class="ad-mask" data-act="ad.proj.close"></div>' +
      '<div class="sp-drawer"><div class="sp-dr-h"><div><b>' + esc(x.name) + '</b>' +
      '<em>' + esc(x.code) + ' · ' + esc(x.asin || '') + '</em></div>' +
      '<button class="sp-dr-x" data-act="ad.proj.close">✕</button></div>' +
      '<div class="sp-dr-body">' +
      '<div class="sp-sec"><div class="sp-sec-t">项目信息</div>' +
      kv('优化类型', x.type) + kv('执行时间', String(x.executedAt || '').slice(0, 16).replace('T', ' ')) +
      kv('项目状态', x.status) + kv('负责人', x.owner || '未指派') + '</div>' +
      '<div class="sp-sec"><div class="sp-sec-t">优化任务（' + arr(x.tasks).length + '）</div>' +
      arr(x.tasks).map(function (t) {
        return '<div class="ad-task"><b>' + esc(t.name) + '</b>' +
          '<div class="ad-ri-row"><span>来源</span><b>' + esc(t.source) + '</b></div>' +
          (t.before || t.after ? '<div class="ad-ri-row"><span>参数</span><b class="ad-param">' +
            paramText(t.before) + ' → ' + (t.after ? paramText(t.after) : '不改') + '</b></div>' : '') +
          (t.goal ? '<div class="ad-ri-row"><span>目标</span><b>' + esc(t.goal) + '</b></div>' : '') +
          (t.risk ? '<div class="ad-ri-row"><span>风险</span><b>' + esc(t.risk) + '</b></div>' : '') +
          '</div>';
      }).join('') + '</div>' +
      '<div class="sp-sec"><div class="sp-sec-t">执行前快照（不会被新数据覆盖）</div>' +
      kv('CPC', x.baseline && x.baseline.metrics.cpc !== null ? '¥' + x.baseline.metrics.cpc : '未采集') +
      kv('ACOS', x.baseline && x.baseline.metrics.acos !== null ? x.baseline.metrics.acos * 100 + '%' : '未采集') +
      (x.baseline && arr(x.baseline.missing).length
        ? '<div class="ad-hint">未采集：' + esc(arr(x.baseline.missing).join('、')) +
          '（需接入对应数据源）</div>' : '') + '</div>' +
      monitorCompare(x) +
      '<div class="sp-sec"><div class="sp-sec-t">监控节点</div>' +
      '<div class="sp-timeline">' + arr(x.checkpoints).map(function (c) {
        return '<div class="sp-tl"><span class="sp-tl-dot"></span><div>' +
          '<em>D+' + c.day + ' · 应检查日 ' + esc(c.dueAt) + '</em>' +
          '<p>' + esc(c.status) + (c.result ? '：' + esc(c.result) : '') + '</p></div></div>';
      }).join('') + '</div></div>' +
      '<div class="sp-sec"><div class="sp-sec-t">操作记录</div>' +
      '<div class="sp-timeline">' + arr(x.logs).slice().reverse().map(function (l) {
        return '<div class="sp-tl"><span class="sp-tl-dot"></span><div>' +
          '<em>' + esc(String(l.at).slice(5, 16).replace('T', ' ')) + ' · ' + esc(l.actor) + '</em>' +
          '<p>' + esc(l.text) + '</p></div></div>';
      }).join('') + '</div></div>' +
      '</div></div>';
  }

  /* 执行前后对比：这是运营最想看的一块 */
  function monitorCompare(x) {
    const mon = x.monitor || {};
    if (!mon.status) {
      return '<div class="sp-sec"><div class="sp-sec-t">效果对比</div>' +
        '<div class="ad-empty-sm">还没有检查过。点顶部「立即检查全部」，或导入执行后的报表会自动检查。</div></div>';
    }
    if (mon.status === 'waiting') {
      return '<div class="sp-sec"><div class="sp-sec-t">效果对比</div>' +
        '<div class="ad-warn in"><b>⏳ 待上传数据</b>' +
        '<p>' + esc(mon.message || '') + '</p>' +
        (mon.hint ? '<p class="ad-hint">' + esc(mon.hint) + '</p>' : '') + '</div>' +
        (arr(mon.overdue).length ? '<div class="ad-hint">已逾期节点：' + esc(arr(mon.overdue).join('、')) + '</div>' : '') +
        '<div class="ad-hint">系统不会用执行前的数据充当执行后的效果。</div></div>';
    }
    const b = mon.before || {}, a = mon.after || {}, d = mon.delta || {};
    const row = function (label, bv, av, dv, invert) {
      const good = dv === null || dv === undefined ? null : (invert ? dv < 0 : dv > 0);
      return '<div class="ad-cmpr"><span>' + esc(label) + '</span>' +
        '<b>' + (bv === null || bv === undefined ? '—' : bv) + '</b>' +
        '<i>→</i>' +
        '<b>' + (av === null || av === undefined ? '—' : av) + '</b>' +
        '<em class="' + (good === null ? 'na' : (good ? 'good' : 'bad')) + '">' +
        (dv === null || dv === undefined ? '—' : (dv > 0 ? '+' : '') + dv + '%') + '</em></div>';
    };
    return '<div class="sp-sec"><div class="sp-sec-t">效果对比' +
      '<span class="sp-sec-sub">' + esc((arr(mon.dataRange) || []).join(' ~ ')) +
      '（执行后 ' + mon.daysAfter + ' 天）</span></div>' +
      '<div class="ad-cmphead"><span>指标</span><b>执行前</b><i></i><b>执行后</b><em>变化</em></div>' +
      row('CPC', b.cpc === null ? null : '¥' + b.cpc, a.cpc === null ? null : '¥' + a.cpc, d.cpc, true) +
      row('ACOS', b.acos === null ? null : Math.round(b.acos * 1000) / 10 + '%',
        a.acos === null ? null : Math.round(a.acos * 1000) / 10 + '%', d.acos, true) +
      row('日均订单', b.ordersPerDay === null ? null : b.ordersPerDay,
        a.ordersPerDay === null ? null : a.ordersPerDay, d.orders, false) +
      (arr(mon.findings).length ? '<div class="ad-findings">' + arr(mon.findings).map(function (f) {
        return '<div class="ad-fd ' + esc(f.level) + '">' +
          '<i>' + ({ risk: '⚠', good: '✓', watch: '○', info: '·' }[f.level] || '·') + '</i>' +
          esc(f.text) + '</div>';
      }).join('') + '</div>' : '') +
      (mon.sampleWarning ? '<div class="ad-hint">⚠ ' + esc(mon.sampleWarning) + '</div>' : '') +
      '<div class="ad-hint">检查时间：' + esc(String(mon.checkedAt || '').slice(0, 16).replace('T', ' ')) +
      '，阈值：订单降 ' + Math.abs((mon.threshold || {}).orderDropPct || 10) + '% 触发预警</div></div>';
  }

  function kv(k, v) {
    return '<div class="sp-kv"><span>' + esc(k) + '</span><b>' + esc(v) + '</b></div>';
  }

  /* ---------------- 08 效果复盘 ---------------- */
  function reviewView() {
    const d = S.reviews;
    if (!d) return '<div class="ad-card"><div class="ad-loading">正在读取复盘记录…</div></div>';
    const counts = d.counts || {};
    const pend = arr(d.pending);

    return '<div class="ad-card"><div class="ad-card-h"><b>效果复盘</b>' +
      '<span>记录决策过程，不只记录最终数据</span>' +
      '<button class="btn sm" data-act="ad.rev.kb">知识库（' + (d.knowledgeCount || 0) + '）</button></div>' +
      (pend.length ? '<div class="ad-pendbox"><b>待复盘 ' + pend.length + ' 个</b>' +
        pend.map(function (x) {
          return '<div class="ad-pend" data-act="ad.rev.new" data-k="' + esc(x.id) + '">' +
            '<span>' + esc(x.code) + '</span><b>' + esc(x.name) + '</b>' +
            '<button class="sa-mini">开始复盘</button></div>';
        }).join('') + '</div>' : '') +
      (arr(d.rows).length ? revTable(d) : '<div class="ad-empty-sm">还没有复盘记录。' +
        '项目完成 D+14 检查后会自动出现在「待复盘」，也可以对已检查的项目直接复盘。</div>') +
      '</div>' + (S.revDraft ? revEditor() : '') + (S.kbOpen ? kbPanel() : '');
  }

  function revTable(d) {
    const tone = { effective: 'green', underperformed: 'orange', insufficient: 'gray', reverted: 'red' };
    return '<div class="ad-table"><div class="ad-tr ad-th ad-tr-rv">' +
      '<span>项目</span><span>结论</span><span>执行后数据</span><span>状态</span>' +
      '<span>复盘时间</span><span></span></div>' +
      arr(d.rows).map(function (r) {
        return '<div class="ad-tr ad-tr-rv" data-act="ad.rev.open" data-k="' + esc(r.id) + '">' +
          '<span class="ad-name"><b>' + esc(r.name) + '</b><em>' + esc(r.code) + '</em></span>' +
          '<span><i class="ad-tag ' + (tone[r.verdict] || 'gray') + '">' + esc(r.verdictLabel) + '</i></span>' +
          '<span class="ad-num">' + (r.outcome ? ('CPC ' + (r.outcome.cpc || '—') + '%') : '—') + '</span>' +
          '<span>' + (r.confirmed
            ? '<i class="ad-tag green">已纳入知识库</i>'
            : '<i class="ad-tag gray">未纳入</i>') + '</span>' +
          '<span class="ad-num">' + esc(String(r.updatedAt || '').slice(0, 10)) + '</span>' +
          '<span></span></div>';
      }).join('') + '</div>';
  }

  /* 复盘编辑器：十项模板，自动填的给"自动"标记，需要人写的给提示 */
  function revEditor() {
    const d = S.revDraft;
    if (!d.ok) {
      return '<div class="ad-card"><div class="ad-res bad"><b>无法生成复盘</b>' +
        '<p>' + esc(d.error) + '</p>' + (d.hint ? '<p class="ad-hint">' + esc(d.hint) + '</p>' : '') +
        '<button class="btn sm" data-act="ad.rev.close">关闭</button></div></div>';
    }
    const r = d.report;
    const f = S.revFields || {};
    const fld = function (key) {
      const item = r[key];
      const v = f[key] !== undefined ? f[key] : (item.auto || '');
      return '<div class="ad-rvfield"><label>' + esc(item.label) +
        (item.needInput ? '<i class="ad-req">需填写</i>' : '<i class="ad-auto">自动</i>') + '</label>' +
        (item.hint ? '<div class="ad-rvhint">' + esc(item.hint) + '</div>' : '') +
        '<textarea class="input" data-act="ad.rev.field" data-k="' + key + '" rows="' +
        (key === 'effect' || key === 'execution' ? 2 : 2) + '">' + esc(v) + '</textarea></div>';
    };
    return '<div class="ad-card ad-rvcard"><div class="ad-card-h"><b>复盘：' + esc(d.project.name) + '</b>' +
      '<span>' + esc(d.project.code) + '</span>' +
      '<button class="ad-link" data-act="ad.rev.close">收起</button></div>' +
      '<div class="ad-rvtop">' +
      '<div class="ad-rvv"><span>系统建议结论</span><b class="ad-tag ' +
      ({ effective: 'green', underperformed: 'orange', insufficient: 'gray', reverted: 'red' }[d.verdict.key]) + '">' +
      esc(d.verdict.label) + '</b><em>' + esc(d.verdict.reason) + '</em></div>' +
      '<div class="ad-rvv"><span>数据窗口</span><b>' + esc((arr(d.report.effect.dataRange) || []).join(' ~ ')) +
      '</b><em>执行后 ' + d.report.effect.daysAfter + ' 天</em></div>' +
      '</div>' +
      '<div class="ad-rvgrid">' + Object.keys(r).map(fld).join('') + '</div>' +
      '<div class="ad-rvfoot">' +
      '<label>最终结论（可改系统建议）<select class="input" data-act="ad.rev.verdict">' +
      Object.keys(S.revVerdicts || {}).map(function (k) {
        const v = S.revVerdicts[k];
        return '<option value="' + k + '"' + ((S.revVerdict || d.verdict.key) === k ? ' selected' : '') + '>' +
          esc(v.label) + '</option>';
      }).join('') + '</select></label>' +
      '<div class="ad-rvops">' +
      '<button class="btn sm" data-act="ad.rev.close">取消</button>' +
      '<button class="btn primary sm" data-act="ad.rev.save">保存复盘</button>' +
      '</div></div>' +
      '<div class="ad-hint" style="padding:0 12px 12px">' +
      '保存后还要点「纳入知识库」，填写可复用经验才能进知识库 —— 没有经验的复盘检索不到也没用。</div>' +
      '</div>';
  }

  /* 知识库面板：检索 + 案例列表 */
  function kbPanel() {
    const kb = S.kb || { items: [] };
    const q = S.kbQuery || {};
    return '<div class="ad-card ad-kbcard"><div class="ad-card-h"><b>广告知识库</b>' +
      '<span>' + (kb.count || 0) + ' 个案例</span>' +
      '<button class="ad-link" data-act="ad.kb.close">收起</button></div>' +
      '<div class="ad-kbsearch">' +
      '<select class="input ad-sel" data-act="ad.kb.rule">' +
      [['', '全部问题类型'], ['AD001', 'AD001 销售下降'], ['AD002', 'AD002 花费涨销售跌'],
        ['AD003', 'AD003 ACOS 超标'], ['AD004', 'AD004 CPC 上涨'],
        ['AD005', 'AD005 CVR 下降'], ['AD006', 'AD006 CTR 下降'],
        ['AD007', 'AD007 曝光下降']].map(function (x) {
        return '<option value="' + x[0] + '"' + (q.ruleId === x[0] ? ' selected' : '') + '>' + x[1] + '</option>';
      }).join('') + '</select>' +
      '<button class="btn primary sm" data-act="ad.kb.search">检索相似案例</button>' +
      (S.kbResult ? '<span class="ad-kbhint">' + esc(S.kbResult.message) + '</span>' : '') +
      '</div>' +
      (arr(kb.items).length ? '<div class="ad-kblist">' + arr(kb.items).map(function (k) {
        return '<div class="ad-kbitem"><div class="ad-kb-h">' +
          '<i class="ad-tag ' + ({ effective: 'green', underperformed: 'orange', insufficient: 'gray', reverted: 'red' }[k.verdict] || 'gray') + '">' +
          esc(k.verdictLabel) + '</i><b>' + esc(k.title) + '</b>' +
          '<em>' + esc(String(k.at || '').slice(0, 10)) + '</em></div>' +
          '<p class="ad-kb-exp"><span>经验</span>' + esc(k.experience) + '</p>' +
          (k.caution ? '<p class="ad-kb-cau"><span>注意</span>' + esc(k.caution) + '</p>' : '') +
          (k.scope ? '<p class="ad-kb-scope">适用：' + esc(k.scope) + '</p>' : '') +
          '</div>';
      }).join('') + '</div>'
        : '<div class="ad-empty-sm">知识库还是空的。完成复盘并点「纳入知识库」后会出现在这里。</div>') +
      '</div>';
  }

  /* ---------------- 空状态 ---------------- */  /* ---------------- 空状态 ---------------- */
  function emptyState(msg) {
    return '<div class="ad-card"><div class="ad-empty">' +
      '<div class="ad-empty-t">' + esc(msg) + '</div>' +
      '<p>广告优化师需要先有广告数据才能诊断。支持三种来源：</p>' +
      '<ul><li>上传亚马逊广告报表（CSV / Excel）</li>' +
      '<li>接入 Amazon Ads API（需广告账号授权）</li>' +
      '<li>调取其它模块已保存的数据</li></ul>' +
      '<button class="btn primary" data-act="ad.import.open">去接入数据 ›</button>' +
      '</div></div>';
  }

  /* ---------------- 交互 ---------------- */
  L['ad.mod'] = function (ds) {
    S.mod = ds.k;
    App.render();
    if (['store', 'asin', 'keyword', 'budget'].indexOf(S.mod) >= 0) loadData();
    if (S.mod === 'exec') loadRecs();
    if (S.mod === 'monitor') { S.alerts = S.alerts || []; loadProjects(); loadAlerts(); }
  };
  L['ad.days'] = function (ds) { S.days = Number(ds.el.value); App.render(); loadData(); };
  L['ad.acos'] = function (ds) {
    const v = Number(ds.el.value);
    if (isFinite(v) && v > 0) { S.targetAcos = v / 100; loadData(); }
  };
  L['ad.openAsin'] = function (ds) {
    S.mod = 'asin'; S.asinKey = ds.k; App.render();
  };
  L['ad.pickAsin'] = function (ds) { S.asinKey = ds.el.value; App.render(); };
  L['ad.kwDim'] = function (ds) { S.dim = ds.el.value; App.render(); loadData(); };

  /* ---- 优化执行 ---- */
  L['ad.rec.gen'] = async function () {
    const d = S.data;
    if (!d || !arr(d.items).length) return App.toast('先去「全店诊断」跑一次诊断', 'error');
    App.toast('正在从诊断生成建议…');
    const r = await App.call('ad.rec.generate', { items: d.items, targetAcos: S.targetAcos });
    if (!r || !r.ok) return App.toast((r && r.error) || '生成失败', 'error');
    App.toast(r.message);
    await loadRecs();
  };
  L['ad.rec.filter'] = function (ds) { S.recFilter = ds.k; loadRecs(); };
  L['ad.rec.sel'] = function (ds) { S.recSel[ds.k] = !S.recSel[ds.k]; App.render(); };
  L['ad.rec.selall'] = function () {
    const rows = arr(S.recs && S.recs.rows).filter(function (x) { return x.status !== '已执行'; });
    const allOn = rows.length && rows.every(function (x) { return S.recSel[x.id]; });
    rows.forEach(function (x) { S.recSel[x.id] = !allOn; });
    App.render();
  };
  L['ad.rec.dismiss'] = async function (ds) {
    const ids = Object.keys(S.recSel).filter(function (k) { return S.recSel[k]; });
    if (!ids.length) return App.toast('请先勾选', 'error');
    const r = await App.call('ad.rec.dismiss', { ids: ids, status: ds.s });
    if (!r || !r.ok) return App.toast((r && r.error) || '操作失败', 'error');
    App.toast('已标记 ' + r.count + ' 条为「' + ds.s + '」');
    S.recSel = {};
    await loadRecs();
  };
  L['ad.rec.exec'] = async function (ds) {
    const ids = Object.keys(S.recSel).filter(function (k) { return S.recSel[k]; });
    if (!ids.length) return App.toast('请先勾选要执行的建议', 'error');
    const r = await App.call('ad.rec.execute', { ids: ids, ignoreConflicts: ds && ds.ignore });
    if (!r || !r.ok) {
      /* 有高危冲突时，给出"仍然执行"的选择 */
      App.toast((r && r.error) || '执行失败', 'error');
      if (r && arr(r.conflicts).length) {
        App.modal({
          title: '存在高危冲突',
          body: '<div class="notice">' + esc(r.error) + '</div>' +
            arr(r.conflicts).map(function (c) { return '<p>' + esc(c.message) + '<br><span class="hint">' + esc(c.advice) + '</span></p>'; }).join('') +
            '<div class="hint">' + esc(r.hint || '') + '</div>',
          footer: '<button class="btn" data-act="modal-close">取消</button>' +
            '<button class="btn primary" data-act="ad.rec.exec" data-ignore="1">仍然执行</button>'
        });
      }
      return;
    }
    App.toast(r.message);
    if (arr(r.projects).length) App.toast('已创建项目：' + r.projects.map(function (x) { return x.code; }).join('、'));
    S.recSel = {};
    await loadRecs();
    await loadProjects();
  };

  /* ---- 复盘 ---- */
  L['ad.rev.new'] = function (ds) { openDraft(ds.k); };
  L['ad.rev.open'] = function (ds) {
    const r = arr(S.reviews && S.reviews.rows).find(function (x) { return x.id === ds.k; });
    if (!r) return;
    /* 已有复盘：直接打开对应项目的草稿（带原内容） */
    openDraft(r.projectId, r);
  };
  L['ad.rev.close'] = function () { S.revDraft = null; S.revFields = null; App.render(); };
  L['ad.rev.field'] = function (ds) {
    S.revFields = S.revFields || {};
    S.revFields[ds.k] = ds.el.value;
  };
  L['ad.rev.verdict'] = function (ds) { S.revVerdict = ds.el.value; };
  L['ad.rev.save'] = async function () {
    const d = S.revDraft;
    if (!d || !d.ok) return;
    const r = await App.call('ad.review.save', {
      projectId: d.project.id,
      verdict: S.revVerdict || d.verdict.key,
      fields: S.revFields || {},
      ruleIds: arr(d.findings).length ? [] : [],
      site: d.project.site,
      outcome: d.evidence && d.evidence.delta ? d.evidence.delta : null
    });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.toast(r.message);
    S.revDraft = null; S.revFields = null; S.revVerdict = null;
    await loadReviews();
  };
  /* 顶部按钮用 ad.rev.kb，与 ad.kb 等价（两处入口，避免出现"点了没反应"） */
  L['ad.rev.kb'] = function () {
    S.kbOpen = !S.kbOpen;
    App.render();
    if (S.kbOpen && !S.kb) loadKb();
  };
  L['ad.kb'] = function () {
    S.kbOpen = !S.kbOpen;
    App.render();
    if (S.kbOpen && !S.kb) loadKb();
  };
  L['ad.kb.close'] = function () { S.kbOpen = false; App.render(); };
  L['ad.kb.rule'] = function (ds) { S.kbQuery = Object.assign({}, S.kbQuery || {}, { ruleId: ds.el.value }); };
  L['ad.kb.search'] = async function () {
    const q = S.kbQuery || {};
    const r = await App.call('ad.kb.search', { ruleId: q.ruleId || '' });
    if (!r || !r.ok) return App.toast((r && r.error) || '检索失败', 'error');
    S.kbResult = r;
    if (arr(r.hits).length) S.kb = { ok: true, items: arr(r.hits), count: r.hits.length };
    App.toast(r.message);
    App.render();
  };

  async function openDraft(projectId, exist) {
    const r = await App.call('ad.review.draft', { id: projectId });
    S.revDraft = r;
    /* 已有复盘时用原内容覆盖自动内容 */
    S.revFields = exist ? Object.assign({}, exist.fields || {}) : null;
    S.revVerdict = exist ? exist.verdict : (r && r.ok ? r.verdict.key : null);
    if (r && r.ok && !S.revVerdicts) {
      const l = await App.call('ad.review.list', {});
      if (l && l.ok) S.revVerdicts = l.verdicts;
    }
    App.render();
    if (r && !r.ok) App.toast(r.error, 'error');
  }
  async function loadReviews() {
    try {
      const r = await App.call('ad.review.list', {});
      if (r && r.ok) { S.reviews = r; S.revVerdicts = r.verdicts; }
    } catch (e) { /* 保持 */ }
    App.render();
  }
  async function loadKb() {
    try {
      const r = await App.call('ad.kb.list', {});
      if (r && r.ok) S.kb = { ok: true, items: r.items, count: r.count };
    } catch (e) { /* 保持 */ }
    App.render();
  }

  L['ad.monitor.recheck'] = async function () {
    App.toast('正在检查所有运行中的项目…');
    const r = await App.call('ad.monitor.all', {});
    if (!r || !r.ok) return App.toast((r && r.error) || '检查失败', 'error');
    S.chkResult = r;
    App.toast(r.summary);
    if (r.hint) App.toast(r.hint);
    await loadProjects();
    await loadAlerts();
  };
  L['ad.chk.close'] = function () { S.chkResult = null; App.render(); };

  L['ad.proj.open'] = function (ds) { S.projOpen = ds.k; App.render(); };
  L['ad.proj.close'] = function () { S.projOpen = ''; App.render(); };

  async function loadRecs() {
    try {
      const r = await App.call('ad.rec.list', { status: S.recFilter });
      if (r && r.ok) S.recs = r;
    } catch (e) { /* 保持 */ }
    App.render();
  }
  async function loadAlerts() {
    try {
      const r = await App.call('ad.monitor.alerts', {});
      if (r && r.ok) S.alerts = r.alerts;
    } catch (e) { /* 保持 */ }
    App.render();
  }
  async function loadProjects() {
    try {
      const r = await App.call('ad.projects', {});
      if (r && r.ok) S.projects = r.projects;
    } catch (e) { /* 保持 */ }
    App.render();
  }

  L['ad.import.open'] = function () { S.importOpen = true; App.render(); loadBatches(); };
  L['ad.import.close'] = function () { S.importOpen = false; S.importRes = null; App.render(); };
  L['ad.import.file'] = function () {
    const el = document.getElementById('adImpFile');
    if (el) el.click();
  };
  L['ad.import.run'] = async function () {
    const ta = document.getElementById('adImpText');
    const text = ta ? ta.value : '';
    if (!text.trim()) return App.toast('请先粘贴报表内容或选择文件', 'error');
    const r = await App.call('ad.import', { text: text, fileName: '粘贴导入' });
    S.importRes = r;
    App.toast(r && r.ok ? r.message : ((r && r.error) || '导入失败'), r && r.ok ? 'ok' : 'error');
    App.render();
    loadBatches();
  };
  L['ad.import.demo'] = async function () {
    const r = await App.call('ad.import', { text: buildDemoCsv(), fileName: '演示报表.csv' });
    S.importRes = r;
    App.toast(r && r.ok ? r.message : '导入失败', r && r.ok ? 'ok' : 'error');
    App.render();
    loadBatches();
  };

  /* 演示报表：只在用户主动点"用演示报表试跑"时生成，且导入结果会标"演示报表"文件名 */
  function buildDemoCsv() {
    const lines = ['日期,广告活动ID,广告活动名称,曝光量,点击量,花费,广告销售额,广告订单'];
    const push = function (d, cid, name, imp, clk, sp, sa, od) {
      lines.push([d, cid, name, imp, clk, sp, sa, od].join(','));
    };
    /* 上期：健康 */
    for (let d = 29; d <= 30; d++) push('2026-11-' + d, 'C1', '麦克风-精准', 5000, 120, 12000, 50000, 12);
    for (let d = 1; d <= 5; d++) push('2026-12-0' + d, 'C1', '麦克风-精准', 5000, 120, 12000, 50000, 12);
    for (let d = 29; d <= 30; d++) push('2026-11-' + d, 'C2', '支架-自动', 8000, 100, 6000, 12000, 3);
    for (let d = 1; d <= 5; d++) push('2026-12-0' + d, 'C2', '支架-自动', 8000, 100, 6000, 12000, 3);
    /* 本期：C1 恶化，C2 改善 */
    for (let d = 6; d <= 12; d++) {
      const dd = d < 10 ? '0' + d : '' + d;
      push('2026-12-' + dd, 'C1', '麦克风-精准', 4500, 110, 13200, 26400, 6);
      push('2026-12-' + dd, 'C2', '支架-自动', 8000, 100, 6000, 18000, 4);
    }
    return lines.join('\n');
  }
  L['ad.bidf'] = function (ds) {
    const k = ds.k;
    const v = Number(ds.el.value);
    if (!isFinite(v)) return;
    if (k === 'cvrPct') S.bidForm.cvr = v / 100;
    else if (k === 'acosPct') S.bidForm.targetAcos = v / 100;
    else S.bidForm[k] = v;
  };
  L['ad.calcBid'] = async function () {
    const f = S.bidForm;
    const r = await App.call('ad.targetBid', {
      price: f.price, cvr: f.cvr, targetAcos: f.targetAcos, currentCpc: f.currentCpc
    });
    S.bidRes = r;
    App.render();
  };

  /* ---------------- 加载 ---------------- */
  async function loadData() {
    if (S.loading) return;
    S.loading = true; S.err = null;
    App.render();
    try {
      const r = await App.call('ad.diagnose', {
        dim: S.mod === 'keyword' ? S.dim : (S.mod === 'asin' ? 'asin' : 'campaign'),
        days: S.days, targetAcos: S.targetAcos
      });
      console.log('[adsPro] diagnose 返回', r && r.ok, r && (r.error || ''));
      if (r && r.ok) { S.data = r; S.err = null; }
      else { S.data = null; S.err = (r && r.error) || '读取失败'; }
    } catch (e) {
      console.log('[adsPro] diagnose 异常', e && e.message);
      S.data = null; S.err = (e && e.message) || '请求失败';
    }
    S.loading = false;
    App.render();
  }
  async function loadBatches() {
    try {
      const r = await App.call('ad.batches', {});
      if (r && r.ok) S.batches = r.batches;
    } catch (e) { /* 保持 */ }
    App.render();
  }

  /* 文件选择后自动读取内容填入文本框 */
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('change', function (e) {
      const t = e.target;
      if (!t || t.id !== 'adImpFile' || !t.files || !t.files[0]) return;
      const f = t.files[0];
      const reader = new FileReader();
      reader.onload = function () {
        const ta = document.getElementById('adImpText');
        if (ta) { ta.value = String(reader.result || ''); App.toast('已读取 ' + f.name + '，点「开始导入」'); }
      };
      reader.onerror = function () { App.toast('文件读取失败', 'error'); };
      reader.readAsText(f, 'utf-8');
    });
  }

  Views.bind = Views.bind || {};
  /* 只在首次进入时加载。
     坑：App.render() 会触发 bind，如果 bind 里无条件 loadData()，
     就会形成 render → bind → loadData → render 的循环，
     表现为页面永远停在"正在计算指标…"（接口其实每次都成功了）。
     用 loaded 标记打断循环。 */
  let loaded = false;
  Views.bind.adsPro = function () {
    /* 支持 #adsPro?mod=exec 直达某个模块（便于分享与验收） */
    const m = String(location.hash || '').match(/[?&]mod=(\w+)/);
    if (m && MODULES.some(function (x) { return x.key === m[1]; })) S.mod = m[1];
    if (/[?&]kb=1/.test(String(location.hash || ''))) S.kbOpen = true;
    if (loaded) return;
    loaded = true;
    if (['store', 'asin', 'keyword', 'budget'].indexOf(S.mod) >= 0) loadData();
    if (S.mod === 'exec') loadRecs();
    if (S.mod === 'monitor') { loadProjects(); loadAlerts(); }
    if (S.mod === 'review') { loadReviews(); if (S.kbOpen) loadKb(); }
  };
  w.AdsPro = { S: S, loadData: loadData };
})(window);
