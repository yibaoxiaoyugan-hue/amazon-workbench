/* 演示账号「活动数据」补齐（仅在 demo 空间执行，全部标注演示来源）
 *
 * 由 server.js initDemo 在 demo-seed.seedDemo 落库之后调用：
 *   store.runScope('demo', () => require('./demo-activity').fill())
 *
 * 覆盖此前演示账号里空着的业务活动：竞品监控快照/事件/通知/运行记录、
 * 关键词监控的广告历史/预警/待办/操作/复盘/日志/覆盖率、
 * 广告优化师的建议与复盘、AI 日志（Agent 任务 / 应用运行 / 模型调用）、
 * 自动化任务、办公消息。所有写入都带 source:'演示数据' 或 demo:true，
 * 不冒充真实采集；且每次重建演示空间时都会先被 resetDemoData 清空后重放。
 */
'use strict';
const store = require('./store');
const U = require('./util');

function arr(x) { return Array.isArray(x) ? x : []; }
function iso(msAgo) { return new Date(Date.now() - msAgo).toISOString(); }
function dayStr(msAgo) { return iso(msAgo).slice(0, 10); }
const DAY = 86400000;
const HOUR = 3600000;

function fill() {
  if (store.currentScope() !== 'demo') return { ok: false, error: '仅演示空间可用' };
  const out = {};
  try { out.monitor = require('./monitor-center').seedDemoActivity(); } catch (e) { out.monitor = { ok: false, error: e.message }; }
  try { out.diagnosis = seedDiagnosis(); } catch (e) { out.diagnosis = { ok: false, error: e.message }; }
  try { out.keyword = seedKeyword(); } catch (e) { out.keyword = { ok: false, error: e.message }; }
  try { out.ads = seedAds(); } catch (e) { out.ads = { ok: false, error: e.message }; }
  try { out.aiLogs = seedAiLogs(); } catch (e) { out.aiLogs = { ok: false, error: e.message }; }
  try { out.automations = seedAutomations(); } catch (e) { out.automations = { ok: false, error: e.message }; }
  try { out.office = seedOffice(); } catch (e) { out.office = { ok: false, error: e.message }; }
  return out;
}

