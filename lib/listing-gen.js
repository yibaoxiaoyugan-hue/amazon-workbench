/* Listing 生成工作流：六阶段 AI 内容生产
   STEP01 产品信息 → STEP02 卖点提炼 → STEP03 多站点文案 → STEP04 图片策划 → STEP05 A+ 策划 → STEP06 合规审核与导出
   原则：所有阶段基于已确认的上游成果；无文本模型时返回明确状态码，不伪造生成内容；
        图片模型未配置时只产出策划与提示词，并标记待配置。上游变更标记下游需重审，不覆盖人工修改。 */
'use strict';
const store = require('./store');
const U = require('./util');
const llm = require('./llm');

const STAGES = [
  { key: 'fact', no: '01', label: '产品资料', desc: '上传或粘贴资料，自动整理成产品事实' },
  { key: 'points', no: '02', label: '卖点提炼', desc: '提炼核心与差异化卖点，确认营销定位' },
  { key: 'copy', no: '03', label: '多站点文案', desc: '按站点本地化生成标题/五点/描述/Search Terms' },
  { key: 'brief', no: '04', label: '图文策划', desc: '7 张商品图规划 + A+ 模块文案策划' },
  { key: 'images', no: '05', label: '商品图片', desc: '按策划生成 7 张亚马逊规格图片' },
  { key: 'aplus', no: '06', label: 'A+ 内容', desc: '高级 A+ 模块编排、文案与素材' },
  { key: 'audit', no: '07', label: '合规审核', desc: '事实校验、违禁词扫描、危险点修正' },
  { key: 'preview', no: '08', label: '完整预览', desc: '买家视角预览整套 Listing 与质量合规报告' },
  { key: 'final', no: '09', label: 'Listing 完稿', desc: '多国文案微调、图片换语言、生成多国完稿版本' }
];
const STAGE_KEYS = STAGES.map(function (s) { return s.key; });

const SITES = [
  { code: 'US', name: '美国站', lang: 'en_US', langLabel: '英语（美国）' },
  { code: 'JP', name: '日本站', lang: 'ja_JP', langLabel: '日语' },
  { code: 'UK', name: '英国站', lang: 'en_GB', langLabel: '英语（英国）' },
  { code: 'DE', name: '德国站', lang: 'de_DE', langLabel: '德语' },
  { code: 'FR', name: '法国站', lang: 'fr_FR', langLabel: '法语' },
  { code: 'IT', name: '意大利站', lang: 'it_IT', langLabel: '意大利语' },
  { code: 'ES', name: '西班牙站', lang: 'es_ES', langLabel: '西班牙语' },
  { code: 'CA', name: '加拿大站', lang: 'en_CA', langLabel: '英语／法语' },
  { code: 'AU', name: '澳大利亚站', lang: 'en_AU', langLabel: '英语（澳大利亚）' },
  { code: 'MX', name: '墨西哥站', lang: 'es_MX', langLabel: '西班牙语' }
];

/* 各站点平台字符/字节限制（来自 Amazon 公开规则，仅作校验参考，规则可能调整） */
const LIMITS = {
  title: { US: 200, UK: 200, DE: 200, FR: 200, IT: 200, ES: 200, CA: 200, AU: 200, MX: 200, JP: 50, type: 'char' },
  bullet: { default: 500, type: 'char', count: 5 },
  description: { default: 2000, type: 'char' },
  searchTerms: { default: 250, type: 'byte' }
};
const CONTENT_KINDS = [
  { key: 'title', label: '商品标题' }, { key: 'bullets', label: '五点描述' },
  { key: 'description', label: '产品描述' }, { key: 'searchTerms', label: 'Search Terms' },
  { key: 'qa', label: 'QA 问答' }, { key: 'imageCopy', label: '图片营销文案' },
  { key: 'aplusCopy', label: 'A+ 文案' }, { key: 'adCopy', label: '广告推广文案' }
];

function arr(x) { return Array.isArray(x) ? x : []; }
function now() { return new Date().toISOString(); }
/* 把模型返回的「对象 / 数组」展开成可读文本。
   模型有时会把 specs 返回成 {"频率响应":"20Hz-20kHz",...}，
   直接 String() 会得到 "[object Object]"，后面所有参数比对与图片提示词都跟着废掉。 */
function flat(x) {
  if (x === null || x === undefined) return '';
  if (typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean') return String(x);
  if (Array.isArray(x)) return x.map(flat).filter(Boolean).join(', ');
  if (typeof x === 'object') {
    return Object.keys(x).map(function (k) {
      const v = flat(x[k]);
      return v ? (k + '：' + v) : '';
    }).filter(Boolean).join('；');
  }
  return String(x);
}

function short(x, n) {
  const s = flat(x).replace(/\s+/g, ' ').trim();
  return s.length > (n || 80) ? s.slice(0, n || 80) + '…' : s;
}
function byId(list, id) { return arr(list).find(function (x) { return x.id === id; }); }

/* ================= 项目 ================= */
function listProjects() {
  const s = store.load();
  return { ok: true, projects: arr(s.listingGenProjects).map(function (p) {
    return { id: p.id, name: p.name, createdAt: p.createdAt, updatedAt: p.updatedAt,
      stage: p.stage, stageStatus: p.stageStatus, confirmed: p.confirmed,
      sites: p.sites || [], contentKinds: p.contentKinds || [], version: p.version || 1 };
  }), stages: STAGES, sites: SITES, contentKinds: CONTENT_KINDS };
}

function getProject(id) {
  const s = store.load();
  const p = byId(s.listingGenProjects, id);
  if (!p) return { ok: false, error: '项目不存在' };
  return { ok: true, project: p, stages: STAGES, sites: SITES, contentKinds: CONTENT_KINDS,
    models: llm.status() };
}

function createProject(p) {
  const s = store.load();
  const name = short(p && p.name || '未命名 Listing 项目', 60);
  const row = {
    id: U.id('lgp'), name: name, productId: (p && p.productId) || null,
    sites: [], contentKinds: ['title', 'bullets', 'description', 'searchTerms'],
    stage: 'fact', stageStatus: 'draft', confirmed: { fact: false, points: false, copy: false, images: false, aplus: false, audit: false },
    version: 1, createdAt: now(), updatedAt: now(),
    brand: (p && p.brand) || '', brandStyle: (p && p.brandStyle) || {}, notes: ''
  };
  s.listingGenProjects.unshift(row);
  store.save(s);
  return { ok: true, project: row };
}

function updateProject(p) {
  const s = store.load();
  const x = byId(s.listingGenProjects, p.id);
  if (!x) return { ok: false, error: '项目不存在' };
  ['name', 'productId', 'sites', 'contentKinds', 'stage', 'notes'].forEach(function (k) {
    if (p[k] !== undefined) x[k] = p[k];
  });
  if (p.brand !== undefined) x.brand = p.brand;
  if (p.brandStyle !== undefined) x.brandStyle = p.brandStyle;
  x.updatedAt = now();
  store.save(s);
  return { ok: true, project: x };
}

function removeProject(id) {
  const s = store.load();
  const i = arr(s.listingGenProjects).findIndex(function (x) { return x.id === id; });
  if (i < 0) return { ok: false, error: '项目不存在' };
  s.listingGenProjects.splice(i, 1);
  [['listingGenFacts', 'projectId'], ['listingGenSellingPoints', 'projectId'], ['listingGenCopies', 'projectId'],
    ['listingGenImages', 'projectId'], ['listingGenImagesAplus', 'projectId'], ['listingGenAudits', 'projectId']]
    .forEach(function (pair) { s[pair[0]] = arr(s[pair[0]]).filter(function (x) { return x[pair[1]] !== id; }); });
  store.save(s);
  return { ok: true };
}

/* 阶段推进入口：确认当前阶段并解锁下一阶段 */
function confirmStage(p) {
  const s = store.load();
  const x = byId(s.listingGenProjects, p.id);
  if (!x) return { ok: false, error: '项目不存在' };
  const stage = p.stage;
  if (STAGE_KEYS.indexOf(stage) < 0) return { ok: false, error: '未知阶段：' + stage };
  const check = stageRequirement(s, x, stage);
  if (!check.ok) return check;
  x.confirmed = Object.assign({}, x.confirmed, { [stage]: true });
  const idx = STAGE_KEYS.indexOf(stage);
  x.stage = STAGE_KEYS[Math.min(idx + 1, STAGE_KEYS.length - 1)];
  x.stageStatus = idx + 1 >= STAGE_KEYS.length ? 'done' : 'draft';
  x.updatedAt = now();
  s.listingGenVersions = arr(s.listingGenVersions);
  s.listingGenVersions.unshift({ id: U.id('lgv'), projectId: x.id, stage: stage, version: x.version || 1,
    at: now(), kind: 'confirm', summary: '确认阶段：' + ((STAGES.find(function (t) { return t.key === stage; }) || {}).label || stage) });
  s.listingGenVersions = s.listingGenVersions.slice(0, 400);
  store.save(s);
  return { ok: true, project: x };
}

function stageRequirement(s, proj, stage) {
  const facts = arr(s.listingGenFacts).filter(function (f) { return f.projectId === proj.id; });
  const fact = facts.sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); })[0];
  const points = arr(s.listingGenSellingPoints).filter(function (f) { return f.projectId === proj.id; });
  const copies = arr(s.listingGenCopies).filter(function (f) { return f.projectId === proj.id; });
  if (stage === 'fact') {
    if (!fact) return { ok: false, error: '请先填写并保存产品事实表' };
    if (!fact.data || !fact.data.name) return { ok: false, error: '产品事实表缺少产品名称' };
    return { ok: true };
  }
  if (stage === 'points') {
    if (!points.length || !arr(points[0].data && points[0].data.items).length) return { ok: false, error: '请先生成或录入产品卖点' };
    return { ok: true };
  }
  if (stage === 'copy') {
    if (!copies.length) return { ok: false, error: '请先生成至少一个站点/内容的文案' };
    if (!arr(proj.sites).length) return { ok: false, error: '请先选择目标站点' };
    return { ok: true };
  }
  if (stage === 'images') {
    if (!arr(s.listingGenImages).some(function (f) { return f.projectId === proj.id; })) {
      return { ok: false, error: '请先生成图片策划' };
    }
    return { ok: true };
  }
  if (stage === 'aplus') {
    if (!arr(s.listingGenImagesAplus).some(function (f) { return f.projectId === proj.id; })) {
      return { ok: false, error: '请先生成 A+ 策划' };
    }
    return { ok: true };
  }
  if (stage === 'audit') {
    /* 第七步合规：红色危险点未清零不允许进入第八步预览。 */
    try {
      const cAudits = arr(s.complianceAudits).filter(function (x) { return x.projectId === proj.id; })
        .sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
      const latest = cAudits[0];
      if (!latest) return { ok: false, error: '请先执行合规审核' };
      const red = arr(latest.findings).filter(function (f) { return f.risk_level === 'red'; });
      if (red.length) {
        return { ok: false, error: '还有 ' + red.length + ' 个红色危险点未修正，修完并重新审核通过后才能进入完整预览' };
      }
    } catch (e) { /* 报告结构异常时不拦截，交由前端提示 */ }
    return { ok: true };
  }
  return { ok: true };
}

/* ================= STEP 01 产品事实 ================= */
function getFact(projectId) {
  const s = store.load();
  const rows = arr(s.listingGenFacts).filter(function (f) { return f.projectId === projectId; })
    .sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); });
  return { ok: true, fact: rows[0] || null };
}

/* 产品资料必填项：分组用于「自动整理」与「红色缺失警告」 */
/* 必填口径：只有「没有就写不出合规 Listing」的字段才算必填（会标红拦截）。
   SKU、品牌色、包装清单、材质、竞品 ASIN、功能限制等属于选填——缺了只是影响精度，
   会以灰色「建议补充」提示，不拦流程、不标红。 */
const FACT_REQUIRED = [
  { group: '基本信息', cls: 'info', fields: [
    ['name', '产品名称', true], ['brand', '品牌', true], ['sku', 'SKU', false],
    ['model', '型号', false], ['category', '商品类目', false], ['brandColor', '品牌色', false]
  ] },
  { group: '核心功能', cls: 'feature', fields: [
    ['features', '核心功能', true], ['specs', '技术参数', true], ['limitations', '功能限制', false]
  ] },
  { group: '使用场景与人群', cls: 'scene', fields: [
    ['targets', '目标用户', false], ['scenes', '使用场景', true], ['usage', '使用方法', false]
  ] },
  { group: '包装清单', cls: 'package', fields: [
    ['packageList', '包装清单', false], ['dimensions', '产品尺寸', false],
    ['weight', '产品重量', false], ['material', '材质', false]
  ] },
  { group: '关键词', cls: 'keyword', fields: [
    ['keywords', '核心关键词', true], ['competitors', '竞品 ASIN', false]
  ] }
];

/* 逐字段给出「有无 / 来源」：没有的值就是缺失，前端标红并可原地补写 */
function factGaps(fact) {
  const d = (fact && fact.data) || {};
  const sources = (fact && fact.sources) || [];
  const srcLabel = sources.length ? sources.map(function (x) { return x.name; }).join('、') : (d.__author === 'manual' ? '手动填写' : '');
  return FACT_REQUIRED.map(function (g) {
    return {
      group: g.group, cls: g.cls,
      fields: g.fields.map(function (f) {
        const v = String(d[f[0]] === undefined || d[f[0]] === null ? '' : d[f[0]]).trim();
        return { key: f[0], label: f[1], required: !!f[2], value: v, filled: !!v,
          source: v ? (srcLabel || '已提供') : '' };
      })
    };
  });
}

