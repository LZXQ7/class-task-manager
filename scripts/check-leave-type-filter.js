#!/usr/bin/env node
/**
 * 门禁：本班请假弹层显示类型 + 类型筛选（2026-12-02 需求①）
 * 判据覆盖：后端 leaveBoard 已下发 reason/reasonNote（数据源）
 *   + 前端四类白名单与老记录 OTHER 兜底 + 行内类型胶囊 + 弹层顶部筛选
 *   + 筛选只作用于展示列表（leaveHomeRaw 全列不动，课堂情况口径不受影响）
 *   + 班委 / 辅导员两个入口都能用；切换弹层重置为 ALL。
 * 自带运行时回放（直接 eval 源码函数）+ 变异自证。
 * 用法：node scripts/check-leave-type-filter.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const SRC = {
  adjust: read('cloudfunctions/adjust/index.js'),
  js: read('miniprogram/pages/home/index.js'),
  wxml: read('miniprogram/pages/home/index.wxml'),
  wxss: read('miniprogram/pages/home/index.wxss')
};

function methodBody(src, sig) {
  const i = src.indexOf(sig);
  if (i < 0) return '';
  const rest = src.slice(i + sig.length);
  const end = rest.search(/\n  [\w$]+\([^)]*\) \{/);
  return end < 0 ? rest : rest.slice(0, end);
}

/** 把源码里的类型常量与纯函数原样取出来跑，避免只做文本扫描的假绿 */
function evalHelpers(js) {
  const from = js.indexOf('const LEAVE_TYPE_FILTERS = [');
  const toMark = '\nfunction decorateLeaveType(x) {';
  const to = js.indexOf(toMark, from);
  if (from < 0 || to < 0) return null;
  const end = js.indexOf('\n}', to) + 2;
  const src = js.slice(from, end);
  return new Function(src + '\nreturn { LEAVE_TYPE_FILTERS, LEAVE_TYPE_TEXT, leaveTypeKey, decorateLeaveType };')();
}

