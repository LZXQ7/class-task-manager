#!/usr/bin/env node
/**
 * 门禁：首页今日课次「下一节预告 + 普通成员只读课次信息」（2026-12-05 方案2）
 *
 * 判据覆盖：
 *   ① 纯函数 courseTimeState / minsOfTime 存在，且 _markDone / _refreshDoneFlags 都走它
 *   ② 倒计时只在**既有** _doneTimer 链上按分钟边界自排，并排开课前 60 分临界点；
 *      单一 onHide/onUnload、单一 setTimeout
 *   ③ homeSnap 缓存秒显后 setData 回调里立刻重算时间状态并重排到点链
 *   ④ onCourseTap：isPersonal 守卫在前、普通成员分流只读弹层、班委仍直达课堂情况
 *   ⑤ WXML：page-meta 含 courseBriefShow、两处今日分支有 next/now 标签、只读弹层无写操作
 *   ⑥ WXSS：新增角标与弹层文案全走主题令牌，不写死浅色字色
 *   ⑦ 执行回放：courseTimeState 真跑 5 组时间输入（30 分后 / 进行中 / 下一节 / 无时间 / 61 分）
 * 变异自证：改坏任一处必须翻红。
 * 用法：node scripts/check-home-next-course.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (t) => String(t || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const stripWxml = (t) => String(t || '').replace(/<!--[\s\S]*?-->/g, '');

function bodyOfMethod(src, name, nextName) {
  const a = new RegExp('^  ' + name + '\\(', 'm').exec(src);
  if (!a) return '';
  const b = nextName ? new RegExp('^  ' + nextName + '\\(', 'm').exec(src.slice(a.index)) : null;
  return src.slice(a.index, b ? a.index + b.index : src.length);
}
function fnBody(src, name) {
  const i = src.indexOf('function ' + name + '(');
  if (i < 0) return null;
  const s = src.indexOf('{', i);
  let d = 0;
  for (let j = s; j < src.length; j++) {
    if (src[j] === '{') d++;
    else if (src[j] === '}') { d--; if (d === 0) return src.slice(s + 1, j); }
  }
  return null;
}
/* 抽出 Page 方法的**内层**函数体（bodyOfMethod 含方法签名，不能直接喂 new Function） */
function methodBodyOf(src, name, nextName) {
  const b = bodyOfMethod(src, name, nextName);
  if (!b) return null;
  const s = b.indexOf('{');
  if (s < 0) return null;
  let d = 0;
  for (let j = s; j < b.length; j++) {
    if (b[j] === '{') d++;
    else if (b[j] === '}') { d--; if (d === 0) return b.slice(s + 1, j); }
  }
  return null;
}

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };

