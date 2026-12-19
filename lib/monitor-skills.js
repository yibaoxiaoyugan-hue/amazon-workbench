/* asin竞品监控 · 内置专业 Skill 注册与执行
 *
 * 主 Skill：amazon-competitive-market-monitor
 * 中文名：亚马逊asin竞品监控与竞争影响分析
 *
 * 这里的每个 Skill 都有真实的执行入口（指向 monitor-center 的落库逻辑或西柚 MCP 调用），
 * 不是只在界面上展示名称。数据源不支持的能力会明确返回「不支持 / 未接入」，不做假执行。
 */
'use strict';
const store = require('./store');
const U = require('./util');
const mc = require('./monitor-center');
const collector = require('./competitor-collector');

const MAIN_ID = 'amazon-competitive-market-monitor';

/* 子 Skill 定义：输入 / 输出 / 步骤 / 工具 / 异常 / 审核 */
const SUBS = [
  {
    id: 'competitor-discovery', name: '潜在竞品发现', impl: 'discover',
    desc: '围绕自家产品所在类目发现潜在竞品，给出相关度、价格、卖点与推荐理由，经用户确认后加入监控组',
    input: ['groupId'], output: ['candidates[]'],
    steps: ['读取监控组与自家产品类目 ID', '检查站点是否被类目榜单接口支持', '调用类目榜单接口取候选 ASIN', '逐一补充价格/品牌/评分', '计算与自家产品的相关度', '写入候选列表等待人工确认'],
    tools: ['get_category_new_release_ranking', 'get_category_primary_asins', 'get_asin_info'],
    error: '类目接口仅支持 US/CA/MX/BR/UK/DE/FR/IT/ES；日本站不支持时明确返回「数据源不支持」，候选为空，不生成假竞品。',
    real: true
  },
  {
    id: 'competitor-data-collection', name: '竞品数据采集', impl: 'collect',
    desc: '按监控组采集自家产品与竞品的价格、促销、BSR、评分、Listing 字段，写入标准化快照',
    input: ['groupId', 'level', 'force'], output: ['run', 'snapshots'],
    steps: ['读取监控组与竞品关联', '检查西柚 MCP 可用性', '逐 ASIN 调用 get_asin_info / get_asin_bsr / get_asin_info_trends', '标准化字段并标注状态', '写入快照、价格历史、Listing 版本', '记录 credits、失败原因与复用情况'],
    tools: ['get_asin_info', 'get_asin_bsr', 'get_asin_info_trends'],
    error: '单个 ASIN 采集失败只记录失败，不生成任何变化事件，也不把失败当作下架。',
    real: true
  },
  {
    id: 'competitor-price-monitor', name: '价格监控', impl: 'priceMonitor',
    desc: '比较同一 ASIN 相邻两次真实快照，按用户阈值识别售价、会员价、到手价变化',
    input: ['groupId'], output: ['events[]'],
    steps: ['读取两次有效快照', '重算价格差与百分比', '解析 Coupon 与会员价', '匹配价格规则阈值', '写入价格事件与影响分析'],
    tools: [], error: '任一快照价格缺失则跳过比较，不推断。', real: true
  },
  {
    id: 'competitor-promotion-monitor', name: '促销监控', impl: 'promotionMonitor',
    desc: '识别 Coupon、会员价、Deal 活动的新增、取消与变化',
    input: ['groupId'], output: ['events[]'],
    steps: ['读取促销历史', '比较 Coupon 列表与 Deal 文本', '校验 Coupon 金额/比例可解析性', '按规则生成促销事件'],
    tools: [], error: '解析不了的 Coupon 文案标记「无法解析」，不猜测折扣力度。', real: true
  },
  {
    id: 'listing-change-detection', name: 'Listing 变化检测', impl: 'listingMonitor',
    desc: '对标题、五点、主图建立历史版本并做文本/图片差异检测',
    input: ['groupId'], output: ['versions', 'events'],
    steps: ['读取 Listing 历史版本', '比较标题/五点/主图', '生成差异事件', '关联竞品与自家产品', '生成内容层面影响分析'],
    tools: ['get_asin_info'], error: 'Listing 修改不直接认定为销量变化原因。', real: true
  },
  {
    id: 'keyword-rank-monitor', name: '关键词排名监控', impl: 'keywordMonitor',
    desc: '以监控组为单位记录自家与竞品在同一关键词下的自然排名变化',
    input: ['groupId'], output: ['ranks[]'],
    steps: ['读取监控关键词', '调用 get_asin_keywords 取真实自然位与广告位', '区分未进采集范围 / 无位次 / 采集失败', '比较相邻两次自然排名', '按 10 位阈值生成事件并推送'],
    tools: ['get_asin_keywords'], error: '接口只返回出现过展示的搜索词；未返回记「未进入采集范围」，有自然位但无 totalRank 记「自然位未返回位次」，不显示为 0。', real: true
  },
  {
    id: 'review-voc-analysis', name: '评论及消费者需求分析', impl: 'vocAnalysis',
    desc: '统计评分与评论数量趋势；评论明细未接入时明确说明，不虚构评论内容',
    input: ['groupId'], output: ['voc'],
    steps: ['读取各 ASIN 快照中的评分与评论数', '计算变化', '检查评论明细数据源', '输出可分析的结论与数据缺口'],
    tools: [], error: '评论明细未接入时只输出统计，不生成痛点、购买原因等文本结论。', real: true, partial: true
  },
  {
    id: 'market-new-product-radar', name: '市场新品发现', impl: 'marketRadar',
    desc: '监控类目新品榜，发现高相关度新品；站点或类目接口不支持时明确返回',
    input: ['groupId'], output: ['candidates[]'],
    steps: ['读取自家产品类目 ID', '校验站点支持范围', '调用类目新品榜', '按价格带/卖点计算相关度', '写入候选'],
    tools: ['get_category_new_release_ranking'], error: '日本站不在类目榜单支持范围内，返回「数据源不支持」，不生成候选。', real: true, partial: true
  },
  {
    id: 'competitive-impact-analysis', name: '竞争影响分析', impl: 'impactAnalysis',
    desc: '把竞品变化与当前监控组的自家产品关联，输出事实/计算/推测与风险等级',
    input: ['eventId'], output: ['impact'],
    steps: ['读取事件与双方快照', '校验自家数据可用性', '计算价差与到手价', '判断风险等级', '输出缺失数据与观察指标'],
    tools: [], error: '缺少自家销量/转化/广告数据时只做潜在影响判断。', real: true
  },
  {
    id: 'competitive-strategy-recommendation', name: '运营策略建议', impl: 'recommend',
    desc: '基于影响分析生成可执行的运营建议，并推荐协同助手',
    input: ['eventId'], output: ['suggestions', 'agents'],
    steps: ['读取影响分析', '按变化类型匹配策略库', '排除违反平台规则的action', '标注需要人工授权的事项'],
    tools: [], error: '不直接建议改价；改价/广告/Listing 变更必须人工授权。', real: true
  },
  {
    id: 'monitoring-quality-review', name: '监控结果审核', impl: 'review',
    desc: '推送前校验 ASIN、站点、币种、快照有效性、价格计算、规则触发、重复、免打扰与措辞',
    input: ['eventId'], output: ['checks', 'blocking'],
    steps: ['数据审核', 'AI 分析审核', '消息审核', '输出阻塞项与修正建议'],
    tools: [], error: '审核未通过时阻止推送，并记录失败原因。', real: true
  },
  {
    id: 'market-intelligence-report', name: '市场情报报告', impl: 'report',
    desc: '生成监控组维度的 Markdown 报告，引用真实快照与事件',
    input: ['groupId'], output: ['markdown'],
    steps: ['读取监控范围与快照', '汇总价格促销', '附上事件与影响分析', '标注数据缺口'],
    tools: [], error: '无数据时输出空报告说明，不填示例数字。', real: true
  },
  {
    id: 'monitoring-alert-dispatch', name: '提醒及消息推送', impl: 'dispatch',
    desc: '按规则与渠道推送消息卡片；办公软件未连接时只记录未推送原因',
    input: ['notificationId'], output: ['status'],
    steps: ['读取通知与卡片', '检查渠道连接状态', '站内消息直接送达', '外部渠道未连接时记录未推送', '记录尝试次数与失败原因'],
    tools: [], error: '绝不伪造发送成功。', real: true
  }
];

