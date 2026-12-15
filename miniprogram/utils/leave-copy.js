/**
 * 首页请假名单复制文案 —— 单一真源纯函数（2026-12-15 · card#823 方案1）
 *
 * 只吃首页请假弹层已有的 leaveHomeListA / leaveHomeListB + 班级名 + 日期，
 * 拼一段可直接发群的脱敏摘要，「看到的名单」与「复制的名单」同源。
 *
 * 安全红线（M3 静默失败反向）：
 *   · 永不输出完整学号 / 手机号 —— 所有字段过 maskLongDigits，连续 ≥6 位数字打码；
 *   · 不输出假条 fileID / image / leaveId / seq 等内部字段，不写云端、不群发；
 *   · 0 人返回空串，调用方据此给「暂无名单」提示，不复制一个空壳。
 */
function maskLongDigits(s) {
  return String(s == null ? '' : s).replace(/\d{6,}/g, (m) => m.slice(0, 2) + '****' + m.slice(-2));
}

/** 时段：同日起止合并为「YYYY-MM-DD HH:mm-HH:mm」，跨天用「起~止」，缺段自动省略 */
function timeText(x) {
  if (!x) return '';
  const d0 = String(x.startDate || '').trim();
  const d1 = String(x.endDate || '').trim();
  const s = String(x.startTime || '').trim();
  const e = String(x.endTime || '').trim();
  let date = '';
  if (d0 && d1 && d0 !== d1) date = d0 + '~' + d1;
  else if (d0) date = d0;
  else if (d1) date = d1;
  const period = s && e ? (s + '-' + e) : (s || e || '');
  return date + (period ? ' ' + period : '');
}

/**
 * 拼装脱敏请假名单。
 * @param {string} className 班级名（首页 leaveHomeClassName）
 * @param {string} date 日期（首页 leaveHomeDate）
 * @param {Array} listA A 组展示列表（已按事由筛选）
 * @param {Array} listB B 组展示列表（已按事由筛选）
 * @returns {string} 摘要文本，0 人返回 ''
 */
function buildLeaveCopy(className, date, listA, listB) {
  const cls = maskLongDigits(String(className || '').trim()) || '本班';
  const d = maskLongDigits(String(date || '').trim());
  const groups = [['A组', listA], ['B组', listB]];
  const lines = [];
  groups.forEach((g) => {
    const rows = Array.isArray(g[1]) ? g[1] : [];
    const members = [];
    rows.forEach((x) => {
      if (!x) return;
      const name = maskLongDigits(String(x.name || '').trim());
      if (!name) return;
      const reason = maskLongDigits(String(x.reasonText || '').trim());
      const t = timeText(x);
      members.push(name + (reason ? '（' + reason + '）' : '') + (t ? ' ' + t : ''));
    });
    if (members.length) lines.push(g[0] + '（' + members.length + '人）：' + members.join('、'));
  });
  if (!lines.length) return '';
  return cls + (d ? ' ' + d : '') + '请假名单\n' + lines.join('\n');
}

module.exports = { buildLeaveCopy, maskLongDigits, timeText };
