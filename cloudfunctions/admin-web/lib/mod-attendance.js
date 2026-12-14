/**
 * 课堂考勤（后台只读模块 · 2026-12-03；Stage 3 收口至 common/attendance-core 单一真源）
 * ⚠️ 本模块只读：班级由页面显式传入，SQL 与聚合同源委托 ../common/attendance-core。
 */
'use strict';
const { getPool } = require('../common/db');
const { BizError } = require('../common/resp');
const attCore = require('../common/attendance-core');

const { normDate } = attCore;

async function listHistory(q) {
  const query = q || {};
  const classId = Number(query.classId) || 0;
  if (!classId) throw new BizError(41001, '请选择班级');
  const r = await attCore.queryHistory(getPool(), {
    classId,
    dateFrom: normDate(query.dateFrom),
    dateTo: normDate(query.dateTo),
    group: query.group === 'A' || query.group === 'B' ? query.group : '',
    sessionId: Number(query.sessionId) || 0,
    withLeaveCount: false
  });
  return { items: r.list, total: r.total, stat: r.stat };
}

async function detail(q) {
  const query = q || {};
  const classId = Number(query.classId) || 0;
  const date = normDate(query.date);
  const sessionId = Number(query.sessionId) || 0;
  if (!classId || !date || !sessionId) throw new BizError(41001, '请选择课次与上课日期');
  const r = await attCore.queryHistoryDetail(getPool(), {
    classId, date, sessionId,
    group: query.group === 'A' || query.group === 'B' ? query.group : '',
    includeSeq: false,
    sortByStudentNo: true
  });
  return { date: r.date, sessionId: r.sessionId, period: r.period, courseName: r.courseName, items: r.list };
}

async function memberStats(q) {
  const query = q || {};
  const classId = Number(query.classId) || 0;
  const dateFrom = normDate(query.dateFrom);
  const dateTo = normDate(query.dateTo);
  if (!classId || !dateFrom || !dateTo) throw new BizError(41001, '请选择班级与日期区间');
  return attCore.queryMemberStats(getPool(), {
    classId, dateFrom, dateTo,
    group: query.group === 'A' || query.group === 'B' ? query.group : '',
    includeSeq: false
  });
}

async function memberDetail(q) {
  const query = q || {};
  const classId = Number(query.classId) || 0;
  const memberId = Number(query.memberId) || 0;
  const dateFrom = normDate(query.dateFrom);
  const dateTo = normDate(query.dateTo);
  if (!classId || !memberId || !dateFrom || !dateTo) throw new BizError(41001, '参数错误');
  return attCore.queryMemberDetail(getPool(), { classId, memberId, dateFrom, dateTo });
}

module.exports = { listHistory, detail, memberStats, memberDetail };
