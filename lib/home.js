/* 首页 · 每日运营驾驶舱：只聚合真实已落库数据，缺失数据源明确标注，不生成 Mock。 */
'use strict';
const fs = require('fs');
const path = require('path');
const store = require('./store');
const U = require('./util');
const mcp = require('./mcp');

const KR_STATE = path.join(__dirname, '..', 'keyword-research', 'live', 'state.json');

const NO_SOURCE = 'no_source';
const OPEN_TODO_STATUS = ['待处理', '处理中'];
const DONE_TODO_STATUS = ['已完成', '已忽略'];

function krState() {
  try {
    if (!fs.existsSync(KR_STATE)) return null;
    const st = JSON.parse(fs.readFileSync(KR_STATE, 'utf8'));
    return { data: st, updatedAt: fs.statSync(KR_STATE).mtime.toISOString() };
  } catch (e) { return null; }
}
function arr(x) { return Array.isArray(x) ? x : []; }
function num(x) { return (x === null || x === undefined || x === '' || isNaN(Number(x))) ? null : Number(x); }
function dateOf(x) { return x ? String(x).slice(0, 10) : ''; }
function today() { return U.today(); }
function inDays(iso, days) {
  if (!iso) return false;
  const t = Date.now() - new Date(iso).getTime();
  return t >= 0 && t <= days * 86400000;
}
function lastDays(iso, days) {
  if (!iso) return false;
  return Date.now() - new Date(iso).getTime() <= days * 86400000;
}
function shortText(x, n) {
  const s = String(x === null || x === undefined ? '' : x).replace(/\s+/g, ' ').trim();
  return s.length > (n || 90) ? s.slice(0, n || 90) + '…' : s;
}
function pct(a, b) { return (a === null || b === null || !b) ? null : U.round(a / b * 100, 1); }

/* ---------------- 指标目录：每个指标都必须有来源或明确无来源 ---------------- */
function metricCatalog(s, kr) {
  const products = arr(s.products);
  const mismatches = arr(s.mismatches).filter(function (m) { return DONE_TODO_STATUS.indexOf(m.status) < 0; });
  const diagTasks = arr(s.listingDiagnosisTasks);
  const findings = arr(s.listingDiagnosisFindings);
  const compGroups = arr(s.competitorGroups);
  const compHistory = arr(s.competitorHistory);
  const recentComp = compHistory.filter(function (h) { return lastDays(h.collectedAt, 7); });
  const pool = kr ? arr(kr.data.pool) : [];
  const diagFunnel = diagTasks.length ? (diagTasks[0].funnelRaw || {}) : {};
  const units = num((diagFunnel.current || {}).units);
  const traffic = num(((diagFunnel.trafficRow || {}).current));

  const def = function (id, label, value, display, unit, status, source, note, view, tone) {
    return { id, label, value, display, unit, status, source, note, view, tone: tone || 'purple' };
  };
  const core = [
    def('sales', '销售额', null, '未接入', '¥', NO_SOURCE, null,
      '西柚 MCP 不提供店铺级销售额；需导入销售报表或 Amazon Business Reports 后计算。', 'data', 'purple'),
    def('orders', '订单量', null, '未接入', '单', NO_SOURCE, null,
      '无后台订单报表来源。诊断任务中有第三方估算近 30 天订单，不等同于后台真实订单。', 'reports', 'blue'),
    def('sessions', 'Sessions', null, '未接入', '次', NO_SOURCE, null,
      '西柚 MCP 提供「总流量」但非 Amazon Sessions；Sessions 需导入 Business Reports。', 'reports', 'blue'),
    def('cvr', 'CVR', null, '未接入', '%', NO_SOURCE, null,
      'CVR = 订单量 ÷ Sessions，当前两项后台字段均无来源，不计算。', 'reports', 'green'),
    def('adSpend', '广告花费', null, '未接入', '¥', NO_SOURCE, null,
      '西柚 MCP 工具列表无广告报表字段；需导入 SP/SB/SD 广告报表。', 'ads', 'orange'),
    def('acos', 'ACOS', null, '未接入', '%', NO_SOURCE, null,
      'ACOS = 广告花费 ÷ 广告销售额，两项均无来源。', 'ads', 'orange'),
    def('tacos', 'TACOS', null, '未接入', '%', NO_SOURCE, null,
      'TACOS = 广告花费 ÷ 总销售额，两项均无来源。', 'ads', 'orange'),
    def('profit', '利润', null, '未接入', '¥', NO_SOURCE, null,
      '缺少售价之外的成本、佣金、FBA、退货与广告分摊真实数据，不估算。', 'selection-profit', 'red')
  ];
  const real = [
    def('monitored', '监控 ASIN', products.length, String(products.length), '个', 'real', '商品管理（本地真实录入）',
      '已录入监控的 ASIN × 站点数量。', 'monitor', 'purple'),
    def('anomalies', '待处理异常', mismatches.length, String(mismatches.length), '项', 'real', 'asin巡检 / 西柚 MCP',
      '计划执行偏差，未含已解决与已忽略。', 'monitor', 'red'),
    def('diagFindings', '诊断待审发现', findings.filter(function (f) {
      const d = f.data || {}; return ['P1', 'P2'].indexOf(d.severity) >= 0 && d.review_status === '待审核';
    }).length, String(findings.filter(function (f) {
      const d = f.data || {}; return ['P1', 'P2'].indexOf(d.severity) >= 0 && d.review_status === '待审核';
    }).length), '项', 'real', 'AI Listing 诊断 / 西柚 MCP',
      'P1/P2 且待审核，进入今日待办。', 'diagnosis', 'red'),
    def('keywordPool', '关键词池', pool.length, String(pool.length), '词', 'real', '新品关键词调研 / 西柚 MCP',
      kr ? ('最后更新 ' + AppDate(kr.updatedAt)) : '尚无调研产出。', 'keyword-research', 'green'),
    def('compChanges', '竞品近期变化', recentComp.length, String(recentComp.length), '条', 'real', '竞品对标 / 西柚 MCP',
      '近 7 天真实采集的价格 / BSR / 评分变化记录。', 'competitor', 'orange'),
    def('estOrders30d', '近30天订单（估算）', units, units === null ? '—' : String(units), '单', 'real',
      '西柚 MCP get_asin_orders_last_30_days（第三方估算）',
      '第三方估算值，非卖家后台真实订单，不用于财务计算。', 'diagnosis', 'blue'),
    def('traffic', '访问量（西柚总流量）', traffic, traffic === null ? '—' : Number(traffic).toLocaleString('zh-CN'), '次', 'real',
      '西柚 MCP get_asin_traffic', '非 Amazon Sessions，不可直接计算 CVR。', 'diagnosis', 'blue'),
    def('compGroups', '竞品对标组', compGroups.length, String(compGroups.length), '组', 'real', '竞品对标中心（本地真实录入）',
      '已建立的「自有子 ASIN → 竞品」对标分组。', 'competitor', 'purple')
  ];
  return { core, real, all: core.concat(real) };
}
function AppDate(iso) { return iso ? String(iso).replace('T', ' ').slice(0, 16) : '—'; }

