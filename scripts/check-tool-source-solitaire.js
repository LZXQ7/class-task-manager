#!/usr/bin/env node
/**
 * 2027-01-02 方案3：小工具共享数据源群接龙一键清洗与数字范围排除号
 * ============================================================
 * ① 纯函数：真跑 random-tools.cleanSolitaireText / parseExcludedNumbers / numberItems 第三参；
 * ② 组件：vm 真加载生产 tool-source/index.js，回放 _emit、规模胶囊、排除号输入、
 *    接龙清洗、切班/切模式复位与 reset:true 透传（抽奖/排序双页同源受益）；
 * ③ 静态：wxml/wxss 契约与既有搜索/预设门禁不变；
 * ④ 变异：破坏任一处契约必须翻红（M2 假绿防线）。
 * 用法：node scripts/check-tool-source-solitaire.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (s) => String(s || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const stripXml = (s) => String(s || '').replace(/<!--[\s\S]*?-->/g, '');

let bad = 0;
const ok = (m) => console.log('PASS  ' + m);
const fail = (m) => { bad++; console.log('FAIL  ' + m); };
const p = (cond, m) => { if (cond) ok(m); else fail(m); };

const RT_PATH = 'miniprogram/pkg-tools/utils/random-tools.js';
const JS_PATH = 'miniprogram/pkg-tools/components/tool-source/index.js';
const WXML_PATH = 'miniprogram/pkg-tools/components/tool-source/index.wxml';
const WXSS_PATH = 'miniprogram/pkg-tools/components/tool-source/index.wxss';
const rtSrc = read(RT_PATH);
const jsSrc = stripJs(read(JS_PATH));
const wxmlSrc = stripXml(read(WXML_PATH));
const wxssSrc = read(WXSS_PATH);
global.wx = { getStorageSync: () => null, setStorageSync: () => {} };
const RT = require(path.join(ROOT, RT_PATH));
const MS = require(path.join(ROOT, 'miniprogram/utils/member-search.js'));

console.log('===== check-tool-source-solitaire：群接龙清洗 / 数字范围排除号 =====');

/* ① 纯函数回放 */
p(typeof RT.cleanSolitaireText === 'function' && typeof RT.parseExcludedNumbers === 'function',
  '① 导出 cleanSolitaireText / parseExcludedNumbers');
const raw = [
  '#接龙（请按格式接序）',
  '格式：姓名',
  '1. 张三(已接龙)',
  '2、李四（已完成）',
  '3) 王五',
  '④赵六(2班)',
  '张三',
  '',
  '7. 钱七（占位）'
].join('\n');
const rawBefore = raw;
const cleaned = RT.cleanSolitaireText(raw);
p(cleaned.count === 5 && cleaned.text === '张三\n李四\n王五\n赵六(2班)\n钱七',
  '① 剔除标题/说明行、行首序号、行尾状态备注并按行去空去重（实际 ' + JSON.stringify(cleaned.items.map((x) => x.name)) + '）');
p(cleaned.items.every((x) => x.id === 'c:' + x.name) && cleaned.removed >= 4,
  '① items 与 parseCustom 同源、removed 统计清洗处数（实际 ' + cleaned.removed + '）');
p(raw === rawBefore, '① 清洗不改入参');
const dark1 = '#接龙\n班级元旦聚餐报名\n格式：姓名+人数\n1. 张三\n2. 李四';
const dark2 = '#接龙\n周五活动报名\n接龙规则：按序号\n1. 张三(已接龙)\n2. 李四';
p(RT.cleanSolitaireText(dark1).text === '张三\n李四'
  && RT.cleanSolitaireText(dark2).text === '张三\n李四',
  '① 暗卷回放：多行接龙活动标题/格式说明不混入名单');
p(RT.cleanSolitaireText('张三\n李四\n王五').text === '张三\n李四\n王五',
  '① 无编号纯人名名单不被误剔除');
p(RT.cleanSolitaireText('#接龙\n#接龙').count === 0, '① 全无效文本 fail-closed');
p(RT.parseExcludedNumbers('7, 19、23 7；abc 0 -3 10000').join(',') === '7,19,23',
  '① 排除号解析空白/逗号/顿号/分号分隔、去重并滤非法项');
