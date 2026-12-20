/**
 * P3 · 课表周视图（Tab 2）
 * ------------------------------------------------------------
 * 课表数据是**一学期不变的静态数据**，已固化在 `data/timetable.js` 里，
 * 打开页面即渲染，不依赖网络（断网、云函数异常都不会再出现「数据没加载出来」）。
 *
 * 仍然联网的两处，且都不影响课表渲染：
 *   ① 打开「课次详情」时按需拉一次本周值日名单（失败就只不显示名单）；
 *   ② 管理员改动课表 / 校历时需要写回数据库 —— 值日生成读的是库里那份。
 */
const api = require('../../utils/api');
const util = require('../../utils/util');
const tt = require('../../data/timetable');
const config = require('../../utils/config');
const pageAnim = require('../../utils/page-anim');
const impersonate = require('../../utils/impersonate');
const classScope = require('../../utils/class-scope');
const theme = require('../../utils/theme');
const motion = require('../../utils/motion');
/*
 * v0.7.20 需求③「课程表左右切换添加动画」：复用值日页 / 手动排班页那套方向性过渡
 * （out 160ms 滑走 → 换数据 → in 220ms 滑入，class 与 keyframes 都在 app.wxss）。
 * ⚠️ 只借它的**动画**，**不借它的手势**：课表主体本身是 `scroll-x`，横向手势另有归属，
 *    挂 onSwipeStart 会和横向滚动抢方向（scripts/check-week-swipe.js ③ 明确断言
 *    「课表页不得挂 onSwipeStart」）。所以这里只有 onWeekChange / onPickWeek 走 swipe.shift。
 */
const swipe = require('../../utils/swipe');
/** 列表过渡（A 组 ⇄ B 组）：机制/时长/可打断全在该模块，与 roster / duty 共用一份 */
const listTransition = require('../../utils/list-transition');
/** 2026-12-10：调课 / 建课冲突软提示单一真源（纯函数、就地提示、绝不阻断保存） */
const shiftConflict = require('../../utils/shift-conflict');
/** 2026-12-12 方案2：全学期课程总览单一真源（纯函数，切班/切组后按新真源重算） */
const courseOverview = require('../../utils/course-overview');
/** 课次详情「复制上课信息」文案单一真源（2026-12-15） */
const courseCopy = require('../../utils/course-copy');
const freeSlots = require('../../utils/free-slots');

const SHIFT_TABS_ALL = [
  { key: 'week', text: '本周' },
  { key: 'multi', text: '多周次' },
  { key: 'date', text: '按日期' },
  { key: 'ai', text: '智能调课' },
  { key: 'list', text: '结果' }
];
const SHIFT_TABS_ROOM = SHIFT_TABS_ALL.filter(t => ['week', 'multi', 'list'].indexOf(t.key) >= 0);

const WEEK_RULES = [
  { key: 'ALL', text: '全周' },
  { key: 'ODD', text: '单周' },
  { key: 'EVEN', text: '双周' }
];

/**
 * 周次快捷范围（2026-12-05，纯函数，两处周次网格共用同一真源）。
 * ALL → 1..totalWeeks；ODD → 1,3,5…；EVEN → 2,4,6…；CLEAR → []。
 * 只吃参数、不读页面状态：课程表单与临时调课多周次都调它，避免两处口径漂移（M1）。
 */
function weekQuickRange(kind, totalWeeks) {
  const total = Math.max(0, Math.floor(Number(totalWeeks) || 0));
  const out = [];
  if (['ALL', 'ODD', 'EVEN'].indexOf(kind) < 0 || !total) return out;
  for (let w = 1; w <= total; w++) {
    if (kind === 'ODD' && w % 2 === 0) continue;
    if (kind === 'EVEN' && w % 2 === 1) continue;
    out.push(w);
  }
  return out;
}

/**
 * 校历条目周次派生（2026-12-11 方案3，纯函数）。
 * 复用 tt.weekOfDate（与后端 week.getWeek 同口径的单一真源），按当前班 totalWeeks 判定范围。
 * 超出学期范围 → jumpWeek=0 / jumpable=false，点击不误跳；weekLabel 显「第 N 周」。
 */
function calWeekInfo(date, totalWeeks) {
  const wk = tt.weekOfDate(date);
  const total = Math.max(0, Math.floor(Number(totalWeeks) || 0));
  const jumpable = wk >= 1 && wk <= total;
  return { week: wk, jumpWeek: jumpable ? wk : 0, jumpable, weekLabel: jumpable ? ('第' + wk + '周') : '' };
}

/** 给节假日 / 按天调课列表补可渲染周次字段（wxml 不做计算）；调课显调出→调入周，跳周优先调出周。 */
function decorateCalList(list, fromKey, toKey, totalWeeks) {
  return (Array.isArray(list) ? list : []).map((it) => {
    const from = calWeekInfo(it && it[fromKey], totalWeeks);
    if (!toKey) {
      return Object.assign({}, it, {
        weekLabel: from.weekLabel, jumpWeek: from.jumpWeek, jumpable: from.jumpable
      });
    }
    const to = calWeekInfo(it && it[toKey], totalWeeks);
    const jumpWeek = from.jumpWeek || to.jumpWeek;
    return Object.assign({}, it, {
      weekLabel: (from.weekLabel && to.weekLabel) ? (from.weekLabel + '→' + to.weekLabel) : (from.weekLabel || to.weekLabel || ''),
      jumpWeek,
      jumpable: !!jumpWeek
    });
  });
}

/** 两处周次网格共用的快捷胶囊（标签只在这里定义一次） */
const WEEK_QUICK_KINDS = [
  { key: 'ALL', text: '全选' },
  { key: 'ODD', text: '单周' },
  { key: 'EVEN', text: '双周' },
  { key: 'CLEAR', text: '清空' }
];
const DAYS = [
  { key: 1, text: '一' }, { key: 2, text: '二' }, { key: 3, text: '三' },
  { key: 4, text: '四' }, { key: 5, text: '五' },
  // 周六 / 周日也要能排课：调休（周末补课）时把课次直接排到周末那两天
  { key: 6, text: '六' }, { key: 7, text: '日' }
];

/**
 * 课表列宽不再写死 —— 按「实际显示的天数」自适应屏幕宽度：
 *   周一~周五（5 天）→ 平分右侧可视宽，正好铺满，无需横向滚动；
 *   有周末课（6/7 天）→ 用较窄的固定列宽 + 横向滚动（7 列硬塞进 600rpx 会看不清课名）。
 * 下列常量必须与 WXSS 的 `.tt-fixed` width（86rpx）与 `.tt-board` 左右留白（32rpx×2）一致。
 */
const FIXED_W = 86;               // 左侧「节次」列宽
const BOARD_PAD = 64;             // 课表左右留白（各 32rpx）
const BOARD_INNER = 750 - BOARD_PAD - FIXED_W;   // 右侧可视宽（rpx）= 600
const COL_W_WEEKEND = 110;        // 显示周六 / 周日时的列宽（放不下就横向滚）

/** 个人选修课在网格里的配色（与全班课次区分开，一眼看出是「自己的」）
 *  同 util.COURSE_COLORS：走 app.wxss 的 --co-p-bg / --co-p-fg，深色下自动换成暗色版 */
const PERSONAL_BG = 'var(--co-p-bg, #EAF1FF)';
const PERSONAL_FG = 'var(--co-p-fg, #3370FF)';


/** 周次数组 → 展示文案：空 = 每周都上 */
function weekText(weeks) {
  const arr = typeof weeks === 'string'
    ? weeks.split(',').filter(Boolean).map(Number)
    : (weeks || []);
  if (!arr.length) return '每周';
  return '第 ' + arr.join('、') + ' 周';
}

