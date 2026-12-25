#!/usr/bin/env node
/**
 * 门禁：成员页「今日请假脱敏汇报复制 + 历史按人频次汇总」（2026-12-24 · card#1122 方案3）
 * ============================================================
 * 静态锁住：单一纯函数真源、零 wx/storage/请求；班委 leaveShow 与辅导员 leaveViewShow
 *   双弹层同源；不新增 bottom-sheet、不篡改 leaveHistory/leaveList 真源与原撤销/编辑/
 *   传假条按钮；人数口径与顶部 leaveStat 同源；catchtap 防冒泡；切班/切弹层/清筛选复位。
 * 行为回放：真跑 buildTodayReport（脱敏长数字、零完整学号、人数与 leaveStat 同源）与
 *   buildPersonSummary（剔除 CANCELLED、次数/累计自然天数降序、含首尾天数、倒挂兜底）
 *   + 页面态回放（双视角切换、点按人行联动带入筛选、复位）。
 * 变异自证：改坏任一关键锚点必翻红（M2/M5）。
 * 用法：node scripts/check-roster-leave-summary.js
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
  fn: 'miniprogram/pkg-manage/utils/leave-summary.js',
  js: 'miniprogram/pkg-manage/roster/index.js',
  wxml: 'miniprogram/pkg-manage/roster/index.wxml',
  wxss: 'miniprogram/pkg-manage/roster/index.wxss'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function loadFn(code) {
  const box = { module: { exports: {} } };
  box.exports = box.module.exports;
  vm.runInNewContext(code, box, { filename: 'leave-summary.js' });
  return box.module.exports;
}

function loadPage(S, modFn) {
  const box = {
    module: { exports: {} }, exports: {}, console, Date, Math, Number, String, Object, Array,
    require: (p) => {
      if (p.indexOf('leave-summary') >= 0) return modFn;
      if (p.indexOf('theme') >= 0 || p.indexOf('motion') >= 0) return { rootClass: () => '', mount() {}, unmount() {}, reduced: () => false, on() {}, off() {} };
      return require(path.resolve(ROOT, 'miniprogram/pkg-manage/roster', p));
    },
    getApp: () => ({ globalData: {} }), wx: {},
    Page: (def) => { box.__def = def; }
  };
  vm.runInNewContext(S.js, box, { filename: 'roster/index.js' });
  const def = box.__def;
  const page = Object.assign({}, def);
  page.data = Object.assign({}, def.data);
  page.setData = function (patch, cb) { Object.assign(this.data, patch); if (typeof cb === 'function') cb.call(this); };
  page._resizeLeaveSheet = () => {};
  return { def, page };
}

function judge(S) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js);
  const wxml = stripWxml(S.wxml);

  // ① 单一真源与零运行时依赖
  p(S.fn.indexOf('function buildTodayReport(') >= 0 && S.fn.indexOf('function buildPersonSummary(') >= 0 &&
    S.fn.indexOf('function naturalDays(') >= 0 && S.fn.indexOf('function maskLongDigits(') >= 0,
  'leave-summary 纯函数不齐全');
  p(!/\b(wx\.|require\(|api\.|getApp\(|setStorage|getStorage)/.test(S.fn), '纯函数引入运行时依赖');
  p(js.indexOf("require('../utils/leave-summary')") >= 0 && js.indexOf('leaveSummary.buildTodayReport(') >= 0 &&
    js.indexOf('leaveSummary.buildPersonSummary(') >= 0, '成员页未调用汇报/汇总真源');

  // ② 双弹层同源 + catchtap + 不新增弹层 + 不污染真源
  p((wxml.match(/catchtap="onTodayReportCopy"/g) || []).length === 2, '双弹层未同源接入今日汇报复制');
  p((wxml.match(/catchtap="onHistViewTap"/g) || []).length === 4 &&
    (wxml.match(/catchtap="onHistPersonTap"/g) || []).length === 2, '双弹层未同源接入历史双视角');
  p((wxml.match(/<bottom-sheet/g) || []).length === (stripWxml(RAW.wxml).match(/<bottom-sheet/g) || []).length,
  '新增了 bottom-sheet（应避免滚动锁漂移）');
  p(js.indexOf('onTodayReportCopy()') >= 0 && js.indexOf('onHistViewTap(e)') >= 0 && js.indexOf('onHistPersonTap(e)') >= 0,
  '页面 handler 缺失');
  p(js.indexOf('leaveStat: d.leaveStat') >= 0 || js.indexOf('leaveStat: this.data.leaveStat') >= 0 ||
    js.indexOf('leaveStat: d.leaveStat,') >= 0, '人数口径未与顶部 leaveStat 同源');
  const copyBody = (js.match(/onTodayReportCopy\(\)\s*\{([\s\S]*?)\n  \}/) || [])[1] || '';
  p(copyBody.indexOf('wx.setClipboardData(') >= 0 && copyBody.indexOf('console.error') >= 0,
  '复制失败未提示（M3 静默失败）');
  const filterBody = (js.match(/_applyHistoryFilter\(\)\s*\{([\s\S]*?)\n  \}/) || [])[1] || '';
  p(filterBody.indexOf('leaveSummary.buildPersonSummary(rows)') >= 0 &&
    !/leaveHistory:\s*\[|leaveList:\s*\[/.test(filterBody), '筛选派生污染了真源数组');
  p(js.indexOf('histView: \'date\'') >= 0 && (js.match(/histView: 'date'/g) || []).length >= 5,
  '开/关弹层/清筛选未复位历史视图态');
  // rework 7b：两处请假弹层空态均加 histView === 'date' && 守卫，按人视图不叠双空态
  p((wxml.match(/wx:if="{{histView === 'date' && !leaveHistCount}}"/g) || []).length === 2,
  '双弹层空态未按 histView === date 守卫（按人视图叠加双空态）');
  // rework 7a：按人联动不清日期条件，无 memberId 时清空旧 histMembers
  const personTap = (js.match(/onHistPersonTap\(e\)\s*\{([\s\S]*?)\n  \}/) || [])[1] || '';
  p(personTap.indexOf("histRange: ''") < 0 && personTap.indexOf("histFrom: ''") < 0 &&
    personTap.indexOf("histTo: ''") < 0, '点按人汇总行错清了已选日期条件');
  p(personTap.indexOf('patch.histMembers = []; patch.histKw = hit.name;') >= 0,
  '无 memberId 时未清空旧选人（与旧选人 AND 筛空）');
  p(S.wxss.indexOf('var(--brand-light)') >= 0 && S.wxss.indexOf('var(--text-1)') >= 0,
  '新增样式未用主题令牌');
  p(!/AI|智能/.test(wxml + S.fn), '界面出现技术字眼');
  // 辅导员只读弹层同步 + memberId=0/'' 独立汇总（M1/M5）
  const applyRows = (js.match(/_applyLeaveRows\(list, backendStat, dropped\)\s*\{([\s\S]*?)\n  \}/) || [])[1] || '';
  p(applyRows.indexOf('leaveViewListA:') >= 0 && applyRows.indexOf('leaveViewListB:') >= 0,
  '_applyLeaveRows 回包未同步写齐辅导员只读弹层名单');
  const viewOpen = (js.match(/onLeaveViewOpen\(\)\s*\{([\s\S]*?)\n  \}/) || [])[1] || '';
  p(viewOpen.indexOf('this._loadLeaveBoard(true)') >= 0, '辅导员打开只读弹层未主动刷新看板');
  p(S.fn.indexOf('const mid = Number(x.memberId) || 0;') >= 0 &&
    S.fn.indexOf("const key = mid > 0 ? ('id_' + mid) : ('n_' + name);") >= 0 &&
    S.fn.indexOf('memberId: mid,') >= 0, '按人汇总未按正数 memberId 判定（0/空串撞键）');

  // ③ 行为回放：纯函数不变量
  const m = loadFn(S.fn);
  const stat = { onAll: 38, leave: 3, onA: 20, leaveA: 1, onB: 18, leaveB: 2 };
  const listA = [{ name: '甲', startDate: '2026-12-24', endDate: '2026-12-24', slotText: '上午', reason: 'SICK' }];
  const listB = [
    { name: '乙', startDate: '2026-12-24', endDate: '2026-12-25', slotText: '全天', reason: 'PUBLIC' },
    { name: '丙', startDate: '2026-12-24', endDate: '2026-12-24', slotText: '下午', reason: 'OTHER', reasonNote: '联系13812345678' }
  ];
  const today = m.buildTodayReport({ date: '2026-12-24', leaveStat: stat, leaveListA: listA, leaveListB: listB });
  p(today.indexOf('全体在位 38 人，请假 3 人') >= 0 && today.indexOf('A 组在位 20 人 / 请假 1 人') >= 0 &&
    today.indexOf('B 组在位 18 人 / 请假 2 人') >= 0, '人数口径与 leaveStat 不一致');
  p(today.indexOf('甲') >= 0 && today.indexOf('病假') >= 0 && today.indexOf('乙') >= 0 && today.indexOf('公假') >= 0 &&
    today.indexOf('丙') >= 0 && today.indexOf('其他：联系13**78') >= 0, 'A/B 组姓名时段事由缺失或脱敏错误');
  p(today.indexOf('13812345678') < 0 && !/\d{6,}/.test(today) && today.indexOf('undefined') < 0,
  '汇报文本含长数字/完整学号/undefined');
  p(m.maskLongDigits('学号2026123401') === '学号20**01', '长数字打码口径错误');
  p(m.maskLongDigits('3.34') === '3.34', '金额小数被误打码');

  p(m.naturalDays('2026-12-24', '2026-12-24') === 1 && m.naturalDays('2026-12-24', '2026-12-26') === 3,
  '含首尾自然天数错误');
  p(m.naturalDays('2026-12-26', '2026-12-24') === 0 && m.naturalDays('bad', '2026-12-24') === 0,
  '倒挂/非法日期未 fail-closed');
  p(m.naturalDays('2026-02-28', '2026-03-01') === 2, '跨月自然天数错误');

  const history = [
    { memberId: 1, name: '甲', startDate: '2026-12-20', endDate: '2026-12-21', state: 'ENDED' },
    { memberId: 1, name: '甲', startDate: '2026-12-22', endDate: '2026-12-22', state: 'ONGOING' },
    { memberId: 2, name: '乙', startDate: '2026-12-20', endDate: '2026-12-20', state: 'ENDED' },
    { memberId: 2, name: '乙', startDate: '2026-12-21', endDate: '2026-12-21', state: 'CANCELLED' },
    { memberId: 2, name: '乙', startDate: '2026-12-23', endDate: '2026-12-24', state: 'ENDED' },
    { memberId: 3, name: '丙', startDate: '2026-12-24', endDate: '2026-12-24', state: 'UPCOMING' }
  ];
  const snap = JSON.stringify(history);
  const byPerson = m.buildPersonSummary(history);
  p(JSON.stringify(history) === snap, '汇总篡改了入参真源');
  p(byPerson.length === 3, '按人汇总未去重或误含已撤销');
  p(byPerson[0].name === '甲' && byPerson[0].count === 2 && byPerson[0].days === 3,
  '甲应排首位：2 次 / 累计 3 天');
  p(byPerson[1].name === '乙' && byPerson[1].count === 2 && byPerson[1].days === 3,
  '乙剔除已撤销后应 2 次 / 累计 3 天');
  p(byPerson[2].name === '丙' && byPerson[2].count === 1 && byPerson[2].days === 1, '丙汇总错误');
  // 同次数按天数降序
  const tie = m.buildPersonSummary([
    { memberId: 4, name: '丁', startDate: '2026-12-01', endDate: '2026-12-01', state: 'ENDED' },
    { memberId: 5, name: '戊', startDate: '2026-12-01', endDate: '2026-12-03', state: 'ENDED' }
  ]);
  p(tie[0].name === '戊' && tie[1].name === '丁', '同次数未按累计天数降序');
  // memberId=0/''/undefined 的不同成员按姓名独立汇总，不再撞键 'id_0' 错并（与 onHistPersonTap 同源）
  const zeroId = m.buildPersonSummary([
    { memberId: 0, name: '甲', startDate: '2026-12-20', endDate: '2026-12-20', state: 'ENDED' },
    { memberId: '', name: '乙', startDate: '2026-12-21', endDate: '2026-12-21', state: 'ENDED' },
    { memberId: undefined, name: '丙', startDate: '2026-12-22', endDate: '2026-12-22', state: 'ENDED' },
    { memberId: 7, name: '丁', startDate: '2026-12-23', endDate: '2026-12-23', state: 'ENDED' }
  ]);
  p(zeroId.length === 4 && zeroId.every((x) => x.count === 1 && x.days === 1) &&
    zeroId.some((x) => x.name === '甲' && x.key === 'n_甲' && x.memberId === 0) &&
    zeroId.some((x) => x.name === '乙' && x.key === 'n_乙' && x.memberId === 0) &&
    zeroId.some((x) => x.name === '丁' && x.key === 'id_7' && x.memberId === 7),
  'memberId=0/空串的不同成员撞键合并');

  // ④ 页面态回放：切视角 / 点按人行联动带入筛选 / 复位
  const { def, page } = loadPage(S, m);
  page.setData({ leaveHistByPerson: byPerson, histView: 'date', histMembers: [], histKw: 'recent' });
  def.onHistViewTap.call(page, { currentTarget: { dataset: { view: 'person' } } });
  p(page.data.histView === 'person', '历史按人视角切换失效');
  page.setData({ histRange: '7', histFrom: '2026-12-01', histTo: '2026-12-24', histMembers: [9], histKw: '旧词' });
  def.onHistPersonTap.call(page, { currentTarget: { dataset: { key: 'id_1' } } });
  p(page.data.histView === 'date' && page.data.histMembers.length === 1 && page.data.histMembers[0] === 1 &&
    page.data.histKw === '' && page.data.histRange === '7' && page.data.histFrom === '2026-12-01' &&
    page.data.histTo === '2026-12-24', '点按人汇总行未联动带入该人筛选或错清日期条件');
  // rework 7a：无 memberId 的汇总行清空旧 histMembers 并写姓名关键词，日期仍保留
  page.setData({ histView: 'person', leaveHistByPerson: [{ key: 'name_张某', name: '张某' }] });
  def.onHistPersonTap.call(page, { currentTarget: { dataset: { key: 'name_张某' } } });
  p(page.data.histView === 'date' && page.data.histMembers.length === 0 && page.data.histKw === '张某' &&
    page.data.histRange === '7' && page.data.histFrom === '2026-12-01' && page.data.histTo === '2026-12-24',
  '无 memberId 汇总行未清旧选人或错清日期条件');
  def.onHistViewTap.call(page, { currentTarget: { dataset: { view: 'person' } } });
  def.onHistClear.call(page);
  p(page.data.histView === 'date' && page.data.histMembers.length === 0, '清空筛选未复位按日期视角');
  // 辅导员只读弹层：打开即刷新，回包后 _applyLeaveRows 一次写齐班委与辅导员双弹层名单
  page.__loadLoud = null;
  page._loadLeaveBoard = (loud) => { page.__loadLoud = loud; };
  page._loadLeaveHistory = () => {};
  page._applyLeaveStat = () => {};
  page._refreshLeaveImageUrls = () => {};
  page.setData({ canLeave: false, isCounselor: true, leaveList: [] });
  def.onLeaveViewOpen.call(page);
  p(page.__loadLoud === true, '辅导员打开只读弹层未主动刷新 _loadLeaveBoard(true)');
  const boardRows = [
    { memberId: 1, name: '甲', groupTag: 'A', startDate: '2026-12-25', endDate: '2026-12-25', state: 'ONGOING' },
    { memberId: 2, name: '乙', groupTag: 'B', startDate: '2026-12-25', endDate: '2026-12-25', state: 'ONGOING' }
  ];
  def._applyLeaveRows.call(page, boardRows, {}, 0);
  p(page.data.leaveViewListA.length === 1 && page.data.leaveViewListA[0].name === '甲' &&
    page.data.leaveViewListB.length === 1 && page.data.leaveViewListB[0].name === '乙' &&
    page.data.leaveListA.length === 1 && page.data.leaveListB.length === 1,
  '_applyLeaveRows 回包后辅导员弹层名单未与班委弹层同源');

  return out;
}

const fails = judge(RAW);
if (fails.length) {
  console.error('[check-roster-leave-summary] FAIL ' + fails.length + ':');
  fails.forEach((f) => console.error('  - ' + f));
  process.exit(1);
}

function mutate(name, patch) {
  const S = Object.assign({}, RAW);
  patch(S);
  let f;
  try { f = judge(S); } catch (e) { return; }
  if (!f.length) { console.error('[check-roster-leave-summary] 变异未翻红: ' + name); process.exit(1); }
}
mutate('真源缺 buildTodayReport', (S) => { S.fn = S.fn.replace('function buildTodayReport(', 'function _buildTodayReport('); });
mutate('真源缺 buildPersonSummary', (S) => { S.fn = S.fn.replace('function buildPersonSummary(', 'function _buildPersonSummary('); });
mutate('汇报脱敏被打码去掉', (S) => { S.fn = S.fn.replace("return maskLongDigits(lines.join('\\n'));", "return lines.join('\\n');"); });
mutate('按人汇总未剔除 CANCELLED', (S) => { S.fn = S.fn.replace("x.state === 'CANCELLED' || x.status === 'CANCELLED'", 'false'); });
mutate('自然天数不含首尾', (S) => { S.fn = S.fn.replace('return Math.floor((b - a) / 86400000) + 1;', 'return Math.floor((b - a) / 86400000);'); });
mutate('人数口径脱离 leaveStat', (S) => { S.js = S.js.replace('leaveStat: d.leaveStat,', 'leaveStat: {},'); });
mutate('页面未调 buildPersonSummary', (S) => { S.js = S.js.replace('leaveSummary.buildPersonSummary(rows)', '[]'); });
mutate('点按人行未联动筛选', (S) => { S.js = S.js.replace('if (hit.memberId) patch.histMembers = [hit.memberId];', 'if (false) patch.histMembers = [hit.memberId];'); });
mutate('WXML 双弹层复制改 bindtap', (S) => { S.wxml = S.wxml.replace(/catchtap="onTodayReportCopy"/g, 'bindtap="onTodayReportCopy"'); });
mutate('新增无关 bottom-sheet', (S) => { S.wxml = S.wxml.replace('<view class="lv-today-ops">', '<bottom-sheet show="{{false}}"></bottom-sheet><view class="lv-today-ops">'); });
mutate('按人联动错清日期条件', (S) => { S.js = S.js.replace("      histKw: '',\n      histCands: [], histCandShow: false", "      histRange: '', histFrom: '', histTo: '', histKw: '',\n      histCands: [], histCandShow: false"); });
mutate('无 memberId 未清旧选人', (S) => { S.js = S.js.replace('else { patch.histMembers = []; patch.histKw = hit.name; }', 'else patch.histKw = hit.name;'); });
mutate('空态丢 histView 守卫', (S) => { S.wxml = S.wxml.replace('wx:if="{{histView === \'date\' && !leaveHistCount}}"', 'wx:if="{{!leaveHistCount}}"'); });
mutate('_applyLeaveRows 漏更新辅导员弹层', (S) => { S.js = S.js.replace('leaveViewListA: list.filter(x => x.groupTag === \'A\'),', ''); });
mutate('辅导员打开弹层未刷新看板', (S) => { S.js = S.js.replace('      this._loadLeaveBoard(true);\n      const list = this.data.leaveList || [];', '      const list = this.data.leaveList || [];'); });
mutate('按人汇总退回 memberId != null 撞键', (S) => { S.fn = S.fn.replace("const mid = Number(x.memberId) || 0;\n    const key = mid > 0 ? ('id_' + mid) : ('n_' + name);", "const key = x.memberId != null ? ('id_' + x.memberId) : ('n_' + name);"); });

console.log('[check-roster-leave-summary] PASS — 静态断言 + 行为回放 + 16 组变异自证全绿');
