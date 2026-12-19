/* asin竞品监控助手 · asin竞品监控与竞争影响分析
 *
 * 设计原则（与工作台既有约定一致）：
 *  1) 监控组、规则、快照、事件、分析、推送记录全部落库，刷新/重启不丢；
 *  2) 数值只来自西柚 MCP 真实返回；字段缺失区分「未采集 / 采集失败 / 数据源不返回 / 已确认无」，
 *     不把「没取到优惠券」当成「没有优惠券」，不把「采集失败」当成「下架」；
 *  3) 竞品降价不等于自家该降价：分析结论明确区分「观察到的事实 / 计算结果 / 推测」，缺失自家销量、转化率、
 *     广告数据时只做潜在影响判断，不断言自家销量已受影响；
 *  4) 飞书/钉钉/企业微信未连接时，推送动作只记录「未推送 + 原因」，绝不伪造发送成功。
 *
 * 同一站点 + ASIN 的采集在 30 分钟内复用 competitor-collector 的缓存，多个监控组共享同一份数据，
 * 每个监控组仍独立生成事件与影响分析。
 */
'use strict';
const store = require('./store');
const U = require('./util');
const collector = require('./competitor-collector');
const officeConnect = require('./office-connect');

function arr(x) { return Array.isArray(x) ? x : []; }
function n(x) { return U.num(x); }
function localDay(v) {
  if (!v) return '';
  const d = v instanceof Date ? v : new Date(v);
  if (isNaN(d.getTime())) return '';
  const p = function (x) { return (x < 10 ? '0' : '') + x; };
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
function today() { return localDay(new Date()); }
function daysAgoStr(k) { const d = new Date(); d.setDate(d.getDate() - k); return localDay(d); }
function short(x, len) {
  const s = String(x === null || x === undefined ? '' : x).replace(/\s+/g, ' ').trim();
  const m = len || 90;
  return s.length > m ? s.slice(0, m) + '…' : s;
}
const SITES = { JP: '日本站', US: '美国站', UK: '英国站', DE: '德国站', FR: '法国站', IT: '意大利站', ES: '西班牙站', CA: '加拿大站' };
function siteName(x) { return SITES[x] || x || '未指定站点'; }
function money(v, cur) {
  if (v === null || v === undefined || v === '') return '—';
  const sym = cur === 'JPY' ? '¥' : cur === 'EUR' ? '€' : cur === 'GBP' ? '£' : '$';
  const num = Number(v);
  // 负数写成 -¥98，不写成 ¥-98
  return (num < 0 ? '-' : '') + sym + Math.abs(num).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

/* ---------------- 默认规则模板（13 条，可编辑，不是固定规则） ---------------- */
const RULE_TEMPLATES = [
  { key: 'price', metric: '商品售价', condition: '涨跌幅达到 5%', kind: 'pct', threshold: 5, push: 'instant' },
  { key: 'member', metric: '会员价', condition: '新增、取消或变化', kind: 'presence', threshold: null, push: 'instant' },
  { key: 'coupon', metric: 'Coupon', condition: '新增、取消或金额变化', kind: 'presence', threshold: null, push: 'instant' },
  { key: 'deal', metric: 'Deal 活动', condition: '开始、结束或价格变化', kind: 'presence', threshold: null, push: 'instant' },
  { key: 'title', metric: '商品标题', condition: '内容发生变化', kind: 'change', threshold: null, push: 'daily' },
  { key: 'bullets', metric: '五点描述', condition: '内容发生变化', kind: 'change', threshold: null, push: 'daily' },
  { key: 'mainImage', metric: '商品主图', condition: '图片发生变化', kind: 'change', threshold: null, push: 'instant' },
  { key: 'imagesAplus', metric: '副图及 A+', condition: '内容发生变化', kind: 'change', threshold: null, push: 'daily' },
  { key: 'keyword', metric: '核心关键词', condition: '排名变化达到 10 位', kind: 'rank', threshold: 10, push: 'instant' },
  { key: 'bsr', metric: 'BSR', condition: '变化幅度达到 30%', kind: 'pct', threshold: 30, push: 'daily' },
  { key: 'rating', metric: '商品评分', condition: '下降达到 0.2 分', kind: 'drop', threshold: 0.2, push: 'instant' },
  { key: 'availability', metric: '商品可售状态', condition: '确认状态发生变化', kind: 'change', threshold: null, push: 'instant' },
  { key: 'newProduct', metric: '市场新品', condition: '发现高相关度新品', kind: 'event', threshold: null, push: 'daily' }
];

/* 采集频率：小时；0 表示仅手动 */
const FREQS = [
  { key: 'manual', label: '仅手动执行', hours: 0 },
  { key: '1h', label: '每小时', hours: 1 },
  { key: '3h', label: '每 3 小时', hours: 3 },
  { key: '6h', label: '每 6 小时', hours: 6 },
  { key: '12h', label: '每 12 小时', hours: 12 },
  { key: '24h', label: '每日', hours: 24 },
  { key: '168h', label: '每周', hours: 168 },
  // 自定义：用于验收测试与临时高频巡检（生产环境不建议长期开启）
  { key: '2m', label: '每 2 分钟（测试用）', hours: 2 / 60 }
];

const AGENT_LABEL = {
  profit: '利润分析师', ops: '店铺运营助手', keyword: '关键词助手', ads: '广告优化师',
  listing: 'Listing 助手', product: '新品开发助手', service: '客服专员', chief: 'AI 总司令'
};

/* ---------------- 基础查询 ---------------- */
function activeGroups(s) { return arr(s.monitorGroups).filter(function (g) { return !g.removed; }); }
function groupById(s, id) { return activeGroups(s).find(function (g) { return g.id === id; }) || null; }
function relationsOf(s, groupId) {
  return arr(s.monitorGroupCompetitors).filter(function (r) { return r.groupId === groupId; });
}
function keywordsOf(s, groupId) {
  return arr(s.monitorGroupKeywords).filter(function (k) { return k.groupId === groupId; });
}
function rulesOf(s, groupId) {
  return arr(s.monitorRules).filter(function (r) { return r.groupId === groupId; });
}
function eventsOf(s, groupId) {
  return arr(s.monitorEvents).filter(function (e) { return e.groupId === groupId; })
    .sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
}
function notificationsOf(s, groupId) {
  return arr(s.monitorNotifications).filter(function (x) { return x.groupId === groupId; })
    .sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
}

/* 最新快照（可按时间点过滤） */
function snapshotsOf(s, asin, site) {
  return arr(s.monitorSnapshots).filter(function (x) { return x.asin === asin && x.site === site; })
    .sort(function (a, b) { return String(a.collectedAt).localeCompare(String(b.collectedAt)); });
}
function latestSnapshot(s, asin, site, before) {
  const list = snapshotsOf(s, asin, site).filter(function (x) { return !before || String(x.collectedAt) < String(before); });
  return list.length ? list[list.length - 1] : null;
}
function competitorProfile(s, asin, site) {
  return arr(s.competitorProducts).find(function (p) { return p.asin === asin && p.site === site; }) || null;
}

/* ---------------- 监控组视图 ---------------- */
function groupCard(s, g) {
  const rels = relationsOf(s, g.id);
  const evs = eventsOf(s, g.id);
  const unread = evs.filter(function (e) { return e.status === '待处理'; }).length;
  const own = arr(s.products).find(function (x) { return x.asin === g.ownAsin && (!g.site || x.site === g.site); });
  const snap = latestSnapshot(s, g.ownAsin, g.site);
  const profile = competitorProfile(s, g.ownAsin, g.site);
  return {
    id: g.id, name: g.name, site: g.site, siteName: siteName(g.site), shop: g.shop || '',
    ownAsin: g.ownAsin, ownSku: g.ownSku || (own && own.sku) || '',
    image: (snap && snap.image) || (profile && profile.image) || '',
    title: (snap && snap.title) || (profile && profile.title) || (own && own.titleSnapshot) || g.name,
    competitorCount: rels.length,
    keywordCount: keywordsOf(s, g.id).length,
    unread: unread,
    totalEvents: evs.length,
    enabled: g.enabled !== false,
    demo: !!g.demo,
    lastRunAt: g.lastRunAt || null,
    lastStatus: g.lastStatus || null,
    nextRunAt: nextRunAt(g),
    auto: autoOf(g),
    createdAt: g.createdAt
  };
}

function autoOf(g) {
  const a = g.auto || {};
  return { enabled: !!a.enabled, freq: a.freq || 'manual', hours: hoursOf(a.freq) };
}
function hoursOf(freq) { const f = FREQS.find(function (x) { return x.key === freq; }); return f ? f.hours : 0; }
function nextRunAt(g) {
  const a = autoOf(g);
  if (!a.enabled || !a.hours) return null;
  const base = g.lastRunAt ? new Date(g.lastRunAt).getTime() : new Date(g.createdAt || Date.now()).getTime();
  return new Date(base + a.hours * 3600 * 1000).toISOString();
}

/* ---------------- 快照与变化检测 ---------------- */
function couponList(c) {
  if (!c) return [];
  if (Array.isArray(c)) return c.filter(Boolean).map(String);
  return String(c).split(/[;,；]/).filter(Boolean).map(function (x) { return x.trim(); });
}
/* 优惠券解析：只解析明确写出的百分比或金额，解析不了就返回 null，不猜 */
function parseCoupon(text) {
  const t = String(text || '');
  const pm = t.match(/(\d+(?:\.\d+)?)\s*%/);
  if (pm) return { type: 'pct', value: Number(pm[1]) };
  const am = t.match(/(?:¥|￥|\$|JPY|円)?\s*(\d[\d,]*(?:\.\d+)?)/);
  if (am) return { type: 'amount', value: Number(String(am[1]).replace(/,/g, '')) };
  return null;
}
function toHandPrice(price, memberPrice, coupons) {
  const base = n(price);
  if (base === null) return { value: null, couponValue: null, note: '价格未获取' };
  let couponValue = null;
  coupons.forEach(function (c) {
    const p = parseCoupon(c);
    if (!p) return;
    const v = p.type === 'pct' ? base * (1 - p.value / 100) : base - p.value;
    if (v >= 0 && (couponValue === null || v < couponValue)) couponValue = v;
  });
  const mem = n(memberPrice);
  let value = couponValue !== null ? couponValue : base;
  let note = couponValue !== null ? '按 Coupon 计算（假设可叠加在售价上）' : '无可用 Coupon';
  // 会员价与 Coupon 是否可叠加尚未验证：取两者较低值作为「参考到手价」，不把两者相加
  if (mem !== null && mem < value) {
    value = mem;
    note = '取会员价与券后价的较低值（叠加规则未验证，未相加）';
  }
  if (couponValue === null && mem === null) note = '无优惠券与会员价信息';
  return { value: U.round(value, 2), couponValue: couponValue === null ? null : U.round(couponValue, 2), note: note };
}

function buildSnapshotFromProfile(profile, groupId, role, collectedAt) {
  const coupons = couponList(profile.coupon);
  const own = toHandPrice(profile.price, profile.memberPrice, coupons);
  return {
    id: U.id('msnap'), groupId: groupId, asin: profile.asin, site: profile.site, role: role,
    title: profile.title || null, image: profile.image || null, brand: profile.brand || null,
    url: profile.url || null, bullets: arr(profile.bulletPoints).slice(0, 5),
    price: n(profile.price), strikethrough: n(profile.strikethrough), memberPrice: n(profile.memberPrice),
    coupons: coupons, deal: profile.deal || null, couponText: coupons.join('、') || null,
    bsr: profile.bsr ? n(profile.bsr.rank) : null, bsrCategory: (profile.bsr && profile.bsr.category) || null,
    stars: n(profile.stars), ratings: n(profile.ratings),
    toHand: own.value, toHandNote: own.note,
    availability: null, availabilityStatus: 'unavailable',
    source: 'xydc-mcp', collectedAt: collectedAt || U.now(),
    dataStatus: (n(profile.price) !== null || profile.title) ? 'verified' : 'failed'
  };
}

/* 对比两个快照，返回字段级变化。只看双方都有真实值的字段，缺失不做推断。 */
function diffSnapshots(prev, cur) {
  const out = [];
  if (!prev || !cur) return out;
  // 本次采集缺失的字段：缺失不等于「变成 0」或「已取消」，直接跳过比较
  const miss = arr(cur.missing);
  function missF(k) { return miss.indexOf(k) >= 0; }
  function push(key, label, before, after, extra) {
    out.push(Object.assign({ key: key, label: label, before: before, after: after }, extra || {}));
  }
  if (!missF('price') && n(prev.price) !== null && n(cur.price) !== null && n(prev.price) !== 0) {
    const delta = U.round(n(cur.price) - n(prev.price), 2);
    const pct = U.round(delta / n(prev.price) * 100, 2);
    if (Math.abs(pct) >= 0.1) {
      push('price', '商品售价', money(prev.price, 'JPY'), money(cur.price, 'JPY'),
        { delta: delta, pct: pct, rawBefore: n(prev.price), rawAfter: n(cur.price),
          text: '售价由 ' + money(prev.price, 'JPY') + ' 变为 ' + money(cur.price, 'JPY') + '（' + (pct > 0 ? '+' : '') + pct + '%）' });
    }
  }
  const beforeMember = prev.memberPrice === null || prev.memberPrice === undefined ? null : n(prev.memberPrice);
  const afterMember = cur.memberPrice === null || cur.memberPrice === undefined ? null : n(cur.memberPrice);
  if (!missF('memberPrice') && beforeMember !== afterMember && (beforeMember !== null || afterMember !== null)) {
    push('member', '会员价', beforeMember === null ? '无' : money(beforeMember, 'JPY'),
      afterMember === null ? '无/已取消' : money(afterMember, 'JPY'),
      { text: '会员价' + (beforeMember === null ? '新增 ' : (afterMember === null ? '取消（原 ' : '变化（')) +
        (beforeMember === null ? money(afterMember, 'JPY') : (afterMember === null ? money(beforeMember, 'JPY') + '）' : money(beforeMember, 'JPY') + ' → ' + money(afterMember, 'JPY') + '）')) });
  }
  const beforeCoupon = arr(prev.coupons).join('、'), afterCoupon = arr(cur.coupons).join('、');
  if (!missF('coupons') && beforeCoupon !== afterCoupon) {
    push('coupon', 'Coupon', beforeCoupon || '无', afterCoupon || '无/已取消',
      { text: 'Coupon ' + (beforeCoupon ? '「' + beforeCoupon + '」' : '无') + ' → ' + (afterCoupon ? '「' + afterCoupon + '」' : '无/已取消') });
  }
  if (!missF('deal') && (prev.deal || '') !== (cur.deal || '')) {
    push('deal', 'Deal 活动', prev.deal || '无', cur.deal || '无/已结束',
      { text: 'Deal 活动 ' + (prev.deal || '无') + ' → ' + (cur.deal || '无/已结束') });
  }
  if (prev.title && cur.title && prev.title !== cur.title) {
    push('title', '商品标题', short(prev.title, 70), short(cur.title, 70),
      { text: '标题发生变化', beforeFull: prev.title, afterFull: cur.title });
  }
  const pb = arr(prev.bullets).join('\n'), cb = arr(cur.bullets).join('\n');
  if (pb && cb && pb !== cb) {
    const changed = arr(cur.bullets).filter(function (b, i) { return arr(prev.bullets)[i] !== b; }).length;
    push('bullets', '五点描述', arr(prev.bullets).length + ' 条', arr(cur.bullets).length + ' 条',
      { text: '五点描述发生变化（约 ' + changed + ' 条不同）', beforeFull: pb, afterFull: cb });
  }
  if (prev.image && cur.image && prev.image !== cur.image) {
    push('mainImage', '商品主图', '原主图', '新主图', { text: '商品主图发生变化', beforeFull: prev.image, afterFull: cur.image });
  }
  if (n(prev.bsr) !== null && n(cur.bsr) !== null && n(prev.bsr) !== 0) {
    const pct = U.round((n(cur.bsr) - n(prev.bsr)) / n(prev.bsr) * 100, 1);
    if (Math.abs(pct) >= 1) {
      push('bsr', 'BSR', '#' + prev.bsr, '#' + cur.bsr,
        { delta: n(cur.bsr) - n(prev.bsr), pct: pct, text: 'BSR 由 #' + prev.bsr + ' 变为 #' + cur.bsr + '（' + (pct > 0 ? '+' : '') + pct + '%）' });
    }
  }
  if (n(prev.stars) !== null && n(cur.stars) !== null && Math.abs(n(cur.stars) - n(prev.stars)) >= 0.1) {
    const d = U.round(n(cur.stars) - n(prev.stars), 2);
    push('rating', '商品评分', String(prev.stars), String(cur.stars), { delta: d, text: '评分由 ' + prev.stars + ' 变为 ' + cur.stars + '（' + (d > 0 ? '+' : '') + d + '）' });
  }
  if (n(prev.ratings) !== null && n(cur.ratings) !== null) {
    const d = n(cur.ratings) - n(prev.ratings);
    if (d > 0) push('ratings', '评论数量', String(prev.ratings), String(cur.ratings), { delta: d, text: '新增 ' + d + ' 条评论' });
  }
  return out;
}

/* 规则匹配：判断一条变化是否达到用户设置的阈值 */
function ruleMatches(rule, change, role) {
  if (!rule || rule.enabled === false) return false;
  if (rule.metric !== change.key) return false;
  // 默认规则只关心竞品变化；自家商品的变化仅作记录，避免把自家调价当成竞品动作
  if (role === 'own' && rule.trackOwn === false) return false;
  const th = rule.threshold === null || rule.threshold === undefined ? null : Number(rule.threshold);
  switch (rule.kind) {
    case 'pct':
      return change.pct === null || change.pct === undefined ? false : Math.abs(change.pct) >= (th === null ? 0 : th);
    case 'rank':
      return change.delta === null || change.delta === undefined ? false : Math.abs(change.delta) >= (th === null ? 10 : th);
    case 'drop':
      return change.delta === null || change.delta === undefined ? false : change.delta <= -(th === null ? 0.2 : th);
    case 'presence':
    case 'change':
      return true;
    default:
      return false;
  }
}

/* ---------------- 竞争影响分析（规则 + 事实，不编造） ---------------- */
function ownDataAvailability(s, g) {
  const missing = [];
  const own = arr(s.products).find(function (x) { return x.asin === g.ownAsin && x.site === g.site; });
  if (!own) missing.push('自家商品未在企业产品库中登记');
  missing.push('自家销量与转化率（Business Reports 未接入本监控链路）');
  missing.push('广告花费 / ACOS / 广告排名（广告报表未接入）');
  missing.push('商品可售状态（西柚 MCP 的 get_asin_info 不返回该字段）');
  return { own: own || null, missing: missing };
}

function analyzeChange(s, g, change, role, ownSnap, compSnap, prevSnap) {
  const availability = ownDataAvailability(s, g);
  const ownPrice = ownSnap ? n(ownSnap.price) : null;
  const ownToHand = ownSnap ? n(ownSnap.toHand) : null;
  const compPrice = compSnap ? n(compSnap.price) : null;
  const compToHand = compSnap ? n(compSnap.toHand) : null;
  const compName = compSnap ? (compSnap.title || compSnap.asin) : (change.asin || '竞品');
  const currency = 'JPY';
  const observed = [];
  const computed = [];
  const inferred = [];

  observed.push((role === 'own' ? '自家商品 ' : '竞品 ') + (compSnap ? compSnap.asin : '') + '：' + change.text);
  observed.push('对比基准为同站点上一次有效快照（采集时间 ' + (prevSnap ? prevSnap.collectedAt : '—') + '），来源 ' + (compSnap ? compSnap.source : 'xydc-mcp') + '。');

  let risk = 'info';
  const suggestions = [];
  const watch = [];
  const agents = [];

  if (role === 'own') {
    // 自家商品变化：仅记录事实，不做「竞品影响」判断
    risk = 'info';
    suggestions.push('这是自家商品的变化记录，建议核对是否为后台运营动作；确认后可在提醒记录中标记已处理。');
    watch.push('自家售价、会员价、Coupon 与 Deal 的实际生效时间');
    return finishImpact({ change: change, role: role, risk: risk, observed: observed, computed: computed,
      inferred: ['自家商品变化可能来自后台调价/促销设置，也可能来自平台活动，当前无操作日志可核对，暂不作因果判断。'],
      suggestions: suggestions, watch: watch, agents: agents, missing: availability.missing,
      ownProduct: g.ownAsin, competitor: null, ownPrice: ownPrice, ownToHand: ownToHand, compToHand: compToHand, currency: currency });
  }

  // 价格/促销类变化才用价差决定风险与跟价建议；关键词、Listing、BSR 等变化只把价差作为背景数据，不喧宾夺主
  const priceRelated = ['price', 'member', 'coupon', 'deal'].indexOf(change.key) >= 0;
  if (ownToHand !== null && compToHand !== null) {
    const gap = U.round(compToHand - ownToHand, 2);
    const gapPct = ownToHand ? U.round(gap / ownToHand * 100, 1) : null;
    computed.push('自家参考到手价 ' + money(ownToHand, currency) + '，竞品参考到手价 ' + money(compToHand, currency) + '，价差 ' +
      (gap > 0 ? '+' : '') + money(gap, currency) + (gapPct === null ? '' : '（' + (gapPct > 0 ? '+' : '') + gapPct + '%）') + '。');
    if (gap < 0 && priceRelated) {
      // 竞品更便宜
      risk = Math.abs(gapPct) >= 3 ? 'high' : 'medium';
      inferred.push('竞品参考到手价低于自家产品，可能削弱价格竞争力；但双方到手价是否可直接比较，取决于会员价/Coupon 叠加规则，当前未验证。');
      suggestions.push('先确认竞品 Coupon 与会员价的叠加规则和活动结束时间，再判断是否需要跟进促销。');
      suggestions.push('结合自家毛利与转化率测算 3%–5% 优惠券的利润空间，不要仅因竞品降价直接跟价。');
    } else if (priceRelated) {
      risk = 'low';
      inferred.push('即使竞品降价，其参考到手价仍不低于自家产品，短期价格竞争力影响有限；仍需观察流量与转化。');
    }
    if (priceRelated) {
      watch.push('双方到手价与活动结束时间');
      agents.push('profit');
    }
  } else if (change.key === 'price' || change.key === 'member' || change.key === 'coupon' || change.key === 'deal') {
    risk = 'medium';
    computed.push('自家产品缺少可比较的价格/促销字段（' + (ownSnap ? '最近快照 ' + (ownSnap.collectedAt || '') : '尚无自家快照') + '），无法计算价差。');
    inferred.push('竞品价格或促销发生变化，可能影响该价格带的竞争强度，但因缺少自家可比较数据，不能判断对自家转化的实际影响。');
    suggestions.push('先在监控组中执行一次自家产品的真实采集，补齐价格与促销快照后再评估价差。');
    watch.push('自家价格与促销字段、竞品活动结束时间');
  }

  if (change.key === 'mainImage' || change.key === 'title' || change.key === 'bullets') {
    risk = risk === 'high' ? 'high' : 'medium';
    inferred.push('竞品调整了 Listing 内容，可能在强化某些卖点或测试新的表达方式；Listing 修改与销量变化之间没有已证实的因果关系。');
    suggestions.push('对比竞品新旧内容，提炼其强化了哪些卖点，检查自家主图/五点是否覆盖同样的购买理由。');
    suggestions.push('如需系统诊断，可创建 Listing 助手诊断任务，对自家 ASIN 做一次完整诊断。');
    agents.push('listing');
    watch.push('竞品后续评论数量与评分变化、自家同关键词排名');
  }
  if (change.key === 'keyword') {
    risk = 'medium';
    inferred.push('核心关键词排名变化可能改变该词的曝光分配；排名提升不等于销量提升，需结合流量与转化数据验证。');
    suggestions.push('检查该关键词下自家自然排名与广告排名，必要时由广告优化师评估竞价与预算。');
    agents.push('keyword', 'ads');
    watch.push('该关键词下自家自然排名、广告排名与流量占比');
  }
  if (change.key === 'bsr') {
    risk = change.delta < 0 ? 'medium' : 'low';
    inferred.push('BSR 变化反映类目销售排名波动，可能受促销、季节或类目整体变化影响，不能单独归因于竞品动作。');
    suggestions.push('结合竞品促销状态与类目大盘变化一起看，避免仅凭 BSR 单点波动做决策。');
    watch.push('连续 3–7 天 BSR 与价格变化');
  }
  if (change.key === 'rating') {
    risk = change.delta <= -0.3 ? 'high' : 'medium';
    inferred.push('竞品评分下降可能反映产品或服务问题，对自家是相对机会；但评分样本与评论内容明细未接入，无法确认具体原因。');
    suggestions.push('关注竞品新增差评主题（需评论明细数据源），评估自家是否可在 Listing 中强化对应信任点。');
    agents.push('service');
    watch.push('竞品评分与新增评论数量');
  }
  if (change.key === 'deal' || change.key === 'coupon') {
    if (risk === 'info' || risk === 'low') risk = 'medium';
    suggestions.push('记录活动起止时间，活动结束后再采集一次，确认价格是否恢复，避免把短期促销当成长期定价。');
  }
  if (change.key === 'price') {
    agents.push('ops');
  }
  if (risk === 'high') agents.push('chief');
  const uniqAgents = Array.from(new Set(agents));

  return finishImpact({ change: change, role: role, risk: risk, observed: observed, computed: computed, inferred: inferred,
    suggestions: suggestions.length ? suggestions : ['保持观察，暂不需要立即调整价格或促销。'],
    watch: watch.length ? watch : ['竞品价格与促销状态', '自家流量与转化率'],
    agents: uniqAgents, missing: availability.missing,
    ownProduct: g.ownAsin, competitor: compSnap ? compSnap.asin : null,
    ownPrice: ownPrice, ownToHand: ownToHand, compToHand: compToHand, currency: currency });
}

function finishImpact(o) {
  const riskLabel = { high: '高风险', medium: '中风险', low: '低风险', opportunity: '潜在机会', info: '普通信息' }[o.risk] || '普通信息';
  return {
    risk: o.risk, riskLabel: riskLabel,
    observed: o.observed, computed: o.computed, inferred: o.inferred,
    suggestions: o.suggestions, watch: o.watch, agents: (o.agents || []).map(function (k) { return { key: k, name: AGENT_LABEL[k] || k }; }),
    missing: o.missing,
    ownProduct: o.ownProduct, competitor: o.competitor,
    ownPrice: o.ownPrice, ownToHand: o.ownToHand, compToHand: o.compToHand, currency: o.currency,
    disclaimer: '「观察到的事实」来自西柚 MCP 真实返回；「计算结果」为基于真实价格的算术推导；「推测」为可能性判断，不是结论。' +
      '缺少自家销量、转化率与广告数据时，只分析潜在竞争影响，不断言自家销量已经受到影响。相关不等于因果。',
    at: U.now()
  };
}

/* ---------------- 消息卡片（飞书格式，由真实事件动态生成） ---------------- */
function buildCard(s, g, event) {
  // 卡片必须锚定「事件当时」的快照：否则会把事件之后的价格/券变化串进来，与幅度、价差自相矛盾
  const evSnap = event.snapshotId ? arr(s.monitorSnapshots).find(function (x) { return x.id === event.snapshotId; }) : null;
  const compSnap = evSnap || (event.competitor ? latestSnapshot(s, event.competitor, g.site) : null);
  const ownSnap = latestSnapshot(s, g.ownAsin, g.site, event.at) || latestSnapshot(s, g.ownAsin, g.site) || null;
  const impact = event.impact || {};
  const change = event.change || {};
  const isTest = event.dataSource === 'TEST-SIM' || /^TEST-SIM/.test(String(event.source || '')) ||
    g.env === 'TEST' || /^【TEST】/.test(String(g.name || ''));
  const tag = isTest ? '【测试提醒】' : '';
  const lines = [];
  lines.push(tag + (event.label || '变化') + '｜' + (g.site ? 'Amazon ' + siteName(g.site) : ''));
  lines.push('你的产品 ' + (ownSnap && ownSnap.title ? short(ownSnap.title, 32) : g.ownAsin) +
    ' 的竞品 ' + (compSnap && compSnap.title ? short(compSnap.title, 26) : event.competitor || '—') + ' 出现' + (event.label || '变化') + '。');
  lines.push('监控组：' + g.name + '；变化时间：' + (event.at ? String(event.at).replace('T', ' ').slice(0, 16) : '—') + '。');
  if (isTest) lines.push('数据说明：本条为验收测试数据（来源 ' + (event.dataSource || event.source || 'TEST-SIM') + '），不是真实市场变化。');

  const sections = [];
  sections.push({ title: '一、竞品变化', items: [
    '竞品：' + (compSnap && compSnap.title ? short(compSnap.title, 40) : (event.competitor || '—')) + '（' + (event.competitor || '—') + '）',
    '原值：' + (change.before === undefined ? '—' : change.before),
    '当前值：' + (change.after === undefined ? '—' : change.after)
  ].concat(change.pct !== undefined && change.pct !== null ? ['变化幅度：' + (change.pct > 0 ? '+' : '') + change.pct + '%'] : [])
    .concat(compSnap ? ['当前参考到手价：' + money(compSnap.toHand, 'JPY') + '（' + (compSnap.toHandNote || '') + '）'] : []) });

  sections.push({ title: '二、与自家产品对照', items: [
    '自家产品：' + (ownSnap && ownSnap.title ? short(ownSnap.title, 40) : g.ownAsin) + '（' + g.ownAsin + '）',
    '自家产品当前售价：' + (ownSnap ? money(ownSnap.price, 'JPY') : '未采集'),
    '竞品参考到手价：' + (compSnap ? money(compSnap.toHand, 'JPY') : '未采集'),
    impact.computed && impact.computed.length ? impact.computed[0] : '自家与竞品的可比较价格字段不完整，暂不能计算价差。'
  ] });

  sections.push({ title: '三、对自家产品的潜在影响', items: [
    (impact.inferred && impact.inferred[0]) || '暂无可用于判断的影响结论。'
  ].concat(arr(impact.inferred).slice(1, 3)) });

  sections.push({ title: '四、风险等级', items: [
    '风险等级：' + (impact.riskLabel || '普通信息') + (impact.riskText ? '（' + impact.riskText + '）' : '')
  ] });

  sections.push({ title: '五、判断依据', items: arr(impact.observed).slice(0, 3).map(function (x, i) {
    return (i + 1) + '. ' + x;
  }).concat(arr(impact.missing).slice(0, 2).map(function (m) { return '缺失数据（未据此下结论）：' + m; })) });

  sections.push({ title: '六、运营建议', items: arr(impact.suggestions).slice(0, 4).map(function (x, i) { return (i + 1) + '. ' + x; }) });

  sections.push({ title: '七、观察指标', items: (arr(impact.watch).length ? arr(impact.watch) : ['暂无']).slice(0, 4) });

  sections.push({ title: '八、协同助手', items: (arr(impact.agents).length ? arr(impact.agents) : []).map(function (a) {
    return (a.name || a.key) + '（可直接创建分析任务）';
  }).concat(arr(impact.agents).length ? [] : ['暂无匹配的协同助手']) });

  return {
    agent: 'asin竞品监控助手',
    title: tag + 'asin竞品监控助手｜重点竞争变化提醒',
    groupId: g.id, groupName: g.name, eventId: event.id,
    site: g.site, siteName: siteName(g.site),
    headline: tag + (event.label || '竞争变化') + ' · ' + (event.competitor || g.ownAsin),
    summary: lines.join('\n'),
    sections: sections,
    actions: ['查看竞品详情', '查看历史变化', '创建分析任务', '标记已处理', '暂时忽略提醒'],
    generatedAt: U.now(),
    test: isTest,
    dataSource: isTest ? 'TEST-SIM（验收模拟，非真实市场变化）' : 'xydc-mcp（真实采集）',
    riskLabel: impact.riskLabel || '普通信息'
  };
}

/* ---------------- 采集（真实调用，失败不生成事件） ---------------- */
async function collect(p) {
  const s = store.load();
  const g = groupById(s, p && p.id);
  if (!g) return { ok: false, error: '监控组不存在' };
  if (g.enabled === false) return { ok: false, error: '该监控组已暂停，请先恢复后再执行' };

  const level = ['basic', 'price', 'deep'].indexOf(p.level) >= 0 ? p.level : 'price';
  const rels = relationsOf(s, g.id).filter(function (r) { return r.enabled !== false; });
  if (!rels.length) return { ok: false, error: '该监控组还没有竞品，请先添加竞品 ASIN' };
  if (!g.ownAsin) return { ok: false, error: '该监控组还没有自家产品 ASIN' };

  // 验收环境：TEST 组的 auto 脚本按步执行（第 1 步建基线、第 2 步制造变化、第 3 步重复无变化）
  if (ACCEPTANCE_MODE && (g.env === 'TEST' || /^【TEST】/.test(String(g.name || ''))) && arr(g.testScript).length) {
    return runTestScriptStep(g, p);
  }

  const startedAt = U.now();
  const run = { id: U.id('mrun'), groupId: g.id, level: level, startedAt: startedAt, finishedAt: null,
    ok: false, credits: 0, reused: 0, errors: [], changes: 0, events: 0, notifications: 0, source: 'xydc-mcp' };
  const targets = [{ asin: g.ownAsin, role: 'own' }].concat(rels.map(function (r) { return { asin: r.asin, role: 'competitor' }; }));
  const results = [];

  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    let r;
    try { r = await collector.collectAsin(s, t.asin, g.site, level, !!p.force); }
    catch (e) { r = { ok: false, error: e.message, credits: 0 }; }
    run.credits += r.credits || 0;
    if (r.reused) run.reused++;
    if (!r.ok) { run.errors.push(t.asin + '：' + (r.error || (r.errors || []).join('；') || '采集失败')); results.push({ asin: t.asin, role: t.role, ok: false }); continue; }

    const profile = competitorProfile(s, t.asin, g.site);
    if (!profile) { run.errors.push(t.asin + '：采集返回但未生成商品档案'); results.push({ asin: t.asin, role: t.role, ok: false }); continue; }

    const collectedAt = U.now();
    const prev = latestSnapshot(s, t.asin, g.site, collectedAt);
    const snap = buildSnapshotFromProfile(profile, g.id, t.role, collectedAt);

    // 价格/促销历史（同日覆盖，不删历史）
    pushPriceHistory(s, g.id, snap);
    pushPromotionHistory(s, g.id, snap);
    pushListingSnapshot(s, g.id, snap);

    s.monitorSnapshots.push(snap);
    if (s.monitorSnapshots.length > 6000) s.monitorSnapshots = s.monitorSnapshots.slice(-6000);

    const changes = diffSnapshots(prev, snap);
    snap.changeCount = changes.length;
    results.push({ asin: t.asin, role: t.role, ok: true, changes: changes.length, reused: !!r.reused, credits: r.credits || 0 });

    changes.forEach(function (change) {
      run.changes++;
      const out = applyChange(s, g, t.role, t.asin, change, snap, prev);
      if (out && out.triggered) { run.events++; run.notifications++; }
    });
  }

  run.finishedAt = U.now();
  run.ok = run.errors.length === 0 || results.some(function (x) { return x.ok; });
  s.monitorRuns.unshift(run);
  if (s.monitorRuns.length > 300) s.monitorRuns = s.monitorRuns.slice(0, 300);

  g.lastRunAt = run.finishedAt;
  g.lastStatus = run.ok ? (run.errors.length ? 'partial' : 'ok') : 'failed';
  g.lastRunId = run.id;
  g.updatedAt = run.finishedAt;
  store.save(s);

  return { ok: run.ok, run: run, results: results,
    summary: '采集 ' + targets.length + ' 个 ASIN，成功 ' + results.filter(function (x) { return x.ok; }).length +
      ' 个，变化 ' + run.changes + ' 项，触发提醒 ' + run.events + ' 项，消耗 ' + run.credits + ' credits' +
      (run.reused ? '（' + run.reused + ' 个 ASIN 复用 30 分钟内缓存）' : '') + '。',
    warning: run.errors.length ? run.errors.join('\n') : null };
}

/* 单条变化的统一处理：规则匹配 → 去重 → 影响分析 → 事件 → 通知卡片
   采集（价格/Listing）与关键词排名变化共用同一条管线，避免两条链路行为不一致。 */
/* 审计留痕：Agent/Skill 真实执行链（哪个子 Skill 识别、哪个子 Skill 分析、审核结果、模型调用）
   独立记录在事件上，页面「审核记录」与报告据此展示，不靠前端假造。 */
const SKILL_OF = {
  price: ['competitor-price-monitor'],
  member: ['competitor-promotion-monitor'],
  coupon: ['competitor-promotion-monitor'],
  deal: ['competitor-promotion-monitor'],
  title: ['listing-change-detection'],
  bullets: ['listing-change-detection'],
  mainImage: ['listing-change-detection'],
  images: ['listing-change-detection'],
  keyword: ['keyword-rank-monitor'],
  bsr: ['competitor-data-collection'],
  stars: ['review-voc-analysis'],
  ratings: ['review-voc-analysis'],
  availability: ['competitor-data-collection']
};
function auditChain(change) {
  return ['amazon-competitive-market-monitor'].concat(SKILL_OF[change && change.key] || ['competitor-data-collection']);
}
function persistReview(ev) {
  try {
    const skills = require('./monitor-skills'); // 延迟 require：避免与 monitor-skills 的循环依赖
    const r = skills.review({ eventId: ev.id });
    const checks = arr(r && r.checks);
    ev.audit = Object.assign({}, ev.audit || {}, {
      chain: arr(ev.audit && ev.audit.chain).length ? ev.audit.chain : auditChain(ev.change),
      analysisSkill: (ev.audit && ev.audit.analysisSkill) || 'competitive-impact-analysis',
      reviewSkill: 'monitoring-quality-review',
      dispatchSkill: 'monitoring-alert-dispatch',
      review: {
        skill: 'monitoring-quality-review',
        checks: checks.length,
        passed: checks.filter(function (c) { return c.pass; }).length,
        failed: checks.filter(function (c) { return !c.pass; }).map(function (c) { return c.name + '：' + c.detail; }),
        blocking: arr(r && r.blocking),
        ok: !!(r && r.ok) && !arr(r && r.blocking).length,
        at: U.now()
      }
    });
    return ev.audit.review;
  } catch (e) {
    ev.audit = Object.assign({}, ev.audit || {}, { review: { ok: false, error: e.message, at: U.now() } });
    return ev.audit.review;
  }
}

function applyChange(s, g, role, asin, change, snap, prevSnap) {
  const rules = rulesOf(s, g.id);
  const rule = rules.find(function (x) { return x.metric === change.key && x.enabled !== false; }) || null;
  const matched = rule ? ruleMatches(rule, change, role) : false;
  if (!matched) {
    // 未达到提醒阈值的变化也留痕（标为「未触发提醒」），便于回看趋势
    const ev0 = makeEvent(g, role, change, snap, prevSnap, null, false);
    s.monitorEvents.push(ev0);
    return { event: ev0, triggered: false };
  }
  if (duplicateEvent(s, g.id, asin, change)) return { event: null, triggered: false, duplicated: true };
  const impact = analyzeChange(s, g, change, role, latestSnapshot(s, g.ownAsin, g.site), snap, prevSnap);
  const ev = makeEvent(g, role, change, snap, prevSnap, rule, true);
  ev.impact = impact;
  ev.risk = impact.risk;
  ev.riskLabel = impact.riskLabel;
  if (snap && snap.env) ev.env = snap.env;
  s.monitorEvents.push(ev);
  s.monitorImpact.push({ id: U.id('mimp'), eventId: ev.id, groupId: g.id, data: impact, at: impact.at });
  if (impact.risk === 'high' || impact.risk === 'medium') ev.needAction = true;

  // 通知：站内立即生成；办公软件需要用户明确推送（未连接时不会假发送）
  const channel = (g.notify && g.notify.channel) || 'feishu';
  const card = buildCard(s, g, ev);
  const note = { id: U.id('mnote'), groupId: g.id, eventId: ev.id, channel: channel,
    target: (g.notify && g.notify.target) || '', card: card,
    status: channel === 'inapp' ? '已送达（工作台站内）' : '待推送',
    at: U.now(), sentAt: channel === 'inapp' ? U.now() : null, error: null, sample: false };
  if (snap && snap.env) { note.env = snap.env; }
  s.monitorNotifications.push(note);
  ev.notificationId = note.id;
  ev.audit = Object.assign({}, ev.audit || {}, {
    chain: auditChain(change),
    analysisSkill: 'competitive-impact-analysis',
    reviewSkill: 'monitoring-quality-review',
    dispatchSkill: 'monitoring-alert-dispatch',
    at: U.now()
  });
  return { event: ev, note: note, triggered: true };
}

function makeEvent(g, role, change, snap, prev, rule, triggered) {
  return {
    id: U.id('mevt'), groupId: g.id, groupName: g.name, ownAsin: g.ownAsin, site: g.site,
    competitor: role === 'own' ? null : snap.asin, role: role,
    type: change.key, label: change.label, change: change,
    snapshotId: snap.id, prevSnapshotId: prev ? prev.id : null,
    dataSource: snap.source, at: snap.collectedAt,
    ruleId: rule ? rule.id : null, ruleMetric: rule ? rule.metric : change.key,
    triggered: !!triggered, status: '待处理', needAction: false, risk: 'info', riskLabel: '普通信息',
    // 来源跟快照一致：TEST-SIM 不会被写成 xydc-mcp，避免把模拟数据说成真实采集
    source: (snap && snap.source) || 'xydc-mcp'
  };
}

function duplicateEvent(s, groupId, asin, change) {
  return arr(s.monitorEvents).some(function (e) {
    return e.groupId === groupId && e.competitor === asin && e.type === change.key &&
      String(e.change && e.change.after) === String(change.after) &&
      Date.now() - new Date(e.at).getTime() < 24 * 3600 * 1000;
  });
}

function pushPriceHistory(s, groupId, snap) {
  if (n(snap.price) === null) return;
  const day = localDay(snap.collectedAt);
  const row = { groupId: groupId, asin: snap.asin, site: snap.site, role: snap.role, date: day,
    price: n(snap.price), memberPrice: n(snap.memberPrice), toHand: n(snap.toHand),
    couponText: snap.couponText || null, deal: snap.deal || null, at: snap.collectedAt, source: snap.source };
  const i = arr(s.monitorPriceHistory).findIndex(function (x) {
    return x.groupId === groupId && x.asin === snap.asin && x.date === day;
  });
  if (i >= 0) s.monitorPriceHistory[i] = row; else s.monitorPriceHistory.push(row);
  if (s.monitorPriceHistory.length > 8000) s.monitorPriceHistory = s.monitorPriceHistory.slice(-8000);
}

function pushPromotionHistory(s, groupId, snap) {
  const has = (snap.coupons && snap.coupons.length) || snap.deal || n(snap.memberPrice) !== null;
  if (!has) return;
  const i = arr(s.monitorPromotionHistory).findIndex(function (x) {
    return x.groupId === groupId && x.asin === snap.asin && x.at === snap.collectedAt;
  });
  if (i >= 0) return;
  s.monitorPromotionHistory.push({ id: U.id('mprom'), groupId: groupId, asin: snap.asin, site: snap.site,
    couponText: snap.couponText || null, memberPrice: n(snap.memberPrice), deal: snap.deal || null,
    toHand: n(snap.toHand), at: snap.collectedAt, source: snap.source });
  if (s.monitorPromotionHistory.length > 4000) s.monitorPromotionHistory = s.monitorPromotionHistory.slice(-4000);
}

function pushListingSnapshot(s, groupId, snap) {
  if (!snap.title && !snap.image) return;
  const prev = arr(s.monitorListingSnapshots).filter(function (x) { return x.asin === snap.asin && x.site === snap.site; })
    .sort(function (a, b) { return String(b.capturedAt).localeCompare(String(a.capturedAt)); })[0];
  if (prev && prev.title === snap.title && prev.image === snap.image &&
    arr(prev.bullets).join('\n') === arr(snap.bullets).join('\n')) return;
  s.monitorListingSnapshots.push({ id: U.id('mls'), groupId: groupId, asin: snap.asin, site: snap.site,
    title: snap.title, bullets: arr(snap.bullets), image: snap.image, capturedAt: snap.collectedAt,
    source: snap.source });
  if (s.monitorListingSnapshots.length > 3000) s.monitorListingSnapshots = s.monitorListingSnapshots.slice(-3000);
}

/* ---------------- 关键词排名采集（显式触发，避免无谓消耗积分） ---------------- */
async function collectKeywords(p) {
  const s = store.load();
  const g = groupById(s, p && p.id);
  if (!g) return { ok: false, error: '监控组不存在' };
  const kws = keywordsOf(s, g.id);
  if (!kws.length) return { ok: false, error: '该监控组还没有监控关键词' };
  const asins = [g.ownAsin].concat(relationsOf(s, g.id).map(function (r) { return r.asin; })).filter(Boolean);
  const targets = asins.slice(0, 5);
  const at = U.now();
  let credits = 0;
  const errors = [];
  const rows = [];
  let evCount = 0, noteCount = 0;
  // 上一次已有的排名：用于比较相邻两次采集（排名数字越小越靠前）
  const prevRank = {};
  arr(s.monitorKeywordRanks).filter(function (x) { return x.groupId === g.id; }).forEach(function (x) {
    const k = x.keywordId + '|' + x.asin;
    if (!prevRank[k] || String(x.at) > String(prevRank[k].at)) prevRank[k] = x;
  });
  for (let i = 0; i < targets.length; i++) {
    const asin = targets[i];
    const r = await collector.safeCall(s, 'get_asin_keywords', { asin: asin, country: g.site, page: 1, page_size: 50 }, asin, g.site, 'keyword');
    credits += r.credits || 0;
    if (!r.ok) { errors.push(asin + '：' + r.error); continue; }
    const list = (r.data && r.data.list) || [];
    const byTerm = {};
    list.forEach(function (k) {
      const t = (k.trafficSummary && k.trafficSummary.traffic) || {};
      const ranks = arr(k.ranks);
      // 西柚 ranks[] 的 position：or=自然搜索位（带 totalRank 具体位次）、sp=SP广告位、sb/sbv=品牌位、
      // sor=自然位出现但未返回具体位次。只有带 totalRank 的才算「有排名」。
      const or = ranks.find(function (x) { return x.position === 'or'; }) || null;
      const sor = ranks.find(function (x) { return x.position === 'sor'; }) || null;
      const sp = ranks.find(function (x) { return x.position === 'sp'; }) || null;
      const sb = ranks.find(function (x) { return x.position === 'sb' || x.position === 'sbv'; }) || null;
      byTerm[String(k.searchTerm || '').toLowerCase()] = {
        organic: or ? n(or.totalRank) : null,
        organicPage: or ? n(or.page) : (sor ? n(sor.page) : null),
        organicSeen: !!(or || sor),
        ad: sp ? n(sp.totalRank) : null,
        adPage: sp ? n(sp.page) : null,
        sb: sb ? n(sb.totalRank) : null,
        seen: ranks.length > 0,
        positions: ranks.map(function (x) { return x.position; }),
        traffic: n(t.total)
      };
    });
    kws.forEach(function (kw) {
      const hit = byTerm[String(kw.term).toLowerCase()];
      const hasRank = !!(hit && (hit.organic !== null || hit.ad !== null));
      const row = { id: U.id('mkr'), groupId: g.id, keywordId: kw.id, term: kw.term, asin: asin, site: g.site,
        organic: hit ? hit.organic : null,
        organicPage: hit ? hit.organicPage : null,
        ad: hit ? hit.ad : null,
        adPage: hit ? hit.adPage : null,
        sb: hit ? hit.sb : null,
        positions: hit ? hit.positions : [],
        rank: hit ? (hit.organic !== null ? hit.organic : hit.ad) : null,
        traffic: hit ? hit.traffic : null,
        status: !hit ? 'not_in_top50' : (hasRank ? 'ranked' : 'found_no_rank'),
        at: at, source: 'xydc-mcp:get_asin_keywords' };
      s.monitorKeywordRanks.push(row);
      rows.push(row);
      // 竞品关键词排名变化 → 与价格/Listing 变化走同一条提醒管线（自家排名变化只记录不告警）
      const prevRow = prevRank[kw.id + '|' + asin];
      if (prevRow && asin !== g.ownAsin && prevRow.organic !== null && row.organic !== null && prevRow.organic !== row.organic) {
        const delta = prevRow.organic - row.organic; // 正数=排名上升（数字变小）
        const change = {
          key: 'keyword', label: '关键词排名',
          before: '#' + prevRow.organic, after: '#' + row.organic,
          delta: delta, pct: null, term: row.term,
          text: '「' + row.term + '」自然排名由 #' + prevRow.organic + ' 变为 #' + row.organic +
            '（' + (delta > 0 ? '上升' : '下降') + ' ' + Math.abs(delta) + ' 位）'
        };
        const snap = Object.assign({}, latestSnapshot(s, asin, g.site) || { asin: asin, site: g.site, source: 'xydc-mcp' },
          { collectedAt: at, role: 'competitor' });
        const out = applyChange(s, g, 'competitor', asin, change, snap, { collectedAt: prevRow.at });
        if (out && out.triggered) { evCount++; noteCount++; }
      }
    });
  }
  if (s.monitorKeywordRanks.length > 12000) s.monitorKeywordRanks = s.monitorKeywordRanks.slice(-12000);
  s.monitorRuns.unshift({ id: U.id('mrun'), groupId: g.id, level: 'keyword', startedAt: at, finishedAt: U.now(),
    ok: !errors.length, credits: credits, reused: 0, errors: errors, changes: evCount, events: evCount,
    notifications: noteCount, source: 'xydc-mcp:get_asin_keywords' });
  store.save(s);
  return { ok: !errors.length, rows: rows.length, credits: credits, errors: errors, events: evCount,
    note: errors.length ? '部分 ASIN 关键词采集失败：' + errors.join('；')
      : '关键词排名来自 get_asin_keywords 真实返回：or=自然搜索位（带位次）、sor=自然位出现但未返回位次、sp=SP广告位、sb/sbv=品牌广告位；接口只返回出现过展示的搜索词，未返回的搜索词记「未进入采集范围」。排名变化达到规则阈值（默认 10 位）会生成提醒。' };
}

/* ---------------- 监控组详情 ---------------- */
function groupDetail(p) {
  const s = store.load();
  const g = groupById(s, p && p.id);
  if (!g) return { ok: false, error: '监控组不存在' };
  const rels = relationsOf(s, g.id);
  const ownSnap = latestSnapshot(s, g.ownAsin, g.site);
  const ownProfile = competitorProfile(s, g.ownAsin, g.site);
  const ownProduct = arr(s.products).find(function (x) { return x.asin === g.ownAsin && x.site === g.site; });

  const own = {
    asin: g.ownAsin, site: g.site, siteName: siteName(g.site),
    sku: g.ownSku || (ownProduct && ownProduct.sku) || '',
    title: (ownSnap && ownSnap.title) || (ownProfile && ownProfile.title) || (ownProduct && ownProduct.titleSnapshot) || '未采集到标题',
    image: (ownSnap && ownSnap.image) || (ownProfile && ownProfile.image) || '',
    brand: (ownSnap && ownSnap.brand) || (ownProfile && ownProfile.brand) || '',
    price: ownSnap ? n(ownSnap.price) : (ownProduct ? n(ownProduct.lastPrice) : null),
    bsr: ownSnap ? n(ownSnap.bsr) : (ownProduct && ownProduct.lastBsr ? n(ownProduct.lastBsr.rank) : null),
    stars: ownSnap ? n(ownSnap.stars) : (ownProduct ? n(ownProduct.lastStars) : null),
    ratings: ownSnap ? n(ownSnap.ratings) : (ownProduct ? n(ownProduct.lastRatings) : null),
    collectedAt: ownSnap ? ownSnap.collectedAt : (ownProduct && ownProduct.lastSuccessAt) || null,
    currency: 'JPY',
    toHand: ownSnap ? n(ownSnap.toHand) : null,
    dataStatus: ownSnap ? ownSnap.dataStatus : (ownProduct ? 'baseline' : 'missing'),
    missing: ownSnap ? [] : ['尚未执行采集：价格/BSR/评分来自企业产品库最近成功记录，Listing 与促销字段未采集']
  };

  const competitors = rels.map(function (r) {
    const snap = latestSnapshot(s, r.asin, g.site);
    const prof = competitorProfile(s, r.asin, g.site);
    const evs = eventsOf(s, g.id).filter(function (e) { return e.competitor === r.asin; });
    return {
      asin: r.asin, site: g.site, type: r.type || '核心竞品', label: r.label || '',
      title: (snap && snap.title) || (prof && prof.title) || '未采集到标题',
      image: (snap && snap.image) || (prof && prof.image) || '',
      brand: (snap && snap.brand) || (prof && prof.brand) || '',
      price: snap ? n(snap.price) : (prof ? n(prof.price) : null),
      memberPrice: snap ? n(snap.memberPrice) : null,
      couponText: snap ? (snap.couponText || '') : '',
      deal: snap ? (snap.deal || '') : '',
      toHand: snap ? n(snap.toHand) : null,
      bsr: snap ? n(snap.bsr) : (prof && prof.bsr ? n(prof.bsr.rank) : null),
      stars: snap ? n(snap.stars) : (prof ? n(prof.stars) : null),
      ratings: snap ? n(snap.ratings) : (prof ? n(prof.ratings) : null),
      collectedAt: snap ? snap.collectedAt : (prof && prof.collectedAt) || null,
      url: (snap && snap.url) || (prof && prof.url) || '',
      bullets: snap ? arr(snap.bullets) : (prof ? arr(prof.bulletPoints) : []),
      dataStatus: snap ? snap.dataStatus : (prof ? 'baseline' : 'missing'),
      changes: evs.length, unread: evs.filter(function (e) { return e.status === '待处理'; }).length,
      enabled: r.enabled !== false
    };
  });

  const events = eventsOf(s, g.id).slice(0, 50);
  const rules = rulesOf(s, g.id);
  const notifications = notificationsOf(s, g.id).slice(0, 30);
  const runs = arr(s.monitorRuns).filter(function (x) { return x.groupId === g.id; }).slice(0, 20);

  return {
    ok: true,
    group: groupCard(s, g),
    own: own,
    competitors: competitors,
    matrix: buildMatrix(g, own, competitors, events),
    priceSeries: buildPriceSeries(s, g, rels),
    listing: buildListing(s, g, rels),
    keywords: buildKeywordView(s, g),
    voc: buildVoc(s, g, own, competitors),
    market: buildMarket(s, g, competitors),
    events: events,
    rules: rules,
    ruleTemplates: RULE_TEMPLATES,
    freqs: FREQS,
    notifications: notifications,
    latestCard: notifications.length ? notifications[0].card : (events.length ? buildCard(s, g, events[0]) : null),
    runs: runs,
    office: officeSummary(),
    missingSources: [
      '自家销量 / 转化率（Business Reports 未接入监控链路）',
      '广告花费 / ACOS / 广告排名（广告报表未接入）',
      '商品可售状态（get_asin_info 不返回该字段）',
      '评论明细文本（仅能取到评分与评论数量）',
      '类目新品榜（工具存在但参数与额度未验证，未接入自动发现）'
    ],
    note: '所有价格、促销、BSR、评分均为西柚 MCP 真实采集；未采集的字段显示「未采集」，采集失败显示「采集失败」，不显示为 0，也不推断为「无优惠」或「已下架」。'
  };
}

/* 对照矩阵：第一列指标，第二列自家，后面竞品 */
function buildMatrix(g, own, comps, events) {
  const changedMap = {};
  events.slice(0, 20).forEach(function (e) {
    if (e.status === '已忽略') return;
    changedMap[(e.competitor || e.ownAsin) + '|' + e.type] = e;
  });
  function cell(v, changed, status, extra) {
    return { value: v, changed: !!changed, status: status || 'verified', extra: extra || null };
  }
  const eq = function (asin, key) {
    return changedMap[asin + '|' + key] || null;
  };
  function row(key, label, valueFn, groupKey) {
    const cells = [valueFn(own, g.ownAsin, groupKey)];
    comps.forEach(function (c) { cells.push(valueFn(c, c.asin, groupKey)); });
    return { key: key, label: label, cells: cells };
  }
  const groups = [
    { title: '基础信息', rows: [
      row('image', '商品图片', function (x) { return cell(x.image || '', false, x.image ? 'verified' : 'missing', { image: x.image || '' }); }),
      row('title', '商品名称', function (x) { return cell(x.title || '未采集', !!eq(x.asin, 'title'), x.title ? 'verified' : 'missing', { short: true }); }),
      row('brand', '品牌', function (x) { return cell(x.brand || '未获取', false, x.brand ? 'verified' : 'unavailable'); }),
      row('asin', 'ASIN', function (x) { return cell(x.asin, false, 'verified', { asin: x.asin, url: x.url }); }),
      row('type', '竞品类型', function (x, asin) {
        if (asin === g.ownAsin) return cell('自家产品', false, 'verified');
        return cell(x.type || '—', false, 'verified');
      }),
      row('url', '商品链接', function (x) { return cell(x.url ? '打开链接' : '未获取', false, x.url ? 'verified' : 'unavailable', { asin: x.asin, url: x.url }); })
    ] },
    { title: '价格及促销', rows: [
      row('price', '当前售价', function (x, asin) { return cell(x.price === null ? '未采集' : money(x.price, 'JPY'), !!eq(asin, 'price'), x.price === null ? 'missing' : 'verified', { numeric: x.price }); }),
      row('member', '会员价', function (x, asin) { return cell(x.memberPrice === null || x.memberPrice === undefined ? '—' : money(x.memberPrice, 'JPY'), !!eq(asin, 'member'), x.memberPrice === null ? 'empty' : 'verified'); }),
      row('coupon', 'Coupon', function (x, asin) { return cell(x.couponText || '—', !!eq(asin, 'coupon'), x.couponText ? 'verified' : 'empty'); }),
      row('deal', 'Deal 活动', function (x, asin) {
        // 接口的 deal 是「活动价」数值，不是活动名称：按金额展示，避免出现裸数字
        const d = x.deal === null || x.deal === undefined || x.deal === '' ? null : x.deal;
        if (d === null) return cell('—', !!eq(asin, 'deal'), 'empty');
        const num = n(d);
        const label = num === null ? String(d) : ('Deal 价 ' + money(num, 'JPY') + (n(x.strikethrough) ? '（划线价 ' + money(x.strikethrough, 'JPY') + '）' : ''));
        return cell(label, !!eq(asin, 'deal'), 'verified');
      }),
      row('toHand', '参考到手价', function (x) {
        const short = x.toHandNote && x.toHandNote.length <= 24 ? x.toHandNote : '';
        return cell(x.toHand === null || x.toHand === undefined ? '—' : money(x.toHand, 'JPY'), false,
          x.toHand === null ? 'missing' : 'computed', short ? { note: short } : {});
      }),
      row('gap', '与自家价差', function (x, asin) {
        if (asin === g.ownAsin) return cell('—', false, 'info');
        if (x.toHand === null || own.toHand === null) return cell('无法计算', false, 'missing');
        const d = U.round(x.toHand - own.toHand, 2);
        return cell((d > 0 ? '+' : '') + money(d, 'JPY'), false, 'computed');
      })
    ] },
    { title: '销售表现', rows: [
      row('bsr', 'BSR', function (x, asin) { return cell(x.bsr === null ? '未采集' : '#' + x.bsr, !!eq(asin, 'bsr'), x.bsr === null ? 'missing' : 'verified'); }),
      row('bsrPct', 'BSR 变化', function (x, asin) { const e = eq(asin, 'bsr'); return cell(e && e.change.pct !== undefined ? (e.change.pct > 0 ? '+' : '') + e.change.pct + '%' : '—', !!e, e ? 'computed' : 'info'); }),
      row('ratings', '评论数量', function (x, asin) { return cell(x.ratings === null ? '未采集' : String(x.ratings), !!eq(asin, 'ratings'), x.ratings === null ? 'missing' : 'verified'); }),
      row('stars', '评分', function (x, asin) { return cell(x.stars === null ? '未采集' : String(x.stars), !!eq(asin, 'rating'), x.stars === null ? 'missing' : 'verified'); })
    ] },
    { title: 'Listing 表现', rows: [
      row('listing', 'Listing 最近变化', function (x, asin) {
        const e = events.find(function (y) { return y.competitor === asin && ['title', 'bullets', 'mainImage'].indexOf(y.type) >= 0; });
        return cell(e ? e.label + '（' + String(e.at).slice(0, 10) + '）' : '未发现变化', !!e, e ? 'verified' : 'info');
      })
    ] },
    { title: '商品状态', rows: [
      row('availability', '是否可售', function () { return cell('数据源未提供', false, 'unavailable', { note: 'get_asin_info 不返回库存/可售字段，不能据此判断下架或缺货' }); }),
      row('collectedAt', '最近采集时间', function (x) { return cell(x.collectedAt ? String(x.collectedAt).replace('T', ' ').slice(0, 16) : '未采集', false, x.collectedAt ? 'verified' : 'missing'); }),
      row('source', '数据来源', function () { return cell('西柚 MCP', false, 'verified'); })
    ] }
  ];
  return groups;
}

function buildPriceSeries(s, g, rels) {
  const asins = [{ asin: g.ownAsin, role: 'own' }].concat(rels.map(function (r) { return { asin: r.asin, role: 'competitor' }; }));
  const out = [];
  asins.forEach(function (a) {
    const rows = arr(s.monitorPriceHistory).filter(function (x) { return x.groupId === g.id && x.asin === a.asin; })
      .sort(function (x, y) { return x.date.localeCompare(y.date); });
    const points = rows.slice(-90).map(function (x) {
      return { date: x.date, price: x.price, toHand: x.toHand, memberPrice: x.memberPrice, couponText: x.couponText };
    });
    out.push({ asin: a.asin, role: a.role, points: points, source: 'xydc-mcp', count: points.length });
  });
  return { series: out, events: eventsOf(s, g.id).filter(function (e) {
    return ['price', 'member', 'coupon', 'deal'].indexOf(e.type) >= 0;
  }).slice(0, 20).map(function (e) { return { id: e.id, at: e.at, type: e.type, label: e.label, asin: e.competitor || g.ownAsin, text: e.change.text, risk: e.risk, riskLabel: e.riskLabel }; }) };
}

function buildListing(s, g, rels) {
  const asins = [{ asin: g.ownAsin, role: 'own' }].concat(rels.map(function (r) { return { asin: r.asin, role: 'competitor' }; }));
  return asins.map(function (a) {
    const versions = arr(s.monitorListingSnapshots).filter(function (x) { return x.asin === a.asin && x.site === g.site; })
      .sort(function (x, y) { return String(y.capturedAt).localeCompare(String(x.capturedAt)); }).slice(0, 10);
    const evs = eventsOf(s, g.id).filter(function (e) {
      return e.competitor === a.asin && ['title', 'bullets', 'mainImage'].indexOf(e.type) >= 0;
    });
    return { asin: a.asin, role: a.role, versions: versions, events: evs,
      hasSnapshot: versions.length > 0 };
  });
}

function buildKeywordView(s, g) {
  const kws = keywordsOf(s, g.id);
  const rels = relationsOf(s, g.id);
  const cols = [{ asin: g.ownAsin, role: 'own' }].concat(rels.map(function (r) { return { asin: r.asin, role: 'competitor' }; }));
  const rows = kws.map(function (kw) {
    const ranks = cols.map(function (c) {
      const all = arr(s.monitorKeywordRanks).filter(function (x) {
        return x.groupId === g.id && x.keywordId === kw.id && x.asin === c.asin;
      }).sort(function (x, y) { return String(x.at).localeCompare(String(y.at)); });
      const last = all.length ? all[all.length - 1] : null;
      const prev = all.length > 1 ? all[all.length - 2] : null;
      return {
        asin: c.asin, role: c.role,
        organic: last ? last.organic : null,
        ad: last ? (last.ad === undefined ? null : last.ad) : null,
        sb: last ? (last.sb === undefined ? null : last.sb) : null,
        positions: last ? arr(last.positions) : [],
        rank: last ? last.rank : null,
        traffic: last ? last.traffic : null,
        status: last ? last.status : 'not_collected',
        at: last ? last.at : null,
        delta: last && prev && last.organic !== null && prev.organic !== null ? last.organic - prev.organic : null
      };
    });
    return { id: kw.id, term: kw.term, core: !!kw.core, ranks: ranks,
      collectedAt: rowsAt(ranks) };
  });
  function rowsAt(ranks) {
    const at = ranks.map(function (r) { return r.at; }).filter(Boolean).sort();
    return at.length ? at[at.length - 1] : null;
  }
  return { rows: rows, cols: cols, collected: rows.some(function (r) { return r.collectedAt; }),
    note: '自然排名与 SP 广告排名均来自 get_asin_keywords（or=自然位、sp=SP 广告位、sb/sbv=品牌位）。「未进入采集范围」「自然位未返回具体位次」「未采集」三种状态分别标注，不用 0 代替。' };
}

function buildVoc(s, g, own, comps) {
  const series = arr(s.monitorPriceHistory); // 复用采集节奏，评分来自快照
  function stat(asin) {
    const snaps = snapshotsOf(s, asin, g.site);
    const withStars = snaps.filter(function (x) { return n(x.stars) !== null && n(x.ratings) !== null; });
    const first = withStars[0] || null;
    const last = withStars.length ? withStars[withStars.length - 1] : null;
    return {
      asin: asin,
      stars: last ? n(last.stars) : null,
      ratings: last ? n(last.ratings) : null,
      starDelta: first && last && first !== last ? U.round(n(last.stars) - n(first.stars), 2) : null,
      ratingDelta: first && last && first !== last ? n(last.ratings) - n(first.ratings) : null,
      at: last ? last.collectedAt : null,
      samples: withStars.length
    };
  }
  return { own: stat(g.ownAsin), competitors: comps.map(function (c) { return stat(c.asin); }),
    detailStatus: 'unavailable',
    note: '评论明细文本当前未接入数据源：页面只展示真实评分与评论数量及其变化，不生成评论内容、痛点或购买原因；需要评论明细时请在后续接入合法授权的评论数据源。' };
}

function buildMarket(s, g, comps) {
  const prices = comps.map(function (c) { return c.price; }).filter(function (x) { return x !== null; });
  const bands = {};
  prices.forEach(function (p) {
    const band = p < 3000 ? '3,000 以下' : p < 6000 ? '3,000–5,999' : p < 10000 ? '6,000–9,999' : '10,000 以上';
    bands[band] = (bands[band] || 0) + 1;
  });
  const brands = {};
  comps.forEach(function (c) { if (c.brand) brands[c.brand] = (brands[c.brand] || 0) + 1; });
  const cands = arr(s.monitorCandidates).filter(function (x) { return x.groupId === g.id && x.status === 'pending'; });
  return {
    priceBands: Object.keys(bands).map(function (k) { return { band: k, count: bands[k] }; }),
    brands: Object.keys(brands).map(function (k) { return { brand: k, count: brands[k] }; }),
    candidates: cands,
    newProductStatus: 'unsupported',
    note: '价格带与品牌格局由当前监控组的真实竞品价格计算；市场新品榜与潜在竞品自动发现未接入（类目榜单工具参数与额度未验证），需人工添加候选竞品。'
  };
}

/* ---------------- 规则 ---------------- */
function ensureRules(s, g) {
  s.monitorRules = arr(s.monitorRules);
  const exist = s.monitorRules.filter(function (r) { return r.groupId === g.id; });
  if (exist.length) return exist;
  RULE_TEMPLATES.forEach(function (t) {
    s.monitorRules.push({ id: U.id('mrule'), groupId: g.id, metric: t.key, metricLabel: t.metric, name: t.metric + ' · ' + t.condition,
      kind: t.kind, threshold: t.threshold, condition: t.condition, push: t.push, enabled: true,
      trackOwn: false, createTask: false, target: '', createdAt: U.now() });
  });
  return s.monitorRules.filter(function (r) { return r.groupId === g.id; });
}

function ruleSave(p) {
  const s = store.load();
  const g = groupById(s, p && p.groupId);
  if (!g) return { ok: false, error: '监控组不存在' };
  ensureRules(s, g);
  const id = p.id;
  const base = id ? arr(s.monitorRules).find(function (x) { return x.id === id; }) : null;
  if (id && !base) return { ok: false, error: '规则不存在' };
  const tpl = RULE_TEMPLATES.find(function (x) { return x.key === p.metric; }) || {};
  const row = Object.assign({}, base || { id: U.id('mrule'), groupId: g.id, createdAt: U.now() }, {
    metric: p.metric || (base && base.metric) || 'price',
    metricLabel: (tpl.metric || (base && base.metricLabel) || '监控指标'),
    name: String(p.name || (base && base.name) || ((tpl.metric || '监控指标') + ' · 自定义规则')).slice(0, 80),
    kind: p.kind || (base && base.kind) || tpl.kind || 'change',
    threshold: p.threshold === '' || p.threshold === undefined || p.threshold === null ? (base ? base.threshold : tpl.threshold) : Number(p.threshold),
    condition: String(p.condition || (base && base.condition) || tpl.condition || '').slice(0, 80),
    push: ['instant', 'daily', 'weekly', 'off'].indexOf(p.push) >= 0 ? p.push : (base ? base.push : 'instant'),
    enabled: p.enabled === undefined ? (base ? base.enabled !== false : true) : !!p.enabled,
    trackOwn: p.trackOwn === undefined ? !!(base && base.trackOwn) : !!p.trackOwn,
    createTask: p.createTask === undefined ? !!(base && base.createTask) : !!p.createTask,
    target: String(p.target || (base && base.target) || '').slice(0, 80),
    updatedAt: U.now()
  });
  const i = arr(s.monitorRules).findIndex(function (x) { return x.id === row.id; });
  if (i >= 0) s.monitorRules[i] = row; else s.monitorRules.push(row);
  store.save(s);
  return { ok: true, rule: row, rules: rulesOf(s, g.id) };
}

function ruleRemove(p) {
  const s = store.load();
  const i = arr(s.monitorRules).findIndex(function (x) { return x.id === (p && p.id); });
  if (i < 0) return { ok: false, error: '规则不存在' };
  const groupId = s.monitorRules[i].groupId;
  s.monitorRules.splice(i, 1);
  store.save(s);
  return { ok: true, rules: rulesOf(s, groupId) };
}

function ruleCopy(p) {
  const s = store.load();
  const from = groupById(s, p && p.groupId);
  const to = groupById(s, p && p.toGroupId);
  if (!from || !to) return { ok: false, error: '监控组不存在' };
  const rules = rulesOf(s, from.id);
  if (!rules.length) return { ok: false, error: '源监控组没有规则可复制' };
  const existing = rulesOf(s, to.id);
  let added = 0;
  rules.forEach(function (r) {
    if (existing.some(function (x) { return x.metric === r.metric; })) return;
    s.monitorRules.push(Object.assign({}, r, { id: U.id('mrule'), groupId: to.id, createdAt: U.now(), updatedAt: U.now() }));
    added++;
  });
  store.save(s);
  return { ok: true, added: added, skipped: rules.length - added };
}

/* ---------------- 事件状态 / 通知 ---------------- */
function eventUpdate(p) {
  const s = store.load();
  const e = arr(s.monitorEvents).find(function (x) { return x.id === (p && p.id); });
  if (!e) return { ok: false, error: '提醒记录不存在' };
  if (['待处理', '处理中', '已处理', '已忽略'].indexOf(p.status) >= 0) e.status = p.status;
  if (p.note !== undefined) e.note = String(p.note).slice(0, 500);
  e.updatedAt = U.now();
  if (p.status === '已处理' || p.status === '已忽略') {
    arr(s.monitorNotifications).forEach(function (n) {
      if (n.eventId === e.id) n.handled = p.status === '已处理' ? '已处理' : '已忽略';
    });
  }
  store.save(s);
  return { ok: true, event: e };
}

function officeSummary() {
  const st = officeConnect.status();
  const feishu = st.platforms.find(function (x) { return x.key === 'feishu'; }) || {};
  return { connected: !!feishu.connected, connectedCount: st.connectedCount || 0,
    note: st.note, platform: feishu.name || '飞书', webhook: feishu.webhook || '' };
}

/* 模型增强：把事件的真实事实交给大模型做「影响判断 + 建议」，模型只允许补充分析结论，
   事实字段（observed/computed）与缺失数据保持规则引擎产出的原样，避免模型编造经营数据。
   未配置模型时明确记录 called:false，不伪造调用与 Token。 */
async function modelEnrich(ev, g) {
  let llm;
  try { llm = require('./llm'); } catch (e) { llm = null; }
  const impact = ev.impact || {};
  const base = { called: false, provider: null, model: null, tokens: 0, ok: false, at: U.now(), error: '' };
  if (!llm) { base.error = '模型模块不可用'; ev.audit = Object.assign({}, ev.audit || {}, { model: base }); return base; }
  let st;
  try { st = llm.status(); } catch (e) { st = null; }
  if (!st || !st.text || !st.text.configured) {
    base.error = '未配置文本模型 API Key，影响分析由内置规则引擎生成';
    ev.audit = Object.assign({}, ev.audit || {}, { model: base });
    return base;
  }
  const ch = ev.change || {};
  const facts = [
    '站点：Amazon ' + siteName(ev.site),
    '自家产品：' + ev.ownAsin,
    '竞品：' + (ev.competitor || '—') + '，' + (ch.text || ''),
    '规则命中：' + (ev.ruleId || '—'),
    '已知事实：' + arr(impact.observed).join('；'),
    '价差参考：' + (arr(impact.computed).join('；') || '无法计算'),
    '缺失数据（不得编造，只能标注）：' + (arr(impact.missing).join('；') || '无')
  ].join('\n');
  const messages = [
    { role: 'system', content: '你是亚马逊日本站竞品监控的竞争影响分析师。只依据给定事实分析，不允许编造销量、转化率、广告花费等未提供的数据；如果缺少关键数据，必须写进 missing_hint。输出严格 JSON。' },
    { role: 'user', content: facts + '\n\n请输出 JSON：{"inferred":["影响判断，最多3条"],"suggestions":["可执行建议，最多4条"],"watch":["需要观察的指标，最多4条"],"risk":"low|medium|high","risk_reason":"一句话依据","missing_hint":["需要补充的数据"]}' }
  ];
  const r = await llm.json(messages, { timeoutMs: 60000 });
  const out = Object.assign({}, base, { called: true, provider: st.text.provider, model: st.text.model, at: U.now() });
  out.tokens = r.ok ? (r.tokens || 0) : 0;
  out.ok = !!r.ok;
  if (!r.ok) { out.error = r.error || '模型调用失败'; ev.audit = Object.assign({}, ev.audit || {}, { model: out }); return out; }
  const d = r.data || {};
  const keep = function (x, n) { return arr(x).map(String).filter(function (t) { return t.trim(); }).slice(0, n); };
  const inferred = keep(d.inferred, 3), suggestions = keep(d.suggestions, 4), watch = keep(d.watch, 4);
  if (inferred.length) impact.inferred = inferred.concat(arr(impact.inferred).slice(0, 1));
  if (suggestions.length) impact.suggestions = suggestions.concat(arr(impact.suggestions).slice(0, 1));
  if (watch.length) impact.watch = watch;
  if (['low', 'medium', 'high'].indexOf(d.risk) >= 0) { impact.risk = d.risk; impact.riskLabel = d.risk === 'high' ? '高风险' : (d.risk === 'medium' ? '中风险' : '低风险'); }
  if (d.risk_reason) impact.riskText = String(d.risk_reason).slice(0, 200);
  impact.modelUsed = { provider: out.provider, model: out.model, tokens: out.tokens };
  ev.impact = impact;
  ev.risk = impact.risk; ev.riskLabel = impact.riskLabel;
  ev.audit = Object.assign({}, ev.audit || {}, { model: out });
  return out;
}

async function notificationPush(p) {
  const s = store.load();
  const note = arr(s.monitorNotifications).find(function (x) { return x.id === (p && p.id); });
  if (!note) return { ok: false, error: '提醒记录不存在' };
  if (note.status === '已送达' || note.status === '已送达（工作台站内）') return { ok: true, note: note, already: true };
  const office = officeSummary();
  const channel = note.channel || 'feishu';
  const ev = arr(s.monitorEvents).find(function (x) { return x.id === note.eventId; }) || null;
  const g = ev ? groupById(s, ev.groupId) : null;

  // 链路固定顺序：事件 → 模型影响分析（已配置时）→ Skill 审核 → 卡片 → 发送
  if (ev && g) {
    if (!ev.audit || !ev.audit.model) await modelEnrich(ev, g);
    if (!ev.audit || !ev.audit.review) persistReview(ev);
    note.card = buildCard(s, g, ev);
    store.save(s);
    const review = (ev.audit && ev.audit.review) || null;
    if (review && review.blocking && review.blocking.length) {
      note.status = '未推送';
      note.error = '审核未通过：' + review.blocking.join('；') + '（未发送，需修正数据后重试）';
      store.save(s);
      return { ok: false, blocked: true, note: note, error: note.error, review: review };
    }
  }

  if (channel === 'inapp') {
    note.status = '已送达（工作台站内）'; note.sentAt = U.now(); note.error = null;
    store.save(s);
    return { ok: true, note: note, message: '已作为站内消息送达工作台。' };
  }
  // 真实推送：通过办公软件群机器人 Webhook 发送，结果以接口响应为准
  const out = await officeConnect.sendCard({ key: channel, card: note.card, target: note.target, eventId: note.eventId });
  note.attempts = (note.attempts || 0) + 1;
  note.lastAttemptAt = U.now();
  if (out.ok) {
    note.status = '已送达'; note.sentAt = U.now(); note.error = null;
    note.httpStatus = out.status || null; note.platform = office.platform;
    store.save(s);
    return { ok: true, note: note, httpStatus: out.status, response: out.response,
      message: '已通过' + office.platform + '发送（HTTP ' + out.status + '），请在手机/群里确认是否收到。' };
  }
  note.status = '未推送';
  note.error = (out.error || (office.platform + ' 发送失败')) + '（未发送成功，未标记为已送达）';
  store.save(s);
  return { ok: false, pending: true, note: note, error: note.error, response: out.response };
}

async function notificationTest(p) {
  const s = store.load();
  const g = groupById(s, p && p.groupId);
  if (!g) return { ok: false, error: '监控组不存在' };
  const ev = eventsOf(s, g.id)[0];
  if (!ev) return { ok: false, error: '该监控组还没有任何变化事件，无法用真实数据生成测试消息。请先执行一次采集。' };
  const card = buildCard(s, g, ev);
  const channel = (g.notify && g.notify.channel) || 'feishu';
  const office = officeSummary();
  if (channel === 'inapp') {
    return { ok: true, card: card, inapp: true, message: '当前通道为工作台站内消息，测试卡片仅在工作台展示。' };
  }
  const out = await officeConnect.sendCard({ key: channel, card: card, target: (g.notify && g.notify.target) || '', eventId: ev.id });
  return { ok: out.ok, card: card, httpStatus: out.status, response: out.response,
    error: out.ok ? '' : ((out.error || '发送失败') + '（卡片已生成，但未发送成功）'),
    message: out.ok ? ('已通过' + office.platform + '发送测试卡片（HTTP ' + out.status + '），请确认手机是否收到。') : '' };
}

/* ---------------- 任务协同 ---------------- */
function taskCreate(p) {
  const s = store.load();
  const g = groupById(s, p && p.groupId);
  const ev = p && p.eventId ? arr(s.monitorEvents).find(function (x) { return x.id === p.eventId; }) : null;
  if (!g) return { ok: false, error: '监控组不存在' };
  if (!ev) return { ok: false, error: '请选择一条监控事件再创建任务' };
  const impact = ev.impact || {};
  const question = '【来源：asin竞品监控助手｜' + g.name + '】\n' +
    '监控事件：' + ev.label + '（' + ev.change.text + '）\n' +
    '自家产品：' + g.ownAsin + '（' + siteName(g.site) + '），竞品：' + (ev.competitor || '—') + '\n' +
    '数据来源：' + ev.source + '，采集时间：' + ev.at + '\n' +
    '已知影响判断：' + (impact.inferred && impact.inferred[0] || '—') + '\n' +
    '缺失数据：' + arr(impact.missing).join('；') + '\n' +
    '请基于以上真实数据完成分析，不得编造销量、转化率与广告数据；需要我授权后才能修改售价、广告或 Listing。';
  return { ok: true, question: question, agentId: p.agent || 'ads', eventId: ev.id };
}

/* ---------------- 监控组增删改 ---------------- */
function normalizeCompetitors(list) {
  return arr(list).map(function (x) {
    if (typeof x === 'string') return { asin: x.trim(), type: '核心竞品' };
    return { asin: String(x.asin || '').trim(), type: String(x.type || '核心竞品').slice(0, 20), label: String(x.label || '').slice(0, 40) };
  }).filter(function (x) { return /^[A-Z0-9]{10}$/i.test(x.asin); });
}

function saveGroup(p) {
  p = p || {};
  const s = store.load();
  const existing = p.id ? groupById(s, p.id) : null;
  if (p.id && !existing) return { ok: false, error: '监控组不存在' };
  const ownAsin = String(p.ownAsin || (existing && existing.ownAsin) || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{10}$/i.test(ownAsin)) return { ok: false, error: '请填写 10 位自家产品 ASIN' };
  const site = String(p.site || (existing && existing.site) || 'JP').toUpperCase();

  const ownProduct = arr(s.products).find(function (x) { return x.asin === ownAsin && x.site === site; });
  const profile = competitorProfile(s, ownAsin, site);
  const title = (ownProduct && ownProduct.titleSnapshot) || (profile && profile.title) || '';
  const id = existing ? existing.id : U.id('mg');
  const row = Object.assign({}, existing || {}, {
    id: id, name: String(p.name || (existing && existing.name) || (title ? short(title, 34) : ownAsin + ' 监控组')).slice(0, 60),
    site: site, shop: String(p.shop || (existing && existing.shop) || '').slice(0, 40),
    ownAsin: ownAsin, ownSku: String(p.ownSku || (existing && existing.ownSku) || (ownProduct && ownProduct.sku) || '').slice(0, 40),
    purpose: String(p.purpose || (existing && existing.purpose) || '核心竞品组').slice(0, 20),
    notify: {
      channel: ['feishu', 'dingtalk', 'wecom', 'inapp', 'none'].indexOf(p.channel) >= 0 ? p.channel : ((existing && existing.notify && existing.notify.channel) || 'feishu'),
      target: String(p.target || (existing && existing.notify && existing.notify.target) || '').slice(0, 60),
      quiet: String(p.quiet || (existing && existing.notify && existing.notify.quiet) || '').slice(0, 20)
    },
    createdAt: (existing && existing.createdAt) || U.now(),
    updatedAt: U.now()
  });

  // 采集频率与自动执行（默认关闭，避免未经授权消耗积分）
  const freq = FREQS.some(function (f) { return f.key === p.freq; }) ? p.freq : ((existing && existing.auto && existing.auto.freq) || 'manual');
  const autoEnabled = p.autoEnabled === undefined ? !!(existing && existing.auto && existing.auto.enabled) : !!p.autoEnabled;
  if (autoEnabled && (!freq || freq === 'manual')) return { ok: false, error: '启用自动执行需要选择一个执行频率' };
  row.auto = { enabled: autoEnabled, freq: freq };

  const i = arr(s.monitorGroups).findIndex(function (x) { return x.id === id; });
  if (i >= 0) s.monitorGroups[i] = row; else s.monitorGroups.push(row);

  // 竞品关联：以本次提交为准（同一 ASIN 可属于多个监控组；同组内去重）
  if (p.competitors !== undefined) {
    const comps = normalizeCompetitors(p.competitors).filter(function (c) { return c.asin.toUpperCase() !== ownAsin; });
    const seen = {};
    s.monitorGroupCompetitors = arr(s.monitorGroupCompetitors).filter(function (r) { return r.groupId !== id; });
    comps.forEach(function (c) {
      const a = c.asin.toUpperCase();
      if (seen[a]) return; seen[a] = 1;
      s.monitorGroupCompetitors.push({ id: U.id('mgc'), groupId: id, asin: a, site: site, type: c.type,
        label: c.label || '', enabled: true, createdAt: U.now() });
    });
  }
  // 关键词
  if (p.keywords !== undefined) {
    const list = arr(p.keywords).map(function (k) {
      return typeof k === 'string' ? { term: k.trim(), core: false } : { term: String(k.term || '').trim(), core: !!k.core };
    }).filter(function (k) { return k.term; });
    const seen = {};
    s.monitorGroupKeywords = arr(s.monitorGroupKeywords).filter(function (k) { return k.groupId !== id; });
    list.forEach(function (k) {
      const key = k.term.toLowerCase();
      if (seen[key]) return; seen[key] = 1;
      s.monitorGroupKeywords.push({ id: U.id('mgk'), groupId: id, term: k.term.slice(0, 80), core: k.core, createdAt: U.now() });
    });
  }
  const created = !existing;
  const g = groupById(s, id);
  ensureRules(s, g);
  store.save(s);
  return { ok: true, group: groupCard(s, g), created: created };
}

function removeGroup(p) {
  const s = store.load();
  const g = groupById(s, p && p.id);
  if (!g) return { ok: false, error: '监控组不存在' };
  g.removed = true; g.removedAt = U.now();
  s.monitorGroupCompetitors = arr(s.monitorGroupCompetitors).filter(function (r) { return r.groupId !== g.id; });
  s.monitorGroupKeywords = arr(s.monitorGroupKeywords).filter(function (r) { return r.groupId !== g.id; });
  s.monitorRules = arr(s.monitorRules).filter(function (r) { return r.groupId !== g.id; });
  store.save(s);
  return { ok: true, note: '监控组已删除；历史事件与快照保留用于审计，不再展示。' };
}

function toggleGroup(p) {
  const s = store.load();
  const g = groupById(s, p && p.id);
  if (!g) return { ok: false, error: '监控组不存在' };
  g.enabled = p.enabled === undefined ? g.enabled === false : !!p.enabled;
  g.updatedAt = U.now();
  store.save(s);
  return { ok: true, group: groupCard(s, g) };
}

function copyGroup(p) {
  const s = store.load();
  const src = groupById(s, p && p.id);
  if (!src) return { ok: false, error: '监控组不存在' };
  const id = U.id('mg');
  const row = Object.assign({}, src, { id: id, name: String(p.name || (src.name + ' 副本')).slice(0, 60),
    createdAt: U.now(), updatedAt: U.now(), lastRunAt: null, lastStatus: null, auto: { enabled: false, freq: 'manual' } });
  s.monitorGroups.push(row);
  relationsOf(s, src.id).forEach(function (r) {
    s.monitorGroupCompetitors.push(Object.assign({}, r, { id: U.id('mgc'), groupId: id, createdAt: U.now() }));
  });
  keywordsOf(s, src.id).forEach(function (k) {
    s.monitorGroupKeywords.push(Object.assign({}, k, { id: U.id('mgk'), groupId: id, createdAt: U.now() }));
  });
  ensureRules(s, row);
  store.save(s);
  return { ok: true, group: groupCard(s, row) };
}

/* ---------------- 概览 + 助手汇报 ---------------- */
function buildReport(s) {
  const groups = activeGroups(s);
  const t = today();
  const rels = arr(s.monitorGroupCompetitors);
  const events = arr(s.monitorEvents);
  const todayEvents = events.filter(function (e) { return localDay(e.at) === t; });
  const runs = arr(s.monitorRuns).filter(function (r) { return localDay(r.startedAt) === t; });
  const monitoredGroupIds = {};
  runs.forEach(function (r) { monitoredGroupIds[r.groupId] = 1; });
  const monitoredProducts = {};
  arr(s.monitorSnapshots).forEach(function (x) { if (localDay(x.collectedAt) === t) monitoredProducts[x.asin + '|' + x.site] = 1; });
  const keywords = arr(s.monitorGroupKeywords);
  const keywordRanksToday = arr(s.monitorKeywordRanks).filter(function (r) { return localDay(r.at) === t; });
  const pricePromo = todayEvents.filter(function (e) { return ['price', 'member', 'coupon', 'deal'].indexOf(e.type) >= 0; }).length;
  const listing = todayEvents.filter(function (e) { return ['title', 'bullets', 'mainImage'].indexOf(e.type) >= 0; }).length;
  const newProduct = todayEvents.filter(function (e) { return e.type === 'newProduct'; }).length;
  const actionable = events.filter(function (e) { return e.status === '待处理' && (e.risk === 'high' || e.risk === 'medium'); });
  const impacted = {};
  todayEvents.forEach(function (e) { if (e.risk === 'high' || e.risk === 'medium') impacted[e.groupId] = 1; });

  const facts = [
    { label: '监控组', value: groups.length, unit: '个' },
    { label: '监控竞品', value: rels.length, unit: '个' },
    { label: '监控关键词', value: keywords.length, unit: '个' },
    { label: '今日变化', value: todayEvents.length, unit: '项' },
    { label: '待处理', value: actionable.length, unit: '项' }
  ];
  let tone = 'idle', text;
  if (!groups.length) {
    text = '还没有竞品监控组。先选一个自家产品建立监控组，我会按你设定的规则持续盯竞品的价格、促销、Listing、关键词和评论变化，并在确认变化后（而不是实时）汇报。';
  } else if (!runs.length) {
    text = '已建立 ' + groups.length + ' 个监控组、' + rels.length + ' 个竞品、' + keywords.length + ' 个关键词，今天还没有执行过采集。点「立即执行」我才会调用西柚 MCP 取真实数据——不采集就不会有变化结论，我不会编。';
  } else if (actionable.length) {
    tone = actionable.some(function (e) { return e.risk === 'high'; }) ? 'bad' : 'warn';
    const top = actionable[0];
    text = '今日执行 ' + runs.length + ' 次采集，覆盖 ' + groups.filter(function (g) { return monitoredGroupIds[g.id]; }).length + ' 个监控组、' +
      Object.keys(monitoredProducts).length + ' 个商品；发现 ' + todayEvents.length + ' 项变化（价格促销 ' + pricePromo + ' 项、Listing ' + listing + ' 项），其中 ' +
      actionable.length + ' 项需要你处理。最急的是「' + top.label + ' · ' + (top.competitor || top.ownAsin) + '」，风险等级' + (top.riskLabel || '待评估') + '。';
  } else {
    tone = 'ok';
    text = '今日执行 ' + runs.length + ' 次采集，覆盖 ' + groups.filter(function (g) { return monitoredGroupIds[g.id]; }).length + ' 个监控组、' +
      Object.keys(monitoredProducts).length + ' 个商品，记录 ' + todayEvents.length + ' 项变化，暂无需立即处理的竞争风险。';
  }
  return {
    tone: tone, text: text, facts: facts,
    stats: { groups: groups.length, competitors: rels.length, keywords: keywords.length,
      changes: todayEvents.length, pricePromo: pricePromo, listing: listing, newProduct: newProduct,
      actionable: actionable.length, runs: runs.length, monitoredGroups: Object.keys(monitoredGroupIds).length,
      monitoredProducts: Object.keys(monitoredProducts).length, keywordRanks: keywordRanksToday.length },
    pending: actionable.slice(0, 5).map(function (e) {
      const g = groups.find(function (x) { return x.id === e.groupId; }) || {};
      return { id: e.id, groupId: e.groupId, text: e.label + ' · ' + (e.competitor || e.ownAsin) + '：' + short(e.change.text, 60),
        risk: e.risk, riskLabel: e.riskLabel, at: e.at, groupName: g.name || '' };
    }),
    latest: todayEvents.slice(0, 12).map(function (e) {
      const g = groups.find(function (x) { return x.id === e.groupId; }) || {};
      return { id: e.id, groupId: e.groupId, groupName: g.name || '', label: e.label, text: e.change.text,
        competitor: e.competitor, risk: e.risk, riskLabel: e.riskLabel, at: e.at, status: e.status };
    }),
    nextRunAt: (function () {
      const times = groups.map(nextRunAt).filter(Boolean).sort();
      return times.length ? times[0] : null;
    })(),
    lastRunAt: (function () {
      const times = arr(s.monitorRuns).map(function (r) { return r.startedAt; }).sort();
      return times.length ? times[times.length - 1] : null;
    })()
  };
}

function overview() {
  const s = store.load();
  const groups = activeGroups(s);
  const report = buildReport(s);
  return {
    ok: true,
    groups: groups.map(function (g) { return groupCard(s, g); }),
    stats: report.stats,
    report: report,
    ruleTemplates: RULE_TEMPLATES,
    freqs: FREQS,
    sites: Object.keys(SITES).map(function (k) { return { key: k, name: SITES[k] }; }),
    products: arr(s.products).filter(function (p) { return p.enabled !== false; }).map(function (p) {
      return { asin: p.asin, site: p.site, sku: p.sku, title: p.titleSnapshot, group: p.group };
    }),
    office: officeSummary(),
    runs: arr(s.monitorRuns).slice(0, 20),
    note: '每次执行都会真实调用西柚 MCP；未配置时不会返回任何监控结果。自动执行需要服务端持续运行，关闭服务或电脑关机后不会执行，云端部署为后续能力。'
  };
}

/* ---------------- 演示数据（明确标注，绝不作为真实监控数据） ---------------- */
function seedDemo() {
  const s = store.load();
  // 只建立监控组配置，不生成任何「假快照」；数据要等真实采集
  const real = arr(s.products).filter(function (p) { return p.enabled !== false; });
  const mic = real.filter(function (p) { return /mic|マイク/i.test(String(p.titleSnapshot || '') + String(p.group || '')); });
  const bank = real.filter(function (p) { return /power|bank|モバイル/i.test(String(p.titleSnapshot || '') + String(p.group || '')); });
  const defs = [];
  if (bank.length >= 2) {
    defs.push({ name: '移动电源核心竞品组', own: bank[0], comps: bank.slice(1, 3).map(function (p) { return p.asin; }),
      purpose: '核心竞品组', keywords: ['モバイルバッテリー', '大容量 モバイルバッテリー'] });
  }
  if (mic.length >= 2) {
    defs.push({ name: 'USB 麦克风竞品组', own: mic[0], comps: mic.slice(1, 3).map(function (p) { return p.asin; }),
      purpose: '头部标杆组', keywords: ['USBマイク', 'PC マイク'] });
  }
  // 第三个组：用同一类目的另一个自有 ASIN 反向对标，验证「同一竞品可属于多个监控组」
  if (defs.length < 3 && bank.length >= 2) {
    defs.push({ name: '移动电源头部标杆组', own: bank[1], comps: [bank[0].asin],
      purpose: '头部标杆组', keywords: ['モバイルバッテリー 大容量'] });
  }
  if (!defs.length && real.length) {
    defs.push({ name: '核心竞品组', own: real[0], comps: real.slice(1, 3).map(function (p) { return p.asin; }),
      purpose: '核心竞品组', keywords: ['モバイルバッテリー'] });
  }
  if (!defs.length) return { ok: false, error: '企业产品库还没有可用的自家产品，请先在「我的 ASIN 巡检」添加 ASIN，或在新建监控组时手动选择产品。' };

  let created = 0;
  defs.forEach(function (d, i) {
    if (activeGroups(s).some(function (g) { return g.demo && g.ownAsin === d.own.asin; })) return;
    const id = U.id('mg');
    s.monitorGroups.push({ id: id, name: d.name, site: d.own.site || 'JP', shop: '',
      ownAsin: d.own.asin, ownSku: d.own.sku || '', purpose: d.purpose,
      demo: true, enabled: true, notify: { channel: 'feishu', target: '竞品监控群', quiet: '' },
      auto: { enabled: false, freq: 'manual' }, createdAt: U.now(), updatedAt: U.now() });
    d.comps.forEach(function (a) {
      s.monitorGroupCompetitors.push({ id: U.id('mgc'), groupId: id, asin: a, site: d.own.site || 'JP',
        type: i === 0 ? '核心竞品' : '头部标杆', label: '', enabled: true, createdAt: U.now() });
    });
    d.keywords.forEach(function (term, k) {
      s.monitorGroupKeywords.push({ id: U.id('mgk'), groupId: id, term: term, core: k === 0, createdAt: U.now() });
    });
    ensureRules(s, groupById(s, id));
    created++;
  });
  store.save(s);
  return { ok: true, count: created,
    note: created ? '已按企业产品库的真实 ASIN 建立 ' + created + ' 个监控组（不含任何模拟监控数据）。执行「立即执行」后才会调用西柚 MCP 采集真实价格、促销与 BSR。' : '演示监控组已存在，无需重复载入。' };
}

function clearDemo() {
  const s = store.load();
  const demos = activeGroups(s).filter(function (g) { return g.demo; });
  demos.forEach(function (g) {
    g.removed = true; g.removedAt = U.now();
    s.monitorGroupCompetitors = arr(s.monitorGroupCompetitors).filter(function (r) { return r.groupId !== g.id; });
    s.monitorGroupKeywords = arr(s.monitorGroupKeywords).filter(function (r) { return r.groupId !== g.id; });
    s.monitorRules = arr(s.monitorRules).filter(function (r) { return r.groupId !== g.id; });
    s.monitorSnapshots = arr(s.monitorSnapshots).filter(function (x) { return x.groupId !== g.id; });
    s.monitorEvents = arr(s.monitorEvents).filter(function (x) { return x.groupId !== g.id; });
    s.monitorNotifications = arr(s.monitorNotifications).filter(function (x) { return x.groupId !== g.id; });
  });
  store.save(s);
  return { ok: true, removed: demos.length };
}

/* ---------------- 报告导出 ---------------- */
function reportMarkdown(p) {
  const s = store.load();
  const g = groupById(s, p && p.id);
  if (!g) return { ok: false, error: '监控组不存在' };
  const detail = groupDetail({ id: g.id });
  const evs = detail.events;
  const lines = ['# asin竞品监控报告 · ' + g.name, '', '站点：' + siteName(g.site) + '；自家 ASIN：' + g.ownAsin + '；生成时间：' + U.now(), ''];
  lines.push('## 一、监控范围');
  lines.push('- 自家产品：' + detail.own.title + '（' + g.ownAsin + '）');
  lines.push('- 竞品：' + (detail.competitors.length ? detail.competitors.map(function (c) { return c.asin + ' ' + short(c.title, 24); }).join('；') : '未添加'));
  lines.push('- 监控关键词：' + (detail.keywords.rows.map(function (k) { return k.term; }).join('、') || '未设置'));
  lines.push('', '## 二、价格与促销（真实采集）');
  detail.competitors.forEach(function (c) {
    lines.push('- ' + c.asin + '：售价 ' + money(c.price, 'JPY') + '，参考到手价 ' + money(c.toHand, 'JPY') +
      '，会员价 ' + (c.memberPrice === null ? '无' : money(c.memberPrice, 'JPY')) + '，Coupon ' + (c.couponText || '无') +
      '，采集于 ' + (c.collectedAt || '—'));
  });
  lines.push('', '## 三、变化与影响分析');
  if (!evs.length) lines.push('暂无监控事件。需先执行采集；首次采集只建立基线，不与不存在的历史比较。');
  evs.slice(0, 20).forEach(function (e) {
    lines.push('### ' + e.label + ' · ' + (e.competitor || '自家') + ' · ' + String(e.at).replace('T', ' ').slice(0, 16));
    lines.push('- 变化：' + e.change.text);
    lines.push('- 风险：' + (e.riskLabel || '普通信息') + '；状态：' + e.status);
    if (e.impact) {
      arr(e.impact.observed).forEach(function (x) { lines.push('- 事实：' + x); });
      arr(e.impact.computed).forEach(function (x) { lines.push('- 计算：' + x); });
      arr(e.impact.inferred).forEach(function (x) { lines.push('- 推测：' + x); });
      arr(e.impact.suggestions).forEach(function (x) { lines.push('- 建议：' + x); });
      arr(e.impact.missing).forEach(function (x) { lines.push('- 缺失：' + x); });
    }
    lines.push('');
  });
  lines.push('## 四、数据说明');
  lines.push(detail.note);
  return { ok: true, markdown: lines.join('\n'), title: 'asin竞品监控报告' };
}

/* ---------------- 自动执行（服务端调度） ---------------- */
function dueGroups(nowMs) {
  const s = store.load();
  const t = nowMs || Date.now();
  return activeGroups(s).filter(function (g) {
    const a = autoOf(g);
    if (!a.enabled || !a.hours) return false;
    const next = nextRunAt(g);
    return next && new Date(next).getTime() <= t;
  });
}
async function runDue() {
  const due = dueGroups();
  const out = [];
  for (let i = 0; i < due.length; i++) {
    try { out.push({ id: due[i].id, result: await collect({ id: due[i].id, level: 'price' }) }); }
    catch (e) { out.push({ id: due[i].id, error: e.message }); }
  }
  return { ok: true, ran: out.length, results: out };
}

/* ---------------- 验收模拟（仅验收环境启用，数据全部标记 TEST） ----------------
   目的：真实竞品没有发生市场变化时，用受控快照走完「差分 → 规则 → 影响分析 → 审核 → 卡片」整条链路。
   约束：只有在 LI_ACCEPTANCE=1 且监控组标记 TEST 时才允许写入，生产环境调用会被拒绝。 */
const ACCEPTANCE_MODE = process.env.LI_ACCEPTANCE === '1';

function testGroup(g) {
  return !!(g && (g.env === 'TEST' || /^【TEST】/.test(String(g.name || ''))));
}

function simulateTestChange(p) {
  if (!ACCEPTANCE_MODE) return { ok: false, error: '模拟接口仅在验收环境（LI_ACCEPTANCE=1）启用，生产环境拒绝写入模拟数据' };
  p = p || {};
  const s = store.load();
  const g = groupById(s, p.id);
  if (!g) return { ok: false, error: '监控组不存在' };
  if (!testGroup(g)) return { ok: false, error: '该监控组未标记为 TEST，拒绝写入模拟数据' };
  const asin = String(p.asin || g.ownAsin).toUpperCase();
  const role = asin === String(g.ownAsin).toUpperCase() ? 'own' : 'competitor';
  const prev = latestSnapshot(s, asin, g.site);
  const base = prev || {
    groupId: g.id, asin: asin, site: g.site, role: role, title: p.patch && p.patch.title ? p.patch.title : '',
    image: '', brand: '', price: null, memberPrice: null, coupons: [], deal: null,
    bsr: null, stars: null, ratings: null, bullets: [], missing: []
  };
  const cur = Object.assign({}, base, p.patch || {}, {
    id: U.id('msnap'), groupId: g.id, role: role, collectedAt: U.now(),
    source: 'TEST-SIM', env: 'TEST', simulated: true
  });
  const hand = toHandPrice(cur.price, cur.memberPrice, couponList(cur.coupons));
  cur.coupons = couponList(cur.coupons);
  cur.toHand = hand.value; cur.toHandNote = hand.note;
  cur.dataStatus = (n(cur.price) !== null || cur.title) ? 'verified' : 'failed';
  // 缺失字段以本次传入为准：不传即代表字段正常返回，避免把上一次的缺失状态继承下来
  cur.missing = arr(p.missing);
  if (p.title) cur.title = p.title;

  s.monitorSnapshots = arr(s.monitorSnapshots);
  s.monitorSnapshots.push(cur);
  pushPriceHistory(s, g.id, cur);
  pushPromotionHistory(s, g.id, cur);
  pushListingSnapshot(s, g.id, cur);

  const changes = diffSnapshots(prev, cur);
  const out = { ok: true, asin: asin, role: role, baseline: !prev, snapshotId: cur.id,
    changes: changes, events: 0, notifications: 0, risks: [], missingFields: arr(cur.missing) };
  if (!prev) { store.save(s); return Object.assign(out, { note: '已建立 TEST 基准快照，本次不产生变化事件（首次采集只建基线）' }); }

  changes.forEach(function (change) {
    const r = applyChange(s, g, role, asin, change, cur, prev);
    if (r && r.triggered) {
      out.events++; out.notifications++;
      out.risks.push({ label: change.label, text: change.text, risk: r.event.risk, riskLabel: r.event.riskLabel, eventId: r.event.id });
    } else if (r && r.event) {
      out.risks.push({ label: change.label, text: change.text, risk: 'info', riskLabel: '普通信息（未达阈值）', eventId: r.event.id });
    }
  });
  store.save(s);
  return out;
}

/* 关键词排名模拟：写入 TEST 排名行并比较相邻两次 */
function simulateTestKeyword(p) {
  if (!ACCEPTANCE_MODE) return { ok: false, error: '模拟接口仅在验收环境（LI_ACCEPTANCE=1）启用' };
  p = p || {};
  const s = store.load();
  const g = groupById(s, p.id);
  if (!g) return { ok: false, error: '监控组不存在' };
  if (!testGroup(g)) return { ok: false, error: '该监控组未标记为 TEST，拒绝写入模拟数据' };
  const asin = String(p.asin || '').toUpperCase();
  const kw = keywordsOf(s, g.id).find(function (k) { return k.term === p.term; });
  if (!kw) return { ok: false, error: '该监控组没有这个关键词：' + p.term };
  const prev = arr(s.monitorKeywordRanks).filter(function (x) {
    return x.groupId === g.id && x.keywordId === kw.id && x.asin === asin;
  }).sort(function (a, b) { return String(a.at).localeCompare(String(b.at)); }).pop() || null;
  const at = U.now();
  const row = { id: U.id('mkr'), groupId: g.id, keywordId: kw.id, term: kw.term, asin: asin, site: g.site,
    organic: n(p.organic), ad: n(p.ad), sb: null, positions: ['or'], rank: n(p.organic), traffic: null,
    status: n(p.organic) !== null ? 'ranked' : 'found_no_rank', at: at, source: 'TEST-SIM', env: 'TEST', simulated: true };
  s.monitorKeywordRanks.push(row);
  const out = { ok: true, baseline: !prev, keyword: kw.term, asin: asin, organic: row.organic, events: 0, notifications: 0 };
  if (!prev || prev.organic === null || row.organic === null || prev.organic === row.organic) {
    store.save(s);
    return Object.assign(out, { note: prev ? '排名无变化，不产生事件' : '已建立 TEST 排名基线，不产生事件' });
  }
  const delta = prev.organic - row.organic;
  const change = { key: 'keyword', label: '关键词排名', before: '#' + prev.organic, after: '#' + row.organic,
    delta: delta, pct: null, term: row.term,
    text: '「' + row.term + '」自然排名由 #' + prev.organic + ' 变为 #' + row.organic + '（' + (delta > 0 ? '上升' : '下降') + ' ' + Math.abs(delta) + ' 位）' };
  const snap = Object.assign({}, latestSnapshot(s, asin, g.site) || { asin: asin, site: g.site, role: 'competitor' },
    { collectedAt: at, env: 'TEST' });
  const r = applyChange(s, g, 'competitor', asin, change, snap, { collectedAt: prev.at });
  if (r && r.triggered) {
    out.events++; out.notifications++;
    out.risk = r.event.risk; out.riskLabel = r.event.riskLabel; out.eventId = r.event.id;
    out.change = change;
  }
  store.save(s);
  return out;
}

/* 接口失败模拟：记录失败运行与错误，不写快照、不产生事件（验证「失败≠下架/降价」） */
function simulateTestFailure(p) {
  if (!ACCEPTANCE_MODE) return { ok: false, error: '模拟接口仅在验收环境（LI_ACCEPTANCE=1）启用' };
  p = p || {};
  const s = store.load();
  const g = groupById(s, p.id);
  if (!g) return { ok: false, error: '监控组不存在' };
  if (!testGroup(g)) return { ok: false, error: '该监控组未标记为 TEST，拒绝写入模拟数据' };
  const asin = String(p.asin || g.ownAsin).toUpperCase();
  const before = latestSnapshot(s, asin, g.site);
  const prevEvents = eventsOf(s, g.id).length;
  const at = U.now();
  const run = { id: U.id('mrun'), groupId: g.id, level: 'simulate-failure', startedAt: at, finishedAt: U.now(),
    ok: false, credits: 0, reused: 0, changes: 0, events: 0, notifications: 0,
    errors: [asin + '：' + (p.reason || '模拟 MCP 超时/返回空数据')], simulated: true, env: 'TEST',
    source: 'TEST-SIM（真实 MCP 未被调用）' };
  s.monitorRuns.unshift(run);
  store.save(s);
  const after = latestSnapshot(s, asin, g.site);
  const eventsAfter = eventsOf(s, g.id).length;
  return { ok: true, run: run, prevSnapshotId: before ? before.id : null,
    snapshotKept: !!(before && after && before.id === after.id),
    newEvents: eventsAfter - prevEvents,
    note: '模拟失败只记录运行与错误，不写快照、不生成变化事件；上一份有效快照保持不变。' };
}

/* 自动推送：把本轮新增的「待推送」通知真实发出去。
   办公软件未连接或发送失败时保持「未推送 + 原因」，绝不标记为已送达。 */
async function autoPushPending(state, groupId) {
  const notes = arr(state.monitorNotifications).filter(function (n) {
    return n.groupId === groupId && n.status === '待推送';
  });
  const res = [];
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    if (n.channel === 'inapp') {
      n.status = '已送达（工作台站内）'; n.sentAt = U.now(); n.auto = true;
      res.push({ id: n.id, ok: true, channel: 'inapp', status: 'inapp' });
      continue;
    }
    const out = await officeConnect.sendCard({ key: n.channel, card: n.card, target: n.target, eventId: n.eventId });
    n.attempts = (n.attempts || 0) + 1;
    n.lastAttemptAt = U.now();
    n.auto = true;
    if (out.ok) { n.status = '已送达'; n.sentAt = U.now(); n.httpStatus = out.status || null; n.error = null; }
    else { n.status = '未推送'; n.error = (out.error || '发送失败'); }
    res.push({ id: n.id, ok: out.ok, channel: n.channel, status: out.status || 0, error: out.error || '' });
  }
  if (notes.length) store.save(state);
  return res;
}

