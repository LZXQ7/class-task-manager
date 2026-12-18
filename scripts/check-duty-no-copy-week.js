#!/usr/bin/env node
/**
 * 反向门禁（M4）：值日 / 演讲视图「复制本周」已移除（2026-12-17 · card#918）
 * 钉死已回退特性，防止被好心接回；虚假源 week-schedule-copy.js 已无消费方须一并删除。
 * 判据 + 故障注入自证（把按钮塞回样本必须翻红）。
 * 用法：node scripts/check-duty-no-copy-week.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => { try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); } catch (e) { return ''; } };
const stripJs = (t) => String(t || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const stripWxml = (t) => String(t || '').replace(/<!--[\s\S]*?-->/g, '');

const REL = {
  js: 'miniprogram/pages/duty/index.js',
  wxml: 'miniprogram/pages/duty/index.wxml',
  wxss: 'miniprogram/pages/duty/index.wxss'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function audit(S) {
  const bad = [];
  const p = (c, m) => { if (!c) bad.push(m); };
  const js = stripJs(S.js);
  const wxml = stripWxml(S.wxml);
  const wxss = S.wxss;
  p(!/复制本周/.test(wxml), 'wxml 仍残留「复制本周」按钮');
  p(!/onCopyWeek/.test(js + wxml), 'js/wxml 仍残留 onCopyWeek 入口');
  p(!/dt-copy-week-btn/.test(wxml + wxss), '样式 / 类名仍残留 dt-copy-week-btn');
  p(!/week-schedule-copy/.test(js), '值日页仍 require 已删的 week-schedule-copy 真源');
  p(!fs.existsSync(path.join(ROOT, 'miniprogram/utils/week-schedule-copy.js')),
    'week-schedule-copy.js 真源未删除（已无消费方，属死代码）');
  /* 方案1 空课速查不得被误伤：真源仍在、课表抽屉双段切换与复制入口仍在（在 timetable 而非 duty） */
  const ttJs = read('miniprogram/pages/timetable/index.js');
  p(fs.existsSync(path.join(ROOT, 'miniprogram/utils/free-slots.js')), '误删方案1 空课速查真源');
  p(/onFreeGroup\s*\(/.test(ttJs) && /onCopyFreeSlot\s*\(/.test(ttJs), '误伤方案1 空课分组/复制入口');
  return bad;
}

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const ug = (m) => { failed++; console.log('  ✗ ' + m); };
const base = audit(RAW);
if (base.length) base.forEach(ug);
else ok('基础判据通过：复制本周按钮 / 入口 / 样式 / 死代码全清，方案1 未误伤');

/* 故障注入：把按钮塞回样本，门禁必须翻红（否则反向门禁失效，M2） */
const inject = Object.assign({}, RAW);
inject.wxml = RAW.wxml.replace(
  '<view data-pressable class="dt-admin-btn dt-mine-btn {{onlyMine ? \'on\' : \'\'}}" bindtap="onOnlyMine"',
  '<view data-pressable class="dt-admin-btn dt-copy-week-btn" catchtap="onCopyWeek">复制本周</view>\n      <view data-pressable class="dt-admin-btn dt-mine-btn {{onlyMine ? \'on\' : \'\'}}" bindtap="onOnlyMine"'
);
const res = audit(inject);
if (res.length) ok('故障注入被抓：塞回复制本周按钮后翻红 ' + res.length + ' 项');
else ug('故障注入漏放：反向门禁失效（假绿）');

console.log(failed === 0 ? '✅ check-duty-no-copy-week 全部通过' : '❌ check-duty-no-copy-week 失败 ' + failed + ' 项');
process.exit(failed === 0 ? 0 : 1);
