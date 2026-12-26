#!/usr/bin/env node
/**
 * 门禁：课表「本周按天调课」提示只统计本周（v1.0.9.83）
 * ------------------------------------------------------------
 * 病灶（M5）：tt.shifts() 是全学期数组，旧代码 `if (shList.length) tips.push('本周有 N 处…')`
 *   把任意一周的调课都算进当前周 —— 本周 0 处仍显示「本周有 1 处按天调课」。
 * 修法：单一真源纯函数 weekShiftCount / weekShiftTip 过滤本周 7 天，from/to 命中去重，0 不展示。
 *
 * 自证：① 纯函数确定性回放（跨周/from+to 同周去重/边界/空输入）；
 *       ② 源码契约（timetable 走单一真源、不再直接 shList.length 拼提示）；
 *       ③ 内存变异自证（把 || 改 &&、去空串守卫、改回旧源码均必红，M2）。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const tip = require(path.join(ROOT, 'miniprogram/utils/timetable-shift-tip'));
const SRC = fs.readFileSync(path.join(ROOT, 'miniprogram/pages/timetable/index.js'), 'utf8');
const stripComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const code = stripComments(SRC);

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const eq = (a, b, m) => (a === b ? ok(m) : bad(m + '（实得 ' + JSON.stringify(a) + '，期望 ' + JSON.stringify(b) + '）'));

const WEEK = ['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06', '2026-03-07', '2026-03-08'];

console.log('── ① 纯函数确定性回放');
eq(tip.dayOf('2026-03-02T08:00'), '2026-03-02', 'dayOf 截日期前缀（忽略时间部分）');
eq(tip.weekShiftCount([], WEEK), 0, '全学期 0 条 → 本周 0 处');
eq(tip.weekShiftCount(null, WEEK), 0, 'null 输入 fail-closed 返回 0');
eq(tip.weekShiftCount([{ from: '2026-04-01', to: '2026-04-02' }], WEEK), 0,
  '调课全在别周 → 本周 0 处（根治「本周不论有无调课都显示」）');
eq(tip.weekShiftCount([
  { from: '2026-04-01', to: '2026-04-02' },
  { from: '2026-03-03', to: '2026-04-06' },
  { from: '2026-04-07', to: '2026-03-06' }
], WEEK), 2, '仅 from 在本周 + 仅 to 在本周 → 计 2 处（跨周边界各算 1）');
eq(tip.weekShiftCount([
  { from: '2026-03-03', to: '2026-03-05' },
  { from: '2026-03-07', to: '2026-03-08T10:00' }
], WEEK), 2, '同一条 from/to 均在本周不重复计数（2 条 = 2 处，不是 4）');
eq(tip.weekShiftCount([{ from: '2026-02-28', to: '2026-03-09' }], WEEK), 0,
  '调出/调入均在本周之外（仅跨越本周）不计入');
eq(tip.weekShiftTip([{ from: '2026-04-01', to: '2026-04-02' }], WEEK), '',
  '本周 0 处返回空串（不展示提示）');
eq(tip.weekShiftTip([{ from: '2026-03-03', to: '2026-03-05' }, { from: '2026-03-07', to: '2026-03-08' }], WEEK),
  '本周有 2 处按天调课', '本周 2 处文案按去重条数拼接');

console.log('\n── ② 源码契约');
if (/shiftTip\.weekShiftTip\(shList,\s*datesAll\.map\(x\s*=>\s*x\.date\)\)/.test(code)) {
  ok('timetable _build 走 shiftTip.weekShiftTip(shList, 本周 7 天日期集合)');
} else bad('timetable _build 未用本周 7 天过滤 shList');
if (/datesAll\.push\(\{[\s\S]{0,80}date:\s*ds,/.test(code)) ok('datesAll 每项带 date:ds（本周 7 天日期集合，含周末）');
else bad('datesAll 缺少 date:ds，无法构造本周日期集合');
if (!/if\s*\(\s*shList\.length\s*\)\s*tips\.push\(/.test(code)) ok('已移除旧 `if (shList.length) tips.push(...)` 全学期误报');
else bad('仍残留直接按全学期 shList.length 拼提示（M5 复发）');

console.log('\n── ③ 内存变异自证（改坏必红）');
{
  const coreFail = (fnSrc, pageSrc) => {
    let n = 0;
    // 真跑变异后的纯函数（用 Function 在闭包内重建，不写盘）
    const mod = { exports: {} };
    try { new Function('module', 'exports', '"use strict";' + fnSrc)(mod, mod.exports); }
    catch (e) { return 99; }
    const f = mod.exports;
    if (f.weekShiftCount([{ from: '2026-04-01', to: '2026-04-02' }], WEEK) !== 0) n++;
    if (f.weekShiftCount([
      { from: '2026-03-03', to: '2026-04-06' },
      { from: '2026-04-07', to: '2026-03-06' }
    ], WEEK) !== 2) n++;
    if (f.weekShiftCount([{ from: '2026-03-03', to: '2026-03-05' }], WEEK) !== 1) n++;
    if (f.weekShiftTip([{ from: '2026-04-01', to: '2026-04-02' }], WEEK) !== '') n++;
    if (!/shiftTip\.weekShiftTip\(shList,\s*datesAll\.map\(x\s*=>\s*x\.date\)\)/.test(stripComments(pageSrc))) n++;
    if (/if\s*\(\s*shList\.length\s*\)\s*tips\.push\(/.test(stripComments(pageSrc))) n++;
    return n;
  };
  const fnSrc = fs.readFileSync(path.join(ROOT, 'miniprogram/utils/timetable-shift-tip.js'), 'utf8');
  if (coreFail(fnSrc, SRC) === 0) ok('基线：真实源码 6 项核心判据全过');
  else bad('基线：真实源码核心判据未全过');
  const muts = [
    ['from/to 改 &&（漏掉单端落本周）', () => [fnSrc.replace('days.has(dayOf(s.from)) || days.has(dayOf(s.to))', 'days.has(dayOf(s.from)) && days.has(dayOf(s.to))'), SRC]],
    ['0 处返回文案（不隐藏提示）', () => [fnSrc.replace("return n ? ('本周有 ' + n + ' 处按天调课') : '';", "return '本周有 ' + n + ' 处按天调课';"), SRC]],
    ['本周日期集合置空', () => [fnSrc.replace('const days = new Set();', 'const days = new Set(); weekDates = [];'), SRC]],
    ['timetable 改回 shList.length 全学期误报', () => [fnSrc, SRC.replace('const weekShiftText = shiftTip.weekShiftTip(shList, datesAll.map(x => x.date));\n    if (weekShiftText) tips.push(weekShiftText);', 'if (shList.length) tips.push(\'本周有 \' + shList.length + \' 处按天调课\');')]]
  ];
  muts.forEach(([name, build]) => {
    const [f, p] = build();
    const n = coreFail(f, p);
    if (n > 0) ok('变异「' + name + '」→ 判红 ' + n + ' 项（改坏必抓）');
    else bad('变异「' + name + '」→ 假绿（判据未覆盖）');
  });
}

console.log('');
if (failed) { console.log('❌ 失败 ' + failed + ' 项'); process.exit(1); }
console.log('OK · 课表本周按天调课提示校验通过');
