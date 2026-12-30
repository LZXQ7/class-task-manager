#!/usr/bin/env node
/**
 * 门禁：抽奖/排序共享名单一键反选 + 自定义常用名单本机收藏
 * （2026-12-29 · idea-20261229 方案3，card#1275）
 * ============================================================
 * 行为回放：真跑 random-tools.js 新增纯函数 + tool-source 组件反选/收藏/套用/删除，
 *   并把 _emit 的 change 事件喂给 tool-lottery / tool-shuffle 双页 onSourceChange，
 *   校验双页同步受益、请假自动排除锁定、重开小程序保留与满 5 套提示；
 * 静态锁住：搜索/清空/只看已排除仍只走 _syncDisplay 不发 change（check-tool-source-search 契约），
 *   TEMPLATES 与 tool_custom_items_v1 一字不动；
 * 变异自证：改坏任一关键锚点必须翻红（M1/M2/M3/M5）。
 * 用法：node scripts/check-tool-source-presets.js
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
  rt: 'miniprogram/pkg-tools/utils/random-tools.js',
  js: 'miniprogram/pkg-tools/components/tool-source/index.js',
  wxml: 'miniprogram/pkg-tools/components/tool-source/index.wxml',
  wxss: 'miniprogram/pkg-tools/components/tool-source/index.wxss',
  lot: 'miniprogram/pkg-tools/tool-lottery/index.js',
  sh: 'miniprogram/pkg-tools/tool-shuffle/index.js'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function loadRt(code, store) {
  const wx = {
    getStorageSync: (k) => (k in store ? store[k] : null),
    setStorageSync: (k, v) => { store[k] = v; },
    showToast() {}
  };
  const box = { module: { exports: {} }, exports: {}, wx, console, Date, Math, Number, String, Object, Array };
  box.exports = box.module.exports;
  vm.runInNewContext(code, box, { filename: 'random-tools.js' });
  return box.module.exports;
}

function loadSource(js, rt) {
  let def = null;
  const ms = { matchName: (name, kw) => String(name || '').toLowerCase().indexOf(kw) >= 0 };
  const box = {
    module: { exports: {} }, Component: (o) => { def = o; },
    require: (p) => (p.indexOf('random-tools') >= 0 ? rt : (p.indexOf('member-search') >= 0 ? ms : {})),
    wx: { showToast() {} }, console, Date, Math, Number, String, Object, Array
  };
  vm.runInNewContext(js, box, { filename: 'tool-source.js' });
  return def;
}

function mkInst(def, data) {
  const events = [];
  const inst = Object.assign({}, def.methods);
  inst.data = Object.assign({}, JSON.parse(JSON.stringify(def.data)), data || {});
  inst.setData = function (patch, cb) {
    Object.keys(patch).forEach((k) => { this.data[k] = patch[k]; });
    if (cb) cb();
  };
  inst.triggerEvent = function (name, detail) { events.push({ name, detail }); };
  return { inst, events };
}

function methodBody(src, name) {
  const m = new RegExp('(?:^|\\n)[ \\t]*' + name + '\\s*\\([^)]*\\)\\s*\\{').exec(src);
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
function runMethod(body, ctx, env, e) {
  const names = Object.keys(env || {});
  return new Function(names.concat('e').join(','), 'return (function(e) {' + body + '}).call(this, e);')
    .apply(ctx, names.map(k => env[k]).concat([e]));
}

const MEMBERS = [
  { id: 1, name: '示例成员01', groupTag: 'A', tail: '01', seq: 1 },
  { id: 2, name: '示例成员13', groupTag: 'B', tail: '02', seq: 2 },
  { id: 3, name: '张三', groupTag: 'A', tail: '03', seq: 3 },
  { id: 4, name: '李四', groupTag: 'B', tail: '04', seq: 4 }
];

function judge(S) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js), wxml = stripWxml(S.wxml);
  const store = {};
  let rt, def;
  try {
    rt = loadRt(S.rt, store);
    def = loadSource(S.js, rt);
  } catch (e) { out.push('模块加载失败：' + e.message); }
  if (!rt || !def) return out;

  /* ---- 静态契约 ---- */
  p(/const STORE_CUSTOM = 'tool_custom_items_v1'/.test(S.rt) && rt.STORE_PRESETS === 'tool_custom_presets_v1',
    '存储键口径被破坏（原自定义键须保留、常用名单独立键）');
  p(rt.MAX_PRESETS === 5 && rt.MAX_PRESET_NAME === 12, '常用名单上限/名称长度口径错误');
  p(S.rt.indexOf("key: 'eat', label: '今天吃什么'") >= 0 || S.js.indexOf("key: 'eat', label: '今天吃什么'") >= 0,
    '内置 TEMPLATES 被改动');
  p(/catchtap="onInvertExcluded"/.test(wxml) && !/bindtap="onInvertExcluded"/.test(wxml),
    '反选入口未接 catchtap');
  p(/catchtap="onPresetSave"/.test(wxml) && /catchtap="onPresetDelete"/.test(wxml)
    && /bindtap="onPresetApply"/.test(wxml), '常用名单保存/删除/套用接线缺失');
  p(/onPresetApply\(e\) \{[\s\S]{0,400}this\._emit\(\{ reset: true \}\)/.test(js), '套用预设未走 _emit({reset:true})（跨源串池/残留旧结果风险）');
  p(/onInvertExcluded\(\) \{[\s\S]{0,520}this\._emit\(\{ reset: true \}\)/.test(js), '反选未走 _emit({reset:true}) 通知双页');
  p(/onInvertExcluded\(\) \{[\s\S]{0,520}onlyExcluded: false/.test(js), '反选未复位 onlyExcluded');
  // 2026-12-29 rework-1：显式 reset 透传、双页同源清空、空名单拒收、dataset.i 严格校验、X 组守卫、空反选友好提示
  p(js.indexOf('reset: !!(opts && opts.reset)') >= 0, '_emit 未透传显式 reset 标志');
  p(/onInvertExcluded\(\) \{[\s\S]{0,260}r\.invertedCount === 0/.test(js)
    && /当前无可反选成员/.test(S.js), '空反选未做友好提示');
  p(/onPresetApply\(e\) \{[\s\S]{0,260}Number\.isInteger\(i\)/.test(js)
    && /onPresetDelete\(e\) \{[\s\S]{0,260}Number\.isInteger\(i\)/.test(js), '预设下标未做严格整数校验');
  p(/if \(m\.groupTag === 'X'\) return;/.test(S.rt), '反选未与 memberItems 同源排除 X 组');
  p(/parseCustom\(t\)\.length === 0/.test(S.rt) && /parseCustom\(text\)\.length === 0/.test(S.rt),
    '空名单收藏/加载未做非空校验');
  p(/onSourceChange\(e\) \{[\s\S]{0,1400}\|\| !!d\.reset/.test(S.lot)
    && /onSourceChange\(e\) \{[\s\S]{0,900}\|\| !!d\.reset/.test(S.sh),
    '抽奖/排序双页 onSourceChange 未响应显式 reset 清空旧结果');
  // check-tool-source-search 契约：搜索/清空/只看已排除/一键清空筛选仍只走 _syncDisplay
  ['onSearchInput', 'onSearchClear', 'onToggleOnlyExcluded', 'onViewClear'].forEach((h) => {
    const b = methodBody(S.js, h);
    p(!!b && /this\._syncDisplay\(\)/.test(b) && !/this\._emit\(\)/.test(b),
      h + ' 契约被破坏（不得发 change 中断抽奖滚动）');
  });
  p(!/AI|智能/.test(S.wxml), '界面出现 AI 字眼');
  p(/var\(--brand-light\)/.test(S.wxss), '深浅色主题令牌缺失');

  /* ---- 纯函数回放：反选严格锁定今日请假 ---- */
  const manual = { 2: true, 4: true };
  const auto = { 3: true }; // 3 号今日请假
  const snap = JSON.stringify(manual);
  const inv = rt.invertManualExcluded(MEMBERS, manual, auto, 'ALL');
  p(inv.invertedCount === 3, '反选计数未排除请假成员（应为 3）');
  p(inv.manualExcluded[1] === true && inv.manualExcluded[3] === undefined
    && !inv.manualExcluded[2] && !inv.manualExcluded[4],
    '反选结果错误：请假人未被锁定或原排除未翻转为参与');
  const mergedAfter = Object.assign({}, inv.manualExcluded, auto);
  p(rt.memberItems(MEMBERS, 'ALL', mergedAfter).map(x => x.id).join(',') === 'm:2,m:4',
    '反选后参与集合错误（应仅留原排除的 2、4，请假 3 仍排除）');
  p(JSON.stringify(manual) === snap, 'invertManualExcluded 改写了入参');
  const invA = rt.invertManualExcluded(MEMBERS, {}, {}, 'A');
  p(invA.manualExcluded[1] === true && invA.manualExcluded[3] === true
    && !invA.manualExcluded[2] && !invA.manualExcluded[4], '仅当前分组翻转失效');

  /* ---- 纯函数回放：常用名单 collection fail-closed ---- */
  const a1 = rt.addPreset([], '  话剧名单  ', '张三\n李四');
  p(!a1.error && a1.presets.length === 1 && a1.presets[0].name === '话剧名单', '收藏名单失败');
  const a2 = rt.addPreset(a1.presets, '话剧名单', '王五');
  p(!!a2.error && a2.error.indexOf('同名') >= 0, '同名名单未拦截');
  let list = a1.presets;
  for (let i = 2; i <= 6; i++) {
    const r = rt.addPreset(list, '名单' + i, '成员' + i);
    if (!r.error) list = r.presets;
    else p(i > 5 && r.error.indexOf('5 套') >= 0, '满 5 套提示错误：' + r.error);
  }
  p(list.length === 5, '常用名单上限不是 5');
  const longName = rt.addPreset(a1.presets, '超长名称一二三四五六七八九十甲乙丙', 'x');
  p(!longName.error && longName.presets[longName.presets.length - 1].name.length === rt.MAX_PRESET_NAME,
    '超长名称未截断到 12 字');
  p(rt.deletePreset(list, 1).length === 4 && rt.presetText(list, 0) === '张三\n李四',
    '删除 / 套用纯函数错误');
  p(rt.normalizePresets(null).length === 0 && rt.normalizePresets([{ name: '', text: 'x' }]).length === 0
    && rt.normalizePresets('bad').length === 0, '损坏预设未 fail-closed');
  // 重开小程序保留（storage 桩真读真写）
  rt.savePresets(list);
  p(rt.readPresets().length === 5, '重开小程序常用名单未保留');
  store[rt.STORE_PRESETS] = { presets: 'corrupted' };
  p(rt.readPresets().length === 0, '损坏本地常用名单未 fail-closed');
  store[rt.STORE_PRESETS] = { presets: [] };

  /* ---- 双页联动回放：tool-source → lottery / shuffle onSourceChange ---- */
  const { inst, events } = mkInst(def, {
    mode: 'class', group: 'ALL', members: MEMBERS,
    manualExcluded: { 2: true, 4: true }, autoExcluded: { 3: true },
    leaveExcludeOn: true, searchKw: '', onlyExcluded: true,
    presets: rt.readPresets()
  });
  inst.onInvertExcluded();
  p(events.length === 1 && events[0].name === 'change', '反选未触发 change 通知双页');
  p(inst.data.onlyExcluded === false && inst.data.manualExcluded[1] === true
    && inst.data.manualExcluded[3] === undefined, '反选后组件态错误');
  const change = { detail: events[0].detail };
  const lotBody = methodBody(S.lot, 'onSourceChange');
  const shBody = methodBody(S.sh, 'onSourceChange');
  const shSaveBody = methodBody(S.sh, '_save');
  p(!!lotBody && !!shBody && !!shSaveBody, '双工具页 onSourceChange 或排序 _save 方法体缺失');
  const shSave = function () { runMethod(shSaveBody, this, { rt }); };
  const lotCtx = {
    data: { rolling: false }, _sourceKey: '', _restoredSourceLabel: null,
    _stopRoll() {}, _recomputeRemaining() { this._remaining = this.data.sourceItems.length; },
    setData(patch) { Object.assign(this.data, patch); }
  };
  const shCtx = { data: {}, _sourceKey: '', _clearDefer() {}, _save: shSave, setData(patch) { Object.assign(this.data, patch); } };
  runMethod(lotBody, lotCtx, { rt }, change);
  runMethod(shBody, shCtx, { rt }, change);
  runMethod(lotBody, lotCtx, { rt }, change);
  runMethod(shBody, shCtx, { rt }, change);
  const lotIds = lotCtx.data.sourceItems.map(x => x.id).join(',');
  const shIds = shCtx.data.sourceItems.map(x => x.id).join(',');
  p(lotIds === 'm:2,m:4' && shIds === 'm:2,m:4', '反选后抽奖/排序双页参与集合未同步受益');
  p(lotCtx._remaining === 2, '抽奖页剩余人数未按反选后集合重算');

  // 常用名单保存 → 套用 → 双页同步（切到自定义模式）
  const p2 = mkInst(def, {
    mode: 'custom', customText: '张三\n李四', presetName: '话剧组',
    presets: rt.readPresets()
  });
  const beforeCnt = p2.inst.data.presets.length;
  p2.inst.onPresetSave();
  p(p2.inst.data.presets.length === beforeCnt + 1 && rt.readPresets().length === beforeCnt + 1,
    '收藏常用名单未落盘');
  const savedIdx = p2.inst.data.presets.length - 1;
  p2.inst.setData({ customText: '' });
  p2.inst.onPresetApply({ currentTarget: { dataset: { i: savedIdx } } });
  p(p2.events.length === 1 && p2.events[0].detail.items.length === 2,
    '套用预设未走 _emit 或候选数错误');
  const presetChange = { detail: p2.events[0].detail };
  runMethod(lotBody, lotCtx, { rt }, presetChange);
  runMethod(shBody, shCtx, { rt }, presetChange);
  p(lotCtx.data.sourceItems.length === 2 && shCtx.data.sourceItems.length === 2,
    '套用常用名单后抽奖/排序双页未同步');
  const cnt = p2.inst.data.presets.length;
  p2.inst.onPresetDelete({ currentTarget: { dataset: { i: savedIdx } } });
  p(p2.inst.data.presets.length === cnt - 1 && rt.readPresets().length === cnt - 1,
    '删除常用名单未同步本地缓存');

  /* ---- 2026-12-29 rework-1 回放：显式 reset 透传 + 双页清空旧结果 + fail-closed ---- */
  p(events[0].detail.reset === true && p2.events[0].detail.reset === true,
    '反选/套用预设的 change 未透传显式 reset 标志');
  const lotCtx2 = {
    data: { rolling: false, result: [{ id: 'm:1', name: '示例成员01' }], rounds: [{ roundNo: 1 }], drawnIds: ['m:1'], hasResult: true },
    _sourceKey: '', _restoredSourceLabel: null,
    _stopRoll() {}, _recomputeRemaining() { this._remaining = this.data.sourceItems.length; },
    setData(patch) { Object.assign(this.data, patch); }
  };
  const shCtx2 = {
    data: { rows: [{ no: 1 }], callout: { current: { no: 1 } }, hasResult: true },
    _sourceKey: '', _clearDefer() {}, _save: shSave,
    setData(patch) { Object.assign(this.data, patch); }
  };
  // 同标识、reset=false（模拟 onMemberTap 单点排除）：保留既有不清空旧结果行为
  runMethod(lotBody, lotCtx2, { rt }, { detail: Object.assign({}, change.detail, { reset: false }) });
  runMethod(shBody, shCtx2, { rt }, { detail: Object.assign({}, change.detail, { reset: false }) });
  p(lotCtx2.data.hasResult === true && shCtx2.data.hasResult === true,
    '单点排除不应清空旧结果（既有行为被破坏）');
  // 反选 reset=true：与切源同源清空旧 result/rounds/drawnIds/rows/callout
  runMethod(lotBody, lotCtx2, { rt }, change);
  runMethod(shBody, shCtx2, { rt }, change);
  p(lotCtx2.data.result.length === 0 && lotCtx2.data.rounds.length === 0
    && lotCtx2.data.drawnIds.length === 0 && lotCtx2.data.hasResult === false
    && shCtx2.data.rows.length === 0 && shCtx2.data.callout === null && shCtx2.data.hasResult === false,
    'reset=true 未清空抽奖/排序双页旧结果');
  p(!!rt.addPreset([], '空名单', ' , ， 、 ').error
    && rt.normalizePresets([{ name: '空', text: ' , ， 、 ' }]).length === 0,
    '纯分隔符 0 项空名单未被拒绝收藏/加载');
  const invX = rt.invertManualExcluded(
    [{ id: 1, name: '王老师', groupTag: 'X' }, { id: 2, name: '张三', groupTag: 'A' }], {}, {}, 'ALL');
  p(invX.invertedCount === 1 && invX.manualExcluded[1] === undefined && invX.manualExcluded[2] === true,
    '反选未与 memberItems 同源排除 X 组');
  const p3 = mkInst(def, { mode: 'custom', presets: [{ name: '第一套', text: '张三' }, { name: '第二套', text: '李四' }] });
  p3.inst.onPresetApply({ currentTarget: { dataset: {} } });
  p3.inst.onPresetApply({ currentTarget: { dataset: { i: 'bad' } } });
  p3.inst.onPresetDelete({ currentTarget: { dataset: {} } });
  p3.inst.onPresetDelete({ currentTarget: { dataset: { i: '1.5' } } });
  p(p3.events.length === 0 && p3.inst.data.presets.length === 2 && p3.inst.data.customText === '',
    '非法/缺失 dataset.i 仍误操作下标 0');
  const p4 = mkInst(def, { mode: 'class', group: 'ALL', members: [], manualExcluded: {}, autoExcluded: {} });
  p4.inst.onInvertExcluded();
  p(p4.events.length === 0, '空组反选仍误发 change 清空双页结果');

  /* ---- 2026-12-30 每日巡检缺陷3 回放：清空同步写空缓存 + 跨源恢复核对 ---- */
  const lotLoadBody = methodBody(S.lot, 'onLoad');
  const shLoadBody = methodBody(S.sh, 'onLoad');
  const envPage = { rt, options: { classId: 7 }, theme: { mount() {} }, getApp: () => ({ globalData: { statusBarHeight: 20 } }) };
  // 预置同班旧缓存：同 sourceLabel 下残留旧 drawnIds/result/rows
  store[rt.STORE_LOTTERY] = {
    classId: 7, result: [{ id: 'm:1', name: '示例成员01' }], history: [], rounds: [{ roundNo: 1 }],
    drawnIds: ['m:1'], remaining: 0, stampText: '', sourceLabel: '组A'
  };
  store[rt.STORE_SHUFFLE] = {
    classId: 7, outputMode: 'order', groupBy: 'count', groupValue: '4',
    rows: [{ no: 1, name: '示例成员01' }], groups: [], stampText: '', leaderOn: false, sourceLabel: '组A'
  };
  const lotCtx3 = {
    data: { classId: 7, rolling: false }, _sourceKey: '', _restoredSourceLabel: null,
    _stopRoll() {}, _recomputeRemaining() {},
    setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); }
  };
  const shCtx3 = {
    data: { classId: 7 }, _sourceKey: '', _restoredSourceLabel: null, _clearDefer() {}, _save: shSave,
    _recomputeProgress() {}, setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); }
  };
  runMethod(lotLoadBody, lotCtx3, envPage, { classId: 7 });
  runMethod(shLoadBody, shCtx3, envPage, { classId: 7 });
  p(lotCtx3._restoredSourceLabel === '组A' && shCtx3._restoredSourceLabel === '组A',
    'onLoad 未记下缓存所属 sourceLabel');
  // 首次 change 到同 sourceLabel 且 reset=true（反选/套用常用名单）：清空内存态并同步写空缓存
  const resetChange = { detail: Object.assign({}, change.detail, { label: '组A', reset: true }) };
  runMethod(lotBody, lotCtx3, { rt }, resetChange);
  runMethod(shBody, shCtx3, { rt }, resetChange);
  const lastLot = rt.readLast(rt.STORE_LOTTERY, 7);
  const lastSh = rt.readLast(rt.STORE_SHUFFLE, 7);
  p(lastLot && lastLot.result.length === 0 && lastLot.drawnIds.length === 0
      && lastLot.sourceLabel === '组A',
    '抽奖 reset 清空未同步写空 STORE_LOTTERY 缓存');
  p(lastSh && lastSh.rows.length === 0 && lastSh.groups.length === 0
      && lastSh.sourceLabel === '组A',
    '排序 reset 清空未同步写空 STORE_SHUFFLE 缓存（_save 未写 sourceLabel）');
  // 退出重进同 sourceLabel 源：不得复活旧 drawnIds/hasResult/rows
  const lotCtx4 = {
    data: { classId: 7 }, _sourceKey: '', _restoredSourceLabel: null,
    setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); }
  };
  const shCtx4 = {
    data: { classId: 7 }, _sourceKey: '', _restoredSourceLabel: null, _clearDefer() {}, _save: shSave,
    _recomputeProgress() {}, setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); }
  };
  runMethod(lotLoadBody, lotCtx4, envPage, { classId: 7 });
  runMethod(shLoadBody, shCtx4, envPage, { classId: 7 });
  p(lotCtx4.data.hasResult === false && lotCtx4.data.drawnIds.length === 0
      && lotCtx4.data.result.length === 0,
    '抽奖 reset 后退出重进同 sourceLabel 仍复活旧 drawnIds/hasResult');
  p(shCtx4.data.hasResult === false && shCtx4.data.rows.length === 0,
    '排序 reset 后退出重进同 sourceLabel 仍复活旧 rows');
  // 首次 change 到不同 sourceLabel（缓存=组A，当前=组B）：须凭 _restoredSourceLabel 判 cacheMismatch 清空旧 rows
  const shCtx5 = {
    data: { classId: 7, rows: [{ no: 1 }], hasResult: true }, _sourceKey: '', _restoredSourceLabel: '组A',
    _clearDefer() {}, _save: shSave, _recomputeProgress() {},
    setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); }
  };
  runMethod(shBody, shCtx5, { rt }, { detail: { mode: 'class', label: '组B', items: [], empty: false } });
  p(shCtx5.data.rows.length === 0 && shCtx5.data.hasResult === false,
    '排序页首次跨源 change 未凭 _restoredSourceLabel 判 cacheMismatch 清空旧 rows');
  p(rt.readLast(rt.STORE_SHUFFLE, 7).sourceLabel === '组B'
      && rt.readLast(rt.STORE_SHUFFLE, 7).rows.length === 0,
    '排序页跨源核对未同步写空缓存');
  // 老缓存无 sourceLabel：_restoredSourceLabel 为空，首次同标识 change 不误清历史结果（平滑兼容）
  const shCtx6 = {
    data: { classId: 7, rows: [{ no: 1 }], hasResult: true }, _sourceKey: '', _restoredSourceLabel: '',
    _clearDefer() {}, _save: shSave, setData(patch) { Object.assign(this.data, patch); }
  };
  runMethod(shBody, shCtx6, { rt }, { detail: { mode: 'class', label: '组B', items: [], empty: false } });
  p(shCtx6.data.hasResult === true && shCtx6.data.rows.length === 1,
    '老缓存无 sourceLabel 时被误判跨源清空（平滑兼容被破坏）');

  return out;
}

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const base = judge(RAW);
if (base.length) base.forEach(bad); else ok('全部基础判据通过');

