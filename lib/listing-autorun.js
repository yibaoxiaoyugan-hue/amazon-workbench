/* Listing 生成专家 · 一键生成本流程（STEP01 → STEP07）
 *
 * 设计原则：
 *   1) 每一步都复用各阶段已有的真实实现（解析 / 提炼 / 文案 / 策划 / 出图 / A+ / 审核），不另写一套；
 *   2) 每一步都记录真实结果：成功、跳过、失败都写清原因，不用占位冒充成功；
 *   3) 出图是「真调图片模型」；未配置图片模型时如实标记 pending，不生成假图；
 *   4) 缺必填项时先补齐能补的，补不了的列进 blockers 交给人确认，不编造参数。
 */
'use strict';
const store = require('./store');
const llm = require('./llm');
const listingGen = require('./listing-gen');

const STEPS = [
  { key: 'fact', label: '产品资料结构化', hint: '把粘贴资料整理成产品事实表' },
  { key: 'points', label: '卖点提炼', hint: '提核心卖点与差异化' },
  { key: 'copy', label: 'Listing 文案', hint: '标题 / 五点 / 描述 / Search Terms' },
  { key: 'brief', label: '图文策划', hint: '7 张主图 + A+ 结构' },
  { key: 'images', label: '图片提示词', hint: '7 张主图的英文绘图提示词' },
  { key: 'gen', label: '生成图片', hint: '调用图片模型真实出图' },
  { key: 'aplus', label: 'A+ 内容', hint: '模块文案与配图提示词' },
  { key: 'audit', label: '合规审核', hint: '按已安装 Skill 规则出报告' }
];

/* 用户在前端点「叫停」后写入这里，run_async 在每一步之间检查，停止后续步骤。
   用文件里的 run.stopRequested 而非内存变量，跨请求可见（前端轮询/status 都读同一份）。 */
function requestStop(runId) {
  const s = store.load();
  const run = arr(s.listingGenRuns).find(function (r) { return r.id === runId; });
  if (!run) return { ok: false, error: '任务不存在' };
  if (run.status !== 'running') return { ok: false, error: '任务已结束，无需停止' };
  run.stopRequested = true;
  store.save(s);
  return { ok: true };
}
function isStopped(runId) {
  const run = arr(store.load().listingGenRuns).find(function (r) { return r.id === runId; });
  return !!(run && run.stopRequested);
}

function now() { return new Date().toISOString(); }
function arr(x) { return Array.isArray(x) ? x : []; }

function getRun(projectId) {
  const s = store.load();
  const row = arr(s.listingGenRuns).filter(function (r) { return r.projectId === projectId && r.kind === 'autorun'; })
    .sort(function (a, b) { return String(b.startedAt).localeCompare(String(a.startedAt)); })[0];
  return row || null;
}

function saveRun(run) {
  const s = store.load();
  s.listingGenRuns = arr(s.listingGenRuns);
  const i = s.listingGenRuns.findIndex(function (r) { return r.id === run.id; });
  if (i >= 0) s.listingGenRuns[i] = run; else s.listingGenRuns.unshift(run);
  if (s.listingGenRuns.length > 120) s.listingGenRuns.length = 120;
  store.save(s);
}

/* ---------- 各步骤的真实执行 ---------- */
function stepFact(run, proj) {
  const f = listingGen.getFact(proj.id).fact;
  if (f && f.data && String(f.data.name || '').trim()) {
    return { status: 'ok', detail: '已有产品事实：' + f.data.name + '（沿用，不重复解析）' };
  }
  if (!String(run.input && run.input.text || '').trim()) {
    return { status: 'blocked', detail: '没有资料文本，无法结构化' };
  }
  return null; /* 交给异步执行 */
}

