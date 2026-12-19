/* AI 助手页头：机器人一句话总结 + 工作成果（支持按时间范围 / 项目筛选）
   原则：所有数字都来自已落库的真实记录；没有数据源时如实说明「暂无」，不估算、不编造。
   页面消费方式：brief({agent, preset, from, to, projectId}) 一次返回总结 + 成果 + 筛选项。 */
'use strict';
const store = require('./store');
const lg = require('./listing-gen');
const launchFlow = require('./launch-flow');
const monitorCenter = require('./monitor-center');

function arr(x) { return Array.isArray(x) ? x : []; }
function pad2(n) { return (n < 10 ? '0' : '') + n; }
function localDay(v) {
  if (!v) return '';
  const d = v instanceof Date ? v : new Date(v);
  if (isNaN(d.getTime())) return '';
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}
function todayStr() { return localDay(new Date()); }
function dayShift(base, n) {
  const d = new Date(base + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return localDay(d);
}
function short(x, n) {
  const s = String(x === null || x === undefined ? '' : x).replace(/\s+/g, ' ').trim();
  const m = n || 80;
  return s.length > m ? s.slice(0, m) + '…' : s;
}
function cnDate(d) {
  if (!d) return '';
  const p = String(d).split('-');
  return p.length === 3 ? (Number(p[1]) + '月' + Number(p[2]) + '日') : d;
}
function siteName(code) {
  return ({ JP: '日本站', US: '美国站', UK: '英国站', DE: '德国站', FR: '法国站', IT: '意大利站', ES: '西班牙站', CA: '加拿大站' })[code] || code || '';
}
function inRange(at, r) {
  if (!at) return false;
  if (!r.from && !r.to) return true;
  const d = localDay(at);
  if (!d) return false;
  if (r.from && d < r.from) return false;
  if (r.to && d > r.to) return false;
  return true;
}
function sortLimit(list, n) {
  list.sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')); });
  return list.slice(0, n || 40);
}

/* ---------------- 时间范围 ---------------- */
const PRESETS = [
  { key: 'today', label: '今天' },
  { key: 'yesterday', label: '昨天' },
  { key: '7d', label: '近 7 天' },
  { key: '30d', label: '近 30 天' },
  { key: 'all', label: '全部时间' }
];
function rangeFor(p, defPreset) {
  const t = todayStr();
  let preset = p.preset || defPreset || 'today';
  if (!PRESETS.some(function (x) { return x.key === preset; }) && preset !== 'custom') preset = defPreset || 'today';
  let from = '', to = '';
  if (preset === 'today') { from = to = t; }
  else if (preset === 'yesterday') { from = to = dayShift(t, -1); }
  else if (preset === '7d') { from = dayShift(t, -6); to = t; }
  else if (preset === '30d') { from = dayShift(t, -29); to = t; }
  else if (preset === 'custom') {
    from = p.from || t; to = p.to || t;
    if (from > to) { const x = from; from = to; to = x; }
  } else { from = ''; to = ''; }
  let label;
  if (preset === 'custom') label = from === to ? cnDate(from) : (cnDate(from) + ' — ' + cnDate(to));
  else if (preset === 'all') label = '全部时间';
  else {
    const hit = PRESETS.filter(function (x) { return x.key === preset; })[0];
    label = hit ? hit.label : '今天';
    if (preset === 'today' || preset === 'yesterday') label += '（' + cnDate(from) + '）';
  }
  return { preset: preset, from: from, to: to, label: label,
    custom: preset === 'custom', today: t };
}

/* ---------------- 助手定义 ---------------- */
const AGENTS = {
  /* 原「店铺巡检助手」已删除；daily 仅作为历史巡检记录的聚合键保留，不再对应独立 Agent */
  daily: {
    key: 'daily', name: '我的 ASIN 巡检', view: 'monitor', mode: 'time', defaultPreset: 'today',
    role: '自家 ASIN 历史巡检记录回看',
    sourceLabel: 'Listing 诊断任务 / 异常记录 / 商品快照 / 已归档成果',
    askHint: '帮我看看最近的巡检记录里有哪些异常。'
  },
  listing: {
    key: 'listing', name: 'Listing 生成专家', view: 'listing', mode: 'project', defaultPreset: 'all',
    role: '多站点 Listing 内容生产',
    sourceLabel: 'Listing 生成项目的六阶段产物',
    askHint: '帮我检查当前 Listing 项目还差哪几个阶段，下一步该做什么。'
  },
  keyword: {
    key: 'keyword', name: '关键词监控助手', view: 'keyword-ops', mode: 'time', defaultPreset: '30d',
    role: '关键词覆盖与排名监控',
    sourceLabel: '诊断任务关键词覆盖 / 关键词调研任务 / 词库',
    askHint: '帮我分析关键词覆盖情况，哪些词排名还有提升空间。'
  },
  inventory: {
    key: 'inventory', name: '供应链助手', view: 'inventory', mode: 'time', defaultPreset: '30d',
    role: '库存与补货测算',
    sourceLabel: '库存报表 / 销售报表（当前均未导入）',
    askHint: '我的库存数据还缺什么？导入后能算出哪些结论。'
  },
  ads: {
    key: 'ads', name: '广告优化助手', view: 'analytics', mode: 'time', defaultPreset: '7d',
    role: '经营分析、诊断与复盘',
    sourceLabel: '已落库快照 / 诊断任务 / 归档报告（广告报表未接入）',
    askHint: '帮我汇总最近 7 天的经营情况，有哪些异常需要处理。'
  },
  launch: {
    key: 'launch', name: '新品开发助手', view: 'launch', mode: 'project', defaultPreset: 'all',
    role: '新品上市全流程协同',
    sourceLabel: '新品项目的 12 个阶段状态 + 选品任务 / Listing 六阶段产物',
    askHint: '帮我看看这个新品还差哪几个阶段，下一步该做什么。'
  },
  monitor: {
    key: 'monitor', name: 'asin竞品监控助手', view: 'competitor-monitor', mode: 'project', defaultPreset: 'today',
    role: '竞品变化监控与竞争影响分析',
    sourceLabel: '监控组快照 / 监控变化事件 / 竞争影响分析 / 提醒记录',
    askHint: '帮我看看今天竞品有哪些变化，哪些需要我处理。'
  }
};

/* ---------------- 店铺巡检助手 ---------------- */
function collectDaily(s, r) {
  const out = [];
  const byTask = {};
  arr(s.listingDiagnosisFindings).forEach(function (f) { (byTask[f.taskId] = byTask[f.taskId] || []).push(f); });

  let insCount = 0;
  let products = {};
  arr(s.listingDiagnosisTasks).forEach(function (t) {
    if (!inRange(t.createdAt, r)) return;
    const fs = byTask[t.id] || [];
    insCount++;
    if (t.asin) products[(t.site || '') + '|' + t.asin] = 1;
    out.push({
      id: t.id, kind: 'inspection', kindLabel: 'Listing 巡检',
      title: 'Listing 巡检 · ' + (t.asin || '未指定 ASIN') + (t.site ? ' ' + siteName(t.site) : ''),
      summary: fs.length ? ('采集完成，产生 ' + fs.length + ' 项待处理发现') : '采集完成，本次未记录发现项',
      at: t.createdAt, status: t.status === 'failed' ? '执行失败' : '已完成',
      tone: fs.length ? 'orange' : 'green',
      tags: [t.site ? siteName(t.site) : '', t.source || ''].filter(Boolean),
      count: fs.length, open: { view: 'daily' }
    });
  });

  const alerts = [];
  arr(s.mismatches).forEach(function (m) {
    if (!inRange(m.detectedAt, r)) return;
    const isHigh = m.severity === 'high';
    alerts.push({
      id: m.id, kind: 'alert', kindLabel: '异常预警',
      title: short(m.typeLabel || '运营异常', 24) + (m.asin ? ' · ' + m.asin : ''),
      summary: short(m.description || '无描述', 90) + (m.status ? '（' + m.status + '）' : ''),
      at: m.detectedAt, status: m.status || '待处理', tone: isHigh ? 'red' : 'orange',
      tags: [m.site ? siteName(m.site) : '', isHigh ? '高优先级' : (m.severity || '')].filter(Boolean),
      open: { view: 'monitor' }
    });
  });
  out.push.apply(out, alerts);

  /* 快照按「天 + ASIN + 站点」聚合，避免几十条同类记录刷屏 */
  const snapMap = {};
  arr(s.snapshots).forEach(function (x) {
    if (!inRange(x.collectedAt, r)) return;
    const k = localDay(x.collectedAt) + '|' + (x.asin || '') + '|' + (x.site || '');
    const o = snapMap[k] || (snapMap[k] = { n: 0, at: x.collectedAt, asin: x.asin, site: x.site, source: x.source });
    o.n++;
    if (String(x.collectedAt) > String(o.at)) o.at = x.collectedAt;
  });
  Object.keys(snapMap).forEach(function (k) {
    const o = snapMap[k];
    out.push({
      id: 'snap_' + k, kind: 'collect', kindLabel: '数据采集',
      title: '商品快照采集 · ' + (o.asin || '未指定 ASIN'),
      summary: '当天采集 ' + o.n + ' 条字段快照，来源 ' + (o.source || '西柚 MCP'),
      at: o.at, status: '已完成', tone: 'blue',
      tags: [o.site ? siteName(o.site) : ''].filter(Boolean), count: o.n
    });
  });

  arr(s.agentArtifacts).forEach(function (a) {
    if (!inRange(a.createdAt, r)) return;
    if (!/巡检|诊断|Listing|简报|运营|店铺/.test(String(a.module || '') + String(a.title || ''))) return;
    out.push({
      id: a.id, kind: 'report', kindLabel: '成果文件',
      title: short(a.title || '未命名成果', 60),
      summary: '已归档至「' + (a.module || 'AI 助手') + '」',
      at: a.createdAt, status: '已归档', tone: 'purple', tags: [], open: { view: 'data' }
    });
  });

  const highAlerts = alerts.filter(function (a) { return a.tone === 'red'; });
  const stats = {
    inspections: insCount,
    products: Object.keys(products).length,
    alerts: alerts.length,
    highAlerts: highAlerts.length,
    snapshots: Object.keys(snapMap).length,
    topAlert: alerts[0] || null
  };
  return { artifacts: sortLimit(out, 30), stats: stats };
}

/* ---------------- Listing 生成专家 ---------------- */
function stageLabel(key) {
  const hit = arr(lg.STAGES).filter(function (x) { return x.key === key; })[0];
  return hit ? hit.label : key;
}
function projectStageDone(s, p) {
  const done = [];
  if (arr(s.listingGenFacts).some(function (x) { return x.projectId === p.id; })) done.push('fact');
  if (arr(s.listingGenSellingPoints).some(function (x) { return x.projectId === p.id; })) done.push('points');
  if (arr(s.listingGenCopies).some(function (x) { return x.projectId === p.id; })) done.push('copy');
  if (arr(s.listingGenImages).some(function (x) { return x.projectId === p.id; })) done.push('images');
  if (arr(s.listingGenImagesAplus).some(function (x) { return x.projectId === p.id; })) done.push('aplus');
  if (arr(s.listingGenAudits).some(function (x) { return x.projectId === p.id; })) done.push('audit');
  const all = arr(lg.STAGES).map(function (x) { return x.key; });
  const pending = all.filter(function (k) { return done.indexOf(k) < 0; })[0] || null;
  return { done: done, total: all.length, pending: pending, pendingLabel: pending ? stageLabel(pending) : '' };
}
function listingArtifacts(s, p, r) {
  const out = [];
  const facts = arr(s.listingGenFacts).filter(function (x) { return x.projectId === p.id; })
    .sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); })[0];
  if (facts && inRange(facts.updatedAt || facts.createdAt, r)) {
    out.push({ id: facts.id, kind: 'fact', kindLabel: '产品事实', title: '产品事实表 v' + (facts.version || 1),
      summary: (facts.data.name || p.name) + ' · ' + arr(facts.data.markets).length + ' 个目标市场 · 关键词 ' +
        (String(facts.data.keywords || '').split(/[,，、\s]+/).filter(Boolean).length) + ' 个',
      at: facts.updatedAt || facts.createdAt, status: '已确认', tone: 'green',
      tags: arr(facts.data.markets), projectId: p.id, open: { view: 'listing', id: p.id, stage: 'fact' } });
  }
  const pts = arr(s.listingGenSellingPoints).filter(function (x) { return x.projectId === p.id; })
    .sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); })[0];
  if (pts && inRange(pts.updatedAt || pts.createdAt, r)) {
    const items = arr((pts.data || {}).items).filter(function (x) { return x.enabled !== false; });
    out.push({ id: pts.id, kind: 'points', kindLabel: '卖点提炼', title: '卖点提炼 · ' + items.length + ' 条',
      summary: short((pts.data || {}).positioning || '已提炼可编辑卖点', 90),
      at: pts.updatedAt || pts.createdAt, status: '待确认', tone: 'blue', tags: [], projectId: p.id,
      open: { view: 'listing', id: p.id, stage: 'points' } });
  }
  arr(s.listingGenCopies).filter(function (x) { return x.projectId === p.id; }).forEach(function (c) {
    if (!inRange(c.updatedAt || c.createdAt, r)) return;
    const kinds = Object.keys(c.contents || {}).filter(function (k) { return c.contents[k] !== undefined && c.contents[k] !== ''; });
    out.push({ id: c.id, kind: 'copy', kindLabel: '站点文案', title: siteName(c.site) + '文案 · v' + (c.version || 1),
      summary: '已生成 ' + kinds.length + ' 类内容（' + kinds.join('、') + '）' + (c.model ? ' · 模型 ' + c.model : ''),
      at: c.updatedAt || c.createdAt, status: c.stale ? '需复核' : '可导出', tone: c.stale ? 'orange' : 'green',
      tags: [(c.lang || '').toUpperCase()].filter(Boolean), projectId: p.id,
      open: { view: 'listing', id: p.id, stage: 'copy' } });
  });
  const img = arr(s.listingGenImages).filter(function (x) { return x.projectId === p.id; })[0];
  if (img && inRange(img.updatedAt || img.createdAt, r)) {
    const items = arr(img.items);
    out.push({ id: img.id, kind: 'images', kindLabel: '商品图片', title: '商品图片方案 · ' + items.length + ' 张',
      summary: '已生成图片 ' + items.filter(function (x) { return x.imageId; }).length + ' 张 · 策划 ' + items.length + ' 张',
      at: img.updatedAt || img.createdAt, status: '待生成/已生成', tone: 'purple', tags: [], projectId: p.id,
      open: { view: 'listing', id: p.id, stage: 'images' } });
  }
  const apl = arr(s.listingGenImagesAplus).filter(function (x) { return x.projectId === p.id; })[0];
  if (apl && inRange(apl.updatedAt || apl.createdAt, r)) {
    const mods = arr(apl.modules);
    out.push({ id: apl.id, kind: 'aplus', kindLabel: 'A+ 内容', title: 'A+ 内容 · ' + mods.length + ' 个模块',
      summary: '模块：' + mods.map(function (m) { return m.title || m.key; }).slice(0, 4).join('、'),
      at: apl.updatedAt || apl.createdAt, status: '待上线', tone: 'blue', tags: [], projectId: p.id,
      open: { view: 'listing', id: p.id, stage: 'aplus' } });
  }
  const aud = arr(s.listingGenAudits).filter(function (x) { return x.projectId === p.id; })[0];
  if (aud && inRange(aud.at || aud.createdAt, r)) {
    const s2 = aud.summary || {};
    out.push({ id: aud.id, kind: 'audit', kindLabel: '合规审核', title: '合规审核报告',
      summary: 'P1 ' + (s2.p1 || 0) + ' 项 · P2 ' + (s2.p2 || 0) + ' 项 · 需人工 ' + (s2.needManual || 0) + ' 项',
      at: aud.at || aud.createdAt, status: (s2.p1 ? '存在拦截项' : '通过'), tone: s2.p1 ? 'red' : 'green',
      tags: [], projectId: p.id, open: { view: 'listing', id: p.id, stage: 'audit' } });
  }
  return sortLimit(out, 20);
}
function collectListing(s, r, projectId) {
  const projects = arr(s.listingGenProjects).slice().sort(function (a, b) {
    return String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt));
  });
  const options = [{ id: '', name: '全部项目' }].concat(projects.map(function (p) {
    return { id: p.id, name: p.name, stage: p.stage, updatedAt: p.updatedAt };
  }));
  const pid = projectId && projects.some(function (p) { return p.id === projectId; }) ? projectId : '';
  if (pid) {
    const p = projects.filter(function (x) { return x.id === pid; })[0];
    const st = projectStageDone(s, p);
    return {
      artifacts: listingArtifacts(s, p, r),
      project: { id: p.id, name: p.name, stage: p.stage, stageStatus: p.stageStatus,
        done: st.done.length, total: st.total, pendingLabel: st.pendingLabel, version: p.version || 1, sites: arr(p.sites) },
      options: options,
      stats: { projects: projects.length, current: p.name, done: st.done.length, total: st.total }
    };
  }
  const rows = projects.filter(function (p) { return r.preset === 'all' || inRange(p.updatedAt || p.createdAt, r); })
    .map(function (p) {
      const st = projectStageDone(s, p);
      const copies = arr(s.listingGenCopies).filter(function (c) { return c.projectId === p.id; }).length;
      return {
        id: p.id, kind: 'project', kindLabel: 'Listing 项目', title: p.name,
        summary: '已完成 ' + st.done.length + '/' + st.total + ' 个阶段 · 站点文案 ' + copies + ' 份' +
          (st.pendingLabel ? ' · 下一步「' + st.pendingLabel + '」' : ' · 可导出'),
        at: p.updatedAt || p.createdAt, status: st.pendingLabel ? '进行中' : '已完成',
        tone: st.pendingLabel ? 'orange' : 'green', tags: arr(p.sites).map(siteName), projectId: p.id,
        count: st.done.length, open: { view: 'listing', id: p.id }
      };
    });
  let confirmed = 0, stuck = {};
  projects.forEach(function (p) {
    const st = projectStageDone(s, p);
    if (st.done.indexOf('fact') >= 0) confirmed++;
    if (st.pendingLabel) stuck[st.pendingLabel] = (stuck[st.pendingLabel] || 0) + 1;
  });
  return {
    artifacts: sortLimit(rows, 30), project: null, options: options,
    stats: { projects: projects.length, confirmed: confirmed, stuck: stuck,
      totalCopies: arr(s.listingGenCopies).length, totalAudits: arr(s.listingGenAudits).length }
  };
}

