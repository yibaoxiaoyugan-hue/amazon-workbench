/* 「Listing 与视觉」9 个 Skill 的规范层
 *
 * 目标：把标题 / 五点 / 关键词布局 / A+ / 主图 / 附图 / 视频 / 品牌 / 本地化
 *       这 9 件事，从「散落在若干步骤里的提示词」收成一份可查、可校验、可填入的规范。
 *
 * 这里只放规范和确定性校验，不调用模型：
 *   - 每个 Skill 的提示词模板里的 {变量} 可以用项目的事实/卖点自动填充
 *   - 能算的都算出来（字符数、字节数、覆盖率、埋词位置、堆砌次数、合规项逐条打勾），
 *     算不出来的明确标「待填」，不编造
 *
 * 与 lib/listing-gen.js 的分工：
 *   listing-gen 负责「生成与落库」，这里负责「规范怎么说 + 产出是否达标」。
 */
'use strict';
const store = require('./store');
const U = require('./util');

/* ---------------- 9 个 Skill ---------------- */
const SKILLS = [
  {
    no: 15, key: 'title-forge', name: '标题生成', stage: 'copy',
    ability: '文本生成',
    role: '按站点规范产出候选标题，兼顾埋词、可读性和转化率。',
    input: '品牌名、核心词表、产品属性、适用场景、站点规范',
    output: '5 个候选标题、字符数、埋词位置标注、可读性评分、推荐版本',
    prompt: '按 {站点} 站标题规范为以下产品生成标题：品牌 {品牌名}、核心词 {词1/词2/词3}、关键属性 {材质/尺寸/容量/颜色}、适用场景 {场景}、规格 {件数/套装}。\n' +
      '规范：≤200 字符（部分类目 ≤80）、首字母大写、禁用促销词与 emoji、禁用主观夸大表述、不使用全大写单词、不堆砌重复词根。\n' +
      '结构建议：Brand + 核心词 + 关键差异化属性 + 适用场景 + 规格/数量。\n' +
      '输出：\n' +
      '1) 5 个候选标题，每个标注：字符数、是否超限、埋了哪些核心词及其位置（前 80 字符内是否含主词）、可读性评分（1-10）；\n' +
      '2) 说明每个版本的侧重（偏 SEO / 偏转化 / 偏差异化）；\n' +
      '3) 推荐一个主用版本并说明理由；\n' +
      '4) 列出标题中未覆盖但建议放到五点或 ST 的词。'
  },
  {
    no: 16, key: 'bullet-writer', name: '五点描述', stage: 'copy',
    ability: '文本生成',
    role: '每点用「钩子+利益+支撑」结构，直接回应差评痛点，同时自然埋词。',
    input: '痛点表（来自 Review Miner）、产品卖点、关键词表、竞品五点',
    output: '5 条五点文案、每点埋词说明、痛点回应标注、关键词密度检查',
    prompt: '为以下产品撰写 5 条五点描述：产品 {名称}、核心卖点 {卖点1/2/3}、需回应的用户痛点 {来自评论挖掘的 TOP5 痛点}、需埋入的关键词 {词表}。\n' +
      '每点结构：【全大写钩子词（2-4 词）】+ 利益点（一句话讲清对用户有什么好处）+ 支撑细节（参数/材质/认证/场景佐证）。\n' +
      '要求：\n' +
      '1) 每条 ≤ 200 字符，移动端前 3 条必须承载最强卖点；\n' +
      '2) 至少 2 条直接回应竞品差评痛点，用「别人做不到、我们做到了」的对比语气但不贬低竞品；\n' +
      '3) 自然埋入 8-12 个关键词，禁止硬堆砌；\n' +
      '4) 输出后附「关键词密度检查表」：目标词 / 出现在第几点 / 是否达标；\n' +
      '5) 标注哪些词还需放到描述或后台 ST 补位。'
  },
  {
    no: 17, key: 'keyword-layout', name: '关键词布局', stage: 'copy',
    ability: '文本生成 / 表格',
    role: '规划全字段埋词地图与后台 ST，既要覆盖又不能堆砌。',
    input: '关键词分层表、已写好的标题与五点、站点字节限制',
    output: 'ST 后台 249 字节方案、字段埋词地图、覆盖率报告、堆砌风险提示',
    prompt: '基于已完成的标题与五点：{粘贴标题与五点}，以及关键词分层表 {粘贴词表}，规划完整关键词布局：\n' +
      '1) 输出后台 Search Terms 方案（≤249 字节）：不重复标题/五点已出现的词、不用逗号分隔（用空格）、不浪费字节在单复数与介词、按搜索量降序排列，并给出实际字节数；\n' +
      '2) 输出「字段埋词地图」：标题 / 五点1-5 / 产品描述 / A+ 文案 / 图片文件名与 alt 文本，每个字段分配哪些词；\n' +
      '3) 计算关键词覆盖率：目标词表中已被覆盖的比例，列出未覆盖词及补位方案；\n' +
      '4) 堆砌风险检查：任一词在标题+五点中出现超过 {N} 次则预警；\n' +
      '5) 给出后续广告应优先投放的词（未被自然埋入但高价值的词）。'
  },
  {
    no: 18, key: 'aplus-designer', name: 'A+ 页面设计', stage: 'aplus',
    ability: '文档排版 / 图像生成',
    role: '规划 A+ 模块结构与文案版式，直接产出可交付的设计稿。',
    input: '产品卖点、参数表、对比维度、品牌调性、竞品 A+ 结构',
    output: '模块结构规划、每个模块的文案与配图需求、尺寸规格、HTML 版式稿',
    prompt: '为 {产品} 规划 A+ 页面（品牌旗舰版）：卖点 {卖点1/2/3}、参数 {参数表}、对比维度 {维度}、品牌调性 {描述}。\n' +
      '1) 规划模块顺序（建议 5-7 个模块）：品牌故事横幅 → 核心卖点图文 → 场景应用图 → 参数规格表 → 同类对比表 → 细节工艺图 → FAQ / 售后承诺；\n' +
      '2) 每个模块输出：标题文案、正文文案、配图需求描述（画面内容+构图+文字叠加）、尺寸规格（970×600 / 970×300 / 300×300）；\n' +
      '3) 对比表要包含「我们 vs 普通产品」的 4-6 个维度，用事实参数而非主观形容词；\n' +
      '4) 文案需自然含关键词但不过度堆砌，禁用禁用词（如 cure / guarantee / FDA approved 等敏感表述）；\n' +
      '5) 生成一份 HTML 版式稿，可直接预览并可导出为图片或文档。\n' +
      '注意移动端优先：文字在小屏上必须可读，单张图文字不超过 3 行。'
  },
  {
    no: 19, key: 'main-image', name: '主图规划', stage: 'images',
    ability: '图像生成 / 图像编辑',
    role: '产出符合亚马逊主图规范的主图方案，主图直接决定点击率。',
    input: '产品实物信息、竞品主图风格、差异化卖点',
    output: '主图需求说明、3-5 个候选方案、合规核验清单、图像生成提示词',
    prompt: '为 {产品} 规划亚马逊主图：产品 {描述}、核心差异化 {卖点}、竞品主图风格参考 {描述}。\n' +
      '规范：纯白背景 RGB(255,255,255)、产品占画面 ≥85%、最长边 ≥1600px（建议 2000px 以上支持缩放）、无文字/水印/边框/非售物品、无模特（除非类目允许）、如实呈现。\n' +
      '输出：\n' +
      '1) 主图需求说明：拍摄角度、光影方案、是否带配件、比例与留白；\n' +
      '2) 生成 3-5 个候选主图方案，每个说明：角度、光影、道具、差异化表达；\n' +
      '3) 每个方案附「合规核验清单」（逐条打勾：白底/占比/尺寸/无文字/无水印/无配件误导）；\n' +
      '4) 给出用于 A/B 测试的建议（亚马逊 Manage Your Experiments）；\n' +
      '5) 输出可直接用于图像生成的英文提示词（每个方案一条），提示词需明确 white background、studio lighting、product photography、high detail 等要素。'
  },
  {
    no: 20, key: 'sub-image', name: '附图与场景图', stage: 'images',
    ability: '图像生成 / 图像编辑',
    role: '6-7 张附图构成完整的说服链路，从卖点到尺寸到场景到对比。',
    input: '卖点清单、尺寸参数、使用场景、竞品附图结构',
    output: '附图内容矩阵、每张的构图说明与叠加文案、图像生成提示词',
    prompt: '为 {产品} 规划 6-7 张附图，构成完整说服链路：卖点 {清单}、尺寸 {参数}、场景 {场景1/2}、竞品附图结构 {描述}。\n' +
      '建议分配：① 核心卖点图（最强差异点）② 尺寸/规格标注图 ③ 使用场景图 ④ 细节工艺/材质特写 ⑤ 对比图（我们 vs 普通）⑥ 使用步骤图或套装内容图 ⑦ 包装/售后保障图。\n' +
      '每张输出：\n' +
      '- 画面构图描述（主体位置、背景、道具、视角）；\n' +
      '- 叠加文案（≤3 行，每行 ≤12 词，中英对照）；\n' +
      '- 字号与对比度要求（移动端缩略图下可读）；\n' +
      '- 合规注意（不出现竞品 logo、不做虚假对比、不出现未授权人物肖像）；\n' +
      '- 用于图像生成的英文提示词。\n' +
      '最后给出 7 张图的排列顺序建议与理由。'
  },
  {
    no: 21, key: 'video-script', name: '主图视频脚本', stage: 'images',
    ability: '文本生成 / 视频生成',
    role: '把主图、五点、场景串成 15-30 秒主图视频脚本，首 3 秒抓人。',
    input: '主图卖点、五点描述、使用场景、品牌调性',
    output: '分镜脚本（时间轴/画面/字幕/旁白/音效）、时长与 ROI 预估、视频生成提示词',
    prompt: '为 {产品} 写一条 15-30 秒亚马逊主图视频脚本：核心卖点 {卖点1/2/3}、使用场景 {场景}、目标人群 {人群}、品牌调性 {描述}。\n' +
      '要求：\n' +
      '1) 首 3 秒必须出现核心卖点或强视觉冲突（前 3 秒决定完播率）；\n' +
      '2) 分镜表格：镜号 / 时长 / 画面描述 / 字幕（站点语言） / 旁白 / 音效；\n' +
      '3) 字幕每屏 ≤ 2 行，移动端可读；\n' +
      '4) 不出现「最好、第一、100%」等绝对化表述与未授权品牌/专利元素；\n' +
      '5) 给出视频生成英文提示词，以及画面与主图的关系（哪几镜直接复用主图素材）。'
  },
  {
    no: 22, key: 'brand-story', name: '品牌故事与旗舰店', stage: 'aplus',
    ability: '文本生成 / 文档排版',
    role: '把品牌理念、信任背书与产品线串成旗舰店结构。',
    input: '品牌名、品牌故事素材、产品线、资质认证',
    output: '品牌故事文案、旗舰店页面结构、模块文案、图片与素材需求',
    prompt: '为品牌 {品牌名} 规划品牌故事与旗舰店页面：品牌故事素材 {素材}、产品线 {产品}、资质认证 {资质}、目标人群 {人群}。\n' +
      '输出：\n' +
      '1) 品牌故事文案（150-300 字，站点语言 + 中文对照），讲清「为什么要做这个品牌」而不是堆形容词；\n' +
      '2) 旗舰店页面结构：首屏 Banner → 品牌故事 → 核心产品线 → 技术/资质背书 → 用户评价/场景 → 联系与售后；\n' +
      '3) 每个模块的标题、正文、图片素材需求与尺寸；\n' +
      '4) 品牌调性关键词 5 个（用于统一全站视觉）；\n' +
      '5) 合规提示：不出现未获得的认证与夸大承诺。'
  },
  {
    no: 23, key: 'multi-locale', name: '多站点本地化', stage: 'final',
    ability: '文本生成 / 翻译',
    role: '把一套英文主稿按目标站点的语言习惯与合规要求本地化，而不是逐字机翻。',
    input: '主稿文案（标题/五点/描述）、目标站点列表、站点合规差异',
    output: '各站点本地化文案、差异说明（度量单位/货币/词汇/合规）、本地化检查报告',
    prompt: '把以下主稿本地化到 {目标站点}：标题 {标题}、五点 {五点}、描述 {描述}、目标站点语言 {语言}。\n' +
      '要求：\n' +
      '1) 使用站点语言撰写，符合当地搜索习惯与表达，不要机器直译；\n' +
      '2) 统一度量单位与货币（如英寸→厘米、美元→日元）；\n' +
      '3) 按站点合规差异调整（如德国站禁用比较级、日本站标题 ≤50 字符）；\n' +
      '4) 每个站点同时给中文对照，方便运营核对；\n' +
      '5) 输出「本地化检查报告」：哪些字段做了改动、原因是什么、是否过站点字符/字节限制。'
  }
];

