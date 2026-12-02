#!/usr/bin/env node
/**
 * 门禁：值日详情弹层「复制值日详情」按钮（2026-12-02 需求②）
 *   所有班委（超管 | 学生班委，auth.login 下发 canLeave）点开值日详情后，footer 下方
 *   「复制值日详情」按钮，复制四行纯文本：上课时间 / 任课教师 / 上课班级 / 打扫卫生名单。
 *   2026-12-02 口径修正：原 canSchedule 只含生活委员，漏掉班长/学习委员等班委。
 *
 * 判据覆盖：后端 duty.detail 并行下发 className + 返回字段
 *          + 组件 canCopy 权限口径（canLeave=所有班委）+ footer 观察器纳入 canCopy
 *          + WXML 按钮 wx:if 条件 + JS 文案拼装四行 + 剪贴板调用
 *          + WXSS 独占一行样式。
 * 变异自证：改坏任一处必须翻红。
 * 用法：node scripts/check-duty-copy-detail.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const strip = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '');

const base = {
  dutyFn: read('cloudfunctions/duty/index.js'),
  sheetJs: read('miniprogram/components/duty-sheet/index.js'),
  sheetWxml: read('miniprogram/components/duty-sheet/index.wxml'),
  sheetWxss: read('miniprogram/components/duty-sheet/index.wxss')
};

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };

function judge(s) {
  const out = [];
  const p = (cond, msg) => { if (!cond) out.push(msg); };
  const fn = strip(s.dutyFn);
  const js = strip(s.sheetJs);
  const wxml = s.sheetWxml;
  const css = s.sheetWxss;

  /* 后端：duty.detail 并行首批新增 class 查询 + 返回 className */
  const detail = /detail:\s*\{([\s\S]*?)\n  \},/.exec(fn);
  p(!!detail, 'duty 云函数缺 detail action');
  if (detail) {
    const b = detail[1];
    p(/Promise\.all\(\[/.test(b), 'detail 首批未并行');
    p(/SELECT name FROM `class` WHERE id = \?/.test(b), 'detail 未查班级名');
    p(/clsResult\[0\]\[0\]\.name/.test(b) || /clsResult[\s\S]{0,80}name/.test(b),
      'detail 未从 clsResult 取班级名');
    p(/className,/.test(b), 'detail 返回体未下发 className');
  }

  /* 组件：canCopy 权限口径 */
  p(/canCopy:\s*false/.test(s.sheetJs), '组件 data 缺 canCopy 初值');
  p(/canCopy:\s*!!\(app && app\.canLeave && app\.canLeave\(\)\)/.test(s.sheetJs),
    'canCopy 未用 app.canLeave（所有班委口径：超管 | 学生班委）');
  p(/'canAct, canCopy, adjusting, detail'/.test(s.sheetJs), 'footer 观察器未纳入 canCopy');
  p(/canAct \|\| canCopy \|\| adjusting/.test(s.sheetJs), 'footer need 未纳入 canCopy（普通值日无操作栏会藏掉复制按钮）');

  /* JS：文案拼装四行 + 剪贴板 */
  const copyFn = /onCopyDetail\(\)\s*\{([\s\S]*?)\n    \},/.exec(s.sheetJs);
  p(!!copyFn, '组件缺 onCopyDetail 方法');
  if (copyFn) {
    const c = copyFn[1];
    p(/this\.data\.canCopy/.test(c), 'onCopyDetail 未校验 canCopy');
    p(/上课时间：/.test(c) && /任课教师：/.test(c) && /上课班级：/.test(c) && /打扫卫生：/.test(c),
      '复制文案缺四行字段');
    p(/d\.className/.test(c), '复制文案班级名未用后端下发 className');
    p(/duty\.teacher/.test(c), '复制文案未用任课教师字段');
    p(/duty\.whenText/.test(c), '复制文案未用节次 whenText');
    p(/push\(duty\.name\)/.test(c) && /d\.peers \|\| \[\]/.test(c), '打扫卫生名单未含本人+同伴');
    p(/Number\(p\[1\]\) \+ '\.' \+ Number\(p\[2\]\)/.test(c), '日期未转 M.D 格式');
    p(/wx\.setClipboardData/.test(c), 'onCopyDetail 未调用剪贴板');
  }

  /* WXML：按钮条件 */
  p(/bindtap="onCopyDetail"/.test(wxml), 'WXML 缺复制按钮绑定');
  p(/canCopy && !adjusting && detail/.test(wxml), '复制按钮 wx:if 条件不全（调整中不应显示）');

  /* WXSS：独占一行 */
  p(/\.ds-btn\.copy\s*\{[^}]*flex-basis:\s*100%/.test(css), '复制按钮未设 flex-basis:100% 独占一行');
  p(/\.ds-foot\s*\{[^}]*flex-wrap:\s*wrap/.test(css), 'footer 未开 flex-wrap，复制按钮无法换行');

  return out;
}

const errors = judge(base);
if (errors.length) {
  bad('基线校验未通过：');
  errors.forEach((e) => console.log('    - ' + e));
} else {
  ok('基线全通过（' + 17 + ' 项判据）');
}

/* 变异自证：改坏任一处必须翻红 */
const MUT = [
  // ⚠️ 锚点必须带上下文：文件里 home action 也有一模一样的 `className,` 与 class 查询，
  //    短锚点会命中 home 而非 detail，导致变异没改到被判据检查的那段 → 假绿。
  { name: '后端不下发 className', file: 'dutyFn', from: '        reassign,\n        className,\n        duty: {', to: '        reassign,\n        duty: {' },
  { name: '后端不查班级名', file: 'dutyFn', from: "        pool.query('SELECT name FROM `class` WHERE id = ?', [classId])\n      ]);", to: '        Promise.resolve([[]])\n      ]);' },
  { name: 'canCopy 退回 canSchedule（漏掉班长/学习委员等班委）', file: 'sheetJs', from: 'canCopy: !!(app && app.canLeave && app.canLeave()),', to: 'canCopy: !!(app && app.canSchedule && app.canSchedule()),' },
  { name: 'canCopy 改成 isAdmin（误含教职工辅导员）', file: 'sheetJs', from: 'canCopy: !!(app && app.canLeave && app.canLeave()),', to: 'canCopy: !!(app && app.isAdmin && app.isAdmin()),' },
  { name: 'canCopy 改成 isSuper', file: 'sheetJs', from: 'canCopy: !!(app && app.canLeave && app.canLeave()),', to: 'canCopy: isSuper,' },
  { name: 'footer 观察器去掉 canCopy', file: 'sheetJs', from: "'canAct, canCopy, adjusting, detail'", to: "'canAct, adjusting, detail'" },
  { name: '文案去掉班级名', file: 'sheetJs', from: "'上课班级：' + (d.className || '本班')", to: "'上课班级：本班'" },
  { name: '名单去掉同伴', file: 'sheetJs', from: '(d.peers || []).forEach((x) => push(x.name));', to: '/* no peers */' },
  { name: '按钮去掉权限判断', file: 'sheetWxml', from: 'canCopy && !adjusting && detail', to: 'detail' },
  { name: '按钮改绑错误事件', file: 'sheetWxml', from: 'bindtap="onCopyDetail"', to: 'bindtap="onNothing"' },
  { name: '复制按钮不独占行', file: 'sheetWxss', from: '.ds-btn.copy { flex-basis: 100%;', to: '.ds-btn.copy { flex-basis: auto;' }
];

MUT.forEach((mu) => {
  const next = Object.assign({}, base);
  next[mu.file] = base[mu.file].replace(mu.from, mu.to);
  if (next[mu.file] === base[mu.file]) { bad('变异「' + mu.name + '」锚点没命中'); return; }
  const errs = judge(next);
  if (errs.length) ok('变异被抓：' + mu.name);
  else bad('变异「' + mu.name + '」没被抓（门禁假绿）');
});

console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 全部通过（' + (MUT.length + 1) + ' 项，含 ' + MUT.length + ' 组变异自证）'));
process.exit(failed ? 1 : 0);