function mutate(label, key, from, to) {
  if (RAW[key].indexOf(from) < 0) { bad(label + '：变异锚点未命中'); return; }
  const S = Object.assign({}, RAW);
  S[key] = RAW[key].replace(from, to);
  let res;
  try { res = judge(S); } catch (e) { res = ['变异后抛出异常：' + e.message]; }
  if (res.length) ok(label + '：变异后翻红 ' + res.length + ' 项');
  else bad(label + '：变异后仍全绿（门禁失效）');
}
mutate('变异1 反选不锁定今日请假', 'rt',
  'if (auto[k] || auto[\'m:\' + k]) return;', '/* 请假锁定被删 */');
mutate('变异2 反选翻转逻辑失效', 'rt',
  'manual[k] = true;', '/* noop */');
mutate('变异3 反选越组翻转', 'rt',
  "if (g !== 'ALL' && String(m.groupTag || '') !== g) return;", '/* noop */');
mutate('变异4 常用名单上限改大', 'rt', 'const MAX_PRESETS = 5;', 'const MAX_PRESETS = 50;');
mutate('变异5 损坏预设不放宽', 'rt', 'if (!Array.isArray(raw)) return [];', 'if (!Array.isArray(raw)) return raw;');
mutate('变异6 反选入口改冒泡', 'wxml', 'catchtap="onInvertExcluded"', 'bindtap="onInvertExcluded"');
mutate('变异7 套用预设不走 _emit', 'js',
  "this.setData({ customText: text }, () => { rt.saveCustom(text); this._emit({ reset: true }); });\n    },\n\n    /** 常用名单：删除",
  "this.setData({ customText: text }, () => { rt.saveCustom(text); this._syncDisplay(); });\n    },\n\n    /** 常用名单：删除");
