/* 选品助手 · Agent 工作区控制
 *
 * 用户文档第十节明确要求：
 *   「右侧 Agent 是整个工作区的控制入口…Agent 不需要通过模拟鼠标点击操作自己的网页，
 *     前端可以直接接收结构化操作指令。」
 *
 * 所以这里不做"模拟点击"，而是定义一组结构化指令：
 *   { action: 'update_workspace_filters', payload: {...} }
 * 前端收到后直接改自己的状态并重新查询，真实结果再由界面展示。
 *
 * 安全原则：
 *   1) 只认白名单里的动作，不执行任意代码
 *   2) 写操作（加入候选池、提交审批）必须用户确认后才落库
 *   3) 每条指令都留日志，可追溯
 */
'use strict';
const store = require('./store');
const U = require('./util');

function arr(x) { return Array.isArray(x) ? x : []; }
function num(x, d) { const n = Number(x); return isFinite(n) ? n : (d === undefined ? 0 : d); }

/* 白名单：动作 → 是否写操作（写操作需确认） */
const ACTIONS = {
  navigate_to_tab: { write: false, label: '切换页签', params: ['tab'] },
  set_selection_mode: { write: false, label: '切换选品模式', params: ['mode'] },
  update_workspace_filters: { write: false, label: '更新筛选条件', params: ['filters'] },
  select_table_rows: { write: false, label: '勾选产品', params: ['asins', 'indexes', 'mode'] },
  sort_workspace_table: { write: false, label: '表格排序', params: ['by', 'direction'] },
  open_candidate_detail: { write: false, label: '展开详情', params: ['candidateId'] },
  open_comparison: { write: false, label: '打开对比', params: ['ids'] },
  highlight_evidence: { write: false, label: '高亮依据', params: ['target'] },
  refresh_workspace: { write: false, label: '刷新工作区', params: [] },
  set_marketplace: { write: false, label: '切换站点', params: ['marketplace'] },
  /* 写操作 */
  save_candidate: { write: true, label: '加入候选池', params: ['asins', 'indexes'] },
  create_research_task: { write: true, label: '创建调研任务', params: ['candidateId'] },
  update_candidate_status: { write: true, label: '更新候选状态', params: ['candidateId', 'status'] },
  submit_approval: { write: true, label: '提交审批', params: ['candidateId', 'action'] },
  create_schedule: { write: true, label: '创建定时任务', params: ['mode', 'freq'] }
};

const TAB_KEYS = ['discover', 'pool', 'research', 'compare', 'decision', 'strategy'];

/* 校验一条指令是否合法 */
function validate(cmd) {
  if (!cmd || typeof cmd !== 'object') return { ok: false, error: '指令格式不对' };
  const a = ACTIONS[cmd.action];
  if (!a) {
    return { ok: false, error: '不支持的操作：' + cmd.action,
      hint: '可用操作：' + Object.keys(ACTIONS).join('、') };
  }
  const p = cmd.payload || {};
  if (cmd.action === 'navigate_to_tab' && TAB_KEYS.indexOf(p.tab) < 0) {
    return { ok: false, error: '页签不存在：' + p.tab + '，可用：' + TAB_KEYS.join('、') };
  }
  if (cmd.action === 'set_selection_mode' && !p.mode) {
    return { ok: false, error: '缺少选品模式' };
  }
  return { ok: true, action: a, normalized: { action: cmd.action, payload: p, write: a.write } };
}

/* ---------------- 自然语言 → 结构化指令 ----------------
 * 只在能确定意图时给指令；不确定就返回空数组，让 Agent 继续对话，
 * 绝不猜用户想点什么。
 */