/* ---------------- 关键词监控助手 ---------------- */
function collectKeyword(s, r) {
  const out = [];
  const covByTask = {};
  arr(s.listingKeywordCoverage).forEach(function (x) { (covByTask[x.taskId] = covByTask[x.taskId] || []).push(x.data || {}); });
  arr(s.listingDiagnosisTasks).forEach(function (t) {
    const list = covByTask[t.id] || [];
    if (!list.length) return;
    const at = t.createdAt;
    if (!inRange(at, r)) return;
    const ranked = list.filter(function (k) { return k.rank !== null && k.rank !== undefined && Number(k.rank) > 0; });
    out.push({ id: 'kw_' + t.id, kind: 'coverage', kindLabel: '关键词覆盖',
      title: '关键词覆盖 · ' + (t.asin || '') + (t.site ? ' ' + siteName(t.site) : ''),
      summary: '收录 ' + list.length + ' 个真实关键词，其中 ' + ranked.filter(function (k) { return Number(k.rank) <= 48; }).length + ' 个进首页',
      at: at, status: '已完成', tone: 'green', tags: [t.site ? siteName(t.site) : ''].filter(Boolean),
      count: list.length, open: { view: 'keyword-ops' } });
  });
  arr(s.selectionTasks).forEach(function (t) {
    const at = t.updatedAt || t.createdAt;
    if (!inRange(at, r)) return;
    const kws = arr(s.selectionKeywords).filter(function (k) { return k.taskId === t.id; });
    if (!kws.length) return;
    out.push({ id: 'sel_' + t.id, kind: 'research', kindLabel: '关键词调研',
      title: '关键词调研 · ' + short(t.name || '未命名任务', 30),
      summary: '沉淀 ' + kws.length + ' 个关键词 · 市场 ' + (t.marketplace || '—'),
      at: at, status: t.status || '进行中', tone: 'purple', tags: [t.marketplace].filter(Boolean),
      count: kws.length, open: { view: 'selection' } });
  });
  arr(s.agentArtifacts).forEach(function (a) {
    if (!inRange(a.createdAt, r)) return;
    if (!/关键词|排名|词库|流量/.test(String(a.module || '') + String(a.title || ''))) return;
    out.push({ id: a.id, kind: 'report', kindLabel: '成果文件', title: short(a.title || '', 60),
      summary: '已归档至「' + (a.module || 'AI 助手') + '」', at: a.createdAt, status: '已归档',
      tone: 'blue', tags: [], open: { view: 'data' } });
  });
  const cov = arr(s.listingKeywordCoverage).map(function (x) { return x.data || {}; });
  const top = cov.filter(function (k) { return k.rank !== null && k.rank !== undefined && Number(k.rank) > 0 && Number(k.rank) <= 48; });
  return {
    artifacts: sortLimit(out, 30),
    stats: { keywords: cov.length, topRank: top.length, tasks: Object.keys(covByTask).length,
      banks: arr(s.selectionKeywords).length }
  };
}

