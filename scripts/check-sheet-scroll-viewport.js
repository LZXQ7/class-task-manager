#!/usr/bin/env node
/**
 * 门禁：自适应高度弹层滚动视口约束（v1.0.9.79，请假登记滑不动根因的反向锁）
 * ============================================================
 * 根因（M3 静默失败）：未传固定 height 的 <bottom-sheet> 面板是 height:auto + max-height，
 *   内部 <spring-scroll> 为 styleIsolation:"isolated" 组件，其 <scroll-view class="ss-viewport">
 *   仅有 height:100%/flex:1/min-height:0，在 auto 面板下解析不出确定上限 ⇒ 被 .ss-content
 *   自然撑高（视口 === 内容、_maxScroll 恒 0、滚不动）并被 .sheet-spring 的
 *   max-height + overflow:hidden 直接裁切（真机「请假登记无法上下滑动」）。
 * 修法（单一真源）：bottom-sheet 的 attached() 把同源上限同时以 max-height 与 CSS 变量
 *   --ss-viewport-maxh 下发到宿主 <spring-scroll>；自定义属性可穿透 isolated 边界，
 *   spring-scroll/index.wxss 的 .ss-viewport 用 max-height: var(--ss-viewport-maxh, none)
 *   直接约束 <scroll-view> 自身；固定 height 弹层与页面级用法无该变量 ⇒ 兜底 none 零回归。
 *
 * 真源码加载 bottom-sheet 的 attached()（注入 require/getApp 桩）回放 5 类弹层生成的
 * bodyMaxH + 灵动岛/刘海胶囊上限同源夹紧 6 组回放，再由 spring-scroll/index.js 的
 * _measure 验证长内容 _maxScroll > 0；7 组内存变异自证（改坏任一契约必红，断言只增不减）。
 * 用法：node scripts/check-sheet-scroll-viewport.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const BS = path.join(ROOT, 'miniprogram', 'components', 'bottom-sheet');
const SS = path.join(ROOT, 'miniprogram', 'components', 'spring-scroll');
const read = (p) => fs.readFileSync(p, 'utf8');
const stripCss = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const stripXml = (s) => s.replace(/<!--[\s\S]*?-->/g, '');

/** 独立评估函数（主流程与内存变异自证共用，禁止两套口径） */
function evaluate(bsJs, bsWxml, ssWxss, ssWxml, ssJson, ssJs) {
  const problems = [];
  const need = (c, m) => { if (!c) problems.push(m); };
  const wxml = stripXml(bsWxml);
  const css = stripCss(ssWxss);
  const ssXml = stripXml(ssWxml);

  // 1) 静态契约：单一真源同源下发 + 穿透 isolated 的视口上限 + 宿主 style 挂载
  need(/--ss-viewport-maxh:\s*' \+ viewportMax/.test(bsJs),
    'bottom-sheet/index.js 须把同源 viewportMax 以 --ss-viewport-maxh 下发');
  need(/max-height:\s*' \+ viewportMax/.test(bsJs),
    'bottom-sheet/index.js 的 max-height 与 --ss-viewport-maxh 须同源 viewportMax');
  need(/const viewportMax = 'calc\('/.test(bsJs),
    'bottom-sheet/index.js 须抽出 viewportMax 单一真源');
  need(/<spring-scroll\b[\s\S]*?style="min-height:0\{\{bodyMaxH\}\}"/.test(wxml),
    'bottom-sheet/index.wxml 须把 bodyMaxH 下发到 <spring-scroll> 宿主节点');
  need(/max-height:\s*var\(\s*--ss-viewport-maxh\s*,\s*none\s*\)/.test(css),
    'spring-scroll/index.wxss 的 .ss-viewport 须含 max-height: var(--ss-viewport-maxh, none)');
  need(/\.ss-viewport\s*\{[^}]*max-height:\s*var\(--ss-viewport-maxh/.test(css),
    'max-height 约束须直接作用于 .ss-viewport（即 <scroll-view> 自身）');
  need(/"styleIsolation"\s*:\s*"isolated"/.test(ssJson),
    'spring-scroll/index.json 保持 styleIsolation: isolated（修复走 CSS 变量继承而非放宽隔离）');
  need(/<scroll-view\b[\s\S]*?class="ss-viewport"[\s\S]*?scroll-y/.test(ssXml),
    'spring-scroll/index.wxml 须保持原生 <scroll-view class="ss-viewport" scroll-y>');

  // 2) 行为回放：真源码加载 bottom-sheet 的 attached()，覆盖 5 类弹层
  let bsDef = null;
  const metrics = { safeBottom: 0, tabbarPx: 49, sheetCapStyle: '' };
  const bsSandbox = {
    Component: (d) => { bsDef = d; },
    require: () => ({}),
    getApp: () => ({ sheetMetrics: () => metrics }),
    Date, Math, Object, Array, Number, String, Boolean, JSON, console
  };
  try {
    vm.runInNewContext(bsJs, bsSandbox, { filename: 'bottom-sheet/index.js' });
  } catch (e) {
    problems.push('bottom-sheet Component 加载失败: ' + e.message);
    return problems;
  }
  if (!bsDef || !bsDef.lifetimes || typeof bsDef.lifetimes.attached !== 'function') {
    problems.push('bottom-sheet 缺少 lifetimes.attached');
    return problems;
  }
  const attached = bsDef.lifetimes.attached;
  function bodyMaxHOf(props) {
    const data = { safeBottom: 0, tabbarPx: 49, capStyle: '', bodyMaxH: '', floatCap: '' };
    const inst = {
      properties: Object.assign({ height: 0, tall: false, variant: 'sheet', resizeHandle: false }, props),
      data,
      setData(patch) { Object.assign(data, patch); }
    };
    attached.call(inst);
    return inst.data.bodyMaxH || '';
  }
  const CASES = [
    { name: '请假登记 leaveSheet（tall+resizeAnim 自适应）', props: { height: 0, tall: true, resizeAnim: true }, vh: '92vh', gr: 0 },
    { name: '请假名单 leaveViewSheet（普通自适应）', props: { height: 0, tall: false, resizeAnim: true }, vh: '78vh', gr: 0 },
    { name: '编辑请假 leaveEditShow（tall 自适应）', props: { height: 0, tall: true }, vh: '92vh', gr: 0 },
    { name: '首页本班请假 leaveHomeSheet（resizeHandle）', props: { height: 0, tall: false, resizeHandle: true }, vh: '78vh', gr: 16 },
    { name: '居中悬浮卡片 float', props: { height: 0, tall: false, variant: 'float' }, vh: '72vh', gr: 0 }
  ];
  CASES.forEach((c) => {
    const bm = bodyMaxHOf(c.props);
    const mh = /max-height:\s*([^;]+)/.exec(bm);
    const vv = /--ss-viewport-maxh:\s*([^;]+)/.exec(bm);
    const want = 'calc(' + c.vh + ' - ' + (124 + c.gr) + 'rpx)';
    need(!!mh && mh[1].trim() === want, c.name + '：max-height 应为 ' + want + '，实得 ' + (mh && mh[1]));
    need(!!vv && vv[1].trim() === want, c.name + '：--ss-viewport-maxh 应为 ' + want + '，实得 ' + (vv && vv[1]));
  });
  // 固定 height 弹层不下发变量 ⇒ .ss-viewport 兜底 none，零回归
  const fixed = bodyMaxHOf({ height: 1200, tall: true });
  need(fixed === '', '固定 height 弹层的 bodyMaxH 应为空串（不下发变量，兜底 none），实得 ' + fixed);

  // 2b) 灵动岛/刘海机型胶囊上限同源夹紧回放：sheetCapStyle 含 max-height:calc(100vh - Xpx)
  //     且 100vh-Xpx 严于 tall 92vh / 普通 78vh（非 float）时同步取更严上限；否则零回归。
  const CAP_CASES = [
    { name: '胶囊上限严于 tall 92vh（windowHeight=800, X=100px）', m: { windowHeight: 800, sheetCapStyle: 'max-height:calc(100vh - 100px);' }, props: { height: 0, tall: true }, want: 'calc(100vh - 100px - 124rpx)' },
    { name: '胶囊上限严于 tall 92vh + resizeHandle（grabExtra=16）', m: { windowHeight: 800, sheetCapStyle: 'max-height:calc(100vh - 100px);' }, props: { height: 0, tall: true, resizeHandle: true }, want: 'calc(100vh - 100px - 140rpx)' },
    { name: '胶囊上限宽于 tall 92vh（X=40px）不夹紧', m: { windowHeight: 800, sheetCapStyle: 'max-height:calc(100vh - 40px);' }, props: { height: 0, tall: true }, want: 'calc(92vh - 124rpx)' },
    { name: '胶囊上限对普通 78vh 不更严（X=100px）', m: { windowHeight: 800, sheetCapStyle: 'max-height:calc(100vh - 100px);' }, props: { height: 0, tall: false }, want: 'calc(78vh - 124rpx)' },
    { name: 'float 档不受胶囊夹紧影响', m: { windowHeight: 800, sheetCapStyle: 'max-height:calc(100vh - 100px);' }, props: { height: 0, tall: true, variant: 'float' }, want: 'calc(72vh - 124rpx)' },
    { name: 'windowHeight=0 时胶囊上限不夹紧（零回归）', m: { windowHeight: 0, sheetCapStyle: 'max-height:calc(100vh - 100px);' }, props: { height: 0, tall: true }, want: 'calc(92vh - 124rpx)' }
  ];
  CAP_CASES.forEach((c) => {
    Object.assign(metrics, c.m);
    const bm = bodyMaxHOf(c.props);
    const mh = /max-height:\s*([^;]+)/.exec(bm);
    const vv = /--ss-viewport-maxh:\s*([^;]+)/.exec(bm);
    need(!!mh && mh[1].trim() === c.want, c.name + '：max-height 应为 ' + c.want + '，实得 ' + (mh && mh[1]));
    need(!!vv && vv[1].trim() === c.want, c.name + '：--ss-viewport-maxh 应为 ' + c.want + '，实得 ' + (vv && vv[1]));
  });
  delete metrics.windowHeight;
  metrics.sheetCapStyle = '';

  // 3) 视口约束语义回放：宿主下发变量时 .ss-viewport 取同源上限，长内容可滚
  const vmLimit = /max-height:\s*var\(\s*--ss-viewport-maxh\s*,\s*([^)]+)\)/.exec(css);
  const fallback = vmLimit ? vmLimit[1].trim() : null;
  need(fallback === 'none', '.ss-viewport 的 max-height 兜底须为 none，实得 ' + fallback);
  let ssDef = null;
  const ssSandbox = { Component: (d) => { ssDef = d; }, Date, Math, Object, Array, Number, String, Boolean, JSON, console };
  try {
    vm.runInNewContext(ssJs, ssSandbox, { filename: 'spring-scroll/index.js' });
  } catch (e) {
    problems.push('spring-scroll Component 加载失败: ' + e.message);
    return problems;
  }
  const viewportH = 674;   // 92vh - 124rpx 在 800px 窗口下的近似夹紧高度
  const contentH = 1600;   // 请假登记长内容
  const q = {
    select(sel) { return { fields() { return q; } }; },
    exec(cb) {
      cb([{ height: viewportH }, { height: contentH }]);
      return q;
    }
  };
  const ssInst = {
    createSelectorQuery: () => q,
    setData() {},
    triggerEvent() {}
  };
  Object.keys(ssDef.methods || {}).forEach((k) => { ssInst[k] = ssDef.methods[k].bind(ssInst); });
  (ssDef.lifetimes || {}).created && ssDef.lifetimes.created.call(ssInst);
  ssInst._measure();
  need(ssInst._maxScroll === contentH - viewportH && ssInst._maxScroll > 0,
    '长内容下 _maxScroll 应 > 0（可滚动），实得 ' + ssInst._maxScroll);
  return problems;
}

