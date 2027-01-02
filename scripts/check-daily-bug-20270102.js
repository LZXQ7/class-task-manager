#!/usr/bin/env node
/**
 * 门禁：2027-01-02 每日巡检 5 处 + 1.1.0.6-rework-1 整改 3 处 + 1.1.0.6-rework-2 死锁整改 1 处（6 文件）真实回放与反向变异自证
 * ============================================================
 * vm 真加载生产源码回放「冷启动权限/config 就绪 + 切日/切班/切周并发乱序 + 卸载守卫 + 缓存污染 + 同班在飞去重死锁」，
 * 对照 M1/M3/M5 锁住以下最小修复（断言只增不减、零假绿）：
 *   ① pkg-manage/attendance：authChecked===false 延迟踢出 + _sessSeq/_leaveSeq/_attSeq 代次守卫 + onUnload 清定时器 + _loadMembers 卸载守卫与非空 catch
 *   ② pages/classinfo：_dataSeq 移出开头仅在新鲜缓存早退/真正发请求前推进 + 同班在飞去重 !force 可穿透 + 实时目标班校验 + 同班 slot 缓存隔离 + onUnload/onShow ready 守卫
 *   ③ pkg-affairs/fee：_feeSeq 代次守卫 + _feeLoading 归属 + _loadFeeClassList 卸载守卫与 console.error
 *   ④ pkg-affairs/leave：onReasonTap 严格下标校验 + onUnload/_syncApproveRole 守卫与非空 catch
 *   ⑤ pkg-manage/manual 与 speech：_syncConfigFromApp 冷启动同步 + _loadSeq 切周代次与 _weekManual 守卫 + 回包守卫前置防 mem 缓存污染
 * 用法：node scripts/check-daily-bug-20270102.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const SRC = {
  attendance: read('miniprogram/pkg-manage/attendance/index.js'),
  classinfo: read('miniprogram/pages/classinfo/index.js'),
  fee: read('miniprogram/pkg-affairs/fee/index.js'),
  leave: read('miniprogram/pkg-affairs/leave/index.js'),
  manual: read('miniprogram/pkg-manage/manual/index.js'),
  speech: read('miniprogram/pkg-manage/speech/index.js')
};

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const check = (c, m) => (c ? ok(m) : bad(m));
const tick = async (n) => { for (let i = 0; i < (n || 6); i++) await Promise.resolve(); };
const defer = () => { let resolve, reject; const p = new Promise((a, b) => { resolve = a; reject = b; }); return { p, resolve, reject }; };
const mkReady = () => {
  const st = { subs: 0, resolve: null, reject: null };
  st.ready = () => { st.subs++; return new Promise((a, b) => { st.resolve = a; st.reject = b; }); };
  return st;
};

function loadDef(src, filename, box) {
  let def = null;
  const ctx = Object.assign({
    module: { exports: {} }, exports: {}, console,
    Object, String, Array, Number, Math, Date, RegExp, JSON, Promise, Map, Set, Boolean, Error,
    setTimeout, clearTimeout,
    Page: (o) => { def = o; }, Component: (o) => { def = o; },
    getApp: () => null,
    wx: { showToast() {}, setClipboardData() {}, hideLoading() {}, showLoading() {}, navigateBack() {} }
  }, box || {});
  vm.runInNewContext(src, ctx, { filename });
  return def;
}
function mkCtx(def) {
  const p = Object.assign({}, def, def.methods || {});
  p.data = Object.assign({}, def.data);
  p.setData = function (patch, cb) { Object.assign(this.data, patch); if (typeof cb === 'function') cb(); };
  return p;
}

const BASE_UTIL = {
  toast() {}, todayStr: () => '2027-01-02', parseDate: (s) => new Date(String(s) + 'T00:00:00'),
  weekdayShort: () => '六', weekdayOfNum: () => 6, weekdayCn: () => '周六',
  md: () => '01-02', whenText: () => '上午', seqOf: () => 0, errText: () => '加载失败',
  readonlyBlocked: () => false, feeRights: () => ({ canManageClass: false })
};
const BASE_THEME = { rootClass: () => '', mount() {}, unmount() {} };

/* ==================== ① attendance ==================== */
function mkAtt(src, app, api, toasts, logBox) {
  const def = loadDef(src, 'pkg-manage/attendance/index.js', {
    console: logBox || console,
    getApp: () => app,
    wx: { showToast() {}, setClipboardData() {}, hideLoading() {}, showLoading() {}, navigateBack() {} },
    require: (id) => {
      if (id.indexOf('/utils/api') >= 0) return api;
      if (id.indexOf('/utils/util') >= 0) return Object.assign({}, BASE_UTIL, { toast: (m) => toasts.push(m) });
      if (id.indexOf('theme') >= 0) return BASE_THEME;
      if (id.indexOf('member-search') >= 0) return { matchName: () => true };
      if (id.indexOf('course-info-text') >= 0) return { of: () => '' };
      if (id.indexOf('date-quick') >= 0) return { pastQuickPills: () => [] };
      if (id.indexOf('attendance-diff') >= 0) return { diffOf: () => 0 };
      return {};
    }
  });
  const p = mkCtx(def);
  p._decorate = function () {};
  return p;
}
async function replayAttCold(src) {
  const start = failed;
  const rd = mkReady();
  const calls = { sessions: 0, members: 0, leave: 0 };
  const toasts = [];
  const app = {
    globalData: { authChecked: false, profile: null, statusBarHeight: 20, config: { termStart: '2026-09-01' } },
    canLeave: () => false, canRosterEdit: () => false, isSuper: () => false,
    ready: rd.ready
  };
  const api = {
    courseListWeek: () => { calls.sessions++; return Promise.resolve({ list: [] }); },
    memberList: () => { calls.members++; return Promise.resolve([]); },
    leaveBoard: () => { calls.leave++; return Promise.resolve({ list: [] }); },
    attendanceList: () => Promise.resolve({ list: [] })
  };
  const p = mkAtt(src, app, api, toasts);
  p.onLoad({ scope: 'ALL' });
  check(rd.subs === 1, '① attendance：冷启动订阅 app.ready');
  check(toasts.length === 0 && !p._kickTimer && calls.sessions === 0,
    '① attendance：authChecked===false 不误踢出、不提前 _loadAll（死代码修复）');
  app.globalData.profile = { groupTag: 'A', classId: 3 };
  app.canLeave = () => true;
  app.globalData.authChecked = true;
  if (rd.resolve) rd.resolve();
  await tick();
  check(p.data.canEdit === true && p.data.myGroup === 'A', '① attendance：就绪后权限/分组翻真');
  check(p.data.groupFilter === 'ALL', '① attendance：尊重首页直达 scopeParam（不被 myGroup 覆盖）');
  check(calls.sessions >= 1 && calls.members >= 1 && calls.leave >= 1,
    '① attendance：就绪后课次/名单/请假齐拉（_loadAll 语义完整）');

  // 就绪后仍无权限 → 才 toast + 定时返回；onUnload 清定时器
  const rd2 = mkReady();
  const toasts2 = [];
  const app2 = {
    globalData: { authChecked: false, profile: null, statusBarHeight: 20 },
    canLeave: () => false, canRosterEdit: () => false, isSuper: () => false, ready: rd2.ready
  };
  const p2 = mkAtt(src, app2, api, toasts2);
  p2.onLoad({});
  if (rd2.resolve) rd2.resolve();
  await tick();
  check(toasts2.indexOf('你没有考勤权限') >= 0 && !!p2._kickTimer,
    '① attendance：就绪后仍无权限才 toast 并设 900ms 返回定时器');
  p2.onUnload();
  check(p2._unloaded === true && !p2._kickTimer, '① attendance：onUnload 清理 _kickTimer 并置 _unloaded');
  return failed - start;
}
async function replayAttSeq(src) {
  const start = failed;
  const app = {
    globalData: { authChecked: true, profile: { groupTag: 'A', classId: 3 }, statusBarHeight: 20, config: { termStart: '2026-09-01' } },
    canLeave: () => true, canRosterEdit: () => false, isSuper: () => false, ready: () => Promise.resolve()
  };
  const sessQ = [], attQ = [];
  const api = {
    courseListWeek: () => { const d = defer(); sessQ.push(d); return d.p; },
    memberList: () => Promise.resolve([]),
    leaveBoard: () => Promise.resolve({ list: [] }),
    attendanceList: () => { const d = defer(); attQ.push(d); return d.p; }
  };
  const p = mkAtt(src, app, api, []);
  p.onLoad({});
  check(sessQ.length === 1, '① attendance并发：首日课次请求发出');
  p.setData({ date: '2027-01-02' });
  p._loadSessions();
  check(sessQ.length === 2, '① attendance并发：切日再发课次请求');
  sessQ[1].resolve({ list: [{ sessionId: 102, classDate: '2027-01-02', period: 2, name: '数学' }] });
  await tick();
  sessQ[0].resolve({ list: [{ sessionId: 101, classDate: '2027-01-01', period: 1, name: '语文' }] });
  await tick();
  check((p.data.sessionsRaw || []).length === 1 && p.data.sessionsRaw[0].id === 102,
    '① attendance并发：旧日慢回包不覆写当前 sessionsRaw');

  // 考勤代次：当前课次先回写基线，旧课次迟到不得覆写 attMap 与 _savedAtt
  attQ.length = 0;
  p.setData({ sessions: [{ id: 102 }], sessionIndex: 0 });
  p._loadAttendance();
  p.setData({ sessions: [{ id: 101 }], sessionIndex: 0 });
  p._loadAttendance();
  check(attQ.length === 2, '① attendance并发：两次考勤请求发出');
  // 当前课次 sid=101（attQ[1]）先回写基线，旧课次 sid=102（attQ[0]）迟到不得覆写
  attQ[1].resolve({ list: [{ memberId: 7, status: 'NORMAL' }] });
  await tick();
  attQ[0].resolve({ list: [{ memberId: 7, status: 'LATE', lateMinutes: 5 }] });
  await tick();
  check((p.data.attMap || {})[7].status === 'NORMAL' && (p._savedAtt || {})[7].status === 'NORMAL',
    '① attendance并发：旧课次慢回包不覆写当前 attMap 与 _savedAtt 基线');
  return failed - start;
}
async function replayAttMembers(src) {
  const start = failed;
  const mQ = [], errs = [];
  const app = {
    globalData: { authChecked: true, profile: { groupTag: 'A', classId: 3 }, statusBarHeight: 20, config: { termStart: '2026-09-01' } },
    canLeave: () => true, canRosterEdit: () => false, isSuper: () => false, ready: () => Promise.resolve()
  };
  const api = {
    memberList: () => { const d = defer(); mQ.push(d); return d.p; },
    courseListWeek: () => new Promise(() => {}),
    leaveBoard: () => new Promise(() => {}),
    attendanceList: () => new Promise(() => {})
  };
  const p = mkAtt(src, app, api, [], { log() {}, error: (...a) => errs.push(a.join(' ')) });
  p.onLoad({});
  check(mQ.length === 1, '① attendance._loadMembers：已发出成员列表请求');
  mQ[0].reject(new Error('member timeout'));
  await tick();
  check(errs.length === 1 && /memberList failed/.test(errs[0]) && p.data.members.length === 0,
    '① attendance._loadMembers：未卸载失败分支留 console.error 且名单清空 fail-closed');
  p._loadMembers();
  mQ[1].resolve([{ id: 2, groupTag: 'A' }]);
  await tick();
  check(p.data.members.length === 1 && p.data.members[0].id === 2,
    '① attendance._loadMembers：未卸载成功分支正常刷新名单');
  p.onUnload();
  const origSet = p.setData;
  let after = 0;
  p.setData = function (...a) { after++; return origSet.apply(this, a); };
  const errBefore = errs.length;
  p._loadMembers();
  mQ[2].resolve([{ id: 3 }]);
  await tick();
  p._loadMembers();
  mQ[3].reject(new Error('late'));
  await tick();
  check(after === 0 && errs.length === errBefore,
    '① attendance._loadMembers：卸载后 then/catch 均不 setData、不误报（setDataAfterUnload=0）');
  return failed - start;
}