/* ---------------- 供应链助手 ---------------- */
function collectInventory(s, r) {
  /* 库存报表、销售报表都未接入：这里不生成任何「假成果」，只如实回传数据源状态 */
  const out = [];
  arr(s.agentArtifacts).forEach(function (a) {
    if (!inRange(a.createdAt, r)) return;
    if (!/库存|补货|供应链|备货|断货/.test(String(a.module || '') + String(a.title || ''))) return;
    out.push({ id: a.id, kind: 'report', kindLabel: '成果文件', title: short(a.title || '', 60),
      summary: '已归档至「' + (a.module || 'AI 助手') + '」', at: a.createdAt, status: '已归档',
      tone: 'blue', tags: [], open: { view: 'data' } });
  });
  const products = arr(s.products).filter(function (p) { return p.enabled !== false; });
  return {
    artifacts: sortLimit(out, 20),
    stats: { products: products.length, hasStock: 0, hasSales: 0 }
  };
}

/* ---------------- 广告优化助手 ---------------- */
function collectAds(s, r) {
  const out = [];
  arr(s.agentTasks).forEach(function (t) {
    if (!inRange(t.createdAt, r)) return;
    const it = t.intent && t.intent.id;
    const isAds = it === 'ads' || it === 'diagnosis' || it === 'weekly' || it === 'brief' ||
      t.agentId === 'ads' || /广告|ACOS|经营|分析|复盘|周报/.test(String(t.question || '') + String(t.title || ''));
    if (!isAds) return;
    out.push({ id: t.id, kind: 'analysis', kindLabel: '分析任务',
      title: short(t.title || t.question || '分析任务', 40),
      summary: '状态 ' + (t.status === 'done' ? '已完成' : t.status === 'awaiting_approval' ? '待审批' : '进行中') +
        ' · ' + arr(t.steps).filter(function (x) { return x.status === 'done'; }).length + '/' + arr(t.steps).length + ' 步',
      at: t.createdAt, status: t.status === 'done' ? '已完成' : '进行中',
      tone: t.status === 'done' ? 'green' : 'orange', tags: [], open: { view: 'ai-logs', id: t.id } });
  });
  arr(s.agentArtifacts).forEach(function (a) {
    if (!inRange(a.createdAt, r)) return;
    if (!/广告|经营|分析|复盘|报告|周报|简报/.test(String(a.module || '') + String(a.title || ''))) return;
    out.push({ id: a.id, kind: 'report', kindLabel: '分析报告', title: short(a.title || '', 60),
      summary: '已归档至「' + (a.module || 'AI 助手') + '」', at: a.createdAt, status: '已归档',
      tone: 'purple', tags: [], open: { view: 'data' } });
  });
  const snap = arr(s.snapshots).filter(function (x) { return inRange(x.collectedAt, r); }).length;
  const mism = arr(s.mismatches).filter(function (m) { return inRange(m.detectedAt, r) && m.status !== '已解决' && m.status !== '已忽略'; });
  return {
    artifacts: sortLimit(out, 30),
    stats: { products: arr(s.products).length, snapshots: snap, alerts: mism.length,
      reports: out.filter(function (x) { return x.kind === 'report'; }).length }
  };
}

