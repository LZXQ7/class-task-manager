/**
 * 自习室标星收藏夹 + 本机学习进度备份/恢复纯函数真源（2026-12-28 方案3）。
 * 全部纯内存派生/校验，零页面耦合、零网络；备份走剪贴板纯文本，
 * 恢复严格 schema 校验 fail-closed（坏串返回 null，绝不覆盖现存进度 M3）。
 */
'use strict';
const C = require('./core');

const BACKUP_APP = 'xigai_review';
const BACKUP_V = 1;

function isPlainObj(o) { return !!o && typeof o === 'object' && !Array.isArray(o); }
function isNonNegNum(n) { return typeof n === 'number' && isFinite(n) && n >= 0; }

/** 统一标星键：c:<概念卡id> / claim:<论断下标> / q:<题目id> */
function starKey(kind, id) { return kind + ':' + String(id); }
function isStarred(S, key) { return !!(S && S.stars && key && S.stars[key] === true); }

/** 切换标星，返回切换后的布尔态；非法 key fail-closed */
function toggleStar(S, key) {
  if (!S || typeof key !== 'string' || !key) return false;
  if (!isPlainObj(S.stars)) S.stars = {};
  if (S.stars[key] === true) { delete S.stars[key]; return false; }
  S.stars[key] = true;
  return true;
}

function starCount(S) {
  const stars = (S && S.stars) || {};
  // 旧主观题退出活跃池后，历史 S.stars 中的 q:<旧题ID> 仅作向后兼容留存，
  // 不计入标星总数（与 starredQuestionIds / starred 速刷同源），概念卡/论断计数不变（M1/M5）
  return Object.keys(stars).filter(function (k) {
    return stars[k] === true && (k.indexOf('q:') !== 0 || C.isActiveQuestionId(k.slice(2)));
  }).length;
}

function starredKeysOf(S, kind) {
  const stars = (S && S.stars) || {};
  const pre = kind + ':';
  return Object.keys(stars).filter(function (k) { return k.indexOf(pre) === 0 && stars[k] === true; })
    .map(function (k) { return k.slice(pre.length); });
}

/** 标星题目 id 列表（仅保留题库中仍存在的题，供「标星集速刷」） */
function starredQuestionIds(S) {
  return starredKeysOf(S, 'q').filter(function (id) { return !!C.findAnyQuestion(id); });
}

/** 紧凑备份文本：应用标识 + 版本 + 时间 + S 全量（含 stars），便于识别与校验 */
function buildBackupText(S, nowMs) {
  return JSON.stringify({
    app: BACKUP_APP,
    v: BACKUP_V,
    savedAt: nowMs == null ? Date.now() : nowMs,
    state: S || C.defaultState()
  });
}

function validBoolMap(o) {
  if (!isPlainObj(o)) return false;
  return Object.keys(o).every(function (k) { return typeof o[k] === 'boolean'; });
}

function validStateShape(st) {
  if (!isPlainObj(st)) return false;
  if (st.theme !== 'light' && st.theme !== 'dark') return false;
  if (!isNonNegNum(st.counter) || !Number.isInteger(st.counter)) return false;
  if (!validBoolMap(st.cardKnown) || !validBoolMap(st.seen) || !validBoolMap(st.stars)) return false;
  if (!isPlainObj(st.qStats)) return false;
  const qOk = Object.keys(st.qStats).every(function (k) {
    const x = st.qStats[k];
    return isPlainObj(x) && ['attempts', 'correct', 'wrong', 'streak', 'interval', 'nextAt']
      .every(function (f) { return isNonNegNum(x[f]); })
      && (x.shaky === undefined || typeof x.shaky === 'boolean');
  });
  if (!qOk) return false;
  if (!isPlainObj(st.wrong)) return false;
  const wOk = Object.keys(st.wrong).every(function (k) {
    const x = st.wrong[k];
    return isPlainObj(x) && isNonNegNum(x.addedAt) && isNonNegNum(x.reviews)
      && (x.reasons === undefined || (Array.isArray(x.reasons) && x.reasons.every(function (r) { return typeof r === 'string'; })))
      && (x.fromGen === undefined || typeof x.fromGen === 'boolean');
  });
  if (!wOk) return false;
  const bz = st.blitz;
  if (!isPlainObj(bz) || !isNonNegNum(bz.bestCombo) || !isNonNegNum(bz.total) || !isNonNegNum(bz.right)) return false;
  const g = st.gen;
  if (!isPlainObj(g) || !Array.isArray(g.batches) || !Array.isArray(g.usedIds)
    || !isPlainObj(g.memorized) || !isPlainObj(g.answers) || !isNonNegNum(g.counter)) return false;
  // 2026-12-28 rework-1：gen.batches/usedIds/memorized/answers 深层结构 fail-closed，
  // 防损坏备份放行后 buildView('gen') 抛 TypeError 崩页（M3）
  const bOk = g.batches.every(function (b) {
    return isPlainObj(b) && Number.isInteger(b.no) && b.no > 0 && Array.isArray(b.items)
      && b.items.every(function (s) {
        return isPlainObj(s) && typeof s.id === 'string'
          && (s.options === undefined || (Array.isArray(s.options) && s.options.every(function (o) { return typeof o === 'string'; })))
          && (s.answer === undefined || typeof s.answer === 'string');
      });
  });
  if (!bOk) return false;
  if (!g.usedIds.every(function (id) { return typeof id === 'string'; })) return false;
  if (!validBoolMap(g.memorized)) return false;
  return true;
}

/** 严格解析备份文本：结构/类型任一不合法返回 null（fail-closed，不覆盖现存进度） */
function parseBackupText(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  let parsed;
  try { parsed = JSON.parse(raw); } catch (e) { return null; }
  if (!isPlainObj(parsed) || parsed.app !== BACKUP_APP || parsed.v !== BACKUP_V) return null;
  if (!isNonNegNum(parsed.savedAt)) return null;
  if (!validStateShape(parsed.state)) return null;
  return C.normState(parsed.state);
}

module.exports = {
  BACKUP_APP, BACKUP_V,
  starKey, isStarred, toggleStar, starCount, starredKeysOf, starredQuestionIds,
  buildBackupText, parseBackupText, validStateShape
};
