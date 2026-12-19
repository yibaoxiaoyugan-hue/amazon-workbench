/* 新品关键词调研 · 新品工作流下的真实页面
   数据全部来自 keyword-research.* 后端接口（西柚 MCP / 用户 CSV），不臆造指标。 */
(function (w) {
  'use strict';
  const App = w.App;
  w.Views = w.Views || {};
  w.Views.actions = w.Views.actions || {};
  const K = { data: null, quota: null, loading: false, csvName: '', csvText: '', allRows: null };
  const SITES = [['jp', 'JP 日本站'], ['us', 'US 美国站'], ['uk', 'UK 英国站'], ['de', 'DE 德国站'], ['fr', 'FR 法国站'], ['it', 'IT 意大利站'], ['es', 'ES 西班牙站'], ['ca', 'CA 加拿大站'], ['au', 'AU 澳洲站']];
  const FILE_LABEL = {
    'keyword-library.csv': '词库 CSV',
    'negative-keywords.csv': '否定词表',
    'pending-confirmation.csv': '待确认表',
    'report.html': 'HTML 报告'
  };

  function pct(n, total) { return total ? Math.round(n / total * 100) : 0; }
  function badge(text, tone) { return '<span class="chip ' + (tone || '') + '">' + App.esc(text) + '</span>'; }
  function warn(text) { return '<div class="kr-note">' + App.esc(text) + '</div>'; }

  function render(d) {
    const pool = d.poolSize || 0;
    const cov = d.coverage || {};
    const inp = d.input || {};
    const q = K.quota || {};
    const weekly = q.weekly || {}, monthly = q.monthly || {};
    const remaining = weekly.remaining !== undefined ? weekly.remaining : monthly.remaining;
    const files = d.files || [];
    const rounds = d.rounds || {};
    const done = [1, 2, 3].filter(function (n) { return rounds[String(n)] && rounds[String(n)].status === 'done'; });
    const spentByRound = [1, 2, 3].map(function (n) {
      const r = rounds[String(n)];
      return r ? ('第' + n + '轮 ' + (r.spent || 0) + ' credits') : null;
    }).filter(Boolean).join(' · ');

    const siteOptions = SITES.map(function (s) {
      return '<option value="' + s[0] + '" ' + (String(inp.site || 'jp') === s[0] ? 'selected' : '') + '>' + s[1] + '</option>';
    }).join('');

    /* ---- 左上：输入区 ---- */
    const inputCard =
      '<section class="card kr-card">' +
        '<div class="card-head"><div><h2 class="card-title">调研输入 · 新品启动</h2>' +
        '<p class="card-sub">未上架新品用文字描述输入；竞品 ASIN 与站点决定反查范围。</p></div>' + badge('可配置', 'purple') + '</div>' +
        '<div class="kr-form">' +
          '<label class="kr-field"><span>竞品 ASIN <i>*</i></span><input type="text" id="kr-asin" value="' + App.esc(inp.asin || '') + '" placeholder="例：B0DT4RGDSJ" /></label>' +
          '<label class="kr-field"><span>站点 <i>*</i></span><select id="kr-site">' + siteOptions + '</select></label>' +
          '<label class="kr-field full"><span>自有产品（未上架填文字描述）</span><input type="text" id="kr-product" value="' + App.esc(inp.product || '') + '" placeholder="例：25000mAh 笔记本充电宝（未上架）" /></label>' +
          '<label class="kr-field full"><span>种子词 / 要求（可选，逐行）</span><textarea id="kr-seed" rows="2" placeholder="用于人工比对，不自动写入词库">' + App.esc((inp.seedWords || []).join('\n')) + '</textarea></label>' +
          '<label class="kr-field full"><span>启用提示词 / 分类规则说明</span><textarea id="kr-rule" rows="2">' + App.esc(inp.ruleNote || '相关性、否定词与分类规则来自技能推断，需人工复核；缺值一律标「待补」，不填 0、不估算。') + '</textarea></label>' +
        '</div>' +
        '<label class="check-line kr-check"><input type="checkbox" id="kr-confirm" checked disabled /> <span>每轮先报积分上限，我确认后再查询（强制开启）</span></label>' +
        '<div class="kr-runbar">' +
          '<label class="kr-field small"><span>轮次</span><select id="kr-round"><option value="1">第1轮 · 反查竞品词</option><option value="2">第2轮 · 补指标 + Top3</option><option value="3">第3轮 · 修正重拉</option></select></label>' +
          '<label class="kr-field small"><span>本轮上限 (credits)</span><input type="number" id="kr-cap" min="1" max="200" value="20" /></label>' +
          '<button class="btn primary" data-act="kr.run">申请执行本轮</button>' +
        '</div>' +
        warn('已执行轮次：' + (done.length ? done.map(function (n) { return '第' + n + '轮'; }).join('、') : '无') + (spentByRound ? '（' + spentByRound + '）' : '')) +
      '</section>';

    /* ---- 右上：MCP / 积分 / 平替 ---- */
    const quotaCard =
      '<section class="card kr-card">' +
        '<div class="card-head"><div><h2 class="card-title">数据源 · 积分 · 平替</h2>' +
        '<p class="card-sub">查询只扣西柚账户积分；平替导入不扣积分。</p></div>' + badge('只读', 'green') + '</div>' +
        '<div class="kr-kpis">' +
          '<div class="kr-kpi"><span>本轮上限</span><b id="kr-cap-show">待确认</b><small>执行前报备</small></div>' +
          '<div class="kr-kpi"><span>累计已花</span><b>' + (d.spentTotal || 0) + '</b><small>credits</small></div>' +
          '<div class="kr-kpi"><span>剩余点数</span><b>' + (remaining === undefined ? '—' : Number(remaining).toLocaleString('zh-CN')) + '</b><small>' + (weekly.remaining !== undefined ? '周额度 ' + (weekly.limit || 0) : (monthly.limit ? '月额度 ' + monthly.limit : '查询中')) + '</small></div>' +
        '</div>' +
        '<div class="kr-block"><div class="kr-block-title">当前 MCP · 西柚洞察</div>' +
          '<div class="kr-line"><code>get_asin_keywords</code><span>竞品流量词反查（D1）</span></div>' +
          '<div class="kr-line"><code>get_keyword_info</code><span>ABA 排名 / 搜索量 / 竞争度 / CTR / CVR / Top3（D2+D3）</span></div>' +
          '<div class="kr-line small">当前词池 ' + pool + ' 词 · 已扩竞品 ' + ((d.expandedAsins || []).length) + ' 个 · 月剩余 ' + (monthly.remaining === undefined ? '—' : Number(monthly.remaining).toLocaleString('zh-CN')) + '</div>' +
          '<button class="btn ghost btn-sm" data-act="kr.refresh">刷新额度与状态</button> ' +
          '<button class="btn btn-sm" data-act="kr.replay">原始报文离线重放（0 credits）</button>' +
        '</div>' +
        '<div class="kr-block"><div class="kr-block-title">平替方案（0 credits）</div>' +
          '<div class="kr-alt"><span>Amazon Brand Analytics 官方导出</span><small>官方口径，需人工下载 CSV</small></div>' +
          '<div class="kr-alt"><span>广告后台搜索词报告</span><small>用于点击 / 转化参考</small></div>' +
          '<div class="kr-alt"><span>手工词表 CSV</span><small>本地导入，零外部依赖</small></div>' +
          '<div class="kr-import">' +
            '<input type="file" id="kr-csv-file" accept=".csv,text/csv" />' +
            '<button class="btn btn-sm" data-act="kr.csvImport">导入 CSV（0 credits）</button>' +
          '</div>' +
          '<div class="kr-line small" id="kr-import-note">' + (K.csvName ? ('已选择：' + App.esc(K.csvName) + '（' + K.csvText.length + ' 字符）') : '支持表头：关键词 / keyword / search term / 搜索量 / 竞争度 / 点击率 / 转化率 / ABA排名 / Top3竞品') + '</div>' +
        '</div>' +
      '</section>';

    /* ---- 下方：输出与导出 ---- */
    const covLine = ['abaRank', 'searchVolume', 'competition', 'cvr', 'topCompetitors'].map(function (k) {
      const label = { abaRank: 'ABA排名', searchVolume: '周搜索量', competition: '竞争难度', cvr: 'CVR', topCompetitors: 'Top3 ASIN' }[k];
      return label + ' ' + (cov[k] || 0) + '/' + pool;
    }).join('　') + '　CTR有来源 ' + (cov.ctr || 0) + '/' + pool + '（无曝光量字段）';

    const sample = (d.sampleRows || []).map(function (p) {
      return '<tr><td>' + App.esc(p.keyword || '') + '</td><td>' + App.esc(p.keywordZh || '待补') + '</td>' +
        '<td>' + badge(p.category || '待定', (p.category === '核心词' ? 'purple' : '')) + '</td>' +
        '<td>' + App.esc(p.abaRank === undefined ? '待补' : p.abaRank) + '</td>' +
        '<td>' + App.esc(p.searchVolume === undefined ? '待补' : p.searchVolume) + '</td>' +
        '<td>' + App.esc(p.competition || '待补') + '</td>' +
        '<td>' + App.esc(p.ctr === undefined ? '待补' : p.ctr) + '</td>' +
        '<td>' + App.esc(p.cvr === undefined ? '待补' : p.cvr) + '</td>' +
        '<td>' + App.esc((p.topCompetitors || []).join(' / ') || '待补') + '</td>' +
        '<td>' + App.esc((p.topClickShares || []).join(' / ') || '待补') + '</td>' +
        '<td>' + App.esc((p.topConversionShares || []).join(' / ') || '待补') + '</td>' +
        '<td>' + App.esc((p.reportFrom && p.reportTo) ? (p.reportFrom + '~' + p.reportTo) : '待补') + '</td></tr>';
    }).join('');

    const exportBtns = files.map(function (f) {
      const on = f.exists ? '' : ' disabled';
      return '<button class="btn btn-sm' + (f.name === 'report.html' ? ' primary' : '') + '" data-act="kr.export" data-file="' + App.esc(f.name) + '"' + on + '>' +
        App.esc(FILE_LABEL[f.name] || f.name) + '</button>';
    }).join('');

    const ledger = (d.ledger || []).slice(0, 6).map(function (x) {
      return '<tr><td>' + App.date(x.at) + '</td><td>' + App.esc(x.round === 'csv' ? 'CSV导入' : ('第' + x.round + '轮')) + '</td>' +
        '<td><code>' + App.esc(x.tool) + '</code></td><td>' + App.esc(x.cost || 0) + '</td>' +
        '<td>' + badge(x.ok ? '成功' : '失败', x.ok ? 'green' : 'red') + '</td></tr>';
    }).join('');

    const outputCard =
      '<section class="card kr-card">' +
        '<div class="card-head"><div><h2 class="card-title">输出 · 词库与交付物</h2>' +
        '<p class="card-sub">缺值显示「待补」，不用 0 或估算填充；规则为推断项需人工复核。</p></div>' +
        '<div class="kr-exports">' + exportBtns + '<button class="btn btn-sm" data-act="kr.rows">查看全部词</button></div></div>' +
        '<div class="kr-summary">' +
          '<div><span>词池规模</span><b>' + pool + '</b></div>' +
          '<div><span>指标完整度</span><b>' + covLine.split('　')[0] + '</b></div>' +
          '<div><span>字段覆盖</span><small>' + App.esc(covLine) + '</small></div>' +
        '</div>' +
        '<div class="kr-table-wrap"><table class="table kr-table"><thead><tr>' +
        '<th>关键词</th><th>中文</th><th>分类</th><th>ABA排名</th><th>周搜索量</th><th>竞争难度</th><th>CTR</th><th>CVR</th><th>ABA前3ASIN</th><th>前3点击份额</th><th>前3转化份额</th><th>报告期</th>' +
        '</tr></thead><tbody>' + (sample || '<tr><td colspan="12" class="empty">暂无词库，请先执行第1轮或导入 CSV</td></tr>') + '</tbody></table></div>' +
        '<div class="kr-footnote">' + App.esc(d.source || '') + '　|　' + (d.replay && d.replay.reportFrom ? ('ABA报告期 ' + d.replay.reportFrom + ' ~ ' + d.replay.reportTo + '　|　') : '') +
        App.esc(d.ruleStatus || '') + '　|　' + App.esc(d.rawSampleNote || '') + '</div>' +
      '</section>';

    const ledgerCard =
      '<section class="card kr-card">' +
        '<div class="card-head"><div><h2 class="card-title">积分账本 · 调用明细</h2><p class="card-sub">每轮实际花费按接口返回如实记录。</p></div></div>' +
        '<div class="kr-table-wrap"><table class="table kr-table"><thead><tr><th>时间</th><th>轮次</th><th>接口 / 来源</th><th>花费</th><th>结果</th></tr></thead>' +
        '<tbody>' + (ledger || '<tr><td colspan="5" class="empty">暂无调用记录</td></tr>') + '</tbody></table></div>' +
      '</section>';

    return '<div class="page-head"><div><h1 class="page-title">新品关键词调研</h1>' +
      '<p class="page-desc">新品启动环节 · 竞品反查 → ABA 指标 → 相关性判定 → 词库交付。逐轮报备积分，确认后执行。</p></div>' +
      badge('真实数据', 'green') + '</div>' +
      '<div class="kr-grid">' + inputCard + quotaCard + '</div>' +
      '<div class="kr-stack">' + outputCard + ledgerCard + '</div>';
  }

  w.Views['keyword-research'] = function () {
    if (!K.data) return '<div class="page-head"><div><h1 class="page-title">新品关键词调研</h1>' +
      '<p class="page-desc">新品启动环节 · 竞品反查 → ABA 指标 → 相关性判定 → 词库交付。</p></div></div>' +
      '<div class="card"><div class="loading-block">正在加载真实调研状态…</div></div>';
    return render(K.data);
  };

  async function loadAll() {
    K.loading = true;
    const r = await App.call('keyword-research.state', {});
    if (r.ok) {
      K.data = r;
      K.data.sampleRows = (K.data.sampleRows || (r.rows || [])).slice(0, 12);
    }
    const q = await App.call('keyword-research.quota', {});
    if (q.ok) K.quota = q.quota;
    K.loading = false;
    App.render();
  }
  async function loadRows() {
    const r = await App.call('keyword-research.rows', {});
    if (!r.ok) return;
    K.allRows = r.rows || [];
    const body = '<div class="kr-table-wrap" style="max-height:62vh;overflow:auto"><table class="table kr-table"><thead><tr>' +
      '<th>关键词</th><th>中文</th><th>分类</th><th>ABA</th><th>周搜索量</th><th>竞争难度</th><th>CTR</th><th>CVR</th><th>前3ASIN</th><th>点击份额</th><th>转化份额</th><th>报告期</th>' +
      '</tr></thead><tbody>' + K.allRows.map(function (p) {
        return '<tr><td>' + App.esc(p.keyword || '') + '</td><td>' + App.esc(p.keywordZh || '待补') + '</td>' +
          '<td>' + App.esc(p.category || '待定') + '</td><td>' + App.esc(p.abaRank === undefined ? '待补' : p.abaRank) + '</td>' +
          '<td>' + App.esc(p.searchVolume === undefined ? '待补' : p.searchVolume) + '</td><td>' + App.esc(p.competition || '待补') + '</td>' +
          '<td>' + App.esc(p.ctr === undefined ? '待补' : p.ctr) + '</td><td>' + App.esc(p.cvr === undefined ? '待补' : p.cvr) + '</td>' +
          '<td>' + App.esc((p.topCompetitors || []).join(' / ') || '待补') + '</td>' +
          '<td>' + App.esc((p.topClickShares || []).join(' / ') || '待补') + '</td>' +
          '<td>' + App.esc((p.topConversionShares || []).join(' / ') || '待补') + '</td>' +
          '<td>' + App.esc((p.reportFrom && p.reportTo) ? (p.reportFrom + '~' + p.reportTo) : '待补') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    App.modal({ title: '全部词库（' + K.allRows.length + ' 词）', body: body, cls: 'wide' });
  }

  w.Views.bind['keyword-research'] = function () {
    const file = document.getElementById('kr-csv-file');
    if (file) file.addEventListener('change', function () {
      const f = file.files && file.files[0];
      if (!f) return;
      K.csvName = f.name; K.csvText = '';
      const reader = new FileReader();
      reader.onload = function () { K.csvText = String(reader.result || ''); App.toast('已选择 ' + f.name + '，点击导入即可（0 credits）', 'ok'); App.render(); };
      reader.readAsText(f, 'UTF-8');
    });
    if (!K.data && !K.loading) loadAll();
  };

  const A = w.Views.actions['keyword-research'] = {};
  A.refresh = function () { loadAll(); };
  A.replay = async function () {
    App.toast('正在用已落盘的原始报文重新解析（0 credits）…');
    const r = await App.call('keyword-research.replay', { file: 'round2_keyword_info.json' });
    if (!r.ok) return App.toast(r.error || '重放失败', 'error');
    App.toast('离线重放完成：' + r.result.rows + ' 行，新增 0 credits', 'ok');
    K.data = null; K.quota = null;
    await loadAll();
  };
  A.rows = function () { loadRows(); };
  A.csvImport = async function () {
    if (!K.csvText) return App.toast('请先选择 CSV 文件', 'error');
    App.toast('正在导入 CSV（不消耗积分）…');
    const r = await App.call('keyword-research.importCsv', { text: K.csvText });
    if (!r.ok) return App.toast(r.error, 'error');
    App.toast('CSV 导入完成：新增 ' + r.added + ' 词，更新 ' + r.updated + ' 词，0 credits', 'ok');
    K.csvText = ''; K.csvName = '';
    await loadAll();
  };
  A.run = function (ds, el) {
    const round = document.getElementById('kr-round') ? document.getElementById('kr-round').value : '1';
    const cap = document.getElementById('kr-cap') ? Number(document.getElementById('kr-cap').value) : 0;
    if (!isFinite(cap) || cap < 1 || cap > 200) return App.toast('积分上限须为 1~200 的数字', 'error');
    const spent = (K.data && K.data.spentTotal) || 0;
    const body = '<div class="kr-confirm">' +
      '<div class="kr-confirm-row"><span>执行轮次</span><b>第 ' + round + ' 轮</b></div>' +
      '<div class="kr-confirm-row"><span>积分硬上限</span><b class="kr-hot">' + cap + ' credits</b></div>' +
      '<div class="kr-confirm-row"><span>当前累计已花</span><b>' + spent + ' credits</b></div>' +
      '<div class="kr-confirm-row"><span>调用接口</span><b>' + (round === '1' ? 'get_asin_keywords（竞品反查）' : 'get_keyword_info + get_asin_keywords（指标 / Top3 扩词）') + '</b></div>' +
      '</div>' + warn('达到上限后立即停止后续调用；查完按接口实际返回报账，超支会如实标注。');
    App.modal({
      title: '第 ' + round + ' 轮 · 积分预算确认',
      body: body,
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="kr.run.confirm" data-round="' + round + '" data-cap="' + cap + '">确认执行，上限 ' + cap + ' credits</button>'
    });
  };
  A['run.confirm'] = async function (ds) {
    App.closeModal();
    const round = Number(ds.round), cap = Number(ds.cap);
    const val = function (id) { const el = document.getElementById(id); return el ? el.value : undefined; };
    const input = { asin: val('kr-asin'), site: val('kr-site'), product: val('kr-product') };
    App.toast('第 ' + round + ' 轮开始，硬上限 ' + cap + ' credits…');
    const r = await App.call('keyword-research.run', { round, cap, input });
    if (!r.ok) return App.toast(r.error || '执行失败', 'error');
    const res = r.result || {};
    App.toast('第 ' + round + ' 轮完成：实际花费 ' + (res.spent || 0) + ' credits，词池 ' + (res.poolSize || 0) + ' 词', 'ok');
    K.data = null; K.quota = null;
    await loadAll();
  };
  A.export = async function (ds) {
    const r = await App.call('keyword-research.export', { file: ds.file });
    if (!r.ok) return App.toast(r.error, 'error');
    const isHtml = /\.html$/i.test(r.file);
    const blob = new Blob([r.content], { type: r.mime || (isHtml ? 'text/html; charset=utf-8' : 'text/csv; charset=utf-8') });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = r.file;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(a.href);
    App.toast('已导出 ' + r.file, 'ok');
  };
})(window);