/* ---------------- 一句话总结 ---------------- */
function summaryOf(agentKey, res, range) {
  const st = res.stats || {};
  const when = range.label;
  if (agentKey === 'launch') {
    if (!res.project) {
      return { tone: 'idle', facts: [
        { label: '新品项目', value: 0, unit: '个' },
        { label: '上市阶段', value: 12, unit: '个' }
      ], text: '还没有新品项目。新建一个新品，我会按 12 个阶段把市场调研、利润测算、Listing、备货、广告串起来，每个阶段都交给对应的助手去做。' };
    }
    const name = res.project.code ? ('「' + res.project.code + ' ' + res.project.name + '」') : ('「' + res.project.name + '」');
    const facts = [
      { label: '上市阶段', value: st.done, unit: '/' + st.total },
      { label: '待你确认', value: st.needMe, unit: '项' },
      { label: '缺数据', value: st.missing, unit: '项' },
      { label: '上市审核', value: st.readiness ? st.readiness.done : 0, unit: '/' + (st.readiness ? st.readiness.total : 10) }
    ];
    if (st.needMe) {
      return { tone: 'warn', facts: facts,
        text: name + '已完成 ' + st.done + '/' + st.total + ' 个上市阶段，' +
          (st.current ? ('正在推进「' + st.current.name + '」（' + st.current.agent + '）。') : '') +
          '有 ' + st.needMe + ' 个阶段等你确认' + (st.missing ? '、' + st.missing + ' 个阶段缺数据' : '') + '，确认后我才继续往下推。' };
    }
    if (st.done >= st.total) {
      return { tone: 'ok', facts: facts,
        text: name + '的 ' + st.total + ' 个上市阶段已全部完成，上市审核 ' + (st.readiness ? st.readiness.done + '/' + st.readiness.total : '') +
          ' 项通过。' + (st.phase === '推广中' ? '现在进入上市后监控，我会按 7/14/30 天节点跟踪销量、广告和排名。' : '') };
    }
    return { tone: 'warn', facts: facts,
      text: name + '已完成 ' + st.done + '/' + st.total + ' 个上市阶段，' +
        (st.current ? ('下一步是「' + st.current.name + '」，交给' + st.current.agent + '。') : '按顺序推进即可。') +
        (st.missing ? '另有 ' + st.missing + ' 个阶段缺数据，导入报表后我才能算。' : '') };
  }
  if (agentKey === 'daily') {
    const facts = [
      { label: '巡检', value: st.inspections || 0, unit: '次' },
      { label: '覆盖商品', value: st.products || 0, unit: '个' },
      { label: '异常', value: st.alerts || 0, unit: '项' },
      { label: '高优先级', value: st.highAlerts || 0, unit: '项' }
    ];
    if (!st.inspections && !st.alerts) {
      return { tone: 'idle', facts: facts,
        text: when + '还没有巡检记录。我在等一次巡检指令——点「执行每日巡检」我就去采集价格、促销与 BSR，回来后给你逐条结论。' };
    }
    if (st.highAlerts) {
      const a = st.topAlert;
      return { tone: 'bad', facts: facts,
        text: when + '完成 ' + st.inspections + ' 次巡检，覆盖 ' + st.products + ' 个商品；发现 ' + st.alerts + ' 项异常，其中 ' +
          st.highAlerts + ' 项高优先级' + (a ? '，最急的是「' + short(a.title, 22) + '」' : '') + '，建议先处理高风险项。' };
    }
    if (st.alerts) {
      return { tone: 'warn', facts: facts,
        text: when + '完成 ' + st.inspections + ' 次巡检，覆盖 ' + st.products + ' 个商品；有 ' + st.alerts +
          ' 项异常待确认，暂无高优先级，可以按巡检顺序逐条过一遍。' };
    }
    return { tone: 'ok', facts: facts,
      text: when + '完成 ' + st.inspections + ' 次巡检，覆盖 ' + st.products + ' 个商品，没有发现需要立刻处理的异常。' };
  }

  if (agentKey === 'listing') {
    if (st.current) {
      const facts = [
        { label: '当前项目', value: st.current, unit: '' },
        { label: '已完成阶段', value: st.done, unit: '/' + st.total },
        { label: '站点文案', value: res.artifacts.filter(function (x) { return x.kind === 'copy'; }).length, unit: '份' }
      ];
      if (st.done === 0) {
        return { tone: 'idle', facts: facts,
          text: '「' + st.current + '」刚建好，还没有阶段成果。先把产品事实填进去，我就能一路产出卖点、多站点文案和图片方案。' };
      }
      return { tone: st.done >= st.total ? 'ok' : 'warn', facts: facts,
        text: '「' + st.current + '」已完成 ' + st.done + '/' + st.total + ' 个阶段，' +
          (res.project && res.project.pendingLabel ? '下一步是「' + res.project.pendingLabel + '」；' : '全部阶段已就绪；') +
          '本次范围内可查看 ' + res.artifacts.length + ' 份阶段成果。' };
    }
    const facts = [
      { label: '项目', value: st.projects || 0, unit: '个' },
      { label: '已过产品事实', value: st.confirmed || 0, unit: '个' },
      { label: '站点文案', value: st.totalCopies || 0, unit: '份' },
      { label: '审核报告', value: st.totalAudits || 0, unit: '份' }
    ];
    if (!st.projects) {
      return { tone: 'idle', facts: facts,
        text: '还没有 Listing 项目。新建一个项目、填入产品事实后，我会按六阶段把多站点文案一路做完。' };
    }
    const stuck = Object.keys(st.stuck || {}).map(function (k) { return '「' + k + '」' + st.stuck[k] + ' 个'; }).join('、');
    return { tone: stuck ? 'warn' : 'ok', facts: facts,
      text: '共 ' + st.projects + ' 个 Listing 项目，' + st.confirmed + ' 个已确认产品事实、' + (st.totalCopies || 0) + ' 份站点文案；' +
        (stuck ? '有' + stuck + '项目卡在待确认，你处理完我才能继续往下做。' : '所有项目阶段都已推进，没有积压待确认。') };
  }

  if (agentKey === 'keyword') {
    const facts = [
      { label: '收录关键词', value: st.keywords || 0, unit: '个' },
      { label: '首页词', value: st.topRank || 0, unit: '个' },
      { label: '覆盖任务', value: st.tasks || 0, unit: '个' },
      { label: '词库', value: st.banks || 0, unit: '条' }
    ];
    if (!st.keywords && !st.banks) {
      return { tone: 'idle', facts: facts,
        text: when + '还没有可分析的关键词数据。先对一个 ASIN 运行 Listing 诊断，或用新品关键词调研建词库，我才有真实排名可以跟。' };
    }
    return { tone: st.topRank ? 'ok' : 'warn', facts: facts,
      text: when + '共收录 ' + st.keywords + ' 个真实关键词，其中 ' + st.topRank + ' 个排名进首页；词库累计 ' + st.banks +
        ' 条。' + (st.topRank ? '可以重点看首页词的排名波动。' : '目前没有词进首页，建议先补精准长尾词。') };
  }

  if (agentKey === 'inventory') {
    const facts = [
      { label: '监控商品', value: st.products || 0, unit: '个' },
      { label: '库存数据', value: 0, unit: '份' },
      { label: '销售数据', value: 0, unit: '份' }
    ];
    return { tone: 'idle', facts: facts,
      text: '库存与销售报表都还没导入，我现在算不出可售天数——硬给数字就是编的。把「可售库存 / 日均销量 / 供应商交期」三份数据给我，我马上排断货风险。' };
  }

  if (agentKey === 'ads') {
    const facts = [
      { label: '监控商品', value: st.products || 0, unit: '个' },
      { label: '采集快照', value: st.snapshots || 0, unit: '条' },
      { label: '待处理异常', value: st.alerts || 0, unit: '项' },
      { label: '分析报告', value: st.reports || 0, unit: '份' }
    ];
    if (!st.snapshots && !st.reports && !st.alerts) {
      return { tone: 'idle', facts: facts,
        text: when + '还没有可分析的数据。广告花费、ACOS 需要广告报表，目前未接入；先执行采集或跑一次经营诊断，我会有真实结论。' };
    }
    return { tone: st.alerts ? 'warn' : 'ok', facts: facts,
      text: when + '汇总了 ' + st.products + ' 个监控商品、' + st.snapshots + ' 条采集快照，' + st.alerts + ' 项异常待处理，已归档 ' +
        st.reports + ' 份分析报告。广告花费与 ACOS 因未接入广告报表，暂不计算。' };
  }

  return { tone: 'idle', facts: [], text: '暂无数据。' };
}

