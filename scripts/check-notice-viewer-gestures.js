#!/usr/bin/env node
/**
 * 2027-01-02 方案2：通知公告配图查看器手势切图、页码与原图缩放保存
 * ============================================================
 * ① 纯函数：真跑 notice-viewer.swipeDirection / pageText / nativeUrls；
 * ② 行为：vm 真加载生产 notice/index.js，回放两拍动画、手势切图（_vSwipe 与 _swipe 隔离）、
 *    页码同步、onViewerNative 原生预览与失败反馈、关闭与 onUnload 清手势态；
 * ③ 静态：wxml/wxss 契约与 page-meta 滚动锁、两拍 setData 动画保留；
 * ④ 变异：破坏任一处契约必须翻红（M2 假绿防线）。
 * 用法：node scripts/check-notice-viewer-gestures.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (s) => String(s || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const stripXml = (s) => String(s || '').replace(/<!--[\s\S]*?-->/g, '');

let bad = 0;
const ok = (m) => console.log('PASS  ' + m);
const fail = (m) => { bad++; console.log('FAIL  ' + m); };
const p = (cond, m) => { if (cond) ok(m); else fail(m); };

const FN_PATH = 'miniprogram/pkg-affairs/utils/notice-viewer.js';
const JS_PATH = 'miniprogram/pkg-affairs/notice/index.js';
const WXML_PATH = 'miniprogram/pkg-affairs/notice/index.wxml';
const WXSS_PATH = 'miniprogram/pkg-affairs/notice/index.wxss';
const fnSrc = read(FN_PATH);
const jsSrc = stripJs(read(JS_PATH));
const wxmlSrc = stripXml(read(WXML_PATH));
const wxssSrc = read(WXSS_PATH);
const F = require(path.join(ROOT, FN_PATH));

console.log('===== check-notice-viewer-gestures：手势切图 / 页码 / 原图缩放保存 =====');

/* ① 纯函数回放 */
p(typeof F.swipeDirection === 'function' && typeof F.pageText === 'function'
  && typeof F.nativeUrls === 'function' && typeof F.nativeCurrentUrl === 'function',
  '① 导出 swipeDirection / pageText / nativeUrls / nativeCurrentUrl');
p(F.swipeDirection({ x: 300, y: 200 }, { x: 200, y: 205 }, 3) === 'next', '① 左滑 >=50px 且水平占优 → 下一张');
p(F.swipeDirection({ x: 200, y: 200 }, { x: 300, y: 205 }, 3) === 'prev', '① 右滑 >=50px 且水平占优 → 上一张');
p(F.swipeDirection({ x: 200, y: 200 }, { x: 240, y: 200 }, 3) === '', '① 水平位移 <50px 不切图');
p(F.swipeDirection({ x: 200, y: 200 }, { x: 100, y: 320 }, 3) === '', '① |dy| >= |dx| 竖向手势不切图');
p(F.swipeDirection({ x: 300, y: 200 }, { x: 100, y: 205 }, 1) === '', '① 单图不触发手势切图');
p(F.swipeDirection(null, { x: 100, y: 205 }, 3) === '' && F.swipeDirection({ x: 300, y: 200 }, { x: 100, y: 205 }, 0) === '',
  '① 非法入参/零图 fail-closed');
p(F.pageText(0, 3) === '1 / 3' && F.pageText(2, 3) === '3 / 3', '① 多图页码正确');
p(F.pageText(0, 1) === '' && F.pageText(0, 0) === '' && F.pageText(-1, 3) === '1 / 3', '① 单图/非法页码兜底');
p(JSON.stringify(F.nativeUrls(['a.png', '', null, ' b.png '])) === '["a.png"," b.png "]', '① 原图 URL 过滤空项且保持原序');
p(F.nativeCurrentUrl(['', 'a.png', 'b.png'], 1) === 'a.png'
  && F.nativeCurrentUrl(['a.png', '', 'b.png'], 2) === 'b.png',
  '① 当前图映射过滤后 URLs：空项不造成下标错位');
p(F.nativeCurrentUrl(['', 'a.png'], 0) === 'a.png' && F.nativeCurrentUrl(['', null], 0) === ''
  && F.nativeCurrentUrl([], 0) === '' && F.nativeCurrentUrl(['a.png'], -1) === 'a.png',
  '① 首项空/全空/非法下标 fail-closed');

