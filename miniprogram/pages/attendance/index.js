/**
 * 课堂考勤（2026-12-03 飞书新需求）
 * ============================================================
 * 从「成员与分组 → 考勤」进入。一屏完成：选日期 → 选课次 → 看名单卡片 →
 * 点卡片标「旷课 / 迟到（分钟）」→ 保存。请假不落本页，由 leaveBoard 现算带出
 * （单一真源，撤销后自动消失）；本页只写 adjust.attendanceList/Save 的
 * NORMAL / LATE / ABSENT 三种状态。
 *
 * ⚠️ WXML 里不能调函数：卡片状态、请假类型角标、课次文案全部在 JS 里算好再 setData。
 * ⚠️ 状态筛选只是展示层；保存覆盖「当前课次适用组」的全部在册成员，
 *    不让筛选漏掉没显示的人（否则 A 组课保存会把 B 组记录清成正常）。
 * ⚠️ 1.0.9.24：课次分组筛选与成员分组筛选默认都跟随当前账号所在组（A/B），
 *    无 A/B 分组的账号（辅导员/未分组）默认全体。
 * ⚠️ 1.0.9.25 修复：课次列表改走 course.listWeek 真源（后端已应用周次规则 / 调课 / 放假，
 *    每条带 classDate），按所选日期的 classDate 过滤「当天真正生效的课」。
 *    1.0.9.24 误用 allSessions 原始 day（只比星期几），把奇数周/第13周的课、前4周才有的
 *    全班课都列进本周 ⇒ 用户实锤。7 门课里 3 门是错误项。
 */
const api = require('../../utils/api');
const util = require('../../utils/util');
const theme = require('../../utils/theme');

