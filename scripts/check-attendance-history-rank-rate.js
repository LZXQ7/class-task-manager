#!/usr/bin/env node
/**
 * 门禁：历史考勤多维排序 + 单人异常明细复制 + 按课次出勤率进度条（2026-12-25 方案3）
 * 静态接线 + 纯函数确定性回放 + 页面方法回放 + 内存变异自证（M2/M5）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const COPY_SRC = read('miniprogram/pkg-manage/utils/attendance-history-copy.js');
const PAGE_JS = read('miniprogram/pkg-manage/attendance-history/index.js');
const PAGE_WXML = read('miniprogram/pkg-manage/attendance-history/index.wxml');
const PAGE_WXSS = read('miniprogram/pkg-manage/attendance-history/index.wxss');

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const check = (c, m) => { if (c) ok(m); else bad(m); };

function loadCopy(src) {
  const mod = { exports: {} };
  vm.runInNewContext(src, { module: mod, exports: mod.exports, console }, { filename: 'attendance-history-copy.js' });
  return mod.exports;
}
const copy = loadCopy(COPY_SRC);
let toasts = [], clip = '';
const utilStub = { toast: (t) => toasts.push(t) };
const wxStub = {
  setClipboardData(o) { clip = o.data; if (o.success) o.success(); },
  showToast() {}
};
function loadPage(src, copyStub, wxObj) {
  let def = null;
  const sandbox = {
    module: { exports: {} },
    require: (p) => {
      if (p.indexOf('attendance-history-copy') >= 0) return copyStub;
      if (p.indexOf('member-search') >= 0) return require(path.join(ROOT, 'miniprogram/utils/member-search.js'));
      if (p.indexOf('theme') >= 0) return { rootClass: () => '', mount() {}, unmount() {} };
      if (p.indexOf('/util') >= 0) return utilStub;
      return {};
    },
    Page: (o) => { def = o; },
    getApp: () => ({ globalData: {}, track: null }),
    wx: wxObj || wxStub,
    console
  };
  vm.runInNewContext(src, sandbox, { filename: 'attendance-history.js' });
  return def;
}
const page = loadPage(PAGE_JS, copy);
const mkCtx = (data) => ({
  data: Object.assign({}, data),
  setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); }
});

console.log('===== check-attendance-history-rank-rate：多维排序/单人复制/出勤率 =====');

/* ① 静态接线 */
check(/memberSort: 'anomaly'/.test(PAGE_JS) && /memberSortOpts: historyCopy\.MEMBER_SORT_OPTS/.test(PAGE_JS)
  && /phaseRate: 0,[\s\S]{0,40}phaseRateText: '0%'/.test(PAGE_JS), 'data 含排序态与出勤率派生字段');
check(/searchKey: '', onlyAnomaly: false, viewMemberList: \[\], memberSort: 'anomaly'/.test(PAGE_JS),
  '切视角/分组/区间同步复位排序态');
check(/catchtap="onMemberSort"/.test(PAGE_WXML) && /catchtap="onCopyMemberAnomaly"/.test(PAGE_WXML),
  '排序胶囊与复制此人记录 catchtap 接线');
check(/style="width: \{\{phaseRate\}\}%"/.test(PAGE_WXML) && /style="width: \{\{item\.rate\}\}%"/.test(PAGE_WXML)
  && /\{\{phaseRateText\}\}/.test(PAGE_WXML) && /\{\{item\.rateText\}\}/.test(PAGE_WXML),
  '汇总卡与单场卡片出勤率百分比及进度条接线');
