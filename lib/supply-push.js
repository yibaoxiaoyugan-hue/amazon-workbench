/* 供应链预警推送（飞书 / 钉钉 / 企业微信）
 *
 * 设计原则：
 *   1) 三种群机器人的报文格式完全不同，必须分别拼，不能用一份 JSON 群发。
 *   2) 未配置 Webhook 时明确报「未配置」，不假装发送成功 —— 运营以为推了、
 *      实际没推，比不推更危险。
 *   3) 推送要有节流：同一个预警在冷却期内不重复打扰。
 *   4) 每次推送都留记录，能查到「什么时候推了什么、成功没成功」。
 */
'use strict';
const store = require('./store');
const U = require('./util');

const CHANNELS = [
  { key: 'feishu', name: '飞书', hint: '群设置 → 群机器人 → 添加自定义机器人，复制 Webhook 地址' },
  { key: 'dingtalk', name: '钉钉', hint: '群设置 → 智能群助手 → 添加机器人 → 自定义，复制 Webhook 地址' },
  { key: 'wecom', name: '企业微信', hint: '群设置 → 群机器人 → 添加机器人，复制 Webhook 地址' }
];

function arr(x) { return Array.isArray(x) ? x : []; }
function num(x, d) { const n = Number(x); return isFinite(n) ? n : (d || 0); }

/* ---------------- 配置 ---------------- */
function getSettings() {
  const s = store.load();
  const cfg = s.supplyPush || {};
  return {
    ok: true,
    channels: CHANNELS.map(function (c) {
      const hit = arr(cfg.channels).find(function (x) { return x.key === c.key; }) || {};
      return {
        key: c.key, name: c.name, hint: c.hint,
        webhook: hit.webhook || '',
        enabled: hit.enabled !== false && !!hit.webhook,
        /* 只回显域名和后 6 位，避免把完整 webhook 明文暴露在界面上 */
        masked: maskUrl(hit.webhook || '')
      };
    }),
    levels: cfg.levels || ['red', 'orange'],
    cooldownHours: num(cfg.cooldownHours, 6),
    quietStart: cfg.quietStart || '',
    quietEnd: cfg.quietEnd || ''
  };
}

function maskUrl(u) {
  const s = String(u || '');
  if (!s) return '';
  const tail = s.slice(-6);
  return 'https://…/' + tail;
}

function saveSettings(p) {
  p = p || {};
  const s = store.load();
  const cur = s.supplyPush || {};
  const list = arr(p.channels).map(function (c) {
    const old = arr(cur.channels).find(function (x) { return x.key === c.key; }) || {};
    /* webhook 传空表示沿用原值；传 __clear__ 表示清空 */
    let webhook = old.webhook || '';
    if (c.webhook === '__clear__') webhook = '';
    else if (typeof c.webhook === 'string' && c.webhook.trim()) webhook = c.webhook.trim();
    if (webhook && !/^https:\/\//i.test(webhook)) {
      throw new Error((CHANNELS.find(function (x) { return x.key === c.key; }) || {}).name + ' 的 Webhook 必须以 https:// 开头');
    }
    return { key: c.key, webhook: webhook, enabled: c.enabled !== false && !!webhook };
  });
  s.supplyPush = {
    channels: list,
    levels: arr(p.levels).length ? arr(p.levels) : (cur.levels || ['red', 'orange']),
    cooldownHours: p.cooldownHours !== undefined ? num(p.cooldownHours, 6) : num(cur.cooldownHours, 6),
    quietStart: p.quietStart !== undefined ? p.quietStart : (cur.quietStart || ''),
    quietEnd: p.quietEnd !== undefined ? p.quietEnd : (cur.quietEnd || '')
  };
  store.save(s);
  return { ok: true, settings: getSettings() };
}

/* ---------------- 报文拼装 ---------------- */
/* 飞书：post 富文本，支持标题 + 多行 + 链接按钮 */
function buildFeishu(alert) {
  /* 飞书的 title 字段已经显示标题，正文里不再重复一遍，
     只在正文首行放等级标记，避免同一条消息标题出现两次。 */
  const lines = [alert.levelLabel];
  arr(alert.fields).forEach(function (f) {
    lines.push(f.label + '：' + f.value);
  });
  if (alert.suggest) lines.push('\n**AI 建议**\n' + alert.suggest);
  return {
    msg_type: 'post',
    content: {
      post: {
        zh_cn: {
          title: alert.title,
          content: lines.map(function (l) { return [{ tag: 'text', text: l }]; })
        }
      }
    }
  };
}

