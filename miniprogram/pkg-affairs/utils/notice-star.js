/**
 * 班级通知本机星标收藏（2026-12-22 方案3，纯函数单一真源）
 * ------------------------------------------------------------
 * · 按 classId + 演示域分域存本机 storage，仅存通知数字 ID 数组（零正文 PII）；
 * · 上限 MAX_STARS 条 FIFO，新收藏顶掉最旧的；
 * · 每次拉回全量通知列表（含回收站 ID 并集）做自动对账：
 *   软删进回收站再恢复仍保留星标，彻底清空 / 已不存在的过期 ID 自动清理（M3）。
 */
'use strict';

const MAX_STARS = 200;
const PREFIX = 'noticeStars_';

/** 存储键：演示域用独立前缀，绝不与正式班串槽（1.0.9.69 rework，M1/M5） */
function keyOf(classId, demo) {
  return PREFIX + (demo ? 'demo_' : '') + (Number(classId) || 0);
}

/** 归一：正整数 ID、去重、FIFO 保留最近 MAX_STARS 条 */
function normIds(ids) {
  const out = [];
  const seen = {};
  ((ids || [])).forEach((raw) => {
    const id = Number(raw);
    if (!Number.isSafeInteger(id) || id <= 0 || seen[id]) return;
    seen[id] = true;
    out.push(id);
  });
  return out.length > MAX_STARS ? out.slice(-MAX_STARS) : out;
}

function readStars(storage, classId, demo) {
  try {
    const raw = storage.getStorageSync(keyOf(classId, demo));
    return normIds(Array.isArray(raw) ? raw : []);
  } catch (e) {
    console.warn('[notice-star] 读取星标失败', e && e.message ? e.message : e);
    return [];
  }
}

function writeStars(storage, classId, ids, demo) {
  const next = normIds(ids);
  try {
    storage.setStorageSync(keyOf(classId, demo), next);
  } catch (e) {
    console.warn('[notice-star] 写入星标失败', e && e.message ? e.message : e);
  }
  return next;
}

/** 切换单条星标，返回新数组（仅数字 ID） */
function toggleStar(storage, classId, id, demo) {
  const n = Number(id);
  if (!Number.isSafeInteger(n) || n <= 0) return readStars(storage, classId, demo);
  const cur = readStars(storage, classId, demo);
  const next = cur.indexOf(n) >= 0 ? cur.filter((x) => x !== n) : cur.concat([n]);
  return writeStars(storage, classId, next, demo);
}

/** 与有效 ID 集合（全量通知 ∪ 回收站）对账，过期 ID 自动清理 */
function reconcileStars(storage, classId, validIds, demo) {
  const cur = readStars(storage, classId, demo);
  const valid = {};
  ((validIds || [])).forEach((raw) => {
    const id = Number(raw);
    if (Number.isSafeInteger(id) && id > 0) valid[id] = true;
  });
  const kept = cur.filter((x) => valid[x]);
  return kept.length === cur.length ? cur : writeStars(storage, classId, kept, demo);
}

function starSetOf(ids) {
  const set = {};
  normIds(ids).forEach((id) => { set[String(id)] = true; });
  return set;
}

function isStarred(set, id) {
  return !!(set && set[String(id)]);
}

module.exports = {
  MAX_STARS, keyOf, normIds, readStars, writeStars,
  toggleStar, reconcileStars, starSetOf, isStarred
};