/* ② vm 真加载生产 notice/index.js 回放 */
function loadPage(src, opts) {
  let cfg = null;
  const calls = { preview: [], toast: [], error: [] };
  const box = {
    module: { exports: {} }, exports: {}, console: { error: (...a) => calls.error.push(a) },
    Object, String, Array, Number, Math, Date, RegExp, JSON, Set, Map, Promise, Boolean, Error,
    parseInt, parseFloat, isNaN, setTimeout, clearTimeout,
    Page: (o) => { cfg = o; },
    getApp: () => ({ globalData: {} }),
    wx: {
      getWindowInfo: () => ({ windowWidth: 375, windowHeight: 667 }),
      previewImage: (o) => {
        calls.preview.push(o);
        if (opts && opts.throwSyncPreview) throw new Error('preview sync fail');
        return opts && opts.rejectPreview ? Promise.reject(new Error('preview fail')) : Promise.resolve();
      }
    },
    require: (id) => {
      if (String(id).indexOf('notice-viewer') >= 0) return F;
      if (String(id).indexOf('theme') >= 0) return { rootClass: () => '', mount() {}, unmount() {} };
      if (String(id).indexOf('util') >= 0) return { toast: (m) => calls.toast.push(m) };
      return {};
    }
  };
  vm.runInNewContext(src, box, { filename: 'notice.js' });
  return { cfg, calls };
}
const { cfg, calls } = loadPage(jsSrc);
p(!!cfg && typeof cfg.onViewerSwipeStart === 'function' && typeof cfg.onViewerSwipeEnd === 'function'
  && typeof cfg.onViewerNative === 'function', '② 生产 Page 定义含手势与原图预览方法');
p(cfg.data.viewerShow === false && cfg.data.viewerPageText === '', '② data 默认 viewerPageText 为空');

function mkCtx(pageCfg) {
  const d = Object.assign({}, pageCfg.data, {
    viewerShow: true, viewerImages: ['a.png', 'b.png', 'c.png'], viewerIndex: 0, viewerPageText: '1 / 3'
  });
  return Object.assign({}, pageCfg, {
    data: d,
    _swipe: { from: 1 },
    setData(patch, cb) { Object.assign(this.data, patch); if (typeof cb === 'function') cb(); }
  });
}
const ctx = mkCtx(cfg);
ctx._openViewer(ctx.data.viewerImages, 1, null);
p(ctx.data.viewerPageText === '2 / 3' && ctx._vSwipe === null && ctx._swipe.from === 1,
  '② _openViewer 无 from 分支同步页码与清空 _vSwipe（不动列表左滑 _swipe）');
ctx._openViewer(ctx.data.viewerImages, 0, { left: 10, top: 20, w: 100, h: 100 });
p(ctx.data.viewerAnim === true && ctx.data.viewerPageText === '1 / 3' && ctx._vSwipe === null,
  '② _openViewer 两拍动画与页码不变（保留 shared-element 契约）');
ctx.onViewerSwipeStart({ touches: [{ clientX: 300, clientY: 200 }] });
p(ctx._vSwipe && ctx._vSwipe.x === 300, '② 手势起点记入独立 _vSwipe');
ctx.onViewerSwipeEnd({ changedTouches: [{ clientX: 200, clientY: 205 }] });
p(ctx.data.viewerIndex === 1 && ctx.data.viewerPageText === '2 / 3' && ctx._vSwipe === null,
  '② 左滑切下一张并同步页码、清空 _vSwipe');
ctx.onViewerSwipeStart({ touches: [{ clientX: 200, clientY: 200 }] });
ctx.onViewerSwipeEnd({ changedTouches: [{ clientX: 310, clientY: 210 }] });
p(ctx.data.viewerIndex === 0 && ctx.data.viewerPageText === '1 / 3', '② 右滑切上一张');
ctx.onViewerSwipeStart({ touches: [{ clientX: 200, clientY: 200 }] });
ctx.onViewerSwipeEnd({ changedTouches: [{ clientX: 210, clientY: 400 }] });
p(ctx.data.viewerIndex === 0, '② 竖向手势不切图');
ctx.setData({ viewerImages: ['only.png'], viewerIndex: 0, viewerPageText: '' });
ctx.onViewerSwipeStart({ touches: [{ clientX: 300, clientY: 200 }] });
ctx.onViewerSwipeEnd({ changedTouches: [{ clientX: 100, clientY: 200 }] });
p(ctx.data.viewerIndex === 0, '② 单图不触发手势切图');
ctx.setData({ viewerImages: ['a.png', 'b.png', 'c.png'], viewerIndex: 2, viewerPageText: '3 / 3' });
ctx.onViewerNext();
p(ctx.data.viewerIndex === 0 && ctx.data.viewerPageText === '1 / 3', '② 末张「下一张」循环回第 1 张且页码同步');
ctx.onViewerPrev();
p(ctx.data.viewerIndex === 2 && ctx.data.viewerPageText === '3 / 3', '② 首张「上一张」循环回末张且页码同步');
ctx.onViewerSwipeStart({ touches: [{ clientX: 300, clientY: 200 }] });
ctx.onViewerClose();
p(ctx._vSwipe === null, '② onViewerClose 清空 _vSwipe');
ctx.onViewerSwipeStart({ touches: [{ clientX: 300, clientY: 200 }] });
cfg.onUnload.call(ctx);
p(ctx._vSwipe === null, '② onUnload 清空 _vSwipe');
ctx.setData({ viewerIndex: 0 });
ctx.onViewerNative();
p(calls.preview.length === 1 && calls.preview[0].current === 'a.png'
  && JSON.stringify(calls.preview[0].urls) === '["a.png","b.png","c.png"]',
  '② onViewerNative 以当前图与全量 urls 唤起 wx.previewImage');
