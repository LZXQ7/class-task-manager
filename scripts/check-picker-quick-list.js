#!/usr/bin/env node
/**
 * 2026-12-31 方案1：排班选人弹层可选置顶 + 本周未排直选（manual / speech 双页同源）
 * ============================================================
 * 门禁做三件事：
 *   ① 行为：真跑 schedule-gaps.derivePickerQuickList，验证可选置顶/不可选沉底、
 *      本周已排次数升序稳排、三态计数、不改入参、空数组安全、非法 mode 回落；
 *   ② 静态：双页 wxml/wxss/js 与共享 board 编排严格同构，SWAP 模式自动隐藏且不动；
 *   ③ 变异：故意破坏纯函数或任一页接线，确认本门禁真的会红（M2 假绿防线）。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const stripXml = (s) => s.replace(/<!--[\s\S]*?-->/g, '');

let bad = 0;
const ok = (m) => console.log('PASS  ' + m);
const fail = (m) => { bad++; console.log('FAIL  ' + m); };
const p = (cond, m) => { if (cond) ok(m); else fail(m); };

const UTIL_PATH = 'miniprogram/pkg-manage/utils/schedule-gaps.js';
const BOARD_PATH = 'miniprogram/pkg-manage/utils/schedule-board-core.js';
const utilSrc = read(UTIL_PATH);
const boardSrc = stripJs(read(BOARD_PATH));
const G = require(path.join(ROOT, UTIL_PATH));

const PAGES = ['manual', 'speech'];
const S = {};
PAGES.forEach((key) => {
  S[key] = {
    js: stripJs(read('miniprogram/pkg-manage/' + key + '/index.js')),
    wxml: stripXml(read('miniprogram/pkg-manage/' + key + '/index.wxml')),
    wxss: read('miniprogram/pkg-manage/' + key + '/index.wxss')
  };
});

console.log('===== check-picker-quick-list：可选置顶 / 本周未排直选 / 双页同源 =====');

/* ① 纯函数行为回放 */
p(typeof G.derivePickerQuickList === 'function', '① util 导出 derivePickerQuickList');
const items = [
  { id: 1, name: '甲', disabled: false, badge: '' },
  { id: 2, name: '乙', disabled: true, badge: '已请假' },
  { id: 3, name: '丙', disabled: false, badge: '' },
  { id: 4, name: '丁', disabled: false, badge: '' },
  { id: 5, name: '戊', disabled: true, badge: '限 A 组' }
];
const hints = { 1: { week: 2 }, 3: { week: 1 }, 4: { week: 0 } };
const before = JSON.stringify(items);
const u = G.derivePickerQuickList(items, hints, 'unassigned');
p(u.counts.unassigned === 1 && u.counts.available === 3 && u.counts.all === 5,
  '① 三态计数正确（unassigned=1 / available=3 / all=5，实际 ' + JSON.stringify(u.counts) + '）');
p(u.list.length === 1 && u.list[0].id === 4, '① unassigned 仅本周 0 次且可选');
const av = G.derivePickerQuickList(items, hints, 'available');
p(av.list.length === 3 && av.list[0].id === 4 && av.list[1].id === 3 && av.list[2].id === 1,
  '① available 可选置顶且按本周次数升序稳排（4,3,1）');
const all = G.derivePickerQuickList(items, hints, 'all');
p(all.list.length === 5, '① all 全班可见');
p(all.list.slice(0, 3).every((x) => !x.disabled) && all.list.slice(3).every((x) => x.disabled),
  '① all 态可选严格置顶、不可选沉底');
p(all.list[3].id === 2 && all.list[4].id === 5, '① 不可选组内也按本周次数升序稳排（2,5）');
p(JSON.stringify(items) === before, '① 纯函数不改入参');
const empty = G.derivePickerQuickList([], {}, 'unassigned');
p(empty.list.length === 0 && empty.counts.all === 0, '① 空数组安全兜底');
p(G.derivePickerQuickList(items, hints, 'bogus').counts.unassigned === 1, '① 非法 mode 回落 unassigned');
/* ①b rework-1 真实回放：数组含 null/undefined 空元素时跳过不崩溃，防 weekOf(it) 裸读 it.id 抛 TypeError（M3） */
const withHoles = [null, undefined, items[0], null, items[3]];
const holesBefore = JSON.stringify(withHoles);
['unassigned', 'available', 'all'].forEach((mode) => {
  const r = G.derivePickerQuickList(withHoles, hints, mode);
  p(r.list.every((x) => x && x.id != null) && r.counts.all === 2,
    '①b 含 null/undefined 空元素 mode=' + mode + ' 跳过不崩溃且计数正确（all=' + r.counts.all + '）');
});
p(JSON.stringify(withHoles) === holesBefore, '①b 含空元素入参不被修改');

