#!/usr/bin/env node
/**
 * 2027-01-02 方案1：值日/演讲排班双向对调直选列表与按日快筛（manual / speech 双页同源）
 * ============================================================
 * ① 行为：真跑 schedule-gaps.deriveSwapQuickView 与 vm 真加载 schedule-board-core，
 *    验证按日 tabs 派生、搜索联动、切日、ADD/REASSIGN 与关闭弹层复位、SWAP 既有契约不变；
 * ② 静态：双页 wxml/wxss/js 与共享编排严格同构，dataset 非法下标/空 id fail-closed；
 * ③ 变异：故意破坏纯函数或任一接线，确认本门禁真的会红（M2 假绿防线）。
 * 用法：node scripts/check-swap-quick-view.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const stripXml = (s) => s.replace(/<!--[\s\S]*?-->/g, '');

let bad = 0;
const ok = (m) => console.log('PASS  ' + m);
const fail = (m) => { bad++; console.log('FAIL  ' + m); };
const p = (cond, m) => { if (cond) ok(m); else fail(m); };

const GAPS_PATH = 'miniprogram/pkg-manage/utils/schedule-gaps.js';
const BOARD_PATH = 'miniprogram/pkg-manage/utils/schedule-board-core.js';
const gapsSrc = read(GAPS_PATH);
const boardSrc = stripJs(read(BOARD_PATH));
const G = require(path.join(ROOT, GAPS_PATH));
const MS = require(path.join(ROOT, 'miniprogram/utils/member-search.js'));
const UTIL = { toast() {}, confirm: () => Promise.resolve(true) };

function loadGaps(src) {
  const box = { module: { exports: {} }, exports: {}, require: (id) => (String(id).indexOf('member-search') >= 0 ? MS : require(id)) };
  vm.runInNewContext(src, box, { filename: 'schedule-gaps.js' });
  return box.module.exports;
}
function loadBoard(src, gaps) {
  const box = {
    module: { exports: {} }, exports: {}, console,
    Object, String, Array, Number, Set, Math, Date, RegExp, JSON,
    require: (id) => {
      if (String(id).indexOf('member-search') >= 0) return MS;
      if (String(id).indexOf('schedule-gaps') >= 0) return gaps || G;
      return UTIL;
    }
  };
  vm.runInNewContext(src, box, { filename: 'schedule-board-core.js' });
  return box.module.exports;
}

const PAGES = ['manual', 'speech'];
const S = {};
PAGES.forEach((key) => {
  S[key] = {
    js: stripJs(read('miniprogram/pkg-manage/' + key + '/index.js')),
    wxml: stripXml(read('miniprogram/pkg-manage/' + key + '/index.wxml')),
    wxss: read('miniprogram/pkg-manage/' + key + '/index.wxss')
  };
});

console.log('===== check-swap-quick-view：SWAP 按日快筛与直选列表 / 双页同源 =====');

/* ① 纯函数行为回放 */
p(typeof G.deriveSwapQuickView === 'function', '① util 导出 deriveSwapQuickView');
const cands = [
  { id: 1, name: '甲', where: '周一 第1节', dayKey: '2026-12-21', dayLabel: '周一 12-21' },
  { id: 2, name: '乙', where: '周一 第3节', dayKey: '2026-12-21', dayLabel: '周一 12-21' },
  { id: 3, name: '丙', where: '周二 第2节', dayKey: '2026-12-22', dayLabel: '周二 12-22' },
  null, undefined, { name: '无 id' }, { id: 0, name: '零 id' }, { id: 'x', name: '非法 id' }
];
const candsBefore = JSON.stringify(cands);
const v = G.deriveSwapQuickView(cands, 'ALL');
p(v.tabs.length === 3 && v.tabs[0].key === 'ALL' && v.tabs[0].count === 3,
  '① tabs = 全部 + 有课日，首项 ALL 计数 3（实际 ' + JSON.stringify(v.tabs) + '）');
p(v.tabs[1].key === '2026-12-21' && v.tabs[1].count === 2 && v.tabs[2].key === '2026-12-22' && v.tabs[2].count === 1,
  '① 有课日 tabs 按首次出现顺序、计数正确');
