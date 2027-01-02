/**
 * 演讲排班（核心选人与状态流委托 utils/schedule-board-core，与值日排班同源）
 */
const api = require('../../utils/api');
const util = require('../../utils/util');
const mem = require('../../utils/mem');
const swipe = require('../../utils/swipe');
const theme = require('../../utils/theme');
const gaps = require('../utils/schedule-gaps');
const board = require('../utils/schedule-board-core');

const ACT_ITEMS = ['换人', '双向对调', '取消演讲'];

const CFG = {
  memberRowId: 'id',
  pickerIdKey: 'pickerSpeechId',
  swapRowKey: 'speechId',
  checkLeave: false,
  showTestTag: false,
  inSessionText: '已在此场次',
  swapWhereLabel: (d, s) => util.weekdayCn(util.weekdayOfNum(d.date)) + ' ' + (s.whenText || s.slot || ''),
  swapDayLabel: (d) => util.weekdayCn(util.weekdayOfNum(d.date)) + ' ' + String(d.date || '').slice(5),
  swapTitle: (_day, s) => '双向对调 · ' + s.whenText,
  pickTitle: (mode, _day, s) => (mode === 'REASSIGN' ? '换人' : '添加演讲') + ' · ' + s.whenText
};

Page({
  data: Object.assign(board.initData({
    tClass: theme.rootClass(),
    swipeCls: '',
    weekPickerShow: false,
    weekList: [],
    daysRaw: [],
    unfilledCount: 0,
    onlyUnfilled: false,
    actSheetShow: false,
    actItems: ACT_ITEMS,
    actDate: '',
    actSid: 0,
    actSpeechId: 0,
    pickerSpeechId: 0
  })),

  onLoad() {
    const app = getApp();
    theme.mount(this);
    const c = app.globalData.config || {};
    this.setData({
      statusBarHeight: app.globalData.statusBarHeight || 20,
      termStart: c.termStart || '', totalWeeks: c.totalWeeks || 16,
      current: c.currentWeek || 1, week: c.currentWeek || 1
    });
  },
  onUnload() { this._unloaded = true; theme.unmount(this); swipe.cancel(this); },
  onShow() {
    const app = getApp();
    if (app.track) app.track.pageView('speech');
    const run = () => {
      if (!this._weekManual) this._syncConfigFromApp();
      this.load();
    };
    if (app && app.globalData && !app.globalData.authChecked && typeof app.ready === 'function') {
      app.ready().then(run).catch((e) => console.error('[speech] app.ready failed', e && e.stack ? e.stack : e));
    } else run();
  },

  /** 冷启动 config 晚于 onLoad 就绪：用户未手动切周时同步真实周次，避免卡第 1 周请求错周（M1/M5） */
  _syncConfigFromApp() {
    if (this._unloaded || this._weekManual) return;
    const c = (getApp().globalData && getApp().globalData.config) || {};
    const patch = {};
    if (c.termStart) patch.termStart = c.termStart;
    if (c.totalWeeks) patch.totalWeeks = c.totalWeeks;
    if (c.currentWeek) { patch.current = c.currentWeek; patch.week = c.currentWeek; }
    if (Object.keys(patch).length) this.setData(patch);
  },

  _memKey() { return 'speech:board:' + this.data.week; },
  _invalidateSpeech() { mem.clear(this._memKey()); },

  load() {
    // 切周代次守卫：旧周/已卸载回包整条丢弃，不写全局缓存也不覆盖当前周（M3/M5）
    const seq = (this._loadSeq = (this._loadSeq || 0) + 1);
    const key = this._memKey();
    const cached = mem.read(key);
    const hasContent = !!cached;
    if (this._unloaded || seq !== this._loadSeq) return;
    if (hasContent) this._paint(cached);
    else this.setData({ loading: true, failed: false });
    api.speechBoard({ week: this.data.week }, { toast: false })
      .then((r) => {
        if (this._unloaded || seq !== this._loadSeq) return;
        mem.write(key, r);
        this._paint(r);
      })
      .catch((e) => {
        if (this._unloaded || seq !== this._loadSeq) return;
        this.setData({ loading: false, failed: !hasContent });
        util.toast(board.errText(e));
      });
  },

  _paint(r) {
    this.setData({
      loading: false, failed: false,
      published: !!(r && r.published),
      daysRaw: (r && r.days) || [],
      roster: (r && r.roster) || [],
      stats: (r && r.stats) || { total: 0, people: 0, sessions: 0 },
      workloadShow: false, workloadGroup: 'ALL', onlyConflict: false
    });
    this._applyView();
  },

  _applyView() {
    const g = gaps.deriveGaps(this.data.daysRaw, 'speech');
    // 串接 deriveGaps 的展示副本：保留 need/gap/unfilled 并叠加冲突字段，仍不污染 daysRaw
    const cf = gaps.deriveBoardConflicts(g.activeDays, 'speech');
    let shown = cf.activeDays;
    // 按人查排：只在展示副本上收窄，底栏统计/发布仍读 daysRaw 全量
    const person = gaps.filterBoardByPerson(shown, this.data.personKw);
    shown = person.activeDays;
    if (this.data.onlyUnfilled) {
      shown = shown.map((d) => Object.assign({}, d, { sessions: (d.sessions || []).filter((s) => s.unfilled) }))
        .filter((d) => d.sessions.length);
    }
    if (this.data.onlyConflict) {
      shown = shown.map((d) => Object.assign({}, d, { sessions: (d.sessions || []).filter((s) => s.hasConflict) }))
        .filter((d) => d.sessions.length);
    }
    this.setData({
      days: this._decorateDays(shown), unfilledCount: g.unfilledCount,
      personHasKw: person.hasKw,
      personMatchCount: person.matchCount, personSessionCount: person.sessionCount,
      leaveConflictPeople: cf.leaveConflictPeople,
      sameDayConflictCount: cf.sameDayPairs, conflictCount: cf.conflictSessions
    });
  },
  onToggleUnfilled() {
    const on = !this.data.onlyUnfilled;
    this.setData(on
      ? { onlyConflict: false, onlyUnfilled: true, personKw: '', personHasKw: false, personMatchCount: 0, personSessionCount: 0 }
      : { onlyUnfilled: false }, () => this._applyView());
  },
  onToggleConflict() { board.toggleOnlyConflict(this); },
  onPersonKw(e) {
    const kw = String((e && e.detail && e.detail.value) || '');
    // 纯空格不视为有效检索：保留 onlyUnfilled 不被误关，personHasKw 由 _applyView 统一回写
    const patch = kw.trim()
      ? { personKw: kw, onlyUnfilled: false, onlyConflict: false }
      : { personKw: kw };
    this.setData(patch, () => this._applyView());
  },
  onPersonClear() {
    this.setData({ personKw: '', personHasKw: false, personMatchCount: 0, personSessionCount: 0 }, () => this._applyView());
  },

  _decorateDays(days) {
    return (days || []).map((d) => Object.assign({}, d, {
      weekdayText: util.weekdayCn(util.weekdayOfNum(d.date)),
      dateText: util.md(d.date),
      sessions: (d.sessions || []).map((s) => Object.assign({}, s, {}))
    }));
  },

  onWeekChange(e) {
    const wk = Number(e.detail.week);
    if (wk < 1 || wk > this.data.totalWeeks) return;
    const delta = wk - Number(this.data.week);
    if (!delta) return;
    swipe.shift(this, delta, (w) => this._applyWeek(w));
  },
  onWeekPick() {
    const list = [];
    const total = Number(this.data.totalWeeks) || 16;
    for (let i = 1; i <= total; i++) list.push(i);
    this.setData({ weekList: list, weekPickerShow: true });
  },
  onWeekPickerClose() { this.setData({ weekPickerShow: false }); },
  onPickWeek(e) {
    const wk = Number(e.currentTarget.dataset.week);
    if (!wk || wk < 1 || wk > (Number(this.data.totalWeeks) || 16)) return;
    this.setData({ weekPickerShow: false });
    this.onWeekChange({ detail: { week: wk } });
  },
  _applyWeek(wk) {
    this._weekManual = true;
    this.setData({ onlyConflict: false });
    this.setData({ week: wk, personKw: '', personHasKw: false, personMatchCount: 0, personSessionCount: 0 });
    this.setData({ workloadShow: false, workloadGroup: 'ALL' });
    this.load();
  },
  _shiftWeek(delta) { this.onWeekChange({ detail: { week: Number(this.data.week) + delta } }); },
  onSwipeStart(e) { swipe.begin(this, e); },
  onSwipeEnd(e) {
    if (this.data.pickerShow || this.data.actSheetShow || this.data.weekPickerShow || this.data.workloadShow) return;
    const dir = swipe.end(this, e);
    if (dir === 'prev') this._shiftWeek(-1);
    else if (dir === 'next') this._shiftWeek(1);
  },

  onAdd(e) { const ds = e.currentTarget.dataset; this._openPicker('ADD', ds.date, Number(ds.sid), 0); },
  onMemberTap(e) {
    const ds = e.currentTarget.dataset;
    const id = Number(ds.sid2);
    if (!id) return;
    this.setData({ actSheetShow: true, actName: String(ds.name || ''), actDate: ds.date || '', actSid: Number(ds.sid) || 0, actSpeechId: id });
  },
  onActSheetClose() { this.setData({ actSheetShow: false }); },
  onActReassign() { const d = this.data; this.setData({ actSheetShow: false }); this._openPicker('REASSIGN', d.actDate, d.actSid, d.actSpeechId); },
  onActSwap() { const d = this.data; this.setData({ actSheetShow: false }); this._openPicker('SWAP', d.actDate, d.actSid, d.actSpeechId); },
  onActRemove() { const id = Number(this.data.actSpeechId) || 0; this.setData({ actSheetShow: false }); if (id) this._removeSpeech(id); },

  _openPicker(mode, date, sessionId, speechId) { board.openPicker(this, mode, date, sessionId, speechId, CFG); },
  onPickerKw(e) { this.setData({ kw: String(e.detail.value || '') }); board.filterPicker(this); },
  onPickerQuickMode(e) { board.switchPickerQuickMode(this, e); },
  onPickerSwapDay(e) { board.switchSwapQuickDay(this, e); },
  onPickQuickMember(e) { const id = Number(e.currentTarget.dataset.id); if (id) this.onPickMember(e); },
  onPickSwapQuick(e) {
    const raw = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    const s = String(raw == null ? '' : raw).trim();
    if (!/^\d+$/.test(s) || !Number(s)) return;
    this.onPickMember(e);
  },
  onPickAcMember(e) { const id = Number(e.detail && e.detail.id); if (id) this.onPickMember({ currentTarget: { dataset: { id } } }); },
  onPickMember(e) { board.pickMember(this, e, (id) => this._submit(id)); },
  onPickerClose() { board.resetSwapQuick(this); this.setData({ pickerShow: false }); },
  onPickerClear() { this.setData({ kw: '' }); board.filterPicker(this); },

  /* 2026-12-23 方案2：本周负荷速查抽屉（双页同源委托 board） */
  onWorkloadOpen() { board.openWorkload(this); },
  onWorkloadClose() { this.setData({ workloadShow: false }); },
  onWorkloadGroup(e) { board.switchWorkloadGroup(this, e); },
  onWorkloadPick(e) { board.pickWorkloadMember(this, e); },

  _submit(memberId) {
    const session = this.data.pickerSession || {};
    const mode = this.data.pickerMode;
    this.setData({ submitting: true });
    this._invalidateSpeech();
    let p;
    if (mode === 'SWAP') {
      const other = (this._swapCandidates || []).find((x) => x.id === memberId);
      if (!other || !other.speechId) { this.setData({ submitting: false }); util.toast('对方场次信息缺失，请刷新重试'); return; }
      p = api.speechSwap({ idA: this.data.pickerSpeechId, idB: other.speechId });
    } else if (mode === 'REASSIGN') {
      p = api.speechReassign({ id: this.data.pickerSpeechId, memberId });
    } else {
      p = api.speechAdd({ week: this.data.week, sessionId: session.sessionId, memberId });
    }
    board.runSubmit(this, p, '已添加演讲');
  },
  _removeSpeech(id) {
    util.confirm('只取消这一场（如临时请假），不影响其它场次和后续一键排班。', '取消演讲').then((ok) => {
      if (!ok) return;
      this._invalidateSpeech();
      api.speechRemove({ id }, { loading: '处理中' })
        .then(() => { util.toast('已取消'); this.load(); })
        .catch((e) => util.toast(board.errText(e)));
    });
  },
  onPublish() {
    board.publishWithCheck(this, () => {
      this._invalidateSpeech();
      board.runBusyAction(this, api.speechPublish({ week: this.data.week, status: 'PUBLISHED' }, { loading: '发布中' }), '本周演讲已发布');
    });
  },
  onUnpublish() {
    if (this.data.busy) return;
    util.confirm('撤回后班级将暂时看不到本周演讲', '撤回发布').then((ok) => {
      if (!ok) return;
      this.setData({ busy: true });
      this._invalidateSpeech();
      board.runBusyAction(this, api.speechPublish({ week: this.data.week, status: 'DRAFT' }, { loading: '处理中' }), '已撤回发布');
    });
  },
  onReload() { this.load(); },
  noop() {}
});