const SKILL_BY_KEY = {};
SKILLS.forEach(function (k) { SKILL_BY_KEY[k.key] = k; });

/* ---------------- 提示词变量填充 ---------------- */
function factValue(fact, keys) {
  if (!fact || typeof fact !== 'object') return '';
  for (let i = 0; i < keys.length; i++) {
    const v = fact[keys[i]];
    if (v === null || v === undefined || v === '') continue;
    if (Array.isArray(v)) {
      const flat = v.map(function (x) {
        if (x && typeof x === 'object') return Object.values(x).filter(Boolean).join(' ');
        return String(x);
      }).filter(Boolean);
      if (flat.length) return flat.join('、');
    } else if (typeof v === 'object') {
      const flat = Object.values(v).filter(function (x) { return x !== null && x !== undefined && x !== ''; });
      if (flat.length) return flat.join('、');
    } else return String(v);
  }
  return '';
}

/* 每个变量对应 fact / points / 站点 / 关键词词表里的字段 */
const VAR_MAP = {
  /* 站点与品牌 */
  '站点': function (ctx) { return ctx.site ? (ctx.site.name || ctx.site.code) : ''; },
  '目标站点': function (ctx) { return ctx.value && ctx.value.targetSites ? ctx.value.targetSites.join('、') : (ctx.site ? (ctx.site.name || ctx.site.code) : ''); },
  '语言': function (ctx) { return ctx.site ? (ctx.site.langLabel || ctx.site.lang || '') : ''; },
  '品牌名': function (ctx) { return factValue(ctx.fact, ['brand', '品牌', '品牌名']); },
  '名称': function (ctx) { return factValue(ctx.fact, ['name', 'productName', 'title', '名称', '产品名']); },
  '产品': function (ctx) { return factValue(ctx.fact, ['name', 'productName', 'title', '名称', '产品名']); },
  '描述': function (ctx) { return factValue(ctx.fact, ['description', 'summary', '描述', '产品描述']); },
  /* 产品属性 */
  '材质': function (ctx) { return factValue(ctx.fact, ['material', '材质']); },
  '尺寸': function (ctx) { return factValue(ctx.fact, ['size', 'dimension', 'dimensions', '尺寸']); },
  '容量': function (ctx) { return factValue(ctx.fact, ['capacity', '容量']); },
  '颜色': function (ctx) { return factValue(ctx.fact, ['color', 'colour', '颜色']); },
  '规格': function (ctx) { return factValue(ctx.fact, ['spec', 'specs', '规格']); },
  '场景': function (ctx) { return factValue(ctx.fact, ['scene', 'scenario', 'usage', 'scenes', '场景', '使用场景']); },
  '场景1/2': function (ctx) { return factValue(ctx.fact, ['scene', 'scenario', 'usage', 'scenes', '场景', '使用场景']); },
  '人群': function (ctx) { return factValue(ctx.fact, ['audience', 'targetAudience', 'targets', '人群', '目标人群']); },
  '产品线': function (ctx) { return factValue(ctx.fact, ['line', 'productLine', '产品线']); },
  '资质': function (ctx) { return factValue(ctx.fact, ['certifications', 'certification', '资质', '认证']); },
  '资质认证': function (ctx) { return factValue(ctx.fact, ['certifications', 'certification', '资质', '认证']); },
  '素材': function (ctx) { return factValue(ctx.fact, ['story', 'brandStory', '素材', '品牌故事']); },
  '品牌故事素材': function (ctx) { return factValue(ctx.fact, ['story', 'brandStory', '素材', '品牌故事']); },
  '参数表': function (ctx) { return ctx.params || ''; },
  '参数': function (ctx) { return ctx.params || ''; },
  '维度': function (ctx) { return ctx.dims || ''; },
  /* 文案与卖点 */
  '标题': function (ctx) { return ctx.title || ''; },
  '五点': function (ctx) { return ctx.bulletsText || ''; },
  '描述文案': function (ctx) { return ctx.description || ''; },
  '词1/词2/词3': function (ctx) { return ctx.keywords.slice(0, 3).join('/'); },
  '词表': function (ctx) { return ctx.keywords.join('、'); },
  '卖点1/2/3': function (ctx) { return ctx.points.slice(0, 3).join('；'); },
  '清单': function (ctx) { return ctx.points.slice(0, 5).join('；'); },
  '来自评论挖掘的 TOP5 痛点': function (ctx) { return (ctx.pains || []).join('；'); }
};

