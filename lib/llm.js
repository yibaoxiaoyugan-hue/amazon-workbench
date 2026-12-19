/* 大模型客户端：支持多家提供商（DeepSeek / 通义千问 / Kimi / 智谱 / OpenAI / 自定义兼容）
   - 全局只用一个「当前模型」，切换后所有 AI 功能立即生效
   - 每家的 endpoint / model / apiKey 独立保存，切换不丢配置
   - 未配置时返回明确状态码，调用方显示待配置，不伪造结果
   - 图片模型独立配置 */
'use strict';
const https = require('https');
const http = require('http');
const store = require('./store');
const vault = require('./crypto-vault');
const MErr = require('./model-errors');

/* 提供商预设：endpoint 与可选模型来自各厂商公开文档 */
const PROVIDERS = [
  {
    key: 'deepseek', name: 'DeepSeek', label: 'DeepSeek（深度求索）',
    endpoint: 'https://api.deepseek.com',
    models: [
      { id: 'deepseek-chat', name: 'DeepSeek-V3 Chat', note: '通用对话，速度快' },
      { id: 'deepseek-reasoner', name: 'DeepSeek-R1 Reasoner', note: '深度推理，适合复杂诊断' }
    ],
    keyHint: 'sk- 开头', maxTokens: 4000
  },
  {
    key: 'qwen', name: '通义千问', label: '通义千问（阿里云百炼）',
    endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    models: [
      { id: 'qwen-plus', name: 'Qwen-Plus', note: '效果与速度均衡' },
      { id: 'qwen-max', name: 'Qwen-Max', note: '最强能力' },
      { id: 'qwen-turbo', name: 'Qwen-Turbo', note: '最快最省' },
      { id: 'qwen-long', name: 'Qwen-Long', note: '超长上下文' }
    ],
    keyHint: 'DashScope API Key（sk- 开头）', maxTokens: 4000
  },
  {
    key: 'kimi', name: 'Kimi', label: 'Kimi（月之暗面）',
    endpoint: 'https://api.moonshot.cn/v1',
    models: [
      { id: 'moonshot-v1-8k', name: 'Moonshot v1 8K', note: '短文本任务' },
      { id: 'moonshot-v1-32k', name: 'Moonshot v1 32K', note: '中长文本' },
      { id: 'moonshot-v1-128k', name: 'Moonshot v1 128K', note: '超长文本' }
    ],
    keyHint: 'sk- 开头', maxTokens: 4000
  },
  {
    key: 'zhipu', name: '智谱 GLM', label: '智谱 GLM（BigModel）',
    endpoint: 'https://open.bigmodel.cn/api/paas/v4',
    models: [
      { id: 'glm-4-plus', name: 'GLM-4-Plus', note: '综合能力' },
      { id: 'glm-4-air', name: 'GLM-4-Air', note: '高性价比' },
      { id: 'glm-4-flash', name: 'GLM-4-Flash', note: '免费额度大' }
    ],
    keyHint: 'id.secret 形式的 API Key', maxTokens: 4000
  },
  {
    key: 'openai', name: 'OpenAI', label: 'OpenAI',
    endpoint: 'https://api.openai.com/v1',
    models: [
      { id: 'gpt-4o-mini', name: 'GPT-4o mini', note: '性价比高' },
      { id: 'gpt-4o', name: 'GPT-4o', note: '多模态旗舰' }
    ],
    keyHint: 'sk- 开头', maxTokens: 4000
  },
  {
    key: 'custom', name: '自定义', label: '自定义（OpenAI 兼容）',
    endpoint: '',
    models: [],
    keyHint: '兼容 OpenAI 协议的任意服务', maxTokens: 4000, custom: true
  }
];

function sec() { return (store.getSecrets() || {}); }
function providerByKey(k) { return PROVIDERS.find(function (p) { return p.key === k; }) || PROVIDERS[0]; }

/* 当前生效的文本模型配置（兼容旧 deepseek 结构） */
function textSettings() {
  const s = sec();
  const multi = s.llm || {};
  const legacy = s.deepseek || {};
  const provider = multi.provider || 'deepseek';
  const def = providerByKey(provider);
  const per = (multi.providers && multi.providers[provider]) || {};
  const legacyOk = provider === 'deepseek' && !(multi.providers && multi.providers.deepseek);
  return {
    provider: provider,
    providerName: def.name,
    apiKey: vault.open(per.apiKey || (legacyOk ? (legacy.apiKey || '') : '')),
    endpoint: per.endpoint || (legacyOk ? (legacy.endpoint || def.endpoint) : def.endpoint),
    model: per.model || (legacyOk ? (legacy.model || 'deepseek-chat') : (def.models[0] && def.models[0].id) || ''),
    maxTokens: Number(per.maxTokens || (legacyOk ? legacy.maxTokens : 0)) || def.maxTokens,
    temperature: (per.temperature === undefined || per.temperature === null) ? 0.4 : Number(per.temperature),
    jsonMode: def.jsonMode !== false
  };
}
function textConfigured() { return !!textSettings().apiKey; }

