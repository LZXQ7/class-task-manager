#!/usr/bin/env node
/**
 * 门禁：spring-scroll 原生滚动契约与行为回放（Stage 4A，2026-12-14）
 * ============================================================
 * 真实加载 miniprogram/components/spring-scroll/{index.js,index.wxml,index.wxss}，
 * 通过代理 setData + 受控异步 createSelectorQuery + 假定时器完成 4 类实跑回放与 5 组内存变异自证：
 *   ① 100 次滚动事件 + 1000ms 惯性窗口，滚动期 setData === 0、无 setTimeout/rAF 滚动循环；
 *   ② resize(cb) 异步重测 _contentH 后才触发 cb，cb 内 contentHeight() 返回新高度；
 *   ③ onNativeRefresh → triggerEvent('refresh') → finishRefresh 闭环 + scrollTop() 连续两次微差置顶；
 *   ④ WXML/WXSS 原生 <scroll-view> 属性与无圆环守卫（refresher-default-style="none"、零 .ss-ring/.ss-indicator）；
 *   ⑤ 5 组内存变异自证全部翻红。
 * 用法：node scripts/check-native-scroll.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, 'miniprogram', 'components', 'spring-scroll');
const JS_PATH = path.join(DIR, 'index.js');
const WXML_PATH = path.join(DIR, 'index.wxml');
const WXSS_PATH = path.join(DIR, 'index.wxss');

const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
const stripXml = (s) => s.replace(/<!--[\s\S]*?-->/g, '');
const stripCss = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

function loadComponentDef(jsSrc) {
  let captured = null;
  const scheduled = [];
  const fakeSetTimeout = (fn, ms) => {
    const rec = { fn, ms: Number(ms) || 0, cleared: false };
    scheduled.push(rec);
    return scheduled.length;
  };
  const fakeClearTimeout = (id) => {
    if (scheduled[id - 1]) scheduled[id - 1].cleared = true;
  };
  const sb = {
    Component: (def) => { captured = def; },
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    requestAnimationFrame: fakeSetTimeout,
    cancelAnimationFrame: fakeClearTimeout,
    Date, Math, Object, Array, Number, String, Boolean, JSON, console
  };
  vm.runInNewContext(jsSrc, sb, { filename: 'spring-scroll/index.js' });
  if (!captured) throw new Error('未捕获到 Component({...}) 定义');
  return { def: captured, scheduled };
}

function makeInstance(def, initHeight) {
  const state = {
    viewportH: (initHeight && initHeight.viewportH) || 600,
    contentH: (initHeight && initHeight.contentH) || 200,
    asyncQueue: []
  };
  const data = Object.assign({ refreshable: false }, def.data || {});
  const setCalls = [];
  const events = [];
  const inst = {
    data,
    properties: { refreshable: false },
    setData(patch) {
      Object.assign(data, patch);
      setCalls.push(Object.assign({}, patch));
    },
    triggerEvent(name, detail) {
      events.push({ name, detail });
    },
    createSelectorQuery() {
      const sels = [];
      const q = {
        select(sel) {
          sels.push(sel);
          return { fields() { return q; } };
        },
        exec(cb) {
          state.asyncQueue.push(() => {
            const res = sels.map((s) => {
              if (s === '.ss-viewport') return { height: state.viewportH };
              if (s === '.ss-content') return { height: state.contentH };
              return null;
            });
            if (typeof cb === 'function') cb(res);
          });
          return q;
        }
      };
      return q;
    }
  };
  const methods = def.methods || {};
  Object.keys(methods).forEach((k) => {
    if (typeof methods[k] === 'function') inst[k] = methods[k].bind(inst);
  });
  const lt = def.lifetimes || {};
  if (typeof lt.created === 'function') lt.created.call(inst);
  if (typeof lt.ready === 'function') lt.ready.call(inst);
  const flushMeasure = () => {
    while (state.asyncQueue.length) {
      const fn = state.asyncQueue.shift();
      fn();
    }
  };
  return { inst, state, setCalls, events, flushMeasure };
}

/** 独立评估函数（供主流程与内存变异自证共用，禁止两套口径） */
function evaluate(jsSrc, wxmlSrc, wxssSrc) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };
  const jsCode = stripJs(jsSrc);
  const wxml = stripXml(wxmlSrc);
  const wxss = stripCss(wxssSrc);

  // 1) 静态与结构契约
  const lines = jsSrc.split(/\r?\n/).length;
  need(lines <= 95, 'index.js 超过 95 行（实际 ' + lines + ' 行）');
  need(/<scroll-view\b[\s\S]*?\bscroll-y\b/.test(wxml), 'WXML 缺少纵向 <scroll-view scroll-y>');
  need(/class="ss-viewport"/.test(wxml), 'WXML 缺少 class="ss-viewport"');
  need(/<view\s+class="ss-content">[\s\S]*?<slot\s*><\/slot>[\s\S]*?<\/view>/.test(wxml), 'WXML 缺少 <view class="ss-content"><slot></slot></view>');
  need(/enhanced\s*=\s*"\{\{\s*true\s*\}\}"/.test(wxml), 'WXML 缺少 enhanced="{{true}}"');
  need(/bounces\s*=\s*"\{\{\s*true\s*\}\}"/.test(wxml), 'WXML 缺少 bounces="{{true}}"');
  need(/show-scrollbar\s*=\s*"\{\{\s*false\s*\}\}"/.test(wxml), 'WXML 缺少 show-scrollbar="{{false}}"');
  need(/refresher-enabled\s*=\s*"\{\{\s*refreshable\s*\}\}"/.test(wxml), 'WXML 缺少 refresher-enabled="{{refreshable}}"');
  need(/refresher-default-style\s*=\s*"none"/.test(wxml), 'WXML 缺少 refresher-default-style="none"（禁系统圆环）');
  need(/refresher-triggered\s*=\s*"\{\{\s*_refreshing\s*\}\}"/.test(wxml), 'WXML 缺少 refresher-triggered="{{_refreshing}}"');
  need(/scroll-top\s*=\s*"\{\{\s*_scrollTop\s*\}\}"/.test(wxml), 'WXML 缺少 scroll-top="{{_scrollTop}}"');
  need(/bindrefresherrefresh\s*=\s*"onNativeRefresh"/.test(wxml), 'WXML 缺少 bindrefresherrefresh="onNativeRefresh"');
  need(!/(?:bind|catch):?touch(?:start|move|end|cancel)/.test(wxml), 'WXML 不得绑定 touch* 滚动手势');
  need(!/ss-indicator|ss-ring|ss-spin/.test(wxml) && !/ss-indicator|ss-ring|ss-spin/.test(wxss), '存在被禁用的下拉圆环类名/关键帧');
  need(!/\b(?:setTimeout|setInterval|requestAnimationFrame)\b/.test(jsCode), 'JS 含禁止的滚动定时器/动画循环');

  // 2) 真源码加载与行为回放
  let loaded;
  try {
    loaded = loadComponentDef(jsSrc);
  } catch (e) {
    problems.push('Component 加载失败: ' + e.message);
    return problems;
  }
  const { def, scheduled } = loaded;
  const { inst, state, setCalls, events, flushMeasure } = makeInstance(def, { viewportH: 600, contentH: 200 });
  flushMeasure();
  need(inst.contentHeight() === 200, '初始 contentHeight() 应为 200，实得 ' + inst.contentHeight());

  // 行为 A：100 次滚动事件 + 1s 惯性窗口，滚动期 setData === 0 且 0 定时器
  setCalls.length = 0;
  scheduled.length = 0;
  const scrollHandlers = [];
  const bindRe = /(?:bind|catch):?(?:scroll|touchstart|touchmove|touchend)\s*=\s*"([^"]+)"/g;
  let bm;
  while ((bm = bindRe.exec(wxml))) scrollHandlers.push(bm[1]);
  ['onScroll', 'onMove', 'onStart', 'onEnd'].forEach((h) => {
    if (typeof inst[h] === 'function' && scrollHandlers.indexOf(h) < 0) scrollHandlers.push(h);
  });
  for (let i = 0; i < 100; i++) {
    const ev = {
      detail: { scrollTop: i * 12, scrollHeight: 1800, deltaY: -12 },
      touches: [{ clientY: 500 - i * 4 }]
    };
    scrollHandlers.forEach((h) => {
      if (typeof inst[h] === 'function') inst[h](ev);
    });
  }
  // 模拟 1000ms 惯性窗口：如有任何定时器排入则驱动至 1000ms
  let elapsed = 0;
  let guard = 0;
  while (elapsed < 1000 && guard < 200) {
    const next = scheduled.find((t) => !t.cleared && !t.ran);
    if (!next) break;
    next.ran = true;
    elapsed += Math.max(16, next.ms);
    guard += 1;
    try { next.fn(); } catch (_) {}
  }
  need(setCalls.length === 0, '滚动期 100 次事件 + 1s 惯性窗口 setData 必须为 0，实得 ' + setCalls.length);
  need(scheduled.length === 0, '滚动期不得排入 setTimeout/rAF，实得 ' + scheduled.length);

  // 行为 B：resize(cb) 异步重测后才触发 cb，且 cb 内读到新高度
  state.contentH = 740;
  let cbCount = 0;
  let cbHeight = -1;
  inst.resize(() => {
    cbCount += 1;
    cbHeight = inst.contentHeight();
  });
  need(cbCount === 0, 'resize(cb) 在异步 _measure 完成前不得提前触发 cb');
  flushMeasure();
  need(cbCount === 1, 'resize(cb) 在 _measure 完成后应触发 1 次 cb，实得 ' + cbCount);
  need(cbHeight === 740 && inst.contentHeight() === 740, 'resize(cb) 回调中 contentHeight() 应为新高度 740，实得 ' + cbHeight);
  need(inst._maxScroll === 140, 'resize(cb) 后 _maxScroll 应更新为 140，实得 ' + inst._maxScroll);

  // 行为 C：onNativeRefresh → triggerEvent('refresh') → finishRefresh() 闭环
  setCalls.length = 0;
  events.length = 0;
  inst.data.refreshable = false;
  inst.onNativeRefresh();
  need(events.length === 0 && !inst.data._refreshing, 'refreshable=false 时 onNativeRefresh 不应触发 refresh');
  inst.data.refreshable = true;
  inst.onNativeRefresh();
  need(inst.data._refreshing === true, 'refreshable=true 时 onNativeRefresh 应置 _refreshing=true');
  need(events.length === 1 && events[0].name === 'refresh', 'onNativeRefresh 应 triggerEvent("refresh") 1 次');
  inst.finishRefresh();
  need(inst.data._refreshing === false, 'finishRefresh() 应复位 _refreshing=false');

  // 行为 D：scrollTop() 连续两次调用均改变 _scrollTop（防微信同值忽略）
  setCalls.length = 0;
  inst.scrollTop();
  const top1 = inst.data._scrollTop;
  inst.scrollTop();
  const top2 = inst.data._scrollTop;
  need(setCalls.length >= 2, '连续两次 scrollTop() 均应触发 setData');
  need(top1 !== top2 && top1 >= 0 && top1 < 1 && top2 >= 0 && top2 < 1,
    '连续两次 scrollTop() 须产生微差防同值忽略（实得 ' + top1 + ' / ' + top2 + '）');

  return problems;
}

