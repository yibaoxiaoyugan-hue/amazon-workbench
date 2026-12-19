/* 演示账号 + 首屏性能 + 选品入口合并 验收
 *
 * 演示数据最容易出的问题是"看着像演示数据"：数字对不上、回本率 300%、
 * 所有产品同一个状态。这里把这几条都钉死。
 */
'use strict';
process.env.LI_DATA_DIR = require('path').join(require('os').tmpdir(), '_demo_test_' + Date.now());
try { require('fs').rmSync(process.env.LI_DATA_DIR, { recursive: true, force: true }); } catch (e) { /* 首次 */ }

const assert = require('assert');
const path = require('path');
const fs = require('fs');
const http = require('http');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' → ' + e.message); }
}

(async function () {
  console.log('\n[演示数据] OKKER 插头团队');
  const store = require(path.join(ROOT, 'lib/store.js'));
  const demo = require(path.join(ROOT, 'lib/demo-seed.js'));
  const PM = require(path.join(ROOT, 'lib/promo-monitor.js'));
  const LP = require(path.join(ROOT, 'lib/launch-project.js'));

  let seeded = null;
  await t('能生成整套演示数据', function () {
    const s = store.load();
    seeded = demo.seedDemo(s);
    store.save(s);
    assert(seeded.projects >= 5, '新品项目应 ≥5 个，实际 ' + seeded.projects);
    assert(seeded.promos >= 5, '推广产品应 ≥5 个，实际 ' + seeded.promos);
  });

  await t('全部是 OKKER 插头产品', function () {
    const names = PM.all().map(function (p) { return p.name; });
    assert(names.every(function (n) { return /OKKER/.test(n); }), '产品名应含 OKKER');
    assert(names.some(function (n) { return /插头|插座|插排|转换|旅行/i.test(n); }), '应体现插头/插座品类');
  });

  await t('上市天数各不相同（不是同一个日期）', function () {
    const days = PM.all().map(function (p) { return PM.dayIndex(p.launchDate); });
    const uniq = days.filter(function (d, i) { return days.indexOf(d) === i; });
    assert(uniq.length >= 4, '应有 ≥4 个不同上市天数，实际 ' + uniq.length);
    assert(Math.max.apply(null, days) > 60, '应有跑得较久的品');
    assert(Math.min.apply(null, days) < 15, '应有刚上市的新品');
  });

  console.log('\n[演示数据] 数字必须自洽');
  await t('回本率在合理区间（0–100%）', function () {
    PM.all().forEach(function (p) {
      const pb = PM.payback(p);
      const r = pb.biz.rate;
      if (r === null) return;
      assert(r >= 0 && r <= 100, p.name + ' 回本率异常：' + r + '%（超过 100% 说明投入与利润对不上）');
    });
  });

  await t('阶段销量目标是按周期天数算的，不是统一 30 天', function () {
    const p = PM.all()[0];
    const plans = p.plans || {};
    const t1530 = (plans.d15_30 || []).find(function (g) { return g.key === 'sales'; });
    const t3160 = (plans.d31_60 || []).find(function (g) { return g.key === 'sales'; });
    assert(t1530 && t3160, '应有阶段销量目标');
    assert(t1530.target !== t3160.target, '16 天和 30 天的销量目标不应相同');
  });

  await t('达成率基于真实录入值，四项指标都在 0–150% 之间', function () {
    PM.all().forEach(function (p) {
      const a = PM.achieve(p);
      a.rows.forEach(function (r) {
        if (r.rate === null) return;
        assert(r.rate >= 0 && r.rate <= 150, p.name + ' 的 ' + r.name + ' 达成率异常：' + r.rate);
      });
    });
  });

  await t('三种推广状态都有代表（不是全绿也不是全红）', function () {
    const states = PM.all().map(function (p) { return PM.listView(p).stateLabel; });
    const uniq = states.filter(function (x, i) { return states.indexOf(x) === i; });
    assert(uniq.length >= 2, '至少要有两种状态，实际只有：' + uniq.join('/'));
    assert(states.indexOf('符合预期') >= 0, '应有「符合预期」的产品');
  });

  await t('新品项目有已完成与筹备中两种状态', function () {
    const list = LP.list().projects;
    const st = list.map(function (p) { return p.status; });
    assert(st.indexOf('launched') >= 0, '应有已上市项目');
    assert(st.indexOf('preparing') >= 0, '应有筹备中项目');
  });

  await t('趋势数据的天数不超过上市天数', function () {
    PM.all().forEach(function (p) {
      const d = PM.dayIndex(p.launchDate);
      (p.trend || []).forEach(function (pt) {
        const n = Number(String(pt.day).replace('D', ''));
        assert(n <= d, p.name + ' 的趋势点 ' + pt.day + ' 超过上市天数 D' + d);
      });
    });
  });

  await t('知识库与成果有数据（数据中心看得见）', function () {
    const s = store.load();
    assert((s.kbDocuments || []).length >= 5, '知识库文件应 ≥5');
    assert((s.agentArtifacts || []).length >= 2, 'Agent 成果应 ≥2');
  });

  console.log('\n[运营工作台] 演示账号登录后第一屏也要有真数据');
  await t('演示数据填充了工作台要读的集合（products/asinDaily/inspectRuns/salesGoals/snapshots）', function () {
    const s = store.load();
    assert((s.products || []).length >= 10, 'products 应 ≥10，实际 ' + (s.products || []).length);
    assert((s.asinDaily || []).length >= 60, 'asinDaily 应 ≥60 条，实际 ' + (s.asinDaily || []).length);
    assert((s.inspectRuns || []).length >= 1, '应有今日巡检记录');
    assert((s.salesGoals || []).length >= 5, '应有本月目标');
    assert((s.snapshots || []).length >= 10, '应有采集快照');
    assert((s.asinOwners || []).length >= 10, '应有负责人');
  });

  await t('10 个虚拟 ASIN 覆盖 4 个国家，每个都有销售额/订单量/广告花费/库存/转化', async function () {
    const d = require(path.join(ROOT, 'server.js')).dispatch;
    const r = await d('home.dashboard', { range: '7d' });
    assert.strictEqual(r.asins.rows.length, 10, '应有 10 个 ASIN');
    const sites = new Set(r.asins.rows.map(function (x) { return x.site; }));
    assert(sites.has('US') && sites.has('JP') && sites.has('DE') && sites.has('UK'), '应覆盖 US/JP/DE/UK 四个国家');
    r.asins.rows.forEach(function (x) {
      assert(x.sales > 0, x.asin + ' 应有销售额');
      assert(x.orders > 0, x.asin + ' 应有订单量');
      assert(x.acos !== null && x.acos !== undefined, x.asin + ' 应有 ACoS');
      assert(x.stockDays !== null && x.stockDays !== undefined, x.asin + ' 应有库存天数');
      assert(x.cvr !== null && x.cvr !== undefined, x.asin + ' 应有转化率');
    });
    /* 7 张 KPI 卡都有值（不再有「未接入」） */
    r.kpis.list.forEach(function (k) { assert(k.available, 'KPI ' + k.key + ' 应有值'); });
    const sales = r.kpis.list.find(function (k) { return k.key === 'sales'; });
    assert(String(sales.value).indexOf('¥') >= 0, '销售额应按 ¥ 汇总');
  });

  await t('home.dashboard 在演示数据下有商品/风险/活动/巡检KPI/目标', async function () {
    const d = require(path.join(ROOT, 'server.js')).dispatch;
    const r = await d('home.dashboard', { range: '7d' });
    assert(r.ok, r.error);
    assert.strictEqual(r.asins.rows.length, 10, '我负责的 ASIN 应有 10 行');
    assert(r.risks.rows.length >= 2, '应至少有 2 条风险：' + r.risks.rows.length);
    assert(r.agenda.items.length >= 1, '活动日历应有条目');
    const inspect = r.kpis.list.find(function (k) { return k.key === 'inspect'; });
    assert(inspect && inspect.available, '今日巡检 KPI 应有值');
    assert(r.goal && r.goal.available, '本月目标应可显示');
    assert(r.context.options.sites.length >= 3, '站点下拉应有多个站点');
  });

  console.log('\n[演示数据完整重置] 旧版残留要清干净、主要页面要齐全');
  await t('选品项目/数据中心/关键词排名 的演示数据字段完整（不再露馅）', async function () {
    const d = require(path.join(ROOT, 'server.js')).dispatch;
    const st = store.load();
    demo.seedDemo(st);
    store.save(st);
    /* 选品项目要经真实评估引擎算利润 */
    const selProj = require(path.join(ROOT, 'lib/selection-project.js'));
    (store.load().spProjects || []).forEach(function (sp) { selProj.evaluate({ id: sp.id }); });
    const sp = await d('sp.projects', {});
    assert(sp.ok && (sp.rows || []).length >= 1, '选品项目应有演示数据');
    assert(sp.rows[0].profit, '选品项目应有利润测算结果');
    const res = await d('res.products', {});
    assert(res.ok && (res.products || []).length >= 5, '数据中心产品库应有演示产品');
    const kw = await d('kw.seo', {});
    assert(kw.ok, '关键词监控 kw.seo 不应再抛 Invalid time value：' + (kw.error || ''));
    const st2 = store.load();
    assert((st2.kwRankHistory || []).every(function (r) { return !!r.date; }), 'kwRankHistory 每条都要有 date 字段');
  });

  await t('seedDemo 会清掉旧 Anker 残留（竞品/促销计划/Listing 诊断/备货等集合）', function () {
    const s = store.load();
    /* 人为放一条旧 Anker 残留到多个集合，模拟线上历史脏数据 */
    s.competitorProducts = [{ id: 'cp_old', title: 'Anker 充电宝旧数据', brand: 'Anker' }];
    s.plans = [{ id: 'plan_old', sku: 'ANKER-001', note: 'Anker 旧计划' }];
    s.supplySkus = [{ id: 'sku_old', name: 'Anker UNI S 旧 SKU', shop: 'Anker 官方店' }];
    s.listingGenProjects = [{ id: 'lgp_old', name: 'Anker Listing 旧项目' }];
    s.agentTasks = [{ id: 'at_old', output: { brand: 'Anker' } }];
    store.save(s);
    const s2 = store.load();
    demo.seedDemo(s2);
    const raw = JSON.stringify(s2);
    assert(!/anker/i.test(raw), '重置后不应再有任何 Anker 残留');
    assert((s2.monitorGroups || []).length >= 1, '竞品监控应有演示组');
    assert((s2.plans || []).length >= 1, '促销计划应有演示数据');
    assert((s2.adsDaily || []).length >= 60, '广告日报应有演示数据');
    assert((s2.adsProjects || []).length >= 1, '广告优化项目应有演示数据');
    assert((s2.selCandidates || []).length >= 1, '选品候选应有演示数据');
    assert((s2.listingGenProjects || []).length >= 1, 'Listing 生成项目应有演示数据');
    assert((s2.kwProducts || []).length >= 1, '关键词监控应有演示数据');
    assert((s2.kbDocs || []).length >= 1, '知识库文档应有演示数据');
  });

  await t('系统配置类集合（users/设置）不被演示重置清掉', function () {
    const s = store.load();
    assert(Array.isArray(s.users), 'users 集合应保留为数组（不被清掉删除）');
    assert(s.settings && typeof s.settings === 'object', 'settings 应保留');
  });

  console.log('\n[演示账号] 能登录、能看数据');
  const auth = require(path.join(ROOT, 'lib/auth.js'));
  await t('创建演示账号', function () {
    const r = auth.createDemo({ email: 'demo@okker.example', pwd: 'Demo#2026' });
    assert.strictEqual(r.ok, true, r.error);
    assert.strictEqual(r.user.role, 'ops', '演示账号应是普通运营（不是 admin）');
    assert.strictEqual(r.user.isDemo, true);
    assert(r.credential.pwd, '应返回可用口令');
  });

  await t('演示账号口令可登录', function () {
    const r = auth.login({ account: 'demo@okker.example', pwd: 'Demo#2026' });
    assert.strictEqual(r.ok, true, r.error);
    assert.strictEqual(r.user.role, 'ops');
  });

  await t('重复创建被拒绝', function () {
    const r = auth.createDemo({ email: 'demo@okker.example', pwd: 'x' });
    assert.strictEqual(r.ok, false);
  });

  console.log('\n[旧版演示数据] 线上已有 Anker 数据时要能识别并重灌');
  await t('demo.status 对旧品牌数据报 needsSeed，init 后重灌成 OKKER 且清理旧账号', async function () {
    const d = require(path.join(ROOT, 'server.js')).dispatch;
    /* 伪造旧版线上状态：demo@anker 账号 + Anker 演示数据 */
    /* 演示账号在全局库；旧版 Anker 演示数据在 demo 空间（隔离后演示数据只存在 demo-db.json） */
    const s = store.load();
    s.users = (s.users || []).filter(function (u) { return !u.isDemo; });
    s.users.push({ id: 'usr_demo_old', name: 'Anker 充电宝团队', role: 'ops', email: 'demo@anker.example',
      isDemo: true, status: 'active', salt: 'x', hash: 'y' });
    store.save(s);
    const ds = store.loadScope('demo');
    ds.launchProjects2 = [{ id: 'lp1', name: 'Anker 充电宝 737', site: 'US' },
      { id: 'lp2', name: 'Anker Nano 10000', site: 'US' }, { id: 'lp3', name: 'Anker MagGo Slim', site: 'US' }];
    ds.promoProducts = [{ id: 'pp1', name: 'Anker 充电宝 737' }, { id: 'pp2', name: 'Anker Nano 10000' }, { id: 'pp3', name: 'Anker MagGo Slim' }];
    store.saveScope('demo', ds);

    const st = await d('auth.demo.status', {});
    assert(st.exists, '旧数据下仍应有演示账号');
    assert.strictEqual(st.needsSeed, true, '旧品牌数据应标记为需要重灌');
    assert.strictEqual(st.currentBrand, false, '旧品牌不应算当前品牌');

    const ini = await d('auth.demo.init', {});
    assert(ini.ok, 'init 应成功');
    const s2 = store.loadScope('demo');
    assert(s2.launchProjects2.length >= 5, '重灌后应有插头演示项目');
    assert(/OKKER/.test(s2.launchProjects2[0].name), '重灌后应是 OKKER 产品');
    assert(!JSON.stringify(s2).includes('Anker'), '重灌后不应残留 Anker');
    const demoUsers = (store.load().users || []).filter(function (u) { return u.isDemo; });
    assert.strictEqual(demoUsers.length, 1, '只应保留 1 个演示账号');
    assert.strictEqual(demoUsers[0].email, 'demo@okker.example');
    assert.strictEqual(demoUsers[0].name, 'OKKER 插头团队');

    const st2 = await d('auth.demo.status', {});
    assert.strictEqual(st2.needsSeed, false, '重灌后不应再报需要重灌');
    const en = await d('auth.demo.enter', {});
    assert(en.ok && en.demo && en.token, '重灌后演示账号应能一键进入');
  });

  console.log('\n[快捷入口] demo / demo + 一键进入');
  await t('可把演示账号口令设为 demo，用户名设为 demo', function () {
    const r = auth.resetDemo({ username: 'demo', pwd: 'demo' });
    assert.strictEqual(r.ok, true, r.error);
    assert.strictEqual(r.credential.account, 'demo');
    const lg = auth.login({ account: 'demo', pwd: 'demo' });
    assert.strictEqual(lg.ok, true, '应能用 demo/demo 登录：' + (lg.error || ''));
    assert.strictEqual(lg.user.role, 'ops');
  });

  await t('一键进入演示不需要口令', function () {
    const demoUser = (store.load().users || []).find(function (u) { return u.isDemo; });
    const r = auth.sessionFor(demoUser.id);
    assert.strictEqual(r.ok, true, r.error);
    assert(r.token && r.token.length > 20, '应返回会话 token');
  });

  await t('一键进入只对演示账号开放（真实账号必须输口令）', function () {
    const st = store.load();
    const real = (st.users || []).find(function (u) { return !u.isDemo; });
    if (!real) return;
    const r = auth.sessionFor(real.id);
    assert.strictEqual(r.ok, false, '非演示账号不得免口令进入');
    assert(/只允许演示账号/.test(r.error));
  });

  await t('登录页有演示入口，且支持 ?demo=1 直达', function () {
    const html = fs.readFileSync(path.join(ROOT, 'public/login.html'), 'utf8');
    assert(/id="lg-demo"/.test(html), '应有演示按钮');
    assert(/一键体验演示账号/.test(html), '按钮文案');
    assert(/演示数据仅供体验/.test(html), '应有免责提示');
    const js = fs.readFileSync(path.join(ROOT, 'public/js/login.js'), 'utf8');
    assert(/auth\.demo\.enter/.test(js), '应调用一键进入接口');
    assert(/get\('demo'\) === '1'/.test(js), '应支持 ?demo=1 直达');
  });
  await t('演示入口只用已定义的 rpc()，且先建账号再进入（回归：曾误调不存在的 call() 显示网络异常）', function () {
    const js = fs.readFileSync(path.join(ROOT, 'public/js/login.js'), 'utf8');
    /* 去掉注释再查，避免注释里提到 call() 造成误报 */
    const code = js.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    /* 登录页的请求函数叫 rpc；曾把演示按钮写成 call('auth.demo.enter')，运行时 ReferenceError 被 catch 成「网络异常」 */
    assert(!/(^|[^.\w])call\(/.test(code), 'login.js 代码中不应再出现未定义的 call( 调用');
    assert(/rpc\('auth\.demo\.status'/.test(js), '进入前应先查演示账号是否存在');
    assert(/rpc\('auth\.demo\.init'/.test(js), '账号不存在时应先初始化演示账号与演示数据');
    assert(/rpc\('auth\.demo\.enter'/.test(js), '最后再一键进入');
    /* 顺序：status → init → enter */
    const iStatus = js.indexOf("rpc('auth.demo.status'");
    const iInit = js.indexOf("rpc('auth.demo.init'");
    const iEnter = js.indexOf("rpc('auth.demo.enter'");
    assert(iStatus > 0 && iStatus < iInit && iInit < iEnter, '调用顺序应为 status → init → enter');
  });

  console.log('\n[性能] 静态资源压缩');
  const srv = require(path.join(ROOT, 'server.js'));
  const app = srv.createServer();
  const port = 18901;
  await new Promise(function (r) { app.listen(port, '127.0.0.1', r); });

  function head(p) {
    return new Promise(function (resolve, reject) {
      http.get({ host: '127.0.0.1', port: port, path: p,
        headers: { 'Accept-Encoding': 'gzip' } }, function (res) {
        let n = 0;
        res.on('data', function (c) { n += c.length; });
        res.on('end', function () { resolve({ headers: res.headers, size: n, code: res.statusCode }); });
      }).on('error', reject);
    });
  }

  try {
    await t('JS 返回 gzip 且体积明显变小', async function () {
      const raw = fs.statSync(path.join(ROOT, 'public/js/listing-gen.js')).size;
      const r = await head('/js/listing-gen.js?v=perf');
      assert.strictEqual(r.code, 200);
      assert.strictEqual(r.headers['content-encoding'], 'gzip', '应返回 gzip');
      assert(r.size < raw * 0.5, '压缩后应小于原体积一半，实际 ' + r.size + '/' + raw);
    });

    await t('带版本号的资源走长缓存', async function () {
      const r = await head('/js/app.js?v=20261212r');
      assert(/max-age=604800/.test(r.headers['cache-control'] || ''), '应设长缓存：' + r.headers['cache-control']);
    });

    await t('CSS 也被压缩', async function () {
      const r = await head('/css/app.css?v=x');
      assert.strictEqual(r.headers['content-encoding'], 'gzip');
    });

    await t('图片等二进制不做 gzip（避免白费 CPU）', async function () {
      const r = await head('/favicon.png');
      assert(!r.headers['content-encoding'] || r.headers['content-encoding'] !== 'gzip',
        'PNG 不应被 gzip');
    });
  } finally {
    await new Promise(function (r) { app.close(r); });
  }

  console.log('\n[平台管理中心] 授权中心');
  await t('平台管理中心有「授权中心」导航项', function () {
    const pc = fs.readFileSync(path.join(ROOT, 'public/js/platform-console.js'), 'utf8');
    assert(/id: 'grant', name: '授权中心'/.test(pc), '缺授权中心导航');
    assert(/case 'grant': return grantView/.test(pc), '缺 grant 路由');
    assert(/grant\.html/.test(pc), '应内嵌 grant.html');
  });

  await t('平台总览统计「已开授权账号」', function () {
    const pc = fs.readFileSync(path.join(ROOT, 'public/js/platform-console.js'), 'utf8');
    assert(/已开授权账号/.test(pc), '总览缺账号卡片');
    const lib = fs.readFileSync(path.join(ROOT, 'lib/platform-console.js'), 'utf8');
    assert(/accounts: accountsStat/.test(lib), '后端应返回账号统计');
    assert(/isDemo/.test(lib), '统计应排除演示账号');
  });

  await t('支持 ?nav=grant 直达授权中心', function () {
    const pc = fs.readFileSync(path.join(ROOT, 'public/js/platform-console.js'), 'utf8');
    assert(/get\('nav'\)/.test(pc), '应解析 nav 参数');
  });

  console.log('\n[权限] 创作者可管账号（消除与 AI 管理员重复）');
  await t('创作者能读账号列表', function () {
    /* 造一个创作者 */
    const s2 = store.load();
    s2.users = s2.users || [];
    if (!s2.users.some(function (u) { return u.role === 'creator'; })) {
      const ph = { salt: 'x', hash: 'y' };
      s2.users.push({ id: 'usr_creator_t', name: '平台创作者', role: 'creator',
        email: 'creator@t.com', username: '', phone: '', salt: ph.salt, hash: ph.hash,
        perms: { agents: ['*'], skills: ['*'], data: ['*'] }, status: 'active' });
      store.save(s2);
    }
    const creator = store.load().users.find(function (u) { return u.role === 'creator'; });
    const r = auth.adminOf({ token: 'fake' });
    assert.strictEqual(r.ok, false, '假 token 应失败');
    /* 真实校验：adminOf 源码必须放行 creator */
    const src = fs.readFileSync(path.join(ROOT, 'lib/auth.js'), 'utf8');
    assert(/role !== 'admin' && r\.user\.role !== 'creator'/.test(src),
      '账号管理鉴权应同时放行 admin 与 creator');
  });

  await t('运营账号仍不能读账号列表', function () {
    const src = fs.readFileSync(path.join(ROOT, 'lib/auth.js'), 'utf8');
    const fn = src.slice(src.indexOf('function adminOf'), src.indexOf('function adminOf') + 500);
    assert(/role !== 'admin' && r\.user\.role !== 'creator'/.test(fn),
      '运营账号必须被拦住');
  });

  await t('授权中心页面允许创作者访问', function () {
    const g = fs.readFileSync(path.join(ROOT, 'public/js/grant.js'), 'utf8');
    assert(/role !== 'admin' && r\.user\.role !== 'creator'/.test(g),
      'grant.js 应放行 creator');
  });

  await t('授权中心支持删除账号（便于清理重复的管理员）', function () {
    const g = fs.readFileSync(path.join(ROOT, 'public/js/grant.js'), 'utf8');
    assert(/data-act="del"/.test(g), '应有删除按钮');
    assert(/admin\.user\.del|delUser/.test(g), '应有删除逻辑');
  });

  console.log('\n[导航] 选品入口已合并');
  await t('项目管理组不再重复列出选品工作台', function () {
    const nav = fs.readFileSync(path.join(ROOT, 'public/js/nav.js'), 'utf8');
    const projBlock = nav.slice(nav.indexOf("id: 'projects'"), nav.indexOf("id: 'ai'"));
    assert(projBlock.indexOf("label: '选品工作台'") < 0, '项目管理组不应再有「选品工作台」');
    assert(projBlock.indexOf("label: '新品项目管理'") >= 0, '应保留新品项目管理');
    assert(projBlock.indexOf("label: '新品推广监控'") >= 0, '应保留新品推广监控');
  });

  await t('AI 助手中心仍保留选品助手入口', function () {
    const nav = fs.readFileSync(path.join(ROOT, 'public/js/nav.js'), 'utf8');
    const toolsBlock = nav.slice(nav.indexOf("id: 'tools'"), nav.indexOf("id: 'projects'"));
    assert(/label: '选品助手'/.test(toolsBlock), '选品助手入口应保留');
  });

  await t('页面标题统一为选品助手', function () {
    const nav = fs.readFileSync(path.join(ROOT, 'public/js/nav.js'), 'utf8');
    assert(/selection: '选品助手'/.test(nav), '标题应为选品助手');
    assert(!/selection: '选品工作台'/.test(nav), '不应再显示选品工作台');
  });

  await t('旧链接 #selection 仍可用', function () {
    const sel = fs.readFileSync(path.join(ROOT, 'public/js/selection.js'), 'utf8');
    assert(/Views\.selection\s*=/.test(sel), 'selection 视图应仍存在');
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  if (fail) process.exit(1);
})().catch(function (e) {
  console.error('  ✗ 测试异常：' + e.message);
  process.exit(1);
});
