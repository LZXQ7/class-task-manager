/** 通知未读名单脱敏复制（2026-12-20 · card#995 方案3）；纯函数零请求零写入，仅姓名 */
'use strict';
function cleanName(v) { return String(v == null ? '' : v).trim().replace(/\d{6,}/g, '***'); }
function buildUnreadCopy(unacked, title) {
  const names = (Array.isArray(unacked) ? unacked : []).map((x) => cleanName(x && x.name)).filter(Boolean);
  if (!names.length) return '';
  const t = cleanName(title);
  return (t ? ('未读名单 · ' + t) : '未读名单') + '\n' + names.join('、') + '\n（共 ' + names.length + ' 人未读）';
}
module.exports = { buildUnreadCopy, cleanName };