function saveFact(p) {  const s = store.load();
  const proj = byId(s.listingGenProjects, p.projectId);
  if (!proj) return { ok: false, error: '项目不存在' };
  const data = p.data || {};
  if (!String(data.name || '').trim()) return { ok: false, error: '产品名称不能为空' };
  const rows = arr(s.listingGenFacts).filter(function (f) { return f.projectId === p.projectId; });
  const cur = rows.sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); })[0];
  const norm = {
    name: short(data.name, 120), brand: short(data.brand || '', 60), model: short(data.model || '', 60),
    sku: short(data.sku || '', 60), category: short(data.category || '', 60),
    specs: short(data.specs || '', 1200), features: short(data.features || '', 1200),
    limitations: short(data.limitations || '', 600), usage: short(data.usage || '', 600),
    material: short(data.material || '', 300), dimensions: short(data.dimensions || '', 300),
    weight: short(data.weight || '', 120), compatibility: short(data.compatibility || '', 600),
    targets: short(data.targets || '', 400), scenes: short(data.scenes || '', 400),
    markets: arr(data.markets), competitors: short(data.competitors || '', 400),
    keywords: short(data.keywords || '', 800),
    brandPosition: short(data.brandPosition || '', 400), brandStyle: short(data.brandStyle || '', 400),
    brandColor: short(data.brandColor || '', 120),
    assets: arr(data.assets), attachments: arr(data.attachments)
  };
  const changed = cur && Object.keys(norm).some(function (k) { return JSON.stringify(norm[k]) !== JSON.stringify(cur.data[k]); });
  let row;
  if (cur) { row = cur; row.data = norm; row.updatedAt = now(); row.version = (row.version || 1) + 1; }
  else {
    row = { id: U.id('lgf'), projectId: p.projectId, data: norm, author: 'manual', version: 1,
      createdAt: now(), updatedAt: now() };
    s.listingGenFacts.unshift(row);
  }
  let downstream = [];
  // 事实变更：下游需重新审核（不覆盖人工内容）
  if (changed) downstream = markDownstream(s, p.projectId, '产品事实已变更，需要重新核对');
  store.save(s);
  return { ok: true, fact: row, changed: !!changed, downstream: downstream };
}

/* 从产品库引用 */
function factFromProduct(p) {
  const s = store.load();
  const prod = arr(s.products).find(function (x) { return x.id === p.productId; }) ||
    arr(s.products).find(function (x) { return x.asin === p.asin; });
  if (!prod) return { ok: false, error: '产品库中未找到该商品' };
  const snap = arr(s.snapshots).filter(function (x) { return x.asin === prod.asin && x.site === prod.site; })
    .sort(function (a, b) { return String(b.collectedAt).localeCompare(String(a.collectedAt)); })[0];
  const fv = function (k) {
    const f = snap && snap.fields ? snap.fields[k] : null;
    return f && f.status === 'verified' ? f.value : null;
  };
  const data = {
    name: prod.titleSnapshot || fv('title') || prod.asin,
    brand: prod.brand || '', model: '', sku: prod.sku || '', category: prod.category || '',
    specs: fv('title') ? '' : '', features: '', limitations: '', usage: '', material: '',
    dimensions: '', weight: '', compatibility: '', targets: '', scenes: '',
    markets: [prod.site], competitors: '', keywords: '',
    brandPosition: '', brandStyle: '', brandColor: '',
    assets: [fv('image')].filter(Boolean), attachments: []
  };
  return saveFact({ projectId: p.projectId, data: data });
}

/* 从知识库文档解析产品资料（真实读取文本片段，交给模型结构化） */
/* 一站式解析：粘贴文本 + 上传文件 + 成品库（知识库已确认成果）三路输入
 * 纪律：只提取资料里真实存在的信息；抽不到就留空，让前端标红提示补写，绝不编造。 */
/* 把当前项目的产品事实复制到一个新项目。
 * 用户场景：同一个产品要开第二个 Listing 项目（换角度/换站点重做），
 * 不想重新录一遍资料 —— 点一下就带过去。
 * 只复制"产品资料"这一层，不复制 AI 产物（文案/图片/A+），避免旧内容干扰新项目。 */
function copyFactsToNewProject(p) {
  p = p || {};
  const s = store.load();
  const src = byId(s.listingGenProjects, p.projectId);
  if (!src) return { ok: false, error: '源项目不存在' };
  const srcFact = arr(s.listingGenFacts).find(function (x) { return x.projectId === src.id; });
  if (!srcFact) return { ok: false, error: '当前项目还没有产品资料，无法复制' };

  const markets = arr(p.markets).map(function (c) { return String(c).toUpperCase(); }).filter(Boolean);
  const name = short(p.name || (src.name + ' · 副本'), 60);
  const row = {
    id: U.id('lgp'), name: name, productId: src.productId || null,
    sites: markets.length ? markets : arr(src.sites),
    contentKinds: arr(src.contentKinds).length ? arr(src.contentKinds).slice() : ['title', 'bullets', 'description', 'searchTerms'],
    stage: 'fact', stageStatus: 'draft',
    confirmed: { fact: true, points: false, copy: false, images: false, aplus: false, audit: false },
    version: 1, createdAt: now(), updatedAt: now(),
    brand: src.brand || '', brandStyle: U.clone(src.brandStyle || {}), notes: '产品资料复制自：' + src.name
  };
  const s2 = store.load();
  s2.listingGenProjects = arr(s2.listingGenProjects);
  s2.listingGenProjects.unshift(row);

  /* 复制产品事实（新 id，版本重置为 1） */
  const fact = U.clone(srcFact);
  fact.id = U.id('lgf');
  fact.projectId = row.id;
  fact.version = 1;
  fact.createdAt = now();
  fact.updatedAt = now();
  fact.copiedFrom = src.id;
  s2.listingGenFacts = arr(s2.listingGenFacts);
  s2.listingGenFacts.unshift(fact);
  store.save(s2);

  return { ok: true, project: row, fact: fact, gaps: factGaps(fact) };
}

async function factFromSources(p) {
  const kb = require('./knowledge-base');
  const s = store.load();
  const proj = byId(s.listingGenProjects, p.projectId);
  if (!proj) return { ok: false, error: '项目不存在' };
  const texts = [];
  const sources = [];

  /* 1) 粘贴的文本 */
  const paste = String(p.text || '').trim();
  if (paste) { texts.push('### 用户粘贴的资料\n' + paste.slice(0, 20000)); sources.push({ kind: 'paste', name: '粘贴文本' }); }

  /* 2) 上传的文件：txt/md/csv 直接读；docx/xlsx 用知识库同款真实解析；pdf 说明不支持正文 */
  arr(p.files).forEach(function (f) {
    const name = String(f.name || 'file');
    const ext = String(name).split('.').pop().toLowerCase();
    const b64 = String(f.data || '').replace(/^data:[^;]+;base64,/, '');
    if (!b64) { sources.push({ kind: 'file', name: name, status: 'empty' }); return; }
    let buf;
    try { buf = Buffer.from(b64, 'base64'); } catch (e) { sources.push({ kind: 'file', name: name, status: 'bad' }); return; }
    let parsed = '';
    try {
      if (['txt', 'md', 'markdown', 'csv', 'tsv', 'json'].indexOf(ext) >= 0) {
        parsed = buf.toString('utf8').replace(/^\ufeff/, '');
      } else if (['docx', 'xlsx', 'xlsm'].indexOf(ext) >= 0) {
        /* 复用知识库的真实解包解析器 */
        const zip = kb.unzip(buf);
        if (ext === 'docx') {
          const xml = zip['word/document.xml'] ? zip['word/document.xml'].toString('utf8') : '';
          parsed = (xml.match(/<w:p\b[\s\S]*?<\/w:p>/g) || []).map(function (t) {
            return String(t).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
          }).filter(Boolean).join('\n');
        } else {
          const ss = zip['xl/sharedStrings.xml'] ? zip['xl/sharedStrings.xml'].toString('utf8') : '';
          const strs = (ss.match(/<si\b[\s\S]*?<\/si>/g) || []).map(function (x) {
            return String(x).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
          });
          parsed = strs.filter(Boolean).join('\n');
        }
      } else if (ext === 'pdf') {
        sources.push({ kind: 'file', name: name, status: 'pdf-no-text',
          note: 'PDF 未接入正文抽取，已记录文件但未解析内容；可把关键参数粘贴到下方文本框' });
        return;
      } else if (['png', 'jpg', 'jpeg', 'webp'].indexOf(ext) >= 0) {
        sources.push({ kind: 'file', name: name, status: 'image', note: '图片作为产品图记录，不做文字识别' });
        return;
      }
    } catch (e) {
      sources.push({ kind: 'file', name: name, status: 'parse-failed', note: e.message });
      return;
    }
    if (!parsed.trim()) { sources.push({ kind: 'file', name: name, status: 'empty' }); return; }
    texts.push('### 文件：' + name + '\n' + parsed.slice(0, 12000));
    sources.push({ kind: 'file', name: name, status: 'ok', chars: parsed.length });
  });

  /* 3) 成品库：知识库中已确认的成果/资料 */
  const itemIds = arr(p.itemIds);
  if (itemIds.length) {
    const items = arr(s.kbItems).filter(function (it) { return itemIds.indexOf(it.id) >= 0; })
      .concat(arr(s.kbDocs).filter(function (d) { return itemIds.indexOf(d.id) >= 0; }).map(function (d) {
        const chunks = arr(s.kbChunks).filter(function (c) { return c.docId === d.id; })
          .map(function (c) { return c.text; }).join('\n');
        return { id: d.id, name: d.name, content: chunks || d.note || '' };
      }));
    items.forEach(function (it) {
      if (!it.content) return;
      texts.push('### 成品库：' + it.name + '\n' + String(it.content).slice(0, 12000));
      sources.push({ kind: 'kb', name: it.name, status: 'ok' });
    });
  }

  if (!texts.length) {
    return { ok: false, error: '还没有可解析的资料：请粘贴文本、上传文件，或从成品库选一份资料' };
  }
  const corpus = texts.join('\n\n').slice(0, 26000);

  /* 4) 有文本模型就结构化；没有则把原文存进 facts 备注并明确告知 */
  let data = {};
  let parsedBy = 'none';
  if (llm.textConfigured()) {
    const r = await llm.json([
      { role: 'system', content: '你是亚马逊产品资料结构化助手。只依据用户提供的资料提取信息；' +
          '资料中没有的字段必须返回空字符串，绝对不能编造参数、尺寸、配件或认证。' +
          '包装清单请用「产品名 × 数量」逐行输出。输出 JSON，字段：' +
          'name,brand,model,sku,category,brandColor,specs,features,limitations,usage,' +
          'packageList,dimensions,weight,material,compatibility,targets,scenes,keywords,competitors' },
      { role: 'user', content: '以下是产品资料，请提取结构化产品事实（缺失留空）：\n\n' + corpus }
    ], { maxTokens: 2400 });
    if (!r.ok) return r;
    data = r.data || {};
    parsedBy = 'ai';
  } else {
    /* 没模型时用确定性的正则兜底：只抽明确写出来的字段，不猜 */
    const grab = function (re) { const m = corpus.match(re); return m ? String(m[1]).trim() : ''; };
    data = {
      name: grab(/(?:产品名称|商品名称|品名)\s*[:：]\s*(.+)/),
      brand: grab(/(?:品牌)\s*[:：]\s*(.+)/),
      model: grab(/(?:型号|产品型号)\s*[:：]\s*(.+)/),
      sku: grab(/(?:SKU|sku)\s*[:：]\s*(.+)/),
      category: grab(/(?:类目|商品类目)\s*[:：]\s*(.+)/)
    };
    parsedBy = 'rule';
  }
  const res = saveFact({ projectId: p.projectId, data: data });
  if (!res.ok) return res;
  res.fact.author = parsedBy === 'ai' ? 'ai-parse' : 'rule-parse';
  res.fact.sources = sources;
  const s2 = store.load();
  const row = byId(s2.listingGenFacts, res.fact.id);
  if (row) {
    row.author = res.fact.author;
    row.sources = sources;
  }
  /* 附件原件挂进事实，便于溯源 */
  if (row && arr(p.files).length) {
    row.data.attachments = arr(p.files).map(function (f) {
      return { name: f.name, size: f.size || 0, at: now() };
    });
  }
  if (row) store.save(s2);
  return { ok: true, fact: res.fact, gaps: factGaps(res.fact), sources: sources,
    parsedBy: parsedBy, note: parsedBy === 'none' ? '文本模型未配置，仅按字段名做了规则提取，其余需你手动补写' : '' };
}

async function factFromKnowledge(p) {
  const s = store.load();
  const docs = arr(s.kbDocs).filter(function (d) { return p.docIds ? arr(p.docIds).indexOf(d.id) >= 0 : true; })
    .slice(0, 5);
  if (!docs.length) return { ok: false, error: '没有可用的知识库文档' };
  const text = docs.map(function (d) {
    const chunks = arr(d.chunks).slice(0, 12).map(function (c) { return c.text || ''; }).join('\n');
    return '### ' + d.name + '\n' + chunks;
  }).join('\n\n').slice(0, 12000);
  const r = await llm.json([
    { role: 'system', content: '你是亚马逊产品资料结构化助手。只依据用户提供的资料提取信息，缺失字段留空字符串，不得编造参数。' +
        '输出 JSON，字段：name,brand,model,sku,category,specs,features,limitations,usage,material,dimensions,weight,compatibility,targets,scenes。' },
    { role: 'user', content: '以下是产品资料，请提取结构化产品事实：\n\n' + text }
  ], { maxTokens: 2000 });
  if (!r.ok) return r;
  const d = r.data || {};
  const res = saveFact({ projectId: p.projectId, data: d });
  if (res.ok) {
    res.fact.author = 'ai-parse';
    res.fact.sources = docs.map(function (x) { return { id: x.id, name: x.name }; });
    const s2 = store.load();
    const row = byId(s2.listingGenFacts, res.fact.id);
    if (row) { row.author = 'ai-parse'; row.sources = res.fact.sources; store.save(s2); }
  }
  return res;
}

/* ================= STEP 02 卖点 ================= */
function getPoints(projectId) {
  const s = store.load();
  const rows = arr(s.listingGenSellingPoints).filter(function (f) { return f.projectId === projectId; })
    .sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); });
  return { ok: true, points: rows[0] || null };
}

