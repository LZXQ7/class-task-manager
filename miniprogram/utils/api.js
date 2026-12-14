/**
 * 业务 API 汇总（与 cloudfunctions/* 的 action 一一对应）
 */
const req = require('./request');

const C = (name, action) => (payload, opt) => req.call(name, action, payload, opt);

module.exports = {
  /* ---------- auth ---------- */
  login: () => req.call('auth', 'login', {}, { toast: false }),
  checkToken: C('auth', 'checkToken'),
  bind: C('auth', 'bind'),
  /** 教职工一次性绑定码绑定（2026-09-26）：不校验学号、不查名单，码即凭证 */
  bindStaff: C('auth', 'bindStaff'),
  /** 审核体验入口（2026-10-11 · v1.0.6.3）：微信审核「登录受限」用的旁路 ——
   *  凭审核口令一键绑定到 99 段测试超管，跳过「口令→选人→学号后 4 位」三步。
   *  口令由超管填进 mp 后台「审核备注」；入口是否显示由 login 下发的布尔位决定。 */
  reviewDemo: C('auth', 'reviewDemo'),
  unbind: C('auth', 'unbind'),
  updateAvatar: C('auth', 'updateAvatar'),
  switchAccount: C('auth', 'switchAccount'),
  switchDemo: C('auth', 'switchDemo'),
  setBindOpen: C('auth', 'setBindOpen'),
  resolveScene: C('auth', 'resolveScene'),

  /* ---------- stat（2026-10-16）：使用埋点上报 ---------- */
  track: C('stat', 'track'),

  /* ---------- member ---------- */
  memberList: C('member', 'list'),
  memberStats: C('member', 'stats'),
  /**
   * 切换测试账号的**专用**名单（仅真实超管；2026-10-08 铁律配套）。
   * ⚠️ 不要用 memberList({public:'manage'}) 顶替 —— 人员列表一律不显示测试账号（含超管），
   *    那个接口现在**故意**返回不到测试账号，两者是目的相反的两类列表。
   */
  testAccountList: C('member', 'testAccountList'),
  importCsv: C('member', 'importCsv'),
  importExcel: C('member', 'importExcel'),
  importBatches: C('member', 'importBatches'),
  revertImport: C('member', 'revertImport'),
  addMember: C('member', 'addMember'),
  /** 添加教职工（v0.7.16 起仅超管）：建 X 组全局账号（class_id=0）+ 返回一次性绑定码（明文只此一次）；classIds 可选=建号同时绑班 */
  addStaff: C('member', 'addStaff'),
  /** 生成 / 重发教职工绑定码（超管；仅未绑定的 X 组账号） */
  staffCode: C('member', 'staffCode'),
  /** 教职工列表（超管）：全局账号 + 每人绑定的 classIds，只回码状态不回码本身 */
  staffList: C('member', 'staffList'),
  /** 覆写教职工班级绑定（超管）：classIds 全量替换 staff_class 映射 */
  staffBindClasses: C('member', 'staffBindClasses'),
  /** 解除教职工微信绑定（超管）：清 openid 与绑定码，账号与班级绑定保留 */
  staffUnbind: C('member', 'staffUnbind'),
  /** 删除教职工账号（超管）：需先解除微信绑定；级联清 staff_class，备注保留 */
  staffDelete: C('member', 'staffDelete'),
  removeMember: C('member', 'removeMember'),
  updateGroup: C('member', 'updateGroup'),
  setMemberStatus: C('member', 'setStatus'),
  /** 仅改 role（超管专属）——v0.7.9 起前端不再有独立入口，保留作后端兜底/脚本用；
   *  日常「设为班委」走下面的 setMemberPosition（同时写 role + position） */
  setMemberRole: C('member', 'setRole'),
  /** 设置 / 取消班委（超管 + 辅导员）：position 为空串 = 取消班委 */
  setMemberPosition: C('member', 'setPosition'),
  unbindMember: C('member', 'unbind'),
  /** 成员备注（v0.7.16，仅教职工 + 超管可见）：辅导员的学生信息 / 家庭情况管理记录 */
  noteList: C('member', 'noteList'),
  noteSave: C('member', 'noteSave'),
  noteDelete: C('member', 'noteDelete'),
  /** 主页关注的学生（v0.7.17 需求⑥，仅教职工 + 超管）：pinList 取列表 / pinToggle 关注或取消 */
  pinList: C('member', 'pinList'),
  pinToggle: C('member', 'pinToggle'),

  /* ---------- course ---------- */
  courseListWeek: C('course', 'listWeek'),
  /** 全班全部课次（不过滤周次）——用于把课表真源同步到本地，见 data/timetable.replaceSessions */
  courseAllSessions: C('course', 'allSessions'),
  courseUpsert: C('course', 'upsert'),
  courseDelete: C('course', 'delete'),
  courseCopyFrom: C('course', 'copyFrom'),

  /* ---------- 青果课表导入（需求 D-2） ---------- */
  importTimetable: C('course', 'importTimetable'),
  applyTimetable: C('course', 'applyTimetable'),
  getApplyList: C('course', 'getApplyList'),
  downloadApply: C('course', 'downloadApply'),
  handleApply: C('course', 'handleApply'),

  /* ---------- 个人课表（2026-10-06）：人人可编辑自己的课表，仅自己可见 ---------- */
  myTimetableList: C('course', 'myList'),
  myTimetableSave: C('course', 'mySave'),
  myTimetableDelete: C('course', 'myDelete'),
  myTimetableClear: C('course', 'myClear'),
  /** 选文件导入（青果 .xlsx）→ 我的课表；commit=false 只预览 */
  myTimetableImport: C('course', 'myImport'),
  /** 【班委】把我的课表发布到全班（覆盖式，后端会回滚值日标记） */
  myTimetablePublish: C('course', 'publishToClass'),
  /** 【一键同步】把本班课表整份拷成我的课表（覆盖式，人人可用） */
  myTimetableSync: C('course', 'syncFromClass'),

  /* ---------- 个人选修课（2026-10-15）：人人可加，最多 2 门，仅自己可见/可编辑 ---------- */
  electiveList: C('course', 'electiveList'),
  electiveSave: C('course', 'electiveSave'),
  electiveDelete: C('course', 'electiveDelete'),

  /* ---------- 校历：节假日 / 调休 / 调课 ---------- */
  calendarList: C('course', 'calendar'),
  saveHoliday: C('course', 'saveHoliday'),
  removeHoliday: C('course', 'removeHoliday'),
  saveShift: C('course', 'saveShift'),
  removeShift: C('course', 'removeShift'),

  /* ---------- 临时调课（按周生效的课次例外） ---------- */
  shiftList: C('course', 'shiftList'),
  shiftSet: C('course', 'shiftSet'),
  shiftRemove: C('course', 'shiftRemove'),

  /* ---------- 批量课程调课 / 新建课次（改课表本身，非按周例外） ---------- */
  sessionBatchMove: C('course', 'sessionBatchMove'),
  sessionAppend: C('course', 'sessionAppend'),
  sessionAppendRemove: C('course', 'sessionAppendRemove'),

  /* ---------- schedule ---------- */
  scheduleListWeek: C('schedule', 'listWeek'),
  scheduleManualBoard: C('schedule', 'manualBoard'),
  scheduleGenerate: C('schedule', 'generate'),
  scheduleReassign: C('schedule', 'reassign'),
  scheduleReassignUndo: C('schedule', 'reassignUndo'),
  scheduleSwap: C('schedule', 'dutySwap'),
  scheduleAddManual: C('schedule', 'addManual'),
  scheduleRemove: C('schedule', 'remove'),
  scheduleClear: C('schedule', 'clear'),
  schedulePublish: C('schedule', 'publish'),
  scheduleUnpublish: C('schedule', 'unpublish'),
  scheduleGetRules: C('schedule', 'getRules'),
  scheduleSetRules: C('schedule', 'setRules'),
  /** 排班岗位槽（2026-10-28）：生活委员自定义「哪天 / 第几节 / 几个人 / 固定谁」。
   *  权限与 setRules 同域（超管 | 本班生活委员）；整体覆盖语义，一次提交全部岗位。 */
  scheduleGetSlots: C('schedule', 'getSlots'),
  scheduleSetSlots: C('schedule', 'setSlots'),

  /* ---------- 课前演讲排班（2026-11-16，独立游标/发布态） ---------- */
  speechList: C('schedule', 'speechList'),
  speechBoard: C('schedule', 'speechBoard'),
  speechGenerate: C('schedule', 'speechGenerate'),
  speechReassign: C('schedule', 'speechReassign'),
  speechSwap: C('schedule', 'speechSwap'),
  speechAdd: C('schedule', 'speechAdd'),
  speechRemove: C('schedule', 'speechRemove'),
  speechClear: C('schedule', 'speechClear'),
  speechPublish: C('schedule', 'speechPublish'),
  speechSetSettings: C('schedule', 'speechSetSettings'),
  speechSetSlotRules: C('schedule', 'speechSetSlotRules'),
  speechAiParse: C('schedule', 'speechAiParse'),
  speechAiApply: C('schedule', 'speechAiApply'),
  /** 调课后 5 秒提醒条 / 通知动作：一次性按当前游标重排值日或演讲 */
  scheduleResync: C('schedule', 'resyncAfterShift'),

  /* ---------- 一键生成 · AI（DeepSeek） ---------- */
  scheduleAiPrompt: C('schedule', 'aiPrompt'),
  scheduleAiPlan: C('schedule', 'aiPlan'),
  scheduleAiApply: C('schedule', 'aiApply'),
  scheduleAiCheck: C('schedule', 'aiCheck'),

  /* ---------- AI 智能调课（只算不写库，落库走 shiftSet） ---------- */
  aiShiftPrompt: C('schedule', 'aiShiftPrompt'),
  aiShiftPlan: C('schedule', 'aiShiftPlan'),

  /* ---------- AI 设置（需求 D：自带密钥，跟随本人） ---------- */
  aiSettingGet: C('schedule', 'aiSettingGet'),
  aiSettingSave: C('schedule', 'aiSettingSave'),
  aiSettingTest: C('schedule', 'aiSettingTest'),
  aiSettingClear: C('schedule', 'aiSettingClear'),
  /** 列出可用模型（输入密钥后点「获取」，走 ai-proxy 的 /models） */
  aiSettingModels: C('schedule', 'aiSettingModels'),

  /* ---------- duty ---------- */
  dutyToday: C('duty', 'today'),
  dutyMyStats: C('duty', 'myStats'),
  dutyDetail: C('duty', 'detail'),
  dutyMyList: C('duty', 'myList'),
  noticeAudio: C('duty', 'noticeAudio'),

  /* ---------- adjust ---------- */
  swapCandidates: C('adjust', 'swapCandidates'),
  applySwap: C('adjust', 'applySwap'),
  applyLeave: C('adjust', 'applyLeave'),
  adjustListMine: C('adjust', 'listMine'),
  adjustPending: C('adjust', 'pendingList'),
  adjustConfirm: C('adjust', 'confirm'),
  adjustCancel: C('adjust', 'cancel'),
  /* 1.0.5 需求④：班委「请假登记」（成员与分组页） */
  leaveBoard: C('adjust', 'leaveBoard'),
  leaveSummary: C('adjust', 'leaveSummary'),
  leaveAdd: C('adjust', 'addLeave'),
  leaveCancel: C('adjust', 'cancelLeave'),
  /* 1.0.6 请假 v2：历史记录 + 假条图片（上传只提交已直传的 fileID） */
  leaveHistory: C('adjust', 'leaveHistory'),
  /** 2026-12-02：班委/超管在历史 tab 编辑某条请假的日期/时段/事由 */
  leaveHistEdit: C('adjust', 'leaveHistEdit'),
  leaveImageSet: C('adjust', 'leaveImageSet'),
  /* 2026-10-09：删除**已撤销**的请假记录（物理删除、不可恢复；仅超管 + 班委）。
   * ⚠️ 后端 leaveDelete 会连带删掉云存储里的假条文件。 */
  leaveDelete: C('adjust', 'leaveDelete'),
  /* 2026-11-01 请假 v3：成员自申请 + 审批流（与班委代登记 addLeave 分流）
   * - leaveApply：本人提交 PENDING 请假申请（附假条 fileID），后端通知审批人
   * - leaveApprove：审批人通过/驳回（only 班长/副班长/超管），通过后标记 duty LEAVE
   * - leaveMyList：本人全部申请（含 PENDING/APPROVED/REJECTED）列表
   * - leavePendingList：审批人待批队列（超管全班级 / 班长副班长本班）
   * - leaveMyCancel：本人撤回尚未审批的 PENDING（逻辑删除，不可恢复） */
  leaveApply: C('adjust', 'leaveApply'),
  leaveApprove: C('adjust', 'leaveApprove'),
  leaveMyList: C('adjust', 'leaveMyList'),
  leavePendingList: C('adjust', 'leavePendingList'),
  /* 2026-12-07 方案3：审批人已处理回看（只读，超管跨班 / 非超管本班，最近 50 条） */
  leaveReviewedList: C('adjust', 'leaveReviewedList'),
  leaveMyCancel: C('adjust', 'leaveMyCancel'),
  /* 2026-12-02：本人侧滑删除自己的申请（PENDING/REJECTED/CANCELLED；APPROVED 后端拒）。
   * ⚠️ 物理删除且连带删假条图，前端须二次确认，与 leaveDelete（班委用）是两条线。 */
  leaveMyDelete: C('adjust', 'leaveMyDelete'),
  /* 2026-12-01 方案3：区间内「已发布值日/课前演讲」冲突软预警（只读，不阻断提交） */
  leaveScheduleConflicts: C('adjust', 'leaveScheduleConflicts'),

  /* ---------- 课堂考勤（2026-12-03）：按课次+上课日点名，请假不落本表 ----------
   * attendanceList → { date, sessionId, list:[{memberId,status,lateMinutes}] }
   * attendanceSave → { saved, date, sessionId }（按 (班,课次,日期,成员) upsert 覆盖） */
  attendanceList: C('adjust', 'attendanceList'),
  attendanceSave: C('adjust', 'attendanceSave'),
  /** 历史考勤（只读）：list = 按课次×日期的汇总，detail = 成员级明细 */
  attendanceHistory: C('adjust', 'attendanceHistory'),
  attendanceHistoryDetail: C('adjust', 'attendanceHistoryDetail'),
  /** 2026-12-04 方案二：历史考勤「按成员」只读聚合 + 成员异常课次明细 */
  attendanceMemberStats: C('adjust', 'attendanceMemberStats'),
  attendanceMemberDetail: C('adjust', 'attendanceMemberDetail'),

  /* ---------- 倒数日（2026-11-03）：个人自定义倒数事件 ----------
   * 🔴 这三条**只操作自己的数据**：后端每条 SQL 都带 `member_id = me.id`，
   *    没有任何「看别人 / 看全班倒数日」的入口。前端藏按钮不算隔离，后端才是。
   *    · countdownList   → { list:[{id,name,date,days}] }（days 由后端按北京日期算）
   *    · countdownAdd    → { id, existed }（同人同名同日期幂等，连点不会重复）
   *    · countdownDelete → { deleted }（越权删别人的返回 40003） */
  countdownList: C('adjust', 'countdownList'),
  countdownAdd: C('adjust', 'countdownAdd'),
  countdownUpdate: C('adjust', 'countdownUpdate'),
  countdownDelete: C('adjust', 'countdownDelete'),

  /* ---------- media（仅语音通知相关；值日照片凭证已下线） ---------- */
  attachList: C('media', 'attachList'),
  markNoticeRead: C('media', 'markNoticeRead'),
  publishNotice: C('media', 'publishNotice'),

  /* ---------- 班级通知（文字 + 在线文档链接 + 可选确认收到） ---------- */
  msgPublish: C('media', 'msgPublish'),
  msgList: C('media', 'msgList'),
  /** P1-3：首页角标专用轻量接口（只回未读数 + 待弹窗，旧云端 41001 时回退 msgList） */
  msgBadge: C('media', 'msgBadge'),
  msgRead: C('media', 'msgRead'),
  /** 回执未读/已读明细（只读；接口未部署时前端静默降级） */
  msgAckDetail: C('media', 'msgAckDetail'),
  /** 标记「发布通知」附带的一次性弹窗已看过（v1.0.5，写 notice_popup_seen） */
  msgPopupSeen: C('media', 'msgPopupSeen'),
  msgDelete: C('media', 'msgDelete'),
  /* 回收站（v0.7.13 需求②）：软删除的是 notice_msg_delete 一行 → 列出 / 恢复；
     v0.7.16 需求⑤：清空 = 删我自己全部软删行（彻底移除，不可再恢复） */
  msgRecycleList: C('media', 'msgRecycleList'),
  msgRestore: C('media', 'msgRestore'),
  /* ---------- 更新公告（v0.7.25）：超管发、全员主页弹一次 ---------- */
  appNoticePublish: C('media', 'appNoticePublish'),
  appNoticeLatest: C('media', 'appNoticeLatest'),
  appNoticeSeen: C('media', 'appNoticeSeen'),
  msgRecycleClear: C('media', 'msgRecycleClear'),

  /* ---------- 测试提醒（向本人发一条值日提醒模板消息，验证订阅链路） ---------- */
  testRemind: C('media', 'testRemind'),
  clearNotices: C('media', 'clearNotices'),

  /* ---------- 重新授权微信提醒后清掉「额度耗尽」标记（v0.7.15，只写自己的行） ---------- */
  remindReopen: C('member', 'remindReopen'),

  /* ---------- 在线文档标题检测（走 ai-proxy 的公网出口，ai-proxy 是唯一能出公网的函数） ---------- */
  linkTitle: C('ai-proxy', 'title'),

  /* ---------- poster ----------
   * 「邀请同学」海报页已删除（2026-09-29），getInviteCode 一并移除；
   * getQrcode 仍被「查看班级」页的入班码弹层使用（classes/index.js），必须保留。 */
  getQrcode: C('poster', 'getQrcode'),

  /* ---------- export ---------- */
  weekCsv: C('export', 'weekCsv'),

  /* ---------- class（多班级 §43） ---------- */
  classList: C('class', 'list'),
  classDetail: C('class', 'detail'),
  classCreate: C('class', 'create'),
  classUpdate: C('class', 'update'),
  classSetActive: C('class', 'setActive'),
  classRandomToken: C('class', 'randomToken'),
  classDelete: C('class', 'delete'),

  /* ---------- 班费 / 团费（2026-10-14；view-only 放开 + 追加图 2026-10-15） ---------- */
  feeSummary: C('fee', 'getSummary'),
  feeSetTotal: C('fee', 'setTotal'),
  feeAddExpense: C('fee', 'addExpense'),
  feeDeleteRecord: C('fee', 'deleteRecord'),
  /** 编辑已有记录（2026-12-03 方案二）：只改金额/备注，不重发通知、不动原凭证图 */
  feeUpdateRecord: C('fee', 'updateRecord'),
  /** 给已有记录补图（管理人；当前 <9 张时才能补；班费/团费都支持） */
  feeAppendImages: C('fee', 'feeAppendImages'),

  /** 前端远程配置下发（2026-10-26）：公开读 app_config 全表 → {k:v}，超管改库即生效、免审 */
  configGet: C('config', 'get'),

  /** Stage 4C：12 合 1 核心热单体首屏聚合（单鉴权并发返回 login/dutyToday/msgBadge/remoteConfig/appNotice） */
  bootstrap: C('core', 'bootstrap')
};