/* ==================== ② classinfo ==================== */
async function replayClassinfo(src) {
  const start = failed;
  const rd = mkReady();
  const statQ = [], feeQ = [], writes = {}, loaded = [];
  const app = {
    globalData: { authChecked: false, profile: null, statusBarHeight: 20, viewClassId: 101 },
    isSuper: () => true, canApprove: () => false, setTabBar() {}, ready: rd.ready
  };
  const def = loadDef(src, 'pages/classinfo/index.js', {
    getApp: () => app,
    require: (id) => {
      if (id.indexOf('/utils/api') >= 0) return {
        memberStats: (a) => { const d = defer(); statQ.push({ a, d }); return d.p; },
        feeSummary: (a) => { const d = defer(); feeQ.push({ a, d }); return d.p; },
        classList: () => Promise.resolve([]), classCountdownList: () => Promise.resolve([]),
        leavePending: () => Promise.resolve([])
      };
      if (id.indexOf('/utils/notice') >= 0) return { read: () => [], unackedCount: () => 0 };
      if (id.indexOf('countdown-proximity') >= 0) return { enrichCountdowns: (l) => l || [] };
      if (id.indexOf('/utils/mem') >= 0) return {
        read: (k) => writes[k] || null,
        write: (k, v) => { writes[k] = Object.assign({}, v); },
        keys: { classList: () => 'cl', myClass: (id) => 'mc:' + id, classinfo: (id) => 'ci:' + id }
      };
      if (id.indexOf('page-anim') >= 0) return { playReady() {} };
      if (id.indexOf('theme') >= 0) return BASE_THEME;
      return Object.assign({}, BASE_UTIL, { classNameOf: (c) => (c && c.name) || '', sortClasses: (l) => l || [] });
    }
  });
  const p = mkCtx(def);
  p._loadPending = function () {};
  p.loadCountdowns = function () {};
  const realLoad = p.load.bind(p);
  p.load = function () { loaded.push(1); return realLoad(); };

  p.setData({ viewClassId: 101 });
  p._loadClassData(101);
  p.setData({ viewClassId: 102 });
  p._loadClassData(102);
  check(statQ.length === 2 && feeQ.length === 2, '② classinfo并发：两班两接口均发出');
  statQ[1].d.resolve({ total: 42 });
  feeQ[1].d.resolve({ class: { balance: 200 } });
  await tick();
  check(p.data.stats.total === 42 && p.data.feeBalance === 200, '② classinfo并发：2 班先回正常渲染');
  statQ[0].d.resolve({ total: 30 });
  feeQ[0].d.resolve({ class: { balance: 100 } });
  await tick();
  check(p.data.stats.total === 42 && p.data.feeBalance === 200,
    '② classinfo并发：1 班迟到回包不覆写 2 班 stats/feeBalance');
  const c1 = writes['ci:101'] || {};
  check(!(c1.stats && c1.stats.total === 42),
    '② classinfo并发：不把 2 班人数混拼进 1 班缓存');

  // onUnload 守卫：先 onShow 订阅 ready 再卸载，ready 回包不得补跑 load
  p.onShow();
  const beforeReady = loaded.length;
  p.onUnload();
  app.globalData.authChecked = true;
  if (rd.resolve) rd.resolve();
  await tick();
  check(loaded.length === beforeReady, '② classinfo：卸载后 app.ready 回包不补跑 load');
  return failed - start;
}
async function replayClassinfoCacheSwitch(src) {
  const start = failed;
  let clock = 1000000;
  const statQ = [], feeQ = [], writes = {};
  const app = {
    globalData: { authChecked: true, profile: { groupTag: 'X', classId: 2 }, viewClassId: 2 },
    isSuper: () => true, canApprove: () => false, setTabBar() {}, ready: () => Promise.resolve()
  };
  const def = loadDef(src, 'pages/classinfo/index.js', {
    Date: { now: () => clock },
    getApp: () => app,
    require: (id) => {
      if (id.indexOf('/utils/api') >= 0) return {
        memberStats: (a) => { const d = defer(); statQ.push({ a, d }); return d.p; },
        feeSummary: (a) => { const d = defer(); feeQ.push({ a, d }); return d.p; },
        classList: () => Promise.resolve([]), classCountdownList: () => Promise.resolve([]),
        leavePending: () => Promise.resolve([])
      };
      if (id.indexOf('/utils/notice') >= 0) return { read: () => [], unackedCount: () => 0 };
      if (id.indexOf('countdown-proximity') >= 0) return { enrichCountdowns: (l) => l || [] };
      if (id.indexOf('/utils/mem') >= 0) return {
        read: (k) => writes[k] || null,
        write: (k, v) => { writes[k] = Object.assign({}, v); },
        keys: { classList: () => 'cl', myClass: (id) => 'mc:' + id, classinfo: (id) => 'ci:' + id }
      };
      if (id.indexOf('page-anim') >= 0) return { playReady() {} };
      if (id.indexOf('theme') >= 0) return BASE_THEME;
      return Object.assign({}, BASE_UTIL, { classNameOf: (c) => (c && c.name) || '', sortClasses: (l) => l || [] });
    }
  });
  const p = mkCtx(def);
  p._loadPending = function () {};
  p.loadCountdowns = function () {};
  p.setData({ viewClassId: 2 });
  p._loadClassData(2);
  statQ[0].d.resolve({ total: 42 });
  feeQ[0].d.resolve({ class: { balance: 200 } });
  await tick();
  check(p.data.stats.total === 42 && p.data.feeBalance === 200 && p._lastClassId === 2,
    '② classinfo缓存切班：2 班就绪 total=42 / feeBalance=200，写 ci:2 缓存');
  p.setData({ viewClassId: 1 });
  p._loadClassData(1);
  check(statQ.length === 2 && feeQ.length === 2 && p._inflightCid === 1,
    '② classinfo缓存切班：切 1 班发请求并记 _inflightCid=1');
  clock += 5000;
  p.setData({ viewClassId: 2 });
  p._loadClassData(2);
  check(statQ.length === 2 && feeQ.length === 2 && p._inflightCid === null,
    '② classinfo缓存切班：命中新鲜缓存早退且清 _inflightCid');
  statQ[1].d.resolve({ total: 30 });
  feeQ[1].d.resolve({ class: { balance: 100 } });
  await tick();
  check(p.data.stats.total === 42 && p.data.feeBalance === 200 && p._lastClassId === 2,
    '② classinfo缓存切班：1 班迟到回包不覆写 2 班 stats/feeBalance/_lastClassId');
  check(writes['ci:2'].stats.total === 42 && writes['ci:2'].feeBalance === 200,
    '② classinfo缓存切班：ci:2 缓存不被 1 班迟到数据混拼');
  return failed - start;
}
/** rework-2 死锁回放的公共生产源码加载桩（vm 真加载 pages/classinfo/index.js） */
function mkClassinfo(src, o) {
  const cfg = o || {};
  const statQ = [], feeQ = [], writes = {};
  const app = Object.assign({
    globalData: { authChecked: true, profile: { groupTag: 'X', classId: 2 }, statusBarHeight: 20, viewClassId: 2 },
    isSuper: () => true, canApprove: () => false, setTabBar() {}, ready: () => Promise.resolve()
  }, cfg.app || {});
  const def = loadDef(src, 'pages/classinfo/index.js', {
    getApp: () => app,
    require: (id) => {
      if (id.indexOf('/utils/api') >= 0) return {
        memberStats: (a) => { const d = defer(); statQ.push({ a, d }); return d.p; },
        feeSummary: (a) => { const d = defer(); feeQ.push({ a, d }); return d.p; },
        classList: () => Promise.resolve(cfg.classList || []),
        classCountdownList: () => Promise.resolve([]),
        leavePending: () => Promise.resolve([])
      };
      if (id.indexOf('/utils/notice') >= 0) return { read: () => [], unackedCount: () => 0 };
      if (id.indexOf('countdown-proximity') >= 0) return { enrichCountdowns: (l) => l || [] };
      if (id.indexOf('/utils/mem') >= 0) return {
        read: (k) => writes[k] || null,
        write: (k, v) => { writes[k] = Object.assign({}, v); },
        keys: { classList: () => 'cl', myClass: (id) => 'mc:' + id, classinfo: (id) => 'ci:' + id }
      };
      if (id.indexOf('page-anim') >= 0) return { playReady() {} };
      if (id.indexOf('theme') >= 0) return BASE_THEME;
      return Object.assign({}, BASE_UTIL, { classNameOf: (c) => (c && c.name) || '', sortClasses: (l) => l || [] });
    }
  });
  const p = mkCtx(def);
  p._loadPending = function () {};
  p.loadCountdowns = function () {};
  return { p, app, statQ, feeQ, writes };
}
/** 回放 A：普通成员无缓存冷启动 onShow -> app.ready 补刷，首发回包必须正常出数、不死锁骨架屏 */
async function replayClassinfoColdStart(src) {
  const start = failed;
  const rd = mkReady();
  const { p, app, statQ, feeQ } = mkClassinfo(src, {
    app: { globalData: { authChecked: false, profile: null, statusBarHeight: 20, viewClassId: 0 },
      isSuper: () => false, canApprove: () => false, ready: rd.ready }
  });
  p.onShow();
  check(statQ.length === 1 && feeQ.length === 1 && p._inflightCid === 0 && p.data.loading === true,
    '② classinfo冷启动：onShow 首发 memberStats/feeSummary、_inflightCid=0、loading=true');
  app.globalData.authChecked = true;
  if (rd.resolve) rd.resolve();
  await tick();
  check(statQ.length === 1 && p._dataSeq === 1,
    '② classinfo冷启动：app.ready 补刷命中同班在飞去重、不重复发请求且不推进 _dataSeq');
  statQ[0].d.resolve({ total: 42, groupA: 20, groupB: 22 });
  feeQ[0].d.resolve({ class: { balance: 200 } });
  await tick();
  check(!!p.data.stats && p.data.stats.total === 42 && p.data.feeBalance === 200 && p.data.loading === false && p._inflightCid === null,
    '② classinfo冷启动：首发回包不被 ok() 丢弃、正常出数不死锁骨架屏且 _inflightCid 清空');
  p._loadClassData(0, true);
  check(statQ.length === 2 && p._dataSeq === 2,
    '② classinfo冷启动：force=true 强刷可穿透在飞去重并推进 _dataSeq');
  return failed - start;
}
/** 回放 B：教职工已有 viewClassId=2 无缓存，load -> classList -> _applyClass(sameCid) 必须正常出数不死锁 */
async function replayClassinfoStaffSameCid(src) {
  const start = failed;
  const { p, statQ, feeQ } = mkClassinfo(src, { classList: [{ id: 2, name: '2班' }] });
  p.setData({ viewClassId: 2 });
  p.load();
  check(statQ.length === 1 && feeQ.length === 1 && p._inflightCid === 2 && p.data.loading === true,
    '② classinfo教职工：load 先发 _loadClassData(2)、_inflightCid=2、loading=true');
  await tick();
  check(statQ.length === 1 && p._dataSeq === 1 && p._inflightCid === 2,
    '② classinfo教职工：classList->_applyClass(2) 命中同班在飞去重、不重复发请求且不推进 _dataSeq');
  statQ[0].d.resolve({ total: 50, groupA: 25, groupB: 25 });
  feeQ[0].d.resolve({ class: { balance: 300 } });
  await tick();
  check(!!p.data.stats && p.data.stats.total === 50 && p.data.feeBalance === 300 && p.data.loading === false && p._inflightCid === null,
    '② classinfo教职工：首发回包正常出数、不永久卡死骨架屏且 _inflightCid 清空');
  return failed - start;
}
/** 回放 C：force=true 穿透在飞去重，旧在途回包作废、新请求正常出数 */
async function replayClassinfoForce(src) {
  const start = failed;
  const { p, statQ, feeQ } = mkClassinfo(src);
  p.setData({ viewClassId: 2 });
  p._loadClassData(2);
  check(statQ.length === 1 && p._dataSeq === 1 && p._inflightCid === 2,
    '② classinfo force：首发请求发出、_dataSeq=1、_inflightCid=2');
  p._loadClassData(2, true);
  check(statQ.length === 2 && feeQ.length === 2 && p._dataSeq === 2,
    '② classinfo force：force=true 穿透在飞去重、推进 _dataSeq=2 发新请求');
  if (statQ.length < 2 || feeQ.length < 2) return failed - start;
  statQ[0].d.resolve({ total: 30 });
  feeQ[0].d.resolve({ class: { balance: 100 } });
  await tick();
  statQ[1].d.resolve({ total: 42 });
  feeQ[1].d.resolve({ class: { balance: 200 } });
  await tick();
  check(!!p.data.stats && p.data.stats.total === 42 && p.data.feeBalance === 200 && p.data.loading === false && p._inflightCid === null,
    '② classinfo force：旧回包(seq=1)被丢弃、新回包(seq=2)正常出数');
  return failed - start;
}

