#!/usr/bin/env node
/**
 * 门禁：4 处冷启动异步登录就绪补刷与状态同源（2027-01-01 每日巡检 + 1.1.0.3-rework-1 就地整改）
 * ============================================================
 * 锁住 daily-bug-20270101-1 的 4 处纯前端实锤缺陷与 rework-1 的 2 项必改缺陷，
 * vm 真加载生产源码回放「无缓存冷启动 authChecked=false → 登录就绪 app.ready → 权限/数据翻真」。
 * ⚠️ app.ready() 生产定义为无参 Promise 方法（miniprogram/app.js:575），本门禁所有回放桩
 *    严格使用无参 Promise 契约 ready: () => new Promise(...)，严禁接收 cb 参数；
 *    任一业务处退回 app.ready(() => ...) 回调写法，因回调永不触发而必翻红（M2 零假绿）。
 *   ① pkg-affairs/fee：_loadFee 成功同步重算 feeNoteCaps + 补刷预览 / 切班清 feeSearch / 订阅 app.ready().then
 *   ② pkg-affairs/notice：_syncRole 单一真源 + onLoad 之后订阅 app.ready().then 先刷角色再 load 解卡骨架屏
 *   ③ pages/classinfo：第 5 个 Tab 页订阅 app.ready().then 补刷身份与待审批 + 教职工冷启动并发乱序不覆盖班名
 *   ④ pkg-tools/components/tool-source：attached 订阅 app.ready().then 重算请假开关与名单管理权并补拉
 * 用法：node scripts/check-cold-start-ready.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const APP_SRC = fs.readFileSync(path.join(ROOT, 'miniprogram/app.js'), 'utf8');
const FEE_SRC = fs.readFileSync(path.join(ROOT, 'miniprogram/pkg-affairs/fee/index.js'), 'utf8');
const NOTICE_SRC = fs.readFileSync(path.join(ROOT, 'miniprogram/pkg-affairs/notice/index.js'), 'utf8');
const CLASSINFO_SRC = fs.readFileSync(path.join(ROOT, 'miniprogram/pages/classinfo/index.js'), 'utf8');
const TOOLSOURCE_SRC = fs.readFileSync(path.join(ROOT, 'miniprogram/pkg-tools/components/tool-source/index.js'), 'utf8');
const FEE_MONEY = require(path.join(ROOT, 'miniprogram/pkg-affairs/utils/fee-money.js'));

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const check = (c, m) => (c ? ok(m) : bad(m));
const tick = async (n) => { for (let i = 0; i < (n || 4); i++) await Promise.resolve(); };

/** 严格无参 Promise 契约桩：绝不接收 cb 参数（与生产 app.js ready() 一致） */
function mkReady() {
  const st = { subs: 0, resolve: null };
  st.ready = () => {
    st.subs++;
    return new Promise((resolve) => { st.resolve = resolve; });
  };
  return st;
}