const jsSrc = fs.readFileSync(JS_PATH, 'utf8');
const wxmlSrc = fs.readFileSync(WXML_PATH, 'utf8');
const wxssSrc = fs.readFileSync(WXSS_PATH, 'utf8');

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed += 1; console.log('  ✗ ' + m); };
const chk = (c, m) => (c ? ok(m) : bad(m));

console.log('── ① 原生滚动组件源码 + 行为回放验证');
const baseProblems = evaluate(jsSrc, wxmlSrc, wxssSrc);
if (baseProblems.length === 0) {
  ok('组件行数 ≤95 且结构/属性/无圆环静态契约全过');
  ok('行为回放：100 次滚动事件 + 1s 惯性窗口，滚动期 setData === 0、定时器 === 0');
  ok('行为回放：resize(cb) 异步重测更新 _contentH(200→740) 与 _maxScroll 后再触发 cb');
  ok('行为回放：onNativeRefresh(受 refreshable 门控) → triggerEvent("refresh") → finishRefresh 闭环');
  ok('行为回放：scrollTop() 连续两次置顶用 0/0.001 微差防同值忽略');
} else {
  baseProblems.forEach((p) => bad(p));
}

console.log('\n── ② 内存变异自证（5 组：改坏任一契约必须翻红）');
const MUTS = [
  {
    name: 'M1 注入滚动期 onScroll setData 与 setTimeout 动画循环',
    apply: () => ({
      js: jsSrc.replace('finishRefresh() {', 'onScroll(e) { this.setData({ _scrollTop: e.detail.scrollTop }); setTimeout(() => {}, 16); },\n    finishRefresh() {'),
      wxml: wxmlSrc.replace('bindrefresherrefresh="onNativeRefresh"', 'bindscroll="onScroll"\n  bindrefresherrefresh="onNativeRefresh"'),
      wxss: wxssSrc
    })
  },
  {
    name: 'M2 删除 refresher-default-style="none" 露出系统圆环',
    apply: () => ({
      js: jsSrc,
      wxml: wxmlSrc.replace('refresher-default-style="none"', ''),
      wxss: wxssSrc
    })
  },
  {
    name: 'M3 破坏 resize(cb) 异步顺序（未等 _measure 先同步调 cb）',
    apply: () => ({
      js: jsSrc.replace(
        "resize(cb) {\n      this._measure(() => {\n        this._maxScroll = Math.max(0, (this._contentH || 0) - (this._viewportH || 0));\n        if (typeof cb === 'function') cb();\n      });\n    },",
        "resize(cb) {\n      if (typeof cb === 'function') cb();\n      this._measure();\n    },"
      ),
      wxml: wxmlSrc,
      wxss: wxssSrc
    })
  },
  {
    name: 'M4 加回 .ss-ring 下拉圆环样式',
    apply: () => ({
      js: jsSrc,
      wxml: wxmlSrc,
      wxss: wxssSrc + '\n.ss-ring { width: 24rpx; height: 24rpx; }\n'
    })
  },
  {
    name: 'M5 破坏 scrollTop() 微差交替（两次均写死 0）',
    apply: () => ({
      js: jsSrc.replace('this._topFlip ? 0 : 0.001', '0'),
      wxml: wxmlSrc,
      wxss: wxssSrc
    })
  }
];

MUTS.forEach((m) => {
  const next = m.apply();
  if (next.js === jsSrc && next.wxml === wxmlSrc && next.wxss === wxssSrc) {
    bad('变异「' + m.name + '」锚点未命中');
    return;
  }
  const p = evaluate(next.js, next.wxml, next.wxss);
  chk(p.length > 0, '变异被抓：' + m.name + '（命中 ' + p.length + ' 条）');
});

console.log('\n' + (failed ? '✗ 原生滚动门禁失败 ' + failed + ' 项' : '✓ 原生滚动门禁通过（5 组行为回放 + 5 组变异全抓）'));
process.exit(failed ? 1 : 0);
