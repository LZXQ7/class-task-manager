#!/usr/bin/env node
/**
 * 门禁：后台单独授予「请假审批」权（member.approve_perm，2026-12-02）
 * ============================================================
 * 用户口径：「后台管理页面，成员设置，权限增加可以审批请假」——
 *   在成员编辑弹窗「单独授予权限」勾选后，被授权成员在小程序里即时获得
 *   请假审批权（审批页签 + 审批本班请假），不勾选者维持原职位口径。
 *
 * 与 check-shift-perm.js（临时调课）完全同构，锁住整条实时链路：
 *   ① 列：member.approve_perm（迁移脚本可重复执行前先探测）
 *   ② 内核：guard.hasApprovePerm 读 approve_perm，isLeaveApprover 并入该位，17 份副本不漂移
 *   ③ 下发：auth.login 每次把 canApprove 写进 profile（含单独授权位）
 *   ④ 后台读写：mod-member 回显/校验/剥离/UPDATE/INSERT approve_perm 全齐
 *   ⑤ 后台 UI：成员编辑可勾/回显、列表标签、提交字段，受 members.grant 双闸
 *   ⑥ 小程序：请假页审批入口只读 app.canApprove()（= profile.canApprove），不本地推导
 *
 * 末尾变异自证：任一环节改回旧写法必须翻红。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const R = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const SRC = {
  sql: R('scripts/migrate-approve-perm.sql'),
  guard: R('cloudfunctions/common/guard.js'),
  auth: R('cloudfunctions/auth/index.js'),
  mod: R('cloudfunctions/admin-web/lib/mod-member.js'),
  app: R('cloudfunctions/admin-web/public/app.js'),
  mpapp: R('miniprogram/app.js'),
  mpleave: R('miniprogram/pkg-affairs/leave/index.js')
};
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? '  → ' + extra : '')); }
}
const has = (s, frag) => String(s).indexOf(frag) >= 0;

function extractFn(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start < 0) return null;
  const open = src.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (!depth) return src.slice(open + 1, i); }
  }
  return null;
}

function audit(s) {
  const out = [];
  // ① 迁移列
  if (!has(s.sql, 'ADD COLUMN approve_perm TINYINT NOT NULL DEFAULT 0')) out.push('缺 approve_perm 迁移列');
  if (has(s.sql.split('\n').filter(l => !/^\s*--/.test(l)).join('\n'), 'IF NOT EXISTS')) out.push('迁移用了 TDSQL 不支持的 IF NOT EXISTS');

  // ② guard 内核
  const guardHas = extractFn(s.guard, 'hasApprovePerm');
  const guardApprover = extractFn(s.guard, 'isLeaveApprover');
  if (!guardHas || !has(guardHas, 'Number(member.approve_perm) === 1')) out.push('guard 未读 member.approve_perm');
  if (!guardApprover || !has(guardApprover, 'isViceMonitor(member) || hasApprovePerm(member)')) out.push('guard.isLeaveApprover 未并入单独授权');
  if (!/module\.exports\s*=\s*\{[\s\S]*?hasApprovePerm[\s\S]*?isLeaveApprover/.test(s.guard)) out.push('guard 导出不全');

  // ③ 下发
  if (!has(s.auth, 'canApprove: perms.issued.canApprove')) out.push('auth.login 未由真源下发 canApprove（含单独授权）');

  // ④ 后台读写
  if (!has(s.mod, 'approvePerm: Number(r.approve_perm) === 1')) out.push('后台列表未回显 approvePerm');
  if (!has(s.mod, 'if (patch.approvePerm !== undefined)') || !has(s.mod, "typeof patch.approvePerm !== 'boolean'")) out.push('后台未校验 approvePerm 布尔');
  if (!has(s.mod, 'delete patch.approvePerm;')) out.push('无 members.grant 未剥离 approvePerm');
  if (!has(s.mod, "put('approve_perm', patch.approvePerm ? 1 : 0)")) out.push('后台 UPDATE 未写 approve_perm');
  if (!/INSERT INTO member[^;]*shift_perm, approve_perm\) VALUES \(\?, \?, \?, \?, \?, \?, \?, \?, \?, \?, \?\)/.test(s.mod)) out.push('后台 INSERT 未带 approve_perm');

  // ⑤ 后台 UI
  if (!has(s.app, "key: 'leave.approve'") || !has(s.app, "field: 'approvePerm'")) out.push('后台能力清单缺「可审批请假」单独授权项');
  if (!has(s.app, '+审批请假')) out.push('成员列表缺 +审批请假 标签');
  if (!has(s.app, 'body[c.field] = !!el.checked')) out.push('成员编辑未提交真源渲染的授权项');

  // ⑥ 小程序只读下发的 canApprove，不本地推导职位
  if (!has(s.mpapp, 'canApprove()') || !has(s.mpapp, 'p && p.canApprove')) out.push('小程序 app.canApprove 未读 profile.canApprove');
  if (!has(s.mpleave, 'app.canApprove && app.canApprove()')) out.push('请假页审批入口未读 app.canApprove()');
  return out;
}

(async function main() {
  console.log('=== 后台单独授予「请假审批」权门禁 ===');
  const problems = audit(SRC);
  ok('全链路静态接线', problems.length === 0, problems.join('；'));

  // 17 份 common 副本漂移检查
  const copies = fs.readdirSync(path.join(ROOT, 'cloudfunctions'))
    .map(d => path.join(ROOT, 'cloudfunctions', d, 'common', 'guard.js'))
    .filter(f => fs.existsSync(f));
  const drifted = copies.filter(f => {
    const t = fs.readFileSync(f, 'utf8');
    return !has(t, 'hasApprovePerm') || !has(t, 'isViceMonitor(member) || hasApprovePerm(member)');
  }).map(f => f.replace(path.join(ROOT) + path.sep, ''));
  ok('common/guard.js 副本无漂移（' + copies.length + ' 份）', drifted.length === 0, drifted.join(','));

  // 行为层：真跑 isLeaveApprover
  const bh = extractFn(SRC.guard, 'hasApprovePerm');
  const bi = extractFn(SRC.guard, 'isLeaveApprover');
  let isLeaveApprover = null;
  if (bh && bi) {
    try {
      const make = new Function('isSuper', 'isMonitor', 'isViceMonitor',
        'function hasApprovePerm(member){' + bh + '}\n' +
        'function isLeaveApprover(member){' + bi + '}\nreturn isLeaveApprover;');
      isLeaveApprover = make(
        m => !!m && Number(m.is_super) === 1,
        m => !!m && m.position === '班长兼团支书',
        m => !!m && m.position === '副班长'
      );
    } catch (e) { isLeaveApprover = null; }
  }
  ok('内核可真跑', !!isLeaveApprover);
  if (isLeaveApprover) {
    ok('普通成员无授权 ⇒ 不能审批', isLeaveApprover({ approve_perm: 0, position: '' }) === false);
    ok('后台勾上 approve_perm=1 ⇒ 立刻可审批', isLeaveApprover({ approve_perm: 1, position: '' }) === true);
    ok('超管恒可（旧行为不回退）', isLeaveApprover({ is_super: 1, approve_perm: 0 }) === true);
    ok('班长恒可（旧行为不回退）', isLeaveApprover({ position: '班长兼团支书', approve_perm: 0 }) === true);
    ok('副班长恒可（旧行为不回退）', isLeaveApprover({ position: '副班长', approve_perm: 0 }) === true);
  }

  // 变异自证
  const muts = [
    ['guard.isLeaveApprover 去掉单独授权', () => ({ ...SRC, guard: SRC.guard.replace(' || hasApprovePerm(member)', '') })],
    ['auth.login 不下发单独授权位', () => ({ ...SRC, auth: SRC.auth.replace('canApprove: perms.issued.canApprove,', 'canApprove: false,') })],
    ['后台 UPDATE 漏写 approve_perm', () => ({ ...SRC, mod: SRC.mod.replace("if (patch.approvePerm !== undefined) put('approve_perm', patch.approvePerm ? 1 : 0);\n", '') })],
    ['后台失去 members.grant 未剥离', () => ({ ...SRC, mod: SRC.mod.replace('    delete patch.approvePerm;\n', '') })],
    ['成员编辑缺勾选框', () => ({ ...SRC, app: SRC.app.replace("key: 'leave.approve', label: '可审批请假'", "key: 'x.approve', label: '可审批请假'") })],
    ['小程序审批入口退回本地推导', () => ({ ...SRC, mpleave: SRC.mpleave.replace('app.canApprove && app.canApprove()', 'true') })]
  ];
  muts.forEach(([name, build]) => {
    const bad = build();
    const mutated = Object.keys(SRC).some(k => bad[k] !== SRC[k]);
    ok('变异·' + name + ' 必翻红', mutated && audit(bad).length > 0);
  });

  console.log('check-leave-approve-perm: 通过 ' + pass + ' / 失败 ' + fail);
  process.exitCode = fail ? 1 : 0;
})();