function loadDef(src, filename, box) {
  let def = null;
  const ctx = Object.assign({
    module: { exports: {} }, exports: {}, console,
    Object, String, Array, Number, Math, Date, RegExp, JSON, Promise, Map, Set, Boolean,
    setTimeout, clearTimeout,
    Page: (o) => { def = o; },
    Component: (o) => { def = o; },
    getApp: () => null,
    wx: { showToast() {}, setClipboardData() {}, hideLoading() {}, showLoading() {} }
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

/* ---------------- 缺陷 1：班费页 ---------------- */
const FEE_FUND = {
  total: 40, expenseTotal: 8.8, balance: 31.2,
  records: [
    { id: 1, amount: 4.4, note: '班会水果', images: [], operatorName: '张三', createdAt: '2027-01-01 10:00:00' },
    { id: 2, amount: 4.4, note: '班会水果', images: [], operatorName: '张三', createdAt: '2027-01-01 11:00:00' }
  ]
};

async function replayFee(src) {
  const start = failed;
  const calls = { feeSummary: [], preview: 0 };
  const rd = mkReady();
  const app = {
    globalData: { authChecked: false, profile: null, statusBarHeight: 20 },
    isSuper: () => false,
    track: { action() {} },
    ready: rd.ready
  };
  const def = loadDef(src, 'pkg-affairs/fee/index.js', {
    getApp: () => app,
    require: (id) => {
      if (id.indexOf('fee-money') >= 0) return FEE_MONEY;
      if (id.indexOf('/utils/api') >= 0) return {
        feeSummary: (arg) => { calls.feeSummary.push(arg); return Promise.resolve({ class: FEE_FUND, league: { total: 0, expenseTotal: 0, balance: 0, records: [] } }); },
        classList: () => Promise.resolve([])
      };
      if (id.indexOf('/utils/util') >= 0) return { feeRights: () => ({ canManageClass: false, canManageLeague: false }), toast() {}, readonlyBlocked: () => false };
      if (id.indexOf('theme') >= 0) return { rootClass: () => '', mount() {}, unmount() {} };
      if (id.indexOf('member-search') >= 0) return { matchName: () => true };
      return {};
    }
  });
  const p = mkCtx(def);
  p._refreshPreview = function () { calls.preview++; };
  p._refreshGroups = function () {};

  p.onLoad({});
  p.onShow();
  check(rd.subs === 1, '① fee：无缓存冷启动订阅 app.ready（无参 Promise 契约）');
  check(p.data.unbound === true && calls.feeSummary.length === 0, '① fee：未绑定时 _loadFee 直接 return，不空打接口');

  // 登录就绪
  app.globalData.profile = { groupTag: 'A', position: '生活委员', classId: 3 };
  app.globalData.authChecked = true;
  if (rd.resolve) rd.resolve();
  await tick(6);
  check(calls.feeSummary.length >= 1, '① fee：auth.ready 就绪后重拉费用');
  check((p.data.feeNoteCaps || [])[0] === '班会水果',
    '① fee：_loadFee 成功同步重算 feeNoteCaps 为真实高频备注（非 6 个兜底词）');
  check(calls.preview >= 1, '① fee：_loadFee 成功回调补调 _refreshPreview');
  p.data.feeSearch = '班会水果';
  p.onFeeClassPick({ detail: { id: 2 } });
  check(p.data.feeSearch === '', '① fee：onFeeClassPick 切班同步清空 feeSearch');
  return failed - start;
}

/* ---------------- 缺陷 2：通知页 ---------------- */
async function replayNotice(src) {
  const start = failed;
  const rd = mkReady();
  const pending = [];
  const app = {
    globalData: { authChecked: false, demo: false, statusBarHeight: 20 },
    isSuper: () => false, isAdmin: () => false, canApprove: () => false,
    track: { pageView() {} },
    ready: rd.ready
  };
  const def = loadDef(src, 'pkg-affairs/notice/index.js', {
    getApp: () => app,
    require: (id) => {
      if (id.indexOf('/utils/api') >= 0) return {
        msgList: () => new Promise((resolve) => { pending.push(resolve); }),
        noticeReadAck: () => Promise.resolve({})
      };
      if (id.indexOf('notice-unread-copy') >= 0) return { emptyTextOf: () => ({ title: '', desc: '' }) };
      if (id.indexOf('notice-timeline') >= 0) return { withTimeline: (l) => l || [] };
      if (id.indexOf('notice-star') >= 0) return { readStars: () => [], reconcileStars: () => [], starSetOf: () => ({}), isStarred: () => false, toggleStar: () => [] };
      if (id.indexOf('/utils/notice') >= 0) return { read: () => null, toItems: (l) => (l || []).slice(), write() {} };
      if (id.indexOf('theme') >= 0) return { rootClass: () => '', mount() {}, unmount() {} };
      return {};
    }
  });
  const p = mkCtx(def);
  p._refreshSubTip = function () {};
  p._visible = function () { return (this._all || []).slice(); };
  p._deriveSummary = function () { return {}; };
  p._syncCounts = function () {};
  p._measureStack = function (cb) { if (cb) cb(); };
  p._applyPile = function () {};
  p._loadRecycleCount = function () {};

  p.onLoad({});
  check(rd.subs === 1, '② notice：无缓存冷启动订阅 app.ready（无参 Promise 契约）');
  check(p.data.canPublish === false && p.data.canApprove === false, '② notice：首帧权限为 false');
  check(pending.length === 1 && p.data.loading === true, '② notice：onLoad 发起 cid=0 在途请求并置 loading');

  // 登录就绪：真实班号 3、班长/发布与审批权翻真
  app.globalData.profile = { classId: 3, groupTag: 'A' };
  app.globalData.authChecked = true;
  app.isAdmin = () => true;
  app.canApprove = () => true;
  if (rd.resolve) rd.resolve();
  await tick(6);
  check(pending.length === 2, '② notice：auth.ready 先刷角色再 load 重拉');
  check(p.data.canPublish === true && p.data.canApprove === true, '② notice：就绪后发布/审批权翻真（_syncRole 生效）');

  // 旧 cid=0 请求回包必须被 _loadGen 作废，随后新请求回包解卡骨架屏
  if (pending[0]) pending[0]([]);
  check(p.data.loading === true, '② notice：早先 cid=0 在途回包被代次守卫丢弃');
  if (pending[1]) pending[1]([{ id: 101, title: '新班通知' }]);
  await tick(6);
  check(p.data.loading === false && (p.data.list || []).length === 1, '② notice：真实 classId 回包解除 loading 骨架屏');
  return failed - start;
}

/* ---------------- 缺陷 3：班级信息页 ---------------- */
function mkClassinfoDef(src, app, rd, opt) {
  const o = opt || {};
  return loadDef(src, 'pages/classinfo/index.js', {
    getApp: () => app,
    require: (id) => {
      if (id.indexOf('page-anim') >= 0) return { playReady() {} };
      if (id.indexOf('theme') >= 0) return { rootClass: () => '', mount() {}, unmount() {} };
      if (id.indexOf('/utils/api') >= 0) return {
        classList: () => o.classList ? o.classList() : Promise.resolve([]),
        memberStats: () => Promise.resolve({}),
        feeSummary: () => Promise.resolve({}),
        classCountdownList: () => Promise.resolve([]),
        leavePending: () => Promise.resolve([])
      };
      if (id.indexOf('/utils/notice') >= 0) return { read: () => [], unackedCount: () => 0 };
      if (id.indexOf('countdown-proximity') >= 0) return { enrichCountdowns: (l) => l || [] };
      if (id.indexOf('/utils/mem') >= 0) return {
        read: () => null,
        write: (k, v) => { if (o.onWrite) o.onWrite(k, v); },
        keys: { classList: () => 'cl', myClass: (id) => 'mc:' + id, classinfo: () => 'ci' }
      };
      return { classNameOf: (c) => (c && c.name) || '', sortClasses: (l) => l || [], toast() {}, seqOf: () => 0 };
    }
  });
}

async function replayClassinfo(src) {
  const start = failed;
  const rd = mkReady();
  let loadCalls = 0;
  let pendingCalls = 0;
  let canApproveNow = false;
  const app = {
    globalData: { authChecked: false, profile: null, statusBarHeight: 20 },
    isSuper: () => false,
    canApprove: () => canApproveNow,
    setTabBar() {},
    ready: rd.ready
  };
  const def = mkClassinfoDef(src, app, rd);
  const p = mkCtx(def);
  p._loadPending = function () { pendingCalls++; };
  p.loadCountdowns = function () {};
  const realLoad = p.load.bind(p);
  p.load = function () { loadCalls++; return realLoad(); };

  p.onShow();
  check(rd.subs === 1, '③ classinfo：第 5 个 Tab 页订阅 app.ready（无参 Promise 契约）');
  const before = loadCalls;
  app.globalData.profile = { groupTag: 'X', classId: 3 };
  app.isSuper = () => true;
  canApproveNow = true;
  app.globalData.authChecked = true;
  if (rd.resolve) rd.resolve();
  await tick(6);
  check(loadCalls > before, '③ classinfo：auth.ready 就绪后补跑 load()');
  check(p.data.isStaff === true && p.data.canApprove === true && pendingCalls >= 1,
    '③ classinfo：就绪后身份/审批权翻真并补拉待审批');
  return failed - start;
}

/** 缺陷 2（rework-1）：教职工（member.classId=0，管多班）无缓存冷启动并发乱序回放。
 *  首帧 isStaff=false 的普通成员 classList 若晚于登录就绪后教职工 fetchList 返回，
 *  不得把已渲染的班名覆盖成空串，也不得写脏 myClass(0) 缓存。 */
async function replayClassinfoStaffRace(src) {
  const start = failed;
  const rd = mkReady();
  const classListPending = [];
  const myClassWrites = [];
  const app = {
    globalData: { authChecked: false, profile: null, statusBarHeight: 20 },
    isSuper: () => false,
    canApprove: () => false,
    setTabBar() {},
    ready: rd.ready
  };
  const def = mkClassinfoDef(src, app, rd, {
    classList: () => new Promise((resolve) => { classListPending.push(resolve); }),
    onWrite: (k, v) => { if (String(k).indexOf('mc:') === 0) myClassWrites.push([k, v]); }
  });
  const p = mkCtx(def);
  p._loadPending = function () {};
  p.loadCountdowns = function () {};
  p._loadClassData = function () {};
  p._applyClass = function (sel, chips) {
    const c = (chips || []).find(x => x.id === sel) || (chips || [])[0];
    if (c) this._setClassName({ className: c.name, isOtherClass: false });
  };

  p.onShow();
  await tick(2);
  check(classListPending.length === 1, '⑤ classinfo并发：首帧 isStaff=false 进入普通成员分支发 classList');

  // 登录就绪：教职工（classId=0，管多班），fetchList 先返回并渲染真实班名
  app.globalData.profile = { id: 0, classId: 0, groupTag: 'X' };
  app.isSuper = () => true;
  app.globalData.authChecked = true;
  if (rd.resolve) rd.resolve();
  await tick(6);
  check(classListPending.length === 2, '⑤ classinfo并发：就绪后教职工 fetchList 发第二次 classList');
  if (classListPending[1]) classListPending[1]([{ id: 101, name: '示例专业B1班班' }, { id: 102, name: '小学教育示例班级B' }]);
  await tick(6);
  check(p.data.className === '示例专业B1班班' && p.data.isOtherClass === false,
    '⑤ classinfo并发：教职工 fetchList 渲染真实班名');

  // 首帧普通成员 classList 迟到回包（多班 rows，myId=0）不得覆盖班名、不得写脏 myClass(0)
  if (classListPending[0]) classListPending[0]([{ id: 101, name: '示例专业B1班班' }, { id: 102, name: '小学教育示例班级B' }]);
  await tick(6);
  check(p.data.className === '示例专业B1班班' && p.data.isOtherClass === false,
    '⑤ classinfo并发：迟到普通成员 classList 不覆盖已渲染班名与 isOtherClass');
  check(myClassWrites.length === 0, '⑤ classinfo并发：不写脏 myClass(0) 缓存');
  return failed - start;
}

/* ---------------- 缺陷 4：数据源组件 ---------------- */
async function replayToolSource(src) {
  const start = failed;
  const rd = mkReady();
  const calls = { memberList: [], leaveBoard: 0 };
  const app = {
    globalData: { authChecked: false, profile: {} },
    isSuper: () => false, canLeave: () => false,
    ready: rd.ready
  };
  const def = loadDef(src, 'pkg-tools/components/tool-source/index.js', {
    getApp: () => app,
    require: (id) => {
      if (id.indexOf('/utils/api') >= 0) return {
        memberList: (payload) => { calls.memberList.push(payload); return Promise.resolve([]); },
        leaveBoard: () => { calls.leaveBoard++; return Promise.resolve({ list: [] }); }
      };
      if (id.indexOf('random-tools') >= 0) return { readCustom: () => '', readPresets: () => [], orderedMembers: (r) => r };
      return { toast() {}, seqOf: () => 0, matchName: () => true };
    }
  });
  const p = mkCtx(def);
  p.properties = { mode: 'class', classId: 2 };
  p._emit = function () {};
  p.lifetimes.attached.call(p);
  check(rd.subs === 1, '④ tool-source：attached 订阅 app.ready（无参 Promise 契约）');
  check(p.data.canLeaveView === false && calls.memberList.length === 1
    && calls.memberList[0].public === 'read' && calls.memberList[0].classId === 2,
    '④ tool-source：冷启动未登录发 public=read、请假开关关闭');
  check(calls.leaveBoard === 0, '④ tool-source：普通视角不发请假看板请求（隐私红线）');

  app.globalData.profile = { groupTag: 'X', classId: 2 };
  app.isSuper = () => true;
  app.canLeave = () => true;
  app.globalData.authChecked = true;
  if (rd.resolve) rd.resolve();
  await tick(6);
  check(p.data.canLeaveView === true && calls.leaveBoard === 1,
    '④ tool-source：就绪后请假开关翻真并补拉请假看板');
  check(calls.memberList.length >= 2 && calls.memberList[1].public === 'manage' && calls.memberList[1].classId === 2,
    '④ tool-source：名单管理权翻真后按班补发 public=manage（跨班权限不失步）');
  return failed - start;
}

(async () => {
  console.log('===== check-cold-start-ready：4 处冷启动异步登录就绪补刷 + 教职工并发班名守卫 =====');
  check(/ready\(\)\s*\{\s*return\s+this\._ready\s*\|\|\s*Promise\.resolve\(this\.globalData\);?\s*\}/.test(APP_SRC),
    '⓪ 生产真源：miniprogram/app.js ready() 为无参 Promise 方法');
  await replayFee(FEE_SRC);
  await replayNotice(NOTICE_SRC);
  await replayClassinfo(CLASSINFO_SRC);
  await replayClassinfoStaffRace(CLASSINFO_SRC);
  await replayToolSource(TOOLSOURCE_SRC);

  /** 反向内存变异自证：每处退回原实现必须翻红（M2） */
  async function mutate(label, src, from, to, replay) {
    const before = failed;
    if (src.indexOf(from) < 0) { bad(label + '：变异锚点未命中'); return; }
    const delta = await replay(src.replace(from, to));
    failed = before;
    check(delta > 0, label + '：变异后翻红（门禁有牙）');
  }
  await mutate('变异1a fee 去掉 _loadFee 同步重算 feeNoteCaps', FEE_SRC,
    '          feeNoteCaps: feeMoney.topNotes(feeActive && feeActive.records, 6)\n', '', replayFee);
  await mutate('变异1b fee 切班不清 feeSearch', FEE_SRC,
    ", feeSearch: '' }); // 切班清搜索词，防旧班备注过滤新班明细（M1/M5）", ' });', replayFee);
  await mutate('变异1c fee 订阅退回 app.ready(() => ...) 回调式', FEE_SRC,
    '      app.ready().then(() => {', '      app.ready(() => {', replayFee);
  await mutate('变异2a notice 订阅退回 app.ready(() => ...) 回调式', NOTICE_SRC,
    '      app.ready().then(() => {', '      app.ready(() => {', replayNotice);
  await mutate('变异2b notice 就绪回调漏掉 _syncRole', NOTICE_SRC,
    "this._syncRole();\n        this.load();", 'this.load();', replayNotice);
  await mutate('变异3a classinfo 订阅退回 app.ready(() => ...) 回调式', CLASSINFO_SRC,
    '      app.ready().then(() => { if (!this._unloaded) this.load(); })',
    '      app.ready(() => { if (!this._unloaded) this.load(); })', replayClassinfo);
  await mutate('变异4a tool-source 订阅退回 app.ready(() => ...) 回调式', TOOLSOURCE_SRC,
    '        app.ready().then(() => {', '        app.ready(() => {', replayToolSource);
  await mutate('变异4b tool-source 去掉 attached 的 app.ready 订阅', TOOLSOURCE_SRC,
    "      if (!this._readyBound && app && app.globalData && app.globalData.authChecked === false && typeof app.ready === 'function') {",
    '      if (false) {', replayToolSource);
  await mutate('变异4c tool-source 就绪后不补拉成员名单', TOOLSOURCE_SRC,
    '          if (nowManage !== prevManage) this._loadMembers();', '', replayToolSource);
  // 并发守卫是「isStaff 早退 + 空名不覆写 + memberId && name 写缓存」三层递进防护，
  // 单独去掉一层仍被后续层兜住，故按「整体退回原实现」做反向变异确保必翻红（M2）
  {
    const before = failed;
    const from = "        if (this.data.isStaff) return;\n";
    const from2 = '        if (memberId && name) mem.write(mem.keys.myClass(memberId), name);\n        // 空班名不覆盖已渲染的 className，也不写脏 myClass(0) 缓存\n        if (!name && this.data.className) return;\n';
    const to2 = '        if (name) mem.write(mem.keys.myClass(memberId), name);\n';
    if (CLASSINFO_SRC.indexOf(from) < 0 || CLASSINFO_SRC.indexOf(from2) < 0) {
      bad('变异5 classinfo 并发守卫：变异锚点未命中');
    } else {
      const mutated = CLASSINFO_SRC.replace(from, '').replace(from2, to2);
      const delta = await replayClassinfoStaffRace(mutated);
      failed = before;
      check(delta > 0, '变异5 classinfo 并发守卫整体退回原实现必红（门禁有牙）');
    }
  }

  console.log(failed === 0
    ? '✅ check-cold-start-ready 全部通过（4 处真实回放 + 教职工并发乱序回放 + 11 组反向变异全抓）'
    : '❌ check-cold-start-ready 失败 ' + failed + ' 项');
  process.exit(failed === 0 ? 0 : 1);
})();