async function runFact(run, proj) {
  const r = await listingGen.factFromSources({
    projectId: proj.id, text: run.input.text, files: run.input.files || [], itemIds: run.input.kbIds || []
  });
  if (!r.ok) return { status: 'failed', detail: r.error || '资料解析失败' };
  /* 用用户已确认的事实补写缺项（仅补空字段，不覆盖解析结果） */
  const patch = run.input.known || {};
  const cur = listingGen.getFact(proj.id).fact;
  if (cur) {
    const merged = Object.assign({}, cur.data);
    let filled = [];
    Object.keys(patch).forEach(function (k) {
      const v = String(patch[k] === undefined || patch[k] === null ? '' : patch[k]).trim();
      if (v && !String(merged[k] || '').trim()) { merged[k] = v; filled.push(k); }
    });
    if (filled.length) listingGen.saveFact({ projectId: proj.id, data: merged });
    const gaps = listingGen.factGaps(listingGen.getFact(proj.id).fact);
    const missingRequired = [];
    gaps.forEach(function (g) { g.fields.forEach(function (x) { if (x.required && !x.filled) missingRequired.push(g.group + '·' + x.label); }); });
    return { status: 'ok',
      detail: '产品事实已生成' + (filled.length ? '（用你确认的信息补了 ' + filled.length + ' 项）' : '') +
        (missingRequired.length ? '；仍有必填项为空：' + missingRequired.join('、') : ''),
      missing: missingRequired };
  }
  return { status: 'failed', detail: '资料解析完成但没有生成事实表' };
}

async function runPoints(run, proj) {
  const p = listingGen.getPoints(proj.id).points;
  if (p && arr(p.data && p.data.items).length) {
    return { status: 'ok', detail: '已有 ' + arr(p.data.items).length + ' 条卖点（沿用）' };
  }
  const r = await listingGen.generatePoints({ projectId: proj.id });
  if (!r.ok) {
    return { status: /未配置/.test(r.error || '') ? 'blocked' : 'failed',
      detail: r.error || '卖点提炼失败' };
  }
  const got = listingGen.getPoints(proj.id).points;
  return { status: 'ok', detail: '提炼出 ' + arr(got && got.data && got.data.items).length + ' 条卖点' };
}

async function runCopy(run, proj, site) {
  if (proj.sites && arr(proj.sites).indexOf(site) < 0) {
    listingGen.updateProject({ id: proj.id, sites: arr(proj.sites).concat([site]) });
  }
  const c = listingGen.getCopies(proj.id).copies;
  const cur = c.find(function (x) { return x.site === site; });
  if (cur && cur.contents && String(cur.contents.title || '').trim() && arr(cur.contents.bullets).length >= 5) {
    return { status: 'ok', detail: site + ' 文案已存在（沿用）' };
  }
  const r = await listingGen.generateCopy({ projectId: proj.id, site: site });
  if (!r.ok) {
    return { status: /未配置/.test(r.error || '') ? 'blocked' : 'failed', detail: r.error || '文案生成失败' };
  }
  const after = listingGen.getCopies(proj.id).copies.find(function (x) { return x.site === site; });
  const chk = listingGen.checkCopy({ projectId: proj.id, site: site });
  const over = arr(chk.checks).filter(function (x) { return !x.pass; }).map(function (x) { return x.name; });
  return { status: 'ok',
    detail: site + ' 标题 ' + String((after && after.contents && after.contents.title) || '').length + ' 字符、五点 ' +
      arr(after && after.contents && after.contents.bullets).length + ' 条' +
      (over.length ? '；超限项：' + over.join('、') : '；字符限制全部通过') };
}

async function runBrief(run, proj, site, strategy) {
  if (listingGen.getBrief(proj.id).plan && arr(listingGen.getBrief(proj.id).plan.items).length) {
    return { status: 'ok', detail: '策划案已存在（沿用）' };
  }
  const r = await listingGen.planBrief({ projectId: proj.id, strategy: Object.assign({}, strategy, { site: site }) });
  if (!r.ok) return { status: /未配置/.test(r.error || '') ? 'blocked' : 'failed', detail: r.error || '策划案生成失败' };
  return { status: 'ok', detail: '主图策划 ' + arr(r.plan.items).length + ' 张、A+ 模块 ' + arr(r.plan.aplus).length + ' 个' };
}

async function runImagePlan(run, proj, site) {
  const im = listingGen.getImages(proj.id).plan;
  const withPrompt = im ? arr(im.items).filter(function (x) { return String(x.prompt || '').trim(); }).length : 0;
  if (withPrompt >= 7) return { status: 'ok', detail: '7 张图的提示词已就绪（沿用）' };
  const r = await listingGen.planImages({ projectId: proj.id, lang: site });
  if (!r.ok) return { status: /未配置/.test(r.error || '') ? 'blocked' : 'failed', detail: r.error || '图片策划失败' };
  const after = listingGen.getImages(proj.id).plan;
  const n = arr(after && after.items).filter(function (x) { return String(x.prompt || '').trim(); }).length;
  return { status: 'ok', detail: '已生成 ' + n + ' 张图的英文绘图提示词' };
}

