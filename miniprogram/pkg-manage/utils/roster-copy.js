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

/**
 * 2026-12-28 方案1：名册值日负荷排序 + 当前视角名单一键脱敏复制。
 * 全部为纯函数派生，绝不改传入的 rows 真源（M1/M5）；
 * 排序仅用于管理视图的展示副本，筛选过渡 listTransition 与 members 真源不变。
 */
const SORT_MODES = [
  { key: 'seq', text: '按学号' },
  { key: 'dutyAsc', text: '值日最少' },
  { key: 'dutyDesc', text: '值日最多' }
];

/** 值日负荷排序：X 组固定末尾；同次数按学号升序稳排；返回新数组不改真源 */
function sortViewMembers(rows, mode) {
  const list = (Array.isArray(rows) ? rows : []).slice();
  const key = ['dutyAsc', 'dutyDesc'].indexOf(mode) >= 0 ? mode : 'seq';
  return list.sort(function (a, b) {
    const ax = a && a.groupTag === 'X' ? 1 : 0;
    const bx = b && b.groupTag === 'X' ? 1 : 0;
    if (ax !== bx) return ax - bx;
    const aseq = Number((a && a.seq) || 0);
    const bseq = Number((b && b.seq) || 0);
    if (key === 'seq') return aseq - bseq;
    const ac = Number((a && a.dutyCount) || 0);
    const bc = Number((b && b.dutyCount) || 0);
    if (ac !== bc) return key === 'dutyAsc' ? ac - bc : bc - ac;
    return aseq - bseq;
  });
}

/**
 * 当前视角名单脱敏文案：
 *   info = { className, members, canSeeNo }
 *   canSeeNo 为真（超管 / 辅导员 / 班委）时：班委附职位、成员仅姓名 + 学号尾号；
 *   canSeeNo 为假（普通只读成员）时：严守双闸仅姓名，不出现学号尾号与职位外的负荷信息。
 * 仅含姓名 / 尾号 / 公开职务，绝不出现完整学号 / 手机号 / 值日次数。
 */
function buildCurrentCopyText(info) {
  if (!info) return '';
  const members = Array.isArray(info.members) ? info.members : [];
  if (!members.length) return '';
  const seeNo = !!info.canSeeNo;
  const parts = [];
  members.forEach(function (m) {
    if (!m || !m.name) return;
    const name = String(m.name).trim();
    if (!name) return;
    let line = name;
    if (seeNo) {
      const tail = tailOf(m);
      if (tail) line += '(' + tail + ')';
      const pos = String(m.roleTag || m.position || '').trim();
      if (pos) line += '·' + pos;
    }
    parts.push(line);
  });
  if (!parts.length) return '';
  const className = String(info.className || '').trim();
  const prefix = className ? className + ' · ' : '';
  return prefix + '当前名单（' + parts.length + '人）：' + parts.join('、');
}

/** 写入剪贴板并统一提示；失败有 toast 不静默（M3） */
function copyCurrent(info) {
  const text = buildCurrentCopyText(info);
  if (!text) return false;
  wx.setClipboardData({
    data: text,
    success: function () { util.toast('已复制当前名单'); },
    fail: function (e) {
      console.error('[roster-copy] 复制当前名单失败', e && (e.errMsg || e.stack) ? (e.errMsg || e.stack) : e);
      util.toast('复制失败，请重试');
    }
  });
  return true;
}

module.exports = {
  tailOf, buildUnboundCopyText, copyUnbound,
  SORT_MODES, sortViewMembers, buildCurrentCopyText, copyCurrent
};
