/* 预警规则中心：把写死的 8 条风险规则改成可配置
 *
 * 每个规则要能配：
 *   开关 / 阈值 / 适用站点 / 适用 ASIN / 通知渠道 / 防重复间隔
 *
 * 关键设计（原型明确要求）：
 *   1) 默认规则只是模板，可按店铺、ASIN 分别覆盖
 *   2) 同一异常只生成一条事件（dedupeKey），持续命中只累加天数，不重复建事件
 *   3) 规则「能不能真正生效」取决于对应数据源是否接通——这一点必须在界面上说清楚，
 *      不能让用户以为打开开关就会报警
 */
'use strict';
const store = require('./store');
const U = require('./util');

function arr(x) { return Array.isArray(x) ? x : []; }
function num(x) { return (x === null || x === undefined || x === '') ? null : Number(x); }

/* 规则模板：available=数据源是否已接通，决定能不能真触发 */
const TEMPLATES = [
  {
    key: 'stock', name: '库存不足', level: 'P1', view: 'inventory',
    source: 'FBA 库存报表', available: false,
    metric: '可售天数', unit: '天', op: 'lt', threshold: 15,
    desc: '可售天数低于补货覆盖周期时提醒',
    why: '未接入 FBA 库存报表，无法计算可售天数'
  },
  {
    key: 'listing_cvr', name: 'Listing 转化下降', level: 'P1', view: 'listing',
    source: 'Business Reports', available: false,
    metric: '转化率', unit: '%', op: 'drop', threshold: 20,
    desc: '转化率较自身历史下降超过阈值，且满足最低样本量',
    why: '未接入 Sessions 与转化率数据'
  },
  {
    key: 'ads_acos', name: '广告 ACoS 超标', level: 'P2', view: 'keyword-monitor',
    source: 'Ads 报表', available: null,
    metric: 'ACoS', unit: '%', op: 'gt', threshold: 30,
    desc: 'ACoS 超过目标阈值，且达到最低花费与点击条件',
    why: '未导入广告报表；导入后可生效'
  },
  {
    key: 'kw_rank', name: '核心关键词排名下跌', level: 'P2', view: 'keyword-monitor',
    source: '西柚 MCP 排名快照', available: true,
    metric: '跌落名次', unit: '名', op: 'gt', threshold: 5,
    desc: '与上一检查点相比，自然排名下降超过设定名次',
    why: ''
  },
  {
    key: 'goal_lag', name: '销售目标落后', level: 'P2', view: 'goals',
    source: '目标管理 + 销售数据', available: false,
    metric: '进度差', unit: '%', op: 'lt', threshold: -5,
    desc: '目标完成率低于计划时间进度，落后超过阈值',
    why: '销售额未接入，无法计算目标完成率'
  },
  {
    key: 'review', name: '新增低星评论', level: 'P3', view: 'monitor',
    source: '评论数据', available: false,
    metric: '低星数量', unit: '条', op: 'gt', threshold: 0,
    desc: '出现新的 1-2 星评论时提醒',
    why: '评论采集未接入'
  },
  {
    key: 'promo', name: '促销计划不符', level: 'P3', view: 'monitor',
    source: '活动计划 + 促销状态', available: null,
    metric: '未生效活动', unit: '个', op: 'gt', threshold: 0,
    desc: '计划中的活动未生效或缺少可靠确认',
    why: '计划可展示，实际生效状态需人工核对'
  },
  {
    key: 'price', name: '价格或 Buy Box 异常', level: 'P2', view: 'competitor-monitor',
    source: '商品价格快照', available: true,
    metric: '偏离均价', unit: '%', op: 'gt', threshold: 35,
    desc: '价格偏离同组均价超过阈值，或 Buy Box 显著下降',
    why: ''
  }
];

/* 合并存储的覆盖配置与模板 */
function rulesOf(s) {
  const saved = arr(s.riskRules);
  return TEMPLATES.map(function (tpl) {
    const hit = saved.filter(function (r) { return r.key === tpl.key; })[0];
    return {
      key: tpl.key, name: tpl.name, level: tpl.level, view: tpl.view,
      source: tpl.source, available: tpl.available, why: tpl.why,
      metric: tpl.metric, unit: tpl.unit, op: tpl.op, desc: tpl.desc,
      enabled: hit ? hit.enabled !== false : true,
      threshold: hit && num(hit.threshold) !== null ? num(hit.threshold) : tpl.threshold,
      defaultThreshold: tpl.threshold,
      sites: (hit && arr(hit.sites).length) ? arr(hit.sites) : [],
      asins: (hit && arr(hit.asins).length) ? arr(hit.asins) : [],
      channels: (hit && arr(hit.channels).length) ? arr(hit.channels) : ['feishu'],
      cooldown: hit && num(hit.cooldown) !== null ? num(hit.cooldown) : 24,
      customized: !!hit,
      updatedAt: hit ? hit.updatedAt : null
    };
  });
}

