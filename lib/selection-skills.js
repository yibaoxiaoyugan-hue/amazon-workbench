/* 选品 Skill 注册表
 *
 * 数据来源：用户提供的 Yangfan-Selection-14-Skills.zip
 *   - 每个 Skill 一个目录，含 SKILL.md（业务规则）+ agents/openai.yaml + assets/icon.svg
 *   - Yangfan-Routing.json 定义「页面 → 可用 Skill」绑定与路由元数据
 *
 * 这个文件做三件事：
 *   1) 扫描 skills/ 目录，解析每个 SKILL.md 的 frontmatter 与关键段落
 *   2) 按 Routing.json 提供「当前页面可用哪些 Skill」
 *   3) 提供统一的输出结构校验（status / items / evidence / missing / next）
 *
 * 为什么要校验输出结构：14 个 Skill 的 SKILL.md 都明确要求
 *   「工作台调用时返回 JSON 对象，skill 固定为 <name>，status 取 ready/partial/blocked，
 *     items 为对象数组…evidence 数组…missing 为缺口数组，next 为下一步建议」
 * 如果不校验，Agent 很容易返回一段散文，前端就没法渲染。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const SKILL_DIR = path.join(__dirname, '..', 'skills');
const ROUTING_FILE = path.join(SKILL_DIR, 'Yangfan-Routing.json');

/* 这 14 个是选品业务 Skill；skills/ 目录里还有别的模块的 Skill，不混进来 */
const SELECTION_SKILLS = [
  'growth-product-selection', 'blue-ocean-selection', 'new-product-selection',
  'keyword-selection', 'competitor-store-selection', 'review-opportunity-selection',
  'supply-chain-selection', 'product-line-extension',
  'market-research', 'product-comparison', 'profit-analysis',
  'selection-risk-review', 'selection-decision', 'selection-report'
];

const CORE_EIGHT = SELECTION_SKILLS.slice(0, 8);
const COMMON_SIX = SELECTION_SKILLS.slice(8);

/* 中文名（Routing.json 里有 label，读不到时用这张兜底表） */
const FALLBACK_LABEL = {
  'growth-product-selection': '爆款潜力分析',
  'blue-ocean-selection': '蓝海市场分析',
  'new-product-selection': '新品黑马筛选',
  'keyword-selection': '关键词选品',
  'competitor-store-selection': '竞店选品',
  'review-opportunity-selection': '差评改良分析',
  'supply-chain-selection': '供应链选品',
  'product-line-extension': '产品线延伸',
  'market-research': '市场调研',
  'product-comparison': '产品对比',
  'profit-analysis': '成本利润分析',
  'selection-risk-review': '选品风险检查',
  'selection-decision': '选品决策',
  'selection-report': '标准化选品报告'
};

const FALLBACK_ICON = {
  'growth-product-selection': '🔥', 'blue-ocean-selection': '🌊',
  'new-product-selection': '🌱', 'keyword-selection': '🔍',
  'competitor-store-selection': '🏪', 'review-opportunity-selection': '💬',
  'supply-chain-selection': '🏭', 'product-line-extension': '🧩',
  'market-research': '📊', 'product-comparison': '⚖️',
  'profit-analysis': '💰', 'selection-risk-review': '🛡️',
  'selection-decision': '🎯', 'selection-report': '📄'
};

/* ---------------- 解析 ---------------- */
function parseFrontmatter(md) {
  const m = String(md).match(/^---\s*\n([\s\S]*?)\n---/);
  const out = {};
  if (!m) return out;
  m[1].split('\n').forEach(function (line) {
    const i = line.indexOf(':');
    if (i < 0) return;
    const k = line.slice(0, i).trim();
    const v = line.slice(i + 1).trim();
    if (k) out[k] = v;
  });
  return out;
}

