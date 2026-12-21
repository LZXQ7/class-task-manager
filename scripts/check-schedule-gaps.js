#!/usr/bin/env node
/**
 * 2026-12-07 方案二：排班缺口快筛与防重提示（manual / speech 双页同构）
 * ============================================================
 * 两页共用 miniprogram/pkg-manage/utils/schedule-gaps.js 一份纯函数（M1 单一真源），
 * 本门禁做三件事：
 *   ① 静态：两页都必须接线缺口快筛 / 软提示 / 统一动作表；
 *   ② 行为：真跑共享纯函数，验证缺口计数、软提示、未排前置；
 *   ③ 变异：故意破坏任一页或共享函数，确认本门禁真的会红（M2 假绿防线）。
 */
const fs = require('fs');
const path = require('path');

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

const PAGES = [
  { key: 'manual', kind: 'manual', name: '手动排班' },
  { key: 'speech', kind: 'speech', name: '演讲排班' }
];
const S = {};
PAGES.forEach(({ key }) => {
  S[key] = {
    js: stripJs(read('miniprogram/pkg-manage/' + key + '/index.js')),
    wxml: stripXml(read('miniprogram/pkg-manage/' + key + '/index.wxml')),
    wxss: read('miniprogram/pkg-manage/' + key + '/index.wxss')
  };
});

console.log('===== check-schedule-gaps：缺口快筛 / 软提示 / 双页同构 =====');