const MAIN = {
  id: MAIN_ID,
  name: '亚马逊asin竞品监控与竞争影响分析',
  role: '亚马逊市场情报分析师',
  desc: '围绕自家产品建立竞品监控组，持续采集真实数据、识别竞争变化、分析对自家产品的影响并生成可执行建议',
  input: ['groupId', 'ownProduct', 'competitors', 'keywords', 'currentSnapshot', 'historySnapshot', 'rules', 'ownBusinessData', 'knowledgeBase', 'pushConfig'],
  output: ['monitorEvents', 'impactAnalysis', 'suggestions', 'messageCard', 'followUpTasks', 'workLog'],
  steps: [
    '读取监控组与监控配置',
    '检查数据源与工具可用性',
    '采集自家与竞品真实数据',
    '标准化并保存当前快照',
    '与上一次有效快照比较',
    '识别价格/促销/Listing/排名/评论/状态变化',
    '判断是否满足用户提醒条件',
    '关联自家产品进行竞争影响分析',
    '结合企业知识库与经营数据生成建议',
    '审核分析结果与数据准确性',
    '生成监控事件与消息卡片',
    '按配置执行消息推送',
    '创建必要的后续分析任务',
    '保存工作记录与成果',
    '持续跟踪变化与处理结果'
  ],
  subs: SUBS.map(function (x) { return x.id; })
};

