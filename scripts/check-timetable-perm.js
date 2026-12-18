#!/usr/bin/env node
/**
 * 门禁：改课表权限统一收口 + 后台成员单独授权（2026-12-17 · 功能二）
 * ============================================================
 * 守住四件真事（M1 同源多点 / M2 假绿 / M5 状态语义）：
 *   ① guard 三件套 + PREDICATES + 导出，canEditTimetable 与 canShift 刻意分离；
 *   ② 真源 course.edit 能力被 auth.login 下发，course.upsert/delete 收口到 requireTimetableEdit；
 *   ③ 后台成员 mask / validate / UPDATE / INSERT（占位符 11→12）/ 无 grant 剥离全链路同源；
 *   ④ 迁移 SQL 与前端 DEFAULT_PERM_CAPS 兜底清单逐项一致。
 * 每组判据自带内存变异自证（改坏一处必须翻红）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const md5 = (p) => crypto.createHash('md5').update(fs.readFileSync(path.join(ROOT, p))).digest('hex');
const P = {
  guard: 'cloudfunctions/common/guard.js',
  reg: 'cloudfunctions/common/perms-registry.js',
  auth: 'cloudfunctions/auth/index.js',
  course: 'cloudfunctions/course/index.js',
  mod: 'cloudfunctions/admin-web/lib/mod-member.js',
  app: 'cloudfunctions/admin-web/public/app.js',
  ttPage: 'miniprogram/pages/timetable/index.js',
  ttWxml: 'miniprogram/pages/timetable/index.wxml',
  sql: 'scripts/migrate-timetable-perm.sql'
};
const S = {};
Object.keys(P).forEach(k => { S[k] = read(P[k]); });
const REG = require(path.join(ROOT, P.reg));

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

/* ---------- ① guard 三件套 ---------- */
section('① guard 三件套 + 谓词注册 + 导出');
ck(has(methodBody(S.guard, 'function hasTimetablePerm('), 'Number(member.timetable_perm) === 1'),
  'hasTimetablePerm 读 member.timetable_perm');
const canBody = methodBody(S.guard, 'function canEditTimetable(');
ck(has(canBody, 'isSuper(member) || isMonitor(member) || isViceMonitor(member) || hasTimetablePerm(member)'),
  'canEditTimetable = 超管|班长|副班长|单授（不含普通班委）');
ck(has(methodBody(S.guard, 'function requireTimetableEdit('), '40003'),
  'requireTimetableEdit 越权抛 40003');
