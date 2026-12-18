/**
 * P2 · 首页 · 今日（Tab 1）
 */
const api = require('../../utils/api');
const util = require('../../utils/util');
const tt = require('../../data/timetable');
const subscribe = require('../../utils/subscribe');
const pageAnim = require('../../utils/page-anim');
const notice = require('../../utils/notice');
const request = require('../../utils/request');
const impersonate = require('../../utils/impersonate');
const theme = require('../../utils/theme');
// 2026-12-09 方案二：课堂情况文本拼装单一真源（首页与考勤页复制汇报共用）
const courseInfoText = require('../../utils/course-info-text');
// 2026-12-12 方案3：倒数日 7 天临近单一真源（首页提醒条与信息页分层同源）
const countdownProximity = require('../../utils/countdown-proximity');
// 2026-12-15 方案1：请假名单复制单一真源（脱敏摘要，只读不群发）
const leaveCopy = require('../../utils/leave-copy');
const courseCopy = require('../../utils/course-copy');
// 2026-12-18 通勤细带真源（只读派生）
const roomStrip = require('../../utils/room-change-strip');

/* 首页不再消费 remote-config 的 homeBanner：远程配置仍在 app.js 全局拉取，
 * 只是顶部横幅随 2026-11-28 作业功能下线一并移除。 */
const FEED_PLAY_MAX = 5;

/**
 * 请假类型（2026-12-02）：与后端 adjust.LEAVE_REASONS 逐字同口径。
 * 后端 leaveBoard 已下发 reason / reasonNote；老记录空串或白名单外的值一律归 OTHER，
 * 避免「筛全部能看见、筛其他反而消失」的漏项。
 */
const LEAVE_TYPE_FILTERS = [
  { key: 'ALL', text: '全部' },
  { key: 'PUBLIC', text: '公假' },
  { key: 'SICK', text: '病假' },
  { key: 'PERSONAL', text: '事假' },
  { key: 'OTHER', text: '其他' }
];
const LEAVE_TYPE_TEXT = { PUBLIC: '公假', SICK: '病假', PERSONAL: '事假', OTHER: '其他' };
function leaveTypeKey(reason) {
  const k = String(reason || '');
  return Object.prototype.hasOwnProperty.call(LEAVE_TYPE_TEXT, k) ? k : 'OTHER';
}
function decorateLeaveType(x) {
  const key = leaveTypeKey(x && x.reason);
  const note = key === 'OTHER' && x && x.reasonNote ? String(x.reasonNote).slice(0, 6) : '';
  return Object.assign({}, x, {
    reasonKey: key,
    // 整串类名在 JS 算好：WXML 里写 `lv-reason-{{key}}` 会被静态门禁解析成未定义的 `lv-reason-`
    reasonClass: 'lv-reason-' + key,
    reasonText: LEAVE_TYPE_TEXT[key] + (note ? '·' + note : '')
  });
}

/**
 * 今日课次「下一节 / 进行中」派生（2026-12-05 方案2，纯函数、只吃参数）。
 * · 进行中（start ≤ now < end）：「进行中 · 剩XX分」
 * · 下一节：未开始且开始最早的那节；距开课 ≤60 分「XX分后」，否则「下一节」
 * · 已结束 / 无节次时间：不打标，保持既有完成态视觉
 * 只认 periodTime，保洁课（无 periodTime）自然不参与，与 _doneAt/_currentAt 同口径。
 */
function minsOfTime(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || ''));
  return m ? (Number(m[1]) * 60 + Number(m[2])) : null;
}
function courseTimeState(sessions, nowMin) {
  const list = sessions || [];
  let curIdx = -1, curEnd = 0;
  let nextIdx = -1, nextStart = Infinity;
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (!s || !s.periodTime) continue;
    const a = minsOfTime(s.periodTime.start);
    const b = minsOfTime(s.periodTime.end);
    if (a == null || b == null) continue;
    if (a <= nowMin && nowMin < b) {
      if (curIdx < 0) { curIdx = i; curEnd = b; }
    } else if (a > nowMin && a < nextStart) {
      nextIdx = i; nextStart = a;
    }
  }
  if (curIdx >= 0) {
    return { at: 'current', index: curIdx, text: '进行中 · 剩' + Math.max(1, curEnd - nowMin) + '分' };
  }
  if (nextIdx >= 0) {
    const d = nextStart - nowMin;
    return { at: 'next', index: nextIdx, text: d <= 60 ? (d + '分后') : '下一节' };
  }
  return { at: '', index: -1, text: '' };
}

/**
 * Hero 卡 = 纯提醒：只告诉你「今天你值日」以及在哪一节、和谁一起，
 * 不再提供打卡 / 确认完成（本工具只做值日提醒，不做打卡验收）。
 */
/* ⚠️ 2026-12-02：颜色一律走主题令牌，不能写死浅色值 ——
 * wxml 用 `style="color:{{hero.titleColor}}"` 内联覆盖类样式，写死 #1D2129
 * 会让深色模式（此刻 --text-1=#F2F3F5）仍渲染成深灰字，压在暗底上完全看不清。
 * 令牌随 .t-light/.t-dark 自动切换；ONGOING 是蓝底白字，保持写死白色。 */
const HERO = {
  PENDING: { cls: 'plain', title: '今天你值日', titleColor: 'var(--text-1, #1D2129)', subColor: 'var(--text-2, #4E5969)', status: '待值日' },
  ONGOING: { cls: 'blue', title: '今天你值日', titleColor: '#FFFFFF', subColor: 'rgba(255,255,255,0.8)', status: '进行中' },
  DONE: { cls: 'plain', title: '今天你值日', titleColor: 'var(--text-1, #1D2129)', subColor: 'var(--text-2, #4E5969)', status: '已完成' },
  LEAVE: { cls: 'leave', title: '今天你请假了', titleColor: 'var(--warning, #D46B08)', subColor: 'var(--warning, #D46B08)', status: '已请假' },
  SWAPPED_OUT: { cls: 'plain', title: '今天已换出', titleColor: 'var(--text-1, #1D2129)', subColor: 'var(--text-2, #4E5969)', status: '已换出' },
  EXPIRED: { cls: 'plain', title: '今天你值日', titleColor: 'var(--text-1, #1D2129)', subColor: 'var(--text-2, #4E5969)', status: '已结束' }
};

/**
 * 2026-12-06 未来值日/演讲预告文案（东八区墙钟口径，避免跨零点漂移）。
 * 后端 duty.today 已给 today（东八区今天），这里只做纯展示派生，不读本机时钟。
 * @param {string} today 后端返回的东八区今天 'YYYY-MM-DD'
 * @param {string} date  目标日期 'YYYY-MM-DD'
 */
const WEEK_CN = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
function nextDutyText(today, date) {
  const d = String(date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !/^\d{4}-\d{2}-\d{2}$/.test(String(today || ''))) return {};
  const ms = new Date(d + 'T00:00:00+08:00').getTime();
  const tms = new Date(today + 'T00:00:00+08:00').getTime();
  // 东八区墙钟的星期：把 UTC 时间戳回拨 8h 再取 getUTCDay（与 week.fmtDate 同口径）
  const wd = WEEK_CN[new Date(ms + 8 * 3600 * 1000).getUTCDay()];
  const days = Math.round((ms - tms) / 86400000);
  return {
    dateText: Number(d.slice(5, 7)) + '月' + Number(d.slice(8, 10)) + '日',
    weekText: wd,
    daysText: days > 0 ? (days + '天后') : (days === 0 ? '今天' : ''),
    days
  };
}

/** 数据新鲜度窗口：切换回首页时，只要在这个窗口内拉过数据，就直接复用、不再发起请求 */
const STALE_MS = 20000;

