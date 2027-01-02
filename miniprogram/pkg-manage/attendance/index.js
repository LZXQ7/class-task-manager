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
const ms = require('../../utils/member-search');
// 2026-12-09 方案二：课堂情况 / 考勤汇报文本单一真源（首页与考勤页共用）
const courseInfoText = require('../../utils/course-info-text');
// 2026-12-15 方案3：今/昨/前快捷日期纯函数（只读现算不落 storage，原 quickPills 零回归）
const dateQuick = require('../utils/date-quick');
// 2026-12-26 方案1：未保存改动核对纯函数（与 _dirtyOf 同源，单一真源）
const attendanceDiff = require('../utils/attendance-diff');

const LEAVE_TYPE = { PUBLIC: '公假', SICK: '病假', PERSONAL: '事假', OTHER: '其他' };
const FILTERS = [
  { key: 'ALL', text: '全体' },
  { key: 'A', text: 'A 组' },
  { key: 'B', text: 'B 组' }
];
const STATUS_OPTS = [
  { key: 'NORMAL', text: '正常', hint: '清除异常标记' },
  { key: 'ABSENT', text: '旷课', hint: '记为缺勤 / 旷课' },
  { key: 'LATE', text: '迟到', hint: '分钟数选填，可不填' }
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

/** 迟到分钟归一化（M5 单一真源，与后端 attendanceSave 同口径）：
 *  选填——未填 / 0 直接存 0；填了收敛到 1~120 的整数。 */
function normLate(n) {
  const v = Number(n) || 0;
  return v > 0 ? Math.min(120, Math.max(1, Math.round(v))) : 0;
}

Page({
  data: {
    tClass: theme.rootClass(),
    statusBarHeight: 20,
    classId: 0,
    navTitle: '课堂考勤',
    className: '',
    canEdit: false,
    // 名单档位：与成员页同口径——超管 / 辅导员走 manage（含学号全量），班委走 read
    canManage: false,
    // 当前账号所在分组（A/B；辅导员 X 或未分组为 ''）—— 两个筛选的默认值真源
    myGroup: '',
    // 日期 / 课次
    date: '',
    /** 2026-12-15 方案3：今/昨/前快捷日期胶囊（onLoad 现算只读，不落 storage） */
    datePills: [],
    weekdayText: '',
    sessionsRaw: [],
    sessions: [],
    sessionIndex: 0,
    sessionLabel: '',
    // 唯一分组真源（上方「选择课次」区 segmented）：同时驱动课次、成员与「应点 N 人」。
    // 下方不再有第二处分组切换；课次适用组优先——点 A/B 组课即吸附到该组（见 onSessionTap）。
    groupFilter: 'ALL',
    filters: FILTERS,
    members: [],
    viewMembers: [],
    scopeCount: 0,
    // 2026-12-04 方案一：实时状态计数（从本组未搜索过滤的卡片派生，不被展示层筛选污染）
    statusCounts: { normal: 0, leave: 0, late: 0, absent: 0 },
    // 展示层筛选：学号尾号 / 姓名搜索 + 仅看异常 + 顶部四态单态筛选。
    // 只作用于 viewMembers，不碰保存集合；statusCounts 始终从本组未过滤卡片派生。
    searchKey: '',
    onlyAbnormal: false,
    // 2026-12-09 方案二：单态筛选键（''=全部 / normal / leave / late / absent）
    statusFilter: '',
    // 2026-12-26 方案1：未保存改动核对（仅展示层，只滤 viewMembers，不碰 statusCounts 与 onSaveAll）
    onlyDirty: false,
    dirtyChanges: {},
    dirtyTip: '',
    dirtyTips: [],
    // 未保存变更数（主保存按钮实时显示）；_savedAtt 是挂在 this 上的基线快照，不进 data。
    dirtyCount: 0,
    // 离开确认（站内 dialog）：与点名 bottom-sheet 用两个开关，绝不共用 sheetShow（M3）
    guardShow: false,
    guardTitle: '',
    guardContent: '',
    guardConfirmText: '放弃更改并继续',
    loading: true,
    // 请假 / 考勤
    leaveMap: {},
    attMap: {},
    // 点名面板
    sheetShow: false,
    actId: 0,
    actName: '',
    actStatus: 'NORMAL',
    quickMode: 'off',
    quickModeItems: [
      { key: 'off', text: '关' },
      { key: 'ABSENT', text: '旷课' },
      { key: 'LATE', text: '迟到' }
    ],
    // 2026-12-26 方案1：快标「迟到」的预设分钟（0=不填分钟、兼容原行为），默认 0
    quickLateMinutes: 0,
    quickLatePresets: [0, 1, 2, 3, 5, 10, 15],
    // 迟到分钟选填：默认不预选档位；仅编辑既有 >0 记录时正常回显（见 onMemberTap）
    actLateMinutes: 0,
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
    // 2026-12-04 方案一：首页「去考勤」直达参数。课次适用组优先——A/B 组课吸附该组，
    // 全班课（scope 传空串）用全体，名单与保存范围不漏人；不破坏默认跟随本账号分组的口径。
    const dateParam = /^\d{4}-\d{2}-\d{2}$/.test(String(o.date || '')) ? String(o.date) : util.todayStr();
    this._targetSessionId = Number(o.sessionId) || 0;
    const hasScope = o.scope !== undefined && o.scope !== null;
    const scopeParam = hasScope ? ((o.scope === 'A' || o.scope === 'B') ? o.scope : 'ALL') : '';
    this._scopeParam = scopeParam;
    this._unloaded = false;
    this._kickTimer = null;
    this._sessSeq = 0;
    this._leaveSeq = 0;
    this._attSeq = 0;
    const initGroup = scopeParam || g || 'ALL';
    // 脏态基线 / 展示层筛选：切号、重载一律重置（M5 状态语义不残留）
    this._savedAtt = {};
    this._pendingAction = null;
    // 本次页面会话中「点名人显式点选过状态」的成员集合；保存时请假人只有显式点选才落库
    this._explicitIds = {};
    this.setData({
      statusBarHeight: (app.globalData && app.globalData.statusBarHeight) || 20,
      classId,
      canEdit,
      canManage,
      myGroup: g,
      groupFilter: initGroup,
      className: name,
      date: dateParam,
      datePills: dateQuick.pastQuickPills(new Date()),
      searchKey: '',
      onlyAbnormal: false,
      statusFilter: '',
      onlyDirty: false,
      quickMode: 'off',
      quickLateMinutes: 0,
      dirtyCount: 0,
      guardShow: false,
      navTitle: name ? (name + ' · 考勤') : '课堂考勤'
    });
    // 无缓存冷启动（authChecked===false）：身份与 config 都晚于 onLoad，
    // 此时不踢出、不提前 _loadAll()，等 app.ready() 就绪后重判权限再拉数（M3/M5）
    const deferred = !!(app && app.globalData && app.globalData.authChecked === false
      && typeof app.ready === 'function');
    if (!canEdit && !deferred) {
      this._kickNoAuth();
      return;
    }
    // 登录晚于 onLoad：就绪后补一次身份，避免冷启动首屏被误判无权限。
    // 同时课次改走 listWeek 依赖 config.termStart 算周次，冷启动时 config 也晚于 onLoad，
    // 所以身份就绪后必须重拉一次课次（否则首屏课次恒空）。
    if (deferred) {
      app.ready().then(() => {
        if (this._unloaded) return;
        // 就绪后仍无考勤权才踢出（原误判：未判 authChecked 直接 return 使下方补刷成死代码）
        if (!(app.canLeave && app.canLeave()) && !(app.canRosterEdit && app.canRosterEdit())) {
          this._kickNoAuth();
          return;
        }
        this._loadSessions();
        const l = !!(app.canLeave && app.canLeave());
        const r = !!(app.canRosterEdit && app.canRosterEdit());
        const p2 = (app.globalData && app.globalData.profile) || null;
        const m2 = !!(app.isSuper && app.isSuper()) || !!(p2 && p2.groupTag === 'X');
        const g2 = (p2 && (p2.groupTag === 'A' || p2.groupTag === 'B')) ? p2.groupTag : '';
        const needGroup = g2 !== this.data.myGroup;
        // 首页直达的 scopeParam 是用户明确指定的点名范围，就绪后同步身份不得覆盖它
        const patch = needGroup
          ? { canManage: m2, myGroup: g2, groupFilter: this._scopeParam || (g2 || 'ALL') }
          : { canManage: m2 };
        this.setData(Object.assign({ canEdit: true }, patch), () => {
          this._loadMembers();
          this._loadLeave();
          if (needGroup) this._applySessions(true);
        });
      }).catch((e) => console.error('[attendance] app.ready failed', e && e.stack ? e.stack : e));
    } else {
      this._loadAll();
    }
  },

  /** 无考勤权统一踢出入口：定时器存实例，卸载时清理避免野 navigateBack（M3） */
  _kickNoAuth() {
    util.toast('你没有考勤权限');
    // 门禁沙盒的 wx 桩未必实现 navigateBack；真机一定有
    if (this._kickTimer) clearTimeout(this._kickTimer);
    this._kickTimer = setTimeout(() => {
      this._kickTimer = null;
      if (typeof wx.navigateBack === 'function') wx.navigateBack();
    }, 900);
  },

  onShow() {
    if (getApp().track) getApp().track.pageView('attendance');
  },

  onUnload() {
    this._unloaded = true;
    if (this._kickTimer) { clearTimeout(this._kickTimer); this._kickTimer = null; }
    theme.unmount(this);
    // 2026-12-04：页面销毁时必须关系统返回守卫，避免影响后续页面（无脏数据也不误拦）
    if (typeof wx.disableAlertBeforeUnload === 'function') {
      try { wx.disableAlertBeforeUnload(); } catch (e) { /* 旧基础库静默降级 */ }
    }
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
    const seq = (this._sessSeq = (this._sessSeq || 0) + 1);
    const wk = this._weekOf(this.data.date);
    if (!wk) {
      if (this._unloaded || seq !== this._sessSeq) return;
      this.setData({ sessionsRaw: [], sessions: [], sessionLabel: '', sessionScope: '' }, () => this._decorate());
      return;
    }
    api.courseListWeek(this._payload({ week: wk }), { toast: false })
      .then((r) => {
        if (this._unloaded || seq !== this._sessSeq) return;
        // 保洁课次（打扫410 / 大扫除）不在课表/考勤点名范围，口径与 data/timetable.js 的
        // CLEAN_NAME_RE 一致（listWeek 未 SELECT s.kind，只能按名字过滤，与课程表页同源）。
        const CLEAN_NAME = /打扫|大扫除/;
        const list = ((r && r.list) || [])
          .filter((s) => !CLEAN_NAME.test(s.name || ''))
          .map((s) => ({
            id: Number(s.sessionId) || 0,
            classDate: String(s.classDate || '').slice(0, 10),
            // 2026-12-09：保留原始 period / name 供「复制考勤汇报」拼装与首页同口径文本
            period: Number(s.period) || 0,
            name: String(s.name || ''),
            label: periodText(s.period) + ' · ' + (s.name || '未命名课程'),
            scope: s.groupScope === 'A' || s.groupScope === 'B' ? s.groupScope : '',
            scopeText: s.groupScope === 'A' ? 'A 组' : (s.groupScope === 'B' ? 'B 组' : '全班')
          }));
        this.setData({ sessionsRaw: list }, () => this._applySessions(true));
      })
      .catch((e) => {
        if (this._unloaded || seq !== this._sessSeq) return;
        console.error('[attendance] courseListWeek failed', e && e.stack ? e.stack : e);
        this.setData({ sessionsRaw: [], sessions: [], sessionLabel: '', sessionScope: '' }, () => this._decorate());
      });
  },

  /**
   * 把真源课次按「所选日期实际生效 + 课次分组筛选」收敛成当天可点名的课次。
   * · classDate === 所选日期：周次规则 / 调课 / 放假已由后端落进 classDate，这里只比实际日期；
   * · 分组筛选变 → 只留该组课 + 全班课，无分组账号选 ALL 时看到当天全部课；
   * · 当前选中的课次若被筛掉，落到第一条，并重新拉该课次考勤；
   * · 成员、人数、保存范围全部由唯一 groupFilter 派生，不再有第二处筛选入口。
   */
  _applySessions(snapGroup) {
    const date = this.data.date;
    const sf = this.data.groupFilter || 'ALL';
    const raw = this.data.sessionsRaw || [];
    let list = raw.filter((s) => {
      if (!s.classDate || s.classDate !== date) return false;
      if (sf === 'ALL') return true;
      return !s.scope || s.scope === sf;
    });
    const curId = (this.data.sessions[this.data.sessionIndex] || {}).id;
    const indexOf = (arr, id) => {
      for (let i = 0; i < arr.length; i++) { if (arr[i].id === id) return i; }
      return -1;
    };
    let idx = -1;
    // 2026-12-04：首页直达指定课次——按 sessionId 精确定位（config/名单晚到会二次
    // _applySessions，找到前保留目标，找到后清空，不干扰后续用户手动切课）。
    const target = this._targetSessionId || 0;
    if (target) {
      idx = indexOf(list, target);
      if (idx >= 0) this._targetSessionId = 0;
    }
    if (idx < 0) idx = indexOf(list, curId);
    if (idx < 0) idx = 0;
    let cur = list[idx] || null;
    // 单组课自动吸附：首屏 / 切日期 / 切课次时以课次适用组为硬边界，
    // 无分组账号（超管/辅导员）在「全体」下也不会把另一组写进单组课（M5）。
    // 用户手动切 groupFilter 时 snapGroup 为假，允许切到 ALL/A/B 查看其它组课次。
    // 首页直达已按 scope 收敛 initGroup，与吸附同向；吸附换组后按同一 id 重新定位。
    let eff = sf;
    if (snapGroup && cur && (cur.scope === 'A' || cur.scope === 'B') && cur.scope !== eff) {
      eff = cur.scope;
      list = raw.filter((s) => {
        if (!s.classDate || s.classDate !== date) return false;
        if (eff === 'ALL') return true;
        return !s.scope || s.scope === eff;
      });
      idx = indexOf(list, cur.id);
      if (idx < 0) idx = 0;
      cur = list[idx] || null;
    }
    this.setData({
      sessions: list,
      sessionIndex: idx,
      groupFilter: eff,
      // 星期文案从所选日期现算，不依赖已移除的 dow 变量（1.0.9.25 曾漏改此处 ⇒ 抛
      // ReferenceError 令 _applySessions 整体失败、课次恒空；1.0.9.26 修复）。
      weekdayText: util.weekdayShort(util.weekdayOfNum(date)),
      sessionLabel: cur ? cur.label : ''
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
        if (this._unloaded) return;
        const rows = (list || [])
          .filter((x) => x.status !== 'DISABLED' && x.groupTag !== 'X')
          .map((x) => Object.assign({}, x, {
            seq: (x.seq !== undefined && x.seq !== null) ? Number(x.seq) : util.seqOf(x.studentNo)
          }))
          .sort((a, b) => a.seq - b.seq);
        this.setData({ members: rows, loading: false }, () => this._decorate());
      })
      .catch((e) => {
        if (this._unloaded) return;
        console.error('[attendance] memberList failed', e && e.stack ? e.stack : e);
        this.setData({ members: [], loading: false }, () => this._decorate());
      });
  },

  /** 今日生效请假（按所选日期，leaveBoard 原生支持 date 参数） */
  _loadLeave() {
    const seq = (this._leaveSeq = (this._leaveSeq || 0) + 1);
    api.leaveBoard(this._payload({ date: this.data.date }), { toast: false })
      .then((r) => {
        if (this._unloaded || seq !== this._leaveSeq) return;
        const map = {};
        // 2026-12-09：保留日期口径全列假条（含时段），供「复制考勤汇报」与首页同口径拼装
        this._leaveRaw = ((r && r.list) || []).slice();
        ((r && r.list) || []).forEach((x) => {
          const id = Number(x.memberId) || 0;
          if (!id) return;
          const k = String(x.reason || '');
          map[id] = { reason: k, text: LEAVE_TYPE[k] || LEAVE_TYPE.OTHER };
        });
        this.setData({ leaveMap: map }, () => this._decorate());
      })
      .catch((e) => {
        if (this._unloaded || seq !== this._leaveSeq) return;
        console.error('[attendance] leaveBoard failed', e && e.stack ? e.stack : e);
      });
  },

  _loadAttendance() {
    const seq = (this._attSeq = (this._attSeq || 0) + 1);
    const s = this.data.sessions[this.data.sessionIndex] || null;
    const sessionId = s ? s.id : 0;
    // 当天无课次时不能带 sessionId=0 请求：后端仅在 sessionId>0 才按课次过滤，
    // 会把当天别的课次/别组考勤拉回来串显（M5 状态语义漂移）。直接清空本页派生态并回调装饰。
    if (!sessionId) {
      if (this._unloaded || seq !== this._attSeq) return;
      this._explicitIds = {};
      this.setData({ attMap: {} }, () => {
        this._savedAtt = this._snapAtt();
        this._decorate();
      });
      return;
    }
    api.attendanceList(this._payload({ date: this.data.date, sessionId }), { toast: false })
      .then((r) => {
        if (this._unloaded || seq !== this._attSeq) return;
        const map = {};
        ((r && r.list) || []).forEach((x) => {
          const id = Number(x.memberId) || 0;
          if (!id) return;
          map[id] = {
            status: x.status || 'NORMAL',
            lateMinutes: Math.max(0, Number(x.lateMinutes) || 0)
          };
        });
        this.setData({ attMap: map }, () => {
          // 2026-12-04：每次从云端拉回都是新的权威基线，dirtyCount 归零
          this._savedAtt = this._snapAtt();
          this._decorate();
        });
      })
      .catch((e) => {
        if (this._unloaded || seq !== this._attSeq) return;
        // M3：重拉失败不静默吞掉；保留现有 attMap，不把用户眼前的数据清空
        console.error('[attendance] 考勤记录重拉失败', e && (e.errMsg || e.stack) ? (e.errMsg || e.stack) : e);
        util.toast('考勤记录加载失败，请重试');
      });
  },

  /** 2026-12-04：attMap 权威快照 / 未保存变更数。纯函数式，门禁可真跑。 */
  _snapAtt() {
    const m = {};
    Object.keys(this.data.attMap || {}).forEach((k) => {
      const a = this.data.attMap[k] || {};
      m[k] = { status: a.status || 'NORMAL', lateMinutes: Number(a.lateMinutes) || 0 };
    });
    return m;
  },

  /** 与基线逐人比对：新增 / 改状态 / 改分钟都算 1 处未保存；缺记录回落 NORMAL。 */
  _dirtyOf() {
    const base = this._savedAtt || {};
    const cur = this._snapAtt();
    const keys = {};
    Object.keys(base).forEach((k) => { keys[k] = 1; });
    Object.keys(cur).forEach((k) => { keys[k] = 1; });
    let n = 0;
    Object.keys(keys).forEach((k) => {
      const a = base[k] || { status: 'NORMAL', lateMinutes: 0 };
      const b = cur[k] || { status: 'NORMAL', lateMinutes: 0 };
      if (a.status !== b.status || a.lateMinutes !== b.lateMinutes) n += 1;
    });
    return n;
  },

  /** 系统右滑 / 物理返回兜底：无脏数据时及时关闭，不误拦正常返回。 */
  _syncAlert() {
    if (typeof wx.enableAlertBeforeUnload !== 'function') return;
    try {
      if (this.data.dirtyCount > 0) wx.enableAlertBeforeUnload({ message: '有未保存的点名，确定要离开吗？' });
      else if (typeof wx.disableAlertBeforeUnload === 'function') wx.disableAlertBeforeUnload();
    } catch (e) { /* 旧基础库不支持时静默降级，站内 dialog 仍生效 */ }
  },

  /** 派生卡片展示数据：WXML 只读现成字段，不调函数 */
  _decorate() {
    const all = this.data.members || [];
    // 唯一分组真源：成员列表与「应点 N 人」都从它派生，切组时二者必然同步。
    const group = this.data.groupFilter || 'ALL';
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
        // 迟到分钟选填：>0 才拼「X 分」，未填只显示「迟到」（不出现「迟到 0 分」）
        cardStatus = 'late'; tag = normLate(a.lateMinutes) > 0 ? ('迟到 ' + normLate(a.lateMinutes) + ' 分') : '迟到';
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
    const scoped = all.filter((m) => group === 'ALL' || m.groupTag === group);
    /* 2026-12-26 方案1：未保存改动核对——与 _dirtyOf 同源比对 _savedAtt 与 attMap，
       派生逐人变动提示，仅作展示层卡片标注与「本次改动 N」筛选，不碰真源与保存集合。 */
    const change = attendanceDiff.diffAttendance(this._savedAtt, att);
    const cards = scoped.map((m) => Object.assign({}, mk(m), {
      dirtyTip: (change.changes[m.id] && change.changes[m.id].tip) || ''
    }));
    // 状态计数从「本组全部卡片」派生，搜索/仅看异常只改 viewMembers，不污染人数真源。
    const counts = { normal: 0, leave: 0, late: 0, absent: 0 };
    cards.forEach((c) => { counts[c.cardStatus] = (counts[c.cardStatus] || 0) + 1; });
    const key = String(this.data.searchKey || '').trim().toLowerCase();
    const sf = this.data.statusFilter || '';
    /* 2026-12-26 rework：先算 dc 与局部 onlyDirty，过滤与 setData 同用，杜绝归零空屏（M5） */
    const dc = this._dirtyOf();
    const onlyDirty = !!(this.data.onlyDirty && dc > 0);
    const view = cards.filter((c) => {
      // 2026-12-09：单态筛选与「仅看异常」互斥（设置单态时必已清 onlyAbnormal），
      // 两者都只作用于 viewMembers，statusCounts 仍由未过滤的 cards 派生。
      if (sf && c.cardStatus !== sf) return false;
      if (this.data.onlyAbnormal && c.cardStatus === 'normal') return false;
      // 2026-12-26：「本次改动 N」与 onlyAbnormal / statusFilter 严格互斥，仅列改动人
      if (onlyDirty && !change.changes[c.id]) return false;
      if (!key) return true;
      return ms.matchName(c.name, key) ||
        String(c.noText || '').indexOf(key) >= 0 ||
        String(c.studentNo || '').slice(-2).indexOf(key) >= 0;
    });
    this.setData({
      viewMembers: view,
      scopeCount: scoped.length,
      statusCounts: counts,
      dirtyChanges: change.changes,
      dirtyTip: change.dirtyTip,
      dirtyTips: change.dirtyTips,
      /* 改动归零（保存/还原后）自动复位 onlyDirty，防止停留在空结果视图（M5） */
      onlyDirty,
      dirtyCount: dc
    }, () => this._syncAlert());
  },

  /* ---------------- 交互 ---------------- */

  /** 2026-12-04 离开守卫：有未保存点名先弹站内 dialog，确认后才执行 fn。
   *  独立 guardShow 开关，绝不复用点名 bottom-sheet 的 sheetShow（M3 静默冲突）。 */
  _guardThen(fn) {
    if (this.data.dirtyCount > 0) {
      this._pendingAction = fn;
      this.setData({
        guardShow: true,
        guardTitle: '有未保存的点名',
        guardContent: '当前有 ' + this.data.dirtyCount + ' 处点名还没保存，继续会丢弃这些更改。',
        guardConfirmText: '放弃更改并继续'
      });
      return true;
    }
    return false;
  },

  onGuardCancel() {
    this._pendingAction = null;
    this.setData({ guardShow: false });
  },

  onGuardConfirm() {
    const fn = this._pendingAction;
    this._pendingAction = null;
    this.setData({ guardShow: false }, () => { if (typeof fn === 'function') fn(); });
  },

  /** 2026-12-15 方案3：今/昨/前快捷日期，复用 onDateChange 的 guardShow 脏态防丢确认 */
  onQuickDate(e) {
    const d = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.date) || '');
    if (!d) return;
    this.onDateChange({ detail: { value: d } });
  },

  onDateChange(e) {
    const d = String((e.detail && e.detail.value) || '');
    if (!d || d === this.data.date) return;
    if (this._guardThen(() => this._doDateChange(d))) return;
    this._doDateChange(d);
  },

  _doDateChange(d) {
    const weekChanged = this._weekOf(d) !== this._weekOf(this.data.date);
    this._explicitIds = {};
    this.setData({ date: d, searchKey: '', onlyAbnormal: false, statusFilter: '', onlyDirty: false, quickMode: 'off', quickLateMinutes: 0, sheetShow: false }, () => {
      this._loadLeave();
      // 跨周则重拉该周真源课次；同周内换日只需按 classDate 重筛（全在 sessionsRaw 内）
      // 两条路径都带 snapGroup：换日后单组课自动吸附到课次适用组
      if (weekChanged) this._loadSessions();
      else this._applySessions(true);
    });
  },

  /** 唯一分组切换：上方 segmented 同时驱动课次、成员与「应点 N 人」。
   *  若当前课次不在新分组内，_applySessions 会落到该组第一条，三者始终同步。 */
  onGroupFilterChange(e) {
    const key = (e.detail && e.detail.key) || 'ALL';
    if (key === this.data.groupFilter) return;
    if (this._guardThen(() => this._doGroupFilter(key))) return;
    this._doGroupFilter(key);
  },

  _doGroupFilter(key) {
    // 手动切组不吸附（snapGroup 为假）：保证能切到 ALL/A/B 查看其它组课次
    this._explicitIds = {};
    this.setData({ groupFilter: key, searchKey: '', onlyAbnormal: false, statusFilter: '', onlyDirty: false, quickMode: 'off', quickLateMinutes: 0, sheetShow: false }, () => this._applySessions());
  },

  onSessionTap(e) {
    const i = Number(e.currentTarget.dataset.i);
    if (!Number.isFinite(i) || i === this.data.sessionIndex) return;
    if (this._guardThen(() => this._doSessionTap(i))) return;
    this._doSessionTap(i);
  },

  _doSessionTap(i) {
    const s = this.data.sessions[i] || null;
    // 课次适用组优先：点 A/B 组课即把唯一分组开关吸附到该组，名单 / 人数 /
    // 保存范围随之收敛；全班课保持用户当前分组。避免切组后名单不变或保存写错组（M5）。
    const group = s && (s.scope === 'A' || s.scope === 'B') ? s.scope : this.data.groupFilter;
    this._explicitIds = {};
    this.setData({
      sessionIndex: i,
      sessionLabel: s ? s.label : '',
      groupFilter: group,
      searchKey: '',
      onlyAbnormal: false,
      statusFilter: '',
      onlyDirty: false,
      quickMode: 'off',
      quickLateMinutes: 0,
      sheetShow: false
    }, () => {
      // group 已按课次 scope 显式吸附，这里不再二次吸附
      this._applySessions();
    });
  },

  /** 展示层搜索：学号尾号 / 姓名关键字，只改 viewMembers，不碰保存集合和人数真源 */
  onSearchInput(e) {
    this.setData({ searchKey: String((e.detail && e.detail.value) || '') }, () => this._decorate());
  },

  /** 仅看异常：请假 / 迟到 / 旷课，正常成员不逐行铺开。
   *  2026-12-09：与顶部单态筛选互斥——开启仅看异常时清掉单态筛选，反之亦然。
   *  2026-12-26：与「本次改动 N」严格互斥。 */
  onOnlyAbnormalTap() {
    const on = !this.data.onlyAbnormal;
    this.setData({ onlyAbnormal: on, statusFilter: on ? '' : this.data.statusFilter, onlyDirty: on ? false : this.data.onlyDirty }, () => this._decorate());
  },

  /** 2026-12-09 方案二：顶部四态计数格点击单态筛选，再次点击取消回到全部。
   *  只改展示层 statusFilter（viewMembers），不碰 statusCounts 与 onSaveAll 保存集合。 */
  onStatusFilterTap(e) {
    const k = String((e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.k) || '');
    const next = this.data.statusFilter === k ? '' : k;
    // 选单态则关「仅看异常」；取消单态时保持 onlyAbnormal 现状（通常已为 false）
    this.setData({ statusFilter: next, onlyAbnormal: next ? false : this.data.onlyAbnormal, onlyDirty: next ? false : this.data.onlyDirty }, () => this._decorate());
  },

  /** 2026-12-26 方案1：「本次改动 N」胶囊——只列未保存改动人，与 onlyAbnormal/statusFilter 互斥 */
  onOnlyDirtyTap() {
    const on = !this.data.onlyDirty;
    this.setData({ onlyDirty: on, onlyAbnormal: on ? false : this.data.onlyAbnormal, statusFilter: on ? '' : this.data.statusFilter }, () => this._decorate());
  },

  /** 2026-12-09 方案二：搜索框非空时一键清空并立即重算 viewMembers */
  onSearchClear() {
    if (!this.data.searchKey) return;
    this.setData({ searchKey: '' }, () => this._decorate());
  },

  /** 2026-12-09 方案二：同源「复制考勤汇报」——复用首页课堂情况单一真源，
   *  按当前所选日期与课次拼装，写入剪贴板。dirtyCount>0 时先提示保存，
   *  避免把未落库草稿发群导致口径漂移。 */
  onCopyReport() {
    if (this.data.dirtyCount > 0) {
      util.toast('请先保存点名，再复制考勤汇报');
      return;
    }
    const s0 = this.data.sessions[this.data.sessionIndex] || null;
    if (!s0 || !s0.id) { util.toast('请先选择课次'); return; }
    // 课次时段从班级 config.periodTime 按 period 补上（与首页课程表同源），
    // 拿不到则退化为「当天请假就算」的保守口径（真源内部已有兜底）。
    const cfg = (getApp().globalData && getApp().globalData.config) || {};
    const ptMap = {};
    ((cfg.periodTime || []).forEach((pt) => {
      if (pt && pt.period != null) ptMap[Number(pt.period)] = pt;
    }));
    const pt = ptMap[Number(s0.period)] || null;
    const s = {
      period: Number(s0.period) || 0,
      name: s0.name || String(s0.label || '').split(' · ').pop(),
      groupScope: s0.scope || '',
      periodTime: pt && pt.start && pt.end ? { start: pt.start, end: pt.end } : null
    };
    const roster = this.data.members || [];
    const leaveRaw = this._leaveRaw || [];
    const attMap = this.data.attMap || {};
    const attList = Object.keys(attMap).map((k) => ({
      memberId: Number(k),
      status: String((attMap[k] || {}).status || 'NORMAL'),
      lateMinutes: Number((attMap[k] || {}).lateMinutes) || 0
    })).filter((a) => !!a.memberId);
    const text = courseInfoText.buildCourseInfoText(s, roster, leaveRaw, attList, this.data.date).text;
    if (!text) { util.toast('没有可复制的考勤汇报'); return; }
    wx.setClipboardData({
      data: text,
      success: () => util.toast('考勤汇报已复制'),
      fail: () => util.toast('复制失败，请手动复制')
    });
  },

  onQuickMode(e) {
    const k = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.k) || 'off');
    if (k !== 'off' && k !== 'ABSENT' && k !== 'LATE') return;
    this.setData({ quickMode: k });
  },

  /** 2026-12-26 方案1：迟到预设分钟胶囊点选（0=不填分钟，兼容原行为；内联归一防溢出） */
  onQuickLateTap(e) {
    const raw = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.n) || 0;
    const min = raw > 0 ? Math.min(15, Math.max(1, Math.round(raw))) : 0;
    this.setData({ quickLateMinutes: min });
  },

  _quickMark(id, status) {
    const map = Object.assign({}, this.data.attMap || {});
    const cur = (map[id] || {}).status || 'NORMAL';
    const prevMin = Number((map[id] || {}).lateMinutes) || 0;
    /* 2026-12-26：check-attendance-quick-mark 用 new Function('wx','id','status',quickBody)
       直接回放且无外层 normLate，故迟到分钟必须在此内联 Math.min/max/round 归一（0=不填）。 */
    if (status === 'LATE') {
      const raw = Number(this.data.quickLateMinutes) || 0;
      const min = raw > 0 ? Math.min(120, Math.max(1, Math.round(raw))) : 0;
      const nextStatus = (cur === 'LATE' && prevMin === min) ? 'NORMAL' : 'LATE';
      map[id] = { status: nextStatus, lateMinutes: nextStatus === 'LATE' ? min : 0 };
    } else {
      map[id] = { status: cur === status ? 'NORMAL' : status, lateMinutes: 0 };
    }
    this.setData({ attMap: map }, () => this._decorate());
    if (typeof wx.vibrateShort === 'function') wx.vibrateShort({ type: 'light' });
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
    const mode = this.data.quickMode || 'off';
    if (mode !== 'off' && !l) { this._quickMark(id, mode); return; }
    this.setData({
      sheetShow: true,
      actId: id,
      actName: m.name,
      actStatus: (a && a.status) || 'NORMAL',
      actLateMinutes: (a && a.status === 'LATE') ? normLate(a.lateMinutes) : 0,
      actLateCustom: '',
      actLeaveText: l ? (l.text + ' · 该成员当日请假，无需记旷课') : ''
    });
  },

  onStatusTap(e) {
    const key = e.currentTarget.dataset.k || 'NORMAL';
    this.setData({ actStatus: key });
  },

  onLatePreset(e) {
    const n = Number(e.currentTarget.dataset.n) || 0;
    // 再点已选中的档位可取消选中（回到不填/0）；点其它档位则改选并清掉自定义输入
    const same = !this.data.actLateCustom && this.data.actLateMinutes === n;
    this.setData({ actLateMinutes: same ? 0 : n, actLateCustom: '' });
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
    // 自定义输入非空的空串语义要保留：填了 '0' 就是 0（未填），不能回落成档位值
    const custom = this.data.actLateCustom;
    const raw = custom !== '' ? Number(custom) : Number(this.data.actLateMinutes);
    const minutes = status === 'LATE' ? normLate(raw) : 0;
    const map = Object.assign({}, this.data.attMap);
    map[id] = { status, lateMinutes: minutes };
    // 显式点选：本次保存对请假人也落库，作为「到场覆盖请假」的显式状态
    if (!this._explicitIds) this._explicitIds = {};
    this._explicitIds[id] = 1;
    this.setData({ attMap: map, sheetShow: false }, () => this._decorate());
  },

  /**
   * 2026-12-15 方案3：一键还原未保存修改。
   * 仅脏态可见，复用离开守卫的站内 dialog 确认（禁止绕过丢草稿），确认后恢复已保存快照、
   * 清零 dirtyCount 并同步关闭 wx.disableAlertBeforeUnload（M3 静默失败 / M5 状态语义）。
   */
  onRevert() {
    if (this.data.dirtyCount <= 0) return;
    this._guardThen(() => this._doRevert());
  },

  _doRevert() {
    const base = Object.assign({}, this._savedAtt || {});
    this._explicitIds = {};
    this.setData({ attMap: base, dirtyCount: 0 }, () => {
      this._decorate();
      this._syncAlert();   // dirtyCount=0 ⇒ 关闭 wx.disableAlertBeforeUnload
    });
    util.toast('已还原到上次保存');
  },

  /** 保存当前课次适用组的全部在册成员（含未标记者=NORMAL），后端按主键 upsert */
  onSaveAll() {
    if (!this.data.canEdit) { util.toast('你没有考勤权限'); return; }
    const s = this.data.sessions[this.data.sessionIndex] || null;
    if (!s || !s.id) { util.toast('请先选择课次'); return; }
    if (this.data.saving) return;
    // 课次 scope 是保存的硬边界：单组课只写该组成员，groupFilter 只是展示 / 全班课的收敛条件
    const scope = s.scope === 'A' || s.scope === 'B' ? s.scope : '';
    const group = scope || this.data.groupFilter || 'ALL';
    const scoped = (this.data.members || []).filter((m) => group === 'ALL' || m.groupTag === group);
    if (!scoped.length) { util.toast('本班还没有可点名的成员'); return; }
    const att = this.data.attMap || {};
    const lv = this.data.leaveMap || {};
    const explicit = this._explicitIds || {};
    const records = scoped.map((m) => {
      // 请假为权威：当日有生效请假且本次未显式点选的成员不写考勤（既不记 NORMAL 也不
      // 覆盖迟到/旷课），否则历史把同一人既算出勤又算请假（协查缺陷①）；点名人显式
      // 点选 NORMAL/LATE/ABSENT 才落库，作为「到场覆盖请假」的显式状态。
      // 两版合一后只保留这一条条件——功能线的无条件跳过会让显式覆盖成死代码。
      const a = att[m.id];
      const st = (a && a.status) || 'NORMAL';
      if (lv[m.id] && !explicit[m.id]) return null;
      return {
        memberId: m.id,
        status: st,
        lateMinutes: st === 'LATE' ? normLate(a.lateMinutes) : 0
      };
    }).filter(Boolean);
    if (!records.length) { util.toast('均为请假成员，无需保存考勤'); return; }
    this.setData({ saving: true });
    api.attendanceSave(this._payload({ date: this.data.date, sessionId: s.id, records }), { toast: false })
      .then(() => {
        this.setData({ saving: false });
        util.toast('考勤已保存');
        // 显式「到场覆盖请假」已落库，基线就地前移：即便随后重拉失败，也不误弹未保存拦截。
        this._explicitIds = {};
        this._savedAtt = this._snapAtt();
        this._decorate();
        this._loadAttendance();
      })
      .catch((err) => {
        this.setData({ saving: false });
        util.toast((err && err.errMsg) || '保存失败，请重试');
      });
  },

  /** 历史考勤：独立只读页，不复用本页弹层（避免两个 bottom-sheet 共用 sheetShow） */
  onHistoryOpen() {
    wx.navigateTo({
      url: '/pkg-manage/attendance-history/index?classId=' + this.data.classId +
        '&name=' + encodeURIComponent(this.data.className || '')
    });
  },

  onBack() {
    if (this._guardThen(() => wx.navigateBack())) return;
    wx.navigateBack();
  }
});