/* 用项目已确认的事实 / 卖点把模板里的 {变量} 填上；填不上的保留原样并记录，页面会标黄。
 * 有些模板写法是「组合变量」：{材质/尺寸/容量/颜色}、{件数/套装}、{卖点1/2/3}。
 * 这类要拆开逐个找，有几项就填几项，没填上的部分仍保留在括号里，并记进 missing。 */
/* 拆开的组合变量片段：{材质/尺寸/容量/颜色} 里的每个子项在 fact 里有对应的英文键。
 * 没有直接叫「材质」的键时，按别名表找一遍（material / size / color / package 等）。 */
const SUB_KEYS = {
  '材质': ['material', 'materials', '材质'],
  '尺寸': ['size', 'dimension', 'dimensions', '尺寸'],
  '容量': ['capacity', '容量'],
  '颜色': ['color', 'colour', '颜色'],
  '件数': ['quantity', 'count', 'pieces', 'package', '清单', '件数'],
  '套装': ['package', 'set', 'kit', '套装', '清单']
};
function resolveVar(name, ctx, skillKey) {
  /* Skill 专属覆盖：同一个 {描述} 在不同 Skill 里指的是不同东西 */
  const OVERRIDE = {
    'sub-image': {
      '描述': function (c) { return factValue(c.fact, ['competitorImages', 'competitorStructure', '竞品附图结构']) || '待填竞品附图结构'; }
    },
    'brand-story': {
      '描述': function (c) { return factValue(c.fact, ['brandStyle', 'brandPosition', '品牌调性']) || '待填品牌调性'; }
    }
  };
  const ov = OVERRIDE[skillKey] && OVERRIDE[skillKey][name];
  if (ov) return ov(ctx) || '';
  const fn = VAR_MAP[name];
  if (fn) return fn(ctx) || '';
  const parts = name.split('/').filter(Boolean);
  if (parts.length < 2) return '';
  let hit = false;
  const vals = parts.map(function (p) {
    const f2 = VAR_MAP[p];
    let v = f2 ? f2(ctx) : '';
    if (!v && SUB_KEYS[p]) v = factValue(ctx.fact, SUB_KEYS[p]);
    if (v) { hit = true; return v; }
    return '{' + p + '}';
  });
  return hit ? vals.join('/') : '';
}
function renderPrompt(skillKey, ctx) {
  const skill = SKILL_BY_KEY[skillKey];
  if (!skill) return { ok: false, error: '未知 Skill：' + skillKey };
  ctx = ctx || {};
  const filled = [];
  const missing = [];
  const text = skill.prompt.replace(/\{([^{}]+)\}/g, function (m, name) {
    const v = resolveVar(name, ctx, skillKey);
    if (v) {
      /* 组合变量里还有子项没填上：记进 missing，但已填的部分照样替换 */
      const left = (v.match(/\{([^{}]+)\}/g) || []).map(function (x) { return x.slice(1, -1); });
      if (left.length) { missing.push.apply(missing, left); filled.push(m + ' → 部分'); }
      else filled.push(name);
      return v;
    }
    missing.push(name);
    return m;
  });
  return { ok: true, skill: skill.key, name: skill.name, text: text, filled: filled, missing: missing };
}