async function generatePoints(p) {
  const s = store.load();
  const proj = byId(s.listingGenProjects, p.projectId);
  if (!proj) return { ok: false, error: '项目不存在' };
  const fact = getFact(p.projectId).fact;
  if (!fact) return { ok: false, error: '请先完成产品事实表' };
  const r = await llm.json([
    { role: 'system', content: '你是亚马逊资深品类运营。基于产品事实提炼卖点，禁止编造产品事实中不存在的功能或参数。' +
        '输出 JSON：{"positioning":"一句话营销定位","core":[{"text":"核心卖点","factRef":"对应事实依据"}],' +
        '"differentiation":[{"text":"差异化卖点","factRef":"依据"}],"targets":["目标用户"],"pains":["用户痛点"],"scenes":["使用场景"]}' +
        ' core 3-5 条，differentiation 2-4 条。' },
    { role: 'user', content: '产品事实表（JSON）：\n' + JSON.stringify(fact.data, null, 1) }
  ], { maxTokens: 2200 });
  if (!r.ok) return r;
  const d = r.data || {};
  const items = [];
  arr(d.core).forEach(function (x, i) {
    items.push({ id: 'pt_core_' + i, type: 'core', text: short(typeof x === 'string' ? x : x.text, 160),
      factRef: short((x && x.factRef) || '', 160), enabled: true, order: items.length, edited: false });
  });
  arr(d.differentiation).forEach(function (x, i) {
    items.push({ id: 'pt_diff_' + i, type: 'differentiation', text: short(typeof x === 'string' ? x : x.text, 160),
      factRef: short((x && x.factRef) || '', 160), enabled: true, order: items.length, edited: false });
  });
  const row = { id: U.id('lgp2'), projectId: p.projectId, data: {
    positioning: short(d.positioning || '', 300), items: items,
    targets: arr(d.targets).map(function (x) { return short(x, 60); }),
    pains: arr(d.pains).map(function (x) { return short(x, 120); }),
    scenes: arr(d.scenes).map(function (x) { return short(x, 80); })
  }, author: 'ai', updatedAt: now(), createdAt: now() };
  s.listingGenSellingPoints.unshift(row);
  const downstream = markDownstream(s, p.projectId, '卖点已变更，需要重新核对');
  store.save(s);
  return { ok: true, points: row, tokens: r.tokens, downstream: downstream };
}

function savePoints(p) {
  const s = store.load();
  const proj = byId(s.listingGenProjects, p.projectId);
  if (!proj) return { ok: false, error: '项目不存在' };
  const rows = arr(s.listingGenSellingPoints).filter(function (f) { return f.projectId === p.projectId; })
    .sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); });
  const d = p.data || {};
  const base = rows[0] ? rows[0].data : { positioning: '', items: [], targets: [], pains: [], scenes: [] };
  const next = {
    positioning: short(d.positioning === undefined ? base.positioning : d.positioning, 300),
    items: arr(d.items === undefined ? base.items : d.items).filter(function (x) { return x && String(x.text || '').trim(); })
      .map(function (x, i) {
        return { id: x.id || ('pt_' + i), type: x.type || 'core', text: short(x.text || '', 200),
          factRef: short(x.factRef || '', 200), enabled: x.enabled !== false, order: i, edited: true };
      }),
    targets: arr(d.targets === undefined ? base.targets : d.targets).map(function (x) { return short(x, 60); }).filter(Boolean),
    pains: arr(d.pains === undefined ? base.pains : d.pains).map(function (x) { return short(x, 120); }).filter(Boolean),
    scenes: arr(d.scenes === undefined ? base.scenes : d.scenes).map(function (x) { return short(x, 80); }).filter(Boolean)
  };
  let row;
  if (rows[0]) { row = rows[0]; row.data = next; row.author = 'manual'; row.updatedAt = now(); }
  else {
    // 允许在未调用模型时手工录入卖点（不伪造 AI 结果，author 标记为 manual）
    row = { id: U.id('lgp2'), projectId: p.projectId, data: next, author: 'manual',
      createdAt: now(), updatedAt: now(), manualEntry: true };
    s.listingGenSellingPoints.unshift(row);
  }
  const downstream = markDownstream(s, p.projectId, '卖点已更新，需要重新核对');
  store.save(s);
  return { ok: true, points: row, downstream: downstream };
}

/* ================= STEP 03 多站点文案 ================= */
function getCopies(projectId) {
  const s = store.load();
  return { ok: true, copies: arr(s.listingGenCopies).filter(function (c) { return c.projectId === projectId; }),
    limits: LIMITS };
}

function siteByCode(code) { return SITES.find(function (s) { return s.code === code; }); }

async function generateCopy(p) {
  const s = store.load();
  const proj = byId(s.listingGenProjects, p.projectId);
  if (!proj) return { ok: false, error: '项目不存在' };
  const fact = getFact(p.projectId).fact;
  const points = getPoints(p.projectId).points;
  if (!fact) return { ok: false, error: '请先完成产品事实表' };
  if (!points) return { ok: false, error: '请先完成卖点提炼' };
  const site = siteByCode(p.site);
  if (!site) return { ok: false, error: '未知站点：' + p.site };

  const enabledPoints = arr(points.data.items).filter(function (x) { return x.enabled !== false; });
  const kindList = arr(p.contentKinds && p.contentKinds.length ? p.contentKinds : ['title', 'bullets', 'description', 'searchTerms']);
  const kindsText = kindList.map(function (k) {
    const d = CONTENT_KINDS.find(function (c) { return c.key === k; }) || { label: k };
    return d.label;
  }).join('、');

  const sys = '你是精通亚马逊 ' + site.name + '（' + site.langLabel + '）的本土化文案专家。' +
    '要求：1) 直接使用' + site.langLabel + '撰写，符合当地搜索习惯与表达，不要机器直译；' +
    '2) 只能使用给定的产品事实与卖点，不得虚构参数、认证或功效；' +
    '3) 标题遵守站点字符限制（日本站 50 字符，其他站 200 字符）；' +
    '4) Search Terms 不重复标题中已出现的词，总字节 ≤250；' +
    '5) specsLocalized 字段：把产品事实中的规格参数（specs/材质/尺寸/重量/型号/兼容性等）用' + site.langLabel + '表达为 [{"label":"","value":""}] 数组，' +
    'label 与 value 都必须是' + site.langLabel + '，不得出现中文（除非目标语言就是中文），不得虚构参数；' +
    '6) 每条标题、五点、描述都要额外给一份"中文意思对照"，放在 zh 对象里，键名与主字段一致：' +
    '{"title":"…","bullets":["…"],"description":"…"}。中文要求通顺、准确、体现卖点，不要逐字硬译；运营靠它判断文案讲什么；' +
    '7) 输出 JSON，键为内容类型：' +
    '{"title":"","bullets":["","","","",""],"description":"","searchTerms":"","qa":[{"q":"","a":""}],"imageCopy":{"hero":"","sellingPoints":[""]},"aplusCopy":{"sections":[{"title":"","body":""}]},"adCopy":{"headline":"","body":""},"specsLocalized":[{"label":"","value":""}],"zh":{"title":"","bullets":[""],"description":""}}' +
    '，只输出请求的内容类型，其余省略。';

  const user = '【产品事实】\n' + JSON.stringify(fact.data, null, 1) +
    '\n\n【已确认卖点】\n' + JSON.stringify({ positioning: points.data.positioning, items: enabledPoints }, null, 1) +
    '\n\n【目标站点】' + site.name + '（' + site.langLabel + '）' +
    '\n【需要生成的内容】' + kindsText;

  const r = await llm.json([{ role: 'system', content: sys }, { role: 'user', content: user }], { maxTokens: 3500 });
  if (!r.ok) return r;

  const existing = arr(s.listingGenCopies).find(function (c) { return c.projectId === p.projectId && c.site === site.code; });
  const row = existing || { id: U.id('lgc'), projectId: p.projectId, site: site.code, lang: site.lang,
    createdAt: now(), version: 1, contents: {}, edited: {} };
  const d = r.data || {};
  const prevEdited = row.edited || {};
  ['title', 'bullets', 'description', 'searchTerms', 'qa', 'imageCopy', 'aplusCopy', 'adCopy', 'specsLocalized'].forEach(function (k) {
    if (d[k] === undefined) return;
    // 人工改过的字段不覆盖
    if (prevEdited[k]) return;
    row.contents[k] = d[k];
  });
  /* 中文对照：单独存，不参与字符校验与导出（导出只要目标语言） */
  if (d.zh && typeof d.zh === 'object') {
    row.zh = {
      title: short(d.zh.title || '', 400),
      bullets: arr(d.zh.bullets).slice(0, 5).map(function (b) { return short(b, 800); }),
      description: short(d.zh.description || '', 3000)
    };
  }
  row.updatedAt = now();
  row.tokens = r.tokens;
  row.model = r.model;
  if (!existing) s.listingGenCopies.push(row);
  if (!arr(proj.sites).length) proj.sites = [site.code];
  proj.stageStatus = 'generated';
  proj.updatedAt = now();
  store.save(s);
  const skipped = Object.keys(prevEdited).filter(function (k) { return prevEdited[k]; });
  return { ok: true, copy: row, tokens: r.tokens, skippedEdited: skipped };
}

function saveCopy(p) {
  const s = store.load();
  const proj = byId(s.listingGenProjects, p.projectId);
  if (!proj) return { ok: false, error: '项目不存在' };
  const site = siteByCode(p.site);
  if (!site) return { ok: false, error: '未知站点：' + p.site };
  if (!p.contents || !Object.keys(p.contents).length) return { ok: false, error: '没有要保存的内容' };
  let row = arr(s.listingGenCopies).find(function (c) { return c.projectId === p.projectId && c.site === p.site; });
  if (!row) {
    // 允许人工直接撰写（未调用模型时 author 标记为 manual，不冒充 AI 生成）
    row = { id: U.id('lgc'), projectId: p.projectId, site: site.code, lang: site.lang,
      createdAt: now(), version: 1, contents: {}, edited: {}, author: 'manual' };
    s.listingGenCopies.push(row);
  }
  row.contents = Object.assign({}, row.contents, p.contents || {});
  row.edited = Object.assign({}, row.edited || {});
  Object.keys(p.contents || {}).forEach(function (k) { row.edited[k] = true; });
  row.updatedAt = now();
  if (!arr(proj.sites).length) proj.sites = [site.code];
  else if (arr(proj.sites).indexOf(site.code) < 0) proj.sites.push(site.code);
  proj.updatedAt = now();
  store.save(s);
  return { ok: true, copy: row };
}

/* 关键词覆盖与字符限制检查（确定性计算，不依赖模型） */
function checkCopy(p) {
  const s = store.load();
  const row = arr(s.listingGenCopies).find(function (c) { return c.projectId === p.projectId && c.site === p.site; });
  if (!row) return { ok: false, error: '尚未生成该站点文案' };
  const fact = getFact(p.projectId).fact;
  const kwSrc = (fact && fact.data.keywords) || '';
  const extra = arr(p.keywords);
  const splitKw = function (text) {
    return String(text || '').split(/[,，、\n]+/).map(function (t) { return t.trim(); })
      .filter(function (t) { return t.length > 1 && t.split(/\s+/).length <= 4; });
  };
  const keywords = splitKw(kwSrc).concat(extra)
    .map(function (k) { return String(k).trim(); }).filter(function (k) { return k.length > 1; });
  const uniq = [];
  keywords.forEach(function (k) { if (uniq.indexOf(k) < 0) uniq.push(k); });
  const c = row.contents || {};
  const body = [c.title || '',
    arr(c.bullets).join(' '),
    typeof c.description === 'string' ? c.description : (c.description ? JSON.stringify(c.description) : ''),
    c.searchTerms || ''].join(' ').toLowerCase();
  /* 站点语言过滤：中文关键词拿去核对英文文案只会制造假缺口。
     非中文站点只核对拉丁/日文等与站点语言一致的关键词；中文站点全部核对。
     被跳过的词单独返回，界面说明「按站点语言过滤」，不当作未覆盖。 */
  const isCJK = function (t) { return /[\u4e00-\u9fa5]/.test(t); };
  const siteLang = (siteByCode(row.site) || {}).lang || 'en';
  const wantCJK = /^zh/.test(String(siteLang));
  const checked = uniq.filter(function (k) { return wantCJK ? true : !isCJK(k); });
  const skipped = uniq.filter(function (k) { return wantCJK ? false : isCJK(k); });
  const covered = checked.filter(function (k) { return body.indexOf(k.toLowerCase()) >= 0; });
  const missing = checked.filter(function (k) { return body.indexOf(k.toLowerCase()) < 0; });
  const lim = LIMITS;
  const titleLimit = (lim.title[row.site] || 200);
  const titleLen = String(c.title || '').length;
  const byteLen = Buffer.byteLength(String(c.searchTerms || ''), 'utf8');
  const checks = [
    { name: '标题字符数', value: titleLen, limit: titleLimit, pass: titleLen > 0 && titleLen <= titleLimit, unit: '字符' },
    { name: '五点数', value: arr(c.bullets).length, limit: lim.bullet.count, pass: arr(c.bullets).length >= 3 && arr(c.bullets).length <= lim.bullet.count, unit: '条' },
    { name: 'Search Terms 字节数', value: byteLen, limit: lim.searchTerms.default, pass: byteLen <= lim.searchTerms.default, unit: '字节' },
    { name: '关键词覆盖', value: covered.length + '/' + checked.length, limit: checked.length,
      pass: checked.length ? covered.length / checked.length >= 0.6 : true, unit: '' }
  ];
  return { ok: true, checks: checks, covered: covered, missing: missing, keywords: checked,
    skipped: skipped, siteLang: siteLang, limits: lim };
}

/* ================= STEP 05 商品图片：亚马逊规格 7 张 ================= */
/* 亚马逊主图规范：第 1 张必须纯白底（RGB 255,255,255），产品占画面 ≥85%，不得有文字、
   水印、logo 叠加、道具或不实配件；副图可以有文字但要与产品事实一致。 */
const IMAGE_PLAN_TYPES = [
  { key: 'main', no: 1, label: '产品主图（白底）', desc: '纯白底、产品完整、无文字无道具',
    allowText: false, spec: '纯白底 RGB(255,255,255)；产品占画面 ≥85%；无文字/水印/道具/不实配件；建议 2000×2000' },
  { key: 'selling', no: 2, label: '核心卖点图', desc: '一张图说清最大卖点',
    allowText: true, spec: '副图；可用文字标注核心卖点；产品外观与事实一致；建议 2000×2000' },
  { key: 'feature', no: 3, label: '功能性能图', desc: '功能/性能/参数的可视化表达',
    allowText: true, spec: '副图；展示接口、按键、性能指标等可见特征，参数必须来自产品事实' },
  { key: 'compat', no: 4, label: '兼容性图', desc: '可搭配的设备 / 系统 / 场景',
    allowText: true, spec: '副图；只列产品事实中确有的兼容设备，不得编造兼容范围' },
  { key: 'scene', no: 5, label: '场景图', desc: '目标用户真实使用场景',
    allowText: true, spec: '副图；场景需匹配目标用户与使用场景，产品为主体' },
  { key: 'size', no: 6, label: '尺寸图', desc: '尺寸、重量、便携性标注',
    allowText: true, spec: '副图；尺寸重量标注必须与产品事实完全一致' },
  { key: 'package', no: 7, label: '包装清单图', desc: '包装内实际包含的产品与配件',
    allowText: true, spec: '副图；只展示产品事实包装清单中的配件，不得虚构赠品' }
];
const IMAGE_LANGS = [
  { key: 'en', label: '英语' }, { key: 'ja', label: '日语' }, { key: 'de', label: '德语' },
  { key: 'fr', label: '法语' }, { key: 'es', label: '西班牙语' }, { key: 'zh', label: '中文' }
];

