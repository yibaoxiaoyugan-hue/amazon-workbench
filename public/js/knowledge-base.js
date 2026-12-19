/* 商品与知识库管理：文件夹树 / 真实导入切分 / 知识库 AI 助手 */
(function (w) {
  'use strict';
  const App = w.App;
  const Views = w.Views;
  const esc = function (v) { return App.esc(v); };
  const S = { boot: null, folderId: null, docs: [], tab: 'kb', sessionId: null, chat: [], collapsed: {}, busy: false };

  function flatFolders() { return (S.boot && S.boot.folders) || []; }
  function folderName(id) { const f = flatFolders().find(function (x) { return x.id === id; }); return f ? f.name : '未归类'; }
  function currentFolder() { return flatFolders().find(function (f) { return f.id === S.folderId; }) || null; }

  function init() {
    return App.call('kb.bootstrap', {}).then(function (r) {
      if (!r.ok) return;
      S.boot = r;
      const preferred = (r.tree || []).find(function (f) { return f.name === '通用知识库'; }) || (r.tree || [])[0];
      if (!S.folderId && preferred) S.folderId = preferred.id;
      const sess = (r.chatSessions || []).find(function (c) { return c.folderId === S.folderId; });
      if (sess && !S.sessionId) { S.sessionId = sess.id; return loadChat(sess.id); }
    }).then(function () { return loadDocs(S.folderId); });
  }

  function loadDocs(id) {
    if (!id) { S.docs = []; return Promise.resolve(); }
    return App.call('kb.docs', { folderId: id }).then(function (r) { if (r.ok) S.docs = r.docs || []; });
  }
  function loadChat(id) {
    if (!id) { S.chat = []; return Promise.resolve(); }
    return App.call('kb.chat.get', { id: id }).then(function (r) { if (r.ok) S.chat = r.session.messages || []; });
  }

  function folderNode(f, depth) {
    const active = S.folderId === f.id;
    const collapsed = !!S.collapsed[f.id];
    return '<div class="kb-folder-line" style="padding-left:' + (7 + depth * 15) + 'px">' +
      (f.children && f.children.length ?
        '<button class="kb-folder-caret" data-act="kb.folder.toggle" data-id="' + esc(f.id) + '">' + (collapsed ? '▸' : '▾') + '</button>' :
        '<span class="kb-folder-caret muted">·</span>') +
      '<div class="kb-folder-name' + (active ? ' active' : '') + '" data-act="kb.folder.select" data-id="' + esc(f.id) + '" title="' + esc(f.description || f.name) + '">' +
      '<span class="kb-folder-ico">' + (f.kind === 'product' ? '📦' : f.kind === 'group' ? '📁' : '🗂') + '</span>' +
      '<span class="kb-folder-t">' + esc(f.name) + '</span>' +
      '<span class="kb-folder-num">' + (f.docCount || 0) + '</span></div></div>' +
      (!collapsed && f.children && f.children.length ? f.children.map(function (c) { return folderNode(c, depth + 1); }).join('') : '');
  }

  function productTab() {
    const rows = (App.state && App.state.products) || [];
    if (!rows.length) return '<div class="empty" style="padding:40px">商品库中暂无真实商品。请先在「Listing 巡检」添加并采集 ASIN，文件夹会自动同步。</div>';
    return '<div class="notice">商品资料来自工作台真实商品库；下方仅展示已录入的 ASIN。对应的知识库文件夹在「知识库」页签中按分组与 ASIN 自动建立。</div>' +
      '<table class="table"><thead><tr><th>ASIN / 站点</th><th>分组</th><th>标题快照</th><th>当前价</th><th>BSR</th><th>最近采集</th><th>操作</th></tr></thead><tbody>' +
      rows.map(function (p) {
        return '<tr><td><b>' + esc(p.asin) + '</b> ' + App.badge(p.site, 'blue') + '</td>' +
          '<td>' + esc(p.group || '—') + '</td><td class="kb-trunc">' + esc(p.titleSnapshot || '—') + '</td>' +
          '<td>' + esc(p.lastPrice || '—') + '</td><td>' + esc(p.lastBsr && p.lastBsr.rank || '—') + '</td>' +
          '<td>' + App.date(p.lastSuccessAt) + '</td>' +
          '<td><button class="btn sm" data-act="product.detail" data-asin="' + esc(p.asin) + '" data-site="' + esc(p.site) + '" data-id="' + esc(p.id) + '">详情</button></td></tr>';
      }).join('') + '</tbody></table>';
  }

  function docRows() {
    if (!S.docs.length) return '<div class="empty" style="padding:34px"><div class="empty-title">该文件夹还没有资料</div>' +
      '<div class="hint">点击顶部「导入文件」上传真实文件，或「粘贴文本」补录 PDF / 图片中的内容。系统只索引能真实解析的内容。</div></div>';
    return '<table class="table"><thead><tr><th>资料名称</th><th>类型</th><th>大小</th><th>切分片段</th><th>状态</th><th>入库时间</th><th>操作</th></tr></thead><tbody>' +
      S.docs.map(function (d) {
        const st = d.status === 'indexed' ? App.badge('已索引', 'green') : App.badge('仅存文件', 'orange');
        return '<tr><td><b>' + esc(d.name) + '</b>' + (d.note ? '<div class="hint kb-note">' + esc(d.note).slice(0, 90) + '</div>' : '') + '</td>' +
          '<td>' + esc(d.ext || (d.source === 'paste' ? '文本' : '文件')) + '</td>' +
          '<td>' + (d.size || 0).toLocaleString() + ' B</td><td>' + (d.chunkCount || 0) + (d.truncated ? '+' : '') + '</td>' +
          '<td>' + st + '</td><td>' + App.date(d.uploadedAt) + '</td>' +
          '<td class="kb-doc-ops"><button class="btn sm" data-act="kb.doc.preview" data-id="' + esc(d.id) + '">片段</button>' +
          '<button class="btn sm" data-act="kb.doc.move" data-id="' + esc(d.id) + '">移动</button>' +
          '<button class="btn sm danger" data-act="kb.doc.remove" data-id="' + esc(d.id) + '">删除</button></td></tr>';
      }).join('') + '</tbody></table>';
  }

  function chatHtml() {
    const head = '<div class="kb-chat-head"><div><b>知识库 AI 助手</b><div class="hint">只依据当前文件夹的真实资料回答</div></div>' +
      '<button class="btn sm" data-act="kb.chat.new">新建会话</button></div>';
    const body = '<div class="kb-chat-body" id="kbChatBody">' + (S.chat.length ? S.chat.map(function (m) {
      if (m.role === 'user') return '<div class="kb-msg user"><div class="kb-bubble">' + esc(m.text) + '</div></div>';
      const mode = m.mode === 'ai' ? App.badge('AI 归纳', 'green') : m.mode === 'no-hit' ? App.badge('无命中', 'orange') : App.badge('原文片段', 'blue');
      const src = (m.sources || []).map(function (x, i) {
        return '<button class="kb-src" data-act="kb.source" data-doc="' + esc(x.docId) + '" data-chunk="' + esc(x.chunkId) + '">[' + (i + 1) + '] ' + esc(x.docName) + ' #' + (x.index + 1) + '</button>';
      }).join('');
      return '<div class="kb-msg"><div class="kb-avatar">✦</div><div class="kb-bubble"><div class="kb-mode">' + mode + '</div>' +
        '<div class="kb-answer">' + esc(m.text).replace(/\n/g, '<br>') + '</div>' +
        (src ? '<div class="kb-src-wrap">' + src + '</div>' : '') + '</div></div>';
    }).join('') : '<div class="kb-chat-welcome"><div class="kb-chat-logo">✦</div><b>问一问你的知识库</b>' +
      '<div class="hint">例如：日本站退货政策是什么？这个产品的卖点有哪些？<br>回答只引用已导入的真实资料，不会凭空编造。</div></div>') + '</div>';
    const input = '<div class="kb-chat-input"><textarea class="input" id="kbChatInput" rows="2" placeholder="基于当前文件夹提问…" ' + (S.busy ? 'disabled' : '') + '></textarea>' +
      '<button class="btn primary" data-act="kb.chat.send" ' + (S.busy ? 'disabled' : '') + '>' + (S.busy ? '检索中…' : '发送') + '</button></div>' +
      '<div class="kb-chat-foot">' + (S.boot && S.boot.deepseek ? '已配置 DeepSeek，命中资料后可归纳作答' : '未配置大模型：返回原文命中片段，不生成结论（可在「模型配置」填写 DeepSeek Key）') + '</div>';
    return head + body + input;
  }

  function view() {
    const st = (S.boot && S.boot.stats) || {};
    return '<div class="page-head"><div><h1 class="page-title">商品与知识库管理</h1>' +
      '<p class="page-desc">按商品分组与 ASIN 建立文件夹，导入真实资料并切分为可问答的知识库。</p></div>' +
      '<div class="kb-head-actions">' +
      '<button class="btn" data-act="kb.folder.sync">同步商品文件夹</button>' +
      '<button class="btn" data-act="kb.folder.create">新建文件夹</button>' +
      '<button class="btn" data-act="kb.paste">粘贴文本</button>' +
      '<button class="btn primary" data-act="kb.import">导入文件</button></div></div>' +
      '<div class="kb-tabs"><button class="kb-tab' + (S.tab === 'kb' ? ' active' : '') + '" data-act="kb.tab" data-tab="kb">知识库（' + (st.docs || 0) + ' 份资料 / ' + (st.chunks || 0) + ' 片段）</button>' +
      '<button class="kb-tab' + (S.tab === 'products' ? ' active' : '') + '" data-act="kb.tab" data-tab="products">商品库（' + (((App.state && App.state.products) || []).length) + '）</button></div>' +
      (S.tab === 'products' ? '<div class="card">' + productTab() + '</div>' :
        '<div class="kb-grid">' +
        '<aside class="kb-left"><div class="kb-left-title">知识库文件夹 <span>' + (st.folders || 0) + '</span></div>' +
        '<div class="kb-tree">' + ((S.boot && S.boot.tree) || []).map(function (f) { return folderNode(f, 0); }).join('') + '</div>' +
        '<div class="kb-left-foot">文件均真实落盘；未解析格式只记录元信息。</div></aside>' +
        '<section class="kb-main"><div class="kb-main-head"><div><b>' + esc(currentFolder() ? currentFolder().name : '请选择文件夹') + '</b>' +
        '<div class="hint">' + esc(currentFolder() && currentFolder().description || '选择左侧文件夹查看与导入资料') + '</div></div>' +
        '<span class="kb-chip">已索引 ' + (st.indexed || 0) + ' · 仅存文件 ' + (st.stored || 0) + '</span></div>' +
        '<div class="kb-doc-wrap">' + docRows() + '</div></section>' +
        '<aside class="kb-chat">' + chatHtml() + '</aside></div>');
  }

  function bind() {
    const box = document.getElementById('kbChatBody');
    if (box) box.scrollTop = box.scrollHeight;
  }

  /* ---------- 动作 ---------- */
  const A = {};
  A['kb.tab'] = function (ds) { S.tab = ds.tab; App.render(); };
  A['kb.folder.select'] = function (ds) {
    S.folderId = ds.id; S.sessionId = null; S.chat = [];
    loadDocs(ds.id).then(function () {
      return App.call('kb.chat.list', { folderId: ds.id });
    }).then(function (r) {
      const sess = (r.sessions || [])[0];
      if (sess) { S.sessionId = sess.id; return loadChat(sess.id); }
    }).then(function () { App.render(); });
  };
  A['kb.folder.toggle'] = function (ds) { S.collapsed[ds.id] = !S.collapsed[ds.id]; App.render(); };
  A['kb.folder.sync'] = function () {
    App.toast('正在从真实商品库同步文件夹…');
    App.call('kb.folder.ensure', {}).then(function (r) {
      if (r.ok) App.toast('已同步：' + r.folders.length + ' 个顶层文件夹', 'ok');
      return init();
    }).then(function () { App.render(); });
  };
  A['kb.folder.create'] = function () {
    App.modal({ title: '新建知识库文件夹', body:
      '<div class="form-row"><label>文件夹名称</label><input class="input" data-field="kbFolderName" placeholder="例：美国站政策资料" /></div>' +
      '<div class="form-row"><label>上级文件夹（留空为顶层）</label><select class="input" data-field="kbFolderParent"><option value="">顶层</option>' +
      flatFolders().map(function (f) { return '<option value="' + esc(f.id) + '">' + esc(f.name) + '</option>'; }).join('') + '</select></div>' +
      '<div class="form-row"><label>说明</label><input class="input" data-field="kbFolderDesc" placeholder="选填" /></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="kb.folder.create.save">创建</button>' });
  };
  A['kb.folder.create.save'] = function () {
    const g = function (n) { const e = document.querySelector('[data-field="' + n + '"]'); return e ? e.value.trim() : ''; };
    const name = g('kbFolderName');
    if (!name) return App.toast('请填写文件夹名称', 'error');
    App.call('kb.folder.create', { name: name, parentId: g('kbFolderParent') || null, description: g('kbFolderDesc') }).then(function (r) {
      if (!r.ok) return App.toast(r.error, 'error');
      App.closeModal(); S.folderId = r.folder.id;
      return init().then(function () { App.render(); App.toast('文件夹已创建', 'ok'); });
    });
  };
  A['kb.import'] = function () {
    App.modal({ title: '导入文件到知识库', body:
      '<div class="notice">目标文件夹：<b>' + esc(currentFolder() ? currentFolder().name : '未选择') + '</b>。' +
      '支持 TXT / MD / CSV / TSV / JSON / XLSX / DOCX 真实解析并切分；PDF 与图片只保存文件，不猜测内容，可随后「粘贴文本」补录。</div>' +
      '<div class="form-row"><label>选择文件（单个 ≤ 8MB）</label><input type="file" id="kbFileInput" class="input" /></div>' +
      '<div class="hint">导入后会显示真实解析结果：片段数、解析状态与提示；不会生成虚拟内容。</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="kb.import.save">导入并切分</button>' });
  };
  A['kb.import.save'] = function () {
    const inp = document.getElementById('kbFileInput');
    const file = inp && inp.files && inp.files[0];
    if (!file) return App.toast('请先选择文件', 'error');
    if (file.size > 8 * 1024 * 1024) return App.toast('文件超过 8MB', 'error');
    if (!w.FileReader) return App.toast('当前浏览器不支持文件读取', 'error');
    const rd = new FileReader();
    rd.onload = function () {
      App.toast('正在真实解析并切分文件…');
      App.call('kb.import', { folderId: S.folderId, name: file.name, data: String(rd.result) }).then(function (r) {
        if (!r.ok) return App.toast(r.error, 'error');
        App.closeModal();
        return init().then(function () {
          App.render();
          App.toast('已导入：' + r.doc.chunkCount + ' 个真实片段' + (r.doc.note ? '（' + r.doc.note.slice(0, 40) + '）' : ''), 'ok');
        });
      });
    };
    rd.onerror = function () { App.toast('文件读取失败', 'error'); };
    rd.readAsDataURL(file);
  };
  A['kb.paste'] = function () {
    App.modal({ title: '粘贴文本补录知识', cls: 'wide', body:
      '<div class="notice">目标文件夹：<b>' + esc(currentFolder() ? currentFolder().name : '未选择') + '</b>。适合补录 PDF、图片、网页等无法直接解析的内容，必须是你自己提供的真实文本。</div>' +
      '<div class="form-row"><label>资料名称</label><input class="input" data-field="kbPasteName" placeholder="例：日本站退货政策" /></div>' +
      '<div class="form-row"><label>正文</label><textarea class="input" data-field="kbPasteText" rows="10" placeholder="粘贴真实文本，支持空行分段…"></textarea></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="kb.paste.save">保存并切分</button>' });
  };
  A['kb.paste.save'] = function () {
    const g = function (n) { const e = document.querySelector('[data-field="' + n + '"]'); return e ? e.value : ''; };
    const text = g('kbPasteText');
    if (!text.trim()) return App.toast('正文不能为空', 'error');
    App.call('kb.import', { folderId: S.folderId, name: g('kbPasteName') || '手动录入', text: text }).then(function (r) {
      if (!r.ok) return App.toast(r.error, 'error');
      App.closeModal(); return init().then(function () { App.render(); App.toast('已生成 ' + r.doc.chunkCount + ' 个真实片段', 'ok'); });
    });
  };
  A['kb.doc.preview'] = function (ds) {
    App.call('kb.doc.get', { id: ds.id }).then(function (r) {
      if (!r.ok) return App.toast(r.error, 'error');
      const d = r.doc;
      App.modal({ title: '资料片段 · ' + d.name, cls: 'wide', body:
        '<div class="notice">来源：' + esc(d.source === 'paste' ? '手动录入' : '真实上传') + ' · 状态：' + esc(d.status) +
        ' · 片段 ' + (r.chunks.length) + ' · 校验 ' + esc(d.sha256) + (d.note ? '<br>' + esc(d.note) : '') + '</div>' +
        (r.chunks.length ? r.chunks.map(function (c) {
          return '<div class="kb-chunk"><div class="kb-chunk-h">片段 ' + (c.index + 1) + (c.heading ? ' · ' + esc(c.heading) : '') +
            ' <span class="hint">' + c.chars + ' 字</span></div><div class="kb-chunk-t">' + esc(c.text).replace(/\n/g, '<br>') + '</div></div>';
        }).join('') : '<div class="empty">该资料没有可检索片段（未解析或内容为空）</div>'),
        footer: '<button class="btn" data-act="modal-close">关闭</button>' });
    });
  };
  A['kb.source'] = function (ds) {
    A['kb.doc.preview']({ id: ds.doc });
  };
  A['kb.doc.move'] = function (ds) {
    App.modal({ title: '移动资料到其他文件夹', body:
      '<div class="form-row"><label>目标文件夹</label><select class="input" data-field="kbMoveTo">' +
      flatFolders().map(function (f) { return '<option value="' + esc(f.id) + '" ' + (f.id === S.folderId ? 'selected' : '') + '>' + esc(f.name) + '</option>'; }).join('') + '</select></div>',
      footer: '<button class="btn" data-act="modal-close">取消</button><button class="btn primary" data-act="kb.doc.move.save" data-id="' + esc(ds.id) + '">移动</button>' });
  };
  A['kb.doc.move.save'] = function (ds) {
    const e = document.querySelector('[data-field="kbMoveTo"]');
    if (!e) return;
    App.call('kb.doc.move', { id: ds.id, folderId: e.value }).then(function (r) {
      if (!r.ok) return App.toast(r.error, 'error');
      App.closeModal(); return init().then(function () { App.render(); App.toast('已移动', 'ok'); });
    });
  };
  A['kb.doc.remove'] = function (ds) {
    if (!w.confirm('确定删除这份资料及其全部切分片段？此操作不可恢复。')) return;
    App.call('kb.doc.remove', { id: ds.id }).then(function (r) {
      if (!r.ok) return App.toast(r.error, 'error');
      return init().then(function () { App.render(); App.toast('已删除', 'ok'); });
    });
  };
  A['kb.chat.new'] = function () {
    App.call('kb.chat.new', { folderId: S.folderId, title: folderName(S.folderId) + ' 问答' }).then(function (r) {
      if (!r.ok) return; S.sessionId = r.session.id; S.chat = [];
      return init().then(function () { App.render(); });
    });
  };
  A['kb.chat.send'] = function () {
    if (S.busy) return;
    const inp = document.getElementById('kbChatInput');
    const q = inp ? inp.value.trim() : '';
    if (!q) return App.toast('请输入问题', 'error');
    if (!S.folderId) return App.toast('请先选择文件夹', 'error');
    S.busy = true; App.render();
    App.call('kb.ask', { folderId: S.folderId, question: q, sessionId: S.sessionId }).then(function (r) {
      S.busy = false;
      if (!r.ok) { App.toast(r.error || '问答失败', 'error'); return App.render(); }
      S.sessionId = r.sessionId;
      return loadChat(r.sessionId).then(function () { App.render(); });
    }).catch(function (e) { S.busy = false; App.toast('网络错误：' + e.message, 'error'); App.render(); });
  };

  Views.products = view;
  Views.bind = Views.bind || {};
  Views.bind.products = bind;
  Views.actions = Views.actions || {};
  Views.actions.knowledgeBase = A;
  w.KnowledgeBase = { init: init, state: S, view: view };
})(window);
