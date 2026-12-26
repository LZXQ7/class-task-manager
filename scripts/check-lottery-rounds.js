#!/usr/bin/env node
/**
 * 门禁：随机抽奖轮次标签归档 + 一键复制全部中奖清单（2026-12-25 方案1）
 * 静态接线 + 纯函数确定性回放 + 页面方法回放 + 内存变异自证（M2/M5）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const RT_SRC = read('miniprogram/pkg-tools/utils/random-tools.js');
const PAGE_JS = read('miniprogram/pkg-tools/tool-lottery/index.js');
const PAGE_WXML = read('miniprogram/pkg-tools/tool-lottery/index.wxml');

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const check = (c, m) => { if (c) ok(m); else bad(m); };

function loadUtil(src) {
  const sandbox = {
    module: { exports: {} }, exports: {}, console,
    wx: { getStorageSync: () => null, setStorageSync: () => {}, setClipboardData: () => {}, vibrateShort: () => {}, showToast: () => {} },
    Date, Math, Number, String, Object, Array
  };
  vm.runInNewContext(src, sandbox, { filename: 'random-tools.js' });
  return sandbox.module.exports;
}
const rt = loadUtil(RT_SRC);

function loadPage(src, rtStub, wxObj) {
  let def = null;
  const themeStub = { rootClass: () => '', mount() {}, unmount() {} };
  const sandbox = {
    module: { exports: {} },
    require: (p) => (p.indexOf('theme') >= 0 ? themeStub : rtStub),
    Page: (o) => { def = o; },
    Component: (o) => { def = o; },
    getApp: () => ({ globalData: {} }),
    wx: wxObj || { showToast() {}, setClipboardData() {}, navigateBack() {} },
    console
  };
  vm.runInNewContext(src, sandbox, { filename: 'lottery.js' });
  return def;
}
const page = loadPage(PAGE_JS, rt);
const mkCtx = (data) => ({
  data: Object.assign({}, data),
  setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); }
});

let clip = '', toast = '';
const wxStub = {
  showToast(o) { toast = o && o.title ? o.title : ''; },
  setClipboardData(o) { clip = o && o.data ? o.data : ''; }
};

console.log('===== check-lottery-rounds：抽奖轮次归档与全量复制 =====');

/* ① 静态接线 */
['autoRoundLabel', 'normalizeRoundLabel', 'appendLotteryRound', 'popLastLotteryRound',
  'lotteryGroups', 'lotterySummaryText', 'normalizeLotteryRounds'].forEach((k) => {
  check(typeof rt[k] === 'function', 'random-tools 导出纯函数 ' + k);
});
check(/catchtap="onRoundTagTap"/.test(PAGE_WXML) && /roundTagOpts/.test(PAGE_WXML)
  && /onRoundLabelInput/.test(PAGE_WXML) && /maxlength="12"/.test(PAGE_WXML), 'WXML 本轮标签快捷胶囊与短输入接线');
check(/catchtap="onCopyAll"/.test(PAGE_WXML) && /wx:key="key"/.test(PAGE_WXML)
  && /wx:key="roundNo"/.test(PAGE_WXML), 'WXML 复制全部中奖与唯一渲染键接线');
check(/rounds: \[\], roundGroups: \[\], roundLabel: ''/.test(PAGE_JS)
  && /rounds: \[\], roundGroups: \[\], roundLabel: ''/.test(PAGE_JS), '切源与重置清空轮次态');
check(!/AI|智能|模型/.test(PAGE_WXML + PAGE_JS), '界面文案零技术字眼');

/* ② 纯函数回放：两轮放回同人连中 */
const r0 = [{ id: 'm:1', name: '甲' }];
const pool = [{ id: 'm:1', name: '甲' }, { id: 'm:2', name: '乙' }];
let rounds = rt.appendLotteryRound([], { label: '', winners: pool, stamp: '2026-12-25 09:00' });
rounds = rt.appendLotteryRound(rounds, { label: '一等奖', winners: r0, stamp: '2026-12-25 09:05' });
check(rounds.length === 2 && rounds[0].label === '第 1 轮' && rounds[1].label === '一等奖'
  && rounds[0].roundNo === 1 && rounds[1].roundNo === 2, '留空自动记「第 N 轮」+ 自定义标签');
