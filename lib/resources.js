/* 统一资源管理服务
 * 定位：结构化业务数据（产品 / 竞品 / 关键词 / 业务报表 / 数据源 / 导入记录）的唯一管理入口。
 * 纪律：
 *  - 只读真实已存在的集合，不造数据；未接入的数据源明确标「未接入」。
 *  - 产品库是主数据（products2），其它模块（竞品 / 关键词 / 知识库目录）通过 id 引用它，不复制。
 *  - 所有写操作返回 { ok, error } 且真落库；导入记录逐条留痕。
 */
'use strict';
const store = require('./store');
const U = require('./util');
const mcp = require('./mcp');
const crypto = require('crypto');

function arr(x) { return Array.isArray(x) ? x : []; }
function s(v) { return String(v === undefined || v === null ? '' : v).trim(); }
function num(v) { const n = Number(v); return isFinite(n) ? n : null; }

/* ---------------- 产品库 ---------------- */

const PRODUCT_FIELDS = [
  'name', 'brand', 'group', 'model', 'site', 'store', 'parentAsin', 'asin', 'sku',
  'attributes', 'specs', 'price', 'bsr', 'rating', 'reviews', 'owner', 'image'
];

/* 完整度：按关键字段填充率计算，不用假分数 */
function completeness(p) {
  const keys = ['name', 'brand', 'model', 'site', 'asin', 'price', 'bsr', 'rating', 'reviews', 'owner'];
  const filled = keys.filter(function (k) {
    const v = p[k];
    return v !== undefined && v !== null && String(v).trim() !== '' && v !== '—';
  });
  return { filled: filled.length, total: keys.length, pct: Math.round(filled.length / keys.length * 100), missing: keys.filter(function (k) { return filled.indexOf(k) < 0; }) };
}

function productRow(p) {
  const c = completeness(p);
  return Object.assign({}, p, { completeness: c });
}

function products(filter) {
  const st = store.load();
  let rows = arr(st.products2);
  const f = filter || {};
  const q = s(f.q).toLowerCase();
  if (q) {
    rows = rows.filter(function (p) {
      return [p.name, p.brand, p.model, p.asin, p.parentAsin, p.sku, p.group, p.site, p.owner]
        .some(function (v) { return s(v).toLowerCase().indexOf(q) >= 0; });
    });
  }
  if (f.site) rows = rows.filter(function (p) { return p.site === f.site; });
  if (f.group) rows = rows.filter(function (p) { return p.group === f.group; });
  return { ok: true, products: rows.map(productRow), total: rows.length,
    sites: Array.from(new Set(arr(st.products2).map(function (p) { return p.site; }).filter(Boolean))),
    groups: Array.from(new Set(arr(st.products2).map(function (p) { return p.group; }).filter(Boolean))) };
}

function productGet(id) {
  const st = store.load();
  const p = arr(st.products2).find(function (x) { return x.id === id || x.asin === id; });
  if (!p) return { ok: false, error: '产品不存在' };
  /* 关联知识：知识库中通过 productId / asin 关联的记录，只给引用不给副本 */
  const kb = require('./knowledge-base');
  const docs = kb.docsByProduct(p.id, p.asin);
  /* 关联竞品 */
  const comps = arr(st.competitorProducts).filter(function (c) { return c.ownAsin === p.asin; })
    .map(function (c) { return { asin: c.asin, site: c.site, groupId: c.groupId }; });
  return { ok: true, product: productRow(p), links: arr(st.productAsinLinks).filter(function (l) { return l.productId === p.id; }),
    kbDocs: docs, competitors: comps };
}

