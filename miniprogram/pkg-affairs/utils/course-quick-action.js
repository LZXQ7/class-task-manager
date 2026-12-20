'use strict';
/**
 * 今日课次一键请假 / 换班预填（2026-12-19 方案③，纯函数只读派生）
 * ------------------------------------------------------------
 * 从首页「今日课次」当前真实课次派生预填参数，直达**现有**请假页与课表调课页：
 * 零新页、零新接口、零云函数。预填值全部走白名单校验，绝不绕过假条必传 / 冲突校验 / 调课权限门控。
 * 本模块无 wx / getApp / storage 依赖，供页面与门禁共用（M1/M5）。
 */

/** 本地日期 YYYY-MM-DD */
function ymdOf(d) {
  const x = (d instanceof Date && !isNaN(d.getTime())) ? d : new Date();
  return x.getFullYear() + '-' + ('0' + (x.getMonth() + 1)).slice(-2) + '-' + ('0' + x.getDate()).slice(-2);
}

/** 起课时间 → 请假时段键（与请假页 PERIOD_DEFS_FRONT 的 am/pm/eve 同口径） */
function periodKeyOf(startTime) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(startTime == null ? '' : startTime));
  if (!m) return '';
  const h = +m[1];
  return h < 12 ? 'am' : (h < 18 ? 'pm' : 'eve');
}

/** YYYY-MM-DD 合法性（严格格式 + 回读校验，挡住 2026-13-40 之类） */
function validYmd(s) {
  const v = String(s == null ? '' : s);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(+v.slice(0, 4), +v.slice(5, 7) - 1, +v.slice(8, 10));
  return !isNaN(d.getTime()) && ymdOf(d) === v;
}

/** 从当前课次派生请假预填：今天日期 + 一个时段（无起课时间则留空=全天，不臆造） */
function leavePrefillOf(session, now) {
  const s = session || {};
  const start = String((s.periodTime && s.periodTime.start) || '');
  const key = periodKeyOf(start);
  return {
    date: ymdOf(now),
    periods: key ? [key] : [],
    periodKey: key,
    courseName: String(s.name || ''),
    sessionId: Number(s.sessionId) || Number(s.id) || 0
  };
}

/** 请假页 onLoad 白名单解析：非法日期/时段一律丢弃，保持表单默认今天+全天 */
function parseLeavePrefill(options) {
  const o = options || {};
  const date = validYmd(o.date) ? o.date : '';
  const raw = String(o.periods == null ? '' : o.periods).split(',').map((x) => x.trim());
  const allowed = ['am', 'pm', 'eve'];
  const periods = allowed.filter((k) => raw.indexOf(k) >= 0);
  return { date, periods };
}

/** 课表调课页 onLoad 白名单解析：sid 必须是正整数，key 必须是既有调课动作 */
function parseShiftPrefill(options) {
  const o = options || {};
  const sid = Number(o.sid) || 0;
  const key = String(o.key || 'week');
  if (!Number.isSafeInteger(sid) || sid <= 0) return { sid: 0, key: '' };
  if (['week', 'multi', 'room', 'off', 'list'].indexOf(key) < 0) return { sid: 0, key: '' };
  return { sid, key };
}

module.exports = { ymdOf, periodKeyOf, validYmd, leavePrefillOf, parseLeavePrefill, parseShiftPrefill };