/* ==================== ③ fee ==================== */
async function replayFee(src) {
  const start = failed;
  const feeQ = [], listQ = [];
  const app = { globalData: { authChecked: true, profile: { groupTag: 'X', classId: 1 } }, track: { action() {} } };
  const def = loadDef(src, 'pkg-affairs/fee/index.js', {
    getApp: () => app,
    require: (id) => {
      if (id.indexOf('/utils/api') >= 0) return {
        feeSummary: (a) => { const d = defer(); feeQ.push({ a, d }); return d.p; },
        classList: () => { const d = defer(); listQ.push(d); return d.p; }
      };
      if (id.indexOf('/utils/util') >= 0) return BASE_UTIL;
      if (id.indexOf('theme') >= 0) return BASE_THEME;
      if (id.indexOf('fee-money') >= 0) return { topNotes: () => [] };
      if (id.indexOf('member-search') >= 0) return { matchName: () => true };
      return {};
    }
  });
  const p = mkCtx(def);
  p._refreshGroups = function () {};
  p._refreshPreview = function () {};
  p.onLoad({});
  p.setData({ feeViewClassId: 1, unbound: false });
  p._loadFee(true);
  p.setData({ feeViewClassId: 2 });
  p._loadFee(true);
  check(feeQ.length === 2, '③ fee并发：两班费用请求均发出');
  // 段 A：2 班先回、1 班迟到成功回包不得覆写 2 班余额
  feeQ[1].d.resolve({ class: { total: 200, expenseTotal: 0, balance: 200, records: [] }, league: { total: 0, expenseTotal: 0, balance: 0, records: [] } });
  await tick();
  feeQ[0].d.resolve({ class: { total: 100, expenseTotal: 0, balance: 100, records: [] }, league: { total: 0, expenseTotal: 0, balance: 0, records: [] } });
  await tick();
  check(p.data.failed === false && p._feeLoading === false && p.data.feeClass.balance === 200,
    '③ fee并发：1 班迟到成功回包不覆写 2 班余额与明细');
  // 段 B：旧班先失败，不得覆写 failed 态或提前清当前 _feeLoading，当前班后成功正常渲染
  p.setData({ feeViewClassId: 1 });
  p._loadFee(true);
  p.setData({ feeViewClassId: 2 });
  p._loadFee(true);
  feeQ[2].d.reject(new Error('1班超时'));
  await tick();
  check(p._feeLoading === true, '③ fee并发：旧班失败不提前清当前班 _feeLoading');
  feeQ[3].d.resolve({ class: { total: 300, expenseTotal: 0, balance: 300, records: [] }, league: { total: 0, expenseTotal: 0, balance: 0, records: [] } });
  await tick();
  check(p.data.failed === false && p._feeLoading === false && p.data.feeClass.balance === 300,
    '③ fee并发：1 班超时失败不覆写 2 班成功态');
  const before = p.data.feeViewClassId;
  p.onUnload();
  if (listQ[0]) listQ[0].resolve([{ id: 9 }]);
  await tick();
  check(p.data.feeViewClassId === before, '③ fee：卸载后 _loadFeeClassList 回包不 setData');
  return failed - start;
}