function parseInstruction(text, ctx) {
  const t = String(text || '').trim();
  if (!t) return { ok: true, commands: [], note: '没有输入' };
  const c = ctx || {};
  const cmds = [];
  let m;

  /* 切页签 */
  const tabMap = [
    [/商机|发现|找产品|选品页/, 'discover'],
    [/候选池|候选产品/, 'pool'],
    [/市场调研|调研/, 'research'],
    [/对比|比较/, 'compare'],
    [/决策|审批|立项/, 'decision'],
    [/策略|配置|画像/, 'strategy']
  ];
  if (/切到|打开|去|跳到|进入/.test(t)) {
    for (const [re, k] of tabMap) {
      if (re.test(t)) { cmds.push({ action: 'navigate_to_tab', payload: { tab: k } }); break; }
    }
  }

  /* 价格区间 */
  if ((m = t.match(/(?:售价|价格)[^\d]{0,6}(\d+)\s*[~\-到至]\s*(\d+)/))) {
    cmds.push({ action: 'update_workspace_filters', payload: {
      filters: { minPrice: num(m[1]), maxPrice: num(m[2]) } } });
  } else if ((m = t.match(/(?:售价|价格)[^\d]{0,8}(\d+)\s*(?:日元|美金|美元|元|块|JPY|USD)?\s*(?:以上|起|及以上)/))) {
    cmds.push({ action: 'update_workspace_filters', payload: { filters: { minPrice: num(m[1]) } } });
  } else if ((m = t.match(/(?:只看|仅看|筛|过滤)[^\d]{0,8}(\d+)\s*(?:日元|元)?\s*以上/))) {
    cmds.push({ action: 'update_workspace_filters', payload: { filters: { minPrice: num(m[1]) } } });
  } else if ((m = t.match(/(?:售价|价格)(?:低于|小于|不超过)\s*(\d+)/))) {
    cmds.push({ action: 'update_workspace_filters', payload: { filters: { maxPrice: num(m[1]) } } });
  }

  /* 评分数上限 */
  if ((m = t.match(/评分(?:数)?[^\d]{0,6}(\d+)\s*(?:条|个)?\s*(?:以内|以下|低于)?/)) && /低于|小于|不超过|少于|以内|以下/.test(t)) {
    /* 只在上文出现"低于/以内"这类限定词时才当上限，避免把"评分数 86"误判 */
    cmds.push({ action: 'update_workspace_filters', payload: { filters: { maxRatingsCount: num(m[1]) } } });
  }
  /* 月销下限 */
  if ((m = t.match(/月销(?:量)?(?:超过|大于|至少|不低于)\s*(\d+)/))) {
    cmds.push({ action: 'update_workspace_filters', payload: { filters: { minMonthlySales: num(m[1]) } } });
  }
  /* 上架天数 */
  if ((m = t.match(/上架(?:时间)?[^\d]{0,4}(\d+)\s*天(?:以内|以下)/))) {
    cmds.push({ action: 'update_workspace_filters', payload: { filters: { listingDaysRange: [30, num(m[1])] } } });
  }

  /* 排除品牌 */
  if ((m = t.match(/(?:排除|去掉|剔除|屏蔽)\s*([^，。,\s]+?)(?:品牌|的)/))) {
    cmds.push({ action: 'update_workspace_filters', payload: { filters: { excludeBrands: [m[1]] } } });
  } else if (/排除.{0,4}知名品牌|去掉.{0,2}大牌/.test(t)) {
    cmds.push({ action: 'update_workspace_filters', payload: { filters: { excludeBrands: ['知名品牌'] },
      note: '需要运营补充具体品牌名才准确' } });
  }

  /* 勾选前 N 个 */
  const nMatch = t.match(/(?:勾选|选中|选择|把|前|排名前)\s*(?:前\s*)?([\d一二两三四五六七八九十]+)\s*个/);
  if (nMatch) {
    const n = cnToNum(nMatch[1]);
    if (n) cmds.push({ action: 'select_table_rows', payload: { indexes: rangeN(n), mode: 'replace' } });
  }
  /* 勾选指定 ASIN */
  const asins = (t.match(/\bB0[A-Z0-9]{7,10}\b/g) || []);
  if (asins.length) {
    cmds.push({ action: 'select_table_rows', payload: { asins: asins, mode: 'add' } });
  }

  /* 加入候选池 */
  if (/(加入|放进|放到|存到|收藏|加到|加进).{0,6}(候选|池)/.test(t) || /加候选/.test(t)) {
    if (asins.length) {
      cmds.push({ action: 'save_candidate', payload: { asins: asins } });
    } else if (nMatch && cnToNum(nMatch[1])) {
      cmds.push({ action: 'save_candidate', payload: { indexes: rangeN(cnToNum(nMatch[1])) } });
    } else if (/已选|勾选的|选中的/.test(t)) {
      cmds.push({ action: 'save_candidate', payload: { selected: true } });
    }
  }

  /* 对比 */
  if (/对比|比较/.test(t) && !cmds.some(function (x) { return x.action === 'navigate_to_tab'; })) {
    const n = (t.match(/(\d+)\s*个/) || [])[1];
    cmds.push({ action: 'open_comparison', payload: n ? { indexes: rangeN(num(n)) } : {} });
  }

  /* 切模式 */
  const modeMap = [
    [/新品|黑马/, 'newProduct'], [/蓝海/, 'blueOcean'], [/爆款|增长/, 'growth'],
    [/关键词/, 'keyword'], [/竞店|竞品店/, 'competitorStore'],
    [/差评|评论/, 'reviewFix'], [/工厂|供应链/, 'supplyChain'], [/延伸|产品线/, 'lineExtend']
  ];
  if (/找|筛|看看|换/.test(t) && !cmds.some(function (x) { return x.action === 'set_selection_mode'; })) {
    for (const [re, k] of modeMap) {
      if (re.test(t)) { cmds.push({ action: 'set_selection_mode', payload: { mode: k } }); break; }
    }
  }

  return {
    ok: true,
    commands: cmds,
    note: cmds.length ? null : '没能从中解析出明确的工作区操作，Agent 继续用对话回答更合适'
  };
}

