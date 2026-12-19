/* AI Listing 诊断：自建数据工具层（10 个真实可调用服务）
 * 每个服务具备参数校验、数据处理、结构化响应、来源记录、异常处理。
 * 零外部依赖：CSV 自研解析；XLSX 用 zlib 解 OOXML，不引入评分体系。
 */
'use strict';
const zlib = require('zlib');
const U = require('./util');
const diag = require('./listing-diagnosis');

const SOURCE_KEYS = ['listing', 'business', 'searchTerms', 'mcp', 'aba', 'reviews', 'facts'];
const SOURCE_LABELS = {
  listing: 'A · 商品 Listing 数据', business: 'B · Amazon Business Reports',
  searchTerms: 'C · SP 搜索词报告', mcp: 'D · 西柚 MCP', aba: 'E · Amazon Brand Analytics',
  reviews: 'F · 评论/Q&A/退货原因', facts: 'G · 产品事实资料'
};

/* ---------- 通用解析 ---------- */
function parseCsv(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  const s = String(text || '').replace(/^\ufeff/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell.trim()); cell = ''; }
    else if (c === '\n') { row.push(cell.trim()); if (row.some(Boolean)) rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  row.push(cell.trim()); if (row.some(Boolean)) rows.push(row);
  return rows;
}
function findHeader(rows, keys) {
  for (let i = 0; i < rows.length; i++) {
    const line = rows[i].map(function (x) { return diag.norm(x); }).join(' ');
    if (keys.every(function (k) { return line.indexOf(diag.norm(k)) >= 0; })) return i;
  }
  return -1;
}

