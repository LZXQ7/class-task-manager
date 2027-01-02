/**
 * 排班看板共享编排助手（Stage 3 · 2026-12-14）
 * ------------------------------------------------------------
 * 供 pages/manual（值日排班）与 pages/speech（演讲排班）共用核心交互（M1 单一真源）：
 *   - 选人弹层编排（openPicker）：双向对调候选派生（强制读全量 daysRaw 防缺口筛选漏候选，
 *     跳过本场次与本人）+ 常规名册状态标记与软提示负载排序（gaps.loadHints/hintSub/sortByLoad）；
 *   - 关键词筛选（filterPicker）、点选校验（pickMember）、增/换/调/删/发布/撤回统一状态流与错误格式化。
 */
'use strict';
const util = require('../../utils/util');
const memberSearch = require('../../utils/member-search');
const gaps = require('./schedule-gaps');

function errText(e) {
  const code = e && (e.errCode !== undefined ? e.errCode : e.code);
  const msg = (e && (e.errMsg || e.message)) || '操作失败，请重试';
  return (code !== undefined && code !== null ? '[' + code + '] ' : '') + msg;
}

/** 构造排班页共享初始状态，具体页再叠自有字段 */
function initData(extra) {
  return Object.assign({
    statusBarHeight: 20, loading: true, failed: false,
    week: 1, totalWeeks: 16, current: 1, termStart: '',
    weekPickerShow: false, weekList: [], published: false,
    daysRaw: [], unfilledCount: 0, onlyUnfilled: false,
    // 按人查排（方案3）：展示层筛选态，双页同源、切周复位，绝不写回 daysRaw
    personKw: '', personHasKw: false, personMatchCount: 0, personSessionCount: 0,
    // 2026-12-27 方案3：请假/同日连排冲突预警与发布前体检（双页同源、只读展示态）
    onlyConflict: false, conflictCount: 0, leaveConflictPeople: 0, sameDayConflictCount: 0,
    // 2026-12-23 方案2：本周负荷分布与未排人员速查抽屉（双页同源、只读展示，切周/改排班复位）
    workloadShow: false, workloadGroup: 'ALL',
    workloadGroups: [{ key: 'ALL', text: '全部' }, { key: 'A', text: 'A 组' }, { key: 'B', text: 'B 组' }],
    workload: { scheduled: [], unscheduled: [], summary: { text: '' } },
    actSheetShow: false, actName: '', actDate: '', actSid: 0,
    days: [], roster: [], stats: { total: 0, people: 0, sessions: 0 },
    busy: false, swipeCls: '',
    pickerShow: false, pickerTitle: '', pickerMode: 'ADD',
    pickerSession: null, pickerCount: 0, pickerItems: [],
    // 2026-12-31 方案1：选人弹层可选置顶 + 本周未排直选（仅 ADD/REASSIGN 启用，SWAP 隐藏）
    pickerQuickMode: 'unassigned', pickerQuickList: [],
    pickerQuickCounts: { unassigned: 0, available: 0, all: 0 },
    pickerQuickModes: [
      { key: 'unassigned', text: '本周未排' },
      { key: 'available', text: '可选' },
      { key: 'all', text: '全部' }
    ],
    // 2027-01-02 方案1：仅 SWAP 启用的按日快筛与直选列表（与 pickerQuick* 严格隔离）
    swapDayTabs: [], swapDayKey: 'ALL', swapQuickList: [],
    kw: '', list: [], submitting: false
  }, extra || {});
}

/** 统一拉取回调写入状态，供两页 load() 复用 */
function paintBoard(page, r) {
  page.setData({
    loading: false, failed: false,
    published: !!(r && r.published),
    daysRaw: (r && r.days) || [],
    roster: (r && r.roster) || [],
    stats: (r && r.stats) || { total: 0, people: 0, sessions: 0 }
  });
  page._applyView();
}

