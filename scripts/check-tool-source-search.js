#!/usr/bin/env node
/**
 * 门禁：抽奖与随机排序「名单拼音快搜 + 仅看已排除」（2026-12-22 方案2 · card#1062）
 * ============================================================
 * 守九件用户可感知、且静默坏了查不出来的事：
 *   ① 共享组件一次改造，tool-lottery / tool-shuffle 双页同源受益（M1）；
 *   ② 搜索复用 utils/member-search.matchName（中文/拼音首字母/多音字），
 *      只缩展示数组 displayMembers，绝不篡改传给父页的 items/selectedCount/excludedCount 真源（M5）；
 *   ③ 「只看已排除」与搜索叠加、N=0 自动复位全量、点芯片放回立即生效；
 *   ④ 切组 / 切模式 / 切班（classId observer）/ 全部恢复全部复位搜索态；
 *   ⑤ 无命中专属空态 + 一键清空，catchtap 阻断冒泡，深浅色走主题令牌；
 *   ⑥ 1.0.9.69 rework：仅纯数字关键词才匹配尾号/序号，杜绝「不存在1」「z1」抠数字误命中；
 *   ⑦ viewOf 单一派生真源，_emit 与 _syncDisplay 同源（M1）；
 *   ⑧ 搜索/清空/只看已排除/一键清空筛选只走 _syncDisplay，绝不 triggerEvent('change') 中断抽奖滚动（M3）；
 *   ⑨ hasSearchKw 按 trim 后判定，空组输纯空格不误入筛选空态（M5）。
 * 变异自证：改坏任一处契约必须翻红（≥15 组）。
 * 用法：node scripts/check-tool-source-search.js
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
  js: 'miniprogram/pkg-tools/components/tool-source/index.js',
  wxml: 'miniprogram/pkg-tools/components/tool-source/index.wxml',
  wxss: 'miniprogram/pkg-tools/components/tool-source/index.wxss',
  rt: 'miniprogram/pkg-tools/utils/random-tools.js',
  ms: 'miniprogram/utils/member-search.js'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function methodBlock(src, name) {
  const m = new RegExp('(?:^|\\n)[ \\t]*' + name + '\\s*\\(').exec(src);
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

function loadUtil(src, deps) {
  const box = {
    module: { exports: {} }, exports: {}, console,
    require: (p) => (deps || {})[p],
    wx: { getStorageSync: () => null, setStorageSync: () => {}, showToast: () => {} },
    Date, Math, Number, String, Object, Array
  };
  vm.runInNewContext(src, box, { filename: 'util.js' });
  return box.module.exports;
}

function loadViewOf(js, ms) {
  const m = /\nfunction viewOf\(([^)]*)\) \{([\s\S]*?)\n\}/.exec(js);
  if (!m) return null;
  return new Function('ms', m[1], m[2]).bind(null, ms);
}

/** 真跑生产 _emit()，返回设给视图的数据与上报父页的事件 */
function runEmit(js, rt, ms, data) {
  const body = methodBlock(js, '_emit');
  if (!body) return null;
  const viewOf = loadViewOf(js, ms);
  const GROUPS = [{ key: 'ALL', text: '全体' }, { key: 'A', text: 'A 组' }, { key: 'B', text: 'B 组' }];
  const out = { data: Object.assign({}, data), event: null };
  const ctx = {
    data: out.data,
    setData(patch) { Object.assign(out.data, patch); },
    triggerEvent(name, detail) { out.event = { name, detail }; }
  };
  // 2026-12-29 rework-1：_emit 新增 opts 参数（透传显式 reset 标志），回放注入空 opts
  new Function('d', 'GROUPS', 'rt', 'ms', 'viewOf', 'opts', body).call(ctx, out.data, GROUPS, rt, ms, viewOf, {});
  return out;
}

/** 真跑生产 _syncDisplay()，验证纯视图刷新不发 change 事件且与 _emit 同源 */
function runSyncDisplay(js, ms, data) {
  const body = methodBlock(js, '_syncDisplay');
  if (!body) return null;
  const viewOf = loadViewOf(js, ms);
  const out = { data: Object.assign({}, data), event: null };
  const ctx = {
    data: out.data,
    setData(patch) { Object.assign(out.data, patch); },
    triggerEvent(name, detail) { out.event = { name, detail }; }
  };
  new Function('viewOf', body).call(ctx, viewOf);
  return out;
}