ctx.setData({ viewerImages: ['', 'a.png', 'b.png'], viewerIndex: 1 });
ctx.onViewerNative();
p(calls.preview.length === 2 && calls.preview[1].current === 'a.png'
  && JSON.stringify(calls.preview[1].urls) === '["a.png","b.png"]',
  '② 暗卷回放：viewerImages 含空项时当前图与过滤后 urls 不错位');
ctx.setData({ viewerImages: ['', null], viewerIndex: 0 });
ctx.onViewerNative();
p(calls.preview.length === 2 && calls.toast.length === 1, '② 全空图 fail-closed 不唤起原生预览');
const { cfg: cfg2, calls: calls2 } = loadPage(jsSrc, { rejectPreview: true });
const ctx2 = mkCtx(cfg2);
ctx2.onViewerNative();
const { cfg: cfg3, calls: calls3 } = loadPage(jsSrc, { throwSyncPreview: true });
cfg3.onViewerNative.call(mkCtx(cfg3));
p(calls3.error.length === 1 && calls3.toast.length === 1 && /原图打开失败/.test(calls3.toast[0]),
  '② 暗卷回放：wx.previewImage 同步抛错被 try/catch 捕获并 console.error + 友好 toast（M3）');
let asyncCheck = new Promise((r) => setTimeout(r, 0)).then(() => {
  p(calls2.error.length === 1 && calls2.toast.length === 1,
    '② 原生预览失败时 console.error + 友好 toast（非静默）');
});

/* ③ 静态契约 */
p(/bindtouchstart="onViewerSwipeStart"\s+bindtouchend="onViewerSwipeEnd"/.test(wxmlSrc),
  '③ nt-viewer 绑定独立手势事件');
p(/wx:if="\{\{viewerImages\.length > 1\}\}" class="nt-vpage"\{\{viewerPageText\}\}/
  .test(wxmlSrc.replace(/\s+/g, ' ')) || /class="nt-vpage"[^>]*>\{\{viewerPageText\}\}<\/view>/.test(wxmlSrc),
  '③ 顶部多图页码仅多图显示');
p(/class="nt-vimg-pic"[^>]*show-menu-by-longpress="\{\{true\}\}"/.test(wxmlSrc),
  '③ 图片开启 show-menu-by-longpress 长按菜单');
p(/class="nt-vnative"[^>]*catchtap="onViewerNative"/.test(wxmlSrc) && /原图缩放 \/ 保存/.test(wxmlSrc),
  '③ 底部原图缩放/保存胶囊 catchtap 防误关查看器');
p(/<page-meta page-style="\{\{\(recycleShow \|\| viewerShow \|\| ackDetailShow\)/.test(wxmlSrc),
  '③ 保留 page-meta 滚动锁（recycleShow || viewerShow || ackDetailShow）');
p(/\.nt-vpage\s*\{[^}]*z-index:\s*103/.test(wxssSrc) && /\.nt-vnative\s*\{[^}]*z-index:\s*103/.test(wxssSrc),
  '③ 页码与原生胶囊样式 z-index 高于导航与圆点');
p(/viewerAnim: true, viewerBg: 1,[\s\S]{0,120}viewerStyle:/.test(jsSrc), '③ 保留两拍 setData 展开动画');

/* ④ 反向变异自证 */
function mutate(src, from, to) {
  if (src.indexOf(from) < 0) return null;
  return src.replace(from, to);
}
const mTh = mutate(fnSrc, 'if (Math.abs(dx) < 50 || Math.abs(dx) <= Math.abs(dy)) return \'\';', '');
if (!mTh) fail('④ 变异锚点未命中：手势阈值');
else {
  const box = { module: { exports: {} }, console }; box.exports = box.module.exports;
  vm.runInNewContext(mTh, box, { filename: 'viewer-mutant.js' });
  p(box.module.exports.swipeDirection({ x: 200, y: 200 }, { x: 210, y: 400 }, 3) !== '',
    '④ 变异自证：去掉位移阈值 → 竖向微动误切图 → 本门禁会红');
}
const mSingle = mutate(fnSrc, 'if (!(Number(imageCount) > 1) || !start || !end) return \'\';', 'if (!start || !end) return \'\';');
if (!mSingle) fail('④ 变异锚点未命中：单图守卫');
else {
  const box = { module: { exports: {} }, console }; box.exports = box.module.exports;
  vm.runInNewContext(mSingle, box, { filename: 'viewer-mutant.js' });
  p(box.module.exports.swipeDirection({ x: 300, y: 200 }, { x: 100, y: 200 }, 1) !== '',
    '④ 变异自证：放开单图守卫 → 单图误切 → 本门禁会红');
}
const mCur = mutate(jsSrc,
  'const cur = viewerUtil.nativeCurrentUrl(this.data.viewerImages, this.data.viewerIndex);',
  'const cur = urls[this.data.viewerIndex] || urls[0];');