/* 中文数字 → 阿拉伯数字（"前三个" / "五个" 这类很常见） */
const CN_NUM = { '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 };
function cnToNum(s) {
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s);
  if (CN_NUM[s]) return CN_NUM[s];
  /* 十一 ~ 十九 */
  const m = String(s).match(/^十([一二三四五六七八九])$/);
  if (m) return 10 + CN_NUM[m[1]];
  return null;
}

function rangeN(n) {
  const out = [];
  for (let i = 0; i < Math.max(0, Math.min(20, n)); i++) out.push(i);
  return out;
}

/* ---------------- 执行 ----------------
 * 前端调用：把指令交给这里校验 → 再自己执行。
 * 写操作在这里落库（前端确认后调用 /execute）。
 */
function execute(cmds, opts) {
  const o = opts || {};
  const list = arr(cmds);
  const results = [];
  const s = store.load();
  s.selCmdLogs = arr(s.selCmdLogs);

  list.forEach(function (cmd) {
    const v = validate(cmd);
    if (!v.ok) {
      results.push({ action: cmd && cmd.action, ok: false, error: v.error });
      return;
    }
    const p = v.normalized.payload;
    let r = { action: v.normalized.action, ok: true, write: v.normalized.write };

    /* 写操作必须显式确认 */
    if (v.normalized.write && !o.confirmed) {
      results.push(Object.assign(r, { ok: false, needConfirm: true,
        error: '该操作会修改数据，需要先确认：' + v.action.label }));
      return;
    }

    if (cmd.action === 'save_candidate') {
      /* 只记录指令，真正落库由前端带上解析后的产品数据调用 sa.candidate.save。
         这样服务端不会凭"第几个"去猜是哪件产品，避免选错。 */
      r.note = '需要前端提供具体产品数据后落库';
      r.intent = { asins: arr(p.asins), indexes: arr(p.indexes), useSelected: !!p.selected };
    }
    if (cmd.action === 'update_candidate_status') {
      const cand = arr(s.selCandidates).find(function (x) { return x.id === p.candidateId; });
      if (!cand) { results.push(Object.assign(r, { ok: false, error: '候选项不存在' })); return; }
      cand.status = p.status;
      cand.updatedAt = new Date().toISOString();
      cand.logs = arr(cand.logs);
      cand.logs.push({ at: cand.updatedAt, actor: 'Agent', text: '由 Agent 改为 ' + p.status });
    }

    results.push(r);
  });

  s.selCmdLogs.unshift({ id: U.id('cmd'), at: new Date().toISOString(),
    by: o.confirmed ? 'user-confirmed' : 'agent',
    commands: list.map(function (c) { return { action: c.action, payload: c.payload }; }),
    results: results.map(function (r) { return { action: r.action, ok: r.ok, error: r.error || null }; }) });
  s.selCmdLogs = s.selCmdLogs.slice(0, 100);
  store.save(s);

  return { ok: results.every(function (x) { return x.ok || x.needConfirm; }),
    results: results,
    needConfirm: results.some(function (x) { return x.needConfirm; }) };
}

function commandMenu() {
  return {
    ok: true,
    actions: Object.keys(ACTIONS).map(function (k) {
      const a = ACTIONS[k];
      return { action: k, label: a.label, write: a.write, params: a.params };
    })
  };
}

function logs() {
  const s = store.load();
  return { ok: true, logs: arr(s.selCmdLogs).slice(0, 30) };
}

module.exports = { ACTIONS, TAB_KEYS, validate, parseInstruction, execute, commandMenu, logs, rangeN };
