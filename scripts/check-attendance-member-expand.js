#!/usr/bin/env node
/**
 * 门禁：历史考勤「按成员」筛除已展开成员时清理展开态与在途明细请求（2026-12-31 每日巡检缺陷2）
 * ============================================================
 * 根因：_applySessionView 已在展开 key 离开 viewSessionList 时递增 _detailSeq 并清空展开态，
 *   但 _applyMemberView 漏同源处理；筛掉已展开成员后在途 attendanceMemberDetail 回包仍写脏数据，
 *   取消筛选后该行莫名自动展开（M1/M3/M5）。
 * vm 真加载生产源码与真实 member-search/attendance-history-copy 回放「展开→筛除→在途回包」，
 * 末尾反向变异自证（M2）。用法：node scripts/check-attendance-member-expand.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const PAGE_SRC = fs.readFileSync(path.join(ROOT, 'miniprogram/pkg-manage/attendance-history/index.js'), 'utf8');
const memberSearch = require(path.join(ROOT, 'miniprogram/utils/member-search.js'));
const historyCopy = require(path.join(ROOT, 'miniprogram/pkg-manage/utils/attendance-history-copy.js'));

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const check = (c, m) => (c ? ok(m) : bad(m));

/** 真加载页面定义，注入可控的 attendanceMemberDetail Promise */
function loadPage(pageSrc, onDetail) {
  let def = null;
  const api = {
    attendanceMemberDetail: (payload) => new Promise((resolve) => onDetail(payload, resolve)),
    attendanceHistory: () => Promise.resolve({ list: [], stat: {} }),
    attendanceMemberStats: () => Promise.resolve({ list: [], stat: {} }),
    courseAllSessions: () => Promise.resolve({ list: [] })
  };
  const util = {
    todayStr: () => '2026-12-31', dateAddDays: () => '2026-11-01', weekdayOfNum: () => 1,
    md: (d) => String(d || '').slice(5), toast() {}
  };
  const box = {
    module: { exports: {} }, exports: {}, console,
    Object, String, Array, Number, Math, Date, RegExp, JSON, Promise,
    Page: (o) => { def = o; },
    getApp: () => ({ globalData: {}, track: null }),
    wx: { setClipboardData() {}, showToast() {} },
    require: (id) => {
      if (id.indexOf('member-search') >= 0) return memberSearch;
      if (id.indexOf('attendance-history-copy') >= 0) return historyCopy;
      if (id.indexOf('/utils/api') >= 0) return api;
      if (id.indexOf('theme') >= 0) return { rootClass: () => '', mount() {}, unmount() {} };
      if (id.indexOf('/util') >= 0) return util;
      return {};
    }
  };
  vm.runInNewContext(pageSrc, box, { filename: 'attendance-history/index.js' });
  return def;
}

function mkCtx(def) {
  const p = Object.assign({}, def);
  p.data = Object.assign({}, def.data);
  p.setData = function (patch, cb) { Object.assign(this.data, patch); if (typeof cb === 'function') cb(); };
  p._memberDetailSeq = 0;
  p._detailSeq = 0;
  return p;
}

const MEMBERS = [
  { memberId: 3, name: '张三', noText: '03', anomaly: 0 },
  { memberId: 4, name: '李四', noText: '04', anomaly: 2 },
  { memberId: 5, name: '王五', noText: '05', anomaly: 1 }
];