/* ================= STEP 04 图文策划（Listing 图片 + A+ 模块） ================= */
/* 两套独立方案共享同一份产品事实与卖点：
   - Listing 图片策划：7 张，每张定「画面主题 / 展示重点 / 图内文案 / 设计备注」
   - A+ 模块策划：最多 7 个模块，轮播至少 3 张
   第一张主图强制白底无文字，文案只能出现在副图与 A+ 里。 */
const BRIEF_STRATEGY = {
  sites: ['US', 'JP', 'UK', 'CA', 'DE', 'FR', 'ES', 'IT'],
  languages: IMAGE_LANGS,
  styles: ['科技感', '简洁', '生活方式', '品牌统一', '高端质感'],
  textModes: [['copy', '图片内有文案'], ['visual', '纯视觉图片']]
};
/* 高级 A+ 默认模板（亚马逊「高级 A+」7 模块结构，合计 11 张图）。
 * 顺序、模块类型、图片数量、营销目的都按官方模板固定，不要随意增删：
 * 高级 A+ 的模块在后台是固定槽位，改顺序会导致上传对不上位置。
 * shots = 该模块需要几张图；轮播类必须 3 张才有导航效果。 */
const APLUS_MODULE_TYPES = [
  { key: 'hero', no: 1, label: '品牌与产品首屏', type: '全幅图片', shots: 1, max: 1,
    purpose: '吸引注意力，建立产品印象',
    desc: '品牌基调 + 产品主视觉同屏',
    textStrategy: '品牌名 + 一句话定位 + 产品全貌' },
  { key: 'pain', no: 2, label: '用户痛点与解决方案', type: '全幅图片', shots: 1, max: 1,
    purpose: '激发购买需求',
    desc: '先呈现痛点场景，再给出产品解法',
    textStrategy: '痛点描述（1 句）+ 解决方式（1 句）' },
  { key: 'threePoints', no: 3, label: '三大核心卖点', type: '导航轮播', shots: 3, min: 3,
    purpose: '强化购买理由',
    desc: '三个卖点各一屏，用轮播导航串联',
    textStrategy: '每屏一个卖点：标题 6 词内 + 支撑证据' },
  { key: 'tech', no: 4, label: '核心技术与差异化优势', type: '全幅图片', shots: 1, max: 1,
    purpose: '建立产品竞争力',
    desc: '把技术参数翻译成买家能感知的优势',
    textStrategy: '技术点 + 带来的实际好处（参数必须来自产品事实）' },
  { key: 'detail', no: 5, label: '产品细节与功能展示', type: '全幅图片', shots: 1, max: 1,
    purpose: '提升产品信任感',
    desc: '局部特写：接口、材质、做工',
    textStrategy: '细节部位名称 + 工艺说明' },
  { key: 'scene', no: 6, label: '多场景使用展示', type: '导航轮播', shots: 3, min: 3,
    purpose: '增强使用代入感',
    desc: '三种真实使用场景轮播',
    textStrategy: '场景标签 + 该场景下解决什么问题' },
  { key: 'faq', no: 7, label: '品牌一年售后和常见问题 FAQ', type: 'Q&A', shots: 1, max: 1,
    purpose: '消除购买顾虑',
    desc: '售后承诺 + 高频疑问解答',
    textStrategy: '3-5 条一问一答，答案必须有事实支撑' }
];
/* 模板图数合计（默认生成 10 张 = 11 - 1 张首屏可与主图复用） */
/* 按模板张数生成空白图位：轮播模块 3 个格子，全幅/QA 1 个 */
function makeShots(n) {
  const k = Math.max(1, Number(n) || 1);
  const out = [];
  for (let i = 0; i < k; i++) out.push({});
  return out;
}
const APLUS_TOTAL_SHOTS = APLUS_MODULE_TYPES.reduce(function (a, m) { return a + (m.shots || 1); }, 0);

function getBrief(projectId) {
  const s = store.load();
  const row = arr(s.listingGenBriefs).filter(function (r) { return r.projectId === projectId; })
    .sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); })[0] || null;
  return { ok: true, plan: row, strategy: BRIEF_STRATEGY, images: IMAGE_PLAN_TYPES,
    aplusModules: APLUS_MODULE_TYPES, langs: IMAGE_LANGS };
}

/* AI 一键生成整套策划案；未配置模型时明确返回，不编造 */
async function planBrief(p) {
  const s = store.load();
  const proj = byId(s.listingGenProjects, p.projectId);
  if (!proj) return { ok: false, error: '项目不存在' };
  const fact = getFact(p.projectId).fact;
  if (!fact) return { ok: false, error: '请先完成产品资料，AI 需要产品事实才能策划' };
  const points = getPoints(p.projectId).points;
  const enabled = points ? arr(points.data.items).filter(function (x) { return x.enabled !== false; }) : [];
  const st = Object.assign({ site: 'US', lang: 'en', style: '科技感', textMode: 'copy' }, p.strategy || {});
  const r = await llm.json([
    { role: 'system', content: '你是亚马逊 Listing 图片与 A+ 内容策划专家。基于产品事实与卖点输出两套独立方案。' +
        '硬性规则：\n1) 第1张主图必须纯白底、无文字、无道具（caption 必须为空字符串）；\n' +
        '2) 副图与 A+ 的文案必须来自产品事实，不得出现未提供的参数；\n' +
        '3) A+ 模块最多 7 个，carousel 模块至少 3 张图，每张图单独一条；\n' +
        '4) 不要与 Listing 副图堆砌同一个卖点，A+ 负责讲体系、Listing 负责讲卖点。\n' +
        '输出 JSON：{"images":[{"key":"main|selling|feature|compat|scene|size|package","theme":"","focus":"","caption":"","note":"","textMode":"copy|visual"}],' +
        '"aplus":[{"key":"hero|fourPoints|carousel|hotspot|detail|compare|brand","title":"","goal":"","imageCaption":"","allowVisual":false,"assets":""}]}' },
    { role: 'user', content: '产品事实：\n' + JSON.stringify(fact.data, null, 1) +
      '\n\n卖点：\n' + JSON.stringify(enabled.map(function (x) { return x.text; }), null, 1) +
      '\n\n策划策略：目标站点 ' + st.site + '，语言 ' + st.lang + '，风格方向 ' + st.style + '，文案策略 ' + st.textMode }
  ], { maxTokens: 3800 });
  if (!r.ok) return r;
  const d = r.data || {};
  const imgByKey = {};
  arr(d.images).forEach(function (x) { if (x && x.key) imgByKey[x.key] = x; });
  const images = IMAGE_PLAN_TYPES.map(function (t, i) {
    const x = imgByKey[t.key] || arr(d.images)[i] || {};
    return {
      key: t.key, no: t.no, label: t.label, allowText: t.allowText,
      theme: short(x.theme || t.desc, 120),
      focus: short(x.focus || '', 300),
      caption: t.allowText ? short(x.caption || '', 200) : '',
      note: short(x.note || '', 400),
      textMode: t.allowText ? (x.textMode === 'visual' ? 'visual' : 'copy') : 'visual'
    };
  });
  const aplus = arr(d.aplus).slice(0, 7).map(function (x, i) {
    const tpl = APLUS_MODULE_TYPES.find(function (t) { return t.key === x.key; }) || APLUS_MODULE_TYPES[i] || APLUS_MODULE_TYPES[0];
    return { key: tpl.key, label: tpl.label, title: short(x.title || tpl.label, 80),
      goal: short(x.goal || tpl.desc, 200), imageCaption: short(x.imageCaption || '', 300),
      allowVisual: !!x.allowVisual, assets: short(x.assets || '', 200), shots: [] };
  });
  const row = arr(s.listingGenBriefs).find(function (x) { return x.projectId === p.projectId; }) ||
    { id: U.id('lgb'), projectId: p.projectId, createdAt: now() };
  row.strategy = st;
  row.items = images;
  row.aplus = aplus;
  row.author = 'ai';
  row.updatedAt = now();
  row.tokens = r.tokens;
  if (!arr(s.listingGenBriefs).some(function (x) { return x.id === row.id; })) s.listingGenBriefs.unshift(row);
  store.save(s);
  return { ok: true, plan: row };
}

function saveBrief(p) {
  const s = store.load();
  const proj = byId(s.listingGenProjects, p.projectId);
  if (!proj) return { ok: false, error: '项目不存在' };
  let row = arr(s.listingGenBriefs).find(function (x) { return x.projectId === p.projectId; });
  if (!row) { row = { id: U.id('lgb'), projectId: p.projectId, items: [], aplus: [], createdAt: now() }; s.listingGenBriefs.unshift(row); }
  if (p.strategy) row.strategy = Object.assign({}, row.strategy || {}, p.strategy);
  if (p.items) {
    row.items = arr(p.items).map(function (x, i) {
      const t = IMAGE_PLAN_TYPES.find(function (y) { return y.key === x.key; }) || IMAGE_PLAN_TYPES[i] || IMAGE_PLAN_TYPES[0];
      return { key: t.key, no: t.no, label: t.label, allowText: t.allowText,
        theme: short(x.theme || '', 120), focus: short(x.focus || '', 300),
        caption: t.allowText ? short(x.caption || '', 200) : '',
        note: short(x.note || '', 400),
        textMode: t.allowText ? (x.textMode === 'visual' ? 'visual' : 'copy') : 'visual' };
    });
  }
  if (p.aplus) {
    row.aplus = arr(p.aplus).map(function (x) {
      return { key: x.key, label: x.label || x.key, title: short(x.title || '', 80),
        goal: short(x.goal || '', 200), imageCaption: short(x.imageCaption || '', 300),
        allowVisual: !!x.allowVisual, assets: short(x.assets || '', 200), shots: arr(x.shots) };
    });
  }
  row.author = row.author === 'ai' ? 'ai' : 'manual';
  row.updatedAt = now();
  store.save(s);
  return { ok: true, plan: row };
}

/* 一键生成图内文案：按每张图的主题与展示重点补标题/副标题/短文案 */
async function briefCaptions(p) {
  const s = store.load();
  const row = arr(s.listingGenBriefs).find(function (x) { return x.projectId === p.projectId; });
  if (!row) return { ok: false, error: '请先生成图文策划' };
  const fact = getFact(p.projectId).fact;
  const st = row.strategy || {};
  const targets = arr(row.items).filter(function (x) { return x.allowText && x.textMode !== 'visual'; });
  if (!targets.length) return { ok: false, error: '当前所有副图都是纯视觉，没有需要生成文案的图片' };
  const r = await llm.json([
    { role: 'system', content: '你是亚马逊图片文案专家。为每张副图写图内文案，语言为 ' + (st.lang || 'en') +
        '，风格 ' + (st.style || '科技感') + '。文案必须来自产品事实，禁止编造参数。' +
        '输出 JSON：{"items":[{"key":"","caption":"","sub":"","bullets":["短文案1","短文案2"]}]}' },
    { role: 'user', content: '产品事实：\n' + JSON.stringify(fact && fact.data || {}, null, 1) +
      '\n\n需要写文案的图片：\n' + JSON.stringify(targets.map(function (x) {
        return { key: x.key, theme: x.theme, focus: x.focus }; }), null, 1) }
  ], { maxTokens: 1800 });
  if (!r.ok) return r;
  const byKey = {};
  arr((r.data || {}).items).forEach(function (x) { if (x && x.key) byKey[x.key] = x; });
  const s2 = store.load();
  const row2 = arr(s2.listingGenBriefs).find(function (x) { return x.projectId === p.projectId; });
  arr(row2.items).forEach(function (x) {
    const g = byKey[x.key];
    if (g) {
      x.caption = short(g.caption || x.caption, 200);
      x.sub = short(g.sub || '', 160);
      x.bullets = arr(g.bullets).slice(0, 3).map(function (b) { return short(b, 60); });
      x.edited = true;
    }
  });
  row2.updatedAt = now();
  store.save(s2);
  return { ok: true, plan: row2, filled: Object.keys(byKey).length };
}