const B = {
  js: read(path.join(BS, 'index.js')),
  wxml: read(path.join(BS, 'index.wxml')),
  ssWxss: read(path.join(SS, 'index.wxss')),
  ssWxml: read(path.join(SS, 'index.wxml')),
  ssJson: read(path.join(SS, 'index.json')),
  ssJs: read(path.join(SS, 'index.js'))
};
const run = (x) => evaluate(x.js, x.wxml, x.ssWxss, x.ssWxml, x.ssJson, x.ssJs);

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed += 1; console.log('  ✗ ' + m); };

console.log('── ① 自适应高度弹层滚动视口约束（真源码加载 + 5 类弹层回放 + 6 组胶囊夹紧回放 + _maxScroll 语义）');
const base = run(B);
if (!base.length) {
  ok('单一真源 viewportMax 同源下发 max-height 与 --ss-viewport-maxh，<spring-scroll> 宿主 style 挂载在位');
  ok('.ss-viewport 直接约束 max-height: var(--ss-viewport-maxh, none)，保持 isolated 与原生 scroll-view');
  ok('5 类自适应弹层（含请假登记 leaveSheet）上限同源一致，固定 height 弹层不下发变量零回归');
  ok('灵动岛胶囊上限严于 92vh 时同源夹紧（含 grabExtra、float/windowHeight=0/宽上限零回归）');
  ok('长内容 _maxScroll = 1600 - 674 = 926 > 0（可滚动到底）');
} else {
  base.forEach(bad);
}

