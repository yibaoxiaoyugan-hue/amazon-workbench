/* AI 选品与新品开发 · 数据服务层（12 个服务）
 * 真实输入：西柚 MCP / 用户上传 CSV/XLSX / 人工录入。缺数据时明确缺口，不产生随机模拟值。
 */
'use strict';
const zlib = require('zlib');
const U = require('./util');
const R = require('./selection-rules');

/* ---------- 通用解析（复用自建 CSV / XLSX 工具） ---------- */
function parseCsv(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  const s = String(text || '').replace(/^\ufeff/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell.trim()); cell = ''; }
    else if (c === '\n') { row.push(cell.trim()); if (row.some(Boolean)) rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  row.push(cell.trim()); if (row.some(Boolean)) rows.push(row);
  return rows;
}
function readZipEntries(buf) {
  const entries = {}; let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('XLSX 不是有效 ZIP 文件');
  const count = buf.readUInt32LE(eocd + 10); let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nameLen).toString('utf8');
    const lNameLen = buf.readUInt16LE(local + 26), lExtraLen = buf.readUInt16LE(local + 28);
    const raw = buf.slice(local + 30 + lNameLen + lExtraLen, local + 30 + lNameLen + lExtraLen + compSize);
    let data; try { data = method === 8 ? zlib.inflateRawSync(raw) : raw; } catch (e) { data = Buffer.alloc(0); }
    if (/\.xml$/i.test(name)) entries[name] = data.toString('utf8');
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}
function xmlText(v) { return String(v === undefined ? '' : v).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim(); }
function xlsxRows(buf) {
  const z = readZipEntries(buf);
  const ssKey = Object.keys(z).find(k => /sharedStrings\.xml$/i.test(k));
  const shared = ssKey ? (z[ssKey].match(/<si>[\s\S]*?<\/si>/g) || []).map(x => (x.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map(t => xmlText(t.replace(/^<t[^>]*>/, '').replace(/<\/t>$/, ''))).join('')) : [];
  const sheetKey = Object.keys(z).sort((a, b) => /sheet1\.xml$/i.test(a) ? -1 : /sheet1\.xml$/i.test(b) ? 1 : a.localeCompare(b))[0];
  if (!sheetKey) return { ok: false, error: 'XLSX 内未找到工作表 XML' };
  const out = [];
  (z[sheetKey].match(/<row[^>]*>[\s\S]*?<\/row>/g) || []).forEach(rowXml => {
    const cells = [];
    (rowXml.match(/<c[^>]*(\/>|>[\s\S]*?<\/c>)/g) || []).forEach(c => {
      const t = /t="s"/.test(c), v = c.match(/<v>([\s\S]*?)<\/v>/), inline = c.match(/<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>/);
      let value = v ? xmlText(v[1]) : (inline ? xmlText(inline[1]) : '');
      if (t && v) value = shared[Number(value)] || '';
      cells.push(value);
    });
    if (cells.some(Boolean)) out.push(cells);
  });
  return { ok: true, rows: out };
}
function decodeFile(p) {
  const name = String(p.name || p.filename || '');
  const content = String(p.content || '');
  if (!content) return { ok: false, error: '文件内容为空' };
  if (/\.xlsx$/i.test(name)) {
    try { return xlsxRows(Buffer.from(content, p.base64 ? 'base64' : 'utf8')); }
    catch (e) { return { ok: false, error: 'XLSX 解析失败：' + e.message }; }
  }
  return { ok: true, rows: parseCsv(p.base64 ? Buffer.from(content, 'base64').toString('utf8') : content) };
}
function toRows(head, data, mapping) {
  return data.map(function (cells) {
    const o = {};
    head.forEach(function (h, i) { o[h] = cells[i] === undefined ? '' : cells[i]; });
    const out = {};
    Object.keys(mapping).forEach(function (field) {
      const src = mapping[field];
      if (Array.isArray(src)) {
        for (let i = 0; i < src.length; i++) { if (o[src[i]] !== undefined && o[src[i]] !== '') { out[field] = o[src[i]]; break; } }
      } else out[field] = o[src];
    });
    return out;
  });
}

/* ---------- 1. CategoryResearchService：类目树、统计及历史趋势 ---------- */
const CategoryResearchService = {
  name: 'CategoryResearchService',
  fromMcp(list, site) {
    return (list || []).map(function (c) {
      return {
        categoryId: c.categoryId || null,
        categoryName: (c.categoryName && c.categoryName.original) || c.categoryName || '',
        categoryNameTranslated: (c.categoryName && c.categoryName.translated) || '',
        level: c.level || null, parentId: c.parentId || null,
        path: (c.path || []).map(function (x) { return ((x.categoryName || {}).original) || x.categoryName || ''; }),
        salesValue: R.num(c.sales && c.sales.value),
        yoyRate: R.num(c.sales && c.sales.yoy && c.sales.yoy.rate),
        momRate: R.num(c.sales && c.sales.mom && c.sales.mom.rate),
        salesRevenue: R.num(c.salesRevenue && c.salesRevenue.value),
        activeAsins: R.num(c.activePrimaryAsinCount || c.primaryAsinCount),
        newProductShare: R.num(c.newProduct && c.newProduct.primaryAsinCount && c.newProduct.primaryAsinCount.ratio),
        topPrimaryAsins: (c.topPrimaryAsins || []).map(function (t) { return t.primaryAsin; }).filter(Boolean),
        seasonType: c.seasonType || null,
        history: (c.salesTrend && c.salesTrend.trends || []).map(function (t) {
          return { date: t.localDate, sales: R.num(t.sales && t.sales.value) };
        }),
        site: site || 'US', source: 'xydc-mcp:search_market_insight_categories',
        collectedAt: U.now(), sampleNote: '榜单样本（类目洞察主类目，非全类目在售商品）'
      };
    });
  },
  fromUpload(p) {
    const parsed = decodeFile(p);
    if (!parsed.ok) return parsed;
    const head = parsed.rows.shift() || [];
    const rows = toRows(head, parsed.rows, {
      categoryId: ['categoryId', '类目ID'], categoryName: ['categoryName', '类目名称', 'category'],
      salesValue: ['sales', '月销量', 'salesValue'], salesRevenue: ['salesRevenue', '销售额'],
      returnRate: ['returnRate', '退货率'], amazonShare: ['amazonShare', '自营占比'],
      chineseSellerShare: ['chineseSellerShare', '中国卖家占比'], top3Concentration: ['top3', 'Top3占比'],
      medianPrice: ['medianPrice', '价格中位数'], lowReviewSalesShare: ['lowReviewSalesShare', '低评论销量占比'],
      yoyRate: ['yoyRate', '同比']
    });
    return { ok: true, rows: rows, source: 'upload:' + (p.name || 'file'), note: '第三方/人工录入数据，状态待核实' };
  }
};

/* ---------- 2. ProductDiscoveryService：按规则筛选产品 ---------- */
const ProductDiscoveryService = {
  name: 'ProductDiscoveryService',
  fromMcp(list, site) {
    return (list || []).map(function (p) {
      const streetDate = p.streetDate || null;
      return {
        asin: p.primaryAsin || p.asin || null, parentAsin: p.parentAsin || null,
        brand: p.brand || '', title: p.title || '', image: p.imageUrl || '',
        price: R.num(p.priceDistribution && p.priceDistribution.value),
        monthlySales: R.num(p.sales && p.sales.value),
        monthlyRevenue: R.num(p.salesRevenue && p.salesRevenue.value),
        ratings: R.num(p.ratings), reviewCount: R.num(p.ratings), stars: R.num(p.stars),
        launchDate: streetDate, ageMonths: R.monthsBetween(streetDate),
        categoryId: (p.internalCategoryTree && p.internalCategoryTree.categoryId) || null,
        category: (p.internalCategoryTree && p.internalCategoryTree.categoryName && p.internalCategoryTree.categoryName.original) || '',
        fulfillmentType: p.fulfillmentType || null,
        trafficShare: (p.traffic || []).length ? R.num(p.traffic[0].ratio) : null,
        weightKg: R.num(p.weightKg || (p.dimensions && p.dimensions.weightKg)),
        volumeCm3: R.num(p.volumeCm3 || (p.dimensions && p.dimensions.volumeCm3)),
        fbaFee: R.num(p.fbaFee),
        site: site || p.country || 'US',
        source: 'xydc-mcp:search_products', collectedAt: U.now(),
        estimationNote: '销量/销售额为西柚第三方估算，非 Amazon 官方数据'
      };
    });
  },
  fromUpload(p) {
    const parsed = decodeFile(p); if (!parsed.ok) return parsed;
    const head = parsed.rows.shift() || [];
    const rows = toRows(head, parsed.rows, {
      asin: ['ASIN', 'asin'], parentAsin: ['parentAsin', '父ASIN'], brand: ['brand', '品牌'],
      title: ['title', '标题'], image: ['image', 'imageUrl', '主图'],
      price: ['price', '价格'], monthlySales: ['sales', '月销量', 'monthlySales'],
      monthlyRevenue: ['salesRevenue', '月销售额'], ratings: ['ratings', 'reviewCount', '评论数'],
      reviewCount: ['ratings', 'reviewCount', '评论数'],
      stars: ['stars', '评分'], launchDate: ['streetDate', '上架日期', 'launchDate'],
      weightKg: ['weightKg', '实重kg'], volumeCm3: ['volumeCm3', '体积cm3'],
      fbaFee: ['fbaFee', 'FBA费用'], categoryId: ['categoryId', '类目ID'],
      formFactor: ['formFactor', '产品形态'], parentAsinGroup: ['parentAsin', '父ASIN']
    });
    return { ok: true, rows: rows, source: 'upload:' + (p.name || 'file'), note: '用户上传数据，字段状态待核实' };
  },
  filter(products, rules) { return R.runFilters(products, rules); }
};

/* ---------- 3. ProductDetailService：商品参数与图片 ---------- */
const ProductDetailService = {
  name: 'ProductDetailService',
  fromMcp(entity, site) {
    const e = entity || {};
    const dim = e.dimensions || {};
    return {
      asin: e.asin || null, title: e.title || '', brand: e.brand || '',
      image: e.bigPicUrl || e.smallPicUrl || '',
      price: R.num(e.price), currency: e.currency || '',
      stars: R.num(e.stars), ratings: R.num(e.ratings),
      launchDate: e.streetDate || e.launchDate || null,
      bullets: e.bulletPoint || [], description: e.productDescription || e.description || '',
      category: (e.internalCategoryTree && e.internalCategoryTree.categoryName && e.internalCategoryTree.categoryName.original) || '',
      lengthCm: R.num(dim.lengthCm || dim.length), widthCm: R.num(dim.widthCm || dim.width), heightCm: R.num(dim.heightCm || dim.height),
      productDimensions: dim.productDimensions || null, packageDimensions: dim.packageDimensions || null,
      weightKg: R.num(dim.weightKg || e.weightKg), fbaFee: R.num(e.fbaFee),
      site: site || e.country || 'US', url: e.amazonUrl || '',
      source: 'xydc-mcp:get_asin_info', collectedAt: U.now()
    };
  }
};

/* ---------- 4. CompetitorAnalysisService：对标产品研究 ---------- */
const CompetitorAnalysisService = {
  name: 'CompetitorAnalysisService',
  pick(position, pool, rules) { return R.pickCompetitors(position, pool, rules); },
  gaps(list) {
    const fields = ['image', 'title', 'brand', 'price', 'monthlySales', 'ratings', 'stars', 'productDimensions', 'packageDimensions', 'weightKg', 'fbaFee'];
    const arr = list || [];
    return fields.map(function (f) {
      const missing = arr.filter(function (x) { return x[f] === null || x[f] === undefined || x[f] === ''; }).length;
      return { field: f, missing: missing, status: missing ? '待补' : '完整' };
    });
  }
};

/* ---------- 5. KeywordResearchService：关键词数据处理 ---------- */
const KeywordResearchService = {
  name: 'KeywordResearchService',
  fromMcp(list, site) {
    return (list || []).map(function (k) {
      const ts = k.searchTermTrends || k.trends || [];
      const latest = ts.length ? ts[ts.length - 1] : {};
      return {
        keyword: k.searchTerm || k.keyword || '',
        searchVolume: R.num(k.searchVolume || latest.searchVolume || (k.metrics && k.metrics.searchVolume)),
        productCount: R.num(k.productCount || latest.productCount),
        competition: k.competitiveDifficulty || latest.competitiveDifficulty || null,
        intent: inferIntent(k.searchTerm || k.keyword || ''),
        source: 'xydc-mcp:find_keyword_opportunities', site: site || 'US', collectedAt: U.now()
      };
    });
  },
  fromUpload(p) {
    const parsed = decodeFile(p); if (!parsed.ok) return parsed;
    const head = parsed.rows.shift() || [];
    return { ok: true, rows: toRows(head, parsed.rows, {
      keyword: ['keyword', '关键词', 'searchTerm'], searchVolume: ['searchVolume', '搜索量'],
      productCount: ['productCount', '商品数'], competition: ['competition', '竞争难度'],
      intent: ['intent', '意图'], cpc: ['cpc', 'CPC']
    }), source: 'upload:' + (p.name || 'file') };
  }
};
function inferIntent(kw) {
  const t = String(kw || '').toLowerCase();
  if (/buy|price|cheap|deal|sale/.test(t)) return '交易意图';
  if (/for|with|replacement|compatible/.test(t)) return '场景/兼容意图';
  if (/how|best|review/.test(t)) return '认知意图';
  return '品类意图';
}

/* ---------- 6. ProfitCalculationService：利润及逆风测算 ---------- */
const ProfitCalculationService = {
  name: 'ProfitCalculationService',
  calculate(input, rules) { return R.calcProfit(input, rules); },
  headwind(base, rules) { return R.headwind(base, rules); },
  judge(base, wind, rules) { return R.judgeProfit(base, wind, rules); },
  maxPurchase(input, rules) { return R.maxPurchasePrice(input, rules); },
  batch(positions, rules) {
    return (positions || []).map(function (pos) {
      const base = R.calcProfit(pos.cost || {}, rules);
      const wind = R.headwind(base, rules);
      const verdict = R.judgeProfit(base, wind, rules);
      return Object.assign({}, pos, { profit: base, headwind: wind, verdict: verdict });
    });
  }
};

/* ---------- 7. SupplierResearchService：供应商导入、去重及比较 ---------- */
const SupplierResearchService = {
  name: 'SupplierResearchService',
  fromUpload(p) {
    const parsed = decodeFile(p); if (!parsed.ok) return parsed;
    const head = parsed.rows.shift() || [];
    const rows = toRows(head, parsed.rows, {
      name: ['name', '厂家', '供应商'], url: ['url', '商品链接', 'link'], image: ['image', '商品图片'],
      origin: ['origin', '产地'], price: ['price', '报价'], moq: ['moq', '起订量'],
      sales30d: ['sales30d', '30天销量'], repurchaseRate: ['repurchaseRate', '复购率'],
      certified: ['certified', '店铺认证'], serviceScore: ['serviceScore', '服务评分'],
      shipDays: ['shipDays', '发货时效'], dropship: ['dropship', '一件代发'],
      customization: ['customization', '定制', '改模'], products: ['products', '在售商品']
    });
    return { ok: true, rows: rows, source: 'upload:' + (p.name || 'file') };
  },
  dedupe(list) {
    const seen = {};
    return (list || []).filter(function (s) {
      const k = String(s.name || '').trim().toLowerCase() + '|' + String(s.url || '').trim().toLowerCase();
      if (seen[k]) return false; seen[k] = true; return true;
    });
  },
  rank(list) { return R.rankSuppliers(list); }
};

/* ---------- 8. ReviewAnalysisService：负面评论归类与改良分析 ---------- */
const ReviewAnalysisService = {
  name: 'ReviewAnalysisService',
  fromUpload(p) {
    const parsed = decodeFile(p); if (!parsed.ok) return parsed;
    const head = parsed.rows.shift() || [];
    return { ok: true, rows: toRows(head, parsed.rows, {
      asin: ['ASIN', 'asin'], rating: ['rating', '评分'], text: ['text', '评论原文', 'review', 'content'],
      date: ['date', '评论时间'], source: ['source', '来源']
    }), source: 'upload:' + (p.name || 'file') };
  },
  analyze(reviews, improvements) {
    return {
      summary: R.reviewSummary(reviews),
      improvements: (improvements || []).map(function (x) {
        const samples = (reviews || []).filter(function (rv) {
          const c = R.classifyIssue(rv.text || '');
          return c.group === R.classifyIssue(x.issue || '').group && c.group !== null;
        });
        return R.buildImprovement(x, samples);
      })
    };
  }
};

/* ---------- 9. ComplianceChecklistService：合规初筛与人工复核记录 ---------- */
const ComplianceChecklistService = {
  name: 'ComplianceChecklistService',
  create(category, country) { return R.complianceChecklist(category, country); },
  level(checks) { return R.complianceLevel(checks); },
  officialLinks(country) {
    const c = String(country || 'US').toUpperCase();
    const base = c === 'US' ? 'uspto.gov' : (c === 'UK' ? 'gov.uk' : 'europa.eu');
    return [
      { type: '专利检索', url: 'https://patents.google.com/?country=' + c, note: 'Google Patents 公开检索入口（官方数据需人工复核）' },
      { type: '商标检索', url: 'https://' + base, note: '官方商标检索入口，需人工复核' }
    ];
  },
  disclaimer: '本项仅为初步筛查，不替代专业法律意见；高风险事项需要专业人员复核。'
};

/* ---------- 10. ProductPRDService：内部 PRD、打样检查表及工厂规格书 ---------- */
const PRD_SECTIONS = ['产品定位', '核心卖点和用户痛点', '产品规格', '到岸成本上限', '验收标准', '合规要求', '变体规划', '交付节点'];
const REQUIRED_CHECKS = [
  { id: 'patent_receipt', label: '专利核查回执（必需）', required: true },
  { id: 'sample_approved', label: '打样检验通过', required: true },
  { id: 'spec_confirmed', label: '工厂规格书已确认', required: true }
];
const ProductPRDService = {
  name: 'ProductPRDService',
  sections: PRD_SECTIONS,
  generate(position, task, rules) {
    const verdict = position.verdict || {};
    const sections = {};
    PRD_SECTIONS.forEach(function (s) { sections[s] = { content: '', source: '', editable: true }; });
    sections['产品定位'].content = position.name || '';
    sections['产品定位'].source = '第3步 产品定位（' + (task.id || '') + '）';
    sections['核心卖点和用户痛点'].source = '第6步 差评改良分析';
    sections['产品规格'].content = JSON.stringify(position.cost || {});
    sections['产品规格'].source = '第4步 对标商品参数 / 第5步 利润测算输入';
    sections['到岸成本上限'].content = R.maxPurchasePrice(position.cost || {}, rules) === null ? '待补' : String(R.maxPurchasePrice(position.cost || {}, rules));
    sections['到岸成本上限'].source = '第5步 利润公式反推（内部信息，不进工厂版）';
    sections['验收标准'].source = '第6步 四格表验收标准';
    sections['合规要求'].source = '第7步 合规初筛';
    sections['变体规划'].source = '第4步 对标商品变体';
    sections['交付节点'].content = '待运营团队填写';
    return { id: U.id('prd'), taskId: task.id, positionKey: position.key, version: 1,
      status: '草稿', sections: sections, createdAt: U.now(), updatedAt: U.now(),
      trace: { taskId: task.id, positionKey: position.key, rulesVersion: (rules && rules.version) || R.RULES_VERSION } };
  },
  checklist(prd) {
    return { id: U.id('chk'), prdId: prd.id, taskId: prd.taskId, items: REQUIRED_CHECKS.map(function (c) {
      return Object.assign({}, c, { done: false, owner: '', dueDate: '', attachment: '', note: '' });
    }), canBatchProduce: false, createdAt: U.now() };
  },
  updateChecklist(checklist) {
    const required = checklist.items.filter(function (i) { return i.required; });
    checklist.canBatchProduce = required.every(function (i) { return i.done && i.attachment; });
    checklist.status = checklist.canBatchProduce ? '可批量生产（待人工确认）' : '必要检查未完成';
    return checklist;
  },
  factorySpec(prd, approver) {
    const spec = R.buildFactorySpec(prd.sections ? Object.keys(prd.sections).reduce(function (o, k) {
      o[k] = prd.sections[k].content; return o;
    }, {}) : prd);
    const scan = R.scanSensitive(JSON.stringify(spec));
    return { spec: spec, sensitiveScan: scan, approvedBy: approver || null,
      approved: false, note: scan.ok ? '需人工预览并批准后方可导出' : '敏感信息检查未通过，禁止导出' };
  },
  approveFactorySpec(result, approver) {
    if (!result.sensitiveScan.ok) return { ok: false, error: '敏感信息检查未通过：' + result.sensitiveScan.leaks.join('、') };
    if (!approver) return { ok: false, error: '需要人工批准人' };
    result.approved = true; result.approvedBy = approver; result.approvedAt = U.now();
    return { ok: true, result: result };
  }
};

/* ---------- 11. SelectionTaskService：任务管理与断点恢复 ---------- */
const SelectionTaskService = {
  name: 'SelectionTaskService',
  create(p) { return require('./selection-tasks').newTask(p); },
  resume(task) { return require('./selection-tasks').resumePoint(task); },
  status(task) {
    const counts = {};
    require('./selection-tasks').STEPS.forEach(function (s) { counts[s.key] = task.stepStatus[s.key] || '未开始'; });
    return { current: task.currentStep, counts: counts, progress: Object.keys(counts).filter(function (k) { return counts[k] === '已完成' || counts[k] === '待人工确认'; }).length };
  }
};

/* ---------- 12. ExportService：按需导出 ---------- */
function csvCell(v) { return '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"'; }
function toCsv(head, rows) { return [head.map(csvCell).join(',')].concat(rows.map(function (r) { return r.map(csvCell).join(','); })).join('\n'); }
const ExportService = {
  name: 'ExportService',
  products(rows) {
    return toCsv(['ASIN', '父ASIN', '站点', '品牌', '标题', '价格', '月销量', '月销售额', '评分', '评论数', '上架日期', '命中规则', '入选理由'],
      (rows || []).map(function (p) { return [p.asin, p.parentAsin, p.site, p.brand, p.title, p.price, p.monthlySales, p.monthlyRevenue, p.stars, p.ratings, p.launchDate, (p.hits || []).join('/'), (p.reasons || []).join('；')]; }));
  },
  competitors(rows) {
    return toCsv(['ASIN', '标题', '品牌', '价格', '月销量', '评论数', '评分', '商品尺寸', '包装尺寸', '实重', 'FBA费用', '选入原因'],
      (rows || []).map(function (p) { return [p.asin, p.title, p.brand, p.price, p.monthlySales, p.ratings, p.stars, p.productDimensions || p.dimensionsCm, p.packageDimensions, p.weightKg, p.fbaFee, p.selectedReason]; }));
  },
  profit(rows) {
    return toCsv(['定位', '目标售价', '采购价', 'FBA费用', '头程', '佣金', '广告占比', '退货率', '广告前毛利', '广告前毛利率', '保本广告占比', '判定'],
      (rows || []).map(function (p) { const x = p.profit || {}; return [p.name, x.price, x.purchasePrice, x.fbaFee, x.firstMile, x.commission, x.adRatio, x.returnRate, x.preAdProfit, x.preAdMargin, x.breakevenAdRatio, (p.verdict || {}).verdict || x.status]; }));
  },
  html(task) {
    const esc = function (v) { return String(v === null || v === undefined ? '' : v).replace(/[&<>]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]; }); };
    const rows = function (head, arr) { return '<table><thead><tr>' + head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      arr.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>'; };
    const steps = require('./selection-tasks').STEPS.map(function (s) {
      return '<li>' + s.code + ' ' + esc(s.name) + '：' + esc((task.stepStatus || {})[s.key] || '未开始') + '</li>';
    }).join('');
    return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>' + esc(task.name) + ' · AI 选品报告</title>' +
      '<style>body{font-family:"PingFang SC","Microsoft YaHei",Arial,sans-serif;color:#1E2233;max-width:1100px;margin:0 auto;padding:24px;font-size:13px}h1{font-size:20px}h2{font-size:15px;color:#625BE8;border-bottom:1px solid #ECEEF6;padding-bottom:6px}table{width:100%;border-collapse:collapse;margin:10px 0;font-size:12px}th,td{border:1px solid #ECEEF6;padding:6px 8px;text-align:left}th{background:#F7F8FC}.muted{color:#9BA2B5;font-size:11px}</style></head><body>' +
      '<h1>' + esc(task.name) + '</h1><p class="muted">亚马逊ai智能工作台 羊帆出海 · AI 选品与新品开发</p>' +
      '<h2>任务状态</h2><ul>' + steps + '</ul>' +
      '<h2>规则摘要</h2><p>' + esc(JSON.stringify(R.ruleSummary(task.rules || {}), null, 1)) + '</p>' +
      '<h2>类目筛选</h2>' + rows(['类目', '判定', '原因', '风险'], (task.categoryRows || []).map(function (c) { return [c.categoryName, c.verdict, (c.reasons || []).join('；'), (c.risks || []).join('；')]; })) +
      '<h2>利润测算</h2>' + rows(['定位', '毛利率', '保本广告占比', '判定'], (task.positions || []).map(function (p) { const x = p.profit || {}; return [p.name, x.preAdMargin, x.breakevenAdRatio, (p.verdict || {}).verdict]; })) +
      '<p class="muted">数据来源：' + esc((task.dataSources || []).map(function (d) { return d.name || d.type; }).join('、') || '任务内真实数据') +
      ' · 分析规则版本：' + esc(R.RULES_VERSION) + ' · 时间范围：' + esc((task.rules || {}).period || '近30天/最新完整月') +
      ' · 生成日期：' + esc(U.now().slice(0, 10)) + '</p></body></html>';
  }
};

module.exports = {
  parseCsv, decodeFile, toRows, inferIntent,
  CategoryResearchService, ProductDiscoveryService, ProductDetailService, CompetitorAnalysisService,
  KeywordResearchService, ProfitCalculationService, SupplierResearchService, ReviewAnalysisService,
  ComplianceChecklistService, ProductPRDService, SelectionTaskService, ExportService
};
