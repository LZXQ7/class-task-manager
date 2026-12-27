/**
 * 定位闪电战纯函数真源（15 秒审题定位章节条件反射训练）。
 */
const C = require('./core');
const D = C.D;

function startBlitz(count) {
  const validCh = new Set(D.CHAPTERS.map(function (c) { return c.id; }));
  const pool = C.shuffle(C.allActivePool().filter(function (q) { return validCh.has(q.ch); }));
  return { list: pool.slice(0, count || 10), leftMs: 15000 };
}
function pickBlitz(S, uiBlitz, chId, nowMs) {
  const now = nowMs == null ? Date.now() : nowMs;
  if (uiBlitz.picked !== null) return null;
  const q = uiBlitz.list[uiBlitz.idx];
  if (!q) return null;
  const cost = Math.min(15, (now - uiBlitz.startAt) / 1000);
  uiBlitz.times.push(cost);
  uiBlitz.picked = chId;
  const ok = chId === q.ch;
  S.blitz = S.blitz || { bestCombo: 0, total: 0, right: 0 };
  S.blitz.total++;
  if (ok) {
    uiBlitz.right++; uiBlitz.combo++;
    if (uiBlitz.combo > uiBlitz.maxCombo) uiBlitz.maxCombo = uiBlitz.combo;
    if (uiBlitz.combo > (S.blitz.bestCombo || 0)) S.blitz.bestCombo = uiBlitz.combo;
    S.blitz.right++;
  } else uiBlitz.combo = 0;
  return { ok: ok, cost: cost, q: q, right: uiBlitz.right, combo: uiBlitz.combo, maxCombo: uiBlitz.maxCombo, bestCombo: S.blitz.bestCombo };
}
function blitzResultData(uiBlitz) {
  const avg = uiBlitz.times.length ? (uiBlitz.times.reduce(function (a, b) { return a + b; }, 0) / uiBlitz.times.length).toFixed(1) : '0.0';
  const pct = Math.round(uiBlitz.right / uiBlitz.list.length * 100);
  return { pct: pct, right: uiBlitz.right, total: uiBlitz.list.length, maxCombo: uiBlitz.maxCombo, avg: avg };
}

module.exports = { startBlitz, pickBlitz, blitzResultData };
