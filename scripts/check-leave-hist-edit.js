#!/usr/bin/env node
/**
 * 门禁：历史请假记录编辑（2026-12-02 需求①）
 *   有请假登记权的人（班委/超管）在「成员 → 请假登记 → 历史」tab 点未撤销记录，
 *   可改日期 / 时段 / 事由（公假/病假/事假/其他）；状态不可改（撤销不能绕过）。
 *
 * 判据覆盖：后端 leaveHistEdit（权限/班级隔离/只改 APPROVED/日期重算值日/事由白名单）
 *          + leaveHistory 下发 reason + api 注册 + 前端编辑入口与弹层字段隔离
 *          + 演示班写名单 17 副本一致。
 * 变异自证：改坏任一处必须翻红。
 * 用法：node scripts/check-leave-hist-edit.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const strip = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '');

const demoFiles = fs.readdirSync(path.join(ROOT, 'cloudfunctions'))
  .map((d) => path.join(ROOT, 'cloudfunctions', d, 'common', 'review-demo.js'))
  .filter((f) => fs.existsSync(f));
demoFiles.push(path.join(ROOT, 'cloudfunctions', 'common', 'review-demo.js'));

const base = {
  adjust: read('cloudfunctions/adjust/index.js'),
  api: read('miniprogram/utils/api.js'),
  rosterJs: read('miniprogram/pages/roster/index.js'),
  rosterWxml: read('miniprogram/pages/roster/index.wxml'),
  reviewDemo: demoFiles.map((f) => ({ name: path.relative(ROOT, f), text: fs.readFileSync(f, 'utf8') }))
};

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };

function judge(s) {
  const out = [];
  const p = (cond, msg) => { if (!cond) out.push(msg); };
  const a = strip(s.adjust);

  /* 后端 action 全链路 */
  const m = /\n  leaveHistEdit:\s*\{([\s\S]*?)\n  \},/.exec(a);
  p(!!m, 'adjust 缺 leaveHistEdit action');
  if (m) {
    const b = m[1];
    p(/requireLeaveRegister\(ctx\)/.test(b), 'leaveHistEdit 未用 requireLeaveRegister（辅导员会越权编辑）');
    p(/id = \? AND class_id = \? AND status = \?/.test(b) && /'APPROVED'/.test(b),
      'leaveHistEdit SELECT 缺班级隔离 + 只改 APPROVED');
    p(/spanDays\(startDate, endDate\) > LEAVE_MAX_DAYS/.test(b), 'leaveHistEdit 缺天数上限');
    p(/LEAVE_REASONS\.includes\(payload\.reason\)/.test(b), 'leaveHistEdit 事由未过白名单');
    p(/reason === 'OTHER' && !reasonNote/.test(b), 'leaveHistEdit「其他」未强制手填说明');
    p(/status = \?/.test(b) && !/SET[^']*status = \?/.test(b.split('UPDATE leave_request')[1] || ''),
      'leaveHistEdit 不得改 status（撤销不能靠编辑绕过）');
    p(/markDutiesLeave\(pool, classId, leave\.member_id, startDate, endDate/.test(b),
      'leaveHistEdit 日期变化后未重标新区间值日');
    p(/LEAVE_EDIT_RESTORE/.test(b), 'leaveHistEdit 未恢复旧区间被覆盖的 LEAVE（会留脏标记）');
    p(/other\.length/.test(b) && /id <> \?/.test(b), 'leaveHistEdit 恢复时未排除本条（会误恢复别的假）');
    p(/NOT NULL|classId/.test(b) && /gateDemoWrite/.test(s.adjust), 'adjust 须有演示班写闸');
  }

  /* 历史下发事由（编辑回填用） */
  const hist = /\n  leaveHistory:\s*\{([\s\S]*?)\n  \},/.exec(a);
  p(!!hist && /l\.reason, l\.reason_note/.test(hist[1]), 'leaveHistory SELECT 未下发 reason/reason_note');
  p(!!hist && /reason: LEAVE_REASONS\.includes\(r\.reason\)/.test(hist[1]), 'leaveHistory 未回传 reason 给编辑弹层');

  /* api 注册 */
  p(/leaveHistEdit: C\('adjust', 'leaveHistEdit'\)/.test(s.api), 'api.js 未注册 leaveHistEdit');

  /* 前端：编辑入口 + 弹层 + 字段隔离 */
  const j = s.rosterJs;
  const w = s.rosterWxml;
  p(/onHistEditTap\(e\)/.test(j), 'roster 缺 onHistEditTap');
  /* 判据必须绑定方法体：canLeave 校验在 roster.js 多处出现，只 test 整文件会让
     删掉「编辑方法里那一处」的变异仍通过（假通过）。抽取 onHistEditTap 方法体再判。 */
  const et = /\n  onHistEditTap\(e\) \{([\s\S]*?)\n  \},/.exec(j);
  p(!!et && /if \(!this\.data\.canLeave\)/.test(et[1]), 'onHistEditTap 未校验 canLeave');
  p(!!et && /state === 'CANCELLED'/.test(et[1]) && /已撤销的记录不能编辑/.test(et[1]),
    'onHistEditTap 未挡已撤销记录');
  p(/onEdSave\(\)/.test(j) && /api\.leaveHistEdit\(/.test(j), 'roster 缺 onEdSave 或没调 api.leaveHistEdit');
  p(/edPeriods: \[\]/.test(j) && /edReasonIndex: 0/.test(j), '编辑弹层字段未与今日表单隔离（ed* 前缀缺失）');
  p(/_setEdPeriods\(arr\)/.test(j), '缺 _setEdPeriods（时段白名单派生）');
  p(/catchtap="onHistEditTap"/.test(w), '历史行缺编辑入口');
  p(/canLeave && item\.state !== 'CANCELLED'/.test(w), '编辑入口未按 canLeave + 未撤销显隐');
  p(/bind:close="onHistEditClose"/.test(w) && /leaveEditShow/.test(w), '编辑 bottom-sheet 缺 show/close 绑定');
  p(/data-kind="start" bindchange="onEdDate"/.test(w) && /data-k="all" bindtap="onEdPeriodTap"/.test(w),
    '编辑弹层缺日期/时段控件');
  p(/leaveEditShow.*overflow:hidden/.test(w), 'page-meta 未把 leaveEditShow 纳入滚动锁');

  /* 演示班写名单：17 副本一致且含新 action */
  const demoTexts = s.reviewDemo.map((x) => x.text);
  p(demoFiles.length === 17, 'review-demo.js 副本数不是 17（现 ' + demoFiles.length + '）');
  p(demoTexts.every((t) => t.indexOf("'leaveHistEdit'") >= 0), '有 review-demo.js 副本缺 leaveHistEdit');
  const hashes = new Set(demoTexts.map((t) => crypto.createHash('sha256').update(t).digest('hex')));
  p(hashes.size === 1, 'review-demo.js 17 副本哈希不一致（' + hashes.size + ' 种）');

  return out;
}

const real = judge(base);
if (!real.length) console.log('  ✓ 历史请假编辑全链路判据通过');
else {
  console.log('  ✗ 未通过（' + real.length + ' 项）：' + real.join(', '));
  real.forEach(bad);
}

/* 变异自证：改坏一处必须翻红 */
console.log('\n── 变异自证');
const MUT = [
  { name: '去掉 requireLeaveRegister（辅导员越权）', file: 'adjust', contains: 'requireLeaveRegister（辅导员',
    from: "const me = guard.requireLeaveRegister(ctx);\n      const classId = guard.classIdOf(ctx);\n      const pool = getPool();\n      const leaveId = Number(payload.leaveId);",
    to: "const me = guard.requireLeaveView(ctx);\n      const classId = guard.classIdOf(ctx);\n      const pool = getPool();\n      const leaveId = Number(payload.leaveId);" },
  { name: '去掉班级隔离（改别的班）', file: 'adjust', contains: '班级隔离 + 只改 APPROVED',
    from: "'SELECT * FROM leave_request WHERE id = ? AND class_id = ? AND status = ?'",
    to: "'SELECT * FROM leave_request WHERE id = ? AND status = ?'" },
  { name: 'UPDATE 里加 status（撤销可绕过）', file: 'adjust', contains: '不得改 status',
    from: 'UPDATE leave_request SET start_date = ?, end_date = ?, start_time = ?, end_time = ?, periods = ?, reason = ?, reason_note = ? WHERE id = ?',
    to: 'UPDATE leave_request SET start_date = ?, end_date = ?, status = ?, reason = ?, reason_note = ? WHERE id = ?' },
  { name: '去掉旧区间恢复（留脏标记）', file: 'adjust', contains: '未恢复旧区间',
    from: "await pool.query('INSERT INTO duty_log (duty_id, operator_id, action, from_member) VALUES (?,?,?,?)',\n              [d.id, me.id, 'LEAVE_EDIT_RESTORE', leave.member_id]);",
    to: '/* no restore log */' },
  { name: 'leaveHistory 不下发 reason', file: 'adjust', contains: '未下发 reason',
    from: 'l.start_time, l.end_time, l.periods, l.reason, l.reason_note,',
    to: 'l.start_time, l.end_time, l.periods,' },
  { name: '前端删编辑入口', file: 'rosterWxml', contains: '历史行缺编辑入口',
    from: 'catchtap="onHistEditTap"', to: 'catchtap="onNothing"' },
  { name: '前端去掉 canLeave 校验', file: 'rosterJs', contains: '未校验 canLeave',
    from: "if (!this.data.canLeave) { util.toast('你没有编辑请假的权限'); return; }", to: '' },
  { name: '演示班写名单去掉 leaveHistEdit（副本不全）', file: 'reviewDemo0', contains: '缺 leaveHistEdit',
    from: "'leaveHistEdit'", to: "'LEAVE_HIST_EDIT_DISABLED'" }
];
MUT.forEach((mu) => {
  const next = Object.assign({}, base);
  if (mu.file === 'reviewDemo0') {
    next.reviewDemo = base.reviewDemo.map((x, i) => i === 0
      ? { name: x.name, text: x.text.replace(mu.from, mu.to) } : x);
    if (next.reviewDemo[0].text === base.reviewDemo[0].text) { bad('变异「' + mu.name + '」锚点没命中'); return; }
  } else {
    next[mu.file] = base[mu.file].replace(mu.from, mu.to);
    if (next[mu.file] === base[mu.file]) { bad('变异「' + mu.name + '」锚点没命中'); return; }
  }
  const bads = judge(next);
  const caught = bads.some((x) => x.indexOf(mu.contains) >= 0);
  if (caught) ok('变异被抓：' + mu.name);
  else bad('变异没被抓：' + mu.name + '（判据：' + mu.contains + '；实际红项：' + bads.join('|') + '）');
});

console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 历史请假编辑门禁全部通过'));
process.exit(failed ? 1 : 0);
