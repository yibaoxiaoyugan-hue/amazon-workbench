/* 知识库：可随使用不断长大的业务知识系统
 * 布局：左目录树 / 中知识列表 / 右可收起抽屉（详情 + AI 问答）
 * 四个 Tab：全部知识 / 待确认知识 / 知识生长记录 / 沉淀设置
 * 数据全部来自 kg.* 与 kb.* 真实接口；AI 问答复用已有 kb.ask。 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  Views.actions.kbcenter = Views.actions.kbcenter || {};
  const K = Views.actions.kbcenter;
  const S = {
    tab: 'all', tree: null, folders: [], stats: null, collapsed: {},
    folderId: null, items: null, docs: null, detail: null, drawer: false,
    suggestions: null, logs: null, settings: null, modes: [], reasons: [],
    q: '', ask: null, askBusy: false, sugFilter: { status: 'pending' },
    /* AUD-003：记录"当前渲染的是哪份数据"，用于阻止渲染后重复请求 */
    loadedTab: null, loadedFolder: '', loadedQ: '', loadedSug: null
  };

  function esc(x) { return App.esc(x); }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function dt(v) { return App.dt ? App.dt(v) : (v || ''); }

  const TABS = [['all', '全部知识'], ['pending', '待确认知识'], ['growth', '知识生长记录'], ['settings', '沉淀设置']];

  /* ---------------- 骨架 ---------------- */
  Views.knowledge = function () {
    const st = S.stats || { all: 0, auto: 0, pending: 0, weekNew: 0 };
    const head = '<div class="page-head"><div><h1 class="page-title">知识库</h1>' +
      '<p class="page-desc">产品资料、运营经验、工作成果随日常使用自动沉淀；一份原始文件只存一次，多位置引用。</p></div>' +
      '<div class="home-head-actions">' +
      '<input class="input sm" id="kbQ" placeholder="全局搜索知识…" value="' + esc(S.q) + '" data-field="kbq" />' +
      '<button class="btn sm" data-act="kbc.import">导入资料</button>' +
      '<button class="btn sm" data-act="kbc.folder.new">新建文件夹</button>' +
      '<button class="btn primary sm" data-act="kbc.ask.open">知识库 AI 问答</button></div></div>';
    const kpis = '<div class="kbc-kpis">' +
      kpi('全部知识', st.all, '') + kpi('自动沉淀', st.auto, 'green') +
      kpi('待确认知识', st.pending, st.pending ? 'orange' : '') + kpi('本周新增', st.weekNew, 'purple') + '</div>';
    const tabs = '<div class="daily-tabs">' + TABS.map(function (t) {
      return '<button class="daily-tab' + (S.tab === t[0] ? ' active' : '') + '" data-act="kbc.tab" data-v="' + t[0] + '">' +
        t[1] + (t[0] === 'pending' && st.pending ? ' <i class="kbc-dot">' + st.pending + '</i>' : '') + '</button>';
    }).join('') + '</div>';
    let bodyHtml = '';
    if (S.tab === 'all') bodyHtml = tabAll();
    else if (S.tab === 'pending') bodyHtml = tabPending();
    else if (S.tab === 'growth') bodyHtml = tabGrowth();
    else bodyHtml = tabSettings();
    return head + kpis + tabs + bodyHtml + (S.drawer && S.detail ? drawer() : '') + askModal();
  };
  function kpi(label, v, tone) {
    return '<div class="kbc-kpi' + (tone ? ' tone-' + tone : '') + '"><b>' + (v === null || v === undefined ? '—' : v) + '</b><span>' + label + '</span></div>';
  }

  /* ---------------- 全部知识 ---------------- */
  function tabAll() {
    if (!S.tree) return '<div class="card"><div class="empty">正在读取知识目录…</div></div>';
    return '<div class="kbc-layout">' + treePane() + listPane() + '</div>';
  }
  function treePane() {
    function node(f, depth) {
      const kids = arr(f.children);
      const closed = S.collapsed[f.id];
      const active = S.folderId === f.id;
      return '<div class="kbc-node' + (active ? ' on' : '') + '" style="padding-left:' + (8 + depth * 14) + 'px" data-act="kbc.folder" data-id="' + esc(f.id) + '">' +
        (kids.length ? '<span class="kbc-caret" data-act="kbc.toggle" data-id="' + esc(f.id) + '">' + (closed ? '▸' : '▾') + '</span>' : '<span class="kbc-caret ph"></span>') +
        '<span class="kbc-fname">' + esc(f.name) + '</span>' +
        '<span class="kbc-fcount">' + (f.docCount || 0) + '</span></div>' +
        (!closed && kids.length ? kids.map(function (c) { return node(c, depth + 1); }).join('') : '');
    }
    return '<aside class="kbc-tree"><div class="kbc-tree-h"><b>知识目录</b>' +
      '<button class="btn xs" data-act="kbc.folder.new">＋</button></div>' +
      '<div class="kbc-node' + (!S.folderId ? ' on' : '') + '" data-act="kbc.folder" data-id=""><span class="kbc-caret ph"></span>' +
      '<span class="kbc-fname">全部</span><span class="kbc-fcount">' + (S.stats ? S.stats.all : '') + '</span></div>' +
      arr(S.tree).map(function (f) { return node(f, 0); }).join('') + '</aside>';
  }
  function listPane() {
    const cur = arr(S.folders).find(function (f) { return f.id === S.folderId; });
    const title = S.folderId ? (cur ? cur.name : '文件夹') : '全部知识';
    const items = arr(S.items);
    const docs = arr(S.docs);
    const rows = items.map(function (it) {
      return '<div class="kbc-row" data-act="kbc.open" data-id="' + esc(it.id) + '">' +
        '<div class="kbc-r-ico">' + typeIco(it.type) + '</div>' +
        '<div class="kbc-r-main"><b>' + esc(it.name) + '</b>' +
        '<span class="hint">' + esc(it.summary || '').slice(0, 90) + '</span></div>' +
        '<div class="kbc-r-meta"><span>' + esc(it.typeName || it.type) + '</span>' +
        '<span>' + esc(it.sourceAgent || (it.origin === 'upload' ? '用户上传' : 'Agent 沉淀')) + '</span></div>' +
        '<div class="kbc-r-prod">' + esc(it.asin || '—') + '</div>' +
        '<div class="kbc-r-time">' + dt(it.updatedAt || it.createdAt) + '</div>' +
        '<div class="kbc-r-st">' + statusBadge(it.status) + '</div></div>';
    }).join('');
    const docRows = docs.map(function (d) {
      return '<div class="kbc-row" data-act="kbc.opendoc" data-id="' + esc(d.id) + '">' +
        '<div class="kbc-r-ico">' + extIco(d.ext) + '</div>' +
        '<div class="kbc-r-main"><b>' + esc(d.name) + '</b><span class="hint">' +
        esc(d.kind) + ' · ' + (d.chunkCount || 0) + ' 个检索片段' + (d.note ? ' · ' + d.note : '') + '</span></div>' +
        '<div class="kbc-r-meta"><span>原始文件</span><span>' + esc(d.source === 'paste' ? '粘贴文本' : '上传') + '</span></div>' +
        '<div class="kbc-r-prod">—</div>' +
        '<div class="kbc-r-time">' + dt(d.uploadedAt) + '</div>' +
        '<div class="kbc-r-st">' + statusBadge(d.status) + '</div></div>';
    }).join('');
    const empty = !rows && !docRows;
    return '<section class="kbc-list"><div class="kbc-list-h"><b>' + esc(title) + '</b>' +
      '<span class="hint">' + (items.length + docs.length) + ' 条</span>' +
      '<div class="kbc-list-tools">' +
      '<button class="btn xs" data-act="kbc.import">＋ 导入资料</button>' +
      (S.folderId ? '<button class="btn xs" data-act="kbc.folder.rename">重命名</button>' +
        '<button class="btn xs danger" data-act="kbc.folder.del">删除目录</button>' : '') +
      '</div></div>' +
      '<div class="kbc-thead"><span></span><span>名称</span><span>类型 / 来源</span><span>关联 ASIN</span><span>更新时间</span><span>状态</span></div>' +
      '<div class="kbc-rows">' + rows + docRows +
      (empty ? '<div class="empty">' + (S.folderId ? '这个目录还没有资料。' : '知识库还没有内容。') +
        '<div class="hint">可直接「导入资料」，或在 Agent 对话里点赞 / 提供产品资料，系统会自动生成归档建议。</div></div>' : '') +
      '</div></section>';
  }
  function typeIco(t) {
    return ({ productFact: '⚙', productDoc: '📄', artifact: '▤', sop: '✓', opsExp: '✓',
      correction: '✎', personal: '✐', report: '▦', knowledge: '◇' })[t] || '◇';
  }
  function extIco(e) {
    return ({ pdf: 'PDF', xlsx: 'XLS', docx: 'DOC', csv: 'CSV', txt: 'TXT', md: 'MD',
      png: 'IMG', jpg: 'IMG', jpeg: 'IMG' })[String(e || '').toLowerCase()] || 'FILE';
  }
  function statusBadge(st) {
    const m = { confirmed: ['已确认', 'green'], pending: ['待确认', 'orange'], revoked: ['已撤销', 'gray'],
      deleted: ['已删除', 'gray'], ignored: ['已忽略', 'gray'], indexed: ['已索引', 'green'],
      'stored-unparsed': ['仅存原文件', 'orange'] };
    const x = m[st] || [st || '—', 'gray'];
    return App.badge(x[0], x[1]);
  }

  /* ---------------- 抽屉：详情 + AI 问答 ---------------- */
  function drawer() {
    const d = S.detail;
    if (d.doc) {
      return '<div class="kbc-drawer-mask" data-act="kbc.drawer.close"></div><aside class="kbc-drawer">' +
        '<div class="kbc-d-h"><b>' + esc(d.doc.name) + '</b><button class="icon-btn" data-act="kbc.drawer.close">✕</button></div>' +
        '<div class="kbc-d-b"><div class="kbc-kv"><span>类型</span><b>' + esc(d.doc.kind) + '</b></div>' +
        '<div class="kbc-kv"><span>状态</span><b>' + esc(d.doc.status) + '</b></div>' +
        '<div class="kbc-kv"><span>切分片段</span><b>' + arr(d.chunks).length + '</b></div>' +
        (d.doc.note ? '<div class="dc-warn">' + esc(d.doc.note) + '</div>' : '') +
        '<div class="kbc-chunks">' + arr(d.chunks).slice(0, 6).map(function (c) {
          return '<div class="kbc-chunk"><b>' + esc(c.heading || '片段') + '</b><p>' + esc(c.text).slice(0, 260) + '</p></div>';
        }).join('') + '</div></div></aside>';
    }
    const it = d.item;
    if (!it) return '';
    const links = arr(d.links), vers = arr(d.versions);
    return '<div class="kbc-drawer-mask" data-act="kbc.drawer.close"></div><aside class="kbc-drawer">' +
      '<div class="kbc-d-h"><b>' + esc(it.name) + '</b><button class="icon-btn" data-act="kbc.drawer.close">✕</button></div>' +
      '<div class="kbc-d-b">' +
      '<div class="kbc-kv"><span>知识类型</span><b>' + esc(it.typeName || it.type) + '</b></div>' +
      '<div class="kbc-kv"><span>来源</span><b>' + esc(it.sourceAgent || it.origin) + '</b></div>' +
      '<div class="kbc-kv"><span>关联产品 / ASIN</span><b>' + esc((it.productName || '') + ' ' + (it.asin || '')).trim() + '</b></div>' +
      '<div class="kbc-kv"><span>可见范围</span><b>' + esc(it.visibility === 'private' ? '仅自己' : it.visibility === 'team' ? '团队共享' : it.visibility) + '</b></div>' +
      '<div class="kbc-kv"><span>当前版本</span><b>v' + (it.version || 1) + '</b></div>' +
      '<div class="kbc-kv"><span>更新时间</span><b>' + dt(it.updatedAt) + '</b></div>' +
      '<div class="kbc-sub"><b>内容摘要</b><p class="kbc-sum">' + esc(it.summary || '') + '</p></div>' +
      '<div class="kbc-sub"><b>所在位置（可多位置引用）</b>' +
      (links.length ? links.map(function (l) {
        return '<div class="dc-link-row"><span>' + esc(l.path) + '</span><span class="hint">' + esc(l.via) + '</span></div>';
      }).join('') : '<div class="hint">' + esc(it.folderPath || '未归档到目录') + '</div>') + '</div>' +
      '<div class="kbc-sub"><b>历史版本（' + vers.length + '）</b>' +
      (vers.length ? vers.map(function (v) {
        return '<div class="dc-link-row"><span>v' + v.version + '</span><span class="hint">' + dt(v.createdAt) + ' · ' + esc(v.reason || '') + '</span></div>';
      }).join('') : '<div class="hint">暂无历史版本</div>') + '</div>' +
      '<div class="kbc-d-ops">' +
      '<button class="btn sm" data-act="kbc.move" data-id="' + esc(it.id) + '">移动位置</button>' +
      (it.status === 'revoked'
        ? '<button class="btn sm" data-act="kbc.restore" data-id="' + esc(it.id) + '">恢复</button>'
        : '<button class="btn sm" data-act="kbc.revoke" data-id="' + esc(it.id) + '">撤销归档</button>') +
      '<button class="btn sm danger" data-act="kbc.del" data-id="' + esc(it.id) + '">删除</button></div>' +
      '</div></aside>';
  }

  /* ---------------- 待确认知识 ---------------- */
  function tabPending() {
    const x = S.suggestions;
    if (!x) return '<div class="card"><div class="empty">正在读取待确认知识…</div></div>';
    const rows = arr(x.suggestions).filter(function (s) { return s.status === (S.sugFilter.status || 'pending'); });
    if (!rows.length) {
      return '<section class="card"><div class="empty">没有待确认的知识。<div class="hint">Agent 在对话中被点赞、或识别到新的产品资料 / 运营经验时，会在这里等你确认。</div></div></section>';
    }
    const cards = rows.map(function (s) {
      const conf = arr(s.conflict);
      const dup = s.dup || {};
      const loc = arr(s.location && s.location.kbPath).join(' / ') || '待定';
      return '<section class="card kbc-sug" data-sid="' + esc(s.id) + '">' +
        '<div class="kbc-sug-h"><div><b>' + esc(s.name) + '</b>' +
        '<div class="hint">' + esc(s.summary || '').slice(0, 160) + '</div></div>' +
        '<div class="kbc-sug-tags">' + App.badge(s.clsName, 'purple') +
        (s.sourceAgentName ? App.badge(s.sourceAgentName, 'gray') : '') +
        (conf.length ? App.badge('存在冲突', 'red') : '') +
        (dup.exact ? App.badge('重复', 'orange') : '') + '</div></div>' +
        '<div class="kbc-sug-meta">' +
        '<div class="kbc-kv"><span>建议归档位置</span><b>' + esc(loc) + '</b></div>' +
        '<div class="kbc-kv"><span>关联产品 / ASIN</span><b>' + esc((s.productName || '') + ' ' + (s.asin || '') + ' ' + (s.site || '')) + '</b></div>' +
        '<div class="kbc-kv"><span>可见范围</span><b>' + esc(s.visibility === 'private' ? '仅自己' : '团队共享') + '</b></div>' +
        '<div class="kbc-kv"><span>来源</span><b>' + esc((s.sourceAgentName || '用户') + ' · ' + (s.origin === 'like' ? '对话点赞' : s.origin === 'correction' ? '点踩纠错' : s.origin === 'upload' ? '上传文件' : '对话提取')) + '</b></div>' +
        (s.sourceSession ? '<div class="kbc-kv"><span>原始对话</span><b><a href="#" data-act="kbc.gosession" data-id="' + esc(s.sourceSession) + '">返回原对话 ›</a></b></div>' : '') +
        '</div>' +
        (conf.length ? '<div class="kbc-conflict"><b>检测到参数冲突（不会自动覆盖）</b>' + conf.map(function (c) {
          return '<div class="kbc-cf-row"><span>字段 ' + esc(c.field) + '</span><span>原：' + esc(c.oldValue) + '（' + esc(c.oldSource) + '）</span>' +
            '<span>新：' + esc(c.newValue) + '（' + esc(c.newSource) + '）</span></div>';
        }).join('') + '<div class="hint">选择「确认归档」将采用新值并保留旧值为历史版本；也可先「修改内容」再归档。</div></div>' : '') +
        (dup.exact ? '<div class="dc-warn">与已有知识「' + esc(dup.exact.name) + '」完全一致，确认时会合并，不会重复创建。</div>' : '') +
        (arr(dup.similar).length ? '<div class="hint">内容相似：' + esc(arr(dup.similar).map(function (d2) { return d2.name + '(' + Math.round(d2.similarity * 100) + '%)'; }).join('、')) + '</div>' : '') +
        '<div class="kbc-sug-ops">' +
        '<button class="btn primary sm" data-act="kbc.sug.archive" data-id="' + esc(s.id) + '">确认归档</button>' +
        '<button class="btn sm" data-act="kbc.sug.rename" data-id="' + esc(s.id) + '">修改名称</button>' +
        '<button class="btn sm" data-act="kbc.sug.move" data-id="' + esc(s.id) + '">修改位置</button>' +
        '<button class="btn sm" data-act="kbc.sug.vis" data-id="' + esc(s.id) + '">可见范围</button>' +
        '<button class="btn sm" data-act="kbc.sug.ignore" data-id="' + esc(s.id) + '">忽略</button>' +
        '</div></section>';
    }).join('');
    const filt = [['pending', '待确认'], ['archived', '已归档'], ['ignored', '已忽略'], ['merged', '已合并']].map(function (f) {
      return '<button class="dc-chip' + (S.sugFilter.status === f[0] ? ' on' : '') + '" data-act="kbc.sug.filter" data-v="' + f[0] + '">' + f[1] + '</button>';
    }).join('');
    return '<div class="dc-chips">' + filt + '</div>' +
      (S.sugFilter.status === 'pending' && rows.length > 1
        ? '<div class="kbc-bulk"><button class="btn sm" data-act="kbc.sug.batch" data-v="archive">批量确认（' + rows.length + '）</button>' +
          '<button class="btn sm" data-act="kbc.sug.batch" data-v="ignore">批量忽略</button></div>' : '') + cards;
  }

  /* ---------------- 生长记录 ---------------- */
  function tabGrowth() {
    const x = S.logs;
    if (!x) return '<div class="card"><div class="empty">正在读取生长记录…</div></div>';
    const rows = arr(x.logs);
    if (!rows.length) return '<section class="card"><div class="empty">还没有知识生长记录。<div class="hint">每次归档、移动、纠错、撤销都会在这里留痕，可追溯、可验证。</div></div></section>';
    return '<section class="card dc-card"><div class="home-sec-head"><div class="home-sec-title"><b>知识生长记录</b>' +
      '<small>共 ' + x.total + ' 条 · 可查可追溯</small></div></div>' +
      '<div class="dc-table-wrap"><table class="dc-table"><thead><tr>' +
      '<th>时间</th><th>知识</th><th>操作</th><th>来源 Agent</th><th>操作人</th><th>原位置 → 新位置</th><th>说明</th>' +
      '</tr></thead><tbody>' + rows.map(function (r) {
        return '<tr><td class="hint">' + dt(r.at) + '</td><td><b>' + esc(r.name || '—') + '</b></td>' +
          '<td>' + App.badge(opName(r.op), opTone(r.op)) + '</td>' +
          '<td class="hint">' + esc(r.agent || '—') + '</td><td class="hint">' + esc(r.user || '系统') + '</td>' +
          '<td class="hint">' + esc((r.from || '') + (r.to ? ' → ' + r.to : '')) + '</td>' +
          '<td class="hint">' + esc(r.detail || '') + '</td></tr>';
      }).join('') + '</tbody></table></div></section>';
  }
  function opName(op) {
    return ({ suggest: '生成建议', archive: '归档', merge: '合并', move: '移动', ignore: '忽略',
      revoke: '撤销', restore: '恢复', delete: '删除', 'suggest-update': '改归档位置' })[op] || op;
  }
  function opTone(op) {
    return ({ archive: 'green', merge: 'green', move: 'purple', revoke: 'gray', delete: 'red',
      ignore: 'gray', suggest: 'orange' })[op] || 'gray';
  }

  /* ---------------- 沉淀设置 ---------------- */
  function tabSettings() {
    const s = S.settings;
    if (!s) return '<div class="card"><div class="empty">正在读取沉淀设置…</div></div>';
    const SW = [
      ['likeToGrow', '点赞触发知识沉淀'], ['chatExtract', '对话知识自动提取'],
      ['attachRecognize', '附件自动识别'], ['gapDetect', '产品知识缺口检测'],
      ['opsExpDetect', '运营经验自动识别'], ['sopDetect', 'SOP 自动识别'],
      ['artifactArchive', 'Agent 工作成果归档'], ['dupDetect', '重复知识检测'],
      ['conflictDetect', '知识冲突检测'], ['correctionLearn', '用户纠错学习'],
      ['autoProductLink', '产品与 ASIN 自动关联'], ['lowRiskAuto', '低风险资料自动归档'],
      ['notify', '知识变更通知']
    ];
    return '<div class="kbc-set">' +
      '<section class="card"><div class="home-sec-head"><div class="home-sec-title"><b>归档模式</b>' +
      '<small>决定自动识别的知识何时真正落库</small></div></div><div class="kbc-modes">' +
      arr(S.modes).map(function (m) {
        return '<label class="kbc-mode' + (s.mode === m.key ? ' on' : '') + '">' +
          '<input type="radio" name="kbmode" value="' + esc(m.key) + '"' + (s.mode === m.key ? ' checked' : '') +
          ' data-field="kbcMode" /><div><b>' + esc(m.name) + '</b><span>' + esc(m.desc) + '</span></div></label>';
      }).join('') + '</div>' +
      '<div class="hint" style="margin-top:8px">无论哪种模式：产品参数冲突、覆盖已确认知识、公司级 SOP、团队共享权限变更都一定需要你确认。</div></section>' +
      '<section class="card"><div class="home-sec-head"><div class="home-sec-title"><b>生长开关</b>' +
      '<small>关掉后对应的自动识别不再触发</small></div></div><div class="kbc-switches">' +
      SW.map(function (x) {
        return '<label class="kbc-sw"><input type="checkbox"' + (s[x[0]] ? ' checked' : '') +
          ' data-field="kbcsw_' + x[0] + '" /><span>' + esc(x[1]) + '</span></label>';
      }).join('') + '</div></section>' +
      '<div class="kbc-set-ops"><button class="btn primary" data-act="kbc.settings.save">保存沉淀设置</button></div>' +
      '</div>';
  }

  /* ---------------- AI 问答弹层 ---------------- */
  function askModal() {
    if (!S.ask) return '';
    const msgs = arr(S.ask.messages);
    return '<div class="kbc-ask-mask" data-act="kbc.ask.close"></div>' +
      '<div class="kbc-ask"><div class="kbc-ask-h"><b>知识库 AI 问答</b>' +
      '<span class="hint">只基于知识库与产品库已有资料回答，缺资料会直说</span>' +
      '<button class="icon-btn" data-act="kbc.ask.close">✕</button></div>' +
      '<div class="kbc-ask-b" id="kbcAskBody">' + (msgs.length ? msgs.map(function (m, i) {
        if (m.role === 'user') return '<div class="kbc-am user">' + esc(m.text) + '</div>';
        const src = arr(m.sources).map(function (x) {
          return '<div class="kbc-asrc">· ' + esc(x.docName || x.name) + (x.snippet ? '：' + esc(x.snippet).slice(0, 120) : '') + '</div>';
        }).join('');
        return '<div class="kbc-am bot"><div>' + esc(m.text || '').replace(/\n/g, '<br>') + '</div>' + src + '</div>';
      }).join('') : '<div class="empty">问点什么，比如「FIFINE 的说明书里采样率是多少」</div>') +
      (S.askBusy ? '<div class="kbc-am bot"><span class="hint">正在检索知识库…</span></div>' : '') + '</div>' +
      '<div class="kbc-ask-i"><input class="input" id="kbcAskIn" placeholder="输入问题，回车发送" data-field="kbcAskIn" />' +
      '<button class="btn primary" data-act="kbc.ask.send">发送</button></div></div>';
  }

  /* ---------------- 加载 ---------------- */
  function loadBoot() {
    return App.call('kb.bootstrap', {}).then(function (r) {
      if (!r.ok) return;
      S.tree = r.tree; S.folders = r.folders || [];
    }).then(function () { return App.call('kg.stats', {}); }).then(function (r) {
      if (r && r.ok) S.stats = r;
    }).catch(function () {});
  }
  function loadFolder() {
    const jobs = [App.call('kg.items', { folderId: S.folderId || undefined, q: S.q || undefined })];
    jobs.push(App.call('kb.docs', { folderId: S.folderId || undefined }));
    return Promise.all(jobs).then(function (rs) {
      if (rs[0] && rs[0].ok) S.items = rs[0].items;
      if (rs[1] && rs[1].ok) S.docs = rs[1].docs;
      App.renderIf('knowledge');
    });
  }
  function loadTab(t) {
    if (t === 'pending') return App.call('kg.suggestions', { status: S.sugFilter.status }).then(function (r) { if (r.ok) S.suggestions = r; App.renderIf('knowledge'); });
    if (t === 'growth') return App.call('kg.logs', {}).then(function (r) { if (r.ok) S.logs = r; App.renderIf('knowledge'); });
    if (t === 'settings') {
      return App.call('kg.settings', {}).then(function (r) {
        if (r.ok) { S.settings = r.settings; S.modes = r.modes; S.reasons = r.reasons; }
        App.renderIf('knowledge');
      });
    }
    return loadFolder();
  }

  /* AUD-003：渲染完的数据标记。
     渲染后 bind 会再次调用本模块，这里据此判断"数据已是当前状态，不需要再请求"。 */
  function markLoaded(tab) {
    S.loadedTab = tab;
    S.loadedFolder = S.folderId || '';
    S.loadedQ = S.q || '';
    S.loadedSug = S.sugFilter && S.sugFilter.status;
  }
  function isCurrent(tab) {
    if (S.loadedTab !== tab) return false;
    if (tab === 'pending') return (S.loadedSug === (S.sugFilter && S.sugFilter.status));
    if (tab === 'settings' || tab === 'growth') return true;
    return (S.loadedFolder === (S.folderId || '')) && (S.loadedQ === (S.q || ''));
  }

  /* AUD-003：bind 在每次 render 后都会跑。以前无条件 loadTab()，
     请求回来又 renderIf() → 再次 bind → 再次请求，页面静止也会无限循环。
     现在：数据已是当前状态就直接返回，不重复请求；并发去重；离开页面作废回调。 */
  Views.bind.knowledge = function () {
    const G = w.LoadGuard;
    if (!G) return;   /* 兜底：没有守卫时宁可不加载，也不制造死循环 */

    /* 数据已经是当前 tab / 当前筛选的状态 → 不再请求（这是止血的核心） */
    if (S.tree && isCurrent(S.tab)) return;

    const valid = G.token('knowledge');
    const run = function () {
      return loadBoot().then(function () {
        if (!valid()) return null;           /* 已离开页面，丢掉结果 */
        return loadTab(S.tab).then(function () {
          if (!valid()) return null;
          markLoaded(S.tab);
          if (S.tab === 'pending') S.loadedSug = S.sugFilter && S.sugFilter.status;
        });
      });
    };
    return G.dedupe('knowledge:' + S.tab, run, false);
  };

  /* ---------------- 交互 ---------------- */
  /* AUD-003：状态变化后只改状态并重绘，由 bind 统一按需加载（避免动作与 bind 各发一次请求） */
  K['kbc.tab'] = function (ds) { S.tab = ds.v; S.drawer = false; S.loadedTab = null; App.render(); };
  K['kbc.toggle'] = function (ds, el) { if (el && el.stopPropagation) el.stopPropagation(); S.collapsed[ds.id] = !S.collapsed[ds.id]; App.renderIf('knowledge'); };
  K['kbc.folder'] = function (ds) { S.folderId = ds.id || null; S.drawer = false; S.loadedTab = null; App.renderIf('knowledge'); };
  K['kbc.open'] = function (ds) {
    App.call('kg.item.get', { id: ds.id }).then(function (r) {
      if (!r.ok) return App.toast(r.error || '读取失败', 'error');
      S.detail = r; S.drawer = true; App.renderIf('knowledge');
    });
  };
  K['kbc.opendoc'] = function (ds) {
    App.call('kb.doc.get', { id: ds.id }).then(function (r) {
      if (!r.ok) return App.toast(r.error || '读取失败', 'error');
      S.detail = r; S.drawer = true; App.renderIf('knowledge');
    });
  };
  K['kbc.drawer.close'] = function () { S.drawer = false; S.detail = null; App.renderIf('knowledge'); };

  /* 文件夹 */
  K['kbc.folder.new'] = function () {
    App.modal({ title: '新建文件夹',
      body: '<div class="form-row"><label>文件夹名称</label><input class="input" data-field="nbfName" placeholder="如：日本站新品推广" /></div>' +
        '<div class="form-row"><label>上级目录（可选）</label><select class="input" data-field="nbfParent">' +
        '<option value="">顶层</option>' + arr(S.folders).map(function (f) {
          return '<option value="' + esc(f.id) + '"' + (S.folderId === f.id ? ' selected' : '') + '>' + esc(f.name) + '</option>';
        }).join('') + '</select></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="kbc.folder.create">创建</button>' });
  };
  K['kbc.folder.create'] = async function () {
    const g = function (n) { const e = document.querySelector('[data-field="' + n + '"]'); return e ? e.value.trim() : ''; };
    const name = g('nbfName'); if (!name) return App.toast('请填写名称', 'error');
    const r = await App.call('kb.folder.create', { name: name, parentId: g('nbfParent') || null });
    if (!r.ok) return App.toast(r.error || '创建失败', 'error');
    App.modalClose(); await loadBoot(); App.toast('已创建', 'ok'); loadTab(S.tab);
  };
  K['kbc.folder.rename'] = function () {
    const f = arr(S.folders).find(function (x) { return x.id === S.folderId; });
    if (!f) return;
    App.modal({ title: '重命名文件夹',
      body: '<div class="form-row"><label>名称</label><input class="input" data-field="nbfName" value="' + esc(f.name) + '" /></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="kbc.folder.rename.save">保存</button>' });
  };
  K['kbc.folder.rename.save'] = async function () {
    const e = document.querySelector('[data-field="nbfName"]');
    const r = await App.call('kb.folder.rename', { id: S.folderId, name: e ? e.value.trim() : '' });
    if (!r.ok) return App.toast(r.error || '失败', 'error');
    App.modalClose(); await loadBoot(); App.toast('已重命名', 'ok'); loadTab(S.tab);
  };
  K['kbc.folder.del'] = async function () {
    if (!w.confirm('删除该目录及其下的文件？此操作不可恢复。')) return;
    const r = await App.call('kb.folder.delete', { id: S.folderId });
    if (!r.ok) return App.toast(r.error || '失败', 'error');
    S.folderId = null; await loadBoot(); App.toast('目录已删除', 'ok'); loadTab('all');
  };

  /* 导入资料 */
  K['kbc.import'] = function () {
    if (!S.folderId) return App.toast('请先在左侧选择一个目录', 'error');
    App.modal({ title: '导入资料',
      body: '<div class="form-row"><label>文件名称</label><input class="input" data-field="kbiName" placeholder="如：FIFINE K669 说明书" /></div>' +
        '<div class="form-row"><label>粘贴正文（可选）</label><textarea class="input" data-field="kbiText" rows="7" placeholder="把说明书 / SOP 正文粘贴到这里，系统会切分成可检索片段"></textarea></div>' +
        '<div class="form-row"><label>或上传文件（TXT/MD/CSV/XLSX/DOCX/PDF，≤8MB）</label><input type="file" data-field="kbiFile" /></div>' +
        '<div class="hint">重复文件会被识别（同内容不重复创建）；PDF/图片仅存原文件，不猜测正文。</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="kbc.import.run">导入</button>' });
  };
  K['kbc.import.run'] = function () {
    const nameEl = document.querySelector('[data-field="kbiName"]');
    const textEl = document.querySelector('[data-field="kbiText"]');
    const fileEl = document.querySelector('[data-field="kbiFile"]');
    const name = nameEl ? nameEl.value.trim() : '';
    const text = textEl ? textEl.value : '';
    const file = fileEl && fileEl.files && fileEl.files[0];
    const done = function (payload) {
      App.call('kb.import', payload).then(function (r) {
        if (!r.ok) return App.toast(r.error || '导入失败', 'error');
        App.modalClose(); App.toast('已导入：' + (r.doc.note || r.doc.chunkCount + ' 个片段'), 'ok');
        loadBoot().then(function () { loadTab(S.tab); });
      });
    };
    if (file) {
      const fr = new FileReader();
      fr.onload = function () { done({ folderId: S.folderId, name: name || file.name, data: fr.result }); };
      fr.readAsDataURL(file);
      return;
    }
    if (!text.trim()) return App.toast('请粘贴正文或选择文件', 'error');
    done({ folderId: S.folderId, name: name || '手动录入', text: text });
  };

  /* 待确认：归档 / 改名 / 改位置 / 可见范围 / 忽略 */
  K['kbc.sug.filter'] = function (ds) { S.sugFilter.status = ds.v; App.render(); loadTab('pending'); };
  K['kbc.sug.archive'] = async function (ds) {
    const r = await App.call('kg.suggestion.archive', { suggestionId: ds.id, user: App.actor && App.actor() });
    if (!r.ok) return App.toast(r.error || '归档失败', 'error');
    App.toast(r.message || '已归档', 'ok');
    await loadBoot(); loadTab('pending');
  };
  K['kbc.sug.ignore'] = async function (ds) {
    const r = await App.call('kg.suggestion.ignore', { id: ds.id, user: App.actor && App.actor() });
    if (!r.ok) return App.toast(r.error || '失败', 'error');
    App.toast('已忽略', 'ok'); loadTab('pending');
  };
  K['kbc.sug.batch'] = async function (ds) {
    const rows = arr(S.suggestions && S.suggestions.suggestions).filter(function (s) { return s.status === 'pending'; });
    const ids = rows.map(function (s) { return s.id; });
    if (!ids.length) return;
    const r = await App.call('kg.suggestion.batch', { ids: ids, action: ds.v, user: App.actor && App.actor() });
    if (!r.ok) return App.toast(r.error || '失败', 'error');
    App.toast('完成 ' + r.done + ' 条' + (r.failed ? '，失败 ' + r.failed : ''), r.failed ? 'error' : 'ok');
    await loadBoot(); loadTab('pending');
  };
  function findSug(id) { return arr(S.suggestions && S.suggestions.suggestions).find(function (s) { return s.id === id; }); }
  K['kbc.sug.rename'] = function (ds) {
    const s = findSug(ds.id); if (!s) return;
    App.modal({ title: '修改知识名称',
      body: '<div class="form-row"><label>名称</label><input class="input" data-field="ksgName" value="' + esc(s.name) + '" /></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="kbc.sug.rename.save" data-id="' + esc(ds.id) + '">保存并归档</button>' });
  };
  K['kbc.sug.rename.save'] = async function (ds) {
    const e = document.querySelector('[data-field="ksgName"]');
    const r = await App.call('kg.suggestion.archive', { suggestionId: ds.id, name: e ? e.value.trim() : '', user: App.actor && App.actor() });
    if (!r.ok) return App.toast(r.error || '失败', 'error');
    App.modalClose(); App.toast(r.message || '已归档', 'ok'); await loadBoot(); loadTab('pending');
  };
  K['kbc.sug.move'] = function (ds) {
    const s = findSug(ds.id); if (!s) return;
    const cur = arr(s.location && s.location.kbPath).join(' / ');
    App.modal({ title: '修改归档位置',
      body: '<div class="form-row"><label>目标位置（用 / 分隔层级）</label>' +
        '<input class="input" data-field="ksgPath" value="' + esc(cur) + '" placeholder="如：运营知识库 / 关键词运营" /></div>' +
        '<div class="form-row"><label>也可以直接用一句话告诉我</label>' +
        '<input class="input" data-field="ksgInstr" placeholder="如：不要放到产品知识库，帮我放到运营知识库的优秀 Listing 案例" /></div>' +
        '<div class="hint">同一份文件多位置展示时只保存一份，不会复制。</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn" data-act="kbc.sug.move.instr" data-id="' + esc(ds.id) + '">按一句话调整</button>' +
        '<button class="btn primary" data-act="kbc.sug.move.save" data-id="' + esc(ds.id) + '">保存并归档</button>' });
  };
  K['kbc.sug.move.save'] = async function (ds) {
    const e = document.querySelector('[data-field="ksgPath"]');
    const path = (e ? e.value : '').split('/').map(function (x) { return x.trim(); }).filter(Boolean);
    const r = await App.call('kg.suggestion.archive', { suggestionId: ds.id, kbPath: path, user: App.actor && App.actor() });
    if (!r.ok) return App.toast(r.error || '失败', 'error');
    App.modalClose(); App.toast(r.message || '已归档', 'ok'); await loadBoot(); loadTab('pending');
  };
  K['kbc.sug.move.instr'] = async function (ds) {
    const e = document.querySelector('[data-field="ksgInstr"]');
    const r = await App.call('kg.suggestion.reinterpret', { suggestionId: ds.id, instruction: e ? e.value : '' });
    if (!r.ok) return App.toast(r.error || '没听懂', 'error');
    App.toast(r.message, 'ok');
    const p = document.querySelector('[data-field="ksgPath"]');
    if (p) p.value = arr(r.kbPath).join(' / ');
  };
  K['kbc.sug.vis'] = function (ds) {
    const s = findSug(ds.id); if (!s) return;
    App.modal({ title: '可见范围',
      body: '<div class="form-row"><label>谁可以看这份知识</label><select class="input" data-field="ksgVis">' +
        '<option value="team"' + (s.visibility !== 'private' ? ' selected' : '') + '>团队共享</option>' +
        '<option value="private"' + (s.visibility === 'private' ? ' selected' : '') + '>仅自己</option></select></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="kbc.sug.vis.save" data-id="' + esc(ds.id) + '">保存并归档</button>' });
  };
  K['kbc.sug.vis.save'] = async function (ds) {
    const e = document.querySelector('[data-field="ksgVis"]');
    const r = await App.call('kg.suggestion.archive', { suggestionId: ds.id, visibility: e ? e.value : 'team', user: App.actor && App.actor() });
    if (!r.ok) return App.toast(r.error || '失败', 'error');
    App.modalClose(); App.toast(r.message || '已归档', 'ok'); await loadBoot(); loadTab('pending');
  };
  K['kbc.gosession'] = function (ds, el) {
    if (el && el.preventDefault) el.preventDefault();
    App.navigateView('ai-assistant');
    App.toast('已打开 AI 总司令，可在左侧「对话历史」里找到该会话', 'ok');
  };

  /* 知识记录：移动 / 撤销 / 恢复 / 删除 */
  K['kbc.move'] = function (ds) {
    App.modal({ title: '移动知识',
      body: '<div class="form-row"><label>目标位置（用 / 分隔层级）</label>' +
        '<input class="input" data-field="kmvPath" placeholder="如：工作成果库 / 竞品分析报告" /></div>' +
        '<div class="hint">移动会同步更新目录关系与检索索引，不会产生两份文件。</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="kbc.move.save" data-id="' + esc(ds.id) + '">移动</button>' });
  };
  K['kbc.move.save'] = async function (ds) {
    const e = document.querySelector('[data-field="kmvPath"]');
    const path = (e ? e.value : '').split('/').map(function (x) { return x.trim(); }).filter(Boolean);
    if (!path.length) return App.toast('请填写目标位置', 'error');
    const r = await App.call('kg.item.move', { id: ds.id, kbPath: path, user: App.actor && App.actor() });
    if (!r.ok) return App.toast(r.error || '失败', 'error');
    App.modalClose(); S.drawer = false; App.toast(r.message, 'ok');
    await loadBoot(); loadTab('all');
  };
  K['kbc.revoke'] = async function (ds) {
    if (!w.confirm('撤销后该知识不再参与 Agent 检索（历史版本仍可恢复）。继续？')) return;
    const r = await App.call('kg.item.revoke', { id: ds.id, user: App.actor && App.actor() });
    if (!r.ok) return App.toast(r.error || '失败', 'error');
    S.drawer = false; App.toast('已撤销归档', 'ok'); loadTab('all');
  };
  K['kbc.restore'] = async function (ds) {
    const r = await App.call('kg.item.restore', { id: ds.id, user: App.actor && App.actor() });
    if (!r.ok) return App.toast(r.error || '失败', 'error');
    S.drawer = false; App.toast('已恢复并重建索引', 'ok'); loadTab('all');
  };
  K['kbc.del'] = async function (ds) {
    if (!w.confirm('删除该知识？版本记录会保留。')) return;
    const r = await App.call('kg.item.delete', { id: ds.id, user: App.actor && App.actor() });
    if (!r.ok) return App.toast(r.error || '失败', 'error');
    S.drawer = false; App.toast('已删除', 'ok'); await loadBoot(); loadTab('all');
  };

  /* 设置 */
  K['kbc.settings.save'] = async function () {
    const payload = {};
    const mode = document.querySelector('[data-field="kbcMode"]:checked');
    if (mode) payload.mode = mode.value;
    ['likeToGrow', 'chatExtract', 'attachRecognize', 'gapDetect', 'opsExpDetect', 'sopDetect',
      'artifactArchive', 'dupDetect', 'conflictDetect', 'correctionLearn', 'autoProductLink',
      'lowRiskAuto', 'notify'].forEach(function (k) {
      const e = document.querySelector('[data-field="kbcsw_' + k + '"]');
      if (e) payload[k] = e.checked;
    });
    const r = await App.call('kg.settings.save', payload);
    if (!r.ok) return App.toast(r.error || '保存失败', 'error');
    S.settings = r.settings;
    App.toast('沉淀设置已保存', 'ok'); App.renderIf('knowledge');
  };

  /* AI 问答 */
  K['kbc.ask.open'] = function () {
    if (!S.ask) S.ask = { messages: [] };
    App.renderIf('knowledge');
  };
  K['kbc.ask.close'] = function () { S.ask = null; App.renderIf('knowledge'); };
  K['kbc.ask.send'] = function () {
    const e = document.getElementById('kbcAskIn');
    const q = e ? e.value.trim() : '';
    if (!q) return;
    S.ask.messages.push({ role: 'user', text: q });
    S.askBusy = true; App.renderIf('knowledge');
    App.call('kb.ask', { query: q, folderId: S.folderId || undefined }).then(function (r) {
      S.askBusy = false;
      S.ask.messages.push({ role: 'assistant', text: (r && (r.answer || r.text)) || '没有检索到相关内容。',
        sources: (r && (r.sources || r.hits)) || [] });
      App.renderIf('knowledge');
    }).catch(function (err) {
      S.askBusy = false;
      S.ask.messages.push({ role: 'assistant', text: '问答失败：' + err.message, sources: [] });
      App.renderIf('knowledge');
    });
  };

  Views.changes.kbq = function (el) {
    S.q = el.value.trim();
    clearTimeout(S._t);
    S._t = setTimeout(function () { if (S.tab === 'all') loadFolder(); else App.renderIf('knowledge'); }, 300);
  };

  w.KbCenter = { state: S, load: loadTab };
})(window);
