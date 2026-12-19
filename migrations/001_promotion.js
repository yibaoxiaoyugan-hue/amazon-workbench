/* 数据库迁移 001：新增促销巡检相关集合
   注意：本项目使用 JSON 文档库（data/db.json），迁移即补齐集合结构与字段约束。
   如后续切换关系型数据库，下方 TABLES 即对应的建表语句。
*/
'use strict';
const store = require('../lib/store');
const U = require('../lib/util');

const TABLES = `
-- promotion_plans：促销计划
CREATE TABLE IF NOT EXISTS promotion_plans (
  id TEXT PRIMARY KEY, site TEXT NOT NULL, type TEXT NOT NULL,
  original_price NUMERIC, planned_member_price NUMERIC, planned_coupon TEXT,
  planned_deal_price NUMERIC, start_date TEXT NOT NULL, end_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active', note TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
-- promotion_plan_items：计划适用 ASIN
CREATE TABLE IF NOT EXISTS promotion_plan_items (
  id TEXT PRIMARY KEY, plan_id TEXT NOT NULL, asin TEXT NOT NULL, sku TEXT,
  FOREIGN KEY(plan_id) REFERENCES promotion_plans(id)
);
-- promotion_plan_history：计划修改记录
CREATE TABLE IF NOT EXISTS promotion_plan_history (
  id TEXT PRIMARY KEY, plan_id TEXT NOT NULL, at TEXT NOT NULL, action TEXT NOT NULL,
  before_json TEXT, after_json TEXT, note TEXT
);
-- promotion_actual_snapshots：实际促销状态快照（计划值与实际值物理分离）
CREATE TABLE IF NOT EXISTS promotion_actual_snapshots (
  id TEXT PRIMARY KEY, asin TEXT NOT NULL, site TEXT NOT NULL, date TEXT NOT NULL,
  collected_at TEXT NOT NULL, source TEXT NOT NULL, success INTEGER NOT NULL,
  field_status TEXT NOT NULL, actual_value TEXT NOT NULL, errors TEXT
);
-- promotion_mismatches：计划不符记录
CREATE TABLE IF NOT EXISTS promotion_mismatches (
  id TEXT PRIMARY KEY, asin TEXT NOT NULL, sku TEXT, site TEXT, plan_id TEXT,
  type TEXT NOT NULL, severity TEXT, description TEXT, planned_start TEXT,
  planned_end TEXT, detected_at TEXT, last_verified_at TEXT, data_source TEXT,
  status TEXT NOT NULL, handling_note TEXT, created_at TEXT
);
-- promotion_alert_logs：告警发送记录
CREATE TABLE IF NOT EXISTS promotion_alert_logs (
  id TEXT PRIMARY KEY, mismatch_id TEXT, channel TEXT, sent_at TEXT, result TEXT
);
CREATE INDEX IF NOT EXISTS idx_snap_asin_date ON promotion_actual_snapshots(asin, date);
CREATE INDEX IF NOT EXISTS idx_mm_status ON promotion_mismatches(status);
`;

function migrate() {
  const s = store.load();
  const before = store.COLLECTIONS.filter(k => !Array.isArray(s[k]));
  store.COLLECTIONS.forEach(k => { if (!Array.isArray(s[k])) s[k] = []; });
  // 字段补齐
  s.settings = Object.assign({
    monitored: [], dateRangeDays: 7, site: 'JP',
    toHandRule: { memberCouponStackable: false, verified: false,
      note: '会员价与 Coupon 叠加规则未验证，默认不可叠加' }
  }, s.settings || {});
  if (!Array.isArray(s.settings.monitored)) s.settings.monitored = [];
  s.meta = Object.assign({ createdAt: U.now(), app: 'listing-inspection-center', schemaVersion: 1 }, s.meta || {});
  s.meta.schemaVersion = 2;
  s.meta.migratedAt = U.now();
  store.save(s);
  return { ok: true, addedCollections: before, schemaVersion: 2, tables: TABLES };
}

if (require.main === module) {
  const r = migrate();
  console.log('迁移完成：', JSON.stringify({ added: r.addedCollections, version: r.schemaVersion }));
  console.log('关系型建表语句（供后续切换）：\n' + r.tables);
}
module.exports = { migrate, TABLES };
