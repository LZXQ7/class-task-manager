#!/usr/bin/env node
/**
 * 门禁：请假审批「卡片即时消失 + 通知幂等」（2026-11-30）
 * ------------------------------------------------------------
 * 三处真源码、零副本：
 *   ① miniprogram/utils/request.js —— approve/reject 必须判为写（不清缓存会留旧卡片、
 *      超时自动重试会重复审批）；用真实源码 + 桩 cache 回放。
 *   ② cloudfunctions/adjust/index.js —— leaveApprove 状态翻转必须是带 PENDING 条件的
 *      UPDATE 原子闸门；抽取真实 handler 体，用假 pool 重放两个并发请求。
 *   ③ miniprogram/pkg-affairs/leave/index.js —— 成功后即时移除卡片、待批列表强制拉新。
 * 变异自证：去掉任一关键结构，对应判据必须翻红。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const REQ = fs.readFileSync(path.join(ROOT, 'miniprogram/utils/request.js'), 'utf8');
const LEAVE = fs.readFileSync(path.join(ROOT, 'miniprogram/pkg-affairs/leave/index.js'), 'utf8');
const ADJUST = fs.readFileSync(path.join(ROOT, 'cloudfunctions/adjust/index.js'), 'utf8');

let fail = 0;
function check(cond, msg, extra) {
  const okFlag = !!cond;
  if (!okFlag) fail++;
  console.log((okFlag ? 'PASS  ' : 'FAIL  ') + msg + (extra ? '   -> ' + extra : ''));
}

/* ---------- ① request.js 真源码回放 ---------- */
function loadRequest(reqSrc) {
  const store = {};
  const cacheApi = {
    cacheable: (n, a) => (String(n) + '.' + String(a)) === 'adjust.leavePendingList',
    makeKey: (n, a, p) => [n, a, JSON.stringify(p || {})].join('|'),
    read: k => (k in store ? store[k] : null),
    write: (k, v) => { store[k] = v; },
    clear: () => { Object.keys(store).forEach(k => delete store[k]); }
  };
  const calls = [];
  let failFirst = 0;
  const sandbox = {
    module: { exports: {} }, exports: {}, console: { error() {} },
    setTimeout, clearTimeout, Promise, Date,
    require: (p) => (p === './req-cache' ? cacheApi : null),
    wx: {
      cloud: {
        init() {},
        callFunction(o) {
          calls.push(o.data && o.data.action);
          if (calls.length <= failFirst) { o.fail({ errMsg: 'request:fail timeout' }); return; }
          o.success({ result: { errCode: 0, data: { ok: 1 } } });
        }
      },
      showToast() {}, showLoading() {}, hideLoading() {}
    }
  };
  vm.runInNewContext(reqSrc, sandbox, { filename: 'request.js' });
  return {
    call: sandbox.module.exports.call, calls, store,
    setFail: n => { failFirst = n; }
  };
}

/* ---------- ② extract + replay leaveApprove handler ---------- */
function extractHandler(src) {
  const start = src.indexOf('  leaveApprove: {');
  if (start < 0) return null;
  const braceStart = src.indexOf('{', start);
  let depth = 0;
  for (let i = braceStart; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(start, i + 1);
  }
  return null;
}

/** 重放两个并发审批；返回 { notices, results } */
async function replayApprove(src) {
  const block = extractHandler(src);
  if (!block) throw new Error('找不到 leaveApprove handler');
  const state = { wins: 0, notices: 0 };
  const pool = {
    query(sql) {
      if (/^SELECT \* FROM leave_request WHERE id = \?/.test(sql)) {
        // mysql2 形状：query 返回 [rows, fields]，handler 用 const [lr] 解出 rows
        return Promise.resolve([[
          {
            id: 1, status: 'PENDING', class_id: 7, member_id: 42,
            start_date: '2026-12-01', end_date: '2026-12-01'
          }
        ]]);
      }
      if (sql.indexOf("UPDATE leave_request SET status = 'APPROVED'") === 0) {
        // 有 PENDING 条件才做真正的 CAS：只有第一个请求受影响；去掉条件则两个都成功 ⇒ 两条通知。
        const gated = sql.indexOf("AND status = 'PENDING'") >= 0;
        state.wins++;
        return Promise.resolve([{ affectedRows: (gated && state.wins > 1) ? 0 : 1 }]);
      }
      if (/^SELECT status FROM leave_request WHERE id = \?/.test(sql)) {
        return Promise.resolve([[{ status: 'APPROVED' }]]);
      }
      return Promise.resolve([[]]);
    }
  };
  const sandbox = {
    module: { exports: {} }, exports: {}, console: { log() {}, error() {} },
    Promise, Date, Number, String, Object, Array, JSON, Error,
    getPool: () => pool,
    guard: {
      requireBind: () => ({ id: 99 }), classIdOf: () => 7,
      isLeaveApprover: () => true, isSuper: () => false
    },
    week: { dateStr: x => x },
    BizError: class BizError extends Error {
      constructor(code, msg) { super(msg); this.code = code; }
    },
    notifyMembers: async () => { state.notices++; return 1; },
    markDutiesLeave: async () => 1
  };
  const h = vm.runInNewContext('({' + block.trim() + '})', sandbox, { filename: 'adjust/index.js' }).leaveApprove;
  const results = await Promise.all([
    h.handler({ leaveId: 1, agree: true }, {}),
    h.handler({ leaveId: 1, agree: true }, {})
  ]);
  return { notices: state.notices, results };
}

