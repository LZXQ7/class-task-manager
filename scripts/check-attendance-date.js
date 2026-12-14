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
const JS = read('miniprogram/pkg-manage/attendance/index.js');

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
ck(/const sf = this\.data\.groupFilter \|\| 'ALL'/.test(JS), '分组筛选走唯一 groupFilter（无第二处筛选）');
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
  else if (name.indexOf('唯一开关') >= 0) caught = !/const sf = this\.data\.groupFilter \|\| 'ALL'/.test(V);
  console.log((caught ? 'PASS  ' : 'FAIL  ') + '变异「' + name + '」' + (caught ? '被抓到' : '没抓到（假绿）'));
  return caught;
};
let caught = 0;
if (variant('回退 allSessions', (s) => s.replace(/api\.courseListWeek\(this\._payload\(\{ week: wk \}\)/, 'api.courseAllSessions(this._payload()'))) caught++;
// 自动吸附后该过滤出现两次（首屏 + 吸附后重筛），必须两处都改掉才算真变异（M2）
if (variant('去掉 classDate 过滤', (s) => s.split('if (!s.classDate || s.classDate !== date) return false;').join(''))) caught++;
if (variant('跨周不重拉', (s) => s.replace('const weekChanged = this._weekOf(d) !== this._weekOf(this.data.date);', 'const weekChanged = false;'))) caught++;
if (variant('冷启动不重拉', (s) => s.replace('this._loadSessions();\n        const l', 'const l'))) caught++;
if (variant('分组筛选不读唯一开关', (s) => s.replace("const sf = this.data.groupFilter || 'ALL';", "const sf = 'ALL';"))) caught++;
console.log('变异自证：' + caught + '/5 抓到');

/* ---- ④ 执行回放：_applySessions 必须不抛异常且课次非空（1.0.9.26 修 dow 悬空引用） ----
 * 静态文本门禁抓不到「方法体引用了未定义变量」（node --check 只查语法）。
 * 这里把真实方法体抽出来在 mock this 上跑，精确复现「课次恒空、只显示『周』」。 */
function runApplySession(srcText) {
  // 方法签名带可选 snapGroup 参数（首屏/切日期自动吸附课次适用组），正则须兼容无形参与带参两种写法
  const m = /_applySessions\([^)]*\)\s*\{([\s\S]*?)\n  \},\n\n  _loadMembers/.exec(srcText);
  if (!m) return { error: '无法抽取 _applySessions 方法体' };
  const utilStub = {
    weekdayShort: (n) => ['', '一', '二', '三', '四', '五', '六', '日'][n - 1] || '',
    weekdayOfNum: (s) => { const d = new Date(String(s) + 'T00:00:00'); const w = d.getDay(); return w === 0 ? 7 : w; }
  };
  const sessionsRaw = [
    { id: 328, classDate: '2026-12-03', label: '上午第一大节 · 小学语文', scope: 'A', scopeText: 'A 组' },
    { id: 436, classDate: '2026-12-03', label: '下午第二大节 · 书香校园', scope: '', scopeText: '全班' }
  ];
  let out = null;
  const ctx = {
    data: { date: '2026-12-03', groupFilter: 'A', sessionsRaw, sessions: [], sessionIndex: 0, myGroup: 'A' },
    setData(patch, cb) { out = Object.assign({}, this.data, patch); if (cb) cb(); },
    _decorate() {}, _loadAttendance() {}
  };
  try {
    // 方法带可选 snapGroup 参数；回放时显式传 false（不吸附），保证只验课次/星期派生
    new Function('util', 'return function(snapGroup){' + m[1] + '\n}.call(this, false)').call(ctx, utilStub);
  } catch (e) { return { error: e.name + ': ' + e.message }; }
  return { out };
}
const run = runApplySession(JS);
if (run.error) { console.log('FAIL  执行回放：' + run.error); fails.push('执行回放抛异常'); }
else if (!run.out || !run.out.sessions || run.out.sessions.length !== 2) {
  console.log('FAIL  执行回放：课次应 [328,436]，实得 ' + JSON.stringify(run.out && run.out.sessions));
  fails.push('执行回放课次为空');
} else if (!run.out.weekdayText) {
  console.log('FAIL  执行回放：weekdayText 为空（截图只显示「周」）');
  fails.push('执行回放 weekdayText 空');
} else {
  console.log('执行回放 PASS：课次 [328,436]，weekdayText 有值');
}
// 变异：把现算星期改回悬空 dow 必须被回放抓住
const dowVariant = runApplySession(JS.replace('weekdayText: util.weekdayShort(util.weekdayOfNum(date))', 'weekdayText: util.weekdayShort(dow)'));
const dowCaught = !!dowVariant.error;
console.log((dowCaught ? 'PASS  ' : 'FAIL  ') + '变异「weekdayText 悬空 dow」' + (dowCaught ? '被抓到' : '没抓到（假绿）') + (dowVariant.error ? ' → ' + dowVariant.error : ''));
if (!dowCaught) fails.push('悬空 dow 变异没抓到');

if (fails.length || caught !== 5) { console.log('[FAIL] 考勤日期真源门禁未通过'); process.exit(1); }
console.log('[PASS] 考勤日期真源门禁全部通过（含执行回放 + 6 变异）');
