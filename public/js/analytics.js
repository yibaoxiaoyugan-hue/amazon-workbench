/* 广告优化助手 + 选品与市场调研（项目化） */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  Views.actions.analytics = Views.actions.analytics || {};
  Views.actions.research = Views.actions.research || {};
  const A = Views.actions.analytics, R = Views.actions.research;
  const S = { an: null, anLoading: false, proj: null, projLoading: false, tab: 'health', open: null };

  function esc(x) { return App.esc(x); }
  function dt(x) { return App.date(x); }
  function has(v) { return v !== null && v !== undefined && v !== ''; }

  /* ================= 广告优化助手（旧版，已由广告优化师替代） =================
   * 这个看板已被「广告优化师」（adsPro）取代，入口也改指向那边。
   * 这里保留一个跳转说明，避免从旧链接进来看到一片空白；
   * 旧实现改名为 Views.analyticsOld 保留，不删（可能有外部引用）。
   */
  Views.analytics = function () {
    return '<div class="page-head"><div><h1 class="page-title">广告优化师</h1>' +
      '<p class="page-desc">已升级为完整的诊断 → 优化 → 监控 → 复盘工作台</p></div></div>' +
      '<div class="card"><div class="empty" style="padding:40px 20px">' +
      '<div style="font-size:13px;color:#3B3470;margin-bottom:6px">这个入口已升级</div>' +
      '<div style="font-size:11.5px;color:#8B85A8;margin-bottom:14px;line-height:1.8">' +
      '新的广告优化师包含：全店诊断、ASIN 诊断、关键词诊断、竞价与位置、预算与结构、优化执行、项目监控、效果复盘</div>' +
      '<button class="btn primary" data-act="an.gonew">打开广告优化师 ›</button>' +
      '</div></div>';
  };
  Views.actions = Views.actions || {};
  Views.actions.analytics = Views.actions.analytics || {};
  Views.actions.analytics['an.gonew'] = function () {
    if (App.navigateView) App.navigateView('adsPro');
  };
  /* 旧看板的动作（刷新/周报/切页签/跑任务）仍可能从旧 HTML 或缓存触发。
     统一导到新页面，避免"点了没反应"。不保留旧看板的取数逻辑。 */
  ['an.refresh', 'an.report', 'an.tab', 'an.runTask'].forEach(function (act) {
    Views.actions.analytics[act] = function () {
      App.toast('这个功能已迁移到「广告优化师」');
      if (App.navigateView) App.navigateView('adsPro');
    };
  });

  Views.analyticsOld = function () {
    const x = S.an;
    if (!x) {
      return '<div class="page-head"><div><h1 class="page-title">广告优化助手</h1><p class="page-desc">跨业务模块的经营分析、诊断与复盘</p></div></div>' +
        (w.AgentBrief ? w.AgentBrief.head('analytics') : '') +
        '<div class="card"><div class="empty">正在汇总真实数据…<div class="hint">不消耗积分，只读取已落库记录</div></div></div>';
    }
    const f = x.funnel;
    const tabs = [['health', '模块健康度'], ['trend', '经营趋势'], ['activity', '采集与成本'], ['report', '报告生成']];
    return '<div class="page-head"><div><h1 class="page-title">广告优化助手</h1>' +
      '<p class="page-desc">跨模块经营诊断与数据复盘。仅汇总已落存的真实记录，缺失来源的指标保持「未接入」。</p></div>' +
      '<div class="home-head-actions"><button class="btn sm" data-act="an.refresh">↻ 重新分析</button>' +
      '<button class="btn primary sm" data-act="an.report" data-key="weekly">生成运营周报</button></div></div>' +
      (w.AgentBrief ? w.AgentBrief.head('analytics') : '') +
      '<div class="daily-tabs">' + tabs.map(function (t) {
        return '<button class="daily-tab ' + (S.tab === t[0] ? 'active' : '') + '" data-act="an.tab" data-v="' + t[0] + '">' + t[1] + '</button>';
      }).join('') + '</div>' +
      (S.tab === 'health' ? anHealth(x) : S.tab === 'trend' ? anTrend(x) : S.tab === 'activity' ? anActivity(x) : anReport(x)) +
      '<div class="home-foot-note">' + esc(x.note) + '</div>';
  };
  Views.bind.analytics = function () {
    if (w.AgentBrief) w.AgentBrief.ensure('analytics');
    if (S.an || S.anLoading) return;
    S.anLoading = true;
    App.call('ops.analytics', {}).then(function (r) { S.anLoading = false; if (r && r.ok) { S.an = r; App.renderIf('analytics'); } });
  };
  function statBox(v, l, t) { return '<div class="ops-card tone-' + (t || 'purple') + '"><div class="ops-card-t">' + esc(l) + '</div><div class="ops-card-v">' + esc(v) + '</div></div>'; }
  function anHealth(x) {
    const f = x.funnel;
    const rows = ((x.moduleHealth && x.moduleHealth.list) || []).map(function (r) {
      const tone = { connected: 'green', ok: 'green', idle: 'gray', disconnected: 'red', no_source: 'orange' }[r.status] || 'gray';
      const label = { connected: '已连接', ok: '已同步', idle: '无记录', disconnected: '未连接', no_source: '未接入' }[r.status] || r.status;
      return '<div class="sync-row"><span class="sync-dot ' + tone + '"></span><div class="sync-main"><b>' + esc(r.name) + '</b><span>' + esc(r.detail) + '</span></div>' +
        '<span class="sync-src">' + esc(r.source) + '</span><span class="sync-time">' + (r.lastAt ? dt(r.lastAt) : '—') + '</span>' + App.badge(label, tone) + '</div>';
    }).join('');
    return '<div class="ops-cards">' + statBox(f.monitored, '监控商品', 'purple') + statBox(f.snapshots, '历史快照', 'blue') +
      statBox(f.diagnostics, '诊断任务', 'green') + statBox(f.findings, '诊断发现', 'orange') +
      statBox(f.anomalies, '未处理异常', 'red') + statBox(f.resolved, '已解决', 'green') + '</div>' +
      '<section class="home-card"><div class="home-sec-head"><div class="home-sec-title"><b>各模块数据健康度</b><small>据此判断分析结论是否建立在新鲜数据上</small></div></div>' +
      '<div class="sync-list">' + rows + '</div></section>';
  }
  function anTrend(x) {
    const t = x.trends;
    const series = t.series.map(function (sr) {
      const pts = sr.points || [];
      const last = pts[pts.length - 1];
      const noSrc = sr.status === 'no_source';
      const w = 640, h = 120, pad = 8;
      let path = '';
      if (pts.length > 1 && !noSrc) {
        const vals = pts.map(function (p) { return Number(p.value) || 0; });
        const max = Math.max.apply(null, vals), min = Math.min.apply(null, vals);
        path = pts.map(function (p, i) {
          const px = pad + i * (w - pad * 2) / (pts.length - 1);
          const py = h - pad - (max === min ? h / 2 : (Number(p.value) - min) / (max - min)) * (h - pad * 2);
          return (i ? 'L' : 'M') + px.toFixed(1) + ' ' + py.toFixed(1);
        }).join(' ');
      }
      return '<div class="an-series"><div class="an-series-h"><b>' + esc(sr.label) + '</b>' +
        (noSrc ? App.badge('未接入', 'orange') : App.badge(pts.length + ' 个数据点', 'green')) +
        '<span class="hint">' + esc(sr.source || '') + '</span></div>' +
        (path ? '<svg class="trend-svg" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none"><path d="' + path + '" fill="none" stroke="var(--primary)" stroke-width="2"/></svg>' :
          '<div class="an-empty">' + esc(noSrc ? sr.note || '该序列暂无真实数据源' : '数据点不足，无法绘制趋势') + '</div>') +
        (last && !noSrc ? '<div class="hint">最新：' + esc(last.label || last.date || '') + ' · ' + esc(last.value) + '</div>' : '') + '</div>';
    }).join('');
    return '<section class="home-card"><div class="home-sec-head"><div class="home-sec-title"><b>趋势序列</b><small>每条序列都标注来源；无来源不绘图</small></div></div>' + series + '</section>';
  }
  function anActivity(x) {
    const acts = (x.collectByAction || []).map(function (a) {
      return '<tr><td>' + esc(a.action) + '</td><td>' + esc(a.count) + '</td></tr>';
    }).join('');
    const days = (x.snapshotDays || []).map(function (d) { return '<tr><td class="nowrap">' + esc(d.date) + '</td><td>' + esc(d.count) + '</td></tr>'; }).join('');
    return '<div class="ops-cards">' + statBox(x.funnel.collectTimes, '采集调用次数', 'blue') +
      statBox(x.funnel.creditsUsed, '记录在案的 credits 消耗', 'orange') +
      statBox((x.calendar || {}).running || 0, '待处理日历提醒', 'red') + '</div>' +
      '<div class="an-split"><section class="home-card"><div class="home-sec-head"><div class="home-sec-title"><b>采集动作分布</b></div></div>' +
      '<table class="table"><thead><tr><th>动作</th><th>次数</th></tr></thead><tbody>' + (acts || '<tr><td colspan="2"><div class="empty">暂无</div></td></tr>') + '</tbody></table></section>' +
      '<section class="home-card"><div class="home-sec-head"><div class="home-sec-title"><b>快照写入日期</b></div></div>' +
      '<table class="table"><thead><tr><th>日期</th><th>快照数</th></tr></thead><tbody>' + (days || '<tr><td colspan="2"><div class="empty">暂无</div></td></tr>') + '</tbody></table></section></div>';
  }
  function anReport(x) {
    return '<section class="home-card"><div class="home-sec-head"><div class="home-sec-title"><b>报告生成</b><small>可用报告会真实调用对应工作流并归档成果</small></div></div>' +
      '<div class="skill-grid">' + x.reportTemplates.map(function (r) {
        return '<div class="skill-card ' + (r.real ? '' : 'off') + '"><div class="skill-h"><b>' + esc(r.name) + '</b>' + App.badge(r.real ? '可用' : '待开发', r.real ? 'green' : 'orange') + '</div>' +
          '<div class="hint">' + esc(r.source) + '</div><div class="skill-f">' +
          (r.real ? '<button class="btn sm" data-act="an.report" data-key="' + esc(r.key) + '">生成</button>' : '<span class="skill-off">暂不可用</span>') +
          '</div></div>';
      }).join('') + '</div></section>';
  }
  A.tab = function (ds) { S.tab = ds.v; App.render(); };
  A.refresh = function () {
    App.call('ops.analytics', {}).then(function (r) { if (r && r.ok) { S.an = r; App.render(); App.toast('已重新分析', 'ok'); } });
  };
  A.report = async function (ds) {
    const q = ds.key === 'listing' ? '生成 Listing 诊断报告' : ds.key === 'keyword' ? '生成关键词调研报告'
      : ds.key === 'daily' ? '生成今日运营日报' : '生成本周运营周报';
    App.toast('正在创建真实任务…');
    const r = await App.call('agent.task.create', { question: q });
    if (!r.ok) return App.toast(r.error || '创建失败', 'error');
    const t = r.task;
    const box = t.steps.map(function (s) { return '<div class="form-row"><b>' + esc(s.label) + '</b><div class="hint">' + esc(s.source || '') + '</div></div>'; }).join('');
    App.modal({ title: '任务已创建：' + t.title, body: '<div class="notice">这是一个真实的 Agent 任务，将逐步调用已有工具执行并把成果归档到成果库。</div>' + box,
      footer: '<button class="btn" data-act="modal-close">关闭</button>' +
        '<button class="btn primary" data-act="an.runTask" data-id="' + esc(t.id) + '">立即执行</button>' });
  };
  A.runTask = async function (ds) {
    App.closeModal();
    App.toast('正在逐步执行真实任务…');
    const g = await App.call('agent.task.get', { id: ds.id });
    if (!g.ok) return App.toast('任务不存在', 'error');
    for (let i = 0; i < g.task.steps.length; i++) {
      const r = await App.call('agent.task.step', { taskId: ds.id, index: i });
      if (!r.ok) { App.toast('步骤失败：' + (r.error || ''), 'error'); break; }
      if (r.awaitingApproval) { App.toast('任务需要人工审批，请到 AI 总司令确认', 'error'); break; }
    }
    const f = await App.call('agent.task.get', { id: ds.id });
    App.toast(f.ok ? '执行完成：' + f.task.status : '执行结束', f.ok && f.task.status === 'done' ? 'ok' : 'error');
    A.refresh();
  };

  /* ================= 选品项目 =================
   * 这个页面不找产品。只有选品助手里运营觉得好的，才会一键推送过来。
   * 在这里做的是「认真评估能不能做」：填成本、看利润、查风险、定立项。
   */
  const SP = { rows: null, counts: {}, statuses: [], tone: {}, filter: '全部', q: '', open: '', draft: null, evalRes: null, tab: 'eval' };
  w.SelProject = SP;

  function spEsc(x) { return App.esc(x); }
  function spNum(x, d) { const n = Number(x); return isFinite(n) ? n : (d === undefined ? null : d); }
  function spTone(s) { return (SP.tone || {})[s] || 'gray'; }
  function spDt(x) {
    if (!x) return '—';
    const d = new Date(x);
    if (isNaN(d.getTime())) return '—';
    const p = function (n) { return n < 10 ? '0' + n : '' + n; };
    return (d.getMonth() + 1) + '/' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  async function spLoad() {
    try {
      const r = await App.call('sp.projects', { status: SP.filter, q: SP.q });
      if (r && r.ok) { SP.rows = r.rows; SP.counts = r.counts; SP.statuses = r.statuses; SP.tone = r.tone; }
    } catch (e) { /* 保持 */ }
    App.render();
  }

  Views.research = function () {
    if (!SP.rows) return '<div class="page-head"><div><h1 class="page-title">选品项目</h1></div></div>' +
      '<div class="card"><div class="empty">正在读取项目…</div></div>';
    const counts = SP.counts || {};
    const keys = ['全部'].concat(SP.statuses || []);
    return '<div class="page-head"><div><h1 class="page-title">选品项目</h1>' +
      '<p class="page-desc">只接收从选品助手推送过来的产品，在这里评估可行性、决定做不做</p></div>' +
      '<div class="home-head-actions">' +
      '<button class="btn sm" data-act="research.gotoSel">去选品助手挑产品</button>' +
      '</div></div>' +
      '<div class="sp-stats">' + keys.map(function (k) {
        return '<button class="sp-stat' + (SP.filter === k ? ' on' : '') + '" data-act="sp.filter" data-k="' + spEsc(k) + '">' +
          '<span>' + spEsc(k) + '</span><b>' + (counts[k] || 0) + '</b></button>';
      }).join('') + '</div>' +
      spList() + (SP.open ? spDrawer() : '');
  };

  function spList() {
    const rows = SP.rows || [];
    if (!rows.length) {
      return '<div class="card"><div class="empty" style="padding:44px 20px">' +
        '<div style="font-size:13px;color:#3B3470;margin-bottom:6px">还没有选品项目</div>' +
        '<div style="font-size:11.5px;color:#8B85A8;line-height:1.8">' +
        '这个页面不会自己去抓产品。<br>在「选品助手」里跑一次选品，觉得哪个产品有戏，点「推送项目」就会出现在这里。</div>' +
        '<button class="btn primary" style="margin-top:14px" data-act="research.gotoSel">去选品助手挑产品 ›</button>' +
        '</div></div>';
    }
    return '<div class="card sp-card"><div class="sp-thead">' +
      '<span>项目</span><span>站点</span><span>初筛分</span><span>利润率</span>' +
      '<span>综合评分</span><span>结论</span><span>状态</span><span>推送时间</span><span>操作</span></div>' +
      rows.map(function (x) {
        const p = x.profit || {};
        const dec = x.decision || {};
        return '<div class="sp-row" data-act="sp.open" data-k="' + spEsc(x.id) + '">' +
          '<span class="sp-name"><b>' + spEsc(x.name) + '</b><em>' + spEsc(x.asin || '') + '</em></span>' +
          '<span>' + spEsc(x.site || '—') + '</span>' +
          '<span class="sp-num">' + (x.fromSelection && x.fromSelection.score !== null && x.fromSelection.score !== undefined
            ? '<i class="sa-score g-' + String(x.fromSelection.grade || 'c').toLowerCase() + '">' + x.fromSelection.score + '</i>' : '—') + '</span>' +
          '<span class="sp-num">' + (p.ok ? (p.unit.margin * 100).toFixed(1) + '%' : '<i class="sp-na">未测</i>') + '</span>' +
          '<span class="sp-num">' + (dec.score === null || dec.score === undefined ? '<i class="sp-na">—</i>' : dec.score) + '</span>' +
          '<span class="sp-verdict">' + (dec.verdict ? spEsc(dec.verdict.label) : '<i class="sp-na">待评估</i>') + '</span>' +
          '<span><i class="sp-tag ' + spTone(x.status) + '">' + spEsc(x.status) + '</i></span>' +
          '<span class="sp-dt">' + spDt(x.createdAt) + '</span>' +
          '<span><button class="sa-mini" data-act="sp.open" data-k="' + spEsc(x.id) + '">评估</button></span>' +
          '</div>';
      }).join('') + '</div>';
  }

  function spDrawer() {
    const x = (SP.rows || []).find(function (y) { return y.id === SP.open; });
    if (!x) return '';
    const fs0 = x.fromSelection || {};
    const prof = x.profit || {};
    const dec = x.decision || {};
    const risks = x.risks || {};
    const c = SP.draft || x.cost || {};
    const fld = function (label, key, ph) {
      const v = c[key] === undefined || c[key] === null ? '' : c[key];
      return '<div class="sp-cf"><label>' + spEsc(label) + '</label>' +
        '<input class="input" data-act="sp.cost" data-k="' + key + '" value="' + spEsc(v) + '" placeholder="' + spEsc(ph || '') + '" /></div>';
    };
    return '<div class="sp-mask" data-act="sp.close"></div>' +
      '<div class="sp-drawer"><div class="sp-dr-h">' +
      '<div><b>' + spEsc(x.name) + '</b><em>' + spEsc(x.asin || '') + ' · ' + spEsc(x.site || '') + '</em></div>' +
      '<button class="sp-dr-x" data-act="sp.close">✕</button></div>' +
      '<div class="sp-dr-tabs">' +
      [['eval', '可行性评估'], ['data', '初筛数据'], ['log', '记录']].map(function (t) {
        return '<button class="' + (SP.tab === t[0] ? 'on' : '') + '" data-act="sp.tab" data-k="' + t[0] + '">' + t[1] + '</button>';
      }).join('') + '</div>' +
      '<div class="sp-dr-body">' + (SP.tab === 'eval' ? spEvalTab(x, c, prof, dec, risks, fld)
        : (SP.tab === 'data' ? spDataTab(fs0) : spLogTab(x))) + '</div></div>';
  }

  function spEvalTab(x, c, prof, dec, risks, fld) {
    /* 结论卡：这是页面最重要的信息，放最上面 */
    const verdictTone = dec.verdict ? ({ green: 'ok', orange: 'part', red: 'none', gray: 'gray' }[dec.verdict.tone] || 'part') : 'gray';
    const head = '<div class="sp-verdict-card ' + verdictTone + '">' +
      '<div class="sp-vc-l"><b>' + (dec.score === null || dec.score === undefined ? '—' : dec.score) + '</b>' +
      '<span>' + (dec.grade || '') + '</span></div>' +
      '<div class="sp-vc-r"><b>' + (dec.verdict ? spEsc(dec.verdict.label) : '还没评估') + '</b>' +
      '<p>' + (dec.verdict ? spEsc(dec.verdict.text) : '填好下面的成本，点「开始评估」，系统会算出利润、风险和结论') + '</p>' +
      (dec.blocked ? '<em class="sp-block">⛔ 有阻断性风险</em>' : '') + '</div></div>';

    const costForm = '<div class="sp-sec"><div class="sp-sec-t">成本（按供应商真实报价填）' +
      '<button class="sa-mini" data-act="sp.suggest">用建议值填充</button></div>' +
      '<div class="sp-cfgrid">' +
      fld('目标售价', 'price') + fld('采购价', 'purchaseCost') + fld('包装费', 'packagingCost') +
      fld('质检费', 'qcCost') + fld('头程物流', 'firstLegCost') + fld('配送费 FBA', 'fbaFee') +
      fld('佣金率(0.15)', 'commissionRate') + fld('广告分摊/件', 'adCostPerUnit') +
      fld('退货率(0.05)', 'returnRate') + fld('损耗率(0.02)', 'lossRate') +
      fld('MOQ', 'moq') + fld('资金预算', 'budget') + fld('预计月销', 'monthlySales') +
      '</div>' +
      '<div class="sp-cfops"><span class="sp-hint">缺关键项无法测算，不给默认值糊弄</span>' +
      '<button class="btn primary sm" data-act="sp.evaluate" data-k="' + spEsc(x.id) + '">开始评估</button></div></div>';

    const profitBlock = prof.ok ? (
      '<div class="sp-sec"><div class="sp-sec-t">利润测算</div><div class="sp-profit">' +
      '<div class="sp-pf-big"><span>单件贡献利润</span><b>¥' + prof.unit.contribution + '</b>' +
      '<em>' + (prof.unit.margin * 100).toFixed(1) + '%</em></div>' +
      '<div class="sp-pf-grid">' +
      spPfRow('售价', '¥' + prof.unit.price) +
      spPfRow('可变成本', '¥' + prof.unit.variableCosts) +
      spPfRow('固定成本', '¥' + prof.project.fixedCost) +
      spPfRow('首批投入', '¥' + prof.project.firstInvestment) +
      spPfRow('盈亏平衡', prof.project.breakEvenUnits === null ? '无法平衡' : prof.project.breakEvenUnits + ' 件',
        prof.project.breakEvenUnits === null ? 'bad' : '') +
      spPfRow('回收周期', prof.project.paybackMonths === null ? '—' : prof.project.paybackMonths + ' 个月') +
      '</div>' +
      (prof.project.breakEvenNote ? '<div class="sp-warn">⚠ ' + spEsc(prof.project.breakEvenNote) + '</div>' : '') +
      '<div class="sp-scen">' + (prof.scenarios || []).map(function (s) {
        return '<div class="sp-scen-i' + (s.ok ? '' : ' bad') + '"><b>' + spEsc(s.name) + '</b>' +
          '<span>利润 ¥' + s.contribution + '</span><em>' + (s.margin * 100).toFixed(1) + '%</em></div>';
      }).join('') + '</div>' +
      '<div class="sp-verdict-line">' + (prof.verdict ? spEsc(prof.verdict.text) : '') + '</div>' +
      '</div></div>'
    ) : (
      '<div class="sp-sec"><div class="sp-sec-t">利润测算</div>' +
      '<div class="sp-warn">⚠ ' + spEsc(prof.error || '还没测算') + '</div>' +
      (prof.missing && prof.missing.length ? '<div class="sp-miss">缺：' + spEsc(prof.missing.join('、')) + '</div>' : '') +
      '</div>'
    );

    const riskBlock = (risks.items && risks.items.length) ? (
      '<div class="sp-sec"><div class="sp-sec-t">风险检查<span class="sp-sec-sub">高风险 ' +
      (risks.highCount || 0) + ' · 待核实 ' + (risks.unknownCount || 0) + '</span></div>' +
      (risks.caveat ? '<div class="sp-warn in">' + spEsc(risks.caveat) + '</div>' : '') +
      '<div class="sp-risklist">' + risks.items.map(function (r) {
        const tone = { low: 'ok', mid: 'part', high: 'none', unknown: 'gray' }[r.level] || 'gray';
        const lb = { low: '低', mid: '中', high: '高', unknown: '待核实' }[r.level] || r.level;
        return '<div class="sp-risk ' + tone + '"><span>' + spEsc(r.label) + '</span>' +
          '<i>' + lb + (r.blocking ? ' ·阻断' : '') + '</i><em>' + spEsc(r.reason || '') + '</em></div>';
      }).join('') + '</div></div>'
    ) : '';

    /* 决策区：状态流转 + 立项 */
    const canLaunch = prof.ok && !dec.blocked;
    const actionBlock = '<div class="sp-sec"><div class="sp-sec-t">结论与流转</div>' +
      '<textarea class="input sp-note" data-act="sp.note" rows="2" placeholder="评估备注：为什么做 / 为什么不做的关键理由">' +
      spEsc(x.note || '') + '</textarea>' +
      '<div class="sp-cfops">' +
      '<button class="btn sm" data-act="sp.set" data-k="' + spEsc(x.id) + '" data-s="暂缓观察">暂缓观察</button>' +
      '<button class="btn sm" data-act="sp.set" data-k="' + spEsc(x.id) + '" data-s="已放弃">放弃</button>' +
      '<button class="btn primary sm" data-act="sp.set" data-k="' + spEsc(x.id) + '" data-s="已立项"' +
      (canLaunch ? '' : ' disabled title="先完成利润测算并解决阻断风险"') + '>立项</button>' +
      (x.status === '已立项' ? '<button class="btn sm" data-act="sp.launch" data-k="' + spEsc(x.id) + '">转新品项目 ›</button>' : '') +
      '</div>' +
      (canLaunch ? '' : '<div class="sp-hint" style="margin-top:6px">立项前必须完成利润测算，且不能有阻断性风险</div>') +
      '</div>';

    return head + costForm + profitBlock + riskBlock + actionBlock;
  }

  function spPfRow(k, v, cls) {
    return '<div class="sp-pfr ' + (cls || '') + '"><span>' + spEsc(k) + '</span><b>' + spEsc(v) + '</b></div>';
  }

  function spDataTab(fs0) {
    const rows = [
      ['来源模式', fs0.mode || '—'],
      ['初筛评分', fs0.score === null || fs0.score === undefined ? '—' : fs0.score + ' 分 / ' + (fs0.grade || '')],
      ['售价', fs0.price === null || fs0.price === undefined ? '—' : '¥' + fs0.price],
      ['月销', fs0.monthlySales === null || fs0.monthlySales === undefined ? '—' : fs0.monthlySales + ' 件'],
      ['增长率', fs0.growthRate === null || fs0.growthRate === undefined ? '—' : fs0.growthRate + '%'],
      ['评分数', fs0.ratingsCount === null || fs0.ratingsCount === undefined ? '—' : fs0.ratingsCount],
      ['上架天数', fs0.listingDays === null || fs0.listingDays === undefined ? '—' : fs0.listingDays],
      ['推荐理由', fs0.reason || '—'],
      ['数据来源', fs0.origin === 'demo' ? '演示数据（非真实市场数据）' : '真实数据'],
      ['推送时间', spDt(fs0.pushedAt)]
    ];
    return '<div class="sp-sec"><div class="sp-sec-t">选品助手的初筛信息</div>' +
      rows.map(function (r) {
        return '<div class="sp-kv"><span>' + spEsc(r[0]) + '</span><b>' + spEsc(r[1]) + '</b></div>';
      }).join('') + '</div>';
  }

  function spLogTab(x) {
    return '<div class="sp-sec"><div class="sp-sec-t">操作记录</div>' +
      '<div class="sp-timeline">' + (x.logs || []).slice().reverse().map(function (l) {
        return '<div class="sp-tl"><span class="sp-tl-dot"></span><div>' +
          '<em>' + spDt(l.at) + ' · ' + spEsc(l.actor || '我') + '</em><p>' + spEsc(l.text) + '</p></div></div>';
      }).join('') + '</div></div>';
  }

  Views.actions = Views.actions || {};
  Views.actions.research = Views.actions.research || {};
  const SPR = Views.actions.research;

  SPR['research.gotoSel'] = function () { if (App.navigateView) App.navigateView('selAssist'); };
  SPR['sp.close'] = function () { SP.open = ''; SP.draft = null; SP.tab = 'eval'; App.render(); };
  SPR['sp.tab'] = function (ds) { SP.tab = ds.k; App.render(); };
  SPR['sp.filter'] = function (ds) { SP.filter = ds.k; spLoad(); };
  SPR['sp.open'] = function (ds) {
    if (!ds.k) return;
    if (SP.open === ds.k) return;
    SP.open = ds.k; SP.draft = null; SP.tab = 'eval';
    App.render();
  };
  SPR['sp.cost'] = function (ds) {
    SP.draft = SP.draft || {};
    const v = ds.el.value.trim();
    SP.draft[ds.k] = v === '' ? null : Number(v);
  };
  SPR['sp.note'] = function (ds) { SP.draft = SP.draft || {}; SP.draft.__note = ds.el.value; };
  SPR['sp.suggest'] = async function () {
    const r = await App.call('sp.suggestCost', { id: SP.open });
    if (!r || !r.ok) return App.toast((r && r.error) || '获取失败', 'error');
    SP.draft = Object.assign({}, SP.draft || {}, r.cost);
    App.toast(r.note || '已填入建议值');
    App.render();
  };
  SPR['sp.evaluate'] = async function () {
    const cost = Object.assign({}, SP.draft || {});
    delete cost.__note;
    const r = await App.call('sp.evaluate', { id: SP.open, cost: cost });
    if (!r || !r.ok) return App.toast((r && r.error) || '评估失败', 'error');
    App.toast(r.project.profit && r.project.profit.ok
      ? '评估完成：利润率 ' + (r.project.profit.unit.margin * 100).toFixed(1) + '%'
      : '评估完成，但利润未测算');
    SP.draft = null;
    await spLoad();
  };
  SPR['sp.set'] = async function (ds) {
    const payload = { id: ds.k, status: ds.s };
    const note = (document.querySelector('[data-act="sp.note"]') || {}).value;
    if (note !== undefined) payload.note = note;
    const r = await App.call('sp.update', payload);
    if (!r || !r.ok) return App.toast((r && r.error) || '操作失败', 'error');
    App.toast('已改为「' + ds.s + '」');
    await spLoad();
  };
  SPR['sp.launch'] = async function (ds) {
    const r = await App.call('sp.launch', { id: ds.k });
    if (!r || !r.ok) return App.toast((r && r.error) || '转入失败', 'error');
    App.toast(r.skipped ? r.message : ('已转入新品项目：' + r.project.name));
    await spLoad();
  };

  Views.bind.research = function () {
    /* 支持从其它页面带着"要打开哪个项目"进来 */
    const want = (function () { try { return sessionStorage.getItem('__openSp'); } catch (e) { return null; } })();
    if (want) { try { sessionStorage.removeItem('__openSp'); } catch (e) { } SP.open = want; }
    /* 也支持 URL 直开：#research?open=<项目ID>，便于分享和排查 */
    const m = String(location.hash || '').match(/[?&]open=([\w]+)/);
    if (m) SP.open = m[1];
    if (!SP.rows) spLoad();
  };

  R.gotoSel = function () { if (w.App.navigateView) w.App.navigateView('selection'); };
  R.newProject = function () {
    App.modal({ title: '新建调研项目', body: '<div class="notice">调研项目需要在选品工作台内创建，以保证阶段、规则版本与成果链路一致（不重复开发）。</div>' +
      '<div class="hint">进入选品工作台后点击「新建任务」，填写站点、调研类型与关键词/类目即可。</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="research.gotoSel">去创建</button>' });
  };
  R.open = function (ds) {
    const p = (S.proj.projects || []).filter(function (x) { return x.id === ds.id; })[0];
    if (!p) return;
    const body = '<dl class="kv"><dt>项目</dt><dd>' + esc(p.name) + '</dd><dt>站点</dt><dd>' + esc(p.marketplace || '—') + '</dd>' +
      '<dt>状态</dt><dd>' + esc(p.status) + '</dd><dt>当前阶段</dt><dd>' + esc(p.step) + '（' + esc(p.stepStatus) + '）</dd>' +
      '<dt>候选品</dt><dd>' + p.products + '</dd><dt>竞品</dt><dd>' + p.competitors + '</dd><dt>开品资料</dt><dd>' + p.prds + ' 版</dd></dl>' +
      '<div class="sec-title">阶段历史（' + (p.steps || []).length + '）</div>' +
      ((p.steps || []).length ? p.steps.map(function (s) { return '<div class="form-row"><b>' + esc(s.key || '') + '</b> ' + App.badge(s.status || '', 'green') + '<div class="hint">' + dt(s.at) + '</div></div>'; }).join('') : '<div class="hint">暂无阶段记录</div>');
    App.modal({ title: '调研项目详情', cls: 'drawer', body: body,
      footer: '<button class="btn" data-act="modal-close">关闭</button><button class="btn primary" data-act="research.gotoSel">在选品工作台继续</button>' });
  };

  w.AnalyticsPage = {
    init: function () {
      return new Promise(function (resolve) {
        App.call('ops.analytics', {}).then(function (r) { if (r && r.ok) S.an = r; resolve(); }).catch(function () { resolve(); });
      });
    }, state: S
  };
  w.Views.analytics = Views.analytics;
  w.Views.research = Views.research;
})(window);
