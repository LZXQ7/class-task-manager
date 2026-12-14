/**
 * 课堂考勤只读统计单一真源（Stage 3 · 2026-12-14）
 * ------------------------------------------------------------
 * 供 cloudfunctions/adjust（小程序端）与 cloudfunctions/admin-web/lib/mod-attendance（管理后台）
 * 共用同一套 SQL 与聚合口径（M1/M5 唯一真源）：
 *   - NORMAL / LATE / ABSENT 三态白名单；
 *   - 请假以 leave_request（APPROVED + 日期区间重叠）为权威，撤销后自动消失；
 *   - 课次适用组（s.group_scope）为硬边界，单组课不串组；
 *   - 全部查询带 class_id、在读学生（status<>DISABLED、group_tag<>X）与非测试账号过滤 + LIMIT 200。
 */
'use strict';
const { NOT_TEST } = require('./test-account');

const ATT_STATUS = ['NORMAL', 'LATE', 'ABSENT'];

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

/** 场次汇总：按 (session_id, class_date) 聚合；withLeaveCount=true 时额外带出当日生效请假人数 */
async function queryHistory(pool, opts) {
  const { classId, dateFrom = '', dateTo = '', group = '', sessionId = 0, withLeaveCount = false } = opts;
  const args = [classId, classId];
  let sql =
    'SELECT a.session_id AS sessionId, a.class_date AS classDate, ' +
    '       s.period, s.group_scope AS scope, c.name AS courseName, ' +
    "       SUM(a.status = 'NORMAL' AND NOT EXISTS (" +
    '         SELECT 1 FROM leave_request l WHERE l.class_id = a.class_id AND l.member_id = a.member_id ' +
    "          AND l.status = 'APPROVED' AND l.start_date <= a.class_date AND l.end_date >= a.class_date" +
    '       )) AS normalCount, ' +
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

  const [rows] = await pool.query(sql, args);
  const list = rows.map((r) => {
    const item = {
      sessionId: Number(r.sessionId) || 0, classDate: dateStr(r.classDate),
      period: Number(r.period) || 0, scope: r.scope === 'A' || r.scope === 'B' ? r.scope : 'ALL',
      courseName: String(r.courseName || ''), normal: Number(r.normalCount) || 0,
      late: Number(r.lateCount) || 0, absent: Number(r.absentCount) || 0, marked: Number(r.markedCount) || 0
    };
    if (withLeaveCount) item.leave = 0;
    return item;
  });

  if (withLeaveCount && list.length) {
    const la = [classId, classId];
    let ls =
      'SELECT l.member_id AS memberId, l.start_date, l.end_date, m.group_tag AS groupTag ' +
      '  FROM leave_request l JOIN member m ON m.id = l.member_id ' +
      " WHERE l.class_id = ? AND l.status = 'APPROVED' AND m.class_id = ? " +
      "   AND m.status <> 'DISABLED' AND m.group_tag <> 'X' AND " + NOT_TEST('m');
    if (dateFrom) { ls += ' AND l.end_date >= ?'; la.push(dateFrom); }
    if (dateTo) { ls += ' AND l.start_date <= ?'; la.push(dateTo); }
    if (group) { ls += ' AND m.group_tag = ?'; la.push(group); }
    const [lr] = await pool.query(ls, la);
    const byDate = {};
    list.forEach((x) => { (byDate[x.classDate] = byDate[x.classDate] || []).push(x); });
    const seen = {};
    lr.forEach((x) => {
      const s = dateStr(x.start_date);
      const e = dateStr(x.end_date);
      const gt = String(x.groupTag || '');
      Object.keys(byDate).forEach((d) => {
        if (d >= s && d <= e) {
          byDate[d].forEach((y) => {
            if ((y.scope === 'A' || y.scope === 'B') && gt !== y.scope) return;
            const k = d + ':' + Number(x.memberId) + ':' + y.sessionId;
            if (!seen[k]) { seen[k] = 1; y.leave += 1; }
          });
        }
      });
    });
  }

  const stat = {
    normal: list.reduce((a, x) => a + x.normal, 0),
    late: list.reduce((a, x) => a + x.late, 0),
    absent: list.reduce((a, x) => a + x.absent, 0)
  };
  if (withLeaveCount) stat.leave = list.reduce((a, x) => a + x.leave, 0);
  return { dateFrom, dateTo, group, sessionId, total: list.length, list, stat };
}

