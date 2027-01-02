/**
 * 我的请假 / 请假审批（2026-11-01 请假 v3）
 * ------------------------------------------------------------
 * 普通成员：本人提交请假申请（日期区间 + 多时段 + 可选假条），提交后由班长/副班长/超管审批；
 * 审批人（班长/副班长/超管）：在「审批」tab 看到待批队列，通过/驳回。
 * 与 roster 的「班委代登记」是两条线：代登记即时生效（source='register'），自申请需审批（source='apply'）。
 */
const api = require('../../utils/api');
const util = require('../../utils/util');
const request = require('../../utils/request');
const ms = require('../../utils/member-search');
const theme = require('../../utils/theme');
// 2026-12-19 方案3：今日课次预填直达（白名单解析，假条必传与冲突校验原样保留）
const courseQuick = require('../utils/course-quick-action');
// 2026-12-22 方案1：天数即时统计 + 已有假条重叠软提醒（纯函数单一真源，零新请求）
const leaveRange = require('../utils/leave-range-check');
// 2026-12-25 方案2：我的申请状态筛选统计 + 已处理筛选汇总复制（零新请求，纯函数单一真源）
const leaveView = require('../utils/leave-view-stats');

/** 左滑删除区总露出宽度（px），与通知页 BTN_WIDTH 同口径 */
const LV_BTN_WIDTH = 88;
/** 时段固定顺序（上午→下午→晚上）：文案顺序与点选先后无关 */
const PERIOD_ORDER = ['am', 'pm', 'eve'];
/** 时段定义（与后端 PERIOD_DEFS 同口径） */
const PERIOD_DEFS_FRONT = {
  am: { label: '上午', start: '08:00', end: '12:00' },
  pm: { label: '下午', start: '13:00', end: '18:00' },
  eve: { label: '晚上', start: '18:00', end: '21:00' }
};
/**
 * 请假事由（2026-11-03 需求③）：公假 / 病假 / 事假 / 其他。
 * 选「其他」必须手填说明（存 reason_note）：前端拦一次，后端再拦一次。
 * 2026-11-18 起「其他」说明由选填收紧为**必填**（与请假登记同口径）。
 * ⚠️ 与换班事由（COURSE/SICK/INTERN/OTHER，落 swap_request 的 ENUM 列）是两套枚举，别混。
 */
const REASON_OPTS = [
  { key: 'PUBLIC', text: '公假' },
  { key: 'SICK', text: '病假' },
  { key: 'PERSONAL', text: '事假' },
  { key: 'OTHER', text: '其他' }
];
/** 事由 key → 中文。兼容后端可能回的老枚举值（COURSE/INTERN），避免显示空白 */
const REASON_TEXT = (function () {
  const m = {};
  REASON_OPTS.forEach((r) => { m[r.key] = r.text; });
  m.COURSE = '课程';
  m.INTERN = '实习';
  return m;
})();
const STATUS_TEXT = { PENDING: '待审批', APPROVED: '已通过', REJECTED: '未通过', CANCELLED: '已撤回' };
/** 事由展示文本：「其他」带手填说明时拼成「其他：xxx」 */
function reasonDisplay(key, note) {
  const t = REASON_TEXT[key] || '其他';
  const n = String(note || '').trim();
  return (key === 'OTHER' && n) ? (t + '：' + n) : t;
}
const STATUS_CLASS = { PENDING: 'st-pending', APPROVED: 'st-approved', REJECTED: 'st-rejected', CANCELLED: 'st-cancelled' };
/** 2026-12-01 方案3：驳回快捷理由（站内弹层芯片，点选即填入短句；可清空后手填） */
const REJECT_QUICK = ['假条模糊', '信息不全', '日期有误'];

/** YYYY-MM-DD */
function ymd(d) {
  const y = d.getFullYear();
  const m = ('0' + (d.getMonth() + 1)).slice(-2);
  const day = ('0' + d.getDate()).slice(-2);
  return y + '-' + m + '-' + day;
}
function parsePeriodsFront(p) {
  if (!p) return [];
  if (Array.isArray(p)) return p.filter(Boolean);
  return String(p).split(',').map((t) => t.trim()).filter(Boolean);
}
/** periods → 固定顺序数组（去重、去白名单外） */
function normPeriodOrder(periods) {
  const raw = parsePeriodsFront(periods);
  return PERIOD_ORDER.filter((k) => raw.indexOf(k) >= 0);
}
/**
 * 时段展示（2026-11-03 需求①）：**固定顺序 + 相邻合并**。
 *   ['pm','am']  → '08:00–18:00'（连续两段合并成一个区间）
 *   ['eve','pm'] → '13:00–21:00'
 *   ['eve','am'] → '上午 08:00–12:00；晚上 18:00–21:00'（跳段，分开说明）
 *   ['am']       → '上午 08:00–12:00'
 *   []           → '全天'
 */
function periodRangeText(periods) {
  const a = normPeriodOrder(periods);
  if (!a.length) return '全天';
  const groups = [];
  let cur = [a[0]];
  for (let i = 1; i < a.length; i++) {
    if (PERIOD_ORDER.indexOf(a[i]) === PERIOD_ORDER.indexOf(a[i - 1]) + 1) cur.push(a[i]);
    else { groups.push(cur); cur = [a[i]]; }
  }
  groups.push(cur);
  return groups.map((g) => {
    const s = PERIOD_DEFS_FRONT[g[0]].start;
    const e = PERIOD_DEFS_FRONT[g[g.length - 1]].end;
    return g.length > 1 ? (s + '–' + e) : (PERIOD_DEFS_FRONT[g[0]].label + ' ' + s + '–' + e);
  }).join('；');
}