/* 把图片策划与卖点策略同步进 A+ 策划，保持整套内容一致但不重复堆砌卖点 */
function briefSyncAplus(p) {
  const s = store.load();
  const brief = arr(s.listingGenBriefs).find(function (x) { return x.projectId === p.projectId; });
  /* 没有图文策划时，仍然要把 A+ 补齐到标准 7 个模块 ——
     补齐模块是结构问题，不该被"还没做图文策划"挡住。
     只有"补文字"这一步需要 brief。 */
  const used = brief
    ? arr(brief.items).filter(function (x) { return x.caption; }).map(function (x) { return x.label + '：' + x.caption; })
    : [];
  const s2 = store.load();
  let ap = arr(s2.listingGenImagesAplus).find(function (x) { return x.projectId === p.projectId; });
  if (!ap) { ap = { id: U.id('lgap'), projectId: p.projectId, modules: [], createdAt: now() }; s2.listingGenImagesAplus.unshift(ap); }
  /* 补齐缺失模块：A+ 策划是 7 个模块，之前只有"完全没有模块"时才建，
     已经存在 4 个就原样沿用，导致"策划 7 个、神图只有 4 个"。
     现在按类型逐个补齐，已有内容不覆盖。 */
  ap.modules = arr(ap.modules);
  const existKeys = ap.modules.map(function (m) { return m.key; });
  APLUS_MODULE_TYPES.forEach(function (t) {
    if (existKeys.indexOf(t.key) >= 0) return;
    ap.modules.push({
      key: t.key, title: t.label, body: '', imageBrief: t.desc,
      shots: makeShots(t.shots),
      image: null, addedBy: '补齐'
    });
  });
  /* 按标准顺序排，避免新补的模块跑到最后 */
  const order = APLUS_MODULE_TYPES.map(function (t) { return t.key; });
  ap.modules.sort(function (a, b) {
    const ia = order.indexOf(a.key), ib = order.indexOf(b.key);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  arr(ap.modules).forEach(function (m) {
    if (!m.body && used.length) m.body = '（与 Listing 呼应，不重复同一卖点）\n' + used.slice(0, 3).join('\n');
  });
  ap.updatedAt = now();
  s2.listingGenImagesAplus = arr(s2.listingGenImagesAplus);
  store.save(s2);
  return { ok: true, aplus: ap, synced: used.length };
}

/* ================= 图片编辑与微调（一键换文字 / 局部 / 重生成 / 风格） ================= */
/* 作用范围：one = 仅当前；selected = 选中的多张；all = 整套 */
function editScopeItems(row, scope, keys) {
  const items = arr(row.items);
  if (scope === 'all') return items.filter(function (x) { return x.allowText !== false; });
  if (scope === 'selected') return items.filter(function (x) { return arr(keys).indexOf(x.key) >= 0 && x.allowText !== false; });
  return items.filter(function (x) { return arr(keys).indexOf(x.key) >= 0; });
}

/* 一键更换文字：批量改文案与语言，尽量保留原有排版（提示词层面不改布局） */
async function bulkText(p) {
  const s = store.load();
  const row = arr(s.listingGenImages).find(function (x) { return x.projectId === p.projectId; });
  if (!row) return { ok: false, error: '请先生成图片策划' };
  const scope = p.scope === 'all' || p.scope === 'selected' ? p.scope : 'one';
  const targets = editScopeItems(row, scope, p.keys);
  if (!targets.length) return { ok: false, error: '没有可改文字的图片（主图按亚马逊规范不能有文字）' };
  if (!llm.textConfigured()) return { ok: false, code: 'TEXT_MODEL_NOT_CONFIGURED', error: '文本模型未配置，无法自动改写图内文字' };
  const langLabel = (IMAGE_LANGS.find(function (l) { return l.key === p.lang; }) || {}).label || p.lang || '英语';
  const r = await llm.json([
    { role: 'system', content: '你是亚马逊图片文案本地化专家。把每张图的图内文案改成指定语言，' +
        '要求：含义不变、长度适配原排版、不做直译腔、不新增未提供的参数。' +
        '输出 JSON：{"items":[{"key":"","caption":"","promptPatch":"给绘图模型的文字替换说明（英文，强调保持布局与产品主体不变）"}]}' },
    { role: 'user', content: '目标语言：' + langLabel + '\n现有文案：\n' + JSON.stringify(targets.map(function (x) {
      return { key: x.key, label: x.label, caption: x.caption, visual: x.visual }; }), null, 1) }
  ], { maxTokens: 2000 });
  if (!r.ok) return r;
  const byKey = {};
  arr((r.data || {}).items).forEach(function (x) { if (x && x.key) byKey[x.key] = x; });
  const s2 = store.load();
  const row2 = arr(s2.listingGenImages).find(function (x) { return x.projectId === p.projectId; });
  const changed = [];
  arr(row2.items).forEach(function (x) {
    const g = byKey[x.key];
    if (!g) return;
    x.caption = short(g.caption || x.caption, 200);
    x.promptPatch = short(g.promptPatch || '', 600);
    x.lang = p.lang;
    x.edited = true;
    /* 换字后原图已过期，标为待重生成，避免把旧图当新文案用 */
    if (x.status === 'generated' || x.status === 'uploaded') x.status = 'text-changed';
    changed.push(x.key);
  });
  row2.lang = p.lang;
  row2.updatedAt = now();
  store.save(s2);
  return { ok: true, plan: row2, changed: changed, scope: scope };
}

/* 局部修改：记录框选区域与修改要求，生成时只重绘该区域 */
function regionEdit(p) {
  const s = store.load();
  const row = arr(s.listingGenImages).find(function (x) { return x.projectId === p.projectId; });
  if (!row) return { ok: false, error: '请先生成图片策划' };
  const item = arr(row.items).find(function (x) { return x.key === p.key; });
  if (!item) return { ok: false, error: '未找到该图片项' };
  const box = p.box || {};
  const x = Number(box.x), y = Number(box.y), w = Number(box.w), h = Number(box.h);
  if (!(w > 0 && h > 0) || x < 0 || y < 0 || x + w > 1.001 || y + h > 1.001) {
    return { ok: false, error: '请先在图片上框选要修改的区域' };
  }
  if (!String(p.instruction || '').trim()) return { ok: false, error: '请说明这块区域要改成什么' };
  item.region = { box: { x: x, y: y, w: w, h: h }, instruction: short(p.instruction, 300),
    kind: p.kind || 'other', protectRest: true, at: now() };
  /* 局部修改严格保护未选中区域：提示词里显式约束 */
  item.promptPatch = 'ONLY modify the selected region (' + Math.round(w * 100) + '%x' + Math.round(h * 100) +
    '% at ' + Math.round(x * 100) + ',' + Math.round(y * 100) + '%): ' + short(p.instruction, 240) +
    '. Keep EVERYTHING outside the selection pixel-identical: same product, same text, same lighting, same layout.';
  row.updatedAt = now();
  store.save(s);
  return { ok: true, item: item };
}

/* 风格微调：统一色调/字体/排版/背景 */
function styleTune(p) {
  const s = store.load();
  const row = arr(s.listingGenImages).find(function (x) { return x.projectId === p.projectId; });
  if (!row) return { ok: false, error: '请先生成图片策划' };
  const scope = p.scope === 'one' ? 'one' : (p.scope === 'selected' ? 'selected' : 'all');
  const targets = editScopeItems(row, scope === 'all' ? 'all' : scope, p.keys);
  if (!targets.length) return { ok: false, error: '没有可调整的图片' };
  const style = short(p.style || '', 60);
  if (!style) return { ok: false, error: '请选择或输入风格方向' };
  row.style = { style: style, palette: short(p.palette || '', 60), font: short(p.font || '', 60), at: now() };
  arr(row.items).forEach(function (x) {
    if (targets.some(function (t) { return t.key === x.key; })) {
      x.stylePatch = 'Unify visual style: ' + style + (p.palette ? ', palette ' + short(p.palette, 40) : '') +
        (p.font ? ', typography ' + short(p.font, 40) : '') + '. Keep product appearance and facts unchanged.';
      if (x.status === 'generated') x.status = 'styled';
    }
  });
  row.updatedAt = now();
  store.save(s);
  return { ok: true, plan: row, applied: targets.length };
}

function getImages(projectId) {
  const s = store.load();
  const row = arr(s.listingGenImages).filter(function (r) { return r.projectId === projectId; })
    .sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); })[0] || null;
  return { ok: true, plan: row, types: IMAGE_PLAN_TYPES, imageModel: llm.status().image };
}

async function planImages(p) {
  const s = store.load();
  const proj = byId(s.listingGenProjects, p.projectId);
  if (!proj) return { ok: false, error: '项目不存在' };
  const fact = getFact(p.projectId).fact;
  const points = getPoints(p.projectId).points;
  if (!fact) return { ok: false, error: '请先完成产品资料' };
  const enabled = points ? arr(points.data.items).filter(function (x) { return x.enabled !== false; }) : [];
  const brief = getBrief(p.projectId).plan;
  const briefItems = brief && arr(brief.items).length ? arr(brief.items) : null;
  const lang = (p.lang || (proj.lang) || 'en');
  const styleDir = p.styleDir || (proj.styleDir) || '科技感';
  const r = await llm.json([
    { role: 'system', content: '你是亚马逊商品图片策划与 AI 绘图提示词专家。' +
        '按亚马逊 7 张主图标准输出策划：第1张纯白底主图（无任何文字），第2-7张副图。' +
        '硬性要求：画面中的产品外观、接口、按钮、尺寸、配件必须与产品事实一致，不得虚构；' +
        '第1张必须纯白背景、无文字、无水印、无道具、产品占画面85%以上。\n' +
        '提示词写法铁律（图像模型会照字面理解，写错就出废图）：\n' +
        'a) 需要画面出现文字时，必须把**要显示的确切英文文案**用引号写在 prompt 里（例如 with the text "Two Ports"）；' +
        '不要既要求出现说明书/包装又不给它正确的文字，否则模型会画出乱码字母；\n' +
        'b) 不需要文字的画面才写 no text；同一句里不要既写 no text 又描述含文字的物品；\n' +
        'c) 包装清单图（package）只能出现产品事实 packageList 里的物品，逐项列清并写明 exactly N items，' +
        '说明书/包装盒要么不给，要么写清 only plain cover without any text；\n' +
        'd) 每张图的 prompt 都要重复产品关键外观（颜色、材质、形状、接口），保证 7 张是同一个产品；\n' +
        'e) prompt 用英文，80-120 词，不要写 8K/ultra HD 这类空话，改成具体的灯光、角度、背景描述。' +
        '输出 JSON：{"items":[{"key":"main|selling|feature|compat|scene|size|package","theme":"画面主题","focus":"展示重点","caption":"图内文案(主图必须为空)","note":"设计备注","prompt":"英文绘图提示词"}]}' },
    { role: 'user', content: '产品事实：\n' + JSON.stringify(fact.data, null, 1) +
      '\n\n已确认卖点：\n' + JSON.stringify(enabled.map(function (x) { return x.text; }), null, 1) +
      '\n\n目标站点：' + lang + '；风格方向：' + styleDir +
      (briefItems ? '\n\n已确认的图片策划（请沿用其主题与文案）：\n' + JSON.stringify(briefItems.map(function (x) {
        return { key: x.key, theme: x.theme, focus: x.focus, caption: x.caption }; }), null, 1) : '') +
      '\n\n请为 7 种图片各输出一条策划（key 依次为 main/selling/feature/compat/scene/size/package）。' }
  ], { maxTokens: 3600 });
  if (!r.ok) return r;
  const byKey = {};
  arr((r.data || {}).items).forEach(function (x) { if (x && x.key) byKey[x.key] = x; });
  const prevRow = arr(s.listingGenImages).find(function (x) { return x.projectId === p.projectId; });
  const prevByKey = {};
  arr(prevRow && prevRow.items).forEach(function (x) { if (x && x.key) prevByKey[x.key] = x; });
  const items = IMAGE_PLAN_TYPES.map(function (t, i) {
    const x = byKey[t.key] || arr((r.data || {}).items)[i] || {};
    /* 已经出过图的项：重新生成提示词时保留图片与状态，避免白花一次出图成本 */
    const prev = prevByKey[t.key] || {};
    const keep = !!(prev.image && (prev.image.b64 || prev.image.url));
    return {
      key: t.key, no: t.no, label: t.label, allowText: t.allowText, spec: t.spec,
      theme: short(x.theme || t.desc, 120),
      focus: short(x.focus || '', 300),
      visual: short(x.note || x.visual || '', 500),
      caption: t.allowText ? short(x.caption || '', 200) : '',
      prompt: short(x.prompt || '', 1400),
      status: keep ? 'generated' : 'planned', imageId: keep ? (prev.imageId || null) : null,
      image: keep ? prev.image : null, error: keep ? (prev.error || null) : null,
      qc: keep ? (prev.qc || null) : null,
      edited: false, refImages: arr(prev.refImages)
    };
  });
  const existing = arr(s.listingGenImages).find(function (x) { return x.projectId === p.projectId; });
  const row = existing || { id: U.id('lgi'), projectId: p.projectId, createdAt: now() };
  row.items = items;
  row.lang = lang;
  row.styleDir = styleDir;
  row.updatedAt = now();
  row.tokens = r.tokens;
  if (!existing) s.listingGenImages.unshift(row);
  store.save(s);
  return { ok: true, plan: row, imageModel: llm.status().image };
}

function saveImagePlan(p) {
  const s = store.load();
  const proj = byId(s.listingGenProjects, p.projectId);
  if (!proj) return { ok: false, error: '项目不存在' };
  let row = arr(s.listingGenImages).find(function (x) { return x.projectId === p.projectId; });
  if (!row) {
    // 允许在没有模型的情况下手工编写策划（author 标记为 manual）
    row = { id: U.id('lgi'), projectId: p.projectId, items: [], createdAt: now(), author: 'manual' };
    s.listingGenImages.unshift(row);
  }
  if (p.items) {
    /* 保存策划时同样要保留已出好的图：只改文字不能把图弄丢 */
    const prevMap = {};
    arr(row.items).forEach(function (x) { if (x && x.key) prevMap[x.key] = x; });
    row.items = arr(p.items).map(function (x, i) {
      const t = IMAGE_PLAN_TYPES.find(function (y) { return y.key === x.key; }) || IMAGE_PLAN_TYPES[i] || IMAGE_PLAN_TYPES[0];
      const prev = prevMap[t.key] || {};
      const keep = !!(prev.image && (prev.image.b64 || prev.image.url));
      return {
        key: t.key, no: t.no, label: x.label || t.label, allowText: t.allowText, spec: t.spec,
        theme: short(x.theme || t.desc, 120),
        focus: short(x.focus || '', 300),
        visual: short(x.visual || x.note || '', 500),
        /* 主图按亚马逊规范不得出现任何文字，统一清空 */
        caption: t.allowText ? short(x.caption || '', 200) : '',
        prompt: short(x.prompt || '', 1400),
        status: (x.status && x.status !== 'planned') ? x.status : (keep ? 'generated' : 'planned'),
        image: keep ? prev.image : (x.image || null),
        qc: keep ? (prev.qc || null) : (x.qc || null),
        error: keep ? (prev.error || null) : null,
        imageId: x.imageId || (keep ? prev.imageId : null) || null, edited: true,
        refImages: arr(x.refImages)
      };
    });
  }
  row.updatedAt = now();
  store.save(s);
  return { ok: true, plan: row };
}

/* 真实调用图片模型；未配置时返回明确状态 */
/* 成图自检：不看画面内容（那需要视觉模型），只按规格做可判定的检查：
   主图必须有图且提示词里是白底无字；副图要检查提示词是否包含要展示的文字；
   任何一张只要提示词里出现「说明书/包装」但没给确切文字，就提醒可能出现乱码。
   返回 { pass, issues[] }，issues 会显示在图片卡片上，不冒充「已完成」。 */
