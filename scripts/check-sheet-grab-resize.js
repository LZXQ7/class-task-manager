#!/usr/bin/env node
/**
 * 门禁：bottom-sheet 小横条**三档磁吸停靠**（v1.0.9.21）
 * ============================================================
 * 上一版（1.0.9.20）允许松手停在任意 px，且默认沿用上次拖的高度。
 * 用户新口径：「默认位置刚好显示全部请假人员；拖小条不要随意停下，
 * 固定 30%/50%/70%，接近有磁吸，松手吸到固定位置并上下弹一下。」
 *
 * 本门禁钉住「不变量」而不是手感好不好看：
 *  ① 默认关：resizeHandle / resizeDetents 都是带默认值的正规 properties；
 *  ② 手势隔离：小横条 catchtouch*，普通弹层原 grab 分支零影响；
 *  ③ 三档磁吸：拖动接近档位被拉近（不是硬贴死）、越界用 rubber 阻尼；
 *  ④ 松手必落档：任何位置松手都吸到最近的 30/50/70%（不任意停）；
 *  ⑤ 默认/锁定：lockHeight 固化「全部」高度；关闭清档 ⇒ 重开回内容自适应；
 *  ⑥ 首页接线：传 detents、不回传 initialHeight、不写本地缓存、切筛选先锁定；
 *  ⑦ Bounce 曲线：min/max 逐字同为 cubic-bezier(.22, 1.1, .36, 1)。
 *
 * 行为层把 onGrabStart / onGrabMove / onGrabEnd / lockHeight / active observer
 * 真跑一遍（win=800px ⇒ 档位 [240,400,560]，cap=624），并做 12 组变异自证。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const JS = read('miniprogram/components/bottom-sheet/index.js');
const WXML = read('miniprogram/components/bottom-sheet/index.wxml');
const WXSS = read('miniprogram/components/bottom-sheet/index.wxss');
const HOME_WXML = read('miniprogram/pages/home/index.wxml');
const HOME_JS = read('miniprogram/pages/home/index.js');

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rubber = (raw) => 26 * (1 - 1 / (1 + raw / 26));
const numConst = (src, name, fallback) => {
  const m = new RegExp('const\\s+' + name + '\\s*=\\s*([\\d.]+)').exec(src);
  return m ? Number(m[1]) : fallback;
};

/** 抽单个方法（连方法名一起）编译；注释先剥掉，否则 JSDoc 的 {} 会截错位置 */
function compile(src, name) {
  const i = src.indexOf('\n    ' + name + '(');
  if (i < 0) throw new Error('找不到方法 ' + name);
  const raw = src.slice(i + 1);
  const stripped = raw
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length));
  const k = stripped.indexOf('{');
  let d = 0;
  for (let j = k; j < stripped.length; j++) {
    if (stripped[j] === '{') d++;
    else if (stripped[j] === '}') { d--; if (d === 0) return raw.slice(0, j + 1); }
  }
  throw new Error('方法 ' + name + ' 花括号不配平');
}

