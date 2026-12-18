/**
 * 「复制上课信息」文案唯一真源（2026-12-15 · card#812 方案二）
 * ============================================================
 * 只吃课次详情弹层已有的 detail 对象（含已回填的 duties / progressText），
 * 不发请求、不读页面全局态、不写云端。纯函数 + 剪贴板调用两段式，便于门禁真跑回放。
 *
 * 单段摘要口径：
 *   《课程名》｜周X 第Y节（有起止时间则附带）｜教室：XXX｜教师：XXX｜分组：全体/A组/B组｜本周值日：张三、李四
 * 缺失字段 / 无值日 / 个人选修 → 自动省去对应段，不出现空冒号或 undefined。
 */
'use strict';

const util = require('./util');

function text(v) { return String(v == null ? '' : v).trim(); }

/**
 * detail = { name, dowText|dayOfWeek, period, startTime, endTime, room, teacher,
 *            groupScope, duties:[{name}], personal }
 * 返回单段文案；课程名为空返回 ''（调用方据此不弹剪贴板）。
 */
function buildCourseCopyText(detail) {
  if (!detail || !text(detail.name)) return '';
  const seg = ['《' + text(detail.name) + '》'];

  const time = [];
  const dow = text(detail.dowText) || util.weekdayShort(Number(detail.dayOfWeek));
  const period = Number(detail.period);
  if (dow) time.push('周' + dow);
  if (period > 0 && Number.isInteger(period)) time.push('第' + period + '节');
  let timeText = time.join(' ');
  const start = text(detail.startTime);
  const end = text(detail.endTime);
  // 只有同时拿到起止时间才附带，缺一半就省段（不拼「08:00-undefined」）
  if (start && end) timeText += '（' + start + '-' + end + '）';
  else if (start) timeText += '（' + start + '起）';
  if (timeText) seg.push(timeText);

  if (text(detail.room)) {
    let roomSeg = '教室：' + text(detail.room);
    if (detail.roomChanged) {
      roomSeg += '（本周临时换教室' + (text(detail.originRoom) ? '，原：' + text(detail.originRoom) : '') + '）';
    }
    seg.push(roomSeg);
  }
  if (text(detail.teacher)) seg.push('教师：' + text(detail.teacher));

  // 个人选修：每人时间地点课程都不同、无值日安排，分组 / 值日两段一律省去
  if (!detail.personal) {
    const group = text(detail.groupScope);
    seg.push('分组：' + (group === 'A' || group === 'B' ? group + '组' : '全体'));
    const names = [];
    if (Array.isArray(detail.duties)) {
      detail.duties.forEach(function (d) {
        if (d && text(d.name) && names.indexOf(text(d.name)) < 0) names.push(text(d.name));
      });
    }
    if (names.length) seg.push('本周值日：' + names.join('、'));
  }

  return seg.join('｜');
}

/** 写入剪贴板并给统一提示；失败不静默（M3，与全站复制链路同口径） */
function copyCourse(detail) {
  const data = buildCourseCopyText(detail);
  if (!data) return false;
  wx.setClipboardData({
    data: data,
    success: function () { util.toast('已复制上课信息'); },
    fail: function (e) {
      console.error('[course-copy] 复制上课信息失败', e && (e.errMsg || e.stack) ? (e.errMsg || e.stack) : e);
      util.toast('复制失败，请重试');
    }
  });
  return true;
}

module.exports = { buildCourseCopyText, copyCourse };
