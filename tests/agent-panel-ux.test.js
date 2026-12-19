/* Agent 面板体验修复验收
 *
 * 三条硬要求：
 *  1) 工作流进度只在真实执行时浮现，不常驻、不硬编码假进度；
 *  2) 每个 Agent 的快捷问题必须贴自己职责，不串岗；
 *  3) AI 总司令页不要重复的右侧面板，上下文并入中间对话框。
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}

const R = function (p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); };
const panel = R('public/js/agent-panel.js');
const meta = R('public/js/agent-panel-auto.js');
const comp = R('public/js/competitor-monitor.js');
const aiw = R('public/js/ai-workbench.js');

/* 抓某个 Agent 在 META 里的 quick 数组。
 * 注意：必须精确匹配键名，否则 'monitor' 会误命中 'competitor-monitor'。 */
function quickOf(key) {
  const lineRe = new RegExp("\\n    '?" + key.replace(/-/g, '\\-') + "'?:\\s*\\{");
  const m0 = lineRe.exec(meta);
  assert(m0, 'META 里找不到 ' + key);
  const start = m0.index;
  /* 到下一个同级键或对象结束为止 */
  const rest = meta.slice(start + 1);
  const next = rest.search(/\n    '?[a-z-]+'?:\s*\{/);
  const seg = next > 0 ? rest.slice(0, next) : rest.slice(0, 1600);
  const m = seg.match(/quick: \[([\s\S]*?)\]/);
  if (!m) return null;
  return (m[1].match(/'([^']+)'/g) || []).map(function (x) { return x.replace(/'/g, ''); });
}

(async function () {
  console.log('\n[工作流进度] 不再常驻、不再造假');
  await t('flow() 只在 running 时显示', function () {
    const i = panel.indexOf('function flow(cfg, s)');
    assert(i > 0, '找不到 flow()');
    const seg = panel.slice(i, i + 700);
    assert(/if \(!s\.running\) return '';/.test(seg), 'flow 必须先判断是否正在执行');
  });

  await t('没有真实步骤时不画假进度条', function () {
    const i = panel.indexOf('function flow(cfg, s)');
    const seg = panel.slice(i, i + 700);
    assert(/const steps = arr\(s\.steps && s\.steps\.list\)/.test(seg),
      'steps 只能来自真实执行数据');
    assert(!/arr\(cfg\.steps\)/.test(seg), '不能再回退到页面静态配置的假步骤');
  });

  await t('执行结束会清空 steps，不留旧进度', function () {
    assert(/s\.steps = null/.test(panel), '执行结束应清空步骤');
    const n = (panel.match(/s\.steps = null/g) || []).length;
    assert(n >= 2, '成功与失败两条路径都应清理，实际 ' + n + ' 处');
  });

  await t('竞品页不再硬编码假进度', function () {
    assert(!/name: '影响分析', state: 'running'/.test(comp), '竞品页不应有硬编码"进行中"步骤');
    assert(!/flowName: '竞品监控巡检',\s*steps:/.test(comp), '竞品页不应传死步骤');
  });

  console.log('\n[快捷问题] 每个 Agent 只问自己该管的事');
  await t('每个 Agent 都有专属快捷问题（不再兜底通用）', function () {
    ['competitor-monitor', 'monitor', 'listing', 'analytics', 'inventory', 'keyword-monitor', 'selection']
      .forEach(function (k) {
        const q = quickOf(k);
        assert(q && q.length >= 3, k + ' 应有至少 3 条专属快捷问题，实际 ' + (q ? q.length : 0));
      });
  });

  await t('已移除"兜底到通用问题"的逻辑（防串岗）', function () {
    assert(!/w\.AIAssistant\.quickQuestions\(\)/.test(panel),
      '面板不应再兜底到总助手通用问题');
  });

  await t('竞品 Agent 不被问销量/补货', function () {
    const q = quickOf('competitor-monitor').join(' ');
    assert(!/销量/.test(q), '竞品监控不该被问销量：' + q);
    assert(!/补货/.test(q), '竞品监控不该被问补货');
    assert(/竞品|降价|Listing/.test(q), '应聚焦竞品与降价');
  });

  await t('Listing Agent 不被问运营异常/销量/补货', function () {
    const q = quickOf('listing').join(' ');
    assert(!/销量/.test(q), 'Listing 不该被问销量：' + q);
    assert(!/补货|库存/.test(q), 'Listing 不该被问库存补货');
    assert(!/店铺.*异常/.test(q), 'Listing 不该被问店铺异常');
    assert(/卖点|标题|文案|Listing|合规/i.test(q), '应聚焦文案与合规');
  });

  await t('广告 Agent 只问广告指标', function () {
    const q = quickOf('analytics').join(' ');
    assert(!/销量|补货|库存|Listing/.test(q), '广告不该跨界：' + q);
    assert(/ACoS|CPC|搜索词|投放|预算/.test(q), '应聚焦广告指标');
  });

  await t('供应链 Agent 只问库存补货', function () {
    const q = quickOf('inventory').join(' ');
    assert(!/广告|ACoS|卖点|竞品/.test(q), '供应链不该跨界：' + q);
    assert(/断货|补货|库存|周转|卖.*天/.test(q), '应聚焦库存');
  });

  await t('关键词 Agent 只问排名与关键词', function () {
    const q = quickOf('keyword-monitor').join(' ');
    assert(!/销量|补货|ACoS/.test(q), '关键词不该跨界：' + q);
    assert(/排名|关键词/.test(q), '应聚焦排名');
  });

  await t('竞品页面板也传了专属快捷问题', function () {
    assert(/quick: \['检查我的所有竞品今天有没有变化'/.test(comp), '竞品页应传自己的 quick');
  });

  console.log('\n[AI 总司令] 三栏布局：左快捷 + 中对话 + 右上下文');
  await t('不再额外叠加右侧 Agent 面板（页面自带右栏质量已有）', function () {
    assert(/if \(view === 'ai-assistant'\) return false;/.test(meta), '应跳过 ai-assistant 的面板包装');
  });

  await t('三栏布局：左快捷 + 中对话 + 右分析对象与上下文', function () {
    assert(/colLeft\(\) \+ colCenter\(\) \+ colRight\(\)/.test(aiw), '应渲染三栏');
    assert(/function colRight/.test(aiw), '应有右栏实现');
    assert(/aiw-right/.test(aiw), '右栏应有容器');
  });

  await t('上下文回到右侧竖排，不再塞进中间挤占对话高度', function () {
    assert(!/function ctxBar/.test(aiw), '中间不应再有上下文折叠条');
    assert(!/aiwb\.ctxToggle/.test(aiw), '不应再有折叠动作');
    const i = aiw.indexOf('function colRight');
    const seg = aiw.slice(i, i + 900);
    assert(/分析对象与上下文/.test(seg), '右栏应有标题');
    assert(/ctxBody\(opts\)/.test(seg), '右栏应复用 ctxBody 真实控件');
    assert(/ctxFooter\(\)/.test(seg), '右栏应有底部应用按钮');
  });

  await t('右栏默认展开（进页就能看到上下文）', function () {
    assert(/rightCollapsed: false/.test(aiw), '右栏应默认展开');
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exit(1);
})().catch(function (e) {
  console.error('  ✗ 测试异常：' + e.message);
  process.exit(1);
});
