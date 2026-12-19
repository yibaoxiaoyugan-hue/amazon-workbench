/* 连接器凭证保险箱：AES-256-GCM 加密，密钥只存在服务端文件，永不进入 db / 前端 / 日志。
 * - 首次运行生成随机 32 字节密钥，文件权限 0600
 * - 密文格式：v1.<iv-base64>.<tag-base64>.<cipher-base64>
 * - 旧明文凭证可通过 open() 原样读出（平滑迁移），写入时一律加密
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');

const KEY_FILE = path.join(store.DATA_DIR, '.connector-key');
/* 同内容再存一份不带点的文件名：发布打包常忽略隐藏文件，
   带点的密钥丢失后已加密的凭证就解不开，这一份用于随数据目录一起迁移。 */
const KEY_MIRROR = path.join(store.DATA_DIR, 'connector-key');
let CACHE = null;
let _keyPersisted = false;

function readKey() {
  const tries = [KEY_FILE, KEY_MIRROR];
  for (let i = 0; i < tries.length; i++) {
    try {
      const buf = fs.readFileSync(tries[i]);
      if (buf.length >= 32) return buf.slice(0, 32);
    } catch (e) { /* 换下一个 */ }
  }
  return null;
}

function key() {
  if (CACHE) return CACHE;
  const found = readKey();
  if (found) { CACHE = found; _keyPersisted = true; return CACHE; }
  const k = crypto.randomBytes(32);
  try {
    fs.mkdirSync(store.DATA_DIR, { recursive: true });
    fs.writeFileSync(KEY_FILE, k, { mode: 0o600 });
    try { fs.chmodSync(KEY_FILE, 0o600); } catch (e) { /* Windows 忽略 */ }
    _keyPersisted = true;
  } catch (e) {
    /* 目录不可写时退化为内存密钥。必须告警：重启后本次加密的凭证将无法解开。 */
    console.error('[crypto-vault] 警告：无法把加密密钥写入 ' + KEY_FILE + '（' + e.message +
      '）。本次会话加密的凭证在服务重启后将无法解密，请检查数据目录权限。');
  }
  try {
    fs.writeFileSync(KEY_MIRROR, k, { mode: 0o600 });
    try { fs.chmodSync(KEY_MIRROR, 0o600); } catch (e) { /* Windows 忽略 */ }
  } catch (e) {
    console.error('[crypto-vault] 警告：密钥镜像写入失败（' + e.message + '），主密钥仍可用，但迁移时请一并备份主密钥文件。');
  }
  CACHE = k;
  return k;
}
/* 当前密钥是否已落盘（供状态页提示：false 表示重启会丢凭证）。 */
function keyPersisted() { return _keyPersisted; }

function seal(plain) {
  if (plain === null || plain === undefined || plain === '') return '';
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return 'v1.' + iv.toString('base64') + '.' + c.getAuthTag().toString('base64') + '.' + enc.toString('base64');
}

function open(value) {
  if (value === null || value === undefined || value === '') return '';
  const s = String(value);
  if (s.indexOf('v1.') !== 0) return s; // 历史明文，兼容读取
  try {
    const parts = s.split('.');
    if (parts.length !== 4) return '';
    const iv = Buffer.from(parts[1], 'base64');
    const tag = Buffer.from(parts[2], 'base64');
    const cipher = Buffer.from(parts[3], 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', key(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(cipher), d.final()]).toString('utf8');
  } catch (e) { return ''; }
}

function isSealed(value) { return String(value || '').indexOf('v1.') === 0; }

module.exports = { seal, open, isSealed, keyPersisted, KEY_FILE };