/** new Function 在全局作用域跑，模块作用域常量 / 全局 API 必须显式注入 */
function toFunction(src, name, deps) {
  const body = compile(src, name);
  const m = /^\s*([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*\{/.exec(body);
  if (!m) throw new Error('签名解析失败：' + body.slice(0, 60));
  const plain = 'function ' + m[1] + '(' + m[2] + ') ' + body.slice(m[0].length - 1);
  const f = new Function(deps.map((d) => d.n).join(','), 'return (' + plain + ');');
  return f.apply(null, deps.map((d) => d.v));
}

function makeInst(src) {
  const data = { active: true, resizeCls: '', resizeStyle: '' };
  const inst = {
    data,
    properties: {
      resizeHandle: true, resizeAnim: true, height: 0,
      resizeDetents: [0.3, 0.5, 0.7]
    },
    _userH: 0, _lastPanelH: 480, _panelH: 480, _openedAt: 0,
    _resizeAnimTimer: null, _resizeEndTimer: null, _resizePending: false,
    sets: [], calls: [], events: [],
    setData(p) { Object.assign(data, p); inst.sets.push(p); },
    _capPx() { return 624; },
    _measurePanelH(cb) { if (typeof cb === 'function') cb(480); },
    _measureHeights(cb) { if (typeof cb === 'function') cb({ chrome: 80, cap: 624 }); },
    _setResizeClamp(px, animate) { inst.calls.push({ px, animate }); },
    _playResize(px) { inst.calls.push({ px, animate: true }); },
    triggerEvent(n, d) { inst.events.push({ n, d }); },
    selectComponent() {
      return { contentHeight() { return 300; }, resize(cb) { if (typeof cb === 'function') cb(); } };
    },
    createSelectorQuery() { return null; }
  };
  const deps = [
    { n: 'clamp', v: clamp },
    { n: 'rubber', v: rubber },
    { n: 'MIN_RESIZE_H', v: numConst(src, 'MIN_RESIZE_H', 240) },
    { n: 'SNAP_RADIUS', v: numConst(src, 'SNAP_RADIUS', 56) },
    { n: 'SNAP_PULL', v: numConst(src, 'SNAP_PULL', 0.85) },
    { n: 'SNAP_EDGE', v: numConst(src, 'SNAP_EDGE', 60) },
    { n: 'RESIZE_ANIM_MS', v: numConst(src, 'RESIZE_ANIM_MS', 260) },
    { n: 'RESIZE_MIN_DIFF', v: numConst(src, 'RESIZE_MIN_DIFF', 8) },
    { n: 'OPEN_SETTLE_MS', v: numConst(src, 'OPEN_SETTLE_MS', 260) },
    { n: 'TRANSITION_ARM_MS', v: numConst(src, 'TRANSITION_ARM_MS', 16) },
    { n: 'CAP_RATIO', v: 0.78 },
    { n: 'CAP_RATIO_TALL', v: 0.92 },
    // 时间固定 ⇒ dt 恒 0 ⇒ 速度投影不扰动数值（可复现）
    { n: 'Date', v: { now: () => 1000 } },
    { n: 'getApp', v: () => ({ globalData: { windowHeight: 800 } }) },
    { n: 'setTimeout', v: () => 1 },
    { n: 'clearTimeout', v: () => {} }
  ];
  ['_detentPx', 'lockHeight', 'onGrabStart', 'onGrabMove', 'onGrabEnd', '_animateResize', 'active']
    .forEach((n) => { inst[n] = toFunction(src, n, deps).bind(inst); });
  return inst;
}

/** 跑一次拖动：fromY → toY，返回实例（松手前/后都能查） */
function drag(src, fromY, toY, end) {
  const i = makeInst(src);
  i.onGrabStart({ touches: [{ clientY: fromY }] });
  i.onGrabMove({ touches: [{ clientY: toY }] });
  if (end !== false) i.onGrabEnd();
  return i;
}
const movedStyle = (i) => {
  const s = i.sets.filter((x) => x.resizeStyle !== undefined).pop();
  return s ? s.resizeStyle || '' : '';
};
const styledH = (s) => {
  const m = /min-height:(\d+)px; max-height:(\d+)px;/.exec(s || '');
  return m && m[1] === m[2] ? Number(m[1]) : 0;
};

const BEHAVIOR_KEYS = ['snapPull', 'pairedMove', 'noTransform', 'snapHigh', 'snapLow',
  'noArbitrary', 'lowClamped', 'highClamped', 'lockDefault', 'lockedNoResize', 'activeReset'];

function judge(src, w, c, hw, hj) {
  const r = {};
  /* ---- 静态 ---- */
  r.hasProp = /resizeHandle:\s*\{\s*type:\s*Boolean,\s*value:\s*false\s*\}/.test(src);
  r.hasDetentsProp = /resizeDetents:\s*\{\s*type:\s*Array,\s*value:\s*\[\]\s*\}/.test(src);
  r.hasSnapConst = /const SNAP_RADIUS\s*=\s*56/.test(src)
    && /const SNAP_PULL\s*=\s*0\.85/.test(src)
    && /const SNAP_EDGE\s*=\s*60/.test(src);
  r.wxmlHandle = /class="sheet-grab sheet-grab-resize"[\s\S]{0,400}?catchtouchstart="onGrabStart"[\s\S]{0,400}?catchtouchmove="onGrabMove"[\s\S]{0,400}?catchtouchend="onGrabEnd"[\s\S]{0,400}?catchtouchcancel="onGrabEnd"/.test(w);
  r.plainGrabKept = /<view wx:elif="\{\{showGrab\}\}" class="sheet-grab"><\/view>/.test(w);
  r.wxssHit = /\.sheet-grab-resize\s*\{\s*height:\s*44rpx;\s*\}/.test(c);
  r.bounce = /min-height 260ms cubic-bezier\(\.22, 1\.1, \.36, 1\)/.test(c)
    && /max-height 260ms cubic-bezier\(\.22, 1\.1, \.36, 1\)/.test(c);

  const af = /_animateResize\(\)\s*\{([\s\S]*?)\n    \},\n/.exec(src);
  const ab = af ? af[1] : '';
  const gi = ab.indexOf('if (this._userH) return;');
  r.earlyGuard = gi >= 0 && gi < ab.indexOf('const sc =');
  r.floorGuard = /if \(self\._userH\) \{[\s\S]{0,160}?_setResizeClamp\(self\._userH, false\)/.test(src);
  r.hasLock = /lockHeight\(\)\s*\{[\s\S]{0,360}?this\._setResizeClamp\(h, false\)/.test(src);
  r.closeReset = /if \(!v && this\.properties\.resizeHandle\) \{[\s\S]{0,120}?this\._userH = 0;/.test(src)
    && /resizeCls: '', resizeStyle: ''/.test(src);

  const tag = (hw.match(/<bottom-sheet[^>]*id="leaveHomeSheet"[^>]*>/) || [''])[0];
  r.homeTag = /resizeHandle="\{\{true\}\}"/.test(tag)
    && /resizeDetents="\{\{leaveHomeDetents\}\}"/.test(tag)
    && /bind:resize="onLeaveHomeResize"/.test(tag)
    && /bind:close="onLeaveHomeClose"/.test(tag)
    && !/initialHeight=/.test(tag);
  r.homeDetents = /leaveHomeDetents:\s*\[0\.3, 0\.5, 0\.7\]/.test(hj);
  r.homeNoPersist = !/getStorageSync\('leaveHomeSheetH'\)/.test(hj)
    && !/setStorageSync\('leaveHomeSheetH'/.test(hj);
  const fl = /_applyLeaveHomeType\(\)\s*\{([\s\S]*?)\n  \},/.exec(hj);
  const fb = fl ? fl[1] : '';
  const li = fb.indexOf('sheet.lockHeight()');
  r.homeLockOnFilter = li >= 0 && li < fb.indexOf('this.setData(');

  /* ---- 行为：真跑手势，数值回放 ---- */
  BEHAVIOR_KEYS.forEach((k) => { r[k] = false; });
  try {
    // 上拖 100px：480 → 580，被 560 档吸到 ~569（不是硬贴死，也不是停在 580）
    const up = drag(src, 100, 0);
    const s = movedStyle(up);
    const h = styledH(s);
    r.snapPull = h > 560 && h < 576;
    r.pairedMove = h > 0 && /min-height:\d+px; max-height:\d+px;/.test(s);
    r.noTransform = !/transform/.test(s);
    r.snapHigh = up._userH === 560
      && up.calls.some((x) => x.px === 560 && x.animate === true)
      && up.events.some((e) => e.n === 'resize' && e.d && e.d.height === 560);

    // 下拖 100px：480 → 380，被 400 档吸到 ~391，松手必落 400
    const down = drag(src, 100, 200);
    r.snapLow = down._userH === 400;

    // 只拖 20px 到 460（离两档都 > 磁吸半径）松手仍吸到 400，不原地停
    const near = drag(src, 100, 120);
    r.noArbitrary = near._userH === 400 && near._userH !== 460;

    // 越界：下拖 1000 ⇒ 最低档 240；上拖 1000 ⇒ 最高档 560（不是 cap 624）
    r.lowClamped = drag(src, 0, 1000)._userH === 240;
    r.highClamped = drag(src, 0, -1000)._userH === 560;

    // 首次筛选锁定「全部」高度 480；锁定后内容变化不再动面板
    const lk = makeInst(src);
    lk.lockHeight();
    r.lockDefault = lk._userH === 480
      && lk.calls.some((x) => x.px === 480 && x.animate === false);
    const n0 = lk.sets.length;
    lk._animateResize();
    r.lockedNoResize = lk.sets.length === n0;

    // 关闭清档 ⇒ 下次打开回到内容自适应
    const cl = makeInst(src);
    cl._userH = 560;
    cl.setData({ resizeStyle: 'min-height:560px; max-height:560px;' });
    cl.active(false);
    r.activeReset = cl._userH === 0 && cl.data.resizeStyle === '';
  } catch (e) {
    // 变异体跑不起来 ⇒ 相关行为判据保持 false（不能当成「抓到了」）
  }
  return r;
}

const R = judge(JS, WXML, WXSS, HOME_WXML, HOME_JS);
let bad = 0;
const chk = (c, m) => { if (c) console.log('  [OK]   ' + m); else { bad++; console.log('  [FAIL] ' + m); } };

console.log('── ① 属性与手势隔离');
chk(R.hasProp, 'resizeHandle 是 Boolean 且默认 false（普通弹层零影响）');
chk(R.hasDetentsProp, 'resizeDetents 是 Array 且默认 []（只有首页传档位）');
chk(R.hasSnapConst, '磁吸参数 SNAP_RADIUS/PULL/EDGE 均为显式常量（可调、可钉）');
chk(R.wxmlHandle, '小横条 catchtouchstart/move/end/cancel 四接（不冒泡到标题栏关闭手势）');
chk(R.plainGrabKept, '普通弹层仍保留原 class="sheet-grab" 分支');
chk(R.wxssHit, '小横条命中区 44rpx（约 22px），视觉短横不变');

console.log('── ② 锁定 / 回默认 / 回弹不变量');
chk(R.earlyGuard, '_animateResize 在量内容之前就因 _userH 早退（切筛选不再改高度）');
chk(R.floorGuard, '300ms 铺初值也尊重 _userH（不会把锁定高度覆盖回自动值）');
chk(R.hasLock, 'lockHeight() 把当前内容高度固化为默认（首次切筛选调用）');
chk(R.closeReset, '关闭时清掉档位与夹紧值（重开回到「刚好显示全部」）');
chk(R.bounce, '高度补间 min/max 同为 cubic-bezier(.22,1.1,.36,1)（落档上下弹一下）');

console.log('── ③ 首页接线');
chk(R.homeTag, '首页请假弹层开 resizeHandle + 传 resizeDetents，不再回传 initialHeight');
chk(R.homeDetents, '首页档位 = [0.3, 0.5, 0.7]（窗口高 30%/50%/70%）');
chk(R.homeNoPersist, '首页不再读写本地缓存（重开默认内容自适应）');
chk(R.homeLockOnFilter, '切筛选前先 lockHeight()（把「全部」刚好露全的高度锁住）');

console.log('── ④ 行为回放（win=800 ⇒ 档位 240/400/560，cap=624）');
chk(R.snapPull, '上拖 100px：580 被 560 档吸到 ~569（接近磁吸、非硬贴死）');
chk(R.pairedMove, '跟手高度成对下发 min/max-height');
chk(R.noTransform, '拖高只写 min/max-height，不碰 transform（与下拉关闭互不打断）');
chk(R.snapHigh, '松手吸到 560 档：带动画落位 + 发出 resize 事件');
chk(R.snapLow, '下拖 100px：松手吸到 400 档');
chk(R.noArbitrary, '只拖 20px 到 460 也吸到 400，不随意停下');
chk(R.lowClamped, '越界下拖 ⇒ 松手落最低档 240px');
chk(R.highClamped, '越界上拖 ⇒ 松手落最高档 560px（不是 cap 624）');
chk(R.lockDefault, 'lockHeight 固化当前 480px 为默认');
chk(R.lockedNoResize, '锁定后再触发内容变化 ⇒ 面板高度一动不动');
chk(R.activeReset, '关闭后 _userH 与夹紧值都清空');

console.log('── ⑤ 变异自证（改坏一处必须翻红）');
const MUT = [
  { name: 'M1 删掉 resizeHandle 属性', key: 'hasProp',
    run: () => judge(JS.replace('resizeHandle: { type: Boolean, value: false },', ''), WXML, WXSS, HOME_WXML, HOME_JS) },
  { name: 'M2 删掉 resizeDetents 属性', key: 'hasDetentsProp',
    run: () => judge(JS.replace('resizeDetents: { type: Array, value: [] },', ''), WXML, WXSS, HOME_WXML, HOME_JS) },
  { name: 'M3 小横条改 bindtouchmove（手势冒泡 ⇒ 又改高度又关弹层）', key: 'wxmlHandle',
    run: () => judge(JS, WXML.replace('catchtouchmove="onGrabMove"', 'bindtouchmove="onGrabMove"'), WXSS, HOME_WXML, HOME_JS) },
  { name: 'M4 删掉磁吸公式（拖到哪算哪，只是松手才跳档）', key: 'snapPull',
    run: () => judge(JS.replace('        h = h + (target - h) * SNAP_PULL * (1 - best / SNAP_RADIUS);\n', ''), WXML, WXSS, HOME_WXML, HOME_JS) },
  { name: 'M5 松手改为自由夹取（不再吸档）', key: 'noArbitrary',
    run: () => judge(JS.replace('        detents.forEach(function (dh) {\n          const gap = Math.abs(dh - raw);\n          if (gap < best) { best = gap; h = dh; }\n        });', '        h = clamp(Math.round(raw), MIN_RESIZE_H, cap);'), WXML, WXSS, HOME_WXML, HOME_JS) },
  { name: 'M6 拖高只写 min-height（变高退回硬跳）', key: 'pairedMove',
    run: () => judge(JS.replace("this.setData({ resizeStyle: 'min-height:' + px + 'px; max-height:' + px + 'px;' });", "this.setData({ resizeStyle: 'min-height:' + px + 'px;' });"), WXML, WXSS, HOME_WXML, HOME_JS) },
  { name: 'M7 回弹曲线退回无过冲（落档不弹）', key: 'bounce',
    run: () => judge(JS, WXML, WXSS.split('cubic-bezier(.22, 1.1, .36, 1)').join('cubic-bezier(.22, .61, .36, 1)'), HOME_WXML, HOME_JS) },
  { name: 'M8 首页不传档位（退回任意高度）', key: 'homeTag',
    run: () => judge(JS, WXML, WXSS, HOME_WXML.replace(' resizeDetents="{{leaveHomeDetents}}"', ''), HOME_JS) },
  { name: 'M9 首页恢复本地缓存（重开不回默认）', key: 'homeNoPersist',
    run: () => judge(JS, WXML, WXSS, HOME_WXML, HOME_JS.replace("this.setData({ leaveHomeSheetH: h });", "this.setData({ leaveHomeSheetH: h });\n    wx.setStorageSync('leaveHomeSheetH', h);")) },
  { name: 'M10 切筛选不调 lockHeight（默认高度被首筛改掉）', key: 'homeLockOnFilter',
    run: () => judge(JS, WXML, WXSS, HOME_WXML, HOME_JS.replace('if (sheet && sheet.lockHeight) sheet.lockHeight();', '')) },
  { name: 'M11 关闭不清档（重开沿用上次档位）', key: 'activeReset',
    run: () => judge(JS.replace('      if (!v && this.properties.resizeHandle) {\n        this._userH = 0;\n        this._lastPanelH = 0;\n      }', ''), WXML, WXSS, HOME_WXML, HOME_JS) },
  { name: 'M12 删掉 _animateResize 的锁定守卫（切筛选又忽高忽低）', key: 'earlyGuard',
    run: () => judge(JS.replace('      if (this._userH) return;\n      if (this.properties.height) return;', '      if (this.properties.height) return;'), WXML, WXSS, HOME_WXML, HOME_JS) }
];
let caught = 0;
MUT.forEach((m) => {
  if (m.run()[m.key] !== false) {
    bad++;
    console.log('  [FAIL] 变异「' + m.name + '」**没被抓到** —— 判据失效');
  } else {
    caught++;
    console.log('  [OK]   变异「' + m.name + '」⇒ 判据 ' + m.key + ' 翻红');
  }
});
chk(caught === MUT.length, caught + '/' + MUT.length + ' 组变异全部被抓');

console.log('');
if (bad) { console.log('[FAIL] ' + bad + ' 项未通过'); process.exit(1); }
console.log('[PASS] 小横条三档磁吸停靠体检通过（26 静态/行为判据 + 12 组变异）');
