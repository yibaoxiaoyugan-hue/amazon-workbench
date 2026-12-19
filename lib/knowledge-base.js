/* 商品与知识库管理：真实文件夹、文件落盘、内容解析与切分、片段检索
 * 纪律：能解析的格式才解析；解析不了的格式只记录元信息，绝不虚构正文。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const store = require('./store');
const U = require('./util');
const agentFiles = require('./agent-files');

const UPLOAD_DIR = path.join(store.DATA_DIR, 'kb-uploads');
const MAX_BYTES = 8 * 1024 * 1024;
const CHUNK_CHARS = 620;
const MAX_CHUNKS_PER_DOC = 700;

function arr(x) { return Array.isArray(x) ? x : []; }
function ensure() { try { fs.mkdirSync(UPLOAD_DIR, { recursive: true }); } catch (e) {} return UPLOAD_DIR; }
function extOf(name) { return path.extname(String(name || '')).toLowerCase().replace(/^\./, ''); }

function kindOf(ext) {
  if (['txt', 'md', 'markdown', 'csv', 'tsv', 'json'].indexOf(ext) >= 0) return 'text';
  if (['xlsx', 'xlsm'].indexOf(ext) >= 0) return 'spreadsheet';
  if (['docx'].indexOf(ext) >= 0) return 'document';
  if (ext === 'pdf') return 'pdf';
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'].indexOf(ext) >= 0) return 'image';
  return 'other';
}
function mimeOf(ext) {
  return ({ txt: 'text/plain', md: 'text/markdown', markdown: 'text/markdown', csv: 'text/csv',
    tsv: 'text/tab-separated-values', json: 'application/json',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    xlsm: 'application/vnd.ms-excel.sheet.macroEnabled.12',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
    webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' })[ext] || 'application/octet-stream';
}

/* ---------- 最小 ZIP 读取：仅用 Node 内置 zlib，用于 XLSX / DOCX ---------- */
function unzip(buf) {
  const out = {};
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('不是有效的 ZIP/XLSX/DOCX 文件');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28);
    const elen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const lo = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8').replace(/\\/g, '/');
    if (lo + 30 <= buf.length && buf.readUInt32LE(lo) === 0x04034b50) {
      const lnlen = buf.readUInt16LE(lo + 26);
      const lelen = buf.readUInt16LE(lo + 28);
      const start = lo + 30 + lnlen + lelen;
      const raw = buf.slice(start, start + csize);
      try {
        out[name] = method === 0 ? raw : (method === 8 ? zlib.inflateRawSync(raw) : null);
      } catch (e) { out[name] = null; }
    }
    p += 46 + nlen + elen + clen;
  }
  return out;
}
function xmlText(s) {
  return String(s || '').replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, function (_, d) { try { return String.fromCodePoint(Number(d)); } catch (e) { return ' '; } })
    .replace(/\s+/g, ' ').trim();
}
function parseXlsx(buf) {
  const zip = unzip(buf);
  const ss = zip['xl/sharedStrings.xml'] ?
    (zip['xl/sharedStrings.xml'].toString('utf8').match(/<si\b[\s\S]*?<\/si>/g) || []).map(function (x) {
      return xmlText((x.match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) || []).map(function (t) {
        return xmlText(t.replace(/^<t\b[^>]*>/, '').replace(/<\/t>$/, '')); }).join(''));
    }) : [];
  const lines = [];
  Object.keys(zip).filter(function (k) { return /^xl\/worksheets\/sheet\d+\.xml$/.test(k); }).sort().forEach(function (sheet) {
    const xml = zip[sheet] ? zip[sheet].toString('utf8') : '';
    const sheetName = (xml.match(/<sheet\b[^>]*name="([^"]+)"/) || [])[1] ||
      (zip['xl/workbook.xml'] ? xmlText(zip['xl/workbook.xml'].toString('utf8')) : sheet);
    lines.push('工作表：' + sheetName);
    (xml.match(/<row\b[\s\S]*?<\/row>/g) || []).forEach(function (rowXml) {
      const cells = [];
      (rowXml.match(/<c\b[\s\S]*?(?:<\/c>|\/>)/g) || []).forEach(function (c) {
        const t = (c.match(/ t="([^"]+)"/) || [])[1] || '';
        const v = (c.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
        let val = '';
        if (t === 'inlineStr') val = xmlText((c.match(/<t\b[^>]*>([\s\S]*?)<\/t>/) || []).map(function (x) {
          return xmlText(x.replace(/^<t\b[^>]*>/, '').replace(/<\/t>$/, '')); }).join(''));
        else if (t === 's' && v !== undefined) val = ss[Number(v)] || '';
        else if (v !== undefined) val = xmlText(v);
        cells.push(val);
      });
      if (cells.some(function (x) { return String(x).trim(); })) lines.push(cells.join(' | '));
    });
  });
  return lines;
}
function parseDocx(buf) {
  const zip = unzip(buf);
  const xml = zip['word/document.xml'] ? zip['word/document.xml'].toString('utf8') : '';
  return (xml.match(/<w:p\b[\s\S]*?<\/w:p>/g) || []).map(function (p) {
    return xmlText((p.match(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g) || []).map(function (t) {
      return xmlText(t.replace(/^<w:t\b[^>]*>/, '').replace(/<\/w:t>$/, '')); }).join(''));
  }).filter(Boolean);
}