function judge(src) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const js = src.js, wxml = src.wxml, wxss = src.wxss;

  /* ① 纯函数与两处派生 */
  p(/function minsOfTime\(t\)/.test(js), '缺 minsOfTime 纯函数');
  p(/function courseTimeState\(sessions, nowMin\)/.test(js), '缺 courseTimeState 纯函数');
  const mark = bodyOfMethod(js, '_markDone', '_refreshDoneFlags');
  p(/courseTimeState\(rows, this\._nowMin\(\)\)/.test(mark), '_markDone 未用 courseTimeState 派生');
  p(/next: st\.at === 'next'/.test(mark) && /stateText: i === st\.index \? st\.text/.test(mark),
    '_markDone 未给课次行打 next / stateText');
  const refresh = bodyOfMethod(js, '_refreshDoneFlags', '_scheduleDoneTimer');
  p(/courseTimeState\(sessions, this\._nowMin\(\)\)/.test(refresh),
    '_refreshDoneFlags 未重算下一节状态（切回前台会留旧标签）');

  /* ② 单一计时链 + 单一生命周期 */
  const timer = bodyOfMethod(js, '_scheduleDoneTimer', 'onHero');
  p(/courseTimeState\(sessions, nowMin\)/.test(timer), '_scheduleDoneTimer 未感知倒计时窗口');
  p(/minuteTick = 60000 - off/.test(timer) && /if \(minuteTick < nextMs\) nextMs = minuteTick/.test(timer),
    '倒计时窗口内未按分钟边界自排（XX分后会停住不动）');
  p(/if \(startMin - 60 > nowMin\)/.test(timer)
    && /const enter = \(startMin - 60 - nowMin\) \* 60000 - off/.test(timer)
    && /if \(enter < nextMs\) nextMs = enter/.test(timer),
    '_scheduleDoneTimer 未排开课前 60 分临界点（距下课 >60 分会整小时卡在「下一节」）');
  p((js.match(/this\._doneTimer = setTimeout\(/g) || []).length === 1,
    '_doneTimer 的 setTimeout 不唯一（禁止新增散落定时器）');
  p((js.match(/\n  onHide\(/g) || []).length === 1, 'onHide 不唯一（生命周期同名后者覆盖前者）');
  p((js.match(/\n  onUnload\(/g) || []).length === 1, 'onUnload 不唯一（生命周期同名后者覆盖前者）');

  /* ③ 缓存秒显后立刻重算 */
  p(/this\.setData\(Object\.assign\(\{ loading: false, failed: false, unbound: false \}, snap\), \(\) => \{/.test(js),
    'homeSnap 缓存秒显未用 setData 回调');
  p(/\n          this\._refreshDoneFlags\(\);\n          this\._scheduleDoneTimer\(\);\n        \}\);/.test(js),
    '缓存秒显后未立即重算并重排到点链（冷启动会闪现过期标签 / 卡在「下一节」）');

  /* ④ 点击分流 */
  const tap = /onCourseTap\(e\)\s*\{([\s\S]*?)\n  \},/.exec(js);
  p(!!tap, '缺 onCourseTap');
  if (tap) {
    const t = tap[1];
    p(/if \(s\.isPersonal\) return;/.test(t), 'onCourseTap 丢失 isPersonal 守卫');
    p(t.indexOf('isPersonal') < t.indexOf('if (!this.data.canCourseInfo)'),
      'isPersonal 守卫必须在普通成员分流之前');
    p(/if \(!this\.data\.canCourseInfo\)/.test(t) && /courseBriefShow: true/.test(t),
      '普通成员未分流到只读课次信息弹层');
    p(/courseInfoShow: true/.test(t), '班委直达课堂情况的既有分支被删');
  }
  p(/\n  onCourseBriefClose\(\)/.test(js), '缺 onCourseBriefClose');

  /* ⑤ WXML */
  const meta = /<page-meta page-style="([^"]+)"/.exec(wxml);
  p(!!meta && /courseBriefShow/.test(meta[1]), 'page-meta 滚动锁漏 courseBriefShow');
  p((wxml.match(/class="tag next"/g) || []).length === 2,
    '今日课次两处分支都应有「下一节」角标');
  p(/wx:elif="\{\{item\.current\}\}" class="tag now">\{\{item\.stateText \|\| '进行中'\}\}/.test(wxml),
    '进行中角标未显示剩余分钟');
  p((wxml.match(/bindtap="onCourseTap" data-idx="\{\{ci\}\}"/g) || []).length === 2,
    '今日课次两份渲染分支都应接 onCourseTap（普通成员可点）');
  const brief = /<bottom-sheet show="\{\{courseBriefShow\}\}"[\s\S]*?<\/bottom-sheet>/.exec(wxml);
  p(!!brief, '缺只读课次信息 bottom-sheet');
  if (brief) {
    ['courseBrief.name', 'courseBrief.periodText', 'courseBrief.teacher', 'courseBrief.room', 'courseBrief.groupScope']
      .forEach((k) => p(brief[0].indexOf(k) >= 0, '只读课次信息缺字段 ' + k));
    p(!/考勤|navigateTo|bindtap/.test(brief[0]), '只读弹层出现写操作 / 跳转按钮');
    /* 2026-12-16 方案2：唯一获准的「复制上课信息」本地次按钮（catchtap），
       仍禁其它复制入口、考勤与跳转；删掉获准按钮必须翻红（下方变异自证）。 */
    p((brief[0].match(/catchtap="onCourseBriefCopy"/g) || []).length === 1, '只读弹层缺获准的复制上课信息次按钮');
    p(!/复制/.test(brief[0].replace(/复制上课信息/g, '')), '只读弹层出现未获准的复制入口');
    p(/bind:close="onCourseBriefClose"/.test(brief[0]), '只读弹层未接关闭事件');
  }

  /* ⑥ WXSS：主题令牌 */
  p(/\.tag\.next\s*\{[^}]*background:\s*var\(--brand-light\)/.test(wxss)
    && /\.tag\.next\s*\{[^}]*color:\s*var\(--brand\)/.test(wxss),
  '下一节角标未走主题令牌');
  const cbAt = wxss.indexOf('/* ---------- 2026-12-05 方案2');
  const cb = cbAt >= 0 ? wxss.slice(cbAt) : '';
  p(/\.cb-name\s*\{/.test(cb) && /\.cb-row\s*\{/.test(cb) && /\.cb-k\s*\{/.test(cb) && /\.cb-v\s*\{/.test(cb),
    '只读弹层样式缺失');
  p(/var\(--text-1\)/.test(cb) && /var\(--text-3\)/.test(cb) && /var\(--line-1\)/.test(cb),
    '只读弹层文案未走主题令牌');
  p(!/#(?:[0-9A-Fa-f]{6}|[0-9A-Fa-f]{3})\b/.test(cb), '只读弹层写死浅色字色（深色模式会看不清）');

  return out;
}

const base = {
  js: stripJs(read('miniprogram/pages/home/index.js')),
  wxml: stripWxml(read('miniprogram/pages/home/index.wxml')),
  wxss: read('miniprogram/pages/home/index.wxss')
};
const errors = judge(base);
if (errors.length) {
  bad('基线校验未通过：');
  errors.forEach((e) => console.log('    - ' + e));
} else ok('基线全通过');

/* ---- 执行回放：真跑 courseTimeState ---- */
function replay(js) {
  const m = fnBody(js, 'minsOfTime');
  const s = fnBody(js, 'courseTimeState');
  if (!m || !s) return null;
  const minsOfTime = new Function('return function(t){' + m + '\n};')();
  const courseTimeState = new Function('minsOfTime', 'return function(sessions, nowMin){' + s + '\n};')(minsOfTime);
  const row = (a, b) => ({ periodTime: a ? { start: a, end: b } : null });
  const at9 = 9 * 60;
  return {
    soon: courseTimeState([row('08:00', '08:50'), row('09:30', '10:20')], at9),
    current: courseTimeState([row('09:00', '09:50')], at9 + 5),
    later: courseTimeState([row('11:00', '11:50')], at9),
    none: courseTimeState([row(null, null)], at9),
    bound60: courseTimeState([row('10:00', '10:50')], at9),
    bound61: courseTimeState([row('10:01', '10:51')], at9)
  };
}
const rp = replay(base.js);
if (!rp) bad('执行回放：抽不到 minsOfTime / courseTimeState 方法体');
else {
  if (rp.soon.at !== 'next' || rp.soon.index !== 1 || rp.soon.text !== '30分后') bad('执行回放：30 分后判定错 → ' + JSON.stringify(rp.soon));
  else ok('执行回放：30 分后 → 唯一下一节 + 30分后');
  if (rp.current.at !== 'current' || rp.current.text !== '进行中 · 剩45分') bad('执行回放：进行中判定错 → ' + JSON.stringify(rp.current));
  else ok('执行回放：进行中 → 「进行中 · 剩45分」');
  if (rp.later.text !== '下一节') bad('执行回放：>60 分应显示「下一节」→ ' + rp.later.text);
  else ok('执行回放：120 分后 → 「下一节」');
  if (rp.none.at !== '') bad('执行回放：无 periodTime 不应打标 → ' + JSON.stringify(rp.none));
  else ok('执行回放：无节次时间不打标');
  if (rp.bound60.text !== '60分后') bad('执行回放：恰好 60 分应属于倒计时 → ' + rp.bound60.text);
  else ok('执行回放：恰好 60 分 → 「60分后」');
  if (rp.bound61.text !== '下一节') bad('执行回放：61 分应回落「下一节」→ ' + rp.bound61.text);
  else ok('执行回放：61 分 → 「下一节」');
}

/* ---- 执行回放：真跑 _scheduleDoneTimer 的 60 分临界点排程 ----
 * 用桩注入 Date / setTimeout，取「下一次翻面延迟」做判据，不真起定时器。 */
function fireDelayOf(js, sessions, hour, minute) {
  const timer = methodBodyOf(js, '_scheduleDoneTimer', 'onHero');
  const m = fnBody(js, 'minsOfTime');
  const s = fnBody(js, 'courseTimeState');
  if (!timer || !m || !s) return null;
  const minsOfTime = new Function('return function(t){' + m + '\n};')();
  const courseTimeState = new Function('minsOfTime', 'return function(sessions, nowMin){' + s + '\n};')(minsOfTime);
  let fired = null;
  const ctx = { _doneTimer: null, data: { sessions }, _refreshDoneFlags: () => {}, _scheduleDoneTimer: () => {} };
  const fakeDate = function () {
    return { getHours: () => hour, getMinutes: () => minute, getSeconds: () => 0, getMilliseconds: () => 0 };
  };
  new Function('courseTimeState', 'Date', 'setTimeout', 'clearTimeout', 'isFinite', 'Math', timer)
    .call(ctx, courseTimeState, fakeDate, (fn, ms) => { fired = ms; return 1; }, () => {}, isFinite, Math);
  return fired;
}
const schedRow = (a, b) => ({ periodTime: a ? { start: a, end: b } : null, done: false });
const f65 = fireDelayOf(base.js, [schedRow('14:00', '14:50')], 12, 55);
if (f65 !== 5 * 60000) bad('临界点回放：12:55 距 14:00 课应在 5 分钟后（13:00）翻面，实际 ' + f65 + 'ms');
else ok('临界点回放：65 分间隔在开课前 60 分（5 分钟后）翻成「XX分后」');
const f130 = fireDelayOf(base.js, [schedRow('14:00', '14:50')], 11, 50);
if (f130 !== 70 * 60000) bad('临界点回放：11:50 距 14:00 课应在 70 分钟后（13:00）翻面，实际 ' + f130 + 'ms');
else ok('临界点回放：130 分间隔在开课前 60 分（70 分钟后）翻面');
const f60 = fireDelayOf(base.js, [schedRow('14:00', '14:50')], 13, 0);
if (f60 !== 60000) bad('临界点回放：13:00 已进入倒计时窗口，应交由分钟自排（1 分钟后），实际 ' + f60 + 'ms');
else ok('临界点回放：13:00 后无缝交给分钟自排，不重复排临界点');

/* 变异自证 */
const MUT = [
  { name: '_markDone 不派生下一节', file: 'js', from: 'const st = courseTimeState(rows, this._nowMin());', to: "const st = { at: '', index: -1, text: '' };" },
  { name: '_refreshDoneFlags 不重算', file: 'js', from: 'const st = courseTimeState(sessions, this._nowMin());', to: "const st = { at: '', index: -1, text: '' };" },
  { name: '倒计时不按分钟自排', file: 'js', from: 'const minuteTick = 60000 - off;', to: 'const minuteTick = Infinity;' },
  { name: '_scheduleDoneTimer 删掉 60 分临界点', file: 'js',
    from: '        if (startMin - 60 > nowMin) {\n          const enter = (startMin - 60 - nowMin) * 60000 - off;\n          if (enter < nextMs) nextMs = enter;\n        }\n', to: '' },
  { name: '缓存秒显不重算时间状态', file: 'js', from: '\n          this._refreshDoneFlags();\n          this._scheduleDoneTimer();\n        });', to: '\n        });' },
  { name: '缓存秒显漏重排计时器', file: 'js', from: '\n          this._scheduleDoneTimer();\n        });', to: '\n        });' },
  { name: 'onCourseTap 删掉普通成员分流', file: 'js', from: 'if (!this.data.canCourseInfo) {', to: 'if (false) {' },
  { name: 'onCourseTap 删掉 isPersonal 守卫', file: 'js', from: 'if (s.isPersonal) return;', to: '/* guard removed */' },
  { name: 'page-meta 漏 courseBriefShow', file: 'wxml', from: 'courseBriefShow || pinDetailShow', to: 'pinDetailShow' },
  { name: '删掉下一节角标', file: 'wxml', from: 'class="tag next"', to: 'class="tag next-unused"' },
  { name: '只读弹层塞进复制按钮', file: 'wxml', from: '<view class="cb-name">{{courseBrief.name}}</view>', to: '<view class="cb-name">{{courseBrief.name}}</view><view bindtap="onCopy">复制</view>' },
  { name: '获准的复制上课信息次按钮被移除', file: 'wxml', from: 'catchtap="onCourseBriefCopy"', to: 'catchtap="onCourseBriefCopyGone"' },
  { name: '只读弹层写死浅色字色', file: 'wxss', from: '.cb-v {\n  flex: 1;', to: '.cb-v {\n  color: #1D2129;\n  flex: 1;' }
];
MUT.forEach((mu) => {
  const next = Object.assign({}, base);
  next[mu.file] = base[mu.file].replace(mu.from, mu.to);
  if (next[mu.file] === base[mu.file]) { bad('变异「' + mu.name + '」锚点没命中'); return; }
  const errs = judge(next);
  if (errs.length) ok('变异被抓：' + mu.name);
  else bad('变异「' + mu.name + '」没被抓（门禁假绿）');
});

/* 回放自身变异：改坏阈值与进行中前缀必须翻红 */
[
  ['阈值恒为下一节', "d <= 60 ? (d + '分后') : '下一节'", "'下一节'", (r) => r.soon.text !== '30分后'],
  ['进行中不显示剩余分钟', "'进行中 · 剩' + Math.max(1, curEnd - nowMin) + '分'", "'进行中'", (r) => r.current.text !== '进行中 · 剩45分']
].forEach(([name, from, to, caught]) => {
  const mut = Object.assign({}, base);
  mut.js = base.js.replace(from, to);
  if (mut.js === base.js) { bad('回放变异「' + name + '」锚点没命中'); return; }
  const r = replay(mut.js);
  if (!r || !caught(r)) bad('回放变异「' + name + '」没被抓（假绿）');
  else ok('回放变异被抓：' + name);
});

/* 临界点回放自身变异：删掉 startMin-60 排程必须退回睡到上课点、翻红 */
const schedMut = Object.assign({}, base);
schedMut.js = base.js.replace('        if (startMin - 60 > nowMin) {\n          const enter = (startMin - 60 - nowMin) * 60000 - off;\n          if (enter < nextMs) nextMs = enter;\n        }\n', '');
if (schedMut.js === base.js) bad('临界点回放变异锚点没命中');
else {
  const fm = fireDelayOf(schedMut.js, [schedRow('14:00', '14:50')], 12, 55);
  if (fm === 5 * 60000) bad('临界点回放变异没被抓（假绿）');
  else ok('临界点回放变异被抓：删掉 60 分临界点会退回睡到上课点');
}

console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 全部通过（基线 + 执行回放 + 临界点回放 + ' + MUT.length + ' 组静态变异 + 3 组回放变异）'));
process.exit(failed ? 1 : 0);
