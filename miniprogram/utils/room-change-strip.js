'use strict';
/** 相邻异教室通勤细带：只读派生，时间解析由调用方注入（M1）；返回新数组不改入参。 */
function buildRoomChangeStrips(sessions, mins) {
  const list = Array.isArray(sessions) ? sessions : [];
  const parse = typeof mins === 'function' ? mins : null;
  return list.map((s, i) => {
    const cur = s || {}, prev = i > 0 ? list[i - 1] : null;
    let strip = '';
    if (parse && prev && !cur.isPersonal && !prev.isPersonal) {
      const from = String(prev.room || ''), to = String(cur.room || '');
      const pe = parse(prev.periodTime && prev.periodTime.end), ns = parse(cur.periodTime && cur.periodTime.start);
      if (from && to && from !== to && pe != null && ns != null && ns > pe) strip = '换教室·课间' + (ns - pe) + '分钟';
    }
    return Object.assign({}, cur, { roomChangeStrip: strip });
  });
}
module.exports = { buildRoomChangeStrips };
