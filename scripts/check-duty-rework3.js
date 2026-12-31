#!/usr/bin/env node
/**
 * 门禁：法定节假日调休周叠加跨周补课时 dutySlotOf 落位失配整改（2026-12-31）
 * ================================================================
 * 根因（M1 同源漏改）：写入侧 common/schedule-core.js manualSlotOf 已按
 * classDateOf(cfg, wk, toDay, cal) === date 匹配调休后真实上课日期，读取侧
 * common/week.js dutySlotOf 仍按 actualDow = weekdayOf(class_date) 比 toDay。
 * 调休把周三(2026-10-07)挪到周六(2026-10-10)叠加跨周调入到周三的补课时，
 * actualDow=6 !== toDay=3，原课 OFF 直接返回 null 丢弃补课值日，原课未停
 * 错退回原节次并丢失临时教室。整改：dutySlotOf 向后兼容扩展 cfg/cal 参数，
 * 4 个云函数 8 处调用点全部补传 cfg、cal。
 *
 * 断言：
 *   ① 真实加载生产 week.js 回放调休周叠加跨周补课（原课 OFF / 原课常规 / 零回归 / 异课次隔离）；
 *   ② 静态契约（五参签名、classDateOf 匹配、旧签名回落、临时教室透传、8 处调用点全传）；
 *   ③ 反向内存变异自证（退回旧判据/丢临时教室/调用点漏传均必翻红，M2）。
 *
 * 用法：node scripts/check-duty-rework3.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');

const WEEK_SRC = read('cloudfunctions/common/week.js');
const DUTY = stripJs(read('cloudfunctions/duty/index.js'));
const SCHED = stripJs(read('cloudfunctions/schedule/index.js'));
const EXPORT = stripJs(read('cloudfunctions/export/index.js'));
const CRON = stripJs(read('cloudfunctions/cron-weekly/index.js'));

const week = require(path.join(ROOT, 'cloudfunctions/common/week.js'));

let failed = 0;
const check = (cond, m) => { console.log((cond ? '  ✓ ' : '  ✗ ') + m); if (!cond) failed++; };

/** 在内存里加载 week.js 变体（不碰真文件），用于反向变异自证 */
function loadWeekVariant(src) {
  const box = { module: { exports: {} }, require, console, Set, Map, Date, Number, String, Object, Math, JSON };
  vm.createContext(box);
  vm.runInContext(src, box, { filename: 'week.js' });
  return box.module.exports;
}

// termStart=2026-09-07（周一）⇒ 第 5 周周三=2026-10-07，调休到周六=2026-10-10。
const CFG = { termStart: '2026-09-07' };
const WK = 5;
const CAL = { off: new Set(), makeup: new Set(['2026-10-10']), shiftFrom: { '2026-10-07': '2026-10-10' } };
const SHIFT_IN = { kind: 'MOVE', sessionId: 356, fromWeek: 9, toWeek: WK, toDay: 3, toPeriod: 5, toRoom: '音乐教室', note: '' };
const DUTY_ROW = { session_id: 356, day_of_week: 3, period: 3, class_date: '2026-10-10', week: WK };

console.log('\n── ① 真实生产源码回放：调休周叠加跨周补课 ──────────');
check(week.weekdayOf('2026-10-10') === 6 && week.classDateOf(CFG, WK, 3, CAL) === '2026-10-10',
  '场景锚定：周三 10-07 调休至周六 10-10（weekdayOf=6、classDateOf=10-10）');

const shiftsOff = { '356#9': SHIFT_IN, '356#5': { kind: 'OFF', sessionId: 356, week: WK } };
const oldOff = week.dutySlotOf(DUTY_ROW, shiftsOff, WK);
const newOff = week.dutySlotOf(DUTY_ROW, shiftsOff, WK, CFG, CAL);
check(oldOff === null, '旧三参复现缺陷：原课 OFF 时按 actualDow 失配直接返回 null');
check(!!newOff && Number(newOff.day) === 3 && Number(newOff.period) === 5 && newOff.toRoom === '音乐教室' && newOff.roomChanged === true,
  '新五参根治：原课 OFF 仍返回补课落位（周三第 5 节 + 临时教室）', newOff);

const shiftsRegular = { '356#9': SHIFT_IN };
const oldRegular = week.dutySlotOf(DUTY_ROW, shiftsRegular, WK);
const newRegular = week.dutySlotOf(DUTY_ROW, shiftsRegular, WK, CFG, CAL);
check(!!oldRegular && Number(oldRegular.period) === 3 && !oldRegular.roomChanged,
  '旧三参复现缺陷：原课未停时错退回原第 3 节并丢失临时教室');
check(!!newRegular && Number(newRegular.day) === 3 && Number(newRegular.period) === 5 && newRegular.toRoom === '音乐教室',
  '新五参根治：原课未停也优先返回补课节次与临时教室', newRegular);

