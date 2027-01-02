#!/usr/bin/env node
/**
 * 门禁：排班选人弹层「输入关键词 → filterPicker → pickMember 成功提交」整条链路（v1.0.9.68 · 双页同源）
 * ============================================================
 * 守两类静默失效根因（M1 双实现漂移 + M3 静默失败）：
 *   ① 拼音：filterPicker 曾退回 x.name.indexOf(kw)，输入 syl 时下拉列出高亮「示例成员01」，
 *      但 filterPicker 把 list 清空 → pickMember 查无 id 静默 return（submitted=null）。
 *   ② sub（课次/分组/负载提示）：name-autocomplete._hit 按 sub 命中并高亮，
 *      但 filterPicker 忽略 sub → 搜「周二」「B 组」时同样列出高亮却点选无反应；
 *      且 SWAP 下 x.seq 为 undefined，String(x.seq)="undefined" 致输入 "u" 误命中全量。
 * 本门禁 vm 真加载 schedule-board-core.js 回放「输入→过滤→点选提交/拦截」，
 * 断言 manual/speech 双页同源，末尾变异自证（改坏必翻红，M2 假绿防线）。断言只增不减。
 * 用法：node scripts/check-picker-pinyin.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const CORE_FILE = 'miniprogram/pkg-manage/utils/schedule-board-core.js';
const CORE_SRC = fs.readFileSync(path.join(ROOT, CORE_FILE), 'utf8');
const MANUAL = fs.readFileSync(path.join(ROOT, 'miniprogram/pkg-manage/manual/index.js'), 'utf8');
const SPEECH = fs.readFileSync(path.join(ROOT, 'miniprogram/pkg-manage/speech/index.js'), 'utf8');
const MS = require(path.join(ROOT, 'miniprogram/utils/member-search.js'));

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const check = (c, m) => (c ? ok(m) : bad(m));

function loadCore(src) {
  const toasts = [];
  const box = {
    module: { exports: {} }, exports: {}, console,
    Object, String, Array, Number, Set,
    require: (id) => {
      if (String(id).indexOf('member-search') >= 0) return MS;
      if (String(id).indexOf('schedule-gaps') >= 0) {
        return {
          loadHints: () => ({}), hintSub: (s) => s, sortByLoad: (a) => a,
          deriveSwapQuickView: (c, k) => ({ tabs: [], dayKey: String(k || 'ALL'), list: Array.isArray(c) ? c.slice() : [] })
        };
      }
      return { toast: (m) => toasts.push(m) };
    }
  };
  vm.runInNewContext(src, box, { filename: 'schedule-board-core.js' });
  const api = box.module.exports;
  api.__toasts = toasts;
  return api;
}

const DEFAULT_ALL = [
  { id: 1, name: '示例成员01', seq: 1, disabled: false },
  { id: 2, name: '张三', seq: 2, disabled: false },
  { id: 3, name: '李亮', seq: 3, disabled: false }
];
// SWAP 模式：x.seq 为 undefined，sub = x.where（课次分组提示）
const SWAP_ALL = [
  { id: 1, name: '示例成员01', sub: '周二 第3节', disabled: false },
  { id: 2, name: '张三', sub: '周四 第1节', disabled: false }
];
// ADD/REASSIGN 模式：sub = 序号 + 分组 + 负载软提示
const HINT_ALL = [
  { id: 1, name: '示例成员01', seq: 1, sub: '1 号 · B 组 · 负载 2', disabled: false },
  { id: 2, name: '张三', seq: 2, sub: '2 号 · A 组 · 负载 1', disabled: false }
];

/** 真跑回放：输入关键词 → filterPicker → pickMember 提交/拦截 */
function replay(core, kw, pickerAll, mode) {
  const page = {
    data: { kw: kw, list: [], submitting: false, pickerMode: mode || 'ADD' },
    pickerAll: pickerAll || DEFAULT_ALL,
    setData(patch) { Object.assign(this.data, patch); }
  };
  core.__toasts.length = 0;
  try {
    core.filterPicker(page);
  } catch (_) {
    return { hit: 0, first: '', submitted: null, expected: null, toast: '', threw: true };
  }
  const list = page.data.list || [];
  let submitted = null;
  if (list.length) {
    const id = list[0].id;
    try {
      core.pickMember(page, { currentTarget: { dataset: { id } } }, (x) => { submitted = x; });
    } catch (_) { submitted = null; }
  }
  return {
    hit: list.length, first: list.length ? list[0].name : '',
    submitted, expected: list.length ? list[0].id : null, toast: core.__toasts[0] || ''
  };
}

