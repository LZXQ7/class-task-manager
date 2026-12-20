'use strict';
/**
 * 通知按天时间轴 + 相对时间（2026-12-19 方案①，纯函数只读派生）
 * ------------------------------------------------------------
 * 只吃通知列表与「当前时刻」，返回带 dayKey/dayLabel/showDayLabel/relativeTime 的**新数组**，
 * 不改通知真源、不碰未读消费、不新增请求（M1/M5）。
 * 时间口径统一按**本地时区墙钟**（与小程序 toItems 的 createdAt 展示同源）：
 *   · 无时区的 'YYYY-MM-DD HH:mm:ss' / 'YYYY-MM-DDTHH:mm:ss' → 本地墙钟；
 *   · 带时区的 ISO（含 Z / +08:00）→ 按绝对时刻转本地；
 *   · 非法 / 空 → 归入「未标日期」，绝不抛错打断列表渲染（M3）。
 */

/** 本地日期对象（非法返回 null） */
function localDateOf(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  const s = String(v == null ? '' : v).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?([+-]\d{2}:?\d{2}|Z)$/.test(s)) {
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(s);
  if (m) {
    const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
    return isNaN(d.getTime()) ? null : d;
  }
  const d0 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (d0) {
    const d = new Date(+d0[1], +d0[2] - 1, +d0[3]);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** 本地 YYYY-MM-DD（分组键） */
function dayKeyOf(d) {
  if (!d) return '';
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
}

function hhmm(d) {
  return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
}

/** 本地自然日差（按日期而非 24 小时，跨夏令时/DST 也只看墙钟日期） */
function dayDiff(a, b) {
  const x = new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime();
  const y = new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime();
  return Math.round((y - x) / 86400000);
}

/** 分组头文案：今天 / 昨天 / 周X（M月D日） / M月D日 */
function dayLabelOf(d, now) {
  if (!d) return '未标日期';
  const diff = dayDiff(d, now);
  const md = (d.getMonth() + 1) + '月' + d.getDate() + '日';
  if (diff === 0) return '今天';
  if (diff === 1) return '昨天';
  const wd = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
  return diff > 1 && diff < 7 ? (wd + '（' + md + '）') : md;
}

/** 相对时间：刚刚 / X分钟前 / X小时前 / 今天 HH:mm / 昨天 HH:mm / 周X HH:mm / M月D日 HH:mm */
function relativeTimeOf(d, now) {
  if (!d) return '';
  const diff = dayDiff(d, now);
  const ago = Math.max(0, now.getTime() - d.getTime());
  if (diff === 0) {
    if (ago < 60 * 1000) return '刚刚';
    if (ago < 60 * 60 * 1000) return Math.floor(ago / (60 * 1000)) + '分钟前';
    if (ago < 2 * 60 * 60 * 1000) return '1小时前';
    return '今天 ' + hhmm(d);
  }
  // 2026-12-20 独立验收整改：与 dayLabelOf 的「自然日差 diff===1」同源，
  // 不再用 24h 门槛（今天 18:00 看昨天 09:00 会被撕裂成「12月19日 09:00」）（M5）。
  if (diff === 1) return '昨天 ' + hhmm(d);
  const wd = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
  if (diff > 1 && diff < 7) return wd + ' ' + hhmm(d);
  return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + hhmm(d);
}

/**
 * 给列表每一项补时间轴字段；`now` 可传 Date / 时间戳 / 时间字符串，缺省用当前时刻。
 * 列表按后端 createdAt DESC 有序，分组头只在**跨天**的那一项出现（首项必出）。
 */
function withTimeline(list, now) {
  const base = localDateOf(now) || new Date();
  let prevKey = null;
  return (Array.isArray(list) ? list : []).map((x) => {
    const item = x || {};
    const d = localDateOf(item.createdAt);
    const key = dayKeyOf(d);
    const show = key !== prevKey;
    prevKey = key;
    return Object.assign({}, item, {
      dayKey: key,
      dayLabel: dayLabelOf(d, base),
      showDayLabel: show,
      relativeTime: relativeTimeOf(d, base)
    });
  });
}

module.exports = { localDateOf, dayKeyOf, dayLabelOf, relativeTimeOf, withTimeline };