/* ---------------- 自动生成今日待办（统一汇总 / 异常去重 / 任务分级） ---------------- */
function buildTodos(s, kr) {
  const out = [];
  const push = function (t) {
    if (!t.key || !t.title) return;
    t.id = 'todo_' + t.key.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
    out.push(t);
  };
  // 1. Listing 巡检异常
  arr(s.mismatches).forEach(function (m) {
    if (DONE_TODO_STATUS.indexOf(m.status) >= 0) return;
    push({
      key: 'inspection:' + m.id, title: '巡检异常：' + (m.asin || '') + ' · ' + (m.typeLabel || m.type || '异常'),
      detail: shortText(m.description, 120), module: 'asin巡检', priority: m.severity === 'high' ? 'P1' : m.severity === 'medium' ? 'P2' : 'P3',
      evidence: '计划 ' + (m.plannedStart || '—') + ' ~ ' + (m.plannedEnd || '—') + '；来源 ' + (m.dataSource || '—'),
      possible: ['促销后台审核未通过', '活动配置时间错误', '数据源尚未更新（待核查假设）'],
      target: { view: 'monitor', asin: m.asin, site: m.site }, source: '西柚 MCP + 促销计划'
    });
  });
  // 2. Listing 诊断 P1/P2 待审核发现（同类合并，避免重复刷屏）
  arr(s.listingDiagnosisTasks).forEach(function (task) {
    const groups = {};
    arr(s.listingDiagnosisFindings).filter(function (x) { return x.taskId === task.id; }).forEach(function (x) {
      const f = x.data || {};
      if (['P1', 'P2'].indexOf(f.severity) < 0 || f.review_status !== '待审核') return;
      const gk = (f.issue_type || '其他') + '|' + (f.severity || 'P2');
      if (!groups[gk]) groups[gk] = { type: f.issue_type || '待审发现', severity: f.severity || 'P2', count: 0, evidence: [], sources: [] };
      groups[gk].count++;
      if (groups[gk].evidence.length < 3) groups[gk].evidence = groups[gk].evidence.concat(arr(f.evidence).slice(0, 2));
      if (groups[gk].sources.indexOf(f.source) < 0 && f.source) groups[gk].sources.push(f.source);
    });
    Object.keys(groups).forEach(function (gk) {
      const g = groups[gk];
      push({
        key: 'diagnosis:' + task.id + ':' + gk,
        title: 'Listing ' + g.severity + '：' + g.type + (g.count > 1 ? '（' + g.count + ' 项同类）' : ''),
        detail: shortText(g.evidence.join('；') || '见诊断任务明细', 120),
        module: 'AI Listing 诊断', priority: g.severity,
        evidence: '同类 ' + g.count + ' 项；来源 ' + (g.sources.join('/') || '诊断规则引擎'),
        possible: ['真实内容缺失', '公开数据源限制导致字段不可得（待核查假设）'],
        target: { view: 'diagnosis', id: task.id, asin: task.asin, site: task.site }, source: '西柚 MCP 真实采集'
      });
    });
    arr(s.listingExperimentPlans).filter(function (x) { return x.taskId === task.id && (x.data || {}).status === '待执行'; })
      .slice(0, 2).forEach(function (x) {
        push({
          key: 'experiment:' + task.id + ':' + (x.data.week || ''), title: '实验待执行：' + (x.data.week || ''),
          detail: shortText((x.data.items || []).join('；'), 110), module: 'AI Listing 诊断',
          priority: 'P3', evidence: '观察 ' + (x.data.observe || '—') + '；指标 ' + (x.data.targetMetric || '—'),
          possible: ['尚未安排负责人与执行窗口（待核查假设）'],
          target: { view: 'diagnosis', id: task.id }, source: '诊断规则引擎'
        });
      });
  });
  // 3. 竞品真实变化（近 7 天采集，按 ASIN+类型汇总）
  const compMap = {};
  arr(s.competitorHistory).forEach(function (h) {
    if (!lastDays(h.collectedAt, 7)) return;
    const k = (h.asin || '') + '|' + (h.type || '');
    if (!compMap[k]) compMap[k] = { asin: h.asin, site: h.site, type: h.type, rows: [] };
    compMap[k].rows.push(h);
  });
  const TYPE_LABEL = { price: '价格', bsr: 'BSR', ratings: '评分数', traffic: '流量', order: '订单' };
  Object.keys(compMap).slice(0, 6).forEach(function (k) {
    const g = compMap[k], rows = g.rows.slice().sort(function (a, b) { return dateOf(a.date).localeCompare(dateOf(b.date)); });
    const first = rows[0], last = rows[rows.length - 1];
    const a = num((first.data || {})[g.type === 'price' ? 'price' : g.type === 'bsr' ? 'rank' : g.type]),
      b = num((last.data || {})[g.type === 'price' ? 'price' : g.type === 'bsr' ? 'rank' : g.type]);
    push({
      key: 'competitor:' + k, title: '竞品变化：' + g.asin + ' · ' + (TYPE_LABEL[g.type] || g.type),
      detail: a !== null && b !== null ? ('由 ' + a + ' 变为 ' + b + '（' + dateOf(first.date) + ' → ' + dateOf(last.date) + '）') :
        ('共 ' + rows.length + ' 条变化记录，最近 ' + dateOf(last.date)),
      module: '竞品对标', priority: g.type === 'price' ? 'P2' : 'P3',
      evidence: '来源 xydc-mcp，采集于 ' + AppDate(last.collectedAt),
      possible: ['竞品主动调价 / 促销', '类目排名波动（待核查假设）'],
      target: { view: 'competitor', asin: g.asin, site: g.site }, source: '西柚 MCP 竞品历史'
    });
  });
  // 4. 关键词库数据缺口（原始报文真实缺失，不估算）
  if (kr) {
    const pool = arr(kr.data.pool);
    const cvrMissing = pool.filter(function (p) { return p.cvr === null || p.cvr === undefined || p.cvr === ''; }).length;
    if (cvrMissing) push({
      key: 'keyword:cvr-missing', title: '关键词库：' + cvrMissing + ' 词缺少 CVR',
      detail: '原始报文未提供这些词的 CVR，工作台不估算。可导入后台 Search Query 报告补齐。',
      module: '关键词分析', priority: 'P2',
      evidence: '词库 ' + pool.length + ' 词，其中 ' + cvrMissing + ' 词 CVR 缺失；来源 西柚 MCP get_keyword_info',
      possible: ['数据源本身未返回该字段', '查询周期无足够样本（待核查假设）'],
      target: { view: 'keyword-research' }, source: '西柚 MCP 原始报文'
    });
    const ctrMissing = pool.filter(function (p) { return !p.ctr || String(p.ctr).indexOf('未查') >= 0; }).length;
    if (ctrMissing) push({
      key: 'keyword:ctr-unsourced', title: '关键词库：' + ctrMissing + ' 词 CTR 无来源',
      detail: 'CTR = 点击 ÷ 曝光；西柚 MCP 工具列表无曝光量字段，工作台标注「未查（无来源）」。',
      module: '关键词分析', priority: 'P3',
      evidence: '需广告报表曝光量才能计算', possible: ['数据源不提供曝光量（已确认）'],
      target: { view: 'keyword-research' }, source: '字段能力测试'
    });
  }
  // 5. 经营数据源缺口（一次性汇总，不重复刷屏）
  push({
    key: 'data:missing-core', title: '经营数据未接入：销售额 / Sessions / 广告 / 利润',
    detail: '首页核心经营指标目前无真实来源，已明确标注「未接入」。导入销售报表、广告报表后即可自动计算 CVR / ACOS / TACOS / 利润。',
    module: '数据中心', priority: 'P2',
    evidence: '西柚 MCP 工具能力测试：无店铺级销售额、曝光量、广告花费、后台 Sessions 字段',
    possible: ['尚未导入后台报表', '数据源授权范围不足（待核查假设）'],
    target: { view: 'data' }, source: 'MCP 能力测试报告'
  });
  // 6. 采集失败（近 30 天真实日志）
  const failed = arr(s.collectLogs).filter(function (l) { return l.level === 'warn' || l.level === 'error'; }).slice(0, 1);
  if (failed.length) push({
    key: 'system:collect-failed', title: '采集失败需人工复核',
    detail: shortText(failed[0].message, 120), module: '数据中心', priority: 'P2',
    evidence: '日志时间 ' + AppDate(failed[0].at), possible: ['接口限流 / Token 失效 / ASIN 站点不匹配（待核查假设）'],
    target: { view: 'monitor' }, source: '工作台采集日志'
  });

  // 持久化的人工字段覆盖：状态 / 负责人 / 截止时间 / 备注
  const saved = arr(s.homeTodos);
  const merged = out.map(function (t) {
    const hit = saved.find(function (x) { return x.key === t.key; });
    return Object.assign({}, t, {
      status: hit ? (hit.status || '待处理') : '待处理',
      owner: hit ? (hit.owner || '') : '',
      dueAt: hit ? (hit.dueAt || '') : '',
      note: hit ? (hit.note || '') : '',
      updatedAt: hit ? hit.updatedAt : null
    });
  });
  const order = { P1: 0, P2: 1, P3: 2 };
  const rank = function (p) { return order[p] === undefined ? 9 : order[p]; };
  merged.sort(function (a, b) { return rank(a.priority) - rank(b.priority); });
  return { list: merged, generatedAt: new Date().toISOString(),
    note: '由各业务模块真实数据自动生成，同 key 去重；「可能原因」为待核查假设，不是确定结论。' };
}