/* ---------------- 关键词监控 ---------------- */
function seedKeyword() {
  const s = store.load();
  const pid = 'kwp_demo_okker';
  const kws = arr(s.kwKeywords).filter(function (k) { return k.productId === pid; });
  if (!kws.length) return { ok: false, error: '演示关键词不存在' };
  const nowIso = iso(0);

  /* 1) 今天的排名：一个核心词排名下滑（触发「单日排名下降」预警），另一个继续改善 */
  const today = U.today();
  const hasToday = arr(s.kwRankHistory).some(function (r) { return r.date === today && r.kind !== 'batch'; });
  if (!hasToday) {
    kws.forEach(function (kw, i) {
      const hist = arr(s.kwRankHistory).filter(function (r) { return r.keywordId === kw.id && r.kind !== 'batch'; })
        .sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
      const last = hist.length ? hist[hist.length - 1] : null;
      const prevOrganic = last && last.organic !== null ? Number(last.organic) : (12 + i * 5);
      const organic = i === 0 ? prevOrganic + 8 : Math.max(1, prevOrganic - 1);
      s.kwRankHistory.push({ id: 'kwrh_demo_today_' + i, keywordId: kw.id, term: kw.keyword, asin: kw.asin,
        site: kw.site, date: today, kind: 'daily', organic: organic, ad: null,
        at: nowIso, collectedAt: nowIso, source: '演示数据', demo: true });
    });
  }

  /* 2) 投放词/搜索词的广告历史：近 14 天 × 3 个投放词 */
  const KW = require('./keyword-center');
  const adsRows = [];
  kws.forEach(function (kw, ki) {
    const baseImpr = [2600, 1900, 1400][ki] || 1500;
    const basePos = [2, 4, 6][ki] || 4;
    for (let d = 13; d >= 0; d--) {
      const imp = Math.round(baseImpr * (0.85 + ((d + ki) % 4) * 0.07));
      const clicks = Math.max(1, Math.round(imp * (0.012 + ki * 0.002)));
      const cpc = Math.round((0.52 + ki * 0.08 + (d % 3) * 0.03) * 100) / 100;
      const orders = Math.max(0, Math.round(clicks * 0.09));
      const spend = Math.round(clicks * cpc * 100) / 100;
      const sales = Math.round(orders * 39.99 * 100) / 100;
      adsRows.push({
        productId: pid, asin: kw.asin, site: kw.site, shop: kw.shop || 'OKKER 官方店',
        keywordId: kw.id, keyword: kw.keyword, keywordZh: kw.keywordZh || '',
        searchTerm: '', matchType: 'exact', campaign: 'OKKER 手动精准 · 演示',
        adgroup: '核心词 · 演示', adPos: Math.max(1, basePos + ((d + ki) % 2)),
        impressions: imp, clicks: clicks, orders: orders, sales: sales, spend: spend,
        cpc: cpc, bid: Math.round((0.6 + ki * 0.1) * 100) / 100,
        date: dayStr(d * DAY), source: '演示数据'
      });
      /* 搜索词报告：部分流量来自长尾搜索词 */
      if (d >= 9) {
        const term = (kw.keyword.split(' ')[0] || 'charger') + ' ' + ['fast', 'compact', 'travel'][ki % 3] + ' ' + ['charger', 'adapter', 'plug'][d % 3];
        const tClicks = Math.max(0, Math.round(clicks * 0.35));
        adsRows.push({
          productId: pid, asin: kw.asin, site: kw.site, shop: kw.shop || 'OKKER 官方店',
          keywordId: kw.id, keyword: '', searchTerm: term, matchType: 'auto',
          campaign: 'OKKER 自动广告 · 演示', adgroup: '自动发现 · 演示', adPos: null,
          impressions: Math.round(imp * 0.4), clicks: tClicks, orders: Math.round(tClicks * 0.06),
          sales: Math.round(tClicks * 0.06 * 39.99 * 100) / 100,
          spend: Math.round(tClicks * cpc * 0.9 * 100) / 100, cpc: cpc, bid: 0.5,
          date: dayStr(d * DAY), source: '演示数据'
        });
      }
    }
  });
  if (!arr(s.kwAdsHistory).length) {
    store.save(s);
    KW.saveAdsRows(adsRows);
  }

  /* 3) 预警：基于刚写入的今日排名做规则检测 */
  const s2 = store.load();
  const KWX = require('./keyword-center');
  const alerts = KWX.detectAlerts(s2, pid, {});
  /* 额外补一条广告侧预警（ACoS 超标），让「预警」页两类都有 */
  if (!alerts.some(function (a) { return a.kind === 'ads'; })) {
    const kw0 = kws[0];
    alerts.push({
      id: 'kwa_demo_acos', keywordId: kw0.id, productId: pid, asin: kw0.asin, keyword: kw0.keyword,
      kind: 'ads', ruleKey: 'acos_over', ruleName: 'ACoS 超标',
      text: '「' + kw0.keyword + '」近 7 天 ACoS 高于目标 20%（演示数据）',
      severity: 'mid', date: today, state: '待处理', at: nowIso, demo: true
    });
  }
  alerts.forEach(function (a) { a.demo = true; a.source = '演示数据'; });
  if (alerts.length) KWX.saveAlerts(alerts);

  /* 4) 运营操作 + 复盘（走 createOp 自动生成观察任务） */
  const s3 = store.load();
  if (!arr(s3.kwOps).length) {
    const KApi = require('./keyword-api');
    KApi.opCreate({ productId: pid, scope: 'product', at: iso(6 * DAY), operator: '王磊',
      type: 'listing_title', before: 'OKKER 65W USB C Charger, 3-Port GaN', after: 'OKKER 65W USB C Charger, 3-Port GaN Fast Charging Plug',
      reason: '标题前 80 字符补充核心词「Fast Charging Plug」', expect: '核心词自然排名进入前 10', reviewDays: 7, remark: '演示数据' });
    KApi.opCreate({ productId: pid, scope: 'keyword', keywordIds: [kws[0].id], at: iso(2 * DAY), operator: '王磊',
      type: 'ads_bid', before: '竞价 $0.60', after: '竞价 $0.48', reason: 'ACoS 偏高，先降核心词竞价观察 7 天',
      expect: 'CPC 下降、ACoS 回落到 25% 以内', reviewDays: 7, remark: '演示数据' });
  }

  /* 5) 待办：由预警与操作复盘派生 */
  const s4 = store.load();
  if (!arr(s4.kwTodos).length) {
    const KApi2 = require('./keyword-api');
    KApi2.todoSave({ productId: pid, keywordId: kws[0].id, title: '核查「' + kws[0].keyword + '」排名下滑原因',
      type: 'seo', priority: 'high', source: '排名下降预警', owner: '王磊', dueAt: iso(-1 * DAY), status: '待处理', note: '演示数据' });
    KApi2.todoSave({ productId: pid, keywordId: kws[1] ? kws[1].id : kws[0].id, title: '复盘标题优化后 7 天排名变化',
      type: 'review', priority: 'mid', source: '运营操作复盘', owner: '张敏', dueAt: iso(2 * DAY), status: '处理中', note: '演示数据' });
  }

  /* 6) 采集日志 */
  const s5 = store.load();
  s5.kwAgentLogs = arr(s5.kwAgentLogs);
  if (!s5.kwAgentLogs.length) {
    s5.kwAgentLogs.push({ id: 'kwl_demo_1', at: iso(1 * DAY), tool: 'get_asin_keywords',
      params: { asin: 'B0OKKER001', country: 'US' }, ok: true, credits: 2, ms: 840, error: null,
      asin: 'B0OKKER001', source: '演示数据', demo: true });
    s5.kwAgentLogs.push({ id: 'kwl_demo_2', at: iso(2 * DAY), tool: 'get_asin_keywords',
      params: { asin: 'B0OKKER001', country: 'US' }, ok: true, credits: 2, ms: 790, error: null,
      asin: 'B0OKKER001', source: '演示数据', demo: true });
  }

  /* 7) Listing 覆盖（基于当前演示 Listing 文案的标题/五点） */
  const s6 = store.load();
  s6.kwListingCoverage = arr(s6.kwListingCoverage);
  if (!s6.kwListingCoverage.length) {
    const copy = arr(s6.listingGenCopies)[0];
    const title = (copy && copy.contents && copy.contents.title) || 'OKKER 65W USB C Charger, 3-Port GaN Fast Charging Plug';
    const bullets = arr(copy && copy.contents && copy.contents.bullets).join(' ');
    kws.forEach(function (kw, i) {
      const t = String(kw.keyword || '').toLowerCase();
      const inTitle = title.toLowerCase().indexOf(t) >= 0;
      const inPoints = bullets.toLowerCase().indexOf(t) >= 0;
      s6.kwListingCoverage.push({
        id: 'kwlc_demo_' + (i + 1), keywordId: kw.id, productId: pid, asin: kw.asin,
        title: inTitle, points: inPoints, desc: null, searchTerms: null,
        suggestion: inTitle ? (inPoints ? '保持' : '评估五点补充') : '标题与五点均未覆盖，建议补充',
        checkedAt: nowIso, snapshotId: 'snap_B0OKKER001',
        dataStatus: { title: 'verified', points: 'verified', desc: 'unavailable', searchTerms: 'unavailable' }, demo: true
      });
    });
  }
  store.save(s6);
  return { ok: true, adsRows: adsRows.length, alerts: alerts.length };
}

