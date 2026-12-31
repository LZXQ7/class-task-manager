/**
 * P4 · 本周值日表（Tab 3）
 * 同学：按日查看本周安排；管理员（超管）：生成 / 发布 / 换人 / 导出
 * 手动排班（P5）的入口在「我的」页，本页不再提供。
 * 注意：本工具只做值日提醒，不做打卡与照片凭证。
 */
const api = require('../../utils/api');
const util = require('../../utils/util');
const dutyCopy = require('../../utils/duty-copy');
const dutyFilter = require('../../utils/duty-filter');
const pageAnim = require('../../utils/page-anim');
const mem = require('../../utils/mem');
const swipe = require('../../utils/swipe');
const impersonate = require('../../utils/impersonate');
const theme = require('../../utils/theme');
const ms = require('../../utils/member-search');
const aiDiag = require('../../utils/ai-diag');
const demoFixed = require('../../utils/demo-fixed-plan');
const textClean = require('../../utils/ai-text-clean');

/** 数据新鲜度窗口：切换回本页时，只要在这个窗口内拉过数据，就直接复用、不再发起请求 */
const STALE_MS = 20000;

/**
 * 使用统计（1.0.8.87）：值日页已并入「值日 / 课前演讲」两段，埋点键按当前段落走，
 * 后台使用统计才能把同一个 Tab 拆成两项（否则只报 duty，演讲侧永远看不见）。
 * 纯函数、未知值兜底 duty；onShow 与 onViewMode 两个上报点共用，避免两处口径漂移。
 */
function dutyViewEvent(mode) { return mode === 'speech' ? 'speech' : 'duty'; }

/**
 * 合并行汇总状态（1.0.4.4 #27）：同一节课的若干人合成一行，右侧只放一个汇总 pill。
 * 取「最未完成」者为准：待值日(PENDING) > 进行中(ONGOING) > 已值日(DONE) > 已结束(EXPIRED)。
 * 纯前端展示聚合，不改库、不影响单条 duty 的状态。
 */
function aggregateDutyStatus(statuses) {
  const rank = { PENDING: 0, ONGOING: 1, DONE: 2, EXPIRED: 3 };
  let best = 'EXPIRED';
  let bestRank = 99;
  (statuses || []).forEach((s) => {
    const r = rank[s] != null ? rank[s] : 99;
    if (r < bestRank) { bestRank = r; best = s; }
  });
  return best;
}

/**
 * 姓名逐字拆开（1.0.8.58 用户口径「名字两端对齐，两个字的名字也是」）
 * ------------------------------------------------------------
 * 胶囊里放一个**定宽 3 字**的 flex 容器，逐字当 flex item，
 * `justify-content: space-between` 把 2 字名的两个字推到两端 ⇒
 * 「许　　娜」「王 宁 宁」左右都齐，第二个人的起始位置也跟着齐，
 * 这就是汉字排版里的**姓名分散对齐**（纯 CSS 做不到 baseline 一致，必须逐字）。
 *
 * ⚠️ 用 `Array.from` 而不是 `split('')`：生僻字（如 𠮷）是 UTF-16 代理对，
 *    split('') 会把一个字拆成两半 ⇒ 屏幕上出现乱码方块。
 * ⚠️ `wide`（4 字及以上）放开定宽：欧阳娜娜这种套 3 字宽会被挤成一团。
 */
function speechNameCells(p) {
  const name = (p && p.name) || '';
  const chars = Array.from(name).map((c, k) => ({ c, k }));
  /* 学号后两位（= 排班点名说的「N 号」，1.0.8.66 用户口径）：与 util.seqOf 同口径。
     这里刻意内联、不 require util —— 门禁把本函数单独装进沙盒真跑，外部依赖会让它直接抛错。
     0 / 空 / 脏学号都不出号，胶囊宽度由 .sp-no 定宽兜住，第二列依旧齐。 */
  const raw = String((p && p.studentNo) == null ? '' : p.studentNo).replace(/\D/g, '');
  const n = raw ? parseInt(raw.slice(-2), 10) : NaN;
  const seqText = (!isNaN(n) && n > 0) ? String(n) : '';
  return Object.assign({}, p, { chars, wide: chars.length > 3, seqText });
}

/**
 * 演讲时段内按「组」分行（2026-11-17 用户报，两轮口径）
 * ------------------------------------------------------------
 * 现场一（周五上午第一节）：A 组、B 组各有一门**不同**的课（不是全体课），
 * 两组各排 2 个演讲人 ⇒ 4 个人被平铺进同一行，按学号交错：
 *   示例成员16 B组 ｜ 示例成员18 B组 ｜ 示例成员25 A组 ｜ 示例成员27 A组
 * 用户原话：「上面显示 a 组下面显示 b 组，不要放在一起」。
 *
 * 现场二（周三、周四）：同一时段只有同一组（或全体课），组别又退回成**每个名字
 * 后面的小字**「示例成员12 B组｜示例成员14 B组」，和周五那两行的「行首 A组」格式不统一。
 * 用户原话：「这些 A组 B组 全体也放前面，不要每个名字后面加一个组」。
 *
 * 最终口径（1.0.8.57 起）：
 *   · 每个时段都按 scope 归拢成「行」，**行首固定一个组别小标**（A组 / B组 / 全体），
 *     姓名胶囊里只留姓名，不再逐个挂小字；
 *   · 同时有 A、B 两组 ⇒ 两行，**A 组在上、B 组在下**；单组 / 全体课 ⇒ 一行；
 *   · 组内顺序 = 后端顺序（按学号），前端不重排；
 *   · scope 缺省或脏值一律兜底成 ALL（渲染成「全体」，不会静默丢人）。
 */
function speechSlotGroups(list) {
  const arr = Array.isArray(list) ? list : [];
  if (!arr.length) return [];
  const bucket = { A: [], B: [], ALL: [] };
  arr.forEach((p) => {
    const s = p && p.scope === 'A' ? 'A' : (p && p.scope === 'B' ? 'B' : 'ALL');
    bucket[s].push(p);
  });
  const out = [];
  [['A', 'A组'], ['B', 'B组'], ['ALL', '全体']].forEach((slot) => {
    if (!bucket[slot[0]].length) return;
    /* 逐字 cells 在这里一次性算好（渲染层不做计算，wxml 表达式越少越好） */
    out.push({ scope: slot[0], label: slot[1], people: bucket[slot[0]].map(speechNameCells) });
  });
  return out;
}

/**
 * 演讲「本人聚焦」派生（2026-12-02 方案一）：在 speechList 数据落地后单独标记 isMine，
 * 不塞进 speechNameCells / speechSlotGroups 的入参（那两个纯函数有门禁真跑，签名必须保持）。
 * ------------------------------------------------------------
 * memberId 是 schedule.speechList 原样下发的成员数字 id；本人 id 取 app.globalData.profile.id。
 * id 缺失 / 未绑定一律不高亮，不拿 0 当「所有人」误判。
 * mineCount 挂在 group / day 上供「只看我的」做展示层空态判定，底层 days / am / pm 一个都不删。
 */
function markSpeechMine(days, meId) {
  const me = Number(meId) || 0;
  (Array.isArray(days) ? days : []).forEach((d) => {
    let mine = 0;
    [d.amGroups, d.pmGroups].forEach((groups) => {
      (Array.isArray(groups) ? groups : []).forEach((g) => {
        let gm = 0;
        (Array.isArray(g.people) ? g.people : []).forEach((p) => {
          const isMine = me > 0 && Number(p && p.memberId) === me;
          p.isMine = isMine;
          if (isMine) gm += 1;
        });
        g.mineCount = gm;
        mine += gm;
      });
    });
    d.mineCount = mine;
  });
}

/**
 * 课前演讲「本周已结束折叠」纯函数（2026-12-11 方案2）。
 * 与值日 `_paint` 的 pastDays/activeDays 同口径：只折当前周里严格早于今天的日子，
 * 今天及以后留在主列表；非本周整周不折（历史周本就是回顾）。
 * ⚠️ 日期 'YYYY-MM-DD' 定宽字符串，字典序即日期序；严格 `<`（不能 `<=`，否则今天被折走）。
 * 底层完整 days 由调用方继续下发，换人/对调/只看我的等 handler 仍按全周取数。
 */
function splitSpeechDays(days, isCurrentWeek, today) {
  const list = Array.isArray(days) ? days : [];
  const speechPastDays = isCurrentWeek ? list.filter(d => String(d.date) < today) : [];
  const speechActiveDays = isCurrentWeek ? list.filter(d => String(d.date) >= today) : list;
  return { speechPastDays, speechActiveDays };
}

/**
 * 排班方式入口摘要（v4）：把 10 格网格压成一句人话，wxml 不做计算。
 * 全是默认 2 人 → 「默认每场 2 人」；有个别 1 人格子 → 列出来（最多 2 个，超出用「等」）。
 */
function spGridSummaryOf(rows) {
  const arr = Array.isArray(rows) ? rows : [];
  const ones = [];
  arr.forEach((r) => {
    if (!r) return;
    if (r.am === 1) ones.push(r.dayText + '上午');
    if (r.pm === 1) ones.push(r.dayText + '下午');
  });
  if (!ones.length) return '默认每场 2 人';
  const shown = ones.slice(0, 2).join('、');
  return ones.length > 2 ? shown + ' 等 ' + ones.length + ' 格 1 人' : shown + ' 1 人';
}

/**
 * 演讲「已演讲 / 未演讲」状态（1.0.8.84）：像值日一样在每行尾部显示一枚状态 pill。
 * ------------------------------------------------------------
 * speech 表没有「已讲完」标记（status 只有 PENDING / SWAPPED_OUT，是换人态不是完成态），
 * 所以完成与否只能按课次时间推断：该天该时段的演讲时间过了 ⇒ 已演讲，否则未演讲。
 * 演讲时段固定：上午 08:00-08:10（结束 08:10）、下午 14:30-14:40（结束 14:40）。
 * 用户口径：「课前演讲是课前十分钟，所以上课后就可以改为已演讲」——
 *   上课 = 第1节 08:10 / 第3节 14:40 开始，正好等于演讲时段结束时刻，故以结束时刻为界。
 *
 * 🔴 1.0.8.84 根治「过去的日子还显示未演讲」：判定口径改为**服务端时钟**优先。
 *    旧版用客户端 Date.now()，真机/模拟器时钟一偏（用户手机时间没同步、系统时区错）
 *    就把已经过去的场次算成未来 ⇒ 一律「未演讲」。现在 speechList 下发服务端东八区
 *    { today:'YYYY-MM-DD', hhmm:'HH:mm' }，本函数按**字符串比较**（日期整体、时分整体），
 *    零时区解析歧义、零设备时钟依赖。服务端时钟缺失时才回落客户端时间（兼容旧缓存）。
 *
 * 纯函数：不读全局、不发请求，clock 由调用方传入，门禁可注入固定时刻真跑。
 * @param {string} dateStr 形如 '2026-11-25' 的日期
 * @param {string} slot    'am' | 'pm'
 * @param {object|number|Date} clock 服务端 {today,hhmm}；或兼容传入时刻（Date/毫秒）
 * @returns {boolean} true = 已演讲
 */
function speechDoneOf(dateStr, slot, clock) {
  const d = String(dateStr || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const c = clock || {};
  const srvToday = String(c.today || '');
  const srvHHmm = String(c.hhmm || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(srvToday)) {
    /* 服务端时钟：日期字符串按字典序比较即时间序（YYYY-MM-DD），时分同理（HH:mm） */
    if (d < srvToday) return true;
    if (d > srvToday) return false;
    const endHHmm = slot === 'pm' ? '14:40' : '08:10';
    return /^\d{2}:\d{2}$/.test(srvHHmm) ? srvHHmm >= endHHmm : false;
  }
  /* 兼容回落：无服务端时钟时用调用方传入的 Date / 毫秒，按本地时刻算 */
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) return false;
  const hh = slot === 'pm' ? 14 : 8;
  const mm = slot === 'pm' ? 40 : 10;
  const end = new Date(+m[1], +m[2] - 1, +m[3], hh, mm, 0, 0).getTime();
  const t = c instanceof Date ? c.getTime() : Number(c);
  if (!isFinite(end) || !isFinite(t)) return false;
  return t >= end;
}

/**
 * 写操作（生成 / 发布 / 撤回 / 清空）的 busy 看门狗上限。
 * ------------------------------------------------------------
 * 为什么要有它（2026-09-26 用户反馈「点『按序号轮转』后没有任何反应」）：
 * 这四个入口都靠页面级 `busy` 做重入保护，命中就是一句裸 `return` ——
 * 不弹窗、不提示、按钮也不变。只要有一次请求卡住（云函数冷启动/网络挂起，
 * wx.cloud.callFunction 最长能吊 60s）或者 `.then` 里抛了个错，`busy` 就永久
 * 停在 true，之后**每一次**点击都被静默吞掉，表现正是「点了没反应」。
 * 现在：① busy 有上限，到点自动复位并告诉用户；② 命中 busy 时给反馈，
 * ③ 「上一次请求其实早没了」的残留 busy 直接放行，不让它挡住本次点击。
 */
const BUSY_TIMEOUT_MS = 15000;

