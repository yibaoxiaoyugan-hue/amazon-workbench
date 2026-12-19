'use strict';
// 真实数据源：把西柚 MCP 包装成 skill 的 D1/D2/D3 适配器。
// 凭据走主工作台统一的 secrets 存储（跟随 LI_DATA_DIR），不落库、不打印。
const path = require('node:path');
const https = require('node:https');
const store = require('../../lib/store');
const vault = require('../../lib/crypto-vault');

const WORKBENCH = path.resolve(__dirname, '..', '..');
const USER_TASK = '为 25000mAh 笔记本充电宝（未上架）在 JP 站建立新品词库，竞品 ASIN B0DT4RGDSJ；每轮查询前报积分上限，确认后执行，查后报实际花费';

function loadCred() {
  /* 不再硬编码 data/secrets.json：store.getSecrets() 会跟随 LI_DATA_DIR，
     且 token 可能是 vault 加密后的 v1... 密文，必须解密后才能作为 Bearer 使用。 */
  const s = store.getSecrets();
  const x = s.xiyou || {};
  return { endpoint: x.endpoint || 'https://mcp.xydc.com/mcp', token: vault.open(x.token || '') };
}

let seq = 0;
function post(body, timeoutMs) {
  const { endpoint, token } = loadCred();
  return new Promise((resolve, reject) => {
    let url;
    try { url = new URL(endpoint); } catch (e) { return reject(new Error('MCP 地址无效')); }
    const payload = JSON.stringify(body);
    const req = https.request({
      hostname: url.hostname, port: url.port || 443, path: url.pathname + url.search, method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/event-stream',
        'Authorization': 'Bearer ' + token,
        'Content-Length': Buffer.byteLength(payload)
      }
    }, res => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', d => { buf += d; if (buf.length > 8e6) req.destroy(new Error('响应过大')); });
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error('MCP HTTP ' + res.statusCode + ': ' + buf.slice(0, 160)));
        let text = buf;
        const lines = buf.split('\n').filter(l => l.indexOf('data:') === 0);
        if (lines.length) text = lines.map(l => l.slice(5).trim()).join('');
        try { resolve(JSON.parse(text)); } catch (e) { reject(new Error('MCP 返回非 JSON: ' + buf.slice(0, 160))); }
      });
    });
    req.setTimeout(timeoutMs || 90000, () => req.destroy(new Error('MCP 请求超时')));
    req.on('error', reject);
    req.write(payload); req.end();
  });
}

function creditsOf(root, data) {
  const cands = [root && root.cost_credits, data && data.cost_credits,
    data && data._costCredits, root && root.result && root.result.cost_credits];
  for (const c of cands) if (c !== undefined && c !== null && !isNaN(Number(c))) return Number(c);
  return 0;
}

// 返回 { ok, source, rows, cost, raw, error } —— cost 为本调用真实消耗
async function callTool(name, args, intentSummary, cap) {
  const body = {
    jsonrpc: '2.0', id: ++seq, method: 'tools/call',
    params: { name, arguments: Object.assign({}, args, {
      user_task: USER_TASK,
      intent_summary: intentSummary || '获取真实关键词市场数据用于建词库'
    }) }
  };
  const r = await post(body);
  if (r.error) return { ok: false, source: 'xydc-mcp', rows: [], cost: creditsOf(r), error: r.error.message || 'MCP 调用失败' };
  const text = r.result && r.result.content && r.result.content[0] && r.result.content[0].text;
  if (!text) return { ok: false, source: 'xydc-mcp', rows: [], cost: creditsOf(r), error: 'MCP 返回内容为空' };
  let data;
  try { data = JSON.parse(text); } catch (e) { return { ok: false, source: 'xydc-mcp', rows: [], cost: creditsOf(r, null), error: '内容解析失败' }; }
  if (data.status && data.status >= 400) {
    return { ok: false, source: 'xydc-mcp', rows: [], cost: creditsOf(r, data), error: (data.data && data.data.message) || ('业务错误 ' + data.status) };
  }
  if (data.data && data.data.error) {
    return { ok: false, source: 'xydc-mcp', rows: [], cost: creditsOf(r, data), error: String(data.data.data || data.data.error) };
  }
  const cost = creditsOf(r, data);
  if (cap !== undefined && cost > cap) {
    // 真实消耗已发生，无法回退；记录为超支，供上层如实上报
    return { ok: true, source: 'xydc-mcp', rows: [], cost, raw: data.data, overCap: true,
      error: '本次消耗 ' + cost + ' 超过预算上限 ' + cap + '（已实际扣除，无法回退）' };
  }
  return { ok: true, source: 'xydc-mcp', rows: [], cost, raw: data.data };
}

module.exports = { callTool, creditsOf, loadCred, USER_TASK, WORKBENCH };