/* ---------------- AI 今日运营简报 ---------------- */
function buildBrief(s, kr, todos) {
  const k = arr(s.mismatches).filter(function (m) { return DONE_TODO_STATUS.indexOf(m.status) < 0; }).length;
  const diag = arr(s.listingDiagnosisTasks);
  const pendingFindings = arr(s.listingDiagnosisFindings).filter(function (f) {
    const d = f.data || {}; return ['P1', 'P2'].indexOf(d.severity) >= 0 && d.review_status === '待审核';
  }).length;
  const recentComp = arr(s.competitorHistory).filter(function (h) { return lastDays(h.collectedAt, 7); }).length;
  const pool = kr ? arr(kr.data.pool) : [];
  const items = [
    {
      id: 'b1', title: 'asin巡检', priority: k ? 'P1' : 'P3',
      what: '监控 ' + arr(s.products).length + ' 个 ASIN，发现 ' + k + ' 项待处理异常。',
      why: k ? ('可能原因：促销审核 / 活动时间配置 / 数据源延迟（待核查假设）') : '本次未发现待处理异常。',
      next: k ? '打开今日待办，按优先级逐项复核。' : '保持日常巡检节奏。',
      source: 'asin巡检 / 西柚 MCP'
    },
    {
      id: 'b2', title: 'AI Listing 诊断', priority: pendingFindings ? 'P2' : 'P3',
      what: '已完成 ' + diag.length + ' 个诊断任务，' + pendingFindings + ' 项 P1/P2 发现待审核。',
      why: pendingFindings ? '可能原因：Listing 内容字段缺失或公开数据源限制（待核查假设）。' : '暂无待审核的高优先级发现。',
      next: pendingFindings ? '进入诊断任务逐条审核，未证实内容不要直接改 Listing。' : '可继续补充业务报告提升诊断精度。',
      source: 'AI Listing 诊断 / 西柚 MCP'
    },
    {
      id: 'b3', title: '竞品对标', priority: recentComp ? 'P2' : 'P3',
      what: '近 7 天采集到 ' + recentComp + ' 条竞品变化记录。',
      why: recentComp ? '可能原因：竞品调价、促销或类目排名波动（待核查假设）。' : '近 7 天无新增竞品采集记录。',
      next: recentComp ? '查看竞品对标中心的变化明细，确认是否调整价格策略。' : '如需跟踪，先在竞品对标中心建立分组并采集。',
      source: '竞品对标中心 / 西柚 MCP'
    },
    {
      id: 'b4', title: '关键词库', priority: 'P3',
      what: pool.length ? ('词库 ' + pool.length + ' 词；CVR 覆盖 ' + pool.filter(function (p) { return p.cvr !== null && p.cvr !== undefined && p.cvr !== ''; }).length +
        '/' + pool.length + '，CTR 无来源。') : '尚无新品关键词调研产出。',
      why: 'CVR 与 CTR 的缺失来自原始报文字段能力限制，不是解析失败。',
      next: pool.length ? '补齐 CVR 与曝光量后再评估投放优先级。' : '到「新品关键词调研」按预算确认后执行。',
      source: '新品关键词调研 / 西柚 MCP'
    },
    {
      id: 'b5', title: '今日待办', priority: todos.list.filter(function (t) { return t.priority === 'P1'; }).length ? 'P1' : 'P2',
      what: '共生成 ' + todos.list.length + ' 条待办，其中 P1 ' + todos.list.filter(function (t) { return t.priority === 'P1'; }).length + ' 条。',
      why: '由各模块真实异常与数据缺口汇总去重生成。',
      next: '先处理 P1，再按负责人和截止时间推进。',
      source: '首页自动巡检引擎'
    }
  ];
  return {
    generatedAt: new Date().toISOString(), date: today(), items,
    disclaimer: '本简报仅使用工作台已落库的真实数据；"可能原因"均为待核查假设，未经数据源验证不作为结论。'
  };
}

