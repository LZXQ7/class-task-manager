#!/usr/bin/env node
/**
 * 门禁：课次详情「复制上课信息」（2026-12-15 · card#812 方案二）
 *
 * 判据覆盖：
 *   ① 次按钮在课次详情 bottom-sheet 内全员可见，catchtap 不误触关闭；
 *      管理员「删除 / 编辑」主次语义与原有链路不变
 *   ② 页面方法直接消费弹层 detail，零新增云请求，走 course-copy 单一真源
 *   ③ 文案纯函数：单段「｜」分隔、省段逻辑（缺字段 / 无值日 / 个人选修）、不出现 undefined / 空冒号
 *   ④ 执行回放：真跑 buildCourseCopyText 多组输入 + onCopyCourse 方法体
 * 变异自证：改坏任一环必须翻红。
 * 用法：node scripts/check-course-copy.js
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

const REL = {
  js: 'miniprogram/pages/timetable/index.js',
  wxml: 'miniprogram/pages/timetable/index.wxml',
  wxss: 'miniprogram/pages/timetable/index.wxss',
  fn: 'miniprogram/utils/course-copy.js'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function methodBody(src, name) {
  const m = new RegExp(name + '\\(\\)\\s*\\{([\\s\\S]*?)\\n  \\}').exec(src);
  return m ? m[1] : '';
}

function judge(S) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js);
  const wxml = stripWxml(S.wxml);
  const wxss = S.wxss;
  const fn = stripJs(S.fn);

  p(/const courseCopy = require\('\.\.\/\.\.\/utils\/course-copy'\);/.test(js), '课表页未接入 course-copy 单一真源');
  const copy = methodBody(js, 'onCopyCourse');
  p(!!copy, '缺 onCopyCourse 方法');
  p(/const d = this\.data\.detail;\s*if \(!d \|\| !d\.name\) return;/.test(copy), '复制方法未对空 detail 早退');
  p(/courseCopy\.copyCourse\(d\);/.test(copy), '复制方法未走单一真源');
  p(!/api\.[a-zA-Z]+\s*\(/.test(copy), '复制方法不得新增云函数请求');
  p(!/onDeleteCourse|onEditCourse/.test(copy), '复制方法不得改写删除 / 编辑链路');

  p(/class="tt-dbtn copy" catchtap="onCopyCourse"/.test(wxml), '复制按钮缺 catchtap（会误触弹层关闭）');
  // 2026-12-17：编辑/删除收口到「修改课表」权（canEditTimetable），普通班委不再天然可见
  p(/<block wx:if="\{\{canEditTimetable\}\}">[\s\S]{0,400}?onDeleteCourse[\s\S]{0,200}?onEditCourse/.test(wxml),
    '「删除 / 编辑」主操作被破坏（必须仍在 canEditTimetable 块内）');
  p(!/wx:if="\{\{isAdmin\}\}" class="tt-detail-actions"/.test(wxml), '动作区仍整体按 isAdmin 隐藏（普通同学看不到复制按钮）');
  p(/\.tt-dbtn\.copy\s*\{/.test(wxss), '缺 .tt-dbtn.copy 次按钮样式');

  p(/function buildCourseCopyText\(detail\)/.test(fn), '缺 buildCourseCopyText 单一真源');
  p(/seg\.join\('｜'\)/.test(fn), '摘要分隔符不是「｜」');
  p(/if \(start && end\) timeText \+= '（' \+ start \+ '-' \+ end \+ '）'/.test(fn), '起止时间附带逻辑不符合「有起止才带」');
  p(/if \(!detail\.personal\) \{/.test(fn), '个人选修未省去分组 / 值日段');
  p(/names\.join\('、'\)/.test(fn), '值日名单分隔符不是「、」');
  // 2026-12-17：教室段扩为「临时换教室」标注，但仍保留空值省段
  p(/if \(text\(detail\.room\)\) \{[\s\S]{0,320}?seg\.push\(roomSeg\)/.test(fn), '教室段缺空值省段');
  p(/if \(text\(detail\.teacher\)\) seg\.push\('教师：' \+ text\(detail\.teacher\)\)/.test(fn), '教师段缺空值省段');
  return out;
}

const baseErrors = judge(RAW);
if (baseErrors.length) { bad('基线校验未通过：'); baseErrors.forEach((e) => console.log('    - ' + e)); }
else ok('基线全通过');

/* ---------- 执行回放：真跑纯函数 ---------- */
const courseCopy = require('../miniprogram/utils/course-copy');
const cases = [
  {
    n: '完整字段（周次/节次/教室/教师/分组/值日）',
    d: { name: '高等数学', dowText: '三', period: 2, room: '410', teacher: '王老师', groupScope: 'A', duties: [{ name: '张三' }, { name: '李四' }] },
    want: '《高等数学》｜周三 第2节｜教室：410｜教师：王老师｜分组：A组｜本周值日：张三、李四'
  },
  {
    n: '起止时间附带',
    d: { name: '英语', dowText: '一', period: 1, startTime: '08:00', endTime: '09:35', room: '302', teacher: '李老师' },
    want: '《英语》｜周一 第1节（08:00-09:35）｜教室：302｜教师：李老师｜分组：全体'
  },
  {
    n: '缺字段省段（无教室/教师/值日，不出现空冒号）',
    d: { name: '体育', dowText: '五', period: 4 },
    want: '《体育》｜周五 第4节｜分组：全体'
  },
  {
    n: '仅星期无节次（dayOfWeek 兜底）',
    d: { name: '班会', dayOfWeek: 2, groupScope: 'B' },
    want: '《班会》｜周二｜分组：B组'
  },
  {
    n: '个人选修省去分组 / 值日',
    d: { name: '摄影选修', dowText: '日', period: 3, personal: true, duties: [{ name: '张三' }] },
    want: '《摄影选修》｜周日 第3节'
  },
  {
    n: '起止时间缺一半只留起点，不拼 undefined',
    d: { name: '物理', dowText: '四', period: 2, startTime: '10:00' },
    want: '《物理》｜周四 第2节（10:00起）｜分组：全体'
  },
  { n: '空 detail 不拼文案', d: null, want: '' },
  { n: '无课程名不拼文案', d: { dowText: '一' }, want: '' }
];
cases.forEach((c) => {
  const got = courseCopy.buildCourseCopyText(c.d);
  if (got !== c.want) bad('回放「' + c.n + '」不符：' + JSON.stringify(got) + ' ≠ ' + JSON.stringify(c.want));
  else ok('回放「' + c.n + '」通过');
  if (/undefined|教室：\s*$|教师：\s*$|分组：\s*$/.test(got)) bad('回放「' + c.n + '」出现空冒号或 undefined');
});

