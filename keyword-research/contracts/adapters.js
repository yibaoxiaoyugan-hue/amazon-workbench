'use strict';

const fs = require('node:fs');
const path = require('node:path');

const PLACEHOLDER = '待补';

/* ============ 契约：D1~D6 全覆盖 ============ */
// 每个依赖定义必填/可选字段；缺必填字段的行当场拒绝，不流入规则层。
const CONTRACTS = {
  'D1-reverse-asin': {
    required: ['keyword', 'sourceAsin'],
    optional: ['reverseRank', 'trafficShare', 'round', 'upstreamKeyword'],
    purpose: '竞品流量词反查(Step1/2 建池、Step3 追溯来源)'
  },
  'D2-aba-rank': {
    required: ['keyword', 'abaRank', 'topCompetitors'],
    optional: ['round', 'upstreamKeyword'],
    purpose: 'ABA 排名与前 3 竞品(Step2 取 Top3 继续反查、Step6 ABA 排名列)'
  },
  'D3-keyword-metrics': {
    required: ['keyword'],
    optional: ['searchVolume', 'competition', 'ctr', 'cvr', 'volumePeriod', 'source'],
    purpose: '搜索量/竞争度/CTR/CVR(Step6 四列指标)'
  },
  'D4-relevance': {
    required: ['keyword', 'related'],
    optional: ['reason', 'round'],
    purpose: '相关性/否定词判定(Step4)'
  },
  'D5-classify': {
    required: ['keyword', 'category'],
    optional: ['categoryReason'],
    purpose: '分类打标(Step5)'
  },
  'D6-render': {
    required: ['html'],
    optional: [],
    purpose: '报告渲染(Step7)'
  }
};

// 兼容骨架旧 capability 名的别名，便于复用现有规则层
const ALIASES = {
  'reverse-asin': 'D1-reverse-asin',
  'aba-rank': 'D2-aba-rank',
  'keyword-metrics': 'D3-keyword-metrics'
};

function resolveCapability(capability) {
  return ALIASES[capability] || capability;
}

function validate(capability, rows) {
  const key = resolveCapability(capability);
  const contract = CONTRACTS[key];
  if (!contract) throw new Error('unknown capability: ' + capability);
  if (!Array.isArray(rows)) throw new Error('rows must be an array for ' + capability);

  const accepted = [];
  const rejected = [];
  rows.forEach((row, index) => {
    const missing = contract.required.filter((field) => {
      const value = row && row[field];
      return value === undefined || value === null || value === '';
    });
    if (missing.length > 0) {
      rejected.push({ index, keyword: row && row.keyword, missing });
    } else {
      accepted.push(row);
    }
  });
  return { accepted, rejected, contract, capability: key };
}

/* ============ 适配器 ============ */
class ArrayAdapter {
  constructor(capability, name, rows) {
    this.capability = resolveCapability(capability);
    this.name = name;
    this.rows = rows;
  }
  async fetch() {
    const result = validate(this.capability, this.rows);
    return { ok: true, source: this.name, capability: this.capability,
      rows: result.accepted, rejected: result.rejected };
  }
}

class FunctionAdapter {
  constructor(capability, name, fn) {
    this.capability = resolveCapability(capability);
    this.name = name;
    this.fn = fn;
  }
  async fetch(params) {
    const raw = await this.fn(params || {});
    const rows = Array.isArray(raw) ? raw : [];
    const result = validate(this.capability, rows);
    return { ok: true, source: this.name, capability: this.capability,
      rows: result.accepted, rejected: result.rejected };
  }
}

class FailingAdapter {
  constructor(capability, reason) {
    this.capability = resolveCapability(capability);
    this.name = 'failing:' + capability;
    this.reason = reason || 'adapter unavailable';
  }
  async fetch() {
    return { ok: false, source: this.name, capability: this.capability,
      rows: [], rejected: [], error: this.reason };
  }
}

