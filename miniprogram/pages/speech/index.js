/**
 * 演讲排班（1.0.8.67 · 独立二级页，非 Tab）
 * ------------------------------------------------------------
 * 与值日排班页（pages/manual）分工一致，只是数据换成课前演讲：
 *   · 列出本周**全部演讲场次**（含还没排人的空场）；
 *   · 点「＋ 添加演讲」把同学加到某场；
 *   · 点已排同学 → 换人 / 取消该场；
 *   · 底部发布 / 撤回。
 * 数据来自 speechBoard；写操作 speechAdd / speechRemove / speechReassign / speechPublish。
 * ⚠️ 全部写路由挂 speechAuth（超管 | 生活委员 | 学习委员 | 后台单独授予），
 *   与值日 scheduleAuth 分离 —— 学习委员只排演讲、不排值日。真拦截在云函数。
 * 场次 = (date + slot)；成员行 id = speech 表 id；加人按 sessionId 定位场次。
 */
const api = require('../../utils/api');
const util = require('../../utils/util');
const mem = require('../../utils/mem');
const swipe = require('../../utils/swipe');
const theme = require('../../utils/theme');
const gaps = require('../../utils/schedule-gaps');

/* 2026-12-07 方案二：已排同学的动作项（统一站内 bottom-sheet，替代原生 ActionSheet） */
const ACT_ITEMS = ['换人', '双向对调', '取消演讲'];

