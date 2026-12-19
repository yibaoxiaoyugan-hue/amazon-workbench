/* Agent 工作区控制验收
 *
 * 用户文档要求：Agent 不模拟点击，前端直接接收结构化指令。
 * 重点验：
 *   1) 自然语言能正确解析成指令（含中文数字、单位、ASIN）
 *   2) 解析不出来时返回空，不瞎猜
 *   3) 写操作必须用户确认，未确认不能落库
 *   4) 白名单外的动作被拒绝
 */
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');

const TMP = path.join(os.tmpdir(), '_ws_'+Date.now());
process.env.LI_DATA_DIR = TMP;
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 首次 */ }

const assert = require('assert');
const ROOT = path.join(__dirname, '..');
const W = require(path.join(ROOT, 'lib/selection-workspace.js'));

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}
function acts(text) {
  return W.parseInstruction(text, {}).commands.map(function (c) { return c.action; });
}
function payloadOf(text, action) {
  const c = W.parseInstruction(text, {}).commands.find(function (x) { return x.action === action; });
  return c ? c.payload : null;
}

console.log('\n[自然语言 → 指令]');
t('价格区间', function () {
  const p = payloadOf('售价3000到8000日元', 'update_workspace_filters');
  assert(p && p.filters.minPrice === 3000 && p.filters.maxPrice === 8000, JSON.stringify(p));
});

t('「只看 5000 以上」能识别（含单位间隔）', function () {
  const p = payloadOf('只看售价5000日元以上的', 'update_workspace_filters');
  assert(p && p.filters.minPrice === 5000, JSON.stringify(p));
});

t('评分数上限', function () {
  const p = payloadOf('评分数低于100', 'update_workspace_filters');
  assert(p && p.filters.maxRatingsCount === 100, JSON.stringify(p));
});

t('月销下限', function () {
  const p = payloadOf('月销超过300件', 'update_workspace_filters');
  assert(p && p.filters.minMonthlySales === 300, JSON.stringify(p));
});

t('上架天数', function () {
  const p = payloadOf('上架180天以内', 'update_workspace_filters');
  assert(p && Array.isArray(p.filters.listingDaysRange), JSON.stringify(p));
});

t('中文数字「前三个」能识别', function () {
  const p = payloadOf('勾选前三个', 'select_table_rows');
  assert(p && p.indexes.length === 3, JSON.stringify(p));
});

t('中文数字「前五个」能识别', function () {
  const p = payloadOf('勾选前五个', 'select_table_rows');
  assert(p && p.indexes.length === 5, JSON.stringify(p));
});

t('阿拉伯数字也支持', function () {
  const p = payloadOf('选前 4 个', 'select_table_rows');
  assert(p && p.indexes.length === 4, JSON.stringify(p));
});

t('ASIN 能被识别（含 9 位）', function () {
  const p = payloadOf('B0DEMO001 加入候选池', 'select_table_rows');
  assert(p && p.asins.indexOf('B0DEMO001') >= 0, JSON.stringify(p));
});

t('「把前三个加入候选池」产生两步（先选再存）', function () {
  const a = acts('把前三个加入候选池');
  assert(a.indexOf('select_table_rows') >= 0, '应先勾选');
  assert(a.indexOf('save_candidate') >= 0, '再保存');
});

t('切换页签', function () {
  const p = payloadOf('切到候选池', 'navigate_to_tab');
  assert(p && p.tab === 'pool');
});

t('切换选品模式', function () {
  const p = payloadOf('帮我找日本站新品黑马', 'set_selection_mode');
  assert(p && p.mode === 'newProduct');
});

t('排除品牌', function () {
  const p = payloadOf('排除Anker品牌', 'update_workspace_filters');
  assert(p && p.filters.excludeBrands[0] === 'Anker', JSON.stringify(p));
});

t('对比指令', function () {
  assert(acts('对比前三个').indexOf('open_comparison') >= 0);
});