/* ---------------- asin竞品监控助手 ---------------- */
function collectMonitor(s, r, groupId) {
  const ov = monitorCenter.overview();
  const groups = ov.groups || [];
  const options = [{ id: '', name: '全部监控组' }].concat(groups.map(function (g) { return { id: g.id, name: g.name }; }));
  const pick = groupId && groups.some(function (g) { return g.id === groupId; }) ? groupId : '';
  const rels = arr(s.monitorGroupCompetitors).filter(function (x) { return !pick || x.groupId === pick; });
  const kws = arr(s.monitorGroupKeywords).filter(function (x) { return !pick || x.groupId === pick; });
  const events = arr(s.monitorEvents)
    .filter(function (e) { return (!pick || e.groupId === pick) && inRange(e.at, r); })
    .sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
  const actionable = events.filter(function (e) { return e.status === '待处理' && (e.risk === 'high' || e.risk === 'medium'); });
  const groupName = function (id) { const g = groups.find(function (x) { return x.id === id; }); return g ? g.name : ''; };

  const artifacts = events.slice(0, 30).map(function (e) {
    return {
      id: e.id, kind: 'event', kindLabel: '监控变化 · ' + (e.label || e.type),
      title: (e.competitor || e.ownAsin) + ' · ' + (e.label || '变化'),
      summary: short(e.change && e.change.text, 90) + ' · ' + (e.riskLabel || '普通信息'),
      at: e.at, status: (e.status || '待处理'),
      tone: e.risk === 'high' ? 'red' : e.risk === 'medium' ? 'orange' : e.risk === 'low' ? 'green' : 'blue',
      tags: [groupName(e.groupId), e.triggered ? '已触发提醒' : '仅记录'],
      open: { view: 'competitor-monitor', id: e.groupId, event: e.id }
    };
  });
  groups.filter(function (g) { return !pick || g.id === pick; }).forEach(function (g) {
    if (!inRange(g.lastRunAt || g.createdAt, r)) return;
    artifacts.push({
      id: g.id, kind: 'group', kindLabel: '监控组',
      title: g.name, summary: g.competitorCount + ' 个竞品 · ' + g.keywordCount + ' 个关键词 · ' +
        (g.lastRunAt ? ('最近执行 ' + short(String(g.lastRunAt).replace('T', ' '), 16)) : '尚未执行采集'),
      at: g.lastRunAt || g.createdAt, status: g.lastStatus === 'failed' ? '执行失败' : (g.lastRunAt ? '运行中' : '待执行'),
      tone: g.lastStatus === 'failed' ? 'red' : (g.lastRunAt ? 'green' : 'gray'),
      tags: [g.siteName], open: { view: 'competitor-monitor', id: g.id }
    });
  });

  const stats = {
    groups: pick ? 1 : groups.length,
    competitors: rels.length,
    keywords: kws.length,
    changes: events.length,
    actionable: actionable.length,
    high: events.filter(function (e) { return e.risk === 'high'; }).length
  };
  return { artifacts: sortLimit(artifacts, 30), options: options, project: null, stats: stats };
}

