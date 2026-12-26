#!/usr/bin/env node
/**
 * 门禁：我的申请状态筛选统计 + 审批已处理筛选汇总复制（2026-12-25 方案2）
 * 静态接线 + 纯函数确定性回放 + 页面方法回放 + 内存变异自证（M2/M5）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const VIEW_SRC = read('miniprogram/pkg-affairs/utils/leave-view-stats.js');
const PAGE_JS = read('miniprogram/pkg-affairs/leave/index.js');
const PAGE_WXML = read('miniprogram/pkg-affairs/leave/index.wxml');

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const check = (c, m) => { if (c) ok(m); else bad(m); };

function loadView(src) {
  const mod = { exports: {} };
  const sandbox = {
    module: mod, exports: mod.exports, console,
    require: (p) => require(path.join(ROOT, 'miniprogram/pkg-affairs/utils', p))
  };
  vm.runInNewContext(src, sandbox, { filename: 'leave-view-stats.js' });
  return mod.exports;
}
const view = loadView(VIEW_SRC);

function methodBody(src, name) {
  const m = new RegExp('(?:^|\\n)[ \\t]*' + name + '\\s*\\([^)]*\\)\\s*\\{').exec(src);
  if (!m) return '';
  const open = src.indexOf('{', m.index + m[0].length - 1);
  let d = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') d++;
    else if (src[i] === '}' && --d === 0) return src.slice(open + 1, i);
  }
  return '';
}
function loadPage(src, viewStub, wxObj, reqStub, apiStub) {
  let def = null;
  const sandbox = {
    module: { exports: {} },
    require: (p) => {
      if (p.indexOf('leave-view-stats') >= 0) return viewStub;
      if (p.indexOf('theme') >= 0) return { rootClass: () => '', mount() {}, unmount() {} };
      if (p.indexOf('utils/request') >= 0) return reqStub || {};
      if (p.indexOf('utils/api') >= 0) return apiStub || {};
      if (p.indexOf('utils/util') >= 0) return { toast() {} };
      if (p.indexOf('leave-range-check') >= 0) return require(path.join(ROOT, 'miniprogram/pkg-affairs/utils/leave-range-check'));
      return {};
    },
    Page: (o) => { def = o; },
    getApp: () => ({ globalData: {}, canApprove: () => false }),
    wx: wxObj || { showToast() {}, setClipboardData() {} },
    console
  };
  vm.runInNewContext(src, sandbox, { filename: 'leave.js' });
  return def;
}
const page = loadPage(PAGE_JS, view);
const mkCtx = (data) => ({
  data: Object.assign({}, data),
  setData(patch, cb) {
    Object.keys(patch).forEach((k) => {
      // 模拟小程序 setData 路径写回（myShown[i].swiping），不改 myList 真源
      const m = /^([a-zA-Z0-9_]+)\[(\d+)\]\.(\w+)$/.exec(k);
      if (m && Array.isArray(this.data[m[1]])) {
        const idx = Number(m[2]);
        const row = Object.assign({}, this.data[m[1]][idx]);
        row[m[3]] = patch[k];
        this.data[m[1]] = this.data[m[1]].slice();
        this.data[m[1]][idx] = row;
      } else this.data[k] = patch[k];
    });
    if (cb) cb();
  }
});

console.log('===== check-leave-view-stats：我的申请筛选统计与已处理汇总复制 =====');

/* ① 静态接线 */
check(/const leaveView = require\('\.\.\/utils\/leave-view-stats'\);/.test(PAGE_JS), '页面接入 leave-view-stats 单一真源');
check(/myFilter: 'ALL'/.test(PAGE_JS) && /myShown: \[\]/.test(PAGE_JS)
  && /reviewStats:/.test(PAGE_JS), 'data 含筛选/展示/统计派生字段');
check(/catchtap="onMyFilter"/.test(PAGE_WXML) && /wx:for="\{\{myShown\}\}"/.test(PAGE_WXML)
  && /\{\{mySummary\.summaryText\}\}/.test(PAGE_WXML), '我的申请汇总条/四态胶囊/myShown 接线');
check(/catchtap="onCopyReviewSummary"/.test(PAGE_WXML)
  && /\{\{reviewStats\.summaryText\}\}/.test(PAGE_WXML), '已处理统计行与复制汇总接线');
check(/item\.status !== 'APPROVED'/.test(PAGE_WXML) && (PAGE_WXML.match(/lv-days-inline/g) || []).length >= 3,
  'APPROVED 禁左滑契约与三处跨天短标在位');