/* ==================== ④ leave ==================== */
async function replayLeave(src) {
  const start = failed;
  const rd = mkReady();
  const calls = { pending: 0, reviewed: 0 };
  const app = {
    globalData: { authChecked: false, profile: null, statusBarHeight: 20 },
    canApprove: () => false, ready: rd.ready
  };
  const def = loadDef(src, 'pkg-affairs/leave/index.js', {
    getApp: () => app,
    require: (id) => {
      if (id.indexOf('/utils/api') >= 0) return {
        leaveBoard: () => Promise.resolve({ list: [] }),
        leaveMyList: () => Promise.resolve([]),
        leavePending: () => Promise.resolve([]),
        leaveHistory: () => Promise.resolve([])
      };
      if (id.indexOf('/utils/util') >= 0) return BASE_UTIL;
      if (id.indexOf('theme') >= 0) return BASE_THEME;
      if (id.indexOf('course-quick-action') >= 0) return { parseLeavePrefill: () => ({ date: '', periods: [] }) };
      if (id.indexOf('leave-range-check') >= 0) return { calcEndDateByDays: () => '' };
      if (id.indexOf('leave-view-stats') >= 0) return {};
      return {};
    }
  });
  const p = mkCtx(def);
  p._loadPending = function () { calls.pending++; };
  p._loadReviewed = function () { calls.reviewed++; };
  p._loadMy = function () {};
  p._loadConflicts = function () {};
  p.onLoad({ tab: 'approve' });
  check(rd.subs === 1, '④ leave：冷启动订阅 app.ready');
  p.setData({ reasonIndex: 3, reasonIsOther: true, reasonNote: '实习证明' });
  ['', 'abc', '-1', '99', undefined, null].forEach((badI) => {
    p.onReasonTap({ currentTarget: { dataset: { i: badI } } });
  });
  check(p.data.reasonIndex === 3 && p.data.reasonNote === '实习证明',
    '④ leave：非法 dataset.i 不改事由下标、不清手填说明');
  p.onReasonTap({ currentTarget: { dataset: { i: '0' } } });
  check(p.data.reasonIndex === 0 && p.data.reasonIsOther === false && p.data.reasonNote === '',
    '④ leave：合法字符串下标仍走 _applyReason 同源口径');
  app.canApprove = () => true;
  app.globalData.authChecked = true;
  p.onUnload();
  if (rd.resolve) rd.resolve();
  await tick();
  check(p._unloaded === true && calls.pending === 0 && calls.reviewed === 0,
    '④ leave：onUnload 守卫阻断退出后审批权补刷与静默请求');
  return failed - start;
}

