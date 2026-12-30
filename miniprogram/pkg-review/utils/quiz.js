/**
 * 练习场纯函数真源：组卷池、单题渲染数据与判分入库。
 */
const C = require('./core');
const D = C.D;

const MODE_LABEL = {
  random: '随机交错练习', chapter: '章节顺序练习', quick: '10 题双库摸底',
  mock: '10 题模拟小测', due: '考前到期复习', wrong: '双库错题重做',
  starred: '标星速刷'
};
function startSessionPool(S, mode, ch, type, level, nowMs) {
  let pool = (mode === 'wrong' || mode === 'due' || mode === 'starred') ? C.allActivePool() : D.QUESTIONS.slice();
  pool = pool.filter(function (q) { return D.isActiveType(q.type); });
  if (ch && ch !== 'ALL') pool = pool.filter(function (q) { return q.ch === ch || (ch === 'C21' && q.ch === 'C21'); });
  if (type && type !== 'ALL') pool = pool.filter(function (q) { return q.type === type; });
  if (level && level !== 'ALL') pool = pool.filter(function (q) { return q.level == +level; });
  if (mode === 'wrong') pool = pool.filter(function (q) { return !!S.wrong[q.id]; });
  if (mode === 'due') pool = pool.filter(function (q) {
    return S.qStats[q.id] && S.qStats[q.id].attempts > 0 && C.isDue(S.qStats[q.id], nowMs);
  });
  if (mode === 'starred') pool = pool.filter(function (q) { return !!(S && S.stars && S.stars['q:' + q.id] === true); });
  if (!pool.length) return null;
  if (mode !== 'chapter') pool = C.shuffle(pool);
  if (mode === 'mock') pool = C.shuffle(pool).slice(0, 10);
  if (mode === 'quick') pool = C.shuffle(C.allActivePool()).slice(0, 10);
  return { ids: pool.map(function (q) { return q.id; }), modeLabel: MODE_LABEL[mode] || '练习' };
}
function quizQuestionData(S, q, ui) {
  const st = S.qStats[q.id] || {};
  const isObj = q.type === 'single' || q.type === 'multi';
  let opts = [];
  if (isObj) {
    opts = q.options.map(function (o, i) {
      let cls = 'opt';
      if (ui.submitted) {
        if (q.answer.indexOf(i) >= 0) cls += ' right';
        else if (ui.selection.indexOf(i) >= 0) cls += ' wrong';
      } else if (ui.selection.indexOf(i) >= 0) cls += ' sel';
      const mk = ui.submitted
        ? (q.answer.indexOf(i) >= 0 ? '✓' : (ui.selection.indexOf(i) >= 0 ? '✕' : ''))
        : (ui.selection.indexOf(i) >= 0 ? '●' : '');
      return { i: i, letter: C.letterOf(i), text: o, cls: cls, mk: mk };
    });
  }
  let rubric = null;
  if (!isObj && ui.submitted && ui.rubricResult) {
    rubric = ui.rubricResult;
  }
  const standardPoints = (!isObj && ui.submitted)
    ? (q.answerText || []).map(function (a, i) { return { i: i, text: a, checked: ui.shortPoints.indexOf(i) >= 0 }; })
    : [];
  let hint = '';
  if (!ui.submitted && ui.scaffold < 3) {
    const c = D.CONCEPTS.find(function (x) { return x.ch === q.ch; });
    hint = ui.scaffold === 1
      ? '先定位【' + C.chShort(q.ch) + '】，再回想该题对应的标准表述。' + (c ? '本区核心：' + c.title + '——' + c.plain : '按目录定位后分点作答。')
      : '关键词：' + (q.answerText && q.answerText.length
        ? q.answerText.map(function (a) { return a.slice(0, 14); }).join(' / ')
        : (q.answer || []).map(function (i) { return String((q.options[i] || '').slice(0, 14)); }).join(' / '));
  }
  let feedback = null;
  if (ui.submitted && !ui.grading) {
    const ok = ui.qCorrect;
    feedback = {
      ok: ok,
      head: ok ? '✓ 回答正确，已按考前自适应曲线排期' : '✕ 这次没答对，已收进统一错题本',
      answer: isObj
        ? q.answer.map(function (i) { return C.letterOf(i) + '. ' + q.options[i]; }).join('；')
        : (q.answerText || []).join('；'),
      explain: q.explain || '',
      src: C.srcList(q.src),
      canMarkShaky: !!ok,
      shaky: !!st.shaky,
      typeText: D.TYPE_LABEL[q.type] || q.type,
      fromGen: !!q.fromGen, level: q.level, correct: st.correct || 0
    };
  }
  return {
    q: q, st: st, isObj: isObj, opts: opts, rubric: rubric, standardPoints: standardPoints,
    hint: hint, hintLabel: ui.scaffold === 1 ? 'L1 样例思路提示' : 'L2 关键词补全',
    feedback: feedback, shortInput: ui.shortInput || '',
    chName: C.chName(q.ch), chShort: C.chShort(q.ch),
    typeText: D.TYPE_LABEL[q.type] || q.type,
    inWrong: !!S.wrong[q.id],
    nextAtText: st.nextAt ? new Date(st.nextAt).toLocaleDateString('zh-CN') : ''
  };
}
function submitQuiz(S, q, ui) {
  if (q.type === 'essay' || q.type === 'case') {
    ui.submitted = true; ui.grading = true; ui.qCorrect = null;
    ui.rubricResult = C.analyzeRubric(ui.shortInput, q.answerText);
    ui.shortPoints = ui.rubricResult.pointHits.map(function (p, i) { return p.matched ? i : -1; }).filter(function (i) { return i >= 0; });
    return { grading: true, hitRate: ui.rubricResult.hitRate };
  }
  const ok = C.gradeObjective(q, ui.selection);
  finalizeQuiz(S, q, ok, ui);
  return { grading: false, ok: ok };
}
function finalizeQuiz(S, q, ok, ui) {
  ui.submitted = true; ui.grading = false; ui.qCorrect = ok;
  ui.sessionTotal++;
  if (ok) ui.sessionRight++;
  C.recordOutcome(S, q.id, ok, { fromGen: !!q.fromGen });
  return ok;
}

module.exports = { MODE_LABEL, startSessionPool, quizQuestionData, submitQuiz, finalizeQuiz };