/* ---------------- 确定性校验：能算的都算 ---------------- */
const ALL_CAP_RE = /\b[A-Z]{4,}\b/g;
const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;
const PROMO_WORDS = ['free shipping', 'best seller', 'bestseller', 'hot sale', 'sale', 'discount', 'free', 'new arrival', 'limited offer', 'sale off', '送料無料', 'セール', '割引', 'sold out'];

function lower(s) { return String(s || '').toLowerCase(); }
function countOccur(text, term) {
  const t = lower(term).trim();
  if (!t) return 0;
  const hay = lower(text);
  let n = 0, i = 0;
  while (true) {
    const p = hay.indexOf(t, i);
    if (p < 0) break;
    n++; i = p + t.length;
  }
  return n;
}

/* 标题检查：字符数 / 是否超限 / 首字母 / 大写堆砌 / 促销词 / 埋词位置 */
function checkTitle(title, opts) {
  const o = opts || {};
  const text = String(title || '');
  const limit = o.limit || (o.site === 'JP' ? 50 : 200);
  const chars = text.length;
  const over = chars > limit;
  const firstChar = (text.trim()[0] || '');
  const brand = lower(o.brand || '');
  /* 品牌名按规范就该写成既定大小写（如 ANKER、FIFINE），不算「全大写堆砌」 */
  const allCapsRaw = (text.match(ALL_CAP_RE) || []).filter(function (w) {
    return !/^[0-9]+$/.test(w) && !(brand && lower(w) === brand && w === w.toUpperCase());
  });
  const allCaps = allCapsRaw;
  const promo = PROMO_WORDS.filter(function (w) { return lower(text).indexOf(w) >= 0; });
  const emoji = (text.match(EMOJI_RE) || []);
  const keywords = (o.keywords || []).filter(Boolean);
  const hits = keywords.map(function (k) {
    const p = lower(text).indexOf(lower(k));
    return { term: k, found: p >= 0, pos: p, inFirst80: p >= 0 && p < 80 };
  });
  const hitCount = hits.filter(function (h) { return h.found; }).length;
  const issues = [];
  if (over) issues.push('超出站点字符上限 ' + limit + '（当前 ' + chars + '）');
  if (!text.trim()) issues.push('标题为空');
  if (firstChar && firstChar === firstChar.toLowerCase() && /[a-z]/.test(firstChar)) issues.push('首字母未大写');
  if (allCaps.length) issues.push('出现全大写单词：' + allCaps.slice(0, 3).join('、'));
  if (promo.length) issues.push('含促销词：' + promo.join('、'));
  if (emoji.length) issues.push('含 emoji');
  /* 重复词根：同一非停用词出现 ≥3 次算堆砌 */
  const stop = { 'the': 1, 'and': 1, 'for': 1, 'with': 1, 'of': 1, 'a': 1, 'an': 1, 'to': 1, 'in': 1, 'on': 1, '&': 1, '-': 1 };
  const words = lower(text).match(/[a-z]{2,}/g) || [];
  const freq = {};
  words.forEach(function (w) { if (!stop[w]) freq[w] = (freq[w] || 0) + 1; });
  const repeated = Object.keys(freq).filter(function (w) { return freq[w] >= 3; });
  /* 中文/日文重复词根：长度 ≥2 的词组出现 ≥3 次 */
  const cjk = (text.match(/[\u4e00-\u9fff\u30a0-\u30ff]{2,}/g) || []);
  const cfreq = {};
  cjk.forEach(function (w) { cfreq[w] = (cfreq[w] || 0) + 1; });
  const cjkRepeated = Object.keys(cfreq).filter(function (w) { return cfreq[w] >= 3; });
  return {
    text: text, chars: chars, limit: limit, over: over,
    firstUpper: !firstChar || firstChar !== firstChar.toLowerCase(),
    allCaps: allCaps, promoWords: promo, emoji: emoji,
    keywords: hits, hitCount: hitCount,
    repeatedWords: repeated.concat(cjkRepeated),
    issues: issues,
    pass: !issues.length
  };
}