/** 回放：展开全勤成员 → 点「仅看异常」筛掉 → 在途回包到达 → 不得写脏数据 */
async function replayFilter(pageSrc) {
  const start = failed;
  let resolveDetail = null;
  const def = loadPage(pageSrc, (payload, resolve) => { resolveDetail = resolve; });
  const p = mkCtx(def);
  p.data.memberList = MEMBERS.slice();
  p.data.viewMemberList = MEMBERS.slice();
  p.data.onlyAnomaly = false;
  p.data.dateFrom = '2026-11-01';
  p.data.dateTo = '2026-12-31';
  p.onMemberRowTap({ currentTarget: { dataset: { id: 3 } } });
  const seqBefore = p._memberDetailSeq;
  check(p.data.expandedMemberId === 3 && p.data.memberDetailLoading === true && !!resolveDetail,
    '展开全勤成员并发起明细请求');
  p.data.onlyAnomaly = true;
  p._applyMemberView();
  check(p.data.expandedMemberId === 0 && p.data.memberDetailList.length === 0
    && p.data.memberDetailLoading === false && p._memberDetailSeq === seqBefore + 1,
    '仅看异常筛掉已展开成员：递增 _memberDetailSeq 并清空展开态/明细');
  resolveDetail({ list: [{ date: '2026-12-01', status: 'LATE', period: 3 }] });
  await Promise.resolve();
  await Promise.resolve();
  check(p.data.memberDetailList.length === 0 && p.data.expandedMemberId === 0,
    '在途 attendanceMemberDetail 回包被作废旧请求，不写脏数据');
  // 取消筛选后不得莫名自动展开
  p.data.onlyAnomaly = false;
  p._applyMemberView();
  check(p.data.expandedMemberId === 0 && p.data.memberDetailList.length === 0,
    '取消筛选后不复活已清理的展开态');
  // 仍保留展开成员时不递增序号、不清展开态
  p.data.expandedMemberId = 4;
  p.data.memberDetailList = [{ key: 'x' }];
  p.data.memberDetailLoading = false;
  const seqKeep = p._memberDetailSeq;
  p.data.onlyAnomaly = true;
  p._applyMemberView();
  check(p.data.expandedMemberId === 4 && p.data.memberDetailList.length === 1
    && p._memberDetailSeq === seqKeep, '筛除后仍可见的展开成员保持展开态、序号不变');
  // 搜索筛掉展开成员同样清理
  p.data.onlyAnomaly = false;
  p.data.searchKey = '张三';
  p._applyMemberView();
  check(p.data.expandedMemberId === 0 && p.data.memberDetailList.length === 0
    && p._memberDetailSeq === seqKeep + 1, '搜索筛掉已展开成员同源清理并递增序号');
  return failed - start;
}

(async () => {
  console.log('===== check-attendance-member-expand：按成员筛除清理展开态与在途请求 =====');
  await replayFilter(PAGE_SRC);

  /** 反向变异自证：删掉/改坏任一关键守卫，回放必须翻红 */
  async function mutate(label, from, to) {
    const before = failed;
    if (PAGE_SRC.indexOf(from) < 0) { bad(label + '：变异锚点未命中'); return; }
    const delta = await replayFilter(PAGE_SRC.replace(from, to));
    failed = before;
    check(delta > 0, label + '：变异后翻红（门禁有牙）');
  }
  await mutate('变异1 筛除不递增 _memberDetailSeq',
    'if (!keep && d.expandedMemberId) this._memberDetailSeq = (this._memberDetailSeq || 0) + 1;',
    'if (false) this._memberDetailSeq = (this._memberDetailSeq || 0) + 1;');
  await mutate('变异2 筛除不清 expandedMemberId',
    "keep ? {} : { expandedMemberId: 0, memberDetailList: [], memberDetailLoading: false }",
    "keep ? {} : { memberDetailList: [], memberDetailLoading: false }");
  await mutate('变异3 筛除不清 memberDetailList',
    "keep ? {} : { expandedMemberId: 0, memberDetailList: [], memberDetailLoading: false }",
    "keep ? {} : { expandedMemberId: 0, memberDetailLoading: false }");
  await mutate('变异4 keep 判断恒真（不检查展开成员是否在视图）',
    '&& viewMemberList.some((m) => Number(m.memberId) === Number(d.expandedMemberId));',
    '&& true;');

  console.log(failed === 0 ? '✅ check-attendance-member-expand 全部通过' : '❌ check-attendance-member-expand 失败 ' + failed + ' 项');
  process.exit(failed === 0 ? 0 : 1);
})();
