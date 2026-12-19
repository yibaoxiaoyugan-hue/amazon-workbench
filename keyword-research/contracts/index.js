'use strict';

const { PLACEHOLDER, renderReport } = require('./adapters');
const { runRounds, dedupe, splitNegatives, classify, attachMetrics } = require('./rules');

async function migrate(input) {
  const registry = input && input.registry;
  if (!registry || typeof registry.fetch !== 'function') {
    throw new Error('registry is required');
  }

  const degradation = [];
  const walked = await runRounds({
    competitorAsins: (input && input.competitorAsins) || [],
    seeds: (input && input.seeds) || [],
    registry,
    maxRounds: (input && input.maxRounds) || 3
  });

  const hasReverse = walked.pools.some((p) => p.rows.length > 0);
  if (!hasReverse) degradation.push('反查接口无有效返回，报告仅保留表格结构与已知输入');
  const abaHit = registry.log.some((x) => x.capability === 'D2-aba-rank' && x.ok && x.rows > 0);
  if (!abaHit) degradation.push('ABA 接口不可用，第 2/3 轮无法扩展，ABA 排名全部标为「' + PLACEHOLDER + '」');

  const deduped = dedupe(walked.pools);
  const metricsResult = await registry.fetch('D3-keyword-metrics', {
    keywords: deduped.map((row) => row.keyword)
  });
  if (!metricsResult.ok) {
    degradation.push('指标接口不可用，搜索量/竞争程度/点击率/转化率全部标为「' + PLACEHOLDER + '」');
  }
  if (metricsResult.rejected && metricsResult.rejected.length > 0) {
    degradation.push('指标接口返回 ' + metricsResult.rejected.length + ' 行缺字段，已丢弃该行，不做推测填充');
  }

  const withMetrics = attachMetrics(deduped, metricsResult);
  const split = splitNegatives(withMetrics, (input && input.rules) || {});
  const classified = classify(split.relevant, (input && input.rules) || {});

  const meta = {
    marketplace: (input && input.marketplace) || PLACEHOLDER,
    dataSources: (input && input.dataSources) || PLACEHOLDER,
    asOf: (input && input.asOf) || new Date().toISOString().slice(0, 10),
    degradation,
    roundNote: '共执行 ' + walked.pools.length + ' 轮，' +
      walked.pools.map((p) => '第' + p.round + '轮 ' + p.rows.length + ' 命中').join('；'),
    categoryNotes: Object.keys(classified.reduce((a, r) => {
      a[r.category] = a[r.category] || []; a[r.category].push(r.keyword); return a;
    }, {})).map((k) => k + '：' + ({
      '核心词': '产品主类目词，直接指向商品本体',
      '属性词': '材质/规格/功能等限定词',
      '场景词': '使用场景或搭配对象',
      '泛词': '宽泛流量词，相关性弱',
      '待定': '未命中分类规则，需人工判定'
    }[k] || '') + ' 代表词：' + classified.filter((r) => r.category === k).slice(0, 3).join(', ')),
    methodNotes: [
      '词形标准化：去空格 + 统一小写（复数/拼写变体规则待正文确认）',
      '指标口径：搜索量周期、竞争程度分级、CTR/CVR 来源与算法待正文确认',
      '缺失值一律「' + PLACEHOLDER + '」，不以 0 或估算值填充'
    ]
  };

  const report = renderReport({
    keywordRows: classified,
    negatives: split.negatives,
    meta,
    templatePath: input && input.templatePath
  });

  return {
    report,
    stats: {
      rounds: walked.pools.length,
      asinsExpanded: walked.expandedAsins.length,
      rawHits: walked.pools.reduce((sum, p) => sum + p.rows.length, 0),
      deduped: deduped.length,
      relevant: classified.length,
      negatives: split.negatives.length,
      metricsOk: metricsResult.ok,
      degradation
    },
    log: registry.log
  };
}

module.exports = { migrate };
