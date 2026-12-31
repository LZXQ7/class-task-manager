#!/usr/bin/env node
/**
 * 门禁：随机分组预设/步进器 + 自定义文本一键清空（2026-12-16 方案3）
 * 静态接线 + 方法体回放 + 内存变异自证（M2）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const SH_JS = read('miniprogram/pkg-tools/tool-shuffle/index.js');
const SH_WXML = read('miniprogram/pkg-tools/tool-shuffle/index.wxml');
const SRC_JS = read('miniprogram/pkg-tools/components/tool-source/index.js');
const SRC_WXML = read('miniprogram/pkg-tools/components/tool-source/index.wxml');
const LOT_JS = read('miniprogram/pkg-tools/tool-lottery/index.js');

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const check = (c, m) => { if (c) ok(m); else bad(m); };

function loadDef(src, req) {
  let def = null;
  const themeStub = { rootClass: () => '', mount() {}, unmount() {} };
  const sandbox = {
    module: { exports: {} },
    require: req || ((p) => (p.indexOf('theme') >= 0 ? themeStub : {})),
    Page: (o) => { def = o; },
    Component: (o) => { def = o; },
    getApp: () => ({ globalData: {}, isSuper: () => false, canLeave: () => false }),
    wx: { showToast() {}, setClipboardData() {} },
    console
  };
  vm.runInNewContext(src, sandbox, { filename: 'def.js' });
  return def;
}
const shuffle = loadDef(SH_JS);
let saved = '<unset>';
const rtStub = {
  saveCustom(v) { saved = v; },
  parseCustom() { return []; },
  memberItems: () => [], numberItems: () => ({ items: [], error: '' }),
  // 2026-12-29 方案3：常用名单与反选新增纯函数桩（既有断言只增不减）
  readPresets: () => [], savePresets() {}, addPreset: () => ({ presets: [], error: '' }),
  deletePreset: () => [], presetText: () => '',
  invertManualExcluded: () => ({ manualExcluded: {}, invertedCount: 0 })
};
const source = loadDef(SRC_JS, (p) => (p.indexOf('random-tools') >= 0 ? rtStub : {}));
const lottery = loadDef(LOT_JS);
const mkCtx = (data) => ({
  data: Object.assign({}, data),
  // 2026-12-26 方案3：清撤回栈回放补桩（断言不变）
  _clearDefer() {},
  // 2026-12-31 每日巡检缺陷1：_clearResultForParamChange 与 onSourceChange 同源写空缓存补桩（断言不变）
  _save() {},
  setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); }
});
const mkShuffleCtx = (data) => {
  const c = mkCtx(data);
  c._clearResultForParamChange = function () { shuffle._clearResultForParamChange.call(this); };
  return c;
};

console.log('===== check-tool-presets-clear：分组预设/步进器与自定义清空 =====');

/* ① 静态接线 */
check(shuffle.data.groupCountPresets.map(x => x.key).join(',') === '2,3,4,6,8', '分成 N 组预设 2/3/4/6/8');
check(shuffle.data.groupSizePresets.map(x => x.key).join(',') === '2,3,4,5', '每组 N 人预设 2/3/4/5');
check(typeof shuffle.onGroupPresetTap === 'function' && typeof shuffle.onGroupValueStep === 'function'
  && typeof shuffle._clearResultForParamChange === 'function', 'shuffle 预设/步进器/清旧结果 handler 齐全');
check(/data-key="\{\{item\.key\}\}"[\s\S]{0,200}catchtap="onGroupPresetTap"/.test(SH_WXML), 'WXML 预设胶囊接线');
check((SH_WXML.match(/data-delta="-?1"/g) || []).length === 2 && /catchtap="onGroupValueStep"/.test(SH_WXML),
  'WXML 步进器双按钮接线');
check(typeof source.methods.onCustomClear === 'function' && /catchtap="onCustomClear"/.test(SRC_WXML),
  '自定义区清空 handler 与 WXML 接线');
check(/empty: !items\.length/.test(SRC_JS), '_emit 携带 empty 标志');
check(/\(d\.empty \? '0' : '1'\)/.test(SH_JS) && /\(d\.empty \? '0' : '1'\)/.test(LOT_JS),
  'tool-shuffle 与 tool-lottery 都靠 empty 判源失效');

