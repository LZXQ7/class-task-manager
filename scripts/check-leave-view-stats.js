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
      if (p.indexOf('member-search') >= 0) return { matchName: (n, k) => String(n || '').indexOf(String(k || '')) >= 0 };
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
  },
  _refreshPendingView() {},
  _applyReviewFilter() {},
  _refreshReviewStats() { this.data.reviewStats = view.reviewStatsOf(this.data.reviewShown || []); }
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

/* ③c 2026-12-28 方案2：待审批冲突置顶快筛 + 冲突报备复制（纯函数 + 页面回放） */
const pending = [
  { leaveId: 1, name: '无冲突甲13812345678', className: '示例班级A', startDate: '2026-12-28', endDate: '2026-12-28', periodsText: '全天', status: 'PENDING', conflicts: { count: 0, items: [], summary: '' } },
  { leaveId: 2, name: '冲突乙', className: '示例班级A', startDate: '2026-12-28', endDate: '2026-12-29', periodsText: '上午', status: 'PENDING', conflicts: { count: 2, items: [{ date: '2026-12-28', kind: 'duty', text: '12-28 值日' }, { date: '2026-12-29', kind: 'speech', text: '12-29 演讲' }], summary: '12-28 值日；12-29 演讲' } },
  { leaveId: 3, name: '冲突丙', className: '2604班', startDate: '2026-12-30', endDate: '2026-12-30', periodsText: '全天', status: 'PENDING', conflicts: { count: 1, items: [{ date: '2026-12-30', kind: 'duty', text: '12-30 值日' }], summary: '12-30 值日' } }
];
const pendingSnap = JSON.stringify(pending);
console.log('  -- 方案2：待审批冲突快筛 --');
check(view.pendingSummaryOf(pending).summaryText === '共 3 条待审 · 含 2 条排班冲突',
  '待审批摘要含总条数与冲突条数');
check(JSON.stringify(view.pendingClassOptions(pending)) === '["ALL","示例班级A","2604班"]'
  && view.pendingClassOptions(pending.slice(0, 1)).length === 0,
  '仅 ≥2 个不同 className 时生成按班快筛项');
check(view.derivePendingShown(pending, { onlyConflict: false, classFilter: 'ALL' }).map((x) => x.leaveId).join(',') === '2,3,1',
  '冲突置顶且组内保持原顺序（稳定排序）');
check(view.derivePendingShown(pending, { onlyConflict: true, classFilter: 'ALL' }).map((x) => x.leaveId).join(',') === '2,3',
  '仅看冲突过滤掉无冲突待批');
check(view.derivePendingShown(pending, { onlyConflict: false, classFilter: '示例班级A' }).map((x) => x.leaveId).join(',') === '2,1',
  '按班快筛与冲突置顶可叠加');
const rep = view.conflictReportText(pending[1]);
check(rep.indexOf('【排班冲突报备】') >= 0 && rep.indexOf('冲突乙') >= 0
  && rep.indexOf('12-28 值日') >= 0 && rep.indexOf('12-29 演讲') >= 0
  && rep.indexOf('13812345678') < 0 && rep.indexOf('上午') >= 0
  && rep.indexOf('冲突场次') >= 0,
  '冲突报备含姓名/日期时段/冲突场次且脱敏长数字');
check(view.conflictReportText(pending[0]) === '' && view.conflictReportText(null) === '',
  '无冲突条目不生成报备文本');
check(JSON.stringify(pending) === pendingSnap, '方案2 纯函数入参零污染');

const pCtx = mkCtx({ pendingList: pending, pendingShown: [], pendingSummary: { total: 0, conflicts: 0, summaryText: '' },
  pendingOnlyConflict: false, pendingClass: 'ALL', pendingClassOpts: [], subTab: 'pending' });
pCtx._refreshPendingView = function () { page._refreshPendingView.call(this); };
pCtx._refreshPendingView();
check(pCtx.data.pendingShown.map((x) => x.leaveId).join(',') === '2,3,1'
  && pCtx.data.pendingSummary.conflicts === 2 && pCtx.data.pendingClassOpts.length === 3,
  '_refreshPendingView 派生冲突置顶展示与摘要/按班选项');
const evOnly = (only) => ({ currentTarget: { dataset: { only: only } } });
page.onPendingOnlyConflict.call(pCtx, evOnly('1'));
check(pCtx.data.pendingOnlyConflict === true && pCtx.data.pendingShown.length === 2,
  'onPendingOnlyConflict 点「仅看冲突」置 true 派生 2 条冲突');
page.onPendingOnlyConflict.call(pCtx, evOnly('1'));
check(pCtx.data.pendingOnlyConflict === true && pCtx.data.pendingShown.length === 2,
  'onPendingOnlyConflict 重复点「仅看冲突」幂等恒 true');
