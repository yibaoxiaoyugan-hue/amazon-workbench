/* Listing 生成 Agent：让用户用一句话控制左侧工作台
 *
 * 设计要点：
 *   1) 模型只负责「理解意图 + 产出结构化动作」，真正写数据由本文件的 apply 执行，
 *      避免模型直接拼 SQL/JSON 导致数据损坏。
 *   2) 所有动作白名单化，且只允许改当前项目、当前站点，越界直接拒绝。
 *   3) 上下文来自项目真实数据（事实/卖点/文案/图片/A+/审核），不编造。
 *   4) 回答用中文，同时返回 actions，前端据此跳页 + 刷新。
 */
'use strict';
const llm = require('./llm');
const store = require('./store');
const U = require('./util');
const listingGen = require('./listing-gen');

function arr(x) { return Array.isArray(x) ? x : []; }
function s(x) { return x == null ? '' : String(x); }
function now() { return new Date().toISOString(); }

/* 各阶段 → 前端页面 key，用于告诉前端该跳到哪一页 */
const STAGE_VIEW = {
  fact: 'fact', points: 'points', copy: 'copy', brief: 'brief',
  images: 'images', aplus: 'aplus', audit: 'audit', preview: 'preview'
};

/* 系统提示词：强调只输出 JSON、动作白名单、不编造 */
function systemPrompt() {
  return [
    '你是「Listing 生成专家」Agent，直接操作一个亚马逊 Listing 生产工作台。',
    '用户用中文说需求，你要判断他想干什么，并给出可执行的指令。',
    '',
    '【能执行的动作】只能从下面选，不要发明新动作：',
    '  goto          跳到某个阶段页给人看。参数 stage: fact|points|copy|brief|images|aplus|audit|preview',
    '  setCopy       改写某站点文案。参数 site(站点码如US), fields(可含 title/bullets/description/searchTerms)',
    '  setPoints     改卖点。参数 items: [{text, type}]  (type: core|differentiation)',
    '  setFact       改产品事实字段。参数 fields(键值对，如 {material:"ABS"})',
    '  setImagePlan  改某张图的策划。参数 index(1~7), fields(可含 theme/focus/visual/caption/prompt)',
    '  setAplus      改 A+ 模块。参数 index(0起), fields(可含 title/body/imageBrief/prompt)',
    '  generate      触发真实生成。参数 target: points|copy|image|aplus|audit|autofix',
    '',
    '【输出格式】严格输出 JSON，不要多余文字：',
    '{"reply":"给用户看的中文说明(150字内，说明你做了什么/看到了什么)",',
    ' "actions":[{"type":"goto","stage":"copy"}],',
    ' "focus":"可选，要用户注意的要点"}',
    '',
    '【硬性规则】',
    '1. 用户只是问问题/要看东西 → 只出 goto 或 actions 为空，reply 里回答。',
    '2. 用户要改内容 → 出对应 set*，内容必须是目标站点语言（US=英语、JP=日语…），不能中文。',
    '3. 不知道当前某个值就不要乱填，宁可只 goto 让对方看。',
    '4. 不要在 reply 里重复整段文案，说明改了什么即可。',
    '5. 用户说「重新生成/再出一版」→ 出 generate 动作。'
  ].join('\n');
}

