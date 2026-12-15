#!/usr/bin/env node
/**
 * 门禁：考勤快捷日期胶囊（今/昨/前）+ 一键还原未保存修改（2026-12-15 · card#823 方案3）
 *
 * 判据覆盖：
 *   ① date-quick 保留 quickPills/alignRange 零回归，新增 pastQuickPills（只读现算、跨月跨年）；
 *   ② 快捷日期复用 onDateChange 的 guardShow 脏态防丢确认，禁止绕过丢草稿；
 *   ③ 还原仅脏态可见、经站内 dialog 确认后恢复已保存快照、清零 dirtyCount 并关闭离开拦截；
 *   ④ 执行回放：真跑 pastQuickPills + onQuickDate / onRevert / _doRevert 方法体。
 * 变异自证：改坏任一环必须翻红（≥6 组）。
 * 用法：node scripts/check-attendance-quick-revert.js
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
  fn: 'miniprogram/pkg-manage/utils/date-quick.js',
  js: 'miniprogram/pkg-manage/attendance/index.js',
  wxml: 'miniprogram/pkg-manage/attendance/index.wxml'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function methodBody(src, name) {
  const m = new RegExp(name + '\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n  \\}').exec(src);
  return m ? m[1] : '';
}
function loadFn(code) {
  const sandbox = { module: { exports: {} } };
  sandbox.exports = sandbox.module.exports;
  vm.runInNewContext(code, sandbox, { filename: 'date-quick.js' });
  return sandbox.module.exports;
}

function judge(S) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js);
  const wxml = stripWxml(S.wxml);

  /* ---- 静态判据 ---- */
  p(/const dateQuick = require\('\.\.\/utils\/date-quick'\);/.test(js), '考勤页未接入 date-quick 单一真源');
  p(/datePills: dateQuick\.pastQuickPills\(new Date\(\)\)/.test(js), '日期胶囊未在 onLoad 现算（应只读不落 storage）');
  p(/wx:for="\{\{datePills\}\}"/.test(wxml) && /catchtap="onQuickDate"/.test(wxml), '日期胶囊未渲染 / 缺 catchtap');
  const quickBody = methodBody(js, 'onQuickDate');
  p(!!quickBody && /this\.onDateChange\(\{ detail: \{ value: d \} \}\)/.test(quickBody), '快捷日期未复用 onDateChange');
  p(!/_doDateChange\(/.test(quickBody), '快捷日期绕过 onDateChange 脏态防丢（禁止绕过丢草稿）');

  p(/wx:if="\{\{dirtyCount > 0\}\}"[^>]*catchtap="onRevert"/.test(wxml), '还原按钮非脏态门控 / 缺 catchtap');
  const revertBody = methodBody(js, 'onRevert');
  p(!!revertBody && /if \(this\.data\.dirtyCount <= 0\) return;/.test(revertBody), '还原缺脏态守卫');
  p(/this\._guardThen\(\(\) => this\._doRevert\(\)\)/.test(revertBody), '还原未走站内 dialog 确认（_guardThen）');
  const doBody = methodBody(js, '_doRevert');
  p(!!doBody && /this\._savedAtt/.test(doBody), '还原未恢复已保存快照');
  p(/dirtyCount: 0/.test(doBody), '还原未清零 dirtyCount');
  p(/this\._syncAlert\(\)/.test(doBody), '还原未同步关闭 wx.disableAlertBeforeUnload（_syncAlert）');

  /* ---- 纯函数回放：原函数零回归 + 新函数跨月跨年 ---- */
  let fn = null;
  try { fn = loadFn(S.fn); } catch (e) { out.push('date-quick 模块加载失败：' + e.message); }
  if (fn) {
    const q = fn.quickPills(new Date(2026, 11, 15));
    p(q[0].date === '2026-12-15' && q[1].date === '2026-12-16' && q[2].date === '2026-12-17', '原 quickPills 回归被破坏');
    p(fn.alignRange('2026-12-16', '2026-12-15') === '2026-12-16', '原 alignRange 顺延回归被破坏');
    const pq = fn.pastQuickPills(new Date(2026, 0, 1));
    p(pq[0].date === '2026-01-01' && pq[1].date === '2025-12-31' && pq[2].date === '2025-12-30',
      'pastQuickPills 跨年计算错误（今/昨/前）');
    p(pq[0].text === '今天' && pq[1].text === '昨天' && pq[2].text === '前天', 'pastQuickPills 文案不符');
    p(!/wx\.|storage|setStorage/.test(stripJs(S.fn)), 'pastQuickPills 不得落 storage / 碰 wx');
  }

  /* ---- 方法体回放 ---- */
  if (quickBody) {
    let called = null;
    const c = {
      data: {},
      onDateChange(e) { called = e; },
      _doDateChange() {},   // 变异3 桩：绕过守卫的写法也能回放，由静态判据判红
      setData() {}
    };
    new Function('e', quickBody).call(c, { currentTarget: { dataset: { date: '2026-12-14' } } });
    p(!!called && called.detail.value === '2026-12-14', 'onQuickDate 回放未把日期传给 onDateChange');
  }
  if (revertBody) {
    let guarded = 0;
    const mk = (dirty) => {
      const c = { data: { dirtyCount: dirty }, _guardThen() { guarded++; }, _doRevert() {}, setData() {} };
      new Function(revertBody).call(c);
    };
    mk(0); p(guarded === 0, '还原在净态仍触发 dialog（脏态守卫失效）');
    mk(3); p(guarded === 1, '还原在脏态未走 dialog');
  }
  if (doBody) {
    let synced = 0;
    let patched = null;
    const stubUtil = { toast() {} };
    const c = {
      data: { attMap: { 1: { status: 'ABSENT' } } },
      _savedAtt: { 2: { status: 'LATE', lateMinutes: 5 } },
      _explicitIds: { 2: 1 },
      setData(pt, cb) { patched = pt; if (typeof cb === 'function') cb(); },
      _decorate() {},
      _syncAlert() { synced++; }
    };
    new Function('util', doBody).call(c, stubUtil);
    p(!!patched && patched.attMap && patched.attMap[2] && patched.attMap[2].status === 'LATE' && !patched.attMap[1],
      '还原未恢复到已保存快照（仍含未保存的 1 号）');
    p(!!patched && patched.dirtyCount === 0, '还原后 dirtyCount 未清零');
    p(synced === 1, '还原后未调用 _syncAlert 关闭离开拦截');
    p(Object.keys(c._explicitIds).length === 0, '还原未清空显式覆盖集合');
  }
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
mutate('变异1 昨天偏移改错', 'fn', '{ key: \'yesterday\', text: \'昨天\', date: at(-1) }', '{ key: \'yesterday\', text: \'昨天\', date: at(1) }');
mutate('变异2 原顺延回归破坏', 'fn', 'if (start && end && end < start) return start;', 'if (start && end && end < start) return end;');
mutate('变异3 快捷日期绕过守卫', 'js', 'this.onDateChange({ detail: { value: d } });', 'this._doDateChange(d);');
mutate('变异4 还原缺脏态守卫', 'js', 'if (this.data.dirtyCount <= 0) return;', 'if (false) return;');
mutate('变异5 还原绕过 dialog', 'js', 'this._guardThen(() => this._doRevert());', 'this._doRevert();');
mutate('变异6 还原恢复当前态', 'js', 'const base = Object.assign({}, this._savedAtt || {});', 'const base = Object.assign({}, this.data.attMap || {});');
mutate('变异7 还原不清脏', 'js', 'this.setData({ attMap: base, dirtyCount: 0 }, () => {', 'this.setData({ attMap: base, dirtyCount: 9 }, () => {');
mutate('变异8 还原按钮恒显', 'wxml', 'wx:if="{{dirtyCount > 0}}" data-pressable class="at-revert"', 'data-pressable class="at-revert"');

console.log(failed === 0 ? '✅ check-attendance-quick-revert 全部通过' : '❌ check-attendance-quick-revert 失败 ' + failed + ' 项');
process.exit(failed === 0 ? 0 : 1);