/* ---------------- 自动化执行动态 ---------------- */
function buildAutomation(s, kr) {
  const rows = [];
  const day = today();
  const recentLogs = arr(s.collectLogs).slice(0, 40);
  recentLogs.forEach(function (l) {
    rows.push({
      id: 'auto_' + l.id, name: 'asin巡检采集', status: l.level === 'error' || l.level === 'warn' ? 'needs_review' : 'done',
      detail: shortText(l.message, 100), at: l.at, source: l.action || 'collect', today: dateOf(l.at) === day,
      credits: 0
    });
  });
  arr(s.competitorMcpLogs).slice(0, 20).forEach(function (l) {
    rows.push({
      id: 'auto_' + l.id, name: '竞品数据采集', status: l.ok ? 'done' : 'needs_review',
      detail: (l.tool || '') + ' · ' + (l.asin || '') + (l.ok ? '' : ' · ' + shortText((l.errors || []).join('；'), 60)),
      at: l.at || l.collectedAt, source: 'xydc-mcp', today: dateOf(l.at || l.collectedAt) === day,
      credits: l.credits || 0
    });
  });
  arr(s.listingDiagnosisTasks).slice(0, 5).forEach(function (t) {
    rows.push({
      id: 'auto_' + t.id, name: 'AI Listing 诊断', status: 'done',
      detail: t.asin + ' · ' + t.site + ' · ' + arr(t.findings || []).length + ' 项发现 · 消耗 ' + (t.costs || 0) + ' credits',
      at: t.updatedAt || t.createdAt, source: '西柚 MCP + 规则引擎', today: dateOf(t.updatedAt || t.createdAt) === day,
      credits: t.costs || 0
    });
  });
  if (kr && kr.data.rounds) {
    Object.keys(kr.data.rounds).forEach(function (r) {
      const x = kr.data.rounds[r] || {};
      rows.push({
        id: 'auto_kr_' + r, name: '新品关键词调研 · 第' + r + '轮', status: x.status === 'done' ? 'done' : 'running',
        detail: x.status === 'done' ? ('解析 ' + (x.parsed || 0) + ' 行 · 消耗 ' + (x.spent || 0) + ' credits') : ('预算上限 ' + (x.cap || 0) + ' credits'),
        at: kr.updatedAt, source: '西柚 MCP', today: dateOf(kr.updatedAt) === day, credits: x.spent || 0
      });
    });
  }
  // 需要人工补充数据：来自诊断数据源状态，均为真实记录
  const missing = arr(s.listingDiagnosisTasks).slice(0, 1).reduce(function (acc, t) {
    arr(t.sources).forEach(function (x) { if (x.status === '缺失' || /需导入|需人工/.test(x.detail || '')) acc.push(x.name); });
    return acc;
  }, []);
  if (missing.length) rows.unshift({
    id: 'auto_manual_fields', name: '等待人工补充数据', status: 'manual',
    detail: '缺失字段：' + missing.slice(0, 8).join('、') + (missing.length > 8 ? ' 等' : ''),
    at: null, source: '诊断数据源状态', today: false, credits: 0
  });
  rows.sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')); });
  return {
    list: rows.slice(0, 16),
    summary: {
      doneToday: rows.filter(function (r) { return r.today && r.status === 'done'; }).length,
      running: rows.filter(function (r) { return r.status === 'running'; }).length,
      manual: rows.filter(function (r) { return r.status === 'manual'; }).length,
      needsReview: rows.filter(function (r) { return r.status === 'needs_review'; }).length
    },
    note: '仅展示工作台真实执行日志；未执行的工作不会标记为自动完成。'
  };
}

