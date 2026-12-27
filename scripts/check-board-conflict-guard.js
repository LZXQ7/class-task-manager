#!/usr/bin/env node
/**
 * 门禁：值日/演讲排班看板「请假与同日连排冲突预警 + 发布前体检」（2026-12-27 · idea-20261227 方案3）
 * ==============================================================================
 * 静态锁住双页同源单一真源 deriveBoardConflicts、互斥「仅看冲突」快筛、发布软确认体检、
 *   冲突徽章只挂展示副本不改 daysRaw 与 openPicker 候选；
 * 行为回放：真跑纯函数 + 双页状态流（互斥/切周复位/发布体检 confirm 与一键直发）；
 * 变异自证：改坏任一关键锚点必翻红（M2/M5）。
 * 用法：node scripts/check-board-conflict-guard.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (s) => String(s || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const stripWxml = (s) => String(s || '').replace(/<!--[\s\S]*?-->/g, '');

const REL = {
  fn: 'miniprogram/pkg-manage/utils/schedule-gaps.js',
  core: 'miniprogram/pkg-manage/utils/schedule-board-core.js',
  mJs: 'miniprogram/pkg-manage/manual/index.js',
  mWxml: 'miniprogram/pkg-manage/manual/index.wxml',
  mWxss: 'miniprogram/pkg-manage/manual/index.wxss',
  sJs: 'miniprogram/pkg-manage/speech/index.js',
  sWxml: 'miniprogram/pkg-manage/speech/index.wxml',
  sWxss: 'miniprogram/pkg-manage/speech/index.wxss'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function loadModule(code, requireStub, filename) {
  const box = { module: { exports: {} }, exports: {}, console, require: requireStub };
  box.exports = box.module.exports;
  vm.runInNewContext(code, box, { filename: filename });
  return box.module.exports;
}

function conflictDays() {
  return [
    { date: '2026-12-21', weekday: 1, leaveIds: [2], sessions: [
      { sessionId: 11, dutyCount: 2, members: [{ memberId: 1, name: '张三' }, { memberId: 2, name: '李四' }] },
      { sessionId: 12, dutyCount: 2, members: [{ memberId: 1, name: '张三' }, { memberId: 3, name: '王五' }] }
    ] },
    // 演讲页缺省 leaveIds 自动降级 []
    { date: '2026-12-22', weekday: 2, sessions: [
      { sessionId: 13, dutyCount: 2, members: [{ memberId: 1, name: '张三' }, { memberId: 4, name: '赵六' }] },
      { sessionId: 14, dutyCount: 2, members: [{ memberId: 1, name: '张三' }] }
    ] }
  ];
}

/** 有缺口、零冲突的一周样例：专测「只看未满」与 gap/unfilled 徽章不丢 */
function gapDays() {
  return [
    { date: '2026-12-21', weekday: 1, leaveIds: [], sessions: [
      { sessionId: 21, dutyCount: 3, members: [{ memberId: 1, name: '张三' }] },
      { sessionId: 22, dutyCount: 2, members: [{ memberId: 2, name: '李四' }, { memberId: 3, name: '王五' }] }
    ] }
  ];
}

function replayPage(src, gapsMod, boardSrc, confirmResult) {
  const published = [];
  const confirmCalls = [];
  const utilStub = {
    weekdayCn: () => '周一', weekdayOfNum: () => 1, md: () => '12/21', whenText: () => '第1节',
    toast() {},
    confirm: (text, title) => { confirmCalls.push({ text: String(text || ''), title: String(title || '') }); return Promise.resolve(confirmResult); }
  };
  const boardMod = loadModule(boardSrc, (id) => (
    id.indexOf('schedule-gaps') >= 0 ? gapsMod : utilStub
  ), 'schedule-board-core.js');
  const apiStub = new Proxy({}, {
    get: (_t, key) => () => {
      if (String(key).indexOf('Publish') >= 0) published.push(String(key));
      return new Promise(() => {}); // 保持 busy=true 便于同步核验，不依赖微任务
    }
  });
  const box = {
    module: { exports: {} }, exports: {}, console,
    require: (id) => {
      const seg = String(id).split('/').pop();
      if (id.indexOf('schedule-gaps') >= 0) return gapsMod;
      if (id.indexOf('schedule-board-core') >= 0) return boardMod;
      if (seg === 'api') return apiStub;
      if (seg === 'util') return utilStub;
      if (seg === 'mem') return { keys: { manual: () => 'k' }, read: () => null, write() {}, invalidateSchedule() {}, clear() {} };
      if (seg === 'swipe') return { cancel() {}, shift() {}, begin() {}, end: () => null };
      if (seg === 'theme') return { rootClass: () => '', mount() {}, unmount() {} };
      return {};
    },
    getApp: () => ({ globalData: {}, track: null }), wx: {},
    Page: (def) => { box.__def = def; }
  };
  vm.runInNewContext(src, box, { filename: 'board-conflict-page.js' });
  const def = box.__def;
  const page = Object.assign({}, def);
  page.data = Object.assign({}, def.data);
  page.setData = function (patch, cb) { Object.assign(this.data, patch); if (cb) cb(); };
  page.load = function () {};
  return { def, page, confirmCalls, published };
}

