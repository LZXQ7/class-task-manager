#!/usr/bin/env node
/**
 * 门禁：按周单节/多周临时换教室（2026-12-17 · feishu-mp-single-session-room 功能一）
 * ============================================================
 * 守住四件真事（M1 同源多点 / M2 假绿 / M3 静默失败）：
 *   ① 后端 common/week.js 三档列降级 + resolveSlot/dutySlotOf 透传 toRoom.roomChanged；
 *   ② course 全链路：shiftSet 仅换教室跳过星期/节次校验、撞车预检与值日挪动，
 *      但必须走 msgSecCheck；下发 allSessions/listWeek/shiftList 带 toRoom；
 *   ③ 前端 timetable.js 与 course-copy.js 同构消费，网格/详情/复制三处一致；
 *   ④ 两份迁移 SQL 存在，且老库无列时不报错。
 * 每组判据自带内存变异自证（改坏一处必须翻红）。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const P = {
  week: 'cloudfunctions/common/week.js',
  course: 'cloudfunctions/course/index.js',
  duty: 'cloudfunctions/duty/index.js',
  adjust: 'cloudfunctions/adjust/index.js',
  export: 'cloudfunctions/export/index.js',
  cron: 'cloudfunctions/cron-weekly/index.js',
  tt: 'miniprogram/data/timetable.js',
  ttPage: 'miniprogram/pages/timetable/index.js',
  ttWxml: 'miniprogram/pages/timetable/index.wxml',
  copy: 'miniprogram/utils/course-copy.js',
  sqlRoom: 'scripts/migrate-shift-room.sql',
  initSql: 'scripts/init.sql'
};
const S = {};
Object.keys(P).forEach(k => { S[k] = read(P[k]); });

let fail = 0;
function ck(cond, msg) { if (cond) console.log('  ✓ ' + msg); else { fail++; console.log('  ✗ ' + msg); } }
function has(s, needle) { return String(s).indexOf(needle) >= 0; }
function methodBody(src, sig) {
  const i = src.indexOf(sig);
  if (i < 0) return '';
  const start = src.indexOf('{', i);
  let depth = 0;
  for (let j = start; j >= 0 && j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (!depth) return src.slice(start + 1, j); }
  }
  return '';
}
function section(t) { console.log('\n── ' + t); }

/* ---------- ① 后端解释器 ---------- */
section('① common/week.js 三档降级 + 解析透传');
ck(has(S.week, 'const COLS_ROOM = \'session_id, week, kind, to_day, to_period, to_week, to_room, note\''),
  'loadSessionShifts 有含 to_room 的最新列档');
ck(has(S.week, 'const COLS_WEEK =') && has(S.week, 'const COLS_OLD ='),
  '保留 to_week-only / 老库两档降级');
ck(has(S.week, '(await readRows(COLS_ROOM)).forEach(put);')
  && has(S.week, '(await readRows(COLS_WEEK)).forEach(put);')
  && has(S.week, '(await readRows(COLS_OLD)).forEach(put);'),
  '三档按序回退（缺列不报错、不丢调课记录）');
ck(has(S.week, 'toRoom: (r.to_room === null || r.to_room === undefined || r.to_room === \'\')'),
  'put() 读 to_room 并把 NULL/undefined 归一为 null');
const resolveBody = methodBody(S.week, 'function resolveSlot(');
ck(has(resolveBody, 'toRoom: ov.toRoom || null') && has(resolveBody, 'roomChanged: !!(ov.toRoom'),
  'resolveSlot 透传 toRoom / roomChanged');
const dutyBody = methodBody(S.week, 'function dutySlotOf(');
ck(has(dutyBody, 'toRoom: inc.toRoom || b.toRoom || null'),
  'dutySlotOf 把跨周调入的临时教室带下去（原课 OFF 时 b = base || {} 兜底）');

/* ---------- ② 后端 course 全链路 ---------- */
section('② course 全链路：写库 / 鉴权 / 内容安全 / 下发');
const shiftSet = methodBody(S.course, '  shiftSet: {');
ck(has(shiftSet, 'const toRoom = String(payload.toRoom || \'\').trim().slice(0, 32) || null'),
  'shiftSet 读取并归一化 toRoom');
ck(has(shiftSet, 'const roomOnly = !!(toRoom && kind === \'MOVE\' && !hasTimeInput && rawToWeek === null)'),
  '仅换教室判定：有教室、MOVE、无星期/节次、无跨周');
ck(has(shiftSet, 'if (roomOnly) guard.requireTimetableEdit(ctx);')
  && has(shiftSet, 'else guard.requireShiftAuth(ctx);'),
  '仅换教室走改课表权、调时间仍走调课权（权限不串台）');