function audit(S) {
  const bad = [];
  const need = (n, c) => { if (!c) bad.push(n); };
  const js = S.js;

  /* 后端：leaveBoard 已下发 reason（reason_note 不下发，OTHER 胶囊只显示「其他」） */
  const bi = S.adjust.indexOf('  leaveBoard: {');
  const brest = bi < 0 ? '' : S.adjust.slice(bi + '  leaveBoard: {'.length);
  const bend = brest.search(/\n  [A-Za-z_$][\w$]*: \{/);
  const board = bend < 0 ? brest : brest.slice(0, bend);
  need('boardReason', /l\.reason,/.test(board) && /reason: r\.reason \|\| ''/.test(board));

  /* 前端：白名单 + 老记录兜底 */
  const H = evalHelpers(js);
  need('helpers', !!H);
  if (H) {
    need('typeText', ['PUBLIC: \'公假\'', 'SICK: \'病假\'', 'PERSONAL: \'事假\'', 'OTHER: \'其他\'']
      .every(t => H.LEAVE_TYPE_TEXT[ t.split(': ')[0].replace(/'/g, '') ] === t.split(': ')[1].replace(/'/g, '')));
    need('filterAll', H.LEAVE_TYPE_FILTERS[0] && H.LEAVE_TYPE_FILTERS[0].key === 'ALL');
    need('filterFour', ['PUBLIC', 'SICK', 'PERSONAL', 'OTHER'].every(k => H.LEAVE_TYPE_FILTERS.some(x => x.key === k)));
    need('fallbackOther', H.leaveTypeKey('') === 'OTHER' && H.leaveTypeKey('WEIRD') === 'OTHER');
    const d = H.decorateLeaveType({ reason: 'PUBLIC' });
    need('decorate', d.reasonKey === 'PUBLIC' && d.reasonText === '公假' && d.reasonClass === 'lv-reason-PUBLIC');
    const old = H.decorateLeaveType({ reason: '', reasonNote: '家中有事' });
    need('oldNoteShown', old.reasonKey === 'OTHER' && /家中有事/.test(old.reasonText));
  }

  /* 展示：列表带类型、弹层带筛选、两个入口重置、辅导员同源 */
  need('decorateRows', /list\.map\(markOver\)\.map\(decorateLeaveType\)/.test(js));
  need('rawIntact', /leaveHomeRaw:\s*rows\s*[,}]/.test(js));
  need('dataType', /leaveHomeType:\s*'ALL'/.test(js) && /leaveHomeTypeFilters:\s*LEAVE_TYPE_FILTERS/.test(js));
  const apply = methodBody(js, '  _applyLeaveHomeType() {');
  need('applyFromRaw', /this\.data\.leaveHomeRaw \|\| \[\]/.test(apply));
  need('applyAll', /key === 'ALL' \? rows : rows\.filter\(\(x\) => x\.reasonKey === key\)/.test(apply));
  need('applyGroups', /groupTag === 'A'/.test(apply) && /groupTag === 'B'/.test(apply));
  const filter = methodBody(js, '  onLeaveHomeTypeFilter(e) {');
  need('filterGuard', /dataset\.key/.test(filter) && /LEAVE_TYPE_FILTERS\.some/.test(filter));
  need('resetBoth', (js.match(/leaveHomeType: 'ALL'/g) || []).length >= 3);
  need('counselorRaw', /leaveHomeRaw: rows,[\s\S]{0,200}rows\.filter\(x => x\.groupTag === 'A'\)/.test(js));

  /* WXML / WXSS */
  need('wxmlFilterBar', /wx:for="\{\{leaveHomeTypeFilters\}\}"/.test(S.wxml) && /bindtap="onLeaveHomeTypeFilter"/.test(S.wxml));
  need('wxmlPill', (S.wxml.match(/class="lv-reason \{\{item\.reasonClass\}\}"/g) || []).length === 2);
  need('wxmlEmpty', /leaveHomeType === 'ALL' \? '今天没有人请假' : '今天没有该类型请假'/.test(S.wxml));
  need('wxssFilter', /\.lv-filters\s*\{[^}]*flex-wrap:\s*wrap/.test(S.wxss) && /\.lv-filter\.on\s*\{/.test(S.wxss));
  need('wxssPill', /\.lv-reason\s*\{[^}]*border-radius/.test(S.wxss) && /\.lv-reason-PUBLIC\s*\{/.test(S.wxss) && /\.lv-reason-SICK\s*\{/.test(S.wxss) && /\.lv-reason-PERSONAL\s*\{/.test(S.wxss));
  return bad;
}

const problems = audit(SRC);
if (!problems.length) {
  console.log('  ✓ 请假类型门禁：四类标签 / 老记录兜底 / 筛选 / 双入口 / 样式 全部在位');
} else {
  console.log('  ✗ 请假类型门禁未通过（' + problems.length + ' 项）：');
  problems.forEach(p => console.log('    · ' + p));
}

console.log('\n── 变异自证（改坏一处必须翻红）');
let pass = 0, fail = 0;
function chk(c, n) { if (c) { pass++; console.log('  ✓ 抓到 → ' + n); } else { fail++; console.log('  ✗ 漏放 → ' + n); } }
const M = [
  ['后端 leaveBoard 不再下发 reason', s => ({ ...s, adjust: s.adjust.replace('l.start_time, l.end_time, l.periods, l.leave_image, l.reason,', 'l.start_time, l.end_time, l.periods, l.leave_image,') }), 'boardReason'],
  ['类型白名单漏掉事假', s => ({ ...s, js: s.js.replace("PERSONAL: '事假', ", '') }), 'typeText'],
  ['老记录不再归其他', s => ({ ...s, js: s.js.replace("return Object.prototype.hasOwnProperty.call(LEAVE_TYPE_TEXT, k) ? k : 'OTHER';", 'return k;') }), 'fallbackOther'],
  ['名单行不带类型字段', s => ({ ...s, js: s.js.replace('list.map(markOver).map(decorateLeaveType)', 'list.map(markOver)') }), 'decorateRows'],
  ['筛选拿课堂情况全列当源', s => ({ ...s, js: s.js.replace('this.data.leaveHomeRaw || []', 'this.data.leaveHomeNowList || []') }), 'applyFromRaw'],
  ['筛选丢掉 A/B 分组', s => ({ ...s, js: s.js.replace("leaveHomeListA: hit.filter((x) => x.groupTag === 'A'),", "leaveHomeListA: hit,") }), 'applyGroups'],
  ['WXML 去掉类型胶囊', s => ({ ...s, wxml: s.wxml.split('class="lv-reason {{item.reasonClass}}"').join('class="lv-no-reason"') }), 'wxmlPill'],
  ['筛选按钮不接事件', s => ({ ...s, wxml: s.wxml.replace('bindtap="onLeaveHomeTypeFilter"', '') }), 'wxmlFilterBar'],
  ['样式删掉类型配色', s => ({ ...s, wxss: s.wxss.replace('.lv-reason-PUBLIC { color: var(--success); background: var(--success-bg); }', '') }), 'wxssPill']
];
M.forEach(([name, patch, expect]) => chk(audit(patch(SRC)).some(e => e === expect), name));

console.log('\n通过=' + pass + ' 失败=' + (fail + problems.length));
process.exit(problems.length || fail ? 1 : 0);
