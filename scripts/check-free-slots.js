#!/usr/bin/env node
/**
 * 门禁：课表本周空课时段速查（2026-12-17 · card#918 方案1）
 * 静态接线 + 纯函数回放（放假/调出过滤、ALL/A/B 分组、只派生不改源、复制文案）+ 内存变异自证（M2/M5）。
 * 用法：node scripts/check-free-slots.js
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
  fn: 'miniprogram/utils/free-slots.js',
  js: 'miniprogram/pages/timetable/index.js',
  wxml: 'miniprogram/pages/timetable/index.wxml'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function methodBody(src, name) {
  const m = new RegExp(name + '\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n  \\}').exec(src);
  return m ? m[1] : '';
}
function loadFn(code) {
  const sandbox = { module: { exports: {} } };
  vm.runInNewContext(code, sandbox, { filename: 'free-slots.js' });
  return sandbox.module.exports;
}

function audit(S) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js);
  const wxml = stripWxml(S.wxml);

  /* ---- 静态判据 ---- */
  p(/const freeSlots = require\('\.\.\/\.\.\/utils\/free-slots'\)/.test(js), '课表页未接入 free-slots 单一真源');
  p(!/wx\.|setStorage|getStorage/.test(stripJs(S.fn)), 'free-slots 不得碰 wx / storage');
  p(/data-tab="free"[^>]*catchtap="onCourseTab"/.test(wxml) && /本周空课/.test(wxml), '抽屉未渲染「本周空课」双段切换');
  p(/catchtap="onFreeGroup"/.test(wxml) && /catchtap="onCopyFreeSlot"/.test(wxml), '空课分组 / 单条复制缺入口');
  const tabBody = methodBody(js, 'onCourseTab');
  p(!!tabBody && /tab !== 'list' && tab !== 'free'/.test(tabBody), '双段切换缺白名单校验');
  const groupBody = methodBody(js, 'onFreeGroup');
  p(!!groupBody && /key !== 'ALL' && key !== 'A' && key !== 'B'/.test(groupBody), '空课分组缺白名单校验');
  p(!!groupBody && /freeSlots\.findFreeSlots/.test(groupBody), '分组切换未走 free-slots 纯函数');
  const copyBody = methodBody(js, 'onCopyFreeSlot');
  p(!!copyBody && /freeSlots\.buildFreeSlotText/.test(copyBody), '复制未走文案单一真源');
  p(!!copyBody && /wx\.setClipboardData/.test(copyBody) && /console\.error/.test(copyBody), '复制失败未 console.error + toast（M3）');
  const closeBody = methodBody(js, 'onCourseClose');
  p(!!closeBody && /courseTab: 'list'/.test(closeBody) && /freeGroup: 'ALL'/.test(closeBody), '关抽屉未复位段与分组');
  p(/this\._freeBase = \{ courses: courses \|\| \[\], dates, periods \}/.test(js), '_build 未存空课真源基线');
  p(/courseTab: 'list',\s*freeGroup: 'ALL',\s*freeSlots: freeOf\('ALL'\)/.test(js), '_build 未按 ALL 派生并复位');

  /* ---- 纯函数回放 ---- */
  let fn = null;
  try { fn = loadFn(S.fn); } catch (e) { out.push('free-slots 加载失败：' + e.message); }
  const courses = [
    { dayOfWeek: 1, period: 1, groupScope: '', movedOut: false, isHoliday: false },       // 周一1节 全体课占位
    { dayOfWeek: 2, period: 1, groupScope: 'B', movedOut: false, isHoliday: false },       // 周二1节 仅B组占位
    { dayOfWeek: 3, period: 1, groupScope: '', movedOut: true, isHoliday: false },         // 周三1节 调出不占位
    { dayOfWeek: 4, period: 1, groupScope: '', movedOut: false, isHoliday: true }          // 周四1节 节假日不占位
  ];
  const dates = [
    { dow: 1, short: '周一', day: '14', isHoliday: false },
    { dow: 2, short: '周二', day: '15', isHoliday: false },
    { dow: 3, short: '周三', day: '16', isHoliday: false },
    { dow: 4, short: '周四', day: '17', isHoliday: false },
    { dow: 5, short: '周五', day: '18', isHoliday: true }
  ];
  const periods = [{ p: 1 }];
  const before = JSON.stringify({ courses, dates, periods });
  if (fn) {
    const all = fn.findFreeSlots(courses, dates, periods, 'ALL');
    // ALL：周一被全体课占；周二 B 组课在 ALL 下也占位；周三调出、周四节假日课不占位；周五放假日整天不出
    p(all.length === 2 && all[0].dow === 3 && all[1].dow === 4, 'ALL 分组空课口径错误（调出/节假日应空、放假日不出）');
    const a = fn.findFreeSlots(courses, dates, periods, 'A');
    // A 组：周二 B 组课不占位 ⇒ 周二为空；周三、周四仍空；周一被全体课占；周五不出
    p(a.length === 3 && a.some(s => s.dow === 2), 'A 组空课口径错误（B 组课不应占位）');
    const b = fn.findFreeSlots(courses, dates, periods, 'B');
    p(b.length === 2 && !b.some(s => s.dow === 2), 'B 组空课口径错误（B 组课应占位）');
    p(fn.findFreeSlots(courses, dates, periods, 'HACK').length === all.length, '分组参数未按 ALL 兜底');
    p(/第8周 · 周三 第1节 · 空课/.test(fn.buildFreeSlotText(all[0], 8)), '复制文案缺周次/星期/节次/空课');
    p(fn.buildFreeSlotText(null, 8) === '', '无槽位复制文案未返回空串');
    p(JSON.stringify({ courses, dates, periods }) === before, 'findFreeSlots 污染了入参真源');
  }

  /* ---- 方法体回放 ---- */
  if (groupBody) {
    let patched = null;
    const c = {
      data: { freeGroup: 'ALL', freeSlots: [] },
      _freeBase: { courses, dates, periods },
      setData(o) { patched = o; }
    };
    const f = loadFn(RAW.fn).findFreeSlots;
    new Function('e', 'freeSlots', groupBody).call(c,
      { currentTarget: { dataset: { key: 'A' } } }, { findFreeSlots: f, buildFreeSlotText() { return ''; } });
    p(!!patched && patched.freeGroup === 'A' && patched.freeSlots.some(s => s.dow === 2),
      '回放：onFreeGroup 未按 A 组重算空课');
  }
  if (copyBody) {
    let clip = null;
    let toast = '';
    const slot = { key: 'f3-1', dow: 3, p: 1, short: '周三' };
    const c = { data: { week: 8, freeSlots: [slot] } };
    new Function('e', 'wx', 'util', 'freeSlots', copyBody).call(c,
      { currentTarget: { dataset: { id: 'f3-1' } } },
      { setClipboardData(o) { clip = o; o.success && o.success(); } },
      { toast(m) { toast = m; } },
      { buildFreeSlotText: (s, w) => '第' + w + '周 · ' + s.short + ' 第' + s.p + '节 · 空课' });
    p(!!clip && /第8周 · 周三 第1节/.test(clip.data) && /已复制/.test(toast), '回放：onCopyFreeSlot 未写剪贴板 / 未提示');
  }
  return out;
}

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const base = audit(RAW);
if (base.length) base.forEach(bad);
else ok('全部基础判据通过');

