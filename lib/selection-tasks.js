/* AI 选品任务状态管理：任务、步骤、断点恢复、审计日志。
 * 单任务对象持久化在 selectionTasks 集合；明细保存在各自集合，以 taskId 关联。
 */
'use strict';
const U = require('./util');
const rules = require('./selection-rules');

const STEPS = [
  { code: '00', name: '选品规则', key: 'rules' },
  { code: '01', name: '选择类目', key: 'categories' },
  { code: '02', name: '筛选产品', key: 'products' },
  { code: '03', name: '梳理产品定位', key: 'positions' },
  { code: '04', name: '拓展对标产品', key: 'competitors' },
  { code: '05', name: '利润测算与筛选', key: 'profit' },
  { code: '06', name: '差评改良分析', key: 'improvement' },
  { code: '07', name: '合规初筛', key: 'compliance' },
  { code: '08', name: '生成开品资料', key: 'prd' }
];
const STATUS = { NOT_STARTED: '未开始', RUNNING: '进行中', DONE: '已完成', INSUFFICIENT: '数据不足',
  REVIEW: '待人工确认', FAILED: '执行失败', STALE: '待重新计算' };

// 下游依赖：修改上游后，受影响的下游步骤进入 STALE
const DOWNSTREAM = {
  rules: ['categories', 'products', 'positions', 'competitors', 'profit', 'improvement', 'compliance', 'prd'],
  categories: ['products', 'positions', 'competitors', 'profit', 'improvement', 'compliance', 'prd'],
  products: ['positions', 'competitors', 'profit', 'improvement', 'compliance', 'prd'],
  positions: ['competitors', 'profit', 'improvement', 'compliance', 'prd'],
  competitors: ['improvement', 'compliance', 'prd'],
  profit: ['improvement', 'compliance', 'prd'],
  improvement: ['compliance', 'prd'],
  compliance: ['prd'],
  prd: []
};

function newTask(p) {
  p = p || {};
  const stepStatus = {};
  STEPS.forEach(function (s, i) { stepStatus[s.key] = i === 0 && p.rules ? STATUS.DONE : STATUS.NOT_STARTED; });
  return {
    id: U.id('sel'),
    name: p.name || ('选品任务 ' + U.now().slice(0, 10)),
    createdAt: U.now(), updatedAt: U.now(),
    marketplace: String(p.marketplace || 'US').toUpperCase(),
    researchType: p.researchType || 'direction',
    input: { direction: p.direction || '', browseNode: p.browseNode || '', benchmarkAsin: String(p.benchmarkAsin || '').toUpperCase() },
    rules: p.rules || rules.defaultRuleSet(),
    templates: [],
    dataSources: [],
    currentStep: p.currentStep || 'rules',
    stepStatus: stepStatus,
    stepHistory: [],
    selectedCategories: [], selectedProducts: [], positions: [], competitors: [],
    profitScenarios: [], reviewFindings: [], complianceChecks: [], prdVersions: [],
    supplierCandidates: [], auditLogs: [],
    job: null, mode: p.mode || 'real',
    status: 'active'
  };
}

function log(task, action, detail, refId) {
  task.auditLogs = task.auditLogs || [];
  task.auditLogs.unshift({ id: U.id('audit'), action: action, detail: detail || '', refId: refId || null, at: U.now(), operator: '运营团队' });
  if (task.auditLogs.length > 500) task.auditLogs = task.auditLogs.slice(0, 500);
}

/* 步骤状态更新。reason 必填于「返回修改上一步」场景。 */
function setStep(task, key, status, payload) {
  payload = payload || {};
  if (!task.stepStatus.hasOwnProperty(key)) return { ok: false, error: '未知步骤：' + key };
  const from = task.stepStatus[key];
  task.stepStatus[key] = status;
  task.stepHistory = task.stepHistory || [];
  task.stepHistory.push({ step: key, from: from, to: status, reason: payload.reason || '', at: U.now() });
  if (payload.reason && key) {
    // 返回修改上一步：下游失效
    (DOWNSTREAM[key] || []).forEach(function (d) {
      if (task.stepStatus[d] === STATUS.DONE || task.stepStatus[d] === STATUS.REVIEW) {
        task.stepStatus[d] = STATUS.STALE;
        task.stepHistory.push({ step: d, from: STATUS.DONE, to: STATUS.STALE, reason: '上游「' + key + '」修改：' + payload.reason, at: U.now() });
      }
    });
    log(task, 'step.modify', key + '：' + payload.reason);
  }
  if (status === STATUS.DONE || status === STATUS.REVIEW) {
    const idx = STEPS.findIndex(function (s) { return s.key === key; });
    if (idx >= 0 && idx < STEPS.length - 1 && task.stepStatus[STEPS[idx + 1].key] === STATUS.NOT_STARTED) {
      task.currentStep = STEPS[idx + 1].key;
    }
  }
  if (payload.note) log(task, 'step.' + key, payload.note);
  task.updatedAt = U.now();
  return { ok: true, task: task };
}

function staleDownstream(task, key, reason) {
  (DOWNSTREAM[key] || []).forEach(function (d) {
    if (task.stepStatus[d] === STATUS.DONE || task.stepStatus[d] === STATUS.REVIEW) task.stepStatus[d] = STATUS.STALE;
  });
  log(task, 'downstream.invalidate', key + ' → ' + (DOWNSTREAM[key] || []).join(',') + '；原因：' + reason);
  task.updatedAt = U.now();
  return task;
}

