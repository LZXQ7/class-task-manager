#!/usr/bin/env node
/**
 * 门禁：课表两处周次网格快捷胶囊（2026-12-05 方案3）
 *
 * 判据覆盖：
 *   ① weekQuickRange 纯函数存在，ALL/ODD/EVEN/CLEAR 四态齐全
 *   ② 课程表单（form）与临时调课多周次（shift）两处都渲染同一组胶囊、
 *      只以 data-target 区分写入目标；onWeekQuick 两路都同步按钮态
 *   ③ 保存链路不被改写（仍走既有 _syncWeekBtns / _syncShiftWeekBtns 与提交）
 *   ④ 样式紧凑、走主题令牌、允许折行不遮底部操作区
 *   ⑤ 不碰横向手势（课表页仍不得挂 onSwipeStart）
 * 变异自证：改坏任一处必须翻红。
 * 用法：node scripts/check-week-quick-range.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (t) => String(t || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const stripWxml = (t) => String(t || '').replace(/<!--[\s\S]*?-->/g, '');

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };

function judge(src) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const js = src.js, wxml = src.wxml, wxss = src.wxss;

  p(/function weekQuickRange\(kind, totalWeeks\)/.test(js), '缺 weekQuickRange 纯函数');
  p(/\['ALL', 'ODD', 'EVEN'\]\.indexOf\(kind\) < 0/.test(js), '未拦截非法 kind');
  p(/kind === 'ODD' && w % 2 === 0/.test(js) && /kind === 'EVEN' && w % 2 === 1/.test(js),
    '单双周判定不正确');
  p(/WEEK_QUICK_KINDS\s*=\s*\[/.test(js) && /weekQuickKinds:\s*WEEK_QUICK_KINDS/.test(js),
    '四个胶囊标签未在 data 中共用一份定义');
  const kinds = /WEEK_QUICK_KINDS\s*=\s*\[([\s\S]*?)\];/.exec(js);
  p(!!kinds && (kinds[1].match(/\{ key: '(ALL|ODD|EVEN|CLEAR)', text: '(全选|单周|双周|清空)' \}/g) || []).length === 4,
    '快捷胶囊不齐全（全选 / 单周 / 双周 / 清空）');

  const q = /onWeekQuick\(e\)\s*\{([\s\S]*?)\n  \},/.exec(js);
  p(!!q, '缺 onWeekQuick');
  if (q) {
    const b = q[1];
    p(/weekQuickRange\(kind, this\.data\.totalWeeks\)/.test(b), '未用本班 totalWeeks 现算范围');
    p(/target === 'shift'/.test(b) && /this\.setData\(\{ shiftWeeks: weeks \}\)/.test(b)
      && /this\._syncShiftWeekBtns\(\)/.test(b), 'shift 目标未写 shiftWeeks 并同步按钮');
    p(/this\.setData\(\{ 'form\.weeks': weeks \}\)/.test(b) && /this\._syncWeekBtns\(\)/.test(b),
      'form 目标未写 form.weeks 并同步按钮');
    p(!/api\.|wx\.showModal|navigateTo/.test(b), '快捷胶囊不应触发网络或跳转');
  }

  p((wxml.match(/data-target="(form|shift)" bindtap="onWeekQuick"/g) || []).length === 2,
    '两处周次网格都应渲染同一组快捷胶囊（form + shift）');
  p((wxml.match(/wx:for="\{\{weekQuickKinds\}\}" wx:key="key"/g) || []).length === 2,
    '两处胶囊都必须共用 weekQuickKinds');
  p(/data-target="form" bindtap="onWeekQuick"/.test(wxml) && /data-target="shift" bindtap="onWeekQuick"/.test(wxml),
    '两处 data-target 未区分');
  p(!/onSwipeStart/.test(js), '课表页不得挂 onSwipeStart（横向手势归 scroll-x，check-week-swipe）');

  p(/\.f-week-quick\s*\{[^}]*flex-wrap:\s*wrap/.test(wxss), '快捷胶囊未允许折行');
  p(/\.f-week-quick-label\s*\{[^}]*color:\s*var\(--text-3\)/.test(wxss)
    && /\.f-qchip\s*\{[^}]*background:\s*var\(--brand-light\)/.test(wxss)
    && /\.f-qchip\s*\{[^}]*color:\s*var\(--brand\)/.test(wxss), '快捷胶囊未走主题令牌');

  return out;
}

const base = {
  js: stripJs(read('miniprogram/pages/timetable/index.js')),
  wxml: stripWxml(read('miniprogram/pages/timetable/index.wxml')),
  wxss: read('miniprogram/pages/timetable/index.wxss')
};
const errors = judge(base);
if (errors.length) { bad('基线校验未通过：'); errors.forEach((e) => console.log('    - ' + e)); }
else ok('基线全通过');

/* 执行回放：真跑 weekQuickRange */
function replay(js) {
  const i = js.indexOf('function weekQuickRange(');
  if (i < 0) return null;
  const s = js.indexOf('{', i);
  let d = 0, e = s;
  for (; e < js.length; e++) {
    if (js[e] === '{') d++;
    else if (js[e] === '}') { d--; if (!d) break; }
  }
  const fn = new Function('return function(kind, totalWeeks){' + js.slice(s + 1, e) + '\n};')();
  return {
    all18: fn('ALL', 18), odd18: fn('ODD', 18), even18: fn('EVEN', 18), clear18: fn('CLEAR', 18),
    all5: fn('ALL', 5), bad: fn('BOGUS', 18), zero: fn('ALL', 0)
  };
}
const rp = replay(base.js);
if (!rp) bad('执行回放：抽不到 weekQuickRange');
else {
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const range = (n) => Array.from({ length: n }, (_, i) => i + 1);
  const odd = (n) => range(n).filter((w) => w % 2 === 1);
  const even = (n) => range(n).filter((w) => w % 2 === 0);
  [['all18', rp.all18, range(18)], ['odd18', rp.odd18, odd(18)], ['even18', rp.even18, even(18)],
   ['clear18', rp.clear18, []], ['all5', rp.all5, range(5)], ['bad', rp.bad, []], ['zero', rp.zero, []]]
    .forEach(([name, got, want]) => {
      if (!eq(got, want)) bad('执行回放：' + name + ' 不符 → ' + JSON.stringify(got));
      else ok('执行回放：' + name + ' 正确（' + got.length + ' 周）');
    });
}

