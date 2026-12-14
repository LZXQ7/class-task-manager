/**
 * 历史考勤「可发群文案」单一真源（2026-12-10，纯函数、只读、无网络/无缓存）
 * ------------------------------------------------------------
 * 文案只消费页面同源展示数据（memberStat / viewMemberList / stat / list / detailList），
 * 不自己再算汇总、不改原始数组，避免发群内容与屏幕不一致（M1 / M5）。
 */
function num(v) {
  const n = Number(v);
  return isFinite(n) ? n : 0;
}

/** 阶段汇总：按当前视角 / 区间 / 分组拼装 */
function phaseSummaryText(ctx) {
  const c = ctx || {};
  const lines = [];
  lines.push(c.className ? ('【' + c.className + ' · 阶段考勤汇总】') : '【阶段考勤汇总】');
  lines.push('区间：' + String(c.dateFrom || '') + ' ~ ' + String(c.dateTo || '') + ' · ' + String(c.groupText || '全体'));

  if (c.viewMode === 'member') {
    const s = c.memberStat || {};
    lines.push('成员统计：旷课 ' + num(s.absent) + ' 次 · 迟到 ' + num(s.late) + ' 次（累计 ' + num(s.lateMinutes) + ' 分）· 请假 ' + num(s.leave) + ' 条');
    // 只列真正有异常的成员：attendanceMemberStats 返回全班（含 anomaly===0 全勤同学），
    // 不过滤会把全勤同学写进「异常成员」并计入「另有 N 人未列出」（2026-12-11）。
    const members = (c.members || [])
      .filter((m) => num(m.anomaly) > 0 || (num(m.absent) + num(m.late) + num(m.leave)) > 0)
      .slice().sort((a, b) => num(b.anomaly) - num(a.anomaly));
    if (!members.length) {
      lines.push('异常成员：无');
    } else {
      lines.push('异常成员（前 8）：');
      members.slice(0, 8).forEach((m) => {
        lines.push('· ' + String(m.noText || '') + ' ' + String(m.name || '') + '：旷 ' + num(m.absent) + ' · 迟 ' + num(m.late) + ' · 假 ' + num(m.leave));
      });
      if (members.length > 8) lines.push('· 另有 ' + (members.length - 8) + ' 人未列出');
    }
  } else {
    const s = c.stat || {};
    lines.push('课次统计：出勤 ' + num(s.normal) + ' · 请假 ' + num(s.leave) + ' · 迟到 ' + num(s.late) + ' · 旷课 ' + num(s.absent));
    const rows = (c.rows || []).slice();
    if (!rows.length) {
      lines.push('课次明细：该区间暂无记录');
    } else {
      lines.push('课次明细：');
      rows.slice(0, 12).forEach((r) => {
        lines.push('· ' + String(r.dateText || '') + ' ' + String(r.periodText || '') + ' · ' + String(r.courseName || '未命名课程')
          + '：出勤 ' + num(r.normal) + ' / 请假 ' + num(r.leave) + ' / 迟到 ' + num(r.late) + ' / 旷课 ' + num(r.absent));
      });
      if (rows.length > 12) lines.push('· 另有 ' + (rows.length - 12) + ' 节课次未列出');
    }
  }
  lines.push('（历史考勤只读汇总）');
  return lines.join('\n');
}

/** 本场异常：空异常与页面一致显示「本节课全勤」 */
function sessionAnomalyText(ctx) {
  const c = ctx || {};
  const lines = [];
  lines.push('【本场异常】' + String(c.dateText || '') + ' · ' + String(c.periodText || '') + ' · '
    + String(c.courseName || '未命名课程') + (c.scopeText ? '（' + c.scopeText + '）' : ''));
  const details = c.details || [];
  if (!details.length) {
    lines.push('本节课全勤，无请假、迟到、旷课');
    return lines.join('\n');
  }
  details.forEach((d) => {
    let line = '· ' + String(d.noText || '') + ' ' + String(d.name || '') + ' ' + String(d.statusText || '');
    if (d.reasonText) line += '（' + d.reasonText + '）';
    if (d.extraText) line += ' ' + d.extraText;
    lines.push(line);
  });
  return lines.join('\n');
}

module.exports = { phaseSummaryText, sessionAnomalyText };
