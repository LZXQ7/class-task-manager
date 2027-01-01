/**
 * 我的申请状态筛选统计 + 审批已处理筛选汇总复制（2026-12-25 方案2，纯函数单一真源）
 * ------------------------------------------------------------
 * 100% 消费已加载的 myList / reviewShown，零新增云请求、不改真源、不碰提交契约。
 * · 自然天数复用 leave-range-check.rangeDays（含首尾）；
 * · 脱敏复用主包 leave-copy.maskLongDigits（连续 6+ 位数字打码，零完整学号/手机号/假条链接）；
 * · 只派生展示副本与汇总文本，供页面 setData 直接渲染与复制（M1/M5）。
 */
'use strict';
const leaveRange = require('./leave-range-check');
const leaveCopy = require('../../utils/leave-copy');

const MY_FILTERS = [
  { key: 'ALL', text: '全部' },
  { key: 'PENDING', text: '待审批' },
  { key: 'APPROVED', text: '已通过' },
  { key: 'CLOSED', text: '未通过·撤回' }
];
const STATUS_TEXT = { PENDING: '待审批', APPROVED: '已通过', REJECTED: '未通过', CANCELLED: '已撤回' };

function daysOf(x) {
  return x ? leaveRange.rangeDays(x.startDate, x.endDate) : 0;
}

/** 展示行浅克隆并强制复位滑开态，隔离真源（微信 setData 路径写会原地改共享元素对象） */
function cleanRow(x) {
  return Object.assign({}, x, { offset: 0, swiping: false });
}

/** 只派生「我的申请」展示数组，绝不改 myList 真源；克隆行并复位 offset/swiping 隔离左滑脏态（M5） */
function filterMyList(myList, filterKey) {
  const list = Array.isArray(myList) ? myList : [];
  let shown;
  if (!filterKey || filterKey === 'ALL') shown = list;
  else if (filterKey === 'CLOSED') {
    shown = list.filter((x) => x && (x.status === 'REJECTED' || x.status === 'CANCELLED'));
  } else shown = list.filter((x) => x && x.status === filterKey);
  return shown.filter(Boolean).map(cleanRow);
}

/** 个人汇总条：已通过 N 次 · 共 M 天 · 待审批 K 条 */
function mySummaryOf(myList) {
  const list = Array.isArray(myList) ? myList : [];
  let approvedCount = 0, approvedDays = 0, pendingCount = 0;
  list.forEach((x) => {
    if (!x) return;
    if (x.status === 'APPROVED') { approvedCount++; approvedDays += daysOf(x); }
    else if (x.status === 'PENDING') pendingCount++;
  });
  return {
    approvedCount,
    approvedDays,
    pendingCount,
    summaryText: '已通过 ' + approvedCount + ' 次 · 共 ' + approvedDays + ' 天 · 待审批 ' + pendingCount + ' 条'
  };
}

/** 已处理当前筛选统计：共 N 条 · 已通过 X · 未通过 Y · 共 Z 天（Z = 已通过自然天数） */
function reviewStatsOf(shown) {
  const list = Array.isArray(shown) ? shown : [];
  let approved = 0, rejected = 0, days = 0;
  list.forEach((x) => {
    if (!x) return;
    if (x.status === 'APPROVED') { approved++; days += daysOf(x); }
    else if (x.status === 'REJECTED') rejected++;
  });
  return {
    total: list.length,
    approved,
    rejected,
    days,
    summaryText: '共 ' + list.length + ' 条 · 已通过 ' + approved + ' · 未通过 ' + rejected + ' · 共 ' + days + ' 天'
  };
}

/** 已处理当前筛选脱敏汇总文本，与屏幕统计严格同源；0 条返回空串 */
function reviewCopyText(shown) {
  const list = Array.isArray(shown) ? shown : [];
  if (!list.length) return '';
  const stats = reviewStatsOf(list);
  const lines = ['【已处理请假汇总】', stats.summaryText];
  list.forEach((x) => {
    if (!x) return;
    const name = leaveCopy.maskLongDigits(String(x.name || '').trim());
    const date = leaveCopy.maskLongDigits(String(x.startDate || '').trim())
      + (x.endDate && x.endDate !== x.startDate ? '~' + leaveCopy.maskLongDigits(String(x.endDate).trim()) : '');
    const n = daysOf(x);
    const st = STATUS_TEXT[x.status] || x.status || '';
    const reason = leaveCopy.maskLongDigits(String(x.reasonText || '').trim());
    lines.push([name, date, n > 0 ? (n === 1 ? '1天' : '共' + n + '天') : '', st, reason]
      .filter(Boolean).join(' · '));
  });
  return lines.join('\n');
}

