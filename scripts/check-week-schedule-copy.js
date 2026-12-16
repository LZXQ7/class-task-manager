#!/usr/bin/env node
/**
 * 门禁：值日 / 演讲本周安排一键复制（2026-12-16 方案1）
 * 静态接线 + 纯函数行为回放 + 内存变异自证（M2）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const SRC = read('miniprogram/utils/week-schedule-copy.js');
const SRC_CODE = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const PAGE_JS = read('miniprogram/pages/duty/index.js');
const PAGE_WXML = read('miniprogram/pages/duty/index.wxml');

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const check = (c, m) => { if (c) ok(m); else bad(m); };

function load(file, req) {
  const sandbox = {
    module: { exports: {} },
    require: req,
    console: { error() { /* 由外部注入计数 */ } },
    wx: {
      setClipboardData(o) { sandbox.__clip = o; o.success && o.success(); }
    }
  };
  vm.runInNewContext(read(file), sandbox, { filename: file });
  return sandbox.module.exports;
}

const toasts = [];
const utilMock = { toast: (m) => toasts.push(m) };
const dutyCopy = load('miniprogram/utils/duty-copy.js', (p) => (p === './util' ? utilMock : {}));
const mod = load('miniprogram/utils/week-schedule-copy.js', (p) => (
  p === './util' ? utilMock : (p === './duty-copy' ? dutyCopy : {})
));

console.log('===== check-week-schedule-copy：本周值日/演讲一键复制 =====');

/* ① 静态接线 */
check(typeof mod.buildWeekCopyText === 'function' && typeof mod.copyWeekSchedule === 'function',
  '真源导出 buildWeekCopyText / copyWeekSchedule');
check(/require\('\.\.\/\.\.\/utils\/week-schedule-copy'\)/.test(PAGE_JS) && /onCopyWeek\(\)/.test(PAGE_JS),
  '值日页引用真源并实现 onCopyWeek');
check((PAGE_WXML.match(/catchtap="onCopyWeek"/g) || []).length === 2,
  '值日 / 演讲双视图各有一个 catchtap 复制次按钮');