/* ---------------- 经营趋势：只使用真实时间序列 ---------------- */
function buildTrends(s, kr) {
  const series = [];
  const task = arr(s.listingDiagnosisTasks)[0];
  const ev = (task && task.mcpEvidence) || {};
  const pushSeries = function (key, label, unit, rows, valueKey, source, note) {
    const points = rows.map(function (r) { return { date: dateOf(r.date), value: num(r[valueKey]) }; })
      .filter(function (p) { return p.date && p.value !== null; });
    if (points.length) series.push({ key, label, unit, points, source, note, basis: 'dates' });
  };
  pushSeries('price', '售价', 'JPY', arr(ev.infoTrends && ev.infoTrends.rows), 'price', '西柚 MCP get_asin_info_trends',
    '真实价格历史；非促销到手价。');
  pushSeries('ratings', '评分数', '个', arr(ev.infoTrends && ev.infoTrends.rows), 'ratings', '西柚 MCP get_asin_info_trends', '公开页面评分数。');
  pushSeries('organic', '自然流量', '次', arr(ev.trafficTrends && ev.trafficTrends.rows), 'organic', '西柚 MCP get_asin_traffic_trends', '非 Amazon Sessions。');
  pushSeries('advertising', '广告流量', '次', arr(ev.trafficTrends && ev.trafficTrends.rows), 'advertising', '西柚 MCP get_asin_traffic_trends', '流量口径，不含广告花费。');
  const orderRows = arr(ev.orderTrends && ev.orderTrends.rows).map(function (r) { return { date: r.month, orders: r.orders }; });
  if (orderRows.length) series.push({ key: 'monthlyOrders', label: '月度订单（估算）', unit: '单',
    points: orderRows.map(function (r) { return { date: r.date, value: num(r.orders) }; }).filter(function (p) { return p.value !== null; }),
    source: '西柚 MCP get_asin_order_trends', note: '第三方估算，非后台真实订单。', basis: 'months' });
  // 竞品 BSR 历史（同一 ASIN）
  const bsrRows = arr(s.competitorHistory).filter(function (h) { return h.type === 'bsr'; })
    .sort(function (a, b) { return dateOf(a.date).localeCompare(dateOf(b.date)); });
  if (bsrRows.length) series.push({ key: 'bsr', label: 'BSR 排名（越小越好）', unit: '名',
    points: bsrRows.map(function (h) { return { date: dateOf(h.date), value: num((h.data || {}).rank) }; }).filter(function (p) { return p.value !== null; }),
    source: '西柚 MCP get_asin_bsr', note: '历史采集快照。', basis: 'dates' });

  return {
    series: series,
    unsourced: [
      { key: 'sales', label: '销售额', note: '需导入销售报表' },
      { key: 'adSpend', label: '广告花费', note: '需导入广告报表' },
      { key: 'cvr', label: 'CVR', note: '缺少后台 Sessions 与订单' },
      { key: 'profit', label: '利润', note: '缺少成本 / 佣金 / FBA 真实数据' }
    ],
    ranges: [7, 14, 30],
    note: '趋势只展示真实返回的时间序列；N/A 字段不做线性插值或估算。'
  };
}

