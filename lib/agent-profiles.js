/* AI 运营团队 · Agent 档案与「消息与汇报」配置
 * 原则：
 *  1) 汇报配置真实持久化（办公软件 / 对象 / 频率 / 时间 / 内容多选 / 即时提醒 / 同步总助手）；
 *  2) 配置只是「计划发送」的意图，办公软件未连接时绝不声称已发送；
 *  3) 预览文案由配置实时生成，不写死。
 */
'use strict';
const store = require('./store');
const U = require('./util');

const OFFICES = [
  { key: 'feishu', name: '飞书', color: '#3370ff' },
  { key: 'dingtalk', name: '钉钉', color: '#1677ff' },
  { key: 'wecom', name: '企业微信', color: '#07c160' }
];

const CONTENTS = [
  { key: 'tasks', label: '今日完成任务' },
  { key: 'metrics', label: '业务核心指标' },
  { key: 'issues', label: '异常问题与风险' },
  { key: 'artifacts', label: '工作成果文件' },
  { key: 'approvals', label: '待人工审核事项' },
  { key: 'plan', label: '下一步工作计划' }
];

const WEEK_LABEL = ['', '一', '二', '三', '四', '五', '六', '日'];

function defaultReport(over) {
  return Object.assign({
    enabled: true,
    office: 'feishu',
    target: '',
    targetType: 'group',
    freq: 'daily',
    time: '09:30',
    weekday: 1,
    monthday: 1,
    contents: { tasks: true, metrics: true, issues: true, artifacts: true, approvals: true, plan: true },
    instantAlert: true,
    syncChief: true,
    lastSentAt: null,
    lastStatus: null
  }, over || {});
}

const DEFAULT_PROFILES = [
  { id: 'ads', name: 'AI 广告优化师', role: '广告投放与优化', icon: '◈', tone: 'purple',
    desc: '巡检广告活动、搜索词分析、否词与竞价建议',
    report: defaultReport({ target: '广告运营群', time: '09:30' }) },
  { id: 'daily', name: '店铺运营助手', role: '店铺日常巡检', icon: '▤', tone: 'blue',
    desc: 'Listing 巡检、异常监控、评分与合规检查',
    report: defaultReport({ target: '店铺运营群', time: '09:00' }) },
  { id: 'selection', name: '选品分析师', role: '选品与市场调研', icon: '◇', tone: 'teal',
    desc: '市场机会、竞争格局、新品立项评估',
    report: defaultReport({ target: '选品立项群', time: '10:00' }) },
  { id: 'listing', name: 'Listing 助手', role: 'Listing 内容生产', icon: '✎', tone: 'orange',
    desc: '卖点提炼、多语言文案、图片与 A+ 草稿',
    report: defaultReport({ target: 'Listing 协作群', time: '09:30' }) },
  { id: 'supply', name: '供应链助理', role: '库存与备货', icon: '▦', tone: 'green',
    desc: '库存监控、销量预测、补货测算与断货预警',
    report: defaultReport({ target: '供应链群', time: '09:00' }) },
  { id: 'service', name: '客服专员', role: '客户回复与售后', icon: '◉', tone: 'pink',
    desc: '客户回复草稿、退换货与差评处理建议',
    report: defaultReport({ target: '客服群', time: '10:00' }) },
  { id: 'analytics', name: '数据分析师', role: '经营分析', icon: '▥', tone: 'indigo',
    desc: '经营指标、趋势对比、经营分析报告',
    report: defaultReport({ target: '管理层群', time: '18:00' }) },
  { id: 'monitor', name: 'asin竞品监控助手', role: '竞品监控与竞争影响分析', icon: '◎', tone: 'purple',
    desc: '竞品价格促销、Listing、关键词与评分监控，影响分析与消息汇报',
    report: defaultReport({ target: '竞品监控群', time: '09:00' }) },
  { id: 'chief', name: 'AI 总司令', role: '汇总与汇报', icon: '✦', tone: 'purple', isChief: true,
    desc: '汇总各 Agent 成果，向管理层发送整体经营汇报',
    report: defaultReport({ target: '管理层群', time: '18:00' }) }
];

function profileById(id) {
  return DEFAULT_PROFILES.find(function (x) { return x.id === id; }) || null;
}

function mergeReport(base, saved) {
  const r = Object.assign({}, base, saved || {});
  r.contents = Object.assign({}, base.contents, (saved && saved.contents) || {});
  return r;
}

