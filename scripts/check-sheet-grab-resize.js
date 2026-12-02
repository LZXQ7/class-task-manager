#!/usr/bin/env node
/**
 * 门禁：bottom-sheet 小横条**拖高锁定** + 触底回弹（v1.0.9.20）
 * ============================================================
 * 症状（用户实拍）：首页「本班请假」弹层切「全部 / 公假 / 病假」时，
 * 高度虽然已有 220ms 补间，但行数一变面板就忽高忽低，「很难受」。
 *
 * 修法：给用户一个手动档 —— 拖顶部小横条把面板**定高**，之后内容怎么变
 * 都不动面板（多出来的行由 body 内部滚动承接），并把回弹曲线改成轻微
 * overshoot（Bounce / 低阻尼 spring 的观感）。
 *
 * 本门禁钉住「不变量」而不是动画好不好看：
 *  ① 默认关：resizeHandle / initialHeight 都是带默认值的正规 properties；
 *  ② 手势隔离：小横条用 catchtouch*，不冒泡到标题栏的下拉关闭；
 *    普通弹层仍保留原 `class="sheet-grab"` 分支（零影响）；
 *  ③ 锁定真生效：_animateResize 早退 + 300ms 铺初值早退 + 关闭时保留高度；
 *  ④ 拖高跟手：成对下发 min/max-height，松手夹到 [MIN_RESIZE_H, cap]；
 *  ⑤ 首页接线：开 resizeHandle、回传 initialHeight、接 resize 持久化；
 *  ⑥ 回弹曲线：min/max 逐字同为 cubic-bezier(.22, 1.1, .36, 1)。
 *
 * 行为层把 onGrabStart / onGrabMove / onGrabEnd / _animateResize 真跑一遍，
 * 并做 8 组变异自证（改坏一处必须翻红，否则就是自欺）。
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
  const m = new RegExp('const\\s+' + name + '\\s*=\\s*(\\d+)').exec(src);
  return m ? Number(m[1]) : fallback;
};

/** 抽单个组件方法（连方法名一起）编译；注释先剥掉，否则 JSDoc 的 {} 会截错位置 */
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