/* ==================== ⑤ manual / speech ==================== */
async function replayBoard(src, isManual) {
  const start = failed;
  const tag = isManual ? '⑤ manual' : '⑤ speech';
  const rd = mkReady();
  const q = [], writes = {};
  const app = {
    globalData: { authChecked: false, profile: null, statusBarHeight: 20, config: {} },
    track: { pageView() {} }, ready: rd.ready
  };
  const def = loadDef(src, isManual ? 'pkg-manage/manual/index.js' : 'pkg-manage/speech/index.js', {
    getApp: () => app,
    require: (id) => {
      if (id.indexOf('/utils/api') >= 0) return {
        scheduleManualBoard: (a) => { const d = defer(); q.push({ a, d }); return d.p; },
        speechBoard: (a) => { const d = defer(); q.push({ a, d }); return d.p; }
      };
      if (id.indexOf('/utils/util') >= 0) return BASE_UTIL;
      if (id.indexOf('/utils/mem') >= 0) return {
        read: (k) => writes[k] || null, write: (k, v) => { writes[k] = v; },
        keys: { manual: (w) => 'manual:' + w }, clear() {}
      };
      if (id.indexOf('swipe') >= 0) return { shift() {}, cancel() {} };
      if (id.indexOf('theme') >= 0) return BASE_THEME;
      if (id.indexOf('schedule-board-core') >= 0) return { initData: (o) => o };
      if (id.indexOf('schedule-gaps') >= 0) return {};
      return {};
    }
  });
  const p = mkCtx(def);
  p._applyView = function () {};
  p.onLoad();
  check(p.data.week === 1, tag + '：onLoad config 未就绪回落第 1 周');
  p.onShow();
  check(q.length === 0, tag + '：冷启动未提前用第 1 周打接口');
  app.globalData.config = { termStart: '2026-09-01', totalWeeks: 18, currentWeek: 15 };
  app.globalData.authChecked = true;
  if (rd.resolve) rd.resolve();
  await tick();
  check(p.data.week === 15 && p.data.totalWeeks === 18 && q.length === 1 && q[0].a.week === 15,
    tag + '：就绪后同步新 config 的 currentWeek/totalWeeks 并按第 15 周请求');
  q[0].d.resolve({ published: true, days: [{ tag: 'w15' }], roster: [], stats: {} });
  await tick();
  check(p.data.published === true && p.data.daysRaw[0].tag === 'w15', tag + '：第 15 周渲染');

  // 手动切到 16 周后 onShow 不弹回 15 周
  p._applyWeek(16);
  check(p._weekManual === true && p.data.week === 16, tag + '：手动切周置 _weekManual');
  p.onShow();
  check(p.data.week === 16, tag + '：手动切周后 onShow 不弹回 currentWeek');
  // 切周并发乱序：16 周先回，15 周迟到不得覆写当前页
  // 切周并发乱序：先发 15 周旧请求，再 _applyWeek(16) 发新请求；16 周先回、15 周迟到不得覆写当前页
  q.length = 0;
  p.setData({ week: 15 });
  p.load();
  p._applyWeek(16);
  q[1].d.resolve({ published: false, days: [{ tag: 'w16' }], roster: [], stats: {} });
  await tick();
  q[0].d.resolve({ published: true, days: [{ tag: 'w15-late' }], roster: [], stats: {} });
  await tick();
  check(p.data.published === false && p.data.daysRaw[0].tag === 'w16',
    tag + '：旧周慢回包不覆写当前周 daysRaw 与 published');
  p.onUnload();
  check(p._unloaded === true, tag + '：onUnload 置 _unloaded');
  return failed - start;
}