async function runGen(run, proj) {
  const im = listingGen.getImages(proj.id).plan;
  if (!im || !arr(im.items).length) return { status: 'failed', detail: '没有图片策划，无法出图' };
  if (!llm.imageConfigured()) {
    return { status: 'pending', detail: '图片模型未配置：策划与提示词已就绪，配好图片模型后可直接出图（未生成任何假图）' };
  }
  const todo = arr(im.items).filter(function (x) { return x.status !== 'generated' || !(x.image && (x.image.b64 || x.image.url)); });
  if (!todo.length) return { status: 'ok', detail: '7 张图已全部生成（沿用）' };
  const failed = [];
  let done = 0;
  for (let i = 0; i < todo.length; i++) {
    const it = todo[i];
    const r = await listingGen.generateImage({ projectId: proj.id, key: it.key });
    if (r.ok) done++; else failed.push(it.label + '：' + (r.error || '').slice(0, 60));
  }
  if (!done && failed.length) return { status: 'failed', detail: '出图全部失败：' + failed[0] };
  return { status: failed.length ? 'warn' : 'ok',
    detail: '出图 ' + done + ' 张成功' + (failed.length ? '，' + failed.length + ' 张失败（' + failed[0] + '）' : '') };
}

async function runAplus(run, proj, site, force) {
  const existing = listingGen.getAplus(proj.id).plan;
  const STD = listingGen.APLUS_MODULE_TYPES.length;   /* 标准模块数（7） */
  /* 沿用旧文案的前提是「模块数量已经齐」。
     以前只要有模块就沿用，于是 4 个模块的老项目永远补不到 7 个 ——
     表现为「策划写 7 个，神图只有 4 个」，怎么点一键修正都不变。 */
  const enough = existing && arr(existing.modules).length >= STD;
  if (!force && enough) {
    const noImg = arr(existing.modules).filter(function (m) { return !(m.image && (m.image.b64 || m.image.url)); });
    if (!noImg.length) return { status: 'ok', detail: 'A+ ' + STD + ' 个模块与配图已存在（沿用）' };
    return await aplusImages(proj.id, 'A+ 沿用旧模块，补出图');
  }
  if (!force && existing && arr(existing.modules).length && !enough) {
    /* 模块不全：先补齐到标准 7 个（保留已有文案），再出图 */
    const fixed = listingGen.briefSyncAplus({ projectId: proj.id });
    if (fixed && fixed.ok) {
      const nowMods = arr(listingGen.getAplus(proj.id).plan && listingGen.getAplus(proj.id).plan.modules).length;
      return await aplusImages(proj.id, 'A+ 补齐到 ' + nowMods + ' 个模块，出图');
    }
  }
  const r = await listingGen.planAplus({ projectId: proj.id, lang: site });
  if (!r.ok) return { status: /未配置/.test(r.error || '') ? 'blocked' : 'failed', detail: r.error || 'A+ 策划失败' };
  const after = listingGen.getAplus(proj.id).plan;
  return await aplusImages(proj.id, 'A+ 生成 ' + arr(after && after.modules).length + ' 个模块');
}

/* A+ 出图：图片模型未配置时如实标 pending，不伪造 */
async function aplusImages(projectId, prefix) {
  if (!llm.imageConfigured()) {
    return { status: 'pending', detail: prefix + '，但图片模型未配置：配好图片模型后可一键生成 A+ 配图' };
  }
  const g = await listingGen.generateAplusAll({ projectId: projectId });
  if (!g.ok) return { status: 'warn', detail: prefix + '，但配图失败：' + (g.error || '未知原因') };
  return { status: 'ok', detail: prefix + '，配图 ' + g.done + '/' + g.total + ' 张' };
}

async function runAudit(run, proj) {
  const r = await listingGen.runAudit({ projectId: proj.id });
  if (!r.ok) return { status: 'failed', detail: r.error || '审核失败' };
  /* 同时跑已安装的合规 Skill，得到可定位的规则级报告 */
  let skill = null;
  try {
    const compliance = require('./listing-compliance');
    skill = compliance.auditProject(proj.id);
  } catch (e) { skill = { ok: false, error: e.message }; }
  const sum = skill && skill.ok ? skill.compliance.summary : null;
  return { status: 'ok',
    detail: sum ? ('规则审核：红色 ' + sum.red_count + ' · 黄色 ' + sum.yellow_count + ' · 绿色 ' + sum.green_count + '，状态 ' + sum.status)
      : '基础审核完成（Skill 报告未生成）',
    skill: sum || null };
}