/* 钉钉：markdown，msgtype + text */
function buildDingtalk(alert) {
  const lines = ['### ' + alert.levelLabel + '｜' + alert.title, ''];
  arr(alert.fields).forEach(function (f) {
    lines.push('- **' + f.label + '**：' + f.value);
  });
  if (alert.suggest) lines.push('', '**AI 建议**', '', alert.suggest);
  return { msgtype: 'markdown', markdown: { title: alert.title, text: lines.join('\n') } };
}

/* 企业微信：markdown，同钉钉但字段名不同 */
function buildWecom(alert) {
  const lines = ['### ' + alert.levelLabel + '｜' + alert.title, ''];
  arr(alert.fields).forEach(function (f) {
    lines.push('> ' + f.label + '：' + f.value);
  });
  if (alert.suggest) lines.push('', '**AI 建议**', '', alert.suggest);
  return { msgtype: 'markdown', markdown: { content: lines.join('\n') } };
}

const BUILDERS = { feishu: buildFeishu, dingtalk: buildDingtalk, wecom: buildWecom };

/* ---------------- 发送 ---------------- */
async function postJson(url, body) {
  const ctrl = new AbortController();
  const timer = setTimeout(function () { ctrl.abort(); }, 10000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal
    });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch (e) { data = { raw: text.slice(0, 300) }; }
    return { ok: res.ok, status: res.status, data: data };
  } catch (e) {
    return { ok: false, status: 0, error: e.name === 'AbortError' ? '请求超时（10 秒）' : e.message };
  } finally {
    clearTimeout(timer);
  }
}

/* 各平台成功判定的字段不一样，必须分别看 */
function isSuccess(channel, r) {
  if (!r.ok) return false;
  const d = r.data || {};
  if (channel === 'feishu') return num(d.code, d.StatusCode === undefined ? 0 : d.StatusCode) === 0;
  if (channel === 'dingtalk') return num(d.errcode, 0) === 0;
  if (channel === 'wecom') return num(d.errcode, 0) === 0;
  return true;
}

/* 单渠道发送（不发也算成功：未配置就跳过，但要记录 skipped） */
async function sendOne(ch, alert) {
  const build = BUILDERS[ch.key];
  if (!build) return { channel: ch.key, status: 'fail', error: '未知渠道' };
  if (!ch.webhook) return { channel: ch.key, status: 'skip', error: '未配置 Webhook' };
  const r = await postJson(ch.webhook, build(alert));
  const good = isSuccess(ch.key, r);
  return {
    channel: ch.key,
    status: good ? 'ok' : 'fail',
    error: good ? null : ((r.data && (r.data.msg || r.data.errmsg)) || r.error || ('HTTP ' + r.status))
  };
}

/* 推送一条预警到所有启用的渠道，并留记录 */
async function push(alert) {
  const cfg = getSettings();
  const targets = cfg.channels.filter(function (c) { return c.enabled && c.webhook; });
  if (!targets.length) {
    return { ok: false, sent: 0, results: [], error:
      '还没有配置任何推送渠道。请到「策略配置 → 推送设置」填入飞书/钉钉/企业微信的 Webhook 地址。' };
  }
  const results = [];
  for (const ch of targets) {
    results.push(await sendOne(ch, alert));
  }
  const okN = results.filter(function (x) { return x.status === 'ok'; }).length;

  /* 留痕：便于排查「到底推没推出去」 */
  const s = store.load();
  s.supplyPushLogs = arr(s.supplyPushLogs);
  s.supplyPushLogs.unshift({
    id: U.id('push'), at: new Date().toISOString(),
    /* alertKey 用于冷却期判断，必须落盘，否则每次扫描都会重复推同一条 */
    alertKey: alert.key || alert.title,
    title: alert.title, level: alert.level, levelLabel: alert.levelLabel,
    results: results.map(function (x) {
      return { channel: x.channel, status: x.status, error: x.error || null };
    }),
    okCount: okN
  });
  s.supplyPushLogs = s.supplyPushLogs.slice(0, 200);
  store.save(s);

  return {
    ok: okN > 0, sent: okN, results: results,
    error: okN > 0 ? null : results.map(function (x) { return x.channel + '：' + (x.error || '失败'); }).join('；')
  };
}

/* 测试发送：不写业务记录，用一条样例预警 */
async function testSend(p) {
  const cfg = getSettings();
  const key = (p && p.channel) || '';
  const ch = cfg.channels.find(function (c) { return c.key === key; });
  if (!ch) return { ok: false, error: '未知渠道：' + key };
  if (!ch.webhook) return { ok: false, error: ch.name + ' 还没填 Webhook 地址' };
  const r = await sendOne(ch, {
    level: 'red', levelLabel: '🔴 紧急', title: '羊帆出海｜推送测试',
    fields: [
      { label: '说明', value: '这是一条测试消息，收到说明 Webhook 配置正确' },
      { label: '时间', value: new Date().toISOString().slice(0, 16).replace('T', ' ') }
    ],
    suggest: '无需处理。若不想再收到推送，可到「策略配置 → 推送设置」关闭该渠道。'
  });
  return { ok: r.status === 'ok', error: r.error, channel: ch.name };
}

