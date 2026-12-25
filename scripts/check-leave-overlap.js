#!/usr/bin/env node
/**
 * 门禁：请假「天数即时统计 + 已有假条重叠软提醒」（2026-12-22 方案1 · card#1062）
 * ============================================================
 * 守五件用户可感知、且静默坏了查不出来的事：
 *   ① 纯函数真源：含首尾自然天数、倒挂判红、天数短标；
 *   ② 状态过滤：仅 PENDING / APPROVED 判重叠，REJECTED / CANCELLED 绝不误报（修改重提不误报）；
 *   ③ 时段交集：空数组=全天与任意时段交叠，同日异时段不报，跨天交叠正确；
 *   ④ 页面接线：只消费已加载 myList（零新请求）、onDateChange 锚点不变、
 *      所有日期/时段/重提/刷新入口统一经 _recalcRange 重算、软提醒不阻断提交；
 *   ⑤ 审批「待审批」跨天卡片同行展示「共 N 天」短标，深浅色走主题令牌。
 * 变异自证：改坏任一处契约必须翻红（≥8 组）。
 * 用法：node scripts/check-leave-overlap.js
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
  fn: 'miniprogram/pkg-affairs/utils/leave-range-check.js',
  js: 'miniprogram/pkg-affairs/leave/index.js',
  wxml: 'miniprogram/pkg-affairs/leave/index.wxml',
  wxss: 'miniprogram/pkg-affairs/leave/index.wxss'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function loadFn(code) {
  const sandbox = { module: { exports: {} } };
  sandbox.exports = sandbox.module.exports;
  vm.runInNewContext(code, sandbox, { filename: 'leave-range-check.js' });
  return sandbox.module.exports;
}

function judge(S) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js);
  const wxml = stripWxml(S.wxml);
  let fn = null;
  try { fn = loadFn(S.fn); } catch (e) { out.push('leave-range-check 模块加载失败：' + e.message); }

  /* ---- ① 纯函数真源回放 ---- */
  if (fn) {
    p(fn.rangeDays('2026-12-22', '2026-12-22') === 1, '单日自然天数应为 1');
    p(fn.rangeDays('2026-12-22', '2026-12-24') === 3, '跨天含首尾应为 3 天');
    p(fn.rangeDays('2026-12-24', '2026-12-22') === 0, '日期倒挂应返回 0');
    p(fn.rangeDays('2026-12-31', '2027-01-02') === 3, '跨年区间含首尾应为 3 天');
    p(fn.isReversed('2026-12-24', '2026-12-22') === true
      && fn.isReversed('2026-12-22', '2026-12-24') === false, '倒挂判定错误');
    p(fn.daysLabelOf('2026-12-22', '2026-12-22') === '1 天'
      && fn.daysLabelOf('2026-12-22', '2026-12-24') === '共 3 天'
      && fn.daysLabelOf('2026-12-24', '2026-12-22') === '', '天数短标文案错误');

    /* ---- ② 状态过滤：REJECTED / CANCELLED 绝不判重叠 ---- */
    const MY = [
      { leaveId: 1, startDate: '2026-12-22', endDate: '2026-12-22', periods: ['am'], status: 'PENDING' },
      { leaveId: 2, startDate: '2026-12-23', endDate: '2026-12-24', periods: [], status: 'APPROVED' },
      { leaveId: 3, startDate: '2026-12-22', endDate: '2026-12-22', periods: [], status: 'REJECTED' },
      { leaveId: 4, startDate: '2026-12-22', endDate: '2026-12-22', periods: [], status: 'CANCELLED' }
    ];
    const hits = fn.findOverlaps({ startDate: '2026-12-22', endDate: '2026-12-22', periods: ['am'] }, MY);
    p(hits.length === 1 && hits[0].leaveId === 1, '同日同段仅命中 PENDING，驳回/撤回绝不误报');
    p(hits[0].statusText === '待审批' && /上午/.test(hits[0].periodsText), '命中项状态与时段文案缺失');
    const draftPm = fn.findOverlaps({ startDate: '2026-12-22', endDate: '2026-12-22', periods: ['pm'] }, MY);
    p(draftPm.length === 0, '同日异时段（下午 vs 上午）不应报重叠');
    const draftAll = fn.findOverlaps({ startDate: '2026-12-22', endDate: '2026-12-22', periods: [] }, MY);
    p(draftAll.length === 1 && draftAll[0].leaveId === 1, '全天（空数组）应与任意时段交叠');
    const allVsAm = fn.findOverlaps({ startDate: '2026-12-22', endDate: '2026-12-22', periods: ['am'] },
      [{ leaveId: 9, startDate: '2026-12-22', endDate: '2026-12-22', periods: [], status: 'APPROVED' }]);
    p(allVsAm.length === 1, '已有全天假条与任意草稿时段交叠');
    const cross = fn.findOverlaps({ startDate: '2026-12-22', endDate: '2026-12-25', periods: ['pm'] }, MY);
    p(cross.length === 1 && cross[0].leaveId === 2 && /12-23 ~ 12-24/.test(cross[0].overlapRange),
      '跨天区间交叠与日期范围错误');
    const rev = fn.findOverlaps({ startDate: '2026-12-25', endDate: '2026-12-20', periods: [] }, MY);
    p(rev.length === 0, '倒挂草稿不应报重叠');
    p(fn.periodsOverlap(['am', 'pm'], ['pm', 'eve']) === true
      && fn.periodsOverlap(['am'], ['pm']) === false, '时段交集判定错误');
    const sum = fn.overlapSummaryOf(hits);
    p(/12-22/.test(sum) && /上午/.test(sum) && /待审批/.test(sum), '软提醒文案缺日期/时段/状态');
    p(fn.overlapSummaryOf([]) === '', '空命中应返回空文案');
  }

  /* ---- ③ 页面接线：零新请求 / 锚点 / 统一重算 / 不阻断提交 ---- */
  p(/const leaveRange = require\('\.\.\/utils\/leave-range-check'\);/.test(js), '请假页未接入纯函数真源');
  p(/this\.setData\(\{ \[key\]: e\.detail\.value \}, \(\) => this\._loadConflicts\(\)\)/.test(js),
    'onDateChange 既有锚点被破坏（check-leave-conflict-preview 依赖）');
  p(/_loadConflicts\(\) \{\s*this\._recalcRange\(\);/.test(js), '_loadConflicts 未统一触发 _recalcRange');
  p(/this\.setData\(\{ myList: list, loading: false(?:, myFilter: 'ALL')? \}\);\s*this\._recalcRange\(\);/.test(js), 'myList 刷新未重算重叠');
  p(/\}, \(\) => \{ if \(cb\) cb\(\); else this\._recalcRange\(\); \}\);/.test(js), '时段切换未重算重叠');
  p(/findOverlaps\(\s*\{ startDate, endDate, periods: leavePeriods \}, myList \|\| \[\]/.test(js),
    '_recalcRange 未直接消费 myList（零新请求契约）');
  p(/dateReversed: reversed,\s*leaveDaysText: daysText,\s*overlapInfo:/.test(js), '_recalcRange 未写回三项派生');
  p(/daysText: leaveRange\.daysLabelOf\(x\.startDate, x\.endDate\)/.test(js),
    '_decorate 未派生待审批跨天卡片 daysText');
  const submitBody = (js.match(/onSubmitApply\(\)\s*\{[\s\S]*?\n  \},/) || [''])[0];
  p(!!submitBody && !/overlapInfo|dateReversed|leaveDaysText/.test(submitBody),
    '天数/重叠软提醒不得阻断提交');
  p(/api\.leaveApply\(/.test(submitBody), '提交仍走原 leaveApply');

  /* ---- ④ WXML / WXSS 呈现接线 ---- */
  p(/wx:if="\{\{dateReversed\}\}" class="lv-date-err">结束日期早于开始日期</.test(wxml), '倒挂红字接线缺失');
  p(/wx:elif="\{\{leaveDaysText\}\}" class="lv-days-badge">\{\{leaveDaysText\}\}</.test(wxml), '天数短标接线缺失');
  p(/wx:if="\{\{overlapInfo\.count > 0\}\}" class="lv-overlap">/.test(wxml)
    && /\{\{overlapInfo\.summary\}\}/.test(wxml), '重叠软提醒接线缺失');
  p(/item\.endDate !== item\.startDate && item\.daysText[\s\S]{0,80}lv-days-inline/.test(wxml),
    '待审批跨天卡片「共 N 天」短标接线缺失');
  p(!/AI|智能/.test(S.wxml), '界面出现 AI 字眼');
  p(/\.lv-date-err\s*\{[^}]*var\(--danger\)/.test(S.wxss)
    && /\.lv-days-badge\s*\{[^}]*var\(--brand-light\)/.test(S.wxss)
    && /\.lv-overlap-t\s*\{[^}]*var\(--warning\)/.test(S.wxss), '深浅色主题令牌缺失');

  return out;
}

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const base = judge(RAW);
if (base.length) base.forEach(bad);
else ok('全部基础判据通过');

function mutate(label, key, from, to, all) {
  if (RAW[key].indexOf(from) < 0) { bad(label + '：变异锚点未命中'); return; }
  const S = Object.assign({}, RAW);
  // 2026-12-25：跨天短标现出现在待审批/我的申请/已处理三处，变异须全局替换防锚点不唯一假绿（M2）
  S[key] = all ? RAW[key].split(from).join(to) : RAW[key].replace(from, to);
  const res = judge(S);
  if (res.length) ok(label + '：变异后翻红 ' + res.length + ' 项');
  else bad(label + '：变异后仍全绿（门禁失效）');
}
mutate('变异1 自然天数不含首尾', 'fn', 'return Math.floor((b - a) / 86400000) + 1;', 'return Math.floor((b - a) / 86400000);');
mutate('变异2 倒挂不判红', 'fn', 'return utcDay(endDate) < utcDay(startDate);', 'return false;');
mutate('变异3 放行已驳回假条判重叠', 'fn', "const ACTIVE_STATUS = ['PENDING', 'APPROVED'];", "const ACTIVE_STATUS = ['PENDING', 'APPROVED', 'REJECTED'];");
mutate('变异4 空数组不再视为全天', 'fn', 'if (!pa.length || !pb.length) return true;', 'if (!pa.length || !pb.length) return false;');
mutate('变异5 时段交集恒真（同日异时段误报）', 'fn', 'return pa.some((k) => pb.indexOf(k) >= 0);', 'return true;');
mutate('变异6 天数短标文案错乱', 'fn', "return n === 1 ? '1 天' : '共 ' + n + ' 天';", "return '共 ' + n + ' 天';");
mutate('变异7 重叠软提醒改为阻断提交', 'js',
  "if (endDate < startDate) { util.toast('结束日期不能早于开始日期'); return; }",
  "if (endDate < startDate || (this.data.overlapInfo && this.data.overlapInfo.count > 0)) { util.toast('结束日期不能早于开始日期'); return; }");
mutate('变异8 页面重算不再消费 myList', 'js',
  '{ startDate, endDate, periods: leavePeriods }, myList || []',
  '{ startDate, endDate, periods: leavePeriods }, []');
mutate('变异9 倒挂红字接线丢失', 'wxml',
  'wx:if="{{dateReversed}}" class="lv-date-err">结束日期早于开始日期',
  'wx:if="{{false}}" class="lv-date-err">结束日期早于开始日期');
mutate('变异10 跨天天数短标全部丢失（含待审批）', 'wxml',
  'wx:if="{{item.endDate !== item.startDate && item.daysText}}" class="lv-days-inline"',
  'wx:if="{{false}}" class="lv-days-inline"', true);

console.log(failed === 0 ? '✅ check-leave-overlap 全部通过' : '❌ check-leave-overlap 失败 ' + failed + ' 项');
process.exit(failed === 0 ? 0 : 1);