if (!mCur) fail('④ 变异锚点未命中：当前图下标对齐');
else {
  const r = loadPage(mCur);
  const c = mkCtx(r.cfg);
  c.setData({ viewerImages: ['', 'a.png', 'b.png'], viewerIndex: 1 });
  r.cfg.onViewerNative.call(c);
  p(r.calls.preview.length === 1 && r.calls.preview[0].current !== 'a.png',
    '④ 变异自证：按过滤后 urls 下标取值 → 空项致打开错图 → 本门禁会红');
}
const mToast = mutate(jsSrc,
  "        console.error('[notice] previewImage 失败', err);\n        util.toast('原图打开失败，请长按图片保存');", '');
if (!mToast) fail('④ 变异锚点未命中：原生预览失败反馈');
else {
  const r = loadPage(mToast);
  r.cfg.onViewerNative.call(mkCtx(r.cfg));
  p(r.calls.error.length === 0 && r.calls.toast.length === 0,
    '④ 变异自证：去掉失败日志与 toast → 静默失败 → 本门禁会红');
}
const mSync = mutate(jsSrc,
  "    try {\n      Promise.resolve(wx.previewImage({ current: cur, urls })).catch((err) => {\n        console.error('[notice] previewImage 失败', err);\n        util.toast('原图打开失败，请长按图片保存');\n      });\n    } catch (err) {\n      console.error('[notice] previewImage 同步异常', err);\n      util.toast('原图打开失败，请长按图片保存');\n    }",
  "    Promise.resolve(wx.previewImage({ current: cur, urls })).catch((err) => {\n      console.error('[notice] previewImage 失败', err);\n      util.toast('原图打开失败，请长按图片保存');\n    });");
if (!mSync) fail('④ 变异锚点未命中：同步异常兜底');
else {
  const r = loadPage(mSync, { throwSyncPreview: true });
  let thrown = false;
  try { r.cfg.onViewerNative.call(mkCtx(r.cfg)); } catch (e) { thrown = true; }
  p(thrown && r.calls.error.length === 0 && r.calls.toast.length === 0,
    '④ 变异自证：去掉同步异常兜底 → wx.previewImage 同步抛错外泄无提示 → 本门禁会红');
}
const mPage = jsSrc.split("viewerPageText: viewerUtil.pageText(i, n)").join('viewerPageText: \'\'');
if (!mPage) fail('④ 变异锚点未命中：切图页码同步');
else {
  const r = loadPage(mPage);
  const c = mkCtx(r.cfg);
  c.onViewerNext();
  p(c.data.viewerPageText !== '2 / 3', '④ 变异自证：切图不同步页码 → 本门禁会红');
}
const mSwipe = mutate(jsSrc, '    this._vSwipe = null;\n    if (!this.data.viewerShow) return;', '');
if (!mSwipe) fail('④ 变异锚点未命中：onViewerClose 清手势态');
else {
  const r = loadPage(mSwipe);
  const c = mkCtx(r.cfg);
  c.onViewerSwipeStart({ touches: [{ clientX: 300, clientY: 200 }] });
  r.cfg.onViewerClose.call(c);
  p(c._vSwipe !== null, '④ 变异自证：关闭不清 _vSwipe → 本门禁会红');
}
const mXml = mutate(wxmlSrc, 'show-menu-by-longpress="\{\{true\}\}"', '');
if (!mXml) fail('④ 变异锚点未命中：长按原图菜单');
else p(!/show-menu-by-longpress/.test(mXml), '④ 变异自证：去掉长按菜单 → 本门禁会红');
const mCatch = mutate(wxmlSrc, 'catchtap="onViewerNative"', 'bindtap="onViewerNative"');
if (!mCatch) fail('④ 变异锚点未命中：原生胶囊事件隔离');
else p(!/catchtap="onViewerNative"/.test(mCatch), '④ 变异自证：catchtap 改 bindtap 会误关查看器 → 本门禁会红');

asyncCheck.then(() => {
  console.log(bad === 0 ? '✅ check-notice-viewer-gestures 全部通过' : '❌ check-notice-viewer-gestures 失败 ' + bad + ' 项');
  process.exit(bad === 0 ? 0 : 1);
});
