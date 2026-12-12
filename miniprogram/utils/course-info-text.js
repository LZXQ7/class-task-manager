/**
 * 课堂情况 / 考勤汇报文本拼装 —— 单一真源纯函数（2026-12-09 方案二）
 * ================================================================
 * 首页「课堂情况」与考勤页「复制考勤汇报」共用这一份拼装逻辑（M1 单一真源），
 * 杜绝两处各写一份导致「看到的≠复制的」或口径漂移。
 *
 * 纯函数：不读写 data、不 setData、不碰 storage，只吃参数返回一个结果对象。
 * · 显式传入日期 dayStr（YYYY-MM-DD）：首页传今天，考勤页传所选日期（今日/历史均可）。
 * · 请假口径严守既有门禁：按时段交集、跨天假首中末日、不误用 over（over 是「已过时段」
 *   不是「已撤销」）、单组课按 groupScope 过滤、迟到分钟选填、缺勤与实到口径。
 */
const util = require('./util');

/** 大节描述（与首页旧 PERIOD_BIG_TEXT 逐字同源，门禁按字面抽取这两组常量） */
const PERIOD_BIG_TEXT = ['', '上午第一大节', '上午第二大节', '下午第一大节', '下午第二大节', '晚上第一大节'];
const CN_NUM = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
function bigPeriodText(period) {
  const n = Number(period) || 0;
  return PERIOD_BIG_TEXT[n] || ('第' + (CN_NUM[n] || n) + '大节');
}

/**
 * @param s         课次：{ period, name, groupScope, periodTime:{start,end} }
 * @param roster    本班在册名单（已滤停用与辅导员）
 * @param leaveList 该日生效请假的全列（含 startTime/endTime/startDate/endDate；撤销记录不在其中）
 * @param attList   该课次考勤记录（[{memberId,status,lateMinutes}]；未传则只算请假）
 * @param dayStr    显式日期 YYYY-MM-DD；不传回落 util.todayStr()（首页今日口径）
 * @returns {{text:string, lines:string[], expected:number, actual:number, absentees:Array}}
 */
function buildCourseInfoText(s, roster, leaveList, attList, dayStr) {
  const rows = roster || [];
  const att = attList || [];
  // 应到 = 课次涉及的组（groupScope 空 = 全体）
  const scope = String((s && s.groupScope) || '').trim();
  const inScope = (x) => (!scope || String(x.groupTag || '') === scope);
  const expected = rows.filter(inScope).length;
  // 请假者口径：课堂情况问「这节课谁没来」，答案是「在这节课的时间范围内请过假」的人，
  // 与「此刻还在不在假」无关。用日期口径全列（leaveList）而非实时名单。
  const pt = (s && s.periodTime) || null;
  const cs = String((pt && pt.start) || '');
  const ce = String((pt && pt.end) || '');
  // ⚠️ 同一天才有交集可言；跨天假（startDate≠ 上课时那天）按日期覆盖判。
  const day = String(dayStr || util.todayStr());
  const overlap = (x) => {
    // ⚠️⚠️ **不要用 `x.over` 过滤**：它是「已过时段」的意思，
    // **不是「已撤销」**。已撤销的记录根本不会出现在 leaveBoard.list 里（后端只查 APPROVED）。
    const d0 = String(x.startDate || '');
    const d1 = String(x.endDate || d0);
    if (day && (d0 > day || d1 < day)) return false;   // 假期不覆盖上课那天
    // 整天假（无时段）⇒ 整天都算
    if (!x.startTime || !x.endTime) return true;
    // ⚠️ 课次没拿到时段（periodTime 为 null）⇒ 退化为「当天请假就算」，
    // 宁可多算，不可漏算——漏算会让班长把缺席的人报成全勤。
    if (!cs || !ce) return true;
    /* 跨天连续区间（与后端 inLeaveWindow / 请假卡 markOver 同构）：
     *   首日只卡下界、末日只卡上界、中间整天（含晚上）连续。 */
    if (d0 && d1 && d0 !== d1) {
      const s = String(x.startTime), e = String(x.endTime);
      if (day <= d0) return ce >= s;   // 首日：只看下界（课程结束 ≥ 请假开始）
      if (day >= d1) return cs <= e;   // 末日：只看上界（课程开始 ≤ 请假结束）
      return true;                     // 中间整天（含晚上）连续
    }
    // 有交集：leaveStart <= courseEnd 且 leaveEnd >= courseStart
    return String(x.startTime) <= ce && String(x.endTime) >= cs;
  };
  // 请假者也必须落在同一组口径内：单组课里，别组的人请假不该扣这节课的应到
  const absentees = (leaveList || []).filter(inScope).filter(overlap);
  const actual = Math.max(0, expected - absentees.length);
  // ============ 模板 ============
  //  M月D日星期X / 上午第一大节 / 课程:课程名 / 请假人员：姓名 学号 / 公假人员: / 迟到： / 旷课： / 无迟到旷课情况
  // 首尾不加【】；空段整段省略；每行「姓名 完整学号」；迟到/旷课只在两者皆空时输出兜底句。
  const isPublic = (x) => String(x.reason || '') === 'PUBLIC';
  const publicRows = absentees.filter(isPublic);
  const leaveRows = absentees.filter((x) => !isPublic(x));
  const dateText = util.md(day) + '星期' + util.weekdayShort(util.weekdayOfNum(day));
  const lines = [
    dateText,
    bigPeriodText(s && s.period),
    '课程:' + ((s && s.name) || '')
  ];
  if (leaveRows.length) {
    lines.push('请假人员：');
    leaveRows.forEach((x) => {
      lines.push((x.name || '') + ' ' + String(x.studentNo || ''));
    });
  }
  if (publicRows.length) {
    lines.push('公假人员:');
    publicRows.forEach((x) => {
      lines.push((x.name || '') + ' ' + String(x.studentNo || ''));
    });
  }
  // 迟到 / 旷课两段：只认本课次适用组（inScope），且请假者已在前两段出现时不重复列入。
  // 按 memberId 反查名单取完整学号（考勤表只存 memberId，不存姓名/学号）。
  const byId = {};
  rows.forEach((m) => { byId[Number(m.id)] = m; });
  const leaveIds = {};
  absentees.forEach((x) => { leaveIds[Number(x.memberId)] = true; });
  const lateRows = [];
  const absentRows = [];
  (att || []).forEach((a) => {
    const id = Number(a && a.memberId) || 0;
    const m = byId[id];
    if (!m || !inScope(m) || leaveIds[id]) return;
    const line = (m.name || '') + ' ' + String(m.studentNo || '');
    if (a.status === 'ABSENT') absentRows.push(line);
    else if (a.status === 'LATE') lateRows.push(line);
  });
  if (lateRows.length) {
    lines.push('迟到：');
    lateRows.forEach((line) => lines.push(line));
  }
  if (absentRows.length) {
    lines.push('旷课：');
    absentRows.forEach((line) => lines.push(line));
  }
  if (!lateRows.length && !absentRows.length) lines.push('无迟到旷课情况');
  const text = lines.filter((l) => !!l).join('\n');
  return {
    text,
    lines: text.split('\n'),
    expected,
    actual,
    absentees
  };
}

module.exports = { buildCourseInfoText, bigPeriodText, PERIOD_BIG_TEXT, CN_NUM };