/* 组装当前项目的数据快照，给模型当上下文（截断避免超长） */
function snapshot(projectId, site) {
  const s2 = store.load();
  const proj = arr(s2.listingGenProjects).find(function (x) { return x.id === projectId; });
  if (!proj) return null;
  const fact = arr(s2.listingGenFacts).filter(function (x) { return x.projectId === projectId; })
    .sort(function (a, b) { return s(b.updatedAt).localeCompare(s(a.updatedAt)); })[0];
  const pts = arr(s2.listingGenSellingPoints).filter(function (x) { return x.projectId === projectId; })
    .sort(function (a, b) { return s(b.updatedAt).localeCompare(s(a.updatedAt)); })[0];
  const copies = arr(s2.listingGenCopies).filter(function (x) { return x.projectId === projectId; });
  const imgRow = arr(s2.listingGenImages).find(function (x) { return x.projectId === projectId; });
  const apRow = arr(s2.listingGenImagesAplus)
    .filter(function (x) { return x.projectId === projectId; })
    .sort(function (a, b) { return s(b.updatedAt).localeCompare(s(a.updatedAt)); })[0];
  const audit = arr(s2.listingGenAudits).filter(function (x) { return x.projectId === projectId; })
    .sort(function (a, b) { return s(b.at || b.updatedAt).localeCompare(s(a.at || a.updatedAt)); })[0];
  const cur = copies.find(function (c) { return c.site === (site || 'US'); }) || copies[0];

  const clip = function (v, n) { return s(v).slice(0, n); };
  const facts = {};
  if (fact && fact.data) {
    Object.keys(fact.data).slice(0, 24).forEach(function (k) {
      const v = fact.data[k];
      if (v != null && typeof v !== 'object') facts[k] = clip(v, 120);
      else if (Array.isArray(v) && v.length) facts[k] = v.slice(0, 6);
    });
  }
  return {
    project: { id: proj.id, name: proj.name, stage: proj.stage, sites: arr(proj.sites) },
    currentSite: cur ? cur.site : (site || 'US'),
    fact: facts,
    points: pts ? arr(pts.data && pts.data.items).filter(function (x) { return x.enabled !== false; })
      .slice(0, 12).map(function (x) { return { text: clip(x.text, 100), type: x.type || 'core' }; }) : [],
    copies: copies.map(function (c) {
      return { site: c.site,
        title: clip(c.contents && c.contents.title, 220),
        bullets: arr(c.contents && c.contents.bullets).map(function (b) { return clip(b, 220); }),
        description: clip(c.contents && c.contents.description, 500),
        searchTerms: clip(c.contents && c.contents.searchTerms, 260) };
    }),
    imagePlan: imgRow ? arr(imgRow.items).map(function (x, i) {
      return { no: x.no || (i + 1), label: x.label, theme: clip(x.theme, 80), caption: clip(x.caption, 100),
        hasImage: !!(x.image && (x.image.b64 || x.image.url)) };
    }) : [],
    aplus: apRow ? arr(apRow.modules).slice(0, 8).map(function (x, i) {
      return { index: i, title: clip(x.title, 80), body: clip(x.body, 260),
        hasImage: !!(x.image && (x.image.b64 || x.image.url)) };
    }) : [],
    audit: audit && audit.compliance ? {
      score: audit.compliance.score,
      red: arr(audit.compliance.findings).filter(function (f) { return f.risk_level === 'high' || f.risk_level === 'red'; }).length,
      total: arr(audit.compliance.findings).length
    } : null
  };
}