check(rt.normalizeRoundLabel('  一二三四五六七八九十甲乙丙  ', 3).length === 12, '标签 12 字上限');
const derived = rt.lotteryGroups(rounds);
const keys = [];
derived.groups.forEach((g) => g.rows.forEach((row) => keys.push(row.key)));
check(derived.groups[0].roundNo === 2 && derived.groups[1].roundNo === 1, '已中奖按轮次倒序分组');
check(keys.join(',') === '2_0,1_0,1_1' && new Set(keys).size === keys.length, '放回模式每条展示项 key 唯一');
check(derived.history.length === 3 && derived.history[0].id === 'm:1' && derived.history[2].id === 'm:2',
  '扁平 history 与轮次同源倒序派生');
const popped = rt.popLastLotteryRound(rounds);
check(popped.rounds.length === 1 && popped.last.label === '一等奖' && rounds.length === 2,
  '重抽仅弹最新整轮且入参零污染');
const summary = rt.lotterySummaryText(rounds, '随机抽奖中奖清单', '2026-12-25 09:10');
check(summary.indexOf('第 1 轮（2026-12-25 09:00）') >= 0
  && summary.indexOf('第2轮·一等奖（2026-12-25 09:05）') > 0
  && summary.indexOf('第1轮·第 1 轮') < 0
  && summary.indexOf('2. 乙') > 0 && summary.indexOf('1. 甲') > 0,
  '复制全部按轮次正序导出且自动轮次标题不重复拼接、自定义标签仍带「第N轮·」');
const legacy = rt.normalizeLotteryRounds({ history: [{ id: 'm:1', name: '甲' }, { id: 'm:2', name: '乙' }], stampText: '2026-12-25 08:00' });
check(legacy.length === 1 && legacy[0].label === '第 1 轮' && legacy[0].winners.length === 2,
  '旧缓存缺 rounds 平滑降级为单轮');
check(rt.normalizeLotteryRounds({ history: [{ id: '', name: '' }] }).length === 0, '空旧缓存降级为空轮次');

/* ③ 页面方法回放 */
const c1 = mkCtx({ rolling: false, roundLabel: '' });
page.onRoundTagTap.call(c1, { currentTarget: { dataset: { tag: '一等奖' } } });
check(c1.data.roundLabel === '一等奖', '点奖项标签写入本轮标签');
page.onRoundTagTap.call(c1, { currentTarget: { dataset: { tag: '一等奖' } } });
check(c1.data.roundLabel === '', '再点同一标签取消');
page.onRoundLabelInput.call(c1, { detail: { value: '一二三四五六七八九十甲乙丙丁' } });
check(c1.data.roundLabel.length === 12, '自定义标签输入截断 12 字');

clip = ''; toast = '';
const stubWx = { showToast(o) { toast = o && o.title ? o.title : ''; }, setClipboardData(o) { clip = o && o.data ? o.data : ''; } };
const stubRt = Object.assign({}, rt, { copyText: (t) => { clip = t; } });
const pageStub = loadPage(PAGE_JS, stubRt, stubWx);
const c2 = mkCtx({ rounds: [] });
pageStub.onCopyAll.call(c2);
check(toast === '还没有中奖记录' && clip === '', '无轮次时复制全部提示空态');
toast = ''; clip = '';
pageStub.onCopyAll.call(Object.assign(c2, { data: { rounds } }));
check(clip === rt.lotterySummaryText(rounds, '随机抽奖中奖清单'), '复制全部导出整场清单');