function qcImage(item) {
  const issues = [];
  const prompt = String(item.prompt || '');
  const label = String(item.label || item.key || '');
  if (!item.image || (!item.image.b64 && !item.image.url)) {
    issues.push('没有拿到图片数据');
  }
  if (item.key === 'main') {
    if (!/(white|纯白|255)/i.test(prompt)) issues.push('主图提示词未声明纯白背景');
    const banned = /(^|[^a-z])(text|logo|watermark|badge)(?![a-z])/i.test(prompt.replace(/no\s+(text|logo|watermark|badge)/gi, ''));
    if (banned) issues.push('主图提示词含文字/Logo 要求');
  }
  if (item.key === 'package' && /manual|box|packaging/i.test(prompt) && !/"[^"]{2,}"/.test(prompt)) {
    issues.push('包装图出现说明书/包装盒但没给确切文字，可能生成乱码');
  }
  /* 副图要求画面出现文字：文生图模型（尤其 flux-schnell）常把英文渲染成乱码字母。
    这里如实标出风险，提示改用能渲染文字的模型，或改成纯视觉图 + 后期排版加字。 */
  if (item.key !== 'main' && /"[^"]{2,}"/.test(prompt) && /text|word|label|caption|typography|icon/i.test(prompt)) {
    issues.push('提示词要求画面内出现文字：当前模型可能渲染成乱码，建议改用能画字的模型，或改为纯视觉图后期加字');
  }
  /* 有图内文案却没写进提示词：模型多半不会照文案画 */
  if (item.key !== 'main' && item.allowText && item.caption) {
    const head = String(item.caption).slice(0, Math.min(18, String(item.caption).length));
    if (head && prompt.indexOf(head) < 0) {
      issues.push('图内文案「' + String(item.caption).slice(0, 24) + '」没有写进提示词，成图可能没有这段文字');
    }
  }
  return { pass: issues.length === 0, issues: issues, at: now() };
}

async function generateImage(p) {
  const s = store.load();
  const row = arr(s.listingGenImages).find(function (x) { return x.projectId === p.projectId; });
  if (!row) return { ok: false, error: '请先生成图片策划' };
  const item = arr(row.items).find(function (x) { return x.key === p.key; });
  if (!item) return { ok: false, error: '未找到该图片项' };
  if (!llm.imageConfigured()) {
    return { ok: false, code: 'IMAGE_MODEL_NOT_CONFIGURED',
      error: '图片生成模型未配置。策划与提示词已就绪，可在「模型连接器配置」中接入图片模型后一键生成，或先手动上传图片。' };
  }
  item.status = 'generating';
  store.save(s);
  const r = await llm.image(item.prompt);
  const s2 = store.load();
  const row2 = arr(s2.listingGenImages).find(function (x) { return x.projectId === p.projectId; });
  const item2 = row2 && arr(row2.items).find(function (x) { return x.key === p.key; });
  if (!r.ok) {
    if (item2) { item2.status = 'failed'; item2.error = short(r.error, 200); }
    store.save(s2);
    return r;
  }
  if (item2) {
    item2.status = 'generated';
    item2.image = { b64: r.b64 || null, url: r.url || null, model: r.model, size: r.size, at: now() };
    item2.error = null;
    /* 成图自检：按这张图的规格做轮廓级检查，把明显废图标出来，不让人以为已经可用 */
    item2.qc = qcImage(item2);
  }
  store.save(s2);
  return { ok: true, item: item2, model: r.model };
}

/* 手动上传真实图片（base64 data URL） */
function uploadImage(p) {
  const s = store.load();
  const row = arr(s.listingGenImages).find(function (x) { return x.projectId === p.projectId; });
  if (!row) return { ok: false, error: '请先生成图片策划' };
  const item = arr(row.items).find(function (x) { return x.key === p.key; });
  if (!item) return { ok: false, error: '未找到该图片项' };
  if (!p.dataUrl || !/^data:image\//.test(p.dataUrl)) return { ok: false, error: '请上传图片文件' };
  if (p.dataUrl.length > 6e6) return { ok: false, error: '图片过大（上限约 4MB）' };
  item.status = 'uploaded';
  item.image = { dataUrl: p.dataUrl, at: now(), source: 'manual-upload' };
  row.updatedAt = now();
  store.save(s);
  return { ok: true, item: item };
}

/* ================= STEP 05 A+ 策划 ================= */
/* 旧的四模块模板（features/scenes/specs）已废弃，统一改用 APLUS_MODULE_TYPES。
   这里保持同一份数据源，避免"策划 7 个、接口返回 4 个"的两套口径。 */
const APLUS_TEMPLATES = APLUS_MODULE_TYPES.map(function (m) {
  return { key: m.key, label: m.label, desc: m.desc, type: m.type, shots: m.shots, purpose: m.purpose, no: m.no };
});

/* 统一取「最新一份」A+ 记录：getAplus / 出图必须指向同一条，否则图写进旧记录、页面却读新记录 → 图看不见 */
function latestAplusRow(s, projectId) {
  return arr(s.listingGenImagesAplus).filter(function (r) { return r.projectId === projectId; })
    .sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); })[0] || null;
}

function getAplus(projectId) {
  const s = store.load();
  const row = latestAplusRow(s, projectId);
  return { ok: true, plan: row, templates: APLUS_TEMPLATES, imageModel: llm.status().image };
}

async function planAplus(p) {
  const s = store.load();
  const proj = byId(s.listingGenProjects, p.projectId);
  if (!proj) return { ok: false, error: '项目不存在' };
  const fact = getFact(p.projectId).fact;
  const points = getPoints(p.projectId).points;
  if (!fact) return { ok: false, error: '请先完成产品事实表' };
  const enabled = points ? arr(points.data.items).filter(function (x) { return x.enabled !== false; }) : [];
  /* A+ 面向目标站点买家：标题/正文/图内说明一律用站点语言；只有绘图 prompt 用英文（模型只认英文） */
  const siteCode = String(p.lang || p.site || arr(proj.sites)[0] || 'US').toUpperCase();
  const site = siteByCode(siteCode) || SITES[0];
  const langLabel = site.langLabel;
  const r = await llm.json([
    { role: 'system', content: '你是亚马逊 ' + site.name + '（' + langLabel + '）的本土化 A+ 内容策划专家。' +
        '必须直接使用' + langLabel + '撰写 title（模块标题）、body（正文文案）、imageBrief（图片说明文字），' +
        '符合当地买家表达习惯，不要输出中文（除非目标语言就是中文），不要机器直译。' +
        '每个模块包含：模板类型、标题、正文文案、图片说明、绘图提示词。' +
        '绘图提示词 prompt 必须用英文（绘图模型只识别英文），80-120 词，描述具体画面、灯光、角度、背景。' +
        '不得虚构参数或认证。' +
        /* 中文释义：给不懂外语的运营看，不额外花钱（同一次调用产出） */
        '另外每个模块要给 titleZh/bodyZh/imageBriefZh 三个中文字段，是上面英文字段的中文意思对照，' +
        '要求准确、通顺、不要逐字硬译，让运营一眼知道这屏在讲什么卖点。' +
        '输出 JSON：{"modules":[{"key":"","title":"","body":"","imageBrief":"","prompt":"","titleZh":"","bodyZh":"","imageBriefZh":""}]}' },
    { role: 'user', content: '【目标站点】' + site.name + '（' + langLabel + '）。所有 title/body/imageBrief 必须用' + langLabel + '书写。' +
      '\n\n产品事实：\n' + JSON.stringify(fact.data, null, 1) +
      '\n\n卖点：\n' + JSON.stringify(enabled.map(function (x) { return x.text; }), null, 1) +
      '\n\n请严格按以下 7 个模块输出（key 必须用这些值，顺序不变）：\n' +
      APLUS_MODULE_TYPES.map(function (t, i) {
        return (i + 1) + '. ' + t.key + '（' + t.label + '）— ' + t.desc + '；文字策略：' + t.textStrategy;
      }).join('\n') +
      '\n\n文案语言为' + langLabel + '，绘图 prompt 用英文，中文字段用中文。' }
  ], { maxTokens: 2600 });
  if (!r.ok) return r;
  const modules = arr((r.data || {}).modules).map(function (x, i) {
    const tpl = APLUS_MODULE_TYPES.find(function (t) { return t.key === x.key; }) || APLUS_MODULE_TYPES[0];
    return { id: 'ap_' + i, key: x.key || 'hero', title: short(x.title || '', 120), body: short(x.body || '', 900),
      imageBrief: short(x.imageBrief || '', 500), prompt: short(x.prompt || '', 1000),
      /* 轮播类按模板给 3 个格子，其余 1 个 */
      shots: makeShots(tpl.shots), moduleType: tpl.type, purpose: tpl.purpose,
      /* 中文对照：老数据没有就用空串，前端会优雅降级 */
      titleZh: short(x.titleZh || '', 200), bodyZh: short(x.bodyZh || '', 1200),
      imageBriefZh: short(x.imageBriefZh || '', 600),
      status: 'planned', order: i, edited: false, image: null };
  });
  /* 兜底：模型少给模块时按标准 7 个补齐，不再出现"策划 7 个、出图 4 张" */
  const gotKeys = modules.map(function (m) { return m.key; });
  APLUS_MODULE_TYPES.forEach(function (t, i) {
    if (gotKeys.indexOf(t.key) >= 0) return;
    modules.push({ id: 'ap_fill_' + i, key: t.key, title: t.label, body: '', imageBrief: t.desc,
      prompt: '', titleZh: t.label, bodyZh: '', imageBriefZh: t.desc,
      shots: makeShots(t.shots), moduleType: t.type, purpose: t.purpose,
      status: 'planned', order: modules.length, edited: false, image: null, addedBy: '补齐' });
  });
  const _order = APLUS_MODULE_TYPES.map(function (t) { return t.key; });
  modules.sort(function (a, b) { return _order.indexOf(a.key) - _order.indexOf(b.key); });
  modules.forEach(function (m, i) { m.order = i; });
  const existing = arr(s.listingGenImagesAplus).find(function (x) { return x.projectId === p.projectId; });
  const row = existing || { id: U.id('lga'), projectId: p.projectId, createdAt: now() };
  row.modules = modules;
  row.site = site.code;
  row.lang = site.lang;
  row.langLabel = langLabel;
  row.updatedAt = now();
  row.tokens = r.tokens;
  if (!existing) s.listingGenImagesAplus.unshift(row);
  store.save(s);
  return { ok: true, plan: row, imageModel: llm.status().image };
}

function saveAplus(p) {
  const s = store.load();
  const proj = byId(s.listingGenProjects, p.projectId);
  if (!proj) return { ok: false, error: '项目不存在' };
  let row = arr(s.listingGenImagesAplus).find(function (x) { return x.projectId === p.projectId; });
  if (!row) {
    row = { id: U.id('lga'), projectId: p.projectId, modules: [], createdAt: now(), author: 'manual' };
    s.listingGenImagesAplus.unshift(row);
  }
  if (p.modules) {
    row.modules = arr(p.modules).map(function (x, i) {
      return { id: x.id || ('ap_' + i), key: x.key || 'hero', title: short(x.title || '', 120),
        body: short(x.body || '', 900), imageBrief: short(x.imageBrief || '', 500), prompt: short(x.prompt || '', 1000),
        status: x.status || 'planned', order: i, edited: true, image: x.image || null };
    });
  }
  row.updatedAt = now();
  store.save(s);
  return { ok: true, plan: row };
}

/* ================= STEP 06 合规审核 ================= */
async function runAudit(p) {
  const s = store.load();
  const proj = byId(s.listingGenProjects, p.id || p.projectId);
  if (!proj) return { ok: false, error: '项目不存在' };
  const fact = getFact(proj.id).fact;
  const points = getPoints(proj.id).points;
  const copies = arr(s.listingGenCopies).filter(function (c) { return c.projectId === proj.id; });
  const images = arr(s.listingGenImages).filter(function (c) { return c.projectId === proj.id; })[0];
  const aplus = arr(s.listingGenImagesAplus).filter(function (c) { return c.projectId === proj.id; })[0];

  const findings = [];
  // 1) 确定性检查：字符/字节/关键词覆盖（不依赖模型）
  copies.forEach(function (c) {
    const chk = checkCopy({ projectId: proj.id, site: c.site });
    arr(chk.checks).forEach(function (x) {
      if (!x.pass) findings.push({ id: U.id('f'), severity: 'P2', scope: '文案 · ' + c.site,
        type: '限制校验', title: x.name + ' 未通过', detail: x.name + ' = ' + x.value + '（上限 ' + x.limit + ' ' + (x.unit || '') + '）',
        source: '确定性校验（Amazon 公开字符限制）', needManual: false });
    });
    if (arr(chk.missing).length) {
      findings.push({ id: U.id('f'), severity: 'P3', scope: '文案 · ' + c.site, type: '关键词覆盖',
        title: '部分关键词未覆盖', detail: '未覆盖：' + arr(chk.missing).slice(0, 8).join('、'),
        source: '关键词比对', needManual: false });
    }
  });
  // 2) 素材缺失
  if (images) {
    const missingImg = arr(images.items).filter(function (x) { return x.status === 'planned' || x.status === 'failed'; });
    if (missingImg.length) findings.push({ id: U.id('f'), severity: 'P2', scope: '图片', type: '素材缺失',
      title: '图片尚未产出 ' + missingImg.length + ' 张', detail: missingImg.map(function (x) { return x.label; }).join('、'),
      source: '图片策划状态', needManual: true });
  } else {
    findings.push({ id: U.id('f'), severity: 'P2', scope: '图片', type: '素材缺失', title: '尚无图片策划',
      detail: '请完成 STEP 04', source: '工作流状态', needManual: true });
  }

  // 3) 模型审核（未配置时明确标注为「待人工审核」而非「通过」）
  let aiResult = null;
  if (llm.textConfigured() && copies.length) {
    const payload = copies.map(function (c) {
      return { site: c.site, title: c.contents.title, bullets: c.contents.bullets,
        description: typeof c.contents.description === 'string' ? c.contents.description : '' };
    });
    const r = await llm.json([
      { role: 'system', content: '你是亚马逊合规审核员。检查文案是否存在：夸大功效、绝对化用语、未经证实的认证或参数、医疗/安全违规宣称、与产品事实不符。' +
          '只依据给出的产品事实判断。输出 JSON：{"issues":[{"severity":"P1|P2|P3","site":"","field":"","quote":"","reason":"","suggestion":""}],"summary":""}' },
      { role: 'user', content: '产品事实：\n' + JSON.stringify(fact ? fact.data : {}, null, 1) + '\n\n待审文案：\n' + JSON.stringify(payload, null, 1) }
    ], { maxTokens: 2200 });
    if (r.ok) {
      aiResult = r.data;
      arr((r.data || {}).issues).forEach(function (x) {
        findings.push({ id: U.id('f'), severity: x.severity || 'P2', scope: '文案 · ' + (x.site || ''),
          type: '营销表述', title: short(x.reason || '表述风险', 80),
          detail: '原文「' + short(x.quote || '', 80) + '」；建议：' + short(x.suggestion || '', 160),
          source: '模型审核', needManual: true });
      });
    } else {
      findings.push({ id: U.id('f'), severity: 'P2', scope: '全局', type: '模型审核',
        title: '文案合规审核未执行', detail: r.error, source: '模型调用失败', needManual: true });
    }
  } else {
    findings.push({ id: U.id('f'), severity: 'P2', scope: '全局', type: '模型审核',
      title: '营销表述审核需人工完成', detail: '未配置文本模型，已跳过模型审核；请人工逐条核对营销表述。',
      source: '文本模型未配置', needManual: true });
  }

  // 4) 平台规则来源说明（真实标注，不假装实时规则库）
  const rules = [
    { name: '标题字符限制', detail: '日本站 50 字符，其他站点 200 字符', source: 'Amazon 卖家平台商品信息规范', updatedAt: '2026-11' },
    { name: 'Search Terms 字节限制', detail: '不超过 250 字节', source: 'Amazon 后台搜索词规范', updatedAt: '2026-11' },
    { name: '禁用表述', detail: '绝对化用语、未证实认证、医疗功效宣称', source: 'Amazon 商品详情页规则', updatedAt: '需人工核对最新版本' }
  ];

  const row = { id: U.id('lga2'), projectId: proj.id, findings: findings, rules: rules,
    summary: { total: findings.length, P1: findings.filter(function (f) { return f.severity === 'P1'; }).length,
      P2: findings.filter(function (f) { return f.severity === 'P2'; }).length,
      P3: findings.filter(function (f) { return f.severity === 'P3'; }).length,
      needManual: findings.filter(function (f) { return f.needManual; }).length },
    aiSummary: aiResult ? short(aiResult.summary || '', 500) : null,
    at: now() };
  s.listingGenAudits.unshift(row);
  store.save(s);
  return { ok: true, audit: row };
}