/** 竞态回放：过滤态 list 为空（失配）时点选，仍必须从全量 pickerAll 提交 */
function replayRace(core) {
  const page = {
    data: { kw: '周二', list: [], submitting: false, pickerMode: 'SWAP' },
    pickerAll: [{ id: 9, name: '示例成员01', sub: '周二 第3节', disabled: false }],
    setData(patch) { Object.assign(this.data, patch); }
  };
  let submitted = null;
  try {
    core.pickMember(page, { currentTarget: { dataset: { id: 9 } } }, (x) => { submitted = x; });
  } catch (_) { submitted = null; }
  return submitted;
}

console.log('===== check-picker-pinyin：选人弹层关键词命中 → 点选提交链路（双页同源） =====');

console.log('── ① 源码契约');
check(/memberSearch\.matchName\(x\.name, kw\)/.test(CORE_SRC),
  'filterPicker 复用 member-search.matchName（与 name-autocomplete 同源）');
check(/x\.seq\s*!=\s*null\s*&&\s*String\(x\.seq\)\.indexOf\(kw\)\s*===\s*0/.test(CORE_SRC),
  '序号前缀带 x.seq != null 守卫（防 SWAP 下 "u" 误中 undefined）');
check(/String\(x\.sub\s*\|\|\s*''\)\.toLowerCase\(\)\.indexOf\(kw\.toLowerCase\(\)\)\s*>=\s*0/.test(CORE_SRC),
  'filterPicker 与 name-autocomplete._hit 同源：sub 大小写不敏感包含命中');
check(/page\.pickerAll\s*\|\|\s*page\.data\.list/.test(CORE_SRC),
  'pickMember 优先查全量 pickerAll（过滤失配/竞态不致静默 return）');
check(/sub: x\.where/.test(CORE_SRC) && /page\.pickerAll = withSub/.test(CORE_SRC),
  'openPicker 两分支（SWAP=x.where / ADD·REASSIGN=withSub）全量候选落入同源 sub');
check(!/x\.name\.indexOf\(kw\)\s*>=\s*0/.test(CORE_SRC),
  'filterPicker 零残留旧式 name.indexOf(kw)（拼音静默失效根因）');
check(/onPickerKw[\s\S]{0,80}board\.filterPicker/.test(MANUAL) &&
  /onPickMember[\s\S]{0,80}board\.pickMember/.test(MANUAL), 'manual 页 onPickerKw/onPickMember 走 board 单一真源');
check(/onPickerKw[\s\S]{0,80}board\.filterPicker/.test(SPEECH) &&
  /onPickMember[\s\S]{0,80}board\.pickMember/.test(SPEECH), 'speech 页 onPickerKw/onPickMember 走 board 单一真源（双页同源）');

console.log('── ② 行为回放（vm 真加载 core）');
const core = loadCore(CORE_SRC);
const cases = [
  ['syl', '示例成员01', '拼音首字母（含多音字 艾 a/y）命中并提交'],
  ['ll', '李亮', '普通单音字拼音命中并提交'],
  ['张', '张三', '中文姓名命中零回归'],
  ['2', '张三', '序号前缀命中零回归']
];
cases.forEach(([kw, name, label]) => {
  const r = replay(core, kw);
  check(r.hit > 0 && r.first === name && r.submitted === r.expected && r.submitted !== null,
    '输入 ' + kw + ' → ' + label + '（命中=' + r.hit + ' 提交=' + r.submitted + '）');
});
const empty = replay(core, 'zzzznotexist');
check(empty.hit === 0 && empty.submitted === null, '无匹配词 list 为空、点选不提交（无误提交）');

