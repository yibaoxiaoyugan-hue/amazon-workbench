/* Agent 页面自动接入层
 *
 * 目标：不改各页面自身的渲染代码，也能在每个 Agent 页面右侧挂上可收起的对话面板。
 * 做法：
 *   1) 把页面原始 render 函数包一层，输出「主内容 + 右侧面板」
 *   2) Agent 回答基于当前页面渲染出的真实文本做提取，不编造数字
 *   3) 每页有自己的一句话定位与推荐问题
 */
(function (w) {
  'use strict';
  const App = w.App;

  /* 每个 Agent 页面的元信息与推荐问题
   * 快捷问题必须贴合该 Agent 的真实职责与工具权限，不能互相串岗：
   * 竞品监控不回答销量、Listing 不回答运营异常、供应链不回答广告。 */
  const META = {
    'competitor-monitor': {
      name: 'asin竞品监控 Agent', role: '竞品变化监控与竞争影响分析',
      hint: '我盯着竞品的价格、促销与 Listing 变化，有异常直接告诉你。',
      askHint: '例如：B0XXXXXXXX 最近改了什么？',
      quick: ['检查我的所有竞品今天有没有变化', '有哪些竞品最近降价了？',
        '这个竞品改过哪些 Listing 内容？', '竞品变化对我的产品有什么影响？']
    },
    monitor: {
      name: '我的 ASIN 巡检 Agent', role: '每日异常巡检与问题定位',
      hint: '我可以汇总今天的巡检结果，指出需要优先处理的异常。',
      askHint: '例如：今天哪些商品需要先处理？',
      quick: ['帮我总结今天的巡检情况', '哪些 ASIN 有计划不符？', '价格异常的商品有哪些？', '当前覆盖多少个 ASIN？'],
      resizable: true
    },
    /* 选品助手（新六页签版）。命名沿用 sa 视图，避免和旧 selection 冲突。 */
    selAssist: {
      name: '选品 Agent', role: '商机发现、候选管理、市场调研与选品决策',
      hint: '我能跑八种选品模式、查评分依据、把产品加入候选池，也能帮你算利润和风险。',
      askHint: '例如：帮我找日本站上架 180 天内、月销 300+ 的新品',
      quick: ['帮我找日本站新品黑马', '只看售价 5000 日元以上的',
        '把前三个加入候选池', '为什么这个产品评分高？', '对比前三个产品']
    },
    listing: {
      name: 'Listing 生成 Agent', role: 'Listing 诊断、优化与文案生成',
      hint: '我可以基于真实 Listing 内容诊断问题，并给出改写方向。',
      askHint: '例如：把第二条卖点改成日语',
      quick: ['诊断一下当前 Listing 有什么问题', '帮我改写五点描述', '标题还能怎么优化？',
        '这份文案有合规风险吗？']
    },
    analytics: {
      name: '广告优化 Agent', role: 'SP 广告诊断与投放优化',
      hint: '我可以分析 ACoS、CPC 与关键词表现，给出投放建议。',
      askHint: '例如：哪些搜索词该否掉？',
      quick: ['哪些搜索词在浪费预算？', 'ACoS 为什么偏高？',
        '哪些关键词值得加大投放？', '帮我看看广告预算怎么分']
    },
    /* 备货发货助手。历史上这个页面叫 inventory（供应链助手），
       页面 view 改名 supply 后这里没跟着改，导致右侧 Agent 面板整块消失。
       以后页面 view 改名，务必同步这张表。 */
    supply: {
      name: '备货发货 Agent', role: '库存健康、备货计算、采购与在途跟进',
      hint: '我能算备货量、对比物流方案、跟进采购交期，也能帮你查放量前库存够不够。',
      askHint: '例如：VIMO C 广告要加 30% 预算，库存撑得住吗？',
      quick: ['哪些产品快断货了？', '下月日本站做 7 天活动、销量翻 3 倍，库存够吗？',
        '现在该补哪些货、补多少？', '哪些产品要断货，需要提醒广告助手降预算？',
        '这次发货走海运还是空运？']
    },
    inventory: {
      /* 兼容旧链接（#inventory）：保留同一份配置，避免老入口没有面板 */
      name: '备货发货 Agent', role: '库存健康、备货计算、采购与在途跟进',
      hint: '我能算备货量、对比物流方案、跟进采购交期。',
      askHint: '例如：哪些产品快断货了？',
      quick: ['哪些产品快断货了？', '现在该补哪些货、补多少？', '帮我看看在途货件']
    },
    'keyword-monitor': {
      name: '关键词监控 Agent', role: '自然排名与广告表现追踪',
      hint: '我追踪关键词排名变化，并关联你的运营操作评估效果。',
      askHint: '例如：哪些词的排名掉了？',
      quick: ['哪些关键词排名掉了？', '这周排名变化最大的是哪些词？',
        '有哪些新的关键词机会？', '我的运营动作对排名有影响吗？']
    },
    selection: {
      name: '选品助手 Agent', role: '选品研究、市场机会与利润测算',
      hint: '告诉我站点、类目、价格带和利润率要求，我会建选品任务并逐步分析机会与风险。',
      askHint: '例如：帮我找日本站 30 美元以内的无线麦克风机会',
      quick: ['现在有哪些选品任务？', '帮我测算一下这个售价的利润',
        '日本站麦克风市场有什么机会？', '这个产品值不值得开发？']
    },
    launch: {
      name: '新品开发 Agent', role: '新品上市编排与阶段推进',
      hint: '我可以检查上市阶段完成度，指出卡点。',
      askHint: '例如：这个新品卡在哪个阶段？',
      quick: ['这个新品卡在哪个阶段？', '上市前还缺哪些准备？',
        '下一步该做什么？', '哪些环节有风险？']
    },
    'ai-assistant': {
      name: 'AI 总司令 Agent', role: '统筹、派发、汇总与汇报',
      hint: '告诉我一个目标，我会拆成子任务、派给对应业务 Agent，再汇总真实结果给你。',
      askHint: '例如：帮我开发一款适合日本站的无线麦克风',
      quick: ['今天店铺有哪些异常？', '帮我开发一款日本站无线麦克风',
        '汇总本周各 Agent 的成果', '哪些事最该先处理？']
    }
  };

  function arr(x) { return Array.isArray(x) ? x : []; }
  function esc(x) { return App.esc(x); }

  /* 从页面实际渲染出的 DOM 文本里提取要点，保证回答有据可依 */
  function snapshotOf(view) {
    const root = document.getElementById('view-root');
    const main = root && root.querySelector('.ap-layout-main');
    const txt = (main || root || {}).innerText || '';
    return String(txt).replace(/\s+\n/g, '\n').trim();
  }

  /* 抓关键数字行：形如「123」+ 标签的指标卡 */
  function grabMetrics(view) {
    const root = document.getElementById('view-root');
    const main = root && root.querySelector('.ap-layout-main');
    const box = main || root;
    if (!box) return [];
    const out = [];
    /* 通用指标卡：.cm-kpi / .home-metric / .kc-metric 等 */
    Array.prototype.forEach.call(
      box.querySelectorAll('.cm-kpi, .home-metric, .kc-metric, .dops-kpi, .an-kpi, .kpi'),
      function (el) {
        const t = (el.innerText || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
        if (t.length >= 2) out.push({ label: t[0], value: t[1] });
      }
    );
    return out.slice(0, 8);
  }


  /* 包装一个页面的 render，让它输出「主内容 + 右侧面板」 */
  function wrap(view) {
    if (!w.AgentPanel) return false;
    const meta = META[view];
    if (!meta) return false;
    /* 已手动接入的页面（页面自己已经输出 ap-layout）不重复包 */
    if (view === 'competitor-monitor') return false;
    /* AI 总司令页自己已有完整的中部对话框（含快捷指令、执行过程、推送），
       再叠一个右侧面板就是两个聊天框，纯属累赘 → 不挂面板。 */
    if (view === 'ai-assistant') return false;
    const orig = w.Views[view];
    if (typeof orig !== 'function' || orig.__apWrapped) return false;

    const wrapped = function () {
      const inner = orig.apply(this, arguments) || '';
      /* 页面自己已经用了 ap-layout 就不再包（只认 class 里的完整类名，
         避免 lg-ap-layout 这类同前缀类名被误判成已接入） */
      if (/class="ap-layout[\s"]/.test(inner)) return inner;
      const panel = w.AgentPanel.render({
        view: view, name: meta.name, role: meta.role, avatar: '✦', hint: meta.hint,
        askHint: meta.askHint, quick: meta.quick, steps: null
      });
      /* 可拖拽页面：主内容与面板之间加一条分界线，拖到最左侧即可收起 */
      const ps = w.AgentPanel.st(view);
      const divider = (meta.resizable && ps && ps.open !== false)
        ? '<div class="ap-divider" data-ap-divider="' + view + '" title="拖动调整宽度，向左拖到底可收起"><i></i></div>'
        : '';
      return '<div class="ap-layout' + (meta.resizable ? ' ap-resizable' : '') + '">' +
        '<div class="ap-layout-main">' + inner + '</div>' + divider + panel + '</div>';
    };
    wrapped.__apWrapped = true;
    w.Views[view] = wrapped;
    return true;
  }

  /* 初始化：为所有 Agent 页面接入面板 */
  function init() {
    if (!w.AgentPanel) return;
    Object.keys(META).forEach(function (v) {
      wrap(v);
      const A = (w.Views.actions && w.Views.actions[v]) || {};
      w.AgentPanel.bindActions(A);
      w.AgentPanel.meta(v, Object.assign({}, META[v], { view: v }));
      /* 上下文：交给各页面自己提供真实数据；没有提供时用 DOM 文本兜底 */
      w.AgentPanel.context(v, function () { return collectContext(v); });
    });
  }

  /* 为每个页面准备真实上下文。优先用页面模块暴露的 state，取不到就解析 DOM */
  function collectContext(view) {
    const ctx = { 页面: (META[view] || {}).name || view, 时间: new Date().toISOString().slice(0, 16) };
    /* 页面模块状态：这些是真实的业务数据对象 */
    try {
      if (view === 'competitor-monitor' && w.CompetitorMonitor) {
        const c = w.CompetitorMonitor;
        const g = c.list && c.list.groups ? c.list.groups : [];
        ctx.监控组数 = g.length;
        ctx.监控组 = g.slice(0, 5).map(function (x) {
          return { 名称: x.name || x.title, 自家ASIN: x.ownAsin, 竞品数: x.competitorCount };
        });
        if (c.detail) {
          const d = c.detail;
          ctx.当前监控组 = {
            自家产品: d.own ? { ASIN: d.own.asin, 标题: (d.own.title || '').slice(0, 50), 售价: d.own.price } : null,
            竞品: arr(d.competitors).slice(0, 5).map(function (x) {
              return { ASIN: x.asin, 标题: (x.title || '').slice(0, 40), 售价: x.price };
            }),
            变化事件: arr(d.events).slice(0, 8).map(function (e) {
              return { 标签: e.label, 内容: (e.change || {}).text, 风险: e.riskLabel };
            }),
            飞书已连接: !!(d.office && d.office.connected)
          };
        }
      }
      if (view === 'monitor') {
        const s = (App.state || {});
        ctx.页面 = 'asin巡检 Agent';
        ctx.监控ASIN数 = arr(s.products).filter(function (p) { return p && p.enabled !== false; }).length;
        ctx.KPI = s.kpis || null;
        ctx.未处理异常 = arr(s.mismatches).filter(function (m) {
          return m && m.status !== '已忽略' && m.status !== '已解决';
        }).slice(0, 10).map(function (m) {
          return { ASIN: m.asin, 类型: m.typeLabel, 级别: m.severity, 状态: m.status, 说明: m.description };
        });
      }
      if (view === 'keyword-monitor' && w.KeywordCenter) {
        const k = w.KeywordCenter;
        const d = k.tab === 'seo' ? k.data : k.adsData;
        if (d) {
          ctx.页面Tab = k.tab;
          ctx.产品 = d.context && d.context.product ? d.context.product.name : null;
          ctx.指标 = d.metrics;
          ctx.关键词 = arr(d.keywords).slice(0, 12).map(function (x) {
            return { 词: x.keyword, 当前排名: x.current, 较上次: x.delta, 状态: x.alertState };
          });
          ctx.广告明细 = arr(d.adsRows).slice(0, 8).map(function (x) {
            return { 词: x.keyword, 广告位: x.adPos, CPC: x.cpc, ACoS: x.acos, ROI: x.roi };
          });
          ctx.异常 = arr(d.alerts).slice(0, 6).map(function (a) { return a.text; });
        }
      }
      if (view === 'analytics') {
        /* 广告页：把已导入的广告数据与关键指标摘出来（没有就如实为空） */
        const ap = w.AnalyticsPage && w.AnalyticsPage.state ? w.AnalyticsPage.state : null;
        const a = ap && ap.an ? ap.an : null;
        ctx.页面 = '广告优化 Agent';
        if (a && a.ok !== false) {
          ctx.指标 = a.metrics || a.kpis || null;
          ctx.广告活动 = arr(a.campaigns || a.rows).slice(0, 10).map(function (r) {
            return { 活动: r.campaign || r.name, ACoS: r.acos, 花费: r.spend, 点击: r.clicks, 转化: r.cvr };
          });
          if (a.notice) ctx.提示 = a.notice;
        } else {
          ctx.说明 = '广告页尚未加载到报表数据；如需真实分析，请先在页面上导入广告报表。';
        }
      }
      if (view === 'inventory') {
        /* 供应链页：库存数据来自 ops.page 的 inventory 载荷 */
        const b = w.BusinessOps && w.BusinessOps.state ? w.BusinessOps.state : null;
        const d = b && b.data ? b.data.inventory : null;
        ctx.页面 = '供应链 Agent';
        if (d && d.ok !== false) {
          ctx.库存数据源 = arr(d.stockSources).map(function (x) {
            return { 名称: x.name || x.label, 已接入: !!(x.connected || x.ok), 更新时间: x.lastAt || null };
          });
          ctx.监控商品 = arr(d.products).slice(0, 12).map(function (p) {
            return { ASIN: p.asin, 站点: p.site, 最近采集: p.lastAt, 数据陈旧天数: p.stale };
          });
          ctx.提示 = d.notice || null;
        } else {
          ctx.说明 = '库存数据尚未加载；可售天数需要库存、日均销量、在途三个输入齐全才能算。';
        }
      }
      if (view === 'ai-assistant') {
        /* AI 总司令页：当前会话、正在跑的任务、上下文筛选 */
        const aw = w.AIWorkbench && w.AIWorkbench.state ? w.AIWorkbench.state : null;
        ctx.页面 = 'AI 总司令';
        if (aw) {
          ctx.当前会话 = aw.sessionId || null;
          ctx.站点筛选 = aw.site || '全部';
          ctx.最近对话 = arr(aw.messages).slice(-4).map(function (m) {
            return { 角色: m.role, 内容: String(m.text || m.content || '').slice(0, 120) };
          });
          ctx.当前任务 = aw.task ? { id: aw.task.id, 问题: String(aw.task.question || '').slice(0, 80),
            状态: aw.task.status,
            步骤: arr(aw.task.steps).map(function (x) { return { 名称: x.label, 状态: x.status }; }) } : null;
          ctx.可用能力 = aw.boot && aw.boot.capabilities ? Object.keys(aw.boot.capabilities) : [];
        } else {
          ctx.说明 = '总司令页尚未加载；可先打开 AI 总司令查看任务与会话。';
        }
      }
      if (view === 'selection') {
        /* 选品页：选品任务、当前任务阶段、候选产品 */
        const sel = w.SelectionPage && w.SelectionPage.state ? w.SelectionPage.state : (w.SEL || null);
        ctx.页面 = '选品助手 Agent';
        if (sel) {
          const st = sel.state || {};
          ctx.当前Tab = sel.tab || null;
          ctx.当前步骤 = sel.step || null;
          ctx.选品任务 = arr(st.tasks).slice(0, 8).map(function (t) {
            return { 名称: t.name, 站点: t.site, 状态: t.status };
          });
          ctx.当前任务 = sel.task ? { id: sel.task.id, 名称: sel.task.name, 站点: sel.task.site, 状态: sel.task.status } : null;
          ctx.候选产品数 = arr(st.products).length;
          ctx.候选产品 = arr(st.products).slice(0, 8).map(function (p) {
            return { ASIN: p.asin, 名称: String(p.name || '').slice(0, 40), 售价: p.price, 评分: p.rating };
          });
        } else {
          ctx.说明 = '选品页尚未加载到数据；可先新建选品任务或导入类目/产品报表。';
        }
      }
      if (view === 'listing') {
        /* Listing 生成页：有独立对话面板，这里只补项目级概要 */
        const lg = w.ListingGen && w.ListingGen.state ? w.ListingGen.state : null;
        if (lg && lg.project) {
          ctx.页面 = 'Listing 生成专家';
          ctx.当前项目 = { 名称: lg.project.name, 阶段: lg.project.stage, 站点: arr(lg.project.sites) };
          ctx.已有文案站点 = arr(lg.copies).map(function (c) { return c.site; });
        }
      }
    } catch (e) {
      ctx.读取异常 = e.message;
    }

    /* DOM 兜底：把页面上真实可见的指标与文本摘出来，保证模型有据可依 */
    const metrics = grabMetrics(view);
    if (metrics.length && !ctx.指标) ctx.页面指标 = metrics;

    const full = snapshotOf(view);
    if (full) {
      /* 只取前 1800 字，避免上下文过长；去掉空行 */
      ctx.页面文本摘要 = full.split('\n').map(function (l) { return l.trim(); })
        .filter(Boolean).slice(0, 40).join('\n').slice(0, 1800);
    }
    return ctx;
  }

  w.AgentPanelAuto = { init: init, META: META, collectContext: collectContext };
})(window);
