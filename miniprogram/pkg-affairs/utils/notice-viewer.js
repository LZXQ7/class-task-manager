/**
 * 通知公告配图查看器手势/页码/原图纯函数（2027-01-02 方案2）
 * ------------------------------------------------------------
 * 只读展示层：对标微信/飞书看图体验，仅派生切图方向、页码文本与原图 URL 列表，
 * 不改 viewerImages / viewerIndex 真源，不触碰通知卡片布局与未读/星标逻辑。
 */

/** 横向位移 >= 50px 且 |dx| > |dy| 时仅多图触发切图；右滑上一张、左滑下一张 */
function swipeDirection(start, end, imageCount) {
  if (!(Number(imageCount) > 1) || !start || !end) return '';
  const dx = Number(end.x) - Number(start.x);
  const dy = Number(end.y) - Number(start.y);
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return '';
  if (Math.abs(dx) < 50 || Math.abs(dx) <= Math.abs(dy)) return '';
  return dx > 0 ? 'prev' : 'next';
}

/** 多图页码（viewerIndex + 1 / length），单图返回空串 */
function pageText(index, total) {
  const n = Number(total);
  if (!Number.isFinite(n) || n <= 1) return '';
  const i = Number(index);
  const cur = Number.isFinite(i) && i >= 0 && i < n ? i : 0;
  return (cur + 1) + ' / ' + n;
}

/** 过滤出可用于 wx.previewImage 的非空图 URL（保持原序、不改入参） */
function nativeUrls(images) {
  return (Array.isArray(images) ? images : []).filter((u) => typeof u === 'string' && u.trim() !== '');
}

/** 当前展示图映射到原生预览 URL：优先页面所见当前图，避免过滤空项后 urls 下标错位 */
function nativeCurrentUrl(images, index) {
  const arr = Array.isArray(images) ? images : [];
  const i = Number(index);
  const pos = Number.isFinite(i) && i >= 0 ? Math.floor(i) : 0;
  const shown = arr[pos];
  if (typeof shown === 'string' && shown.trim() !== '') return shown;
  for (let k = pos; k < arr.length; k++) {
    const u = arr[k];
    if (typeof u === 'string' && u.trim() !== '') return u;
  }
  const urls = nativeUrls(arr);
  return urls[urls.length - 1] || '';
}

module.exports = { swipeDirection, pageText, nativeUrls, nativeCurrentUrl };