Page({
  data: {
    /* 首帧主题：同步注入，不等 onLoad 的异步 setData（深色模式不闪浅色） */
    tClass: theme.rootClass(),
    statusBarHeight: 20,
    /** Tab 入场动画序号：0 = 还没进过（播完整版），之后在 1 / 2 之间轮换（轻量版），见 utils/page-anim.js */
    animSeq: 0,
    /** 入场动画就绪标记（v0.7.31）：false = 根节点挂 pa-hold（块透明），等首屏身份+数据就绪再统一开播 */
    paReady: false,
    /** Tab 转场方向类（v1.0.9.83）：pa-dir-l / pa-dir-r，由 page-anim 从底栏交接取得 */
    paDir: 'pa-dir-l',
    loading: true,
    failed: false,
    isAdmin: false,
    isSuper: false,
    /** 「切换测试账号」模拟态顶部横幅（v1.0.5）：非空即渲染红色护栏条 */
    impersonateBanner: '',
    /** 教职工（辅导员）视角（v0.7.16 需求⑧）：顶部班级筛选标签，逐班查看值日分配 */
    isCounselor: false,
    dutyChips: [],           // [{id,name}] = 该教职工绑定的班级（class.list 已按 staff_class 过滤）
    viewClassId: 0,          // 当前查看的班级（0 = 未选择；教职工必选一个）

    week: 1,
    totalWeeks: 18,
    current: 1,
    termStart: '',
    /** 2026-12-03 方案一：周次快选弹层与网格数据（1~totalWeeks，高亮当前周）。
     *  ⚠️ weekPickerShow 必须同步进 page-meta 滚动锁（check-scroll-lock）。 */
    weekPickerShow: false,
    weekList: [],

    status: 'DRAFT',
    unpublished: false,
    archived: false,
    days: [],
    /** 「按日」实际渲染的日子（本周 = 今天及以后；其它周 = 全部）。
     *  ⚠️ 底层 `days` **保持整周**：各处 handler 都按它取数，
     *  「已结束」只是把它从**按日列表**里挪进弹层，不是删除数据。 */
    activeDays: [],
    /** 本周里「早于今天」的日子（仅在查看本周时非空）；进「已结束」弹层 */
    pastDays: [],
    /** 「已结束」弹层开关（2026-10-04 需求）：必须同步进 page-meta 的锁滚动表达式 */
    endedSheetShow: false,

    /** 左右滑动切周的方向性动画 class：由 utils/swipe.js 下发，写进数据区容器 */
    swipeCls: '',

    /* 危险操作二次确认（1.0.8.85）：清空值日 / 清空演讲 / 撤回值日发布 / 撤回演讲发布
       四处共用一个站内 <dialog>——原生 wx.showModal 深色下是纯白卡片（项目 1.0.8.42 已全站弃用）。
       dangerAct 取值 clearDuty | clearSpeech | unpublishDuty | unpublishSpeech，确认时按它分派。 */
    dangerShow: false,
    dangerAct: '',
    dangerTitle: '',
    dangerContent: '',
    dangerConfirmText: '确定',

    sheetShow: false,
    sheetDutyId: 0,
    /** 本周已排值日（1.0.8.70）：供值日详情弹层「双向对调」选人，_paint 每次随整周名单重算 */
    swapCandidates: [],
    /** 合并行点开后的「本课次成员」弹层（1.0.4.4 #27）：列出该节课每人一行，分别操作 */
    groupShow: false,
    groupMembers: [],
    groupTitle: '',
    /** 2026-12-04：课次成员弹层「复制值日详情」的只读加载态（防连点，失败可重试） */
    groupCopyBusy: false,
    /** 复制权限：超管 | 全体学生班委（auth.login 下发 canLeave）；普通成员与辅导员不可见 */
    canCopy: false,
    busy: false,

    /* 加值日生（v0.7.16 需求③，仅超管）：选课次 → 选人 → scheduleAddManual */
    addShow: false,
    addDate: '',             // 目标日期（YYYY-MM-DD）
    addDateText: '',
    addSessions: [],         // 该天的课次（按 sessionId 去重）：{sessionId, whenText, room, courseName, count}
    addSessionId: 0,
    addKw: '',
    addMembers: [],          // 名单（已滤教职工/停用；taken = 已在该课次）
    addBusy: false,

    /* 一键生成 / 智能排班（DeepSeek） */
    aiShow: false,

    /* ── 排班方式（岗位槽，2026-10-28）──────────────────────────
     * 各班生活委员制度不同（每节换人 / 一人包全天），原先规则写死在云函数里。
     * 这里让他们自己定义「哪天、第几节、几个人」：
     *   period = null  → 承包全天（当天所有节次共用这一批人）
     *   period = 数字  → 该节单独一个岗位
     * 保存后**只影响之后新生成的周**，已生成的周原样保留。
     * ⚠️ slotShow 必须同步进 page-meta 的锁滚动表达式（漏一个会背景跟着滚）。 */
    slotShow: false,
    slotList: [],        // [{ key, period, periodIdx, periodText, needN }]
    /* 这套岗位适用哪几天（1=周一 … 7=周日）。一次勾选，全天共用同一组岗位，
     * 不用逐天重复填 —— 例：勾周一到周五 + 建「第1节2人」，保存后 5 天都生效。 */
    slotDays: [1, 2, 3, 4, 5],
    /* 星期 chips 渲染态：{ wd, text, on }
     * ⚠️ on 必须在这里预算 —— WXML 不支持 indexOf 之类的方法调用。 */
    slotDayChips: [],
    slotBusy: false,
    slotSummary: '未设置',
    /* ── 18:10 打扫主教室（2026-10-28）──────────────────────────
     * 独立的 CLEAN 课次，不是大课的某一节：系统里固定排在第 4 节之后、
     * 第 5 节之前（第 4 节 16:30–18:10 下课即打扫），前端一律显示「18 点前」。
     * 🔴 人数必须**逐天可设**：示例班级A现状就是周二大扫除 4 人、其余 2 人，
     *    统一一个人数会在打开开关那一刻把周二冲成 2 人。
     * 一旦配过 CLEAN 槽，该班保洁就完全由槽位定义：列表里没有的天不排人。 */
    cleanOn: false,
    cleanRows: [],       // [{ key, wd, text, needN }]
    cleanSummary: '未开启',
    /* 轮转进度游标（2026-12-23）：与课前演讲 spCursorA/B 同口径，
       单号为 A 组、双号为 B 组；留 0 = 从头开始。随排班方式一起读写。 */
    cursorA: '',
    cursorB: '',
    /* 主教室（保洁房间，2026-10-28）：存在 class.main_room，与后台「班级设置」
     * 同一个字段 —— 生活委员在这里改，后台立刻能看到，反之亦然。
     * 留空 = 课次名退化成「打扫主教室」。 */
    cleanRoom: '',
    cleanTitle: '每天 18:10 打扫主教室',
    weekdayTexts: ['周一', '周二', '周三', '周四', '周五', '周六', '周日'],
    /** 节次选项：第一项「全天」= period null，其余第 1–8 节 */
    periodTexts: ['全天', '第1节', '第2节', '第3节', '第4节', '第5节', '第6节', '第7节', '第8节'],
    aiText: '',
    aiBusy: false,
    aiError: '',
    aiDiag: null,
    aiDiagFailed: false,
    /* 自检面板默认折叠：仅显式点自检才出现，且收起。 */
    aiDiagOpen: false,
    aiDiagBrief: '',
    aiModel: '',
    aiHasKey: true,
    aiPlan: [],
    aiCleaningPlan: [],      // 保洁不进智能排班计划，单独回传用于预览展示
    aiWarnings: [],
    aiNotes: '',
    aiSkipSeqs: [],

    /* ===== 课前演讲（v2 2026-11-17，并入本页分段控件）===== */
    viewMode: 'duty',          // duty | speech（日期切换器共用，不随此重建）
    /* 本人聚焦（2026-12-02 方案一）：值日 / 演讲两视图共用一个轻量筛选，纯展示层，
       不持久化（切号/杀进程后自动回到全量，避免看到上一个身份的「只看我的」）。 */
    onlyMine: false,
    /* 2026-12-17 方案2：按人快查关键词（两视图独立、纯展示态）。
       与 onlyMine 互斥；切视图/切周/切班复位；底层 days/speechDays 不动。 */
    dutyKw: '',
    speechKw: '',
    dutyMineCount: 0,          // 本周本人值电厂次（_paint 现算，空态用）
    speechMineCount: 0,        // 本周本人演讲场次（loadSpeech 现算，空态用）
    /* 视图切换动画：首屏留空（不播，避免与 st-5 入场叠加成 16px 双动）；
       点分段切换时与 viewMode 同一次 setData 置 'vp-anim'，新节点带 class 才播一次淡入上浮。 */
    viewAnim: '',
    speechStatus: 'DRAFT',
    speechUnpublished: false,
    speechLoading: false,
    speechDays: [],
    /** 方案2（2026-12-11）：本周演讲的渲染拆分。底层 speechDays 整周保留不动，
     *  只把主列表渲染源换成 speechActiveDays，已结束日进 speechPastDays 交给历史弹层。 */
    speechActiveDays: [],
    speechPastDays: [],
    speechActiveMineCount: 0,   // 主列表里「只看我的」可见的本人演讲场次（空态用）
    speechPastMineCount: 0,     // 历史弹层里「只看我的」可见的本人演讲场次（空态用，与整周计数分开，防白屏）
    speechSetting: { cursorA: 0, cursorB: 0 },
    speechRoster: [],          // 换人候选（speechList 下发）
    /* 演讲设置弹层：当前进度双游标 */
    spSettingShow: false,
    spCursorA: '',
    spCursorB: '',
    /* 排班方式：周几×上下午 10 格人数（v4）。speechList 下发 [{day,slot,need}]（固定10格），
       spGridRows 是弹层编辑副本 [{day,dayText,am,pm}]（点保存才落库，取消不污染） */
    spSlotRules: [],
    spGridRows: [],
    spGridSummary: '',         // 「排班方式」入口的摘要文案（JS 算好，wxml 不计算）
    /* 一键生成：序号轮转 / 智能排班 / 排班方式（v4 合并）；输入 + 预览确认 + 红字错误 */
    spAiShow: false,
    spAiText: '',
    spAiBusy: false,
    spAiError: '',
    spAiNotes: '',
    spAiRows: [],
    spAiPending: null,
    spAiShort: 0,
    /* 演讲换人弹层 */
    spSwapShow: false,
    spSwapTarget: null,
    spSwapCandidates: [],      // 换人候选（只过滤展示；本人与同场次已在名单的同学不出现）
    /** 2026-12-13：搜索只派生展示数组，原候选数组与提交语义不变 */
    spSwapKw: '',
    spSwapDisplay: [],
    /* 演讲点人名动作菜单（1.0.8.67→1.0.8.69 加双向对调）：取消该场 / 换人 / 双向对调；不用原生 showActionSheet 以守深色 */
    spActionShow: false,
    spActionTarget: null,
    /* 演讲双向对调选人弹层（1.0.8.69）：列已排其它场次的人 */
    spExchangeShow: false,
    spExchangeCandidates: [],
    spExchangeKw: '',
    spExchangeDisplay: []
  },

  onLoad() {
    const app = getApp();
    theme.mount(this);   // 深色模式（C-4）：挂 t-light / t-dark 到本页根节点
    const cfg = app.globalData.config || {};
    this.setData({
      statusBarHeight: app.globalData.statusBarHeight || 20,
      termStart: cfg.termStart || '',
      totalWeeks: cfg.totalWeeks || 18,
      current: cfg.currentWeek || 1,
      week: cfg.currentWeek || 1
    });
    // 用户是否手动切过周（见 _applyWeek）。未手动切过 → onShow 有权把 week 纠回真实当前周；
    // 手动切过后 → 保留用户选择，只同步 current 做「已结束」折叠判定。
    this._weekManual = false;
  },

  onUnload() {
    theme.unmount(this);   // 深色模式（C-4）：摘掉主题订阅
    // 切周动画的定时器：页面销毁后还在跑就会对已销毁实例 setData
    swipe.cancel(this);
    // busy 看门狗同理（Tab 页一般不销毁，但被 reLaunch 清掉时会走到这里）
    if (this._busyTimer) { clearTimeout(this._busyTimer); this._busyTimer = null; }
    // 按日/按人 FLIP 的打断令牌也一起作废：链上还没醒的 setTimeout 会自己退出，
    // 不会对已销毁的实例 setData（list-transition 的 guard 就是为这一下存在的）
    this._flipToken = (this._flipToken || 0) + 1;
  },

  onShow() {
    const app = getApp();
    /* 2026-12-12 方案3：消费首页演讲直达的一次性意图——读到即清空，
       从值日页再切走/切回不得被残留意图二次强切；切周复用既有 onWeekChange，
       _weekManual 由 _applyWeek 置位，后续 _syncWeek 不再把周次拉回当前周。 */
    const speechIntent = app.globalData && app.globalData.speechIntent;
    if (speechIntent) {
      app.globalData.speechIntent = null;
      if (speechIntent.viewMode === 'speech') {
        this.setData({ viewMode: 'speech', viewAnim: 'vp-anim' });
        const targetWeek = Number(speechIntent.week);
        const validWeek = targetWeek >= 1 && targetWeek <= Number(this.data.totalWeeks);
        // 意图一落地就锁定手动周：否则下面 L497 的 _syncWeek（周日/冷启动/app.ready）会
        // 在 onWeekChange 的 160ms 动画回调置位 _weekManual 之前把 week 拉回当前周，
        // 导致跳偏或 loadSpeech 被触发两次的竞态。同周意图同样锁定，避免被拉偏。
        if (validWeek) this._weekManual = true;
        if (validWeek && targetWeek !== Number(this.data.week)) {
          this.onWeekChange({ detail: { week: targetWeek } });
        } else {
          this.loadSpeech();
        }
      }
    }
    // 按当前分段上报：停留在「课前演讲」段再切回本页时仍算演讲（意图已切换 viewMode）。
    if (app.track) app.track.pageView(dutyViewEvent(this.data.viewMode));
    app.setTabBar(3);
    // v0.7.31：不再立即播 —— 等「身份(app.ready) + 首屏数据(loading=false)」就绪、或 READY_MS 兜底超时再统一开播
    pageAnim.playReady(this, app);
    const applyAuth = () => {
      const isCounselor = !!(app.globalData.profile && app.globalData.profile.groupTag === 'X');
      this.setData({
        isAdmin: !!(app && app.isAdmin && app.isAdmin()),
        isSuper: !!(app && app.isSuper && app.isSuper()),
        // 需求 D：排班域入口（清空 / 一键生成 / 发布 / 调整 / 加人）改为
        // 「超管或本班生活委员」—— 判定来自后端 guard，前端不自己比 position
        canSchedule: !!(app && app.canSchedule && app.canSchedule()),
        // 2026-12-04：复制值日详情入口在课次成员弹层，沿用 all-committee 口径（与 duty-sheet 原实现一致）
        canCopy: !!(app && app.canLeave && app.canLeave()),
        // 课前演讲排班（2026-11-17）：学习委员 / 后台单独授予的人也能排 ——
        // 与 canSchedule 分开，值日按钮仍只认 canSchedule。
        canSpeech: !!(app && app.canSpeech && app.canSpeech()),
        // 「+ 加值日生」按钮的显隐开关（2026-10-14 用户要求隐藏）。
        // 功能代码（onAddOpen / 弹层 / scheduleAddManual 接口）**全部保留**，只挡入口 ⇒ 想恢复把这里改回 true 即可。
        // ⚠️ 为什么用开关而不是直接删 wxml 的 wx:if：删了以后想恢复得重新翻 git，
        //    而这一行改动 + 一个常量就能表达「暂时不想露出这个入口」。
        showAddDutyBtn: false,
        isCounselor
      });
      // 教职工：加载自己绑定的班级做筛选标签（class.list 对教职工只回绑定班）
      if (isCounselor && !this.data.dutyChips.length) this._loadDutyClasses();
      // 模拟态护栏（v1.0.5）：身份套用后同步顶部横幅
      impersonate.sync(this);
    };
    applyAuth();
    // 登录可能在 onShow 之后才完成：登录就绪后重新套用身份，避免超级管理员按钮首屏不显示
    if (app && app.globalData && !app.globalData.authChecked) {
      app.ready().then(() => {
        applyAuth();
        // 登录就绪后 config.currentWeek 才确定：把周次纠回真实当前周（首屏冷启动场景）
        if (!this._weekManual && this._syncWeek()) this.load(true);
      });
    }
    // 换班同意/拒绝/撤销后（在「我的」页操作），值日表已变：检测 dutyDirty 脏标记，
    // 强制跳过 STALE_MS 缓存重拉一次，否则要「杀掉小程序重进」才看得到更新（1.0.4.4 #28）。
    const dutyDirty = !!(app.globalData && app.globalData.dutyDirty);
    if (app.globalData) app.globalData.dutyDirty = false;
    // 修复（2026-10-10 报障：值日页「已结束」经常失效、且默认显示第 1 周）：
    // App.onLaunch 的 _bootstrap() 是异步 api.login，config.currentWeek 往往晚于本页 onLoad 才写入，
    // 于是 onLoad 把 week/current 兜底成 1、之后又从不重读 → 页面永久停在 week=1 而 current=真实周，
    // isCurrentWeek 恒 false → pastDays=[] → 「已结束」入口（wx:if pastDays.length）整块消失。
    // 这里每次 onShow 把 current 纠回真实当前周；未手动切周时一并把 week 纠回当前周并强制重拉。
    const corrected = this._syncWeek();
    // 🔴 全局「当前查看班级」联动：从班级信息页切到 104 后切到值日页，必须按新班重拉
    //    （否则 STALE_MS 缓存早退会留住上一次的 3 班名单）。
    const gView = Number(app.globalData.viewClassId) || 0;
    const needClassReload = !!gView && gView !== (this._shownViewClassId || 0);
    this.load(corrected || dutyDirty || needClassReload);
    /* 演讲视图同理：周次被纠回（冷启动 / 周日看下周）或换了查看班级时，
       演讲那份数据不会自己变 —— 不重拉就会「标题新周、卡片旧周」（2026-11-17 报障）。 */
    if (this.data.viewMode === 'speech' && (corrected || needClassReload)) this.loadSpeech();
    this._shownViewClassId = gView || (this.data.isCounselor ? (Number(this.data.viewClassId) || 0) : 0);
    // v0.7.32 问题②：切 tab 也做一次节流身份重校；身份变了就重套 + 强刷
    if (typeof app.recheckAuth === 'function') {
      app.recheckAuth().then((changed) => {
        if (!changed) return;
        applyAuth();
        this.load(true);
        /* 本人聚焦：身份变了，演讲的 isMine 是基于旧 profile.id 派生的，
           不重拉就会高亮/筛选到上一个身份（演示切号场景）。
           ⚠️ 刻意收进独立方法：check-duty-week-speech-reload 的 onShow 变异自证
              按「viewMode === 'speech' … loadSpeech() 同行」判，内联第二处会掩盖变异。 */
        this._reloadSpeechForMine();
      }).catch(() => {});
    }
  },

  /** 身份重校后只补演讲那一份数据（值日已由 onShow 的 load(true) 覆盖）。 */
  _reloadSpeechForMine() {
    if (this.data.viewMode === 'speech') this.loadSpeech();
  },

  /** 顶部「模拟中」横幅的「恢复本人」（v1.0.5） */
  onRecoverSelf() {
    impersonate.recover();
  },

  /** 教职工：绑定班级列表（筛选标签数据源）。默认选中第一个班。 */
  _loadDutyClasses() {
    api.classList({}, { toast: false })
      .then((list) => {
        const chips = util.sortClasses(list || []).map(c => ({ id: Number(c.id), name: c.name }));
        if (!chips.length) { this.setData({ dutyChips: [] }); return; }
        const keep = chips.some(c => c.id === Number(this.data.viewClassId));
        this.setData({
          dutyChips: chips,
          viewClassId: keep ? Number(this.data.viewClassId) : chips[0].id
        });
        this.load(true);
      })
      .catch(() => {});
  },

  /** 教职工筛选标签点击：换一个班级查看 = 换一份数据（强制刷新，换班不走静默缓存） */
  onDutyClass(e) {
    // 2026-11-14：来源由 chips 的 dataset 改为 class-picker 的 detail.id（两种都认）
    const id = Number((e && e.detail && e.detail.id) ||
      (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id)) || 0;
    if (!id || id === Number(this.data.viewClassId)) return;
    this.setData({ viewClassId: id });
    this._resetPersonSearch();   // 2026-12-17 方案2：切班复位按人快查
    // 同步全局「当前查看班级」，与班级信息页切班互通（其余 Tab 跟随）
    getApp().globalData.viewClassId = id;
    this.load(true);
    // 演讲视图：换了班级 = 换一份演讲名单，必须跟着重拉（辅导员切班场景）
    if (this.data.viewMode === 'speech') this.loadSpeech();
  },

  /* ---------------- 加值日生（v0.7.16 需求③，仅超管） ---------------- */

  /** 打开弹层：从当天的值日行里去重出课次列表（period/教室/课名/已排人数） */
  onAddOpen(e) {
    if (!this.data.canSchedule) return;
    const date = String(e.currentTarget.dataset.date || '');
    const day = this.data.days.find(d => d.date === date);
    if (!day || !day.duties.length) { util.toast('这一天没有可安排的课次'); return; }
    const seen = {};
    const sessions = [];
    day.duties.forEach(x => {
      if (seen[x.sessionId]) { seen[x.sessionId].count += 1; return; }
      const row = {
        sessionId: x.sessionId,
        whenText: util.whenText(x.kind, x.period),
        room: util.fmtRoom(x.room),
        courseName: x.courseName || '',
        count: 1
      };
      seen[x.sessionId] = row;
      sessions.push(row);
    });
    this.setData({
      addShow: true,
      addDate: date,
      addDateText: day.weekdayText + ' ' + day.dateText,
      addSessions: sessions,
      addSessionId: 0,
      addKw: '',
      addMembers: []
    });
  },
  onAddClose() { this.setData({ addShow: false }); },
  onAddBackSession() { this.setData({ addSessionId: 0, addKw: '', addMembers: [] }); },

  /** 选定课次 → 拉本班名单（滤掉教职工 / 停用；标记已在该课次的人）。基表留在 _addBase 供搜索过滤 */
  onAddPickSession(e) {
    const sessionId = Number(e.currentTarget.dataset.id) || 0;
    if (!sessionId) return;
    this.setData({ addSessionId: sessionId, addKw: '', addMembers: [], addBusy: true });
    api.memberList({ public: 'manage' }, { toast: false })
      .then((list) => {
        const day = this.data.days.find(d => d.date === this.data.addDate);
        const takenIds = {};
        ((day && day.duties) || []).forEach(x => {
          if (Number(x.sessionId) === sessionId) takenIds[Number(x.memberId)] = true;
        });
        const members = (list || [])
          .filter(m => m.groupTag !== 'X' && m.status !== 'DISABLED')
          .map(m => ({
            id: Number(m.id),
            name: m.name,
            studentNo: String(m.studentNo || ''),
            seqText: m.groupTag === 'X' ? '·' : (util.seqOf(m.studentNo) || '·'),
            groupTag: m.groupTag,
            taken: !!takenIds[Number(m.id)]
          }))
          .sort((a, b) => (util.seqOf(a.studentNo) - util.seqOf(b.studentNo)) || (a.id - b.id));
        this._addBase = members;
        this.setData({ addMembers: this._filterAdd(String(this.data.addKw || '').trim(), members), addBusy: false });
      })
      .catch(() => this.setData({ addBusy: false }));
  },

  onAddKw(e) {
    const kw = String(e.detail.value || '').trim();
    this.setData({ addKw: kw });
    // 在基表上过滤（不在子集上再滤，否则清空关键词回不去）
    this.setData({ addMembers: this._filterAdd(kw, this._addBase || []) });
  },

  /** 关键词过滤：姓名（含拼音首字母）或学号含关键字（无关键字 = 全量） */
  _filterAdd(kw, list) {
    if (!kw) return list;
    return list.filter(m => ms.matchName(m.name, kw) || String(m.studentNo || '').indexOf(kw) >= 0);
  },

  /** 选人 → 挂到该课次（schedule.addManual，超管）；成功即关弹层并强刷 */
  onAddPickMember(e) {
    const memberId = Number(e.currentTarget.dataset.id) || 0;
    if (!memberId || this.data.addBusy) return;
    const member = this.data.addMembers.find(m => m.id === memberId);
    if (member && member.taken) { util.toast('该同学已在这个课次'); return; }
    this.setData({ addBusy: true });
    this._invalidateManual();   // 乐观作废：写之前清掉（check-perf R6），失败也只是多拉一次
    api.scheduleAddManual(
      // 透传当日实际上课日期（onAddOpen 按天进入，addDate 与 duty.classDate 同源），
      // 与 duty-sheet / pkg-manage/manual 三处同口径精确落位（2026-12-31 rework-2，M1）
      { sessionId: this.data.addSessionId, week: this.data.week, memberId, classDate: this.data.addDate },
      { loading: '添加中' }
    )
      .then(() => {
        this.setData({ addBusy: false, addShow: false });
        util.toast('已添加');
        this.load(true);
      })
      .catch(() => this.setData({ addBusy: false }));
  },

  /**
   * 周次与「当前周」同步（修复 2026-10-10 报障：值日页「已结束」经常失效、且默认显示第 1 周）。
   * ------------------------------------------------------------
   * 根因：App.onLaunch 里的 _bootstrap()（api.login）是异步的，globalData.config.currentWeek
   * 要等网络回来才写入；而 Tab 页 onLoad 在它之前就跑了，于是 week/current 被兜底成 1，
   * 之后 onShow 从不重读 → 页面永久停在「week=1 而 current=真实周」，isCurrentWeek 恒为
   * false → pastDays=[] → 「已结束 N 天」入口（wx:if pastDays.length）整块消失；且显示的是第 1 周。
   * 这里每次 onShow 把 current 纠正为真实当前周（current 无手动控制权，仅供 isCurrentWeek 判定）；
   * 仅当本页还停在「初始默认周」（用户没手动切过周）时，把 week 也纠正为真实当前周。
   * @returns {boolean} week 是否被纠正（纠正了调用方就走 load(true) 强刷当前周）
   */
  _syncWeek(weekdayOverride) {
    const app = getApp();
    const cfg = (app.globalData && app.globalData.config) || {};
    const cur = cfg.currentWeek || this.data.current || 1;
    // current 始终反映真实当前周（仅用于「已结束」折叠判定）
    if (Number(this.data.current) !== Number(cur)) this.setData({ current: cur });
    // 用户手动切过周：只同步 current、不动 week，保留用户选择
    if (this._weekManual) return false;
    /* 周日默认展示下一周（2026-11-17 用户要求）：周日 = 一周收尾，此时进来直接看下周安排。
     * weekday 用注入参数（1=周一…7=周日），缺省取真实今天；校验门禁可传固定值。 */
    const wd = (typeof weekdayOverride === 'number') ? weekdayOverride : util.todayWeekday();
    const total = Number(cfg.totalWeeks) || this.data.totalWeeks;
    const target = (wd === 7 && cur < total) ? (cur + 1) : cur;
    // 还在初始默认周：纠正为 target（周日=下周，其余=当前周）；与现有值不同才强刷
    if (Number(this.data.week) !== Number(target)) {
      this.setData({ week: target, totalWeeks: total });
      return true;
    }
    return false;
  },

  load(force) {
    /*
     * 需求①「切换页面若无变化则无需重载」：Tab 切换回来时，只要上一次数据还很新鲜
     * （STALE_MS 内拉过），就直接复用已渲染的内容、连请求都不发 —— 切回来是「秒显」。
     * 显式写操作（生成 / 发布 / 撤回 / 清空 / 换人 / 智能方案应用）走 `load(true)` 强制刷新。
     */
    const now = Date.now();
    if (!force && this._hasData && this._lastLoad && now - this._lastLoad < STALE_MS) {
      return;
    }
    // 教职工按班查看：缓存键带上 classId，避免 A 班的名单冒充 B 班（v0.7.16）
    // 🔴 全局「当前查看班级」优先（从班级信息页切班联动）：超管/辅导员在别页切到 104，
    //   值日页也跟着显示 104 的排班；其次回落本地 viewClassId（辅导员在值日页切班）。
    const gView = Number(getApp().globalData.viewClassId) || 0;
    const cid = gView || (this.data.isCounselor ? (Number(this.data.viewClassId) || 0) : 0);
    const key = mem.keys.duty(this.data.week) + (cid ? ':' + cid : '');
    /*
     * 首屏优先用 app 在登录后**后台预热**好的那一份（见 app._prefetchTabs）：
     * 首次打开小程序时云函数是冷的，切到值日页要等好几秒；
     * 预热把这段时间挪到了用户还在首页的时候，这里就能直接渲染出来。
     *
     * 页面实例在 Tab 切换时不销毁、data 里还有上一次的内容 —— 只要本周已经画过，
     * 就不要退回骨架（无条件 `loading: true` 会让「切回值日」每次都先闪一遍骨架，
     * 主观上就是「切 Tab 卡卡的」）。
     */
    const cached = this._hasData ? null : mem.read(key);
    const hasContent = !!this._hasData || !!cached;
    if (cached) this._paint(cached);
    else if (!hasContent) this.setData({ loading: true, failed: false });

    return api.scheduleListWeek({ week: this.data.week, classId: cid || undefined }, { toast: false })
      .then((r) => {
        mem.write(key, r);
        this._lastLoad = Date.now();
        this._paint(r);
      })
      .catch(() => {
        this.setData({ loading: false, failed: !hasContent });
        // 已有内容时不清屏（清屏反而更糟），但必须让用户知道这次没刷上 ——
        // 值日名单看错是真会误事的，所以宁可弹一下。
        if (hasContent) util.toast('刷新失败，显示的是上次的名单');
      });
  },

  /* v1.0.5：spring-scroll 下拉刷新 → 强制重载并收起指示器 */
  onRefresh() {
    Promise.resolve(this.load(true)).then(() => {
      const sc = this.selectComponent('#dsMain');
      if (sc && sc.finishRefresh) sc.finishRefresh();
    }).catch(() => {
      const sc = this.selectComponent('#dsMain');
      if (sc && sc.finishRefresh) sc.finishRefresh();
    });
  },

  /** 把服务端返回的名单铺到界面上（首次拉取 / 预热命中 / 缓存命中共用） */
  _paint(r) {
    const days = this._decorate((r && r.days) || []);
    /* 双向对调候选（1.0.8.70）：整周已排的人 + 他在哪节课。
       值日详情弹层复用在首页，那边没有整周数据 ⇒ 由本页下发，首页不显示对调入口。
       ⚠️ 用 listWeek 的 days（后端权威），不要从 mergedDuties 合成行取——那只是展示层。 */
    const swapCandidates = [];
    /* 只收口到与 schedule.dutySwap 一致的可对调态（PENDING/ONGOING/EXPIRED），
       并补传 sessionId —— 组件据此排除同场次他人；DONE / SWAPPED_OUT 不再下发。
       ⚠️ 不在页面层按人截断：同一人本周多节时，首条不可对调会连累后续可对调场次，
       去重下沉到 duty-sheet._dualCandidates 在全部排除完成后按 memberId 做。 */
    const SWAPPABLE = ['PENDING', 'ONGOING', 'EXPIRED'];
    days.forEach(d => ((d.duties || [])).forEach(x => {
      if (!x.memberId || SWAPPABLE.indexOf(x.status) < 0) return;
      swapCandidates.push({
        id: x.memberId,
        name: x.name,
        dutyId: x.id,
        sessionId: x.sessionId,
        seq: x.seq,
        groupTag: x.groupTag,
        sessionScope: x.groupScope,
        where: (d.dateText || '') + ' ' + (x.whenText || '') + (x.courseName ? ' · ' + x.courseName : '')
      });
    }));
    /*
     * 「已结束」折叠（2026-10-04 需求）：只折**当前周里早于今天**的日子（今天整天留在主列表）。
     *  · 只有查看本周时才折 —— 切到历史周时正常显示全部（历史周本来就是回顾，不该被抽空）；
     *  · 底层 days 保持整周不动（按人视图 / 各处 handler 都依赖它），只把「按日」的渲染源
     *    换成 activeDays，被折走的放进 pastDays 交给弹层。
     * ⚠️ 日期是 'YYYY-MM-DD' 固定宽字符串，字典序比较即日期序，无需转 Date。
     */
    const isCurrentWeek = Number(this.data.week) === Number(this.data.current);
    const today = util.fmtDate(new Date());
    const pastDays = isCurrentWeek ? days.filter(d => String(d.date) < today) : [];
    const activeDays = isCurrentWeek ? days.filter(d => String(d.date) >= today) : days;
    /* 本人聚焦（2026-12-02）：只统计「按日主列表 + 历史弹层」共用的整周 days，
       不随 activeDays 折叠变化；筛后无本人记录时用它给清晰空态。 */
    const dutyMineCount = days.reduce((n, d) => n + (d.mineCount || 0), 0);
    this._activeDaysBase = activeDays;
    this._hasData = true;
    this.setData({
      loading: false,
      /* 本人聚焦（2026-12-02）：本人值日总场次，给「只看我的」空态用 */
      dutyMineCount,
      failed: false,
      status: (r && r.status) || 'DRAFT',
      unpublished: !!(r && r.unpublished),
      archived: !!(r && r.archived),
      days,
      activeDays,
      pastDays,
      swapCandidates
    }, () => { this._resizeMain(); });
  },

  _decorate(days) {
    return days.map(d => {
      // 姓名牌改为显示「序号」（名册序号 = 学号后两位）；序号缺失时显示占位符而不是悄悄回落成「姓」
      const duties = (d.duties || []).map(x => Object.assign({}, x, {
        seqText: x.seq ? String(x.seq) : '·',
        isClean: x.kind === 'CLEAN',
        flip: '', // 按日/按人切换的 FLIP 初值（v0.7.19 需求②）
        // 保洁课次显示「18点前」，普通课次显示「第 N 节」（唯一来源 util.whenText）
        whenText: util.whenText(x.kind, x.period)
      }));
      /*
       * 按课次（sessionId）合并（1.0.4.4 #27）：同一节课的两/三人合成一行，
       * 不再各占一排。合并对象带 members[]（原样引用已装饰的 duty，便于点开分别操作），
       * 行右侧只放一个「汇总 pill」（取最未完成状态）。按人视图继续用扁平 duties，不受影响。
       */
      const merged = [];
      const bySession = {};
      duties.forEach(x => {
        const key = x.sessionId;
        if (!bySession[key]) {
          const g = {
            id: 'g' + key,
            sessionId: x.sessionId,
            period: x.period,
            kind: x.kind,
            isClean: x.kind === 'CLEAN',
            whenText: util.whenText(x.kind, x.period),
            room: util.fmtRoom(x.room),
            courseName: x.courseName || '',
            groupScope: x.groupScope,
            isMine: false,
            flip: '',
            members: []
          };
          bySession[key] = g;
          merged.push(g);
        }
        const g = bySession[key];
        g.members.push(x);
        if (x.isMine) g.isMine = true;
      });
      merged.forEach(g => {
        g.avatarSize = 48; // 合并行序号牌 48rpx：序号略收小，把视觉重心让给下方加粗的姓名（姓名 26rpx/600）
        g.status = aggregateDutyStatus(g.members.map(m => m.status));
        g.namesText = g.members.map(m => m.name).join('、');
        // 保洁课次名来自 course（周二=「410大扫除」、其余=「打扫410」），直接以 courseName
        // 作为标题前缀，不再写死「打扫 410」；并去掉结尾重复拼接的 courseName（避免
        // 出现「打扫410 · 410 · 打扫410」三连）。
        g.groupTitle = g.isClean
          ? ((g.courseName || '打扫410') + ' · ' + (util.fmtRoom(g.room) || '未填教室'))
          : ('第' + g.period + '节 · ' + (util.fmtRoom(g.room) || '未填教室') + ' · ' + g.courseName);
        g.count = g.members.length;
      });
      /* 🔴 不在前端重排：展示顺序以后端为准（class_date → period → 同节次内 CLEAN 在后），
       *    即 第4节课 → 打扫410 → 第5节（用户 2026-10-25 纠正：「打扫410不是每天最后」，
       *    其节次本就是第4节）。曾在此按 isClean 把保洁置底，反而压到第5节之后，已移除。
       *    merged 按 duties（后端序）首次出现顺序 push，天然有序，无需再排。 */
      /* 本人聚焦（2026-12-02）：mineCount 是「这个人今天有几场值日」的展示元数据，
         由后端下发的 isMine 汇总而来；不是过滤后的副本，历史弹层仍读原始 duties。 */
      const mineCount = duties.filter(x => x.isMine).length;
      return Object.assign({}, d, {
        duties,
        mergedDuties: merged,
        mineCount,
        mineFootText: '本日我值日 ' + mineCount + ' 次',
        ghFlip: '', // 日期头 crossfade 初值（v0.7.19 需求②）
        weekdayText: util.weekdayCn(util.weekdayOfNum(d.date)),
        dateText: util.md(d.date),
        totalText: duties.length + ' 人'
      });
    });
  },

  /* ---------------- 周 ---------------- */
  onWeekChange(e) {
    const wk = Number(e.detail.week);
    if (wk < 1 || wk > this.data.totalWeeks) return;
    const delta = wk - Number(this.data.week);
    if (!delta) return;
    /*
     * 换周统一带方向性动画：滑动、点箭头、周次选择器走同一条路（见 utils/swipe.js）。
     * 时序是「先让旧内容朝手指方向滑走（160ms），再换数据，新内容从反方向滑入」——
     * 反过来（先换数据再动）会先白一下再动，比不加动画还难看。
     * 越界（第 1 周还往右滑 / 最后一周还往左滑）由 shift 拦下，只播回弹、不换数据。
     */
    swipe.shift(this, delta, (w) => this._applyWeek(w));
  },

  /* ---------------- 周次快选弹层（2026-12-03 方案一） ---------------- */
  /** 点 week-switcher 中间的日期卡：按当前 totalWeeks 现算网格，避免切班后总周数变化的陈旧列表 */
  onWeekPick() {
    const list = [];
    const total = Number(this.data.totalWeeks) || 18;
    for (let i = 1; i <= total; i++) list.push(i);
    this.setData({ weekList: list, weekPickerShow: true });
  },
  onWeekPickerClose() { this.setData({ weekPickerShow: false }); },
  /** 选周统一走 onWeekChange（与箭头/滑动/回本周同一条路），保证值日+演讲双视图一起刷新 */
  onPickWeek(e) {
    const wk = Number(e.currentTarget.dataset.week);
    if (!wk || wk < 1 || wk > (Number(this.data.totalWeeks) || 18)) return;
    this.setData({ weekPickerShow: false });
    this.onWeekChange({ detail: { week: wk } });
  },

  /* ==================== 课前演讲（v2：并入本页分段控件） ==================== */
  /** 「只看我的」胶囊（2026-12-02 方案一）：两视图共用，纯展示开关，零接口请求。
      只翻一个布尔值——各视图的 isMine / mineCount 已在 load / loadSpeech 里算好，
      筛选由 wxml 的 hidden 就地完成（wx:if 不能与 wx:for 同标签），底层 days / speechDays 一个都不动。 */
  onOnlyMine() {
    const on = !this.data.onlyMine;
    const patch = { onlyMine: on };
    if (on) {
      patch.dutyKw = '';
      patch.speechKw = '';
      patch.activeDays = this._activeDaysBase || this.data.activeDays;
      patch.speechActiveDays = this._speechActiveBase || this.data.speechActiveDays;
    }
    this.setData(patch);
  },

  _resetPersonSearch() {
    if (!this.data.dutyKw && !this.data.speechKw) return;
    this.setData({
      dutyKw: '',
      speechKw: '',
      activeDays: this._activeDaysBase || this.data.activeDays,
      speechActiveDays: this._speechActiveBase || this.data.speechActiveDays
    });
  },

  onDutyPersonSearch(e) {
    const kw = String((e && e.detail && e.detail.value) || '');
    if (this.data.viewMode === 'speech') {
      const base = this._speechActiveBase || this.data.speechActiveDays || [];
      this.setData({
        speechKw: kw,
        onlyMine: false,
        speechActiveDays: dutyFilter.filterSpeechDays(base, kw)
      });
    } else {
      const base = this._activeDaysBase || this.data.activeDays || [];
      this.setData({
        dutyKw: kw,
        onlyMine: false,
        activeDays: dutyFilter.filterDutyDays(base, kw)
      });
    }
  },

  onDutyPersonClear() {
    if (this.data.viewMode === 'speech') {
      if (!this.data.speechKw) return;
      this.setData({
        speechKw: '',
        speechActiveDays: this._speechActiveBase || this.data.speechActiveDays
      });
    } else {
      if (!this.data.dutyKw) return;
      this.setData({
        dutyKw: '',
        activeDays: this._activeDaysBase || this.data.activeDays
      });
    }
  },

  /** 值日 / 课前演讲 视图切换（日期切换器共用，不重建） */
  onViewMode(e) {
    const mode = (e.currentTarget.dataset.mode === 'speech') ? 'speech' : 'duty';
    if (mode === this.data.viewMode) return;
    this._resetPersonSearch();
    this.setData({ viewMode: mode, viewAnim: 'vp-anim' });
    // Tab 页常驻不销毁：用户只在段间切换时不会触发 onShow，这里必须自己上报新段。
    const app = getApp();
    if (app.track) app.track.pageView(dutyViewEvent(mode));
    if (mode === 'speech') this.loadSpeech();
  },

  /** 演讲数据加载（与值日共用 week；草稿对非管理员隐藏） */
  loadSpeech() {
    const seq = (this._speechReqSeq || 0) + 1;
    this._speechReqSeq = seq;  // 递增代次：切周/切班/切号并发时只认最后一次回包
    const cid = Number(getApp().globalData.viewClassId) || 0;
    this.setData({ speechLoading: true });
    return api.speechList({ week: this.data.week, classId: cid || undefined }, { toast: false })
      .then((r) => {
        if (seq !== this._speechReqSeq) return;  // 过期回包：不得覆盖新一周的演讲数据
        const WEEKDAY = ['日', '一', '二', '三', '四', '五', '六'];
        const days = ((r && r.days) || []).map(d => Object.assign({}, d, {
          weekdayText: '周' + (WEEKDAY[d.weekday] || ''),
          /* A/B 两组同一时段课不同 ⇒ 分组分行（见 speechSlotGroups 注释） */
          amGroups: speechSlotGroups(d.am),
          pmGroups: speechSlotGroups(d.pm)
        }));
        /* 本人聚焦（2026-12-02 方案一）：memberId ↔ 当前身份现算 isMine。
           身份变化由 onShow 的 _reloadSpeechForMine() 触发本方法重跑，这里永远用最新 profile。 */
        const meId = Number((getApp().globalData.profile || {}).id) || 0;
        markSpeechMine(days, meId);
        const speechMineCount = days.reduce((n, d) => n + (d.mineCount || 0), 0);
        /* 方案2（2026-12-11）：与值日 pastDays 同口径拆演讲。底层 days 整周保留不下发删减，
           主列表只渲染 speechActiveDays；「只看我的」空态按主列表可见的本人场次算，
           本人演讲全在已结束里时给明确引导而不是空白。 */
        const isCurrentWeek = Number(this.data.week) === Number(this.data.current);
        const today = util.fmtDate(new Date());
        const split = splitSpeechDays(days, isCurrentWeek, today);
        this._speechActiveBase = split.speechActiveDays;
        const speechActiveMineCount = split.speechActiveDays.reduce((n, d) => n + (d.mineCount || 0), 0);
        const speechPastMineCount = split.speechPastDays.reduce((n, d) => n + (d.mineCount || 0), 0);
        /* 演讲进度（1.0.8.84）：每组行尾标「已演讲/未演讲」。同一场所有人状态相同，
           按 day × slot 算一次后写到该组上。时段固定 08:00-08:10 / 14:30-14:40，
           过了结束时刻即已讲完。🔴 时钟优先取服务端 speechList.clock（东八区墙钟），
           避免设备时钟漂移把过去场次误判成「未演讲」；旧缓存无 clock 才回落客户端。
           拆成独立一步，保持上面的 amGroups/pmGroups 原样（既有门禁按那两行做变异自证）。 */
        const speechClock = (r && r.clock) || Date.now();
        days.forEach((d) => {
          const amDone = speechDoneOf(d.date, 'am', speechClock);
          const pmDone = speechDoneOf(d.date, 'pm', speechClock);
          (d.amGroups || []).forEach((g) => { g.done = amDone; });
          (d.pmGroups || []).forEach((g) => { g.done = pmDone; });
        });
        /* 排班方式（v4）：speechList 下发固定 10 格 [{day,slot,need}]，重排成 5 行网格
           [{day,dayText,am,pm}]，wxml 只渲染不计算。 */
        const slotRules = ((r && r.slotRules) || []).map((it) => ({
          day: Number(it.day), slot: it.slot, need: it.need === 1 ? 1 : 2
        }));
        const gridRows = [];
        for (let d = 1; d <= 5; d += 1) {
          const am = slotRules.filter(x => x.day === d && x.slot === 'AM')[0];
          const pm = slotRules.filter(x => x.day === d && x.slot === 'PM')[0];
          gridRows.push({
            day: d, dayText: '周' + (WEEKDAY[d] || ''),
            am: am ? am.need : 2, pm: pm ? pm.need : 2
          });
        }
        this.setData({
          speechLoading: false,
          speechStatus: (r && r.status) || 'DRAFT',
          speechUnpublished: !!(r && r.unpublished),
          speechDays: days,
          speechMineCount,
          speechActiveDays: split.speechActiveDays,
          speechPastDays: split.speechPastDays,
          speechActiveMineCount,
          speechPastMineCount,
          speechSetting: (r && r.setting) || this.data.speechSetting,
          spSlotRules: slotRules,
          spGridRows: gridRows,
          spGridSummary: spGridSummaryOf(gridRows),
          /* 换人弹层头像里显示「N 号」：后端 roster 给的是数字 seq，这里统一转成 String
             （avatar-tag 的 text 是 String 属性），渲染层不做计算。 */
          speechRoster: ((r && r.roster) || []).map(m => Object.assign({}, m, {
            seqText: m.seq ? String(m.seq) : ''
          }))
        });
      })
      .catch((e) => {
        if (seq !== this._speechReqSeq) return;
        this.setData({ speechLoading: false }); util.toast((e && e.errMsg) || '加载演讲安排失败');
      });
  },

  /* ---- 演讲：排班方式（进度双游标 + 周几×上下午 10 格人数，v4） ---- */
  onSpSettingOpen() {
    const s = this.data.speechSetting || {};
    /* 编辑副本：改了一半点「取消」不能污染原数据 */
    const rows = (this.data.spGridRows || []).map(r => Object.assign({}, r));
    this.setData({
      spSettingShow: true,
      spCursorA: String(s.cursorA || 0),
      spCursorB: String(s.cursorB || 0),
      spGridRows: rows
    });
  },
  /** 「一键生成」弹层 → 排班方式；关掉生成弹层再开设置，避免两层 bottom-sheet 叠一起 */
  onSpGenSlotOpen() { this.setData({ spAiShow: false }); this.onSpSettingOpen(); },
  onSpSettingClose() { this.setData({ spSettingShow: false }); },
  onSpCursorA(e) { this.setData({ spCursorA: e.detail.value }); },
  onSpCursorB(e) { this.setData({ spCursorB: e.detail.value }); },
  /** 格子人数切换（1 人 / 2 人）—— data-day + data-slot 定位格子，只改编辑副本 */
  onSpRuleNeed(e) {
    const ds = e.currentTarget.dataset || {};
    const day = Number(ds.day);
    const slot = ds.slot === 'PM' ? 'pm' : (ds.slot === 'AM' ? 'am' : '');
    const need = Number(ds.need) === 1 ? 1 : 2;
    if (!(day >= 1 && day <= 5) || !slot) return;
    const rows = (this.data.spGridRows || []).map((r) => {
      if (!r || r.day !== day) return r;
      const o = Object.assign({}, r);
      o[slot] = need;
      return o;
    });
    this.setData({ spGridRows: rows });
  },
  onSpSettingSave() {
    const a = String(this.data.spCursorA || '').trim();
    const b = String(this.data.spCursorB || '').trim();
    if (!/^\d+$/.test(a) || !/^\d+$/.test(b)) { util.toast('两组已排到号都要填数字'); return; }
    if (this._spBusy) return;
    this._spBusy = true;
    /* 先落规则、再落游标：规则决定"每场几个人"，游标决定"从谁开始"。
       格子传全量 10 格（need=1 的才留），后端整体覆盖写 ⇒ 幂等。 */
    const rules = [];
    (this.data.spGridRows || []).forEach((r) => {
      if (!r) return;
      if (r.am === 1) rules.push({ day: r.day, slot: 'AM', need: 1 });
      if (r.pm === 1) rules.push({ day: r.day, slot: 'PM', need: 1 });
    });
    api.speechSetSlotRules({ rules: rules }, { toast: false })
      .then(() => api.speechSetSettings({ cursorA: Number(a), cursorB: Number(b) }, { toast: false }))
      .then(() => {
        this._spBusy = false;
        this.setData({ spSettingShow: false });
        util.toast('排班方式已保存');
        this.loadSpeech();
      }).catch((e) => { this._spBusy = false; util.toast((e && e.errMsg) || '保存失败'); });
  },

  /* ---- 演讲：一键生成（v4：入口打开合并弹层，里面再选轮转/智能排班/排班方式） ---- */
  onSpGenOpen() {
    this.setData({ spAiShow: true, spAiText: '', spAiError: '', spAiRows: [], spAiNotes: '', spAiBusy: false });
  },
  /* ---- 演讲：按序号轮转生成 / 清空 / 发布 / 撤回 ---- */
  onSpGenerate() {
    if (util.isDemo()) { util.toast(util.readonlyHint()); return; }
    if (this._spBusy || this.data.spAiBusy) return;
    this._spBusy = true;
    this.setData({ spAiBusy: true });
    wx.showLoading({ title: '正在生成…', mask: true });
    api.speechGenerate({ week: this.data.week }, { toast: false }).then((r) => {
      this._spBusy = false; this.setData({ spAiBusy: false, spAiShow: false }); wx.hideLoading();
      util.toast(r && r.created ? ('已排 ' + r.created + ' 人次' + (r.short ? '（有缺口）' : '')) : '本周无需排演讲');
      this.loadSpeech();
    }).catch((e) => { this._spBusy = false; this.setData({ spAiBusy: false }); wx.hideLoading(); util.toast((e && e.errMsg) || '生成失败'); });
  },
  /* ---- 危险操作二次确认（1.0.8.85）----
     清空 / 撤回发布一律先弹站内 dialog，确认回调里才发请求。
     🔴 文案必须把「不可恢复 / 影响范围」讲清楚：用户点了就能看懂后果，
        不是只有一句「确定吗」。原生 wx.showModal 深色下白板，已全站弃用。 */
  DANGER_ACTIONS: {
    clearDuty: {
      title: '清空本周全部值日？',
      content: '将删除本周所有值日（含手动调整）并重置轮转计数，删除后不可恢复；可重新生成，但手动调整不会回来。',
      confirmText: '清空',
      run(that) {
        if (that._busyGate()) return;
        that._busyStart();
        that._invalidateManual();
        api.scheduleClear({ week: that.data.week }, { loading: '清空中' })
          .then(() => { that._busyEnd(); util.toast('已清空，可重新生成'); that.load(true); })
          .catch((e) => { that._busyEnd(); util.toast(that._errText(e)); });
      }
    },
    clearSpeech: {
      title: '清空本周全部演讲？',
      content: '将删除本周所有演讲安排（含手动换人），删除后不可恢复；轮转进度不变，重新生成还是这一批人。',
      confirmText: '清空',
      run(that) {
        if (that._spBusy) return;
        that._spBusy = true;
        api.speechClear({ week: that.data.week }, { toast: false }).then(() => {
          that._spBusy = false; util.toast('已清空'); that.loadSpeech();
        }).catch((e) => { that._spBusy = false; util.toast((e && e.errMsg) || '清空失败'); });
      }
    },
    unpublishDuty: {
      title: '撤回值日发布？',
      content: '撤回后全班将看不到本周值日安排，班级需要重新发布才能再次可见。',
      confirmText: '撤回发布',
      run(that) {
        if (that._busyGate()) return;
        that._busyStart();
        that._invalidateManual();
        api.scheduleUnpublish({ week: that.data.week }, { loading: '处理中' })
          .then(() => { that._busyEnd(); util.toast('已撤回发布'); that.load(true); })
          .catch((e) => { that._busyEnd(); util.toast(that._errText(e)); });
      }
    },
    unpublishSpeech: {
      title: '撤回演讲发布？',
      content: '撤回后全班将看不到本周演讲安排，且轮转进度会回滚到本周生成之前。',
      confirmText: '撤回发布',
      run(that) {
        if (that._spBusy) return;
        that._spBusy = true;
        api.speechPublish({ week: that.data.week, status: 'DRAFT' }, { toast: false }).then(() => {
          that._spBusy = false; util.toast('已撤回，进度已回滚'); that.loadSpeech();
        }).catch((e) => { that._spBusy = false; util.toast((e && e.errMsg) || '撤回失败'); });
      }
    }
  },
  onDanger(e) {
    const act = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.act) || '';
    const cfg = this.DANGER_ACTIONS[act];
    if (!cfg) return;
    this.setData({ dangerShow: true, dangerAct: act, dangerTitle: cfg.title, dangerContent: cfg.content, dangerConfirmText: cfg.confirmText });
  },
  onDangerCancel() { this.setData({ dangerShow: false, dangerAct: '' }); },
  onDangerConfirm() {
    const act = this.data.dangerAct;
    const cfg = this.DANGER_ACTIONS[act];
    this.setData({ dangerShow: false, dangerAct: '' });
    if (cfg && cfg.run) cfg.run(this);
  },
  onSpClear() { this.onDanger({ currentTarget: { dataset: { act: 'clearSpeech' } } }); },
  onSpPublish() {
    if (this._spBusy) return;
    this._spBusy = true;
    api.speechPublish({ week: this.data.week, status: 'PUBLISHED' }, { toast: false }).then(() => {
      this._spBusy = false; util.toast('已发布给全班'); this.loadSpeech();
    }).catch((e) => { this._spBusy = false; util.toast((e && e.errMsg) || '发布失败'); });
  },
  onSpUnpublish() { this.onDanger({ currentTarget: { dataset: { act: 'unpublishSpeech' } } }); },

  /* ---- 演讲：一键生成弹层内的智能排班（自然语言 → 预览确认） ---- */
  onSpAiClose() { this.setData({ spAiShow: false, spAiRows: [] }); },
  onSpAiInput(e) { this.setData({ spAiText: e.detail.value }); },
  onSpAiParse() {
    if (util.isDemo()) {
      const fixed = demoFixed.speechPlan();
      this.setData({ spAiBusy: false, spAiError: '', spAiRows: fixed.rows, spAiPending: fixed.pending, spAiShort: fixed.short, spAiNotes: fixed.notes });
      return;
    }
    const text = String(this.data.spAiText || '').trim();
    if (!text) { util.toast('请先描述你的安排'); return; }
    if (this.data.spAiBusy) return;
    this.setData({ spAiBusy: true, spAiError: '', spAiRows: [] });
    wx.showLoading({ title: '正在理解…', mask: true });
    api.speechAiParse({ week: this.data.week, text }, { toast: false }).then((r) => {
      this.setData({
        spAiBusy: false, spAiError: textClean.clean((r && r.redError) || ''),
        spAiRows: (r && r.rows) || [], spAiPending: (r && r.pending) || null,
        spAiShort: (r && r.short) || 0,
        spAiNotes: textClean.cleanList((r && r.notes) || []).join('；')
      });
      wx.hideLoading();
    }).catch((e) => {
      this.setData({ spAiBusy: false, spAiError: textClean.clean((e && e.errMsg) || '解析失败，请换个说法再试') });
      wx.hideLoading();
    });
  },
  onSpAiApply() {
    if (util.isDemo()) { util.toast(util.readonlyHint()); return; }
    if (!this.data.spAiRows.length) { util.toast('没有可确认的安排'); return; }
    if (this._spBusy) return;
    this._spBusy = true;
    api.speechAiApply({ week: this.data.week, rows: this.data.spAiRows, pending: this.data.spAiPending }, { toast: false })
      .then(() => {
        this._spBusy = false;
        this.setData({ spAiShow: false });
        util.toast('已生成草稿，确认无误后发布给全班'); this.loadSpeech();
      }).catch((e) => { this._spBusy = false; util.toast(textClean.clean((e && e.errMsg) || '应用失败')); });
  },

  /* ---- 演讲：点人名 → 动作菜单（取消该场 / 换人） ----
     1.0.8.67：与值日排班页 onMemberTap 的两项操作对齐；用站内 bottom-sheet 而非
     原生 showActionSheet（后者无法跟随深色主题）。真拦截在云函数 speechAuth。 */
  onSpSwapTap(e) {
    const d = e.currentTarget.dataset;
    // 从历史弹层点人名会叠出两层 bottom-sheet：先收起历史，与值日视图 onRow 同口径。
    this.setData({ endedSheetShow: false, spActionShow: true, spActionTarget: { id: d.id, name: d.name } });
  },
  onSpActionClose() {
    this.setData({ spActionShow: false, spSwapKw: '', spSwapDisplay: [], spExchangeKw: '', spExchangeDisplay: [] });
  },
  onSpActionReassign() {
    const t = this.data.spActionTarget;
    if (!t) return;
    // 关动作菜单、开换人名册（沿用原换人弹层）；搜索每次打开都清空，不残留旧筛选（M5）
    const candidates = this._spSwapCandidates(t.id);
    this.setData({
      spActionShow: false, spSwapShow: true, spSwapTarget: t,
      spSwapCandidates: candidates, spSwapKw: '', spSwapDisplay: ms.displayMembers(candidates, '')
    });
  },
  /** 换人候选防呆：隐藏本人与同场次（同日同时段）已在名单里的同学。
   *  只过滤弹层展示，不动名册/名单数据；后端预检仍是最终防线。 */
  _spSwapCandidates(rowId) {
    const occupied = {};
    (this.data.speechDays || []).forEach((d) => {
      ['am', 'pm'].forEach((slot) => {
        const people = d[slot] || [];
        if (people.some(p => p.id === rowId)) people.forEach(p => { occupied[p.memberId] = true; });
      });
    });
    return (this.data.speechRoster || []).filter(m => !occupied[m.id]);
  },
  /* 双向对调（1.0.8.69）：列本周已排在其它场次的人，选谁就跟谁换 */
  onSpActionExchange() {
    const t = this.data.spActionTarget;
    if (!t) return;
    /* spActionTarget 只有 id/name，先在 speechDays 里定位当前目标所在的同学与场次，
       用于过滤「同场次其他同学」与「本人排在其他场次的行」（后端已对这两种冲突友好拒绝）。 */
    let selfMemberId = 0, selfDate = '', selfSlot = '';
    (this.data.speechDays || []).forEach(d => {
      ['am', 'pm'].forEach(slot => {
        (d[slot] || []).forEach(m => {
          if (m.id && m.id === t.id) { selfMemberId = m.memberId; selfDate = d.date; selfSlot = slot; }
        });
      });
    });
    const byMember = {};
    (this.data.speechDays || []).forEach(d => {
      ['am', 'pm'].forEach(slot => {
        if (d.date === selfDate && slot === selfSlot) return;   // 当前场次（含同场其他人）
        (d[slot] || []).forEach(m => {
          if (!m.memberId || !m.id || m.id === t.id) return;
          if (selfMemberId && m.memberId === selfMemberId) return; // 本人跨场次
          if (!byMember[m.memberId]) {
            const seq = util.seqOf && util.seqOf(m.studentNo);
            byMember[m.memberId] = Object.assign({}, m, {
              seqText: seq ? String(seq) : '',
              /* 🔴 遍历用的是小写 am/pm，文案判断必须同步小写，否则上午永远回退成「下午」 */
              where: (d.weekdayText || '') + ' ' + (m.time ? '课前 ' + m.time : (slot === 'am' ? '上午' : '下午'))
            });
          }
        });
      });
    });
    const candidates = Object.keys(byMember).map(k => byMember[k]);
    this.setData({
      spActionShow: false, spExchangeShow: true, spExchangeCandidates: candidates,
      spExchangeKw: '', spExchangeDisplay: ms.displayMembers(candidates, '')
    });
  },
  onSpExchangeClose() {
    this._spExchangeBusy = false;
    this.setData({ spExchangeShow: false, spExchangeKw: '', spExchangeDisplay: [] });
  },
  onSpExchangeSearch(e) {
    const kw = (e && e.detail && e.detail.value) || '';
    this.setData({ spExchangeKw: kw }, () => {
      this.setData({ spExchangeDisplay: ms.displayMembers(this.data.spExchangeCandidates, kw) });
    });
  },
  onSpExchangePick(e) {
    /* 连点防重入：与 onSpSwapPick 同构，一次对调只发一次请求 */
    if (this._spExchangeBusy) return;
    const otherId = Number(e.currentTarget.dataset.sid);
    const t = this.data.spActionTarget;
    if (!otherId || !t) return;
    this._spExchangeBusy = true;
    api.speechSwap({ idA: t.id, idB: otherId }, { toast: false }).then(() => {
      this._spExchangeBusy = false;
      this.setData({ spExchangeShow: false, spExchangeKw: '', spExchangeDisplay: [] }); util.toast('已对调'); this.loadSpeech();
    }).catch((e) => { this._spExchangeBusy = false; util.toast((e && e.errMsg) || '对调失败'); });
  },
  onSpActionRemove() {
    const t = this.data.spActionTarget;
    if (!t) return;
    const that = this;
    this.setData({ spActionShow: false });
    util.confirm('只取消这一场（如临时请假），不影响其它场次和后续一键排班。', '取消演讲').then(ok => {
      if (!ok) return;
      api.speechRemove({ id: t.id }, { loading: '处理中' }).then(() => {
        util.toast('已取消'); that.loadSpeech();
      }).catch((e) => util.toast((e && e.errMsg) || '取消失败'));
    });
  },
  /* ---- 演讲：单场换人（完全自由） ---- */
  onSpSwapClose() {
    this._spSwapBusy = false;
    this.setData({ spSwapShow: false, spSwapKw: '', spSwapDisplay: [] });
  },
  onSpSwapSearch(e) {
    const kw = (e && e.detail && e.detail.value) || '';
    this.setData({ spSwapKw: kw }, () => {
      this.setData({ spSwapDisplay: ms.displayMembers(this.data.spSwapCandidates, kw) });
    });
  },
  onSpSwapPick(e) {
    /* 连点防重入：一次换人只发一次请求，避免并发撞唯一键/产生多余历史行 */
    if (this._spSwapBusy) return;
    const mid = Number(e.currentTarget.dataset.mid);
    const t = this.data.spSwapTarget;
    if (!mid || !t) return;
    this._spSwapBusy = true;
    api.speechReassign({ id: t.id, memberId: mid }, { toast: false }).then(() => {
      this._spSwapBusy = false;
      this.setData({ spSwapShow: false, spSwapKw: '', spSwapDisplay: [] }); util.toast('已换人'); this.loadSpeech();
    }).catch((e) => { this._spSwapBusy = false; util.toast((e && e.errMsg) || '换人失败'); });
  },

  /** 真正换周（动画 out 段结束后才被回调） */
  _applyWeek(wk) {
    this._weekManual = true;   // 用户主动切周：此后 onShow 不再强行把 week 拉回当前周
    this.setData({ week: wk });
    // 换周 = 换一份数据：屏幕上那份已经不是这一周的了，必须让骨架回来，
    // 否则会拿上周的名单冒充本周（静默刷新只对「同一周重进页面」成立）
    this._hasData = false;
    this._resetPersonSearch();   // 2026-12-17 方案2：切周复位按人快查
    this.load();
    /* 🔴 演讲视图与值日共用 week，但数据是两份：只 load() 值日那份，
     *   标题会跳到第 11 周、卡片里还是第 10 周的日期（2026-11-17 用户报障
     *   「第十周排好了，但是切换到下一周和后面的周，都显示第十周的」）。
     *   值日视图下不必白打一次演讲请求，故加 viewMode 守卫。 */
    if (this.data.viewMode === 'speech') this.loadSpeech();
  },

  /** 左右滑动切周（左滑 = 下一周，右滑 = 上一周）。与箭头按钮同一条路径。 */
  _shiftWeek(delta) {
    this.onWeekChange({ detail: { week: Number(this.data.week) + delta } });
  },
  onSwipeStart(e) { swipe.begin(this, e); },
  onSwipeEnd(e) {
    // 弹层（值日详情 / 一键生成 / 合并行成员）的 DOM 就在页面根节点里，滑动会冒泡上来，必须挡掉
    if (this.data.sheetShow || this.data.aiShow || this.data.groupShow) return;
    const dir = swipe.end(this, e);
    if (dir === 'prev') this._shiftWeek(-1);
    else if (dir === 'next') this._shiftWeek(1);
  },

  /** 主内容 spring-scroll 重新测量可滚动范围（内容高度变化后必调，v0.7.19 需求④） */
  _resizeMain() {
    const sc = this.selectComponent('#dsMain');
    if (sc && typeof sc.resize === 'function') sc.resize();
  },


  onRow(e) {
    const id = e.currentTarget.dataset.id;
    const row = this._findRow(id);
    if (!row) return;
    // 从「已结束」弹层里点进来时先收起它，避免两个弹层叠着（本来就已经关着时是 no-op）
    // 合并行（>1 人）：先弹「本课次成员」列表，再点具体某人进 duty-sheet。
    // 2026-12-04 本人答复：值日课次均为多人；单人课次是选修课，由同学自行添加、
    // 不同步、无卫生安排，不属于值日。故不为「单人值日」单开分支，1 人（异常 /
    // 历史数据）直进 duty-sheet，成员详情弹层也不恢复复制按钮。
    const members = row.members || [];
    if (members.length > 1) {
      this.setData({ endedSheetShow: false, groupShow: true, groupMembers: members, groupTitle: row.groupTitle || '', groupCopyBusy: false });
      return;
    }
    // 单行（1 人）或按人子行：直接开 duty-sheet
    const dutyId = (row.members && row.members[0]) ? row.members[0].id : Number(id);
    this.setData({ endedSheetShow: false, sheetShow: true, sheetDutyId: dutyId });
  },
  /** 按 data-id 找回行对象：合成 id（'g'+sessionId）= 合并行；数字 = 扁平 duty */
  _findRow(id) {
    if (typeof id === 'string' && id.charAt(0) === 'g') {
      let found = null;
      (this.data.days || []).forEach(d => ((d.mergedDuties || []) || []).forEach(g => { if (g.id === id) found = g; }));
      return found;
    }
    const nid = Number(id);
    let found = null;
    (this.data.days || []).forEach(d => ((d.duties || []) || []).forEach(x => { if (Number(x.id) === nid) found = x; }));
    return found;
  },
  onGroupClose() { this.setData({ groupShow: false }); },

  /**
   * 课次成员弹层「复制值日详情」（2026-12-04 入口迁移）：只给班委显示。
   * 班级名不在 schedule.listWeek 返回值里，复用现有只读 duty.detail 取权威字段，
   * 文案与名单拼装交给 utils/duty-copy 唯一真源，与已移除的组件实现逐字一致。
   */
  onGroupCopy() {
    if (this.data.groupCopyBusy) return;
    const members = this.data.groupMembers || [];
    if (!members.length || !this.data.canCopy) return;
    this.setData({ groupCopyBusy: true });
    api.dutyDetail({ dutyId: members[0].id }, { toast: false })
      .then((d) => {
        dutyCopy.copyDetail({
          duty: (d && d.duty) || members[0],
          peers: members,
          className: d && d.className
        });
        this.setData({ groupCopyBusy: false });
      })
      .catch((e) => {
        // M3：接口失败不再静默吞掉——留日志 + 可见提示，同时释放防连点开关
        console.error('[duty] 复制值日详情取详情失败', e && (e.errMsg || e.stack) ? (e.errMsg || e.stack) : e);
        util.toast('复制失败，请重试');
        this.setData({ groupCopyBusy: false });
      });
  },

  /* ---------------- 「已结束」（2026-10-04 需求，2026-12-11 演讲同款） ----------------
   * 本周里早于今天的日子不进主列表，收进这里；今天及以后照常显示。
   * 查看历史周时不折（pastDays / speechPastDays 为空 → 入口不渲染）。
   * 两视图共用一个弹层：按 viewMode 取各自的已结束列表做空列表守卫。 */
  onEndedOpen() {
    const hasPast = this.data.viewMode === 'speech'
      ? (this.data.speechPastDays || []).length
      : (this.data.pastDays || []).length;
    if (!hasPast) return;
    this.setData({ endedSheetShow: true });
  },
  onEndedClose() { this.setData({ endedSheetShow: false }); },
  /** 合并行成员列表里点某人 → 关掉成员列表，开该人的 duty-sheet */
  onGroupPick(e) {
    const dutyId = Number(e.currentTarget.dataset.id);
    if (!dutyId) return;
    this.setData({ groupShow: false, sheetShow: true, sheetDutyId: dutyId });
  },
  onSheetClose() { this.setData({ sheetShow: false }); },
  onSheetChanged() { this._invalidateManual(); this.load(true); },

  /**
   * 值日表被改动 → 作废「手动排班页」的缓存。
   * 本页自己的缓存不用管：紧接着的 `load()` 会用服务端最新数据覆盖它。
   * 调用点选在**写操作发起前**（乐观作废）：即使中途失败，也只是让下一个页面少一次缓存命中，
   * 比「写成了但另一个页面还拿旧名单」安全。
   */
  _invalidateManual() { mem.clear(mem.keys.manual(this.data.week)); },

  /* ---------------- 写操作的重入保护（busy 看门狗） ----------------
   * 四个写入口（生成 / 发布 / 撤回 / 清空）共用。原先各自 `if (busy) return;`
   * 是「静默失败」的温床：busy 一旦卡住，所有按钮就永久失效且毫无提示。
   * 这里是唯一入口，规则写一次：
   *   _busyStart()  置忙 + 上表；到点没结束就自动复位并给用户一句话
   *   _busyEnd()    手动复位（成功/失败都要调，别只在成功分支调）
   *   _busyGate()   true = 本次点击要放弃（并已给提示）；false = 可以继续
   */
  _busyStart() {
    this._busyAt = Date.now();
    this.setData({ busy: true });
    if (this._busyTimer) clearTimeout(this._busyTimer);
    this._busyTimer = setTimeout(() => {
      this._busyTimer = null;
      if (!this.data.busy) return;
      this._busyAt = 0;
      this.setData({ busy: false });
      util.toast('操作超时，已恢复，请重试');
    }, BUSY_TIMEOUT_MS);
  },

  _busyEnd() {
    if (this._busyTimer) { clearTimeout(this._busyTimer); this._busyTimer = null; }
    this._busyAt = 0;
    if (this.data.busy) this.setData({ busy: false });
  },

  /**
   * 返回 true 表示「这次点击不往下走」。
   * 只在**确认还在跑**时拦下并提示；计时器已不在（上一次请求早结束了、只是没人复位
   * busy）或已超过上限，就直接放行 —— 宁可多跑一次也不能让按钮变哑巴。
   */
  _busyGate() {
    if (!this.data.busy) return false;
    const stale = !this._busyTimer || (Date.now() - (this._busyAt || 0) > BUSY_TIMEOUT_MS);
    if (stale) { this._busyEnd(); return false; }
    util.toast('上一个操作还在进行，请稍候');
    return true;
  },

  /* ---------------- 管理员 · 一键生成（序号轮转 / 智能） ---------------- */
  onAiOpen() {
    this._diagErr = '';
    this.setData({
      aiShow: true, aiBusy: false, aiError: '', aiDiag: null,
      aiDiagOpen: false, aiDiagBrief: '', aiDiagFailed: false,
      aiPlan: [], aiCleaningPlan: [], aiWarnings: [], aiNotes: [], aiSkipSeqs: []
    });
    // 2026-12-23 暂不开放智能排班：不再调 _checkAi()，仅刷「排班方式」摘要与游标
    this._loadSlots();
  },
  onAiClose() { this.setData({ aiShow: false }); },
  onAiInput(e) { this.setData({ aiText: e.detail.value }); },

  /* ---------------- 排班方式 · 岗位槽（2026-10-28） ----------------
   * 各班生活委员制度不同（每节课换人 / 一人包全天），原先规则写死在
   * 云函数 generate 的主循环里。这里让他们自己定义「哪几天、第几节、几个人」：
   *   period = null → 承包全天（当天所有节次共用这一批人）
   *   period = n    → 该节单独一个岗位
   * 「适用星期」一次勾选、全周共用，不用逐天重复填。
   * 保存后**只影响之后新生成的周**，已生成的周原样保留。
   */
  onSlotOpen() {
    this._syncDayChips();
    this._syncCleanSummary();
    this.setData({ slotShow: true });
    this._loadSlots();
  },
  onSlotClose() { this.setData({ slotShow: false }); },
  onCursorA(e) { this.setData({ cursorA: e.detail.value }); },
  onCursorB(e) { this.setData({ cursorB: e.detail.value }); },

  /* slotDays → chips 渲染态。
   * ⚠️ 必须在这里算 on：WXML 不支持 indexOf 这类方法调用，写 {{slotDays.indexOf(..)}} 会渲染成永远不选中。 */
  _syncDayChips() {
    const days = this.data.slotDays || [];
    this.setData({
      slotDayChips: (this.data.weekdayTexts || []).map((t, i) => ({
        wd: i + 1,
        text: t,
        on: days.indexOf(i + 1) >= 0
      }))
    });
  },

  /* ---------------- 18:10 打扫主教室（2026-10-28） ----------------
   * 独立于大课岗位：每一天一条保洁，人数**逐天可设**。
   * 保存时后端会为缺课次的天补齐 CLEAN 课次（period=4 = 18:10 下课），
   * 所以生活委员不用先去后台建课表。
   */
  /** CLEAN 槽列表 → 渲染行；WXML 不支持方法调用，text / key 必须在这里算好 */
  _decorateClean(list) {
    const wk = this.data.weekdayTexts;
    return (list || []).map((s, i) => {
      const wd = Math.min(7, Math.max(1, Number(s && s.weekday) || 1));
      return {
        key: 'c' + i + '_' + ((s && s.id) || 'n') + '_' + wd,
        wd,
        text: wk[wd - 1],
        needN: Math.min(10, Math.max(1, Number(s && s.needN) || 1))
      };
    }).sort((a, b) => a.wd - b.wd);
  },

  /** 把 [1,2,3,4,5] 说成「周一~周五」——连续区间合并，非连续用顿号 */
  _dayText(days) {
    const t = this.data.weekdayTexts || [];
    const arr = (days || []).slice().sort((a, b) => a - b);
    if (!arr.length) return '未选星期';
    const runs = [];
    let from = arr[0];
    let prev = arr[0];
    for (let i = 1; i < arr.length; i += 1) {
      if (arr[i] === prev + 1) { prev = arr[i]; continue; }
      runs.push([from, prev]);
      from = arr[i];
      prev = arr[i];
    }
    runs.push([from, prev]);
    return runs.map((p) => (p[0] === p[1] ? t[p[0] - 1] : (t[p[0] - 1] + '~' + t[p[1] - 1]))).join('、');
  },

  _syncCleanSummary() {
    let text = '未开启';
    const rows = this.data.cleanRows || [];
    if (this.data.cleanOn) {
      const days = rows.map((r) => r.wd);
      const n = rows.length ? Math.max.apply(null, rows.map((r) => r.needN)) : 0;
      text = this._dayText(days) + (rows.length ? (' · ' + (rows.length === 1 ? (n + ' 人') : ('最多 ' + n + ' 人'))) : '');
    }
    this.setData({ cleanSummary: text });
  },

  /* ---------------- 主教室（2026-10-28） ----------------
   * 生活委员自己填「18:10 打扫哪个教室」，落库到 class.main_room（与后台
   * 「班级设置 · 主教室」同一字段），保洁课次的名称/房间会跟着一起改。
   * ⚠️ 输入过程**不 setData 输入框的值**：中文输入法下 value 被回写会吞字，
   *    所以草稿只存 this._roomInput，失焦或保存时才提交（下方 _roomInput 优先）。
   */
  onRoomInput(e) {
    this._roomInput = String((e.detail && e.detail.value) || '');
    this._syncCleanTitle(this._roomInput);
  },

  onRoomBlur(e) {
    const v = String((e.detail && e.detail.value) || '').trim();
    this._roomInput = v;
    this.setData({ cleanRoom: v });
    this._syncCleanTitle(v);
  },

  /** 保洁标题跟着主教室走：设了 410 就是「每天 18:10 打扫410」 */
  _syncCleanTitle(v) {
    const room = String(v === undefined ? (this.data.cleanRoom || '') : (v || '')).trim();
    this.setData({ cleanTitle: '每天 18:10 ' + (room ? ('打扫' + room) : '打扫主教室') });
  },

  onCleanToggle(e) {
    const on = !!(e.detail && e.detail.value);
    /* 第一次打开：没数据就给周一到周五的默认行（最常见制度），
     * 让生活委员只改人数，不用从零点五遍「添加」。
     * 默认 2 人 = 生产库保洁课次的常态值（示例班级A 是周二大扫除 4 人、其余 2 人）。 */
    const patch = { cleanOn: on };
    if (on && !(this.data.cleanRows || []).length) {
      patch.cleanRows = this._decorateClean([1, 2, 3, 4, 5].map((wd) => ({ weekday: wd, needN: 2 })));
    }
    this.setData(patch);
    this._syncCleanSummary();
  },

  onCleanAdd() {
    const rows = (this.data.cleanRows || []).slice();
    /* 默认补到还没用过的最小星期，避免一加就撞车 */
    const used = rows.map((r) => r.wd);
    let wd = 1;
    while (wd <= 7 && used.indexOf(wd) >= 0) wd += 1;
    if (wd > 7) { util.toast('七天都已经有了'); return; }
    rows.push(this._decorateClean([{ weekday: wd, needN: 1 }])[0]);
    this.setData({ cleanRows: rows });
    this._syncCleanSummary();
  },

  onCleanWeekday(e) {
    const i = Number(e.currentTarget.dataset.idx);
    const rows = (this.data.cleanRows || []).slice();
    if (!rows[i]) return;
    const wd = Math.min(7, Math.max(1, Number(e.detail.value) + 1));
    rows[i] = Object.assign({}, rows[i], { wd, text: this.data.weekdayTexts[wd - 1] });
    /* 同一天只能有一条保洁，改重复了直接顶掉原来那条 */
    const seen = {};
    const uniq = [];
    rows.forEach((r) => {
      if (seen[r.wd]) return;
      seen[r.wd] = 1;
      uniq.push(r);
    });
    this.setData({ cleanRows: uniq.sort((a, b) => a.wd - b.wd) });
    this._syncCleanSummary();
  },

  onCleanNeed(e) {
    const ds = e.currentTarget.dataset;
    const i = Number(ds.idx);
    const d = Number(ds.d);
    const rows = (this.data.cleanRows || []).slice();
    if (!rows[i]) return;
    const next = Math.min(10, Math.max(1, (Number(rows[i].needN) || 1) + d));
    rows[i] = Object.assign({}, rows[i], { needN: next });
    this.setData({ cleanRows: rows });
    this._syncCleanSummary();
  },

  onCleanDel(e) {
    const i = Number(e.currentTarget.dataset.idx);
    const rows = (this.data.cleanRows || []).slice();
    if (!(i >= 0 && i < rows.length)) return;
    rows.splice(i, 1);
    this.setData({ cleanRows: rows });
    this._syncCleanSummary();
  },

  /** 切换某一天是否套用这套岗位 */
  onSlotDay(e) {
    const wd = Number(e.currentTarget.dataset.wd);
    if (!(wd >= 1 && wd <= 7)) return;
    const days = (this.data.slotDays || []).slice();
    const at = days.indexOf(wd);
    if (at >= 0) days.splice(at, 1);
    else { days.push(wd); days.sort((a, b) => a - b); }
    this.setData({ slotDays: days });
    this._syncDayChips();
  },

  /** 拉本班槽位 + 主教室。返回 { slots, mainRoom }，老形状（纯数组）也兼容。 */
  _loadSlots() {
    api.scheduleGetSlots({}, { toast: false })
      .then((r) => {
        const all = Array.isArray(r) ? r : ((r && r.slots) || []);
        /* 主教室（class.main_room）：老版本云函数不回这个字段 → 落到 ''，
         * 显示成「打扫主教室」，不会把已有 410 冲掉（保存时字段缺省=不改）。 */
        const room = Array.isArray(r) ? '' : String((r && r.mainRoom) || '').trim();
        /* 轮转进度游标（2026-12-23）：后端 getSlots 一并返回 cursorA/cursorB
         * （class.round_cursor_a/b），老云函数不回时回落 0（从头开始）。 */
        const cursorA = Array.isArray(r) ? 0 : Number((r && r.cursorA) || 0) || 0;
        const cursorB = Array.isArray(r) ? 0 : Number((r && r.cursorB) || 0) || 0;
        /* 🔴 CLEAN 槽必须先剥出去：它是「18:10 保洁」，period 也是 null，
         * 混进岗位列表会被当成一行「全天」岗位显示出来（且保存时会重复写一遍）。 */
        const cleanRows = (all || []).filter(s => s && s.kind === 'CLEAN');
        const list = (all || []).filter(s => !s || s.kind !== 'CLEAN');
        /* 库里是「每个星期 × 每个岗位」一行，读回来要还原成「一组岗位 + 一组星期」：
         *   星期 = 出现过的星期并集；岗位 = 按 period 去重（同 period 在多天出现是同义重复）。 */
        const days = [];
        const seen = {};
        const uniq = [];
        (list || []).forEach((s) => {
          const wd = Math.min(7, Math.max(1, Number(s && s.weekday) || 1));
          if (days.indexOf(wd) < 0) days.push(wd);
          const hasP = s && s.period !== null && s.period !== undefined;
          const k = hasP ? ('p' + Number(s.period)) : 'all';
          if (seen[k]) return;
          seen[k] = 1;
          uniq.push(s);
        });
        /* 保洁区的还原：有 CLEAN 槽 ⇒ 开关打开，逐天还原天数与人数。
         * 🔴 绝不能给「没有 CLEAN 槽」的班自动补默认行：那等于凭空把保洁打开。 */
        this.setData({
          slotList: this._decorateSlots(uniq),
          slotDays: days.length ? days.sort((a, b) => a - b) : [1, 2, 3, 4, 5],
          cleanOn: cleanRows.length > 0,
          cleanRows: this._decorateClean(cleanRows),
          cleanRoom: room,
          cursorA: String(cursorA),
          cursorB: String(cursorB)
        });
        /* 输入框的「未提交草稿」也跟着同步，否则上次打开残留的 _roomInput
         * 会在这次保存时盖掉刚从库里读到的值。 */
        this._roomInput = room;
        this._syncDayChips();
        this._syncCleanSummary();
        this._syncCleanTitle(room);
        this._syncSlotSummary(list);
      })
      .catch((e) => {
        /* 🔴 空 catch 会把 TypeError 伪装成「接口失败」，必须落日志 */
        console.error('[duty] loadSlots failed', e && e.stack ? e.stack : e);
      });
  },

  /**
   * 转成 WXML 直接能渲染的结构。
   * ⚠️ WXML 不支持方法调用，所以 periodText / periodIdx 必须在这里预算好；
   * ⚠️ wx:key 只接属性名，所以每行额外给一个 key。
   */
  _decorateSlots(list) {
    const pd = this.data.periodTexts;
    return (list || []).map((s, i) => {
      const hasP = s && s.period !== null && s.period !== undefined;
      const p = hasP ? Number(s.period) : null;
      return {
        key: 's' + i + '_' + ((s && s.id) || 'n'),
        id: Number(s && s.id) || 0,
        period: p,
        periodIdx: p === null ? 0 : Math.min(pd.length - 1, p),
        periodText: p === null ? '全天' : ('第' + p + '节'),
        needN: Math.min(10, Math.max(1, Number(s && s.needN) || 1))
      };
    });
  },

  /** 入口那行的摘要文案：未设置 / 一人包全天 · N 天 / 每节课不同人 · N 天 */
  _syncSlotSummary(list) {
    const rows = list || [];
    const days = [];
    const periods = [];
    rows.forEach((s) => {
      const wd = Math.min(7, Math.max(1, Number(s && s.weekday) || 1));
      if (days.indexOf(wd) < 0) days.push(wd);
      const k = (s && s.period !== null && s.period !== undefined) ? ('p' + Number(s.period)) : 'all';
      if (periods.indexOf(k) < 0) periods.push(k);
    });
    let text = '未设置';
    if (rows.length) {
      const allDay = periods.every(k => k === 'all');
      const allPeriod = periods.every(k => k !== 'all');
      const kind = allDay ? '一人包全天' : (allPeriod ? '每节课不同人' : '自定义');
      text = kind + ' · ' + periods.length + ' 个岗位 / ' + days.length + ' 天';
    }
    this.setData({ slotSummary: text });
  },

  onSlotAdd() {
    const list = this.data.slotList.slice();
    list.push(this._decorateSlots([{ period: null, needN: 1 }])[0]);
    this.setData({ slotList: list });
  },

  onSlotDel(e) {
    const i = Number(e.currentTarget.dataset.idx);
    const list = this.data.slotList.slice();
    if (!(i >= 0 && i < list.length)) return;
    list.splice(i, 1);
    this.setData({ slotList: list });
  },

  onSlotPeriod(e) {
    const i = Number(e.currentTarget.dataset.idx);
    const idx = Number(e.detail.value);
    const list = this.data.slotList.slice();
    const period = idx === 0 ? null : idx;
    list[i] = Object.assign({}, list[i], {
      period,
      periodIdx: idx,
      periodText: this.data.periodTexts[idx]
    });
    this.setData({ slotList: list });
  },

  onSlotNeed(e) {
    const ds = e.currentTarget.dataset;
    const i = Number(ds.idx);
    const d = Number(ds.d);
    const list = this.data.slotList.slice();
    if (!list[i]) return;
    const next = Math.min(10, Math.max(1, (Number(list[i].needN) || 1) + d));
    list[i] = Object.assign({}, list[i], { needN: next });
    this.setData({ slotList: list });
  },

  onSlotSave() {
    if (this.data.slotBusy) return;
    if (util.isDemo()) { util.toast(util.readonlyHint()); return; }
    const a = String(this.data.cursorA || '').trim();
    const b = String(this.data.cursorB || '').trim();
    if (!/^\d+$/.test(a) || !/^\d+$/.test(b)) { util.toast('两组已排到号都要填非负整数'); return; }
    const list = this.data.slotList || [];
    const days = this.data.slotDays || [];
    /* 有岗位但一天都没勾 ⇒ 保存后等于「全周不排」，几乎一定是误操作，先拦住 */
    if (list.length && !days.length) {
      util.toast('请至少勾选一天');
      return;
    }
    /* 整体覆盖语义：整份提交，后端事务内先删后插。
     * 展开 = 勾中的每个星期 × 每个岗位 → 一行 duty_slot。
     * 例：勾周一~周五 + 建「第1节2人 / 第2节2人」= 存 10 行，用户只填一次。
     * fixedSeq 暂不在 UI 暴露（后端已支持），先按 null 参与轮转。 */
    const slots = [];
    days.forEach((wd) => {
      list.forEach((s) => {
        slots.push({
          weekday: wd,
          period: s.period,
          needN: s.needN,
          fixedSeq: null,
          kind: 'NORMAL'
        });
      });
    });
    /* 18:10 打扫主教室：逐天一行 CLEAN 槽（period 留空 = 不限节次，
     * 保洁课次固定在 18:10 那一条）。后端会顺带补齐缺失的保洁课次。
     * 列表里没有的天 → 保洁不排人（后端按「配过 CLEAN 槽即由槽位定义」处理）。 */
    if (this.data.cleanOn) {
      const cr = this.data.cleanRows || [];
      if (!cr.length) {
        util.toast('请至少添加一个打扫日');
        return;
      }
      cr.forEach((r) => {
        slots.push({
          weekday: r.wd,
          period: null,
          needN: Math.min(10, Math.max(1, Number(r.needN) || 1)),
          fixedSeq: null,
          kind: 'CLEAN'
        });
      });
    }
    this.setData({ slotBusy: true });
    /* 主教室跟着同一份提交走（'' = 清空，后端只在字段出现时才改）。
     * ⚠️ 草稿优先：用户打完字直接点保存时 bindblur 可能还没跑，
     *    所以 _roomInput 有值就以它为准。 */
    const room = String(this._roomInput === undefined
      ? (this.data.cleanRoom || '') : (this._roomInput || '')).trim();
    api.scheduleSetSlots({ slots, mainRoom: room, cursorA: Number(a), cursorB: Number(b) }, { loading: '保存中' })
      .then((r) => {
        const saved = Array.isArray(r) ? r : ((r && r.slots) || []);
        const savedRoom = Array.isArray(r) ? room : String((r && r.mainRoom) || '').trim();
        const savedA = Array.isArray(r) ? Number(a) : Number((r && r.cursorA) || 0) || 0;
        const savedB = Array.isArray(r) ? Number(b) : Number((r && r.cursorB) || 0) || 0;
        this._roomInput = savedRoom;
        this.setData({ slotBusy: false, slotShow: false, cleanRoom: savedRoom, cursorA: String(savedA), cursorB: String(savedB) });
        this._syncCleanTitle(savedRoom);
        /* 摘要只统计大课岗位：CLEAN 槽没有 period，混进来会被数成「全天岗位」 */
        this._syncSlotSummary((saved || []).filter(s => !s || s.kind !== 'CLEAN'));
        util.toast('已保存，下次生成生效');
      })
      .catch((e) => {
        this.setData({ slotBusy: false });
        util.toast(this._errText(e));
      });
  },

  /** 真正探测一次「出口有没有配密钥」，避免只在代理模式下盲目显示可用 */
  _checkAi() {
    if (util.isDemo()) { this.setData({ aiHasKey: true }); return; }
    api.scheduleAiCheck({}, { toast: false })
      .then((r) => {
        /* 🔴 只取「有没有密钥 / 什么模型」，**不要**把 r 塞进 aiDiag ——
         * 那会让诊断面板在打开弹层时自动展开（用户 2026-10-28 打回：
         * 「这个折叠起来默认不展示」）。诊断信息只在点「自检」时才给。 */
        this.setData({
          aiHasKey: !!(r && r.hasKey),
          aiModel: (r && r.model) || this.data.aiModel
        });
      })
      .catch((e) => {
        // 空 catch 会把 TypeError 伪装成「接口失败」，这里必须留痕
        console.error('[duty._checkAi]', (e && e.stack) || e);
      });
  },

  _briefDiag(d) { return aiDiag.brief(d, ''); },

  onAiDiag() {
    if (this.data.aiBusy) return;
    this._diagErr = '';
    this.setData({ aiBusy: true, aiError: '', aiDiag: null, aiDiagOpen: false, aiDiagBrief: '', aiDiagFailed: false });
    if (util.isDemo()) {
      this.setData({ aiBusy: false, aiDiag: { ok: true }, aiDiagOpen: false, aiDiagBrief: '自检成功', aiDiagFailed: false });
      return;
    }
    api.scheduleAiCheck({ probe: true }, { toast: false, loading: '自检中' })
      .then((r) => this.setData({
        aiBusy: false, aiDiag: r || null, aiDiagOpen: false,
        aiDiagBrief: this._briefDiag(r), aiDiagFailed: aiDiag.failed(r, '')
      }))
      .catch((e) => {
        this._diagErr = this._errText(e);
        this.setData({
          aiBusy: false, aiError: '', aiDiag: null,
          aiDiagBrief: aiDiag.brief(null, this._diagErr), aiDiagFailed: true
        });
      });
  },

  onAiDiagToggle() {
    if (!this.data.aiDiagFailed) return;
    this.setData({ aiDiagOpen: !this.data.aiDiagOpen });
  },

  onAiCopyDiag() {
    const d = this.data.aiDiag || {}, e = this.data.aiError || this._diagErr || '';
    if (!aiDiag.failed(d, e)) { util.toast('自检成功，无需诊断码'); return; }
    const s = aiDiag.encode(aiDiag.payload(d, e, 'duty', '/pages/duty/index'));
    wx.setClipboardData({ data: s, success: () => util.toast('已复制诊断码'), fail: () => util.toast('复制失败，请重试') });
  },

  _errText(e) {
    const code = e && (e.errCode !== undefined ? e.errCode : e.code);
    const msg = (e && (e.errMsg || e.message)) || '未知错误';
    return textClean.clean((code !== undefined && code !== null ? '[' + code + '] ' : '') + msg);
  },

  onAiRun() {
    if (this.data.aiBusy) return;
    this.setData({ aiBusy: true, aiError: '', aiPlan: [], aiCleaningPlan: [], aiWarnings: [], aiNotes: '' });
    if (util.isDemo()) {
      const fixed = demoFixed.dutyPlan();
      this.setData({
        aiBusy: false, aiError: '', aiPlan: fixed.plan, aiCleaningPlan: fixed.cleaningPlan,
        aiWarnings: fixed.warnings, aiNotes: fixed.notes, aiSkipSeqs: fixed.skipSeqs, aiModel: ''
      });
      return;
    }
    api.scheduleAiPlan({
      week: this.data.week,
      text: this.data.aiText
    }, { loading: '智能生成中' })
      .then((r) => {
        const plan = ((r && r.plan) || []).map(p => Object.assign({}, p, {
          namesText: (p.names || []).join('、') || '未排'
        }));
        // 保洁不在 aiPlan 里（模型看不到它），后端单独回传一份「应用后会补的保洁」
        const cleaning = ((r && r.cleaningPlan) || []).map(p => Object.assign({}, p, {
          namesText: (p.names || []).join('、') || '未排',
          whenText: util.whenText('CLEAN', p.period),
          course: p.course || '打扫410'
        }));
        this.setData({
          aiBusy: false,
          aiError: '',
          aiPlan: plan,
          aiCleaningPlan: cleaning,
          aiWarnings: textClean.cleanList((r && r.warnings) || []),
          aiNotes: textClean.clean((r && r.notes) || ''),
          aiSkipSeqs: (r && r.skipSeqs) || [],
          aiModel: (r && r.model) || this.data.aiModel
        });
        if (!plan.length) util.toast('没有给出可用的排班，请换个说法');
      })
      // 关键：不要吞掉错误。以前这里什么都不显示，用户只看到弹层没反应，
      // 完全无从下手排查。现在把云函数回的真实文案留在弹层里，可复制。
      .catch((e) => this.setData({ aiBusy: false, aiError: this._errText(e) }));
  },

  onAiApply() {
    if (this.data.aiBusy || !this.data.aiPlan.length) return;
    if (util.isDemo()) { util.toast(util.readonlyHint()); return; }
    this.setData({ aiBusy: true, aiError: '' });
    this._invalidateManual();
    api.scheduleAiApply({
      week: this.data.week,
      // 把原始指令文本一并带上：服务端据此重新解析「X号替换Y号」替班，保证落库与预览一致
      text: this.data.aiText,
      plan: this.data.aiPlan.map(p => ({ sessionId: p.sessionId, memberSeqs: p.memberSeqs })),
      // 「保持原样」的课次必须显式告诉服务端，否则会被当成空计划重排
      unchanged: this.data.aiPlan.filter(p => p.kept).map(p => p.sessionId),
      skipSeqs: this.data.aiSkipSeqs
    }, { loading: '写入中' })
      .then((r) => {
        this.setData({ aiBusy: false, aiShow: false, aiPlan: [] });
        let msg = '已按方案排 ' + ((r && r.created) || 0) + ' 条值日';
        if (r && r.warnings && r.warnings.length) msg += '（有 ' + r.warnings.length + ' 条提醒）';
        if (r && r.resetPublish) msg += '；本周已退回待发布，请重新发布';
        util.toast(msg);
        this.load(true);
      })
      .catch((e) => this.setData({ aiBusy: false, aiError: this._errText(e) }));
  },

  onAiDiscard() { this.setData({ aiPlan: [], aiCleaningPlan: [], aiWarnings: [], aiNotes: '', aiSkipSeqs: [], aiError: '' }); },

  /** 不用智能方案：直接按序号轮转生成（原有逻辑） */
  onGenerate() {
    if (this._busyGate()) return;
    if (util.isDemo()) { util.toast(util.readonlyHint()); return; }
    /*
     * 用 confirmStrict 而不是 confirm：后者把「取消」和「弹窗没弹出来」都压成 false，
     * 调用方一句 `if (!ok) return;` 就变成「点了没反应」。这里对 fail 必须给一句话。
     */
    util.confirmStrict('按「序号轮转」生成本周值日：接上次排到的地方继续，排满 56 号后自动从 1 号重来；已手动调整的保留不动', '按序号轮转生成')
      .then((act) => {
        if (act === 'fail') { util.toast('确认弹窗没打开，请退出重进本页再试'); return; }
        if (act !== 'confirm') return;
        this._busyStart();
        this._invalidateManual();
        api.scheduleGenerate({ week: this.data.week }, { loading: '生成中' })
          .then((r) => {
            this._busyEnd();
            this.setData({ aiShow: false });
            let msg = '已生成 ' + ((r && r.created) || 0) + ' 条值日';
            if (r && r.holidaySkipped) msg += '，跳过 ' + r.holidaySkipped + ' 节放假课';
            /*
             * `roundReset` 在后端把**两种情形**合成了一个标志，所以文案必须对两者都成立，
             * 绝不能说成「从 1 号重新开始」——
             *   ① 生成开始时全班 56 人本轮都已排满 → 服务端清零标记，本轮从头开；
             *   ② 本周名额多于「本轮还没排的人」（第 4 周就是这样：只剩 49~56 八个人，
             *      却要排 16 个名额）→ 排完 49~56 后**接着序号**进入下一轮（01~08）。
             * 两句的共同事实只有一条：本轮 56 人已经走完一遍，之后是顺着序号继续，不是重头来。
             * （2026-09-26 用户明确要求「接着上一周继续生成，而不是从 1 号重新生成」，
             *   旧文案「本轮已排满，已从 1 号重新开始」正好把情形②说反了。）
             */
            if (r && r.roundReset) msg += '；本轮 56 人已轮完，接着序号继续往下排';
            if (r && r.resetPublish) msg += '；本周已退回待发布，请重新发布';
            util.toast(msg);
            this.load(true);
          })
          // 不能吞错误：只复位 busy、什么都不说的话，用户视角仍然是「点了没反应」
          .catch((e) => { this._busyEnd(); util.toast(this._errText(e)); });
      });
  },

  onPublish() {
    if (this._busyGate()) return;
    this._busyStart();
    this._invalidateManual();
    api.schedulePublish({ week: this.data.week }, { loading: '发布中' })
      .then(() => {
        this._busyEnd();
        util.toast('本周值日已发布');
        this.load(true);
      })
      .catch((e) => { this._busyEnd(); util.toast(this._errText(e)); });
  },

  onUnpublish() { this.onDanger({ currentTarget: { dataset: { act: 'unpublishDuty' } } }); },

  /** 清空本周：删除全部值日（含手动）并重置轮转计数，走站内 dialog 二次确认 */
  onClear() { this.onDanger({ currentTarget: { dataset: { act: 'clearDuty' } } }); },

  /* ---------------- 合并行成员弹层（1.0.4.4 #27，替代原「导出」） ---------------- */

  onReload() { this.load(true); },
  noop() {}
});