/* ---------------- 新品项目进度 ---------------- */
function buildProjects(s, kr) {
  const projects = [];
  const stageDefs = [
    ['research', '市场调研'], ['keywords', '关键词库'], ['listing', 'Listing'],
    ['assets', '素材'], ['launch', '上架'], ['ads', '广告搭建']
  ];
  const make = function (id, name, evidence, extra) {
    const stages = stageDefs.map(function (d) {
      const e = evidence[d[0]] || {};
      return { key: d[0], label: d[1], status: e.status || 'pending', detail: e.detail || '无真实证据', at: e.at || null, source: e.source || null };
    });
    const done = stages.filter(function (x) { return x.status === 'done'; }).length;
    const current = stages.find(function (x) { return x.status !== 'done'; }) || null;
    const e = extra || {};
    return { id, name, asin: e.asin || null, site: e.site || null, kind: e.kind || 'project',
      stages, done: done, total: stages.length, percent: Math.round(done / stages.length * 100),
      currentStage: current ? current.label : '已全部完成', currentAt: current ? current.at : null };
  };
  // 关键词调研项目
  if (kr && kr.data.input && (kr.data.pool || []).length) {
    const inp = kr.data.input;
    projects.push(make('kr_' + (inp.asin || 'project'), (inp.product || '新品关键词调研') + ' · ' + (inp.site || '').toUpperCase(), {
      research: { status: 'done', detail: '已录入目标站点 / ASIN / 产品定义', at: inp.createdAt, source: '调研任务输入（真实录入）' },
      keywords: { status: 'done', detail: '词库 ' + kr.data.pool.length + ' 词，累计消耗 ' + (kr.data.spentTotal || 0) + ' credits', at: kr.updatedAt, source: '西柚 MCP get_asin_keywords / get_keyword_info' },
      listing: { status: 'pending', detail: '无已归档 Listing 版本' },
      assets: { status: 'pending', detail: '无素材归档记录' }
    }, { asin: inp.asin || null, site: inp.site || null, kind: 'keyword' }));
  }
  // 选品任务（真实任务记录）
  arr(s.selectionTasks).forEach(function (t) {
    const hasProducts = arr(s.selectionProducts).some(function (p) { return p.taskId === t.id; });
    projects.push(make(t.id, t.name || ('选品任务 ' + t.id), {
      research: { status: t.input && (t.input.direction || t.input.benchmarkAsin) ? 'done' : 'pending',
        detail: t.input && (t.input.direction || t.input.benchmarkAsin) ? ('方向 ' + (t.input.direction || '—') + '；对标 ' + (t.input.benchmarkAsin || '—')) : '未录入调研输入', at: t.createdAt, source: '选品任务录入' },
      keywords: { status: 'pending', detail: '该任务未关联关键词产出' },
      listing: { status: hasProducts ? 'done' : 'pending', detail: hasProducts ? ('已落库候选商品 ' + arr(s.selectionProducts).filter(function (p) { return p.taskId === t.id; }).length + ' 个') : '无候选商品落库', source: '西柚 MCP（如有）' }
    }, { site: t.marketplace || null, kind: 'selection' }));
  });
  // 诊断任务对应的 Listing 优化项目
  arr(s.listingDiagnosisTasks).forEach(function (t) {
    const snap = arr(s.listingSnapshots).find(function (x) { return x.taskId === t.id; });
    const approved = arr(s.listingOptimizationSuggestions).filter(function (x) {
      return x.taskId === t.id && /已接受|已编辑/.test(((x.data || {}).status || ''));
    }).length;
    projects.push(make('diag_' + t.id, t.asin + ' · Listing 诊断优化', {
      research: { status: 'done', detail: '已采集真实 Listing / 流量 / 订单 / 关键词', at: t.createdAt, source: '西柚 MCP' },
      listing: { status: snap && (snap.data || {}).title ? 'done' : 'pending', detail: snap && (snap.data || {}).title ? '已获取真实 Listing 快照' : '无快照', source: '西柚 MCP get_asin_info' },
      assets: { status: approved ? 'done' : 'pending', detail: approved ? ('已审核文案 ' + approved + ' 项') : '尚无审核通过的文案版本', source: '人工审核记录' }
    }, { asin: t.asin, site: t.site, kind: 'diagnosis' }));
  });
  return { list: projects, note: '阶段完成以工作台真实证据判定；无数据不算完成，不展示虚假进度。' };
}

