/* AI 羊羊办公室：绵羊 SVG（严格按「小羊 · 企业 AI Agent 办公吉祥物」规范）
 *
 * 规范要点（来自设计稿，不得随意改动）：
 *   - 坐标系 256×256，与 8 个状态图完全一致，便于直接对照设计稿；
 *   - 固定识别元素：白色椭圆身体 + 八瓣云朵轮廓 + 灰米色圆角脸 + 紫色工牌；
 *   - 固定部位：身体、脸、耳朵、额头毛、五官间距、工牌；
 *   - 变化部位：眼神、嘴型、短手、短腿角度、道具、场景；
 *   - 配色：主紫 #8B6CFF、浅紫 #EDE7FF、深字色 #2F2F3A、羊毛白 #FFFFFF、脸 #EEEAF3、轮廓 #D8CFF0、报警红 #E45C69。
 *
 * 八个状态：idle / working / thinking / reporting / alert / resting / sleeping / walking
 * 页面里为了让每只羊能被一眼区分，只替换工牌首字与随身小道具，
 * 身体、脸、耳朵、五官间距、工牌位置一律不动 —— 保证「同一只羊的八种状态」。
 */
(function (w) {
  'use strict';
  const App = w.App, Views = w.Views;
  Views.actions = Views.actions || {};
  const arr = function (x) { return Array.isArray(x) ? x : []; };
  const esc = function (x) { return App.esc(x); };

  const C = {
    purple: '#8B6CFF', light: '#EDE7FF', ink: '#2F2F3A', wool: '#FFFFFF',
    face: '#EEEAF3', line: '#D8CFF0', red: '#E45C69'
  };

  /* ---------------- 固定部件 ---------------- */

  /* 地面椭圆投影（属于角色场景，可去掉） */
  function shadow(opt) {
    if (opt && opt.noShadow) return '';
    return '<ellipse cx="133" cy="223" rx="66" ry="6" fill="' + C.light + '"/>';
  }

  /* 八瓣云朵轮廓 + 白身体：所有状态共用，一点不改 */
  function body() {
    return '<g fill="' + C.wool + '" stroke="' + C.line + '" stroke-width="2">' +
      '<path d="M79 119C63 101 76 82 96 85C99 65 123 61 136 76C153 61 176 73 176 91C198 91 206 111 193 126C210 142 202 164 184 167C181 188 156 195 142 181C124 197 103 186 100 175C77 179 63 156 77 142C66 135 69 124 79 119Z"/>' +
      '</g>' +
      '<ellipse cx="136" cy="133" rx="53" ry="45" fill="' + C.wool + '"/>';
  }

  function ears() {
    return '<g transform="rotate(-25 91 105)">' +
      '<ellipse cx="91" cy="105" rx="18" ry="11" fill="' + C.face + '"/>' +
      '<ellipse cx="91" cy="105" rx="10" ry="5" fill="' + C.light + '"/></g>' +
      '<g transform="rotate(25 173 105)">' +
      '<ellipse cx="173" cy="105" rx="18" ry="11" fill="' + C.face + '"/>' +
      '<ellipse cx="173" cy="105" rx="10" ry="5" fill="' + C.light + '"/></g>';
  }

  /* 圆角脸 + 额头三撮毛 */
  function face() {
    return '<rect x="97" y="91" width="70" height="66" rx="27" fill="' + C.face + '"/>' +
      '<g fill="' + C.wool + '"><circle cx="119" cy="91" r="10"/><circle cx="132" cy="87" r="12"/><circle cx="145" cy="92" r="9"/></g>';
  }

  /* 紫色工牌：固定位置，牌面首字按 Agent 职责替换 */
  function badge(mark, col) {
    const bc = col || C.purple;      /* 每只羊用自己的身份色，一眼区分 */
    const inner = mark
      ? '<text x="132" y="181" text-anchor="middle" font-size="9" font-weight="700" fill="' + C.wool +
        '" font-family="system-ui,sans-serif">' + esc(mark) + '</text>'
      : '<path d="M129 175h6M129 179h4" fill="none" stroke="' + C.wool + '" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>';
    return '<path d="M123 160l9 10 9-10" fill="none" stroke="' + bc + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<rect x="125" y="169" width="14" height="16" rx="4" fill="' + bc + '"/>' + inner;
  }

  /* 装扮：每只羊身上一件可见的小配饰，颜色各不相同。
     羊是白毛，光改"主题色"看不出来，必须落在身上才有辨识度。 */
  function outfit(style, accent) {
    const a = accent || C.purple;
    if (style === 'cape') {           /* 披风：BOSS */
      return '<path d="M96 150 Q132 168 168 150 L176 196 Q132 206 88 196 Z" fill="' + a +
        '" opacity="0.9"/><path d="M96 150 Q132 162 168 150" fill="none" stroke="#fff" stroke-width="2" opacity="0.5"/>';
    }
    if (style === 'vest') {           /* 反光背心：巡检 */
      return '<path d="M104 148 L118 148 L118 214 L104 214 Z" fill="' + a + '" opacity="0.85"/>' +
        '<path d="M160 148 L146 148 L146 214 L160 214 Z" fill="' + a + '" opacity="0.85"/>' +
        '<path d="M106 176 h16M144 176 h16" stroke="#FFF6C8" stroke-width="3"/>';
    }
    if (style === 'scarf') {          /* 围巾：写作 */
      return '<path d="M100 142 Q132 158 164 142 Q166 152 132 160 Q98 152 100 142 Z" fill="' + a + '"/>' +
        '<path d="M154 154 L160 186 L150 188 L148 154 Z" fill="' + a + '" opacity="0.9"/>';
    }
    if (style === 'headset') {        /* 耳机：广告（贴着头部轮廓） */
      return '<path d="M100 122 Q100 92 136 92 Q172 92 172 122" fill="none" stroke="' + a + '" stroke-width="5" stroke-linecap="round"/>' +
        '<ellipse cx="99" cy="127" rx="7" ry="10" fill="' + a + '"/><ellipse cx="173" cy="127" rx="7" ry="10" fill="' + a + '"/>' +
        '<path d="M99 137 Q112 148 122 142" fill="none" stroke="' + a + '" stroke-width="3" stroke-linecap="round"/>';
    }
    if (style === 'cap') {            /* 鸭舌帽：竞品（扣在头顶） */
      return '<path d="M104 104 Q136 76 168 104 L168 110 L104 110 Z" fill="' + a + '"/>' +
        '<path d="M106 106 L84 114 L84 118 L106 114 Z" fill="' + a + '" opacity="0.92"/>';
    }
    if (style === 'badge') {          /* 工牌：关键词 */
      return '<rect x="150" y="150" width="18" height="24" rx="3" fill="' + a + '"/>' +
        '<rect x="153" y="155" width="12" height="7" rx="1.5" fill="#fff" opacity="0.85"/>' +
        '<path d="M150 150 L159 138 L168 150" fill="none" stroke="' + a + '" stroke-width="2"/>';
    }
    if (style === 'hardhat') {        /* 安全帽：供应链 */
      return '<path d="M106 106 Q106 78 136 78 Q166 78 166 106 Z" fill="' + a + '"/>' +
        '<rect x="99" y="104" width="74" height="8" rx="4" fill="' + a + '"/>' +
        '<path d="M136 80 v24" stroke="#fff" stroke-width="2.5" opacity="0.55"/>';
    }
    return '';
  }

  /* 短腿：站立 / 坐下 / 迈步 */
  function legs(mode) {
    if (mode === 'none') return '';
    const leg = function (x, rot) {
      return '<g transform="rotate(' + rot + ' ' + (x + 5.5) + ' 183)">' +
        '<rect x="' + x + '" y="179" width="11" height="29" rx="5" fill="' + C.face + '"/>' +
        '<rect x="' + x + '" y="199" width="11" height="9" rx="4" fill="' + C.purple + '"/></g>';
    };
    if (mode === 'walk') return leg(104, -14) + leg(157, 14);
    if (mode === 'sit') return leg(113, -6) + leg(140, 6);
    return leg(111, 0) + leg(149, 0);
  }

  function eyes(kind) {
    const dot = function (x) { return '<ellipse cx="' + x + '" cy="120" rx="3" ry="4" fill="' + C.ink + '"/>'; };
    if (kind === 'closed') {
      return '<path d="M112 120q5 6 10 0" fill="none" stroke="' + C.ink + '" stroke-width="2.2" stroke-linecap="round"/>' +
        '<path d="M142 120q5 6 10 0" fill="none" stroke="' + C.ink + '" stroke-width="2.2" stroke-linecap="round"/>';
    }
    if (kind === 'sleep') {
      return '<path d="M112 121q5 4 10 0" fill="none" stroke="' + C.ink + '" stroke-width="2" stroke-linecap="round"/>' +
        '<path d="M142 121q5 4 10 0" fill="none" stroke="' + C.ink + '" stroke-width="2" stroke-linecap="round"/>';
    }
    if (kind === 'smile') {
      return '<path d="M112 118q5 5 10 0" fill="none" stroke="' + C.ink + '" stroke-width="2.2" stroke-linecap="round"/>' +
        '<path d="M142 118q5 5 10 0" fill="none" stroke="' + C.ink + '" stroke-width="2.2" stroke-linecap="round"/>';
    }
    if (kind === 'side') {
      /* 眼珠往右侧瞟：一眼看出在摸鱼（注意力不在屏幕上） */
      return '<ellipse cx="117" cy="120" rx="4.2" ry="4.8" fill="#fff" stroke="' + C.ink + '" stroke-width="1.8"/>' +
        '<ellipse cx="147" cy="120" rx="4.2" ry="4.8" fill="#fff" stroke="' + C.ink + '" stroke-width="1.8"/>' +
        '<circle cx="119.2" cy="120" r="1.9" fill="' + C.ink + '"/>' +
        '<circle cx="149.2" cy="120" r="1.9" fill="' + C.ink + '"/>';
    }
    if (kind === 'alert') {
      return '<circle cx="117" cy="120" r="5" fill="' + C.wool + '" stroke="' + C.ink + '" stroke-width="2"/>' +
        '<circle cx="147" cy="120" r="5" fill="' + C.wool + '" stroke="' + C.ink + '" stroke-width="2"/>' +
        '<circle cx="117" cy="120" r="1.6" fill="' + C.ink + '"/><circle cx="147" cy="120" r="1.6" fill="' + C.ink + '"/>';
    }
    return dot(117) + dot(147);
  }

  function mouth(kind) {
    if (kind === 'open') return '<ellipse cx="132" cy="140" rx="5" ry="6" fill="' + C.ink + '"/>';
    if (kind === 'flat') return '<path d="M126 138h12" fill="none" stroke="' + C.ink + '" stroke-width="2" stroke-linecap="round"/>';
    if (kind === 'smile') return '<path d="M126 136q6 6 12 0" fill="none" stroke="' + C.ink + '" stroke-width="2" stroke-linecap="round"/>';
    return '<path d="M127 136q5 5 10 0" fill="none" stroke="' + C.ink + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
  }

  /* 短手：随办公动作调整姿态 */
  function arms(kind, col) {
    const c = col || C.face;
    if (kind === 'none') return '';
    if (kind === 'thinking') {
      return '<path d="M91 157q-3 15 8 17" fill="none" stroke="' + c + '" stroke-width="12" stroke-linecap="round"/>' +
        '<path d="M174 158q-9-6-13-22" fill="none" stroke="' + c + '" stroke-width="12" stroke-linecap="round"/>';
    }
    if (kind === 'typing') {
      return '<path d="M172 150q10 4 8 18" fill="none" stroke="' + c + '" stroke-width="11" stroke-linecap="round"/>' +
        '<path d="M92 150q-8 6-6 18" fill="none" stroke="' + c + '" stroke-width="11" stroke-linecap="round"/>';
    }
    if (kind === 'up') {
      return '<path d="M91 157q-8 12 2 18M174 158q8-10 2-20" fill="none" stroke="' + c + '" stroke-width="12" stroke-linecap="round"/>';
    }
    if (kind === 'phone') {
      /* 双手捧在胸前看手机 */
      return '<path d="M92 152q-4 12 12 14" fill="none" stroke="' + c + '" stroke-width="11" stroke-linecap="round"/>' +
        '<path d="M172 152q4 12-12 14" fill="none" stroke="' + c + '" stroke-width="11" stroke-linecap="round"/>' +
        '<rect x="118" y="158" width="14" height="20" rx="2.5" fill="#4A4470" stroke="' + c + '" stroke-width="2"/>' +
        '<rect x="120.5" y="161" width="9" height="13" rx="1.2" fill="#9BE8C8"/>';
    }
    if (kind === 'hold') {
      return '<path d="M91 157q-3 15 8 17" fill="none" stroke="' + c + '" stroke-width="12" stroke-linecap="round"/>' +
        '<path d="M174 158q9-6 12-18" fill="none" stroke="' + c + '" stroke-width="12" stroke-linecap="round"/>';
    }
    return '<path d="M91 157q-3 15 8 17M174 158q-5-3-15-16" fill="none" stroke="' + c + '" stroke-width="12" stroke-linecap="round"/>';
  }

  /* ---------------- 状态场景 ---------------- */

  /* 电脑显示器（只画屏幕 + 支架），桌面另用 CSS 画，形成前后层次 */
  function screenSvg(on) {
    const scr = on ? C.purple : '#C9C2DE';
    const o = on ? '.9' : '.4';
    return '<svg viewBox="0 0 100 62">' +
      '<rect x="6" y="2" width="88" height="46" rx="6" fill="' + scr + '" stroke="#B9A8E8" stroke-width="2"/>' +
      '<rect x="14" y="10" width="58" height="4" rx="2" fill="' + C.wool + '" opacity="' + o + '"/>' +
      '<rect x="14" y="19" width="40" height="4" rx="2" fill="' + C.wool + '" opacity="' + o + '"/>' +
      '<rect x="14" y="28" width="50" height="4" rx="2" fill="' + C.wool + '" opacity="' + o + '"/>' +
      '<path d="M42 48h16l3 8H39z" fill="#C8B8A4"/>' +
      '<rect x="30" y="55" width="40" height="4" rx="2" fill="#E4CFA8"/></svg>';
  }

  /* 办公桌 + 电脑显示器：每个工位一张。on=true 屏幕亮（在岗），false 熄屏（离岗）。
     viewBox 与羊一致 256×256，只画桌面与屏幕，不画支架（支架属于工位底座）。 */
  function deskSvg(on) {
    const scr = on === false ? '#C9C2DE' : C.purple;
    const o1 = on === false ? '.35' : '.9';
    return '<rect x="70" y="150" width="116" height="12" rx="4" fill="#FFF6E6" stroke="#E4CFA8" stroke-width="2.5"/>' +
      '<rect x="84" y="120" width="88" height="32" rx="6" fill="' + scr + '"/>' +
      '<rect x="92" y="127" width="60" height="4" rx="2" fill="' + C.wool + '" opacity="' + o1 + '"/>' +
      '<rect x="92" y="135" width="42" height="4" rx="2" fill="' + C.wool + '" opacity="' + o1 + '"/>' +
      '<rect x="92" y="143" width="50" height="4" rx="2" fill="' + C.wool + '" opacity="' + o1 + '"/>' +
      '<rect x="112" y="152" width="32" height="5" rx="2" fill="#C8B8A4"/>';
  }

  function bulb() {
    return '<path d="M125 34v-7M101 44l-6-5M149 44l6-5" fill="none" stroke="' + C.purple + '" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M114 61a17 17 0 1 1 25 0l-5 7h-15z" fill="' + C.light + '" stroke="' + C.purple + '" stroke-width="2.5"/>' +
      '<path d="M121 73h12M123 78h8" fill="none" stroke="' + C.purple + '" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>';
  }

  /* 异常：红三角感叹号（符号 + 文字双通道，不只靠颜色） */
  function alertSign() {
    return '<g transform="translate(200,56)">' +
      '<path d="M0 -24 L24 18 H-24 Z" fill="' + C.wool + '" stroke="' + C.red + '" stroke-width="4" stroke-linejoin="round"/>' +
      '<path d="M0 -11v14" stroke="' + C.red + '" stroke-width="4.5" stroke-linecap="round"/>' +
      '<circle cx="0" cy="10" r="2.6" fill="' + C.red + '"/></g>';
  }

  function doc() {
    return '<g transform="rotate(8 196 148)">' +
      '<rect x="176" y="126" width="42" height="52" rx="6" fill="' + C.wool + '" stroke="' + C.purple + '" stroke-width="2.5"/>' +
      '<path d="M184 140h26M184 150h26M184 160h16" stroke="' + C.purple + '" stroke-width="2.5" stroke-linecap="round"/></g>';
  }

  function sofa() {
    return '<rect x="78" y="166" width="112" height="34" rx="12" fill="' + C.light + '" stroke="' + C.line + '" stroke-width="2"/>' +
      '<rect x="70" y="152" width="18" height="44" rx="8" fill="' + C.line + '"/>' +
      '<rect x="180" y="152" width="18" height="44" rx="8" fill="' + C.line + '"/>';
  }
  function coffee() {
    return '<g transform="translate(186,148)">' +
      '<rect x="0" y="0" width="16" height="18" rx="3" fill="' + C.wool + '" stroke="' + C.purple + '" stroke-width="2"/>' +
      '<path d="M16 5h4a4 4 0 0 1 0 8h-4" fill="none" stroke="' + C.purple + '" stroke-width="2"/>' +
      '<path d="M4 -5q3 -4 0 -7M10 -5q3 -4 0 -7" fill="none" stroke="' + C.line + '" stroke-width="2" stroke-linecap="round"/></g>';
  }

  function zzz() {
    return '<g fill="' + C.purple + '" font-family="system-ui,sans-serif" font-weight="700">' +
      '<text x="186" y="86" font-size="16">z</text>' +
      '<text x="198" y="70" font-size="20">Z</text>' +
      '<text x="214" y="50" font-size="25">Z</text></g>';
  }

  function speedLines() {
    return '<g stroke="' + C.line + '" stroke-width="3" stroke-linecap="round">' +
      '<path d="M52 168h16M44 178h12M54 188h14"/></g>';
  }

  /* ---------------- 主绘制函数 ----------------
     state 只接受白名单里的八个值；opt.mark 替换工牌首字，opt.prop 加职责小道具。 */
  const STATES = {
    idle:      { legs: 'stand', eyes: 'open',   mouth: 'smile', arms: 'rest' },
    working:   { legs: 'sit',   eyes: 'open',   mouth: 'smile', arms: 'typing' },
    thinking:  { legs: 'stand', eyes: 'open',   mouth: 'smile', arms: 'thinking', bulb: true },
    reporting: { legs: 'stand', eyes: 'open',   mouth: 'smile', arms: 'hold', doc: true },
    alert:     { legs: 'stand', eyes: 'alert',  mouth: 'open',  arms: 'up', sign: true },
    resting:   { legs: 'sit',   eyes: 'closed', mouth: 'smile', arms: 'rest', sofa: true, coffee: true },
    sleeping:  { legs: 'none',  eyes: 'sleep',  mouth: 'flat',  arms: 'none', zzz: true },
    walking:   { legs: 'walk',  eyes: 'open',   mouth: 'smile', arms: 'rest', speed: true },
    /* 摸鱼：坐在工位上但没在干活 —— 屏幕是暗的，手里拿手机，眼睛瞟着旁边。
       和 working 的区别就在 arms 和 eyes，一眼能看出"在岗但没干活"。 */
    slacking:  { legs: 'sit',   eyes: 'side',   mouth: 'smile', arms: 'phone' }
  };

  function sheep(opt) {
    const o = opt || {};
    const state = STATES[String(o.state || 'idle')] ? String(o.state || 'idle') : 'idle';
    const S = STATES[state];

    /* 分层绘制：场景（桌子/沙发）在最后面，身体居中，道具在最前 */
    const back = [];
    if (S.sofa) back.push(sofa());
    if (S.desk) back.push(deskSvg());

    const top = [];
    if (S.speed) top.push(speedLines());
    if (S.zzz) top.push(zzz());
    if (S.bulb) top.push(bulb());
    if (S.sign) top.push(alertSign());

    const front = [];
    if (S.doc) front.push(doc());
    if (S.coffee) front.push(coffee());
    if (o.prop) front.push(propSvg(o.prop, o.color));

    /* 不写 width/height 属性：属性优先级高于 CSS，会让容器里的尺寸约束失效、把羊拉变形。
       viewBox + preserveAspectRatio(默认 meet) 已足够自适应。 */
    /* 装扮画在身体之上、手臂之下，看起来像穿在身上 */
    const dress = o.style ? outfit(o.style, o.accent) : '';

    return '<svg class="ow-sheep' + (o.cls ? ' ' + o.cls : '') + '" viewBox="0 0 256 256" ' +
      'preserveAspectRatio="xMidYMid meet" ' +
      'role="img" aria-label="绵羊：' + esc(stateLabel(state)) + '">' +
      shadow(o) + back.join('') + top.join('') +
      legs(S.legs) + body() + dress + ears() + face() + arms(S.arms) + eyes(S.eyes) + mouth(S.mouth) +
      badge(o.mark, o.color) + front.join('') +
      '</svg>';
  }

  function stateLabel(k) {
    return ({ idle: '空闲待机', working: '工位工作', thinking: '思考中', reporting: '汇报中',
      alert: '异常报警', resting: '休息中', sleeping: '睡眠待机', walking: '行走中' })[k] || k;
  }

  /* 职责小道具：极小尺寸，放在右手边，不抢主体 */
  function propSvg(kind, color) {
    const c = color || C.purple;
    if (kind === 'crown') {
      return '<g transform="translate(132,58)">' +
        '<path d="M-17 6 L-17 -7 L-8 0 L0 -12 L8 0 L17 -7 L17 6 Z" fill="#F5C542" stroke="#DCA82A" stroke-width="2" stroke-linejoin="round"/>' +
        '<circle cx="0" cy="-13" r="3" fill="#FFF3C4"/></g>';
    }
    if (kind === 'magnifier') {
      return '<g transform="translate(202,188)"><circle cx="0" cy="0" r="9" fill="none" stroke="' + c + '" stroke-width="3.5"/>' +
        '<path d="M7 7l8 8" stroke="' + c + '" stroke-width="4" stroke-linecap="round"/></g>';
    }
    if (kind === 'glasses') {
      return '<g><circle cx="117" cy="120" r="8" fill="none" stroke="' + c + '" stroke-width="2.2"/>' +
        '<circle cx="147" cy="120" r="8" fill="none" stroke="' + c + '" stroke-width="2.2"/>' +
        '<path d="M125 120h14" stroke="' + c + '" stroke-width="2"/></g>';
    }
    if (kind === 'chart') {
      return '<g transform="translate(190,180)"><rect x="0" y="0" width="26" height="18" rx="3" fill="' + C.wool + '" stroke="' + c + '" stroke-width="2"/>' +
        '<rect x="4" y="9" width="4" height="6" fill="' + c + '"/><rect x="11" y="5" width="4" height="10" fill="' + c + '"/>' +
        '<rect x="18" y="7" width="4" height="8" fill="' + c + '"/></g>';
    }
    if (kind === 'binocular') {
      return '<g transform="translate(198,184)"><circle cx="-6" cy="0" r="7" fill="' + C.wool + '" stroke="' + c + '" stroke-width="2.5"/>' +
        '<circle cx="6" cy="0" r="7" fill="' + C.wool + '" stroke="' + c + '" stroke-width="2.5"/>' +
        '<path d="M-1 0h2" stroke="' + c + '" stroke-width="3"/></g>';
    }
    if (kind === 'helmet') {
      return '<g><path d="M108 92q24 -22 48 0 z" fill="#F5B841" stroke="#E09A22" stroke-width="2"/>' +
        '<rect x="105" y="90" width="54" height="5" rx="2.5" fill="#E09A22"/></g>';
    }
    if (kind === 'tag') {
      return '<g transform="translate(194,182)"><path d="M0 0h14l8 8-8 8H0z" fill="' + C.wool + '" stroke="' + c + '" stroke-width="2.5"/>' +
        '<circle cx="5" cy="8" r="2" fill="' + c + '"/></g>';
    }
    return '';
  }

  /* ================= 办公室场景 ================= */
  /* 员工工位固定座次（不含总司令）。位置写死，状态变化只切「在岗/离岗」。 */
  /* 办公区是 4 列 × 2 行 = 8 个工位，正好放下全部 8 个 Agent。
     以前只排了 6 个（漏了选品助手和整体 8 座布局对不上），
     导致最后一行右侧留空、羊的位置和桌面错位。
     SEAT_COLS 必须与 CSS 的 grid-template-columns 列数一致。 */
  const SEAT_ORDER = ['monitor', 'competitor-monitor', 'listing', 'keyword-monitor',
    'analytics', 'inventory', 'selection'];
  const SEAT_COLS = 4;
  function seatOf(key) {
    const i = SEAT_ORDER.indexOf(key);
    if (i < 0) return null;
    return { col: i % SEAT_COLS, row: Math.floor(i / SEAT_COLS) };
  }

  /* Agent 状态 → 八种形象状态（状态只来自真实任务） */
  function lookState(a) {
    if (a.zone === 'error' || a.zone === 'wait') return 'alert';
    if (a.zone === 'desk') return a.state === 'thinking' ? 'thinking' : 'working';
    if (a.zone === 'chief') return 'reporting';
    if (a.zone === 'walk') return 'walking';
    if (a.isChief) return (a.stats && a.stats.done > 0) ? 'reporting' : 'resting';
    return (a.stats && a.stats.done > 0) ? 'resting' : 'idle';
  }

  function matchFilter(a, filter, search) {
    if (search) {
      const q = String(search).toLowerCase();
      const hit = (a.name || '').toLowerCase().indexOf(q) >= 0 || (a.look.title || '').toLowerCase().indexOf(q) >= 0 ||
        (a.task || '').toLowerCase().indexOf(q) >= 0 || (a.role || '').toLowerCase().indexOf(q) >= 0;
      if (!hit) return false;
    }
    if (!filter) return true;
    if (filter === 'total') return true;
    if (filter === 'working') return a.zone === 'desk' || a.zone === 'chief';
    if (filter === 'idle') return a.zone === 'lounge';
    if (filter === 'error') return a.zone === 'error' || a.zone === 'wait';
    if (filter === 'done') return (a.stats || {}).done > 0;
    if (filter === 'saved') return (a.stats || {}).savedMs > 0;
    return true;
  }

  /* 工位：**不画外框**。羊直接站在办公区地面上，
     桌子/亮屏由 working 状态的 SVG 自带；名牌是唯一「附着物」，做成小立牌贴地放。
     位置由 SEAT_POS 给出百分比坐标（羊自己会在原地小幅走动）。 */
  /* 7 个工位（8 个 Agent 里 chief 在 Boss 单间，不占工位）：
     上排 3 个 + 下排 4 个，对齐 4 列网格。 */
  const SEAT_POS = {
    monitor:             { x: 16, y: 25 },
    'competitor-monitor':{ x: 50, y: 22 },
    listing:             { x: 83, y: 26 },
    'keyword-monitor':   { x: 17, y: 74 },
    analytics:           { x: 50, y: 71 },
    inventory:           { x: 84, y: 75 },
    selection:           { x: 33, y: 48 }
  };

  function station(a, i) {
    const busy = a.zone === 'desk';
    const bad = a.zone === 'error' || a.zone === 'wait';
    /* 摸鱼：空闲但留在工位。人在岗、屏幕是暗的、手里刷手机。
       和"离岗"不同 —— 离岗只留空椅子；摸鱼是真的坐着。 */
    const slacking = !!a._slacking && !busy && !bad;
    const st = bad ? 'alert'
      : (busy ? (a.state === 'thinking' ? 'thinking' : 'working')
        : (slacking ? 'slacking' : 'idle'));
    const p = SEAT_POS[a.key] || { x: 20 + (i % 3) * 30, y: 25 + Math.floor(i / 3) * 45 };
    /* 羊不在工位时（去休息/异常处理），整张工位只留名牌，不画空显示器。
       以前离岗也画一块灰色空屏，看起来就像页面上的"空白紫块占位"，纯属视觉噪音。 */
    const atDesk = busy || bad || slacking;
    return '<div class="ow-seat' + (busy ? ' busy' : '') + (bad ? ' bad' : '') +
      (slacking ? ' slack' : '') + (a.dim ? ' dim' : '') + (!atDesk ? ' away' : '') + '"' +
      ' style="left:' + p.x + '%;top:' + p.y + '%"' +
      ' data-act="ow.open" data-k="' + esc(a.key) + '"' +
      ' title="' + esc(a.name + ' · ' + a.stateLabel + (a.task ? ' · ' + a.task : '')) + '">' +
      (atDesk
        ? '<div class="ow-monitor2' + (busy ? ' on' : (slacking ? ' slack' : '')) + '">' + screenSvg(busy) + '</div>' +
          '<div class="ow-seat-sheep">' +
          sheep({ state: st, mark: a.look.mark, prop: a.look.prop, cls: 'sm', color: a.look.color, noShadow: true }) + '</div>' +
          /* 桌面（羊身前，遮住下半身，形成「坐在桌前」的层次） */
          '<div class="ow-desktop"></div>'
        : /* 离岗：只留一个空椅子 + 名牌，表示"人不在，工位还在" */
          '<div class="ow-empty-chair"></div>') +
      '<div class="ow-name' + (bad ? ' bad' : (busy ? ' on' : '')) + '">' +
      '<b>' + esc(a.look.title) + '</b>' +
      '<span>' + (busy ? '执行中' + (a.progress === null ? '' : ' ' + a.progress + '%')
        : (bad ? '异常' : (slacking ? '在岗摸鱼' : (atDesk ? a.stateLabel : '离开工位')))) + '</span>' +
      (busy && a.progress !== null ? '<div class="ow-prog"><i style="width:' + a.progress + '%"></i></div>' : '') +
      '</div></div>';
  }

  /* ---------------- 空闲羊的自由漫步 ----------------
   * 空闲的羊在办公室里到处走，有活干就回工位。
   * 位置由 WALK 状态机推进，CSS transition 负责平滑，朝向靠 scaleX 翻转。
   * 为什么不用 CSS keyframes：每只羊的路线要能被打断（来活了立刻回工位），
   * keyframes 做不到中途接管。
   */
  const WALK = { pos: {}, timer: null };

  /* 稳定的字符串哈希：同一只羊始终得到同一档位，不会每次渲染变来变去 */
  function hashStr(str) {
    let h = 0;
    for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 997;
    return h;
  }

  function walkArea() {
    /* 漫步区域：限定在「走道 + 工位之间的空地」，避开左右两侧卡片
       （左边是 BOSS 办公室和活力角，右边是茶水间和洗手间）。
       中列大约占场景的 16%~86%，上下留出标题和走道的边距。 */
    return { x0: 20, x1: 80, y0: 34, y1: 84 };
  }

  /* 找一个不与别的羊重叠的位置。
     羊身 66px、场景宽约 900px → 水平 8% 内就算撞上；垂直 9% 同理。
     连续试 12 次还找不到就接受当前值（宁可有轻微重叠，也不要死循环）。 */
  function randPos(prev) {
    const A = walkArea();
    let x = 0, y = 0;
    for (let tries = 0; tries < 12; tries++) {
      x = A.x0 + Math.random() * (A.x1 - A.x0);
      y = A.y0 + Math.random() * (A.y1 - A.y0);
      let clash = false;
      if (prev && Math.abs(x - prev.x) < 16 && Math.abs(y - prev.y) < 9) clash = true;
      if (!clash) {
        Object.keys(WALK.pos).forEach(function (k) {
          const o = WALK.pos[k];
          if (k === (prev && prev.key) || !o) return;
          if (Math.abs(x - o.x) < 16 && Math.abs(y - o.y) < 9) clash = true;
        });
      }
      if (!clash) break;
    }
    const out = { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
    if (prev) out.key = prev.key;
    return out;
  }

  function ensureWalk(key) {
    if (!WALK.pos[key]) {
      const p = randPos({ key: key });
      p.key = key;
      WALK.pos[key] = p;
    }
    return WALK.pos[key];
  }

  /* 每 2.6~4.5 秒给每只空闲羊换一个目标点，看起来像在"闲逛"而不是整齐划一 */
  function startWalk(keys) {
    stopWalk();
    if (!keys.length) return;
    WALK.timer = setInterval(function () {
      let moved = false;
      keys.forEach(function (k) {
        if (Math.random() < 0.55) {          /* 不是每只每次都动，避免同步感 */
          const cur = WALK.pos[k] || { key: k };
          const np = randPos(cur);
          np.key = k;
          WALK.pos[k] = np;
          moved = true;
        }
      });
      if (moved && w.OfficeWalk && w.OfficeWalk.apply) w.OfficeWalk.apply();
    }, 2600 + Math.random() * 1200);
  }
  function stopWalk() {
    if (WALK.timer) { clearInterval(WALK.timer); WALK.timer = null; }
  }

  function wanderer(a) {
    const st = a.zone === 'walk' ? 'walking' : ((a.stats && a.stats.done > 0) ? 'resting' : 'idle');
    const p = ensureWalk(a.key);
    /* 朝向：向右走就朝右，向左走就翻过来 —— 让"漫步"看起来有方向感 */
    const prev = WALK.lastDir && WALK.lastDir[a.key];
    const dir = prev === undefined ? 1 : prev;
    return '<div class="ow-wander' + (a.dim ? ' dim' : '') + (a.zone === 'walk' ? ' moving' : '') + '"' +
      ' style="left:' + p.x + '%;top:' + p.y + '%"' +
      ' data-act="ow.wander" data-k="' + esc(a.key) + '"' +
      ' data-dir="' + dir + '"' +
      ' title="' + esc(a.look.title + ' · ' + a.stateLabel + '，点击可以聊两句') + '">' +
      '<div class="ow-wander-sheep">' +
      sheep({ state: st, mark: a.look.mark, prop: a.look.prop, cls: 'sm', color: a.look.color, noShadow: true }) + '</div>' +
      '<span>' + esc(a.look.title) + '</span>' +
      '<i class="ow-wander-tip">空闲中 · 点我</i>' +
      '<div class="ow-wander-say" data-say="' + esc(a.key) + '"></div></div>';
  }

  /* ---------------- 场景装饰（按设计图） ---------------- */

  /* 书架：BOSS 单间背景 */
  function bookshelf() {
    const row = function (y, n) {
      let out = '';
      for (let i = 0; i < n; i++) {
        const x = 14 + i * 11;
        const h = [14, 18, 12, 16, 11][i % 5];
        out += '<rect x="' + x + '" y="' + (y + (18 - h)) + '" width="8" height="' + h + '" rx="1.5" fill="' +
          ['#C9BEF0', '#B9A8E8', '#D8CFF0', '#A695DC'][i % 4] + '"/>';
      }
      return out;
    };
    return '<svg class="ow-deco-bookshelf" viewBox="0 0 74 72" width="100%" height="100%">' +
      '<rect x="8" y="6" width="58" height="60" rx="4" fill="#FFFDF8" stroke="#B9A8E8" stroke-width="1.6"/>' +
      row(10, 5) + row(30, 5) +
      '<path d="M8 29h58M8 50h58" stroke="#B9A8E8" stroke-width="1.4"/></svg>';
  }

  /* 盆栽 */
  function plant(x, y, sc) {
    const s2 = sc || 1;
    return '<svg class="ow-deco-plant" viewBox="-12 -2 26 32" width="' + Math.round(26 * s2) + '" height="' + Math.round(32 * s2) + '">' +
      '<path d="M0 14c-6-2-9-8-7-13 5 0 9 4 9 9z" fill="#A9CFA0"/>' +
      '<path d="M2 14c6-2 9-8 7-13-5 0-9 4-9 9z" fill="#BFDDB7"/>' +
      '<ellipse cx="1" cy="4" rx="2" ry="5" fill="#93C088"/>' +
      '<path d="M-7 14h16l-2.5 11h-11z" fill="#E0D4C4" stroke="#C8B8A4" stroke-width="1.2"/></svg>';
  }

  /* 茶水间：吊柜 + 冰箱 + 水槽 + 饮水机 + 圆桌 */
  function pantry() {
    return '<div class="ow-deco pantry">' +
      '<div class="pn-wall">' +
      '<div class="pn-window"></div><div class="pn-window"></div><div class="pn-window"></div>' +
      '</div>' +
      '<div class="pn-counter">' +
      '<span class="pn-sink"></span><span class="pn-cup"></span><span class="pn-tap"></span>' +
      '<span class="pn-fridge">❄</span>' +
      '</div>' +
      '<div class="pn-cabinets"><i></i><i></i><i></i><i></i></div>' +
      '<div class="pn-table"><b>茶水间</b><em></em><em></em></div>' +
      '</div>';
  }

  /* 洗手间 */
  function wc() {
    return '<div class="ow-deco wc">' +
      '<div class="wc-tile"></div>' +
      '<div class="wc-mirror"></div>' +
      '<div class="wc-sink"></div>' +
      '<span class="wc-bowl">◯</span>' +
      '<div class="wc-door">WC</div>' +
      '</div>';
  }

  /* 跑步机 */
  function treadmill() {
    return '<div class="ow-deco tread"' +
      ' title="跑步机">' +
      '<div class="td-belt"></div>' +
      '<div class="td-panel"></div>' +
      '<span class="td-label">跑步机</span>' +
      '</div>';
  }

  /* 休息区：沙发 + 茶几 + 咖啡 */
  function loungeSofa() {
    return '<div class="ow-deco sofa-set">' +
      '<div class="sf-body"><i class="sf-arm l"></i><i class="sf-arm r"></i><i class="sf-seat"></i></div>' +
      '<div class="sf-table"><em></em></div>' +
      '<span class="sf-cup">☕</span>' +
      '</div>';
  }

  /* 门口地垫 */
  function welcome() {
    return '<div class="ow-deco welcome"><span>WELCOME</span></div>';
  }

  /* ---------------- 场景主体：左功能区 + 右工位区 ---------------- */
  /* 场景：三列布局（左功能区 / 中协作区 / 右茶水间+洗手间），底部走道
     参考设计图：左窄、中宽（8 工位 2 行）、右窄。 */
  function scene(d) {
    const agents = arr(d.agents);
    const q = d.query || {};
    const shown = agents.map(function (a) {
      return Object.assign({}, a, { dim: !matchFilter(a, q.filter, q.search) });
    });
    const chief = shown.find(function (a) { return a.isChief; });
    const staff = shown.filter(function (a) { return !a.isChief; });
    const away = staff.filter(function (a) { return a.zone === 'lounge' || a.zone === 'walk'; });
    const atDesk = staff.filter(function (a) { return a.zone === 'desk'; }).length;
    /* 空闲的羊分两拨：
       - 一拨留在工位"摸鱼"（坐在位上、屏幕暗、手里刷手机）
       - 一拨到处走
       分配按 key 哈希固定，不用随机 —— 否则每次 re-render 羊会在
       "坐着"和"走着"之间乱跳。
       Boss 永远留在自己的办公室，不参与漫游。 */
    const freeStaff = away.filter(function (a) { return !a.dim; });
    const targetWalkers = Math.max(1, Math.ceil(freeStaff.length * 0.5));
    const sorted = freeStaff.slice().sort(function (a, b) {
      return hashStr(a.key) - hashStr(b.key);
    });
    const walkerKeys = sorted.slice(0, targetWalkers).map(function (a) { return a.key; });
    const walkers = sorted.slice(0, targetWalkers);
    const slackers = sorted.slice(targetWalkers);
    /* 打上标记，让 station() 知道这只羊是"在岗摸鱼"而不是"离岗" */
    const slackKeys = {};
    slackers.forEach(function (a) { slackKeys[a.key] = true; });
    shown.forEach(function (a) { a._slacking = !!slackKeys[a.key]; });

    return '<div class="ow-scene">' +

      /* ===== 左列：Boss 办公室 + 活力角 ===== */
      '<div class="ow-col ow-col-l">' +
      '<div class="ow-card boss' + (chief && chief.dim ? ' dim' : '') + '" data-act="ow.open" data-k="chief">' +
      '<div class="ow-card-h"><b>Boss 羊办公室</b><span>BOSS ROOM</span></div>' +
      '<div class="ow-card-b">' +
      '<div class="boss-shelf"></div>' +
      '<div class="boss-sheep">' + (chief ? sheep({
        state: lookState(chief), mark: 'B', prop: 'crown', color: '#8B6CFF', noShadow: true }) : '') + '</div>' +
      '<div class="boss-desk"><i class="bd-mon"></i><i class="bd-mon2"></i><span class="bd-tag">BOSS</span></div>' +
      /* 把纯装饰的"独立单间"标签换成真实状态：它在忙什么/最近做了什么 */
      '<div class="boss-live">' + (chief
        ? '<b>' + esc(chief.stateLabel || '空闲待命') + '</b>' +
          '<span>' + esc(chief.task || (chief.stats && chief.stats.done ? ('今日已完成 ' + chief.stats.done + ' 项') : '暂无待办，等待派活')) + '</span>'
        : '<b>未连接</b><span>总司令未就绪</span>') + '</div>' +
      '</div>' +
      '<div class="ow-card-st">' + esc((chief && chief.stateLabel) || '空闲待命') + '</div>' +
      '</div>' +

      /* 活力角：显示真实在休息的羊；没有羊在休息就如实说明，不摆空沙发 */
      '<div class="ow-card move">' +
      '<div class="ow-card-h"><b>活力角</b><span>MOVE &amp; RECHARGE · ' + away.length + ' 只在休息</span></div>' +
      '<div class="ow-card-b move-b">' +
      (away.length
        ? '<div class="ow-lounge-row">' + away.slice(0, 4).map(function (a) {
            return '<div class="ow-lounger" data-act="ow.open" data-k="' + esc(a.key) + '" title="' +
              esc(a.name + ' · ' + a.stateLabel) + '">' +
              '<div class="ow-lounger-sheep">' + sheep({ state: 'resting', mark: a.look.mark,
                prop: a.look.prop, cls: 'sm', color: a.look.color, noShadow: true }) + '</div>' +
              '<span>' + esc(a.look.title) + '</span></div>';
          }).join('') +
          (away.length > 4 ? '<div class="ow-lounge-more">+' + (away.length - 4) + '</div>' : '') + '</div>'
        : '<div class="ow-lounge-empty">所有羊都在工位上，无人休息</div>') +
      '<div class="ow-move-props"><span>' + treadmillSvg() + '<i>跑步机</i></span>' +
      '<span>' + couchSvg() + '<i>沙发</i></span></div>' +
      '</div></div>' +
      '</div>' +

      /* ===== 中列：Agent 协作区（8 工位 2 行） ===== */
      '<div class="ow-col ow-col-c">' +
      '<div class="ow-card collab">' +
      '<div class="ow-card-h"><b>Agent 协作区</b><span>OPEN WORKSPACE / ' + staff.length + ' SEATS · ' + atDesk + ' 在岗</span></div>' +
      '<div class="ow-collab-body">' +
      /* 一整片办公区地面：羊按真实坐标站在上面，没有格子框 */
      '<div class="ow-floor2">' +
      '<div class="ow-floor-grid"></div>' +
      staff.map(station).join('') +
      /* 中间「去汇报」虚线走道（装饰，不占位） */
      '<div class="ow-aisle"><span>去汇报</span><i>→</i></div>' +
      '</div></div></div>' +

      /* 底部走道 */
      '<div class="ow-card entry">' +
      '<div class="entry-l"><span>入口 / 接待走道</span><i>⟶</i></div>' +
      '<div class="entry-sheep">' + (away.length ? sheep({
        state: away[0].zone === 'walk' ? 'walking' : 'idle', mark: away[0].look.mark, cls: 'sm', noShadow: true }) : '') + '</div>' +
      '</div></div>' +

      /* ===== 右列：茶水间 + 洗手间 ===== */
      '<div class="ow-col ow-col-r">' +
      '<div class="ow-card pantry">' +
      '<div class="ow-card-h"><b>茶水间</b><span>PANTRY</span></div>' +
      '<div class="ow-card-b">' + pantrySvg() + '</div>' +
      '<div class="ow-card-f">咖啡 / 补水 / 短暂交流</div>' +
      '</div>' +

      '<div class="ow-card restroom">' +
      '<div class="ow-card-h"><b>洗手间</b><span>RESTROOM</span></div>' +
      '<div class="ow-card-b">' + restroomSvg() + '</div>' +
      '<div class="ow-card-f">洗手台</div>' +
      '</div>' +
      '</div>' +

      /* 漫步层：只在空闲/走动时出现，绝对定位于场景之上，不影响工位布局 */
      (walkers.length ? '<div class="ow-walk-layer">' + walkers.map(wanderer).join('') + '</div>' : '') +

      '</div>';
  }

  /* ---- 右/左列的纯 SVG 装饰 ---- */
  function treadmillSvg() {
    return '<svg viewBox="0 0 44 60" width="100%" height="100%">' +
      '<rect x="8" y="14" width="26" height="40" rx="5" fill="#5E4F8E" stroke="#B9A8E8" stroke-width="2"/>' +
      '<rect x="11" y="18" width="20" height="32" rx="3" fill="#4A3D74"/>' +
      '<path d="M11 24h20M11 30h20M11 36h20M11 42h20" stroke="#6B5C9E" stroke-width="1.6"/>' +
      '<path d="M10 14V6h22" fill="none" stroke="#8B6CFF" stroke-width="3" stroke-linecap="round"/>' +
      '<rect x="28" y="2" width="12" height="7" rx="2" fill="#EDE7FF" stroke="#8B6CFF" stroke-width="1.6"/>' +
      '<circle cx="34" cy="5.5" r="1.4" fill="#8B6CFF"/></svg>';
  }
  function couchSvg() {
    return '<svg viewBox="0 0 50 44" width="100%" height="100%">' +
      '<rect x="4" y="8" width="42" height="26" rx="7" fill="#E4DBFF" stroke="#C9BEF0" stroke-width="2"/>' +
      '<rect x="4" y="18" width="42" height="16" rx="5" fill="#F0EAFF" stroke="#C9BEF0" stroke-width="2"/>' +
      '<rect x="0" y="12" width="8" height="22" rx="4" fill="#DCD2F8" stroke="#C9BEF0" stroke-width="2"/>' +
      '<rect x="42" y="12" width="8" height="22" rx="4" fill="#DCD2F8" stroke="#C9BEF0" stroke-width="2"/>' +
      '<text x="25" y="30" text-anchor="middle" font-size="9" fill="#8B6CFF" font-weight="700">z</text></svg>';
  }
  function pantrySvg() {
    return '<svg viewBox="0 0 120 86" width="100%" height="100%">' +
      /* 台面上方：微波炉 + 水槽 + 便签板 */
      '<rect x="4" y="6" width="30" height="20" rx="3" fill="#5E4F8E"/>' +
      '<rect x="7" y="9" width="16" height="14" rx="2" fill="#3A3556"/>' +
      '<rect x="26" y="12" width="5" height="3" rx="1" fill="#B9A8E8"/>' +
      '<rect x="40" y="8" width="26" height="16" rx="3" fill="#EDE7FF" stroke="#C9BEF0" stroke-width="1.6"/>' +
      '<path d="M44 14h18M44 18h12" stroke="#B9A8E8" stroke-width="1.6" stroke-linecap="round"/>' +
      '<rect x="72" y="8" width="44" height="16" rx="3" fill="#EDE7FF" stroke="#C9BEF0" stroke-width="1.6"/>' +
      '<path d="M76 14h20M76 18h14" stroke="#B9A8E8" stroke-width="1.6" stroke-linecap="round"/>' +
      /* 台面 */
      '<rect x="2" y="30" width="116" height="6" rx="2" fill="#FFF6E6" stroke="#E4CFA8" stroke-width="1.4"/>' +
      /* 圆桌 + 两把椅子 */
      '<ellipse cx="60" cy="52" rx="26" ry="10" fill="#FFF6E6" stroke="#E4CFA8" stroke-width="1.6"/>' +
      '<ellipse cx="38" cy="60" rx="7" ry="4" fill="#C9BEF0"/>' +
      '<ellipse cx="82" cy="60" rx="7" ry="4" fill="#C9BEF0"/>' +
      '<circle cx="60" cy="50" r="3" fill="#EDE7FF" stroke="#C9BEF0" stroke-width="1.2"/>' +
      /* 柜体 */
      '<rect x="6" y="68" width="34" height="14" rx="2" fill="#F7F1FF" stroke="#E2D9F7" stroke-width="1.4"/>' +
      '<rect x="44" y="68" width="34" height="14" rx="2" fill="#F7F1FF" stroke="#E2D9F7" stroke-width="1.4"/>' +
      '<rect x="82" y="68" width="34" height="14" rx="2" fill="#F7F1FF" stroke="#E2D9F7" stroke-width="1.4"/></svg>';
  }
  function restroomSvg() {
    return '<svg viewBox="0 0 120 78" width="100%" height="100%">' +
      /* 两个隔间 */
      '<rect x="6" y="4" width="50" height="34" rx="4" fill="#FBF9FF" stroke="#E2D9F7" stroke-width="1.6"/>' +
      '<ellipse cx="31" cy="22" rx="9" ry="11" fill="#EDE7FF" stroke="#C9BEF0" stroke-width="1.8"/>' +
      '<rect x="64" y="4" width="50" height="34" rx="4" fill="#FBF9FF" stroke="#E2D9F7" stroke-width="1.6"/>' +
      '<ellipse cx="89" cy="22" rx="9" ry="11" fill="#EDE7FF" stroke="#C9BEF0" stroke-width="1.8"/>' +
      /* 洗手台 */
      '<rect x="6" y="50" width="50" height="16" rx="3" fill="#EDE7FF" stroke="#C9BEF0" stroke-width="1.6"/>' +
      '<rect x="64" y="50" width="50" height="16" rx="3" fill="#EDE7FF" stroke="#C9BEF0" stroke-width="1.6"/>' +
      '<path d="M20 50v-5M40 50v-5M78 50v-5M98 50v-5" stroke="#8B6CFF" stroke-width="1.8" stroke-linecap="round"/>' +
      '<circle cx="20" cy="44" r="2" fill="#8B6CFF"/><circle cx="98" cy="44" r="2" fill="#8B6CFF"/></svg>';
  }

  /* 漫步控制：页面渲染后调 syncWalk 托管（页面切走时 stopWalk 释放定时器） */
  function syncWalk(keys) {
    if (!keys || !keys.length) { stopWalk(); return; }
    startWalk(keys);
  }
  /* 每次位置更新后，按新坐标排序（靠下的盖住靠上的）+ 设置朝向 */
  function applyWalkDom() {
    const layer = document.querySelector('.ow-walk-layer');
    if (!layer) return;
    const nodes = Array.prototype.slice.call(layer.querySelectorAll('.ow-wander'));
    nodes.forEach(function (el) {
      const k = el.getAttribute('data-k');
      const p = WALK.pos[k];
      if (!p) return;
      const prevX = parseFloat(el.getAttribute('data-x') || '0');
      const dir = p.x >= prevX ? 1 : -1;
      if (Math.abs(p.x - prevX) > 0.4) el.setAttribute('data-dir', dir);
      el.setAttribute('data-x', p.x);
      el.style.left = p.x + '%';
      el.style.top = p.y + '%';
      /* 伪 3D 层级：y 越大越靠前 */
      el.style.zIndex = String(Math.round(p.y * 10));
    });
  }
  w.OfficeWalk = { apply: applyWalkDom };

  w.OfficeScene = { sheep: sheep, scene: scene, station: station, wanderer: wanderer,
    syncWalk: syncWalk, stopWalk: stopWalk, states: Object.keys(STATES) };
  /* 给新的连续场景渲染复用同一只羊（避免两套造型） */
  w.AgentOffice = w.AgentOffice || {};
  w.AgentOffice.sheepMarkup = function (o) { return sheep(o); };
})(window);
