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

/**
 * 脱敏：连续 6 位及以上数字只留首尾各 2 位，中间打码（学号/手机号/收款码不外泄）。
 * 金额 "3.34"、"12.00" 不含连续 6 位数字，不受影响。
 */
function maskLongDigits(s) {
  return String(s == null ? '' : s).replace(/\d{6,}/g, (m) => m.slice(0, 2) + '**' + m.slice(-2));
}

/** 成员简称归一：2~20 位，trim、去空、单条 ≤12 字，按首次出现顺序去重；去重后 <2 人返回 [] */
function normalizeNames(names) {
  const arr = Array.isArray(names)
    ? names
    : String(names == null ? '' : names).split(/[\n,，、;；\s]+/);
  const out = [];
  const seen = {};
  for (let i = 0; i < arr.length; i++) {
    const v = String(arr[i] == null ? '' : arr[i]).trim().slice(0, 12);
    if (v && !seen[v]) {
      seen[v] = true;
      out.push(v);
    }
    if (out.length >= 20) break;
  }
  return out.length >= 2 ? out : [];
}

/** 每笔参与人名单归一：仅保留合法成员、按首次出现去重；缺省或全非法回落全员（防除零/孤儿） */
function validParticipants(raw, paid) {
  const all = Object.keys(paid);
  if (!Array.isArray(raw)) return all;
  const seen = {};
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    const p = String(raw[i] == null ? '' : raw[i]).trim();
    if (Object.prototype.hasOwnProperty.call(paid, p) && !seen[p]) {
      seen[p] = true;
      out.push(p);
    }
  }
  return out.length ? out : all;
}

/**
 * 多笔垫付 + 最少转账结算（2026-12-24 card#1122 方案1）
 * ------------------------------------------------------------
 * 全程整数分：总花费 / 人均（余数前 N 人）/ 每人实付 / 净额（代数和恒 0）；
 * 债权人（净额>0）与债务人（净额<0）贪心最大额撮合，转账笔数 ≤ N-1，
 * 且实付合计 = 应担合计 = 总花费、净额代数和恒 0、转账合计 = 应收方净额之和（守恒）。
 * 只读纯函数，零 wx/storage/请求。
 *
 * @param {string[]} names 2~20 位成员简称
 * @param {Array<{payer:string,cents:number,reason?:string,participants?:string[]}>} items 最多 30 笔消费（participants 缺省即全员）
 * @returns {null|{names:string[],items:Array,totalCents:number,perCents:number,remainder:number,
 *   shares:Array<{name:string,paidCents:number,fairCents:number,netCents:number}>,
 *   transfers:Array<{from:string,to:string,cents:number}>,transferCount:number,transferSumCents:number}}
 */
function settleMulti(names, items) {
  const ns = normalizeNames(names);
  if (!ns.length) return null;
  const list = Array.isArray(items) ? items.slice(0, 30) : [];
  const valid = [];
  const paid = {};
  const fair = {};
  ns.forEach((n) => { paid[n] = 0; fair[n] = 0; });
  let total = 0;
  for (let i = 0; i < list.length; i++) {
    const it = list[i] || {};
    const payer = String(it.payer == null ? '' : it.payer).trim();
    const cents = Math.floor(Number(it.cents) || 0);
    if (!Object.prototype.hasOwnProperty.call(paid, payer) || cents <= 0) continue;
    const reason = String(it.reason == null ? '' : it.reason).trim().slice(0, 24);
    // 每笔可选参与人名单：缺省或全员与旧行为 100% 兼容；非法/归零回落全员防除零与孤儿
    const parts = validParticipants(it.participants, paid);
    const sp = split(cents, parts.length);
    parts.forEach((p, j) => { fair[p] += sp.shares[j]; });
    valid.push({ payer: payer, cents: cents, reason: reason, participants: parts.slice() });
    paid[payer] += cents;
    total += cents;
  }
  const n = ns.length;
  const perCents = Math.floor(total / n);
  const remainder = total - perCents * n;
  // 全员消费走原一次性总额均摊（余数只给前 R 人），确保与旧行为 100% 兼容；
  // 仅当存在局部参与笔时，才按每笔逐项均摊累加（余数分给该笔参与顺序前 R 人）。
  const hasPartial = valid.some((it) => it.participants.length < n);
  const shares = !hasPartial
    ? ns.map((name, i) => {
      const fairCents = perCents + (i < remainder ? 1 : 0);
      return { name: name, paidCents: paid[name] || 0, fairCents: fairCents, netCents: (paid[name] || 0) - fairCents };
    })
    : ns.map((name) => {
      const fairCents = fair[name] || 0;
      return { name: name, paidCents: paid[name] || 0, fairCents: fairCents, netCents: (paid[name] || 0) - fairCents };
    });

  // 贪心最少转账：每轮撮合当前最大债权与最大债务，每步至少清零一方 ⇒ 笔数 ≤ (债权+债务-1) ≤ N-1
  const creditors = shares.filter((s) => s.netCents > 0).map((s) => ({ name: s.name, left: s.netCents }));
  const debtors = shares.filter((s) => s.netCents < 0).map((s) => ({ name: s.name, left: -s.netCents }));
  const transfers = [];
  while (creditors.length && debtors.length) {
    creditors.sort((a, b) => b.left - a.left);
    debtors.sort((a, b) => b.left - a.left);
    const c = creditors[0];
    const d = debtors[0];
    const amt = Math.min(c.left, d.left);
    transfers.push({ from: d.name, to: c.name, cents: amt });
    c.left -= amt;
    d.left -= amt;
    if (c.left === 0) creditors.shift();
    if (d.left === 0) debtors.shift();
  }
  const transferSumCents = transfers.reduce((a, b) => a + b.cents, 0);
  return {
    names: ns, items: valid, totalCents: total, perCents: perCents, remainder: remainder,
    shares: shares, transfers: transfers, transferCount: transfers.length,
    transferSumCents: transferSumCents
  };
}