/* ---------------- 广告优化师：建议 + 复盘 ---------------- */
function seedAds() {
  const s = store.load();
  s.adsRecs = arr(s.adsRecs);
  s.adsReviews = arr(s.adsReviews);
  s.adsKnowledge = arr(s.adsKnowledge);
  s.adsProjects = arr(s.adsProjects);
  const recs = arr(s.adsRecs);
  if (!recs.length) {
    const baseAt = iso(1 * DAY);
    const rec = function (o) {
      return Object.assign({
        at: baseAt, status: '待审核', before: null, after: null, goal: null, risk: null, rollback: null,
        monitorDays: [1, 3, 7, 14], note: '', sampleOk: true, watchable: false, confidence: 'low',
        evidence: [], logs: [], demo: true, source: '演示数据'
      }, o);
    };
    s.adsRecs.unshift(rec({
      id: 'rec_demo_1', asin: 'B0OKKER001', productName: 'OKKER 65W 氮化镓快充插头 3 口 USB-C',
      source: 'ACoS 超标', ruleId: 'AD004', priority: 'P0',
      problem: '近 7 天 ACoS 高于目标 20%（演示值 31.2%）', reason: '核心词 CPC 上涨叠加转化率下降，广告成本占比升高',
      action: 'update_bid', actionLabel: '降低竞价', before: { cpc: 0.46 }, after: { cpc: 0.32 },
      goal: 'CPC 控制在 ¥0.32 以内，ACoS 回落到 20% 附近',
      risk: '日均广告订单下降超过 10% 时复查', rollback: '恢复到竞价 ¥0.46（或原基础竞价）',
      basis: '演示：按当前 ACoS 与目标 ACoS 的比例估算降幅', confidenceNote: '降幅为估算值，建议小幅试探',
      watchable: true, dedupKey: 'demo|B0OKKER001|AD004'
    }));
    s.adsRecs.unshift(rec({
      id: 'rec_demo_2', asin: 'B0OKKER002', productName: 'OKKER 防雷插排 6 位 2 口 USB 3 米',
      source: 'CTR 下降', ruleId: 'AD006', priority: 'P1',
      problem: '近 7 天 CTR 下降（演示值 0.42% → 0.31%）', reason: '主图与竞品同质化，点击吸引力不足',
      action: 'fix_listing', actionLabel: '优化 Listing（主图/价格/评论）',
      before: { ctr: 0.31 }, after: null, goal: 'CTR 回到 0.42% 水平',
      risk: 'Listing 改动后需要重新观察转化，短期内 CVR 可能继续波动', rollback: '保存修改前的文案与主图，必要时恢复',
      watchable: false, dedupKey: 'demo|B0OKKER002|AD006'
    }));
    s.adsRecs.unshift(rec({
      id: 'rec_demo_3', asin: 'B0OKKER007', productName: 'OKKER 30W 快充插头 2 口 USB-C',
      source: '正向复盘', ruleId: 'AD010', priority: 'P2',
      problem: '近 7 天 ACoS 控制良好（演示值 18.4%），订单稳定增长', reason: '精准词投放结构稳定，转化率高于类目均值',
      action: 'update_budget', actionLabel: '考虑扩大投放（正向复盘）', before: { acos: 0.184 }, after: null,
      goal: '在 ACOS 可控前提下放量', risk: '放量后 ACOS 可能升高，需监控边际效率', rollback: '恢复到原预算',
      watchable: true, dedupKey: 'demo|B0OKKER007|AD010'
    }));
  }

  /* 复盘：给演示广告项目补一条已完成复盘（已确认进知识库） */
  const reviews = arr(s.adsReviews);
  if (!reviews.length) {
    const proj = arr(s.adsProjects)[0];
    if (proj) {
      const fields = {
        background: '针对 ' + (proj.productName || proj.asin) + ' 的' + proj.type + '优化，执行 1 条任务。',
        problem: 'ACoS 高于目标，核心词 CPC 偏高。',
        cause: '核心词竞价过高，长尾词花费无转化。',
        action: '核心词竞价由 ¥0.46 下调到 ¥0.38，观察 14 天。',
        effect: 'CPC 下降，订单基本稳定（演示数据）。',
        external: '同期无大型促销，竞品价格稳定。',
        verdict: '验证有效',
        reusable: '核心词 ACoS 超目标且转化稳定时，优先小幅下调竞价 10%–15%，不要一次降到位。',
        scope: '美国站 / 充电插头 / 成熟期链接',
        caution: '新品期与清库存期不适用；下调后需盯住日均订单。'
      };
      const rv = {
        id: 'rev_demo_1', projectId: proj.id, code: proj.code, name: proj.name, asin: proj.asin,
        site: proj.site || 'US', type: proj.type, fields: fields, verdict: 'effective', verdictLabel: '验证有效',
        tags: { ruleIds: ['AD004'], action: proj.type, site: proj.site || 'US', category: '充电插头', stage: '成长期' },
        outcome: { cpc: { before: 0.46, after: 0.38 }, note: '演示数据' },
        confirmed: true, confirmedAt: iso(0), createdAt: iso(1 * DAY), updatedAt: iso(0),
        source: '演示数据', demo: true
      };
      s.adsReviews.unshift(rv);
      s.adsKnowledge = arr(s.adsKnowledge);
      s.adsKnowledge.unshift({
        id: 'kb_demo_1', reviewId: rv.id, projectId: proj.id, code: proj.code,
        title: proj.name + ' · 验证有效', verdict: 'effective', verdictLabel: '验证有效',
        tags: rv.tags, summary: fields.cause + '｜' + fields.effect, experience: fields.reusable,
        caution: fields.caution, scope: fields.scope, outcome: rv.outcome, at: iso(0), demo: true
      });
      if (proj.status !== '已完成') { proj.status = '已完成'; proj.reviewId = rv.id; proj.updatedAt = iso(0); }
    }
  }
  store.save(s);
  return { ok: true, recs: arr(s.adsRecs).length, reviews: arr(s.adsReviews).length };
}

