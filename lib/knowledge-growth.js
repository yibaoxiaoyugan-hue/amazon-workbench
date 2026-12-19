/* 知识自生长引擎（Knowledge Growth Engine）
 * 所有 Agent 共用这一套：反馈接收 → 价值识别 → 分类 → 产品关联 → 查重 → 冲突检测
 * → 归档建议 → 确认 / 忽略 → 写入 → 版本 → 生长记录。
 *
 * 纪律（不可绕过）：
 *  1) 不确定归属的内容一律进「待确认」，绝不随便塞进某个文件夹。
 *  2) 相同文件（hash）不重复创建记录；语义相似不直接删除或合并。
 *  3) AI 生成的分析/文案不能覆盖已确认的产品事实；冲突必须由人裁决。
 *  4) 重复点赞 / 接口重试不得产生重复建议或重复记录。
 *  5) 密码、API Key、登录凭证、闲聊、未验证推测一律拒绝沉淀。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const U = require('./util');
const kb = require('./knowledge-base');

function arr(x) { return Array.isArray(x) ? x : []; }
function s(v) { return String(v === undefined || v === null ? '' : v).trim(); }
function low(v) { return s(v).toLowerCase(); }

/* ---------------- 默认设置 ---------------- */
const DEFAULT_SETTINGS = {
  likeToGrow: true,          // 点赞触发知识沉淀
  chatExtract: true,         // 对话知识自动提取
  attachRecognize: true,     // 附件自动识别
  gapDetect: true,           // 产品知识缺口检测
  opsExpDetect: true,        // 运营经验自动识别
  sopDetect: true,           // SOP 自动识别
  artifactArchive: true,     // Agent 工作成果归档
  dupDetect: true,           // 重复知识检测
  conflictDetect: true,      // 知识冲突检测
  correctionLearn: true,     // 用户纠错学习
  autoProductLink: true,     // 产品与 ASIN 自动关联
  lowRiskAuto: false,        // 低风险资料自动归档
  notify: true,              // 知识变更通知
  mode: 'smart'              // confirm | smart | manual
};
const MODES = [
  { key: 'confirm', name: '人工确认', desc: '所有自动识别的知识必须经你确认后才正式归档' },
  { key: 'smart', name: '智能审核（推荐）', desc: '低风险资料按你的预授权自动归档；参数冲突、覆盖已确认知识、团队权限变更等必须确认' },
  { key: 'manual', name: '手动保存', desc: '只在你主动点保存、导入或明确要求记住时才归档' }
];

function settings() {
  const st = store.load();
  const row = arr(st.growthSettings)[0];
  return Object.assign({}, DEFAULT_SETTINGS, row || {});
}
function saveSettings(p) {
  const st = store.load();
  const cur = settings();
  const next = Object.assign({}, cur);
  Object.keys(DEFAULT_SETTINGS).forEach(function (k) {
    if (p[k] === undefined) return;
    if (k === 'mode') { if (MODES.some(function (m) { return m.key === p.mode; })) next.mode = p.mode; }
    else next[k] = !!p[k];
  });
  next.updatedAt = U.now();
  st.growthSettings = [next];
  store.save(st);
  return { ok: true, settings: next, modes: MODES };
}

/* ---------------- 敏感 / 无价值内容识别 ---------------- */
const SECRET_PAT = /(sk-[a-zA-Z0-9]{16,})|(api[_-]?key\s*[:=]\s*\S{12,})|(password\s*[:=]\s*\S{6,})|(密码\s*[:=：]\s*\S{6,})|(Bearer\s+[A-Za-z0-9._-]{20,})|(AKIA[0-9A-Z]{16})/i;
const CHITCHAT_PAT = /^(好的|收到|谢谢|多谢|嗯+|ok|okay|你好|hi|hello|在吗|辛苦了|明白了|可以|行|没问题|稍等)[\s!！。.~,，、]*$/i;

/* 纯寒暄：整句去掉寒暄词后不剩实质内容，也视为闲聊 */
function isChitchat(t) {
  if (CHITCHAT_PAT.test(t)) return true;
  const stripped = t.replace(/好的|收到|谢谢|多谢|嗯+|明白了|辛苦了|可以|行|没问题|稍等|啊|哈|了|的|！|。|，|、|\s/gi, '');
  return stripped.length <= 2;
}

function classifyText(text) {
  const t = s(text);
  if (!t) return { type: 'none', reason: '空内容' };
  if (SECRET_PAT.test(t)) return { type: 'secret', reason: '包含疑似密钥 / 密码 / 登录凭证，已拒绝沉淀' };
  if (isChitchat(t) || t.length < 8) return { type: 'chitchat', reason: '属于闲聊或过短内容，无沉淀价值' };
  /* 业务规则 / SOP：出现明确的「以后 / 遇到…要… / 不要…先…」等指令式经验 */
  if (/(以后|今后|下次|遇到|凡是|只要.*就|不要直接|应该先|必须先|统一按|按这个流程|标准流程|SOP)/.test(t) && t.length >= 24) {
    return { type: 'sop', reason: '识别为可复用的运营经验 / SOP' };
  }
  /* 产品事实：规格 / 参数 / 型号 / 支持与否 */
  if (/(支持|不支持|兼容|规格|参数|采样率|尺寸|重量|电池|接口|USB|蓝牙|材质|功率|电压|续航|型号|认证)/.test(t)) {
    return { type: 'productFact', reason: '识别为产品事实 / 规格参数' };
  }
  /* 工作成果：报告 / 方案 / 分析 */
  if (/(报告|方案|分析|复盘|总结|优化建议|结论|策略|计划)/.test(t) && t.length >= 60) {
    return { type: 'artifact', reason: '识别为工作成果' };
  }
  if (t.length >= 80) return { type: 'knowledge', reason: '识别为可归档的业务知识' };
  return { type: 'uncertain', reason: '无法确定归属，进入待确认' };
}

/* ---------------- 智能分类：内容类型 → 建议归档位置 ---------------- */
/* 返回 { root, subPath, kbFolderNames, dataTarget } */
function suggestLocation(cls, ctx) {
  const c = ctx || {};
  switch (cls) {
    case 'productFact':
      return { dataTarget: 'products', root: 'product',
        kbPath: ['产品知识库', c.brand || '未分品牌', c.asin || '未指定 ASIN', '规格与参数'],
        reason: '产品规格与参数属于产品知识库，同时可补进产品库字段' };
    case 'productDoc':
      return { dataTarget: null, root: 'product',
        kbPath: ['产品知识库', c.brand || '未分品牌', c.asin || '未指定 ASIN', c.sub || '产品说明书'],
        reason: '产品资料归属对应产品的知识目录' };
    case 'artifact':
      return { dataTarget: null, root: 'outcome',
        kbPath: ['工作成果库', c.outcomeType || '其他 Agent 成果'],
        reason: 'AI 产出的报告 / 方案属于工作成果库，可跨项目复用' };
    case 'sop':
    case 'opsExp':
      return { dataTarget: null, root: 'ops',
        kbPath: ['运营知识库', c.opsSub || '关键词运营'],
        reason: '运营经验属于运营知识库，供所有相关 Agent 检索参考' };
    case 'correction':
      return { dataTarget: null, root: 'ops',
        kbPath: ['运营知识库', 'Agent 纠错案例'],
        reason: '纠错案例沉淀为可复用的正确做法' };
    case 'personal':
      return { dataTarget: null, root: 'personal', kbPath: ['个人知识库'], reason: '默认仅本人可见' };
    case 'report':
      return { dataTarget: 'businessReports', root: 'outcome',
        kbPath: ['工作成果库', '市场调研报告'], reason: '原始表格保留在知识库，结构化数据进数据中心' };
    default:
      return { dataTarget: null, root: null, kbPath: [], reason: '归属不明确，进入待确认由你决定' };
  }
}

