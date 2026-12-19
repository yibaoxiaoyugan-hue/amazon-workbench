/* AI 羊羊办公室 · 连续场景渲染
 *
 * 与旧版的区别：
 *  旧版把 Boss 单间 / 活力角 / 协作区 / 茶水间 / 厕所拆成白色圆角卡片，
 *  看起来像"仪表盘拼图"，房间之间没有空间关系，还留出大片空白。
 *  新版用一张连续场景（1600×1160 坐标系）：同一块地面、有厚度的外墙、
 *  玻璃隔间、走道相连，8 个工位按真实 Agent 落座。
 *
 * 角色渲染：复用项目既有的 sheep()（与 sheep.js 规范同源，8 种状态、256 坐标系）。
 *  羊坐在桌后 → 桌面遮挡下半身 → 显示器在桌面前景，形成正确层次。
 *  参考稿里自带的 11 只演示羊已全部移除，避免"演示羊 + 真实羊"叠在一起。
 *
 * 数据诚实原则：
 *  - 座位数（8）是场景容量，与真实 Agent 数分开表达，不为了画面凑数；
 *  - 没有 Agent 的空工位显示空椅子，不放假羊；
 *  - 羊的状态、任务、进度全部来自后端 dashboard，不编造。
 */
(function (w) {
  'use strict';

  /* 场景坐标系（与 office-scene.js 的 viewBox 一致） */
  const SCENE_W = 1600;
  const SCENE_H = 1160;

  /* 可视区域：原图上下各有一条"留白带"（顶部标题、底部图例），
     占掉近 1/4 高度还什么都不显示。这里只取中间的房间本体，
     上下空白直接裁掉，房间因此整体放大。 */
  const VIEW_X = 40;
  const VIEW_Y = 150;      /* 标题区下沿 */
  const VIEW_W = 1520;
  const VIEW_H = 905;      /* 到图例上方，房间底边 y≈1055 留一点边距 */

  /* 座位锚点：取自参考稿里演示羊的位置，与桌椅严丝合缝。
     anchor 的 cy 是「羊脚底应在的场景 y」——被桌面自然遮住下半身。 */
  const SEAT_ANCHORS = [
    { id: 'S1', x: 531.5, cy: 590 },
    { id: 'S2', x: 760.5, cy: 590 },
    { id: 'S3', x: 989.5, cy: 590 },
    { id: 'S4', x: 1218.5, cy: 590 },
    { id: 'S5', x: 531.5, cy: 818 },
    { id: 'S6', x: 760.5, cy: 818 },
    { id: 'S7', x: 989.5, cy: 818 },
    { id: 'S8', x: 1218.5, cy: 818 }
  ];
  /* Boss 单间的位置：脚底落在 Boss 桌后 */
  const BOSS_ANCHOR = { x: 350.5, cy: 400 };
  /* 羊在场景中的显示尺寸（坐姿，被桌面遮住下半身） */
  const SHEEP_SEAT_SIZE = 132;
  const SHEEP_BOSS_SIZE = 140;
  /* 羊在 256 坐标系里脚底约在 y=223 */
  const SHEEP_FOOT_Y = 223;
  /* 座位号 → 显示编号（参考稿桌面上的 01–08 小标） */
  const SEAT_NO = ['01', '02', '03', '04', '05', '06', '07', '08'];

  function esc(x) { return w.App && w.App.esc ? w.App.esc(x) : String(x == null ? '' : x); }
  function arr(x) { return Array.isArray(x) ? x : []; }

  /* Agent 的业务状态 → 羊的视觉状态（沿用已有枚举，不新增） */
  function lookState(a) {
    if (a.zone === 'error' || a.zone === 'wait') return 'alert';
    if (a.zone === 'desk') return a.state === 'thinking' ? 'thinking' : 'working';
    if (a.zone === 'chief') return 'reporting';
    if (a.zone === 'walk') return 'walking';
    if (a.isChief) return (a.stats && a.stats.done > 0) ? 'reporting' : 'resting';
    return (a.stats && a.stats.done > 0) ? 'resting' : 'idle';
  }

  /* 单只羊：用项目既有的 sheep() 生成，按「脚底对齐」放进场景坐标。
     cy 是期望的脚底 y，这样羊一定站在桌后的地面上，不会浮空。 */
  /* ---------------- 空闲羊：部分摸鱼、部分漫步 ----------------
   * 规则（按用户要求）：
   *  - Boss 永远在办公室，不参与；
   *  - 有活干的羊在工位、屏幕亮；
   *  - 空闲的羊按 key 哈希固定分成两拨：一半留工位摸鱼（屏幕暗、刷手机），
   *    一半走到房间空地上溜达。
   * 用哈希而不是随机，保证每次重新渲染羊不会在"坐"和"走"之间乱跳。
   */
  function hashKey(str) {
    let h = 0;
    for (let i = 0; i < String(str).length; i++) h = (h * 31 + String(str).charCodeAt(i)) % 997;
    return h;
  }

  /* 可漫步的空地：房间中部的过道与工位之间，避开桌椅和左右房间 */
  /* ---------------- 场所：羊除了工位，还会去这四个地方 ----------------
   * 坐标与工位锚点同一坐标系（原图 1600×1160）。
   * 每个场所给多个站位，避免两只羊叠在一起。
   * 状态也按场所区分：跑步机=运动、沙发=躺、茶水间=喝咖啡、洗手间=排队。
   */
  const SPOTS = {
    /* 跑步机：左下角的机器上，羊站上去 */
    treadmill: [
      { x: 200, y: 600, state: 'walking', label: '跑步中' },
      { x: 232, y: 640, state: 'walking', label: '跑步中' }
    ],
    /* 沙发：左下角沙发，羊坐着 */
    sofa: [
      { x: 175, y: 900, state: 'resting', label: '沙发上躺平' },
      { x: 245, y: 905, state: 'resting', label: '沙发上瘫着' }
    ],
    /* 茶水间：中上方吧台前 */
    pantry: [
      { x: 700, y: 330, state: 'resting', label: '在茶水间' },
      { x: 820, y: 330, state: 'resting', label: '接咖啡中' },
      { x: 940, y: 330, state: 'resting', label: '喝水休息' }
    ],
    /* 洗手间：右上角门口 */
    restroom: [
      { x: 1330, y: 330, state: 'idle', label: '去洗手间' },
      { x: 1390, y: 380, state: 'idle', label: '排队中' }
    ]
  };

  /* 空闲羊去哪儿：按 key 哈希决定，位置稳定不乱跳 */
  const SPOT_ORDER = ['treadmill', 'sofa', 'pantry', 'restroom'];

  /* 纯漫步的空地点（不属于任何场所，就是走道上溜达） */
  const WALK_SPOTS = [
    { x: 340, y: 700 }, { x: 560, y: 710 }, { x: 790, y: 700 },
    { x: 1010, y: 712 }, { x: 1240, y: 700 },
    { x: 360, y: 975 }, { x: 620, y: 985 }, { x: 880, y: 975 },
    { x: 1120, y: 985 }, { x: 1300, y: 970 }
  ];
  

  function walkSpotFor(key, used) {
    const n = WALK_SPOTS.length;
    let idx = hashKey(key) % n;
    /* 撞了就往下一个挪，避免两只羊叠在同一个点 */
    for (let i = 0; i < n; i++) {
      const spot = WALK_SPOTS[(idx + i) % n];
      const k = spot.x + ',' + spot.y;
      if (!used[k]) { used[k] = 1; return spot; }
    }
    return WALK_SPOTS[idx];
  }

  /* 漫步羊比坐着的略小，符合近大远小的观感 */
  const SHEEP_WALK_SIZE = SHEEP_SEAT_SIZE * 0.92;

  /* 漫步羊的名字牌：带「点我」提示，点击进互动 */
  function walkTag(a, x, y, where) {
    const label = (a.look && a.look.title) || a.name || '';
    const color = (a.look && a.look.color) || '#5B52A8';
    const sub = where ? '<text x="0" y="16" text-anchor="middle" font-size="9" fill="#9A93B8">' +
      esc(where) + '</text>' : '';
    return '<g class="owsc-walktag" data-k="' + esc(a.key) + '" transform="translate(' + x + ',' + (y + 16) + ')">' +
      '<rect x="-46" y="-11" width="92" height="' + (where ? 32 : 20) + '" rx="9" fill="#FFFFFF" fill-opacity="0.95" stroke="' +
      color + '" stroke-opacity="0.35" stroke-width="1.4"/>' +
      '<text x="0" y="3" text-anchor="middle" font-size="11" fill="' + color + '" font-weight="600">' +
      esc(label) + '</text>' + sub + '</g>';
  }

  function placeSheep(a, cx, cy, size, opts) {
    const o = opts || {};
    const st = o.state || lookState(a);
    const half = size / 2;
    const scale = size / 256;
    /* 256 坐标系里脚底在 223，反推 SVG 元素顶部 */
    const top = cy - SHEEP_FOOT_Y * scale;
    const inner = w.AgentOffice && w.AgentOffice.sheepMarkup
      ? w.AgentOffice.sheepMarkup({ state: st, mark: a.look.mark, color: a.look.color,
          style: a.look.style, accent: a.look.accent, noShadow: true })
      : '';
    return '<g class="owsc-sheep' + (o.cls ? ' ' + o.cls : '') + '"' +
      ' data-k="' + esc(a.key) + '" role="img" ' +
      ' aria-label="' + esc(a.name + ' · ' + a.stateLabel + (a.task ? ' · ' + a.task : '')) + '">' +
      '<svg x="' + (cx - half) + '" y="' + top + '" width="' + size + '" height="' + size +
      '" viewBox="0 0 256 256" preserveAspectRatio="xMidYMid meet">' + inner + '</svg>' +
      '</g>';
  }

  /* 名字 + 状态胶囊：放在桌面【下方】的空档里，
     不能压在羊身上（否则会遮住羊的腿，看起来很乱）。 */
  function nameTag(a, cx, cy, opts) {
    const o = opts || {};
    const busy = a.zone === 'desk' || a.zone === 'chief';
    const bad = a.zone === 'error' || a.zone === 'wait';
    const w0 = 148, h0 = 32;
    const x = cx - w0 / 2;
    /* dy 相对座位脚底：工位牌挂在桌面下沿之外 */
    const y = cy + (o.dy || 40);
    const dot = bad ? '#E45C69' : (busy ? '#8B6CFF' : '#C9C2DE');
    const label = busy
      ? ('执行中' + (a.progress === null || a.progress === undefined ? '' : ' ' + a.progress + '%'))
      : (bad ? '异常' : a.stateLabel);
    return '<g class="owsc-tag' + (bad ? ' bad' : '') + (busy ? ' on' : '') + '" data-k="' + esc(a.key) + '">' +
      '<rect x="' + x + '" y="' + y + '" width="' + w0 + '" height="' + h0 + '" rx="8"' +
      ' fill="#FFFFFF" fill-opacity="0.96" stroke="' + (bad ? '#F3C9CD' : '#E6E0F8') + '" stroke-width="1.4"/>' +
      '<circle cx="' + (x + 13) + '" cy="' + (y + 11) + '" r="4.5" fill="' + dot + '"/>' +
      '<text x="' + (x + 24) + '" y="' + (y + 15) + '" font-size="12.5" font-weight="700" fill="#2F2F3A">' +
      esc(a.look.title || a.name) + '</text>' +
      '<text x="' + (x + 12) + '" y="' + (y + 27) + '" font-size="10.5" fill="' +
      (bad ? '#D64545' : (busy ? '#6C5CE7' : '#8B84B8')) + '">' + esc(label) + '</text>' +
      (busy && a.progress !== null && a.progress !== undefined
        ? '<rect x="' + (x + 98) + '" y="' + (y + 7) + '" width="38" height="5" rx="2.5" fill="#EDE7FF"/>' +
          '<rect x="' + (x + 98) + '" y="' + (y + 7) + '" width="' + Math.round(38 * Math.max(0, Math.min(100, a.progress)) / 100) +
          '" height="5" rx="2.5" fill="#8B6CFF"/>'
        : '') +
      '</g>';
  }

  /* 空工位：只标灰号，不放假羊 */
  function emptySeat(anchor, idx) {
    return '<g class="owsc-empty">' +
      '<text x="' + anchor.x + '" y="' + (anchor.cy + 26) + '" font-size="12" fill="#B0A9CE" text-anchor="middle">' +
      (SEAT_NO[idx] || '') + ' 空位</text></g>';
  }

  /* 桌面前景层：
     用 clipPath 裁出 8 张工位桌（含桌面上的显示器），叠在羊的上方 ——
     这样羊的下半身被桌面自然遮住，显示器也一定落在桌面上。
     几何用 <use> 引用同一份定义，避免把 40KB 场景重复 8 遍。 */
  function deskForeground() {
    const clips = SEAT_ANCHORS.map(function (a, i) {
      const w = 210, h = 100;                /* 覆盖桌面 + 显示器 */
      const x = a.x - w / 2;
      const y = a.cy - 48;
      return '<clipPath id="owdesk-' + i + '"><rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '"/></clipPath>';
    }).join('');
    const layers = SEAT_ANCHORS.map(function (a, i) {
      return '<g clip-path="url(#owdesk-' + i + ')"><use href="#owsc-geo" /></g>';
    }).join('');
    return '<defs>' + clips + '</defs><g class="owsc-deskfg">' + layers + '</g>';
  }

  /* 主渲染：给定真实 Agent 列表，铺进场景。
   * d.query.filter / d.query.search 由顶部筛选传入：不匹配的羊淡化（不隐藏），
     这样场景不会因为筛选而"缺人"，空间关系始终完整。 */
  function scene(d) {
    const agents = arr(d && d.agents);
    const q = (d && d.query) || {};
    const hit = function (a) {
      if (!q.search && !q.filter) return true;
      const s = String(q.search || '').toLowerCase();
      if (s) {
        const blob = [a.name, a.look && a.look.title, a.task, a.role].join(' ').toLowerCase();
        if (blob.indexOf(s) < 0) return false;
      }
      if (!q.filter || q.filter === 'total') return true;
      if (q.filter === 'working') return a.zone === 'desk' || a.zone === 'chief';
      if (q.filter === 'idle') return a.zone === 'lounge';
      if (q.filter === 'error') return a.zone === 'error' || a.zone === 'wait';
      if (q.filter === 'done') return (a.stats || {}).done > 0;
      return true;
    };

    const chief = agents.find(function (a) { return a.isChief; });
    const staff = agents.filter(function (a) { return !a.isChief; });

    /* 先决定谁"在岗"、谁"闲逛"。
       在岗 = 有活干（desk/error/wait）+ 空闲但被分到摸鱼的那部分。
       闲逛 = 空闲且被分到漫步的那部分 —— 它们不占工位，位置在房间里。 */
    const idleStaff = staff.filter(function (a) { return a.zone === 'lounge' || a.zone === 'walk'; });
    const works = staff.filter(function (a) { return !(a.zone === 'lounge' || a.zone === 'walk'); });

    /* 空闲羊按 key 哈希排序后一分为二：前一半走动，后一半摸鱼 */
    const sortedIdle = idleStaff.slice().sort(function (a, b) {
      return hashKey(a.key) - hashKey(b.key);
    });
    /* 分流规则：
       - 只有 1 只空闲时，让它走动（否则看不到"到处乱走"）；
       - 2 只及以上时，走动的取一半（向下取整），保证至少留 1 只在工位摸鱼。
       之前用 Math.ceil，2 只空闲时 1 只走 1 只坐看着没问题，
       但 1 只空闲时 ceil(0.5)=1 会让摸鱼组为空，边界没覆盖到。 */
    const idleN = sortedIdle.length;
    /* 约 6 成出去（去场所或溜达），4 成留工位摸鱼。
       全按一半分的话，7 只空闲只有 3 只出去，四个场所凑不齐人。 */
    const walkCount = idleN <= 1 ? idleN : Math.min(idleN - 1, Math.ceil(idleN * 0.6));
    const movers = sortedIdle.slice(0, walkCount);
    const slackers = sortedIdle.slice(walkCount);

    /* 出去溜达的这批再细分：按顺序轮流填四个场所（跑步机→沙发→茶水间→洗手间），
       每个场所填满再进下一个，这样四个地方都能有人。
       最后剩下的少数（哈希尾数为 8/9 的）在走道上溜达，增加真实感。 */
    const spotUsage = {};
    const walkers = [];
    let spotCursor = 0;
    movers.forEach(function (a, i) {
      const h = hashKey(a.key);
      /* 少量（约 15%）纯溜达 */
      if (h % 7 === 0) {
        walkers.push(Object.assign({}, a, { _spot: null }));
        return;
      }
      /* 从游标位置找下一个还有空位的场所，最多绕两圈 */
      for (let tryN = 0; tryN < SPOT_ORDER.length * 2; tryN++) {
        const name = SPOT_ORDER[spotCursor % SPOT_ORDER.length];
        const list = SPOTS[name];
        const used = spotUsage[name] || 0;
        if (used < list.length) {
          spotUsage[name] = used + 1;
          spotCursor++;
          walkers.push(Object.assign({}, a, { _spot: { place: name, pos: list[used] } }));
          return;
        }
        spotCursor++;
      }
      walkers.push(Object.assign({}, a, { _spot: null }));
    });
    const slackKeys = {};
    slackers.forEach(function (a) { slackKeys[a.key] = true; });

    /* 座位分配：在岗的羊按真实顺序落座，超出容量时明确提示，不静默丢弃 */
    const seated = works.concat(slackers).slice(0, SEAT_ANCHORS.length);
    const overflow = works.concat(slackers).slice(SEAT_ANCHORS.length);

    const parts = [];

    /* 1) 场景几何（家具与空间）：包成可被 <use> 引用的组 */
    const geo = (w.OfficeSceneGeo && w.OfficeSceneGeo.geometry) || '';
    parts.push('<defs><g id="owsc-geo">' + geo + '</g></defs>');
    parts.push('<g class="owsc-furniture"><use href="#owsc-geo" /></g>');

    /* 2) Boss 单间里的羊 */
    if (chief) {
      parts.push(placeSheep(chief, BOSS_ANCHOR.x, BOSS_ANCHOR.cy, SHEEP_BOSS_SIZE,
        { state: lookState(chief), cls: 'boss' + (hit(chief) ? '' : ' dim') }));
    }

    /* 3) 8 个工位：羊坐在桌后（桌面在场景几何里，天然遮住下半身） */
    SEAT_ANCHORS.forEach(function (anchor, i) {
      const a = seated[i];
      if (!a) { parts.push(emptySeat(anchor, i)); return; }
      /* 摸鱼的羊改成坐着刷手机的造型；有活干的用默认（工作/思考）造型 */
      const slack = !!slackKeys[a.key];
      parts.push(placeSheep(a, anchor.x, anchor.cy, SHEEP_SEAT_SIZE,
        { cls: (hit(a) ? '' : 'dim') + (slack ? ' slack' : ''), state: slack ? 'slacking' : null }));
    });

    /* 3.2) 出去的羊：去场所的站在跑步机/沙发/茶水间/洗手间，
       没分配到场所的在走道上溜达。两者都带"点我"提示。 */
    const usedSpots = {};
    walkers.forEach(function (a) {
      const sp = a._spot;
      const pos = sp ? sp.pos : walkSpotFor(a.key, usedSpots);
      const state = sp ? sp.pos.state : 'walking';
      const label = sp ? sp.pos.label : '走道上溜达';
      parts.push(placeSheep(a, pos.x, pos.y, SHEEP_WALK_SIZE,
        { cls: 'walk' + (sp ? ' at-' + sp.place : '') + (hit(a) ? '' : ' dim'), state: state }));
      if (hit(a)) parts.push(walkTag(a, pos.x, pos.y, label));
    });

    /* 3.5) 桌面前景层：把同一份几何按「桌面区域」再画一遍并裁切，
       这样桌子与显示器压在羊的前面，形成正确的「坐在桌后」遮挡关系。
       不额外画桌子的好处是：几何只有一份，不会和背景家具错位。 */
    parts.push(deskForeground());

    /* 4) 名字状态牌：统一放到最上层，避免被家具遮住 */
    SEAT_ANCHORS.forEach(function (anchor, i) {
      const a = seated[i];
      if (!a) return;
      parts.push(nameTag(a, anchor.x, anchor.cy, { dy: 34 }));
    });
    if (chief) parts.push(nameTag(chief, BOSS_ANCHOR.x, BOSS_ANCHOR.cy, { dy: 32 }));

    /* 5) 底部：容量与真实数量的口径说明 + 溢出提示 */
    const note = overflow.length
      ? '座位已满（' + SEAT_ANCHORS.length + ' 座），还有 ' + overflow.length + ' 个 Agent 未落座：' +
        overflow.map(function (a) { return a.look.title || a.name; }).join('、')
      : '';

    return '<div class="owsc-wrap">' +
      (note ? '<div class="owsc-overflow">' + esc(note) + '</div>' : '') +
      '<svg class="owsc-svg" viewBox="' + VIEW_X + ' ' + VIEW_Y + ' ' + VIEW_W + ' ' + VIEW_H + '" ' +
      'preserveAspectRatio="xMidYMid meet" role="img" ' +
      'aria-label="AI 羊羊办公室：Boss 单间、' + SEAT_ANCHORS.length + ' 个办公位、茶水间、休息角与洗手间">' +
      parts.join('') +
      '</svg></div>';
  }

  w.OfficeSceneRender = {
    scene: scene,
    SEAT_ANCHORS: SEAT_ANCHORS,
    BOSS_ANCHOR: BOSS_ANCHOR,
    lookState: lookState,
    SCENE_W: SCENE_W,
    SCENE_H: SCENE_H
  };

  /* 接管页面入口：agent-center 调的是 w.OfficeScene.scene(...)。
     用连续场景替换旧的"三列圆角卡片"布局，保留 sheep() 与状态枚举不变。 */
  w.OfficeScene = w.OfficeScene || {};
  w.OfficeScene.scene = scene;
})(window);