/* ---------- 主流程 ---------- */
async function start(p) {
  p = p || {};
  const s0 = store.load();
  const proj = arr(s0.listingGenProjects).find(function (x) { return x.id === p.projectId; });
  if (!proj) return { ok: false, error: '项目不存在' };
  const site = String(p.site || 'US').toUpperCase();
  const strategy = Object.assign({ site: site, lang: 'en', style: '科技感', textMode: 'copy' }, p.strategy || {});
  /* 强制重新生成：清掉本项目旧的文案/策划/图片/A+，让各步骤真实重跑而非「沿用」。
     产品事实表保留（那是用户资料，不重新生成），只清 AI 产物。 */
  if (p.force) {
    const sc = store.load();
    const pid = proj.id;
    sc.listingGenCopies = arr(sc.listingGenCopies).filter(function (x) { return x.projectId !== pid; });
    sc.listingGenSellingPoints = arr(sc.listingGenSellingPoints).filter(function (x) { return x.projectId !== pid; });
    sc.listingGenImages = arr(sc.listingGenImages).filter(function (x) { return x.projectId !== pid; });
    sc.listingGenImagesAplus = arr(sc.listingGenImagesAplus).filter(function (x) { return x.projectId !== pid; });
    sc.listingGenAudits = arr(sc.listingGenAudits).filter(function (x) { return x.projectId !== pid; });
    store.save(sc);
  }
  const run = {
    id: 'lgr_' + Math.random().toString(36).slice(2, 10),
    projectId: proj.id, kind: 'autorun',
    site: site, strategy: strategy, force: !!p.force,
    input: { text: String(p.text || ''), files: arr(p.files), kbIds: arr(p.kbIds), known: p.known || {} },
    status: 'running', startedAt: now(), finishedAt: null,
    steps: STEPS.map(function (x) { return { key: x.key, label: x.label, status: 'wait', detail: '' }; }),
    blockers: [], warnings: [], artifacts: {}, log: []
  };
  saveRun(run);
  /* 异步跑，前端轮询进度 */
  run_async(run.id, proj.id, site, strategy);
  return { ok: true, runId: run.id };
}

function setStep(runId, key, status, detail, extra) {
  const s = store.load();
  const run = arr(s.listingGenRuns).find(function (r) { return r.id === runId; });
  if (!run) return;
  const st = arr(run.steps).find(function (x) { return x.key === key; });
  if (st) { st.status = status; st.detail = detail || ''; if (extra) Object.assign(st, extra); }
  run.log.push({ at: now(), key: key, status: status, detail: detail || '' });
  if (run.log.length > 200) run.log = run.log.slice(-200);
  if (Object.keys(extra || {}).length) run.artifacts = Object.assign({}, run.artifacts, extra && extra.artifacts || {});
  store.save(s);
}

/* 把「卡在哪、为什么」写进 blockers，前端会显示在面板上 */
function pushBlock(runId, step, detail) {
  const s = store.load();
  const run = arr(s.listingGenRuns).find(function (r) { return r.id === runId; });
  if (!run) return;
  run.blockers = arr(run.blockers);
  run.blockers.push({ step: step, detail: detail });
  store.save(s);
}

