/* AI 羊羊办公室：状态驱动、真实数据、六 Tab 独立
 * 锁住的硬约束：
 *   1) 有 running 任务才进工位；没有记录就是空闲，不能靠前端定时器编状态；
 *   2) 失败进异常区、待审批显示等待，优先级不能错；
 *   3) KPI 全部来自真实记录，没记录就是 0 / 没有估算；
 *   4) Agent 与侧边栏「AI 助手中心」一一对应（views 字段）；
 *   5) 六个 Tab 独立，工作概览为默认。
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'office-'));
process.env.LI_DATA_DIR = TMP;

const ROOT = path.join(__dirname, '..');
const store = require(path.join(ROOT, 'lib/store'));
const office = require(path.join(ROOT, 'lib/agent-office'));
const hub = require(path.join(ROOT, 'lib/agent-hub'));

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; }
}
const iso = function (off) { return new Date(Date.now() + off).toISOString(); };
function setTasks(list) {
  const s = store.load();
  s.agentTasks = list;
  s.tasks = [];
  store.save(s);
}
function agentOf(key) {
  return office.dashboard().agents.find(function (a) { return a.key === key; });
}

console.log('\n[状态必须来自真实任务]');
test('没有任何任务记录 → 全部空闲在休息区', function () {
  setTasks([]);
  const d = office.dashboard();
  d.agents.forEach(function (a) {
    assert.strictEqual(a.zone, 'lounge', a.key + ' 无任务却不在休息区');
  });
  assert.strictEqual(d.kpi.working, 0);
  assert.strictEqual(d.kpi.doneToday, 0);
});
test('有 running 任务 → 该 Agent 进工位并带真实进度', function () {
  setTasks([{ id: 'x1', agentId: 'A00000102', view: 'monitor', title: '巡检核心 ASIN', status: 'running',
    createdAt: iso(-300000), updatedAt: iso(-10000),
    steps: [{ label: '拉数据', status: 'done' }, { label: '比对', status: 'done' }, { label: '出待办', status: 'running' }] }]);
  const a = agentOf('monitor');
  assert.strictEqual(a.zone, 'desk', '正在跑却不在工位');
  assert.strictEqual(a.state, 'running');
  assert.strictEqual(a.progress, 67, '进度应来自真实 steps，实际 ' + a.progress);
  assert.strictEqual(a.task, '巡检核心 ASIN');
});
test('失败任务 → 进异常区，且能给出真实原因', function () {
  setTasks([{ id: 'x2', agentId: 'A00000107', view: 'inventory', title: '补货评估', status: 'failed',
    createdAt: iso(-3600000), updatedAt: iso(-1000), error: '库存数据源未接入' }]);
  const a = agentOf('inventory');
  assert.strictEqual(a.zone, 'error', '失败却不在异常区');
  assert.strictEqual(a.state, 'error');
  assert(/库存数据源未接入/.test(a.reason), '应带真实失败原因，实际：' + a.reason);
});
test('待审批 → 显示等待，不当作正常执行', function () {
  setTasks([{ id: 'x3', agentId: 'A00000104', view: 'listing', title: '生成 Listing', status: 'running',
    createdAt: iso(-300000), updatedAt: iso(-5000), approval: { step: '发布', need: true },
    steps: [{ label: '生成', status: 'done' }] }]);
  const a = agentOf('listing');
  assert.strictEqual(a.state, 'waiting', '待审批应标记 waiting');
});
test('已完成任务不会让 Agent 停留在工位', function () {
  setTasks([{ id: 'x4', agentId: 'A00000103', view: 'competitor-monitor', title: '采集竞品', status: 'done',
    createdAt: iso(-9000000), updatedAt: iso(-8000000) }]);
  const a = agentOf('competitor-monitor');
  assert.notStrictEqual(a.zone, 'desk', '已完成却还在工位');
});

console.log('\n[KPI 与统计只算真实记录]');
test('今日完成任务只统计今天 status=done 的记录', function () {
  setTasks([
    { id: 'd1', agentId: 'A00000102', view: 'monitor', title: 'A', status: 'done', createdAt: iso(-7200000), updatedAt: iso(-6000000) },
    { id: 'd2', agentId: 'A00000105', view: 'keyword-monitor', title: 'B', status: 'done', createdAt: iso(-7200000), updatedAt: iso(-6600000) },
    { id: 'd3', agentId: 'A00000106', view: 'analytics', title: 'C', status: 'failed', createdAt: iso(-7200000), updatedAt: iso(-7000000) }
  ]);
  const d = office.dashboard();
  assert.strictEqual(d.kpi.doneToday, 2, '今日完成应为 2，实际 ' + d.kpi.doneToday);
  assert.strictEqual(d.kpi.error >= 1, true, '失败应计入异常');
});
test('节省工时来自真实执行时长，无记录时为 0', function () {
  setTasks([]);
  assert.strictEqual(office.dashboard().kpi.savedHours, 0);
  assert(/暂无执行记录/.test(office.dashboard().kpi.savedBasis));
  setTasks([{ id: 'w1', agentId: 'A00000102', view: 'monitor', title: 'A', status: 'done',
    createdAt: iso(-3600000), updatedAt: iso(-1800000) }]);
  const d = office.dashboard();
  assert(d.kpi.savedHours > 0, '有真实时长时应算出工时');
  assert(/真实执行时长/.test(d.kpi.savedBasis));
});
test('任务成功率没有样本时返回 null 而不是 0%', function () {
  setTasks([]);
  const a = agentOf('monitor');
  assert.strictEqual(a.stats.successRate, null, '无样本不应给 0%');
});

console.log('\n[与 AI 助手中心一一对应]');
test('每个 Agent 都能映射到侧边栏的一个视图', function () {
  const keys = hub.AGENTS.map(function (a) { return a.key; });
  assert.strictEqual(keys.length, 8, 'Agent 数应为 8');
  const d = office.dashboard();
  assert.strictEqual(d.agents.length, keys.length);
  d.agents.forEach(function (a) {
    assert(Array.isArray(a.views), a.key + ' 缺少 views');
    if (!a.isChief) assert(a.views.length > 0, a.key + ' 没有对应视图');
  });
});
test('每个 Agent 有统一的形象配件', function () {
  const d = office.dashboard();
  d.agents.forEach(function (a) {
    assert(a.look && typeof a.look === 'object', a.key + ' 缺少 look');
    assert(a.look.color, a.key + ' 缺少主题色');
  });
  const chief = d.agents.find(function (a) { return a.isChief; });
  assert.strictEqual(chief.look.crown, true, '总司令必须有皇冠');
});

(async function () {
  const src = fs.readFileSync(path.join(ROOT, 'public/js/agent-center.js'), 'utf8');
  const scene = fs.readFileSync(path.join(ROOT, 'public/js/agent-office.js'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'public/css/app.css'), 'utf8');
  const core = fs.readFileSync(path.join(ROOT, 'public/js/core.js'), 'utf8');

  console.log('\n[绵羊形象：八状态共用一套几何]');
  /* 直接执行 agent-office.js，取出绘制函数做真实断言（不是查源码字符串） */
  const vm = require('vm');
  const sheepBox = { document: { getElementById: function () { return null; }, querySelector: function () { return null; } },
    console, Date, Math, JSON, Object, Array, String, Number, Promise, Error, RegExp, setTimeout };
  sheepBox.window = sheepBox; sheepBox.globalThis = sheepBox;
  vm.createContext(sheepBox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/js/core.js'), 'utf8'), sheepBox, { filename: 'core.js' });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/js/agent-office.js'), 'utf8'), sheepBox, { filename: 'agent-office.js' });
  const SCN = sheepBox.OfficeScene;

  test('八个状态全部可绘制，且各自带独有元素', function () {
    const need = {
      idle: 'M126 136q6 6 12 0',
      working: 'M172 150q10 4 8 18',
      thinking: 'M114 61a17 17 0 1 1 25 0',
      reporting: 'x="176" y="126" width="42" height="52"',
      alert: '#E45C69',
      resting: 'x="78" y="166" width="112" height="34"',
      sleeping: '>Z</text>',
      walking: 'rotate(-14',
      /* 摸鱼：手里有手机（特有元素），一眼区别于 working 的键盘手 */
      slacking: '<rect x="118" y="158" width="14" height="20"'
    };
    Object.keys(need).forEach(function (st) {
      const svg = SCN.sheep({ state: st });
      assert(svg.indexOf(need[st]) >= 0, st + ' 缺少状态特征');
      assert(/aria-label="绵羊：/.test(svg), st + ' 缺少无障碍标签');
    });
    assert.deepStrictEqual(SCN.states.sort(), Object.keys(need).sort(), '状态白名单应与用例一致');
  });
  test('固定部件在八个状态下完全一致（同一只羊）', function () {
    ['M79 119C63 101 76 82 96 85', 'cx="136" cy="133" rx="53" ry="45"',
      'rotate(-25 91 105)', 'rotate(25 173 105)',
      'x="97" y="91" width="70" height="66" rx="27"', 'cx="132" cy="87" r="12"',
      'M123 160l9 10 9-10', 'viewBox="0 0 256 256"'].forEach(function (frag) {
      SCN.states.forEach(function (st) {
        const svg = SCN.sheep({ state: st });
        assert(svg.indexOf(frag) >= 0, st + ' 缺固定部件：' + frag);
      });
    });
  });
  test('配色严格使用规范色值', function () {
    const svg = SCN.sheep({ state: 'idle' });
    ['#8B6CFF', '#EDE7FF', '#EEEAF3', '#D8CFF0', '#2F2F3A', '#FFFFFF'].forEach(function (c) {
      assert(svg.toUpperCase().indexOf(c) >= 0, '缺少规范色：' + c);
    });
    /* 报警红只允许出现在异常状态 */
    assert(SCN.sheep({ state: 'alert' }).indexOf('#E45C69') >= 0, '异常态应有报警红');
    assert(SCN.sheep({ state: 'idle' }).indexOf('#E45C69') < 0, '非异常态不应出现报警红');
  });
  test('眼睛位置固定（五官间距不可变）', function () {
    const svg = SCN.sheep({ state: 'idle' });
    assert(svg.indexOf('cx="117" cy="120" rx="3" ry="4"') >= 0, '左眼位置错误');
    assert(svg.indexOf('cx="147" cy="120" rx="3" ry="4"') >= 0, '右眼位置错误');
  });
  test('工牌首字随职责替换', function () {
    ['巡', '写', '广', '竞', '词', '供', 'B'].forEach(function (m) {
      assert(SCN.sheep({ state: 'idle', mark: m }).indexOf('>' + m + '</text>') >= 0, '工牌缺 ' + m);
    });
  });
  test('拒绝非法 state，回落到 idle 而不是崩', function () {
    const svg = SCN.sheep({ state: '<script>alert(1)</script>' });
    assert(svg.indexOf('<script>') < 0, '不接受外部输入作为 state');
    assert(svg.indexOf('aria-label="绵羊：空闲待机"') >= 0, '非法状态应回落到 idle');
  });

  console.log('\n[固定视口布局]');
  test('Agent 中心锁定视口：整页不滚动', function () {
    assert(/LOCK_VIEWS\['agent-center'\] = true/.test(src), '应声明锁定视口');
    assert(/classList.add\('ow-lock'\)/.test(core), 'render 应给外壳加 ow-lock');
    assert(/\.app-shell\.ow-lock[\s\S]{0,120}overflow: hidden/.test(css), '锁定时外壳应 overflow:hidden');
    assert(/\.app-shell\.ow-lock \.view-root[\s\S]{0,140}overflow: hidden/.test(css), '锁定时内容区不滚');
  });
  test('右侧面板固定约三分之一，内部独立滚动', function () {
    assert(/\.ow-page \.ow-main[\s\S]{0,200}grid-template-columns: calc\(100% - 34% - 10px\) 34%/.test(css),
      '右侧应固定约 34%（用 calc 明确切分，避免面板 min-width 挤扁左列）');
    assert(/\.ow-page \.ow-p-body[\s\S]{0,80}overflow-y: auto/.test(css), '面板内容应内部滚动');
  });
  test('侧边栏仍可滚动（不因锁视口被禁）', function () {
    assert(/\.side-nav[\s\S]{0,120}overflow-y: auto/.test(css), '侧边栏应保持可滚动');
    assert(!/\.ow-lock \.side-nav/.test(css), '不应把侧边栏一起锁死');
  });
  test('员工工位固定：每只羊都有座，在岗坐席/离岗虚影', function () {
    assert(/const SEAT_ORDER = \[/.test(scene), '缺少固定座次表');
    assert(/away/.test(scene), '离岗应有虚影标记');
    assert(/\.ow-seat-sheep\.away/.test(css), '缺离岗样式');
  });
  test('羊的轮廓与投影按设计规范绘制（白底也看得见）', function () {
    /* 规范：云朵轮廓用 #D8CFF0 描边，另配地面椭圆投影 —— 这是白羊毛的可见性来源 */
    const svg = SCN.sheep({ state: 'idle' });
    assert(/stroke="#D8CFF0" stroke-width="2"/.test(svg), '云朵轮廓缺 #D8CFF0 描边');
    assert(/<ellipse cx="133" cy="223" rx="66" ry="6" fill="#EDE7FF"\/>/.test(svg), '缺少地面投影');
    /* 场景里为了不重复描边，只保留极轻外投影 */
    assert(/\.ow-seat-sheep, \.boss-sheep, \.entry-sheep \{ filter: drop-shadow/.test(css), '缺羊容器外投影');
    assert(/\.ow-seat-sheep\.away \{ opacity: 1; \}/.test(css), '离岗羊也应清晰可见（只是不投影）');
  });
  test('办公桌与电脑由连续场景层绘制，羊只负责姿态', function () {
    /* 新架构：场景几何（家具）与角色分离。
       桌子与显示器在 office-scene 的几何里，羊由 office-scene-render 叠上去。 */
    const fs2 = require('fs');
    const path2 = require('path');
    const renderSrc = fs2.readFileSync(path2.join(__dirname, '..', 'public/js/office-scene-render.js'), 'utf8');
    assert(/owsc-furniture/.test(renderSrc), '应渲染家具层');
    assert(/owsc-sheep/.test(renderSrc), '应渲染角色层');
    assert(/deskForeground/.test(renderSrc), '应有桌面前景层（遮住羊下半身）');
    /* 前景层必须在角色之后输出，才能压在羊上面形成遮挡 */
    const iSheep = renderSrc.indexOf('parts.push(placeSheep(a, anchor.x');
    const iFg = renderSrc.indexOf('parts.push(deskForeground()');
    assert(iSheep > 0 && iFg > iSheep, '桌面前景应在角色之后绘制（才能遮住下半身）');
    assert(/anchor\.cy/.test(renderSrc), '应按脚底坐标定位羊');
  });

  console.log('\n[右侧面板：五个页签 + 底部对话框]');
  test('页签命名对齐工作概览/计划/配置/知识/日志', function () {
    ['工作概览', '工作计划', 'Agent 配置', '记忆与知识库', '工作日志'].forEach(function (t) {
      assert(src.indexOf("'" + t + "'") >= 0, '缺少页签：' + t);
    });
  });
  test('底部对话框走真实任务链路，不是前端假对话', function () {
    assert(/agent\.task\.create/.test(src), '对话应创建真实任务');
    assert(/agent\.task\.step/.test(src), '应逐步推进真实执行');
    assert(/agent\.task\.get/.test(src), '应按后端任务状态汇报结果');
  });
  test('对话出错如实显示失败原因', function () {
    assert(/role: 'err'/.test(src), '应有错误消息类型');
    assert(/执行失败|需要你确认/.test(src), '应显示真实失败/待确认原因');
  });

  console.log('\n[六个 Tab 独立且默认工作概览]');
  test('Tab 定义含六项且工作概览在首位', function () {
    const m = src.match(/const TABS = \[([\s\S]*?)\];/);
    assert(m, '缺少 TABS 定义');
    const keys = (m[1].match(/\['([a-z]+)'/g) || []).map(function (x) { return x.slice(2, -1); });
    assert.deepStrictEqual(keys, ['overview', 'automation', 'capability', 'report', 'memory', 'logs'], '实际：' + keys.join(','));
  });
  test('默认 tab 是工作概览', function () {
    assert(/tab: 'overview'/.test(src), '默认 tab 应为 overview');
  });
  test('切 Tab 不触发整体重载（不调用 load）', function () {
    const m = src.match(/A\['ac\.tab'\] = function \(ds\) \{([^}]*)\}/);
    assert(m, '缺少 ac.tab');
    assert(!/load\(/.test(m[1]), '切 Tab 不应重新 load 整个 Agent');
  });
  test('点羊 / 工位 / 休息区都能打开详情，且不跳页面', function () {
    assert(/A\['ow\.open'\]/.test(src), '缺少 ow.open');
    const m = src.match(/A\['ow\.open'\] = function \(ds\) \{([\s\S]*?)\n  \};/);
    assert(m, 'ow.open 实现缺失');
    assert(!/navigateView/.test(m[1]), '打开详情不应跳转页面');
  });
  test('关闭面板恢复全宽场景', function () {
    assert(/A\['ow\.close'\]/.test(src), '缺少 ow.close');
    assert(/agentOpen = false/.test(src), '关闭时应置空 agentOpen');
  });
  test('搜索与筛选真的参与场景渲染', function () {
    const scene = fs.readFileSync(path.join(ROOT, 'public/js/agent-office.js'), 'utf8');
    assert(/function matchFilter/.test(scene), '缺少筛选实现');
    assert(/query: \{ filter: S\.filter/.test(src), '筛选未传入场景');
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})();