function productSave(payload) {
  const p = payload || {};
  const st = store.load();
  st.products2 = arr(st.products2);
  const name = s(p.name);
  if (!name) return { ok: false, error: '产品名称不能为空' };
  const asin = s(p.asin).toUpperCase();
  if (!asin) return { ok: false, error: '请至少填写一个子体 ASIN' };
  const id = s(p.id);
  const dup = st.products2.find(function (x) { return x.asin === asin && x.site === (s(p.site) || 'JP') && x.id !== id; });
  if (dup) return { ok: false, error: 'ASIN ' + asin + ' 在站点 ' + (s(p.site) || 'JP') + ' 已存在（' + dup.name + '）' };

  const row = {
    id: id || U.id('prd'),
    name: name,
    brand: s(p.brand),
    group: s(p.group) || '未分组',
    model: s(p.model),
    site: s(p.site) || 'JP',
    store: s(p.store),
    parentAsin: s(p.parentAsin).toUpperCase(),
    asin: asin,
    sku: s(p.sku),
    attributes: s(p.attributes),
    specs: s(p.specs),
    price: num(p.price),
    bsr: num(p.bsr),
    rating: num(p.rating),
    reviews: num(p.reviews),
    owner: s(p.owner),
    image: s(p.image),
    source: s(p.source) || '手动录入',
    updatedAt: U.now()
  };
  if (id) {
    const i = st.products2.findIndex(function (x) { return x.id === id; });
    if (i < 0) return { ok: false, error: '产品不存在' };
    row.createdAt = st.products2[i].createdAt || U.now();
    st.products2[i] = row;
  } else {
    row.createdAt = U.now();
    st.products2.unshift(row);
  }
  store.save(st);
  /* 产品库新增/修改后，知识库自动建立对应产品目录（引用，不复制） */
  try { require('./knowledge-base').ensureProductDir(row); } catch (e) {}
  return { ok: true, product: productRow(row) };
}

function productRemove(payload) {
  const id = s((payload || {}).id);
  const st = store.load();
  const i = arr(st.products2).findIndex(function (x) { return x.id === id; });
  if (i < 0) return { ok: false, error: '产品不存在' };
  const p = st.products2[i];
  st.products2.splice(i, 1);
  st.productAsinLinks = arr(st.productAsinLinks).filter(function (l) { return l.productId !== id; });
  store.save(st);
  /* 知识目录不删，只标记产品已移除，文件保留（避免误删用户资料） */
  try { require('./knowledge-base').detachProductDir(p); } catch (e) {}
  return { ok: true, removed: id, note: '产品已移除；知识库中的历史资料保留，不会被删除。' };
}

/* ---------------- 竞品库 ---------------- */

function competitors(filter) {
  const st = store.load();
  const f = filter || {};
  const q = s(f.q).toLowerCase();
  let rows = arr(st.competitorProducts).map(function (c) {
    const hist = arr(st.competitorSnapshots).filter(function (x) { return x.asin === c.asin && x.site === c.site; })
      .sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
    const last = hist[0] || {};
    return {
      id: c.id, asin: c.asin, site: c.site, title: c.title || last.title || '', brand: c.brand || '',
      ownAsin: c.ownAsin || '', groupId: c.groupId || null,
      price: last.price !== undefined ? last.price : c.price,
      bsr: last.bsr !== undefined ? last.bsr : c.bsr,
      rating: last.rating !== undefined ? last.rating : c.rating,
      reviews: last.reviews !== undefined ? last.reviews : c.reviews,
      source: last.source || c.source || '西柚 MCP',
      monitored: c.monitored !== false,
      lastSyncAt: last.at || c.lastSyncAt || null,
      historyCount: hist.length
    };
  });
  if (q) rows = rows.filter(function (c) { return [c.asin, c.title, c.brand, c.ownAsin].some(function (v) { return s(v).toLowerCase().indexOf(q) >= 0; }); });
  return { ok: true, competitors: rows, total: rows.length };
}

function competitorHistory(payload) {
  const p = payload || {};
  const st = store.load();
  const hist = arr(st.competitorSnapshots).filter(function (x) { return x.asin === s(p.asin) && (!p.site || x.site === p.site); })
    .sort(function (a, b) { return String(a.at).localeCompare(String(b.at)); });
  const promos = arr(st.competitorHistory).filter(function (x) { return x.asin === s(p.asin); });
  return { ok: true, asin: s(p.asin), history: hist, promos: promos,
    note: hist.length ? '' : '该竞品尚无采集快照；采集依赖西柚 MCP，未采集时不给历史数据。' };
}

