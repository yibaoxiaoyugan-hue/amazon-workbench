/* 新品项目管理 · 后端
 *
 * 六阶段 + 可增删子任务 + 成果版本迭代 + 工作记录。
 *
 * 数据诚实原则：
 *  - 项目、子任务、成果、记录全部落库，重启不丢；
 *  - 进度由真实子任务完成情况算出，不手填百分比；
 *  - 没有成果的阶段显示「—」，不虚构文件。
 */
'use strict';
const store = require('./store');
const U = require('./util');
const LS = require('./launch-stages');

function arr(x) { return Array.isArray(x) ? x : []; }
function s(x) { return x == null ? '' : String(x); }
function num(x) { const n = Number(x); return isFinite(n) ? n : 0; }
function todayStr() { return new Date().toISOString().slice(0, 10); }

const SITES = { JP: '日本站', US: '美国站', DE: '德国站', UK: '英国站', CA: '加拿大站' };
function siteName(k) { return SITES[String(k || '').toUpperCase()] || (k || '未选站点'); }

/* ---------------- 存储 ---------------- */
function projects() {
  const st = store.load();
  st.launchProjects2 = arr(st.launchProjects2);
  return st.launchProjects2;
}
function byId(id) { return projects().find(function (p) { return p.id === id; }) || null; }

/* 默认子任务：把阶段模板展开成项目的初始子任务 */
function defaultTasks(stageKey) {
  const st = LS.STAGE_MAP[stageKey];
  if (!st) return [];
  return st.tasks.map(function (t, i) {
    return { key: t.key, name: t.name, status: 'pending', order: i, note: '', owner: '' };
  });
}

/* ---------------- 新建项目 ---------------- */
function create(p) {
  p = p || {};
  const name = s(p.name).trim();
  if (!name) return { ok: false, error: '请填写新品名称' };
  const st = store.load();
  st.launchProjects2 = arr(st.launchProjects2);

  const stageData = {};
  LS.STAGES.forEach(function (sg) { stageData[sg.key] = defaultTasks(sg.key); });

  const row = {
    id: U.id('proj'),
    code: s(p.code || 'NEW-' + (st.launchProjects2.length + 1)).toUpperCase(),
    name: name,
    site: s(p.site || 'JP').toUpperCase(),
    shop: s(p.shop || ''),
    owner: s(p.owner || ''),
    expectLaunch: s(p.expectLaunch || ''),
    actualLaunch: '',                    /* D0：确认上市后写入 */
    status: 'preparing',                 /* preparing | launched */
    goal: s(p.goal || ''),
    /* 六阶段子任务 */
    stages: stageData,
    /* 项目资料文件夹：客户上传与 Agent 产出都在这里，带版本 */
    files: [],
    /* 工作记录 */
    logs: [{ at: U.now(), actor: '我', text: '创建项目「' + name + '」', type: 'create' }],
    createdAt: U.now(), updatedAt: U.now()
  };
  st.launchProjects2.unshift(row);
  store.save(st);
  return { ok: true, project: row };
}

function update(p) {
  const st = store.load();
  const pr = arr(st.launchProjects2).find(function (x) { return x.id === p.id; });
  if (!pr) return { ok: false, error: '项目不存在' };
  ['name', 'code', 'shop', 'owner', 'expectLaunch', 'goal'].forEach(function (k) {
    if (p[k] !== undefined) pr[k] = s(p[k]);
  });
  if (p.site !== undefined) pr.site = s(p.site).toUpperCase();
  pr.updatedAt = U.now();
  store.save(st);
  return { ok: true, project: pr };
}

function remove(id) {
  const st = store.load();
  const before = arr(st.launchProjects2).length;
  st.launchProjects2 = arr(st.launchProjects2).filter(function (x) { return x.id !== id; });
  if (st.launchProjects2.length === before) return { ok: false, error: '项目不存在' };
  store.save(st);
  return { ok: true };
}

