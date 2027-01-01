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
function replayMethod(body, dq, data, e, extraEnv, extraCtx) {
  const env = Object.assign({ dq: dq, console: console, String: String, Number: Number }, extraEnv || {});
  const fn = vm.runInNewContext('(function(e)' + body + ')', env);
  const ctx = Object.assign({
    data: data,
    setData(patch, cb) {
      Object.keys(patch).forEach(k => { this.data[k] = patch[k]; });
      if (cb) cb();
    }
  }, extraCtx || {});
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

  // ④ 2027-01-01 方案1：纯函数 addDaysClamped / rangeDaysInfo
  expect(typeof dq.addDaysClamped === 'function' && typeof dq.rangeDaysInfo === 'function', 'fnNewSignature', p);
  expect(dq.addDaysClamped('2026-12-30', 2, '2027-01-10') === '2026-12-31', 'addDays2', p);
  expect(dq.addDaysClamped('2026-12-30', 3, '2027-01-10') === '2027-01-01', 'addDays3CrossMonth', p);
  expect(dq.addDaysClamped('2026-12-30', 3, '2026-12-31') === '2026-12-31', 'addDaysClamped', p);
  expect(dq.addDaysClamped('2026-12-30', 0, '2027-01-10') === '' &&
    dq.addDaysClamped('2026-02-30', 2, '') === '' && dq.addDaysClamped('2026-12-30', 31, '') === '',
  'addDaysFailClosed', p);
  const info3 = dq.rangeDaysInfo('2026-12-30', '2027-01-01');
  expect(info3.days === 3 && info3.reversed === false && info3.text === '共 3 天', 'rangeDaysInfo3', p);
  const info1 = dq.rangeDaysInfo('2026-12-30', '2026-12-30');
  expect(info1.days === 1 && info1.text === '1 天', 'rangeDaysInfo1', p);
  const infoRev = dq.rangeDaysInfo('2026-12-31', '2026-12-30');
  expect(infoRev.days === 0 && infoRev.reversed === true && infoRev.text === '结束日期早于开始日期', 'rangeDaysInfoReversed', p);
  expect(dq.rangeDaysInfo('bad', '2026-12-30').days === 0, 'rangeDaysInfoFailClosed', p);

  // ⑤ 方案1 页面接线与方法体回放
  expect(/catchtap="onQuickLeaveDays"/.test(X.rosterWxml) && /catchtap="onLeaveReasonTap"/.test(X.rosterWxml) &&
    /catchtap="onLeaveReasonQuickTap"/.test(X.rosterWxml) && /catchtap="onEdReasonTap"/.test(X.rosterWxml) &&
    /catchtap="onEdReasonQuickTap"/.test(X.rosterWxml) && /catchtap="onLeaveGroup"/.test(X.rosterWxml) &&
    /catchtap="onLeaveHideOnLeave"/.test(X.rosterWxml), 'wxmlScheme1Wired', p);
  expect(/leaveDaysOpts: \[/.test(rosterJs) && /leaveReasonQuickOpts: \[/.test(rosterJs) &&
    /leaveGroup: 'ALL'/.test(rosterJs) && /leaveHideOnLeave: false/.test(rosterJs), 'dataScheme1', p);
  expect(/leaveGroup: 'ALL', leaveHideOnLeave: false/.test(rosterJs), 'closeResetScheme1', p);
  expect(/leaveCands: this\._deriveLeaveCands\(map\)/.test(rosterJs), 'applyRowsDeriveScheme1', p);

  const REASON_OPTS = [
    { key: 'PUBLIC', text: '公假' }, { key: 'SICK', text: '病假' },
    { key: 'PERSONAL', text: '事假' }, { key: 'OTHER', text: '其他' }
  ];
  const reasonEnv = { REASON_OPTS: REASON_OPTS };
  const daysBody = methodBody(X.rosterJs, 'onQuickLeaveDays');
  expect(!!daysBody, 'replayDaysFound', p);
  if (daysBody) {
    const out = replayMethod(daysBody, dq,
      { leaveStart: '2026-12-30', leaveEnd: '2026-12-30', leaveMaxDate: '2027-01-10', leaveDaysText: '1 天', leaveDateReversed: true },
      { currentTarget: { dataset: { days: 3 } } });
    expect(out.leaveEnd === '2027-01-01' && out.leaveDaysText === '共 3 天' && out.leaveDateReversed === false,
    'replayQuickDays', p);
    const clamped = replayMethod(daysBody, dq,
      { leaveStart: '2026-12-30', leaveEnd: '2026-12-30', leaveMaxDate: '2026-12-31', leaveDaysText: '1 天', leaveDateReversed: false },
      { currentTarget: { dataset: { days: 3 } } });
    expect(clamped.leaveEnd === '2026-12-31' && clamped.leaveDaysText === '共 2 天', 'replayQuickDaysClamped', p);
  }
  const reasonBody = methodBody(X.rosterJs, 'onLeaveReasonTap');
  const quickReasonBody = methodBody(X.rosterJs, 'onLeaveReasonQuickTap');
  const edReasonBody = methodBody(X.rosterJs, 'onEdReasonTap');
  const edQuickReasonBody = methodBody(X.rosterJs, 'onEdReasonQuickTap');
  expect(!!reasonBody && !!quickReasonBody && !!edReasonBody && !!edQuickReasonBody, 'replayReasonFound', p);
  if (reasonBody && quickReasonBody && edReasonBody && edQuickReasonBody) {
    const out = replayMethod(reasonBody, dq,
      { leaveReasonIndex: 0, leaveReasonText: '公假', leaveReasonIsOther: false, leaveReasonNote: '' },
      { currentTarget: { dataset: { i: 3 } } }, reasonEnv);
    expect(out.leaveReasonIsOther === true && out.leaveReasonText === '其他' && out.leaveReasonIndex === 3, 'replayReasonTap', p);
    const quickOpts = ['返乡', '校外参赛', '实习面试', '家中有事'];
    const outQ = replayMethod(quickReasonBody, dq,
      Object.assign({}, out, { leaveReasonQuickOpts: quickOpts }),
      { currentTarget: { dataset: { text: '返乡' } } });
    expect(outQ.leaveReasonNote === '返乡', 'replayReasonQuickTap', p);
    const outBad = replayMethod(quickReasonBody, dq,
      Object.assign({}, out, { leaveReasonQuickOpts: quickOpts }),
      { currentTarget: { dataset: { text: '非法事由' } } });
    expect(outBad.leaveReasonNote === '', 'replayReasonQuickWhitelist', p);
    const outEd = replayMethod(edReasonBody, dq,
      { edReasonIndex: 0, edReasonText: '公假', edReasonIsOther: false, edReasonNote: '旧说明', leaveReasonNote: '登记态说明' },
      { currentTarget: { dataset: { i: 1 } } }, reasonEnv);
    expect(outEd.edReasonIndex === 1 && outEd.edReasonText === '病假' && outEd.edReasonIsOther === false &&
      outEd.edReasonNote === '' && outEd.leaveReasonNote === '登记态说明', 'replayEdReasonTap', p);
    const outEdQ = replayMethod(edQuickReasonBody, dq,
      Object.assign({}, outEd, { leaveReasonQuickOpts: quickOpts }),
      { currentTarget: { dataset: { text: '家中有事' } } });
    expect(outEdQ.edReasonNote === '家中有事' && outEdQ.leaveReasonNote === '登记态说明', 'replayEdReasonQuickTap', p);
    // 1.1.0.4-rework-1：两处严格校验原始 dataset.i，非法入参直接 return 不篡改状态（M3/M5）
    let badCalls = 0;
    const guardCtx = { setData() { badCalls++; } };
    ['', null, false, '  ', '-1', '1.5', 4, NaN].forEach((badI) => {
      replayMethod(reasonBody, dq,
        { leaveReasonIndex: 0, leaveReasonText: '公假', leaveReasonIsOther: false, leaveReasonNote: '已填说明' },
        { currentTarget: { dataset: { i: badI } } }, reasonEnv, guardCtx);
      replayMethod(edReasonBody, dq,
        { edReasonIndex: 0, edReasonText: '公假', edReasonIsOther: false, edReasonNote: '已填说明' },
        { currentTarget: { dataset: { i: badI } } }, reasonEnv, guardCtx);
    });
    expect(badCalls === 0, 'replayReasonBadInputGuard', p);
  }
  const filterBody = methodBody(X.rosterJs, '_leaveFilter');
  const deriveBody = methodBody(X.rosterJs, '_deriveLeaveCands');
  const groupBody = methodBody(X.rosterJs, 'onLeaveGroup');
  const hideBody = methodBody(X.rosterJs, 'onLeaveHideOnLeave');
  expect(!!filterBody && !!deriveBody && !!groupBody && !!hideBody, 'replayDeriveFound', p);
  if (filterBody && deriveBody && groupBody && hideBody) {
    const filterFn = vm.runInNewContext('(function(kw, rows)' + filterBody + ')',
      { ms: { matchName: (n, k) => String(n).indexOf(k) >= 0 }, String: String });
    const ctx = {
      data: {
        members: [
          { id: 1, name: '甲', seq: '01', groupTag: 'A' },
          { id: 2, name: '乙', seq: '02', groupTag: 'B' },
          { id: 3, name: '丙', seq: '03', groupTag: 'A' }
        ],
        leaveGroup: 'A', leaveHideOnLeave: true, leaveKw: '', leaveMap: { 1: true }
      },
      _leaveFilter: filterFn,
      _refreshLeaveCands() { this.data.leaveCands = this._deriveLeaveCands(); },
      _resizeLeaveSheet() {}
    };
    const deriveFn = vm.runInNewContext('(function(mapOverride, rowsOverride)' + deriveBody + ')', { String: String });
    const cands = deriveFn.call(ctx);
    expect(cands.length === 1 && cands[0].id === 3, 'replayDeriveCands', p);
    ctx.data.leaveKw = '丙';
    expect(deriveFn.call(ctx).length === 1, 'replayDeriveCandsKw', p);
    ctx.data.leaveKw = '乙';
    expect(deriveFn.call(ctx).length === 0, 'replayDeriveCandsKwExclude', p);
    // 新请假回包 map 同步剔除（隐藏已请假真源来自回包而非旧 data.leaveMap）
    ctx.data.leaveKw = '';
    expect(deriveFn.call(ctx, { 1: true, 3: true }).length === 0, 'replayDeriveCandsMapOverride', p);
    // 分组 / 隐藏开关回调（幂等按目标态赋值）
    const grpCtx = { data: { leaveGroup: 'ALL', leaveHideOnLeave: false }, setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); }, _refreshLeaveCands() {} };
    vm.runInNewContext('(function(e)' + groupBody + ')', { String: String }).call(grpCtx, { currentTarget: { dataset: { group: 'B' } } });
    expect(grpCtx.data.leaveGroup === 'B', 'replayLeaveGroup', p);
    vm.runInNewContext('(function(e)' + hideBody + ')', { String: String }).call(grpCtx, { currentTarget: { dataset: { on: '1' } } });
    expect(grpCtx.data.leaveHideOnLeave === true, 'replayLeaveHideOnLeave', p);
    // 1.1.0.4-rework-2：_applyMemberRows SWR 回包须走 _deriveLeaveCands(null, rows) 同源收口（M1/M5）
    const applyRowsBody = methodBody(X.rosterJs, '_applyMemberRows');
    expect(!!applyRowsBody && /leaveCands = this\._deriveLeaveCands\(null, rows\)/.test(rosterJs),
      'applyMemberRowsDeriveSwr', p);
    if (applyRowsBody) {
      const swrRows = [
        { id: 1, name: '甲', seq: '01', groupTag: 'A', bound: true },
        { id: 2, name: '乙', seq: '02', groupTag: 'B', bound: true },
        { id: 3, name: '丙', seq: '03', groupTag: 'A', bound: true }
      ];
      const swrCtx = Object.assign({
        data: {
          members: [], viewMembers: [], groupFilter: 'ALL', canManage: true,
          leaveShow: true, leaveGroup: 'A', leaveHideOnLeave: true, leaveKw: '', leaveMap: { 2: true }
        },
        setData(patch, cb) {
          Object.keys(patch).forEach(k => { this.data[k] = patch[k]; });
          if (cb) cb();
        },
        _viewRows(list) { return list; },
        _isCommittee() { return false; },
        _leaveFilter: filterFn,
        _deriveLeaveCands: deriveFn,
        _openPendingMember() {}, _openPendingLeave() {}, _resanitizeLeave() {}, _resizeLeaveSheet() {}
      });
      const applyRowsFn = vm.runInNewContext('(function(rows, kw)' + applyRowsBody + ')',
        { EMPTY_TEXT: {}, ms: { matchName: (n, k) => String(n).indexOf(k) >= 0 }, String: String, Object: Object, Array: Array });
      applyRowsFn.call(swrCtx, swrRows, '');
      expect(swrCtx.data.members.length === 3 && swrCtx.data.leaveCands.length === 2 &&
        swrCtx.data.leaveCands.map((x) => x.id).join(',') === '1,3', 'replayApplyMemberRowsSwr', p);
      swrCtx.data.leaveGroup = 'B';
      applyRowsFn.call(swrCtx, swrRows, '');
      expect(swrCtx.data.leaveCands.length === 0, 'replayApplyMemberRowsSwrHide', p);
      // rowsOverride 缺省回落 d.members（_applyLeaveRows / _refreshLeaveCands 零回归）
      swrCtx.data.leaveGroup = 'A';
      swrCtx.data.members = [];
      expect(deriveFn.call(swrCtx).length === 0 && deriveFn.call(swrCtx, null, swrRows).length === 2,
        'replayDeriveRowsFallback', p);
    }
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

// 2027-01-01 方案1 反向变异自证
mutate('快捷时长少算一天（含首尾口径破坏）',
  { util: S.util.replace('start + (n - 1) * 86400000', 'start + n * 86400000') }, 'addDays3CrossMonth');
mutate('快捷时长不夹紧上限',
  { util: S.util.replace('if (isFinite(max) && end > max) end = max;', '') }, 'addDaysClamped');
mutate('区间天数倒挂判据反了',
  { util: S.util.replace('if (b < a) return { days: 0, reversed: true, text: \'结束日期早于开始日期\' };', 'if (b > a) return { days: 0, reversed: true, text: \'结束日期早于开始日期\' };') },
  'rangeDaysInfoReversed');
mutate('快捷时长不再写天数提示',
  { rosterJs: S.rosterJs.replace('this.setData({ leaveEnd: end, leaveDaysText: info.text, leaveDateReversed: false });', 'this.setData({ leaveEnd: end });') },
  'replayQuickDays');
// 锚点区间定位（旧 onLeaveReasonChange / onEdReasonChange 含同构代码，必须仅变异目标方法体，M2）
function replaceInMethod(src, from, to, needle, repl) {
  const a = src.indexOf(from), b = src.indexOf(to, a);
  if (a < 0 || b < 0) return src;
  return src.slice(0, a) + src.slice(a, b).replace(needle, repl) + src.slice(b);
}
mutate('事由平铺胶囊不选「其他」', {
  rosterJs: replaceInMethod(S.rosterJs, 'onLeaveReasonTap(e) {', 'onLeaveReasonQuickTap(e) {',
    "const isOther = opt.key === 'OTHER';", 'const isOther = false;')
}, 'replayReasonTap');
mutate('编辑态事由写进登记态字段', {
  rosterJs: replaceInMethod(S.rosterJs, 'onEdReasonTap(e) {', 'onEdReasonQuickTap(e) {',
    'edReasonIndex: idx,', 'leaveReasonIndex: idx,')
}, 'replayEdReasonTap');
mutate('选人快筛忽略隐藏已请假',
  { rosterJs: S.rosterJs.replace('if (d.leaveHideOnLeave && map[m.id]) return false;', '') }, 'replayDeriveCands');
mutate('选人快筛忽略分组',
  { rosterJs: S.rosterJs.replace("if ((group === 'A' || group === 'B') && String(m.groupTag || '') !== group) return false;", '') },
  'replayDeriveCands');
mutate('关弹层不复位分组与隐藏已请假',
  { rosterJs: S.rosterJs.replace("leaveShow: false, histView: 'date', leaveGroup: 'ALL', leaveHideOnLeave: false", "leaveShow: false, histView: 'date'") },
  'closeResetScheme1');
mutate('回包不同步选人快筛',
  { rosterJs: S.rosterJs.replace('leaveCands: this._deriveLeaveCands(map),', 'leaveCands: this._leaveFilter(this.data.leaveKw, this.data.members),') },
  'applyRowsDeriveScheme1');
mutate('事由胶囊改冒泡',
  { rosterWxml: S.rosterWxml.replace('catchtap="onLeaveReasonTap"', 'bindtap="onLeaveReasonTap"') }, 'wxmlScheme1Wired');
// 1.1.0.4-rework-1：退回 Number(raw) 必红（空串/null/false 命中公假并清空手填说明，M3/M5）
mutate('登记态事由下标退回 Number 强转', {
  rosterJs: replaceInMethod(S.rosterJs, 'onLeaveReasonTap(e) {', 'onLeaveReasonQuickTap(e) {',
    "    if (typeof raw !== 'string' && typeof raw !== 'number') return;\n    const s = String(raw).trim();\n    if (!/^\\d+$/.test(s)) return;\n    const idx = Number(s);",
    '    const idx = Number(raw);')
}, 'replayReasonBadInputGuard');
mutate('编辑态事由下标退回 Number 强转', {
  rosterJs: replaceInMethod(S.rosterJs, 'onEdReasonTap(e) {', 'onEdReasonQuickTap(e) {',
    "    if (typeof raw !== 'string' && typeof raw !== 'number') return;\n    const s = String(raw).trim();\n    if (!/^\\d+$/.test(s)) return;\n    const idx = Number(s);",
    '    const idx = Number(raw);')
}, 'replayReasonBadInputGuard');
// 1.1.0.4-rework-2：SWR 回包退回旧 _leaveFilter / rowsOverride 缺失回落必红（M1/M5）
mutate('SWR 回包退回 _leaveFilter 撕裂快筛', {
  rosterJs: S.rosterJs.replace('patch.leaveCands = this._deriveLeaveCands(null, rows);',
    'patch.leaveCands = this._leaveFilter(this.data.leaveKw, rows);')
}, 'replayApplyMemberRowsSwr');
mutate('_deriveLeaveCands 不再支持 rowsOverride', {
  rosterJs: S.rosterJs.replace('const rows = (rowsOverride || d.members || []).filter((m) => {',
    'const rows = (d.members || []).filter((m) => {')
}, 'replayApplyMemberRowsSwr');

console.log('\n通过=' + pass + ' 漏放=' + miss + ' 主判据失败=' + problems.length);
process.exit(problems.length || miss ? 1 : 0);