const MEMBERS = [
  { id: 1, name: '示例成员01', groupTag: 'A', tail: '01', seq: 1 },
  { id: 2, name: '示例成员13', groupTag: 'B', tail: '02', seq: 2 },
  { id: 3, name: '张三', groupTag: 'A', tail: '03', seq: 3 }
];

function judge(S) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js);
  const wxml = stripWxml(S.wxml);
  let rt = null, ms = null;
  try {
    const pinyin = loadUtil(read('miniprogram/utils/pinyin-initials.js'));
    rt = loadUtil(S.rt);
    ms = loadUtil(S.ms, { './pinyin-initials': pinyin });
  } catch (e) { out.push('工具模块加载失败：' + e.message); }
  if (!rt || !ms) return out;

  /* ---- 静态接线 ---- */
  p(/const ms = require\('\.\.\/\.\.\/\.\.\/utils\/member-search'\);/.test(js), '未复用主包 member-search 单一真源');
  p(/ms\.matchName\(m\.name, kw\)/.test(js), '_emit 未调用 matchName');
  p(/onSearchInput/.test(js) && /onSearchInput/.test(wxml), '搜索框接线缺失');
  p(/catchtap="onSearchClear"/.test(wxml) && /onSearchClear\(\)/.test(js), 'catchtap 清空接线缺失');
  p(/onToggleOnlyExcluded/.test(js) && /onToggleOnlyExcluded/.test(wxml), '只看已排除胶囊接线缺失');
  p(/onViewClear/.test(js) && /catchtap="onViewClear"/.test(wxml), '无命中专属空态/一键清空接线缺失');
  p(/ts-ex-count \{\{onlyExcluded \? 'on' : ''\}\}/.test(wxml), '只看已排除高亮态接线缺失');
  p(/var\(--brand-light\)/.test(S.wxss) && /var\(--fill-soft\)/.test(S.wxss), '深浅色主题令牌缺失');

  /* ---- 行为回放：真跑 _emit ---- */
  const base = {
    mode: 'class', group: 'ALL', members: MEMBERS,
    manualExcluded: { 2: true }, autoExcluded: {},
    searchKw: '', onlyExcluded: false,
    rangeStart: '1', rangeEnd: '45', customText: ''
  };
  const full = runEmit(S.js, rt, ms, Object.assign({}, base));
  p(!!full && full.data.displayMembers.length === 3 && full.data.selectedCount === 2
    && full.data.excludedCount === 1, '默认全量与排除计数错误');
  p(full.event && full.event.detail.items.length === 2, '奖池应排除 1 人（items=2）');

  // 拼音首字母 / 多音字 sal、my
  const bySal = runEmit(S.js, rt, ms, Object.assign({}, base, { searchKw: 'sal' }));
  p(bySal.data.displayMembers.length === 1 && bySal.data.displayMembers[0].name === '示例成员01',
    '拼音首字母 sal 未命中示例成员01');
  const byMy = runEmit(S.js, rt, ms, Object.assign({}, base, { searchKw: 'my' }));
  p(byMy.data.displayMembers.length === 1 && byMy.data.displayMembers[0].name === '示例成员13',
    '拼音首字母 my 未命中示例成员13');
  const byCn = runEmit(S.js, rt, ms, Object.assign({}, base, { searchKw: '张' }));
  p(byCn.data.displayMembers.length === 1 && byCn.data.displayMembers[0].name === '张三', '中文快搜失效');
  const byTail = runEmit(S.js, rt, ms, Object.assign({}, base, { searchKw: '03' }));
  p(byTail.data.displayMembers.length === 1 && byTail.data.displayMembers[0].name === '张三', '学号尾号快搜失效');

  // 核心不变量：搜索 1 人后点排除，奖池与计数真源不变（其余同学仍在奖池）
  const searchedOne = runEmit(S.js, rt, ms, Object.assign({}, base, { searchKw: 'sal' }));
  p(searchedOne.data.items.length === 2 && searchedOne.data.selectedCount === 2
    && searchedOne.data.excludedCount === 1 && searchedOne.event.detail.items.length === 2,
    '搜索污染了 items 奖池或 selectedCount/excludedCount 真源');

  // 只看已排除 + 与搜索叠加
  const onlyEx = runEmit(S.js, rt, ms, Object.assign({}, base, { onlyExcluded: true }));
  p(onlyEx.data.displayMembers.length === 1 && onlyEx.data.displayMembers[0].id === 2
    && onlyEx.data.selectedCount === 2 && onlyEx.data.excludedCount === 1,
    '只看已排除未缩展示或污染真源');
  const exAndKw = runEmit(S.js, rt, ms, Object.assign({}, base, { onlyExcluded: true, searchKw: 'my' }));
  p(exAndKw.data.displayMembers.length === 1 && exAndKw.data.displayMembers[0].id === 2,
    '搜索与只看已排除叠加错误');
  const exAndMiss = runEmit(S.js, rt, ms, Object.assign({}, base, { onlyExcluded: true, searchKw: 'sal' }));
  p(exAndMiss.data.displayMembers.length === 0 && exAndMiss.data.onlyExcluded === true,
    '无命中空态判定或开关保持错误');

  // N=0 自动复位为全量
  const zeroEx = runEmit(S.js, rt, ms, Object.assign({}, base, {
    manualExcluded: {}, autoExcluded: {}, onlyExcluded: true
  }));
  p(zeroEx.data.onlyExcluded === false && zeroEx.data.displayMembers.length === 3,
    '排除人数为 0 时未自动复位全量');

  // 切组只影响展示副本，不改奖池真源
  const grpA = runEmit(S.js, rt, ms, Object.assign({}, base, { group: 'A' }));
  p(grpA.data.displayMembers.length === 2 && grpA.data.items.length === 2 && grpA.data.excludedCount === 0,
    '切组口径错误');

  /* ---- 复位路径（切组/切模式/切班/全部恢复） ---- */
  p(/onModeChange\(e\) \{[\s\S]{0,160}searchKw: '', onlyExcluded: false/.test(js), '切模式未复位搜索态');
  p(/onGroupChange\(e\) \{[\s\S]{0,160}searchKw: '', onlyExcluded: false/.test(js), '切组未复位搜索态');
  p(/'classId': function \(\) \{[\s\S]{0,320}searchKw: '', onlyExcluded: false/.test(js), '切班 observer 未复位搜索态');
  p(/onRestoreAll\(\) \{[\s\S]{0,240}searchKw: '', onlyExcluded: false/.test(js), '全部恢复未复位搜索态');
  p(!/AI|智能/.test(S.wxml), '界面出现 AI 字眼');

  /* ---- 1.0.9.69 rework：纯数字 guard + 纯视图刷新不中断抽奖 + 纯空格空态 ---- */
  p(S.js.indexOf("const digits = /^\\d+$/.test(kw) ? kw : '';") >= 0,
    '尾号/序号快搜未收紧为纯数字关键词');
  p(/_syncDisplay\(\)/.test(js), '纯视图刷新方法缺失');
  const syncBody = methodBlock(js, '_syncDisplay');
  p(!!syncBody && !/triggerEvent/.test(syncBody), '_syncDisplay 不得 triggerEvent(change) 中断抽奖滚动');
  ['onSearchInput', 'onSearchClear', 'onToggleOnlyExcluded', 'onViewClear'].forEach((h) => {
    const b = methodBlock(js, h);
    p(!!b && /this\._syncDisplay\(\)/.test(b) && !/this\._emit\(\)/.test(b),
      h + ' 仍触发 _emit(change)，会中断正在滚动的抽奖');
  });
  p(/hasSearchKw: !!kw/.test(js), 'hasSearchKw 未按 trim 后关键词派生');
  p(/\(hasSearchKw \|\| onlyExcluded\)/.test(wxml)
    && /wx:if="\{\{searchKw\}\}"[^>]*catchtap="onSearchClear"/.test(wxml),
    '专属空态未改判 hasSearchKw 或清空按钮口径被破坏');
  const mix1 = runEmit(S.js, rt, ms, Object.assign({}, base, { searchKw: '不存在1' }));
  const mix2 = runEmit(S.js, rt, ms, Object.assign({}, base, { searchKw: 'z1' }));
  p(mix1.data.displayMembers.length === 0 && mix2.data.displayMembers.length === 0,
    '混合关键词抠数字误命中无关同学');
  const byDigit = runEmit(S.js, rt, ms, Object.assign({}, base, { searchKw: '1' }));
  p(byDigit.data.displayMembers.length === 1 && byDigit.data.displayMembers[0].name === '示例成员01',
    '纯数字尾号/序号快搜失效');
  const blank = runEmit(S.js, rt, ms, Object.assign({}, base, { searchKw: '   ' }));
  p(blank.data.hasSearchKw === false && blank.data.displayMembers.length === 3,
    '纯空格误入筛选空态');
  const syncRun = runSyncDisplay(S.js, ms, Object.assign({}, base, { searchKw: 'sal' }));
  p(!!syncRun && syncRun.event === null && syncRun.data.displayMembers.length === 1
    && syncRun.data.displayMembers[0].name === '示例成员01' && syncRun.data.hasSearchKw === true,
    '纯视图刷新误发 change 或展示计算与 _emit 不同源');
  return out;
}

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const base = judge(RAW);
if (base.length) base.forEach(bad);
else ok('全部基础判据通过');

function mutate(label, key, from, to) {
  if (RAW[key].indexOf(from) < 0) { bad(label + '：变异锚点未命中'); return; }
  const S = Object.assign({}, RAW);
  S[key] = RAW[key].replace(from, to);
  const res = judge(S);
  if (res.length) ok(label + '：变异后翻红 ' + res.length + ' 项');
  else bad(label + '：变异后仍全绿（门禁失效）');
}
mutate('变异1 拼音快搜不再调用 matchName', 'js', 'ms.matchName(m.name, kw)', 'false');
mutate('变异2 搜索直接污染奖池 items', 'js',
  'items = rt.memberItems(d.members, d.group, excluded);',
  "items = rt.memberItems(d.searchKw ? [{ id: 1, name: '示例成员01', groupTag: 'A', tail: '01', seq: 1 }] : d.members, d.group, excluded);");
mutate('变异3 只看已排除不复位（N=0 困死）', 'js',
  'onlyExcluded: !!(d.onlyExcluded && excludedCount > 0),',
  'onlyExcluded: !!d.onlyExcluded,');
mutate('变异4 搜索框清空改为冒泡', 'wxml', 'catchtap="onSearchClear"', 'bindtap="onSearchClear"');
mutate('变异5 空态清空改为冒泡', 'wxml', 'catchtap="onViewClear"', 'bindtap="onViewClear"');
mutate('变异6 切组不复位搜索态', 'js',
  "this.setData({ group: key, searchKw: '', onlyExcluded: false }, () => this._emit());",
  'this.setData({ group: key }, () => this._emit());');
mutate('变异7 切班 observer 不复位搜索态', 'js',
  'leaveExcludeOn: false, leaveTodayCount: 0, searchKw: \'\', onlyExcluded: false',
  "leaveExcludeOn: false, leaveTodayCount: 0");
mutate('变异8 全部恢复不复位搜索态', 'js',
  "leaveExcludeOn: false, searchKw: '', onlyExcluded: false\n      }, () => this._emit());\n      wx.showToast",
  "leaveExcludeOn: false\n      }, () => this._emit());\n      wx.showToast");
mutate('变异9 只看已排除胶囊高亮丢失', 'wxml',
  "class=\"ts-ex-count {{onlyExcluded ? 'on' : ''}}\"",
  'class="ts-ex-count"');
mutate('变异10 混合关键词抠数字回退', 'js',
  "const digits = /^\\d+$/.test(kw) ? kw : '';",
  "const digits = kw.replace(/\\D/g, '');");
mutate('变异11 _syncDisplay 触发 change 中断抽奖', 'js',
  '    _syncDisplay() {\n      const v = viewOf(this.data);',
  "    _syncDisplay() {\n      this.triggerEvent('change', {});\n      const v = viewOf(this.data);");
mutate('变异12 onSearchInput 改回 _emit', 'js',
  "this.setData({ searchKw: String((e && e.detail && e.detail.value) || '') }, () => this._syncDisplay());",
  "this.setData({ searchKw: String((e && e.detail && e.detail.value) || '') }, () => this._emit());");
mutate('变异13 专属空态判回 searchKw（纯空格误入）', 'wxml',
  '!displayMembers.length && (hasSearchKw || onlyExcluded)',
  '!displayMembers.length && (searchKw || onlyExcluded)');
mutate('变异14 hasSearchKw 不 trim（纯空格误判）', 'js',
  'hasSearchKw: !!kw', 'hasSearchKw: !!d.searchKw');
mutate('变异15 纯视图刷新不走 viewOf 单一真源', 'js',
  '    _syncDisplay() {\n      const v = viewOf(this.data);',
  '    _syncDisplay() {\n      const v = { displayMembers: [], excluded: {}, excludedCount: 0, onlyExcluded: false, hasSearchKw: false };');

console.log(failed === 0 ? '✅ check-tool-source-search 全部通过' : '❌ check-tool-source-search 失败 ' + failed + ' 项');
process.exit(failed === 0 ? 0 : 1);
