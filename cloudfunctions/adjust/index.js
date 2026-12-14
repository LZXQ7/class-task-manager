/**
 * 云函数：adjust —— 换班 / 请假（开发文档 8.2 #6 / 7.5 状态机）
 * 原因仅预设 chips（COURSE/SICK/INTERN/OTHER），无自由文本。
 * action: swapCandidates / applySwap / applyLeave / listMine / pendingList / confirm / cancel
 *         + leaveBoard / addLeave / cancelLeave（1.0.5 需求④ 班委代登记请假）
 *         + attendanceList / attendanceSave（2026-12-03 课堂考勤点名）
 *
 * 换班确认权（2026-09-24 调整）：
 *   超级管理员「换人」= schedule.reassign，直接替换、无需申请（可还原）；
 *   普通成员「申请换班」= applySwap，落 PENDING_ADMIN，由**超级管理员**确认或拒绝。
 *   成员之间不再互相确认（历史 PENDING_PEER 数据仍兼容）。
 */
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const { getPool } = require('./common/db');
const guard = require('./common/guard');
const week = require('./common/week');
const { BizError, ok, fail } = require('./common/resp');
// 演示班级写操作硬闸（2026-11-13）：请假/换班/倒数日全在本函数，是本次违规假条穿透的链路
const reviewDemo = require('./common/review-demo');

const REASONS = ['COURSE', 'SICK', 'INTERN', 'OTHER'];
/**
 * 请假事由白名单（2026-11-03 需求③：公假 / 病假 / 事假 / 其他）。
 *
 * 🔴 **不要复用上面的 REASONS** —— 那是「换班事由」，落 swap_request.reason 列，
 *    该列是 `enum('COURSE','SICK','INTERN','OTHER')` 且在线上。若把 REASONS 改成
 *    公假/事假，换班插入会因枚举越界直接失败。两条业务线各用各的白名单。
 * OTHER 时 `reason_note` 存手填说明（前端强制填，后端双拦）。
 */
const LEAVE_REASONS = ['PUBLIC', 'SICK', 'PERSONAL', 'OTHER'];
const EXPIRE_HOURS = 24;

const STATUS_TEXT = {
  PENDING_PEER: 'PENDING_PEER',
  PENDING_ADMIN: 'PENDING_ADMIN',
  DONE: 'DONE',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED'
};

/* ---------------- 1.0.5 需求④ 请假登记用的常量与工具 ---------------- */

/* 测试账号唯一真源（见 common/test-account.js）。
 * ⚠️ 用 NOT_TEST(alias) 时必须**同时**带 `group_tag <> 'X'`
 *    （占位学号 STAFF 会顶坏前缀匹配，见 MEMORY）——
 *    调用侧自己拼 alias 时也别漏（NOT_TEST('m') + 各 SQL 里的 m.group_tag <> 'X'）。
 */
const { NOT_TEST } = require('./common/test-account');
const notTest = NOT_TEST;   // 保留旧名，SQL 里仍在用 notTest('m')

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** 单次请假最长天数（含首尾）：防手滑选成跨学期 */
const LEAVE_MAX_DAYS = 31;

/** 归一化 YYYY-MM-DD；非法返回 ''（绝不放行 '2026-9-1' 这种能过 SQL 但语义不明的写法） */
function normDate(v) {
  const s = String(v == null ? '' : v).slice(0, 10);
  if (!DATE_RE.test(s)) return '';
  return Number.isFinite(Date.parse(s + 'T00:00:00Z')) ? s : '';
}

/**
 * 倒数日：目标日期距今多少天（正数=还有 N 天，0=今天，负数=已过 N 天）。
 *
 * 两端都按 **UTC 零点** 做差：`week.todayStr()` 已经是「北京时间日期」字符串
 * （fmtDate 内部 +8h 再取 ISO 日期，不受运行时区影响），再拼 `T00:00:00Z`，
 * 两个纯日期相减恒为整天数 —— 不会因为云函数跑在 UTC 而差一天。
 */
function cdDays(targetDate) {
  const t = String(targetDate || '').slice(0, 10);
  if (!DATE_RE.test(t)) return null;
  const a = Date.parse(week.todayStr() + 'T00:00:00Z');
  const b = Date.parse(t + 'T00:00:00Z');
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86400000);
}

/** 倒数日单条数量上限：防手滑 / 防刷（超过就别用倒数日了，该用备忘录） */
const CD_MAX_ITEMS = 50;

/** [a, b] 的天数（含首尾）；参数非法返回 Infinity（调用方据此拒绝） */
function spanDays(a, b) {
  const ta = Date.parse(a + 'T00:00:00Z');
  const tb = Date.parse(b + 'T00:00:00Z');
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return Infinity;
  return Math.round((tb - ta) / 86400000) + 1;
}

/* ---------------- 请假 v2：半天假 + 假条图片（2026-10-08；跨天口径 1.0.8.77 更新） ----------------
 * 时段口径（唯一来源）：start_time / end_time 为 TIME 列，NULL = 整天请假。
 * ⚠️ **双口径**（2026-11-20 用户六问定稿，详见 inLeaveWindow 与 migrate-leave-v2.sql）：
 *   · 单日（start_date=end_date）= 当天时段（periods am+pm 晚上回校；旧语义保留）。
 *   · 跨天（start_date<end_date）= **连续区间**：首日只卡下界/末日只卡上界/中间整天连续；
 *     periods 不权威；只填一边时间 ⇒ 整天假两端不卡。
 *     旧语义「每天相同时段、不支持错位写法」已废止，勿再引用。
 * ⚠️ 值日标记**不看时段**：登记请假仍按现有整天逻辑把区间内已排值日置 LEAVE
 *    （半天假也整天标记，用户 2026-10-08 反转「解耦」决议后定的原样保留）。 */

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** 归一 HH:mm；非法 / 空 → ''。TIME 列在 dateStrings=true 下读出来是 'HH:mm:ss' */
function normTime(v) {
  const s = String(v == null ? '' : v).trim().slice(0, 5);
  return TIME_RE.test(s) ? s : '';
}

/** 时段对：两空=整天；只给一半或结束不晚于开始 → 当场拦（不静默降级成整天） */
function normTimePair(a, b) {
  const s = normTime(a);
  const e = normTime(b);
  if (!s && !e) return { start: null, end: null };
  if (!s || !e) throw new BizError(41001, '开始与结束时间必须成对填写');
  if (e <= s) throw new BizError(41001, '结束时间必须晚于开始时间');
  return { start: s + ':00', end: e + ':00' };
}

/**
 * 此刻是否落在请假时段内 —— 实时口径唯一判定处。
 *
 * ⚠️ 双口径（v1.0.8.77 / 2026-11-20 用户六问定稿，别再合并成一套）：
 *   · **单日**（start_date === end_date）：保持旧语义 —— periods 非空按「当前时段档」
 *     判定（am+pm 晚上算回校）；periods 空按起止时间兜底；两端都空 = 整天。
 *   · **跨天**（start_date !== end_date）：连续区间 —— 首日只卡下界（clock >= start_time）、
 *     末日只卡上界（clock <= end_time）、中间整天（含晚上）连续；periods 不再权威。
 *     **只填一边时间 ⇒ 整条视为整天假，两端都不卡**（如只有 end=20:00 的旧记录）。
 *
 * @param row   请假行：startDate/endDate/startTime/endTime/periods（camelCase，见 leaveBoard map）
 * @param clock 当前时刻 'HH:mm'
 * @param today 今天 'YYYY-MM-DD'；缺省时用 row 的日期自洽（门禁/单测可只传前两参）
 */
function inLeaveWindow(row, clock, today) {
  if (!row) return false;
  const start = week.dateStr(row.startDate != null ? row.startDate : row.start_date);
  const end = week.dateStr(row.endDate != null ? row.endDate : row.end_date);
  const s = normTime(row.startTime != null ? row.startTime : row.start_time);
  const e = normTime(row.endTime != null ? row.endTime : row.end_time);
  const day = today || start;

  /* 跨天：首日 start_date、末日 end_date、中间整天 */
  if (start && end && start !== end) {
    /* 只填一边（含都空）⇒ 整天假，两端都不卡 */
    if (!s || !e) return true;
    if (day <= start) return clock >= s;   // 首日：只卡下界
    if (day >= end) return clock <= e;     // 末日：只卡上界
    return true;                           // 中间整天（含晚上）
  }

  /* 单日：旧语义原样保留 */
  const p = row.periods;
  const per = Array.isArray(p)
    ? p
    : (p != null && p !== '' ? String(p).split(',').filter(Boolean) : []);
  if (!per.length) {
    if (!s || !e) return true;
    return clock >= s && clock <= e;
  }
  return per.indexOf(segmentOf(clock)) >= 0;
}

/* ---------------- 多时段（2026-11-02 需求①）：periods 权威字段 ----------------
 * periods ∈ {'am','pm','eve'} 的组合；空数组 / 空串 / NULL = 全天（与旧「两列 NULL」等价）。
 * 语义：区间内**每天**的选中时段（如 am+pm = 每天上午+下午，晚上回校）。
 * start_time/end_time 仅由 periods 派生回填，**仅供旧读取路径/显示兼容**，不参与实时判定。 */
const PERIOD_DEFS = {
  am:  { range: ['08:00', '12:00'], label: '上午' },
  pm:  { range: ['13:00', '18:00'], label: '下午' },
  eve: { range: ['18:00', '21:00'], label: '晚上' }
};
/** 合法时段 key 白名单（防注入非法 key） */
const PERIOD_KEYS = ['am', 'pm', 'eve'];

/** 归一 periods：数组去白名单 + 去重；含 'all' 或空 → 空数组（=全天） */
function normPeriods(arr) {
  if (!Array.isArray(arr)) return [];
  const set = [];
  for (const k of arr) {
    const s = String(k || '').trim();
    if (s === 'all' || s === '') continue;
    if (PERIOD_KEYS.indexOf(s) < 0) continue;   // 白名单外忽略
    if (set.indexOf(s) < 0) set.push(s);
  }
  return set;
}

/** periods → {start,end}（派生回填）。空 → 两列 NULL（整天）。 */
function periodsToTime(periods) {
  if (!periods || !periods.length) return { start: null, end: null };
  let s = '23:59', e = '00:00';
  for (const k of periods) {
    const d = PERIOD_DEFS[k];
    if (!d) continue;
    if (d.range[0] < s) s = d.range[0];
    if (d.range[1] > e) e = d.range[1];
  }
  return { start: s + ':00', end: e + ':00' };
}

/** 当前时刻落在哪个时段档（用于实时判定） */
function segmentOf(clock) {
  if (clock < '12:00') return 'am';
 if (clock < '18:00') return 'pm';
  return 'eve';
}

/** 字符串 periods（'am,pm' / '' / NULL）→ 数组 */
function parsePeriods(s) {
  if (!s) return [];
  if (Array.isArray(s)) return s.filter(Boolean);
  return String(s).split(',').map(x => x.trim()).filter(Boolean);
}

/**
 * periods 数组 → 中文展示（2026-11-03 需求①：**固定顺序 + 相邻合并**）。
 *
 * 顺序恒定按 am→pm→eve，与点选先后无关（点「下午」再点「上午」不能显示成「下午；上午」）。
 * 相邻时段合并成一个连续区间，跳段（不相邻）才分开说明：
 *   ['pm','am']  → '08:00–18:00'
 *   ['eve','pm'] → '13:00–21:00'
 *   ['eve','am'] → '上午 08:00–12:00；晚上 18:00–21:00'
 *   ['am']       → '上午 08:00–12:00'
 *   ['am','pm','eve'] → '08:00–21:00'
 *   []           → '全天'
 */
function periodsText(arr) {
  const raw = parsePeriods(arr);
  const a = PERIOD_KEYS.filter(k => raw.indexOf(k) >= 0);   // 固定顺序（不是点选顺序）
  if (!a.length) return '全天';
  const groups = [];
  let cur = [a[0]];
  for (let i = 1; i < a.length; i++) {
    if (PERIOD_KEYS.indexOf(a[i]) === PERIOD_KEYS.indexOf(a[i - 1]) + 1) cur.push(a[i]);
    else { groups.push(cur); cur = [a[i]]; }
  }
  groups.push(cur);
  return groups.map(g => {
    const s = PERIOD_DEFS[g[0]].range[0];
    const e = PERIOD_DEFS[g[g.length - 1]].range[1];
    return g.length > 1 ? (s + '–' + e) : (PERIOD_DEFS[g[0]].label + ' ' + s + '–' + e);
  }).join('；');
}

/** 区间内「还没值完」的值日 → 置 LEAVE（与 addLeave / leaveApprove 同口径） */
async function markDutiesLeave(pool, classId, memberId, startDate, endDate, operatorId) {
  const [duties] = await pool.query(
    "SELECT id FROM duty WHERE class_id = ? AND member_id = ? AND status IN ('PENDING','ONGOING') AND class_date BETWEEN ? AND ?",
    [classId, memberId, startDate, endDate]
  );
  for (const d of duties) {
    await pool.query("UPDATE duty SET status = 'LEAVE' WHERE id = ?", [d.id]);
    await pool.query('INSERT INTO duty_log (duty_id, operator_id, action, from_member) VALUES (?,?,?,?)',
      [d.id, operatorId, 'LEAVE', memberId]);
  }
  return duties.length;
}

/** 发系统通知给指定成员（scope=PICK），复用 notice_msg + notice_msg_target
 *  linkName（2026-11-29）：请假类通知写 `leave:<leaveId>` 标记，供 media.msgList
 *  批量 join leave_request.approved_by → member.name 渲染「某某已审批」（仅审批人可见）。
 *  该字段前端不渲染为外链（WXML 只在 linkUrl 非空时出链接行），不新增表/列。
 */
async function notifyMembers(pool, { classId, publisherId, title, content, memberIds, linkName }) {
  const ids = [...new Set((memberIds || []).map(Number).filter(Boolean))]
    .filter(id => id !== Number(publisherId));
  if (!ids.length) return 0;
  const [n] = await pool.query(
    "INSERT INTO notice_msg (class_id, publisher_id, title, content, scope, week, link_name) VALUES (?,?,?,?, 'PICK', NULL, ?)",
    [classId, publisherId, title, content, linkName || null]
  );
  const noticeId = n.insertId;
  for (const mid of ids) {
    await pool.query('INSERT IGNORE INTO notice_msg_target (notice_id, member_id) VALUES (?, ?)', [noticeId, mid]);
  }
  return noticeId;
}

/** 'YYYY-MM-DD' → 加 n 天（返回同格式字符串）；用于归档/清除日的天数计算 */
function addDays(dateStr10, n) {
  const t = Date.parse(dateStr10 + 'T00:00:00Z');
  if (!Number.isFinite(t)) return '';
  return new Date(t + n * 86400000).toISOString().slice(0, 10);
}

/** 两个日期相差天数（b − a）；非法返回 null */
function diffDays(a, b) {
  const ta = Date.parse(a + 'T00:00:00Z');
  const tb = Date.parse(b + 'T00:00:00Z');
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return null;
  return Math.round((tb - ta) / 86400000);
}

