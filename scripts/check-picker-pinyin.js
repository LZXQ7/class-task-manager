#!/usr/bin/env node
/**
 * 门禁：排班选人弹层拼音命中 → 点选提交整条链路（v1.0.9.67 · 双页同源）
 * ============================================================
 * 守 P0 静默失效根因：filterPicker 曾退回 x.name.indexOf(kw)，输入拼音 syl 时把 list 清空，
 * 点高亮项 → pickMember 在空 list 查无 id → 静默 return（submitted=null）。
 * 本门禁用 vm 真加载 schedule-board-core.js，回放「输入拼音首字母 → filterPicker → pickMember 成功提交」，
 * 并断言 manual/speech 双页同源调用，末尾变异自证（改坏必翻红，M2 假绿防线）。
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
  const box = {
    module: { exports: {} }, exports: {}, console,
    Object, String, Array, Number, Set,
    require: (id) => {
      if (String(id).indexOf('member-search') >= 0) return MS;
      if (String(id).indexOf('schedule-gaps') >= 0) {
        return { loadHints: () => ({}), hintSub: (s) => s, sortByLoad: (a) => a };
      }
      return { toast: () => {} };
    }
  };
  vm.runInNewContext(src, box, { filename: 'schedule-board-core.js' });
  return box.module.exports;
}

/** 真跑回放：输入拼音 → filterPicker → pickMember 提交 */
function replay(core, kw) {
  const page = {
    data: { kw: kw, list: [], submitting: false, pickerMode: 'ADD' },
    pickerAll: [
      { id: 1, name: '示例成员01', seq: 1, disabled: false },
      { id: 2, name: '张三', seq: 2, disabled: false },
      { id: 3, name: '李亮', seq: 3, disabled: false }
    ],
    setData(patch) { Object.assign(this.data, patch); }
  };
  try {
    core.filterPicker(page);
  } catch (_) {
    return { hit: 0, first: '', submitted: null, expected: null, threw: true };
  }
  const list = page.data.list || [];
  let submitted = null;
  if (list.length) {
    const id = list[0].id;
    try {
      core.pickMember(page, { currentTarget: { dataset: { id } } }, (x) => { submitted = x; });
    } catch (_) { submitted = null; }
  }
  return { hit: list.length, first: list.length ? list[0].name : '', submitted, expected: list.length ? list[0].id : null };
}

console.log('===== check-picker-pinyin：选人弹层拼音命中 → 点选提交链路 =====');

console.log('── ① 源码契约');
check(/memberSearch\.matchName\(x\.name, kw\)/.test(CORE_SRC),
  'filterPicker 复用 member-search.matchName（与 name-autocomplete 同源）');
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

console.log('── ③ 变异自证');
function mutate(coreSrc, from, to, label) {
  const cnt = coreSrc.split(from).length - 1;
  if (cnt !== 1) { bad('变异锚点非唯一(' + cnt + ') → ' + label); return; }
  const m = coreSrc.replace(from, to);
  const c = loadCore(m);
  const r = replay(c, 'syl');
  check(!(r.hit > 0 && r.first === '示例成员01' && r.submitted !== null),
    '变异被抓 → ' + label + '（命中=' + r.hit + ' 提交=' + r.submitted + '）');
}
mutate(CORE_SRC, 'memberSearch.matchName(x.name, kw) || String(x.seq).indexOf(kw) === 0',
  'x.name.indexOf(kw) >= 0 || String(x.seq).indexOf(kw) === 0',
  'filterPicker 退回纯中文 indexOf → 拼音 syl 命中失效、点选静默');
mutate(CORE_SRC, 'const memberSearch = require(\'../../utils/member-search\');', '',
  '摘掉 member-search 真源引用 → 拼音链路失效');

console.log(failed === 0
  ? '\nOK · 选人弹层拼音命中 → 点选提交链路（双页同源 + 变异自证）门禁全部通过'
  : '\nFAIL · 选人弹层链路门禁 ' + failed + ' 项未通过');
process.exit(failed === 0 ? 0 : 1);
