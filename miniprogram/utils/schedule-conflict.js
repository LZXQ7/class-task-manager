/** 课表同日时间冲突检测（2026-12-20 · card#995 方案1）；纯函数零请求零写入 */
'use strict';
function minsOfTime(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t == null ? '' : t).trim());
  if (!m) return 0;
  const h = Number(m[1]), mi = Number(m[2]);
  return h > 23 || mi > 59 ? 0 : h * 60 + mi;
}
function rangeOf(c, map) {
  const p = Number(c && c.period) || 0, pt = map[p];
  if (pt) { const s = minsOfTime(pt.start), e = minsOfTime(pt.end); if (s > 0 && e > s) return { s, e, fallback: false }; }
  return { s: p, e: p + 1, fallback: true }; // 无时刻回退节次号 [p,p+1)
}
function sameScope(a, b) { // 全体↔全体 / 同A / 同B / 同人选修；A/B 与跨组不报
  if (a.personal || b.personal) return !!(a.personal && b.personal);
  return (a.groupScope || null) === (b.groupScope || null);
}
function overlaps(r1, r2) { return r1.s < r2.e && r2.s < r1.e; }
function keyOf(c) { return c.personal ? ('p' + Number(c.pid)) : String(c.sessionId); }
function findConflicts(courses, periodTime) {
  const map = {};
  (periodTime || []).forEach((p) => { const n = Number(p && p.period) || 0; if (n) map[n] = p; });
  const byDay = {};
  (courses || []).forEach((c) => {
    if (!c || c.movedOut || c.isHoliday) return;
    const d = Number(c.dayOfWeek); if (d) (byDay[d] || (byDay[d] = [])).push(c);
  });
  const conflicts = [], keys = {};
  Object.keys(byDay).forEach((day) => {
    const arr = byDay[day];
    for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
      const a = arr[i], b = arr[j];
      if (!sameScope(a, b)) continue;
      const ka = keyOf(a), kb = keyOf(b); if (ka === kb) continue;
      const ra = rangeOf(a, map), rb = rangeOf(b, map);
      if (ra.fallback !== rb.fallback || !overlaps(ra, rb)) continue;
      const na = a.name || '课程', nb = b.name || '课程';
      conflicts.push({ key: day + '-' + ka + '-' + kb, day: Number(day),
        dayText: ['', '一', '二', '三', '四', '五', '六', '日'][Number(day)] || '',
        nameA: na, nameB: nb, period: Number(a.period) || 0, desc: na + ' 与 ' + nb + ' 时间重叠' });
      keys[ka] = true; keys[kb] = true;
    }
  });
  return { count: conflicts.length, conflicts, keys };
}
module.exports = { findConflicts, minsOfTime, rangeOf, sameScope, overlaps, keyOf };