/* ---------------- 实体识别：产品 / ASIN / 站点 ---------------- */
const SITE_PAT = /(美国|日本|德国|英国|法国|意大利|西班牙|加拿大|墨西哥|澳大利亚|US|JP|DE|UK|FR|IT|ES|CA|MX|AU)\b/i;
function detectEntities(text) {
  const t = s(text);
  /* ASIN 识别：优先匹配产品库里已有的 ASIN（最可靠），再用通用形态兜底 */
  const asins = Array.from(new Set((t.match(/\bB0[A-Z0-9]{7,11}\b/gi) || [])
    .map(function (x) { return x.toUpperCase(); })));
  const st = store.load();
  const products = arr(st.products2);
  const hitProducts = products.filter(function (p) {
    if (asins.indexOf(s(p.asin).toUpperCase()) >= 0) return true;
    if (p.parentAsin && asins.indexOf(s(p.parentAsin).toUpperCase()) >= 0) return true;
    if (p.model && s(p.model).length >= 3 && low(t).indexOf(low(p.model)) >= 0) return true;
    if (p.name && s(p.name).length >= 4 && low(t).indexOf(low(p.name)) >= 0) return true;
    return false;
  });
  const siteM = t.match(SITE_PAT);
  let site = siteM ? s(siteM[0]).toUpperCase() : '';
  if (/^美国$/.test(site)) site = 'US'; else if (/^日本$/.test(site)) site = 'JP';
  else if (/^德国$/.test(site)) site = 'DE'; else if (/^英国$/.test(site)) site = 'UK';
  else if (/^法国$/.test(site)) site = 'FR'; else if (/^意大利$/.test(site)) site = 'IT';
  else if (/^西班牙$/.test(site)) site = 'ES'; else if (/^加拿大$/.test(site)) site = 'CA';
  else if (/^墨西哥$/.test(site)) site = 'MX'; else if (/^澳大利亚$/.test(site)) site = 'AU';
  const first = hitProducts[0] || null;
  return { asins: asins, site: site || (first ? first.site : ''), products: hitProducts,
    productId: first ? first.id : null, brand: first ? first.brand : '', productName: first ? first.name : '' };
}