Page({
  data: {
    /* 首帧主题：同步注入，不等 onLoad 的异步 setData（深色模式不闪浅色） */
    tClass: theme.rootClass(),
    statusBarHeight: 20,
    tab: 'apply',
    canApprove: false,
    segOpts: [{ key: 'apply', text: '我的申请' }],
    loading: false,
    /* ---- 申请表单 ---- */
    startDate: '',
    endDate: '',
    maxDate: '',
    /** 2026-12-13 方案3：今天/明天/后天单日快捷胶囊（date 在 onLoad 按当天算，打卡只高亮单日） */
    quickOpts: [],
    quickKey: '',
    /** 2026-12-30 方案2：起日联动快捷时长胶囊（1/2/3 天） */
    quickDaysOpts: [{ days: 1, text: '1天' }, { days: 2, text: '2天' }, { days: 3, text: '3天' }],
    leavePeriods: [],
    periodAllOn: true,
    periodAmOn: false,
    periodPmOn: false,
    periodEveOn: false,
    leavePeriodHint: '全天请假（区间内每天所有时段都算请假）。',
    reasonOpts: REASON_OPTS,
    reasonIndex: 3,
    reasonText: '其他',
    /** 选「其他」时才显示手填说明输入框（必填，2026-11-18 收紧） */
    reasonIsOther: true,
    reasonNote: '',
    /** 2026-12-30 方案2：「其他」常用事由胶囊，点选回填且仍可编辑 */
    reasonQuickOpts: ['返乡', '校外参赛', '实习面试', '家中有事'],
    imageFileId: '',
    imageThumb: '',
    submitting: false,
    /** 2026-12-01 方案3：区间已发布排班冲突软提示（不阻断提交） */
    conflictInfo: { count: 0, dutyCount: 0, speechCount: 0, items: [], summary: '' },
    /** 2026-12-22 方案1：天数即时统计 + 倒挂标红 + 已有假条重叠软提醒（只读派生，不阻断提交） */
    leaveDaysText: '',
    dateReversed: false,
    overlapInfo: { count: 0, summary: '', items: [] },
    /** 2026-12-01 方案3：站内驳回弹层（快捷理由 + 可选短句，不填也能驳回） */
    rejectSheetShow: false,
    rejectLeaveId: 0,
    rejectQuick: '',
    rejectReason: '',
    rejectOpts: REJECT_QUICK,
    /* ---- 列表 ---- */
    myList: [],
    /** 2026-12-25 方案2：我的申请四态筛选，只派生 myShown，绝不改 myList 真源 */
    myFilter: 'ALL',
    myFilterOpts: leaveView.MY_FILTERS,
    myShown: [],
    mySummary: { approvedCount: 0, approvedDays: 0, pendingCount: 0, summaryText: '' },
    pendingList: [],
    /** 2026-12-28 方案2：待审批冲突置顶/仅看冲突/按班快筛，只派生 pendingShown，绝不改 pendingList 真源 */
    pendingShown: [],
    pendingSummary: { total: 0, conflicts: 0, summaryText: '' },
    pendingOnlyConflict: false,
    pendingClass: 'ALL',
    pendingClassOpts: [],
    /** 2026-12-07 方案三：审批 tab 内「待审批 / 已处理」子切换 + 结果筛选 */
    subTab: 'pending',
    pendingCount: 0,
    reviewFilter: 'ALL',
    /** 2027-01-01 方案2：已处理时间快筛（全部 / 近 7 天 / 近 30 天，与结果筛选/关键词三者叠加） */
    reviewRange: 'ALL',
    reviewRangeOpts: leaveView.REVIEW_RANGES,
    reviewToday: '',
    reviewList: [],
    reviewShown: [],
    reviewStats: { total: 0, approved: 0, rejected: 0, days: 0, summaryText: '' },
    /** 2026-12-15 方案1：已处理区本地快搜关键词（姓名 / 日期 / 事由，不写回原列表） */
    reviewKw: '',
    busyId: 0,
    /* 图片临时链接缓存：fileID → 临时 URL，避免每次预览都换 */
    _imgUrlCache: {}
  },

  onLoad(options) {
    const app = getApp();
    theme.mount(this);   // 深色模式：挂 t-light / t-dark 到本页根节点
    this.setData({ statusBarHeight: (app && app.globalData && app.globalData.statusBarHeight) || 20 });
    const now = new Date();
    const today = ymd(now);
    const quickOpts = [
      { key: 'today', text: '今天', date: today },
      { key: 'tomorrow', text: '明天', date: ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)) },
      { key: 'after', text: '后天', date: ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2)) }
    ];
    const canApprove = !!(app && app.canApprove && app.canApprove());
    const wantApproveTab = !!(options && options.tab === 'approve');
    const tab = (wantApproveTab && canApprove) ? 'approve' : 'apply';
    const segOpts = canApprove
      ? [{ key: 'apply', text: '我的申请' }, { key: 'approve', text: '审批' }]
      : [{ key: 'apply', text: '我的申请' }];
    this._conflictSeq = 0;
    // 2026-12-31 每日巡检缺陷4：冷启动 authChecked===false 时 canApprove 恒 false，
    // 订阅一次 app.ready() 补刷审批权（与 mine/roster/classes 同源；严格 === false 兼容门禁桩，M1/M5）
    this._wantApproveTab = wantApproveTab;
    this._manualTabSwitched = false;
    this._unloaded = false;
    if (app && app.globalData && app.globalData.authChecked === false && typeof app.ready === 'function') {
      app.ready().then(() => {
        if (this._unloaded) return;
        this._syncApproveRole();
      }).catch((e) => console.error('[leave] app.ready failed', e && e.stack ? e.stack : e));
    }
    /* 2026-12-19 方案3：从首页今日课次直达时的预填——日期/时段都经白名单校验，
       非法值回落默认「今天 + 全天」；预填只改表单展示态，冲突校验与假条必传一步不省。 */
    const pre = courseQuick.parseLeavePrefill(options);
    const preDate = pre.date || today;
    this.setData({
      canApprove, tab, segOpts, reviewToday: today,
      startDate: preDate,
      endDate: preDate,
      quickOpts,
      quickKey: preDate === today && !pre.periods.length ? 'today' : '',
      maxDate: ymd(new Date(now.getFullYear() + 1, now.getMonth(), now.getDate()))
    }, () => {
      if (pre.periods.length) this._setLeavePeriods(pre.periods, () => this._loadConflicts());
      else this._loadConflicts();
    });
  },

  onUnload() { this._unloaded = true; theme.unmount(this); },

  onShow() { this.load(); },

  /** 2026-12-31 每日巡检缺陷4：异步登录就绪后 canApprove 由 false 翻 true，补审批 tab 并拉审批列表（M1/M5） */
  _syncApproveRole() {
    if (this._unloaded) return;
    const app = getApp();
    const canApprove = !!(app && app.canApprove && app.canApprove());
    if (!canApprove || canApprove === this.data.canApprove) return;
    const tab = this._wantApproveTab && !this._manualTabSwitched ? 'approve' : this.data.tab;
    const segOpts = [{ key: 'apply', text: '我的申请' }, { key: 'approve', text: '审批' }];
    this.setData({ canApprove, segOpts, tab }, () => {
      this._loadPending();
      this._loadReviewed();
    });
  },

  /** 加载两个列表（审批人额外拉待批队列 + 已处理回看） */
  load() {
    this._loadMy();
    if (this.data.canApprove) {
      this._loadPending();
      this._loadReviewed();
    }
  },

  _decorate(x) {
    return Object.assign({}, x, {
      statusText: STATUS_TEXT[x.status] || x.status,
      statusClass: STATUS_CLASS[x.status] || '',
      periodsText: x.periodsText || periodRangeText(x.periods),
      reasonText: reasonDisplay(x.reason, x.reasonNote),
      daysText: leaveRange.daysLabelOf(x.startDate, x.endDate),
      imgUrl: ''
    });
  },

  _loadMy() {
    this.setData({ loading: true });
    api.leaveMyList({}, { toast: false })
      .then((r) => {
        const list = ((r && r.list) || []).map((x) => this._decorate(x));
        // 重载复位四态筛选为 ALL，避免已通过筛选下提交的新待审批申请被隐藏（M5）
        this.setData({ myList: list, loading: false, myFilter: 'ALL' });
        this._recalcRange();   // myList 刷新后同法重算重叠软提醒（零新请求）
        this._refreshMyView(); // 重载复位筛选与滑开态，按真源重派生 myShown 与汇总
        this._refreshImages('myList');
      })
      .catch(() => this.setData({ loading: false }));
  },

  _loadPending() {
    // cache:false 强制拉新：审批后若仍读到 req-cache 里的旧待批列表，通过了的卡片不会消失（M3 静默失败）。
    api.leavePendingList({}, { toast: false, cache: false })
      .then((r) => {
        const list = ((r && r.list) || []).map((x) => this._decorate(x));
        // 重载复位冲突快筛，避免新待批列表无冲突时残留「仅看冲突」空态死锁（M5）
        this.setData({ pendingList: list, pendingCount: list.length, pendingOnlyConflict: false, pendingClass: 'ALL' });
        this._refreshPendingView();
        this._syncSegText(list.length);
        this._refreshImages('pendingList');
      })
      .catch((err) => { console.error('[leave] 待审批列表刷新失败', err); });
  },

  /** 顶部分段栏的「审批」实时带待批数（segmented 只认 items[].text，不设角标槽） */
  _syncSegText(count) {
    if (!this.data.canApprove) return;
    const segOpts = (this.data.segOpts || []).map((it) =>
      it.key === 'approve'
        ? Object.assign({}, it, { text: count > 0 ? '审批 ' + count : '审批' })
        : it
    );
    this.setData({ segOpts });
  },

  /** 2026-12-07 方案三：已处理回看（只读，cache:false 防切 tab 看到陈旧缓存） */
  _loadReviewed() {
    if (!this.data.canApprove) { this.setData({ reviewList: [], reviewShown: [] }); return; }
    api.leaveReviewedList({}, { toast: false, cache: false })
      .then((r) => {
        const list = ((r && r.list) || []).map((x) => this._decorate(x));
        // 重载/切班复位时间快筛，避免残留「近 7 天」致新记录不可见或空态死锁（M5）
        this.setData({ reviewList: list, reviewRange: 'ALL' });
        this._applyReviewFilter();
        this._refreshImages('reviewList');
      })
      .catch((err) => { console.error('[leave] 已处理列表刷新失败', err); });
  },

  /**
   * 已处理区派生展示列表：结果筛选 + 本地关键词（姓名 / 日期 / 事由）+ 时间快筛三者叠加。
   * 只读派生，不改 reviewList 本身；图片换链回写 reviewList 后同法重算（M1 单一派生口径）。
   */
  _applyReviewFilter() {
    const f = this.data.reviewFilter;
    const kw = String(this.data.reviewKw || '').trim().toLowerCase();
    const list = this.data.reviewList || [];
    let shown = f === 'ALL' ? list : list.filter((x) => x.status === f);
    if (kw) {
      shown = shown.filter((x) => {
        const hay = [x.name, x.startDate, x.endDate, x.reasonText]
          .map((v) => String(v == null ? '' : v).toLowerCase()).join(' ');
        return hay.indexOf(kw) >= 0 || ms.matchName(x.name, kw);
      });
    }
    shown = leaveView.filterReviewByRange(shown, this.data.reviewRange, this.data.reviewToday || ymd(new Date()));
    this.setData({ reviewShown: shown }, () => this._refreshReviewStats());
  },

  /** 2026-12-25 方案2：我的申请四态派生展示与汇总条（只读 myList，零新请求） */
  _refreshMyView() {
    // 复位前先清在途左滑手势，避免旧手势回写 myShown[i].offset 到新派生列表（M5）
    this._swipe = null;
    this._openId = null;
    const myList = this.data.myList || [];
    this.setData({
      myShown: leaveView.filterMyList(myList, this.data.myFilter),
      mySummary: leaveView.mySummaryOf(myList)
    });
  },

  /** 2026-12-25 方案2：已处理当前筛选统计行（只读 reviewShown，与复制汇总同源） */
  _refreshReviewStats() {
    this.setData({ reviewStats: leaveView.reviewStatsOf(this.data.reviewShown || []) });
  },

  onMyFilter(e) {
    const key = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.filter) || 'ALL';
    if (key === this.data.myFilter) return;
    this._swipe = null;
    this._openId = null;
    this.setData({ myFilter: key, myShown: leaveView.filterMyList(this.data.myList || [], key) });
  },

  /** 复制已处理当前筛选汇总（脱敏，0 条提示不复制空壳） */
  onCopyReviewSummary() {
    const text = leaveView.reviewCopyText(this.data.reviewShown || []);
    if (!text) {
      wx.showToast({ title: '当前没有可复制的记录', icon: 'none' });
      return;
    }
    wx.setClipboardData({
      data: text,
      fail: (err) => {
        console.error('[leave] 复制汇总失败', err && err.errMsg ? err.errMsg : err);
        wx.showToast({ title: '复制失败，请重试', icon: 'none' });
      }
    });
  },

  /** 2026-12-15 方案1：已处理区关键词输入，即时派生 reviewShown */
  onReviewKw(e) {
    const kw = String((e && e.detail && e.detail.value) || '');
    this.setData({ reviewKw: kw }, () => this._applyReviewFilter());
  },

  /** 2026-12-15 方案1：一键清空关键词并立即恢复列表 */
  onReviewKwClear() {
    this.setData({ reviewKw: '' }, () => this._applyReviewFilter());
  },

  /**
   * 2026-12-28 方案2：待审批展示副本单一派生口径（只读 pendingList，零新请求）。
   * 冲突归零自动退出「仅看冲突」防空态死锁，按班选项无 ≥2 班时回落 ALL（M5）。
   */
  _refreshPendingView() {
    const list = this.data.pendingList || [];
    const summary = leaveView.pendingSummaryOf(list);
    const opts = leaveView.pendingClassOptions(list);
    let onlyConflict = !!this.data.pendingOnlyConflict;
    if (summary.conflicts === 0) onlyConflict = false;
    let cls = this.data.pendingClass || 'ALL';
    if (!opts.length || opts.indexOf(cls) < 0) cls = 'ALL';
    this.setData({
      pendingSummary: summary,
      pendingClassOpts: opts,
      pendingOnlyConflict: onlyConflict,
      pendingClass: cls,
      pendingShown: leaveView.derivePendingShown(list, { onlyConflict: onlyConflict, classFilter: cls })
    });
  },

  onPendingOnlyConflict(e) {
    // 双胶囊按目标态幂等设置：点「冲突置顶」恒置 false、点「仅看冲突」恒置 true，避免无参取反误切（M5）
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const only = String(ds.only) === '1';
    this.setData({ pendingOnlyConflict: only }, () => this._refreshPendingView());
  },

  onPendingClass(e) {
    const cls = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.cls) || 'ALL');
    if (cls === this.data.pendingClass) return;
    this.setData({ pendingClass: cls }, () => this._refreshPendingView());
  },

  /** 2026-12-28 方案2：有排班冲突的待批卡一键复制脱敏报备（catchtap 防误触假条预览） */
  onCopyConflictReport(e) {
    const id = Number((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || 0);
    const hit = (this.data.pendingShown || []).find((x) => Number(x.leaveId) === id);
    const text = leaveView.conflictReportText(hit);
    if (!text) {
      wx.showToast({ title: '当前没有可复制的冲突信息', icon: 'none' });
      return;
    }
    wx.setClipboardData({
      data: text,
      fail: (err) => {
        console.error('[leave] 复制冲突报备失败', err && err.errMsg ? err.errMsg : err);
        wx.showToast({ title: '复制失败，请重试', icon: 'none' });
      }
    });
  },

  /** 2026-12-30 方案2：我的申请 PENDING/APPROVED 一键复制脱敏报备（catchtap 隔离左滑与假条预览） */
  onCopyMyReport(e) {
    const id = Number(((e && e.currentTarget && e.currentTarget.dataset) || {}).id) || 0;
    const item = (this.data.myShown || []).filter((x) => Number(x.leaveId) === id)[0];
    const text = leaveView.myReportText(item);
    if (!text) {
      wx.showToast({ title: '当前没有可复制的报备信息', icon: 'none' });
      return;
    }
    wx.setClipboardData({
      data: text,
      fail: (err) => {
        console.error('[leave] 复制报备失败', err && err.errMsg ? err.errMsg : err);
        wx.showToast({ title: '复制失败，请重试', icon: 'none' });
      }
    });
  },

  onSubTab(e) {
    const key = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.sub) || '';
    if (!key || key === this.data.subTab) return;
    // 切子 tab 复位冲突快筛，避免切回残留「仅看冲突」/按班筛选（M5）
    this.setData({ subTab: key, pendingOnlyConflict: false, pendingClass: 'ALL' }, () => this._refreshPendingView());
  },

  onReviewFilter(e) {
    const key = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.filter) || '';
    if (!key || key === this.data.reviewFilter) return;
    this.setData({ reviewFilter: key }, () => this._applyReviewFilter());
  },

  /** 2027-01-01 方案2：已处理时间快筛（全部 / 近 7 天 / 近 30 天），与结果筛选/关键词叠加 */
  onReviewRange(e) {
    const key = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.range) || 'ALL';
    if (key === this.data.reviewRange) return;
    this.setData({ reviewRange: key }, () => this._applyReviewFilter());
  },

  /** 2027-01-01 方案2：待审批脱敏清单复制（随当前冲突/班级筛选同源导出，0 条不写空剪贴板） */
  onCopyPendingBatch() {
    const text = leaveView.pendingBatchCopyText(this.data.pendingShown || []);
    if (!text) {
      wx.showToast({ title: '当前没有可复制的待审批请假', icon: 'none' });
      return;
    }
    wx.setClipboardData({
      data: text,
      fail: (err) => {
        console.error('[leave] 复制待批清单失败', err && err.errMsg ? err.errMsg : err);
        wx.showToast({ title: '复制失败，请重试', icon: 'none' });
      }
    });
  },

  /**
   * 批量把 cloud:// 假条 fileID 换成临时预览 URL（<image> 不能直接吃 cloud://）。
   * 已换过的 fileID 走本地缓存，避免重复请求；换完回写对应列表的 imgUrl。
   */
  _refreshImages(listName) {
    const list = this.data[listName] || [];
    const ids = list
      .filter((x) => x.hasImage && x.image && !this.data._imgUrlCache[x.image])
      .map((x) => x.image);
    const apply = () => {
      const cache = this.data._imgUrlCache;
      // 异步回包时实时读取最新列表，绝不用换链前的旧快照覆写：否则换链途中被审批/删除/撤回的卡片会回流（M3/M5）
      const cur = this.data[listName] || [];
      const next = cur.map((x) => Object.assign({}, x, {
        imgUrl: (x.hasImage && x.image && cache[x.image]) ? cache[x.image] : (x.imgUrl || '')
      }));
      this.setData({ [listName]: next });
      // 已处理列表的缩略图要同步到筛选后的展示列表，否则点开还是旧的无图对象
      // 2026-12-15 方案1：回写 reviewList 后同法重算，关键词 / 结果筛选一并生效（M1 单一派生口径）
      if (listName === 'reviewList') this._applyReviewFilter();
      // 我的申请换链后同步重派生 myShown（保留当前 myFilter），否则假条缩略图空白（M1 同源漏改）
      if (listName === 'myList') this._refreshMyView();
      // 2026-12-28 方案2：待审批换链后同步重派生 pendingShown（保留当前冲突/按班快筛）
      if (listName === 'pendingList') this._refreshPendingView();
    };
    if (!ids.length) { apply(); return; }
    request.getTempFileURL(ids)
      .then((map) => {
        this.setData({ _imgUrlCache: Object.assign({}, this.data._imgUrlCache, map || {}) });
        apply();
      })
      .catch(() => apply());
  },

  /* ---------------- tab 切换（segmented：必须读 e.detail.key） ---------------- */
  onTabChange(e) {
    const key = e.detail ? e.detail.key : '';
    // 用户显式点选 tab 即记手动切换（含点当前 tab，早退前记），避免登录就绪后强行切回审批 tab（M5）
    this._manualTabSwitched = true;
    if (!key || key === this.data.tab) return;
    // 切 tab 复位我的申请筛选与滑开态，避免切回残留旧筛选/滑开卡片（M5）
    this._swipe = null;
    this._openId = null;
    this.setData({ tab: key, myFilter: 'ALL', myShown: leaveView.filterMyList(this.data.myList || [], 'ALL'), pendingOnlyConflict: false, pendingClass: 'ALL', reviewRange: 'ALL' }, () => {
      this._refreshPendingView();
      // 切 tab 复位 reviewRange 后须同步重派生已处理列表与统计，防止高亮 ALL 但列表/统计停留旧快筛结果（M1/M5）
      this._applyReviewFilter();
    });
  },

  /* ---------------- 申请表单 ---------------- */
  onDateChange(e) {
    const key = e.currentTarget.dataset.kind === 'end' ? 'endDate' : 'startDate';
    // 保持既有 setData 回调结构（check-leave-conflict-preview 钉此锚点）；高亮在 setData 后立即同源派生
    this.setData({ [key]: e.detail.value }, () => this._loadConflicts());
    this._syncQuickHighlight();
  },

  /** 2026-12-13 方案3：单日快捷胶囊，点一下同步起止为同一天并即时重拉冲突 */
  onQuickDate(e) {
    const key = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || '';
    const opt = (this.data.quickOpts || []).filter((x) => x.key === key)[0];
    if (!opt) return;
    this.setData({ startDate: opt.date, endDate: opt.date, quickKey: key }, () => this._loadConflicts());
  },

  /** 2026-12-30 方案2：起日联动快捷天数，同步结束日、快捷高亮、冲突预览与重叠软提醒 */
  onQuickDays(e) {
    const days = Number(((e && e.currentTarget && e.currentTarget.dataset) || {}).days) || 0;
    const endDate = leaveRange.calcEndDateByDays(this.data.startDate, days, this.data.maxDate);
    if (!endDate) { util.toast('请先选好开始日期'); return; }
    this.setData({ endDate }, () => {
      this._syncQuickHighlight();
      this._loadConflicts();
    });
  },

  /** 手动改 picker 后：仅当仍是今/明/后单日时保留高亮，否则取消（与日期真源同源派生） */
  _syncQuickHighlight() {
    const { startDate, endDate, quickOpts } = this.data;
    let key = '';
    if (startDate && startDate === endDate) {
      const hit = (quickOpts || []).filter((x) => x.date === startDate)[0];
      if (hit) key = hit.key;
    }
    this.setData({ quickKey: key });
  },

  /**
   * 2026-12-01 方案3：选/改日期后拉本人「已发布值日/演讲」冲突（软提示）。
   * 严格只读、失败静默；用序号丢弃在途旧响应，防快速改日期时旧结果盖掉新选择（M3 串号）。
   */
  /** 2026-12-22 方案1：天数短标 / 倒挂标红 / 已有假条重叠软提醒的唯一派生口（只读 myList，零新请求） */
  _recalcRange() {
    const { startDate, endDate, leavePeriods, myList } = this.data;
    const reversed = leaveRange.isReversed(startDate, endDate);
    const daysText = leaveRange.daysLabelOf(startDate, endDate);
    const hits = reversed ? [] : leaveRange.findOverlaps(
      { startDate, endDate, periods: leavePeriods }, myList || []
    );
    this.setData({
      dateReversed: reversed,
      leaveDaysText: daysText,
      overlapInfo: { count: hits.length, summary: leaveRange.overlapSummaryOf(hits), items: hits }
    });
  },

  _loadConflicts() {
    this._recalcRange();   // 所有日期/时段/重提/刷新入口统一经此重算（锚点与回调结构不变）
    const seq = (this._conflictSeq || 0) + 1;
    this._conflictSeq = seq;
    const { startDate, endDate } = this.data;
    const empty = { count: 0, dutyCount: 0, speechCount: 0, items: [], summary: '' };
    if (!startDate || !endDate || endDate < startDate) { this.setData({ conflictInfo: empty }); return; }
    api.leaveScheduleConflicts({ startDate, endDate }, { toast: false, cache: false })
      .then((r) => {
        if (seq !== this._conflictSeq) return;
        this.setData({ conflictInfo: {
          count: (r && r.count) || 0,
          dutyCount: (r && r.dutyCount) || 0,
          speechCount: (r && r.speechCount) || 0,
          items: (r && r.items) || [],
          summary: (r && r.summary) || ''
        } });
      })
      .catch((err) => {
        if (seq !== this._conflictSeq) return;
        console.error('[leave] 排班冲突预览失败', err);
        this.setData({ conflictInfo: empty });
      });
  },

  /** 多时段选择：全天与半天互斥；上午/下午/晚上 任意组合（含跳段）。统一过白名单。 */
  _setLeavePeriods(arr, cb) {
    const norm = [];
    (arr || []).forEach((k) => {
      if (['am', 'pm', 'eve'].indexOf(k) >= 0 && norm.indexOf(k) < 0) norm.push(k);
    });
    // 提示文案走 periodRangeText：**固定顺序 + 相邻合并**，与点选先后无关
    // （先点「下午」再点「上午」也必须显示 08:00–18:00，而不是「下午…；上午…」）
    const hint = norm.length
      ? (periodRangeText(norm) + '（区间内每天都按这些时段算，未选时段视为在校）')
      : '全天请假（区间内每天所有时段都算请假）。';
    this.setData({
      leavePeriods: norm,
      periodAllOn: norm.length === 0,
      periodAmOn: norm.indexOf('am') >= 0,
      periodPmOn: norm.indexOf('pm') >= 0,
      periodEveOn: norm.indexOf('eve') >= 0,
      leavePeriodHint: hint
    }, () => { if (cb) cb(); else this._recalcRange(); });
  },

  onPeriodTap(e) {
    const k = e.currentTarget.dataset.k;
    if (k === 'all') { this._setLeavePeriods([]); return; }
    if (['am', 'pm', 'eve'].indexOf(k) < 0) return;
    const cur = this.data.leavePeriods || [];
    const next = cur.indexOf(k) >= 0 ? cur.filter((x) => x !== k) : cur.concat([k]);
    this._setLeavePeriods(next);
  },

  /** 事由变更唯一真源：picker（保留兼容）与平铺胶囊都走这里，避免两处口径漂移（M1） */
  _applyReason(idx) {
    const opt = REASON_OPTS[idx];
    if (!opt) return;
    const isOther = opt.key === 'OTHER';
    // 从「其他」切走时清掉手填说明，避免残留内容被误当成新事由
    this.setData({
      reasonIndex: idx,
      reasonText: opt.text,
      reasonIsOther: isOther,
      reasonNote: isOther ? this.data.reasonNote : ''
    });
  },

  onReasonChange(e) { this._applyReason(Number(e.detail.value)); },

  /** 2026-12-13 方案3：4 枚平铺单选胶囊替代 picker，减少跳转层级（复用 REASON_OPTS） */
  onReasonTap(e) {
    // 与名册 onLeaveReasonTap 同口径：严格校验非空非负整数下标，
    // 非法入参（空串/缺失/超界）一律 return，避免 Number("")===0 命中公假并清空手填说明（M1/M3）
    const raw = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.i);
    if (typeof raw !== 'string' && typeof raw !== 'number') return;
    const t = String(raw).trim();
    if (!/^\d+$/.test(t)) return;
    const i = Number(t);
    if (i < 0 || i >= REASON_OPTS.length) return;
    this._applyReason(i);
  },

  /** 2026-12-30 方案2：「其他」常用事由胶囊点选回填，仍可继续编辑 */
  onReasonQuick(e) {
    const text = String(((e && e.currentTarget && e.currentTarget.dataset) || {}).text || '').slice(0, 30);
    if (!text) return;
    this.setData({ reasonNote: text });
  },

  /** 「其他」的手填说明（必填，最多 30 字） */
  onReasonNoteInput(e) {
    this.setData({ reasonNote: String((e.detail && e.detail.value) || '').slice(0, 30) });
  },

  /** 选图 → 直传云存储拿 fileID（二进制不经过云函数），暂存用于提交与预览 */
  onPickImage() {
    if (util.readonlyBlocked()) return;   // 只读预览（演示班 / 体验版）：不选图、不上传
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (r) => {
        const p = (r.tempFiles || [])[0] && (r.tempFiles || [])[0].tempFilePath;
        if (!p) return;
        wx.showLoading({ title: '上传假条…', mask: true });
        request.uploadFile('leave/' + Date.now() + '-' + Math.floor(Math.random() * 10000) + '.jpg', p)
          .then((fileId) => {
            this.setData({ imageFileId: fileId, imageThumb: p });
            wx.hideLoading();
            util.toast('假条已上传');
          })
          .catch((err) => { wx.hideLoading(); util.toast((err && err.errMsg) || '上传失败，请重试'); });
      }
    });
  },

  /** 预览假条：fileID 先换临时 URL（带缓存）再 previewImage */
  onPreviewImage(e) {
    const fileId = e.currentTarget.dataset.fid;
    if (!fileId) return;
    const cached = this.data._imgUrlCache[fileId];
    if (cached) { wx.previewImage({ urls: [cached], current: cached }); return; }
    wx.showLoading({ title: '加载图片…', mask: true });
    request.getTempFileURL([fileId])
      .then((map) => {
        wx.hideLoading();
        const url = (map || {})[fileId] || '';
        if (!url) { util.toast('图片加载失败'); return; }
        this.setData({ _imgUrlCache: Object.assign({}, this.data._imgUrlCache, map || {}) });
        wx.previewImage({ urls: [url], current: url });
      })
      .catch(() => { wx.hideLoading(); util.toast('图片加载失败'); });
  },

  /** 2026-12-01 方案3：上传后就地放大核对——直接用本地临时路径，不再绕云存储换 URL */
  onPreviewLocalImage() {
    const p = this.data.imageThumb;
    if (!p) return;
    wx.previewImage({ urls: [p], current: p });
  },

  _resetForm() {
    const today = ymd(new Date());
    this.setData({
      startDate: today, endDate: today, quickKey: 'today',
      leavePeriods: [], periodAllOn: true, periodAmOn: false, periodPmOn: false, periodEveOn: false,
      leavePeriodHint: '全天请假（区间内每天所有时段都算请假）。',
      reasonIndex: 3, reasonText: '其他', reasonIsOther: true, reasonNote: '',
      imageFileId: '', imageThumb: '',
      conflictInfo: { count: 0, dutyCount: 0, speechCount: 0, items: [], summary: '' }
    }, () => this._loadConflicts());
  },

  onSubmitApply() {
    if (util.readonlyBlocked()) return;   // 只读预览（演示班 / 体验版）：不真正提交
    if (this.data.submitting) return;
    const { startDate, endDate, leavePeriods, imageFileId, reasonNote } = this.data;
    if (!startDate || !endDate) { util.toast('请选择请假日期'); return; }
    if (endDate < startDate) { util.toast('结束日期不能早于开始日期'); return; }
    // 假条必传（2026-11-03 需求②）：没有图不许提交，省得班长审批时无凭证
    if (!imageFileId) { util.toast('请先上传假条照片'); return; }
    const reason = REASON_OPTS[this.data.reasonIndex] ? REASON_OPTS[this.data.reasonIndex].key : 'OTHER';
    const periods = leavePeriods || [];
    const note = reason === 'OTHER' ? String(reasonNote || '').trim() : '';
    // 事由「其他」必须手填说明：前端拦一次，后端 leaveApply 再拦一次
    if (reason === 'OTHER' && !note) { util.toast('请填写事由说明'); return; }
    this.setData({ submitting: true });
    api.leaveApply({ startDate, endDate, periods, reason, reasonNote: note, fileId: imageFileId }, { toast: false })
      .then((r) => {
        this.setData({ submitting: false });
        util.toast((r && r.existed) ? '该区间已申请过' : '已提交，等待审批');
        this._resetForm();
        this._loadMy();
      })
      .catch((err) => {
        this.setData({ submitting: false });
        util.toast((err && err.errMsg) || '提交失败，请重试');
      });
  },

  /* ---------------- 我的申请：左滑删除（2026-12-02，与通知页同款手势） ----------------
   * 卡片本体 translateX 露出后方删除区；APPROVED 不参与（后端也拒删）。
   * 删除是物理删除且连带删假条图 ⇒ 必须二次确认（util.confirmStrict）。 */
  onSwipeStart(e) {
    const t = e.touches[0];
    const id = Number(e.currentTarget.dataset.id);
    const index = Number(e.currentTarget.dataset.index);
    // 2026-12-25 方案2：筛选态下按 myShown 索引定位，绝不串行到 myList 真源（M1/M5）
    const item = (this.data.myShown || [])[index];
    if (!item || item.status === 'APPROVED') return;
    // 先收起其它已展开的卡片
    if (this._openId && this._openId !== id) {
      const i = (this.data.myShown || []).findIndex(x => x.leaveId === this._openId);
      if (i >= 0) this.setData({ ['myShown[' + i + '].offset']: 0, ['myShown[' + i + '].swiping']: false });
      this._openId = null;
    }
    this._swipe = {
      id, index,
      startX: t.clientX,
      startY: t.clientY,
      startOffset: (item && item.offset) || 0
    };
    this.setData({ ['myShown[' + index + '].swiping']: true });
  },

  onSwipeMove(e) {
    if (!this._swipe) return;
    const t = e.touches[0];
    const dx = t.clientX - this._swipe.startX;
    const dy = t.clientY - this._swipe.startY;
    // 纵向为主时交给页面滚动；只有横向才移动卡片
    if (Math.abs(dx) < Math.abs(dy)) return;
    let offset = this._swipe.startOffset + dx;
    if (offset > 0) offset = 0;
    if (offset < -LV_BTN_WIDTH) offset = -LV_BTN_WIDTH;
    this.setData({ ['myShown[' + this._swipe.index + '].offset']: offset });
  },

  onSwipeEnd() {
    if (!this._swipe) return;
    const s = this._swipe;
    this._swipe = null;
    const item = (this.data.myShown || [])[s.index];
    const offset = (item && item.offset) || 0;
    let target = 0;
    if (offset <= -LV_BTN_WIDTH / 2) {
      target = -LV_BTN_WIDTH;
      this._openId = s.id;
    } else {
      target = 0;
      if (this._openId === s.id) this._openId = null;
    }
    this.setData({
      ['myShown[' + s.index + '].swiping']: false,
      ['myShown[' + s.index + '].offset']: target
    });
  },

  onSwipeDelete(e) {
    if (util.readonlyBlocked()) return;   // 只读预览（演示班/体验版）：不弹确认、不删除
    const id = Number(e.currentTarget.dataset.id);
    if (!id || this._deleting) return;
    util.confirmStrict('删除这条请假申请？假条照片会一并删除，不可恢复。', '删除申请')
      .then((act) => {
        if (act !== 'confirm' || this._deleting) return;
        this._deleting = true;
        api.leaveMyDelete({ leaveId: id }, { toast: false })
          .then(() => {
            this._deleting = false;
            this._openId = null;
            util.toast('已删除');
            this._loadMy();
          })
          .catch((err) => {
            this._deleting = false;
            util.toast((err && err.errMsg) || '删除失败，请重试');
          });
      });
  },

  /* ---------------- 我的申请：撤回（仅 PENDING） ---------------- */
  onWithdraw(e) {
    if (util.readonlyBlocked()) return;   // 只读预览（演示班 / 体验版）：不弹确认、不撤回
    const id = Number(e.currentTarget.dataset.id);
    if (!id) return;
    util.confirmStrict('撤回这条请假申请？撤回后需重新提交。', '撤回申请')
      .then((act) => {
        if (act !== 'confirm') return;
        if (this.data.busyId) return;
        this.setData({ busyId: id });
        api.leaveMyCancel({ leaveId: id }, { toast: false })
          .then(() => { this.setData({ busyId: 0 }); util.toast('已撤回'); this._loadMy(); })
          .catch((err) => { this.setData({ busyId: 0 }); util.toast((err && err.errMsg) || '撤回失败'); });
      });
  },

  /* ---------------- 我的申请：驳回/撤回记录一键修改重提（2026-12-13 方案3） ---------------- */
  onRefill(e) {
    if (util.readonlyBlocked()) return;   // 只读预览（演示班 / 体验版）：不回填、不改表单
    const id = Number((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || 0);
    const item = (this.data.myList || []).filter((x) => Number(x.leaveId) === id)[0];
    if (!item || (item.status !== 'REJECTED' && item.status !== 'CANCELLED')) return;
    const today = ymd(new Date());
    const startDate = item.startDate || today;
    const endDate = item.endDate || startDate;
    // 老事由枚举（COURSE/INTERN 等换班口径）不崩溃：兜底 OTHER 并保留原说明
    let idx = REASON_OPTS.map((r) => r.key).indexOf(item.reason);
    if (idx < 0) idx = REASON_OPTS.map((r) => r.key).indexOf('OTHER');
    const opt = REASON_OPTS[idx] || REASON_OPTS[REASON_OPTS.length - 1];
    const isOther = opt.key === 'OTHER';
    this._setLeavePeriods(parsePeriodsFront(item.periods));
    this.setData({
      startDate, endDate,
      reasonIndex: idx, reasonText: opt.text, reasonIsOther: isOther,
      reasonNote: isOther ? String(item.reasonNote || '').slice(0, 30) : '',
      // 刻意不复用旧假条照片：错图/旧图合规风险，强制重新上传
      imageFileId: '', imageThumb: ''
    }, () => {
      this._syncQuickHighlight();
      this._loadConflicts();
      wx.pageScrollTo({ scrollTop: 0, duration: 300 });
      util.toast('已回填，假条需重新上传');
    });
  },

  /* ---------------- 审批：通过 / 驳回（仅审批人） ---------------- */
  onApprove(e) { if (util.readonlyBlocked()) return; this._doApprove(Number(e.currentTarget.dataset.id), true); },

  onReject(e) {
    if (util.readonlyBlocked()) return;   // 只读预览（演示班 / 体验版）：不弹确认、不驳回
    const id = Number(e.currentTarget.dataset.id);
    if (!id || this.data.busyId) return;
    // 2026-12-01 方案3：站内弹层替代原生 showModal（深色白板割裂、且填不了理由）
    this.setData({ rejectLeaveId: id, rejectSheetShow: true, rejectQuick: '', rejectReason: '' });
  },

  onRejectSheetClose() {
    this.setData({ rejectSheetShow: false, rejectLeaveId: 0, rejectQuick: '', rejectReason: '' });
  },

  onRejectQuick(e) {
    const text = e.currentTarget.dataset.text || '';
    const next = this.data.rejectQuick === text ? '' : text;   // 再点一次取消选择
    this.setData({ rejectQuick: next, rejectReason: next });   // 芯片与手填共用同一理由来源
  },

  onRejectReasonInput(e) {
    this.setData({
      rejectReason: String((e.detail && e.detail.value) || '').slice(0, 30),
      rejectQuick: ''
    });
  },

  onRejectConfirm() {
    const id = this.data.rejectLeaveId;
    if (!id || this.data.busyId) return;
    const reason = String(this.data.rejectReason || '').trim().slice(0, 30);
    this.setData({ rejectSheetShow: false, rejectLeaveId: 0 });
    this._doApprove(id, false, reason);
  },

  _doApprove(id, agree, rejectReason) {
    if (!id || this.data.busyId) return;
    this.setData({ busyId: id });
    api.leaveApprove({ leaveId: id, agree, rejectReason: rejectReason || '' }, { toast: false })
      .then((r) => {
        // 先即时移除卡片，再拉新对账：请求已成功（含后端返回 already）就不能让旧卡片留在屏幕上；
        // 对账失败时列表会在下次 onShow 重拉，不会误显示成「还没处理」。
        const nextPending = (this.data.pendingList || []).filter((x) => Number(x.leaveId) !== id);
        this.setData({ busyId: 0, pendingList: nextPending, pendingCount: nextPending.length });
        this._refreshPendingView();
        this._syncSegText(nextPending.length);
        util.toast(agree ? '已通过' : '已驳回');
        this._loadPending();
        // 2026-12-07 方案三：审批成功后立刻拉新已处理列表，切到「已处理」不会看到陈旧缓存
        this._loadReviewed();
        // 审批后申请人状态变化在本页不可见，无需动 myList；通知会推给申请人
        // r.already（并发下另一审批人已处理）同样视为成功：卡片已移除、状态由后端裁定。
      })
      .catch((err) => {
        this.setData({ busyId: 0 });
        util.toast((err && err.errMsg) || '操作失败');
      });
  },

  noop() {}
});
