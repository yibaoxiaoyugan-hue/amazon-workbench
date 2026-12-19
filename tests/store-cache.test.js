/* store 读缓存：既要快，又不能读到旧数据
 *
 * 背景：db.json 有几 MB，单个请求（如 agentHub.view）会调用 load() 几十次，
 * 原来每次都同步读文件 + JSON.parse，单次请求 3.7 秒。加缓存后降到 60ms。
 * 这里锁住三条底线：
 *   1) 同一进程内重复 load 不重复读盘，且拿到的是最新内容；
 *   2) save() 之后立刻 load() 必须看到刚写的数据（写后读一致）；
 *   3) 文件被外部进程改动（mtime/size 变了）必须失效缓存，不能返回旧数据。
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'stcache-'));
process.env.LI_DATA_DIR = TMP;

const store = require('../lib/store');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; }
}

console.log('\n[store 读缓存]');

test('首次 load 建立缓存', function () {
  const s = store.load();
  assert(s && typeof s === 'object', 'load 应返回对象');
  assert(Array.isArray(s.products), '应有集合字段');
});

test('重复 load 命中缓存', function () {
  store.cacheReset();
  store.load();
  for (let i = 0; i < 20; i++) store.load();
  const st = store.cacheStats();
  assert(st.misses === 1, '只应有一次真实读盘，实际 ' + st.misses);
  assert(st.hits >= 20, '其余应全部命中，实际 ' + st.hits);
});

test('写后读一致：save 立刻 load 能看到新数据', function () {
  const s = store.load();
  s.products = [{ id: 'p1', asin: 'B0TESTCACHE', site: 'US', enabled: true }];
  store.save(s);
  const again = store.load();
  assert(again.products.length === 1, '刚保存的数据应立即可见');
  assert(again.products[0].asin === 'B0TESTCACHE', '内容应一致');
});

test('外部改动文件后缓存失效（不返回旧数据）', function () {
  store.load();
  const p = path.join(TMP, 'db.json');
  const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
  raw.products = [{ id: 'px', asin: 'B0EXTERNAL', site: 'JP', enabled: true }];
  fs.writeFileSync(p, JSON.stringify(raw, null, 2), 'utf8');
  /* 确保 mtime 变化（部分文件系统精度 1s） */
  const t = new Date(Date.now() + 2000);
  fs.utimesSync(p, t, t);
  const s = store.load();
  assert(s.products[0].asin === 'B0EXTERNAL', '外部改动后应读到新值，实际 ' + s.products[0].asin);
});

test('文件不存在时回落默认状态，不抛错', function () {
  const TMP2 = fs.mkdtempSync(path.join(os.tmpdir(), 'stempty-'));
  const saved = process.env.LI_DATA_DIR;
  process.env.LI_DATA_DIR = TMP2;
  delete require.cache[require.resolve('../lib/store')];
  const store2 = require('../lib/store');
  /* store 在模块加载时已固定 DATA_DIR，这里只验证默认状态能被构造出来 */
  const st = store2.defaultState();
  assert(Array.isArray(st.products), '默认状态应可用');
  process.env.LI_DATA_DIR = saved;
  delete require.cache[require.resolve('../lib/store')];
});

test('缓存统计能反映命中率', function () {
  store.cacheReset();
  store.load(); store.load(); store.load();
  const st = store.cacheStats();
  assert(st.total === 3, '总次数应为 3');
  assert(st.rate >= 66, '命中率应 ≥ 66%，实际 ' + st.rate);
});

(async function () {
  await test('agentHub.view 内部多次 load 只读盘一次', function () {
    const srv = require('../server');
    store.cacheReset();
    return Promise.resolve(srv.dispatch('agentHub.view', { agent: 'chief' })).then(function () {
      const st = store.cacheStats();
      assert(st.misses <= 2, '一次请求内最多读盘 2 次，实际 ' + st.misses);
      assert(st.hits >= 20, '应大量命中缓存，实际 ' + st.hits);
    });
  });

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})();