mutate('变异8 反选漏复位 onlyExcluded', 'js',
  'manualExcluded: r.manualExcluded, onlyExcluded: false, searchKw: \'\'',
  "manualExcluded: r.manualExcluded, onlyExcluded: true, searchKw: ''");
mutate('变异9 搜索改回 _emit', 'js',
  "this.setData({ searchKw: String((e && e.detail && e.detail.value) || '') }, () => this._syncDisplay());",
  "this.setData({ searchKw: String((e && e.detail && e.detail.value) || '') }, () => this._emit());");
mutate('变异10 收藏不落盘', 'js',
  'rt.savePresets(r.presets);\n      this.setData({ presets: r.presets, presetName: \'\' });',
  "this.setData({ presets: r.presets, presetName: '' });");
mutate('变异11 _emit 不透传 reset 标志', 'js',
  'reset: !!(opts && opts.reset)', 'reset: false');
mutate('变异12 抽奖页不响应 reset', 'lot',
  '|| cacheMismatch || !!d.reset)', '|| cacheMismatch)');
mutate('变异13 排序页不响应 reset', 'sh',
  'if ((this._sourceKey && this._sourceKey !== key) || cacheMismatch || !!d.reset) {',
  'if ((this._sourceKey && this._sourceKey !== key) || cacheMismatch) {');