p(RT.numberItems(1, 45).items.length === 45 && RT.numberItems(1, 45).error === '',
  '① numberItems 二参契约不变');
const excl = RT.numberItems(1, 45, '7 19 99');
p(excl.items.length === 43 && excl.excludedCount === 2 && excl.items.every((x) => x.name !== '7' && x.name !== '19'),
  '① 第三参剔除范围内排除号并统计 excludedCount=2');
const allOut = RT.numberItems(7, 7, '7');
p(allOut.items.length === 0 && !!allOut.error && allOut.excludedCount === 1,
  '① 全部被排除时返回明确 error');
p(RT.numberItems(5, 1).error === '起始号不能大于结束号' && RT.numberItems(1, 201).error.indexOf('最多') >= 0,
  '① 既有合法性与上限校验不变');

/* ② 组件 vm 真加载回放 */
function loadComp(src, rtOverride) {
  let cfg = null;
  const calls = { toast: [], events: [] };
  const rtMod = rtOverride || RT;
  const box = {
    module: { exports: {} }, exports: {}, console,
    Object, String, Array, Number, Math, Date, RegExp, JSON, Set, Map, Boolean, Error,
    parseInt, parseFloat, isNaN, Promise, setTimeout, clearTimeout,
    Component: (o) => { cfg = o; },
    getApp: () => ({ globalData: {} }),
    wx: {
      showToast: (o) => calls.toast.push(o),
      getStorageSync: () => null,
      setStorageSync: () => {}
    },
    require: (id) => {
      if (String(id).indexOf('random-tools') >= 0) return rtMod;
      if (String(id).indexOf('member-search') >= 0) return MS;
      if (String(id).indexOf('/api') >= 0) {
        return { leaveBoard: () => Promise.resolve({}), memberList: () => Promise.resolve({}) };
      }
      return {};
    }
  };
  vm.runInNewContext(src, box, { filename: 'tool-source.js' });
  return { cfg, calls };
}
const { cfg, calls } = loadComp(jsSrc);
p(!!cfg && cfg.methods && typeof cfg.methods.onSolitaireClean === 'function'
  && typeof cfg.methods.onRangeSizeTap === 'function' && typeof cfg.methods.onRangeExcludedInput === 'function',
  '② 组件方法齐全');
p(cfg.data.rangeSizes.length === 4 && cfg.data.rangeExcluded === '' && cfg.data.rangeExcludedCount === 0,
  '② data 默认规模胶囊与排除号态');

function mkCtx(compCfg, data) {
  const d = Object.assign({}, compCfg.data, data || {});
  return Object.assign({}, compCfg.methods, {
    data: d,
    properties: { classId: 0, mode: 'class' },
    setData(patch, cb) { Object.assign(this.data, patch); if (typeof cb === 'function') cb(); },
    triggerEvent(name, detail) { this._lastEvent = { name, detail }; }
  });
}
const ctx = mkCtx(cfg, { mode: 'number', rangeStart: '1', rangeEnd: '45', rangeExcluded: '7 19' });
ctx._emit();
p(ctx.data.items.length === 43 && ctx.data.rangeExcludedCount === 2
  && /排除 2 个/.test(ctx.data.label) && ctx._lastEvent.detail.count === 43,
  '② _emit 传排除号并实时同步已排除 N 个与候选数 43');
ctx.onRangeSizeTap({ currentTarget: { dataset: { start: 1, end: 45 } } });
p(ctx.data.rangeStart === '1' && ctx.data.rangeEnd === '45' && ctx._lastEvent.detail.reset === true,
  '② 规模胶囊回填并 _emit({reset:true}) 清旧结果');
ctx.onRangeSizeTap({ currentTarget: { dataset: { start: 'x', end: '45' } } });
p(ctx.data.rangeEnd === '45' && ctx._lastEvent.detail.reset === true,
  '② 非法规模入参 fail-closed 不写候选');
ctx.onRangeExcludedInput({ detail: { value: '7 19 23' } });
p(ctx.data.items.length === 42 && ctx.data.rangeExcludedCount === 3 && ctx._lastEvent.detail.reset === true,
  '② 排除号输入实时刷新候选与提示');
