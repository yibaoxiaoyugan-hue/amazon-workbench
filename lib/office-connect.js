/* 办公软件连接中心 · 飞书（群机器人 + 企业自建应用）/ 钉钉 / 企微 真实接入
 *
 * 真实能力：
 *  1) 群机器人模式：保存 Webhook / 签名密钥，按官方签名算法签名后真实 POST
 *  2) 企业自建应用模式（飞书）：app_id/app_secret → tenant_access_token（缓存刷新）
 *     → POST /open-apis/im/v1/messages?receive_id_type=... 真实投递到指定人/群
 *  3) 凭证（Webhook / secret / app_secret / receive_id）只写 secrets.json，db 与前端只见脱敏值
 *  4) 消息记录只来自真实发送结果，失败就记失败，绝不伪造「已发送」
 *
 * 未实现（如实说明）：事件订阅回调（在飞书里回话让助手干活）需要额外配置请求地址与验签，本版本不做。
 */
'use strict';
const https = require('https');
const crypto = require('crypto');
const store = require('./store');
const U = require('./util');
const vault = require('./crypto-vault');

const FEISHU_API = 'https://open.feishu.cn/open-apis';
/* tenant_access_token 缓存：key = app_id，提前 2 分钟过期 */
const TOKEN_CACHE = {};

const PLATFORMS = [
  { key: 'feishu', name: '飞书', short: '飞', color: '#3370ff',
    webhook: '自定义机器人 Webhook / 企业自建应用', advanced: '事件订阅 + 双向回调',
    scope: '群机器人或自建应用均可发消息；自建应用可发给指定人（无需建群）',
    hostHint: 'open.feishu.cn / open.larksuite.com',
    example: 'https://open.feishu.cn/open-apis/bot/v2/hook/xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx',
    security: { secret: true, keyword: false },
    steps: [
      '在飞书群里点右上角「···」→ 设置 → 群机器人 → 添加 → 自定义机器人',
      '复制「Webhook 地址」；如果开启了签名校验，把「签名校验」密钥一起填上',
      '保存后系统会真实发一条测试消息，群里收到才算连接成功'
    ],
    openUrl: 'https://open.feishu.cn/app',
    modes: [
      { key: 'app', name: '企业自建应用（可发给指定个人，推荐无内部群时使用）' },
      { key: 'webhook', name: '群自定义机器人（需要有一个群）' }
    ],
    help: '自建应用：飞书开放平台 → 创建企业自建应用 → 开启机器人能力 → 权限加 im:message → 创建版本并等管理员审核 → 复制 App ID / App Secret' },
  { key: 'dingtalk', name: '钉钉', short: '钉', color: '#1677ff',
    webhook: '群机器人 Webhook', advanced: '企业内部应用 + 事件订阅 + 回调',
    scope: '群机器人可发消息；双向对话与审批回调需企业应用授权',
    hostHint: 'oapi.dingtalk.com',
    example: 'https://oapi.dingtalk.com/robot/send?access_token=xxxxxxxxxxxxxxxxxxxx',
    security: { secret: true, keyword: true },
    steps: [
      '钉钉群 → 群设置 → 机器人 → 添加机器人 → 自定义（通过 Webhook 接入）',
      '安全设置里勾了「加签」就填签名密钥；勾了「自定义关键词」就填同一个关键词',
      '复制 Webhook（含 access_token），保存后由系统真实发一条测试消息'
    ],
    openUrl: 'https://open-dev.dingtalk.com',
    help: '钉钉群 → 群设置 → 智能群助手 → 添加机器人 → 自定义（通过 Webhook 接入）→ 复制 Webhook（含 access_token）' },
  { key: 'wecom', name: '企业微信', short: '企', color: '#07c160',
    webhook: '群机器人 Webhook', advanced: '自建应用 + 消息事件 + 回调',
    scope: '群机器人可发消息；双向对话与审批回调需企业应用授权',
    hostHint: 'qyapi.weixin.qq.com',
    example: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx',
    security: { secret: false, keyword: false },
    steps: [
      '企业微信群 → 群机器人 → 添加 → 新建机器人，设置名称与头像',
      '复制「Webhook 地址」（带 key= 参数的那一串，整段都要）',
      '保存后系统会真实发一条测试消息；企业微信单条消息上限 4096 字节，超长会自动截断'
    ],
    openUrl: 'https://developer.work.weixin.qq.com',
    help: '企业微信群 → 群机器人 → 添加 → 复制 Webhook 地址（key=...）' }
];

const CAPABILITIES = [
  { key: 'app', name: '应用连接', desc: '飞书（群机器人 / 企业自建应用）、钉钉、企业微信', status: 'config' },
  { key: 'bot', name: '机器人管理', desc: '群机器人 Webhook、签名密钥、自定义关键词', status: 'real' },
  { key: 'group', name: '群组绑定', desc: '指定 Agent 对应的工作群', status: 'config' },
  { key: 'tpl', name: '汇报模板', desc: '日报、周报、月报、异常提醒', status: 'config' },
  { key: 'route', name: '消息路由', desc: '不同业务消息发送给不同人员', status: 'plan' },
  { key: 'remote', name: '远程任务', desc: '接收办公软件中的用户指令', status: 'plan' },
  { key: 'approval', name: '审批回调', desc: '将审批结果同步至工作台', status: 'plan' },
  { key: 'logs', name: '消息记录', desc: '发送内容、时间、接收对象、接口响应', status: 'real' },
  { key: 'retry', name: '失败重试', desc: '消息发送失败后的补偿机制', status: 'config' },
  { key: 'security', name: '安全管理', desc: '凭证仅服务端保存、前端脱敏展示', status: 'real' }
];