/** 多笔结算脱敏复制文案：总额/人均/垫付明细/最少转账，连续 6+ 位数字打码、零外链 */
function buildMultiCopyText(res) {
  if (!res || !res.shares || !res.shares.length) return '';
  const partial = (res.items || []).some((it) => Array.isArray(it.participants)
    && it.participants.length > 0 && it.participants.length < res.names.length);
  const lines = [
    'AA 多笔结算',
    '总花费：' + formatCents(res.totalCents) + ' 元 · '
      + (partial ? '按笔分摊' : '人均：' + formatCents(res.perCents) + ' 元')
      + ' · ' + res.names.length + ' 人 / ' + res.items.length + ' 笔'
  ];
  if (res.items.length) {
    lines.push('垫付明细：');
    res.items.forEach((it, i) => {
      const scope = Array.isArray(it.participants) && it.participants.length < res.names.length
        ? '（仅 ' + it.participants.join('、') + ' 分摊）' : '';
      lines.push('  ' + (i + 1) + '. ' + it.payer + ' 垫付 ' + formatCents(it.cents) + ' 元'
        + (it.reason ? '（' + it.reason + '）' : '') + scope);
    });
  }
  lines.push('最少转账（' + res.transferCount + ' 笔）：');
  if (res.transferCount) {
    res.transfers.forEach((t) => lines.push('  ' + t.from + ' 转给 ' + t.to + ' ' + formatCents(t.cents) + ' 元'));
  } else {
    lines.push('  无需转账');
  }
  return maskLongDigits(lines.join('\n'));
}

/** 转账稳定键：绑定 from>to#cents，改账致金额变动自动失效旧勾选（2027-01-01 方案3） */
function transferKey(t) {
  return String(t && t.from || '') + '>' + String(t && t.to || '') + '#' + Math.max(0, Math.floor(Number(t && t.cents) || 0));
}

/**
 * 2027-01-01 方案3：未结清转账脱敏复制文案（基于稳定键过滤已清转账，
 * 笔数/金额守恒、6+ 位数字打码、零外链；全清或 0 笔返回空串）。
 * @param {Object} res settleMulti 结果
 * @param {string[]|Object} settledKeys 已结清稳定键集合（数组或 map）
 */
function buildUnsettledCopyText(res, settledKeys) {
  if (!res || !Array.isArray(res.transfers) || !res.transfers.length) return '';
  const settled = {};
  if (Array.isArray(settledKeys)) settledKeys.forEach((k) => { settled[String(k)] = true; });
  else if (settledKeys && typeof settledKeys === 'object') {
    Object.keys(settledKeys).forEach((k) => { if (settledKeys[k]) settled[k] = true; });
  }
  const allKeys = {};
  res.transfers.forEach((t) => { allKeys[transferKey(t)] = true; });
  const left = res.transfers.filter((t) => !settled[transferKey(t)]);
  if (!left.length) return '';
  const leftSum = left.reduce((a, b) => a + b.cents, 0);
  const totalSum = res.transfers.reduce((a, b) => a + b.cents, 0);
  const lines = [
    '【AA 未结清转账】',
    '未结清 ' + left.length + ' 笔 / 合计 ' + formatCents(leftSum) + ' 元'
      + '（共 ' + res.transfers.length + ' 笔 / 合计 ' + formatCents(totalSum) + ' 元）'
  ];
  left.forEach((t, i) => lines.push('  ' + (i + 1) + '. ' + t.from + ' 转给 ' + t.to + ' ' + formatCents(t.cents) + ' 元'));
  return maskLongDigits(lines.join('\n'));
}

module.exports = { toCents, formatCents, normalizePeople, split, buildCopyText, maskLongDigits, normalizeNames, validParticipants, settleMulti, buildMultiCopyText, transferKey, buildUnsettledCopyText };