page.onPendingOnlyConflict.call(pCtx, evOnly('0'));
check(pCtx.data.pendingOnlyConflict === false && pCtx.data.pendingShown.length === 3,
  'onPendingOnlyConflict 点「冲突置顶」恒置 false（不误翻转进仅看冲突）');
page.onPendingOnlyConflict.call(pCtx, evOnly('0'));
check(pCtx.data.pendingOnlyConflict === false && pCtx.data.pendingShown.length === 3,
  'onPendingOnlyConflict 默认态重复点「冲突置顶」幂等恒 false');
page.onPendingOnlyConflict.call(pCtx, evOnly('1'));
check(pCtx.data.pendingOnlyConflict === true && pCtx.data.pendingShown.length === 2,
  'onPendingOnlyConflict 再点「仅看冲突」可显式切回（幂等契约）');
// 批完最后一条冲突假条：冲突归零自动退出仅看冲突，不空屏死锁（M5）
pCtx.data.pendingList = [pending[0]];
pCtx._refreshPendingView();
check(pCtx.data.pendingOnlyConflict === false && pCtx.data.pendingShown.length === 1
  && pCtx.data.pendingShown[0].leaveId === 1 && pCtx.data.pendingClassOpts.length === 0
  && pCtx.data.pendingClass === 'ALL',
  '冲突归零自动退出仅看冲突 + 按班选项回落 ALL + 剩余待批回显（防空态死锁）');
const pCtx2 = mkCtx({ pendingClass: 'ALL', pendingClassOpts: ['ALL', '示例班级A', '2604班'],
  pendingOnlyConflict: false, pendingList: pending, pendingShown: [], pendingSummary: {} });
pCtx2._refreshPendingView = function () { page._refreshPendingView.call(this); };
page.onPendingClass.call(pCtx2, { currentTarget: { dataset: { cls: '2604班' } } });
check(pCtx2.data.pendingClass === '2604班' && pCtx2.data.pendingShown.map((x) => x.leaveId).join(',') === '3',
  'onPendingClass 按班快筛派生展示');
const pCtx3 = mkCtx({ tab: 'approve', myFilter: 'ALL', myList: [], myShown: [], pendingList: pending,
  pendingOnlyConflict: true, pendingClass: '2604班' });
pCtx3._refreshPendingView = function () { page._refreshPendingView.call(this); };
page.onTabChange.call(pCtx3, { detail: { key: 'apply' } });
check(pCtx3.data.pendingOnlyConflict === false && pCtx3.data.pendingClass === 'ALL'
  && pCtx3.data.pendingShown.map((x) => x.leaveId).join(',') === '2,3,1',
  '切 tab 复位冲突与按班快筛并同源重派生');
const pCtx4 = mkCtx({ pendingList: pending, pendingOnlyConflict: false, pendingClass: 'ALL', subTab: 'pending' });
pCtx4._refreshPendingView = function () { page._refreshPendingView.call(this); };
page.onSubTab.call(pCtx4, { currentTarget: { dataset: { sub: 'reviewed' } } });
check(pCtx4.data.subTab === 'reviewed' && pCtx4.data.pendingOnlyConflict === false
  && pCtx4.data.pendingClass === 'ALL', '切 subTab 复位冲突快筛');
clip = ''; toast = '';
pageCopy.onCopyConflictReport.call(mkCtx({ pendingShown: pending }), { currentTarget: { dataset: { id: 2 } } });
check(clip === rep, '复制冲突报备与屏幕冲突项严格同源');
clip = ''; toast = '';
pageCopy.onCopyConflictReport.call(mkCtx({ pendingShown: pending }), { currentTarget: { dataset: { id: 1 } } });
check(clip === '' && toast === '当前没有可复制的冲突信息', '无冲突条目复制报备有提示不复制空壳');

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

/* ④b 2026-12-28 方案2 静态契约 + 变异自证（既有断言只增不减） */
check(/pendingShown: \[\]/.test(PAGE_JS) && /_refreshPendingView\(\)/.test(PAGE_JS)
  && /onPendingOnlyConflict\(e\)/.test(PAGE_JS) && /onPendingClass\(e\)/.test(PAGE_JS)
  && /onCopyConflictReport\(e\)/.test(PAGE_JS), '页面接入待审批冲突快筛与报备复制方法');
check(/wx:for="\{\{pendingShown\}\}"/.test(PAGE_WXML)
  && /catchtap="onPendingOnlyConflict"/.test(PAGE_WXML)
  && /catchtap="onPendingClass"/.test(PAGE_WXML)
  && /catchtap="onCopyConflictReport"/.test(PAGE_WXML)
  && /\{\{pendingSummary\.summaryText\}\}/.test(PAGE_WXML), 'WXML 待审批展示副本/摘要/快筛/报备复制接线');