check(/\.hs-rate-fill\s*\{[^}]*var\(--brand\)/.test(PAGE_WXSS)
  && !/#[0-9a-fA-F]{6}/.test(PAGE_WXSS), '进度条走主题令牌、无硬编码色');
check(!/AI|智能|模型/.test(PAGE_WXML + PAGE_JS + PAGE_WXSS), '界面文案零技术字眼');

/* ② 纯函数回放 */
const empty = copy.attendanceRate({ normal: 0, leave: 0, late: 0, absent: 0 });
check(empty === 0 && copy.rateText({}) === '0%', '分母 0 兜底 0% 不出现 NaN');
check(copy.attendanceRate({ normal: 40, leave: 1, late: 2, absent: 3 }) === 87
  && copy.rateText({ normal: 40, leave: 1, late: 2, absent: 3 }) === '87%', '出勤率整数百分比与屏幕同源');
const members = [
  { memberId: 1, noText: '01', name: '甲', seq: 1, anomaly: 1, absent: 0, late: 1, lateMinutes: 25, leave: 0 },
  { memberId: 2, noText: '02', name: '乙', seq: 2, anomaly: 3, absent: 3, late: 0, lateMinutes: 0, leave: 0 },
  { memberId: 3, noText: '03', name: '丙', seq: 3, anomaly: 2, absent: 0, late: 2, lateMinutes: 40, leave: 0 },
  { memberId: 4, noText: '04', name: '丁', seq: 4, anomaly: 1, absent: 0, late: 0, lateMinutes: 0, leave: 1 }
];
const snap = JSON.stringify(members);
check(copy.sortMembers(members, 'anomaly').map((m) => m.name).join(',') === '乙,丙,甲,丁', '默认总异常排序与旧版一致');
check(copy.sortMembers(members, 'absent').map((m) => m.name).join(',') === '乙,丙,甲,丁', '旷课维度排序（其余按总异常回落）');
check(copy.sortMembers(members, 'late').map((m) => m.name).join(',') === '丙,甲,乙,丁', '迟到分维度排序');
check(copy.sortMembers(members, 'leave').map((m) => m.name).join(',') === '丁,乙,丙,甲', '请假维度排序');
check(copy.sortMembers(members, 'seq').map((m) => m.name).join(',') === '甲,乙,丙,丁', '学号维度排序');
check(copy.sortMembers(members, 'unknown').map((m) => m.name).join(',') === '乙,丙,甲,丁', '非法排序键回落默认总异常');
check(JSON.stringify(members) === snap, '排序纯函数入参零污染');
const detail = [
  { dateText: '12/08', periodText: '上午第一大节', courseName: '微课', statusText: '请假', reasonText: '病假', extraText: '' },
  { dateText: '12/09', periodText: '下午第二大节', courseName: '体育课', statusText: '迟到', reasonText: '', extraText: '迟到 13812345678 分' }
];
const mText = copy.memberAnomalyText({ noText: '07', name: '张三20260907', groupText: 'A', dateFrom: '2026-12-01', dateTo: '2026-12-31', details: detail });
check(mText.indexOf('张三20260907') < 0 && mText.indexOf('20****07') >= 0
  && mText.indexOf('13812345678') < 0 && mText.indexOf('13****78') >= 0,
  '单人异常明细复制连续 6+ 位数字打码、零完整学号/手机号');
check(mText.indexOf('12/08') >= 0 && mText.indexOf('12/09') >= 0 && mText.indexOf('病假') >= 0, '单人明细与屏幕同源');
const mTextNo = copy.memberAnomalyText({ noText: '20260907', name: '张三', details: detail });
check(mTextNo.indexOf('20260907') < 0 && mTextNo.indexOf('20****07') >= 0
  && mTextNo.indexOf('成员：20****07 张三') >= 0, '单人明细复制学号 noText 同步脱敏零完整学号');
check(copy.memberAnomalyText({ details: [] }) === '', '0 条明细返回空串');
const phase = copy.phaseSummaryText({ viewMode: 'session', stat: { normal: 40, leave: 1, late: 2, absent: 3 },
  rows: [{ dateText: '12/08', periodText: '上午第一大节', courseName: '微课', normal: 0, leave: 0, late: 0, absent: 0 }] });
check(/出勤率 87%/.test(phase) && /出勤率 0%/.test(phase) && !/NaN/.test(phase), '阶段汇总同步附出勤率且空场次 0%');

/* ③ 页面方法回放 */
const c1 = mkCtx({ memberSort: 'anomaly', memberList: members, memberStat: { absent: 3, late: 3, lateMinutes: 65, leave: 1 },
  searchKey: '', onlyAnomaly: false, viewMemberList: copy.sortMembers(members, 'anomaly') });
c1._applyMemberView = function () { page._applyMemberView.call(this); };
page.onMemberSort.call(c1, { currentTarget: { dataset: { sort: 'late' } } });
check(c1.data.memberSort === 'late' && c1.data.viewMemberList[0].name === '丙'
  && c1.data.memberList === members && c1.data.memberStat.absent === 3,
  '切排序只重排 viewMemberList，不改 memberList 与 memberStat');

toasts = []; clip = '';
const c2 = mkCtx({ expandedMemberId: 0, memberDetailLoading: false, viewMemberList: members,
  memberDetailList: detail, dateFrom: '2026-12-01', dateTo: '2026-12-31' });
c2._copyText = function (t) { page._copyText.call(this, t); };
page.onCopyMemberAnomaly.call(c2, { currentTarget: { dataset: { id: 3 } } });
check(toasts.length === 1 && clip === '', '未展开时复制此人记录拦截并提示');
c2.data.expandedMemberId = 3;
c2.data.memberDetailLoading = true;
page.onCopyMemberAnomaly.call(c2, { currentTarget: { dataset: { id: 3 } } });
check(toasts.length === 2 && clip === '', 'loading 态复制此人记录拦截');
c2.data.memberDetailLoading = false;
page.onCopyMemberAnomaly.call(c2, { currentTarget: { dataset: { id: 3 } } });
check(clip === copy.memberAnomalyText({ noText: '03', name: '丙', groupText: undefined,
  dateFrom: '2026-12-01', dateTo: '2026-12-31', details: detail }),
  '展开态复制此人记录与屏幕明细同源');

/* ④ 变异自证 */
function mutate(name, patched, judge) {
  if (judge(patched)) ok('变异被抓：' + name);
  else bad('变异「' + name + '」漏放（假绿）');
}
mutate('出勤率分母 0 返回 NaN',
  COPY_SRC.replace('if (total <= 0) return 0;', 'if (total <= 0) return NaN;'),
  (v) => !Number.isFinite(loadCopy(v).attendanceRate({})));
mutate('排序忽略 5 维键',
  COPY_SRC.replace("const key = MEMBER_SORT_OPTS.some((o) => o.key === sortKey) ? sortKey : 'anomaly';", "const key = 'anomaly';"),
  (v) => loadCopy(v).sortMembers(members, 'seq').map((m) => m.name).join(',') !== '甲,乙,丙,丁');
mutate('单人明细复制不打码',
  COPY_SRC.replace("maskLongDigits(String(c.name || '').trim())", "String(c.name || '').trim()"),
  (v) => loadCopy(v).memberAnomalyText({ name: '张三20260907', details: detail }).indexOf('20260907') >= 0);
mutate('单人明细复制 noText 不打码',
  COPY_SRC.replace("maskLongDigits(String(c.noText || '').trim())", "String(c.noText || '').trim()"),
  (v) => loadCopy(v).memberAnomalyText({ noText: '20260907', name: '张三', details: detail }).indexOf('20260907') >= 0);
mutate('阶段汇总不附出勤率',
  COPY_SRC.replace("+ ' · 出勤率 ' + rateText(s));", ');'),
  (v) => !/出勤率/.test(loadCopy(v).phaseSummaryText({ viewMode: 'session', stat: { normal: 40, leave: 1, late: 2, absent: 3 }, rows: [] })));
mutate('复制此人记录改冒泡',
  PAGE_WXML.replace('catchtap="onCopyMemberAnomaly"', 'bindtap="onCopyMemberAnomaly"'),
  (v) => !/catchtap="onCopyMemberAnomaly"/.test(v));
mutate('进度条改用硬编码色',
  PAGE_WXSS.replace('background: var(--brand);\n}', 'background: #1677ff;\n}'),
  (v) => /#[0-9a-fA-F]{6}/.test(v));

if (failed) { console.log('[FAIL] 历史考勤排序/出勤率门禁未通过：' + failed + ' 项'); process.exit(1); }
console.log('[PASS] 历史考勤排序/出勤率门禁 静态 + 纯函数回放 + 页面回放 + 7 组变异自证 全部通过');
