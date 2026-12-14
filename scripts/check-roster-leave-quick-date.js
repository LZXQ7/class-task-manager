#!/usr/bin/env node
/**
 * 门禁：名册代登快捷日期单一真源（2026-12-13，移植 0843 未被 1.0.9.40 覆盖的交互）
 * ============================================================
 * 守四件事：
 *   ① date-quick 纯函数真跑：本地时区跨月三胶囊、顺延对齐、无原生调用与 storage；
 *   ② pkg-manage/roster 开弹层现算 quickDates（不落 storage），渲染今/明/后三胶囊；
 *   ③ 真方法体回放 onQuickLeaveDate（起止同日）与 onLeaveDate（开始晚于结束顺延，
 *      手选结束不回改开始）；
 *   ④ 提交端 `leaveEnd < leaveStart` 守卫仍在（最后防线）。
 * ⚠️ 本门禁只覆盖 roster + date-quick，不碰 pages/leave（1.0.9.40 内联版已拍板冻结）。
 * 末尾带变异自证：改坏任一契约必须各自翻红（M2 假绿防线）。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

let bad = 0;
const ok = (m) => console.log('PASS  ' + m);
const fail = (m) => { bad++; console.log('FAIL  ' + m); };
function expect(cond, label, problems) { if (!cond) problems.push(label); }

function loadUtil(src) {
  const sandbox = { module: { exports: {} }, exports: {}, console, String, Number, Array, Object, Date };
  vm.runInNewContext(src, sandbox, { filename: 'date-quick.js' });
  return sandbox.module.exports;
}

function methodBody(src, name) {
  const m = new RegExp('\\n[ \\t]*' + name + '\\s*\\(').exec(src);
  if (!m) return '';
  const open = src.indexOf('{', m.index + m[0].length - 1);
  if (open < 0) return '';
  let d = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') d++;
    else if (src[i] === '}' && --d === 0) return src.slice(open, i + 1);
  }
  return '';
}

/** 真方法体回放：把源码里的函数体挂到带 data/setData 的假 this 上执行 */
function replayMethod(body, dq, data, e) {
  const fn = vm.runInNewContext('(function(e)' + body + ')', { dq: dq, console: console, String: String, Number: Number });
  const ctx = {
    data: data,
    setData(patch, cb) {
      Object.keys(patch).forEach(k => { this.data[k] = patch[k]; });
      if (cb) cb();
    }
  };
  fn.call(ctx, e);
  return ctx.data;
}

const S = {
  util: read('miniprogram/pkg-manage/utils/date-quick.js'),
  rosterJs: read('miniprogram/pkg-manage/roster/index.js'),
  rosterWxml: read('miniprogram/pkg-manage/roster/index.wxml')
};

