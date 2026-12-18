/**
 * 鉴权中间件（开发文档 8.1 / 铁律 2 / 第 9 章）
 * - 取 getWXContext() 校验 openid / APPID
 * - 解析 member.openid 得 session，按 action 声明校验角色
 */
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const { getPool } = require('./db');
const { BizError } = require('./resp');
const week = require('./week');   // P1-4：复用 week.memo 做 60s 元数据热缓存
/* 能力权限唯一真源（2026-12-07）：本文件继续提供**基础谓词**，
 * 「哪个能力由哪些谓词组成」只在 perms-registry.js 声明一处（M1）。 */
const permsRegistry = require('./perms-registry');
const { hasFeePerm } = require('./fee-perms');

const ADMIN_ROLES = ['ADMIN', 'MONITOR'];
/* Stage 4C：进程内不可序列化标记，供 core.bootstrap 单次鉴权后向子模块安全透传 ctx；
 * 外部 JSON 请求无法携带 Symbol，杜绝伪造 _preCtx 绕过鉴权。 */
const PRE_CTX_SYM = Symbol.for('lzxq.guard.preCtx');
function markPreCtx(ctx) {
  if (ctx && typeof ctx === 'object') {
    Object.defineProperty(ctx, PRE_CTX_SYM, { value: true, enumerable: false, configurable: false });
  }
  return ctx;
}

/**
 * 身份上下文：
 * - realMember  openid 真实绑定的成员（切换账号时也始终是本人，超管校验用这个）
 * - member      生效身份 —— 存在 impersonation 映射时被替换为目标测试账号（模拟视角）
 * - impersonated 是否处于「切换账号」模拟态
 * 每次多一条 impersonation 查询（该表最多几行，代价可忽略）。
 */
async function getContext(event) {
  if (event && event._preCtx && event._preCtx[PRE_CTX_SYM] === true) {
    return event._preCtx;
  }
  /* 服务端票据桥接（2026-11-28）：后台 HTTP 云函数没有微信上下文，用短时效票据
     换一份与小程序同构的 ctx，从而直接复用既有 route.handler，不再复制写库逻辑。
     ⚠️ 票据字段是保留字，只有服务端 callFunction 才会带；小程序请求即便伪造该字段，
        也必须有有效的 admin_sid 才能验票通过（见 common/admin-bridge.js S1~S4）。 */
  const bridgeTicket = event && event.__wbAdminBridge;
  if (bridgeTicket) {
    const adminBridge = require('./admin-bridge');
    const member = await adminBridge.verifyTicket(bridgeTicket, getPool());
    if (!member) throw new BizError(40001, '后台票据无效或已过期，请重新登录后台');
    return {
      openid: String(member.openid || ''),
      appid: '',
      member,
      realMember: member,
      impersonated: false,
      adminBridge: true
    };
  }
  const wxContext = cloud.getWXContext();
  const openid = wxContext.OPENID;
  if (!openid) throw new BizError(40001, '无法获取用户身份，请重新进入小程序');
  if (process.env.WX_APPID && wxContext.APPID && wxContext.APPID !== process.env.WX_APPID) {
    throw new BizError(40001, '调用来源校验失败');
  }
  const pool = getPool();
  /* P1-4：普通鉴权合并为 1 条 SQL —— member 主查 + impersonation 子查询（仍按**调用者
   * openid** 键，M1/门禁 ⑥）。仅当映射目标与真实账号不同时才多查一次目标成员；
   * 未绑定演示态走下方独立分支，行为逐字不变。 */
  const [rows] = await pool.query(
    'SELECT m.*, (SELECT member_id FROM impersonation WHERE openid = ? LIMIT 1) AS impersonated_id ' +
    'FROM member m WHERE m.openid = ? LIMIT 1', [openid, openid]
  );
  let real = rows[0] || null;
  let member = real;
  let impersonated = false;
  const impId = real ? Number(rows[0].impersonated_id) || 0 : 0;
  if (impId && impId !== real.id) {
    const [r2] = await pool.query('SELECT * FROM member WHERE id = ? LIMIT 1', [impId]);
    if (r2.length) { member = r2[0]; impersonated = true; }
  } else if (!real) {
    /* 未绑定但存在演示态映射（reviewDemo 免绑定体验 / 超管 switchDemo 的免绑定预览）：
       直接以映射目标为生效身份，使「体验版无需绑定」成立（2026-10-29）。
       该映射始终指向演示班 104 共享账号，绝不波及真实班级。 */
    const [imp] = await pool.query('SELECT member_id FROM impersonation WHERE openid = ? LIMIT 1', [openid]);
    if (imp.length) {
      const [r2] = await pool.query('SELECT * FROM member WHERE id = ? LIMIT 1', [imp[0].member_id]);
      if (r2.length) { member = r2[0]; impersonated = true; }
    }
  }
  return { openid, appid: wxContext.APPID || '', member, realMember: real, impersonated };
}