function getAudit(projectId) {
  const s = store.load();
  const row = arr(s.listingGenAudits).filter(function (r) { return r.projectId === projectId; })[0] || null;
  return { ok: true, audit: row };
}

/* 合规危险点自动修正：读取最近一次合规报告的红色 finding，按站点用文本模型重写文案，
   同时清理主图/A+ 提示词里的违规词（加字/logo/水印/促销），写回真实数据后重新审核。
   只修正可定位的文案与提示词；认证/事实一致性类问题不动内容，留给人工补证，避免编造。 */
async function autoFixAudit(p) {
  const s = store.load();
  const proj = byId(s.listingGenProjects, p.projectId);
  if (!proj) return { ok: false, error: '项目不存在' };
  const audits = arr(s.complianceAudits).filter(function (x) { return x.projectId === proj.id; })
    .sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
  const latest = audits[0];
  if (!latest) return { ok: false, error: '请先执行合规审核' };
  const red = arr(latest.findings).filter(function (f) { return f.risk_level === 'red'; });
  if (!red.length) return { ok: true, fixed: 0, message: '没有红色危险点需要修正' };

  const fixes = [];
  /* 1) 文案类：按站点分组，用模型重写 title/bullets/description/searchTerms */
  const bySite = {};
  red.forEach(function (f) {
    const m = String(f.location || '').match(/(US|JP|UK|DE|FR|IT|ES|CA|AU|MX)\b/);
    const site = m ? m[1] : '';
    if (!site) return; /* 图片/A+ 等非站点文案单独处理 */
    bySite[site] = bySite[site] || [];
    bySite[site].push(f);
  });
  for (const site of Object.keys(bySite)) {
    const row = arr(s.listingGenCopies).find(function (c) { return c.projectId === proj.id && c.site === site; });
    if (!row) continue;
    const probs = bySite[site].map(function (f) {
      return '位置：' + f.location + '｜命中：' + (f.original_content || '') + '｜原因：' + f.reason + '｜依据：' + f.recommended_action;
    }).join('\n');
    const contents = row.contents || {};
    const r = await llm.json([
      { role: 'system', content: '你是亚马逊 Listing 合规改写专家。根据违规点重写文案，必须删除促销词、价格、折扣、联系方式、评价引导、特殊字符(!$?_{}^¬¦)、绝对化与无证据认证，改为客观产品事实。' +
          '严格遵守站点字符限制：标题≤200 字符、五点每条≤500 且共 5 条、描述≤2000、Search Terms≤250 字节。不得虚构参数。' +
          '只输出 JSON：{"title":"","bullets":["5条"],"description":"","searchTerms":""}。' },
      { role: 'user', content: '违规点：\n' + probs + '\n\n当前文案：\n' +
          JSON.stringify({ title: contents.title, bullets: contents.bullets, description: contents.description, searchTerms: contents.searchTerms }, null, 1) }
    ], { maxTokens: 2600 });
    if (!r.ok) { fixes.push({ site: site, ok: false, error: r.error }); continue; }
    const d = r.data || {};
    const next = {};
    if (d.title) next.title = short(String(d.title), 200);
    if (arr(d.bullets).length) next.bullets = arr(d.bullets).slice(0, 5).map(function (b) { return short(b, 500); });
    if (d.description) next.description = short(d.description, 2000);
    if (d.searchTerms) next.searchTerms = short(d.searchTerms, 250);
    const s2 = store.load();
    const row2 = arr(s2.listingGenCopies).find(function (c) { return c.projectId === proj.id && c.site === site; });
    if (row2) {
      row2.contents = Object.assign({}, row2.contents, next);
      Object.keys(next).forEach(function (k) { row2.edited = Object.assign({}, row2.edited, { [k]: true }); });
      row2.updatedAt = now();
      store.save(s2);
      fixes.push({ site: site, ok: true, fields: Object.keys(next) });
    }
  }
  /* 2) 图片/A+ 提示词：去掉「加字/Logo/水印/促销」类要求，改为纯白底产品构图 */
  const promptLocated = red.filter(function (f) { return /提示词|主图|A\+/.test(f.location || '') && /文字|Logo|水印|角标|促销|评价/i.test((f.reason || '') + (f.original_content || '')); });
  let promptFixed = 0;
  if (promptLocated.length) {
    const s3 = store.load();
    const clean = function (txt) {
      return String(txt || '').replace(/[^。.\n]*?(加|添加|包含|带)(文字|文案|slogan|logo|Logo|水印|角标|促销|价格|五星|星星)[^。.\n]*?[。.]?/g, '')
        .replace(/text overlay|with text|add text|logo|watermark|badge|sale|discount|five stars?/gi, '')
        .replace(/\s{2,}/g, ' ').trim();
    };
    const imgs = arr(s3.listingGenImages).find(function (x) { return x.projectId === proj.id; });
    if (imgs) arr(imgs.items).forEach(function (it) {
      if (String(it.prompt || '').match(/text|logo|watermark|水印|文字|角标|促销/i)) {
        it.prompt = clean(it.prompt) + ' Pure white background, product only, no text, no logo, no watermark.';
        promptFixed++;
      }
    });
    const ap = arr(s3.listingGenImagesAplus).find(function (x) { return x.projectId === proj.id; });
    if (ap) arr(ap.modules).forEach(function (m) {
      if (String(m.prompt || '').match(/text|logo|watermark|水印|文字|角标|促销/i)) {
        m.prompt = clean(m.prompt);
        promptFixed++;
      }
    });
    if (promptFixed) store.save(s3);
  }
  /* 3) 重新审核，给出修正后的真实结果 */
  const re = await runAudit({ projectId: proj.id });
  return { ok: true, fixed: fixes.length + promptFixed, fixes: fixes, promptFixed: promptFixed,
    reAudit: re.ok ? { audit: re.audit } : null,
    message: '已按红色危险点重写 ' + fixes.length + ' 个站点文案、清理 ' + promptFixed + ' 条图片提示词，并重新审核' };
}

function getAudit(projectId) {
  const s = store.load();
  const row = arr(s.listingGenAudits).filter(function (r) { return r.projectId === projectId; })[0] || null;
  return { ok: true, audit: row };
}

/* ================= 上游变更 → 下游标记 ================= */
function markDownstream(s, projectId, reason) {
  const affected = [];
  const copies = arr(s.listingGenCopies).filter(function (c) { return c.projectId === projectId; });
  copies.forEach(function (c) { c.stale = { reason: reason, at: now() }; affected.push('文案 · ' + c.site); });
  const imgs = arr(s.listingGenImages).filter(function (c) { return c.projectId === projectId; });
  imgs.forEach(function (c) { c.stale = { reason: reason, at: now() }; affected.push('图片策划'); });
  const ap = arr(s.listingGenImagesAplus).filter(function (c) { return c.projectId === projectId; });
  ap.forEach(function (c) { c.stale = { reason: reason, at: now() }; affected.push('A+ 策划'); });
  const audits = arr(s.listingGenAudits).filter(function (c) { return c.projectId === projectId; });
  audits.forEach(function (c) { c.stale = { reason: reason, at: now() }; });
  return affected;
}

/* ---------------- Listing 完稿 ----------------
 * 完稿阶段需要：各国文案现状 + 已导出的完稿包记录。
 * 只读汇总，写操作走各自的动作（改文案 / 换图语言 / 导出）。
 */
function finalOverview(projectId) {
  const s = store.load();
  const proj = byId(s.listingGenProjects, projectId);
  if (!proj) return { ok: false, error: '项目不存在' };
  const copies = arr(s.listingGenCopies).filter(function (c) { return c.projectId === projectId; });
  const exports_ = arr(s.listingFinalExports).filter(function (x) { return x.projectId === projectId; });
  return {
    ok: true,
    copies: copies.map(function (c) {
      return { site: c.site, lang: c.lang, contents: c.contents || {}, zh: c.zh || null,
        updatedAt: c.updatedAt, stale: c.stale || null };
    }),
    exports: exports_.slice(0, 20),
    project: { id: proj.id, name: proj.name, sites: arr(proj.sites) }
  };
}

/* 生成多国完稿包：整理各国现有内容，记录一条导出（不伪造缺失内容） */
function exportFinal(p) {
  p = p || {};
  const s = store.load();
  const proj = byId(s.listingGenProjects, p.projectId);
  if (!proj) return { ok: false, error: '项目不存在' };
  const copies = arr(s.listingGenCopies).filter(function (c) { return c.projectId === p.projectId; });
  if (!copies.length) return { ok: false, error: '还没有任何国家的文案，无法生成完稿' };
  const aplus = arr(s.listingGenImagesAplus).find(function (x) { return x.projectId === p.projectId; });
  const imgs = arr(s.listingGenImages).find(function (x) { return x.projectId === p.projectId; });

  const packs = copies.map(function (c) {
    const ct = c.contents || {};
    return {
      site: c.site, lang: c.lang,
      title: ct.title || '', bullets: arr(ct.bullets), description: ct.description || '',
      searchTerms: ct.searchTerms || '',
      zh: c.zh || null,
      images: arr(imgs && imgs.items).length,
      aplusModules: arr(aplus && aplus.modules).length
    };
  });
  const row = {
    id: U.id('lgfin'), projectId: proj.id,
    name: proj.name + ' · 多国完稿包',
    summary: packs.length + ' 个国家 · A+ ' + arr(aplus && aplus.modules).length + ' 模块 · 图片 ' + arr(imgs && imgs.items).length + ' 张',
    sites: packs.map(function (x) { return x.site; }),
    packs: packs,
    at: now()
  };
  const s2 = store.load();
  s2.listingFinalExports = arr(s2.listingFinalExports);
  s2.listingFinalExports.unshift(row);
  if (s2.listingFinalExports.length > 50) s2.listingFinalExports = s2.listingFinalExports.slice(0, 50);
  store.save(s2);
  return { ok: true, export: row, packs: packs };
}

function versions(projectId) {
  const s = store.load();
  return { ok: true, versions: arr(s.listingGenVersions).filter(function (v) { return v.projectId === projectId; }).slice(0, 100) };
}

/* 版本快照：把当前项目的文案/卖点/图片策划存一份，便于回退。
   只存增量成果，不存大图 base64（图太大，回退只恢复策划文字）。 */
function snapshotVersion(p) {
  const s = store.load();
  const proj = byId(s.listingGenProjects, p.projectId);
  if (!proj) return { ok: false, error: '项目不存在' };
  const copies = arr(s.listingGenCopies).filter(function (x) { return x.projectId === proj.id; })
    .map(function (c) { return { site: c.site, contents: c.contents || {}, edited: c.edited || {} }; });
  const ptsRow = arr(s.listingGenSellingPoints).filter(function (x) { return x.projectId === proj.id; })
    .sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); })[0];
  const imgRow = arr(s.listingGenImages).filter(function (x) { return x.projectId === proj.id; })
    .sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); })[0];
  const apRow = arr(s.listingGenImagesAplus).filter(function (x) { return x.projectId === proj.id; })
    .sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); })[0];
  const factRow = arr(s.listingGenFacts).filter(function (x) { return x.projectId === proj.id; })
    .sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); })[0];

  s.listingGenVersions = arr(s.listingGenVersions);
  const row = {
    id: U.id('lgv'), projectId: proj.id, note: short(p.note || '版本快照', 80),
    kind: 'snapshot', stage: proj.stage, at: now(),
    payload: {
      copies: copies,
      points: ptsRow ? ptsRow.data : null,
      images: imgRow ? arr(imgRow.items).map(function (x) {
        return { key: x.key, no: x.no, label: x.label, theme: x.theme, focus: x.focus,
          visual: x.visual, caption: x.caption, prompt: x.prompt };
      }) : null,
      aplus: apRow ? arr(apRow.modules).map(function (x) {
        return { id: x.id, key: x.key, title: x.title, body: x.body, imageBrief: x.imageBrief, prompt: x.prompt };
      }) : null,
      fact: factRow ? factRow.data : null
    }
  };
  s.listingGenVersions.unshift(row);
  if (s.listingGenVersions.length > 400) s.listingGenVersions = s.listingGenVersions.slice(0, 400);
  store.save(s);
  return { ok: true, version: { id: row.id, note: row.note, at: row.at, stage: row.stage } };
}