const TEMPLATES = [
  { key: 'daily', name: '日报', freq: '每日', desc: '当日完成任务、核心指标、异常与成果' },
  { key: 'weekly', name: '周报', freq: '每周', desc: '本周汇总、趋势与下周计划' },
  { key: 'monthly', name: '月报', freq: '每月', desc: '月度经营总结与下月重点' },
  { key: 'alert', name: '异常提醒', freq: '即时', desc: '重大异常立即推送相关责任人' }
];

const ROUTES = [
  { key: 'ops', name: '业务消息', target: '对应业务群', desc: '广告 → 广告运营群；库存 → 供应链群', status: 'config' },
  { key: 'approval', name: '审批消息', target: '负责人', desc: '待审核事项推送给对应负责人', status: 'plan' },
  { key: 'alert', name: '异常告警', target: '值班群', desc: '重大异常即时推送', status: 'config' },
  { key: 'report', name: '汇报消息', target: '管理层群', desc: '总助手汇总后发送管理层', status: 'plan' }
];

const SAMPLE_PREVIEW = [
  {
    id: 'sample-ads', office: 'feishu', agent: 'AI 广告优化师', role: '应用机器人', time: '09:30',
    title: '日本站广告运营日报', dateLabel: '示例预览 · 非真实发送记录',
    metrics: [{ label: '广告花费', value: '¥32,580' }, { label: '广告销售额', value: '¥125,800' }],
    sections: [{ title: '示例结构', items: ['用于说明卡片版式，不代表任何真实数据'] }],
    actions: ['查看完整报告'], sample: true
  },
  {
    id: 'sample-chief', office: 'feishu', agent: 'AI 总司令', role: '应用机器人', time: '18:00',
    title: '今日经营与 AI 工作总结', dateLabel: '示例预览 · 非真实发送记录',
    stats: [{ label: '工作任务', value: '—' }, { label: '已完成', value: '—' }, { label: '待审核', value: '—' }],
    sections: [{ title: '示例结构', items: ['此处仅说明卡片版式，不代表任何真实经营数据'] }],
    actions: ['查看全部 Agent 工作成果'], sample: true
  }
];

function platformName(key) {
  const p = PLATFORMS.find(function (x) { return x.key === key; });
  return p ? p.name : key;
}
function platformOf(key) {
  return PLATFORMS.find(function (x) { return x.key === key; }) || null;
}

/* ---------- 凭证：只存 secrets.json，db 里只留脱敏信息 ---------- */
function maskWebhook(url) {
  const s = String(url || '');
  if (!s) return '';
  try {
    const u = new URL(s);
    const at = u.searchParams.get('access_token');
    const kk = u.searchParams.get('key');
    const q = [];
    if (at) q.push('access_token=****' + at.slice(-6));
    if (kk) q.push('key=****' + kk.slice(-6));
    return u.origin + u.pathname.replace(/[0-9a-f]{8,}/gi, '********') +
      (q.length ? '?' + q.join('&') : '') + '（已隐藏）';
  } catch (e) {
    return s.slice(0, 12) + '****（已隐藏）';
  }
}

/* 凭证写 secrets.json（不进 db.json，也不返回给前端） */
function saveSecret(key, data) {
  const all = store.getSecrets();
  all.office = all.office || {};
  const enc = {};
  Object.keys(data || {}).forEach(function (k) { enc[k] = typeof data[k] === 'string' ? vault.seal(data[k]) : data[k]; });
  all.office[key] = Object.assign({}, all.office[key] || {}, enc);
  store.setSecrets(all);
  return true;
}
function officeSecret(key) {
  const all = store.getSecrets();
  const row = (all.office && all.office[key]) || null;
  if (!row) return null;
  const dec = {};
  Object.keys(row).forEach(function (k) { dec[k] = typeof row[k] === 'string' ? vault.open(row[k]) : row[k]; });
  return dec;
}