function requireBind(ctx) {
  if (!ctx.member) throw new BizError(40001, '未绑定班级');
  return ctx.member;
}

function requireAdmin(ctx) {
  const m = requireBind(ctx);
  if (!ADMIN_ROLES.includes(m.role)) throw new BizError(40003, '仅管理员可操作');
  return m;
}

function isAdmin(member) {
  return !!member && ADMIN_ROLES.includes(member.role);
}

/** 超级管理员：最高权限（解绑账号、安排值日表）。role=ADMIN 且 is_super=1 */
function isSuper(member) {
  return !!(member && member.role === 'ADMIN' && member.is_super === 1);
}

/** 仅超级管理员可操作；非超级管理员（含普通管理员）一律拒绝 */
function requireSuper(ctx) {
  const m = requireBind(ctx);
  if (!isSuper(m)) throw new BizError(40003, '仅超级管理员可操作');
  return m;
}

/* ---------------- 需求 D：权限下放（排班域 / 名册域） ----------------
 *
 * 授权字段是 member.position（白名单见 utils/util.js 的 POSITIONS，云函数侧
 * 由 member/index.js 的 POSITIONS 逐字对齐，有 check-positions-sync.js 守）。
 * position 原为纯展示字段，本批升格为授权依据 —— 因此它的**授予权必须比使用
 * 权更严**（否则辅导员任命一个生活委员就等于间接授予排班权），见 requirePositionGrant。
 *
 * 身份口径：必须同时满足 position 命中 **且** group_tag <> 'X' —— 教职工
 * （X 组）不是学生班委，不能靠改职位混进学生权限（setPosition 也拒绝改 X 组）。
 */

/** 职位常量：与 utils/util.js 的 POSITIONS 逐字一致，勿改字面 */
const POSITION_DUTY_ADMIN = '生活委员';
const POSITION_MONITOR = '班长兼团支书';
/** 副班长（2026-10-06 个人课表功能）：与班长同属「课表发布到全班」授权人 */
const POSITION_VICE_MONITOR = '副班长';

/** 生活委员（本班排班负责人）：position='生活委员' 且非教职工 */
function isDutyAdmin(member) {
  return !!member && member.group_tag !== 'X'
    && String(member.position || '') === POSITION_DUTY_ADMIN;
}

/** 班长（本班名册录入人）：position='班长兼团支书' 且非教职工 */
function isMonitor(member) {
  return !!member && member.group_tag !== 'X'
    && String(member.position || '') === POSITION_MONITOR;
}

/** 副班长：position='副班长' 且非教职工 */
function isViceMonitor(member) {
  return !!member && member.group_tag !== 'X'
    && String(member.position || '') === POSITION_VICE_MONITOR;
}

/* ---------------- 课前演讲排班（2026-11-17 用户要求） ----------------
 *
 * 用户口径：①「课前演讲权限也放到后台管理页面」（后台成员编辑里加开关）；
 *          ②「直接给学习委员加上权限，让学习委员可以直接排班」；
 *          ③ **值日仍归生活委员** —— 所以演讲不能继续挂在 requireScheduleAuth 上，
 *             否则放宽一处等于把值日排班也给了学习委员。
 *
 * 三段授权：
 *   · 职位自带：学习委员（本班、非教职工）；
 *   · 后台单独授予：member.speech_perm = 1（只额外给，不撤销职位自带权限，
 *     与 common/fee-perms.js 的 fee_perms 同一套口径）；
 *   · 兜底：超管（可跨班）、生活委员（本就管整个排班域）。
 */
const POSITION_STUDY = '学习委员';

/** 学习委员：position='学习委员' 且非教职工 */
function isStudyAdmin(member) {
  return !!member && member.group_tag !== 'X'
    && String(member.position || '').trim() === POSITION_STUDY;
}

/** 后台单独授予的课前演讲排班权（member.speech_perm=1） */
function hasSpeechPerm(member) {
  return !!member && Number(member.speech_perm) === 1;
}