/* ========== 2026-12-28 方案2：待审批排班冲突置顶快筛 + 冲突报备一键复制 ========== */

/** 单条待批是否存在排班冲突（后端下发的 conflicts.count > 0） */
function hasConflict(x) {
  return !!(x && x.conflicts && Number(x.conflicts.count) > 0);
}

/** 待审批摘要：共 N 条待审 · 含 M 条排班冲突（M 按条数而非冲突项数） */
function pendingSummaryOf(list) {
  const arr = Array.isArray(list) ? list : [];
  const conflicts = arr.filter(hasConflict).length;
  return {
    total: arr.length,
    conflicts: conflicts,
    summaryText: '共 ' + arr.length + ' 条待审 · 含 ' + conflicts + ' 条排班冲突'
  };
}

/** 多班按班快筛选项：≥2 个不同 className 时返回 ['ALL', ...班级名]，否则空数组 */
function pendingClassOptions(list) {
  const arr = Array.isArray(list) ? list : [];
  const seen = [];
  arr.forEach((x) => {
    const c = String((x && x.className) || '').trim();
    if (c && seen.indexOf(c) < 0) seen.push(c);
  });
  return seen.length >= 2 ? ['ALL'].concat(seen) : [];
}

/**
 * 待审批展示副本：异常冲突置顶 + 仅看冲突 + 按班快筛（纯派生，绝不改 pendingList 真源）。
 * 冲突置顶保持稳定：有冲突的排前、组内保持原顺序；同班快筛与仅看冲突可叠加。
 */
function derivePendingShown(list, opts) {
  const arr = Array.isArray(list) ? list : [];
  const o = opts || {};
  let shown = arr;
  if (o.onlyConflict) shown = shown.filter(hasConflict);
  const cls = o.classFilter;
  if (cls && cls !== 'ALL') {
    shown = shown.filter((x) => String((x && x.className) || '').trim() === cls);
  }
  const yes = [], no = [];
  shown.forEach((x) => { if (hasConflict(x)) yes.push(x); else no.push(x); });
  return yes.concat(no);
}

/**
 * 冲突报备脱敏文本：仅含姓名、日期时段与冲突场次，不含事由 / 学号 / 手机号 / 假条链接。
 * 复用 maskLongDigits 打码连续 6+ 位数字，空条返回 ''。
 */
function conflictReportText(x) {
  if (!hasConflict(x)) return '';
  const mask = leaveCopy.maskLongDigits;
  const name = mask(String(x.name || '').trim());
  const date = mask(String(x.startDate || '').trim())
    + (x.endDate && x.endDate !== x.startDate ? '~' + mask(String(x.endDate).trim()) : '');
  const period = mask(String(x.periodsText || '').trim());
  const cf = x.conflicts || {};
  const items = Array.isArray(cf.items) ? cf.items : [];
  const scenes = items.map((it) => {
    const t = (it && (it.text || it.summary || it.desc)) || '';
    return mask(String(t).trim());
  }).filter(Boolean);
  const sceneText = scenes.length ? scenes.join('；') : mask(String(cf.summary || '').trim());
  const lines = ['【排班冲突报备】'];
  lines.push([name, date, period].filter(Boolean).join(' · '));
  if (sceneText) lines.push('冲突场次：' + sceneText + (Number(cf.count) > scenes.length ? '（共 ' + cf.count + ' 项）' : ''));
  return lines.join('\n');
}