mutate('变异14 addPreset 放行纯分隔符空名单', 'rt',
  'if (!t || parseCustom(t).length === 0)', 'if (!t)');
mutate('变异15 normalizePresets 放行空预设', 'rt',
  ' || parseCustom(text).length === 0) continue;', ') continue;');
mutate('变异16 反选漏 X 组守卫', 'rt',
  "if (m.groupTag === 'X') return;", '/* noop */');
mutate('变异17 套用预设漏下标校验', 'js',
  "      const i = Number(raw);\n      if (raw === undefined || raw === null || raw === '' || !Number.isInteger(i) || i < 0) return;\n      const text = rt.presetText",
  "      const i = Number(raw) || 0;\n      const text = rt.presetText");
mutate('变异18 删除预设漏下标校验', 'js',
  "      const i = Number(raw);\n      if (raw === undefined || raw === null || raw === '' || !Number.isInteger(i) || i < 0) return;\n      const next = rt.deletePreset",
  "      const i = Number(raw) || 0;\n      const next = rt.deletePreset");
mutate('变异19 空组反选误弹成功', 'js',
  'if (r.invertedCount === 0) {', 'if (false) {');
// 2026-12-30 每日巡检缺陷3：清空写缓存 + 跨源核对反向变异
mutate('变异20 抽奖清空漏写空缓存', 'lot',
  "      rt.writeLast(rt.STORE_LOTTERY, this.data.classId, {\n        result: [], history: [], rounds: [], drawnIds: [], remaining: 0, stampText: '', sourceLabel: label\n      });",
  '      /* 清空未写缓存 */');
mutate('变异21 排序 _save 漏写 sourceLabel', 'sh',
  '      leaderOn: this.data.leaderOn,\n      sourceLabel: this.data.sourceLabel',
  '      leaderOn: this.data.leaderOn');
mutate('变异22 排序 onLoad 漏记 _restoredSourceLabel', 'sh',
  "      this._restoredSourceLabel = last.sourceLabel ? String(last.sourceLabel) : '';",
  '      /* 未记缓存源 */');
mutate('变异23 排序 onSourceChange 漏判 cacheMismatch', 'sh',
  '    const cacheMismatch = !this._sourceKey && this._restoredSourceLabel\n      && this._restoredSourceLabel !== label;',
  '    const cacheMismatch = false;');
mutate('变异24 排序清空漏写空缓存', 'sh',
  '      this._save();\n      this._clearDefer();',
  '      this._clearDefer();');

console.log(failed === 0 ? '✅ check-tool-source-presets 全部通过' : '❌ check-tool-source-presets 失败 ' + failed + ' 项');
process.exit(failed === 0 ? 0 : 1);
