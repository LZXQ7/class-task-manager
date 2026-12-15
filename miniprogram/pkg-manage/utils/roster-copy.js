/**
 * 「复制未绑定名单」文案唯一真源（2026-12-15 · card#812 方案一）
 * ============================================================
 * 只做纯拼装 + 剪贴板调用：不读页面 data、不发请求、不碰云端。
 * 权限门控由页面（wxml wx:if + 方法入口双闸）负责，本模块不替页面判身份；
 * 但**只接受调用方传入的已过滤名单**，且对外文案永不出现完整学号 / 手机号。
 *
 * 合规边界（个人主体小程序）：仅「姓名(学号后两位)」，绝不群发消息、绝不写云端。
 * 学号后两位优先用 _loadMembers 已按 util.seqOf 派生的 seq，缺失时才现算一次尾号。
 */
'use strict';

const util = require('../../utils/util');

/** 学号后两位（数字转字符串）；seq 是名单上游统一派生的真源，缺失才从完整学号现算 */
function tailOf(row) {
  if (!row) return '';
  if (row.seq !== undefined && row.seq !== null && row.seq !== '') return String(row.seq);
  const digits = String(row.studentNo == null ? '' : row.studentNo).replace(/\D/g, '');
  if (!digits) return '';
  const n = util.seqOf(digits);
  return n ? String(n) : '';
}

/**
 * info = { className, members }
 *   className : 班级名（只作文案前缀，为空则不出现空前缀）
 *   members   : 已过滤的未绑定成员数组（每项含 name，可选 seq / studentNo）
 * 返回单段文案；名单为空或无任何有效姓名时返回 ''（调用方据此不弹剪贴板）。
 */
function buildUnboundCopyText(info) {
  if (!info) return '';
  const members = info.members || [];
  if (!members.length) return '';
  const parts = [];
  members.forEach(function (m) {
    if (!m || !m.name) return;
    const tail = tailOf(m);
    parts.push(tail ? (m.name + '(' + tail + ')') : String(m.name));
  });
  if (!parts.length) return '';
  const className = String(info.className || '').trim();
  const prefix = className ? className + ' · ' : '';
  // 人数按真正写进文案的姓名数算：缺姓名的脏行不充数，避免「复制 2 人」却只有 1 个名字
  return prefix + '未绑定微信（' + parts.length + '人）：' + parts.join('、');
}

/** 写入剪贴板并给统一提示；失败不静默（M3，与页面其它复制链路同口径） */
function copyUnbound(info) {
  const text = buildUnboundCopyText(info);
  if (!text) return false;
  wx.setClipboardData({
    data: text,
    success: function () { util.toast('已复制未绑定名单'); },
    fail: function (e) {
      console.error('[roster-copy] 复制未绑定名单失败', e && (e.errMsg || e.stack) ? (e.errMsg || e.stack) : e);
      util.toast('复制失败，请重试');
    }
  });
  return true;
}

module.exports = { tailOf, buildUnboundCopyText, copyUnbound };
