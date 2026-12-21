#!/usr/bin/env node
/**
 * 门禁：课表总览快筛 + 首页课次复制（2026-12-16 方案2）
 * 静态接线 + 纯函数回放（含旧二参兼容）+ 内存变异自证（M2）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const OVERVIEW = read('miniprogram/utils/course-overview.js');
const TIM_JS = read('miniprogram/pages/timetable/index.js');
const TIM_WXML = read('miniprogram/pages/timetable/index.wxml');
const HOME_JS = read('miniprogram/pages/home/index.js');
const HOME_WXML = read('miniprogram/pages/home/index.wxml');

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const check = (c, m) => { if (c) ok(m); else bad(m); };

function load(src) {
  // 1.0.9.67：课程总览复用 member-search 单一真源，vm 里按真源路径解析。
  const sandbox = {
    module: { exports: {} }, console, wx: {},
    require(id) { return String(id).indexOf('member-search') >= 0
      ? require(path.join(ROOT, 'miniprogram/utils/member-search.js')) : {}; }
  };
  vm.runInNewContext(src, sandbox, { filename: 'module.js' });
  return sandbox.module.exports;
}
const overview = load(OVERVIEW);
const courseCopy = load(read('miniprogram/utils/course-copy.js').replace(
  "const util = require('./util');",
  "const util = { toast() {}, weekdayShort(n) { return ['日','一','二','三','四','五','六'][n] || ''; } };"
));

console.log('===== check-course-quick-filter：课表总览快筛与首页课次复制 =====');

/* ① 静态接线 */
check(/function filterOverview\(rows, query, scope, nameMatch\)/.test(OVERVIEW), 'filterOverview 第三参 scope 已落地');
check(/courseScope:\s*'all'/.test(TIM_JS) && /courseScopeItems:/.test(TIM_JS), '课表页有 scope 初值与胶囊配置');
['all', 'current', 'active', 'elective'].forEach(k => {
  check(new RegExp("key: '" + k + "'").test(TIM_JS), '快筛胶囊含 ' + k);
});
check(/onCourseScope\(e\)/.test(TIM_JS) && /catchtap="onCourseScope"/.test(TIM_WXML), '快筛 handler 与 WXML 接线');
check(/courseOverview\.filterOverview\(this\.data\.courseAll, (this\.data\.courseQuery|q), this\.data\.courseScope(, ms\.matchName)?\)/.test(TIM_JS),
  '搜索/快筛统一走共享筛选真源并传 scope');
/* 2026-12-17 方案1：关抽屉在复位 scope 的同时复位空课双段/分组，断言随实现同步、语义不缩水 */
check(/onCourseClose\(\)\s*\{\s*this\.setData\(\{ courseShow: false, courseScope: 'all', courseTab: 'list', freeGroup: 'ALL' \}\);/
  .test(TIM_JS), '关抽屉复位 scope（含空课双段/分组）');
check(/viewGroup: key, courseQuery: '', courseScope: 'all'/.test(TIM_JS), '切 A/B 组复位 scope');
check(/courseQuery: '', courseScope: 'all'/.test(TIM_JS), '切班复位 scope');
check(/require\('\.\.\/\.\.\/utils\/course-copy'\)/.test(HOME_JS) && /onCourseBriefCopy\(\)/.test(HOME_JS),
  '首页复用 course-copy 并实现复制 handler');
check((HOME_WXML.match(/catchtap="onCourseBriefCopy"/g) || []).length === 1, '首页弹层恰有一个复制次按钮');
check((HOME_JS.match(/startTime: \(s\.periodTime && s\.periodTime\.start\)/g) || []).length === 2,
  '今日/明日两处课次对象都补齐复制字段');

/* ② 回放：scope 筛选与旧二参兼容 */
const rows = [
  { name: '高等数学', teacher: '张三', room: '410', attended: 5, total: 10, currentOn: true, personal: false },
  { name: '大学英语', teacher: '张三', room: '411', attended: 10, total: 10, currentOn: false, personal: false },
  { name: '个人选修', teacher: '王五', room: '', attended: 1, total: 8, currentOn: false, personal: true }
];
const names = (list) => list.map(r => r.name).join(',');
check(names(overview.filterOverview(rows, '', 'all')) === '高等数学,大学英语,个人选修', 'all 返回全部且不改源数组');
check(names(overview.filterOverview(rows, '', 'current')) === '高等数学', 'current 只留本周有课');
check(names(overview.filterOverview(rows, '', 'active')) === '高等数学,个人选修', 'active 只留未结课');
check(names(overview.filterOverview(rows, '', 'elective')) === '个人选修', 'elective 只留个人选修');
check(names(overview.filterOverview(rows, '张', 'active')) === '高等数学', 'scope 与关键词叠加生效');
check(names(overview.filterOverview(rows, '高等')) === '高等数学', '旧二参签名 100% 兼容');

/* ③ 回放：首页复制摘要 */
const brief = {
  name: '高等数学', startTime: '08:00', endTime: '08:50',
  period: 1, dayOfWeek: 1, teacher: '张三', room: '410', groupScope: 'A'
};
const text = courseCopy.buildCourseCopyText(brief);
check(/《高等数学》/.test(text) && /08:00-08:50/.test(text) && /教室：410/.test(text)
  && /教师：张三/.test(text) && /A组/.test(text), '首页复制摘要与课表页同格式');
check(!/undefined|NaN|:$/.test(text), '缺段不出现 undefined/空冒号');

/* ④ 变异自证 */
function mutate(name, patched, judge) {
  if (judge(patched)) ok('变异被抓：' + name); else bad('变异「' + name + '」漏放（假绿）');
}
mutate('current 退化为返回全部',
  OVERVIEW.replace("if (s === 'current') list = list.filter(r => !!(r && r.currentOn));", "if (s === 'current') list = list;"),
  (v) => load(v).filterOverview(rows, '', 'current').length === 3);
mutate('关抽屉不再复位 scope',
  TIM_JS.replace(
    "onCourseClose() {\n    this.setData({ courseShow: false, courseScope: 'all', courseTab: 'list', freeGroup: 'ALL' });\n  }",
    "onCourseClose() {\n    this.setData({ courseShow: false });\n  }"),
  (v) => !/courseShow: false, courseScope: 'all', courseTab: 'list', freeGroup: 'ALL'/.test(v));
mutate('首页复制次按钮被删',
  HOME_WXML.replace('catchtap="onCourseBriefCopy"', 'catchtap="onCourseBriefCopyGone"'),
  (v) => !/catchtap="onCourseBriefCopy"/.test(v));
mutate('scope 与关键词不再叠加',
  OVERVIEW.replace('  return list.filter(r => [r && r.name, r && r.teacher, r && r.room]', '  return all.filter(r => [r && r.name, r && r.teacher, r && r.room]'),
  (v) => load(v).filterOverview(rows, '张', 'active').length === 2);

if (failed) { console.log('[FAIL] 课表快筛门禁未通过：' + failed + ' 项'); process.exit(1); }
console.log('[PASS] 课表快筛门禁 静态 + 回放 + 变异自证 全部通过');