const LEAVE_TYPE = { PUBLIC: '公假', SICK: '病假', PERSONAL: '事假', OTHER: '其他' };
const FILTERS = [
  { key: 'ALL', text: '全体' },
  { key: 'A', text: 'A 组' },
  { key: 'B', text: 'B 组' }
];
const STATUS_OPTS = [
  { key: 'NORMAL', text: '正常', hint: '清除异常标记' },
  { key: 'ABSENT', text: '旷课', hint: '记为缺勤 / 旷课' },
  { key: 'LATE', text: '迟到', hint: '可填迟到分钟数' }
];
const LATE_PRESETS = [1, 2, 3, 5, 10, 15];
// 与 pages/home/index.js 的 PERIOD_BIG_TEXT 同口径（课堂情况模板的真源），
// 这里只做课次选择器文案，不改其语义。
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
    statusBarHeight: 20,
    classId: 0,
    navTitle: '课堂考勤',
    canEdit: false,
    // 名单档位：与成员页同口径——超管 / 辅导员走 manage（含学号全量），班委走 read
    canManage: false,
    // 当前账号所在分组（A/B；辅导员 X 或未分组为 ''）—— 两个筛选的默认值真源
    myGroup: '',
    // 日期 / 课次
    date: '',
    weekdayText: '',
    sessionsRaw: [],
    sessions: [],
    sessionIndex: 0,
    sessionLabel: '',
    sessionScope: '',
    // 课次分组筛选（展示层，决定显示哪些课次）
    sessionFilter: 'ALL',
    // 成员分组筛选
    filter: 'ALL',
    filters: FILTERS,
    members: [],
    viewMembers: [],
    scopeCount: 0,
    loading: true,
    // 请假 / 考勤
    leaveMap: {},
    attMap: {},
    // 点名面板
    sheetShow: false,
    actId: 0,
    actName: '',
    actStatus: 'NORMAL',
    actLateMinutes: 5,
    actLateCustom: '',
    actLeaveText: '',
    statusOpts: STATUS_OPTS,
    latePresets: LATE_PRESETS,
    saving: false
  },

  onLoad(options) {
    theme.mount(this);
    const app = getApp();
    const o = options || {};
    const classId = Number(o.classId) || 0;
    const name = o.name ? decodeURIComponent(o.name) : '';
    const canLeave = !!(app && app.canLeave && app.canLeave());
    const canRosterEdit = !!(app && app.canRosterEdit && app.canRosterEdit());
    const canEdit = canLeave || canRosterEdit;
    const p = (app && app.globalData && app.globalData.profile) || null;
    const canManage = !!(app && app.isSuper && app.isSuper()) || !!(p && p.groupTag === 'X');
    const g = (p && p.groupTag === 'A') || (p && p.groupTag === 'B') ? p.groupTag : '';
    this.setData({
      statusBarHeight: (app.globalData && app.globalData.statusBarHeight) || 20,
      classId,
      canEdit,
      canManage,
      myGroup: g,
      sessionFilter: g || 'ALL',
      filter: g || 'ALL',
      date: util.todayStr(),
      navTitle: name ? (name + ' · 考勤') : '课堂考勤'
    });
    if (!canEdit) {
      util.toast('你没有考勤权限');
      // 门禁沙盒的 wx 桩未必实现 navigateBack；真机一定有
      setTimeout(() => { if (typeof wx.navigateBack === 'function') wx.navigateBack(); }, 900);
      return;
    }
    // 登录晚于 onLoad：就绪后补一次身份，避免冷启动首屏被误判无权限。
    // 同时课次改走 listWeek 依赖 config.termStart 算周次，冷启动时 config 也晚于 onLoad，
    // 所以身份就绪后必须重拉一次课次（否则首屏课次恒空）。
    if (app && app.globalData && !app.globalData.authChecked) {
      app.ready().then(() => {
        this._loadSessions();
        const l = !!(app.canLeave && app.canLeave());
        const r = !!(app.canRosterEdit && app.canRosterEdit());
        const p2 = (app.globalData && app.globalData.profile) || null;
        const m2 = !!(app.isSuper && app.isSuper()) || !!(p2 && p2.groupTag === 'X');
        const g2 = (p2 && (p2.groupTag === 'A' || p2.groupTag === 'B')) ? p2.groupTag : '';
        const needGroup = g2 !== this.data.myGroup;
        // 只有本账号分组真的变了才重算筛选，避免重复请求覆盖用户手动选择
        const patch = needGroup
          ? { canManage: m2, myGroup: g2, sessionFilter: g2 || 'ALL', filter: g2 || 'ALL' }
          : { canManage: m2 };
        if ((l || r) && !this.data.canEdit) {
          this.setData(Object.assign({ canEdit: true }, patch), () => {
            if (needGroup) this._applySessions(); else this._loadAll();
          });
        } else if (m2 !== this.data.canManage || needGroup) {
          this.setData(patch, () => {
            if (needGroup) this._applySessions(); else this._loadMembers();
          });
        }
      }).catch(() => {});
    }
    this._loadAll();
  },

  onShow() {
    if (getApp().track) getApp().track.pageView('attendance');
  },

  onUnload() {
    theme.unmount(this);
  },

  _payload(extra) {
    return Object.assign({ classId: this.data.classId }, extra || {});
  },

  _loadAll() {
    this._loadSessions();
    this._loadMembers();
    this._loadLeave();
    // 考勤由 _applySessions 在课次确定后统一拉取，避免与空 sessionId 并发
  },

  /**
   * 日期 → 第几周（与后端 week.getWeek / 课程表页 tt.weekOfDate 同口径）。
   * 真源 = app.globalData.config.termStart（与首页 / 课表同源），不用本地种子常量，
   * 避免切班 / 换学期后周次算错。config 晚于 onLoad 就绪时用本地兜底重算。
   */
  _weekOf(date) {
    const cfg = (getApp().globalData && getApp().globalData.config) || {};
    const base = util.parseDate(cfg.termStart || '');
    const d = util.parseDate(date);
    if (!base || !d) return 0;
    const diff = Math.round((d.getTime() - base.getTime()) / 86400000);
    return diff < 0 ? 0 : (Math.floor(diff / 7) + 1);
  },

  /**
   * 课次列表（真源 = course.listWeek：后端已应用周次规则 / 临时调课 / 法定放假 / 按天调课，
   * 每条带 classDate = 该课次本周的实际日期）。
   * 🔴 1.0.9.25 修复：上轮误用 allSessions 原始 day（只比星期几），把「奇数周 / 第13周的
   *    习近平课」「前4周的全班语文」都列进了 12-03 第12周 ⇒ 用户实锤。改走 listWeek 真源。
   */
  _loadSessions() {
    const wk = this._weekOf(this.data.date);
    if (!wk) {
      this.setData({ sessionsRaw: [], sessions: [], sessionLabel: '', sessionScope: '' }, () => this._decorate());
      return;
    }
    api.courseListWeek(this._payload({ week: wk }), { toast: false })
      .then((r) => {
        // 保洁课次（打扫410 / 大扫除）不在课表/考勤点名范围，口径与 data/timetable.js 的
        // CLEAN_NAME_RE 一致（listWeek 未 SELECT s.kind，只能按名字过滤，与课程表页同源）。
        const CLEAN_NAME = /打扫|大扫除/;
        const list = ((r && r.list) || [])
          .filter((s) => !CLEAN_NAME.test(s.name || ''))
          .map((s) => ({
            id: Number(s.sessionId) || 0,
            classDate: String(s.classDate || '').slice(0, 10),
            label: periodText(s.period) + ' · ' + (s.name || '未命名课程'),
            scope: s.groupScope === 'A' || s.groupScope === 'B' ? s.groupScope : '',
            scopeText: s.groupScope === 'A' ? 'A 组' : (s.groupScope === 'B' ? 'B 组' : '全班')
          }));
        this.setData({ sessionsRaw: list }, () => this._applySessions());
      })
      .catch(() => this.setData({ sessionsRaw: [], sessions: [], sessionLabel: '', sessionScope: '' }, () => this._decorate()));
  },

  /**
   * 把真源课次按「所选日期实际生效 + 课次分组筛选」收敛成当天可点名的课次。
   * · classDate === 所选日期：周次规则 / 调课 / 放假已由后端落进 classDate，这里只比实际日期；
   * · 分组筛选变 → 只留该组课 + 全班课，无分组账号选 ALL 时看到当天全部课；
   * · 当前选中的课次若被筛掉，落到第一条，并重新拉该课次考勤；
   * · 成员筛选按课次适用组联动：分组课锁该组，全班课回到本账号分组。
   */
  _applySessions() {
    const date = this.data.date;
    const sf = this.data.sessionFilter || 'ALL';
    const raw = this.data.sessionsRaw || [];
    const list = raw.filter((s) => {
      if (!s.classDate || s.classDate !== date) return false;
      if (sf === 'ALL') return true;
      return !s.scope || s.scope === sf;
    });
    const curId = (this.data.sessions[this.data.sessionIndex] || {}).id;
    let idx = -1;
    for (let i = 0; i < list.length; i++) { if (list[i].id === curId) { idx = i; break; } }
    if (idx < 0) idx = 0;
    const cur = list[idx] || null;
    this.setData({
      sessions: list,
      sessionIndex: idx,
      // 星期文案从所选日期现算，不依赖已移除的 dow 变量（1.0.9.25 曾漏改此处 ⇒ 抛
      // ReferenceError 令 _applySessions 整体失败、课次恒空；1.0.9.26 修复）。
      weekdayText: util.weekdayShort(util.weekdayOfNum(date)),
      sessionLabel: cur ? cur.label : '',
      sessionScope: cur ? cur.scope : '',
      filter: cur && cur.scope ? cur.scope : (this.data.myGroup || 'ALL')
    }, () => {
      this._decorate();
      this._loadAttendance();
    });
  },

  _loadMembers() {
    // 🔴 名单档位必须与成员页同源：班委(非超管/辅导员)只有 public:'read' 权限，
    //    这里若写死 manage 会被 member.list 的 requireAdmin 拒掉 ⇒ 考勤名单恒空（静默失败）。
    api.memberList(this._payload({ public: this.data.canManage ? 'manage' : 'read' }), { toast: false })
      .then((list) => {
        const rows = (list || [])
          .filter((x) => x.status !== 'DISABLED' && x.groupTag !== 'X')
          .map((x) => Object.assign({}, x, {
            seq: (x.seq !== undefined && x.seq !== null) ? Number(x.seq) : util.seqOf(x.studentNo)
          }))
          .sort((a, b) => a.seq - b.seq);
        this.setData({ members: rows, loading: false }, () => this._decorate());
      })
      .catch(() => this.setData({ members: [], loading: false }, () => this._decorate()));
  },

  /** 今日生效请假（按所选日期，leaveBoard 原生支持 date 参数） */
  _loadLeave() {
    api.leaveBoard(this._payload({ date: this.data.date }), { toast: false })
      .then((r) => {
        const map = {};
        ((r && r.list) || []).forEach((x) => {
          const id = Number(x.memberId) || 0;
          if (!id) return;
          const k = String(x.reason || '');
          map[id] = { reason: k, text: LEAVE_TYPE[k] || LEAVE_TYPE.OTHER };
        });
        this.setData({ leaveMap: map }, () => this._decorate());
      })
      .catch(() => {});
  },

  _loadAttendance() {
    const s = this.data.sessions[this.data.sessionIndex] || null;
    const sessionId = s ? s.id : 0;
    api.attendanceList(this._payload({ date: this.data.date, sessionId }), { toast: false })
      .then((r) => {
        const map = {};
        ((r && r.list) || []).forEach((x) => {
          const id = Number(x.memberId) || 0;
          if (!id) return;
          map[id] = {
            status: x.status || 'NORMAL',
            lateMinutes: Math.max(0, Number(x.lateMinutes) || 0)
          };
        });
        this.setData({ attMap: map }, () => this._decorate());
      })
      .catch(() => {});
  },

  /** 派生卡片展示数据：WXML 只读现成字段，不调函数 */
  _decorate() {
    const all = this.data.members || [];
    const scope = this.data.sessionScope || '';
    const filter = this.data.filter || 'ALL';
    const att = this.data.attMap || {};
    const lv = this.data.leaveMap || {};
    const mk = (m) => {
      const a = att[m.id];
      const l = lv[m.id];
      let cardStatus = 'normal';
      let tag = '';
      if (a && a.status === 'ABSENT') {
        cardStatus = 'absent'; tag = '旷课';
      } else if (a && a.status === 'LATE') {
        cardStatus = 'late'; tag = '迟到 ' + a.lateMinutes + ' 分';
      } else if (l) {
        cardStatus = 'leave'; tag = l.text;
      }
      return Object.assign({}, m, {
        noText: pad2(m.seq),
        cardStatus,
        // 整串类名在 JS 算好：WXML 写 `st-{{cardStatus}}` 会被静态门禁当成未定义的 `st-`
        cardClass: 'at-card st-' + cardStatus,
        tag,
        // 请假与考勤并存时以请假为主标签，避免一人两段重复扣减
        hasLeave: !!l
      });
    };
    const scoped = all.filter((m) => !scope || m.groupTag === scope);
    const view = scoped.filter((m) => filter === 'ALL' || m.groupTag === filter).map(mk);
    this.setData({ viewMembers: view, scopeCount: scoped.length });
  },

  /* ---------------- 交互 ---------------- */

  onDateChange(e) {
    const d = String((e.detail && e.detail.value) || '');
    if (!d || d === this.data.date) return;
    const weekChanged = this._weekOf(d) !== this._weekOf(this.data.date);
    this.setData({ date: d, sheetShow: false }, () => {
      this._loadLeave();
      // 跨周则重拉该周真源课次；同周内换日只需按 classDate 重筛（全在 sessionsRaw 内）
      if (weekChanged) this._loadSessions();
      else this._applySessions();
    });
  },

  /** 课次分组筛选：只改展示层，保存仍覆盖当前课次适用组全部成员 */
  onSessionFilterChange(e) {
    const key = (e.detail && e.detail.key) || 'ALL';
    if (key === this.data.sessionFilter) return;
    this.setData({ sessionFilter: key, sheetShow: false }, () => this._applySessions());
  },

  onFilterChange(e) {
    const key = (e.detail && e.detail.key) || 'ALL';
    if (key === this.data.filter) return;
    this.setData({ filter: key, sheetShow: false }, () => this._decorate());
  },

  onSessionTap(e) {
    const i = Number(e.currentTarget.dataset.i);
    if (!Number.isFinite(i) || i === this.data.sessionIndex) return;
    const s = this.data.sessions[i] || null;
    this.setData({
      sessionIndex: i,
      sessionLabel: s ? s.label : '',
      sessionScope: s ? s.scope : '',
      // 分组课锁该组；全班课回到本账号分组（而非上一次任意选择）
      filter: s && s.scope ? s.scope : (this.data.myGroup || 'ALL'),
      sheetShow: false
    }, () => {
      this._loadAttendance();
    });
  },

  onMemberTap(e) {
    if (!this.data.canEdit) { util.toast('你没有考勤权限'); return; }
    const s = this.data.sessions[this.data.sessionIndex] || null;
    if (!s || !s.id) { util.toast('请先选择课次'); return; }
    const id = Number(e.currentTarget.dataset.id) || 0;
    const m = (this.data.members || []).filter((x) => x.id === id)[0];
    if (!m) return;
    const a = this.data.attMap[id];
    const l = this.data.leaveMap[id];
    this.setData({
      sheetShow: true,
      actId: id,
      actName: m.name,
      actStatus: (a && a.status) || 'NORMAL',
      actLateMinutes: (a && a.status === 'LATE' && a.lateMinutes) ? a.lateMinutes : 5,
      actLateCustom: '',
      actLeaveText: l ? (l.text + ' · 该成员当日请假，无需记旷课') : ''
    });
  },

  onStatusTap(e) {
    const key = e.currentTarget.dataset.k || 'NORMAL';
    this.setData({ actStatus: key });
  },

  onLatePreset(e) {
    const n = Number(e.currentTarget.dataset.n) || 5;
    this.setData({ actLateMinutes: n, actLateCustom: '' });
  },

  onLateInput(e) {
    const v = String((e.detail && e.detail.value) || '').replace(/\D/g, '').slice(0, 3);
    this.setData({ actLateCustom: v });
  },

  onSheetClose() {
    this.setData({ sheetShow: false });
  },

  /** 只改本机内存，点「保存考勤」才落库 —— 连续点名不产生多次请求 */
  onActSave() {
    const id = this.data.actId;
    if (!id) return;
    const status = this.data.actStatus;
    let minutes = Number(this.data.actLateCustom) || this.data.actLateMinutes;
    if (status === 'LATE') minutes = Math.min(120, Math.max(1, minutes));
    else minutes = 0;
    const map = Object.assign({}, this.data.attMap);
    map[id] = { status, lateMinutes: minutes };
    this.setData({ attMap: map, sheetShow: false }, () => this._decorate());
  },

  /** 保存当前课次适用组的全部在册成员（含未标记者=NORMAL），后端按主键 upsert */
  onSaveAll() {
    if (!this.data.canEdit) { util.toast('你没有考勤权限'); return; }
    const s = this.data.sessions[this.data.sessionIndex] || null;
    if (!s || !s.id) { util.toast('请先选择课次'); return; }
    if (this.data.saving) return;
    const scope = this.data.sessionScope || '';
    const scoped = (this.data.members || []).filter((m) => !scope || m.groupTag === scope);
    if (!scoped.length) { util.toast('本班还没有可点名的成员'); return; }
    const att = this.data.attMap || {};
    const records = scoped.map((m) => {
      const a = att[m.id];
      const st = (a && a.status) || 'NORMAL';
      return {
        memberId: m.id,
        status: st,
        lateMinutes: st === 'LATE' ? Math.max(1, Number(a.lateMinutes) || 1) : 0
      };
    });
    this.setData({ saving: true });
    api.attendanceSave(this._payload({ date: this.data.date, sessionId: s.id, records }), { toast: false })
      .then(() => {
        this.setData({ saving: false });
        util.toast('考勤已保存');
        this._loadAttendance();
      })
      .catch((err) => {
        this.setData({ saving: false });
        util.toast((err && err.errMsg) || '保存失败，请重试');
      });
  },

  onBack() {
    wx.navigateBack();
  }
});
