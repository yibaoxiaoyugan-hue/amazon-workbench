/* Listing 生成成果导出：CSV(Excel 可打开) / TXT / JSON / ZIP 上架资料包
   仅用 Node 内置能力：ZIP 由 zlib deflate 手工封装，不引入外部依赖 */
'use strict';
const store = require('./store');
const U = require('./util');
const zlib = require('zlib');
const gen = require('./listing-gen');

function arr(x) { return Array.isArray(x) ? x : []; }
function csvCell(v) {
  const s = String(v === null || v === undefined ? '' : v);
  return '"' + s.replace(/"/g, '""') + '"';
}
function toCsv(rows, header) {
  const lines = [];
  if (header) lines.push(header.map(csvCell).join(','));
  rows.forEach(function (r) { lines.push(r.map(csvCell).join(',')); });
  // BOM 让 Excel 正确识别 UTF-8
  return '\ufeff' + lines.join('\r\n');
}

/* ---- ZIP（store 模式，无需压缩库） ---- */
function crc32(buf) {
  let c, crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) {
    c = (crc ^ buf[i]) & 0xFF;
    for (let k = 0; k < 8; k++) c = c & 1 ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function zip(files) {
  const chunks = [], central = [];
  let offset = 0;
  files.forEach(function (f) {
    const nameBuf = Buffer.from(f.name, 'utf8');
    let dataBuf = Buffer.isBuffer(f.data) ? f.data : Buffer.from(String(f.data), 'utf8');
    // 文本走 deflate，二进制（图片）直接存储
    const isText = /\.(txt|csv|json|md)$/i.test(f.name);
    const method = isText ? 8 : 0;
    if (isText) dataBuf = zlib.deflateRawSync(dataBuf);
    const crc = crc32(Buffer.isBuffer(f.data) ? f.data : Buffer.from(String(f.data), 'utf8'));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 文件名
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE((Buffer.isBuffer(f.data) ? f.data : Buffer.from(String(f.data), 'utf8')).length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, nameBuf, dataBuf);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(method, 10);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(dataBuf.length, 20);
    cen.writeUInt32LE((Buffer.isBuffer(f.data) ? f.data : Buffer.from(String(f.data), 'utf8')).length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([cen, nameBuf]));
    offset += local.length + nameBuf.length + dataBuf.length;
  });
  const cenBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cenBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat(chunks.concat([cenBuf, end]));
}

function collect(projectId) {
  const s = store.load();
  const proj = arr(s.listingGenProjects).find(function (p) { return p.id === projectId; });
  if (!proj) return null;
  const fact = arr(s.listingGenFacts).filter(function (f) { return f.projectId === projectId; })
    .sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); })[0] || null;
  const points = arr(s.listingGenSellingPoints).filter(function (f) { return f.projectId === projectId; })
    .sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); })[0] || null;
  const copies = arr(s.listingGenCopies).filter(function (c) { return c.projectId === projectId; });
  const images = arr(s.listingGenImages).filter(function (c) { return c.projectId === projectId; })[0] || null;
  const aplus = arr(s.listingGenImagesAplus).filter(function (c) { return c.projectId === projectId; })[0] || null;
  const audit = arr(s.listingGenAudits).filter(function (c) { return c.projectId === projectId; })[0] || null;
  return { proj: proj, fact: fact, points: points, copies: copies, images: images, aplus: aplus, audit: audit };
}