check((PAGE_WXML.match(/data-only="[01]"[^>]*catchtap="onPendingOnlyConflict"/g) || []).length === 2
  && /data-only="0"[^>]*>冲突置顶</.test(PAGE_WXML)
  && /data-only="1"[^>]*>仅看冲突/.test(PAGE_WXML),
  '2026-12-28 rework-1：冲突置顶/仅看冲突双胶囊显式传目标态 data-only=0/1');
check(/String\(ds\.only\) === '1'/.test(methodBody(PAGE_JS, 'onPendingOnlyConflict'))
  && /pendingOnlyConflict: only/.test(methodBody(PAGE_JS, 'onPendingOnlyConflict')),
  'onPendingOnlyConflict 按目标态幂等设置（不再无参取反，M5）');
check(/\.lv-pending-bar\s*\{/.test(read('miniprogram/pkg-affairs/leave/index.wxss'))
  && /\.lv-conflict-copy\s*\{/.test(read('miniprogram/pkg-affairs/leave/index.wxss')),
  '待审批冲突快筛与报备入口样式在位');

const VIEW2_SRC = read('miniprogram/pkg-affairs/utils/leave-view-stats.js');
function mut2(name, patched, judge) {
  if (judge(patched)) ok('变异被抓：' + name);
  else bad('变异「' + name + '」漏放（假绿）');
}
mut2('待审批摘要不含冲突条数',
  VIEW2_SRC.replace("' 条待审 · 含 ' + conflicts + ' 条排班冲突'", "' 条待审'"),
  (v) => loadView(v).pendingSummaryOf(pending).summaryText !== view.pendingSummaryOf(pending).summaryText);
mut2('冲突置顶被取消（保持原序）',
  VIEW2_SRC.replace('  const yes = [], no = [];\n  shown.forEach((x) => { if (hasConflict(x)) yes.push(x); else no.push(x); });\n  return yes.concat(no);', '  return shown;'),
  (v) => loadView(v).derivePendingShown(pending, { onlyConflict: false, classFilter: 'ALL' }).map((x) => x.leaveId).join(',') !== '2,3,1');
mut2('仅看冲突过滤被删',
  VIEW2_SRC.replace('  if (o.onlyConflict) shown = shown.filter(hasConflict);', ''),
  (v) => loadView(v).derivePendingShown(pending, { onlyConflict: true, classFilter: 'ALL' }).length !== 2);
mut2('按班快筛被删',
  VIEW2_SRC.replace("  if (cls && cls !== 'ALL') {\n    shown = shown.filter((x) => String((x && x.className) || '').trim() === cls);\n  }", ''),
  (v) => loadView(v).derivePendingShown(pending, { onlyConflict: false, classFilter: '2604班' }).length !== 1);
mut2('冲突报备不打码长数字',
  VIEW2_SRC.replace('  const name = mask(String(x.name || \'\').trim());', "  const name = String(x.name || '').trim();"),
  (v) => loadView(v).conflictReportText(pending[0] ? { ...pending[1], name: '冲突乙13812345678' } : pending[1]).indexOf('13812345678') >= 0);
mut2('冲突报备不含冲突场次',
  VIEW2_SRC.replace("  if (sceneText) lines.push('冲突场次：' + sceneText", "  if (false) lines.push('冲突场次：' + sceneText"),
  (v) => loadView(v).conflictReportText(pending[1]).indexOf('12-28 值日') < 0);
mut2('冲突归零不自动退出仅看冲突（空态死锁）',
  PAGE_JS.replace('    if (summary.conflicts === 0) onlyConflict = false;', ''),
  (v) => {
    const d = loadPage(v, view);
    const c = mkCtx({ pendingList: [pending[0]], pendingShown: [], pendingSummary: {},
      pendingOnlyConflict: true, pendingClass: 'ALL', pendingClassOpts: [] });
    d._refreshPendingView.call(c);
    return c.data.pendingOnlyConflict === true && c.data.pendingShown.length === 0;
  });
mut2('_doApprove 即时移卡不同步冲突展示',
  PAGE_JS.replace('        this._refreshPendingView();\n        this._syncSegText(nextPending.length);', '        this._syncSegText(nextPending.length);'),
  (v) => !/nextPending\.length \}\);\s*\n\s*this\._refreshPendingView\(\);/.test(v));
mut2('_loadPending 重载不复位冲突快筛',
  PAGE_JS.replace("pendingOnlyConflict: false, pendingClass: 'ALL' });\n        this._refreshPendingView();", "});"),
  (v) => {
    const m = /_loadPending\(\) \{[\s\S]*?\n  \},/.exec(v);
    return !m || !/pendingOnlyConflict: false/.test(m[1]) || !/this\._refreshPendingView\(\);/.test(m[1]);
  });
