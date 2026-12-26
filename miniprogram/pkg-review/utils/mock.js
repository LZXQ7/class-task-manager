/**
 * 全真模拟考纯函数真源（12-25 真实卷面顺序 12 单选 + 8 多选 + 论述 + 资料分析 + 作文，90 分钟）。
 */
const C = require('./core');
const G = require('./gen');
const D = C.D;

const PLAN = [['single', 12], ['multi', 8], ['essay', 1], ['material', 1], ['composition', 1]];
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

module.exports = { PLAN, startMockItems, fmtClock, gradeMockExam, mockQuestionData };