/* ---------------- 关键词库 ---------------- */

function keywords(filter) {
  const st = store.load();
  const f = filter || {};
  const q = s(f.q).toLowerCase();
  /* 关键词来自三处真实数据：诊断覆盖 / 选品词库 / 关键词监控词库 */
  const out = [];
  arr(st.listingKeywordCoverage).forEach(function (k) {
    out.push({ id: k.id, keyword: k.keyword || k.term || '', asin: k.asin || '', site: k.site || '',
      type: '自然关键词', searchVolume: num(k.searchVolume), rank: num(k.rank), adsRank: num(k.adsRank),
      cpc: num(k.cpc), cvr: num(k.cvr), source: 'Listing 诊断' });
  });
  arr(st.selectionKeywords).forEach(function (k) {
    out.push({ id: k.id, keyword: k.keyword || k.term || '', asin: k.asin || '', site: k.site || '',
      type: k.type || 'ABA 关键词', searchVolume: num(k.searchVolume || k.searchVolumeText),
      rank: num(k.rank), adsRank: null, cpc: num(k.cpc), cvr: num(k.cvr), source: '选品词库' });
  });
  arr(st.kwKeywords).forEach(function (k) {
    out.push({ id: k.id, keyword: k.keyword || k.name || '', asin: k.asin || k.ownAsin || '', site: k.site || '',
      type: '广告关键词', searchVolume: num(k.searchVolume), rank: num(k.rank), adsRank: num(k.adsRank),
      cpc: num(k.cpc), cvr: num(k.cvr), note: k.note || '', source: '关键词监控' });
  });
  let rows = out.filter(function (k) { return k.keyword; });
  if (q) rows = rows.filter(function (k) { return (k.keyword + ' ' + k.asin).toLowerCase().indexOf(q) >= 0; });
  if (f.type) rows = rows.filter(function (k) { return k.type === f.type; });
  const byKw = {};
  rows.forEach(function (k) {
    const key = k.keyword.toLowerCase() + '|' + k.asin;
    if (!byKw[key]) byKw[key] = Object.assign({ sources: [] }, k);
    byKw[key].sources.push(k.source);
  });
  const merged = Object.keys(byKw).map(function (k) { return byKw[k]; });
  return { ok: true, keywords: merged, total: merged.length,
    types: Array.from(new Set(rows.map(function (k) { return k.type; }))),
    note: out.length ? '' : '关键词库暂无数据；可在选品、Listing 诊断或关键词监控中产生真实关键词后自动汇总。' };
}

/* ---------------- 业务报表 ---------------- */

const REPORT_TYPES = [
  { key: 'sales', name: '销售报表', hint: '订单 / 销售额 / 销量 / 退货' },
  { key: 'ads', name: '广告报表', hint: '曝光 / 点击 / 花费 / ACOS / 转化' },
  { key: 'searchTerm', name: '搜索词报表', hint: '搜索词 / 点击 / 转化 / 花费' },
  { key: 'inventory', name: 'FBA 库存报表', hint: '可售 / 在途 / 库龄 / 冗余' },
  { key: 'aba', name: 'ABA 品牌分析', hint: '搜索频率排名 / 点击份额' },
  { key: 'profit', name: '利润报表', hint: '收入 / 成本 / 毛利 / 净利润' },
  { key: 'other', name: '其他报表', hint: '自定义业务报表' }
];

function reports(filter) {
  const st = store.load();
  let rows = arr(st.businessReports);
  const f = filter || {};
  if (f.type) rows = rows.filter(function (r) { return r.type === f.type; });
  return { ok: true, reports: rows.map(function (r) {
    return { id: r.id, name: r.name, type: r.type, typeName: (REPORT_TYPES.find(function (t) { return t.key === r.type; }) || {}).name || r.type,
      site: r.site, rows: r.rows || 0, columns: arr(r.columns), importId: r.importId || null,
      createdAt: r.createdAt, note: r.note || '' };
  }), total: rows.length, types: REPORT_TYPES };
}

