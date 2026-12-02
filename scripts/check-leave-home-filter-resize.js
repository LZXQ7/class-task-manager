#!/usr/bin/env node
/**
 * 门禁：首页「本班请假」弹层切换类型筛选时的**高度过渡**（2026-12-02 用户反馈）
 * ============================================================
 * 症状：点「全部 → 公假」等筛选时，弹层高度**直接**变低/变高到位，没有补间。
 *
 * 根因：bottom-sheet 的高度过渡机制是现成的（resizeAnim + resizeScroll，
 *       见 check-sheet-resize-anim.js），但 home 的请假弹层三处都没接：
 *       ① 标签没开 resizeAnim；② 标签没 id（拿不到实例）；
 *       ③ _applyLeaveHomeType() 的 setData 回调没调 resizeScroll()。
 *       roster 的请假弹层三样齐全，所以那边筛选有过渡、home 没有。
 *
 * 本门禁钉住这三点 + 一条顺序性质（resizeScroll 必须在 setData 之后），
 * 并做 5 组变异自证（去掉任一环都能判死）。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const wxml = read('miniprogram/pages/home/index.wxml');
const js = read('miniprogram/pages/home/index.js');

/**
 * 只在指定方法体内做替换（v1.0.9.21 探针漂移修复）：
 * resizeScroll 与 selectComponent 现在在 _setLeaveHomeClass / 辅导员入口也有同款语句，
 * 全局 replace 只命中第一处 ⇒ 变异打偏、判据假绿。判据本身不变，只把探针钉死在目标方法里。
 */
function replaceInMethod(src, method, from, to) {
  const re = new RegExp('(  ' + method + '\\(\\)\\s*\\{[\\s\\S]*?\\n  \\},)');
  const m = re.exec(src);
  if (!m || m[1].indexOf(from) < 0) return src;
  return src.slice(0, m.index) + m[1].replace(from, to) + src.slice(m.index + m[1].length);
}

/** 判据副本：输入 (wxml, js) → 8 位布尔；主判据与变异自证共用，避免两套判据漂移 */
function judge(W, J) {
  const tags = W.match(/<bottom-sheet[^>]*>/g) || [];
  const ls = tags.filter((s) => /show="\{\{leaveHomeShow\}\}"/.test(s));
  const tag = ls[0] || '';
  const r = {};
  r.sheetUnique = ls.length === 1;
  r.hasId = /id="leaveHomeSheet"/.test(tag);
  r.hasAnim = /resizeAnim="\{\{true\}\}"/.test(tag);

  const af = /_applyLeaveHomeType\(\)\s*\{([\s\S]*?)\n  \},/.exec(J);
  const body = af ? af[1] : '';
  const cb = /\}, \(\) => \{([\s\S]*?)\n    \}\);/.exec(body);
  const cbBody = cb ? cb[1] : '';
  r.hasFn = !!af;
  r.hasCb = !!cb;
  r.callsResize = /resizeScroll\(\)/.test(cbBody);
  r.rightInstance = /selectComponent\('#leaveHomeSheet'\)/.test(body);
  const si = body.indexOf('this.setData(');
  const ri = body.indexOf('resizeScroll');
  r.afterSetData = si >= 0 && ri > si;
  return r;
}

const R = judge(wxml, js);
let bad = 0;
const chk = (c, m) => { if (!c) { bad++; console.log('  [FAIL] ' + m); } else console.log('  [OK]   ' + m); };

console.log('── ① 弹层声明：id + resizeAnim 双开');
chk(R.sheetUnique, '能唯一定位首页请假弹层标签（实际匹配数由 judge 判定）');
chk(R.hasId, '请假弹层带 id="leaveHomeSheet"（页面要用 selectComponent 拿实例）');
chk(R.hasAnim, '请假弹层开 resizeAnim="{{true}}"（内容高度变化才播过渡）');

console.log('── ② 筛选回调：setData 回调里调 resizeScroll');
chk(R.hasFn, '能定位 _applyLeaveHomeType');
chk(R.hasCb, 'setData 带第二参数回调（内容重排后才量高度）');
chk(R.callsResize, '回调里调用 resizeScroll()（触发面板高度补间）');
chk(R.rightInstance, "用 selectComponent('#leaveHomeSheet') 拿实例（选对弹层）");
chk(R.afterSetData, 'resizeScroll 在 setData 之后调用（不能量到旧内容高度）');

console.log('── ③ 变异自证（去掉任一环必须判死）');
const muts = [
  {
    name: 'M1 去掉 id ⇒ 拿不到实例',
    run: () => judge(wxml.replace('id="leaveHomeSheet" ', ''), js),
    key: 'hasId'
  },
  {
    name: 'M2 去掉 resizeAnim ⇒ 面板不补间',
    run: () => judge(wxml.replace(' resizeAnim="{{true}}"', ''), js),
    key: 'hasAnim'
  },
  {
    name: 'M3 去掉回调里的 resizeScroll ⇒ 无触发',
    run: () => judge(wxml, replaceInMethod(js, '_applyLeaveHomeType', 'if (sheet && sheet.resizeScroll) sheet.resizeScroll();', '')),
    key: 'callsResize'
  },
  {
    name: 'M4 selectComponent 选错弹层 ⇒ 拿到 null',
    run: () => judge(wxml, replaceInMethod(js, '_applyLeaveHomeType', "selectComponent('#leaveHomeSheet')", "selectComponent('#wrongSheet')")),
    key: 'rightInstance'
  },
  {
    name: 'M5 resizeScroll 挪到 setData 之前 ⇒ 量到旧高度',
    run: () => judge(wxml, js.replace('    this.setData({\n      leaveHomeListA:',
      "    if (sheet && sheet.resizeScroll) sheet.resizeScroll();\n    this.setData({\n      leaveHomeListA:")),
    key: 'afterSetData'
  }
];
muts.forEach((m) => {
  const badR = m.run();
  chk(badR[m.key] === false, '自证：' + m.name + ' ⇒ 判据 ' + m.key + ' 翻红');
});

console.log('');
if (bad) { console.log('[FAIL] ' + bad + ' 项未通过'); process.exit(1); }
console.log('[PASS] 首页请假筛选高度过渡接线体检通过（8 判据 + 5 组变异）');
