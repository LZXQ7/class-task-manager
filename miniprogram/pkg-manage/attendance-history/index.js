/**
 * 历史考勤（只读 · 2026-12-03 飞书新需求）
 * ============================================================
 * 从「课堂考勤 → 历史考勤」进入。独立页面，不放进点名页的 bottom-sheet ——
 * 点名页已有一个 sheetShow，两个弹层共用同一开关会静默打架（M3）。
 *
 * 数据源（全部只读）：adjust.attendanceHistory 按 (课次, 上课日) 汇总已点名记录，
 * adjust.attendanceHistoryDetail 查某场成员明细；请假以 leave_request 为权威带出，
 * 撤销后自动消失。筛选态只活在本页 data，不落本地（切号不残留，M5）。
 */
const api = require('../../utils/api');
const util = require('../../utils/util');
const theme = require('../../utils/theme');
// 2026-12-10：搜索与文案均为单一真源纯函数，展示层派生、零网络、零缓存
const memberSearch = require('../../utils/member-search');
const historyCopy = require('../utils/attendance-history-copy');

const FILTERS = [
  { key: 'ALL', text: '全体' },
  { key: 'A', text: 'A 组' },
  { key: 'B', text: 'B 组' }
];
const STATUS_TEXT = { NORMAL: '正常', LATE: '迟到', ABSENT: '旷课', LEAVE: '请假' };
const LEAVE_TYPE = { PUBLIC: '公假', SICK: '病假', PERSONAL: '事假', OTHER: '其他' };
const PERIOD_BIG = ['', '上午第一大节', '上午第二大节', '下午第一大节', '下午第二大节', '晚上第一大节'];

function periodText(p) {
  const n = Number(p) || 0;
  return PERIOD_BIG[n] || ('第' + n + '大节');
}
function pad2(n) {
  const s = String(Number(n) || 0);
  return s.length >= 2 ? s : ('0' + s);
}