function mutate(label, key, from, to) {
  if (RAW[key].indexOf(from) < 0) { bad(label + '：变异锚点未命中'); return; }
  const S = Object.assign({}, RAW);
  S[key] = RAW[key].replace(from, to);
  const res = audit(S);
  if (res.length) ok(label + '：变异后翻红 ' + res.length + ' 项');
  else bad(label + '：变异后仍全绿（门禁失效）');
}
mutate('变异1 放假日仍出空课', 'fn', '    if (!d || d.isHoliday) return;', '    if (!d) return;');
mutate('变异2 调出/节假日课仍占位', 'fn', 'c && !c.movedOut && !c.isHoliday &&', 'c &&');
mutate('变异3 A/B 分组口径失效', 'fn', '    return !scope || scope === \'ALL\' || scope === group;', '    return true;');
mutate('变异4 双段切换无白名单', 'js', "if (tab !== 'list' && tab !== 'free') return;", '');
mutate('变异5 关抽屉不复位', 'js', "courseShow: false, courseScope: 'all', courseTab: 'list', freeGroup: 'ALL'", "courseShow: false, courseScope: 'all'");
mutate('变异6 复制失败静默', 'js', "fail: () => { console.error('[timetable] 复制空课时段失败'); util.toast('复制失败，请手动复制'); }", "fail: () => {}");
mutate('变异7 单条复制非 catchtap', 'wxml', 'data-id="{{item.key}}" catchtap="onCopyFreeSlot"', 'data-id="{{item.key}}" bindtap="onCopyFreeSlot"');

console.log(failed === 0 ? '✅ check-free-slots 全部通过' : '❌ check-free-slots 失败 ' + failed + ' 项');
process.exit(failed === 0 ? 0 : 1);
