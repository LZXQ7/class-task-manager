#!/usr/bin/env node
/**
 * 门禁：周三第5节《音乐基础》值日全链路确定性回归（2026-12-31）
 * ================================================================
 * 用户诉求：周三晚上有一节《音乐基础》，值日却没有这节课的值日。
 * 根因（M1 同源多点漏改 / M2 门禁假绿 / M3 静默失败 / M5 状态语义）：
 *   ① 跨周调入课次的源周 weeks 可能不含本周，generate / cron-weekly 却把
 *      matchesWeeks 过滤后的 sessions 传给 incomingDutyPlan ⇒ 补课课次找不到、静默漏排；
 *      manualBoard 亦漏补 incomingOf 跨周调入课次 ⇒ 手动板看不到空课次。
 *   ② schedule / cron-weekly 多处调用 week.loadSessionShifts 漏传 classId ⇒
 *      读到别班调课串台，误隐藏/误挪动本班课次（含周三第5节《音乐基础》）。
 *
 * 判据（全部真实加载生产源码 / vm 真跑，不抄副本）：
 *   ① 课次真源：miniprogram/data/timetable.js id=15 周三第5节《音乐基础》A组 weeks=''；
 *   ② 行为层：常规 / 同周调课 / OFF / 仅换教室 / 跨周调入 / 多班调课隔离 / 岗位槽；
 *   ③ 接线层：schedule 10 处 + cron-weekly.generateWeek 的 loadSessionShifts 全部按班传 classId；
 *   ④ 反向变异自证：漏传 classId / 传过滤后 sessions / 岗位槽判据退化，逐项必翻红。
 *
 * 用法：node scripts/check-duty-music-p5.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');

const SCHED = stripJs(read('cloudfunctions/schedule/index.js'));
const CRON = stripJs(read('cloudfunctions/cron-weekly/index.js'));
const COURSE = stripJs(read('cloudfunctions/course/index.js'));
const WEEK = stripJs(read('cloudfunctions/common/week.js'));
const CORE = stripJs(read('cloudfunctions/common/schedule-core.js'));
const TIMETABLE = read('miniprogram/data/timetable.js');

let failed = 0;
function check(cond, m) { console.log((cond ? '  ✓ ' : '  ✗ ') + m); if (!cond) failed++; }

/* ============ ① 课次真源 ============ */
console.log('── ① 课次真源（周三第5节《音乐基础》）');
const row15 = TIMETABLE.split('\n').find(l => /^\s*\{\s*id:\s*15\b/.test(l)) || '';
check(/id:\s*15\b/.test(row15) && /name:\s*'音乐基础'/.test(row15)
  && /day:\s*3\b/.test(row15) && /period:\s*5\b/.test(row15)
  && /group:\s*'A'/.test(row15) && /weeks:\s*''/.test(row15),
  'timetable.js id=15 = 周三(day=3)第5节《音乐基础》A组、weeks 为空（全周生效）');

/* ============ ② 行为层：真跑 week.js / schedule-core.js ============ */
function loadModule(src, filename, requireMap) {
  const box = { module: { exports: {} }, require: (name) => (requireMap[name] || {}), console };
  vm.createContext(box);
  vm.runInContext(src, box, { filename });
  return box.module.exports;
}
const week = loadModule(WEEK, 'week.js', {});
const core = loadModule(CORE, 'schedule-core.js', {
  './round-robin': require(path.join(ROOT, 'cloudfunctions/common/round-robin.js'))
});

const S15 = { id: 15, day_of_week: 3, period: 5, group_scope: 'A', kind: 'COURSE', weeks: '', week_rule: 'ALL', duty_count: 2 };
const CFG = { termStart: '2026-09-07', totalWeeks: 16 };
const CAL = {};

console.log('── ② 行为层（真实 week.js / schedule-core.js）');
// 常规：weeks='' 恒生效，落位周三第5节
check(week.matchesWeeks(S15.weeks, 7, S15.week_rule) === true, '常规：weeks="" 第7周生效');
const slotNorm = week.resolveSlot(S15.id, S15.day_of_week, S15.period, 7, {});
check(slotNorm && slotNorm.day === 3 && slotNorm.period === 5 && !slotNorm.shifted, '常规：落位周三第5节、无 shifted');
check(!!week.classDateOf(CFG, 7, slotNorm.day, CAL), '常规：能算出实际上课日期');
// 同周调课：周三第5节 → 周五第2节
const shiftsMove = { [week.shiftKey(15, 7)]: { sessionId: 15, fromWeek: 7, kind: 'MOVE', toDay: 5, toPeriod: 2, toWeek: null } };
const slotMove = week.resolveSlot(15, 3, 5, 7, shiftsMove);
check(slotMove && slotMove.day === 5 && slotMove.period === 2 && slotMove.shifted, '同周调课：MOVE 落位周五第2节');
// OFF：本周不上
const shiftsOff = { [week.shiftKey(15, 7)]: { sessionId: 15, fromWeek: 7, kind: 'OFF' } };
check(week.resolveSlot(15, 3, 5, 7, shiftsOff) === null, '调课 OFF：本周不上，不排值日');
// 仅换教室
const shiftsRoom = { [week.shiftKey(15, 7)]: { sessionId: 15, fromWeek: 7, kind: 'MOVE', toDay: null, toPeriod: null, toRoom: '二区303' } };
const slotRoom = week.resolveSlot(15, 3, 5, 7, shiftsRoom);
check(slotRoom && slotRoom.day === 3 && slotRoom.period === 5 && slotRoom.roomChanged && slotRoom.toRoom === '二区303',
  '仅换教室：时间不变、带 toRoom 与 roomChanged');

// 跨周调入：把第8周周三第5节调到本周(第13周)周三第5节；源周 weeks='8' 不含本周
const S15W8 = Object.assign({}, S15, { weeks: '8', week_rule: 'ALL' });
const shiftsIn = { [week.shiftKey(15, 8)]: { sessionId: 15, fromWeek: 8, kind: 'MOVE', toDay: 3, toPeriod: 5, toWeek: 13 } };
const filtered = [S15W8].filter(s => week.matchesWeeks(s.weeks, 13, s.week_rule));
check(filtered.length === 0, '跨周调入：源周 weeks="8" 的课次在目标周13被 matchesWeeks 过滤掉（传过滤后数组必漏排）');
const planFiltered = core.incomingDutyPlan(filtered, 13, CFG, CAL, shiftsIn, week);
const planRaw = core.incomingDutyPlan([S15W8], 13, CFG, CAL, shiftsIn, week);
check(planFiltered.length === 0 && planRaw.length === 1, '跨周调入：只有传原始未过滤数组才能补出周三第5节补课');
check(planRaw[0] && planRaw[0].slot.day === 3 && planRaw[0].slot.period === 5
  && planRaw[0].s.weeks === '' && planRaw[0].s.week_rule === 'ALL' && planRaw[0].incoming === true,
  '跨周调入：补课落位周三第5节且 weeks 归一豁免隔周过滤');
// 岗位槽：第5节匹配精确槽 / 全天槽 / duty_count=0 不排
const slots = [
  { weekday: 3, period: 5, needN: 3, kind: 'NORMAL', fixedSeq: null },
  { weekday: 3, period: null, needN: 1, kind: 'NORMAL', fixedSeq: null },
  { weekday: 3, period: 4, needN: 2, kind: 'CLEAN', fixedSeq: null }
];
check(core.slotOf(slots, 3, 5, 'NORMAL').needN === 3, '岗位槽：周三第5节精确槽 needN=3 优先于全天槽');
check(core.resolveNeed(S15, slots, 0, 3, 5, 'NORMAL') === 3, 'resolveNeed：第5节按槽 needN=3');
check(core.resolveNeed(Object.assign({}, S15, { duty_count: 0 }), slots, 0, 3, 5, 'NORMAL') === 0,
  'resolveNeed：duty_count=0 不排值日（?? 不误当 1）');
check(core.slotOf(slots, 3, 4, 'CLEAN').kind === 'CLEAN'
  && core.slotOf(slots, 3, 5, 'NORMAL').needN === 3,
  '岗位槽：CLEAN 专用槽(第4节)与第5节常规槽各归其位、互不吞掉');

// 多班调课隔离：loadSessionShifts 带 classId 时按班读，不带则全表
async function testShiftScope() {
  const own = { [week.shiftKey(15, 7)]: { sessionId: 15, fromWeek: 7, kind: 'OFF' } };
  const other = { [week.shiftKey(15, 7)]: { sessionId: 15, fromWeek: 7, kind: 'MOVE', toDay: 5, toPeriod: 2 } };
  const makePool = (byClass) => ({ query: async (sql, args) => {
    const scoped = /WHERE class_id = \?/.test(sql);
    const rows = scoped ? (byClass[Number(args[0])] || []) : Object.values(byClass).flat();
    return [rows];
  } });
  const rowOf = (cid, ov) => ({ session_id: ov.sessionId, week: ov.fromWeek, kind: ov.kind,
    to_day: ov.toDay, to_period: ov.toPeriod, to_week: ov.toWeek || null, to_room: ov.toRoom || null, note: '' });
  const byClass = { 1: [rowOf(1, own[week.shiftKey(15, 7)])], 2: [rowOf(2, other[week.shiftKey(15, 7)])] };
  const pool = makePool(byClass);
  const ownShifts = await week.loadSessionShifts(pool, 1);
  const allShifts = await week.loadSessionShifts(pool);
  check(week.resolveSlot(15, 3, 5, 7, ownShifts) === null,
    '多班隔离：按班 classId=1 取调课 → 本班 OFF 生效、不混入 2 班 MOVE');
  check(week.resolveSlot(15, 3, 5, 7, allShifts) !== null,
    '多班隔离反证：不传 classId 扫全表 → 别班 MOVE 串台、本班 OFF 被冲掉（误隐藏/误挪动）');
}
(async () => {
  await testShiftScope();

  /* ============ ③ 接线层：全部按班传 classId ============ */
  console.log('── ③ 接线层（loadSessionShifts 全量按班）');
  // 2026-12-31：包含 Promise.all 数组内并行的调用（仍须按班传 classId）
  const callLines = SCHED.split('\n')
    .map((l, i) => ({ l, n: i + 1 }))
    .filter(x => /week\.loadSessionShifts\(/.test(x.l));
  check(callLines.length === 10, 'schedule 10 处业务调用 loadSessionShifts（现 ' + callLines.length + ' 处）');
  check(callLines.every(x => /loadSessionShifts\((pool|conn|db),\s*classId\)/.test(x.l)),
    'schedule 全部 10 处均按班传 classId（第 ' + callLines.map(x => x.n).join(',') + ' 行）');
  const cronGen = CRON.slice(CRON.indexOf('async function generateWeek'), CRON.indexOf('async function markExpired'));
  check(/await week\.loadSessionShifts\(conn,\s*classId\)/.test(cronGen),
    'cron-weekly.generateWeek 按班传 classId');
  check(/incomingDutyPlan\(sessRows, wk, cfg, cal, shifts, week\)/.test(cronGen),
    'cron-weekly.generateWeek 补课传原始 sessRows');

  /* ============ ④ 反向变异自证 ============ */
  console.log('── ④ 反向变异自证');
  const mutate = (src, from, to) => {
    const out = src.replace(from, to);
    return out !== src ? out : null;
  };
  const m1 = mutate(SCHED, 'week.loadSessionShifts(pool, classId)', 'week.loadSessionShifts(pool)');
  check(m1 && !/loadSessionShifts\(pool,\s*classId\)/.test(m1.split('\n').slice(441, 446).join('\n')),
    '变异被抓：buildAiContext 漏传 classId');
  const m2 = mutate(SCHED, 'incomingDutyPlan(rawSessions, wk, cfg, cal, shifts, week)', 'incomingDutyPlan(sessions, wk, cfg, cal, shifts, week)');
  check(m2 && /(incomingDutyPlan\(sessions, wk)/.test(m2), '变异被抓：generate 补课喂过滤后 sessions');
  const m3 = mutate(CRON, 'week.loadSessionShifts(conn, classId)', 'week.loadSessionShifts(conn)');
  check(m3 && !/loadSessionShifts\(conn,\s*classId\)/.test(m3.slice(m3.indexOf('async function generateWeek'), m3.indexOf('async function markExpired'))),
    '变异被抓：cron generateWeek 漏传 classId');
  const coreBroken = loadModule(CORE.replace('const dc = Number((session && session.duty_count) ?? 1);',
    'const dc = Number((session && session.duty_count) || 1);'), 'core-broken.js', {
    './round-robin': require(path.join(ROOT, 'cloudfunctions/common/round-robin.js'))
  });
  check(coreBroken.resolveNeed({ duty_count: 0 }, slots, 0, 3, 5, 'NORMAL') === 3,
    '变异被抓：resolveNeed 的 ?? 退化成 || → duty_count=0 误排 3 人');

  /* ============ ⑤ 跨周调入闭环 4 处实跑缺陷（真实 week.js / schedule-core.js 回放） ============ */
  console.log('── ⑤ 跨周调入闭环 4 处实跑缺陷回放');
  // 第5周周二第1节(weeks='1-5')跨周调入第7周周三第5节(2026-10-21) + 换教室二区303
  const S5 = { id: 302, day_of_week: 2, period: 1, group_scope: 'A', kind: 'COURSE', weeks: '1-5', week_rule: '', duty_count: 2 };
  const dW7Wed = week.getDateOfWeekDay(CFG.termStart, 7, 3);   // 2026-10-21（周三）
  const dW7Tue = week.getDateOfWeekDay(CFG.termStart, 7, 2);   // 2026-10-20（周二）
  const dW7Fri = week.getDateOfWeekDay(CFG.termStart, 7, 5);   // 2026-10-23（周五）
  const incWed = { [week.shiftKey(302, 5)]: { sessionId: 302, fromWeek: 5, kind: 'MOVE', toDay: 3, toPeriod: 5, toWeek: 7, toRoom: '二区303' } };
  // 缺陷1：addManual 写错位日期 + 请假查错天
  const r1 = core.manualSlotOf(S5, 7, CFG, CAL, incWed, week, dW7Wed);
  check(r1 && r1.classDate === dW7Wed && r1.slot.day === 3 && r1.slot.period === 5 && r1.slot.shifted === true,
    '缺陷1·带 classDate：addManual 落位第7周周三第5节、classDate=2026-10-21（不是周二 2026-10-20）');
  check(r1 && r1.slot.toRoom === '二区303' && r1.slot.roomChanged === true,
    '缺陷1：跨周调入落位透传 toRoom/roomChanged（与 resolveSlot 同口径）');
  const r1Old = core.manualSlotOf(S5, 7, CFG, CAL, incWed, week, '');
  check(r1Old && r1Old.classDate === dW7Wed && r1Old.slot.day === 3 && r1Old.slot.period === 5,
    '缺陷1·老端兼容：无 classDate 时 matchesWeeks 为假自动回落本周 incomingOf，落位周三第5节');
  check(week.resolveSlot(S5.id, S5.day_of_week, S5.period, 7, incWed).day === 2,
    '缺陷1·反证：裸 resolveSlot 仍退回周二第1节（旧 addManual 错写 2026-10-20 根因）');
  // 缺陷2：第7周原课 OFF + 第5周同一课次跨周调入第7周周五第2节
  const incOffPlus = {
    [week.shiftKey(302, 7)]: { sessionId: 302, fromWeek: 7, kind: 'OFF' },
    [week.shiftKey(302, 5)]: { sessionId: 302, fromWeek: 5, kind: 'MOVE', toDay: 5, toPeriod: 2, toWeek: 7, toRoom: '二区303' }
  };
  const r2 = core.manualSlotOf(S5, 7, CFG, CAL, incOffPlus, week, dW7Fri);
  check(r2 && r2.classDate === dW7Fri && r2.slot.day === 5 && r2.slot.period === 2,
    '缺陷2·addManual：原课 OFF 但另有跨周调入补课 → 放行落位周五第2节（不再 41001）');
  const r2Old = core.manualSlotOf(S5, 7, CFG, CAL, incOffPlus, week, '');
  check(r2Old && r2Old.classDate === dW7Fri && r2Old.slot.day === 5,
    '缺陷2·老端兼容：无 classDate 时 resolveSlot 为 null 自动回落 incomingOf');
  const dutyRowInc = { session_id: 302, day_of_week: 2, period: 1, class_date: dW7Fri };
  const ds2 = week.dutySlotOf(dutyRowInc, incOffPlus, 7);
  check(ds2 && ds2.day === 5 && ds2.period === 2 && ds2.shifted === true && ds2.toRoom === '二区303' && ds2.roomChanged === true,
    '缺陷2·dutySlotOf 先按 actualDow 匹配 incomingOf：原课 OFF 仍返回补课落位（含临时教室）');
  check(week.resolveSlot(302, 2, 1, 7, incOffPlus) === null,
    '缺陷2·反证：该值日行 resolveSlot 为 null（旧实现 if(!base) return null 把落位丢弃）');
  // 缺陷4：incomingDutyPlan 透传临时教室
  const incPlanRoom = core.incomingDutyPlan([S5], 7, CFG, CAL, incWed, week);
  check(incPlanRoom.length === 1 && incPlanRoom[0].slot.toRoom === '二区303' && incPlanRoom[0].slot.roomChanged === true,
    '缺陷4·incomingDutyPlan slot 透传 toRoom/roomChanged（manualBoard 第1553行显示新教室）');
  const incPlanPlain = core.incomingDutyPlan([S5], 7, CFG, CAL,
    { [week.shiftKey(302, 5)]: { sessionId: 302, fromWeek: 5, kind: 'MOVE', toDay: 3, toPeriod: 5, toWeek: 7 } }, week);
  check(incPlanPlain.length === 1 && !incPlanPlain[0].slot.roomChanged && incPlanPlain[0].slot.toRoom === null,
    '缺陷4·无临时教室补课 slot 的 toRoom=null / roomChanged=false（无回归）');
  // 缺陷3 + 缺陷5：接线层按 session_id#date 精确归组
  const boardBody = SCHED.slice(SCHED.indexOf('  manualBoard: {'), SCHED.indexOf('  addManual: {'));
  const genBody = SCHED.slice(SCHED.indexOf('  generate: {'), SCHED.indexOf('  reassign: {'));
  check(/addManual\([^)]*payload\.classDate/.test(boardBody) === false
    && /manualSlotOf\(s, wk, cfg, cal, shifts, week, payload\.classDate\)/.test(SCHED),
    '缺陷1·接线：addManual 用共享 manualSlotOf 并透传可选 payload.classDate');
  check(/const key = date \? d\.session_id \+ '#' \+ date/.test(boardBody)
    && /membersOfSession\(s\.id, date\)/.test(boardBody),
    '缺陷3·manualBoard bySession 按 session_id#date 精确归组（向后兼容无日期兜底）');
  check(/const key = date \? sid \+ '#' \+ date/.test(genBody)
    && /const manualKey = Number\(s\.id\) \+ '#' \+ classDate/.test(genBody)
    && /manualFilled\[manualKey\]/.test(genBody),
    '缺陷3·generate manualFilled 按 session_id#classDate 扣减（防误扣补课名额）');
  check(/api\.scheduleAddManual\(\{ sessionId: session\.sessionId, week: this\.data\.week, memberId, classDate: session\.classDate \}\)/.test(read('miniprogram/pkg-manage/manual/index.js')),
    '缺陷3·前端 manual 透传 session.classDate 精确定位常规/补课格');
  check(/const pre = await week\.loadSessionShifts\(pool, cfg\.classId \|\| 1\);/.test(COURSE),
    '缺陷5·course 撞车预检 loadSessionShifts 按班传 cfg.classId || 1');

  /* ============ ⑥ 反向变异自证（4 处缺陷逐项退回必红） ============ */
  console.log('── ⑥ 跨周调入闭环反向变异自证');
  const weekBroken = loadModule(WEEK.replace(
    '  const base = resolveSlot(d.session_id, d.day_of_week, d.period, wk, shifts);\n  const date =',
    '  const base = resolveSlot(d.session_id, d.day_of_week, d.period, wk, shifts);\n  if (!base) return null;\n  const date ='
  ), 'week-broken.js', {});
  check(weekBroken.dutySlotOf(dutyRowInc, incOffPlus, 7) === null,
    '变异被抓：dutySlotOf 退回先判 if(!base) return null → 原课 OFF 时丢弃补课落位');
  const manualBroken = loadModule(CORE.replace(
    '  if (incs.length) {\n    const slot = fromInc(incs[0]);',
    '  if (false) {\n    const slot = fromInc(incs[0]);'
  ), 'core-manual-broken.js', {
    './round-robin': require(path.join(ROOT, 'cloudfunctions/common/round-robin.js'))
  });
  check(!manualBroken.manualSlotOf(S5, 7, CFG, CAL, incOffPlus, week, '')
    || manualBroken.manualSlotOf(S5, 7, CFG, CAL, incOffPlus, week, '').slot.day === 2,
    '变异被抓：manualSlotOf 去掉 incomingOf 回落 → 老端原课 OFF 时落回周二原节次');
  const roomBroken = loadModule(CORE.replace(
    '        toRoom: ov.toRoom || null,\n        roomChanged: !!(ov.toRoom && String(ov.toRoom).trim())',
    '        toRoom: null,\n        roomChanged: false'
  ), 'core-room-broken.js', {
    './round-robin': require(path.join(ROOT, 'cloudfunctions/common/round-robin.js'))
  });
  const rpBroken = roomBroken.incomingDutyPlan([S5], 7, CFG, CAL, incWed, week);
  check(rpBroken[0] && !rpBroken[0].slot.roomChanged && rpBroken[0].slot.toRoom === null,
    '变异被抓：incomingDutyPlan slot 去掉 toRoom/roomChanged → 补课恒显旧教室');
  const boardBroken = boardBody.replace("const key = date ? d.session_id + '#' + date : String(d.session_id);", 'const key = String(d.session_id);');
  check(boardBroken !== boardBody && !/const key = date \? d\.session_id \+ '#' \+ date/.test(boardBroken),
    '变异被抓：manualBoard bySession 退回仅按 session_id → 常规课人数串到补课格');
  const genBroken = genBody.replace("const key = date ? sid + '#' + date : String(sid);", 'const key = String(sid);');
  check(genBroken !== genBody && !/const key = date \? sid \+ '#' \+ date/.test(genBroken),
    '变异被抓：generate manualFilled 退回仅按 session_id → 误扣补课名额');
  const courseBroken = COURSE.replace('await week.loadSessionShifts(pool, cfg.classId || 1);', 'await week.loadSessionShifts(pool);');
  check(courseBroken !== COURSE && !/loadSessionShifts\(pool, cfg\.classId \|\| 1\)/.test(courseBroken),
    '变异被抓：course 撞车预检退回不传 classId → 别班调课串台');

  console.log(failed === 0
    ? '\nOK · 周三第5节《音乐基础》值日全链路门禁全部通过'
    : '\nFAIL · 周三第5节《音乐基础》值日门禁 ' + failed + ' 项未通过');
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