Page({
  data: {
    tClass: theme.rootClass(),
    classId: 0,
    className: '',
    navTitle: '历史考勤',
    // 分组筛选（只读展示层，与点名页同口径）
    groupFilter: 'ALL',
    filters: FILTERS,
    // 日期区间（默认近 60 天，避免一进来就拉全表）
    dateFrom: '',
    dateTo: '',
    // 课次下拉（0 = 全部课次）
    sessionOpts: ['全部课次'],
    sessionIds: [0],
    sessionIdx: 0,
    // 2026-12-04 方案二：双视图 + 快捷时段（筛选态只活页内 data，不落本地，M5）
    viewMode: 'session',        // session = 按课次；member = 按成员
    viewModes: [
      { key: 'session', text: '按课次' },
      { key: 'member', text: '按成员' }
    ],
    quickRanges: [
      { k: 'week', t: '本周' },
      { k: 'month', t: '本月' },
      { k: 'term', t: '本学期' }
    ],
    quickRange: 'custom',       // week / month / term / custom（自定义起止日期时无胶囊高亮）
    memberList: [],
    memberStat: { absent: 0, late: 0, lateMinutes: 0, leave: 0 },
    // 2026-12-10：搜索 / 仅看异常只派生展示数组，绝不改 memberList 与 memberStat（M5）
    searchKey: '',
    onlyAnomaly: false,
    viewMemberList: [],
    /** 2026-12-25 方案3：按成员 5 维排序（只重排派生 viewMemberList，不改 memberList 与 memberStat） */
    memberSort: 'anomaly',
    memberSortOpts: historyCopy.MEMBER_SORT_OPTS,
    expandedMemberId: 0,
    memberDetailLoading: false,
    memberDetailTitle: '',
    memberDetailList: [],
    loading: true,
    list: [],
    stat: { normal: 0, leave: 0, late: 0, absent: 0 },
    /** 2026-12-25 方案3：按课次汇总与单场出勤率（整数百分比，分母 0 兜底 0%） */
    phaseRate: 0,
    phaseRateText: '0%',
    /** 2026-12-30 方案1：按课次异常预警排序与课程横向汇总（只派生展示副本，不改 list/stat 真源） */
    onlyAnomalySession: false,
    sessionSort: 'time',
    sessionSortOpts: historyCopy.SESSION_SORT_OPTS,
    courseSummaryOn: false,
    viewSessionList: [],
    courseSummaryList: [],
    // 行内展开明细
    expandedKey: '',
    detailLoading: false,
    detailTitle: '',
    detailList: []
  },

  onLoad(options) {
    theme.mount(this);
    const o = options || {};
    const classId = Number(o.classId) || 0;
    const name = o.name ? decodeURIComponent(o.name) : '';
    const to = util.todayStr();
    const from = util.dateAddDays(to, -60);
    this.setData({
      classId,
      className: name,
      navTitle: name ? (name + ' · 历史考勤') : '历史考勤',
      dateFrom: from,
      dateTo: to
    });
    this._loadSessions();
    this._load();
  },

  onShow() {
    if (getApp().track) getApp().track.pageView('attendanceHistory');
  },

  onUnload() {
    theme.unmount(this);
  },

  _payload(extra) {
    return Object.assign({ classId: this.data.classId }, extra || {});
  },

  /** 2026-12-04 快捷区间：本学期起日与 app.globalData.config.termStart 同源，
   *  绝不硬编码日期；冷启动 config 晚到时提示稍后再点，不塞一个错误的起日。 */
  _rangeOf(kind) {
    const to = util.todayStr();
    if (kind === 'week') {
      return { from: util.dateAddDays(to, -(util.weekdayOfNum(to) - 1)), to };
    }
    if (kind === 'month') {
      return { from: String(to).slice(0, 7) + '-01', to };
    }
    if (kind === 'term') {
      const app = getApp();
      const cfg = (app && app.globalData && app.globalData.config) || {};
      const ts = String(cfg.termStart || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(ts)) {
        util.toast('学期信息还没加载，请稍后再试');
        return null;
      }
      return { from: ts, to };
    }
    return null;
  },

  /** 切筛选 / 切区间 / 切视角：展开态一律重置，并递增全部请求序号作废旧回包（M3/M5） */
  _resetExpand() {
    this._listSeq = (this._listSeq || 0) + 1;
    this._detailSeq = (this._detailSeq || 0) + 1;
    this._memberDetailSeq = (this._memberDetailSeq || 0) + 1;
    this.setData({
      expandedKey: '', detailList: [], expandedMemberId: 0, memberDetailList: [],
      searchKey: '', onlyAnomaly: false, viewMemberList: [], memberSort: 'anomaly',
      // 2026-12-30 方案1：切视角/分组/区间/课次同步复位按课次筛选排序与汇总态
      onlyAnomalySession: false, sessionSort: 'time', courseSummaryOn: false,
      viewSessionList: [], courseSummaryList: []
    });
  },

  _reload() {
    this._resetExpand();
    if (this.data.viewMode === 'member') this._loadMembers();
    else this._load();
  },

  /** 2026-12-30 方案1：按课次派生筛选排序列表与课程汇总排行，list/stat 真源一字不动 */
  _applySessionView() {
    const d = this.data;
    const viewSessionList = historyCopy.filterSortSessions(d.list || [], {
      onlyAnomaly: d.onlyAnomalySession, sortBy: d.sessionSort
    });
    const keep = d.expandedKey && viewSessionList.some((s) => s.key === d.expandedKey);
    if (!keep && d.expandedKey) this._detailSeq = (this._detailSeq || 0) + 1;
    this.setData(Object.assign({
      viewSessionList,
      courseSummaryList: historyCopy.aggregateByCourse(d.list || [])
    }, keep ? {} : { expandedKey: '', detailList: [] }));
  },

  /** 2026-12-10：搜索 + 仅看异常只派生 viewMemberList，原始数据与顶部汇总一律不动
   *  2026-12-25 方案3：叠加 5 维排序，同样只重排派生数组，不改 memberList / memberStat */
  _applyMemberView() {
    const found = memberSearch.displayMembers(this.data.memberList || [], this.data.searchKey);
    const view = this.data.onlyAnomaly ? found.filter((m) => Number(m.anomaly) > 0) : found;
    const viewMemberList = historyCopy.sortMembers(view, this.data.memberSort);
    // 2026-12-31 每日巡检缺陷2：与 _applySessionView 同源，筛掉已展开成员时递增 _memberDetailSeq
    // 并清空展开态，杜绝在途 attendanceMemberDetail 回包写脏数据、取消筛选后莫名自动展开（M1/M3/M5）
    const d = this.data;
    const keep = d.expandedMemberId
      && viewMemberList.some((m) => Number(m.memberId) === Number(d.expandedMemberId));
    if (!keep && d.expandedMemberId) this._memberDetailSeq = (this._memberDetailSeq || 0) + 1;
    this.setData(Object.assign(
      { viewMemberList },
      keep ? {} : { expandedMemberId: 0, memberDetailList: [], memberDetailLoading: false }
    ));
  },

  onViewModeChange(e) {
    const key = (e.detail && e.detail.key) || 'session';
    if (key === this.data.viewMode) return;
    this.setData({ viewMode: key }, () => this._reload());
  },

  onQuickRange(e) {
    const kind = e.currentTarget.dataset.k || '';
    const r = this._rangeOf(kind);
    if (!r) return;
    this.setData({ dateFrom: r.from, dateTo: r.to, quickRange: kind }, () => this._reload());
  },

  /** 课次选项：复用 course.allSessions 真源，失败时降级为「全部课次」不阻断历史查询 */
  _loadSessions() {
    api.courseAllSessions(this._payload({}), { toast: false })
      .then((r) => {
        const opts = ['全部课次'];
        const ids = [0];
        ((r && r.list) || []).filter((s) => s.kind !== 'CLEAN').forEach((s) => {
          opts.push((s.name || '未命名课程') + ' · ' + periodText(s.period));
          ids.push(Number(s.id) || 0);
        });
        this.setData({ sessionOpts: opts, sessionIds: ids });
      })
      .catch(() => {});
  },

  _load() {
    const seq = (this._listSeq = (this._listSeq || 0) + 1);
    this.setData({ loading: true, expandedKey: '', detailList: [] });
    const sid = this.data.sessionIds[this.data.sessionIdx] || 0;
    api.attendanceHistory(this._payload({
      dateFrom: this.data.dateFrom,
      dateTo: this.data.dateTo,
      group: this.data.groupFilter,
      sessionId: sid
    }), { toast: false })
      .then((r) => {
        if (seq !== this._listSeq) return;
        const list = ((r && r.list) || []).map((x) => Object.assign({}, x, {
          key: Number(x.sessionId) + '@' + x.classDate,
          dateText: util.md(x.classDate),
          periodText: periodText(x.period),
          scopeText: x.scope === 'A' ? 'A 组' : (x.scope === 'B' ? 'B 组' : '全班'),
          total: (Number(x.normal) || 0) + (Number(x.leave) || 0) + (Number(x.late) || 0) + (Number(x.absent) || 0),
          rate: historyCopy.attendanceRate(x),
          rateText: historyCopy.rateText(x)
        }));
        const stat = (r && r.stat) || { normal: 0, leave: 0, late: 0, absent: 0 };
        this.setData({
          loading: false, list, stat,
          phaseRate: historyCopy.attendanceRate(stat),
          phaseRateText: historyCopy.rateText(stat)
        }, () => this._applySessionView());
      })
      .catch(() => {
        if (seq !== this._listSeq) return;
        this.setData({
          loading: false, list: [], stat: { normal: 0, leave: 0, late: 0, absent: 0 },
          phaseRate: 0, phaseRateText: '0%'
        }, () => this._applySessionView());
      });
  },

  onGroupFilterChange(e) {
    const key = (e.detail && e.detail.key) || 'ALL';
    if (key === this.data.groupFilter) return;
    this.setData({ groupFilter: key }, () => this._reload());
  },

  onDateFromChange(e) {
    const d = String((e.detail && e.detail.value) || '');
    if (!d || d === this.data.dateFrom) return;
    this.setData({ dateFrom: d, quickRange: 'custom' }, () => this._reload());
  },

  onDateToChange(e) {
    const d = String((e.detail && e.detail.value) || '');
    if (!d || d === this.data.dateTo) return;
    this.setData({ dateTo: d, quickRange: 'custom' }, () => this._reload());
  },

  onSessionChange(e) {
    const idx = Number((e.detail && e.detail.value) || 0) || 0;
    if (idx === this.data.sessionIdx) return;
    this.setData({ sessionIdx: idx }, () => this._reload());
  },

  /** 点汇总卡：行内展开成员级异常明细；再点收起 */
  onRowTap(e) {
    const key = e.currentTarget.dataset.key || '';
    if (key === this.data.expandedKey) {
      this._detailSeq = (this._detailSeq || 0) + 1;
      this.setData({ expandedKey: '', detailList: [] });
      return;
    }
    const row = (this.data.list || []).filter((x) => x.key === key)[0];
    if (!row) return;
    const seq = (this._detailSeq = (this._detailSeq || 0) + 1);
    this.setData({
      expandedKey: key,
      detailLoading: true,
      detailList: [],
      detailTitle: row.dateText + ' · ' + row.periodText + ' · ' + (row.courseName || '未命名课程')
    });
    api.attendanceHistoryDetail(this._payload({
      date: row.classDate,
      sessionId: row.sessionId,
      group: this.data.groupFilter
    }), { toast: false })
      .then((r) => {
        if (seq !== this._detailSeq || key !== this.data.expandedKey) return;
        const list = ((r && r.list) || [])
          // 明细只显示请假/迟到/旷课。后端 attendanceHistoryDetail 已在 SQL 收口，
          // 前端再防御一层：兼容后端尚未部署的旧版（旧版会带 NORMAL），上传开发版即可真机验收。
          .filter((x) => x.status === 'LEAVE' || x.status === 'LATE' || x.status === 'ABSENT')
          .map((x) => Object.assign({}, x, {
            statusText: STATUS_TEXT[x.status] || '正常',
            // 完整小写类名在 JS 算好：WXML 写 `hs-d-tag {{status}}` 会被静态门禁判成未定义类，
            // 且后端枚举是大写 LEAVE/LATE/ABSENT，直接绑 class 会让 wxss 的 .leave/.late/.absent 全失效。
            // 按课次明细用 statusClass；下方「按成员」视图另用 statusKey，各自配对应 WXML。
            statusClass: 'hs-d-tag ' + String(x.status || '').toLowerCase(),
            noText: pad2(x.seq),
            reasonText: x.status === 'LEAVE' ? (LEAVE_TYPE[x.reason] || '请假') : '',
            // 迟到分钟选填：>0 才拼「X 分」，未填只由 statusText 显示「迟到」
            extraText: x.status === 'LATE' && Number(x.lateMinutes) > 0 ? ('迟到 ' + x.lateMinutes + ' 分') : ''
          }));
        this.setData({ detailLoading: false, detailList: list });
      })
      .catch(() => {
        if (seq !== this._detailSeq || key !== this.data.expandedKey) return;
        this.setData({ detailLoading: false, detailList: [] });
      });
  },

  /** 2026-12-04「按成员」：后端一次聚合下发，异常降序；请假与迟到/旷课分列不混加 */
  _loadMembers() {
    const seq = (this._listSeq = (this._listSeq || 0) + 1);
    this.setData({ loading: true, expandedMemberId: 0, memberDetailList: [] });
    api.attendanceMemberStats(this._payload({
      dateFrom: this.data.dateFrom,
      dateTo: this.data.dateTo,
      group: this.data.groupFilter
    }), { toast: false })
      .then((r) => {
        if (seq !== this._listSeq) return;
        const list = ((r && r.list) || []).map((x) => Object.assign({}, x, {
          noText: pad2(x.seq),
          groupText: x.groupTag || '—',
          anomalyText: Number(x.anomaly) || 0
        }));
        this.setData({
          loading: false,
          memberList: list,
          memberStat: (r && r.stat) || { absent: 0, late: 0, lateMinutes: 0, leave: 0 }
        }, () => this._applyMemberView());
      })
      .catch(() => {
        if (seq !== this._listSeq) return;
        this.setData({
          loading: false,
          memberList: [],
          memberStat: { absent: 0, late: 0, lateMinutes: 0, leave: 0 }
        }, () => this._applyMemberView());
      });
  },

  /** 点成员行：行内展开异常课次明细（只查一个人，不 N+1）；再点收起 */
  onMemberRowTap(e) {
    const id = Number(e.currentTarget.dataset.id) || 0;
    if (!id) return;
    if (id === this.data.expandedMemberId) {
      this._memberDetailSeq = (this._memberDetailSeq || 0) + 1;
      this.setData({ expandedMemberId: 0, memberDetailList: [] });
      return;
    }
    const row = (this.data.viewMemberList || []).filter((x) => x.memberId === id)[0] || {};
    const seq = (this._memberDetailSeq = (this._memberDetailSeq || 0) + 1);
    this.setData({
      expandedMemberId: id,
      memberDetailLoading: true,
      memberDetailList: [],
      memberDetailTitle: row.noText + ' ' + (row.name || '')
    });
    api.attendanceMemberDetail(this._payload({
      memberId: id,
      dateFrom: this.data.dateFrom,
      dateTo: this.data.dateTo
    }), { toast: false })
      .then((r) => {
        if (seq !== this._memberDetailSeq || id !== this.data.expandedMemberId) return;
        const list = ((r && r.list) || []).map((x, i) => Object.assign({}, x, {
          key: String(x.date) + ':' + String(x.status) + ':' + Number(x.period || 0) + ':' + i,
          statusKey: String(x.status || 'NORMAL').toLowerCase(),
          statusText: STATUS_TEXT[x.status] || '正常',
          dateText: util.md(x.date) + (x.endDate && x.endDate !== x.date ? ('~' + util.md(x.endDate)) : ''),
          periodText: Number(x.period) ? periodText(x.period) : '',
          reasonText: x.status === 'LEAVE' ? (LEAVE_TYPE[x.reason] || '请假') : '',
          extraText: x.status === 'LATE' && Number(x.lateMinutes) > 0 ? ('迟到 ' + x.lateMinutes + ' 分') : ''
        }));
        this.setData({ memberDetailLoading: false, memberDetailList: list });
      })
      .catch(() => {
        if (seq !== this._memberDetailSeq || id !== this.data.expandedMemberId) return;
        this.setData({ memberDetailLoading: false, memberDetailList: [] });
      });
  },

  /* ---- 2026-12-10 方案一：即时筛查 + 同源复制（纯展示层） ---- */
  onSearchInput(e) {
    const key = String((e && e.detail && e.detail.value) || '');
    if (key === this.data.searchKey) return;
    this.setData({ searchKey: key }, () => this._applyMemberView());
  },

  onSearchClear() {
    if (!this.data.searchKey) return;
    this.setData({ searchKey: '' }, () => this._applyMemberView());
  },

  onOnlyAnomalyTap() {
    this.setData({ onlyAnomaly: !this.data.onlyAnomaly }, () => this._applyMemberView());
  },

  /** 2026-12-25 方案3：5 维排序仅重排 viewMemberList，排序态不落 Storage */
  onMemberSort(e) {
    const key = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.sort) || 'anomaly');
    if (key === this.data.memberSort) return;
    this.setData({ memberSort: key }, () => this._applyMemberView());
  },

  /** 2026-12-25 方案3：复制此人异常明细（catchtap 阻断折叠，loading 态拦截，文案与屏幕同源） */
  onCopyMemberAnomaly(e) {
    const id = Number(((e && e.currentTarget && e.currentTarget.dataset) || {}).id) || 0;
    if (id !== this.data.expandedMemberId || this.data.memberDetailLoading) {
      util.toast('请先展开该成员的异常明细');
      return;
    }
    const row = (this.data.viewMemberList || []).filter((m) => Number(m.memberId) === id)[0];
    if (!row) return;
    this._copyText(historyCopy.memberAnomalyText({
      noText: row.noText,
      name: row.name,
      groupText: row.groupText,
      dateFrom: this.data.dateFrom,
      dateTo: this.data.dateTo,
      details: this.data.memberDetailList
    }));
  },

  _copyText(text) {
    if (!text) { util.toast('暂无可复制的内容'); return; }
    wx.setClipboardData({
      data: text,
      success: () => util.toast('已复制，可发到群里'),
      fail: () => util.toast('复制失败，请重试')
    });
  },

  onCopyPhaseSummary() {
    const d = this.data;
    const group = FILTERS.filter((f) => f.key === d.groupFilter)[0] || FILTERS[0];
    this._copyText(historyCopy.phaseSummaryText({
      className: d.className,
      viewMode: d.viewMode,
      dateFrom: d.dateFrom,
      dateTo: d.dateTo,
      groupText: group.text,
      stat: d.stat,
      memberStat: d.memberStat,
      members: d.viewMode === 'member' ? d.viewMemberList : d.memberList,
      rows: d.list
    }));
  },

  onCopySessionAnomaly(e) {
    const key = String(((e && e.currentTarget && e.currentTarget.dataset) || {}).key || '');
    if (this.data.expandedKey !== key || this.data.detailLoading) {
      util.toast('请先展开本节课的异常明细');
      return;
    }
    const row = (this.data.list || []).filter((x) => x.key === key)[0];
    if (!row) return;
    this._copyText(historyCopy.sessionAnomalyText({
      dateText: row.dateText,
      periodText: row.periodText,
      courseName: row.courseName,
      scopeText: row.scopeText,
      details: this.data.detailList
    }));
  },

  /* ---- 2026-12-30 方案1：按课次异常预警排序 + 课程横向汇总 ---- */
  onOnlyAnomalySessionTap() {
    this.setData({ onlyAnomalySession: !this.data.onlyAnomalySession }, () => this._applySessionView());
  },

  onSessionSort(e) {
    const key = String(((e && e.currentTarget && e.currentTarget.dataset) || {}).sort || 'time');
    if (key === this.data.sessionSort) return;
    this.setData({ sessionSort: key }, () => this._applySessionView());
  },

  onCourseSummaryToggle() {
    this.setData({ courseSummaryOn: !this.data.courseSummaryOn }, () => this._applySessionView());
  },

  /** 复制课程汇总（catchtap，0 条友好提示不写空串） */
  onCopyCourseSummary() {
    const d = this.data;
    if (!d.courseSummaryList || !d.courseSummaryList.length) {
      util.toast('暂无课程汇总可复制');
      return;
    }
    this._copyText(historyCopy.courseSummaryText({
      className: d.className,
      dateFrom: d.dateFrom,
      dateTo: d.dateTo,
      courses: d.courseSummaryList
    }));
  },

  onBack() {
    wx.navigateBack();
  }
});