function mkBoardWithMem(src, isManual, store, q, app) {
  const def = loadDef(src, isManual ? 'pkg-manage/manual/index.js' : 'pkg-manage/speech/index.js', {
    getApp: () => app,
    require: (id) => {
      if (id.indexOf('/utils/api') >= 0) return {
        scheduleManualBoard: (a) => { const d = defer(); q.push({ a, d }); return d.p; },
        speechBoard: (a) => { const d = defer(); q.push({ a, d }); return d.p; }
      };
      if (id.indexOf('/utils/util') >= 0) return BASE_UTIL;
      if (id.indexOf('/utils/mem') >= 0) return {
        read: (k) => store[k] || null,
        write: (k, v) => { store[k] = v; },
        keys: { manual: (w) => 'manual:' + w },
        clear: (k) => { if (k) delete store[k]; else Object.keys(store).forEach((x) => delete store[x]); },
        invalidateSchedule: (w) => { delete store['manual:' + w]; }
      };
      if (id.indexOf('swipe') >= 0) return { shift() {}, cancel() {} };
      if (id.indexOf('theme') >= 0) return BASE_THEME;
      if (id.indexOf('schedule-board-core') >= 0) return { initData: (o) => o };
      if (id.indexOf('schedule-gaps') >= 0) return {};
      return {};
    }
  });
  const p = mkCtx(def);
  p._applyView = function () {};
  return p;
}
async function replayBoardMem(src, isManual) {
  const start = failed;
  const tag = isManual ? '⑤ manual' : '⑤ speech';
  const key = isManual ? 'manual:15' : 'speech:board:15';
  const store = {}, q = [];
  const app = {
    globalData: { authChecked: true, profile: {}, statusBarHeight: 20,
      config: { termStart: '2026-09-01', totalWeeks: 18, currentWeek: 15 } },
    track: { pageView() {} }, ready: () => Promise.resolve()
  };
  const p = mkBoardWithMem(src, isManual, store, q, app);
  p.onLoad();
  p.onShow();
  await tick();
  check(p.data.week === 15 && q.length === 1, tag + '缓存污染：就绪后按第 15 周发旧读 R1');
  if (isManual) p._invalidateDuty(); else p._invalidateSpeech();
  p.load();
  check(q.length === 2, tag + '缓存污染：写操作后新读 R2 发出');
  q[1].d.resolve({ published: true, days: [{ tag: 'fresh' }], roster: [], stats: {} });
  await tick();
  check(store[key] && store[key].days[0].tag === 'fresh', tag + '缓存污染：R2 先回写入新缓存');
  q[0].d.resolve({ published: false, days: [{ tag: 'stale' }], roster: [], stats: {} });
  await tick();
  check(store[key].days[0].tag === 'fresh' && p.data.daysRaw[0].tag === 'fresh',
    tag + '缓存污染：旧读 R1 迟到不把旧数据覆写回全局缓存');
  p.load();
  check(q.length === 3, tag + '缓存污染：卸载前发出在途请求 R3');
  p.onUnload();
  Object.keys(store).forEach((x) => delete store[x]);
  q[2].d.resolve({ published: false, days: [{ tag: 'old-account' }], roster: [], stats: {} });
  await tick();
  check(Object.keys(store).length === 0,
    tag + '缓存污染：卸载并切号清缓存后 R3 迟到不把旧账号数据写回全局 mem');
  return failed - start;
}

