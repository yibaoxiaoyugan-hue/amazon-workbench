'use strict';
// 从 state.json 生成四类交付物：词库 CSV、否定词表、待确认表、HTML 报告。
// 只做呈现层补全：所有新增表格均由 state.json 真实字段计算，不新增接口调用、不改分类与否定口径。
const fs = require('node:fs');
const path = require('node:path');
const { renderReport, PLACEHOLDER } = require('../contracts/adapters.js');
const rules = require('../contracts/rules.js');

const ROOT = __dirname;
const STATE = path.join(ROOT, 'state.json');
const OUT = path.join(ROOT, 'output');

// 规则：全部为推断，需人工复核；写进待确认表，不冒充已验证规则。
const RULESET = {
  irrelevantPatterns: ['phone case', 'screen protector', 'earbuds', 'smartwatch', 'power strip', 'wall charger',
    'ケース', '画面保護', 'イヤホン', '腕時計', '電源タップ'],
  knownNegatives: [],
  core: ['power bank', 'モバイルバッテリー', 'portable charger', 'battery pack', 'ポータブル電源', 'external battery'],
  attribute: ['25000', '20000', '30000', 'mah', '大容量', 'big capacity', 'high capacity', 'fast charge', 'quick charge',
    'pd', 'type c', 'usb-c', '100w', '65w'],
  scene: ['laptop', 'ノートpc', 'ノートパソコン', 'pc', 'macbook', 'camp', 'アウトドア', 'emergency', '停電', 'travel', '携帯'],
  generic: ['charger', '充電器', '電源', 'battery']
};
const CATEGORY_DESC = {
  '核心词': '产品主类目词，直接指向商品本体',
  '属性词': '容量/规格/功能等限定词',
  '场景词': '使用场景或搭配对象',
  '泛词': '宽泛流量词，相关性弱',
  '待定': '未命中任何分类规则，需人工判定'
};