Page({
  data: {
    /* 首帧主题：同步注入，不等 onLoad 的异步 setData（深色模式不闪浅色） */
    tClass: theme.rootClass(),
    /* 1.0.8.32 首页就地弹成员详情卡（不再跳成员与分组页） */
    pinDetailShow: false,
    pinDetailMemberId: 0,
    pinDetailClassId: 0,
    /* v1.0.8.41：同步传姓名，卡片加载首帧就显示本次点的学生，不残留上一个人 */
    pinDetailName: '',
    hwFeedIdx: 0,
    statusBarHeight: 20,
    // 体验模式标记（与登录 demo 同源）：true 时请假卡/名单展示「体验版常驻」标识（2026-11-12）。
    demo: false,
    loading: true,
    failed: false,
    unbound: false,

    dateText: '',
    weekText: '',
    myDuty: null,
    /** 1.0.8.84：明天的值日（今天没值日时 Hero 改显示「明天值日」） */
    tomorrowDuty: null,
    /** 2026-12-06：今明都无值日时，未来最近一次「已发布」值日（只读预告，可点开详情） */
    nextDuty: null,
    /** Hero 当前展示的值日对象 = myDuty || tomorrowDuty || nextDuty；同伴/详情统一从它取 */
    heroDuty: null,
    /** 是否处于「下次值日」预告态（文案与今日/明日区分） */
    heroNext: false,
    /** 1.0.8.84：我的课前演讲（今天/明天/未来已发布）；[{id,date,slot,scope,time,done}] */
    mySpeech: [],
    /** 2026-12-12 方案3：临近倒数日单行提醒（静默只读，失败恒为空串） */
    cdRemindText: '',
    sessions: [],
    /** 明日课次（后端按「实际上课日期」算，放假 / 调课 / 跨周都已考虑） */
    tomorrowSessions: [],
    tomorrowText: '',
    pendingSwapCount: 0,
    /* 班委行动卡（2026-11-30）：只汇总需本人决策的两类动作，普通成员 / 0 待办恒隐藏。
       数字只来自现有接口，不写 homeSnap 等持久缓存（切号不串数、不留本地隐私）。 */
    showActionCard: false,
    actLeaveShow: false,
    actSwapShow: false,
    leavePendingCount: 0,
    swapPendingCount: 0,
    actionsLoading: false,
    actionsFailed: false,
    actionsTimeText: '',
    unreadNotice: null,
    isAdmin: false,
    member: null,
    /* 「切换测试账号」模拟态顶部横幅（v1.0.5）：非空即渲染红色护栏条 */
    impersonateBanner: '',
    /* 更新公告（v0.7.25）：超管发送 → 主页弹一次、看过不再弹 */
    anncSheetShow: false,
    anncNotice: {},
    /* 通知一次性弹窗（v1.0.5）：发布通知时可选 → 收件人主页弹一次、看过不再弹 */
    npopSheetShow: false,
    npopNotice: {},
    /** 管理员卡标题（按身份显示职位头衔；超管金 / 班委蓝 / 辅导员青） */
    adminTag: '',
    adminTier: '',
    /** 是否可查看班级（超管 / 辅导员，多班级 §43） */
    canViewClass: false,
    /** 教职工（辅导员）视角：隐藏学生功能块（v0.7.16 需求⑥⑨） */
    isCounselor: false,
    /* 关注的学生（2026-11-14 用户要求放回首页顶部；仅辅导员可见，与 member.pinList 同口径） */
    showPins: false,
    pins: [],
    pinLimit: 8,
    currentWeek: 1,
    /** Tab 入场动画序号：0 = 还没进过（播完整版），之后在 1 / 2 之间轮换（轻量版），见 utils/page-anim.js */
    animSeq: 0,
    /** 入场动画就绪标记（v0.7.31）：false = 根节点挂 pa-hold（块透明），等首屏身份+数据就绪再统一开播 */
    paReady: false,

    hero: null,
    heroSub: '',
    periodText: '',

    sheetShow: false,
    sheetDutyId: 0,

    playing: false,
    /** 查看通知入口角标 = 待确认数（同步读缓存，不阻塞首屏） */
    noticeUnacked: 0,

    /* 首页请假卡（1.0.5 追加，需求①②）：班委/超管看本班请假人数；辅导员看各班总数 */
    showLeaveHome: false,
    leaveHomeMode: 'class',
    leaveHomeClassName: '',
    leaveHomeDate: '',
    leaveHomeLeave: 0,
    leaveHomeLeaveA: 0,
    leaveHomeLeaveB: 0,
    leaveHomeRaw: [],
    leaveHomeClasses: [],
    /**
     * 「当前（实时）请假人数」与「今日共请假人数」**两个口径并存**（2026-10-09 需求①）。
     *   · leaveHomeLeave/A/B = **实时**（此刻真在请假时段内）—— 卡片大数字用它；
     *   · leaveHomeTotal     = **日期**（今天有生效请假的全列，含已过时段）
     *                          —— 与弹层名单行数恒等，供核对。
     * ⚠️ 老后端不返 `now` ⇒ leaveHomeHasNow=false，卡片显示「—」而**不回落**成
     *    日期口径（回落正是这个 bug 的成因）。
     */
    leaveHomeHasNow: false,
    leaveHomeTotal: 0,
    /** 此刻真在请假的人（实时口径，来自 leaveBoard.now 换算后的行）—— 课堂情况弹层用 */
    leaveHomeNowList: [],
    /** 班级全称（课堂情况模板第一行；与 leaveHomeClassName 同源） */
    classFullName: '',

    /* ---- 课堂情况弹窗（2026-10-09 需求②）：班长/副班长点今日课次 ---- */
    /** 班长/副班长/超管才true（复用 canLeave 口径，见 _applyIdentity 注释） */
    canCourseInfo: false,
    courseInfoShow: false,
    /** 2026-12-05：普通成员点今日课次弹出的只读课次信息（班委仍直达「课堂情况」） */
    courseBriefShow: false,
    courseBrief: {},
    courseInfoLoading: false,
    /** 组好的整段文本（一键复制的内容；**唯一真源**，弹层显示与复制都用它） */
    courseInfoText: '',
    /** 预览按行显示（由 courseInfoText.split('\n') 派生，保证看到的=复制的） */
    courseInfoLines: [],
    courseInfoTitle: '',
    courseInfoTeacher: '',
    courseInfoRoom: '',
    courseInfoExpected: 0,
    courseInfoActual: 0,
    courseInfoAbsentees: [],
    /** 2026-12-04「去考勤」1 跳直达参数：与课堂情况同一课次，携带 date/sessionId/scope。
     *  只在点开弹层时写入，普通成员因 canCourseInfo=false 根本看不到弹层与按钮。 */
    courseInfoDate: '',
    courseInfoSessionId: 0,
    courseInfoScope: '',
    courseInfoClassId: 0,
    /** 本班在册名单（点开时才拉，缓存复用；应到人数由它算） */
    classRoster: [],
    /** 名单查看弹层（班委可撤销；辅导员只读） */
    leaveHomeShow: false,
    leaveHomeViewTitle: '',
    leaveHomeListA: [],
    leaveHomeListB: [],
    /** 弹层内请假类型筛选（2026-12-02）：ALL | PUBLIC | SICK | PERSONAL | OTHER */
    leaveHomeType: 'ALL',
    leaveHomeTypeFilters: LEAVE_TYPE_FILTERS,
    /** v1.0.9.21：小横条固定停靠档（窗口高比例），拖时磁吸、松手必停某一档 */
    leaveHomeDetents: [0.3, 0.5, 0.7],
    /** 本次落档高度（px，仅记录用；不回传组件、不写本地 —— 重开回内容自适应） */
    leaveHomeSheetH: 0,
    leaveHomeCanCancel: false,
    leaveHomeBusy: false,
    /** fileID → 临时链接（1.0.6 需求③：行尾缩略图用；与 roster 页同一套批量换链，不逐个请求） */
    leaveImgUrls: {},
    /** 弹层内「加载中…」（v0.7.32 问题②：点开即弹，名单后台再刷新） */
    leaveHomeLoading: false,
  },

  onLoad() {
    const app = getApp();
    // 深色模式（C-4）：把 t-light / t-dark 挂到本页根节点（wxml 里的 {{tClass}}），
    // 并订阅切换 —— 之后用户在任何页切主题，本页都会跟着重挂。
    theme.mount(this);
    this.setData({ statusBarHeight: app.globalData.statusBarHeight || 20 });
    this.setData({ demo: !!(app.globalData && app.globalData.demo) });
    this._renderDate();
  },

  /**
   * 离开页面时的全部清理（2026-10-28 合并③）。
   * 🔴 为什么必须只有这一处：Page 定义里**同名生命周期后者覆盖前者** ——
   *    本页曾经在 onUnload 下面还写了一个 `onHide`（停播放器 / 清 _doneTimer），
   *    结果是**本函数整块被静默顶掉**，`_leaveWinTimer` 从来没被 onHide 清过：
   *    Tab 页切走只触发 onHide、不触发 onUnload，所以那个跨小时定时器会一直在后台
   *    跑完，再对一个隐藏页（甚至已销毁实例）setData。合并后两拨清理都在这里。
   *    另：不要在别处再写第二个 onHide / onUnload，`check-lifecycle-unique.js` 守着。
   *
   * `_scheduleLeaveWindowTimer` 排的是**最长可跨小时的** setTimeout，
   * onShow 里的 `_loadLeaveHome` 会重新排一条链，所以清掉不影响功能。
   */
  onHide() {
    if (this._leaveWinTimer) { clearTimeout(this._leaveWinTimer); this._leaveWinTimer = null; }
    if (this._doneTimer) { clearTimeout(this._doneTimer); this._doneTimer = null; }
    if (this._feedTimer) { clearTimeout(this._feedTimer); this._feedTimer = null; }
    if (this._audio) { this._audio.stop(); this.setData({ playing: false }); }
  },

  // ⚠️⚠️ **本页原有 onUnload 在下方（带 theme.unmount）** —— 别在这里再写一个！
  //   小程序 Page 定义里**同名生命周期后者覆盖前者** ⇒ 新写的会把原有的顶掉，
  //   结果是theme.unmount 丢失（深色模式订阅泄漏，门禁 check-dark-mode 会抓）。
  //   要加清理就加到**原来那个** onUnload 里去。

  onShow() {
    const app = getApp();
    if (app.track) app.track.pageView('home');
    app.setTabBar(0);
    // v0.7.31：不再立即播 —— 等「身份(app.ready) + 首屏数据(loading=false)」就绪、或 READY_MS 兜底超时再统一开播
    pageAnim.playReady(this, getApp());
    const p = this._applyIdentity();
    /*
     * §41 需求③：切换测试账号切回原身份后，首页按钮不见。
     * 根因是 STALE_MS 缓存窗口内 load() 直接 return，沿用旧 isAdmin/adminTag 数据。
     * 修复：onShow 身份指纹变化时强制 load(true) 重拉一次。
     * 指纹含 classId —— 跨班查看/切换后也要重拉。
     */
    const fp = this._identityFpOf(p);
    const identityChanged = (this._identityFp !== undefined && this._identityFp !== fp);
    this._identityFp = fp;
    /*
     * §43 需求①：进入小程序时「查看班级」不显示，切到别的 Tab 再回来才出现。
     * 根因：首次进入时 onShow 早于登录完成，profile 还是 null → canViewClass=false，
     * 之后再没人重算。修复：未完成登录时等 app.ready()，就绪后重套一次身份。
     */
    /*
     * §44 需求（2026-11-28「首页没加载好就切页 → 连接失败」）：
     * auth 未就绪时**不要在下面第 276 行发首屏请求**。冷启动 login 还在飞，
     * 此刻 dutyToday 打向未热的容器，超时→retry 放大→错误态；用户一切页就更明显。
     * 统一收口到 app.ready()：登录后**无条件**重拉一次（老用户缓存 profile 指纹不变，
     * 旧逻辑「仅指纹变化才重拉」会漏掉这次兜底 ⇒ 失败永远卡在错误屏）。
     * 用 _authGatePending 标记让下面的 load 调用在等待期间跳过，避免重复发。
     */
    let authGatePending = false;
    if (app && app.globalData && !app.globalData.authChecked) {
      authGatePending = true;
      this._authGatePending = true;
      app.ready().then(() => {
        this._authGatePending = false;
        const p2 = this._applyIdentity();
        const fp2 = this._identityFpOf(p2);
        this._identityFp = fp2;
        this.load(true);   // 无条件兜底重拉：登录前那次若失败，这里必补回来
        this._loadCountdownReminder();  // 身份就绪后再判辅导员隐藏边界
      });
    }
    // 角标：从 utils/notice 缓存同步读取（命中即有，无需网络）。空缓存保持 0。
    // 需求⑤：角标 = 我还没看过的新通知（排除自己发的），游标按成员隔离。
    const cached = notice.read(0);
    const meId = Number((p && p.id) || 0);
    this.setData({ noticeUnacked: cached ? notice.unackedCount(cached, meId) : 0 });
    // v0.7.16（需求④）：角标改为 **SWR** —— 旧值先亮，每次 onShow 都后台重拉一次。
    // 旧实现只读缓存（最长 15s 内不更新），别人刚发的通知红点不动。
    this._refreshNoticeBadge(meId);
    // 换班确认/拒绝/撤销后，首页 badge 与底部红点必须立即失效：
    // 「我的」页操作成功后会置位 swapDirty，这里强制跳过 STALE_MS 缓存重载一次。
    const swapDirty = !!(app.globalData && app.globalData.swapDirty);
    if (app.globalData) app.globalData.swapDirty = false;
    // 1.0.4.4 #28：换班同意后值日表已变，dutyDirty 置位时首页 Hero 也强制重拉。
    // 注意：dutyDirty 只由「值日页」onShow 清空（它是权威消费者），首页/我的只消费不清，
    // 保证无论先逛哪个 Tab，最终进值日页一定刷新得到最新排班。
    const dutyDirty = !!(app.globalData && app.globalData.dutyDirty);
    // v0.7.32 问题②：在「成员与分组」里改了职位（含把自己设成班委）后置位 rosterDirty，
    // 这里强制跳过 STALE_MS 重拉一次，班委专属卡片（admin-card）立即出现。
    const rosterDirty = !!(app.globalData && app.globalData.rosterDirty);
    if (app.globalData) app.globalData.rosterDirty = false;
    // 🔴 全局「当前查看班级」联动：在班级信息页切到 104 后回首页，必须按新班重拉
    //    （否则 STALE_MS 缓存早退会留住上一次的 3 班卡片）。
    const gView = Number(app.globalData.viewClassId) || 0;
    const classChanged = gView !== (this._shownViewClassId || 0);
    this._shownViewClassId = gView;
    // auth 未就绪的首屏：跳过这次 load，等上面 app.ready() 回调无条件兜底重拉
    if (!this._authGatePending) {
      this.load(identityChanged || swapDirty || dutyDirty || rosterDirty || classChanged);
    }
    // 2026-12-12 方案3：临近倒数日提醒静默读取，绝不 await、不设 loading、不阻塞 paReady
    this._loadCountdownReminder();
    // 今日课次灰化/进行中计时器：先按当前时刻刷新一遍（回前台可能跨过上课/下课点），再续排到点翻面
    this._refreshDoneFlags();
    this._scheduleDoneTimer();
    // 请假卡：onShow 已重拉（_applyIdentity → _loadLeaveHome）；这里再补排一条时段翻面定时器
    // —— onHide 清过它，即便本次重拉失败，也能在下一个刷新点自愈（19:00–20:40 这类时段）。
    this._scheduleLeaveWindowTimer();
    /*
     * v0.7.32 问题②（别人的手机）：切 tab 也做一次节流身份重校（app 内 20s 一次）。
     * 过去只在 App.onShow（回前台）重校 ⇒ 对方不杀进程、不回前台就永远看不到新权限。
     * 重校发现身份变了就重套身份 + 强刷首页（back-end 的 isAdmin 也随之刷新）。
     */
    if (app && typeof app.recheckAuth === 'function') {
      app.recheckAuth().then((changed) => {
        if (!changed) return;
        const p2 = this._applyIdentity();
        this._identityFp = this._identityFpOf(p2);
        this.load(true);
      }).catch(() => {});
    }
  },

  /** 当前查看的班级 id：全局「当前查看班级」优先，否则回落本人本班 profile.classId。
   *  普通成员无切班入口（全局恒为 0）⇒ 回落本班；超管/辅导员切班后全局非 0 ⇒ 跟随。 */
  viewClassId() {
    const app = getApp();
    const gView = Number(app.globalData.viewClassId) || 0;
    if (gView) return gView;
    const p = (app.globalData.profile) || {};
    return Number(p.classId) || 0;
  },

  /** 后台静默重拉通知列表 → 更新缓存与角标（失败静默，不打扰用户） */
  _refreshNoticeBadge(meId) {
    /* P1-3：优先轻量角标接口（只回未读数 + 待弹窗，不再拉全量通知正文）。
     * 旧版云端尚未部署 msgBadge 会回 41001 ⇒ 无感回退 msgList，灰度窗口红点不失效。 */
    const fallback = () => api.msgList({}, { toast: false })
      .then((list) => {
        notice.write(list);
        this.setData({ noticeUnacked: notice.unackedCount(list, meId) });
      })
      .catch(() => {});
    if (typeof api.msgBadge !== 'function') return fallback();
    return api.msgBadge({}, { toast: false })
      .then((badge) => {
        if (!badge) return fallback();
        this.setData({ noticeUnacked: Number(badge.unreadCount) || 0 });
      })
      .catch(() => fallback());
  },

  /**
   * 班委行动卡（2026-11-30）：汇总「需要本人决策」的两类动作。
   * · 请假数只取 api.leavePendingList（审批人 = 班长/副班长/超管），换班数只取 api.adjustPending
   *   （确认人 = 生活委员/超管）；**不拿 dutyToday.pendingSwapCount 冒充**——后者对非超管统计的是
   *   本人相关申请，不是待本人确认的队列。
   * · 权限沿用后端：超管保持全库口径，其余角色由后端按本班收口；前端只用 app.canApprove /
   *   app.canSchedule 做入口门控，不传伪造 classId，不放大任何接口权限。
   * · 两条请求独立静默、不 await、不阻塞 dutyToday 首屏；onShow 重复进入用 _actInFlight 拦截。
   * · 身份/班级在请求期间变化 → 用序号丢弃旧响应并补拉一次，防串号与残留。
   * · 失败保留上次成功数字与更新时间并标注失败，绝不清零伪装成「暂无」。
   */
  _loadCommitteeActions() {
    const app = getApp();
    const canApprove = !!(app && typeof app.canApprove === 'function' && app.canApprove());
    const canSchedule = !!(app && typeof app.canSchedule === 'function' && app.canSchedule());
    const seq = (this._actSeq || 0) + 1;
    this._actSeq = seq;

    if (!canApprove && !canSchedule) {
      this._actPending = false;
      this.setData({
        showActionCard: false, actLeaveShow: false, actSwapShow: false,
        leavePendingCount: 0, swapPendingCount: 0,
        actionsLoading: false, actionsFailed: false, actionsTimeText: ''
      });
      return Promise.resolve();
    }
    if (this._actInFlight) { this._actPending = true; return Promise.resolve(); }
    this._actInFlight = true;
    this.setData({ actionsLoading: true });

    const pLeave = canApprove
      ? api.leavePendingList({}, { toast: false, retry: 1 })
        .then((r) => ((r && r.list) || []).length).catch(() => null)
      : Promise.resolve(null);
    const pSwap = canSchedule
      ? api.adjustPending({}, { toast: false, retry: 1 })
        .then((list) => (Array.isArray(list) ? list.length : 0)).catch(() => null)
      : Promise.resolve(null);

    return Promise.all([pLeave, pSwap]).then((r) => {
      this._actInFlight = false;
      if (seq !== this._actSeq) {
        if (this._actPending) { this._actPending = false; return this._loadCommitteeActions(); }
        return;
      }
      const leaveN = r[0], swapN = r[1];
      const failed = (canApprove && leaveN === null) || (canSchedule && swapN === null);
      // 失败保留上次成功值；能力已失去的那一类直接归零，不残留旧数字。
      const leaveCount = canApprove ? (leaveN === null ? (this.data.leavePendingCount || 0) : leaveN) : 0;
      const swapCount = canSchedule ? (swapN === null ? (this.data.swapPendingCount || 0) : swapN) : 0;
      const leaveShow = canApprove && leaveCount > 0;
      const swapShow = canSchedule && swapCount > 0;
      const patch = {
        actionsLoading: false,
        actionsFailed: failed,
        leavePendingCount: leaveCount,
        swapPendingCount: swapCount,
        actLeaveShow: leaveShow,
        actSwapShow: swapShow,
        showActionCard: leaveShow || swapShow
      };
      // 全成功才刷新更新时间；任一失败保留旧时间（没有旧时间就留空，由失败态文案兜住）。
      if (!failed) patch.actionsTimeText = this._fmtActionTime(new Date());
      this.setData(patch);
    }).catch(() => {
      this._actInFlight = false;
      if (seq !== this._actSeq) {
        if (this._actPending) { this._actPending = false; return this._loadCommitteeActions(); }
        return;
      }
      this.setData({ actionsLoading: false, actionsFailed: true });
    });
  },

  _fmtActionTime(d) {
    const p = (n) => (n < 10 ? '0' : '') + n;
    return p(d.getHours()) + ':' + p(d.getMinutes());
  },

  /** 身份指纹：任一维度变化都视为换了身份，需要重拉数据 */
  _identityFpOf(p) {
    return p
      ? (p.id + '/' + (p.isSuper ? 1 : 0) + '/' + (p.role || '') + '/' + (p.position || '') + '/' + (p.classId || 1))
      : 'none';
  },

  /**
   * 按当前登录身份刷新「管理员卡标题」与「查看班级」入口。
   * 返回 profile，供调用方算身份指纹。
   */
  _applyIdentity() {
    const app = getApp();
    const p = (app && app.globalData && app.globalData.profile) || null;
    const rt = util.roleTag({
      isSuper: !!(app && app.isSuper && app.isSuper()),
      groupTag: p ? p.groupTag : '',
      role: p ? p.role : '',
      position: p ? p.position : ''
    });
    // 查看班级入口：超管或辅导员可见（多班级 §43 需求⑤）
    const canViewClass = !!(app && app.isSuper && app.isSuper()) || !!(p && p.groupTag === 'X');
    // v0.7.16：教职工（辅导员）视角 —— 首页隐藏学生功能（值日 Hero / 今日明日课次 / 提醒胶囊）
    const isCounselor = !!(p && p.groupTag === 'X');
    // 「关注的学生」（2026-11-14 用户要求）：放回首页**最上面**，仅辅导员可见。
    // 2026-10-27 曾整体迁到成员页，现按用户口径迁回；数据源仍是 member.pinList / pinToggle。
    const showPins = isCounselor;
    // 首页请假卡（1.0.5 追加）：班委/超管看本班请假人数、辅导员看各班总数 —— 一律可见，
    // 普通同学不可见（决策④）。辅导员只读（leaveHomeMode='counselor'），班委/超管可撤销。
    const canLeave = !!(app && app.canLeave && app.canLeave());
    const showLeaveHome = isCounselor || canLeave;
    // 「课堂情况」弹窗的可见性（2026-10-09 需求②）：**班长/副班长/超管**。
    // ⚠️ 复用 `canLeave` 而不是新造一套 —— canLeave 的口径就是
    //    「班委（ADMIN/MONITOR）+ 超管」，正是需求里说的「班长、副班长」；
    //    另造一套必然与请假权限漂移（能请假的看得到、点不动，或反过来）。
    // ⚠️ 辅导员（X 组）**不**给：他们的视角是隐藏学生功能的（见上面 isCounselor 注释），
    //    首页连今日课次都看不到，自然也不该有这个弹窗。
    const canCourseInfo = canLeave && !isCounselor;
    const patch = {
      canViewClass, isCounselor,
      showPins,
      canLeave,
      showLeaveHome,
      canCourseInfo,
      leaveHomeMode: isCounselor ? 'counselor' : 'class',
    };
    if (rt) { patch.adminTag = rt.text; patch.adminTier = rt.tier; }
    this.setData(patch);
    if (showLeaveHome) this._loadLeaveHome();
    if (showPins) this._loadPins();
    // 模拟态护栏（v1.0.5）：每次套用身份都同步一次顶部横幅，登录晚到时也能补上
    impersonate.sync(this);
    return p;
  },

  /** 顶部「模拟中」横幅的「恢复本人」（v1.0.5） */
  onRecoverSelf() {
    impersonate.recover();
  },

  /**
   * 关注的学生列表（2026-11-14 随卡片迁回首页；仅辅导员）。
   * 上限由后端 PIN_MAX 下发（pinList.limit），这里不写死数字。
   * ⚠️ 每次 _applyIdentity / onShow 都会走到：加 _pinsBusy 去重，
   *    否则 app.ready() 补套身份那次会与首屏并发同一个查询。
   */
  _loadPins() {
    if (this._pinsBusy) return;
    this._pinsBusy = true;
    api.pinList({}, { toast: false })
      .then((r) => this.setData({
        pins: ((r && r.list) || []).map((x) => Object.assign({}, x, {
          clsShort: util.shortClassLabel(x.className)
        })),
        pinLimit: Number((r && r.limit) || 8)
      }))
      .catch(() => {})
      .then(() => { this._pinsBusy = false; });
  },

  /**
   * 1.0.8.32：点关注的学生 → **首页就地**弹出成员详情卡，不再跳「成员与分组」页。
   * 卡片组件自己按 memberId 拉详情 / 备注 / 固定状态；classId 只在跨班时带，
   * 与旧深链同口径（本班带 classId 会被 roster 误判成别班、收窄管理权限）。
   * ⚠️ 不再用 wx.navigateTo —— 用户明确要求「直接在首页弹出」。
   */
  onPinTap(e) {
    const d = e.currentTarget.dataset || {};
    const memberId = Number(d.id) || 0;
    if (!memberId) return;
    const classId = Number(d.classId) || 0;
    const name = String(d.name || '');
    const myClassId = Number((((getApp() || {}).globalData || {}).profile || {}).classId) || 0;
    const app = getApp() || {};
    if (app.track) app.track.action('pin_open_detail');
    this.setData({
      pinDetailShow: true,
      pinDetailMemberId: memberId,
      pinDetailClassId: (classId && classId !== myClassId) ? classId : 0,
      pinDetailName: name
    });
  },

  /** 点遮罩空白处 / 卡片内关闭按钮 → 收起（bottom-sheet 自带 240ms 退出动画） */
  onPinDetailClose() {
    this.setData({ pinDetailShow: false });
  },

  /** 卡片里改了分组 / 固定状态 / 备注 → 刷新首页关注列表，避免显示旧数据 */
  onPinDetailChanged() {
    this._pinsBusy = false;
    this._loadPins();
  },

  /** 2026-12-18：同伴名字直达详情；只读名单解析 id，catchtap/权限双闸，代次防串（M3）。 */
  onHeroPeerTap(e) {
    if (!this.data.canCourseInfo) return;
    const name = String((((e && e.currentTarget) || {}).dataset || {}).name || '');
    if (!name) return;
    const cid = this.viewClassId();
    const seq = (this._heroPeerGen = (this._heroPeerGen || 0) + 1);
    api.memberList({ public: 'manage', classId: cid }, { toast: false })
      .then((list) => {
        if (seq !== this._heroPeerGen) return;
        const hit = (list || []).find(x => String((x && x.name) || '') === name);
        if (!hit) { util.toast('未找到该成员'); return; }
        const memberId = Number(hit.id) || 0;
        if (!memberId) return;
        const myClassId = Number(((((getApp() || {}).globalData || {}).profile || {}).classId)) || 0;
        this.setData({ pinDetailShow: true, pinDetailMemberId: memberId,
          pinDetailClassId: (cid && cid !== myClassId) ? cid : 0, pinDetailName: name });
      })
      .catch(() => { util.toast('成员信息加载失败，请重试'); });
  },

  /* ---------------- 首页请假卡（1.0.5 追加，需求①②） ----------------
   * 班委/超管：**走已部署的 leaveBoard**（与「成员与分组」同源，返回 { date, list, stat }）——
   *            刻意不依赖追加批次新加的 leaveSummary 路由，避免「后端没更新到就整卡看不了」。
   * 辅导员    ：走 leaveSummary（其绑定范围内每班今日请假数，mode:'counselor'）。
   * 点击卡 → 班委/超管打开可撤销的名单弹层；辅导员点某班 → 拉该班名单（只读）。 */
  _loadLeaveHome() {
    if (this.data.leaveHomeMode === 'counselor') {
      api.leaveSummary({ classId: this.viewClassId() }, { toast: false })
        .then((r) => { if (r && r.classes) this.setData({ leaveHomeClasses: util.sortClasses(r.classes || []) }); })
        .catch(() => {});
      return;
    }
    api.leaveBoard({ classId: this.viewClassId() }, { toast: false })
      .then((r) => { if (r) this._setLeaveHomeClass(r); })
      .catch(() => {});
  },

  /**
   * 请假卡落地（2026-10-09 修「上午请假过了时间仍显示请假」）。
   *
   * 🔴 **这里原来只读 `stat`（日期口径），把后端返回的 `now` 整个丢了** ——
   *    而 `now` 才是「此刻真在请假时段内」的实时口径。于是上午请假的人到了下午
   *    卡片上仍然是请假（用户实拍）。后端 2026-10-08 定的口径分层是对的，
   *    是**首页没用上实时那一套**。
   *
   * ⚠️ **数字走实时、名单走日期**（用户 2026-10-09 定）：
   *    `stat`（今天有生效请假的全列，**含已过时段**）仍给名单 ——
   *    否则「上午请假、现在已回来」的人会从名单里凭空消失，用户会以为漏了记录；
   *    已过时段的那几行标 `over: true`（wxml 显示「已过时段」角标）。
   *    ⚠️ 代价是「卡片数字 ≠ 名单行数」—— 这是**有意的**，与 roster 页
   *    「今日请假 N 人」的口径分层同源（同一个人身上两个数字各有各的用处）。
   *
   * 🔴 老后端没返 `now` 时**不能**回落到 `stat`（那正是这个 bug）——
   *    宁可不显示数字也不能显示错的。
   */
  _setLeaveHomeClass(r) {
    const list = (r && r.list) || [];
    const now = (r && r.now) || null;
    const markOver = (x) => {
      /*
       * over = 「此刻不在这条假的时段内」（弹层名单 rows.filter(!over) 与后端 now 同口径）。
       * 🔴 2026-10-10 报障：多天假在首日晚上曾被误标已过（丢了日期区间）——已由下面的跨天分支彻底解决。
       *
       * v1.0.8.77 双口径（与后端 inLeaveWindow 逐字同构）：
       *   · 跨天（startDate≠endDate）= 连续区间：首日只卡下界、末日只卡上界、中间整天（含晚上）；
       *     只填一边时间 ⇒ 整天假两端不卡。
       *   · 单日 = 旧语义：时钟越过 endTime 才算已过（今天晚些时候的假不算已过）。
       */
      const today = util.todayStr();
      /* d1 写法保持门禁 check-leave-realtime-courseinfo 的锚点（原样，不改写法） */
      const d1 = String(x.endDate || x.startDate || today);
      const d0 = String(x.startDate || '');
      const s = String(x.startTime || ''), e = String(x.endTime || '');
      if (d0 && d1 && d0 !== d1) {
        /* 跨天连续 */
        if (!s || !e) return Object.assign({}, x, { over: false });           // 半边/无时段 ⇒ 整天
        const now2 = util.clockNow();
        if (today <= d0) return Object.assign({}, x, { over: now2 < s });      // 首日：只卡下界
        if (today >= d1) return Object.assign({}, x, { over: now2 > e });      // 末日：只卡上界
        return Object.assign({}, x, { over: false });                          // 中间整天
      }
      /* 单日：旧语义原样保留（写法也保持门禁 check-leave-realtime-courseinfo 的锚点） */
      if (today < d1) return Object.assign({}, x, { over: false });   // 区间还有未来天数
      if (today > d1) return Object.assign({}, x, { over: true });    // 区间整体已过去
      if (!x.startTime && !x.endTime) return Object.assign({}, x, { over: false });   // 整天假今天还没过完
      const now2 = util.clockNow();
      return Object.assign({}, x, { over: now2 > String(x.endTime) });   // 越过结束时刻才算已过
    };
    // 类型标签随行带上（纯函数、不改原对象）；leaveHomeRaw 仍是日期口径全列，
    // 课堂情况弹层继续用它算应到/实到，筛选只作用于下面两份展示列表。
    const rows = list.map(markOver).map(decorateLeaveType);
    const a = rows.filter(x => x.groupTag === 'A');
    const b = rows.filter(x => x.groupTag === 'B');
    const stat = (r && r.stat) || {};
    const patch = {
      leaveHomeClassName: (r && r.className) || '',
      leaveHomeDate: (r && r.date) || '',
      // ⚠️ **不再在这里赋 classFullName**（2026-10-09）：它一度从 `r.className` 取，
      //    但 leaveBoard **根本不返回 className**（本轮实测：返回只有
      //    date/list/stat/now）⇒ 这个赋值一直是空串，白留一层误导。
      //    班级名真正的来源是 duty.home 的 className（首页首屏就有）。
      leaveHomeRaw: rows,
      leaveHomeListA: a,
      leaveHomeListB: b
    };
    // 数字：实时口径。后端没给 now ⇒ 置null（wxml 不渲染数字），**不回落 stat**
    if (now && now.leave != null) {
      patch.leaveHomeLeave = now.leave;
      patch.leaveHomeLeaveA = now.leaveA != null ? now.leaveA : 0;
      patch.leaveHomeLeaveB = now.leaveB != null ? now.leaveB : 0;
      patch.leaveHomeHasNow = true;
      // 课堂情况弹层的请假名单：**同一份数据现算**（后端只回 now 的聚合计数，
      // 行级的「此刻在不在时段内」在前端判 —— 口径与 markOver 完全一致，
      // 用后端聚合计数 + 前端行级判断会导致两个数字对不上）。
      patch.leaveHomeNowList = rows.filter((x) => !x.over);
    } else {
      patch.leaveHomeHasNow = false;
      patch.leaveHomeNowList = [];
    }
    // 「今日共 N 人请假」= 日期口径行数（与名单行数恒等，供弹层标题与排班核对用）
    patch.leaveHomeTotal = stat.leave != null ? stat.leave : rows.length;
    this.setData(patch, () => {
      this._refreshLeaveImageUrls();
      this._scheduleLeaveWindowTimer();
      // v1.0.9.21：名单到位后再量一次 ⇒ 默认高度 = 刚好显示全部请假人员。
      // 已锁定（切过筛选 / 拖过档位）时组件内部早退，不会顶掉手动档位。
      const sheet = this.selectComponent('#leaveHomeSheet');
      if (sheet && sheet.resizeScroll) sheet.resizeScroll();
    });
  },

  /** 类型筛选：只改展示列表，leaveHomeRaw / leaveHomeNowList 保持全列不动 */
  _applyLeaveHomeType() {
    const key = this.data.leaveHomeType || 'ALL';
    const rows = this.data.leaveHomeRaw || [];
    const hit = key === 'ALL' ? rows : rows.filter((x) => x.reasonKey === key);
    // v1.0.9.21：第一次切筛选就把「全部」时刚好露全人员的高度锁住，
    // 之后切任何类型都不动面板（已拖档位的由组件内部早退，尊重手动选择）。
    const sheet = this.selectComponent('#leaveHomeSheet');
    if (sheet && sheet.lockHeight) sheet.lockHeight();
    this.setData({
      leaveHomeListA: hit.filter((x) => x.groupTag === 'A'),
      leaveHomeListB: hit.filter((x) => x.groupTag === 'B')
    }, () => {
      this._refreshLeaveImageUrls();
      // 切换筛选后行数变化 ⇒ 让弹层把高度平滑补间到新内容高（roster 请假弹层同款接法）。
      // 必须在 setData 回调里调：此刻内容已重排，spring-scroll 才量得到新高度。
      if (sheet && sheet.resizeScroll) sheet.resizeScroll();
    });
  },

  onLeaveHomeTypeFilter(e) {
    const key = String(e.currentTarget.dataset.key || 'ALL');
    if (!LEAVE_TYPE_FILTERS.some((x) => x.key === key) || key === this.data.leaveHomeType) return;
    this.setData({ leaveHomeType: key }, () => this._applyLeaveHomeType());
  },

  /** 小横条吸附落档：只记录本次高度；关闭时组件自动清档，下次打开回到「刚好显示全部」 */
  onLeaveHomeResize(e) {
    const h = Number(e && e.detail && e.detail.height);
    if (!(h > 0)) return;
    this.setData({ leaveHomeSheetH: h });
  },

  /**
   * 请假时段到点自动重拉（2026-10-09 需求①）。
   *
   * 为什么必须排这个定时器：卡片数字改成**实时口径**后，它得**自己会变** ——
   * 只靠 onShow 重拉的话，用户盯着首页不动，数字会一直停在旧值
   * （这正是用户报的现象）。首页已有 STALE_MS=20s 缓存，切回来会重拉，
   * 但「一直停在首页」这个场景不经过 onShow。
   *
   * 排到**下一个刷新点**：三个固定边界（上午 12:00 / 下午 18:00 / 午夜）**以及**
   * 当天请假记录各时段的开始/结束时刻（startTime/endTime）。
   * 🔴 只认三个写死边界时，19:00–20:40 这种时段的「开始」和「结束」都不在边界上 ⇒
   *    到点不翻面（用户报障）。把请假行自身的 startTime/endTime 也当刷新点即可自愈。
   * 到点重拉一次 leaveBoard，数字自动翻面。多档位只需排最近的那一个，
   * 翻面后 `_setLeaveHomeClass` 会再排下一次 ⇒ 自然形成链。
   *
   * ⚠️ 必须是 setTimeout 链而不是 setInterval：后者在 App 退到后台时
   *    仍会按墙钟触发，回到前台会补发一串过期请求。
   */
  _scheduleLeaveWindowTimer() {
    if (this._leaveWinTimer) { clearTimeout(this._leaveWinTimer); this._leaveWinTimer = null; }
    if (!this.data.leaveHomeHasNow) return;
    const now = util.clockNow();
    /*
     * 候选刷新点 = 三个固定边界（上午 12:00、下午 18:00、午夜）
     *            ∪ 当天请假记录各时段的开始/结束时刻（startTime/endTime）。
     * startTime/endTime 由后端 normTime() 归一为「HH:MM」（空串 = 整天假，不产生边界）。
     * 归一成 HH:MM 再比较：不补零的 '9:00' 与 '12:00' 直接比字符串会错序。
     * v1.0.8.77：跨天改成首日只卡下界/末日只卡上界后，这里仍把每条假的 start/end 都当候选点
     * ——只会「多刷新几次」（中间日多两个无关边界），不会显示错，故不动定时器逻辑。
     */
    const cands = ['12:00', '18:00', '00:00'];
    const push = (t) => {
      const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim());
      if (!m) return;
      cands.push((m[1].length === 1 ? '0' + m[1] : m[1]) + ':' + m[2]);
    };
    (this.data.leaveHomeRaw || []).forEach((r) => { push(r.startTime); push(r.endTime); });
    // 取**严格晚于此刻**的最近一个点
    let next = '';
    for (let i = 0; i < cands.length; i += 1) {
      if (cands[i] > now && (!next || cands[i] < next)) next = cands[i];
    }
    if (!next) return;                       // 今天都过完了 ⇒ 明天再算（onShow 会重排）
    const [hh, mm] = next.split(':').map(Number);
    const [nh, nm] = now.split(':').map(Number);
    const waitMs = Math.max(1000, ((hh * 60 + mm) - (nh * 60 + nm)) * 60 * 1000);
    this._leaveWinTimer = setTimeout(() => {
      this._leaveWinTimer = null;
      this._loadLeaveHome();
    }, waitMs);
  },

  /**
   * 批量换临时链接（1.0.6 需求③）：把弹层名单里的假条 fileID 一次换完。
   * ⚠️ 与 roster 页 `_refreshLeaveImageUrls` 同名同职责（各页一份，页面之间不互相引用）——
   *    云存储 fileID 默认「所有用户可读」，前端可直接换链渲染缩略图。
   */
  _refreshLeaveImageUrls() {
    const ids = [];
    const push = (x) => { if (x && x.image && ids.indexOf(x.image) < 0) ids.push(x.image); };
    (this.data.leaveHomeListA || []).forEach(push);
    (this.data.leaveHomeListB || []).forEach(push);
    (this.data.leaveHomeRaw || []).forEach(push);
    if (!ids.length) return;
    request.getTempFileURL(ids)
      .then((map) => {
        this.setData({ leaveImgUrls: Object.assign({}, this.data.leaveImgUrls || {}, map || {}) });
      })
      .catch(() => {});
  },

  /** v1.0.8.40：共享元素转场已回退 —— 直接打开标准贴底抽屉（从底部升起）。
   *  patch 里是标题 / 名单 / 加载态，与 show:true 同批下发，点开即弹不等待。 */
  _openLeaveSheet(patch) {
    this.setData(Object.assign({ leaveHomeShow: true }, patch));
  },

  /** 班委/超管：点击本班请假卡 → **立即**弹层（用 onShow 已拉到的名单），再后台刷新。
   *  v0.7.32 问题②：过去「先请求 leaveBoard、回来才开弹层」→ 点一下要等一段时间才弹。
   *  走已部署的 leaveBoard（不依赖 leaveSummary）；失败可见（主动动作）。 */
  onLeaveHomeOpen() {
    if (getApp().track) getApp().track.action('leave_open');
    this._openLeaveSheet({
      leaveHomeViewTitle: (this.data.leaveHomeClassName || '本班') + '请假',
      leaveHomeCanCancel: true,
      leaveHomeLoading: true,
      leaveHomeType: 'ALL'
    });
    api.leaveBoard({}, { toast: false })
      .then((r) => {
        if (r) this._setLeaveHomeClass(r);
        this.setData({ leaveHomeLoading: false });
      })
      .catch((err) => {
        this.setData({ leaveHomeLoading: false });
        util.toast((err && err.errMsg) || '名单加载失败，请重试');
      });
  },

  /** 辅导员：点击某班 → **立即**弹层（先空、显示加载中），再拉该班名单（只读）
   *  2026-10-04 修「名单加载失败」：过去调 leaveSummary({classId}) 并期望 mode:'class'，
   *  但后端 leaveSummary 的辅导员分支**从不认 classId**（恒回 mode:'counselor' 汇总），
   *  该分支从未实现过 ⇒ 必然失败。改走已部署的 leaveBoard（resolveClassId 认传入班级、
   *  staffClassIds 收口越权），返回 {date,list,stat}，名单结构与其完全一致。 */
  onLeaveHomeClassTap(e) {
    const cid = Number(e.currentTarget.dataset.id);
    const name = e.currentTarget.dataset.name || '';
    this._openLeaveSheet({
      leaveHomeViewTitle: name + '请假',
      leaveHomeCanCancel: false,
      leaveHomeListA: [],
      leaveHomeListB: [],
      leaveHomeLoading: true,
      leaveHomeType: 'ALL'
    });
    api.leaveBoard({ classId: cid }, { toast: false })
      .then((r) => {
        if (!r) {
          this.setData({ leaveHomeLoading: false });
          util.toast('名单加载失败，请重试');
          return;
        }
        const list = (r.list) || [];
        // 与班委入口同款类型标签 + 原始列表，筛选在辅导员视角同样可用（只读，不改数据）
        const rows = list.map(decorateLeaveType);
        this.setData({
          leaveHomeRaw: rows,
          leaveHomeListA: rows.filter(x => x.groupTag === 'A'),
          leaveHomeListB: rows.filter(x => x.groupTag === 'B'),
          leaveHomeLoading: false
        }, () => {
          this._refreshLeaveImageUrls();
          // 辅导员入口同款：名单回来后补量一次，默认高度刚好露全人员
          const sheet = this.selectComponent('#leaveHomeSheet');
          if (sheet && sheet.resizeScroll) sheet.resizeScroll();
        });
      })
      .catch((err) => {
        this.setData({ leaveHomeLoading: false });
        util.toast((err && err.errMsg) || '名单加载失败，请重试');
      });
  },

  onLeaveHomeClose() {
    this.setData({
      leaveHomeShow: false,
      leaveHomeLoading: false
    });
  },

  /**
   * 2026-12-15 方案1：复制当前筛选下的请假名单。
   * 名单取弹层已有的 leaveHomeListA/B（随事由筛选联动），经 leave-copy 单一真源脱敏拼装，
   * 零新增云请求；剪贴板失败 toast 不静默（M3）。
   */
  onLeaveHomeCopy() {
    const text = leaveCopy.buildLeaveCopy(
      this.data.leaveHomeClassName,
      this.data.leaveHomeDate,
      this.data.leaveHomeListA,
      this.data.leaveHomeListB
    );
    if (!text) { util.toast('当前没有可复制的请假名单'); return; }
    wx.setClipboardData({
      data: text,
      success() { util.toast('已复制请假名单'); },
      fail() { util.toast('复制失败，请重试'); }
    });
  },

  /* ================= 课堂情况弹窗（2026-10-09 需求②） =================
   * 班长/副班长点首页「今日课次」任意一行 → 弹出一段可直接发群的课堂情况文本，
   * 一键复制。文本形态（用户给的模板）：
   *   小学教育(专升本)示例班级A
   *   小学语文课程与教学论
   *   示例老师10 应到56人 实到55人
   *   课堂情况：正常
   *   000000000346示例成员46请假
   */

  /**
   * 点某一节课 → 组出这段文本。
   *
   * ⚠️ **应到人数是现算的**，口径与首页其它数字同源：
   *    全体课（groupScope 为空/null）⇒ 应到 = 本班在册人数（不含辅导员/测试账号/已停用）；
   *    A/B 组课 ⇒ 应到 = 该组人数。**实到 = 应到 − 此刻真在请假的人数**。
   *    请假名单用 `leaveBoard` 的 `now`（实时口径）—— 与卡片那个数字**同一个来源**，
   *    否则会出现「卡片说1 人在假、弹层说没人请假」。
   *
   * ⚠️ 应到人数需要成员名单，首页**常驻不加载**（为了首屏速度）⇒ 点开时才拉一次
   *    `memberList`。这是按需加载，不是每个课次都拉。
   */
  onCourseTap(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const s = (this.data.sessions || [])[idx];
    if (!s) return;
    // 🔴 选修课不进「课堂情况」（2026-10-16 首页并入选修课时加）：
    //    选修课 `sessionId=0`、不驱动值日 ⇒ `_loadCourseRoster` 按 sessionId 查名单只会得到
    //    一份无意义的空名单，班委会把它当真实数据发到群里。直接忽略点击。
    //    （未被守卫时的症状：选修课那行班长点得动、弹层标题是课程名但名单恒空。）
    if (s.isPersonal) return;
    /* 2026-12-05：普通成员点今日课次 → 只读课次信息弹层；班委/超管保持直达「课堂情况」不变。
     * 只读弹层只展示 duty.today 已下发的字段，不拉名单、不写库。 */
    if (!this.data.canCourseInfo) {
      this.setData({
        courseBriefShow: true,
        courseBrief: {
          name: s.name || '',
          periodText: s.periodTime ? (s.periodTime.start + '-' + s.periodTime.end) : ('第' + s.period + '节'),
          teacher: s.teacher || '',
          room: s.room || '',
          groupScope: s.groupScope || '',
          /* 2026-12-16 方案2：补复制真源所需字段，缺段自动省去，不出现 undefined */
          period: Number(s.period) || 0,
          dayOfWeek: Number(s.dayOfWeek) || 0,
          startTime: (s.periodTime && s.periodTime.start) || '',
          endTime: (s.periodTime && s.periodTime.end) || ''
        }
      });
      return;
    }
    this.setData({
      courseInfoShow: true,
      courseInfoLoading: true,
      courseInfo: null,
      // 课次信息先摆上（教师名可能为空，此时那一行由 wxml 隐藏）
      courseInfoTitle: s.name || '',
      courseInfoTeacher: s.teacher || '',
      courseInfoRoom: s.room || '',
      // 2026-12-04：同一课次的直达参数现算（不读中间态），供 footer「去考勤」使用
      courseInfoDate: util.todayStr(),
      courseInfoSessionId: Number(s.sessionId) || Number(s.id) || 0,
      courseInfoScope: (s.groupScope === 'A' || s.groupScope === 'B') ? s.groupScope : '',
      courseInfoClassId: this.viewClassId()
    });
    this._loadCourseRoster(s);
  },

  /** 拉本班名单 → 算应到 → 组文本 → 顺带把请假名单对齐到「此刻」 */
  _loadCourseRoster(s) {
    const need = !this.data.classRoster || !this.data.classRoster.length;
    const after = (rows) => {
      const roster = rows || [];
      this.setData({ classRoster: roster });
      // 请假名单用 `leaveHomeRaw`（**日期口径全列**）—— 不是 `leaveHomeNowList`。
      // 🔴 课堂情况问「这节课谁没来」，答「在这节课时段内请过假的人」（用户 2026-10-09 定）。
      //    用实时名单 ⇒ 上午的假到了下午就不算，**那节上午的课会被算成实到 = 应到**。
      this._buildCourseInfo(s, roster, this.data.leaveHomeRaw || []);
    };
    // 🔴 请假数据**可能还没到**（卡片的 leaveBoard 失败/慢、或用户刚进首页就点课次）
    //    ⇒ 先补拉一次再组文本，否则会输出一份「0 人请假」的假报告 ——
    //    那比报错更糟：班委会直接发到群里。
    //    ⚠️ 2026-10-09 删掉了原来的 `|| needClass` 分支：那个「去拉班级名」的
    //    动作查的是 `leaveBoard`，而**它根本不返回 className** ⇒ 白拉一次、
    //    班级名永远补不上（用户实拍两次都显示「本班」/「（班级）」）。
    //    班级名现在走 duty.home 的主路径（首屏就到），这里只需管请假数据。
    // 🔴🔴 判断条件必须跟**实际喂给 _buildCourseInfo 的那个字段**一致（2026-10-09 第三轮实拍）：
    //    `_buildCourseInfo` 已改用 `leaveHomeRaw`（日期口径全列），而这里还在判
    //    `leaveHomeNowList`（实时口径）⇒ 「nowList 已有但 raw 为空」时会**跳过补拉**
    //    ⇒ 静默输出「没人请假」的假报告（用户实拍：上午有人请了一上午假，课堂情况显示实到 = 应到）。
    // 2026-12-03：考勤与请假**并行**补拉；考勤失败一律降级为「无考勤」，
    //    绝不阻塞课堂情况弹层（请假内容仍要能看、能复制）。
    this._courseAtt = [];
    const attP = api.attendanceList(
      { sessionId: Number(s && s.sessionId) || 0, date: util.todayStr() },
      { toast: false }
    ).then((r) => { this._courseAtt = (r && r.list) || []; })
      .catch(() => { this._courseAtt = []; });
    const leaveEmpty = !this.data.leaveHomeRaw || !this.data.leaveHomeRaw.length;
    const leaveP = leaveEmpty
      ? api.leaveBoard({}, { toast: false })
          .then((r) => { if (r) this._setLeaveHomeClass(r); })
          .catch(() => {})
      : Promise.resolve();
    Promise.all([attP, leaveP]).then(() => this._loadRosterThen(s, need, after));
  },

  /** 名单：已有则直接用，没有才拉（与 _loadCourseRoster 的按需加载策略一致） */
  _loadRosterThen(s, need, after) {
    if (!need) { after(this.data.classRoster); return; }
    api.memberList({ public: 'manage' }, { toast: false })
      .then((list) => {
        // 与首页选人名单**同一套过滤**（通知弹层 `_loadNoticeMembers`）：
        // 停用的不算、辅导员（X）不算；测试账号后端已滤，前端不再重复判。
        const rows = (list || [])
          .filter((x) => x.status !== 'DISABLED')
          .filter((x) => x.groupTag !== 'X')
          .map((x) => Object.assign({}, x, { seq: util.seqOf(x.studentNo) }));
        after(rows);
      })
      .catch(() => after([]));
  },

  /**
   * 组课堂情况文本。
   *
   * ⚠️ **纯函数式**（自己算所有数，不读 data 里的中间态）—— 这样门禁能在内存里
   *    直接调用它真跑，不用模拟 setData 时序。
   *
   * @param s       课次（需 groupScope / periodTime）
   * @param roster  本班在册名单（已滤停用与辅导员）
   * @param leaveList今天有生效请假的人（**日期口径全列** leaveBoard.list，含 startTime/endTime）
   */
  _buildCourseInfo(s, roster, leaveList) {
    /* 2026-12-09 方案二：文本拼装抽到 utils/course-info-text.js 单一真源，
     * 首页与考勤页「复制考勤汇报」共用（M1）。这里只保留三参签名与 setData 接线，
     * 不改调用点、不改 data 字段，既有门禁的 UI 判据全部保持。 */
    const attList = this._courseAtt || [];
    const result = courseInfoText.buildCourseInfoText(s, roster, leaveList, attList, util.todayStr());
    this.setData({
      courseInfoLoading: false,
      courseInfoText: result.text,
      // 预览行与复制文本同源（都由 text 拆出），不会再出现「看到的≠复制的」
      courseInfoLines: result.lines,
      courseInfoExpected: result.expected,
      courseInfoActual: result.actual,
      courseInfoAbsentees: result.absentees
    });
  },

  onCourseInfoClose() {
    this.setData({ courseInfoShow: false, courseInfoLoading: false });
  },

  /** 2026-12-05：普通成员「课次信息」只读弹层关闭 */
  onCourseBriefClose() {
    this.setData({ courseBriefShow: false });
  },

  /** 2026-12-16 方案2：只读课次弹层「复制上课信息」——与课表页共用 course-copy 单一真源 */
  onCourseBriefCopy() {
    courseCopy.copyCourse(this.data.courseBrief || {});
  },

  /**
   * 2026-12-11 方案2：明日课次只读详情。
   * 🔴 所有身份（含班委/超管）一律只读 —— 明日课次还没到，绝不能进「课堂情况」或去考勤；
   *    不读 canCourseInfo、不拉名单、不写库，复用今日普通成员同款 courseBriefShow 弹层。
   * isPersonal 严格沿用今日 onCourseTap 的守卫：个人选修课保持纯展示行，不弹「全体」误导。
   */
  onTomorrowCourseTap(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const s = (this.data.tomorrowSessions || [])[idx];
    if (!s || s.isPersonal) return;
    this.setData({
      courseBriefShow: true,
        courseBrief: {
        name: s.name || '',
        periodText: s.periodTime ? (s.periodTime.start + '-' + s.periodTime.end) : ('第' + s.period + '节'),
        teacher: s.teacher || '',
        room: s.room || '',
        groupScope: s.groupScope || '',
        /* 2026-12-16 方案2：补复制真源所需字段（两处入口同口径） */
        period: Number(s.period) || 0,
        dayOfWeek: Number(s.dayOfWeek) || 0,
        startTime: (s.periodTime && s.periodTime.start) || '',
        endTime: (s.periodTime && s.periodTime.end) || ''
      }
    });
  },

  /** 2026-12-04：课堂情况 1 跳直达该课次考勤。
   *  沿用 canCourseInfo / canLeave 双闸（普通成员看不到弹层与按钮，后端仍会再拦）；
   *  先关弹层再跳，避免返回后看到上一节课的旧文案。参数与考勤页 onLoad 逐字对齐。 */
  onCourseInfoGoAtt() {
    if (!this.data.canCourseInfo || !this.data.canLeave) return;
    const sid = Number(this.data.courseInfoSessionId) || 0;
    if (!sid) { util.toast('该课次暂不支持点名'); return; }
    this.setData({ courseInfoShow: false, courseInfoLoading: false });
    wx.navigateTo({
      url: '/pkg-manage/attendance/index?classId=' + Number(this.data.courseInfoClassId || 0) +
        '&name=' + encodeURIComponent(this.data.classFullName || '') +
        '&date=' + this.data.courseInfoDate +
        '&sessionId=' + sid +
        '&scope=' + this.data.courseInfoScope
    });
  },

  /** 一键复制（需求②）：整段纯文本写剪贴板 */
  onCourseInfoCopy() {
    const t = this.data.courseInfoText || '';
    if (!t) { util.toast('内容还没准备好'); return; }
    wx.setClipboardData({
      data: t,
      success() { util.toast('已复制，去群里粘贴吧'); },
      fail() { util.toast('复制失败，请长按上方文字手动复制'); }
    });
  },

  /**
   * 行内「假条缩略图 / 传假条」（1.0.6 需求①②③）：
   *   无图 → 直接选图上传；
   *   有图 → **动作面板**给两个动作：查看大图 / **重新上传**（容错：传错了能重来）。
   * ⚠️ 为什么不给缩略图绑「长按重传」：长按没有提示、没有确认、还容易和「点击看大图」
   *    打架；动作面板把两个动作都写出来，用户不用猜。
   * ⚠️ 辅导员（无登记权）点缩略图只预览，不给「重新上传」—— 后端 requireLeaveRegister
   *    也会真拦，这里只是别让他看见一个点了会失败的选项。
   * ⚠️ 撤销从这里拿掉了（需求①）：撤销**只在请假登记弹层里保留**。首页离登记入口太远，
   *    误触一次要跑好几跳才能补救；补偿入口是弹层底部那行「去请假登记」（见下方）。
   */
  onLeaveHomeImageTap(e) {
    if (this.data.leaveHomeBusy) return;
    const d = e.currentTarget.dataset || {};
    const leaveId = Number(d.id);
    if (!leaveId) return;
    if (String(d.has) !== '1') { this._uploadLeaveImage(leaveId); return; }
    if (!this.data.canLeave) { this._previewLeaveImage(leaveId); return; }
    wx.showActionSheet({
      itemList: ['查看大图', '重新上传'],
      success: (r) => {
        if (r.tapIndex === 0) this._previewLeaveImage(leaveId);
        else if (r.tapIndex === 1) this._uploadLeaveImage(leaveId);
      },
      fail: () => {}
    });
  },

  /**
   * 选图 → 前端直传云存储 → 调 adjust.leaveImageSet 落库。
   * ⚠️ **已上传过也能再来一遍**（容错）：后端 `leaveImageSet` 在覆盖前会 deleteFile 掉旧
   *    fileID，所以重传不用改后端，也不会留下两张孤儿图。
   */
  _uploadLeaveImage(leaveId) {
    if (util.readonlyBlocked()) return;   // 只读预览（演示班 / 体验版）：不选图、不上传
    if (!this.data.canLeave) { util.toast('仅班委可上传假条'); return; }
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (r) => {
        const p = (r.tempFiles || [])[0] && (r.tempFiles || [])[0].tempFilePath;
        if (!p) return;
        this.setData({ leaveHomeBusy: true });
        wx.showLoading({ title: '上传假条…', mask: true });
        request.uploadFile('leave/' + Date.now() + '-' + Math.floor(Math.random() * 10000) + '.jpg', p)
          .then((fileId) => api.leaveImageSet({ leaveId, fileId }, { toast: false }))
          .then(() => {
            wx.hideLoading();
            this.setData({ leaveHomeBusy: false });
            util.toast('假条已上传');
            this._refreshLeaveHome();
          })
          .catch((err) => {
            wx.hideLoading();
            this.setData({ leaveHomeBusy: false });
            util.toast((err && err.errMsg) || '假条上传失败，请重试');
          });
      }
    });
  },

  /** 预览假条：云存储的 fileID 不能直接喂给 previewImage，先换临时链接
   *  ⚠️ 缩略图已经批量换过一次（_refreshLeaveImageUrls），命中缓存就别再请求 +
   *    别再闪「加载图片…」遮罩（点缩略图是高频操作，每次都闪一下很廉价）。 */
  _previewLeaveImage(leaveId) {
    let fileId = '';
    const findIn = (arr) => {
      const it = (arr || []).find(x => x.leaveId === leaveId);
      if (it && it.image) fileId = it.image;
    };
    findIn(this.data.leaveHomeListA);
    if (!fileId) findIn(this.data.leaveHomeListB);
    if (!fileId) findIn(this.data.leaveHomeRaw);
    if (!fileId) { util.toast('没有假条图片'); return; }
    const cached = (this.data.leaveImgUrls || {})[fileId];
    if (cached) { wx.previewImage({ urls: [cached], current: cached }); return; }
    wx.showLoading({ title: '加载图片…', mask: true });
    request.getTempFileURL([fileId])
      .then((map) => {
        wx.hideLoading();
        const url = (map || {})[fileId];
        if (!url) { util.toast('图片加载失败'); return; }
        wx.previewImage({ urls: [url], current: url });
      })
      .catch(() => { wx.hideLoading(); util.toast('图片加载失败'); });
  },

  /** 传完假条刷新弹层名单（不重开弹层：重开会闪一下） */
  _refreshLeaveHome() {
    api.leaveBoard({}, { toast: false })
      .then((r) => { if (r) this._setLeaveHomeClass(r); })
      .catch(() => {});
  },

  /**
   * 弹层底部「需要撤销？去请假登记 ›」。
   * ⚠️ 必带 openLeave=1：roster 的 onLoad 接这个参数，名单加载完自动展开登记弹层。
   *    不带的话用户落地还要自己找「请假人数」入口 —— 等于没省跳，这行白了写。
   * ⚠️ 本班卡恒为 classId=0（roster 带 0 = 后端按生效身份回退本班）。
   */
  onLeaveHomeGotoRoster() {
    wx.navigateTo({ url: '/pkg-manage/roster/index?openLeave=1' });
  },

  /** 点关注的学生 → 见上方 onPinTap（2026-11-14 随卡片迁回首页） */

  onUnload() {
    theme.unmount(this);   // 深色模式（C-4）：摘掉主题订阅，否则 setData 到已销毁实例
    if (this._doneTimer) { clearTimeout(this._doneTimer); this._doneTimer = null; }
    if (this._audio) { this._audio.destroy(); this._audio = null; }
    // 请假时段翻面定时器（2026-10-09 需求①）：最长可跨小时，不清会在页面销毁后
    // 仍触发 _loadLeaveHome ⇒ 对已销毁实例 setData（报错 + 泄漏闭包）。
    // ⚠️ 必须加在**这个** onUnload 里 —— 本页生命周期同名后者覆盖前者。
    if (this._leaveWinTimer) { clearTimeout(this._leaveWinTimer); this._leaveWinTimer = null; }
  },

  /* ⚠️ 本页的 onHide 在文件上方（与 _leaveWinTimer 的说明写在一起）——
   *    2026-10-28 之前这里还有第二个 onHide，把上面那个整块顶掉了（定时器泄漏）。
   *    合并后只有一个，别在这里再补。 */

  _renderDate() {
    const d = new Date();
    const wd = util.weekdayCn(util.todayWeekday());
    this.setData({
      dateText: (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + wd
    });
  },

  load(force) {
    /*
     * 班委行动卡（2026-11-30）：独立静默重拉，放在 STALE_MS 早退之前——
     * 每次 onShow / 下拉刷新 / 身份或班级变化都会刷新，且不与 dutyToday 首屏互相等待。
     * 在途并发由 _loadCommitteeActions 内部的 _actInFlight 拦截。
     */
    this._loadCommitteeActions();
    /*
     * 需求①「切换页面若无变化则无需重载」：Tab 切换回来时，只要上一次数据还很新鲜
     * （STALE_MS 内拉过），就直接复用已渲染的内容、连请求都不发 —— 切回来「秒显」。
     * 显式操作（点开 Hero 弹层后换班等）走 `load(true)` 强制刷新。
     */
    const now = Date.now();
    if (!force && this._hasData && this._lastLoad && now - this._lastLoad < STALE_MS) {
      return;
    }
    /*
     * 冷启动瞬时缓存（2026-11-01 修「首页加载慢」）：本地还没有内存数据（_hasData 仍 false，
     * 即首次进首页 / 被杀后重进）时，先读上次成功写入的课次快照**同步秒显**，再后台刷新。
     * 这样冷启动首屏不再等云函数（1~3s 冷启动），用户立刻看到上次的课表/值日；
     * 真实数据回来后原地覆盖，几乎无感。仅当「无内存数据且无缓存」才走骨架屏。
     * ⚠️ 解绑(_handleUnbound)已清缓存 ⇒ 不会串显上一位成员的数据。
     */
    if (!this._hasData) {
      const snap = this._readHomeCache();
      if (snap) {
        this.setData(Object.assign({ loading: false, failed: false, unbound: false }, snap), () => {
          // 2026-12-05：缓存里的时间状态是上一次写入时的，秒显后立刻按当前时刻重算一次，
          // 防冷启动或跨时段切回时短暂闪现陈旧的「进行中 / XX分后」标签。
          // 2026-12-06：秒显后还必须重排到点链，否则缓存距下课 >60 分钟时会一直睡到上课点，
          // 跨过开课前 60 分临界点没人翻面，整小时卡在「下一节」。幂等，自动清旧计时器。
          this._refreshDoneFlags();
          this._scheduleDoneTimer();
        });
        this._hasData = true;          // 已可秒显，避免下面再弹骨架
        this._paintedFromCache = true;
      }
    }
    /*
     * 页面实例在 Tab 切换时**不会销毁**，data 里还是上一次的内容 ——
     * 所以「切回首页闪一下骨架」纯粹是自己造成的：无条件 `loading: true` 会把
     * 屏幕上的内容整页替换成骨架，等云函数回来再换回去。
     * 有内容就保持内容、后台静默刷新（与通知页同一套策略）。
     */
    const hasContent = !!this._hasData;
    if (!hasContent) this.setData({ loading: true, failed: false });
    // 🔴 选修课（personal_course）与 dutyToday 是两条独立链路，并行拉以免拖慢首屏；
    //    任一失败都不阻断另一条（catch 内已兜成空数组）。
    // Stage 4C：当核心热单体灰度开关开启时优先走 core.bootstrap 单鉴权首屏聚合，失败无感回退 dutyToday。
    const cid = this.viewClassId();
    const fetchToday = () => {
      const pToday = api.dutyToday({ classId: cid }, { toast: false, retry: 2 });
      return pToday;
    };
    const pToday = (request && typeof request.isCoreRouteEnabled === 'function'
      && request.isCoreRouteEnabled() && typeof api.bootstrap === 'function')
      ? api.bootstrap({ classId: cid }, { toast: false, retry: 1 })
        .then((boot) => {
          if (boot && boot.dutyToday) {
            if (boot.msgBadge && typeof boot.msgBadge.unreadCount === 'number') {
              this.setData({ noticeUnacked: boot.msgBadge.unreadCount });
            }
            return boot.dutyToday;
          }
          return fetchToday();
        })
        .catch(() => fetchToday())
      : fetchToday();
    const pPersonal = this._loadPersonalCourses();
    return Promise.all([pToday, pPersonal])
      .then(([r]) => {
        const myDuty = r.myDuty || null;
        const tomorrowDuty = r.myTomorrowDuty || null;
        const nextDuty = r.myNextDuty || null;
        /* 2026-12-06 方案二：Hero 四段承接——今日 → 明日 → 未来最近一次已发布 → 近期无值日。
           heroDuty 是唯一展示对象：同伴与「查看详情 ›」统一从它取，onHero 也只认它（M1 单点）。 */
        const heroDuty = myDuty || tomorrowDuty || nextDuty;
        const heroTomorrow = !myDuty && !!tomorrowDuty;
        const heroNext = !myDuty && !tomorrowDuty && !!nextDuty;
        /* 2026-12-07：未来预告只认有效待值日态（与云函数 myNextDuty 的 NOT IN ('SWAPPED_OUT','LEAVE') 同口径，M1）。
           请假 / 已换出的未来行不得覆写「下次你值日」；今日/明日 LEAVE 仍走 HERO.LEAVE 正常展示，不受影响。 */
        const nextEligible = !nextDuty || (nextDuty.status !== 'LEAVE' && nextDuty.status !== 'SWAPPED_OUT');
        /* 1.0.8.84 / 2026-12-06 课前演讲：后端回今天/明天，或今明无时回未来 7 天最近 1 条已发布。
           文案在 JS 算好，wxml 不计算；未来日期用 M月D日，绝不误标成「明天」。 */
        const mySpeech = (r.mySpeech || []).map(x => Object.assign({}, x, {
          dayText: x.date === r.today ? '今天' : (x.date === r.tomorrow ? '明天' : nextDutyText(r.today, x.date).dateText || x.date),
          slotText: x.slot === 'am' ? '上午' : '下午',
          doneText: x.done ? '已演讲' : '未演讲'
        }));
        // 分组可见性用的「本组」取**本次 dutyToday 返回的 member.groupTag**（后端 me.group_tag 的权威值），
        // 而不是 globalData.profile.groupTag —— 后者在「切换测试账号」模拟态下仍是超管本人，
        // 会拿超管的组去过滤被模拟账号的课次，导致 A/B 组错乱（班长/副班长看串组）。
        const groupTag = (r.member && r.member.groupTag) || this._groupTag();
        let hero = null;
        let heroSub = '';
        let periodText = '';
        if (heroDuty) {
          hero = HERO[heroDuty.status] || HERO.PENDING;
          if (heroTomorrow) hero = Object.assign({}, hero, { title: '明天你值日' });
          if (heroNext && nextEligible) hero = Object.assign({}, hero, { title: '下次你值日', cls: (hero.cls || 'plain') + ' next' });
          const baseSub = [util.fmtRoom(heroDuty.room), heroDuty.courseName, heroDuty.groupScope ? heroDuty.groupScope + ' 组' : '全体']
            .filter(Boolean).join(' · ');
          if (heroNext) {
            // 今明无值日但未来有已发布：日期/星期/距今天数/课次（保洁走「18点前」文案）
            const nt = nextDutyText(r.today, heroDuty.classDate);
            heroSub = [nt.dateText, nt.weekText, nt.daysText, util.whenText(heroDuty.kind, heroDuty.period), baseSub]
              .filter(Boolean).join(' · ');
          } else {
            heroSub = baseSub;
          }
          // 保洁（kind='CLEAN'）显示「18点前」；它没有 periodTime（后端已置空），
          // 避免出现「18点前 · 16:00」这种自相矛盾的组合
          periodText = util.whenText(heroDuty.kind, heroDuty.period) + (heroDuty.periodTime ? ' · ' + heroDuty.periodTime.start : '');
        }
        this._hasData = true;
        this._lastLoad = Date.now();
        const patch = {
          loading: false,
          failed: false,
          unbound: false,
          myDuty,
          /* 1.0.8.84 Hero 补位/演讲：明天值日 + 我的课前演讲
             2026-12-06：未来最近已发布值日 + Hero 唯一展示对象 */
          tomorrowDuty,
          heroTomorrow,
          mySpeech,
          nextDuty,
          heroDuty,
          heroNext,
          hero,
          heroSub,
          periodText,
          // 今日 / 明日课次各并入「本人选修课」（2026-10-16 需求 A）。
          // · 今日 = util.todayWeekday()；明日 = 今天+1 的星期（跨周自动回绕：周日→1）。
          // · currentWeek 用后端 dutyToday 返回的权威值，周次过滤与值日/课表同一口径。
          sessions: roomStrip.buildRoomChangeStrips(this._markDone(this._mergePersonalCourses(
            this._filterSessions(r.sessions || [], groupTag),
            this._personalCourses, util.todayWeekday(), r.currentWeek)), minsOfTime),
          tomorrowSessions: this._mergePersonalCourses(
            this._filterSessions(r.tomorrowSessions || [], groupTag),
            this._personalCourses, this._tomorrowWeekday(), r.currentWeek),
          tomorrowText: this._fmtDay(r.tomorrow),
          pendingSwapCount: r.pendingSwapCount || 0,
          unreadNotice: this._fmtNotice(r.unreadNotice),
          isAdmin: !!r.isAdmin,
          // 班级全称（2026-10-09）：**duty.home 的主路径**，不是 leaveBoard ——
          // leaveBoard / member.list / class.list 都不返回班级名（实测确认），
          // 所以只能由首页首屏这个本来就在调的接口带回来。
          classFullName: r.className || this.data.classFullName || '',
          member: r.member || null,
          currentWeek: r.currentWeek || 1,
          weekText: '第 ' + (r.currentWeek || 1) + ' 周'
        };
        this.setData(patch);
        // 冷启动瞬时缓存（2026-11-01）：成功即落盘，下次进首页秒显，不再等云函数冷启动
        this._writeHomeCache({
          myDuty: patch.myDuty, hero: patch.hero, heroSub: patch.heroSub, periodText: patch.periodText,
          tomorrowDuty: patch.tomorrowDuty, heroTomorrow: patch.heroTomorrow, mySpeech: patch.mySpeech,
          nextDuty: patch.nextDuty, heroDuty: patch.heroDuty, heroNext: patch.heroNext,
          sessions: patch.sessions, tomorrowSessions: patch.tomorrowSessions, tomorrowText: patch.tomorrowText,
          pendingSwapCount: patch.pendingSwapCount, unreadNotice: patch.unreadNotice, isAdmin: patch.isAdmin,
          classFullName: patch.classFullName, member: patch.member, currentWeek: patch.currentWeek, weekText: patch.weekText
        });
        // 今日课次「已上完」灰化：数据落盘后排一个到点自动翻面的计时器
        this._scheduleDoneTimer();
        const tb = typeof this.getTabBar === 'function' ? this.getTabBar() : null;
        // 值相同就不写：每次 onShow 都 setData 会让 tabBar 多渲染一轮（视觉抖动）
        const dotNext = (r.pendingSwapCount || 0) > 0;
        if (tb && tb.data && tb.data.dot !== dotNext) tb.setData({ dot: dotNext });
        // 主页弹层（不阻塞首屏）：先看「通知一次性弹窗」，再看「更新公告」，未读才弹
        this._loadPopups();
      })
      .catch((e) => {
        const code = e && e.errCode;
        const unbound = code === 40001 || code === 40002;
        // 已秒显了缓存内容（_paintedFromCache）/ 已有内容 ⇒ 刷新失败对用户无感，保持显示不打错误屏；
        // 完全没内容（首次且无缓存）才弹「数据没加载出来 · 重新加载」。
        const failed = !hasContent && !this._paintedFromCache && !unbound;
        if (unbound) { try { wx.removeStorageSync(this._homeCacheKey()); } catch (e2) {} }
        this.setData({ loading: false, unbound, failed });
      });
  },

  onReload() { this.load(true); },

  /* v1.0.5：spring-scroll 下拉刷新 → 强制重载并收起指示器 */
  onRefresh() {
    Promise.resolve(this.load(true)).then(() => {
      const sc = this.selectComponent('#homeMain');
      if (sc && sc.finishRefresh) sc.finishRefresh();
    }).catch(() => {
      const sc = this.selectComponent('#homeMain');
      if (sc && sc.finishRefresh) sc.finishRefresh();
    });
  },

  goBind() { wx.reLaunch({ url: '/pages/bind/index' }); },

  /* ---------------- 主页弹层：通知一次性弹窗 + 更新公告 ----------------
   * 两类弹窗共用「未读才弹、看过不再弹」，但**有先后**：通知弹窗 > 更新公告，
   * 一次只弹一层（关掉通知弹窗后，更新公告下次进主页再弹），避免叠两层把首屏糊住。
   *   ① 通知一次性弹窗（v1.0.5）：发布通知勾了「弹出一次性弹窗」→ 取「我可见、没看过」的
   *      最新一条弹一次。「我可见」由 msgList 的可见性 SQL 保证（本班 / 指定 / 按职位…），
   *      「看过」= 关闭时写 notice_popup_seen（每人每条一次，与更新公告机制完全隔离）。
   *   ② 更新公告（v0.7.25）：超管发、全员弹一次；「看过」= 关闭时写 member.app_notice_seen。
   * 拉取失败静默（都不是关键路径，不为准入 / 首屏让路）。 */
  _loadPopups() {
    this._popupSeenIds = this._popupSeenIds || {};   // 本会话已关掉的弹窗 id，防「关掉又被缓存弹回来」
    api.msgList({}, { toast: false })
      .then((list) => {
        const pop = (list || []).find(n =>
          n.popup && !n.popupSeen && !n.isPublisher && !this._popupSeenIds[n.id]);
        if (pop) { this.setData({ npopNotice: pop, npopSheetShow: true }); return null; }
        return this._loadAppNotice();
      })
      // 通知列表挂了也别把更新公告一起吞掉
      .catch(() => { this._loadAppNotice(); });
  },

  /** 更新公告：未读才弹（appNoticeLatest + appNoticeSeen，全局单条只增不减） */
  _loadAppNotice() {
    return api.appNoticeLatest({}, { toast: false })
      .then((r) => {
        const n = r && r.notice;
        if (n && !n.seen) this.setData({ anncNotice: n, anncSheetShow: true });
      })
      .catch(() => {});
  },

  /** 关闭「通知一次性弹窗」：写已读 + 记本会话，避免关掉后又被旧缓存重新弹出来 */
  onNpopDismiss() {
    const n = this.data.npopNotice || {};
    if (this.data.npopSheetShow && n.id) {
      this._popupSeenIds = this._popupSeenIds || {};
      this._popupSeenIds[n.id] = true;
      api.msgPopupSeen({ noticeId: n.id }, { toast: false }).catch(() => {});
    }
    this.setData({ npopSheetShow: false });
  },

  onAnncDismiss() {
    const n = this.data.anncNotice || {};
    if (this.data.anncSheetShow && n.id) {
      api.appNoticeSeen({ noticeId: n.id }, { toast: false }).catch(() => {});
    }
    this.setData({ anncSheetShow: false });
  },

  _groupTag() {
    const app = getApp();
    return (app && app.globalData.profile && app.globalData.profile.groupTag) || '';
  },

  /**
   * 'YYYY-MM-DD' → '9月26日 周六'。
   * 星期必须用**本地时区**构造再 getDay()：走 toDate()+getUTCDay() 会因为 +08:00 位移
   * 落到前一天（项目里踩过的「星期整体差一天」坑）。
   */
  _fmtDay(dateStr) {
    const p = String(dateStr || '').split('-');
    if (p.length < 3) return '';
    const d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    const wd = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
    return Number(p[1]) + '月' + Number(p[2]) + '日 周' + wd;
  },

  /**
   * 今日课次按分组可见性过滤 + **去重**。
   *
   * 去重的来由（2026-10-07 用户实锤）：同一门课在 `session` 表里可能同时存在
   * 「全体课(group_scope=NULL)」与「A/B 组课」两条**同一天、同一节、同一教室**的记录
   * （青果导入会这么留）。组别过滤后两条都留下 ⇒ 首页「今日/明日课次」把同一节课
   * 显示两遍，一条标 A 组、一条标全体（用户原话「显示了两个相同的课」）。
   *
   * 口径：按 (日期, 第几节, 课程名) 判重，**保留分组课**（更具体的那条，
   * 与全班课表按组查看时看到的一致）；只有全体课时才留全体课那条。
   * 不同日期 / 不同节次 / 不同课名的**不去重**（那些是真的两节课）。
   */
  _filterSessions(sessions, tag) {
    const list = Array.isArray(sessions) ? sessions : [];
    // 本组：优先用调用方传入的权威值（来自 dutyToday 的 member.groupTag），否则回退 globalData.profile。
    // ⚠️ 空组（班委/超管未分到 A/B，或 A/B 组本身为空）→ 仅保留「全体」课次，
    //    绝不把 A/B 两组课都列出来（2026-10-10 修：空组时旧实现回落成「全部显示」，
    //    于是班长/副班长在首页看到 A 组 + B 组 + 全体）。
    const t = (tag != null && tag !== '' && tag !== 'X') ? tag : this._groupTag();
    const visible = t
      ? list.filter(s => !s.groupScope || s.groupScope === t)
      : list.filter(s => !s.groupScope);
    const seen = {};
    const out = [];
    visible.forEach(s => {
      // ⚠️ 后端 `sessionsOnDate` 返回的对象**没有 classDate**（同一天的课次都在这一个数组里），
      //    所以判重键用 (节次, 课程名, 教室)。带上教室是为了「同名同节但不同教室」的两门课不被误合并。
      const room = util.fmtRoom(s.room);
      const key = [s.period || '', s.name || '', room].join('|');
      const prev = seen[key];
      if (prev === undefined) {
        seen[key] = s;
        out.push(Object.assign({}, s, { room }));
        return;
      }
      // 同一格已有条目：只在「已有的是全体课、这条是分组课」时替换，分组课优先
      if (!prev.groupScope && s.groupScope) {
        out[out.indexOf(prev)] = Object.assign({}, s, { room });
        seen[key] = s;
      }
    });
    return out;
  },

  /** 明日的星期（1..7）。周日=7 ⇒ 明日=1（**必须回绕**，否则周日会算出 8 永远匹配不上）。 */
  _tomorrowWeekday() {
    return (util.todayWeekday() % 7) + 1;
  },

  /**
   * 给「今日 / 明日课次」每行补一个稳定的唯一 `key`（渲染层 wx:key 用）。
   *
   * 🔴 **为什么必须materialize成字段，不能写在 WXML 里**（2026-10-16 修正）：
   *   `wx:key` 的值只接受**属性名**（框架内部做 `item[key]` 取值），
   *   **不接受 `{{ }}` 表达式**。全仓 33 种 wx:key 写法都是裸属性名（`id` / `*this` / `key` …），
   *   上一版图省事写成 `wx:key="{{item.isPersonal ? 'pid' : 'sessionId'}}"`，
   *   属于全项目唯一一处「表达式当 key」⇒ 渲染层报错，DevTools 日志：
   *     `[渲染层错误] Uncaught SyntaxError: Failed to execute 'appendChild' on 'Node': missing ) after argument list`
   *     `[渲染层错误] Framework inner error (expect FLOW_INITIAL_CREATION end but got FLOW_CREATE_NODE)`
   *   所以派生值一律在 JS 里算好（与项目铁律「WXML 不做逻辑」一致）。
   *
   * 为什么不能用裸 `sessionId`：选修课的 `sessionId` 恒为 0（个人课次没有 session 身份），
   * 多门选修课会撞同一个 key ⇒ 列表增删时 diff 错位（input 值 / 开关态串行）。
   * 加前缀区分两个 id 空间：全班课次 `s<sessionId>`、个人选修课 `p<pid>`。
   */
  _withRowKey(arr) {
    return (arr || []).map((s, i) => {
      const cur = s || {};
      if (cur.key) return cur;
      const k = cur.isPersonal
        ? 'p' + (Number(cur.pid) || 0)
        : 's' + (Number(cur.sessionId) || Number(cur.id) || i);
      return Object.assign({}, cur, { key: k });
    });
  },

  /**
   * 把「我」的个人选修课并进首页课次（2026-10-16 用户需求 A）。
   *
   * 用户原话：「首页显示的今日课次自己的选修课仅自己可见，明日有选修课也显示到明日课次中」。
   *
   * 🔴 为什么首页原本看不到选修课：
   *   首页课次的数据源是 `duty.home`（值日语义）—— 后端只 JOIN `duty`+`session`+`course`，
   *   而选修课存在**独立表 `personal_course`**（不驱动值日、不进 `session`），两条链路天然不通。
   *   课程表页能显示是因为它额外拉了 `electiveList` 并用 `_mergePersonal` 合并；首页此前没接。
   *
   * 口径：
   *  · **仅本人可见** —— `electiveList` 后端已按 `member_id = 本人` 过滤，端上不构造他人课程。
   *  · **只并今日/明日** —— 其它星期的选修课属于课表页的职责，首页不重复列。
   *  · **周次过滤** —— `weeks` 为区间（`6-13`）或显式列表时才在对应周出现；空则按 `weekRule` 判。
   *  · **不参与值日** —— `sessionId: 0`（不挂值日表）、无 duty 归属 ⇒ 不会被算成「我的值日」，
   *    也不会进「课堂情况」弹层的值日统计。
   *  · **样式区分** —— 打 `isPersonal` 标记，wxml 可据此加一个「选修」角标。
   */
  _mergePersonalCourses(list, personal, targetDow, weekNo) {
    const out = Array.isArray(list) ? list.slice() : [];
    const dow = Number(targetDow) || 0;
    // 星期算不出来也得给行补 key（列表照样渲染，只是不并选修课）
    if (!dow) return this._withRowKey(out);
    // 周次：**优先用 dutyToday 返回的 currentWeek**（后端权威，与值日/课表同一口径），
    // 拿不到时退回本地按 termStart 算（weekOfDate 依赖 tt 模块的 _termStart，
    // 首页没有 setClass 过，只有兜底默认值，故不能作为首选）。
    const week = Number(weekNo) || tt.weekOfDate(util.todayStr());
    // 节次时间表（2026-10-29）：personal_course 只存 period（第几节），没有 start/end；
    // 从班级 config.periodTime（[{period,start,end}]）按节次补上，时间列才不会退化成「第N节」。
    const cfgPt = (getApp().globalData.config && getApp().globalData.config.periodTime) || [];
    const ptMap = {};
    cfgPt.forEach(pt => { if (pt && pt.period != null) ptMap[Number(pt.period)] = pt; });
    (personal || []).forEach(p => {
      if (Number(p.dayOfWeek) !== dow) return;                     // 只并目标日（今日或明日）
      if (!week) return;                                           // 周次算不出来就不显示（宁缺毋滥）
      if (!tt.matchesWeeks(p.weeks || '', week, p.weekRule || 'ALL')) return;   // 周次不命中就不显示
      const periodNo = Number(p.period) || 0;
      const pt = ptMap[periodNo];
      out.push({
        sessionId: 0,           // 个人课次没有 session 身份 ⇒ 不参与值日 / 调课
        pid: Number(p.id) || 0,
        name: p.name || '',
        teacher: p.teacher || '',
        room: util.fmtRoom(p.room),
        period: Number(p.period) || 0,
        dayOfWeek: dow,
        weekRule: p.weekRule || 'ALL',
        weeks: p.weeks || '',
        groupScope: null,       // 无分组语义，任何分组视图都显示
        isPersonal: true,       // 供 wxml 加「选修」角标、避免被误认成值日
        // 有节次时间就显示时段（与全班课一致）；节次表缺该节才退回 null → wxml 显示「第N节」
        periodTime: pt && pt.start && pt.end ? { start: pt.start, end: pt.end } : null
      });
    });
    // 唯一汇合点：全班课次（去重后）+ 本次并入的选修课一起补 key，
    // 今日 / 明日两条链路都走这里 ⇒ WXML 只写 wx:key="key" 即可。
    return this._withRowKey(out);
  },

  /** 拉「我」的选修课（仅本人可见），写进 this._personalCourses 供今日/明日两处合并 */
  _loadPersonalCourses() {
    return api.electiveList({}, { toast: false, retry: 2 })
      .then((r) => { this._personalCourses = (r && r.list) || []; })
      .catch(() => { this._personalCourses = []; });
  },

  /* ---------------- 首页冷启动瞬时缓存（2026-11-01 修「首页加载慢」） ----------------
   * 首屏门控的 dutyToday 云函数冷启动要 1~3s，且偶发超时。把上次成功课次快照落本地，
   * 冷启动（无内存数据）先同步秒显，再后台刷新 —— 用户立刻看到上次的课表/值日，几乎无感。
   * 按班级隔离；解绑(_handleUnbound)已清缓存，不会串显上一位成员数据。 */
  _homeCacheKey() {
    return 'homeSnap:' + (this.viewClassId() || 0);
  },
  _readHomeCache() {
    try {
      const v = wx.getStorageSync(this._homeCacheKey());
      if (v && typeof v === 'object') {
        // 2026-12-06 向后兼容：旧快照没有 heroDuty / nextDuty 字段，直接从原有两档派生，
        // 避免冷启动首帧 Hero 空白；在线数据回来后原地覆盖。
        if (!v.heroDuty) v.heroDuty = v.myDuty || v.tomorrowDuty || v.nextDuty || null;
        if (v.heroNext === undefined) v.heroNext = !v.myDuty && !v.tomorrowDuty && !!v.nextDuty;
        return v;
      }
    } catch (e) { /* 读不到就用在线数据 */ }
    return null;
  },
  _writeHomeCache(snap) {
    try { wx.setStorageSync(this._homeCacheKey(), snap); } catch (e) { /* 写失败不影响在线渲染 */ }
  },

  /* ---------------- 今日课次「已上完」灰化（2026-09-29 需求） ----------------
   * 触发规则：当前时间 ≥ 该节课的下课时间(periodTime.end) ⇒ 视为上完、整行变灰。
   * 保洁/CLEAN 课次后端 periodTime 为 null（显示「18点前」），没有下课时间 ⇒ 不参与灰化。
   * 明日课次是未来日期、永远不应灰化，所以只在本函数给「今日」sessions 打标。 */
  _doneAt(s) {
    if (!s || !s.periodTime || !s.periodTime.end) return false;
    const m = /^(\d{1,2}):(\d{2})$/.exec(s.periodTime.end);
    if (!m) return false;
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    return (Number(m[1]) * 60 + Number(m[2])) <= nowMin;
  },
  /* 是否「正在进行中」：start ≤ now < end。仅对今日 sessions 调用（明日永不 current）。
   * 与 _doneAt 互补：done = now ≥ end；current = start ≤ now < end；时间互斥不会同真。 */
  _currentAt(s) {
    if (!s || !s.periodTime || !s.periodTime.start || !s.periodTime.end) return false;
    const sm = /^(\d{1,2}):(\d{2})$/.exec(s.periodTime.start);
    const em = /^(\d{1,2}):(\d{2})$/.exec(s.periodTime.end);
    if (!sm || !em) return false;
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const startMin = Number(sm[1]) * 60 + Number(sm[2]);
    const endMin = Number(em[1]) * 60 + Number(em[2]);
    return startMin <= nowMin && nowMin < endMin;
  },
  _nowMin() {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  },
  _markDone(sessions) {
    const rows = (sessions || []).map(s => Object.assign({}, s, {
      done: this._doneAt(s),
      current: this._currentAt(s),
    }));
    const st = courseTimeState(rows, this._nowMin());
    return rows.map((s, i) => Object.assign({}, s, {
      next: st.at === 'next' && i === st.index,
      stateText: i === st.index ? st.text : ''
    }));
  },
  /* 计时器到点 / 前台切回 / 缓存秒显后：重算「今日」sessions 的 done/current 与下一节状态文案，
     真正翻面了才 setData（开销极小）。不新增定时器、不新增第二个生命周期钩子。 */
  _refreshDoneFlags() {
    const sessions = this.data.sessions || [];
    if (!sessions.length) return;
    const st = courseTimeState(sessions, this._nowMin());
    let changed = false;
    const next = sessions.map((s, i) => {
      const done = this._doneAt(s);
      const current = this._currentAt(s);
      const isNext = st.at === 'next' && i === st.index;
      const stateText = i === st.index ? st.text : '';
      if (done !== !!s.done || current !== !!s.current || isNext !== !!s.next || stateText !== (s.stateText || '')) changed = true;
      return (done === s.done && current === s.current && isNext === !!s.next && stateText === (s.stateText || ''))
        ? s : Object.assign({}, s, { done, current, next: isNext, stateText });
    });
    if (changed) this.setData({ sessions: next });
  },
  /* 排下一个「到点翻面」的定时器：算最近一次需要翻面的时刻——
   * ① 还没开始的课：到上课点 ⇒ current 亮；② 进行中的课：到下课点 ⇒ current 灭 / done 亮。
   * 全部已上完且都已开始 ⇒ 不排；切走/卸载由 onHide/onUnload 清掉。_scheduleDoneTimer 自身先清旧计时器，
   * 所以在 load 的 .then 与 onShow 里重复调用也不会叠出多个。 */
  _scheduleDoneTimer() {
    if (this._doneTimer) { clearTimeout(this._doneTimer); this._doneTimer = null; }
    const sessions = this.data.sessions || [];
    if (!sessions.length) return;
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const off = now.getSeconds() * 1000 + now.getMilliseconds();
    let nextMs = Infinity;
    sessions.forEach((s) => {
      if (!s.periodTime || !s.periodTime.start || !s.periodTime.end) return;
      const sm = /^(\d{1,2}):(\d{2})$/.exec(s.periodTime.start);
      const em = /^(\d{1,2}):(\d{2})$/.exec(s.periodTime.end);
      if (!sm || !em) return;
      const startMin = Number(sm[1]) * 60 + Number(sm[2]);
      const endMin = Number(em[1]) * 60 + Number(em[2]);
      // ① 还没开始：到上课点翻面（current 亮）
      if (startMin > nowMin) {
        const fire = (startMin - nowMin) * 60000 - off;
        if (fire < nextMs) nextMs = fire;
        // ③ 开课前 60 分临界点：到点翻成「XX分后」（courseTimeState 的 d<=60 口径）。
        //    原先只睡到 startMin，跨过 startMin-60 时无人翻面 ⇒ 整小时卡在「下一节」。
        //    仍在同一条 _doneTimer 链上取最近时刻，不新增第二个定时器。
        if (startMin - 60 > nowMin) {
          const enter = (startMin - 60 - nowMin) * 60000 - off;
          if (enter < nextMs) nextMs = enter;
        }
      }
      // ② 进行中（未上完）：到下课点翻面（current 灭 / done 亮）
      if (!s.done && endMin > nowMin) {
        const fire = (endMin - nowMin) * 60000 - off;
        if (fire < nextMs) nextMs = fire;
      }
    });
    /* 2026-12-05：倒计时窗口内让**同一条链**按分钟边界自排 ——
     * 「XX分后 / 进行中 · 剩XX分」才会逐分钟变化，不会停在整点的旧数字上。
     * 不新增第二个定时器，onHide/onUnload 的单一清理保持不变。 */
    const st = courseTimeState(sessions, nowMin);
    if (st.at === 'current' || (st.at === 'next' && st.text.indexOf('分后') >= 0)) {
      const minuteTick = 60000 - off;
      if (minuteTick < nextMs) nextMs = minuteTick;
    }
    if (!isFinite(nextMs)) return;            // 全部已上完且都已开始，无需再排
    const delay = Math.max(1000, nextMs);     // 至少 1s，避免 0ms 抖动
    this._doneTimer = setTimeout(() => {
      this._doneTimer = null;
      this._refreshDoneFlags();
      this._scheduleDoneTimer();
    }, delay);
  },

  /* ---------------- Hero ----------------
   * 2026-12-06：原先只判 myDuty ⇒ 明日/未来值日点不开。改为解析当前展示对象
   * （heroDuty = myDuty || tomorrowDuty || nextDuty），有效即开 duty-sheet 详情，
   * 同伴可见、可正常发起换班；无展示值时点击无副作用（展示卡口径不变）。 */
  onHero() {
    const d = this.data.heroDuty || this.data.myDuty || this.data.tomorrowDuty || this.data.nextDuty;
    if (!d || !d.id) return;
    this.setData({ sheetShow: true, sheetDutyId: d.id });
  },

  /* ---------------- 2026-12-12 方案3：首页直达 ---------------- */
  /**
   * 课前演讲直达：catchtap 阻断冒泡，绝不触发父级 onHero（不误弹值日详情）。
   * 一次性意图写入 globalData 后 switchTab 值日页，失败立即回滚，防残留强切。
   */
  onHeroSpeech(e) {
    const app = getApp();
    const tapped = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.date) || '';
    const first = (this.data.mySpeech || [])[0] || {};
    const date = tapped || first.date || '';
    const cfg = (app && app.globalData && app.globalData.config) || {};
    // 用班级自己的开学日算周次：首页没进过课表页，tt 模块 _termStart 是兜底默认值（3 班），
    // 非默认开学日班级会被算偏；weekOfDate 支持可选第二参，缺省仍兼容旧行为。
    let wk = tt.weekOfDate(date, cfg.termStart);
    const total = Number(cfg.totalWeeks) || tt.TOTAL_WEEKS;
    if (!(wk >= 1 && wk <= total)) wk = 0;
    if (app && app.globalData) {
      app.globalData.speechIntent = { viewMode: 'speech', week: wk, at: Date.now() };
    }
    wx.switchTab({
      url: '/pages/duty/index',
      fail: () => {
        if (app && app.globalData) app.globalData.speechIntent = null;
        wx.showToast({ title: '打开值日页失败，请重试', icon: 'none' });
      }
    });
  },
  /** 临近倒数日提醒条：只做站内 switchTab，catchtap 防冒泡到 Hero */
  onCountdownRemind() {
    wx.switchTab({ url: '/pages/classinfo/index' });
  },
  /**
   * 静默读取倒数日（命中 app.js 预热缓存，不发新请求）；失败吞掉、不设 loading。
   * 仅非辅导员且存在 <=7 天未到期倒数日时给一行文案，否则恒为空串。
   */
  _loadCountdownReminder() {
    const seq = (this._cdSeq || 0) + 1;
    this._cdSeq = seq;  // 递增代次：快速切辅导员/切号时丢弃过期回包
    const app = getApp();
    const p = (app && app.globalData && app.globalData.profile) || {};
    if (p.groupTag === 'X' || this.data.isCounselor) {
      if (this.data.cdRemindText) this.setData({ cdRemindText: '' });
      return;
    }
    api.countdownList({}, { toast: false })
      .then((d) => {
        if (seq !== this._cdSeq) return;  // 过期回包：不残显上一身份的提醒条
        if (p.groupTag === 'X' || this.data.isCounselor) {
          if (this.data.cdRemindText) this.setData({ cdRemindText: '' });
          return;
        }
        const hit = countdownProximity.nearestWithinDays((d && d.list) || [], 7);
        const text = hit ? ('临近倒数日：' + (hit.name || '') + ' ' + hit.dayText) : '';
        if (text !== this.data.cdRemindText) this.setData({ cdRemindText: text });
      })
      .catch(() => { /* 静默降级：提醒条保持隐藏，绝不阻塞首屏 */ });
  },

  onSheetClose() { this.setData({ sheetShow: false }); },
  onSheetChanged() { this.load(true); },

  /* ---------------- 语音通知 ---------------- */
  onPlayNotice() {
    const n = this.data.unreadNotice;
    if (!n) return;
    if (this.data.playing) {
      if (this._audio) this._audio.stop();
      this.setData({ playing: false });
      return;
    }
    if (!n.url) { util.toast('语音还在审核中，请稍后再听'); return; }
    if (this._audio) this._audio.destroy();
    const a = wx.createInnerAudioContext();
    a.src = n.url;
    a.play();
    this._audio = a;
    this.setData({ playing: true });
    a.onEnded(() => {
      this.setData({ playing: false });
      this._markRead(n.id);
    });
    a.onError(() => {
      this.setData({ playing: false });
      util.toast('播放失败，请稍后重试');
    });
    a.onStop(() => this.setData({ playing: false }));
  },

  _markRead(id) {
    api.markNoticeRead({ noticeId: id }, { toast: false })
      .then(() => this.setData({ unreadNotice: null }))
      .catch(() => {});
  },

  /* ---------------- 扫码 ---------------- */
  onScan() {
    wx.scanCode({
      onlyFromCamera: false,
      success: (res) => {
        const raw = String((res && (res.path || res.result || res.rawData)) || '');
        this._handleScan(raw);
      },
      fail: () => {}
    });
  },

  _handleScan(raw) {
    let scene = raw;
    const m = /[?&]scene=([^&]+)/.exec(raw);
    if (m) {
      try { scene = decodeURIComponent(m[1]); } catch (e) { scene = m[1]; }
    }
    scene = String(scene || '').trim();
    if (/^N\d+$/.test(scene)) {
      this._playNoticeById(Number(scene.slice(1)));
      return;
    }
    if (/^\d+$/.test(scene)) {
      this._playNoticeById(Number(scene));
      return;
    }
    if (scene) {
      api.resolveScene({ scene }, { toast: false })
        .then(() => {
          const app = getApp();
          app.globalData.scene = scene;
          wx.reLaunch({ url: '/pages/bind/index' });
        })
        .catch(() => util.toast('无法识别的二维码'));
      return;
    }
    util.toast('无法识别的二维码');
  },

  _playNoticeById(noticeId) {
    api.noticeAudio({ noticeId }, { loading: '加载中' })
      .then((n) => {
        if (this._audio) this._audio.destroy();
        const a = wx.createInnerAudioContext();
        a.src = n.url;
        a.play();
        this._audio = a;
        this.setData({ playing: true });
        a.onEnded(() => { this.setData({ playing: false }); this._markRead(n.noticeId); });
        a.onError(() => { this.setData({ playing: false }); util.toast('播放失败'); });
        a.onStop(() => this.setData({ playing: false }));
        wx.showToast({ title: n.publisherName + ' 的语音通知', icon: 'none' });
      })
      .catch(() => {});
  },

  /* ---------------- 快捷入口 ---------------- */
  _fmtNotice(n) {
    if (!n) return null;
    const durSec = Math.round((Number(n.durationMs) || 0) / 1000);
    n.durationText = util.fmtDuration(durSec);
    return n;
  },

  /* goDuty / goTimetable 都已随首页对应快捷入口下线（2026-10-28）：
     值日和课表本来都有底部 Tab，从卡片再 switchTab 一次只是「换了个 tab、
     画面没变化」，纯多余入口。要回来时记得连 wxml 的入口一起加。 */

  goMine() { wx.switchTab({ url: '/pages/mine/index' }); },

  /** 成员与分组（管理员入口）：独立页，从「我的」迁出 */
  goRoster() { if (getApp().track) getApp().track.action('roster_open'); wx.navigateTo({ url: '/pkg-manage/roster/index' }); },

  /** 查看班级（超管 / 辅导员，多班级 §43 需求⑤） */
  goClasses() { if (getApp().track) getApp().track.action('class_open'); wx.navigateTo({ url: '/pkg-manage/classes/index' }); },

  /** 查看通知（§41 需求⑦）：首页快捷入口，全员可见，避免绕到「我的」 */
  goNotice() {
    if (getApp().track) getApp().track.action('notice_open');
    wx.navigateTo({
      url: '/pkg-affairs/notice/index',
      fail: () => wx.switchTab({ url: '/pages/mine/index' })
    });
  },

  /* ---- 班委行动卡直达入口（2026-11-30）：两种入口失败都必须可见，不静默 ---- */

  /** 待审批请假 → 请假审批页；tab=approve 在请假页会再按 canApprove 门控一次 */
  onActionLeave() {
    const app = getApp();
    if (app && app.track) app.track.action('act_leave_open');
    wx.navigateTo({
      url: '/pkg-affairs/leave/index?tab=approve',
      fail: () => wx.showToast({ title: '打开请假审批失败，请重试', icon: 'none' })
    });
  },

  /** 待确认换班 → 置 openApps 后切「我的」，复用 mine.onShow 已有的待确认弹层自动展开 */
  onActionSwap() {
    const app = getApp();
    if (app && app.track) app.track.action('act_swap_open');
    if (app && app.globalData) app.globalData.openApps = true;
    wx.switchTab({
      url: '/pages/mine/index',
      fail: () => {
        if (app && app.globalData) app.globalData.openApps = false;
        wx.showToast({ title: '打开待确认失败，请重试', icon: 'none' });
      }
    });
  },

  /** 刷新状态点击：只重拉行动卡，不触发首屏其它数据 */
  onActionRefresh() {
    if (this.data.actionsLoading) return;
    this._loadCommitteeActions();
  },

  noop() {}
});