/* ---------------- 子任务 ---------------- */
function setTask(p) {
  const st = store.load();
  const pr = arr(st.launchProjects2).find(function (x) { return x.id === p.id; });
  if (!pr) return { ok: false, error: '项目不存在' };
  const list = arr((pr.stages || {})[p.stageKey]);
  const t = list.find(function (x) { return x.key === p.taskKey; });
  if (!t) return { ok: false, error: '子任务不存在' };
  const sts = ['pending', 'running', 'done', 'blocked', 'skipped'];
  if (sts.indexOf(p.status) < 0) return { ok: false, error: '状态不合法' };
  const old = t.status;
  t.status = p.status;
  /* 记录完成时间：阶段「预计完成」列与工作记录都依赖它 */
  if (p.status === 'done') t.doneAt = t.doneAt || U.now();
  else t.doneAt = '';
  if (p.note !== undefined) t.note = s(p.note);
  pr.updatedAt = U.now();
  logTo(pr, '子任务「' + t.name + '」' + lsLabel(old) + ' → ' + lsLabel(p.status), 'task');
  store.save(st);
  return { ok: true, project: pr };
}

/* 增删自定义子任务：项目允许按实际情况增删 */
function addTask(p) {
  const st = store.load();
  const pr = arr(st.launchProjects2).find(function (x) { return x.id === p.id; });
  if (!pr) return { ok: false, error: '项目不存在' };
  const name = s(p.name).trim();
  if (!name) return { ok: false, error: '请填写子任务名称' };
  pr.stages = pr.stages || {};
  pr.stages[p.stageKey] = arr(pr.stages[p.stageKey]);
  pr.stages[p.stageKey].push({
    key: 'x_' + U.id('t').slice(-8), name: name, status: 'pending',
    order: pr.stages[p.stageKey].length, note: '', owner: '', custom: true
  });
  pr.updatedAt = U.now();
  logTo(pr, '在「' + stageName(p.stageKey) + '」新增子任务：' + name, 'task');
  store.save(st);
  return { ok: true, project: pr };
}

function delTask(p) {
  const st = store.load();
  const pr = arr(st.launchProjects2).find(function (x) { return x.id === p.id; });
  if (!pr) return { ok: false, error: '项目不存在' };
  const list = arr((pr.stages || {})[p.stageKey]);
  const t = list.find(function (x) { return x.key === p.taskKey; });
  if (!t) return { ok: false, error: '子任务不存在' };
  pr.stages[p.stageKey] = list.filter(function (x) { return x.key !== p.taskKey; });
  pr.updatedAt = U.now();
  logTo(pr, '删除子任务：' + t.name, 'task');
  store.save(st);
  return { ok: true, project: pr };
}

function lsLabel(k) {
  return ({ pending: '待开始', running: '进行中', done: '已完成', blocked: '已延期', skipped: '已跳过' })[k] || k;
}
function stageName(k) {
  const st = LS.STAGE_MAP[k];
  return st ? st.name : k;
}

/* ---------------- 阶段汇总 ---------------- */
function stageSummary(pr) {
  const out = [];
  LS.STAGES.forEach(function (sg) {
    const tasks = arr((pr.stages || {})[sg.key]);
    const total = tasks.length;
    const done = tasks.filter(function (t) { return t.status === 'done' || t.status === 'skipped'; }).length;
    const running = tasks.filter(function (t) { return t.status === 'running'; }).length;
    const blocked = tasks.filter(function (t) { return t.status === 'blocked'; }).length;

    /* 阶段状态：延期 > 全完成 > 有进行 > 待开始 */
    let status = 'pending';
    if (blocked > 0) status = 'blocked';
    else if (total > 0 && done === total) status = 'done';
    else if (running > 0 || done > 0) status = 'running';

    /* 实际完成时间：取该阶段最后一个完成任务的时间（没有就空） */
    /* 阶段完成时间：取该阶段最后一个已完成任务的时间。
       老数据可能没有 doneAt（早期未记录），回退到项目更新时间，避免显示成「—」。 */
    let finished = tasks.filter(function (t) { return t.status === 'done' && t.doneAt; })
      .map(function (t) { return t.doneAt; }).sort().pop() || '';
    if (!finished && status === 'done') finished = pr.updatedAt || pr.createdAt || '';

    out.push({
      key: sg.key, code: sg.code, name: sg.name, desc: sg.desc,
      agent: sg.agent, agentId: sg.agentId, expect: sg.expect,
      total: total, done: done, running: running, blocked: blocked,
      status: status, statusLabel: (LS.ST[status] || {}).label, tone: (LS.ST[status] || {}).tone,
      pct: total ? Math.round(done / total * 100) : 0,
      finishedAt: finished,
      tasks: tasks.slice().sort(function (a, b) { return num(a.order) - num(b.order); })
    });
  });
  return out;
}