/** 统一打开选人 / 双向对调弹层 */
function openPicker(page, mode, date, sessionId, rowId, cfg) {
  const day = (page.data.days || []).find((d) => d.date === date);
  if (!day) return;
  const session = (day.sessions || []).find((s) => s.sessionId === sessionId);
  if (!session) return;

  const leaveIds = day.leaveIds || [];
  const inSession = {};
  (session.members || []).forEach((m) => { inSession[m.memberId] = true; });
  const rowKey = cfg.memberRowId;
  const pickerIdKey = cfg.pickerIdKey;

  if (mode === 'SWAP') {
    // 候选必须来自全量 daysRaw（防缺口筛选漏候选），并跳过当前场次与本人
    const self = (session.members || []).find((m) => m[rowKey] === rowId);
    const selfMemberId = self ? self.memberId : 0;
    // 2026-12-31 每日巡检缺陷3：roster 建 id->groupTag 映射（m.groupTag 兜底），
    // 与 duty-sheet._dualCandidates 及后端 dutySwap/speechSwap 同源预筛双向分组/互占/同课次同周冲突（M1/M3）
    const groupOf = {};
    (page.data.roster || []).forEach((r) => {
      if (r && r.id != null) groupOf[r.id] = r.groupTag || '';
    });
    const selfGroup = (self && self.groupTag) || groupOf[selfMemberId] || '';
    const selfScope = session.groupScope || session.scope || '';
    const isSpeech = !!session.slot;
    const byMember = {};
    (page.data.daysRaw || []).forEach((d) => {
      (d.sessions || []).forEach((s) => {
        if (d.date === date && s.sessionId === sessionId) return;
        // 同课次同周冲突：值日同 sessionId（含跨周补课格）/ 演讲同 date+slot
        if (!isSpeech ? s.sessionId === sessionId : (d.date === date && s.slot === session.slot)) return;
        const otherScope = s.groupScope || s.scope || '';
        const selfTaken = (s.members || []).some((x) => Number(x.memberId) === Number(selfMemberId));
        (s.members || []).forEach((m) => {
          if (!m.memberId || m[rowKey] === rowId) return;
          if (m.memberId === selfMemberId) return;
          // 互占：对方已在本场 / 己方已在对方场次
          if (inSession[m.memberId] || selfTaken) return;
          const otherGroup = m.groupTag || groupOf[m.memberId] || '';
          // 双向分组：双方字段都非空且不等才拒（兼容旧门禁测试桩缺字段）
          if (selfScope && otherGroup && selfScope !== 'ALL' && selfScope !== otherGroup) return;
          if (selfGroup && otherScope && otherScope !== 'ALL' && selfGroup !== otherScope) return;
          if (!byMember[m.memberId]) {
            byMember[m.memberId] = {
              id: m.memberId,
              name: m.name || '',
              [cfg.swapRowKey]: m[rowKey],
              where: cfg.swapWhereLabel(d, s),
              dayKey: d.date != null ? String(d.date) : '',
              dayLabel: cfg.swapDayLabel ? cfg.swapDayLabel(d) : String(d.date || '')
            };
          }
        });
      });
    });
    const all = Object.keys(byMember).map((k) => byMember[k]).filter((x) => x[cfg.swapRowKey]);
    // v1.0.9.68：全量候选同步落入与 pickerItems 同源的 sub（SWAP = x.where），
    // 供 filterPicker 按课次/分组提示过滤；两处 sub 必须同源，否则过滤与高亮漂移（M1）。
    page.pickerAll = all.map((x) => Object.assign({}, x, { seqText: '', sub: x.where, disabled: false, badge: '', badgeBad: false }));
    page._swapCandidates = all;
    page._pickerHints = null;
    page.setData({
      pickerShow: true, pickerMode: mode, pickerSession: session, [pickerIdKey]: rowId,
      pickerCount: all.length,
      pickerItems: all.map((x) => ({ id: x.id, name: x.name, sub: x.where, disabled: false })),
      pickerQuickList: [], pickerQuickCounts: { unassigned: 0, available: 0, all: 0 },
      swapDayKey: 'ALL', swapDayTabs: [], swapQuickList: [],
      pickerTitle: cfg.swapTitle(day, session),
      kw: '', submitting: false
    });
    filterPicker(page);
    return;
  }

  const all = (page.data.roster || []).map((r) => {
    const inThis = !!inSession[r.id];
    const onLeave = cfg.checkLeave && leaveIds.indexOf(r.id) >= 0;
    const groupBad = !!(session.groupScope && r.groupTag !== session.groupScope);
    const disabled = inThis || onLeave || groupBad;
    let badge = '';
    if (inThis) badge = cfg.inSessionText;
    else if (onLeave) badge = '已请假';
    else if (groupBad) badge = '限 ' + session.groupScope + ' 组';
    return Object.assign({}, r, { seqText: r.seq ? String(r.seq) : '·', disabled, badge, badgeBad: disabled });
  });

  const hints = gaps.loadHints(page.data.daysRaw, date);
  // v1.0.9.68：先为每个全量候选算出与 pickerItems 同源的 sub（序号/分组/测试/负载软提示），
  // 一并挂在 pickerAll 上供 filterPicker 过滤；sortByLoad 只重排只读展示副本，不改全量真源。
  const withSub = all.map((r) => Object.assign({}, r, {
    sub: gaps.hintSub(
      (r.seq ? String(r.seq) + ' 号 · ' : '') +
      (cfg.showTestTag && r.test ? '测试账号 · ' : '') +
      (r.groupTag || '') + ' 组' +
      (r.badge ? ' · ' + r.badge : ''),
      hints[r.id]
    )
  }));
  page.pickerAll = withSub;
  page._pickerHints = hints;
  const acItems = gaps.sortByLoad(withSub.map((r) => ({
    id: r.id,
    name: r.name,
    sub: r.sub,
    disabled: r.disabled
  })), hints);
  // 2026-12-31 方案1：默认 unassigned（本周 0 次且可选），若本周未排为 0 自动回落 available 防空屏
  const quickInit = gaps.derivePickerQuickList(withSub, hints, 'unassigned');
  const quickMode = quickInit.counts.unassigned > 0 ? 'unassigned' : 'available';
  const quick = quickMode === 'unassigned' ? quickInit : gaps.derivePickerQuickList(withSub, hints, quickMode);

  page.setData({
    pickerShow: true, pickerMode: mode, pickerSession: session, [pickerIdKey]: rowId,
    pickerCount: all.length, pickerItems: acItems,
    pickerQuickMode: quickMode, pickerQuickList: quick.list, pickerQuickCounts: quick.counts,
    swapDayKey: 'ALL', swapDayTabs: [], swapQuickList: [],
    pickerTitle: cfg.pickTitle(mode, day, session),
    kw: '', submitting: false
  });
  filterPicker(page);
}