p(v.list.length === 3 && v.dayKey === 'ALL', '① ALL 态返回全部 3 个合法候选');
const vDay = G.deriveSwapQuickView(cands, '2026-12-21');
p(vDay.dayKey === '2026-12-21' && vDay.list.length === 2 && vDay.list.every((x) => x.dayKey === '2026-12-21'),
  '① 按日筛选仅返回当日 2 人');
const vBad = G.deriveSwapQuickView(cands, '2099-01-01');
p(vBad.dayKey === 'ALL' && vBad.list.length === 3, '① 非法 dayKey 回落 ALL');
p(JSON.stringify(cands) === candsBefore, '① 纯函数不改入参');
const vEmpty = G.deriveSwapQuickView([], 'ALL');
p(vEmpty.tabs.length === 1 && vEmpty.tabs[0].count === 0 && vEmpty.list.length === 0, '① 空数组安全兜底');
/* ①b 与 derivePickerQuickList 严格隔离：deriveSwapQuickView 不消费 pickerQuick* 字段 */
p(typeof G.derivePickerQuickList === 'function' && v.list.every((x) => x.disabled === undefined),
  '①b SWAP 快筛独立于 ADD/REASSIGN 可选置顶逻辑');

/* ② 共享编排真实回放 */
const B = loadBoard(boardSrc, G);
p(typeof B.switchSwapQuickDay === 'function' && typeof B.resetSwapQuick === 'function', '② board 导出 switchSwapQuickDay / resetSwapQuick');
p(/pickerQuickList: \[\]/.test(boardSrc) && /page\._pickerHints = null;/.test(boardSrc),
  '② SWAP 分支严守 pickerQuickList=[] 与 _pickerHints=null 契约');

const CFG = {
  memberRowId: 'dutyId', pickerIdKey: 'pickerDutyId', swapRowKey: 'dutyId',
  swapWhereLabel: (d, s) => '周' + d.weekday + ' 第' + s.period + '节',
  swapDayLabel: (d) => '周' + d.weekday + ' ' + String(d.date).slice(5),
  swapTitle: (day, s) => '双向对调 · ' + day.weekdayText + ' ' + s.period,
  pickTitle: (mode, day, s) => '添加值日 · ' + day.weekdayText + ' ' + s.period
};
const DAY1 = [
  { sessionId: 10, period: 1, groupScope: 'A', members: [{ dutyId: 101, memberId: 1, name: '甲', groupTag: 'A' }] },
  { sessionId: 11, period: 3, groupScope: 'A', members: [{ dutyId: 102, memberId: 2, name: '乙', groupTag: 'A' }, { dutyId: 103, memberId: 3, name: '丙', groupTag: 'A' }] }
];
const DAY2 = [
  { sessionId: 12, period: 2, groupScope: 'A', members: [{ dutyId: 104, memberId: 4, name: '丁', groupTag: 'A' }] }
];
function mkPage() {
  return {
    data: Object.assign(B.initData(), {
      days: [{ date: '2026-12-21', weekday: 1, weekdayText: '周一', sessions: [DAY1[0]] }],
      daysRaw: [
        { date: '2026-12-21', weekday: 1, sessions: DAY1 },
        { date: '2026-12-22', weekday: 2, sessions: DAY2 }
      ],
      roster: [{ id: 1, name: '甲', groupTag: 'A' }, { id: 5, name: '戊', groupTag: 'A' }]
    }),
    setData(patch) { Object.assign(this.data, patch); }
  };
}
const page = mkPage();
B.openPicker(page, 'SWAP', '2026-12-21', 10, 101, CFG);
p(page.data.pickerMode === 'SWAP' && page.data.swapDayKey === 'ALL', '② openPicker(SWAP) 初始化 swapDayKey=ALL');
p(page.data.swapDayTabs.length === 3 && page.data.swapQuickList.length === 3,
  '② openPicker(SWAP) 派生 全部+2 个有课日 tabs 与 3 个候选（实际 tabs=' + page.data.swapDayTabs.length + ' list=' + page.data.swapQuickList.length + '）');
p(page.data.pickerQuickList.length === 0 && page._pickerHints === null, '② SWAP 分支既有直选列表与提示缓存仍清空');
p(page.data.swapQuickList.every((x) => x.dayKey && x.dayLabel && x.where),
  '② 每个候选附 dayKey / dayLabel / where');