/** 反向变异：确保锚点唯一 + 退回原实现必翻红（M2） */
async function mutate(label, src, from, to, replay) {
  const before = failed;
  const cnt = src.split(from).length - 1;
  if (cnt !== 1) { bad(label + '：变异锚点应出现 1 次，实得 ' + cnt); return; }
  const delta = await replay(src.replace(from, to));
  failed = before;
  check(delta > 0, label + '：变异后翻红（门禁有牙）');
}

(async () => {
  console.log('===== check-daily-bug-20270102：每日巡检 5 处 + 1.1.0.6-rework-1 整改 3 处 + 1.1.0.6-rework-2 死锁整改 1 处（6 文件）真实回放 + 反向变异自证 =====');
  await replayAttCold(SRC.attendance);
  await replayAttSeq(SRC.attendance);
  await replayAttMembers(SRC.attendance);
  await replayClassinfo(SRC.classinfo);
  await replayClassinfoCacheSwitch(SRC.classinfo);
  await replayClassinfoColdStart(SRC.classinfo);
  await replayClassinfoStaffSameCid(SRC.classinfo);
  await replayClassinfoForce(SRC.classinfo);
  await replayFee(SRC.fee);
  await replayLeave(SRC.leave);
  await replayBoard(SRC.manual, true);
  await replayBoard(SRC.speech, false);
  await replayBoardMem(SRC.manual, true);
  await replayBoardMem(SRC.speech, false);

  await mutate('变异1a attendance 退回 authChecked 未判直接踢出', SRC.attendance,
    '    const deferred = !!(app && app.globalData && app.globalData.authChecked === false\n      && typeof app.ready === \'function\');',
    '    const deferred = false;', replayAttCold);
  await mutate('变异1b attendance 去掉 _loadSessions 代次守卫', SRC.attendance,
    '      .then((r) => {\n        if (this._unloaded || seq !== this._sessSeq) return;\n        // 保洁课次',
    '      .then((r) => {\n        // 保洁课次', replayAttSeq);
  await mutate('变异1c attendance 去掉 _loadAttendance 代次守卫', SRC.attendance,
    '        if (this._unloaded || seq !== this._attSeq) return;\n        const map = {};',
    '        const map = {};', replayAttSeq);
  await mutate('变异2a classinfo 去掉 memberStats 回包守卫', SRC.classinfo,
    '      .then((r) => {\n        if (!ok()) return;\n        this._inflightCid = null;',
    '      .then((r) => {\n        this._inflightCid = null;', replayClassinfo);
  await mutate('变异2b classinfo feeSummary 退回无守卫且跨班混拼缓存', SRC.classinfo,
    '      .then((r) => {\n        if (!ok()) return;\n        const c = (r && r.class) || {};\n        const feeBalance = (c.balance != null ? Number(c.balance) : null);\n        slot.feeBalance = feeBalance;\n        mem.write(key, slot);',
    '      .then((r) => {\n        const c = (r && r.class) || {};\n        const feeBalance = (c.balance != null ? Number(c.balance) : null);\n        mem.write(key, { stats: this.data.stats, feeBalance });', replayClassinfo);
  await mutate('变异3a fee 去掉 _feeSeq 成功态守卫', SRC.fee,
    '        if (this._destroyed || seq !== this._feeSeq) return;\n        this._feeLoading = false;\n        const feeClass',
    '        this._feeLoading = false;\n        const feeClass', replayFee);
  await mutate('变异3b fee 失败分支退回覆写 failed:true', SRC.fee,
    '        if (this._destroyed || seq !== this._feeSeq) return;\n        this._feeLoading = false;\n        // 不吞',
    '        this._feeLoading = false;\n        // 不吞', replayFee);
  await mutate('变异4a leave onReasonTap 退回 Number(raw || 0)', SRC.leave,
    "    if (!/^\\d+$/.test(t)) return;\n    const i = Number(t);\n    if (i < 0 || i >= REASON_OPTS.length) return;",
    '    const i = Number((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.i) || 0);',
    replayLeave);
  await mutate('变异4b leave 去掉 onUnload 卸载守卫', SRC.leave,
    '  onUnload() { this._unloaded = true; theme.unmount(this); },',
    '  onUnload() { theme.unmount(this); },', replayLeave);
  await mutate('变异5a manual 去掉就绪同步 config', SRC.manual,
    '      if (!this._weekManual) this._syncConfigFromApp();',
    '      // 漏同步 config', async (s) => replayBoard(s, true));
  await mutate('变异5b speech 去掉 load 切周代次守卫', SRC.speech,
    '        if (this._unloaded || seq !== this._loadSeq) return;\n        mem.write(key, r);\n        this._paint(r);',
    '        if (this._unloaded) return;\n        mem.write(key, r);\n        this._paint(r);', async (s) => replayBoard(s, false));
  await mutate('变异6a classinfo 退回 rework-1 死锁（_dataSeq++ 放回去重前 + 去重不判 !force）', SRC.classinfo,
    '  _loadClassData(classId, force) {\n    const cid = Number(classId) || 0;\n    this._syncNoticeBadge(cid);\n    const arg = classId ? { classId } : {};\n    const key = mem.keys.classinfo(cid);\n    const cached = mem.read(key);\n    if (cached) this.setData({ loading: false, stats: cached.stats, feeBalance: cached.feeBalance });\n    const now = Date.now();\n    // 新鲜缓存命中早退：推进代次作废先前在途回包并清在飞标记，防切班慢回包覆写当前班（M3/M5）\n    if (!force && cached && this._lastClassId === cid && this._lastLoad && now - this._lastLoad < STALE_MS) {\n      this._dataSeq = (this._dataSeq || 0) + 1;\n      this._inflightCid = null;\n      return;\n    }\n    const hasContent = !!this._hasData;\n    if (!hasContent && !cached) this.setData({ loading: true });\n    // 同班在飞去重：不推进 _dataSeq（否则作废首发请求回包致永久骨架屏死锁），force 可穿透\n    if (!force && this._inflightCid === cid) return;\n    const seq = (this._dataSeq = (this._dataSeq || 0) + 1);\n    this._inflightCid = cid;\n    const ok = () => !this._unloaded && seq === this._dataSeq\n      && (Number(this.data.viewClassId) || 0) === cid;',
    '  _loadClassData(classId, force) {\n    const seq = (this._dataSeq = (this._dataSeq || 0) + 1);\n    const cid = Number(classId) || 0;\n    this._syncNoticeBadge(cid);\n    const arg = classId ? { classId } : {};\n    const key = mem.keys.classinfo(cid);\n    const cached = mem.read(key);\n    if (cached) this.setData({ loading: false, stats: cached.stats, feeBalance: cached.feeBalance });\n    const now = Date.now();\n    if (!force && cached && this._lastClassId === cid && this._lastLoad && now - this._lastLoad < STALE_MS) {\n      this._inflightCid = null;\n      return;\n    }\n    const hasContent = !!this._hasData;\n    if (!hasContent && !cached) this.setData({ loading: true });\n    if (this._inflightCid === cid) return;\n    this._inflightCid = cid;\n    const ok = () => !this._unloaded && seq === this._dataSeq\n      && (Number(this.data.viewClassId) || 0) === cid;',
    replayClassinfoColdStart);
  await mutate('变异6b classinfo 新鲜缓存早退不清 _inflightCid', SRC.classinfo,
    '    if (!force && cached && this._lastClassId === cid && this._lastLoad && now - this._lastLoad < STALE_MS) {\n      this._dataSeq = (this._dataSeq || 0) + 1;\n      this._inflightCid = null;\n      return;\n    }',
    '    if (!force && cached && this._lastClassId === cid && this._lastLoad && now - this._lastLoad < STALE_MS) {\n      this._dataSeq = (this._dataSeq || 0) + 1;\n      return;\n    }',
    replayClassinfoCacheSwitch);
  await mutate('变异7 manual mem.write 退回守卫之前污染全局缓存', SRC.manual,
    '        if (this._unloaded || seq !== this._loadSeq) return;\n        mem.write(key, r);\n        this._paint(r);',
    '        mem.write(key, r);\n        if (this._unloaded || seq !== this._loadSeq) return;\n        this._paint(r);',
    async (s) => replayBoardMem(s, true));
  await mutate('变异8 speech mem.write 退回守卫之前污染全局缓存', SRC.speech,
    '        if (this._unloaded || seq !== this._loadSeq) return;\n        mem.write(key, r);\n        this._paint(r);',
    '        mem.write(key, r);\n        if (this._unloaded || seq !== this._loadSeq) return;\n        this._paint(r);',
    async (s) => replayBoardMem(s, false));
  await mutate('变异9 manual 去掉 _unloaded 守卫致卸载切号污染', SRC.manual,
    '        if (this._unloaded || seq !== this._loadSeq) return;\n        mem.write(key, r);\n        this._paint(r);',
    '        if (seq !== this._loadSeq) return;\n        mem.write(key, r);\n        this._paint(r);',
    async (s) => replayBoardMem(s, true));
  await mutate('变异10 attendance _loadMembers 去掉 then 卸载守卫', SRC.attendance,
    '      .then((list) => {\n        if (this._unloaded) return;\n        const rows = (list || [])',
    '      .then((list) => {\n        const rows = (list || [])', replayAttMembers);
  await mutate('变异11 attendance _loadMembers catch 退回空 catch', SRC.attendance,
    "      .catch((e) => {\n        if (this._unloaded) return;\n        console.error('[attendance] memberList failed', e && e.stack ? e.stack : e);\n        this.setData({ members: [], loading: false }, () => this._decorate());\n      });",
    '      .catch(() => this.setData({ members: [], loading: false }, () => this._decorate()));',
    replayAttMembers);
  await mutate('变异12 classinfo 仅把 _dataSeq++ 放回同班去重前（保持 !force 与早退推进）必死锁翻红', SRC.classinfo,
    '  _loadClassData(classId, force) {\n    const cid = Number(classId) || 0;\n    this._syncNoticeBadge(cid);\n    const arg = classId ? { classId } : {};\n    const key = mem.keys.classinfo(cid);\n    const cached = mem.read(key);\n    if (cached) this.setData({ loading: false, stats: cached.stats, feeBalance: cached.feeBalance });\n    const now = Date.now();\n    // 新鲜缓存命中早退：推进代次作废先前在途回包并清在飞标记，防切班慢回包覆写当前班（M3/M5）\n    if (!force && cached && this._lastClassId === cid && this._lastLoad && now - this._lastLoad < STALE_MS) {\n      this._dataSeq = (this._dataSeq || 0) + 1;\n      this._inflightCid = null;\n      return;\n    }\n    const hasContent = !!this._hasData;\n    if (!hasContent && !cached) this.setData({ loading: true });\n    // 同班在飞去重：不推进 _dataSeq（否则作废首发请求回包致永久骨架屏死锁），force 可穿透\n    if (!force && this._inflightCid === cid) return;\n    const seq = (this._dataSeq = (this._dataSeq || 0) + 1);\n    this._inflightCid = cid;',
    '  _loadClassData(classId, force) {\n    const seq = (this._dataSeq = (this._dataSeq || 0) + 1);\n    const cid = Number(classId) || 0;\n    this._syncNoticeBadge(cid);\n    const arg = classId ? { classId } : {};\n    const key = mem.keys.classinfo(cid);\n    const cached = mem.read(key);\n    if (cached) this.setData({ loading: false, stats: cached.stats, feeBalance: cached.feeBalance });\n    const now = Date.now();\n    if (!force && cached && this._lastClassId === cid && this._lastLoad && now - this._lastLoad < STALE_MS) {\n      this._dataSeq = (this._dataSeq || 0) + 1;\n      this._inflightCid = null;\n      return;\n    }\n    const hasContent = !!this._hasData;\n    if (!hasContent && !cached) this.setData({ loading: true });\n    if (!force && this._inflightCid === cid) return;\n    this._inflightCid = cid;',
    replayClassinfoColdStart);
  await mutate('变异13 classinfo 同班在飞去重去掉 !force（force=true 无法穿透）必翻红', SRC.classinfo,
    '    if (!force && this._inflightCid === cid) return;\n    const seq = (this._dataSeq = (this._dataSeq || 0) + 1);',
    '    if (this._inflightCid === cid) return;\n    const seq = (this._dataSeq = (this._dataSeq || 0) + 1);',
    replayClassinfoForce);

  console.log(failed === 0
    ? '✅ check-daily-bug-20270102 全部通过（14 组真实回放 + 20 组反向变异全抓）'
    : '❌ check-daily-bug-20270102 失败 ' + failed + ' 项');
  process.exit(failed === 0 ? 0 : 1);
})();