async function run_async(runId, projectId, site, strategy) {
  const s = store.load();
  const run = arr(s.listingGenRuns).find(function (r) { return r.id === runId; });
  const proj = arr(s.listingGenProjects).find(function (x) { return x.id === projectId; });
  if (!run || !proj) return;

  const apply = function (key, res) {
    if (res.status === 'blocked' || res.status === 'pending') run.blockers.push({ step: key, detail: res.detail });
    if (res.status === 'warn') run.warnings.push({ step: key, detail: res.detail });
    if (res.missing && res.missing.length) run.blockers.push({ step: key, detail: '必填项为空：' + res.missing.join('、') });
    setStep(runId, key, res.status, res.detail);
  };
  /* 每一步开跑前检查用户是否叫停；叫停则把当前 running 标为失败并收尾，不再进入下一步 */
  const checkStop = function (key) {
    if (!isStopped(runId)) return false;
    setStep(runId, key, 'failed', '用户已手动停止，后续步骤未执行');
    const s3 = store.load();
    const r3 = arr(s3.listingGenRuns).find(function (r) { return r.id === runId; });
    if (r3) { r3.warnings.push({ step: 'system', detail: '用户手动停止了一键生成' }); store.save(s3); }
    finish(runId, 'stopped');
    return true;
  };

  try {
    /* 1. 产品事实 */
    const pre = stepFact(run, proj);
    let factRes = pre;
    if (pre) {
      /* 已有事实：也要把这一步记成完成，否则进度条上「产品资料」永远停在未开始 */
      apply('fact', pre);
    } else {
      setStep(runId, 'fact', 'running', '正在结构化产品资料…');
      factRes = await runFact(run, proj);
      apply('fact', factRes);
    }

    const factOk = !!listingGen.getFact(projectId).fact;
    if (!factOk) {
      /* 不能只说「未生成」——必须把真实原因写清楚，否则用户不知道卡在哪 */
      const why = (factRes && factRes.detail) || '资料解析没有产出产品事实表';
      setStep(runId, 'fact', 'failed', why + '｜后续步骤无法进行：请补齐资料或在 STEP01 手动填写产品名称后重试');
      pushBlock(runId, 'fact', why);
      finish(runId, 'failed');
      return;
    }

    /* 2. 卖点 */
    if (checkStop('points')) return;
    setStep(runId, 'points', 'running', '正在提炼卖点…');
    apply('points', await runPoints(run, proj));

    /* 3. 文案 */
    if (checkStop('copy')) return;
    setStep(runId, 'copy', 'running', '正在生成 ' + site + ' 站点文案…');
    apply('copy', await runCopy(run, proj, site));

    /* 4. 图文策划 */
    if (checkStop('brief')) return;
    setStep(runId, 'brief', 'running', '正在生成 7 张主图与 A+ 策划…');
    apply('brief', await runBrief(run, proj, site, strategy));

    /* 5. 图片提示词 */
    if (checkStop('images')) return;
    setStep(runId, 'images', 'running', '正在生成图片提示词…');
    apply('images', await runImagePlan(run, proj, site));

    /* 6. 出图 */
    if (checkStop('gen')) return;
    setStep(runId, 'gen', 'running', '正在调用图片模型出图（7 张，可能较慢）…');
    apply('gen', await runGen(run, proj));

    /* 7. A+ */
    if (checkStop('aplus')) return;
    setStep(runId, 'aplus', 'running', '正在生成 A+ 模块与配图…');
    apply('aplus', await runAplus(run, proj, site, !!run.force));

    /* 8. 审核 */
    if (checkStop('audit')) return;
    setStep(runId, 'audit', 'running', '正在执行合规审核…');
    apply('audit', await runAudit(run, proj));

    /* 项目阶段推到 07，并记录产物摘要 */
    listingGen.updateProject({ id: projectId, stage: 'audit' });
    finish(runId, 'done');
  } catch (e) {
    const s2 = store.load();
    const r2 = arr(s2.listingGenRuns).find(function (r) { return r.id === runId; });
    if (r2) {
      r2.warnings.push({ step: 'system', detail: '流程中断：' + e.message });
      store.save(s2);
    }
    finish(runId, 'failed');
  }
}

function finish(runId, status) {
  const s = store.load();
  const run = arr(s.listingGenRuns).find(function (r) { return r.id === runId; });
  if (!run) return;
  /* 产物摘要：如实统计 */
  const im = listingGen.getImages(run.projectId).plan;
  const ap = listingGen.getAplus(run.projectId).plan;
  const cp = listingGen.getCopies(run.projectId).copies.find(function (x) { return x.site === run.site; });
  run.artifacts = {
    title: (cp && cp.contents && cp.contents.title) || '',
    bullets: arr(cp && cp.contents && cp.contents.bullets).length,
    searchTerms: (cp && cp.contents && cp.contents.searchTerms) || '',
    briefItems: arr(listingGen.getBrief(run.projectId).plan && listingGen.getBrief(run.projectId).plan.items).length,
    imageCount: arr(im && im.items).length,
    imageGenerated: arr(im && im.items).filter(function (x) { return x.status === 'generated'; }).length,
    imageQcFailed: arr(im && im.items).filter(function (x) { return x.qc && !x.qc.pass; }).length,
    aplusModules: arr(ap && ap.modules).length,
    site: run.site
  };
  run.status = status;
  run.finishedAt = now();
  run.missing = run.blockers.slice();
  store.save(s);
}