console.log('\n── ② 内存变异自证（7 组：改坏任一契约必须翻红）');
const MUTS = [
  {
    name: 'M1 删掉 --ss-viewport-maxh 下发（isolated 内部仍无上限）',
    apply: () => ({ ...B, js: B.js.replace("';max-height: ' + viewportMax + ';--ss-viewport-maxh: ' + viewportMax;", "';max-height: ' + viewportMax;") })
  },
  {
    name: 'M2 删掉 .ss-viewport 的 max-height 约束',
    apply: () => ({ ...B, ssWxss: B.ssWxss.replace('  max-height: var(--ss-viewport-maxh, none);\n', '') })
  },
  {
    name: 'M3 去掉 none 兜底（无变量弹层整条声明失效）',
    apply: () => ({ ...B, ssWxss: B.ssWxss.replace('var(--ss-viewport-maxh, none)', 'var(--ss-viewport-maxh)') })
  },
  {
    name: 'M4 变量与 max-height 不同源（写死 78vh 破坏 tall/float）',
    apply: () => ({ ...B, js: B.js.replace("';--ss-viewport-maxh: ' + viewportMax", "' + ';--ss-viewport-maxh: calc(78vh - 124rpx)'") })
  },
  {
    name: 'M5 <spring-scroll> 宿主 style 去掉 bodyMaxH 挂载',
    apply: () => ({ ...B, wxml: B.wxml.replace('style="min-height:0{{bodyMaxH}}"', 'style="min-height:0"') })
  },
  {
    name: 'M6 放宽 styleIsolation 绕过 CSS 变量继承契约',
    apply: () => ({ ...B, ssJson: B.ssJson.replace('"styleIsolation": "isolated"', '"styleIsolation": "apply-shared"') })
  },
  {
    name: 'M7 去掉灵动岛胶囊上限严于 92vh 时的同源夹紧（退回档位公式致底部裁切）',
    apply: () => ({ ...B, js: B.js.replace('const capTighter = !isFloat && winH > 0', 'const capTighter = false && !isFloat && winH > 0') })
  }
];
MUTS.forEach((m) => {
  const next = m.apply();
  const same = next.js === B.js && next.wxml === B.wxml && next.ssWxss === B.ssWxss
    && next.ssWxml === B.ssWxml && next.ssJson === B.ssJson && next.ssJs === B.ssJs;
  if (same) { bad('变异「' + m.name + '」锚点未命中'); return; }
  let p;
  try { p = run(next); } catch (e) { ok('变异被抓：' + m.name + '（加载异常 ' + e.message + '）'); return; }
  if (p.length > 0) ok('变异被抓：' + m.name + '（命中 ' + p.length + ' 条）');
  else bad('变异逃逸：' + m.name);
});

console.log('\n' + (failed ? '✗ 自适应弹层滚动视口门禁失败 ' + failed + ' 项' : '✓ 自适应弹层滚动视口门禁通过（5 类回放 + 6 组胶囊夹紧回放 + 7 组变异全抓）'));
process.exit(failed ? 1 : 0);
