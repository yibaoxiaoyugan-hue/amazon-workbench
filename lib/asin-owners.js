/* ASIN 责任与目标分配：谁负责哪个 ASIN、归哪个父体、是不是主力产品
 *
 * 为什么单独一页：
 *   多人管理同一店铺时，最容易出现「同一个父 ASIN 被两个人分别设目标」导致重复计算。
 *   这一页明确：父子关系、责任人、主力标记、目标归属，一处定义全站引用。
 *
 * 关键约束：
 *   1) 子 ASIN 的目标归属父体，避免父体+子体同时计入总额
 *   2) 目标归属（goalOwner）决定目标算在谁头上，责任人（owner）只是日常跟进
 *   3) 主力产品标记用于首页「我负责的 ASIN」按重要性排序
 */
'use strict';
const store = require('./store');
const U = require('./util');

function arr(x) { return Array.isArray(x) ? x : []; }
function num(x) { return (x === null || x === undefined || x === '') ? null : Number(x); }
function siteName(site) {
  const m = { US: '美国', JP: '日本', UK: '英国', DE: '德国', CA: '加拿大', FR: '法国', IT: '意大利', ES: '西班牙', MX: '墨西哥', AU: '澳洲' };
  return m[site] || site || '未填';
}

/* 计算父子关系：parentAsin 为空则视为父体或独立产品 */
function buildTree(s, products, owners, groups) {
  const byAsin = {};
  products.forEach(function (p) { byAsin[p.asin] = p; });

  /* 归属信息：owner / goalOwner / parentAsin / isMain / groupLabel */
  const metaOf = function (asin) {
    const o = owners.filter(function (x) { return x.asin === asin; })[0] || {};
    return {
      owner: o.owner || '',
      goalOwner: o.goalOwner || o.owner || '',
      parentAsin: o.parentAsin || '',
      isMain: !!o.isMain,
      group: o.group || ''
    };
  };

  /* 校验父子关系是否有效（父体必须存在，且不能自指/环） */
  const issues = [];
  products.forEach(function (p) {
    const m = metaOf(p.asin);
    if (m.parentAsin === p.asin) issues.push({ asin: p.asin, type: 'self', text: '父 ASIN 不能指向自己' });
    else if (m.parentAsin && !byAsin[m.parentAsin]) {
      issues.push({ asin: p.asin, type: 'missing_parent', text: '父 ASIN ' + m.parentAsin + ' 不在产品档案中' });
    }
  });
  /* 环检测：沿 parentAsin 往上走最多 10 层 */
  products.forEach(function (p) {
    let cur = metaOf(p.asin).parentAsin;
    let depth = 0;
    const seen = {};
    while (cur && depth < 10) {
      if (seen[cur] || cur === p.asin) {
        issues.push({ asin: p.asin, type: 'cycle', text: '父子关系存在循环引用' });
        break;
      }
      seen[cur] = true;
      const m = byAsin[cur] ? metaOf(cur) : null;
      cur = m ? m.parentAsin : '';
      depth++;
    }
  });

  /* 同一父体下多人做目标归属 → 可能重复计算 */
  const goalOwnerByParent = {};
  products.forEach(function (p) {
    const m = metaOf(p.asin);
    const rootOf = m.parentAsin || p.asin;
    if (m.goalOwner) {
      goalOwnerByParent[rootOf] = goalOwnerByParent[rootOf] || {};
      goalOwnerByParent[rootOf][m.goalOwner] = true;
    }
  });
  Object.keys(goalOwnerByParent).forEach(function (root) {
    const owners2 = Object.keys(goalOwnerByParent[root]);
    if (owners2.length > 1) {
      issues.push({
        asin: root, type: 'multi_goal_owner',
        text: '同一父体下有 ' + owners2.length + ' 个目标归属人（' + owners2.join('、') + '），可能重复计入目标'
      });
    }
  });

  /* 组装行：父体在前，子体缩进在后 */
  const rows = [];
  const childrenOf = {};
  products.forEach(function (p) {
    const m = metaOf(p.asin);
    const parent = m.parentAsin || '';
    if (parent) {
      childrenOf[parent] = childrenOf[parent] || [];
      childrenOf[parent].push(p.asin);
    }
  });
  const roots = products.filter(function (p) {
    const m = metaOf(p.asin);
    return !m.parentAsin || !byAsin[m.parentAsin];
  });

  const pushRow = function (p, depth, parentLabel) {
    const m = metaOf(p.asin);
    const kids = childrenOf[p.asin] || [];
    const goal = arr(s.salesGoals).filter(function (g) {
      return g.level === 'product' && g.asin === p.asin && g.month === new Date().toISOString().slice(0, 7);
    })[0];
    rows.push({
      asin: p.asin, sku: p.sku || '', site: p.site, siteName: siteName(p.site),
      label: (p.titleSnapshot || p.name || p.asin).slice(0, 48),
      price: num(p.lastPrice), bsr: num(p.lastBsr),
      depth: depth, parentLabel: parentLabel || '',
      childCount: kids.length,
      owner: m.owner, goalOwner: m.goalOwner,
      parentAsin: m.parentAsin, isMain: m.isMain, group: m.group,
      monthTarget: goal ? (num(goal.amount) || 0) : null,
      hasMeta: !!(m.owner || m.parentAsin || m.isMain)
    });
    kids.forEach(function (kidAsin) {
      const kid = byAsin[kidAsin];
      if (kid) pushRow(kid, depth + 1, p.asin);
    });
  };
  roots.forEach(function (p) { pushRow(p, 0, ''); });

  return { rows: rows, issues: issues };
}