/* 图片模型预设：一条连接 = 一个供应商 + 一个模型 ID，可以并存多条，选一条作为当前出图模型。
   全部走 OpenAI 兼容的 /images/generations（Gemini 用 Google 原生 image 接口时另配 endpoint）。 */
const IMAGE_PRESETS = [
  { key: 'cf-flux-schnell', name: 'FLUX.1 Schnell（Cloudflare）', endpoint: 'https://api.cloudflare.com/client/v4',
    model: '@cf/black-forest-labs/flux-1-schnell', apiType: 'cfai',
    note: 'Cloudflare Workers AI 托管版，按图块计价最便宜；需要带「Workers AI」权限的 API Token（cfut_ 开头）' },
  { key: 'cf-flux-2-pro', name: 'FLUX.2 [pro]（Cloudflare）', endpoint: 'https://api.cloudflare.com/client/v4',
    model: 'black-forest-labs/flux-2-pro-preview', apiType: 'cfai',
    note: '画质更好、支持参考图，适合带版式文字的主图与 A+ 大图' },
  { key: 'bfl', name: 'FLUX.1 Schnell（BFL 官方）', endpoint: 'https://api.bfl.ai/v1', model: 'flux-schnell',
    apiType: 'bfl', note: 'Black Forest Labs 官方接口，Key 形如 xxxxxxxx（不带 cfat_/cfut_ 前缀）' },
  { key: 'openai', name: 'OpenAI gpt-image-1', endpoint: 'https://api.openai.com/v1', model: 'gpt-image-1',
    apiType: 'openai', note: '指令跟随好、能画文字与版式，适合带图内文案的副图' },
  { key: 'gemini', name: 'Google Gemini 图像', endpoint: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.5-flash-image',
    apiType: 'gemini', note: 'Gemini 原生图像模型，适合参考图与风格一致性编辑' },
  { key: 'custom', name: '自定义（OpenAI 兼容）', endpoint: '', model: '', apiType: 'openai',
    note: '任何兼容 /images/generations 的服务，填地址与模型名即可' }
];

function imageList() { return Array.isArray(sec().imageModels) ? sec().imageModels : []; }

function imageSettings(id) {
  const s = sec();
  const list = imageList();
  if (list.length) {
    /* 传入 id 时优先取指定模型（用于「测试出图」按点击的那一条验证）；否则取当前激活模型 */
    const cur = (id && list.find(function (x) { return x.id === id; }))
      || list.find(function (x) { return x.id === s.imageActiveId; })
      || list.find(function (x) { return x.enabled !== false; }) || list[0];
    if (cur) {
      return {
        id: cur.id, name: cur.name || cur.model, apiType: cur.apiType || 'openai',
        provider: cur.provider || 'openai-compatible',
        apiKey: vault.open(cur.apiKey || ''), endpoint: cur.endpoint || '',
        model: cur.model || '', size: cur.size || '1024x1024', accountId: cur.accountId || ''
      };
    }
  }
  /* 兼容旧的单条结构 */
  const im = s.imageModel || {};
  return {
    id: 'legacy', name: im.model || '图片模型', apiType: 'openai',
    provider: im.provider || 'openai-compatible',
    apiKey: vault.open(im.apiKey || ''),
    endpoint: im.endpoint || '',
    model: im.model || '',
    size: im.size || '1024x1024'
  };
}
function imageConfigured() { return !!(imageSettings().apiKey && imageSettings().endpoint); }

function post(cfg, path, body, timeoutMs) {
  return new Promise(function (resolve) {
    let url;
    try { url = new URL(cfg.endpoint.replace(/\/+$/, '') + path); }
    catch (e) { return resolve({ ok: false, error: 'API 地址无效：' + e.message }); }
    const payload = JSON.stringify(body);
    const mod = url.protocol === 'http:' ? http : https;
    const req = mod.request({
      hostname: url.hostname, port: url.port || undefined, path: url.pathname + url.search,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + cfg.apiKey,
        'Content-Length': Buffer.byteLength(payload) }
    }, function (res) {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', function (d) { buf += d; if (buf.length > 8e6) req.destroy(new Error('响应过大')); });
      res.on('end', function () {
        if (res.statusCode !== 200) {
          return resolve({ ok: false, status: res.statusCode, body: buf, error: 'HTTP ' + res.statusCode + ': ' + buf.slice(0, 300) });
        }
        try { return resolve({ ok: true, json: JSON.parse(buf) }); }
        catch (e) { return resolve({ ok: false, error: '返回解析失败：' + e.message }); }
      });
    });
    req.setTimeout(timeoutMs || 90000, function () { req.destroy(new Error('请求超时')); });
    req.on('error', function (e) { resolve({ ok: false, error: e.message }); });
    req.write(payload); req.end();
  });
}