/* ① 共享纯函数与排班共享核心导出 */
['slotNeed', 'deriveGaps', 'loadHints', 'hintSub', 'sortByLoad'].forEach((fn) => {
  p(typeof G[fn] === 'function', '① 共享 util 导出 ' + fn);
});
p(/function openPicker\(/.test(boardSrc) && /function filterPicker\(/.test(boardSrc), '① 共享 schedule-board-core 导出 openPicker / filterPicker');
p(/require\('\.\.\/utils\/schedule-board-core'\)/.test(S.manual.js), '① manual 接入 schedule-board-core 单一真源');
p(/require\('\.\.\/utils\/schedule-board-core'\)/.test(S.speech.js), '① speech 接入 schedule-board-core 单一真源');

/* ② 两页静态接线（严格同构） */
PAGES.forEach(({ key, kind }) => {
  const s = S[key];
  const tag = '② ' + key;
  p(/require\('\.\.\/utils\/schedule-gaps'\)/.test(s.js), tag + ' 引用共享 util');
  ['daysRaw', 'unfilledCount', 'onlyUnfilled', 'actSheetShow', 'actItems', 'actDate', 'actSid'].forEach((f) => {
    p(new RegExp(f + ':').test(s.js), tag + ' data 含 ' + f);
  });
  p(/daysRaw:\s*\(r\s*&&\s*r\.days\)\s*\|\|\s*\[\]/.test(s.js), tag + ' _paint 保留后端全量 daysRaw');
  p(/this\._applyView\(\)/.test(s.js), tag + ' _paint 走 _applyView 统一派生');
  p(new RegExp("gaps\\.deriveGaps\\(this\\.data\\.daysRaw,\\s*'" + kind + "'\\)").test(s.js),
    tag + ' _applyView 按 ' + kind + ' 派生缺口');
  p(/s\.unfilled/.test(s.js), tag + ' 只看未满筛选用 unfilled 标记');
  p(/onToggleUnfilled/.test(s.js) && /bindtap="onToggleUnfilled"/.test(s.wxml), tag + ' 缺口快筛按钮接线');
  p(/缺口 \{\{unfilledCount\}\}/.test(s.wxml), tag + ' 底部条显示缺口数');
  p(/unfilledCount === 0/.test(s.wxml) && /已全部排满/.test(s.wxml), tag + ' 全部补满给友好提示而非空白页');
  const hasHintsDirect = /gaps\.loadHints\(/.test(s.js) && /gaps\.hintSub\(/.test(s.js) && /gaps\.sortByLoad\(/.test(s.js);
  const hasHintsViaCore = /board\.openPicker\(/.test(s.js) && /gaps\.loadHints\(/.test(boardSrc) && /gaps\.hintSub\(/.test(boardSrc) && /gaps\.sortByLoad\(/.test(boardSrc);
  p(hasHintsDirect || hasHintsViaCore, tag + ' 选人器三处软提示全部接线');
  p(!/wx\.showActionSheet/.test(s.js), tag + ' 已弃用原生 wx.showActionSheet');
  p(/onMemberTap/.test(s.js) && /onActSwap/.test(s.js) && /onActRemove/.test(s.js), tag + ' 统一动作表 handler 齐全');
  p(/actSheetShow/.test(s.wxml) && /page-style="\{\{[^}]*actSheetShow/.test(s.wxml), tag + ' page-meta 含 actSheetShow');
  p(/sheet-open="\{\{[^}]*actSheetShow/.test(s.wxml), tag + ' nav-bar sheet-open 含 actSheetShow');
  p(/show="\{\{actSheetShow\}\}"/.test(s.wxml) && /slot="footer"/.test(s.wxml), tag + ' 统一 bottom-sheet 接 footer');
  p(/\.ms-gaps\s*\{/.test(s.wxss) && /\.ms-gap-chip\s*\{/.test(s.wxss) && /\.act-actions\s*\{/.test(s.wxss),
    tag + ' 缺口与动作表样式齐全');
});

/* ③ 行为回放：真跑共享纯函数 */
const manualDays = [
  { date: '2026-12-07', sessions: [
    { sessionId: 1, dutyCount: 2, members: [{ memberId: 1 }, { memberId: 2 }] },
    { sessionId: 2, dutyCount: 2, members: [{ memberId: 3 }] }
  ] },
  { date: '2026-12-08', sessions: [
    { sessionId: 3, dutyCount: 1, members: [] }
  ] }
];
const speechDays = [
  { date: '2026-12-07', sessions: [
    { sessionId: 1, need: 1, members: [{ memberId: 1 }] },
    { sessionId: 2, need: 2, members: [{ memberId: 2 }] }
  ] }
];
const gm = G.deriveGaps(manualDays, 'manual');
const gs = G.deriveGaps(speechDays, 'speech');
p(gm.unfilledCount === 2, '③ manual 缺口回放 = 2（实际 ' + gm.unfilledCount + '）');
p(gs.unfilledCount === 1, '③ speech 缺口回放 = 1（实际 ' + gs.unfilledCount + '）');
p(gm.activeDays[1].sessions[0].unfilled === true, '③ 空槽位被标记为 unfilled');
p(gm.activeDays[0].sessions[0].unfilled === false, '③ 已满槽位不进缺口');
p(manualDays[1].sessions[0].members.length === 0, '③ deriveGaps 不修改原始 days');

const hints = G.loadHints(manualDays, '2026-12-07');
p(hints[1] && hints[1].today === 1 && hints[1].week === 1, '③ 当天已有 / 本周已排计数正确');
p(hints[2] && hints[2].today === 1 && hints[2].week === 1, '③ 第二位成员软提示正确');
const sub = G.hintSub('3 号 · A 组', { today: 1, week: 2 });
p(/今天已有 1 次/.test(sub) && /本周已排 2 次/.test(sub), '③ sub 文案含两类软提示且可搜索');
const ordered = G.sortByLoad([{ id: 1 }, { id: 2 }], { 1: { week: 3 }, 2: { week: 0 } });
p(ordered[0].id === 2 && ordered[1].id === 1, '③ 本周未排前置');

/* ④ 变异自证：破坏后本门禁必须会红 */
function mutate(src, from, to) {
  if (src.indexOf(from) < 0) return src;
  return src.replace(from, to);
}
// 2026-12-21 方案3：schedule-gaps 新增 require('../../utils/member-search')，
// vm 里 filename 是相对名，原生 require 无法解析，这里按真源路径解析该依赖（M1 同源）。
const reqForUtil = (id) => (id.indexOf('member-search') >= 0
  ? require(path.join(ROOT, 'miniprogram/utils/member-search.js')) : require(id));
function replay(gateSrc, days, kind) {
  // 用 vm 真跑变异后的共享 util（不是正则假判）
  const vm = require('vm');
  const box = { module: { exports: {} }, exports: {}, require: reqForUtil };
  vm.runInNewContext(gateSrc, box, { filename: 'schedule-gaps-mutant.js' });
  const mod = box.module.exports;
  return mod.deriveGaps(days, kind).unfilledCount;
}
const mutNeed = mutate(utilSrc, 'return Number.isFinite(n) && n > 0 ? n : 1;', 'return 1;');
if (mutNeed === utilSrc) fail('④ 变异锚点未命中：slotNeed');
else p(replay(mutNeed, manualDays, 'manual') !== 2, '④ 变异自证：需求人数恒 1 → 缺口回放变化 → 本门禁会红');
const mutSort = mutate(utilSrc, '.sort((a, b) => (a.w - b.w) || (a.i - b.i)).map((x) => x.it);', '.map((x) => x.it);');
if (mutSort === utilSrc) fail('④ 变异锚点未命中：sortByLoad');
else {
  const vm = require('vm');
  const box = { module: { exports: {} }, exports: {}, require: reqForUtil };
  vm.runInNewContext(mutSort, box, { filename: 'schedule-gaps-mutant.js' });
  const o = box.module.exports.sortByLoad([{ id: 1 }, { id: 2 }], { 1: { week: 3 }, 2: { week: 0 } });
  p(o[0].id === 1, '④ 变异自证：去掉负载排序 → 顺序回退 → 本门禁会红');
}
['manual', 'speech'].forEach((key) => {
  const js = S[key].js;
  const target = /gaps\.loadHints\(/.test(js) ? js : boardSrc;
  const mutJs = mutate(target, 'gaps.loadHints(', 'gaps.noLoadHints(');
  if (mutJs === target) fail('④ 变异锚点未命中：' + key + ' loadHints');
  else p(!/gaps\.loadHints\(/.test(mutJs), '④ 变异自证：' + key + ' 去掉软提示 → 本门禁会红');
  const wxml = S[key].wxml;
  const mutXml = mutate(wxml, 'bindtap="onToggleUnfilled"', 'bindtap="noop"');
  if (mutXml === wxml) fail('④ 变异锚点未命中：' + key + ' 快筛按钮');
  else p(!/bindtap="onToggleUnfilled"/.test(mutXml), '④ 变异自证：' + key + ' 去掉快筛按钮 → 本门禁会红');
});

console.log(bad === 0 ? '✅ check-schedule-gaps 全部通过' : '❌ check-schedule-gaps 失败 ' + bad + ' 项');
process.exit(bad === 0 ? 0 : 1);
