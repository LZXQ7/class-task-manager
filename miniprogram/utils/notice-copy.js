/**
 * 通知正文复制文案 —— 单一真源纯函数（2026-12-15 · card#823 方案2）
 *
 * 只吃通知项已有的字段（titleText / createdAt / content / linkUrl），
 * 拼「标题 + 发布时间 + 完整正文 + 外链」多行摘要，缺段自动省略、绝不出现 undefined。
 * 折叠态也能复制完整正文：复制读的是 item 全字段，不是 WXML 里被 clamp 的显示片段。
 */
function clean(v) {
  return String(v == null ? '' : v).trim();
}

/**
 * 拼装通知复制文案。
 * @param {object} item 通知项（来自 notice/index.js 的 _all）
 * @returns {string} 多行摘要，无内容返回 ''
 */
function buildNoticeCopy(item) {
  if (!item) return '';
  const parts = [];
  const title = clean(item.titleText || item.title);
  if (title) parts.push(title);
  const at = clean(item.createdAt || item.publishTime || item.publishAt);
  if (at) parts.push(at);
  const content = clean(item.content);
  if (content) parts.push(content);
  const link = clean(item.linkUrl);
  if (link) parts.push(link);
  return parts.join('\n');
}

module.exports = { buildNoticeCopy, clean };
