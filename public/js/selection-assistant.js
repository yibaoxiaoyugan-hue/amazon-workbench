/* 选品助手（按用户文档重建 · 六页签）
 *
 * 商机发现｜候选产品池｜市场调研｜产品对比｜选品决策｜选品策略
 *
 * 设计约定（来自用户文档）：
 *   - 顶部：站点 / 企业 / 选品任务 / 数据来源 / 历史记录
 *   - 右侧：可收缩 Agent，能读取并操作中间工作区
 *   - 数据要标来源：🟢来源数据 🔵程序计算 🟣AI推断 ⚪待补充
 *   - 首屏优先查本地数据，外部接口放后台；单接口失败不影响其他模块
 */
(function (w) {
  'use strict';
  /* 防御：core.js 若因故未执行完，w.Views 可能是 undefined，
     直接取会导致整段脚本中断、页面显示"模块建设中"。这里自己兜底。 */
  w.Views = w.Views || {};
  w.Views.bind = w.Views.bind || {};
  w.Views.actions = w.Views.actions || {};
  const App = w.App || {};
  const Views = w.Views;
  Views.actions.selAssist = Views.actions.selAssist || {};
  const L = Views.actions.selAssist;

  const TABS = [
    { key: 'discover', name: '商机发现', icon: '◈', desc: '八种选品模式，找到值得研究的商机' },
    { key: 'pool', name: '候选产品池', icon: '▤', desc: '收藏、分组、跟进、持续监控' },
    { key: 'research', name: '市场调研', icon: '◔', desc: '需求、竞争、流量、VOC 七大模块' },
    { key: 'compare', name: '产品对比', icon: '⧉', desc: '多产品横向对比与雷达图' },
    { key: 'decision', name: '选品决策', icon: '⚖', desc: '利润、风险、可行性、立项审批' },
    { key: 'strategy', name: '选品策略', icon: '⚙', desc: '企业画像、评分模型、自动化任务' }
  ];

  /* 八种模式与 Skill 的对应关系（Routing.json 里是同一套 key，仅命名不同） */
  const MODE_SKILL = {
    growth: 'growth-product-selection',
    blueOcean: 'blue-ocean-selection',
    newProduct: 'new-product-selection',
    keyword: 'keyword-selection',
    competitorStore: 'competitor-store-selection',
    reviewFix: 'review-opportunity-selection',
    supplyChain: 'supply-chain-selection',
    lineExtend: 'product-line-extension'
  };

  const S = {
    boot: null, overview: null, loading: false, tab: 'discover',
    skills: null, skillOpen: '', skillLib: false, skillDetail: null,
    collabOpen: false, collab: null, collabFilter: '', collabScan: null, collabHandoff: null,
    /* 商机发现 */
    mode: '', filters: {}, task: null, running: false, view: 'list',
    stepOpen: {}, /* 展开的执行步骤 */
    /* 候选池 */
    pool: null, poolStatus: '全部', poolType: '', poolQ: '', candOpen: '', poolFocus: '', profitInput: null,
    /* 其他页 */
    research: null, compareIds: [], compare: null, decision: null, strategy: null,
    /* 顶部 */
    marketplace: 'JP',
    selected: {},      /* 选中的结果 ASIN */
    toast: ''
  };

  function esc(x) { return App.esc(x); }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function num(x) { const n = Number(x); return isFinite(n) ? n : 0; }
  function fmt(n) { return String(Math.round(num(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function money(n, cur) { return (cur === 'JPY' || !cur ? '¥' : cur + ' ') + fmt(n); }

  /* 数据来源标记：让运营一眼看出哪些是算的、哪些是缺的 */
  function originTag(o) {
    const M = {
      source: ['🟢', '来源数据', 'src'],
      calc: ['🔵', '程序计算', 'calc'],
      ai: ['🟣', 'AI 推断', 'ai'],
      missing: ['⚪', '待补充', 'miss'],
      demo: ['🟡', '演示数据', 'demo']
    };
    const h = M[o] || M.missing;
    return '<i class="sa-origin ' + h[2] + '" title="' + h[1] + '">' + h[0] + ' ' + h[1] + '</i>';
  }

  /* ================= 页面骨架 ================= */
  w.Views.selAssist = function () {
    if (!S.overview) return shell('<div class="sa-loading">正在读取选品数据…</div>');
    return shell(body());
  };

  function shell(inner) {
    const o = S.overview || {};
    return '<div class="sa-page">' +
      topBar() + tabBar() +
      '<div class="sa-body" id="saBody">' + inner + '</div>' +
      '</div>';
  }

  /* 顶部：站点 / 数据来源 / 历史记录 */
  function topBar() {
    const o = S.overview || {};
    const srcs = arr(o.sources);
    const notReady = srcs.filter(function (x) { return !x.ready; });
    return '<div class="sa-top">' +
      '<div class="sa-top-l"><h1 class="sa-title">选品助手</h1>' +
      '<p class="sa-sub">' + esc((TABS.find(function (t) { return t.key === S.tab; }) || {}).desc || '') + '</p></div>' +
      '<div class="sa-top-r">' +
      '<select class="input sa-market" data-act="sa.market">' +
        ['JP', 'US', 'UK', 'DE'].map(function (m) {
          return '<option value="' + m + '"' + (S.marketplace === m ? ' selected' : '') + '>' + m + ' 站</option>';
        }).join('') + '</select>' +
      '<button class="sa-srcbtn' + (notReady.length ? ' warn' : '') + '" data-act="sa.sources">' +
        '数据来源 ' + (srcs.length - notReady.length) + '/' + srcs.length +
        (notReady.length ? ' ⚠' : '') + '</button>' +
      '<button class="btn sm" data-act="sa.collab"' + (S.collabOpen ? ' style="background:#6C5CE7;color:#fff;border-color:#6C5CE7"' : '') + '>协作 ' +
        (S.collab && arr(S.collab.rows).length ? '<b>' + arr(S.collab.rows).length + '</b>' : '') + '</button>' +
      '<button class="btn sm" data-act="sa.skilllib">Skill 库 ' +
        (S.skills ? '<b>' + arr(S.skills.skills).length + '</b>' : '') + '</button>' +
      '<button class="btn sm" data-act="sa.history">历史任务</button>' +
      '</div></div>';
  }

  function tabBar() {
    return '<div class="sa-tabs">' + TABS.map(function (t) {
      return '<button class="sa-tab' + (S.tab === t.key ? ' on' : '') + '" data-act="sa.tab" data-k="' + t.key + '">' +
        '<i>' + t.icon + '</i><span>' + esc(t.name) + '</span></button>';
    }).join('') + '</div>';
  }

  function body() {
    if (S.collabOpen) return collabView();
    if (S.skillLib) return skillLibView();
    switch (S.tab) {
      case 'discover': return discoverView();
      case 'pool': return poolView();
      case 'research': return researchView();
      case 'compare': return compareView();
      case 'decision': return decisionView();
      case 'strategy': return strategyView();
      default: return '';
    }
  }

  /* ================= 跨 Agent 协作 ================= */
  function collabView() {
    const d = S.collab;
    if (!d) return '<div class="sa-card"><div class="sa-loading">正在读取协作任务…</div></div>';
    const c = d.counts || {};
    return '<div class="sa-collab-top">' +
      '<button class="btn primary sm" data-act="sa.collab.scan">⚡ 扫描可联动事项</button>' +
      '<span class="sa-collab-hint">选品发现的事，自动交给供应链/Listing/广告去做，不用人手动转达</span>' +
      '</div>' +
      (S.collabScan ? collabScanPanel() : '') +
      '<div class="sa-poolstat sa-collabstat">' +
      [['全部', c.total], ['待接收', c.pending], ['已接收', c.accepted],
        ['已完成', c.done], ['失败', c.failed], ['已拒绝', c.rejected]].map(function (x) {
        const k = x[0] === '全部' ? '' : x[0];
        const on = (S.collabFilter || '') === k;
        return '<button class="sa-pstat' + (on ? ' on' : '') + '" data-act="sa.collab.filter" data-k="' + k + '">' +
          '<span>' + x[0] + '</span><b>' + (x[1] || 0) + '</b></button>';
      }).join('') + '</div>' +
      collabList(d) + collabFlowPanel(d);
  }

  function collabScanPanel() {
    const sc = S.collabScan;
    const ops = arr(sc.opportunities);
    if (!ops.length) {
      return '<div class="sa-card"><div class="sa-card-h"><b>扫描结果</b>' +
        '<button class="sa-link" data-act="sa.collab.closescan">关闭</button></div>' +
        '<div class="sa-empty-sm">' + esc(sc.summary || '没有可联动事项') + '</div></div>';
    }
    return '<div class="sa-card"><div class="sa-card-h"><b>扫描到 ' + ops.length + ' 个可联动事项</b>' +
      '<span>点一下即可发起，不会自动执行</span>' +
      '<button class="sa-link" data-act="sa.collab.closescan">关闭</button></div>' +
      '<div class="sa-ops">' + ops.map(function (o, i) {
        const tone = o.level === 'red' ? 'none' : 'part';
        return '<div class="sa-op ' + tone + '">' +
          '<div class="sa-op-h"><i>' + (o.level === 'red' ? '🔴' : '🟠') + '</i>' +
          '<b>' + esc(o.title) + '</b></div>' +
          '<p>' + esc(o.detail) + '</p>' +
          '<button class="btn sm" data-act="sa.collab.act" data-i="' + i + '">' + esc(o.action) + '</button>' +
          '</div>';
      }).join('') + '</div></div>';
  }

  function collabList(d) {
    let rows = arr(d.rows);
    const f = S.collabFilter || '';
    if (f) rows = rows.filter(function (x) {
      const label = { pending: '待接收', accepted: '已接收', done: '已完成', failed: '失败', rejected: '已拒绝' }[x.status];
      return label === f;
    });
    if (!rows.length) {
      return '<div class="sa-card"><div class="sa-empty">还没有协作任务' +
        '<div class="hint">在「选品决策」里点「同意立项」后发起协同，或点上面的扫描按钮</div></div></div>';
    }
    const tone = { pending: 'gray', accepted: 'blue', done: 'green', failed: 'red', rejected: 'orange' };
    const label = { pending: '待接收', accepted: '已接收', done: '已完成', failed: '失败', rejected: '已拒绝' };
    return '<div class="sa-card sa-table-card"><div class="sa-card-h"><b>协作任务</b>' +
      '<span>' + rows.length + ' 条</span></div>' +
      '<div class="sa-tr sa-th sa-tr-hof">' +
      '<span class="sa-td">发起方</span><span class="sa-td">接收方</span>' +
      '<span class="sa-td sa-td-wide">事项</span><span class="sa-td">对象</span>' +
      '<span class="sa-td">状态</span><span class="sa-td">时间</span>' +
      '<span class="sa-td">操作</span></div>' +
      rows.map(function (h) {
        return '<div class="sa-tr sa-row sa-tr-hof">' +
          '<span class="sa-td">' + esc(h.fromName) + '</span>' +
          '<span class="sa-td"><b>' + esc(h.toName) + '</b></span>' +
          '<span class="sa-td sa-td-wide">' + esc((h.payload || {}).label || h.type) +
          (arr(h.require).length ? '<em class="sa-req-small">缺 ' + esc(h.require.join('、')) + '</em>' : '') + '</span>' +
          '<span class="sa-td sa-td-sm">' + esc(h.subjectName) + '</span>' +
          '<span class="sa-td"><i class="sp-tag ' + (tone[h.status] || 'gray') + '">' +
          (label[h.status] || h.status) + '</i></span>' +
          '<span class="sa-td sa-td-sm">' + esc(String(h.at || '').slice(5, 16).replace('T', ' ')) + '</span>' +
          '<span class="sa-td">' +
          (h.status === 'pending'
            ? '<button class="sa-mini" data-act="sa.collab.do" data-k="' + esc(h.id) + '" data-a="accept">接收</button>' +
              '<button class="sa-mini" data-act="sa.collab.do" data-k="' + esc(h.id) + '" data-a="reject">拒绝</button>'
            : (h.status === 'accepted'
              ? '<button class="sa-mini" data-act="sa.collab.do" data-k="' + esc(h.id) + '" data-a="done">完成</button>'
              : '<button class="sa-mini" data-act="sa.collab.open" data-k="' + esc(h.id) + '">详情</button>')) +
          '</span></div>';
      }).join('') + '</div>' + collabDetail();
  }

  function collabDetail() {
    const h = S.collabHandoff;
    if (!h || !h.ok) return '';
    const x = h.handoff;
    return '<div class="sa-mask" data-act="sa.collab.closedetail"></div>' +
      '<div class="sa-drawer"><div class="sa-dr-h"><b>' + esc(x.fromName) + ' → ' + esc(x.toName) + '</b>' +
      '<button class="sa-dr-x" data-act="sa.collab.closedetail">✕</button></div>' +
      '<div class="sa-dr-body">' +
      '<div class="sa-dr-sec"><div class="sa-dr-t">交接内容</div>' +
      drRow('事项', (x.payload || {}).label || x.type) +
      drRow('对象', x.subjectName || '—') +
      drRow('产出要求', (x.payload || {}).out || '—') +
      drRow('状态', ({ pending: '待接收', accepted: '已接收', done: '已完成', failed: '失败', rejected: '已拒绝' })[x.status] || x.status) +
      (arr(x.require).length ? drRow('前置缺口', x.require.join('、')) : '') +
      '</div>' +
      '<div class="sa-dr-sec"><div class="sa-dr-t">交接数据</div>' +
      '<pre class="sa-pre">' + esc(JSON.stringify((x.payload || {}).data || {}, null, 1)) + '</pre></div>' +
      (x.result ? '<div class="sa-dr-sec"><div class="sa-dr-t">下游结果</div>' +
        '<pre class="sa-pre">' + esc(JSON.stringify(x.result, null, 1)) + '</pre></div>' : '') +
      '<div class="sa-dr-sec"><div class="sa-dr-t">协作日志</div>' +
      '<div class="sa-timeline">' + arr(x.log).map(function (l) {
        return '<div class="sa-tl-item"><span class="sa-tl-dot"></span><div class="sa-tl-b">' +
          '<em>' + esc(String(l.at).slice(5, 16).replace('T', ' ')) + ' · ' + esc(l.actor) + '</em>' +
          '<p>' + esc(l.text) + '</p></div></div>';
      }).join('') + '</div></div>' +
      '</div></div>';
  }

  function collabFlowPanel(d) {
    return '<div class="sa-card"><div class="sa-card-h"><b>预置协作链路</b>' +
      '<span>点击「发起」需要先有对应状态的候选产品</span></div>' +
      '<div class="sa-flows">' + arr(d.flows).map(function (f) {
        return '<div class="sa-flow">' +
          '<div class="sa-flow-h"><b>' + esc(f.name) + '</b></div>' +
          '<p>' + esc(f.desc) + '</p>' +
          '<div class="sa-flow-steps">' + f.steps.map(function (s, i) {
            return (i ? '<i class="sa-flow-arrow">→</i>' : '') +
              '<span class="sa-flow-step"><b>' + esc(s.toName) + '</b><em>' + esc(s.label) + '</em></span>';
          }).join('') + '</div>' +
          '<button class="btn sm" data-act="sa.collab.runflow" data-k="' + esc(f.key) + '">发起</button>' +
          '</div>';
      }).join('') + '</div></div>';
  }

  /* ================= Skill 库 ================= */
  function skillLibView() {
    const d = S.skills;
    if (!d) return '<div class="sa-card"><div class="sa-loading">正在读取 Skill…</div></div>';
    const core = arr(d.skills).filter(function (x) { return x.group === 'core'; });
    const common = arr(d.skills).filter(function (x) { return x.group === 'common'; });
    return '<div class="sa-card"><div class="sa-card-h"><b>选品 Skill 库</b>' +
      '<span>' + core.length + ' 个核心选品 + ' + common.length + ' 个通用分析</span>' +
      '<button class="sa-link" data-act="sa.skilllib.close">返回工作区</button></div>' +
      '<div class="sa-skilb-intro">每个 Skill 都规定了适用场景、必要输入、调用工具、执行步骤、' +
      '数据规则、计算公式、缺失处理与 JSON 输出格式。Agent 按当前页面与意图选用，' +
      '不会把所有 Skill 串行跑一遍。</div>' +
      skillGroup('核心选品 Skill', core) +
      skillGroup('通用分析与决策 Skill', common) +
      '</div>' +
      (S.skillOpen ? skillDetailCard() : '') +
      skillPageMap(d);
  }

  function skillGroup(title, list) {
    return '<div class="sa-skg"><div class="sa-skg-t">' + esc(title) + '</div>' +
      '<div class="sa-skg-grid">' + list.map(function (s) {
        return '<button class="sa-skc' + (S.skillOpen === s.key ? ' on' : '') +
          '" data-act="sa.skill" data-k="' + esc(s.key) + '">' +
          '<i>' + s.icon + '</i><b>' + esc(s.label) + '</b>' +
          '<em>' + (s.stepCount ? s.stepCount + ' 步' : '') + '</em></button>';
      }).join('') + '</div></div>';
  }

  function skillDetailCard() {
    const d = S.skillDetail;
    if (!d || !d.ok) return '<div class="sa-card"><div class="sa-loading">读取中…</div></div>';
    const s = d.skill;
    const rt = d.route || {};
    return '<div class="sa-card sa-skd"><div class="sa-card-h">' +
      '<b>' + s.icon + ' ' + esc(s.label) + '</b><span>' + esc(s.key) + '</span>' +
      '<button class="sa-link" data-act="sa.skill.close">收起</button></div>' +
      '<div class="sa-skd-body">' +
      '<div class="sa-skd-desc">' + esc(s.description) + '</div>' +
      (rt.trigger ? '<div class="sa-skd-sec"><div class="sa-skd-t">触发条件</div><p>' + esc(rt.trigger) + '</p></div>' : '') +
      (rt.inputs ? '<div class="sa-skd-sec"><div class="sa-skd-t">必要输入</div><p>' + esc(rt.inputs) + '</p></div>' : '') +
      (arr(rt.capability_hints).length ? '<div class="sa-skd-sec"><div class="sa-skd-t">建议调用</div>' +
        '<div class="sa-skd-tags">' + arr(rt.capability_hints).map(function (x) {
          return '<i>' + esc(x) + '</i>';
        }).join('') + '</div></div>' : '') +
      (rt.result_fields ? '<div class="sa-skd-sec"><div class="sa-skd-t">结果字段</div><p>' + esc(rt.result_fields) + '</p></div>' : '') +
      (arr(rt.next_options).length ? '<div class="sa-skd-sec"><div class="sa-skd-t">下游 Skill</div>' +
        '<div class="sa-skd-tags">' + arr(rt.next_options).map(function (x) {
          return '<i>' + esc(S.skills ? (arr(S.skills.skills).find(function (y) { return y.key === x; }) || {}).label || x : x) + '</i>';
        }).join('') + '</div></div>' : '') +
      '<div class="sa-skd-sec"><div class="sa-skd-t">执行规则（摘自 SKILL.md）</div>' +
      arr(s.sections).filter(function (x) { return /执行|取数|范围|交付|输出/.test(x.title); }).map(function (x) {
        return '<div class="sa-skd-block"><b>' + esc(x.title) + '</b><pre>' + esc(x.body.slice(0, 600)) + '</pre></div>';
      }).join('') + '</div>' +
      (s.acceptance ? '<div class="sa-skd-sec"><div class="sa-skd-t">自检用例</div><p>' + esc(s.acceptance) + '</p></div>' : '') +
      '</div></div>';
  }

  function skillPageMap(d) {
    return '<div class="sa-card"><div class="sa-card-h"><b>页面与 Skill 绑定</b>' +
      '<span>按当前页面决定 Agent 能用哪些能力</span></div>' +
      '<div class="sa-pagemap">' + arr(d.pages).map(function (p) {
        return '<div class="sa-pm"><b>' + esc(p.page) + '</b><div class="sa-pm-sk">' +
          arr(p.skills).map(function (s) {
            return '<span>' + (s.icon || '') + ' ' + esc(s.label) + '</span>';
          }).join('') + '</div></div>';
      }).join('') + '</div></div>';
  }

  /* ================= 01 商机发现 ================= */
  function discoverView() {
    const o = S.overview;
    return '<div class="sa-kpis">' + arr(o.kpis).map(function (k) {
      return '<button class="sa-kpi' + (k.tone ? ' ' + k.tone : '') + '" data-act="sa.kpi" data-k="' + k.key + '">' +
        '<span>' + esc(k.label) + '</span><b>' + fmt(k.value) + '</b></button>';
    }).join('') + '</div>' +
      aiInputBox() + modeGrid() + (S.running || S.task ? execProgress() : '') + resultSection();
  }

  /* 第二部分：AI 自然语言选品 */
  function aiInputBox() {
    return '<div class="sa-ai-input">' +
      '<div class="sa-ai-h"><b>✦ 告诉我你想找什么产品</b>' +
      '<span>也可以上传产品资料、供应商报价单、竞品链接</span></div>' +
      '<textarea class="input sa-ai-ta" id="saAiText" rows="2" ' +
      'placeholder="例如：帮我找日本站摄影器材类目，售价 3000~8000 日元，上架 180 天以内，评分数低于 100，预估月销超过 300 件的新品"></textarea>' +
      '<div class="sa-ai-ops">' +
      '<button class="sa-quick" data-act="sa.quick" data-q="新黑马">帮我寻找新品黑马</button>' +
      '<button class="sa-quick" data-act="sa.quick" data-q="蓝海">寻找蓝海市场</button>' +
      '<button class="sa-quick" data-act="sa.quick" data-q="差评">分析竞品差评</button>' +
      '<button class="sa-quick" data-act="sa.quick" data-q="工厂">根据工厂资料选品</button>' +
      '<button class="btn primary sm sa-ai-go" data-act="sa.ai.run">开始分析</button>' +
      '</div></div>';
  }

  /* 第三部分：八种模式（两行四列） */
  function modeGrid() {
    const modes = arr(S.overview.modes);
    return '<div class="sa-modes">' + modes.map(function (m) {
      const on = S.mode === m.key;
      return '<button class="sa-mode' + (on ? ' on' : '') + '" data-act="sa.mode" data-k="' + m.key + '">' +
        '<div class="sa-mode-h"><i>' + m.icon + '</i><b>' + esc(m.name) + '</b>' +
        (m.priority ? '<em class="sa-mode-rec">建议先跑</em>' : '') + '</div>' +
        '<p>' + esc(m.goal) + '</p>' +
        '<span class="sa-mode-api">' + m.apis.length + ' 个接口' +
        (MODE_SKILL[m.key] ? ' · Skill' : '') + '</span>' +
        '</button>';
    }).join('') + '</div>' +
      (S.mode ? modeConfig() : '');
  }

  /* 选中模式后展开条件与运行按钮 */
  function modeConfig() {
    const m = arr(S.overview.modes).find(function (x) { return x.key === S.mode; });
    if (!m) return '';
    const f = S.filters || {};
    const field = function (inp) {
      const v = f[inp.k];
      if (inp.type === 'range') {
        const a = arr(v).length ? v : arr(inp.def);
        return '<div class="sa-cf"><label>' + esc(inp.label) + '</label>' +
          '<div class="sa-range"><input class="input" data-act="sa.f" data-k="' + inp.k + '" data-i="0" value="' +
          (a[0] === undefined ? '' : a[0]) + '" /><span>~</span>' +
          '<input class="input" data-act="sa.f" data-k="' + inp.k + '" data-i="1" value="' +
          (a[1] === undefined ? '' : a[1]) + '" /></div></div>';
      }
      if (inp.type === 'bool') {
        return '<div class="sa-cf"><label>' + esc(inp.label) + '</label>' +
          '<label class="sa-cb"><input type="checkbox" data-act="sa.f.bool" data-k="' + inp.k + '"' +
          (v === undefined ? (inp.def ? ' checked' : '') : (v ? ' checked' : '')) + ' /><span>启用</span></label></div>';
      }
      if (inp.type === 'select') {
        return '<div class="sa-cf"><label>' + esc(inp.label) + '</label>' +
          '<select class="input" data-act="sa.f" data-k="' + inp.k + '">' +
          arr(inp.options).map(function (o) {
            return '<option' + (v === o ? ' selected' : '') + '>' + esc(o) + '</option>';
          }).join('') + '</select></div>';
      }
      if (inp.type === 'file') {
        return '<div class="sa-cf"><label>' + esc(inp.label) + '</label>' +
          '<button class="btn sm" data-act="sa.file" data-k="' + inp.k + '">选择文件</button></div>';
      }
      return '<div class="sa-cf"><label>' + esc(inp.label) + (inp.required ? ' <i class="sa-req">*</i>' : '') + '</label>' +
        '<input class="input" data-act="sa.f" data-k="' + inp.k + '" value="' +
        (v === undefined ? (inp.def === undefined ? '' : inp.def) : v) + '" ' +
        'placeholder="' + (inp.def === undefined ? '' : inp.def) + '" /></div>';
    };
    return '<div class="sa-card sa-modecfg">' +
      '<div class="sa-card-h"><b>' + m.icon + ' ' + esc(m.name) + '</b>' +
      '<span>' + esc(m.rule) + '</span></div>' +
      (m.caveat ? '<div class="sa-caveat">⚠ ' + esc(m.caveat) + '</div>' : '') +
      '<div class="sa-cfgrid">' + arr(m.inputs).map(field).join('') + '</div>' +
      '<div class="sa-cfops">' +
      '<span class="sa-cfapilist">将调用：' + m.apis.slice(0, 4).join('、') +
      (m.apis.length > 4 ? ' 等 ' + m.apis.length + ' 个' : '') + '</span>' +
      '<button class="btn sm" data-act="sa.mode.reset">重置条件</button>' +
      '<button class="btn primary sm" data-act="sa.run"' + (S.running ? ' disabled' : '') + '>' +
      (S.running ? '执行中…' : '▶ 运行选品') + '</button>' +
      '</div></div>';
  }

  /* 第四部分：AI 执行进度（每步可展开） */
  function execProgress() {
    if (S.running && !S.task) {
      return '<div class="sa-card sa-exec"><div class="sa-card-h"><b>AI 执行进度</b></div>' +
        '<div class="sa-exec-loading">正在执行选品任务…</div></div>';
    }
    const t = S.task;
    if (!t) return '';
    const steps = arr(t.steps);
    return '<div class="sa-card sa-exec">' +
      '<div class="sa-card-h"><b>AI 执行进度</b>' +
      '<span>' + steps.length + ' 个节点</span>' +
      (t.dataSource === 'demo' ? '<span class="sa-demo-badge">演示数据</span>' : '') +
      '<button class="sa-link" data-act="sa.funnel">看筛选漏斗</button></div>' +
      '<div class="sa-steps">' + steps.map(function (s, i) {
        const open = S.stepOpen[s.key];
        return '<div class="sa-step' + (s.ok ? '' : ' fail') + (open ? ' open' : '') + '">' +
          '<button class="sa-step-h" data-act="sa.step" data-k="' + s.key + '">' +
          '<span class="sa-step-n">' + (s.ok ? '✓' : '✗') + '</span>' +
          '<b>' + esc(s.name) + '</b>' +
          (s.count !== null ? '<em>' + s.count + ' 个</em>' : '') +
          '<span class="sa-step-ms">' + s.ms + 'ms</span>' +
          '<span class="sa-step-arrow">' + (open ? '▾' : '▸') + '</span></button>' +
          (open ? '<div class="sa-step-d">' +
            (s.source ? '<div><span>数据来源</span><b>' + esc(s.source) + '</b></div>' : '') +
            (s.note ? '<div><span>说明</span><b>' + esc(s.note) + '</b></div>' : '') +
            (s.error ? '<div class="bad"><span>异常</span><b>' + esc(s.error) + '</b></div>' : '') +
            '</div>' : '') +
          '</div>';
      }).join('') + '</div>' +
      (t.dataSource === 'demo' ? '<div class="sa-caveat">当前结果基于演示数据（未配置卖家精灵 API）。' +
        '数字可用于体验流程，但不能作为真实市场判断依据。</div>' : '') +
      '</div>';
  }

  /* 第五部分：选品结果 */
  function resultSection() {
    const rows = arr(S.task && S.task.results);
    if (!S.task) return '';
    if (!rows.length) {
      return '<div class="sa-card"><div class="sa-empty">没有符合条件的产品<div class="hint">' +
        '可以放宽筛选条件再试，或换一个选品模式</div></div></div>';
    }
    const selN = Object.keys(S.selected).filter(function (k) { return S.selected[k]; }).length;
    const th = '<div class="sa-tr sa-th">' +
      '<span class="sa-td-ck"><input type="checkbox" data-act="sa.selAll"' +
      (selN && selN === rows.length ? ' checked' : '') + ' /></span>' +
      '<span class="sa-td sa-td-wide">产品</span>' +
      '<span class="sa-td sa-td-num">售价</span>' +
      '<span class="sa-td sa-td-num">月销估算</span>' +
      '<span class="sa-td sa-td-num">评分数</span>' +
      '<span class="sa-td sa-td-num">上架天数</span>' +
      '<span class="sa-td sa-td-num">增长率</span>' +
      '<span class="sa-td sa-td-num">机会评分</span>' +
      '<span class="sa-td">操作</span></div>';
    const body = rows.map(function (r, i) {
      const on = !!S.selected[r.asin];
      return '<div class="sa-tr sa-row' + (on ? ' on' : '') + '">' +
        '<span class="sa-td-ck"><input type="checkbox" data-act="sa.sel" data-k="' + esc(r.asin) + '"' +
        (on ? ' checked' : '') + ' /></span>' +
        '<span class="sa-td sa-td-wide"><b>' + esc(r.name || r.asin) + '</b>' +
        '<em>' + esc(r.asin) + ' · ' + esc(r.brand || '') + (r.variantCount > 1 ? ' · 合并 ' + r.variantCount + ' 个变体' : '') + '</em></span>' +
        '<span class="sa-td sa-td-num">' + (r.price === null ? '—' : money(r.price, r.currency)) + '</span>' +
        '<span class="sa-td sa-td-num">' + (r.monthlySales === null ? '—' : fmt(r.monthlySales)) + '</span>' +
        '<span class="sa-td sa-td-num">' + (r.ratingsCount === null ? '—' : fmt(r.ratingsCount)) + '</span>' +
        '<span class="sa-td sa-td-num">' + (r.listingDays === null ? '—' : r.listingDays) + '</span>' +
        '<span class="sa-td sa-td-num' + (num(r.growthRate) >= 20 ? ' good' : '') + '">' +
          (r.growthRate === null ? '—' : (num(r.growthRate) > 0 ? '+' : '') + r.growthRate + '%') + '</span>' +
        '<span class="sa-td sa-td-num"><i class="sa-score ' + gradeTone(r.grade) + '">' +
          (r.score === null ? '—' : r.score) + '</i>' +
          (r.completeness < 100 ? '<em class="sa-comp">完整度 ' + r.completeness + '%</em>' : '') + '</span>' +
        '<span class="sa-td"><button class="sa-mini" data-act="sa.detail" data-k="' + esc(r.asin) + '">详情</button></span>' +
        '</div>';
    }).join('');

    const bulk = '<div class="sa-bulk">' +
      '<span>共 <b>' + rows.length + '</b> 个结果' + (selN ? '，已选 <b>' + selN + '</b>' : '') + '</span>' +
      '<div class="sa-bulk-ops">' +
      '<button class="btn sm" data-act="sa.addPool"' + (selN ? '' : ' disabled') + '>加入候选池</button>' +
      '<button class="btn primary sm" data-act="sa.pushProject"' + (selN ? '' : ' disabled') +
      ' title="推送后在「选品项目」里认真评估可行性">推送项目</button>' +
      '<button class="btn sm" data-act="sa.compare"' + (selN >= 2 ? '' : ' disabled') + '>加入对比</button>' +
      '<button class="btn sm ghost" data-act="sa.export">导出</button>' +
      '</div></div>';

    return '<div class="sa-card sa-table-card">' +
      '<div class="sa-card-h"><b>选品结果</b><span>' + rows.length + ' 个</span>' +
      '<div class="sa-viewsw"><button class="' + (S.view === 'list' ? 'on' : '') + '" data-act="sa.view" data-k="list">列表</button>' +
      '<button class="' + (S.view === 'card' ? 'on' : '') + '" data-act="sa.view" data-k="card">卡片</button></div></div>' +
      (S.view === 'list'
        ? '<div class="sa-table">' + th + body + '</div>'
        : '<div class="sa-cards">' + rows.map(function (r) {
          return '<div class="sa-rcard">' +
            '<div class="sa-rc-h"><b>' + esc(r.name || r.asin) + '</b>' +
            '<i class="sa-score ' + gradeTone(r.grade) + '">' + (r.score === null ? '—' : r.score) + '</i></div>' +
            '<p class="sa-rc-asin">' + esc(r.asin) + '</p>' +
            '<div class="sa-rc-rows">' +
            '<span>售价 <b>' + (r.price === null ? '—' : money(r.price, r.currency)) + '</b></span>' +
            '<span>月销 <b>' + (r.monthlySales === null ? '—' : fmt(r.monthlySales)) + '</b></span>' +
            '<span>评分 <b>' + (r.ratingsCount === null ? '—' : r.ratingsCount) + '</b></span>' +
            '<span>上架 <b>' + (r.listingDays === null ? '—' : r.listingDays + '天') + '</b></span>' +
            '</div>' +
            '<p class="sa-rc-reason">' + esc(r.reason || '') + '</p>' +
            '<button class="sa-mini" data-act="sa.detail" data-k="' + esc(r.asin) + '">查看详情</button>' +
            '</div>';
        }).join('') + '</div>') +
      bulk + '</div>';
  }

  function gradeTone(g) {
    return ({ S: 'g-s', A: 'g-a', B: 'g-b', C: 'g-c', D: 'g-d' })[g] || 'g-c';
  }

  /* ================= 其余页签（下一步实现） ================= */
  /* ================= 02 候选产品池 ================= */
  const POOL_TYPES = [
    { key: '', label: '全部类型' },
    { key: 'product', label: '产品型' }, { key: 'market', label: '市场型' },
    { key: 'keyword', label: '关键词型' }, { key: 'demand', label: '需求型' },
    { key: 'supply', label: '供应链型' }
  ];

  function poolView() {
    const d = S.pool;
    if (!d) return '<div class="sa-card"><div class="sa-loading">正在读取候选池…</div></div>';
    const counts = d.counts || {};
    const stat = ['全部', '待调研', '调研中', '待决策', '持续观察', '已立项', '已淘汰'];
    return '<div class="sa-poolstat">' + stat.map(function (k) {
      const on = (S.poolStatus || '全部') === k;
      return '<button class="sa-pstat' + (on ? ' on' : '') + '" data-act="sa.pool.status" data-k="' + k + '">' +
        '<span>' + k + '</span><b>' + (counts[k] || 0) + '</b></button>';
    }).join('') + '</div>' +
      '<div class="sa-poolbar">' +
      '<select class="input" data-act="sa.pool.type">' + POOL_TYPES.map(function (t) {
        return '<option value="' + t.key + '"' + (S.poolType === t.key ? ' selected' : '') + '>' + t.label + '</option>';
      }).join('') + '</select>' +
      '<input class="input sa-poolq" placeholder="搜索名称 / ASIN / 备注" data-act="sa.pool.q" value="' + esc(S.poolQ || '') + '" />' +
      '<span class="sa-pooln">共 ' + arr(d.rows).length + ' 个</span>' +
      '<button class="btn sm" data-act="sa.pool.compare"' + (arr(d.rows).length >= 2 ? '' : ' disabled') + '>对比前 3 个</button>' +
      '</div>' + poolTable() + poolDrawer();
  }

  function poolTable() {
    const rows = arr(S.pool && S.pool.rows);
    if (!rows.length) {
      return '<div class="sa-card"><div class="sa-empty">候选池是空的' +
        '<div class="hint">去「商机发现」跑一次选品，勾选结果加入候选池；' +
        '或先放几个演示候选，看看调研/对比/决策长什么样</div>' +
        '<div class="sa-btnrow"><button class="btn primary sm" data-act="sa.pool.seed">放入 3 个演示候选</button></div>' +
        '</div></div>';
    }
    const th = '<div class="sa-tr sa-th sa-tr-pool">' +
      '<span class="sa-td sa-td-wide">候选项</span>' +
      '<span class="sa-td">类型</span>' +
      '<span class="sa-td sa-td-num">评分</span>' +
      '<span class="sa-td">状态</span>' +
      '<span class="sa-td">来源</span>' +
      '<span class="sa-td">负责人</span>' +
      '<span class="sa-td">加入时间</span>' +
      '<span class="sa-td">操作</span></div>';
    const body = rows.map(function (r) {
      const tone = { '待调研': 'gray', '调研中': 'purple', '待决策': 'orange',
        '持续观察': 'blue', '已立项': 'green', '已淘汰': 'red' }[r.status] || 'gray';
      return '<div class="sa-tr sa-row sa-tr-pool">' +
        '<span class="sa-td sa-td-wide"><b>' + esc(r.name) + '</b><em>' +
        esc(r.asin || '') + (r.site ? ' · ' + esc(r.site) : '') + '</em></span>' +
        '<span class="sa-td"><i class="sa-type">' + typeLabel(r.type) + '</i></span>' +
        '<span class="sa-td sa-td-num">' + (r.score === null || r.score === undefined ? '—' :
          '<i class="sa-score ' + gradeTone(r.grade) + '">' + r.score + '</i>') + '</span>' +
        '<span class="sa-td"><i class="sp-tag ' + tone + '">' + esc(r.status) + '</i></span>' +
        '<span class="sa-td sa-td-sm">' + esc(r.source || '') + '</span>' +
        '<span class="sa-td sa-td-sm">' + esc(r.owner || '未指派') + '</span>' +
        '<span class="sa-td sa-td-sm">' + esc(String(r.createdAt || '').slice(0, 10)) + '</span>' +
        '<span class="sa-td"><button class="sa-mini" data-act="sa.pool.open" data-k="' + esc(r.id) + '">详情</button></span>' +
        '</div>';
    }).join('');
    return '<div class="sa-card sa-table-card"><div class="sa-table">' + th + body + '</div></div>';
  }

  function typeLabel(t) {
    return ({ product: '产品', market: '市场', keyword: '关键词', demand: '需求', supply: '供应链' })[t] || '产品';
  }

  /* 详情抽屉：档案 + 操作记录 + 监控规则 */
  function poolDrawer() {
    const id = S.candOpen;
    if (!id) return '';
    const r = arr(S.pool && S.pool.rows).find(function (x) { return x.id === id; });
    if (!r) return '';
    const logs = arr(r.logs);
    const m = r.monitor || {};
    return '<div class="sa-mask" data-act="sa.pool.close"></div>' +
      '<div class="sa-drawer"><div class="sa-dr-h"><b>' + esc(r.name) + '</b>' +
      '<button class="sa-dr-x" data-act="sa.pool.close">✕</button></div>' +
      '<div class="sa-dr-body">' +
      '<div class="sa-dr-sec"><div class="sa-dr-t">档案</div>' +
      drRow('类型', typeLabel(r.type)) +
      drRow('ASIN', r.asin || '—') +
      drRow('站点', r.site || '—') +
      drRow('来源', r.source || '—') +
      drRow('机会评分', r.score === null || r.score === undefined ? '—' : (r.score + ' 分 / ' + (r.grade || ''))) +
      drRow('售价', r.price === null || r.price === undefined ? '—' : '¥' + r.price) +
      drRow('月销', r.monthlySales === null || r.monthlySales === undefined ? '—' : r.monthlySales + ' 件') +
      drRow('增长率', r.growthRate === null || r.growthRate === undefined ? '—' : r.growthRate + '%') +
      drRow('推荐理由', r.reason || '—') +
      '</div>' +
      '<div class="sa-dr-sec"><div class="sa-dr-t">更新</div>' +
      '<div class="sa-dr-form">' +
      '<label>状态<select class="input" id="saCandStatus">' +
      ['待调研', '调研中', '待决策', '持续观察', '已立项', '已淘汰'].map(function (x) {
        return '<option' + (r.status === x ? ' selected' : '') + '>' + x + '</option>';
      }).join('') + '</select></label>' +
      '<label>负责人<input class="input" id="saCandOwner" value="' + esc(r.owner || '') + '" /></label>' +
      '</div>' +
      '<textarea class="input sa-dr-note" id="saCandNote" rows="2" placeholder="备注，例如：已联系工厂打样，预计两周">' + esc(r.note || '') + '</textarea>' +
      '<div class="sa-dr-ops">' +
      '<button class="btn sm" data-act="sa.pool.goto" data-k="' + esc(r.id) + '" data-to="research">去调研</button>' +
      '<button class="btn sm" data-act="sa.pool.goto" data-k="' + esc(r.id) + '" data-to="decision">去决策</button>' +
      '<button class="btn primary sm" data-act="sa.pool.save" data-k="' + esc(r.id) + '">保存</button>' +
      '</div></div>' +
      '<div class="sa-dr-sec"><div class="sa-dr-t">监控规则</div>' +
      '<div class="sa-dr-form">' +
      '<label>价格降幅 ≥<input class="input" id="saMonPrice" value="' + (m.priceDropPct === undefined ? 10 : m.priceDropPct) + '" /></label>' +
      '<label>销量连续增长（月）<input class="input" id="saMonSales" value="' + (m.salesGrowthMonths === undefined ? 2 : m.salesGrowthMonths) + '" /></label>' +
      '<label>评分数超过<input class="input" id="saMonRatings" value="' + (m.maxRatings === null || m.maxRatings === undefined ? '' : m.maxRatings) + '" placeholder="不限" /></label>' +
      '</div>' +
      '<div class="sa-cfchecks">' +
      '<label class="sa-cb"><input type="checkbox" id="saMonRival"' + (m.rivalNewProduct ? ' checked' : '') + ' /><span>竞品出现新品</span></label>' +
      '<label class="sa-cb"><input type="checkbox" id="saMonKw"' + (m.keywordDemandChange ? ' checked' : '') + ' /><span>核心关键词需求变化</span></label>' +
      '</div>' +
      '<button class="btn sm" data-act="sa.pool.monitor" data-k="' + esc(r.id) + '">保存监控规则</button>' +
      '</div>' +
      '<div class="sa-dr-sec"><div class="sa-dr-t">操作记录（' + logs.length + '）</div>' +
      (logs.length ? '<div class="sa-timeline">' + logs.slice().reverse().map(function (l) {
        return '<div class="sa-tl-item"><span class="sa-tl-dot"></span><div class="sa-tl-b">' +
          '<em>' + esc(String(l.at).slice(0, 16).replace('T', ' ')) + ' · ' + esc(l.actor || '我') + '</em>' +
          '<p>' + esc(l.text) + '</p></div></div>';
      }).join('') + '</div>' : '<div class="sa-empty-sm">还没有记录</div>') +
      '</div></div></div>';
  }

  function drRow(label, val) {
    return '<div class="sa-dr-row"><span>' + esc(label) + '</span><b>' + esc(val) + '</b></div>';
  }
  /* ================= 03 市场调研 ================= */
  function researchView() {
    const d = S.research;
    if (!d) return '<div class="sa-card"><div class="sa-loading">正在生成调研…</div></div>';
    if (!d.ok && d.status === 'blocked') {
      return '<div class="sa-card"><div class="sa-empty">' + esc(arr(d.missing)[0] || '无法调研') +
        '<div class="hint">' + esc(d.next || '') + '</div></div></div>';
    }
    const mods = arr(d.modules);
    return skillStatusBar(d) +
      '<div class="sa-card"><div class="sa-card-h"><b>调研对象</b>' +
      '<span>' + esc((d.candidate || {}).name || '') + ' · ' + esc((d.candidate || {}).site || '') + '</span>' +
      '<span class="sa-comp-line">数据完整度 ' + num(d.completeness) + '%</span></div>' +
      '<div class="sa-modgrid">' + mods.map(function (m) {
        const tone = m.status === 'ready' ? 'ok' : (m.status === 'partial' ? 'part' : 'none');
        return '<div class="sa-mod ' + tone + '">' +
          '<div class="sa-mod-h"><i>' + m.icon + '</i><b>' + esc(m.name) + '</b>' +
          '<em class="sa-mod-s">' + (m.status === 'ready' ? '✓ 完整' : (m.status === 'partial' ? '◐ 部分' : '✗ 缺数据')) + '</em>' +
          '<button class="sa-mini" data-act="sa.research.refresh" data-k="' + esc(m.key) + '">刷新</button></div>' +
          (m.fields.length ? '<div class="sa-mod-f">' + m.fields.map(function (f) {
            return '<div class="sa-mf"><span>' + esc(f.label) + '</span><b>' + esc(f.value) + '</b>' +
              originPill(f.origin) + '</div>';
          }).join('') + '</div>' : '') +
          (m.missing.length ? '<div class="sa-mod-miss">缺：' + esc(m.missing.join('、')) + '</div>' : '') +
          '</div>';
      }).join('') + '</div></div>' + missingPanel(d);
  }

  function originPill(o) {
    const m = { source: ['src', '来源'], calc: ['calc', '计算'], ai: ['ai', 'AI'], missing: ['miss', '待补'] };
    const h = m[o] || m.missing;
    return '<i class="sa-opill ' + h[0] + '">' + h[1] + '</i>';
  }

  /* Skill 规范状态条：让运营一眼看出这份结果可信到什么程度 */
  function skillStatusBar(d) {
    const tone = d.status === 'ready' ? 'ok' : (d.status === 'partial' ? 'part' : 'none');
    const label = { ready: '数据完整', partial: '部分数据缺失', blocked: '缺少必要数据' }[d.status] || d.status;
    return '<div class="sa-sbar ' + tone + '">' +
      '<i class="sa-sbar-i">' + (d.status === 'ready' ? '✓' : (d.status === 'partial' ? '◐' : '✗')) + '</i>' +
      '<b>' + label + '</b>' +
      '<span class="sa-sbar-skill">' + esc(d.skill) + '</span>' +
      (arr(d.missing).length ? '<span class="sa-sbar-miss">缺 ' + arr(d.missing).length + ' 项</span>' : '') +
      (d.next ? '<span class="sa-sbar-next">下一步：' + esc(d.next) + '</span>' : '') +
      '</div>';
  }

  function missingPanel(d) {
    const miss = arr(d.missing);
    if (!miss.length) return '';
    return '<div class="sa-card sa-misscard"><div class="sa-card-h"><b>数据缺口</b>' +
      '<span>这些没补上之前，结论不能当成定论</span></div>' +
      '<div class="sa-misslist">' + miss.map(function (x) {
        return '<div class="sa-missitem"><span>⚪</span>' + esc(x) + '</div>';
      }).join('') + '</div></div>';
  }

  /* ================= 04 产品对比 ================= */
  function compareView() {
    const d = S.compare;
    if (!d) {
      const n = arr(S.pool && S.pool.rows).length;
      return '<div class="sa-card"><div class="sa-empty">' +
        (n >= 2 ? '点击下方按钮开始对比' : '候选池至少需要 2 个产品才能对比') +
        '<div class="hint">' + (n >= 2 ? '' : '先去商机发现把产品加入候选池') + '</div></div>' +
        (n >= 2 ? '<div class="sa-btnrow"><button class="btn primary sm" data-act="sa.compare.run">对比前 3 个候选</button></div>' : '') +
        '</div>';
    }
    if (d.status === 'blocked') {
      return '<div class="sa-card"><div class="sa-empty">' + esc(arr(d.missing)[0] || '无法对比') + '</div></div>';
    }
    const rows = arr(d.items);
    const dims = arr(d.dims);
    return skillStatusBar(d) +
      '<div class="sa-card"><div class="sa-card-h"><b>雷达对比</b>' +
      '<span>' + rows.length + ' 个产品 · 六维</span></div>' +
      '<div class="sa-radar-wrap">' + radarSvg(rows, dims) + '</div>' +
      '<div class="sa-radar-legend">' + rows.map(function (r, i) {
        return '<span><i style="background:' + radarColor(i) + '"></i>' + esc(r.name) + '</span>';
      }).join('') + '</div></div>' +
      '<div class="sa-card sa-table-card"><div class="sa-card-h"><b>逐项对比</b>' +
      '<span>同口径：都用机会评分六维</span></div>' +
      '<div class="sa-cmp-table">' +
      '<div class="sa-cmp-row sa-cmp-head"><span class="sa-cmp-l">维度</span>' +
      rows.map(function (r) {
        return '<span class="sa-cmp-c"><b>' + esc(r.name.slice(0, 14)) + '</b>' +
          '<i class="sa-score ' + gradeTone(r.grade) + '">' + r.score + '</i></span>';
      }).join('') + '</div>' +
      dims.map(function (dim) {
        const vals = rows.map(function (r) {
          const h = arr(r.dims).find(function (x) { return x.key === dim.key; });
          return h ? h.value : null;
        });
        const max = Math.max.apply(null, vals.filter(function (v) { return v !== null; }).concat([0]));
        return '<div class="sa-cmp-row"><span class="sa-cmp-l">' + esc(dim.label) + '</span>' +
          vals.map(function (v) {
            const best = v !== null && v === max && max > 0;
            return '<span class="sa-cmp-c' + (best ? ' best' : '') + '">' +
              (v === null ? '<i class="sa-na">待补</i>' : Math.round(v)) + '</span>';
          }).join('') + '</div>';
      }).join('') +
      cmpRowRaw('售价', rows.map(function (r) { return r.price === null ? null : '¥' + r.price; })) +
      cmpRowRaw('月销', rows.map(function (r) { return r.monthlySales === null ? null : fmt(r.monthlySales); })) +
      cmpRowRaw('增长率', rows.map(function (r) { return r.growthRate === null ? null : r.growthRate + '%'; })) +
      cmpRowRaw('评分数', rows.map(function (r) { return r.ratingsCount === null ? null : fmt(r.ratingsCount); })) +
      cmpRowRaw('上架天数', rows.map(function (r) { return r.listingDays === null ? null : r.listingDays; })) +
      '</div></div>' +
      '<div class="sa-card"><div class="sa-card-h"><b>AI 结论</b></div>' +
      '<div class="sa-conclusion">' + arr(d.conclusion).map(function (x) {
        return '<p>' + esc(x) + '</p>';
      }).join('') + '</div></div>' + missingPanel(d);
  }

  function cmpRowRaw(label, vals) {
    return '<div class="sa-cmp-row"><span class="sa-cmp-l">' + esc(label) + '</span>' +
      vals.map(function (v) {
        return '<span class="sa-cmp-c">' + (v === null || v === undefined ? '<i class="sa-na">—</i>' : esc(v)) + '</span>';
      }).join('') + '</div>';
  }

  function radarColor(i) {
    return ['#6C5CE7', '#3F8FE0', '#E8A33F', '#2F9E6E', '#D64550'][i % 5];
  }

  /* 纯 SVG 六维雷达 */
  function radarSvg(rows, dims) {
    const n = dims.length;
    if (!n) return '';
    const W = 380, H = 300, cx = W / 2, cy = H / 2, R = 110;
    const ang = function (i) { return -Math.PI / 2 + i * 2 * Math.PI / n; };
    const pt = function (i, v) {
      const r = R * Math.max(0, Math.min(100, v)) / 100;
      return [cx + Math.cos(ang(i)) * r, cy + Math.sin(ang(i)) * r];
    };
    /* 网格：4 圈 */
    let grid = '';
    [0.25, 0.5, 0.75, 1].forEach(function (k) {
      const pts = [];
      for (let i = 0; i < n; i++) pts.push(pt(i, k * 100).map(function (x) { return x.toFixed(1); }).join(','));
      grid += '<polygon points="' + pts.join(' ') + '" fill="none" stroke="#EDEAF7" stroke-width="1"/>';
    });
    /* 轴线 + 标签 */
    let axes = '', labels = '';
    for (let i = 0; i < n; i++) {
      const p = pt(i, 100);
      axes += '<line x1="' + cx + '" y1="' + cy + '" x2="' + p[0].toFixed(1) + '" y2="' + p[1].toFixed(1) +
        '" stroke="#EDEAF7" stroke-width="1"/>';
      const lp = pt(i, 124);
      const anchor = Math.abs(lp[0] - cx) < 6 ? 'middle' : (lp[0] > cx ? 'start' : 'end');
      labels += '<text x="' + lp[0].toFixed(1) + '" y="' + (lp[1] + 3).toFixed(1) +
        '" font-size="9" fill="#8B85A8" text-anchor="' + anchor + '">' + esc(dims[i].label) + '</text>';
    }
    /* 每个产品一个多边形 */
    const polys = rows.map(function (r, ri) {
      const pts = arr(r.dims).map(function (d, i) {
        return pt(i, d.value === null ? 0 : d.value).map(function (x) { return x.toFixed(1); }).join(',');
      });
      return '<polygon points="' + pts.join(' ') + '" fill="' + radarColor(ri) +
        '" fill-opacity="0.13" stroke="' + radarColor(ri) + '" stroke-width="1.6"/>' +
        arr(r.dims).map(function (d, i) {
          const p = pt(i, d.value === null ? 0 : d.value);
          return '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="2.4" fill="' +
            radarColor(ri) + '"/>';
        }).join('');
    }).join('');
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="sa-radar">' + grid + axes + polys + labels + '</svg>';
  }

  /* ================= 05 选品决策 ================= */
  function decisionView() {
    const d = S.decision;
    if (!d) {
      return '<div class="sa-card"><div class="sa-empty">选择要决策的候选产品' +
        '<div class="hint">从候选池点「去决策」，或在下方直接算</div></div>' +
        '<div class="sa-btnrow"><button class="btn primary sm" data-act="sa.decision.run">用第一个候选试算</button></div></div>';
    }
    if (d.status === 'blocked' && !d.candidate) {
      return '<div class="sa-card"><div class="sa-empty">' + esc(arr(d.missing)[0] || '无法决策') + '</div></div>';
    }
    const prof = d.profit || {};
    const risks = d.risks || {};
    const v = d.verdict || {};
    const toneCls = { green: 'ok', orange: 'part', red: 'none', gray: 'part' }[v.tone] || 'part';
    return '<div class="sa-dec-head ' + toneCls + '">' +
      '<div class="sa-dec-score"><b>' + (d.score === null ? '—' : d.score) + '</b>' +
      '<span>' + (d.grade || '') + ' 级</span></div>' +
      '<div class="sa-dec-meta"><b>' + esc((d.candidate || {}).name || '') + '</b>' +
      '<em>' + esc(v.label || '') + '</em><p>' + esc(v.text || '') + '</p></div>' +
      (d.blocked ? '<span class="sa-dec-block">⛔ 有阻断性风险</span>' : '') +
      '</div>' +
      '<div class="sa-dec-grid">' +
      '<div class="sa-card"><div class="sa-card-h"><b>九维评分</b>' +
      '<span>缺数据的维度不计入，完整度 ' + (d.completeness === undefined ? '—' : d.completeness + '%') + '</span></div>' +
      '<div class="sa-dimlist">' + arr(d.dims).map(function (x) {
        return '<div class="sa-dim"><span>' + esc(x.label) + '</span>' +
          '<div class="sa-dimbar"><i style="width:' + (x.score === null ? 0 : x.score) + '%"></i></div>' +
          '<b>' + (x.score === null ? '<i class="sa-na">待补</i>' : Math.round(x.score)) + '</b></div>';
      }).join('') + '</div></div>' +
      '<div class="sa-card"><div class="sa-card-h"><b>利润测算</b>' +
      '<span>' + (prof.ok ? '程序计算' : '缺成本数据') + '</span></div>' +
      (prof.ok ? profitPanel(prof) : profitMissing(prof)) +
      '</div>' +
      '</div>' +
      riskPanel(risks) + approvalPanel(d) + missingPanel(d);
  }

  function profitPanel(p) {
    const u = p.unit, j = p.project;
    return '<div class="sa-profit">' +
      '<div class="sa-pf-big"><span>单件贡献利润</span><b>¥' + u.contribution + '</b>' +
      '<em>利润率 ' + (u.margin === null ? '—' : (u.margin * 100).toFixed(1) + '%') + '</em></div>' +
      '<div class="sa-pf-rows">' +
      prRow('售价', '¥' + u.price) +
      prRow('平台佣金', '¥' + u.commission) +
      prRow('采购+包装+质检', '¥' + (u.purchaseCost + u.packaging + u.qc)) +
      prRow('头程+配送', '¥' + (u.firstLeg + u.fbaFee)) +
      prRow('广告分摊', '¥' + u.adCost) +
      prRow('退货+损耗', '¥' + (u.returnCost + u.lossCost)) +
      '<div class="sa-pf-sep"></div>' +
      prRow('可变成本合计', '¥' + u.variableCosts, 'strong') +
      prRow('固定成本', '¥' + j.fixedCost) +
      prRow('首批投入', '¥' + j.firstInvestment, 'strong') +
      prRow('盈亏平衡销量', j.breakEvenUnits === null ? '无法平衡' : j.breakEvenUnits + ' 件',
        j.breakEvenUnits === null ? 'bad' : '') +
      prRow('广告盈亏平衡 ACOS', j.acosBreakEven === null ? '—' : j.acosBreakEven + '%') +
      prRow('资金回收周期', j.paybackMonths === null ? '—' : j.paybackMonths + ' 个月') +
      '</div>' +
      (j.breakEvenNote ? '<div class="sa-warnbox">⚠ ' + esc(j.breakEvenNote) + '</div>' : '') +
      '<div class="sa-scenarios">' + arr(p.scenarios).map(function (s) {
        return '<div class="sa-scen' + (s.ok ? '' : ' bad') + '"><b>' + esc(s.name) + '</b>' +
          '<span>售价 ¥' + s.price + '</span><span>贡献 ¥' + s.contribution + '</span>' +
          '<em>' + (s.margin === null ? '—' : (s.margin * 100).toFixed(1) + '%') + '</em></div>';
      }).join('') + '</div>' +
      (arr(p.assumptions).length ? '<div class="sa-assume">假设：' + esc(p.assumptions.join('；')) + '</div>' : '') +
      '</div>';
  }

  function prRow(k, v, cls) {
    return '<div class="sa-prrow ' + (cls || '') + '"><span>' + esc(k) + '</span><b>' + esc(v) + '</b></div>';
  }

  function profitMissing(p) {
    return '<div class="sa-profit-miss">' +
      '<div class="sa-warnbox">⚠ ' + esc(p.error || '利润未测算') + '</div>' +
      (arr(p.missing).length ? '<div class="sa-misslist">' + arr(p.missing).map(function (x) {
        return '<div class="sa-missitem"><span>⚪</span>' + esc(x) + '</div>';
      }).join('') + '</div>' : '') +
      (p.hint ? '<div class="sa-hintline">' + esc(p.hint) + '</div>' : '') +
      '<button class="btn sm" data-act="sa.decision.cost">填写成本并测算</button>' +
      '</div>';
  }

  function riskPanel(risks) {
    const list = arr(risks.items);
    if (!list.length) return '';
    return '<div class="sa-card"><div class="sa-card-h"><b>风险评估</b>' +
      '<span>高 ' + num(risks.highCount) + ' · 待核实 ' + num(risks.unknownCount) + '</span></div>' +
      (risks.caveat ? '<div class="sa-warnbox sa-warn-in">' + esc(risks.caveat) + '</div>' : '') +
      '<div class="sa-risklist">' + list.map(function (r) {
        const tone = { low: 'ok', mid: 'part', high: 'none', unknown: 'gray' }[r.level] || 'gray';
        const label = { low: '低', mid: '中', high: '高', unknown: '待核实' }[r.level] || r.level;
        return '<div class="sa-risk ' + tone + '">' +
          '<span class="sa-risk-l">' + esc(r.label) + '</span>' +
          '<i class="sa-risk-v">' + label + (r.blocking ? ' · 阻断' : '') + '</i>' +
          '<em>' + esc(r.reason || '') + '</em></div>';
      }).join('') + '</div></div>';
  }

  function approvalPanel(d) {
    const ap = d.approval || {};
    const list = arr(ap.ready);
    const okN = list.filter(function (x) { return x.ok; }).length;
    return '<div class="sa-card"><div class="sa-card-h"><b>审批材料</b>' +
      '<span>' + okN + ' / ' + list.length + ' 项齐备</span>' +
      '<span class="sa-comp-line">' + (ap.canSubmit ? '可提交审批' : '尚不可提交') + '</span></div>' +
      '<div class="sa-checkgrid">' + list.map(function (x) {
        return '<div class="sa-check' + (x.ok ? ' ok' : '') + '"><i>' + (x.ok ? '✓' : '○') + '</i>' + esc(x.label) + '</div>';
      }).join('') + '</div>' +
      '<div class="sa-cfops"><span class="sa-cfapilist">' +
      (ap.canSubmit ? '材料齐备，可提交审批' : '缺项补齐后才能提交，避免审批被退回') + '</span>' +
      '<button class="btn sm" data-act="sa.decision.action" data-a="back">退回补充资料</button>' +
      '<button class="btn sm" data-act="sa.decision.action" data-a="watch">继续观察</button>' +
      '<button class="btn sm" data-act="sa.decision.action" data-a="reject">淘汰</button>' +
      '<button class="btn primary sm" data-act="sa.decision.action" data-a="submit"' +
      (ap.canSubmit ? '' : ' disabled') + '>提交审批</button>' +
      '</div></div>';
  }
  /* ================= 06 选品策略 ================= */
  function strategyView() {
    const d = S.strategy;
    if (!d) return '<div class="sa-card"><div class="sa-loading">正在读取策略配置…</div></div>';
    const prof = d.profile || {};
    return '<div class="sa-card"><div class="sa-card-h"><b>企业选品画像</b>' +
      '<span>决定 Agent 默认按什么标准找产品</span></div>' +
      '<div class="sa-cfgrid">' +
      fld('主营类目', 'spCategories', prof.categories) +
      fld('目标市场', 'spMarkets', arr(prof.markets).join('、')) +
      fld('企业类型', 'spCompanyType', prof.companyType) +
      fld('供应链优势', 'spSupplyEdge', prof.supplyEdge) +
      fld('开发能力', 'spDevAbility', prof.devAbility) +
      fld('首批资金预算', 'spBudget', prof.budget) +
      fld('目标贡献利润率(%)', 'spMargin', prof.targetMargin) +
      fld('目标开发周期(天)', 'spCycle', prof.targetCycle) +
      fld('排除品类', 'spExclude', prof.excludeKinds) +
      fld('风险偏好', 'spRisk', prof.riskPreference) +
      '</div>' +
      '<div class="sa-cfops"><span class="sa-cfapilist">这些值会作为选品评分里「企业匹配度」的依据</span>' +
      '<button class="btn primary sm" data-act="sa.strategy.profile">保存画像</button></div></div>' +

      '<div class="sa-card sa-table-card"><div class="sa-card-h"><b>选品策略模板</b>' +
      '<span>' + arr(d.templates).length + ' 条</span>' +
      '<button class="sa-link" data-act="sa.strategy.add">＋ 新增</button></div>' +
      '<div class="sa-tr sa-th sa-tr-tpl"><span class="sa-td">策略名称</span>' +
      '<span class="sa-td">选品模式</span><span class="sa-td">执行频率</span>' +
      '<span class="sa-td">状态</span><span class="sa-td">操作</span></div>' +
      arr(d.templates).map(function (t, i) {
        const m = arr(d.modes).find(function (x) { return x.key === t.mode; }) || {};
        return '<div class="sa-tr sa-row sa-tr-tpl">' +
          '<span class="sa-td sa-td-wide"><b>' + esc(t.name) + '</b></span>' +
          '<span class="sa-td">' + (m.icon || '') + ' ' + esc(m.name || t.mode) + '</span>' +
          '<span class="sa-td">' + esc(t.freq) + '</span>' +
          '<span class="sa-td"><i class="sp-tag ' + (t.enabled ? 'green' : 'gray') + '">' +
          (t.enabled ? '启用' : '停用') + '</i></span>' +
          '<span class="sa-td"><button class="sa-mini" data-act="sa.strategy.toggle" data-i="' + i + '">' +
          (t.enabled ? '停用' : '启用') + '</button>' +
          '<button class="sa-mini" data-act="sa.strategy.run" data-i="' + i + '">试跑</button></span>' +
          '</div>';
      }).join('') + '</div>' +

      '<div class="sa-card"><div class="sa-card-h"><b>评分模型</b>' +
      '<span>初筛与决策分开，避免用同一个分数做两件事</span></div>' +
      '<div class="sa-2col">' +
      '<div class="sa-wt"><b>初筛机会评分</b>' +
      Object.keys(d.scoreModel.opportunity).map(function (k) {
        const label = { demand: '市场需求', growth: '市场增长', brandCompetition: '品牌竞争',
          productConcentration: '商品集中度', reviewBarrier: '评价壁垒', newEntry: '新品机会' }[k] || k;
        return '<div class="sa-wtrow"><span>' + label + '</span>' +
          '<i style="width:' + (d.scoreModel.opportunity[k] * 100) + '%"></i>' +
          '<b>' + Math.round(d.scoreModel.opportunity[k] * 100) + '%</b></div>';
      }).join('') + '</div>' +
      '<div class="sa-wt"><b>最终决策评分</b>' +
      arr(d.scoreModel.decision).map(function (x) {
        return '<div class="sa-wtrow"><span>' + esc(x.label) + '</span>' +
          '<i style="width:' + x.weight + '%"></i><b>' + x.weight + '%</b></div>';
      }).join('') + '</div>' +
      '</div>' +
      '<div class="sa-cfops"><span class="sa-cfapilist">决策及格线 ' + d.scoreModel.passLine + ' 分 · ' +
      d.scoreModel.version + '</span></div></div>' +

      '<div class="sa-card"><div class="sa-card-h"><b>定时任务</b>' +
      '<span>启用后按频率自动跑选品，发现高分产品推送到飞书</span></div>' +
      '<div class="sa-schedlist">' + arr(d.templates).map(function (t) {
        return '<div class="sa-sched' + (t.enabled ? '' : ' off') + '">' +
          '<b>' + esc(t.name) + '</b><span>' + esc(t.freq) + '</span>' +
          '<em>' + (t.enabled ? '已纳入自动执行' : '未启用') + '</em>' +
          '<button class="sa-mini" data-act="sa.strategy.toggle" data-i="' +
          arr(d.templates).indexOf(t) + '">' + (t.enabled ? '停用' : '启用') + '</button></div>';
      }).join('') + '</div>' +
      '<div class="sa-cfgbody-hint">自动任务会记入「工具调用日志」，可在运行记录里查每一次执行。</div>' +
      '</div>';
  }

  function fld(label, id, val) {
    return '<div class="sa-cf"><label>' + esc(label) + '</label>' +
      '<input class="input" id="' + id + '" value="' + esc(val === null || val === undefined ? '' : val) + '" /></div>';
  }

  /* ================= 交互 ================= */
  L['sa.collab'] = function () {
    S.collabOpen = !S.collabOpen;
    if (S.collabOpen) { S.skillLib = false; S.skillOpen = ''; }
    App.render();
    if (S.collabOpen && !S.collab) loadCollab();
  };
  L['sa.collab.filter'] = function (ds) { S.collabFilter = ds.k; App.render(); };
  L['sa.collab.closescan'] = function () { S.collabScan = null; App.render(); };
  L['sa.collab.scan'] = async function () {
    App.toast('正在扫描可联动事项…');
    const r = await App.call('sa.collab.scan', {});
    if (r && r.ok) {
      S.collabScan = r;
      App.toast(r.summary || ('发现 ' + arr(r.opportunities).length + ' 个'));
    } else App.toast((r && r.error) || '扫描失败', 'error');
    App.render();
  };
  L['sa.collab.act'] = async function (ds) {
    const o = arr(S.collabScan && S.collabScan.opportunities)[num(ds.i)];
    if (!o) return;
    const r = await App.call('sa.collab.act', { flow: o.flow, subjectId: o.subjectId });
    if (!r || !r.ok) return App.toast((r && r.error) || '发起失败', 'error');
    App.toast(r.summary || '已发起');
    if (arr(r.warnings).length) App.toast('注意：' + r.warnings[0]);
    S.collabScan = null;
    await loadCollab();
  };
  L['sa.collab.runflow'] = async function (ds) {
    /* 用当前候选（或第一个已立项的）发起 */
    const cands = arr(S.pool && S.pool.rows);
    const target = cands.find(function (x) { return x.status === '已立项'; }) ||
      cands.find(function (x) { return x.id === S.candOpen; }) || cands[0];
    if (!target) return App.toast('候选池是空的，先加入候选产品', 'error');
    const r = await App.call('sa.collab.run', { flow: ds.k, subjectId: target.id });
    if (!r || !r.ok) return App.toast((r && r.error) || '发起失败', 'error');
    App.toast(r.summary || '已发起');
    if (arr(r.warnings).length) App.toast('注意：' + r.warnings.join('；'));
    await loadCollab();
  };
  L['sa.collab.do'] = async function (ds) {
    const note = ds.a === 'reject' ? '上游信息不全，先退回' : (ds.a === 'done' ? '已按上游要求完成' : '');
    const r = await App.call('sa.collab.update', { id: ds.k, action: ds.a, note: note });
    if (!r || !r.ok) return App.toast((r && r.error) || '操作失败', 'error');
    App.toast({ accept: '已接收', done: '已完成', reject: '已拒绝' }[ds.a] || '已更新');
    await loadCollab();
  };
  L['sa.collab.open'] = async function (ds) {
    const r = await App.call('sa.collab.handoff', { id: ds.k });
    if (r && r.ok) S.collabHandoff = r;
    App.render();
  };
  L['sa.collab.closedetail'] = function () { S.collabHandoff = null; App.render(); };

  async function loadCollab() {
    try {
      const r = await App.call('sa.collab.list', {});
      if (r && r.ok) S.collab = r;
    } catch (e) { /* 保持 */ }
    App.render();
  }

  L['sa.skilllib'] = function () {
    S.skillLib = !S.skillLib;
    App.render();
    if (S.skillLib && !S.skills) loadSkills();
  };
  L['sa.skilllib.close'] = function () { S.skillLib = false; S.skillOpen = ''; App.render(); };
  L['sa.skill'] = function (ds) {
    S.skillOpen = (S.skillOpen === ds.k ? '' : ds.k);
    if (!S.skillOpen) return App.render();
    App.render();
    loadSkillDetail(ds.k);
  };
  L['sa.skill.close'] = function () { S.skillOpen = ''; App.render(); };

  L['sa.tab'] = function (ds) {
    S.tab = ds.k;
    App.render();
    loadForTab();
  };
  L['sa.market'] = function (ds) { S.marketplace = ds.el.value; App.render(); };
  L['sa.mode'] = function (ds) {
    S.mode = (S.mode === ds.k ? '' : ds.k);
    S.filters = {};
    S.task = null;
    S.selected = {};
    App.render();
  };
  L['sa.mode.reset'] = function () { S.filters = {}; App.render(); };
  L['sa.f'] = function (ds) {
    const k = ds.k;
    if (ds.i !== undefined && ds.i !== '') {
      const cur = arr(S.filters[k]).length ? S.filters[k].slice() : [];
      cur[num(ds.i)] = ds.el.value;
      S.filters[k] = cur;
    } else {
      S.filters[k] = ds.el.value;
    }
  };
  L['sa.f.bool'] = function (ds) { S.filters[ds.k] = ds.el.checked; };
  L['sa.file'] = function () {
    App.toast('文件导入：支持 Excel / CSV / PDF / Word / 图片，下一步接入解析');
  };
  L['sa.view'] = function (ds) { S.view = ds.k; App.render(); };
  L['sa.step'] = function (ds) { S.stepOpen[ds.k] = !S.stepOpen[ds.k]; App.render(); };
  L['sa.sel'] = function (ds) { S.selected[ds.k] = !S.selected[ds.k]; App.render(); };
  L['sa.selAll'] = function () {
    const rows = arr(S.task && S.task.results);
    const allOn = rows.every(function (r) { return S.selected[r.asin]; });
    rows.forEach(function (r) { S.selected[r.asin] = !allOn; });
    App.render();
  };
  L['sa.funnel'] = function () {
    const t = S.task;
    if (!t) return;
    const f = arr(t.funnel);
    App.toast('筛选漏斗：' + f.map(function (x) { return x.name + ' ' + x.count; }).join(' → '));
  };
  L['sa.sources'] = function () {
    const srcs = arr(S.overview && S.overview.sources);
    App.toast(srcs.map(function (x) { return x.name + '：' + x.note; }).join('｜'));
  };
  L['sa.history'] = function () {
    App.call('sa.tasks').then(function (r) {
      if (r && r.ok) {
        App.toast(r.tasks.length ? ('最近 ' + r.tasks.length + ' 个任务：' +
          r.tasks.slice(0, 3).map(function (t) { return t.modeName + '(' + t.resultCount + ')'; }).join('、')) : '还没有历史任务');
      }
    });
  };
  L['sa.kpi'] = function (ds) {
    if (ds.k === 'pending') { S.tab = 'pool'; S.poolStatus = '待调研'; App.render(); loadPool(); }
    else if (ds.k === 'high') { S.tab = 'pool'; App.render(); loadPool(); }
    else App.toast('该指标对应的明细在下一步接入');
  };

  /* 运行选品任务 */
  L['sa.ai.run'] = async function () {
    const ta = document.getElementById('saAiText');
    const text = ta ? ta.value.trim() : '';
    /* 自然语言 → 结构化条件。这里先用规则解析关键数字，避免模型编造；
       后续接模型时只做意图理解，条件仍由规则兜底。 */
    const parsed = parseNL(text);
    if (!S.mode) S.mode = parsed.mode || 'newProduct';
    S.filters = Object.assign({}, S.filters, parsed.filters);
    if (!text) App.toast('已按当前模式与条件运行');
    runNow();
  };
  L['sa.quick'] = function (ds) {
    const map = { '新黑马': 'newProduct', '蓝海': 'blueOcean', '差评': 'reviewFix', '工厂': 'supplyChain' };
    S.mode = map[ds.q] || 'newProduct';
    S.filters = {};
    App.render();
  };
  L['sa.run'] = function () { runNow(); };

  /* 自然语言条件解析：只认明确出现的数字，不猜 */
  function parseNL(text) {
    const out = { filters: {}, mode: null };
    if (!text) return out;
    const t = String(text);
    if (/新品|黑马/.test(t)) out.mode = 'newProduct';
    else if (/蓝海/.test(t)) out.mode = 'blueOcean';
    else if (/差评|评论/.test(t)) out.mode = 'reviewFix';
    else if (/工厂|供应链/.test(t)) out.mode = 'supplyChain';
    else if (/关键词/.test(t)) out.mode = 'keyword';

    let m;
    if ((m = t.match(/(?:售价|价格)[^\d]{0,6}(\d+)\s*[~\-到至]\s*(\d+)/))) out.filters.priceRange = [num(m[1]), num(m[2])];
    if ((m = t.match(/上架[^\d]{0,6}(\d+)\s*天/))) out.filters.listingDaysRange = [30, num(m[1])];
    if ((m = t.match(/评分数?[^\d]{0,8}(\d+)\s*(?:条|个)?(?:以内|以下|低于)/)) ||
        (m = t.match(/评分数?(?:低于|小于|少于)\s*(\d+)/))) out.filters.maxRatingsCount = num(m[1]);
    if ((m = t.match(/月销(?:量)?(?:超过|大于|不低于|≥)?\s*(\d+)/))) out.filters.minMonthlySales = num(m[1]);
    if ((m = t.match(/增长(?:率)?(?:超过|大于|≥)?\s*(\d+)\s*%/))) out.filters.minGrowthRate = num(m[1]);
    return out;
  }

  async function runNow() {
    if (S.running) return;
    S.running = true;
    S.task = null;
    S.selected = {};
    App.render();
    try {
      const f = Object.assign({}, S.filters);
      /* priceRange 与 min/max 互转，避免两套口径 */
      if (arr(f.priceRange).length) {
        if (f.minPrice === undefined) f.minPrice = num(f.priceRange[0]);
        if (f.maxPrice === undefined) f.maxPrice = num(f.priceRange[1]);
      }
      const r = await App.call('sa.run', {
        mode: S.mode || 'newProduct', marketplace: S.marketplace, filters: f, limit: 10
      });
      if (r && r.ok) {
        S.task = r.task;
        S.task.results = r.results;
      } else {
        App.toast((r && r.error) || '运行失败', 'error');
      }
    } catch (e) { App.toast('运行失败：' + e.message, 'error'); }
    S.running = false;
    App.render();
  }

  /* 加入候选池 */
  L['sa.addPool'] = async function () {
    const rows = arr(S.task && S.task.results).filter(function (r) { return S.selected[r.asin]; });
    if (!rows.length) return App.toast('请先勾选产品', 'error');
    const r = await App.call('sa.candidate.save', {
      items: rows.map(function (x) {
        return { type: 'product', name: x.name, asin: x.asin, parentAsin: x.parentAsin,
          site: S.marketplace, score: x.score, grade: x.grade, price: x.price,
          monthlySales: x.monthlySales, growthRate: x.growthRate, ratingsCount: x.ratingsCount,
          reason: x.reason, source: (S.task && S.task.modeName) || '商机发现',
          origin: x.origin };
      })
    });
    if (!r || !r.ok) return App.toast((r && r.error) || '加入失败', 'error');
    App.toast('已加入 ' + r.added + ' 个' + (r.skipped ? '，跳过 ' + r.skipped + ' 个重复' : ''));
  };
  /* 推送到「选品项目」：这是该页面唯一的入口。
     只推运营勾选的，不自动推 —— 用户明确要求"觉得好的才会推"。 */
  L['sa.pushProject'] = async function () {
    const rows = arr(S.task && S.task.results).filter(function (r) { return S.selected[r.asin]; });
    if (!rows.length) return App.toast('请先勾选要推送的产品', 'error');
    const r = await App.call('sp.push', {
      items: rows.map(function (x) {
        return { name: x.name, asin: x.asin, site: S.marketplace, image: x.image,
          score: x.score, grade: x.grade, price: x.price, monthlySales: x.monthlySales,
          growthRate: x.growthRate, ratingsCount: x.ratingsCount, listingDays: x.listingDays,
          reason: x.reason, mode: (S.task && S.task.modeName) || '商机发现', origin: x.origin };
      })
    });
    if (!r || !r.ok) return App.toast((r && r.error) || '推送失败', 'error');
    App.toast(r.message);
    if (r.added) {
      App.toast('去「选品项目」做可行性评估');
    }
  };

  L['sa.compare'] = function () {
    const rows = arr(S.task && S.task.results).filter(function (r) { return S.selected[r.asin]; });
    if (rows.length < 2) return App.toast('至少选 2 个才能对比', 'error');
    S.compareIds = rows.slice(0, 5).map(function (r) { return r.asin; });
    S.tab = 'compare';
    App.render();
    App.toast('已选 ' + S.compareIds.length + ' 个进入对比（对比页下一步接入）');
  };
  L['sa.export'] = function () {
    const rows = arr(S.task && S.task.results);
    if (!rows.length) return App.toast('没有可导出的结果', 'error');
    const head = ['产品', 'ASIN', '售价', '月销', '评分数', '上架天数', '增长率', '机会评分', '等级', '完整度'];
    const lines = [head.join(',')].concat(rows.map(function (r) {
      return [r.name, r.asin, r.price, r.monthlySales, r.ratingsCount, r.listingDays,
        r.growthRate, r.score, r.grade, r.completeness + '%']
        .map(function (x) { return '"' + String(x === null || x === undefined ? '' : x).replace(/"/g, '""') + '"'; }).join(',');
    }));
    const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '选品结果_' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    App.toast('已导出 ' + rows.length + ' 条');
  };
  L['sa.detail'] = function (ds) {
    const r = arr(S.task && S.task.results).find(function (x) { return x.asin === ds.k; });
    if (!r) return;
    App.toast((r.name || r.asin) + '：' + (r.reason || '') + (r.scoreCaveat ? '（' + r.scoreCaveat + '）' : ''));
  };

  /* ================= 候选池交互 ================= */
  L['sa.pool.status'] = function (ds) { S.poolStatus = ds.k; App.render(); loadPool(); };
  L['sa.pool.type'] = function (ds) { S.poolType = ds.el.value; App.render(); loadPool(); };
  L['sa.pool.q'] = function (ds) { S.poolQ = ds.el.value; };
  L['sa.pool.open'] = function (ds) { S.candOpen = ds.id; App.render(); };
  L['sa.pool.close'] = function () { S.candOpen = ''; App.render(); };
  L['sa.pool.save'] = async function (ds) {
    const st = document.getElementById('saCandStatus');
    const ow = document.getElementById('saCandOwner');
    const nt = document.getElementById('saCandNote');
    const r = await App.call('sa.candidate.update', {
      id: ds.k, status: st ? st.value : undefined,
      owner: ow ? ow.value : undefined, note: nt ? nt.value : undefined
    });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.toast('已保存');
    await loadPool();
  };
  L['sa.pool.monitor'] = async function (ds) {
    const g = function (id) { const e = document.getElementById(id); return e ? e.value : ''; };
    const r = await App.call('sa.monitor.save', {
      candidateId: ds.k,
      priceDropPct: g('saMonPrice'), salesGrowthMonths: g('saMonSales'), maxRatings: g('saMonRatings'),
      rivalNewProduct: (document.getElementById('saMonRival') || {}).checked,
      keywordDemandChange: (document.getElementById('saMonKw') || {}).checked
    });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.toast('监控规则已保存');
    await loadPool();
  };
  L['sa.pool.seed'] = async function () {
    const r = await App.call('sa.seed', {});
    if (!r || !r.ok) return App.toast((r && r.error) || '准备失败', 'error');
    App.toast(r.message || '已准备演示候选');
    await loadPool();
  };
  L['sa.pool.goto'] = function (ds) {
    S.candOpen = '';
    S.poolFocus = ds.k;
    if (ds.to === 'research') { S.tab = 'research'; loadResearch(ds.k); }
    else { S.tab = 'decision'; loadDecision(ds.k); }
  };
  L['sa.pool.compare'] = function () {
    const ids = arr(S.pool && S.pool.rows).slice(0, 3).map(function (x) { return x.id; });
    S.tab = 'compare';
    loadCompare(ids);
  };

  /* ================= 调研 / 对比 / 决策 ================= */
  L['sa.research.refresh'] = function (ds) {
    App.toast('「' + ds.k + '」模块需要接入对应数据源后才能真正刷新');
  };
  L['sa.compare.run'] = function () {
    const ids = arr(S.pool && S.pool.rows).slice(0, 3).map(function (x) { return x.id; });
    if (ids.length < 2) return App.toast('候选池不足 2 个产品', 'error');
    loadCompare(ids);
  };
  L['sa.decision.run'] = function () {
    const first = arr(S.pool && S.pool.rows)[0];
    if (!first) return App.toast('候选池是空的', 'error');
    loadDecision(first.id);
  };
  L['sa.decision.cost'] = function () {
    /* 用一组示例成本试算，但明确标注这些是示例值，不是真实成本 */
    if (!S.decision) return;
    S.profitInput = {
      price: num((S.decision.candidate && S.decision.candidate.price) || 3980),
      purchaseCost: 850, firstLegCost: 180, fbaFee: 420, commissionRate: 0.15,
      adCostPerUnit: 350, returnRate: 0.05, lossRate: 0.02, moq: 500, budget: 50000
    };
    App.toast('已用示例成本试算（采购价 850 等为示例，请按真实报价修改）');
    loadDecision(S.decision.candidate && S.decision.candidate.id, S.profitInput);
  };
  L['sa.decision.action'] = async function (ds) {
    const id = S.decision && S.decision.candidate && S.decision.candidate.id;
    if (!id) return App.toast('没有选中的产品', 'error');
    const r = await App.call('sa.approval', {
      candidateId: id, action: ds.a,
      snapshot: { score: S.decision.score, verdict: S.decision.verdict }
    });
    if (!r || !r.ok) return App.toast((r && r.error) || '提交失败', 'error');
    App.toast('已' + ({ submit: '提交审批', approve: '同意立项', watch: '标记持续观察',
      reject: '淘汰', back: '退回补充资料' }[ds.a] || '处理'));
    /* 通过立项后提示可以创建项目 */
    if (ds.a === 'approve') {
      const p = await App.call('sa.project', { candidateId: id });
      if (p && p.ok) {
        App.toast('已创建新品项目：' + p.project.name + '（阶段：' + p.project.stage + '）');
      }
    }
    await loadPool();
    await loadDecision(id, S.profitInput);
  };

  /* ================= 策略 ================= */
  L['sa.strategy.profile'] = async function () {
    const g = function (id) { const e = document.getElementById(id); return e ? e.value : ''; };
    const r = await App.call('sa.strategy.save', { kind: 'profile', data: {
      categories: g('spCategories'), markets: g('spMarkets').split(/[、,]/).filter(Boolean),
      companyType: g('spCompanyType'), supplyEdge: g('spSupplyEdge'), devAbility: g('spDevAbility'),
      budget: Number(g('spBudget')) || 0, targetMargin: Number(g('spMargin')) || 0,
      targetCycle: Number(g('spCycle')) || 0, excludeKinds: g('spExclude'), riskPreference: g('spRisk')
    } });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    S.strategy = r;
    App.toast('企业画像已保存');
    App.render();
  };
  L['sa.strategy.toggle'] = async function (ds) {
    const tpls = arr(S.strategy && S.strategy.templates).slice();
    const t = tpls[num(ds.i)];
    if (!t) return;
    t.enabled = !t.enabled;
    const r = await App.call('sa.strategy.save', { kind: 'template', templates: tpls });
    if (r && r.ok) { S.strategy = r; App.toast(t.enabled ? '已启用' : '已停用'); }
    App.render();
  };
  L['sa.strategy.add'] = function () { App.toast('新增策略模板：下一步接入'); };
  L['sa.strategy.run'] = function (ds) {
    const t = arr(S.strategy && S.strategy.templates)[num(ds.i)];
    if (!t) return;
    S.tab = 'discover';
    S.mode = t.mode;
    S.filters = {};
    App.render();
    App.toast('已切到「' + t.name + '」对应模式，确认条件后可运行');
  };

  /* ================= Agent 工作区控制 =================
   * Agent 不模拟点击，而是发结构化指令，这里直接改状态并重新查询。
   * 对外暴露 SelAssist.applyCommands(cmds, opts)，供 Agent 面板调用。
   */
  async function applyCommands(cmds, opts) {
    const o = opts || {};
    const list = arr(cmds);
    if (!list.length) return { ok: true, applied: 0 };
    const applied = [];
    const results = [];
    const needConfirm = [];

    for (const cmd of list) {
      const act = cmd.action;
      const p = cmd.payload || {};

      if (act === 'navigate_to_tab') {
        if (TABS.some(function (t) { return t.key === p.tab; })) {
          S.tab = p.tab; S.skillLib = false;
          applied.push({ act: act, note: '切到 ' + p.tab });
        } else results.push({ act: act, ok: false, error: '页签不存在' });
      } else if (act === 'set_selection_mode') {
        S.tab = 'discover'; S.mode = p.mode; S.filters = {}; S.task = null; S.selected = {};
        applied.push({ act: act, note: '切到模式 ' + p.mode });
      } else if (act === 'set_marketplace') {
        S.marketplace = p.marketplace || S.marketplace;
        applied.push({ act: act, note: '站点 ' + S.marketplace });
      } else if (act === 'update_workspace_filters') {
        const f = Object.assign({}, S.filters, p.filters || {});
        /* priceRange 与 min/max 统一 */
        if (f.minPrice !== undefined && f.maxPrice !== undefined) f.priceRange = [f.minPrice, f.maxPrice];
        S.filters = f;
        if (S.task) {
          /* 已跑过任务：条件变了要重跑，不能只改界面数字 */
          S.needRerun = true;
        }
        applied.push({ act: act, note: '条件已更新' });
      } else if (act === 'select_table_rows') {
        const rows = arr(S.task && S.task.results);
        const asins = arr(p.asins);
        const idx = arr(p.indexes);
        if (p.mode === 'replace') S.selected = {};
        let n = 0;
        asins.forEach(function (a) {
          const hit = rows.find(function (r) { return r.asin === a; });
          if (hit) { S.selected[a] = true; n++; }
        });
        idx.forEach(function (i) {
          const r = rows[num(i)];
          if (r) { S.selected[r.asin] = true; n++; }
        });
        /* 注意：只报"实际选中的数量"，选不到就说没选到，不假装成功 */
        if (n) applied.push({ act: act, note: '已勾选 ' + n + ' 个' });
        else results.push({ act: act, ok: false, error: '没找到对应产品，请先运行选品任务' });
      } else if (act === 'sort_workspace_table') {
        S.sortBy = p.by; S.sortDir = p.direction || 'desc';
        applied.push({ act: act, note: '按 ' + p.by + ' 排序' });
      } else if (act === 'open_comparison') {
        const rows = arr(S.task && S.task.results);
        const picked = rows.filter(function (r) { return S.selected[r.asin]; });
        const idx = arr(p.indexes).map(function (i) { return rows[num(i)]; }).filter(Boolean);
        const target = picked.length >= 2 ? picked : idx;
        if (target.length >= 2) {
          S.compareIds = target.slice(0, 5).map(function (r) { return r.asin; });
          S.tab = 'compare';
          applied.push({ act: act, note: '对比 ' + S.compareIds.length + ' 个' });
        } else results.push({ act: act, ok: false, error: '至少需要 2 个产品才能对比' });
      } else if (act === 'open_candidate_detail') {
        S.candOpen = p.candidateId || '';
        S.tab = 'pool';
        applied.push({ act: act, note: '打开详情' });
      } else if (act === 'highlight_evidence') {
        applied.push({ act: act, note: '高亮 ' + p.target });
      } else if (act === 'refresh_workspace') {
        S.pool = null; S.research = null; S.compare = null; S.decision = null;
        applied.push({ act: act, note: '已刷新' });
      } else if (act === 'save_candidate') {
        /* 写操作：解析出真正的产品数据后再落库 */
        const rows = arr(S.task && S.task.results);
        let picks = [];
        if (arr(p.asins).length) {
          picks = rows.filter(function (r) { return arr(p.asins).indexOf(r.asin) >= 0; });
        } else if (arr(p.indexes).length) {
          picks = arr(p.indexes).map(function (i) { return rows[num(i)]; }).filter(Boolean);
        } else if (p.selected) {
          picks = rows.filter(function (r) { return S.selected[r.asin]; });
        }
        if (!picks.length) {
          results.push({ act: act, ok: false, error: '没有可加入的产品' });
        } else if (!o.confirmed) {
          needConfirm.push({ act: act, count: picks.length,
            preview: picks.map(function (x) { return x.name || x.asin; }) });
        } else {
          const r = await App.call('sa.candidate.save', {
            items: picks.map(function (x) {
              return { type: 'product', name: x.name, asin: x.asin, site: S.marketplace,
                score: x.score, grade: x.grade, price: x.price, monthlySales: x.monthlySales,
                growthRate: x.growthRate, ratingsCount: x.ratingsCount, reason: x.reason,
                source: (S.task && S.task.modeName) || '商机发现', origin: x.origin };
            })
          });
          if (r && r.ok) applied.push({ act: act, note: '已加入候选池 ' + r.added + ' 个' });
          else results.push({ act: act, ok: false, error: (r && r.error) || '加入失败' });
          S.pool = null;
        }
      } else {
        results.push({ act: act, ok: false, error: '该指令前端尚未实现' });
      }
    }

    App.render();
    /* 条件变了且有任务，自动重跑（用户看到的就是结果跟着变） */
    if (S.needRerun && S.tab === 'discover') {
      S.needRerun = false;
      runNow();
    }
    return { ok: results.length === 0, applied: applied.length, results: results, needConfirm: needConfirm };
  }

  /* 自然语言 → 指令。优先本地解析（零延迟），复杂句交给后端。
     本地解析失败不代表失败：返回空数组，由 Agent 继续对话。 */
  async function parseInstruction(text) {
    if (!text) return { ok: true, commands: [] };
    try {
      const r = await App.call('sa.ws.parse', { text: text, context: workspaceContext() });
      if (r && r.ok) return r;
    } catch (e) { /* 忽略 */ }
    return { ok: true, commands: [] };
  }

  /* 供 Agent 面板取当前工作区上下文 */
  function workspaceContext() {
    const rows = arr(S.task && S.task.results);
    return {
      页面: (TABS.find(function (t) { return t.key === S.tab; }) || {}).name || S.tab,
      页签: S.tab,
      站点: S.marketplace,
      当前模式: S.mode || null,
      选品模式名: S.task ? S.task.modeName : null,
      筛选条件: S.filters || {},
      结果数: rows.length,
      已勾选: rows.filter(function (r) { return S.selected[r.asin]; })
        .map(function (r) { return { ASIN: r.asin, 名称: r.name, 评分: r.score }; }).slice(0, 10),
      结果前五: rows.slice(0, 5).map(function (r, i) {
        return { 序号: i + 1, ASIN: r.asin, 名称: r.name, 评分: r.score,
          月销: r.monthlySales, 售价: r.price };
      }),
      候选池数量: arr(S.pool && S.pool.rows).length,
      当前候选: S.candOpen || null,
      数据来源: S.task ? S.task.dataSource : null,
      可用操作: Object.keys(CMD_LABEL)
    };
  }

  const CMD_LABEL = {
    navigate_to_tab: '切换页签',
    set_selection_mode: '切换选品模式',
    update_workspace_filters: '改筛选条件',
    select_table_rows: '勾选产品',
    open_comparison: '打开对比',
    save_candidate: '加入候选池（需确认）',
    refresh_workspace: '刷新'
  };

  /* ================= 加载 ================= */
  async function loadResearch(candId) {
    try {
      const r = await App.call('sa.research', { candidateId: candId });
      if (r) S.research = r;
    } catch (e) { /* 保持 */ }
    App.render();
  }
  async function loadCompare(ids) {
    try {
      const r = await App.call('sa.compare', { ids: ids });
      if (r) S.compare = r;
    } catch (e) { /* 保持 */ }
    App.render();
  }
  async function loadDecision(candId, profitInput) {
    try {
      const r = await App.call('sa.decision', { candidateId: candId, profitInput: profitInput || null });
      if (r) S.decision = r;
    } catch (e) { /* 保持 */ }
    App.render();
  }
  async function loadStrategy() {
    try {
      const r = await App.call('sa.strategy', {});
      if (r && r.ok) S.strategy = r;
    } catch (e) { /* 保持 */ }
    App.render();
  }

  /* ================= 加载 ================= */
  async function loadOverview() {
    if (S.loading) return;
    S.loading = true;
    try {
      const r = await App.call('sa.overview', {});
      if (r && r.ok) S.overview = r;
    } catch (e) { /* 保持 */ }
    S.loading = false;
    App.render();
  }
  async function loadSkills() {
    try {
      const r = await App.call('sa.skills', {});
      if (r && r.ok) S.skills = r;
    } catch (e) { /* 保持 */ }
    App.render();
  }
  async function loadSkillDetail(key) {
    try {
      const r = await App.call('sa.skill', { key: key });
      if (r && r.ok) S.skillDetail = r;
    } catch (e) { /* 保持 */ }
    App.render();
  }

  async function loadPool() {
    try {
      const r = await App.call('sa.candidates', { status: S.poolStatus, type: S.poolType, q: S.poolQ });
      if (r && r.ok) S.pool = r;
    } catch (e) { /* 保持 */ }
    App.render();
  }

  w.Views.bind = w.Views.bind || {};
  w.Views.bind['selAssist'] = function () {
    const m = String(location.hash || '').match(/[?&]tab=(\w+)/);
    if (m && TABS.some(function (t) { return t.key === m[1]; })) S.tab = m[1];
    if (/[?&]skills=1/.test(String(location.hash || ''))) S.skillLib = true;
    if (/[?&]collab=1/.test(String(location.hash || ''))) { S.collabOpen = true; S.skillLib = false; }
    if (S.collabOpen && !S.collab) loadCollab();
    if (!S.overview && !S.loading) loadOverview();
    if (!S.skills) loadSkills();
    /* 按当前页签加载对应数据。
       坑：之前只在 sa.tab 动作里加载，用 URL 直达某个页签时
       对应数据永远不请求，页面就一直停在"正在读取…"。
       这里补一次，并且对候选池相关的页要等候选池回来再加载。 */
    loadForTab();
  };

  function loadForTab() {
    if (S.skillLib) return;
    const t = S.tab;
    if (t === 'pool' && !S.pool) return loadPool();
    if (t === 'compare' && !S.compare) {
      /* 对比需要候选池，没有就先拉池子，回来后再取前三个 */
      if (!S.pool) {
        return App.call('sa.candidates', { status: '全部', type: '', q: '' }).then(function (r) {
          if (r && r.ok) S.pool = r;
          const rows = arr(S.pool && S.pool.rows);
          if (rows.length >= 2) loadCompare(rows.slice(0, 3).map(function (x) { return x.id; }));
          else App.render();
        }).catch(function () { App.render(); });
      }
      const rows = arr(S.pool.rows);
      if (rows.length >= 2) return loadCompare(rows.slice(0, 3).map(function (x) { return x.id; }));
      return App.render();
    }
    if (t === 'research' && !S.research) {
      if (!S.pool) {
        return App.call('sa.candidates', { status: '全部', type: '', q: '' }).then(function (r) {
          if (r && r.ok) S.pool = r;
          const first = arr(S.pool && S.pool.rows)[0];
          if (first) loadResearch(first.id); else App.render();
        }).catch(function () { App.render(); });
      }
      return loadResearch(arr(S.pool.rows)[0] && arr(S.pool.rows)[0].id);
    }
    if (t === 'decision' && !S.decision) {
      if (!S.pool) {
        return App.call('sa.candidates', { status: '全部', type: '', q: '' }).then(function (r) {
          if (r && r.ok) S.pool = r;
          const first = arr(S.pool && S.pool.rows)[0];
          if (first) loadDecision(first.id); else App.render();
        }).catch(function () { App.render(); });
      }
      const first = arr(S.pool.rows)[0];
      if (first) return loadDecision(first.id);
      return App.render();
    }
    if (t === 'strategy' && !S.strategy) return loadStrategy();
  }

  w.SelAssist = { S: S, loadOverview: loadOverview,
    applyCommands: applyCommands, workspaceContext: workspaceContext, parseInstruction: parseInstruction };

  /* 让 Agent 面板能拿到当前工作区上下文（结构化，不是一段文字） */
  if (w.AgentPanel && w.AgentPanel.context) {
    w.AgentPanel.context('selAssist', workspaceContext);
  }

})(window);
