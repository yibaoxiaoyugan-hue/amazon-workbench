/* Amazon Listing / 图片 / A+ 合规审核 Skill
 *
 * Skill: amazon-listing-a-plus-compliance（《Amazon Listing & A+ 合规审核》）
 * 设计原则（照 Skill 原文约束）：
 *  1) 不伪造官方政策条款号、链接与核验日期；规则未核验就标明「待核实」，不当作确定性拦截依据；
 *  2) 关键词命中 != 违规。促销/导流/主图文字这类明文禁止项判红；
 *     功效、认证、绝对化、竞品比较等一律判黄，要求补证据或人工确认；
 *  3) 区分主图与副图、区分 Listing 与 A+（高级 A+），不套用同一套规则；
 *  4) 不虚构产品参数。文案里的数字只在与已确认资料同单位冲突时才判红，缺资料时判黄；
 *  5) 自动检查通过 != Amazon 审核通过，报告里必须写明。
 *
 * 只读业务数据 + 写审核记录，不修改 Listing 内容。
 */
'use strict';
const store = require('./store');
const U = require('./util');

function arr(x) { return Array.isArray(x) ? x : []; }
function s(x) { return x === undefined || x === null ? '' : String(x); }
function now() { return U.now(); }
function lc(x) { return s(x).toLowerCase(); }

const SKILL = {
  id: 'amazon-listing-a-plus-compliance',
  name: 'Amazon Listing & A+ 合规审核',
  version: '1.0',
  desc: '审核 Listing 文案、7 张商品图片、普通/高级 A+ 与品牌故事的合规性；按站点与内容位置区分风险等级，输出可定位、可修正、可复核的结果。',
  scope: ['LISTING', 'MAIN', 'SECONDARY', 'BASIC_A_PLUS', 'PREMIUM_A_PLUS', 'BRAND_STORY']
};

/* ---------------- 词表（只做线索，不单独定罪） ---------------- */
const PROMO = [
  ['free shipping', '免费配送'], ['free delivery', '免费配送'], ['sale', '促销'], ['on sale', '促销'],
  ['% off', '折扣'], ['discount', '折扣'], ['coupon', '优惠券'], ['limited time', '限时'],
  ['buy now', '购买引导'], ['shop now', '购买引导'], ['order now', '购买引导'],
  ['best seller', '#1 类排名宣称'], ['best-seller', '#1 类排名宣称'], ['no.1', '#1 宣称'], ['#1', '#1 宣称'],
  ['top rated', '排名宣称'], ['hot sale', '促销'], ['deal', '促销'], ['clearance', '清仓'],
  ['包邮', '促销'], ['秒杀', '促销'], ['爆款', '促销'], ['促销', '促销'], ['折扣', '折扣'],
  ['限时', '限时'], ['买一送一', '促销'], ['立即购买', '购买引导'], ['下单', '购买引导']
];
const PRICE = [
  [/\$\s?\d/, '出现具体价格'], [/¥\s?\d/, '出现具体价格'], [/\d+(?:\.\d+)?\s?(?:usd|jpy|cny|eur|gbp)\b/i, '出现具体价格'],
  [/\d+(?:\.\d+)?\s?元/, '出现具体价格']
];
const CONTACT = [
  [/\b[\w.+-]+@[\w-]+\.[\w.]{2,}\b/, '邮箱'], [/\b(?:https?:\/\/|www\.)\S+/i, '外部链接'],
  [/\b(?:\+?\d[\d\s\-()]{8,}\d)\b/, '疑似电话'], [/二维码|qr\s?code/i, '二维码'],
  [/客服微信|微信|whatsapp|telegram/i, '站外联系引导']
];
const REVIEW_GUIDE = [
  [/leave\s+(?:us\s+)?(?:a\s+)?(?:5[- ]?star|five[- ]?star|positive)\s+review/i, '引导好评'],
  [/5\s?star\s+review|five\s?star\s+review/i, '引导好评'], [/好评|五星|刷单|返现/, '评价操纵风险'],
  [/review\s+us\s+and\s+get/i, '以利益换取评价']
];
const ABSOLUTE = [
  [/100%\s?(?:safe|guaranteed|satisfaction|risk[- ]?free)/i, '绝对化承诺'],
  [/\b(?:best|greatest|perfect|ultimate|unbeatable)\b/i, '绝对化用词'],
  [/\b(?:lifetime|forever)\s+warranty\b/i, '终身质保承诺'],
  [/\bmoney[- ]?back\s+guarantee\b/i, '退款承诺'],
  [/\bno\.?\s?1\b/i, '排名宣称'],
  [/世界第一|全球第一|最好|第一品牌|绝对安全|零风险/, '绝对化用词']
];
const CLAIMS = [
  [/\bwaterproof\b|\bIPX?[0-9]\b|防水/i, '防水等级声明'],
  [/\bmilitary[- ]?grade\b|军工级/i, '军工级声明'],
  [/\bmedical[- ]?grade\b|医疗级/i, '医疗级声明'],
  [/\bclinically\s+proven\b|临床证明/i, '临床证明声明'],
  [/\bfda\s+(?:approved|certified)\b/i, 'FDA 认证声明'],
  [/\b(?:ce|ukca|fcc|ul|pse|rohs|weee)\b(?:\s+(?:certified|approved|listed|compliant))?/i, '认证声明'],
  [/\beco[- ]?friendly\b|环保|100%\s*可回收|recyclable/i, '环保声明'],
  [/\bnon[- ]?toxic\b|无毒/i, '无毒声明'],
  [/\bshatter[- ]?proof\b|防摔|抗摔/i, '抗摔声明'],
  [/\b(?:fast(?:est)?\s+charg|super\s+fast|极速)\b/i, '速度声明']
];
const COMPETITOR_BRANDS = ['anker', 'belkin', 'ugreen', 'baseus', 'ravpower', 'romoss', 'apple', 'samsung', 'sony',
  'bose', 'jbl', 'logitech', 'xiaomi', 'huawei', 'dji', 'gopro', 'philips', 'panasonic', 'toshiba', 'hp', 'dell',
  'lenovo', 'asus', 'acer', 'nintendo', 'playstation', 'xbox', 'fifine', 'shure', 'rode', 'hyperx', 'razer',
  /* 中文品牌名：中文没有词边界，单独按包含匹配 */ '小米', '华为', '倍思', '绿联', '罗马仕', '安克', '索尼', '三星', '飞利浦'];

