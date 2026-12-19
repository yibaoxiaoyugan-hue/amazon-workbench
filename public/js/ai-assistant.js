/* AI 总司令：不再有右下角悬浮窗
 *
 * 改动说明（用户要求）：
 *   原来有一个右下角浮球 + 弹出面板，和每个 Agent 页面右侧的对话面板功能重复，已移除。
 *   这里只保留「快捷提问词」与「统一提问入口」两项能力，供 Agent 面板底部使用：
 *     - AIAssistant.quickQuestions()  取快捷提问列表
 *     - AIAssistant.ask(q)            把问题投给当前页面的 Agent 面板并发问
 *   原先 ai.open / ai.toggle / ai.send 等浮窗动作统一改为「聚焦当前页 Agent 输入框」。
 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  const A = Views.actions.aiAssistant = Views.actions.aiAssistant || {};
  const AI = w.AIAssistant = w.AIAssistant || {};

  /* 默认快捷提问：截图上那几句保留，作为 Agent 面板底部的默认引导 */
  const DEFAULT_QUICK = [
    '帮我总结今天的运营情况',
    '为什么昨天销量下降了？',
    '帮我检查所有商品的广告表现',
    '哪些产品需要补货？'
  ];
  const S = { suggestions: [] };

  AI.quickQuestions = function () {
    return (S.suggestions && S.suggestions.length) ? S.suggestions.slice(0, 4) : DEFAULT_QUICK.slice(0, 4);
  };

  /* 把问题投给当前页面的 Agent 面板；没有面板时跳到 AI 助手页 */
  AI.ask = function (q) {
    const view = App.view;
    if (w.AgentPanel && w.AgentPanel.st(view)) {
      App.renderIf(view);
      w.AgentPanel.st(view).open = true;
      w.AgentPanel.save();
      App.renderIf(view);
      if (q) w.AgentPanel.ask(view, q);
      else {
        const el = document.getElementById('apInput-' + view);
        if (el) el.focus();
      }
      return;
    }
    if (App.navigateView) App.navigateView('ai-assistant');
  };

  /* 旧动作名保留，统一指向新入口，避免历史按钮点了没反应 */
  A['ai.open'] = function (ds) { return AI.ask(ds && ds.q ? ds.q : ''); };
  A['ai.toggle'] = function () { return AI.ask(''); };
  A['ai.openWorkbench'] = function () { if (App.navigateView) App.navigateView('ai-assistant'); };
  A['ai.close'] = function () { /* 浮窗已移除，保留空动作防报错 */ };
  A['ai.clear'] = function () { /* 同上 */ };
  A['ai.send'] = function () { return AI.ask(''); };
  A['ai.suggest'] = function (ds) { return AI.ask(ds.q || ''); };

  /* 拉一次快捷提问（真实接口，失败则用默认文案） */
  function init() {
    App.call('ai.assistant.suggestions', {}, true).then(function (r) {
      if (r && r.ok && Array.isArray(r.suggestions) && r.suggestions.length) S.suggestions = r.suggestions;
    }).catch(function () { /* 用默认 */ });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(window);
