/* DeepSeek 对话客户端：仅在模型配置页填写 API Key 后启用，密钥只留在服务端 */
'use strict';
const https = require('https');
const http = require('http');
const store = require('./store');
const vault = require('./crypto-vault');

function settings() {
  const sec = store.getSecrets();
  const ds = sec.deepseek || {};
  return {
    apiKey: vault.open(ds.apiKey || ''),
    endpoint: ds.endpoint || 'https://api.deepseek.com',
    model: ds.model || 'deepseek-chat'
  };
}
function configured() { return !!settings().apiKey; }

function chat(messages) {
  const c = settings();
  if (!c.apiKey) return Promise.resolve({ ok: false, error: 'DEEPSEEK_NOT_CONFIGURED' });
  return new Promise(function (resolve) {
    let url;
    try { url = new URL(c.endpoint.replace(/\/+$/, '') + '/chat/completions'); }
    catch (e) { return resolve({ ok: false, error: 'API 地址无效：' + e.message }); }
    const payload = JSON.stringify({
      model: c.model,
      messages: messages,
      temperature: 0.3,
      max_tokens: 1200,
      stream: false
    });
    const mod = url.protocol === 'http:' ? http : https;
    const req = mod.request({
      hostname: url.hostname, port: url.port || undefined, path: url.pathname + url.search, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + c.apiKey,
        'Content-Length': Buffer.byteLength(payload) }
    }, function (res) {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', function (d) { buf += d; if (buf.length > 4e6) req.destroy(new Error('响应过大')); });
      res.on('end', function () {
        if (res.statusCode !== 200) return resolve({ ok: false, error: 'DeepSeek HTTP ' + res.statusCode + ': ' + buf.slice(0, 200) });
        try {
          const j = JSON.parse(buf);
          const text = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
          if (!text) return resolve({ ok: false, error: 'DeepSeek 返回内容为空' });
          return resolve({ ok: true, content: text, model: c.model });
        } catch (e) { return resolve({ ok: false, error: 'DeepSeek 返回解析失败：' + e.message }); }
      });
    });
    req.setTimeout(60000, function () { req.destroy(new Error('DeepSeek 请求超时')); });
    req.on('error', function (e) { resolve({ ok: false, error: e.message }); });
    req.write(payload); req.end();
  });
}

module.exports = { configured, settings, chat };