/* ---- 文本生成 ---- */
/* 真实调用记录：写进 connectorUsageLogs，供「AI 工作日志」统计谁用了多少 token。
 * 只记录真实发出的请求（未配置 Key 时不会有请求，也不写记录）。 */
function logCall(c, o, r, ms) {
  try {
    const s = store.load();
    s.connectorUsageLogs = Array.isArray(s.connectorUsageLogs) ? s.connectorUsageLogs : [];
    const usage = (r && r.usage) || null;
    const tokens = (r && r.tokens) || (usage && usage.total_tokens) ||
      ((Number(usage && usage.prompt_tokens) || 0) + (Number(usage && usage.completion_tokens) || 0));
    s.connectorUsageLogs.unshift({
      id: 'cus_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      at: new Date().toISOString(), type: 'model', refId: 'llm:' + c.provider,
      kind: o.kind || 'agent', ok: !!(r && r.ok), usage: usage,
      tokens: tokens || 0, provider: c.provider, model: c.model,
      actor: String(o.actor || '').slice(0, 20), agentId: o.agentId || '',
      source: o.source || 'AI 生成', durationMs: ms,
      error: (r && r.ok) ? '' : String((r && r.error) || '未知错误').slice(0, 200)
    });
    if (s.connectorUsageLogs.length > 500) s.connectorUsageLogs = s.connectorUsageLogs.slice(0, 500);
    store.save(s);
  } catch (e) { /* 记录失败不影响主流程 */ }
}

async function text(messages, opt) {
  const o = opt || {};
  /* o.cfg：按 Agent 单独指定的模型（来自「模型连接器配置」里某一条连接）；
   * 不传就沿用全局默认，行为与以前完全一致。 */
  const base = textSettings();
  const c = o.cfg ? Object.assign({}, base, o.cfg) : base;
  if (!c.apiKey) {
    return { ok: false, code: 'TEXT_MODEL_NOT_CONFIGURED',
      error: '未配置文本生成模型。请在「模型连接器配置」中选择模型提供商并填写 API Key。' };
  }
  const t0 = Date.now();
  const body = {
    model: c.model,
    messages: messages,
    temperature: o.temperature === undefined ? c.temperature : Number(o.temperature),
    max_tokens: o.maxTokens || c.maxTokens,
    stream: false
  };
  if (o.json && c.jsonMode) body.response_format = { type: 'json_object' };
  const r = await post(c, '/chat/completions', body, o.timeoutMs || 120000);
  if (!r.ok) {
    /* 把 HTTP 状态翻译成可执行的原因，避免界面只显示一串原始 JSON */
    const ex = r.status ? MErr.explain(r.status, r.body, c.providerName) : MErr.explainNetwork(r.error);
    logCall(c, o, { ok: false, error: ex.message }, Date.now() - t0);
    return { ok: false, code: 'TEXT_MODEL_ERROR', errorCode: ex.code, error: ex.message, reason: ex.short };
  }
  const j = r.json;
  const content = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
  if (!content) {
    logCall(c, o, { ok: false, error: '模型返回内容为空' }, Date.now() - t0);
    return { ok: false, code: 'TEXT_MODEL_EMPTY', error: '模型返回内容为空' };
  }
  const okRes = {
    ok: true, content: content, model: c.model, provider: c.provider,
    usage: j.usage || null,
    tokens: (j.usage && (j.usage.total_tokens || ((j.usage.prompt_tokens || 0) + (j.usage.completion_tokens || 0)))) || null
  };
  logCall(c, o, okRes, Date.now() - t0);
  return okRes;
}

/* 模型输出被 max_tokens 截断时，JSON 一定不完整。这里做两件事：
   1) 能救则救：截断的 JSON 把尾部补全（闭合字符串/数组/对象），避免整步白跑；
   2) 救不了就带更大预算重试一次，并明确告诉模型上轮被截断。
   这样长一点的五点文案不会因为一个逗号把整步废掉。 */