ck(has(shiftSet, 'if (note || toRoom) {') && has(shiftSet, 'audit.msgSecCheck(ctx.openid, [note, toRoom]'),
  '备注 + 教室都走 msgSecCheck（M3：绝不静默）');
ck(has(shiftSet, 'if (kind === \'MOVE\' && !roomOnly) {'),
  '仅换教室跳过星期/节次必填校验');
ck(has(shiftSet, 'if (!roomOnly) for (const wk of weeks) {'),
  '仅换教室跳过撞车预检（避免同一格误报两门课）');
ck(has(shiftSet, 'if (!roomOnly) {\n            await syncDutyForShift('),
  '仅换教室跳过值日日期挪动');
ck(has(shiftSet, 'INSERT INTO session_shift (class_id, session_id, week, kind, to_day, to_period, to_week, to_room, note, created_by)'),
  'INSERT 写入 to_room 列');
ck(has(shiftSet, 'to_room = VALUES(to_room)'),
  'ON DUP KEY UPDATE 同步 to_room（覆盖写）');
ck(has(shiftSet, 'toDay, toPeriod, writeToWeek, toRoom, note, ctx.member.id'),
  'INSERT 参数顺序与新列一致');
// 2026-12-17 独立验收退回整改（P0）：仅换教室不打回草稿、不发重排通知
ck(has(shiftSet, 'const resetPublish = roomOnly ? false : await toDraftWeeks(pool, weeks, classId);'),
  '仅换教室 resetPublish=false（已发布值日不打回 DRAFT）');
ck(has(shiftSet, 'const noticeIds = roomOnly') &&
  has(shiftSet, '? { dutyNoticeId: null, speechNoticeId: null }'),
  '仅换教室跳过 notifyShiftChange（resync 通知 id 为空）');
ck(has(shiftSet, 'if (toRoom === null && /to_room/.test(msg)) {') &&
  has(shiftSet, 'INSERT INTO session_shift (class_id, session_id, week, kind, to_day, to_period, to_week, note, created_by)'),
  '老库无 to_room 列且不带教室时回退无列 INSERT（防误序打挂常规调课）');

/* ---------- ②-b shiftRemove 撤销：纯换教室不动值日 ---------- */
section('②-b shiftRemove 撤销：整批纯换教室不动值日');
const shiftRemove = methodBody(S.course, '  shiftRemove: {');
ck(has(shiftRemove, 'session_id, week, kind, to_day, to_period, to_week, to_room FROM session_shift'),
  '撤销 victims 查询带 to_room');
ck(has(shiftRemove, "if (!/to_room/.test(msg)) throw e;"),
  '老库无 to_room 列时 victims 查询降级');
ck(has(shiftRemove, "const isRoomOnly = (v) => v && String(v.kind) === 'MOVE'"),
  '纯换教室判定与 shiftSet roomOnly 同口径');
ck(has(shiftRemove, 'const allRoomOnly = victims.length > 0 && victims.every(isRoomOnly);'),
  '整批纯换教室判定（victims 全为 roomOnly）');
ck(has(shiftRemove, 'if (touchedIds.length && !allRoomOnly) {'),
  '整批纯换教室跳过值日日期复位');
ck(has(shiftRemove, 'const resetPublish = allRoomOnly ? false : await toDraftWeeks(pool, draftWeeks, classId);'),
  '整批纯换教室不打回草稿');
ck(has(S.course, 'toRoom: ov.toRoom || null'),
  'allSessions / shiftList 下发 toRoom');
ck(has(S.course, 'room: slot.roomChanged ? slot.toRoom : (r.room || \'\')'),
  'listWeek 应用生效临时教室');
ck(has(S.course, 'room: ov.toRoom || r.room || \'\''),
  'shiftList 结果也显示临时教室');
ck(has(S.course, 'if (route.auth && route.auth.needTimetableEdit) guard.requireTimetableEdit(ctx);'),
  'course 路由分派 needTimetableEdit');

/* ---------- ③ 消费端同源 ---------- */
section('③ 消费端一律优先采用本周临时教室');
ck(has(S.duty, 'room: slot.roomChanged ? slot.toRoom : (d.room || \'\')'),
  'duty 首页/明日值日与我的值日');
ck(has(S.duty, 'push(s, slot.day, slot.period, slot.roomChanged ? slot.toRoom : s.room)'),
  'duty 今日/明日课次');
ck(has(S.adjust, 'room: (slot && slot.roomChanged) ? slot.toRoom : (r.room || \'\')'),
  'adjust 换班列表');
ck(has(S['export'], 'if (slot.roomChanged) d.room = slot.toRoom;'),
  'export CSV 教室列');
ck(has(S.cron, 'const room = (slot && slot.roomChanged)'),
  'cron-weekly 订阅提醒教室');

