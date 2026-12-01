#!/usr/bin/env node
/**
 * 门禁：请假申请表单「假条」字段
 * =============================================================
 * 历史口径（2026-11-12）：用户反馈已选假条的静态缩略图是黄底照片本身、
 *   看着奇怪 ⇒ 删掉表单缩略图、只保留「上传假条照片」按钮。
 *   ✅ 当时钉死：无 lv-img-row / lv-img / lv-img-del / onRemoveImage。
 *
 * 本轮口径（2026-12-01，用户在「小程序每日体验洞察」卡片拍板方案3）：
 *   显式**反转**「表单不得有缩略图」这一条 —— 要用已有的 imageThumb（本地临时路径）
 *   做「即传即看」的就地缩略卡片，点开放大核对，避免盲传拍糊/错图。
 *   这是对旧决策的有意覆盖（DECISIONS.md 当日条目已记录来源与理由），
 *   不是「删门禁求绿」：旧的三条不变式（无删除链接 / 无 onRemoveImage /
 *   保留上传按钮与两种文案）继续钉死，只把「无缩略图」翻成「有就地缩略 + 放大预览」。
 *
 * ✅ 本门禁现守的不变式：
 *   1. 表单 WXML 保留上传按钮 lv-upload，文案含「上传假条照片」「重新上传假条照片」；
 *   2. 表单 WXML 有且仅有就地预览节点 lv-shot-wrap / lv-shot，绑定 onPreviewLocalImage；
 *   3. WXML / JS / WXSS 仍无 lv-img* 与 onRemoveImage（不允许「删图」入口回来）；
 *   4. JS 有 onPreviewLocalImage 处理函数，用 wx.previewImage 直接放大本地临时路径。
 *
 * 变异自证：删掉预览节点 / 删掉处理函数 / 把上传按钮文案改掉 ⇒ 对应判据必翻红。
 * 退出码 0 = 过；非 0 = 有问题。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => {
  try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); } catch (e) { return ''; }
};

const WXML = 'miniprogram/pages/leave/index.wxml';
const WXSS = 'miniprogram/pages/leave/index.wxss';
const JS = 'miniprogram/pages/leave/index.js';

/** 判据函数：传入三个文件内容（字符串），返回未通过条数 */
function judge(wxml, wxss, js) {
  let n = 0;
  const push = (c, m) => { if (!c) { n += 1; console.log('FAIL  ' + m); } else { console.log('PASS  ' + m); } };

  // ① 旧口径残留（删除链接 / 删除处理 / 老样式）一律不许回来
  push(!/class="lv-img-row"/.test(wxml), 'WXML 不得再有 lv-img-row（老缩略图整行）');
  push(!/class="lv-img"/.test(wxml), 'WXML 不得再有 lv-img（老缩略图）');
  push(!/class="lv-img-del"/.test(wxml), 'WXML 不得再有 lv-img-del（删除链接）');
  push(!/onRemoveImage/.test(wxml), 'WXML 不得再绑定 onRemoveImage');
  push(!/onRemoveImage/.test(js), 'JS 不得再有 onRemoveImage 处理函数');

  // ② 上传按钮保留（两种文案都在）
  push(/class="lv-upload"/.test(wxml), 'WXML 必须保留 lv-upload 上传按钮容器');
  push(/上传假条照片/.test(wxml), 'WXML 上传按钮文案含「上传假条照片」');
  push(/重新上传假条照片/.test(wxml), 'WXML 已选图后按钮应显示「重新上传假条照片」');

  // ③ 2026-12-01 方案3：就地缩略预览 + 点开放大 + 样式
  push(/class="lv-shot-wrap"/.test(wxml), 'WXML 必须有就地预览容器 lv-shot-wrap');
  push(/class="lv-shot"/.test(wxml), 'WXML 必须有就地缩略图 lv-shot');
  push(/bindtap="onPreviewLocalImage"/.test(wxml), 'WXML 缩略图须绑定 onPreviewLocalImage');
  push(/onPreviewLocalImage\(\)\s*\{/.test(js), 'JS 必须有 onPreviewLocalImage 处理函数');
  push(/wx\.previewImage\(\{\s*urls:\s*\[p\]/.test(js), 'JS 须用本地临时路径直接 wx.previewImage');
  push(/\.lv-shot\s*\{/.test(wxss), 'WXSS 必须有 .lv-shot 样式');

  // ④ WXSS 老死样式清除
  push(!/\.lv-img-row/.test(wxss), 'WXSS 不得再有 .lv-img-row');
  push(!/\.lv-img\b/.test(wxss), 'WXSS 不得再有 .lv-img');
  push(!/\.lv-img-del/.test(wxss), 'WXSS 不得再有 .lv-img-del');

  return n;
}

if (require.main === module) {
  const wxml = read(WXML);
  const wxss = read(WXSS);
  const js = read(JS);

  console.log('── 请假表单「假条」：就地预览 + 重传保留，无删除链接');
  const bad = judge(wxml, wxss, js);
  console.log('\n── 变异自证（改坏任一关键结构必须翻红）');
  let mut = 0;
  const probe = (name, w, s, j) => { if (judge(w, s, j) === 0) { mut++; console.log('FAIL  变异未被抓: ' + name); } else { console.log('PASS  变异被抓: ' + name); } };
  probe('删掉就地预览节点', wxml.replace(/<view wx:if="\{\{imageThumb\}\}" data-pressable class="lv-shot-wrap"[\s\S]*?<\/view>/, ''), wxss, js);
  probe('删掉放大处理函数', wxml, wxss, js.replace(/onPreviewLocalImage\(\)\s*\{[\s\S]*?\n  \},/, ''));
  probe('上传按钮文案丢失', wxml.replace('重新上传假条照片', '换一张'), wxss, js);

  console.log('');
  if (bad) { console.log('[FAIL] ' + bad + ' 项未通过'); process.exit(1); }
  if (mut) { console.log('[FAIL] ' + mut + ' 组变异自证未通过'); process.exit(1); }
  console.log('[PASS] 就地预览与重传保留，删除入口仍封死，变异自证通过');
}

module.exports = { judge };
