/* 模型调用错误解释器：把服务商返回的 HTTP 状态与错误体翻译成「下一步该做什么」。
 * 原则：不吞错误、不编造成功；保留服务商原文片段便于排查，但不打印密钥。 */
'use strict';

function bodyOf(text) {
  const raw = String(text || '');
  try {
    const j = JSON.parse(raw);
    const e = j.error;
    const msg = (e && (e.message || e.msg || e.code)) || j.message || j.detail || '';
    return String(msg || '').slice(0, 220);
  } catch (e) { return raw.slice(0, 220); }
}

/* status: HTTP 状态码；text: 响应体；providerName: 服务商中文名 */
function explain(status, text, providerName) {
  const name = providerName || '服务商';
  const detail = bodyOf(text);
  const tail = detail ? ' 服务商返回：' + detail : '';
  if (status === 401 || status === 403) {
    return { code: 'unauthorized', short: 'API Key 无效或无权限',
      message: 'API Key 无效或无权限（HTTP ' + status + '）。请到 ' + name + ' 控制台确认 Key 是否填错、是否已被删除或重置。' + tail };
  }
  if (status === 402) {
    return { code: 'no_balance', short: '账户余额不足',
      message: '账户余额不足（HTTP 402），Key 本身没问题，需要先充值。' + tail };
  }
  if (status === 404) {
    return { code: 'not_found', short: '地址或模型 ID 不对',
      message: '接口地址或模型 ID 不存在（HTTP 404）。检查 Base URL 是否少了 /v1，或模型 ID 是否属于该供应商。' + tail };
  }
  if (status === 429) {
    return { code: 'rate_limit', short: '限流或额度用尽',
      message: '触发限流或额度用尽（HTTP 429）。稍后重试，或到 ' + name + ' 控制台确认额度。' + tail };
  }
  if (status === 400 || status === 422) {
    return { code: 'bad_request', short: '请求参数不被接受',
      message: '服务商拒绝了请求参数（HTTP ' + status + '）。多为模型 ID 与协议不匹配，建议改用供应商预设模型。' + tail };
  }
  if (status >= 500) {
    return { code: 'upstream', short: '服务商侧异常',
      message: '服务商侧异常（HTTP ' + status + '）。不是你配置的问题，稍后重试。' + tail };
  }
  return { code: 'http_' + status, short: '连接失败',
    message: 'HTTP ' + status + (detail ? '：' + detail : '') };
}

/* 网络层错误（非 HTTP 状态） */
function explainNetwork(err, ms) {
  const e = String(err || '');
  if (/超时/.test(e) || /timeout/i.test(e)) {
    return { code: 'timeout', short: '请求超时',
      message: '请求超时' + (ms ? '（' + ms + 'ms）' : '') + '：地址不可达或服务商响应过慢。检查网络/代理，或调大「请求超时」。' };
  }
  if (/ENOTFOUND|EAI_AGAIN/i.test(e)) {
    return { code: 'dns', short: '域名解析失败',
      message: '域名解析失败：Base URL 可能写错，或当前网络无法访问该域名。' };
  }
  if (/ECONNREFUSED|ECONNRESET|socket hang up/i.test(e)) {
    return { code: 'network', short: '网络连接被拒绝',
      message: '网络连接被拒绝或中断：Base URL 端口不对、被防火墙拦截，或需要代理。' };
  }
  if (/certificate|self.signed|SSL|TLS/i.test(e)) {
    return { code: 'tls', short: '证书校验失败',
      message: 'HTTPS 证书校验失败：Base URL 可能指向自签名或错误域名。' };
  }
  return { code: 'network', short: '网络请求失败', message: '网络请求失败：' + (e || '未知原因') };
}

module.exports = { explain, explainNetwork, bodyOf };