/* 五点检查：每点长度 / 钩子词 / 埋词 / 堆砌 / 关键词密度表 */
function checkBullets(bullets, keywords) {
  const list = (Array.isArray(bullets) ? bullets : String(bullets || '').split(/\n+/)).filter(function (b) { return String(b || '').trim(); });
  const kws = (keywords || []).filter(Boolean);
  const per = list.map(function (b, i) {
    const t = String(b);
    const hook = (/^【([^】]+)】/.exec(t) || /^\[([^\]]+)\]/.exec(t) || [])[1] || '';
    return {
      index: i + 1, text: t, chars: t.length, over: t.length > 200,
      hasHook: !!hook, hook: hook,
      keywords: kws.filter(function (k) { return lower(t).indexOf(lower(k)) >= 0; })
    };
  });
  const allText = list.join('\n');
  const density = kws.map(function (k) {
    const c = countOccur(allText, k);
    const points = per.filter(function (p) { return lower(p.text).indexOf(lower(k)) >= 0; }).map(function (p) { return p.index; });
    return { term: k, count: c, points: points, ok: c >= 1 && c <= 3, over: c > 3 };
  });
  const covered = density.filter(function (d) { return d.count > 0; });
  const over = density.filter(function (d) { return d.over; });
  const overLen = per.filter(function (p) { return p.over; });
  const issues = [];
  if (list.length && list.length < 5) issues.push('五点只写了 ' + list.length + ' 条（需要 5 条）');
  if (overLen.length) issues.push('第 ' + overLen.map(function (p) { return p.index; }).join('、') + ' 条超过 200 字符');
  if (over.length) issues.push('关键词堆砌：' + over.map(function (d) { return d.term + '×' + d.count; }).join('、'));
  return {
    count: list.length, points: per, density: density,
    coveredCount: covered.length, targetCount: kws.length,
    overLength: overLen, overUsed: over, issues: issues,
    pass: list.length === 5 && !overLen.length && !over.length && !(kws.length && covered.length === 0)
  };
}