/* ---------------- AI 日志：Agent 任务 / 应用运行 / 模型调用 ---------------- */
function seedAiLogs() {
  const s = store.load();
  const now = Date.now();
  const mkSteps = function (n) {
    const out = [];
    for (let i = 0; i < n; i++) out.push({ name: '步骤 ' + (i + 1), ok: true, durationMs: 800 + i * 350 });
    return out;
  };
  if (!arr(s.agentTasks).length) {
    s.agentTasks = [
      { id: 'task_demo_1', agentId: 'chief', agentKey: 'chief', title: '生成今日经营日报',
        question: '汇总今天的巡检结果、竞品变化和风险待办，给我一份 5 条以内的经营日报。',
        status: 'done', steps: mkSteps(3), createdAt: iso(2 * HOUR), updatedAt: iso(2 * HOUR - 60000),
        actor: '王磊', tokens: 1860, demo: true, source: '演示数据' },
      { id: 'task_demo_2', agentId: 'competitor-monitor', agentKey: 'competitor-monitor',
        title: '分析竞品降价影响', question: '竞品A 降价到 36.99 美元，对我们 65W 快充插头的转化率有何影响？',
        status: 'done', steps: mkSteps(4), createdAt: iso(1 * DAY), updatedAt: iso(1 * DAY - 90000),
        actor: '张敏', tokens: 2450, demo: true, source: '演示数据' },
      { id: 'task_demo_3', agentId: 'keyword-monitor', agentKey: 'keyword-monitor',
        title: '核心关键词排名下滑排查', question: '为什么 gan charger 的自然排名从 12 掉到 20？',
        status: 'done', steps: mkSteps(2), createdAt: iso(2 * DAY), updatedAt: iso(2 * DAY - 45000),
        actor: '王磊', tokens: 1240, demo: true, source: '演示数据' },
      { id: 'task_demo_4', agentId: 'ads', agentKey: 'ads', title: '广告优化建议复核',
        question: '把当前待审核的广告优化建议按优先级列出来，并说明风险。',
        status: 'awaiting_approval', steps: mkSteps(2), createdAt: iso(4 * HOUR), updatedAt: iso(4 * HOUR - 30000),
        actor: '李想', tokens: 980, demo: true, source: '演示数据' }
    ];
  }

  if (!arr(s.appCenterRuns).length) {
    let apps = [];
    try { apps = require('./app-registry').all().filter(function (a) { return a.status === 'active' && !a.planned; }); } catch (e) { apps = []; }
    const pick = function (i) { return apps[i] || { id: 'b.business.overview', name: '经营概览', type: 'utility' }; };
    const list = [];
    const defs = [
      { i: 0, msAgo: 3 * HOUR, st: 'done', summary: '读取经营概览：今日巡检与风险待办汇总完成', ms: 1240, actor: '王磊', credits: 0 },
      { i: 3, msAgo: 1 * DAY + 2 * HOUR, st: 'done', summary: '输出 Listing 诊断发现 2 条 P1 建议', ms: 2680, actor: '张敏', credits: 0 },
      { i: 6, msAgo: 2 * DAY + 5 * HOUR, st: 'done', summary: '关键词调研结果已归档', ms: 4120, actor: '王磊', credits: 4 },
      { i: 9, msAgo: 3 * DAY, st: 'failed', summary: '模型未配置，无法生成文本', ms: 320, actor: '李想', credits: 0 }
    ];
    defs.forEach(function (d, k) {
      const app = pick(d.i);
      list.push({ id: 'run_demo_' + (k + 1), appId: app.id, appName: app.name, appType: app.type || 'skill',
        status: d.st, ok: d.st === 'done', startedAt: iso(d.msAgo), finishedAt: iso(d.msAgo - d.ms),
        at: iso(d.msAgo - d.ms), durationMs: d.ms, actor: d.actor, summary: d.summary, credits: d.credits,
        error: d.st === 'failed' ? '未配置可用文本模型' : null, demo: true, source: '演示数据' });
    });
    s.appCenterRuns = list;
  }

  if (!arr(s.connectorUsageLogs).length) {
    s.connectorUsageLogs = [
      { id: 'cus_demo_1', at: iso(2 * HOUR), type: 'model', refId: 'llm:deepseek', kind: 'agent', ok: true,
        usage: { prompt_tokens: 1280, completion_tokens: 580, total_tokens: 1860 }, tokens: 1860,
        provider: 'deepseek', model: 'deepseek-chat', actor: '王磊', agentId: 'chief', source: '经营日报',
        durationMs: 3400, error: '', demo: true },
      { id: 'cus_demo_2', at: iso(1 * DAY), type: 'model', refId: 'llm:deepseek', kind: 'agent', ok: true,
        usage: { prompt_tokens: 1900, completion_tokens: 550, total_tokens: 2450 }, tokens: 2450,
        provider: 'deepseek', model: 'deepseek-chat', actor: '张敏', agentId: 'competitor-monitor', source: '竞品分析',
        durationMs: 4200, error: '', demo: true },
      { id: 'cus_demo_3', at: iso(3 * DAY), type: 'model', refId: 'llm:deepseek', kind: 'agent', ok: false,
        usage: null, tokens: 0, provider: 'deepseek', model: 'deepseek-chat', actor: '李想', agentId: 'listing', source: 'Listing 文案',
        durationMs: 150, error: '未配置 API Key', demo: true }
    ];
  }

  /* 工作日志里 AI 中心的来源（agent-hub 的 logs 由 appCenterRuns 等合并，无需额外写） */
  store.save(s);
  return { ok: true, agentTasks: arr(s.agentTasks).length, appCenterRuns: arr(s.appCenterRuns).length,
    connectorUsageLogs: arr(s.connectorUsageLogs).length };
}