/* ---------------- 规则目录（供页面展示「查了什么 / 核验状态」） ---------------- */
const RULES = [
  { id: 'R-T-01', category: '标题', marketplace: 'ALL', desc: '标题禁止价格、折扣、促销、免费配送与购买引导', severity: 'red',
    trigger: '促销/价格词表命中', evidence: [], action: '删除促销与价格表述，只保留商品事实', status: '待核实' },
  { id: 'R-T-02', category: '标题', marketplace: 'ALL', desc: '标题禁止联系方式、外部链接与特殊符号（! $ ? _ { } ^ ¬ ¦）', severity: 'red',
    trigger: '联系方式/特殊字符', evidence: [], action: '移除联系方式与特殊字符', status: '待核实' },
  { id: 'R-T-03', category: '标题', marketplace: 'ALL', desc: '标题长度与字符要求按站点、类目当前规则核验（不写死单一限制）', severity: 'yellow',
    trigger: '超过通用参考上限 200 字符', evidence: [], action: '按目标站点 Seller Central 当前限制核对', status: '待核实' },
  { id: 'R-B-01', category: '五点', marketplace: 'ALL', desc: '五点禁止促销、价格、赠品、购买引导', severity: 'red',
    trigger: '促销/价格词表命中', evidence: [], action: '删除促销表述', status: '待核实' },
  { id: 'R-B-02', category: '五点', marketplace: 'ALL', desc: '五点禁止电话、邮箱、外部网站与站外联系引导', severity: 'red',
    trigger: '联系方式命中', evidence: [], action: '移除联系方式与站外引导', status: '待核实' },
  { id: 'R-B-03', category: '五点', marketplace: 'ALL', desc: '五点禁止引导好评、操纵评论', severity: 'red',
    trigger: '评价引导命中', evidence: [], action: '删除评价引导', status: '待核实' },
  { id: 'R-B-04', category: '五点', marketplace: 'ALL', desc: '绝对化、保证性、无法证明的性能声明需人工确认', severity: 'yellow',
    trigger: '绝对化词表命中', evidence: ['性能测试报告或产品资料'], action: '补充证明或改为可核实表述', status: '待核实' },
  { id: 'R-D-01', category: '描述', marketplace: 'ALL', desc: '描述禁止外部链接、二维码、联系方式与促销', severity: 'red',
    trigger: '导流/联系方式命中', evidence: [], action: '移除导流内容', status: '待核实' },
  { id: 'R-D-02', category: '描述', marketplace: 'ALL', desc: '描述禁止不允许的 HTML / 脚本代码', severity: 'red',
    trigger: '出现 script/iframe/on* 事件等标签', evidence: [], action: '仅保留平台允许的简单标签', status: '待核实' },
  { id: 'R-S-01', category: '搜索词', marketplace: 'ALL', desc: '搜索词不得堆砌、重复或包含竞品品牌与促销词', severity: 'yellow',
    trigger: '重复词/竞品品牌/促销词', evidence: [], action: '清理重复与无关词', status: '待核实' },
  { id: 'R-S-02', category: '搜索词', marketplace: 'ALL', desc: '搜索词长度按站点后台当前规则核验（通用参考 250 字节）', severity: 'yellow',
    trigger: '超过 250 字节', evidence: [], action: '按站点规则裁剪', status: '待核实' },
  { id: 'R-I-01', category: '主图', marketplace: 'ALL', desc: '主图必须纯白背景、无文字、无 Logo/水印/边框、无道具', severity: 'red',
    trigger: '主图含文字/宣传元素，或提示词要求加字', evidence: [], action: '改为纯白底产品图', status: '待核实' },
  { id: 'R-I-02', category: '主图', marketplace: 'ALL', desc: '主图需标注纯白背景与主体占比（通用基线，类目以官方规则为准）', severity: 'yellow',
    trigger: '提示词未声明白底或主体占比', evidence: [], action: '补充白底与构图约束', status: '待核实' },
  { id: 'R-I-03', category: '副图', marketplace: 'ALL', desc: '副图不得出现价格、促销、虚假徽章、未授权认证标识', severity: 'red',
    trigger: '副图文案含价格/促销/评价引导', evidence: [], action: '删除违规元素', status: '待核实' },
  { id: 'R-I-04', category: '副图', marketplace: 'ALL', desc: '副图不得错误展示尺寸、容量、接口、配件数量', severity: 'yellow',
    trigger: '文案数值与产品事实不一致', evidence: ['产品规格表', '实拍图'], action: '按事实修正或补拍', status: '待核实' },
  { id: 'R-I-05', category: '图片', marketplace: 'ALL', desc: 'Listing 图片数量与素材完整性（7 张：1 主图 + 6 副图）', severity: 'yellow',
    trigger: '不足 7 张或尚未生成', evidence: [], action: '补齐或上传真实产品图', status: '待核实' },
  { id: 'R-A-01', category: 'A+', marketplace: 'ALL', desc: 'A+ 禁止价格、折扣、优惠券、限时促销与购买引导', severity: 'red',
    trigger: '促销/价格词表命中', evidence: [], action: '删除促销内容', status: '待核实' },
  { id: 'R-A-02', category: 'A+', marketplace: 'ALL', desc: 'A+ 禁止联系方式、外部链接、二维码与站外导流', severity: 'red',
    trigger: '联系方式命中', evidence: [], action: '移除导流内容', status: '待核实' },
  { id: 'R-A-03', category: 'A+', marketplace: 'ALL', desc: '质保、退款、100% 满意等承诺需按当前 A+ 政策逐项确认', severity: 'yellow',
    trigger: '质保/退款词表命中', evidence: ['售后政策说明'], action: '确认适用后保留，否则删除', status: '待核实' },
  { id: 'R-A-04', category: 'A+', marketplace: 'ALL', desc: '竞品对比不得出现竞品品牌/Logo 或贬低性表述；优先同品牌型号对比', severity: 'yellow',
    trigger: '对比模块出现第三方品牌', evidence: ['对比数据来源'], action: '改为同品牌型号对比', status: '待核实' },
  { id: 'R-A-05', category: 'A+', marketplace: 'ALL', desc: '高级 A+ 模块数最多 7 个；图片轮播至少 3 张', severity: 'yellow',
    trigger: '模块超限或轮播不足', evidence: [], action: '按模块限制调整', status: '待核实' },
  { id: 'R-F-01', category: '事实一致性', marketplace: 'ALL', desc: '文案参数必须与已确认产品事实一致，不得虚构规格', severity: 'red',
    trigger: '同单位数值与产品资料冲突', evidence: ['产品说明书/规格表'], action: '按已确认事实修正', status: '待核实' },
  { id: 'R-F-02', category: '事实一致性', marketplace: 'ALL', desc: 'Listing 与 A+ 的同单位参数不得互相冲突', severity: 'yellow',
    trigger: '两处数值不一致', evidence: [], action: '统一为同一事实来源', status: '待核实' },
  { id: 'R-C-01', category: '认证', marketplace: 'ALL', desc: '认证/检测类声明需有有效证明，且适用于目标站点', severity: 'yellow',
    trigger: 'CE/FCC/PSE/UL/FDA/IP 等声明缺少证明', evidence: ['认证证书', '测试报告'], action: '补证或删除声明', status: '待核实' },
  { id: 'R-M-01', category: '站点', marketplace: 'JP/UK/US/EU', desc: '站点语言与认证适用性需分别核验，不把美国站规则套到其他站点', severity: 'yellow',
    trigger: '站点语言不符或认证与站点不匹配', evidence: [], action: '按目标站点本地化', status: '待核实' },
  { id: 'R-P-01', category: '知识产权', marketplace: 'ALL', desc: '不得出现未授权第三方品牌名/Logo；专利与外观侵权需人工或法律判断', severity: 'yellow',
    trigger: '出现第三方品牌名', evidence: ['品牌授权文件'], action: '人工确认授权', status: '待核实' }
];