function repairJson(s) {
  let t = String(s || '').trim();
  if (!t) return null;

  /* 单遍扫描：记录括号栈（带类型匹配）与「最后一个完整值结束」的安全截断点。
     安全点 = 每个字符串结束引号、数字/true/false/null 之后的逗号或闭合括号处。 */
  const stack = [];
  let inStr = false, esc = false, strStart = -1;
  let safeCut = -1;          // 最近一个可安全截断的位置（完整 token 之后）
  let lastNonSpace = -1;     // 最后一个非空白字符位置
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (!/\s/.test(ch)) lastNonSpace = i;
    if (inStr) {
      if (esc) { esc = false; continue; }
      if (ch === '\\') { esc = true; continue; }
      if (ch === '"') { inStr = false; safeCut = i + 1; }  // 字符串完整结束
      continue;
    }
    if (ch === '"') { inStr = true; strStart = i; continue; }
    if (ch === '{' || ch === '[') { stack.push(ch); continue; }
    if (ch === '}' || ch === ']') {
      /* 类型匹配：闭合符必须对应栈顶，否则视为结构错乱，放弃修复。 */
      const open = stack.pop();
      if ((ch === '}' && open !== '{') || (ch === ']' && open !== '[')) return null;
      safeCut = i + 1;
      continue;
    }
    if (ch === ',' || ch === ':') continue;
    /* 数字 / true / false / null 片段：以逗号或闭合括号作为完整结束点 */
    safeCut = i + 1;
  }

  /* 尾部落在未闭合字符串里：这个字符串是残缺内容，必须整段丢掉，
     不能简单地补个引号把它当成合法值（否则会返回半截字段）。 */
  if (inStr) {
    // 回看该字符串起始前最近的实质字符，判断它是「值」还是「键/元素」
    let j = strStart - 1;
    while (j >= 0 && /\s/.test(t[j])) j--;
    if (t[j] === ':') {
      // 残缺的是某个属性的值：从冒号往前找最近的分隔符（逗号或 {），
      // 把整个 "key": <残缺值> 属性一起删掉。
      let k = j - 1;
      while (k >= 0 && t[k] !== ',' && t[k] !== '{') k--;
      t = k >= 0 ? t.slice(0, k) : '';
      if (t && t[t.length - 1] === '[') t = t.slice(0, -1);
    } else {
      t = t.slice(0, strStart);   // 数组元素 / 对象键残缺：截到字符串起点前
    }
    // 截断后需要重新扫描栈（结构可能已变化）
    stack.length = 0;
    inStr = false; esc = false;
    for (let i = 0; i < t.length; i++) {
      const ch = t[i];
      if (inStr) {
        if (esc) { esc = false; continue; }
        if (ch === '\\') { esc = true; continue; }
        if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') { inStr = true; continue; }
      if (ch === '{' || ch === '[') stack.push(ch);
      else if (ch === '}' || ch === ']') stack.pop();
    }
  }

  /* 去掉尾部悬空的逗号/冒号；若留下残缺的 "key": 属性（值被完全截断），
     把它整段删掉，避免补成 {"a":1,"b"} 这种缺值的非法结构。 */
  t = t.replace(/[,:]\s*$/, '');
  const dangling = /,\s*"[^"]*"\s*$/.exec(t);
  if (dangling) t = t.slice(0, dangling.index);
  else {
    const onlyKey = /^\s*\{\s*"[^"]*"\s*$/.exec(t);
    if (onlyKey) t = '{';
  }
  while (stack.length) {
    const open = stack.pop();
    t += (open === '{' ? '}' : ']');
  }
  try { return JSON.parse(t); } catch (e) { return null; }
}

async function json(messages, opt) {
  const o = Object.assign({ json: true }, opt || {});
  const attempt = async function (extraMsgs, tokens, temp) {
    const msgs = extraMsgs ? messages.concat(extraMsgs) : messages;
    const r = await text(msgs, Object.assign({}, o, { maxTokens: tokens, temperature: temp }));
    if (!r.ok) return { r: r };
    let s = String(r.content).trim();
    const fence = /^```(?:json)?\s*([\s\S]*?)```$/i.exec(s);
    if (fence) s = fence[1].trim();
    try {
      return { r: r, data: JSON.parse(s) };
    } catch (e) {
      const fixed = repairJson(s);
      if (fixed && typeof fixed === 'object') return { r: r, data: fixed, repaired: true };
      return { r: r, err: e, raw: s };
    }
  };

  const first = await attempt(null, o.maxTokens, undefined);
  if (first.data) {
    return { ok: true, data: first.data, model: first.r.model, provider: first.r.provider,
      tokens: first.r.tokens, repaired: !!first.repaired };
  }
  if (first.r && !first.r.ok) return first.r;

  /* 第二遍：加大预算 + 明确提醒上一轮被截断，要求精炼输出 */
  const bigger = Math.min(8000, Math.round((Number(o.maxTokens) || 4000) * 1.8));
  const second = await attempt([
    { role: 'user', content: '上一轮的 JSON 因为超出输出长度被截断了。请重新输出一份**完整、严格合法**的 JSON：' +
        '不要任何解释文字、不要 markdown 代码块；字段名保持与要求一致；文案要精炼，避免单个字段过长导致再次截断。' }
  ], bigger, 0.2);
  if (second.data) {
    return { ok: true, data: second.data, model: second.r.model, provider: second.r.provider,
      tokens: second.r.tokens, repaired: !!second.repaired, retried: true };
  }
  if (second.r && !second.r.ok) return second.r;
  return { ok: false, code: 'MODEL_JSON_INVALID',
    error: '模型两次都未返回可解析的 JSON：' + ((second.err && second.err.message) || '格式错误'),
    raw: String(second.raw || '').slice(0, 800) };
}

