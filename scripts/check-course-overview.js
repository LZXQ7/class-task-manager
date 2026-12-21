#!/usr/bin/env node
/**
 * 门禁：课表全学期总览与快搜（2026-12-12 方案2）
 *
 * 判据覆盖：
 *   ① 共享纯函数 course-overview.js 存在且 purity（不碰 wx / getApp / 网络请求）
 *   ② 页面接线：nav-bar「课程」按钮 / bottom-sheet / 搜索 / 周次直跳 / 详情进度行 / 滚动锁
 *   ③ 切班、切组、切号、切周都清空或重算总览，筛选不写回真源
 *   ④ 课表主体不挂 onSwipeStart（复用既有切周链）
 *   ⑤ 样式走主题令牌，不写死颜色
 * 变异自证：静态改坏 + 执行回放改坏都必须翻红。
 * 用法：node scripts/check-course-overview.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (t) => String(t || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const stripWxml = (t) => String(t || '').replace(/<!--[\s\S]*?-->/g, '');

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };

function judge(src) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const util = src.util, js = src.js, wxml = src.wxml, wxss = src.wxss;

  /* ① 纯函数真源 */
  p(/function parseWeeks\(weeks\)/.test(util), 'util 缺 parseWeeks');
  p(/function expandWeeks\(weeks, totalWeeks\)/.test(util), 'util 缺 expandWeeks');
  p(/function applyShifts\(sessionId, day, period, weeks, shifts\)/.test(util), 'util 缺 applyShifts');
  p(/function aggregateOverview\(sessions, personal, shifts, totalWeeks, currentWeek, viewGroup\)/.test(util), 'util 缺 aggregateOverview(viewGroup)');
  // 2026-12-13 修复：总览按 viewGroup 隔离 + 同周 MOVE 保留 + 个人选修不套班级调课
  p(/const g = String\(viewGroup == null \? 'ALL' : viewGroup\)/.test(util), 'viewGroup 缺省 ALL 兼容缺失');
  p(/if \(g === 'A' \|\| g === 'B'\) return !gs \|\| gs === g;/.test(util), 'A/B 分组过滤未与 _filterByGroup 同源');
  p(/return !gs;/.test(util), '无组视图未排除分组课');
  p(/if \(!inGroup\(it\)\) return;/.test(util), '汇总未做分组隔离');
  p(/if \(Number\(sh\.sessionId\) !== Number\(sessionId\)\) return;/.test(util), 'applyShifts 未跳过他课调课（撞号污染）');
  p(/Number\.isInteger\(tw\) && tw > 0 && tw !== wk/.test(util), '同周 MOVE 未保留原周');
  p(/const weeks = isPersonal\s*\n\s*\? expandWeeks\(it\.weeks, totalWeeks\)/.test(util), '个人选修课未跳过班级调课');
  p(/course\.personal\s*\n\s*\? expandWeeks\(course\.weeks, totalWeeks\)/.test(util), '详情进度 personal 未跳过班级调课');
  p(/function filterOverview\(rows, query, scope, nameMatch\)/.test(util), 'util 缺 filterOverview(rows, query, scope)');
  p(/function progressForCourse\(course, shifts, totalWeeks, currentWeek\)/.test(util), 'util 缺 progressForCourse');
  p(/if \(a > 0 && b >= a\)/.test(util), '周次区间解析丢了上界校验');
  p(/if \(kind === 'OFF'\) delete set\[wk\];/.test(util), '调课 OFF 未从周次集合删除');
  p(!/wx\.|getApp\(|require\(/.test(util), '总览纯函数不得碰 wx / getApp / require');
  p(/module\.exports = \{[\s\S]*aggregateOverview/.test(util), 'aggregateOverview 未导出');

  /* ② 页面接线 */
  p(/courseOverview = require\('..\/..\/utils\/course-overview'\)/.test(js), '页面未引用总览真源');
  p(/courseShow:\s*false/.test(js) && /courseQuery:\s*''/.test(js), '页面缺 courseShow / courseQuery 初值');
  p(/onCourseOpen\(\)/.test(js) && /onCourseClose\(\)/.test(js), '缺开关抽屉方法');
  p(/onCourseInput\(e\)/.test(js), '缺搜索输入方法');
  p(/onCourseWeekTap\(e\)/.test(js), '缺周次直跳方法');
  p(/this\.setData\(\{ courseQuery: '', courseScope: 'all', courseShow: true \}\)/.test(js), '打开抽屉未清空搜索词/复位快筛');
  p(/this\.onWeekChange\(\{ detail: \{ week: wk \} \}\)/.test(js), '周次直跳未复用既有切周链');
  const cw = /onCourseWeekTap\(e\)\s*\{([\s\S]*?)\n  \},/.exec(js);
  p(!!cw, '缺 onCourseWeekTap 方法体');
  if (cw) p(/this\.onWeekChange\(\{ detail: \{ week: wk \} \}\)/.test(cw[1]), '周次直跳方法体未复用切周链');
  p(/this\._rebuildCourseOverview\(\)/.test(js), '缺总览重算入口');
  p(/courseOverview\.aggregateOverview\(\s*tt\.sessions\(\), this\._showPersonal\(\) \? \(this\._personal \|\| \[\]\) : \[\], tt\.sessShifts\(\),\s*this\.data\.totalWeeks, this\.data\.week, this\.data\.viewGroup\s*\)/.test(js),
    '重算未按 _showPersonal 门控个人选修 / 未传 viewGroup 隔离（切班切组串课）');
  p(/const pg = courseOverview\.progressForCourse\(co, tt\.sessShifts\(\), this\.data\.totalWeeks, this\.data\.week\);\n\s*this\.setData\(\{ detail: Object\.assign\(\{\}, co, \{ progressText: pg\.text \}\) \}\)/.test(js),
    '_ensureDuties 回填详情未重算 progressText（学期进度被清成 —）');
  p(/courseOverview\.filterOverview\(this\.data\.courseAll, (this\.data\.courseQuery|q), this\.data\.courseScope(, ms\.matchName)?\)/.test(js),
    '搜索/快筛未复用共享筛选函数');
  p(/courseOverview\.progressForCourse\(course, tt\.sessShifts\(\), this\.data\.totalWeeks, this\.data\.week\)/.test(js),
    '详情进度未复用共享真源');
  p((js.match(/courseQuery: ''/g) || []).length >= 3, '切班/切组/切号未清空搜索词');
  p(!/onSwipeStart/.test(js), '课表页不得挂 onSwipeStart');

  /* ③ WXML 接线 */
  p(/class="tt-nav-btn" bindtap="onCourseOpen">课程<\/text>/.test(wxml), 'nav-bar 缺「课程」按钮');
  p(/<bottom-sheet show="\{\{courseShow\}\}" title="课程总览"/.test(wxml), '缺课程总览抽屉');
  p(/bindinput="onCourseInput"/.test(wxml), '抽屉缺搜索输入');
  p(/data-week="\{\{w\}\}" catchtap="onCourseWeekTap"/.test(wxml), '周次胶囊未用 catchtap 直跳');
  p(/title="课次详情"[\s\S]{0,1200}学期进度/.test(wxml), '课次详情缺学期进度行');
  const meta = /<page-meta page-style="\{\{\(([^}]*)\)[^}]*\}\}"><\/page-meta>/.exec(wxml);
  p(!!meta && /courseShow/.test(meta[1]), 'page-meta 未锁 courseShow');

  /* ④ 样式令牌 */
  p(/\.co-wrap\s*\{/.test(wxss) && /\.co-search\s*\{/.test(wxss), '缺总览抽屉样式');
  p(/\.co-weeks \.wk-chip\.co-week\s*\{/.test(wxss) && /height:\s*52rpx/.test(wxss), '周次胶囊未做紧凑化');
  p(!/#[0-9A-Fa-f]{6}/.test(wxss.slice(wxss.indexOf('.co-wrap'))), '总览新增样式写死了颜色（应走主题令牌）');

  return out;
}

/* 执行回放：真跑共享纯函数 */
function loadUtil(src) {
  const m = { exports: {} };
  // 1.0.9.67：course-overview 的 teacher 命中复用 member-search 单一真源，按真源路径解析。
  const fn = new Function('module', 'exports', 'require', stripJs(src) + '\nreturn module.exports;');
  return fn(m, m.exports, (id) => (id === './member-search'
    ? require(path.join(ROOT, 'miniprogram/utils/member-search.js')) : {}));
}
const U = loadUtil(stripJs(read('miniprogram/utils/course-overview.js')));
function replay(u) {
  const sessions = [
    { id: 1, name: '语文', teacher: '张老师', room: 'A101', day: 1, period: 1, weeks: '1-4' },
    { id: 2, name: '语文', teacher: '张老师', room: 'A101', day: 3, period: 1, weeks: '5-8' }
  ];
  const personal = [{ id: 9, name: '英语', teacher: '', room: '', weeks: '1-18' }];
  const shifts = [{ sessionId: 1, week: 2, kind: 'OFF' }, { sessionId: 2, week: 6, kind: 'MOVE', toWeek: 9 }];
  const rows = u.aggregateOverview(sessions, personal, [], 18, 6);
  const shifted = u.aggregateOverview(sessions, [], shifts, 18, 6);
  return {
    parse: u.parseWeeks('1,3-5,8'),
    all18: u.expandWeeks('', 18),
    clipped: u.expandWeeks('1,3,25', 18),
    off: u.applyShifts(1, 1, 1, [1, 2, 3], [{ sessionId: 1, week: 2, kind: 'OFF' }]),
    moved: u.applyShifts(2, 3, 1, [5, 6], [{ sessionId: 2, week: 6, kind: 'MOVE', toWeek: 9 }]),
    rows,
    shifted,
    filtered: u.filterOverview(rows, '张'),
    prog: u.progressForCourse({ sessionId: 1, dayOfWeek: 1, period: 1, weeks: '1-4' }, [], 18, 2)
  };
}
const R = replay(U);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const range = (n) => Array.from({ length: n }, (_, i) => i + 1);
[
  ['parseWeeks 区间+逗号', R.parse, [1, 3, 4, 5, 8]],
  ['expandWeeks 空=全学期', R.all18, range(18)],
  ['expandWeeks 超范围裁剪', R.clipped, [1, 3]],
  ['applyShifts OFF', R.off, [1, 3]],
  ['applyShifts MOVE', R.moved, [5, 9]]
].forEach(([name, got, want]) => {
  if (!eq(got, want)) bad('回放：' + name + ' → ' + JSON.stringify(got));
  else ok('回放：' + name + ' 正确');
});
const zh = R.rows.find(r => r.name === '语文');
if (!zh || zh.weeks.length !== 8 || zh.attended !== 6 || zh.progressText !== '已上 6/8 周') {
  bad('回放：同课多节次去重/进度错误 ' + JSON.stringify(zh));
} else ok('回放：同课去重 + 进度 6/8 正确');
if (!R.rows.find(r => r.name === '英语' && r.personal === true)) bad('回放：个人选修课未并入且未标记');
else ok('回放：个人选修课已并入并标记');
if (!eq(R.filtered.map(r => r.name), ['语文'])) bad('回放：按教师筛选失效 ' + JSON.stringify(R.filtered));
else ok('回放：按教师筛选正确');
if (!eq(R.shifted[0].weeks, [1, 3, 4, 5, 7, 8, 9])) bad('回放：调课未落到总览 ' + JSON.stringify(R.shifted[0].weeks));
else ok('回放：调课 OFF/MOVE 已落进总览');
if (R.prog.attended !== 2 || R.prog.total !== 4) bad('回放：详情进度错误 ' + JSON.stringify(R.prog));
else ok('回放：详情进度 2/4 正确');
// 隔离自证：换一份真源，结果不得带上一份的课程名
const other = u2 => u2.aggregateOverview([{ id: 3, name: '数学', teacher: '李老师', room: 'B202', day: 2, period: 2, weeks: '1-2' }], [], [], 18, 1);
if (other(U).some(r => r.name === '语文')) bad('回放：切班真源串课');
else ok('回放：纯函数按传入数组隔离（切班不串课）');

/* 2026-12-13 修复回放：分组隔离 / 同周 MOVE / 他课污染 / 选修撞号 */
const groupSessions = [
  { id: 1, name: '语文', teacher: '张', room: 'A', group: 'A', day: 1, period: 1, weeks: '1-2' },
  { id: 2, name: '数学', teacher: '李', room: 'B', group: 'B', day: 2, period: 2, weeks: '1-2' },
  { id: 3, name: '体育', teacher: '王', room: 'C', group: '', day: 3, period: 3, weeks: '1-2' }
];
const ga = (g) => U.aggregateOverview(groupSessions, [], [], 18, 1, g).map(r => r.name).sort().join(',');
[['ALL', '体育,数学,语文'], ['A', '体育,语文'], ['B', '体育,数学'], ['', '体育']].forEach(([g, want]) => {
  if (ga(g) !== want) bad('回放：viewGroup=' + (g || '空') + ' 隔离错误 → ' + ga(g));
  else ok('回放：viewGroup=' + (g || '空') + ' 隔离正确');
});
const sameWeek = U.applyShifts(1, 1, 1, [2], [{ sessionId: 1, week: 2, kind: 'MOVE', toWeek: null }]);
if (!eq(sameWeek, [2])) bad('回放：同周 MOVE 删丢原周 ' + JSON.stringify(sameWeek));
else ok('回放：同周 MOVE 保留原周');
const noPollute = U.applyShifts(1, 1, 1, [2], [{ sessionId: 2, week: 2, kind: 'MOVE', toDay: 1, toPeriod: 1, toWeek: 6 }]);
if (!eq(noPollute, [2])) bad('回放：他课调课污染本课 ' + JSON.stringify(noPollute));
else ok('回放：他课跨周调课不污染本课');
const personalClash = U.aggregateOverview(
  [{ id: 1, name: '语文', teacher: '张', room: 'A', day: 1, period: 1, weeks: '1-4' }],
  [{ id: 1, name: '英语', teacher: '', room: '', day: 2, period: 2, weeks: '1-4' }],
  [{ sessionId: 1, week: 2, kind: 'OFF' }], 18, 1, 'ALL');
const en = personalClash.find(r => r.name === '英语');
if (!en || !eq(en.weeks, [1, 2, 3, 4])) bad('回放：选修误吃班级调课 ' + JSON.stringify(en));
else ok('回放：个人选修课 id 撞号不吃班级调课');
const pgp = U.progressForCourse({ sessionId: 1, personal: true, weeks: '1-4' }, [{ sessionId: 1, week: 2, kind: 'OFF' }], 18, 3);
if (pgp.total !== 4) bad('回放：详情 personal 吃了班级调课 ' + JSON.stringify(pgp));
else ok('回放：详情 personal 不套班级调课');

/* 基线 + 变异 */
const base = {
  util: stripJs(read('miniprogram/utils/course-overview.js')),
  js: stripJs(read('miniprogram/pages/timetable/index.js')),
  wxml: stripWxml(read('miniprogram/pages/timetable/index.wxml')),
  wxss: read('miniprogram/pages/timetable/index.wxss')
};
const errors = judge(base);
if (errors.length) { bad('基线校验未通过：'); errors.forEach(e => console.log('    - ' + e)); }
else ok('基线全通过');

const MUT = [
  { name: '区间解析丢上界', file: 'util', from: 'if (a > 0 && b >= a) {', to: 'if (a > 0) {' },
  { name: 'OFF 不删周次', file: 'util', from: "if (kind === 'OFF') delete set[wk];", to: "if (kind === 'OFF') set[wk] = 1;" },
  { name: '详情不接共享真源', file: 'js', from: 'courseOverview.progressForCourse(course, tt.sessShifts(), this.data.totalWeeks, this.data.week)', to: 'progressForCourse(course)' },
  { name: '总览不用当前班真源', file: 'js', from: 'tt.sessions(), this._showPersonal() ? (this._personal || []) : [], tt.sessShifts()', to: 'tt.sessions(), [], []' },
  { name: '周次直跳不走切周链', file: 'js', from: "this.setData({ courseShow: false });\n    if (!(wk >= 1 && wk <= Number(this.data.totalWeeks))) return;\n    this.onWeekChange({ detail: { week: wk } });", to: "this.setData({ courseShow: false });\n    this.setData({ week: wk });" },
  { name: 'nav 按钮改绑空方法', file: 'wxml', from: 'bindtap="onCourseOpen">课程</text>', to: 'bindtap="noop">课程</text>' },
  { name: '周次胶囊改成冒泡', file: 'wxml', from: 'data-week="{{w}}" catchtap="onCourseWeekTap"', to: 'data-week="{{w}}" bindtap="onWeekChange"' },
  { name: '滚动锁漏掉 courseShow', file: 'wxml', from: '|| courseShow || conflictShow) ?', to: '|| conflictShow) ?' },
  { name: '详情进度行移除', file: 'wxml', from: '<text class="k">学期进度</text>', to: '<text class="k">说明</text>' },
  { name: '抽屉样式写死颜色', file: 'wxss', from: '.co-wrap {', to: '.co-wrap { color: #EAF1FF;' },
  { name: '总览不按分组隔离', file: 'util', from: 'if (!inGroup(it)) return;', to: '' },
  { name: '他课调课污染本课', file: 'util', from: 'if (Number(sh.sessionId) !== Number(sessionId)) return;', to: '' },
  { name: '同周 MOVE 删丢原周', file: 'util', from: 'tw > 0 && tw !== wk', to: 'tw > 0' },
  { name: '个人选修套班级调课', file: 'util', from: 'const weeks = isPersonal', to: 'const weeks = false' },
  { name: '详情 personal 套班级调课', file: 'util', from: 'const weeks = course.personal', to: 'const weeks = false' },
  { name: '重算不门控个人选修/不传分组', file: 'js', from: 'this._showPersonal() ? (this._personal || []) : [], tt.sessShifts(),\n        this.data.totalWeeks, this.data.week, this.data.viewGroup', to: 'this._personal || [], tt.sessShifts(),\n        this.data.totalWeeks, this.data.week' },
  { name: '详情回填丢学期进度', file: 'js', from: 'this.setData({ detail: Object.assign({}, co, { progressText: pg.text }) });', to: 'this.setData({ detail: co });' }
];
MUT.forEach((mu) => {
  const next = Object.assign({}, base);
  next[mu.file] = base[mu.file].replace(mu.from, mu.to);
  if (next[mu.file] === base[mu.file]) { bad('变异「' + mu.name + '」锚点没命中'); return; }
  const errs = judge(next);
  if (errs.length) ok('变异被抓：' + mu.name);
  else bad('变异「' + mu.name + '」没被抓（门禁假绿）');
});

// 回放级变异：去区间上界 / OFF 不删，必须改变回放结果
const mutUtil = stripJs(read('miniprogram/utils/course-overview.js'))
  .replace("if (kind === 'OFF') delete set[wk];", "if (kind === 'OFF') set[wk] = 1;");
const R2 = replay(loadUtil(mutUtil));
if (!eq(R2.off, [1, 3])) ok('回放变异被抓：OFF 不再删周次');
else bad('回放变异没被抓：OFF 仍保留原周');

console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 全部通过（基线 + 执行回放 + ' + MUT.length + ' 组静态变异 + 1 组回放变异）'));
process.exit(failed ? 1 : 0);
