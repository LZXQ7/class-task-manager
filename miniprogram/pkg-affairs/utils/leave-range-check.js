/**
 * 请假天数即时统计 + 已有假条重叠软提醒（2026-12-22 方案1，纯函数单一真源）
 * ------------------------------------------------------------
 * 只做本地计算与只读比对：直接消费已加载的 myList，零新请求、不改假条真源、不阻断提交。
 * · 自然天数按 startDate~endDate（含首尾）算，倒挂（endDate < startDate）返回 0 并标红；
 * · 仅比对 status 为 PENDING / APPROVED 的本人假条，REJECTED / CANCELLED 绝不判重叠
 *   （确保「修改重提」不被原驳回单误报）；
 * · 日期区间交叠且 periods 有交集才报：空数组=全天与任意时段交叠，同日异时段不报。
 */
'use strict';

const ACTIVE_STATUS = ['PENDING', 'APPROVED'];
const PERIOD_ORDER = ['am', 'pm', 'eve'];
const STATUS_LABEL = { PENDING: '待审批', APPROVED: '已通过' };
const PERIOD_LABEL = { am: '上午', pm: '下午', eve: '晚上' };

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

function mdOfUtc(ms) {
  const d = new Date(ms);
  return ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
}

/** 含首尾自然天数；倒挂或非法日期返回 0 */
function rangeDays(startDate, endDate) {
  if (!isYmd(startDate) || !isYmd(endDate)) return 0;
  const a = utcDay(startDate), b = utcDay(endDate);
  if (b < a) return 0;
  return Math.floor((b - a) / 86400000) + 1;
}

/** 结束日期早于开始日期 */
function isReversed(startDate, endDate) {
  if (!isYmd(startDate) || !isYmd(endDate)) return false;
  return utcDay(endDate) < utcDay(startDate);
}

/** 天数短标：单日「1 天」，跨天「共 N 天」，倒挂 / 非法返回 '' */
function daysLabelOf(startDate, endDate) {
  const n = rangeDays(startDate, endDate);
  if (n <= 0) return '';
  return n === 1 ? '1 天' : '共 ' + n + ' 天';
}

/** periods 归一：白名单 + 去重，保留固定顺序 */
function normPeriods(p) {
  if (!p) return [];
  const raw = Array.isArray(p) ? p : String(p).split(',');
  const out = [];
  (raw || []).forEach((k) => {
    const t = String(k == null ? '' : k).trim();
    if (PERIOD_ORDER.indexOf(t) >= 0 && out.indexOf(t) < 0) out.push(t);
  });
  return out;
}

/** periods 中文短文案（空数组=全天） */
function periodsTextOf(p) {
  const a = normPeriods(p);
  return a.length ? a.map((k) => PERIOD_LABEL[k]).join('、') : '全天';
}

/** 时段交集：空数组=全天，与任意时段交叠；同日异时段不报 */
function periodsOverlap(a, b) {
  const pa = normPeriods(a), pb = normPeriods(b);
  if (!pa.length || !pb.length) return true;
  return pa.some((k) => pb.indexOf(k) >= 0);
}

/** 日期闭区间交叠，返回 {start,end}（UTC 毫秒），无交叠返回 null */
function dateRangeOverlap(aStart, aEnd, bStart, bEnd) {
  if (!isYmd(aStart) || !isYmd(aEnd) || !isYmd(bStart) || !isYmd(bEnd)) return null;
  const s = Math.max(utcDay(aStart), utcDay(bStart));
  const e = Math.min(utcDay(aEnd), utcDay(bEnd));
  return e < s ? null : { start: s, end: e };
}

/**
 * 查已有假条重叠：仅 PENDING / APPROVED，零新请求、只读。
 * @param {{startDate:string,endDate:string,periods?:Array}} draft 当前表单草稿
 * @param {Array} myList 已加载的本人假条列表
 * @returns {Array} 命中项（含 overlapRange / periodsText / statusText），无命中返回 []
 */
function findOverlaps(draft, myList) {
  const s = draft && draft.startDate, e = draft && draft.endDate;
  if (!isYmd(s) || !isYmd(e) || utcDay(e) < utcDay(s)) return [];
  const dp = normPeriods(draft.periods);
  const hits = [];
  ((myList || [])).forEach((x) => {
    if (!x || ACTIVE_STATUS.indexOf(x.status) < 0) return;
    const ov = dateRangeOverlap(s, e, x.startDate, x.endDate);
    if (!ov) return;
    if (!periodsOverlap(dp, normPeriods(x.periods))) return;
    hits.push({
      leaveId: x.leaveId,
      status: x.status,
      statusText: STATUS_LABEL[x.status] || x.status,
      startDate: x.startDate,
      endDate: x.endDate,
      periodsText: x.periodsText || periodsTextOf(x.periods),
      overlapRange: ov.start === ov.end
        ? mdOfUtc(ov.start)
        : (mdOfUtc(ov.start) + ' ~ ' + mdOfUtc(ov.end))
    });
  });
  return hits;
}

/** 软提醒文案：列出交叠日期、时段与状态；无命中返回 '' */
function overlapSummaryOf(hits) {
  if (!hits || !hits.length) return '';
  return hits.map((h) => h.overlapRange + '（' + h.periodsText + '，' + h.statusText + '）').join('；');
}

/**
 * 2026-12-30 方案2：按起始日推算快捷天数（含首尾）的结束日，夹紧 <=maxDate；
 * 非法起始日 / 非 1..30 整数天数 fail-closed 返回 ''，纯日期运算零 wx/api 依赖。
 */
function calcEndDateByDays(startDate, days, maxDate) {
  if (!isYmd(startDate)) return '';
  const n = Number(days);
  if (!Number.isInteger(n) || n < 1 || n > 30) return '';
  const start = utcDay(startDate);
  let end = start + (n - 1) * 86400000;
  const max = isYmd(maxDate) ? utcDay(maxDate) : NaN;
  if (isFinite(max) && end > max) end = max;
  if (end < start) return '';
  const d = new Date(end);
  return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
}

module.exports = {
  isYmd, rangeDays, isReversed, daysLabelOf,
  normPeriods, periodsTextOf, periodsOverlap,
  dateRangeOverlap, findOverlaps, overlapSummaryOf,
  calcEndDateByDays
};