ctx.onModeChange({ detail: { key: 'custom' } });
p(ctx.data.rangeExcluded === '' && ctx.data.rangeExcludedCount === 0, '② 切模式复位排除号防串池');
const ctx2 = mkCtx(cfg, { mode: 'number', rangeExcluded: '7', rangeExcludedCount: 1 });
cfg.observers['classId'].call(ctx2);
p(ctx2.data.rangeExcluded === '' && ctx2.data.rangeExcludedCount === 0, '② 切班 observer 复位排除号');
const ctx3 = mkCtx(cfg, { mode: 'custom', customText: raw });
ctx3.onSolitaireClean();
p(ctx3.data.customText === '张三\n李四\n王五\n赵六(2班)\n钱七'
  && ctx3._lastEvent.detail.reset === true && calls.toast.length === 1,
  '② 清洗接龙写回 customText、saveCustom 与 _emit({reset:true})');
ctx3.onSolitaireClean();
p(calls.toast.length === 2 && /干净格式/.test(calls.toast[1].title), '② 无变化给出清晰 toast');
ctx3.setData({ customText: '#接龙\n#接龙' });
ctx3.onSolitaireClean();
p(calls.toast.length === 3 && /没有可清洗/.test(calls.toast[2].title), '② 无有效项给出清晰 toast');

/* ①② 退回整改暗卷 3 组生产源码真实回放（a 计数失真 / b 尾换行误清 / c 与 parseCustom 语义分裂） */
const std = '1. 张三\n2. 李四\n3. 王五';
const rStd = RT.cleanSolitaireText(std);
p(rStd.count === 3 && rStd.text === '张三\n李四\n王五' && rStd.removed === 3,
  '① 暗卷(a)：标准接龙行首序号剥离计入 removed=3（实际 ' + rStd.removed + '）');
const tagged = '1. 张三（已完成）\n2. 李四（报名）';
const rTagged = RT.cleanSolitaireText(tagged);
p(rTagged.count === 2 && rTagged.text === '张三\n李四' && rTagged.removed === 4,
  '① 暗卷(a)：行尾括号备注剥离计入 removed=4（实际 ' + rTagged.removed + '）');
const compA = loadComp(jsSrc);
const ctxA = mkCtx(compA.cfg, { mode: 'custom', customText: std });
ctxA.onSolitaireClean();
p(compA.calls.toast.length === 1 && compA.calls.toast[0].title === '已清洗 3 项（去除 3 处）',
  '② 暗卷(a)：清洗 toast 准确报「已清洗 3 项（去除 3 处）」');
const tail = '张三\n李四\n';
const rTail = RT.cleanSolitaireText(tail);
p(rTail.count === 2 && rTail.text === '张三\n李四' && rTail.removed === 0,
  '① 暗卷(b)：尾部纯换行归一化不计入 removed（实际 ' + rTail.removed + '）');
const compB = loadComp(jsSrc);
const ctxB = mkCtx(compB.cfg, { mode: 'custom', customText: tail });
ctxB.onSolitaireClean();
p(compB.calls.toast.length === 1 && /名单已是干净格式/.test(compB.calls.toast[0].title)
  && !ctxB._lastEvent && ctxB.data.customText === tail,
  '② 暗卷(b)：仅尾换行干净名单提示「名单已是干净格式」且不发 change / 不触发 _emit({reset:true}) 清旧结果');
const sameSrc = ['1. 张三 2601\n2. 李四 示例班级B', '1. 张三,李四\n2. 王五'];
p(sameSrc.every((s) => {
  const r = RT.cleanSolitaireText(s);
  return JSON.stringify(r.items) === JSON.stringify(RT.parseCustom(r.text))
    && r.count === RT.parseCustom(r.text).length;
}), '① 暗卷(c)：cleanSolitaireText(s).items 与 parseCustom(text) 100% 同源');
const compC1 = loadComp(jsSrc);
const ctxC1 = mkCtx(compC1.cfg, { mode: 'custom', customText: sameSrc[0] });
ctxC1.onSolitaireClean();
const compC2 = loadComp(jsSrc);
const ctxC2 = mkCtx(compC2.cfg, { mode: 'custom', customText: sameSrc[1] });
ctxC2.onSolitaireClean();
p(compC1.calls.toast[0].title === '已清洗 4 项（去除 2 处）' && ctxC1._lastEvent.detail.count === 4 && ctxC1.data.items.length === 4
  && compC2.calls.toast[0].title === '已清洗 3 项（去除 2 处）' && ctxC2._lastEvent.detail.count === 3 && ctxC2.data.items.length === 3,
  '② 暗卷(c)：写回后 _emit 的 selectedCount 与 toast 项数严格一致（4/3，M1/M5）');