function judge(X) {
  const p = [];
  const utilSrc = stripJs(X.util);
  const rosterJs = stripJs(X.rosterJs);

  // ① 纯函数真跑
  expect(/function quickPills\(now\)/.test(utilSrc) && /function alignRange\(start, end\)/.test(utilSrc), 'fnSignature', p);
  expect(!/setStorageSync|wx\./.test(utilSrc), 'pureNoStorage', p);
  const dq = loadUtil(X.util);
  const pills = dq.quickPills(new Date(2026, 11, 30, 10, 30));
  expect(pills.map(x => x.date).join(',') === '2026-12-30,2026-12-31,2027-01-01', 'crossMonth', p);
  expect(pills.map(x => x.key).join(',') === 'today,tomorrow,dayAfter', 'pillKeys', p);
  expect(pills.map(x => x.text).join(',') === '今天,明天,后天', 'pillTexts', p);
  expect(dq.alignRange('2026-12-08', '2026-12-05') === '2026-12-08', 'alignForward', p);
  expect(dq.alignRange('2026-12-05', '2026-12-08') === '2026-12-08', 'alignKeepNormal', p);
  expect(dq.alignRange('', '2026-12-08') === '2026-12-08', 'alignEmptyStart', p);

  // ② 名册代登页接线（开弹层现算、不碰 leave）
  expect(/require\('\.\.\/utils\/date-quick'\)/.test(X.rosterJs), 'rosterUtilWired', p);
  expect(/quickDates: \[\]/.test(X.rosterJs) && /quickDates: dq\.quickPills\(now\)/.test(X.rosterJs), 'rosterPillsState', p);
  expect(/bindtap="onQuickLeaveDate"/.test(X.rosterWxml) && /wx:for="\{\{quickDates\}\}"/.test(X.rosterWxml), 'rosterWxmlWired', p);
  expect(/if \(leaveEnd < leaveStart\)/.test(rosterJs), 'rosterSubmitGuard', p);

  // ③ 真方法体回放
  const quickBody = methodBody(X.rosterJs, 'onQuickLeaveDate');
  const dateBody = methodBody(X.rosterJs, 'onLeaveDate');
  expect(!!quickBody, 'replayQuickFound', p);
  expect(!!dateBody, 'replayDateFound', p);
  if (quickBody) {
    const out = replayMethod(quickBody, dq,
      { quickDates: pills, leaveStart: '2026-12-01', leaveEnd: '2026-12-02' },
      { currentTarget: { dataset: { key: 'dayAfter' } } });
    expect(out.leaveStart === '2027-01-01' && out.leaveEnd === '2027-01-01', 'replayQuickSameDay', p);
  }
  if (dateBody) {
    const startOut = replayMethod(dateBody, dq,
      { leaveStart: '2026-12-05', leaveEnd: '2026-12-08' },
      { currentTarget: { dataset: { kind: 'start' } }, detail: { value: '2026-12-30' } });
    expect(startOut.leaveStart === '2026-12-30' && startOut.leaveEnd === '2026-12-30', 'replayAlignStart', p);
    const endOut = replayMethod(dateBody, dq,
      { leaveStart: '2026-12-05', leaveEnd: '2026-12-08' },
      { currentTarget: { dataset: { kind: 'end' } }, detail: { value: '2026-12-01' } });
    expect(endOut.leaveStart === '2026-12-05' && endOut.leaveEnd === '2026-12-01', 'replayEndUnchanged', p);
  }
  return p;
}

console.log('===== check-roster-leave-quick-date：名册代登快捷日期单一真源 =====');
const problems = judge(S);
problems.forEach(fail);
if (!problems.length) ok('全部判据通过（纯函数真跑 + 方法体回放 + 静态接线）');

console.log('\n── 变异自证');
let pass = 0, miss = 0;
function mutate(name, patch, label) {
  const X = Object.assign({}, S, patch);
  const p = judge(X);
  if (p.indexOf(label) >= 0) { pass++; console.log('  ✓ 抓到 → ' + name); }
  else { miss++; console.log('  ✗ 漏放 → ' + name + '（期望 ' + label + '，实得 ' + p.join(',') + '）'); }
}
mutate('后天日期算错（跨月不进位）',
  { util: S.util.replace('base.getDate() + offset', 'base.getDate() + offset - 1') }, 'crossMonth');
mutate('顺延判据反了（正常区间被改）',
  { util: S.util.replace('if (start && end && end < start) return start;', 'if (start && end && end > start) return start;') }, 'alignForward');
mutate('开弹层不再现算三胶囊（跨日残留）',
  { rosterJs: S.rosterJs.replace('quickDates: dq.quickPills(now),', '') }, 'rosterPillsState');
mutate('名册快捷日期只设开始不设结束',
  { rosterJs: S.rosterJs.replace('leaveStart: hit.date, leaveEnd: hit.date', 'leaveStart: hit.date') }, 'replayQuickSameDay');
mutate('手选开始日期不再顺延结束',
  { rosterJs: S.rosterJs.replace('if (!isEnd) patch.leaveEnd = dq.alignRange(e.detail.value, this.data.leaveEnd);', '') }, 'replayAlignStart');
mutate('名册不再渲染胶囊',
  { rosterWxml: S.rosterWxml.replace('bindtap="onQuickLeaveDate"', 'bindtap=""') }, 'rosterWxmlWired');
mutate('提交端区间守卫被删（最后防线失守）',
  { rosterJs: S.rosterJs.replace('if (leaveEnd < leaveStart)', 'if (false)') }, 'rosterSubmitGuard');

console.log('\n通过=' + pass + ' 漏放=' + miss + ' 主判据失败=' + problems.length);
process.exit(problems.length || miss ? 1 : 0);