// 不放回两轮不重复夹具（R1:[乙] + R2:[甲] → 重抽 R2 后仅剩 m:2）
const noRepeatRounds = rt.appendLotteryRound(
  rt.appendLotteryRound([], { label: '第 1 轮', winners: [{ id: 'm:2', name: '乙' }], stamp: '2026-12-25 09:00' }),
  { label: '一等奖', winners: [{ id: 'm:1', name: '甲' }], stamp: '2026-12-25 09:05' }
);
const noRepeatDerived = rt.lotteryGroups(noRepeatRounds);
const c3 = mkCtx({
  rolling: false, hasResult: true, result: [{ id: 'm:1', name: '甲' }],
  drawnIds: ['m:2', 'm:1'], history: noRepeatDerived.history.slice(), rounds: noRepeatRounds,
  roundGroups: noRepeatDerived.groups, classId: 0, roundLabel: ''
});
let saved = null;
const rtPop = Object.assign({}, rt, { writeLast(k, cid, p) { saved = p; } });
c3._recomputeRemaining = () => {};
c3.onDraw = () => { c3._drew = true; };
loadPage(PAGE_JS, rtPop).onRedraw.call(c3);
check(c3.data.drawnIds.join(',') === 'm:2' && c3.data.rounds.length === 1
  && c3.data.roundLabel === '一等奖' && c3.data.roundGroups.length === 1
  && saved && saved.rounds.length === 1 && c3._drew === true, '不放回两轮重抽仅撤最新整轮并同步退回 drawnIds/rounds/缓存');

// 跨模式：R1 不放回中 m:1、m:2，R2 放回再中 m:1；重抽 R2 不得误抹 R1 已中奖的 m:1
const crossRounds = rt.appendLotteryRound(
  rt.appendLotteryRound([], { label: '第 1 轮', winners: [{ id: 'm:1', name: '甲' }, { id: 'm:2', name: '乙' }], stamp: '2026-12-25 09:00' }),
  { label: '第 2 轮', winners: [{ id: 'm:1', name: '甲' }], stamp: '2026-12-25 09:05' }
);
const crossDerived = rt.lotteryGroups(crossRounds);
const cCross = mkCtx({
  rolling: false, hasResult: true, result: [{ id: 'm:1', name: '甲' }],
  drawnIds: ['m:1', 'm:2'], history: crossDerived.history.slice(), rounds: crossRounds,
  roundGroups: crossDerived.groups, classId: 0, roundLabel: ''
});
cCross._recomputeRemaining = () => {};
cCross.onDraw = () => { cCross._drew = true; };
loadPage(PAGE_JS, rtPop).onRedraw.call(cCross);
check(cCross.data.drawnIds.join(',') === 'm:1,m:2' && cCross.data.rounds.length === 1
  && cCross.data.history.length === 2 && cCross._drew === true,
  '跨模式重抽保留早先轮次已中奖 drawnIds（不误抹 R1 的 m:1）');

// rolling=true 时人数/步进/输入/失焦/不放回开关五处参数入口一律拦截
const cRoll = mkCtx({ rolling: true, drawCount: 1, countInput: '1', noRepeat: true,
  sourceItems: [{ id: 'm:1' }, { id: 'm:2' }, { id: 'm:3' }, { id: 'm:4' }, { id: 'm:5' }] });
cRoll._recomputeRemaining = () => { cRoll._recomp = true; };
loadPage(PAGE_JS, rt).onCountTap.call(cRoll, { currentTarget: { dataset: { n: 5 } } });
loadPage(PAGE_JS, rt).onStep.call(cRoll, { currentTarget: { dataset: { dir: 1 } } });
loadPage(PAGE_JS, rt).onCountInput.call(cRoll, { detail: { value: '5' } });
loadPage(PAGE_JS, rt).onCountBlur.call(cRoll, { detail: { value: '5' } });
loadPage(PAGE_JS, rt).onNoRepeatChange.call(cRoll, { detail: { value: false } });
check(cRoll.data.drawCount === 1 && cRoll.data.countInput === '1' && cRoll.data.noRepeat === true
  && !cRoll._recomp, '开奖滚动期五处参数入口一律拦截，防开奖撕裂与空 winners');