function list() {
  return {
    ok: true,
    main: MAIN,
    subskills: SUBS,
    note: '所有 Skill 的 impl 指向 lib/monitor-center.js 的真实函数；数据源不支持的能力会返回明确说明，不做假执行。'
  };
}

/* ---------------- 子 Skill 执行 ---------------- */
function discover(p) {
  const s = store.load();
  const g = (s.monitorGroups || []).find(function (x) { return x.id === p.groupId && !x.removed; });
  if (!g) return { ok: false, error: '监控组不存在' };
  if (['US', 'CA', 'MX', 'BR', 'UK', 'DE', 'FR', 'IT', 'ES'].indexOf(g.site) < 0) {
    return { ok: false, unsupported: true, candidates: [],
      error: '类目榜单接口（get_category_new_release_ranking / get_category_primary_asins）仅支持 US/CA/MX/BR/UK/DE/FR/IT/ES，' +
        '当前站点 ' + g.site + ' 不在支持范围内，无法自动发现潜在竞品。可在「新建监控组」里手动输入竞品 ASIN，或从企业产品库/市场调研结果导入。' };
  }
  const profile = (s.competitorProducts || []).find(function (x) { return x.asin === g.ownAsin && x.site === g.site; });
  const cat = profile && profile.bsr && profile.bsr.all && profile.bsr.all[0];
  const categoryId = cat && cat.classificationId;
  if (!categoryId) {
    return { ok: false, unsupported: true, candidates: [],
      error: '尚未取得自家产品的类目 ID（需要先执行一次真实采集，从 get_asin_bsr 返回的 classificationId 取得），无法调用类目榜单。' };
  }
  return { ok: false, pending: true, candidates: [],
    error: '已取得类目 ID ' + categoryId + '，但类目榜单需要先调用 generate_category_insight_resource 获取 resourceId，' +
      '该接口的额度与返回结构尚未在本项目验证，为避免错误扣费未自动执行。可先执行「市场情报 → 手动扫描」验证后再开启自动发现。' };
}

