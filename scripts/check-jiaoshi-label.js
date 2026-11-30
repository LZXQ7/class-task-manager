#!/usr/bin/env node
/**
 * 门禁：用户可见文案统一用「助教室」（2026-11-30）
 * ================================================================
 * 用户口径：把所有用户能看到的「保洁」改为「助教室」。
 * 范围：小程序 + 网页后台 + 云函数错误提示/原因里用户可见的字符串字面量；
 *       代码标识符、函数名、变量名、注释里的「保洁」不动（那是实现术语）。
 *
 * 做法：钉死下列 9 处用户可见文案的新字面量，并断言这些位置不再出现「保洁」。
 *
 * 用法：node scripts/check-jiaoshi-label.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

let failed = 0;
const ok = m => console.log('  ✓ ' + m);
const bad = m => { failed++; console.log('  ✗ ' + m); };
const chk = (c, m) => (c ? ok(m) : bad(m));

const CASES = [
  ['cloudfunctions/cron-weekly/index.js', '值日（18点前助教室）', 'cron 日程提醒正文'],
  ['miniprogram/pages/duty/index.wxml', '值日助教室（{{aiCleaningPlan.length}}', '值日页 AI 计划标题'],
  ['miniprogram/pages/duty/index.wxml', '（18:10 助教室的房间，留空显示', '值日页主教室说明'],
  ['miniprogram/pages/duty/index.wxml', '已配过助教室课次的天不会重复建', '值日页助教室提示'],
  ['cloudfunctions/admin-web/lib/mod-duty.js', "kind === 'CLEAN' ? '助教室'", '后台值日记录默认课次名'],
  ['cloudfunctions/admin-web/lib/mod-swap.js', "kind === 'CLEAN' ? '助教室'", '后台换班记录默认课次名'],
  ['cloudfunctions/admin-web/public/app.js', "'不含助教室'", '后台概览统计说明'],
  ['cloudfunctions/admin-web/public/app.js', "['CLEAN', '助教室']", '后台课次类型下拉'],
  ['cloudfunctions/admin-web/public/app.js', "stat('助教室课次'", '后台班级规模统计'],
  ['cloudfunctions/admin-web/public/app.js', '主教室（助教室值日按此房间', '后台主教室表单标签'],
  ['cloudfunctions/admin-web/public/app.js', '助教室排第几节', '后台帮助文案'],
  ['cloudfunctions/course/index.js', '仅助教室行不会导入', '课程导入错误提示'],
  ['cloudfunctions/schedule/index.js', '助教室按轮转补齐', '排班原因说明']
];

console.log('── ① 用户可见文案已改「助教室」');
CASES.forEach(([file, needle, label]) => {
  chk(read(file).includes(needle), label + '（' + file + '）');
});

console.log('── ② 这些位置不再残留「保洁」（精确上下文，不动注释）');
const NO_STALE = [
  ['cloudfunctions/cron-weekly/index.js', '18点前保洁'],
  ['miniprogram/pages/duty/index.wxml', '>值日保洁（'],
  ['cloudfunctions/admin-web/public/app.js', "'不含保洁'"],
  ['cloudfunctions/course/index.js', '仅保洁行不会导入'],
  ['cloudfunctions/schedule/index.js', '保洁按轮转补齐']
];
NO_STALE.forEach(([file, stale]) => {
  chk(!read(file).includes(stale), file + ' 不含残留文案「' + stale + '」');
});

console.log(failed === 0
  ? '\nOK · 用户可见文案统一「助教室」门禁通过'
  : '\nFAIL · 文案门禁 ' + failed + ' 项未通过');
process.exit(failed === 0 ? 0 : 1);
