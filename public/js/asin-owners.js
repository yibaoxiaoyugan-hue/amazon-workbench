/* ASIN 责任与目标分配：谁负责、归属哪个父体、目标算在谁头上
 *
 * 核心价值：避免同一父体下多人分别设目标导致重复计算。
 * 页面会主动检出三类问题：父子循环、父体不存在、同一父体多个目标归属人。
 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  Views.actions.asin = Views.actions.asin || {};
  const A = Views.actions.asin;

  const S = { data: null, loading: false, site: '', selected: {}, groupBy: 'tree' };

  function esc(v) { return App.esc(v); }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function money(n) {
    if (n === null || n === undefined) return '—';
    return '¥' + Number(n).toLocaleString('zh-CN', { maximumFractionDigits: 0 });
  }

  Views['asin-owners'] = function () {
    if (!S.data) {
      return '<div class="page-head"><div><h1 class="page-title">ASIN 责任与目标分配</h1>' +
        '<p class="page-desc">维护 SKU、父子 ASIN、负责人与目标归属</p></div></div>' +
        '<div class="card"><div class="empty">正在读取产品档案…</div></div>';
    }
    const d = S.data;
    return '<div class="ao">' + head(d) + summary(d) + issues(d) + table(d) + people(d) + '</div>';
  };

  function head(d) {
    const o = (d.options || {});
    return '<div class="ao-head"><div><h1 class="ao-title">ASIN 责任与目标分配</h1>' +
      '<p class="ao-sub">一处定义父子关系与责任人，全站引用，避免目标重复计算</p></div>' +
      '<div class="ao-head-r">' +
        '<select class="tk-sel" data-act="asin.site"><option value="">全部站点</option>' +
        arr(o.sites).map(function (s) {
          return '<option value="' + esc(s.key) + '"' + (s.key === S.site ? ' selected' : '') + '>' + esc(s.name) + '（' + s.count + '）</option>';
        }).join('') + '</select>' +
        '<button class="tk-ico" data-act="asin.refresh" title="刷新">↻</button>' +
      '</div></div>';
  }

  function summary(d) {
    const s = d.summary || {};
    const c = function (label, v, tone, sub) {
      return '<div class="ao-kpi tone-' + tone + '"><b>' + v + '</b><span>' + label + '</span>' +
        (sub ? '<em>' + sub + '</em>' : '') + '</div>';
    };
    return '<div class="ao-kpis">' +
      c('产品总数', s.total || 0, 'purple', '') +
      c('未指派负责人', s.unassigned || 0, s.unassigned ? 'orange' : 'gray', s.unassigned ? '建议补上' : '全部已指派') +
      c('父体 / 子体', (s.parents || 0) + ' / ' + (s.children || 0), 'blue', '') +
      c('主力产品', s.main || 0, 'green', '') +
      c('配置问题', s.issues || 0, s.issues ? 'red' : 'gray', s.issues ? '需要修正' : '无问题') +
    '</div>';
  }

  function issues(d) {
    const list = arr(d.issues);
    if (!list.length) {
      return '<div class="ao-ok">✓ 父子关系与目标归属没有发现问题</div>';
    }
    return '<div class="ao-issues"><div class="ao-issues-h">⚠ 发现 ' + list.length + ' 个配置问题</div>' +
      list.map(function (i) {
        return '<div class="ao-issue"><span class="mono">' + esc(i.asin) + '</span>' +
          '<span>' + esc(i.text) + '</span>' +
          '<button class="gl-link" data-act="asin.edit" data-asin="' + esc(i.asin) + '">去修正 ›</button></div>';
      }).join('') + '</div>';
  }

  function table(d) {
    const rows = arr(d.rows);
    if (!rows.length) {
      return '<div class="tk-card"><div class="tk-empty"><div class="tk-empty-t">当前站点下没有产品</div>' +
        '<div class="tk-empty-d">先到「我的 ASIN 巡检」添加 ASIN。</div></div></div>';
    }
    return '<div class="tk-card">' +
      '<div class="tk-card-h"><b>产品归属（' + rows.length + '）</b>' +
      '<small>缩进表示父子关系；勾选后可批量指派</small>' +
      '<span class="ao-bulk"><button class="btn xs" data-act="asin.assignSelected">批量指派所选</button></span></div>' +
      '<div class="ao-tbl-wrap"><table class="ao-tbl">' +
      '<thead><tr><th style="width:30px"></th><th>产品 / ASIN</th><th>站点</th><th>责任人</th>' +
      '<th>目标归属</th><th>父 ASIN</th><th>主力</th><th>本月目标</th><th></th></tr></thead>' +
      '<tbody>' + rows.map(function (r) {
        const indent = r.depth * 18;
        return '<tr' + (r.depth ? ' class="child"' : '') + '>' +
          '<td><input type="checkbox" data-sel="' + esc(r.asin) + '"' + (S.selected[r.asin] ? ' checked' : '') + ' /></td>' +
          '<td><div class="ao-prod" style="padding-left:' + indent + 'px">' +
            (r.depth ? '<span class="ao-branch">└</span>' : '') +
            '<div class="ao-prod-m"><b>' + esc(r.label) + '</b>' +
            '<span class="mono">' + esc(r.asin) + (r.sku ? ' · ' + esc(r.sku) : '') + '</span></div></div></td>' +
          '<td>' + esc(r.siteName) + '</td>' +
          '<td>' + (r.owner ? esc(r.owner) : '<span class="ao-un">未指派</span>') + '</td>' +
          '<td>' + (r.goalOwner ? esc(r.goalOwner) : '<span class="ao-un">—</span>') + '</td>' +
          '<td class="mono">' + (r.parentAsin ? esc(r.parentAsin) : '<span class="ao-un">父体</span>') + '</td>' +
          '<td>' + (r.isMain ? '<span class="ao-main">主力</span>' : '—') + '</td>' +
          '<td>' + (r.monthTarget ? money(r.monthTarget) : '<span class="ao-un">未设</span>') + '</td>' +
          '<td><button class="gl-link" data-act="asin.edit" data-asin="' + esc(r.asin) + '">编辑</button></td>' +
        '</tr>';
      }).join('') + '</tbody></table></div></div>';
  }

  function people(d) {
    const ps = arr(d.people);
    const gs = arr(d.goalPeople);
    if (!ps.length && !gs.length) {
      return '<div class="tk-card"><div class="tk-empty">' +
        '<div class="tk-empty-t">还没有指派负责人</div>' +
        '<div class="tk-empty-d">给 ASIN 指派负责人后，这里会按人汇总负责的产品数与目标。</div></div></div>';
    }
    const rowOf = function (x, isGoal) {
      return '<div class="ao-person"><span class="ao-ava">' + esc(String(x.owner).slice(0, 1)) + '</span>' +
        '<div class="ao-person-m"><b>' + esc(x.owner) + '</b>' +
        '<span>' + (isGoal ? x.asins + ' 个 ASIN 计入其目标' : x.count + ' 个 ASIN' + (x.main ? ' · ' + x.main + ' 个主力' : '')) + '</span></div>' +
        (isGoal ? '<b class="ao-person-v">' + money(x.target) + '</b>' : '') + '</div>';
    };
    return '<div class="ao-people">' +
      '<div class="tk-card"><div class="tk-card-h"><b>组员负责情况</b></div>' +
      (ps.length ? '<div class="ao-person-list">' + ps.map(function (x) { return rowOf(x, false); }).join('') + '</div>'
        : '<div class="tk-empty-s">暂无</div>') + '</div>' +
      '<div class="tk-card"><div class="tk-card-h"><b>目标归属汇总</b><small>本月产品目标按归属人合计</small></div>' +
      (gs.length ? '<div class="ao-person-list">' + gs.map(function (x) { return rowOf(x, true); }).join('') + '</div>'
        : '<div class="tk-empty-s">暂无目标归属</div>') + '</div>' +
    '</div>';
  }

  /* ---------------- 加载 ---------------- */
  function load() {
    if (S.loading) return;
    S.loading = true;
    App.call('asinOwners.view', { site: S.site }).then(function (r) {
      S.loading = false;
      if (r && r.ok) { S.data = r; App.renderIf('asin-owners'); }
      else App.toast((r && r.error) || '加载失败', 'error');
    }).catch(function (e) {
      S.loading = false;
      App.toast('加载失败：' + e.message, 'error');
    });
  }
  function reload() { S.data = null; App.render(); load(); }

  Views.bind['asin-owners'] = function () { if (!S.data) load(); };

  /* ---------------- 交互 ---------------- */
  A['asin.refresh'] = function () { reload(); };
  A['asin.site'] = function (el) { S.site = el.value; reload(); };

  /* 勾选状态（不重绘，避免复选框闪动） */
  document.addEventListener('change', function (e) {
    const t = e.target;
    if (t && t.getAttribute && t.getAttribute('data-sel')) {
      S.selected[t.getAttribute('data-sel')] = t.checked;
    }
  });

  A['asin.edit'] = function (ds) {
    const r = arr((S.data || {}).rows).filter(function (x) { return x.asin === ds.asin; })[0];
    if (!r) return;
    const all = arr((S.data || {}).rows);
    App.modal({
      title: '编辑归属：' + r.asin,
      body: '<div class="tk-form">' +
        '<div class="tk-form-info"><b>' + esc(r.label) + '</b><span class="mono">' + esc(r.asin) + ' · ' + esc(r.siteName) + '</span></div>' +
        '<div class="tk-form-row">' +
          '<label><span>责任人（日常跟进）</span><input class="inp" id="ao-owner" value="' + esc(r.owner || '') + '" placeholder="例如 张三" /></label>' +
          '<label><span>目标归属人</span><input class="inp" id="ao-goal-owner" value="' + esc(r.goalOwner || '') + '" placeholder="留空则同责任人" /></label>' +
        '</div>' +
        '<label><span>父 ASIN（留空表示它是父体或独立产品）</span>' +
        '<input class="inp" id="ao-parent" list="ao-parent-list" value="' + esc(r.parentAsin || '') + '" placeholder="选择或输入父 ASIN" />' +
        '<datalist id="ao-parent-list">' + all.filter(function (x) { return x.asin !== r.asin && !x.parentAsin; })
          .map(function (x) { return '<option value="' + esc(x.asin) + '">' + esc(x.label) + '</option>'; }).join('') +
        '</datalist></label>' +
        '<div class="tk-form-row">' +
          '<label><span>产品分组</span><input class="inp" id="ao-group" value="' + esc(r.group || '') + '" placeholder="例如 Anker 充电类" /></label>' +
          '<label class="ao-chk-line"><input type="checkbox" id="ao-main"' + (r.isMain ? ' checked' : '') + ' />' +
          '<span>标记为主力产品</span></label>' +
        '</div>' +
        '<div class="tk-form-note">子 ASIN 的目标应归属父体，否则父体与子体会各算一次，导致目标虚高。' +
        '系统会校验父子循环和同一父体多归属人的情况。</div>' +
        '</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        (r.hasMeta ? '<button class="btn ghost" data-act="asin.clear" data-asin="' + esc(r.asin) + '">清除设置</button>' : '') +
        '<button class="btn primary" data-act="asin.save" data-asin="' + esc(r.asin) + '">保存</button>'
    });
  };

  A['asin.save'] = async function (ds) {
    const g = function (id) { const el = document.getElementById(id); return el ? el.value : ''; };
    const chk = document.getElementById('ao-main');
    const r = await App.call('asinOwners.save', {
      asin: ds.asin,
      owner: g('ao-owner'), goalOwner: g('ao-goal-owner'),
      parentAsin: g('ao-parent'), group: g('ao-group'),
      isMain: chk ? chk.checked : false
    });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    App.closeModal(); App.toast('已保存归属信息', 'ok'); reload();
  };

  A['asin.clear'] = async function (ds) {
    const r = await App.call('asinOwners.clear', { asin: ds.asin });
    if (!r || !r.ok) return App.toast((r && r.error) || '操作失败', 'error');
    App.closeModal(); App.toast('已清除设置', 'ok'); reload();
  };

  A['asin.assignSelected'] = function () {
    const asins = Object.keys(S.selected).filter(function (k) { return S.selected[k]; });
    if (!asins.length) return App.toast('请先勾选要指派的 ASIN', 'error');
    App.modal({
      title: '批量指派 ' + asins.length + ' 个 ASIN',
      body: '<div class="tk-form">' +
        '<label><span>负责人</span><input class="inp" id="ao-bulk-owner" placeholder="输入姓名" /></label>' +
        '<div class="tk-form-note">批量指派只改责任人；目标归属人若为空会自动设为同一人。已有归属设置的 ASIN 不会被清空父子关系。</div>' +
        '<div class="ao-bulk-list">' + asins.map(function (a) { return '<span class="mono">' + esc(a) + '</span>'; }).join('') + '</div>' +
        '</div>',
      footer: '<button class="btn" data-act="modal-close">取消</button>' +
        '<button class="btn primary" data-act="asin.assignOk">确认指派</button>'
    });
  };

  A['asin.assignOk'] = async function () {
    const el = document.getElementById('ao-bulk-owner');
    const owner = el ? el.value.trim() : '';
    if (!owner) return App.toast('请输入负责人', 'error');
    const asins = Object.keys(S.selected).filter(function (k) { return S.selected[k]; });
    const r = await App.call('asinOwners.assign', { asins: asins, owner: owner });
    if (!r || !r.ok) return App.toast((r && r.error) || '指派失败', 'error');
    App.closeModal(); App.toast('已指派 ' + r.count + ' 个 ASIN 给 ' + owner, 'ok');
    S.selected = {};
    reload();
  };

  if (w.AgentPanel) {
    w.AgentPanel.bindActions(A);
    w.AgentPanel.context('asin-owners', function () {
      const d = S.data || {};
      return {
        页面: 'ASIN 责任与目标分配',
        汇总: d.summary || {},
        问题: arr(d.issues).map(function (i) { return i.asin + '：' + i.text; }),
        产品: arr(d.rows).slice(0, 15).map(function (r) {
          return {
            ASIN: r.asin, SKU: r.sku, 站点: r.siteName, 责任人: r.owner,
            目标归属: r.goalOwner, 父ASIN: r.parentAsin, 主力: r.isMain, 本月目标: r.monthTarget
          };
        }),
        按人汇总: arr(d.people)
      };
    });
    w.AgentPanel.meta('asin-owners', { view: 'asin-owners', name: '归属配置 Agent', role: 'ASIN 责任与目标归属建议', avatar: '◇' });
  }

  w.AsinOwnersPage = { S: S, reload: reload };
})(window);