/** new Function 在全局作用域跑，模块作用域的常量 / 全局 API 必须显式注入 */
function toFunction(src, name, deps) {
  const body = compile(src, name);
  const m = /^\s*([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*\{/.exec(body);
  if (!m) throw new Error('签名解析失败：' + body.slice(0, 60));
  const plain = 'function ' + m[1] + '(' + m[2] + ') ' + body.slice(m[0].length - 1);
  const f = new Function(deps.map((d) => d.n).join(','), 'return (' + plain + ');');
  return f.apply(null, deps.map((d) => d.v));
}

function makeInst(src) {
  const data = { active: true, resizeCls: 'animating', resizeStyle: '' };
  const inst = {
    data,
    properties: { resizeHandle: true, resizeAnim: true, height: 0 },
    _userH: 0, _lastPanelH: 480, _panelH: 480, _openedAt: 0,
    _resizeAnimTimer: 1, _resizeEndTimer: 1, _resizePending: true,
    sets: [], calls: [], events: [],
    setData(p) { Object.assign(data, p); inst.sets.push(p); },
    _capPx() { return 800; },
    _measurePanelH(cb) { if (typeof cb === 'function') cb(480); },
    _measureHeights(cb) { if (typeof cb === 'function') cb({ chrome: 80, cap: 800 }); },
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
    { n: 'RESIZE_ANIM_MS', v: numConst(src, 'RESIZE_ANIM_MS', 260) },
    { n: 'RESIZE_MIN_DIFF', v: numConst(src, 'RESIZE_MIN_DIFF', 8) },
    { n: 'OPEN_SETTLE_MS', v: numConst(src, 'OPEN_SETTLE_MS', 260) },
    { n: 'TRANSITION_ARM_MS', v: numConst(src, 'TRANSITION_ARM_MS', 16) },
    { n: 'CAP_RATIO', v: 0.78 },
    { n: 'CAP_RATIO_TALL', v: 0.92 },
    // 时间固定 ⇒ onGrabMove 的 dt 恒 0 ⇒ 速度投影不会把落点推走（数值可复现）
    { n: 'Date', v: { now: () => 1000 } },
    { n: 'getApp', v: () => ({ globalData: { windowHeight: 800 } }) },
    { n: 'setTimeout', v: () => 1 },
    { n: 'clearTimeout', v: () => {} }
  ];
  ['onGrabStart', 'onGrabMove', 'onGrabEnd', '_animateResize']
    .forEach((n) => { inst[n] = toFunction(src, n, deps).bind(inst); });
  return inst;
}

const BEHAVIOR_KEYS = ['movePaired', 'noTransform', 'endLocked', 'lockedNoResize', 'lowClamped', 'highClamped'];

function judge(src, w, c, hw, hj) {
  const r = {};
  /* ---- 静态 ---- */
  r.hasProp = /resizeHandle:\s*\{\s*type:\s*Boolean,\s*value:\s*false\s*\}/.test(src);
  r.hasInitial = /initialHeight:\s*\{\s*type:\s*Number,\s*value:\s*0\s*\}/.test(src);
  r.hasMin = /const MIN_RESIZE_H\s*=\s*240/.test(src);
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
  r.closeKeep = /const keepH = this\.properties\.resizeHandle && this\._userH \? this\._userH : 0;/.test(src);

  const tag = (hw.match(/<bottom-sheet[^>]*id="leaveHomeSheet"[^>]*>/) || [''])[0];
  r.homeWired = /resizeHandle="\{\{true\}\}"/.test(tag)
    && /initialHeight="\{\{leaveHomeSheetH\}\}"/.test(tag)
    && /bind:resize="onLeaveHomeResize"/.test(tag);
  r.homePersist = /onLeaveHomeResize\(e\)\s*\{[\s\S]{0,320}?wx\.setStorageSync\('leaveHomeSheetH', h\)/.test(hj)
    && /wx\.getStorageSync\('leaveHomeSheetH'\)/.test(hj);

  /* ---- 行为：真跑手势，数值回放 ---- */
  BEHAVIOR_KEYS.forEach((k) => { r[k] = false; });
  try {
    // 上拖 100px：480 → 580，成对夹紧、不碰 transform
    const i = makeInst(src);
    i.onGrabStart({ touches: [{ clientY: 100 }] });
    i.onGrabMove({ touches: [{ clientY: 0 }] });
    const mv = i.sets.filter((s) => s.resizeStyle !== undefined).pop();
    r.movePaired = !!mv && /min-height:580px; max-height:580px;/.test(mv.resizeStyle || '');
    r.noTransform = !!mv && !/transform/.test(mv.resizeStyle || '');
    i.onGrabEnd();
    r.endLocked = i._userH === 580
      && i.calls.some((x) => x.px === 580 && x.animate === true)
      && i.events.some((e) => e.n === 'resize' && e.d && e.d.height === 580);
    // 锁定后再来一次内容变化 ⇒ 面板必须一动不动
    const n0 = i.sets.length;
    i._animateResize();
    r.lockedNoResize = i.sets.length === n0;

    // 下拖 1000px ⇒ rubber 顶住后松手夹回下限 240
    const lo = makeInst(src);
    lo.onGrabStart({ touches: [{ clientY: 0 }] });
    lo.onGrabMove({ touches: [{ clientY: 1000 }] });
    lo.onGrabEnd();
    r.lowClamped = lo._userH === 240;

    // 上拖 1000px ⇒ rubber 顶住后松手夹回 cap 800
    const hi = makeInst(src);
    hi.onGrabStart({ touches: [{ clientY: 0 }] });
    hi.onGrabMove({ touches: [{ clientY: -1000 }] });
    hi.onGrabEnd();
    r.highClamped = hi._userH === 800;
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
chk(R.hasInitial, 'initialHeight 是 Number 且默认 0（缓存高度可回传）');
chk(R.hasMin, '拖高下限 MIN_RESIZE_H = 240px');
chk(R.wxmlHandle, '小横条 catchtouchstart/move/end/cancel 四接（不冒泡到标题栏关闭手势）');
chk(R.plainGrabKept, '普通弹层仍保留原 class="sheet-grab" 分支');
chk(R.wxssHit, '小横条命中区 44rpx（约 22px），视觉短横不变');

console.log('── ② 锁定与回弹不变量');
chk(R.earlyGuard, '_animateResize 在量内容之前就因 _userH 早退（切筛选不再改高度）');
chk(R.floorGuard, '300ms 铺初值也尊重 _userH（不会把用户定的高度覆盖回自动值）');
chk(R.closeKeep, '关闭时保留锁定高度（重开沿用）');
chk(R.bounce, '高度补间 min/max 同为 cubic-bezier(.22,1.1,.36,1)（轻微触底回弹）');

console.log('── ③ 首页接线');
chk(R.homeWired, '首页请假弹层开 resizeHandle + 回传 initialHeight + 接 bind:resize');
chk(R.homePersist, '首页把高度存本地、启动时读回');

console.log('── ④ 行为回放');
chk(R.movePaired, '上拖 100px：夹取值成对升到 580px / 580px');
chk(R.noTransform, '拖高只写 min/max-height，不碰 transform（与下拉关闭互不打断）');
chk(R.endLocked, '松手锁定 580px：带动画落位 + 发出 resize 事件');
chk(R.lockedNoResize, '锁定后再触发内容变化 ⇒ 面板高度一动不动');
chk(R.lowClamped, '拖到越界下方 ⇒ 松手夹回下限 240px');
chk(R.highClamped, '拖到越界上方 ⇒ 松手夹回上限 800px');

console.log('── ⑤ 变异自证（改坏一处必须翻红）');
const MUT = [
  {
    name: 'M1 删掉 resizeHandle 属性',
    run: () => judge(JS.replace('resizeHandle: { type: Boolean, value: false },', ''), WXML, WXSS, HOME_WXML, HOME_JS),
    key: 'hasProp'
  },
  {
    name: 'M2 小横条改 bindtouchmove（手势冒泡 ⇒ 又改高度又关弹层）',
    run: () => judge(JS, WXML.replace('catchtouchmove="onGrabMove"', 'bindtouchmove="onGrabMove"'), WXSS, HOME_WXML, HOME_JS),
    key: 'wxmlHandle'
  },
  {
    name: 'M3 删掉 _animateResize 的锁定守卫（切筛选又忽高忽低）',
    run: () => judge(JS.replace('      if (this._userH) return;\n      if (this.properties.height) return;', '      if (this.properties.height) return;'), WXML, WXSS, HOME_WXML, HOME_JS),
    key: 'earlyGuard'
  },
  {
    name: 'M4 拖高只写 min-height（变高退回硬跳）',
    run: () => judge(JS.replace("this.setData({ resizeStyle: 'min-height:' + px + 'px; max-height:' + px + 'px;' });", "this.setData({ resizeStyle: 'min-height:' + px + 'px;' });"), WXML, WXSS, HOME_WXML, HOME_JS),
    key: 'movePaired'
  },
  {
    name: 'M5 松手不夹取（越界高度被写死）',
    run: () => judge(JS.replace('      let h = clamp((d.h == null ? d.h0 : d.h) - (d.v || 0) * 40, MIN_RESIZE_H, cap);', '      let h = Math.round((d.h == null ? d.h0 : d.h) - (d.v || 0) * 40);'), WXML, WXSS, HOME_WXML, HOME_JS),
    key: 'lowClamped'
  },
  {
    name: 'M6 回弹曲线退回无过冲（触底回弹消失）',
    run: () => judge(JS, WXML, WXSS.split('cubic-bezier(.22, 1.1, .36, 1)').join('cubic-bezier(.22, .61, .36, 1)'), HOME_WXML, HOME_JS),
    key: 'bounce'
  },
  {
    name: 'M7 首页不接 resize 事件（高度不持久化）',
    run: () => judge(JS, WXML, WXSS, HOME_WXML.replace(' bind:resize="onLeaveHomeResize"', ''), HOME_JS),
    key: 'homeWired'
  },
  {
    name: 'M8 关闭时丢掉锁定高度（重开又自适应）',
    run: () => judge(JS.replace('const keepH = this.properties.resizeHandle && this._userH ? this._userH : 0;', 'const keepH = 0;'), WXML, WXSS, HOME_WXML, HOME_JS),
    key: 'closeKeep'
  }
];
let caught = 0;
MUT.forEach((m) => {
  const mutated = m.run();
  if (mutated[m.key] !== false) {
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
console.log('[PASS] 小横条拖高锁定 + 触底回弹体检通过（17 静态/行为判据 + 8 组变异）');
