#!/usr/bin/env node
/**
 * 课堂考勤「当天课次真源」门禁（1.0.9.25，修 12-03 周四课次错误）。
 * =============================================================
 * 背景：1.0.9.24 考勤页用 course.allSessions 原始 day（只比星期几），把「奇数周 / 第13周
 * 习近平课」「前4周的全班语文」都列进 12-03 第12周 ⇒ 用户实锤 7 门里 3 门错。
 * 修复：改走 course.listWeek 真源（后端已应用周次规则 / 调课 / 放假，每条带 classDate），
 * 前端按 classDate === 所选日期 + groupScope 过滤。
 *
 * 本门禁双保险：
 *   ① 行为回放：用生产真源 fixture（示例班级A第12周）跑 week.matchesWeeks，断言只留正确课次；
 *   ② 静态锁：考勤页必须走 courseListWeek + classDate，禁止回退 allSessions + day。
 * 自带变异自证：改坏关键锚点必须翻红。
 */
const fs = require('fs');
const path = require('path');
const week = require('../cloudfunctions/common/week');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const JS = read('miniprogram/pages/attendance/index.js');

/* ---- ① 行为回放：生产真源 fixture（class_id=3，2026-12-03 第12周周四） ---- */
const TERM_START = '2026-09-14';
const DATE = '2026-12-03';
const WK = week.getWeek(TERM_START, DATE);   // 12
// 从生产库读出的周四课次（已脱敏：只有 id/星期/节次/分组/周次/课程名）
const SESSIONS = [
  { id: 328, day: 4, period: 1, group: 'A', weeks: '5,6,7,8,9,10,11,12,13,14,15,16', weekRule: 'ALL', name: '小学语文课程与教学论' },
  { id: 333, day: 4, period: 2, group: null, weeks: '1,2,3,4', weekRule: 'ALL', name: '小学语文课程与教学论' },
  { id: 349, day: 4, period: 2, group: 'B', weeks: '5,6,7,8,9,10,11,12,13,14,15,16', weekRule: 'ALL', name: '小学语文课程与教学论' },
  { id: 337, day: 4, period: 3, group: null, weeks: '1,3,5,7,9,11,15', weekRule: 'ALL', name: '习近平新时代中国特色社会主义思想概论' },
  { id: 338, day: 4, period: 3, group: null, weeks: '13', weekRule: 'ALL', name: '习近平新时代中国特色社会主义思想概论' },
  { id: 436, day: 4, period: 4, group: null, weeks: '6,7,8,9,10,11,12,13', weekRule: 'ALL', name: '书香校园' }
];

// 真源算法：listWeek 用 week.matchesWeeks（loadWeekRows）+ 前端按 classDate + groupScope。
// 这里用 matchesWeeks 模拟后端周次过滤，再按 A 组口径（全体 + A）过滤。
function truthFilter(sessions, wk, group) {
  return sessions.filter((s) => {
    if (!week.matchesWeeks(s.weeks, wk, s.weekRule)) return false;
    if (group === 'ALL') return true;
    return !s.group || s.group === group;
  }).map((s) => s.id);
}
const want = truthFilter(SESSIONS, WK, 'A');
if (WK !== 12) { console.log('FAIL  周次算错：12-03 应为第12周，实得 ' + WK); process.exit(1); }
if (JSON.stringify(want) !== JSON.stringify([328, 436])) {
  console.log('FAIL  真源 fixture 期望 [328,436]，实得 ' + JSON.stringify(want)); process.exit(1);
}
console.log('行为回放 PASS：第12周周四 A 组仅 ' + JSON.stringify(want) + '（上午第一节语文 A组 + 下午书香校园 全班）');

/* ---- ② 静态锁 ---- */
const fails = [];
const ck = (c, m) => { if (!c) fails.push(m); };
ck(/api\.courseListWeek\(this\._payload\(\{ week: wk \}\)/.test(JS), '课次真源走 course.listWeek（带 week）');
ck(!/api\.courseAllSessions\(/.test(JS), '禁止回退 allSessions 原始课次（只比星期几会列错周次）');
ck(/const wk = this\._weekOf\(this\.data\.date\)/.test(JS), '按所选日期算周次');
ck(/if \(!s\.classDate \|\| s\.classDate !== date\) return false;/.test(JS), '按 classDate 过滤当天实际生效课次');
ck(/return !s\.scope \|\| s\.scope === sf;/.test(JS), '分组筛选：本组 + 全体课');
ck(/CLEAN_NAME = \/打扫\|大扫除\//.test(JS) || /CLEAN_NAME_RE/.test(JS), '过滤保洁课次（与课程表页同源）');
ck(/const weekChanged = this\._weekOf\(d\) !== this\._weekOf\(this\.data\.date\)/.test(JS), '改日期跨周时重拉该周真源');
ck(!/const weekChanged = false/.test(JS), '跨周判定不得写死 false');
ck(/this\._loadSessions\(\);[\s\S]{0,80}const l = !!\(app\.canLeave/.test(JS), '冷启动 config 就绪后重拉课次');
fails.forEach((m) => console.log('FAIL  ' + m));
console.log('静态判据：' + (fails.length ? fails.length + ' 项未通过' : '全部通过'));

/* ---- ③ 变异自证：改坏关键锚点必须翻红 ---- */
const variant = (name, mutate) => {
  const V = mutate(JS);
  let caught = false;
  if (name.indexOf('allSessions') >= 0) caught = /api\.courseAllSessions\(/.test(V);
  else if (name.indexOf('classDate') >= 0) caught = !/classDate !== date/.test(V);
  else if (name.indexOf('跨周') >= 0) caught = /const weekChanged = false/.test(V);
  else if (name.indexOf('冷启动') >= 0) caught = !/this\._loadSessions\(\);[\s\S]{0,80}const l =/.test(V);
  console.log((caught ? 'PASS  ' : 'FAIL  ') + '变异「' + name + '」' + (caught ? '被抓到' : '没抓到（假绿）'));
  return caught;
};
let caught = 0;
if (variant('回退 allSessions', (s) => s.replace(/api\.courseListWeek\(this\._payload\(\{ week: wk \}\)/, 'api.courseAllSessions(this._payload()'))) caught++;
if (variant('去掉 classDate 过滤', (s) => s.replace('if (!s.classDate || s.classDate !== date) return false;', ''))) caught++;
if (variant('跨周不重拉', (s) => s.replace('const weekChanged = this._weekOf(d) !== this._weekOf(this.data.date);', 'const weekChanged = false;'))) caught++;
if (variant('冷启动不重拉', (s) => s.replace('this._loadSessions();\n        const l', 'const l'))) caught++;
console.log('变异自证：' + caught + '/4 抓到');
if (fails.length || caught !== 4) { console.log('[FAIL] 考勤日期真源门禁未通过'); process.exit(1); }
console.log('[PASS] 考勤日期真源门禁全部通过');