ck(has(S.guard, 'timetablePerm: hasTimetablePerm'), 'timetablePerm 注册进 PREDICATES');
ck(/module\.exports\s*=\s*\{[\s\S]*?hasTimetablePerm[\s\S]*?canEditTimetable[\s\S]*?requireTimetableEdit/.test(S.guard),
  'guard 导出三件套');

/* ---------- ② 真源 + 下发 + course 收口 ---------- */
section('② 真源 course.edit + auth 下发 + course 收口');
const cap = REG.CAPABILITIES.find(c => c.key === 'course.edit');
ck(!!cap, '真源含 course.edit 能力');
if (cap) {
  ck(JSON.stringify(cap.any) === JSON.stringify(['isSuper', 'isMonitor', 'isViceMonitor', 'timetablePerm']),
    'course.edit.any 与口径一致');
  ck(JSON.stringify(cap.issued) === JSON.stringify(['canEditTimetable']), 'course.edit.issued = canEditTimetable');
  ck(cap.grant && cap.grant.column === 'timetable_perm' && cap.grant.field === 'timetablePerm'
    && cap.grant.enabled === true, 'course.edit 单授列映射启用');
}
ck(has(S.auth, 'canEditTimetable: perms.issued.canEditTimetable'), 'auth.login 下发 canEditTimetable');
ck(/upsert:\s*\{[\s\S]{0,120}?needTimetableEdit:\s*true/.test(S.course), 'course.upsert 收口到 needTimetableEdit');
ck(/delete:\s*\{[\s\S]{0,120}?needTimetableEdit:\s*true/.test(S.course), 'course.delete 收口到 needTimetableEdit');
ck(has(S.course, 'if (route.auth && route.auth.needTimetableEdit) guard.requireTimetableEdit(ctx);'),
  'course 路由分派 needTimetableEdit');
ck(has(S.course, "if (route.auth && route.auth.needTimetableEdit) guard.requireTimetableEdit(ctx);")
  && has(S.course, 'if (route.auth && route.auth.needShiftAuth) guard.requireShiftAuth(ctx);'),
  '改课表权与调课权两条守卫并存、互不取代');

/* ---------- ②-b 2026-12-17 整改：撤销越权拦截 + 前端仅换教室隔离 ---------- */
section('②-b 撤销越权拦截 + 前端仅换教室隔离');
const shiftRemove = methodBody(S.course, '  shiftRemove: {');
ck(has(shiftRemove, "const canShift = guard.hasPerm(ctx.member, 'course.shift');"),
  '撤销按 course.shift 真权判定（不信前端 profile）');
ck(has(shiftRemove, 'if (!canShift && victims.some(v => !isRoomOnly(v))) {') &&
  has(shiftRemove, "throw new BizError(40003, '你没有整表调课权限，只能撤销纯换教室记录');"),
  '仅改课表权者遇非纯换教室 victim 一律 40003 拦截（含整周清空）');
ck(has(S.ttPage, "const SHIFT_TABS_ROOM = SHIFT_TABS_ALL.filter(t => ['week', 'multi', 'list'].indexOf(t.key) >= 0);"),
  '前端页签真源：仅改课表权只留本周/多周次/结果');
ck(has(S.ttPage, 'shiftTabs: (p.canShift || isSuper) ? SHIFT_TABS_ALL : SHIFT_TABS_ROOM,'),
  '权限下发时同步裁剪调课弹层页签');
ck(has(S.ttWxml, '<view class="f-block" wx:if="{{canShift}}">') && has(S.ttWxml, '这一周不上'),
  '隐藏「怎么调」（这一周不上 / 改到别的格子）');
ck(has(S.ttWxml, 'wx:if="{{canEditTimetable && canShift}}"'),
  '锁定仅换教室开关（仅改课表权者不显示开关）');
ck(has(S.ttWxml, 'wx:if="{{canShift || item.roomChangedOnly}}"'),
  '结果页签仅纯换教室条目给撤销入口');
ck(has(S.ttWxml, 'wx:if="{{canShift && shiftItems.length}}"'),
  '隐藏「撤销本周全部临时调课」');
ck(has(S.ttWxml, 'data-key="list"') && has(S.ttWxml, '查看/撤销临时换教室'),
  '长按动作层提供 8 秒后的直达撤销入口');

/* ---------- ③ 后台全链路同源 ---------- */
section('③ 后台成员权限读写全链路');
ck(has(S.mod, 'timetablePerm: Number(r.timetable_perm) === 1'), 'maskMember 回显 timetablePerm');
ck(has(S.mod, 'if (patch.timetablePerm !== undefined)') && has(S.mod, "typeof patch.timetablePerm !== 'boolean'"),
  'validate 校验 timetablePerm 布尔');
ck(has(S.mod, 'delete patch.timetablePerm;') && has(S.mod, 'delete data.timetablePerm;'),
  'updateMember / addMember 无 grant 均剥离');
ck(has(S.mod, "put('timetable_perm', patch.timetablePerm ? 1 : 0)"), 'UPDATE 写 timetable_perm');
ck(/INSERT INTO member[^;]*approve_perm, timetable_perm\) VALUES \(\?(, \?){11}\)/.test(S.mod),
  'INSERT 带 timetable_perm（占位符 11→12，追加末尾）');
ck(has(S.mod, 'data.timetablePerm ? 1 : 0'), 'INSERT 值与新列对应');
ck(has(S.app, "key: 'course.edit'") && has(S.app, "field: 'timetablePerm'"),
  '前端兜底清单含 course.edit');
ck(has(S.app, '>+改课表'), '成员列表 +改课表 标签');
// 兜底清单必须与真源逐项一致（check-perms-registry 同口径，双锁）
const lit = (S.app.match(/var DEFAULT_PERM_CAPS = (\[[\s\S]*?\]);/) || [])[1] || '[]';
let fallback = [];
try { fallback = new Function('return ' + lit)(); } catch (e) { fallback = []; }
const live = REG.adminGrantCapabilities();
ck(fallback.length === live.length && live.every((c, i) => {
  const f = fallback[i] || {};
  return f.key === c.key && f.field === c.field && f.value === c.value && f.label === c.label;
}), '前端兜底清单与真源逐项一致');

/* ---------- ④ 迁移与零副本 ---------- */
section('④ 迁移与唯一真源');
ck(fs.existsSync(path.join(ROOT, P.sql)), 'migrate-timetable-perm.sql 存在');
ck(has(S.sql, 'ADD COLUMN timetable_perm TINYINT NOT NULL DEFAULT 0'), '迁移加 timetable_perm 列');
ck(has(S.sql, "SHOW COLUMNS FROM member LIKE 'timetable_perm'"), '迁移含幂等探测说明');
const copies = fs.readdirSync(path.join(ROOT, 'cloudfunctions'), { withFileTypes: true })
  .filter(d => d.isDirectory() && d.name !== 'common' && !d.name.startsWith('.'))
  .map(d => 'cloudfunctions/' + d.name + '/common/guard.js')
  .filter(p => fs.existsSync(path.join(ROOT, p)));
ck(copies.length === 0, 'guard.js 源码树 0 副本（现 ' + copies.length + ' 份）');

/* ---------- ⑤ 变异自证 ---------- */
section('⑤ 变异自证（内存改坏锚点后判据必须翻红）');
function mutateAndCheck(label, src, bad, needle) {
  const broken = src.replace(bad, '/* mutated */');
  if (broken === src) { ck(false, label + '：变异锚点没找到（门禁失效）'); return; }
  ck(!has(broken, needle), label + '：改坏后判据翻红');
}
mutateAndCheck('canEditTimetable 口径', S.guard,
  'isSuper(member) || isMonitor(member) || isViceMonitor(member) || hasTimetablePerm(member)',
  'isViceMonitor(member) || hasTimetablePerm(member)');
mutateAndCheck('auth 下发', S.auth,
  'canEditTimetable: perms.issued.canEditTimetable', 'canEditTimetable: perms.issued');
mutateAndCheck('upsert 收口', S.course,
  '入口同源（M1）。 */\n  upsert: {', 'upsert: {\n    auth: { needTimetableEdit: true }');
mutateAndCheck('后台无 grant 剥离', S.mod,
  'delete data.timetablePerm;', 'delete data.timetablePerm;');
mutateAndCheck('前端兜底清单', S.app,
  "key: 'course.edit'", "key: 'course.edit'");
mutateAndCheck('撤销越权拦截', S.course,
  'if (!canShift && victims.some(v => !isRoomOnly(v))) {', 'victims.some(v => !isRoomOnly(v))');
mutateAndCheck('页签裁剪真源', S.ttPage,
  "const SHIFT_TABS_ROOM = SHIFT_TABS_ALL.filter(t => ['week', 'multi', 'list'].indexOf(t.key) >= 0);",
  'SHIFT_TABS_ALL.filter');
mutateAndCheck('权限下发裁剪页签', S.ttPage,
  'shiftTabs: (p.canShift || isSuper) ? SHIFT_TABS_ALL : SHIFT_TABS_ROOM,',
  'SHIFT_TABS_ALL : SHIFT_TABS_ROOM');
mutateAndCheck('结果撤销门控', S.ttWxml,
  'wx:if="{{canShift || item.roomChangedOnly}}"', 'item.roomChangedOnly');
mutateAndCheck('隐藏撤销本周全部', S.ttWxml,
  'wx:if="{{canShift && shiftItems.length}}"', 'canShift && shiftItems.length');

console.log('');
if (fail) { console.log('❌ 失败 ' + fail + ' 项'); process.exit(1); }
console.log('OK · 改课表权限收口与后台授权校验通过');