t('解析不出来时返回空数组，不瞎猜', function () {
  const r = W.parseInstruction('这个产品怎么样', {});
  assert.strictEqual(r.commands.length, 0);
  assert(r.note, '应说明为什么没解析出来');
});

t('空输入不报错', function () {
  const r = W.parseInstruction('', {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.commands.length, 0);
});

console.log('\n[指令校验]');
t('白名单外的动作被拒绝', function () {
  const r = W.validate({ action: 'delete_everything', payload: {} });
  assert.strictEqual(r.ok, false);
  assert(/不支持的操作/.test(r.error));
  assert(r.hint, '应提示可用操作');
});

t('非法页签被拒绝', function () {
  const r = W.validate({ action: 'navigate_to_tab', payload: { tab: 'hack' } });
  assert.strictEqual(r.ok, false);
  assert(/页签不存在/.test(r.error));
});

t('合法指令返回规范化结果', function () {
  const r = W.validate({ action: 'navigate_to_tab', payload: { tab: 'pool' } });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.normalized.action, 'navigate_to_tab');
  assert.strictEqual(r.normalized.write, false);
});

t('写操作被正确标记', function () {
  const r = W.validate({ action: 'save_candidate', payload: { asins: ['B0X'] } });
  assert.strictEqual(r.normalized.write, true);
});

console.log('\n[写操作需确认]');
t('未确认的写操作不落库', function () {
  const r = W.execute([{ action: 'save_candidate', payload: { asins: ['B0X'] } }], { confirmed: false });
  assert(r.needConfirm, '应要求确认');
  const item = r.results[0];
  assert.strictEqual(item.ok, false);
  assert(item.needConfirm);
});

t('只读操作无需确认', function () {
  const r = W.execute([{ action: 'navigate_to_tab', payload: { tab: 'pool' } }], {});
  assert.strictEqual(r.needConfirm, false);
  assert.strictEqual(r.results[0].ok, true);
});

t('执行记录留痕', function () {
  const logs = W.logs().logs;
  assert(logs.length > 0, '应记录指令日志');
  assert(logs[0].commands && logs[0].at, '日志要有指令与时间');
});

t('命令清单可被 Agent 发现', function () {
  const m = W.commandMenu();
  assert(m.ok);
  assert(m.actions.length >= 10);
  m.actions.forEach(function (a) { assert(a.action && a.label, '缺字段'); });
});

console.log('\n[前端集成]');
t('前端暴露 applyCommands 与 workspaceContext', function () {
  const js = fs.readFileSync(path.join(ROOT, 'public/js/selection-assistant.js'), 'utf8');
  assert(js.indexOf('applyCommands: applyCommands') >= 0, '应暴露 applyCommands');
  assert(js.indexOf('workspaceContext: workspaceContext') >= 0, '应暴露 workspaceContext');
  assert(/function applyCommands/.test(js), '应有实现');
});

t('Agent 面板会先尝试当指令执行', function () {
  const js = fs.readFileSync(path.join(ROOT, 'public/js/agent-panel.js'), 'utf8');
  assert(/tryCommand/.test(js), '应有指令尝试逻辑');
  assert(/view === 'selAssist'/.test(js), '只对选品助手生效');
  assert(/ap\.confirmcmd/.test(js) && /ap\.cancelcmd/.test(js), '应有确认/取消');
});

t('前端上下文包含工作区关键状态', function () {
  const js = fs.readFileSync(path.join(ROOT, 'public/js/selection-assistant.js'), 'utf8');
  ['页签', '站点', '筛选条件', '已勾选', '结果前五'].forEach(function (k) {
    assert(js.indexOf(k) >= 0, '上下文应含 ' + k);
  });
});

t('路由已注册工作区接口', function () {
  const srv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  ['sa.ws.menu', 'sa.ws.parse', 'sa.ws.exec', 'sa.ws.logs'].forEach(function (a) {
    assert(srv.indexOf("'" + a + "'") >= 0, '缺路由 ' + a);
  });
});

console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 忽略 */ }
if (fail) process.exit(1);