/* ---- 图片生成 ---- */
/* 三种真实接口：
   openai → POST {endpoint}/images/generations（b64_json 或 url）
   gemini → POST {endpoint}/models/{model}:generateContent（inlineData base64）
   bfl    → POST {endpoint}/{model} 轮询 polling_url（FLUX 官方异步接口）
   任一失败都返回真实错误，不伪造图片。 */
function xpost(url, headers, body, timeoutMs) {
  return new Promise(function (resolve) {
    let u;
    try { u = new URL(url); } catch (e) { return resolve({ ok: false, error: 'API 地址无效：' + url }); }
    const mod = u.protocol === 'https:' ? require('https') : require('http');
    const data = Buffer.from(JSON.stringify(body || {}));
    const req = mod.request({ hostname: u.hostname, port: u.port || (u.protocol === 'https:' ? 443 : 80),
      path: u.pathname + (u.search || ''), method: 'POST',
      headers: Object.assign({ 'Content-Type': 'application/json', 'Content-Length': data.length }, headers || {}) },
      function (res) {
        let b = '';
        res.on('data', function (d) { b += d; });
        res.on('end', function () {
          let j = null;
          try { j = JSON.parse(b); } catch (e) { /* 原样带回 */ }
          if (res.statusCode >= 400) {
            const msg = (j && (j.error && (j.error.message || j.error) || j.message || j.detail)) || String(b).slice(0, 300);
            return resolve({ ok: false, status: res.statusCode, error: 'HTTP ' + res.statusCode + '：' + msg });
          }
          resolve({ ok: true, status: res.statusCode, json: j, text: b });
        });
      });
    req.on('error', function (e) { resolve({ ok: false, error: '网络请求失败：' + e.message }); });
    req.setTimeout(timeoutMs || 180000, function () { req.destroy(); resolve({ ok: false, error: '图片生成超时' }); });
    req.write(data); req.end();
  });
}
function xget(url, headers, timeoutMs) {
  return new Promise(function (resolve) {
    let u; try { u = new URL(url); } catch (e) { return resolve({ ok: false, error: '地址无效' }); }
    const mod = u.protocol === 'https:' ? require('https') : require('http');
    const req = mod.request({ hostname: u.hostname, port: u.port || 443,
      path: u.pathname + (u.search || ''), method: 'GET', headers: headers || {} }, function (res) {
        let b = '';
        res.on('data', function (d) { b += d; });
        res.on('end', function () {
          let j = null; try { j = JSON.parse(b); } catch (e) { /* ignore */ }
          if (res.statusCode >= 400) return resolve({ ok: false, error: 'HTTP ' + res.statusCode });
          resolve({ ok: true, json: j });
        });
      });
    req.on('error', function (e) { resolve({ ok: false, error: e.message }); });
    req.setTimeout(timeoutMs || 60000, function () { req.destroy(); resolve({ ok: false, error: '轮询超时' }); });
    req.end();
  });
}
const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

