/**
 * 课堂考勤（后台只读模块 · 2026-12-03）
 * ============================================================
 * 与小程序 adjust.attendanceList/History 共用同一张 attendance 表、同一套状态口径
 * （NORMAL / LATE / ABSENT；请假不落考勤表，以 leave_request 为权威带出）。
 * 后台身份拿不到微信上下文，班级由页面显式传入，不用 resolveClassId；
 * 但所有查询都带 class_id + 在读学生过滤，避免跨班 / 测试账号串数据（M1/M5）。
 *
 * ⚠️ 本模块**只读**：后台只查看与筛选，不改线上考勤数据。
 */
const { getPool } = require('../common/db');
const { BizError } = require('../common/resp');
const { NOT_TEST } = require('../common/test-account');

const STATUS = ['NORMAL', 'LATE', 'ABSENT'];

function normDate(s) {
  if (!s) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s).slice(0, 10));
  if (!m) return '';
  return Number.isFinite(Date.parse(m[1] + '-' + m[2] + '-' + m[3] + 'T00:00:00Z'))
    ? (m[1] + '-' + m[2] + '-' + m[3]) : '';
}
function dateStr(v) {
  if (!v) return '';
  if (v instanceof Date) {
    return v.getFullYear() + '-' + String(v.getMonth() + 1).padStart(2, '0') + '-' + String(v.getDate()).padStart(2, '0');
  }
  return String(v).slice(0, 10);
}

/** 场次汇总：与小程序「历史考勤」同一口径（按课次 × 上课日聚合） */
async function listHistory(q) {
  const query = q || {};
  const classId = Number(query.classId) || 0;
  if (!classId) throw new BizError(41001, '请选择班级');
  const dateFrom = normDate(query.dateFrom);
  const dateTo = normDate(query.dateTo);
  const group = query.group === 'A' || query.group === 'B' ? query.group : '';
  const sessionId = Number(query.sessionId) || 0;

  const args = [classId, classId];
  let sql =
    'SELECT a.session_id AS sessionId, a.class_date AS classDate, ' +
    '       s.period, s.group_scope AS scope, c.name AS courseName, ' +
    // 请假为权威：存量被误写 NORMAL 的请假人从「出勤」扣除，只计请假一次（与 adjust 同口径，M1）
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
    "   AND m.group_tag <> 'X' AND " + NOT_TEST('m');
  if (dateFrom) { sql += ' AND a.class_date >= ?'; args.push(dateFrom); }
  if (dateTo) { sql += ' AND a.class_date <= ?'; args.push(dateTo); }
  if (sessionId) { sql += ' AND a.session_id = ?'; args.push(sessionId); }
  if (group) { sql += ' AND m.group_tag = ?'; args.push(group); }
  sql += ' GROUP BY a.session_id, a.class_date ORDER BY a.class_date DESC, s.period LIMIT 200';

  const pool = getPool();
  const [rows] = await pool.query(sql, args);
  const items = rows.map((r) => ({
    sessionId: Number(r.sessionId) || 0,
    classDate: dateStr(r.classDate),
    period: Number(r.period) || 0,
    scope: r.scope === 'A' || r.scope === 'B' ? r.scope : 'ALL',
    courseName: String(r.courseName || ''),
    normal: Number(r.normalCount) || 0,
    late: Number(r.lateCount) || 0,
    absent: Number(r.absentCount) || 0,
    marked: Number(r.markedCount) || 0
  }));
  return {
    items,
    total: items.length,
    stat: {
      normal: items.reduce((a, x) => a + x.normal, 0),
      late: items.reduce((a, x) => a + x.late, 0),
      absent: items.reduce((a, x) => a + x.absent, 0)
    }
  };
}

/** 成员明细：已点名者以考勤为准；当日请假但未点名者以请假类型带出 */
async function detail(q) {
  const query = q || {};
  const classId = Number(query.classId) || 0;
  const date = normDate(query.date);
  const sessionId = Number(query.sessionId) || 0;
  if (!classId || !date || !sessionId) throw new BizError(41001, '请选择课次与上课日期');
  const group = query.group === 'A' || query.group === 'B' ? query.group : '';
  const pool = getPool();
  // 课次适用组是硬边界：单组课的请假 / 考勤都只认本组（与 adjust 同口径，M1）
  const [sess] = await pool.query(
    'SELECT s.period, s.group_scope AS scope, c.name AS courseName FROM session s JOIN course c ON c.id = s.course_id ' +
    ' WHERE s.class_id = ? AND s.id = ?', [classId, sessionId]
  );
  const s0 = sess[0] || {};
  const scope = s0.scope === 'A' || s0.scope === 'B' ? s0.scope : '';

  const args = [classId, classId, date, sessionId];
  let sql =
    'SELECT a.member_id AS memberId, a.status, a.late_minutes AS lateMinutes, ' +
    '       m.name, m.student_no AS studentNo, m.group_tag AS groupTag ' +
    '  FROM attendance a JOIN member m ON m.id = a.member_id ' +
    ' WHERE a.class_id = ? AND m.class_id = ? AND a.class_date = ? AND a.session_id = ? ' +
    "   AND m.status <> 'DISABLED' AND m.group_tag <> 'X' AND " + NOT_TEST('m') +
    // 请假为权威：存量 NORMAL 行与请假并存时按请假处理，正常出勤者不逐行下发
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
      groupTag: String(r.groupTag || ''),
      status: STATUS.indexOf(r.status) >= 0 ? r.status : 'NORMAL',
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
    "   AND m.status <> 'DISABLED' AND m.group_tag <> 'X' AND " + NOT_TEST('m');
  if (scope) { ls += ' AND m.group_tag = ?'; la.push(scope); }
  if (group) { ls += ' AND m.group_tag = ?'; la.push(group); }
  const [lv] = await pool.query(ls, la);
  lv.forEach((r) => {
    const id = Number(r.memberId);
    if (byId[id]) return;
    byId[id] = {
      memberId: id,
      name: String(r.name || ''),
      studentNo: String(r.studentNo || ''),
      groupTag: String(r.groupTag || ''),
      status: 'LEAVE',
      lateMinutes: 0,
      reason: String(r.reason || ''),
      source: 'LEAVE'
    };
  });
  return {
    date, sessionId,
    period: Number(s0.period) || 0,
    courseName: String(s0.courseName || ''),
    items: Object.keys(byId).map((k) => byId[Number(k)]).sort((a, b) => a.studentNo.localeCompare(b.studentNo))
  };
}