/* 生成各类成果（返回 {ok, files:[{name,mime,data}]} 或 {ok:false,error}） */
function build(p) {
  const d = collect(p.projectId);
  if (!d) return { ok: false, error: '项目不存在' };
  const kind = p.kind;
  const siteFilter = p.site && p.site !== 'all';
  const copies = siteFilter ? d.copies.filter(function (c) { return c.site === p.site; }) : d.copies;
  const stamp = new Date().toISOString().slice(0, 10);

  if (kind === 'fact') {
    if (!d.fact) return { ok: false, error: '尚无产品事实表' };
    if (p.format === 'json') {
      return { ok: true, files: [{ name: '产品事实表-' + (d.fact.data.name || 'product') + '-' + stamp + '.json',
        mime: 'application/json', data: JSON.stringify(d.fact.data, null, 2) }] };
    }
    const keys = Object.keys(d.fact.data);
    const rows = keys.map(function (k) {
      const v = d.fact.data[k];
      return [k, Array.isArray(v) ? v.join('、') : (typeof v === 'object' ? JSON.stringify(v) : v)];
    });
    return { ok: true, files: [{ name: '产品事实表-' + stamp + '.csv', mime: 'text/csv',
      data: toCsv(rows, ['字段', '内容']) }] };
  }

  if (kind === 'points') {
    if (!d.points) return { ok: false, error: '尚无卖点分析' };
    const rows = arr(d.points.data.items).map(function (x, i) {
      return [i + 1, x.type === 'core' ? '核心卖点' : '差异化卖点', x.text, x.factRef || '', x.enabled === false ? '停用' : '启用'];
    });
    const meta = [['营销定位', d.points.data.positioning || ''],
      ['目标用户', arr(d.points.data.targets).join('、')],
      ['用户痛点', arr(d.points.data.pains).join('、')],
      ['使用场景', arr(d.points.data.scenes).join('、')]];
    return { ok: true, files: [{ name: '产品卖点分析-' + stamp + '.csv', mime: 'text/csv',
      data: toCsv(rows.concat([[]], meta), ['序号', '类型', '卖点', '事实依据', '状态']) }] };
  }

  if (kind === 'copy') {
    if (!copies.length) return { ok: false, error: '尚无文案成果' };
    const rows = [];
    copies.forEach(function (c) {
      const ct = c.contents || {};
      rows.push([c.site, 'title', '商品标题', ct.title || '']);
      arr(ct.bullets).forEach(function (b, i) { rows.push([c.site, 'bullet' + (i + 1), '五点描述 ' + (i + 1), b]); });
      rows.push([c.site, 'description', '产品描述', typeof ct.description === 'string' ? ct.description : JSON.stringify(ct.description || '')]);
      rows.push([c.site, 'searchTerms', 'Search Terms', ct.searchTerms || '']);
      if (arr(ct.qa).length) rows.push([c.site, 'qa', 'QA', JSON.stringify(ct.qa)]);
    });
    if (p.format === 'txt') {
      const txt = copies.map(function (c) {
        const ct = c.contents || {};
        return '===== ' + c.site + ' =====\n[标题]\n' + (ct.title || '') +
          '\n\n[五点]\n' + arr(ct.bullets).map(function (b, i) { return (i + 1) + '. ' + b; }).join('\n') +
          '\n\n[描述]\n' + (typeof ct.description === 'string' ? ct.description : '') +
          '\n\n[Search Terms]\n' + (ct.searchTerms || '') + '\n';
      }).join('\n');
      return { ok: true, files: [{ name: 'Listing文案-' + stamp + '.txt', mime: 'text/plain', data: txt }] };
    }
    return { ok: true, files: [{ name: 'Listing文案-' + stamp + '.csv', mime: 'text/csv',
      data: toCsv(rows, ['站点', '字段', '内容类型', '内容']) }] };
  }

  if (kind === 'keywords') {
    const rows = [];
    copies.forEach(function (c) {
      const chk = gen.checkCopy({ projectId: p.projectId, site: c.site });
      arr(chk.keywords).forEach(function (k) {
        rows.push([c.site, k, arr(chk.covered).indexOf(k) >= 0 ? '已覆盖' : '未覆盖']);
      });
    });
    if (!rows.length) return { ok: false, error: '尚无关键词数据' };
    return { ok: true, files: [{ name: '关键词布局表-' + stamp + '.csv', mime: 'text/csv',
      data: toCsv(rows, ['站点', '关键词', '是否覆盖']) }] };
  }

  if (kind === 'images') {
    if (!d.images) return { ok: false, error: '尚无图片策划' };
    if (p.format === 'json') {
      return { ok: true, files: [{ name: '图片策划与提示词-' + stamp + '.json', mime: 'application/json',
        data: JSON.stringify(arr(d.images.items).map(function (x) {
          return { key: x.key, label: x.label, visual: x.visual, caption: x.caption, prompt: x.prompt, status: x.status };
        }), null, 2) }] };
    }
    const txt = arr(d.images.items).map(function (x, i) {
      return '【' + (i + 1) + '】' + x.label + '（' + x.status + '）\n画面：' + (x.visual || '') +
        '\n文案：' + (x.caption || '') + '\n提示词：\n' + (x.prompt || '') + '\n';
    }).join('\n');
    return { ok: true, files: [{ name: '图片策划及提示词-' + stamp + '.txt', mime: 'text/plain', data: txt }] };
  }

  if (kind === 'aplus') {
    if (!d.aplus) return { ok: false, error: '尚无 A+ 策划' };
    const rows = arr(d.aplus.modules).map(function (m, i) {
      return [i + 1, m.key, m.title || '', m.body || '', m.imageBrief || '', m.status || ''];
    });
    return { ok: true, files: [{ name: 'A+模块文案-' + stamp + '.csv', mime: 'text/csv',
      data: toCsv(rows, ['序号', '模板', '标题', '正文', '图片说明', '状态']) }] };
  }

  if (kind === 'audit') {
    if (!d.audit) return { ok: false, error: '尚未执行合规审核' };
    const rows = arr(d.audit.findings).map(function (f) {
      return [f.severity, f.scope, f.type, f.title, f.detail, f.source, f.needManual ? '需人工' : '自动'];
    });
    const rules = arr(d.audit.rules).map(function (r) { return [r.name, r.detail, r.source, r.updatedAt]; });
    return { ok: true, files: [{ name: '合规审核报告-' + stamp + '.csv', mime: 'text/csv',
      data: toCsv(rows.concat([[]], [['规则', '说明', '来源', '更新时间']], rules),
        ['级别', '范围', '类型', '问题', '详情', '来源', '处理']) }] };
  }

  if (kind === 'package') {
    // 按站点打包：文案 + 关键词布局 + 图片策划 + A+ + 审核报告
    const files = [];
    const sites = siteFilter ? [p.site] : arr(d.proj.sites).length ? d.proj.sites : copies.map(function (c) { return c.site; });
    sites.forEach(function (sc) {
      const c = copies.find(function (x) { return x.site === sc; });
      if (!c) return;
      const ct = c.contents || {};
      const txt = '[标题]\n' + (ct.title || '') + '\n\n[五点]\n' +
        arr(ct.bullets).map(function (b, i) { return (i + 1) + '. ' + b; }).join('\n') +
        '\n\n[描述]\n' + (typeof ct.description === 'string' ? ct.description : '') +
        '\n\n[Search Terms]\n' + (ct.searchTerms || '') + '\n';
      files.push({ name: sc + '/Listing文案.txt', data: txt });
      const chk = gen.checkCopy({ projectId: p.projectId, site: sc });
      files.push({ name: sc + '/关键词布局.csv',
        data: toCsv(arr(chk.keywords).map(function (k) { return [k, arr(chk.covered).indexOf(k) >= 0 ? '已覆盖' : '未覆盖']; }), ['关键词', '是否覆盖']) });
    });
    if (d.fact) files.push({ name: '产品事实表.json', data: JSON.stringify(d.fact.data, null, 2) });
    if (d.points) files.push({ name: '产品卖点分析.json', data: JSON.stringify(d.points.data, null, 2) });
    if (d.images) files.push({ name: '图片策划及提示词.txt', data: arr(d.images.items).map(function (x) {
      return '【' + x.label + '】\n' + (x.visual || '') + '\n提示词：' + (x.prompt || ''); }).join('\n\n') });
    if (d.aplus) files.push({ name: 'A+模块文案.csv', data: toCsv(arr(d.aplus.modules).map(function (m) {
      return [m.title || '', m.body || '']; }), ['标题', '正文']) });
    if (d.audit) files.push({ name: '合规审核报告.csv', data: toCsv(arr(d.audit.findings).map(function (f) {
      return [f.severity, f.scope, f.type, f.title, f.detail]; }), ['级别', '范围', '类型', '问题', '详情']) });
    if (!files.length) return { ok: false, error: '没有可打包的成果，请先完成前序阶段' };
    const buf = zip(files.map(function (f) { return { name: f.name, data: f.data }; }));
    return { ok: true, files: [{ name: (d.proj.name || 'listing') + '-上架资料-' + stamp + '.zip',
      mime: 'application/zip', data: buf, base64: buf.toString('base64') }] };
  }

  return { ok: false, error: '未知导出类型：' + kind };
}

module.exports = { build, zip, toCsv };