/** 2026-12-31 方案1：三态轻胶囊切换（仅 ADD/REASSIGN 启用，SWAP 完全不动） */
function switchPickerQuickMode(page, e) {
  if (page.data.pickerMode === 'SWAP') return;
  const key = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode) || 'unassigned');
  if (['unassigned', 'available', 'all'].indexOf(key) < 0) return;
  const quick = gaps.derivePickerQuickList(page.pickerAll || [], page._pickerHints || {}, key);
  page.setData({ pickerQuickMode: key, pickerQuickList: quick.list, pickerQuickCounts: quick.counts });
}

function filterPicker(page) {
  const kw = String(page.data.kw || '').trim();
  const all = page.pickerAll || [];
  // v1.0.9.67：姓名命中统一复用 member-search.matchName（与 name-autocomplete 同源，支持拼音首字母/多音字），
  // 序号仍按前缀匹配；绝不能退回 name.indexOf(kw)——否则拼音词把 list 清空、点选静默失效（M1+M3）。
  // v1.0.9.68：与 name-autocomplete._hit 完全同源——姓名走 matchName（拼音/多音字），
  // 序号仅前缀（x.seq != null 守卫防 SWAP 下 undefined 被 "u" 误命中），
  // 附加信息 sub 大小写不敏感包含。任一漏一条即「下拉高亮但点了没反应」静默失效（M1+M3）。
  const list = kw ? all.filter((x) =>
    memberSearch.matchName(x.name, kw) ||
    (x.seq != null && String(x.seq).indexOf(kw) === 0) ||
    String(x.sub || '').toLowerCase().indexOf(kw.toLowerCase()) >= 0
  ) : all;
  const data = { list };
  // 2027-01-02 方案1：SWAP 按日快筛与搜索同源刷新（单一真源，输入即联动）
  if (page.data.pickerMode === 'SWAP') {
    const view = gaps.deriveSwapQuickView(list, page.data.swapDayKey);
    data.swapDayTabs = view.tabs;
    data.swapDayKey = view.dayKey;
    data.swapQuickList = view.list;
  }
  page.setData(data);
}

/** 2027-01-02 方案1：SWAP 按星期/日期快筛切换（仅 SWAP 生效，与 ADD/REASSIGN 三态严格隔离） */
function switchSwapQuickDay(page, e) {
  if (page.data.pickerMode !== 'SWAP') return;
  const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
  const key = ds.key == null ? '' : String(ds.key);
  const view = gaps.deriveSwapQuickView(page.data.list || [], key);
  page.setData({ swapDayKey: view.dayKey, swapDayTabs: view.tabs, swapQuickList: view.list });
}