async function image(prompt, opt) {
  const o = opt || {};
  /* 测试出图时会带 id，指定要用哪一条模型；正式出图不带则用当前激活模型 */
  const c = imageSettings(o.id);
  if (!c.apiKey || !c.endpoint) {
    return { ok: false, code: 'IMAGE_MODEL_NOT_CONFIGURED',
      error: '「' + (c.name || '这条图片模型') + '」还没填 Key 或接口地址，请点「换 Key」补全后再测试。' };
  }
  const size = o.size || c.size;
  if (c.apiType === 'gemini') {
    const url = c.endpoint.replace(/\/$/, '') + '/models/' + c.model + ':generateContent?key=' + encodeURIComponent(c.apiKey);
    const r = await xpost(url, {}, { contents: [{ parts: [{ text: prompt }] }] }, o.timeoutMs || 180000);
    if (!r.ok) return { ok: false, code: 'IMAGE_MODEL_ERROR', error: r.error };
    const parts = ((r.json.candidates || [])[0] || {}).content && ((r.json.candidates || [])[0].content.parts || []);
    const hit = (parts || []).find(function (p) { return p.inlineData || p.inline_data; });
    const d = hit && (hit.inlineData || hit.inline_data);
    if (!d) return { ok: false, code: 'IMAGE_MODEL_EMPTY', error: 'Gemini 未返回图片' };
    return { ok: true, b64: d.data, url: null, model: c.model, size: size };
  }
  if (c.apiType === 'cfai') {
    /* Cloudflare Workers AI：POST {base}/accounts/{accountId}/ai/run/{model}
       鉴权用 Bearer Token；返回 result.image 是 base64（jpeg）。 */
    const acc = String(c.accountId || '').trim();
    if (!acc) {
      return { ok: false, code: 'IMAGE_ACCOUNT_MISSING',
        error: 'Cloudflare 出图需要账户 ID（Account ID）。请在图片模型配置里填写 32 位账户 ID。' };
    }
    const base = c.endpoint.replace(/\/$/, '');
    const url = base + '/accounts/' + encodeURIComponent(acc) + '/ai/run/' + c.model;
    const body = { prompt: prompt, steps: 4 };
    const r = await xpost(url, { authorization: 'Bearer ' + c.apiKey, accept: 'application/json' }, body, o.timeoutMs || 120000);
    if (!r.ok) return { ok: false, code: 'IMAGE_MODEL_ERROR', error: r.error };
    const j = r.json || {};
    if (j.success === false) {
      const msg = ((j.errors || [])[0] || {}).message || 'Cloudflare 返回失败';
      return { ok: false, code: 'IMAGE_MODEL_ERROR', error: 'Cloudflare：' + msg };
    }
    const img = (j.result && (j.result.image || j.result.b64_json)) || '';
    if (!img) return { ok: false, code: 'IMAGE_MODEL_EMPTY', error: 'Cloudflare 未返回图片' };
    return { ok: true, b64: img, url: null, model: c.model, size: size };
  }
  if (c.apiType === 'bfl') {
    /* BFL 官方路径是 POST {base}/v1/{model}；用户填的地址可能带或不带 /v1，这里统一补齐 */
    const base = c.endpoint.replace(/\/$/, '').replace(/\/v1$/, '');
    const url = base + '/v1/' + c.model;
    const r = await xpost(url, { 'x-key': c.apiKey, accept: 'application/json' },
      { prompt: prompt, width: 1024, height: 1024, steps: 4 }, 60000);
    if (!r.ok) return { ok: false, code: 'IMAGE_MODEL_ERROR', error: r.error };
    const polling = r.json && r.json.polling_url;
    if (!polling) return { ok: false, code: 'IMAGE_MODEL_EMPTY', error: 'FLUX 未返回 polling_url' };
    for (let i = 0; i < 40; i++) {
      await sleep(1500);
      const p = await xget(polling, { 'x-key': c.apiKey });
      if (!p.ok) return { ok: false, code: 'IMAGE_MODEL_ERROR', error: p.error };
      const st = p.json && p.json.status;
      if (st === 'Ready') {
        const sample = (p.json.result || {}).sample;
        if (!sample) return { ok: false, code: 'IMAGE_MODEL_EMPTY', error: 'FLUX 返回空图' };
        return { ok: true, b64: null, url: sample, model: c.model, size: '1024x1024' };
      }
      if (st === 'Error' || st === 'Content Moderated' || st === 'Request Moderated') {
        return { ok: false, code: 'IMAGE_MODEL_ERROR', error: 'FLUX 生成失败：' + st };
      }
    }
    return { ok: false, code: 'IMAGE_MODEL_TIMEOUT', error: 'FLUX 生成超时（60 秒内未完成）' };
  }
  /* 默认：OpenAI 兼容 */
  const body = { model: c.model, prompt: prompt, n: 1, size: size, response_format: 'b64_json' };
  const r = await post(c, '/images/generations', body, o.timeoutMs || 180000);
  if (!r.ok) return { ok: false, code: 'IMAGE_MODEL_ERROR', error: r.error };
  const d = (r.json.data || [])[0] || {};
  if (!d.b64_json && !d.url) return { ok: false, code: 'IMAGE_MODEL_EMPTY', error: '图片模型未返回结果' };
  return { ok: true, b64: d.b64_json || null, url: d.url || null, model: c.model, size: body.size };
}

/* ---- 状态：给前端下拉用 ---- */
function status() {
  const cur = textSettings();
  const s = sec();
  const multi = s.llm || {};
  const providers = PROVIDERS.map(function (p) {
    const per = (multi.providers && multi.providers[p.key]) || {};
    const legacy = p.key === 'deepseek' ? (s.deepseek || {}) : {};
    const apiKey = vault.open(per.apiKey || legacy.apiKey || '');
    return {
      key: p.key, name: p.name, label: p.label, endpoint: per.endpoint || legacy.endpoint || p.endpoint,
      models: p.models, keyHint: p.keyHint, custom: !!p.custom,
      configured: !!apiKey,
      apiKeyMasked: apiKey ? (apiKey.slice(0, 4) + '****' + apiKey.slice(-4)) : '',
      model: per.model || legacy.model || (p.models[0] && p.models[0].id) || '',
      active: cur.provider === p.key
    };
  });
  return {
    provider: cur.provider,
    providers: providers,
    text: { configured: textConfigured(), provider: cur.provider, providerName: cur.providerName,
      model: textConfigured() ? cur.model : null, endpoint: textConfigured() ? cur.endpoint : null },
    image: { configured: imageConfigured(), model: imageConfigured() ? imageSettings().model : null,
      endpoint: imageConfigured() ? imageSettings().endpoint : null,
      activeName: imageConfigured() ? (imageSettings().name || imageSettings().model) : null,
      count: imageList().length }
  };
}