/* 字节数：ST 按 UTF-8 字节算（日文字符占 3 字节，这个经常被忽略） */
function byteLength(s) { return Buffer.byteLength(String(s || ''), 'utf8'); }

/* Search Terms 检查：字节数 ≤249 / 逗号 / 重复标题五点 */
function checkSearchTerms(st, ctx) {
  ctx = ctx || {};
  const text = String(st || '');
  const bytes = byteLength(text);
  const issues = [];
  if (bytes > 249) issues.push('ST 超长：' + bytes + ' 字节 > 249');
  if (text.indexOf(',') >= 0 || text.indexOf('，') >= 0) issues.push('ST 用了逗号（应用空格分隔）');
  if (/\d/.test(text) && /\s/.test(text)) { /* 数字允许，不拦 */ }
  const tokens = lower(text).split(/\s+/).filter(Boolean);
  const dupInSt = tokens.filter(function (t, i) { return tokens.indexOf(t) !== i; });
  if (dupInSt.length) issues.push('ST 内重复词：' + Array.from(new Set(dupInSt)).slice(0, 5).join('、'));
  /* 关键词：词表来源 === 这份 ST 本身时，用单复数归一避免把同词根算成重复 */
  const mainText = lower((ctx.title || '') + ' ' + (ctx.bulletsText || ''));
  const dupMain = tokens.filter(function (t) { return t.length >= 4 && mainText.indexOf(t) >= 0; });
  /* 单复数近似重复：tokens 里同时出现 power 与 powers 这类只差词尾的形式，算浪费字节；
     词尾相同的完全重复交给 dupInSt，不在这里重复报 */
  const stem = function (w) { return w.replace(/(es|s)$/, ''); };
  const byStem = {};
  tokens.forEach(function (t) { (byStem[stem(t)] = byStem[stem(t)] || []).push(t); });
  const nearDup = Object.keys(byStem).filter(function (k) {
    const list = Array.from(new Set(byStem[k]));
    return list.length > 1;
  }).map(function (k) { return Array.from(new Set(byStem[k])).join(' / '); });
  if (nearDup.length) issues.push('单复数重复：' + nearDup.slice(0, 3).join('；'));
  return { text: text, bytes: bytes, limit: 249, over: bytes > 249,
    tokens: tokens.length, dupInSt: Array.from(new Set(dupInSt)), dupMain: Array.from(new Set(dupMain)),
    nearDup: nearDup,
    issues: issues, pass: !issues.length };
}