Page({
  data: {
    /* 首帧主题：同步注入，不等 onLoad 的异步 setData（深色模式不闪浅色） */
    tClass: theme.rootClass(),
    statusBarHeight: 20,
    /** Tab 入场动画序号：0 = 还没进过（播完整版），之后在 1 / 2 之间轮换（轻量版），见 utils/page-anim.js */
    animSeq: 0,
    /** 入场动画就绪标记（v0.7.31）：false = 根节点挂 pa-hold（块透明），等首屏身份+数据就绪再统一开播 */
    paReady: false,
    /** 切周方向性动画 class（'' = 静止）；由 utils/swipe.js 下发，样式在 app.wxss */
    swipeCls: '',
    loading: true,
    failed: false,
    isAdmin: false,
    isSuper: false,
    /** 临时调课入口（2026-11-28）：只读 auth.login 下发的 profile.canShift，后台改权限后无需发版 */
    canShift: false,
    canEditTimetable: false,
    /** 调课后 5 秒提醒条的排班能力位（同样只读登录下发） */
    canSchedule: false,
    canSpeech: false,
    resyncBar: null,
    /** 辅导员（group_tag='X'）：可跨班查看课表（2026-10 需求） */
    isCounselor: false,
    /** 当前班是否已有课表 —— 由云端同步结果决定（空列表=该班还没有课表 ⇒ 走空态），不再按 classId 写死 */
    hasTimetable: true,
    /** 辅导员/超管：可切换查看的班级列表（class.list 已按 staff_class 过滤）[{id,name,termStart,totalWeeks}] */
    classList: [],
    /** 当前查看/渲染的班级 id（学生=本班；辅导员/超管=所选班） */
    viewClassId: 0,
    /** 辅导员/超管：可跨班查看课表（决定是否渲染切班标签与课表网格） */
    canSwitchClass: false,
    /** 「切换测试账号」模拟态顶部横幅（v1.0.5）：非空即渲染红色护栏条 */
    impersonateBanner: '',
    termStart: '',
    totalWeeks: 18,
    week: 1,
    current: 1,
    currentPeriod: 0,       // 当前正在上的节次号（按设备时间算，0=无）；课程表网格页高亮用

    dates: [],          // [{dow, short, day, isToday, isHoliday, holidayName, isMakeup, isWeekend}]（只含实际显示的天）
    periods: [],        // [{p, label, start}]
    /* 加载骨架的占位行/列（2026-11-14）：periods 还没回来时用 5 行兜底；
       列固定 5（周一~周五），与真实网格同构 —— 见 index.wxml 的 loading 分支注释。
       `skPeriods` 故意做成 [{p}] 形态，好让外层 wx:for 的 wx:key="p" 与真实数据共用。 */
    skPeriods: [{ p: 1 }, { p: 2 }, { p: 3 }, { p: 4 }, { p: 5 }],
    skCells: [1, 2, 3, 4, 5],
    grid: [],           // 5 行 × N 列（N = 实际显示天数，默认周一~周五，周末有课才含周六日）
    dateWidth: 0,       // 日期区总宽（rpx）：供横向滚动容器定宽
    colW: 120,          // 单列宽（rpx）：按显示天数自适应
    rowH: 132,          // 单行高（rpx）：按屏幕高度自适应
    headH: 72,          // 表头高（rpx）
    showScrollHint: false, // 仅在出现周末列（需要横向滚动）时提示
    tip: '',
    // 课表视图：'A'/'B' = 全体课 + 该组课；'' = 无 A/B 组 ⇒ 只看全体课；'ALL' = 手动选「全部」（A+B 全显示）。
    // ⚠️ 默认一律由 applyAuth 按账号自己的组下发，绝不把 'ALL' 当任何账号的默认值（2026-11-15 口径）。
    viewGroup: '',
    /** 左下角入口（视图 + 临时调课合并）的展开态，v0.7.21 需求③ */
    fabMenuOpen: false,
    /** 右下角加课按钮是否可见（2026-10-15）：人人可见，但普通同学只能加个人选修课（限 2 门） */
    fabShow: false,
    /** 悬浮 tabBar 占位（px）：传给弧形菜单做底部让位，避免「临时调课」被遮住 */
    tabbarPx: 49,

    failMsg: '',

    detailShow: false,
    detail: null,

    formShow: false,
    form: null,
    /** 表单模式：'class' = 全班课次（管理员）；'elective' = 个人选修课（人人，最多 2 门，仅自己可见） */
    formMode: 'class',
    /** 2026-12-10：就地软提示（页内态，不落 Storage、不阻断保存、不新增弹层） */
    formHint: null,
    shiftHint: null,

    weekPickerShow: false,
    weekList: [],
    weekBtns: [],
    /** 2026-12-05：课程表单与临时调课多周次共用的周次快捷胶囊 */
    weekQuickKinds: WEEK_QUICK_KINDS,

    /** 2026-12-12 方案2：全学期课程总览抽屉（纯展示，筛选只在内存里做，不写回真源） */
    courseShow: false,
    courseQuery: '',
    /* 2026-12-16 方案2：快筛作用域（all/current/active/elective），与关键词叠加、纯展示派生 */
    courseScope: 'all',
    courseScopeItems: [
      { key: 'all', text: '全部' },
      { key: 'current', text: '本周有课' },
      { key: 'active', text: '未结课' },
      { key: 'elective', text: '选修' }
    ],
    courseAll: [],
    courseRows: [],
    courseTab: 'list',       // list | free
    freeGroup: 'ALL',        // ALL | A | B（空课筛选，与课表 viewGroup 独立）
    freeGroupItems: [
      { key: 'ALL', text: '全部' },
      { key: 'A', text: 'A 组' },
      { key: 'B', text: 'B 组' }
    ],
    freeSlots: [],

    /* 校历（节假日 / 调休 / 调课） */
    calShow: false,
    calLoading: false,
    calHolidays: [],
    calShifts: [],
    holidayForm: { date: '', name: '', kind: 'OFF' },
    shiftForm: { from: '', to: '', note: '' },

    /* ---------- 临时调课（按周生效的课次例外） ---------- */
    shiftShow: false,
    shiftTab: 'week',
    shiftTabs: SHIFT_TABS_ALL,
    shiftSessionLabels: [],

    /* 课程长按四项动作弹层（1.0.8.93）：不再经过弧形菜单，一步到位 */
    cellActionShow: false,
    cellActionSid: 0,
    /** 底部抽屉三档吸附：面板下移 0.5=可见 50%，0.7=可见 30%，0=顶部全开 */
    cellActionDetents: [0.5, 0.7],
    /* 临时调课课次分组筛选：默认全部；全班课（空 group_scope）任何筛选都显示 */
    shiftGroupFilter: 'all',
    shiftGroupFilters: [
      { key: 'all', text: '全部' },
      { key: 'A', text: 'A 组' },
      { key: 'B', text: 'B 组' }
    ],
    shiftPeriodChips: [1, 2, 3, 4, 5],
    /* #10 弧形菜单仅保留左下角 FAB；课程格子不再接 rm* 状态 */
    fmShow: false,
    fmX: 0,
    fmY: 0,
    fmItems: [],
    shiftSessionIndex: 0,
    shiftKind: 'OFF',          // OFF=本周不上；MOVE=改到别的格子
    shiftToDay: 1,
    shiftToPeriod: 1,
    shiftRoom: '',
    shiftRoomOnly: false,
    /* 目标周次（2026-11-09 跨周调课）：labels[0] = 本周（同周改格子），labels[n] = 第 n 周。
     * 选别的周 = 「这一周不上，补到那一周那一个格子」，源周与该课次在目标周的常规课互不影响。 */
    shiftToWeekIndex: 0,
    shiftToWeekLabels: [],
    shiftWeeks: [],            // 多周次模式选中的周次
    shiftWeekBtns: [],
    shiftSaving: false,
    offDays: [],               // 「按日期」里勾选的「不上课」的星期（1-7）
    periodChips: [1, 2, 3, 4, 5],   // 节次选择器（新增/编辑课次表单用）；初值=兜底 5，class.list 回来后按本班 period_time 重算（_syncPeriodCount）

    /* 智能调课 */
    aiText: '',
    aiBusy: false,
    aiError: '',
    aiPrompt: '',
    aiPromptShow: false,
    aiPreview: [],
    aiOps: [],
    aiNotes: '',
    aiWarnings: [],
    aiExamples: [
      '把周三第 5 节的音乐基础改到周五第 1 节',
      '这周四第 3 节不上',
      '周五的课全部不上',
      '周一第 2 节的微课设计与制作改到周二第 4 节'
    ],

    /* 临时调课结果 */
    shiftItems: [],
    /* 调课/撤回浮条：保存成功后 8 秒内可一键撤回上一次调课（2026-11-09 用户要求） */
    undoBar: null,             // { text, sessionIds:[], weeks:[] }

    dayChips: DAYS,
    weekRules: WEEK_RULES,
    saving: false
  },

  onLoad(options) {
    const app = getApp();
    theme.mount(this);   // 深色模式（C-4）：挂 t-light / t-dark 到本页根节点
    // 课表相关的一律用本地常量，不依赖登录返回的 config
    const cw = util.currentWeek(tt.TERM_START, tt.TOTAL_WEEKS) || 1;
    const metrics = (app && typeof app.sheetMetrics === 'function') ? app.sheetMetrics() : null;
    this.setData({
      statusBarHeight: app.globalData.statusBarHeight || 20,
      tabbarPx: (metrics && metrics.tabbarPx) || 49,
      termStart: tt.TERM_START,
      totalWeeks: tt.TOTAL_WEEKS,
      current: cw,
      week: cw
    });
    this._buildWeekList();
  },

  _takePendingShift(app) {
    const g = (app && app.globalData) || {}, p = g._pendingShift || null;
    g._pendingShift = null;
    if (!p) return;
    const sid = Number(p.sid) || 0, key = String(p.key || 'week');
    if (Number.isSafeInteger(sid) && sid > 0 && ['week', 'multi', 'room', 'off', 'list'].indexOf(key) >= 0) {
      this._pendingShiftSid = sid; this._pendingShiftKey = key;
    }
  },
  _consumePendingShift() {
    if (!this._pendingShiftSid) return;
    const sid = this._pendingShiftSid, key = this._pendingShiftKey || 'week';
    this._pendingShiftSid = 0;
    this.setData({ cellActionSid: sid }, () => this.onCellAction({ currentTarget: { dataset: { key } } }));
  },

  onShow() {
    const app = getApp();
    this._takePendingShift(app);
    if (app.track) app.track.pageView('timetable');
    app.setTabBar(1);
    // v0.7.31：不再立即播 —— 等「身份(app.ready) + 首屏数据(loading=false)」就绪、或 READY_MS 兜底超时再统一开播
    pageAnim.playReady(this, getApp());
    let firstCounselor = false;
    const applyAuth = () => {
      const p = (app && app.globalData && app.globalData.profile) || {};
      firstCounselor = p.groupTag === 'X';
      const isSuper = !!(app && app.isSuper && app.isSuper());
      // ⚠️ hasTimetable 不在这里定：它已改由云端同步结果决定（_syncFromCloud 空列表 ⇒ false）。
      //     applyAuth 会在 onShow/重校时反复执行，若在这里按 classId 写死会覆盖同步结论，
      //     且其他班（示例班级B 等）导入课表后会被误拦进空态。
      // 切班条可见范围（2026-10-09）：仅「辅导员」与「超管且处于切换测试账号态」展示；
      // 真实超管（本人、未切换）与学生都不显示，锁定本班。
      // canSwitchClass（周次条 / fab 菜单 / 空态 / 值日名单 classId）仍按 isCounselor || isSuper 放开，
      // 保证真实超管看本班时功能完整（能换周、能临时调课）；**分组默认不看它**（见下方 ownGroup）。
      const switched = !!(app && app.globalData && app.globalData.switched);
      // 默认分组视图（2026-11-15 用户改口径「所有人的账号都是一样，仅显示自己所在的组的课次」）：
      //   · 有 A/B 组 ⇒ 全体课 + 自己组课（班委/副班长不再因角色看到 A+B 两组）；
      //   · 无 A/B 组（辅导员 'X' / 超管 / 未分组班委）⇒ '' = 只看全体课，
      //     与首页「今日/明日课次」的 _filterSessions 口径一致；**绝不回落 'ALL'**（旧实现
      //     正是 `ownGroup || 'ALL'` 让无组账号默认看到 A+B 两组课，用户实锤）。
      //   · 'ALL'（A+B 全显示）只由用户手动点弧形菜单「全部」得到，不作为任何账号的默认。
      // 手动选过组（_groupPicked）后不再被默认值覆盖（手动切换能力保留）。
      const ownGroup = this._defaultViewGroup(p);
      const patch = {
        isAdmin: !!(app && app.isAdmin && app.isAdmin()),
        isSuper: isSuper,
        canShift: !!(p.canShift || isSuper),
        canEditTimetable: !!(p.canEditTimetable || isSuper),
        shiftTabs: (p.canShift || isSuper) ? SHIFT_TABS_ALL : SHIFT_TABS_ROOM,
        canSchedule: !!(p.canSchedule || isSuper),
        canSpeech: !!(p.canSpeech || isSuper),
        isCounselor: firstCounselor,
        canSwitchClass: !!(firstCounselor || isSuper),
        showClassSwitch: !!(firstCounselor || (isSuper && switched)),
        // 2026-12-12：每次套用身份清空总览筛选，模拟态切号不残留上一账号的搜索词
        courseQuery: ''
      };
      if (!this._groupPicked) patch.viewGroup = ownGroup;
      this.setData(patch);
      // 右下角加课按钮可见性（人人可见个人选修课；管理员额外可加全班课次）
      this._recomputeFab();
      // 模拟态护栏（v1.0.5）：身份套用后同步顶部横幅
      impersonate.sync(this);
    };
    applyAuth();
    // 分支①（2026-10）：已启动且班级/身份未变 ⇒ 本地即时渲染 + 后台静默同步，
    // 不再每次切 Tab 都重拉云端并清空网格（避免刷新闪烁）。
    const booted = this._booted;
    const sameClass = booted && Number(this.data.viewClassId) === this._bootedClassId;
    const sameIdentity = booted
      && this._bootedIsCounselor === this.data.isCounselor
      && this._bootedIsSuper === this.data.isSuper;
    if (booted && sameClass && sameIdentity) {
      this.load();                                       // 本地即时渲染（无 loading、无网络）
      if (this._pendingShiftSid && (this._courses || []).length) this._consumePendingShift();
      this._syncFromCloud({ classId: this.data.viewClassId }); // 后台静默同步：不进 loading、不重拉班级列表
    } else {
      this._afterAuth();                                 // 首次 / 切班 / 身份变化：完整流程
    }
    // 登录可能在 onShow 之后才完成：登录就绪后重新套用身份，避免超级管理员编辑入口首屏不显示。
    // 需求⑧：身份从「非辅导员」变成「辅导员」时必须再走一次 _afterAuth 把网格清掉。
    if (app && app.globalData && !app.globalData.authChecked) {
      app.ready().then(() => {
        applyAuth();
        // 🔴 身份就绪后重选班级：首屏若 profile 未就绪，_loadTimetableClasses 拿不到 own(本班)
        // 会回落到 chips[0]（超管列表里可能是 3 班）⇒ 演示态被钉在 3 班真实课表。
        // 这里在 profile 就绪后再跑一次 _afterAuth，确保默认选回本班(104)。
        this._afterAuth();
      });
    }
    // v0.7.32 问题②：切 tab 也做一次节流身份重校；身份变了就重套 + 重建课表
    if (typeof app.recheckAuth === 'function') {
      app.recheckAuth().then((changed) => {
        if (!changed) return;
        applyAuth();
        this._afterAuth();
      }).catch(() => {});
    }
    // 当前节次高亮：回到本页先刷一次 + 排定时器（_ptArr 就绪后定时器才真正排上）
    this._refreshCurrentPeriod();
    this._scheduleCurrentTimer();
  },

  /** 顶部「模拟中」横幅的「恢复本人」（v1.0.5） */
  onRecoverSelf() {
    impersonate.recover();
  },

  /**
   * 需求⑧ 二次升级（2026-10）：课表真源已按班级全量上云，不再按「是否默认课表班」写死拦截 ——
   * 示例班级B 等其他班导入课表后同样要能渲染。学生与辅导员/超管统一走
   * 「class.list 取班级（学生=本班、辅导员/超管=绑定班）→ tt.setClass → 云端同步」，
   * 该班有没有课表由同步结果决定（空列表 ⇒ hasTimetable=false ⇒ 走空态）。
   */
  _afterAuth() {
    this._loadTimetableClasses();
  },

  /** 拉可取班级列表（class.list：学生=本班；辅导员/超管=按 staff_class 过滤的绑定班），默认选中默认课表班或第一个 */
  _loadTimetableClasses() {
    api.classList({}, { toast: false })
      .then((list) => {
        let chips = util.sortClasses(list || []).map(c => ({
          id: Number(c.id), name: c.name, termStart: c.termStart, totalWeeks: c.totalWeeks,
          // 带 periodTime 供节次数用（本班可配到第 6 节等，2026-10-14）
          periodTime: c.periodTime || []
        }));
        // 🔴 模拟态（切换测试账号 / 切换体验版）：生效身份已被替换为目标账号，课表切班条
        //    只能显示目标账号所在班级，杜绝点进真实班级 —— 演示/审核隔离铁律。
        //    后端 class.list 对演示身份已按 is_demo=1 过滤，这里再兜一层：即便后端身份映射
        //    偶发失同步（残留缓存 / 误删映射），前端也绝不把真实班级塞进切班条。
        // ⚠️ 2026-11-14：口径抽到 utils/class-scope.js —— 原实现按 profile.classId 收窄，
        //    而辅导员是全局账号（class_id=0，后端下发「首个绑定班」），
        //    于是超级管理员切到辅导员身份后 5 个班被砍成 1 个（用户报障）。
        //    现在只有「单班身份」才收窄，辅导员保留全部绑定班。
        const gApp = (typeof getApp === 'function') ? getApp() : null;
        chips = classScope.narrowByImpersonation(chips, (gApp && gApp.globalData) || {});
        if (!chips.length) {
          // 清掉 tt 模块可能残留的上一身份/上一班状态，避免课表残影
          const own0 = Number(getApp().globalData.profile && getApp().globalData.profile.classId) || config.TIMETABLE_CLASS_ID;
          tt.setClass(own0);
          this.setData({ loading: false, classList: [], grid: [], dates: [], periods: [], tip: '' });
          return;
        }
        // 🔴 默认选中「自己的班」(profile.classId)，不再写死 3 班：
        // 演示班(104)/辅导员/普通成员进课表页都应默认看本班，切班是显式操作。
        // 旧逻辑写死 TIMETABLE_CLASS_ID=3 ⇒ 演示超管默认看到 3 班真实课表（串班缺陷）。
        const own = Number(getApp().globalData.profile && getApp().globalData.profile.classId) || 0;
        // 🔴 全局「当前查看班级」优先（从班级信息页切班联动）：超管/辅导员在别页切到 104，
        //   课表页也跟着显示 104；其次回落本地 viewClassId（模拟态切班），最后本班。
        const gView = Number(getApp().globalData.viewClassId) || 0;
        const keep = (gView && chips.some(c => c.id === gView)) ? gView
          : (chips.some(c => c.id === Number(this.data.viewClassId)) ? Number(this.data.viewClassId) : false);
        const def = keep ? keep
          : (own && chips.some(c => c.id === own) ? own : chips[0].id);
        const sel = chips.find(c => c.id === def) || chips[0];
        this.setData({
          classList: chips,
          viewClassId: def,
          termStart: sel.termStart || tt.TERM_START,
          totalWeeks: sel.totalWeeks || tt.TOTAL_WEEKS,
          week: Math.min(this.data.week, sel.totalWeeks || tt.TOTAL_WEEKS)
        });
        tt.setClass(def, sel.termStart, sel.totalWeeks);
        // 节次数跟随本班配置（切班时也要跟着变：不同班的大节数可以不同）
        this._syncPeriodCount(def);
        this._buildWeekList();
        this._afterClassPicked();
      })
      .catch(() => { this.setData({ loading: false, failed: true, failMsg: '班级信息加载失败，请检查网络后重试' }); });
  },

  /** 把「当前查看班」的节次数写进 tt 模块，并同步到 data.periodChips（节次选择器） */
  _syncPeriodCount(classId) {
    const cid = Number(classId || this.data.viewClassId) || 0;
    const cls = (this.data.classList || []).find(c => Number(c.id) === cid);
    this._ptArr = (cls && cls.periodTime) || [];   // 节次数起止表（含 start/end），当前节次高亮用
    const n = tt.setPeriods((cls && cls.periodTime) || []);
    const chips = [];
    for (let p = 1; p <= n; p++) chips.push(p);
    this.setData({ periodChips: chips });
    return n;
  },

  /** 选定/切换班级后的统一收尾：强制重新同步该班真源并渲染 */
  _afterClassPicked() {
    this._syncedWeek = 0;   // 换班强制重新同步（_syncFromCloud 按周去重，这里取消去重）
    this._dutyWeek = 0;     // 值日名单也要跟着换班重拉
    // 默认分组由 applyAuth 统一决定（自己那组 / 无组时的「只看全体课」）——这里**不要**再覆盖成 'ALL'，
    // 否则会把「自己所在的组」又冲成全部（用户 2026-11-15 明确要所有账号默认只看本组）。
    // 分支①（2026-10）：标记已启动 + 记录班级/身份，供 onShow 判断是否走本地缓存短路
    this._booted = true;
    this._bootedClassId = Number(this.data.viewClassId);
    this._bootedIsCounselor = this.data.isCounselor;
    this._bootedIsSuper = this.data.isSuper;
    // 2026-12-12：切班/切号重进时清空总览筛选，下一轮 load() 按新班真源重算；
    // 2026-12-16：scope 同步复位，杜绝跨班快筛残留
    this.setData({ loading: true, failed: false, failMsg: '', courseQuery: '', courseScope: 'all' });
    this._recomputeFab();
    this._syncFromCloud({ classId: this.data.viewClassId });
    this._loadPersonal();
    // 当前节次高亮：先按此刻刷新一次，再排定时器到点翻面
    this._refreshCurrentPeriod();
    this._scheduleCurrentTimer();
  },

  /* 当前正在上的节次（课程表网格高亮用）：按设备时间对班级 periodTime 起止判定，返回节次号，0=无 */
  _currentPeriodNow() {
    const pt = this._ptArr || [];
    if (!pt.length) return 0;
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    let hit = 0;
    pt.forEach((x) => {
      const sm = /^(\d{1,2}):(\d{2})$/.exec(x.start || '');
      const em = /^(\d{1,2}):(\d{2})$/.exec(x.end || '');
      if (!sm || !em) return;
      const s = Number(sm[1]) * 60 + Number(sm[2]);
      const e = Number(em[1]) * 60 + Number(em[2]);
      if (s <= nowMin && nowMin < e) hit = Number(x.period) || hit;
    });
    return hit;
  },
  _refreshCurrentPeriod() {
    const cp = this._currentPeriodNow();
    if (cp !== (this.data.currentPeriod || 0)) this.setData({ currentPeriod: cp });
  },
  /* 排下一个翻面时刻：每节的上课点 / 下课点。切走/卸载由 onHide/onUnload 清掉，自身先清旧计时器。 */
  _scheduleCurrentTimer() {
    if (this._curTimer) { clearTimeout(this._curTimer); this._curTimer = null; }
    const pt = this._ptArr || [];
    if (!pt.length) return;
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const off = now.getSeconds() * 1000 + now.getMilliseconds();
    let nextMs = Infinity;
    pt.forEach((x) => {
      const sm = /^(\d{1,2}):(\d{2})$/.exec(x.start || '');
      const em = /^(\d{1,2}):(\d{2})$/.exec(x.end || '');
      if (!sm || !em) return;
      const s = Number(sm[1]) * 60 + Number(sm[2]);
      const e = Number(em[1]) * 60 + Number(em[2]);
      if (s > nowMin) { const f = (s - nowMin) * 60000 - off; if (f < nextMs) nextMs = f; }
      if (e > nowMin) { const f = (e - nowMin) * 60000 - off; if (f < nextMs) nextMs = f; }
    });
    if (!isFinite(nextMs)) return;
    const delay = Math.max(1000, nextMs);
    this._curTimer = setTimeout(() => {
      this._curTimer = null;
      this._refreshCurrentPeriod();
      this._scheduleCurrentTimer();
    }, delay);
  },

  /** 辅导员/超管切班：换一份课表真源（强制重新同步，不走静默缓存） */
  onTimetableClass(e) {
    // 2026-11-14：来源由 chips 的 dataset 改为 class-picker 的 detail.id（两种都认）
    const id = Number((e && e.detail && e.detail.id) ||
      (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id)) || 0;
    if (!id || id === Number(this.data.viewClassId)) return;
    const sel = (this.data.classList || []).find(c => c.id === id);
    if (!sel) return;
    this.setData({
      viewClassId: id,
      termStart: sel.termStart || tt.TERM_START,
      totalWeeks: sel.totalWeeks || tt.TOTAL_WEEKS,
      week: Math.min(this.data.week, sel.totalWeeks || tt.TOTAL_WEEKS)
    });
    tt.setClass(id, sel.termStart, sel.totalWeeks);
    // 节次数按新班级重算（不同班大节数可以不同）
    this._syncPeriodCount(id);
    this._buildWeekList();
    this._afterClassPicked();
  },

  /**
   * 课表真源同步（2026-07-07）：把 `session` 表（班委发布 / 青果导入）拉下来覆盖本地课表。
   *
   * 背景：课表过去**只读本地那份 2026-09-24 硬编码快照**，于是
   *   ① 班委改课表 / 导入课表后页面不变；
   *   ② 同一门课「全体课表」显示一个教室、同步出来显示另一个教室（两个来源打架）。
   * 现在真源统一到云端，本地只当断网兜底。
   *
   * ⚠️ 三条自我保护，缺一个就会出现「课表凭空清空」这类更糟的故障：
   *   · 失败**不阻断**渲染：先本地渲染一份，网络回来再刷新；
   *   · 写盘只在拿到**非空且合法**列表时进行（replaceSessions 内部再校验一次）；
   *   · 同一周内只拉一次（`_syncedWeek`），切周不发请求。
   */
  _syncFromCloud(payload) {
    // 令牌防串班：同步期间再点切班，旧响应回来时令牌已变 ⇒ 直接丢弃。
    // 否则旧班的课次会被 replaceSessions 写进新班的本地缓存（串班污染）。
    const token = (this._syncToken = (this._syncToken || 0) + 1);
    api.courseAllSessions(payload || {}, { toast: false })
      .then((res) => {
        if (token !== this._syncToken) return;    // 过期响应，丢弃
        this._syncedWeek = this.data.week;
        const list = Array.isArray(res) ? res : ((res && res.list) || []);
        // 空/不合法列表不写盘（保留本地兜底），但「该班有没有课表」以云端为准：
        // 空列表 ⇒ hasTimetable=false ⇒ 学生走「课表待接入」、辅导员走「该班还没有课表」空态。
        tt.replaceSessions(list);
        // 临时调课随课表一起下发（2026-11-09）：云端为准整体覆盖本地，
        //   否则换设备 / 重装后「调课结果」为空，用户想撤回却找不到记录。
        if (!Array.isArray(res) && res && Array.isArray(res.sessShifts)) {
          tt.replaceSessShifts(res.sessShifts);
        }
        this.setData({ hasTimetable: list.length > 0 });
        this._recomputeFab();
        this.load();                              // 用当前真源（云端或本地兜底）重渲染
        this._syncCalendarFromCloud();            // 校历随课表一起对账（静默，不影响本次渲染）
      })
      .catch(() => {
        // 失败不阻断渲染：先按本地真源出一份（默认班有种子，其余班为空网格），网络回来再刷
        if (token === this._syncToken) this.load();
      });
  },

  /** 校历云端对账（2026-12-12 静默失效修复）：本地 Storage 只是断网兜底副本。
   *  不发这个请求，普通成员 / 班委 / 换机超管永远看到静态节假日种子与空「暂无调课」。
   *  只从 onCalOpen 与 _syncFromCloud 调用，绝不进 load()（保持 load 纯本地）。 */
  _syncCalendarFromCloud() {
    const token = (this._calSyncToken = (this._calSyncToken || 0) + 1);
    const before = JSON.stringify([tt.holidays(), tt.shifts()]);
    return api.calendarList({}, { toast: false })
      .then((res) => {
        // 代次守卫：并发打开 / 切班时丢弃过期回包；本地刚有写入也丢弃，避免覆盖用户刚加的条目（M5）
        if (token !== this._calSyncToken) return;
        if (before !== JSON.stringify([tt.holidays(), tt.shifts()])) return;
        // 调课允许空数组覆盖（删光调课也要同步）；节假日非空才覆盖（远端未建表时别清空法定节假日种子）
        if (res && Array.isArray(res.shifts)) tt.saveShifts(res.shifts);
        if (res && Array.isArray(res.holidays) && res.holidays.length) tt.saveHolidays(res.holidays);
        // 弹层还开着才刷新弹层；网格角标始终按最新真源重算（两者都同步读刚落盘的本地副本）
        if (this.data.calShow) this._reloadCal();
        this.load();
      })
      .catch(() => { /* 网络失败静默保留本地，不报错、不阻断渲染 */ });
  },

  _buildWeekList() {
    const list = [];
    for (let i = 1; i <= (this.data.totalWeeks || 18); i++) list.push(i);
    this.setData({ weekList: list });
  },

  /** 课表完全本地渲染：不发任何网络请求 */
  load() {
    this.setData({ loading: false, failed: false, failMsg: '' });
    this._holidays = tt.holidays();
    this._shifts = tt.shifts();
    const classCourses = tt.sessionsOfWeek(this.data.week);
    this._courses = classCourses;   // 值日名单 / 调课选择器只看全班课次（不含个人选修课）
    try {
      this._build(this._mergePersonal(classCourses));
    } catch (e) {
      console.error('[timetable] _build failed', e);
      this.setData({ failed: true, failMsg: '课表渲染出错：' + ((e && e.message) || e) });
      return;
    }
    // 临时调课弹层依赖的课次列表 / 周次按钮 / 目标周次跟着本周刷新
    this._syncShiftSessions();
    this._syncShiftWeekBtns();
    this._syncShiftToWeeks();
    this._recomputeFab();
    this.setData({ loading: false });
    // 2026-12-12：总览随每次真源重建（切班/云端同步/切周）一起重算，进度跟随当前周
    this._rebuildCourseOverview();
    this._consumePendingShift();
  },

  /* ---------------- 全学期课程总览（2026-12-12 方案2，纯前端抽屉） ---------------- */
  /** 从当前班真源重算总览；搜索词只作用于展示数组，绝不写回 sessions / personal / shifts */
  _rebuildCourseOverview() {
    let rows = [];
    try {
      rows = courseOverview.aggregateOverview(
        tt.sessions(), this._showPersonal() ? (this._personal || []) : [], tt.sessShifts(),
        this.data.totalWeeks, this.data.week, this.data.viewGroup
      );
    } catch (e) {
      console.error('[timetable] course overview failed', e);
      rows = [];
    }
    this.setData({
      courseAll: rows,
      courseRows: courseOverview.filterOverview(rows, this.data.courseQuery, this.data.courseScope)
    });
  },
  onCourseOpen() {
    if (!this.data.hasTimetable) return;
    // 每次打开都按当下真源重算，并清空上次筛选（切号/切班/模拟态不串课）
    this.setData({ courseQuery: '', courseScope: 'all', courseShow: true });
    this._rebuildCourseOverview();
  },
  onCourseClose() {
    this.setData({ courseShow: false, courseScope: 'all', courseTab: 'list', freeGroup: 'ALL' });
  },
  /** 快筛胶囊：只改展示派生，不动 courseAll 真源；与关键词搜索叠加生效 */
  onCourseScope(e) {
    const key = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || 'all');
    if (key !== 'all' && key !== 'current' && key !== 'active' && key !== 'elective') return;
    this.setData({
      courseScope: key,
      courseRows: courseOverview.filterOverview(this.data.courseAll, this.data.courseQuery, key)
    });
  },
  onCourseInput(e) {
    const q = String((e && e.detail && e.detail.value) || '');
    this.setData({
      courseQuery: q,
      courseRows: courseOverview.filterOverview(this.data.courseAll, q, this.data.courseScope)
    });
  },
  onCourseClear() {
    this.setData({
      courseQuery: '',
      courseRows: courseOverview.filterOverview(this.data.courseAll, '', this.data.courseScope)
    });
  },

  onCourseTab(e) {
    const tab = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.tab) || 'list');
    if (tab !== 'list' && tab !== 'free') return;
    this.setData({ courseTab: tab });
  },
  onFreeGroup(e) {
    const key = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || 'ALL');
    if (key !== 'ALL' && key !== 'A' && key !== 'B') return;
    const base = this._freeBase || { courses: [], dates: this.data.dates || [], periods: this.data.periods || [] };
    this.setData({ freeGroup: key, freeSlots: freeSlots.findFreeSlots(base.courses, base.dates, base.periods, key) });
  },
  onCopyFreeSlot(e) {
    const key = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || '');
    const slot = (this.data.freeSlots || []).filter((s) => s.key === key)[0];
    if (!slot) return;
    const text = freeSlots.buildFreeSlotText(slot, this.data.week);
    wx.setClipboardData({
      data: text,
      success: () => util.toast('空课时段已复制'),
      fail: () => { console.error('[timetable] 复制空课时段失败'); util.toast('复制失败，请手动复制'); }
    });
  },
  /** 点总览里的周次：先关抽屉（fixed 层挡着看不到切周动画），再复用既有切周链 */
  onCourseWeekTap(e) {
    const wk = Number(e.currentTarget.dataset.week);
    this.setData({ courseShow: false });
    if (!(wk >= 1 && wk <= Number(this.data.totalWeeks))) return;
    this.onWeekChange({ detail: { week: wk } });
  },


  /**
   * 值日名单：只在打开课次详情时才按需拉一次。
   * 课表本身不依赖它 —— 请求失败就只不显示名单，页面照常。
   */
  _ensureDuties() {
    const wk = this.data.week;
    if (this._dutyWeek === wk || this._dutyLoading) return;
    this._dutyLoading = true;
    // 辅导员/超管切班查看：把当前选中的班级传给后端（resolveClassId 已收口越权）
    const classId = this.data.canSwitchClass ? (Number(this.data.viewClassId) || 0) : 0;
    api.courseListWeek({ week: wk, classId: classId || undefined }, { toast: false })
      .then((res) => {
        this._dutyLoading = false;
        const list = Array.isArray(res) ? res : ((res && res.list) || []);
        const map = {};
        list.forEach(c => { map[c.sessionId] = (c.duties || []); });
        this._dutyMap = map;
        // 把名单同步回 _courses，保证点开的详情读得到值日名单
        (this._courses || []).forEach(c => {
          c.duties = (map[c.sessionId] || []).map(x => Object.assign({}, x, {
            seqText: x.seq ? String(x.seq) : '·'
          }));
        });
        this._dutyWeek = wk;
        // 🔴 必须再 merge 一次选修课：这里用纯全班课次重建网格会把个人选修课整片抹掉
        //   （表现为「点开任一普通课详情拉值日后，选修课突然消失」，2026-11-11 一并修）。
        this._build(this._mergePersonal(tt.sessionsOfWeek(wk)));
        // 详情正开着：把新拿到的名单回填进去
        if (this.data.detailShow && this.data.detail) {
          const co = (this._courses || []).find(c => Number(c.sessionId) === Number(this.data.detail.sessionId));
          if (co) {
            // co 来自 _courses（不含 progressText），直接回填会把 onCell 刚算好的学期进度清成 '—'
            const pg = courseOverview.progressForCourse(co, tt.sessShifts(), this.data.totalWeeks, this.data.week);
            this.setData({ detail: Object.assign({}, co, { progressText: pg.text }) });
          }
        }
      })
      .catch(() => { this._dutyLoading = false; });
  },

  /** 在已构建的网格里按 sessionId 找课程（一格可能有多节课） */
  _findCell(sessionId) {
    const grid = this.data.grid || [];
    for (const row of grid) {
      for (const cell of row) {
        if (cell && cell.courses) {
          const hit = cell.courses.find(c => Number(c.sessionId) === Number(sessionId));
          if (hit) return hit;
        }
      }
    }
    return null;
  },

  /**
   * 账号的默认分组视图（2026-11-15 用户定「所有人的账号都是一样，仅显示自己所在的组的课次」）。
   * 抽成独立方法供门禁 `check-timetable-own-group.js` 真加载做行为断言。
   *   · A/B 组 ⇒ 该组（含全体课）；
   *   · 无 A/B 组（辅导员 'X'、超管、未分组班委）⇒ '' = 只看全体课。
   * ⚠️ 绝不返回 'ALL'：'ALL' 只由用户手动切弧形菜单「全部」得到。
   */
  _defaultViewGroup(p) {
    const tag = p && p.groupTag;
    return (tag === 'A' || tag === 'B') ? tag : '';
  },

  /**
   * 按「分组视图」过滤：
   *   · 'A' / 'B' = 全体课 + 该组课；
   *   · 'ALL'     = 手动选「全部」时的全班视图（A+B 都显示）——**仅手动可达**；
   *   · ''        = 无组账号，只看全体课，绝不显示任何分组课。
   * ⚠️ 旧实现 `if (!g || g === 'ALL') return courses` 把「无组」和「全部」混为一谈 ⇒
   *    无组账号默认看到 A+B 两组课（副班长 / 辅导员 / 超管实锤），2026-11-15 拆分。
   */
  _filterByGroup(courses) {
    const g = this.data.viewGroup;
    if (g === 'ALL') return courses;
    if (g === 'A' || g === 'B') return courses.filter(c => !c.groupScope || c.groupScope === g);
    return courses.filter(c => !c.groupScope);
  },

  /**
   * 左下角入口（v0.7.21 需求③）：A 组 / B 组 / 临时调课 三行收在一个按钮里。
   * 展开态纯 CSS 过渡（transform + opacity），所以这里只翻一个布尔值，
   * 不锁点击、不等动画 —— 半途再点一下能立刻反向收起。
   */
  onMenuToggle() { this.setData({ fabMenuOpen: !this.data.fabMenuOpen }); },

  /**
   * #10 弧形菜单（2026-11-14）：点左下角按钮 → 从按钮位置**径向展开**。
   * ⚠️ 与「长按格子」那条弧形菜单是**两套独立状态**（fm* / rm*），
   *    两处菜单各开各的，不会互相抢 show。
   * ⚠️ 坐标取触点（视口坐标）；radial-menu 内部是 fixed 定位，同一坐标系 ✓。
   */
  /* ---------------- #10 弧形菜单（长按按住展示 · 拖到按钮松开即选中） ----------------
   * ⚠️ 触摸跟踪放在**页面**：bindlongpress 触发时菜单组件才刚渲染出来，
   *    后续 touchmove/touchend 的事件目标仍是按钮本身，**不会冒泡到组件** ⇒
   *    组件收不到「松手」事件。页面全程监听 touch*，用 selectComponent 转发给组件。
   *    （组件内部做命中判定：moveTo 更新高亮、release 时命中即选中、否则收回。） */
  onFabTouchStart(e) {
    const t = (e && e.touches && e.touches[0]) || (e && e.changedTouches && e.changedTouches[0]) || null;
    this._fabTouch = t ? { x: t.clientX, y: t.clientY } : null;
  },

  onFabTouchMove(e) {
    if (!this.data.fmShow) return;
    const t = (e && e.touches && e.touches[0]) || (e && e.changedTouches && e.changedTouches[0]) || null;
    if (!t) return;
    const comp = this.selectComponent('#rm-fab');
    if (comp && comp.moveTo) comp.moveTo(t.clientX, t.clientY);
  },

  onFabTouchEnd() {
    if (!this.data.fmShow) return;
    const comp = this.selectComponent('#rm-fab');
    if (comp && comp.release) comp.release();
  },

  onFabRadial(e) {
    const t = (e && e.changedTouches && e.changedTouches[0]) || (e && e.touches && e.touches[0]) || null;
    const x = t && typeof t.clientX === 'number' ? t.clientX : 0;
    const y = t && typeof t.clientY === 'number' ? t.clientY : 0;
    /* 🔴 2026-11-14 真机实测：长按事件的 changedTouches **可能为空**（自动化派发、
     *   部分机型也不带触点）⇒ 坐标取到 (0,0) ⇒ 弧形菜单被放到屏幕左上角、
     *   藏在导航栏后面，**用户完全看不到菜单**。
     *   兜底：坐标无效时量按钮自己的矩形，取中心点。 */
    if (!x && !y) {
      const self = this;
      wx.createSelectorQuery()
        .select('.fab-menu-btn')
        .boundingClientRect(function (r) {
          if (!r || !r.width) { console.error('[timetable] 量 FAB 矩形失败，弧形菜单不展开'); return; }
          self._openFabRadial(r.left + r.width / 2, r.top + r.height / 2);
        })
        .exec();
      return;
    }
    this._openFabRadial(x, y);
  },

  _openFabRadial(x, y) {
    const items = [{ key: 'ALL', label: '全部' }, { key: 'A', label: 'A 组' }, { key: 'B', label: 'B 组' }];
    if (this.data.canShift) items.push({ key: 'SHIFT', label: '临时调课' });
    this.setData({ fmShow: true, fmX: x, fmY: y, fmItems: items });
  },

  onFabRadialClose() { this.setData({ fmShow: false }); },

  /** 弧形菜单选中：换组复用 onMenuGroup，进调课复用 onMenuShift */
  onFabSelect(e) {
    const key = String((e && e.detail && e.detail.key) || '');
    this.setData({ fmShow: false });
    if (!key) return;
    if (key === 'SHIFT') { this.onMenuShift(); return; }
    // onMenuGroup 读 e.currentTarget.dataset.key ⇒ 这里造一个同形状的伪事件
    this.onMenuGroup({ currentTarget: { dataset: { key: key } } });
  },

  /** 选 A 组 / B 组：切换视图（不重新请求，直接重建网格）+ 收起菜单 */
  onMenuGroup(e) {
    const key = String(e.currentTarget.dataset.key || '');
    if (!key) return;
      this.setData({ fabMenuOpen: false });
    if (key === this.data.viewGroup) return;
      this._groupPicked = true;
      // 2026-12-12：切组后清空总览筛选并按新分组重算，杜绝 A/B 串课残留；
      // 2026-12-16：scope 一并复位 'all'，防上一组的「本周有课」空态误导
      this.setData({ viewGroup: key, courseQuery: '', courseScope: 'all' });
      // 换组带过渡（需求⑤）：_build 收到 animate=true 时走 FLIP
      this._build(this._mergePersonal(tt.sessionsOfWeek(this.data.week)), true);
      this._rebuildCourseOverview();
    },

  /** 进临时调课（仅超管有这一行）；收起菜单再开弹层，避免两层浮层叠在一起 */
  onMenuShift() {
    this.setData({ fabMenuOpen: false });
    this.onShiftOpen();
  },

  /**
   * 个人选修课只对「看自己的班」的人开放：
   *   · 辅导员（跨班查看）关闭；
   *   · 普通同学（canSwitchClass=false，恒看本班）开放；
   *   · 超管未切换测试账号时开放，切换去看别的班时关闭（避免把本人选修课叠到别人班上）。
   */
  _showPersonal() {
    const d = this.data;
    if (d.isCounselor) return false;
    if (!d.canSwitchClass) return true;
    return !!(d.isSuper && !d.showClassSwitch);
  },

  /** 右下角加课按钮可见性（2026-10-16）：人人可见，且**一律是添加个人选修课**（含超管）。 */
  _recomputeFab() {
    const d = this.data;
    const showPersonal = this._showPersonal();
    this.setData({
      fabShow: !d.loading && !d.isCounselor && showPersonal && (d.isAdmin || d.hasTimetable)
    });
  },

  /** 把个人选修课（仅本人可见）映射成与全班课次同构的网格单元 */
  _personalToCell(p) {
    return {
      key: 'p' + Number(p.id),             // wx:key 用：与全班课次（数字 id）不会撞
      sessionId: 0,                       // 个人课次没有 session 身份，不参与值日 / 调课选择器
      pid: Number(p.id),
      name: p.name,
      room: p.room || '',
      teacher: p.teacher || '',
      weekRule: p.weekRule || 'ALL',
      weeks: p.weeks || '',
      weekText: weekText(p.weeks || ''),
      groupScope: (p.groupTag === 'A' || p.groupTag === 'B') ? p.groupTag : null, // 仅添加者所在组视图显示；旧数据无 group_tag 兜底全显示
      dutyCount: 0,
      duties: [],
      classDate: '',
      shifted: false,
      isHoliday: false,
      holidayName: '',
      movedOut: false,
      movedIn: false,
      shiftToText: '',
      shiftFromText: '',
      dowText: util.weekdayShort(Number(p.dayOfWeek)),
      dayOfWeek: Number(p.dayOfWeek),
      period: Number(p.period),
      bg: PERSONAL_BG,
      fg: PERSONAL_FG,
      flip: '',
      personal: true,                    // 标记：个人选修课（仅本人可见 / 可编辑）
      mine: true
    };
  },

  /** 全班课次 + 个人选修课 合并（选修课带 group_tag → 仅本人所在组视图显示；旧数据无 group_tag 兜底全显示）
   *  🔴 个人选修课也必须按当前周过滤：classCourses 已经过 sessionsOfWeek(wk) 的 matchesWeeks，
   *     但选修课不走那一步。早前这里无条件 concat，导致「上课周次设为 7-10」的选修课
   *     在第 11 周照常显示（2026-11-22 用户实拍）。这里补齐同口径过滤。 */
  _mergePersonal(classCourses) {
    const wk = this.data.week;
    const pc = (this._personal || [])
      .filter(p => tt.matchesWeeks(p.weeks || '', wk))
      .map(p => this._personalToCell(p));
    return classCourses.concat(pc);
  },

  /** 用「当前周全班课次 + 个人选修课」重建网格（个人数据变动后调用） */
  _rebuildWithPersonal() {
    const classCourses = tt.sessionsOfWeek(this.data.week);
    this._courses = classCourses;
    this._build(this._mergePersonal(classCourses));
    this._rebuildCourseOverview();   // 个人选修课增删后总览同步（单一真源重算）
  },

  /** 拉取「我」的个人选修课（仅本人可见），写进 this._personal 并刷新网格 */
  _loadPersonal() {
    if (!this._showPersonal()) { this._personal = []; return Promise.resolve(); }
    return api.electiveList({}, { toast: false })
      .then((r) => {
        this._personal = (r && r.list) || [];
        if (this.data.grid && this.data.grid.length) this._rebuildWithPersonal();
      })
      .catch(() => { this._personal = []; });
  },

  /** 构建「上课周次」多选按钮的选中态（WXML 不支持 .indexOf，改用预计算数组） */
  _syncWeekBtns() {
    const weeks = (this.data.form && this.data.form.weeks) || [];
    const set = new Set(weeks);
    const btns = (this.data.weekList || []).map(n => ({ n, on: set.has(n) }));
    this.setData({ weekBtns: btns });
  },

  /** 个人选修课归属组（A/B）唯一真源：编辑优先该课 groupTag，新增取本人 profile.groupTag；
   *  仅 'A'/'B' 有效，否则 null。与 _personalToCell 的 groupScope 口径同源（M1/M5），
   *  表单初值与实时冲突提示都走这里，杜绝写死 A 组导致的错峰误判。 */
  _electiveGroupOf(p) {
    const profile = (getApp() && getApp().globalData && getApp().globalData.profile) || {};
    const tag = p ? p.groupTag : profile.groupTag;
    return (tag === 'A' || tag === 'B') ? tag : null;
  },

  /** 2026-12-10：课程 / 选修表单就地实时提示。 coursesByWeek 全部来自 tt.sessionsOfWeek，
   *  个人选修沿用 _personalToCell 映射；排除自身（编辑态）防止自报冲突。零网络、零缓存。 */
  _syncFormHint() {
    if (!this.data.formShow || !this.data.form) { this.setData({ formHint: null }); return; }
    const f = this.data.form;
    // 不勾周次 = 每周都上：只按当前周提示，避免 16 周全量铺满提示条
    const weeks = (f.weeks && f.weeks.length) ? f.weeks.slice() : [this.data.week];
    const coursesByWeek = {};
    weeks.forEach((wk) => { coursesByWeek[wk] = tt.sessionsOfWeek(wk); });
    const scope = this.data.formMode === 'elective'
      ? this._electiveGroupOf((this._personal || []).find(x => Number(x.id) === Number(f.electiveId)) || null)
      : (f.courseType === 'GROUP' ? f.groupScope : null);
    this.setData({
      formHint: shiftConflict.shiftConflictHint({
        weeks,
        dayOfWeek: Number(f.dayOfWeek),
        period: Number(f.period),
        groupScope: scope,
        excludeSid: Number(f.sessionId) || 0,
        excludePid: this.data.formMode === 'elective' ? (Number(f.electiveId) || 0) : 0,
        coursesByWeek,
        electives: (this._personal || []).map((p) => this._personalToCell(p)),
        matchesWeeks: tt.matchesWeeks
      })
    });
  },

  /**
   * @param {Array}   courses
   * @param {boolean} [animate] 用 FLIP 过渡换网格（只有 A 组 ⇄ B 组用）。
   *   为什么只有这一个入口开动画：
   *     · 切周已经由 .wk-swipe 那套方向性滑动包着，再叠一层 FLIP 是两段运动打架；
   *     · 首屏 / 重新加载没有「旧位置」可飞（列表还没渲染过，量不到反而会误判成新增）。
   */
  _build(courses, animate) {
    const wk = this.data.week;
    const visible = this._filterByGroup(courses || []);
    const hMap = {};
    (this._holidays || []).forEach(h => { hMap[h.date] = h; });
    const shList = this._shifts || [];
    const md = (ds) => { const p = String(ds || '').split('-'); return p.length === 3 ? (Number(p[1]) + '/' + Number(p[2])) : ''; };

    const datesAll = [];
    const todayStr = new Date().toISOString().slice(0, 10);
    const todayDow = util.todayWeekday();
    for (let d = 1; d <= 7; d++) {
      const ds = util.dateOfWeekDay(this.data.termStart, wk, d);
      const num = ds ? Number(ds.slice(8, 10)) : '';
      const h = ds ? hMap[ds] : null;
      const off = !!(h && h.kind === 'OFF');
      const outShift = ds ? shList.find(s => String(s.from).slice(0, 10) === ds) : null;
      const inShift = ds ? shList.find(s => String(s.to).slice(0, 10) === ds) : null;
      datesAll.push({
        dow: d,
        short: util.weekdayShort(d),
        day: num,
        isToday: !!ds && ds === todayStr && d === todayDow,
        isHoliday: off,
        holidayName: off ? h.name : '',
        isMakeup: !!(h && h.kind === 'MAKEUP'),
        isWeekend: d >= 6,
        // 「按日期调课」里勾选的「这几天不上」——WXML 不支持 indexOf，这里预先算好
        off: (this._offDays || []).indexOf(d) >= 0,
        shiftOutText: outShift ? ('调至 ' + md(outShift.to)) : '',
        shiftInText: inShift ? (md(inShift.from) + ' 调入') : ''
      });
    }

    /*
     * 显示哪些天：默认周一~周五；只要周末（周六 / 周日）有课就补上这两列
     * ——「没课不显示周六日，调课后有课了则显示」（§43 需求④）。
     * ⚠️ 判定按「整周全部课次」(courses) 而非当前分组视图(visible)：否则某一组有周末课、
     *    另一组没有时，切换 A/B 会让网格在 5↔7 列跳变、横向滚动提示忽隐忽现，
     *    连带把下方黄色提醒条顶上顶下（报障：切换 A/B 组黄色提醒位置不一样）。
     *    这也符合 onMenuGroup 的 FLIP 设计——换组只改「哪些格子有内容」，不改行列几何。
     *    仍排除「调出」的课：调出日的课已挪走，不该再撑出一列。
     */
    const hasWeekend = (courses || []).some(c => !c.movedOut && Number(c.dayOfWeek) >= 6);
    const showDows = hasWeekend ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5];
    const colW = showDows.length <= 5
      ? Math.floor(BOARD_INNER / showDows.length)
      : COL_W_WEEKEND;
    const dates = showDows.map(d => datesAll[d - 1]);

    // 左列只显示节次号「1-N」，**不显示上课时间**（用户要求去掉时间行）
    //
    // 🔴 行数口径（2026-10-14 用户实锤后调整）：平时**一天就是五节大课**，
    //   第 6 节是「书香校园」这类 45 分钟短课的特殊时段 —— 若无条件按配置画满，
    //   没有第 6 节课的周次会多出一整行空格子（用户报「多了一节空行」）。
    //   改为：**配置节次数与本周实际最高节次取大者** —— 本周没第 6 节课就不画第 6 行，
    //   一旦有课自动出现。
    //   ⚠️ 判定同样按「整周全部课次」(courses) 而非当前分组视图(visible)，与 hasWeekend 同理：
    //   否则某一组有第6节课、另一组没有时，切组会让网格在 5↔6 行间跳动。
    //   下限钉 1（整周无课时仍显示 1 行骨架，避免出现空白页头）。
    const maxUsedPeriod = (courses || []).reduce((mx, c) => {
      if (c.movedOut) return mx;                 // 调出日的课已挪走，不该撑出这一行
      return Math.max(mx, Number(c.period) || 0);
    }, 0);
    const nPeriods = Math.max(1, tt.periodCount(), maxUsedPeriod);
    const periods = [];
    for (let p = 1; p <= nPeriods; p++) periods.push({ p });

    // 一格多课：grid[p][c] = { empty, dow, period, wk, courses:[] }；列下标 c ↔ showDows[c]
    const grid = [];
    for (let p = 1; p <= nPeriods; p++) {
      grid.push(showDows.map(d => ({ empty: true, dow: d, period: p, wk: d >= 6, courses: [] })));
    }
    const colorOf = (cid) => util.courseColor(Number(cid || 0));
    visible.forEach(c => {
      if (c.movedOut) return; // 调出日的课从原列消失，仅日期表头标注「调至 X/X」
      const p = Number(c.period), d = Number(c.dayOfWeek);
      if (p < 1 || p > nPeriods) return;
      const ci = showDows.indexOf(d);
      if (ci < 0) return;
      const cell = grid[p - 1][ci];
      const col = colorOf(c.courseId);
      // 🔴 2026-11-11 修「已添加的选修课点不动、无法修改」：
      //   早先这里逐字段重建 course 对象，把 _personalToCell() 造好的
      //   personal / pid / mine 三个身份字段整个丢掉，还把 key 写成 sessionId
      //   （选修课恒 0）、用 courseColor() 覆盖了选修课专属配色 ⇒ WXML 的
      //   data-personal / data-pid 渲染成空、data-sid=0，onCell 把它当空格子静默 return。
      //   改为**基于原对象浅拷贝**，身份字段（含以后新增的）一律透传；
      //   其余显式字段保持原口径，普通课渲染零回归。
      cell.courses.push(Object.assign({}, c, {
        key: c.personal ? ('p' + c.pid) : c.sessionId,   // wx:key：个人选修课用 'p'+pid，不与全班课次撞
        sessionId: c.sessionId,
        name: c.name,
        room: c.room,
        teacher: c.teacher,
        weekRule: c.weekRule,
        weeks: c.weeks || '',
        weekText: weekText(c.weeks || ''),
        groupScope: c.groupScope,
        dutyCount: c.dutyCount,
        // 值日名单来自按需请求；没拉到就是空数组，不影响课表本身
        duties: ((this._dutyMap && this._dutyMap[c.sessionId]) || []).map(x => Object.assign({}, x, {
          seqText: x.seq ? String(x.seq) : '·'
        })),
        classDate: c.classDate,
        shifted: !!c.shifted,
        isHoliday: !!c.isHoliday,
        holidayName: c.holidayName || '',
        movedOut: !!c.movedOut,
        movedIn: !!c.movedIn,
        shiftToText: c.shiftToText || '',
        shiftFromText: c.shiftFromText || '',
        dowText: util.weekdayShort(d),
        dayOfWeek: d,
        period: p,
        bg: c.personal ? c.bg : col.bg,                  // 选修课专属配色不被 courseColor 覆盖
        fg: c.personal ? c.fg : col.fg,
        // A 组 ⇄ B 组 FLIP 的内联样式落点（v0.7.21 需求⑤）；wxml 用 style="background:{{co.bg}};{{co.flip}}"
        flip: ''
      }));
    });
    grid.forEach(row => row.forEach(cell => { cell.empty = cell.courses.length === 0; }));

    const grouped = visible.filter(c => c.groupScope);
    const tips = [];
    if (grouped.length) {
      tips.push(this.data.viewGroup === 'ALL'
        ? ('本周有 ' + grouped.length + ' 节分组课（A/B 组）')
        : ('本周有 ' + grouped.length + ' 节分组课（仅对应小组可见）'));
    }
    const offDays = dates.filter(x => x.isHoliday);
    if (offDays.length) tips.push('本周放假：' + offDays.map(x => (x.day + '日 ' + x.holidayName)).join('、'));
    const mkDays = dates.filter(x => x.isMakeup);
    if (mkDays.length) tips.push('调休上班：' + mkDays.map(x => ('周' + x.short + ' ' + x.day + '日')).join('、'));
    // 周末课提示按整周全部课次统计（与 hasWeekend 同口径），保证切换 A/B 时黄条文案/高度稳定
    const wkCourses = (courses || []).filter(c => !c.movedOut && Number(c.dayOfWeek) >= 6);
    if (wkCourses.length) tips.push('本周有 ' + wkCourses.length + ' 节排在周六 / 周日');
    if (shList.length) tips.push('本周有 ' + shList.length + ' 处按天调课');

    this._freeBase = { courses: courses || [], dates, periods };
    const freeOf = (g) => freeSlots.findFreeSlots(this._freeBase.courses, dates, periods, g);
    const patch = () => ({
      dates,
      periods,
      grid,
      colW,
      dateWidth: showDows.length * colW,
      showScrollHint: showDows.length > 5,
      tip: tips.join('  ·  '),
      courseTab: 'list',
      freeGroup: 'ALL',
      freeSlots: freeOf('ALL')
    });

    if (!animate) { this.setData(patch(), () => this._fitHeight()); return; }

    /*
     * A 组 ⇄ B 组：网格整体重建（onMenuGroup 里直接 _build，不重新请求），
     * 用 FLIP 让**两个视图都有的课**（全体课）飞到新位置，只在目标视图出现的课从下方淡入。
     * 位置只用 top —— 课表主体是 scroll-x，横向偏移不在过渡范围内；而且换组只改变
     * 「哪些格子有内容」，不改变行列几何（除非本组课多出一列周末，那时横向是跳变的，
     * 这是横向滚动容器本身的限制，不在这条过渡的职责里）。
     *
     * ⚠️ 已知取舍：离场块是**瞬时移除**。网格没有「行高」可塌缩（把单个格子的高度塌掉会把
     *    同一行其余格子一起拉开），而 max-height 并集渲染要把新旧两套 grid 拼成一张，
     *    代价远大于收益。观众要看到的是「留下来的课在飞、新来的课在长」，这一条已经满足。
     */
    const lt = listTransition;
    const tk = (this._ttFlipToken = (this._ttFlipToken || 0) + 1);
    // 新对象一律带 flip=''，避免上一次的残留样式跟着重建的对象一起渲染
    grid.forEach((row) => row.forEach((cell) => (cell.courses || []).forEach((co) => { co.flip = ''; })));

    lt.flip(this, {
      sel: '.tt-cell:not(.personal)[data-sid]', key: 'sessionId', field: 'flip',
      guard: () => this._ttFlipToken === tk,
      rows: () => {
        const out = [];
        grid.forEach((row) => row.forEach((cell) => (cell.courses || []).forEach((co) => out.push(co))));
        return out;
      },
      patch,
      after: () => {
        if (this._ttFlipToken !== tk) return;
        grid.forEach((row) => row.forEach((cell) => (cell.courses || []).forEach((co) => { co.flip = ''; })));
        this.setData({ grid });
        this._fitHeight();
      }
    });
  },

  /**
   * 自适应屏幕高度：量出课表顶部在屏幕中的位置，把剩下的高度平分给 5 行。
   * 行高夹在 [104, 168]rpx —— 太矮课名挤成一条线，太高就得滚动。
   * 登录态/网络都不依赖，纯本地计算；测不到（节点未渲染）就保持默认 rowH。
   */
  _fitHeight() {
    let win = null;
    try {
      win = (typeof wx.getWindowInfo === 'function') ? wx.getWindowInfo() : wx.getSystemInfoSync();
    } catch (e) { win = null; }
    if (!win || !win.windowWidth || !win.windowHeight) return;
    // 查询接口在部分环境（单测桩 / 低版本基础库）不完整，取不到就保持默认行高
    if (typeof this.createSelectorQuery !== 'function') return;
    const ratio = 750 / win.windowWidth;              // 1px = ?rpx
    const viewH = win.windowHeight * ratio;           // 视口高（rpx）
    const headH = this.data.headH || 72;
    const reserve = 206;                              // 底部：提示语 + 悬浮按钮 + 底栏让位（rpx；第 6 轮底栏缩小后 220→206）
    try {
      const q = this.createSelectorQuery();
      const sel = q && q.select ? q.select('.tt-board') : null;
      if (!sel || typeof sel.boundingClientRect !== 'function') return;
      sel.boundingClientRect((rect) => {
        if (!rect) return;
        const boardTop = rect.top * ratio;
        let rowH = Math.floor((viewH - boardTop - reserve - headH) / 5);
        rowH = Math.max(104, Math.min(rowH, 168));
        if (rowH !== this.data.rowH) this.setData({ rowH });
      }).exec();
    } catch (e) { /* 测量失败：保持默认行高，不影响课表渲染 */ }
  },

  /* ---------------- 校历：节假日 / 调休 / 调课 ----------------
   * 课表读的是本地副本，所以这里改动也先落本地（立刻生效），
   * 再尽力同步到数据库 —— 值日生成读的是库里那份，同步失败要提示。
   */
  onCalOpen() {
    if (!this.data.hasTimetable) return;
    const total = this.data.totalWeeks;
    this.setData({
      calShow: true,
      calLoading: false,
      calHolidays: decorateCalList(tt.holidays(), 'date', '', total),
      calShifts: decorateCalList(tt.shifts(), 'from', 'to', total)
    });
    this._syncCalendarFromCloud();   // 先本地即时渲染零白屏，再静默拉云端覆盖
  },
  onCalClose() { this.setData({ calShow: false }); },
  _reloadCal() {
    const total = this.data.totalWeeks;
    this.setData({
      calHolidays: decorateCalList(tt.holidays(), 'date', '', total),
      calShifts: decorateCalList(tt.shifts(), 'from', 'to', total)
    });
    return Promise.resolve();
  },
  /**
   * 校历条目一键跳周（2026-12-11 方案3）：先关弹层（fixed 层挡着看不到课表在动），
   * 再走既有 onWeekChange 切周链（含边界回弹）；jumpWeek=0 的超范围条目直接忽略，不误跳。
   */
  onCalJump(e) {
    const wk = Number(e.currentTarget.dataset.week);
    this.setData({ calShow: false });
    if (!(wk >= 1 && wk <= Number(this.data.totalWeeks))) return;
    this.onWeekChange({ detail: { week: wk } });
  },
  /** 本地改动已生效，同步数据库失败时明确告知（值日生成读的是库里那份校历） */
  _syncWarn() {
    return () => util.toast('已本地保存，但同步服务端失败');
  },
  _syncOk() { util.toast('已保存'); },

  onHolidayPick(e) { this.setData({ 'holidayForm.date': e.detail.value }); },
  onHolidayName(e) { this.setData({ 'holidayForm.name': e.detail.value }); },
  onHolidayKind(e) { this.setData({ 'holidayForm.kind': e.currentTarget.dataset.value }); },
  onHolidaySave() {
    if (!this.data.isSuper) return;
    const f = this.data.holidayForm;
    if (!f.date) { util.toast('请选择日期'); return; }
    const date = String(f.date).slice(0, 10);
    const item = { date, name: String(f.name || '').trim() || '节假日', kind: f.kind === 'MAKEUP' ? 'MAKEUP' : 'OFF' };
    const list = tt.holidays().filter(h => String(h.date).slice(0, 10) !== date);
    list.push(item);
    list.sort((a, b) => (a.date < b.date ? -1 : 1));
    tt.saveHolidays(list);
    this.setData({ 'holidayForm.date': '', 'holidayForm.name': '' });
    this._reloadCal().then(() => this.load());
    api.saveHoliday({ date: item.date, name: item.name, kind: item.kind }, { toast: false })
      .then(() => this._syncOk())
      .catch(this._syncWarn());
  },
  onHolidayDel(e) {
    if (!this.data.isSuper) return;
    const date = String(e.currentTarget.dataset.date).slice(0, 10);
    util.confirm('删除后该日恢复正常上课', '删除节假日').then(ok => {
      if (!ok) return;
      tt.saveHolidays(tt.holidays().filter(h => String(h.date).slice(0, 10) !== date));
      this._reloadCal().then(() => this.load());
      api.removeHoliday({ date }, { toast: false })
        .then(() => this._syncOk())
        .catch(this._syncWarn());
    });
  },

  onShiftFrom(e) { this.setData({ 'shiftForm.from': e.detail.value }); },
  onShiftTo(e) { this.setData({ 'shiftForm.to': e.detail.value }); },
  onShiftNote(e) { this.setData({ 'shiftForm.note': e.detail.value }); },
  onShiftSave(e) {
    // 校历弹层里的写入口仅超管可见；JS 侧再守一道。临时调课弹层仍供班委使用（canShift），
    // 两者靠 data-cal 区分，不能一刀切成 isSuper 否则误伤既有临时调课能力。
    if (!this.data.isSuper && e && e.currentTarget && e.currentTarget.dataset.cal) return;
    const f = this.data.shiftForm;
    if (!f.from || !f.to) { util.toast('请选择调出 / 调入日期'); return; }
    const item = {
      id: Date.now(),
      _local: true,          // 本地自增 id，库里没有对应记录，删除时只能按 from_date 匹配
      week: this.data.week,
      from: String(f.from).slice(0, 10),
      to: String(f.to).slice(0, 10),
      note: String(f.note || '')
    };
    const list = tt.shifts().filter(s => String(s.from).slice(0, 10) !== item.from);
    list.push(item);
    tt.saveShifts(list);
    this.setData({ shiftForm: { from: '', to: '', note: '' } });
    // 调出日如果不在当前周，先跳到那一週，超管才能立刻看到「原列消失 + 调入日出现」
    const fw = tt.weekOfDate(item.from);
    this._reloadCal().then(() => {
      if (Number(fw) >= 1 && Number(fw) <= this.data.totalWeeks && Number(fw) !== this.data.week) {
        this.setData({ week: Number(fw) });
      }
      this.load();
    });
    // 服务端防呆（v0.7.16）：跨周调课返回 needConfirm，弹确认后带 confirm=true 重发
    const doSave = (confirmed) => api.saveShift(
      { from: item.from, to: item.to, note: item.note, confirm: confirmed === true },
      { toast: false }
    ).then((r) => {
      if (r && r.needConfirm) {
        util.confirm(r.message, '跨周调课').then(ok => { if (ok) doSave(true); });
        return;
      }
      util.toast('已保存，值日请重新生成');
    }).catch(this._syncWarn());
    doSave(false);
  },
  onShiftDel(e) {
    if (!this.data.isSuper && e && e.currentTarget && e.currentTarget.dataset.cal) return;
    const id = Number(e.currentTarget.dataset.id);
    util.confirm('取消后该日恢复原课表', '取消调课').then(ok => {
      if (!ok) return;
      const hit = tt.shifts().find(s => Number(s.id) === id);
      tt.saveShifts(tt.shifts().filter(s => Number(s.id) !== id));
      this._reloadCal().then(() => this.load());
      // 本地新建的调课没有库里的 id，只能按 from_date 删
      api.removeShift(hit && hit._local ? { from: hit.from } : { id: id }, { toast: false })
        .then(() => this._syncOk())
        .catch(this._syncWarn());
    });
  },

  /* ---------------- 临时调课（按周生效的课次例外） ----------------
   * 与「校历 · 按天整体调课」的分工：
   *   校历 → 某一天整体挪走（day_shift），影响这一天所有课次；
   *   这里 → 某节课这一周例外（session_shift），只动被点名的那节课。
   * 两者正交、可叠加，都由 common/week.js 的 resolveSlot 统一解释。
   * 写入策略是**先服务端后本地**：服务端还要同步值日、退回已发布的草稿，
   * 本地抢先改会让超管看到一张与真实入库不一致的课表。
   * ------------------------------------------------------------ */

  onShiftOpen() {
    this._syncShiftSessions();
    this._syncShiftWeekBtns();
    this._syncShiftToWeeks();
    this._loadShiftItems();
    this._loadAiPrompt();
    const roomOnlyForced = !this.data.canShift && this.data.canEditTimetable;
    this.setData({ shiftShow: true, shiftRoomOnly: roomOnlyForced, shiftRoom: '' });
    this._syncShiftHint();
  },

  onShiftClose() { this.setData({ shiftShow: false }); },

  onShiftTab(e) {
    const key = e.detail.key;
    this.setData({ shiftTab: key }, () => {
      if (key === 'week' || key === 'multi') this._syncShiftHint();
    });
    if (key === 'list') this._loadShiftItems();
    if (key === 'ai') this._loadAiPrompt();
  },

  /** 本周可选课次（picker 用）。按 A/B 筛选，全班课（空 group_scope）三种筛选都显示 */
  _syncShiftSessions() {
    const filter = this.data.shiftGroupFilter || 'all';
    const list = (this._courses || []).slice()
      .filter(c => !c.movedOut && !c.movedIn &&
        (filter === 'all' || !c.groupScope || c.groupScope === 'ALL' || c.groupScope === filter)) // 调入/调出是显示层产物，不进调课选择器
      .sort((a, b) => (a.dayOfWeek - b.dayOfWeek) || (a.period - b.period));
    this._shiftSessions = list;
    const labels = list.map(c => '周' + util.weekdayShort(c.dayOfWeek) + ' 第' + c.period + '节 · '
      + c.name + (c.groupScope ? '（' + c.groupScope + ' 组）' : '（全班课）'));
    let idx = Number(this.data.shiftSessionIndex) || 0;
    if (idx >= list.length) idx = 0;
    this.setData({ shiftSessionLabels: labels, shiftSessionIndex: idx });
  },

  onShiftGroupFilter(e) {
    const key = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || 'all');
    this.setData({ shiftGroupFilter: key, shiftSessionIndex: 0 });
    this._syncShiftSessions();
    this._syncShiftHint();
  },

  onShiftPickSession(e) {
    this.setData({ shiftSessionIndex: Number(e.detail.value) }, () => this._syncShiftHint());
  },
  onShiftKind(e) {
    this.setData({ shiftKind: e.detail.key }, () => this._syncShiftHint());
  },
  onShiftToDay(e) {
    this.setData({ shiftToDay: Number(e.currentTarget.dataset.value) }, () => this._syncShiftHint());
  },
  onShiftToPeriod(e) {
    this.setData({ shiftToPeriod: Number(e.currentTarget.dataset.value) }, () => this._syncShiftHint());
  },
  onShiftRoomInput(e) {
    this.setData({ shiftRoom: String((e && e.detail && e.detail.value) || '').slice(0, 32) }, () => this._syncShiftHint());
  },
  onShiftRoomOnlyToggle(e) {
    const on = !!(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.on === '1');
    this.setData({ shiftRoomOnly: on }, () => this._syncShiftHint());
  },

  /** 目标周次下拉：0 = 本周（同周改格子），n = 第 n 周 */
  _syncShiftToWeeks() {
    const cur = Number(this.data.week) || 1;
    const total = Number(this.data.totalWeeks) || 18;
    const labels = ['本周（第 ' + cur + ' 周）'];
    for (let i = 1; i <= total; i += 1) labels.push('第 ' + i + ' 周');
    let idx = Number(this.data.shiftToWeekIndex) || 0;
    if (idx > total) idx = 0;
    this.setData({ shiftToWeekLabels: labels, shiftToWeekIndex: idx });
  },

  onShiftToWeek(e) {
    this.setData({ shiftToWeekIndex: Number(e.detail.value) }, () => this._syncShiftHint());
  },

  _targetSession() {
    const list = this._shiftSessions || [];
    return list[Number(this.data.shiftSessionIndex) || 0] || null;
  },

  /** 2026-12-10：调课弹层就地实时提示（仅 MOVE 有意义；OFF 是移除，不产生新冲突）。
   *  单周 / 多周 / 跨周 MOVE 都按目标周调用同一纯函数；跨周调入调出已由 sessionsOfWeek 解析。 */
  _syncShiftHint() {
    const s = this._targetSession();
    if (!s || this.data.shiftKind !== 'MOVE') { this.setData({ shiftHint: null }); return; }
    let weeks;
    let excludeSid = Number(s.sessionId) || 0;
    if (this.data.shiftTab === 'multi') {
      weeks = (this.data.shiftWeeks || []).slice();
    } else {
      const pick = Number(this.data.shiftToWeekIndex) || 0;
      // 跨周调课语义是「补课而非搬家」：目标周该课次原有常规课仍在上，
      // 不能因为排除自身而把它跳过，否则真实撞课反报「当前空闲」。
      if (pick > 0 && pick !== Number(this.data.week)) excludeSid = 0;
      weeks = [pick > 0 ? pick : this.data.week];
    }
    if (!weeks.length) { this.setData({ shiftHint: null }); return; }
    const coursesByWeek = {};
    weeks.forEach((wk) => { coursesByWeek[wk] = tt.sessionsOfWeek(wk); });
    this.setData({
      shiftHint: shiftConflict.shiftConflictHint({
        weeks,
        dayOfWeek: Number(this.data.shiftToDay),
        period: Number(this.data.shiftToPeriod),
        groupScope: s.groupScope,
        excludeSid,
        excludePid: 0,
        coursesByWeek,
        electives: (this._personal || []).map((p) => this._personalToCell(p)),
        matchesWeeks: tt.matchesWeeks
      })
    });
  },

  /* ---------------- 课程长按四项动作弹层（1.0.8.93） ----------------
   * 用户口径：长按直接进「仅本周调 / 多个周次 / 本周不上 / 编辑课程」，
   * 不再先弹三项弧形菜单再点一次。左下角 FAB 的弧形菜单保持原样。 */
  onCellLongPress(e) {
    if (e.currentTarget.dataset.personal) return;   // 个人选修课不参与临时换教室 / 调课
    if (!this.data.canShift && !this.data.canEditTimetable) {
      util.toast('你没有修改课表权限，请联系管理员开通'); return;
    }
    const sid = Number(e.currentTarget.dataset.sid);
    if (!sid) { util.toast('这个格子没有课，长按无效'); return; }
    this.setData({ cellActionShow: true, cellActionSid: sid });
  },

  onCellActionClose() { this.setData({ cellActionShow: false }); },

  onCellAction(e) {
    const key = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || '');
    const isWeek = key === 'week';
    const sid = Number(this.data.cellActionSid);
    this.setData({ cellActionShow: false });
    if (!key || !sid) return;
    const course = (this._courses || []).find(c => Number(c.sessionId) === sid);
    if (!course) { util.toast('没找到这节课，请刷新后再试'); return; }

    if (key === 'list') {
      this.onShiftOpen();
      this.setData({ shiftTab: 'list' });
      this._loadShiftItems();
      return;
    }
    if (key === 'edit') {
      if (course.movedIn) { util.toast('这是调课产生的临时显示，请在调课结果里撤销'); return; }
      this.setData({ detailShow: true, detail: course });
      return;
    }
    if (key === 'room') {
      if (course.movedIn) { util.toast('这是调课产生的临时显示，请在调课结果里撤销'); return; }
      this.setData({ shiftRoomOnly: true, shiftRoom: course.room || '' });
    } else {
      this.setData({ shiftRoomOnly: false, shiftRoom: '' });
    }

    // 先把筛选切到这节课所在分组，避免用户先前选了 A 却长按了 B 课导致定位不到
    this.setData({ shiftGroupFilter: course.groupScope || 'all', shiftSessionIndex: 0 });
    this._syncShiftSessions();
    this._syncShiftWeekBtns();
    this._syncShiftToWeeks();
    const idx = (this._shiftSessions || []).findIndex(s => Number(s.sessionId) === sid);
    if (idx < 0) { util.toast('这节课不在本周课次里，不能调课'); return; }
    this.setData({
      shiftShow: true,
      shiftTab: key === 'room' ? 'week' : (isWeek ? 'week' : (key === 'multi' ? 'multi' : 'week')),
      shiftSessionIndex: idx,
      shiftKind: key === 'off' ? 'OFF' : 'MOVE',
      shiftToWeekIndex: 0
    });
    this._syncShiftHint();
  },

  /** 统一提交：成功后落本地并刷新课表；服务端告警（撞车等）用弹窗说清楚 */
  _applyShift(payload, localItems, tipText, undoInfo) {
    if (this.data.shiftSaving) return;
    this.setData({ shiftSaving: true });
    api.shiftSet(payload, { toast: false })
      .then((r) => {
        this.setData({ shiftSaving: false });
        tt.upsertSessShifts(localItems || []);
        this._offDays = [];
        this.load();
        this._loadShiftItems();
        const warns = (r && r.warnings) || [];
        if (warns.length) {
          wx.showModal({
            title: '已保存，但有提醒',
            content: warns.join('\n'),
            showCancel: false,
            confirmColor: '#3370FF'
          });
        } else {
          util.toast(tipText + ((r && r.resetPublish) ? '（需重新发布值日）' : ''));
        }
        this._showUndoBar(undoInfo, tipText);
        this._showResyncBar(r);
      })
      .catch((e) => {
        this.setData({ shiftSaving: false });
        util.toast((e && e.errMsg) || '同步服务端失败，未生效');
      });
  },

  /* 调课刚保存后的「撤回」浮条（2026-11-09）：误调是最高频事故，
   * 结果 tab 里的撤销太深，这里给 8 秒的可撤销窗口。 */
  _showUndoBar(info, tipText) {
    if (this._undoTimer) { clearTimeout(this._undoTimer); this._undoTimer = null; }
    if (!info || !info.sessionIds || !info.sessionIds.length
      || !info.weeks || !info.weeks.length) {
      this.setData({ undoBar: null });
      return;
    }
    this.setData({
      undoBar: { text: tipText || '调课已生效', sessionIds: info.sessionIds, weeks: info.weeks }
    });
    this._undoTimer = setTimeout(() => {
      this._undoTimer = null;
      this.setData({ undoBar: null });
    }, 8000);
  },

  /** 调课成功后 5 秒可点击的重排提醒条：点击才按当前游标重排值日/演讲 */
  _showResyncBar(r) {
    const info = (r && r.resync) || null;
    if (this._resyncTimer) { clearTimeout(this._resyncTimer); this._resyncTimer = null; }
    if (!info || (!info.dutyNoticeId && !info.speechNoticeId)) {
      this.setData({ resyncBar: null });
      return;
    }
    this.setData({
      resyncBar: {
        text: '调课已生效，可同步更新排班',
        dutyNoticeId: Number(info.dutyNoticeId) || 0,
        speechNoticeId: Number(info.speechNoticeId) || 0
      }
    });
    this._resyncTimer = setTimeout(() => {
      this._resyncTimer = null;
      this.setData({ resyncBar: null });
    }, 5000);
  },

  onResyncBarClose() {
    if (this._resyncTimer) { clearTimeout(this._resyncTimer); this._resyncTimer = null; }
    this.setData({ resyncBar: null });
  },

  /** 一次点击依次重排值日/演讲；无对应能力位时后端 40003，跳过即可 */
  onResyncBar() {
    if (this._resyncing) return;
    const bar = this.data.resyncBar;
    if (!bar) return;
    const jobs = [];
    if (this.data.canSchedule && bar.dutyNoticeId) jobs.push({ kind: 'duty', noticeId: bar.dutyNoticeId });
    if (this.data.canSpeech && bar.speechNoticeId) jobs.push({ kind: 'speech', noticeId: bar.speechNoticeId });
    if (!jobs.length) { util.toast('你没有排班权限，无法更新排班'); return; }
    if (this._resyncTimer) { clearTimeout(this._resyncTimer); this._resyncTimer = null; }
    this._resyncing = true;
    this.setData({ resyncBar: null });
    const done = (i) => {
      if (i >= jobs.length) {
        this._resyncing = false;
        util.toast('已按当前序号更新排班');
        return;
      }
      const job = jobs[i];
      api.scheduleResync(job, { toast: false })
        .then(() => done(i + 1))
        .catch((e) => {
          // 40003 = 该类排班权不在本账号上；跳过，不阻断另一类
          if (e && e.errCode === 40003) { done(i + 1); return; }
          this._resyncing = false;
          util.toast((e && e.errMsg) || '同步排班失败');
        });
    };
    done(0);
  },

  onShiftUndoBarClose() {
    if (this._undoTimer) { clearTimeout(this._undoTimer); this._undoTimer = null; }
    this.setData({ undoBar: null });
  },

  onShiftUndoBar() {
    const bar = this.data.undoBar;
    if (!bar) return;
    if (this._undoTimer) { clearTimeout(this._undoTimer); this._undoTimer = null; }
    this.setData({ undoBar: null });
    const ids = (bar.sessionIds || []).slice();
    const wks = (bar.weeks || []).slice();
    if (!ids.length || !wks.length) return;
    api.shiftRemove({ sessionIds: ids, weeks: wks }, { toast: false })
      .then(() => {
        tt.removeSessShifts(ids, wks);
        this.load();
        this._loadShiftItems();
        util.toast('已撤回');
      })
      .catch(err => util.toast((err && err.errMsg) || '撤回失败'));
  },

  /** ① 本周调整：只改第 this.data.week 周（可选「调到别的周」） */
  onShiftApplyWeek() {
    const s = this._targetSession();
    if (!s) { util.toast('请先选择课次'); return; }
    const wk = this.data.week;
    const roomOnly = !!this.data.shiftRoomOnly;
    const room = String(this.data.shiftRoom || '').trim().slice(0, 32);
    if (roomOnly && !room) { util.toast('请填写临时教室'); return; }
    const move = this.data.shiftKind === 'MOVE' || roomOnly;
    const toDay = (move && !roomOnly) ? this.data.shiftToDay : null;
    const toPeriod = (move && !roomOnly) ? this.data.shiftToPeriod : null;
    // 目标周次：0 = 本周（同周改格子）；n = 第 n 周（把这次课补到那一周）
    const pick = Number(this.data.shiftToWeekIndex) || 0;
    const toWeek = (move && !roomOnly && pick > 0) ? pick : null;
    const note = roomOnly ? '临时换教室' : '手动调课';
    let tip;
    if (roomOnly) tip = '本周已临时换到 ' + room;
    else if (!move) tip = '已设为本周不上';
    else if (toWeek && toWeek !== wk) {
      tip = '已调到第 ' + toWeek + ' 周 周' + util.weekdayShort(toDay) + '第 ' + toPeriod + ' 节';
    } else tip = '已改到 周' + util.weekdayShort(toDay) + '第 ' + toPeriod + ' 节';
    this._applyShift(
      { week: wk, sessionIds: [s.sessionId], kind: move ? 'MOVE' : 'OFF', toDay, toPeriod, toWeek, toRoom: room || null, note },
      [{
        sessionId: s.sessionId, week: wk, kind: move ? 'MOVE' : 'OFF',
        toDay, toPeriod, toWeek, toRoom: room || null, note
      }],
      tip,
      { sessionIds: [s.sessionId], weeks: [wk] }
    );
  },

  /* ② 多周次：同一个课次一次改好几周 */
  _syncShiftWeekBtns() {
    const set = {};
    (this.data.shiftWeeks || []).forEach(n => { set[n] = 1; });
    this.setData({
      shiftWeekBtns: (this.data.weekList || []).map(n => ({
        n, on: !!set[n], cur: n === this.data.week
      }))
    });
  },

  onToggleShiftWeek(e) {
    const wk = Number(e.currentTarget.dataset.week);
    const cur = (this.data.shiftWeeks || []).slice();
    const i = cur.indexOf(wk);
    if (i >= 0) cur.splice(i, 1); else cur.push(wk);
    cur.sort((a, b) => a - b);
    this.setData({ shiftWeeks: cur });
    this._syncShiftWeekBtns();
    this._syncShiftHint();
  },

  onShiftApplyMulti() {
    const s = this._targetSession();
    if (!s) { util.toast('请先选择课次'); return; }
    const weeks = this.data.shiftWeeks || [];
    if (!weeks.length) { util.toast('请选择要调整的周次'); return; }
    const roomOnly = !!this.data.shiftRoomOnly;
    const room = String(this.data.shiftRoom || '').trim().slice(0, 32);
    if (roomOnly && !room) { util.toast('请填写临时教室'); return; }
    const move = this.data.shiftKind === 'MOVE' || roomOnly;
    const toDay = (move && !roomOnly) ? this.data.shiftToDay : null;
    const toPeriod = (move && !roomOnly) ? this.data.shiftToPeriod : null;
    const note = roomOnly ? '多周临时换教室' : '多周次调课';
    this._applyShift(
      { weeks, sessionIds: [s.sessionId], kind: move ? 'MOVE' : 'OFF', toDay, toPeriod, toRoom: room || null, note },
      weeks.map(wk => ({
        sessionId: s.sessionId, week: wk, kind: move ? 'MOVE' : 'OFF',
        toDay, toPeriod, toRoom: room || null, note
      })),
      roomOnly ? ('已应用到 ' + weeks.length + ' 周（教室：' + room + '）') : ('已应用到 ' + weeks.length + ' 周'),
      { sessionIds: [s.sessionId], weeks: weeks.slice() }
    );
  },

  /* ③ 按日期：这几天不上 / 某天调到另一天 */
  onToggleOffDay(e) {
    const d = Number(e.currentTarget.dataset.dow);
    const cur = (this._offDays || []).slice();
    const i = cur.indexOf(d);
    if (i >= 0) cur.splice(i, 1); else cur.push(d);
    cur.sort((a, b) => a - b);
    this._offDays = cur;
    this.setData({ offDays: cur });
    this._build(this._courses || []);
  },

  onApplyDateOff() {
    const days = this.data.offDays || [];
    if (!days.length) { util.toast('请先选择要取消的日期'); return; }
    const wk = this.data.week;
    const dates = days.map(d => util.dateOfWeekDay(this.data.termStart, wk, d));
    // 本地那份要按**课次原本的星期**筛（与服务端 dates 展开口径一致），
    // 不能用已套过临时调课的 _courses，否则两边会算出不同的课次。
    const local = [];
    tt.sessions().forEach((s) => {
      if (days.indexOf(Number(s.day)) < 0) return;
      if (!tt.matchesWeeks(s.weeks, wk)) return;
      local.push({ sessionId: s.id, week: wk, kind: 'OFF', note: '按日期取消' });
    });
    this._applyShift(
      { dates, kind: 'OFF', note: '按日期取消' },
      local,
      '已取消 ' + days.length + ' 天的课',
      { sessionIds: local.map(x => x.sessionId), weeks: [wk] }
    );
  },

  /* ④ 智能调课 */
  _loadAiPrompt() {
    if (this.data.aiPrompt) return;
    api.aiShiftPrompt({}, { toast: false })
      .then(r => this.setData({ aiPrompt: (r && r.prompt) || '' }))
      .catch(() => {});
  },

  onAiText(e) { this.setData({ aiText: e.detail.value, aiError: '' }); },
  onAiExample(e) {
    this.setData({ aiText: String(e.currentTarget.dataset.text || ''), aiError: '' });
  },
  onAiPromptShow() { this.setData({ aiPromptShow: true }); },
  onAiPromptClose() { this.setData({ aiPromptShow: false }); },
  onAiPromptInput(e) { this.setData({ aiPrompt: e.detail.value }); },
  onAiPromptReset() {
    api.aiShiftPrompt({}, { toast: false })
      .then(r => this.setData({ aiPrompt: (r && r.prompt) || '' }))
      .catch(() => {});
  },

  onAiPlan() {
    if (this.data.aiBusy) return;
    const text = String(this.data.aiText || '').trim();
    if (!text) { util.toast('请先说说要怎么调课'); return; }
    this.setData({
      aiBusy: true, aiError: '', aiPreview: [], aiOps: [], aiWarnings: [], aiNotes: ''
    });
    api.aiShiftPlan({ week: this.data.week, text, prompt: this.data.aiPrompt || undefined }, { toast: false })
      .then((r) => {
        const preview = (r && r.preview) || [];
        this.setData({
          aiBusy: false,
          aiPreview: preview,
          aiOps: (r && r.operations) || [],
          aiNotes: (r && r.notes) || '',
          aiWarnings: (r && r.warnings) || []
        });
        if (!preview.length) util.toast('没有给出需要调整的课次');
      })
      .catch((e) => {
        // 不要把错误吞掉：智能链路的失败原因必须让超管看见
        this.setData({ aiBusy: false, aiError: (e && (e.errMsg || e.message)) || '调课方案生成失败' });
      });
  },

  onAiDiscard() {
    this.setData({ aiPreview: [], aiOps: [], aiWarnings: [], aiNotes: '', aiError: '' });
  },

  onAiApply() {
    const ops = this.data.aiOps || [];
    if (!ops.length) { util.toast('没有可应用的方案'); return; }
    if (this.data.shiftSaving) return;
    const wk = this.data.week;
    this.setData({ shiftSaving: true, aiError: '' });
    // 一个操作可能包含多节课次，逐个写；某一步失败就停下并如实说明「前几步已生效」
    const run = (i) => {
      if (i >= ops.length) {
        this.setData({ shiftSaving: false });
        tt.upsertSessShifts((this.data.aiPreview || []).map(p => ({
          sessionId: p.sessionId, week: wk, kind: p.kind,
          toDay: p.toDay, toPeriod: p.toPeriod, note: p.note
        })));
        this.load();
        this._loadShiftItems();
        this.setData({ aiPreview: [], aiOps: [], aiWarnings: [], aiNotes: '' });
        util.toast('已应用调课方案');
        return;
      }
      const op = ops[i];
      api.shiftSet({
        week: wk, sessionIds: op.sessionIds, kind: op.kind,
        toDay: op.toDay, toPeriod: op.toPeriod, note: op.note || '智能调课'
      }, { toast: false })
        .then(() => run(i + 1))
        .catch((e) => {
          this.setData({
            shiftSaving: false,
            aiError: '第 ' + (i + 1) + ' 步写入失败：' + ((e && e.errMsg) || '未知原因')
              + '（前面的步骤已生效，可在「结果」里撤销）'
          });
        });
    };
    run(0);
  },

  onAiCheck() {
    if (this.data.aiBusy) return;
    this.setData({ aiBusy: true, aiError: '' });
    api.scheduleAiCheck({ probe: false }, { toast: false })
      .then((r) => {
        this.setData({ aiBusy: false });
        const lines = [
          '通道：' + ((r && r.route) || '-'),
          '模型：' + ((r && r.model) || '-'),
          '出口：' + ((r && r.egress) || '-') + ((r && r.httpStatus) ? (' HTTP ' + r.httpStatus) : ''),
          '密钥：' + ((r && r.hasKey) ? '已配置' : '缺失'),
          '公共模块：' + ((r && r.hasSeqOf === false) ? '缺少 seqOf，请重新同步部署' : '正常'),
          (r && r.error) ? ('错误：' + r.error) : '未发现错误'
        ];
        wx.showModal({
          title: '链路自检', content: lines.join('\n'),
          showCancel: false, confirmColor: '#3370FF'
        });
      })
      .catch((e) => this.setData({ aiBusy: false, aiError: (e && e.errMsg) || '自检失败' }));
  },

  /* ⑤ 调课结果 */
  _loadShiftItems() {
    const wk = this.data.week;
    const items = tt.sessShiftsOfWeek(wk).map((x) => {
      const roomChangedOnly = !!(x.roomChanged && x.kind === 'MOVE' && !x.cross && !x.toDay && !x.toPeriod);
      const fromText = '周' + util.weekdayShort(x.fromDay) + ' 第' + x.fromPeriod + ' 节';
      let effText;
      if (roomChangedOnly) {
        effText = fromText + ' → 临时换教室：' + x.room + '（原：' + (x.originRoom || '—') + '）';
      } else if (x.side === 'out') {
        // 从本周调走：源周（本周）不上，补到别的周
        effText = fromText + ' → 调到第 ' + x.toWeek + ' 周 周'
          + util.weekdayShort(x.toDay) + ' 第' + x.toPeriod + ' 节';
      } else if (x.side === 'in') {
        // 从别的周补到本周
        effText = '第 ' + x.fromWeek + ' 周 ' + fromText + ' → 本周 周'
          + util.weekdayShort(x.toDay) + ' 第' + x.toPeriod + ' 节';
      } else if (x.kind === 'OFF') {
        effText = fromText + ' → 本周不上';
      } else {
        effText = fromText + ' → 周' + util.weekdayShort(x.toDay) + ' 第' + x.toPeriod + ' 节';
      }
      return Object.assign({}, x, {
        // 跨周调课在「调出周 / 调入周」各出现一条，同一 sessionId 会撞 key
        key: x.sessionId + '#' + x.fromWeek + '#' + (x.toWeek || 0),
        effText: effText,
        roomChangedOnly: roomChangedOnly
      });
    });
    this.setData({ shiftItems: items });
  },

  onShiftUndo(e) {
    const id = Number(e.currentTarget.dataset.id);
    // 跨周记录要按「记录所在的那一周」删（从别周调入时看的是目标周，但记录挂在源周）
    const wk = Number(e.currentTarget.dataset.week) || this.data.week;
    util.confirm('撤销后这节课恢复原来的时间', '撤销临时调课').then((ok) => {
      if (!ok) return;
      api.shiftRemove({ week: wk, sessionIds: [id] }, { toast: false })
        .then(() => {
          tt.removeSessShifts([id], [wk]);
          this.load();
          this._loadShiftItems();
          util.toast('已撤销');
        })
        .catch(err => util.toast((err && err.errMsg) || '撤销失败'));
    });
  },

  /**
   * 撤销本周全部：逐条按各自的源周删。
   * 不能再用「weeks=[当前周] 一次删完」—— 跨周调入的记录挂在**别的周**，
   * 一次按周删会漏掉它们（用户会看到「撤销了但课还在」）。
   */
  onShiftClearWeek() {
    const items = this.data.shiftItems || [];
    if (!items.length) { util.toast('本周没有临时调课'); return; }
    util.confirm('本周全部临时调课都会被撤销，课表恢复原样', '撤销本周全部调课').then((ok) => {
      if (!ok) return;
      const jobs = items.map(x => ({
        id: Number(x.sessionId),
        wk: Number(x.undoWeek || x.week || this.data.week)
      }));
      let seq = Promise.resolve();
      jobs.forEach((j) => {
        seq = seq.then(() => api.shiftRemove({ week: j.wk, sessionIds: [j.id] }, { toast: false }))
          .then(() => { tt.removeSessShifts([j.id], [j.wk]); })
          .catch(() => { /* 单条失败不阻断其余，最后统一刷新 */ });
      });
      seq.then(() => {
        this.load();
        this._loadShiftItems();
        util.toast('已撤销本周全部临时调课');
      });
    });
  },

  /* ---------------- 周切换 ---------------- */
  /**
   * 点日期条上的气泡箭头 / 越界回弹，都汇到这里。
   * 与值日页同一条路：先让旧课表朝方向滑走（160ms），再换数据、新课表从反方向滑入。
   * 越界（第 1 周还往左 / 最后一周还往右）由 swipe.shift 拦下，只播回弹、不换数据。
   */
  onWeekChange(e) {
    const wk = Number(e.detail.week);
    if (wk < 1 || wk > this.data.totalWeeks) return;
    const delta = wk - Number(this.data.week);
    if (!delta) return;
    swipe.shift(this, delta, (w) => this._applyWeek(w));
  },

  /** 真正换周（动画 out 段结束后才被回调） */
  _applyWeek(wk) {
    // 「按日期不上」是跟周走的，换周就清空勾选，免得张冠李戴
    this._offDays = [];
    // 左下角入口顺手收起：换周时它挂在原地会挡着课表滑入
    this.setData({ week: wk, offDays: [], fabMenuOpen: false });
    this.load();
  },

  onWeekPick() { this.setData({ weekPickerShow: true }); },
  onWeekPickerClose() { this.setData({ weekPickerShow: false }); },
  onPickWeek(e) {
    const wk = Number(e.currentTarget.dataset.week);
    if (wk < 1 || wk > this.data.totalWeeks) return;
    // 弹层先关掉：它是 fixed 的、又在动画容器之外，让它挡着看不到课表在动
    this.setData({ weekPickerShow: false });
    const delta = wk - Number(this.data.week);
    if (!delta) return;
    swipe.shift(this, delta, (w) => this._applyWeek(w));
  },

  /** 页面销毁时清掉动画定时器（否则定时器回来时 setData 一个已销毁的页面） */
  onHide() {
    // 切走 Tab：清掉当前节次高亮定时器，避免后台空转 / 对已销毁实例 setData
    if (this._curTimer) { clearTimeout(this._curTimer); this._curTimer = null; }
    // 撤回浮条的 8 秒计时器：切走就没必要再留（再回来也不该冒出一个旧浮条）
    if (this._undoTimer) { clearTimeout(this._undoTimer); this._undoTimer = null; }
  },
  onUnload() {
    if (this._curTimer) { clearTimeout(this._curTimer); this._curTimer = null; }
    if (this._undoTimer) { clearTimeout(this._undoTimer); this._undoTimer = null; }
    theme.unmount(this);   // 深色模式（C-4）：摘掉主题订阅
    swipe.cancel(this);
    // A 组/B 组 FLIP 的打断令牌作废：链上还没醒的 setTimeout 自己退出，不再对已销毁实例 setData
    this._ttFlipToken = (this._ttFlipToken || 0) + 1;
  },

  /* ---------------- 课次 ---------------- */
  onCell(e) {
    const r = Number(e.currentTarget.dataset.r);
    const c = Number(e.currentTarget.dataset.c);
    const sid = Number(e.currentTarget.dataset.sid);
    const personal = e.currentTarget.dataset.personal;
    const pid = Number(e.currentTarget.dataset.pid);
    if (personal) {
      // 个人选修课：仅本人可见、本人可编辑，点开即进入编辑
      const p = (this._personal || []).find(x => Number(x.id) === pid);
      if (!p) return;
      this._openElectiveForm(p);
      return;
    }
    if (!sid) {
      // 空格子：**不再**「点一下新增全班课次」（2026-10-16 用户定口径：加号/新增一律只加选修课）。
      //   全班课次是公共课表，应由网页管理后台统一维护；随手加会造成重复与跨班污染。
      //   管理员要改全班课次 ⇒ 走已有课次的详情「编辑」，或用网页管理后台。
      //   这里静默返回：点了没反应比弹一个"新增课次"更符合用户当前认知（他只想加选修课）。
      return;
    }
    const course = (this._courses || []).find(x => Number(x.sessionId) === sid);
    if (!course) return;
    // 值日名单按需拉取：课表本身是本地的，这一步失败也只是没有名单
    this._ensureDuties();
    // 2026-12-12：详情弹层追加学期进度行，与总览共用同一周次/调课口径
    const pg = courseOverview.progressForCourse(course, tt.sessShifts(), this.data.totalWeeks, this.data.week);
    this.setData({ detailShow: true, detail: Object.assign({}, course, { progressText: pg.text }) });
  },

  onDetailClose() { this.setData({ detailShow: false }); },

  /**
   * 2026-12-15（card#812 方案二）：课次详情一键复制上课信息。
   * 普通同学与管理员全员可见；直接消费弹层已有 detail（含 duties / progressText），
   * 零新增云函数请求，不动 onEditCourse / onDeleteCourse 链路。
   */
  onCopyCourse() {
    const d = this.data.detail;
    if (!d || !d.name) return;
    courseCopy.copyCourse(d);
  },

  onEditCourse() {
    const d = this.data.detail;
    if (!d) return;
    // 调入是调课产生的临时显示，编辑会误改源课次 —— 让它回到真正的调课入口
    if (d.movedIn) { util.toast('这是「按天调课」产生的临时显示，请在「临时调课 → 按日期」里撤销'); return; }
    this.setData({ detailShow: false });
    this._openForm(d, d.dayOfWeek || 1, d.period || 1);
  },

  onDeleteCourse() {
    const d = this.data.detail;
    if (!d) return;
    if (d.movedIn) { util.toast('这是「按天调课」产生的临时显示，请在「临时调课 → 按日期」里撤销'); return; }
    util.confirm('删除后该课次未开始的值日也会移除', '删除课次').then(ok => {
      if (!ok) return;
      api.courseDelete({ sessionIds: [d.sessionId] }, { loading: '删除中' })
        .then(() => {
          tt.removeSession(d.sessionId);      // 同步本地课表，否则删掉了还显示
          util.toast('已删除');
          this.setData({ detailShow: false });
          this.load();
        })
        .catch(() => {});
    });
  },

  /* ---------------- 表单 P3.1 ---------------- */
  onFab() {
    // 🔴 一律「添加个人选修课」（2026-10-16 用户定口径）：
    //    「所有人右下角的加号都是添加选修课，仅自己可见的那种。超管等也是一样。」
    //    —— 早前这里按 `isAdmin` 分流（管理员 → 新增全班课次），现已统一为选修课。
    //
    //    为什么这样更合理：
    //    · 全班课次属于**公共课表**，应由后台管理（网页管理后台）统一维护，
    //      不该由任何人在小程序里随手加 —— 否则同一门课会被重复添加、跨班也加得进去。
    //    · 选修课天生是「我自己的安排」，语义上就该人人可加、仅自己可见。
    //    · 管理员要改全班课次，用**课次详情里的「编辑」**（`_openForm(cell,…)` 传 cell，
    //      走编辑态而非新建），或直接用网页管理后台。
    const cnt = (this._personal || []).length;
    if (cnt >= 2) { util.toast('个人选修课最多添加 2 门'); return; }
    this._openElectiveForm(null);
  },

  /**
   * 打开**全班课次**的编辑弹层。
   * 🔴 2026-10-16 起**只有编辑态**（唯一调用点 `onEditCourse` 传了 detail 对象）：
   *    「新增全班课次」的两个入口（FAB 的 isAdmin 分流、点空白格）都已下线 —— 用户口径是
   *    「加号一律只加个人选修课（含超管）」。全班课次改由**网页管理后台**维护，
   *    或在这里编辑已有课次。`cell` 形参保留是为了 weeks 的取值路径与将来可能的其它编辑入口。
   */
  _openForm(cell, dayOfWeek, period) {
    let weeks = [];
    if (cell && cell.weeks) {
      weeks = typeof cell.weeks === 'string'
        ? cell.weeks.split(',').filter(Boolean).map(Number)
        : (cell.weeks || []);
    }
    this.setData({
      formShow: true,
      formMode: 'class',
      form: {
        sessionId: cell ? cell.sessionId : 0,
        name: cell ? cell.name : '',
        teacher: cell ? (cell.teacher || '') : '',
        room: cell ? (cell.room || '') : '',
        courseType: cell && cell.groupScope ? 'GROUP' : 'ALL',
        groupScope: (cell && cell.groupScope) || 'A',
        dayOfWeek,
        period,
        weeks,
        // dutyCount=0 = 不排值日（合法值）：(x || 2) 会把 0 误弹回 2，必须显式判 undefined
        dutyCount: (cell && cell.dutyCount !== undefined && cell.dutyCount !== null) ? Number(cell.dutyCount) : 2
      }
    });
    this._syncWeekBtns();
    this._syncFormHint();
  },

  /** 打开「个人选修课」表单（p=null 新增；否则编辑已有的那门） */
  _openElectiveForm(p) {
    const weeks = p && p.weeks
      ? (typeof p.weeks === 'string' ? p.weeks.split(',').filter(Boolean).map(Number) : (p.weeks || []))
      : [];
    this.setData({
      formShow: true,
      formMode: 'elective',
      form: {
        electiveId: p ? Number(p.id) : 0,
        name: p ? p.name : '',
        teacher: p ? (p.teacher || '') : '',
        room: p ? (p.room || '') : '',
        courseType: 'ALL',
        groupScope: this._electiveGroupOf(p),
        dayOfWeek: p ? Number(p.dayOfWeek) : 1,
        period: p ? Number(p.period) : 1,
        weeks,
        dutyCount: 0
      }
    });
    this._syncWeekBtns();
    this._syncFormHint();
  },

  /** 保存个人选修课（新增 / 更新）；服务端强制每人最多 2 门 */
  _saveElective(f) {
    if (!String(f.name || '').trim()) { util.toast('请填写课程名'); return; }
    if (this.data.saving) return;
    this.setData({ saving: true });
    const isEdit = Number(f.electiveId) > 0;
    const item = {
      id: isEdit ? Number(f.electiveId) : 0,
      name: f.name,
      teacher: f.teacher,
      room: f.room,
      dayOfWeek: Number(f.dayOfWeek),
      period: Number(f.period),
      weeks: (f.weeks || []),
      weekRule: 'ALL'
    };
    api.electiveSave({ item }, { toast: false })
      .then(() => {
        this.setData({ saving: false, formShow: false });
        util.toast(isEdit ? '已保存' : '已添加');
        this._loadPersonal();
      })
      .catch((e) => {
        this.setData({ saving: false });
        util.toast((e && e.errMsg) || (e && e.message) || '保存失败');
      });
  },

  /** 删除个人选修课（仅本人行） */
  onDeleteElective() {
    const f = this.data.form;
    if (!f || !Number(f.electiveId)) return;
    util.confirm('删除后该选修课不再显示', '删除选修课').then((ok) => {
      if (!ok) return;
      api.electiveDelete({ id: Number(f.electiveId) }, { toast: false })
        .then(() => {
          this.setData({ formShow: false });
          util.toast('已删除');
          this._loadPersonal();
        })
        .catch(() => {});
    });
  },

  onFormClose() { this.setData({ formShow: false }); },

  onFormInput(e) {
    const f = String(e.currentTarget.dataset.field);
    this.setData({ ['form.' + f]: e.detail.value });
  },

  onFormChoose(e) {
    const f = String(e.currentTarget.dataset.field);
    this.setData({ ['form.' + f]: e.currentTarget.dataset.value }, () => this._syncFormHint());
  },

  /** segmented 组件 change 事件携带 detail.key（修复「分组」误置为 undefined） */
  onFormSegmented(e) {
    const f = String(e.currentTarget.dataset.field);
    this.setData({ ['form.' + f]: e.detail.key }, () => this._syncFormHint());
  },

  /** 上课周次多选：切换某周选中态 */
  onToggleWeek(e) {
    const wk = Number(e.currentTarget.dataset.week);
    const cur = (this.data.form && this.data.form.weeks) || [];
    const i = cur.indexOf(wk);
    const next = i >= 0 ? cur.slice(0, i).concat(cur.slice(i + 1)) : cur.concat([wk]);
    this.setData({ 'form.weeks': next });
    this._syncWeekBtns();
    this._syncFormHint();
  },

  /**
   * 2026-12-05：周次快捷胶囊（全选 / 单周 / 双周 / 清空）。
   * 两处网格共用 weekQuickRange 纯函数算范围，target 只决定写进哪份表单状态；
   * 点完仍可继续单周点选微调，保存链路完全不变。
   */
  onWeekQuick(e) {
    const ds = (e.currentTarget && e.currentTarget.dataset) || {};
    const kind = String(ds.kind || '');
    const target = String(ds.target || 'form');
    const weeks = weekQuickRange(kind, this.data.totalWeeks);
    if (target === 'shift') {
      this.setData({ shiftWeeks: weeks });
      this._syncShiftWeekBtns();
      this._syncShiftHint();
    } else {
      this.setData({ 'form.weeks': weeks });
      this._syncWeekBtns();
      this._syncFormHint();
    }
  },

  onStepper(e) {
    this.setData({ 'form.dutyCount': Number(e.detail.value) });
  },

  /** 服务端返回真实 sessionId 后，把同一份改动写进本地课表 */
  _saveLocal(f, sessionId) {
    const cid = (f && f.localCourseId) || 0;
    tt.upsertSession({
      id: Number(sessionId),
      cid: cid,
      name: String(f.name || '').trim(),
      teacher: String(f.teacher || '').trim(),
      room: String(f.room || '').trim(),
      day: Number(f.dayOfWeek),
      period: Number(f.period),
      group: f.courseType === 'GROUP' ? (f.groupScope === 'B' ? 'B' : 'A') : null,
      weeks: (f.weeks || []).slice().sort((a, b) => a - b).join(',')
    });
    this.load();
  },

  _payloadOf(f) {
    return {
      sessionId: f.sessionId || 0,
      course: {
        name: f.name, teacher: f.teacher, room: f.room,
        courseType: f.courseType,
        groupScope: f.groupScope,
        weeks: (f.weeks || []),
        dayOfWeek: Number(f.dayOfWeek),
        period: Number(f.period),
        dutyCount: Number(f.dutyCount)
      }
    };
  },

  onSave() {
    const f = this.data.form;
    if (!f) return;
    if (this.data.formMode === 'elective') { this._saveElective(f); return; }
    if (!String(f.name || '').trim()) { util.toast('请填写课程名'); return; }
    if (this.data.saving) return;
    // 编辑已有课次时保留原 courseId，避免本地配色跳变
    if (f.sessionId) {
      const old = tt.sessions().find(s => Number(s.id) === Number(f.sessionId));
      f.localCourseId = old ? old.cid : 0;
    }
    this.setData({ saving: true });
    api.courseUpsert(this._payloadOf(f), { toast: false })
      .then((r) => {
        this.setData({ saving: false, formShow: false });
        this._saveLocal(f, (r && r.sessionId) || f.sessionId);
        util.toast('已保存');
      })
      .catch((e) => {
        this.setData({ saving: false });
        if (e && e.errCode === 50010) {
          wx.showModal({
            title: '时间冲突',
            content: '该时间已有《' + ((e.data && e.data.conflictName) || '其他课程') + '》',
            confirmText: '覆盖',
            cancelText: '换个时间',
            confirmColor: '#3370FF',
            success: (r) => {
              if (!r.confirm) return;
              this.setData({ saving: true });
              const p = this._payloadOf(f);
              p.force = true;
              api.courseUpsert(p, { toast: false })
                .then((r) => {
                  this.setData({ saving: false, formShow: false });
                  this._saveLocal(f, (r && r.sessionId) || f.sessionId);
                  util.toast('已覆盖保存');
                })
                .catch(() => this.setData({ saving: false }));
            }
          });
        }
      });
  },

  onReload() { this._afterAuth() },
  noop() {}
});