// 新增：sub（课次/分组/负载）同源回放
const sw = replay(core, '周二', SWAP_ALL, 'SWAP');
check(sw.hit > 0 && sw.first === '示例成员01' && sw.submitted === 1,
  'SWAP 搜「周二」按课次 sub 命中并提交（命中=' + sw.hit + ' 提交=' + sw.submitted + '）');
const su = replay(core, 'u', SWAP_ALL, 'SWAP');
check(su.hit === 0 && su.submitted === null, 'SWAP 搜「u」因 seq!=null 守卫不再误中 undefined（命中=' + su.hit + '）');
const as = replay(core, 'b 组', HINT_ALL, 'ADD');
check(as.hit > 0 && as.first === '示例成员01' && as.submitted === 1,
  'ADD 搜「b 组」按分组 sub 命中并提交（命中=' + as.hit + ' 提交=' + as.submitted + '）');
const rs = replay(core, '负载', HINT_ALL, 'REASSIGN');
check(rs.hit > 0 && rs.submitted === 1, 'REASSIGN 搜负载软提示命中并提交');
const disAll = [{ id: 1, name: '示例成员01', seq: 1, sub: 'B 组', disabled: true, badge: '已在此课次' }];
const dis = replay(core, '宋', disAll, 'SWAP');
check(dis.hit > 0 && dis.submitted === null && /已在此课次/.test(dis.toast),
  'disabled 项仍拦且不提交、弹出 badge 提示（toast=' + dis.toast + '）');
check(replayRace(core) === 9, '竞态：过滤态 list 为空仍从全量 pickerAll 提交（杜绝静默失效）');

console.log('── ③ 变异自证');
function mutate(from, to, label, judge) {
  const cnt = CORE_SRC.split(from).length - 1;
  if (cnt !== 1) { bad('变异锚点非唯一(' + cnt + ') → ' + label); return; }
  const c = loadCore(CORE_SRC.replace(from, to));
  check(judge(c), '变异被抓 → ' + label);
}
const sylFail = (c) => {
  const r = replay(c, 'syl');
  return !(r.hit > 0 && r.first === '示例成员01' && r.submitted !== null);
};
mutate(
  "memberSearch.matchName(x.name, kw) ||\n    (x.seq != null && String(x.seq).indexOf(kw) === 0) ||\n    String(x.sub || '').toLowerCase().indexOf(kw.toLowerCase()) >= 0",
  'x.name.indexOf(kw) >= 0',
  'filterPicker 退回纯中文 indexOf → 拼音 syl 命中失效、点选静默', sylFail);
mutate("const memberSearch = require('../../utils/member-search');", '',
  '摘掉 member-search 真源引用 → 拼音链路失效', sylFail);
mutate("(x.seq != null && String(x.seq).indexOf(kw) === 0) ||\n    String(x.sub || '').toLowerCase().indexOf(kw.toLowerCase()) >= 0",
  "(x.seq != null && String(x.seq).indexOf(kw) === 0)",
  '删掉 sub 同源匹配 → SWAP 搜「周二」列出高亮却点选静默',
  (c) => { const r = replay(c, '周二', SWAP_ALL, 'SWAP'); return !(r.hit > 0 && r.submitted !== null); });
mutate('x.seq != null && String(x.seq).indexOf(kw) === 0', 'String(x.seq).indexOf(kw) === 0',
  '删掉 seq 空守卫 → SWAP 搜「u」误中 undefined',
  (c) => { const r = replay(c, 'u', SWAP_ALL, 'SWAP'); return !(r.hit === 0 && r.submitted === null); });
mutate('(page.pickerAll || page.data.list || [])', '(page.data.list || [])',
  'pickMember 退回过滤态 list → 竞态下点选静默失效',
  (c) => replayRace(c) === null);

console.log(failed === 0
  ? '\nOK · 选人弹层关键词命中 → 点选提交链路（sub 同源 + 双页同源 + 5 组变异自证）门禁全部通过'
  : '\nFAIL · 选人弹层链路门禁 ' + failed + ' 项未通过');
process.exit(failed === 0 ? 0 : 1);