function resumePoint(task) {
  /* 容错：旧任务可能没有 stepStatus（历史数据），也可能整个 task 为 null。
     以前这里会抛 "Cannot read properties of undefined (reading 'rules')"，
     导致 selection.task.get 整体失败、前端永久停在"正在加载"。 */
  const t = task || {};
  const st = (t.stepStatus && typeof t.stepStatus === 'object') ? t.stepStatus : {};
  for (let i = 0; i < STEPS.length; i++) {
    const s = st[STEPS[i].key];
    if (s === STATUS.RUNNING || s === STATUS.FAILED || s === STATUS.STALE || s === STATUS.INSUFFICIENT || s === STATUS.NOT_STARTED) {
      return { step: STEPS[i].key, code: STEPS[i].code, name: STEPS[i].name, status: s, index: i };
    }
  }
  /* 没有任何进行中的步骤时，按「下一步该做什么」返回，而不是硬报 prd 已完成。
     若任务连第一步都没开始，就回到第一步。 */
  const anyStarted = STEPS.some(function (x) { return st[x.key] === STATUS.DONE; });
  if (!anyStarted) {
    return { step: STEPS[0].key, code: STEPS[0].code, name: STEPS[0].name,
      status: STATUS.NOT_STARTED, index: 0 };
  }
  return { step: STEPS[STEPS.length - 1].key, code: STEPS[STEPS.length - 1].code,
    name: STEPS[STEPS.length - 1].name, status: STATUS.DONE, index: STEPS.length - 1 };
}

function snapshot(task) {
  const t = U.clone(task);
  return { id: U.id('snap'), at: U.now(), reason: '', data: t };
}

/* ---------- 后台任务队列（支持进度、重试、中止、缓存、限流） ---------- */
function newJob(taskId, steps) {
  return {
    id: U.id('job'), taskId: taskId, status: 'queued', createdAt: U.now(), updatedAt: U.now(),
    steps: steps || STEPS.map(function (s) { return s.key; }),
    progress: 0, current: null, results: {}, errors: [], retries: {}, aborted: false,
    cache: {}, rateLimitedUntil: null
  };
}
function jobAdvance(job, stepKey, result) {
  job.current = stepKey;
  job.results[stepKey] = result;
  const idx = job.steps.indexOf(stepKey);
  job.progress = idx >= 0 ? Math.round(((idx + 1) / job.steps.length) * 100) : job.progress;
  job.updatedAt = U.now();
  return job;
}
function jobFail(job, stepKey, error, rateLimit) {
  job.errors.push({ step: stepKey, error: String(error), at: U.now() });
  job.retries[stepKey] = (job.retries[stepKey] || 0) + 1;
  if (rateLimit) job.rateLimitedUntil = Date.now() + 60000;
  job.updatedAt = U.now();
  return job;
}
function jobCache(job, key, value) { job.cache[key] = { value: value, at: U.now() }; return value; }
function jobGetCache(job, key, maxAgeMs) {
  const c = job.cache[key];
  if (!c) return null;
  if (maxAgeMs && Date.now() - new Date(c.at).getTime() > maxAgeMs) return null;
  return c.value;
}

/* 任务整体状态汇总：给前端展示进度用，容错旧数据 */
function status(task) {
  const t = task || {};
  const st = (t.stepStatus && typeof t.stepStatus === 'object') ? t.stepStatus : {};
  const total = STEPS.length;
  const done = STEPS.filter(function (x) { return st[x.key] === STATUS.DONE; }).length;
  const failed = STEPS.filter(function (x) { return st[x.key] === STATUS.FAILED; }).length;
  const stale = STEPS.filter(function (x) { return st[x.key] === STATUS.STALE; }).length;
  const running = STEPS.filter(function (x) { return st[x.key] === STATUS.RUNNING; }).length;
  const insufficient = STEPS.filter(function (x) { return st[x.key] === STATUS.INSUFFICIENT; }).length;
  const review = STEPS.filter(function (x) { return st[x.key] === STATUS.REVIEW; }).length;

  let label = STATUS.NOT_STARTED;
  if (failed) label = STATUS.FAILED;
  else if (running) label = STATUS.RUNNING;
  else if (stale) label = STATUS.STALE;
  else if (insufficient) label = STATUS.INSUFFICIENT;
  else if (review) label = STATUS.REVIEW;
  else if (done === total) label = STATUS.DONE;
  else if (done > 0) label = STATUS.RUNNING;

  return {
    label: label, total: total, done: done, failed: failed, stale: stale,
    running: running, insufficient: insufficient, review: review,
    percent: total ? Math.round(done / total * 100) : 0,
    steps: STEPS.map(function (x) {
      return { key: x.key, code: x.code, name: x.name, status: st[x.key] || STATUS.NOT_STARTED };
    })
  };
}

module.exports = {
  STEPS, STATUS, DOWNSTREAM, newTask, log, setStep, staleDownstream, resumePoint, snapshot, status,
  newJob, jobAdvance, jobFail, jobCache, jobGetCache
};