function view(p) {
  p = p || {};
  const s = store.load();
  const rules = rulesOf(s);
  const events = arr(s.riskEvents);

  /* 每个规则命中多少事件、其中未关闭多少 */
  const withCount = rules.map(function (r) {
    const mine = events.filter(function (e) { return e.rule === r.key; });
    const open = mine.filter(function (e) { return e.status !== '已解决' && e.status !== '已忽略'; });
    return Object.assign({}, r, {
      hitCount: mine.length,
      openCount: open.length,
      /* 三种状态：可生效 / 待接入 / 已关闭 */
      state: !r.enabled ? 'off' : r.available === true ? 'active' : r.available === null ? 'partial' : 'waiting'
    });
  });

  const sites = {};
  arr(s.products).forEach(function (x) { if (x.site) sites[x.site] = (sites[x.site] || 0) + 1; });

  return {
    ok: true,
    generatedAt: U.now(),
    rules: withCount,
    summary: {
      total: withCount.length,
      active: withCount.filter(function (r) { return r.state === 'active'; }).length,
      waiting: withCount.filter(function (r) { return r.state === 'waiting'; }).length,
      partial: withCount.filter(function (r) { return r.state === 'partial'; }).length,
      off: withCount.filter(function (r) { return r.state === 'off'; }).length
    },
    options: {
      sites: Object.keys(sites).map(function (k) {
        const m = { US: '美国', JP: '日本', UK: '英国', DE: '德国' };
        return { key: k, name: m[k] || k, count: sites[k] };
      }),
      channels: [
        { key: 'feishu', name: '飞书' }, { key: 'dingtalk', name: '钉钉' }, { key: 'wecom', name: '企业微信' }
      ]
    }
  };
}

function save(p) {
  p = p || {};
  const key = String(p.key || '');
  if (!key) return { ok: false, error: '缺少规则标识' };
  const tpl = TEMPLATES.filter(function (t) { return t.key === key; })[0];
  if (!tpl) return { ok: false, error: '未知规则：' + key };

  const s = store.load();
  s.riskRules = arr(s.riskRules);
  const idx = s.riskRules.findIndex(function (r) { return r.key === key; });
  const before = idx >= 0 ? s.riskRules[idx] : null;
  const next = {
    key: key,
    enabled: p.enabled === undefined ? (before ? before.enabled !== false : true) : !!p.enabled,
    threshold: p.threshold === undefined ? (before ? before.threshold : tpl.threshold) : num(p.threshold),
    sites: p.sites === undefined ? (before ? arr(before.sites) : []) : arr(p.sites),
    asins: p.asins === undefined ? (before ? arr(before.asins) : []) : arr(p.asins),
    channels: p.channels === undefined ? (before ? arr(before.channels) : ['feishu']) : arr(p.channels),
    cooldown: p.cooldown === undefined ? (before ? before.cooldown : 24) : num(p.cooldown),
    updatedAt: U.now()
  };
  /* 注意：Number('abc') 是 NaN 而不是 null，必须用 isFinite 判断，否则非法值会被写进去 */
  if (next.threshold === null || !isFinite(next.threshold)) {
    return { ok: false, error: '阈值必须是有效数字' };
  }
  if (next.cooldown === null || !isFinite(next.cooldown) || next.cooldown < 1) {
    return { ok: false, error: '防重复间隔至少 1 小时，且必须是数字' };
  }
  if (next.sites.length && next.sites.some(function (x) { return !x; })) return { ok: false, error: '站点值无效' };

  if (idx >= 0) s.riskRules[idx] = next;
  else s.riskRules.push(next);
  store.save(s);
  return { ok: true, rule: next };
}

/* 恢复某条规则为默认模板 */
function reset(p) {
  p = p || {};
  const key = String(p.key || '');
  const s = store.load();
  s.riskRules = arr(s.riskRules).filter(function (r) { return r.key !== key; });
  store.save(s);
  return { ok: true };
}

/* 全部恢复默认 */
function resetAll() {
  const s = store.load();
  s.riskRules = [];
  store.save(s);
  return { ok: true };
}

module.exports = { view: view, save: save, reset: reset, resetAll: resetAll, TEMPLATES: TEMPLATES };