/* 执行单个动作，返回 {ok, msg, changed} */
async function applyAction(projectId, a) {
  const type = s(a && a.type);
  if (type === 'goto') return { ok: true, changed: false, stage: s(a.stage) };

  if (type === 'setCopy') {
    const site = s(a.site || 'US').toUpperCase();
    const f = a.fields || {};
    const patch = {};
    if (f.title !== undefined) patch.title = s(f.title);
    if (f.bullets !== undefined) patch.bullets = arr(f.bullets).map(s).slice(0, 5);
    if (f.description !== undefined) patch.description = s(f.description);
    if (f.searchTerms !== undefined) patch.searchTerms = s(f.searchTerms);
    if (!Object.keys(patch).length) return { ok: false, msg: '没有可写入的文案字段' };
    const r = listingGen.saveCopy({ projectId: projectId, site: site, contents: patch });
    return r.ok ? { ok: true, changed: true, stage: 'copy', msg: '已更新 ' + site + ' 站文案（' + Object.keys(patch).join('/') + '）' }
      : { ok: false, msg: r.error };
  }

  if (type === 'setPoints') {
    const items = arr(a.items).slice(0, 8).map(function (x, i) {
      return { id: 'pt' + i, text: s(x.text), type: (x.type === 'differentiation' ? 'differentiation' : 'core'), enabled: true };
    }).filter(function (x) { return x.text; });
    if (!items.length) return { ok: false, msg: '没有可写入的卖点' };
    const r = listingGen.savePoints({ projectId: projectId, data: { items: items } });
    return r.ok ? { ok: true, changed: true, stage: 'points', msg: '已更新 ' + items.length + ' 条卖点' }
      : { ok: false, msg: r.error };
  }

  if (type === 'setFact') {
    const fields = a.fields || {};
    const cur = listingGen.getFact(projectId).fact;
    const data = Object.assign({}, (cur && cur.data) || {}, fields);
    const r = listingGen.saveFact({ projectId: projectId, data: data });
    return r.ok ? { ok: true, changed: true, stage: 'fact', msg: '已更新产品事实：' + Object.keys(fields).join('、') }
      : { ok: false, msg: r.error };
  }

  if (type === 'setImagePlan') {
    const cur = listingGen.getImages(projectId).plan;
    const items = arr(cur && cur.items).map(function (x) { return Object.assign({}, x); });
    const idx = Math.max(0, Math.min(items.length - 1, Number(a.index || 1) - 1));
    if (!items[idx]) return { ok: false, msg: '找不到第 ' + a.index + ' 张图' };
    const f = a.fields || {};
    ['theme', 'focus', 'visual', 'caption', 'prompt'].forEach(function (k) {
      if (f[k] !== undefined) items[idx][k] = s(f[k]);
    });
    const r = listingGen.saveImagePlan({ projectId: projectId, items: items });
    return r.ok ? { ok: true, changed: true, stage: 'images', msg: '已更新第 ' + (idx + 1) + ' 张图的策划' }
      : { ok: false, msg: r.error };
  }

  if (type === 'setAplus') {
    const cur = listingGen.getAplus(projectId).plan;
    const mods = arr(cur && cur.modules).map(function (x) { return Object.assign({}, x); });
    const idx = Math.max(0, Math.min(mods.length - 1, Number(a.index || 0)));
    if (!mods[idx]) return { ok: false, msg: '找不到 A+ 模块' };
    const f = a.fields || {};
    ['title', 'body', 'imageBrief', 'prompt'].forEach(function (k) {
      if (f[k] !== undefined) mods[idx][k] = s(f[k]);
    });
    const r = listingGen.saveAplus({ projectId: projectId, modules: mods });
    return r.ok ? { ok: true, changed: true, stage: 'aplus', msg: '已更新 A+ 第 ' + (idx + 1) + ' 个模块' }
      : { ok: false, msg: r.error };
  }

  if (type === 'generate') {
    const target = s(a.target);
    const site = s(a.site || 'US').toUpperCase();
    try {
      if (target === 'points') {
        const r = await listingGen.generatePoints({ projectId: projectId });
        return { ok: r.ok, changed: !!r.ok, stage: 'points', msg: r.ok ? '已重新生成卖点' : r.error };
      }
      if (target === 'copy') {
        const r = await listingGen.generateCopy({ projectId: projectId, site: site });
        return { ok: r.ok, changed: !!r.ok, stage: 'copy', msg: r.ok ? '已重新生成 ' + site + ' 站文案' : r.error };
      }
      if (target === 'image') {
        const r = await listingGen.planImages({ projectId: projectId, site: site });
        return { ok: r.ok, changed: !!r.ok, stage: 'images', msg: r.ok ? '已重新生成图片提示词' : r.error };
      }
      if (target === 'aplus') {
        const r = await listingGen.planAplus({ projectId: projectId, lang: site });
        return { ok: r.ok, changed: !!r.ok, stage: 'aplus', msg: r.ok ? '已重新生成 A+ 策划' : r.error };
      }
      if (target === 'audit') {
        const r = await listingGen.runAudit({ projectId: projectId });
        return { ok: r.ok, changed: !!r.ok, stage: 'audit', msg: r.ok ? '已重新执行合规审核' : r.error };
      }
      if (target === 'autofix') {
        const r = await listingGen.autoFixAudit({ projectId: projectId });
        return { ok: r.ok, changed: !!r.ok, stage: 'audit', msg: r.ok ? '已自动修正危险点并重新审核' : r.error };
      }
      return { ok: false, msg: '不支持的生成目标：' + target };
    } catch (e) {
      return { ok: false, msg: '生成失败：' + e.message };
    }
  }

  return { ok: false, msg: '不识别的动作：' + type };
}

