/* 全局 AI 运营助手：自然语言 → 调用工作台已有业务查询（真实数据），不额外花积分、不编造事实。 */
'use strict';
const store = require('./store');
const home = require('./home');
const U = require('./util');

function arr(x) { return Array.isArray(x) ? x : []; }
function n(x) { return (x === null || x === undefined || x === '' || isNaN(Number(x))) ? null : Number(x); }
function dateOf(x) { return x ? String(x).slice(0, 10) : '—'; }
function pct(x) { return x === null ? '—' : (x * 100).toFixed(1) + '%'; }

const SUGGESTIONS = [
  '帮我总结今天的运营情况',
  '为什么昨天销量下降了？',
  '帮我检查所有商品的广告表现',
  '哪些产品需要补货？',
  '最近竞品的促销策略有什么变化？',
  '生成今日运营周报',
  '哪些待办最优先？'
];

function answer(text, evidence, source, view, followups) {
  return { ok: true, answer: text, evidence: evidence || [], source: source || '工作台真实数据', view: view || null,
    followups: followups || [], note: '回答只使用工作台已落库的真实数据；未接入的数据源会明确说明，不做估算。' };
}

function noSourceAnswer(label, reason, view, followups) {
  return answer('当前无法回答「' + label + '」：工作台尚未接入对应的真实数据源。' + reason +
    ' 我不会用演示数据或估算值代替真实经营数据。', [], '数据源检查', view, followups);
}