/* ---------------- 自动化任务 ---------------- */
function seedAutomations() {
  const s = store.load();
  if (arr(s.automations).length) return { ok: true, skipped: true };
  const nowIso = iso(0);
  const today = U.today();
  s.automations = [
    {
      id: 'auto_demo_1', kind: 'report', name: '每日经营日报（09:00）', agentKey: 'chief', question: '',
      channel: '', target: '', schedule: { freq: 'weekday', hour: 9, minute: 0, weekday: 1 },
      enabled: true, createdAt: iso(10 * DAY), updatedAt: iso(1 * DAY), demo: true,
      runs: [{ at: iso(1 * DAY), day: dayStr(1 * DAY), slot: 'auto', ok: false, ms: 120,
        summary: '', error: '尚未配置推送渠道（演示：结构已就绪，连上飞书/钉钉后才会真正推送）',
        pushed: false, pushError: null }],
      lastRun: { at: iso(1 * DAY), ok: false, error: '尚未配置推送渠道' }
    },
    {
      id: 'auto_demo_2', kind: 'agentAsk', name: '每周竞品变化解读', agentKey: 'competitor-monitor',
      question: '本周竞品有哪些价格、促销和 Listing 变化？需要我处理哪些？',
      channel: '', target: '', schedule: { freq: 'weekly', hour: 10, minute: 30, weekday: 1 },
      enabled: true, createdAt: iso(8 * DAY), updatedAt: iso(2 * DAY), demo: true,
      runs: [{ at: iso(2 * DAY), day: dayStr(2 * DAY), slot: 'auto', ok: true, ms: 2600,
        summary: '竞品A 降价并追加 10% Coupon，建议复核自家 65W 充电器到手价。', pushed: false, pushError: null }],
      lastRun: { at: iso(2 * DAY), ok: true, summary: '竞品A 降价并追加 10% Coupon' }
    }
  ];
  s.meta = s.meta || {};
  s.meta.demoSeededAt = nowIso;
  store.save(s);
  return { ok: true, automations: s.automations.length };
}

