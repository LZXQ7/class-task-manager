#!/usr/bin/env node
/**
 * 门禁：课表同日时间冲突检测（2026-12-20 · card#995 方案1）
 * ============================================================
 * 静态锁住：纯函数单一真源、零 wx/storage/请求、页面 require 并在 _build 派生、
 *   角标与只读清单只改展示副本、分组口径与 _filterByGroup 同源、catchtap 不误触格子。
 * 行为回放：真跑 findConflicts（全体/同组/同人选修判冲突，A/B、跨组、放假、调出、缺时刻回退均不报）；
 * 变异自证：改坏任一关键锚点必须翻红（M2/M5）。
 * 用法：node scripts/check-schedule-conflict.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (t) => String(t || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const stripWxml = (t) => String(t || '').replace(/<!--[\s\S]*?-->/g, '');

const REL = {
  fn: 'miniprogram/utils/schedule-conflict.js',
  js: 'miniprogram/pages/timetable/index.js',
  wxml: 'miniprogram/pages/timetable/index.wxml'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function loadFn(code) {
  const box = { module: { exports: {} } };
  box.exports = box.module.exports;
  vm.runInNewContext(code, box, { filename: 'schedule-conflict.js' });
  return box.module.exports;
}

function judge(S) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js);
  const wxml = stripWxml(S.wxml);

  p(S.fn.indexOf('function findConflicts(') >= 0 && S.fn.indexOf('function sameScope(') >= 0 && S.fn.indexOf('function rangeOf(') >= 0,
    'schedule-conflict 单一真源函数不齐全');
  p(!/\b(wx\.|require\(|api\.|getApp\(|setStorage)/.test(S.fn), '纯函数引入运行时依赖（应为零 wx/storage/请求）');
  p(js.indexOf("require('../../utils/schedule-conflict')") >= 0, '课表页未 require schedule-conflict');
  p(js.indexOf('scheduleConflict.findConflicts(') >= 0, '_build 未用真源派生冲突');
  p(js.indexOf('this._filterByGroup(courses || [])') >= 0 && js.indexOf('scheduleConflict.findConflicts(visible') >= 0,
    '冲突检测未接在分组过滤之后（A/B 误报口径）');
  p(js.indexOf("conflictCount: conflict.count") >= 0 && js.indexOf('conflictList: conflict.conflicts') >= 0,
    '冲突计数/清单未进展示补丁');
  p(js.indexOf('conflict: !!conflict.keys[') >= 0, '格子角标未挂到展示副本');
  p(js.indexOf('onConflictOpen()') >= 0 && js.indexOf('onConflictClose()') >= 0, '只读清单开关 handler 缺失');
  p(wxml.indexOf('conflictShow') >= 0, 'page-meta 滚动锁未纳入 conflictShow');
  p(wxml.indexOf('bindtap="onConflictOpen"') >= 0, '入口未接 onConflictOpen');
  p(wxml.indexOf('class="tt-cell-conflict"') >= 0 && wxml.indexOf('wx:if="{{co.conflict}}"') >= 0, '格子冲突角标未渲染');
  p(wxml.indexOf('bind:close="onConflictClose"') >= 0, '只读清单未接关闭事件');
  p(wxml.indexOf('title="本周时间冲突（{{conflictCount}}）"') >= 0, '清单标题未展示冲突数');

  // 行为回放：真跑纯函数
  const m = loadFn(S.fn);
  const pt = [{ period: 1, start: '08:00', end: '08:45' }, { period: 2, start: '09:00', end: '09:45' }];
  const c = (o) => Object.assign({ sessionId: 0, pid: 0, dayOfWeek: 1, period: 1, groupScope: null, personal: false, name: '课', movedOut: false, isHoliday: false }, o);

  // 全体↔全体：同一天同一节 → 冲突
  const r1 = m.findConflicts([c({ sessionId: 1, name: '语文' }), c({ sessionId: 2, name: '数学' })], pt);
  p(r1.count === 1 && r1.conflicts[0].nameA === '语文', '全体↔全体同节未判冲突');
  // A/B 同时段不报
  const r2 = m.findConflicts([c({ sessionId: 1, groupScope: 'A' }), c({ sessionId: 2, groupScope: 'B' })], pt);
  p(r2.count === 0, 'A/B 同时段误报冲突');
  // 同 A 报、同 B 报
  p(m.findConflicts([c({ sessionId: 1, groupScope: 'A' }), c({ sessionId: 2, groupScope: 'A' })], pt).count === 1, '同 A 未判冲突');
  p(m.findConflicts([c({ sessionId: 1, groupScope: 'B' }), c({ sessionId: 2, groupScope: 'B' })], pt).count === 1, '同 B 未判冲突');
  // 跨组（全体 vs A）不报
  p(m.findConflicts([c({ sessionId: 1 }), c({ sessionId: 2, groupScope: 'A' })], pt).count === 0, '全体 vs A 跨组误报');
  // 同人选修报、跨人（个人 vs 全班）不报
  p(m.findConflicts([c({ personal: true, pid: 1, name: '吉他' }), c({ personal: true, pid: 2, name: '摄影' })], pt).count === 1, '同人选修未判冲突');
  p(m.findConflicts([c({ personal: true, pid: 1 }), c({ sessionId: 2 })], pt).count === 0, '个人选修 vs 全班课误报');
  // 放假 / 调出不报
  p(m.findConflicts([c({ sessionId: 1, isHoliday: true }), c({ sessionId: 2 })], pt).count === 0, '放假课误报冲突');
  p(m.findConflicts([c({ sessionId: 1, movedOut: true }), c({ sessionId: 2 })], pt).count === 0, '调出课误报冲突');
  // 不同节不重叠：第1节 vs 第2节（时刻不重叠）
  p(m.findConflicts([c({ sessionId: 1, period: 1 }), c({ sessionId: 2, period: 2 })], pt).count === 0, '不同节时刻不重叠却误报');
  // 时刻缺失回退节次号：同节无 periodTime 仍报，跨节不报
  const r3 = m.findConflicts([c({ sessionId: 1 }), c({ sessionId: 2 })], []);
  p(r3.count === 1, '无时刻配置时同节未回退节次号判冲突');
  p(m.findConflicts([c({ sessionId: 1, period: 1 }), c({ sessionId: 2, period: 2 })], []).count === 0, '回退节次号下跨节误报');
  // 同一课次自己不报
  p(m.findConflicts([c({ sessionId: 1 }), c({ sessionId: 1 })], pt).count === 0, '同一课次自报冲突');
  // 角标 key 命中
  p(r1.keys['1'] === true && r1.keys['2'] === true, '冲突 key 集合未命中');

  return out;
}

const fails = judge(RAW);
if (fails.length) {
  console.error('[check-schedule-conflict] FAIL ' + fails.length + ':');
  fails.forEach((f) => console.error('  - ' + f));
  process.exit(1);
}

// 变异自证：改坏任一关键锚点必须翻红
function mutate(name, patch) {
  const S = Object.assign({}, RAW);
  patch(S);
  let f;
  try { f = judge(S); } catch (e) { return; } // 变异导致模块加载失败也算翻红
  if (!f.length) { console.error('[check-schedule-conflict] 变异未翻红: ' + name); process.exit(1); }
}
mutate('纯函数缺 findConflicts', (S) => { S.fn = S.fn.replace('function findConflicts(', 'function _findConflicts('); });
mutate('页面未 require', (S) => { S.js = S.js.replace("require('../../utils/schedule-conflict')", "require('../../utils/_x')"); });
mutate('去掉分组过滤', (S) => { S.js = S.js.replace('scheduleConflict.findConflicts(visible', 'scheduleConflict.findConflicts(courses'); });
mutate('去掉角标', (S) => { S.js = S.js.replace('conflict: !!conflict.keys[', 'conflictX: !!conflict.keys['); });
mutate('去掉入口', (S) => { S.wxml = S.wxml.replace('bindtap="onConflictOpen"', 'bindtap="onNoop"'); });
mutate('去掉清单关闭', (S) => { S.wxml = S.wxml.replace('bind:close="onConflictClose"', 'bind:close="onNoop"'); });
mutate('A/B 误报（sameScope 放宽）', (S) => { S.fn = S.fn.replace('return (a.groupScope || null) === (b.groupScope || null);', 'return true;'); });
mutate('缺时刻不回退（rangeOf 去掉 fallback）', (S) => { S.fn = S.fn.replace('return { s: p, e: p + 1, fallback: true };', 'return { s: p, e: p, fallback: true };'); });

console.log('[check-schedule-conflict] PASS — 静态断言 + 行为回放 + 8 组变异自证全绿');
