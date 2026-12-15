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

module.exports = { ymd, quickPills, alignRange, pastQuickPills };