/* ---------------- 办公消息（站内推送记录，演示） ---------------- */
function seedOffice() {
  const s = store.load();
  if (arr(s.officeMessages).length) return { ok: true, skipped: true };
  s.officeMessages = [
    { id: 'omsg_demo_1', at: iso(3 * HOUR), channel: 'inapp', direction: 'out', to: '演示账号',
      title: '竞品监控提醒', body: '竞品A 降价并新增 10% Coupon，请复核自家价格策略。（演示数据）',
      status: '已送达', ok: true, demo: true },
    { id: 'omsg_demo_2', at: iso(1 * DAY), channel: 'feishu', direction: 'out', to: '竞品监控群',
      title: '竞品变化提醒', body: '竞品B 标题更新且评分由 4.5 降至 4.1。（演示数据）',
      status: '待推送（未连接飞书）', ok: false, error: '渠道未连接', demo: true }
  ];
  store.save(s);
  return { ok: true, officeMessages: s.officeMessages.length };
}

/* ---------------- AI Listing 诊断任务（演示） ---------------- */
function seedDiagnosis() {
  const s = store.load();
  s.listingDiagnosisTasks = arr(s.listingDiagnosisTasks);
  s.listingDiagnosisFindings = arr(s.listingDiagnosisFindings);
  if (s.listingDiagnosisTasks.length) return { ok: true, skipped: true };
  const taskId = 'diag_demo_okker';
  s.listingDiagnosisTasks.push({
    id: taskId, asin: 'B0OKKER001', site: 'US', mode: 'demo',
    createdAt: iso(2 * DAY), updatedAt: iso(2 * DAY),
    source: '演示数据', demo: true,
    funnel: { pattern: '点击率偏低 · 转化尚可', sessions: 830, orders: 26, cvr: 0.031, note: '演示数据，非真实业务报表' },
    findings: ['f_demo_1', 'f_demo_2', 'f_demo_3'],
    nineChapters: [], sources: ['演示数据']
  });
  const findings = [
    { id: 'f_demo_1', taskId: taskId, asin: 'B0OKKER001', data: {
      issue_type: '主图信息层级不足', severity: 'P1',
      evidence: ['主图首屏未体现 65W 功率与 3 口卖点（演示数据）'],
      source: '演示数据', confidence: 'medium',
      recommendation: '主图左上角标注 65W GaN，右下角展示 3 口同时充电场景',
      review_status: '待处理' } },
    { id: 'f_demo_2', taskId: taskId, asin: 'B0OKKER001', data: {
      issue_type: '五点描述缺少兼容机型清单', severity: 'P2',
      evidence: ['五点第 5 条只写了 Wide Compatibility，未列出具体机型（演示数据）'],
      source: '演示数据', confidence: 'medium',
      recommendation: '在第 5 条补充 iPhone 15/16、MacBook Air、Samsung S24 等高频检索机型',
      review_status: '待处理' } },
    { id: 'f_demo_3', taskId: taskId, asin: 'B0OKKER001', data: {
      issue_type: '标题核心词顺序可优化', severity: 'P2',
      evidence: ['标题前 80 字符内「Charger」出现较晚（演示数据）'],
      source: '演示数据', confidence: 'low',
      recommendation: '将「USB C Charger 65W」前置，保留品牌词 OKKER',
      review_status: '待处理' } }
  ];
  findings.forEach(function (f) { s.listingDiagnosisFindings.push(f); });
  store.save(s);
  return { ok: true, tasks: s.listingDiagnosisTasks.length, findings: s.listingDiagnosisFindings.length };
}

module.exports = { fill };