/* 主入口：一句话 → 理解 → 执行 → 返回 */
async function chat(p) {
  p = p || {};
  const projectId = s(p.projectId);
  const question = s(p.question).trim();
  if (!projectId) return { ok: false, error: '缺少项目' };
  if (!question) return { ok: false, error: '请输入你的需求' };
  if (question.length > 1000) return { ok: false, error: '内容过长，请精简到 1000 字内' };

  const snap = snapshot(projectId, p.site);
  if (!snap) return { ok: false, error: '项目不存在' };

  if (!llm.textConfigured()) {
    return { ok: false, unavailable: true,
      error: '文本模型未配置，无法理解你的指令。请到「连接中心」填写文本模型 Key。' };
  }

  const history = arr(p.history).slice(-6).map(function (h) {
    return { role: (h.role === 'user' ? 'user' : 'assistant'), content: s(h.text).slice(0, 600) };
  });

  const messages = [{ role: 'system', content: systemPrompt() }]
    .concat(history)
    .concat([{ role: 'user',
      content: '【当前项目数据】\n' + JSON.stringify(snap, null, 1).slice(0, 9000) +
        '\n\n【用户指令】' + question +
        '\n\n请按格式输出 JSON。' }]);

  let res;
  try {
    res = await llm.json(messages, { maxTokens: 1600, actor: 'Listing 生成专家', source: 'Listing Agent' });
  } catch (e) {
    return { ok: false, error: '模型调用失败：' + e.message };
  }
  if (!res || res.ok === false) {
    return { ok: false, unavailable: !!(res && res.code === 'TEXT_MODEL_NOT_CONFIGURED'),
      error: (res && res.error) || '模型调用失败' };
  }

  const d = res.data || {};
  const reply = s(d.reply || d.answer || '').trim();
  const actions = arr(d.actions).slice(0, 8);

  /* 逐个执行，记录结果。goto 单独收集给前端跳页。 */
  const results = [];
  let gotoStage = '';
  for (let i = 0; i < actions.length; i++) {
    const r = await applyAction(projectId, actions[i]);
    results.push({ type: actions[i].type, ok: r.ok, msg: r.msg });
    if (r.stage && (actions[i].type === 'goto' || !gotoStage)) {
      if (actions[i].type === 'goto') gotoStage = r.stage;
      else if (!gotoStage) gotoStage = r.stage;
    }
  }

  /* 写操作后回传最新快照的摘要，便于前端刷新 */
  const after = snapshot(projectId, p.site);

  try {
    const st = store.load();
    st.lgAgentLogs = arr(st.lgAgentLogs);
    st.lgAgentLogs.unshift({ id: U.id('lgal'), at: now(), projectId: projectId,
      q: question.slice(0, 80), actions: actions.map(function (x) { return x.type; }),
      ok: results.every(function (x) { return x.ok; }), model: res.model || '',
      tokens: res.tokens || 0, error: null });
    if (st.lgAgentLogs.length > 200) st.lgAgentLogs = st.lgAgentLogs.slice(0, 200);
    store.save(st);
  } catch (e) { /* 日志失败不影响主流程 */ }

  const changed = results.some(function (x) { return x.ok && x.type !== 'goto'; });
  return {
    ok: true,
    reply: reply || (results.length ? results.map(function (x) { return x.msg; }).join('；') : '已处理'),
    actions: actions,
    results: results,
    changed: changed,
    goto: gotoStage && STAGE_VIEW[gotoStage] ? STAGE_VIEW[gotoStage] : '',
    focus: s(d.focus || ''),
    snapshot: after,
    model: res.model || '', tokens: res.tokens || 0
  };
}

module.exports = { chat: chat, snapshot: snapshot };