/* 验收用自动任务：按 g.testScript 逐步执行，每步只做一件事，跑完自动停 */
async function runTestScriptStep(g0, p) {
  const s = store.load();
  const g = groupById(s, g0.id);
  const steps = arr(g.testScript);
  const step = steps[0];
  const startedAt = U.now();

  let out;
  if (step.actions && step.actions.length) {
    // 一步内可写多个 ASIN：先建自家与竞品基线，再在下一步制造变化
    const bag = { ok: true, changes: [], events: 0, notifications: 0, details: [] };
    for (let i = 0; i < step.actions.length; i++) {
      const a = step.actions[i];
      const r = simulateTestChange({ id: g.id, asin: a.asin, patch: a.patch, missing: a.missing });
      bag.ok = bag.ok && !!r.ok;
      bag.changes = bag.changes.concat(arr(r.changes));
      bag.events += r.events || 0; bag.notifications += r.notifications || 0;
      bag.details.push({ asin: a.asin, ok: r.ok, baseline: !!r.baseline, changes: arr(r.changes).length, events: r.events || 0 });
      if (!r.ok) bag.error = r.error;
    }
    out = bag;
  } else if (step.kind === 'failure') out = simulateTestFailure({ id: g.id, asin: step.asin, reason: step.reason });
  else if (step.kind === 'keyword') out = simulateTestKeyword({ id: g.id, asin: step.asin, term: step.term, organic: step.organic });
  else out = simulateTestChange({ id: g.id, asin: step.asin, patch: step.patch, missing: step.missing });

  const s2 = store.load();
  const g2 = groupById(s2, g.id);
  g2.testScript = steps.slice(1);
  if (!g2.testLog) g2.testLog = [];
  g2.testLog.push({ order: step.order, at: startedAt, name: step.name || '', ok: !!out.ok,
    changes: arr(out.changes).length, events: out.events || 0, notifications: out.notifications || 0 });

  const run = { id: U.id('mrun'), groupId: g2.id, level: 'auto-test', startedAt: startedAt, finishedAt: U.now(),
    ok: !!out.ok, credits: 0, reused: 0, changes: arr(out.changes).length, events: out.events || 0,
    notifications: out.notifications || 0, errors: out.ok ? [] : [out.error || '执行失败'],
    auto: true, env: 'TEST', step: step.name || '', source: 'TEST-SIM（定时任务）' };
  s2.monitorRuns.unshift(run);
  g2.lastRunAt = run.finishedAt;
  g2.lastStatus = out.ok ? 'ok' : 'failed';
  const finished = !g2.testScript.length;
  if (finished) {
    g2.auto = { enabled: false, freq: (g2.auto && g2.auto.freq) || '2m', stoppedAt: U.now() };
    g2.testDone = true;
  }
  store.save(s2);

  // 自动推送：本轮新增的待推送通知立即真实发送（未连接则记录未推送）
  const s3 = store.load();
  const pushed = await autoPushPending(s3, g.id);
  return { ok: !!out.ok, run: run, step: step.name || '', detail: out, pushed: pushed,
    stopped: finished, remaining: (store.load().monitorGroups.find(function (x) { return x.id === g.id }).testScript || []).length,
    summary: '定时任务第 ' + step.order + ' 次执行：' + (step.name || '') + '；变化 ' + arr(out.changes).length +
      ' 项，触发提醒 ' + (out.events || 0) + ' 项，自动推送 ' + pushed.filter(function (x) { return x.ok; }).length + ' 条' +
      (finished ? '；脚本已跑完，任务自动停止' : '；剩余 ' + steps.slice(1).length + ' 步') };
}

