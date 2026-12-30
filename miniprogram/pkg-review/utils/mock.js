/**
 * 全真模拟考纯函数真源（2026-12-30 起仅保留选择题：12 单选 + 8 多选 = 20 题，90 分钟）。
 */
const C = require('./core');
const G = require('./gen');
const D = C.D;

const PLAN = [['single', 12], ['multi', 8]];
function startMockItems(S) {
  const pool = D.GEN_POOL.slice();
  const pickByType = function (t, n) {
    const cands = pool.filter(function (q) { return q.type === t; });
    const unseen = C.shuffle(cands.filter(function (q) { return !S.qStats[q.id]; }));
    const seen = C.shuffle(cands.filter(function (q) { return S.qStats[q.id]; }));
    return unseen.concat(seen).slice(0, n).map(function (q) { return G.gMakeSnap(q, { optShuffle: true }); });
  };
  return [].concat.apply([], PLAN.map(function (p) { return pickByType(p[0], p[1]); }));
}
function fmtClock(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return m + ':' + s;
}
function gradeMockExam(S, uiMock) {
  let sRight = 0, sTot = 0, mRight = 0, mTot = 0;
  const wrongIds = [], chMiss = {}, subjRubrics = {};
  uiMock.items.forEach(function (snap) {
    const q = G.gqById(snap.id);
    if (!q) return;
    if (q.type === 'single' || q.type === 'multi') {
      const ans = (snap.answer || q.answer || '').split('').sort().join('');
      const pk = (uiMock.pick[q.id] || []).slice().sort().join('');
      const ok = pk !== '' && ans === pk;
      if (q.type === 'single') { sTot++; if (ok) sRight++; }
      else { mTot++; if (ok) mRight++; }
      if (!ok) { wrongIds.push(q.id); chMiss[q.ch] = (chMiss[q.ch] || 0) + 1; }
    } else {
      subjRubrics[q.id] = C.analyzeRubric(uiMock.text[q.id] || '', q.answerText || []);
    }
  });
  uiMock.submitted = true;
  uiMock.report = { sRight: sRight, sTot: sTot, mRight: mRight, mTot: mTot, wrongIds: wrongIds, chMiss: chMiss, subjRubrics: subjRubrics };
  return uiMock.report;
}
function mockQuestionData(S, uiMock, idx) {
  const snap = uiMock.items[idx];
  const q = G.gqById(snap.id);
  const isObj = q.type === 'single' || q.type === 'multi';
  const opts = snap.options || q.options || [];
  const picked = uiMock.pick[q.id] || [];
  const ansArr = (snap.answer || q.answer || '').split('');
  const options = opts.map(function (o, i) {
    const ch = C.letterOf(i);
    let cls = 'rv-gq-opt';
    if (picked.indexOf(ch) >= 0) cls += ' sel';
    if (uiMock.submitted) {
      if (ansArr.indexOf(ch) >= 0) cls += picked.indexOf(ch) >= 0 ? ' right' : ' miss';
      else if (picked.indexOf(ch) >= 0) cls += ' wrong';
    }
    return { ch: ch, text: o, cls: cls };
  });
  const rb = uiMock.submitted && uiMock.report ? uiMock.report.subjRubrics[q.id] : null;
  const sheet = uiMock.items.map(function (s, i) {
    const qq = G.gqById(s.id);
    const answered = (qq.type === 'single' || qq.type === 'multi')
      ? (uiMock.pick[qq.id] || []).length > 0 : !!(uiMock.text[qq.id] || '').trim();
    let cls = 'rv-sheet-num';
    if (i === uiMock.cur) cls += ' cur';
    if (uiMock.flags[qq.id]) cls += ' flag';
    if (uiMock.submitted && (qq.type === 'single' || qq.type === 'multi')) {
      const pk = (uiMock.pick[qq.id] || []).slice().sort().join('');
      const ok = pk !== '' && (s.answer || qq.answer || '').split('').sort().join('') === pk;
      cls += ok ? ' ok' : ' bad';
    } else if (answered) cls += ' done';
    return { i: i, no: i + 1, cls: cls };
  });
  const doneCnt = uiMock.items.filter(function (s) {
    const qq = G.gqById(s.id);
    return (qq.type === 'single' || qq.type === 'multi')
      ? (uiMock.pick[qq.id] || []).length > 0 : !!(uiMock.text[qq.id] || '').trim();
  }).length;
  let reportBanner = null;
  if (uiMock.submitted && uiMock.report) {
    const r = uiMock.report;
    const objRight = r.sRight + r.mRight, objTot = r.sTot + r.mTot;
    const pct = objTot ? Math.round(objRight / objTot * 100) : 0;
    const missList = Object.keys(r.chMiss).sort(function (a, b) { return r.chMiss[b] - r.chMiss[a]; })
      .map(function (ch) { return C.chShort(ch) + '（错' + r.chMiss[ch] + '题）'; }).join('、');
    reportBanner = {
      pct: pct, objRight: objRight, objTot: objTot,
      sRight: r.sRight, sTot: r.sTot, mRight: r.mRight, mTot: r.mTot,
      wrongCount: r.wrongIds.length, missList: missList
    };
  }
  return {
    q: q, snap: snap, isObj: isObj, typeText: D.GEN_TYPE[q.type], chShort: C.chShort(q.ch),
    options: options, req: D.GEN_REQ[q.type] || '', text: uiMock.text[q.id] || '',
    rubric: rb, material: q.material || '', stem: q.stem,
    flagged: !!uiMock.flags[q.id], submitted: uiMock.submitted,
    answerText: isObj ? (snap.answer || q.answer || '') : (q.answerText || []).join('；'),
    points: isObj ? [] : (q.answerText || []), explain: q.explain || '', src: q.src || '',
    sheet: sheet, doneCnt: doneCnt, total: uiMock.items.length, cur: uiMock.cur,
    clock: fmtClock(uiMock.leftSec), paused: uiMock.paused, reportBanner: reportBanner
  };
}

