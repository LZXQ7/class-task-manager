/**
 * 课表「本周按天调课」提示统计（v1.0.9.83）
 * ------------------------------------------------------------
 * 病灶（M5 状态语义隐式契约）：`tt.shifts()` 返回的是**全学期**按天调课，
 *   而课表下方提示写的是「本周有 N 处按天调课」—— 直接 `if (shList.length)`
 *   会把任意一周的调课都算进当前周，哪怕本周一处也没有也照显「本周有 1 处」。
 * 修法：单一真源纯函数，基于本周周一至周日 7 天日期集合过滤，
 *   仅统计调出日（from）或调入日（to）落在本周的条数，同一条 from/to 均在本周不重复计数；
 *   本周为 0 时返回空串不展示提示。
 */
const dayOf = (ds) => String(ds == null ? '' : ds).slice(0, 10);

/** 本周按天调课条数（from/to 命中本周任一即计 1 条，去重） */
function weekShiftCount(shifts, weekDates) {
  if (!Array.isArray(shifts) || !Array.isArray(weekDates)) return 0;
  const days = new Set();
  weekDates.forEach((d) => { const s = dayOf(d); if (s) days.add(s); });
  if (!days.size) return 0;
  let n = 0;
  for (let i = 0; i < shifts.length; i++) {
    const s = shifts[i] || {};
    if (days.has(dayOf(s.from)) || days.has(dayOf(s.to))) n++;
  }
  return n;
}

/** 提示文案：本周 0 处返回空串（不展示），否则「本周有 N 处按天调课」 */
function weekShiftTip(shifts, weekDates) {
  const n = weekShiftCount(shifts, weekDates);
  return n ? ('本周有 ' + n + ' 处按天调课') : '';
}

module.exports = { dayOf, weekShiftCount, weekShiftTip };