// 零回归：无调休时新旧口径一致
const CAL_FLAT = { off: new Set(), makeup: new Set(), shiftFrom: {} };
const plainRow = Object.assign({}, DUTY_ROW, { class_date: '2026-10-07' });
const oldPlain = week.dutySlotOf(plainRow, shiftsRegular, WK);
const newPlain = week.dutySlotOf(plainRow, shiftsRegular, WK, CFG, CAL_FLAT);
check(JSON.stringify(oldPlain) === JSON.stringify(newPlain) && Number(newPlain.period) === 5,
  '零回归：无调休的普通跨周调入新旧口径完全一致');

// 异课次隔离：同日别的课次不该被本次调入覆盖（仍走自身常规落位）
const otherRow = Object.assign({}, DUTY_ROW, { session_id: 999 });
const other = week.dutySlotOf(otherRow, shiftsRegular, WK, CFG, CAL);
check(!!other && Number(other.period) === 3 && !other.roomChanged,
  '异课次隔离：同一调休日别的课次不误命中补课调入');

console.log('\n── ② 静态契约：函数签名与 8 处调用点 ──────────────');
const weekCode = stripJs(WEEK_SRC);
check(/function dutySlotOf\(d, shifts, wk, cfg, cal\)/.test(weekCode),
  'common/week.js dutySlotOf 向后兼容扩展 cfg/cal 五参');
check(/classDateOf\(cfg, wk, Number\(o\.toDay\) \|\| Number\(d\.day_of_week\), cal\) === date/.test(weekCode),
  '传入 cfg/cal 时按 classDateOf 匹配调休后真实上课日期');
check(/return Number\(o\.toDay\) === Number\(actualDow\)/.test(weekCode),
  '未传 cfg/cal 时回落旧 actualDow 口径（兼容旧调用与既有门禁）');
check(/const b = base \|\| \{\}/.test(weekCode) && /toRoom: inc\.toRoom \|\| b\.toRoom \|\| null/.test(weekCode),
  '保留原课 OFF 兜底与临时教室透传');
const call = (src) => (src.match(/week\.dutySlotOf\(/g) || []).length;
const pass5 = (src) => (src.match(/week\.dutySlotOf\([^;]{0,220}(?:cfg|cfgByClass\.get\(cid\)), cal/g) || []).length;
check(call(DUTY) === 5 && pass5(DUTY) === 5, 'duty/index.js 5 处全部补传 cfg、cal', call(DUTY) + '/' + pass5(DUTY));
check(call(SCHED) === 1 && pass5(SCHED) === 1, 'schedule/index.js loadWeekDuties 补传 cfg、cal');
check(call(EXPORT) === 1 && pass5(EXPORT) === 1, 'export/index.js weekCsv 补传 cfg、cal');
check(call(CRON) === 1 && pass5(CRON) === 1, 'cron-weekly/index.js remindDuty 补传 cfg、cal');
check(/async function loadWeekDuties\(pool, wk, shifts, classId, cfg, cal\)/.test(SCHED)
  && (SCHED.match(/loadWeekDuties\(pool, wk, shifts, classId, cfg, cal\)/g) || []).length >= 2,
  'schedule.loadWeekDuties 签名与两处调用方均透传 cfg、cal');

console.log('\n── ③ 反向内存变异自证（退回旧写法必翻红）───────────');
const M1 = WEEK_SRC.replace(
  'return !!date && classDateOf(cfg, wk, Number(o.toDay) || Number(d.day_of_week), cal) === date;',
  'return Number(o.toDay) === Number(actualDow);'
);
check(M1 !== WEEK_SRC && loadWeekVariant(M1).dutySlotOf(DUTY_ROW, shiftsOff, WK, CFG, CAL) === null,
  '变异1：退回 actualDow 匹配 → 原课 OFF 复现 null，被回放抓住');

const M2 = WEEK_SRC.replace('if (cfg && cal) {', 'if (false) {');
check(M2 !== WEEK_SRC && loadWeekVariant(M2).dutySlotOf(DUTY_ROW, shiftsOff, WK, CFG, CAL) === null,
  '变异2：关掉 cfg&&cal 分支 → 复现 null，被回放抓住');

const M3 = WEEK_SRC.replace('toRoom: inc.toRoom || b.toRoom || null', 'toRoom: b.toRoom || null');
const m3Slot = loadWeekVariant(M3).dutySlotOf(DUTY_ROW, shiftsOff, WK, CFG, CAL);
check(M3 !== WEEK_SRC && !!m3Slot && m3Slot.toRoom !== '音乐教室',
  '变异3：丢掉 inc.toRoom → 临时教室丢失，被回放抓住');

const M4 = DUTY.replace('const slot = week.dutySlotOf(d, shiftsResult, d.week, cfg, cal)',
  'const slot = week.dutySlotOf(d, shiftsResult, d.week)');
check(M4 !== DUTY && pass5(M4) === 4, '变异4：detail 调用点漏传 cfg/cal → 静态契约抓住');

console.log('\n通过=' + (call(DUTY) + call(SCHED) + call(EXPORT) + call(CRON)) + ' 处调用，失败=' + failed);
process.exit(failed ? 1 : 0);