/* ---------------- 常用运营工具 ---------------- */
const DEFAULT_TOOLS = [
  { id: 't_launch', label: '新品工作流', view: 'launch', icon: '◇', desc: '12 阶段上市协同' },
  { id: 't_inspection', label: 'asin巡检', view: 'monitor', icon: '◎', desc: '价格 / 促销 / BSR 异常' },
  { id: 't_diagnosis', label: 'AI Listing 诊断', view: 'diagnosis', icon: '✦', desc: '九章诊断与文案优化' },
  { id: 't_competitor', label: '竞品对标', view: 'competitor', icon: '⇄', desc: '价格 / BSR / 促销变化' },
  { id: 't_keyword', label: '新品关键词调研', view: 'keyword-research', icon: '⌕', desc: '真实词库与字段覆盖' },
  { id: 't_selection', label: '选品工作台', view: 'selection', icon: '◆', desc: '选品 / 利润 / 开品资料' },
  { id: 't_reports', label: '运营报表', view: 'reports', icon: '▤', desc: '报表与导出' },
  { id: 't_data', label: '数据中心', view: 'data', icon: '▦', desc: '数据源与同步状态' }
];
/* 可添加快捷入口的完整清单：全部指向真实页面 */
const TOOL_CATALOG = [
  { id: 't_calendar', label: '活动日历', view: 'calendar', icon: '▦', desc: '促销排期与截止提醒' },
  { id: 't_inspection', label: 'asin巡检', view: 'monitor', icon: '◎', desc: '价格 / 促销 / BSR 异常' },
  { id: 't_listing', label: 'Listing 生成专家', view: 'listing', icon: '✦', desc: '诊断 / 优化 / 版本' },
  { id: 't_diagnosis', label: 'AI Listing 九章', view: 'diagnosis', icon: '✧', desc: '九章诊断工作台' },
  { id: 't_competitor', label: '竞品对标', view: 'competitor', icon: '⇄', desc: '价格 / BSR / 促销变化' },
  { id: 't_keyword_ops', label: '关键词监控助手', view: 'keyword-ops', icon: '⌕', desc: '排名 / 流量 / 词库' },
  { id: 't_inventory', label: '供应链助手', view: 'inventory', icon: '▧', desc: '库存与补货测算' },
  { id: 't_launch', label: '新品工作流', view: 'launch', icon: '◇', desc: '12 阶段上市协同' },
  { id: 't_selection', label: '选品工作台', view: 'selection', icon: '◆', desc: '选品 / 利润 / 开品资料' },
  { id: 't_research', label: '选品与市场调研', view: 'research', icon: '◌', desc: '项目与阶段进度' },
  { id: 't_analytics', label: '广告优化助手', view: 'analytics', icon: '▥', desc: '经营分析与复盘' },
  { id: 't_apps', label: 'AI 应用中心', view: 'ai-apps', icon: '▩', desc: 'Skill / 工作流 / Agent' },
  { id: 't_data', label: '数据中心', view: 'data', icon: '▦', desc: '数据资产与连接' },
  { id: 't_model', label: '模型连接器配置', view: 'modelconfig', icon: '⚙', desc: '模型与 API Key' },
  { id: 't_ailogs', label: 'AI 工作日志', view: 'ai-logs', icon: '✓', desc: '谁在用 AI、用得怎么样' },
  { id: 't_agentcenter', label: 'Agent 管理', view: 'agent-center', icon: '◈', desc: 'Agent 与消息汇报' }
];
function buildTools(s) {
  const saved = arr(s.homeTools);
  if (!saved.length) return { list: DEFAULT_TOOLS, note: '可在工具卡片中收藏、排序或移除；配置保存在本地。' };
  const byId = {};
  DEFAULT_TOOLS.forEach(function (t) { byId[t.id] = t; });
  const list = saved.map(function (x) { return Object.assign({}, byId[x.id] || x, {
    fav: !!x.fav, label: x.label || (byId[x.id] || {}).label || x.id
  }); }).filter(function (x) { return x.id; });
  return { list, note: '已加载自定义快捷入口。' };
}

/* ---------------- 数据同步状态 ---------------- */
function buildSync(s, kr) {
  const sec = store.getSecrets();
  const mcpLogs = arr(s.competitorMcpLogs).concat(arr(s.collectLogs)).filter(function (x) { return x.at || x.collectedAt; })
    .sort(function (a, b) { return String(b.at || b.collectedAt).localeCompare(String(a.at || a.collectedAt)); });
  const lastMcp = mcpLogs[0] ? (mcpLogs[0].at || mcpLogs[0].collectedAt) : null;
  const diag = arr(s.listingDiagnosisTasks)[0];
  const row = function (id, name, status, lastAt, detail, source) {
    return { id, name, status, lastAt, detail, source };
  };
  return {
    list: [
      row('mcp', '西柚 MCP', mcp.tokenConfigured() ? 'connected' : 'disconnected', lastMcp,
        mcp.tokenConfigured() ? 'Token 已配置；更新时间取最近一次真实调用日志。额度请到模型配置查询（免费）。' : '未配置 Token，无法调用任何 MCP 工具。', 'xiyou-mcp'),
      row('inspection', 'asin巡检快照', s.lastCollectAt ? 'ok' : 'idle', s.lastCollectAt || null,
        arr(s.snapshots).length + ' 份真实快照；最近采集 ' + (s.lastCollectAt ? AppDate(s.lastCollectAt) : '无记录'), 'xydc-mcp'),
      row('diagnosis', '诊断数据', diag ? 'ok' : 'idle', diag ? (diag.updatedAt || diag.createdAt) : null,
        diag ? (diag.asin + ' · ' + diag.site + ' · 来源 ' + arr(diag.sources).length + ' 项') : '尚无诊断任务', 'xydc-mcp'),
      row('competitor', '竞品数据', arr(s.competitorProducts).length ? 'ok' : 'idle',
        arr(s.competitorSnapshots)[0] ? arr(s.competitorSnapshots)[0].collectedAt : null,
        '已落库竞品 ' + arr(s.competitorProducts).length + ' 个；历史 ' + arr(s.competitorHistory).length + ' 条', 'xydc-mcp'),
      row('keywords', '关键词调研产出', kr ? 'ok' : 'idle', kr ? kr.updatedAt : null,
        kr ? ('词库 ' + arr(kr.data.pool).length + ' 词，累计 ' + (kr.data.spentTotal || 0) + ' credits') : '尚无产出', 'xydc-mcp'),
      row('sales', '销售报表', NO_SOURCE, null, '未导入；销售额 / CVR / TACOS 因此标注未接入。', 'Business Reports'),
      row('ads', '广告报表', NO_SOURCE, null, '未导入；广告花费 / ACOS / CTR 因此标注未接入。', 'SP/SB/SD Report'),
      row('inventory', '库存报表', NO_SOURCE, null, '未导入；补货与可售天数无法计算。', 'FBA Inventory')
    ],
    note: '状态基于本地真实记录与文件时间；不使用缓存时间冒充更新时间。'
  };
}