(async () => {
  console.log('=== ① request.js：审批是写，不重试、成功清缓存 ===');
  let h = loadRequest(REQ);
  h.setFail(1);
  let err = null;
  try { await h.call('adjust', 'leaveApprove', { leaveId: 1, agree: true }, { toast: false }); }
  catch (e) { err = e; }
  check(!!err && h.calls.length === 1, 'leaveApprove 网络失败不自动重试', 'calls=' + h.calls.length);

  h = loadRequest(REQ);
  await h.call('adjust', 'leavePendingList', {}, { toast: false });
  const callsAfterFirst = h.calls.length;
  await h.call('adjust', 'leavePendingList', {}, { toast: false });
  check(h.calls.length === callsAfterFirst, '待批列表第二次命中缓存');
  await h.call('adjust', 'leaveApprove', { leaveId: 1, agree: true }, { toast: false });
  check(Object.keys(h.store).length === 0, '审批成功后缓存被清空');
  await h.call('adjust', 'leavePendingList', {}, { toast: false });
  check(h.calls.length === callsAfterFirst + 2, '审批后再拉待批列表是真请求（不再命中旧卡片）');

  console.log('\n=== ② adjust.leaveApprove：并发两请求只发一条通知 ===');
  const replay = await replayApprove(ADJUST);
  check(replay.notices === 1, '并发审批通知恰好一条', 'notices=' + replay.notices);
  check(replay.results.filter(r => r && r.already).length === 1, '另一请求返回 already（卡片仍可移除）');
  check(replay.results.filter(r => r && r.status === 'APPROVED').length === 2, '两请求最终状态一致为 APPROVED');

  console.log('\n=== ③ leave/index.js：即时移除 + 强制拉新 ===');
  check(/api\.leavePendingList\(\{\}, \{ toast: false, cache: false \}\)/.test(LEAVE),
    '待批列表强制绕过缓存拉新');
  check(/pendingList: \(this\.data\.pendingList \|\| \[\]\)\.filter\(/.test(LEAVE)
    || (/const nextPending = \(this\.data\.pendingList \|\| \[\]\)\.filter\(/.test(LEAVE)
      && /pendingList: nextPending,\s*pendingCount: nextPending\.length/.test(LEAVE)
      && /this\._syncSegText\(nextPending\.length\)/.test(LEAVE)),
    '审批成功后即时移除该卡片并同步待批数与分段文字');
  check(/console\.error\('\[leave\] 待审批列表刷新失败'/.test(LEAVE),
    '刷新失败有日志，不留 M3 静默失败');

  console.log('\n=== ④ 变异自证 ===');
  const mutReq = REQ.replace('|apply|approve|reject|', '|apply|');
  check(mutReq !== REQ, '变异锚点命中（请求层）');
  const hm = loadRequest(mutReq);
  hm.setFail(1);
  let mutErr = null;
  try { await hm.call('adjust', 'leaveApprove', { leaveId: 1, agree: true }, { toast: false }); }
  catch (e) { mutErr = e; }
  check(hm.calls.length === 2, '变异被抓：approve 漏判为读 ⇒ 超时自动重试');

  const mutAdjust = ADJUST.replace("WHERE id = ? AND status = 'PENDING'", 'WHERE id = ?');
  check(mutAdjust !== ADJUST, '变异锚点命中（后端 CAS）');
  const mutReplay = await replayApprove(mutAdjust);
  check(mutReplay.notices === 2, '变异被抓：去掉 CAS ⇒ 并发发两条通知');

  const mutLeave = LEAVE.replace('{ toast: false, cache: false }', '{ toast: false }');
  check(mutLeave !== LEAVE, '变异锚点命中（前端拉新）');
  check(!/api\.leavePendingList\(\{\}, \{ toast: false, cache: false \}\)/.test(mutLeave),
    '变异被抓：待批列表重新允许命中旧缓存');

  console.log('\n' + (fail ? '✗ ' + fail + ' 项未通过' : '✓ 请假审批幂等门禁全部通过'));
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.log('FAIL  门禁自身异常: ' + (e && e.stack || e));
  process.exit(1);
});