/**
 * 倒计时永不为负：清理按 **datetime** 触发（hourly / daily），展示按 **date** 计算，
 * 两者最多差不到一天 —— 不夹住的话那一小段时间里会显示「-1 天后清除」。
 */
function clampLeft(n) {
  return n === null || !Number.isFinite(n) ? null : Math.max(0, n);
}

/**
 * 假条图片的归档态与清除倒计时（唯一来源，前端不自己算）。
 *   · APPROVED：end_date 次日 0 点归档，清除日 = end_date + 8 天（归档起算 7 天）
 *     例：请到 10-08 → 10-09 凌晨归档、显示「7 天后清除」→ 10-16 凌晨物理删
 *   · CANCELLED：撤销即归档，清除日 = cancelled_at + 7 天
 * @returns {{archived:boolean, clearInDays:number|null}}
 */
function imageArchiveState(row, today) {
  if (!(row && row.leave_image)) return { archived: false, clearInDays: null };
  if (row.status === 'CANCELLED') {
    const base = row.cancelled_at ? String(row.cancelled_at).slice(0, 10) : String(row.created_at || '').slice(0, 10);
    if (!base) return { archived: true, clearInDays: null };
    return { archived: true, clearInDays: clampLeft(diffDays(today, addDays(base, 7))) };
  }
  const end = week.dateStr(row.end_date);
  if (!end) return { archived: false, clearInDays: null };
  const archiveFrom = addDays(end, 1);            // 次日 0 点进归档态
  const clearAt = addDays(end, 8);                // 归档起算第 7 天后清除
  return {
    archived: diffDays(archiveFrom, today) >= 0,
    clearInDays: clampLeft(diffDays(today, clearAt))
  };
}

async function loadSwap(pool, swapId) {
  const [rows] = await pool.query('SELECT * FROM swap_request WHERE id = ?', [swapId]);
  return rows[0] || null;
}

/* ============ 2026-12-01 方案3：已发布排班冲突软预警（纯只读） ============
 * 与 cron-weekly.upcomingValidItems / schedule.listWeek / speechList 同一套已发布门禁：
 *   schedule_publish / speech_publish 的 status='PUBLISHED' 用 SQL JOIN 直接卡在结果外，
 *   未发布周的排班行根本不进结果 —— 绝不让人通过请假日期试探未发布草稿。
 * 只数「当前有效」行：duty PENDING/ONGOING、speech PENDING，且 <> SWAPPED_OUT。
 * 只做提示：不写 duty/speech、不动轮转游标、不阻断请假提交、不改 leave_request 表结构。
 * 单一实现同时服务「提单页本人预览」与「审批 Tab 申请人摘要」（M1 同源防漂移）。 */
const CONFLICT_MAX_ITEMS = 3;
const CONFLICT_QUERY_LIMIT = 200;

/** 一条排班行 → 人读短文案（提单预览与审批摘要共用，改一处即两处同步） */
function conflictItemText(kind, r) {
  const date = String(week.dateStr(r.class_date) || '').slice(5);
  if (kind === 'speech') {
    return date + ' 课前演讲（' + (r.slot === 'PM' ? '下午第3节前' : '上午第1节前') + '）';
  }
  if (r.session_kind === 'CLEAN') return date + ' 值日（18点前助教室）';
  return date + ' 值日（第' + (Number(r.period) || 0) + '节' + (r.course_name ? ' ' + r.course_name : '') + '）';
}

/**
 * 批量取多人的已发布冲突项：两条 SQL（duty / speech 各一），按 member_id 归组。
 * 入参 tuples = [{memberId, startDate, endDate}]，用整体 min/max 一次捞回，
 * 再按各自区间在 JS 里过滤 —— 待批队列最多 200 人，逐人查会打 400 次库。
 */
async function queryPublishedConflicts(pool, classId, tuples) {
  const map = new Map();
  const valid = (tuples || []).filter(t => t && t.memberId && t.startDate && t.endDate && t.endDate >= t.startDate);
  if (!valid.length || !classId) return map;
  const ids = valid.map(t => Number(t.memberId));
  const minD = valid.reduce((a, t) => (t.startDate < a ? t.startDate : a), valid[0].startDate);
  const maxD = valid.reduce((a, t) => (t.endDate > a ? t.endDate : a), valid[0].endDate);
  const push = (memberId, item) => {
    const mid = Number(memberId);
    if (!map.has(mid)) map.set(mid, []);
    if (!map.get(mid).some(x => x.text === item.text)) map.get(mid).push(item);
  };

  const [dutyRows] = await pool.query(
    `SELECT d.member_id, d.class_date, s.period, s.kind AS session_kind, co.name AS course_name
       FROM duty d
       JOIN schedule_publish p ON p.class_id = d.class_id AND p.week = d.week AND p.status = 'PUBLISHED'
       LEFT JOIN session s ON s.id = d.session_id
       LEFT JOIN course co ON co.id = s.course_id
      WHERE d.class_id = ? AND d.member_id IN (?) AND d.class_date BETWEEN ? AND ?
        AND d.status IN ('PENDING','ONGOING') AND d.status <> 'SWAPPED_OUT'
      ORDER BY d.class_date, s.period, d.id
      LIMIT ?`,
    [classId, ids, minD, maxD, CONFLICT_QUERY_LIMIT]
  );
  dutyRows.forEach(r => push(r.member_id, {
    date: week.dateStr(r.class_date), kind: 'duty', text: conflictItemText('duty', r)
  }));

  const [speechRows] = await pool.query(
    `SELECT sp.member_id, sp.class_date, sp.slot
       FROM speech sp
       JOIN speech_publish p ON p.class_id = sp.class_id AND p.week = sp.week AND p.status = 'PUBLISHED'
      WHERE sp.class_id = ? AND sp.member_id IN (?) AND sp.class_date BETWEEN ? AND ?
        AND sp.status = 'PENDING' AND sp.status <> 'SWAPPED_OUT'
      ORDER BY sp.class_date, sp.slot, sp.id
      LIMIT ?`,
    [classId, ids, minD, maxD, CONFLICT_QUERY_LIMIT]
  );
  speechRows.forEach(r => push(r.member_id, {
    date: week.dateStr(r.class_date), kind: 'speech', text: conflictItemText('speech', r)
  }));
  return map;
}

/** 按单个 tuple 的区间过滤 + 生成摘要（返回结构固定，前端可直接绑） */
function conflictSummaryOf(all, tuple) {
  const items = (all && all.get(Number(tuple.memberId)) ? all.get(Number(tuple.memberId)) : [])
    .filter(x => x.date >= tuple.startDate && x.date <= tuple.endDate)
    .sort((a, b) => (a.date < b.date ? -1 : (a.date > b.date ? 1 : 0)));
  const shown = items.slice(0, CONFLICT_MAX_ITEMS).map(x => x.text);
  return {
    count: items.length,
    dutyCount: items.filter(x => x.kind === 'duty').length,
    speechCount: items.filter(x => x.kind === 'speech').length,
    items: items.slice(0, CONFLICT_MAX_ITEMS).map(x => ({ date: x.date, kind: x.kind, text: x.text })),
    summary: shown.join('；') + (items.length > shown.length ? ' 等 ' + items.length + ' 项' : '')
  };
}

/** 课堂考勤（2026-12-03 飞书需求）状态白名单与点名权。
 *  canLeave（超管 + 学生班委）∪ canRosterEdit（超管 + 辅导员 + 班长）的后端同款：
 *  显式列出四类，普通成员直接调接口也在 40003 被拒（前端藏入口 + 后端拦截双闸）。
 *  不用 isAdmin()：X 组辅导员虽是 isAdmin，这里本来就允许辅导员，写出来更清楚。 */
const ATT_STATUS = ['NORMAL', 'LATE', 'ABSENT'];
function requireAttendanceEdit(ctx) {
  const me = guard.requireBind(ctx);
  if (!(guard.isSuper(me) || guard.isCommittee(me) || guard.isCounselor(me) || guard.isMonitor(me))) {
    throw new BizError(40003, '仅班委或名册管理员可点名');
  }
  return me;
}

