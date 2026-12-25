/**
 * 通知回执弹层只读展示派生（2026-12-24 · card#1122 方案2）
 * ------------------------------------------------------------
 * ① 已读率进度：整数百分比，分母 0 兜底 0%，全读绿标；
 * ② 跨未读/已读双池拼音秒查：复用主包单一真源 utils/member-search.matchName，
 *    仅纯数字关键词才比对序号/学号尾号（防「不存在2」混合词抠数字误命中全班）。
 * 只读纯函数：零 wx / 零 storage / 零请求，绝不篡改 ackDetailUnacked / ackDetailAcked 真源。
 */
'use strict';

const ms = require('../../utils/member-search');

/** 整数百分比进度派生；分母 0 兜底 0%，全读标 allRead=true */
function ackProgress(acked, unacked) {
  const a = Math.max(0, Math.floor(Number(acked) || 0));
  const u = Math.max(0, Math.floor(Number(unacked) || 0));
  const total = a + u;
  const pct = total ? Math.min(100, Math.floor((a * 100) / total)) : 0;
  const allRead = total > 0 && a === total;
  return {
    acked: a, unacked: u, total: total, pct: pct, allRead: allRead,
    text: total ? ('已读 ' + a + ' / ' + total + ' 人（' + pct + '%）') : '暂无回执数据'
  };
}

/** 单池命中判定：姓名/拼音首字母（matchName 单一真源）+ 纯数字序号/学号尾号守卫 */
function _hitOne(row, kw, digits) {
  if (!row) return false;
  const name = String(row.name || '');
  if (ms.matchName(name, kw)) return true;
  if (!digits) return false;
  const seq = String(row.seq == null ? '' : row.seq).replace(/\D/g, '');
  const seqText = String(row.seqText == null ? '' : row.seqText).replace(/\D/g, '');
  if (seq.indexOf(digits) >= 0 || seqText.indexOf(digits) >= 0) return true;
  // 后端 partitionAck 仅产出数字 seq（如 7，无 studentNo/seqText）：两位纯数字检索派生
  // "01"~"09" 补零串参与匹配；仅 digits≥2 位时启用，避免单数字 "0" 误命中 1~9 号。
  if (seq.length === 1 && seq !== '0' && digits.length >= 2 && ('0' + seq).indexOf(digits) >= 0) return true;
  const no = String(row.studentNo || '').replace(/\D/g, '');
  return !!(no && no.indexOf(digits) >= 0);
}

/**
 * 跨未读/已读双池检索；空关键词返回空命中，非空时合并展示并标「未读/已读」徽章。
 * 严禁改写入参数组，返回全新只读展示副本。
 */
function searchAckPools(unacked, acked, kw) {
  const k = String(kw == null ? '' : kw).trim().toLowerCase();
  const digits = /^\d+$/.test(k) ? k : '';
  if (!k) return { kw: '', hasKw: false, hits: [], count: 0 };
  const hits = [];
  (unacked || []).forEach((row, i) => {
    if (_hitOne(row, k, digits)) {
      hits.push({ name: String((row && row.name) || ''), seq: (row && row.seq) || 0,
        key: 'u' + i, pool: 'unacked', badge: '未读' });
    }
  });
  (acked || []).forEach((row, i) => {
    if (_hitOne(row, k, digits)) {
      hits.push({ name: String((row && row.name) || ''), seq: (row && row.seq) || 0,
        key: 'a' + i, pool: 'acked', badge: '已读' });
    }
  });
  return { kw: k, hasKw: true, hits: hits, count: hits.length };
}

module.exports = { ackProgress, searchAckPools };