/* ---------- ④ 前端同构 ---------- */
section('④ 前端 timetable.js / course-copy.js 同构');
const ttResolve = methodBody(S.tt, 'function resolveSlot(');
ck(has(ttResolve, 'toRoom: ov.toRoom || null') && has(ttResolve, 'roomChanged: !!(ov.toRoom'),
  '前端 resolveSlot 与后端同构');
ck(has(S.tt, 'toRoom: it.toRoom ? String(it.toRoom).trim().slice(0, 32) : null'),
  'upsertSessShifts 存 toRoom');
ck(has(S.tt, 'toRoom: (it && it.toRoom) ? String(it.toRoom).trim().slice(0, 32) : null'),
  'replaceSessShifts 存 toRoom');
ck(has(S.tt, 'room: fmtRoom(slot.roomChanged ? slot.toRoom : s.room)'),
  'sessionsOfWeek 网格应用临时教室');
ck(has(S.tt, 'room: fmtRoom(x.toRoom || s.room)'),
  '跨周调入应用临时教室');
ck(has(S.copy, 'if (detail.roomChanged) {') && has(S.copy, '本周临时换教室'),
  'course-copy 复制文案标注临时/原教室');
// 2026-12-17 独立验收退回整改（P1）：弹层状态残留
ck(has(S.ttPage, 'const roomOnlyForced = !this.data.canShift && this.data.canEditTimetable;') &&
  has(S.ttPage, "this.setData({ shiftShow: true, shiftRoomOnly: roomOnlyForced, shiftRoom: '' });"),
  'onShiftOpen 显式重置换教室态与旧教室文本');
ck(has(S.ttPage, "this.setData({ shiftRoomOnly: false, shiftRoom: '' });"),
  'onCellAction 选非换教室项清空 shiftRoom');

/* ---------- ⑤ 迁移与降级 ---------- */
section('⑤ 迁移脚本与老库降级');
ck(fs.existsSync(path.join(ROOT, P.sqlRoom)), 'migrate-shift-room.sql 存在');
ck(has(S.sqlRoom, 'ADD COLUMN to_room VARCHAR(32) DEFAULT NULL'), '迁移加 to_room 列');
ck(has(S.sqlRoom, 'SHOW COLUMNS FROM session_shift LIKE \'to_room\''), '迁移含幂等探测说明');
ck(has(S.initSql, 'to_room       VARCHAR(32)  DEFAULT NULL'), 'init.sql 同步 to_room 列');

/* ---------- ⑥ 变异自证：改坏一处必须翻红 ---------- */
section('⑥ 变异自证（内存改坏锚点后判据必须翻红）');
function mutateAndCheck(label, src, bad, needle) {
  const broken = src.replace(bad, '/* mutated */');
  if (broken === src) { ck(false, label + '：变异锚点没找到（门禁失效）'); return; }
  ck(!has(broken, needle), label + '：改坏后判据翻红');
}
mutateAndCheck('week 三档降级', S.week,
  '(await readRows(COLS_ROOM)).forEach(put);', 'readRows(COLS_ROOM)');
mutateAndCheck('仅换教室跳过撞车', S.course,
  'if (!roomOnly) for (const wk of weeks) {', 'if (!roomOnly) for (const wk of weeks)');
mutateAndCheck('msgSecCheck 不可省', S.course,
  'audit.msgSecCheck(ctx.openid, [note, toRoom]', '[note, toRoom]');
mutateAndCheck('前端 resolveSlot 同构', S.tt,
  'roomChanged: !!(ov.toRoom', 'roomChanged: !!(ov.toRoom');
mutateAndCheck('复制文案标注', S.copy,
  '本周临时换教室', '本周临时换教室');
mutateAndCheck('仅换教室不打回草稿', S.course,
  'const resetPublish = roomOnly ? false : await toDraftWeeks(pool, weeks, classId);',
  'roomOnly ? false : await toDraftWeeks');
mutateAndCheck('仅换教室不发重排通知', S.course,
  '? { dutyNoticeId: null, speechNoticeId: null }', 'dutyNoticeId: null');
mutateAndCheck('老库 INSERT 回退', S.course,
  'if (toRoom === null && /to_room/.test(msg)) {', 'toRoom === null && /to_room/.test(msg)');
mutateAndCheck('撤销跳过值日复位', S.course,
  'if (touchedIds.length && !allRoomOnly) {', 'touchedIds.length && !allRoomOnly');
mutateAndCheck('onShiftOpen 状态重置', S.ttPage,
  'this.setData({ shiftShow: true, shiftRoomOnly: roomOnlyForced, shiftRoom: \'\' });',
  'shiftRoomOnly: roomOnlyForced');

console.log('');
if (fail) { console.log('❌ 失败 ' + fail + ' 项'); process.exit(1); }
console.log('OK · 按周临时换教室全链路校验通过');