/* 从库存状态生成预警（供扫描任务调用） */
function buildAlertFromSku(row) {
  if (row.tags && row.tags.indexOf('risk') >= 0) {
    return {
      level: 'red', levelLabel: '🔴 紧急断货预警', key: 'risk:' + row.id,
      title: row.site + '站 ' + row.name + ' 预计 ' + row.daysLeft + ' 天后断货',
      fields: [
        { label: '店铺', value: row.shop || '—' },
        { label: '产品', value: row.name },
        { label: '当前库存', value: row.fbaAvailable + ' 件' },
        { label: '预测日销', value: (row.dailyAvg || 0) + ' 件' },
        { label: '预计可售', value: row.daysLeft + ' 天' }
      ],
      suggest: '请尽快安排发货或空运补货，并确认物流渠道能在库存耗尽前完成上架。'
    };
  }
  if (row.tags && row.tags.indexOf('over') >= 0) {
    return {
      level: 'amber', levelLabel: '🟡 库存积压提醒', key: 'over:' + row.id,
      title: row.name + ' 库存可售 ' + row.daysLeft + ' 天，建议暂停采购',
      fields: [
        { label: '产品', value: row.name },
        { label: 'FBA可售', value: row.fbaAvailable + ' 件' },
        { label: '预计可售', value: row.daysLeft + ' 天' }
      ],
      suggest: '建议暂停采购，并制定清库存方案。'
    };
  }
  return null;
}

/* 扫描并对未在冷却期内的预警逐条推送 */
async function scanAndPush(p) {
  p = p || {};
  const core = require('./supply-core');
  let s = core.load();
  if (!arr(s.skus).length) {
    try { require('./supply-seed').seed(); s = core.load(); } catch (e) { /* 忽略 */ }
  }
  const cfg = getSettings();
  const levels = arr(cfg.levels).length ? cfg.levels : ['red', 'orange'];
  const cooldownMs = num(cfg.cooldownHours, 6) * 3600000;

  /* 冷却期内推过的 key 不再推 */
  const recent = {};
  arr(store.load().supplyPushLogs).forEach(function (log) {
    if (Date.now() - new Date(log.at).getTime() > cooldownMs) return;
    if (arr(log.results).some(function (r) { return r.status === 'ok'; })) {
      recent[log.alertKey || log.title] = true;
    }
  });

  const targets = [];
  arr(s.skus).forEach(function (sku) {
    const st = core.stockStatus(sku);
    const row = Object.assign({}, sku, { tags: st.tags, daysLeft: st.days });
    const a = buildAlertFromSku(row);
    if (!a) return;
    if (levels.indexOf(a.level) < 0) return;
    if (recent[a.key]) return;
    targets.push(a);
  });

  /* 静默时段不打扰 */
  if (inQuiet(cfg)) {
    return { ok: true, sent: 0, skipped: targets.length, quiet: true,
      message: '当前处于静默时段（' + cfg.quietStart + '–' + cfg.quietEnd + '），未推送' };
  }

  const out = [];
  for (const a of targets) {
    const r = await push(a);
    out.push({ title: a.title, ok: r.ok, sent: r.sent, error: r.error });
  }
  return {
    ok: out.some(function (x) { return x.ok; }) || !out.length,
    total: targets.length,
    sent: out.reduce(function (acc, x) { return acc + (x.sent || 0); }, 0),
    items: out,
    message: targets.length ? ('扫描到 ' + targets.length + ' 条预警') : '没有需要推送的新预警'
  };
}

function inQuiet(cfg) {
  if (!cfg.quietStart || !cfg.quietEnd) return false;
  const now = new Date();
  const cur = now.getHours() * 60 + now.getMinutes();
  const toMin = function (t) {
    const m = String(t).match(/^(\d{1,2}):(\d{2})$/);
    return m ? num(m[1]) * 60 + num(m[2]) : null;
  };
  const a = toMin(cfg.quietStart), b = toMin(cfg.quietEnd);
  if (a === null || b === null) return false;
  /* 跨天（如 22:00–08:00） */
  return a <= b ? (cur >= a && cur < b) : (cur >= a || cur < b);
}

function logs() {
  const s = store.load();
  return { ok: true, logs: arr(s.supplyPushLogs).slice(0, 50) };
}

module.exports = { CHANNELS, getSettings, saveSettings, push, testSend, scanAndPush, buildAlertFromSku, logs, inQuiet };