/** 2027-01-02 方案1：关闭弹层 / 切回 ADD·REASSIGN 时复位 SWAP 快筛态 */
function resetSwapQuick(page) {
  if (page.data.swapDayKey !== 'ALL' || (page.data.swapDayTabs || []).length || (page.data.swapQuickList || []).length) {
    page.setData({ swapDayKey: 'ALL', swapDayTabs: [], swapQuickList: [] });
  }
}

function pickMember(page, e, onSubmit) {
  if (page.data.submitting) return;
  const id = Number(e.currentTarget.dataset.id);
  // v1.0.9.68：优先查全量 pickerAll（列表仅过滤展示态）——任何过滤失配/竞态都不致查无 id 静默 return；
  // 仍保留 disabled/badge 校验，已在此课次/已请假/跨组的人照旧拦截并提示（M3）。
  const item = (page.pickerAll || page.data.list || []).find((x) => x.id === id);
  if (!item || item.disabled) {
    if (item && item.badge) util.toast(item.badge + '，不可选择');
    return;
  }
  onSubmit(id);
}

function runSubmit(page, promise, addedToast) {
  const mode = page.data.pickerMode;
  promise.then(() => {
    page.setData({ submitting: false, pickerShow: false });
    util.toast(mode === 'SWAP' ? '已对调' : (mode === 'REASSIGN' ? '已换人' : addedToast));
    page.load();
  }).catch((e) => {
    page.setData({ submitting: false });
    util.toast(errText(e));
  });
}

function runBusyAction(page, promise, okToast) {
  promise.then(() => {
    page.setData({ busy: false });
    util.toast(okToast);
    page.load();
  }).catch((e) => {
    page.setData({ busy: false });
    util.toast(errText(e));
  });
}

/** 2026-12-23 方案2：按当前 daysRaw / roster / 分组重算负荷抽屉数据（双页同源单一真源） */
function refreshWorkload(page) {
  const w = gaps.deriveWorkload(page.data.daysRaw, page.data.roster, page.data.workloadGroup);
  page.setData({ workload: w });
  return w;
}

/** 打开负荷抽屉：底栏「负荷」胶囊 catchtap 调，绝不误触发布 */
function openWorkload(page) {
  page.setData({ workloadShow: true }, () => refreshWorkload(page));
}

/** 抽屉内未排人员分组切换（ALL / A / B） */
function switchWorkloadGroup(page, e) {
  const key = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || 'ALL');
  if (key !== 'ALL' && key !== 'A' && key !== 'B') return;
  page.setData({ workloadGroup: key }, () => refreshWorkload(page));
}

/** 点已排同学：关抽屉并写入 personKw + 关 onlyUnfilled，复用既有按人查排高亮定位 */
function pickWorkloadMember(page, e) {
  const name = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.name) || '');
  if (!name) return;
  page.setData({ workloadShow: false, personKw: name, onlyUnfilled: false, onlyConflict: false }, () => page._applyView());
}

/** 2026-12-27 方案3：「仅看冲突」与「只看未满」「按人查排」严格互斥，切周由页面复位 */
function toggleOnlyConflict(page) {
  const on = !page.data.onlyConflict;
  page.setData(on
    ? { onlyConflict: true, onlyUnfilled: false, personKw: '', personHasKw: false, personMatchCount: 0, personSessionCount: 0 }
    : { onlyConflict: false }, () => page._applyView());
}

/**
 * 2026-12-27 方案3：发布前软确认体检（双页同源单一真源）。
 * 零异常保持一键直发不增弹窗；有请假冲突/同日连排/空缺任一项时弹一次 confirm，
 * 允许取消返回调整或确认后执行 action。
 */
function publishWithCheck(page, action) {
  if (page.data.busy) return;
  const unfilled = page.data.unfilledCount || 0;
  const leave = page.data.leaveConflictPeople || 0;
  const same = page.data.sameDayConflictCount || 0;
  const go = () => { page.setData({ busy: true }); action(); };
  if (!unfilled && !leave && !same) { go(); return; }
  util.confirm(
    '发现 ' + leave + ' 人请假冲突、' + same + ' 处同日连排、' + unfilled + ' 处空缺，仍要发布给全班吗？',
    '发布前体检'
  ).then((ok) => {
    if (ok) { go(); return; }
    page.setData({ busy: false });
  });
}

module.exports = {
  errText, initData, paintBoard, openPicker, filterPicker, switchPickerQuickMode, switchSwapQuickDay, resetSwapQuick, pickMember, runSubmit, runBusyAction,
  refreshWorkload, openWorkload, switchWorkloadGroup, pickWorkloadMember, toggleOnlyConflict, publishWithCheck
};