/* ② 回放：预设与步进器 */
const c1 = mkShuffleCtx({ groupValue: '4', groupBy: 'count', rows: [{ id: 1 }], hasResult: true });
shuffle.onGroupPresetTap.call(c1, { currentTarget: { dataset: { key: '6' } } });
check(c1.data.groupValue === '6' && c1.data.rows.length === 0 && c1.data.hasResult === false
  && c1.data.onlyUndone === false, '预设写值并清旧结果与过滤态');
const c2 = mkShuffleCtx({ groupValue: '1', groupBy: 'size', rows: [], hasResult: false });
shuffle.onGroupValueStep.call(c2, { currentTarget: { dataset: { delta: -1 } } });
check(c2.data.groupValue === '2', '空值回落默认值后步进有正整数下界');
const c3 = mkShuffleCtx({ groupValue: '60', groupBy: 'count', rows: [], hasResult: false });
shuffle.onGroupValueStep.call(c3, { currentTarget: { dataset: { delta: 1 } } });
check(c3.data.groupValue === '60', '步进器上界封顶不溢出');
const c4 = mkShuffleCtx({ groupValue: '4', groupBy: 'count', rows: [{ id: 1 }], hasResult: true });
shuffle.onGroupPresetTap.call(c4, { currentTarget: { dataset: { key: '99' } } });
check(c4.data.groupValue === '4' && c4.data.hasResult === true, '非法预设值被拒，不动现有结果');

/* ③ 回放：自定义清空 + empty 事件 */
const c5 = mkCtx({ customText: '张三\n李四', mode: 'custom', members: [], group: 'ALL',
  manualExcluded: {}, autoExcluded: {} });
c5._emit = function () { this._emitted = true; };
saved = '<unset>';
source.methods.onCustomClear.call(c5);
check(c5.data.customText === '' && saved === '' && c5._emitted === true,
  '自定义清空同步内存 + saveCustom("") + _emit()');

let emitted = null;
const c6 = mkCtx({ mode: 'custom', customText: '', members: [], group: 'ALL',
  manualExcluded: {}, autoExcluded: {}, rangeStart: '1', rangeEnd: '45' });
c6.triggerEvent = (name, detail) => { emitted = detail; };
source.methods._emit.call(c6);
check(emitted && emitted.empty === true && emitted.count === 0, '清空后 change 事件 empty=true');

/* ④ 变异自证 */
function mutate(name, src, judge) { if (judge(src)) ok('变异被抓：' + name); else bad('变异「' + name + '」漏放（假绿）'); }
mutate('预设不再清旧结果',
  SH_JS.replace("this.setData({ groupValue: key }, () => this._clearResultForParamChange());", "this.setData({ groupValue: key });"),
  (v) => {
    const d = loadDef(v);
    const x = mkShuffleCtx({ groupValue: '4', groupBy: 'count', rows: [{ id: 1 }], hasResult: true });
    d.onGroupPresetTap.call(x, { currentTarget: { dataset: { key: '6' } } });
    return x.data.hasResult === true;
  });
mutate('清空不再写本地缓存',
  SRC_JS.replace("rt.saveCustom(''); this._emit();", "this._emit();"),
  (v) => {
    let s = '<unset>';
    const d = loadDef(v, (p) => (p.indexOf('random-tools') >= 0
      ? { saveCustom(x) { s = x; }, parseCustom: () => [], memberItems: () => [], numberItems: () => ({ items: [], error: '' }) } : {}));
    const x = mkCtx({ customText: '张三', mode: 'custom', members: [], group: 'ALL', manualExcluded: {}, autoExcluded: {} });
    x._emit = () => {};
    d.methods.onCustomClear.call(x);
    return s !== '';
  });
mutate('抽奖页不再靠 empty 判源',
  LOT_JS.replace("+ '|' + (d.empty ? '0' : '1')", ''),
  (v) => !/\(d\.empty \? '0' : '1'\)/.test(v));

if (failed) { console.log('[FAIL] 小工具预设/清空门禁未通过：' + failed + ' 项'); process.exit(1); }
console.log('[PASS] 小工具预设/清空门禁 静态 + 回放 + 变异自证 全部通过');