/* ①② rework-2 退回整改真实回放：CRLF 归一化同源（M1）/ 合法分隔名单误报「去除 0 处」与误清奖池（M5） */
const crlfCases = ['张三\r\n李四\r\n', '张三\r\n李四'];
crlfCases.forEach((s, i) => {
  const comp = loadComp(jsSrc);
  const c = mkCtx(comp.cfg, { mode: 'custom', customText: s });
  c.onSolitaireClean();
  p(comp.calls.toast.length === 1 && comp.calls.toast[0].title === '名单已是干净格式'
    && !c._lastEvent && c.data.customText === s,
    '② rework-2 CRLF(' + (i + 1) + ')：CRLF 干净名单报「名单已是干净格式」且不发 change / 不 reset');
});
const sepCases = [
  { s: '张三 李四 王五', n: 3, text: '张三\n李四\n王五' },
  { s: '张三,李四', n: 2, text: '张三\n李四' },
  { s: '张三，李四', n: 2, text: '张三\n李四' }
];
sepCases.forEach((tc, i) => {
  const comp = loadComp(jsSrc);
  const c = mkCtx(comp.cfg, { mode: 'custom', customText: tc.s });
  c.onSolitaireClean();
  p(c.data.customText === tc.text && comp.calls.toast.length === 1
    && comp.calls.toast[0].title === '已整理为 ' + tc.n + ' 项（每行一项）'
    && comp.calls.toast[0].title.indexOf('去除 0 处') < 0
    && c._lastEvent && c._lastEvent.detail.reset !== true && c._lastEvent.detail.count === tc.n,
    '② rework-2 分隔(' + (i + 1) + ')：合法分隔名单规整每行一项、报「已整理为 N 项」无「去除 0 处」且 reset !== true');
});
const compReal = loadComp(jsSrc);
const ctxReal = mkCtx(compReal.cfg, { mode: 'custom', customText: raw });
ctxReal.onSolitaireClean();
p(compReal.calls.toast[0].title === '已清洗 5 项（去除 ' + cleaned.removed + ' 处）'
  && ctxReal._lastEvent.detail.reset === true,
  '② rework-2 真清洗：接龙仍触发 reset: true 且报「去除 M 处」');

/* ③ 静态契约 */
p(/data-start="\{\{item\.start\}\}"[\s\S]{0,140}catchtap="onRangeSizeTap"/.test(wxmlSrc)
  && /data-end="\{\{item\.end\}\}"/.test(wxmlSrc), '③ 规模胶囊 dataset 与 catchtap 接线');
p(/value="\{\{rangeExcluded\}\}"[\s\S]{0,120}bindinput="onRangeExcludedInput"/.test(wxmlSrc)
  && /已排除 \{\{rangeExcludedCount\}\} 个/.test(wxmlSrc), '③ 排除号输入与实时提示');
p(/wx:if="\{\{customText\}\}"[\s\S]{0,160}catchtap="onSolitaireClean"/.test(wxmlSrc)
  && /清洗接龙/.test(wxmlSrc), '③ 自定义区非空显示「清洗接龙」catchtap');
p(/\.ts-solitaire-clean\s*\{[^}]*var\(--brand\)/.test(wxssSrc)
  && /\.ts-range-chip\s*\{[^}]*border-radius:\s*999rpx/.test(wxssSrc), '③ 样式走已定义主题令牌');
p(/onSearchInput\(e\)[\s\S]{0,240}this\._syncDisplay\(\)/.test(jsSrc),
  '③ 搜索仍只走 _syncDisplay 不发 change（守既有门禁）');