function monitorSummary(st, range) {
  const when = range.label;
  const facts = [
    { label: '监控组', value: st.groups || 0, unit: '个' },
    { label: '监控竞品', value: st.competitors || 0, unit: '个' },
    { label: '范围变化', value: st.changes || 0, unit: '项' },
    { label: '待处理', value: st.actionable || 0, unit: '项' }
  ];
  if (!st.groups) {
    return { tone: 'idle', facts: facts,
      text: '还没有竞品监控组。先选一个自家产品建立监控组，我会按你设定的规则持续盯竞品的价格、促销、Listing、关键词和评论变化，确认变化后再汇报。' };
  }
  if (!st.changes) {
    return { tone: 'idle', facts: facts,
      text: when + '范围内没有监控变化记录。监控组已配置 ' + st.competitors + ' 个竞品、' + st.keywords +
        ' 个关键词；执行一次采集后我才会给出真实的变化结论。' };
  }
  if (st.actionable) {
    return { tone: st.high ? 'bad' : 'warn', facts: facts,
      text: when + '共记录 ' + st.changes + ' 项竞品变化，其中 ' + st.actionable + ' 项需要你处理' +
        (st.high ? '（' + st.high + ' 项高风险）' : '') + '。建议先看价格与促销类变化，再决定是否跟进。' };
  }
  return { tone: 'ok', facts: facts,
    text: when + '共记录 ' + st.changes + ' 项竞品变化，暂无需立即处理的竞争风险。' };
}

