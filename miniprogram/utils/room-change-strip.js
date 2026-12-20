'use strict';
/** 午休边界（分钟）：上午 12:00 前结束 + 下午 13:00 后开始 ⇒ 跨午休，不算课间通勤。
 *  与请假页 PERIOD_DEFS_FRONT 的 am.end=12:00 / pm.start=13:00 同口径（M1）。 */
const LUNCH_END = 12 * 60;
const LUNCH_BEGIN = 13 * 60;
/** 纯判定：上一节结束落在午休前、下一节开始落在午休后 ⇒ 午休跨越，不出通勤细带。 */
function isLunchBreakGap(prevEndMin, nextStartMin) {
  return prevEndMin != null && nextStartMin != null && prevEndMin <= LUNCH_END && nextStartMin >= LUNCH_BEGIN;
}
/** 相邻异教室通勤细带：只读派生，时间解析由调用方注入（M1）；返回新数组不改入参。
 *  2026-12-19：跨午休的相邻对（上午末节→下午首节）不显示，午休不算课间通勤。 */
function buildRoomChangeStrips(sessions, mins) {
  const list = Array.isArray(sessions) ? sessions : [];
  const parse = typeof mins === 'function' ? mins : null;
  return list.map((s, i) => {
    const cur = s || {}, prev = i > 0 ? list[i - 1] : null;
    let strip = '';
    if (parse && prev && !cur.isPersonal && !prev.isPersonal) {
      const from = String(prev.room || ''), to = String(cur.room || '');
      const pe = parse(prev.periodTime && prev.periodTime.end), ns = parse(cur.periodTime && cur.periodTime.start);
      if (from && to && from !== to && pe != null && ns != null && ns > pe && !isLunchBreakGap(pe, ns)) {
        strip = '换教室·课间' + (ns - pe) + '分钟';
      }
    }
    return Object.assign({}, cur, { roomChangeStrip: strip });
  });
}
module.exports = { buildRoomChangeStrips, isLunchBreakGap };
