/**
 * 课堂考勤「未保存改动核对」纯函数真源（2026-12-26 方案1）
 * ------------------------------------------------------------
 * 与 attendance/index.js 的 _dirtyOf 同源：比对 _savedAtt（权威基线）与 attMap（当前内存）
 * 逐人状态与迟到分钟，派生：
 *   - changes：{ [id]: { from, to, fromText, toText, tip } }，仅含改动成员
 *   - dirtyCount：改动人数（与 _dirtyOf 严格一致）
 *   - isDirty：dirtyCount > 0
 *   - dirtyTip：按「原X→Y」串起的变动提示（如「原正常→旷课」「原旷课→正常」）
 *   - dirtyTips：逐条提示数组（供胶囊/明细展示）
 * 只读入参、不落 storage、不产生副作用；缺记录回落 NORMAL。
 */
'use strict';

function normLate(n) {
  const v = Number(n) || 0;
  return v > 0 ? Math.min(120, Math.max(1, Math.round(v))) : 0;
}

/** 状态展示文案（与考勤卡片 tag 同源：迟到 >0 才拼「X 分」） */
function statusText(item) {
  const s = (item && item.status) || 'NORMAL';
  if (s === 'ABSENT') return '旷课';
  if (s === 'LATE') {
    const m = normLate(item && item.lateMinutes);
    return m > 0 ? ('迟到 ' + m + ' 分') : '迟到';
  }
  return '正常';
}

function rowOf(map, k) {
  const a = (map && map[k]) || {};
  return { status: a.status || 'NORMAL', lateMinutes: Number(a.lateMinutes) || 0 };
}

/** 比对已保存基线与当前内存，派生逐人改动清单与汇总提示。 */
function diffAttendance(saved, current) {
  const base = saved || {};
  const cur = current || {};
  const keys = {};
  Object.keys(base).forEach((k) => { keys[k] = 1; });
  Object.keys(cur).forEach((k) => { keys[k] = 1; });
  const changes = {};
  const dirtyTips = [];
  let dirtyCount = 0;
  Object.keys(keys).forEach((k) => {
    const a = rowOf(base, k);
    const b = rowOf(cur, k);
    if (a.status === b.status && normLate(a.lateMinutes) === normLate(b.lateMinutes)) return;
    dirtyCount += 1;
    const fromText = statusText(a);
    const toText = statusText(b);
    const tip = '原' + fromText + '→' + toText;
    changes[k] = { from: a.status, to: b.status, fromText, toText, tip };
    dirtyTips.push(tip);
  });
  return {
    isDirty: dirtyCount > 0,
    dirtyCount,
    changes,
    dirtyTip: dirtyTips.join('；'),
    dirtyTips
  };
}

module.exports = { normLate, statusText, diffAttendance };