const lastCache = {
  result: [{ id: 'm:1', name: '甲' }, { id: 'm:2', name: '乙' }],
  history: [{ id: 'm:1', name: '甲' }, { id: 'm:2', name: '乙' }],
  stampText: '2026-12-25 08:00', sourceLabel: '全体'
};
const cLoad = mkCtx({});
loadPage(PAGE_JS, Object.assign({}, rt, { readLast: () => lastCache })).onLoad.call(cLoad, { classId: 0 });
check(cLoad.data.result.length === 2 && cLoad.data.result.every((w, i) => w.key === 'cur_' + i)
  && cLoad.data.rounds.length === 1, 'onLoad 恢复旧缓存 result 补齐唯一 key 且平滑降级单轮');

const legacyRounds = rt.normalizeLotteryRounds(lastCache);
const cLegacy = mkCtx({
  rolling: false, hasResult: true, result: [{ key: 'cur_0', id: 'm:1', name: '甲' }],
  drawnIds: ['m:1', 'm:2'], history: lastCache.history.slice(), rounds: legacyRounds,
  roundGroups: rt.lotteryGroups(legacyRounds).groups, classId: 0, roundLabel: ''
});
cLegacy._recomputeRemaining = () => {};
cLegacy.onDraw = () => { cLegacy._drew = true; };
loadPage(PAGE_JS, rtPop).onRedraw.call(cLegacy);
check(cLegacy.data.rounds.length === 0 && cLegacy.data.roundGroups.length === 0
  && cLegacy.data.history.length === 0 && cLegacy.data.drawnIds.length === 0 && cLegacy._drew === true,
  '旧缓存降级单轮重抽 history 与 roundGroups 统一取 derived.history，drawnIds 按弹出轮次退回无撕裂');

/* ④ 变异自证 */
function mutate(name, patched, judge) {
  if (judge(patched)) ok('变异被抓：' + name);
  else bad('变异「' + name + '」漏放（假绿）');
}
mutate('轮次展示键改用 id（放回模式重复）',
  RT_SRC.replace("key: String(r.roundNo) + '_' + idx,", 'key: w.id,'),
  (v) => {
    const u = loadUtil(v);
    const d = u.lotteryGroups(rt.appendLotteryRound([], { winners: [{ id: 'm:1', name: '甲' }, { id: 'm:1', name: '甲' }] }));
    const ks = d.groups[0].rows.map((x) => x.key);
    return new Set(ks).size !== ks.length;
  });
mutate('复制全部只导出当轮',
  PAGE_JS.replace('rt.copyText(rt.lotterySummaryText(rounds, \'随机抽奖中奖清单\'));', 'rt.copyText(rt.lotteryText(\'随机抽奖结果\', this.data.result, this.data.stampText));'),
  (v) => {
    let out = '';
    const u = loadUtil(RT_SRC);
    u.copyText = (t) => { out = t; };
    const d = loadPage(v, u);
    const x = mkCtx({ rounds, result: [], stampText: '' });
    d.onCopyAll.call(x);
    return out.indexOf('2. 乙') < 0;
  });
mutate('自动轮次标题重复拼前缀',
  RT_SRC.replace("const head = /^第\\s*\\d+\\s*轮$/.test(label) ? label : ('第' + r.roundNo + '轮·' + label);",
    "const head = '第' + r.roundNo + '轮·' + label;"),
  (v) => loadUtil(v).lotterySummaryText(rounds, '随机抽奖中奖清单', '2026-12-25 09:10').indexOf('第1轮·第 1 轮') >= 0);
mutate('onLoad 恢复 result 不补 key',
  PAGE_JS.replace("result: (last.result || []).map((w, i) => Object.assign({ key: 'cur_' + i }, w)),", 'result: last.result || [],'),
  (v) => {
    const x = mkCtx({});
    loadPage(v, Object.assign({}, rt, { readLast: () => lastCache })).onLoad.call(x, { classId: 0 });
    return x.data.result[0].key === undefined;
  });