Page({
  data: {
    /* 首帧主题：同步注入，不等 onLoad 异步（深色不闪浅） */
    tClass: theme.rootClass(),
    statusBarHeight: 20,
    loading: true,
    failed: false,

    week: 1,
    totalWeeks: 16,
    current: 1,
    termStart: '',
    /** 2026-12-03 方案一：周次快选弹层与网格（必须同步进 page-meta 滚动锁） */
    weekPickerShow: false,
    weekList: [],
    published: false,

    /** 2026-12-07 方案二：当周缺口快筛（纯展示层，不影响保存/发布的全量口径） */
    daysRaw: [],
    unfilledCount: 0,
    onlyUnfilled: false,
    /** 已排同学统一动作表（替代原生 wx.showActionSheet） */
    actSheetShow: false,
    actItems: ACT_ITEMS,
    actName: '',
    actDate: '',
    actSid: 0,
    actSpeechId: 0,
    days: [],
    roster: [],
    stats: { total: 0, people: 0, sessions: 0 },
    busy: false,

    /** 左右滑动切周的方向性动画 class（utils/swipe.js 下发） */
    swipeCls: '',

    /* 选人弹层 */
    pickerShow: false,
    pickerTitle: '',
    pickerMode: 'ADD',        // ADD | REASSIGN
    pickerSession: null,
    pickerSpeechId: 0,
    pickerCount: 0,
    pickerItems: [],
    kw: '',
    list: [],
    submitting: false
  },

  onLoad() {
    const app = getApp();
    theme.mount(this);
    const cfg = app.globalData.config || {};
    this.setData({
      statusBarHeight: app.globalData.statusBarHeight || 20,
      termStart: cfg.termStart || '',
      totalWeeks: cfg.totalWeeks || 16,
      current: cfg.currentWeek || 1,
      week: cfg.currentWeek || 1
    });
  },

  onUnload() {
    theme.unmount(this);
    swipe.cancel(this);
  },

  onShow() {
    const app = getApp();
    if (app.track) app.track.pageView('speech');
    const run = () => this.load();
    if (app && app.globalData && !app.globalData.authChecked) app.ready().then(run);
    else run();
  },

  /** 缓存键：演讲排班独立命名，不污染值日 manual 缓存 */
  _memKey() { return 'speech:board:' + this.data.week; },

  /** 演讲表被改动 → 清本页缓存（下次 load 必拉最新）；值日页演讲视图本就每次真请求，不受缓存影响 */
  _invalidateSpeech() {
    mem.clear(this._memKey());
  },

  load() {
    const key = this._memKey();
    const cached = mem.read(key);
    const hasContent = !!cached;
    if (hasContent) this._paint(cached);
    else this.setData({ loading: true, failed: false });

    api.speechBoard({ week: this.data.week }, { toast: false })
      .then((r) => {
        mem.write(key, r);
        this._paint(r);
      })
      .catch((e) => {
        this.setData({ loading: false, failed: !hasContent });
        util.toast(this._errText(e));
      });
  },

  _paint(r) {
    this.setData({
      loading: false,
      failed: false,
      published: !!(r && r.published),
      daysRaw: (r && r.days) || [],
      roster: (r && r.roster) || [],
      stats: (r && r.stats) || { total: 0, people: 0, sessions: 0 }
    });
    this._applyView();
  },

  /** 缺口快筛只作用于展示视图：daysRaw 始终是后端全量，发布/保存口径不变 */
  _applyView() {
    const g = gaps.deriveGaps(this.data.daysRaw, 'speech');
    let shown = g.activeDays;
    if (this.data.onlyUnfilled) {
      shown = shown
        .map(d => Object.assign({}, d, { sessions: (d.sessions || []).filter(s => s.unfilled) }))
        .filter(d => d.sessions.length);
    }
    this.setData({ days: this._decorateDays(shown), unfilledCount: g.unfilledCount });
  },

  onToggleUnfilled() {
    this.setData({ onlyUnfilled: !this.data.onlyUnfilled }, () => this._applyView());
  },

  _decorateDays(days) {
    return (days || []).map(d => Object.assign({}, d, {
      weekdayText: util.weekdayCn(util.weekdayOfNum(d.date)),
      dateText: util.md(d.date),
      sessions: (d.sessions || []).map(s => Object.assign({}, s, {}))
    }));
  },

  onWeekChange(e) {
    const wk = Number(e.detail.week);
    if (wk < 1 || wk > this.data.totalWeeks) return;
    const delta = wk - Number(this.data.week);
    if (!delta) return;
    swipe.shift(this, delta, (w) => this._applyWeek(w));
  },

  /* ---------------- 周次快选弹层（2026-12-03 方案一） ---------------- */
  onWeekPick() {
    const list = [];
    const total = Number(this.data.totalWeeks) || 16;
    for (let i = 1; i <= total; i++) list.push(i);
    this.setData({ weekList: list, weekPickerShow: true });
  },
  onWeekPickerClose() { this.setData({ weekPickerShow: false }); },
  /** 选周统一走 onWeekChange（与箭头/滑动/回本周同一条路） */
  onPickWeek(e) {
    const wk = Number(e.currentTarget.dataset.week);
    if (!wk || wk < 1 || wk > (Number(this.data.totalWeeks) || 16)) return;
    this.setData({ weekPickerShow: false });
    this.onWeekChange({ detail: { week: wk } });
  },

  _applyWeek(wk) {
    this.setData({ week: wk });
    this.load();
  },

  _shiftWeek(delta) {
    this.onWeekChange({ detail: { week: Number(this.data.week) + delta } });
  },
  onSwipeStart(e) { swipe.begin(this, e); },
  onSwipeEnd(e) {
    if (this.data.pickerShow) return;
    if (this.data.actSheetShow || this.data.weekPickerShow) return;
    const dir = swipe.end(this, e);
    if (dir === 'prev') this._shiftWeek(-1);
    else if (dir === 'next') this._shiftWeek(1);
  },

  /* ---------------- 选人 ---------------- */
  onAdd(e) {
    const ds = e.currentTarget.dataset;
    this._openPicker('ADD', ds.date, Number(ds.sid), 0);
  },

  /* 2026-12-07 方案二：点已排同学 → 统一站内 bottom-sheet（深色模式不白板、样式可控） */
  onMemberTap(e) {
    const ds = e.currentTarget.dataset;
    const speechId = Number(ds.sid2);
    if (!speechId) return;
    this.setData({
      actSheetShow: true,
      actName: String(ds.name || ''),
      actDate: ds.date || '',
      actSid: Number(ds.sid) || 0,
      actSpeechId: speechId
    });
  },

  onActSheetClose() { this.setData({ actSheetShow: false }); },

  onActReassign() {
    const d = this.data;
    this.setData({ actSheetShow: false });
    this._openPicker('REASSIGN', d.actDate, d.actSid, d.actSpeechId);
  },

  onActSwap() {
    const d = this.data;
    this.setData({ actSheetShow: false });
    this._openPicker('SWAP', d.actDate, d.actSid, d.actSpeechId);
  },

  onActRemove() {
    const id = Number(this.data.actSpeechId) || 0;
    this.setData({ actSheetShow: false });
    if (id) this._removeSpeech(id);
  },

  _openPicker(mode, date, sessionId, speechId) {
    const day = this.data.days.find(d => d.date === date);
    if (!day) return;
    const session = (day.sessions || []).find(s => s.sessionId === sessionId);
    if (!session) return;

    const inSession = {};
    (session.members || []).forEach(m => { inSession[m.memberId] = true; });

    /* 双向对调（1.0.8.69）：候选 = 本周已排在其他场次的人（带场次标注），
       排除同一场次的人。候选项挂 speechId（后端要两条 speech.id）。 */
    if (mode === 'SWAP') {
      /* 🔴 与 manual 严格同构（M1）：候选取全量 daysRaw，先跳过当前场次与本人。
         this.data.days 被 onlyUnfilled 过滤，已满场次的候选会静默丢失（M3）。 */
      const self = (session.members || []).find(m => m.id === speechId);
      const selfMemberId = self ? self.memberId : 0;
      const byMember = {};
      (this.data.daysRaw || []).forEach(d => {
        (d.sessions || []).forEach(s => {
          if (d.date === date && s.sessionId === sessionId) return;   // 当前场次
          (s.members || []).forEach(m => {
            if (!m.memberId || m.id === speechId) return;
            if (m.memberId === selfMemberId) return;                   // 本人（含跨场次行）
            if (!byMember[m.memberId]) {
              const label = util.weekdayCn(util.weekdayOfNum(d.date)) + ' ' + (s.whenText || s.slot || '');
              byMember[m.memberId] = { id: m.memberId, name: m.name || '', speechId: m.id, where: label };
            }
          });
        });
      });
      const all = Object.keys(byMember).map(k => byMember[k]).filter(x => x.speechId);
      this.pickerAll = all.map(x => Object.assign({}, x, { seqText: '', disabled: false, badge: '', badgeBad: false }));
      this._swapCandidates = all;
      this.setData({
        pickerShow: true, pickerMode: mode, pickerSession: session, pickerSpeechId: speechId,
        pickerCount: all.length,
        pickerItems: all.map(x => ({ id: x.id, name: x.name, sub: x.where, disabled: false })),
        pickerTitle: '双向对调 · ' + session.whenText,
        kw: '', submitting: false
      });
      this._filter();
      return;
    }

    /* 候选：已在此场次的置灰不可选；分组课限对应组（与值日 _openPicker 同口径） */
    const all = this.data.roster.map(r => {
      const inThis = !!inSession[r.id];
      const groupBad = !!(session.groupScope && r.groupTag !== session.groupScope);
      const disabled = inThis || groupBad;
      let badge = '';
      if (inThis) badge = '已在此场次';
      else if (groupBad) badge = '限 ' + session.groupScope + ' 组';
      return Object.assign({}, r, {
        seqText: r.seq ? String(r.seq) : '·',
        disabled, badge
      });
    });

    this.pickerAll = all;
    /* 2026-12-07 方案二：与 manual 共用同一份纯函数算软提示，本周未排前置、不置灰不阻断 */
    const hints = gaps.loadHints(this.data.daysRaw, date);
    const acItems = gaps.sortByLoad(all.map(r => ({
      id: r.id,
      name: r.name,
      sub: gaps.hintSub(
        (r.seq ? String(r.seq) + ' 号 · ' : '') + (r.groupTag || '') + ' 组' +
        (r.badge ? ' · ' + r.badge : ''),
        hints[r.id]
      ),
      disabled: r.disabled
    })), hints);
    this.setData({
      pickerShow: true,
      pickerMode: mode,
      pickerSession: session,
      pickerSpeechId: speechId,
      pickerCount: all.length,
      pickerItems: acItems,
      pickerTitle: (mode === 'REASSIGN' ? '换人' : '添加演讲') + ' · ' + session.whenText,
      kw: '',
      submitting: false
    });
    this._filter();
  },

  onPickerKw(e) {
    this.setData({ kw: String(e.detail.value || '') });
    this._filter();
  },

  onPickAcMember(e) {
    const id = Number(e.detail && e.detail.id);
    if (!id) return;
    this.onPickMember({ currentTarget: { dataset: { id: id } } });
  },

  _filter() {
    const kw = String(this.data.kw || '').trim();
    const all = this.pickerAll || [];
    const list = kw
      ? all.filter(x => x.name.indexOf(kw) >= 0 || String(x.seq).indexOf(kw) === 0)
      : all;
    this.setData({ list });
  },

  onPickMember(e) {
    if (this.data.submitting) return;
    const id = Number(e.currentTarget.dataset.id);
    const item = (this.data.list || []).find(x => x.id === id);
    if (!item || item.disabled) {
      if (item && item.badge) util.toast(item.badge + '，不可选择');
      return;
    }
    this._submit(id);
  },

  onPickerClose() { this.setData({ pickerShow: false }); },

  _submit(memberId) {
    const session = this.data.pickerSession || {};
    const mode = this.data.pickerMode;
    this.setData({ submitting: true });
    this._invalidateSpeech();
    let p;
    if (mode === 'SWAP') {
      const other = (this._swapCandidates || []).find(x => x.id === memberId);
      if (!other || !other.speechId) {
        this.setData({ submitting: false });
        util.toast('对方场次信息缺失，请刷新重试');
        return;
      }
      p = api.speechSwap({ idA: this.data.pickerSpeechId, idB: other.speechId });
    } else if (mode === 'REASSIGN') {
      p = api.speechReassign({ id: this.data.pickerSpeechId, memberId });
    } else {
      p = api.speechAdd({ week: this.data.week, sessionId: session.sessionId, memberId });
    }
    p.then(() => {
      this.setData({ submitting: false, pickerShow: false });
      util.toast(mode === 'SWAP' ? '已对调' : (mode === 'REASSIGN' ? '已换人' : '已添加演讲'));
      this.load();
    }).catch((e) => {
      this.setData({ submitting: false });
      util.toast(this._errText(e));
    });
  },

  _removeSpeech(speechId) {
    const that = this;
    util.confirm('只取消这一场（如临时请假），不影响其它场次和后续一键排班。', '取消演讲').then(ok => {
      if (!ok) return;
      that._invalidateSpeech();
      api.speechRemove({ id: speechId }, { loading: '处理中' })
        .then(() => { util.toast('已取消'); that.load(); })
        .catch((e) => util.toast(that._errText(e)));
    });
  },

  /* ---------------- 发布 ---------------- */
  onPublish() {
    if (this.data.busy) return;
    const that = this;
    this.setData({ busy: true });
    this._invalidateSpeech();
    api.speechPublish({ week: this.data.week, status: 'PUBLISHED' }, { loading: '发布中' })
      .then(() => { that.setData({ busy: false }); util.toast('本周演讲已发布'); that.load(); })
      .catch((e) => { that.setData({ busy: false }); util.toast(that._errText(e)); });
  },

  onUnpublish() {
    if (this.data.busy) return;
    const that = this;
    util.confirm('撤回后班级将暂时看不到本周演讲', '撤回发布').then(ok => {
      if (!ok) return;
      that.setData({ busy: true });
      that._invalidateSpeech();
      api.speechPublish({ week: that.data.week, status: 'DRAFT' }, { loading: '处理中' })
        .then(() => { that.setData({ busy: false }); util.toast('已撤回发布'); that.load(); })
        .catch((e) => { that.setData({ busy: false }); util.toast(that._errText(e)); });
    });
  },

  onReload() { this.load(); },

  _errText(e) {
    const code = e && (e.errCode !== undefined ? e.errCode : e.code);
    const msg = (e && (e.errMsg || e.message)) || '操作失败，请重试';
    return (code !== undefined && code !== null ? '[' + code + '] ' : '') + msg;
  },

  noop() {}
});