/* ---------- HTTP ---------- */
/* 通用 JSON 请求：支持自定义方法与请求头（自建应用要带 Authorization） */
function httpJson(url, method, body, headers, timeoutMs) {
  return new Promise(function (resolve, reject) {
    let u;
    try { u = new URL(url); } catch (e) { return reject(new Error('接口地址无效')); }
    const payload = body === undefined || body === null ? '' : JSON.stringify(body);
    const h = Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers || {});
    if (payload) h['Content-Length'] = Buffer.byteLength(payload);
    const req = https.request({
      hostname: u.hostname, port: u.port || 443, path: u.pathname + u.search,
      method: method || 'POST', headers: h
    }, function (res) {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', function (d) { buf += d; if (buf.length > 200000) req.destroy(new Error('响应过大')); });
      res.on('end', function () {
        let json = null;
        try { json = JSON.parse(buf); } catch (e) { /* 保留原文 */ }
        resolve({ status: res.statusCode, json: json, text: buf.slice(0, 800) });
      });
    });
    req.setTimeout(timeoutMs || 15000, function () { req.destroy(new Error('请求超时（' + (timeoutMs || 15000) + 'ms）')); });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function postJson(url, body, timeoutMs) {
  return new Promise(function (resolve, reject) {
    let u;
    try { u = new URL(url); } catch (e) { return reject(new Error('Webhook 地址无效')); }
    httpJson(url, 'POST', body, null, timeoutMs).then(resolve, reject);
  });
}

/* ---------- 飞书企业自建应用通道 ---------- */
/* tenant_access_token（企业自用，2 小时有效；缓存并提前刷新） */
async function tenantToken(appId, appSecret) {
  const c = TOKEN_CACHE[appId];
  if (c && c.expireAt > Date.now() + 120000) return c.token;
  const r = await httpJson(FEISHU_API + '/auth/v3/tenant_access_token/internal', 'POST',
    { app_id: appId, app_secret: appSecret });
  const j = r.json || {};
  if (r.status !== 200 || j.code !== 0 || !j.tenant_access_token) {
    throw new Error('获取 tenant_access_token 失败：' + (j.msg || ('HTTP ' + r.status)) +
      (j.code ? '（code ' + j.code + '）' : ''));
  }
  TOKEN_CACHE[appId] = {
    token: j.tenant_access_token,
    expireAt: Date.now() + (Number(j.expire) || 7200) * 1000
  };
  return j.tenant_access_token;
}

/* 通过自建应用发送：receiveIdType 支持 email / open_id / user_id / union_id / chat_id */
async function sendByApp(appId, appSecret, receiveIdType, receiveId, payload) {
  const token = await tenantToken(appId, appSecret);
  const type = receiveIdType || 'email';
  const msgType = payload.msg_type || 'text';
  let content;
  if (msgType === 'interactive') content = JSON.stringify(payload.card || {});
  else content = JSON.stringify(payload.content || {});
  const r = await httpJson(
    FEISHU_API + '/im/v1/messages?receive_id_type=' + encodeURIComponent(type),
    'POST',
    { receive_id: receiveId, msg_type: msgType, content: content },
    { Authorization: 'Bearer ' + token }
  );
  const j = r.json || {};
  const ok = r.status >= 200 && r.status < 300 && j.code === 0;
  return {
    ok: ok, status: r.status, response: r.json || r.text,
    messageId: (j.data && j.data.message_id) || null,
    errmsg: ok ? '' : (j.msg || ('HTTP ' + r.status) + (j.code ? '（code ' + j.code + '）' : ''))
  };
}

/* 自建应用探针：取应用自身信息 + 机器人所在群列表（帮用户拿到 chat_id） */
async function appProbe(appId, appSecret) {
  const token = await tenantToken(appId, appSecret);
  const auth = { Authorization: 'Bearer ' + token };
  const out = { ok: true, app: null, chats: [], note: '' };
  try {
    const a = await httpJson(FEISHU_API + '/application/v6/applications/' + encodeURIComponent(appId) +
      '?lang=zh_cn', 'GET', null, auth);
    if (a.json && a.json.code === 0) out.app = { name: (a.json.data && a.json.data.app && a.json.data.app.app_name) || '' };
  } catch (e) { /* 无权限读应用信息不算失败 */ }
  try {
    const c = await httpJson(FEISHU_API + '/im/v1/chats?page_size=20', 'GET', null, auth);
    if (c.json && c.json.code === 0) {
      out.chats = ((c.json.data && c.json.data.items) || []).map(function (x) {
        return { chatId: x.chat_id, name: x.name || x.chat_id, owner: x.owner_id || '' };
      });
    } else if (c.json) {
      out.note = '读取群列表失败（' + (c.json.msg || c.json.code) + '），可用 email / open_id 直接发给个人';
    }
  } catch (e) { out.note = e.message; }
  return out;
}


/* 飞书签名：timestamp + "\n" + secret 作为 key，对空串做 HMAC-SHA256 后 base64 */
function feishuSign(secret, timestamp) {
  const key = timestamp + '\n' + secret;
  return crypto.createHmac('sha256', key).update('').digest('base64');
}
/* 钉钉签名：以 secret 为 key，对 timestamp + "\n" + secret 做 HMAC-SHA256，base64 后 urlencode */
function dingSign(secret, timestamp) {
  const str = timestamp + '\n' + secret;
  const sign = crypto.createHmac('sha256', secret).update(str).digest('base64');
  return encodeURIComponent(sign);
}

/* 标准飞书消息体（文本） */
function feishuText(text) {
  return { msg_type: 'text', content: { text: text } };
}
/* 监控卡片 → 飞书 interactive 卡片 */
function feishuCard(card) {
  const blocks = [];
  blocks.push({ tag: 'div', text: { tag: 'lark_md', content: '**' + (card.title || 'asin竞品监控提醒') + '**' } });
  (card.sections || []).forEach(function (s) {
    const lines = (s.items || []).map(function (x) { return '· ' + x; }).join('\n');
    blocks.push({ tag: 'div', text: { tag: 'lark_md', content: '**' + s.title + '**\n' + lines } });
  });
  if (card.note) blocks.push({ tag: 'note', elements: [{ tag: 'plain_text', content: String(card.note) }] });
  return {
    msg_type: 'interactive',
    card: { config: { wide_screen_mode: true }, header: { template: 'purple',
      title: { tag: 'plain_text', content: card.title || 'asin竞品监控提醒' } }, elements: blocks }
  };
}
/* 钉钉 / 企微 markdown（两家语法基本一致：### 标题、**粗体**、· 列表、> 引用）
 * 关键词安全策略：钉钉若设了「自定义关键词」，消息里必须含该词，否则 errcode 310000。
 * 这里把关键词补进标题行，保证不会被拦。 */
function dingMarkdown(card, keyword) {
  const kw = String(keyword || '').trim();
  let title = card.title || 'asin竞品监控提醒';
  if (kw && title.indexOf(kw) < 0) title = title + '｜' + kw;
  const lines = ['### ' + title];
  (card.sections || []).forEach(function (s) {
    lines.push('**' + s.title + '**');
    (s.items || []).forEach(function (x) { lines.push('· ' + x); });
    lines.push('');
  });
  if (card.note) lines.push('> ' + card.note);
  let text = lines.join('\n');
  if (kw && text.indexOf(kw) < 0) text = text + '\n\n' + kw;
  // 钉钉 markdown 上限 20000 字符，超出截断并提示
  if (text.length > 19500) text = text.slice(0, 19500) + '\n\n（内容过长已截断，完整内容请回工作台查看）';
  return { msgtype: 'markdown', markdown: { title: title, text: text } };
}

/* 企业微信群机器人只吃 markdown（上限 4096 字节），这里统一把 text / markdown 归一化成 content */
function wecomContent(payload) {
  const p = payload || {};
  let text = '';
  if (p.msgtype === 'markdown') text = (p.markdown && (p.markdown.content || p.markdown.text)) || '';
  else if (p.msgtype === 'text') text = (p.text && (p.text.content || p.text.text)) || '';
  else text = (p.markdown && (p.markdown.content || p.markdown.text)) ||
    (p.text && p.text.content) || (p.content && p.content.text) || '';
  text = String(text || '').trim();
  if (!text) text = '（消息内容为空）';
  /* 4096 字节上限：按字符截断到安全长度，避免被企微直接拒绝 */
  if (Buffer.byteLength(text, 'utf8') > 3900) {
    let cut = text;
    while (Buffer.byteLength(cut, 'utf8') > 3800) cut = cut.slice(0, -40);
    text = cut + '\n\n（内容过长已截断，完整内容请回工作台查看）';
  }
  return text;
}

/* 真实发送：返回 { ok, status, response } */
async function deliver(conn, payload) {
  const sec = officeSecret(conn.key) || {};
  const mode = conn.mode || (sec.appId ? 'app' : 'webhook');

  /* 模式一：企业自建应用（app_id / app_secret → tenant_access_token → im/v1/messages） */
  if (mode === 'app') {
    const appId = sec.appId || '';
    const appSecret = sec.appSecret || '';
    const receiveId = sec.receiveId || '';
    const receiveIdType = sec.receiveIdType || 'email';
    if (!appId || !appSecret) {
      return { ok: false, status: 0, response: null, errmsg: '未找到自建应用凭证（App ID / App Secret），请重新填写并保存' };
    }
    if (!receiveId) {
      return { ok: false, status: 0, response: null, errmsg: '未设置接收对象（email / open_id / chat_id），请重新填写并保存' };
    }
    try {
      return await sendByApp(appId, appSecret, receiveIdType, receiveId, payload);
    } catch (e) {
      return { ok: false, status: 0, response: null, errmsg: e.message };
    }
  }

  /* 模式二：群自定义机器人 Webhook */
  // 明文 Webhook 只存在 secrets.json，db 里只有 webhookMasked：这里必须回读凭证
  let url = sec.webhook || conn.webhook || '';
  if (!url) return { ok: false, status: 0, response: null, errmsg: '未找到该连接的 Webhook 凭证，请重新填写并保存' };
  let body = payload;
  if (conn.key === 'feishu') {
    if (sec.secret) {
      const ts = String(Math.floor(Date.now() / 1000));
      body = Object.assign({ timestamp: ts, sign: feishuSign(sec.secret, ts) }, payload);
    }
  } else if (conn.key === 'dingtalk') {
    if (sec.secret) {
      const ts = String(Date.now());
      const sign = dingSign(sec.secret, ts);
      url = url + (url.indexOf('?') >= 0 ? '&' : '?') + 'timestamp=' + ts + '&sign=' + sign;
    }
  } else if (conn.key === 'wecom') {
    // 企业微信机器人：{ msgtype: 'markdown', markdown: { content } }
    body = { msgtype: 'markdown', markdown: { content: wecomContent(payload) } };
  }
  const r = await postJson(url, body);
  const j = r.json || {};
  let ok = r.status >= 200 && r.status < 300;
  if (conn.key === 'feishu') ok = ok && (j.code === 0 || j.StatusCode === 0 || j.statusCode === 0);
  if (conn.key === 'dingtalk') ok = ok && (j.errcode === 0);
  if (conn.key === 'wecom') ok = ok && (j.errcode === 0);
  return { ok: ok, status: r.status, response: r.json || r.text,
    errmsg: j.msg || j.errmsg || j.message || (ok ? '' : r.text) };
}

/* 记录一条真实发送结果 */
function record(row) {
  const s = store.load();
  s.officeMessages = Array.isArray(s.officeMessages) ? s.officeMessages : [];
  s.officeMessages.unshift(Object.assign({ id: U.id('omsg'), at: U.now() }, row));
  if (s.officeMessages.length > 300) s.officeMessages = s.officeMessages.slice(0, 300);
  store.save(s);
  return row;
}

function connections() {
  const s = store.load();
  return (Array.isArray(s.officeConnections) ? s.officeConnections : []).filter(function (c) { return c && c.key; });
}

function status() {
  const list = connections();
  const platforms = PLATFORMS.map(function (p) {
    const c = list.find(function (x) { return x.key === p.key; }) || null;
    const sec = officeSecret(p.key) || {};
    const mode = c ? (c.mode || (c.appMasked ? 'app' : 'webhook')) : 'webhook';
    const savedConfig = !!(c && (c.webhookMasked || c.appMasked));
    return Object.assign({}, p, {
      mode: mode,
      modeName: c ? (mode === 'app' ? '企业自建应用' : '群自定义机器人') : '未配置',
      connected: !!(c && c.verified),
      savedConfig: savedConfig,
      connName: c ? c.name : '',
      target: c ? c.target : '',
      webhookMasked: c ? c.webhookMasked : '',
      appMasked: c ? c.appMasked : '',
      receiveIdType: c ? c.receiveIdType : '',
      receiveIdMasked: c ? c.receiveIdMasked : '',
      hasSecret: !!(sec.secret || sec.appSecret),
      hasWebhook: !!sec.webhook,
      hasKeyword: !!sec.keyword,
      keywordMasked: sec.keyword ? (String(sec.keyword).slice(0, 2) + '***') : '',
      connectedAt: c && c.verifiedAt ? c.verifiedAt : null,
      savedAt: c ? (c.updatedAt || c.createdAt || null) : null,
      lastTestAt: c ? c.lastTestAt : null,
      lastError: c ? c.lastError : '',
      example: p.example,
      steps: p.steps,
      security: p.security,
      openUrl: p.openUrl,
      note: !c
        ? (p.modes
          ? '未配置：填群机器人 Webhook（有内部群），或用企业自建应用的 App ID / App Secret 直接发给个人。保存后会真实发一条测试消息。'
          : '未配置：填入群机器人 Webhook 后保存，系统会真实发一条测试消息，群里收到才算连上。')
        : (c.verified
          ? '已连接：' + (mode === 'app'
            ? '自建应用凭证有效，消息可发往 ' + (c.receiveIdMasked || c.target || '指定对象')
            : 'Webhook 可用，消息可发到 ' + (c.target || '已绑定的群')) + '，最近一次测试推送成功。'
          : '已保存配置，但测试推送未通过：' + (c.lastError || '请点「发送测试消息」重试'))
    });
  });
  const connectedCount = platforms.filter(function (p) { return p.connected; }).length;
  return {
    ok: true, platforms: platforms, connectedCount: connectedCount,
    capabilities: CAPABILITIES, templates: TEMPLATES, routes: ROUTES,
    messages: messageList(), samplePreview: SAMPLE_PREVIEW,
    note: connectedCount
      ? '已连接 ' + connectedCount + ' 个办公软件渠道：消息通过群机器人 Webhook 或企业自建应用真实发送，响应与失败原因都会记录。'
      : '当前没有已验证的办公软件连接。填入凭证后点「测试连接」，系统会真实请求开放平台接口并记录响应；未通过验证前不会把任何消息标记为已送达。'
  };
}

/* 接收对象脱敏：邮箱保域名，ID 保首尾 */
function maskReceive(type, v) {
  const s = String(v || '');
  if (!s) return '';
  if (type === 'email' || s.indexOf('@') > 0) {
    const p = s.split('@');
    const n = p[0] || '';
    return (n.slice(0, 1) || '') + '***@' + (p[1] || '') + '（已隐藏）';
  }
  if (s.length <= 8) return s.slice(0, 3) + '****（已隐藏）';
  return s.slice(0, 5) + '****' + s.slice(-4) + '（已隐藏）';
}
function maskAppId(id) {
  const s = String(id || '');
  if (s.length <= 10) return s.slice(0, 4) + '****（已隐藏）';
  return s.slice(0, 8) + '****' + s.slice(-4) + '（已隐藏）';
}

const RECEIVE_TYPES = [
  { key: 'email', name: '企业邮箱（最简单，填你自己的飞书邮箱）' },
  { key: 'open_id', name: 'open_id（ou_ 开头，需通过接口或后台获取）' },
  { key: 'user_id', name: 'user_id（企业内用户 ID）' },
  { key: 'chat_id', name: 'chat_id（oc_ 开头，群或单聊会话 ID）' }
];

/* 保存配置并真实测试 */
async function connect(p) {
  p = p || {};
  const key = p.key;
  const pf = platformOf(key);
  if (!pf) return { ok: false, error: '未知平台：' + key };
  const mode = String(p.mode || (pf.modes ? 'app' : 'webhook'));

  const s = store.load();
  s.officeConnections = Array.isArray(s.officeConnections) ? s.officeConnections : [];
  const idx = s.officeConnections.findIndex(function (c) { return c.key === key; });
  const old = idx >= 0 ? s.officeConnections[idx] : null;
  const prevSec = officeSecret(key) || {};

  /* ---- 模式 A：企业自建应用 ---- */
  if (mode === 'app') {
    if (key !== 'feishu') return { ok: false, error: '自建应用通道目前仅支持飞书' };
    const appId = String(p.appId || '').trim() || String(prevSec.appId || '');
    const appSecret = String(p.appSecret || '').trim() || String(prevSec.appSecret || '');
    const receiveIdType = String(p.receiveIdType || prevSec.receiveIdType || 'email').trim();
    const receiveId = String(p.receiveId || '').trim() || String(prevSec.receiveId || '');
    if (!appId) return { ok: false, error: '请填写 App ID（飞书开放平台 → 凭证与基础信息）' };
    if (!/^cli_[A-Za-z0-9]+$/.test(appId)) return { ok: false, error: 'App ID 格式不对：应为 cli_ 开头的一串字符，当前是「' + appId.slice(0, 16) + '」' };
    if (appSecret.length < 10) return { ok: false, error: '请填写完整的 App Secret（长度不足）' };
    if (!receiveId) return { ok: false, error: '请填写接收对象（推荐填你自己的飞书企业邮箱）' };
    if (recveiveTypeBad(receiveIdType)) return { ok: false, error: '接收对象类型不支持：' + receiveIdType };
    if (receiveIdType === 'email' && receiveId.indexOf('@') < 1) return { ok: false, error: '接收对象是邮箱类型，请填写完整邮箱地址' };
    if ((receiveIdType === 'open_id' && receiveId.indexOf('ou_') !== 0)) return { ok: false, error: 'open_id 应以 ou_ 开头' };
    if ((receiveIdType === 'chat_id' && receiveId.indexOf('oc_') !== 0)) return { ok: false, error: 'chat_id 应以 oc_ 开头' };

    const conn = {
      id: (old && old.id) || U.id('oconn'),
      key: key, mode: 'app',
      name: String(p.name || '飞书自建应用').slice(0, 40),
      target: String(p.target || receiveIdType + '：' + maskReceive(receiveIdType, receiveId)).slice(0, 60),
      appMasked: maskAppId(appId),
      receiveIdType: receiveIdType,
      receiveIdMasked: maskReceive(receiveIdType, receiveId),
      hasSecret: true,
      verified: false, verifiedAt: null, lastTestAt: null, lastError: '',
      createdAt: (old && old.createdAt) || U.now(), updatedAt: U.now()
    };
    if (idx >= 0) s.officeConnections[idx] = conn; else s.officeConnections.push(conn);
    store.save(s);
    // 凭证只写 secrets.json
    saveSecret(key, {
      appId: appId, appSecret: appSecret, receiveId: receiveId, receiveIdType: receiveIdType,
      name: conn.name, mode: 'app', savedAt: U.now()
    });

    const testText = '【亚马逊ai智能工作台 羊帆出海】飞书自建应用连接验证：这是一条连接测试消息，不是业务日报（' + U.now() + '）。';
    let r;
    try {
      r = await sendByApp(appId, appSecret, receiveIdType, receiveId, feishuText(testText));
    } catch (e) {
      r = { ok: false, status: 0, response: null, errmsg: e.message };
    }
    const s2 = store.load();
    const c2 = (s2.officeConnections || []).find(function (c) { return c.key === key; });
    if (c2) {
      c2.verified = r.ok; c2.verifiedAt = r.ok ? U.now() : c2.verifiedAt;
      c2.lastTestAt = U.now(); c2.lastError = r.ok ? '' : (r.errmsg || '接口返回失败');
    }
    store.save(s2);
    record({ connectionKey: key, platform: pf.name, mode: 'app', kind: 'connect-test', ok: r.ok,
      status: r.status, response: r.response, target: conn.target, title: '连接测试（自建应用）',
      text: testText, error: r.ok ? '' : (r.errmsg || '发送失败') });

    let probe = null;
    if (r.ok) { try { probe = await appProbe(appId, appSecret); } catch (e) { probe = null; } }
    return {
      ok: r.ok, saved: true, connected: r.ok, mode: 'app', platform: pf.name, httpStatus: r.status, response: r.response,
      appMasked: conn.appMasked, receiveIdMasked: conn.receiveIdMasked, messageId: r.messageId || null,
      lastError: r.ok ? '' : (r.errmsg || ('HTTP ' + r.status)),
      probe: probe,
      message: r.ok
        ? pf.name + ' 自建应用连接成功：tenant_access_token 获取成功，消息已提交到 ' +
          maskReceive(receiveIdType, receiveId) + '（HTTP ' + r.status + '，message_id ' + (r.messageId || '—') + '）。请确认手机是否收到。'
        : pf.name + ' 自建应用配置已保存，但测试推送失败：' + (r.errmsg || ('HTTP ' + r.status)) +
          '。常见原因：应用未发布/未审核通过、未开启机器人能力、缺少 im:message 权限、接收人不在应用可用范围。'
    };
  }

  /* ---- 模式 B：群机器人 Webhook ---- */
  /* 已保存过的连接允许留空：留空就沿用 secrets 里的 Webhook / 密钥，不用每次重填 */
  const inputWebhook = String(p.webhook || '').trim();
  const webhook = inputWebhook || String(prevSec.webhook || '').trim();
  if (!webhook) return { ok: false, saved: false, error: '请填写' + pf.name + '群机器人 Webhook 地址（示例：' + (pf.example || 'https://...') + '）' };
  let host = '';
  try { host = new URL(webhook).hostname; } catch (e) { return { ok: false, saved: false, error: 'Webhook 地址格式不正确（需要以 https:// 开头）' }; }
  if (webhook.indexOf('https://') !== 0) return { ok: false, saved: false, error: 'Webhook 必须是 https 地址' };
  if (key === 'feishu' && !/feishu\.cn|larksuite\.com/.test(host)) return { ok: false, saved: false, error: '飞书 Webhook 域名不对：应为 open.feishu.cn 或 open.larksuite.com，当前是 ' + host };
  if (key === 'dingtalk' && !/dingtalk\.com/.test(host)) return { ok: false, saved: false, error: '钉钉 Webhook 域名不对：应为 oapi.dingtalk.com，当前是 ' + host };
  if (key === 'wecom' && !/weixin\.qq\.com/.test(host)) return { ok: false, saved: false, error: '企业微信 Webhook 域名不对：应为 qyapi.weixin.qq.com，当前是 ' + host };
  if (key === 'dingtalk' && !/[?&]access_token=/.test(webhook)) return { ok: false, saved: false, error: '钉钉 Webhook 缺少 access_token 参数，请复制完整地址' };
  if (key === 'wecom' && !/[?&]key=/.test(webhook)) return { ok: false, saved: false, error: '企业微信 Webhook 缺少 key 参数，请复制完整地址' };

  const secret = String(p.secret || '').trim() || String(prevSec.secret || '');
  const keyword = String(p.keyword || '').trim() || String(prevSec.keyword || '');
  const target = String(p.target || (old && old.target) || '').trim();

  const conn = {
    id: (old && old.id) || U.id('oconn'),
    key: key, mode: 'webhook',
    name: String(p.name || (old && old.name) || pf.name + '群机器人').slice(0, 40),
    target: target.slice(0, 60),
    webhookMasked: maskWebhook(webhook),
    hasSecret: !!secret,
    verified: false, verifiedAt: null, lastTestAt: null, lastError: '',
    createdAt: (old && old.createdAt) || U.now(), updatedAt: U.now()
  };
  if (idx >= 0) s.officeConnections[idx] = conn; else s.officeConnections.push(conn);
  store.save(s);
  // 凭证只写 secrets.json
  saveSecret(key, { webhook: webhook, secret: secret,
    keyword: keyword, name: conn.name, mode: 'webhook', savedAt: U.now() });

  // 真实测试：发一条最小文本（钉钉若设了关键词，测试消息必须带上，否则 310000）
  const testText = testTextFor(pf, keyword);
  let r;
  try {
    r = await deliver(conn, key === 'feishu' ? feishuText(testText) : (key === 'dingtalk'
      ? { msgtype: 'text', text: { content: testText } } : { msgtype: 'markdown', markdown: { content: testText } }));
  } catch (e) {
    r = { ok: false, status: 0, response: null, errmsg: e.message };
  }
  const s2 = store.load();
  const c2 = (s2.officeConnections || []).find(function (c) { return c.key === key; });
  if (c2) {
    c2.verified = r.ok; c2.verifiedAt = r.ok ? U.now() : c2.verifiedAt;
    c2.lastTestAt = U.now(); c2.lastError = r.ok ? '' : (r.errmsg || '接口返回失败');
  }
  store.save(s2);
  record({ connectionKey: key, platform: pf.name, mode: 'webhook', kind: 'connect-test', ok: r.ok,
    status: r.status, response: r.response, target: conn.target, title: '连接测试',
    text: testText, error: r.ok ? '' : (r.errmsg || '发送失败') });
  /* 注意：配置已经落库（saved:true），只是测试没通过——前端要把这两件事分开显示 */
  return {
    ok: r.ok, saved: true, connected: r.ok, mode: 'webhook', platform: pf.name,
    httpStatus: r.status, response: r.response, webhookMasked: conn.webhookMasked,
    lastError: r.ok ? '' : (r.errmsg || ('HTTP ' + r.status)),
    message: r.ok
      ? pf.name + ' 连接验证成功：接口返回 HTTP ' + r.status + '，测试消息已提交。请到群里确认是否收到。'
      : pf.name + ' 配置已保存，但测试推送失败：' + (r.errmsg || ('HTTP ' + r.status)) + hintOf(key)
  };
}
/* 测试消息文案：带平台名，钉钉带关键词 */
function testTextFor(pf, keyword) {
  let t = '【亚马逊ai智能工作台 羊帆出海】' + pf.name + '连接验证：这是一条连接测试消息，不是业务日报（' + U.now() + '）。';
  if (pf.key === 'dingtalk' && keyword) t += '\n关键词：' + keyword;
  return t;
}
/* 失败时给一句最可能的排查方向 */
function hintOf(key) {
  if (key === 'feishu') return '。常见原因：Webhook 被重置、机器人被移出群、开启了签名校验但密钥没填。';
  if (key === 'dingtalk') return '。常见原因：access_token 复制不全、加签密钥不匹配、关键词不在消息里、机器人被移出群。';
  if (key === 'wecom') return '。常见原因：key 复制不全、机器人被移出群、企业微信单条消息超过 4096 字节。';
  return '。';
}
function recveiveTypeBad(t) {
  return ['email', 'open_id', 'user_id', 'union_id', 'chat_id'].indexOf(t) < 0;
}

/* 真实发送一条测试消息（用户要求的话术） */
async function sendTest(p) {
  const key = (p && p.key) || 'feishu';
  const pf = platformOf(key);
  if (!pf) return { ok: false, error: '未知平台：' + key };
  const conn = connections().find(function (c) { return c.key === key; });
  if (!conn) return { ok: false, error: pf.name + ' 尚未配置，请先填写 Webhook 并测试连接' };
  const sec = officeSecret(key) || {};
  const text = String((p && p.text) || '').trim() || buildTestText(p) +
    (key === 'dingtalk' && sec.keyword ? '\n关键词：' + sec.keyword : '');
  const t0 = Date.now();
  let r;
  try {
    r = await deliver(conn, key === 'feishu' ? feishuText(text)
      : (key === 'dingtalk' ? { msgtype: 'text', text: { content: text } } : { msgtype: 'markdown', markdown: { content: text } }));
  } catch (e) { r = { ok: false, status: 0, errmsg: e.message }; }
  record({ connectionKey: key, platform: pf.name, kind: 'test-message', ok: r.ok, status: r.status,
    response: r.response, target: conn.target, title: '测试消息', text: text, ms: Date.now() - t0,
    error: r.ok ? '' : (r.errmsg || '发送失败') });
  return { ok: r.ok, platform: pf.name, httpStatus: r.status, response: r.response, text: text,
    ms: Date.now() - t0,
    message: r.ok ? pf.name + ' 接口返回 HTTP ' + r.status + '，消息已提交；请确认手机是否收到。'
      : pf.name + ' 发送失败：' + (r.errmsg || ('HTTP ' + r.status)) };
}

function buildTestText(p) {
  const d = new Date();
  const pad = function (n) { return n < 10 ? '0' + n : '' + n; };
  const t = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' +
    pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  return [
    '【亚马逊ai智能工作台 羊帆出海｜连接验证】',
    '',
    '这是一条连接测试消息，不是业务日报。',
    '若你正在验证机器人是否在线，收到本条即表示平台已接受。',
    '业务日报请在「Agent 管理中心 → 消息与汇报」配置后发送。',
    '发送时间：' + t
  ].join('\n');
}

/* 推送监控卡片（供 monitor-center 调用） */
async function sendCard(p) {
  const key = (p && p.key) || 'feishu';
  const pf = platformOf(key);
  if (!pf) return { ok: false, error: '未知平台：' + key };
  const conn = connections().find(function (c) { return c.key === key; });
  if (!conn) return { ok: false, error: pf.name + ' 尚未配置连接，未发送' };
  if (!conn.verified) return { ok: false, error: pf.name + ' 配置未通过测试推送，未发送：' + (conn.lastError || '请先在办公软件连接页测试连接') };
  const card = p.card || {};
  const sec = officeSecret(key) || {};
  const keyword = sec.keyword || '';
  let payload;
  if (key === 'feishu') payload = feishuCard(card);
  else if (key === 'dingtalk') payload = dingMarkdown(card, keyword);
  else payload = { msgtype: 'markdown', markdown: { content: dingMarkdown(card, keyword).markdown.text } };
  let r;
  const t0 = Date.now();
  try { r = await deliver(conn, payload); } catch (e) { r = { ok: false, status: 0, errmsg: e.message }; }
  record({ connectionKey: key, platform: pf.name, kind: 'monitor-card', ok: r.ok, status: r.status,
    response: r.response, target: p.target || conn.target, title: card.title || '竞品监控提醒',
    text: (card.sections || []).map(function (s) { return s.title + '：' + (s.items || []).join('；'); }).join('\n'),
    eventId: p.eventId || null, ms: Date.now() - t0, error: r.ok ? '' : (r.errmsg || '发送失败') });
  return { ok: r.ok, status: r.status, response: r.response, errmsg: r.errmsg || '', ms: Date.now() - t0 };
}

function messageList() {
  const s = store.load();
  const rows = Array.isArray(s.officeMessages) ? s.officeMessages : [];
  return {
    rows: rows.slice(0, 50), total: rows.length,
    note: rows.length ? '下列为真实接口调用记录（含失败与响应码），不是示例。'
      : '尚无真实发送记录：完成连接配置后，每一次测试与推送都会记录在这里。'
  };
}

module.exports = {
  PLATFORMS, CAPABILITIES, TEMPLATES, ROUTES, SAMPLE_PREVIEW, RECEIVE_TYPES,
  status, connect, sendTest, sendCard, messageList, platformName, maskWebhook, wecomContent,
  appProbe, tenantToken
};
