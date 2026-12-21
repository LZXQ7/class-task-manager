/**
 * 选人即时搜索单一真源：姓名模糊（大小写不敏感）、学号/尾号数字片段、拼音首字母
 * （全字母关键词，多音字多值，如 示例成员01→sal/syl/al/yl、示例成员13→my）。
 * ⚠️ 只派生展示数组、绝不改写传入 candidates；空词原样返回同一数组；拼音用前缀剪枝，
 *    非纯字母关键词（中文/数字/混合）不触发，原中文/学号/序号语义零改动。
 */
'use strict';

const pinyin = require('./pinyin-initials');

/** 返回 name 中命中纯字母关键词的连续汉字区间 {start,end}（end 不含），否则 null */
function initialsRange(name, kw) {
  const k = String(kw == null ? '' : kw).trim().toLowerCase();
  if (!k || !/^[a-z]+$/.test(k)) return null;
  const chars = String(name || '').split('');
  for (let start = 0; start < chars.length; start++) {
    let prefixes = [''];
    for (let end = start; end < chars.length; end++) {
      const inits = pinyin.initialsOf(chars[end]);
      if (!inits) break;
      const next = [];
      for (let i = 0; i < prefixes.length; i++) {
        for (let j = 0; j < inits.length; j++) {
          const np = prefixes[i] + inits[j];
          if (np === k) return { start: start, end: end + 1 };
          if (k.indexOf(np) === 0) next.push(np);
        }
      }
      prefixes = next;
      if (!prefixes.length) break;
    }
  }
  return null;
}

function matchName(name, kw) {
  const k = String(kw == null ? '' : kw).trim().toLowerCase();
  if (!k) return false;
  if (String(name || '').toLowerCase().indexOf(k) >= 0) return true;
  return !!initialsRange(name, k);
}

function matchNameRange(name, kw) {
  const k = String(kw == null ? '' : kw).trim().toLowerCase();
  if (!k) return null;
  const n = String(name || '');
  const idx = n.toLowerCase().indexOf(k);
  if (idx >= 0) return { start: idx, end: idx + k.length };
  return initialsRange(n, k);
}

function displayMembers(list, keyword) {
  const rows = list || [];
  const kw = String(keyword == null ? '' : keyword).trim().toLowerCase();
  if (!kw) return rows;
  const digits = kw.replace(/\D/g, '');
  return rows.filter((m) => {
    if (!m) return false;
    if (String(m.name || '').toLowerCase().indexOf(kw) >= 0) return true;
    if (initialsRange(m.name, kw)) return true;
    if (!digits) return false;
    const no = String(m.studentNo || m.no || '').replace(/\D/g, '');
    if (no && no.indexOf(digits) >= 0) return true;
    // 序号与展示尾号都试：seq=7 的展示尾号是 '07'，只比 seq 会漏掉带前导零的输入
    const seqs = [];
    if (m.seq != null) seqs.push(String(m.seq).replace(/\D/g, ''));
    if (m.seqText) seqs.push(String(m.seqText).replace(/\D/g, ''));
    return seqs.some((s) => !!s && s.indexOf(digits) >= 0);
  });
}

module.exports = { displayMembers, matchName, matchNameRange };