/* 抽取 SKILL.md 的二级段落，供前端展示「这个 Skill 会做什么」 */
function parseSections(md) {
  const secs = [];
  let cur = null;
  String(md).split('\n').forEach(function (rawLine) {
    /* 兼容 CRLF：Windows 下 SKILL.md 行尾带 \r，$ 锚点会失配，导致解析不到任何章节。 */
    const line = rawLine.replace(/\r$/, '');
    const h = line.match(/^##\s+(.+)$/);
    if (h) {
      cur = { title: h[1].trim(), lines: [] };
      secs.push(cur);
      return;
    }
    if (cur && line.trim()) cur.lines.push(line.trim());
  });
  return secs.map(function (s) { return { title: s.title, body: s.lines.join('\n') }; });
}

let _cache = null;
function loadAll() {
  if (_cache) return _cache;
  const list = [];
  SELECTION_SKILLS.forEach(function (key) {
    const dir = path.join(SKILL_DIR, key);
    const file = path.join(dir, 'SKILL.md');
    let md = '';
    try { md = fs.readFileSync(file, 'utf8'); } catch (e) { md = ''; }
    const fm = parseFrontmatter(md);
    const secs = parseSections(md);
    /* 从「执行」段落里抽出步骤数，让界面能显示"这个 Skill 有几步" */
    const execSec = secs.find(function (s) {
      return /执行|步骤/.test(s.title);
    });
    const steps = execSec
      ? execSec.body.split('\n').filter(function (l) { return /^\d+\./.test(l); }).length : 0;

    list.push({
      key: key,
      name: fm.name || key,
      label: FALLBACK_LABEL[key] || key,
      icon: FALLBACK_ICON[key] || '◆',
      group: CORE_EIGHT.indexOf(key) >= 0 ? 'core' : 'common',
      groupLabel: CORE_EIGHT.indexOf(key) >= 0 ? '核心选品' : '通用分析与决策',
      description: fm.description || '',
      sections: secs,
      stepCount: steps,
      hasFile: !!md,
      /* 验收例：每个 SKILL.md 末尾都有，用来做自检 */
      acceptance: (secs.find(function (s) { return /验收/.test(s.title); }) || {}).body || ''
    });
  });
  _cache = { skills: list, byKey: list.reduce(function (a, x) { a[x.key] = x; return a; }, {}) };
  return _cache;
}

/* ---------------- 路由 ---------------- */
let _routing = null;
function routing() {
  if (_routing) return _routing;
  let raw = null;
  try { raw = JSON.parse(fs.readFileSync(ROUTING_FILE, 'utf8')); } catch (e) { raw = null; }
  _routing = raw || { pages: {}, routes: [] };
  return _routing;
}

/* 六页签中文名 → 该页可用的 Skill key 列表 */
function skillsForPage(pageName) {
  const r = routing();
  const list = (r.pages && r.pages[pageName]) || [];
  return list.filter(function (k) { return SELECTION_SKILLS.indexOf(k) >= 0; });
}

/* 页面列表（按业务顺序） */
const PAGE_ORDER = ['商机发现', '候选产品池', '市场调研', '产品对比', '选品决策', '选品策略'];

function menu() {
  const all = loadAll();
  const r = routing();
  return {
    ok: true,
    total: all.skills.length,
    coreCount: CORE_EIGHT.length,
    commonCount: COMMON_SIX.length,
    pages: PAGE_ORDER.map(function (p) {
      const keys = skillsForPage(p);
      return {
        page: p,
        skills: keys.map(function (k) {
          const s = all.byKey[k];
          return s ? { key: s.key, label: s.label, icon: s.icon, group: s.group } : { key: k, label: k };
        })
      };
    }),
    skills: all.skills.map(function (s) {
      return { key: s.key, label: s.label, icon: s.icon, group: s.group,
        groupLabel: s.groupLabel, stepCount: s.stepCount, hasFile: s.hasFile };
    }),
    /* 路由元数据：触发条件、建议输入、结果字段、下游 Skill */
    routes: (r.routes || []).filter(function (x) {
      return SELECTION_SKILLS.indexOf(x.skill) >= 0;
    })
  };
}

function detail(key) {
  const all = loadAll();
  const s = all.byKey[key];
  if (!s) return { ok: false, error: '未知 Skill：' + key };
  const rt = (routing().routes || []).find(function (x) { return x.skill === key; }) || null;
  return { ok: true, skill: s, route: rt };
}

/* ---------------- 输出结构校验 ---------------- */
/* SKILL.md 统一要求：skill / status(ready|partial|blocked) / items / evidence / missing / next */
const VALID_STATUS = ['ready', 'partial', 'blocked'];

function validateOutput(key, out) {
  const errs = [];
  if (!out || typeof out !== 'object') return { ok: false, errors: ['输出不是对象'] };
  if (out.skill !== key) errs.push('skill 字段应为 ' + key + '，实际 ' + out.skill);
  if (VALID_STATUS.indexOf(out.status) < 0) {
    errs.push('status 必须是 ready / partial / blocked，实际 ' + out.status);
  }
  if (!Array.isArray(out.items)) errs.push('items 必须是数组');
  if (!Array.isArray(out.evidence)) errs.push('evidence 必须是数组');
  if (!Array.isArray(out.missing)) errs.push('missing 必须是数组');

  /* 关键一致性：blocked 时不该有 items；ready 时不该有 missing 造成的矛盾 */
  if (out.status === 'blocked' && Array.isArray(out.items) && out.items.length) {
    errs.push('status=blocked 却返回了 items，应当 items 为空并说明缺什么');
  }
  if (out.status === 'ready' && Array.isArray(out.missing) && out.missing.length) {
    errs.push('status=ready 却有 missing，应为 partial');
  }
  /* items 每项要有 id 和 evidence_ids，否则结论无法追溯 */
  if (Array.isArray(out.items)) {
    out.items.forEach(function (it, i) {
      if (!it || !it.id) errs.push('items[' + i + '] 缺 id');
      if (it && !Array.isArray(it.evidence_ids)) errs.push('items[' + i + '] 缺 evidence_ids 数组');
    });
  }
  return { ok: errs.length === 0, errors: errs };
}

/* 把 Skill 输出规范成前端能直接渲染的结构（容错，不抛错） */
function normalizeOutput(key, out) {
  const o = out && typeof out === 'object' ? out : {};
  return {
    skill: key,
    label: (loadAll().byKey[key] || {}).label || key,
    status: VALID_STATUS.indexOf(o.status) >= 0 ? o.status : 'blocked',
    items: Array.isArray(o.items) ? o.items : [],
    evidence: Array.isArray(o.evidence) ? o.evidence : [],
    missing: Array.isArray(o.missing) ? o.missing : ['未返回任何数据'],
    next: o.next || null,
    /* 校验结果一并带出去，前端可以提示"这份输出不合规" */
    valid: validateOutput(key, {
      skill: key, status: o.status, items: o.items, evidence: o.evidence, missing: o.missing
    })
  };
}

module.exports = {
  SKILL_DIR, SELECTION_SKILLS, CORE_EIGHT, COMMON_SIX, PAGE_ORDER,
  FALLBACK_LABEL, FALLBACK_ICON, VALID_STATUS,
  loadAll, routing, skillsForPage, menu, detail, validateOutput, normalizeOutput,
  parseFrontmatter, parseSections
};
