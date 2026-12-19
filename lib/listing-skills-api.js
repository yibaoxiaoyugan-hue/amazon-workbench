/* Listing 与视觉 9 Skill 的后端接口层
 *
 * 前端在 Listing 生成页的 STEP 03（文案）/ STEP 04-05（图片）/ STEP 06（A+）/ STEP 09（完稿）
 * 各有一个「Skill 规范」面板，读的就是这里。
 *
 * 对外只暴露 3 个动作：
 *   lg.skills.list   —— 9 个 Skill 的清单（名称/能力/作用/输入输出/阶段归属）
 *   lg.skills.get    —— 某个 Skill 的详细定义 + 用当前项目数据填好的提示词
 *   lg.skills.check  —— 对当前项目已产出的内容做确定性校验（标题/五点/ST/埋词地图/主图核验）
 */
'use strict';
const store = require('./store');
const U = require('./util');
const S = require('./listing-skills');
const gen = require('./listing-gen');

function arr(x) { return Array.isArray(x) ? x : []; }
function s(x) { return x === null || x === undefined ? '' : String(x); }

function projectCtx(projectId, siteCode) {
  const st = store.load();
  const proj = arr(st.listingGenProjects).find(function (x) { return x.id === projectId; });
  if (!proj) return { ok: false, error: '项目不存在' };
  const factRow = arr(st.listingGenFacts).find(function (x) { return x.projectId === projectId; });
  const pointsRow = arr(st.listingGenSellingPoints).find(function (x) { return x.projectId === projectId; });
  const fact = (factRow && factRow.data) || {};
  const points = arr(pointsRow && pointsRow.data && pointsRow.data.items)
    .filter(function (x) { return x.enabled !== false; })
    .map(function (x) { return s(x.text); }).filter(Boolean);

  /* 站点：传了就用传的，没传取项目第一个站点 */
  const siteCodeUse = String(siteCode || (arr(proj.sites)[0]) || 'US').toUpperCase();
  const site = arr(gen.SITES).find(function (x) { return x.code === siteCodeUse; }) || null;
  const copy = arr(st.listingGenCopies).find(function (c) { return c.projectId === projectId && c.site === siteCodeUse; });
  const contents = (copy && copy.contents) || {};
  const bullets = arr(contents.bullets).map(s);
  const factText = function (keys) { return S.factValue(fact, keys); };

  /* 关键词：优先用事实表里的 keyword 字段（数组），没有再看副本的 searchTerms。
     ST 里常见逗号分隔，要同时按逗号与空白切，再去重（重复词本身是问题，但词表要干净）。
     注意含空格的多词短语（"usb mic"、"gaming mic"）是完整关键词，不能按空白拆散；
     只有当整串里根本没有逗号/顿号时，才按空白拆（那才是「词1 词2 词3」的写法）。 */
  let keywords = [];
  const kwRaw = fact.keywords || fact.keyword || fact['关键词'] || fact['核心词'];
  const splitKw = function (v) {
    const str = String(v || '').trim();
    if (!str) return [];
    if (/[,，、;；\n]/.test(str)) return str.split(/[,，、;；\n]+/).map(function (x) { return x.trim(); }).filter(Boolean);
    return str.split(/\s+/).map(function (x) { return x.trim(); }).filter(Boolean);
  };
  if (Array.isArray(kwRaw)) keywords = kwRaw.map(s).filter(Boolean);
  else if (typeof kwRaw === 'string') keywords = splitKw(kwRaw);
  if (!keywords.length && contents.searchTerms) keywords = splitKw(contents.searchTerms);
  /* 去重但不丢原写法（大小写不同视为同一个词） */
  const seenKw = {};
  keywords = keywords.filter(function (k) {
    const key = k.toLowerCase();
    if (seenKw[key]) return false; seenKw[key] = true; return true;
  });

  return {
    ok: true, proj: proj, fact: fact, factRow: factRow, pointsRow: pointsRow,
    points: points, site: site, siteCode: siteCodeUse, copy: copy, contents: contents,
    keywords: keywords,
    ctx: {
      site: site, fact: fact, points: points, keywords: keywords,
      title: s(contents.title), bullets: bullets, bulletsText: bullets.join('\n'),
      description: s(contents.description), searchTerms: s(contents.searchTerms),
      aplusCopy: (contents.aplusCopy && (contents.aplusCopy.text || contents.aplusCopy.body)) || '',
      alt: s(contents.imageCopy && contents.imageCopy.alt) || '',
      params: factText(['specs', 'spec', '规格', 'parameters']),
      dims: factText(['dimensions', 'size', '尺寸']),
      value: { targetSites: arr(proj.sites) }
    }
  };
}

