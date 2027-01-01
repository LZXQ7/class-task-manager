/**
 * 请假日期快捷胶囊「今天 / 明天 / 后天」（班委代登共用，纯函数）
 * ------------------------------------------------------------
 * 只在打开弹层时现算，不落 storage（M5 跨日残留）。
 * 顺延规则：手选开始日期晚于结束日期时，结束日期对齐到开始日期。
 */

function ymd(d) {
  const p = (n) => (n < 10 ? '0' + n : '' + n);
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

/** 生成三枚胶囊：[{key,text,date}]，日期按本地时区 */
function quickPills(now) {
  const base = now || new Date();
  const at = (offset) => ymd(new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset));
  return [
    { key: 'today', text: '今天', date: at(0) },
    { key: 'tomorrow', text: '明天', date: at(1) },
    { key: 'dayAfter', text: '后天', date: at(2) }
  ];
}

/**
 * 课堂考勤快捷日期「今天 / 昨天 / 前天」（2026-12-15 · card#823 方案3）。
 * 只读现算、不落 storage（M5 跨日残留）；与 quickPills 共用 ymd，零回归。
 * @returns {Array<{key,text,date}>}
 */
function pastQuickPills(now) {
  const base = now || new Date();
  const at = (offset) => ymd(new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset));
  return [
    { key: 'today', text: '今天', date: at(0) },
    { key: 'yesterday', text: '昨天', date: at(-1) },
    { key: 'dayBefore', text: '前天', date: at(-2) }
  ];
}

/** 结束 < 开始时顺延对齐到开始；正常区间原样返回 */
function alignRange(start, end) {
  if (start && end && end < start) return start;
  return end;
}

/** 严格 YYYY-MM-DD（UTC 排除 2-30 等假日期），与 pkg-affairs/utils/leave-range-check.isYmd 同源 */
function isYmd(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function utcDay(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN;
}

function ymdUtc(ms) {
  const d = new Date(ms);
  return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
}

/**
 * 起日联动快捷时长（2027-01-01 方案1）：含首尾共 days 天，结束日 = startDate + (days - 1) 天，
 * 超过 maxDate 夹取到 maxDate；非法起始日 / 非 1..30 整数天数 fail-closed 返回 ''。
 * 纯日期运算，零 wx/storage；与 pkg-affairs/utils/leave-range-check.calcEndDateByDays 同源。
 */
function addDaysClamped(startDate, days, maxDate) {
  if (!isYmd(startDate)) return '';
  const n = Number(days);
  if (!Number.isInteger(n) || n < 1 || n > 30) return '';
  const start = utcDay(startDate);
  let end = start + (n - 1) * 86400000;
  const max = isYmd(maxDate) ? utcDay(maxDate) : NaN;
  if (isFinite(max) && end > max) end = max;
  if (end < start) return '';
  return ymdUtc(end);
}

/**
 * 区间天数信息（2027-01-01 方案1）：含首尾自然天数，倒挂（endDate < startDate）标 reversed，
 * 返回 { days, reversed, text }（text：倒挂「结束日期早于开始日期」/「1 天」/「共 N 天」/ 非法 ''）。
 */
function rangeDaysInfo(startDate, endDate) {
  if (!isYmd(startDate) || !isYmd(endDate)) return { days: 0, reversed: false, text: '' };
  const a = utcDay(startDate), b = utcDay(endDate);
  if (b < a) return { days: 0, reversed: true, text: '结束日期早于开始日期' };
  const days = Math.floor((b - a) / 86400000) + 1;
  return { days: days, reversed: false, text: days === 1 ? '1 天' : '共 ' + days + ' 天' };
}

module.exports = { ymd, quickPills, alignRange, pastQuickPills, addDaysClamped, rangeDaysInfo };
