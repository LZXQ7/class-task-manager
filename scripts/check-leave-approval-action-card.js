#!/usr/bin/env node
/**
 * 门禁：后台单独授予「可审批请假」后，首页待办卡为什么没出现（2026-12-02）
 * ---------------------------------------------------------------------------
 * 反馈回路（diagnosing-bugs Phase 1）：锁住真实链路的每一跳——
 *   member.approve_perm → guard.isLeaveApprover → auth.login.canApprove
 *   → home._loadCommitteeActions 门控 → api.leavePendingList → actLeaveShow。
 * 同时**直接执行源码里的门控行**回放用户症状：
 *   旧身份缓存（无 canApprove）+ 1 条待审批 → 无卡（症状红）；
 *   新身份（有 canApprove）+ 1 条待审批 → 有卡（修复后绿）。
 * 变异自证：改坏任一跳必须翻红。
 * 用法：node scripts/check-leave-approval-action-card.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const SRC = {
  guard: read('cloudfunctions/common/guard.js'),
  auth: read('cloudfunctions/auth/index.js'),
  adjust: read('cloudfunctions/adjust/index.js'),
  mpapp: read('miniprogram/app.js'),
  homeJs: read('miniprogram/pages/home/index.js'),
  homeWxml: read('miniprogram/pages/home/index.wxml')
};

/** 从方法签名抽到下一个同级方法（避免宽泛词代理） */
function methodBody(src, sig) {
  const i = src.indexOf(sig);
  if (i < 0) return '';
  const rest = src.slice(i + sig.length);
  const end = rest.search(/\n  [\w$]+\([^)]*\) \{/);
  return end < 0 ? rest : rest.slice(0, end);
}

function audit(S) {
  const bad = [];
  const need = (n, c) => { if (!c) bad.push(n); };

  /* ① 内核：单独授权位并入审批人 */
  need('guardHasApprove', /Number\(member\.approve_perm\) === 1/.test(S.guard));
  need('guardApprover', /isViceMonitor\(member\) \|\| hasApprovePerm\(member\)/.test(S.guard));

  /* ② 下发：auth.login 每次把 canApprove 写进 profile */
  const authLine = (S.auth.match(/canApprove:\s*perms\.issued\.canApprove[^\n]*/) || [''])[0];
  need('authCanApprove', /canApprove:\s*perms\.issued\.canApprove/.test(authLine));

  /* ③ 队列：adjust.leavePendingList 用同一审批人守卫、只认自申请 PENDING */
  const qi = S.adjust.indexOf('  leavePendingList: {');
  const queue = qi < 0 ? '' : S.adjust.slice(qi, qi + 2600);
  need('queueGuard', /guard\.isLeaveApprover\(me\)/.test(queue));
  need('queueScope', /l\.status = 'PENDING' AND l\.source = 'apply'/.test(queue));

  /* ④ 前端：只读下发位、只取真实队列、0 待办隐藏 */
  need('appCanApprove', /canApprove\(\)\s*\{[\s\S]{0,120}p && p\.canApprove/.test(S.mpapp));
  const act = methodBody(S.homeJs, '  _loadCommitteeActions() {');
  need('homeGate', /app\.canApprove\(\)/.test(act));
  need('homeQueue', /api\.leavePendingList\(/.test(act));
  need('homeZeroHide', /leaveShow = canApprove && leaveCount > 0/.test(act));
  need('wxmlRow', /wx:if="\{\{actLeaveShow\}\}"/.test(S.homeWxml));
  return bad;
}

/** 回放：直接 eval 源码中的两行门控，验证用户症状可被抓住 */
function replay(S) {
  const act = methodBody(S.homeJs, '  _loadCommitteeActions() {');
  const gateExpr = (act.match(/const canApprove = ([^;]+);/) || [])[1];
  const showExpr = (act.match(/const leaveShow = ([^;]+);/) || [])[1];
  if (!gateExpr || !showExpr) return { ok: false, why: '门控行缺失，无法回放' };
  const gate = (app) => new Function('app', 'return !!(' + gateExpr + ');')(app);
  const show = (canApprove, leaveCount) =>
    new Function('canApprove', 'leaveCount', 'return !!(' + showExpr + ');')(canApprove, leaveCount);
  const staleProfile = { canApprove: () => false };          // 授权前缓存的旧身份
  const freshProfile = { canApprove: () => true };           // 重新登录后下发的新身份
  const staleGate = gate(staleProfile);
  const freshGate = gate(freshProfile);
  return {
    ok: staleGate === false && freshGate === true &&
        show(staleGate, 1) === false && show(freshGate, 1) === true &&
        show(freshGate, 0) === false,
    why: '旧缓存 → 无卡；新身份 + 1 待审批 → 有卡；0 待审批仍隐藏',
    detail: { staleGate, freshGate, staleCard: show(staleGate, 1), freshCard: show(freshGate, 1) }
  };
}

const problems = audit(SRC);
const rep = replay(SRC);
if (!problems.length && rep.ok) {
  console.log('  ✓ 审批权待办卡链路门禁：授权位 / 下发 / 队列 / 门控 / 0 待办隐藏 全部在位');
  console.log('  ✓ 症状回放：' + rep.why + ' → ' + JSON.stringify(rep.detail));
} else {
  console.log('  ✗ 未通过（' + problems.length + ' 项判据' + (rep.ok ? '' : ' + 回放失败：' + rep.why) + '）：');
  problems.forEach(p => console.log('    · ' + p));
}

console.log('\n── 变异自证（改坏一处必须翻红）');
let pass = 0, fail = 0;
function chk(c, n) { if (c) { pass++; console.log('  ✓ 抓到 → ' + n); } else { fail++; console.log('  ✗ 漏放 → ' + n); } }
const M = [
  ['内核去掉单独授权位', s => ({ ...s, guard: s.guard.replace(' || hasApprovePerm(member)', '') }), 'guardApprover'],
  ['auth 不下发 canApprove', s => ({ ...s, auth: s.auth.replace('canApprove: perms.issued.canApprove,', 'canApprove: false,') }), 'authCanApprove'],
  ['队列改回手工职位白名单', s => ({ ...s, adjust: s.adjust.replace('if (!guard.isLeaveApprover(me)) throw new BizError(40003, \'仅班长、副班长或超管可查看审批队列\');', 'if (me.position !== \'副班长\') throw new BizError(40003);') }), 'queueGuard'],
  ['队列混入班委代登记（非待审批）', s => ({ ...s, adjust: s.adjust.replace("l.status = 'PENDING' AND l.source = 'apply'", "l.status IN ('PENDING','APPROVED')") }), 'queueScope'],
  ['首页门控写死 true', s => ({ ...s, homeJs: s.homeJs.replace("const canApprove = !!(app && typeof app.canApprove === 'function' && app.canApprove());", 'const canApprove = true;') }), 'homeGate'],
  ['待办卡不再按 0 隐藏', s => ({ ...s, homeJs: s.homeJs.replace('leaveShow = canApprove && leaveCount > 0', 'leaveShow = canApprove') }), 'homeZeroHide'],
  ['WXML 删掉待审批行', s => ({ ...s, homeWxml: s.homeWxml.replace('wx:if="{{actLeaveShow}}"', 'wx:if="{{false}}"') }), 'wxmlRow']
];
M.forEach(([name, patch, expect]) => {
  const errs = audit(patch(SRC));
  chk(errs.some(e => e === expect), name);
});

console.log('\n通过=' + pass + ' 失败=' + (fail + problems.length + (rep.ok ? 0 : 1)));
process.exit(problems.length || fail || !rep.ok ? 1 : 0);