function ask(question) {
  const q = String(question || '').trim();
  if (!q) return { ok: false, error: '请输入运营需求' };
  const s = store.load();
  const o = home.overview();

  /* 今日简报 / 总结 */
  if (/总结|简报|今天|今天怎么样|运营情况|日报/.test(q)) {
    const b = o.brief;
    const text = b.items.map(function (it) { return '【' + it.title + '】' + it.what + ' ' + it.next; }).join('\n');
    return answer('今日运营情况（' + o.date + '）：\n' + text,
      b.items.map(function (it) { return it.title + '：' + it.what; }), '首页 AI 简报 / 各业务模块真实记录', 'home',
      ['哪些待办最优先？', '最近竞品的促销策略有什么变化？']);
  }

  /* 销量下降 / 原因 */
  if (/销量|销售|下降|下跌|为什么.*低|变差/.test(q)) {
    const task = arr(s.listingDiagnosisTasks)[0];
    const ev = (task && task.mcpEvidence) || {};
    const trend = ev.infoTrends || {};
    const rows = arr(trend.rows);
    const priceChange = trend.priceChangePct;
    const traffic = ev.trafficTrends || {};
    const adsMix = traffic.adRatio;
    const compChanges = arr(s.competitorHistory).filter(function (h) {
      return h.type === 'price' && Date.now() - new Date(h.collectedAt).getTime() <= 7 * 86400000;
    }).slice(0, 3);
    const lines = [];
    const evidence = [];
    lines.push('后台销售额与日订单数据未接入，我无法确认销量是否真的下降、下降多少。以下是工作台已落库的、可能与销量相关的真实事实：');
    if (rows.length > 1) {
      lines.push('· 价格历史：' + dateOf(rows[0].date) + ' ' + rows[0].price + ' → ' + dateOf(rows[rows.length - 1].date) + ' ' +
        rows[rows.length - 1].price + (priceChange !== null && priceChange !== undefined ? '（区间 ' + pct(priceChange) + '）' : '') + '。');
      evidence.push('价格历史 ' + rows.length + ' 天，来源 get_asin_info_trends');
    }
    if (adsMix !== null && adsMix !== undefined) lines.push('· 流量结构：广告流量占比 ' + pct(adsMix) + '（流量口径，不是广告花费）。');
    if (compChanges.length) {
      lines.push('· 竞品近 7 天价格采集：' + compChanges.map(function (h) { return h.asin + ' ' + dateOf(h.date) + ' ' + ((h.data || {}).price || '—'); }).join('；') + '。');
      evidence.push('竞品价格历史 ' + compChanges.length + ' 条，来源 xydc-mcp');
    }
    lines.push('这些只是相关性线索，不是销量下降的确定原因。请导入销售报表后再做归因。');
    return answer(lines.join('\n'), evidence, '诊断任务 MCP 证据 + 竞品历史', 'diagnosis',
      ['最近竞品的促销策略有什么变化？', '帮我检查所有商品的广告表现']);
  }

  /* 广告表现 */
  if (/广告|ACOS|TACOS|花费|曝光|CTR/.test(q)) {
    return noSourceAnswer('广告表现检查', '西柚 MCP 当前工具能力不含广告花费、曝光量、广告订单字段；首页 ACOS / TACOS / CTR 均标注「未接入」。请到数据中心导入 SP/SB/SD 广告报表后再分析。',
      'ads', ['为什么昨天销量下降了？', '哪些产品需要补货？']);
  }

  /* 补货 / 库存 */
  if (/补货|库存|可售天数|缺货|断货/.test(q)) {
    const products = arr(s.products);
    return answer('当前无法计算补货需求：库存报表未接入，工作台没有真实可用库存量与在途数据，因此不会输出「可售天数」或「缺货风险」数字。\n' +
      '已录入监控商品 ' + products.length + ' 个（' + products.slice(0, 5).map(function (p) { return p.asin + '/' + p.site; }).join('、') + (products.length > 5 ? ' 等' : '') + '），可在 Listing 巡检中查看状态，但这些不是库存数据。',
      products.map(function (p) { return p.asin + '/' + p.site + '：监控中'; }), '商品管理（真实录入）+ 数据源检查', 'data',
      ['帮我检查所有商品的广告表现', '哪些待办最优先？']);
  }

  /* 竞品促销 */
  if (/竞品|对手|促销策略|调价/.test(q)) {
    const groups = arr(s.competitorGroups);
    const hist = arr(s.competitorHistory);
    const recent = hist.filter(function (h) { return Date.now() - new Date(h.collectedAt).getTime() <= 7 * 86400000; });
    const byType = {};
    recent.forEach(function (h) { byType[h.type] = (byType[h.type] || 0) + 1; });
    const typeName = { price: '价格', bsr: 'BSR', ratings: '评分数', traffic: '流量', order: '订单' };
    const lines = ['竞品对标组 ' + groups.length + ' 个；近 7 天真实采集到 ' + recent.length + ' 条变化记录。'];
    Object.keys(byType).forEach(function (k) { lines.push('· ' + (typeName[k] || k) + '：' + byType[k] + ' 条'); });
    if (!recent.length) lines.push('近 7 天无新增采集，历史记录共 ' + hist.length + ' 条。');
    lines.push('促销字段（Coupon / Deal）的历史变化来自价格分布字段；独立促销价格字段未提供，不做金额推断。');
    return answer(lines.join('\n'), recent.slice(0, 5).map(function (h) {
      return h.asin + ' ' + h.type + ' ' + dateOf(h.date);
    }), '竞品对标中心 / 西柚 MCP', 'competitor', ['为什么昨天销量下降了？', '哪些待办最优先？']);
  }

  /* 周报 / 周总结 */
  if (/周报|周总结|本周|上周/.test(q)) {
    const b = o.brief;
    const t = o.todos;
    const text = '运营周报（数据截至 ' + o.date + '）\n' +
      '一、本周已完成：' + o.automation.summary.doneToday + ' 项今日执行记录（近 7 天记录见自动化动态）。\n' +
      '二、发现与待办：' + t.list.length + ' 条待办，其中 P1 ' + t.list.filter(function (x) { return x.priority === 'P1'; }).length + ' 条。\n' +
      '三、模块情况：\n' + b.items.map(function (it) { return '· ' + it.title + '：' + it.what; }).join('\n') + '\n' +
      '四、数据边界：销售额 / Sessions / 广告花费 / 利润未接入，周报不估算这些指标。';
    return answer(text, b.items.map(function (it) { return it.title + '：' + it.what; }), '首页聚合 / 各模块真实记录', 'home',
      ['哪些待办最优先？', '帮我总结今天的运营情况']);
  }

  /* 待办优先级 */
  if (/待办|优先|先做|任务|异常/.test(q)) {
    const p1 = o.todos.list.filter(function (t) { return t.priority === 'P1'; });
    const p2 = o.todos.list.filter(function (t) { return t.priority === 'P2'; }).slice(0, 5);
    const lines = ['共 ' + o.todos.list.length + ' 条待办（已按真实异常去重分级）。'];
    if (p1.length) lines.push('P1（立即处理）：\n' + p1.map(function (t) { return '· ' + t.title; }).join('\n'));
    else lines.push('P1：当前无。');
    if (p2.length) lines.push('P2（今日处理）：\n' + p2.map(function (t) { return '· ' + t.title; }).join('\n'));
    return answer(lines.join('\n'), o.todos.list.slice(0, 6).map(function (t) { return t.priority + ' ' + t.title; }), '首页自动待办引擎', 'home',
      ['帮我总结今天的运营情况', '生成今日运营周报']);
  }

  /* 运行任务 / 巡检 */
  if (/运行|执行|巡检|跑一下|自动/.test(q)) {
    return answer('我不会在没有预算确认的情况下擅自调用西柚 MCP（积分有成本）。目前可以立即执行的是「首页数据重新汇总」，它只读取本地真实记录、消耗 0 积分。\n' +
      '如果你要触发真实 MCP 巡检，请先说明目标 ASIN / 站点与积分上限，我会在你确认后再执行。',
      [], '预算与数据源规则', 'home', ['帮我总结今天的运营情况']);
  }

  /* 关键词 */
  if (/关键词|词库|ABA|搜索量/.test(q)) {
    const kr = o.metrics.find(function (m) { return m.id === 'keywordPool'; });
    const missing = o.todos.list.find(function (t) { return t.key === 'keyword:cvr-missing'; });
    return answer('新品关键词调研词库：' + (kr ? kr.display : '0') + ' 词。' +
      (missing ? ' ' + missing.title + '；' : '') +
      ' CVR 与 CTR 的缺失来自原始报文字段能力，不是解析失败；工作台未估算这些字段。',
      o.todos.list.filter(function (t) { return t.module === '关键词分析'; }).map(function (t) { return t.title; }),
      '新品关键词调研 / 西柚 MCP', 'keyword-research', ['帮我总结今天的运营情况']);
  }

  /* 兜底 */
  return answer('我目前能调用的是工作台已有的真实业务查询：经营简报、待办、Listing 巡检与诊断发现、竞品真实变化、关键词词库、数据源状态。\n' +
    '你问的「' + (q.length > 60 ? q.slice(0, 60) + '…' : q) + '」尚未连接到对应业务接口，我不会凭大模型猜测经营数据。你可以试试下面的问题。',
    [], '能力边界检查', 'home', SUGGESTIONS.slice(0, 4));
}

module.exports = { ask, SUGGESTIONS };