/** 2026-12-04「按成员」只读聚合：与小程序 adjust.attendanceMemberStats 同口径。
 *  后台身份拿不到微信上下文，班级由页面显式传入；不改写任何职位权限或线上数据。
 *  attendance 只收 ABSENT/LATE（不收 NORMAL，杜绝请假人重复算出勤），
 *  请假条数只从 leave_request（APPROVED + 区间重叠）来，二者分列不混加；
 *  课次适用组隔离 JOIN session 且 s.group_scope ∈ ('', m.group_tag)。 */
async function memberStats(q) {
  const query = q || {};
  const classId = Number(query.classId) || 0;
  const dateFrom = normDate(query.dateFrom);
  const dateTo = normDate(query.dateTo);
  if (!classId || !dateFrom || !dateTo) throw new BizError(41001, '请选择班级与日期区间');
  const group = query.group === 'A' || query.group === 'B' ? query.group : '';
  const pool = getPool();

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
    "   AND m.status <> 'DISABLED' AND m.group_tag <> 'X' AND " + NOT_TEST('m') +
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
    "   AND m.status <> 'DISABLED' AND m.group_tag <> 'X' AND " + NOT_TEST('m');
  if (group) { ls += ' AND m.group_tag = ?'; la.push(group); }
  ls += ' GROUP BY l.member_id';
  const [lvRows] = await pool.query(ls, la);
  const lv = {};
  lvRows.forEach((r) => { lv[Number(r.memberId)] = Number(r.leaveCount) || 0; });

  const ma = [classId];
  let ms = 'SELECT id, name, student_no, group_tag FROM member WHERE class_id = ? ' +
    "   AND status <> 'DISABLED' AND group_tag <> 'X' AND " + NOT_TEST('');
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
      groupTag: String(m.group_tag || ''),
      absent: a.absent, late: a.late, lateMinutes: a.lateMinutes, leave,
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

/** 成员异常课次明细：后台只读，单成员 + LIMIT 200，撤销请假后自动消失。 */
async function memberDetail(q) {
  const query = q || {};
  const classId = Number(query.classId) || 0;
  const memberId = Number(query.memberId) || 0;
  const dateFrom = normDate(query.dateFrom);
  const dateTo = normDate(query.dateTo);
  if (!classId || !memberId || !dateFrom || !dateTo) throw new BizError(41001, '参数错误');
  const pool = getPool();
  const args = [classId, classId, memberId, dateFrom, dateTo];
  let sql =
    'SELECT a.class_date AS classDate, a.status, a.late_minutes AS lateMinutes, ' +
    '       s.period, c.name AS courseName ' +
    '  FROM attendance a ' +
    '  JOIN member m ON m.id = a.member_id ' +
    '  JOIN session s ON s.id = a.session_id AND s.class_id = a.class_id ' +
    '  LEFT JOIN course c ON c.id = s.course_id ' +
    ' WHERE a.class_id = ? AND m.class_id = ? AND a.member_id = ? ' +
    "   AND m.status <> 'DISABLED' AND m.group_tag <> 'X' AND " + NOT_TEST('m') +
    '   AND a.class_date >= ? AND a.class_date <= ? ' +
    "   AND (s.group_scope IS NULL OR s.group_scope = '' OR s.group_scope = m.group_tag) " +
    "   AND a.status <> 'NORMAL'";
  sql += ' ORDER BY a.class_date DESC, s.period LIMIT 200';
  const [rows] = await pool.query(sql, args);
  const list = rows.map((r) => ({
    date: dateStr(r.classDate),
    period: Number(r.period) || 0,
    courseName: String(r.courseName || ''),
    status: STATUS.indexOf(r.status) >= 0 ? r.status : 'NORMAL',
    lateMinutes: Math.max(0, Number(r.lateMinutes) || 0),
    reason: '', source: 'ATT'
  }));
  const la = [classId, classId, memberId, dateTo, dateFrom];
  const [lv] = await pool.query(
    'SELECT l.reason, l.start_date AS startDate, l.end_date AS endDate ' +
    '  FROM leave_request l JOIN member m ON m.id = l.member_id ' +
    " WHERE l.class_id = ? AND l.status = 'APPROVED' AND m.class_id = ? AND l.member_id = ? " +
    '   AND l.start_date <= ? AND l.end_date >= ? ' +
    "   AND m.status <> 'DISABLED' AND m.group_tag <> 'X' AND " + NOT_TEST('m') +
    ' ORDER BY l.start_date DESC LIMIT 200', la
  );
  lv.forEach((x) => {
    list.push({
      date: dateStr(x.startDate),
      period: 0,
      courseName: '',
      status: 'LEAVE',
      lateMinutes: 0,
      reason: String(x.reason || ''),
      endDate: dateStr(x.endDate),
      source: 'LEAVE'
    });
  });
  list.sort((x, y) => String(y.date).localeCompare(String(x.date)));
  return { memberId, dateFrom, dateTo, list };
}

module.exports = { listHistory, detail, memberStats, memberDetail };
