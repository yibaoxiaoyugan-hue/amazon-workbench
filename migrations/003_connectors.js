/* 迁移 003：统一连接器配置
 * 1) 新增集合（幂等）
 * 2) 将历史明文凭证升级为 AES-256-GCM 密文（已加密的跳过）
 * 运行：node migrations/003_connectors.js
 */
'use strict';
const store = require('../lib/store');
const vault = require('../lib/crypto-vault');

const NEW_COLLECTIONS = [
  'modelInstances', 'mcpServers', 'mcpTools', 'mcpQuotaSnapshots',
  'connectorUsageLogs', 'connectorHealthChecks', 'connectorAuditLogs',
  'connectorConfigHistory', 'connectorGrants'
];

function upgrade(value) {
  if (typeof value !== 'string' || !value || vault.isSealed(value)) return value;
  return vault.seal(value);
}

function main() {
  const s = store.load();
  let n = 0;
  NEW_COLLECTIONS.forEach(function (k) { if (!Array.isArray(s[k])) { s[k] = []; n++; } });
  store.save(s);

  const sec = store.getSecrets();
  let changed = 0;
  if (sec.deepseek && typeof sec.deepseek.apiKey === 'string' && sec.deepseek.apiKey) {
    sec.deepseek.apiKey = upgrade(sec.deepseek.apiKey); changed++;
  }
  if (sec.xiyou && typeof sec.xiyou.token === 'string' && sec.xiyou.token) {
    sec.xiyou.token = upgrade(sec.xiyou.token); changed++;
  }
  if (sec.imageModel && typeof sec.imageModel.apiKey === 'string' && sec.imageModel.apiKey) {
    sec.imageModel.apiKey = upgrade(sec.imageModel.apiKey); changed++;
  }
  if (sec.llm && sec.llm.providers) {
    Object.keys(sec.llm.providers).forEach(function (k) {
      const p = sec.llm.providers[k];
      if (p && typeof p.apiKey === 'string' && p.apiKey) { p.apiKey = upgrade(p.apiKey); changed++; }
    });
  }
  if (sec.office) {
    Object.keys(sec.office).forEach(function (k) {
      const row = sec.office[k];
      if (!row || typeof row !== 'object') return;
      Object.keys(row).forEach(function (f) {
        if (typeof row[f] === 'string' && row[f]) { row[f] = upgrade(row[f]); changed++; }
      });
    });
  }
  if (changed) store.setSecrets(sec);
  console.log('迁移完成：新增集合 ' + n + ' 个，加密凭证 ' + changed + ' 项');
}

main();