function view(p) {
  p = p || {};
  const s = store.load();
  let products = arr(s.products).filter(function (x) { return x.enabled !== false; });
  const site = String(p.site || '');
  if (site) products = products.filter(function (x) { return x.site === site; });

  const owners = arr(s.asinOwners);
  const tree = buildTree(s, products, owners, []);

  /* 人员汇总：每个人负责多少个 ASIN、其中几个主力 */
  const people = {};
  tree.rows.forEach(function (r) {
    if (!r.owner) return;
    people[r.owner] = people[r.owner] || { owner: r.owner, count: 0, main: 0, asins: [] };
    people[r.owner].count++;
    if (r.isMain) people[r.owner].main++;
    people[r.owner].asins.push(r.asin);
  });
  /* 目标归属汇总 */
  const goalPeople = {};
  tree.rows.forEach(function (r) {
    if (!r.goalOwner) return;
    goalPeople[r.goalOwner] = goalPeople[r.goalOwner] || { owner: r.goalOwner, asins: 0, target: 0 };
    goalPeople[r.goalOwner].asins++;
    goalPeople[r.goalOwner].target += (r.monthTarget || 0);
  });

  const sites = {};
  arr(s.products).forEach(function (x) { if (x.site) sites[x.site] = (sites[x.site] || 0) + 1; });

  return {
    ok: true,
    generatedAt: U.now(),
    filter: { site: site },
    rows: tree.rows,
    issues: tree.issues,
    people: Object.keys(people).map(function (k) { return people[k]; })
      .sort(function (a, b) { return b.count - a.count; }),
    goalPeople: Object.keys(goalPeople).map(function (k) { return goalPeople[k]; })
      .sort(function (a, b) { return b.target - a.target; }),
    summary: {
      total: tree.rows.length,
      unassigned: tree.rows.filter(function (r) { return !r.owner; }).length,
      parents: tree.rows.filter(function (r) { return r.childCount > 0; }).length,
      children: tree.rows.filter(function (r) { return !!r.parentAsin; }).length,
      main: tree.rows.filter(function (r) { return r.isMain; }).length,
      issues: tree.issues.length
    },
    options: {
      sites: Object.keys(sites).map(function (k) { return { key: k, name: siteName(k), count: sites[k] }; })
    }
  };
}

/* 保存单个 ASIN 的归属信息 */
function save(p) {
  p = p || {};
  const asin = String(p.asin || '');
  if (!asin) return { ok: false, error: '缺少 ASIN' };
  const s = store.load();
  const prod = arr(s.products).filter(function (x) { return x.asin === asin; })[0];
  if (!prod) return { ok: false, error: '该 ASIN 不在产品档案中' };

  s.asinOwners = arr(s.asinOwners);
  const idx = s.asinOwners.findIndex(function (x) { return x.asin === asin; });

  /* 父子校验：不能指向自己；必须存在于档案 */
  const parentAsin = String(p.parentAsin || '').trim();
  if (parentAsin) {
    if (parentAsin === asin) return { ok: false, error: '父 ASIN 不能指向自己' };
    if (!arr(s.products).some(function (x) { return x.asin === parentAsin; })) {
      return { ok: false, error: '父 ASIN ' + parentAsin + ' 不在产品档案中' };
    }
    /* 环检测：沿着父链往上，不能走回自己 */
    let cur = parentAsin, depth = 0, seen = {};
    while (cur && depth < 10) {
      if (cur === asin) return { ok: false, error: '父子关系会形成循环，请检查' };
      if (seen[cur]) break;
      seen[cur] = true;
      const m = arr(s.asinOwners).filter(function (x) { return x.asin === cur; })[0];
      cur = m ? (m.parentAsin || '') : '';
      depth++;
    }
    const parentOwner = arr(s.asinOwners).filter(function (x) { return x.asin === parentAsin; })[0];
    if (parentOwner && parentOwner.parentAsin) {
      return { ok: false, error: '目标 ASIN 本身已是子体，不支持三层父子关系' };
    }
  }

  const next = {
    asin: asin,
    owner: String(p.owner || '').trim(),
    goalOwner: String(p.goalOwner || p.owner || '').trim(),
    parentAsin: parentAsin,
    isMain: !!p.isMain,
    group: String(p.group || '').trim(),
    updatedAt: U.now()
  };
  if (idx >= 0) s.asinOwners[idx] = next;
  else s.asinOwners.push(next);
  store.save(s);
  return { ok: true, owner: next };
}

/* 批量指派 */
function assign(p) {
  p = p || {};
  const asins = arr(p.asins).map(String).filter(Boolean);
  const owner = String(p.owner || '').trim();
  if (!asins.length) return { ok: false, error: '请先选择 ASIN' };
  if (!owner) return { ok: false, error: '请选择负责人' };
  const s = store.load();
  s.asinOwners = arr(s.asinOwners);
  let n = 0;
  asins.forEach(function (asin) {
    const idx = s.asinOwners.findIndex(function (x) { return x.asin === asin; });
    if (idx >= 0) {
      s.asinOwners[idx].owner = owner;
      if (!s.asinOwners[idx].goalOwner) s.asinOwners[idx].goalOwner = owner;
      s.asinOwners[idx].updatedAt = U.now();
    } else {
      s.asinOwners.push({ asin: asin, owner: owner, goalOwner: owner, parentAsin: '', isMain: false, group: '', updatedAt: U.now() });
    }
    n++;
  });
  store.save(s);
  return { ok: true, count: n };
}

/* 清除某 ASIN 的归属设置 */
function clear(p) {
  p = p || {};
  const asin = String(p.asin || '');
  const s = store.load();
  s.asinOwners = arr(s.asinOwners).filter(function (x) { return x.asin !== asin; });
  store.save(s);
  return { ok: true };
}

module.exports = { view: view, save: save, assign: assign, clear: clear };