async function judge(S) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const fn = stripJs(S.fn);
  const core = stripJs(S.core);
  const gapsMod = loadModule(S.fn, (id) => (
    id.indexOf('member-search') >= 0 ? require(path.join(ROOT, 'miniprogram/utils/member-search.js')) : require(id)
  ), 'schedule-gaps.js');

  // ① 纯函数单一真源与零运行时依赖
  p(typeof gapsMod.deriveBoardConflicts === 'function' && fn.indexOf('function deriveBoardConflicts(') >= 0
    && /module\.exports\s*=\s*\{[^}]*deriveBoardConflicts/.test(S.fn), '共享 util 未导出 deriveBoardConflicts');
  p(!/\b(wx\.|setStorage|getStorage|api\.|getApp\()/.test(fn), '冲突纯函数引入运行时依赖');
  p(fn.indexOf('Array.isArray(d.leaveIds) ? d.leaveIds : []') >= 0, '缺 leaveIds 未降级 []（演讲页会崩）');
  p(fn.indexOf("conflictBadge = '请假'") >= 0 && fn.indexOf("conflictBadge = '同日×' + dayN") >= 0
    && fn.indexOf("conflictCls = 'red'") >= 0 && fn.indexOf("conflictCls = 'orange'") >= 0,
  '冲突徽章口径（红请假/橙同日×N）缺失');

  // ② 纯函数行为回放：请假冲突 + 同日连排 + 不污染 daysRaw
  const days = conflictDays();
  const before = JSON.stringify(days);
  const cf = gapsMod.deriveBoardConflicts(days, 'manual');
  p(JSON.stringify(days) === before, 'deriveBoardConflicts 污染了 daysRaw');
  p(cf.leaveConflictPeople === 1 && cf.sameDayPairs === 2 && cf.conflictSessions === 4
    && cf.sameDayMemberIds.join(',') === '1',
  '冲突统计错误（应 1 人请假冲突 / 2 处同日连排按日期+人 / 4 场冲突 / 按人去重 1 人，实 '
    + cf.leaveConflictPeople + '/' + cf.sameDayPairs + '/' + cf.conflictSessions + '/' + cf.sameDayMemberIds.join(',') + '）');
  const s11 = cf.activeDays[0].sessions[0];
  const s12 = cf.activeDays[0].sessions[1];
  p(s11.members[0].conflictBadge === '同日×2' && s11.members[0].conflictCls === 'orange'
    && s11.members[1].conflictBadge === '请假' && s11.members[1].conflictCls === 'red',
  '第 1 场成员徽章错误（张三 orange 同日×2 / 李四 red 请假）');
  p(s12.members[0].conflictBadge === '同日×2' && s12.members[1].conflictBadge === ''
    && s11.hasConflict === true && s12.hasConflict === true, '第 2 场徽章或 hasConflict 错误');
  p(cf.activeDays[1].sessions[0].members[0].conflictBadge === '同日×2'
    && cf.activeDays[1].dayHasConflict === true, '演讲页缺省 leaveIds 降级失败或同日连排漏报');

  // ③ 双页静态契约（M1 同源，严格同构）
  [['manual', S.mJs, S.mWxml, S.mWxss, 'manual'], ['speech', S.sJs, S.sWxml, S.sWxss, 'speech']].forEach(([tag, js, wxml, wxss, kind]) => {
    const j = stripJs(js), w = stripWxml(wxml);
    p(j.indexOf("gaps.deriveBoardConflicts(g.activeDays, '" + kind + "')") >= 0, tag + ' 未串接 deriveGaps 展示副本派生冲突（gap/unfilled 回归）');
    p(j.indexOf('leaveConflictPeople: cf.leaveConflictPeople') >= 0
      && j.indexOf('sameDayConflictCount: cf.sameDayPairs') >= 0
      && j.indexOf('conflictCount: cf.conflictSessions') >= 0, tag + ' 冲突统计未写回展示态');
    p(j.indexOf('onToggleConflict() { board.toggleOnlyConflict(this); }') >= 0, tag + ' 仅看冲突未委托 board 单一真源');
    p(j.indexOf('board.publishWithCheck(this,') >= 0, tag + ' 发布未走体检单一真源');
    p(w.indexOf('wx:if="{{conflictCount > 0 || onlyConflict}}"') >= 0 && w.indexOf('bindtap="onToggleConflict"') >= 0
      && w.indexOf("'仅看冲突 · ' + conflictCount") >= 0, tag + ' WXML 仅看冲突胶囊缺失或零冲突空态死锁');
    p(w.indexOf('class="ms-conflict-badge {{m.conflictCls}}"') >= 0, tag + ' WXML 成员冲突徽章未渲染');
    p(wxss.indexOf('.ms-gap-chip.conflict') >= 0 && wxss.indexOf('.ms-conflict-badge.red') >= 0
      && wxss.indexOf('.ms-conflict-badge.orange') >= 0, tag + ' WXSS 冲突徽章样式缺失');
  });
  p(core.indexOf('onlyConflict: false, conflictCount: 0') >= 0
    && core.indexOf('function toggleOnlyConflict(') >= 0 && core.indexOf('function publishWithCheck(') >= 0,
  '共享 core 缺冲突初始态 / 互斥切换 / 发布体检单一真源');
  p(core.indexOf('仍要发布给全班吗？') >= 0 && core.indexOf('if (!unfilled && !leave && !same)') >= 0,
  '发布体检文案或零异常一键直发缺失');

  // ④ 双页状态流回放：互斥 / 切周复位 / 发布体检 confirm 与一键直发
  for (const [tag, js, api] of [['manual', S.mJs, 'schedulePublish'], ['speech', S.sJs, 'speechPublish']]) {
    const r1 = replayPage(js, gapsMod, S.core, false);
    r1.page.data.daysRaw = conflictDays();
    r1.def._applyView.call(r1.page);
    p(r1.page.data.conflictCount === 4 && r1.page.data.leaveConflictPeople === 1
      && r1.page.data.sameDayConflictCount === 2, tag + ' 页 _applyView 冲突统计错误');
    // 缺口徽章与「只看未满」回放：_applyView 必须保留 deriveGaps 的 gap/unfilled
    const rg = replayPage(js, gapsMod, S.core, false);
    rg.page.data.daysRaw = gapDays();
    rg.def._applyView.call(rg.page);
    p(rg.page.data.unfilledCount === 2 && rg.page.data.conflictCount === 0
      && rg.page.data.days.length === 1
      && rg.page.data.days[0].sessions[0].gap === 2 && rg.page.data.days[0].sessions[0].unfilled === true
      && rg.page.data.days[0].sessions[1].gap === 0 && rg.page.data.days[0].sessions[1].unfilled === false,
    tag + ' 页 _applyView 未保留 gap/unfilled（缺口徽章回归）');
    rg.def.onToggleUnfilled.call(rg.page);
    p(rg.page.data.onlyUnfilled === true && rg.page.data.days.length === 1
      && rg.page.data.days[0].sessions.length === 1
      && rg.page.data.days[0].sessions[0].sessionId === 21
      && rg.page.data.days[0].sessions[0].gap === 2,
    tag + ' 页点「只看未满」恒空态或未留存缺口课次');
    // 仅看冲突与只看未满/按人查排严格互斥
    r1.def.onToggleConflict.call(r1.page);
    p(r1.page.data.onlyConflict === true && r1.page.data.onlyUnfilled === false
      && r1.page.data.personKw === '' && r1.page.data.days.length === 2
      && r1.page.data.days[0].sessions.length === 2 && r1.page.data.days[1].sessions.length === 2,
    tag + ' 页仅看冲突未收窄或互斥失效');
    r1.def.onToggleUnfilled.call(r1.page);
    p(r1.page.data.onlyConflict === false && r1.page.data.onlyUnfilled === true, tag + ' 页只看未满未关冲突快筛');
    r1.def.onToggleUnfilled.call(r1.page);
    r1.def.onToggleConflict.call(r1.page);
    r1.def.onPersonKw.call(r1.page, { detail: { value: '张三' } });
    p(r1.page.data.onlyConflict === false && r1.page.data.personKw === '张三', tag + ' 页按人查排未关冲突快筛');
    r1.def.onToggleConflict.call(r1.page);
    r1.def._applyWeek.call(r1.page, 2);
    p(r1.page.data.onlyConflict === false, tag + ' 页切周未复位冲突快筛');
    // 发布体检：有异常弹 confirm；取消不发布、busy 复位
    r1.def.onPublish.call(r1.page);
    await Promise.resolve();
    p(r1.confirmCalls.length === 1 && r1.confirmCalls[0].text.indexOf('1 人请假冲突') >= 0
      && r1.confirmCalls[0].text.indexOf('2 处同日连排') >= 0 && r1.confirmCalls[0].text.indexOf('1 处空缺') >= 0,
    tag + ' 页发布体检未按口径弹 confirm 摘要');
    p(r1.published.length === 0 && r1.page.data.busy === false, tag + ' 页取消体检仍发布或 busy 未复位');
    // 确认后执行发布
    const r2 = replayPage(js, gapsMod, S.core, true);
    r2.page.data.daysRaw = conflictDays();
    r2.def._applyView.call(r2.page);
    r2.def.onPublish.call(r2.page);
    await Promise.resolve();
    p(r2.published.length === 1 && r2.published[0] === api && r2.page.data.busy === true,
    tag + ' 页确认体检后未执行发布');
    // 零异常一键直发：不弹窗
    const r3 = replayPage(js, gapsMod, S.core, false);
    r3.page.data.daysRaw = [];
    r3.def._applyView.call(r3.page);
    r3.def.onPublish.call(r3.page);
    await Promise.resolve();
    p(r3.confirmCalls.length === 0 && r3.published.length === 1 && r3.page.data.busy === true,
    tag + ' 页零异常未一键直发或误弹确认');
  }
  return out;
}