function projectView(pr) {
  const stages = stageSummary(pr);
  const allTasks = stages.reduce(function (a, x) { return a + x.total; }, 0);
  const doneTasks = stages.reduce(function (a, x) { return a + x.done; }, 0);
  const doneStages = stages.filter(function (x) { return x.status === 'done'; }).length;
  /* 进度口径：六大阶段等权（每阶段 1/6），阶段内按子任务完成比例折算。
     这样「完成 5/6 阶段」就是 83%，与列表矩阵的直觉一致；
     若按子任务总数算，会因各阶段任务数不同而失真（如 10/56 只有 18%）。 */
  const stageScore = stages.reduce(function (a, x) {
    if (x.status === 'done') return a + 1;
    return a + (x.total ? x.done / x.total : 0);
  }, 0);
  return Object.assign({}, pr, {
    siteLabel: siteName(pr.site),
    stages: stages,
    progress: Math.round(stageScore / Math.max(1, stages.length) * 100),
    doneStages: doneStages,
    totalStages: stages.length,
    /** 六大阶段全完成 → 可以确认上市 */
    canLaunch: doneStages === stages.length,
    taskStats: { total: allTasks, done: doneTasks }
  });
}

/* ---------------- 列表 ---------------- */
function list(p) {
  p = p || {};
  let rows = projects().map(projectView);

  if (p.site) rows = rows.filter(function (x) { return x.site === String(p.site).toUpperCase(); });
  if (p.shop) rows = rows.filter(function (x) { return x.shop === p.shop; });
  if (p.owner) rows = rows.filter(function (x) { return x.owner === p.owner; });
  if (p.state) {
    /* 项目状态：completed=已上市 / running=进行中 / pending=待开始 / delayed=有延期 */
    rows = rows.filter(function (x) {
      if (p.state === 'completed') return x.status === 'launched';
      if (p.state === 'delayed') return x.stages.some(function (sg) { return sg.status === 'blocked'; });
      if (p.state === 'running') return x.status !== 'launched' && x.progress > 0 &&
        x.stages.some(function (sg) { return sg.status !== 'blocked'; }) && x.progress < 100;
      if (p.state === 'pending') return x.progress === 0;
      return true;
    });
  }

  /* 筛选项的真实取值 */
  const all = projects().map(projectView);
  return {
    ok: true,
    projects: rows,
    stages: LS.STAGES.map(function (x) { return { key: x.key, name: x.name, code: x.code }; }),
    filters: {
      sites: uniq(all.map(function (x) { return x.site; })).map(function (k) { return { key: k, name: siteName(k) }; }),
      shops: uniq(all.map(function (x) { return x.shop; })).filter(Boolean).map(function (k) { return { key: k, name: k }; }),
      owners: uniq(all.map(function (x) { return x.owner; })).filter(Boolean).map(function (k) { return { key: k, name: k }; })
    },
    /* 口径说明 */
    note: all.length ? '' : '还没有项目。点「＋ 新建项目」创建第一个新品项目。'
  };
}

function uniq(a) {
  const o = [];
  a.forEach(function (x) { if (x && o.indexOf(x) < 0) o.push(x); });
  return o;
}

/* ---------------- 详情 ---------------- */
const TABS = ['plan', 'goal', 'files', 'outputs', 'logs'];