function list() {
  const s = store.load();
  const saved = Array.isArray(s.agentProfiles) ? s.agentProfiles : [];
  const profiles = DEFAULT_PROFILES.map(function (d) {
    const sv = saved.find(function (x) { return x.id === d.id; }) || {};
    return Object.assign({}, d, {
      report: mergeReport(d.report, sv.report || {}),
      updatedAt: sv.updatedAt || null
    });
  });
  return {
    ok: true,
    profiles: profiles,
    offices: OFFICES,
    contents: CONTENTS,
    note: '汇报配置已真实持久化。真实推送需要先连接办公软件；当前未对接真实开放平台，配置保存后不会实际发送。'
  };
}

function save(p) {
  const id = p && p.id;
  const d = profileById(id);
  if (!d) return { ok: false, error: 'Agent 不存在' };
  const r = (p && p.report) || {};
  const report = {
    enabled: r.enabled !== false,
    office: ['feishu', 'dingtalk', 'wecom', 'none'].indexOf(r.office) >= 0 ? r.office : 'feishu',
    target: String(r.target === undefined ? d.report.target : r.target).slice(0, 60),
    targetType: r.targetType === 'user' ? 'user' : 'group',
    freq: ['daily', 'weekly', 'monthly'].indexOf(r.freq) >= 0 ? r.freq : 'daily',
    time: /^([01]?\d|2[0-3]):[0-5]\d$/.test(String(r.time || '')) ? String(r.time).slice(0, 5) : '09:30',
    weekday: Math.min(7, Math.max(1, Number(r.weekday) || 1)),
    monthday: Math.min(28, Math.max(1, Number(r.monthday) || 1)),
    contents: {},
    instantAlert: !!r.instantAlert,
    syncChief: !!r.syncChief,
    lastSentAt: null,
    lastStatus: null
  };
  CONTENTS.forEach(function (c) { report.contents[c.key] = !!(r.contents && r.contents[c.key]); });

  const s = store.load();
  s.agentProfiles = Array.isArray(s.agentProfiles) ? s.agentProfiles : [];
  const row = { id: id, report: report, updatedAt: U.now() };
  const i = s.agentProfiles.findIndex(function (x) { return x.id === id; });
  if (i >= 0) s.agentProfiles[i] = row; else s.agentProfiles.push(row);
  store.save(s);
  return { ok: true, profile: { id: id, report: report }, preview: preview({ id: id, report: report }).text };
}

function freqLabel(r) {
  if (r.freq === 'weekly') return '每周' + WEEK_LABEL[r.weekday] + ' ' + r.time;
  if (r.freq === 'monthly') return '每月 ' + r.monthday + ' 日 ' + r.time;
  return '每日 ' + r.time;
}

function preview(p) {
  const d = profileById(p && p.id);
  if (!d) return { ok: false, error: 'Agent 不存在' };
  const r = (p && p.report) || d.report;
  const office = OFFICES.find(function (o) { return o.key === r.office; });
  const officeName = office ? office.name : '未选择';
  const targetName = r.target ? r.target : '未指定汇报对象';
  const contentCount = CONTENTS.filter(function (c) { return !!(r.contents && r.contents[c.key]); }).length;
  const targetText = r.target ? (r.targetType === 'user' ? '「' + targetName + '」（私聊）' : '「' + targetName + '」') : '';

  let text;
  if (!office) {
    text = d.name + ' 尚未选择办公软件，汇报配置不会实际发送。';
  } else if (!r.target) {
    text = d.name + ' 将在 ' + freqLabel(r) + ' 向' + officeName + '发送工作汇报，但尚未指定汇报对象。';
  } else {
    text = d.name + ' 将在 ' + freqLabel(r) + ' 向' + officeName + ' 的' + targetText + ' 发送工作汇报，包含 ' + contentCount + ' 类内容。';
  }
  if (r.instantAlert) text += '已选择异常即时提醒。';
  if (r.syncChief && !d.isChief) text += '已选择向总助手同步汇报。';
  text += '（当前办公软件未连接，配置仅保存，不会真实发送。）';
  return { ok: true, text: text, contentCount: contentCount,
    officeName: officeName, freq: freqLabel(r), target: targetName };
}

module.exports = {
  OFFICES, CONTENTS, DEFAULT_PROFILES, WEEK_LABEL,
  list, save, preview, profileById
};