/* 9 个 Skill 清单：带「这个项目里有没有产出」的实时状态 */
function list(p) {
  const c = projectCtx(p.projectId, p.site);
  const st = store.load();
  const proj = c.ok ? c.proj : null;
  const skills = S.SKILLS.map(function (k) {
    const stage = k.stage;
    let status = 'todo';
    if (proj) {
      if (k.key === 'title-forge') status = c.ctx.title ? 'done' : 'todo';
      else if (k.key === 'bullet-writer') status = c.ctx.bullets.some(Boolean) ? 'done' : 'todo';
      else if (k.key === 'keyword-layout') status = c.ctx.searchTerms ? 'done' : 'todo';
      else if (k.key === 'aplus-designer' || k.key === 'brand-story') {
        const ap = arr(st.listingGenImagesAplus).find(function (x) { return x.projectId === p.projectId; });
        status = ap && arr(ap.modules).length ? 'done' : 'todo';
      } else if (k.key === 'main-image' || k.key === 'sub-image' || k.key === 'video-script') {
        const im = arr(st.listingGenImages).find(function (x) { return x.projectId === p.projectId; });
        status = im && arr(im.items).length ? 'done' : 'todo';
      } else if (k.key === 'multi-locale') {
        const copies = arr(st.listingGenCopies).filter(function (x) { return x.projectId === p.projectId; });
        status = copies.length > 1 ? 'done' : (copies.length === 1 ? 'partial' : 'todo');
      }
    }
    return {
      no: k.no, key: k.key, name: k.name, stage: stage, ability: k.ability,
      role: k.role, input: k.input, output: k.output, status: status
    };
  });
  return {
    ok: true,
    skills: skills,
    gate: { name: '决策闸门③', rule: '埋词覆盖率 ≥ 90% 且主图通过合规核验 → 上架' },
    note: '这 9 个 Skill 分别是规范；提示词模板在页面里可展开，填上项目事实与卖点后可直接复制给模型。'
  };
}

function get(p) {
  const c = projectCtx(p.projectId, p.site);
  const skill = S.SKILL_BY_KEY[p.skillKey];
  if (!skill) return { ok: false, error: '未知 Skill：' + (p.skillKey || '') };
  const prompt = c.ok ? S.renderPrompt(p.skillKey, c.ctx) : { ok: false, text: skill.prompt, missing: [] };
  return {
    ok: true, skill: skill,
    prompt: prompt.ok ? prompt.text : skill.prompt,
    promptFilled: prompt.filled || [], promptMissing: prompt.missing || [],
    hasProject: c.ok
  };
}

/* 对当前项目已产出内容做确定性校验（不调用模型） */
function check(p) {
  const c = projectCtx(p.projectId, p.site);
  if (!c.ok) return c;
  const site = c.siteCode;
  const brand = S.factValue(c.fact, ['brand', '品牌', '品牌名']);
  const title = S.checkTitle(c.ctx.title, {
    site: site, keywords: c.keywords, brand: brand,
    limit: site === 'JP' ? 50 : 200
  });
  const bullets = S.checkBullets(c.ctx.bullets, c.keywords);
  const st = S.checkSearchTerms(c.ctx.searchTerms, { title: c.ctx.title, bulletsText: c.ctx.bulletsText });
  const layout = S.keywordLayout({
    keywords: c.keywords, title: c.ctx.title, bullets: c.ctx.bullets,
    description: c.ctx.description, searchTerms: c.ctx.searchTerms,
    aplusCopy: c.ctx.aplusCopy, alt: c.ctx.alt
  });

  /* 主图合规核验：读项目主图那一行的 compliance 字段（策划/生成时写入） */
  const im = arr(store.load().listingGenImages).find(function (x) { return x.projectId === p.projectId; });
  const mainItem = im && arr(im.items).find(function (x) { return x.key === 'main'; });
  const main = S.checkMainImage(mainItem || {});

  /* 决策闸门③：埋词覆盖率 ≥ 90% 且主图通过 → 才能上架 */
  const gatePass = layout.gatePass && main.pass;
  return {
    ok: true, site: site, projectId: p.projectId,
    titleCheck: title, bulletsCheck: bullets, searchTermsCheck: st,
    keywordLayout: layout, mainImageCheck: main,
    gate: {
      name: '决策闸门③',
      rule: '埋词覆盖率 ≥ 90% 且主图通过合规核验 → 上架',
      coverage: layout.coverageRate,
      coveragePass: layout.gatePass,
      mainImagePass: main.pass,
      pass: gatePass,
      reasons: [
        layout.gatePass ? '' : layout.gateText,
        main.pass ? '' : main.gateText
      ].filter(Boolean)
    },
    note: '以上均为确定性检查（字符数/字节数/埋词/堆砌/合规项），不调用模型、不编造结论；未填的字段会如实标为待补。'
  };
}

module.exports = { list, get, check, projectCtx };