const MUT = [
  { name: '单周判定取反', file: 'js', from: "if (kind === 'ODD' && w % 2 === 0) continue;", to: "if (kind === 'ODD' && w % 2 === 1) continue;" },
  { name: '双周判定取反', file: 'js', from: "if (kind === 'EVEN' && w % 2 === 1) continue;", to: "if (kind === 'EVEN' && w % 2 === 0) continue;" },
  { name: 'CLEAR 不清空', file: 'js', from: "  if (['ALL', 'ODD', 'EVEN'].indexOf(kind) < 0 || !total) return out;", to: '  if (!total) return out;' },
  { name: 'totalWeeks 不动态取用', file: 'js', from: 'weekQuickRange(kind, this.data.totalWeeks)', to: 'weekQuickRange(kind, 18)' },
  { name: 'shift 目标写错地方', file: 'js', from: "this.setData({ shiftWeeks: weeks });", to: "this.setData({ 'form.weeks': weeks });" },
  { name: '两处胶囊只留一处', file: 'wxml', from: 'data-target="shift" bindtap="onWeekQuick"', to: 'data-target="shift"' },
  { name: '胶囊写死而不共用', file: 'wxml', from: 'wx:for="{{weekQuickKinds}}" wx:key="key"', to: 'wx:for="{{fixedKinds}}" wx:key="key"' },
  { name: '快捷胶囊写死浅色字', file: 'wxss', from: '  color: var(--text-3);\n}\n.f-qchip', to: '  color: #86909C;\n}\n.f-qchip' }
];
MUT.forEach((mu) => {
  const next = Object.assign({}, base);
  next[mu.file] = base[mu.file].replace(mu.from, mu.to);
  if (next[mu.file] === base[mu.file]) { bad('变异「' + mu.name + '」锚点没命中'); return; }
  const errs = judge(next);
  if (errs.length) ok('变异被抓：' + mu.name);
  else bad('变异「' + mu.name + '」没被抓（门禁假绿）');
});

/* 回放自身变异：CLEAR 返回全量必须翻红 */
const rpMut = Object.assign({}, base);
rpMut.js = rpMut.js.replace("if (['ALL', 'ODD', 'EVEN'].indexOf(kind) < 0 || !total) return out;", 'if (!total) return out;');
if (rpMut.js === base.js) bad('回放变异锚点没命中');
else {
  const r2 = replay(rpMut.js);
  if (r2 && r2.clear18.length === 0 && r2.bad.length === 0) bad('回放变异没被抓（假绿）');
  else ok('回放变异被抓：CLEAR / 非法 kind 不再返回空数组');
}

console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 全部通过（基线 + 执行回放 + ' + MUT.length + ' 组静态变异 + 1 组回放变异）'));
process.exit(failed ? 1 : 0);