/* ---------------- 新品开发助手（新品上市工作流） ---------------- */
function collectLaunch(s, r, projectId) {
  const list = launchFlow.list();
  const projects = list.projects || [];
  const options = [{ id: '', name: projects.length ? '按项目自动选择' : '还没有新品项目' }].concat(projects.map(function (p) {
    return { id: p.id, name: p.code + ' · ' + p.name };
  }));
  if (!projects.length) {
    return { options: options, project: null, stats: null, artifacts: [],
      missing: [
        { name: '新品项目', need: '在「新品工作流」里新建一个新品，或从已有 Listing 项目建立' }
      ] };
  }
  const picked = projects.find(function (p) { return p.id === projectId; }) ||
    projects.find(function (p) { return p.phase === '准备中'; }) || projects[0];
  const d = launchFlow.get(picked.id);
  if (!d.ok) return { options: options, project: null, stats: null, artifacts: [] };
  const stages = d.stages || [];
  const active = stages.filter(function (x) { return x.status !== 'skipped'; });
  const done = active.filter(function (x) { return x.status === 'done'; });
  const needMe = active.filter(function (x) { return x.status === 'review' || x.status === 'blocked'; });
  const missingData = active.filter(function (x) { return x.status === 'missing'; });
  const cur = picked.currentStage;

  const artifacts = (d.artifacts || []).map(function (a) {
    return { id: a.id, kind: 'stage', kindLabel: '阶段成果 · ' + a.stageCode,
      title: a.label, summary: a.detail || (a.stageName + ' · ' + a.agent),
      at: a.at, status: '已完成', tone: 'green',
      tags: [a.stageName], open: { view: 'launch', id: picked.id } };
  });

  return {
    options: options,
    project: { id: picked.id, name: picked.name, code: picked.code },
    stats: { total: picked.progress.total, done: done.length, needMe: needMe.length,
      missing: missingData.length, pct: picked.progress.pct, readiness: picked.readiness,
      current: cur ? { code: cur.code, name: cur.name, agent: cur.agent } : null,
      phase: picked.phase, offsite: picked.offsite },
    artifacts: artifacts,
    missing: null
  };
}