/* ---------------- 演示账号活动数据（仅演示空间调用，全部标注「演示数据」） ----------------
 * 演示空间里 monitorGroups / monitorComputers / monitorSnapshots / monitorKeywordRanks 等
 * 由 demo-seed 写入后，这里沿用真实采集的同一套管线（快照 → 差异 → 规则 → 事件/通知/影响/卡片）
 * 生成 3 天的快照与变化，保证演示账号的竞品监控页有完整可看的历史，而不是空表。
 * 只在 store 当前空间为 demo 且存在演示监控组时生效，绝不写入真实账号。 */
function seedDemoActivity() {
  if (store.currentScope() !== 'demo') return { ok: false, error: '仅演示空间可用' };
  const s = store.load();
  const g = activeGroups(s).find(function (x) { return x.demo; });
  if (!g) return { ok: false, error: '演示监控组不存在' };
  if (arr(s.monitorEvents).some(function (e) { return e.groupId === g.id; })) {
    return { ok: true, skipped: true };
  }
  const rels = relationsOf(s, g.id).filter(function (r) { return r.enabled !== false; });
  const ownP = arr(s.products).find(function (x) { return x.asin === g.ownAsin && x.site === g.site; }) || {};
  const comp1 = (rels[0] && rels[0].asin) || 'B0COMP001';
  const comp2 = (rels[1] && rels[1].asin) || 'B0COMP002';

  /* 第 0 天（3 天前）的基线档案：竞品价格/评分/BSR 与自家形成合理对照 */
  const profiles = {};
  profiles[g.ownAsin] = {
    asin: g.ownAsin, site: g.site, title: ownP.titleSnapshot || ownP.name || 'OKKER 65W 氮化镓快充插头 3 口 USB-C',
    brand: 'OKKER', url: 'https://www.amazon.com/dp/' + g.ownAsin,
    bulletPoints: ['65W GaN fast charging', '3 ports: 2 USB-C + 1 USB-A', 'Compact travel-ready design'],
    price: 39.99, strikethrough: null, memberPrice: null, coupon: ['15% OFF'], deal: null,
    bsr: { rank: 186, category: 'USB Chargers' }, stars: 4.4, ratings: 864
  };
  profiles[comp1] = {
    asin: comp1, site: g.site, title: '竞品A · 65W GaN 快充插头 3 口（演示竞品）',
    brand: '竞品A', url: 'https://www.amazon.com/dp/' + comp1,
    bulletPoints: ['65W output', '3 ports', 'Foldable plug'],
    price: 42.99, strikethrough: 49.99, memberPrice: null, coupon: [], deal: null,
    bsr: { rank: 240, category: 'USB Chargers' }, stars: 4.3, ratings: 520
  };
  profiles[comp2] = {
    asin: comp2, site: g.site, title: '竞品B · 65W 充电器 双口 USB-C（演示竞品）',
    brand: '竞品B', url: 'https://www.amazon.com/dp/' + comp2,
    bulletPoints: ['65W total output', '2 USB-C ports', 'Compact body'],
    price: 38.99, strikethrough: null, memberPrice: 35.99, coupon: [], deal: null,
    bsr: { rank: 410, category: 'USB Chargers' }, stars: 4.5, ratings: 1180
  };

  ensureRules(s, g);
  const dayMs = 86400000;
  const mkAt = function (daysAgo) { return new Date(Date.now() - daysAgo * dayMs).toISOString(); };
  const mkSnap = function (p, role, at) {
    const coupons = couponList(p.coupon);
    const hand = toHandPrice(p.price, p.memberPrice, coupons);
    return {
      id: U.id('msnap'), groupId: g.id, asin: p.asin, site: g.site, role: role,
      title: p.title, image: '', brand: p.brand, url: p.url, bullets: arr(p.bulletPoints).slice(0, 5),
      price: n(p.price), strikethrough: n(p.strikethrough),
      memberPrice: p.memberPrice === null || p.memberPrice === undefined ? null : n(p.memberPrice),
      coupons: coupons, deal: p.deal || null, couponText: coupons.join('、') || null,
      bsr: p.bsr ? n(p.bsr.rank) : null, bsrCategory: (p.bsr && p.bsr.category) || '',
      stars: n(p.stars), ratings: n(p.ratings),
      toHand: hand.value, toHandNote: hand.note,
      availability: null, availabilityStatus: 'unavailable',
      source: '演示数据', collectedAt: at, dataStatus: 'verified', missing: [], demo: true
    };
  };
  const targets = [{ asin: g.ownAsin, role: 'own' }, { asin: comp1, role: 'competitor' }, { asin: comp2, role: 'competitor' }];

  /* 1) 基线采集（3 天前）：只建快照与历史，不产生变化事件 */
  const baseAt = mkAt(3);
  const prevSnap = {};
  targets.forEach(function (t) {
    const snap = mkSnap(profiles[t.asin], t.role, baseAt);
    s.monitorSnapshots.push(snap);
    pushPriceHistory(s, g.id, snap);
    pushPromotionHistory(s, g.id, snap);
    pushListingSnapshot(s, g.id, snap);
    prevSnap[t.asin] = snap;
  });
  const baseRun = { id: U.id('mrun'), groupId: g.id, level: 'price', startedAt: baseAt, finishedAt: mkAt(2.99),
    ok: true, credits: 3, reused: 0, errors: [], changes: 0, events: 0, notifications: 0,
    source: '演示数据（首次基线）', demo: true };
  s.monitorRuns.unshift(baseRun);

  /* 2) 第一次变化（1 天前）：竞品 A 降价 + 上券；竞品 B 评分下降、标题更新 */
  const day1At = mkAt(1);
  profiles[comp1].price = 36.99;
  profiles[comp1].coupon = ['10% OFF'];
  profiles[comp2].title = '竞品B · 65W 氮化镓充电器 双口 USB-C 升级款（演示竞品）';
  profiles[comp2].stars = 4.1;
  profiles[comp2].ratings = 1236;
  let run1 = { id: U.id('mrun'), groupId: g.id, level: 'price', startedAt: day1At, finishedAt: mkAt(0.99),
    ok: true, credits: 3, reused: 0, errors: [], changes: 0, events: 0, notifications: 0,
    source: '演示数据', demo: true };
  targets.forEach(function (t) {
    const snap = mkSnap(profiles[t.asin], t.role, day1At);
    s.monitorSnapshots.push(snap);
    pushPriceHistory(s, g.id, snap);
    pushPromotionHistory(s, g.id, snap);
    pushListingSnapshot(s, g.id, snap);
    const changes = diffSnapshots(prevSnap[t.asin], snap);
    snap.changeCount = changes.length;
    changes.forEach(function (change) {
      run1.changes++;
      const out = applyChange(s, g, t.role, t.asin, change, snap, prevSnap[t.asin]);
      if (out && out.triggered) { run1.events++; run1.notifications++; }
    });
    prevSnap[t.asin] = snap;
  });
  s.monitorRuns.unshift(run1);

  /* 3) 今天的采集：竞品 A 恢复原价（券保留）；自家不变（无变化事件） */
  const todayAt = mkAt(0.02);
  profiles[comp1].price = 42.99;
  let run2 = { id: U.id('mrun'), groupId: g.id, level: 'price', startedAt: todayAt, finishedAt: mkAt(0.01),
    ok: true, credits: 3, reused: 0, errors: [], changes: 0, events: 0, notifications: 0,
    source: '演示数据', demo: true };
  targets.forEach(function (t) {
    if (t.asin === g.ownAsin) return;               /* 自家没有变化就不重复写快照 */
    const snap = mkSnap(profiles[t.asin], t.role, todayAt);
    s.monitorSnapshots.push(snap);
    pushPriceHistory(s, g.id, snap);
    pushPromotionHistory(s, g.id, snap);
    pushListingSnapshot(s, g.id, snap);
    const changes = diffSnapshots(prevSnap[t.asin], snap);
    snap.changeCount = changes.length;
    changes.forEach(function (change) {
      run2.changes++;
      const out = applyChange(s, g, t.role, t.asin, change, snap, prevSnap[t.asin]);
      if (out && out.triggered) { run2.events++; run2.notifications++; }
    });
    prevSnap[t.asin] = snap;
  });
  s.monitorRuns.unshift(run2);
  g.lastRunAt = run2.finishedAt;
  g.lastStatus = 'ok';
  g.lastRunId = run2.id;
  g.updatedAt = U.now();

  /* 竞品商品档案（供对照矩阵/竞品库读取） */
  s.competitorProducts = arr(s.competitorProducts);
  [g.ownAsin, comp1, comp2].forEach(function (asin) {
    if (s.competitorProducts.some(function (x) { return x.asin === asin && x.site === g.site; })) return;
    const p = profiles[asin];
    s.competitorProducts.push({
      id: U.id('cp'), asin: asin, site: g.site, title: p.title, brand: p.brand, image: '',
      url: p.url, price: n(p.price), bsr: p.bsr, stars: n(p.stars), ratings: n(p.ratings),
      bulletPoints: arr(p.bulletPoints), ownAsin: g.ownAsin, role: asin === g.ownAsin ? 'own' : 'competitor',
      source: '演示数据', collectedAt: todayAt, demo: true
    });
  });

  store.save(s);
  return { ok: true, events: arr(s.monitorEvents).length, snapshots: s.monitorSnapshots.length,
    runs: s.monitorRuns.length };
}

module.exports = {
  RULE_TEMPLATES, FREQS, SITES,
  overview, groupDetail, saveGroup, removeGroup, toggleGroup, copyGroup,
  collect, collectKeywords, ruleSave, ruleRemove, ruleCopy, eventUpdate,
  notificationPush, notificationTest, taskCreate, reportMarkdown,
  seedDemo, clearDemo, seedDemoActivity, dueGroups, runDue,
  simulateTestChange, simulateTestKeyword, simulateTestFailure, ACCEPTANCE_MODE,
  runTestScriptStep, autoPushPending, buildCard, persistReview, modelEnrich,
  // 供测试与其它模块使用
  diffSnapshots, ruleMatches, analyzeChange, parseCoupon, toHandPrice,
  siteName, money
};