/* ---------------- 模考草稿（独立 storage 键，fail-closed 结构校验） ---------------- */
const DRAFT_KEY = 'xigai_mock_draft_v1';
const DRAFT_VERSION = 1;
const MOCK_TOTAL = PLAN.reduce(function (a, p) { return a + p[1]; }, 0);

function serializeDraft(uiMock, savedAt) {
  if (!uiMock || !uiMock.active || uiMock.submitted || !Array.isArray(uiMock.items)) return null;
  return {
    v: DRAFT_VERSION,
    items: uiMock.items.map(function (s) {
      return {
        id: String((s && s.id) || ''),
        answer: String((s && s.answer) || ''),
        options: Array.isArray(s && s.options) ? s.options.slice() : []
      };
    }),
    cur: Number(uiMock.cur) || 0,
    pick: Object.assign({}, uiMock.pick),
    text: Object.assign({}, uiMock.text),
    flags: Object.assign({}, uiMock.flags),
    leftSec: Math.max(0, Number(uiMock.leftSec) || 0),
    paused: !!uiMock.paused,
    savedAt: Number(savedAt) || 0
  };
}
function isPlainObj(o) { return !!o && typeof o === 'object' && !Array.isArray(o); }
function isValidDraft(d) {
  if (!isPlainObj(d) || d.v !== DRAFT_VERSION) return false;
  if (!Array.isArray(d.items) || d.items.length !== MOCK_TOTAL) return false;
  for (let i = 0; i < d.items.length; i++) {
    const it = d.items[i];
    const q = G.gqById(it && it.id);
    if (!isPlainObj(it) || typeof it.id !== 'string' || !it.id
      || !Array.isArray(it.options) || typeof it.answer !== 'string'
      || !q || !D.isActiveType(q.type)) return false;
  }
  if (!Number.isInteger(d.cur) || d.cur < 0 || d.cur >= MOCK_TOTAL) return false;
  if (!isPlainObj(d.pick) || !isPlainObj(d.text) || !isPlainObj(d.flags)) return false;
  // 深层类型 fail-closed：pick 各项须字符串数组、text 各项须字符串、flags 各项须布尔值，防 gradeMockExam 崩页
  const pickOk = Object.keys(d.pick).every(function (k) {
    return Array.isArray(d.pick[k]) && d.pick[k].every(function (x) { return typeof x === 'string'; });
  });
  const textOk = Object.keys(d.text).every(function (k) { return typeof d.text[k] === 'string'; });
  const flagsOk = Object.keys(d.flags).every(function (k) { return typeof d.flags[k] === 'boolean'; });
  if (!pickOk || !textOk || !flagsOk) return false;
  if (!Number.isFinite(d.leftSec) || d.leftSec < 0 || d.leftSec > 5400) return false;
  return typeof d.paused === 'boolean' && Number.isFinite(d.savedAt);
}
function draftSummary(d) {
  if (!isValidDraft(d)) return null;
  const answered = d.items.filter(function (s) {
    const q = G.gqById(s.id);
    if (!q) return false;
    return (q.type === 'single' || q.type === 'multi')
      ? (d.pick[q.id] || []).length > 0 : !!(String(d.text[q.id] || '').trim());
  }).length;
  return { answered: answered, total: d.items.length, clock: fmtClock(d.leftSec) };
}
function restoreMockFromDraft(d) {
  if (!isValidDraft(d)) return null;
  return {
    active: true, submitted: false,
    items: d.items.map(function (s) { return { id: s.id, answer: s.answer, options: s.options.slice() }; }),
    cur: d.cur, pick: Object.assign({}, d.pick), text: Object.assign({}, d.text),
    flags: Object.assign({}, d.flags), leftSec: d.leftSec, paused: d.paused, report: null
  };
}
function saveDraft(wx, uiMock, savedAt) {
  try {
    const d = serializeDraft(uiMock, savedAt);
    if (!d || !wx || !wx.setStorageSync) return null;
    wx.setStorageSync(DRAFT_KEY, JSON.stringify(d));
    return d;
  } catch (e) { console.error('[自习室] 保存模考草稿失败', e && e.message ? e.message : e); return null; }
}
function loadDraft(wx) {
  try {
    if (!wx || !wx.getStorageSync) return null;
    const raw = wx.getStorageSync(DRAFT_KEY);
    if (!raw) return null;
    const d = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return isValidDraft(d) ? d : null;
  } catch (e) { console.error('[自习室] 读取模考草稿失败，已忽略', e && e.message ? e.message : e); return null; }
}
function clearDraft(wx) {
  try { if (wx && wx.removeStorageSync) wx.removeStorageSync(DRAFT_KEY); }
  catch (e) { console.error('[自习室] 清理模考草稿失败', e && e.message ? e.message : e); }
}

module.exports = {
  PLAN, startMockItems, fmtClock, gradeMockExam, mockQuestionData,
  DRAFT_KEY, DRAFT_VERSION, MOCK_TOTAL, serializeDraft, isValidDraft,
  draftSummary, restoreMockFromDraft, saveDraft, loadDraft, clearDraft
};