(async () => {
  const fails = await judge(RAW);
  if (fails.length) {
    console.error('[check-board-conflict-guard] FAIL ' + fails.length + ':');
    fails.forEach((f) => console.error('  - ' + f));
    process.exit(1);
  }
  console.log('[check-board-conflict-guard] PASS — 静态契约 + 冲突纯函数/双页状态流回放');

  async function mutate(name, patch) {
    const S = Object.assign({}, RAW);
    patch(S);
    let f;
    try { f = await judge(S); } catch (e) { return; }
    if (!f.length) { console.error('[check-board-conflict-guard] 变异未翻红: ' + name); process.exit(1); }
  }
  await mutate('纯函数 deriveBoardConflicts 改名', (S) => { S.fn = S.fn.replace('function deriveBoardConflicts(', 'function _deriveBoardConflicts('); });
  await mutate('缺 leaveIds 不降级', (S) => { S.fn = S.fn.replace('Array.isArray(d.leaveIds) ? d.leaveIds : []', 'd.leaveIds'); });
  await mutate('同日连排阈值 2→3', (S) => { S.fn = S.fn.replace('const sameDay = dayN >= 2;', 'const sameDay = dayN >= 3;'); });
  await mutate('同日连排按人跨周去重（日期+人→人）', (S) => { S.fn = S.fn.replace("sameDayPairSeen[d.date + ':' + id] = true;", 'sameDayPairSeen[id] = true;'); });
  await mutate('请假徽章文案被去掉', (S) => { S.fn = S.fn.replace("conflictBadge = '请假';", "conflictBadge = '';"); });
  await mutate('manual 退回 daysRaw 派生冲突（丢 gap/unfilled）', (S) => { S.mJs = S.mJs.replace("gaps.deriveBoardConflicts(g.activeDays, 'manual')", "gaps.deriveBoardConflicts(this.data.daysRaw, 'manual')"); });
  await mutate('speech 退回 daysRaw 派生冲突（丢 gap/unfilled）', (S) => { S.sJs = S.sJs.replace("gaps.deriveBoardConflicts(g.activeDays, 'speech')", "gaps.deriveBoardConflicts(this.data.daysRaw, 'speech')"); });
  await mutate('speech 发布绕过体检', (S) => { S.sJs = S.sJs.replace('board.publishWithCheck(this,', 'void('); });
  await mutate('WXML 仅看冲突胶囊改 noop', (S) => { S.mWxml = S.mWxml.replace('bindtap="onToggleConflict"', 'bindtap="noop"'); });
  await mutate('WXML 零冲突空态隐藏胶囊死锁', (S) => { S.mWxml = S.mWxml.replace('wx:if="{{conflictCount > 0 || onlyConflict}}"', 'wx:if="{{conflictCount > 0}}"'); });
  await mutate('core 去掉零异常一键直发分支', (S) => { S.core = S.core.replace('if (!unfilled && !leave && !same) { go(); return; }', ''); });
  console.log('[check-board-conflict-guard] PASS — 11 组变异自证全绿');
})().catch((e) => { console.error('[check-board-conflict-guard] 异常:', e); process.exit(1); });