check(/this\.data\.myShown \|\| \[\]/.test(methodBody(PAGE_JS, 'onSwipeStart'))
  && /myShown\[/.test(methodBody(PAGE_JS, 'onSwipeMove'))
  && /myShown\[/.test(methodBody(PAGE_JS, 'onSwipeEnd')), '左滑手势全程按 myShown 索引定位');
check(!/AI|智能|模型/.test(PAGE_WXML + PAGE_JS), '界面文案零技术字眼');

/* ② 纯函数回放 */
const list = [
  { leaveId: 1, name: '张三', status: 'APPROVED', startDate: '2026-12-15', endDate: '2026-12-17', reasonText: '病假' },
  { leaveId: 2, name: '李四', status: 'PENDING', startDate: '2026-12-18', endDate: '2026-12-18', reasonText: '事假' },
  { leaveId: 3, name: '王五13812345678', status: 'REJECTED', startDate: '2026-12-19', endDate: '2026-12-20', reasonText: '公假' },
  { leaveId: 4, name: '赵六', status: 'CANCELLED', startDate: '2026-12-21', endDate: '2026-12-21', reasonText: '其他' }
];
const snapshot = JSON.stringify(list);
check(view.filterMyList(list, 'ALL').length === 4 && view.filterMyList(list, 'PENDING').length === 1
  && view.filterMyList(list, 'APPROVED').length === 1 && view.filterMyList(list, 'CLOSED').length === 2,
  '四态筛选派生正确');
const mySum = view.mySummaryOf(list);
check(mySum.approvedCount === 1 && mySum.approvedDays === 3 && mySum.pendingCount === 1
  && mySum.summaryText === '已通过 1 次 · 共 3 天 · 待审批 1 条', '个人汇总条含首尾自然天数与待审批数');
const rSum = view.reviewStatsOf(list);
check(rSum.total === 4 && rSum.approved === 1 && rSum.rejected === 1 && rSum.days === 3
  && rSum.summaryText === '共 4 条 · 已通过 1 · 未通过 1 · 共 3 天', '已处理统计行与筛选数组同源');
const copy = view.reviewCopyText(list);
check(copy.indexOf(rSum.summaryText) >= 0 && copy.indexOf('13812345678') < 0
  && copy.indexOf('13****78') >= 0 && copy.indexOf('王五') >= 0, '复制汇总含统计行且 6+ 位数字打码');
check(view.reviewCopyText([]) === '', '0 条返回空串不复制空壳');
check(JSON.stringify(list) === snapshot, '全部纯函数入参零污染');

/* ②b 左滑写脏隔离回放（真实微信 setData 路径写原地改共享元素对象，M5） */
const dirtySrc = [
  Object.assign({ leaveId: 11, status: 'PENDING', offset: 0, swiping: false }, list[1]),
  Object.assign({ leaveId: 12, status: 'APPROVED', offset: 0, swiping: false }, list[0])
];
const dirtySnap = JSON.stringify(dirtySrc);
const shown0 = view.filterMyList(dirtySrc, 'ALL');
check(shown0.length === 2 && shown0[0] !== dirtySrc[0] && shown0[0].offset === 0
  && shown0[0].swiping === false, 'filterMyList 克隆展示行并强制复位 offset/swiping');
shown0[0].offset = -88;
shown0[0].swiping = true;
check(JSON.stringify(dirtySrc) === dirtySnap && view.filterMyList(dirtySrc, 'ALL')[0].offset === 0,
  '写脏 myShown 不污染 myList 真源，切筛选重派生滑开态恒为 0');

/* ③ 页面方法回放 */
const c1 = mkCtx({ myFilter: 'ALL', myShown: list.slice(), myList: list.slice() });
c1._openId = 7;
c1._swipe = { id: 2, index: 1, startX: 100, startY: 10, startOffset: 0 };
page.onMyFilter.call(c1, { currentTarget: { dataset: { filter: 'CLOSED' } } });
check(c1.data.myFilter === 'CLOSED' && c1.data.myShown.length === 2 && c1._openId === null
  && c1._swipe === null && c1.data.myList.length === 4, '切筛选派生 myShown、复位滑开态与在途手势且不动 myList');

const c2 = mkCtx({ tab: 'apply', myFilter: 'CLOSED', myShown: list.slice(2), myList: list.slice() });
c2._openId = 3;
c2._swipe = { id: 3, index: 0, startX: 100, startY: 10, startOffset: 0 };
page.onTabChange.call(c2, { detail: { key: 'approve' } });
check(c2.data.tab === 'approve' && c2.data.myFilter === 'ALL' && c2.data.myShown.length === 4
  && c2._openId === null && c2._swipe === null, '切 tab 复位我的申请筛选、滑开态与在途手势');

const c3 = mkCtx({ myShown: list.map((x) => Object.assign({}, x)), myList: list.slice() });
page.onSwipeStart.call(c3, { touches: [{ clientX: 100, clientY: 10 }], currentTarget: { dataset: { id: 2, index: 1 } } });
check(c3._swipe && c3._swipe.id === 2 && c3.data.myShown[1].swiping === true
  && c3.data.myList[1].swiping === undefined, '筛选态左滑按 myShown 索引定位不污染 myList');
c3._swipe = null;
page.onSwipeStart.call(c3, { touches: [{ clientX: 100, clientY: 10 }], currentTarget: { dataset: { id: 1, index: 0 } } });
check(!c3._swipe, 'APPROVED 记录禁左滑');

let clip = '', toast = '';
const stubWx = { showToast(o) { toast = o && o.title ? o.title : ''; }, setClipboardData(o) { clip = o && o.data ? o.data : ''; } };
const pageCopy = loadPage(PAGE_JS, view, stubWx);
pageCopy.onCopyReviewSummary.call(mkCtx({ reviewShown: [] }));
check(toast === '当前没有可复制的记录' && clip === '', '空筛选复制汇总提示不复制空壳');
pageCopy.onCopyReviewSummary.call(mkCtx({ reviewShown: list }));
check(clip === view.reviewCopyText(list), '复制汇总与屏幕统计严格同源');

const imgList = [
  { leaveId: 21, status: 'PENDING', name: '甲', hasImage: true, image: 'cloud://a', imgUrl: '' },
  { leaveId: 22, status: 'APPROVED', name: '乙', hasImage: false, image: '', imgUrl: '' }
];
const thenable = { then(fn) { fn({ 'cloud://a': 'https://tmp/a' }); return thenable; }, catch() {} };
const reqStub = { getTempFileURL: () => thenable };
const mkPageCtx = (data) => {
  const c = mkCtx(data);
  c._refreshMyView = () => { page._refreshMyView.call(c); };
  c._refreshImages = (n) => { page._refreshImages.call(c, n); };
  c._decorate = (x) => { return page._decorate.call(c, x); };
  return c;
};
const c4 = mkPageCtx({ myFilter: 'PENDING', myList: imgList, myShown: view.filterMyList(imgList, 'PENDING'), _imgUrlCache: {} });
loadPage(PAGE_JS, view, null, reqStub)._refreshImages.call(c4, 'myList');
check(c4.data.myList[0].imgUrl === 'https://tmp/a' && c4.data.myShown[0].imgUrl === 'https://tmp/a'
  && c4.data.myFilter === 'PENDING', 'myList 换链同步重派生 myShown 且保留当前筛选');

const apiThenable = { then(fn) { fn({ list: [list[0], list[1]] }); return apiThenable; }, catch() {} };
const c5 = mkPageCtx({ myFilter: 'CLOSED', myList: [], myShown: [], loading: false, _imgUrlCache: {} });
c5._recalcRange = () => {};
loadPage(PAGE_JS, view, null, reqStub, { leaveMyList: () => apiThenable })._loadMy.call(c5);
check(c5.data.myFilter === 'ALL' && c5.data.myShown.length === 2 && c5._openId === null,
  '_loadMy 重载复位 myFilter 为 ALL 并复位滑开态');

/* ③b 异步换链期间审/删卡不回流 + _doApprove 同步计数与分段文字 + 复位清在途手势（M3/M5） */
const changeList = [
  { leaveId: 1, status: 'PENDING', name: '甲', hasImage: true, image: 'cloud://a', imgUrl: '' },
  { leaveId: 2, status: 'PENDING', name: '乙', hasImage: false, image: '', imgUrl: '' }
];
function runApproveDuringImg(src) {
  let resolveImg = null;
  const req = { getTempFileURL: () => {
    const o = { then(fn) { resolveImg = fn; return o; }, catch() { return o; } };
    return o;
  } };
  const api = { leaveApprove: () => ({ then(fn) { fn({}); return { catch() {} }; }, catch() {} }) };
  const d = loadPage(src, view, null, req, api);
  const x = mkPageCtx({ pendingList: changeList.slice(), pendingCount: 2, busyId: 0, canApprove: true,
    segOpts: [{ key: 'approve', text: '审批 2' }], _imgUrlCache: {} });
  x._syncSegText = function (n) { d._syncSegText.call(this, n); };
  x._loadPending = () => {};
  x._loadReviewed = () => {};
  x._applyReviewFilter = () => {};
  d._refreshImages.call(x, 'pendingList');
  d._doApprove.call(x, 1, true);
  return { x, flush: () => resolveImg && resolveImg({ 'cloud://a': 'https://tmp/a' }) };
}
const apr = runApproveDuringImg(PAGE_JS);
check(apr.x.data.pendingList.length === 1 && apr.x.data.pendingList[0].leaveId === 2
  && apr.x.data.pendingCount === 1 && apr.x.data.segOpts[0].text === '审批 1',
  '_doApprove 即时移卡同步 pendingCount 与顶部分段待批数');
apr.flush();
check(apr.x.data.pendingList.length === 1 && apr.x.data.pendingList[0].leaveId === 2
  && apr.x.data.pendingCount === 1, '换链期间已审卡片不回流（apply 读最新列表而非旧快照）');

// myList 换链途中删除卡片，回包不得把已删卡片带回 myList / myShown
let resolveMyImg = null;
const myReq = { getTempFileURL: () => {
  const o = { then(fn) { resolveMyImg = fn; return o; }, catch() { return o; } };
  return o;
} };
const cMy = mkPageCtx({ myFilter: 'ALL', myList: changeList.slice(),
  myShown: view.filterMyList(changeList, 'ALL'), _imgUrlCache: {} });
loadPage(PAGE_JS, view, null, myReq)._refreshImages.call(cMy, 'myList');
cMy.data.myList = [changeList[1]];
cMy.data.myShown = view.filterMyList([changeList[1]], 'ALL');
resolveMyImg({ 'cloud://a': 'https://tmp/a' });
check(cMy.data.myList.length === 1 && cMy.data.myList[0].leaveId === 2
  && cMy.data.myShown.length === 1 && cMy.data.myShown[0].leaveId === 2,
  'myList 换链期间删卡后回包不回流到 myList 与 myShown');

const cView = mkCtx({ myFilter: 'ALL', myList: list.slice(), myShown: list.slice() });
cView._swipe = { id: 1, index: 0, startX: 100, startY: 10, startOffset: 0 };
page._refreshMyView.call(cView);
check(cView._swipe === null && cView._openId === null, '_refreshMyView 复位清在途左滑手势');

/* ④ 变异自证 */
function mutate(name, patched, judge) {
  if (judge(patched)) ok('变异被抓：' + name);
  else bad('变异「' + name + '」漏放（假绿）');
}
mutate('个人汇总天数不含首尾',
  VIEW_SRC.replace('approvedDays += daysOf(x);', 'approvedDays += Math.max(0, daysOf(x) - 1);'),
  (v) => loadView(v).mySummaryOf(list).approvedDays !== 3);
mutate('复制汇总不打码长数字',
  VIEW_SRC.replace('const name = leaveCopy.maskLongDigits(String(x.name || \'\').trim());', "const name = String(x.name || '').trim();"),
  (v) => loadView(v).reviewCopyText(list).indexOf('13812345678') >= 0);
mutate('切筛选不复位滑开态',
  PAGE_JS.replace("this._openId = null;\n    this.setData({ myFilter: key, myShown:", "this.setData({ myFilter: key, myShown:"),
  (v) => !/this\._openId = null;\n    this\.setData\(\{ myFilter: key/.test(v));
mutate('左滑改用 myList 索引（筛选态串行）',
  PAGE_JS.replace("const item = (this.data.myShown || [])[index];", "const item = (this.data.myList || [])[index];"),
  (v) => !/const item = \(this\.data\.myShown \|\| \[\]\)\[index\];/.test(v));
mutate('复制当前汇总改冒泡',
  PAGE_WXML.replace('catchtap="onCopyReviewSummary"', 'bindtap="onCopyReviewSummary"'),
  (v) => !/catchtap="onCopyReviewSummary"/.test(v));
mutate('我的申请列表改回 myList 真源',
  PAGE_WXML.replace('wx:for="{{myShown}}"', 'wx:for="{{myList}}"'),
  (v) => !/wx:for="\{\{myShown\}\}"/.test(v));
mutate('filterMyList 返回真源引用（共享对象写脏）',
  VIEW_SRC.replace('return shown.filter(Boolean).map(cleanRow);', 'return shown.filter(Boolean);'),
  (v) => {
    const u = loadView(v);
    const src = [{ leaveId: 1, status: 'PENDING', offset: 0 }];
    return u.filterMyList(src, 'ALL')[0] === src[0];
  });
mutate('filterMyList 不复位滑开态',
  VIEW_SRC.replace('return Object.assign({}, x, { offset: 0, swiping: false });', 'return Object.assign({}, x);'),
  (v) => loadView(v).filterMyList([{ leaveId: 1, status: 'PENDING', offset: -88, swiping: true }], 'ALL')[0].offset === -88);
mutate('myList 换链不同步 myShown',
  PAGE_JS.replace("if (listName === 'myList') this._refreshMyView();", ''),
  (v) => {
    const c = mkPageCtx({ myFilter: 'PENDING', myList: imgList, myShown: view.filterMyList(imgList, 'PENDING'), _imgUrlCache: {} });
    loadPage(v, view, null, reqStub)._refreshImages.call(c, 'myList');
    return c.data.myShown[0].imgUrl !== 'https://tmp/a';
  });
mutate('_loadMy 重载不复位 myFilter',
  PAGE_JS.replace("this.setData({ myList: list, loading: false, myFilter: 'ALL' });", 'this.setData({ myList: list, loading: false });'),
  (v) => {
    const c = mkPageCtx({ myFilter: 'CLOSED', myList: [], myShown: [], loading: false, _imgUrlCache: {} });
    c._recalcRange = () => {};
    loadPage(v, view, null, reqStub, { leaveMyList: () => apiThenable })._loadMy.call(c);
    return c.data.myFilter !== 'ALL';
  });
mutate('_refreshImages apply 用旧快照覆写（已审卡片回流）',
  PAGE_JS.replace('const cur = this.data[listName] || [];', 'const cur = list;'),
  (v) => {
    const r = runApproveDuringImg(v);
    r.flush();
    return r.x.data.pendingList.length === 2;
  });
mutate('_doApprove 即时移卡不同步 pendingCount',
  PAGE_JS.replace('this.setData({ busyId: 0, pendingList: nextPending, pendingCount: nextPending.length });',
    'this.setData({ busyId: 0, pendingList: nextPending });'),
  (v) => runApproveDuringImg(v).x.data.pendingCount === 2);
mutate('_doApprove 即时移卡不同步分段待批数',
  PAGE_JS.replace('        this._syncSegText(nextPending.length);\n', ''),
  (v) => runApproveDuringImg(v).x.data.segOpts[0].text === '审批 2');
mutate('onMyFilter 复位不清在途手势',
  PAGE_JS.replace("if (key === this.data.myFilter) return;\n    this._swipe = null;", 'if (key === this.data.myFilter) return;'),
  (v) => {
    const d = loadPage(v, view);
    const x = mkCtx({ myFilter: 'ALL', myShown: list.slice(), myList: list.slice() });
    x._swipe = { id: 2, index: 1 };
    d.onMyFilter.call(x, { currentTarget: { dataset: { filter: 'CLOSED' } } });
    return x._swipe !== null;
  });
mutate('onTabChange 复位不清在途手势',
  PAGE_JS.replace("    this._swipe = null;\n    this._openId = null;\n    this.setData({ tab: key", "    this._openId = null;\n    this.setData({ tab: key"),
  (v) => {
    const d = loadPage(v, view);
    const x = mkCtx({ tab: 'apply', myFilter: 'CLOSED', myShown: list.slice(2), myList: list.slice() });
    x._swipe = { id: 3, index: 0 };
    d.onTabChange.call(x, { detail: { key: 'approve' } });
    return x._swipe !== null;
  });
mutate('_refreshMyView 复位不清在途手势',
  PAGE_JS.replace('    this._swipe = null;\n    this._openId = null;\n    const myList = this.data.myList || [];', '    this._openId = null;\n    const myList = this.data.myList || [];'),
  (v) => {
    const d = loadPage(v, view);
    const x = mkCtx({ myFilter: 'ALL', myList: list.slice(), myShown: list.slice() });
    x._swipe = { id: 1, index: 0 };
    d._refreshMyView.call(x);
    return x._swipe !== null;
  });

if (failed) { console.log('[FAIL] 请假筛选统计门禁未通过：' + failed + ' 项'); process.exit(1); }
console.log('[PASS] 请假筛选统计门禁 静态 + 纯函数回放 + 页面回放 + 16 组变异自证 全部通过');