function importRecords(filter) {
  const st = store.load();
  let rows = arr(st.dataImports);
  const f = filter || {};
  if (f.source) rows = rows.filter(function (r) { return r.source === f.source; });
  return { ok: true, imports: rows.slice(0, 200), total: rows.length };
}

/* ---------------- 数据源状态 ---------------- */

function dataSources() {
  const st = store.load();
  const secret = store.getSecrets ? store.getSecrets() : {};
  const xiyou = mcp.tokenConfigured();
  const ds = !!(secret.deepseek && secret.deepseek.apiKey);
  const lastRun = arr(st.inspectRuns)[0];
  const lastImport = arr(st.dataImports)[0];
  const kbs = require('./knowledge-base').stats();
  /* 卖家精灵 MCP 状态从 mcp-hub 读，避免两处各记一套 */
  let ssMcp = { ready: false, toolCount: 0, personalOnly: true };
  try {
    const st2 = require('./mcp-hub').status('sellersprite');
    ssMcp = { ready: !!(st2 && st2.ready), toolCount: (st2 && st2.toolCount) || 0,
      personalOnly: !!(st2 && st2.personalOnly) };
  } catch (e) { /* 模块未就绪时按未配置处理 */ }

  const list = [
    { key: 'sellersprite', name: '卖家精灵 MCP', connected: ssMcp.ready,
      status: ssMcp.ready ? ('已连接 · ' + ssMcp.toolCount + ' 个工具') : '未配置',
      detail: ssMcp.ready
        ? '可用于选品筛选、市场分析、关键词与评论采集'
        : '在「连接中心」填写密钥后启用（选品助手的主要数据源）',
      /* MCP 的授权限制必须显示出来，不能让用户以为企业可随便用 */
      warning: ssMcp.personalOnly ? 'MCP 仅授权个人使用，企业多人使用请改用 API' : '',
      lastSyncAt: lastRun ? lastRun.at : null, lastResult: null, reason: '' },
    { key: 'xiyou', name: '西柚 MCP', connected: xiyou,
      status: xiyou ? '已连接' : '未配置',
      detail: xiyou ? 'Token 已保存，可用于价格 / BSR / 排名采集' : '在「连接中心」填写 Token 后启用',
      lastSyncAt: lastRun ? lastRun.at : null, lastResult: lastRun ? (lastRun.fail ? '部分失败' : '成功') : null,
      reason: lastRun && lastRun.fail ? (lastRun.failCount + ' 个商品采集失败') : '' },
    { key: 'spapi', name: 'Amazon SP-API', connected: false, status: '未接入',
      detail: '需卖家授权后方可读取销售 / 库存数据', lastSyncAt: null, lastResult: null, reason: '' },
    { key: 'ads', name: 'Amazon Advertising API', connected: false, status: '未接入',
      detail: '需广告账号授权；未接入时广告报表只能手工导入', lastSyncAt: null, lastResult: null, reason: '' },
    { key: 'erp', name: 'ERP', connected: false, status: '未接入', detail: '尚无 ERP 对接配置', lastSyncAt: null, lastResult: null, reason: '' },
    { key: 'csv', name: 'CSV / Excel', connected: true, status: '可用',
      detail: '可导入报表与资料，真实解析后落库', lastSyncAt: lastImport ? lastImport.at : null,
      lastResult: lastImport ? (lastImport.failed ? '部分失败' : '成功') : null,
      reason: lastImport && lastImport.failed ? (lastImport.failed + ' 行校验未通过') : '' },
    { key: 'manual', name: '手动录入', connected: true, status: '可用', detail: '产品 / 竞品信息手工维护', lastSyncAt: null, lastResult: null, reason: '' },
    { key: 'agent', name: 'Agent 提取', connected: ds, status: ds ? '可用' : '未配置模型',
      detail: ds ? '对话中提取的产品事实 / 经验可沉淀' : '需在连接中心配置大模型', lastSyncAt: null, lastResult: null, reason: '' },
    { key: 'kb', name: '知识库结构化提取', connected: kbs.docs > 0, status: kbs.docs > 0 ? '可用' : '暂无资料',
      detail: kbs.docs + ' 份资料、' + kbs.chunks + ' 个检索片段', lastSyncAt: null, lastResult: null, reason: '' }
  ];
  return { ok: true, sources: list };
}

