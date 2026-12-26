#!/usr/bin/env node
/**
 * 诊断回路：底栏「切换页面闪一下 / 文字直接出来没有动画」
 * ------------------------------------------------------------
 * 背景：微信小程序自定义 tabBar 是**每个 Tab 页各一个实例**。
 *   旧预览用「同一个 DOM 里切 class」建模 —— 这是错的。真机 switchTab 是换一个
 *   全新实例，新实例首帧 wxml 渲染时 `active === index` 已成立，`.tab-text.on`
 *   一出生就挂着。CSS `transition` 需要「状态跃迁」才播；元素创建即终态 → 无跃迁
 *   → 不播。真机靠 `syncActive` 消费跨页交接时置的 `popIndex`（→ `.poping`）来起播，
 *   所以入场动画必须挂在 `.poping` 驱动的 `@keyframes` 上（创建/挂 class 即播）。
 *
 * 本回路测五件事（确定性、秒级、无需真机）：
 *   S1 同实例切 class（旧预览模型）：目标项文字 opacity 中间帧数 + 图标 x 漂移
 *   S2 跨页换实例（真机模型，带 .poping）：同上
 *   H2 落地实例首帧 active / indLeft 是否错位（JS 层，沙箱跑真实 index.js）
 *   H3 页面级入场动画是否会在回访重播（静态层）
 *   H5 弹线落点跨页换实例中间帧（v1.0.9.82，起点格 → stretch 拉长 → settle 收拢，JS 层真跑）
 *
 * 判据（绿 = 症状全部消除）：
 *   S2 中间帧 > 0    → 跨页换实例也能播出入场动画（否则「文字直接出来」）
 *   图标 x 漂移 < 2px → 未选中项图标不随文字显隐左右重排（否则「闪一下」）
 *   H3 lite 无 opacity → 回访不再整页重新淡入（⑧ v1.0.8.37 修复）
 *   H5 三拍齐全且 stretch width > 常态 → 弹线跨页拉伸回弹全程可见（否则「瞬移」）
 *
 * H2 只报告、不参与退出码：它是弹线跨页交接的既有设计（必须从起点格弹过来），
 * 已用「图标 off→on 交叉淡入」缓解首帧错位，但 active/indLeft 不同格本身是弹线的必要条件。
 *
 * 用法：node scripts/diag-tabbar-motion.cjs
 * 退出码：0 = 底栏侧无症状（绿）；1 = 复现用户症状（红）；2 = 回路自身异常
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const MINI = path.join(ROOT, 'miniprogram');
const read = (p) => fs.readFileSync(p, 'utf8');
const rpx2px = (css) => css.replace(/(-?\d+(?:\.\d+)?)rpx/g, (m, n) => (Number(n) / 2) + 'px');

/* ---------- ① 静态层：页面级入场动画是否会在回访重播 ---------- */
const pageAnim = read(path.join(MINI, 'utils/page-anim.js'));
const appWxssSrc = read(path.join(MINI, 'app.wxss'));
const tabPages = ['home', 'timetable', 'classinfo', 'duty', 'mine'];
const replayPages = [];
for (const p of tabPages) {
  const f = path.join(MINI, 'pages', p, 'index.wxml');
  const j = path.join(MINI, 'pages', p, 'index.js');
  if (!fs.existsSync(f) || !fs.existsSync(j)) continue;
  const wxml = read(f), js = read(j);
  if (/pa-lite-a/.test(wxml) && /playReady\s*\(/.test(js) && /\bst-item\b/.test(wxml)) replayPages.push(p);
}
/* H3 的判据是「回访是否会**重新淡入**」，不是「回访是否重播动画」：
   ⑧ 之后 lite 仍在轮换重播（保留 5px 上浮），但 keyframes 已不含 opacity，
   所以继续用「有没有 animation: paInLiteA」判断会假红。 */
const liteKf = (appWxssSrc.match(/@keyframes\s+paInLite[AB]\s*\{[\s\S]*?\n\}/g) || []).join('\n');
const liteHasOpacity = /\bopacity\s*:/.test(liteKf);
const pageFlash = replayPages.length > 0 &&
  /animSeq:\s*seq/.test(pageAnim) && liteHasOpacity;

/* H3b：浏览器逐帧对照 —— 拿 HEAD（改前）与工作区（改后）的 app.wxss 各渲染一个
   .st-item，挂上 pa-lite-a 触发「回访重播」，采样 opacity。改前应有 0→1 中间帧
   （整页重新淡入 = 白一下），改后应恒为 1。静态断言之外再给一条可跑的红/绿证据。 */
const { execFileSync } = require('child_process');
const APP_HEAD = execFileSync('git', ['show', 'HEAD:miniprogram/app.wxss'],
  { cwd: ROOT, encoding: 'utf8' });
function paCss(src) {
  const kf = (src.match(/@keyframes\s+paInLiteA\s*\{[\s\S]*?\n\}/) || [])[0] || '';
  const base = (src.match(/\.pa-lite-a\s+\.st-item\s*\{[^}]*animation:[^}]*\}/) || [])[0] || '';
  return kf + '\n' + base;
}
function paHtml(css) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
${css}
body { margin: 0; background: #eef3fb; }
.st-item { width: 200px; height: 64px; margin: 24px; border-radius: 14px; background: #3370ff;
  color: #fff; font: 14px sans-serif; display: flex; align-items: center; justify-content: center; }
</style></head><body><div class="st-item st-1">内容卡片</div>
<script>
window.__sample = (ms) => new Promise((resolve) => {
  const el = document.querySelector('.st-item');
  document.body.classList.add('pa-lite-a');   // 此刻才挂 class，animation 从 0 起播
  const out = []; const t0 = performance.now();
  function tick() {
    out.push({ t: Math.round(performance.now() - t0), o: Number(getComputedStyle(el).opacity) });
    if (performance.now() - t0 < ms) requestAnimationFrame(tick); else resolve(out);
  }
  requestAnimationFrame(tick);
});
<\/script></body></html>`;
}

/* ---------- ② 行为层：落地实例首帧 active / indLeft 是否错位 ---------- */
const js = read(path.join(MINI, 'custom-tab-bar/index.js'));
let firstFrameMismatch = false;
let firstFrameDetail = '';
try {
  const timers = [];
  const sandbox = {
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {},
    wx: { switchTab: () => {} }
  };
  const themeStub = { themeClass: () => 't-light', rootClass: () => 't-light', mount: () => {}, unmount: () => {} };
  const src = js
    .replace(/^\s*(?:const|let|var)\s+[^\n]*?=\s*require\([^\n]*\)\s*;?\s*$/gm, '')
    .replace(/\bsetTimeout\b/g, 'sandbox.setTimeout')
    .replace(/\bclearTimeout\b/g, 'sandbox.clearTimeout')
    .replace(/\bwx\./g, 'sandbox.wx.')
    + '\nsandbox.INSTANCES = INSTANCES;'
    + '\nsandbox.setHandoff = (h) => { HANDOFF = h; };';
  let def = null;
  const Component = (d) => { def = d; };
  new Function('sandbox', 'get', 'getApp', 'Component', 'theme',
    '"use strict";' + src)(sandbox, () => ({ data: '' }), () => null, Component, themeStub);

  const sideV = Number((/SIDE_RPX\s*=\s*(\d+)/.exec(js) || [])[1]);
  const cell = (750 - sideV * 2) / 5;
  const lw = Number((/LINE_W_RPX\s*=\s*(\d+)/.exec(js) || [])[1]);
  // v1.0.9.82 弹线落点：第 0 格不是 cell 左沿 0，而是格内居中的 lineLeft(0)=36rpx（与 index.js 同源）
  const lineLeft = (i) => Math.round(i * cell + (cell - lw) / 2);
  const mk = (route) => {
    const inst = { data: JSON.parse(JSON.stringify(def.data)), sets: [], cbs: [], _route: route };
    inst.setData = (o, cb) => {
      Object.assign(inst.data, o);
      inst.sets.push(o);
      if (typeof cb === 'function') inst.cbs.push(cb);
    };
    ['_indMove', '_preplace', 'onChange', '_takeHandoff', '_syncActiveFromRoute', 'syncActive']
      .forEach(k => { inst[k] = def.methods[k]; });
    inst._currentRoute = () => route;
    return inst;
  };
  sandbox.setHandoff({ to: 4, from: 0, at: Date.now() });
  const landing = mk('/pages/mine/index');
  def.lifetimes.attached.call(landing);
  const a = landing.data.active, l = landing.data.indLeft;
  firstFrameMismatch = (a === 4 && l === lineLeft(0));
  firstFrameDetail = '首帧 active=' + a + '（文字/图标已在第 ' + a + ' 格就位）'
    + '，indLeft=' + l + 'rpx（指示器停在第 0 格 lineLeft(0)=' + lineLeft(0) + 'rpx，待三拍弹过去）';
} catch (e) {
  firstFrameDetail = '沙箱异常：' + e.message;
}

/* ---------- ②b H5：弹线落点「跨页换实例」中间帧（v1.0.9.82，离线真跑） ----------
 * 弹线落点改版后，指示器不是匀速平移，而是「起点格 → stretch 拉长覆盖 from→to → settle
 * 收拢回落点格并挂 .settle 播圆点弹跳」三拍。真机切换 = 换实例，本回路用真实 index.js
 * 回放「首页(0) → 我的(4)」的跨页交接，确认中间帧（stretch 拍 width > 常态）真实存在，
 * 而不是首帧直接画在终点（瞬移）。 */
const elastic = { green: false, detail: '' };
try {
  const timers = [];
  const sandbox = {
    setTimeout: (fn, ms) => { timers.push({ fn, ms, cleared: false }); return timers.length; },
    clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].cleared = true; },
    wx: { switchTab: () => {} }
  };
  const themeStub5 = { themeClass: () => 't-light', rootClass: () => 't-light', mount: () => {}, unmount: () => {} };
  const appStub = { globalData: {} };
  const src = js
    .replace(/^\s*(?:const|let|var)\s+[^\n]*?=\s*require\([^\n]*\)\s*;?\s*$/gm, '')
    .replace(/\bsetTimeout\b/g, 'sandbox.setTimeout')
    .replace(/\bclearTimeout\b/g, 'sandbox.clearTimeout')
    .replace(/\bwx\./g, 'sandbox.wx.')
    + '\nsandbox.INSTANCES = INSTANCES;'
    + '\nsandbox.setHandoff = (h) => { HANDOFF = h; };'
    + '\nsandbox.getHandoff = () => HANDOFF;';
  let def = null;
  const Component = (d) => { def = d; };
  new Function('sandbox', 'get', 'getApp', 'Component', 'theme', '"use strict";' + src)(
    sandbox, () => ({ data: '' }), () => appStub, Component, themeStub5);
  const sideV = Number((/SIDE_RPX\s*=\s*(\d+)/.exec(js) || [])[1]);
  const cell = (750 - sideV * 2) / 5;
  const lw = Number((/LINE_W_RPX\s*=\s*(\d+)/.exec(js) || [])[1]);
  const ov = Number((/OVER_RPX\s*=\s*(\d+)/.exec(js) || [])[1]);
  const lL = i => Math.round(i * cell + (cell - lw) / 2);
  // 双向镜像对称：拉伸宽度恒 = 全跨距 + OVER_RPX（与方向无关），左缘向左切时预冲至 lineLeft(i)-ov
  const sL = (i, f) => (i < f ? lL(i) - ov : lL(f));
  const sW = (i, f) => Math.abs(lL(i) - lL(f)) + lw + ov;
  const mk = (route, active) => {
    const inst = { data: JSON.parse(JSON.stringify(def.data)), sets: [], cbs: [], _route: route };
    inst.data.active = active;
    inst.data.indLeft = lL(active);
    inst.setData = (o, cb) => { Object.assign(inst.data, o); inst.sets.push(o); if (typeof cb === 'function') inst.cbs.push(cb); };
    ['_indMove', '_preplace', 'onChange', '_takeHandoff', '_syncActiveFromRoute', 'syncActive']
      .forEach(k => { inst[k] = def.methods[k]; });
    inst._currentRoute = () => route;
    return inst;
  };
  const home = mk('/pages/home/index', 0), mine = mk('/pages/mine/index', 4);
  sandbox.INSTANCES.add(home); sandbox.INSTANCES.add(mine);
  /* —— 向右跨页 0->4（首页点我的）—— */
  home.onChange({ currentTarget: { dataset: { index: 4 } } });
  const hRight = sandbox.getHandoff();
  mine.sets.length = 0;
  mine.syncActive(4);
  const beat1 = mine.sets[0] || {};
  mine.cbs.splice(0).forEach(f => f());
  const beat2 = mine.sets[1] || {};
  const t1 = timers[timers.length - 1];
  if (t1 && t1.ms === 140) t1.fn();
  const beat3 = mine.sets[2] || {};
  const rightOk = beat1.indCls === '' && beat1.indLeft === lL(0)
    && beat2.indCls === 'stretch' && beat2.indLeft === sL(4, 0) && beat2.indWidth === sW(4, 0) && beat2.indWidth > lw
    && beat3.indCls === 'settle' && beat3.indLeft === lL(4) && beat3.indWidth === lw
    && hRight && hRight.dir === 'l' && appStub.globalData.tabEnterDir === 'l';
  /* —— 向左跨页 4->0（我的点首页）—— */
  sandbox.setHandoff(null);
  mine.data.active = 4; mine.data.indLeft = lL(4);
  home.data.active = 0; home.data.indLeft = lL(0);
  home.sets.length = 0; home.cbs.length = 0;
  mine.onChange({ currentTarget: { dataset: { index: 0 } } });
  home.sets.length = 0;
  home.syncActive(0);
  home.cbs.splice(0).forEach(f => f());
  const lBeat2 = home.sets[1] || {};
  const t2 = timers[timers.length - 1];
  if (t2 && t2.ms === 140) t2.fn();
  const lBeat3 = home.sets[2] || {};
  const leftOk = lBeat2.indCls === 'stretch' && lBeat2.indLeft === sL(0, 4) && lBeat2.indWidth === sW(0, 4)
    && lBeat2.indWidth === sW(4, 0) && lBeat3.indCls === 'settle' && lBeat3.indLeft === lL(0) && lBeat3.indWidth === lw
    && appStub.globalData.tabEnterDir === 'r';
  elastic.green = rightOk && leftOk;
  elastic.detail = '向右 0->4：起点 left=' + beat1.indLeft + ' → stretch left=' + beat2.indLeft + '/width=' + beat2.indWidth
    + 'rpx → settle left=' + beat3.indLeft + '；向左 4->0：stretch left=' + lBeat2.indLeft + '/width=' + lBeat2.indWidth
    + 'rpx（左缘预冲 ' + ov + 'rpx、与向右等宽）→ settle left=' + lBeat3.indLeft + 'rpx（挂 .settle 播圆点弹跳）'
    + '；转场方向 0->4=左进场(l) / 4->0=右进场(r) 已随交接传递';
} catch (e) {
  elastic.detail = '沙箱异常：' + e.message;
}

/* ---------- ③ 视觉层：浏览器采样文字 opacity + 图标 x 坐标 ---------- */
const wxss = rpx2px(read(path.join(MINI, 'custom-tab-bar/index.wxss')));
function takeRule(sel) {
  const i = appWxssSrc.indexOf('\n' + sel + ' {');
  if (i < 0) return '';
  const j = appWxssSrc.indexOf('\n}', i);
  return appWxssSrc.slice(i + 1, j + 2);
}
const THEME = rpx2px([
  takeRule('page').replace(/^page\s*\{/m, 'body {'),
  takeRule('.t-light'), takeRule('.t-dark')
].join('\n'));
const GLUE = `
html,body { margin:0; height:100%; overflow:hidden; }
.tabbar-wrap { padding-bottom: 32px !important; }
.tab-icon { -webkit-user-drag: none; }
`;
const TEXTS = ['首页', '课程表', '信息', '值日', '我的'];

const PAGE_JS = `
const TEXTS = ${JSON.stringify(TEXTS)};
/** active=选中格；pop=是否给选中项挂 .poping（真机 syncActive 交接会置 popIndex） */
function barHtml(active, pop) {
  const items = TEXTS.map((t,i) => {
    const cls = 'tab-item' + (i===active?' on':'') + (pop && i===active?' poping':'');
    return '<div class="' + cls + '" data-i="' + i + '">' +
      '<div class="tab-icon-box"><span style="display:block;width:19px;height:19px;border-radius:5px;background:#9db4d8"></span></div>' +
      '<span class="tab-text' + (i===active?' on':'') + '">' + t + '</span></div>';
  }).join('');
  return '<div class="tabbar-wrap t-light"><div class="tabbar">' +
    '<div class="tab-ind" style="left:' + (active*58+18) + 'px;width:22px">' +
    '<div class="tab-elastic-line"></div><div class="tab-landing-dot"></div></div>' + items + '</div></div>';
}
function paint(active) {
  document.querySelectorAll('.tab-item').forEach((el,k) => {
    const on = k === active;
    el.classList.toggle('on', on);
    el.classList.toggle('poping', on);       // popIndex 从旧格移到新格
    el.querySelector('.tab-text').classList.toggle('on', on);
  });
}
/** 各图标中心 x（用于抓「整排图标左右重排」＝闪一下） */
function iconXs() {
  return Array.from(document.querySelectorAll('.tab-icon-box')).map(el => {
    const r = el.getBoundingClientRect();
    return r.left + r.width / 2;
  });
}
function drift(before, after) {
  let mx = 0;
  for (let i = 0; i < Math.min(before.length, after.length); i++) {
    mx = Math.max(mx, Math.abs(before[i] - after[i]));
  }
  return mx;
}
function sample(index, ms) {
  return new Promise((resolve) => {
    const el = document.querySelectorAll('.tab-text')[index];
    if (!el) { resolve([]); return; }
    const out = []; const t0 = performance.now();
    function tick() {
      const cs = getComputedStyle(el);
      out.push({ t: Math.round(performance.now() - t0), o: Number(cs.opacity) });
      if (performance.now() - t0 < ms) requestAnimationFrame(tick);
      else resolve(out);
    }
    requestAnimationFrame(tick);
  });
}
const midFrames = (s) => s.filter(x => x.o > 0.05 && x.o < 0.95).length;
window.__test = {
  async sameInstance(target) {
    const before = iconXs();
    paint(target);
    const after = iconXs();
    const s = await sample(target, 340);
    return { mid: midFrames(s), drift: drift(before, after), series: s };
  },
  async newInstance(target) {
    const before = iconXs();
    // 真机：目标页实例是**全新**的，首帧 wxml 渲染时 .on/.poping 已经挂着
    document.getElementById('host').innerHTML = barHtml(target, true);
    const after = iconXs();
    const s = await sample(target, 340);
    return { mid: midFrames(s), drift: drift(before, after), series: s };
  },
  reset() { document.getElementById('host').innerHTML = barHtml(0, false); }
};
`;
const initBar = `<div class="tabbar-wrap t-light"><div class="tabbar">
    <div class="tab-ind" style="left:18px;width:22px">
      <div class="tab-elastic-line"></div><div class="tab-landing-dot"></div></div>
    ${TEXTS.map((t, i) => `<div class="tab-item${i === 0 ? ' on' : ''}" data-i="${i}">
      <div class="tab-icon-box"><span style="display:block;width:19px;height:19px;border-radius:5px;background:#9db4d8"></span></div>
      <span class="tab-text${i === 0 ? ' on' : ''}">${t}</span></div>`).join('')}
  </div></div>`;
const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
${THEME}
${wxss}
${GLUE}
</style></head><body class="t-light">
<div id="host">${initBar}</div>
<script>${PAGE_JS}<\/script>
</body></html>`;

const PW = 'C:/Users/PC/.dsh/skills/dashi-ppt/project/node_modules/playwright-core';
const MP = 'C:/Users/PC/AppData/Local/ms-playwright';
function findChrome() {
  if (!fs.existsSync(MP)) return null;
  const dirs = fs.readdirSync(MP)
    .filter(n => /^chromium_headless_shell-\d+/.test(n) || /^chromium-\d+/.test(n))
    .sort().reverse();
  for (const d of dirs) {
    for (const c of [
      path.join(MP, d, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
      path.join(MP, d, 'chrome-win', 'chrome.exe')
    ]) if (fs.existsSync(c)) return c;
  }
  return null;
}

(async () => {
  console.log('══════ 底栏切换动效 · 诊断回路 ══════\n');
  console.log('【H3 页面级回访淡入】（⑧ 本轮已修）');
  console.log('  onShow 会轮换 lite 类名重播的 Tab 页：' + (replayPages.join('、') || '无'));
  console.log('  两套 lite keyframes 含 opacity：' + (liteHasOpacity ? '是' : '否')
    + '（v1.0.9.85 顺方向明显横滑 ±40px/.22s、无错峰无淡入）');
  console.log('  判定：' + (pageFlash
    ? '🔴 红 → 每切一次 Tab 整页内容重新淡入（"闪一下"）'
    : '🟢 绿 → 回访内容始终可见，只有顺方向横滑'));

  console.log('\n【H2 落地实例首帧错位】（只报告，属弹线跨页交接既有设计）');
  console.log('  ' + firstFrameDetail);
  console.log('  判定：' + (firstFrameMismatch
    ? '存在 → 文字已在新格、弹线还在起点格（随后三拍拉伸回弹过去）' : '未发现'));

  console.log('\n【H5 弹线落点跨页换实例中间帧】（v1.0.9.82，首页 → 我的）');
  console.log('  ' + elastic.detail);
  console.log('  判定：' + (elastic.green
    ? '🟢 绿 → 起点格 → stretch 拉长 → settle 收拢并播圆点弹跳，跨页全程可见'
    : '🔴 红 → 跨页换实例丢失弹线拉伸中间帧（退化成瞬移）'));

  // v1.0.9.85 H6：通长底线必须是醒目红色系深浅双真源（用户明确「下方的线是红线」）
  const lt = ((/\.t-light\s*\{[\s\S]*?--tab-track:\s*rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(appWxssSrc) || []).slice(1).map(Number));
  const dt = ((/\.t-dark\s*\{[\s\S]*?--tab-track:\s*rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(appWxssSrc) || []).slice(1).map(Number));
  const isRed = (c) => c.length === 3 && c[0] >= 200 && c[0] > c[1] + 100 && c[0] > c[2] + 100;
  const h6Green = isRed(lt) && isRed(dt);
  console.log('\n【H6 通长红线（v1.0.9.85）】');
  console.log('  浅色 --tab-track ' + JSON.stringify(lt) + ' / 深色 ' + JSON.stringify(dt)
    + '；判定：' + (h6Green ? '🟢 绿 → 醒目红线贯穿 5 Tab' : '🔴 红 → 底线非红色系'));

  const chrome = findChrome();
  if (!chrome || !fs.existsSync(PW)) {
    console.log('\n[SKIP] 无头浏览器不可用，H1/H4 未测');
    console.log('  H5 判定：' + (elastic.green
      ? '🟢 绿（离线弹线中间帧回放通过）' : '🔴 红（跨页弹线中间帧丢失）'));
    process.exit(elastic.green && h6Green ? 0 : 1);
  }
  const { chromium } = require(PW);
  const browser = await chromium.launch({ executablePath: chrome, headless: true });
  const page = await browser.newPage({ viewport: { width: 400, height: 240 } });
  await page.setContent(html, { waitUntil: 'load' });
  await page.waitForTimeout(450);

  const s1 = await page.evaluate(() => window.__test.sameInstance(1));
  await page.waitForTimeout(450);
  await page.evaluate(() => window.__test.reset());
  await page.waitForTimeout(450);
  const s2 = await page.evaluate(() => window.__test.newInstance(1));

  // H3b：改前(HEAD) / 改后(工作区) 的回访 opacity 逐帧对照
  const samplePa = async (src) => {
    const p = await browser.newPage({ viewport: { width: 300, height: 140 } });
    await p.setContent(paHtml(paCss(src)), { waitUntil: 'load' });
    await p.waitForTimeout(120);
    const s = await p.evaluate(() => window.__sample(300));
    await p.close();
    return s;
  };
  const headPa = await samplePa(APP_HEAD);
  const workPa = await samplePa(appWxssSrc);
  await browser.close();

  const midOf = (s) => s.filter(x => x.o > 0.05 && x.o < 0.95).length;
  const headMid = midOf(headPa), workMid = midOf(workPa);
  const paExtractOk = /@keyframes/.test(paCss(APP_HEAD)) && /@keyframes/.test(paCss(appWxssSrc));

  const brief = (s) => s.series.filter((_, i) => i % 4 === 0)
    .map(x => x.t + 'ms:' + x.o.toFixed(2)).join('  ');
  console.log('\n【H1 文字入场动画 · 目标「课程表」】');
  console.log('  S1 同实例切 class（旧预览模型）：中间帧 ' + s1.mid + ' 帧');
  console.log('     ' + brief(s1));
  console.log('  S2 跨页换实例（真机模型）    ：中间帧 ' + s2.mid + ' 帧');
  console.log('     ' + brief(s2));
  console.log('\n【H4 图标横向重排（"闪一下"）】');
  console.log('  S1 最大 x 漂移 ' + s1.drift.toFixed(2) + 'px ／ S2 最大 x 漂移 ' + s2.drift.toFixed(2) + 'px');
  console.log('\n【H3b 页面级回访淡入 · 浏览器逐帧对照】');
  console.log('  改前 HEAD   .st-item opacity 中间帧 ' + headMid + ' 帧');
  console.log('  工作区      .st-item opacity 中间帧 ' + workMid + ' 帧（恒为 1 = 回访不淡入；水平顺方向明显滑入 ±40px）');
  console.log('  CSS 片段提取：' + (paExtractOk ? '成功' : '⚠️ 失败，H3b 不参与判定'));

  const noTextAnim = (s2.mid === 0);
  const reflow = (Math.max(s1.drift, s2.drift) > 2);
  // v1.0.9.83：回访 lite 已改为顺方向水平轻滑（无 opacity 淡入），HEAD 亦为已修版本，
  // 故判据改为工作区自身契约：0 淡入中间帧 + 水平轻滑 translateX（而非依赖 HEAD 是否旧版）。
  const h3bGreen = !paExtractOk || (workMid === 0 && /translateX\(-?40px\)/.test(liteKf));
  const green = !noTextAnim && !reflow && !pageFlash && h3bGreen && elastic.green && h6Green;
  console.log('\n────── 结论 ──────');
  if (green) {
    console.log('  🟢 绿：跨页换实例也能播出入场动画；图标 x 恒定；回访不再整页淡入。');
  } else {
    if (noTextAnim) console.log('  🔴 红：跨页换实例后文字「生来就在」→ 直接出来、没有动画。');
    if (reflow) console.log('  🔴 红：切换时图标发生横向重排 → 整排跳一下（"闪"）。');
    if (pageFlash) console.log('  🔴 红：回访 lite keyframes 带 opacity → 每切一次 Tab 整页重新淡入。');
    if (!h3bGreen) console.log('  🔴 红：H3b 浏览器对照不符（改前应有淡入中间帧、改后应恒为 1）。');
    console.log('     修复方向：入场用 @keyframes + .poping（创建即播）；文字绝对定位不占位；回访去掉透明淡入。');
  }
  console.log('  H2=' + (firstFrameMismatch ? '存在（既有跨页交接设计，已用图标交叉淡入缓解）' : '无')
    + '  H3=' + (pageFlash ? '红' : '绿')
    + '  H5=' + (elastic.green ? '绿' : '红')
    + '  H6=' + (h6Green ? '绿' : '红'));
  process.exit(green ? 0 : 1);
})().catch((e) => { console.error('回路异常：' + (e && e.stack ? e.stack : e)); process.exit(2); });