/** 场次成员明细：已点名异常者（排除 NORMAL）+ 当日生效请假人 */
async function queryHistoryDetail(pool, opts) {
  const { classId, date, sessionId, group = '', includeSeq = false, sortByStudentNo = false } = opts;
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
    "   AND m.status <> 'DISABLED' AND m.group_tag <> 'X' AND " + NOT_TEST('m') +
    "   AND a.status <> 'NORMAL'";
  if (scope) { sql += ' AND m.group_tag = ?'; args.push(scope); }
  if (group) { sql += ' AND m.group_tag = ?'; args.push(group); }
  sql += ' ORDER BY m.student_no';
  const [rows] = await pool.query(sql, args);

  const byId = {};
  rows.forEach((r) => {
    const sno = String(r.studentNo || '');
    const item = {
      memberId: Number(r.memberId), name: String(r.name || ''), studentNo: sno, groupTag: String(r.groupTag || ''),
      status: ATT_STATUS.indexOf(r.status) >= 0 ? r.status : 'NORMAL',
      lateMinutes: Math.max(0, Number(r.lateMinutes) || 0), reason: '', source: 'ATT'
    };
    if (includeSeq) item.seq = sno.slice(-2);
    byId[item.memberId] = item;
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
  ls += ' ORDER BY m.student_no';
  const [lv] = await pool.query(ls, la);
  lv.forEach((r) => {
    const id = Number(r.memberId);
    if (byId[id]) return;
    const sno = String(r.studentNo || '');
    const item = {
      memberId: id, name: String(r.name || ''), studentNo: sno, groupTag: String(r.groupTag || ''),
      status: 'LEAVE', lateMinutes: 0, reason: String(r.reason || ''), source: 'LEAVE'
    };
    if (includeSeq) item.seq = sno.slice(-2);
    byId[id] = item;
  });

  let list = Object.keys(byId).map((k) => byId[Number(k)]);
  if (sortByStudentNo) list.sort((a, b) => a.studentNo.localeCompare(b.studentNo));
  return {
    date, sessionId, group,
    period: Number(s0.period) || 0,
    courseName: String(s0.courseName || ''),
    list
  };
}

/** 按成员只读聚合：旷课 / 迟到 / 迟到累计分 / 请假四列分列，异常降序 */
async function queryMemberStats(pool, opts) {
  const { classId, dateFrom, dateTo, group = '', includeSeq = false } = opts;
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
    const sno = String(m.student_no || '');
    const item = {
      memberId: id, name: String(m.name || ''), studentNo: sno, groupTag: String(m.group_tag || ''),
      absent: a.absent, late: a.late, lateMinutes: a.lateMinutes, leave,
      anomaly: a.absent + a.late + leave
    };
    if (includeSeq) item.seq = sno.slice(-2);
    return item;
  }).sort((x, y) => y.anomaly - x.anomaly || x.studentNo.localeCompare(y.studentNo));

  return {
    dateFrom, dateTo, group, total: list.length, list,
    stat: {
      absent: list.reduce((s, x) => s + x.absent, 0), late: list.reduce((s, x) => s + x.late, 0),
      lateMinutes: list.reduce((s, x) => s + x.lateMinutes, 0), leave: list.reduce((s, x) => s + x.leave, 0)
    }
  };
}

/** 单成员异常课次与请假明细（LIMIT 200） */
async function queryMemberDetail(pool, opts) {
  const { classId, memberId, dateFrom, dateTo } = opts;
  const args = [classId, classId, memberId, dateFrom, dateTo];
  const sql =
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
    "   AND a.status <> 'NORMAL'" +
    ' ORDER BY a.class_date DESC, s.period LIMIT 200';
  const [rows] = await pool.query(sql, args);
  const list = rows.map((r) => ({
    date: dateStr(r.classDate), period: Number(r.period) || 0, courseName: String(r.courseName || ''),
    status: ATT_STATUS.indexOf(r.status) >= 0 ? r.status : 'NORMAL',
    lateMinutes: Math.max(0, Number(r.lateMinutes) || 0), reason: '', source: 'ATT'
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
      date: dateStr(x.startDate), period: 0, courseName: '', status: 'LEAVE',
      lateMinutes: 0, reason: String(x.reason || ''), endDate: dateStr(x.endDate), source: 'LEAVE'
    });
  });
  list.sort((x, y) => String(y.date).localeCompare(String(x.date)));
  return { memberId, dateFrom, dateTo, list };
}

module.exports = { ATT_STATUS, normDate, dateStr, queryHistory, queryHistoryDetail, queryMemberStats, queryMemberDetail };
