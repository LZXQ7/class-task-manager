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
const utilStub = { toast: (t) => toasts.push(t), md: (d) => {
  const p = String(d || '').slice(5).split('-');
  return p.length === 2 ? (Number(p[0]) + '月' + Number(p[1]) + '日') : '';
} };
const wxStub = {
  setClipboardData(o) { clip = o.data; if (o.success) o.success(); },
  showToast() {}
};
function loadPage(src, copyStub, wxObj, apiStub) {
  let def = null;
  const sandbox = {
    module: { exports: {} },
    require: (p) => {
      if (p.indexOf('attendance-history-copy') >= 0) return copyStub;
      if (p.indexOf('member-search') >= 0) return require(path.join(ROOT, 'miniprogram/utils/member-search.js'));
      if (p.indexOf('theme') >= 0) return { rootClass: () => '', mount() {}, unmount() {} };
      if (p.indexOf('/utils/api') >= 0) return apiStub || {};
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
  _payload(extra) { return Object.assign({ classId: 0 }, extra || {}); },
  setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); },
  _applySessionView() { page._applySessionView.call(this); }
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

/* ③b 异步乱序回包回放（切人 / 收起 / 切筛选重开 / 切课次 / 切筛选列表，M1/M3/M5） */
function deferred() {
  const o = {
    then(fn) { o._then = fn; return o; },
    catch(fn) { o._err = fn; return o; },
    resolve(v) { if (o._then) o._then(v); },
    reject(e) { if (o._err) o._err(e); }
  };
  return o;
}
const raceMembers = [
  { memberId: 101, noText: '01', name: '张三', groupText: 'A' },
  { memberId: 102, noText: '02', name: '李四', groupText: 'B' }
];
const zhangRow = { date: '2026-12-08', status: 'ABSENT', period: 1 };
const liRow = { date: '2026-12-09', status: 'LATE', period: 2, lateMinutes: 10 };
function runRace(src, apiOf) {
  const q = [];
  const api = apiOf(() => { const d = deferred(); q.push(d); return d; });
  const d = loadPage(src, copy, null, api);
  return { q, d };
}
// 依次点 101(张三)→102(李四)，102 先返、101 慢回；复制 102 绝不附张三旷课
const raceA = runRace(PAGE_JS, (mk) => ({ attendanceMemberDetail: mk }));
const ctxA = mkCtx({ expandedMemberId: 0, memberDetailLoading: false, viewMemberList: raceMembers,
  memberDetailList: [], dateFrom: '2026-12-01', dateTo: '2026-12-31' });
ctxA._copyText = function (t) { page._copyText.call(this, t); };
raceA.d.onMemberRowTap.call(ctxA, { currentTarget: { dataset: { id: 101 } } });
raceA.d.onMemberRowTap.call(ctxA, { currentTarget: { dataset: { id: 102 } } });
raceA.q[1].resolve({ list: [liRow] });
raceA.q[0].resolve({ list: [zhangRow] });
check(ctxA.data.expandedMemberId === 102 && ctxA.data.memberDetailList.length === 1
  && ctxA.data.memberDetailList[0].status === 'LATE', '切人慢回包被丢弃，展开明细不被张三覆写');
toasts = []; clip = '';
raceA.d.onCopyMemberAnomaly.call(ctxA, { currentTarget: { dataset: { id: 102 } } });
check(clip.indexOf('成员：02 李四 （B）') >= 0 && clip.indexOf('12月9日') >= 0
  && clip.indexOf('12月8日') < 0 && clip.indexOf('旷课') < 0, '切人异步竞态后复制绝不张冠李戴');

// 切筛选 + 重开同一成员 101：旧请求的 seq 必须作废
const raceB = runRace(PAGE_JS, (mk) => ({ attendanceMemberDetail: mk }));
const ctxB = mkCtx({ expandedMemberId: 0, memberDetailLoading: false, viewMemberList: raceMembers,
  memberDetailList: [], dateFrom: '2026-12-01', dateTo: '2026-12-31' });
raceB.d.onMemberRowTap.call(ctxB, { currentTarget: { dataset: { id: 101 } } });
raceB.d._resetExpand.call(ctxB);
raceB.d.onMemberRowTap.call(ctxB, { currentTarget: { dataset: { id: 101 } } });
raceB.q[1].resolve({ list: [liRow] });
raceB.q[0].resolve({ list: [zhangRow] });
check(ctxB.data.memberDetailList.length === 1 && ctxB.data.memberDetailList[0].status === 'LATE'
  && !ctxB.data.memberDetailLoading, '切筛选重开同一成员后旧回包丢弃、loading 不被错关');

// 切课次：先点高数(A)再点英语(B)，A 慢回不串课、复制本场异常不污染
const raceC = runRace(PAGE_JS, (mk) => ({ attendanceHistoryDetail: mk }));
const ctxC = mkCtx({ expandedKey: '', detailLoading: false, detailList: [], list: [
  { key: '1@2026-12-08', classDate: '2026-12-08', sessionId: 1, dateText: '12/08', periodText: '上午第一大节', courseName: '高数', scopeText: '全班' },
  { key: '2@2026-12-08', classDate: '2026-12-08', sessionId: 2, dateText: '12/08', periodText: '上午第二大节', courseName: '英语', scopeText: '全班' }
], dateFrom: '2026-12-01', dateTo: '2026-12-31', groupFilter: 'ALL', sessionIds: [0, 1, 2], sessionIdx: 2 });
ctxC._copyText = function (t) { page._copyText.call(this, t); };
raceC.d.onRowTap.call(ctxC, { currentTarget: { dataset: { key: '1@2026-12-08' } } });
raceC.d.onRowTap.call(ctxC, { currentTarget: { dataset: { key: '2@2026-12-08' } } });
raceC.q[1].resolve({ list: [{ date: '2026-12-08', status: 'LATE', seq: 2 }] });
raceC.q[0].resolve({ list: [{ date: '2026-12-08', status: 'ABSENT', seq: 1 }] });
check(ctxC.data.expandedKey === '2@2026-12-08' && ctxC.data.detailList.length === 1
  && ctxC.data.detailList[0].status === 'LATE', '切课次慢回包被丢弃，展开明细不串课');
toasts = []; clip = '';
raceC.d.onCopySessionAnomaly.call(ctxC, { currentTarget: { dataset: { key: '2@2026-12-08' } } });
check(clip.indexOf('英语') >= 0 && clip.indexOf('旷课') < 0 && clip.indexOf('迟到') >= 0,
  '切课次异步竞态后复制本场异常不串课');

// 切筛选列表：_load 两次乱序回包，旧列表绝不覆盖新列表
const raceD = runRace(PAGE_JS, (mk) => ({ attendanceHistory: mk }));
const ctxD = mkCtx({ loading: true, list: [], stat: {}, expandedKey: '', detailList: [],
  dateFrom: '2026-12-01', dateTo: '2026-12-31', groupFilter: 'ALL', sessionIds: [0, 1], sessionIdx: 1 });
raceD.d._load.call(ctxD);
ctxD.data.sessionIdx = 0;
raceD.d._load.call(ctxD);
raceD.q[1].resolve({ list: [{ sessionId: 0, classDate: '2026-12-09', normal: 5, leave: 0, late: 0, absent: 0 }],
  stat: { normal: 5, leave: 0, late: 0, absent: 0 } });
raceD.q[0].resolve({ list: [{ sessionId: 1, classDate: '2026-12-08', normal: 1, leave: 0, late: 0, absent: 1 }],
  stat: { normal: 1, leave: 0, late: 0, absent: 1 } });
check(ctxD.data.list.length === 1 && ctxD.data.list[0].key === '0@2026-12-09'
  && ctxD.data.stat.normal === 5 && !ctxD.data.loading, '列表乱序回包按请求序号收敛，旧筛选不覆盖新筛选');

const seqCtx = mkCtx({});
seqCtx._listSeq = 5; seqCtx._detailSeq = 7; seqCtx._memberDetailSeq = 9;
page._resetExpand.call(seqCtx);
check(seqCtx._listSeq === 6 && seqCtx._detailSeq === 8 && seqCtx._memberDetailSeq === 10,
  '_resetExpand 同步递增三类请求序号作废全部在途请求');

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
mutate('onMemberRowTap 回包不校验序号/展开目标',
  PAGE_JS.replace('if (seq !== this._memberDetailSeq || id !== this.data.expandedMemberId) return;', ''),
  (v) => {
    const r = runRace(v, (mk) => ({ attendanceMemberDetail: mk }));
    const x = mkCtx({ expandedMemberId: 0, memberDetailLoading: false, viewMemberList: raceMembers,
      memberDetailList: [], dateFrom: '2026-12-01', dateTo: '2026-12-31' });
    x._copyText = function (t) { page._copyText.call(this, t); };
    r.d.onMemberRowTap.call(x, { currentTarget: { dataset: { id: 101 } } });
    r.d.onMemberRowTap.call(x, { currentTarget: { dataset: { id: 102 } } });
    r.q[1].resolve({ list: [liRow] });
    r.q[0].resolve({ list: [zhangRow] });
    clip = '';
    r.d.onCopyMemberAnomaly.call(x, { currentTarget: { dataset: { id: 102 } } });
    return clip.indexOf('12/08') >= 0 || clip.indexOf('旷课') >= 0;
  });
mutate('_resetExpand 不递增请求序号',
  PAGE_JS.replace('    this._listSeq = (this._listSeq || 0) + 1;\n    this._detailSeq = (this._detailSeq || 0) + 1;\n    this._memberDetailSeq = (this._memberDetailSeq || 0) + 1;\n', ''),
  (v) => {
    const d = loadPage(v, copy);
    const x = mkCtx({});
    x._listSeq = 5; x._detailSeq = 7; x._memberDetailSeq = 9;
    d._resetExpand.call(x);
    return !(x._listSeq === 6 && x._detailSeq === 8 && x._memberDetailSeq === 10);
  });
mutate('onRowTap 回包不校验序号/展开课次',
  PAGE_JS.replace('if (seq !== this._detailSeq || key !== this.data.expandedKey) return;', ''),
  (v) => {
    const r = runRace(v, (mk) => ({ attendanceHistoryDetail: mk }));
    const x = mkCtx({ expandedKey: '', detailLoading: false, detailList: [], list: [
      { key: '1@2026-12-08', classDate: '2026-12-08', sessionId: 1 },
      { key: '2@2026-12-08', classDate: '2026-12-08', sessionId: 2 }
    ], dateFrom: '2026-12-01', dateTo: '2026-12-31', groupFilter: 'ALL' });
    r.d.onRowTap.call(x, { currentTarget: { dataset: { key: '1@2026-12-08' } } });
    r.d.onRowTap.call(x, { currentTarget: { dataset: { key: '2@2026-12-08' } } });
    r.q[1].resolve({ list: [{ date: '2026-12-08', status: 'LATE', seq: 2 }] });
    r.q[0].resolve({ list: [{ date: '2026-12-08', status: 'ABSENT', seq: 1 }] });
    return x.data.detailList.some((z) => z.status === 'ABSENT');
  });
mutate('_load 回包不校验列表请求序号',
  PAGE_JS.replace('        if (seq !== this._listSeq) return;', ''),
  (v) => {
    const r = runRace(v, (mk) => ({ attendanceHistory: mk }));
    const x = mkCtx({ loading: true, list: [], stat: {}, expandedKey: '', detailList: [],
      dateFrom: '2026-12-01', dateTo: '2026-12-31', groupFilter: 'ALL', sessionIds: [0, 1], sessionIdx: 1 });
    r.d._load.call(x);
    x.data.sessionIdx = 0;
    r.d._load.call(x);
    r.q[1].resolve({ list: [{ sessionId: 0, classDate: '2026-12-09', normal: 5 }], stat: { normal: 5 } });
    r.q[0].resolve({ list: [{ sessionId: 1, classDate: '2026-12-08', normal: 1 }], stat: { normal: 1 } });
    return x.data.list[0].key !== '0@2026-12-09';
  });
mutate('_loadMembers 不递增列表请求序号',
  PAGE_JS.replace('  _loadMembers() {\n    const seq = (this._listSeq = (this._listSeq || 0) + 1);', '  _loadMembers() {\n    const seq = 0;'),
  (v) => {
    const r = runRace(v, (mk) => ({ attendanceMemberStats: mk }));
    const x = mkCtx({ loading: true, memberList: [], memberStat: {}, expandedMemberId: 0, memberDetailList: [],
      dateFrom: '2026-12-01', dateTo: '2026-12-31', groupFilter: 'ALL' });
    x._listSeq = 0;
    x._applyMemberView = () => {};
    r.d._loadMembers.call(x);
    r.d._loadMembers.call(x);
    r.q[1].resolve({ list: [{ memberId: 2, name: '新' }], stat: {} });
    r.q[0].resolve({ list: [{ memberId: 1, name: '旧' }], stat: {} });
    return x.data.memberList[0].name !== '新';
  });

/* ===== 2026-12-30 方案1：按课次低出勤排序 + 课程横向汇总 ===== */
console.log('\n── 2026-12-30 方案1：按课次异常筛选/排序与课程汇总');
check(/onlyAnomalySession: false,[\s\S]{0,80}sessionSort: 'time'[\s\S]{0,120}courseSummaryList: \[\]/.test(PAGE_JS),
  'data 含按课次筛选排序与课程汇总派生字段');
check(/onlyAnomalySession: false, sessionSort: 'time', courseSummaryOn: false,/.test(PAGE_JS),
  '_resetExpand 同步复位按课次筛选排序与汇总态');
check(/catchtap="onOnlyAnomalySessionTap"/.test(PAGE_WXML) && /catchtap="onCourseSummaryToggle"/.test(PAGE_WXML)
  && /catchtap="onSessionSort"/.test(PAGE_WXML) && /catchtap="onCopyCourseSummary"/.test(PAGE_WXML)
  && /wx:for="{{viewSessionList}}"/.test(PAGE_WXML), '操作栏与课程汇总 catchtap 接线、课次列表遍历派生副本');
check(/\.hs-course-row\s*\{[^}]*var\(--line-1\)/.test(PAGE_WXSS)
  && !/#[0-9a-fA-F]{6}/.test(PAGE_WXSS), '课程汇总走主题令牌、无硬编码色');
check(!/AI|智能|模型/.test(COPY_SRC + PAGE_JS + PAGE_WXML + PAGE_WXSS), '方案1纯函数与界面零技术字眼');

const sessions = [
  { sessionId: 1, classDate: '2026-12-08', period: 1, courseName: '高数', normal: 40, leave: 0, late: 0, absent: 0 },
  { sessionId: 2, classDate: '2026-12-09', period: 2, courseName: '高数', normal: 35, leave: 2, late: 1, absent: 2 },
  { sessionId: 3, classDate: '2026-12-10', period: 3, courseName: '英语', normal: 30, leave: 3, late: 2, absent: 5 },
  { sessionId: 4, classDate: '2026-12-11', period: 1, courseName: '体育', normal: 38, leave: 1, late: 0, absent: 1 }
];
const sessSnap = JSON.stringify(sessions);
check(copy.filterSortSessions(sessions, { sortBy: 'time' }).map((s) => s.sessionId).join(',') === '4,3,2,1',
  '按课次时间倒序');
check(copy.filterSortSessions(sessions, { sortBy: 'rate' }).map((s) => s.sessionId).join(',') === '3,2,4,1',
  '按课次低出勤优先升序');
check(copy.filterSortSessions(sessions, { sortBy: 'absent' }).map((s) => s.sessionId).join(',') === '3,2,4,1',
  '按课次旷课降序');
check(copy.filterSortSessions(sessions, { onlyAnomaly: true, sortBy: 'rate' }).map((s) => s.sessionId).join(',') === '3,2,4',
  '仅看异常课次精准剔除全勤场次');
check(copy.filterSortSessions(sessions, { sortBy: 'unknown' }).map((s) => s.sessionId).join(',') === '4,3,2,1',
  '非法排序键回落时间倒序');
const bigOne = [{ sessionId: 9, classDate: '2026-12-12', courseName: '大班', normal: 199, leave: 0, late: 0, absent: 1 }];
check(copy.filterSortSessions(bigOne, { onlyAnomaly: true }).length === 1,
  '出勤率四舍五入为 100% 时仍按四态计数保留异常课次');
check(JSON.stringify(sessions) === sessSnap, '按课次筛选排序纯函数入参零污染');
const courses = copy.aggregateByCourse(sessions);
check(courses.map((c) => c.courseName).join(',') === '英语,高数,体育',
  '课程汇总按综合出勤率升序排（英语<高数<体育）');
check(courses[1].sessions === 2 && courses[1].normal === 75 && courses[1].leave === 2
  && courses[1].late === 1 && courses[1].absent === 2 && courses[1].rate === 94,
  '课程汇总按 courseName 归并场次与四态计数、综合出勤率正确');
check(copy.aggregateByCourse([{ courseName: '', normal: 0, leave: 0, late: 0, absent: 0 }])[0].rate === 0,
  '课程汇总分母 0 兜底 0% 不出现 NaN');
const cText = copy.courseSummaryText({ className: '计算机20260907班', dateFrom: '2026-12-01', dateTo: '2026-12-31', courses });
check(cText.indexOf('20260907') < 0 && cText.indexOf('20****07') >= 0
  && cText.indexOf('课程考勤汇总') >= 0 && cText.indexOf('出勤率 75%') >= 0,
  '课程汇总复制连续 6+ 位数字打码且与屏幕同源');
check(copy.courseSummaryText({ courses: [] }) === '', '0 条课程汇总返回空串');

const c1s = mkCtx({ list: sessions, stat: { normal: 143, leave: 6, late: 3, absent: 8 },
  onlyAnomalySession: false, sessionSort: 'time', courseSummaryOn: false, viewSessionList: [], courseSummaryList: [] });
page.onSessionSort.call(c1s, { currentTarget: { dataset: { sort: 'rate' } } });
check(c1s.data.sessionSort === 'rate' && c1s.data.viewSessionList[0].sessionId === 3
  && c1s.data.courseSummaryList.length === 3 && c1s.data.list === sessions,
  '切排序只派生 viewSessionList 与 courseSummaryList，不改 list/stat 真源');
page.onOnlyAnomalySessionTap.call(c1s);
check(c1s.data.onlyAnomalySession === true && c1s.data.viewSessionList.length === 3,
  '仅看异常课次切换派生展示副本');
page.onCourseSummaryToggle.call(c1s);
check(c1s.data.courseSummaryOn === true, '按课程汇总切换打开');
toasts = []; clip = '';
c1s._copyText = function (t) { page._copyText.call(this, t); };
page.onCopyCourseSummary.call(c1s);
check(clip === copy.courseSummaryText({ dateFrom: undefined, dateTo: undefined, courses: c1s.data.courseSummaryList }),
  '复制课程汇总与课程汇总排行同源');
const cReset = mkCtx({ onlyAnomalySession: true, sessionSort: 'absent', courseSummaryOn: true,
  viewSessionList: sessions, courseSummaryList: courses });
page._resetExpand.call(cReset);
check(!cReset.data.onlyAnomalySession && cReset.data.sessionSort === 'time'
  && !cReset.data.courseSummaryOn && !cReset.data.viewSessionList.length && !cReset.data.courseSummaryList.length,
  '_resetExpand 复位按课次筛选排序与课程汇总态');
toasts = []; clip = '';
const cEmpty = mkCtx({ courseSummaryList: [] });
cEmpty._copyText = function (t) { page._copyText.call(this, t); };
page.onCopyCourseSummary.call(cEmpty);
check(toasts.length === 1 && clip === '', '0 条课程汇总复制友好提示不写空串');

/* ===== 2026-12-30 rework-1：空元素 fail-closed / 空态区分 / 展开态残留 ===== */
console.log('\n── 2026-12-30 rework-1：课程汇总空元素与按课次空态展开态复位');
check(/function aggregateByCourse\(list\) \{[\s\S]{0,120}if \(!r\) return;/.test(COPY_SRC),
  'aggregateByCourse 首行 if (!r) return fail-closed');
check(/desc="\{\{onlyAnomalySession \? '当前区间无异常课次，关掉「仅看异常课次」试试' : '换日期区间或课次试试'\}\}"/.test(PAGE_WXML),
  '按课次空态区分仅看异常与普通无数据提示');
check(/if \(!keep && d\.expandedKey\) this\._detailSeq = \(this\._detailSeq \|\| 0\) \+ 1;/.test(PAGE_JS)
  && /keep \? \{\} : \{ expandedKey: '', detailList: \[\] \}/.test(PAGE_JS),
  '_applySessionView 展开态失效时递增 _detailSeq 并清空 expandedKey/detailList');

const dirty = [null, undefined, { courseName: '高数', normal: 40, leave: 0, late: 0, absent: 0 }];
let aggOut = null;
try { aggOut = copy.aggregateByCourse(dirty); } catch (e) { aggOut = null; }
check(!!aggOut && aggOut.length === 1 && aggOut[0].courseName === '高数' && aggOut[0].normal === 40,
  '回放：aggregateByCourse 遇 null/undefined 元素不崩溃且正常统计');
check(copy.aggregateByCourse([null, undefined]).length === 0, '回放：全空元素返回空数组');

const sessKeys = [
  { key: '1@2026-12-08', sessionId: 1, classDate: '2026-12-08', period: 1, courseName: '高数', normal: 40, leave: 0, late: 0, absent: 0 },
  { key: '2@2026-12-09', sessionId: 2, classDate: '2026-12-09', period: 2, courseName: '高数', normal: 35, leave: 2, late: 1, absent: 2 }
];
const cKeep = mkCtx({ list: sessKeys, onlyAnomalySession: false, sessionSort: 'time',
  expandedKey: '1@2026-12-08', detailList: [{ name: '张三' }] });
cKeep._detailSeq = 7;
page._applySessionView.call(cKeep);
check(cKeep.data.expandedKey === '1@2026-12-08' && cKeep.data.detailList.length === 1 && cKeep._detailSeq === 7,
  '回放：展开课次仍在新视图时保留展开态与明细、不动 _detailSeq');
const cStale = mkCtx({ list: sessKeys, onlyAnomalySession: true, sessionSort: 'time',
  expandedKey: '1@2026-12-08', detailList: [{ name: '张三' }] });
cStale._detailSeq = 7;
page._applySessionView.call(cStale);
check(cStale.data.viewSessionList.length === 1 && cStale.data.expandedKey === ''
  && cStale.data.detailList.length === 0 && cStale._detailSeq === 8,
  '回放：展开课次被剔除后递增 _detailSeq 并清空展开态与明细');

mutate('低出勤排序忽略出勤率键',
  COPY_SRC.replace("    if (key === 'rate') {\n      const d = attendanceRate(a) - attendanceRate(b);\n      if (d !== 0) return d;\n    }", "    if (key === 'rate') {\n      const d = 0;\n    }"),
  (v) => loadCopy(v).filterSortSessions(sessions, { sortBy: 'rate' }).map((s) => s.sessionId).join(',') !== '3,2,4,1');
mutate('课程汇总不归并场次',
  COPY_SRC.replace('g.sessions += 1;', 'g.sessions += 0;'),
  (v) => loadCopy(v).aggregateByCourse(sessions)[0].sessions === 0);
mutate('课程汇总复制课程名不打码',
  COPY_SRC.replace("maskLongDigits(String(r.courseName || '未命名课程').trim())", "String(r.courseName || '未命名课程').trim()"),
  (v) => loadCopy(v).courseSummaryText({ courses: [{ courseName: '高数20260907', sessions: 1, normal: 40, leave: 0, late: 0, absent: 0 }] }).indexOf('20260907') >= 0);
mutate('_resetExpand 不复位按课次筛选排序态',
  PAGE_JS.replace('      onlyAnomalySession: false, sessionSort: \'time\', courseSummaryOn: false,\n      viewSessionList: [], courseSummaryList: []', ''),
  (v) => {
    const d = loadPage(v, copy);
    const x = mkCtx({ onlyAnomalySession: true, sessionSort: 'absent', courseSummaryOn: true });
    d._resetExpand.call(x);
    return x.data.onlyAnomalySession || x.data.sessionSort !== 'time' || x.data.courseSummaryOn;
  });
mutate('复制课程汇总改冒泡',
  PAGE_WXML.replace('catchtap="onCopyCourseSummary"', 'bindtap="onCopyCourseSummary"'),
  (v) => !/catchtap="onCopyCourseSummary"/.test(v));
mutate('按课次列表退回遍历真源 list',
  PAGE_WXML.replace('wx:for="{{viewSessionList}}"', 'wx:for="{{list}}"'),
  (v) => !/wx:for="{{viewSessionList}}"/.test(v));
mutate('aggregateByCourse 去掉空元素 fail-closed',
  COPY_SRC.replace('    if (!r) return;\n', ''),
  (v) => {
    try { loadCopy(v).aggregateByCourse([null, { courseName: '高数', normal: 40 }]); return false; }
    catch (e) { return true; }
  });
mutate('按课次空态退回误导文案',
  PAGE_WXML.replace("desc=\"{{onlyAnomalySession ? '当前区间无异常课次，关掉「仅看异常课次」试试' : '换日期区间或课次试试'}}\"", 'desc="换日期区间或课次试试"'),
  (v) => v.indexOf('当前区间无异常课次') < 0);
mutate('_applySessionView 展开态失效不递增 _detailSeq',
  PAGE_JS.replace('    if (!keep && d.expandedKey) this._detailSeq = (this._detailSeq || 0) + 1;', ''),
  (v) => {
    const d = loadPage(v, copy);
    const x = mkCtx({ list: sessKeys, onlyAnomalySession: true, sessionSort: 'time',
      expandedKey: '1@2026-12-08', detailList: [{ name: '张三' }] });
    x._detailSeq = 7;
    d._applySessionView.call(x);
    return x._detailSeq === 7;
  });
mutate('_applySessionView 展开态失效不清空展开与明细',
  PAGE_JS.replace("    }, keep ? {} : { expandedKey: '', detailList: [] }));", '    }));'),
  (v) => {
    const d = loadPage(v, copy);
    const x = mkCtx({ list: sessKeys, onlyAnomalySession: true, sessionSort: 'time',
      expandedKey: '1@2026-12-08', detailList: [{ name: '张三' }] });
    x._detailSeq = 7;
    d._applySessionView.call(x);
    return x.data.expandedKey === '1@2026-12-08' && x.data.detailList.length === 1;
  });

if (failed) { console.log('[FAIL] 历史考勤排序/出勤率门禁未通过：' + failed + ' 项'); process.exit(1); }
console.log('[PASS] 历史考勤排序/出勤率门禁 静态 + 纯函数回放 + 页面回放 + 5 类异步竞态回放 + 22 组变异自证 全部通过');