/* ④ 反向变异自证 */
function mutate(src, from, to) {
  if (src.indexOf(from) < 0) return null;
  return src.replace(from, to);
}
function loadRt(src) {
  const box = { module: { exports: {} }, console, require: require };
  box.exports = box.module.exports;
  vm.runInNewContext(src, box, { filename: 'random-tools-mutant.js' });
  return box.module.exports;
}
const mTitle = mutate(rtSrc, "/^#+\\s*/.test(line)", 'false');
if (!mTitle) fail('④ 变异锚点未命中：接龙标题剔除');
else p(loadRt(mTitle).cleanSolitaireText('#接龙\n张三\n李四').count !== 2,
  '④ 变异自证：无编号时去掉 # 标题剔除 → #接龙 混入名单 → 本门禁会红');
const mNum = mutate(rtSrc, '/^\\s*(?:\\d+\\s*[.、)）:：]|[（(]\\s*\\d+\\s*[）)]|[①②③④⑤⑥⑦⑧⑨⑩])\\s*/', '/$^/');
if (!mNum) fail('④ 变异锚点未命中：行首序号剥离');
else p(loadRt(mNum).cleanSolitaireText(raw).items.some((x) => /^\d/.test(x.name)),
  '④ 变异自证：不剥行首序号 → 名次残留 → 本门禁会红');
const mHead = mutate(rtSrc, '(firstIndexed >= 0 && idx < firstIndexed)', 'false');
if (!mHead) fail('④ 变异锚点未命中：首个编号行前剔除说明行');
else p(loadRt(mHead).cleanSolitaireText(dark1).text !== '张三\n李四',
  '④ 变异自证：不剔首个编号行前说明 → 活动标题混入名单 → 本门禁会红');
const mExcl = mutate(rtSrc, 'if (excluded[n]) continue;', '');
if (!mExcl) fail('④ 变异锚点未命中：排除号剔除');
else p(loadRt(mExcl).numberItems(1, 45, '7 19').items.length !== 43,
  '④ 变异自证：不剔除排除号 → 候选仍 45 → 本门禁会红');
const mEmit = mutate(jsSrc, 'const r = rt.numberItems(d.rangeStart, d.rangeEnd, d.rangeExcluded);',
  'const r = rt.numberItems(d.rangeStart, d.rangeEnd);');
if (!mEmit) fail('④ 变异锚点未命中：_emit 传排除号');
else {
  const r = loadComp(mEmit);
  const c = mkCtx(r.cfg, { mode: 'number', rangeStart: '1', rangeEnd: '45', rangeExcluded: '7 19' });
  c._emit();
  p(c.data.items.length !== 43, '④ 变异自证：_emit 漏传排除号 → 双页候选不剔除 → 本门禁会红');
}
const mReset = mutate(jsSrc,
  'this.setData({ customText: r.text }, () => this._emit({ reset: true }));',
  'this.setData({ customText: r.text }, () => this._emit());');
if (!mReset) fail('④ 变异锚点未命中：清洗 reset 透传');
else {
  const r = loadComp(mReset);
  const c = mkCtx(r.cfg, { mode: 'custom', customText: raw });
  c.onSolitaireClean();
  p(c._lastEvent.detail.reset !== true, '④ 变异自证：清洗漏 reset → 旧抽签/排序结果残留 → 本门禁会红');
}
const mXml = mutate(wxmlSrc, 'catchtap="onSolitaireClean"', 'bindtap="onSolitaireClean"');
if (!mXml) fail('④ 变异锚点未命中：清洗按钮事件隔离');
else p(!/catchtap="onSolitaireClean"/.test(mXml), '④ 变异自证：清洗按钮误触输入 → 本门禁会红');
const mA = mutate(rtSrc,
  "if (LEADING_INDEX_RE.test(clean)) { removed += 1; clean = clean.replace(LEADING_INDEX_RE, ''); }",
  "if (LEADING_INDEX_RE.test(clean)) { clean = clean.replace(LEADING_INDEX_RE, ''); }");
if (!mA) fail('④ 变异锚点未命中：行首序号剥离计入 removed');
else p(loadRt(mA).cleanSolitaireText(std).removed === 0,
  '④ 变异自证：序号剥离不计入 removed → 标准接龙报「去除 0 处」 → 本门禁会红');
