/* AI 运营助手 · 文件上传与解析
 * 文件真实落盘到 data/agent-uploads/；CSV 逐行解析；图片/PDF 只记录元信息（不虚构内容）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const U = require('./util');

const UPLOAD_DIR = path.join(store.DATA_DIR, 'agent-uploads');
const MAX_BYTES = 8 * 1024 * 1024; // 单文件 8MB
function arr(x) { return Array.isArray(x) ? x : []; }

function ensure() { try { fs.mkdirSync(UPLOAD_DIR, { recursive: true }); } catch (e) {} return UPLOAD_DIR; }
function extOf(name) { return path.extname(String(name || '')).toLowerCase().replace(/^\./, ''); }
function kindOf(ext) {
  if (['csv', 'tsv', 'txt'].indexOf(ext) >= 0) return 'table';
  if (['xlsx', 'xls'].indexOf(ext) >= 0) return 'spreadsheet';
  if (ext === 'pdf') return 'pdf';
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'].indexOf(ext) >= 0) return 'image';
  return 'other';
}
function mimeOf(ext) {
  return ({ csv: 'text/csv', tsv: 'text/tab-separated-values', txt: 'text/plain',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    xls: 'application/vnd.ms-excel', pdf: 'application/pdf', png: 'image/png',
    jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' })[ext] || 'application/octet-stream';
}

/* CSV 解析：支持引号包裹、逗号/制表符分隔、转义双引号 */
function parseDelimited(text, delim) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  const s = String(text || '').replace(/^\ufeff/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { cell += '"'; i++; }
        else quoted = false;
      } else cell += c;
    } else {
      if (c === '"') quoted = true;
      else if (c === delim) { row.push(cell); cell = ''; }
      else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else if (c === '\r') { /* 跳过 CR */ }
      else cell += c;
    }
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
}

function tabularParse(buf, ext) {
  try {
    const delim = ext === 'tsv' ? '\t' : ',';
    const rows = parseDelimited(buf.toString('utf8'), delim);
    if (!rows.length) return { note: '文件为空或无可解析行' };
    const headers = rows[0].map(function (h, i) { return String(h).trim() || ('列' + (i + 1)); });
    const data = rows.slice(1).map(function (r) {
      const o = {};
      headers.forEach(function (h, i) { o[h] = String(r[i] === undefined ? '' : r[i]).trim(); });
      return o;
    });
    return { headers: headers, rows: data, rowCount: data.length,
      previewText: headers.join(' | ') + '\n' + data.slice(0, 3).map(function (r) {
        return headers.map(function (h) { return r[h]; }).join(' | '); }).join('\n') };
  } catch (e) { return { note: '解析失败：' + e.message }; }
}

function upload(p) {
  const name = path.basename(String(p.name || 'file')).slice(0, 120);
  const ext = extOf(name);
  const kind = kindOf(ext);
  const b64 = String(p.data || '');
  if (!b64) return { ok: false, error: '文件内容为空' };
  let buf;
  try { buf = Buffer.from(b64.replace(/^data:[^;]+;base64,/, ''), 'base64'); }
  catch (e) { return { ok: false, error: '文件编码无效' }; }
  if (!buf.length) return { ok: false, error: '文件解码后为空' };
  if (buf.length > MAX_BYTES) return { ok: false, error: '文件超过 8MB 上限' };
  ensure();
  const id = U.id('file');
  const saved = id + '_' + name.replace(/[^\w.\-\u4e00-\u9fa5]/g, '_');
  const fp = path.join(UPLOAD_DIR, saved);
  try { fs.writeFileSync(fp, buf); }
  catch (e) { return { ok: false, error: '文件写入失败：' + e.message }; }
  const parse = (kind === 'table') ? tabularParse(buf, ext) :
    { note: kind === 'spreadsheet' ? 'Excel 文件已保存；当前版本未接入表格内容解析，不做猜测。' :
      kind === 'pdf' ? 'PDF 已保存；当前版本未接入正文抽取，不做猜测。' :
      kind === 'image' ? '图片已保存；可作为资料引用，未做 OCR，不猜测图中文字。' : '文件已保存，未知格式未解析。' };
  const row = {
    id, name, ext, kind, mime: mimeOf(ext), size: buf.length,
    sha256: crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16),
    path: path.relative(path.join(__dirname, '..'), fp).replace(/\\/g, '/'),
    uploadedAt: U.now(), sessionId: p.sessionId || null, parse: parse
  };
  const s = store.load();
  s.agentFiles = arr(s.agentFiles);
  s.agentFiles.unshift(row);
  if (s.agentFiles.length > 120) s.agentFiles = s.agentFiles.slice(0, 120);
  store.save(s);
  return { ok: true, file: { id: row.id, name: row.name, kind: row.kind, size: row.size,
    rows: (parse.rows || []).length, note: parse.note || null } };
}

function list(sessionId) {
  const s = store.load();
  let rows = arr(s.agentFiles);
  if (sessionId) rows = rows.filter(function (f) { return !f.sessionId || f.sessionId === sessionId; });
  return { ok: true, files: rows.slice(0, 60).map(function (f) {
    return { id: f.id, name: f.name, kind: f.kind, size: f.size, uploadedAt: f.uploadedAt,
      rows: (f.parse && f.parse.rows || []).length, note: f.parse && f.parse.note || null };
  }) };
}

function remove(id) {
  const s = store.load();
  const idx = arr(s.agentFiles).findIndex(function (f) { return f.id === id; });
  if (idx < 0) return { ok: false, error: '文件不存在' };
  const f = s.agentFiles[idx];
  try { const fp = path.join(path.join(__dirname, '..'), f.path); if (fs.existsSync(fp)) fs.unlinkSync(fp); } catch (e) {}
  s.agentFiles.splice(idx, 1);
  store.save(s);
  return { ok: true, removed: id };
}

module.exports = { upload, list, remove, parseDelimited, UPLOAD_DIR };
