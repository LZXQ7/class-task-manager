#!/usr/bin/env node
/**
 * 门禁：信息页「添加/编辑倒数日」弹层 footer 底部边界隔离（2026-12-31 · card#1329）
 *
 * 根因：信息页是带原生悬浮 tabBar（占位 98rpx）的 Tab 页，
 *   <bottom-sheet footer="{{true}}"> 的 .sheet-footer 只给上/左右留白，
 *   底部让位归页面级 footer 内容自声明；原 .f-actions 仅固定 32rpx，
 *   导致「取消/保存」「删除/取消/保存」按钮落入悬浮底栏遮挡区。
 *
 * 判据覆盖：
 *   ① .f-actions 按全站同源双行兼容公式让开底栏 + 安全区（老引擎回退行 + max(env,32px) 兜底行）；
 *   ② .sheet-footer 已自带左右 32rpx，.f-actions 左右不重复叠加；
 *   ③ 弹层不写死 tabbar="{{false}}"（与 check-speech-board-page.js 1.0.9.75「5 个 Tab 页
 *      bottom-sheet 均保留 tabbar 让位」反向锁同源，防 body 内容落入悬浮底栏遮挡区）；
 *   ④ footer slot 三按钮接线（删除/取消/保存）与组件 .sheet-footer 约定不动。
 * 变异自证：改坏任一环必须翻红（≥8 组，内存副本，绝不写盘）。
 * 用法：node scripts/check-classinfo-countdown-footer.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripWxss = (t) => String(t || '').replace(/\/\*[\s\S]*?\*\//g, '');
const stripWxml = (t) => String(t || '').replace(/<!--[\s\S]*?-->/g, '');

const REL = {
  wxss: 'miniprogram/pages/classinfo/index.wxss',
  wxml: 'miniprogram/pages/classinfo/index.wxml',
  sheetWxss: 'miniprogram/components/bottom-sheet/index.wxss'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function ruleBody(wxss, selector) {
  const re = new RegExp('(?:^|[}\\s])' + selector + '\\s*\\{([\\s\\S]*?)\\}');
  const m = re.exec(wxss);
  return m ? m[1] : '';
}
function sheetBlock(wxml) {
  const i = wxml.indexOf('show="{{cdSheetShow}}"');
  if (i < 0) return '';
  const end = wxml.indexOf('</bottom-sheet>', i);
  return end < 0 ? '' : wxml.slice(Math.max(0, i - 120), end);
}

function judge(S) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const wxss = stripWxss(S.wxss);
  const wxml = stripWxml(S.wxml);
  const sheetWxss = stripWxss(S.sheetWxss);

  /* ---- 页面级 .f-actions 底部边界隔离 ---- */
  const body = ruleBody(wxss, '\\.f-actions');
  p(!!body, '.f-actions 规则缺失');
  p(/padding:\s*16rpx\s+0\s+32rpx\s*;/.test(body),
    '.f-actions 左右仍叠加 32rpx（.sheet-footer 已自带左右 32rpx，重复叠加使按钮偏窄）');
  p(!/padding:\s*16rpx\s+32rpx\s+32rpx\s*;/.test(body),
    '.f-actions 退回旧固定 32rpx 写法（悬浮 tabBar 遮挡按钮）');
  const fallback = body.indexOf('padding-bottom: calc(114rpx + env(safe-area-inset-bottom));');
  const modern = body.indexOf('padding-bottom: calc(114rpx + max(env(safe-area-inset-bottom), 32px));');
  p(fallback >= 0, '.f-actions 缺老引擎回退行 padding-bottom: calc(114rpx + env(safe-area-inset-bottom))');
  p(modern >= 0, '.f-actions 缺兜底行 padding-bottom: calc(114rpx + max(env(safe-area-inset-bottom), 32px))');
  p(fallback >= 0 && modern > fallback,
    '.f-actions 双行顺序错误：老引擎回退行须在前、max() 覆盖行在后');
  p(/display:\s*flex/.test(body) && /gap:\s*20rpx/.test(body), '.f-actions 按钮排布被破坏');

  /* ---- 弹层接线：底栏让位单一归属 footer ---- */
  const block = sheetBlock(wxml);
  p(!!block, '倒数日 bottom-sheet 缺失');
  p(/footer="\{\{true\}\}"/.test(block), '倒数日弹层未开启 footer slot');
  p(!/tabbar="\{\{false\}\}"/.test(block),
    '倒数日弹层写死 tabbar="{{false}}"：Tab 页 body 内容会落入悬浮底栏遮挡区（M1 同源反向锁）');
  p(/<view slot="footer" class="f-actions">/.test(block), 'footer slot 未挂 .f-actions');
  p(/bindtap="onCdDelete"/.test(block) && /bindtap="onCdSheetClose"/.test(block) && /bindtap="onCdSave"/.test(block),
    '倒数日 footer 三按钮（删除/取消/保存）接线不全');

  /* ---- 通用组件约定不动（硬红线） ---- */
  const footBody = ruleBody(sheetWxss, '\\.sheet-footer');
  p(/padding:\s*20rpx\s+32rpx\s+0\s*;/.test(footBody),
    '.sheet-footer 通用约定被改（应只给上/左右留白，底部让位归页面）');
  p(!/114rpx/.test(footBody), '.sheet-footer 误加了页面级 114rpx 让位（会与页面 footer 双倍叠加）');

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
mutate('变异1 退回旧固定 32rpx', 'wxss', 'padding: 16rpx 0 32rpx;', 'padding: 16rpx 32rpx 32rpx;');
mutate('变异2 删 max() 兜底行', 'wxss',
  'padding-bottom: calc(114rpx + max(env(safe-area-inset-bottom), 32px));',
  '/* removed */');
mutate('变异3 删老引擎回退行', 'wxss',
  'padding-bottom: calc(114rpx + env(safe-area-inset-bottom));',
  '/* removed */');
mutate('变异4 底部留白缩成 32rpx', 'wxss',
  'padding-bottom: calc(114rpx + env(safe-area-inset-bottom));',
  'padding-bottom: 32rpx;');
mutate('变异5 左右重复叠加 32rpx', 'wxss',
  'padding: 16rpx 0 32rpx;', 'padding: 16rpx 32rpx 32rpx;');
mutate('变异6 误加 tabbar=false', 'wxml', '    footer="{{true}}"\n', '    footer="{{true}}"\n    tabbar="{{false}}"\n');
mutate('变异7 footer 改 false', 'wxml', '    footer="{{true}}"\n', '    footer="{{false}}"\n');
mutate('变异8 删编辑态删除按钮', 'wxml',
  '<view wx:if="{{cdEditId}}" data-pressable class="btn btn-ghost f-del" bindtap="onCdDelete">删除</view>',
  '');

console.log(failed === 0 ? '✅ check-classinfo-countdown-footer 全部通过' : '❌ check-classinfo-countdown-footer 失败 ' + failed + ' 项');
process.exit(failed === 0 ? 0 : 1);