/* 保存某家配置；active 默认为 true（保存即切换） */
function saveProvider(p) {
  const s = store.getSecrets();
  const key = String(p.provider || '').trim();
  if (!key) return { ok: false, error: '请选择模型提供商' };
  if (!PROVIDERS.some(function (x) { return x.key === key; })) return { ok: false, error: '未知的模型提供商' };
  const def = providerByKey(key);
  if (def.custom && !String(p.endpoint || '').trim()) return { ok: false, error: '自定义服务必须填写 API 地址' };
  s.llm = s.llm || { provider: key, providers: {} };
  s.llm.providers = s.llm.providers || {};
  const cur = s.llm.providers[key] || {};
  if (cur.apiKey) cur.apiKey = vault.open(cur.apiKey);
  const next = {
    endpoint: String(p.endpoint || cur.endpoint || def.endpoint).trim(),
    model: String(p.model || cur.model || (def.models[0] && def.models[0].id) || '').trim(),
    apiKey: vault.seal(p.apiKey ? String(p.apiKey).trim() : (cur.apiKey || '')),
    maxTokens: Number(p.maxTokens) || cur.maxTokens || def.maxTokens,
    temperature: (p.temperature === undefined || p.temperature === '' || p.temperature === null)
      ? (cur.temperature === undefined ? 0.4 : cur.temperature) : Number(p.temperature)
  };
  if (next.endpoint && !/^https?:\/\//i.test(next.endpoint)) return { ok: false, error: 'API 地址必须以 http(s):// 开头' };
  if (!next.model) return { ok: false, error: '请选择或填写模型名称' };
  if (!next.apiKey) return { ok: false, error: '请填写 API Key' };
  s.llm.providers[key] = next;
  if (p.active !== false) s.llm.provider = key;
  store.setSecrets(s);
  return { ok: true, status: status() };
}

/* 真实连通测试：指定供应商（不指定就用当前默认）发一次最小对话请求。
   只做验证，不改配置；失败把真实原因带回去，绝不返回「假装成功」。 */
async function testProvider(providerKey) {
  const key = providerKey ? String(providerKey).trim() : '';
  let cfg = null;
  if (key) {
    if (!PROVIDERS.some(function (x) { return x.key === key; })) return { ok: false, error: '未知的模型提供商：' + key };
    const s = sec();
    const per = (s.llm && s.llm.providers && s.llm.providers[key]) || {};
    const def = providerByKey(key);
    const apiKey = vault.open(per.apiKey || '');
    if (!apiKey) return { ok: false, error: def.name + ' 还没有保存 API Key' };
    cfg = {
      provider: key, providerName: def.name,
      apiKey: apiKey,
      endpoint: per.endpoint || def.endpoint,
      model: per.model || (def.models[0] && (def.models[0].id || def.models[0])) || '',
      maxTokens: 32, temperature: 0, jsonMode: def.jsonMode !== false
    };
  }
  const t0 = Date.now();
  const r = await text([{ role: 'user', content: '回复两个字：可用' }], { cfg: cfg, maxTokens: 32, temperature: 0 });
  if (!r.ok) return { ok: false, error: r.error || '请求失败', code: r.code };
  return { ok: true, provider: key || r.provider, providerName: (cfg && cfg.providerName) || r.provider,
    model: r.model, ms: Date.now() - t0, reply: String(r.content || '').slice(0, 40) };
}

function setActive(key) {
  if (!PROVIDERS.some(function (p) { return p.key === key; })) return { ok: false, error: '未知的模型提供商' };
  const s = store.getSecrets();
  const per = s.llm && s.llm.providers && s.llm.providers[key];
  const legacyOk = key === 'deepseek' && s.deepseek && s.deepseek.apiKey;
  if (!per && !legacyOk) return { ok: false, error: providerByKey(key).name + ' 尚未配置 API Key，请先填写并保存' };
  s.llm = s.llm || { providers: {} };
  s.llm.provider = key;
  store.setSecrets(s);
  return { ok: true, status: status() };
}

/* 选择具体模型（同时把该家设为当前） */
function selectModel(p) {
  const key = String(p.provider || '').trim();
  const model = String(p.model || '').trim();
  if (!PROVIDERS.some(function (x) { return x.key === key; })) return { ok: false, error: '未知的模型提供商' };
  const def = providerByKey(key);
  const s = store.getSecrets();
  const per = (s.llm && s.llm.providers && s.llm.providers[key]) || (key === 'deepseek' ? (s.deepseek || {}) : null);
  const apiKey = vault.open((per && per.apiKey) || '');
  if (!apiKey) return { ok: false, error: def.name + ' 尚未配置 API Key，请先在模型配置中填写' };
  s.llm = s.llm || { providers: {} };
  s.llm.providers = s.llm.providers || {};
  s.llm.providers[key] = Object.assign({
    endpoint: per.endpoint || def.endpoint, apiKey: per.apiKey,
    maxTokens: def.maxTokens, temperature: 0.4
  }, s.llm.providers[key] || {}, { apiKey: vault.seal(apiKey), model: model || (def.models[0] && def.models[0].id) });
  s.llm.provider = key;
  store.setSecrets(s);
  return { ok: true, status: status() };
}

/* 图片模型增删改（多模型并存，选一条作为当前） */
function saveImageModel(p) {
  p = p || {};
  const s = store.getSecrets();
  const list = Array.isArray(s.imageModels) ? s.imageModels.slice() : [];
  const preset = IMAGE_PRESETS.find(function (x) { return x.key === p.preset; }) || null;
  const id = String(p.id || '').trim();
  const old = id ? list.find(function (x) { return x.id === id; }) : null;
  if (id && !old) return { ok: false, error: '图片模型不存在' };
  const endpoint = String(p.endpoint || (old && old.endpoint) || (preset && preset.endpoint) || '').trim();
  const model = String(p.model || (old && old.model) || (preset && preset.model) || '').trim();
  if (!endpoint || !/^https?:\/\//i.test(endpoint)) return { ok: false, error: 'API 地址必须以 http(s):// 开头' };
  if (!model) return { ok: false, error: '请填写或选择模型 ID' };
  const keyPlain = String(p.apiKey || '').trim();
  const key = keyPlain ? vault.seal(keyPlain) : ((old && old.apiKey) || '');
  if (!key) return { ok: false, error: '请填写该图片模型的 API Key' };
  const row = {
    id: old ? old.id : ('img_' + Math.random().toString(36).slice(2, 10)),
    name: String(p.name || (old && old.name) || (preset && preset.name) || model).trim(),
    preset: String(p.preset || (old && old.preset) || 'custom'),
    apiType: String(p.apiType || (old && old.apiType) || (preset && preset.apiType) || 'openai'),
    endpoint: endpoint, model: model,
    size: String(p.size || (old && old.size) || '1024x1024'),
    accountId: String(p.accountId || (old && old.accountId) || '').trim(),
    apiKey: key, enabled: p.enabled === undefined ? (old ? old.enabled !== false : true) : !!p.enabled,
    updatedAt: new Date().toISOString()
  };
  if (old) list[list.indexOf(old)] = row; else list.push(row);
  s.imageModels = list;
  if (p.active !== false || !s.imageActiveId) s.imageActiveId = row.id;
  store.setSecrets(s);
  return { ok: true, imageModels: imageModelsView() };
}

function removeImageModel(id) {
  const s = store.getSecrets();
  const list = Array.isArray(s.imageModels) ? s.imageModels.slice() : [];
  const i = list.findIndex(function (x) { return x.id === id; });
  if (i < 0) return { ok: false, error: '图片模型不存在' };
  list.splice(i, 1);
  s.imageModels = list;
  if (s.imageActiveId === id) s.imageActiveId = list.length ? list[0].id : '';
  store.setSecrets(s);
  return { ok: true, imageModels: imageModelsView() };
}

function setActiveImageModel(id) {
  const s = store.getSecrets();
  const list = Array.isArray(s.imageModels) ? s.imageModels : [];
  const row = list.find(function (x) { return x.id === id; });
  if (!row) return { ok: false, error: '图片模型不存在' };
  s.imageActiveId = id;
  store.setSecrets(s);
  return { ok: true, imageModels: imageModelsView() };
}

/* 给前端：掩码后的列表，永不回传明文 Key */
function imageModelsView() {
  const s = sec();
  const list = imageList().map(function (x) {
    const k = vault.open(x.apiKey || '');
    return { id: x.id, name: x.name, preset: x.preset, apiType: x.apiType, endpoint: x.endpoint,
      model: x.model, size: x.size, accountId: x.accountId || '', enabled: x.enabled !== false,
      configured: !!k, apiKeyMasked: k ? (k.slice(0, 4) + '****' + k.slice(-4)) : '',
      active: s.imageActiveId === x.id, updatedAt: x.updatedAt };
  });
  if (!list.length && (s.imageModel || {}).apiKey) {
    const k = vault.open(s.imageModel.apiKey);
    list.push({ id: 'legacy', name: s.imageModel.model || '旧配置', preset: 'custom', apiType: 'openai',
      endpoint: s.imageModel.endpoint || '', model: s.imageModel.model || '', size: s.imageModel.size || '',
      enabled: true, configured: !!k, apiKeyMasked: k ? (k.slice(0, 4) + '****' + k.slice(-4)) : '',
      active: true, updatedAt: null });
  }
  return { list: list, activeId: s.imageActiveId || (list[0] && list[0].id) || '',
    presets: IMAGE_PRESETS, configured: imageConfigured() };
}

module.exports = {
  PROVIDERS, PROVIDER: PROVIDERS, IMAGE_PRESETS, text, json, image, status, saveProvider, setActive, selectModel,
  repairJson, textConfigured, imageConfigured, textSettings, imageSettings, providerByKey, testProvider,
  saveImageModel, removeImageModel, setActiveImageModel, imageModelsView
};