/* 字段埋词地图：给每个字段分配哪些词 + 覆盖率 */
const LAYOUT_FIELDS = [
  { key: 'title', label: '标题' }, { key: 'b1', label: '五点 1' }, { key: 'b2', label: '五点 2' },
  { key: 'b3', label: '五点 3' }, { key: 'b4', label: '五点 4' }, { key: 'b5', label: '五点 5' },
  { key: 'description', label: '产品描述' }, { key: 'aplusCopy', label: 'A+ 文案' },
  { key: 'alt', label: '图片文件名 / alt' }, { key: 'searchTerms', label: 'Search Terms' }
];
function keywordLayout(ctx) {
  ctx = ctx || {};
  const kws = (ctx.keywords || []).filter(Boolean);
  const fields = {
    title: ctx.title || '', description: ctx.description || '',
    aplusCopy: ctx.aplusCopy || '', searchTerms: ctx.searchTerms || '', alt: ctx.alt || ''
  };
  const bullets = (ctx.bullets || []).slice(0, 5);
  bullets.forEach(function (b, i) { fields['b' + (i + 1)] = b || ''; });
  const map = {};
  const covered = {};
  LAYOUT_FIELDS.forEach(function (f) {
    const text = lower(fields[f.key] || '');
    const hits = kws.filter(function (k) { return text.indexOf(lower(k)) >= 0; });
    map[f.key] = { label: f.label, text: fields[f.key] || '', keywords: hits };
    hits.forEach(function (k) { covered[k] = (covered[k] || []).concat(f.label); });
  });
  const uncovered = kws.filter(function (k) { return !covered[k]; });
  const rate = kws.length ? Math.round((kws.length - uncovered.length) / kws.length * 1000) / 10 : 0;
  return {
    fields: LAYOUT_FIELDS.map(function (f) { return map[f.key]; }),
    covered: Object.keys(covered).map(function (k) { return { term: k, where: covered[k] }; }),
    uncovered: uncovered, coverageRate: rate,
    targetCount: kws.length, coveredCount: kws.length - uncovered.length,
    /* 决策闸门③：埋词覆盖率 ≥ 90% → 过 */
    gatePass: kws.length ? rate >= 90 : false,
    gateText: kws.length ? ('埋词覆盖率 ' + rate + '%（闸门要求 ≥90%）') : '未提供关键词词表，无法计算覆盖率'
  };
}

