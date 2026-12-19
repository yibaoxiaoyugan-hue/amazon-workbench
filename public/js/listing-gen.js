/* Listing 生成专家：七阶段 AI 内容生产工作流
   STEP01 产品信息 → 02 卖点提炼 → 03 多站点文案 → 04 图文策划 → 05 商品图片 → 06 高级 A+ → 07 合规审核与导出
   顶部阶段进度可回改，中间编辑区，右侧产品事实核对；对话 Agent 由统一的右侧面板提供 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  Views.actions.listingGen = Views.actions.listingGen || {};
  const L = Views.actions.listingGen;
  const S = {
    boot: null, loading: false, project: null, stage: 'fact',
    fact: null, points: null, copies: [], plan: null, aplus: null, audit: null,
    copySite: 'US', imgModel: null, check: null, busy: false, sideTab: 'fact',
    markets: ['US'],
    /* 右侧对话式 Agent */
    chat: [], agentBusy: false, agentDraft: '',
    brief: null, briefTab: 'listing', parsed: false, gaps: null, sources: [], files: [], paste: '', kbIds: [],
    selImgs: [], imgEdit: null, editScope: 'all', regionKey: null, regionBox: null, apSel: 0,
    compliance: null, auditFilter: 'all', auditAt: null, sugMore: false,
    /* STEP01：资料输入态 */
    files: [], paste: '', kbIds: [], parsed: false, gaps: null, sources: [],
    /* STEP04 图文策划 / STEP05 图片 / 图片编辑 */
    brief: null, briefTab: 'listing', selImgs: [], imgEdit: null,
    /* STEP06 A+ */
    apSel: 0, apTab: 'preview',
    /* 一键生成 */
    auto: null, autoPoll: null, autoOpen: false, autoFollow: true, autoStage: null,
    /* 第八步完整预览 */
    previewTab: 'listing', previewData: null, previewSite: null,
    /* Listing 与视觉 9 Skill：规范抽屉 + 确定性校验结果 */
    skillKey: null, skillDetail: null, skillCheck: null, skillBusy: false
  };

  function esc(x) { return App.esc(x); }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function dt(x) { return App.date(x); }
  function briefHtml() { return w.AgentBrief ? w.AgentBrief.head('listing') : ''; }

  /* ================= 页面骨架 ================= */
  Views.listing = function () {
    if (!S.boot) {
      return '<div class="lg-head"><div><h1 class="lg-title">Listing 生成专家</h1>' +
        '<p class="lg-sub">七阶段 AI 内容生产：一份产品资料，批量产出多站点完整上架素材</p></div></div>' +
        briefHtml() +
        '<div class="card"><div class="empty">正在读取工作流配置…</div></div>';
    }
    if (!S.project) return projectPicker();
    return '<div class="lg-head"><div>' +
      '<div class="og-crumb">AI 助手中心 <i>›</i> Listing 生成专家</div>' +
      '<h1 class="lg-title">Listing 生成专家</h1>' +
      '<p class="lg-sub"><b class="lg-proj-name-top">' + esc(String(S.project.name || '').trim() || '未命名项目') + '</b>' +
      ' · 版本 v' + (S.project.version || 1) +
      ' · ' + (arr(S.project.sites).length ? '目标站点 ' + arr(S.project.sites).join('/') : '未选择站点') + '</p></div>' +
      '<div class="og-head-actions">' +
      '<button class="btn sm" data-act="lg.back">‹ 项目列表</button>' +
      '<button class="btn sm" data-act="lg.guide">？流程说明</button>' +
      (S.auto && S.auto.status === 'running'
        ? '<button class="btn primary sm lg-auto-running" data-act="lg.auto.open">◍ 生成中 ' +
          (function () { const st = arr(S.auto.steps); const d = st.filter(function (x) { return x.status === 'ok' || x.status === 'warn'; }).length;
            return d + '/' + st.length; })() + '</button>'
        : '<button class="btn primary sm" data-act="lg.auto.start">✦ 一键生成 Listing 与图片</button>') +
      '<button class="btn sm" data-act="lg.confirm">确认当前阶段 ›</button></div></div>' +
      briefHtml() +
      stepBar() +
      (S.autoOpen ? autoPanel() : '') +
      '<div class="lg-layout"><div class="lg-main">' + stageBody() + '</div>' +
      '<aside class="lg-side">' + sidePanel() + '</aside></div>';
  };

  /* ================= 一键生成：进度面板 ================= */
  const AUTO_ICON = { wait: '○', running: '◍', ok: '✓', warn: '!', pending: '◔', blocked: '⚑', failed: '✕' };
  /* 两次轮询之间，给正在跑的那一步补上「刚刚过去的时间」，避免进度看起来是死的 */
  function withTick(steps) {
    const t = S.autoTick;
    if (!t) return steps;
    return arr(steps).map(function (x) {
      if (x.key === t.key && x.status === 'running') {
        return Object.assign({}, x, { elapsedMs: Math.max(x.elapsedMs || 0, t.base + (Date.now() - t.at)) });
      }
      return x;
    });
  }

  function autoPanel() {
    const run = S.auto;
    const steps = run ? withTick(run.steps) : [];
    const need = S.autoNeed
      ? '<div class="lg-auto-need">⚑ ' + esc(S.autoNeed.msg) + '</div>' : '';
    const starting = S.autoStarting
      ? '<div class="lg-auto-need info">◍ 正在启动…马上会显示每一步进展</div>' : '';
    const head = '<div class="lg-auto-h"><div><b>一键生成：产品资料 → 完整 Listing 与图片</b>' +
      '<div class="hint">' + (run
        ? (run.status === 'running' ? '正在执行，可继续看其它阶段；完成后会自动刷新' :
          (run.status === 'done' ? '已完成，产物已写入 STEP03 / 05 / 06 / 07' : '执行中断，未完成项见下方'))
        : '当前项目还没有一键生成记录') +
      '</div></div>' +
      '<button class="btn sm" data-act="lg.auto.close">收起</button></div>';
    if (!run) {
      return '<section class="card lg-auto">' + head + need + starting +
        '<div class="hint" style="padding:4px 0 12px">点上面的「✦ 一键生成 Listing 与图片」，系统会按资料依次完成 8 步：' +
        '<b>资料结构化 → 卖点 → 文案 → 图文策划 → 提示词 → 出图 → A+ → 合规审核</b>。每一步的状态会实时显示，卡住的地方会标红说明原因。</div>' +
        '<div class="lg-auto-ops"><button class="btn primary sm" data-act="lg.auto.start">✦ 开始一键生成</button>' +
        '<button class="btn sm" data-act="lg.auto.goto" data-v="audit">先看 STEP07 成品</button></div></section>';
    }
    const rows = (steps.length ? steps : []).map(function (x) {
      const tone = x.stalled ? 'stalled' : (x.status || 'wait');
      let sub = x.detail ? String(x.detail) : '';
      if (x.status === 'running' && x.elapsedMs) sub = '已运行 ' + Math.round(x.elapsedMs / 1000) + ' 秒' + (sub ? ' · ' + sub : '');
      if (x.stalled) sub = (x.stallNote || '疑似卡住') + (sub ? ' · ' + sub : '');
      return '<div class="lg-auto-row ' + tone + '">' +
        '<span class="lg-auto-ic">' + (x.stalled ? '!' : (AUTO_ICON[x.status] || '○')) + '</span>' +
        '<div class="lg-auto-tx"><b>' + esc(x.label) + (x.stalled ? ' <em class="lg-auto-stall">卡住?</em>' : '') + '</b>' +
        (sub ? '<span>' + esc(sub) + '</span>' : '') + '</div></div>';
    }).join('');
    const art = (run && run.artifacts) || {};
    const artLine = '<div class="lg-auto-art">' +
      '<span>标题 ' + (art.title ? String(art.title).length + ' 字符' : '—') + '</span>' +
      '<span>五点 ' + (art.bullets || 0) + ' 条</span>' +
      '<span>图片策划 ' + (art.briefItems || 0) + ' 张</span>' +
      '<span>已出图 ' + (art.imageGenerated || 0) + '/' + (art.imageCount || 0) + '</span>' +
      '<span>A+ ' + (art.aplusModules || 0) + ' 模块</span></div>';
    const block = arr(run.blockers).length
      ? '<div class="lg-auto-block"><b>需要你确认 ' + arr(run.blockers).length + ' 项</b>' +
        arr(run.blockers).map(function (b) { return '<div>· ' + esc(b.detail) + '</div>'; }).join('') + '</div>' : '';
    return '<section class="card lg-auto">' + head + need +
      '<div class="lg-auto-prog">' + rows + '</div>' + artLine + block +
      '<div class="lg-auto-ops">' +
      (run.status === 'running' ? '<button class="btn sm" disabled>执行中…</button>'
        : '<button class="btn primary sm" data-act="lg.auto.start">✦ 重新生成</button>') +
      '<button class="btn sm" data-act="lg.auto.goto" data-v="audit">查看 STEP07 成品 ›</button>' +
      '<button class="btn sm" data-act="lg.auto.goto" data-v="images">去 STEP05 看图片</button>' +
      '</div></section>';
  }

  Views.bind.listing = function () {
    if (w.AgentBrief) w.AgentBrief.ensure('listing');
    /* 右侧 Agent 输入框：Enter 发送、实时同步草稿 */
    bindAgentInput();
    scrollChat();
    /* 产品资料页：文件选择 + 拖拽 + 粘贴计数（DOM 事件，不走 data-act 分发） */
    const fi = document.getElementById('lgFileInput');
    if (fi && !fi.dataset.bound) {
      fi.dataset.bound = '1';
      fi.addEventListener('change', function () {
        if (w.LG && w.LG.addFiles) w.LG.addFiles(fi.files);
        fi.value = '';
      });
    }
    const drop = document.getElementById('lgDrop');
    if (drop && !drop.dataset.bound) {
      drop.dataset.bound = '1';
      ['dragenter', 'dragover'].forEach(function (ev) {
        drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); });
      });
      ['dragleave', 'drop'].forEach(function (ev) {
        drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); });
      });
      drop.addEventListener('drop', function (e) {
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
          if (w.LG && w.LG.addFiles) w.LG.addFiles(e.dataTransfer.files);
        }
      });
    }
    /* 图片框选：局部修改用。把选区换算成相对图片的归一化坐标 */
    Array.prototype.forEach.call(document.querySelectorAll('[data-lgpv]'), function (pv) {
      if (pv.dataset.bound) return;
      pv.dataset.bound = '1';
      if (!pv.classList.contains('has-img')) return;
      pv.addEventListener('mousedown', function (e) {
        if (S.imgEdit !== 'region' && !S.regionKey) { /* 未开局部修改时也允许框选，便于先选后操作 */ }
        const rect = pv.getBoundingClientRect();
        const sx = e.clientX - rect.left, sy = e.clientY - rect.top;
        const box = document.createElement('div');
        box.className = 'lg-region-live';
        pv.appendChild(box);
        const move = function (ev) {
          const x = Math.max(0, Math.min(rect.width, ev.clientX - rect.left));
          const y = Math.max(0, Math.min(rect.height, ev.clientY - rect.top));
          const l = Math.min(sx, x), t = Math.min(sy, y);
          box.style.left = l + 'px'; box.style.top = t + 'px';
          box.style.width = Math.abs(x - sx) + 'px'; box.style.height = Math.abs(y - sy) + 'px';
        };
        const up = function (ev) {
          document.removeEventListener('mousemove', move);
          document.removeEventListener('mouseup', up);
          const x = Math.max(0, Math.min(rect.width, ev.clientX - rect.left));
          const y = Math.max(0, Math.min(rect.height, ev.clientY - rect.top));
          const l = Math.min(sx, x), t = Math.min(sy, y);
          const w = Math.abs(x - sx), h = Math.abs(y - sy);
          if (w < 12 || h < 12) { box.remove(); return; }
          S.regionKey = pv.dataset.lgpv;
          S.regionBox = { px: l, py: t, w: w, h: h, x: l, y: t, w0: rect.width, h0: rect.height };
          S.imgEdit = 'region';
          App.render();
          App.toast('已框选 ' + Math.round(w) + '×' + Math.round(h) + '，在下方说明要改成什么', 'ok');
        };
        document.addEventListener('mousemove', move);
        document.addEventListener('mouseup', up);
      });
    });
    const paste = document.getElementById('lgPasteBox');
    if (paste && !paste.dataset.bound) {
      paste.dataset.bound = '1';
      paste.addEventListener('input', function () {
        S.paste = paste.value;
        const c = document.getElementById('lgPasteCount');
        if (c) c.textContent = paste.value.length + ' / 5000';
      });
    }
    /* 首次进入就把已存的内容同步到状态，避免「只存在 DOM 里、一换页就丢」 */
    syncPaste();
    // 与 ListingGen.init 使用同一份加载逻辑：dashboard 不含 projects，必须并行取项目列表
    if (S.loading) return;
    if (S.boot && S.boot.projects) return;
    S.loading = true;
    Promise.all([App.call('lg.dashboard'), App.call('lg.projects')]).then(function (res) {
      S.loading = false;
      const dash = res[0] && res[0].ok ? res[0] : null;
      const proj = res[1] && res[1].ok ? res[1] : { projects: [], stages: [], sites: [], contentKinds: [] };
      S.boot = Object.assign({}, dash || {}, {
        projects: proj.projects || [],
        stages: (dash && dash.stages) || proj.stages || [],
        sites: (dash && dash.sites) || proj.sites || [],
        contentKinds: (dash && dash.contentKinds) || proj.contentKinds || []
      });
      App.render();
    }).catch(function () {
      S.loading = false;
      App.toast('工作流配置加载失败，请刷新重试', 'error');
    });
  };

  /* ---------- 项目选择 ---------- */
  function projectPicker() {
    const projects = arr(S.boot.projects);
    const rows = projects.map(function (p) {
      const nm = String(p.name || '').trim() || '未命名项目';
      return '<div class="lg-proj" data-id="' + esc(p.id) + '">' +
        '<div class="lg-proj-open" data-act="lg.open" data-id="' + esc(p.id) + '">' +
        '<div class="lg-proj-ico">▤</div><div class="lg-proj-main"><b>' + esc(nm) + '</b>' +
        '<span>阶段 ' + esc(stageLabel(p.stage)) + ' · 更新 ' + dt(p.updatedAt) + '</span></div>' +
        '<div class="lg-proj-pct">' + Math.round(progress(p) * 100) + '%</div></div>' +
        '<div class="lg-proj-ops">' +
        '<button class="btn xs" data-act="lg.proj.rename" data-id="' + esc(p.id) + '" title="重命名">✎ 改名</button>' +
        '<button class="btn xs danger" data-act="lg.proj.remove" data-id="' + esc(p.id) + '" data-name="' + esc(nm) + '" title="删除项目">✕ 删除</button>' +
        '</div></div>';
    }).join('');
    return '<div class="lg-head"><div><div class="og-crumb">AI 助手中心 <i>›</i> Listing 生成专家</div>' +
      '<h1 class="lg-title">Listing 生成专家</h1>' +
      '<p class="lg-sub">六阶段 AI 内容生产：产品事实 → 卖点 → 多站点文案 → 商品图片 → A+ → 合规审核与导出</p></div>' +
      '<div class="og-head-actions"><button class="btn primary sm" data-act="lg.new">＋ 新建项目</button></div></div>' +
      briefHtml() +
      card('我的 Listing 项目', projects.length + ' 个', rows || '<div class="lg-empty">还没有项目<div class="hint">点击「新建项目」开始，支持从产品库引用或上传产品资料</div></div>') +
      card('模型状态', '', modelStatus()) +
      '<div class="lg-note">' + esc('工作流严格基于已确认的上游成果。未配置文本模型时所有生成按钮会提示待配置；图片模型未配置时可先生成策划与提示词或手动上传图片。') + '</div>';
  }

  function modelStatus() {
    const m = S.boot.models || { text: {}, image: {} };
    const row = function (label, o, cfg) {
      return '<div class="lg-model"><span class="lg-model-dot ' + (o.configured ? 'on' : 'off') + '"></span>' +
        '<div><b>' + label + '</b><span>' + (o.configured ? esc(o.model || '已配置') : '未配置') + '</span></div>' +
        (o.configured ? '' : '<button class="btn sm" data-act="nav-view" data-view="modelconfig">去配置 ›</button>') + '</div>';
    };
    return row('文本生成模型', m.text || {}) + row('图片生成模型', m.image || {});
  }

  /* ---------- 六阶段进度条 ---------- */
  /* 一键生成：8 个内部步骤 → 7 个界面阶段 的映射。
     这样进度条能直接反映「跑到哪一步、卡在哪」，而不是让用户猜。 */
  const AUTO_TO_STAGE = {
    fact: ['fact'], points: ['points'], copy: ['copy'], brief: ['brief'],
    images: ['images'], gen: ['images'], aplus: ['aplus'], audit: ['audit', 'preview']
  };
  /* 汇总某个阶段在一键生成里的状态：失败/阻塞 > 进行中 > 完成 > 未开始 */
  function autoStageState(stageKey) {
    const run = S.auto;
    if (!run || !arr(run.steps).length) return null;
    const keys = AUTO_TO_STAGE[stageKey] || [];
    const rows = withTick(arr(run.steps)).filter(function (x) { return keys.indexOf(x.key) >= 0; });
    if (!rows.length) return null;
    const pick = function (st) { return rows.find(function (x) { return x.status === st; }); };
    const failed = pick('failed'), blocked = pick('blocked'), pending = pick('pending');
    const running = pick('running');
    const allOk = rows.every(function (x) { return x.status === 'ok' || x.status === 'warn'; });
    if (failed) return { tone: 'failed', hit: failed };
    if (blocked) return { tone: 'blocked', hit: blocked };
    if (running) return { tone: 'running', hit: running };
    if (pending) return { tone: 'pending', hit: pending };
    if (allOk) return { tone: 'ok', hit: rows[0] };
    return { tone: 'wait', hit: arr(run.steps).find(function (x) { return keys.indexOf(x.key) >= 0 && x.status !== 'ok'; }) };
  }

  function stepBar() {
    const stages = arr(S.boot.stages);
    const idx = stages.findIndex(function (s) { return s.key === S.stage; });
    const a = S.auto;
    const running = a && a.status === 'running';
    const doneN = a ? arr(a.steps).filter(function (x) { return x.status === 'ok' || x.status === 'warn'; }).length : 0;
    const failN = a ? arr(a.steps).filter(function (x) { return x.status === 'failed' || x.status === 'blocked' || x.status === 'pending'; }).length : 0;
    const pct = a ? Math.round(doneN / arr(a.steps).length * 100) : 0;

    const steps = stages.map(function (s, i) {
      const confirmed = S.project.confirmed && S.project.confirmed[s.key];
      const as = autoStageState(s.key);
      let cls = i === idx ? 'active' : (confirmed ? 'done' : (i < idx ? 'passed' : 'todo'));
      let dot = (confirmed && i !== idx) ? '✓' : s.no;
      let extra = '';
      if (as) {
        /* 一键生成状态下，用运行态覆盖：跑过/跑着/卡住要一眼能看出来 */
        cls += ' auto-' + as.tone;
        if (as.tone === 'ok') dot = '✓';
        else if (as.tone === 'running') dot = '<i class="lg-step-spin"></i>';
        else if (as.tone === 'failed') dot = '✕';
        else if (as.tone === 'blocked' || as.tone === 'pending') dot = '!';
        let short = String(as.hit.detail || '').slice(0, 60);
        if (as.hit.stalled) short = '疑似卡住 ' + Math.round((as.hit.elapsedMs || 0) / 1000) + 's';
        if (as.tone === 'running' && as.hit.elapsedMs) short = '进行中 ' + Math.round(as.hit.elapsedMs / 1000) + 's' + (as.hit.detail ? ' · ' + String(as.hit.detail).slice(0, 34) : '');
        if (short) extra = '<small class="lg-step-live">' + esc(short) + '</small>';
      }
      return '<button class="lg-step ' + cls + '" data-act="lg.stage" data-v="' + s.key + '" title="' + esc(as && as.hit.detail || s.desc) + '">' +
        '<span class="lg-step-dot">' + dot + '</span>' +
        '<span class="lg-step-tx"><b>' + esc(s.label) + '</b>' +
        (extra || ('<small>' + esc(s.desc) + '</small>')) + '</span></button>' +
        (i < stages.length - 1 ? '<span class="lg-step-line' + (as && as.tone === 'ok' ? ' on' : '') + '"></span>' : '');
    }).join('');

    /* 顶部总进度：跑的时候一定有可见变化 */
    const bar = a ? '<div class="lg-auto-bar' + (running ? ' running' : '') + '">' +
      '<div class="lg-auto-bar-tx">' +
      '<b>' + (running ? '一键生成进行中' : (a.status === 'done' ? '一键生成已完成' : '一键生成已中断')) + '</b>' +
      '<span>' + (running ? '第 ' + Math.min(doneN + 1, arr(a.steps).length) + '/' + arr(a.steps).length + ' 步：' +
        esc((arr(a.steps).find(function (x) { return x.status === 'running'; }) || {}).label || '准备中') : (pct + '% 完成')) +
        (failN ? ' · ' + failN + ' 项需要处理' : '') + '</span></div>' +
      '<div class="lg-auto-bar-track"><i style="width:' + pct + '%"></i></div>' +
      (running
        ? '<button class="btn xs" data-act="lg.auto.follow">' + (S.autoFollow === false ? '○ 跟随页面' : '◉ 跟随页面') + '</button>' +
          '<button class="btn xs danger" data-act="lg.auto.stop">■ 叫停</button>'
        : '<button class="btn xs" data-act="lg.auto.open">看详情</button>') +
      '</div>' : '';

    return bar + '<div class="lg-steps">' + steps + '</div>';
  }

  function stageBody() {
    switch (S.stage) {
      case 'fact': return stepFact();
      case 'points': return stepPoints();
      case 'copy': return stepCopy();
      case 'brief': return stepBrief();
      case 'images': return stepImages();
      case 'aplus': return stepAplus();
      case 'audit': return stepAudit();
      case 'preview': return stepPreview();
      case 'final': return stepFinal();
      default: return '<div class="lg-empty">未知阶段</div>';
    }
  }

  function card(title, sub, body, right) {
    return '<section class="lg-card"><div class="lg-card-h"><div class="lg-card-t"><b>' + esc(title) + '</b>' +
      (sub ? '<small>' + esc(sub) + '</small>' : '') + '</div><div>' + (right || '') + '</div></div>' +
      '<div class="lg-card-b">' + body + '</div></section>';
  }

  /* ================= STEP 01 产品资料（单一输入框 + 自动整理） ================= */
  /* 设计取舍：这一页只做一件事——把资料喂进来，让系统自己整理成结构化事实。
     没有多余卡片、没有聊天助手；缺什么就用红色标出来，在旁边直接补写。 */
  function stepFact() {
    const gaps = S.gaps || [];
    const hasResult = !!S.parsed;
    if (!hasResult) return factInput();
    return factResult(gaps);
  }

  /* ---------- 输入态：一个框 + 上传 + 成品库 ---------- */
  function factInput() {
    const files = arr(S.files);
    const fileRows = files.map(function (f, i) {
      return '<div class="lg-file"><span class="lg-file-ico">' + fileIco(f.name) + '</span>' +
        '<div class="lg-file-tx"><b>' + esc(f.name) + '</b><span>' + fmtSize(f.size) + '</span></div>' +
        '<button class="lg-file-x" data-act="lg.file.del" data-i="' + i + '" title="移除">✕</button></div>';
    }).join('');
    /* 上传区与文本输入框改成左右双排：
       原来是上下堆叠，文本框被挤成一条，粘长文本时几乎没法读。 */
    const body =
      '<div class="lg-dual">' +
      '<div class="lg-dual-l">' +
      '<div class="lg-drop" id="lgDrop">' +
        '<div class="lg-drop-ico">☁</div>' +
        '<div class="lg-drop-t">拖拽文件到此处，或 <span>点击上传</span></div>' +
        '<div class="lg-drop-s">支持 PDF / Word / Excel / 图片（JPG、PNG）/ TXT / Markdown</div>' +
        '<div class="lg-drop-types"><i>PDF</i><i>Word</i><i>Excel</i><i>图片</i><i>TXT</i><i>Markdown</i></div>' +
        /* 覆盖整个上传区的原生 input：点击它本身就弹文件框，不依赖 display:none + JS click（内置浏览器会拦截） */
        '<input type="file" id="lgFileInput" class="lg-file-input" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.txt,.md,.markdown" />' +
      '</div></div>' +
      '<div class="lg-dual-r">' +
      '<div class="lg-dual-rh"><b>产品基础资料</b><span>直接粘贴或输入产品介绍、规格、功能、包装清单</span></div>' +
      '<textarea class="input lg-paste" id="lgPasteBox" rows="14" maxlength="5000" ' +
        'placeholder="例如：VOTORLA 20000mAh 充电宝，30W USB-C 双向快充，LED 电量显示，3 口输出，142×68×27mm，365g，支持 iPhone / Samsung / iPad…">' + esc(S.paste || '') + '</textarea>' +
      '<div class="lg-paste-n"><span id="lgPasteCount">' + String(S.paste || '').length + ' / 5000</span></div>' +
      '</div></div>' +
      (fileRows ? '<div class="lg-sec">已上传文件（' + files.length + '）</div><div class="lg-files">' + fileRows + '</div>' : '') +
      '<div class="lg-src-row">' +
        '<button class="btn sm" data-act="lg.fact.kbPick">📚 从成品库导入</button>' +
        '<button class="btn sm" data-act="lg.fact.product">▤ 从产品库引用</button>' +
        '<span class="hint">成品库 = 知识库里已归档的调研报告、说明书、优化方案等</span>' +
      '</div>';
    /* 进度条常驻在按钮下方，点击后显示，跑完自动隐藏 */
    const progHtml = '<div class="lg-prog" id="lgParseProg" hidden>' +
      '<div class="lg-prog-h"><span class="lg-prog-t">正在准备…</span><b class="lg-prog-p">0%</b></div>' +
      '<div class="lg-prog-bar"><i style="width:0%"></i></div></div>';
    return card('产品资料', '上传资料或直接描述产品信息，AI 将自动解析并整理成结构化产品资料',
      body + progHtml + marketPicker(),
      '<button class="btn primary sm" data-act="lg.parse">✦ 确认并解析产品资料</button>');
  }

  /* ---------- 目标国家 + 一键生成 ----------
   * 用户诉求：选好要卖哪些国家，直接一键出多国 Listing。
   * 国家列表来自后端 SITES（10 个），不写死在前端，避免两边不一致。 */
  function marketPicker() {
    const sites = arr(S.boot && S.boot.sites);
    const picked = arr(S.markets);
    const chips = sites.map(function (st) {
      const on = picked.indexOf(st.code) >= 0;
      return '<button class="lg-mk' + (on ? ' on' : '') + '" data-act="lg.mk.toggle" data-c="' + esc(st.code) + '" ' +
        'title="' + esc(st.name + ' · ' + st.langLabel) + '">' +
        '<b>' + esc(st.code) + '</b><span>' + esc(st.name.replace('站', '')) + '</span></button>';
    }).join('');
    const ready = !!S.parsed;
    return '<div class="lg-markets">' +
      '<div class="lg-mk-h"><div><b>目标国家 / 站点</b>' +
      '<span class="hint">选中的国家会一次性各生成一套 Listing（标题、五点、描述、A+ 都是当地语言）</span></div>' +
      '<span class="lg-mk-n">已选 <b>' + picked.length + '</b> 个</span></div>' +
      '<div class="lg-mk-list">' + chips + '</div>' +
      '<div class="lg-mk-ops">' +
      '<button class="btn primary sm" data-act="lg.mk.gen"' + (ready && picked.length ? '' : ' disabled') + '>✦ 一键生成 ' +
        (picked.length ? picked.length + ' 国 Listing' : 'Listing') + '</button>' +
      '<button class="btn sm" data-act="lg.mk.copy" title="把当前项目的产品资料复制到新项目">⧉ 复制产品资料到新项目</button>' +
      (ready ? '' : '<span class="hint">先解析产品资料，才能一键生成</span>') +
      '</div></div>';
  }

  /* ---------- 结果态：自动整理 + 红色缺失警告 ---------- */
  function factResult(gaps) {
    const f = (S.fact && S.fact.data) || {};
    const sources = arr(S.sources);
    const allFields = [];
    gaps.forEach(function (g) { g.fields.forEach(function (x) { allFields.push(x); }); });
    const missing = allFields.filter(function (x) { return !x.filled; });
    const missReq = missing.filter(function (x) { return x.required; });
    const done = allFields.length - missing.length;
    const pct = allFields.length ? Math.round(done / allFields.length * 100) : 0;

    const head = '<div class="lg-fact-head">' +
      '<div class="lg-fact-thumb">' + (f.name ? '▤' : '?') + '</div>' +
      '<div class="lg-fact-title"><b>' + esc(f.name || '未命名产品') + '</b>' +
      '<div class="lg-fact-tags">' + (f.brand ? '<span>品牌：' + esc(f.brand) + '</span>' : '') +
      (f.sku ? '<span>SKU：' + esc(f.sku) + '</span>' : '') +
      (f.model ? '<span>型号：' + esc(f.model) + '</span>' : '') + '</div>' +
      '<div class="hint">来源：' + esc(sources.length ? sources.map(function (x) { return x.name; }).join('、') : '手动填写') + '</div></div>' +
      '<div class="lg-fact-score"><b>' + pct + '%</b><span>完整度</span></div></div>' +
      (missReq.length
        ? '<div class="lg-alert">⚠ 还有 ' + missReq.length + ' 项必填资料缺失：' +
          esc(missReq.map(function (x) { return x.label; }).join('、')) + '。这些项会标红，直接在右侧输入框补写即可；不补也能先生成一版，但文案与图片会少掉相关卖点。</div>'
        : '<div class="lg-ok-bar">✓ 必填资料已齐全，可以直接一键生成整套 Listing 与图片</div>');

    const panels = gaps.map(function (g) {
      const rows = g.fields.map(function (x) {
        const isArea = ['features', 'specs', 'limitations', 'usage', 'packageList', 'scenes', 'keywords', 'brandPosition', 'brandStyle'].indexOf(x.key) >= 0;
        const val = String(f[x.key] === undefined || f[x.key] === null ? '' : f[x.key]);
        /* 只有必填项缺失才标红；选填项缺失只是灰字「建议补充」，不拦流程 */
        const cls = x.filled ? '' : (x.required ? ' miss' : ' opt');
        const ctrl = isArea
          ? '<textarea class="input lg-gap-in' + cls + '" rows="2" data-lg2="' + x.key + '" placeholder="' +
            (x.required ? '必填，请补写…' : '选填，有就更好') + '">' + esc(val) + '</textarea>'
          : '<input class="input lg-gap-in' + cls + '" data-lg2="' + x.key + '" value="' + esc(val) +
            '" placeholder="' + (x.required ? '必填，请补写…' : '选填，有就更好') + '" />';
        return '<div class="lg-gap-row' + cls + '">' +
          '<div class="lg-gap-l"><span class="lg-gap-lb">' + esc(x.label) +
            (x.required ? '<i class="req">*</i>' : '') + '</span>' +
            (x.filled
              ? '<span class="lg-gap-src">来源：' + esc(x.source || '已提供') + '</span>'
              : (x.required
                ? '<span class="lg-gap-warn">⚠ 此项缺失（必填）</span>'
                : '<span class="lg-gap-opt">建议补充，不影响生成</span>')) +
          '</div>' +
          '<div class="lg-gap-r">' + ctrl + '</div></div>';
      }).join('');
      const missN = g.fields.filter(function (x) { return !x.filled && x.required; }).length;
      const optN = g.fields.filter(function (x) { return !x.filled && !x.required; }).length;
      return '<section class="lg-panel"><div class="lg-panel-h">' +
        '<span class="lg-panel-ico p-' + g.cls + '">' + panelIco(g.cls) + '</span>' +
        '<b>' + esc(g.group) + '</b>' +
        (missN ? '<span class="lg-panel-st bad">' + missN + ' 项必填缺失</span>'
          : (optN ? '<span class="lg-panel-st ok">✓ 必填已齐</span><span class="lg-panel-st opt">' + optN + ' 项可选</span>'
            : '<span class="lg-panel-st ok">✓ 已完成</span>')) +
        '</div><div class="lg-panel-b">' + rows + '</div></section>';
    }).join('');

    return '<div class="lg-fact-wrap">' + head +
      '<div class="lg-fact-grid">' + panels + '</div>' +
      '<div class="lg-tools sticky">' +
      '<button class="btn sm" data-act="lg.fact.back">‹ 重新上传资料</button>' +
      '<button class="btn sm" data-act="lg.parse">↻ 重新解析</button>' +
      '<button class="btn sm" data-act="lg.fact.save2">保存产品资料</button>' +
      '<button class="btn primary sm" data-act="lg.auto.start">✦ 一键生成整套 Listing 与图片</button>' +
      '<button class="btn sm" data-act="lg.stage" data-v="points">逐步执行 ›</button>' +
      '</div></div>';
  }

  function panelIco(cls) {
    return ({ info: '▤', feature: '✦', scene: '◉', package: '▦', keyword: '＃' })[cls] || '◇';
  }
  function fileIco(name) {
    const e = String(name).split('.').pop().toLowerCase();
    return ({ pdf: 'PDF', doc: 'DOC', docx: 'DOC', xls: 'XLS', xlsx: 'XLS', png: 'IMG', jpg: 'IMG', jpeg: 'IMG' })[e] || 'TXT';
  }
  function fmtSize(n) {
    const b = Number(n) || 0;
    if (b < 1024) return b + ' B';
    if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
    return (b / 1048576).toFixed(1) + ' MB';
  }

  /* ================= STEP 02 卖点 ================= */
  function stepPoints() {
    if (!S.points) {
      return card('AI 产品卖点提炼', '先分析产品再确定营销方向，避免直接生成五点', 
        '<div class="lg-empty">尚未生成卖点' + (S.boot.models.text.configured ? '' : '（文本模型未配置，可手动录入）') +
        '<div class="hint">卖点会作为后续所有语言、图片与 A+ 的统一输入</div></div>' +
        '<div class="lg-tools"><button class="btn primary sm" data-act="lg.points.gen">✦ AI 提炼卖点</button>' +
        '<button class="btn sm" data-act="lg.points.manual">手动录入</button></div>', '<span class="lg-tag">STEP 02</span>');
    }
    const d = S.points.data || {};
    const items = arr(d.items).map(function (x, i) {
      return '<div class="lg-point ' + (x.enabled === false ? 'off' : '') + '" data-i="' + i + '">' +
        '<label class="lg-check"><input type="checkbox" data-lgp="enabled" data-i="' + i + '" ' + (x.enabled !== false ? 'checked' : '') + ' /></label>' +
        '<span class="lg-ptype p-' + esc(x.type) + '">' + (x.type === 'differentiation' ? '差异' : '核心') + '</span>' +
        '<input class="input lg-pinput" data-lgp="text" data-i="' + i + '" value="' + esc(x.text) + '" />' +
        '<input class="input lg-pref" data-lgp="factRef" data-i="' + i + '" value="' + esc(x.factRef || '') + '" placeholder="事实依据" />' +
        '<span class="lg-pops"><button data-act="lg.point.up" data-i="' + i + '" title="上移">↑</button>' +
        '<button data-act="lg.point.down" data-i="' + i + '" title="下移">↓</button>' +
        '<button data-act="lg.point.del" data-i="' + i + '" title="删除">✕</button></span></div>';
    }).join('');
    const body = '<div class="lg-field wide"><label>营销定位</label>' +
      '<textarea class="input" rows="2" data-lgpos="1">' + esc(d.positioning || '') + '</textarea></div>' +
      '<div class="lg-points">' + (items || '<div class="lg-empty">暂无卖点</div>') + '</div>' +
      '<div class="lg-chips-row">' +
      chipBlock('目标用户', d.targets, 'targets') + chipBlock('用户痛点', d.pains, 'pains') + chipBlock('使用场景', d.scenes, 'scenes') + '</div>';
    const tools = '<div class="lg-tools">' +
      '<button class="btn sm" data-act="lg.points.add">＋ 添加卖点</button>' +
      '<button class="btn sm" data-act="lg.points.gen">↻ 重新生成</button>' +
      '<button class="btn primary sm" data-act="lg.points.save">保存卖点</button></div>';
    return card('AI 产品卖点提炼', '勾选启用的卖点会进入后续文案与图片', body + tools,
      '<span class="lg-tag">STEP 02</span>' +
      (S.points.author === 'manual' ? '<span class="lg-tag warn">手动录入</span>' : ''));
  }
  function chipBlock(label, list, key) {
    return '<div class="lg-chip-block"><label>' + esc(label) + '</label>' +
      '<input class="input" data-lgchip="' + key + '" value="' + esc(arr(list).join('、')) + '" placeholder="用、分隔" /></div>';
  }

  /* ================= STEP 03 多站点文案 ================= */
  function stepCopy() {
    const sites = arr(S.boot.sites);
    const kinds = arr(S.boot.contentKinds);
    const selected = arr(S.project.sites);
    const kindsSel = arr(S.project.contentKinds);
    const siteCards = sites.map(function (s) {
      const on = selected.indexOf(s.code) >= 0;
      return '<label class="lg-site ' + (on ? 'on' : '') + '"><input type="checkbox" data-lgsite="' + s.code + '" ' + (on ? 'checked' : '') + ' />' +
        '<b>' + esc(s.code) + '</b><span>' + esc(s.name) + '</span><small>' + esc(s.langLabel) + '</small></label>';
    }).join('');
    const kindChecks = kinds.map(function (k) {
      return '<label class="lg-kcheck"><input type="checkbox" data-lgkind="' + k.key + '" ' +
        (kindsSel.indexOf(k.key) >= 0 ? 'checked' : '') + ' /> ' + esc(k.label) + '</label>';
    }).join('');
    const copy = arr(S.copies).find(function (c) { return c.site === S.copySite; });
    const siteTabs = arr(S.copies).length ? arr(S.copies).map(function (c) {
      return '<button class="og-chip ' + (S.copySite === c.site ? 'active' : '') + '" data-act="lg.copy.site" data-v="' + esc(c.site) + '">' +
        esc(c.site) + (c.stale ? ' ⚠' : '') + '</button>';
    }).join('') : '<span class="hint">尚未生成任何站点文案</span>';

    const body = '<div class="lg-sec">目标站点（可多选）</div><div class="lg-sites">' + siteCards + '</div>' +
      '<div class="lg-sec">生成内容</div><div class="lg-kinds">' + kindChecks + '</div>' +
      '<div class="lg-count">已选择 <b>' + selected.length + '</b> 个站点 · <b>' + kindsSel.length + '</b> 类内容 · 预计 <b>' +
        (selected.length * kindsSel.length) + '</b> 组内容</div>' +
      '<div class="lg-tools"><button class="btn primary sm" data-act="lg.copy.gen">✦ 生成选中站点文案</button>' +
      '<button class="btn sm" data-act="lg.copy.saveCfg">保存生成配置</button></div>' +
      skillBar('copy') +
      '<div class="lg-sec">已生成文案</div><div class="og-chips" style="margin-bottom:8px">' + siteTabs + '</div>' +
      (copy ? copyEditor(copy) : '<div class="lg-empty">选择站点后点击生成；未配置文本模型时可手动撰写</div>');
    return card('多站点 Listing 内容生成', '按站点语言习惯与规则本地化，不是机器直译', body, '<span class="lg-tag">STEP 03</span>');
  }

  function copyEditor(c) {
    const ct = c.contents || {};
    const stale = c.stale ? '<div class="lg-stale">⚠ ' + esc(c.stale.reason) + '（' + dt(c.stale.at) + '）· 人工修改内容不会被自动覆盖</div>' : '';
    const editor = function (key, label, opt) {
      const o = opt || {};
      const v = ct[key];
      const text = typeof v === 'string' ? v : (v ? JSON.stringify(v, null, 1) : '');
      return '<div class="lg-field wide"><label>' + esc(label) + '</label>' +
        '<textarea class="input lg-copy-tx" rows="' + (o.rows || 3) + '" data-lgcopy="' + key + '">' + esc(text) + '</textarea>' +
        (o.limit ? '<div class="lg-limit">' + text.length + ' / ' + o.limit + ' 字符</div>' : '') + '</div>';
    };
    /* 五点：左边目标语言（可编辑），右边中文意思对照（只读）。
       不懂外语的运营靠右边判断这条卖点讲得对不对，所以要并排看。 */
    const zhB = arr((c.zh || {}).bullets);
    /* 站点语言提示：给运营一个心理预期（这是英文/日文原文，别当错字改） */
    function siteLangHint(cc) {
      const m = { US: 'English', UK: 'English', CA: 'English', AU: 'English', DE: 'Deutsch',
        FR: 'Français', IT: 'Italiano', ES: 'Español', JP: '日本語', MX: 'Español' };
      return m[cc.site] || cc.lang || '';
    }
    /* 通用双语字段：左原文（可编辑）右中文对照（只读） */
    function biField(label, key, value, zh, o) {
      const opt = o || {};
      const text = typeof value === 'string' ? value : (value ? JSON.stringify(value, null, 1) : '');
      return '<div class="lg-field wide"><div class="lg-bi-h"><label>' + esc(label) + '</label>' +
        (zh ? '<span class="lg-bi-hint">左为站点原文，右为中文对照</span>' : '') + '</div>' +
        '<div class="lg-bi-body">' +
        '<div class="lg-bi-l"><textarea class="input lg-copy-tx" rows="' + (opt.rows || 3) +
          '" data-lgcopy="' + key + '">' + esc(text) + '</textarea>' +
          (opt.limit ? '<div class="lg-limit">' + text.length + ' / ' + opt.limit + ' 字符</div>' : '') + '</div>' +
        '<div class="lg-bi-r lg-bi-rlg">' + (zh ? esc(zh) : '<i class="lg-bi-none">重新生成一次即可获得中文对照</i>') + '</div>' +
        '</div></div>';
    }
    const bullets = arr(ct.bullets).map(function (b, i) {
      const zh = zhB[i] || '';
      return '<div class="lg-bi">' +
        '<div class="lg-bi-h"><label>五点 ' + (i + 1) + '</label>' +
        (zh ? '<span class="lg-bi-hint">左为站点原文，右为中文对照</span>' : '') + '</div>' +
        '<div class="lg-bi-body">' +
        '<div class="lg-bi-l"><textarea class="input lg-copy-tx" rows="2" data-lgbullet="' + i + '" data-ph="' +
          esc(siteLangHint(c)) + '">' + esc(b) + '</textarea></div>' +
        '<div class="lg-bi-r">' + (zh ? esc(zh) : '<i class="lg-bi-none">重新生成一次即可获得中文对照</i>') + '</div>' +
        '</div></div>';
    }).join('');
    const chk = S.check && S.check.site === c.site ? S.check : null;
    const chkHtml = chk ? '<div class="lg-checks">' + arr(chk.checks).map(function (x) {
      return '<span class="lg-chk ' + (x.pass ? 'pass' : 'fail') + '">' + (x.pass ? '✓' : '✗') + ' ' +
        esc(x.name) + ' ' + esc(x.value) + (x.unit ? ' ' + esc(x.unit) : '') + '</span>';
    }).join('') + '</div>' : '';
    return stale + '<div class="lg-copy-head"><b>' + esc(c.site) + ' · ' + esc(c.lang) + '</b>' +
      (c.author === 'manual' ? '<span class="lg-tag warn">手动</span>' : '<span class="lg-tag">AI 生成</span>') +
      '<span class="hint">' + (c.tokens ? 'tokens ' + c.tokens + ' · ' : '') + '更新 ' + dt(c.updatedAt) + '</span></div>' +
      biField('商品标题', 'title', ct.title, (c.zh || {}).title, { rows: 2,
        limit: ((S.boot.limits || {}).title || {})[c.site] || 200 }) +
      bullets + biField('产品描述', 'description', ct.description, (c.zh || {}).description, { rows: 5 }) +
      editor('searchTerms', 'Search Terms', { rows: 2 }) +
      (ct.qa ? editor('qa', 'QA 问答（JSON）', { rows: 4 }) : '') +
      '<div class="lg-tools"><button class="btn sm" data-act="lg.copy.check">校验字符与关键词覆盖</button>' +
      '<button class="btn sm" data-act="lg.copy.genOne" data-site="' + esc(c.site) + '">↻ 重新生成本站点</button>' +
      '<button class="btn primary sm" data-act="lg.copy.savesite" data-site="' + esc(c.site) + '">保存修改</button></div>' + chkHtml;
  }

  /* ================= STEP 04 图文策划（Listing 图片 + A+ 模块） ================= */
  /* 防御：策划案已落库但首帧还没取到（例如并发加载/顺序错位），这里补一次拉取，
     避免把「有策划案」误显示成「还没有策划案」 */
  function ensureBriefLoaded() {
    if (S.brief || !S.project || S.briefTried) return;
    S.briefTried = true;
    App.call('lg.brief.get', { projectId: S.project.id }).then(function (r) {
      S.briefTried = false;
      if (r && r.ok && r.plan && !S.brief) { S.brief = r.plan; App.render(); }
    }, function () { S.briefTried = false; });
  }

  /* ================= Listing 与视觉 9 Skill =================
     规范层直接嵌在对应阶段里（文案阶段：标题/五点/关键词布局；图片阶段：主图/附图/视频；
     A+ 阶段：A+ 设计/品牌故事；完稿阶段：多站点本地化）。
     - 点「规范与提示词」展开：看到这个 Skill 的输入输出、提示词模板（已用项目事实填好）+ 一键复制
     - 点「校验」跑确定性检查：字符数/字节数/埋词覆盖率/堆砌/合规项，不合规逐条列出来
     全部数据来自后端 lg.skills.*，前端不自己算，避免两套口径。 */
  const SKILL_OF_STAGE = {
    copy: ['title-forge', 'bullet-writer', 'keyword-layout'],
    brief: ['main-image', 'sub-image'],
    images: ['main-image', 'sub-image', 'video-script'],
    aplus: ['aplus-designer', 'brand-story'],
    final: ['multi-locale']
  };
  function skillsOfStage(stage) {
    const keys = SKILL_OF_STAGE[stage] || [];
    const all = arr((S.boot || {}).listingSkills);
    return keys.map(function (k) {
      const hit = all.find(function (x) { return x.key === k; });
      return hit || { key: k, name: k, no: '', ability: '', role: '' };
    });
  }
  /* 一个紧凑的 Skill 条：名称 + 能力 + 按钮；展开后是规范 + 提示词 + 校验结果 */
  function skillBar(stage) {
    const list = skillsOfStage(stage);
    if (!list.length) return '';
    const chk = S.skillCheck;
    const gate = chk && chk.gate ? chk.gate : null;
    return '<div class="lg-skills">' +
      '<div class="lg-skills-h"><b>本阶段 Skill</b><span class="hint">规范来自「Listing 与视觉」9 个 Skill，可展开看提示词模板</span>' +
      (gate ? '<span class="lg-gate ' + (gate.pass ? 'ok' : 'warn') + '" title="' + esc(gate.rule) + '">' +
        (gate.pass ? '✓ 决策闸门③ 通过' : '⚠ 决策闸门③ 未通过') + '</span>' : '') +
      '</div>' +
      '<div class="lg-skill-list">' + list.map(function (k) {
        const open = S.skillKey === k.key;
        return '<div class="lg-skill' + (open ? ' open' : '') + '">' +
          '<button class="lg-skill-h" data-act="lg.skill.toggle" data-v="' + esc(k.key) + '">' +
          '<span class="lg-skill-no">' + esc(k.no || '') + '</span><b>' + esc(k.name) + '</b>' +
          (k.ability ? '<i>' + esc(k.ability) + '</i>' : '') +
          (k.status === 'done' ? '<em class="ok">已产出</em>' : (k.status === 'partial' ? '<em class="part">部分</em>' : '')) +
          '<span class="lg-skill-arrow">' + (open ? '▴' : '▾') + '</span></button>' +
          (open ? skillBody(k) : '') +
          '</div>';
      }).join('') + '</div>' +
      (chk ? skillCheckBox() : '') +
      '</div>';
  }
  function skillBody(k) {
    const d = S.skillDetail && S.skillDetail.skill && S.skillDetail.skill.key === k.key ? S.skillDetail : null;
    const prompt = d ? d.prompt : '';
    const missing = d ? arr(d.promptMissing) : [];
    return '<div class="lg-skill-b">' +
      '<div class="lg-skill-role">' + esc(k.role || (d && d.skill && d.skill.role) || '') + '</div>' +
      '<div class="lg-skill-io"><span>输入：' + esc(k.input || (d && d.skill && d.skill.input) || '—') + '</span>' +
      '<span>输出：' + esc(k.output || (d && d.skill && d.skill.output) || '—') + '</span></div>' +
      (!d ? '<div class="lg-skill-loading">正在加载提示词模板…</div>' :
        '<div class="lg-skill-prompt-h"><b>提示词模板</b>' +
        (missing.length ? '<span class="lg-skill-miss" title="这些变量没有对应事实，保留原样，补产品资料后自动填">待补：' + esc(missing.join('、')) + '</span>' :
          '<span class="lg-skill-filled">已按当前项目事实填好</span>') +
        '<button class="btn xs" data-act="lg.skill.copy" data-v="' + esc(k.key) + '">复制提示词</button>' +
        (k.key === 'title-forge' || k.key === 'bullet-writer' || k.key === 'keyword-layout' ? '' :
          '<button class="btn xs" data-act="lg.skill.apply" data-v="' + esc(k.key) + '">填入本阶段输入框</button>') +
        '</div>' +
        '<pre class="lg-skill-prompt">' + esc(prompt) + '</pre>') +
      ((k.key === 'title-forge' || k.key === 'bullet-writer' || k.key === 'keyword-layout')
        ? '<div class="lg-skill-ops"><button class="btn xs primary" data-act="lg.skill.check">校验当前文案（字符/埋词/覆盖率）</button>' +
          '<span class="hint">确定性检查：字符数、埋词位置、ST 字节数、关键词覆盖率与堆砌，不调用模型</span></div>'
        : (k.key === 'multi-locale'
          ? '<div class="lg-skill-ops"><button class="btn xs primary" data-act="lg.skill.check">校验本地化结果</button></div>'
          : '')) +
      '</div>';
  }
  function skillCheckBox() {
    const c = S.skillCheck;
    if (!c) return '';
    const row = function (ok, label, detail) {
      return '<div class="lg-chk-row ' + (ok ? 'pass' : 'fail') + '"><span>' + (ok ? '✓' : '✗') + '</span>' +
        '<b>' + esc(label) + '</b><em>' + esc(detail) + '</em></div>';
    };
    const t = c.titleCheck || {}, b = c.bulletsCheck || {}, st = c.searchTermsCheck || {}, lay = c.keywordLayout || {}, mi = c.mainImageCheck || {};
    const gate = c.gate || {};
    return '<div class="lg-skillcheck">' +
      '<div class="lg-skillcheck-h"><b>确定性校验</b>' +
      '<span class="lg-gate ' + (gate.pass ? 'ok' : 'warn') + '">' + (gate.pass ? '决策闸门③ 通过' : '决策闸门③ 未通过') + '</span>' +
      '<span class="hint">' + esc(gate.rule || '') + '</span></div>' +
      '<div class="lg-chk-grid">' +
      row(t.pass, '标题', (t.pass ? '通过' : arr(t.issues).join('；')) + ' · ' + (t.chars || 0) + '/' + (t.limit || 200) + ' 字符 · 埋词 ' + (t.hitCount || 0) + '/' + arr(t.keywords).length) +
      row(b.pass, '五点', (b.pass ? '通过' : arr(b.issues).join('；')) + ' · ' + (b.count || 0) + ' 条 · 关键词覆盖 ' + (b.coveredCount || 0) + '/' + (b.targetCount || 0)) +
      row(st.pass, 'Search Terms', (st.pass ? '通过' : arr(st.issues).join('；')) + ' · ' + (st.bytes || 0) + '/249 字节') +
      row(lay.gatePass, '埋词地图', (lay.gateText || '') + (arr(lay.uncovered).length ? ' · 未覆盖：' + arr(lay.uncovered).slice(0, 6).join('、') : '')) +
      row(mi.pass, '主图核验', mi.gateText || '未生成主图') +
      '</div>' +
      (arr(gate.reasons).length ? '<div class="lg-gate-reasons">未通过原因：' + esc(arr(gate.reasons).join('；')) + '</div>' : '') +
      (arr(lay.uncovered).length ? '<div class="lg-skill-ops"><button class="btn xs" data-act="lg.skill.copy" data-v="keyword-layout">复制关键词布局提示词</button></div>' : '') +
      '</div>';
  }

  function stepBrief() {
    const plan = S.brief;
    if (!plan) ensureBriefLoaded();
    const types = arr(S.boot.imageTypes);
    const aplusTypes = arr(S.boot.aplusModuleTypes);
    const st = (plan && plan.strategy) || { site: 'US', lang: 'en', style: '科技感', textMode: 'copy' };

    /* 左侧：策划导航 + 当前策划策略 */
    const left = '<aside class="lg-bf-left">' +
      '<div class="lg-bf-lh"><b>策划导航与策略</b></div>' +
      '<button class="lg-bf-nav' + (S.briefTab !== 'aplus' ? ' on' : '') + '" data-act="lg.brief.tab" data-v="listing">' +
      '<span>■</span><div><b>主图文案策划</b><i>7 张</i></div></button>' +
      '<button class="lg-bf-nav' + (S.briefTab === 'aplus' ? ' on' : '') + '" data-act="lg.brief.tab" data-v="aplus">' +
      '<span>✦</span><div><b>A+ 文案策划</b><i>最多 7 个模块</i></div></button>' +
      '<div class="lg-bf-lsec">当前策划策略</div>' +
      '<div class="lg-bf-st">' +
      '<div class="lg-bf-strow"><label>目标站点</label><select class="input sm" id="lgBfSite">' +
      arr(S.boot.sites).map(function (x) {
        return '<option value="' + esc(x.code) + '"' + (st.site === x.code ? ' selected' : '') + '>' + esc(x.code) + ' · ' + esc(x.name) + '</option>';
      }).join('') + '</select></div>' +
      '<div class="lg-bf-strow"><label>语言版本</label><select class="input sm" id="lgBfLang">' +
      arr(S.boot.langs).map(function (x) {
        return '<option value="' + esc(x.key) + '"' + (st.lang === x.key ? ' selected' : '') + '>' + esc(x.label) + '</option>';
      }).join('') + '</select></div>' +
      '<div class="lg-bf-strow"><label>风格方向</label><select class="input sm" id="lgBfStyle">' +
      arr((S.boot.briefStrategy || {}).styles || ['科技感']).map(function (x) {
        return '<option' + (st.style === x ? ' selected' : '') + '>' + esc(x) + '</option>';
      }).join('') + '</select></div>' +
      '<div class="lg-bf-strow"><label>文案策略</label><select class="input sm" id="lgBfText">' +
      '<option value="copy"' + (st.textMode !== 'visual' ? ' selected' : '') + '>图片内有文案</option>' +
      '<option value="visual"' + (st.textMode === 'visual' ? ' selected' : '') + '>纯视觉图片</option></select></div>' +
      '</div>' +
      '<div class="hint" style="padding:8px 11px">这些设置会成为后续图片生成的统一约束。</div>' +
      '<div style="padding:0 10px 10px"><button class="btn primary sm" style="width:100%" data-act="lg.brief.plan">✦ AI 一键生成策划案</button></div>' +
      '</aside>';

    /* 中间：Tab + 卡片 */
    let main = '';
    if (S.briefTab === 'aplus') main = briefAplus(plan, aplusTypes);
    else main = briefListing(plan, types, st);

    /* 底部四键 */
    const doneN = plan ? arr(plan.items).filter(function (x) { return x.theme; }).length : 0;
    const foot = '<div class="lg-bf-foot">' +
      (plan ? '<span class="lg-bf-done">✓ 已完成主图策划 ' + doneN + '/7，可直接用于下一步图片生成</span>' : '') +
      '<div class="lg-bf-ops">' +
      '<button class="btn sm" data-act="lg.brief.save">保存策划案</button>' +
      '<button class="btn sm" data-act="lg.brief.captions">一键生成图内文案</button>' +
      '<button class="btn sm" data-act="lg.brief.sync">同步到 A+ 策划</button>' +
      '<button class="btn primary sm" data-act="lg.brief.next">确认策划并进入图片生成 ›</button>' +
      '</div></div>';

    return card('图片与文案策划', '先策划主图与 A+ 的画面主题、图内文案和展示重点，再进入图片生成',
      '<div class="lg-bf-layout">' + left + '<section class="lg-bf-mid">' + main + '</section></div>' + foot +
      skillBar('brief'),
      '<span class="lg-tag">STEP 04</span>');
  }

  /* ---- 主图策划：7 张卡片，四项内容 ---- */
  function briefListing(plan, types, st) {
    if (!plan) {
      return '<div class="lg-empty">还没有策划案<div class="hint">点左侧「AI 一键生成策划案」，系统会按产品资料与卖点自动规划 7 张图片</div></div>';
    }
    const items = arr(plan.items);
    const cards = items.map(function (x, i) {
      const isMain = x.key === 'main';
      return '<div class="lg-bf-card">' +
        '<div class="lg-bf-ch"><span class="lg-bf-no">第' + (x.no || i + 1) + '张</span>' +
        '<b>' + esc(x.label) + '</b>' +
        (isMain ? '<span class="lg-bf-badge">白底规范</span>' : '') + '</div>' +
        '<div class="lg-bf-row"><label>画面主题</label><input class="input" data-lgbf="theme" data-i="' + i + '" value="' + esc(x.theme || '') + '" /></div>' +
        '<div class="lg-bf-row"><label>展示重点</label><input class="input" data-lgbf="focus" data-i="' + i + '" value="' + esc(x.focus || '') + '" /></div>' +
        '<div class="lg-bf-row"><label>图内文案</label>' +
        (isMain
          ? '<div class="lg-bf-notx">主图不放文字（亚马逊规范：纯白底、无文字、无道具）</div>'
          : '<textarea class="input" rows="2" data-lgbf="caption" data-i="' + i + '">' + esc(x.caption || '') + '</textarea>') +
        '</div>' +
        '<div class="lg-bf-row"><label>设计备注</label><textarea class="input" rows="2" data-lgbf="note" data-i="' + i + '">' + esc(x.note || '') + '</textarea></div>' +
        (isMain ? '' : '<div class="lg-bf-modes">' +
          '<label class="lg-bf-radio"><input type="radio" name="lgbfm' + i + '" data-lgbfmode="' + i + '" value="copy"' +
          (x.textMode !== 'visual' ? ' checked' : '') + ' /> 写图内文案</label>' +
          '<label class="lg-bf-radio"><input type="radio" name="lgbfm' + i + '" data-lgbfmode="' + i + '" value="visual"' +
          (x.textMode === 'visual' ? ' checked' : '') + ' /> 纯视觉，不放文字</label></div>') +
        '</div>';
    }).join('');
    return '<div class="lg-bf-tabs">' +
      '<button class="' + (S.briefTab !== 'aplus' ? 'on' : '') + '" data-act="lg.brief.tab" data-v="listing">主图策划（' + items.length + ' 张）</button>' +
      '<button class="' + (S.briefTab === 'aplus' ? 'on' : '') + '" data-act="lg.brief.tab" data-v="aplus">A+ 策划</button>' +
      '<span class="hint">每张图四项：画面主题 / 展示重点 / 图内文案 / 设计备注</span></div>' +
      '<div class="lg-bf-grid">' + cards + '</div>';
  }

  /* ---- A+ 模块策划：与 7 张主图是两套独立方案 ---- */
  function briefAplus(plan, types) {
    if (!plan || !arr(plan.aplus).length) {
      return '<div class="lg-empty">还没有 A+ 策划<div class="hint">A+ 不是把 7 张副图放大，而是按卖点规划完整详情页；可先生成策划案，或点「同步到 A+ 策划」用已定卖点起一版</div></div>';
    }
    const rows = arr(plan.aplus).map(function (m, i) {
      const t = types.find(function (x) { return x.key === m.key; }) || { label: m.key, min: 0 };
      return '<div class="lg-bf-amod">' +
        '<div class="lg-bf-amh"><span class="lg-bf-no">' + String(i + 1).padStart(2, '0') + '</span>' +
        '<b>' + esc(t.label) + '</b>' + (t.min ? '<span class="lg-bf-badge">至少 ' + t.min + ' 张</span>' : '') + '</div>' +
        '<div class="lg-bf-arow"><label>展示目的</label><input class="input" data-lgbfa="goal" data-i="' + i + '" value="' + esc(m.goal || '') + '" /></div>' +
        '<div class="lg-bf-arow"><label>图片内文案</label><textarea class="input" rows="2" data-lgbfa="imageCaption" data-i="' + i + '">' + esc(m.imageCaption || '') + '</textarea></div>' +
        '<div class="lg-bf-arow"><label>后续素材</label><input class="input" data-lgbfa="assets" data-i="' + i + '" value="' + esc(m.assets || '') + '" /></div>' +
        '<div class="lg-bf-ameta">是否允许纯视觉：' + (m.allowVisual ? '允许' : '不允许') + '</div>' +
        '</div>';
    }).join('');
    return '<div class="lg-bf-tabs">' +
      '<button data-act="lg.brief.tab" data-v="listing">主图策划（7 张）</button>' +
      '<button class="on" data-act="lg.brief.tab" data-v="aplus">A+ 策划（' + arr(plan.aplus).length + ' 个模块）</button>' +
      '<span class="hint">A+ 负责讲体系，Listing 副图负责讲卖点，不重复堆砌</span></div>' +
      '<div class="lg-bf-agrid">' + rows + '</div>';
  }

  /* ================= STEP 05 商品图片（亚马逊规格 7 张） ================= */
  function stepImages() {
    const plan = S.plan;
    const imgCfg = (S.boot.models || {}).image || {};
    const types = arr(S.boot.imageTypes).length ? arr(S.boot.imageTypes) : arr((plan && plan.items) || []);

    if (!plan) {
      return card('商品图片', '7 张亚马逊标准主图：1 张白底主图 + 6 张副图',
        '<div class="lg-seven">' + arr(S.boot.imageTypes).map(function (t) {
          return '<div class="lg-seven-c"><span>' + t.no + '</span><b>' + esc(t.label) + '</b><i>' + esc(t.desc) + '</i></div>';
        }).join('') + '</div>' +
        '<div class="lg-banner">' + (imgCfg.configured
          ? '图片生成模型已配置（' + esc(imgCfg.model || '') + '），可按策划一键出图。'
          : '图片生成模型未配置：当前可生成策划与提示词、上传真实产品图，不会用占位图冒充生成结果。') + '</div>' +
        '<div class="lg-tools"><button class="btn primary sm" data-act="lg.img.plan">✦ 一键生成 7 张图片策划</button>' +
        (imgCfg.configured ? '' : '<button class="btn sm" data-act="nav-view" data-view="connect">配置图片模型 ›</button>') +
        '</div>', '<span class="lg-tag">STEP 05</span>');
    }

    const items = arr(plan.items);
    const cards = items.map(function (x, i) {
      const st = x.status || 'planned';
      const tone = { generated: 'green', uploaded: 'blue', failed: 'red', 'text-changed': 'orange', styled: 'orange' }[st] || 'gray';
      const label = { planned: '待生成', generated: '已生成', uploaded: '已上传', failed: '生成失败',
        generating: '生成中', 'text-changed': '文案已改·待重生成', styled: '风格已调' }[st] || st;
      const img = x.image || {};
      const src = img.dataUrl || (img.b64 ? b64DataUrl(img.b64) : img.url || null);
      const isMain = x.key === 'main';
      const selected = arr(S.selImgs).indexOf(x.key) >= 0;
      return '<div class="lg-im7' + (selected ? ' sel' : '') + '">' +
        '<div class="lg-im7-h"><span class="lg-im7-no">' + (x.no || i + 1) + '</span>' +
        '<b>' + esc(x.label || x.key) + '</b>' +
        (isMain ? '<span class="lg-im7-badge">白底规范</span>' : '') +
        (x.allowText === false ? '' : '<label class="lg-im7-sel"><input type="checkbox" data-lgsel="' + esc(x.key) + '"' +
          (selected ? ' checked' : '') + ' /> 选中</label>') +
        App.badge(label, tone) + '</div>' +
        '<div class="lg-im7-pv' + (src ? ' has-img' : '') + '" data-lgpv="' + esc(x.key) + '">' + (src
          ? '<img src="' + esc(src) + '" alt="' + esc(x.label) + '" />'
          : '<span class="lg-im7-ph">' + (isMain ? '2000×2000 白底' : '待生成') + '</span>') +
          (S.regionKey === x.key && S.regionBox ? '<div class="lg-region-box" style="left:' +
            S.regionBox.px + 'px;top:' + S.regionBox.py + 'px;width:' + S.regionBox.w + 'px;height:' + S.regionBox.h + 'px"></div>' : '') +
          '</div>' +
        '<div class="lg-im7-meta">' +
        (x.theme ? '<div class="lg-im7-row"><span>主题</span><b>' + esc(x.theme) + '</b></div>' : '') +
        (x.focus ? '<div class="lg-im7-row"><span>重点</span><b>' + esc(x.focus) + '</b></div>' : '') +
        (x.allowText === false
          ? '<div class="lg-im7-row"><span>图内文案</span><b class="mut">主图不写文字（亚马逊规范）</b></div>'
          : '<div class="lg-im7-row"><span>图内文案</span><b>' + esc(x.caption || '（空）') + '</b></div>') +
        '</div>' +
        '<div class="lg-field wide"><label>提示词</label>' +
        '<textarea class="input lg-img-prompt" rows="2" data-lgimg="' + i + '" data-lgimg-key="' + esc(x.key || '') + '">' + esc(x.prompt || '') + '</textarea></div>' +
        '<div class="lg-im7-ops">' +
        '<button class="btn xs" data-act="lg.img.gen" data-i="' + i + '">' + (imgCfg.configured ? '重新生成' : '生成') + '</button>' +
        '<button class="btn xs" data-act="lg.img.ref" data-i="' + i + '">参考图</button>' +
        '<button class="btn xs" data-act="lg.img.upload" data-i="' + i + '">上传</button>' +
        '</div>' + (arr(x.refImages).length ? '<div class="lg-im7-ref">参考图 ' + arr(x.refImages).length + ' 张</div>' : '') +
        (x.qc && !x.qc.pass
          ? '<div class="lg-im7-qc">⚠ ' + arr(x.qc.issues).map(function (t) { return esc(t); }).join('<br>⚠ ') + '</div>'
          : '') +
        '</div>';
    }).join('');

    return card('商品图片', '7 张亚马逊标准主图；每张可单独重新生成、改提示词、上传参考图',
      (imgCfg.configured ? '' : '<div class="lg-banner">图片生成模型未配置：可先定稿提示词与参考图，配置后一键出图。</div>') +
      '<div class="lg-tools">' +
      '<button class="btn sm" data-act="lg.img.plan">↻ 重新生成策划</button>' +
      '<button class="btn sm" data-act="lg.img.genAll">✦ 一次生成 7 张</button>' +
      '<button class="btn sm" data-act="lg.img.saveall">保存提示词</button>' +
      '<span class="hint">已选 ' + arr(S.selImgs).length + ' 张</span></div>' +
      '<div class="lg-im7-grid">' + (cards || '<div class="lg-empty">策划为空</div>') + '</div>' +
      skillBar('images') +
      imgEditBar(), '<span class="lg-tag">STEP 05</span>');
  }

  /* ---------- 图片优化与编辑（底部统一工具） ---------- */
  function imgEditBar() {
    const sel = arr(S.selImgs).length;
    const open = S.imgEdit;
    const tools = [
      ['text', '一键更换文字', '批量修改文字内容（多语言）', 'A'],
      ['region', '局部修改', '选区重绘，替换元素', '▣'],
      ['regen', '重新生成', '基于当前设置再次生成', '↻'],
      ['style', '风格微调', '保持风格一致，优化细节', '≡']
    ];
    const heads = tools.map(function (t) {
      return '<button class="lg-etool' + (open === t[0] ? ' on' : '') + '" data-act="lg.edit.open" data-v="' + t[0] + '">' +
        '<span class="lg-etool-i">' + t[3] + '</span><div><b>' + t[1] + '</b><span>' + t[2] + '</span></div></button>';
    }).join('');
    let panel = '';
    if (open === 'text') {
      panel = '<div class="lg-epanel">' +
        '<div class="lg-ep-row"><label>作用范围</label><div class="lg-ep-scopes">' +
        '<button class="lg-scope' + (S.editScope === 'one' ? ' on' : '') + '" data-act="lg.edit.scope" data-v="one">仅当前图片</button>' +
        '<button class="lg-scope' + (S.editScope === 'selected' ? ' on' : '') + '" data-act="lg.edit.scope" data-v="selected">选中的 ' + sel + ' 张</button>' +
        '<button class="lg-scope' + (S.editScope === 'all' ? ' on' : '') + '" data-act="lg.edit.scope" data-v="all">整套 7 张</button>' +
        '</div></div>' +
        '<div class="lg-ep-row"><label>语言</label><select class="input sm" id="lgEditLang">' +
        arr(S.boot.langs || S.boot.imageLangs || [{ key: 'en', label: '英语' }, { key: 'ja', label: '日语' }]).map(function (l) {
          return '<option value="' + esc(l.key) + '">' + esc(l.label) + '</option>';
        }).join('') + '</select></div>' +
        '<div class="hint">整套切换语言时不改产品主体、布局与视觉风格；主图没有文字，不会被改动。</div>' +
        '<div class="lg-ep-ops"><button class="btn primary sm" data-act="lg.edit.text">应用更换</button></div></div>';
    } else if (open === 'region') {
      panel = '<div class="lg-epanel">' +
        '<div class="hint">先在上方某张图片卡片上框选区域（按住鼠标拖拽），再说明这块要改成什么。未选中区域会保持像素级不变。</div>' +
        '<div class="lg-ep-row"><label>已框选</label><b>' + (S.regionBox
          ? (Math.round(S.regionBox.w * 100) + '% × ' + Math.round(S.regionBox.h * 100) + '%') : '未框选') + '</b>' +
          '<span class="hint">目标图片：' + esc(S.regionKey || '未选择') + '</span></div>' +
        '<div class="lg-ep-row"><label>改成</label><input class="input" id="lgRegionInstr" placeholder="例如：把背景换成浅灰色 / 把这段文字改成日语 / 换成黑色" /></div>' +
        '<div class="lg-ep-ops"><button class="btn primary sm" data-act="lg.edit.region">应用局部修改</button></div></div>';
    } else if (open === 'regen') {
      panel = '<div class="lg-epanel"><div class="hint">保留原有风格与产品事实，按当前提示词重新生成选中的图片（不改变策划文案）。</div>' +
        '<div class="lg-ep-ops"><button class="btn primary sm" data-act="lg.edit.regen">重新生成选中</button>' +
        '<button class="btn sm" data-act="lg.img.genAll">重新生成全部 7 张</button></div></div>';
    } else if (open === 'style') {
      panel = '<div class="lg-epanel">' +
        '<div class="lg-ep-row"><label>风格</label><select class="input sm" id="lgStyleSel">' +
        ['科技感', '简洁', '生活方式', '品牌统一', '高端质感'].map(function (x) {
          return '<option>' + x + '</option>';
        }).join('') + '</select></div>' +
        '<div class="lg-ep-row"><label>色调</label><input class="input" id="lgStylePalette" placeholder="可选，如 冷灰 / 品牌紫" /></div>' +
        '<div class="lg-ep-row"><label>字体</label><input class="input" id="lgStyleFont" placeholder="可选，如 无衬线加粗" /></div>' +
        '<div class="lg-ep-ops"><button class="btn primary sm" data-act="lg.edit.style">统一应用到整套</button></div></div>';
    }
    return '<section class="lg-editwrap"><div class="lg-edit-h"><b>图片优化与编辑</b>' +
      '<span class="hint">支持整套或单张图片的文字、重绘、元素修改</span>' +
      (open ? '<button class="lg-edit-x" data-act="lg.edit.close">✕</button>' : '') + '</div>' +
      '<div class="lg-etools">' + heads + '</div>' + panel + '</section>';
  }

  /* ================= STEP 06 高级 A+ 内容（模块编排） =================
     结构：左侧模板库 / 中间页面结构预览 / 右侧模块设置 / 底部同一套图片编辑工具 */
  function stepAplus() {
    const plan = S.aplus;
    const types = arr(S.boot.aplusModuleTypes);
    if (!plan || !arr(plan.modules).length) {
      /* 无策划时也保留三栏结构，让用户先看清能编排哪些模块 */
      const left = '<aside class="lg-ap-left"><div class="lg-ap-lh"><b>高级 A+ 模板库</b></div>' +
        '<button class="lg-ap-tpl on" data-act="lg.ap.tpl" data-v="default">' +
        '<b>高级 A+ 默认模板</b><span>AI 根据产品资料自动规划页面结构</span></button>' +
        '<div class="lg-ap-lsec">可选模块（最多 7 个）</div>' +
        types.map(function (t) {
          return '<button class="lg-ap-mod-item" data-act="lg.ap.add" data-v="' + esc(t.key) + '">' +
            '<div><b>' + esc(t.label) + '</b><span>' + esc(t.desc) + '</span></div><i>＋</i></button>';
        }).join('') + '</aside>';
      const mid = '<section class="lg-ap-mid"><div class="lg-ap-mh"><b>页面结构 / 实时预览</b>' +
        '<span class="hint">桌面端（1464 px）</span><span class="lg-ap-count">0/7</span></div>' +
        '<div class="lg-ap-canvas"><div class="lg-empty">还没有模块<div class="hint">' +
        '点左侧「AI 一键生成 A+ 策划」让系统按产品资料规划，或直接添加模块手写</div>' +
        '<div style="margin-top:10px"><button class="btn primary sm" data-act="lg.ap.plan">✦ 一键生成 A+ 策划</button> ' +
        '<button class="btn sm" data-act="lg.ap.sync">从图文策划同步</button></div></div></div></section>';
      const right = '<aside class="lg-ap-right"><div class="lg-ap-mh"><b>模块设置</b></div>' +
        '<div class="lg-empty">请先选择或添加模块</div></aside>';
      return card('高级 A+ 内容', 'AI 按产品资料自动规划整套 A+ 页面，最多 7 个模块',
        '<div class="lg-apl-3col">' + left + mid + right + '</div>' +
        '<div class="hint" style="margin-top:8px">图片轮播模块固定至少 3 张图片；模块可按产品特点增减，最多 7 个。</div>' +
        skillBar('aplus'),
        '<span class="lg-tag">STEP 06</span>');
    }
    const mods = arr(plan.modules);
    const cur = mods[Math.min(S.apSel || 0, mods.length - 1)] || mods[0];

    /* 左：模板库 */
    const left = '<aside class="lg-ap-left"><div class="lg-ap-lh"><b>高级 A+ 模板库</b></div>' +
      '<button class="lg-ap-tpl' + (plan.template === 'default' ? ' on' : '') + '" data-act="lg.ap.tpl" data-v="default">' +
        '<b>高级 A+ 默认模板</b><span>AI 根据产品资料自动规划页面结构</span></button>' +
      '<div class="lg-ap-lsec">可选模块</div>' +
      types.map(function (t) {
        const used = mods.some(function (m) { return m.key === t.key; });
        return '<button class="lg-ap-mod-item' + (used ? ' used' : '') + '" data-act="lg.ap.add" data-v="' + esc(t.key) + '">' +
          '<div><b>' + esc(t.label) + '</b><span>' + esc(t.desc) + '</span></div>' +
          '<i>' + (used ? '已用' : '＋') + '</i></button>';
      }).join('') +
      '<div class="hint" style="padding:8px 10px">最多 7 个模块，当前 ' + mods.length + ' 个</div></aside>';

    /* 中：页面结构预览 */
    const center = '<section class="lg-ap-mid"><div class="lg-ap-mh">' +
      '<b>页面结构 / 实时预览</b><span class="hint">桌面端（1464 px）</span>' +
      '<span class="lg-ap-count">' + mods.length + '/7</span></div>' +
      '<div class="lg-ap-canvas">' + mods.map(function (m, i) {
        const t = types.find(function (x) { return x.key === m.key; }) || { label: m.key };
        const hasShots = arr(m.shots).length;
        return '<div class="lg-ap-canvas-mod' + (i === (S.apSel || 0) ? ' on' : '') + '" data-act="lg.ap.sel" data-i="' + i + '">' +
          '<div class="lg-ap-cm-h"><span class="lg-ap-no">' + (i + 1) + '</span><b>' + esc(t.label) + '</b>' +
          (t.type ? '<i class="lg-ap-cm-type">' + esc(t.type) + '</i>' : '') +
          (t.shots ? '<i class="lg-ap-cm-shots">' + t.shots + ' 张</i>' : '') +
          '<span class="lg-ap-cm-ops">' +
          (i > 0 ? '<button data-act="lg.ap.up" data-i="' + i + '" title="上移">↑</button>' : '') +
          (i < mods.length - 1 ? '<button data-act="lg.ap.down" data-i="' + i + '" title="下移">↓</button>' : '') +
          '<button data-act="lg.ap.del" data-i="' + i + '" title="删除">✕</button></span></div>' +
          '<div class="lg-ap-cm-b">' +
          /* 真实生成的配图：出图成功后直接显示在模块预览里，不再只有占位 */
          (m.image && (m.image.b64 || m.image.url)
            ? '<div class="lg-ap-cm-img"><img src="' + aplusImgSrc(m.image) + '" alt="A+ 配图" />' +
              /* 复用商品图要说清楚来源，否则运营会以为又花了一次图片模型的钱 */
              '<span class="lg-ap-img-tag' + (m.image.reusedFrom ? ' reuse' : '') + '">' +
                (m.image.reusedFrom ? '↺ 复用「' + esc(m.imageNote || m.image.reusedFrom) + '」' : '已出图 · ' + esc(m.image.model || '')) +
              '</span></div>'
            : '') +
          (m.status === 'generating' ? '<div class="hint lg-ap-gen">◍ 正在出图…</div>' : '') +
          (m.status === 'failed' ? '<div class="hint" style="color:#E45C69">出图失败：' + esc(m.imageError || '') + '</div>' : '') +
          (m.title ? '<div class="lg-ap-cm-t">' + esc(m.title) + '</div>' : '<span class="hint">未填标题</span>') +
          (t.purpose ? '<div class="lg-ap-cm-purpose">目的：' + esc(t.purpose) + '</div>' : '') +
          (m.imageCaption ? '<div class="lg-ap-cm-c">' + esc(m.imageCaption) + '</div>' : '') +
          (m.key === 'carousel'
            ? '<div class="lg-ap-carousel">' + (arr(m.shots).length ? arr(m.shots).map(function (sh, si) {
                return '<div class="lg-ap-shot' + (sh.b64 || sh.dataUrl ? ' has' : '') + '">' +
                  (sh.dataUrl || sh.b64 ? '<img src="' + (sh.dataUrl || b64DataUrl(sh.b64)) + '" />' : (si + 1)) + '</div>';
              }).join('') : '<div class="hint">暂无图片，至少需要 3 张</div>') + '</div>'
            : (hasShots ? '<div class="hint">已配 ' + hasShots + ' 张图</div>' : '')) +
          '</div></div>';
      }).join('') + (mods.length ? '' : '<div class="lg-empty">尚无模块</div>') + '</div></section>';

    /* 右：模块设置 */
    const right = '<aside class="lg-ap-right"><div class="lg-ap-mh"><b>模块设置</b>' +
      (cur && cur.allowVisual === false ? '<span class="lg-ap-warn">文案待检查</span>' : '<span class="lg-ap-ok">尺寸符合</span>') + '</div>' +
      (cur ? '<div class="lg-ap-set">' +
        '<div class="lg-ap-setb"><b>' + esc(cur.label || cur.key) + '</b><span>' + esc('桌面端 1464 × 600 px') + '</span></div>' +
        '<div class="lg-field wide"><label>主标题</label><input class="input" data-lgap="title" data-i="' + (S.apSel || 0) + '" value="' + esc(cur.title || '') + '" maxlength="80" /></div>' +
        '<div class="lg-field wide"><label>副标题 / 正文</label><textarea class="input" rows="3" data-lgap="body" data-i="' + (S.apSel || 0) + '">' + esc(cur.body || '') + '</textarea></div>' +
        '<div class="lg-field wide"><label>图片内文案</label><textarea class="input" rows="2" data-lgap="imageCaption" data-i="' + (S.apSel || 0) + '">' + esc(cur.imageCaption || '') + '</textarea></div>' +
        '<div class="lg-field wide"><label>图片说明 / 素材要求</label><input class="input" data-lgap="assets" data-i="' + (S.apSel || 0) + '" value="' + esc(cur.assets || '') + '" /></div>' +
        '<div class="lg-field wide"><label>文案形式</label>' +
        '<div class="lg-ap-modes"><span class="lg-scope' + (cur.allowVisual === false ? ' on' : '') + '">有文案</span>' +
        '<span class="lg-scope' + (cur.allowVisual ? ' on' : '') + '">可纯视觉</span></div></div>' +
        '<div class="lg-ap-setops">' +
        '<button class="btn sm primary" data-act="lg.ap.image" data-i="' + (S.apSel || 0) + '">' +
          (cur.status === 'generating' ? '出图中…' : (cur.image ? '重新生成图片' : '✦ 生成图片')) + '</button>' +
        '<button class="btn sm" data-act="lg.ap.save">保存模块</button>' +
        '<button class="btn sm" data-act="lg.ap.regen">重新生成本模块文案</button>' +
        (cur.key === 'carousel' ? '<button class="btn sm" data-act="lg.ap.addshot" data-i="' + (S.apSel || 0) + '">＋ 加一张图</button>' : '') +
        '</div></div>' : '<div class="lg-empty">请选择模块</div>') +
      '</aside>';

    return card('高级 A+ 内容', '模块可排序、可编辑；文案与素材按模块独立管理',
      '<div class="lg-apl-3col">' + left + center + right + '</div>' +
      '<div class="lg-tools">' +
      '<button class="btn sm primary" data-act="lg.ap.imageAll">✦ 一键生成 A+ 全部配图</button>' +
      '<button class="btn sm" data-act="lg.ap.imageRegen">↻ 重新生成全部配图</button>' +
      '<button class="btn sm" data-act="lg.ap.plan">↻ 重新生成整套</button>' +
      '<button class="btn sm" data-act="lg.ap.save">保存 A+ 策划</button>' +
      '<button class="btn sm" data-act="lg.ap.sync">从图文策划同步</button></div>' +
      skillBar('aplus') +
      imgEditBar(), '<span class="lg-tag">STEP 06</span>');
  }

  /* ================= STEP 07 审核与导出 ================= */
  function csRow(k, v) {
    return '<div class="lg-cs-row"><span>' + esc(k) + '</span><b>' + esc(v || '—') + '</b></div>';
  }

  function stepAudit() {
    const c = S.compliance;
    const filter = S.auditFilter || 'all';
    const stMeta = {
      blocked: ['禁止发布', 'red'], needs_review: ['待人工确认', 'orange'], passed_auto_check: ['当前检查通过', 'green']
    }[(c && c.summary && c.summary.status) || ''] || ['尚未审核', 'gray'];

    const info = c ? '<div class="lg-cs-info">' +
      csRow('产品名称', c.audit_meta.product_name) + csRow('ASIN / SKU', [c.audit_meta.asin, c.audit_meta.sku].filter(Boolean).join(' / ')) +
      csRow('目标站点', c.audit_meta.marketplace) + csRow('产品类目', c.audit_meta.category || '未填写') +
      csRow('审核内容', c.audit_meta.content_type === 'PREMIUM_A_PLUS' ? 'Listing 文案 + 图片 + 高级 A+' : 'Listing 文案 + 图片') +
      csRow('规则核验日期', c.audit_meta.rule_verified_at || '待核实（未硬编码官方条款号）') +
      csRow('资料来源', c.audit_meta.source_completeness === 'complete' ? '完整' : (c.audit_meta.source_completeness === 'partial' ? '部分（缺证明类资料）' : '缺失（仅能做通用扫描）')) +
      '</div>' : '';

    const sum = c ? '<div class="lg-cs-sum">' +
      '<div class="lg-asum red"><b>' + c.summary.red_count + '</b><span>红色 · 建议拦截</span></div>' +
      '<div class="lg-asum orange"><b>' + c.summary.yellow_count + '</b><span>黄色 · 待确认</span></div>' +
      '<div class="lg-asum green"><b>' + c.summary.green_count + '</b><span>通过检查项</span></div>' +
      '<div class="lg-cs-status ' + stMeta[1] + '"><b>' + stMeta[0] + '</b><span>' + esc(c.summary.note) + '</span></div>' +
      '</div>' : '';

    const list = c ? (function () {
      const rows = arr(c.findings).filter(function (f) {
        return filter === 'all' || (filter === 'red' && f.risk_level === 'red') || (filter === 'yellow' && f.risk_level === 'yellow');
      });
      const chips = [['all', '全部 ' + c.findings.length], ['red', '红色 ' + c.summary.red_count], ['yellow', '黄色 ' + c.summary.yellow_count]]
        .map(function (x) {
          return '<button class="lg-cs-chip' + (filter === x[0] ? ' on' : '') + '" data-act="lg.audit.filter" data-v="' + x[0] + '">' + esc(x[1]) + '</button>';
        }).join('');
      if (!rows.length) return '<div class="lg-cs-chips">' + chips + '</div><div class="lg-empty">该筛选下没有问题</div>';
      return '<div class="lg-cs-chips">' + chips + '</div><div class="lg-cs-list">' + rows.map(function (f) {
        return '<div class="lg-cs-item ' + (f.risk_level === 'red' ? 'red' : 'yellow') + '">' +
          '<div class="lg-cs-ih"><span class="lg-cs-id">' + esc(f.finding_id) + '</span>' +
          '<b>' + esc(f.location) + '</b>' +
          App.badge(f.risk_level === 'red' ? '红色 · 建议拦截' : '黄色 · 待确认', f.risk_level === 'red' ? 'red' : 'orange') +
          '<span class="lg-cs-rule">' + esc(f.rule_category) + '</span></div>' +
          '<div class="lg-cs-orig">' + esc(f.original_content || '—') + '</div>' +
          '<div class="lg-cs-reason">' + esc(f.reason) + '</div>' +
          '<div class="lg-cs-meta">依据：' + esc(f.policy_source) + '</div>' +
          (arr(f.evidence_required).length ? '<div class="lg-cs-need">需补充：' + esc(f.evidence_required.join('、')) + '</div>' : '') +
          '<div class="lg-cs-act">修改建议：' + esc(f.recommended_action) +
          (f.suggested_rewrite ? '｜可直接替换：' + esc(f.suggested_rewrite) : '') + '</div>' +
          '</div>';
      }).join('') + '</div>';
    })() : '';

    const human = c && arr(c.human_review_required).length
      ? '<div class="lg-cs-human"><b>待人工确认事项（' + c.human_review_required.length + '）</b>' +
        c.human_review_required.map(function (x) { return '<div class="lg-cs-hrow">· ' + esc(x) + '</div>'; }).join('') + '</div>'
      : '';

    const rules = c && arr(c.rules_checked).length
      ? '<details class="lg-cs-rules"><summary>本次命中的规则（' + c.rules_checked.length + ' 类，全部为「待核实」）</summary>' +
        c.rules_checked.map(function (r) {
          return '<div class="lg-cs-rrow"><b>' + esc(r.id) + '</b><span>' + esc(r.name) + '</span><i>' + r.hits + ' 处 · ' + esc(r.status) + '</i></div>';
        }).join('') + '</details>'
      : '';

    const exps = [
      ['fact', '产品事实表', 'CSV / JSON'], ['points', '产品卖点分析', 'CSV'],
      ['copy', '多语言 Listing', 'CSV / TXT'], ['keywords', '关键词布局表', 'CSV'],
      ['images', '图片策划及提示词', 'TXT / JSON'], ['aplus', 'A+ 模块文案', 'CSV'],
      ['audit', '合规审核报告', 'CSV'], ['package', '全部上架资料', 'ZIP']
    ];
    const expRows = exps.map(function (e) {
      const blocked = e[0] === 'package' && c && c.summary.red_count > 0;
      return '<div class="lg-exp' + (blocked ? ' blocked' : '') + '"><b>' + esc(e[1]) + '</b><span>' +
        (blocked ? '有红色问题，按合规要求阻断打包' : esc(e[2])) + '</span>' +
        '<button class="btn sm" data-act="lg.export" data-kind="' + e[0] + '">' + (blocked ? '先修正' : '导出') + '</button></div>';
    }).join('');

    return card('合规审核、预览与成果导出', 'Skill：Amazon Listing & A+ 合规审核（按站点与内容位置区分主图/副图/A+）',
      '<div class="lg-tools"><button class="btn primary sm" data-act="lg.audit.run">✦ 执行合规审核</button>' +
      (c ? '<span class="hint">上次执行 ' + dt(S.auditAt) + '｜规则库状态：待核实</span>' : '') +
      '<button class="btn sm" data-act="lg.audit.rules">查看审核规则</button></div>' +
      (c ? info + sum + list + human + rules +
        '<div class="lg-cs-final">最终建议：' + esc(arr(c.release_recommendation && c.release_recommendation.conditions).join('；')) +
        '｜' + esc(c.disclaimer || '') + '</div>'
        : '<div class="lg-empty">尚未执行合规审核<div class="hint">审核会读取已确认的产品事实、7 张图片策划、Listing 文案与 A+ 模块，不会修改任何内容</div></div>') +
      '<div class="lg-sec">成果导出</div><div class="lg-exps">' + expRows + '</div>',
      '<span class="lg-tag">STEP 07</span>');
  }

  /* ================= STEP 08 完整预览：买家视角 + 质量合规报告 ================= */
  function previewImgSrc(img) {
    if (!img) return '';
    if (img.url) return img.url;
    if (img.dataUrl) return img.dataUrl;
    if (img.b64) return b64DataUrl(img.b64);
    return '';
  }
  function aplusPreviewSrc(m) {
    if (m && m.image && (m.image.b64 || m.image.url || m.image.dataUrl)) return previewImgSrc(m.image);
    const shots = arr(m && m.shots);
    for (let i = 0; i < shots.length; i++) {
      const sh = shots[i];
      if (sh && (sh.b64 || sh.dataUrl || sh.url)) return previewImgSrc(sh);
    }
    return '';
  }

  /* ================= STEP 09 Listing 完稿 =================
   * 预览满意后的收尾工作台：
   *   1) 按国家逐个微调文案（复用文案编辑器，但只留完稿需要的字段）
   *   2) 图片一键换语言（多国版本要当地文字的图）
   *   3) 生成多国完稿版本，供下载
   */
  function stepFinal() {
    const d = S.finalData;
    if (!d) return card('Listing 完稿', '把定稿整理成多国上架版本', '<div class="lg-empty">正在读取…</div>');

    const copies = arr(d.copies);
    const sites = arr(S.boot && S.boot.sites);
    const doneSites = copies.map(function (c) { return c.site; });

    /* 顶部：完成度总览 */
    const cards = sites.filter(function (st) { return doneSites.indexOf(st.code) >= 0; }).map(function (st) {
      const c = copies.find(function (x) { return x.site === st.code; });
      const ct = c.contents || {};
      const lacks = ['title', 'bullets', 'description'].filter(function (k) {
        return !ct[k] || (Array.isArray(ct[k]) ? !ct[k].length : !String(ct[k]).trim());
      });
      const zhOk = !!(c.zh && (c.zh.title || arr(c.zh.bullets).length));
      return '<div class="lg-fin-card' + (lacks.length ? ' warn' : '') + '" data-act="lg.fin.open" data-c="' + esc(st.code) + '">' +
        '<div class="lg-fin-h"><b>' + esc(st.code) + '</b><span>' + esc(st.langLabel) + '</span>' +
        (lacks.length ? '<em>缺 ' + lacks.length + ' 项</em>' : '<em class="ok">完整</em>') + '</div>' +
        '<div class="lg-fin-t">' + esc(short(ct.title || '（无标题）', 56)) + '</div>' +
        '<div class="lg-fin-m"><span>五点 ' + arr(ct.bullets).length + '/5</span>' +
        '<span>中文对照 ' + (zhOk ? '✓' : '—') + '</span></div></div>';
    }).join('');

    const empty = !cards.length
      ? '<div class="lg-empty">还没有任何国家的文案<div class="hint">先回到「多站点文案」生成，或在 STEP01 选好目标国家一键生成</div></div>'
      : '';

    /* 图片换语言：多国版需要当地文字的图 */
    const imgBlock = '<div class="lg-fin-sec"><div class="lg-fin-sec-h"><b>多国图片</b>' +
      '<span class="hint">把图片上的文字换成目标市场语言（主图按亚马逊规范不加文字）</span></div>' +
      '<div class="lg-fin-imgops">' +
      '<label class="lg-fin-sel">目标国家<select class="input sm" id="lgFinImgSite">' +
      sites.map(function (st) { return '<option value="' + esc(st.code) + '">' + esc(st.code + ' · ' + st.name) + '</option>'; }).join('') +
      '</select></label>' +
      '<button class="btn sm" data-act="lg.fin.imgLang">⇄ 图片文字换成该国语言</button>' +
      '<span class="hint">会调用图片模型：未配置时会如实提示，不伪造</span>' +
      '</div></div>';

    /* 生成多国完稿 */
    const exportBlock = '<div class="lg-fin-sec"><div class="lg-fin-sec-h"><b>生成多国完稿</b>' +
      '<span class="hint">按已选国家导出完整上架包（文案 + 图片 + A+）</span></div>' +
      '<div class="lg-fin-exp">' +
      '<button class="btn primary sm" data-act="lg.fin.export">⬇ 生成多国完稿</button>' +
      '<button class="btn sm" data-act="lg.fin.copyPrev">⧉ 复制到新 Listing 项目</button>' +
      '</div>' +
      (arr(d.exports).length ? '<div class="lg-fin-list">' + d.exports.map(function (x) {
        return '<div class="lg-fin-row"><b>' + esc(x.name) + '</b><span>' + esc(x.summary || '') + '</span>' +
          '<em>' + esc(String(x.at || '').slice(0, 16).replace('T', ' ')) + '</em></div>';
      }).join('') + '</div>' : '<div class="hint" style="margin-top:8px">还没有生成过完稿包</div>') +
      '</div>';

    return card('Listing 完稿', '预览满意后，把整套内容整理成各语种上架版本',
      '<div class="lg-fin-grid">' + cards + '</div>' + empty + imgBlock + exportBlock +
      skillBar('final'));
  }

  function stepPreview() {
    const d = S.previewData;
    if (!d) {
      return card('完整 Listing 预览', '买家视角预览，模拟亚马逊商品详情页',
        '<div class="lg-empty">正在汇总成品…<div class="hint">包含标题五点、7 张图片、A+ 模块与合规报告</div></div>',
        '<button class="btn primary sm" data-act="lg.preview.load">↻ 汇总成品</button>');
    }
    const tabs = '<div class="lg-pv-tabs">' +
      '<button class="lg-pv-tab' + (S.previewTab === 'listing' ? ' on' : '') + '" data-act="lg.preview.tab" data-v="listing">① 完整 Listing 预览 · 买家视角</button>' +
      '<button class="lg-pv-tab' + (S.previewTab === 'quality' ? ' on' : '') + '" data-act="lg.preview.tab" data-v="quality">② 质量与合规报告 · 审核视角</button>' +
      '</div>';
    const body = S.previewTab === 'quality' ? previewQuality(d) : previewBuyer(d);
    return card('完整 Listing 预览', '第 08 步 · ' + esc(d.site || '') + ' 站点 · 每个模块可点击修改，最后可导出',
      tabs + body,
      '<div class="lg-tools">' +
      '<button class="btn sm" data-act="lg.preview.load">↻ 刷新成品</button>' +
      '<button class="btn primary sm" data-act="lg.export" data-kind="package">⬇ 导出整套上架资料</button>' +
      '</div>', '<span class="lg-tag">STEP 08</span>');
  }

  /* Tab 1 买家视角：模拟亚马逊商品详情页 */
  function previewBuyer(d) {
    const L = d.listing || {};
    const imgs = arr(d.images);
    const aplus = arr(d.aplus);
    const fact = d.fact || {};
    const main = imgs.find(function (x) { return /主图|main|hero/i.test(x.label || '') || x.no === 1 || x.key === 'main'; }) || imgs[0];
    const thumbs = imgs.filter(function (x) { return x !== main; });
    const gallery = '<div class="lg-pv-gallery">' +
      '<div class="lg-pv-mainimg">' + (main && previewImgSrc(main.image)
        ? '<img src="' + previewImgSrc(main.image) + '" alt="主图" />'
        : '<div class="lg-pv-photo">主图待生成<div class="hint">' + esc((main && main.label) || '商品主图') + '</div></div>') +
      '<span class="lg-pv-zoom">点击放大</span></div>' +
      '<div class="lg-pv-thumbs">' + (thumbs.length ? thumbs.map(function (x) {
        return '<div class="lg-pv-thumb" title="' + esc(x.label || '') + '">' +
          (previewImgSrc(x.image) ? '<img src="' + previewImgSrc(x.image) + '" alt="' + esc(x.label || '') + '" />' : '<span>' + esc(x.label || '') + '</span>') + '</div>';
      }).join('') : '<div class="hint">副图待生成</div>') + '</div></div>';

    const title = '<div class="lg-pv-block"><div class="lg-pv-bh"><b>标题</b>' +
      '<button class="btn xs" data-act="lg.preview.edit" data-f="title">点击修改</button></div>' +
      '<div class="lg-pv-title">' + esc(L.title || '（标题未生成）') + '</div>' +
      '<div class="lg-pv-meta">' + esc(L.chars && L.chars.title || String(L.title || '').length) + ' 字符 · ' + esc(d.site || '') + '</div></div>';

    const bullets = '<div class="lg-pv-block"><div class="lg-pv-bh"><b>五点描述</b>' +
      '<button class="btn xs" data-act="lg.preview.edit" data-f="bullets">点击修改</button></div>' +
      '<ul class="lg-pv-bullets">' + (arr(L.bullets).length ? arr(L.bullets).map(function (b) {
        return '<li>' + esc(b) + '</li>';
      }).join('') : '<li class="hint">五点未生成</li>') + '</ul></div>';

    const desc = '<div class="lg-pv-block"><div class="lg-pv-bh"><b>商品描述</b>' +
      '<button class="btn xs" data-act="lg.preview.edit" data-f="description">点击修改</button></div>' +
      '<div class="lg-pv-desc">' + esc(L.description || '（描述未生成）') + '</div></div>';

    /* 规格参数必须是目标站点语言：优先用文案阶段生成的 specsLocalized */
    const specsLocal = arr(L.specsLocalized);
    const specsRows = specsLocal.length
      ? specsLocal.map(function (x) { return '<div class="lg-pv-spec"><span>' + esc(x.label || '') + '</span><b>' + esc(x.value || '') + '</b></div>'; }).join('')
      : Object.keys(fact).filter(function (k) { return fact[k] && typeof fact[k] !== 'object'; })
        .map(function (k) { return '<div class="lg-pv-spec"><span>' + esc(k) + '</span><b>' + esc(fact[k]) + '</b></div>'; }).join('');
    const specs = '<div class="lg-pv-block"><div class="lg-pv-bh"><b>规格参数</b>' +
      '<button class="btn xs" data-act="lg.preview.edit" data-f="fact">点击修改</button></div>' +
      '<div class="lg-pv-specs">' + (specsRows || '<div class="hint">规格参数待生成（重新生成文案即可产出' + esc(d.site || '') + ' 站点语言版本）</div>') +
      '</div></div>';

    const aplusHtml = '<div class="lg-pv-block"><div class="lg-pv-bh"><b>A+ 内容</b>' +
      '<button class="btn xs" data-act="lg.preview.gotoaplus">前往 A+ 编辑</button></div>' +
      (aplus.length ? aplus.map(function (m, i) {
        const src = aplusPreviewSrc(m);
        return '<div class="lg-pv-apmod"><div class="lg-pv-apmod-h">' + (i + 1) + '. ' + esc(m.title || m.key || 'A+ 模块') + '</div>' +
          (src ? '<img class="lg-pv-apimg" src="' + src + '" alt="A+ 配图" />' : '<div class="lg-pv-photo sm">A+ 配图待生成</div>') +
          '<div class="lg-pv-apbody">' + esc(m.body || '') + '</div></div>';
      }).join('') : '<div class="hint">暂无 A+ 模块</div>') + '</div>';

    const kw = '<div class="lg-pv-block"><div class="lg-pv-bh"><b>Search Terms / 关键词</b>' +
      '<button class="btn xs" data-act="lg.preview.edit" data-f="searchTerms">点击修改</button></div>' +
      '<div class="lg-pv-kw">' + esc(L.searchTerms || (arr(L.keywords).join(', ')) || '（未生成）') + '</div></div>';

    return '<div class="lg-pv-buyer">' +
      '<div class="lg-pv-col-left">' + gallery + '</div>' +
      '<div class="lg-pv-col-right">' + title + bullets + '</div>' +
      '</div>' + desc + specs + aplusHtml + kw;
  }

  /* Tab 3 质量与合规报告：审核视角，8 项指标 */
  function previewQuality(d) {
    const L = d.listing || {};
    const fact = d.fact || {};
    const compliance = d.compliance;
    const audit = d.audit;
    const imgs = arr(d.images);
    const aplus = arr(d.aplus);
    const kw = arr(L.keywords);
    const title = String(L.title || '');
    const bullets = arr(L.bullets);
    const factBlob = JSON.stringify(fact);
    const kwHit = kw.filter(function (k) { return k && (title + ' ' + bullets.join(' ')).toLowerCase().indexOf(String(k).toLowerCase()) >= 0; }).length;
    const cov = kw.length ? Math.round(kwHit / kw.length * 100) : 0;
    const over = function (n, lim) { return n > lim; };
    const redFindings = compliance ? arr(compliance.findings).filter(function (f) { return f.risk_level === 'red'; }) : [];
    const yellowFindings = compliance ? arr(compliance.findings).filter(function (f) { return f.risk_level === 'yellow'; }) : [];
    const generated = imgs.filter(function (x) { return x.status === 'generated' || x.status === 'uploaded'; }).length;

    function metric(name, pass, text, detail) {
      return '<div class="lg-pv-qm ' + (pass ? 'ok' : (pass === null ? 'warn' : 'bad')) + '">' +
        '<span class="lg-pv-qic">' + (pass === true ? '✓' : (pass === false ? '✕' : '!')) + '</span>' +
        '<div><b>' + esc(name) + '</b><span>' + esc(text) + '</span>' +
        (detail ? '<em>' + esc(detail) + '</em>' : '') + '</div></div>';
    }
    const rows = [
      metric('关键词覆盖率', cov >= 60, cov + '%（' + kwHit + '/' + kw.length + '）', '标题与五点中实际出现的核心关键词占比'),
      metric('关键词相关性', kw.length > 0, kw.length ? kw.slice(0, 8).join('、') : '未提取到关键词', '关键词应来自产品事实，与商品直接相关'),
      metric('标题长度', !over(title.length, 200), title.length + ' / 200 字符', '按目标站点当前限制核对'),
      metric('五点描述完整度', bullets.length >= 5 && bullets.every(function (b) { return String(b).length <= 500; }),
        bullets.length + '/5 条' + (bullets.some(function (b) { return String(b).length > 500; }) ? '，有超长条' : ''), '每条≤500 字符，共 5 条'),
      metric('产品事实一致性', redFindings.filter(function (f) { return /事实|数值|参数/.test(f.reason || ''); }).length === 0,
        redFindings.filter(function (f) { return /事实|数值|参数/.test(f.reason || ''); }).length + ' 处冲突', '文案数值与已确认事实的一致性'),
      metric('违禁词及夸大宣传', redFindings.length === 0,
        redFindings.length ? '红色 ' + redFindings.length + ' 项、黄色 ' + yellowFindings.length + ' 项' : '未命中违禁词', '促销/价格/绝对化/导流/评价引导'),
      metric('图片合规性', generated >= 7 && yellowFindings.filter(function (f) { return /图片|主图|副图/.test(f.location || ''); }).length === 0,
        '已生成 ' + generated + '/7 张', '主图白底无字、7 张齐全'),
      metric('缺失信息提醒', Object.keys(fact).length >= 4, Object.keys(fact).length + ' 项产品事实', '产品资料完整度')
    ].join('');

    const status = compliance && compliance.summary ? compliance.summary.status : 'none';
    const statusText = { blocked: '存在红色危险点，禁止发布', needs_review: '黄色待人工确认', passed_auto_check: '自动检查通过', none: '尚未审核' }[status] || status;
    return '<div class="lg-pv-quality">' +
      '<div class="lg-pv-qhead"><div><b>质量与合规报告</b><span>审核视角 · 8 项指标</span></div>' +
      '<div class="lg-pv-qstatus ' + (status === 'blocked' ? 'bad' : (status === 'passed_auto_check' ? 'ok' : 'warn')) + '">' + esc(statusText) + '</div></div>' +
      '<div class="lg-pv-qgrid">' + rows + '</div>' +
      (redFindings.length ? '<div class="lg-pv-qred"><b>需修正的红色危险点（' + redFindings.length + '）</b>' +
        redFindings.map(function (f) { return '<div>· ' + esc(f.location) + '：' + esc(f.reason) + '</div>'; }).join('') +
        '<div class="lg-tools" style="margin-top:8px"><button class="btn primary sm" data-act="lg.audit.autofix">✦ 一键修正危险点并重新审核</button></div></div>' : '') +
      '<div class="hint" style="margin-top:10px">本报告为自动规则检查，不构成法律意见，也不能保证通过 Amazon 官方审核。规则库状态：待核实。</div>' +
      '</div>';
  }

  /* ================= 右侧：产品事实核对（本模块不设聊天助手） =================
     需求明确：这一步不需要聊天助手，缺什么直接在左侧标红补写即可。
     右侧只保留「已确认事实 + 卖点」的快速核对，避免重复维护同一份信息。 */
  function sidePanel() {
    /* 原来这里是「对话助手 / 产品事实核对」两个 Tab。
       对话助手与页面右侧已有的 Agent 面板完全重复 —— 同一屏放两个聊天框，
       运营不知道该跟谁说。已删掉，侧栏只留产品事实核对。 */
    return '<div class="lg-side-card">' +
      '<div class="lg-side-tabs"><span class="lg-side-tab-single">产品事实核对</span></div>' +
      factBody() + '</div>';
  }

  /* ---------- 右侧：事实核对（原静态面板） ---------- */
  function factBody() {
    const f = (S.fact && S.fact.data) || {};
    const rows = [['产品', f.name], ['品牌', f.brand], ['型号', f.model], ['SKU', f.sku],
      ['类目', f.category], ['尺寸', f.dimensions], ['重量', f.weight], ['材质', f.material],
      ['兼容性', f.compatibility], ['目标用户', f.targets], ['场景', f.scenes]]
      .filter(function (r) { return r[1]; })
      .map(function (r) { return '<div class="lg-fact-row"><b>' + esc(r[0]) + '</b><span>' + esc(r[1]) + '</span></div>'; }).join('');
    const gapRows = (function () {
      const gaps = S.gaps || [];
      const miss = [];
      gaps.forEach(function (g) {
        g.fields.forEach(function (x) { if (!x.filled && x.required) miss.push(x.label); });
      });
      if (!S.gaps) return '<div class="hint">尚未解析资料，解析后这里会列出缺失项</div>';
      return miss.length
        ? '<div class="lg-side-miss"><b>⚠ 必填缺失 ' + miss.length + ' 项</b><span>' + esc(miss.join('、')) + '</span></div>'
        : (rows ? '<div class="lg-ok">必填资料完整</div>' : '');
    })();
    const pts = S.points ? arr(S.points.data.items).filter(function (x) { return x.enabled !== false; }) : [];
    return '<div class="lg-side-body">' +
      (rows || '<div class="lg-empty">尚未解析产品资料<div class="hint">在左侧上传或粘贴资料后点「确认并解析」</div></div>') +
      '<div class="lg-fact-check">' + gapRows + '</div>' +
      (pts.length ? '<div class="lg-sec">已确认卖点</div>' + pts.map(function (x) {
        return '<div class="lg-fact-row"><b>' + (x.type === 'differentiation' ? '差异' : '核心') + '</b><span>' + esc(x.text) + '</span></div>';
      }).join('') : '') +
      '</div>';
  }

  /* ---------- 右侧：对话式 Listing Agent ---------- */
  const AGENT_QUICK = [
    '现在进行到哪一步了？还缺什么？',
    '把 US 站标题改短一点，突出一级卖点',
    '给我看第 3 张图现在的内容',
    '合规还有哪些危险点？帮我改掉',
    '重新生成一版 US 站五点描述'
  ];

  function agentBody() {
    const msgs = arr(S.chat);
    const rows = msgs.length ? msgs.map(function (m) {
      if (m.role === 'user') {
        return '<div class="lg-chat-row me"><div class="lg-chat-bubble me">' + esc(m.text) + '</div></div>';
      }
      const acts = arr(m.results).filter(function (x) { return x.ok && x.type !== 'goto'; });
      const actHtml = acts.length
        ? '<div class="lg-chat-acts">' + acts.map(function (x) {
            return '<span class="lg-chat-act">✓ ' + esc(x.msg || x.type) + '</span>';
          }).join('') + '</div>' : '';
      return '<div class="lg-chat-row"><div class="lg-chat-bubble">' +
        esc(m.text).replace(/\n/g, '<br>') + actHtml + '</div></div>';
    }).join('') : '<div class="lg-chat-hint">直接说需求，比如「把标题改短」「跳到合规看危险点」「重新生成五点」。' +
      '我会自动打开对应页面、按你说的改，并告诉你改了什么。</div>';

    const quick = msgs.length ? '' : '<div class="lg-chat-quick">' + AGENT_QUICK.map(function (q) {
      return '<button data-act="lg.agent.quick" data-q="' + esc(q) + '">' + esc(q) + '</button>';
    }).join('') + '</div>';

    const busy = S.agentBusy
      ? '<div class="lg-chat-row"><div class="lg-chat-bubble typing">正在理解你的需求并执行…</div></div>' : '';

    const box = '<div class="lg-chat-box">' +
      '<textarea id="lgAgentInput" class="lg-chat-input" rows="2" placeholder="告诉 Agent 你想做什么…（Enter 发送，Shift+Enter 换行）">' +
      esc(S.agentDraft || '') + '</textarea>' +
      '<div class="lg-chat-bar">' +
      '<button class="btn xs" data-act="lg.agent.clear">清空</button>' +
      '<button class="btn primary sm" data-act="lg.agent.send"' + (S.agentBusy ? ' disabled' : '') + '>发送 ↵</button>' +
      '</div></div>';

    return '<div class="lg-side-body lg-chat-body">' +
      '<div class="lg-chat-log" id="lgChatLog">' + rows + busy + '</div>' +
      quick + box + '</div>';
  }

  /* ================= 交互 ================= */
  function val(sel) { const el = document.querySelector(sel); return el ? el.value : ''; }
  function valAll(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }

  L['lg.back'] = function () { S.project = null; S.stage = 'fact'; return reloadProjects(); };
  L['lg.open'] = async function (ds) { await openProject(ds.id); };
  /* 重命名：用自己的弹窗 + 输入框，避免内嵌 WebView 拦截原生 prompt */
  L['lg.proj.rename'] = function (ds) {
    const p = arr(S.boot.projects).find(function (x) { return x.id === ds.id; });
    const cur = (p && p.name) || '';
    App.modal({
      title: '重命名项目',
      body: '<div class="lg-rename"><label>项目名称</label>' +
        '<input id="lgRenameInput" class="lg-input" maxlength="60" value="' + esc(cur) + '" placeholder="例如 Anker 充电宝 US 站" /></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="lg.proj.rename.do" data-id="' + esc(ds.id) + '">保存</button>'
    });
    const inp = document.getElementById('lgRenameInput');
    if (inp) { inp.focus(); inp.select(); }
  };
  L['lg.proj.rename.do'] = async function (ds) {
    const inp = document.getElementById('lgRenameInput');
    const v = String((inp && inp.value) || '').trim();
    if (!v) return App.toast('项目名不能为空', 'error');
    const r = await App.call('lg.project.update', { id: ds.id, name: v.slice(0, 60) });
    if (!r.ok) return App.toast(r.error || '改名失败', 'error');
    App.closeModal();
    if (S.project && S.project.id === ds.id) S.project.name = v.slice(0, 60);
    await reloadProjects();
    App.toast('已改名', 'ok');
  };
  /* 删除项目：必须二次确认，避免误删（会连同该项目的文案/图片/A+/审核记录一起删除） */
  L['lg.proj.remove'] = function (ds) {
    const nm = ds.name || '该项目';
    App.modal({
      title: '删除项目',
      body: '<div class="adm-rule"><b>确定删除「' + esc(nm) + '」？</b>' +
        '<p>会一并删除这个项目的产品事实、卖点、多站点文案、图片、A+ 内容与审核记录，<strong>删除后无法恢复</strong>。</p></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn danger" data-act="lg.proj.remove.do" data-id="' + esc(ds.id) + '">确认删除</button>'
    });
  };
  L['lg.proj.remove.do'] = async function (ds) {
    const r = await App.call('lg.project.remove', { id: ds.id });
    if (!r.ok) return App.toast(r.error || '删除失败', 'error');
    if (S.project && S.project.id === ds.id) { S.project = null; S.stage = 'fact'; }
    await reloadProjects();
    App.toast('已删除', 'ok');
  };
  L['lg.new'] = async function () {
    const r = await App.call('lg.project.create', { name: '新 Listing 项目 ' + new Date().toLocaleDateString('zh-CN') });
    if (!r.ok) return App.toast(r.error, 'error');
    await openProject(r.project.id);
  };
  L['lg.stage'] = async function (ds) {
    S.stage = ds.v;
    refreshSkills();
    /* 进入第八步时自动汇总成品，用户不用先点「刷新成品」 */
    if (ds.v === 'preview' && S.project && !S.previewData) {
      await loadPreview();
    }
    renderStage();
  };

  async function reloadProjects() {
    const r = await App.call('lg.projects');
    if (r && r.ok) { S.boot = Object.assign({}, S.boot, { projects: r.projects, stages: r.stages, sites: r.sites, contentKinds: r.contentKinds }); }
    App.render();
  }

  async function openProject(id) {
    App.toast('正在加载项目…');
    const r = await App.call('lg.project.get', { id: id });
    if (!r.ok) return App.toast(r.error, 'error');
    S.project = r.project;
    S.boot = Object.assign({}, S.boot, { stages: r.stages, sites: r.sites, contentKinds: r.contentKinds, models: r.models });
    S.stage = r.project.stage || 'fact';
    S.skillKey = null; S.skillDetail = null; S.skillCheck = null;
    S.check = null;
    S.gaps = null; S.parsed = false;
    await loadStage();
    await refreshSkills();
    /* 带出这个项目的一键生成记录；仍在跑就继续轮询 */
    const st = await App.call('lg.auto.status', { projectId: id });
    if (st && st.ok) {
      S.auto = st.run;
      if (st.run && st.run.status === 'running') { S.autoOpen = true; startAutoPoll(); }
    }
    App.render();
  }

  async function loadStage() {
    if (!S.project) return;
    const id = S.project.id;
    const res = await Promise.all([
      App.call('lg.fact.get', { projectId: id }),
      App.call('lg.points.get', { projectId: id }),
      App.call('lg.copy.list', { projectId: id }),
      App.call('lg.brief.get', { projectId: id }),
      App.call('lg.images.get', { projectId: id }),
      App.call('lg.aplus.get', { projectId: id }),
      App.call('lg.audit.get', { projectId: id })
    ]);
    S.fact = res[0].ok ? res[0].fact : null;
    S.points = res[1].ok ? res[1].points : null;
    S.copies = res[2].ok ? res[2].copies : [];
    S.brief = res[3].ok ? res[3].plan : null;
    S.plan = res[4].ok ? res[4].plan : null;
    S.aplus = res[5].ok ? res[5].plan : null;
    S.audit = res[6].ok ? res[6].audit : null;
    S.auditAt = S.audit && S.audit.at;
    S.compliance = S.audit && S.audit.compliance;
    S.auditFilter = S.auditFilter || 'all';
    /* 重新进入项目时，若已解析过资料就直接展示整理结果 */
    if (S.fact && !S.gaps) {
      App.call('lg.fact.gaps', { projectId: id }).then(function (g) {
        if (g && g.ok) { S.gaps = g.gaps; S.parsed = !!S.fact; App.render(); }
      });
    }
    if (S.copies.length && !S.copies.some(function (c) { return c.site === S.copySite; })) S.copySite = S.copies[0].site;
    if (!arr(S.boot.autoSteps).length) {
      S.boot.autoSteps = ['产品资料结构化', '卖点提炼', 'Listing 文案', '图文策划', '图片提示词', '生成图片', 'A+ 内容', '合规审核'];
    }
  }
  function renderStage() { App.render(); }

  /* STEP01 */
  /* ---- STEP01 新交互：上传 / 粘贴 / 成品库 / 解析 / 补写 ---- */
  L['lg.file.pick'] = function () {
    let inp = document.getElementById('lgFileInput');
    if (!inp) return;
    inp.click();
  };
  L['lg.file.add'] = function (fileList) {
    const list = Array.prototype.slice.call(fileList || []);
    let pending = list.length;
    if (!pending) return;
    list.forEach(function (f) {
      if (f.size > 8 * 1024 * 1024) { App.toast(f.name + ' 超过 8MB，已跳过', 'error'); pending--; return; }
      const fr = new FileReader();
      fr.onload = function () {
        S.files.push({ name: f.name, size: f.size, data: fr.result });
        if (--pending === 0) { App.render(); App.toast('已添加 ' + list.length + ' 个文件', 'ok'); }
      };
      fr.onerror = function () { pending--; App.toast(f.name + ' 读取失败', 'error'); };
      fr.readAsDataURL(f);
    });
  };
  L['lg.file.del'] = function (ds) { S.files.splice(Number(ds.i), 1); App.render(); };

  /* 粘贴框是受控的：任何时刻都把 DOM 里的实际内容同步回 S.paste。
     否则用户输入后切阶段（DOM 被销毁）再点一键生成，就会「有资料却报缺资料」。 */
  function syncPaste() {
    const box = document.getElementById('lgPasteBox');
    if (box && typeof box.value === 'string' && box.value) S.paste = box.value;
    return S.paste || '';
  }

  /* ================= 一键生成：启动 + 轮询 ================= */
  /* 从当前页面能拿到的真实输入：粘贴文本 / 已上传文件 / 成品库选择 / 已补写的字段 */
  function autoInput() {
    const text = String(syncPaste() || '').trim();
    /* 已解析过资料时，把当前事实表里用户补写的内容作为已知项带上 */
    const known = {};
    if (S.fact && S.fact.data) {
      ['sku', 'category', 'brandColor', 'packageList', 'material', 'dimensions', 'weight', 'competitors',
        'targets', 'usage', 'limitations', 'model'].forEach(function (k) {
        if (String(S.fact.data[k] || '').trim()) known[k] = S.fact.data[k];
      });
    }
    return { text: text, files: arr(S.files).map(function (f) { return { name: f.name, size: f.size, data: f.data }; }),
      kbIds: arr(S.kbIds), known: known };
  }

  function stopAutoPoll() {
    if (S.autoPoll) { clearInterval(S.autoPoll); S.autoPoll = null; }
  }

  /* 一键生成的每个内部步骤 → 要自动打开给用户看的界面阶段。
     updates: 该步骤完成后会写入哪些数据（完成后重新拉取，让页面看到真实成果）。 */
  const AUTO_FOLLOW = {
    fact: 'fact', points: 'points', copy: 'copy', brief: 'brief',
    images: 'images', gen: 'images', aplus: 'aplus', audit: 'audit'
  };

  function startAutoPoll() {
    stopAutoPoll();
    let lastKey = null, lastStatus = null;
    S.autoFollow = true; /* 默认开启：跟着页面走 */
    S.autoPoll = setInterval(async function () {
      if (!S.project) return stopAutoPoll();
      const r = await App.call('lg.auto.status', { projectId: S.project.id });
      if (!r || !r.ok) return;
      S.auto = r.run;
      if (r.run && r.run.status === 'running') {
        const cur = arr(r.run.steps).find(function (x) { return x.status === 'running'; });
        if (cur && cur.elapsedMs) { S.autoTick = { key: cur.key, at: Date.now(), base: cur.elapsedMs }; }
        /* 正在跑的步骤变了 → 自动打开对应页面，并把已完成步骤的成果刷新到页面 */
        if (cur && (cur.key !== lastKey || lastStatus !== 'running')) {
          lastKey = cur.key; lastStatus = 'running';
          S.autoStage = cur.key;
          if (S.autoFollow && AUTO_FOLLOW[cur.key]) S.stage = AUTO_FOLLOW[cur.key];
          if (S.autoFollow) { await loadStage(); }
        }
        App.render(); return;
      }
      stopAutoPoll();
      await reloadProject();
      if (S.autoFollow) await loadStage();
      App.render();
      const status = r.run && r.run.status;
      if (status === 'done') {
        /* 全部跑完后自动打开第八步预览，并重新汇总成品（含新出的 A+ 配图） */
        if (S.autoFollow) { S.stage = 'preview'; await loadPreview(); }
        App.render();
        App.toast('一键生成完成，已打开完整预览：' + (r.run.artifacts && r.run.artifacts.imageGenerated || 0) +
          ' 张图、A+ ' + (r.run.artifacts && r.run.artifacts.aplusModules || 0) + ' 模块', 'ok');
      } else if (status === 'stopped') {
        App.toast('已停止，完成的成果保留在各步骤中', 'error');
      } else {
        App.toast('一键生成中断：' + ((r.run && r.run.blockers && r.run.blockers[0] && r.run.blockers[0].detail) || '见进度面板'), 'error');
      }
    }, 1200);
  }

  /* 点击后**立刻**给可见反馈：面板打开 + 写明缺什么。
     以前只在 toast 里提示一句，用户看不出发生了什么，以为按钮坏了。 */
  L['lg.auto.start'] = async function () {
    if (!S.project) return App.toast('请先打开一个项目', 'error');
    const run = S.auto;
    if (run && run.status === 'running') {
      S.autoOpen = true; App.render();
      return App.toast('正在执行中，进度在上面进度条里');
    }
    const input = autoInput();
    const hasFact = !!(S.fact && S.fact.data && String(S.fact.data.name || '').trim());
    if (!input.text && !input.files.length && !input.kbIds.length && !hasFact) {
      /* 不是静默失败：把面板打开并把缺口写在面板上 */
      S.autoOpen = true;
      S.autoNeed = { at: Date.now(), msg: '还没有任何产品资料。先在 STEP01 把资料粘贴进输入框（或上传文件 / 从成品库导入），再点一键生成。' };
      if (S.stage !== 'fact') S.stage = 'fact';
      S.parsed = false;
      App.render();
      return App.toast('缺少产品资料，已跳到 STEP01', 'error');
    }
    /* 已有成果时让用户选模式：确定=清掉旧 AI 成果全部重新生成；取消=沿用补缺 */
    let force = false;
    if (run && run.status !== 'running' && run.status === 'done') {
      force = !!w.confirm('检测到上次已生成完整成果。\n\n【确定】全部重新生成（文案/图片/A+ 重做，会真实消耗模型额度）\n【取消】沿用已有成果，只补缺失项\n\n请选择：');
    } else if (run && run.status === 'stopped') {
      force = !!w.confirm('上次被手动停止。\n\n【确定】从头重新生成\n【取消】从已有成果继续补缺\n\n请选择：');
    }
    S.autoNeed = null;
    S.autoOpen = true;
    S.autoStarting = true;
    App.render();
    const r = await App.call('lg.auto.start', {
      projectId: S.project.id, site: S.copySite || 'US', force: force,
      strategy: { site: S.copySite || 'US', lang: 'en', style: '科技感', textMode: 'copy' },
      text: input.text, files: input.files, kbIds: input.kbIds, known: input.known
    });
    S.autoStarting = false;
    if (!r.ok) {
      S.autoNeed = { at: Date.now(), msg: '启动失败：' + (r.error || '未知错误') };
      App.render();
      return App.toast(r.error || '启动失败', 'error');
    }
    S.auto = { status: 'running', steps: arr(S.boot.autoSteps).map(function (label, i) {
      return { key: 'wait' + i, label: label, status: i === 0 ? 'running' : 'wait', detail: '' }; }) };
    App.render();
    const st = await App.call('lg.auto.status', { projectId: S.project.id });
    if (st && st.ok && st.run) S.auto = st.run;
    App.render();
    startAutoPoll();
  };

  L['lg.auto.follow'] = function () {
    S.autoFollow = S.autoFollow === false;
    App.toast(S.autoFollow ? '已开启跟随：跑到哪一步就打开对应页面' : '已关闭跟随：不再自动切页', 'ok');
    App.render();
  };
  L['lg.auto.stop'] = async function () {
    if (!S.auto || !S.auto.id) return App.toast('没有正在运行的任务', 'error');
    if (!w.confirm('确定停止一键生成？下一步将不再执行，已完成的成果会保留。')) return;
    const r = await App.call('lg.auto.stop', { runId: S.auto.id });
    if (!r.ok) return App.toast(r.error || '停止失败', 'error');
    App.toast('已发送停止指令，正在收尾…', 'ok');
    /* 立即拉一次状态，让按钮变成停止态 */
    const st = await App.call('lg.auto.status', { projectId: S.project.id });
    if (st && st.ok) S.auto = st.run;
    App.render();
  };
  L['lg.auto.close'] = function () { S.autoOpen = false; App.render(); };
  L['lg.auto.open'] = async function () {
    S.autoOpen = true;
    if (S.project) {
      const st = await App.call('lg.auto.status', { projectId: S.project.id });
      if (st && st.ok) { S.auto = st.run; if (st.run && st.run.status === 'running') startAutoPoll(); }
    }
    App.render();
  };
  L['lg.auto.goto'] = function (ds) {
    if (ds.v) S.stage = ds.v;
    App.render();
  };

  /* ---------------- 解析进度 ----------------
   * 真实阶段（不是纯装饰）：
   *   1. 读取输入（粘贴文本 / 文件 / 成品库）
   *   2. 抽取文本（docx/xlsx 解包、pdf 说明）
   *   3. 模型结构化成产品事实（这一步最慢）
   *   4. 生成缺失项提示
   * 阶段是根据输入类型推算的，耗时占比按经验给；拿到结果就跳 100%。
   */
  function startParseProgress(hasText, fileN, kbN) {
    const box = document.getElementById('lgParseProg');
    if (!box) return { done: function () {} };
    const stages = [];
    if (hasText) stages.push({ p: 12, t: '读取粘贴的产品资料…', ms: 300 });
    if (fileN) stages.push({ p: 30, t: '解析 ' + fileN + ' 个上传文件（PDF / Word / Excel）…', ms: 700 });
    if (kbN) stages.push({ p: 42, t: '读取成品库资料 ' + kbN + ' 份…', ms: 500 });
    stages.push({ p: 58, t: '抽提产品参数、卖点与规格…', ms: 1200 });
    stages.push({ p: 74, t: 'AI 正在整理成结构化产品事实…', ms: 2400 });
    stages.push({ p: 88, t: '检查必填项是否齐全…', ms: 1600 });

    let i = 0, timer = null, stopped = false;
    const bar = box.querySelector('.lg-prog-bar i');
    const txt = box.querySelector('.lg-prog-t');
    const pctEl = box.querySelector('.lg-prog-p');
    box.hidden = false;
    box.classList.add('on');

    function paint(p, t) {
      if (bar) bar.style.width = p + '%';
      if (pctEl) pctEl.textContent = p + '%';
      if (txt && t) txt.textContent = t;
    }
    function step() {
      if (stopped) return;
      if (i >= stages.length) return;
      const st = stages[i++];
      paint(st.p, st.t);
      timer = setTimeout(step, st.ms);
    }
    paint(4, '正在准备…');
    timer = setTimeout(step, 160);

    return {
      done: function (ok) {
        stopped = true;
        if (timer) clearTimeout(timer);
        if (ok) {
          paint(100, '解析完成');
          setTimeout(function () { if (box) { box.classList.remove('on'); box.hidden = true; } }, 700);
        } else {
          paint(0, '解析失败');
          setTimeout(function () { if (box) { box.classList.remove('on'); box.hidden = true; } }, 1200);
        }
      }
    };
  }

  /* ---------- 目标国家交互 ---------- */
  L['lg.mk.toggle'] = function (ds) {
    const c = String(ds.c || '').toUpperCase();
    if (!c) return;
    S.markets = arr(S.markets);
    const i = S.markets.indexOf(c);
    if (i >= 0) S.markets.splice(i, 1); else S.markets.push(c);
    App.render();
  };

  /* 一键生成：按选中的国家逐个生成文案（无模型时如实报错，不伪造） */
  L['lg.mk.gen'] = async function () {
    const picked = arr(S.markets);
    if (!picked.length) return App.toast('请先选择至少一个国家', 'error');
    if (!S.parsed) return App.toast('请先解析产品资料', 'error');
    if (S.busy) return;
    S.busy = true;
    App.toast('正在为 ' + picked.length + ' 个国家生成文案…');
    let ok = 0; const fails = [];
    for (const c of picked) {
      try {
        const r = await App.call('lg.copy.generate', { projectId: S.project.id, site: c });
        if (r && r.ok) ok++; else fails.push(c + '：' + ((r && r.error) || '失败'));
      } catch (e) { fails.push(c + '：' + e.message); }
    }
    S.busy = false;
    S.markets = picked;
    /* 生成完直接跳文案页，让用户看到结果 */
    if (ok) {
      App.toast('已生成 ' + ok + ' 个国家文案' + (fails.length ? '，' + fails.length + ' 个失败' : ''));
      S.stage = 'copy';
      S.copySite = picked[0];
      reloadStage();
    } else {
      App.toast(fails[0] || '生成失败', 'error');
    }
  };

  /* 复制产品资料到新项目：带着产品事实（不含 AI 产物）开一个新项目 */
  L['lg.mk.copy'] = async function () {
    if (!S.parsed) return App.toast('当前项目还没有产品资料', 'error');
    const r = await App.call('lg.project.copyFacts', { projectId: S.project.id, markets: arr(S.markets) });
    if (!r || !r.ok) return App.toast((r && r.error) || '复制失败', 'error');
    App.toast('已在新项目「' + r.project.name + '」中带入产品资料');
    /* 刷新项目列表并跳到新项目 */
    try {
      const boot = await App.call('lg.boot', {});
      if (boot && boot.ok) S.boot = Object.assign({}, S.boot, boot);
    } catch (e) { /* 忽略 */ }
    S.project = r.project;
    S.stage = 'fact';
    S.parsed = !!r.fact;
    S.fact = r.fact || null;
    S.gaps = r.gaps || [];
    App.render();
  };

  /* ---------- Listing 完稿动作 ---------- */
  L['lg.fin.open'] = function (ds) {
    /* 点某个国家卡片 = 直接去文案页改它 */
    S.stage = 'copy';
    S.copySite = ds.c;
    App.render();
    loadStage();
  };
  L['lg.fin.export'] = async function () {
    const r = await App.call('lg.final.export', { projectId: S.project.id });
    if (!r || !r.ok) return App.toast((r && r.error) || '生成失败', 'error');
    App.toast('已生成多国完稿包：' + r.export.summary);
    S.finalData = null;
    App.render();
  };
  L['lg.fin.imgLang'] = async function () {
    const sel = document.getElementById('lgFinImgSite');
    const site = sel ? sel.value : 'US';
    const st = arr(S.boot && S.boot.sites).find(function (x) { return x.code === site; }) || { langLabel: site };
    if (S.busy) return;
    S.busy = true;
    App.toast('正在把图片文字换成' + st.langLabel + '…');
    const r = await App.call('lg.image.bulkText', {
      projectId: S.project.id, scope: 'all', lang: site, langLabel: st.langLabel
    });
    S.busy = false;
    if (!r || !r.ok) return App.toast((r && r.error) || '更换失败', 'error');
    App.toast('已提交 ' + (r.count || 0) + ' 张图片换字');
    S.finalData = null;
    App.render();
  };
  L['lg.fin.copyPrev'] = function () { return L['lg.mk.copy'](); };

  L['lg.parse'] = async function () {
    if (S.busy) return;
    const box = document.getElementById('lgPasteBox');
    const text = box ? box.value.trim() : (S.paste || '');
    S.paste = text;
    if (!text && !arr(S.files).length && !arr(S.kbIds).length) {
      return App.toast('请粘贴资料、上传文件，或从成品库选一份资料', 'error');
    }
    S.busy = true;
    /* 解析要跑好几秒（读文件→抽文本→模型结构化），原来只弹一句 toast，
       点了像没反应。这里做一条真实的阶段进度：每完成一步就推进，
       进度文字写清现在在干什么，用户知道系统没卡住。 */
    const prog = startParseProgress(text, arr(S.files).length, arr(S.kbIds).length);
    const r = await App.call('lg.fact.fromSources', {
      projectId: S.project.id, text: text,
      files: arr(S.files).map(function (f) { return { name: f.name, size: f.size, data: f.data }; }),
      itemIds: arr(S.kbIds)
    });
    S.busy = false;
    prog.done(r.ok);
    if (!r.ok) return App.toast(r.error, 'error');
    S.fact = r.fact;
    S.gaps = r.gaps || [];
    S.sources = r.sources || [];
    S.parsed = true;
    S.kbIds = [];
    await reloadProject();
    App.render();
    const missN = (r.gaps || []).reduce(function (n, g) {
      return n + g.fields.filter(function (x) { return !x.filled; }).length;
    }, 0);
    App.toast(r.note || ('解析完成：' + (missN ? '有 ' + missN + ' 项需要你补写（已标红）' : '资料已齐全')), missN ? 'error' : 'ok');
  };

  /* 返回输入态不清空已解析结果：用户只是回去补传资料，缺口标红应继续保留 */
  L['lg.fact.back'] = function () { S.parsed = false; App.render(); };

  L['lg.fact.save2'] = async function () {
    const data = Object.assign({}, (S.fact && S.fact.data) || {});
    valAll('[data-lg2]').forEach(function (el) { data[el.dataset.lg2] = el.value; });
    if (!String(data.name || '').trim()) return App.toast('产品名称不能为空', 'error');
    const r = await App.call('lg.fact.save', { projectId: S.project.id, data: data });
    if (!r.ok) return App.toast(r.error, 'error');
    S.fact = r.fact;
    const g = await App.call('lg.fact.gaps', { projectId: S.project.id });
    if (g && g.ok) S.gaps = g.gaps;
    await reloadProject();
    const miss = (S.gaps || []).reduce(function (n, x) {
      return n + x.fields.filter(function (y) { return !y.filled && y.required; }).length;
    }, 0);
    App.toast(miss ? ('已保存，还有 ' + miss + ' 项必填资料缺失') : '已保存，必填资料已齐全', miss ? 'error' : 'ok');
    App.render();
  };

  /* 成品库 = 知识库已确认的知识记录 + 原始文件 */
  L['lg.fact.kbPick'] = function () {
    Promise.all([App.call('kg.items', {}), App.call('kb.docs', {})]).then(function (res) {
      const items = (res[0] && res[0].ok ? arr(res[0].items) : []).filter(function (x) {
        return x.status === 'confirmed' || x.status === 'indexed';
      });
      const docs = (res[1] && res[1].ok ? arr(res[1].docs) : []);
      const rows = items.map(function (x) {
        return '<label class="check-line"><input type="checkbox" data-lgkb="' + esc(x.id) + '" /> ' +
          '<b>' + esc(x.name) + '</b> <span class="hint">' + esc(x.typeName || '') +
          (x.folderPath ? ' · ' + esc(x.folderPath) : '') + '</span></label>';
      }).join('') + docs.map(function (d) {
        return '<label class="check-line"><input type="checkbox" data-lgkb="' + esc(d.id) + '" /> ' +
          '<b>' + esc(d.name) + '</b> <span class="hint">原始文件 · ' + esc(d.kind) + '</span></label>';
      }).join('');
      if (!rows) {
        return App.modal({ title: '从成品库导入',
          body: '<div class="empty">成品库里还没有可用资料<div class="hint">在知识库中归档调研报告、说明书、Listing 优化方案后，这里就能直接引用</div></div>',
          footer: '<button class="btn" data-act="modal-close">关闭</button>' });
      }
      App.modal({ title: '从成品库导入',
        body: '<div class="notice">选中已归档的成果或原始文件，系统会读取其正文并提取产品事实；只引用，不复制文件。</div>' + rows,
        footer: '<button class="btn" data-act="modal-close">取消</button>' +
          '<button class="btn primary" data-act="lg.fact.kbOK2">导入并解析</button>' });
    });
  };
  L['lg.fact.kbOK2'] = function () {
    const ids = valAll('[data-lgkb]:checked').map(function (x) { return x.dataset.lgkb; });
    if (!ids.length) return App.toast('请至少选择一份资料', 'error');
    App.closeModal();
    S.kbIds = ids;
    return L['lg.parse']();
  };

  L['lg.fact.product'] = function () {
    App.call('res.products', {}).then(function (r) {
      const products = (r && r.ok ? arr(r.products) : []);
      if (!products.length) return App.toast('产品库为空，请先到数据中心新增产品', 'error');
      App.modal({ title: '从产品库引用',
        body: '<div class="notice">带入产品库的真实字段（名称/品牌/型号/SKU/规格/价格等），其余缺失项会标红，可原地补写。</div>' +
          '<div class="form-row"><label>选择产品</label><select class="input" id="lgPickProd">' +
          products.map(function (p) {
            return '<option value="' + esc(p.id) + '">' + esc(p.asin) + ' · ' + esc(p.site || '') + ' · ' + esc(p.name) + '</option>';
          }).join('') + '</select></div>',
        footer: '<button class="btn" data-act="modal-close">取消</button>' +
          '<button class="btn primary" data-act="lg.fact.productOK">引用</button>' });
    });
  };
  L['lg.fact.productOK'] = async function () {
    const el = document.getElementById('lgPickProd');
    const r = await App.call('lg.fact.fromProduct', { projectId: S.project.id, productId: el.value });
    App.closeModal();
    if (!r.ok) return App.toast(r.error, 'error');
    S.fact = r.fact;
    S.sources = [{ kind: 'product', name: '产品库' }];
    const g = await App.call('lg.fact.gaps', { projectId: S.project.id });
    S.gaps = (g && g.ok) ? g.gaps : [];
    S.parsed = true;
    await reloadProject();
    App.render();
    App.toast('已引用产品库数据，缺失项已标红', 'ok');
  };

  /* STEP02 */
  L['lg.points.gen'] = async function () {
    if (!S.boot.models.text.configured) return App.toast('未配置文本模型。可点击「手动录入」先录入卖点', 'error');
    App.toast('正在提炼卖点…');
    const r = await App.call('lg.points.generate', { projectId: S.project.id });
    if (!r.ok) return App.toast(r.error, 'error');
    S.points = r.points; await reloadProject();
    App.toast('卖点已生成，请勾选确认', 'ok');
  };
  L['lg.points.manual'] = async function () {
    const r = await App.call('lg.points.save', { projectId: S.project.id, data: { items: [{ text: '', type: 'core' }] } });
    if (!r.ok) return App.toast(r.error, 'error');
    S.points = r.points; renderStage();
  };
  L['lg.points.add'] = async function () {
    const d = cloneData();
    d.items.push({ text: '', type: 'core', enabled: true });
    S.points.data = d; renderStage();
  };
  L['lg.points.save'] = async function () {
    const d = cloneData();
    const r = await App.call('lg.points.save', { projectId: S.project.id, data: d });
    if (!r.ok) return App.toast(r.error, 'error');
    S.points = r.points; await reloadProject();
    App.toast('卖点已保存', 'ok');
  };
  function cloneData() {
    const d = S.points.data || {};
    const items = valAll('[data-lgp="text"]').map(function (el, i) {
      const ref = document.querySelector('[data-lgp="factRef"][data-i="' + i + '"]');
      const en = document.querySelector('[data-lgp="enabled"][data-i="' + i + '"]');
      const old = arr(d.items)[i] || {};
      return { id: old.id, type: old.type, text: el.value, factRef: ref ? ref.value : '', enabled: en ? en.checked : true };
    });
    return {
      positioning: val('[data-lgpos]'),
      items: items,
      targets: splitChips(val('[data-lgchip="targets"]')),
      pains: splitChips(val('[data-lgchip="pains"]')),
      scenes: splitChips(val('[data-lgchip="scenes"]'))
    };
  }
  function splitChips(s) { return String(s || '').split(/[、,，\n]/).map(function (x) { return x.trim(); }).filter(Boolean); }
  L['lg.point.up'] = function (ds) { return movePoint(Number(ds.i), -1); };
  L['lg.point.down'] = function (ds) { return movePoint(Number(ds.i), 1); };
  function movePoint(i, dir) {
    const items = arr(S.points.data.items);
    const j = i + dir;
    if (j < 0 || j >= items.length) return;
    const t = items[i]; items[i] = items[j]; items[j] = t;
    S.points.data.items = items; renderStage();
  }
  L['lg.point.del'] = function (ds) {
    S.points.data.items = arr(S.points.data.items).filter(function (x, i) { return i !== Number(ds.i); });
    renderStage();
  };

  /* ===== Listing 与视觉 9 Skill 动作 ===== */
  /* 阶段切换时刷新 Skill 清单（已产出/部分 状态），不阻塞页面切换 */
  async function refreshSkills() {
    if (!S.project) return;
    try {
      const r = await App.call('lg.skills.list', { projectId: S.project.id, site: S.copySite || 'US' });
      if (r && r.ok) { S.boot = Object.assign({}, S.boot || {}, { listingSkills: r.skills }); }
    } catch (e) { /* 网络失败时保留旧清单，不阻断页面 */ }
  }
  L['lg.skill.toggle'] = async function (ds) {
    if (S.skillKey === ds.v) { S.skillKey = null; return renderStage(); }
    S.skillKey = ds.v;
    S.skillDetail = null;
    renderStage();
    const r = await App.call('lg.skills.get', { projectId: S.project.id, site: S.copySite || 'US', skillKey: ds.v });
    if (r && r.ok) { S.skillDetail = r; renderStage(); }
    else App.toast((r && r.error) || '加载 Skill 失败', 'error');
  };
  L['lg.skill.copy'] = async function (ds) {
    const r = await App.call('lg.skills.get', { projectId: S.project.id, site: S.copySite || 'US', skillKey: ds.v });
    if (!r || !r.ok) return App.toast((r && r.error) || '没有可复制的提示词', 'error');
    const text = r.prompt || '';
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(text);
      else {
        const ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.left = '-9999px';
        document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
      }
      App.toast('提示词已复制（共 ' + text.length + ' 字）', 'ok');
    } catch (e) {
      App.toast('复制失败，请手动选中提示词复制', 'error');
    }
  };
  L['lg.skill.apply'] = async function (ds) {
    const r = await App.call('lg.skills.get', { projectId: S.project.id, site: S.copySite || 'US', skillKey: ds.v });
    if (!r || !r.ok) return App.toast('读取提示词失败', 'error');
    const prompt = String(r.prompt || '');
    /* 填到本阶段对应的输入框；没有目标输入框就复制并提示。
       图片阶段要用 img key（main / selling / feature）而不是下标，因为策划顺序可能变。 */
    const key = ds.v;
    let target = null;
    if (key === 'main-image') { target = document.querySelector('[data-lgimg-key="main"], [data-lgimg="0"]'); }
    else if (key === 'sub-image') { target = document.querySelector('[data-lgimg-key="selling"], [data-lgimg="1"]'); }
    else if (key === 'aplus-designer' || key === 'brand-story') { target = document.querySelector('[data-lgap="body"]'); }
    if (!target) {
      if (navigator.clipboard && navigator.clipboard.writeText) { try { await navigator.clipboard.writeText(prompt); } catch (e) {} }
      return App.toast('该阶段还没有可填入的输入框，提示词已复制，可直接粘贴给模型或用右侧 Agent 执行', 'ok');
    }
    target.value = prompt;
    target.dispatchEvent(new Event('input', { bubbles: true }));
    App.toast('已把提示词填入本阶段输入框，可继续修改', 'ok');
  };
  L['lg.skill.check'] = async function () {
    if (S.skillBusy) return;
    S.skillBusy = true;
    try {
      const r = await App.call('lg.skills.check', { projectId: S.project.id, site: S.copySite || 'US' });
      if (!r || !r.ok) return App.toast((r && r.error) || '校验失败', 'error');
      S.skillCheck = r;
      renderStage();
      App.toast(r.gate && r.gate.pass ? '校验通过：决策闸门③ 已满足' : '校验完成：有未通过项，见下方清单',
        r.gate && r.gate.pass ? 'ok' : 'error');
    } finally { S.skillBusy = false; }
  };

  /* STEP03 */
  L['lg.copy.site'] = async function (ds) {
    S.copySite = ds.v; S.check = null;
    const r = await App.call('lg.copy.check', { projectId: S.project.id, site: ds.v });
    if (r.ok) S.check = Object.assign({ site: ds.v }, r);
    renderStage();
  };
  L['lg.copy.saveCfg'] = async function () {
    const sites = valAll('[data-lgsite]:checked').map(function (x) { return x.dataset.lgsite; });
    const kinds = valAll('[data-lgkind]:checked').map(function (x) { return x.dataset.lgkind; });
    const r = await App.call('lg.project.update', { id: S.project.id, sites: sites, contentKinds: kinds });
    if (!r.ok) return App.toast(r.error, 'error');
    S.project = r.project; App.toast('生成配置已保存', 'ok');
  };
  L['lg.copy.gen'] = async function () {
    if (!S.boot.models.text.configured) return App.toast('未配置文本模型。可先保存配置后手动撰写文案', 'error');
    await L['lg.copy.saveCfg']();
    const sites = arr(S.project.sites);
    const kinds = arr(S.project.contentKinds);
    if (!sites.length) return App.toast('请先选择站点', 'error');
    if (!kinds.length) return App.toast('请先选择生成内容', 'error');
    App.toast('正在为 ' + sites.length + ' 个站点生成…');
    let okCount = 0, skipped = 0;
    for (const sc of sites) {
      const r = await App.call('lg.copy.generate', { projectId: S.project.id, site: sc, contentKinds: kinds });
      if (r.ok) { okCount++; skipped += arr(r.skippedEdited).length; }
      else App.toast(sc + ' 生成失败：' + r.error, 'error');
    }
    await loadStage(); await reloadProject();
    App.toast('完成 ' + okCount + '/' + sites.length + ' 个站点' + (skipped ? '（跳过 ' + skipped + ' 个已人工编辑字段）' : ''), okCount ? 'ok' : 'error');
  };
  L['lg.copy.genOne'] = async function (ds) {
    if (!S.boot.models.text.configured) return App.toast('未配置文本模型', 'error');
    App.toast('正在重新生成 ' + ds.site + '…');
    const r = await App.call('lg.copy.generate', { projectId: S.project.id, site: ds.site, contentKinds: S.project.contentKinds });
    if (!r.ok) return App.toast(r.error, 'error');
    await loadStage(); renderStage();
    App.toast('已重新生成' + (arr(r.skippedEdited).length ? '（已跳过人工修改字段）' : ''), 'ok');
  };
  L['lg.copy.savesite'] = async function (ds) {
    const cur = arr(S.copies).find(function (c) { return c.site === ds.site; });
    const contents = {};
    const titleEl = document.querySelector('[data-lgcopy="title"]');
    if (titleEl) contents.title = titleEl.value;
    const bul = valAll('[data-lgbullet]').map(function (x) { return x.value; });
    if (bul.length) contents.bullets = bul;
    const desc = document.querySelector('[data-lgcopy="description"]');
    if (desc) contents.description = desc.value;
    const st = document.querySelector('[data-lgcopy="searchTerms"]');
    if (st) contents.searchTerms = st.value;
    const r = await App.call('lg.copy.save', { projectId: S.project.id, site: ds.site, contents: contents });
    if (!r.ok) return App.toast(r.error, 'error');
    await loadStage(); renderStage();
    App.toast('已保存修改', 'ok');
  };
  L['lg.copy.check'] = async function () {
    const r = await App.call('lg.copy.check', { projectId: S.project.id, site: S.copySite });
    if (!r.ok) return App.toast(r.error, 'error');
    S.check = Object.assign({ site: S.copySite }, r);
    renderStage();
  };

  /* STEP04 */
  L['lg.img.plan'] = async function () {
    if (!S.boot.models.text.configured) return App.toast('未配置文本模型，无法自动策划。可在下方逐张手填提示词', 'error');
    App.toast('正在生成 7 张图片策划…');
    const r = await App.call('lg.images.plan', { projectId: S.project.id });
    if (!r.ok) return App.toast(r.error, 'error');
    S.plan = r.plan; renderStage();
    App.toast('7 张图片策划已生成，请审核提示词', 'ok');
  };
  L['lg.img.saveall'] = async function () {
    const items = arr(S.plan.items).map(function (x, i) {
      const el = document.querySelector('[data-lgimg="' + i + '"]');
      return Object.assign({}, x, { prompt: el ? el.value : x.prompt });
    });
    const r = await App.call('lg.images.save', { projectId: S.project.id, items: items });
    if (!r.ok) return App.toast(r.error, 'error');
    S.plan = r.plan; renderStage(); App.toast('提示词已保存', 'ok');
  };
  async function reloadPlan() {
    const r = await App.call('lg.images.get', { projectId: S.project.id });
    if (r && r.ok) S.plan = r.plan;
    renderStage();
  }
  L['lg.img.gen'] = async function (ds) {
    const item = arr(S.plan.items)[Number(ds.i)];
    if (!item) return;
    await savePrompts();
    App.toast('正在调用图片模型…');
    const r = await App.call('lg.images.generate', { projectId: S.project.id, key: item.key });
    if (!r.ok) { await reloadPlan(); return App.toast(r.error, 'error'); }
    await reloadPlan(); App.toast('图片已生成', 'ok');
  };
  L['lg.img.genAll'] = async function () {
    const items = arr(S.plan.items);
    if (!items.length) return App.toast('请先生成策划', 'error');
    if (!(S.boot.models.image || {}).configured) return App.toast('图片模型未配置，先去连接中心配置', 'error');
    await savePrompts();
    let ok = 0, fail = 0;
    for (let i = 0; i < items.length; i++) {
      App.toast('正在生成第 ' + (i + 1) + ' / ' + items.length + ' 张…');
      const r = await App.call('lg.images.generate', { projectId: S.project.id, key: items[i].key });
      if (r.ok) ok++; else fail++;
    }
    await reloadPlan();
    App.toast('生成完成：成功 ' + ok + ' 张' + (fail ? '，失败 ' + fail + ' 张' : ''), fail ? 'error' : 'ok');
  };
  async function savePrompts() {
    const items = arr(S.plan.items).map(function (x, i) {
      const el = document.querySelector('[data-lgimg="' + i + '"]');
      return Object.assign({}, x, { prompt: el ? el.value : x.prompt });
    });
    const r = await App.call('lg.images.save', { projectId: S.project.id, items: items });
    if (r && r.ok) S.plan = r.plan;
  }

  /* 选中图片（批量操作的范围基础） */
  Views.changes = Views.changes || {};
  Views.changes.lgsel = function (el) {
    const key = el.dataset.lgsel;
    const cur = arr(S.selImgs).slice();
    const i = cur.indexOf(key);
    if (el.checked && i < 0) cur.push(key);
    if (!el.checked && i >= 0) cur.splice(i, 1);
    S.selImgs = cur;
    App.render();
  };

  /* 参考图：上传后作为生成时的风格/外观约束 */
  L['lg.img.ref'] = function (ds) {
    const item = arr(S.plan.items)[Number(ds.i)];
    App.modal({ title: '上传参考图 · ' + esc(item.label),
      body: '<div class="notice">参考图用于约束产品外观与风格（例如真实产品照片）。生成时会与提示词一起提交给图片模型。</div>' +
        '<div class="form-row"><input type="file" id="lgRefFile" accept="image/*" multiple /></div>' +
        '<div class="hint">当前已有 ' + arr(item.refImages).length + ' 张参考图</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="lg.img.refOK" data-key="' + esc(item.key) + '">上传</button>' });
  };
  L['lg.img.refOK'] = function (ds) {
    const input = document.getElementById('lgRefFile');
    const file = input && input.files && input.files[0];
    if (!file) return App.toast('请选择图片', 'error');
    if (file.size > 4 * 1024 * 1024) return App.toast('图片需小于 4MB', 'error');
    const rd = new FileReader();
    rd.onload = async function () {
      const items = arr(S.plan.items).map(function (x) {
        if (x.key !== ds.key) return x;
        return Object.assign({}, x, { refImages: arr(x.refImages).concat([{ name: file.name, dataUrl: rd.result, at: new Date().toISOString() }]) });
      });
      const r = await App.call('lg.images.save', { projectId: S.project.id, items: items });
      App.closeModal();
      if (!r.ok) return App.toast(r.error, 'error');
      S.plan = r.plan; renderStage(); App.toast('参考图已添加', 'ok');
    };
    rd.readAsDataURL(file);
  };

  L['lg.img.upload'] = function (ds) {
    const item = arr(S.plan.items)[Number(ds.i)];
    App.modal({ title: '上传真实产品图 · ' + esc(item.label),
      body: '<div class="notice">仅接受真实产品图。图片只保存在本地工作台。</div>' +
        '<div class="form-row"><input type="file" id="lgUpFile" accept="image/*" /></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="lg.img.uploadOK" data-key="' + esc(item.key) + '">上传</button>' });
  };
  L['lg.img.uploadOK'] = function (ds) {
    const input = document.getElementById('lgUpFile');
    const file = input && input.files && input.files[0];
    if (!file) return App.toast('请选择图片', 'error');
    if (file.size > 4 * 1024 * 1024) return App.toast('图片需小于 4MB', 'error');
    const reader = new FileReader();
    reader.onload = async function () {
      const r = await App.call('lg.images.upload', { projectId: S.project.id, key: ds.key, dataUrl: reader.result });
      App.closeModal();
      if (!r.ok) return App.toast(r.error, 'error');
      await reloadPlan(); App.toast('已上传', 'ok');
    };
    reader.readAsDataURL(file);
  };

  /* ---- 图片优化与编辑 ---- */
  L['lg.edit.open'] = function (ds) { S.imgEdit = S.imgEdit === ds.v ? null : ds.v; App.render(); };
  L['lg.edit.close'] = function () { S.imgEdit = null; App.render(); };
  L['lg.edit.scope'] = function (ds) { S.editScope = ds.v; App.render(); };

  L['lg.edit.text'] = async function () {
    const keys = S.editScope === 'one' ? [arr(S.selImgs)[0]].filter(Boolean) : arr(S.selImgs);
    if (S.editScope !== 'all' && !keys.length) return App.toast('请先勾选要修改的图片', 'error');
    const langEl = document.getElementById('lgEditLang');
    const r = await App.call('lg.img.bulkText', {
      projectId: S.project.id, scope: S.editScope || 'one',
      keys: keys, lang: langEl ? langEl.value : 'en'
    });
    if (!r.ok) return App.toast(r.error, 'error');
    S.plan = r.plan;
    /* 文案变了，重绘才会生效；这里明确告知，避免把旧图当新图用 */
    App.toast('已改 ' + r.changed.length + ' 张图片的文字，需重新生成才会生效', 'ok');
    renderStage();
  };

  L['lg.edit.regen'] = async function () {
    const keys = S.editScope === 'all' ? arr(S.plan.items).map(function (x) { return x.key; }) : arr(S.selImgs);
    if (!keys.length) return App.toast('请先勾选要重新生成的图片', 'error');
    if (!(S.boot.models.image || {}).configured) return App.toast('图片模型未配置，先去连接中心配置', 'error');
    let ok = 0;
    for (let i = 0; i < keys.length; i++) {
      App.toast('正在重新生成 ' + (i + 1) + ' / ' + keys.length + '…');
      const r = await App.call('lg.images.generate', { projectId: S.project.id, key: keys[i] });
      if (r.ok) ok++;
    }
    await reloadPlan();
    App.toast('已重新生成 ' + ok + ' 张', 'ok');
  };

  L['lg.edit.region'] = function () {
    const instr = document.getElementById('lgRegionInstr');
    if (!S.regionKey || !S.regionBox) return App.toast('请先在上方图片卡片上框选区域', 'error');
    const box = S.regionBox;
    App.call('lg.img.region', {
      projectId: S.project.id, key: S.regionKey,
      box: { x: box.x / box.w0, y: box.y / box.h0, w: box.w / box.w0, h: box.h / box.h0 },
      instruction: instr ? instr.value : ''
    }).then(function (r) {
      if (!r.ok) return App.toast(r.error, 'error');
      App.toast('已记录局部修改（未选框区域将保持不变），重新生成该图即可应用', 'ok');
      return reloadPlan();
    });
  };

  L['lg.edit.style'] = async function () {
    const st = document.getElementById('lgStyleSel');
    const pal = document.getElementById('lgStylePalette');
    const font = document.getElementById('lgStyleFont');
    const r = await App.call('lg.img.style', {
      projectId: S.project.id, scope: 'all',
      style: st ? st.value : '', palette: pal ? pal.value : '', font: font ? font.value : ''
    });
    if (!r.ok) return App.toast(r.error, 'error');
    S.plan = r.plan;
    App.toast('已把「' + (st ? st.value : '') + '」应用到 ' + r.applied + ' 张图，重新生成后生效', 'ok');
    renderStage();
  };

  /* ---- STEP04 图文策划 ---- */
  function collectBrief() {
    if (!S.brief) return null;
    const items = arr(S.brief.items).map(function (x, i) {
      const g = function (k) { const e = document.querySelector('[data-lgbf="' + k + '"][data-i="' + i + '"]'); return e ? e.value : x[k]; };
      const mode = document.querySelector('[data-lgbfmode="' + i + '"]:checked');
      return Object.assign({}, x, {
        theme: g('theme'), focus: g('focus'),
        caption: x.key === 'main' ? '' : g('caption'),
        note: g('note'),
        textMode: x.key === 'main' ? 'visual' : (mode ? mode.value : (x.textMode || 'copy'))
      });
    });
    const aplus = arr(S.brief.aplus).map(function (m, i) {
      const g = function (k) { const e = document.querySelector('[data-lgbfa="' + k + '"][data-i="' + i + '"]'); return e ? e.value : m[k]; };
      return Object.assign({}, m, { goal: g('goal'), imageCaption: g('imageCaption'), assets: g('assets') });
    });
    const site = document.getElementById('lgBfSite');
    const lang = document.getElementById('lgBfLang');
    const style = document.getElementById('lgBfStyle');
    const tm = document.getElementById('lgBfText');
    return {
      items: items, aplus: aplus,
      strategy: {
        site: site ? site.value : (S.brief.strategy || {}).site,
        lang: lang ? lang.value : (S.brief.strategy || {}).lang,
        style: style ? style.value : (S.brief.strategy || {}).style,
        textMode: tm ? tm.value : (S.brief.strategy || {}).textMode
      }
    };
  }

  L['lg.brief.tab'] = function (ds) { S.briefTab = ds.v; App.render(); };

  L['lg.brief.plan'] = async function () {
    if (!S.boot.models.text.configured) return App.toast('未配置文本模型，无法自动策划', 'error');
    const site = document.getElementById('lgBfSite');
    const lang = document.getElementById('lgBfLang');
    const style = document.getElementById('lgBfStyle');
    const tm = document.getElementById('lgBfText');
    App.toast('正在生成整套图片与 A+ 策划…');
    const r = await App.call('lg.brief.plan', {
      projectId: S.project.id,
      strategy: {
        site: site ? site.value : 'US', lang: lang ? lang.value : 'en',
        style: style ? style.value : '科技感', textMode: tm ? tm.value : 'copy'
      }
    });
    if (!r.ok) return App.toast(r.error, 'error');
    S.brief = r.plan;
    App.render();
    App.toast('策划案已生成：' + arr(r.plan.items).length + ' 张主图 + ' + arr(r.plan.aplus).length + ' 个 A+ 模块', 'ok');
  };

  L['lg.brief.save'] = async function () {
    const p = collectBrief();
    if (!p) return App.toast('还没有策划案', 'error');
    const r = await App.call('lg.brief.save', { projectId: S.project.id, items: p.items, aplus: p.aplus, strategy: p.strategy });
    if (!r.ok) return App.toast(r.error, 'error');
    S.brief = r.plan; App.render(); App.toast('策划案已保存', 'ok');
  };

  L['lg.brief.captions'] = async function () {
    if (!S.brief) return App.toast('请先生成策划案', 'error');
    await L['lg.brief.save']();
    if (!S.boot.models.text.configured) return App.toast('未配置文本模型，无法自动写文案', 'error');
    App.toast('正在按每张图的主题与重点补文案…');
    const r = await App.call('lg.brief.captions', { projectId: S.project.id });
    if (!r.ok) return App.toast(r.error, 'error');
    S.brief = r.plan; App.render();
    App.toast('已为 ' + r.filled + ' 张图片生成图内文案（纯视觉的图不会被写入）', 'ok');
  };

  L['lg.brief.sync'] = async function () {
    if (!S.brief) return App.toast('请先生成策划案', 'error');
    await L['lg.brief.save']();
    const r = await App.call('lg.brief.syncAplus', { projectId: S.project.id });
    if (!r.ok) return App.toast(r.error, 'error');
    S.aplus = r.aplus;
    S.briefTab = 'aplus';
    App.render();
    App.toast('已同步到 A+ 策划（' + r.synced + ' 条 Listing 文案作为参照，不重复堆砌卖点）', 'ok');
  };

  L['lg.brief.next'] = async function () {
    const p = collectBrief();
    if (!p) return App.toast('请先生成策划案', 'error');
    const missing = p.items.filter(function (x) { return !String(x.theme || '').trim(); });
    if (missing.length) return App.toast('还有 ' + missing.length + ' 张图没写画面主题', 'error');
    const r = await App.call('lg.brief.save', { projectId: S.project.id, items: p.items, aplus: p.aplus, strategy: p.strategy });
    if (!r.ok) return App.toast(r.error, 'error');
    S.brief = r.plan;
    S.stage = 'images';
    await loadStage();
    App.render();
    App.toast('策划已确认，进入图片生成', 'ok');
  };

  /* STEP05 */
  L['lg.ap.plan'] = async function () {
    if (!S.boot.models.text.configured) return App.toast('未配置文本模型，无法自动规划。可逐模块手写', 'error');
    App.toast('正在规划 A+ 页面结构…');
    const r = await App.call('lg.aplus.plan', { projectId: S.project.id });
    if (!r.ok) return App.toast(r.error, 'error');
    S.aplus = r.plan; S.apSel = 0; renderStage();
    App.toast('A+ 模块已生成（' + arr(r.plan.modules).length + ' 个）', 'ok');
  };
  L['lg.ap.sync'] = async function () {
    const r = await App.call('lg.brief.syncAplus', { projectId: S.project.id });
    if (!r.ok) return App.toast(r.error, 'error');
    S.aplus = r.aplus; renderStage();
    App.toast('已从图文策划同步（引用了 ' + r.synced + ' 条 Listing 文案）', 'ok');
  };
  L['lg.ap.sel'] = function (ds) { S.apSel = Number(ds.i); collectApEdits(); App.render(); };
  L['lg.ap.tpl'] = function () { App.toast('已使用高级 A+ 默认模板', 'ok'); };

  /* 按 base64 魔数推断真实 MIME：图片模型可能返回 PNG / JPEG / WEBP，写死 jpeg 会导致图片损坏显示不出来 */
  function b64DataUrl(b64) {
    const s = String(b64 || '');
    if (!s) return '';
    if (s.indexOf('data:') === 0) return s;
    if (s.indexOf('iVBOR') === 0) return 'data:image/png;base64,' + s;       // PNG
    if (s.indexOf('/9j/') === 0) return 'data:image/jpeg;base64,' + s;       // JPEG
    if (s.indexOf('UklGR') === 0) return 'data:image/webp;base64,' + s;      // WEBP
    if (s.indexOf('R0lGOD') === 0) return 'data:image/gif;base64,' + s;      // GIF
    return 'data:image/png;base64,' + s; // 默认 png（多数文生图模型输出 png）
  }
  function aplusImgSrc(img) {
    if (!img) return '';
    if (img.url) return img.url;
    if (img.dataUrl) return img.dataUrl;
    if (img.b64) return b64DataUrl(img.b64);
    return '';
  }
  /* A+ 模块真实出图：用该模块的绘图提示词调用图片模型，成功后写回并显示 */
  L['lg.ap.image'] = async function (ds) {
    collectApEdits();
    const i = Number(ds.i);
    const m = arr(S.aplus && S.aplus.modules)[i];
    if (!m) return;
    if (!S.boot.models || !S.boot.models.image.configured) {
      return App.toast('未配置图片模型，请在连接中心接入后再出图', 'error');
    }
    const r = await App.call('lg.aplus.image', { projectId: S.project.id, index: i,
      prompt: m.prompt || m.imageBrief || '' });
    if (!r.ok) {
      if (r.code === 'IMAGE_MODEL_NOT_CONFIGURED') App.toast(r.error, 'error');
      else App.toast('出图失败：' + (r.error || '未知原因'), 'error');
      await refreshAplus(); return;
    }
    await refreshAplus();
    S.apSel = i;
    App.toast('A+ 模块图片已生成', 'ok');
  };
  L['lg.ap.imageAll'] = async function () {
    await runAplusImages('lg.aplus.imageAll', '正在为所有 A+ 模块出图');
  };
  L['lg.ap.imageRegen'] = async function () {
    if (!w.confirm('将清空现有 A+ 配图并重新生成全部，图片模型会真实消耗额度。继续？')) return;
    await runAplusImages('lg.aplus.imageRegen', '正在重新生成全部 A+ 配图');
  };
  async function runAplusImages(action, tip) {
    if (!S.boot.models || !S.boot.models.image.configured) {
      return App.toast('未配置图片模型，请在连接中心接入后再出图', 'error');
    }
    App.toast(tip + '…（每张图可能要 10-60 秒，请勿关闭页面）');
    S.aplusBusy = true; App.render();
    const r = await App.call(action, { projectId: S.project.id });
    S.aplusBusy = false;
    if (!r.ok) {
      await refreshAplus();
      return App.toast('出图失败：' + (r.error || '未知原因'), 'error');
    }
    await refreshAplus();
    App.toast('A+ 出图完成：' + r.done + '/' + r.total + ' 张' + (r.failed && r.failed.length ? '，失败 ' + r.failed.length + ' 张' : ''),
      r.done === r.total ? 'ok' : 'error');
  }
  async function refreshAplus() {
    const r = await App.call('lg.aplus.get', { projectId: S.project.id });
    if (r.ok) { S.aplus = r.plan; App.render(); }
  }

  /* 收集右栏正在编辑的模块内容（避免切模块丢改动） */
  function collectApEdits() {
    if (!S.aplus) return;
    const i = Number(S.apSel || 0);
    const m = arr(S.aplus.modules)[i];
    if (!m) return;
    const g = function (k) { const e = document.querySelector('[data-lgap="' + k + '"][data-i="' + i + '"]'); return e ? e.value : null; };
    ['title', 'body', 'imageCaption', 'assets'].forEach(function (k) {
      const v = g(k);
      if (v !== null) m[k] = v;
    });
  }

  L['lg.ap.save'] = async function () {
    collectApEdits();
    const r = await App.call('lg.aplus.save', { projectId: S.project.id, modules: arr(S.aplus.modules) });
    if (!r.ok) return App.toast(r.error, 'error');
    S.aplus = r.plan; renderStage(); App.toast('A+ 策划已保存', 'ok');
  };
  L['lg.ap.add'] = function (ds) {
    collectApEdits();
    const types = arr(S.boot.aplusModuleTypes);
    const t = types.find(function (x) { return x.key === ds.v; });
    if (!t) return;
    const mods = arr(S.aplus && S.aplus.modules).slice();
    if (mods.length >= 7) return App.toast('最多 7 个模块', 'error');
    if (t.max === 1 && mods.some(function (m) { return m.key === t.key; })) return App.toast('该模块已存在', 'error');
    mods.push({ key: t.key, label: t.label, title: t.label, body: '', imageCaption: '', assets: t.textStrategy,
      allowVisual: false, shots: t.key === 'carousel' ? [{}, {}, {}] : [] });
    S.aplus = Object.assign({}, S.aplus, { modules: mods });
    S.apSel = mods.length - 1;
    App.render();
  };
  L['lg.ap.del'] = function (ds) {
    const mods = arr(S.aplus.modules).slice();
    if (ds && ds.i !== undefined) mods.splice(Number(ds.i), 1);
    S.aplus = Object.assign({}, S.aplus, { modules: mods });
    S.apSel = Math.min(S.apSel, Math.max(0, mods.length - 1));
    App.render();
  };
  L['lg.ap.up'] = function (ds) { return moveAp(Number(ds.i), -1); };
  L['lg.ap.down'] = function (ds) { return moveAp(Number(ds.i), 1); };
  function moveAp(i, dir) {
    collectApEdits();
    const m = arr(S.aplus.modules).slice();
    const j = i + dir;
    if (j < 0 || j >= m.length) return;
    const t = m[i]; m[i] = m[j]; m[j] = t;
    S.aplus = Object.assign({}, S.aplus, { modules: m });
    S.apSel = j;
    App.render();
  }
  L['lg.ap.addshot'] = function (ds) {
    collectApEdits();
    const i = Number(ds.i);
    const m = arr(S.aplus.modules)[i];
    if (!m) return;
    m.shots = arr(m.shots).concat([{}]);
    App.render();
    App.toast('已加一张轮播图（当前 ' + m.shots.length + ' 张，至少 3 张）', 'ok');
  };
  L['lg.ap.regen'] = async function () {
    if (!S.boot.models.text.configured) return App.toast('未配置文本模型', 'error');
    App.toast('正在重新生成本模块文案…');
    const r = await App.call('lg.aplus.plan', { projectId: S.project.id });
    if (!r.ok) return App.toast(r.error, 'error');
    S.aplus = r.plan; renderStage();
    App.toast('已重新生成整套模块', 'ok');
  };

  /* STEP07 合规审核（Skill：amazon-listing-a-plus-compliance） */
  L['lg.audit.run'] = async function () {
    App.toast('正在按 Amazon 规范审核…');
    const r = await App.call('cs.auditProject', { projectId: S.project.id });
    if (!r.ok) return App.toast(r.error, 'error');
    S.audit = r.audit;
    S.compliance = r.compliance;
    S.auditAt = r.audit.at;
    S.auditFilter = 'all';
    renderStage();
    const sum = r.compliance.summary;
    App.toast(sum.red_count
      ? ('审核完成：红色 ' + sum.red_count + ' 项，已阻断发布，请按清单修正')
      : (sum.yellow_count ? ('审核完成：黄色 ' + sum.yellow_count + ' 项待确认证据') : '审核完成：当前检查未发现明显问题'),
      sum.red_count ? 'error' : 'ok');
  };
  L['lg.audit.filter'] = function (ds) { S.auditFilter = ds.v; renderStage(); };
  L['lg.audit.rules'] = async function () {
    const r = await App.call('cs.rules', {});
    if (!r.ok) return App.toast(r.error, 'error');
    App.modal({ title: '合规审核规则（' + r.rules.length + ' 条）',
      body: '<div class="notice">规则核验状态均为「待核实」：不硬编码官方条款号与链接，发布前须按目标站点 Seller Central 当前政策确认。</div>' +
        r.rules.map(function (x) {
          return '<div class="adm-rule"><b>' + esc(x.id) + ' ' + esc(x.category) + ' · ' + esc(x.desc) + '</b>' +
            '<p>等级：' + (x.severity === 'red' ? '红色（拦截）' : '黄色（补证/人工确认）') +
            '｜触发：' + esc(x.trigger) + '｜动作：' + esc(x.action) + '</p></div>';
        }).join(''),
      footer: '<button class="btn primary" data-act="modal-close">知道了</button>' });
  };
  /* STEP07 一键修正危险点 */
  L['lg.audit.autofix'] = async function () {
    if (!S.boot.models || !S.boot.models.text.configured) return App.toast('未配置文本模型，无法自动改写文案', 'error');
    if (!w.confirm('将用 AI 按红色危险点重写文案并清理违规图片提示词，然后重新审核。确认继续？')) return;
    App.toast('正在按危险点修正文案并重新审核…（可能要 1-2 分钟，请勿关闭页面）');
    const r = await App.call('lg.audit.autofix', { projectId: S.project.id });
    if (!r.ok) return App.toast(r.error || '修正失败', 'error');
    await loadStage();
    if (r.reAudit && r.reAudit.audit) { S.audit = r.reAudit.audit; }
    await loadPreview();
    renderStage();
    const red = S.compliance && S.compliance.summary ? S.compliance.summary.red_count : 0;
    App.toast(r.message + (red ? '；仍有 ' + red + ' 个红色项需人工补证' : '；已无红色危险点'),
      red ? 'error' : 'ok');
  };

  /* STEP08 完整预览 */
  async function loadPreview() {
    if (!S.project) return;
    const r = await App.call('lg.auto.result', { projectId: S.project.id });
    if (r && r.ok) { S.previewData = r; S.previewSite = r.site; }
  }
  L['lg.preview.load'] = async function () {
    App.toast('正在汇总成品…');
    await loadPreview();
    renderStage();
    App.toast('已汇总标题、五点、图片、A+ 与合规报告', 'ok');
  };
  L['lg.preview.tab'] = function (ds) { S.previewTab = ds.v; renderStage(); };
  L['lg.preview.gotoaplus'] = function () {
    if (S.previewTab === 'listing') { S.stage = 'aplus'; }
    else { S.previewTab = 'listing'; }
    App.render();
  };
  L['lg.preview.edit'] = function (ds) {
    const f = ds.f;
    if (f === 'fact') { S.stage = 'fact'; App.render(); return App.toast('已跳到产品资料，可修改事实字段', 'ok'); }
    if (f === 'title' || f === 'bullets' || f === 'description' || f === 'searchTerms') {
      S.stage = 'copy'; App.render();
      return App.toast('已跳到多站点文案，可修改' + f, 'ok');
    }
  };
  L['lg.export'] = async function (ds) {
    App.toast('正在生成成果文件…');
    const r = await App.call('lg.export', { projectId: S.project.id, kind: ds.kind });
    if (!r.ok) return App.toast(r.error, 'error');
    const f = r.files[0];
    if (w.__lgDownload) w.__lgDownload(f);
    else {
      const bin = atob(f.base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: f.mime });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = f.name.split('/').pop();
      a.click(); URL.revokeObjectURL(a.href);
    }
    App.toast('已导出 ' + f.name, 'ok');
  };

  /* 确认当前阶段 */
  L['lg.confirm'] = async function () {
    const r = await App.call('lg.stage.confirm', { id: S.project.id, stage: S.stage });
    if (!r.ok) return App.toast(r.error, 'error');
    S.project = r.project;
    S.stage = r.project.stage;
    await loadStage(); App.render();
    App.toast('阶段已确认，进入「' + stageLabel(S.stage) + '」', 'ok');
  };
  function stageLabel(key) {
    const s = arr(S.boot.stages).find(function (x) { return x.key === key; });
    return s ? s.label : key;
  }
  function progress(p) {
    const c = p.confirmed || {};
    const done = arr(S.boot.stages).filter(function (s) { return c[s.key]; }).length;
    return done / arr(S.boot.stages).length;
  }
  async function reloadProject() {
    if (!S.project) return;
    const r = await App.call('lg.project.get', { id: S.project.id });
    if (r.ok) { S.project = r.project; S.boot = Object.assign({}, S.boot, { models: r.models }); }
    /* 一键生成会改动事实/卖点/文案/策划/图片/A+，重载全部阶段数据，避免界面还是旧值 */
    await loadStage();
    /* 刚解析出事实时把缺口也带上，否则 STEP01 会误显示「尚未解析」 */
    if (S.fact && !S.gaps) {
      const g = await App.call('lg.fact.gaps', { projectId: S.project.id });
      if (g && g.ok) { S.gaps = g.gaps; S.parsed = true; }
    }
    App.render();
  }

  /* 侧栏 AI（基于当前项目真实数据回答） */
  L['lg.side'] = function (ds) { S.sideTab = ds.v; App.render(); };

  /* ============ 右侧对话式 Listing Agent ============ */
  function chatEl() { return document.getElementById('lgAgentInput'); }
  function syncDraft() { const el = chatEl(); if (el && typeof el.value === 'string') S.agentDraft = el.value; }

  async function agentSend(raw) {
    if (S.agentBusy) return;
    const text = String(raw !== undefined ? raw : (syncDraft() || S.agentDraft || '')).trim();
    if (!text) return App.toast('请先输入你的需求', 'error');
    if (!S.project) return App.toast('请先打开一个项目', 'error');
    S.chat = arr(S.chat).concat([{ role: 'user', text: text }]);
    S.agentDraft = '';
    S.agentBusy = true;
    S.sideTab = 'agent';
    App.render();
    scrollChat();

    const history = S.chat.slice(-7, -1).map(function (m) { return { role: m.role, text: m.text }; });
    const r = await App.call('lg.agent.chat', {
      projectId: S.project.id, site: S.copySite || 'US', question: text, history: history
    });

    S.agentBusy = false;
    if (!r || !r.ok) {
      S.chat = S.chat.concat([{ role: 'agent', text: '⚠ ' + ((r && r.error) || '执行失败') + '\n可以换个说法，或先把文本模型配好。' }]);
      App.render(); scrollChat();
      return;
    }

    S.chat = S.chat.concat([{ role: 'agent', text: r.reply, results: r.results || [] }]);

    /* 有改动就刷新当前阶段数据，让左侧页面立刻反映最新内容 */
    if (r.changed) {
      await loadStage();
      if (S.stage === 'preview') await loadPreview();
      if (S.stage === 'final' && !S.finalData) {
        const f = await App.call('lg.final.overview', { projectId: S.project.id });
        if (f && f.ok) S.finalData = f;
      }
    }
    /* Agent 指定了要看的页面就跳过去 */
    if (r.goto && S.boot && arr(S.boot.stages).some(function (x) { return x.key === r.goto; })) {
      S.stage = r.goto;
      if (r.goto === 'preview' && !S.previewData) await loadPreview();
    }
    App.render();
    scrollChat();
  }

  function scrollChat() {
    setTimeout(function () {
      const el = document.getElementById('lgChatLog');
      if (el) el.scrollTop = el.scrollHeight;
    }, 30);
  }

  L['lg.agent.send'] = function () { return agentSend(); };
  L['lg.agent.quick'] = function (ds) { return agentSend(ds.q); };
  L['lg.agent.clear'] = function () { S.chat = []; S.agentDraft = ''; App.render(); };
  /* Enter 发送 / Shift+Enter 换行；输入过程实时同步草稿，避免重渲染丢字 */
  function bindAgentInput() {
    const el = chatEl();
    if (!el || el._lgBound) return;
    el._lgBound = true;
    el.addEventListener('input', function () { S.agentDraft = el.value; });
    el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); agentSend(); }
    });
  }
  L['lg.guide'] = function () {
    App.modal({ title: '这套工作流怎么用',
      body: '<div class="adm-rule"><b>01 产品资料</b><p>上传或粘贴资料，系统自动整理成产品事实；缺什么会标红，直接在旁边补写。主图策划靠的就是这里的事实。</p></div>' +
        '<div class="adm-rule"><b>02 卖点 → 03 多站点文案</b><p>先定卖点，再按站点本地化出标题、五点、描述。</p></div>' +
        '<div class="adm-rule"><b>04 图文策划</b><p>7 张商品图逐张定主题/重点/文案/备注；A+ 单独规划模块，两套方案共享事实但不重复堆卖点。</p></div>' +
        '<div class="adm-rule"><b>05 商品图片 → 06 A+ 内容</b><p>按策划生成 7 张亚马逊规格图片与高级 A+ 模块，底部可批量换文字、局部修改、风格微调。</p></div>' +
        '<div class="adm-rule"><b>07 合规审核与导出</b><p>事实校验 + 文案审核 + 打包导出。</p></div>' +
        '<div class="hint">第 1 张主图按亚马逊规范必须纯白底、无文字、无道具，所以文案只会出现在副图与 A+ 里。</div>',
      footer: '<button class="btn primary" data-act="modal-close">知道了</button>' });
  };
  w.ListingGen = {
    init: function () {
      return new Promise(function (resolve) {
        Promise.all([App.call('lg.dashboard'), App.call('lg.projects')]).then(function (res) {
          const dash = res[0] && res[0].ok ? res[0] : {};
          const proj = res[1] && res[1].ok ? res[1] : {};
          S.boot = Object.assign({}, dash, {
            projects: proj.projects || [],
            stages: dash.stages || proj.stages || [],
            sites: dash.sites || proj.sites || [],
            contentKinds: dash.contentKinds || proj.contentKinds || []
          });
          resolve();
        }).catch(function () { resolve(); });
      });
    },
    state: S, openProject: openProject
  };
  w.LG = {
    state: S,
    addFiles: function (files) { return L['lg.file.add'](files); }
  };
  w.Views.listing = Views.listing;
})(window);