// 零依赖兜底源：手工 CSV 导入。按契约字段从表头取列，不需要任何外部包或接口。
class CsvAdapter {
  constructor(capability, name, csv) {
    this.capability = resolveCapability(capability);
    this.name = name;
    this.csv = csv;
  }
  parse(text) {
    const lines = String(text || '').trim().split(/\r?\n/).filter(Boolean);
    if (lines.length < 2) return [];
    const head = lines[0].split(',').map((s) => s.trim());
    const fields = head.map((h) => h.replace(/\s*\(.*\)$/, ''));
    const contract = CONTRACTS[this.capability];
    const use = fields.filter((f) => contract.required.indexOf(f) >= 0 || contract.optional.indexOf(f) >= 0);
    const out = [];
    for (let i = 1; i < lines.length; i++) {
      const cells = lines[i].split(',').map((s) => s.trim());
      const row = {};
      use.forEach((f) => {
        const idx = fields.indexOf(f);
        let value = cells[idx] === undefined ? '' : cells[idx];
        if (f === 'topCompetitors') value = value.split('|').filter(Boolean);
        row[f] = value;
      });
      out.push(row);
    }
    return out;
  }
  async fetch() {
    const rows = this.parse(this.csv);
    const result = validate(this.capability, rows);
    return { ok: true, source: this.name, capability: this.capability,
      rows: result.accepted, rejected: result.rejected };
  }
}

class AdapterRegistry {
  constructor() {
    this.chains = new Map();
    this.log = [];
  }
  register(adapter) {
    const key = resolveCapability(adapter.capability);
    adapter.capability = key;
    if (!this.chains.has(key)) this.chains.set(key, []);
    this.chains.get(key).push(adapter);
    return this;
  }
  registerMany(adapters) {
    adapters.forEach((a) => this.register(a));
    return this;
  }
  async fetch(capability, params) {
    const key = resolveCapability(capability);
    const chain = this.chains.get(key) || [];
    for (const adapter of chain) {
      let result;
      try {
        result = await adapter.fetch(params);
      } catch (error) {
        this.log.push({ capability: key, source: adapter.name, ok: false, error: String(error) });
        continue;
      }
      if (result.ok) {
        this.log.push({ capability: key, source: result.source, ok: true,
          rows: result.rows.length, rejected: result.rejected.length });
        return result;
      }
      this.log.push({ capability: key, source: adapter.name, ok: false, error: result.error });
    }
    this.log.push({ capability: key, source: 'none', ok: false, error: 'all adapters failed' });
    return { ok: false, source: 'none', capability: key, rows: [], rejected: [] };
  }
}

/* ============ D6 渲染：12 列词库表 + 否定词表 + 自有水印 ============ */
const BRAND = '自有工作台';
const TABLE_HEAD = ['关键词', '中文', '词类型', 'ABA排名', '周搜索量', '竞争难度', '竞争难度分级',
  '参考点击率(CTR)', '参考转化率(CVR)', 'ABA前3ASIN', '前3点击份额', '前3转化份额',
  'ABA报告期', '发现轮次', '来源竞品ASIN', '相关性判定理由', '数据状态'];