/** 课前演讲排班权：超管 | 生活委员 | 学习委员 | 后台单独授予 */
function canSpeech(member) {
  if (!member) return false;
  return isSuper(member) || isDutyAdmin(member) || isStudyAdmin(member) || hasSpeechPerm(member);
}

/**
 * 课前演讲排班守卫（独立于 requireScheduleAuth）。
 * ⚠️ 只用于 speech* 写路由；值日路由必须继续用 requireScheduleAuth，
 *    别把两条线合并 —— 合并即等于把值日权一起放宽。
 */
function requireSpeechAuth(ctx) {
  const m = requireBind(ctx);
  if (canSpeech(m)) return m;
  throw new BizError(40003, '仅超级管理员、生活委员或学习委员可排课前演讲');
}

/**
 * 课表「发布到全班」守卫：超管 / 班长 / 副班长（**仅本班**）。
 *
 * 为什么不用 requireRosterEdit：那条是「名册增改不含删」，把辅导员也放进来；
 * 而发布课表会**覆盖全班 session**（影响所有人的课表与后续值日排班），
 * 授权面必须更窄 —— 辅导员与各委员都没有这个权限。
 */
function requireTimetablePublish(ctx) {
  const m = requireBind(ctx);
  if (isSuper(m) || isMonitor(m) || isViceMonitor(m)) return m;
  throw new BizError(40003, '仅超级管理员、班长或副班长可发布课表到全班');
}

/**
 * 排班域守卫：超管（可跨班）/ 生活委员（**仅本班**）。
 *
 * ⚠️ 本函数只判「能否进入该动作」，**不判班级** —— 班级隔离由各 handler 的
 *    `guard.classIdOf(ctx)` / `guard.resolveClassId(...)` 保证：
 *    非超管、非辅导员的 classIdOf 恒为本班且忽略传入的 classId（防伪造越权）。
 *    新增排班域路由时**必须**沿用这两个取班方式，不得直接采信 payload.classId。
 */
function requireScheduleAuth(ctx) {
  const m = requireBind(ctx);
  if (isSuper(m) || isDutyAdmin(m)) return m;
  throw new BizError(40003, '仅超级管理员或本班生活委员可操作');
}

/**
 * 名册录入守卫（**增改不含删**）：超管 / 辅导员（可跨班）/ 班长（仅本班）。
 *
 * 只覆盖「新增、导入、改姓名与分组」——删除成员、停用、设班委、解绑、
 * 教职工名册一律**不**走这里，仍由 requireSuper / requireSuperOrCounselor 把守。
 */
function requireRosterEdit(ctx) {
  const m = requireBind(ctx);
  if (isSuper(m) || isCounselor(m) || isMonitor(m)) return m;
  throw new BizError(40003, '仅超级管理员、辅导员或班长可操作');
}

/**
 * 授予 / 撤销「生活委员」「班长兼团支书」两个职位 → **仅超管**。
 *
 * 为什么单独一格：这两个职位是排班权与名册编辑权的授权来源，谁能任命就等于
 * 谁能发权限。原先 setPosition 由 requireSuperOrCounselor 把守 ⇒ 辅导员可
 * 自行任命，等于间接授予排班权，与「成员管理仍归超管」的产品口径冲突。
 * 其余 5 个职位（副班长 / 学习委员 / 组织宣传委员 / 文体委员 / 心理委员）
 * 不含授权语义，维持超管 + 辅导员。
 */
function requirePositionGrant(ctx) {
  const m = requireBind(ctx);
  if (isSuper(m)) return m;
  throw new BizError(40003, '该职位由超级管理员任命');
}

/** 该职位名是否带授权语义（需要超管授予） */
function isGrantedPosition(position) {
  const p = String(position || '').trim();
  return p === POSITION_DUTY_ADMIN || p === POSITION_MONITOR;
}

/**
 * 当前生效身份的班级 id（多班级隔离 §43）。
 * 生效身份未绑定 → 回退 1（存量数据 / 未绑定前不感知班级，与旧行为一致）。
 * ⚠️ 教职工（X 组，v0.7.16）：主班可为 0（不落任何单班），**绝不回退 1** ——
 *    回退 1 会让没绑班级的教职工越权看到 示例班级A；其可见范围走 staffClassIds()。
 */
function classIdOf(ctx) {
  const m = ctx && (ctx.member || ctx.realMember);
  if (m && m.group_tag === 'X') return Number(m.class_id) || 0;
  return Number(m && m.class_id) || 1;
}