const routes = {
  /** 候选：同组 ACTIVE、未请假（放开重复排班：当天已有值日也可被选入其他课次），按 duty_count 升序 */
  swapCandidates: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireBind(ctx);
      const dutyId = Number(payload.dutyId);
      const classId = guard.classIdOf(ctx);
      const pool = getPool();
      const [duties] = await pool.query(
        `SELECT d.*, s.group_scope FROM duty d JOIN session s ON s.id = d.session_id WHERE d.id = ? AND d.class_id = ?`, [dutyId, classId]
      );
      const duty = duties[0];
      if (!duty) throw new BizError(41001, '值日不存在');
      const classDate = String(duty.class_date).slice(0, 10);
      const scope = duty.group_scope;
      const args = ['ACTIVE', classId];
      let sql = 'SELECT id, name, group_tag, duty_count, last_duty_at, student_no FROM member WHERE status = ? AND class_id = ? AND id != ? AND duty_off = 0 AND ' + notTest();
      args.push(me.id);
      if (scope) { sql += ' AND group_tag = ?'; args.push(scope); }
      /* v1.0.8.72：候选按学号升序（=序号升序），与演讲换人 ORDER BY student_no 口径一致。
         旧口径 ORDER BY duty_count,id 让用户看到 33/35/45/51/7 这种「内部 id 顺序」很混乱；
         值日次数仍随候选一并下发展示（dutyCount），但不再当排序主键。 */
      const [members] = await pool.query(sql + ' ORDER BY student_no', args);
      const [leaves] = await pool.query(
        "SELECT member_id FROM leave_request WHERE class_id = ? AND status = 'APPROVED' AND start_date <= ? AND end_date >= ?",
        [classId, classDate, classDate]
      );
      const onLeave = new Set(leaves.map(l => l.member_id));
      // 放开重复排班（2026-10-21）：候选不再剔除「当天已有值日」的人，使其可被安排到其他课次的值日。
      // 仅保留请假（onLeave）剔除 —— 请假的人不该被排值日；同课次同周去重由执行侧 uq_duty 兜底。
      return members
        .filter(m => !onLeave.has(m.id))
        .map(m => ({ id: m.id, name: m.name, groupTag: m.group_tag, seq: week.seqOf(m.student_no), dutyCount: m.duty_count || 0, lastDutyAt: m.last_duty_at || null }));
    }
  },

  applySwap: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireBind(ctx);
      const dutyId = Number(payload.dutyId);
      const toMemberId = Number(payload.toMemberId);
      const reason = REASONS.includes(payload.reason) ? payload.reason : 'OTHER';
      const classId = guard.classIdOf(ctx);
      const pool = getPool();
      const [duties] = await pool.query('SELECT * FROM duty WHERE id = ? AND class_id = ?', [dutyId, classId]);
      const duty = duties[0];
      if (!duty) throw new BizError(41001, '值日不存在');
      if (duty.member_id !== me.id) throw new BizError(40003, '仅能调整自己的值日');
      if (!['PENDING', 'ONGOING', 'EXPIRED'].includes(duty.status)) throw new BizError(41001, '该值日当前不可调整');
      // 不可重复发起
      const [dup] = await pool.query(
        "SELECT id FROM swap_request WHERE duty_id = ? AND from_member = ? AND status IN ('PENDING_PEER','PENDING_ADMIN')", [dutyId, me.id]
      );
      if (dup.length) throw new BizError(41001, '该值日已有待确认的申请');
      /**
       * 超管兜底：换人走 schedule.reassign（直接原地替换），不应产生「待确认」孤儿申请。
       * 前端已对超管隐藏「申请换班」按钮，这里再兜底一次 —— 万一有旧版/其它入口调到本接口，
       * 直接原地换人并落 DONE + duty_reassign（与 confirm(agree) 同一套做法），避免红点/待确认计数被孤儿请求污染。
       */
      if (guard.isSuper(me)) {
        const classDate = String(duty.class_date).slice(0, 10);
        try {
          await pool.query(
            "UPDATE duty SET member_id = ?, source = 'MANUAL', status = 'PENDING', done_at = NULL WHERE id = ?",
            [toMemberId, dutyId]
          );
        } catch (e) {
          throw new BizError(41001, '对方该时段已有值日，无法换入');
        }
        /* 换班**完全不碰 duty_count**（2026-10-07 用户口径）：
         * 轮转位置只由「自动排班」决定 —— 事后换人只是换一个来干活的人，
         * 不应该改变任何人在轮转队列里的位置（否则会把队尾的人提前、把队头的人推后）。
         * 只更新 last_duty_at：他确实值了日，展示「最近值日」要用。
         * ⚠️ 与「删除值日行要回滚标记」相反：删行必须 -1（真的少值一次），
         *    换班不动（值日次数没变，只是换了人）。两处别再写成对称加减。 */
        await pool.query('UPDATE member SET last_duty_at = ? WHERE id = ?', [classDate, toMemberId]);
        await pool.query(
          'INSERT INTO duty_log (duty_id, operator_id, action, from_member, to_member) VALUES (?,?,?,?,?)',
          [dutyId, me.id, 'SWAP', me.id, toMemberId]
        );
        const [rec] = await pool.query(
          `INSERT INTO duty_reassign (duty_id, new_duty_id, session_id, week, from_member, to_member, operator_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [dutyId, dutyId, duty.session_id, duty.week, me.id, toMemberId, me.id]
        );
        const [r] = await pool.query(
          `INSERT INTO swap_request (duty_id, type, from_member, to_member, reason, status, expire_at)
           VALUES (?, 'SWAP', ?, ?, ?, 'DONE', ?)`,
          [dutyId, me.id, toMemberId, reason, week.addMinutes(EXPIRE_HOURS * 60)]
        );
        console.log(JSON.stringify({ fn: 'adjust', action: 'applySwap', superDirect: true, member: me.id, swapId: r.insertId }));
        return { swapId: r.insertId, direct: true };
      }
      /**
       * 普通成员申请换人 = 需要**超级管理员确认**（不再是「被邀请人确认」）。
       * 成员只负责「提名想换给谁」，成不成由生活委员拍板；因此状态直接落 PENDING_ADMIN。
       */
      const [r] = await pool.query(
        `INSERT INTO swap_request (duty_id, type, from_member, to_member, reason, status, expire_at)
         VALUES (?, 'SWAP', ?, ?, ?, 'PENDING_ADMIN', ?)`,
        [dutyId, me.id, toMemberId, reason, week.addMinutes(EXPIRE_HOURS * 60)]
      );
      console.log(JSON.stringify({ fn: 'adjust', action: 'applySwap', member: me.id, swapId: r.insertId }));
      return { swapId: r.insertId };
    }
  },

  /** 请假：本人提交即时生效（MVP 简化，管理员订阅知会），值日置 LEAVE 并写 leave_request */
  applyLeave: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireBind(ctx);
      const dutyIds = (payload.dutyIds || []).map(Number).filter(Boolean);
      const startDate = String(payload.startDate || '').slice(0, 10);
      const endDate = String(payload.endDate || '').slice(0, 10);
      const reason = REASONS.includes(payload.reason) ? payload.reason : 'OTHER';
      if (!dutyIds.length || !startDate || !endDate) throw new BizError(41001, '参数错误');
      // 请假 v2：本人请假同样支持时段（与班委代登记同表同口径）
      const tp = normTimePair(payload.startTime, payload.endTime);
      const classId = guard.classIdOf(ctx);
      const pool = getPool();
      let swapId = null;
      for (const dutyId of dutyIds) {
        const [rows] = await pool.query('SELECT * FROM duty WHERE id = ? AND class_id = ?', [dutyId, classId]);
        const duty = rows[0];
        if (!duty || duty.member_id !== me.id) continue;
        if (!['PENDING', 'ONGOING', 'EXPIRED'].includes(duty.status)) continue;
        const [r] = await pool.query(
          `INSERT INTO swap_request (class_id, duty_id, type, from_member, start_date, end_date, reason, status, expire_at)
           VALUES (?, ?, 'LEAVE', ?, ?, ?, ?, 'DONE', ?)`,
          [classId, dutyId, me.id, startDate, endDate, reason, week.addMinutes(EXPIRE_HOURS * 60)]
        );
        swapId = r.insertId;
        await pool.query("UPDATE duty SET status = 'LEAVE' WHERE id = ?", [dutyId]);
        // ⚠️ class_id 必须显式写：线上 leave_request.class_id 是 NOT NULL DEFAULT 1 ——
        //    靠默认值只在 1 班正确，2/3/9/10 班会串班（而 schedule 侧按 class_id 过滤请假，
        //    串班后这条请假在排班里查不到 ⇒ 已请假的人照样被排到值日）。
        await pool.query(
          `INSERT INTO leave_request (class_id, member_id, swap_id, start_date, end_date, start_time, end_time, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'APPROVED')`, [classId, me.id, r.insertId, startDate, endDate, tp.start, tp.end]
        );
        await pool.query(
          'INSERT INTO duty_log (duty_id, operator_id, action, from_member) VALUES (?,?,?,?)',
          [dutyId, me.id, 'LEAVE', me.id]
        );
      }
      if (!swapId) throw new BizError(41001, '没有可请假的有效值日');
      return { swapId };
    }
  },

  listMine: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireBind(ctx);
      const pool = getPool();
      const cfg = await week.getConfig(pool, guard.classIdOf(ctx));
      const periods = week.periodMap(cfg);
      const [rows] = await pool.query(
        `SELECT sr.*, d.class_date, d.status AS dutyStatus, d.session_id, d.week,
                s.period AS sp, s.day_of_week, s.kind AS sessionKind, c.name AS courseName, c.room,
                mf.name AS fromName, mt.name AS toName, d.member_id AS dutyMemberId
           FROM swap_request sr
           JOIN duty d ON d.id = sr.duty_id
           JOIN session s ON s.id = d.session_id
           JOIN course c ON c.id = s.course_id
           JOIN member mf ON mf.id = sr.from_member
           LEFT JOIN member mt ON mt.id = sr.to_member
          WHERE sr.from_member = ? OR sr.to_member = ?
          ORDER BY sr.id DESC LIMIT 50`, [me.id, me.id]
      );
      // 临时调课后的真实节次（duty 表不含节次，需按 session_shift 解析）
      const shifts = await week.loadSessionShifts(pool, guard.classIdOf(ctx));
      return rows.map((r) => {
        const slot = week.resolveSlot(r.session_id, r.day_of_week, r.sp, r.week, shifts);
        const period = slot ? slot.period : r.sp;
        return {
          swapId: r.id,
          type: r.type,
          direction: r.from_member === me.id ? 'out' : 'in',
          dutyId: r.duty_id,
          dutyStatus: week.effectiveStatus({ status: r.dutyStatus, class_date: r.class_date, period }, periods),
          classDate: String(r.class_date).slice(0, 10),
          period,
          // CLEAN = 保洁课次（打扫 410）→ 前端显示「18点前」而不是「第 4 节」
          kind: r.sessionKind || 'COURSE',
          courseName: r.courseName,
          room: r.room || '',
          reason: r.reason,
          fromName: r.fromName,
          toName: r.toName || '',
          status: STATUS_TEXT[r.status] || r.status,
          createdAt: String(r.created_at).slice(0, 16),
          expireAt: String(r.expire_at).slice(0, 16)
        };
      });
    }
  },

  /**
   * 待确认的换班申请（超级管理员）。
   * 成员申请换人后落 PENDING_ADMIN，只有这里能看到「全班待我拍板」的申请。
   */
  pendingList: {
    auth: { scheduleAuth: true },
    handler: async (payload, ctx) => {
      const pool = getPool();
      // v0.7.25：超管默认看**全部班** —— 主页红点计数（duty.today）是全库口径，
      // 这里却按 classIdOf(ctx) 只看「当前班」，跨班申请（如测试班）在「我的」页永远查不到，
      // 红点也因此永远不灭。两处口径必须一致：待确认列表 = 待确认计数。
      // 显式传 classId 仍可只看单班。
      // 需求 D：生活委员（非超管）**只能看本班** —— 超管的「默认全库」口径不适用，
      // 且即便显式传 classId 也只认本班（classIdOf 对非超管恒为本班，不可伪造）。
      const me = ctx.member || ctx.realMember;
      const targetClass = guard.isSuper(me)
        ? (payload.classId ? Number(payload.classId) : null)
        : guard.classIdOf(ctx);
      const classFilter = targetClass ? 'AND d.class_id = ?' : '';
      const [rows] = await pool.query(
        `SELECT sr.*, d.class_date, d.status AS dutyStatus, d.session_id, d.week,
                d.class_id, s.period AS sp, s.day_of_week, s.kind AS sessionKind,
                c.name AS courseName, c.room, cl.name AS className,
                mf.name AS fromName, mt.name AS toName
           FROM swap_request sr
           JOIN duty d ON d.id = sr.duty_id
           JOIN session s ON s.id = d.session_id
           JOIN course c ON c.id = s.course_id
           JOIN class cl ON cl.id = d.class_id
           JOIN member mf ON mf.id = sr.from_member
           LEFT JOIN member mt ON mt.id = sr.to_member
          WHERE sr.status = 'PENDING_ADMIN' AND sr.type = 'SWAP' ${classFilter}
          ORDER BY sr.id DESC LIMIT 50`,
        targetClass ? [targetClass] : []
      );
      // 临时调课映射按班各自加载（跨班列表不能只载当前班的 shifts）
      const classIds = [...new Set(rows.map((r) => Number(r.class_id)))];
      const shiftMap = {};
      for (const cid of classIds) {
        shiftMap[cid] = await week.loadSessionShifts(pool, cid);
      }
      return rows.map((r) => {
        const slot = week.resolveSlot(r.session_id, r.day_of_week, r.sp, r.week, shiftMap[Number(r.class_id)] || []);
        return {
          swapId: r.id,
          dutyId: r.duty_id,
          classId: Number(r.class_id),
          className: r.className || '',
          classDate: String(r.class_date).slice(0, 10),
          period: slot ? slot.period : r.sp,
          kind: r.sessionKind || 'COURSE',
          courseName: r.courseName,
          room: r.room || '',
          reason: r.reason,
          fromMemberId: r.from_member,
          fromName: r.fromName,
          toMemberId: r.to_member,
          toName: r.toName || '',
          createdAt: String(r.created_at).slice(0, 16)
        };
      });
    }
  },

  /**
   * 确认换班：**由超级管理员处理**（agree=true 生效换班 / false 拒绝）。
   * 成员之间不再互相确认 —— 申请提交时状态即为 PENDING_ADMIN。
   * 生效后同样写一条 duty_reassign，管理员点错了也能一键还原。
   */
  confirm: {
    auth: { scheduleAuth: true },
    handler: async (payload, ctx) => {
      const me = guard.requireScheduleAuth(ctx);
      const swapId = Number(payload.swapId);
      const agree = !!payload.agree;
      const pool = getPool();
      const swap = await loadSwap(pool, swapId);
      if (!swap) throw new BizError(41001, '申请不存在');
      if (!swap.to_member) throw new BizError(41001, '该申请没有指定替补');
      // PENDING_PEER 是改造前的历史状态，一并兼容
      if (!['PENDING_PEER', 'PENDING_ADMIN'].includes(swap.status)) throw new BizError(41001, '该申请已处理');
      /* P1-6：读时过期 —— 超时的 PENDING_PEER 一律拒绝操作，并懒置 CANCELLED，
       * 不再依赖每小时定时任务扫库（PENDING_ADMIN 不受影响）。 */
      if (week.isSwapExpired(swap)) {
        await pool.query(
          "UPDATE swap_request SET status = 'CANCELLED' WHERE id = ? AND status = 'PENDING_PEER'", [swapId]
        );
        throw new BizError(41001, '该申请已超时，请重新发起换班');
      }
      // v0.7.25：按 duty_id 直接取，不再叠加 class_id = classIdOf(ctx) ——
      // 超管已过 guard.requireSuper（可跨班），原写法在「当前班 ≠ 申请所在班」时
      // 会 41001「原值日不存在」：列表修好后这里就成了第二个断点。
      const [duties] = await pool.query('SELECT * FROM duty WHERE id = ?', [swap.duty_id]);
      const duty = duties[0];
      if (!duty) throw new BizError(41001, '原值日不存在');
      // 需求 D：非超管（生活委员）只能处理**本班**申请。
      // 列表侧已按本班过滤，这里再卡一道 —— 否则可直接构造别班的 swapId 越权确认。
      if (!guard.isSuper(me) && Number(duty.class_id) !== guard.classIdOf(ctx)) {
        throw new BizError(40003, '只能处理本班的换班申请');
      }
      if (!agree) {
        await pool.query("UPDATE swap_request SET status = 'REJECTED' WHERE id = ?", [swapId]);
        return { status: 'REJECTED' };
      }
      const classDate = String(duty.class_date).slice(0, 10);
      // 生效：**原地换人**（与 schedule.reassign 同一套做法，一个课次只留一条值日记录）
      try {
        await pool.query(
          "UPDATE duty SET member_id = ?, source = 'MANUAL', status = 'PENDING', done_at = NULL WHERE id = ?",
          [swap.to_member, swap.duty_id]
        );
      } catch (e) {
        await pool.query("UPDATE swap_request SET status = 'REJECTED' WHERE id = ?", [swapId]);
        throw new BizError(41001, '对方该时段已有值日，无法换入');
      }
      /* 换班不碰 duty_count（口径见 requestSwap 处的注释）：只记 last_duty_at，轮转队列不动。 */
      await pool.query('UPDATE member SET last_duty_at = ? WHERE id = ?', [classDate, swap.to_member]);
      await pool.query(
        'INSERT INTO duty_log (duty_id, operator_id, action, from_member, to_member) VALUES (?,?,?,?,?)',
        [swap.duty_id, me.id, 'SWAP', swap.from_member, swap.to_member]
      );
      // 与 schedule.reassign 共用同一套换人记录，管理员在值日详情里可以「还原」
      const [rec] = await pool.query(
        `INSERT INTO duty_reassign (duty_id, new_duty_id, session_id, week, from_member, to_member, operator_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [swap.duty_id, swap.duty_id, duty.session_id, duty.week, swap.from_member, swap.to_member, me.id]
      );
      await pool.query("UPDATE swap_request SET status = 'DONE' WHERE id = ?", [swapId]);
      return { status: 'DONE', reassignId: rec.insertId };
    }
  },

  cancel: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireBind(ctx);
      const swapId = Number(payload.swapId);
      const pool = getPool();
      const swap = await loadSwap(pool, swapId);
      if (!swap) throw new BizError(41001, '申请不存在');
      if (swap.from_member !== me.id) throw new BizError(40003, '仅申请人可撤销');
      if (!['PENDING_PEER', 'PENDING_ADMIN'].includes(swap.status)) throw new BizError(41001, '当前状态不可撤销');
      // 若请假已即时生效，撤销时恢复值日
      if (swap.type === 'LEAVE') {
        await pool.query("UPDATE duty SET status = 'PENDING' WHERE id = ? AND status = 'LEAVE'", [swap.duty_id]);
        await pool.query("UPDATE leave_request SET status = 'CANCELLED' WHERE swap_id = ?", [swapId]);
      }
      await pool.query("UPDATE swap_request SET status = 'CANCELLED' WHERE id = ?", [swapId]);
      return {};
    }
  },

  /* ================= 1.0.5 需求④：班委「请假登记」 =================
   * 与本人请假（applyLeave）的三点差别：
   *   ① **代他人登记**（班委替本班学生）；
   *   ② **按日期区间**登记，不挑具体值日行（学生下周请假也能提前登记）；
   *   ③ 不写 swap_request —— 那是「本人申请」的载体，代登记不是学生本人的申请；
   *      且 swap_request.duty_id 是 NOT NULL，区间请假没有唯一 duty 可挂。
   * 值日侧：区间内状态为 PENDING/ONGOING 的行置 'LEAVE'（已完成/已请假的保持原状）。
   */

  /** 请假看板：某一天（默认今天）本班生效中的请假名单 + 计数（成员与分组页用） */
  leaveBoard: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      guard.requireLeaveView(ctx);
      const pool = getPool();
      const classId = await guard.resolveClassId(pool, ctx, payload);
      const date = normDate(payload.date) || week.todayStr();
      // 体验模式（guard.isDemoMember，与登录 demo 标记同源）：「常驻」= 去掉「仅今天生效」过滤，
      // 返回演示班全部请假记录（含过期/未来），否则演示者看不到过期请假，体验断裂（2026-11-12 需求）。
      const isDemo = await guard.isDemoMember(pool, ctx);
      const [rows] = await pool.query(
        `SELECT l.id AS leaveId, l.member_id AS memberId, l.start_date, l.end_date,
                l.start_time, l.end_time, l.periods, l.leave_image, l.reason,
                m.name, m.group_tag, m.student_no
           FROM leave_request l
           JOIN member m ON m.id = l.member_id
          WHERE l.class_id = ? AND l.status = 'APPROVED'
            ${isDemo ? '' : 'AND l.start_date <= ? AND l.end_date >= ?'}
            AND m.class_id = ? AND m.status <> 'DISABLED'
            AND m.group_tag <> 'X' AND ${notTest('m')}
          ORDER BY m.student_no`,
        isDemo ? [classId, classId] : [classId, date, date, classId]
      );
      /* ⚠️ 口径分层（2026-10-08 定，别再合并成一套）：
       *   list / stat = **日期口径**（今天有生效请假的全列，含已过时段半天假）
       *                —— 首页「x人请假」计数与弹层名单走它，数字恒等于行数（统计同源）；
       *   now         = **实时口径**（此刻真的在请假时段内）
       *                —— 只给「在位统计」用（在位 = 名册 − now.leave）。 */
      const clock = week.nowHHmm();
      const list = rows.map(r => ({
        leaveId: Number(r.leaveId),
        memberId: Number(r.memberId),
        name: r.name,
        groupTag: r.group_tag,
        seq: String(r.student_no || '').slice(-2),
        // 🔴 完整学号（2026-10-09 用户实拍「课堂情况里只有 xxx请假，前面没有学号」）：
        //    SQL 早就选了 `m.student_no`，但**映射时漏了这个字段** ⇒ 前端
        //    `String(x.studentNo || '')` 拿到空串 ⇒ 复制出去变成「郝鹏杰请假」。
        //    ⚠️ `seq`（后两位）不能顶替 —— 模板要的是完整学号（形如 000000000056）。
        studentNo: String(r.student_no || ''),
        startDate: week.dateStr(r.start_date),
        endDate: week.dateStr(r.end_date),
        startTime: normTime(r.start_time),
        endTime: normTime(r.end_time),
        periods: parsePeriods(r.periods),
        // 事由（课堂情况弹层按公假/请假分列要用）；老记录无 reason 时按「请假」兜底
        reason: r.reason || '',
        hasImage: !!r.leave_image,
        image: r.leave_image || ''
      }));
      const nowList = list.filter(x => inLeaveWindow(x, clock, date));
      return {
        date,
        list,
        stat: {
          leave: list.length,
          leaveA: list.filter(x => x.groupTag === 'A').length,
          leaveB: list.filter(x => x.groupTag === 'B').length
        },
        now: {
          leave: nowList.length,
          leaveA: nowList.filter(x => x.groupTag === 'A').length,
          leaveB: nowList.filter(x => x.groupTag === 'B').length
        }
      };
    }
  },

  /**
   * 首页请假卡 / 辅导员各班汇总（1.0.5 追加，需求①②）：
   *   · 辅导员（X 组）→ { mode:'counselor', classes:[{classId, className, leave}] }（其绑定范围内每班今日请假数）
   *   · 其它身份（班委 / 超管 / 学生）→ { mode:'class', classId, className, date, list, stat }（本班今日请假）
   * 权限 = requireLeaveView（辅导员可读不可写）；班级隔离走 resolveClassId。
   * 注意：本接口**只给汇总/查看**，登记与撤销仍是 addLeave / cancelLeave。
   */
  leaveSummary: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireLeaveView(ctx);
      const pool = getPool();
      // 体验模式（与登录 demo 同源）：常驻 = 去掉「仅今天生效」过滤，返回演示班全部请假记录。
      const isDemo = await guard.isDemoMember(pool, ctx);
      const date = normDate(payload.date) || week.todayStr();
      if (guard.isCounselor(me)) {
        const ids = await guard.staffClassIds(pool, me);
        // ⚠️ 各班汇总走**实时口径**（此刻真在请假的人）—— 与在位统计同一套口径；
        //    日期口径只给「名单 + 撤销」用（leaveBoard / leaveHistory）。
        const clock = week.nowHHmm();
        const classes = [];
        for (const cid of ids) {
          const [c] = await pool.query('SELECT name FROM `class` WHERE id = ?', [cid]);
          const [r] = await pool.query(
            /* v1.0.8.77：补 start_date/end_date —— 跨天连续判定要按「今天落在首/中/末哪天」
               分别卡边界，缺日期列会退化成单日口径。 */
            `SELECT l.start_date, l.end_date, l.start_time, l.end_time, l.periods
               FROM leave_request l JOIN member m ON m.id = l.member_id
              WHERE l.class_id = ? AND l.status = 'APPROVED' ${isDemo ? '' : 'AND l.start_date <= ? AND l.end_date >= ?'}
                AND m.group_tag <> 'X' AND ${notTest('m')}`,
            isDemo ? [cid] : [cid, date, date]
          );
          // 实时口径：此刻真在请假时段内（跨天按首/中/末日连续判定，需传 date）
          const n = r.filter(x => inLeaveWindow(x, clock, date)).length;
          classes.push({ classId: cid, className: c.length ? c[0].name : ('班级' + cid), leave: n });
        }
        return { mode: 'counselor', date, classes };
      }
      const classId = await guard.resolveClassId(pool, ctx, {});
      const [cl] = await pool.query('SELECT name FROM `class` WHERE id = ?', [classId]);
      const [rows] = await pool.query(
        `SELECT l.id AS leaveId, l.member_id AS memberId, l.start_date, l.end_date,
                l.start_time, l.end_time, l.periods, l.leave_image, l.reason,
                m.name, m.group_tag, m.student_no
           FROM leave_request l
           JOIN member m ON m.id = l.member_id
          WHERE l.class_id = ? AND l.status = 'APPROVED'
            ${isDemo ? '' : 'AND l.start_date <= ? AND l.end_date >= ?'}
            AND m.class_id = ? AND m.status <> 'DISABLED'
            AND m.group_tag <> 'X' AND ${notTest('m')}
          ORDER BY m.student_no`,
        isDemo ? [classId, classId] : [classId, date, date, classId]
      );
      const clock2 = week.nowHHmm();
      const list = rows.map(r => ({
        leaveId: Number(r.leaveId),
        memberId: Number(r.memberId),
        name: r.name,
        groupTag: r.group_tag,
        seq: String(r.student_no || '').slice(-2),
        startDate: week.dateStr(r.start_date),
        endDate: week.dateStr(r.end_date),
        startTime: normTime(r.start_time),
        endTime: normTime(r.end_time),
        periods: parsePeriods(r.periods),
        // 事由（课堂情况弹层按公假/请假分列要用）；老记录无 reason 时按「请假」兜底
        reason: r.reason || '',
        hasImage: !!r.leave_image,
        image: r.leave_image || ''
      }));
      const nowList = list.filter(x => inLeaveWindow(x, clock2, date));
      return {
        mode: 'class',
        classId,
        className: cl.length ? cl[0].name : '',
        date,
        list,
        stat: {
          leave: list.length,
          leaveA: list.filter(x => x.groupTag === 'A').length,
          leaveB: list.filter(x => x.groupTag === 'B').length
        },
        now: {
          leave: nowList.length,
          leaveA: nowList.filter(x => x.groupTag === 'A').length,
          leaveB: nowList.filter(x => x.groupTag === 'B').length
        }
      };
    }
  },

  addLeave: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireLeaveRegister(ctx);
      const classId = guard.classIdOf(ctx);
      const pool = getPool();
      const memberId = Number(payload.memberId);
      const startDate = normDate(payload.startDate);
      const endDate = normDate(payload.endDate);
      if (!memberId || !startDate || !endDate) throw new BizError(41001, '请选择同学与请假日期');
      if (endDate < startDate) throw new BizError(41001, '结束日期不能早于开始日期');
      if (spanDays(startDate, endDate) > LEAVE_MAX_DAYS) throw new BizError(41001, '单次请假最多 ' + LEAVE_MAX_DAYS + ' 天');
      // 请假 v2（2026-11-02 升级）：多时段。periods 权威（空=全天），派生 start/end 仅兼容。
      const periods = normPeriods(payload.periods);
      const tp = periodsToTime(periods);
      // 请假事由（与本人申请同口径）：白名单外一律 OTHER；OTHER 必须带手填说明（前端拦 + 此处双拦）
      const reason = LEAVE_REASONS.includes(payload.reason) ? payload.reason : 'OTHER';
      const reasonNote = reason === 'OTHER' ? String(payload.reasonNote || '').trim().slice(0, 30) : '';
      if (reason === 'OTHER' && !reasonNote) throw new BizError(41001, '请填写事由说明');
      // 目标必须是本班在读**学生**（教职工 / 测试账号 / 已停用一律拒绝）
      const [ms] = await pool.query(
        "SELECT id FROM member WHERE id = ? AND class_id = ? AND status <> 'DISABLED' AND group_tag <> 'X' AND " + notTest(''),
        [memberId, classId]
      );
      if (!ms.length) throw new BizError(41003, '只能给本班在读学生登记请假');
      // 幂等：同人同区间**同时段**已生效 → 直接返回（重复提交不重复写，避免 BASH 重试/连点造成双写）
      // ⚠️ 时段必须一起比：只比日期会让「整天假」和「半天假」互相吞掉（半天假登记不进去）
      const [dup] = await pool.query(
        "SELECT id FROM leave_request WHERE class_id = ? AND member_id = ? AND status = 'APPROVED' " +
        "AND start_date = ? AND end_date = ? AND IFNULL(periods,'') = ? AND source = 'register'",
        [classId, memberId, startDate, endDate, periods.join(',')]
      );
      if (dup.length) return { leaveId: Number(dup[0].id), affected: 0, existed: true };
      const affected = await markDutiesLeave(pool, classId, memberId, startDate, endDate, me.id);
      const [ins] = await pool.query(
        "INSERT INTO leave_request (class_id, member_id, start_date, end_date, start_time, end_time, periods, status, source, reason, reason_note) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, 'APPROVED', 'register', ?, ?)",
        [classId, memberId, startDate, endDate, tp.start, tp.end, periods.join(','), reason, reasonNote || null]
      );
      console.log(JSON.stringify({ fn: 'adjust', action: 'addLeave', by: me.id, target: memberId, startDate, endDate, periods: periods.join(','), reason, affected }));
      return { leaveId: Number(ins.insertId), affected };
    }
  },

  /** 撤销代登记的请假：置 CANCELLED，并恢复**不被其它请假覆盖**的值日（对称） */
  cancelLeave: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireLeaveRegister(ctx);
      const classId = guard.classIdOf(ctx);
      const leaveId = Number(payload.leaveId);
      if (!leaveId) throw new BizError(41001, '参数错误');
      const pool = getPool();
      const [lr] = await pool.query('SELECT * FROM leave_request WHERE id = ? AND class_id = ?', [leaveId, classId]);
      const leave = lr[0];
      if (!leave) throw new BizError(41004, '请假记录不存在');
      if (leave.status !== 'APPROVED') throw new BizError(41001, '该请假已撤销');
      // 请假 v2：cancelled_at 是「假条图片归档」的第二个起点（撤销即归档、+7 天清除）
      await pool.query("UPDATE leave_request SET status = 'CANCELLED', cancelled_at = ? WHERE id = ?", [week.nowStamp(), leaveId]);
      const from = week.dateStr(leave.start_date);
      const to = week.dateStr(leave.end_date);
      const [duties] = await pool.query(
        "SELECT id, class_date FROM duty WHERE class_id = ? AND member_id = ? AND status = 'LEAVE' AND class_date BETWEEN ? AND ?",
        [classId, leave.member_id, from, to]
      );
      let restored = 0;
      for (const d of duties) {
        const date = week.dateStr(d.class_date);
        // 同一天若仍被**另一条生效请假**覆盖（例如学生本人也请过）→ 不恢复，
        // 否则「撤一条」会把另一条请假的效力一起抹掉。
        const [other] = await pool.query(
          "SELECT id FROM leave_request WHERE class_id = ? AND member_id = ? AND status = 'APPROVED' AND start_date <= ? AND end_date >= ? LIMIT 1",
          [classId, leave.member_id, date, date]
        );
        if (other.length) continue;
        await pool.query("UPDATE duty SET status = 'PENDING' WHERE id = ? AND status = 'LEAVE'", [d.id]);
        await pool.query('INSERT INTO duty_log (duty_id, operator_id, action, from_member) VALUES (?,?,?,?)',
          [d.id, me.id, 'CANCEL', leave.member_id]);
        restored++;
      }
      console.log(JSON.stringify({ fn: 'adjust', action: 'cancelLeave', by: me.id, leaveId, restored }));
      return { restored };
    }
  },

  /* ============ 请假 v2（2026-10-08）：历史记录 + 假条图片 ============ */

  /**
   * 历史请假记录（登记弹层「历史」tab 用）。
   *   · 权限 = requireLeaveView（班委 / 超管 / 辅导员；**辅导员只读**，无撤销/传图）
   *   · **含已撤销**（用户定：只要添加过就列入），状态三态：进行中 / 已结束 / 已撤销
   *     （今天还没开始的未来请假 = 未开始）
   *   · **排序（2026-10-08 用户定）**：先按**开始日期倒序**，同一天再按**序号从大到小**
   *     —— 原来是 `l.id DESC`（= 登记先后），同一天的人被登记顺序打散，
   *     看着「乱的」。序号 = `student_no` 后两位（与前端 `seq` 同一口径），
   *     所以排序键必须写 `RIGHT(m.student_no,2)`，不能在前端排（分页/100 条截断会错位）。
   *     末尾补 `l.id DESC` 兜同日同时同序号的并列，保证分页稳定。
   *   · 倒序 **300** 条、不做筛选（用户定）：日期分类 + 日期区间筛选 + 人员搜索/筛选
   *     全部在**前端**做（本地产物即时出结果，不等网络）⇒ 一次拉够本学期量即可。
   *     300 是「拉到够用」与「包不过大」的折中；真要更早的记录再加分页，勿静默截断。
   *   · 假条图片只回 fileID，前端批量换临时链接；附归档态与「N 天后清除」倒计时
   *   · 额外回 `today`（后端时钟），前端算「近 7 天 / 近 30 天」快捷时段用它当日基准，
   *     不让前端自己取日期 —— 跨零点时两者会错开一天。
   * 班级隔离走 resolveClassId（辅导员可看自己带的班）。
   */
  leaveHistory: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      guard.requireLeaveView(ctx);
      const pool = getPool();
      const classId = await guard.resolveClassId(pool, ctx, payload);
      const [rows] = await pool.query(
        `SELECT l.id AS leaveId, l.member_id AS memberId, l.start_date, l.end_date,
                l.start_time, l.end_time, l.periods, l.reason, l.reason_note,
                l.leave_image, l.status, l.created_at, l.cancelled_at,
                m.name, m.group_tag, m.student_no
           FROM leave_request l
           JOIN member m ON m.id = l.member_id
          WHERE l.class_id = ? AND l.status IN ('APPROVED','CANCELLED')
            AND m.class_id = ? AND m.status <> 'DISABLED'
            AND m.group_tag <> 'X' AND ${notTest('m')}
          ORDER BY l.start_date DESC, RIGHT(m.student_no, 2) DESC, l.id DESC LIMIT 300`,
        [classId, classId]
      );
      const today = week.todayStr();
      // ⚠️ 状态判定必须**比时刻**而不只是比日期（2026-10-09 用户实拍）：
      //    上午 08:10-09:50 的假，到下午看仍是「进行中」—— 只比 `today > end` 的话，
      //    end 与today 同日 ⇒ 永远落在 ONGOING 分支里，而用户要的是「时段过了 = 已结束」。
      //    这与首页请假卡的实时数字（`now` 口径，见 leaveBoard）**必须一致**，
      //    否则两处打架：卡片说 0 人请假、列表说有人进行中。
      // ⚠️ 真名是 `week.nowHHmm()`（**没有** clockNow；上一版写成 `week.clockNow` 时
      //    因为加了 `if (clock)` 保护而**静默失效**：状态永远走不到时刻判定那一步，
      //    表现为「改了没效果」。所以凡是自己新起的名字，grep 核实过再用。
      const clock = week.nowHHmm();
      const list = rows.map((r) => {
        const start = week.dateStr(r.start_date);
        const end = week.dateStr(r.end_date);
        // 状态由「当前时刻 vs 区间」现算，不存列：请假结束是时间推移的自然结果
        let state = 'ONGOING';
        if (r.status === 'CANCELLED') {
          state = 'CANCELLED';
        } else if (today > end) {
          // 区间已整体过去（跨天假也算结束）
          state = 'ENDED';
        } else if (today < start) {
          state = 'UPCOMING';
        } else if (clock) {
          // 🔴 **今天之内**的假：必须拿时刻比，否则上午的假下午仍显示「进行中」。
          //    `inLeaveWindow` 对「无时段」（start/end_time 为 NULL，即整天假）直接返回 true
          //    ⇒ 整天假保持 ONGOING，这是对的（整天假没有结束的那一刻）。
          if (inLeaveWindow(r, clock, today)) {
            state = 'ONGOING';
          } else {
            // 时段已过：对用户只呈现「已结束」（课表视角：上午那节课已经上了）。
            // ⚠️ 尚未开始（现在 < 开始时刻）⇒ UPCOMING，别一律ENDED。
            state = clock < normTime(r.start_time) ? 'UPCOMING' : 'ENDED';
          }
        }
        const arc = imageArchiveState(r, today);
        return {
          leaveId: Number(r.leaveId),
          memberId: Number(r.memberId),
          name: r.name,
          groupTag: r.group_tag,
          seq: String(r.student_no || '').slice(-2),
          // 全学号：前端人员搜索要能按学号找（seq 只有后两位，短号搜不全）
          studentNo: String(r.student_no || ''),
          startDate: start,
          endDate: end,
          startTime: normTime(r.start_time),
          endTime: normTime(r.end_time),
          periods: parsePeriods(r.periods),
          // 2026-12-02 需求①：历史记录可编辑，回填事由给编辑弹层（白名单外按 OTHER + 老数据空串兜底）
          reason: LEAVE_REASONS.includes(r.reason) ? r.reason : 'OTHER',
          reasonNote: String(r.reason_note || ''),
          state,
          hasImage: !!r.leave_image,
          image: r.leave_image || '',
          imageArchived: arc.archived,
          clearInDays: arc.clearInDays,
          createdAt: String(r.created_at || '').slice(0, 16)
        };
      });
      return { list, today };
    }
  },

  /**
   * 2026-12-02 需求①：有请假登记权的人（班委 / 超管）在「成员 → 请假登记 → 历史」tab
   * 点某条记录，改日期 / 时段 / 事由（公假 / 病假 / 事假 / 其他）。
   *   · 权限 = requireLeaveRegister（与 addLeave / cancelLeave 同口径；辅导员只读，无编辑权）
   *   · 班级隔离：记录必须属于当前 classId（辅导员按班查看也改不了别的班）
   *   · **不改 status** —— 撤销状态不能靠编辑绕过；只改 APPROVED 记录（CANCELLED 不给编辑）
   *   · 日期区间变化 → 先恢复旧区间里被本条覆盖的 LEAVE，再按新区间重标（避免只增不减留脏标记）
   *   · 时段只改 start/end_time 兼容列（duty 标记只看日期，不受时段影响）
   *   · 事由白名单外 OTHER；OTHER 必须带手填说明（与 addLeave 双拦同口径）
   */
  leaveHistEdit: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireLeaveRegister(ctx);
      const classId = guard.classIdOf(ctx);
      const pool = getPool();
      const leaveId = Number(payload.leaveId);
      if (!leaveId) throw new BizError(41001, '缺少请假记录 id');

      // 班级隔离 + 只改生效记录（已撤销的不给编辑，避免绕过撤销语义）
      const [lr] = await pool.query(
        'SELECT * FROM leave_request WHERE id = ? AND class_id = ? AND status = ?',
        [leaveId, classId, 'APPROVED']
      );
      const leave = lr[0];
      if (!leave) throw new BizError(41004, '请假记录不存在或已撤销');

      const oldStart = week.dateStr(leave.start_date);
      const oldEnd = week.dateStr(leave.end_date);
      const startDate = normDate(payload.startDate) || oldStart;
      const endDate = normDate(payload.endDate) || oldEnd;
      if (endDate < startDate) throw new BizError(41001, '结束日期不能早于开始日期');
      if (spanDays(startDate, endDate) > LEAVE_MAX_DAYS) throw new BizError(41001, '单次请假最多 ' + LEAVE_MAX_DAYS + ' 天');

      // 目标成员必须仍是本班在读学生（历史里的老成员可能已调班/停用）
      const [ms] = await pool.query(
        "SELECT id FROM member WHERE id = ? AND class_id = ? AND status <> 'DISABLED' AND group_tag <> 'X' AND " + notTest(''),
        [leave.member_id, classId]
      );
      if (!ms.length) throw new BizError(41003, '该成员已不在本班，不能编辑其请假');

      // 时段（periods 权威，空=全天；未提供时沿用旧值）
      const periods = payload.periods === undefined
        ? parsePeriods(leave.periods)
        : normPeriods(payload.periods);
      const tp = periodsToTime(periods);
      const reason = LEAVE_REASONS.includes(payload.reason) ? payload.reason : 'OTHER';
      const reasonNote = reason === 'OTHER' ? String(payload.reasonNote || '').trim().slice(0, 30) : '';
      if (reason === 'OTHER' && !reasonNote) throw new BizError(41001, '选「其他」请填写事由说明');

      await pool.query(
        'UPDATE leave_request SET start_date = ?, end_date = ?, start_time = ?, end_time = ?, periods = ?, reason = ?, reason_note = ? WHERE id = ?',
        [startDate, endDate, tp.start, tp.end, periods.join(','), reason, reasonNote || null, leaveId]
      );

      // 日期区间变了：恢复旧区间里被本条覆盖的 LEAVE（若仍被另一条生效假覆盖则不动），再按新区间重标
      let restored = 0, affected = 0;
      if (oldStart !== startDate || oldEnd !== endDate) {
        const from = [oldStart, startDate].sort()[0];
        const to = [oldEnd, endDate].sort()[1];
        const [duties] = await pool.query(
          "SELECT id, class_date FROM duty WHERE class_id = ? AND member_id = ? AND status = 'LEAVE' AND class_date BETWEEN ? AND ?",
          [classId, leave.member_id, from, to]
        );
        for (const d of duties) {
          const date = week.dateStr(d.class_date);
          const [other] = await pool.query(
            "SELECT id FROM leave_request WHERE class_id = ? AND member_id = ? AND status = 'APPROVED' AND id <> ? AND start_date <= ? AND end_date >= ? LIMIT 1",
            [classId, leave.member_id, leaveId, date, date]
          );
          if (!other.length) {
            await pool.query("UPDATE duty SET status = 'PENDING' WHERE id = ? AND status = 'LEAVE'", [d.id]);
            await pool.query('INSERT INTO duty_log (duty_id, operator_id, action, from_member) VALUES (?,?,?,?)',
              [d.id, me.id, 'LEAVE_EDIT_RESTORE', leave.member_id]);
            restored++;
          }
        }
        affected = await markDutiesLeave(pool, classId, leave.member_id, startDate, endDate, me.id);
      }
      console.log(JSON.stringify({ fn: 'adjust', action: 'leaveHistEdit', by: me.id, leaveId,
        from: oldStart + '~' + oldEnd, to: startDate + '~' + endDate, periods: periods.join(','), reason, restored, affected }));
      return { leaveId, restored, affected, dateChanged: oldStart !== startDate || oldEnd !== endDate };
    }
  },

  /**
   * 假条图片上传（登记**之后**补传，覆盖式单张）。
   *   · 权限 = requireLeaveRegister（仅班委 / 超管；辅导员与同学都不能传）
   *   · 只接云存储 fileID（前端已直传完毕），不接二进制 —— 云函数绑 VPC 拉云存储极慢
   *   · 换图时**顺手删掉旧文件**，否则云存储只涨不减
   * ⚠️ 内容安全：与「通知配图」（notice_msg.images）同口径 —— 那一处也没走送审，
   *    这里保持一致（要加就两边一起加，别只加一处）。
   */
  leaveImageSet: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireLeaveRegister(ctx);
      const classId = guard.classIdOf(ctx);
      const pool = getPool();
      const leaveId = Number(payload.leaveId);
      const fileId = String(payload.fileId || '').slice(0, 128);
      if (!leaveId) throw new BizError(41001, '参数错误');
      if (fileId.indexOf('cloud://') !== 0) throw new BizError(41001, '图片上传失败，请重试');
      const [lr] = await pool.query(
        'SELECT id, leave_image FROM leave_request WHERE id = ? AND class_id = ?', [leaveId, classId]
      );
      if (!lr.length) throw new BizError(41004, '请假记录不存在');
      const old = lr[0].leave_image || '';
      await pool.query('UPDATE leave_request SET leave_image = ? WHERE id = ?', [fileId, leaveId]);
      if (old && old !== fileId) {
        try { await cloud.deleteFile({ fileList: [old] }); } catch (e) { /* 旧图删不掉不影响新图 */ }
      }
      console.log(JSON.stringify({ fn: 'adjust', action: 'leaveImageSet', by: me.id, leaveId }));
      return { leaveId, fileId };
    }
  },

  /**
   * 删除**已撤销**的请假记录（2026-10-09 需求：历史 tab 里清掉撤销过的条目）。
   *
   * ⚠️ 这是**物理删除、不可恢复**，比撤销更重，所以口径收得比撤销更紧：
   *   · 权限 = `requireLeaveRegister`（超管 + 班委）—— 与 `cancelLeave` **同一套**，
   *     不另造（另造必然与撤销权限漂移）。辅导员只有 `requireLeaveView`（只读）⇒ 不给。
   *   · **只允许删 `CANCELLED`**：`ONGOING` / `ENDED` / `UPCOMING` 一律拒。
   *     为什么只给已撤销：① 已撤销的值日**已经在 cancelLeave 里恢复过**（LEAVE→PENDING），
   *       删它不会影响值日；② 生效中/已结束的记录是「曾发生过」的证据，
   *       而已撤销的记录留着只会污染历史列表（用户实拍：一条已撤销的挂在最上面）。
   *
   * ⚠️ 连带删掉假条图片（用户 2026-10-09 定）：否则云存储只涨不减 ——
   *   注意这里的假条**已经过了归档期**（撤销即归档、+7 天物理清除，见 imageArchiveState），
   *   留着就是纯垃圾。删不掉不报错（与 leaveImageSet 的旧图删不掉同款处理）。
   *
   * ⚠️ 班级隔离：`WHERE id = ? AND class_id = ?` —— 跨班传 id 一律「记录不存在」。
   */
  leaveDelete: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireLeaveRegister(ctx);
      const classId = guard.classIdOf(ctx);
      const leaveId = Number(payload.leaveId);
      if (!leaveId) throw new BizError(41001, '参数错误');
      const pool = getPool();
      const [lr] = await pool.query(
        'SELECT id, member_id, status, leave_image FROM leave_request WHERE id = ? AND class_id = ?',
        [leaveId, classId]
      );
      if (!lr.length) throw new BizError(41004, '请假记录不存在');
      const row = lr[0];
      // 🔴 判据极性 = 「**只有已撤销能删**」。这里写成 !== CANCELLED 就拒，
      //    将来若新增状态（如 PENDING 审批中）也自动被挡住，不必改这里。
      if (row.status !== 'CANCELLED') throw new BizError(41001, '只能删除已撤销的请假记录');
      await pool.query('DELETE FROM leave_request WHERE id = ? AND class_id = ?', [leaveId, classId]);
      const fileId = row.leave_image || '';
      if (fileId) {
        try { await cloud.deleteFile({ fileList: [fileId] }); } catch (e) { /* 删不掉不影响记录已删 */ }
      }
      console.log(JSON.stringify({
        fn: 'adjust', action: 'leaveDelete', by: me.id, leaveId,
        memberId: row.member_id, hadImage: !!fileId
      }));
      return { leaveId };
    }
  },

  /**
   * 本人删除自己的请假申请（2026-12-02 需求：我的申请侧滑删除）。
   * 与 leaveDelete（班委清理已撤销记录）是两条线，权限与状态口径都不同，不复用：
   *   · 权限 = needBind + WHERE member_id = me.id（普通成员只能删自己的，跨人/跨班一律查无）
   *   · 状态 = PENDING / REJECTED / CANCELLED 可删；APPROVED 拒
   *     （通过后已把值日标 LEAVE，删记录会断掉「为何没值日」的证据链）
   *   · 物理删除 + 连带删假条图 ⇒ 前端必须二次确认（同通知删除口径）
   */
  leaveMyDelete: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireBind(ctx);
      const classId = guard.classIdOf(ctx);
      const leaveId = Number(payload.leaveId);
      if (!leaveId) throw new BizError(41001, '参数错误');
      const pool = getPool();
      const [lr] = await pool.query(
        'SELECT id, member_id, status, leave_image FROM leave_request WHERE id = ? AND class_id = ? AND member_id = ?',
        [leaveId, classId, me.id]
      );
      if (!lr.length) throw new BizError(41004, '请假记录不存在');
      const row = lr[0];
      if (row.status === 'APPROVED') throw new BizError(41001, '已通过的申请不能删除');
      await pool.query(
        'DELETE FROM leave_request WHERE id = ? AND class_id = ? AND member_id = ?',
        [leaveId, classId, me.id]
      );
      const fileId = row.leave_image || '';
      if (fileId) {
        try { await cloud.deleteFile({ fileList: [fileId] }); } catch (e) { /* 删不掉不影响记录已删 */ }
      }
      console.log(JSON.stringify({
        fn: 'adjust', action: 'leaveMyDelete', by: me.id, leaveId, status: row.status
      }));
      return { leaveId };
    }
  },

  /* ================= 2026-11-02 需求②：成员自申请 + 审批 =================
   * 与班委代登记（addLeave，即时生效）两条线共用一张 leave_request 表，用 source 区分：
   *   · source='register'  → 班委/超管代登记，即时 APPROVED（见 addLeave）
   *   · source='apply'     → 成员自申请，落 PENDING，由班长/副班长/超管审批
   * 审批：单级、任一审批人（班长兼团支书 / 副班长 / 超管）通过即生效；驳回可重提。 */

  /**
   * 成员自申请请假：填日期区间 + 多时段 + 可选假条，落 PENDING，由本班审批人审批。
   * 仅本人可提交（memberId 强制 = 本人）；不立即标记值日（审批通过才标记，见 leaveApprove）。
   * 提交后通知本班审批人（班长/副班长 + 超管）。
   */
  leaveApply: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireBind(ctx);
      const classId = guard.classIdOf(ctx);
      const pool = getPool();
      const startDate = normDate(payload.startDate);
      const endDate = normDate(payload.endDate);
      if (!startDate || !endDate) throw new BizError(41001, '请选择请假日期');
      if (endDate < startDate) throw new BizError(41001, '结束日期不能早于开始日期');
      if (spanDays(startDate, endDate) > LEAVE_MAX_DAYS) throw new BizError(41001, '单次请假最多 ' + LEAVE_MAX_DAYS + ' 天');
      const periods = normPeriods(payload.periods);
      const tp = periodsToTime(periods);
      const reason = LEAVE_REASONS.includes(payload.reason) ? payload.reason : 'OTHER';
      // 「其他」的手填说明现在**必填**（2026-11-18 收紧，与请假登记同口径）：前端拦一次，后端再拦一次。
      // 非 OTHER 时一律丢弃，不落库。
      const reasonNote = reason === 'OTHER' ? String(payload.reasonNote || '').trim().slice(0, 30) : '';
      if (reason === 'OTHER' && !reasonNote) throw new BizError(41001, '请填写事由说明');
      // 假条必传（2026-11-03 需求②）：前端拦一次，后端再拦一次——绕过界面直调云函数也必须带图
      const fileId = String(payload.fileId || '').slice(0, 128);
      if (!fileId) throw new BizError(41001, '请上传假条照片');
      if (fileId.indexOf('cloud://') !== 0) throw new BizError(41001, '假条图片上传失败，请重试');
      // 幂等：同人同区间同段已存在 apply 记录 → 直接返回（避免连点/重试双写）
      const [dup] = await pool.query(
        "SELECT id, status FROM leave_request WHERE class_id = ? AND member_id = ? AND start_date = ? AND end_date = ? AND IFNULL(periods,'') = ? AND source = 'apply' AND status IN ('PENDING','APPROVED')",
        [classId, me.id, startDate, endDate, periods.join(',')]
      );
      if (dup.length) return { leaveId: Number(dup[0].id), existed: true, status: dup[0].status };
      const [ins] = await pool.query(
        "INSERT INTO leave_request (class_id, member_id, start_date, end_date, start_time, end_time, periods, status, source, reason, reason_note, leave_image, applied_by) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', 'apply', ?, ?, ?, ?)",
        [classId, me.id, startDate, endDate, tp.start, tp.end, periods.join(','), reason, reasonNote || null, fileId, me.id]
      );
      const leaveId = Number(ins.insertId);
      // 审批人 = 本班班长兼团支书 / 副班长（在职、非教职工、有 openid）
      //        + 后台单独授予审批权者（approve_perm=1，2026-12-02）
      //        + 超管（不限班）。⚠️ 单独授权位必须与 guard.hasApprovePerm 同口径，
      //        否则后台勾了权的人能在小程序审批、却收不到待审批通知。
      const [approvers] = await pool.query(
        "SELECT id FROM member WHERE ((group_tag <> 'X' AND status = 'ACTIVE' AND " +
        "(position IN ('班长兼团支书','副班长') OR approve_perm = 1)) OR (role = 'ADMIN' AND is_super = 1)) " +
        "AND openid IS NOT NULL AND student_no NOT LIKE '0000000000%' AND (class_id = ? OR (role = 'ADMIN' AND is_super = 1))",
        [classId]
      );
      const spanText = startDate + (endDate !== startDate ? '~' + endDate : '');
      await notifyMembers(pool, {
        classId, publisherId: me.id,
        title: '请假待审批',
        content: (me.name || '某同学') + ' 申请请假（' + spanText + ' ' + periodsText(periods) + '），请审批。',
        memberIds: approvers.map(r => Number(r.id)),
        linkName: 'leave:' + leaveId
      });
      console.log(JSON.stringify({ fn: 'adjust', action: 'leaveApply', by: me.id, classId, leaveId, periods: periods.join(',') }));
      return { leaveId, existed: false, status: 'PENDING' };
    }
  },

  /**
   * 2026-12-01 方案3：本人指定区间内「已发布且当前有效」的值日/课前演讲冲突。
   * 只读软预警：memberId 强制取当前登录人，不能查别人；未发布周一律不返回。
   */
  leaveScheduleConflicts: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireBind(ctx);
      const startDate = normDate(payload.startDate);
      const endDate = normDate(payload.endDate);
      if (!startDate || !endDate) throw new BizError(41001, '请选择请假日期');
      if (endDate < startDate) throw new BizError(41001, '结束日期不能早于开始日期');
      if (spanDays(startDate, endDate) > LEAVE_MAX_DAYS) throw new BizError(41001, '查询区间过长');
      const tuple = { memberId: me.id, startDate, endDate };
      const pool = getPool();
      const map = await queryPublishedConflicts(pool, guard.classIdOf(ctx), [tuple]);
      return Object.assign({ startDate, endDate }, conflictSummaryOf(map, tuple));
    }
  },

  /**
   * 审批成员请假申请：班长/副班长/超管，单级任一通过即生效。
   *   agree=true  → APPROVED + 标记区间内值日 LEAVE + 通知申请人
   *   agree=false → REJECTED + 通知申请人
   * 已处理过（非 PENDING）的记录原样返回当前状态（幂等，防重复审批把值日又标一遍）。
   * 2026-11-30：状态翻转用 `UPDATE ... WHERE status='PENDING'` 做原子闸门，确保并发/重试
   * 只有一个请求发通知、标值日；另一个拿 already 返回，不再产生无对应请假数据的孤儿通知。
   */
  leaveApprove: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireBind(ctx);
      if (!guard.isLeaveApprover(me)) throw new BizError(40003, '仅班长、副班长或超管可审批请假');
      const leaveId = Number(payload.leaveId);
      const agree = !!payload.agree;
      if (!leaveId) throw new BizError(41001, '参数错误');
      const pool = getPool();
      const [lr] = await pool.query('SELECT * FROM leave_request WHERE id = ?', [leaveId]);
      const leave = lr[0];
      if (!leave) throw new BizError(41004, '请假申请不存在');
      // 班级隔离：非超管只能审批本班申请（防越权审别班）
      if (!guard.isSuper(me) && Number(leave.class_id) !== guard.classIdOf(ctx)) {
        throw new BizError(40003, '只能审批本班的请假申请');
      }
      if (leave.status !== 'PENDING') {
        return { status: leave.status, already: true };
      }
      const classId = Number(leave.class_id);
      const memberId = Number(leave.member_id);
      const startDate = week.dateStr(leave.start_date);
      const endDate = week.dateStr(leave.end_date);
      const spanText = startDate + (endDate !== startDate ? '~' + endDate : '');
      if (agree) {
        /* 并发幂等（2026-11-30）：上面 SELECT 到条件 UPDATE 之间有窗口，快速连点/网络重试
         * 会让两个请求都读到 PENDING ⇒ 都标值日、都发通知。用带状态条件的 UPDATE 做原子闸门：
         * 只有命中的那一个继续写副作用，另一个按 already 返回，不再产生第二条通知。 */
        const [upd] = await pool.query(
          "UPDATE leave_request SET status = 'APPROVED', approved_by = ?, approved_at = NOW() WHERE id = ? AND status = 'PENDING'",
          [me.id, leaveId]
        );
        if (!upd.affectedRows) {
          const [latest] = await pool.query('SELECT status FROM leave_request WHERE id = ?', [leaveId]);
          return { status: (latest[0] && latest[0].status) || leave.status, already: true };
        }
        const affected = await markDutiesLeave(pool, classId, memberId, startDate, endDate, me.id);
        await notifyMembers(pool, {
          classId, publisherId: me.id,
          title: '请假已通过',
          content: '你的请假申请（' + spanText + '）已通过审批。',
          memberIds: [memberId],
          linkName: 'leave:' + leaveId
        });
        console.log(JSON.stringify({ fn: 'adjust', action: 'leaveApprove', by: me.id, leaveId, agree: true, affected }));
        return { status: 'APPROVED', affected };
      }
      const [updReject] = await pool.query(
        "UPDATE leave_request SET status = 'REJECTED', approved_by = ?, approved_at = NOW() WHERE id = ? AND status = 'PENDING'",
        [me.id, leaveId]
      );
      if (!updReject.affectedRows) {
        const [latest] = await pool.query('SELECT status FROM leave_request WHERE id = ?', [leaveId]);
        return { status: (latest[0] && latest[0].status) || leave.status, already: true };
      }
      /* 2026-12-01 方案3：可选驳回理由只拼进通知正文 —— 不新增数据库列、零表结构迁移。
       * 去换行/压缩空白、限 30 字；不填时文案与历史逐字一致，老通知不受影响。 */
      const rejectReason = String(payload.rejectReason == null ? '' : payload.rejectReason)
        .replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30);
      const rejectTail = rejectReason ? '原因：' + rejectReason : '';
      await notifyMembers(pool, {
        classId, publisherId: me.id,
        title: '请假未通过',
        content: '你的请假申请（' + spanText + '）未通过审批。' + rejectTail,
        memberIds: [memberId],
        linkName: 'leave:' + leaveId
      });
      console.log(JSON.stringify({ fn: 'adjust', action: 'leaveApprove', by: me.id, leaveId, agree: false }));
      return { status: 'REJECTED' };
    }
  },

  /**
   * 我的请假申请：返回本人作为申请人的全部请假记录（审批中/已通过/已驳回/已撤销），倒序。
   * 用于「信息页 → 我的请假」列表。
   */
  leaveMyList: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireBind(ctx);
      const pool = getPool();
      const [rows] = await pool.query(
        `SELECT l.id AS leaveId, l.member_id AS memberId, l.start_date, l.end_date, l.start_time, l.end_time,
                l.periods, l.status, l.source, l.reason, l.reason_note, l.leave_image, l.created_at, l.approved_at,
                m.name, m.group_tag, m.student_no
           FROM leave_request l JOIN member m ON m.id = l.member_id
          WHERE l.member_id = ? AND l.source = 'apply'
          ORDER BY l.id DESC LIMIT 100`,
        [me.id]
      );
      const today = week.todayStr();
      return {
        list: rows.map((r) => {
          const periods = parsePeriods(r.periods);
          return {
            leaveId: Number(r.leaveId),
            memberId: Number(r.memberId),
            name: r.name,
            groupTag: r.group_tag,
            studentNo: String(r.student_no || ''),
            startDate: week.dateStr(r.start_date),
            endDate: week.dateStr(r.end_date),
            startTime: normTime(r.start_time),
            endTime: normTime(r.end_time),
            periods,
            periodsText: periodsText(periods),
            status: r.status,
            source: r.source,
            reason: r.reason,
            reasonNote: r.reason_note || '',
            hasImage: !!r.leave_image,
            image: r.leave_image || '',
            createdAt: String(r.created_at || '').slice(0, 16),
            approvedAt: String(r.approved_at || '').slice(0, 16)
          };
        }),
        today
      };
    }
  },

  /**
   * 待审批请假队列（审批人视角）：超管 → 全班级 PENDING；班长/副班长 → 仅本班 PENDING。
   * 返回申请人姓名/学号/组别/时段/日期/原因/假条，供审批人通过/驳回。
   */
  leavePendingList: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireBind(ctx);
      if (!guard.isLeaveApprover(me)) throw new BizError(40003, '仅班长、副班长或超管可查看审批队列');
      const pool = getPool();
      const superNow = guard.isSuper(me);
      const classFilter = superNow ? '' : 'AND l.class_id = ?';
      const args = superNow ? [] : [guard.classIdOf(ctx)];
      const [rows] = await pool.query(
        `SELECT l.id AS leaveId, l.member_id AS memberId, l.start_date, l.end_date, l.start_time, l.end_time,
                l.periods, l.reason, l.reason_note, l.leave_image, l.created_at,
                m.name, m.group_tag, m.student_no, l.class_id, cl.name AS className
           FROM leave_request l
           JOIN member m ON m.id = l.member_id
           LEFT JOIN \`class\` cl ON cl.id = l.class_id
          WHERE l.status = 'PENDING' AND l.source = 'apply' ${classFilter}
          ORDER BY l.id DESC LIMIT 200`,
        args
      );
      /* 2026-12-01 方案3：待批卡片回带申请人「已发布排班冲突」摘要，方便审批人同步协调换班。
       * 超管跨班时按 class_id 分组批量查（每班 2 条 SQL，杜绝 N+1）；服务端现算，
       * 即便申请人预览后又有新发布，审批人看到的仍是最新已发布态。 */
      const tupleOf = (r) => ({
        memberId: Number(r.member_id),
        startDate: week.dateStr(r.start_date),
        endDate: week.dateStr(r.end_date)
      });
      const byClass = {};
      rows.forEach((r) => {
        const cid = Number(r.class_id);
        (byClass[cid] = byClass[cid] || []).push(tupleOf(r));
      });
      const conflictMaps = {};
      for (const cid of Object.keys(byClass)) {
        conflictMaps[cid] = await queryPublishedConflicts(pool, Number(cid), byClass[cid]);
      }
      return {
        list: rows.map((r) => {
          const periods = parsePeriods(r.periods);
          return {
            leaveId: Number(r.leaveId),
            memberId: Number(r.memberId),
            conflicts: conflictSummaryOf(conflictMaps[Number(r.class_id)] || new Map(), tupleOf(r)),
            name: r.name,
            groupTag: r.group_tag,
            studentNo: String(r.student_no || ''),
            startDate: week.dateStr(r.start_date),
            endDate: week.dateStr(r.end_date),
            startTime: normTime(r.start_time),
            endTime: normTime(r.end_time),
            periods,
            periodsText: periodsText(periods),
            reason: r.reason,
            reasonNote: r.reason_note || '',
            hasImage: !!r.leave_image,
            image: r.leave_image || '',
            createdAt: String(r.created_at || '').slice(0, 16),
            classId: Number(r.class_id),
            className: r.className || ''
          };
        })
      };
    }
  },

  /**
   * 2026-12-07 方案三：已处理请假回看（只读，审批人视角）。
   * 与 leavePendingList 严格同源：超管跨班全量 / 班长·副班长·被授权者仅本班，
   * 只取本人提交的申请（source='apply'）且已终态（APPROVED / REJECTED），
   * 按审批时间倒序 LIMIT 50，附审批人姓名与审批时间。
   * 班委代登记的 source='register' 记录不是「我审批的」，不进本列表。
   */
  leaveReviewedList: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireBind(ctx);
      if (!guard.isLeaveApprover(me)) throw new BizError(40003, '仅班长、副班长或超管可查看审批记录');
      const pool = getPool();
      const superNow = guard.isSuper(me);
      const classFilter = superNow ? '' : 'AND l.class_id = ?';
      const args = superNow ? [] : [guard.classIdOf(ctx)];
      const [rows] = await pool.query(
        `SELECT l.id AS leaveId, l.member_id AS memberId, l.start_date, l.end_date,
                l.start_time, l.end_time, l.periods, l.reason, l.reason_note,
                l.leave_image, l.status, l.approved_at, l.class_id,
                m.name, m.group_tag AS groupTag, m.student_no,
                cl.name AS className, ap.name AS approvedByName
           FROM leave_request l
           JOIN member m ON m.id = l.member_id
           LEFT JOIN \`class\` cl ON cl.id = l.class_id
           LEFT JOIN member ap ON ap.id = l.approved_by
          WHERE l.status IN ('APPROVED','REJECTED') AND l.source = 'apply' ${classFilter}
          ORDER BY l.approved_at DESC, l.id DESC LIMIT 50`,
        args
      );
      return {
        total: rows.length,
        limit: 50,
        list: rows.map((r) => {
          const periods = parsePeriods(r.periods);
          return {
            leaveId: Number(r.leaveId),
            memberId: Number(r.memberId),
            name: r.name,
            groupTag: r.groupTag,
            studentNo: String(r.student_no || ''),
            startDate: week.dateStr(r.start_date),
            endDate: week.dateStr(r.end_date),
            startTime: normTime(r.start_time),
            endTime: normTime(r.end_time),
            periods,
            periodsText: periodsText(periods),
            status: r.status,
            reason: r.reason,
            reasonNote: r.reason_note || '',
            hasImage: !!r.leave_image,
            image: r.leave_image || '',
            approvedByName: r.approvedByName || '',
            approvedAt: String(r.approved_at || '').slice(0, 16),
            classId: Number(r.class_id),
            className: r.className || ''
          };
        })
      };
    }
  },

  /**
   * 撤回自己的请假申请：仅申请人本人、且状态为 PENDING 时。
   * PENDING 尚未标记值日，撤回只置 CANCELLED，无需恢复值日。
   */
  leaveMyCancel: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireBind(ctx);
      const leaveId = Number(payload.leaveId);
      if (!leaveId) throw new BizError(41001, '参数错误');
      const pool = getPool();
      const [lr] = await pool.query('SELECT * FROM leave_request WHERE id = ?', [leaveId]);
      const leave = lr[0];
      if (!leave) throw new BizError(41004, '请假申请不存在');
      if (Number(leave.member_id) !== me.id) throw new BizError(40003, '只能撤回自己的请假申请');
      if (leave.source !== 'apply') throw new BizError(41001, '仅申请类请假可撤回');
      if (leave.status !== 'PENDING') throw new BizError(41001, '该申请已审批，无法撤回');
      await pool.query("UPDATE leave_request SET status = 'CANCELLED', cancelled_at = ? WHERE id = ?", [week.nowStamp(), leaveId]);
      console.log(JSON.stringify({ fn: 'adjust', action: 'leaveMyCancel', by: me.id, leaveId }));
      return { status: 'CANCELLED' };
    }
  },

  /* ---------------- 倒数日（2026-11-03）：个人自定义事件，按 member 隔离 ----------------
   * 需求：「每个人可添加自己的，独立的」。
   *   · 归属维度**只有 member_id**，不带 class_id —— 换了班 / 超管切了班，
   *     自己写的倒数日不该凭空消失（早期前端版本是 wx.storage 本地存，换机即丢，已迁云端）。
   *   · 三条接口全部 needBind，且每条 SQL 都带 `member_id = me.id`；
   *     删除前**先查归属再删**，越权直接 40003，绝不靠前端藏按钮。
   *   · 不返回别人的数据：列表本身就是 `WHERE member_id = ?`，没有「全班倒数日」这种视图。
   */
  countdownList: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireBind(ctx);
      const pool = getPool();
      const [rows] = await pool.query(
        'SELECT id, name, target_date FROM countdown_event WHERE member_id = ? ORDER BY target_date ASC, id ASC LIMIT ?',
        [me.id, CD_MAX_ITEMS]
      );
      return {
        list: rows.map((r) => ({
          id: Number(r.id),
          name: r.name,
          date: String(r.target_date).slice(0, 10),
          days: cdDays(r.target_date)
        }))
      };
    }
  },

  countdownAdd: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireBind(ctx);
      const name = String(payload.name == null ? '' : payload.name).trim().slice(0, 30);
      if (!name) throw new BizError(41001, '请填写事件名称');
      const date = normDate(payload.date);
      if (!date) throw new BizError(41001, '请选择正确的目标日期');
      const pool = getPool();
      // 幂等：同人 / 同名 / 同日期 只存一条（连点两下「保存」不该出现两条一模一样的）
      const [dup] = await pool.query(
        'SELECT id FROM countdown_event WHERE member_id = ? AND name = ? AND target_date = ? LIMIT 1',
        [me.id, name, date]
      );
      if (dup.length) return { id: Number(dup[0].id), existed: true };
      const [cnt] = await pool.query('SELECT COUNT(*) AS n FROM countdown_event WHERE member_id = ?', [me.id]);
      if (Number(cnt[0].n) >= CD_MAX_ITEMS) throw new BizError(41001, '最多 ' + CD_MAX_ITEMS + ' 个倒数日，先删掉一些吧');
      const [r] = await pool.query(
        'INSERT INTO countdown_event (member_id, name, target_date) VALUES (?, ?, ?)',
        [me.id, name, date]
      );
      console.log(JSON.stringify({ fn: 'adjust', action: 'countdownAdd', by: me.id, id: r.insertId, date }));
      return { id: Number(r.insertId), existed: false };
    }
  },

  countdownDelete: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireBind(ctx);
      const id = Number(payload.id);
      if (!id) throw new BizError(41001, '参数错误');
      const pool = getPool();
      const [rows] = await pool.query('SELECT member_id FROM countdown_event WHERE id = ?', [id]);
      if (!rows.length) throw new BizError(41004, '倒数日不存在');
      if (Number(rows[0].member_id) !== me.id) throw new BizError(40003, '只能删除自己的倒数日');
      await pool.query('DELETE FROM countdown_event WHERE id = ? AND member_id = ?', [id, me.id]);
      console.log(JSON.stringify({ fn: 'adjust', action: 'countdownDelete', by: me.id, id }));
      return { deleted: 1 };
    }
  },

  /* 2026-12-07 方案一：倒数日编辑。独立 UPDATE，绝不能拆成「先删后增」
   * （两步之间网络失败会丢数据）。归属仍只认 member_id，先查后改 + SQL 再带
   * member_id = me.id 双闸；同名同日去重排除自身 id，允许原名原日期保存。 */
  countdownUpdate: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireBind(ctx);
      const id = Number(payload.id);
      if (!id) throw new BizError(41001, '参数错误');
      const name = String(payload.name == null ? '' : payload.name).trim().slice(0, 30);
      if (!name) throw new BizError(41001, '请填写事件名称');
      const date = normDate(payload.date);
      if (!date) throw new BizError(41001, '请选择正确的目标日期');
      const pool = getPool();
      const [rows] = await pool.query('SELECT member_id FROM countdown_event WHERE id = ?', [id]);
      if (!rows.length) throw new BizError(41004, '倒数日不存在');
      if (Number(rows[0].member_id) !== me.id) throw new BizError(40003, '只能修改自己的倒数日');
      // 同人 / 同名 / 同日期去重，排除自身 id（编辑保留原名原日期不算重复）
      const [dup] = await pool.query(
        'SELECT id FROM countdown_event WHERE member_id = ? AND name = ? AND target_date = ? AND id <> ? LIMIT 1',
        [me.id, name, date, id]
      );
      if (dup.length) throw new BizError(41001, '已有同名同日的倒数日');
      await pool.query(
        'UPDATE countdown_event SET name = ?, target_date = ? WHERE id = ? AND member_id = ?',
        [name, date, id, me.id]
      );
      console.log(JSON.stringify({ fn: 'adjust', action: 'countdownUpdate', by: me.id, id, date }));
      return { id, updated: 1 };
    }
  },

  /* ---------------- 课堂考勤（2026-12-03 飞书新需求）----------------
   * 一行 = 某班某课次某上课日某成员的一条状态。请假不落本表，由 leaveBoard
   * 现算带出（单一真源，撤销后自动消失）；本表只记班委现场点的 NORMAL/LATE/ABSENT。
   */
  attendanceList: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      guard.requireLeaveView(ctx);
      const pool = getPool();
      const classId = await guard.resolveClassId(pool, ctx, payload);
      const date = normDate(payload.date) || week.todayStr();
      const sessionId = Number(payload.sessionId) || 0;
      const args = [classId, date];
      let sql = 'SELECT member_id, status, late_minutes FROM attendance WHERE class_id = ? AND class_date = ?';
      if (sessionId) { sql += ' AND session_id = ?'; args.push(sessionId); }
      const [rows] = await pool.query(sql, args);
      return {
        date,
        sessionId,
        list: rows.map(r => ({
          memberId: Number(r.member_id),
          status: ATT_STATUS.indexOf(r.status) >= 0 ? r.status : 'NORMAL',
          lateMinutes: Math.max(0, Number(r.late_minutes) || 0)
        }))
      };
    }
  },

  /** 历史考勤（只读）：按 (课次, 上课日) 聚合已点名记录，并带出当日生效请假人数。
   *  ⚠️ 与 attendanceList 同闸：requireLeaveView + resolveClassId 班级隔离，只查不写。
   *  请假以 leave_request 为权威（APPROVED + 日期区间命中），撤销后自动消失（M5 单一真源）。
   *  分组筛选落在成员 group_tag 上（与点名页口径一致），不落在课次 scope 上。 */
  attendanceHistory: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      guard.requireLeaveView(ctx);
      const pool = getPool();
      const classId = await guard.resolveClassId(pool, ctx, payload);
      const dateFrom = normDate(payload.dateFrom) || '';
      const dateTo = normDate(payload.dateTo) || '';
      const group = (payload.group === 'A' || payload.group === 'B') ? payload.group : '';
      const sessionId = Number(payload.sessionId) || 0;
      const args = [classId, classId];
      let sql =
        'SELECT a.session_id AS sessionId, a.class_date AS classDate, ' +
        '       s.period, s.group_scope AS scope, c.name AS courseName, ' +
        // 请假为权威：存量被误写 NORMAL 的请假人从「出勤」扣除，只计请假一次（M5）
        "       SUM(a.status = 'NORMAL' AND NOT EXISTS (" +
        "         SELECT 1 FROM leave_request l WHERE l.class_id = a.class_id AND l.member_id = a.member_id " +
        "          AND l.status = 'APPROVED' AND l.start_date <= a.class_date AND l.end_date >= a.class_date" +
        "       )) AS normalCount, " +
        "       SUM(a.status = 'LATE') AS lateCount, " +
        "       SUM(a.status = 'ABSENT') AS absentCount, COUNT(*) AS markedCount " +
        '  FROM attendance a ' +
        '  JOIN member m ON m.id = a.member_id ' +
        '  LEFT JOIN session s ON s.id = a.session_id AND s.class_id = a.class_id ' +
        '  LEFT JOIN course c ON c.id = s.course_id ' +
        " WHERE a.class_id = ? AND m.class_id = ? AND m.status <> 'DISABLED' " +
        "   AND m.group_tag <> 'X' AND " + notTest('m');
      if (dateFrom) { sql += ' AND a.class_date >= ?'; args.push(dateFrom); }
      if (dateTo) { sql += ' AND a.class_date <= ?'; args.push(dateTo); }
      if (sessionId) { sql += ' AND a.session_id = ?'; args.push(sessionId); }
      if (group) { sql += ' AND m.group_tag = ?'; args.push(group); }
      sql += ' GROUP BY a.session_id, a.class_date ORDER BY a.class_date DESC, s.period LIMIT 200';
      const [rows] = await pool.query(sql, args);
      const list = rows.map((r) => ({
        sessionId: Number(r.sessionId) || 0,
        classDate: week.dateStr(r.classDate),
        period: Number(r.period) || 0,
        scope: r.scope === 'A' || r.scope === 'B' ? r.scope : 'ALL',
        courseName: String(r.courseName || ''),
        normal: Number(r.normalCount) || 0,
        leave: 0,
        late: Number(r.lateCount) || 0,
        absent: Number(r.absentCount) || 0,
        marked: Number(r.markedCount) || 0
      }));
      if (list.length) {
        const la = [classId, classId];
        let ls =
          'SELECT l.member_id AS memberId, l.start_date, l.end_date, m.group_tag AS groupTag ' +
          '  FROM leave_request l JOIN member m ON m.id = l.member_id ' +
          " WHERE l.class_id = ? AND l.status = 'APPROVED' AND m.class_id = ? " +
          "   AND m.status <> 'DISABLED' AND m.group_tag <> 'X' AND " + notTest('m');
        if (dateFrom) { ls += ' AND l.end_date >= ?'; la.push(dateFrom); }
        if (dateTo) { ls += ' AND l.start_date <= ?'; la.push(dateTo); }
        if (group) { ls += ' AND m.group_tag = ?'; la.push(group); }
        const [lr] = await pool.query(ls, la);
        const byDate = {};
        list.forEach((x) => { (byDate[x.classDate] = byDate[x.classDate] || []).push(x); });
        const seen = {};
        lr.forEach((x) => {
          const s = week.dateStr(x.start_date);
          const e = week.dateStr(x.end_date);
          const gt = String(x.groupTag || '');
          Object.keys(byDate).forEach((d) => {
            if (d >= s && d <= e) {
              byDate[d].forEach((y) => {
                // 课次适用组是硬边界：单组课只计本组请假人，「全体」筛选也不串组
                if ((y.scope === 'A' || y.scope === 'B') && gt !== y.scope) return;
                const k = d + ':' + Number(x.memberId) + ':' + y.sessionId;
                if (!seen[k]) { seen[k] = 1; y.leave += 1; }
              });
            }
          });
        });
      }
      return {
        dateFrom, dateTo, group, sessionId,
        total: list.length,
        list,
        stat: {
          normal: list.reduce((a, x) => a + x.normal, 0),
          leave: list.reduce((a, x) => a + x.leave, 0),
          late: list.reduce((a, x) => a + x.late, 0),
          absent: list.reduce((a, x) => a + x.absent, 0)
        }
      };
    }
  },

  /** 历史考勤明细（只读）：某一课次某一日的成员级状态 + 当日请假人。
   *  请假不落考勤表，故用 LEFT JOIN 风格在 JS 合并：已点名者以考勤状态为准，
   *  未点名但当日请假者以请假类型为准（与点名页「请假为权威状态」同源）。 */
  attendanceHistoryDetail: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      guard.requireLeaveView(ctx);
      const pool = getPool();
      const classId = await guard.resolveClassId(pool, ctx, payload);
      const date = normDate(payload.date);
      const sessionId = Number(payload.sessionId) || 0;
      if (!date || !sessionId) throw new BizError(41001, '请选择课次与上课日期');
      const group = (payload.group === 'A' || payload.group === 'B') ? payload.group : '';
      // 课次适用组：单组课的请假 / 考勤都只认本组，先取到 scope 再拼两条查询（M1 同源）
      const [sess] = await pool.query(
        'SELECT s.period, s.group_scope AS scope, c.name AS courseName FROM session s JOIN course c ON c.id = s.course_id WHERE s.class_id = ? AND s.id = ?',
        [classId, sessionId]
      );
      const s0 = sess[0] || {};
      const scope = s0.scope === 'A' || s0.scope === 'B' ? s0.scope : '';
      const args = [classId, classId, date, sessionId];
      let sql =
        'SELECT a.member_id AS memberId, a.status, a.late_minutes AS lateMinutes, ' +
        '       m.name, m.student_no AS studentNo, m.group_tag AS groupTag ' +
        '  FROM attendance a JOIN member m ON m.id = a.member_id ' +
        ' WHERE a.class_id = ? AND m.class_id = ? AND a.class_date = ? AND a.session_id = ? ' +
        "   AND m.status <> 'DISABLED' AND m.group_tag <> 'X' AND " + notTest('m') +
        // 请假为权威：存量 NORMAL 行与请假并存时按请假处理，故不逐行下发正常出勤者；
        // 前端只展示请假/迟到/旷课（旧版防御过滤保留）
        "   AND a.status <> 'NORMAL'";
      if (scope) { sql += ' AND m.group_tag = ?'; args.push(scope); }
      if (group) { sql += ' AND m.group_tag = ?'; args.push(group); }
      sql += ' ORDER BY m.student_no';
      const [rows] = await pool.query(sql, args);
      const byId = {};
      rows.forEach((r) => {
        byId[Number(r.memberId)] = {
          memberId: Number(r.memberId),
          name: String(r.name || ''),
          studentNo: String(r.studentNo || ''),
          seq: String(r.studentNo || '').slice(-2),
          groupTag: String(r.groupTag || ''),
          status: ATT_STATUS.indexOf(r.status) >= 0 ? r.status : 'NORMAL',
          lateMinutes: Math.max(0, Number(r.lateMinutes) || 0),
          reason: '',
          source: 'ATT'
        };
      });
      const la = [classId, classId, date, date];
      let ls =
        'SELECT l.member_id AS memberId, l.reason, m.name, m.student_no AS studentNo, ' +
        '       m.group_tag AS groupTag ' +
        '  FROM leave_request l JOIN member m ON m.id = l.member_id ' +
        " WHERE l.class_id = ? AND l.status = 'APPROVED' AND m.class_id = ? " +
        '   AND l.start_date <= ? AND l.end_date >= ? ' +
        "   AND m.status <> 'DISABLED' AND m.group_tag <> 'X' AND " + notTest('m');
      if (scope) { ls += ' AND m.group_tag = ?'; la.push(scope); }
      if (group) { ls += ' AND m.group_tag = ?'; la.push(group); }
      ls += ' ORDER BY m.student_no';
      const [lv] = await pool.query(ls, la);
      lv.forEach((r) => {
        const id = Number(r.memberId);
        if (byId[id]) return; // 已点名者以考勤状态为准，不重复扣减
        byId[id] = {
          memberId: id,
          name: String(r.name || ''),
          studentNo: String(r.studentNo || ''),
          seq: String(r.studentNo || '').slice(-2),
          groupTag: String(r.groupTag || ''),
          status: 'LEAVE',
          lateMinutes: 0,
          reason: String(r.reason || ''),
          source: 'LEAVE'
        };
      });
      return {
        date, sessionId, group,
        period: Number(s0.period) || 0,
        courseName: String(s0.courseName || ''),
        list: Object.keys(byId).map((k) => byId[Number(k)])
      };
    }
  },

  attendanceSave: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = requireAttendanceEdit(ctx);
      const pool = getPool();
      const classId = await guard.resolveClassId(pool, ctx, payload);
      const date = normDate(payload.date);
      const sessionId = Number(payload.sessionId) || 0;
      if (!date || !sessionId) throw new BizError(41001, '请选择课次与上课日期');
      const raw = Array.isArray(payload.records) ? payload.records : [];
      if (!raw.length || raw.length > 200) throw new BizError(41001, '考勤名单不合法');
      // 归一化：一人只留最后一条（前端本不该重复，后端再收口），状态白名单。
      // 迟到分钟选填（2026-12-03）：未填/0 原样存 0；填了收敛到 [1,120] 整数。
      const byId = new Map();
      raw.forEach(r => {
        const id = Number(r && r.memberId);
        if (!id) return;
        const status = ATT_STATUS.indexOf(r.status) >= 0 ? r.status : 'NORMAL';
        const rawLate = Number(r.lateMinutes) || 0;
        const lateMinutes = status === 'LATE'
          ? (rawLate > 0 ? Math.min(120, Math.max(1, Math.round(rawLate))) : 0)
          : 0;
        byId.set(id, { memberId: id, status, lateMinutes });
      });
      const recs = Array.from(byId.values());
      if (!recs.length) throw new BizError(41001, '没有可保存的考勤记录');
      const ids = recs.map(r => r.memberId);
      const marks = ids.map(() => '?').join(',');
      // 目标必须是本班在读学生（教职工 / 测试账号 / 已停用一律拒绝）
      const [ms] = await pool.query(
        "SELECT id FROM member WHERE class_id = ? AND status <> 'DISABLED' AND group_tag <> 'X' AND " + notTest('') + " AND id IN (" + marks + ")",
        [classId].concat(ids)
      );
      if (ms.length !== ids.length) throw new BizError(41003, '只能给本班在读学生登记考勤');
      const values = [];
      const slots = [];
      recs.forEach(r => {
        slots.push('(?, ?, ?, ?, ?, ?, ?)');
        values.push(classId, sessionId, date, r.memberId, r.status, r.lateMinutes, me.id);
      });
      await pool.query(
        'INSERT INTO attendance (class_id, session_id, class_date, member_id, status, late_minutes, updated_by) VALUES ' +
        slots.join(',') +
        ' ON DUPLICATE KEY UPDATE status = VALUES(status), late_minutes = VALUES(late_minutes), updated_by = VALUES(updated_by)',
        values
      );
      console.log(JSON.stringify({ fn: 'adjust', action: 'attendanceSave', by: me.id, classId, sessionId, date, count: recs.length }));
      return { saved: recs.length, date, sessionId };
    }
  },

  /* ---------------- 2026-12-04 方案二：历史考勤「按成员」只读扩展 ----------------
   * 口径铁律：attendance 只收 ABSENT/LATE（**不收 NORMAL**，杜绝请假人被记 NORMAL
   * 后既算出勤又算请假的重复计数）；请假条数只从 leave_request（APPROVED + 区间重叠）
   * 来，二者分列、绝不混加。课次适用组隔离：JOIN session 且 s.group_scope ∈ ('', m.group_tag)。
   * 在读学生 + 非测试账号；每条 SQL 都有 LIMIT，不逐人查库（无 N+1）。 */
  attendanceMemberStats: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      guard.requireLeaveView(ctx);
      const pool = getPool();
      const classId = await guard.resolveClassId(pool, ctx, payload);
      const dateFrom = normDate(payload.dateFrom) || '';
      const dateTo = normDate(payload.dateTo) || '';
      if (!dateFrom || !dateTo) throw new BizError(41001, '请选择日期区间');
      const group = (payload.group === 'A' || payload.group === 'B') ? payload.group : '';
      const args = [classId, classId, dateFrom, dateTo];
      let sql =
        'SELECT a.member_id AS memberId, ' +
        "       SUM(a.status = 'ABSENT') AS absentCount, " +
        "       SUM(a.status = 'LATE') AS lateCount, " +
        "       SUM(CASE WHEN a.status = 'LATE' THEN a.late_minutes ELSE 0 END) AS lateMinutes " +
        '  FROM attendance a ' +
        '  JOIN member m ON m.id = a.member_id ' +
        '  JOIN session s ON s.id = a.session_id AND s.class_id = a.class_id ' +
        ' WHERE a.class_id = ? AND m.class_id = ? ' +
        "   AND m.status <> 'DISABLED' AND m.group_tag <> 'X' AND " + notTest('m') +
        '   AND a.class_date >= ? AND a.class_date <= ? ' +
        "   AND (s.group_scope IS NULL OR s.group_scope = '' OR s.group_scope = m.group_tag) ";
      if (group) { sql += ' AND m.group_tag = ?'; args.push(group); }
      sql += ' GROUP BY a.member_id';
      const [attRows] = await pool.query(sql, args);
      const att = {};
      attRows.forEach((r) => {
        att[Number(r.memberId)] = {
          absent: Number(r.absentCount) || 0,
          late: Number(r.lateCount) || 0,
          lateMinutes: Math.max(0, Number(r.lateMinutes) || 0)
        };
      });
      const la = [classId, classId, dateTo, dateFrom];
      let ls =
        'SELECT l.member_id AS memberId, COUNT(*) AS leaveCount ' +
        '  FROM leave_request l JOIN member m ON m.id = l.member_id ' +
        " WHERE l.class_id = ? AND l.status = 'APPROVED' AND m.class_id = ? " +
        '   AND l.start_date <= ? AND l.end_date >= ? ' +
        "   AND m.status <> 'DISABLED' AND m.group_tag <> 'X' AND " + notTest('m');
      if (group) { ls += ' AND m.group_tag = ?'; la.push(group); }
      ls += ' GROUP BY l.member_id';
      const [lvRows] = await pool.query(ls, la);
      const lv = {};
      lvRows.forEach((r) => { lv[Number(r.memberId)] = Number(r.leaveCount) || 0; });
      const ma = [classId];
      let ms = 'SELECT id, name, student_no, group_tag FROM member WHERE class_id = ? ' +
        "   AND status <> 'DISABLED' AND group_tag <> 'X' AND " + notTest('');
      if (group) { ms += ' AND group_tag = ?'; ma.push(group); }
      ms += ' ORDER BY student_no LIMIT 200';
      const [members] = await pool.query(ms, ma);
      const list = members.map((m) => {
        const id = Number(m.id);
        const a = att[id] || { absent: 0, late: 0, lateMinutes: 0 };
        const leave = lv[id] || 0;
        return {
          memberId: id,
          name: String(m.name || ''),
          studentNo: String(m.student_no || ''),
          seq: String(m.student_no || '').slice(-2),
          groupTag: String(m.group_tag || ''),
          absent: a.absent,
          late: a.late,
          lateMinutes: a.lateMinutes,
          leave,
          anomaly: a.absent + a.late + leave
        };
      }).sort((x, y) => y.anomaly - x.anomaly || x.studentNo.localeCompare(y.studentNo));
      return {
        dateFrom, dateTo, group, total: list.length, list,
        stat: {
          absent: list.reduce((s, x) => s + x.absent, 0),
          late: list.reduce((s, x) => s + x.late, 0),
          lateMinutes: list.reduce((s, x) => s + x.lateMinutes, 0),
          leave: list.reduce((s, x) => s + x.leave, 0)
        }
      };
    }
  },

  /** 成员异常课次明细：点「按成员」行内展开时只查一个人，LIMIT 200；请假撤销后自动消失。 */
  attendanceMemberDetail: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      guard.requireLeaveView(ctx);
      const pool = getPool();
      const classId = await guard.resolveClassId(pool, ctx, payload);
      const memberId = Number(payload.memberId) || 0;
      const dateFrom = normDate(payload.dateFrom) || '';
      const dateTo = normDate(payload.dateTo) || '';
      if (!memberId || !dateFrom || !dateTo) throw new BizError(41001, '参数错误');
      const args = [classId, classId, memberId, dateFrom, dateTo];
      let sql =
        'SELECT a.class_date AS classDate, a.status, a.late_minutes AS lateMinutes, ' +
        '       s.period, c.name AS courseName ' +
        '  FROM attendance a ' +
        '  JOIN member m ON m.id = a.member_id ' +
        '  JOIN session s ON s.id = a.session_id AND s.class_id = a.class_id ' +
        '  LEFT JOIN course c ON c.id = s.course_id ' +
        ' WHERE a.class_id = ? AND m.class_id = ? AND a.member_id = ? ' +
        "   AND m.status <> 'DISABLED' AND m.group_tag <> 'X' AND " + notTest('m') +
        '   AND a.class_date >= ? AND a.class_date <= ? ' +
        "   AND (s.group_scope IS NULL OR s.group_scope = '' OR s.group_scope = m.group_tag) " +
        "   AND a.status <> 'NORMAL'";
      sql += ' ORDER BY a.class_date DESC, s.period LIMIT 200';
      const [rows] = await pool.query(sql, args);
      const list = rows.map((r) => ({
        date: week.dateStr(r.classDate),
        period: Number(r.period) || 0,
        courseName: String(r.courseName || ''),
        status: ATT_STATUS.indexOf(r.status) >= 0 ? r.status : 'NORMAL',
        lateMinutes: Math.max(0, Number(r.lateMinutes) || 0),
        reason: '', source: 'ATT'
      }));
      const la = [classId, classId, memberId, dateTo, dateFrom];
      const [lv] = await pool.query(
        'SELECT l.reason, l.start_date AS startDate, l.end_date AS endDate ' +
        '  FROM leave_request l JOIN member m ON m.id = l.member_id ' +
        " WHERE l.class_id = ? AND l.status = 'APPROVED' AND m.class_id = ? AND l.member_id = ? " +
        '   AND l.start_date <= ? AND l.end_date >= ? ' +
        "   AND m.status <> 'DISABLED' AND m.group_tag <> 'X' AND " + notTest('m') +
        ' ORDER BY l.start_date DESC LIMIT 200', la
      );
      lv.forEach((x) => {
        list.push({
          date: week.dateStr(x.startDate),
          period: 0,
          courseName: '',
          status: 'LEAVE',
          lateMinutes: 0,
          reason: String(x.reason || ''),
          endDate: week.dateStr(x.endDate),
          source: 'LEAVE'
        });
      });
      list.sort((x, y) => String(y.date).localeCompare(String(x.date)));
      return { memberId, dateFrom, dateTo, list };
    }
  }
};

exports.main = async (event) => {
  let action;
  try {
    action = event && event.action;
    const route = routes[action];
    if (!route) return fail(41001, '未知操作');
    const payload = (event && event.payload) || {};
    const ctx = await guard.getContext(event);
    /* 演示班级只读硬闸（2026-11-13）：演示身份下所有写操作（含请假登记/上传假条/审批）
       一律 40010，绝不落库。读操作在建表返回前就 return，零开销。 */
    await reviewDemo.gateDemoWrite(getPool(), guard, ctx, action);
    if (route.auth && route.auth.needBind) guard.requireBind(ctx);
    if (route.auth && route.auth.needAdmin) guard.requireAdmin(ctx);
    if (route.auth && route.auth.needSuper) guard.requireSuper(ctx);
    // 排班域（需求 D）：超管（可跨班）/ 生活委员（仅本班，班级来自 classIdOf）
    if (route.auth && route.auth.scheduleAuth) guard.requireScheduleAuth(ctx);
    const data = await route.handler(payload, ctx);
    return ok(data);
  } catch (e) {
    if (e && e.errCode) return fail(e.errCode, e.errMsg, e.data);
    console.error('[adjust] unhandled', action, e);
    return fail(50000, '服务开小差了，请稍后重试');
  }
};