/* 单步最长容忍时间：超过就标成「疑似卡住」，让用户知道不是自己在傻等 */
const STEP_TIMEOUT_MS = { fact: 180000, points: 90000, copy: 120000, brief: 150000, images: 150000, gen: 420000, aplus: 150000, audit: 90000 };

function status(projectId) {
  const run = getRun(projectId);
  if (run && run.status === 'running') {
    /* 找出正在跑的那一步，算它已经跑了多久 */
    const cur = arr(run.steps).find(function (x) { return x.status === 'running'; });
    if (cur) {
      const last = arr(run.log).filter(function (x) { return x.key === cur.key; }).pop();
      const since = last && last.at ? Date.parse(last.at) : Date.parse(run.startedAt);
      const ms = Date.now() - (isFinite(since) ? since : Date.now());
      cur.elapsedMs = ms;
      cur.stalled = ms > (STEP_TIMEOUT_MS[cur.key] || 180000);
      if (cur.stalled) cur.stallNote = '这一步已经跑了 ' + Math.round(ms / 1000) + ' 秒，可能卡住了（模型响应慢或网络问题）';
    }
  }
  return { ok: true, run: run || null, steps: STEPS, imageModel: llm.status().image };
}

/* STEP07 成品汇总：标题 / 五点 / 关键词 / 7 张图 / A+ 一套，一次拿全 */
function result(projectId) {
  const proj = arr(store.load().listingGenProjects).find(function (x) { return x.id === projectId; });
  if (!proj) return { ok: false, error: '项目不存在' };
  const run = getRun(projectId);
  const site = (run && run.site) || arr(proj.sites)[0] || 'US';
  const fact = listingGen.getFact(projectId).fact;
  const copies = listingGen.getCopies(projectId).copies;
  const copy = copies.find(function (x) { return x.site === site; }) || copies[0] || null;
  const brief = listingGen.getBrief(projectId).plan;
  const imgs = listingGen.getImages(projectId).plan;
  const aplus = listingGen.getAplus(projectId).plan;
  const audit = listingGen.getAudit(projectId).audit;
  let compliance = null;
  try {
    const cAudits = arr(store.load().complianceAudits).filter(function (x) { return x.projectId === projectId; });
    cAudits.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
    const row = cAudits[0];
    if (row) compliance = { at: row.at, marketplace: row.marketplace, summary: row.summary, findings: arr(row.findings) };
  } catch (e) { compliance = null; }

  return { ok: true, project: { id: proj.id, name: proj.name, sites: arr(proj.sites), stage: proj.stage },
    site: site, run: run,
    fact: fact ? fact.data : null,
    listing: copy ? {
      site: copy.site, title: copy.contents.title || '', bullets: arr(copy.contents.bullets),
      description: copy.contents.description || '', searchTerms: copy.contents.searchTerms || '',
      specsLocalized: copy.contents.specsLocalized || [],
      keywords: String((fact && fact.data && fact.data.keywords) || '').split(/[,，;；\n]/).map(function (x) { return x.trim(); }).filter(Boolean),
      chars: { title: String(copy.contents.title || '').length, bullets: arr(copy.contents.bullets).map(function (b) { return String(b).length; }) }
    } : null,
    brief: brief ? { strategy: brief.strategy || {}, items: arr(brief.items), aplus: arr(brief.aplus) } : null,
    images: imgs ? arr(imgs.items).map(function (x) {
      return { key: x.key, no: x.no, label: x.label, prompt: x.prompt || '', caption: x.caption || '',
        status: x.status, image: x.image || null, spec: x.spec || '' };
    }) : [],
    aplus: aplus ? arr(aplus.modules).map(function (m, i) {
      return { key: m.key, order: i, title: m.title || '', body: m.body || '',
        imageBrief: m.imageBrief || '', prompt: m.prompt || '', image: m.image || null, status: m.status || 'planned' };
    }) : [],
    audit: audit ? { at: audit.at, findings: arr(audit.findings) } : null,
    compliance: compliance ? { at: compliance.at, marketplace: compliance.marketplace, summary: compliance.summary, findings: compliance.findings } : null,
    ready: {
      listing: !!(copy && copy.contents.title && arr(copy.contents.bullets).length),
      images: arr(imgs && imgs.items).filter(function (x) { return x.status === 'generated'; }).length,
      aplus: arr(aplus && aplus.modules).length
    } };
}

module.exports = { STEPS, start, status, getRun, result, requestStop };