/** 2026-12-30 方案2：我的假条一键复制报备文案（姓名/起止日期天数/合并时段/事由/状态，6+ 位打码、零 fileID/外链、空入参空串） */
function myReportText(item) {
  const x = item || {};
  if (!x.startDate || !x.endDate) return '';
  const mask = leaveCopy.maskLongDigits;
  const name = mask(String(x.name || '').trim());
  const start = mask(String(x.startDate).trim());
  const end = mask(String(x.endDate).trim());
  const n = daysOf(x);
  const days = n > 0 ? (n === 1 ? '1天' : '共' + n + '天') : '';
  const period = mask(String(x.periodsText || leaveRange.periodsTextOf(x.periods) || '').trim());
  const reason = mask(String(x.reasonText || '').trim());
  const st = STATUS_TEXT[x.status] || '';
  const lines = ['【请假报备】'];
  lines.push([name, start === end ? start : (start + '~' + end), days].filter(Boolean).join(' · '));
  const detail = [
    period ? ('时段：' + period) : '',
    reason ? ('事由：' + reason) : '',
    st ? ('状态：' + st) : ''
  ].filter(Boolean).join('；');
  if (detail) lines.push(detail);
  return lines.join('\n');
}

/* ========== 2027-01-01 方案2：已处理近 7/30 天时间快筛 + 待审批脱敏清单复制 ========== */

const REVIEW_RANGES = [
  { key: 'ALL', text: '全部' },
  { key: '7D', text: '近 7 天' },
  { key: '30D', text: '近 30 天' }
];

/** 严格 YYYY-MM-DD（UTC 排除 2-30 等假日期），与 leave-range-check.isYmd 同源 */
function isYmd(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function utcDay(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN;
}

/**
 * 已处理按 startDate 时间范围快筛（近 N 天含今天共 N 天，闭区间 [today-(N-1), today]）。
 * ALL 原样返回；非法 rangeKey / todayStr / 行 startDate fail-closed 剔除（不误全显）；
 * 仅派生展示副本（cleanRow 复位滑开态），绝不改 reviewList 真源。
 */
function filterReviewByRange(list, rangeKey, todayStr) {
  const arr = Array.isArray(list) ? list : [];
  if (!rangeKey || rangeKey === 'ALL') return arr.filter(Boolean).map(cleanRow);
  const days = rangeKey === '7D' ? 7 : (rangeKey === '30D' ? 30 : 0);
  if (!days || !isYmd(todayStr)) return [];
  const today = utcDay(todayStr);
  const min = today - (days - 1) * 86400000;
  return arr.filter((x) => {
    if (!x || !isYmd(x.startDate)) return false;
    const d = utcDay(x.startDate);
    return d >= min && d <= today;
  }).map(cleanRow);
}

/**
 * 待审批脱敏清单复制：姓名 / 班级 / 起止日 / 时段 / 事由 / 冲突标记，
 * 6+ 位数字打码、零假条 fileID 与外链，0 条返回 ''。
 */
function pendingBatchCopyText(shownList) {
  const arr = Array.isArray(shownList) ? shownList.filter(Boolean) : [];
  if (!arr.length) return '';
  const mask = leaveCopy.maskLongDigits;
  const lines = ['【待审批请假清单】', '共 ' + arr.length + ' 条'];
  arr.forEach((x, i) => {
    if (!x) return;
    const name = mask(String(x.name || '').trim());
    const cls = mask(String(x.className || '').trim());
    const s = String(x.startDate || '').trim();
    const e = String(x.endDate || '').trim();
    const date = s && e ? (s === e ? s : (s + '~' + e)) : (s || e);
    const period = mask(String(x.periodsText || leaveRange.periodsTextOf(x.periods) || '').trim());
    const reason = mask(String(x.reasonText || '').trim());
    const conflict = hasConflict(x) ? ('冲突 ' + Number(x.conflicts.count) + ' 项') : '';
    lines.push((i + 1) + '. ' + [name, cls, date, period, reason, conflict].filter(Boolean).join(' · '));
  });
  return mask(lines.join('\n'));
}

module.exports = {
  MY_FILTERS,
  daysOf,
  filterMyList,
  mySummaryOf,
  reviewStatsOf,
  reviewCopyText,
  pendingSummaryOf,
  pendingClassOptions,
  hasConflict,
  derivePendingShown,
  conflictReportText,
  myReportText,
  REVIEW_RANGES,
  filterReviewByRange,
  pendingBatchCopyText,
  maskLongDigits: leaveCopy.maskLongDigits
};
