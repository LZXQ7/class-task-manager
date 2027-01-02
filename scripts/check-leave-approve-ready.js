#!/usr/bin/env node
/**
 * 门禁：请假页冷启动异步登录就绪后补刷审批权（2026-12-31 每日巡检缺陷4）
 * ============================================================
 * 根因：onLoad 同步读 app.canApprove()，冷启动 authChecked===false 时恒拿 false，
 *   segOpts 仅 1 项且 tab=approve 降级为 apply，全程未订阅 app.ready() 补刷（M1/M5）。
 * vm 真加载生产源码回放「冷启动 → 登录就绪 → 审批权翻真」，末尾反向变异自证（M2）。
 * 用法：node scripts/check-leave-approve-ready.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const PAGE_SRC = fs.readFileSync(path.join(ROOT, 'miniprogram/pkg-affairs/leave/index.js'), 'utf8');

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const check = (c, m) => (c ? ok(m) : bad(m));

function loadPage(pageSrc, app) {
  let def = null;
  const box = {
    module: { exports: {} }, exports: {}, console,
    Object, String, Array, Number, Math, Date, RegExp, JSON, Promise,
    Page: (o) => { def = o; },
    getApp: () => app,
    wx: { showToast() {}, setClipboardData() {} },
    require: (id) => {
      if (id.indexOf('course-quick-action') >= 0) return { parseLeavePrefill: () => ({ date: '', periods: [] }) };
      if (id.indexOf('leave-range-check') >= 0) return { daysLabelOf: () => '' };
      if (id.indexOf('leave-view-stats') >= 0) return { MY_FILTERS: [], filterMyList: (a) => a || [], filterReviewByRange: (a) => (Array.isArray(a) ? a : []), mySummaryOf: () => ({}), reviewStatsOf: () => ({}) };
      if (id.indexOf('member-search') >= 0) return { matchName: () => false };
      if (id.indexOf('theme') >= 0) return { rootClass: () => '', mount() {}, unmount() {} };
      if (id.indexOf('/utils/api') >= 0) return {};
      return { toast() {}, confirm: () => Promise.resolve(true) };
    }
  };
  vm.runInNewContext(pageSrc, box, { filename: 'pkg-affairs/leave/index.js' });
  return def;
}

function mkCtx(def) {
  const p = Object.assign({}, def);
  p.data = Object.assign({}, def.data);
  p.setData = function (patch, cb) { Object.assign(this.data, patch); if (typeof cb === 'function') cb(); };
  p._calls = { pending: 0, reviewed: 0, conflicts: 0 };
  p._loadConflicts = function () { this._calls.conflicts++; };
  p._loadPending = function () { this._calls.pending++; };
  p._loadReviewed = function () { this._calls.reviewed++; };
  p._loadMy = function () {};
  return p;
}

/** 回放：冷启动 authChecked=false → 登录就绪 canApprove 翻真 */
async function replay(pageSrc, opts) {
  const start = failed;
  const o = opts || {};
  let canApproveNow = !!o.initApprove;
  let resolveReady = null;
  const app = {
    globalData: { authChecked: o.authChecked === undefined ? false : o.authChecked, statusBarHeight: 20 },
    canApprove: () => canApproveNow,
    ready: () => new Promise((resolve) => { resolveReady = resolve; })
  };
  const def = loadPage(pageSrc, app);
  const p = mkCtx(def);
  p.onLoad(o.options || { tab: 'approve' });
  const subscribed = !!resolveReady;
  check(subscribed === (o.authChecked === undefined ? true : o.authChecked === false),
    'authChecked=' + String(app.globalData.authChecked) + ' 时订阅 app.ready 符合预期');
  if (o.preReady === 'manualApply') p.onTabChange({ detail: { key: 'apply' } });
  if (o.preReady === 'manualApprove') p.onTabChange({ detail: { key: 'approve' } });
  check(p.data.canApprove === canApproveNow, '首帧审批权读 app.canApprove()');
  check(p.data.segOpts.length === (canApproveNow ? 2 : 1), '首帧分段栏项数正确');
  check(p.data.tab === (canApproveNow && (o.options || { tab: 'approve' }).tab === 'approve' ? 'approve' : 'apply'),
    '首帧 tab 正确');
  if (resolveReady) {
    canApproveNow = o.finalApprove !== undefined ? !!o.finalApprove : true;
    app.globalData.authChecked = true;
    resolveReady(app.globalData);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  }
  const wantApprove = canApproveNow && (o.options || { tab: 'approve' }).tab === 'approve'
    && o.preReady !== 'manualApply';
  check(p.data.canApprove === canApproveNow, '就绪后审批权与真源一致');
  check(p.data.segOpts.length === (canApproveNow ? 2 : 1), '就绪后分段栏按审批权补齐');
  check(p.data.tab === (wantApprove ? 'approve' : 'apply'), '就绪后 tab 口径正确（含未手动切换守卫）');
  const expectCalls = canApproveNow && !o.initApprove ? 1 : 0;
  check(p._calls.pending === expectCalls && p._calls.reviewed === expectCalls,
    '就绪后审批权翻真才补拉待批与已处理列表');
  return failed - start;
}

(async () => {
  console.log('===== check-leave-approve-ready：冷启动异步登录审批权补刷 =====');
  await replay(PAGE_SRC, { options: { tab: 'approve' } });
  await replay(PAGE_SRC, { options: {} });
  await replay(PAGE_SRC, { options: { tab: 'approve' }, preReady: 'manualApply' });
  await replay(PAGE_SRC, { options: { tab: 'approve' }, finalApprove: false });
  await replay(PAGE_SRC, { options: { tab: 'approve' }, authChecked: true, initApprove: true });

  /** 反向变异自证 */
  async function mutate(label, from, to, opts) {
    const before = failed;
    if (PAGE_SRC.indexOf(from) < 0) { bad(label + '：变异锚点未命中'); return; }
    const delta = await replay(PAGE_SRC.replace(from, to), opts || { options: { tab: 'approve' } });
    failed = before;
    check(delta > 0, label + '：变异后翻红（门禁有牙）');
  }
  await mutate('变异1 去掉 app.ready 订阅',
    "if (app && app.globalData && app.globalData.authChecked === false && typeof app.ready === 'function') {\n      app.ready().then(() => {\n        if (this._unloaded) return;\n        this._syncApproveRole();\n      }).catch((e) => console.error('[leave] app.ready failed', e && e.stack ? e.stack : e));\n    }",
    '');
  await mutate('变异2 _syncApproveRole 不补拉审批列表',
    '      this._loadPending();\n      this._loadReviewed();',
    '      // 漏补拉');
  await mutate('变异3 _wantApproveTab 不切 approve',
    "const tab = this._wantApproveTab && !this._manualTabSwitched ? 'approve' : this.data.tab;",
    "const tab = this.data.tab;");
  await mutate('变异4 _syncApproveRole 去掉 canApprove 真源判定',
    'if (!canApprove || canApprove === this.data.canApprove) return;',
    'if (false) return;',
    { options: { tab: 'approve' }, finalApprove: false });

  console.log(failed === 0 ? '✅ check-leave-approve-ready 全部通过' : '❌ check-leave-approve-ready 失败 ' + failed + ' 项');
  process.exit(failed === 0 ? 0 : 1);
})();