/* 回退：把快照里的文案/卖点/图片策划写回当前记录 */
function restoreVersion(p) {
  const s = store.load();
  const proj = byId(s.listingGenProjects, p.projectId);
  if (!proj) return { ok: false, error: '项目不存在' };
  const ver = arr(s.listingGenVersions).find(function (v) { return v.id === p.versionId && v.projectId === proj.id; });
  if (!ver) return { ok: false, error: '版本不存在' };
  const pay = ver.payload || {};
  const touched = [];

  if (arr(pay.copies).length) {
    pay.copies.forEach(function (c) {
      let row = arr(s.listingGenCopies).find(function (x) { return x.projectId === proj.id && x.site === c.site; });
      if (!row) {
        row = { id: U.id('lgc'), projectId: proj.id, site: c.site, createdAt: now(), version: 1,
          contents: {}, edited: {}, author: 'restore' };
        s.listingGenCopies = arr(s.listingGenCopies); s.listingGenCopies.push(row);
      }
      row.contents = Object.assign({}, c.contents);
      row.edited = Object.assign({}, c.edited || {});
      row.updatedAt = now();
      row.author = 'restore';
    });
    touched.push('文案 ' + pay.copies.length + ' 个站点');
  }
  if (pay.points !== null && pay.points !== undefined) {
    let row = arr(s.listingGenSellingPoints).filter(function (x) { return x.projectId === proj.id; })
      .sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); })[0];
    if (!row) {
      row = { id: U.id('lgp'), projectId: proj.id, createdAt: now() };
      s.listingGenSellingPoints = arr(s.listingGenSellingPoints); s.listingGenSellingPoints.push(row);
    }
    row.data = pay.points;
    row.updatedAt = now();
    touched.push('卖点');
  }
  if (arr(pay.images).length) {
    let row = arr(s.listingGenImages).filter(function (x) { return x.projectId === proj.id; })
      .sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); })[0];
    if (!row) {
      row = { id: U.id('lgi'), projectId: proj.id, items: [], createdAt: now() };
      s.listingGenImages = arr(s.listingGenImages); s.listingGenImages.unshift(row);
    }
    const prev = {};
    arr(row.items).forEach(function (x) { if (x && x.key) prev[x.key] = x; });
    row.items = pay.images.map(function (x, i) {
      const t = IMAGE_PLAN_TYPES.find(function (y) { return y.key === x.key; }) || IMAGE_PLAN_TYPES[i] || IMAGE_PLAN_TYPES[0];
      const old = prev[t.key] || {};
      return Object.assign({}, x, {
        key: t.key, no: t.no || x.no, label: x.label || t.label,
        allowText: t.allowText, spec: t.spec,
        image: old.image || null,   /* 保留已出好的图，只回退策划文字 */
        status: old.status || 'planned'
      });
    });
    row.updatedAt = now();
    touched.push('图片策划 ' + pay.images.length + ' 张');
  }
  if (arr(pay.aplus).length) {
    let row = arr(s.listingGenImagesAplus).filter(function (x) { return x.projectId === proj.id; })
      .sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); })[0];
    if (!row) {
      row = { id: U.id('lga'), projectId: proj.id, modules: [], createdAt: now() };
      s.listingGenImagesAplus = arr(s.listingGenImagesAplus); s.listingGenImagesAplus.unshift(row);
    }
    const prevMap = {};
    arr(row.modules).forEach(function (x, i) { prevMap[i] = x; });
    row.modules = pay.aplus.map(function (x, i) {
      return Object.assign({}, x, { order: i, edited: true,
        image: (prevMap[i] && prevMap[i].image) || null });
    });
    row.updatedAt = now();
    touched.push('A+ ' + pay.aplus.length + ' 个模块');
  }
  proj.updatedAt = now();
  store.save(s);
  return { ok: true, restored: { versionId: ver.id, note: ver.note, touched: touched } };
}

/* 工作台总览：把项目摘要喂给页面 */
function dashboard() {
  const s = store.load();
  const projects = arr(s.listingGenProjects);
  const facts = arr(s.listingGenFacts);
  const copies = arr(s.listingGenCopies);
  const listingSkills = require('./listing-skills');
  return {
    ok: true, stages: STAGES, sites: SITES, contentKinds: CONTENT_KINDS, imageTypes: IMAGE_PLAN_TYPES,
    aplusTemplates: APLUS_TEMPLATES, models: llm.status(), limits: LIMITS,
    langs: IMAGE_LANGS, briefStrategy: BRIEF_STRATEGY, aplusModuleTypes: APLUS_MODULE_TYPES,
    /* Listing 与视觉 9 个 Skill 的清单：前端在文案/图片/A+/完稿阶段直接读这份 */
    listingSkills: listingSkills.SKILLS.map(function (k) {
      return { no: k.no, key: k.key, name: k.name, stage: k.stage, ability: k.ability, role: k.role };
    }),
    stats: {
      projects: projects.length,
      confirmedFacts: projects.filter(function (p) { return p.confirmed && p.confirmed.fact; }).length,
      copies: copies.length,
      staleCopies: copies.filter(function (c) { return c.stale; }).length
    }
  };
}


/* 产品事实校验：确定性检查必填字段与规格一致性 */
function checkFact(p) {
  const fact = getFact(p.projectId).fact;
  if (!fact) return { ok: false, error: '尚无产品事实表' };
  const d = fact.data || {};
  const required = [['name', '产品名称'], ['brand', '品牌'], ['specs', '技术参数'], ['features', '核心功能']];
  const missing = required.filter(function (x) { return !String(d[x[0]] || '').trim(); }).map(function (x) { return x[1]; });
  const issues = [];
  if (!arr(d.markets).length) issues.push('未设置目标市场');
  if (!String(d.keywords || '').trim()) issues.push('未录入关键词');
  if (!arr(d.assets).length) issues.push('未上传产品素材图');
  return { ok: true, pass: !missing.length && !issues.length, missing: missing, issues: issues,
    summary: missing.length || issues.length ? ('缺少：' + missing.concat(issues).join('、')) : '产品事实完整' };
}

/* 重新跑一遍成图自检（规则更新后用，不重新出图、不花钱） */
function recheckImages(projectId) {
  const s = store.load();
  const row = arr(s.listingGenImages).find(function (x) { return x.projectId === projectId; });
  if (!row) return { ok: false, error: '还没有图片策划' };
  let fail = 0;
  arr(row.items).forEach(function (it) {
    if (it.status === 'generated') { it.qc = qcImage(it); if (!it.qc.pass) fail++; }
  });
  row.updatedAt = now();
  store.save(s);
  return { ok: true, plan: row, failed: fail };
}

/* A+ 模块真实出图：用该模块自己的绘图提示词调用图片模型，成功后把图写回模块。
   与商品图共用同一个已配置的图片模型；未配置时返回明确状态码，不放假图。 */
/* 找一张可以给这个 A+ 模块复用的商品图。
 * 策略：按模块类型对到最合适的图片策划项（主图模块用主图、细节模块用功能图…）；
 * 该图必须已经真实出过图（有 b64/url），否则不能复用。
 * 同一张图默认只给一个模块用，避免 A+ 里出现重复画面。 */
const APLUS_REUSE_MAP = {
  hero: ['main', 'selling'],
  pain: ['selling', 'scene', 'feature'],
  threePoints: ['selling', 'feature', 'compat'],
  tech: ['feature', 'size', 'spec'],
  detail: ['feature', 'size', 'spec'],
  scene: ['scene', 'compat', 'package'],
  faq: ['package', 'size', 'spec']
};
function findReusableImage(s, projectId, module, selfIdx) {
  const imgRow = arr(s.listingGenImages).find(function (x) { return x.projectId === projectId; });
  if (!imgRow) return null;
  const items = arr(imgRow.items).filter(function (it) { return it.image && (it.image.b64 || it.image.url); });
  if (!items.length) return null;

  /* 已经被其它 A+ 模块占用的图不再复用 */
  const apRow = latestAplusRow(s, projectId);
  const used = {};
  arr(apRow && apRow.modules).forEach(function (m, i) {
    if (i === selfIdx) return;
    if (m.image && m.image.reusedFrom) used[m.image.reusedFrom] = 1;
  });

  const prefer = APLUS_REUSE_MAP[module.key] || [];
  for (let i = 0; i < prefer.length; i++) {
    const hit = items.find(function (it) { return it.key === prefer[i] && !used[it.key]; });
    if (hit) return { image: hit.image, label: hit.label || hit.key, from: hit.key };
  }
  /* 没有对口类型的，就挑一张还没被用掉的 */
  const spare = items.find(function (it) { return !used[it.key]; });
  if (spare) return { image: spare.image, label: spare.label || spare.key, from: spare.key };
  return null;
}

async function generateAplusImage(p) {
  const s = store.load();
  const row = latestAplusRow(s, p.projectId);
  if (!row) return { ok: false, error: '请先生成 A+ 策划' };
  const idx = Number(p.index);
  const m = arr(row.modules)[idx];
  if (!m) return { ok: false, error: '未找到该 A+ 模块' };
  /* 复用要先于"模型是否配置"判断：有现成商品图可用时，根本不需要调模型。 */
  /* 优先复用「图文策划 / 商品图片」里已经出好的图。
     A+ 和商品图本来就是同一批视觉资产：重复调用图片模型既费钱，
     风格还会和主图不一致。只有指定要新画（force）或没图可复用时才真去生。 */
  if (!p.force) {
    const reuse = findReusableImage(s, p.projectId, m, idx);
    if (reuse) {
      m.status = 'generated';
      m.image = Object.assign({}, reuse.image, { reusedFrom: reuse.from, reusedAt: now() });
      m.imageError = null;
      m.imageNote = '复用「' + reuse.label + '」，未重新调用图片模型';
      row.updatedAt = now();
      store.save(s);
      return { ok: true, reused: true, from: reuse.label, image: m.image };
    }
  }
  /* 没有可复用的图，才需要真的调图片模型 */
  if (!llm.imageConfigured()) {
    return { ok: false, code: 'IMAGE_MODEL_NOT_CONFIGURED',
      error: '图片生成模型未配置，且没有可复用的商品图。请在连接中心接入图片模型，或先在「图文策划」出图。' };
  }
  const prompt = String(p.prompt || m.prompt || m.imageBrief || m.body || '').trim();
  if (!prompt) return { ok: false, error: '该模块还没有绘图提示词，请先填写图片说明或提示词' };
  m.status = 'generating';
  store.save(s);
  const r = await llm.image(prompt);
  const s2 = store.load();
  const row2 = latestAplusRow(s2, p.projectId);
  const m2 = row2 && arr(row2.modules)[idx];
  if (!r.ok) {
    if (m2) { m2.status = 'failed'; m2.imageError = short(r.error, 200); }
    store.save(s2);
    return r;
  }
  if (m2) {
    m2.status = 'generated';
    m2.image = { b64: r.b64 || null, url: r.url || null, model: r.model, size: r.size, at: now() };
    m2.imageError = null;
    /* 轮播模块：首图拿到后继续把剩下 2 张补齐，凑够模板要求的 3 张。
       每张换个角度/场景描述，避免三张一模一样。 */
    const tpl = APLUS_MODULE_TYPES.find(function (t) { return t.key === m2.key; });
    const need = Math.max(1, (tpl && tpl.shots) || 1);
    if (need > 1) {
      const base = arr(m2.shots).length ? arr(m2.shots) : makeShots(need);
      base[0] = { b64: r.b64 || null, url: r.url || null, at: now() };
      const variants = ['另一角度展示同一卖点', '该卖点的真实使用场景', '细节特写补充证明'];
      for (let si = 1; si < need; si++) {
        if (base[si] && (base[si].b64 || base[si].url)) continue;   /* 已有的不重画 */
        const sub = await llm.image(prompt + ' 画面差异：' + (variants[si - 1] || ('第 ' + (si + 1) + ' 张')));
        if (sub.ok) base[si] = { b64: sub.b64 || null, url: sub.url || null, at: now() };
      }
      m2.shots = base;
    }
  }
  row2.updatedAt = now();
  store.save(s2);
  return { ok: true, module: m2, model: r.model };
}

/* A+ 一键出图：按模块顺序逐个真实出图，统计成功/失败，不跳过、不伪造 */
async function generateAplusAll(p) {
  const s = store.load();
  const row = latestAplusRow(s, p.projectId);
  if (!row) return { ok: false, error: '请先生成 A+ 策划' };
  const mods = arr(row.modules);
  if (!mods.length) return { ok: false, error: 'A+ 策划还没有模块' };

  /* 先尽量复用商品图；只有没图可复用的模块才需要调图片模型。
     所以判「图片模型是否配置」要放在复用之后 —— 否则明明有图可复用也报错。 */
  let done = 0, reused = 0;
  const failed = [];
  const needModel = [];
  for (let i = 0; i < mods.length; i++) {
    const has = mods[i].image && (mods[i].image.b64 || mods[i].image.url);
    if (has) { done++; continue; }
    const r = await generateAplusImage({ projectId: p.projectId, index: i });
    if (r.ok && r.reused) { done++; reused++; continue; }
    if (r.ok) { done++; continue; }
    if (r.code === 'IMAGE_MODEL_NOT_CONFIGURED') { needModel.push(i); continue; }
    failed.push((mods[i].title || ('模块' + (i + 1))) + '：' + (r.error || '').slice(0, 50));
  }

  if (needModel.length && !failed.length && !done) {
    return { ok: false, code: 'IMAGE_MODEL_NOT_CONFIGURED',
      error: '还有 ' + needModel.length + ' 个模块没有可复用的商品图，需要配置图片模型后才能出图' };
  }
  return { ok: done > 0, done: done, total: mods.length, reused: reused,
    pendingModel: needModel.length,
    failed: failed, error: failed.length ? failed.join('；') : '' };
}

/* A+ 配图一键重新生成：清空旧图后逐个重出（用于「支持重新一键生成」） */
async function regenerateAplusImages(p) {
  const s = store.load();
  const row = latestAplusRow(s, p.projectId);
  if (!row) return { ok: false, error: '请先生成 A+ 策划' };
  arr(row.modules).forEach(function (m) { m.image = null; m.status = 'planned'; m.imageError = null; });
  row.updatedAt = now();
  store.save(s);
  return generateAplusAll(p);
}

module.exports = {
  STAGES, SITES, CONTENT_KINDS, IMAGE_PLAN_TYPES, APLUS_TEMPLATES, LIMITS,
  BRIEF_STRATEGY, APLUS_MODULE_TYPES, IMAGE_LANGS,
  dashboard, listProjects, getProject, createProject, updateProject, removeProject, confirmStage,
  getFact, saveFact, factFromProduct, factFromKnowledge, factFromSources, factGaps, FACT_REQUIRED, checkFact,
  getPoints, generatePoints, savePoints,
  getCopies, generateCopy, saveCopy, checkCopy,
  getBrief, planBrief, saveBrief, briefCaptions, briefSyncAplus,
  getImages, planImages, saveImagePlan, generateImage, uploadImage, recheckImages,
  bulkText, regionEdit, styleTune,
  getAplus, planAplus, saveAplus, generateAplusImage, generateAplusAll, regenerateAplusImages,
  runAudit, getAudit, autoFixAudit, versions, copyFactsToNewProject, finalOverview, exportFinal,
  snapshotVersion, restoreVersion
};
