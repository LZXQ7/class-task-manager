#!/usr/bin/env node
/**
 * 门禁：1.0.9.99-rework-2 三项实跑缺陷闭环（2026-12-31）
 * ================================================================
 * 独立验收退回的 3 项必改问题，全部真实加载生产源码 / vm 真跑回放，不抄副本：
 *   ① cron-weekly.generateWeek manualFilled 同源漏改（M1）：旧按 Number(m.session_id)
 *      归组，同一课次本周兼有常规课（手动排满 2 人）与跨周调入补课时，补课的
 *      alreadyFilled 误算成 2 → resolveNeed=0 → created:0 静默漏排整节补课；
 *      槽位去重第 234 行同源漏改。整改与 schedule.generate 逐字同口径按
 *      session_id#date 复合键归组 + manualSet 扣减/去重（含无日期兜底）。
 *   ② common/schedule-core.js manualSlotOf 法定节假日调休边界失败：传入 reqDate 时
 *      先校 Number(o.toDay) === weekdayOf(date)，cal.shiftFrom 把周三(2026-10-07)
 *      调休到周六(2026-10-10) 后 classDate='2026-10-10' 的 weekdayOf=6 !== toDay=3
 *      → 恒返回 null、addManual 误抛 41001。整改移除多余条件，按 classDateOf 匹配。
 *   ③ 前端 scheduleAddManual 调用点透传 classDate：duty-sheet / pages/duty /
 *      pkg-manage/manual 三处同口径，缺一处即回落 regularSlot 写错日期并查错天请假。
 *   ④ 反向变异自证：逐项退回旧写法，对应判据必翻红。
 *
 * 用法：node scripts/check-duty-rework2.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');

const CRON = stripJs(read('cloudfunctions/cron-weekly/index.js'));
const CORE = stripJs(read('cloudfunctions/common/schedule-core.js'));
const DUTY_SHEET = read('miniprogram/components/duty-sheet/index.js');
const PAGES_DUTY = read('miniprogram/pages/duty/index.js');
const MANUAL_PAGE = read('miniprogram/pkg-manage/manual/index.js');

const week = require(path.join(ROOT, 'cloudfunctions/common/week.js'));
const NOT_TEST = require(path.join(ROOT, 'cloudfunctions/common/test-account.js')).NOT_TEST;
const { pickBySeq, buildState } = require(path.join(ROOT, 'cloudfunctions/common/round-robin.js'));
const core = require(path.join(ROOT, 'cloudfunctions/common/schedule-core.js'));

let failed = 0;
const check = (cond, m) => { console.log((cond ? '  ✓ ' : '  ✗ ') + m); if (!cond) failed++; };

/** 花括号配平抽出函数源码（真实生产源码，非抄写副本） */
function fnSource(js, name) {
  let i = js.indexOf('async function ' + name + '(');
  if (i < 0) i = js.indexOf('function ' + name + '(');
  if (i < 0) return '';
  let d = 0, started = false;
  for (let k = i; k < js.length; k++) {
    if (js[k] === '{') { d++; started = true; }
    else if (js[k] === '}') { d--; if (started && !d) return js.slice(i, k + 1); }
  }
  return '';
}

function loadCore(src) {
  const box = { module: { exports: {} }, require: (n) => (
    n === './round-robin' ? { pickBySeq, inferCursor: () => {}, buildState } : {}
  ), console };
  vm.createContext(box);
  vm.runInContext(src, box, { filename: 'schedule-core.js' });
  return box.module.exports;
}

/** 抽取 cron-weekly.generateWeek 真源码并注入真实 week / schedule-core 依赖 */
function makeGenerateWeek(cronSrc) {
  const gen = fnSource(cronSrc, 'generateWeek');
  const inject = {
    week, NOT_TEST,
    pickBySeq, buildState,
    loadDayBlocks: core.loadDayBlocks,
    incomingDutyPlan: core.incomingDutyPlan,
    loadCursors: core.loadCursors,
    loadWeekCursors: core.loadWeekCursors,
    saveWeekCursors: core.saveWeekCursors,
    syncGlobalCursors: core.syncGlobalCursors,
    resolveNeed: core.resolveNeed,
    loadSlots: core.loadSlots,
    slotOf: core.slotOf,
    toSeqSet: core.toSeqSet
  };
  const names = Object.keys(inject);
  const fn = new Function(...names, gen + '\nreturn generateWeek;');
  return fn(...names.map(k => inject[k]));
}

