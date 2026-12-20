#!/usr/bin/env node
/**
 * 门禁：课表改动同步范围（2026-12-18 · card#972 业务规则钉死）
 * ============================================================
 * 规则：普通课程（必修 / 班级课）任一课表改动（增删改 + 教室调整）写班级真源、
 *       全班成员看到一致结果；个人选修课写 member_id 个人表、仅本人可见，
 *       永不扩散全班。
 *
 * 守四层边界（M1 同源多点 / M2 假绿 / M5 状态语义）：
 *   ① 普通课写路由 upsert/delete/shiftSet 必须带 class_id，且受 needTimetableEdit 权限闸；
 *   ② 个人选修写路由 electiveSave/electiveDelete 必须带 member_id + class_id 的本人守卫；
 *   ③ publishToClass 只从 member_timetable 的 COURSE 发布，绝不读 personal_course；
 *   ④ 班级级读路由 allSessions/listWeek/shiftList 一律按 classId 取调课，不跨班兜底全表。
 *
 * 判据 = 按 route 块抽真实源码结构 + 逐项内存变异自证（坏一处必翻红，M2）。
 * 用法：node scripts/check-timetable-sync-scope.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const SRC = {
  course: read('cloudfunctions/course/index.js'),
  perms: read('cloudfunctions/common/perms-registry.js'),
  page: read('miniprogram/pages/timetable/index.js')
};

let pass = 0;
let fail = 0;
function ok(cond, msg) {
  if (cond) { pass += 1; console.log('  ✓ ' + msg); }
  else { fail += 1; console.log('  ✗ ' + msg); }
}
function stripJs(s) { return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''); }
function routeBlock(src, name) {
  const start = src.indexOf('\n  ' + name + ': {');
  if (start < 0) return '';
  const end = src.indexOf('\n  },', start + 4);
  return end < 0 ? src.slice(start) : src.slice(start, end);
}

function judge(S) {
  const course = stripJs(S.course);
  const perms = stripJs(S.perms);
  const page = stripJs(S.page);
  const upsert = routeBlock(course, 'upsert');
  const del = routeBlock(course, 'delete');
  const shiftSet = routeBlock(course, 'shiftSet');
  const electiveSave = routeBlock(course, 'electiveSave');
  const electiveDelete = routeBlock(course, 'electiveDelete');
  const publish = routeBlock(course, 'publishToClass');
  const allSessions = routeBlock(course, 'allSessions');
  const listWeek = routeBlock(course, 'listWeek');
  const shiftList = routeBlock(course, 'shiftList');
  return {
    // ① 普通课写路由：班级真源 + 权限闸
    r1: /needTimetableEdit:\s*true/.test(upsert) && /needTimetableEdit:\s*true/.test(del),
    r2: /INSERT INTO course \(class_id, name, teacher, room, course_type, duty_count, created_by\)/.test(upsert)
      && /INSERT INTO session \(class_id, course_id/.test(upsert),
    r3: /DELETE FROM session WHERE class_id = \?/.test(del)
      && /DELETE FROM session_shift WHERE class_id = \?/.test(del),
    r4: /INSERT INTO session_shift \(class_id, session_id/.test(shiftSet),
    // ② 个人选修：member_id 个人表 + 本人守卫
    r5: /UPDATE personal_course SET/.test(electiveSave)
      && /WHERE id=\? AND member_id=\? AND class_id=\?/.test(electiveSave)
      && /INSERT INTO personal_course \(class_id, member_id/.test(electiveSave),
    r6: /DELETE FROM personal_course WHERE id = \? AND member_id = \? AND class_id = \?/.test(electiveDelete),
    // ③ 发布只认个人课表 COURSE，不读个人选修表
    r7: /needTimetablePublish:\s*true/.test(publish)
      && /FROM member_timetable/.test(publish)
      && /kind = 'COURSE'/.test(publish)
      && !/FROM personal_course/.test(publish),
    // ④ 班级级读路由按 classId 取调课（2026-12-18 补齐 listWeek/shiftList）
    r8: /loadSessionShifts\(pool, classId\)/.test(allSessions)
      && /loadSessionShifts\(pool, classId\)/.test(listWeek)
      && /loadSessionShifts\(pool, classId\)/.test(shiftList),
    // ⑤ 权限能力与前端个人合并路径
    r9: /key: 'course\.edit'/.test(perms)
      && /key: 'course\.shift'/.test(perms)
      && /key: 'course\.publish'/.test(perms),
    r10: /_mergePersonal\(/.test(page)
      && /api\.electiveSave\(/.test(page)
      && /api\.electiveDelete\(/.test(page),
    // ⑥ 不回归：复制本周已移除 / 临时换教室与改课表权限门禁在位
    r11: ['check-duty-no-copy-week.js', 'check-shift-room.js', 'check-timetable-perm.js']
      .every((f) => fs.existsSync(path.join(ROOT, 'scripts', f)))
  };
}

console.log('=== 课表同步范围门禁（card#972）===');
const J = judge(SRC);
ok(J.r1, '① upsert/delete 受 needTimetableEdit 权限闸（普通课改动权限约束仍生效）');
ok(J.r2, '① upsert 写 course/session 均带 class_id（班级真源、全班可见）');
ok(J.r3, '① delete 按 class_id 删 session 与 session_shift（全班一致删除）');
ok(J.r4, '① shiftSet 写 session_shift 带 class_id（调课/换教室全班可见）');
ok(J.r5, '② electiveSave 按 member_id + class_id 守本人行（个人选修不扩散）');
ok(J.r6, '② electiveDelete 按 member_id + class_id 守本人行（个人选修仅本人可删）');
ok(J.r7, '③ publishToClass 只取 member_timetable 的 COURSE，绝不读 personal_course');
ok(J.r8, '④ allSessions/listWeek/shiftList 均按 classId 取调课（不跨班兜底全表）');
ok(J.r9, '⑤ perms-registry 具备 course.edit/shift/publish 三项能力');
ok(J.r10, '⑤ 前端个人选修走 _mergePersonal + electiveSave/Delete，不写班级课次');
ok(J.r11, '⑥ 复制本周已移除、临时换教室与改课表权限门禁在位（无回归）');

console.log('\n── 自证（改坏一处必须翻红，M2）');
function mutateRoute(label, route, from, to, expectKey) {
  const raw = SRC.course;
  const block = routeBlock(raw, route);
  if (!block) { ok(false, label + '：路由块定位失败'); return; }
  const nb = block.split(from).join(to);
  if (nb === block) { ok(false, label + '：变异锚点未命中'); return; }
  const S = Object.assign({}, SRC, { course: raw.replace(block, nb) });
  ok(judge(S)[expectKey] === false, label + '：判据翻红');
}
mutateRoute('M1 去掉 upsert 权限闸', 'upsert', 'needTimetableEdit: true', 'needTimetableEdit: false', 'r1');
mutateRoute('M2 upsert 丢 class_id', 'upsert', 'INSERT INTO session (class_id, course_id', 'INSERT INTO session (course_id', 'r2');
mutateRoute('M3 delete 丢 class_id', 'delete', 'DELETE FROM session WHERE class_id = ?', 'DELETE FROM session WHERE 1 = ?', 'r3');
mutateRoute('M4 shiftSet 丢 class_id', 'shiftSet', 'INSERT INTO session_shift (class_id, session_id', 'INSERT INTO session_shift (session_id', 'r4');
mutateRoute('M5 选修更新丢本人守卫', 'electiveSave', 'WHERE id=? AND member_id=? AND class_id=?', 'WHERE id=?', 'r5');
mutateRoute('M6 选修删除丢本人守卫', 'electiveDelete', 'DELETE FROM personal_course WHERE id = ? AND member_id = ? AND class_id = ?', 'DELETE FROM personal_course WHERE id = ?', 'r6');
mutateRoute('M7 发布源改读个人选修表', 'publishToClass', 'FROM member_timetable', 'FROM personal_course', 'r7');
mutateRoute('M8 listWeek 读调课跨班兜底', 'listWeek', 'loadSessionShifts(pool, classId)', 'loadSessionShifts(pool)', 'r8');
{
  const S = Object.assign({}, SRC, { perms: SRC.perms.split("key: 'course.edit'").join("key: 'course.xxxx'") });
  ok(judge(S).r9 === false, 'M9 删除 course.edit 能力：判据翻红');
}
{
  const S = Object.assign({}, SRC, { page: SRC.page.split('_mergePersonal(').join('_mergeX(') });
  ok(judge(S).r10 === false, 'M10 前端个人合并被移除：判据翻红');
}

console.log('\n结果：' + pass + ' 过 / ' + fail + ' 红');
process.exit(fail ? 1 : 0);
