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

/** 2026-12-25 方案3：连续 6+ 位数字打码（与 leave-copy 同口径，零完整学号/手机号） */
function maskLongDigits(s) {
  return String(s == null ? '' : s).replace(/\d{6,}/g, (m) => m.slice(0, 2) + '****' + m.slice(-2));
}

/** 2026-12-25 方案3：出勤率整数百分比，分母 0 兜底 0%（normal / 总人数） */
function attendanceRate(row) {
  const r = row || {};
  const normal = num(r.normal);
  const total = normal + num(r.leave) + num(r.late) + num(r.absent);
  if (total <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round(normal * 100 / total)));
}

function rateText(row) {
  return attendanceRate(row) + '%';
}

/** 2026-12-25 方案3：按成员 5 维排序（总异常/旷课/迟到分/请假/学号），默认总异常与旧版一致 */
const MEMBER_SORT_OPTS = [
  { key: 'anomaly', text: '总异常' },
  { key: 'absent', text: '旷课' },
  { key: 'late', text: '迟到分' },
  { key: 'leave', text: '请假' },
  { key: 'seq', text: '学号' }
];
function sortMembers(list, sortKey) {
  const key = MEMBER_SORT_OPTS.some((o) => o.key === sortKey) ? sortKey : 'anomaly';
  const cmp = (a, b) => {
    const d = num(b.anomaly) - num(a.anomaly);
    return d !== 0 ? d : num(a.seq) - num(b.seq);
  };
  return (list || []).slice().sort((a, b) => {
    if (key === 'absent') {
      const d = num(b.absent) - num(a.absent);
      return d !== 0 ? d : cmp(a, b);
    }
    if (key === 'late') {
      const d = num(b.lateMinutes) - num(a.lateMinutes);
      return d !== 0 ? d : (num(b.late) - num(a.late)) || cmp(a, b);
    }
    if (key === 'leave') {
      const d = num(b.leave) - num(a.leave);
      return d !== 0 ? d : cmp(a, b);
    }
    if (key === 'seq') {
      return (num(a.seq) - num(b.seq)) || cmp(a, b);
    }
    return cmp(a, b);
  });
}

/** 2026-12-25 方案3：单人异常课次明细复制（脱敏，与屏幕同源；0 条返回空串） */
function memberAnomalyText(ctx) {
  const c = ctx || {};
  const details = c.details || [];
  if (!details.length) return '';
  const lines = ['【个人考勤异常记录】'];
  const who = [maskLongDigits(String(c.noText || '').trim()), maskLongDigits(String(c.name || '').trim()),
    c.groupText ? '（' + maskLongDigits(String(c.groupText).trim()) + '）' : ''].filter(Boolean).join(' ');
  lines.push('成员：' + who + (c.dateFrom ? (' · 区间 ' + String(c.dateFrom) + ' ~ ' + String(c.dateTo || '')) : ''));
  details.forEach((d) => {
    let line = '· ' + String(d.dateText || '') + (d.periodText ? ' ' + String(d.periodText) : '')
      + ' · ' + maskLongDigits(String(d.courseName || '请假').trim())
      + ' · ' + String(d.statusText || '');
    if (d.reasonText) line += '（' + maskLongDigits(String(d.reasonText).trim()) + '）';
    if (d.extraText) line += ' ' + maskLongDigits(String(d.extraText).trim());
    lines.push(line);
  });
  return lines.join('\n');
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
    // 2026-12-25 方案3：同步附出勤率（分母 0 兜底 0%，不出现 NaN）
    lines.push('课次统计：出勤 ' + num(s.normal) + ' · 请假 ' + num(s.leave) + ' · 迟到 ' + num(s.late) + ' · 旷课 ' + num(s.absent)
      + ' · 出勤率 ' + rateText(s));
    const rows = (c.rows || []).slice();
    if (!rows.length) {
      lines.push('课次明细：该区间暂无记录');
    } else {
      lines.push('课次明细：');
      rows.slice(0, 12).forEach((r) => {
        lines.push('· ' + String(r.dateText || '') + ' ' + String(r.periodText || '') + ' · ' + String(r.courseName || '未命名课程')
          + '：出勤 ' + num(r.normal) + ' / 请假 ' + num(r.leave) + ' / 迟到 ' + num(r.late) + ' / 旷课 ' + num(r.absent)
          + ' · 出勤率 ' + rateText(r));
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

module.exports = {
  phaseSummaryText, sessionAnomalyText,
  maskLongDigits, attendanceRate, rateText, MEMBER_SORT_OPTS, sortMembers, memberAnomalyText
};