/** 辅导员：group_tag = 'X'（教职工，不参与 A/B 轮转）。独立于 ADMIN/MEMBER 角色。 */
function isCounselor(member) {
  return !!member && member.group_tag === 'X';
}

/**
 * 教职工（X 组）可管理的班级 id 集合（v0.7.16 staff_class 多对多）。
 *   有映射行   → 映射集合（多班）；
 *   无映射行   → 回退主班 class_id（存量单班教职工兼容，如 id=72）；
 *   都没有     → 空集（什么都看不到，前端引导找超管绑定）。
 * 非教职工 → [本班]（保持原语义，调用方无需区分）。
 * @returns {Promise<number[]>}
 */
async function staffClassIds(pool, member) {
  const m = member || {};
  if (!m || m.group_tag !== 'X') return [Number(m && m.class_id) || 1];
  const [rows] = await pool.query(
    'SELECT class_id FROM staff_class WHERE staff_id = ? ORDER BY class_id',
    [Number(m.id) || 0]
  );
  const ids = rows.map(r => Number(r.class_id)).filter(Boolean);
  if (ids.length) return ids;
  const main = Number(m.class_id) || 0;
  return main ? [main] : [];
}

/**
 * 学生班委：role ∈ {ADMIN, MONITOR} **且非教职工**（group_tag <> 'X'）。
 *
 * ⚠️ 与 isAdmin 的区别（别混用）：`isAdmin` 只看 role —— 辅导员（group_tag='X'）
 *    也是 isAdmin；但「请假登记」是**学生班委**的职责，必须额外排除 X 组
 *    （口径与 check-committee.js 的「班委 = role ∈ {ADMIN,MONITOR} 且 group_tag<>'X' 且非测试」一致）。
 */
function isCommittee(member) {
  return !!member && member.group_tag !== 'X' && ADMIN_ROLES.includes(member.role);
}

/**
 * 班委守卫（2026-10-06 权限收敛）：超管 / 学生班委。
 * 用于「临时调课」「查看 A/B 组课表」等——普通成员无此权。
 * 口径与 isCommittee 完全一致（超管 role=ADMIN 已包含在班委内）。
 */
function requireCommittee(ctx) {
  const m = requireBind(ctx);
  if (isSuper(m) || isCommittee(m)) return m;
  throw new BizError(40003, '仅班委可操作');
}

/* ---------------- 后台单独授予的临时调课权（2026-11-28） ----------------
 *
 * 用户口径：「后台给谁权限，谁的小程序页面就会有相应按钮，而不是每次都
 * 更新小程序再上传审核」。所以这里用 member.shift_perm（由后台成员编辑
 * 弹层写入），auth.login 每次下发 canShift，小程序入口只读下发值。
 *
 * ⚠️ 只放宽 `course.shiftSet / shiftRemove` 两条调课写路由，不改
 *    requireCommittee 本身 —— 那条还守着请假登记、个人课表读等，
 *    放宽等于顺手把无关权限也给出去了（M1/M5 同族风险）。
 *    班委原本就能调课（后端），这里只是让「被单独授权的普通成员」也能调。
 */
/** 后台单独授予的临时调课权（member.shift_perm=1） */
function hasShiftPerm(member) {
  return !!member && Number(member.shift_perm) === 1;
}

/** 调课权：超管 | 原有班委 | 后台单独授予 */
function canShift(member) {
  if (!member) return false;
  return isSuper(member) || isCommittee(member) || hasShiftPerm(member);
}

/** 仅用于 course.shiftSet / shiftRemove */
function requireShiftAuth(ctx) {
  const m = requireBind(ctx);
  if (canShift(m)) return m;
  throw new BizError(40003, '仅班委或经后台授权的成员可临时调课');
}

/* ---------------- 后台单独授予的「修改课表」权（2026-12-17） ----------------
 *
 * 用户口径：「某节课老师换了教室，小程序要能单独改这一节」+「有改课程表权限的人才可以，
 * 例如超管、班长副班长；后台成员权限也可单独添加是否允许修改课表」。
 *
 * 与 canShift（临时调课/整表挪时间）**刻意分离**：
 *   · 只有 canEditTimetable 者 → 可改课次（编辑/删除）、本周临时换教室，不改星期/节次；
 *   · 只有 canShift 者 → 可整表调时间（旧口径不变，班委后端仍可调）；
 *   · 两者兼具 → 界面平滑融合，后端两条守卫各自独立，互不串权。
 * 授权来源：超管 / 班长兼团支书 / 副班长（职位自带），或 member.timetable_perm=1
 * （后台单独授予，与 speech_perm / shift_perm / approve_perm 同一套「只额外授予」语义）。
 */