/* ---------------- 导入：CSV / 文本表格 → 真实落库 ---------------- */

function parseDelimited(text, sep) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  const src = String(text).replace(/\r\n?/g, '\n');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(function (r) { return r.some(function (c) { return String(c).trim(); }); });
}

/* 报表导入：识别列、校验、查重，落 businessReports + dataImports */
function importReport(payload) {
  const p = payload || {};
  const type = s(p.type) || 'other';
  const name = s(p.name) || ((REPORT_TYPES.find(function (t) { return t.key === type; }) || {}).name || '业务报表');
  const raw = String(p.text || '');
  if (!raw.trim()) return { ok: false, error: '没有可导入的内容' };
  const sep = raw.indexOf('\t') >= 0 && raw.indexOf(',') < 0 ? '\t' : ',';
  const rows = parseDelimited(raw, sep);
  if (rows.length < 2) return { ok: false, error: '至少需要表头 + 1 行数据' };
  const headers = rows[0].map(function (h, i) { return s(h) || ('列' + (i + 1)); });
  const dataRows = rows.slice(1);
  const hash = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);

  const st = store.load();
  st.businessReports = arr(st.businessReports);
  st.dataImports = arr(st.dataImports);
  /* 查重：同类型 + 同内容 hash 已导入过 → 不重复存储 */
  const dup = st.businessReports.find(function (r) { return r.hash === hash && r.type === type; });
  if (dup) {
    st.dataImports.unshift({ id: U.id('imp'), at: U.now(), source: 'csv', kind: 'report', type: type,
      name: name, rows: dataRows.length, ok: 0, failed: 0, duplicate: true,
      note: '内容与已有报表「' + dup.name + '」完全一致，未重复导入', operator: s(p.operator) || '' });
    store.save(st);
    return { ok: true, duplicate: true, existingId: dup.id,
      message: '内容与已有报表「' + dup.name + '」完全一致，未重复创建。' };
  }
  const normal = dataRows.map(function (r) {
    const o = {};
    headers.forEach(function (h, i) { o[h] = s(r[i]); });
    return o;
  });
  const importId = U.id('imp');
  const rep = { id: U.id('rep'), name: name, type: type, site: s(p.site) || '',
    columns: headers, rows: normal.length, data: normal.slice(0, 2000), hash: hash,
    importId: importId, createdAt: U.now(), note: 'CSV 真实解析，列名取自表头' };
  st.businessReports.unshift(rep);
  st.dataImports.unshift({ id: importId, at: U.now(), source: 'csv', kind: 'report', type: type,
    name: name, rows: normal.length, ok: normal.length, failed: 0, duplicate: false,
    note: '已识别 ' + headers.length + ' 个字段：' + headers.slice(0, 6).join(' / ') + (headers.length > 6 ? ' 等' : ''),
    operator: s(p.operator) || '' });
  if (st.businessReports.length > 200) st.businessReports = st.businessReports.slice(0, 200);
  if (st.dataImports.length > 500) st.dataImports = st.dataImports.slice(0, 500);
  store.save(st);
  return { ok: true, report: { id: rep.id, name: rep.name, rows: rep.rows, columns: headers }, importId: importId };
}

