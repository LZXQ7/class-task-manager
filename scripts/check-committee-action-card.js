#!/usr/bin/env node
/**
 * 门禁：首页班委行动卡（2026-11-30，card 69）
 * ------------------------------------------------------------
 * 只聚合「需要本人决策」的待审批请假 / 待确认换班，不新增待办数据、不改状态机。
 * 判据锁实现结构而非宽泛词代理（M2）：数字来源、权限门控、并发/串号防护、
 * 失败保留旧值、两种直达入口不得静默、0 待办隐藏、计数不入持久缓存。
 * 自带变异自证：改坏任一处必翻红。
 * 用法：node scripts/check-committee-action-card.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const SRC = {
  js: read('miniprogram/pages/home/index.js'),
  wxml: read('miniprogram/pages/home/index.wxml'),
  wxss: read('miniprogram/pages/home/index.wxss')
};

/** 抽方法体：从签名到下一个同级方法起始，避免宽泛词代理 */
function methodBody(src, signature) {
  const i = src.indexOf(signature);
  if (i < 0) return '';
  const rest = src.slice(i + signature.length);
  const end = rest.search(/\n  [\w$]+\([^)]*\) \{/);
  return end < 0 ? rest : rest.slice(0, end);
}

function audit(S) {
  const bad = [];
  const need = (name, cond) => { if (!cond) bad.push(name); };
  const js = S.js, methods = {};

  methods.load = methodBody(js, '  load(force) {');
  methods.act = methodBody(js, '  _loadCommitteeActions() {');
  methods.cache = methodBody(js, '  _writeHomeCache(');
  methods.leaveNav = methodBody(js, '  onActionLeave() {');
  methods.swapNav = methodBody(js, '  onActionSwap() {');

  need('gateMethod', !!methods.act);
  need('gateApprove', /app\.canApprove\(\)/.test(methods.act));
  need('gateSchedule', /app\.canSchedule\(\)/.test(methods.act));
  need('gateLeaveApi', /api\.leavePendingList\(/.test(methods.act));
  need('gateSwapApi', /api\.adjustPending\(/.test(methods.act));
  // 换班数不得借用 dutyToday.pendingSwapCount（它不是待本人确认的队列）
  need('noSwapCountAlias', methods.act.indexOf('pendingSwapCount') < 0);
  need('gateInFlight', /if \(this\._actInFlight\)/.test(methods.act));
  need('gateSeqGuard', /seq !== this\._actSeq/.test(methods.act));
  need('gatePreserve', /this\.data\.leavePendingCount/.test(methods.act) && /this\.data\.swapPendingCount/.test(methods.act));
  need('gateNoZeroOnFail', /actionsFailed: failed/.test(methods.act));
  need('gateHook', methods.load.indexOf('this._loadCommitteeActions();') >= 0);
  const ci = methods.load.indexOf('this._writeHomeCache({');
  const cacheCall = ci >= 0 ? methods.load.slice(ci, methods.load.indexOf('});', ci) + 3) : '';
  need('gateNoCache', cacheCall.indexOf('leavePendingCount') < 0 && cacheCall.indexOf('swapPendingCount') < 0);
  need('gateLeaveNav', /\/pages\/leave\/index\?tab=approve/.test(methods.leaveNav) && /fail: \(\) => wx\.showToast/.test(methods.leaveNav));
  need('gateSwapNav', /globalData\.openApps = true/.test(methods.swapNav) && /wx\.switchTab/.test(methods.swapNav) && /globalData\.openApps = false/.test(methods.swapNav) && /wx\.showToast/.test(methods.swapNav));

  need('gateWxmlCard', /wx:if="\{\{showActionCard\}\}"/.test(S.wxml));
  need('gateWxmlRows', /bindtap="onActionLeave"/.test(S.wxml) && /bindtap="onActionSwap"/.test(S.wxml));
  need('gateWxmlRefresh', /bindtap="onActionRefresh"/.test(S.wxml) && /失败·重试/.test(S.wxml));
  need('gateWxss', /\.act-card\s*\{/.test(S.wxss) && /\.act-row\s*\{/.test(S.wxss) && /\.act-num\s*\{/.test(S.wxss));

  const doc = fs.readFileSync(path.join(ROOT, 'DECISIONS.md'), 'utf8');
  need('gateDecision', doc.indexOf('## 2026-11-30 · 首页班委行动卡') >= 0
    && doc.indexOf('`miniprogram/pages/home/index.wxml`') >= 0);
  return bad;
}

const problems = audit(SRC);
if (!problems.length) console.log('  ✓ 班委行动卡门禁：数字来源 / 门控 / 并发 / 失败保留 / 直达入口 / 0 待办隐藏 全部在位');
else {
  console.log('  ✗ 班委行动卡门禁未通过（' + problems.length + ' 项）：');
  problems.forEach(p => console.log('    · ' + p));
}

console.log('\n── 变异自证（改坏一处必须翻红）');
let pass = 0, fail = 0;
function chk(cond, name) { if (cond) { pass++; console.log('  ✓ 抓到 → ' + name); } else { fail++; console.log('  ✗ 漏放 → ' + name); } }

const M = [
  {
    name: '去掉请假审批权门控',
    patch: { js: SRC.js.replace("const canApprove = !!(app && typeof app.canApprove === 'function' && app.canApprove());", 'const canApprove = true;') },
    judge: b => b.some(x => /gateApprove/.test(x))
  },
  {
    name: '换班数改从 dutyToday 别名取（队列错配）',
    patch: { js: SRC.js.replace('api.adjustPending({}, { toast: false, retry: 1 })', 'Promise.resolve([r.dutyTodayPending])') },
    judge: b => b.some(x => /gateSwapApi/.test(x))
  },
  {
    name: '去掉在途并发锁',
    patch: { js: SRC.js.replace('if (this._actInFlight) { this._actPending = true; return Promise.resolve(); }', 'if (false) { /* 去掉并发锁 */ }') },
    judge: b => b.some(x => /gateInFlight/.test(x))
  },
  {
    name: '失败时把数字清零（伪装暂无待办）',
    patch: { js: SRC.js.replace("(this.data.leavePendingCount || 0)", '0') },
    judge: b => b.some(x => /gatePreserve/.test(x))
  },
  {
    name: '去掉身份切换旧响应丢弃',
    patch: { js: SRC.js.split('seq !== this._actSeq').join('false') },
    judge: b => b.some(x => /gateSeqGuard/.test(x))
  },
  {
    name: '直达请假审批失败静默',
    patch: { js: SRC.js.replace("fail: () => wx.showToast({ title: '打开请假审批失败，请重试', icon: 'none' })", 'fail: () => {}') },
    judge: b => b.some(x => /gateLeaveNav/.test(x))
  },
  {
    name: '行动卡不再做 0 待办隐藏',
    patch: { wxml: SRC.wxml.replace('wx:if="{{showActionCard}}"', 'wx:if="{{true}}"') },
    judge: b => b.some(x => /gateWxmlCard/.test(x))
  },
  { name: '计数写进 homeSnap 持久缓存', patch: { js: SRC.js.replace('this._writeHomeCache({', 'this._writeHomeCache({ leavePendingCount: 1,') }, judge: b => b.some(x => /gateNoCache/.test(x)) }
];
M.forEach(mu => {
  const X = Object.assign({}, SRC, mu.patch);
  chk(mu.judge(audit(X)), mu.name);
});

console.log('\n通过=' + pass + ' 失败=' + (fail + problems.length));
process.exit(problems.length || fail ? 1 : 0);