/* A+ 页面检查：模块数 / 单图文字行数 / 禁用词 / 对比维度 */
const A_PLUS_SENSITIVE = ['cure', 'guarantee', 'fda approved', '100%', 'best seller', 'no.1', 'number one', 'the best', 'cures', 'treat', 'prevent'];
function checkAplus(ctx) {
  ctx = ctx || {};
  const mods = (ctx.modules || []);
  const issues = [];
  if (mods.length && (mods.length < 5 || mods.length > 7)) issues.push('模块数 ' + mods.length + '，建议 5-7 个');
  mods.forEach(function (m, i) {
    const body = String(m.body || m.text || m.copy || '');
    const lines = body.split(/\n+/).filter(function (x) { return x.trim(); });
    if (lines.length > 3) issues.push('模块 ' + (m.title || ('#' + (i + 1))) + ' 文案超过 3 行，移动端读不完');
  });
  const allText = mods.map(function (m) { return [m.title, m.body, m.text, m.copy].filter(Boolean).join(' '); }).join(' ') + ' ' + String(ctx.extra || '');
  const sensitive = A_PLUS_SENSITIVE.filter(function (w) { return lower(allText).indexOf(w) >= 0; });
  if (sensitive.length) issues.push('出现敏感/绝对化表述：' + sensitive.join('、'));
  return { moduleCount: mods.length, sensitive: sensitive, issues: issues,
    sizes: ['970×600', '970×300', '300×300'], pass: !issues.length };
}

/* 主图合规核验清单（逐条打勾，可操作性最强） */
const MAIN_IMAGE_CHECKS = [
  { key: 'whiteBg', label: '纯白背景 RGB(255,255,255)' },
  { key: 'cover85', label: '产品占画面 ≥85%' },
  { key: 'size1600', label: '最长边 ≥1600px（建议 ≥2000px）' },
  { key: 'noText', label: '无文字 / 水印 / 边框' },
  { key: 'noProp', label: '无非售物品 / 无配件误导' },
  { key: 'noModel', label: '无模特（除非类目允许）' },
  { key: 'truthful', label: '如实呈现，不修图造假' }
];
function checkMainImage(item) {
  const it = item || {};
  const src = it.checks || it.compliance || {};
  const rows = MAIN_IMAGE_CHECKS.map(function (c) {
    const v = src[c.key];
    return { key: c.key, label: c.label, state: v === true ? 'pass' : v === false ? 'fail' : 'pending' };
  });
  const failed = rows.filter(function (r) { return r.state === 'fail'; });
  const pending = rows.filter(function (r) { return r.state === 'pending'; });
  return { rows: rows, failed: failed.length, pending: pending.length,
    pass: !failed.length && !pending.length,
    gateText: failed.length ? ('主图核验 ' + failed.length + ' 项未通过') : (pending.length ? ('主图还有 ' + pending.length + ' 项待核验') : '主图核验通过') };
}

module.exports = {
  SKILLS, SKILL_BY_KEY, VAR_MAP, LAYOUT_FIELDS, MAIN_IMAGE_CHECKS,
  renderPrompt, checkTitle, checkBullets, checkSearchTerms, keywordLayout, checkAplus, checkMainImage,
  byteLength, countOccur, factValue
};