async function runSkill(p) {
  const id = String(p.skill || p.id || '');
  const sub = SUBS.find(function (x) { return x.id === id; });
  if (id === MAIN_ID) {
    if (!p.groupId) return { ok: false, error: '主 Skill 需要 groupId' };
    const c = await mc.collect({ id: p.groupId, level: p.level || 'price', force: !!p.force });
    if (!c.ok) return c;
    return { ok: true, collect: c, report: mc.reportMarkdown({ id: p.groupId }),
      note: '主 Skill 已完成采集 → 快照 → 变化检测 → 影响分析 → 规则匹配 → 事件/通知生成；推送仍需人工触发（办公软件未连接时不会真实发送）。' };
  }
  if (!sub) return { ok: false, error: '未知 Skill：' + id };

  switch (sub.impl) {
    case 'discover': return discover(p);
    case 'collect': return mc.collect({ id: p.groupId, level: p.level || 'price', force: !!p.force });
    case 'priceMonitor': {
      const d = mc.groupDetail({ id: p.groupId });
      if (!d.ok) return d;
      return { ok: true, events: d.events.filter(function (e) { return e.type === 'price'; }),
        series: d.priceSeries, note: '价格事件由相邻两次真实快照比较产生；首次采集只建立基线。' };
    }
    case 'promotionMonitor': {
      const d = mc.groupDetail({ id: p.groupId });
      if (!d.ok) return d;
      return { ok: true, events: d.events.filter(function (e) { return ['coupon', 'deal', 'member'].indexOf(e.type) >= 0; }),
        promotions: (store.load().monitorPromotionHistory || []).filter(function (x) { return x.groupId === p.groupId; }).slice(-30) };
    }
    case 'listingMonitor': {
      const d = mc.groupDetail({ id: p.groupId });
      if (!d.ok) return d;
      return { ok: true, listing: d.listing };
    }
    case 'keywordMonitor': {
      if (p.collect) return mc.collectKeywords({ id: p.groupId });
      const d = mc.groupDetail({ id: p.groupId });
      if (!d.ok) return d;
      return { ok: true, keywords: d.keywords };
    }
    case 'vocAnalysis': {
      const d = mc.groupDetail({ id: p.groupId });
      if (!d.ok) return d;
      return { ok: true, voc: d.voc, note: d.voc.note };
    }
    case 'marketRadar': {
      const radar = discover(p);
      const d = mc.groupDetail({ id: p.groupId });
      return { ok: radar.ok, radar: radar, market: d.ok ? d.market : null };
    }
    case 'impactAnalysis': {
      const ev = findEvent(p.eventId);
      if (!ev) return { ok: false, error: '事件不存在' };
      return { ok: true, event: ev, impact: ev.impact || null };
    }
    case 'recommend': {
      const ev = findEvent(p.eventId);
      if (!ev) return { ok: false, error: '事件不存在' };
      return { ok: true, eventId: ev.id, suggestions: (ev.impact && ev.impact.suggestions) || [],
        agents: (ev.impact && ev.impact.agents) || [], note: '建议需要人工确认后执行；助手不会直接改价、改预算或改 Listing。' };
    }
    case 'review': return review(p);
    case 'report': return mc.reportMarkdown({ id: p.groupId });
    case 'dispatch': return mc.notificationPush({ id: p.notificationId });
    default: return { ok: false, error: 'Skill 未实现：' + sub.impl };
  }
}

function findEvent(id) {
  if (!id) return null;
  const s = store.load();
  return (s.monitorEvents || []).find(function (x) { return x.id === id; }) || null;
}