const mB = mutate(jsSrc,
  "      if (r.text === normBefore) {\n        wx.showToast({ title: '名单已是干净格式', icon: 'none' });\n        return;\n      }", '');
if (!mB) fail('④ 变异锚点未命中：干净名单判据');
else {
  const r = loadComp(mB);
  const c = mkCtx(r.cfg, { mode: 'custom', customText: tail });
  c.onSolitaireClean();
  p(r.calls.toast.length === 1 && !/干净格式/.test(r.calls.toast[0].title) && !!c._lastEvent,
    '④ 变异自证：去掉干净名单判据 → 尾换行被当成清洗并发 change → 本门禁会红');
}
const mTail = mutate(rtSrc,
  "const normalized = String(text == null ? '' : text).replace(/\\r\\n?/g, '\\n').trim();",
  "const normalized = String(text == null ? '' : text).replace(/\\r\\n?/g, '\\n');");
if (!mTail) fail('④ 变异锚点未命中：首尾空白归一化');
else p(loadRt(mTail).cleanSolitaireText(tail).removed !== 0,
  '④ 变异自证：去掉首尾换行归一化 → 尾空行计入 removed → 干净名单误判清洗 → 本门禁会红');
const mC = mutate(rtSrc, 'const items = parseCustom(joined);',
  "const items = cleanLines.map((name) => ({ id: 'c:' + name, name }));");
if (!mC) fail('④ 变异锚点未命中：parseCustom 单一真源拆项');
else p(JSON.stringify(loadRt(mC).cleanSolitaireText(sameSrc[0]).items)
      !== JSON.stringify(RT.parseCustom(loadRt(mC).cleanSolitaireText(sameSrc[0]).text)),
  '④ 变异自证：退回按行产出 items → 与 parseCustom(text) 分裂 → 本门禁会红');
const mCrlf = mutate(jsSrc,
  "const normBefore = before.replace(/\\r\\n?/g, '\\n').trim();",
  'const normBefore = before.trim();');
if (!mCrlf) fail('④ 变异锚点未命中：CRLF 归一化同源');
else {
  const r = loadComp(mCrlf);
  const c = mkCtx(r.cfg, { mode: 'custom', customText: crlfCases[0] });
  c.onSolitaireClean();
  p(r.calls.toast[0].title !== '名单已是干净格式',
    '④ 变异自证：去掉 \\r\\n 归一化 → CRLF 干净名单绕过判据 → 本门禁会红');
}
const mZeroToast = mutate(jsSrc,
  "      wx.showToast({ title: r.removed > 0\n        ? ('已清洗 ' + r.count + ' 项（去除 ' + r.removed + ' 处）')\n        : ('已整理为 ' + r.count + ' 项（每行一项）'), icon: 'none' });",
  "      wx.showToast({ title: '已清洗 ' + r.count + ' 项（去除 ' + r.removed + ' 处）', icon: 'none' });");
if (!mZeroToast) fail('④ 变异锚点未命中：去除 0 处文案分叉');
else {
  const r = loadComp(mZeroToast);
  const c = mkCtx(r.cfg, { mode: 'custom', customText: sepCases[0].s });
  c.onSolitaireClean();
  p(/去除 0 处/.test(r.calls.toast[0].title),
    '④ 变异自证：退回无条件「去除 0 处」文案 → 合法分隔名单弹自相矛盾 toast → 本门禁会红');
}
const mAlwaysReset = mutate(jsSrc,
  '      this.setData({ customText: r.text }, () => this._emit());',
  '      this.setData({ customText: r.text }, () => this._emit({ reset: true }));');
if (!mAlwaysReset) fail('④ 变异锚点未命中：候选池不变时不 reset');
else {
  const r = loadComp(mAlwaysReset);
  const c = mkCtx(r.cfg, { mode: 'custom', customText: sepCases[0].s });
  c.onSolitaireClean();
  p(c._lastEvent.detail.reset === true,
    '④ 变异自证：无条件 reset:true → 合法分隔名单误清已有抽奖/分组结果 → 本门禁会红');
}

console.log(bad === 0 ? '✅ check-tool-source-solitaire 全部通过' : '❌ check-tool-source-solitaire 失败 ' + bad + ' 项');
process.exit(bad === 0 ? 0 : 1);
