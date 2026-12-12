/**
 * 倒数日 7 天临近纯函数（2026-12-12 方案3，单一真源）
 * ============================================================
 * classinfo 的临近分层与首页的临近提醒条共用这一份，杜绝两处各写一份
 * 「diff <= 7」口径漂移（M1）。只吃参数、不读页面状态、不碰 wx.*。
 * 天数优先用后端按北京日期算的 days，缺失时本地兜底，避免手机时区漂移。
 */
'use strict';

var NEAR_DAYS = 7;

/** 相差天数：优先后端 days，缺失按本地零点日期兜底 */
function diffOf(it, now) {
  var diff = Number(it && it.days);
  if (Number.isFinite(diff)) return diff;
  var base = (now instanceof Date) ? new Date(now.getTime()) : new Date();
  base.setHours(0, 0, 0, 0);
  var t = new Date(String((it && it.date) || '1970-01-01') + 'T00:00:00');
  return Math.round((t.getTime() - base.getTime()) / 86400000);
}

/** 天数文案：今天 / N天 / 已过 N 天 */
function dayTextOf(diff) {
  var d = Number(diff) || 0;
  if (d > 0) return d + '天';
  if (d === 0) return '今天';
  return '已过 ' + (-d) + ' 天';
}

/** 全量分层：按日期升序，未到期置顶、7 天内临近、过期沉底标记 */
function enrichCountdowns(list, now) {
  var base = (now instanceof Date) ? new Date(now.getTime()) : new Date();
  base.setHours(0, 0, 0, 0);
  return (Array.isArray(list) ? list : [])
    .slice()
    .sort(function (a, b) { return String((a && a.date) || '').localeCompare(String((b && b.date) || '')); })
    .map(function (it) {
      var diff = diffOf(it, base);
      return Object.assign({}, it, {
        diff: diff,
        dayText: dayTextOf(diff),
        near: diff >= 0 && diff <= 7,
        passed: diff < 0
      });
    });
}

/**
 * 最近一条未到期且在 N 天内的倒数日（首页提醒条用）。
 * 列表已按日期升序，故第一条命中即最近；无临近项返回 null，调用方静默隐藏。
 */
function nearestWithinDays(list, days, now) {
  var limit = Number(days);
  if (!Number.isFinite(limit)) limit = NEAR_DAYS;
  var hit = null;
  enrichCountdowns(list, now).some(function (it) {
    if (it.diff >= 0 && it.diff <= limit) { hit = it; return true; }
    return false;
  });
  if (!hit) return null;
  return {
    id: hit.id, name: hit.name, date: hit.date,
    diff: hit.diff, dayText: hit.dayText, near: hit.near
  };
}

module.exports = {
  NEAR_DAYS: NEAR_DAYS,
  diffOf: diffOf,
  dayTextOf: dayTextOf,
  enrichCountdowns: enrichCountdowns,
  nearestWithinDays: nearestWithinDays
};