/* ---------------- 文本检查工具 ---------------- */
function eachSentence(text) {
  return s(text).split(/[\n\r]+|(?<=[。！？.!?])\s+/).map(function (x) { return x.trim(); }).filter(Boolean);
}

function scanPatterns(text, list, location, add, ruleId, level, evidence) {
  const t = s(text);
  if (!t) return;
  /* 纯英文单词类词条必须按词边界匹配：「deal」不能命中「ideal」，
     「sale」不能命中「wholesale」。含空格/中文字符的词条按原样子串匹配。 */
  list.forEach(function (item) {
    let re;
    if (item[0] instanceof RegExp) {
      re = new RegExp(item[0].source, item[0].flags.indexOf('i') >= 0 ? item[0].flags : item[0].flags + 'i');
    } else if (/^[A-Za-z][A-Za-z\s'-]*$/.test(item[0])) {
      re = new RegExp('(^|[^A-Za-z])' + item[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^A-Za-z]|$)', 'i');
    } else {
      re = new RegExp(item[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    }
    const label = item[1];
    const m = t.match(re);
    if (!m) return;
    /* 词边界模式会把前后各一个字吃进来，这里还原成真正的命中词 */
    const hit = (re.source.indexOf('([^A-Za-z]|$)') >= 0)
      ? (m[0].replace(/^[^A-Za-z]/, '').replace(/[^A-Za-z]$/, '') || m[0].trim())
      : m[0];
    add({
      location: location,
      original_content: excerpt(t, hit),
      risk_level: level,
      rule_category: ruleId,
      reason: '命中「' + label + '」：' + hit,
      evidence_required: evidence || [],
      recommended_action: level === 'red' ? '删除该表述后再提交' : '补充证明材料或改为可核实表述'
    });
  });
}

function excerpt(text, hit) {
  const t = s(text);
  const i = t.toLowerCase().indexOf(lc(hit));
  if (i < 0) return t.slice(0, 80);
  const start = Math.max(0, i - 26);
  return (start > 0 ? '…' : '') + t.slice(start, i + hit.length + 34) + (i + hit.length + 34 < t.length ? '…' : '');
}

/* 数值 + 单位，用于事实比对。
   允许直径/约等前缀符号（Φ φ Ø ~ ≈ 约 直径 D），否则「Φ56.4mm」这种写法会漏掉直径数值。 */
const UNIT_RE = /[ΦφØø~≈]?\s*(\d+(?:\.\d+)?)\s*(mah|wh|w|v|ma|a|mm|cm|inch|in|ft|g|kg|lb|oz|ml|l|h|hr|hours?|db|hz|khz|ω|°c|%)/gi;/* 尺寸常写成「Φ56.4 x 229mm」——两个数、一个单位。
   只认带单位的数字会漏掉直径，所以对「数字 x 数字 单位」这种写法做一次展开。 */
const DIM_RE = /(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)\s*(mm|cm|inch|in)/gi;

function units(text) {
  const t = s(text);
  const out = [];
  let m;
  const re = new RegExp(UNIT_RE.source, 'gi');
  while ((m = re.exec(t)) !== null) {
    const unit = m[2].toLowerCase().replace(/s$/, '');
    out.push({ value: Number(m[1]), raw: String(m[1]) + m[2], unit: unit });
  }
  /* 展开「a x b mm」里的 a（b 上面已经按带单位抓到） */
  const dre = new RegExp(DIM_RE.source, 'gi');
  while ((m = dre.exec(t)) !== null) {
    const unit = m[3].toLowerCase();
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (!out.some(function (x) { return x.value === a && x.unit === unit; })) {
      out.push({ value: a, raw: m[1] + unit, unit: unit });
    }
    if (!out.some(function (x) { return x.value === b && x.unit === unit; })) {
      out.push({ value: b, raw: m[2] + unit, unit: unit });
    }
  }
  return out;
}
function factsBlob(fact) {
  return [s(fact && fact.specs), s(fact && fact.features), s(fact && fact.dimensions), s(fact && fact.weight),
    s(fact && fact.compatibility), s(fact && fact.packageList), s(fact && fact.attributes),
    JSON.stringify((fact && fact.attrs) || {})].join(' ');
}

/* ---------------- 主审核 ---------------- */
function audit(input) {
  const p = input || {};
  const fact = p.fact || {};
  const marketplace = s(p.marketplace || 'US').toUpperCase();
  const category = s(p.category);
  const productName = s(p.productName || fact.name);
  const findings = [];
  const passed = [];
  let seq = 0;
  const add = function (f) {
    seq++;
    findings.push({
      finding_id: 'F' + String(seq).padStart(3, '0'),
      location: s(f.location),
      original_content: s(f.original_content),
      risk_level: f.risk_level,
      rule_category: s(f.rule_category),
      reason: s(f.reason),
      policy_source: policySource(f.rule_category),
      evidence_required: arr(f.evidence_required),
      recommended_action: s(f.recommended_action || ''),
      suggested_rewrite: s(f.suggested_rewrite || '')
    });
  };
  const pass = function (cat, note) { passed.push({ rule_category: cat, note: note }); };

  const blob = factsBlob(fact);
  const ownBrand = lc(fact.brand || p.brand || '');
  const factUnion = units(blob);
  const unitMap = {};
  factUnion.forEach(function (u) { (unitMap[u.unit] = unitMap[u.unit] || []).push(u.value); });

  /* ---------- 1. Listing 文案 ---------- */
  const copies = arr(p.copies).length ? arr(p.copies) : (p.listing ? [{ site: marketplace, contents: p.listing }] : []);
  copies.forEach(function (c, ci) {
    const site = s(c.site || marketplace).toUpperCase();
    const ct = c.contents || c;
    const where = '文案 · ' + site;
    const title = s(ct.title);
    const bullets = arr(ct.bullets);
    const desc = s(ct.description);
    const terms = s(ct.searchTerms || ct.search_terms);

    if (title) {
      const before = findings.length;
      scanPatterns(title, PROMO, where + ' · 标题', add, 'R-T-01', 'red');
      scanPatterns(title, PRICE, where + ' · 标题', add, 'R-T-01', 'red');
      scanPatterns(title, CONTACT, where + ' · 标题', add, 'R-T-02', 'red');
      if (/[!$?_{}^¬¦]/.test(title)) {
        add({ location: where + ' · 标题', original_content: excerpt(title, title.match(/[!$?_{}^¬¦]/)[0]),
          risk_level: 'red', rule_category: 'R-T-02', reason: '标题含不允许的特殊字符（! $ ? _ { } ^ ¬ ¦）',
          recommended_action: '删除特殊字符，只用常规标点与空格' });
      }
      if (title.length > 200) {
        add({ location: where + ' · 标题', original_content: title.slice(0, 60) + '…', risk_level: 'yellow',
          rule_category: 'R-T-03', reason: '标题 ' + title.length + ' 字符，超过通用参考上限 200；站点/类目实际限制待核验',
          evidence_required: ['目标站点 Seller Central 标题限制'], recommended_action: '按站点当前限制核对后裁剪' });
      }
      if (/[A-Z]{5,}/.test(title.replace(/\b[A-Z0-9-]{2,6}\b/g, ''))) {
        add({ location: where + ' · 标题', original_content: excerpt(title, title.match(/[A-Z]{5,}/)[0]),
          risk_level: 'yellow', rule_category: 'R-T-03', reason: '标题含连续大写词，可能影响可读性',
          recommended_action: '改为正常大小写' });
      }
      /* 标题里的参数同样要和产品事实对上——写错功率/容量是最常见的上架事故 */
      checkNumbers(title, where + ' · 标题', unitMap, blob, add);
      if (findings.length === before) pass('标题', site + ' 标题未命中促销/导流/特殊字符规则');
    }

    if (bullets.length) {
      const before = findings.length;
      const btext = bullets.join('\n');
      scanPatterns(btext, PROMO, where + ' · 五点', add, 'R-B-01', 'red');
      scanPatterns(btext, PRICE, where + ' · 五点', add, 'R-B-01', 'red');
      scanPatterns(btext, CONTACT, where + ' · 五点', add, 'R-B-02', 'red');
      scanPatterns(btext, REVIEW_GUIDE, where + ' · 五点', add, 'R-B-03', 'red');
      scanPatterns(btext, ABSOLUTE, where + ' · 五点', add, 'R-B-04', 'yellow', ['性能测试报告或产品资料']);
      checkClaims(btext, where + ' · 五点', fact, add, 'R-C-01');
      bullets.forEach(function (b, bi) {
        if (s(b).length > 500) {
          add({ location: where + ' · 五点第 ' + (bi + 1) + ' 条', original_content: s(b).slice(0, 50) + '…',
            risk_level: 'yellow', rule_category: 'R-B-01', reason: '单条五点 ' + s(b).length + ' 字符，偏长（站点上限待核验）',
            recommended_action: '压缩到可读长度' });
        }
      });
      checkNumbers(btext, where + ' · 五点', unitMap, blob, add);
      if (findings.length === before) pass('五点', site + ' 五点未命中促销/导流/评价引导规则');
    }

    if (desc) {
      const before = findings.length;
      scanPatterns(desc, CONTACT, where + ' · 描述', add, 'R-D-01', 'red');
      scanPatterns(desc, PROMO, where + ' · 描述', add, 'R-D-01', 'red');
      const badTag = desc.match(/<\s*(script|iframe|object|embed|style)\b[^>]*>/i);
      if (badTag) {
        add({ location: where + ' · 描述', original_content: badTag[0], risk_level: 'red', rule_category: 'R-D-02',
          reason: '描述含不允许的 HTML 标签：' + badTag[0], recommended_action: '移除脚本/内嵌内容，仅保留平台允许的简单标签' });
      }
      if (/testimonial|“\s*[^”]{10,}\s*”\s*—|客户评价[:：]/i.test(desc)) {
        add({ location: where + ' · 描述', original_content: excerpt(desc, '评价'), risk_level: 'yellow',
          rule_category: 'R-D-01', reason: '描述疑似含用户评价/推荐语，需确认来源与真实性',
          evidence_required: ['真实用户授权与评价来源'], recommended_action: '删除或补充可核实来源' });
      }
      checkNumbers(desc, where + ' · 描述', unitMap, blob, add);
      if (findings.length === before) pass('描述', site + ' 描述未命中导流/违规代码规则');
    }

    if (terms) {
      const before = findings.length;
      const bytes = Buffer.byteLength(terms, 'utf8');
      if (bytes > 250) {
        add({ location: where + ' · 搜索词', original_content: terms.slice(0, 60) + '…', risk_level: 'yellow',
          rule_category: 'R-S-02', reason: '搜索词 ' + bytes + ' 字节，超过通用参考 250 字节（站点规则待核验）',
          recommended_action: '按后台当前限制裁剪' });
      }
      const words = lc(terms).split(/[\s,，、;；]+/).filter(Boolean);
      const dup = words.filter(function (w, i) { return w.length > 2 && words.indexOf(w) !== i; });
      if (dup.length) {
        add({ location: where + ' · 搜索词', original_content: dup.slice(0, 6).join(', '), risk_level: 'yellow',
          rule_category: 'R-S-01', reason: '搜索词重复 ' + dup.length + ' 处：' + dup.slice(0, 6).join('、'),
          recommended_action: '去重，保留相关性高的词' });
      }
      const comp = competitorHits(terms, ownBrand);
      if (comp.length) {
        add({ location: where + ' · 搜索词', original_content: comp.join('、'), risk_level: 'yellow',
          rule_category: 'R-P-01', reason: '搜索词出现第三方品牌：' + comp.join('、') + '，可能构成不当商标使用',
          evidence_required: ['品牌授权文件'], recommended_action: '确认授权或移除' });
      }
      if (/[，,]/.test(terms) && !/[，,]/.test(terms.replace(/[，,]/g, '', 1))) {
        add({ location: where + ' · 搜索词', original_content: terms.slice(0, 40), risk_level: 'yellow',
          rule_category: 'R-S-01', reason: '搜索词含逗号分隔，部分站点后台不识别标点', recommended_action: '改为空格分隔' });
      }
      if (findings.length === before) pass('搜索词', site + ' 搜索词长度与相关性未命中规则');
    }

    /* 站点语言核验：JP 至少应含日文假名；否则判黄 */
    const bodyAll = [title, bullets.join(' '), desc].join(' ');
    if (site === 'JP' && bodyAll.length > 40 && !/[\u3040-\u30ff]/.test(bodyAll)) {
      add({ location: where, original_content: bodyAll.slice(0, 60), risk_level: 'yellow', rule_category: 'R-M-01',
        reason: 'JP 站点文案未检测到日文假名，疑似非本地化内容', evidence_required: [],
        recommended_action: '按 JP 站点语言重新本地化' });
    }
    if (site === 'UK' && /\bCE\s+(?:certified|marked|approved)\b/i.test(bodyAll)) {
      add({ location: where, original_content: excerpt(bodyAll, 'CE'), risk_level: 'yellow', rule_category: 'R-M-01',
        reason: 'UK 站点使用 CE 表述，UKCA 适用性需确认', evidence_required: ['UKCA 或 CE 证书及适用说明'],
        recommended_action: '按 UK 当前规则核对认证表述' });
    }
    if (site === 'US' && /\b(?:CE|UKCA)\s+(?:certified|marked|approved)\b/i.test(bodyAll)) {
      add({ location: where, original_content: excerpt(bodyAll, 'CE'), risk_level: 'yellow', rule_category: 'R-M-01',
        reason: 'US 站点使用 CE/UKCA 表述，适用性与必要性需确认', evidence_required: [],
        recommended_action: '确认是否为美国站需要的认证表述' });
    }
    if (ci === 0 && !title) pass('文案完整性', '尚未生成标题，跳过标题审核');
  });
  if (!copies.length) pass('文案完整性', '尚无 Listing 文案，未做文案审核');

  /* ---------- 2. 商品图片 ---------- */
  const images = arr(p.images);
  if (images.length) {
    const main = images.find(function (x) { return x.key === 'main'; }) || images[0];
    const others = images.filter(function (x) { return x !== main; });
    const mwhere = '图片 · 第 1 张主图';
    if (main) {
      const mainText = s(main.caption) || (main.allowText === false ? '' : s(main.imageCaption));
      if (mainText.trim()) {
        add({ location: mwhere, original_content: mainText, risk_level: 'red', rule_category: 'R-I-01',
          reason: '主图存在图内文案：「' + mainText.slice(0, 40) + '」；亚马逊主图要求纯白底、无文字、无装饰',
          recommended_action: '主图去掉文字，文案移到副图' });
      }
      if (main.textMode && main.textMode !== 'visual') {
        add({ location: mwhere, original_content: '文案形式：' + main.textMode, risk_level: 'red', rule_category: 'R-I-01',
          reason: '主图被设置为「有文案」，违反主图规范', recommended_action: '主图改为纯视觉' });
      }
      const prompt = lc(main.prompt);
      /* 「要求加文字」才算违规。提示词里写 "no text / without logo / 无水印" 是**符合**主图规范的约束，
         必须排除否定语境，否则合规的提示词会被误判成红线。 */
      const BAN = /(text|logo|badge|watermark|coupon|price|\bword\b|文字|水印|角标)/g;
      const NEG = /(?:no|not|without|free\s+of|avoid|exclude|remove|禁止|无|不加|不要|避免)[\s\-_]*(?:\w+[\s\-_]*){0,2}$/i;
      let banned = false;
      let hitWord = '';
      if (prompt) {
        const m2 = prompt.match(BAN);
        if (m2) {
          /* 逐个命中位置判断它前面是否是否定词 */
          const re = new RegExp(BAN.source, 'gi');
          let mm;
          while ((mm = re.exec(prompt))) {
            const before = prompt.slice(Math.max(0, mm.index - 24), mm.index);
            if (NEG.test(before)) continue; /* no text / 无水印 → 合规约束 */
            banned = true; hitWord = mm[0]; break;
          }
        }
      }
      if (banned) {
        add({ location: mwhere, original_content: excerpt(main.prompt, hitWord),
          risk_level: 'red', rule_category: 'R-I-01', reason: '主图提示词要求添加文字/Logo/水印/角标',
          recommended_action: '提示词改为 pure white background, no text, no logo, no props' });
      }
      if (prompt && !/(white|纯白|#ffffff|255,\s?255,\s?255)/.test(prompt)) {
        add({ location: mwhere, original_content: excerpt(main.prompt, main.prompt.slice(0, 20)), risk_level: 'yellow',
          rule_category: 'R-I-02', reason: '主图提示词未声明纯白背景（通用基线，类目以官方规则为准）',
          recommended_action: '补充 pure white background 与主体占比约束' });
      }
      if (prompt && !/(85%|portrait|占比|centered|居中)/.test(prompt)) {
        add({ location: mwhere, original_content: excerpt(main.prompt, main.prompt.slice(0, 20)), risk_level: 'yellow',
          rule_category: 'R-I-02', reason: '主图提示词未约束主体占比/构图（通用基线约 85%）',
          recommended_action: '补充主体占比与构图说明' });
      }
      if (main.status === 'planned') {
        add({ location: mwhere, original_content: '状态：待生成', risk_level: 'yellow', rule_category: 'R-I-05',
          reason: '主图尚未生成，无法做视觉核验', evidence_required: ['真实产品白底图'], recommended_action: '生成或上传后才可核验' });
      }
    }
    others.forEach(function (img, i) {
      const where = '图片 · ' + s(img.label || img.key || ('副图 ' + (i + 2)));
      const txt = [s(img.caption), s(img.imageCaption), s(img.visual), s(img.prompt)].join(' ');
      const before = findings.length;
      scanPatterns(txt, PROMO, where, add, 'R-I-03', 'red');
      scanPatterns(txt, PRICE, where, add, 'R-I-03', 'red');
      scanPatterns(txt, REVIEW_GUIDE, where, add, 'R-I-03', 'red');
      scanPatterns(txt, CONTACT, where, add, 'R-I-03', 'red');
      if (/\b(?:watermark|logo)\b|水印|边框|五星/i.test(txt)) {
        add({ location: where, original_content: excerpt(txt, (txt.match(/watermark|logo|水印|边框|五星/i) || [''])[0]),
          risk_level: 'yellow', rule_category: 'R-I-03', reason: '副图提示词/文案含水印、Logo、边框或星级元素',
          evidence_required: ['素材授权'], recommended_action: '确认授权或移除' });
      }
      checkNumbers(txt, where, unitMap, blob, add);
      if (findings.length === before) pass('副图', where + ' 未命中促销/水印/事实冲突规则');
    });
    const generated = images.filter(function (x) { return x.status === 'generated' || x.status === 'uploaded'; }).length;
    if (images.length < 7) {
      add({ location: '图片 · 整体', original_content: '当前 ' + images.length + ' 张', risk_level: 'yellow',
        rule_category: 'R-I-05', reason: 'Listing 图片不足 7 张（标准为 1 主图 + 6 副图）',
        recommended_action: '补齐 7 张：主图/卖点/功能/兼容/场景/尺寸/包装清单' });
    }
    if (generated === 0) {
      add({ location: '图片 · 整体', original_content: '已生成 0 张', risk_level: 'yellow', rule_category: 'R-I-05',
        reason: '全部图片尚未生成或上传，视觉项无法核验', evidence_required: ['真实产品图'], recommended_action: '生成或上传后重新审核' });
    } else {
      pass('图片', '已有 ' + generated + ' 张可用图片，其余结构项已按规范核对');
    }
  } else {
    add({ location: '图片', original_content: '无图片策划', risk_level: 'yellow', rule_category: 'R-I-05',
      reason: '尚未建立图片策划，无法审核图片', recommended_action: '先完成图文策划与图片生成' });
  }

  /* ---------- 3. 高级 A+ ---------- */
  const aplus = p.aplus || {};
  const modules = arr(aplus.modules);
  if (modules.length) {
    if (modules.length > 7) {
      add({ location: 'A+ · 整体', original_content: modules.length + ' 个模块', risk_level: 'yellow', rule_category: 'R-A-05',
        reason: '高级 A+ 模块数超过上限 7 个', recommended_action: '合并或删除模块到 7 个以内' });
    }
    const carousel = modules.find(function (m) { return m.key === 'carousel'; });
    if (carousel && arr(carousel.shots).length < 3) {
      add({ location: 'A+ · 图片轮播', original_content: arr(carousel.shots).length + ' 张', risk_level: 'yellow',
        rule_category: 'R-A-05', reason: '图片轮播至少需要 3 张图片', recommended_action: '补充到 3 张以上' });
    }
    modules.forEach(function (m, i) {
      const where = 'A+ · ' + (m.label || m.key) + '（第 ' + (i + 1) + ' 模块）';
      const txt = [s(m.title), s(m.body), s(m.imageCaption), s(m.assets), arr(m.shots).map(function (x) { return s(x.caption); }).join(' ')].join(' ');
      if (!txt.trim()) return;
      const before = findings.length;
      scanPatterns(txt, PROMO, where, add, 'R-A-01', 'red');
      scanPatterns(txt, PRICE, where, add, 'R-A-01', 'red');
      scanPatterns(txt, CONTACT, where, add, 'R-A-02', 'red');
      scanPatterns(txt, ABSOLUTE, where, add, 'R-A-03', 'yellow', ['售后政策/测试报告']);
      if (/warranty|guarantee|refund|return|质保|保修|退款|退货/i.test(txt)) {
        add({ location: where, original_content: excerpt(txt, (txt.match(/warranty|guarantee|refund|return|质保|保修|退款|退货/i) || [''])[0]),
          risk_level: 'yellow', rule_category: 'R-A-03', reason: 'A+ 出现质保/退款/售后承诺，需按当前 A+ 政策确认是否允许',
          evidence_required: ['售后政策说明'], recommended_action: '确认适用后保留，否则删除' });
      }
      if (m.key === 'comparison') {
        const comp = competitorHits(txt, ownBrand);
        if (comp.length) {
          add({ location: where, original_content: comp.join('、'), risk_level: 'yellow', rule_category: 'R-A-04',
            reason: '对比模块出现第三方品牌：' + comp.join('、') + '，建议改为同品牌型号对比',
            evidence_required: ['对比数据来源', '品牌授权'], recommended_action: '改为同品牌不同型号对比，避免第三方品牌与贬低性表述' });
        }
        const rows = arr(m.rows).length ? arr(m.rows) : [];
        if (!rows.length && !/对比|compare/i.test(txt)) pass('A+ 对比', where + ' 未配置对比数据，未做对比审核');
      }
      checkNumbers(txt, where, unitMap, blob, add);
      checkClaims(txt, where, fact, add, 'R-C-01');
      if (findings.length === before) pass('A+', where + ' 未命中促销/导流/质保/对比风险');
    });
    /* Listing 与 A+ 冲突 */
    const copyNums = {};
    copies.forEach(function (c) {
      const ct = c.contents || c;
      units([s(ct.title), arr(ct.bullets).join(' '), s(ct.description)].join(' ')).forEach(function (u) {
        (copyNums[u.unit] = copyNums[u.unit] || []).push(u.value);
      });
    });
    modules.forEach(function (m, i) {
      const where = 'A+ · ' + (m.label || m.key);
      units([s(m.title), s(m.body), s(m.imageCaption)].join(' ')).forEach(function (u) {
        const list = copyNums[u.unit] || [];
        if (!list.length) return;
        /* 与 Listing 比对同样要按精度容差，否则 56.4 与 56.40 会被当成两个值 */
        const same = list.some(function (v) {
          return Math.abs(Number(v) - u.value) < 1e-6 ||
            Math.abs(Number(v) - u.value) <= Math.max(Math.abs(u.value) * 1e-3, 0.05);
        });
        if (!same) {
          add({ location: where, original_content: u.raw, risk_level: 'yellow', rule_category: 'R-F-02',
            reason: 'A+ 中 ' + u.raw + ' 与 Listing 文案中同单位数值不一致（Listing：' + list.slice(0, 3).join('/') + '）',
            evidence_required: ['统一的产品规格来源'], recommended_action: '统一两处参数' });
        }
      });
    });
    pass('A+ 结构', modules.length + ' 个模块，已按高级 A+ 限制核对');
  } else {
    pass('A+', '尚无 A+ 策划，未做 A+ 审核');
  }

  /* ---------- 4. 去重（同规则 + 同位置 + 同原文只保留一次） ---------- */
  const seen = {};
  const deduped = [];
  findings.forEach(function (f) {
    const key = f.rule_category + '|' + f.location + '|' + f.original_content + '|' + f.risk_level;
    if (seen[key]) return;
    seen[key] = 1;
    deduped.push(f);
  });
  findings.length = 0;
  deduped.forEach(function (f, i) { f.finding_id = 'F' + String(i + 1).padStart(3, '0'); findings.push(f); });

  /* ---------- 5. 汇总 ---------- */
  const red = findings.filter(function (f) { return f.risk_level === 'red'; });
  const yellow = findings.filter(function (f) { return f.risk_level === 'yellow'; });
  const sourceCompleteness = (fact && (fact.specs || fact.features)) ? (p.sources && arr(p.sources).length > 1 ? 'complete' : 'partial') : 'missing';
  const humanReview = [];
  yellow.forEach(function (f) {
    const need = arr(f.evidence_required).join('、') || '人工确认适用规则与事实';
    humanReview.push(f.finding_id + ' · ' + f.location + '：' + need);
  });
  if (sourceCompleteness !== 'complete') humanReview.push('产品资料来源不完整，认证/性能类声明无法完全核实');
  humanReview.push('站点/类目规则库状态为「待核实」，本品未逐条对照官方最新政策');

  const summary = {
    status: red.length ? 'blocked' : (yellow.length ? 'needs_review' : 'passed_auto_check'),
    red_count: red.length,
    yellow_count: yellow.length,
    green_count: passed.length,
    note: '自动检查通过不代表 Amazon 官方审核通过'
  };
  return {
    ok: true,
    skill: SKILL,
    audit_meta: {
      marketplace: marketplace,
      category: category,
      content_type: modules.length ? 'PREMIUM_A_PLUS' : 'LISTING',
      product_name: productName,
      asin: s(p.asin),
      sku: s(p.sku),
      rule_verified_at: '',
      source_completeness: sourceCompleteness
    },
    summary: summary,
    findings: findings,
    green_passed: passed,
    human_review_required: humanReview,
    release_recommendation: {
      can_proceed: red.length === 0,
      blocking_findings: red.map(function (f) { return f.finding_id; }),
      conditions: red.length
        ? ['先修正全部红色问题，再重新审核']
        : (yellow.length ? ['黄色问题需人工确认证据后才能发布'] : ['无阻断项；仍需按站点官方政策最终确认'])
    },
    rules_checked: countRules(findings, passed),
    disclaimer: '本结果为自动规则检查，不构成法律意见，也不能保证通过 Amazon 审核。'
  };
}

function countRules(findings, passed) {
  const hit = {};
  findings.forEach(function (f) { hit[f.rule_category] = (hit[f.rule_category] || 0) + 1; });
  return Object.keys(hit).sort().map(function (k) {
    const r = RULES.find(function (x) { return x.id === k; });
    return { id: k, name: r ? r.desc : k, hits: hit[k], status: r ? r.status : '待核实' };
  });
}

function policySource(ruleId) {
  const r = RULES.find(function (x) { return x.id === ruleId; });
  const cat = r ? r.category : '通用';
  return 'Amazon ' + cat + '规范（Seller Central 对应政策）· 规则核验状态：待核实（未硬编码条款号与链接）';
}

function checkClaims(text, where, fact, add) {
  const t = s(text);
  const blob = lc(factsBlob(fact) + ' ' + JSON.stringify(fact && fact.certifications || ''));
  CLAIMS.forEach(function (item) {
    const m = t.match(item[0]);
    if (!m) return;
    const hit = m[0];
    const supported = blob.indexOf(lc(hit)) >= 0 || (item[1].indexOf('防水') >= 0 && /ipx|waterproof/i.test(blob));
    if (supported) return;
    add({ location: where, original_content: excerpt(t, hit), risk_level: 'yellow', rule_category: 'R-C-01',
      reason: '出现「' + item[1] + '」，但产品资料中未找到对应证明：' + hit,
      evidence_required: ['对应认证证书或测试报告', '产品说明书/规格表'],
      recommended_action: '补充证明，或删除/改为可核实表述' });
  });
}

function checkNumbers(text, where, unitMap, blob, add) {
  const t = s(text);
  units(t).forEach(function (u) {
    const facts = unitMap[u.unit];
    if (!facts || !facts.length) return; /* 资料里没有同单位数值，不臆断冲突 */
    /* 完全相等，或按合理精度近似（Φ56.4 与 56.4、20 与 20.0 视为一致） */
    const eq = facts.some(function (v) {
      return Math.abs(Number(v) - u.value) < 1e-6 ||
        Math.abs(Number(v) - u.value) <= Math.max(Math.abs(u.value) * 1e-3, 0.05);
    });
    if (eq) return;
    /* 允许单位换算：mm 与 cm、g 与 kg 相差 10 倍的情况 */
    const near = facts.some(function (v) {
      const ratio = u.value / v;
      return (u.unit === 'mm' && (Math.abs(ratio - 10) < 0.05 || Math.abs(ratio - 0.1) < 0.005)) ||
        (u.unit === 'g' && (Math.abs(ratio - 1000) < 1 || Math.abs(ratio - 0.001) < 0.00001));
    });
    if (near) return;
    add({ location: where, original_content: u.raw, risk_level: 'red', rule_category: 'R-F-01',
      reason: '文案写 ' + u.raw + '，产品资料中同单位为 ' + facts.slice(0, 4).join(' / ') + '，与已确认事实冲突',
      evidence_required: ['产品说明书/规格表'], recommended_action: '按已确认事实修正，不得虚构规格' });
  });
}

function competitorHits(text, ownBrand) {
  const t = lc(text);
  const out = [];
  COMPETITOR_BRANDS.forEach(function (b) {
    if (ownBrand && (ownBrand === b || ownBrand.indexOf(b) >= 0)) return;
    if (/[\u4e00-\u9fa5]/.test(b)) {
      if (t.indexOf(b) >= 0) out.push(b);
      return;
    }
    if (new RegExp('\\b' + b + '\\b', 'i').test(t)) out.push(b);
  });
  return out;
}

/* ---------------- 从项目取真实数据并审核 ---------------- */
function auditProject(projectId, opts) {
  const s0 = store.load();
  const proj = arr(s0.listingGenProjects).find(function (x) { return x.id === projectId; });
  if (!proj) return { ok: false, error: '项目不存在：' + projectId };
  const factRow = arr(s0.listingGenFacts).find(function (x) { return x.projectId === projectId; });
  const fact = (factRow && factRow.data) || {};
  const points = arr(s0.listingGenSellingPoints).find(function (x) { return x.projectId === projectId; });
  const copies = arr(s0.listingGenCopies).filter(function (x) { return x.projectId === projectId; });
  const brief = arr(s0.listingGenBriefs).find(function (x) { return x.projectId === projectId; });
  const imgRow = arr(s0.listingGenImages).find(function (x) { return x.projectId === projectId; });
  const apRow = arr(s0.listingGenImagesAplus).find(function (x) { return x.projectId === projectId; });

  /* 有策划时用策划里的四项内容；没有策划时退回图片行，避免“有图无策划”漏审 */
  let images = imgRow ? arr(imgRow.items).map(function (x) { return Object.assign({}, x); }) : [];
  if (brief && arr(brief.items).length) {
    images = arr(brief.items).map(function (b, i) {
      const real = images.find(function (x) { return x.key === b.key; }) || {};
      return Object.assign({}, real, {
        key: b.key, label: b.label, no: b.no || (i + 1),
        caption: b.key === 'main' ? '' : s(b.caption),
        textMode: b.textMode, theme: b.theme, focus: b.focus, prompt: s(real.prompt)
      });
    });
    /* 策划未覆盖但已生成的图片也纳入 */
    arr(imgRow && imgRow.items).forEach(function (x) {
      if (!images.some(function (y) { return y.key === x.key; })) images.push(x);
    });
  }
  if (brief && arr(brief.aplus).length && !(apRow && arr(apRow.modules).length)) {
    /* 策划阶段的 A+ 也算内容（还没生成模块时按策划审核） */
  }

  const marketplace = s(proj.site || (arr(proj.sites) || [])[0] || 'US').toUpperCase();
  const result = audit({
    marketplace: marketplace,
    category: s(fact.category),
    productName: s(fact.name || proj.name),
    asin: s(proj.asin || fact.asin),
    sku: s(fact.sku),
    fact: fact,
    factsSource: factRow ? '产品资料（项目内已解析）' : '',
    copies: copies.map(function (c) { return { site: c.site, contents: c.contents || {} }; }),
    images: images,
    aplus: apRow || { modules: arr(brief && brief.aplus) },
    sources: factRow && arr(factRow.sources)
  });
  if (!result.ok) return result;

  const record = {
    id: U.id('csa'), projectId: projectId, at: now(), marketplace: marketplace,
    profile: s(proj.name), summary: result.summary, findings: result.findings,
    report: result, skillId: SKILL.id
  };
  const st = store.load();
  st.complianceAudits = arr(st.complianceAudits);
  st.complianceAudits.unshift(record);
  if (st.complianceAudits.length > 200) st.complianceAudits.length = 200;
  /* 同步写回 Listing 项目的审核行，保证步骤 07 刷新后仍有结果 */
  st.listingGenAudits = arr(st.listingGenAudits);
  const old = st.listingGenAudits.find(function (x) { return x.projectId === projectId; });
  const flat = {
    id: old ? old.id : U.id('lga'), projectId: projectId, at: record.at, skillId: SKILL.id,
    summary: { total: result.findings.length, P1: result.summary.red_count, P2: result.summary.yellow_count,
      P3: 0, needManual: result.human_review_required.length },
    findings: result.findings.map(function (f) {
      return { id: f.finding_id, severity: f.risk_level === 'red' ? 'P1' : (f.risk_level === 'yellow' ? 'P2' : 'P3'),
        scope: f.location, type: f.rule_category, title: f.reason.slice(0, 40), detail: f.reason + '｜原文：' + f.original_content,
        source: f.policy_source, needManual: f.risk_level !== 'green' && arr(f.evidence_required).length > 0 };
    }),
    rules: result.rules_checked.map(function (r) {
      return { name: r.id + ' ' + r.name, detail: '命中 ' + r.hits + ' 处', source: 'Skill 规则库（待核实）', updatedAt: '未核验' };
    }),
    compliance: result
  };
  if (old) Object.assign(old, flat); else st.listingGenAudits.unshift(flat);
  store.save(st);
  return { ok: true, audit: flat, compliance: result, recordId: record.id };
}

function history(projectId) {
  const st = store.load();
  const rows = arr(st.complianceAudits).filter(function (x) { return !projectId || x.projectId === projectId; });
  return { ok: true, history: rows.slice(0, 20).map(function (x) {
    return { id: x.id, projectId: x.projectId, at: x.at, marketplace: x.marketplace,
      status: x.summary.status, red: x.summary.red_count, yellow: x.summary.yellow_count };
  }) };
}

function rules() {
  return { ok: true, skill: SKILL, rules: RULES, note: '规则核验状态均为「待核实」：未硬编码官方条款号与链接，发布前须按目标站点 Seller Central 当前政策确认。' };
}

module.exports = { SKILL, RULES, audit, auditProject, history, rules };