/* ---------------- 对外聚合 ---------------- */
function overview() {
  const s = store.load();
  const kr = krState();
  const catalog = metricCatalog(s, kr);
  const saved = arr(s.homeMetricIds);
  const selected = saved.length ? saved : ['sales', 'orders', 'sessions', 'cvr', 'adSpend', 'acos', 'tacos', 'profit'];
  const byId = {};
  catalog.all.forEach(function (m) { byId[m.id] = m; });
  const metrics = selected.map(function (id) { return byId[id]; }).filter(Boolean);

  const todos = buildTodos(s, kr);
  const brief = buildBrief(s, kr, todos);
  const automation = buildAutomation(s, kr);
  const trends = buildTrends(s);
  const projects = buildProjects(s, kr);
  const tools = buildTools(s);
  const sync = buildSync(s, kr);

  return {
    ok: true, generatedAt: new Date().toISOString(), date: today(),
    metrics, metricCatalog: catalog.all,
    brief, todos, automation, trends, projects, tools: { list: tools.list, catalog: TOOL_CATALOG, note: tools.note }, sync,
    inspectionRun: {
      listing: { label: 'asin巡检', result: arr(s.mismatches).filter(function (m) { return DONE_TODO_STATUS.indexOf(m.status) < 0; }).length, unit: '项异常', view: 'inspection' },
      competitor: { label: '竞品对标', result: arr(s.competitorHistory).filter(function (h) { return lastDays(h.collectedAt, 7); }).length, unit: '条变化', view: 'competitor' },
      diagnosis: { label: 'AI Listing 诊断', result: arr(s.listingDiagnosisFindings).filter(function (f) { return ['P1', 'P2'].indexOf((f.data || {}).severity) >= 0; }).length, unit: '项发现', view: 'diagnosis' },
      keyword: { label: '关键词分析', result: kr ? arr(kr.data.pool).length : 0, unit: '词在库', view: 'keyword-research' },
      ads: { label: '广告分析', result: null, unit: '无数据源', view: 'ads' },
      inventory: { label: '库存管理', result: null, unit: '无数据源', view: 'data' },
      profit: { label: '利润分析', result: null, unit: '无数据源', view: 'selection-profit' }
    },
    sourceNote: '全部来自工作台真实落库数据（西柚 MCP 调用结果、用户录入、采集日志与调研产出）；无来源字段一律标注「未接入 / 无数据源」，不生成估算值。'
  };
}

/* ---------------- 首页配置与待办写入 ---------------- */
function saveMetricIds(ids) {
  const s = store.load();
  s.homeMetricIds = arr(ids).map(String).filter(Boolean).slice(0, 24);
  store.save(s);
  return { ok: true, homeMetricIds: s.homeMetricIds };
}
function saveTools(list) {
  const s = store.load();
  s.homeTools = arr(list).map(function (t) {
    return { id: String(t.id || ''), label: String(t.label || ''), view: String(t.view || ''), fav: !!t.fav };
  }).filter(function (t) { return t.id; }).slice(0, 40);
  store.save(s);
  return { ok: true, homeTools: s.homeTools };
}
function updateTodo(p) {
  const s = store.load();
  if (!p.key) return { ok: false, error: '缺少待办标识' };
  s.homeTodos = arr(s.homeTodos).filter(function (x) { return x.key !== p.key; });
  const row = {
    key: String(p.key), status: String(p.status || '待处理'), owner: String(p.owner || ''),
    dueAt: String(p.dueAt || ''), note: String(p.note || ''), updatedAt: new Date().toISOString()
  };
  if (['待处理', '处理中', '已完成', '已忽略'].indexOf(row.status) < 0) return { ok: false, error: '状态无效' };
  s.homeTodos.push(row);
  store.save(s);
  return { ok: true, todo: row };
}

module.exports = { overview, saveMetricIds, saveTools, updateTodo, metricCatalog, buildTodos, buildBrief, buildAutomation, buildTrends, buildProjects, buildSync };