/** 后台单独授予的修改课表权（member.timetable_perm=1） */
function hasTimetablePerm(member) {
  return !!member && Number(member.timetable_perm) === 1;
}

/** 修改课表权：超管 | 班长兼团支书 | 副班长 | 后台单独授予 */
function canEditTimetable(member) {
  if (!member) return false;
  return isSuper(member) || isMonitor(member) || isViceMonitor(member) || hasTimetablePerm(member);
}

/** 仅用于单节临时换教室 / course.upsert / course.delete 三条写路由 */
function requireTimetableEdit(ctx) {
  const m = requireBind(ctx);
  if (canEditTimetable(m)) return m;
  throw new BizError(40003, '仅超管、班长、副班长或经后台授权的成员可修改课表');
}

/**
 * 请假登记守卫（2026-09-29 需求④）：超管 / 本班**学生班委**。
 *
 * 覆盖「替他人登记请假」与「撤销请假」两个动作。班级隔离仍由 handler 的
 * `guard.classIdOf(ctx)` 保证（非超管恒本班、忽略传入 classId）。
 */
function requireLeaveRegister(ctx) {
  const m = requireBind(ctx);
  if (isSuper(m) || isCommittee(m)) return m;
  throw new BizError(40003, '仅班委可登记请假');
}

/**
 * 请假**看板查看权**（2026-09-29 追加，需求①②）：超管 / 学生班委 / 教职工（含辅导员）。
 *
 * 与 `requireLeaveRegister` 的区别：**教职工只看不改** —— 辅导员不参与值日轮转，
 * 但要跨班掌握「哪个班今天有多少人请假、都是谁」，所以给他看板权而不给登记/撤销权。
 */
function requireLeaveView(ctx) {
  const m = requireBind(ctx);
  if (isSuper(m) || isCommittee(m) || isCounselor(m)) return m;
  throw new BizError(40003, '仅班委或辅导员可查看请假信息');
}

/**
 * 请假**审批权**（2026-11-02 需求②）：超管 / 本班班长兼团支书 / 本班副班长。
 *
 * 与 `requireLeaveRegister`（班委/超管可代登记）的区别：审批权更窄 ——
 * 生活委员（role=ADMIN）有登记权但**没有审批权**；普通成员自申请的请假
 * 只由班长 / 副班长 / 超管拍板。班级隔离由各 handler 的 classIdOf/resolveClassId 保证。
 */
/** 后台单独授予的请假审批权（member.approve_perm=1，2026-12-02） */
function hasApprovePerm(member) {
  return !!member && Number(member.approve_perm) === 1;
}

function isLeaveApprover(member) {
  return !!member && (isSuper(member) || isMonitor(member) || isViceMonitor(member) || hasApprovePerm(member));
}

/**
 * 本次请求生效的班级（v0.7.16：教职工多班化的统一收口）。
 *   普通成员   → 恒本班（忽略传入的 classId，防伪造越权）；
 *   超管       → 可传任意**活动**班级；
 *   教职工     → 可传 classId，但必须在 staffClassIds 集合内；
 *   都不传     → 自己的 classIdOf。
 * 需要跨班**管理**（增删成员/排班）的旧路由继续用 member 本地的 targetClassId
 * （那里已按同一规则收紧）；本函数给「跨班**查看**」类路由用（listWeek / member.list…）。
 * @returns {Promise<number>}
 */

/**
 * 演示班级集合（2026-10-28 演示环境隔离）：class.is_demo=1 的班级。
 * 「演示班级」范畴 = 审核体验班级 + 免密体验班级，二者最终都落到同一批演示班。
 */
function demoClassIds(pool, opt) {
  // P1-4：演示班集合几个月不变，60s 容器缓存即可；Stale-If-Error 挡 DB 瞬断。
  return week.memo('demoIds', async () => {
    const [rows] = await pool.query('SELECT id FROM `class` WHERE is_demo = 1');
    return rows.map(r => Number(r.id));
  }, opt);
}

/**
 * 当前生效身份是否为「演示身份」（2026-10-28 演示环境隔离）。
 * 判定：member.is_review_demo=1（体验入口/免密体验写入），或生效身份所属班级为演示班。
 * 演示身份全程只可见演示班数据，彻底屏蔽真实班级。
 * @returns {Promise<boolean>}
 */