/* ---------- 文本切分：按段落聚合，保留标题 ---------- */
function splitText(text, opts) {
  const o = opts || {};
  const max = Math.max(160, Number(o.chunkChars) || CHUNK_CHARS);
  const cap = Math.max(1, Number(o.maxChunks) || MAX_CHUNKS_PER_DOC);
  const src = String(text || '').replace(/\r\n?/g, '\n').replace(/\u0000/g, '');
  const paras = src.split(/\n\s*\n|\n/).map(function (x) { return x.replace(/[ \t]+/g, ' ').trim(); }).filter(Boolean);
  const chunks = [];
  let buf = '', heading = '';
  function flush() {
    const t = buf.trim();
    if (t) chunks.push({ text: t.slice(0, max), heading: heading || '' });
    buf = '';
  }
  paras.forEach(function (p) {
    if (!heading && p.length <= 60 && /^[#＊*【\[]/.test(p)) heading = p.replace(/^[#＊*【\[\]]+/, '').trim();
    if (buf && buf.length + p.length + 2 > max) flush();
    buf = buf ? buf + '\n' + p : p;
    while (buf.length > max) {
      chunks.push({ text: buf.slice(0, max), heading: heading || '' });
      buf = buf.slice(max);
    }
  });
  flush();
  const truncated = chunks.length > cap;
  return { chunks: chunks.slice(0, cap).map(function (c, i) {
    return { index: i, text: c.text, heading: c.heading, chars: c.text.length };
  }), truncated: truncated, total: chunks.length };
}

function textFromBuffer(buf, ext) {
  if (ext === 'csv' || ext === 'tsv') {
    const rows = agentFiles.parseDelimited(buf.toString('utf8'), ext === 'tsv' ? '\t' : ',');
    if (!rows.length) return { lines: [], note: '表格为空，未生成可检索内容' };
    const headers = rows[0].map(function (h, i) { return String(h).trim() || ('列' + (i + 1)); });
    return { lines: rows.slice(1).map(function (r) {
      return headers.map(function (h, i) { return h + '=' + String(r[i] === undefined ? '' : r[i]).trim(); }).join(' | ');
    }) };
  }
  if (ext === 'json') {
    try {
      const j = JSON.parse(buf.toString('utf8').replace(/^\ufeff/, ''));
      function flat(v, prefix, out) {
        if (Array.isArray(v)) v.forEach(function (x, i) { flat(x, prefix + '[' + i + ']', out); });
        else if (v && typeof v === 'object') Object.keys(v).forEach(function (k) { flat(v[k], prefix ? prefix + '.' + k : k, out); });
        else if (v !== null && v !== undefined) out.push(prefix + ': ' + String(v));
      }
      const lines = []; flat(j, '', lines); return { lines: lines };
    } catch (e) { return { lines: [], note: 'JSON 解析失败：' + e.message }; }
  }
  return { lines: [buf.toString('utf8').replace(/^\ufeff/, '')] };
}

/* ---------- 文件夹 ---------- */
function folders() {
  const s = store.load();
  const itemsByFolder = {};
  /* 知识记录的"主位置"也算进目录计数，用户看到的是真实数量 */
  arr(s.kbItems).forEach(function (it) {
    if (it.status === 'deleted' || !it.folderId) return;
    itemsByFolder[it.folderId] = (itemsByFolder[it.folderId] || 0) + 1;
  });
  const docsByFolder = {};
  arr(s.kbDocs).forEach(function (d) {
    if (!d.folderId) return;
    docsByFolder[d.folderId] = (docsByFolder[d.folderId] || 0) + 1;
  });
  return arr(s.kbFolders).map(function (f) {
    const kids = arr(s.kbFolders).filter(function (x) { return x.parentId === f.id; });
    const docs = arr(s.kbDocs).filter(function (x) { return x.folderId === f.id; });
    /* 直挂数量 + 子树数量：父目录显示全部后代，符合文件管理器直觉 */
    const ids = descendantIds(arr(s.kbFolders), f.id);
    let total = 0;
    ids.forEach(function (id) { total += (itemsByFolder[id] || 0) + (docsByFolder[id] || 0); });
    return Object.assign({}, f, { childCount: kids.length, docCount: total, ownCount: docs.length + (itemsByFolder[f.id] || 0) });
  });
}
function tree() {
  const rows = folders();
  function build(parent) {
    return rows.filter(function (f) { return f.parentId === parent; }).sort(function (a, b) {
      return (a.auto === b.auto) ? a.name.localeCompare(b.name, 'zh-CN') : (a.auto ? -1 : 1);
    }).map(function (f) { return Object.assign({}, f, { children: build(f.id) }); });
  }
  return build(null);
}
function ensureProductFolders() {
  const s = store.load();
  s.kbFolders = arr(s.kbFolders);
  let changed = false;
  function add(name, parentId, meta) {
    const hit = s.kbFolders.find(function (f) { return f.name === name && f.parentId === parentId; });
    if (hit) return hit;
    const row = Object.assign({ id: U.id('kbf'), name: name, parentId: parentId, kind: 'custom',
      productAsin: null, site: null, description: '', auto: false, createdAt: U.now() }, meta || {});
    s.kbFolders.push(row); changed = true; return row;
  }
  /* 四个预设根目录：产品 / 运营 / 工作成果 / 个人知识库（对应需求 7.x） */
  add('产品知识库', null, { kind: 'root', rootKey: 'product', auto: true,
    description: '产品说明书、规格、卖点、认证、FAQ、Listing 历史版本；与数据中心产品库自动关联' });
  const opsRoot = add('运营知识库', null, { kind: 'root', rootKey: 'ops', auto: true,
    description: '平台政策、合规、各类 SOP、运营经验、成功与失败案例' });
  add('工作成果库', null, { kind: 'root', rootKey: 'outcome', auto: true,
    description: '市场调研、竞品分析、关键词分析、广告分析、Listing 优化、日报周报等 Agent 成果' });
  add('个人知识库', null, { kind: 'root', rootKey: 'personal', auto: true,
    description: '个人笔记、个人方法论、个人成果；默认仅本人可访问' });
  /* 运营知识库常用子目录（真实建目录，用户可自行改名/删除） */
  ['平台政策与合规', '新品推广 SOP', '广告运营 SOP', '关键词运营', 'Listing 优化方法',
    '选品与市场调研方法', '竞品分析方法', '库存与供应链经验', '活动运营经验',
    '成功案例', '失败案例', 'Agent 纠错案例'].forEach(function (n) {
    add(n, opsRoot.id, { kind: 'sub', auto: true });
  });
  const outRoot = add('工作成果库', null, {});
  ['市场调研报告', '选品分析报告', '竞品分析报告', '关键词分析报告', '广告分析报告',
    'Listing 优化方案', '新品推广方案', '供应链分析报告', '运营日报', '运营周报', '运营月报',
    '其他 Agent 成果'].forEach(function (n) {
    add(n, outRoot.id, { kind: 'sub', auto: true });
  });
  /* 兼容旧结构：把历史「商品知识库」下的商品目录迁移到「产品知识库」下 */
  const legacy = s.kbFolders.find(function (f) { return f.name === '商品知识库' && !f.parentId; });
  const prodRoot = s.kbFolders.find(function (f) { return f.name === '产品知识库' && !f.parentId; });
  if (legacy && prodRoot) {
    s.kbFolders.forEach(function (f) {
      if (f.parentId === legacy.id) { f.parentId = prodRoot.id; changed = true; }
    });
    legacy.name = '商品知识库（旧）';
    legacy.description = '旧版结构，商品目录已迁移到「产品知识库」；此目录保留以便追溯历史资料。';
    changed = true;
  }
  /* 兼容旧「通用知识库」→ 归到运营知识库下 */
  const generic = s.kbFolders.find(function (f) { return f.name === '通用知识库' && !f.parentId; });
  if (generic && generic.id !== opsRoot.id) {
    generic.parentId = opsRoot.id; changed = true;
  }
  if (changed) store.save(s);
  /* 先把根目录落盘，再为产品建目录：ensureProductDir 会重新 load，
     否则读到的是没有新根目录的旧快照，产品目录会挂空。 */
  store.save(s);
  arr(s.products2).forEach(function (p) { ensureProductDir(p, true); });
  return { ok: true, created: changed, folders: tree() };
}

/* 为单个产品建立「产品知识库 / 品牌 / 分组 / ASIN·站点」目录链；返回该 ASIN 目录 */
function ensureProductDir(p, noSave) {
  if (!p || !p.asin) return null;
  const s = store.load();
  s.kbFolders = arr(s.kbFolders);
  let changed = false;
  function add(name, parentId, meta) {
    const hit = s.kbFolders.find(function (f) { return f.name === name && f.parentId === parentId; });
    if (hit) { if (meta && meta.productId && !hit.productId) { hit.productId = meta.productId; changed = true; } return hit; }
    const row = Object.assign({ id: U.id('kbf'), name: name, parentId: parentId, kind: 'custom',
      productAsin: null, site: null, description: '', auto: false, createdAt: U.now() }, meta || {});
    s.kbFolders.push(row); changed = true; return row;
  }
  const root = add('产品知识库', null, { kind: 'root', rootKey: 'product', auto: true });
  const brand = add(String(p.brand || '未分品牌'), root.id, { kind: 'brand', auto: true });
  const group = add(String(p.group || '未分组'), brand.id, { kind: 'group', auto: true });
  const leaf = add(String(p.asin) + ' · ' + String(p.site || 'JP'), group.id, {
    kind: 'product', auto: true, productAsin: p.asin, site: p.site || '',
    productId: p.id, description: String(p.name || '').slice(0, 120)
  });
  if (leaf && p.id && leaf.productId !== p.id) { leaf.productId = p.id; changed = true; }
  /* 每个产品目录预置常用子类（真实目录，不是空壳标签） */
  ['产品说明书', '规格与参数', '核心卖点', '图片与视频', '认证文件', '售后 FAQ', 'Listing 历史版本', '优化成果']
    .forEach(function (n) { add(n, leaf.id, { kind: 'sub', auto: true }); });
  if (changed) store.save(s);
  return leaf;
}

/* 产品删除：只标记目录来源产品已移除，不删任何文件 */
function detachProductDir(p) {
  if (!p) return;
  const s = store.load();
  let marked = false;
  arr(s.kbFolders).forEach(function (f) {
    if (f.productAsin === p.asin && f.productId === p.id) { f.productDetached = true; marked = true; }
  });
  if (marked) { store.save(s); return { ok: true, detached: true }; }
  return { ok: true, detached: false };
}

/* 按产品查关联知识（只返回引用，供产品详情「关联知识」使用） */
function docsByProduct(productId, asin) {
  const s = store.load();
  const prod = arr(s.products2).find(function (p) { return p.id === productId || p.asin === asin; });
  const theAsin = asin || (prod && prod.asin) || '';
  /* 产品目录链：productId / productAsin 命中，或目录名里含该 ASIN（兼容手动命名与外层子目录） */
  const all = arr(s.kbFolders);
  const roots = all.filter(function (f) {
    if (productId && f.productId === productId) return true;
    if (theAsin && f.productAsin && f.productAsin === theAsin) return true;
    if (theAsin && f.kind === 'product' && String(f.name).indexOf(theAsin) >= 0) return true;
    return false;
  }).map(function (f) { return f.id; });
  if (!roots.length) return [];
  const ids = [];
  const addDesc = function (parent) {
    all.forEach(function (f) {
      if (f.parentId === parent && ids.indexOf(f.id) < 0) { ids.push(f.id); addDesc(f.id); }
    });
  };
  roots.forEach(function (id) { if (ids.indexOf(id) < 0) ids.push(id); addDesc(id); });
  const out = [];
  /* 1) 用户直传的原始文件 */
  arr(s.kbDocs).filter(function (d) { return ids.indexOf(d.folderId) >= 0; }).forEach(function (d) {
    out.push({ id: d.id, name: d.name, kind: d.kind, status: d.status, folderId: d.folderId,
      size: d.size, uploadedAt: d.uploadedAt, chunkCount: d.chunkCount, source: '用户上传' });
  });
  /* 2) 经知识自生长引擎归档的知识记录（同一份，只多一条引用） */
  arr(s.kbItems).filter(function (it) {
    return it.status !== 'deleted' && it.status !== 'revoked' &&
      (ids.indexOf(it.folderId) >= 0 || (productId && it.productId === productId));
  }).forEach(function (it) {
    if (out.some(function (x) { return x.id === it.id; })) return;
    out.push({ id: it.id, name: it.name, kind: it.typeName || it.type, status: it.status,
      folderId: it.folderId, size: (it.content || '').length, uploadedAt: it.createdAt,
      chunkCount: 0, source: it.sourceAgent || 'AI 沉淀' });
  });
  return out;
}
function folderCreate(p) {
  const name = String(p.name || '').trim().slice(0, 60);
  if (!name) return { ok: false, error: '文件夹名称不能为空' };
  const s = store.load();
  const parentId = p.parentId || null;
  if (parentId && !arr(s.kbFolders).some(function (f) { return f.id === parentId; })) return { ok: false, error: '上级文件夹不存在' };
  if (arr(s.kbFolders).some(function (f) { return f.name === name && f.parentId === parentId; })) return { ok: false, error: '同级已存在同名文件夹' };
  const f = { id: U.id('kbf'), name: name, parentId: parentId, kind: 'custom', auto: false,
    productAsin: null, site: null, description: String(p.description || '').slice(0, 200), createdAt: U.now() };
  s.kbFolders = arr(s.kbFolders); s.kbFolders.push(f); store.save(s);
  return { ok: true, folder: f };
}
function descendantIds(rows, id) {
  const out = [id];
  let changed = true;
  while (changed) {
    changed = false;
    rows.forEach(function (f) { if (out.indexOf(f.parentId) >= 0 && out.indexOf(f.id) < 0) { out.push(f.id); changed = true; } });
  }
  return out;
}
function folderDelete(id) {
  const s = store.load();
  const rows = arr(s.kbFolders);
  if (!rows.some(function (f) { return f.id === id; })) return { ok: false, error: '文件夹不存在' };
  const ids = descendantIds(rows, id);
  const docs = arr(s.kbDocs).filter(function (d) { return ids.indexOf(d.folderId) >= 0; });
  docs.forEach(function (d) {
    try { const fp = path.join(store.DATA_DIR, d.path); if (fs.existsSync(fp)) fs.unlinkSync(fp); } catch (e) {}
  });
  const docIds = docs.map(function (d) { return d.id; });
  s.kbFolders = rows.filter(function (f) { return ids.indexOf(f.id) < 0; });
  s.kbDocs = arr(s.kbDocs).filter(function (d) { return ids.indexOf(d.folderId) < 0; });
  s.kbChunks = arr(s.kbChunks).filter(function (c) { return docIds.indexOf(c.docId) < 0; });
  s.kbChats = arr(s.kbChats).filter(function (c) { return ids.indexOf(c.folderId) < 0; });
  store.save(s);
  return { ok: true, removedFolders: ids.length, removedDocs: docs.length };
}
function folderRename(p) {
  const s = store.load();
  const f = arr(s.kbFolders).find(function (x) { return x.id === p.id; });
  if (!f) return { ok: false, error: '文件夹不存在' };
  const name = String(p.name || '').trim().slice(0, 60);
  if (!name) return { ok: false, error: '名称不能为空' };
  f.name = name; store.save(s); return { ok: true, folder: f };
}

/* ---------- 文档导入 / 切分 ---------- */
function addDoc(payload) {
  const p = payload || {};
  const folderId = p.folderId || null;
  if (!folderId) return { ok: false, error: '请选择目标文件夹' };
  const s = store.load();
  if (!arr(s.kbFolders).some(function (f) { return f.id === folderId; })) return { ok: false, error: '文件夹不存在' };

  let name, ext, kind, buf, source;
  if (p.text !== undefined) {
    name = String(p.name || '手动录入').trim().slice(0, 120);
    ext = 'txt'; kind = 'text'; source = 'paste';
    buf = Buffer.from(String(p.text || ''), 'utf8');
  } else {
    name = path.basename(String(p.name || 'file')).slice(0, 120);
    ext = extOf(name); kind = kindOf(ext); source = 'upload';
    const b64 = String(p.data || '').replace(/^data:[^;]+;base64,/, '');
    if (!b64) return { ok: false, error: '文件内容为空' };
    try { buf = Buffer.from(b64, 'base64'); } catch (e) { return { ok: false, error: '文件编码无效' }; }
    if (!buf.length) return { ok: false, error: '文件解码后为空' };
    if (buf.length > MAX_BYTES) return { ok: false, error: '文件超过 8MB 上限' };
  }
  if (!buf.length) return { ok: false, error: '没有可索引的内容' };

  let lines = [], note = '', status = 'indexed';
  try {
    if (kind === 'text') {
      const r = textFromBuffer(buf, ext); lines = r.lines; note = r.note || '';
    } else if (kind === 'spreadsheet') {
      lines = parseXlsx(buf); note = lines.length ? '已从 XLSX 真实解析工作表内容' : 'XLSX 内无可读取文本';
    } else if (kind === 'document') {
      lines = parseDocx(buf); note = lines.length ? '已从 DOCX 真实解析正文' : 'DOCX 内无可读取正文';
    } else {
      status = 'stored-unparsed';
      note = kind === 'pdf' ? 'PDF 已保存；当前版本未接入正文抽取，不猜测内容。可在页面「粘贴文本」补录后重新索引。' :
        kind === 'image' ? '图片已保存；未做 OCR，不猜测图中文字。' : '文件已保存；该格式未接入正文解析。';
    }
  } catch (e) {
    status = 'stored-unparsed';
    note = '文件已保存，但解析失败（' + e.message + '）；不会生成虚构内容。';
  }

  let rel = null;
  if (source === 'upload') {
    ensure();
    const id0 = U.id('kbd');
    const saved = id0 + '_' + name.replace(/[^\w.\-\u4e00-\u9fa5]/g, '_');
    const fp = path.join(UPLOAD_DIR, saved);
    try { fs.writeFileSync(fp, buf); } catch (e) { return { ok: false, error: '文件落盘失败：' + e.message }; }
    rel = path.relative(path.join(__dirname, '..'), fp).replace(/\\/g, '/');
  }

  const sp = splitText(lines.join('\n'), {});
  const doc = {
    id: U.id('kbd'), folderId: folderId, name: name, ext: ext, kind: kind, mime: mimeOf(ext),
    size: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16),
    path: rel, source: source, status: status, note: note, chunkCount: sp.chunks.length,
    truncated: sp.truncated, uploadedAt: U.now(), fullChars: sp.total
  };
  s.kbDocs = arr(s.kbDocs); s.kbDocs.unshift(doc);
  s.kbChunks = arr(s.kbChunks);
  sp.chunks.forEach(function (c) {
    s.kbChunks.push({ id: U.id('kbc'), docId: doc.id, folderId: folderId, index: c.index,
      text: c.text, heading: c.heading, chars: c.chars, createdAt: doc.uploadedAt });
  });
  if (s.kbDocs.length > 400) s.kbDocs = s.kbDocs.slice(0, 400);
  if (s.kbChunks.length > 12000) s.kbChunks = s.kbChunks.slice(-12000);
  store.save(s);
  return { ok: true, doc: { id: doc.id, name: doc.name, kind: doc.kind, status: doc.status,
    chunkCount: doc.chunkCount, note: doc.note, truncated: doc.truncated } };
}
function docs(folderId) {
  const s = store.load();
  let rows = arr(s.kbDocs);
  if (folderId) rows = rows.filter(function (d) { return d.folderId === folderId; });
  return { ok: true, docs: rows.map(function (d) {
    return { id: d.id, folderId: d.folderId, name: d.name, kind: d.kind, ext: d.ext, size: d.size,
      source: d.source, status: d.status, note: d.note, chunkCount: d.chunkCount,
      truncated: d.truncated, uploadedAt: d.uploadedAt, sha256: d.sha256 };
  }) };
}
function docGet(id) {
  const s = store.load();
  const d = arr(s.kbDocs).find(function (x) { return x.id === id; });
  if (!d) return { ok: false, error: '文档不存在' };
  return { ok: true, doc: d, chunks: arr(s.kbChunks).filter(function (c) { return c.docId === id; })
    .sort(function (a, b) { return a.index - b.index; }) };
}
function docRemove(id) {
  const s = store.load();
  const idx = arr(s.kbDocs).findIndex(function (d) { return d.id === id; });
  if (idx < 0) return { ok: false, error: '文档不存在' };
  const d = s.kbDocs[idx];
  if (d.path) { try { const fp = path.join(store.DATA_DIR, d.path); if (fs.existsSync(fp)) fs.unlinkSync(fp); } catch (e) {} }
  s.kbDocs.splice(idx, 1);
  s.kbChunks = arr(s.kbChunks).filter(function (c) { return c.docId !== id; });
  store.save(s);
  return { ok: true, removed: id };
}
function docMove(p) {
  const s = store.load();
  const d = arr(s.kbDocs).find(function (x) { return x.id === p.id; });
  if (!d) return { ok: false, error: '文档不存在' };
  if (!arr(s.kbFolders).some(function (f) { return f.id === p.folderId; })) return { ok: false, error: '目标文件夹不存在' };
  d.folderId = p.folderId;
  arr(s.kbChunks).forEach(function (c) { if (c.docId === d.id) c.folderId = p.folderId; });
  store.save(s); return { ok: true, doc: d };
}

/* ---------- 片段检索 ---------- */
function tokenize(q) {
  const s = String(q || '').toLowerCase();
  const out = s.match(/[a-z0-9_]{2,}|[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]{2,}/g) || [];
  const extra = [];
  out.forEach(function (t) {
    if (/^[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]+$/.test(t) && t.length > 2) {
      for (let i = 0; i + 1 < t.length; i++) extra.push(t.slice(i, i + 2));
    }
  });
  return Array.from(new Set(out.concat(extra))).filter(function (t) { return t.length >= 2; });
}
function search(q, folderId, limit) {
  const terms = tokenize(q);
  if (!terms.length) return [];
  const s = store.load();
  const names = {};
  arr(s.kbDocs).forEach(function (d) { names[d.id] = d.name; });
  const folderNames = {};
  arr(s.kbFolders).forEach(function (f) { folderNames[f.id] = f.name; });
  let rows = arr(s.kbChunks);
  if (folderId) {
    const ids = descendantIds(arr(s.kbFolders), folderId);
    rows = rows.filter(function (c) { return ids.indexOf(c.folderId) >= 0; });
  }
  const hits = [];
  rows.forEach(function (c) {
    const text = String(c.text || '').toLowerCase();
    const head = String(c.heading || '').toLowerCase();
    let score = 0; const matched = [];
    terms.forEach(function (t) {
      const n = text.split(t).length - 1;
      if (n > 0) { score += Math.min(n, 4); matched.push(t); }
      if (head.indexOf(t) >= 0) score += 2;
    });
    if (!score) return;
    let pos = -1;
    for (let i = 0; i < matched.length; i++) { pos = text.indexOf(matched[i]); if (pos >= 0) break; }
    if (pos < 0) pos = 0;
    hits.push({ chunkId: c.id, docId: c.docId, folderId: c.folderId, index: c.index,
      docName: names[c.docId] || '未知文档', folderName: folderNames[c.folderId] || '未归类',
      heading: c.heading || '', score: score, matched: matched,
      snippet: String(c.text).slice(Math.max(0, pos - 60), pos + 220) });
  });
  return hits.sort(function (a, b) { return b.score - a.score; })
    .slice(0, Math.max(1, Number(limit) || 8));
}

function stats() {
  const s = store.load();
  return { ok: true, folders: arr(s.kbFolders).length, docs: arr(s.kbDocs).length,
    chunks: arr(s.kbChunks).length, indexed: arr(s.kbDocs).filter(function (d) { return d.status === 'indexed'; }).length,
    stored: arr(s.kbDocs).filter(function (d) { return d.status === 'stored-unparsed'; }).length };
}

module.exports = {
  tree, folders, ensureProductFolders, ensureProductDir, detachProductDir, docsByProduct,
  folderCreate, folderDelete, folderRename,
  addDoc, docs, docGet, docRemove, docMove, search, stats, splitText, unzip, tokenize,
  kindOf, mimeOf, extOf, UPLOAD_DIR, descendantIds
};