check(/mdOf\(|periodText\(/.test(SRC) && !/function mdOf|function periodText/.test(SRC),
  '复用 duty-copy 的 mdOf/periodText，未在真源另写一份');
check(!/(学生号|学号|手机|phone|studentNo)/.test(SRC_CODE), '复制文案不暴露学号/手机号');
check(!/(催办|群发|速去|赶快)/.test(SRC_CODE), '不拼催办或群发诱导话术');
check(/st-item/.test(PAGE_WXML) && !/复制本周[\s\S]{0,40}st-item/.test(PAGE_WXML),
  '未把复制按钮塞进 st-item 入场档位');

/* ② 行为回放：值日视图 */
const dutyDays = [{
  date: '2026-12-02', weekdayText: '周三',
  duties: [
    { name: '张三', kind: 'CLASS', period: 1, whenText: '第1节', courseName: '高等数学', isMine: false },
    { name: '李四', kind: 'CLASS', period: 2, whenText: '第2节', courseName: '英语', isMine: true }
  ]
}, {
  date: '2026-12-03', weekdayText: '周四',
  duties: [{ name: '王五', kind: 'CLEAN', period: 0, whenText: '18点前', courseName: '打扫410', isMine: false }]
}];
const dutyText = mod.buildWeekCopyText({
  viewMode: 'duty', onlyMine: false, dutyDays, speechDays: [],
  status: 'DRAFT', week: 8
});
check(/第8周值日安排（草稿）/.test(dutyText), '草稿态标题带「（草稿）」');
check(/12\.2 周三/.test(dutyText) && /1-2节 高等数学：张三/.test(dutyText), '复用 mdOf/periodText 大节口径');
check(/18点前 打扫410：王五/.test(dutyText), '保洁课走 18点前 口径');
check(!/undefined|NaN/.test(dutyText), '缺段不出现 undefined/NaN');
const mineText = mod.buildWeekCopyText({
  viewMode: 'duty', onlyMine: true, dutyDays, speechDays: [],
  status: 'PUBLISHED', week: 8
});
check(/第8周值日安排\n/.test(mineText) && /英语：李四/.test(mineText) && !/张三/.test(mineText) && !/王五/.test(mineText),
  '只看我的：仅收本人条目且已发布态无草稿标');

/* ③ 行为回放：演讲视图 */
const speechDays = [{
  date: '2026-12-04', weekdayText: '周五',
  amGroups: [{ scope: 'A', label: 'A组', people: [{ name: '赵六', memberId: 1, isMine: false }, { name: '孙七', memberId: 2, isMine: true }] }],
  pmGroups: [{ scope: 'ALL', label: '全体', people: [{ name: '周八', memberId: 3, isMine: false }] }]
}];
const spText = mod.buildWeekCopyText({
  viewMode: 'speech', onlyMine: false, dutyDays: [], speechDays,
  speechStatus: 'PUBLISHED', week: 9
});
check(/第9周课前演讲安排\n/.test(spText) && /上午（A组）：赵六、孙七/.test(spText) && /下午（全体）：周八/.test(spText),
  '演讲视图按上午/下午与组别分行');
const spMine = mod.buildWeekCopyText({
  viewMode: 'speech', onlyMine: true, dutyDays: [], speechDays,
  speechStatus: 'DRAFT', week: 9
});
check(/（草稿）/.test(spMine) && /上午（A组）：孙七/.test(spMine) && !/赵六/.test(spMine) && !/下午/.test(spMine),
  '演讲草稿标 + 只看我的联动');

/* ④ 空数组与剪贴板失败不静默 */
check(mod.buildWeekCopyText({ viewMode: 'duty', dutyDays: [], speechDays: [] }) === '', '空数组返回空串');
toasts.length = 0;
check(mod.copyWeekSchedule({ viewMode: 'duty', dutyDays: [], speechDays: [] }) === false
  && toasts.some(m => /暂无安排/.test(m)), '空数据友好提示且不弹剪贴板');

let errCount = 0;
const failMod = (() => {
  const sandbox = {
    module: { exports: {} },
    require: (p) => (p === './util' ? utilMock : (p === './duty-copy' ? dutyCopy : {})),
    console: { error() { errCount++; } },
    wx: { setClipboardData(o) { o.fail && o.fail({ errMsg: 'denied' }); } }
  };
  vm.runInNewContext(SRC, sandbox, { filename: 'week-schedule-copy.js' });
  return sandbox.module.exports;
})();
toasts.length = 0;
check(failMod.copyWeekSchedule({ viewMode: 'duty', dutyDays, week: 8 }) === true
  && errCount === 1 && toasts.some(m => /复制失败/.test(m)), '剪贴板失败 console.error + toast 双通道');

/* ⑤ 变异自证 */
const mutate = (name, patch, label) => {
  const V = Object.assign({}, mod, patch);
  if (V[label] === mod[label]) { bad('变异「' + name + '」锚点没命中'); return; }
  let caught = false;
  try {
    const t = V.buildWeekCopyText({ viewMode: 'duty', onlyMine: true, dutyDays, speechDays: [], status: 'DRAFT', week: 8 });
    caught = !/（草稿）/.test(t) || /张三/.test(t);
  } catch (e) { caught = true; }
  if (caught) ok('变异被抓：' + name); else bad('变异「' + name + '」漏放（假绿）');
};
const noDraft = (() => {
  const s = { module: { exports: {} }, require: (p) => (p === './util' ? utilMock : dutyCopy), console, wx: {} };
  vm.runInNewContext(SRC.replace(" + (draft ? '（草稿）' : '')", ''), s, {});
  return s.module.exports;
})();
mutate('移除草稿标记', { buildWeekCopyText: noDraft.buildWeekCopyText }, 'buildWeekCopyText');
const noMine = (() => {
  const s = { module: { exports: {} }, require: (p) => (p === './util' ? utilMock : dutyCopy), console, wx: {} };
  vm.runInNewContext(SRC.replace('(!onlyMine || x.isMine)', 'true').replace('(onlyMine && !p.isMine)', 'false'), s, {});
  return s.module.exports;
})();
mutate('只看我的失效', { buildWeekCopyText: noMine.buildWeekCopyText }, 'buildWeekCopyText');

if (failed) { console.log('[FAIL] 本周复制门禁未通过：' + failed + ' 项'); process.exit(1); }
console.log('[PASS] 本周复制门禁 静态 + 回放 + 变异自证 全部通过');