async function isDemoMember(pool, ctx, knownDemoIds) {
  const me = ctx && (ctx.member || ctx.realMember);
  if (!me) return false;
  if (me.is_review_demo === 1) return true;
  // P1-3：调用方若已取过演示班集合（且带 60s 缓存，见 demoClassIds），直接复用，
  // 避免同一请求里重复查 `class WHERE is_demo=1`。不传时行为逐字不变。
  const ids = knownDemoIds || await demoClassIds(pool);
  return ids.includes(Number(me.class_id));
}

async function resolveClassId(pool, ctx, payload) {
  const me = (ctx && (ctx.member || ctx.realMember)) || {};
  const own = classIdOf(ctx);
  // 演示身份锁定：演示环境只能看演示班，屏蔽任何真实班级（防越权拉真实数据）
  if (await isDemoMember(pool, ctx)) return own;
  const req = Number(payload && payload.classId) || 0;
  if (!req || req === own) return own;
  if (isSuper(me)) {
    const [rows] = await pool.query('SELECT id FROM `class` WHERE id = ? AND is_active = 1 LIMIT 1', [req]);
    if (!rows.length) throw new BizError(40003, '班级不存在或已停用');
    return req;
  }
  if (isCounselor(me)) {
    const ids = await staffClassIds(pool, me);
    if (!ids.includes(req)) throw new BizError(40003, '该班级不在你的教职工绑定范围内');
    return req;
  }
  return own;
}

/* ---------------- 能力真源接线（2026-12-07） ----------------
 * 基础谓词保持原实现不变（门禁钉着它们），这里把它们按名字注入真源，
 * 由真源统一推导 effective / entry / issued 三组能力位。
 * 新功能接入：guard.hasPerm(ctx.member, '能力key') 或 guard.requirePerm(ctx, '能力key')。
 */
const PREDICATES = {
  isSuper: isSuper,
  isDutyAdmin: isDutyAdmin,
  isMonitor: isMonitor,
  isViceMonitor: isViceMonitor,
  isStudyAdmin: isStudyAdmin,
  isCommittee: isCommittee,
  isCounselor: isCounselor,
  speechPerm: hasSpeechPerm,
  shiftPerm: hasShiftPerm,
  timetablePerm: hasTimetablePerm,
  approvePerm: hasApprovePerm,
  'fee.class': function (m) { return hasFeePerm(m, 'class'); },
  'fee.league': function (m) { return hasFeePerm(m, 'league'); }
};

/** 用唯一真源推导全部能力位（auth.login 一次下发，前端只读） */
function computePerms(member) {
  return permsRegistry.computePerms(member, PREDICATES);
}

/** 单一能力判定：新功能的后端守卫一律走这里，不再各写一份谓词组合 */
function hasPerm(member, key) {
  return !!computePerms(member).effective[key];
}

/** 通用能力守卫：等价 requireXxx，但按能力 key 表达，错误文案取真源中文名 */
function requirePerm(ctx, key) {
  const m = requireBind(ctx);
  if (hasPerm(m, key)) return m;
  throw new BizError(40003, '没有「' + (permsRegistry.LABELS[key] || key) + '」权限');
}

module.exports = { getContext, markPreCtx, PRE_CTX_SYM, requireBind, requireAdmin, isAdmin, isSuper, requireSuper, classIdOf, isCounselor, staffClassIds, resolveClassId, isDemoMember, demoClassIds, ADMIN_ROLES, isDutyAdmin, isMonitor, isViceMonitor, requireTimetablePublish, requireScheduleAuth, requireRosterEdit, requirePositionGrant, isGrantedPosition, POSITION_DUTY_ADMIN, POSITION_MONITOR, POSITION_VICE_MONITOR, isCommittee, requireCommittee, hasShiftPerm, canShift, requireShiftAuth, hasTimetablePerm, canEditTimetable, requireTimetableEdit, requireLeaveRegister, requireLeaveView, hasApprovePerm, isLeaveApprover, POSITION_STUDY, isStudyAdmin, hasSpeechPerm, canSpeech, requireSpeechAuth, computePerms, hasPerm, requirePerm, CAPABILITIES: permsRegistry.CAPABILITIES, adminGrantCapabilities: permsRegistry.adminGrantCapabilities, pendingGrants: permsRegistry.pendingGrants };