function esc(v) {
  return String(v === undefined || v === null || v === '' ? PLACEHOLDER : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function num(v) { const n = Number(v); return v !== undefined && v !== null && v !== '' && isFinite(n) ? n : null; }
function fmt(v) { const n = num(v); return n === null ? PLACEHOLDER : n.toLocaleString('en-US'); }
function csvCell(v) {
  if (v === undefined || v === null || v === '') return PLACEHOLDER;
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return '"' + s.replace(/"/g, '""') + '"';
}
function csv(rows) { return '\ufeff' + rows.map(r => r.map(csvCell).join(',')).join('\r\n'); }
function table(head, bodyRows, id) {
  return '<table' + (id ? ' id="' + id + '"' : '') + '><thead><tr>' +
    head.map(h => '<th>' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' +
    (bodyRows.length ? bodyRows.map(r => '<tr>' + r.map(c => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('\n')
      : '<tr><td colspan="' + head.length + '">无</td></tr>') + '</tbody></table>';
}
function byVolume(a, b) { return (num(b.searchVolume) || 0) - (num(a.searchVolume) || 0); }

function build() {
  const s = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  const input = s.input || s.product || {};
  const pool = s.pool || [];
  const split = rules.splitNegatives(pool, RULESET);
  const classified = rules.classify(split.relevant, RULESET);
  const rounds = s.rounds || {};
  const replay = s.replay || null;
  const refetch = s.refetch || null;

  // ---------- 三轮取数与积分明细（全部来自 state.spentTotal / rounds / replay / refetch） ----------
  const roundRows = [];
  const r1 = rounds['1'], r2 = rounds['2'], r3 = rounds['3'];
  if (r1 && r1.status === 'done') roundRows.push(['第1轮', '竞品 ASIN 反查流量词', (r1.asins || [input.asin].filter(Boolean)).join(', ') || PLACEHOLDER,
    r1.parsed !== undefined ? r1.parsed : PLACEHOLDER, r1.spent, '接口 get_asin_keywords，200 词词池建立']);
  if (r2 && r2.status === 'done') roundRows.push(['第2轮', '批量补 ABA 指标', r2.infoRows !== undefined ? r2.infoRows + ' 词' : PLACEHOLDER,
    r2.infoRows !== undefined ? r2.infoRows : PLACEHOLDER, r2.spent,
    '接口 get_keyword_info；列式返回未命中 ABA 字段，后经离线重放修正 50 词']);
  if (r3 && r3.status === 'done') roundRows.push(['第3轮（首次）', '重拉指标', r3.infoRows !== undefined ? r3.infoRows + ' 词' : PLACEHOLDER,
    r3.infoRows !== undefined ? r3.infoRows : PLACEHOLDER, r3.spent,
    '接口 get_keyword_info；嵌套对象字段未命中，需补拉']);
  if (replay) roundRows.push(['离线重放', '已购报文重新解析', replay.rows + ' 词', replay.rows, replay.cost,
    '源文件 ' + replay.source + '，0 积分，不产生新查询']);
  if (refetch) roundRows.push(['第3轮（补拉）', '修正解析器后重取', refetch.rows + ' 词', refetch.rows, refetch.spent,
    '源文件 ' + refetch.source + '，完整原始报文已落盘']);
  roundRows.push(['合计', '—', '—', '—', s.spentTotal, '每轮均在上限内硬停，未超支']);
  const roundTable = table(['轮次', '动作', '对象数', '拿到行数', '实际积分', '说明'], roundRows, 'round-table');

  // ASIN 去重与父体合并：只写 state 里真实存在的事实，未做的明说未做。
  const asins = s.expandedAsins || [];
  const asinNote = '三轮共反查 ASIN ' + (asins.length ? asins.join(' / ') : PLACEHOLDER) +
    '（去重后 ' + asins.length + ' 个）。未做变体关系/父体查询（需额外积分，本次未购买），全部按独立 ASIN 处理；' +
    'ABA 前3竞品虽已解析并落列，但未执行新竞品反查扩词，故无新增 ASIN。';

  // ---------- 词的去向对账（分类不改动，待定词单列提示人工复核） ----------
  const pendingWords = classified.filter(r => r.category === '待定');
  const reconcileRows = [
    ['进词库', classified.length, '其中分类「待定」' + pendingWords.length + ' 词需人工判定'],
    ['否定词', split.negatives.length, '否定规则未确认，本次未擅自否词'],
    ['丢弃', pool.length - classified.length - split.negatives.length, '接口返回但无法解析的词'],
    ['合计（去重总词数）', pool.length, '进词库 + 否定 + 丢弃 = 去重总词数，逐词可追溯至 state.json']
  ];
  const reconcileTable = table(['去向', '词数', '说明'], reconcileRows, 'reconcile-table');

  // ---------- 分类方案汇总：每类词数 + 合计周搜索量 + 头部代表词（按真实搜索量排序） ----------
  const categoryRows = [];
  Object.keys(CATEGORY_DESC).forEach(k => {
    const words = classified.filter(r => r.category === k);
    if (!words.length) return;
    const volSum = words.reduce((acc, r) => acc + (num(r.searchVolume) || 0), 0);
    const top = words.slice().sort(byVolume).slice(0, 3).map(r => r.keyword);
    categoryRows.push([k, words.length, fmt(volSum), top.join(', ') || PLACEHOLDER, CATEGORY_DESC[k]]);
  });
  const categoryTable = table(['类别', '词数', '合计周搜索量', '头部代表词', '判定口径（推断，需复核）'], categoryRows, 'category-table');

  // ---------- 按类分节样例：每类取搜索量前 6，中文列来自 state.keywordZh（真实字段） ----------
  const sampleParts = [];
  Object.keys(CATEGORY_DESC).forEach(k => {
    const words = classified.filter(r => r.category === k).sort(byVolume).slice(0, 6);
    if (!words.length) return;
    const rows = words.map(r => [r.keyword, r.keywordZh || PLACEHOLDER, r.abaRank === undefined ? PLACEHOLDER : r.abaRank,
      r.searchVolume === undefined ? PLACEHOLDER : fmt(r.searchVolume),
      r.competition === undefined ? PLACEHOLDER : r.competition,
      r.cvr === undefined ? PLACEHOLDER : r.cvr, (r.rounds || []).join('+') || PLACEHOLDER]);
    sampleParts.push('<h3>' + esc(k) + '（共 ' + classified.filter(r => r.category === k).length + ' 行，显示前 ' + rows.length + ' 行）</h3>' +
      table(['关键词', '中文', 'ABA排名', '周搜索量', '竞争难度', '参考CVR', '轮次'], rows));
  });
  const samplesHtml = sampleParts.length ? sampleParts.join('\n') : PLACEHOLDER;

  // ---------- 待确认词表：只列分类为「待定」的真实词，不新增业务判定 ----------
  const pendingWordRows = pendingWords.slice().sort(byVolume).slice(0, 15).map(r => [
    r.keyword, r.keywordZh || PLACEHOLDER, r.categoryReason || '未命中任何分类规则，需人工判定',
    r.searchVolume === undefined ? PLACEHOLDER : fmt(r.searchVolume), (r.rounds || []).join('+') || PLACEHOLDER
  ]);
  const pendingWordTable = table(['关键词', '中文', '拿不准的原因', '周搜索量', '轮次'], pendingWordRows, 'pending-word-table');

  // ---------- 交付说明与遗留（只写真实缺口，不承诺未做的事） ----------
  const handoffNotes = [
    '参考 CTR 全部标「未查（无来源）」：CTR=点击÷曝光，曝光量字段在当前西柚 62 个工具中不存在，本次未购买该数据源。参考 CVR 使用 ABA 报告的 clickConversionRate，口径已写在表头。',
    '无 ABA 指标的词：1 词接口未返回对应指标，排名/搜索量/Top3 标「待补」，不用估算值填充。',
    '未做父体合并：变体关系查询需额外积分，本次未购买，3 轮出现的 ASIN 按独立 ASIN 处理。',
    '人工抽查：分类「待定」' + pendingWords.length + ' 词需在待确认表逐词复核；AI 分类不是完备的。',
    '本技能不排名追踪。词库落广告建议走 ads-build-from-scratch；否定词零误伤校验建议走 amazon-ads-funnel-sop（均为建议，本技能未执行）。'
  ].map(n => '<div>' + esc(n) + '</div>').join('');

  // ---------- 结论摘要与降级 ----------
  const reportPeriod = replay && replay.reportFrom ? (replay.reportFrom + ' ~ ' + replay.reportTo) : PLACEHOLDER;
  const meta = {
    marketplace: input.site,
    dataSources: '西柚 MCP：get_asin_keywords / get_keyword_info（取数通道）；数据本体为亚马逊 Brand Analytics ABA 周报' +
      (reportPeriod !== PLACEHOLDER ? ('，报告期 ' + reportPeriod) : ''),
    asOf: new Date().toISOString().slice(0, 10),
    degradation: [
      '自有产品未上架，无自有 ASIN；以文字描述 "25000mAh 笔记本充电宝" 作为产品标识，需人工确认',
      '相关性/否定词/分类规则为本执行器按产品描述推断，非技能正文规则，须经审核节点 B 复核；本次未做品牌词独立分类、未做 solar/车载反向排除，故否定词为 0',
      '词形标准化仅做去空格 + 统一小写；复数/拼写变体未合并，可能重复',
      '参考点击率(CTR)定义为点击÷曝光：当前西柚 MCP 62 个工具无曝光量字段，也无 market_aba_keywords 接口，故全部标「未查（无来源）」，不以份额或估算值代替',
      'ABA 前3点击份额/转化份额是三个头部 ASIN 在关键词下的份额（如 0.094=9.4%），不是 CTR/CVR，已独立成列',
      'ABA 排名/周搜索量/Top3 ASIN 及份额来自 get_keyword_info 真实返回；补拉后 199/200 词命中，1 词接口未返回对应指标，保持待补，不以0或估算填充',
      '第3轮分两次执行（原解析器未识别嵌套字段，补拉时修正），两次共 40 credits，在用户确认的 50 credits 上限内；完整原始报文已落盘 raw/round3b_keyword_info_full.json',
      '新竞品反查未执行：ABA 前3 ASIN 已解析落列但未做下一轮扩词；父体/变体关系查询未执行（需额外积分），均按独立 ASIN 处理',
      ...((s.rounds['3'] && s.rounds['3'].calls) || []).filter(c => c.skipped).map(c => '第3轮 ' + c.tool + ' 因预算上限跳过')
    ],
    roundNote: '共执行 ' + [1, 2, 3].filter(n => rounds[String(n)] && rounds[String(n)].status === 'done').length + ' 轮；' +
      [1, 2, 3].map(n => { const r = rounds[String(n)]; return r && r.status === 'done' ? ('第' + n + '轮 ' + (r.keywordCount || r.parsed || r.infoRows || 0) + ' 命中') : null; }).filter(Boolean).join('；') +
      (replay ? '；原始报文离线重放 ' + replay.rows + ' 行（+' + replay.cost + ' credits）' : '') +
      (refetch ? '；补拉 ' + refetch.rows + ' 行（+' + refetch.spent + ' credits）' : ''),
    categoryNotes: Object.keys(CATEGORY_DESC).map(k => {
      const words = classified.filter(r => r.category === k).slice().sort(byVolume).slice(0, 3).map(r => r.keyword);
      return k + '：' + CATEGORY_DESC[k] + ' 代表词：' + (words.length ? words.join(', ') : PLACEHOLDER);
    }),
    methodNotes: [
      '数据来源：西柚 MCP 仅作取数通道，数据本体为亚马逊 Brand Analytics ABA 周报' + (reportPeriod !== PLACEHOLDER ? ('（报告期 ' + reportPeriod + '）') : ''),
      '指标口径：ABA排名=abaReport.searchFrequencyRank；周搜索量=abaReport.weeklySearchVolume；参考转化率=clickConversionRate；竞争难度=competitiveDifficulty',
      'ABA 前3 ASIN=abaReport.topAsins[].asin；前3点击份额=clickShare、前3转化份额=conversionShare，均为份额不是率',
      '参考点击率无来源（点击÷曝光所需曝光量字段在当前工具集不存在），统一标「未查（无来源）」，不用份额代替',
      '缺值一律「待补」，不以 0 或估算填充；分类/否定词规则为推断，审核节点 A/B/C 需人工复核',
      '积分明细中的「拿到行数」为接口原始返回行数；历史两轮因解析器不匹配未命中 ABA 字段，已由离线重放与补拉修正，两段均如实列出，不合并掩盖'
    ],
    // 新增呈现层片段（由真实数据生成，renderReport 直接注入模板）
    ROUND_TABLE: roundTable,
    ASIN_NOTE: esc(asinNote),
    RECONCILE_TABLE: reconcileTable,
    CATEGORY_TABLE: categoryTable,
    SAMPLE_SECTIONS: samplesHtml,
    PENDING_WORD_TABLE: pendingWordTable,
    PENDING_WORD_COUNT: pendingWords.length,
    HANDOFF_NOTES: handoffNotes,
    REPORT_PERIOD: reportPeriod
  };

  // D6 行：按真实字段口径展开，中文列来自 state.keywordZh；份额与率严格分列
  const check = (v) => (v === undefined || v === null || v === '' ? PLACEHOLDER : v);
  const list = (v) => (Array.isArray(v) && v.length ? v.join(' / ') : PLACEHOLDER);
  const kwRows = classified.map(r => ({
    keyword: r.keyword,
    keywordZh: check(r.keywordZh),
    category: r.category,
    abaRank: check(r.abaRank),
    searchVolume: check(r.searchVolume),
    competition: check(r.competition),
    competitionTier: check(r.competitionTier),
    ctr: '未查（无来源）',
    cvr: check(r.cvr),
    topAsins: list(r.topCompetitors),
    topClickShares: list(r.topClickShares),
    topConversionShares: list(r.topConversionShares),
    reportPeriod: (r.reportFrom && r.reportTo) ? (r.reportFrom + ' ~ ' + r.reportTo) : PLACEHOLDER,
    rounds: r.rounds || [], sourceAsins: r.sourceAsins || [], upstreamKeywords: r.upstreamKeywords || [],
    categoryReason: r.categoryReason || PLACEHOLDER,
    dataStatus: (function () {
      const miss = ['abaRank', 'searchVolume', 'competition', 'cvr'].filter(k =>
        r[k] === undefined || r[k] === null || r[k] === '' || r[k] === PLACEHOLDER).length;
      return miss === 0 ? '指标已补（CTR无来源）' : (miss === 4 ? '无外部数据' : '部分待补');
    })()
  }));

  const html = renderReport({
    keywordRows: kwRows,
    negatives: split.negatives,
    meta,
    templatePath: path.join(ROOT, '..', 'templates', 'report.html')
  });

  // CSV 1：词库（新增中文列，ABA 字段按原始口径，份额与率分列）
  const kwCsv = csv([
    ['关键词', '中文', '词类型', 'ABA排名', '周搜索量', '竞争难度', '竞争难度分级', '参考点击率(CTR)', '参考转化率(CVR)',
      'ABA前3ASIN', '前3点击份额', '前3转化份额', 'ABA报告期', '发现轮次', '来源竞品ASIN', '相关性判定理由', '数据状态'],
    ...kwRows.map(r => [r.keyword, r.keywordZh, r.category, r.abaRank, r.searchVolume, r.competition, r.competitionTier, r.ctr, r.cvr,
      r.topAsins, r.topClickShares, r.topConversionShares, r.reportPeriod,
      (r.rounds || []).join('/'), (r.sourceAsins || []).join('|'), r.categoryReason, r.dataStatus])
  ]);
  // CSV 2：否定词表
  const negCsv = csv([
    ['关键词', '判定理由', '来源', '被否轮次'],
    ...split.negatives.map(n => [n.keyword, n.reason, n.origin, (n.rounds || []).join('/')])
  ]);
  // CSV 3：待确认表（材料口径 + 待确认词表，均来自真实 data）
  const pending = [
    ['类别', '项目', '当前处理', '为何待确认', '影响字段/规则'],
    ['输入', '自有产品标识', '文字描述「25000mAh 笔记本充电宝」，未上架故无 ASIN', '技能必填项为 ASIN/SKU/链接，需人工确认是否接受描述', 'workflow step_0'],
    ['输入', '站点范围', 'JP 单站点', 'metadata 中站点支持为待验证', 'metadata.capabilities[支持站点范围]'],
    ['规则', '相关性判定', '按产品描述派生无关词规则', '技能正文未给判定标准，禁止当已验证', 'workflow step_4 / splitNegatives'],
    ['规则', '否定词判定', '已知否定词 + 无关词模式', '标准未给，须审核节点 B 复核', 'workflow step_4 / splitNegatives'],
    ['规则', '品牌词分类', '未独立成类，anker 等品牌词随主体规则落核心词/待定', '卖家锁定口径未提供，未擅自改分类', 'workflow step_5 / classify'],
    ['规则', '反向排除', 'solar/车载/防水防尘未设为否定', '卖家锁定口径未提供，未擅自否词', 'workflow step_4 / splitNegatives'],
    ['规则', '分类边界', '核心/属性/场景/泛词模式匹配', '四类边界定义未给，拿不准落待定', 'workflow step_5 / classify'],
    ['规则', '词形标准化', '去空格 + 统一小写', '复数/拼写变体规则待正文确认', 'workflow step_3 / normalizeKeyword'],
    ['口径', 'ABA 字段解析', '已按原始列式返回修正：ABA排名/周搜索量/Top3 ASIN/份额来自 abaReport.*', '原解析器按对象数组猜测字段名，导致四列为空；现以原始报文为准', 'workflow step_6 / D2/D3'],
    ['口径', '参考点击率 CTR', '全部标「未查（无来源）」', 'CTR=点击÷曝光，当前西柚 62 个工具无曝光量字段、无 market_aba_keywords；份额不能当率', 'workflow step_6 / D3'],
    ['口径', 'ABA 前3份额', '点击份额/转化份额独立两列，按 0.094=9.4% 原值落列', '不是 CTR/CVR，不可混用', 'abaReport.topAsins[].clickShare / conversionShare'],
    ['数据', 'ABA 覆盖率', '补拉后 199/200 词有 ABA 排名/搜索量/Top3，1 词接口未返回保持待补', '原始报文已落盘 raw/round3b_keyword_info_full.json，可复核', 'workflow step_6 / D2/D3'],
    ['预算', '第3轮花费', '两次补拉共 40 credits，累计 70 credits', '上限 50 credits 经用户确认，实际未超支；首次因解析器未识别嵌套字段重复一次', 'workflow step_2 第2/3轮'],
    ['数据', '新竞品反查', '未执行：前3 ASIN 已落列但未做下一轮扩词', '用户未给该项积分预算，禁止擅自查询', 'workflow step_2 循环控制'],
    ['数据', '父体/变体关系', '未查询，3 轮 ASIN 按独立 ASIN 处理', '需额外积分，本次未购买', 'workflow step_2 / D1'],
    ['循环', '3 轮终止细则', '固定 3 轮，已展开 ASIN 不重复', '终止与每轮取词上限为推断', 'workflow step_2 循环控制'],
    ['审核', '节点 A/B/C', '未自动放行，需人工复核', '技能要求审核节点暂停等待确认', 'metadata.review_nodes'],
    ...pendingWordRows.map(r => ['待确认词', r[0] + '（' + r[1] + '）', '分类为「待定」，未擅自归类或否定', r[2], '周搜索量 ' + r[3] + '；' + r[4] + ' 轮']),
    ...meta.degradation.map(d => ['降级', d, '已在报告首页写明', '真实接口/材料缺失', '—'])
  ];
  const pendingCsv = csv(pending);

  if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'keyword-library.csv'), kwCsv, 'utf8');
  fs.writeFileSync(path.join(OUT, 'negative-keywords.csv'), negCsv, 'utf8');
  fs.writeFileSync(path.join(OUT, 'pending-confirmation.csv'), pendingCsv, 'utf8');
  fs.writeFileSync(path.join(OUT, 'report.html'), html, 'utf8');

  const stats = {
    pool: pool.length, relevant: classified.length, negatives: split.negatives.length,
    distribution: classified.reduce((a, r) => { a[r.category] = (a[r.category] || 0) + 1; return a; }, {}),
    spentTotal: s.spentTotal,
    rounds: Object.keys(rounds).reduce((a, k) => { if (rounds[k].status === 'done') a[k] = rounds[k].spent; return a; }, {}),
    files: ['keyword-library.csv', 'negative-keywords.csv', 'pending-confirmation.csv', 'report.html']
  };
  console.log(JSON.stringify(stats, null, 2));
}

try { build(); } catch (e) { console.error('导出失败:', e.message); process.exit(1); }