mutate('onRedraw 退回手工 history.slice（撕裂）',
  PAGE_JS.replace('const history = derived.history;', 'const history = (this.data.history || []).slice(this.data.result.length);'),
  (v) => {
    const x = mkCtx({ roundGroups: rt.lotteryGroups(legacyRounds).groups, rounds: legacyRounds,
      history: lastCache.history.slice(), result: [{ key: 'cur_0', id: 'm:1', name: '甲' }],
      drawnIds: ['m:1', 'm:2'], rolling: false, hasResult: true, classId: 0, roundLabel: '' });
    x._recomputeRemaining = () => {};
    x.onDraw = () => {};
    loadPage(v, rtPop).onRedraw.call(x);
    return x.data.history.length !== 0 && x.data.roundGroups.length === 0;
  });
mutate('重抽弹出首轮（退错轮）',
  RT_SRC.replace('return { rounds: list.slice(0, -1), last: list.length ? list[list.length - 1] : null };',
    'return { rounds: list.slice(1), last: list.length ? list[0] : null };'),
  (v) => loadUtil(v).popLastLotteryRound(rounds).last.roundNo !== 2);
mutate('切源不清轮次态',
  PAGE_JS.replace("this.setData({ result: [], history: [], rounds: [], roundGroups: [], roundLabel: '',\n        allRoundCount: 0, drawnIds: [], remaining: 0, stampText: '', hasResult: false });",
    "this.setData({ result: [], history: [], drawnIds: [], remaining: 0, stampText: '', hasResult: false });"),
  (v) => !/rounds: \[\], roundGroups: \[\], roundLabel: ''/.test(v.slice(v.indexOf('onSourceChange'), v.indexOf('_recomputeRemaining()'))));
mutate('重抽直接过滤弹出轮次 winner（误抹早先轮次 drawnIds）',
  PAGE_JS.replace('const drawnIds = (this.data.drawnIds || []).filter((id) => !ids[String(id)] || keepIds[String(id)]);',
    'const drawnIds = (this.data.drawnIds || []).filter((id) => !ids[String(id)]);'),
  (v) => {
    const x = mkCtx({ rolling: false, hasResult: true, result: [{ id: 'm:1', name: '甲' }],
      drawnIds: ['m:1', 'm:2'], history: crossDerived.history.slice(), rounds: crossRounds,
      roundGroups: crossDerived.groups, classId: 0, roundLabel: '' });
    x._recomputeRemaining = () => {};
    x.onDraw = () => {};
    loadPage(v, rtPop).onRedraw.call(x);
    return x.data.drawnIds.indexOf('m:1') < 0;
  });
mutate('滚动期人数入口漏拦',
  PAGE_JS.replace('onCountTap(e) {\n    if (this.data.rolling) return;', 'onCountTap(e) {'),
  (v) => {
    const x = mkCtx({ rolling: true, drawCount: 1, countInput: '1' });
    loadPage(v, rt).onCountTap.call(x, { currentTarget: { dataset: { n: 5 } } });
    return x.data.drawCount === 5;
  });
mutate('滚动期不放回开关漏拦',
  PAGE_JS.replace('onNoRepeatChange(e) {\n    if (this.data.rolling) return;', 'onNoRepeatChange(e) {'),
  (v) => {
    const x = mkCtx({ rolling: true, noRepeat: true });
    x._recomputeRemaining = () => {};
    loadPage(v, rt).onNoRepeatChange.call(x, { detail: { value: false } });
    return x.data.noRepeat === false;
  });

if (failed) { console.log('[FAIL] 抽奖轮次归档门禁未通过：' + failed + ' 项'); process.exit(1); }
console.log('[PASS] 抽奖轮次归档门禁 静态 + 纯函数回放 + 页面回放 + 10 组变异自证 全部通过');