/* ② 共享编排与双页接线（严格同构） */
p(/function switchPickerQuickMode\(/.test(boardSrc), '② board 导出 switchPickerQuickMode');
p(/quickInit\.counts\.unassigned > 0 \? 'unassigned' : 'available'/.test(boardSrc),
  '② 打开时 unassigned 为 0 自动平滑回落 available');
p(/pickerQuickList: \[\]/.test(boardSrc) && /page\._pickerHints = null;/.test(boardSrc),
  '② SWAP 分支清空直点列表与提示缓存');
p(/if \(page\.data\.pickerMode === 'SWAP'\) return;/.test(boardSrc),
  '② 三态切换在 SWAP 模式直接返回（解耦防冲突）');
PAGES.forEach((key) => {
  const s = S[key];
  const tag = '② ' + key;
  p(/onPickerQuickMode\(e\) \{ board\.switchPickerQuickMode\(this, e\); \}/.test(s.js), tag + ' 三态切换接线');
  p(/onPickQuickMember\(e\)/.test(s.js) && /this\.onPickMember\(e\)/.test(s.js), tag + ' 直点复用 onPickMember 校验');
  p(/wx:if="\{\{pickerMode !== 'SWAP'\}\}" class="pk-quick"/.test(s.wxml), tag + ' 选人弹层仅在 ADD/REASSIGN 显示直点区');
  p(/data-mode="unassigned"/.test(s.wxml) && /data-mode="available"/.test(s.wxml) && /data-mode="all"/.test(s.wxml),
    tag + ' 三态轻胶囊齐全');
  p(/catchtap="onPickerQuickMode"/.test(s.wxml) && /catchtap="onPickQuickMember"/.test(s.wxml),
    tag + ' 胶囊与直点列表事件接线');
  p(/<scroll-view class="pk-quick-list" scroll-y="\{\{true\}\}">/.test(s.wxml), tag + ' 显式固定高度 scroll-view');
  p(/\.pk-quick-list\s*\{[^}]*height:\s*360rpx/.test(s.wxss), tag + ' 直点列表显式固定高度');
  p(/\.pk-quick-row\.off\s*\{[^}]*opacity/.test(s.wxss), tag + ' 不可选行沉底灰显');
  p(/page-style="\{\{[^}]*pickerShow/.test(s.wxml), tag + ' 保留 page-meta 锁滚');
  p(/<name-autocomplete/.test(s.wxml), tag + ' 保留原拼音搜索框');
});

/* ③ 反向变异自证：破坏后本门禁必须会红 */
function mutate(src, from, to) {
  if (src.indexOf(from) < 0) return src;
  return src.replace(from, to);
}
const reqForUtil = (id) => (id.indexOf('member-search') >= 0
  ? require(path.join(ROOT, 'miniprogram/utils/member-search.js')) : require(id));
function runMutant(src, fn, args) {
  const box = { module: { exports: {} }, exports: {}, require: reqForUtil };
  vm.runInNewContext(src, box, { filename: 'schedule-gaps-mutant.js' });
  return box.module.exports[fn].apply(null, args);
}
const mSort = mutate(utilSrc,
  '.sort((a, b) => (Number(a.off) - Number(b.off)) || (a.w - b.w) || (a.i - b.i))', '.sort((a, b) => a.i - b.i)');
if (mSort === utilSrc) fail('③ 变异锚点未命中：可选置顶排序');
else p(!runMutant(mSort, 'derivePickerQuickList', [items, hints, 'all']).list.slice(0, 3).every((x) => !x.disabled),
  '③ 变异自证：去掉可选置顶 → 沉底顺序回退 → 本门禁会红');
const mFilter = mutate(utilSrc, 'if (x.off) return false;', 'if (false) return false;');
if (mFilter === utilSrc) fail('③ 变异锚点未命中：不可选过滤');
else p(runMutant(mFilter, 'derivePickerQuickList', [items, hints, 'unassigned']).list.length !== 1,
  '③ 变异自证：放开不可选过滤 → unassigned 计数变化 → 本门禁会红');
const mFallback = mutate(boardSrc,
  "quickInit.counts.unassigned > 0 ? 'unassigned' : 'available'", "'unassigned'");
if (mFallback === boardSrc) fail('③ 变异锚点未命中：回落 available');
else p(!/quickInit\.counts\.unassigned > 0 \? 'unassigned' : 'available'/.test(mFallback),
  '③ 变异自证：去掉空屏回落 → 本门禁会红');
PAGES.forEach((key) => {
  const wxml = S[key].wxml;
  const mXml = mutate(wxml, "wx:if=\"{{pickerMode !== 'SWAP'}}\" class=\"pk-quick\"", 'class="pk-quick"');
  if (mXml === wxml) fail('③ 变异锚点未命中：' + key + ' SWAP 隐藏');
  else p(!/wx:if="\{\{pickerMode !== 'SWAP'\}\}" class="pk-quick"/.test(mXml),
    '③ 变异自证：' + key + ' SWAP 未隐藏 → 本门禁会红');
});
const mHoles = mutate(utilSrc,
  'const arr = (Array.isArray(items) ? items : []).filter((it) => it != null);',
  'const arr = Array.isArray(items) ? items : [];');
if (mHoles === utilSrc) fail('③ 变异锚点未命中：空元素过滤');
else {
  let crashed = false;
  try { runMutant(mHoles, 'derivePickerQuickList', [withHoles, hints, 'all']); }
  catch (e) { crashed = e && e.name === 'TypeError'; }
  p(crashed, '③ 变异自证：去掉空元素过滤 → weekOf(null) 抛 TypeError 崩溃 → 本门禁会红');
}

console.log(bad === 0 ? '✅ check-picker-quick-list 全部通过' : '❌ check-picker-quick-list 失败 ' + bad + ' 项');
process.exit(bad === 0 ? 0 : 1);