function esc(value) {
  return String(value === undefined || value === null || value === '' ? PLACEHOLDER : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function keywordRow(row) {
  const cells = [
    row.keyword, row.keywordZh, row.category, row.abaRank, row.searchVolume, row.competition,
    row.competitionTier, row.ctr, row.cvr, row.topAsins, row.topClickShares,
    row.topConversionShares, row.reportPeriod, (row.rounds || []).join('/'),
    (row.sourceAsins || []).join(', '), row.categoryReason, row.dataStatus
  ];
  return '<tr>' + cells.map((c) => '<td>' + esc(c) + '</td>').join('') + '</tr>';
}

function negativeRow(row) {
  return '<tr>' + [row.keyword, row.reason, row.origin, (row.rounds || []).join('/')]
    .map((c) => '<td>' + esc(c) + '</td>').join('') + '</tr>';
}

function fillTemplate(template, map) {
  let out = template;
  Object.keys(map).forEach((key) => {
    out = out.split('{{' + key + '}}').join(String(map[key] === undefined || map[key] === null || map[key] === '' ? PLACEHOLDER : map[key]));
  });
  return out;
}

function renderReport(options) {
  const opts = options || {};
  const rows = opts.keywordRows || [];
  const negatives = opts.negatives || [];
  const meta = opts.meta || {};
  const counts = rows.reduce((acc, r) => {
    const key = r.category || PLACEHOLDER;
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
  const distribution = Object.keys(counts).map((k) => k + ' ' + counts[k]).join(' / ') || PLACEHOLDER;
  // CTR 无来源时不得计入完整度；完整=关键指标已补且未被标为待补/未查
  const usable = (v) => v !== PLACEHOLDER && v !== undefined && v !== null && String(v).indexOf('未查') < 0;
  const complete = rows.filter((r) => usable(r.abaRank) && usable(r.searchVolume) && usable(r.cvr)).length;
  const degrade = (meta.degradation || []).length
    ? (meta.degradation || []).map((d) => esc(d)).join('<br>')
    : '无降级，全部数据源可用';

  const templatePath = opts.templatePath || path.join(__dirname, '..', 'templates', 'report.html');
  let template;
  try {
    template = fs.readFileSync(templatePath, 'utf8');
  } catch (e) {
    template = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>新品关键词词库报告</title></head><body>' +
      '<span class="brand">{{BRAND}}</span><h1>新品关键词词库报告</h1>' +
      '<section id="summary">{{SUMMARY_TOTAL}}{{SUMMARY_ROUNDS}}{{SUMMARY_DISTRIBUTION}}{{SUMMARY_NEGATIVES}}{{SUMMARY_COMPLETENESS}}</section>' +
      '<div id="degradation">{{SUMMARY_DEGRADATION}}</div>' +
      '<table id="keyword-table">' + TABLE_HEAD.map((h) => '<th>' + h + '</th>').join('') + '{{KEYWORD_ROWS}}</table>' +
      '{{ROUND_TABLE}}<p id="asin-note">{{ASIN_NOTE}}</p>{{RECONCILE_TABLE}}{{CATEGORY_TABLE}}' +
      '<section id="samples">{{SAMPLE_SECTIONS}}</section>{{PENDING_WORD_TABLE}}' +
      '<table id="negative-table"><tr><th>关键词</th><th>判定理由</th><th>来源</th><th>被否轮次</th></tr>{{NEGATIVE_ROWS}}</table>' +
      '<div id="category-notes">{{CATEGORY_NOTES}}</div><div id="method-notes">{{METHOD_NOTES}}</div>' +
      '<section id="handoff">{{HANDOFF_NOTES}}</section>' +
      '<footer>{{META_SOURCES}} | {{META_SITE}} | {{META_ASOF}}</footer></body></html>';
  }

  const map = {
    BRAND,
    SUMMARY_TOTAL: rows.length,
    SUMMARY_ROUNDS: (meta.roundNote || PLACEHOLDER),
    SUMMARY_DISTRIBUTION: distribution,
    SUMMARY_NEGATIVES: negatives.length,
    SUMMARY_COMPLETENESS: rows.length ? (complete + '/' + rows.length) : PLACEHOLDER,
    SUMMARY_DEGRADATION: degrade,
    KEYWORD_ROWS: rows.length ? rows.map(keywordRow).join('\n') : '<tr><td colspan="17">无数据</td></tr>',
    ROUND_TABLE: meta.ROUND_TABLE || PLACEHOLDER,
    ASIN_NOTE: meta.ASIN_NOTE || PLACEHOLDER,
    RECONCILE_TABLE: meta.RECONCILE_TABLE || PLACEHOLDER,
    CATEGORY_TABLE: meta.CATEGORY_TABLE || PLACEHOLDER,
    SAMPLE_SECTIONS: meta.SAMPLE_SECTIONS || PLACEHOLDER,
    PENDING_WORD_TABLE: meta.PENDING_WORD_TABLE || PLACEHOLDER,
    HANDOFF_NOTES: meta.HANDOFF_NOTES || PLACEHOLDER,
    REPORT_PERIOD: meta.REPORT_PERIOD || PLACEHOLDER,
    NEGATIVE_ROWS: negatives.length ? negatives.map(negativeRow).join('\n') : '<tr><td colspan="4">无</td></tr>',
    CATEGORY_NOTES: (meta.categoryNotes || []).length
      ? (meta.categoryNotes || []).map((n) => '<div>' + esc(n) + '</div>').join('') : PLACEHOLDER,
    METHOD_NOTES: (meta.methodNotes || []).length
      ? (meta.methodNotes || []).map((n) => '<div>' + esc(n) + '</div>').join('') : PLACEHOLDER,
    META_SOURCES: meta.dataSources || PLACEHOLDER,
    META_SITE: meta.marketplace || PLACEHOLDER,
    META_ASOF: meta.asOf || PLACEHOLDER
  };
  return fillTemplate(template, map);
}

module.exports = {
  PLACEHOLDER, CONTRACTS, ALIASES, resolveCapability, validate,
  ArrayAdapter, FunctionAdapter, FailingAdapter, CsvAdapter, AdapterRegistry,
  BRAND, TABLE_HEAD, renderReport, keywordRow, negativeRow, fillTemplate
};
