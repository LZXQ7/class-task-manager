/**
 * 「本周值日 / 课前演讲一键复制」文案唯一真源（2026-12-16 方案1）
 * ============================================================
 * 只消费值日页已加载的整周数组（days / speechDays），不读模块全局态、不发请求、不写云端。
 * 拼装口径复用 utils/duty-copy.js 的 mdOf / periodText（绝不改 duty-copy 既有单课次四行契约）。
 * 脱敏：只出姓名，不暴露完整学号 / 手机号，不拼催办或群发诱导话术。
 */
'use strict';

const util = require('./util');
const dutyCopy = require('./duty-copy');

function text(v) { return String(v == null ? '' : v).trim(); }

/**
 * info = { viewMode, onlyMine, dutyDays, speechDays, status, speechStatus, archived, week }
 * 返回整周纯文本；空数组返回 ''（调用方据此不弹剪贴板并给友好提示）。
 */
function buildWeekCopyText(info) {
  if (!info) return '';
  const isSpeech = info.viewMode === 'speech';
  const status = isSpeech ? (info.speechStatus || 'DRAFT') : (info.status || 'DRAFT');
  const draft = String(status) !== 'PUBLISHED' || (!isSpeech && !!info.archived);
  const title = '第' + (Number(info.week) || 0) + '周'
    + (isSpeech ? '课前演讲安排' : '值日安排') + (draft ? '（草稿）' : '');
  const lines = [title];
  const onlyMine = !!info.onlyMine;

  if (!isSpeech) {
    const days = Array.isArray(info.dutyDays) ? info.dutyDays : [];
    days.forEach((d) => {
      if (!d) return;
      const duties = Array.isArray(d.duties) ? d.duties : [];
      const list = duties.filter(x => x && (!onlyMine || x.isMine));
      if (!list.length) return;
      lines.push(dutyCopy.mdOf(d.date) + ' ' + text(d.weekdayText));
      list.forEach((x) => {
        const seen = {};
        const names = [];
        const add = (n) => {
          n = text(n);
          if (n && !seen[n]) { seen[n] = true; names.push(n); }
        };
        // 脱敏：只出姓名；「只看我的」仅收本人条目，不拼学号/手机号
        add(x.name);
        if (!names.length) return;
        const period = dutyCopy.periodText(x.kind, x.period, x.whenText);
        const course = text(x.courseName);
        const head = period ? (period + (course ? ' ' + course : '')) : (course || '值日');
        lines.push('  ' + head + '：' + names.join('、'));
      });
    });
  } else {
    const days = Array.isArray(info.speechDays) ? info.speechDays : [];
    days.forEach((d) => {
      if (!d) return;
      const seg = [];
      [['am', '上午', d.amGroups], ['pm', '下午', d.pmGroups]].forEach((pair) => {
        (Array.isArray(pair[2]) ? pair[2] : []).forEach((g) => {
          if (!g) return;
          const names = [];
          const seen = {};
          (Array.isArray(g.people) ? g.people : []).forEach((p) => {
            if (!p || (onlyMine && !p.isMine)) return;
            const n = text(p.name);
            if (n && !seen[n]) { seen[n] = true; names.push(n); }
          });
          if (!names.length) return;
          seg.push(pair[1] + '（' + (text(g.label) || '全体') + '）：' + names.join('、'));
        });
      });
      if (!seg.length) return;
      lines.push(dutyCopy.mdOf(d.date) + ' ' + text(d.weekdayText));
      seg.forEach(s => lines.push('  ' + s));
    });
  }

  return lines.length > 1 ? lines.join('\n') : '';
}

/** 写剪贴板；空数据友好提示，失败不静默（toast + console.error，M3） */
function copyWeekSchedule(info) {
  const data = buildWeekCopyText(info);
  if (!data) {
    util.toast('本周暂无安排可复制');
    return false;
  }
  wx.setClipboardData({
    data: data,
    success: function () { util.toast('本周安排已复制'); },
    fail: function (e) {
      console.error('[week-schedule-copy] 复制本周安排失败', e && (e.errMsg || e.stack) ? (e.errMsg || e.stack) : e);
      util.toast('复制失败，请重试');
    }
  });
  return true;
}

module.exports = { buildWeekCopyText, copyWeekSchedule };