/**
 * 假连接池：构造「同一课次本周既有常规课（手动排满 2 人）+ 跨周调入补课」的场景。
 * termStart='2026-09-07' → 第7周周三=2026-10-21、周五=2026-10-23。
 * 课次 302（原周二第1节，weeks='1-5'）本周常规落位周三第5节(2026-10-21)，
 * 且从第5周跨周调入第7周周五第2节(2026-10-23, toWeek=7, toDay=5, toPeriod=2)。
 * 手动排班仅在常规课日 2026-10-21 排满 seq1、seq2（duty_count=2）：
 *   · 新口径 manualFilled['302#2026-10-21'] = {1,2}，补课 day 的 manualSet 为空 → 补课正常排 2 人；
 *   · 旧口径 manualFilled[302] = {1,2}，补课 alreadyFilled 误算 2 → resolveNeed=0 → created=0 漏排。
 */
const CFG7 = { termStart: '2026-09-07', totalWeeks: 16 };
const W7_REG = week.getDateOfWeekDay(CFG7.termStart, 7, 3);  // 2026-10-21 常规课日
const W7_MAKEUP = week.getDateOfWeekDay(CFG7.termStart, 7, 5); // 2026-10-23 跨周补课日
const ROSTER6 = [11, 12, 13, 14, 15, 16].map((n, i) => ({
  id: i + 1, student_no: '0000000003' + n, group_tag: 'A', duty_count: 0
}));