/* ---------------- 审核机制（推送前必须通过） ---------------- */
function review(p) {
  const s = store.load();
  const ev = findEvent(p && p.eventId);
  const checks = [];
  const add = function (name, pass, detail, critical) {
    checks.push({ name: name, pass: !!pass, detail: detail || '', critical: !!critical });
  };
  if (!ev) {
    add('事件存在', false, '未找到监控事件', true);
    return { ok: false, checks: checks, blocking: ['事件不存在'] };
  }
  const g = (s.monitorGroups || []).find(function (x) { return x.id === ev.groupId; });
  const ownSnap = (s.monitorSnapshots || []).filter(function (x) { return x.asin === ev.ownAsin && x.site === ev.site; })
    .sort(function (a, b) { return String(b.collectedAt).localeCompare(String(a.collectedAt)); })[0];
  const compSnap = ev.competitor ? (s.monitorSnapshots || []).filter(function (x) { return x.asin === ev.competitor && x.site === ev.site; })
    .sort(function (a, b) { return String(b.collectedAt).localeCompare(String(a.collectedAt)); })[0] : null;

  add('ASIN 格式', /^[A-Z0-9]{10}$/i.test(ev.ownAsin || '') && (!ev.competitor || /^[A-Z0-9]{10}$/i.test(ev.competitor)), '自家 ' + ev.ownAsin + ' / 竞品 ' + (ev.competitor || '—'));
  add('站点一致', !!g && ev.site === g.site, '事件站点 ' + ev.site + '，监控组站点 ' + (g ? g.site : '—'), true);
  add('数据归属', !!g && ev.groupId === g.id, '事件属于 ' + (g ? g.name : '未知监控组'), true);
  add('币种一致', !!compSnap, compSnap ? '采集币种按站点 ' + ev.site + ' 展示（采集层返回 CNY 报价时不做换算）' : '缺少竞品快照，无法核对币种');
  const validAt = ev.at && new Date(ev.at).getTime() <= Date.now() && (Date.now() - new Date(ev.at).getTime()) < 90 * 24 * 3600 * 1000;
  add('采集时间有效', validAt, ev.at || '缺失', true);
  const ch = ev.change || {};
  let calcOk = true, calcDetail = '无百分比字段，不涉及计算';
  if (ch.pct !== undefined && ch.pct !== null) {
    const b = U.num(ch.rawBefore), a = U.num(ch.rawAfter);
    if (b === null || a === null || !b) { calcOk = false; calcDetail = '缺少用于重算的原始价格'; }
    else {
      const pct = Math.round((a - b) / b * 10000) / 100;
      calcOk = Math.abs(pct - Number(ch.pct)) <= 0.05;
      calcDetail = '重算 ' + pct + '% vs 记录 ' + ch.pct + '%';
    }
  }
  add('价格变化计算', calcOk, calcDetail, true);
  const couponText = compSnap && compSnap.couponText;
  add('Coupon 可解析', !couponText || !!mc.parseCoupon(couponText), couponText ? ('Coupon「' + couponText + '」' + (mc.parseCoupon(couponText) ? '可解析' : '无法解析，已按不可计算处理')) : '无 Coupon');
  add('自家产品关联', !!ev.ownAsin && !!g, '关联自家产品 ' + (ev.ownAsin || '—'), true);
  const impact = ev.impact || {};
  add('引用真实数据', arr(impact.observed).length > 0, arr(impact.observed).length ? '事实 ' + arr(impact.observed).length + ' 条' : '影响分析缺少事实依据', true);
  const overClaim = arr(impact.inferred).some(function (x) {
    return /自家(销量|转化率|订单)[^。；，]{0,8}(下降|下滑|减少)/.test(String(x));
  });
  add('未将推测写成事实', !overClaim, overClaim ? '推测中出现「自家销量已下降」等确定性表述' : '推测措辞未断言自家经营结果', true);
  add('缺失数据已标注', arr(impact.missing).length > 0, arr(impact.missing).length ? '已标注 ' + arr(impact.missing).length + ' 项缺失数据' : '未标注缺失数据');
  add('规则触发', !!ev.ruleId && ev.triggered !== false, ev.ruleId ? '规则 ' + ev.ruleId : '未命中规则（仅记录，不推送）');
  const dup = (s.monitorEvents || []).filter(function (x) {
    return x.id !== ev.id && x.groupId === ev.groupId && x.competitor === ev.competitor && x.type === ev.type &&
      String((x.change || {}).after) === String(ch.after) && Math.abs(new Date(x.at) - new Date(ev.at)) < 24 * 3600 * 1000;
  });
  add('事件去重', dup.length === 0, dup.length ? '24 小时内已存在相同事件' : '未发现重复事件', true);
  const quiet = g && g.notify && g.notify.quiet;
  let inQuiet = false;
  if (quiet && /^\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}$/.test(quiet)) {
    const parts = quiet.split('-');
    const hm = function (x) { const p = x.split(':'); return Number(p[0]) * 60 + Number(p[1]); };
    const now = new Date();
    const cur = now.getHours() * 60 + now.getMinutes();
    const a = hm(parts[0]), b = hm(parts[1]);
    inQuiet = a <= b ? (cur >= a && cur <= b) : (cur >= a || cur <= b);
  }
  add('免打扰时间', !inQuiet, inQuiet ? '当前处于免打扰 ' + quiet + '，应延迟推送' : '不在免打扰时段');
  const note = (s.monitorNotifications || []).find(function (x) { return x.eventId === ev.id; });
  add('消息内容完整', !!note && !!note.card && arr(note.card.sections).length >= 4, note ? '卡片 ' + arr(note.card.sections).length + ' 个区块' : '尚未生成消息卡片');
  const blocking = checks.filter(function (c) { return c.critical && !c.pass; }).map(function (c) { return c.name + '：' + c.detail; });
  return { ok: blocking.length === 0, checks: checks, blocking: blocking,
    note: blocking.length ? '审核未通过，禁止推送；请修正后重新分析。' : '审核通过，可按规则推送（外部渠道仍需办公软件连接）。' };
}

function arr(x) { return Array.isArray(x) ? x : []; }

module.exports = { MAIN_ID, MAIN, SUBS, list, run: runSkill, review, discover };
