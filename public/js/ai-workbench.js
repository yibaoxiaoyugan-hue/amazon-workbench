/* AI 总司令 · 独立工作台：左会话历史 / 中对话与任务执行 / 右能力配置与成果
 * 所有交互调用 agent.* 真实接口；任务步骤由前端驱动逐步执行，状态/耗时/证据来自真实返回。 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  const A = Views.actions.aiWorkbench = Views.actions.aiWorkbench || {};
  const AW = w.AIWorkbench = w.AIWorkbench || {};
  const S = {
    boot: null, sessionId: null, session: null, messages: [], task: null,
    running: false, input: '', site: '', files: [], rightTab: 'capabilities',
    quick: '经营诊断', rightCollapsed: false, loading: false
  };
  const esc = function (v) { return App.esc(v); };

  /* ---------------- 启动：加载 bootstrap ---------------- */
  async function boot(force) {
    if (S.boot && !force) return S.boot;
    S.loading = true;
    const [r, ctxOpt, models] = await Promise.all([
      App.call('agent.bootstrap', { sessionId: S.sessionId }),
      App.call('ai.context.options', {}),
      App.call('lg.models', {})
    ]);
    if (r.ok) {
      S.boot = r;
      if (ctxOpt && ctxOpt.ok) S.boot.ctxOptions = ctxOpt;
      if (models && models.ok) S.boot.model = models.models;
      if (!S.sessionId && r.sessions && r.sessions.length) {
        // 默认打开最近一个会话，否则新建
        S.sessionId = r.sessions[0].id;
        const g = await App.call('agent.session.get', { id: S.sessionId });
        if (g.ok) S.session = g.session;
      }
      S.files = r.files || [];
      if (!S.quickCmds && r.quickCmds) S.quickCmds = r.quickCmds;
    }
    S.loading = false;
    return S.boot;
  }
  AW.init = async function (force) { await boot(force); App.render(); };

  /* 视图状态扩展：数据上下文 + 报告 + 左栏模式 */
  S.ctx = null;            // 已应用的数据上下文
  S.ctxDraft = null;       // 右栏编辑中的草稿
  S.ctxTab = 'store';
  S.reports = [];          // 本轮对话生成的报告
  S.leftTab = 'quick';
  S.quickCmds = null;      // 快捷指令（可自定义）
  S.wfList = null;         // 工作流
  S.sessionQs = '';        // 会话搜索

  /* ---------------- 快捷指令定义 ---------------- */
  const QUICK_CMDS = [
    { key: 'shop', label: '店铺经营诊断', desc: '销售、流量、广告、库存、利润综合诊断', ico: '▤', q: '帮我分析最近7天店铺经营情况，找出主要问题并给出优化建议', cap: 'business.overview' },
    { key: 'gen', label: 'Listing 生成专家', desc: '产品解析、卖点提炼、多语言文案、图片及 A+', ico: '✦', q: '帮我生成日本站 Listing 文案', cap: 'lg.projects' },
    { key: 'opt', label: 'Listing 优化', desc: 'Listing 诊断、关键词布局、内容优化', ico: '✎', q: '帮我诊断这个 ASIN 的 Listing 并给出优化方案', cap: 'diagnosis.findings' },
    { key: 'ads', label: '广告优化', desc: '广告分析、搜索词诊断、否词、竞价及预算建议', ico: '◈', q: '帮我分析最近7天广告表现，找出 ACOS 上升的原因并给出优化建议', cap: 'ai.report.build' },
    { key: 'kw', label: '关键词调研', desc: '关键词反查、拓词、清洗及词库搭建', ico: '⌕', q: '帮我做一轮关键词反查与拓词，并搭建词库', cap: 'keyword.state' },
    { key: 'comp', label: '竞品分析', desc: '竞品价格、BSR、卖点、评论及关键词分析', ico: '⇄', q: '帮我对比自家产品与竞品的差异，给出优化建议', cap: 'competitor.state' },
    { key: 'sel', label: '选品评估', desc: '市场调研、竞争格局、产品机会评估', ico: '◇', q: '帮我评估这个品类的市场机会与竞争格局', cap: 'selection.state' },
    { key: 'inv', label: '库存测算', desc: '销量预测、安全库存、补货数量计算', ico: '▦', q: '帮我计算下个月需要备多少货', cap: 'business.overview' },
    { key: 'profit', label: '利润分析', desc: '成本核算、利润分析、盈亏平衡及促销测算', ico: '◉', q: '帮我核算成本与利润，计算盈亏平衡点', cap: 'selection.state' }
  ];
  const WF_DEFAULT = ['每日运营巡检', '新品上架全流程', '广告效果复盘'];
  const WF_MORE = ['店铺每日经营日报', '竞品每日追踪', 'Listing 批量生成', '新品关键词库搭建',
    '广告搜索词优化', '多语言 Listing 内容生产', '智能库存备货', '促销活动利润测算',
    '评论与 VOC 分析', '月度经营复盘'];

  function quickList() {
    if (!S.quickCmds) {
      const s = (App.state && App.state) || {};
      const saved = s.aiQuickCmds;
      S.quickCmds = Array.isArray(saved) && saved.length
        ? saved.map(function (id) { return QUICK_CMDS.find(function (c) { return c.key === id; }); }).filter(Boolean)
        : QUICK_CMDS.slice();
    }
    return S.quickCmds;
  }

  /* ---------------- 视图 ---------------- */
  Views['ai-assistant'] = function () {
    if (!S.boot) {
      return '<div class="page-head"><div><h1 class="page-title">AI 总司令</h1>' +
        '<p class="page-desc">正在加载助手能力、工具目录与会话历史…</p></div></div>' +
        '<div class="card"><div class="empty">正在连接工作台真实业务接口（不消耗积分）</div></div>';
    }
    if (!S.ctxDraft) S.ctxDraft = emptyCtx();
    /* 三栏：左快捷入口 + 中对话 + 右「分析对象与上下文」侧边栏。
       上下文设置项多、需要纵向空间，放右侧竖排最顺手；
       塞到中间会让对话区被压掉一大截高度，反而别扭。 */
    return '<div class="aiw">' + topBar() +
      '<div class="aiw-grid">' + colLeft() + colCenter() + colRight() + '</div></div>';
  };

  function emptyCtx() {
    return { store: { site: '', storeId: '', storeName: '', allProducts: true, groups: [] },
      range: { key: '7d', label: '最近 7 天' }, dataTypes: [], listings: [], listingData: [],
      competitors: [], competitorData: [] };
  }

  /* ---- 顶部条：站点 / 店铺 / 模型 ---- */
  function topBar() {
    const opts = (S.boot && S.boot.ctxOptions) || {};
    const stores = arr(opts.stores);
    const cur = S.ctx || S.ctxDraft || emptyCtx();
    const model = (S.boot && S.boot.model) || {};
    return '<div class="aiw-top">' +
      '<div class="aiw-top-l"><span class="aiw-top-logo">✦</span><div><b>AI 总司令</b>' +
      '<small>懂亚马逊 · 懂运营 · 懂数据 · 帮你高效完成选品、Listing、广告、库存、利润等运营任务</small></div></div>' +
      '<div class="aiw-top-r">' +
      '<select class="aiw-sel" data-field="aiwTopStore">' +
      '<option value="">选择店铺</option>' + stores.map(function (st) {
        return '<option value="' + esc(st.site) + '"' + (cur.store && cur.store.site === st.site ? ' selected' : '') + '>' +
          esc(st.name) + '</option>';
      }).join('') + '</select>' +
      '<select class="aiw-sel" data-field="aiwTopRange">' +
      arr(opts.ranges).map(function (r) {
        return '<option value="' + r.key + '"' + (cur.range && cur.range.key === r.key ? ' selected' : '') + '>' + esc(r.label) + '</option>';
      }).join('') + '</select>' +
      modelPicker() +
      '<button class="aiw-orc-btn" data-act="orc.open" title="把复杂需求拆给多个 Agent 协作">⇄ 调度中心</button>' +
      '<button class="aiw-orc-btn" data-act="au.open" title="定时让 Agent 自动干活并推送">⏱ 定时任务</button>' +
      '<button class="aiw-icon-btn" data-act="aiwb.toggleRight" title="' + (S.rightCollapsed ? '显示数据上下文' : '收起数据上下文') + '">' +
      (S.rightCollapsed ? '◧' : '◨') + '</button>' +
      '</div></div>';
  }

  /* ---- 模型选择器：下拉切换提供商与模型 ---- */
  function modelPicker() {
    const m = (S.boot && S.boot.model) || { providers: [], text: {} };
    const providers = arr(m.providers);
    const cur = providers.find(function (p) { return p.active; }) || providers[0] || { models: [] };
    const curModel = (m.text && m.text.model) || cur.model || '';
    const configured = !!(m.text && m.text.configured);
    // 值格式：provider::model
    return '<div class="aiw-mpick">' +
      '<select class="aiw-model-sel" data-field="aiwModel" title="切换 AI 模型">' +
      providers.map(function (p) {
        const models = arr(p.models);
        if (!models.length) {
          return '<optgroup label="' + esc(p.label) + (p.configured ? '' : '（未配置）') + '">' +
            '<option value="' + esc(p.key) + '::" ' + (p.active ? 'selected' : '') + '>' + esc(p.model || '自定义模型名') + '</option></optgroup>';
        }
        return '<optgroup label="' + esc(p.label) + (p.configured ? '' : '（未配置）') + '">' +
          models.map(function (md) {
            const sel = (p.active && (curModel === md.id || (!curModel && p.models[0].id === md.id)));
            return '<option value="' + esc(p.key + '::' + md.id) + '"' + (sel ? ' selected' : '') + '>' +
              esc(p.name) + ' · ' + esc(md.name) + '</option>';
          }).join('') + '</optgroup>';
      }).join('') + '</select>' +
      '<span class="aiw-model-dot ' + (configured ? 'on' : 'off') + '" title="' + (configured ? '已配置' : '未配置 API Key') + '"></span>' +
      '<button class="aiw-model-cfg" data-act="aiwb.modelConfig" title="模型配置">⚙</button>' +
      '</div>';
  }

  /* ---------------- 左栏 ---------------- */
  function colLeft() {
    return '<aside class="aiw-left">' +
      '<div class="aiw-lsec">' +
      '<div class="aiw-lhead"><b>✦ 快捷指令</b><button class="aiw-more" data-act="aiwb.quickConfig">全部 ›</button></div>' +
      quickGrid() + '</div>' +
      '<div class="aiw-lsec">' +
      '<div class="aiw-lhead"><b>⚡ 常用任务工作流</b><button class="aiw-more" data-act="aiwb.wfConfig">＋</button></div>' +
      wfList() + '</div>' +
      '<div class="aiw-lsec aiw-lsec-grow">' +
      '<div class="aiw-lhead"><b>对话历史</b><button class="aiw-more" data-act="aiwb.newSession">＋ 新建</button></div>' +
      '<div class="aiw-search"><input class="input sm" id="aiwSesQ" placeholder="搜索会话" value="' + esc(S.sessionQs) + '" data-field="aiwSesQ" /></div>' +
      '<div class="aiw-sessions">' + sessionList() + '</div></div></aside>';
  }

  function quickGrid() {
    const list = quickList();
    return '<div class="aiw-quick-grid">' + list.map(function (c) {
      return '<button class="aiw-quick-card" data-act="aiwb.quickRun" data-key="' + esc(c.key) + '" title="' + esc(c.desc) + '">' +
        '<span class="aiw-q-ico">' + c.ico + '</span>' +
        '<span class="aiw-q-label">' + esc(c.label) + '</span></button>';
    }).join('') + '</div>';
  }

  function wfList() {
    const all = (S.boot && S.boot.callableApps) || [];
    const wfs = all.filter(function (a) { return a.type === 'workflow'; });
    const names = (wfs.length ? wfs.map(function (a) { return a.name; }) : WF_DEFAULT);
    const show = names.slice(0, 3);
    const rest = names.slice(3);
    return '<div class="aiw-wfs">' + show.map(function (n, i) {
      return '<div class="aiw-wf" data-act="aiwb.runWorkflow" data-name="' + esc(n) + '">' +
        '<span class="aiw-wf-ico">' + (i === 0 ? '▤' : i === 1 ? '◇' : '◈') + '</span>' +
        '<div class="aiw-wf-tx"><b>' + esc(n) + '</b><small>' + esc(wfDesc(n, wfs)) + '</small></div>' +
        '<span class="aiw-wf-go">›</span></div>';
    }).join('') +
      (rest.length ? '<div class="aiw-wf-more" data-act="aiwb.wfConfig">更多工作流（' + rest.length + '）›</div>' : '') + '</div>';
  }
  function wfDesc(name, wfs) {
    const hit = arr(wfs).find(function (a) { return a.name === name; });
    if (hit && hit.description) return hit.description.slice(0, 24);
    const M = {
      '每日运营巡检': '巡检/BSR/评分/库存异常检查', '新品上架全流程': '资料准备 → Listing → 图片 → A+',
      '广告效果复盘': '投放表现分析与优化建议', '店铺每日经营日报': '每日指标汇总与异常提醒',
      '竞品每日追踪': '竞品价格/BSR/促销变化', 'Listing 批量生成': '多站点多语言批量产出',
      '新品关键词库搭建': '反查拓词与词库结构', '广告搜索词优化': '搜索词诊断与否词',
      '多语言 Listing 内容生产': '本地化文案与合规检查', '智能库存备货': '销量预测与补货测算',
      '促销活动利润测算': '促销价与毛利影响', '评论与 VOC 分析': '评论痛点归因',
      '月度经营复盘': '月度对比与问题清单'
    };
    return M[name] || '可执行的工作流';
  }

  function sessionList() {
    const sessions = ((S.boot && S.boot.sessions) || []).filter(function (s) {
      if (!S.sessionQs) return true;
      return String(s.title || '').indexOf(S.sessionQs) >= 0;
    });
    if (!sessions.length) return '<div class="aiw-empty">暂无会话<div>点击「＋ 新建」开始</div></div>';
    return sessions.map(function (s) {
      const meta = [App.date(s.updatedAt)];
      if (s.site) meta.unshift(s.site);
      return '<div class="aiw-session' + (s.id === S.sessionId ? ' active' : '') + '" data-act="aiwb.openSession" data-id="' + esc(s.id) + '">' +
        '<div class="aiw-session-ico">▤</div>' +
        '<div class="aiw-session-tx"><b>' + esc(s.title) + (s.pinned ? ' ★' : '') + '</b>' +
        '<small>' + esc(meta.join(' · ')) + '</small></div>' +
        '<span class="aiw-session-ops">' +
        '<button data-act="aiwb.pinSession" data-id="' + esc(s.id) + '" title="收藏">' + (s.pinned ? '★' : '☆') + '</button>' +
        '<button data-act="aiwb.renameSession" data-id="' + esc(s.id) + '" title="重命名">✎</button>' +
        '<button data-act="aiwb.delSession" data-id="' + esc(s.id) + '" title="删除">✕</button>' +
        '</span></div>';
    }).join('');
  }

  /* ---------------- 中栏 ---------------- */
  /* ---------------- 中间：对话框（含上下文设置） ----------------
   * 以前中间只有对话、右边再放一个「分析对象与上下文」栏，
   * 但输入框上方已经显示当前上下文标签，右栏等于重复，还挤占对话宽度。
   * 现在把上下文做成对话框上方的可折叠条：需要时展开设置，平时收起。 */
  function colCenter() {
    return '<section class="aiw-center">' +
      '<div class="aiw-thread" id="aiwb-thread">' + thread() + '</div>' +
      inputBar() + '</section>';
  }

  function thread() {
    if (!S.messages.length && !S.task && !S.reports.length) return welcome();
    let html = '<div class="aiw-msgs">';
    S.messages.forEach(function (m, idx) {
      if (m.role === 'user') {
        html += '<div class="aiw-msg user"><div class="aiw-bubble">' + esc(m.text) + '</div><div class="aiw-avatar me">我</div></div>';
      } else {
        html += '<div class="aiw-msg bot"><div class="aiw-avatar ai">✦</div><div class="aiw-bubble">' +
          '<div class="aiw-answer">' + esc(m.text || '').replace(/\n/g, '<br>') + '</div>' +
          (m.taskId ? '<button class="aiw-link" data-act="aiwb.viewTask" data-id="' + esc(m.taskId) + '">查看执行过程 ›</button>' : '') +
          replyActions(m, idx) + extractCard(m) + archiveCard(m) +
          '</div></div>';
      }
    });
    html += '</div>';
    if (S.task) html += taskCard(S.task);
    /* 报告默认折叠成一条，点开再看：避免报告卡把对话区撑满，把回复和归档卡片埋掉 */
    S.reports.forEach(function (r) {
      const open = S.openReport === r.id;
      html += '<div class="aiw-rep-fold' + (open ? ' open' : '') + '">' +
        '<div class="aiw-rep-fold-h" data-act="aiwb.report.toggle" data-id="' + esc(r.id) + '">' +
        '<span class="aiw-rep-ico">▤</span><b>' + esc((r.report && r.report.title) || '分析报告') + '</b>' +
        '<span class="hint">' + (open ? '收起 ▴' : '展开查看 ▾') + '</span></div>' +
        (open ? reportCard(r) : '') + '</div>';
    });
    return html;
  }

  /* ---- 任务执行过程卡片（步骤状态全部来自真实返回） ---- */
  function taskCard(t) {
    const steps = arr(t.steps);
    const done = steps.filter(function (x) { return x.status === 'done'; }).length;
    const pct = steps.length ? Math.round(done / steps.length * 100) : 0;
    const stTone = t.status === 'done' ? 'green' : t.status === 'failed' ? 'red'
      : t.status === 'paused' ? 'orange' : 'blue';
    const stName = { done: '已完成', running: '执行中', failed: '失败', paused: '待确认', cancelled: '已取消' }[t.status] || t.status;
    return '<div class="aiw-task">' +
      '<div class="aiw-task-h"><span class="aiw-task-tt">' + esc(t.title || '任务') + '</span>' +
      '<span class="aiw-task-st ' + stTone + '">' + esc(stName) + '</span>' +
      '<span class="aiw-task-pct">' + pct + '%</span></div>' +
      '<div class="aiw-task-scope">' + esc(scopeLine(t)) + '</div>' +
      '<div class="aiw-steps">' + steps.map(function (s) {
        const cls = s.status === 'done' ? 'done' : s.status === 'failed' ? 'failed'
          : s.status === 'running' ? 'running' : s.status === 'waiting' ? 'waiting' : '';
        const ico = s.status === 'done' ? '✓' : s.status === 'failed' ? '✕' : s.status === 'running' ? '…' : '·';
        return '<div class="aiw-step ' + cls + '"><span class="aiw-step-dot">' + ico + '</span>' +
          '<div class="aiw-step-tx"><b>' + esc(s.label || '') + '</b>' +
          (s.tool ? '<span class="aiw-step-meta">' + esc(s.ms ? '已完成 · ' + s.ms + 'ms · ' : '') + esc(s.tool) + '</span>' : '') +
          (s.summary || s.summaryText ? '<div class="aiw-step-sum">' + esc(s.summary || s.summaryText) + '</div>' : '') +
          (s.error ? '<div class="aiw-step-err">' + esc(s.error) + '</div>' : '') +
          '</div></div>';
      }).join('') + '</div>' +
      (S.running ? '' : '<div class="aiw-task-f"><button class="btn xs" data-act="aiwb.taskCollapse">收起</button></div>') +
      '</div>';
  }

  function welcome() {
    const sug = (S.boot && S.boot.suggestions) || [];
    const questions = sug.length >= 6 ? sug.slice(0, 6) : [
      '帮我分析最近7天店铺经营情况。', '帮我诊断这个 ASIN 的 Listing。',
      '帮我分析广告 ACOS 上升的原因。', '帮我对比自家产品与竞品的差异。',
      '帮我计算下个月需要备多少货。', '帮我生成日本站 Listing 文案。'
    ];
    return '<div class="aiw-welcome">' +
      '<div class="aiw-w-copy"><div class="aiw-w-h">你好，我是 AI 总司令 <span>✦</span></div>' +
      '<div class="aiw-w-d">我可以基于你选择的店铺、Listing 或竞品数据，帮你分析问题、生成内容、制定运营策略，并输出可执行的工作方案。</div>' +
      '<div class="aiw-w-sugs">' + questions.map(function (q) {
        return '<button class="aiw-w-sug" data-act="aiwb.send" data-q="' + esc(q) + '">' + esc(q) + '</button>';
      }).join('') + '</div></div>' +
      '<div class="aiw-w-art">✦</div></div>';
  }

  /* ---- 每条 AI 回复的动作条：点赞 / 点踩 / 复制 / 保存 / 重新生成 / 下载 ---- */
  function replyActions(m, idx) {
    const mid = m.id || ('idx' + idx);
    const like = m.feedback === 'like';
    const dis = m.feedback === 'dislike';
    return '<div class="aiw-fb">' +
      '<button class="aiw-fb-btn' + (like ? ' on' : '') + '" data-act="aiwb.like" data-idx="' + idx + '" title="点赞（会触发知识沉淀）">👍 赞</button>' +
      '<button class="aiw-fb-btn' + (dis ? ' on red' : '') + '" data-act="aiwb.dislike" data-idx="' + idx + '" title="点踩并纠错">👎 踩</button>' +
      '<button class="aiw-fb-btn" data-act="aiwb.copy" data-idx="' + idx + '" title="复制">复制</button>' +
      '<button class="aiw-fb-btn" data-act="aiwb.save" data-idx="' + idx + '" title="保存为知识">保存</button>' +
      '<button class="aiw-fb-btn" data-act="aiwb.regen" data-idx="' + idx + '" title="重新生成">重新生成</button>' +
      '<button class="aiw-fb-btn" data-act="aiwb.download" data-idx="' + idx + '" title="下载">下载</button>' +
      (m.feedbackMsg ? '<span class="aiw-fb-tip">' + esc(m.feedbackMsg) + '</span>' : '') +
      '</div>';
  }

  /* ---- 主动提示：识别到你提供了新的产品资料 / 运营经验（无需先点赞） ---- */
  function extractCard(m) {
    const e = m.extract;
    if (!e || !e.suggestion) return '';
    const s = e.suggestion;
    const isFact = s.cls === 'productFact';
    const path = arr(s.location && s.location.kbPath).join(' / ') || '待定';
    return '<div class="kwarch">' +
      '<div class="kwarch-h">' + (isFact ? '发现可补充的产品资料' : '识别到可沉淀的运营经验') + '</div>' +
      '<div class="kwarch-body">' +
      '<div class="kwarch-row"><span>提示</span><b>' + esc(e.message || '') + '</b></div>' +
      (arr(e.gaps).length ? '<div class="kwarch-row"><span>可补充参数</span><b>' +
        esc(arr(e.gaps).map(function (g) { return g.key + '：' + g.value; }).join('；')) + '（新增）</b></div>' : '') +
      (arr(e.facts).length ? '<div class="kwarch-row"><span>提取内容</span><b>' +
        esc(arr(e.facts).map(function (g) { return g.key + '=' + g.value; }).join('；')) + '</b></div>' : '') +
      '<div class="kwarch-row"><span>关联产品</span><b>' + esc((s.productName || '') + ' ' + (s.asin || '')).trim() + '</b></div>' +
      '<div class="kwarch-row"><span>建议存储位置</span><b>' + esc(path) + '</b></div>' +
      (arr(s.conflict).length ? '<div class="kbc-conflict"><b>与已确认参数冲突，需你裁决</b>' + arr(s.conflict).map(function (c) {
        return '<div class="kbc-cf-row"><span>' + esc(c.field) + '</span><span>原：' + esc(c.oldValue) + '</span><span>新：' + esc(c.newValue) + '</span></div>';
      }).join('') + '</div>' : '') +
      '</div><div class="kwarch-ops">' +
      '<button class="btn primary xs" data-act="aiwb.sug.confirm" data-id="' + esc(s.id) + '">' + (isFact ? '确认补充' : '确认沉淀') + '</button>' +
      '<button class="btn xs" data-act="aiwb.sug.move" data-id="' + esc(s.id) + '">修改位置</button>' +
      '<button class="btn xs" data-act="aiwb.sug.ignore" data-id="' + esc(s.id) + '">仅本次使用</button>' +
      '</div></div>';
  }
  function archiveCard(m) {
    const s = m.suggestion;
    if (!s) return '';
    const sid = esc(s.id);
    const conf = arr(s.conflict);
    const path = arr(s.location && s.location.kbPath).join(' / ') || '待定';
    /* 主信息常显，细节折叠：卡片不撑爆对话区 */
    return '<div class="kwarch">' +
      '<div class="kwarch-h">✦ 这份内容有复用价值，已生成归档建议</div>' +
      '<div class="kwarch-body">' +
      '<div class="kwarch-row"><span>归档到</span><b>' + esc(path) + '</b></div>' +
      '<div class="kwarch-row"><span>名称</span><b>' + esc(s.name) + '</b></div>' +
      '<div class="kwarch-row"><span>类型</span><b>' + esc(s.clsName) + (s.asin ? ' · ' + esc(s.asin) : '') + (s.site ? ' · ' + esc(s.site) : '') + '</b></div>' +
      (conf.length ? '<div class="kbc-conflict"><b>与已确认参数冲突，需你裁决</b>' + conf.map(function (c) {
        return '<div class="kbc-cf-row"><span>' + esc(c.field) + '</span><span>原 ' + esc(c.oldValue) + ' → 新 ' + esc(c.newValue) + '</span></div>';
      }).join('') + '</div>' : '') +
      '<div class="kwarch-more" data-act="aiwb.sug.more" data-id="' + sid + '">' +
      (m.sugMore ? '收起详情 ▴' : '可见范围 / 来源 / 关联产品 ▾') + '</div>' +
      (m.sugMore ? '<div class="kwarch-row"><span>可见范围</span><b>' + esc(s.visibility === 'private' ? '仅自己' : '团队共享') + '</b></div>' +
        '<div class="kwarch-row"><span>关联产品</span><b>' + esc((s.productName || '') + ' ' + (s.asin || '')).trim() + '</b></div>' +
        '<div class="kwarch-row"><span>来源</span><b>' + esc(s.sourceAgentName || 'AI 总司令') + '</b></div>' +
        (s.sourceSession ? '<div class="kwarch-row"><span>原始对话</span><b><a href="#" data-act="aiwb.gosess" data-id="' + esc(s.sourceSession) + '">返回原对话 ›</a></b></div>' : '') : '') +
      '</div>' +
      '<div class="kwarch-ops">' +
      '<button class="btn primary xs" data-act="aiwb.sug.confirm" data-id="' + sid + '">确认归档</button>' +
      '<button class="btn xs" data-act="aiwb.sug.move" data-id="' + sid + '">改位置</button>' +
      '<button class="btn xs" data-act="aiwb.sug.rename" data-id="' + sid + '">改名</button>' +
      '<button class="btn xs" data-act="aiwb.sug.ignore" data-id="' + sid + '">暂不保存</button>' +
      '</div></div>';
  }

  function scopeLine(t) {
    const c = t.context || S.ctx;
    const parts = [];
    if (c && c.store && (c.store.storeName || c.store.site)) parts.push(c.store.storeName || c.store.site);
    if (c && c.range) parts.push(c.range.label);
    if (c && arr(c.listings).length) parts.push(arr(c.listings).length + ' 个自家 ASIN');
    if (c && arr(c.competitors).length) parts.push(arr(c.competitors).length + ' 个竞品');
    if (t.intent && t.intent.label) parts.push(t.intent.label);
    return '分析范围：' + (parts.length ? parts.join(' · ') : '未指定（使用工作台全部真实数据）');
  }

  /* ---- 结构化报告 ---- */
  function reportCard(r) {
    const rep = r.report;
    let html = '<div class="aiw-report">' +
      '<div class="aiw-rep-h"><span class="aiw-rep-ico">▤</span><b>' + esc(rep.title) + '</b>' +
      '<span class="aiw-rep-sub">' + esc(rep.subtitle || '') + '</span>' +
      '<span class="aiw-rep-ops">' +
      '<button data-act="aiwb.repExport" data-id="' + esc(r.id) + '" data-fmt="csv">导出</button>' +
      '<button data-act="aiwb.repSave" data-id="' + esc(r.id) + '">保存到项目</button>' +
      '<button data-act="aiwb.repTodo" data-id="' + esc(r.id) + '">创建待办</button>' +
      '</span></div>';
    if (arr(rep.kpis).length) {
      html += '<div class="aiw-kpis">' + rep.kpis.map(function (k) {
        const no = k.status === 'unavailable' || k.value === null || k.value === undefined;
        return '<div class="aiw-kpi' + (no ? ' na' : '') + '" title="' + esc(k.note || '') + '">' +
          '<span class="aiw-kpi-l">' + esc(k.label) + '</span>' +
          '<b class="aiw-kpi-v">' + (no ? '未接入' : esc(k.value)) + (no ? '' : '<i>' + esc(k.unit || '') + '</i>') + '</b>' +
          '<span class="aiw-kpi-n">' + esc(no ? (k.note || '无数据源') : (k.note || '')) + '</span></div>';
      }).join('') + '</div>';
    }
    const hasSeries = arr(rep.series).some(function (s) { return arr(s.points).length; });
    const tables = arr(rep.tables);
    const mid = '<div class="aiw-rep-mid">' +
      '<div class="aiw-rep-chart">' + (hasSeries ? renderChart(rep.series) : '<div class="aiw-na">该报告暂无真实时间序列<div>缺少数据源时不做估算</div></div>') + '</div>' +
      '<div class="aiw-rep-side">' +
      (arr(rep.issues).length ? '<div class="aiw-issues"><div class="aiw-issue-h">⚠ 关键问题</div>' +
        rep.issues.map(function (x) {
          return '<div class="aiw-issue"><span class="aiw-sev s-' + esc(x.severity || 'P2') + '">' + esc(x.severity || 'P2') + '</span>' +
            '<div><b>' + esc(x.title) + '</b><span>' + esc(x.detail) + '</span></div></div>';
        }).join('') + '</div>' : '') +
      (arr(rep.suggestions).length ? '<div class="aiw-sugs"><div class="aiw-issue-h ok">✓ 优化建议</div>' +
        rep.suggestions.map(function (x, i) {
          return '<div class="aiw-sug"><b>' + (i + 1) + '.</b><div>' + esc(x.text) + '</div></div>';
        }).join('') + '</div>' : '') +
      '</div></div>';
    html += mid;
    tables.forEach(function (tb) {
      if (!arr(tb.rows).length) return;
      html += '<div class="aiw-table-wrap"><div class="aiw-table-t">' + esc(tb.title) + '（' + tb.rows.length + '）</div>' +
        '<table class="aiw-table"><thead><tr>' + tb.columns.map(function (c) { return '<th>' + esc(c.label) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        tb.rows.map(function (row) {
          return '<tr>' + tb.columns.map(function (c) {
            const v = row[c.key];
            return '<td>' + (v === null || v === undefined || v === '' ? '<span class="aiw-na-cell">—</span>' : esc(v)) + '</td>';
          }).join('') + '</tr>';
        }).join('') + '</tbody></table></div>';
    });
    if (rep.datanote) html += '<div class="aiw-rep-note">' + esc(rep.datanote) + '</div>';
    if (arr(rep.sources).length) html += '<div class="aiw-rep-src">数据来源：' + esc(rep.sources.join('；')) + '</div>';
    html += '<div class="aiw-rep-f">' +
      '<button data-act="aiwb.repCopy" data-id="' + esc(r.id) + '">复制内容</button>' +
      '<button data-act="aiwb.repExport" data-id="' + esc(r.id) + '" data-fmt="csv">下载报告</button>' +
      '<button data-act="aiwb.repExport" data-id="' + esc(r.id) + '" data-fmt="json">导出 JSON</button>' +
      '<button data-act="aiwb.repAsk" data-id="' + esc(r.id) + '">继续追问</button>' +
      '</div></div>';
    return html;
  }

  function renderChart(series) {
    const s0 = arr(series)[0];
    const pts = arr(s0.points);
    if (!pts.length) return '<div class="aiw-na">暂无趋势数据</div>';
    const W = 360, H = 150, L = 34, R = 8, T = 10, B = 22;
    const vals = pts.map(function (p) { return Number(p.value) || 0; });
    let min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
    if (min === max) { min = min - 1; max = max + 1; }
    const pad = (max - min) * 0.15; min -= pad; max += pad;
    const x = function (i) { return L + (pts.length === 1 ? (W - L - R) / 2 : i * (W - L - R) / (pts.length - 1)); };
    const y = function (v) { return T + (max - v) * (H - T - B) / (max - min); };
    const isBar = s0.kind === 'bar';
    let marks = '';
    if (isBar) {
      const bw = Math.max(6, (W - L - R) / pts.length * 0.55);
      marks = pts.map(function (p, i) {
        const yy = y(p.value);
        return '<rect x="' + (x(i) - bw / 2).toFixed(1) + '" y="' + yy.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(1, (H - B - yy)).toFixed(1) + '" rx="2" fill="var(--primary)" opacity=".75"><title>' + esc(p.date) + '：' + esc(p.value) + '</title></rect>';
      }).join('');
    } else {
      const path = pts.map(function (p, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(p.value).toFixed(1); }).join(' ');
      marks = '<path d="' + path + '" fill="none" stroke="var(--primary)" stroke-width="2" stroke-linejoin="round"/>';
    }
    const step = Math.max(1, Math.ceil(pts.length / 6));
    const xl = pts.map(function (p, i) {
      if (i % step !== 0 && i !== pts.length - 1) return '';
      const t = String(p.date || '').slice(-5);
      return '<text x="' + x(i).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle" font-size="7" fill="var(--text-3)">' + esc(t) + '</text>';
    }).join('');
    const grid = [0, 0.5, 1].map(function (f) {
      const yy = T + f * (H - T - B);
      return '<line x1="' + L + '" y1="' + yy + '" x2="' + (W - R) + '" y2="' + yy + '" stroke="var(--border)"/>';
    }).join('');
    return '<div class="aiw-chart-t">' + esc(s0.label) + '<small>' + esc(s0.source || '') + '</small></div>' +
      '<svg viewBox="0 0 ' + W + ' ' + H + '" class="aiw-svg">' + grid + marks + xl + '</svg>' +
      (arr(series).length > 1 ? '<div class="aiw-chart-t2">' + arr(series).slice(1).map(function (s) {
        return '<div class="aiw-mini-line"><b>' + esc(s.label) + '</b><span>' + arr(s.points).length + ' 个数据点</span></div>';
      }).join('') + '</div>' : '');
  }
  function short(s, n) { const x = String(s || '').replace(/\s+/g, ' '); return x.length > n ? x.slice(0, n) + '…' : x; }
  function arr(x) { return Array.isArray(x) ? x : []; }

  /* ---- 输入栏 ---- */
  function inputBar() {
    const ctxLabels = (S.ctx && S.ctx._labels) || [];
    return '<div class="aiw-input-wrap">' +
      (ctxLabels.length ? '<div class="aiw-input-ctx">' + ctxLabels.map(function (l) {
        return '<span class="aiw-ctx-chip">' + esc(l.label) + '</span>';
      }).join('') + '</div>' : '') +
      '<div class="aiw-input-row">' +
      '<button class="aiw-plus" data-act="aiwb.attach" title="引用数据 / 上传文件">＋</button>' +
      '<textarea id="aiwbInput" class="aiw-input" rows="1" placeholder="继续输入你的问题，例如：帮我制定下周的广告优化方案"' +
      (S.running ? ' disabled' : '') + '>' + esc(S.input) + '</textarea>' +
      '<button class="aiw-send" data-act="aiwb.send" ' + (S.running ? 'disabled' : '') + '>➤</button>' +
      '</div><input type="file" id="aiwbFileInput" multiple hidden /></div>';
  }

  /* ---------------- 右栏：分析对象与数据上下文 ---------------- */
  function colRight() {
    if (S.rightCollapsed) return '';
    const tabs = [['store', '店铺维度'], ['listing', 'Listing 维度'], ['competitor', '竞品维度']];
    const opts = (S.boot && S.boot.ctxOptions) || {};
    return '<aside class="aiw-right">' +
      '<div class="aiw-r-head"><b>分析对象与上下文</b></div>' +
      '<div class="aiw-r-tabs">' + tabs.map(function (t) {
        return '<button class="' + (S.ctxTab === t[0] ? 'active' : '') + '" data-act="aiwb.ctxTab" data-tab="' + t[0] + '">' + t[1] + '</button>';
      }).join('') + '</div>' +
      '<div class="aiw-r-body">' + ctxBody(opts) + '</div>' +
      ctxFooter() + '</aside>';
  }

  /* 上下文表单：三个维度共用一套真实控件（店铺 / Listing / 竞品） */
  function ctxBody(opts) {
    const d = S.ctxDraft;
    if (S.ctxTab === 'store') {
      const stores = arr(opts.stores);
      const ranges = arr(opts.ranges);
      const types = arr(opts.dataTypes);
      return '<div class="aiw-rsec"><div class="aiw-rl">选择店铺</div>' +
        '<select class="input sm" data-field="ctxStore" style="width:100%">' +
        '<option value="">请选择店铺</option>' + stores.map(function (s) {
          return '<option value="' + esc(s.site) + '"' + (d.store.site === s.site ? ' selected' : '') + '>' +
            esc(s.name) + (s.connected ? '' : '（无监控商品）') + '</option>';
        }).join('') + '</select>' +
        (d.store.site ? '<div class="aiw-rhint">该站点监控商品 ' + ((stores.find(function (s) { return s.site === d.store.site; }) || {}).productCount || 0) + ' 个</div>' : '') +
        '</div>' +
        '<div class="aiw-rsec"><div class="aiw-rl">数据时间范围</div>' +
        '<select class="input sm" data-field="ctxRange" style="width:100%">' + ranges.map(function (r) {
          return '<option value="' + r.key + '"' + (d.range.key === r.key ? ' selected' : '') + '>' + esc(r.label) + '</option>';
        }).join('') + '</select></div>' +
        '<div class="aiw-rsec"><div class="aiw-rl">分析数据类型（可多选）</div>' +
        '<div class="aiw-types">' + types.map(function (t) {
          const on = d.dataTypes.indexOf(t.key) >= 0;
          const avail = t.status === 'available';
          return '<label class="aiw-type' + (on ? ' on' : '') + (avail ? '' : ' off') + '" title="' + esc(t.detail) + '">' +
            '<input type="checkbox" data-field="ctxType" value="' + esc(t.key) + '" ' + (on ? 'checked' : '') + ' />' +
            '<span>' + esc(t.label) + '</span>' +
            (avail ? '' : '<i class="aiw-type-tag">' + (t.status === 'idle' ? '无数据' : '未接入') + '</i>') +
            '</label>';
        }).join('') + '</div>' +
        '<div class="aiw-rhint">灰色为未接入/暂无数据，选中后会在分析中明确标注不可用</div></div>';
    }
    if (S.ctxTab === 'listing') {
      const list = arr(opts.listings);
      const ldata = arr(opts.listingData);
      return '<div class="aiw-rsec"><div class="aiw-rl">搜索商品</div>' +
        '<input class="input sm" id="aiwListQ" placeholder="商品名称 / ASIN / SKU" style="width:100%" /></div>' +
        '<div class="aiw-rsec"><div class="aiw-rl">选择自家商品（已选 ' + d.listings.length + '）</div>' +
        '<div class="aiw-plist">' + (list.length ? list.map(function (p) {
          const on = d.listings.indexOf(p.asin) >= 0;
          return '<label class="aiw-pitem' + (on ? ' on' : '') + '" data-search="' + esc((p.name + ' ' + p.asin + ' ' + p.sku).toLowerCase()) + '">' +
            '<input type="checkbox" data-field="ctxListing" value="' + esc(p.asin) + '" ' + (on ? 'checked' : '') + ' />' +
            (p.image ? '<img src="' + esc(p.image) + '" class="aiw-pimg" />' : '<span class="aiw-pimg ph"></span>') +
            '<span class="aiw-ptx"><b>' + esc(p.name) + '</b>' +
            '<small>' + esc(p.asin) + (p.sku ? ' · ' + esc(p.sku) : '') + ' · ' + esc(p.siteLabel) + '</small></span>' +
            '<span class="aiw-pprice">' + (p.price ? esc(p.price) : '—') + '</span></label>';
        }).join('') : '<div class="aiw-empty">产品库暂无商品</div>') + '</div></div>' +
        '<div class="aiw-rsec"><div class="aiw-rl">引用数据（可多选）</div>' +
        '<div class="aiw-types aiw-types-1">' + ldata.map(function (t) {
          const on = d.listingData.indexOf(t.key) >= 0;
          return '<label class="aiw-type' + (on ? ' on' : '') + (t.ok ? '' : ' off') + '" title="' + esc(t.source) + '">' +
            '<input type="checkbox" data-field="ctxListingData" value="' + esc(t.key) + '" ' + (on ? 'checked' : '') + ' />' +
            '<span>' + esc(t.label) + '</span>' + (t.ok ? '' : '<i class="aiw-type-tag">未接入</i>') + '</label>';
        }).join('') + '</div></div>';
    }
    // competitor
    const comps = arr(opts.competitors);
    const cdata = arr(opts.competitorData);
    return '<div class="aiw-rsec"><div class="aiw-rl">+ 添加竞品 ASIN</div>' +
      '<div class="aiw-addrow"><input class="input sm" id="aiwCompAsin" placeholder="B0XXXXXXXX" />' +
      '<button class="btn sm" data-act="aiwb.addComp">添加</button></div></div>' +
      '<div class="aiw-rsec"><div class="aiw-rl">竞品列表（已选 ' + d.competitors.length + '）</div>' +
      '<div class="aiw-plist">' + (comps.length ? comps.map(function (c) {
        const on = d.competitors.indexOf(c.asin) >= 0;
        return '<label class="aiw-pitem' + (on ? ' on' : '') + '">' +
          '<input type="checkbox" data-field="ctxComp" value="' + esc(c.asin) + '" ' + (on ? 'checked' : '') + ' />' +
          '<span class="aiw-ptx"><b>' + esc(c.name) + '</b>' +
          '<small>' + esc(c.asin) + ' · ' + esc(c.siteLabel) + (c.brand ? ' · ' + esc(c.brand) : '') + '</small></span>' +
          '<span class="aiw-pprice">' + (c.price ? esc(c.price) : '—') + '</span></label>';
      }).join('') : '<div class="aiw-empty">竞品库为空<div>可直接输入 ASIN 添加</div></div>') + '</div></div>' +
      '<div class="aiw-rsec"><div class="aiw-rl">引用竞品数据</div>' +
      '<div class="aiw-types aiw-types-1">' + cdata.map(function (t) {
        const on = d.competitorData.indexOf(t.key) >= 0;
        return '<label class="aiw-type' + (on ? ' on' : '') + (t.ok ? '' : ' off') + '" title="' + esc(t.source) + '">' +
          '<input type="checkbox" data-field="ctxCompData" value="' + esc(t.key) + '" ' + (on ? 'checked' : '') + ' />' +
          '<span>' + esc(t.label) + '</span>' + (t.ok ? '' : '<i class="aiw-type-tag">未接入</i>') + '</label>';
      }).join('') + '</div></div>';
  }

  function ctxFooter() {
    const labels = (S.ctxDraft && S.ctxDraft._labels) || draftLabels();
    return '<div class="aiw-r-foot">' +
      '<div class="aiw-rl">已选上下文</div>' +
      '<div class="aiw-ctx-tags">' + (labels.length ? labels.map(function (l) {
        return '<span class="aiw-tag">' + esc(l.label) + '<button data-act="aiwb.ctxRemove" data-key="' + esc(l.key) + '">×</button></span>';
      }).join('') : '<span class="aiw-rhint">尚未选择任何数据</span>') + '</div>' +
      '<div class="aiw-r-foot-ops">' +
      '<button class="btn sm" data-act="aiwb.ctxClear">清空</button>' +
      '<button class="btn primary sm" data-act="aiwb.ctxApply" style="flex:1">应用并分析</button></div></div>';
  }

  function draftLabels() {
    const d = S.ctxDraft || emptyCtx();
    const opts = (S.boot && S.boot.ctxOptions) || {};
    const out = [];
    if (d.store.site) {
      const st = arr(opts.stores).find(function (s) { return s.site === d.store.site; });
      out.push({ key: 'store', label: '店铺：' + (st ? st.name : d.store.site) });
    }
    const rg = arr(opts.ranges).find(function (r) { return r.key === d.range.key; });
    if (rg) out.push({ key: 'range', label: '时间：' + rg.label });
    if (d.listings.length) out.push({ key: 'listings', label: '自家商品：' + d.listings.length + ' 个 ASIN' });
    if (d.competitors.length) out.push({ key: 'competitors', label: '竞品：' + d.competitors.length + ' 个 ASIN' });
    if (d.dataTypes.length) {
      const names = d.dataTypes.map(function (k) {
        const t = arr(opts.dataTypes).find(function (x) { return x.key === k; });
        return t ? t.label : k;
      });
      out.push({ key: 'data', label: '数据：' + names.slice(0, 3).join('、') + (names.length > 3 ? ' 等' : '') });
    }
    return out;
  }

  /* ---------------- 交互动作 ---------------- */
  A['aiwb.refresh'] = function () { return AW.init(true); };
  /* 切换模型：直接下拉选择，未配置的会提示去配置 */
  A['aiwb.modelPick'] = async function (val) {
    const parts = String(val || '').split('::');
    const provider = parts[0];
    const model = parts[1] || '';
    const r = await App.call('llm.select', { provider: provider, model: model });
    if (!r.ok) {
      const pv = ((S.boot.model || {}).providers || []).find(function (p) { return p.key === provider; });
      return App.modal({ title: '该模型尚未配置',
        body: '<div class="notice">' + esc(pv ? pv.label : provider) + ' 还没有 Save API Key，无法直接使用。</div>' +
          '<div class="form-row">请前往「模型连接器配置」填写 API Key 后即可切换。</div>',
        footer: '<button class="btn" data-act="modal-close">取消</button>' +
          '<button class="btn primary" data-act="nav-view" data-view="modelconfig">去配置 ›</button>' });
    }
    if (r.status) S.boot.model = r.status;
    App.render();
    App.toast('已切换到 ' + ((r.status && r.status.text && r.status.text.providerName) || provider) +
      (r.status && r.status.text && r.status.text.model ? ' · ' + r.status.text.model : ''), 'ok');
  };
  A['aiwb.modelConfig'] = function () { App.navigateView('modelconfig'); };

  /* ---- 快捷指令 ---- */
  A['aiwb.quickRun'] = async function (ds) {
    const c = quickList().find(function (x) { return x.key === ds.key; });
    if (!c) return;
    // 缺少必要上下文时提示选择，不自动执行不明确的任务
    const draft = S.ctxDraft || emptyCtx();
    const hasSubject = !!draft.store.site || draft.listings.length > 0 || draft.competitors.length > 0;
    if (!hasSubject) {
      return App.modal({ title: '需要先选择分析对象',
        body: '<div class="notice">执行「' + esc(c.label) + '」需要先确定分析对象，请在右侧「分析对象与上下文」中选择店铺、自家商品或竞品。' +
          '<div class="hint">也可以直接在对话框输入问题，我会使用工作台全部真实数据。</div></div>' +
          '<div class="form-row"><label>或直接使用建议问题</label>' +
          '<div class="hint">' + esc(c.q) + '</div></div>',
        footer: '<button class="btn" data-act="modal-close">去选择数据</button>' +
          '<button class="btn primary" data-act="aiwb.quickForce" data-key="' + esc(c.key) + '">仍然执行</button>' });
    }
    const input = document.getElementById('aiwbInput');
    if (input) { input.value = c.q; S.input = c.q; }
    return A['aiwb.send']({ q: c.q });
  };
  A['aiwb.quickForce'] = function (ds) {
    const c = quickList().find(function (x) { return x.key === ds.key; });
    App.closeModal();
    if (c) A['aiwb.send']({ q: c.q });
  };
  A['aiwb.quickConfig'] = function () {
    const all = QUICK_CMDS;
    const cur = quickList().map(function (c) { return c.key; });
    App.modal({ title: '快捷指令配置', cls: 'wide',
      body: '<div class="notice">勾选要显示的快捷指令，顺序与勾选顺序一致。快捷指令不是独立页面，只是对话中的任务入口。</div>' +
        all.map(function (c) {
          return '<label class="check-line"><input type="checkbox" data-quick="' + esc(c.key) + '" ' +
            (cur.indexOf(c.key) >= 0 ? 'checked' : '') + ' /> <b>' + esc(c.label) + '</b>' +
            '<span class="hint">' + esc(c.desc) + '</span></label>';
        }).join(''),
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="aiwb.quickSave">保存</button>' });
  };
  A['aiwb.quickSave'] = async function () {
    const ids = Array.prototype.slice.call(document.querySelectorAll('[data-quick]:checked')).map(function (x) { return x.dataset.quick; });
    if (!ids.length) return App.toast('至少保留一个快捷指令', 'error');
    S.quickCmds = ids.map(function (id) { return QUICK_CMDS.find(function (c) { return c.key === id; }); }).filter(Boolean);
    await App.call('home.tools.save', { list: [] }); // 保持接口一致（容错）
    App.closeModal(); App.render(); App.toast('快捷指令已更新', 'ok');
  };

  /* ---- 工作流 ---- */
  A['aiwb.runWorkflow'] = function (ds) {
    const name = ds.name;
    return A['aiwb.send']({ q: '执行工作流：' + name + '。请按步骤执行并输出成果。' });
  };
  A['aiwb.wfConfig'] = function () {
    const all = (S.boot && S.boot.callableApps) || [];
    const wfs = all.filter(function (a) { return a.type === 'workflow'; });
    App.modal({ title: '添加工作流', cls: 'wide',
      body: '<div class="notice">工作流统一读取自 AI 应用中心，AI 总司令不重复开发执行逻辑。</div>' +
        (wfs.length ? wfs.map(function (a) {
          return '<div class="form-row"><b>' + esc(a.name) + '</b> ' + App.badge('可运行', 'green') +
            '<div class="hint">' + esc(a.description || '') + '</div>' +
            '<button class="btn sm" data-act="aiwb.runWorkflow" data-name="' + esc(a.name) + '">运行</button></div>';
        }).join('') : '<div class="hint">AI 应用中心暂无工作流，可先到「AI 应用中心 → 工作流中心」创建。</div>') +
        '<div class="sec-title">可添加的工作流模板</div>' + WF_MORE.map(function (n) {
          return '<span class="unsourced-chip">' + esc(n) + '</span>';
        }).join(''),
      footer: '<button class="btn" data-act="modal-close">关闭</button>' });
  };

  /* ---- 数据上下文 ---- */
  A['aiwb.ctxTab'] = function (ds) { S.ctxTab = ds.tab; App.render(); };
  A['aiwb.ctxRemove'] = function (ds) {
    const d = S.ctxDraft;
    if (ds.key === 'store') { d.store = { site: '', storeId: '', storeName: '', allProducts: true, groups: [] }; }
    if (ds.key === 'range') { d.range = { key: '7d', label: '最近 7 天' }; }
    if (ds.key === 'data') d.dataTypes = [];
    if (ds.key === 'listings') d.listings = [];
    if (ds.key === 'competitors') d.competitors = [];
    App.render();
  };
  A['aiwb.ctxClear'] = function () { S.ctxDraft = emptyCtx(); App.render(); };
  A['aiwb.ctxApply'] = async function () {
    const d = S.ctxDraft || emptyCtx();
    const sum = await App.call('ai.context.summary', { context: d });
    if (!sum.ok) return App.toast('上下文校验失败', 'error');
    if (!sum.ready) {
      return App.toast('还缺少：' + (sum.missing || []).join('、'), 'error');
    }
    S.ctx = Object.assign({}, d, { _labels: sum.labels, _prompt: sum.prompt, _unavailable: sum.unavailable });
    App.render();
    App.toast('已应用数据上下文（' + sum.labels.length + ' 项）', 'ok');
    const input = document.getElementById('aiwbInput');
    if (input) input.focus();
  };
  A['aiwb.addComp'] = function () {
    const el = document.getElementById('aiwCompAsin');
    const asin = String(el && el.value || '').trim().toUpperCase();
    if (!/^B0[A-Z0-9]{8}$/.test(asin)) return App.toast('请输入有效 ASIN（如 B0DT4RGDSJ）', 'error');
    const d = S.ctxDraft;
    if (d.competitors.indexOf(asin) < 0) d.competitors.push(asin);
    el.value = '';
    App.render();
    App.toast('已添加竞品 ' + asin + '（未采集的字段会标注不可用）', 'ok');
  };

  /* ---- 报告与成果 ---- */
  /* ===== 每条 AI 回复的反馈与知识沉淀（真实落库，不伪造结果） ===== */
  function msgAt(idx) { return S.messages[Number(idx)]; }
  async function sendFeedback(kind, m, extra) {
    return App.call('kg.feedback', Object.assign({
      kind: kind, agentKey: 'chief', agentId: 'A00000101',
      sessionId: S.sessionId || '', messageId: m.mid || ('m' + (S.sessionId || '') + '_' + Date.now()),
      taskId: m.taskId || '', content: m.text || '',
      userId: (S.boot && S.boot.user && S.boot.user.id) || (w.App.session && w.App.session.user && w.App.session.user.id) || '',
      user: App.actor && App.actor()
    }, extra || {}));
  }

  A['aiwb.like'] = async function (ds, el) {
    const m = msgAt(ds.idx);
    if (!m) return;
    if (m.feedback === 'like') return App.toast('已经点过赞了');
    if (el && el.disabled) return;
    if (el) el.disabled = true;
    const r = await App.call('kg.like', {
      agentKey: 'chief', agentName: 'AI 总司令', sessionId: S.sessionId || '',
      messageId: m.mid || ('m' + S.sessionId + '_' + ds.idx),
      taskId: m.taskId || '', content: m.text || '',
      user: (S.boot && S.boot.user) || {}, userId: (S.boot && S.boot.user && S.boot.user.id) || '',
      summary: (m.text || '').slice(0, 300)
    });
    if (el) el.disabled = false;
    if (!r || !r.ok) return App.toast((r && r.error) || '操作失败', 'error');
    m.feedback = 'like';
    m.feedbackMsg = r.message || '';
    m.extract = null;
    m.suggestion = r.suggestion || null;
    if (r.autoArchived) m.suggestion = null;
    scrollThread();
    App.toast(r.message || '已记录反馈', 'ok');
  };

  A['aiwb.dislike'] = function (ds) {
    const m = msgAt(ds.idx);
    if (!m) return;
    App.call('kg.settings', {}).then(function (r) {
      const reasons = (r && r.reasons) || ['产品信息错误', '数据不准确', '分析逻辑错误', '不符合运营实际', '内容不完整', '表达不符合要求', '其他原因'];
      App.modal({ title: '哪里有问题？',
        body: '<div class="hint" style="margin-bottom:8px">被点踩的错误成果不会进入已确认知识库。如果你给出正确做法，系统会提取为可复用的纠错知识。</div>' +
          '<div class="form-row"><label>问题类型</label><select class="input" data-field="fdReason">' +
          reasons.map(function (x) { return '<option value="' + esc(x) + '">' + esc(x) + '</option>'; }).join('') + '</select></div>' +
          '<div class="form-row"><label>正确的做法 / 纠正内容（可选，填写后会生成纠错知识建议）</label>' +
          '<textarea class="input" data-field="fdCorrect" rows="4" placeholder="例如：采样率应为 48kHz，不是 44.1kHz；说明书里写的是 USB-C 供电"></textarea></div>',
        footer: '<button class="btn" data-act="modal-close">取消</button>' +
          '<button class="btn primary" data-act="aiwb.dislike.save" data-idx="' + esc(ds.idx) + '">提交反馈</button>' });
    });
  };
  A['aiwb.dislike.save'] = async function (ds) {
    const m = msgAt(ds.idx);
    const g = function (n) { const e = document.querySelector('[data-field="' + n + '"]'); return e ? e.value.trim() : ''; };
    const r = await App.call('kg.dislike', {
      agentKey: 'chief', agentName: 'AI 总司令', sessionId: S.sessionId || '',
      messageId: m.mid || ('m' + S.sessionId + '_' + ds.idx), content: m.text || '',
      reason: g('fdReason'), correction: g('fdCorrect'),
      user: (S.boot && S.boot.user) || {}, userId: (S.boot && S.boot.user && S.boot.user.id) || ''
    });
    if (!r || !r.ok) return App.toast((r && r.error) || '提交失败', 'error');
    App.modalClose();
    m.feedback = 'dislike';
    m.feedbackMsg = r.message || '';
    m.suggestion = r.suggestion || null;
    App.render();
    App.toast(r.message || '已记录反馈', 'ok');
  };

  A['aiwb.copy'] = async function (ds) {
    const m = msgAt(ds.idx);
    if (!m) return;
    const txt = m.text || '';
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(txt);
      else {
        const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta);
        ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
      }
      await sendFeedback('copy', m);
      App.toast('已复制', 'ok');
    } catch (e) { App.toast('复制失败：' + e.message, 'error'); }
  };

  A['aiwb.save'] = async function (ds) {
    const m = msgAt(ds.idx);
    if (!m) return;
    /* 保存 = 立即生成归档建议（与点赞同一条沉淀链路，但语义上就是「我要存」） */
    const r = await App.call('kg.like', {
      agentKey: 'chief', agentName: 'AI 总司令', sessionId: S.sessionId || '',
      messageId: m.mid || ('m' + S.sessionId + '_' + ds.idx),
      taskId: m.taskId || '', content: m.text || '',
      user: (S.boot && S.boot.user) || {}, userId: (S.boot && S.boot.user && S.boot.user.id) || ''
    });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    m.suggestion = r.suggestion || null;
    scrollThread();
    App.toast(r.message || '已生成归档建议', 'ok');
  };

  A['aiwb.regen'] = async function (ds) {
    const m = msgAt(ds.idx);
    if (!m) return;
    /* 找它上面最近的一条用户提问，重新走一遍真实执行 */
    let q = '';
    for (let i = ds.idx - 1; i >= 0; i--) {
      if (S.messages[i].role === 'user') { q = S.messages[i].text; break; }
    }
    if (!q) return App.toast('找不到对应的问题，无法重新生成', 'error');
    S.messages.splice(ds.idx, 1);
    App.render();
    return A['aiwb.send']({ q: '请重新回答上一个问题：' + q });
  };

  A['aiwb.download'] = function (ds) {
    const m = msgAt(ds.idx);
    if (!m) return;
    const blob = new Blob(['\ufeff' + (m.text || '')], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = 'AI回复-' + new Date().toISOString().slice(0, 10) + '.txt'; a.click();
    URL.revokeObjectURL(a.href);
    sendFeedback('download', m);
    App.toast('已下载', 'ok');
  };

  /* ---- 归档卡片操作 ---- */
  A['aiwb.sug.confirm'] = async function (ds) {
    const r = await App.call('kg.suggestion.archive', { suggestionId: ds.id, user: App.actor && App.actor() });
    if (r && r.conflict && r.conflict.length) return conflictDialog(ds.id, r.conflict);
    if (!r || !r.ok) return App.toast((r && r.error) || '归档失败', 'error');
    App.toast(r.message || '已归档', 'ok');
    markArchived(ds.id, r);
  };

  /* 参数冲突：必须由人裁决，绝不自动覆盖已确认数据 */
  function conflictDialog(sid, conflicts) {
    App.modal({ title: '检测到参数冲突',
      body: '<div class="notice">新资料与产品库中<b>已确认</b>的参数不一致。系统不会自动覆盖，请选择如何处理：</div>' +
        conflicts.map(function (c, i) {
          return '<div class="cf-row"><div class="cf-k">' + esc(c.field) + '</div>' +
            '<label class="cf-opt"><input type="radio" name="cf' + i + '" value="new" checked /> 使用新值：<b>' + esc(c.newValue) + '</b>（' + esc(c.newSource) + '）</label>' +
            '<label class="cf-opt"><input type="radio" name="cf' + i + '" value="old" /> 保留原值：<b>' + esc(c.oldValue) + '</b>（' + esc(c.oldSource) + '）</label>' +
            '</div>';
        }).join('') +
        '<div class="hint">选择「使用新值」会更新产品库参数，旧值保留在历史版本里可查；选择「保留原值」则只把这份资料归档，不改产品数据。</div>',
      footer: '<button class="btn" data-act="modal-close">暂不处理</button>' +
        '<button class="btn primary" data-act="aiwb.sug.conflict.save" data-id="' + esc(sid) + '">确认并归档</button>' });
  }
  A['aiwb.sug.conflict.save'] = async function (ds) {
    const choice = document.querySelector('input[name="cf0"]:checked');
    const mode = choice ? choice.value : 'new';
    const r = await App.call('kg.suggestion.archive', {
      suggestionId: ds.id, user: App.actor && App.actor(),
      conflictResolved: mode === 'new' ? 'use-new' : 'keep-old',
      /* 选「保留原值」时不写数据，只归档 */
      skipDataWrite: mode === 'old'
    });
    if (!r || !r.ok) return App.toast((r && r.error) || '归档失败', 'error');
    App.modalClose();
    App.toast(r.message || '已归档', 'ok');
    markArchived(ds.id, r);
  };
  function markArchived(sid, res) {
    S.messages.forEach(function (m) {
      if (m.suggestion && m.suggestion.id === sid) {
        m.suggestion = null;
        m.feedbackMsg = res && res.folderPath ? '已归档到「' + res.folderPath + '」' : '已归档';
      }
    });
    App.render();
  }
  A['aiwb.sug.more'] = function (ds) {
    const m = S.messages.find(function (x) { return x.suggestion && x.suggestion.id === ds.id; });
    if (!m) return;
    m.sugMore = !m.sugMore;
    App.render();
  };
  A['aiwb.sug.ignore'] = async function (ds) {
    const r = await App.call('kg.suggestion.ignore', { id: ds.id, user: App.actor && App.actor() });
    if (!r || !r.ok) return App.toast((r && r.error) || '失败', 'error');
    markArchived(ds.id, { folderPath: '' });
    App.toast('已按「暂不保存」处理', 'ok');
  };
  A['aiwb.sug.rename'] = function (ds) {
    App.modal({ title: '修改文件名',
      body: '<div class="form-row"><label>文件名称</label><input class="input" data-field="awSugName" /></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="aiwb.sug.rename.save" data-id="' + esc(ds.id) + '">保存并归档</button>' });
  };
  A['aiwb.sug.rename.save'] = async function (ds) {
    const e = document.querySelector('[data-field="awSugName"]');
    const r = await App.call('kg.suggestion.archive', { suggestionId: ds.id, name: e ? e.value.trim() : '', user: App.actor && App.actor() });
    if (!r || !r.ok) return App.toast((r && r.error) || '失败', 'error');
    App.modalClose(); App.toast(r.message || '已归档', 'ok'); markArchived(ds.id, r);
  };
  A['aiwb.sug.vis'] = function (ds) {
    App.modal({ title: '修改可见范围',
      body: '<div class="form-row"><label>谁可以看这份知识</label><select class="input" data-field="awSugVis">' +
        '<option value="team">团队共享</option><option value="private">仅自己</option></select></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="aiwb.sug.vis.save" data-id="' + esc(ds.id) + '">保存并归档</button>' });
  };
  A['aiwb.sug.vis.save'] = async function (ds) {
    const e = document.querySelector('[data-field="awSugVis"]');
    const r = await App.call('kg.suggestion.archive', { suggestionId: ds.id, visibility: e ? e.value : 'team', user: App.actor && App.actor() });
    if (!r || !r.ok) return App.toast((r && r.error) || '失败', 'error');
    App.modalClose(); App.toast(r.message || '已归档', 'ok'); markArchived(ds.id, r);
  };
  A['aiwb.sug.move'] = function (ds) {
    App.modal({ title: '修改归档位置',
      body: '<div class="form-row"><label>目标位置（用 / 分隔层级）</label>' +
        '<input class="input" data-field="awSugPath" placeholder="如：运营知识库 / 关键词运营" /></div>' +
        '<div class="form-row"><label>或者直接用一句话告诉我</label>' +
        '<input class="input" data-field="awSugInstr" placeholder="如：这个不要放到产品知识库，帮我放到运营知识库的优秀 Listing 案例里面" /></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn" data-act="aiwb.sug.move.instr" data-id="' + esc(ds.id) + '">按一句话调整</button>' +
        '<button class="btn primary" data-act="aiwb.sug.move.save" data-id="' + esc(ds.id) + '">保存并归档</button>' });
  };
  A['aiwb.sug.move.instr'] = async function (ds) {
    const e = document.querySelector('[data-field="awSugInstr"]');
    const r = await App.call('kg.suggestion.reinterpret', { suggestionId: ds.id, instruction: e ? e.value : '' });
    if (!r || !r.ok) return App.toast((r && r.error) || '没听懂', 'error');
    const p = document.querySelector('[data-field="awSugPath"]');
    if (p) p.value = arr(r.kbPath).join(' / ');
    App.toast(r.message, 'ok');
  };
  A['aiwb.sug.move.save'] = async function (ds) {
    const e = document.querySelector('[data-field="awSugPath"]');
    const path = (e ? e.value : '').split('/').map(function (x) { return x.trim(); }).filter(Boolean);
    if (!path.length) return App.toast('请填写目标位置', 'error');
    const r = await App.call('kg.suggestion.archive', { suggestionId: ds.id, kbPath: path, user: App.actor && App.actor() });
    if (!r || !r.ok) return App.toast((r && r.error) || '失败', 'error');
    App.modalClose(); App.toast(r.message || '已归档', 'ok'); markArchived(ds.id, r);
  };
  A['aiwb.gosess'] = function (ds, el) {
    if (el && el.preventDefault) el.preventDefault();
    A['aiwb.openSession']({ id: ds.id });
  };

  A['aiwb.repCopy'] = function (ds) {    const r = S.reports.find(function (x) { return x.id === ds.id; });
    if (!r) return;
    const rep = r.report;
    const txt = [rep.title + (rep.subtitle || '')].concat(
      rep.kpis.map(function (k) { return k.label + '：' + (k.value === null || k.value === undefined ? '未接入' : k.value + (k.unit || '')); }),
      ['', '关键问题'], arr(rep.issues).map(function (x) { return '· [' + x.severity + '] ' + x.title + '：' + x.detail; }),
      ['', '优化建议'], arr(rep.suggestions).map(function (x, i) { return (i + 1) + '. ' + x.text; }),
      ['', rep.datanote || '']
    ).join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(function () { App.toast('已复制报告内容', 'ok'); },
        function () { App.toast('复制失败，请手动选择', 'error'); });
    } else App.toast('当前环境不支持剪贴板', 'error');
  };
  A['aiwb.repExport'] = function (ds) {
    const r = S.reports.find(function (x) { return x.id === ds.id; });
    if (!r) return;
    const rep = r.report;
    if (ds.fmt === 'json') {
      const blob = new Blob([JSON.stringify({ context: r.context, report: rep }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = rep.title + '-' + new Date().toISOString().slice(0, 10) + '.json'; a.click();
      URL.revokeObjectURL(a.href);
      return App.toast('已导出 JSON', 'ok');
    }
    const rows = [['指标', '数值', '状态', '说明']].concat(
      rep.kpis.map(function (k) { return [k.label, k.value === null || k.value === undefined ? '未接入' : (k.value + (k.unit || '')), k.status === 'real' ? '真实' : '未接入', k.note || '']; }));
    const tb = arr(rep.tables)[0];
    if (tb) {
      rows.push([]); rows.push([tb.title]);
      rows.push(tb.columns.map(function (c) { return c.label; }));
      tb.rows.forEach(function (row) { rows.push(tb.columns.map(function (c) { return row[c.key] === null || row[c.key] === undefined ? '' : row[c.key]; })); });
    }
    rows.push([]); rows.push(['关键问题']);
    arr(rep.issues).forEach(function (x) { rows.push([x.severity, x.title, x.detail]); });
    rows.push([]); rows.push(['优化建议']);
    arr(rep.suggestions).forEach(function (x, i) { rows.push([i + 1, x.text]); });
    const csv = '\ufeff' + rows.map(function (r2) {
      return r2.map(function (v) { return '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"'; }).join(',');
    }).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = rep.title + '-' + new Date().toISOString().slice(0, 10) + '.csv'; a.click();
    URL.revokeObjectURL(a.href);
    App.toast('已导出报告（CSV，可用 Excel 打开）', 'ok');
  };
  A['aiwb.repSave'] = async function (ds) {
    const r = S.reports.find(function (x) { return x.id === ds.id; });
    if (!r) return;
    const snap = await App.call('ai.context.snapshot', { context: r.context || S.ctx || {} });
    const s = await App.call('agent.artifact.save', {
      module: 'AI 总司令', title: r.report.title,
      content: JSON.stringify({ report: r.report, context: r.context || {}, snapshot: snap.snapshot }, null, 2),
      sessionId: S.sessionId, taskId: r.taskId || null
    });
    if (!s.ok) return App.toast(s.error || '保存失败', 'error');
    App.toast('已保存到成果库（含数据上下文快照）', 'ok');
    await boot(true); App.render();
  };
  A['aiwb.repTodo'] = async function (ds) {
    const r = S.reports.find(function (x) { return x.id === ds.id; });
    if (!r) return;
    const top = arr(r.report.issues)[0];
    const res = await App.call('home.todo.update', {
      key: 'ai_' + r.id, status: '待处理', owner: '', dueAt: '',
      note: '来自 AI 总司令报告：' + r.report.title + (top ? '（' + top.title + '）' : '')
    });
    App.toast(res.ok ? '已创建运营待办' : (res.error || '创建失败'), res.ok ? 'ok' : 'error');
  };
  A['aiwb.repAsk'] = function (ds) {
    const r = S.reports.find(function (x) { return x.id === ds.id; });
    const input = document.getElementById('aiwbInput');
    if (input) { input.value = '关于「' + (r ? r.report.title : '上面的报告') + '」，请进一步说明：'; input.focus(); }
  };
  A['aiwb.attach'] = function (ds) {
    App.modal({ title: '引用数据与上传文件',
      body: '<div class="notice">可引用右侧已选上下文，或上传 Excel / CSV / PDF / Word / 图片。</div>' +
        '<div class="form-row"><button class="btn sm" data-act="aiwb.openFiles">管理已上传文件（' + S.files.length + '）</button></div>' +
        '<div class="form-row"><button class="btn sm" data-act="aiwb.upload">上传新文件</button></div>' +
        '<div class="form-row"><button class="btn sm" data-act="aiwb.toggleRight">打开数据上下文面板</button></div>',
      footer: '<button class="btn primary" data-act="modal-close">关闭</button>' });
  };
  A['aiwb.toggleRight'] = function () { S.rightCollapsed = !S.rightCollapsed; App.render(); };
  A['aiwb.rightTab'] = function (ds) { S.rightTab = ds.tab; App.render(); };
  A['aiwb.quick'] = function (ds) {
    S.quick = ds.q;
    const map = { '经营诊断': '帮我分析最近7天销量下降的原因，并生成优化方案',
      '广告优化': '帮我检查所有商品的广告表现', '竞品分析': '最近竞品的促销策略有什么变化？',
      'Listing 优化': '帮我优化 Listing 五点描述', '智能备货': '哪些产品需要补货？', '运营周报': '生成本周运营周报' };
    const input = document.getElementById('aiwbInput'); if (input) { input.value = map[ds.q] || ds.q; S.input = input.value; input.focus(); }
    App.render();
  };
  A['aiwb.newSession'] = async function () {
    const r = await App.call('agent.session.create', { title: '新会话 ' + new Date().toLocaleDateString('zh-CN') });
    if (!r.ok) return;
    S.sessionId = r.session.id; S.session = null; S.messages = []; S.task = null; S.input = '';
    await boot(true); App.render();
  };
  A['aiwb.openSession'] = async function (ds) {
    const r = await App.call('agent.session.get', { id: ds.id });
    if (!r.ok) return;
    S.sessionId = ds.id; S.session = r.session;
    S.messages = arr(r.session.messages).map(function (m) { return { role: m.role, text: m.text, taskId: m.taskId }; });
    // 载入该会话最近任务（若有）
    S.task = null;
    App.render();
  };
  A['aiwb.renameSession'] = function (ds) {
    App.modal({ title: '重命名会话', body: '<div class="form-row"><label>会话名称</label><input class="input" data-field="sesName" value="' +
      esc((S.boot.sessions.find(function (x) { return x.id === ds.id; }) || {}).title || '') + '" /></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="aiwb.renameSave" data-id="' + esc(ds.id) + '">保存</button>' });
  };
  A['aiwb.renameSave'] = async function (ds) {
    const el = document.querySelector('[data-field="sesName"]');
    const r = await App.call('agent.session.rename', { id: ds.id, title: el ? el.value : '' });
    if (r.ok) { App.closeModal(); await boot(true); App.render(); }
  };
  A['aiwb.pinSession'] = async function (ds) {
    const s = (S.boot.sessions || []).find(function (x) { return x.id === ds.id; });
    await App.call('agent.session.pin', { id: ds.id, pinned: !(s && s.pinned) });
    await boot(true); App.render();
  };
  A['aiwb.delSession'] = async function (ds) {
    const r = await App.call('agent.session.delete', { id: ds.id });
    if (r.ok) {
      if (S.sessionId === ds.id) { S.sessionId = null; S.session = null; S.messages = []; S.task = null; }
      await boot(true); App.render();
    }
  };
  A['aiwb.saveCaps'] = async function () {
    const values = {};
    ['productKnowledge', 'skills', 'mcp', 'python', 'workflow', 'policy', 'memory', 'external'].forEach(function (k) {
      const el = document.querySelector('[data-field="cap_' + k + '"]'); values[k] = !!(el && el.checked);
    });
    const r = await App.call('agent.capabilities.save', { values: values });
    if (r.ok) { await boot(true); App.toast('能力配置已保存，关闭的能力会真正阻断工具调用', 'ok'); App.render(); }
  };
  A['aiwb.openFiles'] = function () {
    const list = S.files || [];
    App.modal({ title: '文件管理（' + list.length + '）',
      body: '<div class="hint" style="margin-bottom:8px">CSV 逐行真实解析；图片/PDF 只记录元信息，不做 OCR，不猜测内容。</div>' +
        (list.length ? list.map(function (f) {
          return '<div class="form-row"><b>' + esc(f.name) + '</b> ' +
            (f.rows ? App.badge(f.rows + ' 行', 'green') : App.badge(f.kind || 'file', 'gray')) +
            '<div class="hint">' + f.size + ' 字节 · ' + App.date(f.uploadedAt) + (f.note ? ' · ' + esc(f.note) : '') + '</div>' +
            '<button class="btn sm" data-act="aiwb.removeFile" data-id="' + esc(f.id) + '">移除</button></div>';
        }).join('') : '<div class="empty">暂无上传文件</div>'),
      footer: '<button class="btn primary" data-act="aiwb.upload">＋ 上传文件</button>' });
  };
  A['aiwb.removeFile'] = async function (ds) {
    const r = await App.call('agent.file.remove', { id: ds.id });
    if (r.ok) { await boot(true); A['aiwb.openFiles'](); App.render(); }
  };
  A['aiwb.upload'] = function () { const el = document.getElementById('aiwbFileInput'); if (el) el.click(); };

  function handleFiles(files) {
    if (!files || !files.length) return;
    let i = 0;
    const next = async function () {
      if (i >= files.length) { await boot(true); App.toast('文件已上传', 'ok'); App.render(); return; }
      const f = files[i++];
      const reader = new FileReader();
      reader.onload = async function () {
        const r = await App.call('agent.file.upload', { name: f.name, data: reader.result, sessionId: S.sessionId });
        if (r.ok) App.toast('已上传：' + r.file.name + (r.file.rows ? '（' + r.file.rows + ' 行）' : ''), 'ok');
        else App.toast('上传失败：' + (r.error || f.name), 'error');
        next();
      };
      reader.onerror = function () { App.toast('读取文件失败：' + f.name, 'error'); next(); };
      reader.readAsDataURL(f);
    };
    next();
  }

  /* 对话线程自动滚到底：新回复和归档卡片不会被埋在下面。
     App.render 会重写 innerHTML，必须在下一帧再滚，否则滚的是旧节点。 */
  /* 渲染 + 滚到底。用 MutationObserver 盯住线程容器：只要有重绘（含异步数据回填）
     就重新贴底，避免「滚了但内容又被重写」导致停在半空。 */
  let threadObserver = null;
  function attachThreadWatcher() {
    if (threadObserver) return;
    if (typeof w.MutationObserver !== 'function') return;
    threadObserver = new w.MutationObserver(function () {
      const el = document.getElementById('aiwb-thread');
      if (el && el.scrollHeight > el.clientHeight) el.scrollTop = el.scrollHeight;
    });
  }
  function scrollThread() {
    App.render();
    attachThreadWatcher();
    const el = document.getElementById('aiwb-thread');
    if (el && threadObserver) {
      try { threadObserver.disconnect(); } catch (e) {}
      threadObserver.observe(el, { childList: true, subtree: true, characterData: true });
    }
    const doScroll = function () {
      const t = document.getElementById('aiwb-thread');
      if (t && t.scrollHeight > t.clientHeight) t.scrollTop = t.scrollHeight;
    };
    doScroll();
    if (typeof w.requestAnimationFrame === 'function') w.requestAnimationFrame(doScroll);
    setTimeout(doScroll, 80);
    setTimeout(doScroll, 260);
  }

  /* 发送消息：创建任务并驱动步骤执行 */
  A['aiwb.send'] = async function (ds, el) {
    let q = ds && ds.q;
    if (!q) { const input = document.getElementById('aiwbInput'); q = input ? input.value : ''; }
    q = String(q || '').trim();
    if (!q || S.running) return;
    S.running = true; S.input = '';
    const q0 = q;
    S.lastQuestion = q0;
    S.messages.push({ role: 'user', text: q });
    App.render();
    // 会话为空时用问题首句做标题
    if (S.sessionId && (!S.session || !arr(S.session.messages).length)) {
      App.call('agent.session.rename', { id: S.sessionId, title: q.slice(0, 20) });
    }
    // 把已选上下文作为分析范围注入任务问题（不要求用户重复输入 ASIN/店铺/日期）
    let question = q;
    if (S.ctx && S.ctx._prompt) {
      question = q + '\n\n[已选分析上下文]\n' + S.ctx._prompt;
    }
    const created = await App.call('agent.task.create', { question: question, sessionId: S.sessionId, files: S.files.slice() });
    if (!created.ok) {
      S.messages.push({ role: 'assistant', text: '任务创建失败：' + (created.error || '未知错误') });
      S.running = false; App.render(); return;
    }
    S.task = created.task; S.running = false; App.render();
    await driveSteps(created.task.id, created.task.steps.length);
  };

  async function driveSteps(taskId, total) {
    const q0 = S.lastQuestion || '';
    S.running = true;
    for (let i = 0; i < total; i++) {
      const r = await App.call('agent.task.step', { taskId: taskId, index: i });
      if (!r.ok) break;
      S.task = r.task;
      App.render();
      if (r.awaitingApproval) { S.running = false; App.render(); return; } // 等待人工审批
      if (S.task.status === 'cancelled' || S.task.status === 'paused') { S.running = false; App.render(); return; }
    }
    S.running = false;
    if (S.task && S.task.status === 'done') {
      const mid = 'm_' + S.task.id;
      S.messages.push({ role: 'assistant', text: S.task.answer, taskId: S.task.id, mid: mid });
      await buildReport(q0, S.task);
      const tid = S.task.id;
      S.task = null; // 执行过程收起，答案留在对话里
      /* 对话知识主动提取：识别到产品资料 / 运营经验时主动提示补充（不需要先点赞） */
      try { await autoExtract(q0, mid, tid); } catch (e) { /* 提取失败不阻塞对话 */ }
    }
    await boot(true);
    scrollThread();
  }

  /* 用户这段话里如果是新的产品资料 / 运营经验，主动提示补充 */
  async function autoExtract(q, mid, taskId) {
    const r = await App.call('kg.extract', {
      text: q, agentKey: 'chief', agentName: 'AI 总司令',
      sessionId: S.sessionId || '', messageId: mid, taskId: taskId || ''
    });
    if (!r || !r.ok) return;
    if (!r.suggestion) return;
    const m = S.messages.find(function (x) { return x.mid === mid; });
    if (!m) return;
    m.extract = {
      message: r.message, cls: r.cls,
      gaps: r.gaps || [], facts: r.facts || [],
      suggestion: r.suggestion
    };
    /* 用主动提示卡替换普通答案气泡的补充区 */
    m.suggestion = null;
    scrollThread();
  }

  /* 生成结构化报告（数据来自真实落库；类型按问题自动识别） */
  async function buildReport(question, task) {
    const ctx = S.ctx || {};
    const r = await App.call('ai.report.build', {
      question: question, intent: task && task.intent && task.intent.id, context: ctx
    });
    if (!r.ok) return;
    const snap = await App.call('ai.context.snapshot', { context: ctx });
    S.reports.push({
      id: 'rep_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      type: r.type, report: r.report, context: ctx, taskId: task ? task.id : null,
      snapshot: snap.ok ? snap.snapshot : null, at: new Date().toISOString()
    });
  }

  A['aiwb.approve'] = async function (ds) {
    const r = await App.call('agent.task.step', { taskId: S.task.id, index: Number(ds.index), decision: ds.decision });
    if (!r.ok) return;
    S.task = r.task;
    App.render();
    if (ds.decision === 'approve') {
      const start = Number(ds.index) + 1;
      await driveStepsFrom(S.task.id, start, S.task.steps.length);
    }
  };
  async function driveStepsFrom(taskId, start, total) {
    S.running = true;
    for (let i = start; i < total; i++) {
      const r = await App.call('agent.task.step', { taskId: taskId, index: i });
      if (!r.ok) break;
      S.task = r.task; App.render();
      if (r.awaitingApproval || S.task.status === 'cancelled' || S.task.status === 'paused') { S.running = false; App.render(); return; }
    }
    S.running = false;
    if (S.task && S.task.status === 'done') {
      S.messages.push({ role: 'assistant', text: S.task.answer, taskId: S.task.id });
      const lastQ = (S.messages.filter(function (m) { return m.role === 'user'; }).pop() || {}).text || '';
      await buildReport(lastQ, S.task);
      S.task = null;
    }
    await boot(true); App.render();
  }
  A['aiwb.control'] = async function (ds) {
    if (!S.task) return;
    const r = await App.call('agent.task.control', { taskId: S.task.id, action: ds.action });
    if (r.ok) {
      S.task = r.task;
      if (ds.action === 'resume') await driveStepsFrom(S.task.id, S.task.steps.findIndex(function (x) { return x.status === 'pending' || x.status === 'running'; }), S.task.steps.length);
      App.render();
    }
  };
  A['aiwb.retryStep'] = async function (ds) {
    if (!S.task) return;
    const r = await App.call('agent.task.control', { taskId: S.task.id, action: 'retry', index: Number(ds.index) });
    if (r.ok) { S.task = r.task; App.render(); await driveStepsFrom(S.task.id, Number(ds.index), S.task.steps.length); }
  };
  A['aiwb.closeTask'] = function () { S.task = null; App.render(); };
  A['aiwb.viewTask'] = async function (ds) {
    const r = await App.call('agent.task.get', { id: ds.id });
    if (r.ok) { S.task = r.task; App.render(); }
  };
  A['aiwb.taskCollapse'] = function () { S.task = null; App.render(); };
  A['aiwb.report.toggle'] = function (ds) {
    S.openReport = S.openReport === ds.id ? null : ds.id;
    App.render();
  };
  A['aiwb.viewResult'] = async function () {
    const r = await App.call('agent.artifact.list', {});
    if (!r.ok) return;
    const arts = r.artifacts || [];
    App.modal({ title: '成果库（' + arts.length + '）', cls: 'wide',
      body: arts.length ? arts.slice(0, 20).map(function (a) {
        return '<div class="form-row"><b>' + esc(a.title) + '</b> ' + App.badge(a.module, 'purple') +
          '<div class="hint">' + esc(a.createdAt) + ' · ' + esc(a.kind) + '</div>' +
          '<button class="btn sm" data-act="aiwb.viewArtifact" data-id="' + esc(a.id) + '">查看内容</button></div>';
      }).join('') : '<div class="empty">暂无成果</div>',
      footer: '<button class="btn" data-act="modal-close">关闭</button>' });
  };
  A['aiwb.viewArtifact'] = async function (ds) {
    const r = await App.call('agent.artifact.list', {});
    const a = (r.artifacts || []).find(function (x) { return x.id === ds.id; });
    if (!a) return;
    App.modal({ title: a.title, cls: 'wide', body: '<pre class="aiwb-art-content">' + esc(a.content) + '</pre>',
      footer: '<button class="btn primary" data-act="aiwb.downloadArtifact" data-id="' + esc(a.id) + '">下载 .md</button>' +
        '<button class="btn" data-act="modal-close">关闭</button>' });
  };
  A['aiwb.downloadArtifact'] = async function (ds) {
    const r = await App.call('agent.artifact.list', {});
    const a = (r.artifacts || []).find(function (x) { return x.id === ds.id; });
    if (!a) return;
    const blob = new Blob([a.content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a'); link.href = url; link.download = a.title.replace(/[^\w\u4e00-\u9fa5-]/g, '_') + '.md'; link.click();
    URL.revokeObjectURL(url);
  };
  A['aiwb.viewSync'] = function () { App.navigateView('data'); };
  A['aiwb.knowledge'] = async function (ds) {
    const r = await App.call('agent.knowledge.search', { query: ds.q, scope: ds.scope });
    const box = document.getElementById('aiwbKbResult'); if (!box) return;
    const hits = (r.hits || []);
    box.innerHTML = '<div class="aiwb-kb-hits">' + (hits.length ? hits.map(function (h) {
      return '<div class="aiwb-kb-hit"><b>' + esc(h.title) + '</b><div class="hint">' + esc(h.snippet) + '</div></div>';
    }).join('') : '<div class="hint">未检索到相关真实条目。</div>') + '</div>';
  };
  A['aiwb.knowledgeCustom'] = function () {
    const el = document.getElementById('aiwbKbQ');
    if (el && el.value.trim()) A['aiwb.knowledge']({ q: el.value.trim(), scope: 'all' });
  };

  /* ---------------- 初始化与事件 ---------------- */
  function bindInput() {
    document.addEventListener('change', function (e) {
      if (!e.target || !e.target.dataset) return;
      if (e.target.id === 'aiwbFileInput') handleFiles(e.target.files);
      // 右栏数据上下文选择
      const d = S.ctxDraft;
      if (d && e.target.dataset.field === 'ctxStore') {
        const opt = e.target.options[e.target.selectedIndex];
        d.store = { site: e.target.value, storeId: 'store_' + e.target.value,
          storeName: e.target.value ? (opt ? opt.text : '') : '', allProducts: true, groups: [] };
        App.render(); return;
      }
      if (d && e.target.dataset.field === 'ctxRange') {
        d.range = { key: e.target.value, label: e.target.options[e.target.selectedIndex].text };
        App.render(); return;
      }
      if (d && e.target.dataset.field === 'ctxType') {
        const k = e.target.value;
        if (e.target.checked) { if (d.dataTypes.indexOf(k) < 0) d.dataTypes.push(k); }
        else d.dataTypes = d.dataTypes.filter(function (x) { return x !== k; });
        App.render(); return;
      }
      if (d && e.target.dataset.field === 'ctxListing') {
        const k = e.target.value;
        if (e.target.checked) { if (d.listings.indexOf(k) < 0) d.listings.push(k); }
        else d.listings = d.listings.filter(function (x) { return x !== k; });
        App.render(); return;
      }
      if (d && e.target.dataset.field === 'ctxListingData') {
        const k = e.target.value;
        if (e.target.checked) { if (d.listingData.indexOf(k) < 0) d.listingData.push(k); }
        else d.listingData = d.listingData.filter(function (x) { return x !== k; });
        App.render(); return;
      }
      if (d && e.target.dataset.field === 'ctxComp') {
        const k = e.target.value;
        if (e.target.checked) { if (d.competitors.indexOf(k) < 0) d.competitors.push(k); }
        else d.competitors = d.competitors.filter(function (x) { return x !== k; });
        App.render(); return;
      }
      if (d && e.target.dataset.field === 'ctxCompData') {
        const k = e.target.value;
        if (e.target.checked) { if (d.competitorData.indexOf(k) < 0) d.competitorData.push(k); }
        else d.competitorData = d.competitorData.filter(function (x) { return x !== k; });
        App.render(); return;
      }
      if (e.target.dataset.field === 'aiwModel') { A['aiwb.modelPick'](e.target.value); return; }
      if (e.target.dataset.field === 'aiwTopStore' || e.target.dataset.field === 'aiwTopRange') {
        if (!S.ctxDraft) S.ctxDraft = emptyCtx();
        if (e.target.dataset.field === 'aiwTopStore') {
          const v = e.target.value;
          S.ctxDraft.store = { site: v, storeId: 'store_' + v, storeName: e.target.options[e.target.selectedIndex].text, allProducts: true, groups: [] };
        } else {
          S.ctxDraft.range = { key: e.target.value, label: e.target.options[e.target.selectedIndex].text };
        }
        App.render(); return;
      }
      if (e.target.dataset.field === 'aiwbSite') S.site = e.target.value;
    });
    document.addEventListener('input', function (e) {
      if (e.target && e.target.id === 'aiwbInput') S.input = e.target.value;
      if (e.target && e.target.id === 'aiwSesQ') { S.sessionQs = e.target.value; App.render(); }
      if (e.target && e.target.id === 'aiwListQ') {
        const kw = String(e.target.value || '').trim().toLowerCase();
        Array.prototype.forEach.call(document.querySelectorAll('.aiw-pitem'), function (el) {
          const s2 = el.dataset.search;
          if (!s2) return;
          el.style.display = (!kw || s2.indexOf(kw) >= 0) ? '' : 'none';
        });
      }
    });
    document.addEventListener('keydown', function (e) {
      if (e.target && e.target.id === 'aiwbInput' && e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault(); A['aiwb.send']({});
      }
    });
  }
  function init() { bindInput(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  AW.state = S;
  w.Views.actions.aiWorkbench = A;
  w.Views['ai-assistant'] = Views['ai-assistant'];
})(window);