B.switchSwapQuickDay(page, { currentTarget: { dataset: { key: '2026-12-22' } } });
p(page.data.swapDayKey === '2026-12-22' && page.data.swapQuickList.length === 1 && page.data.swapQuickList[0].name === '丁',
  '② 切按日胶囊仅保留当日候选「丁」');
B.switchSwapQuickDay(page, { currentTarget: { dataset: { key: '2099-01-01' } } });
p(page.data.swapDayKey === 'ALL' && page.data.swapQuickList.length === 3, '② 非法 dayKey 回落 ALL');
page.setData({ kw: '丁' });
B.filterPicker(page);
p(page.data.swapDayKey === 'ALL' && page.data.swapQuickList.length === 1 && page.data.swapQuickList[0].name === '丁',
  '② 搜索与按日快筛同源联动（搜「丁」直选列表同步收窄）');
page.setData({ kw: '' });
B.filterPicker(page);
B.switchSwapQuickDay(page, { currentTarget: { dataset: { key: '2026-12-21' } } });
p(page.data.swapDayKey === '2026-12-21', '② 切日态就位，供复位校验');
B.resetSwapQuick(page);
p(page.data.swapDayKey === 'ALL' && page.data.swapDayTabs.length === 0 && page.data.swapQuickList.length === 0,
  '② resetSwapQuick 复位按日快筛态');
B.openPicker(page, 'ADD', '2026-12-21', 10, 0, CFG);
p(page.data.pickerMode === 'ADD' && page.data.swapDayTabs.length === 0 && page.data.swapQuickList.length === 0
  && page.data.pickerQuickList.length > 0,
  '② ADD/REASSIGN 复位 SWAP 态且原有 pickerQuickList 正常工作');
const guardPage = mkPage();
guardPage.data.pickerMode = 'ADD';
guardPage.setData({ swapDayKey: 'ALL' });
B.switchSwapQuickDay(guardPage, { currentTarget: { dataset: { key: '2026-12-21' } } });
p(guardPage.data.swapQuickList.length === 0, '② switchSwapQuickDay 在 ADD 模式直接返回不串扰');

/* ③ 双页静态契约 */
PAGES.forEach((key) => {
  const s = S[key];
  const tag = '③ ' + key;
  p(/onPickerSwapDay\(e\) \{ board\.switchSwapQuickDay\(this, e\); \}/.test(s.js), tag + ' 按日切换接线');
  p(/onPickSwapQuick\(e\)/.test(s.js) && /if \(!\/\^\\d\+\$\/\.test\(s\) \|\| !Number\(s\)\) return;/.test(s.js)
    && /this\.onPickMember\(e\)/.test(s.js), tag + ' 直选复用 onPickMember 且 dataset 非法下标/空 id fail-closed');
  p(/onPickerClose\(\) \{ board\.resetSwapQuick\(this\); this\.setData\(\{ pickerShow: false \}\); \}/.test(s.js),
    tag + ' 关闭弹层复位');
  p(/swapDayLabel:/.test(s.js), tag + ' CFG 提供按日标签');
  p(/wx:if="\{\{pickerMode === 'SWAP'\}\}" class="pk-quick"/.test(s.wxml), tag + ' SWAP 直选区仅在 SWAP 显示');
  p(/data-key="\{\{item\.key\}\}"[\s\S]{0,120}catchtap="onPickerSwapDay"/.test(s.wxml), tag + ' 按日胶囊事件接线');
  p(/wx:for="\{\{swapQuickList\}\}"[\s\S]{0,160}data-id="\{\{item\.id\}\}"[\s\S]{0,120}catchtap="onPickSwapQuick"/.test(s.wxml),
    tag + ' 直选列表展示姓名与 where 并复用提交流程');
  p(/\{\{item\.where\}\}/.test(s.wxml), tag + ' 直选列表展示所在课次 where');
  p(/<name-autocomplete/.test(s.wxml) && /page-style="\{\{[^}]*pickerShow/.test(s.wxml),
    tag + ' 保留顶部搜索与 page-meta 锁滚（不增 bottom-sheet）');
  p(/\.pk-swap-tab\.on\s*\{[^}]*font-weight:\s*600/.test(s.wxss) && /\.pk-swap-tabs\s*\{[^}]*flex-wrap:\s*wrap/.test(s.wxss),
    tag + ' 按日胶囊样式与换行');
});