function brief(p) {
  p = p || {};
  const key = String(p.agent || 'daily');
  const def = AGENTS[key];
  if (!def) return { ok: false, error: '未知助手：' + key };
  const s = store.load();
  const range = rangeFor(p, def.defaultPreset);

  let res;
  if (key === 'daily') res = collectDaily(s, range);
  else if (key === 'listing') res = collectListing(s, range, p.projectId);
  else if (key === 'keyword') res = collectKeyword(s, range);
  else if (key === 'inventory') res = collectInventory(s, range);
  else if (key === 'launch') res = collectLaunch(s, range, p.projectId);
  else if (key === 'monitor') res = collectMonitor(s, range, p.projectId);
  else res = collectAds(s, range);

  const summary = key === 'monitor' ? monitorSummary(res.stats, range) : summaryOf(key, res, range);
  const artifacts = res.artifacts || [];

  const emptyText = {
    daily: { title: '这段时间没有巡检成果', hint: '点「执行每日巡检」开始一轮真实采集；或换一个时间范围看看历史记录。' },
    listing: { title: '这个范围没有 Listing 成果', hint: '换一个项目或把时间范围切到「全部时间」；新项目请先填写产品事实。' },
    keyword: { title: '这段时间没有关键词成果', hint: '运行一次 Listing 诊断或用新品关键词调研建词库后再回来。' },
    inventory: { title: '还没有库存类成果', hint: '库存报表与销售报表未导入，暂时不会有备货成果。导入后这里会按时间列出每次测算。' },
    ads: { title: '这段时间没有分析成果', hint: '跑一次经营诊断或在「AI 总司令」里让我汇总，成果会自动归档到这里。' },
    launch: { title: '这个新品还没有阶段成果', hint: '先补齐立项信息，或关联已有的选品任务 / Listing 项目，我会把已完成阶段的成果列在这里。' },
    monitor: { title: '这个范围没有监控变化记录', hint: '点「立即执行」采集一次真实数据；首次采集只建立基线，之后的变化才会生成事件。也可以切到「近 7 天」看看历史。' }
  }[key];

  return {
    ok: true,
    agent: { key: key, name: def.name, role: def.role, view: def.view, mode: def.mode, askHint: def.askHint },
    summary: { text: summary.text, tone: summary.tone, facts: summary.facts,
      basis: '依据：' + def.sourceLabel + ' · 统计范围 ' + range.label },
    range: range,
    presets: PRESETS,
    projects: (def.mode === 'project' ? (res.options || [{ id: '', name: '全部项目' }]) : null),
    projectId: p.projectId && (res.options || []).some(function (o) { return o.id === p.projectId; }) ? p.projectId : '',
    project: res.project || null,
    artifacts: artifacts,
    count: artifacts.length,
    empty: emptyText,
    missing: res.missing || null,
    note: '成果只统计已落库的真实记录；未接入的数据源不会用估算值填充。'
  };
}

module.exports = { brief: brief, AGENTS: AGENTS, PRESETS: PRESETS, rangeFor: rangeFor };
