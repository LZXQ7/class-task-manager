/**
 * 成员页请假汇报与历史按人频次汇总（2026-12-24 · card#1122 方案3）
 * ------------------------------------------------------------
 * ① 今日在位与请假脱敏汇报文本：人数口径与顶部 leaveStat 同源，
 *    A/B 组分列姓名 + 时段 + 事由，连续 6 位及以上数字打码、零完整学号；
 * ② 历史筛选切片按人频次与累计自然天数降序汇总，剔除 CANCELLED。
 * 只读纯函数：零 wx / 零 storage / 零请求，绝不篡改 leaveHistory / leaveList 真源。
 */
'use strict';

const REASON_TEXT = { PUBLIC: '公假', SICK: '病假', PERSONAL: '事假', OTHER: '其他' };

/** 连续 6 位及以上数字只留首尾各 2 位，中间打码 */
function maskLongDigits(s) {
  return String(s == null ? '' : s).replace(/\d{6,}/g, (m) => m.slice(0, 2) + '**' + m.slice(-2));
}

/** YYYY-MM-DD → UTC 毫秒；非法返回 null */
function dateMs(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s == null ? '' : s).trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const t = Date.UTC(y, mo - 1, d);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() + 1 !== mo || back.getUTCDate() !== d) return null;
  return t;
}

/** 含首尾自然天数；倒挂或非法日期返回 0（fail-closed） */
function naturalDays(start, end) {
  const a = dateMs(start);
  const b = dateMs(end);
  if (a === null || b === null || b < a) return 0;
  return Math.floor((b - a) / 86400000) + 1;
}

/** 事由中文文本（OTHER 附手填说明） */
function reasonOf(row) {
  const key = String((row && row.reason) || '');
  const base = REASON_TEXT[key] || '';
  const note = String((row && row.reasonNote) || '').trim().slice(0, 30);
  return key === 'OTHER' && note ? ('其他：' + note) : base;
}

/**
 * 今日脱敏汇报文本：人数与顶部 leaveStat 同源，A/B 组逐行姓名 + 时段 + 事由。
 * @param {{date?:string, leaveStat?:object, leaveListA?:Array, leaveListB?:Array}} info
 */
function buildTodayReport(info) {
  const d = info || {};
  const stat = d.leaveStat || {};
  const num = (v) => (v == null ? 0 : Math.max(0, Number(v) || 0));
  const lines = ['今日请假汇报' + (d.date ? '（' + d.date + '）' : '')];
  lines.push('全体在位 ' + num(stat.onAll) + ' 人，请假 ' + num(stat.leave) + ' 人');
  lines.push('A 组在位 ' + num(stat.onA) + ' 人 / 请假 ' + num(stat.leaveA) + ' 人；B 组在位 ' + num(stat.onB) + ' 人 / 请假 ' + num(stat.leaveB) + ' 人');
  ['A', 'B'].forEach((tag) => {
    const rows = tag === 'A' ? (d.leaveListA || []) : (d.leaveListB || []);
    lines.push(tag + ' 组请假：' + (rows.length ? '' : '无'));
    rows.forEach((row) => {
      if (!row) return;
      const name = String(row.name || '');
      const slot = String(row.slotText || '');
      const reason = reasonOf(row);
      const span = (row.startDate && row.endDate && row.startDate !== row.endDate)
        ? (' ' + row.startDate + '~' + row.endDate) : '';
      lines.push('  ' + name + span + (slot ? ' ' + slot : '') + (reason ? ' ' + reason : ''));
    });
  });
  return maskLongDigits(lines.join('\n'));
}

/**
 * 历史筛选切片按人频次与累计自然天数降序汇总；剔除 CANCELLED（已撤销）。
 * 返回 [{memberId, name, count, days, key}]，纯派生、不改入参数组。
 */
function buildPersonSummary(rows) {
  const map = {};
  (rows || []).forEach((x) => {
    if (!x || x.state === 'CANCELLED' || x.status === 'CANCELLED') return;
    const name = String(x.name || '');
    // 与 roster.onHistPersonTap 的 if (hit.memberId) 同源：仅正数 ID 才按 ID 分组，
    // 否则 memberId=0/'' 的不同成员会撞在同一键 'id_0' 上错并统计。
    const mid = Number(x.memberId) || 0;
    const key = mid > 0 ? ('id_' + mid) : ('n_' + name);
    const days = naturalDays(x.startDate, x.endDate);
    if (!map[key]) map[key] = { memberId: mid, name: name, count: 0, days: 0, key: key };
    map[key].count += 1;
    map[key].days += days;
  });
  return Object.keys(map).map((k) => map[k]).sort((a, b) =>
    (b.count - a.count) || (b.days - a.days) || String(a.name).localeCompare(String(b.name), 'zh')
  );
}

module.exports = { maskLongDigits, dateMs, naturalDays, reasonOf, buildTodayReport, buildPersonSummary };