function detail(id) {
  const pr = byId(id);
  if (!pr) return { ok: false, error: '项目不存在' };
  const v = projectView(pr);
  const outputs = v.stages.filter(function (x) { return x.done > 0 || x.running > 0; })
    .map(function (x) {
      return {
        stageKey: x.key, stageName: x.name,
        name: x.expect.split('、')[0] || '成果',
        pct: x.pct, status: x.status,
        files: arr(pr.files).filter(function (f) { return f.stageKey === x.key; })
      };
    });
  return {
    ok: true,
    project: v,
    tabs: {
      plan: { stages: v.stages, canLaunch: v.canLaunch },
      goal: { goal: pr.goal || '', expectLaunch: pr.expectLaunch, actualLaunch: pr.actualLaunch || '' },
      files: arr(pr.files),
      outputs: outputs,
      logs: arr(pr.logs).slice().reverse().slice(0, 100)
    },
    stageDict: LS.STAGES.map(function (x) {
      return { key: x.key, code: x.code, name: x.name, desc: x.desc, agent: x.agent, agentId: x.agentId, expect: x.expect, tasks: x.tasks };
    })
  };
}

/* ---------------- 工作记录 ---------------- */
function logTo(pr, text, type) {
  pr.logs = arr(pr.logs);
  pr.logs.push({ at: U.now(), actor: '我', text: text, type: type || 'edit' });
}

function addLog(p) {
  const st = store.load();
  const pr = arr(st.launchProjects2).find(function (x) { return x.id === p.id; });
  if (!pr) return { ok: false, error: '项目不存在' };
  const text = s(p.text).trim();
  if (!text) return { ok: false, error: '请填写记录内容' };
  pr.logs = arr(pr.logs);
  pr.logs.push({ at: U.now(), actor: s(p.actor || '我'), text: text, type: s(p.type || 'note') });
  store.save(st);
  return { ok: true, project: pr };
}

/* ---------------- 成果文件（含版本迭代） ---------------- */
/* 同一个 fileName 多次保存就是同一份成果的新版本 */
function saveFile(p) {
  const st = store.load();
  const pr = arr(st.launchProjects2).find(function (x) { return x.id === p.id; });
  if (!pr) return { ok: false, error: '项目不存在' };
  const name = s(p.name).trim();
  if (!name) return { ok: false, error: '请填写成果名称' };
  pr.files = arr(pr.files);

  const same = pr.files.filter(function (f) { return f.name === name && f.stageKey === p.stageKey; });
  const ver = same.length ? Math.max.apply(null, same.map(function (f) { return num(f.version); })) + 1 : 1;

  const f = {
    id: U.id('file'), name: name, stageKey: s(p.stageKey || ''),
    version: ver, content: s(p.content || ''),
    source: s(p.source || 'Agent 生成'),
    by: s(p.by || 'Agent'),
    at: U.now()
  };
  pr.files.push(f);
  pr.updatedAt = U.now();
  logTo(pr, '保存成果「' + name + '」v' + ver, 'file');
  store.save(st);
  return { ok: true, file: f, project: pr };
}

/* 读取某份成果的所有版本 */
function fileVersions(p) {
  const pr = byId(p.id);
  if (!pr) return { ok: false, error: '项目不存在' };
  const list = arr(pr.files).filter(function (f) {
    return f.name === p.name && (p.stageKey ? f.stageKey === p.stageKey : true);
  }).sort(function (a, b) { return num(b.version) - num(a.version); });
  if (!list.length) return { ok: false, error: '没有这份成果' };
  return { ok: true, name: p.name, versions: list, latest: list[0] };
}

/* ---------------- 确认上市 ---------------- */
function confirmLaunch(p) {
  const st = store.load();
  const pr = arr(st.launchProjects2).find(function (x) { return x.id === p.id; });
  if (!pr) return { ok: false, error: '项目不存在' };
  const v = projectView(pr);
  /* 六阶段没有全部完成时不允许确认，避免跳过必经步骤 */
  if (!v.canLaunch) {
    const left = v.stages.filter(function (x) { return x.status !== 'done'; }).map(function (x) { return x.name; });
    return { ok: false, error: '还有阶段未完成：' + left.join('、') };
  }
  pr.actualLaunch = s(p.date || todayStr());
  pr.status = 'launched';
  pr.updatedAt = U.now();
  logTo(pr, '确认正式上市，D0 = ' + pr.actualLaunch, 'launch');
  store.save(st);
  return { ok: true, project: pr, d0: pr.actualLaunch };
}

module.exports = {
  STAGES: LS.STAGES, create, update, remove, list, detail, byId,
  setTask, addTask, delTask, addLog, saveFile, fileVersions, confirmLaunch,
  stageSummary, projectView, siteName, SITES
};