/* ④ 反向变异自证 */
function mutate(src, from, to) {
  if (src.indexOf(from) < 0) return null;
  return src.replace(from, to);
}
const mFilter = mutate(gapsSrc,
  "return /^\\d+$/.test(s) && Number(s) > 0;", 'return true;');
if (!mFilter) fail('④ 变异锚点未命中：纯函数无效项过滤');
else p(loadGaps(mFilter).deriveSwapQuickView(cands, 'ALL').list.length !== 3,
  '④ 变异自证：放开无效项过滤 → 产出脏候选 → 本门禁会红');
const mFallback = mutate(gapsSrc,
  "const key = raw === 'ALL' || seen[raw] ? raw : 'ALL';", 'const key = raw;');
if (!mFallback) fail('④ 变异锚点未命中：非法 dayKey 回落');
else p(loadGaps(mFallback).deriveSwapQuickView(cands, '2099-01-01').list.length !== 3,
  '④ 变异自证：去掉非法 dayKey 回落 → 空列表 → 本门禁会红');
const mDayKey = mutate(boardSrc,
  "dayKey: d.date != null ? String(d.date) : '',", 'dayKey: \'\',');
if (!mDayKey) fail('④ 变异锚点未命中：候选 dayKey 附加');
else {
  const bp = mkPage();
  loadBoard(mDayKey, G).openPicker(bp, 'SWAP', '2026-12-21', 10, 101, CFG);
  p(bp.data.swapDayTabs.length !== 3, '④ 变异自证：候选不带 dayKey → 有课日 tabs 消失 → 本门禁会红');
}
const mSync = mutate(boardSrc,
  "if (page.data.pickerMode === 'SWAP') {\n    const view = gaps.deriveSwapQuickView(list, page.data.swapDayKey);",
  "if (false) {\n    const view = gaps.deriveSwapQuickView(list, page.data.swapDayKey);");
if (!mSync) fail('④ 变异锚点未命中：filterPicker SWAP 同步刷新');
else {
  const bp = mkPage();
  loadBoard(mSync, G).openPicker(bp, 'SWAP', '2026-12-21', 10, 101, CFG);
  p(bp.data.swapQuickList.length === 0, '④ 变异自证：去掉 SWAP 同步刷新 → 直选列表为空 → 本门禁会红');
}
const mGuard = mutate(boardSrc,
  "function switchSwapQuickDay(page, e) {\n  if (page.data.pickerMode !== 'SWAP') return;",
  'function switchSwapQuickDay(page, e) {');
if (!mGuard) fail('④ 变异锚点未命中：switchSwapQuickDay SWAP 守卫');
else {
  const bp = mkPage();
  bp.data.pickerMode = 'ADD';
  bp.data.list = [{ id: 9, name: '戊', dayKey: '2026-12-21', dayLabel: '周一 12-21' }];
  loadBoard(mGuard, G).switchSwapQuickDay(bp, { currentTarget: { dataset: { key: '2026-12-21' } } });
  p(bp.data.swapQuickList.length > 0, '④ 变异自证：去掉 SWAP 守卫 → ADD 模式被污染 → 本门禁会红');
}
PAGES.forEach((key) => {
  const wxml = S[key].wxml;
  const mXml = mutate(wxml, "wx:if=\"{{pickerMode === 'SWAP'}}\" class=\"pk-quick\"", 'class="pk-quick"');
  if (!mXml) fail('④ 变异锚点未命中：' + key + ' SWAP 显示条件');
  else p(!/wx:if="\{\{pickerMode === 'SWAP'\}\}" class="pk-quick"/.test(mXml),
    '④ 变异自证：' + key + ' SWAP 直选区未隔离 → 本门禁会红');
  const js = S[key].js;
  const mJs = mutate(js,
    "if (!/^\\d+$/.test(s) || !Number(s)) return;", '');
  if (!mJs) fail('④ 变异锚点未命中：' + key + ' dataset 严格校验');
  else p(!/if \(!\/\^\\d\+\$\/\.test\(s\) \|\| !Number\(s\)\) return;/.test(mJs),
    '④ 变异自证：' + key + ' 去掉 dataset 校验 → 空 id 串扰 → 本门禁会红');
});

console.log(bad === 0 ? '✅ check-swap-quick-view 全部通过' : '❌ check-swap-quick-view 失败 ' + bad + ' 项');
process.exit(bad === 0 ? 0 : 1);
