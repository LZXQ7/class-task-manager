/**
 * AA 分账单一真源纯函数（2026-12-20 · card#995 方案2）
 * ------------------------------------------------------------
 * 全程整数分：元转分不经过浮点乘除，按「整数元 + 两位小数」逐位拼装；
 * 均摊余数分给前 N 人（10 元 3 人 → 334/333/333 分）。
 * 零 wx / 零 storage / 零请求 / 零外链 / 零支付 —— 只算数、只拼只读文案。
 */
'use strict';

/** 元字符串 → 整数分；非法输入返回 null（不让 NaN 流进展示） */
function toCents(input) {
  const s = String(input == null ? '' : input).trim();
  if (!s) return 0;
  const m = /^(\d+)(?:\.(\d{0,2}))?$/.exec(s);
  if (!m) return null;
  const yuan = Number(m[1]) || 0;
  const frac = String(m[2] || '');
  const padded = frac.length >= 2 ? frac.slice(0, 2) : (frac + '00').slice(0, 2);
  return yuan * 100 + Number(padded);
}

/** 整数分 → "x.xx" 元文本（不经过浮点） */
function formatCents(cents) {
  const c = Math.max(0, Math.floor(Number(cents) || 0));
  return Math.floor(c / 100) + '.' + String(c % 100).padStart(2, '0');
}

/** 人数归一到 1..100 */
function normalizePeople(n) {
  const v = Math.floor(Number(n) || 0);
  return v < 1 ? 1 : (v > 100 ? 100 : v);
}

/**
 * 均摊：余数分给前 N 人。
 * @param {number} totalCents 总额（整数分）
 * @param {number} people 人数
 * @returns {{shares:number[], totalCents:number, people:number, base:number, remainder:number}}
 */
function split(totalCents, people) {
  const n = normalizePeople(people);
  const total = Math.max(0, Math.floor(Number(totalCents) || 0));
  const base = Math.floor(total / n);
  const remainder = total - base * n;
  const shares = [];
  for (let i = 0; i < n; i++) shares.push(base + (i < remainder ? 1 : 0));
  return { shares, totalCents: total, people: n, base, remainder };
}

/** 脱敏复制文案：只含总额 / 人数 / 每人金额，无姓名、学号、手机号、外链 */
function buildCopyText(result) {
  if (!result || !result.shares || !result.shares.length) return '';
  const lines = ['AA 分账', '总额：' + formatCents(result.totalCents) + ' 元', '人数：' + result.people + ' 人'];
  result.shares.forEach((v, i) => lines.push('第' + (i + 1) + '人：' + formatCents(v) + ' 元'));
  return lines.join('\n');
}

module.exports = { toCents, formatCents, normalizePeople, split, buildCopyText };