mut2('待审批渲染改回 pendingList 真源',
  PAGE_WXML.replace('wx:for="{{pendingShown}}"', 'wx:for="{{pendingList}}"'),
  (v) => !/wx:for="\{\{pendingShown\}\}"/.test(v));
mut2('复制冲突报备改冒泡（误触假条预览）',
  PAGE_WXML.replace('catchtap="onCopyConflictReport"', 'bindtap="onCopyConflictReport"'),
  (v) => !/catchtap="onCopyConflictReport"/.test(v));
mut2('冲突快筛样式被删',
  read('miniprogram/pkg-affairs/leave/index.wxss').replace('.lv-pending-bar {', '.lv-pending-bar-unused {'),
  (v) => !/\.lv-pending-bar\s*\{/.test(v));
mut2('冲突置顶胶囊漏传 data-only="0"',
  PAGE_WXML.replace('data-only="0" catchtap="onPendingOnlyConflict"', 'catchtap="onPendingOnlyConflict"'),
  (v) => (v.match(/data-only="[01]"[^>]*catchtap="onPendingOnlyConflict"/g) || []).length !== 2);
mut2('仅看冲突胶囊漏传 data-only="1"',
  PAGE_WXML.replace('data-only="1" catchtap="onPendingOnlyConflict"', 'catchtap="onPendingOnlyConflict"'),
  (v) => (v.match(/data-only="[01]"[^>]*catchtap="onPendingOnlyConflict"/g) || []).length !== 2);
mut2('onPendingOnlyConflict 退回无参取反（双胶囊反转回归）',
  PAGE_JS.replace("    const only = String(ds.only) === '1';\n    this.setData({ pendingOnlyConflict: only }",
    "    this.setData({ pendingOnlyConflict: !this.data.pendingOnlyConflict }"),
  (v) => {
    const d = loadPage(v, view);
    const c = mkCtx({ pendingList: pending, pendingOnlyConflict: false, pendingClass: 'ALL', pendingSummary: {} });
    c._refreshPendingView = function () { d._refreshPendingView.call(this); };
    d.onPendingOnlyConflict.call(c, { currentTarget: { dataset: { only: '0' } } });
    return c.data.pendingOnlyConflict === true;
  });

/* ===== 2026-12-30 方案2：我的假条一键复制报备 ===== */
console.log('\n── 2026-12-30 方案2：我的假条一键复制报备');
const REPORT_WXSS = read('miniprogram/pkg-affairs/leave/index.wxss');
check(/quickDaysOpts:\s*\[/.test(PAGE_JS) && /reasonQuickOpts:\s*\[/.test(PAGE_JS),
  'data 含快捷时长与常用事由选项');
check(/catchtap="onCopyMyReport"/.test(PAGE_WXML)
  && /item\.status === 'PENDING' \|\| item\.status === 'APPROVED'/.test(PAGE_WXML),
  '复制报备仅 PENDING/APPROVED 且 catchtap 隔离左滑与图片预览');
check(/catchtap="onQuickDays"/.test(PAGE_WXML) && /catchtap="onReasonQuick"/.test(PAGE_WXML),
  '快捷时长与常用事由胶囊 catchtap 接线');
const REPORT_CSS = REPORT_WXSS.slice(REPORT_WXSS.indexOf('/* 2026-12-30 方案2'), REPORT_WXSS.indexOf('.lv-hint'));
check(REPORT_CSS.length > 0 && !/#[0-9a-fA-F]{6}/.test(REPORT_CSS),
  '方案2新增样式无硬编码十六进制色');
check(!/AI|智能|模型/.test(VIEW_SRC + PAGE_JS + PAGE_WXML + REPORT_WXSS), '方案2纯函数与界面零技术字眼');

const myRepItem = {
  leaveId: 7, name: '张三20260907', startDate: '2026-12-30', endDate: '2026-12-31',
  periodsText: '08:00–18:00', reasonText: '返乡13812345678', status: 'PENDING',
  image: 'cloud://env-20260907/leave/13812345678.jpg', imgUrl: 'https://tmp.example.com/13812345678'
};
const myRepSnap = JSON.stringify(myRepItem);
const myRep = view.myReportText(myRepItem);
check(myRep.indexOf('【请假报备】') >= 0 && myRep.indexOf('张三20260907') < 0 && myRep.indexOf('20****07') >= 0
  && myRep.indexOf('13812345678') < 0 && myRep.indexOf('13****78') >= 0,
  '报备文案连续 6+ 位数字打码、零完整姓名/手机号');
check(myRep.indexOf('2026-12-30~2026-12-31') >= 0 && myRep.indexOf('共2天') >= 0
  && myRep.indexOf('08:00–18:00') >= 0 && myRep.indexOf('待审批') >= 0,
  '报备文案含姓名/起止日期天数/合并时段/事由与状态');
check(myRep.indexOf('cloud://') < 0 && myRep.indexOf('https://') < 0 && myRep.indexOf('fileID') < 0,
  '报备文案零 fileID 与外链');
check(view.myReportText(null) === '' && view.myReportText({}) === '', '空入参返回空串');
check(JSON.stringify(myRepItem) === myRepSnap, '报备纯函数入参零污染');

let rToast = '', rClip = '';
const rWx = {
  showToast(o) { rToast = o.title; },
  setClipboardData(o) { rClip = o.data; if (o.success) o.success(); }
};
const rPage = loadPage(PAGE_JS, view, rWx);
const rCtx = mkCtx({ myShown: [Object.assign({}, myRepItem)], myList: [Object.assign({}, myRepItem)] });
rCtx._copyText = function (t) { rPage._copyText.call(this, t); };
rPage.onCopyMyReport.call(rCtx, { currentTarget: { dataset: { id: 7 } } });
check(rClip === myRep && rToast === '', '我的假条复制报备与纯函数文案严格同源');
rClip = ''; rToast = '';
rPage.onCopyMyReport.call(rCtx, { currentTarget: { dataset: { id: 999 } } });
check(rClip === '' && rToast === '当前没有可复制的报备信息', '无匹配卡片友好提示不写空串');

function patchMyReport(from, to) {
  const i = VIEW_SRC.indexOf('function myReportText');
  return VIEW_SRC.slice(0, i) + VIEW_SRC.slice(i).replace(from, to);
}
mut2('报备姓名不打码',
  patchMyReport('const name = mask(String(x.name || \'\').trim());', "const name = String(x.name || '').trim();"),
  (v) => loadView(v).myReportText(myRepItem).indexOf('张三20260907') >= 0);
mut2('报备漏出假条 fileID 与外链',
  VIEW_SRC.replace('  if (detail) lines.push(detail);', "  lines.push(String(x.image || ''));\n  lines.push(String(x.imgUrl || ''));\n  if (detail) lines.push(detail);"),
  (v) => /cloud:\/\/|https:\/\//.test(loadView(v).myReportText(myRepItem)));
mut2('复制报备改查 myList 真源（筛选态串行）',
  PAGE_JS.replace('const item = (this.data.myShown || []).filter((x) => Number(x.leaveId) === id)[0];',
    'const item = (this.data.myList || []).filter((x) => Number(x.leaveId) === id)[0];'),
  (v) => {
    const d = loadPage(v, view, rWx);
    // myShown 仅含筛选后的 7 号；myList 另含一条同 id 的旧内容，若读真源必串行
    const c = mkCtx({ myShown: [Object.assign({}, myRepItem)],
      myList: [Object.assign({}, myRepItem, { name: '串行甲20260907', startDate: '2020-01-01', endDate: '2020-01-01' })] });
    rClip = '';
    d.onCopyMyReport.call(c, { currentTarget: { dataset: { id: 7 } } });
    return rClip.indexOf('串行甲') >= 0;
  });
mut2('复制报备 catchtap 改 bindtap',
  PAGE_WXML.replace('catchtap="onCopyMyReport"', 'bindtap="onCopyMyReport"'),
  (v) => !/catchtap="onCopyMyReport"/.test(v));

/* ===== 2026-12-30 rework-1：已通过假条不得误显修改重提（M3 静默死按钮） ===== */
console.log('\n── 2026-12-30 rework-1：APPROVED 卡仅显示复制报备');
const ACTIONS_OUTER = '<view wx:if="{{item.status === \'PENDING\' || item.status === \'APPROVED\' || item.status === \'REJECTED\' || item.status === \'CANCELLED\'}}" class="lv-row-actions">';
check(PAGE_WXML.indexOf(ACTIONS_OUTER) >= 0, '我的假条操作栏仍锁 PENDING/APPROVED/REJECTED/CANCELLED 四态');
check(/wx:elif="\{\{item\.status === 'REJECTED' \|\| item\.status === 'CANCELLED'\}\}"[^>]*catchtap="onRefill"/.test(PAGE_WXML),
  '修改重提仅 REJECTED/CANCELLED 命中且 catchtap 接线');
check(!/wx:else[^>]*catchtap="onRefill"/.test(PAGE_WXML), '修改重提不得用 wx:else 兜底吞掉 APPROVED');

/** 按 WXML 真实分支顺序回放四态下操作栏可见按钮（支持 wx:if / wx:elif / wx:else 链） */
function visibleActions(src, status) {
  const start = src.indexOf(ACTIONS_OUTER);
  const block = start >= 0 ? src.slice(start, src.indexOf('\n            </view>', start)) : '';
  const re = /<view\s+([^>]*?)>([^<]*)<\/view>/g;
  const evalCond = (attrs) => {
    const c = /wx:(?:if|elif)="\{\{([^}]+)\}\}"/.exec(attrs);
    if (!c) return false;
    return c[1].split('||').some((part) => {
      const mm = /item\.status\s*===\s*'([A-Z_]+)'/.exec(part.trim());
      return mm ? mm[1] === status : false;
    });
  };
  const out = [];
  let chainDone = false;
  let m;
  while ((m = re.exec(block))) {
    const attrs = m[1];
    const isElse = /\bwx:else\b/.test(attrs);
    const isElif = /wx:elif=/.test(attrs);
    const ok = isElse ? !chainDone : (isElif ? (!chainDone && evalCond(attrs)) : evalCond(attrs));
    if (!isElse && !isElif) chainDone = false;
    if (ok) { out.push(m[2].trim()); chainDone = true; }
  }
  return out;
}
check(visibleActions(PAGE_WXML, 'PENDING').join(',') === '撤回,复制报备',
  '回放 PENDING：撤回 + 复制报备');
check(visibleActions(PAGE_WXML, 'APPROVED').join(',') === '复制报备',
  '回放 APPROVED：仅复制报备，无误显修改重提');
check(visibleActions(PAGE_WXML, 'REJECTED').join(',') === '修改重提'
  && visibleActions(PAGE_WXML, 'CANCELLED').join(',') === '修改重提',
  '回放 REJECTED/CANCELLED：仅修改重提');
mut2('修改重提退回 wx:else 使 APPROVED 命中死按钮',
  PAGE_WXML.replace("wx:elif=\"{{item.status === 'REJECTED' || item.status === 'CANCELLED'}}\"", 'wx:else'),
  (v) => visibleActions(v, 'APPROVED').indexOf('修改重提') >= 0);

/* ⑤ 2027-01-01 方案2：已处理近 7/30 天时间快筛 + 待审批脱敏清单复制 */
console.log('\n── 2027-01-01 方案2：已处理时间快筛与待批清单复制');
check((view.REVIEW_RANGES || []).map((x) => x.key).join(',') === 'ALL,7D,30D', '时间快筛选项齐全（ALL/7D/30D）');
const today = '2026-12-30';
const revList = [
  { name: '甲', startDate: '2026-12-30', endDate: '2026-12-30', status: 'APPROVED', offset: 12 },
  { name: '乙', startDate: '2026-12-24', endDate: '2026-12-25', status: 'REJECTED' },
  { name: '丙', startDate: '2026-12-20', endDate: '2026-12-20', status: 'APPROVED' },
  { name: '丁', startDate: '2026-12-01', endDate: '2026-12-01', status: 'APPROVED' },
  { name: '戊', startDate: '2027-01-05', endDate: '2027-01-05', status: 'APPROVED' },
  { name: '坏', startDate: 'bad', endDate: 'bad', status: 'APPROVED' }
];
const snapRev = JSON.stringify(revList);
check(view.filterReviewByRange(revList, 'ALL', today).length === 6, 'ALL 原样全量返回');
check(view.filterReviewByRange(revList, '7D', today).map((x) => x.name).join(',') === '甲,乙', '近 7 天含首尾（12-24~12-30）');
check(view.filterReviewByRange(revList, '30D', today).map((x) => x.name).join(',') === '甲,乙,丙,丁', '近 30 天含首尾（12-01~12-30）');
check(view.filterReviewByRange(revList, '7D', today).every((x) => x.offset === 0), '时间快筛复位滑开态隔离真源');
check(JSON.stringify(revList) === snapRev, '时间快筛不改 reviewList 真源');
check(view.filterReviewByRange(revList, '7D', 'bad').length === 0 &&
  view.filterReviewByRange(revList, 'BAD', today).length === 0, '非法日期/范围 fail-closed');
check(view.reviewStatsOf(view.filterReviewByRange(revList, '7D', today)).total === 2, '时间快筛联动统计同源');
const batch = [
  { name: '张三13812345678', className: '示例班级C', startDate: '2026-12-30', endDate: '2026-12-31',
    periodsText: '上午', reasonText: '病假', conflicts: { count: 2 } },
  { name: '李四', className: '示例班级B', startDate: '2026-12-29', endDate: '2026-12-29',
    periods: ['pm'], reasonText: '公假', image: 'cloud://xxx' }
];
const batchTxt = view.pendingBatchCopyText(batch);
check(batchTxt.indexOf('【待审批请假清单】') >= 0 && batchTxt.indexOf('共 2 条') >= 0 &&
  batchTxt.indexOf('张三13****78') >= 0 && batchTxt.indexOf('示例班级C') >= 0 &&
  batchTxt.indexOf('2026-12-30~2026-12-31') >= 0 && batchTxt.indexOf('冲突 2 项') >= 0 &&
  batchTxt.indexOf('上午') >= 0 && batchTxt.indexOf('病假') >= 0, '待批清单字段齐全且脱敏');
check(batchTxt.indexOf('cloud://') < 0 && batchTxt.indexOf('13812345678') < 0 && !/\d{6,}/.test(batchTxt),
  '待批清单零假条外链与长数字');
check(view.pendingBatchCopyText([]) === '' && view.pendingBatchCopyText(null) === '' &&
  view.pendingBatchCopyText([null, undefined]) === '', '待批清单 0 条与全 falsy 返回空串');
const batchMixed = [null, batch[0], undefined, batch[1]];
const batchMixedTxt = view.pendingBatchCopyText(batchMixed);
check(batchMixedTxt.indexOf('共 2 条') >= 0 && batchMixedTxt.indexOf('1. 张三13****78') >= 0 &&
  batchMixedTxt.indexOf('2. 李四') >= 0 && batchMixedTxt.indexOf('共 4 条') < 0 &&
  batchMixedTxt.indexOf('3. ') < 0, '待批清单混合 null 条数与序号从 1 连续');
check(/catchtap="onCopyPendingBatch"/.test(PAGE_WXML) && /catchtap="onReviewRange"/.test(PAGE_WXML),
  'WXML 时间快筛与待批清单复制均 catchtap 接线');
check(/wx:if="\{\{canApprove\}\}"[^>]*catchtap="onCopyPendingBatch"/.test(PAGE_WXML), '待批清单复制仅 canApprove 可见');
const pageR = loadPage(PAGE_JS, view);
const ctxR = Object.assign(
  mkCtx({ reviewList: revList, reviewFilter: 'ALL', reviewRange: 'ALL', reviewToday: today, reviewKw: '' }),
  { _applyReviewFilter: pageR._applyReviewFilter, _refreshReviewStats: pageR._refreshReviewStats,
    onReviewRange: pageR.onReviewRange, onReviewFilter: pageR.onReviewFilter, onReviewKw: pageR.onReviewKw }
);
pageR._applyReviewFilter.call(ctxR);
check(ctxR.data.reviewShown.length === 6 && ctxR.data.reviewStats.total === 6, '回放 _applyReviewFilter ALL 全量');
pageR.onReviewRange.call(ctxR, { currentTarget: { dataset: { range: '7D' } } });
check(ctxR.data.reviewRange === '7D' && ctxR.data.reviewShown.map((x) => x.name).join(',') === '甲,乙' &&
  ctxR.data.reviewStats.total === 2, '回放 onReviewRange 联动列表与统计');
pageR.onReviewFilter.call(ctxR, { currentTarget: { dataset: { filter: 'APPROVED' } } });
check(ctxR.data.reviewShown.map((x) => x.name).join(',') === '甲', '回放时间快筛与结果筛选叠加');
pageR.onReviewKw.call(ctxR, { detail: { value: '不存在' } });
check(ctxR.data.reviewShown.length === 0, '回放时间快筛与关键词叠加');
let batchClip = '', batchToast = '';
const pageCopyBatch = loadPage(PAGE_JS, view, {
  showToast: (o) => { batchToast = o.title; },
  setClipboardData: (o) => { batchClip = o.data; }
});
const pendingForBatch = [
  { name: '王五', className: '示例班级C', startDate: '2026-12-30', endDate: '2026-12-30', reasonText: '事假', conflicts: { count: 1 } },
  { name: '赵六', className: '示例班级B', startDate: '2026-12-29', endDate: '2026-12-29', reasonText: '病假' }
];
pageCopyBatch.onCopyPendingBatch.call(mkCtx({ pendingShown: pendingForBatch }));
check(batchClip === view.pendingBatchCopyText(pendingForBatch) && batchClip.indexOf('共 2 条') >= 0, '回放待批清单复制与筛选态同源');
batchClip = ''; batchToast = '';
pageCopyBatch.onCopyPendingBatch.call(mkCtx({ pendingShown: [] }));
check(batchClip === '' && batchToast !== '', '待批清单 0 条有提示不写空剪贴板');

mutate('时间快筛近 7 天窗口算错',
  VIEW_SRC.replace('const min = today - (days - 1) * 86400000;', 'const min = today - days * 86400000;'),
  (v) => loadView(v).filterReviewByRange([{ name: '边界', startDate: '2026-12-23' }], '7D', today).length !== 0);
mutate('时间快筛 fail-closed 被去掉',
  VIEW_SRC.replace('if (!days || !isYmd(todayStr)) return [];', 'if (!days || !isYmd(todayStr)) return arr.filter(Boolean).map(cleanRow);'),
  (v) => loadView(v).filterReviewByRange(revList, '7D', 'bad').length !== 0);
mutate('待批清单不打码长数字',
  VIEW_SRC.replace('function pendingBatchCopyText(shownList) {\n  const arr = Array.isArray(shownList) ? shownList.filter(Boolean) : [];\n  if (!arr.length) return \'\';\n  const mask = leaveCopy.maskLongDigits;',
    'function pendingBatchCopyText(shownList) {\n  const arr = Array.isArray(shownList) ? shownList.filter(Boolean) : [];\n  if (!arr.length) return \'\';\n  const mask = (s) => s;'),
  (v) => loadView(v).pendingBatchCopyText(batch).indexOf('13812345678') >= 0);
mutate('待批清单漏滤 falsy 元素（全 null 空壳/序号断裂）',
  VIEW_SRC.replace('const arr = Array.isArray(shownList) ? shownList.filter(Boolean) : [];',
    'const arr = Array.isArray(shownList) ? shownList : [];'),
  (v) => loadView(v).pendingBatchCopyText([null, undefined]) !== '' ||
    loadView(v).pendingBatchCopyText(batchMixed).indexOf('共 4 条') >= 0);
mutate('待批清单漏冲突标记',
  VIEW_SRC.replace("hasConflict(x) ? ('冲突 ' + Number(x.conflicts.count) + ' 项') : ''", "''"),
  (v) => loadView(v).pendingBatchCopyText(batch).indexOf('冲突 2 项') < 0);
mutate('页面 _applyReviewFilter 未接时间快筛',
  PAGE_JS.replace('shown = leaveView.filterReviewByRange(shown, this.data.reviewRange, this.data.reviewToday || ymd(new Date()));', ''),
  (v) => !/leaveView\.filterReviewByRange\(shown/.test(v));
mutate('WXML 待批清单复制改冒泡',
  PAGE_WXML.replace('catchtap="onCopyPendingBatch"', 'bindtap="onCopyPendingBatch"'),
  (v) => !/catchtap="onCopyPendingBatch"/.test(v));
mutate('WXML 时间快筛改冒泡',
  PAGE_WXML.replace('catchtap="onReviewRange"', 'bindtap="onReviewRange"'),
  (v) => !/catchtap="onReviewRange"/.test(v));

/* ④c 2027-01-01 1.1.0.4-rework-1：onTabChange 复位 reviewRange 后高亮/列表/统计严格同源（M1/M5） */
const applyReviewFn = vm.runInNewContext('(function(){' + methodBody(PAGE_JS, '_applyReviewFilter') + '})', {
  leaveView: view, ms: { matchName: (n, k) => String(n || '').indexOf(String(k || '')) >= 0 },
  ymd: () => today, Date, String, Object, Array
});
function makeReviewCtx(over) {
  return Object.assign(mkCtx(Object.assign({
    tab: 'apply', reviewList: revList, reviewFilter: 'ALL', reviewRange: '7D',
    reviewToday: today, reviewKw: '', reviewShown: [], reviewStats: {}
  }, over || {})), { _applyReviewFilter: applyReviewFn, _refreshPendingView() {} });
}
const rc = makeReviewCtx();
applyReviewFn.call(rc);
check(rc.data.reviewRange === '7D' && rc.data.reviewShown.length === 2 && rc.data.reviewStats.total === 2,
  '回放切 tab 前已处理区停留近 7 天 2 条');
page.onTabChange.call(rc, { detail: { key: 'approve' } });
check(rc.data.tab === 'approve' && rc.data.reviewRange === 'ALL' &&
  rc.data.reviewShown.length === 6 && rc.data.reviewStats.total === 6,
  '回放 onTabChange 切审批同步重派生已处理列表与统计（高亮/列表/统计同源）');
mutate('onTabChange 复位 reviewRange 后漏调 _applyReviewFilter',
  PAGE_JS.replace('      this._refreshPendingView();\n      // 切 tab 复位 reviewRange 后须同步重派生已处理列表与统计，防止高亮 ALL 但列表/统计停留旧快筛结果（M1/M5）\n      this._applyReviewFilter();',
    '      this._refreshPendingView();'),
  (v) => {
    const d = loadPage(v, view);
    const x = makeReviewCtx();
    applyReviewFn.call(x);
    d.onTabChange.call(x, { detail: { key: 'approve' } });
    return x.data.reviewShown.length !== 6 || x.data.reviewStats.total !== 6;
  });

if (failed) { console.log('[FAIL] 请假筛选统计门禁未通过：' + failed + ' 项'); process.exit(1); }
console.log('[PASS] 请假筛选统计门禁 静态 + 纯函数回放 + 页面回放 + 45 组变异自证 全部通过');
