/* 迁移 004：Agent 管理中心
 * 1) 新增集合 agentBindings / agentAutomations / agentReports（幂等）
 * 2) 旧的 agentProfiles（按 profileId）汇报配置迁到 agentReports（按 agentKey）
 * 3) 旧的 agentSchedules 定时任务迁成总助手的自动化规则
 * 运行：node migrations/004_agent_hub.js
 */
'use strict';
const store = require('../lib/store');
const hub = require('../lib/agent-hub');

function arr(x) { return Array.isArray(x) ? x : []; }

function main() {
  const s = store.load();
  let created = 0;
  hub.COLLECTIONS.forEach(function (k) { if (!Array.isArray(s[k])) { s[k] = []; created++; } });

  let reports = 0;
  if (!s.agentReports.length) {
    arr(s.agentProfiles).forEach(function (row) {
      const a = hub.AGENTS.find(function (x) { return x.profileId === row.id; });
      if (!a) return;
      s.agentReports.push({ agentKey: a.key, report: Object.assign({}, row.report), updatedAt: row.updatedAt || new Date().toISOString() });
      reports++;
    });
  }

  let rules = 0;
  if (!s.agentAutomations.length) {
    arr(s.agentSchedules).forEach(function (x) {
      s.agentAutomations.push({
        id: 'auto_' + String(x.id || Math.random().toString(16).slice(2)),
        agentKey: 'chief', name: x.name || '定时任务', prompt: x.prompt || '',
        trigger: 'daily', time: x.time || '09:00', weekday: 1, scope: 'all', scopeValue: '',
        skillId: '', condition: null, writeToReport: true, retry: 0, approval: true,
        timezone: 'Asia/Shanghai', enabled: x.enabled !== false,
        lastRunAt: x.lastRunAt || null, lastStatus: x.lastStatus || null,
        createdAt: x.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString(),
        migratedFrom: 'agentSchedules'
      });
      rules++;
    });
  }
  store.save(s);

  /* 预生成默认绑定，避免首个请求时并发写库 */
  hub.AGENTS.forEach(function (a) { hub.view({ agent: a.key }); });

  console.log('集合新增 ' + created + ' 个；汇报配置迁移 ' + reports + ' 条；定时任务迁移 ' + rules + ' 条');
}

main();