/* 极简 XLSX 读取：ZIP central directory + inflateRaw + sharedStrings/sheet1 */
function readZipEntries(buf) {
  const entries = {};
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('XLSX 不是有效 ZIP 文件');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nameLen).toString('utf8');
    const lNameLen = buf.readUInt16LE(local + 26), lExtraLen = buf.readUInt16LE(local + 28);
    const start = local + 30 + lNameLen + lExtraLen;
    const raw = buf.slice(start, start + compSize);
    let data;
    try { data = method === 8 ? zlib.inflateRawSync(raw) : raw; } catch (e) { data = Buffer.alloc(0); }
    if (/\.xml$/i.test(name)) entries[name] = data.toString('utf8');
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}
function xmlText(v) {
  return String(v === undefined ? '' : v)
    .replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
}
function xlsxRows(buf) {
  const z = readZipEntries(buf);
  const ssKey = Object.keys(z).find(function (k) { return /sharedStrings\.xml$/i.test(k); });
  const shared = ssKey ? (z[ssKey].match(/<si>[\s\S]*?<\/si>/g) || []).map(function (x) {
    return (x.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map(function (t) { return xmlText(t.replace(/^<t[^>]*>/, '').replace(/<\/t>$/, '')); }).join('');
  }) : [];
  const sheetKey = Object.keys(z).sort(function (a, b) { return /sheet1\.xml$/i.test(a) ? -1 : /sheet1\.xml$/i.test(b) ? 1 : a.localeCompare(b); })[0];
  if (!sheetKey) return { ok: false, error: 'XLSX 内未找到工作表 XML' };
  const xml = z[sheetKey];
  const out = [];
  (xml.match(/<row[^>]*>[\s\S]*?<\/row>/g) || []).forEach(function (rowXml) {
    const cells = [];
    (rowXml.match(/<c[^>]*(\/>|>[\s\S]*?<\/c>)/g) || []).forEach(function (c) {
      const t = /t="s"/.test(c), v = c.match(/<v>([\s\S]*?)<\/v>/);
      const inline = c.match(/<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>/);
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
  const text = p.base64 ? Buffer.from(content, 'base64').toString('utf8') : content;
  return { ok: true, rows: parseCsv(text) };
}
function colIndex(head, names) {
  return head.findIndex(function (x) { return names.some(function (n) { return x.indexOf(diag.norm(n)) >= 0; }); });
}
function numCell(v) {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v).replace(/[,\s]/g, '');
  if (/%/.test(s)) return U.num(s.replace('%', '')) === null ? null : U.num(s.replace('%', '')) / 100;
  return U.num(s);
}

/* ---------- 1. ListingDataService ---------- */
const ListingDataService = {
  name: 'ListingDataService',
  normalize(input) {
    if (!input || !input.asin) return { ok: false, error: '缺少 ASIN' };
    const s = input.snapshot || input;
    const out = {
      asin: String(input.asin).toUpperCase(), site: String(input.site || 'US').toUpperCase(),
      title: s.title || '', bullets: (s.bullets || []).filter(Boolean), description: s.description || '',
      highlight: s.highlight || '', searchTerms: s.searchTerms, price: U.num(s.price), currency: s.currency || '',
      brand: s.brand || '', category: s.category || '', parentAsin: s.parentAsin || null,
      childAsins: s.childAsins || [], sku: s.sku || '', color: s.color || null, size: s.size || null,
      images: s.images || [], aplus: s.aplus || { available: undefined, modules: 0, items: [] },
      attributes: s.attributes || {}, variationTheme: s.variationTheme || null,
      listingStatus: s.listingStatus || null, browseNode: s.browseNode || null,
      url: s.url || '', collectedAt: U.now(), source: s.source || '人工录入'
    };
    return { ok: true, data: out };
  },
  validate(s) {
    const missing = [];
    if (!s.title) missing.push('Title');
    if (!(s.bullets || []).length) missing.push('Bullet Points');
    if (!s.category) missing.push('Category');
    return { ok: true, missing, fieldCount: Object.keys(s).length };
  }
};

/* ---------- 2. SalesTrafficService ---------- */
const SalesTrafficService = {
  name: 'SalesTrafficService',
  parse(input) {
    const d = decodeFile(input);
    if (!d.ok) return d;
    const prev = input.previousContent
      ? decodeFile({ name: input.previousName || '前期数据.csv', content: input.previousContent, base64: !!input.previousBase64 })
      : null;
    if (prev && !prev.ok) return { ok: false, error: '前期数据解析失败：' + prev.error };
    const r = diag.parseFunnelFromRows(d.rows, prev && prev.rows);
    if (!r.ok) return r;
    return { ok: true, fieldCount: r.fieldCount, dateRange: r.dateRange,
      splitReason: r.splitReason, hasTwoPeriods: r.hasTwoPeriods,
      current: r.current, previous: r.previous };
  }
};

/* ---------- 3. AdsSearchTermService ---------- */
const AdsSearchTermService = {
  name: 'AdsSearchTermService',
  // ASIN 归属：只有报表含 ASIN 列，或用户提供可靠映射，才归属到该 ASIN
  parse(input) {
    const d = decodeFile(input);
    if (!d.ok) return d;
    const rows = d.rows, h = findHeader(rows, ['search term', 'clicks']);
    if (h < 0) return { ok: false, error: '未识别 SP Search Term Report 表头（需包含 Search Term 与 Clicks）' };
    const head = rows[h].map(diag.norm);
    const ti = colIndex(head, ['search term', 'customer search term', 'search terms']);
    const oi = colIndex(head, ['orders', 'purchases']), ki = colIndex(head, ['clicks']),
      ii = colIndex(head, ['impressions']), spi = colIndex(head, ['spend', 'cost']),
      si = colIndex(head, ['sales', 'revenue']), ai = colIndex(head, ['advertised asin', 'asin']);
    const map = input.asinMap || {};
    const list = [], unattributed = [];
    for (let i = h + 1; i < rows.length; i++) {
      const r = rows[i], keyword = r[ti]; if (!keyword) continue;
      const clicks = numCell(r[ki]) || 0, orders = numCell(r[oi]) || 0,
        impressions = numCell(r[ii]), spend = numCell(r[spi]), sales = numCell(r[si]);
      const declaredAsin = ai >= 0 ? String(r[ai] || '').toUpperCase() : null;
      const mapped = map[keyword] || null;
      const asin = declaredAsin || mapped || null;
      const rec = { keyword, adOrders: orders, clicks, impressions, spend, sales,
        ctr: impressions ? U.round(clicks / impressions, 4) : null,
        cpc: clicks ? U.round((spend || 0) / clicks, 2) : null,
        cvr: clicks ? U.round(orders / clicks, 4) : null,
        acos: sales ? U.round((spend || 0) / sales, 4) : null,
        asin, attribution: asin ? (declaredAsin ? '报表内 ASIN 列' : '人工映射表') : '未确认归属',
        source: '人工导入 SP Search Term Report', status: diag.STATUS.MANUAL };
      if (asin) list.push(rec); else unattributed.push(rec);
    }
    if (!list.length && !unattributed.length) return { ok: false, error: '没有可解析的搜索词数据行' };
    return { ok: true, fieldCount: head.filter(Boolean).length, list, unattributed,
      attributionNote: unattributed.length ? unattributed.length + ' 条搜索词未确认 ASIN 归属，未计入任何 ASIN 的诊断' : '全部搜索词已确认 ASIN 归属' };
  }
};

/* ---------- 4. KeywordCoverageService ---------- */
const INTENT_CLUSTERS = ['核心品类词', '功能词', '属性词', '使用场景词', '竞品相关词', '长尾购买词'];
const KeywordCoverageService = {
  name: 'KeywordCoverageService',
  cluster(keyword, explicit) {
    if (explicit && INTENT_CLUSTERS.indexOf(explicit) >= 0) return explicit;
    const k = diag.norm(keyword);
    // 顺序：功能词 → 属性词 → 核心品类词 → 场景词 → 长尾。
    // 品类名词优先于场景修饰词，避免 shower caddy 被误判为场景词。
    if (/no drill|drill free|adhesive|install|retractable|免打孔|安装/.test(k)) return '功能词';
    if (/rust|steel|stainless|black|304|matte|材质|不锈钢|颜色/.test(k)) return '属性词';
    if (/\b(caddy|shelf|rack|organizer|holder|basket|power bank|charger|caddy)\b/.test(k)) return '核心品类词';
    if (/bathroom|shower|kitchen|corner|场景|usage/.test(k)) return '使用场景词';
    if (/buy|cheap|best|price|for|with|purchase/.test(k)) return '长尾购买词';
    if (k.split(' ').length >= 4) return '长尾购买词';
    return '核心品类词';
  },
  matrix(keywords, snapshot, indexChecks) {
    const checks = indexChecks || [];
    return (keywords || []).map(function (k) {
      const kw = k.keyword || '';
      const idx = checks.find(function (x) { return diag.norm(x.keyword) === diag.norm(kw); });
      const title = diag.phraseIn(snapshot && snapshot.title, kw);
      const bullets = diag.phraseIn((snapshot && snapshot.bullets || []).join(' '), kw);
      const backend = diag.phraseIn(snapshot && snapshot.searchTerms, kw);
      const aplus = diag.phraseIn((snapshot && snapshot.aplus && snapshot.aplus.items || []).join(' '), kw);
      const covered = [title, bullets, backend, aplus].filter(Boolean).length;
      return { keyword: kw, adOrders: k.adOrders === undefined ? null : k.adOrders,
        clicks: k.clicks === undefined ? null : k.clicks, cvr: k.cvr === undefined ? null : k.cvr,
        intent: KeywordCoverageService.cluster(kw, k.intent),
        title, bullets, backend, aplus,
        coverage: covered >= 3 ? '完整' : covered >= 1 ? '部分' : '未覆盖',
        indexed: idx ? idx.result : '未验证',
        verificationMethod: idx ? idx.method : null, checkedAt: idx ? idx.at : null,
        relevance: k.relevance || '中', suggestion: k.suggestion || '' };
    });
  }
};

/* ---------- 5. IndexVerificationService ---------- */
const IndexVerificationService = {
  name: 'IndexVerificationService',
  add(checks, input) {
    if (!input || !input.keyword) return { ok: false, error: '缺少关键词' };
    if (!input.method) return { ok: false, error: '缺少验证方式' };
    if (['已直接验证', '仅有间接证据', '未验证', '验证失败'].indexOf(input.result) < 0)
      return { ok: false, error: 'result 必须为 已直接验证/仅有间接证据/未验证/验证失败' };
    const row = { id: U.id('idx'), keyword: String(input.keyword), method: String(input.method),
      result: input.result, evidence: input.evidence || '', at: U.now() };
    return { ok: true, data: row, checks: [row].concat(checks || []) };
  }
};

/* ---------- 6. CompetitorResearchService ---------- */
const CompetitorResearchService = {
  name: 'CompetitorResearchService',
  fromState(state, asin, site) {
    const groups = (state && state.competitorGroups) || [];
    const rels = (state && state.competitorRelations) || [];
    const prods = (state && state.competitorProducts) || [];
    const groupsHit = groups.filter(function (g) { return g.ownedAsin === asin && (!site || g.site === site); });
    const ids = groupsHit.map(function (g) { return g.id; });
    const list = rels.filter(function (r) { return ids.indexOf(r.groupId) >= 0; }).map(function (r) {
      const p = prods.find(function (x) { return x.asin === r.asin && x.site === r.site; }) || {};
      return { asin: r.asin, site: r.site, name: r.name, title: p.title || '', price: p.price || null,
        stars: p.stars || null, ratings: p.ratings || null, source: '竞品对标中心（真实采集）' };
    });
    return { ok: true, count: list.length, list, note: list.length ? '' : '竞品对标中心暂无该 ASIN 的真实竞品数据' };
  }
};

/* ---------- 7. ReviewInsightService ---------- */
const ReviewInsightService = {
  name: 'ReviewInsightService',
  parse(input) {
    const d = decodeFile(input);
    if (!d.ok) return d;
    const rows = d.rows;
    if (!rows.length) return { ok: false, error: '评论数据为空' };
    const head = rows[0].map(diag.norm);
    const ti = colIndex(head, ['review text', 'content', 'body', 'review', '原文']);
    const ri = colIndex(head, ['rating', 'stars', '星级']);
    const di = colIndex(head, ['date', '日期']);
    const body = ti >= 0 ? rows.slice(1) : rows;
    const THEMES = [
      { theme: '生锈/材质', re: /rust|corro|stain|材质|生锈/i },
      { theme: '打孔/安装', re: /drill|install|adhesive|打孔|安装/i },
      { theme: '尺寸/兼容', re: /size|fit|compatible|dimension|尺寸|兼容/i },
      { theme: '承重', re: /weight|hold|load|fall|承重|掉落/i },
      { theme: '包装/配件', re: /package|missing|accessor|包装|配件/i }
    ];
    const themes = THEMES.map(function (t) { return { theme: t.theme, re: t.re, count: 0, quotes: [] }; });
    let n = 0;
    body.forEach(function (r, i) {
      const text = ti >= 0 ? r[ti] : r[0]; if (!text) return;
      n++;
      themes.forEach(function (t, j) {
        if (t.re.test(String(text))) {
          t.count++;
          if (t.quotes.length < 3) t.quotes.push({ index: i + 1, text: String(text).slice(0, 220),
            rating: ri >= 0 ? r[ri] : null, date: di >= 0 ? r[di] : null });
        }
      });
    });
    const objections = themes.filter(function (t) { return t.count > 0; })
      .sort(function (a, b) { return b.count - a.count; }).map(function (t) {
        return { theme: t.theme, mentions: t.count, sampleSize: n, evidence: t.quotes,
          inference: '评论主题频次，来自 imported 文本，不代表全量买家', status: diag.STATUS.MANUAL };
      });
    return { ok: true, sampleSize: n, objections, note: n < 10 ? '样本量小于 10，结论仅作趋势参考' : '' };
  }
};

/* ---------- 8. CatalogHealthService ---------- */
const CatalogHealthService = {
  name: 'CatalogHealthService',
  ITEMS: ['Parent-Child 关系', 'Variation Theme', 'Browse Node', 'Item Type', 'Required Attributes',
    'Suppressed Status', 'Stranded Status', 'Inactive Status', 'Buy Box', 'In-stock',
    'Delivery Promise', 'Cross-variation Consistency'],
  check(task) {
    const s = (task && task.snapshot) || {};
    const src = task && task.sources || [];
    const has = function (v) { return v !== undefined && v !== null && v !== ''; };
    const row = function (item, val, detail, evidenceLevel) {
      return { item, status: has(val) ? (val === true ? '正常' : val === false ? '异常' : '需要人工确认') : '未检查',
        detail: has(val) ? String(val) : (detail || '公开数据不可获取，需后台或授权接口'),
        source: evidenceLevel || 'Listing 快照' };
    };
    return [
      row('Parent-Child 关系', s.parentAsin ? true : null, '需后台确认父子体'),
      row('Variation Theme', s.variationTheme, '需后台确认变体主题'),
      row('Browse Node', s.browseNode, '需后台确认节点'),
      row('Item Type', s.itemType || s.category, '需后台确认 Item Type'),
      row('Required Attributes', (task.content && task.content.missing || []).length ? false : (s.category ? '需要人工确认' : null), '依类目必填属性核对'),
      row('Suppressed Status', s.suppressed, '需后台检查是否被压制', '卖家后台'),
      row('Stranded Status', s.stranded, '需后台检查 Stranded 状态', '卖家后台'),
      row('Inactive Status', s.inactive, '需后台检查 Inactive 状态', '卖家后台'),
      row('Buy Box', (task.funnel && task.funnel.rows || []).find(function (r) { return r.label === 'Buy Box Percentage'; }),
        '需 Business Reports 或后台确认', 'Business Reports'),
      row('In-stock', s.inStock, '需后台库存确认', '卖家后台'),
      row('Delivery Promise', s.deliveryPromise, '需按配送邮编核对', '商品页/后台'),
      row('Cross-variation Consistency', (s.childAsins || []).length > 1 ? '需要人工确认' : null, '需核对变体间标题/图片/属性一致性')
    ];
  }
};

/* ---------- 9. ListingOptimizationService ---------- */
const ListingOptimizationService = {
  name: 'ListingOptimizationService',
  // 约 75 字符是优化策略，不是类目统一限制；类目规则未知时标注待复核
  rewrite(task) {
    const s = task.snapshot || {}, kw = task.keywords || [], cov = task.keywordCoverage || [];
    const facts = [s.title, (s.bullets || []).join(' '), s.description].filter(Boolean).join(' ');
    const gaps = cov.filter(function (c) { return (c.adOrders || 0) > 0 && c.coverage === '未覆盖' && diag.phraseIn(facts, c.keyword); });
    const top = gaps[0] || kw.find(function (k) { return (k.adOrders || 0) > 0 && !k.title && diag.phraseIn(facts, k.keyword); });
    const original = s.title || '';
    let proposed = original, reason = '未发现足以支持改写的证据，默认保留原标题。', evidence = [];
    if (top) {
      const candidate = (top.keyword + ' ' + original).trim();
      proposed = candidate.length <= 200 ? candidate : original;
      reason = '关键词「' + top.keyword + '」有真实广告订单且当前产品资料支持；建议前置核心词，保留品牌与品类。约 75 字符为策略目标，具体类目限制待复核。';
      evidence = [top.keyword + ' 广告订单 ' + top.adOrders];
    }
    const bulletOriginal = s.bullets || [];
    const bullets = bulletOriginal.map(function (b, i) {
      const hit = gaps.find(function (g) { return !diag.phraseIn(b, g.keyword) && (g.intent === '功能词' || g.intent === '属性词'); });
      return { index: i + 1, original: b,
        proposed: hit ? (hit.keyword.toUpperCase() + ': ' + b) : b,
        reason: hit ? '补充高相关未覆盖词，且当前资料支持该表达。' : '未发现可证实的新增事实，保留原文。',
        buyerConcern: i === 0 ? '核心价值' : i === 1 ? '功能或材质' : i === 2 ? '规格或兼容' : i === 3 ? '场景和操作' : '包装或注意事项',
        factId: hit ? '当前 Listing 原文' : '—', keywordChanges: hit ? [hit.keyword] : [],
        riskCheck: '未引入未经证实的性能声明', status: hit ? '待审核' : '无需修改' };
    });
    // Highlight 仅当站点/类目支持 title_differentiation 才建议约 100 字符
    const highlightSupported = s.highlightSupported === true;
    let highlight = { original: s.highlight || '', proposed: s.highlight || '', status: '未检查',
      note: 'title_differentiation 字段支持情况未提供，不能假设所有类目都有 Highlight' };
    if (highlightSupported) {
      const parts = [s.material, s.weightCapacity].filter(Boolean).join(', ');
      highlight = { original: s.highlight || '', proposed: parts || s.highlight || '', status: parts ? '待审核' : '数据不足',
        bytes: diag.utf8Bytes(parts || s.highlight || ''), note: '约 100 字符为目标；已按支持字段生成' };
    }
    const stOriginal = s.searchTerms || '';
    const dup = [];
    const titleTokens = diag.tokens(original);
    titleTokens.forEach(function (t) { if (t.length > 3 && dup.indexOf(t) < 0 && (original.match(new RegExp('\\b' + t + '\\b', 'gi')) || []).length > 2) dup.push(t); });
    const extra = gaps.map(function (g) { return g.keyword; }).slice(0, 8);
    const stProposed = [stOriginal].concat(extra).filter(Boolean).join(' ').replace(/\s+/g, ' ');
    return { title: { field: '标题', original, proposed, originalChars: original.length, proposedChars: proposed.length,
      reason, evidence, keywordChanges: top ? [top.keyword] : [], status: proposed === original ? '无需修改' : '待审核',
      rule: '品牌+品类词+核心卖点；同词原则上≤2次；约75字符为策略目标，类目规则待复核' },
      highlight, bullets,
      aplus: { original: (s.aplus && s.aplus.items || []).join('\n'), proposed: '',
        status: s.aplus && s.aplus.available === true ? '待补充' : '数据不足',
        note: s.aplus && s.aplus.available === true ? 'A+ 模块需提供原文才能逐行改写' : '未提供 A+ 资料，不做虚构分析' },
      searchTerms: { field: '后台 Search Terms', original: stOriginal, proposed: stProposed,
        originalBytes: diag.utf8Bytes(stOriginal), proposedBytes: diag.utf8Bytes(stProposed),
        duplicates: dup, deletedReason: dup.length ? '前台已重复出现的词根，后台不再重复' : '无',
        uncovered: extra, status: stOriginal ? '待审核' : '未获取',
        note: '按 UTF-8 字节计算；当前站点长度与格式需运营在 Seller Central 核验' } };
  }
};

/* ---------- 10. ReportExportService ---------- */
function esc(v) { return String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, function (c) {
  return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
function tbl(head, rows) {
  return '<table><thead><tr>' + head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
    (rows.length ? rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('')
      : '<tr><td colspan="' + head.length + '">无数据</td></tr>') + '</tbody></table>';
}
const ReportExportService = {
  name: 'ReportExportService',
  html(task) {
    const t = task || {}, s = t.snapshot || {}, f = t.funnel || {};
    const escHtml = esc;
    const css = 'body{font-family:-apple-system,"Segoe UI",Arial,"Microsoft YaHei",sans-serif;color:#242333;background:#f5f5fa;margin:0;padding:28px}' +
      '.wrap{max-width:1080px;margin:auto;background:#fff;border-radius:14px;padding:32px 38px;box-shadow:0 6px 24px rgba(60,50,120,.08)}' +
      'h1{font-size:22px}h2{font-size:17px;border-left:4px solid #7872f6;padding-left:10px;margin-top:32px}' +
      'table{width:100%;border-collapse:collapse;font-size:12px;margin:12px 0}th,td{border:1px solid #e6e5f0;padding:7px 9px;text-align:left}' +
      'th{background:#f3f2fd}pre{white-space:pre-wrap;word-break:break-word;background:#faf9ff;padding:12px;border-radius:8px;font-size:12px}' +
      '.card{background:#faf9ff;border:1px solid #e6e5f0;border-radius:10px;padding:14px;margin:10px 0}.muted{color:#777}';
    const out = [];
    out.push('<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>Listing 诊断报告 ' + escHtml(t.asin) + '</title><style>' + css + '</style></head><body><div class="wrap">');
    out.push('<h1>Amazon AI Listing 诊断报告</h1><p class="muted">ASIN ' + escHtml(t.asin) + ' · 站点 ' + escHtml(t.site) +
      ' · 模式 ' + escHtml(t.mode === 'demo' ? '演示数据' : '真实数据') + ' · 生成 ' + escHtml(t.updatedAt) + '</p>');
    out.push('<h2>第一章 · 报告头与任务配置</h2>' + tbl(['项目', '值'], [
      ['商品', s.title || '未获取'], ['Parent ASIN', s.parentAsin || '未获取'], ['Child ASIN', t.asin],
      ['SKU', s.sku || '未获取'], ['类目', s.category || '未获取'], ['Browse Node', s.browseNode || '未获取'],
      ['分析周期', (t.dateRange || {}).start + ' ~ ' + (t.dateRange || {}).end],
      ['对比周期', (t.dateRange || {}).compareStart + ' ~ ' + (t.dateRange || {}).compareEnd],
      ['数据更新时间', t.updatedAt]
    ]));
    out.push('<h2>第二章 · AI 诊断结论（Verdict）</h2><div class="card">' +
      '<strong>核心瓶颈：' + escHtml(f.pattern || '数据不足') + '</strong><p>' + escHtml(f.detail || '') + '</p>' +
      '<p class="muted">该结论为漏斗诊断判断；Listing 文案是否为实际原因仍需验证。证据充分程度：' +
      escHtml((t.sources || []).filter(function (x) { return x.status !== '未获取'; }).length) + '/' + (t.sources || []).length + ' 项数据源可用</p></div>');
    // MCP 可获取数据补齐的证据（站内漏斗字段缺失不冒充，其余用公开接口真实数据填充）
    const ev = t.mcpEvidence || {};
    const mcpRows = [];
    const pushMcp = function (n, d) { if (d) mcpRows.push([n, '西柚 MCP 真实数据', d]); };
    const mv = function (v) { return v === null || v === undefined ? '未获取' : String(v); };
    if (ev.basic) pushMcp('商品基础信息', (ev.basic.brand || '') + ' · ' + mv(ev.basic.price) + ' ' + (ev.basic.currency || '') + ' · ' + mv(ev.basic.stars) + '星/' + mv(ev.basic.ratings) + '评 · 上架 ' + mv(ev.basic.streetDate));
    if (ev.infoTrends) pushMcp('价格/评分趋势', '展示价 ' + mv(ev.infoTrends.priceStart) + '→' + mv(ev.infoTrends.priceEnd) + '，评分数 ' + mv(ev.infoTrends.ratingsStart) + '→' + mv(ev.infoTrends.ratingsEnd) + '，' + ev.infoTrends.points + ' 天');
    if (ev.contentChanges) pushMcp('标题/主图变更', '标题变更 ' + ev.contentChanges.titleChanges + ' 次，主图变更 ' + ev.contentChanges.imageChanges + ' 次');
    if (ev.trafficTrends) pushMcp('流量结构趋势', '自然 ' + mv(ev.trafficTrends.organicTotal) + ' / 广告 ' + mv(ev.trafficTrends.advertisingTotal) + '（广告占比 ' + (ev.trafficTrends.adRatio !== null && ev.trafficTrends.adRatio !== undefined ? (ev.trafficTrends.adRatio * 100).toFixed(1) + '%' : '未获取') + '，' + ev.trafficTrends.points + ' 天）');
    if (ev.orderTrends) pushMcp('月度订单趋势', mv(ev.orderTrends.firstMonth) + ' ' + mv(ev.orderTrends.firstOrders) + ' → ' + mv(ev.orderTrends.lastMonth) + ' ' + mv(ev.orderTrends.lastOrders));
    if (ev.bsr) pushMcp('BSR / 类目树', (ev.bsr.categoryName || '') + ' · BSR #' + mv(ev.bsr.primaryRank));
    if (ev.variations) pushMcp('变体结构', '父 ASIN ' + mv(ev.variations.parentAsin) + ' · 子体 ' + mv((ev.variations.childAsins || []).length));
    if (ev.keywordCount) pushMcp('关键词规模趋势', '自然词 ' + mv(ev.keywordCount.organicStart) + '→' + mv(ev.keywordCount.organicEnd) + '，头部词 ' + mv(ev.keywordCount.headStart) + '→' + mv(ev.keywordCount.headEnd));
    if (ev.keywordSummary) pushMcp('反查关键词', '共 ' + mv(ev.keywordSummary.total) + ' 个，取前 ' + mv(ev.keywordSummary.returned));
    if (mcpRows.length) {
      out.push('<h2>补充 · MCP 可获取数据（站内漏斗缺失时已尽力补齐）</h2>' + tbl(['数据模块', '来源性质', '真实观测值'], mcpRows) +
        '<p class="muted">Sessions、Page Views、Buy Box、Unit Session Percentage、后台 Search Terms、评论原文与图片组/A+ 非公开接口可得，保持"未获取"，需 Business Reports 或授权导入，不以估算冒充。</p>');
    }
    out.push('<h2>第三章 · 漏斗诊断与 3b 阈值</h2>' + tbl(['Metric', 'Current', 'Baseline', 'Peer Reference', 'Verdict'],
      (f.rows || []).map(function (r) { return [r.label, r.current, r.previous, '无数据', r.status + (r.estimated ? '（估算）' : '')]; })));
    out.push(tbl(['Metric', 'Watch Band', 'Problem Band', 'First Implication', 'Next Check'],
      (f.thresholdTable || []).map(function (r) { return [r.metric, r.watch, r.problem, r.implication, r.nextCheck]; })));
    out.push('<h2>第四章 · 关键词意图聚类与覆盖矩阵</h2>' + tbl(['Keyword', 'Intent Cluster', 'Title', 'Bullet', 'Backend', 'A+', 'Indexed?', 'Verification Method', 'Checked At'],
      (t.keywordCoverage || []).map(function (c) { return [c.keyword, c.intent, c.title ? '完整' : '未覆盖', c.bullets ? '完整' : '未覆盖',
        c.backend ? '完整' : '未覆盖', c.aplus ? '完整' : '未覆盖', c.indexed, c.verificationMethod || '未验证', c.checkedAt || '—']; })));
    out.push('<h2>第五章 · 逐行改写建议（需人工审核）</h2>');
    const sug = t.suggestions || {};
    ['title', 'highlight', 'aplus', 'searchTerms'].forEach(function (m) {
      const o = sug[m]; if (!o) return;
      out.push('<div class="card"><strong>' + escHtml(o.field || m) + '</strong><p>原文：' + escHtml(o.original || '未获取') +
        '</p><pre>建议：' + escHtml(o.proposed || '—') + '</pre><p>原因：' + escHtml(o.reason || o.note || '') + '</p></div>');
    });
    out.push(tbl(['五点', '原文', 'AI 建议', '修改原因', '证据', '风险'], (sug.bullets || []).map(function (b) {
      return [b.index, b.original, b.proposed, b.reason, (b.evidence || []).join('；'), b.riskCheck];
    })));
    out.push('<h2>第六章 · 图片与 A+ 修改清单</h2>' + tbl(['位置', '当前内容', '问题', '建议修改', '对应顾虑', '依据', '优先级'],
      (t.images || []).map(function (i) { return [i.position, i.current, i.issue, i.suggestion, i.concern || '—', i.evidence, i.priority]; })));
    out.push('<h2>第七章 · 目录健康检查</h2>' + tbl(['检查项', '状态', '详情', '来源'],
      (t.catalog || []).map(function (c) { return [c.item, c.status, c.detail, c.source || '—']; })));
    out.push('<h2>第八章 · 2–4 周实验计划与数字化回滚</h2>' + tbl(['Week', 'Change Shipped', 'Metric Watched', 'Read-out Date', 'Rollback Trigger', 'Status'],
      (t.experiments || []).map(function (e) { return [e.week, (e.items || []).join('；'), e.targetMetric, e.readoutDate || '—', e.rollback || '—', e.status]; })));
    out.push('<h2>第九章 · 风险与回滚</h2>' + tbl(['风险类型', '等级', '具体说明', '证据', '处理建议', '确认'],
      (t.risks || []).map(function (r) { return [r.issue, r.level, r.detail, r.evidence || '—', r.action, r.confirmed ? '已确认' : '待确认']; })));
    out.push('<p class="muted">所有优化需人工审核；系统不会自动修改 Amazon 线上 Listing。报告内容与网页保存的任务数据一致。</p></div></body></html>');
    return out.join('\n');
  }
};

module.exports = {
  SOURCE_KEYS, SOURCE_LABELS, INTENT_CLUSTERS,
  parseCsv, findHeader, decodeFile, colIndex, numCell,
  ListingDataService, SalesTrafficService, AdsSearchTermService, KeywordCoverageService,
  IndexVerificationService, CompetitorResearchService, ReviewInsightService,
  CatalogHealthService, ListingOptimizationService, ReportExportService
};
