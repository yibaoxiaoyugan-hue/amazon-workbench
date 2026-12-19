/* AI Listing 诊断 · 优化工作台（九章 Skill 规则 + 五屏网页 + 点击式 HTML 导出） */
(function (w) {
  'use strict';
  const App = w.App;
  const esc = function (v) { return App.esc(v === null || v === undefined ? '' : v); };
  const val = function (v, suffix) { return (v === null || v === undefined || v === '') ? '—' : esc(v) + (suffix || ''); };
  const pct = function (v) { return v === null || v === undefined ? '—' : (Number(v) * 100).toFixed(1) + '%'; };
  const yes = function (b) { return b ? '<span class="diag-yes">完整</span>' : '<span class="diag-no">未覆盖</span>'; };
  const tone = function (p) { return p === 'P1' || p === '高' ? 'red' : p === 'P2' || p === '中' ? 'orange' : 'gray'; };
  const tag = function (text, t) { return '<span class="diag-tag ' + (t || '') + '">' + esc(text) + '</span>'; };

  w.Views = w.Views || {};
  w.Views.actions = w.Views.actions || {};

  function task() { return App.diagnosisTask || null; }
  // MCP 补齐的真实数据证据（站内漏斗缺失时，用公开接口可确认的证据填充其他章节）
  function mcpEvidenceBody(t) {
    const ev = t.mcpEvidence || {};
    const modules = [];
    const push = function (name, ok, detail) { modules.push({ name: name, ok: ok, detail: detail }); };
    if (ev.basic) push('商品基础信息', true, (ev.basic.brand || '') + ' · ' + val(ev.basic.price) + ' ' + esc(ev.basic.currency || '') + ' · ' + val(ev.basic.stars) + '星/' + val(ev.basic.ratings) + '评 · 上架 ' + val(ev.basic.streetDate));
    if (ev.infoTrends) push('价格/评分趋势', true, ev.infoTrends.points + ' 天 · 价格 ' + val(ev.infoTrends.priceStart) + '→' + val(ev.infoTrends.priceEnd) + ' · 评分数 +' + val(ev.infoTrends.ratingsDelta));
    if (ev.contentChanges) push('标题/主图变更', true, '变更 ' + ev.contentChanges.changeCount + ' 次（标题 ' + ev.contentChanges.titleChanges + ' / 主图 ' + ev.contentChanges.imageChanges + '）');
    if (ev.trafficTrends) push('流量结构趋势', true, ev.trafficTrends.points + ' 天 · 自然 ' + val(ev.trafficTrends.organicTotal) + ' / 广告 ' + val(ev.trafficTrends.advertisingTotal) + '（广告占比 ' + pct(ev.trafficTrends.adRatio) + '）');
    if (ev.orderTrends) push('月度订单趋势', true, val(ev.orderTrends.firstMonth) + ' ' + val(ev.orderTrends.firstOrders) + ' → ' + val(ev.orderTrends.lastMonth) + ' ' + val(ev.orderTrends.lastOrders));
    if (ev.bsr) push('BSR / 类目树', true, val(ev.bsr.categoryName) + ' · BSR #' + val(ev.bsr.primaryRank));
    if (ev.variations) push('变体结构', true, '父 ' + val(ev.variations.parentAsin) + ' · 子体 ' + val(ev.variations.childAsins && ev.variations.childAsins.length));
    if (ev.keywordCount) push('关键词规模趋势', true, '自然词 ' + val(ev.keywordCount.organicStart) + '→' + val(ev.keywordCount.organicEnd) + ' · 头部词 ' + val(ev.keywordCount.headStart) + '→' + val(ev.keywordCount.headEnd));
    if (ev.keywordSummary) push('反查关键词', true, val(ev.keywordSummary.total) + ' 个（取前 ' + val(ev.keywordSummary.returned) + '）');
    if (!modules.length) return '';
    const rows = modules.map(function (m) {
      return '<div class="diag-ev-row"><span class="diag-ev-name">' + esc(m.name) + '</span><span class="diag-ev-tag">MCP 真实</span><span class="diag-ev-detail">' + esc(m.detail) + '</span></div>';
    }).join('');
    return '<div class="diag-evidence"><div class="diag-ev-head">MCP 可获取数据 · 已补齐 ' + modules.length + ' 类（站内 Sessions/CVR 仍需 Business Reports）</div>' + rows + '</div>';
  }
  function panel(num, title, body, id) {
    return '<section class="diag-panel diag-sec" id="' + esc(id || '') + '"><div class="diag-panel-head"><span class="diag-num">' + num + '</span><h3>' + title + '</h3></div>' +
      '<div class="diag-panel-body">' + (body || '') + '</div></section>';
  }
  const SCREENS = [
    ['diag-screen-1', '第一屏 · 诊断总览'], ['diag-screen-2', '第二屏 · 漏斗与关键词'],
    ['diag-screen-3', '第三屏 · 逐行优化'], ['diag-screen-4', '第四屏 · 图片与目录'],
    ['diag-screen-5', '第五屏 · 实验与风险']
  ];

  w.Views.diagnosis = function () {
    const t = task();
    if (!t) {
      return '<div class="diag-head"><button class="btn sm" data-act="diag.back">← 返回 Listing 巡检</button><h2>AI Listing 诊断 · 优化</h2></div>' +
        '<div class="card diag-empty-card"><div class="empty">尚未选择诊断对象。可从「Listing 巡检」点击 ASIN 的「AI 诊断」，或在下方手动录入 ASIN 与站点。</div>' +
        '<div class="diag-manual"><div class="grid-2">' +
        '<div class="form-row"><label>ASIN</label><input class="input" id="diag-manual-asin" placeholder="如 B0D1NFH001" /></div>' +
        '<div class="form-row"><label>站点</label><select class="input" id="diag-manual-site">' +
        ['US', 'UK', 'DE', 'FR', 'IT', 'ES', 'JP', 'CA', 'AU'].map(function (x) { return '<option>' + x + '</option>'; }).join('') + '</select></div></div>' +
        '<div style="text-align:center;margin-top:12px"><button class="btn primary" data-act="diag.manual">录入并开始真实诊断</button> ' +
        '<button class="btn" data-act="diag.demo">载入演示数据（仅 UI 验证）</button></div>' +
        '<div class="hint" style="margin-top:10px;text-align:center">演示数据不会被当作真实经营结果，也不会写入巡检、竞品或报表数据。</div></div></div>';
    }

    const s = t.snapshot || {}, f = t.funnel || {}, sug = t.suggestions || {}, kw = t.keywords || [];
    const cov = t.keywordCoverage || [], files = t.files || [];
    const head = '<div class="diag-head"><button class="btn sm" data-act="diag.back">← 返回 Listing 巡检</button>' +
      '<div class="diag-head-main"><h2>AI Listing 诊断 · 优化</h2>' +
      '<div class="diag-sub">Listing 诊断 · ' + esc(s.title || t.asin) + '</div>' +
      '<div class="diag-meta">站点 ' + esc(t.site) + ' · Parent ASIN ' + val(s.parentAsin) + ' · Child ASIN ' + esc(t.asin) +
      ' · SKU ' + val(s.sku) + ' · 类目 ' + val(s.category) + ' · Browse Node ' + val(s.browseNode) +
      ' · 分析 ' + esc((t.dateRange || {}).start || '—') + ' ~ ' + esc((t.dateRange || {}).end || '—') +
      ' · 对比 ' + esc((t.dateRange || {}).compareStart || '—') + ' ~ ' + esc((t.dateRange || {}).compareEnd || '—') +
      ' · 更新 ' + App.date(t.updatedAt) + '</div></div>' +
      '<div class="diag-head-actions"><button class="btn sm" data-act="diag.drawer">数据管理</button>' +
      '<button class="btn sm" data-act="diag.reanalyze">开始 / 重新 AI 诊断</button>' +
      '<button class="btn sm" data-act="diag.save">保存分析</button>' +
      '<button class="btn sm primary" data-act="diag.exportHtml">导出 HTML 报告</button></div></div>';
    const warn = t.mode === 'demo' ? '<div class="notice diag-demo">当前为<strong>演示数据</strong>，仅用于验证 UI 与流程，不代表真实经营结果，不写入正式经营数据表。</div>' : '';
    const anchors = '<div class="diag-anchors">' + SCREENS.map(function (x, i) {
      return '<button class="diag-anchor ' + (i === 0 ? 'active' : '') + '" data-act="diag.tab" data-target="' + x[0] + '">' + x[1] + '</button>';
    }).join('') + '</div>';
    const openScreen = function (i, body) { return '<section class="diag-screen" id="' + SCREENS[i][0] + '"><div class="screen-label">' + SCREENS[i][1] + '</div>' + body + '</section>'; };

    /* ===== 第一屏：总览 ===== */
    const kpiNames = ['Sessions', 'Unit Session Percentage', 'Buy Box Percentage', '商品评分', '评论数量'];
    const kpis = '<div class="diag-kpis">' + kpiNames.map(function (name) {
      const r = (f.rows || []).find(function (x) { return x.label === name; }) || {};
      const isRate = name === 'Unit Session Percentage' || name === 'Buy Box Percentage';
      const fmt = function (v) { return v === null || v === undefined ? null : (isRate ? pct(v) : v); };
      const ch = r.changePct === null || r.changePct === undefined ? '—' : (r.changePct > 0 ? '+' : '') + pct(r.changePct);
      return '<div class="diag-kpi"><div class="kpi-label">' + esc(name) + '</div><div class="kpi-value">' + val(fmt(r.current)) + '</div>' +
        '<div class="kpi-sub">前期 ' + val(fmt(r.previous)) + ' · 环比 <span class="' + (r.changePct < 0 ? 'diag-down' : 'diag-up') + '">' + esc(ch) + '</span></div>' +
        '<div class="kpi-status">' + esc(r.status || '未获取') + (r.estimated ? '（估算）' : '') + '</div></div>';
    }).join('') + '</div>';
    // 行动清单：MCP 真实证据优先，避免被旧 findings 截断
    const orderedFindings = (t.findings || []).slice().sort(function (a, b) {
      const am = /^m_/.test(a.finding_id || '') ? 0 : 1, bm = /^m_/.test(b.finding_id || '') ? 0 : 1;
      return am - bm;
    });
    const overview = '<div class="diag-conclusion"><div class="diag-conclusion-title">AI 诊断结论：<span>' + esc(f.pattern || '数据不足') + '</span></div>' +
      '<div class="diag-conclusion-text">' + esc(f.detail || '') + '</div>' +
      '<div class="diag-conclusion-source">决定性指标：' + esc((f.rows || []).filter(function (r) { return r.status === '已获取' || r.status === '已获取（人工导入）'; }).map(function (r) { return r.label; }).slice(0, 3).join('、') || '数据不足') +
      ' · 证据充分度：' + (t.sources || []).filter(function (x) { return x.status !== '未获取'; }).length + '/' + (t.sources || []).length +
      ' · AI 状态 ' + esc((t.ai && t.ai.status) || '—') + '<br>该结论为漏斗诊断判断，Listing 文案是否为实际原因仍需进一步验证。</div></div>' +
      kpis + mcpEvidenceBody(t) + '<div class="sec-title">优先级行动清单（3–5 项）</div>' +
      (orderedFindings.slice(0, 5).length ? orderedFindings.slice(0, 5).map(function (x) {
        return '<div class="diag-finding"><div class="diag-finding-head">' + tag(x.severity, tone(x.severity)) + tag(x.issue_type, 'purple') +
          '<span class="diag-finding-id">' + esc(x.finding_id) + '</span></div>' +
          '<div class="diag-finding-text">' + esc(x.recommendation) + '</div>' +
          '<div class="diag-finding-evidence">证据：' + (x.evidence || []).map(esc).join('；') + ' · 来源 ' + esc(x.source || '—') + ' · 置信度 ' + esc(x.confidence || '—') + '</div>' +
          '<div class="diag-finding-req">修改对象：' + esc((x.related || []).join('、') || '—') + ' · 审核状态 ' + esc(x.review_status || '待审核') + '</div></div>';
      }).join('') : '<div class="empty">当前数据不足以生成行动清单</div>');

    /* ===== 第二屏：漏斗 3b + 关键词覆盖 ===== */
    const funnelRows = (f.rows || []).map(function (r) {
      const ch = r.changePct === null || r.changePct === undefined ? '—' : (r.changePct > 0 ? '+' : '') + pct(r.changePct);
      return '<tr><td>' + esc(r.label) + '</td><td>' + val(r.current) + (r.estimated ? '（估算）' : '') + '</td><td>' + val(r.previous) + '</td><td>—</td>' +
        '<td class="' + (r.changePct < 0 ? 'diag-down' : 'diag-up') + '">' + esc(ch) + '</td><td>' + esc(r.status || '未获取') + '</td>' +
        '<td>' + esc(r.source || '—') + '</td></tr>';
    }).join('');
    const funnelBody = '<table class="diag-table"><thead><tr><th>Metric</th><th>Current</th><th>Baseline</th><th>Peer Reference</th><th>变化</th><th>状态</th><th>数据来源</th></tr></thead><tbody>' +
      (funnelRows || '<tr><td colspan="7">暂无指标</td></tr>') + '</tbody></table>' +
      '<div class="hint">同类参考值无可信来源时显示「无数据」；第三方估算必须标注，不能冒充亚马逊官方基准。Unit Session Percentage 与订单数÷Sessions 的 CVR 口径不同，不可混用。</div>' +
      '<div class="diag-import"><button class="btn sm" data-act="diag.drawer">导入 Business Reports</button>' +
      '<button class="btn sm" data-act="diag.drawer">导入 SP 搜索词报告</button></div>';
    const thresh = '<div class="sec-title">3b 阈值诊断表</div><table class="diag-table"><thead><tr><th>Metric</th><th>Watch Band</th><th>Problem Band</th><th>First Implication</th><th>Next Check</th><th>当前判定</th></tr></thead><tbody>' +
      ((f.thresholdTable || []).length ? f.thresholdTable.map(function (r) {
        return '<tr><td>' + esc(r.metric) + '</td><td>' + esc(r.watch) + '</td><td>' + esc(r.problem) + '</td><td>' + esc(r.implication) + '</td><td>' + esc(r.nextCheck) + '</td><td>' + esc(r.verdict) + '</td></tr>';
      }).join('') : '<tr><td colspan="6">暂无阈值表</td></tr>') + '</tbody></table>' +
      '<div class="hint">阈值优先使用自有账号历史数据；当前为经验值，需以自有账户历史校准。AI 结论可追溯至对应阈值与数据。</div>';
    const compareBody = '<table class="diag-table"><thead><tr><th>指标</th><th>当前</th><th>前期</th><th>同类参考</th><th>判定</th></tr></thead><tbody>' +
      kpiNames.map(function (name) {
        const r = (f.rows || []).find(function (x) { return x.label === name; }) || {};
        return '<tr><td>' + esc(name) + '</td><td>' + val(r.current) + '</td><td>' + val(r.previous) + '</td><td>无数据</td><td>' + esc(r.status || '未获取') + '</td></tr>';
      }).join('') + '</tbody></table>';
    const intentBody = '<div class="diag-checks"><div class="diag-check"><b>主要搜索意图集群</b><span>' + esc((t.intentClusters || {}).primary || '数据不足') + '</span></div>' +
      '<div class="diag-check"><b>辅助集群</b><span>' + esc(((t.intentClusters || {}).secondary || []).join('、') || '—') + '</span></div>' +
      '<div class="diag-check"><b>变体意图冲突检查</b><span>需人工核对（子体数量 ' + val((s.childAsins || []).length) + '）</span></div></div>';
    const kwBody = intentBody + '<div class="sec-title">覆盖矩阵与索引验证</div><table class="diag-table"><thead><tr><th>Keyword</th><th>Intent Cluster</th><th>Title</th><th>Bullet</th><th>Backend</th><th>A+</th><th>Indexed?</th><th>Verification</th><th>Checked At</th><th>广告订单</th></tr></thead><tbody>' +
      (cov.length ? cov.map(function (c) {
        return '<tr><td>' + esc(c.keyword) + '</td><td>' + esc(c.intent) + '</td><td>' + yes(c.title) + '</td><td>' + yes(c.bullets) + '</td><td>' + yes(c.backend) + '</td><td>' + yes(c.aplus) + '</td>' +
          '<td>' + esc(c.indexed) + '</td><td>' + esc(c.verificationMethod || '—') + '</td><td>' + esc(c.checkedAt || '—') + '</td><td>' + val(c.adOrders) + '</td></tr>';
      }).join('') : (kw.length ? kw.map(function (k) {
        return '<tr><td>' + esc(k.keyword) + '</td><td>—</td><td>' + yes(k.title) + '</td><td>' + yes(k.bullets) + '</td><td>' + yes(k.searchTerms) + '</td><td>—</td><td>未验证</td><td>—</td><td>—</td><td>' + val(k.adOrders) + '</td></tr>';
      }).join('') : '<tr><td colspan="10">暂无关键词数据，可在数据管理中导入 SP 搜索词报告</td></tr>')) + '</tbody></table>' +
      '<div class="diag-import"><button class="btn sm" data-act="diag.drawer">导入报表 / 记录索引验证</button></div>';

    /* ===== 第三屏：快照 + 逐行优化 ===== */
    const contentBody = '<div class="sec-title">Listing 当前快照</div><dl class="kv">' +
      '<dt>商品名称</dt><dd>' + esc(s.title || '未获取') + '</dd><dt>ASIN / SKU</dt><dd>' + esc(t.asin) + ' / ' + val(s.sku) + '</dd>' +
      '<dt>父 / 子 ASIN</dt><dd>' + val(s.parentAsin) + ' / ' + esc((s.childAsins || []).join(', ') || '—') + '</dd>' +
      '<dt>站点 / 类目</dt><dd>' + esc(t.site) + ' / ' + val(s.category) + '</dd>' +
      '<dt>价格</dt><dd>' + val(s.price) + ' ' + esc(s.currency || '') + '</dd><dt>评分 / 评论</dt><dd>' + val(s.stars) + ' / ' + val(s.ratings) + '</dd>' +
      '<dt>标题字符数</dt><dd>' + val(t.content && t.content.titleChars) + '</dd><dt>五点 / 图片 / A+ 模块</dt><dd>' +
      val(t.content && t.content.bulletCount) + ' / ' + val(t.content && t.content.imageCount) + ' / ' + val(t.content && t.content.aplusModules) + '</dd>' +
      '<dt>缺失项</dt><dd>' + esc((t.content && t.content.missing || []).join('；') || '无') + '</dd></dl>' +
      '<div class="sec-title">当前 Listing 内容</div><dl class="kv"><dt>标题</dt><dd>' + esc(s.title || '未获取') + '</dd>' +
      '<dt>五点</dt><dd>' + ((s.bullets || []).length ? s.bullets.map(function (b) { return '<div class="diag-bullet">' + esc(b) + '</div>'; }).join('') : '未获取') + '</dd>' +
      '<dt>描述</dt><dd>' + esc(s.description || '未获取') + '</dd><dt>Highlight</dt><dd>' + esc(s.highlight || '未获取') + '</dd>' +
      '<dt>后台 Search Terms</dt><dd>' + esc(s.searchTerms === undefined || s.searchTerms === null ? '未获取（公开页面不可获取，需授权或人工导入）' : s.searchTerms) + '</dd></dl>';
    const rewriteCard = function (key, title, obj) {
      if (!obj) return '';
      return '<div class="diag-sug"><div class="diag-sug-head"><b>' + esc(title) + '</b>' + tag(obj.status || '待审核', tone(obj.status === '已拒绝' ? 'P3' : 'P2')) + '</div>' +
        '<div class="diag-sug-grid"><div><div class="diag-lbl">原文</div><div class="diag-box">' + esc(obj.original || '未获取') + '</div></div>' +
        '<div><div class="diag-lbl">AI 建议</div><div class="diag-box diag-box-ai">' + esc(obj.proposed || '—') + '</div></div></div>' +
        '<div class="diag-sug-foot">修改原因与证据：' + esc(obj.reason || obj.note || '') +
        (obj.evidence && obj.evidence.length ? ' · ' + obj.evidence.map(esc).join('；') : '') +
        (obj.rule ? '<br>规则：' + esc(obj.rule) : '') + (obj.risk ? '<br>风险：' + esc(obj.risk) : '') + '</div>' +
        '<div class="diag-sug-actions"><button class="btn xs" data-act="diag.review" data-module="' + esc(key) + '" data-index="0">审核 / 编辑</button>' +
        '<button class="btn xs" data-act="diag.copy" data-module="' + esc(key) + '" data-index="0">复制建议</button></div></div>';
    };
    const bulletCards = (sug.bullets || []).map(function (b, i) {
      return '<div class="diag-sug"><div class="diag-sug-head"><b>五点 ' + (i + 1) + '</b>' + tag(b.status || '待审核') + '<span class="hint">' + esc(b.buyerConcern || '') + '</span></div>' +
        '<div class="diag-sug-grid"><div><div class="diag-lbl">原文</div><div class="diag-box">' + esc(b.original || '') + '</div></div>' +
        '<div><div class="diag-lbl">AI 建议</div><div class="diag-box diag-box-ai">' + esc(b.proposed || '') + '</div></div></div>' +
        '<div class="diag-sug-foot">修改原因：' + esc(b.reason || '') + ' · 产品事实来源：' + esc(b.factSource || b.factId || '—') +
        ' · 关键词变化：' + esc((b.keywordChanges || []).join('、') || '无') + ' · 风险：' + esc(b.riskCheck || '—') + '</div>' +
        '<div class="diag-sug-actions"><button class="btn xs" data-act="diag.review" data-module="bullets" data-index="' + (i + 1) + '">逐条审核</button>' +
        '<button class="btn xs" data-act="diag.copy" data-module="bullets" data-index="' + (i + 1) + '">复制建议</button></div></div>';
    }).join('');
    const suggestBody = rewriteCard('title', '标题优化 · ' + val(sug.title && sug.title.originalChars) + ' → ' + val(sug.title && sug.title.proposedChars) + ' 字符', sug.title) +
      rewriteCard('highlight', 'Highlight 优化 · UTF-8 ' + val(sug.highlight && sug.highlight.bytes) + ' 字节', sug.highlight) + bulletCards +
      rewriteCard('aplus', 'A+ 文案优化', sug.aplus) + rewriteCard('searchTerms', '后台 Search Terms · UTF-8 ' +
        val(sug.searchTerms && sug.searchTerms.originalBytes) + ' → ' + val(sug.searchTerms && sug.searchTerms.proposedBytes) + ' 字节', sug.searchTerms) +
      '<div class="notice">系统不会自动修改线上 Listing。每条建议需人工接受、编辑或拒绝，并保存版本记录。</div>';

    /* ===== 第四屏：图片 A+ 目录健康 ===== */
    const imgBody = '<table class="diag-table"><thead><tr><th>图片位置</th><th>当前内容</th><th>存在问题</th><th>建议修改</th><th>对应购买顾虑</th><th>依据</th><th>优先级</th></tr></thead><tbody>' +
      ((t.images || []).length ? t.images.map(function (im) {
        return '<tr><td>' + esc(im.position) + '</td><td>' + esc(im.current) + '</td><td>' + esc(im.issue) + '</td><td>' + esc(im.suggestion) + '</td><td>' + esc(im.concern || '—') + '</td><td>' + esc(im.evidence) + '</td><td>' + tag(im.priority, tone(im.priority)) + '</td></tr>';
      }).join('') : '<tr><td colspan="7">未获取到图片，无法给出图片建议</td></tr>') + '</tbody></table>' +
      '<div class="sec-title">A+ 内容</div><table class="diag-table"><thead><tr><th>模块</th><th>主题</th><th>建议文案</th><th>对应顾虑</th><th>状态</th></tr></thead><tbody>' +
      (((t.assetBrief || {}).aplus || []).length ? t.assetBrief.aplus.map(function (a) {
        return '<tr><td>' + esc(a.module) + '</td><td>' + esc(a.topic) + '</td><td>' + esc(a.copy) + '</td><td>' + esc(a.concern) + '</td><td>' + esc(a.status) + '</td></tr>';
      }).join('') : '<tr><td colspan="5">未提供 A+ 原文，不做虚构分析</td></tr>') + '</tbody></table>' +
      '<div class="sec-title">买家顾虑与证据</div>' + (((t.buyerObjections || []).length ? t.buyerObjections.map(function (o) {
        return '<div class="diag-risk"><b>' + esc(o.theme) + '</b> · 提及 ' + val(o.mentions) + '/' + val(o.sampleSize) +
          '<div>证据：' + esc(JSON.stringify(o.evidence || []).slice(0, 220)) + '</div><div class="diag-risk-action">建议位置：' + esc((o.placement || []).join('、')) + '</div></div>';
      }).join('') : '<div class="hint">未提供评论/Q&A/退货数据，买家顾虑证据不足，不做推断</div>'));
    const catalogBody = '<table class="diag-table"><thead><tr><th>检查项</th><th>状态</th><th>详情</th><th>来源</th></tr></thead><tbody>' +
      ((t.catalog || []).length ? t.catalog.map(function (c) {
        return '<tr><td>' + esc(c.item) + '</td><td>' + esc(c.status) + '</td><td>' + esc(c.detail) + '</td><td>' + esc(c.source || '—') + '</td></tr>';
      }).join('') : '<tr><td colspan="4">未检查（无可用数据）</td></tr>') + '</tbody></table>' +
      '<div class="hint">公开数据不可获取的字段显示「未检查」，不能显示「正常」。需后台/授权接口确认。</div>';

    /* ===== 第五屏：实验、风险、回滚 ===== */
    const expBody = (t.experiments || []).map(function (e) {
      return '<div class="diag-exp"><div class="diag-exp-head"><b>' + esc(e.week) + '</b>' + tag(e.status || '待执行') +
        '<button class="btn xs" data-act="diag.exp.edit" data-week="' + esc(e.week) + '">编辑 / 回填结果</button></div>' +
        '<div class="diag-exp-items"><b>执行：</b>' + esc((e.items || e.changeShipped || []).join ? (e.items || e.changeShipped).join('；') : (e.changeShipped || '—')) + '</div>' +
        '<div class="diag-exp-foot">观察指标 ' + esc(e.metricWatched || e.targetMetric || '—') + ' · 观察窗口 ' + esc(e.window || e.observe || '—') +
        ' · 读数日 ' + esc(e.readoutDate || '—') + ' · 最低样本 ' + val(e.minSample) + '</div>' +
        '<div class="diag-exp-foot"><b>数字化回滚：</b>' + esc(e.rollback || '—') + '</div>' +
        '<div class="diag-exp-foot">24–72h 检查：' + esc((e.check2472 || []).join('、') || '—') + ' · 同期其他动作：' + esc(e.concurrentChanges || '未记录') +
        '</div><div class="diag-exp-foot">修改前：' + esc(e.before || '—') + ' → 修改后：' + esc(e.after || '—') + ' · 结果：' + esc(e.result || e.resultNote || '待观察') + '</div></div>';
    }).join('') || '<div class="empty">暂无实验计划</div>';
    const riskBody = (t.risks || []).map(function (r) {
      return '<div class="diag-risk">' + tag(r.level || '中', tone(r.level)) + '<b>' + esc(r.issue) + '</b>' +
        '<div>说明：' + esc(r.detail) + '</div><div>证据：' + esc(r.evidence || '—') + '</div>' +
        '<div class="diag-risk-action">处理：' + esc(r.action) + ' · ' + (r.confirmed ? '已确认' : '待确认') + '</div></div>';
    }).join('') || '<div class="hint">暂无风险记录</div>';
    const versionBody = (t.versions || []).length ? t.versions.map(function (v) {
      return '<div class="diag-ver">' + esc(v.module) + ' · ' + esc(v.decision) + ' · ' + App.date(v.at) +
        ' · 自动提交线上：否 <button class="btn xs" data-act="diag.version.restore" data-version="' + esc(v.id) + '">恢复此草稿</button>' +
        '<div class="hint">' + esc(v.before || '') + ' → ' + esc(v.after || '') + '</div></div>';
    }).join('') : '<div class="hint">暂无人工审核版本</div>';
    const sourceBody = '<div class="diag-checks">' + files.map(function (x) {
      return '<div class="diag-check"><b>' + esc(x.type) + '</b><span>' + esc(x.name) + ' · ' + val(x.fieldCount) + ' 字段</span></div>';
    }).join('') + '</div>';

    return head + warn + anchors +
      openScreen(0, panel('1', 'AI 诊断总览', overview, 'diag-overview')) +
      openScreen(1, panel('2', '销售与转化漏斗诊断', funnelBody + thresh, 'diag-funnel') +
        panel('3', '关键指标对比', compareBody, 'diag-compare') +
        panel('4', '关键词覆盖诊断', kwBody, 'diag-keywords')) +
      openScreen(2, panel('5', 'Listing 当前快照', contentBody, 'diag-content') +
        panel('6', 'AI 逐项改写工作区', suggestBody, 'diag-suggest')) +
      openScreen(3, panel('7', '图片、A+ 与目录健康', imgBody + '<div class="sec-title">目录健康</div>' + catalogBody, 'diag-images')) +
      openScreen(4, panel('8', '实验计划（2~4 周）', expBody + '<div class="sec-title">人工审核版本</div>' + versionBody +
        '<div class="sec-title">数据来源</div>' + sourceBody, 'diag-plan') +
        panel('9', '风险提示', riskBody, 'diag-risks'));
  };

  /* ---------- 交互 ---------- */
  const DA = {};
  w.Views.actions.diagnosis = DA;
  function reload() { App.render(); }
  function refreshTask(r) { if (!r.ok) return App.toast(r.error, 'error'); App.diagnosisTask = r.task; App.diagnosisId = r.task && r.task.id; reload(); }

  DA['diag.back'] = function () { App.view = 'monitor'; location.hash = 'monitor'; App.render(); };
  DA['diag.tab'] = function (ds) {
    Array.prototype.forEach.call(document.querySelectorAll('.diag-anchor'), function (b) { b.classList.remove('active'); });
    const btn = document.querySelector('[data-target="' + ds.target + '"]'); if (btn) btn.classList.add('active');
    const el = document.getElementById(ds.target); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  DA['diag.demo'] = async function () {
    App.toast('正在载入演示数据（仅验证流程）…');
    const r = await App.call('diagnosis.start', { asin: 'B0D1NFH001', site: 'US', mode: 'demo',
      snapshot: { title: 'Northfield Shower Caddy Corner Shelf, 3 Tier Bathroom Organizer Shelves, Stainless Steel Storage Rack for Bathroom Kitchen, Black',
        bullets: ['3 TIER STORAGE: Large capacity corner shelf for bathroom essentials', 'STAINLESS STEEL: Rust resistant material for wet areas',
          'EASY INSTALL: Adhesive pads, no drilling required', 'WATERPROOF DESIGN: Drainage holes keep items dry', 'SATISFACTION GUARANTEE: 18-month warranty'],
        description: '', images: ['主图', '尺寸图', '安装图', '材质图', '场景图'], aplus: { available: true, modules: 3 },
        category: 'Bath > Shower Caddies', parentAsin: 'B0D1NFH000', color: 'Black', size: '3 Tier',
        searchTerms: 'shower caddy corner shelf bathroom organizer', price: 29.99, currency: 'USD', stars: 4.3, ratings: 612 },
      funnelRaw: { current: { sessions: 9820, units: 962, cvr: 0.098, buyBox: 0.98, stars: 4.3, ratings: 612,
        sessionsStatus: '演示数据', cvrStatus: '演示数据', buyBoxStatus: '演示数据' },
        previous: { sessions: 9640, units: 1080, cvr: 0.112, buyBox: 0.99 } },
      keywordsRaw: [{ keyword: 'shower caddy', adOrders: 96, clicks: 820, status: '演示数据' },
        { keyword: 'rustproof shower caddy', adOrders: 41, clicks: 380, status: '演示数据' },
        { keyword: 'shower shelf no drilling', adOrders: 33, clicks: 310, status: '演示数据' },
        { keyword: 'corner shower caddy', adOrders: 27, clicks: 260, status: '演示数据' }] });
    refreshTask(r);
    if (r.ok) App.toast('演示数据已载入，非真实经营结果', 'ok');
  };
  DA['diag.manual'] = async function () {
    const g = function (id) { const e = document.getElementById(id); return e ? e.value.trim() : ''; };
    const asin = g('diag-manual-asin'), site = g('diag-manual-site');
    if (!asin) return App.toast('请填写 ASIN', 'error');
    App.toast('正在从西柚 MCP 读取真实数据…');
    refreshTask(await App.call('diagnosis.start', { asin, site }));
  };
  DA['diag.reanalyze'] = async function () {
    const t = task(); if (!t) return;
    App.toast('正在重新分析…');
    refreshTask(await App.call('diagnosis.reanalyze', { id: t.id, mode: t.mode, asin: t.asin, site: t.site }));
  };
  DA['diag.save'] = async function () {
    const t = task(); if (!t) return;
    const r = await App.call('diagnosis.get', { id: t.id });
    if (r.ok) { App.diagnosisTask = r.task; App.toast('分析已保存到任务 ' + t.id + '，可随时从诊断页历史任务查看', 'ok'); }
  };
  DA['diag.exportHtml'] = async function () {
    const t = task(); if (!t) return;
    const r = await App.call('diagnosis.exportHtml', { id: t.id });
    if (!r.ok) return App.toast(r.error, 'error');
    const blob = new Blob([r.html], { type: 'text/html;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = r.filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    App.toast('九章 HTML 报告已生成：' + r.filename, 'ok');
  };
  DA['diag.drawer'] = async function () {
    const t = task(); if (!t) return;
    const r = await App.call('diagnosis.sources', { id: t.id });
    if (!r.ok) return;
    const items = r.sources.map(function (x) {
      const statusTone = x.status === '已导入' || x.status === '已连接' ? 'green' : x.status === '连接失败' ? 'red' : 'gray';
      return '<div class="dr-source"><div class="dr-head"><b>' + esc(x.label) + '</b>' + App.badge(x.status, statusTone) + '</div>' +
        '<div class="hint">' + esc(x.detail) + (x.lastAt ? ' · 最近 ' + App.date(x.lastAt) : '') + ' · 字段 ' + val(x.fields) + '</div>' +
        (x.range && x.range.start ? '<div class="hint">数据范围 ' + esc(x.range.start) + ' ~ ' + esc(x.range.end || '—') + '</div>' : '') +
        (x.files || []).map(function (f) {
          return '<div class="dr-file">' + esc(f.name) + ' · ' + val(f.fieldCount) + ' 字段' +
            '<button class="btn xs" data-act="diag.source.delete" data-file="' + esc(f.id) + '">删除</button></div>';
        }).join('') +
        '<div class="dr-actions"><label class="btn xs">上传文件<input type="file" hidden data-act="diag.file" data-type="' + x.key + '" /></label>' +
        (x.key === 'mcp' ? '<button class="btn xs" data-act="diag.testMcp">测试连接</button>' :
          '<button class="btn xs" data-act="diag.paste" data-type="' + x.key + '">粘贴 CSV</button>') +
        (x.key === 'listing' || x.key === 'facts' || x.key === 'reviews' ? '<button class="btn xs" data-act="diag.fact">录入事实</button>' : '') +
        (x.key === 'business' ? '<button class="btn xs" data-act="diag.twoPeriod">上传两期</button>' : '') +
        '</div></div>';
    }).join('');
    const root = document.getElementById('drawer-root') || (function () {
      const d = document.createElement('div'); d.id = 'drawer-root'; document.body.appendChild(d); return d;
    })();
    root.innerHTML = '<div class="drawer-mask" data-act="diag.drawer.close"><div class="drawer" onclick="event.stopPropagation()">' +
      '<div class="drawer-head"><b>数据管理 · ' + esc(t.asin) + ' / ' + esc(t.site) + '</b><button class="close-x" data-act="diag.drawer.close">✕</button></div>' +
      '<div class="drawer-body"><div class="notice">七类数据源状态由真实上传与接口调用决定。未导入时不推断、不补造数据；缺少某类数据只执行已有数据支持的分析。</div>' + items +
      '<div class="sec-title">关键词索引验证</div><div class="dr-actions"><button class="btn xs" data-act="diag.index">添加验证记录</button></div>' +
      '</div></div></div>';
    bindFiles();
  };
  DA['diag.drawer.close'] = function () { const r = document.getElementById('drawer-root'); if (r) r.innerHTML = ''; };
  // 两期 Business Reports：当期 + 前期两个文件，真实数据分别解析，不做任何补造
  DA['diag.twoPeriod'] = function () {
    App.modal({ title: '上传前后两期 Business Reports', cls: 'wide',
      body: '<div class="notice">分别上传当期与前期 Detail Page Traffic and Sales（CSV/XLSX），需含 Sessions、Units Ordered、Date 列。系统按文件真实汇总，不做任何补造；缺一期则无法定性。</div>' +
        '<div class="form-row"><label>当期文件</label><input type="file" class="input" id="diag-cur-file" /></div>' +
        '<div class="form-row"><label>前期文件</label><input type="file" class="input" id="diag-prev-file" /></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="diag.twoPeriod.save">解析并导入</button>' });
  };
  function readFileAsDataUrl(f) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () { const raw = String(reader.result || ''), comma = raw.indexOf(','); resolve({ content: comma >= 0 ? raw.slice(comma + 1) : raw, base64: comma >= 0 }); };
      reader.onerror = reject;
      reader.readAsDataURL(f);
    });
  }
  DA['diag.twoPeriod.save'] = async function () {
    const t = task(); if (!t) return;
    const cf = document.getElementById('diag-cur-file'), pf = document.getElementById('diag-prev-file');
    const curFile = cf && cf.files && cf.files[0], prevFile = pf && pf.files && pf.files[0];
    if (!curFile || !prevFile) return App.toast('请同时选择当期与前期两个文件', 'error');
    try {
      const cur = await readFileAsDataUrl(curFile), prev = await readFileAsDataUrl(prevFile);
      App.closeModal();
      const r = await App.call('diagnosis.source.upload', { id: t.id, type: 'business', name: curFile.name,
        content: cur.content, base64: cur.base64, previousName: prevFile.name, previousContent: prev.content, previousBase64: prev.base64 });
      if (!r.ok) return App.toast(r.error, 'error');
      App.diagnosisTask = r.task; reload(); DA['diag.drawer']();
      App.toast('已导入两期真实数据 · ' + (r.parsed.attributionNote || '') + (r.task.funnel && r.task.funnel.pattern !== '数据不足' ? ' · 漏斗已完成定性' : ' · 仍无法定性，请检查数据'), 'ok');
    } catch (e) { App.toast('读取文件失败：' + (e.message || e), 'error'); }
  };
  DA['diag.testMcp'] = async function () {
    const r = await App.call('diagnosis.source.testMcp', {});
    if (r.connected) App.toast('西柚 MCP 已连接，可用工具 ' + r.toolCount + ' 个', 'ok');
    else App.toast('连接失败：' + (r.error || '未配置'), 'error');
  };
  function uploadFile(t, type, name, content, base64) {
    return App.call('diagnosis.source.upload', { id: t.id, type, name, content, base64 }).then(function (r) {
      if (!r.ok) return App.toast(r.error, 'error');
      App.diagnosisTask = r.task; reload(); DA['diag.drawer']();
      App.toast('已导入 ' + name + ' · ' + r.parsed.rowCount + ' 行 · ' + r.parsed.fieldCount + ' 字段' +
        (r.parsed.attributionNote ? ' · ' + r.parsed.attributionNote : ''), 'ok');
    });
  }
  function bindFiles() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-act="diag.file"]:not([data-bound])'), function (el) {
      el.setAttribute('data-bound', '1');
      el.addEventListener('change', function () {
        const t = task(), f = el.files && el.files[0]; if (!t || !f) return;
        const reader = new FileReader();
        reader.onload = function () {
          const raw = String(reader.result || ''), comma = raw.indexOf(',');
          uploadFile(t, el.dataset.type, f.name, comma >= 0 ? raw.slice(comma + 1) : raw, true);
        };
        reader.readAsDataURL(f);
      });
    });
  }
  w.Views.bind = w.Views.bind || {};
  w.Views.bind.diagnosis = bindFiles;
  DA['diag.paste'] = function (ds) {
    App.modal({ title: '粘贴 ' + esc(ds.type) + ' 数据（CSV）', cls: 'wide',
      body: '<div class="notice">内容只在本次请求中解析并保存到当前诊断任务，不会上传到第三方。</div>' +
        '<div class="form-row"><label>CSV 内容</label><textarea class="input" id="diag-paste-content" rows="10"></textarea></div>' +
        '<div class="form-row"><label>文件名</label><input class="input" id="diag-paste-name" value="粘贴数据.csv" /></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="diag.paste.save" data-type="' + esc(ds.type) + '">解析并导入</button>' });
  };
  DA['diag.paste.save'] = function (ds) {
    const t = task(); if (!t) return;
    const c = document.getElementById('diag-paste-content'), n = document.getElementById('diag-paste-name');
    if (!c || !c.value.trim()) return App.toast('请粘贴内容', 'error');
    App.closeModal();
    uploadFile(t, ds.type, n && n.value || '粘贴数据.csv', c.value, false);
  };
  DA['diag.source.delete'] = async function (ds) {
    const t = task(); if (!t) return;
    const r = await App.call('diagnosis.source.delete', { id: t.id, fileId: ds.file });
    if (!r.ok) return App.toast(r.error, 'error');
    App.toast('已删除该文件记录（不会回滚已应用的分析结果）', 'ok'); DA['diag.drawer']();
  };
  DA['diag.index'] = function () {
    App.modal({ title: '记录关键词索引验证', cls: 'wide',
      body: '<div class="notice">关键词出现在标题不等于已索引；必须记录验证方式与时间。</div>' +
        '<div class="form-row"><label>关键词</label><input class="input" id="ix-keyword" /></div>' +
        '<div class="form-row"><label>验证方式</label><input class="input" id="ix-method" placeholder="如：Amazon 前台搜索该词并定位 ASIN" /></div>' +
        '<div class="form-row"><label>结果</label><select class="input" id="ix-result">' +
        ['已直接验证', '仅有间接证据', '未验证', '验证失败'].map(function (x) { return '<option>' + x + '</option>'; }).join('') + '</select></div>' +
        '<div class="form-row"><label>证据</label><input class="input" id="ix-evidence" /></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="diag.index.save">保存</button>' });
  };
  DA['diag.index.save'] = async function () {
    const t = task(); if (!t) return;
    const g = function (id) { const e = document.getElementById(id); return e ? e.value.trim() : ''; };
    const r = await App.call('diagnosis.index.add', { id: t.id, keyword: g('ix-keyword'), method: g('ix-method'),
      result: g('ix-result'), evidence: g('ix-evidence') });
    if (!r.ok) return App.toast(r.error, 'error');
    App.closeModal(); refreshTask(r); App.toast('索引验证已记录', 'ok');
  };
  DA['diag.fact'] = function () {
    App.modal({ title: '录入产品事实 / 买家资料', cls: 'wide',
      body: '<div class="notice">只有已确认且有来源的事实才能进入建议文案。状态为「待确认」时不会用于生成确定结论。</div>' +
        '<div class="grid-2"><div class="form-row"><label>字段</label><input class="input" id="ft-field" placeholder="材质 / 承重 / Highlight 支持" /></div>' +
        '<div class="form-row"><label>值</label><input class="input" id="ft-value" /></div></div>' +
        '<div class="grid-2"><div class="form-row"><label>来源及页码</label><input class="input" id="ft-source" /></div>' +
        '<div class="form-row"><label>状态</label><select class="input" id="ft-status"><option>待确认</option><option>已确认</option><option>禁止使用</option></select></div></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="diag.fact.save">保存事实</button>' });
  };
  DA['diag.fact.save'] = async function () {
    const t = task(); if (!t) return;
    const g = function (id) { const e = document.getElementById(id); return e ? e.value.trim() : ''; };
    const r = await App.call('diagnosis.fact.save', { id: t.id, field: g('ft-field'), value: g('ft-value'),
      source: g('ft-source'), status: g('ft-status') });
    if (!r.ok) return App.toast(r.error, 'error');
    App.closeModal(); refreshTask(r); App.toast('产品事实已保存', 'ok');
  };
  DA['diag.review'] = function (ds) {
    const t = task(); if (!t) return;
    const obj = ds.module === 'bullets' ? (t.suggestions.bullets || [])[Number(ds.index) - 1] : t.suggestions[ds.module];
    if (!obj) return;
    App.modal({ title: '人工审核 · ' + esc(ds.module), cls: 'wide',
      body: '<div class="notice">审核后只保存内部版本，不会自动提交到 Amazon 后台。</div>' +
        '<div class="form-row"><label>修改后内容</label><textarea class="input" id="diag-review-text" rows="7">' + esc(obj.proposed || '') + '</textarea></div>' +
        '<div class="form-row"><label>备注</label><input class="input" id="diag-review-note" /></div>' +
        '<div class="hint">原文：' + esc(obj.original || '未获取') + '</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn" data-act="diag.review.save" data-module="' + esc(ds.module) + '" data-index="' + esc(ds.index) + '" data-decision="rejected">放弃</button>' +
        '<button class="btn" data-act="diag.review.save" data-module="' + esc(ds.module) + '" data-index="' + esc(ds.index) + '" data-decision="edited">保存编辑</button>' +
        '<button class="btn primary" data-act="diag.review.save" data-module="' + esc(ds.module) + '" data-index="' + esc(ds.index) + '" data-decision="accepted">接受建议</button>' });
  };
  DA['diag.review.save'] = async function (ds) {
    const t = task(); if (!t) return;
    const text = document.getElementById('diag-review-text'), note = document.getElementById('diag-review-note');
    refreshTask(await App.call('diagnosis.suggestion.review', { id: t.id, module: ds.module, index: Number(ds.index),
      decision: ds.decision, content: text && text.value, note: note && note.value }));
    App.toast('审核结果已保存为版本记录', 'ok');
  };
  DA['diag.copy'] = function (ds) {
    const t = task(); if (!t) return;
    const obj = ds.module === 'bullets' ? (t.suggestions.bullets || [])[Number(ds.index) - 1] : t.suggestions[ds.module];
    if (!obj || !navigator.clipboard) return App.toast('当前浏览器不支持复制', 'error');
    navigator.clipboard.writeText(obj.proposed || '').then(function () { App.toast('已复制建议内容', 'ok'); }, function () { App.toast('复制失败', 'error'); });
  };
  DA['diag.version.restore'] = async function (ds) {
    const t = task(); if (!t) return;
    refreshTask(await App.call('diagnosis.version.restore', { id: t.id, versionId: ds.version }));
    App.toast('已恢复该草稿内容（线上 Listing 未被修改）', 'ok');
  };
  DA['diag.exp.edit'] = function (ds) {
    const t = task(); if (!t) return;
    const e = (t.experiments || []).find(function (x) { return x.week === ds.week; }); if (!e) return;
    App.modal({ title: '实验计划 · ' + esc(e.week), cls: 'wide',
      body: '<div class="grid-2"><div class="form-row"><label>状态</label><select class="input" id="exp-status">' +
        ['待执行', '执行中', '已完成', '暂停'].map(function (x) { return '<option ' + (e.status === x ? 'selected' : '') + '>' + x + '</option>'; }).join('') + '</select></div>' +
        '<div class="form-row"><label>负责人</label><input class="input" id="exp-owner" value="' + esc(e.owner || '') + '" /></div></div>' +
        '<div class="form-row"><label>修改前版本</label><input class="input" id="exp-before" value="' + esc(e.before || '') + '" /></div>' +
        '<div class="form-row"><label>修改后版本</label><input class="input" id="exp-after" value="' + esc(e.after || '') + '" /></div>' +
        '<div class="form-row"><label>读数日期</label><input class="input" id="exp-readout" value="' + esc(e.readoutDate || '') + '" /></div>' +
        '<div class="form-row"><label>最低样本量</label><input class="input" id="exp-min" value="' + esc(e.minSample || '') + '" /></div>' +
        '<div class="form-row"><label>数字化回滚条件</label><textarea class="input" id="exp-rollback" rows="3">' + esc(e.rollback || '') + '</textarea></div>' +
        '<div class="form-row"><label>同期其他运营动作</label><input class="input" id="exp-concurrent" value="' + esc(e.concurrentChanges || '') + '" /></div>' +
        '<div class="form-row"><label>实际结果 / 复盘</label><textarea class="input" id="exp-result" rows="4">' + esc(e.result || '') + '</textarea></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="diag.exp.save" data-week="' + esc(e.week) + '">保存</button>' });
  };
  DA['diag.exp.save'] = async function (ds) {
    const t = task(); if (!t) return;
    const g = function (id) { const e = document.getElementById(id); return e ? e.value : ''; };
    const r = await App.call('diagnosis.experiment.update', { id: t.id, week: ds.week, status: g('exp-status'), owner: g('exp-owner'),
      before: g('exp-before'), after: g('exp-after'), result: g('exp-result'), readoutDate: g('exp-readout'),
      minSample: g('exp-min'), rollback: g('exp-rollback'), concurrentChanges: g('exp-concurrent') });
    if (!r.ok) return App.toast(r.error, 'error');
    App.closeModal(); refreshTask(r); App.toast('实验计划已更新', 'ok');
  };
})(window);