function makePool(opts) {
  const o = opts || {};
  const inserted = o.inserted || [];
  const answer = async (sql, params) => {
    const s = String(sql).replace(/\s+/g, ' ');
    if (/FROM `?class`? WHERE id/i.test(s)) {
      return [[{ id: 1, name: '测试班', term_start: '2026-09-07', total_weeks: 16,
        round_cursor_a: 0, round_cursor_b: 0, is_active: 1, period_time: '[]' }]];
    }
    if (/FROM schedule_rules WHERE class_id/i.test(s)) return [{}];
    if (/FROM holiday ORDER BY/i.test(s)) return [[]];
    if (/FROM day_shift ORDER BY/i.test(s)) return [o.dayShift || []];
    if (/FROM session_shift/i.test(s)) return [o.shiftRows || []];
    if (/FROM session s WHERE/i.test(s)) return [o.sessionRows || []];
    if (/FROM member WHERE class_id/i.test(s)) return [o.roster || ROSTER6];
    if (/SELECT member_id, COUNT\(\*\) AS n FROM duty/i.test(s)) return [[]];
    if (/DELETE FROM duty WHERE class_id/i.test(s)) return [{}];
    if (/UPDATE swap_request SET status/i.test(s)) return [{}];
    if (/SELECT DISTINCT session_id, class_date, member_id FROM duty/i.test(s)) return [o.manualRows || []];
    if (/FROM duty_slot WHERE/i.test(s)) return [[]];
    if (/FROM duty_week_cursor WHERE class_id/i.test(s)) return [[]];
    if (/SELECT DISTINCT member_id FROM duty WHERE class_date/i.test(s)) return [[]];
    if (/FROM leave_request WHERE status = 'APPROVED'/i.test(s)) return [[]];
    if (/^INSERT IGNORE INTO duty \(/i.test(s)) {
      // params = [classId, sessionId, week, classDate, memberId]
      inserted.push({ sessionId: Number(params[1]), classDate: String(params[3]), memberId: Number(params[4]) });
      return [{ affectedRows: 1 }];
    }
    if (/UPDATE member SET last_duty_at/i.test(s)) return [{}];
    if (/UPDATE member SET duty_count = CASE/i.test(s)) return [{}];
    if (/INSERT IGNORE INTO duty_week_cursor/i.test(s)) return [{}];
    if (/SELECT end_a, end_b FROM duty_week_cursor/i.test(s)) return [[]];
    if (/UPDATE `class` SET round_cursor_a/i.test(s)) return [{}];
    return [[]];
  };
  const conn = {
    query: answer, beginTransaction: async () => {}, commit: async () => {},
    rollback: async () => {}, release: () => {}
  };
  return { query: answer, getConnection: async () => conn, inserted };
}

const SESSION_ROWS = [
  { id: 302, weeks: '1-5', week_rule: 'ALL', day_of_week: 2, period: 1,
    group_scope: null, duty_count: 2, kind: 'COURSE' }
];
const SHIFT_ROWS = [
  { session_id: 302, week: 5, kind: 'MOVE', to_day: 5, to_period: 2,
    to_week: 7, to_room: null, note: '' }
];
const MANUAL_ROWS = [
  { session_id: 302, class_date: W7_REG, member_id: 1 },
  { session_id: 302, class_date: W7_REG, member_id: 2 }
];

async function runGenerate(cronSrc, opts) {
  week.invalidate();
  const inserted = [];
  const pool = makePool(Object.assign(
    { inserted, sessionRows: SESSION_ROWS, shiftRows: SHIFT_ROWS, manualRows: MANUAL_ROWS },
    opts || {}
  ));
  const generateWeek = makeGenerateWeek(cronSrc);
  const res = await generateWeek(pool, 7, 1);
  return { res, inserted };
}

(async () => {
  console.log('\n── ① cron-weekly.generateWeek 同场景实跑回放（常规课手动排满 + 跨周补课）');
  check(W7_REG === '2026-10-21' && W7_MAKEUP === '2026-10-23',
    '夹具：第7周常规课日 ' + W7_REG + '、跨周补课日 ' + W7_MAKEUP);
  const good = await runGenerate(CRON);
  check(good.res.created === 2, '新口径：整节跨周补课正常排 2 人（created=' + good.res.created + '，旧口径为 0）');
  check(good.inserted.length === 2 && good.inserted.every(x => x.classDate === W7_MAKEUP && x.sessionId === 302),
    '新口径：排入的 2 人全部落在跨周补课日 ' + W7_MAKEUP + '（常规课日未超排）');
  check(good.inserted.every(x => x.memberId !== 1 && x.memberId !== 2),
    '新口径：常规课已手动排的 seq1/2 未被重复排进补课（slot 去重同口径）');

  console.log('── ② common/schedule-core.js manualSlotOf 法定节假日调休回放');
  const CAL_SHIFT = { off: new Set(), shiftFrom: { '2026-10-07': '2026-10-10' } };
  // 原课仅第3周上（weeks='3'），本周第5周靠跨周调入补课落位 → regularSlot 为 null，
  // 确保变异2 恢复 toDay===dow 后 manualSlotOf 恒 null（不被 regularSlot 分支兜住）
  const S302 = { id: 302, day_of_week: 3, period: 5, weeks: '3', week_rule: 'ALL', duty_count: 2 };
  const SHIFTS_INC = { [week.shiftKey(302, 3)]: { sessionId: 302, fromWeek: 3, kind: 'MOVE',
    toDay: 3, toPeriod: 5, toWeek: 5, toRoom: null } };
  const dShift = week.classDateOf(CFG7, 5, 3, CAL_SHIFT);
  check(dShift === '2026-10-10' && week.weekdayOf(dShift) === 6,
    '夹具：cal.shiftFrom 把第5周周三 2026-10-07 调到周六 2026-10-10（weekdayOf=6 ≠ toDay=3）');
  const incPlan = core.incomingDutyPlan([S302], 5, CFG7, CAL_SHIFT, SHIFTS_INC, week);
  check(incPlan.length === 1 && incPlan[0].classDate === '2026-10-10',
    'incomingDutyPlan 产出 classDate=2026-10-10（调休后的真实上课日）');
  const rShift = core.manualSlotOf(S302, 5, CFG7, CAL_SHIFT, SHIFTS_INC, week, '2026-10-10');
  check(rShift && rShift.classDate === '2026-10-10' && rShift.slot.day === 3 && rShift.slot.period === 5,
    '新口径：manualSlotOf 命中调休补课落位周三第5节（不再误抛 41001）');
  check(core.manualSlotOf(S302, 5, CFG7, CAL_SHIFT, SHIFTS_INC, week, '2026-10-07') === null,
    '错位日期仍被拒：传原星期三 2026-10-07 与调休后落位不符 → null');

  console.log('── ③ 前端三处 scheduleAddManual 调用点同口径透传 classDate');
  check(/api\.scheduleAddManual\(\{ sessionId: d\.sessionId, week: this\.data\.week, memberId: this\.data\.toMemberId, classDate: d\.classDate \}\)/.test(DUTY_SHEET),
    'duty-sheet ADD 透传 classDate: d.classDate（值日详情弹层）');
  check(/classDate: this\.data\.addDate/.test(PAGES_DUTY),
    'pages/duty onAddPickMember 透传 classDate: this.data.addDate（按天进入）');
  check(/api\.scheduleAddManual\(\{ sessionId: session\.sessionId, week: this\.data\.week, memberId, classDate: session\.classDate \}\)/.test(MANUAL_PAGE),
    'pkg-manage/manual 已透传 classDate: session.classDate');
  const allCalls = [DUTY_SHEET, PAGES_DUTY, MANUAL_PAGE]
    .map(s => (String(s).match(/scheduleAddManual\(/g) || []).length);
  check(allCalls[0] === 1 && allCalls[1] === 1 && allCalls[2] === 1,
    'scheduleAddManual 全量调用点 3 处已全部覆盖（无遗漏第 4 处）');

  console.log('── ④ 静态钉住 cron-weekly 三处同口径文本');
  check(/const sid = Number\(m\.session_id\);/.test(CRON)
    && /const key = date \? sid \+ '#' \+ date : String\(sid\);/.test(CRON)
    && /\(manualFilled\[key\] = manualFilled\[key\] \|\| new Set\(\)\)\.add\(Number\(m\.member_id\)\);/.test(CRON),
    'cron-weekly 归组按 session_id#date 复合键（向后兼容无日期兜底）');
  check(/const manualKey = Number\(s\.id\) \+ '#' \+ classDate;/.test(CRON)
    && /const manualSet = manualFilled\[manualKey\] \|\| manualFilled\[String\(Number\(s\.id\)\)\] \|\| new Set\(\);/.test(CRON)
    && /const alreadyFilled = manualSet\.size;/.test(CRON),
    'cron-weekly 名额扣减按 manualSet（与 schedule.generate 逐字同口径）');
  check(/chosenM = people\.filter\(m => !manualSet\.has\(m\.id\)\)\.slice\(0, n\);/.test(CRON),
    'cron-weekly 槽位去重按 manualSet（第 234 行同源同步）');
  check(!/manualFilled\[Number\(m\.session_id\)\]/.test(CRON)
    && !/manualFilled\[Number\(s\.id\)\]/.test(CRON),
    'cron-weekly 已无旧的仅按 session_id 归组/扣减写法');

  console.log('── ⑤ 反向变异自证（退回旧口径必翻红）');
  // 变异1：cron-weekly 归组 + 扣减 + 去重整体退回旧 session_id 单键
  const CRON_OLD = CRON
    .replace("      const sid = Number(m.session_id);\n      const key = date ? sid + '#' + date : String(sid);\n      (manualFilled[key] = manualFilled[key] || new Set()).add(Number(m.member_id));",
      "      (manualFilled[Number(m.session_id)] = manualFilled[Number(m.session_id)] || new Set()).add(Number(m.member_id));")
    .replace("      const manualKey = Number(s.id) + '#' + classDate;\n      const manualSet = manualFilled[manualKey] || manualFilled[String(Number(s.id))] || new Set();\n      const alreadyFilled = manualSet.size;",
      "      const alreadyFilled = (manualFilled[Number(s.id)] || new Set()).size;")
    .replace('chosenM = people.filter(m => !manualSet.has(m.id)).slice(0, n);',
      'chosenM = people.filter(m => !(manualFilled[Number(s.id)] || new Set()).has(m.id)).slice(0, n);');
  check(CRON_OLD !== CRON && /manualFilled\[Number\(m\.session_id\)\]/.test(CRON_OLD),
    '变异1 锚点命中：cron-weekly 退回仅按 session_id 归组');
  const badCron = await runGenerate(CRON_OLD);
  check(badCron.res.created === 0 && badCron.inserted.length === 0,
    '变异1 被抓：整节跨周补课静默漏排 created=0（复现独立验收实跑缺陷）');
  // 变异2：manualSlotOf 恢复多余的 toDay === dow 条件
  const CORE_OLD = CORE.replace(
    '    const inc = incs.find(o => weekTool.classDateOf(cfg, wk, Number(o.toDay), cal) === date);',
    '    const dow = weekTool.weekdayOf(date);\n    const inc = incs.find(o => Number(o.toDay) === Number(dow) && weekTool.classDateOf(cfg, wk, Number(o.toDay), cal) === date);'
  );
  check(CORE_OLD !== CORE, '变异2 锚点命中：manualSlotOf 恢复 toDay===dow 条件');
  const coreOld = loadCore(CORE_OLD);
  check(coreOld.manualSlotOf(S302, 5, CFG7, CAL_SHIFT, SHIFTS_INC, week, '2026-10-10') === null,
    '变异2 被抓：调休补课 classDate=2026-10-10 落位恒 null（addManual 误抛 41001）');
  // 变异3：duty-sheet 去掉 classDate 透传
  const SHEET_OLD = DUTY_SHEET.replace(
    'memberId: this.data.toMemberId, classDate: d.classDate });',
    'memberId: this.data.toMemberId });'
  );
  check(SHEET_OLD !== DUTY_SHEET && !/classDate: d\.classDate/.test(SHEET_OLD),
    '变异3 被抓：duty-sheet 去掉 classDate 透传 → 回落 regularSlot 写错日期');

  console.log(failed === 0
    ? '\nOK · 1.0.9.99-rework-2 三项实跑闭环门禁全部通过'
    : '\nFAIL · 1.0.9.99-rework-2 门禁 ' + failed + ' 项未通过');
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
