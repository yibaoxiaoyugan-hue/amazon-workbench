/* 自动化中心 UI（阶段八）：定时任务 + 推送全链路可视化
 *
 * 原则：执行记录全部来自后端真实结果；没配置渠道就明说，绝不假装推送成功。
 */
(function (w) {
  'use strict';
  const App = w.App;

  const S = { list: [], meta: null, loading: false, creating: false, open: null, busy: false };

  function arr(x) { return Array.isArray(x) ? x : []; }
  function esc(x) { return App.esc(x); }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  const AGENTS = {
    chief: 'AI 总司令', monitor: 'ASIN 巡检', 'competitor-monitor': '竞品监控',
    'keyword-monitor': '关键词监控', inventory: '供应链', analytics: '广告优化',
    listing: 'Listing 专家', selection: '选品助手'
  };
  const CHANNELS = { feishu: '飞书', dingtalk: '钉钉', wecom: '企业微信', none: '不推送' };
  const KIND_TONE = { report: 'blue', agentAsk: 'purple', collect: 'orange' };

  /* ---------------- 列表 ---------------- */
  function taskCard(t) {
    const last = t.lastRun || arr(t.runs)[0] || null;
    const okFlag = last ? (last.ok ? (last.pushed ? 'green' : 'orange') : 'red') : 'gray';
    const okText = !last ? '未执行' : (last.ok ? (last.pushed ? '已推送' : '已生成·未推送') : '失败');
    const sched = t.schedule || {};
    const freqText = sched.freq === 'weekday' ? '每个工作日'
      : sched.freq === 'weekly' ? ('每周' + ['日', '一', '二', '三', '四', '五', '六'][sched.weekday || 0])
      : '每天';
    return '<div class="au-item">' +
      '<div class="au-item-h">' +
        '<b>' + esc(t.name) + '</b>' +
        (t.enabled ? '' : '<span class="au-off">已停用</span>') +
        App.badge(okText, okFlag) +
      '</div>' +
      '<div class="au-item-m">' +
        '<span class="au-tag ' + (KIND_TONE[t.kind] || '') + '">' + esc(kindName(t.kind)) + '</span>' +
        (t.agentKey ? '<span>' + esc(AGENTS[t.agentKey] || t.agentKey) + '</span>' : '') +
        '<span>' + esc(freqText) + ' ' + pad(sched.hour || 0) + ':' + pad(sched.minute || 0) + '</span>' +
        (t.channel && t.channel !== 'none'
          ? '<span>' + esc(CHANNELS[t.channel] || t.channel) + '</span>'
          : '<span style="color:#C24450">未配推送</span>') +
      '</div>' +
      (last && last.error ? '<div class="ap-task-err">' + esc(String(last.error).slice(0, 90)) + '</div>' : '') +
      (last && last.summary ? '<div class="au-sum">' + esc(String(last.summary).slice(0, 110)) + '</div>' : '') +
      '<div class="au-item-f">' +
        '<span class="ap-hint">下次：' + esc(t.nextRunText || '—') + '</span>' +
        '<span style="flex:1"></span>' +
        '<button class="btn xs" data-act="au.toggle" data-id="' + esc(t.id) + '" data-on="' + (t.enabled ? '0' : '1') + '">' +
          (t.enabled ? '停用' : '启用') + '</button>' +
        '<button class="btn xs" data-act="au.history" data-id="' + esc(t.id) + '">记录</button>' +
        '<button class="btn xs primary" data-act="au.run" data-id="' + esc(t.id) + '">' +
          (S.busy ? '执行中…' : '立即执行') + '</button>' +
        '<button class="btn xs" data-act="au.del" data-id="' + esc(t.id) + '">删除</button>' +
      '</div></div>';
  }

  function kindName(k) {
    return ({ report: '经营日报', agentAsk: 'Agent 分析', collect: '巡检采集' })[k] || k;
  }

  function listHtml() {
    if (!S.list.length) {
      return '<div class="au-empty"><b>还没有定时任务</b>' +
        '<div class="ap-hint">建一个任务，让 Agent 到点自动干活并把结论推给你，' +
        '比如「每天 9:00 让竞品监控帮我看看有没有人降价」。<br>' +
        '所有执行都会留记录，成功失败都看得见。</div></div>';
    }
    return '<div class="au-list">' + S.list.map(taskCard).join('') + '</div>';
  }

  /* ---------------- 新建 ---------------- */
  function newHtml() {
    const kinds = arr(S.meta && S.meta.kinds);
    const freqs = arr(S.meta && S.meta.freqs);
    return '<div class="au-new">' +
      '<label class="au-label">任务名称</label>' +
      '<input class="au-in" data-field="auName" placeholder="例如：每天看竞品有没有降价">' +

      '<label class="au-label">做什么</label>' +
      '<div class="au-kinds">' + kinds.map(function (k, i) {
        return '<label class="au-kind"><input type="radio" name="auKind" value="' + esc(k.id) + '"' +
          (i === 0 ? ' checked' : '') + ' data-act="au.pickkind">' +
          '<div><b>' + esc(k.name) + '</b><small>' + esc(k.desc) + '</small>' +
          (k.cost ? '<em>消耗积分</em>' : '') + '</div></label>';
      }).join('') + '</div>' +

      '<div class="au-row">' +
        '<div style="flex:1"><label class="au-label">由哪个 Agent 干</label>' +
        '<select class="au-in" data-field="auAgent">' +
        Object.keys(AGENTS).map(function (k) {
          return '<option value="' + esc(k) + '">' + esc(AGENTS[k]) + '</option>';
        }).join('') + '</select></div>' +
        '<div style="flex:1"><label class="au-label">推到哪个渠道</label>' +
        '<select class="au-in" data-field="auChannel">' +
        ['none', 'feishu', 'dingtalk', 'wecom'].map(function (k) {
          return '<option value="' + esc(k) + '">' + esc(CHANNELS[k]) + '</option>';
        }).join('') + '</select></div>' +
      '</div>' +

      '<label class="au-label">要问 Agent 的问题（仅「Agent 分析」需要）</label>' +
      '<textarea class="au-in au-ta" data-field="auQuestion" ' +
      'placeholder="例如：检查我的所有竞品今天有没有变化，重点说价格和 Listing"></textarea>' +

      '<div class="au-row">' +
        '<div><label class="au-label">频率</label>' +
        '<select class="au-in" data-field="auFreq">' +
        freqs.map(function (f) { return '<option value="' + esc(f.id) + '">' + esc(f.name) + '</option>'; }).join('') +
        '</select></div>' +
        '<div><label class="au-label">小时</label>' +
        '<input class="au-in" type="number" min="0" max="23" data-field="auHour" value="9"></div>' +
        '<div><label class="au-label">分钟</label>' +
        '<input class="au-in" type="number" min="0" max="59" data-field="auMin" value="0"></div>' +
      '</div>' +

      '<div class="au-note">ⓘ 定时任务依赖服务常驻运行；服务停止期间不会补跑，记录里能看出漏跑。</div>' +
      '<div class="au-actions">' +
        '<button class="btn" data-act="au.cancel">取消</button>' +
        '<button class="btn primary" data-act="au.save">创建任务</button>' +
      '</div></div>';
  }

  /* ---------------- 执行记录 ---------------- */
  function historyHtml(t) {
    const runs = arr(S.history);
    const head = '<div class="au-d-h"><button class="btn sm" data-act="au.back">← 返回</button>' +
      '<div><b>' + esc(t.name) + '</b><div class="ap-hint">最近 ' + runs.length + ' 次执行</div></div></div>';
    if (!runs.length) return head + '<div class="au-empty">这个任务还没执行过。</div>';
    return head + '<div class="au-runs">' + runs.map(function (r) {
      const okText = r.ok ? (r.pushed ? '已推送' : '已生成·未推送') : '失败';
      const tone = r.ok ? (r.pushed ? 'green' : 'orange') : 'red';
      return '<div class="au-run"><div class="au-run-h">' +
        '<b>' + esc(App.date(r.at)) + '</b>' + App.badge(okText, tone) +
        '<span class="ap-hint">' + (r.slot === 'auto' ? '自动' : '手动') +
        (r.ms ? ' · ' + Math.round(r.ms / 1000) + 's' : '') + '</span></div>' +
        (r.summary ? '<div class="au-sum">' + esc(String(r.summary).slice(0, 200)) + '</div>' : '') +
        (r.error ? '<div class="ap-task-err">' + esc(r.error) + '</div>' : '') +
        (r.pushError ? '<div class="ap-task-err">推送失败：' + esc(r.pushError) + '</div>' : '') +
        '</div>';
    }).join('') + '</div>';
  }

  /* ---------------- 渲染 ---------------- */
  function body() {
    if (S.loading) return '<div class="au-empty">正在读取定时任务…</div>';
    if (S.creating) return newHtml();
    if (S.open) return historyHtml(S.open);
    return '<div class="au-top"><div class="ap-hint">让 Agent 到点自动干活，并把真实结论推给你。</div>' +
      '<button class="btn primary sm" data-act="au.new">＋ 新建定时任务</button></div>' + listHtml();
  }

  function render() {
    App.modal({
      title: '自动化中心 · 定时任务与推送', cls: 'drawer wide',
      body: '<div class="au">' + body() + '</div>',
      footer: '<button class="btn" data-act="modal-close">关闭</button>'
    });
  }

  async function reload() {
    const r = await App.call('automation.list', {}, true);
    if (r && r.ok) { S.list = arr(r.tasks); S.meta = { kinds: r.kinds, freqs: r.freqs }; }
  }

  /* ---------------- 动作 ---------------- */
  function bind() {
    w.Views = w.Views || {};
    w.Views.actions = w.Views.actions || {};
    const A = (w.Views.actions.au = w.Views.actions.au || {});

    A['open'] = A['au.open'] = async function () {
      S.creating = false; S.open = null; S.loading = true;
      render();
      await reload();
      S.loading = false;
      render();
    };
    A['au.new'] = function () { S.creating = true; S.open = null; render(); };
    A['au.cancel'] = A['au.back'] = function () { S.creating = false; S.open = null; render(); };
    A['au.pickkind'] = function () { /* 仅用于选中样式，无需处理 */ };

    A['au.save'] = async function () {
      const val = function (f) {
        const el = document.querySelector('[data-field="' + f + '"]');
        return el ? String(el.value || '').trim() : '';
      };
      const kindEl = document.querySelector('input[name="auKind"]:checked');
      const payload = {
        name: val('auName'),
        kind: kindEl ? kindEl.value : 'report',
        agentKey: val('auAgent'),
        channel: val('auChannel'),
        question: val('auQuestion'),
        schedule: { freq: val('auFreq') || 'daily',
          hour: Number(val('auHour') || 9), minute: Number(val('auMin') || 0) }
      };
      if (!payload.name) return App.toast('请先给任务起个名字', 'error');
      const r = await App.call('automation.create', payload, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '创建失败', 'error');
      S.creating = false;
      await reload();
      render();
      App.toast('已创建，下次执行：' + (r.task && r.task.nextRunText));
    };

    A['au.toggle'] = async function (ds) {
      const r = await App.call('automation.update', { id: ds.id, enabled: ds.on === '1' }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '更新失败', 'error');
      await reload(); render();
      App.toast(ds.on === '1' ? '已启用' : '已停用');
    };

    A['au.run'] = async function (ds) {
      if (S.busy) return App.toast('正在执行中，请稍候');
      S.busy = true;
      render();
      const r = await App.call('automation.run', { id: ds.id }, true);
      S.busy = false;
      await reload();
      render();
      if (!r) return App.toast('执行失败', 'error');
      const run = r.run || {};
      if (run.ok) App.toast(run.pushed ? '已执行并推送' : (run.pushError ? '已生成，但推送失败' : '已执行'));
      else App.toast('执行失败：' + (run.error || '未知原因'), 'error');
    };

    A['au.history'] = async function (ds) {
      const t = S.list.find(function (x) { return x.id === ds.id; });
      const r = await App.call('automation.history', { id: ds.id, limit: 20 }, true);
      S.history = arr(r && r.runs);
      S.open = t || { name: '执行记录' };
      render();
    };

    A['au.del'] = async function (ds) {
      if (!w.confirm('删除这个定时任务？执行记录会一起删掉。')) return;
      const r = await App.call('automation.remove', { id: ds.id }, true);
      if (!r || !r.ok) return App.toast((r && r.error) || '删除失败', 'error');
      await reload(); render();
      App.toast('已删除');
    };
  }

  w.AutomationUI = { bind: bind, S: S, reload: reload };
})(window);