/* ---------- 执行回放：真跑 onCopyCourse 方法体 ---------- */
const body = methodBody(stripJs(RAW.js), 'onCopyCourse');
if (!body) bad('方法回放：抽不到 onCopyCourse');
else {
  const seen = [];
  const run = new Function('courseCopy', 'return function(){\n' + body + '\n};')({
    copyCourse: function (d) { seen.push(d); }
  });
  const ctx = { data: { detail: { name: '化学' } } };
  run.call(ctx);
  if (seen.length !== 1 || seen[0].name !== '化学') bad('方法回放：未把弹层 detail 原样交给单一真源');
  else ok('方法回放：detail 原样交付单一真源');
  seen.length = 0;
  run.call({ data: { detail: null } });
  if (seen.length !== 0) bad('方法回放：空 detail 仍触发复制');
  else ok('方法回放：空 detail 早退');
}

/* ---------- 变异自证 ---------- */
const MUT = [
  { n: '复制按钮改 bindtap（误触弹层关闭）', f: 'wxml', from: 'class="tt-dbtn copy" catchtap="onCopyCourse"', to: 'class="tt-dbtn copy" bindtap="onCopyCourse"' },
  { n: '动作区整体隐藏（普通同学看不到复制）', f: 'wxml', from: '<view class="tt-detail-actions">', to: '<view wx:if="{{isAdmin}}" class="tt-detail-actions">' },
  { n: '管理员删除 / 编辑主操作被删', f: 'wxml', from: 'bindtap="onDeleteCourse"', to: 'bindtap="noopDelete"' },
  { n: '页面复制方法被删', f: 'js', from: "    courseCopy.copyCourse(d);", to: "    /* removed */" },
  { n: '页面复制方法改成发请求', f: 'js', from: "    courseCopy.copyCourse(d);", to: "    api.courseList({});" },
  { n: '摘要分隔符被改', f: 'fn', from: "seg.join('｜')", to: "seg.join(' ')" },
  { n: '教室缺值时仍拼空冒号', f: 'fn', from: '  if (text(detail.room)) {', to: '  if (true) {' },
  { n: '个人选修不再省段', f: 'fn', from: '  if (!detail.personal) {', to: '  if (true) {' },
  { n: '起止时间缺一半也硬拼（出现 undefined）', f: 'fn', from: "  if (start && end) timeText += '（' + start + '-' + end + '）';\n  else if (start) timeText += '（' + start + '起）';", to: "  timeText += '（' + start + '-' + end + '）';" },
  { n: '次按钮样式被删', f: 'wxss', from: '.tt-dbtn.copy { flex: 1;', to: '.tt-dbtn.copy-unused { flex: 1;' },
];
MUT.forEach((mu) => {
  const next = Object.assign({}, RAW);
  next[mu.f] = RAW[mu.f].replace(mu.from, mu.to);
  if (next[mu.f] === RAW[mu.f]) { bad('变异「' + mu.n + '」锚点没命中'); return; }
  const errs = judge(next);
  if (errs.length) ok('变异被抓：' + mu.n);
  else bad('变异「' + mu.n + '」没被抓（门禁假绿）');
});

if (failed) { console.log('❌ 失败 ' + failed + ' 项'); process.exit(1); }
console.log('✅ 课次详情复制门禁通过');
