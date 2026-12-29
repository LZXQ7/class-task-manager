/** 通知未读名单脱敏复制（2026-12-20 · card#995 方案3）；纯函数零请求零写入，仅姓名 */
'use strict';
function cleanName(v) { return String(v == null ? '' : v).trim().replace(/\d{6,}/g, '***'); }
function buildUnreadCopy(unacked, title) {
  const names = (Array.isArray(unacked) ? unacked : []).map((x) => cleanName(x && x.name)).filter(Boolean);
  if (!names.length) return '';
  const t = cleanName(title);
  return (t ? ('未读名单 · ' + t) : '未读名单') + '\n' + names.join('、') + '\n（共 ' + names.length + ' 人未读）';
}
/** 2026-12-29 方案2：回执未读 @提醒催办话术（仅姓名、连续 6+ 位数字打码、0 人空串） */
function buildUnreadRemindCopy(unacked, title) {
  const names = (Array.isArray(unacked) ? unacked : [])
    .map((x) => '@' + cleanName(x && x.name)).filter((s) => s.length > 1);
  if (!names.length) return '';
  const t = cleanName(title);
  return '【' + (t ? (t + ' · ') : '') + '确认收到提醒】\n'
    + names.join(' ') + '\n请以上同学尽快确认收到，谢谢配合！';
}

/** 2026-12-29 方案2：当前筛选可见通知的脱敏汇总（带序号 / 标题 / 日期 / 截断摘要） */
function buildNoticeBatchSummary(list, filterDesc) {
  const items = Array.isArray(list) ? list : [];
  if (!items.length) return '';
  const desc = cleanName(filterDesc);
  const lines = ['【通知汇总' + (desc ? (' · ' + desc) : '') + '】', '共 ' + items.length + ' 条'];
  items.forEach((x, i) => {
    const title = cleanName(x && x.titleText);
    const date = cleanName(x && (x.dayLabel || x.relativeTime || x.dateText || x.createdAt || ''));
    const raw = String((x && x.content) || '').replace(/\s+/g, ' ').trim();
    const body = cleanName(raw);
    const brief = body.length > 60 ? (body.slice(0, 60) + '…') : body;
    lines.push('');
    lines.push((i + 1) + '. ' + (title || '班级通知') + (date ? ('（' + date + '）') : ''));
    if (brief) lines.push('   ' + brief);
  });
  return lines.join('\n');
}

module.exports = { buildUnreadCopy, buildUnreadRemindCopy, buildNoticeBatchSummary, cleanName };