/* ---------------- 查重 ---------------- */
function textFingerprint(text) {
  return crypto.createHash('sha256').update(s(text).replace(/\s+/g, ' ').toLowerCase()).digest('hex').slice(0, 20);
}
function grams(text) {
  const t = s(text).replace(/\s+/g, '');
  const out = [];
  for (let i = 0; i + 1 < t.length; i++) out.push(t.slice(i, i + 2));
  return out;
}
function similarity(a, b) {
  const A = new Set(grams(a)), B = new Set(grams(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  A.forEach(function (g) { if (B.has(g)) inter++; });
  return Math.round(inter / Math.min(A.size, B.size) * 100) / 100;
}
function findDuplicates(text, opts) {
  const o = opts || {};
  const st = store.load();
  const fp = textFingerprint(text);
  const exact = arr(st.kbItems).find(function (it) { return it.fingerprint === fp && it.status !== 'deleted'; });
  if (exact) return { exact: exact, similar: [] };
  const similar = [];
  arr(st.kbItems).forEach(function (it) {
    if (it.status === 'deleted' || it.status === 'ignored') return;
    const sim = similarity(text, (it.summary || '') + ' ' + (it.content || '').slice(0, 2000));
    if (sim >= 0.72) similar.push({ id: it.id, name: it.name, similarity: sim, status: it.status, folderId: it.folderId });
  });
  similar.sort(function (a, b) { return b.similarity - a.similarity; });
  return { exact: null, similar: similar.slice(0, 5) };
}

/* ---------------- 冲突检测（产品事实类） ---------------- */
/* 提取形如「采样率 44.1kHz」「支持 USB-C」「不支持蓝牙」的事实对 */
function extractFacts(text) {
  const t = s(text);
  const facts = [];
  const m1 = t.match(/([^，。；\s]{2,12})(?:为|是|=|：|:)\s*([\w.\-/]{1,24})/g) || [];
  m1.forEach(function (x) {
    const p = x.split(/[为是=：:]/);
    if (p.length >= 2) {
      const k = s(p[0]).replace(/^.*的/, ''), v = s(p.slice(1).join(''));
      if (k && v) facts.push({ key: k, value: v });
    }
  });
  const m2 = t.match(/(支持|不支持|兼容|不兼容)\s*([A-Za-z0-9\-\u4e00-\u9fa5]{2,16})/g) || [];
  m2.forEach(function (x) {
    const mm = x.match(/(支持|不支持|兼容|不兼容)\s*(.+)/);
    if (mm) facts.push({ key: mm[2], value: mm[1] === '支持' || mm[1] === '兼容' ? '支持' : '不支持', kind: 'support' });
  });
  const rate = t.match(/(\d+(?:\.\d+)?)\s*(kHz|KHz|khz|Hz)/);
  if (rate) facts.push({ key: '采样率', value: rate[1] + 'kHz' });
  return facts;
}
function conflictCheck(facts, productId) {
  if (!facts.length || !productId) return [];
  const st = store.load();
  const prod = arr(st.products2).find(function (p) { return p.id === productId; });
  if (!prod) return [];
  const out = [];
  const seen = {};
  const push = function (row) {
    const k = row.field + '|' + row.newValue;
    if (seen[k]) return;
    seen[k] = 1; out.push(row);
  };
  const specText = s(prod.specs) + ' ' + s(prod.attributes);
  facts.forEach(function (f) {
    if (!s(specText)) return;
    if (f.key === '采样率') {
      const m = specText.match(/(\d+(?:\.\d+)?)\s*kHz/i);
      if (m && String(m[1]) !== String(String(f.value).replace(/kHz/i, ''))) {
        push({ field: '采样率', oldValue: m[0], newValue: f.value, oldSource: '产品库（已确认）', newSource: '本次新增资料', productId: productId });
      }
    } else if (f.kind === 'support') {
      const re = new RegExp(f.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[^，。；]{0,8}(支持|不支持|兼容|不兼容)');
      const m = specText.match(re);
      if (m && m[1] !== f.value && (m[1] === '支持' || m[1] === '不支持')) {
        push({ field: f.key, oldValue: m[1], newValue: f.value, oldSource: '产品库（已确认）', newSource: '本次新增资料', productId: productId });
      }
    }
  });
  return out;
}

/* ---------------- 生长记录 ---------------- */
function log(entry) {
  const st = store.load();
  st.kbGrowthLogs = arr(st.kbGrowthLogs);
  const row = Object.assign({ id: U.id('kgl'), at: U.now() }, entry);
  st.kbGrowthLogs.unshift(row);
  if (st.kbGrowthLogs.length > 2000) st.kbGrowthLogs = st.kbGrowthLogs.slice(0, 2000);
  store.save(st);
  return row;
}
function growthLogs(filter) {
  const st = store.load();
  let rows = arr(st.kbGrowthLogs);
  const f = filter || {};
  if (f.type) rows = rows.filter(function (r) { return r.op === f.type; });
  return { ok: true, logs: rows.slice(0, Number(f.limit) || 200), total: rows.length };
}

/* ---------------- 归档建议 ---------------- */
function makeSuggestion(p) {
  const cls = p.cls || 'uncertain';
  const loc = p.location || suggestLocation(cls, p.ctx || {});
  const text = s(p.content || p.summary);
  const dup = settings().dupDetect ? findDuplicates(text) : { exact: null, similar: [] };
  const conflicts = settings().conflictDetect ? conflictCheck(p.facts || extractFacts(text), p.productId) : [];
  const sug = {
    id: U.id('kgs'),
    createdAt: U.now(),
    name: s(p.name) || autoName(cls, p),
    cls: cls,
    clsName: CLS_NAME[cls] || '待判断',
    summary: s(p.summary || text).slice(0, 400),
    content: text.slice(0, 20000),
    files: arr(p.files),
    productId: p.productId || null,
    productName: p.ctx && p.ctx.productName || '',
    asin: p.ctx && p.ctx.asin || '',
    site: p.ctx && p.ctx.site || '',
    facts: arr(p.facts),
    sourceAgent: s(p.sourceAgent) || '',
    sourceAgentName: s(p.sourceAgentName) || '',
    sourceSession: s(p.sourceSession) || '',
    sourceMessage: s(p.sourceMessage) || '',
    sourceTask: s(p.sourceTask) || '',
    sourceFile: s(p.sourceFile) || '',
    origin: s(p.origin) || 'chat',
    location: loc,
    visibility: s(p.visibility) || 'team',
    conflict: conflicts,
    dup: dup,
    status: 'pending',       // pending | archived | ignored | merged
    decidedAt: null,
    decidedBy: '',
    kbItemId: null
  };
  return sug;
}
const CLS_NAME = {
  productFact: '产品事实', productDoc: '产品资料', artifact: '工作成果', sop: '运营经验 / SOP',
  opsExp: '运营经验', correction: '纠错知识', personal: '个人知识', report: '业务资料', knowledge: '业务知识', uncertain: '待判断'
};
function autoName(cls, p) {
  const ctx = p.ctx || {};
  const who = ctx.productName || ctx.asin || '';
  const when = new Date().toISOString().slice(0, 10);
  const map = {
    productFact: (who || '产品') + ' 规格参数补充',
    productDoc: (who || '产品') + ' 资料',
    artifact: (who ? who + ' ' : '') + '工作成果 ' + when,
    sop: '运营经验 SOP ' + when,
    opsExp: '运营经验 ' + when,
    correction: '纠错案例 ' + when,
    personal: '个人笔记 ' + when,
    report: '业务资料 ' + when
  };
  return map[cls] || ('待确认知识 ' + when);
}

/* 建建议并落库（带去重：同一消息重复点赞只更新，不新增） */
function createSuggestion(p) {
  const st = store.load();
  st.kbSuggestions = arr(st.kbSuggestions);
  /* 自动补全关联产品：调用方没给 productId 时，用文本里的 ASIN / 产品名去匹配产品库 */
  let pid = p.productId || null;
  let ctx = Object.assign({}, p.ctx || {});
  if (!pid) {
    const ent = detectEntities(s(p.content || p.summary) + ' ' + s(p.name));
    if (ent.productId) {
      pid = ent.productId;
      ctx.asin = ctx.asin || ent.asins[0] || (ent.products[0] && ent.products[0].asin) || '';
      ctx.site = ctx.site || ent.site;
      ctx.productName = ctx.productName || ent.productName;
      ctx.brand = ctx.brand || ent.brand;
      p = Object.assign({}, p, { ctx: ctx });
    }
  }
  /* 幂等：同来源消息 / 同来源文件 + 同指纹 → 复用旧建议 */
  const fp = textFingerprint(s(p.content || p.summary));
  const exist = st.kbSuggestions.find(function (x) {
    if (x.status !== 'pending') return false;
    if (p.sourceMessage && x.sourceMessage === p.sourceMessage) return true;
    return x.fingerprint === fp;
  });
  if (exist) {
    /* 复用旧建议时补齐缺失的关联信息（老建议可能没关联产品），不新建 */
    let patched = false;
    if (!exist.productId && (pid || (p.ctx && p.ctx.asin))) {
      const ent2 = pid ? { productId: pid, asin: '', site: '', productName: '' } : detectEntities(s(p.content || p.summary));
      if (ent2.productId) { exist.productId = ent2.productId; patched = true; }
      if (!exist.asin && (ent2.asins[0] || (p.ctx && p.ctx.asin))) { exist.asin = ent2.asins[0] || p.ctx.asin; patched = true; }
    }
    if (!arr(exist.files).length && arr(p.files).length) { exist.files = arr(p.files); patched = true; }
    if (patched) store.save(st);
    return { ok: true, suggestion: exist, duplicated: true };
  }
  const sug = makeSuggestion(Object.assign({}, p, { productId: pid }));
  sug.fingerprint = fp;
  st.kbSuggestions.unshift(sug);
  if (st.kbSuggestions.length > 500) st.kbSuggestions = st.kbSuggestions.slice(0, 500);
  store.save(st);
  log({ op: 'suggest', name: sug.name, itemId: null, suggestId: sug.id, agent: sug.sourceAgent,
    detail: '识别为「' + sug.clsName + '」并生成归档建议' });
  return { ok: true, suggestion: sug };
}

function suggestions(filter) {
  const st = store.load();
  let rows = arr(st.kbSuggestions);
  const f = filter || {};
  if (f.status) rows = rows.filter(function (x) { return x.status === f.status; });
  if (f.cls) rows = rows.filter(function (x) { return x.cls === f.cls; });
  if (f.agent) rows = rows.filter(function (x) { return x.sourceAgent === f.agent; });
  if (f.productId) rows = rows.filter(function (x) { return x.productId === f.productId; });
  const counts = {
    pending: arr(st.kbSuggestions).filter(function (x) { return x.status === 'pending'; }).length,
    archived: arr(st.kbSuggestions).filter(function (x) { return x.status === 'archived'; }).length,
    ignored: arr(st.kbSuggestions).filter(function (x) { return x.status === 'ignored'; }).length
  };
  return { ok: true, suggestions: rows, total: rows.length, counts: counts };
}

/* 找文件夹：按路径名数组逐级查找 / 创建 */
function ensureFolderPath(names) {
  const st = store.load();
  st.kbFolders = arr(st.kbFolders);
  let changed = false;
  let parent = null;
  names.forEach(function (nm) {
    const name = s(nm) || '未命名';
    let f = st.kbFolders.find(function (x) { return x.name === name && x.parentId === parent; });
    if (!f) {
      f = { id: U.id('kbf'), name: name, parentId: parent, kind: 'custom', auto: false,
        productAsin: null, site: null, description: '', createdAt: U.now() };
      st.kbFolders.push(f); changed = true;
    }
    parent = f.id;
  });
  if (changed) store.save(st);
  return parent;
}
function folderPathName(id) {
  const st = store.load();
  const rows = arr(st.kbFolders);
  const names = [];
  let cur = rows.find(function (f) { return f.id === id; });
  let guard = 0;
  while (cur && guard++ < 20) { names.unshift(cur.name); cur = rows.find(function (f) { return f.id === cur.parentId; }); }
  return names.join(' / ');
}

/* 确认归档：真实写入知识记录 + 多位置引用 + 版本 + 生长日志 */
function archive(payload) {
  const p = payload || {};
  const st = store.load();
  st.kbSuggestions = arr(st.kbSuggestions);
  const sug = st.kbSuggestions.find(function (x) { return x.id === s(p.suggestionId); });
  let data = sug;
  if (!sug && p.content) data = makeSuggestion(p);
  if (!data) return { ok: false, error: '归档建议不存在或已处理' };
  if (sug && sug.status === 'archived') return { ok: false, error: '该建议已归档，无需重复操作', itemId: sug.kbItemId };

  /* 允许覆盖名称 / 位置 / 可见范围 / 关联产品 */
  const name = s(p.name) || data.name;
  const pathNames = arr(p.kbPath).length ? arr(p.kbPath).map(s) : arr(data.location.kbPath).map(s);
  const visibility = s(p.visibility) || data.visibility || 'team';
  const productId = p.productId !== undefined ? s(p.productId) : data.productId;

  /* 冲突未处理时不允许覆盖：必须先裁决 */
  if (arr(data.conflict).length && !p.conflictResolved && !p.override) {
    return { ok: false, conflict: data.conflict,
      error: '检测到与已确认的产品参数冲突，请先选择使用哪个版本（不会自动覆盖）' };
  }

  const folderId = pathNames.length ? ensureFolderPath(pathNames) : null;
  const summary = s(data.summary).slice(0, 400);
  const content = s(data.content || data.summary);
  const fp = textFingerprint(content);

  /* 查重：完全相同的知识不重复创建 */
  const st2 = store.load();
  const dup = arr(st2.kbItems).find(function (it) { return it.fingerprint === fp && it.status !== 'deleted' && it.status !== 'ignored'; });
  if (dup) {
    /* 只在需要时补一条多位置引用，绝不复制文件 */
    st2.kbItemLinks = arr(st2.kbItemLinks);
    if (folderId && !st2.kbItemLinks.some(function (l) { return l.itemId === dup.id && l.folderId === folderId; })) {
      st2.kbItemLinks.push({ id: U.id('kbl'), itemId: dup.id, folderId: folderId, createdAt: U.now(), via: 'suggestion' });
      store.save(st2);
    }
    if (sug) { sug.status = 'merged'; sug.decidedAt = U.now(); sug.decidedBy = s(p.user) || ''; sug.kbItemId = dup.id; }
    store.save(st2);
    log({ op: 'merge', name: dup.name, itemId: dup.id, suggestId: sug ? sug.id : null,
      detail: '与已有知识完全一致，已合并为同一份记录（未重复创建）', user: s(p.user) || '' });
    return { ok: true, merged: true, itemId: dup.id, message: '与已有知识「' + dup.name + '」完全一致，已合并，未重复创建。' };
  }

  const item = {
    id: U.id('kb'), workspaceId: 'default', owner: s(p.user) || '',
    name: name, type: data.cls, typeName: data.clsName || CLS_NAME[data.cls] || '业务知识',
    summary: summary, content: content, fingerprint: fp,
    folderId: folderId, folderPath: folderId ? folderPathName(folderId) : '',
    tags: arr(p.tags), productId: productId || null, asin: data.asin || '', site: data.site || '',
    sourceAgent: data.sourceAgent || '', sourceSession: data.sourceSession || '',
    sourceMessage: data.sourceMessage || '', sourceTask: data.sourceTask || '',
    sourceFile: data.sourceFile || '', origin: data.origin || 'chat',
    dataSource: data.origin === 'upload' ? '用户上传' : 'Agent 提取',
    status: 'confirmed', verified: true, version: 1,
    visibility: visibility, createdAt: U.now(), updatedAt: U.now(),
    reviewer: s(p.user) || '', reviewedAt: U.now(),
    files: arr(data.files)
  };
  st2.kbItems = arr(st2.kbItems);
  st2.kbItems.unshift(item);
  st2.kbItemLinks = arr(st2.kbItemLinks);
  if (folderId) st2.kbItemLinks.push({ id: U.id('kbl'), itemId: item.id, folderId: folderId, createdAt: U.now(), via: 'archive' });
  /* 同时关联工作成果库（同一份文件多位置展示，不复制） */
  if (s(p.linkOutcome) && data.cls === 'artifact') {
    const outId = ensureFolderPath(['工作成果库', p.outcomeType || '其他 Agent 成果']);
    const st3 = store.load();
    if (!arr(st3.kbItemLinks).some(function (l) { return l.itemId === item.id && l.folderId === outId; })) {
      st3.kbItemLinks = arr(st3.kbItemLinks);
      st3.kbItemLinks.push({ id: U.id('kbl'), itemId: item.id, folderId: outId, createdAt: U.now(), via: 'archive-outcome' });
      store.save(st3);
    }
  }
  /* 建可检索片段（真实写进 kbChunks，供所有 Agent 检索） */
  st2.kbChunks = arr(st2.kbChunks);
  const sp = kb.splitText(name + '\n' + content, {});
  sp.chunks.forEach(function (c) {
    st2.kbChunks.push({ id: U.id('kbc'), docId: item.id, folderId: folderId, index: c.index,
      text: c.text, heading: c.heading || name, chars: c.chars, createdAt: U.now() });
  });
  /* 版本 1 */
  st2.kbVersions = arr(st2.kbVersions);
  st2.kbVersions.unshift({ id: U.id('kbv'), itemId: item.id, version: 1, name: name, content: content,
    createdAt: U.now(), createdBy: s(p.user) || '', reason: '首次归档（来源：' + (data.sourceAgentName || data.sourceAgent || '用户') + '）' });
  /* 若为产品事实，同步补进产品库字段（仅补空缺，不覆盖已确认值） */
  let dataWritten = null;
  const factsToWrite = arr(p.facts).length ? arr(p.facts) : (arr(data.facts).length ? arr(data.facts) : extractFacts(content));
  if (productId && data.cls === 'productFact' && factsToWrite.length && !p.skipDataWrite) {
    const stp = store.load();
    const prod = arr(stp.products2).find(function (x) { return x.id === productId; });
    if (prod) {
      const added = [];
      factsToWrite.forEach(function (f) {
        const token = f.key + '=' + f.value;
        if (s(prod.specs).indexOf(token) < 0 && s(prod.specs).indexOf(f.key) < 0) added.push(token);
      });
      if (added.length) {
        prod.specs = (s(prod.specs) ? s(prod.specs) + '；' : '') + added.join('；');
        prod.updatedAt = U.now();
        store.save(stp);
        dataWritten = { productId: productId, added: added };
      }
    }
  }
  if (sug) {
    sug.status = 'archived'; sug.decidedAt = U.now(); sug.decidedBy = s(p.user) || '';
    sug.kbItemId = item.id; sug.name = name; sug.folderPath = item.folderPath;
  }
  if (arr(data.conflict).length && p.conflictResolved) {
    st2.kbConflicts = arr(st2.kbConflicts);
    st2.kbConflicts.unshift({ id: U.id('kbc2'), itemId: item.id, conflicts: data.conflict,
      resolution: s(p.conflictResolved), at: U.now(), by: s(p.user) || '' });
    item.hasConflict = true;
  }
  store.save(st2);
  log({ op: 'archive', name: name, itemId: item.id, suggestId: sug ? sug.id : null,
    agent: data.sourceAgent, user: s(p.user) || '', from: sug ? '待确认中心' : '直接归档',
    to: item.folderPath, detail: '已归档并建立检索索引（' + sp.chunks.length + ' 个片段）' });
  return { ok: true, itemId: item.id, item: item, folderPath: item.folderPath,
    chunks: sp.chunks.length, dataWritten: dataWritten,
    message: '已归档到「' + item.folderPath + '」' + (dataWritten ? '，并补进产品库参数 ' + dataWritten.added.length + ' 项' : '') };
}

function ignoreSuggestion(payload) {
  const p = payload || {};
  const st = store.load();
  const sug = arr(st.kbSuggestions).find(function (x) { return x.id === s(p.id); });
  if (!sug) return { ok: false, error: '建议不存在' };
  sug.status = 'ignored'; sug.decidedAt = U.now(); sug.decidedBy = s(p.user) || '';
  store.save(st);
  log({ op: 'ignore', name: sug.name, suggestId: sug.id, user: s(p.user) || '', detail: '用户忽略了该归档建议' });
  return { ok: true };
}
function batchDecide(payload) {
  const p = payload || {};
  const ids = arr(p.ids);
  let done = 0, failed = 0;
  const results = [];
  ids.forEach(function (id) {
    const r = p.action === 'archive' ? archive(Object.assign({}, p, { suggestionId: id })) : ignoreSuggestion({ id: id, user: p.user });
    if (r.ok) done++; else { failed++; results.push({ id: id, error: r.error }); }
  });
  return { ok: true, done: done, failed: failed, results: results };
}

/* ---------------- 知识记录读取 / 移动 / 撤销 ---------------- */
function items(filter) {
  const st = store.load();
  let rows = arr(st.kbItems);
  const f = filter || {};
  if (!f.includeAll) rows = rows.filter(function (x) { return x.status !== 'deleted'; });
  if (f.status) rows = rows.filter(function (x) { return x.status === f.status; });
  if (f.folderId) {
    const ids = kb.descendantIds(arr(st.kbFolders), f.folderId);
    const linkIds = arr(st.kbItemLinks).filter(function (l) { return ids.indexOf(l.folderId) >= 0; }).map(function (l) { return l.itemId; });
    rows = rows.filter(function (x) { return ids.indexOf(x.folderId) >= 0 || linkIds.indexOf(x.id) >= 0; });
  }
  if (f.q) {
    const q = low(f.q);
    rows = rows.filter(function (x) { return (low(x.name) + ' ' + low(x.summary) + ' ' + low(x.content)).indexOf(q) >= 0; });
  }
  if (f.productId) rows = rows.filter(function (x) { return x.productId === f.productId; });
  return { ok: true, items: rows, total: rows.length };
}
function itemGet(id) {
  const st = store.load();
  const it = arr(st.kbItems).find(function (x) { return x.id === id; });
  if (!it) return { ok: false, error: '知识不存在' };
  return { ok: true, item: it,
    links: arr(st.kbItemLinks).filter(function (l) { return l.itemId === id; }).map(function (l) {
      return Object.assign({}, l, { path: folderPathName(l.folderId) });
    }),
    versions: arr(st.kbVersions).filter(function (v) { return v.itemId === id; }).sort(function (a, b) { return b.version - a.version; }),
    calls: arr(st.kbCalls).filter(function (c) { return c.itemId === id; }).slice(0, 20) };
}
/* 移动：更新引用关系与索引，绝不产生两份文件 */
function moveItem(payload) {
  const p = payload || {};
  const st = store.load();
  const it = arr(st.kbItems).find(function (x) { return x.id === s(p.id); });
  if (!it) return { ok: false, error: '知识不存在' };
  const pathNames = arr(p.kbPath).length ? arr(p.kbPath).map(s) : null;
  const folderId = pathNames ? ensureFolderPath(pathNames) : s(p.folderId);
  if (!folderId) return { ok: false, error: '请选择目标文件夹' };
  const st2 = store.load();
  const it2 = arr(st2.kbItems).find(function (x) { return x.id === it.id; });
  const oldPath = it2.folderPath || folderPathName(it2.folderId);
  it2.folderId = folderId;
  it2.folderPath = folderPathName(folderId);
  it2.updatedAt = U.now();
  /* 主位置变了：清掉旧主位置的引用，其它引用（多位置展示）保留 */
  st2.kbItemLinks = arr(st2.kbItemLinks).filter(function (l) { return !(l.itemId === it2.id && l.via === 'archive'); });
  st2.kbItemLinks.push({ id: U.id('kbl'), itemId: it2.id, folderId: folderId, createdAt: U.now(), via: 'archive' });
  arr(st2.kbChunks).forEach(function (c) { if (c.docId === it2.id) c.folderId = folderId; });
  store.save(st2);
  log({ op: 'move', name: it2.name, itemId: it2.id, user: s(p.user) || '', from: oldPath,
    to: it2.folderPath, detail: '已移动，目录关系与检索索引已同步更新' });
  return { ok: true, itemId: it2.id, from: oldPath, to: it2.folderPath,
    message: '已从「' + oldPath + '」移动到「' + it2.folderPath + '」' };
}
function revokeItem(payload) {
  const p = payload || {};
  const st = store.load();
  const it = arr(st.kbItems).find(function (x) { return x.id === s(p.id); });
  if (!it) return { ok: false, error: '知识不存在' };
  it.status = 'revoked'; it.revokedAt = U.now(); it.revokedBy = s(p.user) || ''; it.updatedAt = U.now();
  /* 撤销后不再作为默认有效知识参与检索 */
  st.kbChunks = arr(st.kbChunks).filter(function (c) { return c.docId !== it.id; });
  store.save(st);
  log({ op: 'revoke', name: it.name, itemId: it.id, user: s(p.user) || '', detail: '已撤销归档，不再参与检索（历史版本仍可查看恢复）' });
  return { ok: true };
}
function restoreItem(payload) {
  const p = payload || {};
  const st = store.load();
  const it = arr(st.kbItems).find(function (x) { return x.id === s(p.id); });
  if (!it) return { ok: false, error: '知识不存在' };
  it.status = 'confirmed'; it.updatedAt = U.now();
  const content = it.content || it.summary || '';
  st.kbChunks = arr(st.kbChunks);
  if (!st.kbChunks.some(function (c) { return c.docId === it.id; })) {
    kb.splitText(content, {}).chunks.forEach(function (c) {
      st.kbChunks.push({ id: U.id('kbc'), docId: it.id, folderId: it.folderId, index: c.index,
        text: c.text, heading: c.heading || it.name, chars: c.chars, createdAt: U.now() });
    });
  }
  store.save(st);
  log({ op: 'restore', name: it.name, itemId: it.id, user: s(p.user) || '', detail: '已恢复为有效知识并重建索引' });
  return { ok: true };
}
function deleteItem(payload) {
  const p = payload || {};
  const st = store.load();
  const it = arr(st.kbItems).find(function (x) { return x.id === s(p.id); });
  if (!it) return { ok: false, error: '知识不存在' };
  it.status = 'deleted'; it.deletedAt = U.now(); it.updatedAt = U.now();
  st.kbChunks = arr(st.kbChunks).filter(function (c) { return c.docId !== it.id; });
  store.save(st);
  log({ op: 'delete', name: it.name, itemId: it.id, user: s(p.user) || '', detail: '已删除知识（软删除，保留版本记录）' });
  return { ok: true };
}

/* ---------------- 反馈（点赞 / 点踩 / 纠错） ---------------- */
const DISLIKE_REASONS = [
  '产品信息错误', '数据不准确', '分析逻辑错误', '不符合运营实际',
  '内容不完整', '表达不符合要求', '其他原因'
];
function feedback(payload) {
  const p = payload || {};
  const kind = s(p.kind);
  if (['like', 'dislike', 'copy', 'save', 'regen', 'download'].indexOf(kind) < 0) {
    return { ok: false, error: '未知的反馈类型' };
  }
  const st = store.load();
  st.agentFeedback = arr(st.agentFeedback);
  const row = {
    id: U.id('fb'), kind: kind, at: U.now(),
    agentId: s(p.agentId), agentKey: s(p.agentKey),
    userId: s(p.userId) || s(p.user), workspaceId: s(p.workspaceId) || 'default',
    sessionId: s(p.sessionId), messageId: s(p.messageId), taskId: s(p.taskId), artifactId: s(p.artifactId),
    content: s(p.content).slice(0, 20000),
    reason: s(p.reason), correction: s(p.correction).slice(0, 5000)
  };
  /* 同一条消息同一种反馈只保留最新，避免重复点赞刷记录 */
  const dupIdx = st.agentFeedback.findIndex(function (x) {
    return x.kind === kind && x.sessionId === row.sessionId && x.messageId === row.messageId && x.agentKey === row.agentKey;
  });
  if (dupIdx >= 0) st.agentFeedback[dupIdx] = Object.assign(st.agentFeedback[dupIdx], row);
  else st.agentFeedback.unshift(row);
  if (st.agentFeedback.length > 1000) st.agentFeedback = st.agentFeedback.slice(0, 1000);
  store.save(st);
  return { ok: true, feedback: row };
}

/* 点赞 → 触发价值识别并产出归档建议 */
function onLike(payload) {
  const p = payload || {};
  const cfg = settings();
  const fb = feedback(Object.assign({}, p, { kind: 'like' }));
  if (!fb.ok) return fb;
  if (!cfg.likeToGrow) return { ok: true, feedback: fb.feedback, skipped: 'disabled', message: '已在沉淀设置中关闭「点赞触发知识沉淀」' };
  if (cfg.mode === 'manual') return { ok: true, feedback: fb.feedback, skipped: 'manual', message: '当前为手动保存模式，点赞不会自动生成归档建议' };

  const text = s(p.content);
  const cls0 = classifyText(text);
  if (cls0.type === 'secret' || cls0.type === 'chitchat' || cls0.type === 'none') {
    return { ok: true, feedback: fb.feedback, skipped: cls0.type, message: '这条回复没有可沉淀的业务价值（' + cls0.reason + '）' };
  }
  /* 幂等：同一条消息已经生成过建议（无论什么状态）就不再重复生成 */
  const st0 = store.load();
  const existing = arr(st0.kbSuggestions).find(function (x) {
    return (p.messageId && x.sourceMessage === s(p.messageId)) || x.fingerprint === textFingerprint(text);
  });
  if (existing) {
    const archived = existing.status === 'archived' || existing.status === 'merged';
    return { ok: true, feedback: fb.feedback, suggestion: existing, duplicated: true,
      message: archived
        ? '这份成果已归档（' + (existing.folderPath || '') + '），无需重复保存。'
        : existing.status === 'ignored'
          ? '这份成果你之前已选择暂不保存。'
          : '已经为这份成果生成过归档建议，可在「知识库 → 待确认」中处理。' };
  }
  const ent = detectEntities(text + ' ' + s(p.productHint));
  const cls = cls0.type === 'productFact' ? 'productFact'
    : cls0.type === 'sop' ? 'sop'
    : cls0.type === 'artifact' ? 'artifact'
    : cls0.type === 'uncertain' ? 'uncertain' : 'knowledge';
  const ctx = { asin: ent.asins[0] || '', site: ent.site, productName: ent.productName,
    brand: ent.brand, outcomeType: outcomeOf(s(p.agentKey), text) };
  const sug = createSuggestion({
    cls: cls, content: text, summary: s(p.summary) || text.slice(0, 300),
    name: s(p.title) || autoName(cls, { ctx: ctx }),
    productId: cfg.autoProductLink ? ent.productId : null,
    sourceAgent: s(p.agentKey), sourceAgentName: s(p.agentName),
    sourceSession: s(p.sessionId), sourceMessage: s(p.messageId), sourceTask: s(p.taskId),
    origin: 'like', files: arr(p.files),
    ctx: ctx, facts: extractFacts(text)
  });
  /* 智能审核模式：低风险且无冲突 → 自动归档 */
  if (cfg.mode === 'smart' && cfg.lowRiskAuto) {
    const auto = sug.suggestion;
    const lowRisk = ['artifact', 'knowledge'].indexOf(auto.cls) >= 0 && !arr(auto.conflict).length && !auto.dup.exact;
    if (lowRisk) {
      const r = archive({ suggestionId: auto.id, user: s(p.user), linkOutcome: true });
      if (r.ok) return { ok: true, feedback: fb.feedback, autoArchived: true, message: '已按「智能审核」自动归档到「' + r.folderPath + '」，可随时撤销。', itemId: r.itemId };
    }
  }
  return { ok: true, feedback: fb.feedback, suggestion: sug.suggestion,
    message: '我发现这份内容具有复用价值，已为你生成归档建议。' };
}
function outcomeOf(agentKey, text) {
  if (/调研|市场/.test(text)) return '市场调研报告';
  if (/选品/.test(text)) return '选品分析报告';
  if (/竞品/.test(text)) return '竞品分析报告';
  if (/关键词/.test(text)) return '关键词分析报告';
  if (/广告/.test(text)) return '广告分析报告';
  if (/listing|Listing/.test(text)) return 'Listing 优化方案';
  return '其他 Agent 成果';
}

/* 点踩 → 记录原因；有纠正内容时提取为纠错知识建议 */
function onDislike(payload) {
  const p = payload || {};
  const cfg = settings();
  const fb = feedback(Object.assign({}, p, { kind: 'dislike' }));
  if (!fb.ok) return fb;
  const correction = s(p.correction);
  if (!correction || !cfg.correctionLearn) {
    return { ok: true, feedback: fb.feedback, message: '已记录你的反馈（' + (s(p.reason) || '未选原因') + '）。该回答不会进入已确认知识库。' };
  }
  const ent = detectEntities(correction);
  const sug = createSuggestion({
    cls: 'correction', content: correction,
    summary: '纠错内容：' + correction.slice(0, 200),
    name: '纠错案例 · ' + (s(p.reason) || '内容纠正') + ' · ' + new Date().toISOString().slice(0, 10),
    productId: ent.productId, sourceAgent: s(p.agentKey), sourceAgentName: s(p.agentName),
    sourceSession: s(p.sessionId), sourceMessage: s(p.messageId), origin: 'correction',
    ctx: { asin: ent.asins[0] || '', site: ent.site, productName: ent.productName, brand: ent.brand }
  });
  return { ok: true, feedback: fb.feedback, suggestion: sug.suggestion,
    message: '已记录错误原因，并从你的纠正内容中提取出可复用知识，等待你确认归档。' };
}

/* ---------------- 对话知识提取（无需点赞即可主动提示） ---------------- */
function extractFromChat(payload) {
  const p = payload || {};
  const cfg = settings();
  if (!cfg.chatExtract) return { ok: true, skipped: 'disabled' };
  const text = s(p.text);
  if (text.length < 20) return { ok: true, skipped: 'short' };
  const cls0 = classifyText(text);
  if (['secret', 'chitchat', 'none'].indexOf(cls0.type) >= 0) return { ok: true, skipped: cls0.type };
  /* 只对明确的产品事实 / 经验做主动提示，避免打扰 */
  if (['productFact', 'sop'].indexOf(cls0.type) < 0) return { ok: true, skipped: 'low-value' };
  if (cls0.type === 'opsExp' && !cfg.opsExpDetect) return { ok: true, skipped: 'disabled' };
  if (cls0.type === 'sop' && !cfg.sopDetect) return { ok: true, skipped: 'disabled' };

  const ent = detectEntities(text);
  const facts = extractFacts(text);
  /* 产品事实且未关联到产品 → 不提示，避免塞错地方 */
  if (cls0.type === 'productFact' && !ent.productId && !ent.asins.length) return { ok: true, skipped: 'no-product' };

  /* 缺口检测：产品已有 specs 里缺哪些 */
  let gaps = [];
  if (cls0.type === 'productFact' && ent.productId && cfg.gapDetect) {
    const st = store.load();
    const prod = arr(st.products2).find(function (x) { return x.id === ent.productId; });
    if (prod) {
      gaps = facts.filter(function (f) { return s(prod.specs).indexOf(f.key) < 0; })
        .map(function (f) { return { key: f.key, value: f.value }; });
    }
  }
  const ctx = { asin: ent.asins[0] || (ent.products[0] ? ent.products[0].asin : ''), site: ent.site,
    productName: ent.productName, brand: ent.brand, opsSub: '关键词运营' };
  const cls = cls0.type === 'sop' ? 'sop' : 'productFact';
  const sug = createSuggestion({
    cls: cls, content: text, summary: text.slice(0, 300),
    name: autoName(cls, { ctx: ctx }), productId: ent.productId,
    sourceAgent: s(p.agentKey), sourceAgentName: s(p.agentName),
    sourceSession: s(p.sessionId), sourceMessage: s(p.messageId), origin: 'chat',
    ctx: ctx, facts: facts
  });
  const s2 = sug.suggestion;
  return { ok: true, suggestion: s2, gaps: gaps, facts: facts,
    cls: cls0.type,
    message: cls0.type === 'productFact'
      ? '我发现当前产品库缺少以下参数，同时产品知识库尚未收录这份资料，是否需要补充？'
      : '我把这段话识别为可复用的运营经验，是否沉淀成 SOP 供后续所有相关 Agent 参考？' };
}

/* ---------------- 知识与数据检索（供 Agent 调用，带权限过滤） ---------------- */
function permissionsOf(user) {
  const u = user || {};
  /* 管理员 / 未指定用户时视为团队全量可见 */
  if (!u.id || u.role === 'admin') return { all: true, data: ['products', 'competitors', 'keywords', 'reports'] };
  const p = u.perms || {};
  return { all: false, data: arr(p.data) };
}
function searchKnowledge(payload) {
  const p = payload || {};
  const q = s(p.query);
  if (!q) return { ok: true, hits: [], note: '没有提供检索词' };
  const perms = permissionsOf(p.user);
  const st = store.load();
  const hits = kb.search(q, p.folderId, Number(p.limit) || 8);
  /* 权限过滤 + 补知识元数据 */
  const allowed = hits.filter(function (h) {
    const it = arr(st.kbItems).find(function (x) { return x.id === h.docId; });
    if (!it) return true;            // 旧 kbDocs 记录（用户直传资料）
    if (it.visibility === 'private' && !perms.all && s(it.owner) !== s(p.user && p.user.id)) return false;
    return it.status !== 'revoked' && it.status !== 'deleted';
  });
  const st2 = store.load();
  const out = allowed.map(function (h) {
    const it = arr(st2.kbItems).find(function (x) { return x.id === h.docId; });
    return Object.assign({}, h, it ? { itemId: it.id, name: it.name, type: it.type,
      typeName: it.typeName, version: it.version, productId: it.productId, asin: it.asin,
      updatedAt: it.updatedAt, sourceAgent: it.sourceAgent } : {});
  });
  if (out.length) {
    st2.kbCalls = arr(st2.kbCalls);
    out.forEach(function (h) {
      st2.kbCalls.unshift({ id: U.id('kcall'), at: U.now(), itemId: h.itemId || h.docId,
        query: q, agent: s(p.agentKey), user: s(p.user && p.user.id) });
    });
    if (st2.kbCalls.length > 3000) st2.kbCalls = st2.kbCalls.slice(0, 3000);
    store.save(st2);
  }
  return { ok: true, hits: out, total: out.length,
    note: out.length ? '' : '知识库中没有检索到相关内容；不会编造资料。' };
}

/* 统一检索：业务数据 + 知识库，供 Agent 执行任务前调用 */
function retrieve(payload) {
  const p = payload || {};
  const res = require('./resources');
  const perms = permissionsOf(p.user);
  const out = { ok: true, data: {}, knowledge: [], missing: [] };
  if (perms.all || perms.data.indexOf('products') >= 0) {
    const pl = res.products({ q: p.asin || p.query || '' });
    out.data.products = pl.products.slice(0, 5);
    if (!pl.products.length) out.missing.push('产品库中没有匹配的产品（ASIN / 名称）');
  }
  const kn = searchKnowledge({ query: s(p.query || p.asin || ''), user: p.user, agentKey: p.agentKey, limit: 6 });
  /* 相关性门槛：检索词的「主体」必须命中（整词命中得分高；双子切片容易假阳性，只做加分） */
  const whole = kb.tokenize(s(p.query || p.asin || '')).filter(function (t) { return t.length >= 3; });
  out.knowledge = kn.hits.filter(function (h) {
    if (!whole.length) return false;
    const blob = ((h.name || h.docName || '') + ' ' + (h.snippet || '') + ' ' + (h.heading || '')).toLowerCase();
    return whole.some(function (t) { return blob.indexOf(t.toLowerCase()) >= 0; });
  });
  if (!out.knowledge.length) out.missing.push('知识库中没有该主题的资料（说明书 / 卖点 / SOP 等）');
  /* 产品缺口：说明书 / 规格 / 卖点 / FAQ 是否齐备 */
  if (p.productId) {
    const st = store.load();
    const prod = arr(st.products2).find(function (x) { return x.id === p.productId; });
    if (prod) {
      if (!s(prod.specs)) out.missing.push('产品库缺少规格参数');
      const docs = kb.docsByProduct(prod.id, prod.asin);
      if (!docs.length) out.missing.push('产品知识库尚无该产品的资料文件');
      out.product = { id: prod.id, name: prod.name, asin: prod.asin, site: prod.site, specs: prod.specs || '' };
    }
  }
  return out;
}

/* ---------------- 统计 ---------------- */
function stats() {
  const st = store.load();
  const items0 = arr(st.kbItems).filter(function (x) { return x.status !== 'deleted'; });
  const week = Date.now() - 7 * 24 * 3600 * 1000;
  const auto = items0.filter(function (x) { return ['like', 'chat', 'agent', 'correction', 'upload-file'].indexOf(x.origin) >= 0; }).length;
  const pending = arr(st.kbSuggestions).filter(function (x) { return x.status === 'pending'; }).length;
  const weekNew = items0.filter(function (x) { return new Date(x.createdAt).getTime() >= week; }).length;
  const calls = arr(st.kbCalls).length;
  return { ok: true, all: items0.length + arr(st.kbDocs).length, auto: auto,
    pending: pending, weekNew: weekNew,
    confirmed: items0.length, suggestions: arr(st.kbSuggestions).length,
    logs: arr(st.kbGrowthLogs).length, calls: calls,
    reused: Array.from(new Set(arr(st.kbCalls).map(function (c) { return c.itemId; }))).length,
    corrections: arr(st.kbItems).filter(function (x) { return x.type === 'correction'; }).length,
    feedbacks: arr(st.agentFeedback).length };
}

/* ---------------- 自然语言改归档位置 ---------------- */
function reinterpret(payload) {
  const p = payload || {};
  const text = s(p.instruction);
  const sug = arr(store.load().kbSuggestions).find(function (x) { return x.id === s(p.suggestionId); });
  if (!sug) return { ok: false, error: '归档建议不存在' };
  /* 解析：优先匹配「放到 X / 移到 X / 归档到 X」；若句中带「不要放到 A，」这类否定，取最后一个匹配 */
  const re = /(?:放到|移到|移动到|归档到|放进|存到|放在|改到)\s*[「"']?([^「」"',，。]+)[」"']?/g;
  const hits = [];
  let mm;
  while ((mm = re.exec(text)) !== null) { if (s(mm[1])) hits.push(s(mm[1])); }
  let target = hits.length ? hits[hits.length - 1] : '';
  if (!target) return { ok: false, error: '没听懂要放到哪个位置，请说明目标文件夹，例如「放到运营知识库 / 关键词运营」' };
  /* 去掉「的优秀 Listing 案例里面」这类尾巴修饰，只留目录名本身 */
  target = target.replace(/^(的|到|在)/, '')
    .replace(/(里面|里边|里|中|下面|下|吧|谢谢|文件夹)$/g, '')
    .replace(/^(优秀|新的|这个|那个)/, '')
    .trim();
  let parts = target.split(/[\/>＞·]/).map(s).filter(Boolean);
  const ROOTS = { '产品知识库': '产品知识库', '产品': '产品知识库', '运营知识库': '运营知识库', '运营': '运营知识库',
    '工作成果库': '工作成果库', '工作成果': '工作成果库', '个人知识库': '个人知识库', '个人': '个人知识库' };
  /* 根目录判定：先看「目标路径里」是否自带根目录名，没有再看整句否定后的最终目标段 */
  const normRoot = function (x) {
    const k = Object.keys(ROOTS).find(function (r) { return s(x).indexOf(r) === 0; });
    return k ? ROOTS[k] : null;
  };
  let foundRoot = null;
  if (parts.length && normRoot(parts[0])) foundRoot = normRoot(parts[0]);
  if (!foundRoot && parts.length) {
    /* 「工作成果库的优秀 Listing 案例」这种：把前缀根目录切出来 */
    const first = parts[0];
    const rk = Object.keys(ROOTS).find(function (r) { return first.indexOf(r) >= 0; });
    if (rk && first !== ROOTS[rk]) {
      const rest = first.slice(first.indexOf(rk) + rk.length).replace(/^的/, '').trim();
      parts = [ROOTS[rk]].concat(rest ? [rest] : [], parts.slice(1));
      foundRoot = ROOTS[rk];
    }
  }
  if (!foundRoot) {
    Object.keys(ROOTS).forEach(function (k) { if (!foundRoot && target.indexOf(k) >= 0) foundRoot = ROOTS[k]; });
  }
  if (foundRoot) {
    /* 把根目录名从首段里剥掉，剩余部分作为子目录保留 */
    const first = parts[0] || '';
    let rest = '';
    if (first.indexOf(foundRoot) >= 0) rest = first.slice(first.indexOf(foundRoot) + foundRoot.length);
    else {
      const k = Object.keys(ROOTS).find(function (r) { return first.indexOf(r) === 0; });
      if (k) rest = first.slice(k.length);
    }
    rest = rest.replace(/^[的\s]+/, '').trim();
    parts = [foundRoot].concat(rest ? [rest] : [], parts.slice(1));
  } else {
    /* 没写根目录：按语义关键词补全（先判「成果/报告/调研」类，再判 SOP） */
    if (/报告|方案|成果|调研|分析|复盘/.test(target)) parts.unshift('工作成果库');
    else if (/SOP|经验|政策|合规|方法|案例/.test(target)) parts.unshift('运营知识库');
    else if (/说明书|规格|参数|卖点|认证|FAQ/.test(target)) parts.unshift('产品知识库');
    else if (/个人|笔记/.test(target)) parts.unshift('个人知识库');
    else parts.unshift('运营知识库');
  }
  sug.location = Object.assign({}, sug.location, { kbPath: parts });
  const st = store.load();
  const i = arr(st.kbSuggestions).findIndex(function (x) { return x.id === sug.id; });
  st.kbSuggestions[i] = sug;
  store.save(st);
  log({ op: 'suggest-update', name: sug.name, suggestId: sug.id, user: s(p.user) || '',
    to: parts.join(' / '), detail: '按用户自然语言指令重新生成归档位置' });
  return { ok: true, suggestion: sug, kbPath: parts,
    message: '已改为归档到「' + parts.join(' / ') + '」' };
}

module.exports = {
  DEFAULT_SETTINGS, MODES, settings, saveSettings, DISLIKE_REASONS,
  classifyText, suggestLocation, detectEntities, extractFacts, conflictCheck,
  findDuplicates, textFingerprint, similarity, createSuggestion, suggestions,
  archive, ignoreSuggestion, batchDecide, items, itemGet, moveItem, revokeItem,
  restoreItem, deleteItem, feedback, onLike, onDislike, extractFromChat,
  searchKnowledge, retrieve, stats, growthLogs, reinterpret, ensureFolderPath, folderPathName
};