/* 产品批量导入：表头映射到产品字段，逐行校验，失败不影响成功项 */
const IMPORT_MAP = {
  '产品名称': 'name', 'product name': 'name', 'name': 'name', '标题': 'name',
  '品牌': 'brand', 'brand': 'brand',
  '分组': 'group', '商品分组': 'group', '分组名称': 'group', 'group': 'group',
  '型号': 'model', '产品型号': 'model', 'model': 'model',
  '站点': 'site', 'site': 'site',
  '店铺': 'store', 'store': 'store',
  '父体asin': 'parentAsin', '父asin': 'parentAsin', 'parent asin': 'parentAsin',
  '子体asin': 'asin', 'asin': 'asin', '子asin': 'asin',
  'sku': 'sku',
  '产品属性': 'attributes', '属性': 'attributes',
  '核心规格': 'specs', '规格': 'specs', '参数': 'specs',
  '售价': 'price', '价格': 'price', 'price': 'price',
  'bsr': 'bsr', '评分': 'rating', 'rating': 'rating',
  '评论数': 'reviews', 'review数量': 'reviews', 'reviews': 'reviews',
  '负责人': 'owner', 'owner': 'owner'
};
function mapHeader(h) { return IMPORT_MAP[s(h).toLowerCase()] || IMPORT_MAP[s(h)] || null; }

function importProducts(payload) {
  const p = payload || {};
  const raw = String(p.text || '');
  if (!raw.trim()) return { ok: false, error: '没有可导入的内容' };
  const sep = raw.indexOf('\t') >= 0 && raw.indexOf(',') < 0 ? '\t' : ',';
  const rows = parseDelimited(raw, sep);
  if (rows.length < 2) return { ok: false, error: '至少需要表头 + 1 行数据' };
  const headers = rows[0].map(mapHeader);
  if (!headers.some(Boolean)) return { ok: false, error: '表头无法识别，请至少包含「产品名称」「子体ASIN」等列' };
  const results = [];
  let ok = 0, failed = 0;
  rows.slice(1).forEach(function (r, i) {
    const item = {};
    headers.forEach(function (k, ci) { if (k) item[k] = s(r[ci]); });
    if (!item.name && !item.asin) { results.push({ line: i + 2, ok: false, error: '缺少产品名称与 ASIN' }); failed++; return; }
    if (!item.asin) { results.push({ line: i + 2, ok: false, error: '缺少子体 ASIN' }); failed++; return; }
    const res = productSave(Object.assign({}, item, { source: 'CSV / Excel 导入' }));
    if (res.ok) { ok++; results.push({ line: i + 2, ok: true, id: res.product.id }); }
    else { failed++; results.push({ line: i + 2, ok: false, error: res.error }); }
  });
  const st = store.load();
  st.dataImports = arr(st.dataImports);
  st.dataImports.unshift({ id: U.id('imp'), at: U.now(), source: 'csv', kind: 'products',
    name: '产品批量导入', rows: rows.length - 1, ok: ok, failed: failed, duplicate: false,
    note: failed ? '失败行：' + results.filter(function (x) { return !x.ok; }).slice(0, 3)
      .map(function (x) { return '第' + x.line + '行 ' + x.error; }).join('；') : '全部导入成功',
    operator: s(p.operator) || '' });
  if (st.dataImports.length > 500) st.dataImports = st.dataImports.slice(0, 500);
  store.save(st);
  return { ok: true, imported: ok, failed: failed, results: results };
}

/* ---------------- 数据中心汇总 ---------------- */

function overview() {
  const st = store.load();
  const prods = arr(st.products2);
  const comps = arr(st.competitorProducts);
  const kw = keywords({});
  const reps = arr(st.businessReports);
  return { ok: true,
    counts: { products: prods.length, competitors: comps.length, keywords: kw.total || 0, reports: reps.length,
      imports: arr(st.dataImports).length },
    missing: prods.map(function (p) { return { name: p.name, asin: p.asin, missing: completeness(p).missing }; })
      .filter(function (x) { return x.missing.length; }).slice(0, 20)
  };
}

module.exports = {
  PRODUCT_FIELDS, REPORT_TYPES, completeness, products, productGet, productSave, productRemove,
  competitors, competitorHistory, keywords, reports, REPORT_TYPES_FULL: REPORT_TYPES,
  importRecords, dataSources, importReport, importProducts, overview, parseDelimited
};
