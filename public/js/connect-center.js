/* 连接中心：模型 / MCP / 办公软件的统一连接入口
 *
 * 这一页的重点是「能不能直接填 Key」：
 *   文本模型 —— 选常用供应商（DeepSeek / 通义千问 / Kimi / 智谱 / OpenAI / 自定义），点「填 Key」就能填，填完真实测一次连通；
 *   图片模型 —— 直接列出常用图片模型（FLUX.1 Schnell、FLUX.2、gpt-image-1、Gemini、自定义），一条一个 Key，可并存并选当前。
 * 所有状态来自真实配置与真实调用；未配置不冒充可用。
 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  Views.actions.connect = Views.actions.connect || {};
  const C = Views.actions.connect;
  const S = {
    ss: null, ssOpen: false, ssResult: null,
    data: null, text: null, images: null, providers: [], presets: [],
    textForm: null, imgForm: null, busy: '', msg: null, testImg: null
  };

  function esc(x) { return App.esc(x); }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function badge(t, tone) { return '<span class="cx-badge ' + (tone || 'gray') + '">' + esc(t || '—') + '</span>'; }

  /* ---------------- 数据 ---------------- */
  async function load(force) {
    if (S.data && !force) return;
    const res = await Promise.all([
      App.call('res.dataSources', {}), App.call('llm.providers', {}), App.call('llm.image.list', {})
    ]);
    const ds = res[0], m = res[1], im = res[2];
    const sources = arr(ds && ds.sources);
    S.data = {
      mcps: sources.filter(function (s) { return /MCP|SP-API|Ads|ERP/i.test(s.name); }).map(function (s) {
        return { key: s.key, name: s.name, connected: s.connected, detail: s.detail, status: s.status };
      }),
      offices: [{ key: 'office', name: '飞书 / 钉钉 / 企业微信', connected: false, detail: '在 Agent 管理中心的「消息与汇报」里配置群机器人' }]
    };
    if (m && m.ok) { S.text = m.status; S.providers = arr(m.providers); }
    if (im && im.ok) { S.images = im.imageModels; S.presets = arr(im.imageModels.presets); }
    try {
      const v = await App.call('agentHub.view', { agent: 'chief' });
      const chs = arr(v && v.channels);
      if (chs.length) {
        S.data.offices = chs.map(function (c) {
          return { key: 'office:' + c.key, name: c.name, connected: !!c.connected,
            detail: c.connected ? '群机器人已连通' : '尚未配置 Webhook' };
        });
      }
    } catch (e) { /* 忽略 */ }
    App.renderIf('connect');
  }

  /* ---------------- 视图 ---------------- */
  Views.connect = function () {
    if (!S.data) return head() + '<div class="card"><div class="empty">正在读取连接状态…</div></div>';
    return head() + msgBar() + textCard() + imageCard() + otherCards() + ssPanel();
  };

  function head() {
    return '<div class="page-head"><div><h1 class="page-title">连接中心</h1>' +
      '<p class="page-desc">在这里直接填写文本模型与图片模型的 API Key；填完可测连通。状态如实展示，未配置不会冒充可用。</p></div>' +
      '<div class="og-head-actions"><button class="btn sm" data-act="conn.reload">↻ 刷新状态</button></div></div>';
  }

  function msgBar() {
    if (!S.msg) return '';
    return '<div class="card cx-msg ' + (S.msg.tone || 'ok') + '">' + esc(S.msg.text) + '</div>';
  }

  /* ---- 文本模型 ---- */
  function textCard() {
    const t = (S.text && S.text.text) || {};
    const ready = !!t.configured;
    const rows = S.providers.filter(function (p) {
      return ['deepseek', 'qwen', 'kimi', 'zhipu'].indexOf(p.key) >= 0 || p.active || p.configured;
    });
    const others = S.providers.filter(function (p) {
      return rows.indexOf(p) < 0;
    });
    const more = others.length
      ? '<details class="cx-more"><summary>更多供应商（OpenAI / Gemini / Claude / 自定义兼容接口）</summary>' +
        others.map(provRow).join('') + '</details>'
      : '';

    return '<section class="card cx-key-card">' +
      '<div class="cx-key-head"><div><b>文本模型</b>' +
      '<span class="cx-key-sub">负责标题、五点、关键词、策划与 A+ 文案的生成</span></div>' +
      badge(ready ? '已配置 · ' + (t.providerName || '') : '未配置', ready ? 'green' : 'red') + '</div>' +
      (ready ? '<div class="cx-key-cur">当前使用 <b>' + esc(t.providerName || '') + '</b>' +
        '<code>' + esc(t.model || '') + '</code>' + (t.endpoint ? '<span>' + esc(t.endpoint) + '</span>' : '') + '</div>'
        : '<div class="cx-key-warn">还没有文本模型，文案类功能无法运行。选一个常用供应商，点「填 Key」即可。</div>') +
      '<div class="cx-prov-list">' + rows.map(provRow).join('') + more + '</div>' +
      (S.textForm ? textForm() : '') +
      '</section>';
  }

  function provRow(p) {
    const isActive = !!p.active;
    const models = arr(p.models);
    return '<div class="cx-prov' + (isActive ? ' on' : '') + '">' +
      '<div class="cx-prov-main"><b>' + esc(p.name) + '</b>' +
      '<span>' + (p.configured
        ? 'Key 已保存 ' + esc(p.apiKeyMasked || '') + (p.model ? ' · ' + esc(p.model) : '')
        : '未填写 Key') + '</span></div>' +
      '<div class="cx-prov-ops">' +
      (isActive ? badge('当前使用', 'purple')
        : (p.configured ? '<button class="btn xs" data-act="conn.text.active" data-k="' + esc(p.key) + '">设为当前</button>' : '')) +
      '<button class="btn xs' + (p.configured ? '' : ' primary') + '" data-act="conn.text.edit" data-k="' + esc(p.key) + '">' +
      (p.configured ? '更换 Key' : '填 Key') + '</button>' +
      (p.configured ? '<button class="btn xs" data-act="conn.text.test" data-k="' + esc(p.key) + '">测试</button>' : '') +
      '</div></div>' +
      (models.length ? '<div class="cx-prov-models">' + models.map(function (m) {
        const id = m.id || m;
        const name = m.name || m;
        return '<button class="cx-chip' + (p.model === id ? ' on' : '') + '" data-act="conn.text.model" data-k="' + esc(p.key) +
          '" data-m="' + esc(id) + '">' + esc(name) + '</button>';
      }).join('') + '</div>' : '');
  }

  function textForm() {
    const f = S.textForm;
    const prov = S.providers.find(function (p) { return p.key === f.provider; }) || {};
    const models = arr(prov.models);
    return '<div class="cx-form-inline">' +
      '<div class="cx-form-t"><b>填写 ' + esc(prov.name || '') + ' 的 API Key</b>' +
      '<button class="btn xs" data-act="conn.text.cancel">取消</button></div>' +
      (f.error ? '<div class="cx-form-err">' + esc(f.error) + '</div>' : '') +
      '<div class="cx-form-row"><label>API Key</label>' +
      '<input class="input" id="cxTextKey" type="password" autocomplete="off" placeholder="' +
      esc(prov.keyHint || '粘贴 API Key') + '" /></div>' +
      (models.length
        ? '<div class="cx-form-row"><label>模型</label><select class="input" id="cxTextModel">' + models.map(function (m) {
          const id = m.id || m, name = m.name || m;
          return '<option value="' + esc(id) + '"' + (f.model === id ? ' selected' : '') + '>' + esc(name) + (m.note ? ' · ' + esc(m.note) : '') + '</option>';
        }).join('') + '</select></div>'
        : '<div class="cx-form-row"><label>模型 ID / 接口地址</label><div class="cx-form-2col">' +
          '<input class="input" id="cxTextModel" value="' + esc(f.model || '') + '" placeholder="如 deepseek-chat" />' +
          '<input class="input" id="cxTextEndpoint" value="' + esc(f.endpoint || '') + '" placeholder="https://api.example.com/v1" /></div></div>') +
      '<div class="cx-form-foot"><button class="btn primary sm" data-act="conn.text.save">' +
      (S.busy === 'text' ? '验证中…' : '保存并测试连通') + '</button>' +
      '<span class="cx-form-hint">保存后会真实发一次最小请求验证；失败会给出原因，不会假装成功。</span></div>' +
      '</div>';
  }

  /* ---- 图片模型 ---- */
  function imageCard() {
    const im = S.images;
    if (!im) return '';
    const ready = !!im.configured;
    const list = arr(im.list);
    const presets = arr(im.presets);
    const rows = list.length ? list.map(function (m) {
      return '<div class="cx-img-row' + (m.active ? ' on' : '') + '">' +
        '<div class="cx-img-main"><b>' + esc(m.name) + '</b>' +
        '<span>' + esc(m.model) + (m.accountId ? ' · 账户 ' + esc(String(m.accountId).slice(0, 8)) + '…' : '') + '</span>' +
        '<em>' + (m.configured ? 'Key ' + esc(m.apiKeyMasked || '') : '未填 Key') + '</em></div>' +
        '<div class="cx-prov-ops">' +
        (m.active ? badge('当前出图', 'purple') : '<button class="btn xs" data-act="conn.img.active" data-id="' + esc(m.id) + '">设为当前</button>') +
        '<button class="btn xs" data-act="conn.img.edit" data-id="' + esc(m.id) + '">换 Key</button>' +
        '<button class="btn xs"' + (S.busy === 'imgtest:' + m.id ? ' disabled' : '') +
          ' data-act="conn.img.test" data-id="' + esc(m.id) + '">' +
          (S.busy === 'imgtest:' + m.id ? '出图中…' : '测试出图') + '</button>' +
        '<button class="btn xs" data-act="conn.img.remove" data-id="' + esc(m.id) + '">删除</button>' +
        '</div></div>';
    }).join('') : '';

    const quick = S.imgForm ? '' : '<div class="cx-img-add"><span>添加常用图片模型：</span>' +
      presets.filter(function (p) { return !list.some(function (m) { return m.preset === p.key; }); }).map(function (p) {
        return '<button class="btn xs" data-act="conn.img.add" data-k="' + esc(p.key) + '">＋ ' + esc(btnName(p.key) || p.name) + '</button>';
      }).join('') + '</div>';

    return '<section class="card cx-key-card">' +
      '<div class="cx-key-head"><div><b>图片模型</b>' +
      '<span class="cx-key-sub">负责 7 张商品主图与 A+ 配图的真实出图；可并存多个，选一条作为当前</span></div>' +
      badge(ready ? '已配置 ' + list.length + ' 条' : '未配置', ready ? 'green' : 'red') + '</div>' +
      (ready ? '' : '<div class="cx-key-warn">还没有图片模型。商品图与 A+ 只会产出策划与提示词，不会用占位图冒充已出图。</div>') +
      (rows ? '<div class="cx-img-list">' + rows + '</div>' : '') +
      testPreview() +
      quick + (S.imgForm ? imgForm() : '') +
      '</section>';
  }

  /* 测试出图成功后，把真实返回的图直接展示出来，让「出图」看得见 */
  function testPreview() {
    const t = S.testImg;
    if (!t) return '';
    const src = t.url ? t.url : (t.b64 ? 'data:image/jpeg;base64,' + t.b64 : '');
    if (!src) return '';
    return '<div class="cx-test-preview"><div class="cx-test-preview-hd"><b>测试出图结果</b>' +
      '<span>' + esc(t.model || '') + ' · ' + esc(t.size || '') + '</span>' +
      '<button class="btn xs" data-act="conn.img.testclose">收起</button></div>' +
      '<img src="' + esc(src) + '" alt="测试出图结果" />' +
      '<div class="cx-test-preview-ft">这张图仅是连通测试，不计入任何项目；正式出图请在图片生成页使用。</div></div>';
  }

  function imgForm() {
    const f = S.imgForm;
    const pre = arr(S.presets).find(function (p) { return p.key === f.preset; }) || {};
    const isCf = /^cf-/.test(f.preset || '') || pre.apiType === 'cfai';
    return '<div class="cx-form-inline">' +
      '<div class="cx-form-t"><b>填写 ' + esc(btnName(f.preset) || pre.name || '') + ' 的 API Key</b>' +
      '<button class="btn xs" data-act="conn.img.cancel">取消</button></div>' +
      (f.error ? '<div class="cx-form-err">' + esc(f.error) + '</div>' : '') +
      (pre.note ? '<div class="cx-form-note">' + esc(pre.note) + '</div>' : '') +
      '<div class="cx-form-row"><label>API Key</label>' +
      '<input class="input" id="cxImgKey" type="password" autocomplete="off" placeholder="' +
      (f.id ? '留空表示不修改现有 Key' : '粘贴该服务的 API Key') + '" /></div>' +
      (isCf
        ? '<div class="cx-form-row"><label>账户 ID</label>' +
          '<input class="input" id="cxImgAccount" value="' + esc(f.accountId || '') + '" placeholder="Cloudflare Account ID（32 位）" />' +
          '<div class="cx-form-hint">Cloudflare 出图需要账户 ID：控制台 Overview 页右侧可复制。</div></div>'
        : '') +
      '<details class="cx-form-adv"><summary>高级（模型 ID / 接口地址）</summary>' +
      '<div class="cx-form-2col"><input class="input" id="cxImgModel" value="' + esc(f.model || pre.model || '') + '" placeholder="模型 ID" />' +
      '<input class="input" id="cxImgEndpoint" value="' + esc(f.endpoint || pre.endpoint || '') + '" placeholder="接口地址" /></div></details>' +
      '<div class="cx-form-foot"><button class="btn primary sm" data-act="conn.img.save">' +
      (S.busy === 'img' ? '保存中…' : '保存') + '</button>' +
      '<span class="cx-form-hint">保存后点「测试出图」会真出一张图验证。</span></div>' +
      '</div>';
  }
  function btnName(key) {
    return ({ 'cf-flux-schnell': 'FLUX.1 Schnell', 'cf-flux-2-pro': 'FLUX.2 [pro]', bfl: 'FLUX.1 Schnell（BFL）',
      openai: 'gpt-image-1', gemini: 'Gemini 图像', custom: '自定义' })[key] || '';
  }

  /* ---- 其它连接 ---- */
  function otherCards() {
    const groups = [
      { title: 'MCP 数据源', items: arr(S.data.mcps) },
      { title: '办公软件', items: arr(S.data.offices) }
    ];
    return groups.map(function (g) {
      return '<section class="card"><div class="home-sec-head"><div class="home-sec-title"><b>' + g.title + '</b>' +
        '<small>' + g.items.filter(function (i) { return i.connected; }).length + ' / ' + g.items.length + ' 已连接</small></div></div>' +
        '<div class="src-list">' + (g.items.length ? g.items.map(function (i) {
          return '<div class="src-row"><span class="src-dot ' + (i.connected ? 'on' : 'off') + '"></span>' +
            '<div class="src-main"><b>' + esc(i.name) + '</b><span>' + esc(i.detail || '') + '</span></div>' +
            badge(i.connected ? '已连接' : (i.status || '未配置'), i.connected ? 'green' : (i.status === '未接入' ? 'gray' : 'orange')) +
            (i.status === '未接入' ? '<span class="hint">需商家授权后接入</span>'
              : '<button class="btn sm" data-act="conn.open" data-key="' + esc(i.key) + '">' +
                (i.connected ? '修改配置' : '去配置') + ' ›</button>') + '</div>';
        }).join('') : '<div class="empty">暂无</div>') + '</div></section>';
    }).join('');
  }

  /* ---------------- 动作 ---------------- */
  C['conn.reload'] = async function () { await load(true); App.toast('连接状态已刷新', 'ok'); };

  C['conn.text.edit'] = function (ds) {
    const p = S.providers.find(function (x) { return x.key === ds.k; }) || {};
    const models = arr(p.models);
    S.textForm = { provider: ds.k, model: p.model || (models[0] && (models[0].id || models[0])) || '', endpoint: p.endpoint || '' };
    S.imgForm = null; S.msg = null;
    App.render();
  };
  C['conn.text.cancel'] = function () { S.textForm = null; App.render(); };
  C['conn.text.active'] = async function (ds) {
    const r = await App.call('llm.active', { provider: ds.k });
    if (!r.ok) return App.toast(r.error || '切换失败', 'error');
    await load(true); App.toast('已切换文本模型', 'ok');
  };
  C['conn.text.model'] = async function (ds) {
    const r = await App.call('llm.select', { provider: ds.k, model: ds.m });
    if (!r.ok) return App.toast(r.error || '切换失败', 'error');
    await load(true); App.toast('已切到 ' + ds.m, 'ok');
  };
  C['conn.text.test'] = async function (ds) {
    S.msg = { tone: 'warn', text: '正在用 ' + ds.k + ' 真实发一次请求验证…' }; App.render();
    const r = await App.call('llm.testProvider', { provider: ds.k });
    S.msg = r && r.ok
      ? { tone: 'ok', text: '连通正常：' + (r.model || '') + ' 已真实返回内容。' }
      : { tone: 'warn', text: '测试失败：' + ((r && r.error) || '未知原因') };
    App.render();
  };
  C['conn.text.save'] = async function () {
    const f = S.textForm;
    if (!f) return;
    const keyEl = document.getElementById('cxTextKey');
    const key = (keyEl && keyEl.value) || '';
    const modelEl = document.getElementById('cxTextModel');
    const epEl = document.getElementById('cxTextEndpoint');
    const model = modelEl ? modelEl.value : f.model;
    const endpoint = epEl ? epEl.value : f.endpoint;
    if (!String(key).trim()) { S.textForm.error = '请先粘贴 API Key'; return App.render(); }
    S.busy = 'text'; S.textForm.error = null; App.render();
    const r = await App.call('llm.save', { provider: f.provider, apiKey: String(key).trim(), model: model, endpoint: endpoint, active: true });
    if (!r.ok) { S.busy = ''; S.textForm.error = r.error || '保存失败'; return App.render(); }
    const t = await App.call('llm.testProvider', { provider: f.provider });
    S.busy = '';
    S.textForm = null;
    await load(true);
    S.msg = t && t.ok
      ? { tone: 'ok', text: '文本模型已生效：' + (t.providerName || '') + ' / ' + (t.model || '') + '，已真实返回结果。' }
      : { tone: 'warn', text: 'Key 已保存，但测试请求未通过：' + ((t && t.error) || '未知原因') + '。请检查余额或 Key 权限。' };
    App.render();   /* load() 里已渲染过一次，此时才有结果文案，需要再绘一次 */
    App.toast(t && t.ok ? '文本模型已连通' : 'Key 已保存，但连通测试失败', t && t.ok ? 'ok' : 'error');
  };

  C['conn.img.add'] = function (ds) {
    const pre = arr(S.presets).find(function (p) { return p.key === ds.k; }) || {};
    S.imgForm = { preset: ds.k, model: pre.model || '', endpoint: pre.endpoint || '', accountId: '' };
    S.textForm = null; S.msg = null;
    App.render();
  };
  C['conn.img.edit'] = function (ds) {
    const m = arr(S.images && S.images.list).find(function (x) { return x.id === ds.id; }) || {};
    S.imgForm = { id: m.id, preset: m.preset, model: m.model, endpoint: m.endpoint, accountId: m.accountId || '' };
    S.textForm = null; S.msg = null;
    App.render();
  };
  C['conn.img.cancel'] = function () { S.imgForm = null; App.render(); };
  C['conn.img.save'] = async function () {
    const f = S.imgForm;
    if (!f) return;
    const keyEl = document.getElementById('cxImgKey');
    const key = ((keyEl && keyEl.value) || '').trim();
    const accEl = document.getElementById('cxImgAccount');
    const acc = ((accEl && accEl.value) || '').trim();
    const modelEl = document.getElementById('cxImgModel');
    const model = ((modelEl && modelEl.value) || f.model || '').trim();
    const epEl = document.getElementById('cxImgEndpoint');
    const ep = ((epEl && epEl.value) || f.endpoint || '').trim();
    if (!key && !f.id) { S.imgForm.error = '请粘贴 API Key'; return App.render(); }
    if (/^cf-/.test(f.preset || '') && !acc && !f.id) { S.imgForm.error = 'Cloudflare 模型需要 Account ID'; return App.render(); }
    S.busy = 'img'; S.imgForm.error = null; App.render();
    const r = await App.call('llm.image.save', { id: f.id, preset: f.preset, apiKey: key, accountId: acc,
      model: model, endpoint: ep, active: !f.id });
    S.busy = '';
    if (!r.ok) { S.imgForm.error = r.error || '保存失败'; return App.render(); }
    S.imgForm = null;
    await load(true);
    S.msg = { tone: 'ok', text: '图片模型已保存。点「测试出图」可真实出一张图验证（会产生一次调用费用）。' };
    App.render();
    App.toast('图片模型已保存', 'ok');
  };
  C['conn.img.active'] = async function (ds) {
    const r = await App.call('llm.image.active', { id: ds.id });
    if (!r.ok) return App.toast(r.error || '切换失败', 'error');
    await load(true); App.toast('已切为当前出图模型', 'ok');
  };
  C['conn.img.remove'] = async function (ds) {
    if (!w.confirm('删除这个图片模型？已生成的图片不受影响。')) return;
    const r = await App.call('llm.image.remove', { id: ds.id });
    if (!r.ok) return App.toast(r.error || '删除失败', 'error');
    await load(true); App.render();
  };
  C['conn.img.test'] = async function (ds) {
    if (S.busy && S.busy.indexOf('imgtest:') === 0) return; /* 防重复点击 */
    S.testImg = null;
    S.busy = 'imgtest:' + ds.id;
    S.msg = { tone: 'warn', text: '正在出测试图…不同模型耗时差异较大，通常需要 10 秒到 2 分钟，请勿关闭页面或重复点击。' };
    App.render();
    const r = await App.call('llm.image.test', { id: ds.id });
    S.busy = '';
    if (r && r.ok && (r.b64 || r.url)) {
      S.testImg = { b64: r.b64, url: r.url, model: r.model, size: r.size };
      S.msg = { tone: 'ok', text: '出图成功：' + (r.model || '') + ' 已真实返回一张测试图，见下方预览。' };
    } else {
      S.testImg = null;
      S.msg = { tone: 'warn', text: '出图失败：' + ((r && r.error) || '模型未返回图片，请检查 Key 权限、账户 ID 与余额后重试。') };
    }
    App.render();
  };
  C['conn.img.testclose'] = function () { S.testImg = null; App.render(); };

  C['conn.open'] = function (ds) {
    const key = ds.key || '';
    /* 卖家精灵 MCP 就地配置：填密钥 + 测试连接，不用跳页面 */
    if (key === 'sellersprite') { openSsPanel(); return; }
    if (key.indexOf('office') === 0) return App.navigateView('agent-center');
    if (key === 'xiyou') { App.toast('西柚 MCP 的 Token 在「Agent 管理中心」维护'); return; }
    App.navigateView('modelconfig');
  };

  /* ---------------- 卖家精灵 MCP 配置面板 ---------------- */
  async function openSsPanel() {
    const r = await App.call('mcp.status', { key: 'sellersprite' });
    S.ss = r && r.ok ? r : null;
    S.ssOpen = true;
    S.ssResult = null;
    App.render();
  }
  C['ss.close'] = function () { S.ssOpen = false; S.ssResult = null; App.render(); };
  C['ss.save'] = async function () {
    const el = document.getElementById('ssKey');
    const v = el ? el.value.trim() : '';
    if (!v) return App.toast('请填入密钥', 'error');
    const r = await App.call('mcp.save', { key: 'sellersprite', secretKey: v, enabled: true });
    if (!r || !r.ok) return App.toast((r && r.error) || '保存失败', 'error');
    S.ss = r.status;
    App.toast('密钥已保存（脱敏显示）');
    App.render();
    await load(true);
  };
  C['ss.test'] = async function () {
    App.toast('正在连接卖家精灵 MCP…');
    const r = await App.call('mcp.test', { key: 'sellersprite' });
    S.ssResult = r;
    if (r && r.ok) App.toast(r.message);
    else App.toast((r && r.error) || '连接失败', 'error');
    App.render();
  };
  C['ss.tools'] = async function () {
    App.toast('正在获取工具清单…');
    const r = await App.call('mcp.tools', { key: 'sellersprite' });
    S.ssResult = r;
    if (r && r.ok) App.toast('共 ' + r.count + ' 个工具');
    else App.toast((r && r.error) || '获取失败', 'error');
    App.render();
  };
  C['ss.clear'] = async function () {
    const r = await App.call('mcp.save', { key: 'sellersprite', secretKey: '__clear__', enabled: false });
    if (r && r.ok) { S.ss = r.status; S.ssResult = null; App.toast('已清除密钥'); }
    App.render();
    await load(true);
  };

  function ssPanel() {
    if (!S.ssOpen) return '';
    const d = S.ss || {};
    const res = S.ssResult;
    return '<div class="cx-mask" data-act="ss.close"></div>' +
      '<div class="cx-drawer"><div class="cx-dr-h"><b>卖家精灵 MCP</b>' +
      '<button class="cx-dr-x" data-act="ss.close">✕</button></div>' +
      '<div class="cx-dr-body">' +
      '<div class="cx-license">' + esc(d.license || '') + '</div>' +
      '<div class="cx-field"><label>密钥（secret-key）</label>' +
      '<input class="input" id="ssKey" placeholder="粘贴密钥，已有密钥不用重复填" />' +
      '<span class="cx-hint">' + esc(d.hint || '') + '</span></div>' +
      (d.masked ? '<div class="cx-cur">当前已保存：<code>' + esc(d.masked) + '</code>' +
        (d.ready ? ' <i class="cx-ok">已启用</i>' : ' <i class="cx-off">未启用</i>') + '</div>' : '') +
      '<div class="cx-field"><label>服务地址（一般不用改）</label>' +
      '<input class="input" value="' + esc(d.endpoint || '') + '" readonly /></div>' +
      '<div class="cx-ops">' +
      '<button class="btn primary sm" data-act="ss.save">保存密钥</button>' +
      '<button class="btn sm" data-act="ss.test"' + (d.ready ? '' : ' disabled') + '>测试连接</button>' +
      '<button class="btn sm" data-act="ss.tools"' + (d.ready ? '' : ' disabled') + '>获取工具清单</button>' +
      (d.masked ? '<button class="btn sm ghost" data-act="ss.clear">清除密钥</button>' : '') +
      '</div>' +
      (res ? ssResultBlock(res) : '') +
      '<div class="cx-note">密钥保存在服务端，界面只显示脱敏值，不会写进日志。' +
      '没有密钥时选品助手会用演示数据，并在结果上标明「演示数据」。</div>' +
      '</div></div>';
  }

  function ssResultBlock(r) {
    if (!r) return '';
    if (!r.ok) {
      return '<div class="cx-result bad"><b>连接失败</b><p>' + esc(r.error || '') + '</p>' +
        (r.hint ? '<p class="cx-hint">' + esc(r.hint) + '</p>' : '') + '</div>';
    }
    const core = arr(r.coreTools);
    const miss = arr(r.missingCore);
    return '<div class="cx-result ok"><b>' + esc(r.message || '连接成功') + '</b>' +
      (core.length ? '<p>选品核心工具已就绪：' + core.map(function (x) {
        return '<code>' + esc(x) + '</code>';
      }).join(' ') + '</p>' : '') +
      (miss.length ? '<p class="cx-hint">未发现：' + esc(miss.join('、')) +
        '（可能当前套餐未开通，相关功能会提示数据缺失）</p>' : '') +
      (arr(r.tools).length ? '<div class="cx-toolgrid">' + r.tools.slice(0, 30).map(function (t) {
        return '<span class="cx-tool" title="' + esc(t.description || '') + '">' + esc(t.name) + '</span>';
      }).join('') + '</div>' : '') +
      '</div>';
  }
  C['conn.go'] = function (ds) { if (ds.view) App.navigateView(ds.view); };

  Views.bind = Views.bind || {};
  Views.bind.connect = function () {
    load();
    if (/[?&]ss=1/.test(String(location.hash || ''))) setTimeout(openSsPanel, 300);
  };

  w.ConnectCenter = { state: S };
})(window);
