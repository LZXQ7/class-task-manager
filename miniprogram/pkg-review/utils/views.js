/**
 * 自习室 12 视图渲染数据构建器（纯函数，只读 S/ui，返回 WXML 所需最小字段）。
 * 每次切视图只构建当前视图数据并 setData，避免一次传输全量题库卡顿。
 */
const C = require('./core');
const D = C.D;
const G = require('./gen');
const Q = require('./quiz');
const B = require('./blitz');
const M = require('./mock');
const E = require('./extras');
const ST = require('./stars');

function idxOf(opts, val) { const i = opts.findIndex(function (o) { return String(o.value) === String(val); }); return i < 0 ? 0 : i; }
function labelOf(opts, val) { return opts[idxOf(opts, val)].label; }
function segsOf(text, enabled, keyPrefix, ui) {
  const segs = C.clozeSegments(text, enabled);
  return segs.map(function (s, i) {
    return { text: s.text, cloze: s.cloze, revealed: !!(s.cloze && ui.clozeOpen[keyPrefix + '_' + i]) };
  });
}
function metricsOf(S, nowMs) {
  const days = C.daysToExam(nowMs);
  return {
    countdown: days > 0 ? days + ' 天' : (days === 0 ? '今天' : '已过期'),
    mastery: C.overallMastery(S) + '%',
    done: C.activeStatIds(S, S.qStats).filter(function (id) { return S.qStats[id].attempts > 0; }).length + ' / ' + C.allActivePool().length,
    wrong: C.wrongCount(S),
    star: ST.starCount(S)
  };
}
function navOf(S, view, nowMs) {
  return D.NAV.map(function (n) {
    let cnt = '';
    if (n.id === 'cards') cnt = D.CONCEPTS.filter(function (c) { return S.cardKnown[c.id] === true; }).length + '/' + D.CONCEPTS.length;
    if (n.id === 'quiz') cnt = String(D.QUESTIONS.length);
    if (n.id === 'wrong') cnt = String(C.wrongCount(S));
    if (n.id === 'progress') cnt = C.overallMastery(S) + '%';
    if (n.id === 'blitz' && S.blitz && S.blitz.bestCombo) cnt = '连' + S.blitz.bestCombo;
    return { id: n.id, ico: n.ico, name: n.name, cnt: cnt, on: view === n.id };
  });
}
function weakestOf(S) {
  return D.CHAPTERS.map(function (c) {
    const cm = C.conceptMastery(S, c.id), qm = C.questionMastery(S, c.id);
    return { c: c, score: Math.round(((cm ? cm.pct : 0) + (qm ? qm.pct : 0)) / 2) };
  }).sort(function (a, b) { return a.score - b.score; });
}
function buildHome(S, ui, nowMs) {
  const m = C.overallMastery(S);
  const totalPool = C.allActivePool().length;
  const doneCnt = C.activeStatIds(S, S.qStats).filter(function (id) { return S.qStats[id].attempts > 0; }).length;
  const due = C.dueCount(S, nowMs), wr = C.wrongCount(S), sh = C.shakyCount(S);
  const weakest = weakestOf(S)[0];
  const srs = C.getAdaptiveIntervals(nowMs);
  const known = D.CONCEPTS.filter(function (c) { return S.cardKnown[c.id] === true; }).length;
  return {
    totalPool: totalPool, doneCnt: doneCnt, mastery: m, known: known, conceptTotal: D.CONCEPTS.length,
    due: due, wr: wr, sh: sh, weakest: { id: weakest.c.id, num: weakest.c.num, title: weakest.c.title, score: weakest.score },
    srsLabel: srs.label, examNote: D.META.examNote, canceled: D.META.canceled,
    step1Text: wr ? '重做 ' + wr + ' 道错题（含类似题错题）' : (due ? '清 ' + due + ' 道到期复习题' : '先做 10 题交错摸底'),
    step1Btn: wr ? '立即清错题 →' : (due ? '刷到期复习 →' : '开始 10 题摸底 →'),
    step1Tag: (due + wr + sh) ? '待处理 ' + (due + wr) + ' 题' : '已清空',
    step1TagCls: (due + wr + sh) ? 'red' : 'green',
    step1Sub: sh ? '另有 ' + sh + ' 道标记为“靠猜/不太稳”，会提前回访巩固。' : '类似题与练习场错题已打通，统一按考前曲线回访。',
    examTypes: D.META.examTypes.map(function (t) { return { name: t.name, tag: t.tag, tip: t.tip, src: C.srcList(t.source), red: t.tag.indexOf('最难') >= 0 }; }),
    threeDirections: D.META.threeDirections.map(function (d) { return { ch: d.ch, title: d.title, key: d.key, src: C.srcList(d.source) }; }),
    teacherRules: D.META.teacherRules.map(function (r, i) { return { n: i + 1, text: r }; })
  };
}
function buildMap(S, ui) {
  const bands = [
    { name: '总纲 · 举旗定向', color: 'gold', ids: ['D0'], desc: '全书钥匙：时代背景、两个结合、科学体系、历史地位' },
    { name: '顶层 · 宏观（1—5章）', color: 'red', ids: ['C1', 'C2', 'C3', 'C4', 'C5'], desc: '道路 → 目标 → 保证 → 立场 → 动力' },
    { name: '中层 · 五位一体布局（6—12章）', color: 'blue', ids: ['C6', 'C7', 'C8', 'C9', 'C10', 'C11', 'C12'], desc: '经济 · 教科技人才 · 政治 · 法治 · 文化 · 民生 · 生态' },
    { name: '底层 · 保障性基础（13—17章）', color: 'green', ids: ['C13', 'C14', 'C15', 'C16', 'C17'], desc: '安全 · 强军 · 统一 · 外交 · 党建' }
  ].map(function (b) {
    return {
      name: b.name, color: b.color, desc: b.desc, count: b.ids.length,
      chips: b.ids.map(function (id) {
        const c = D.CH_MAP[id], cm = C.conceptMastery(S, id);
        const dot = cm ? (cm.pct >= 80 ? 'l3' : (cm.pct > 0 ? 'l2' : '')) : '';
        return { id: id, num: c.num, short: c.short, dot: dot, open: ui.detailCh === id };
      })
    };
  });
  let detail = null;
  if (ui.detailCh && D.CH_MAP[ui.detailCh]) {
    const c = D.CH_MAP[ui.detailCh], cm = C.conceptMastery(S, c.id), qm = C.questionMastery(S, c.id);
    detail = {
      id: c.id, num: c.num, title: c.title, pos: c.pos, block: c.block, plain: c.plain,
      points: c.points, exam: c.exam.join(' / '), page: c.page || '待核对',
      cm: cm ? cm.known + '/' + cm.total : '', qm: qm ? qm.done + '/' + qm.total : '',
      practiceTotal: qm ? qm.total : 0, src: C.srcList(c.src.join('；')),
      seen: !!S.seen[c.id], seenText: S.seen[c.id] ? '✓ 已标记学过' : '标记已学过'
    };
  }
  return { bands: bands, detail: detail };
}
function buildCards(S, ui) {
  let list = D.CONCEPTS.slice();
  if (ui.cardCh !== 'ALL') list = list.filter(function (c) { return c.ch === ui.cardCh; });
  if (ui.cardLevel !== 'ALL') list = list.filter(function (c) { return c.level == +ui.cardLevel; });
  if (ui.cardKnown === 'known') list = list.filter(function (c) { return S.cardKnown[c.id] === true; });
  if (ui.cardKnown === 'unknown') list = list.filter(function (c) { return S.cardKnown[c.id] !== true; });
  if (ui.cardKw) list = list.filter(function (c) {
    return (c.title + c.plain + c.standard + c.exam).toLowerCase().indexOf(ui.cardKw.toLowerCase()) >= 0;
  });
  // 2026-12-28 方案3：仅看已标星（只过滤展示列表，不改 S / 不破坏其它筛选）
  if (ui.cardStarOnly) list = list.filter(function (c) { return ST.isStarred(S, ST.starKey('c', c.id)); });
  const chOptions = [{ value: 'ALL', label: '全部章节' }].concat(D.CHAPTERS.map(function (c) { return { value: c.id, label: c.num + ' ' + c.short }; }));
  const lvOptions = [{ value: 'ALL', label: '全部层级' }, { value: '1', label: 'L1 入门白话' }, { value: '2', label: 'L2 巩固必背' }, { value: '3', label: 'L3 冲刺易混' }];
  const knOptions = [{ value: 'ALL', label: '全部状态' }, { value: 'unknown', label: '只看未掌握' }, { value: 'known', label: '只看已懂' }];
  return {
    cloze: ui.cloze, count: list.length, cardKw: ui.cardKw,
    starOnly: !!ui.cardStarOnly, starTotal: ST.starCount(S),
    chText: labelOf(chOptions, ui.cardCh), lvText: labelOf(lvOptions, ui.cardLevel), knText: labelOf(knOptions, ui.cardKnown),
    chIdx: idxOf(chOptions, ui.cardCh), lvIdx: idxOf(lvOptions, ui.cardLevel), knIdx: idxOf(knOptions, ui.cardKnown),
    chOptions: chOptions,
    lvOptions: lvOptions,
    knOptions: knOptions,
    list: list.map(function (c) {
      return {
        id: c.id, ch: c.ch, title: c.title, level: c.level, tag: c.tag,
        levelCls: c.level === 1 ? 'gold' : (c.level === 2 ? 'blue' : 'red'),
        known: !!S.cardKnown[c.id], open: !!ui.openCards[c.id],
        starred: ST.isStarred(S, ST.starKey('c', c.id)), starKey: ST.starKey('c', c.id),
        plain: c.plain, standard: segsOf(c.standard, ui.cloze, 'card_' + c.id, ui),
        exam: c.exam, src: C.srcList(c.src)
      };
    })
  };
}
function buildVisual(S, ui) {
  let body;
  if (ui.visualTab === 'timeline') {
    body = {
      kind: 'timeline',
      items: D.TIMELINE.map(function (t) { return { y: t.y, tag: t.tag, desc: t.desc, ch: t.ch, src: C.srcList(t.src) }; })
    };
  } else if (ui.visualTab === 'compare') {
    body = {
      kind: 'compare', count: D.COMPARE.length,
      items: D.COMPARE.map(function (c) {
        return {
          title: c.title, ch: c.ch, note: c.note, src: C.srcList(c.src),
          rows: c.rows.map(function (r) { return { k: r[0], v: r[1], d: r[2] }; })
        };
      })
    };
  } else if (ui.visualTab === 'flow') {
    body = {
      kind: 'flow',
      items: D.FLOW.map(function (f) {
        return { title: f.title, src: C.srcList(f.src), steps: f.steps.map(function (s, i) { return { n: i + 1, text: s.replace(/^[①②③④⑤⑥]\s*/, '') }; }) };
      })
    };
  } else {
    let list = D.CLAIMS.map(function (c, i) { return { c: c, idx: i }; });
    if (ui.claimsCh !== 'ALL') list = list.filter(function (x) { return x.c.ch === ui.claimsCh; });
    if (ui.claimStarOnly) list = list.filter(function (x) { return ST.isStarred(S, ST.starKey('claim', x.idx)); });
    const claimsChOptions = [{ value: 'ALL', label: '全部章节' }].concat(D.CHAPTERS.map(function (c) { return { value: c.id, label: c.num + ' ' + c.short }; }));
    body = {
      kind: 'claims', count: list.length, claimsCh: ui.claimsCh,
      starOnly: !!ui.claimStarOnly, starTotal: ST.starCount(S),
      claimsChText: labelOf(claimsChOptions, ui.claimsCh),
      claimsChIdx: idxOf(claimsChOptions, ui.claimsCh),
      chOptions: claimsChOptions,
      items: list.map(function (x) {
        const c = x.c;
        return {
          idx: x.idx, chShort: C.chShort(c.ch), text: c.text, why: c.why, src: C.srcList(c.src),
          starred: ST.isStarred(S, ST.starKey('claim', x.idx)), starKey: ST.starKey('claim', x.idx)
        };
      })
    };
  }
  return {
    tab: ui.visualTab,
    tabs: [['timeline', '⏱ 时间轴'], ['compare', '⇄ 易混对比表'], ['flow', '➜ 流程图'], ['claims', '★ 重点论断']].map(function (t) { return { id: t[0], label: t[1], on: ui.visualTab === t[0] }; }),
    body: body
  };
}
function buildTpl(S, ui) {
  const discipline = ['①主观题必须标序号（1、2、3、4），不能整段糊；②理论基础“从客观题里找”，把选择题标准句摘下来用；③绝不能大面积空白，写两三百字哪怕不全对也有感情分；④小作文总分总，不能全用大白话；⑤三观必须正：坚持党的领导、以人民为中心、集中力量办大事。'];
  return {
    cloze: ui.cloze, discipline: discipline[0],
    templates: D.TEMPLATES.map(function (t) {
      return {
        id: t.id, name: t.name, type: t.type, blue: t.type.indexOf('客观') >= 0,
        open: ui.tplOpen === t.id,
        points: t.points.map(function (p, i) { return segsOf(p, ui.cloze, 'tpl_' + t.id + '_' + i, ui); }),
        src: C.srcList(t.src)
      };
    }),
    claims: D.CLAIMS.slice(0, 16).map(function (c, i) {
      return { idx: i, ch: c.ch, chShort: C.chShort(c.ch), segs: segsOf(c.text, ui.cloze, 'claim_' + i, ui), src: C.srcList(c.src) };
    })
  };
}
function buildQuiz(S, ui, nowMs) {
  const modeOptions = [
    ['random', '随机提问（交错混排）'], ['chapter', '章节练习（按题号顺序）'], ['quick', '10 题摸底诊断'],
    ['mock', '10 题模拟小测'], ['due', '到期间隔复习'], ['wrong', '只练错题'],
    ['starred', '标星集速刷']
  ].map(function (o) { return { value: o[0], label: o[1] }; });
  const chOptions = [{ value: 'ALL', label: '全部章节' }].concat(D.CHAPTERS.map(function (c) { return { value: c.id, label: c.num + ' ' + c.short }; })).concat([{ value: 'C21', label: '考试总纲' }]);
  const typeOptions = [{ value: 'ALL', label: '全部题型' }].concat(Object.keys(D.TYPE_LABEL).map(function (k) { return { value: k, label: D.TYPE_LABEL[k] }; }));
  const levelOptions = [{ value: 'ALL', label: '全部难度' }, { value: '1', label: 'L1 基础' }, { value: '2', label: 'L2 巩固' }, { value: '3', label: 'L3 冲刺' }];
  const setup = {
    mode: ui.quizMode, ch: ui.quizCh, type: ui.quizType, level: ui.quizLevel, scaffold: ui.scaffold,
    due: C.dueCount(S, nowMs), wrong: C.wrongCount(S),
    modeText: labelOf(modeOptions, ui.quizMode), chText: labelOf(chOptions, ui.quizCh),
    typeText: labelOf(typeOptions, ui.quizType), levelText: labelOf(levelOptions, ui.quizLevel),
    modeIdx: idxOf(modeOptions, ui.quizMode), chIdx: idxOf(chOptions, ui.quizCh),
    typeIdx: idxOf(typeOptions, ui.quizType), levelIdx: idxOf(levelOptions, ui.quizLevel),
    modeOptions: modeOptions, chOptions: chOptions, typeOptions: typeOptions, levelOptions: levelOptions,
    scaffolds: [1, 2, 3].map(function (n) { return { n: n, label: 'L' + n + ' ' + ['看样例提示', '给关键词补全', '闭卷独立'][n - 1], on: ui.scaffold === n }; })
  };
  if (!ui.qList.length) return { phase: 'setup', setup: setup };
  if (ui.qIndex >= ui.qList.length) {
    const rate = ui.sessionTotal ? Math.round(ui.sessionRight / ui.sessionTotal * 100) : 0;
    return { phase: 'summary', setup: setup, rate: rate, right: ui.sessionRight, total: ui.sessionTotal, good: rate >= 80, wrong: C.wrongCount(S) };
  }
  const q = C.findAnyQuestion(ui.qList[ui.qIndex]);
  if (!q) return { phase: 'setup', setup: setup };
  const qd = Q.quizQuestionData(S, q, ui);
  qd.starKey = ST.starKey('q', q.id);
  qd.starred = ST.isStarred(S, qd.starKey);
  return {
    phase: 'question', setup: setup, modeLabel: ui.quizModeLabel || '练习',
    qIndex: ui.qIndex, qTotal: ui.qList.length, pct: Math.round((ui.qIndex + 1) / ui.qList.length * 100),
    sessionRight: ui.sessionRight, sessionTotal: ui.sessionTotal,
    question: qd
  };
}
function buildBlitz(S, ui, uiBlitz) {
  const stats = S.blitz || { bestCombo: 0, total: 0, right: 0 };
  if (!uiBlitz.active) {
    return {
      phase: 'intro', bestCombo: stats.bestCombo || 0, total: stats.total || 0,
      pct: stats.total ? Math.round(stats.right / stats.total * 100) : 0
    };
  }
  if (uiBlitz.idx >= uiBlitz.list.length) {
    return { phase: 'result', result: B.blitzResultData(uiBlitz) };
  }
  const q = uiBlitz.list[uiBlitz.idx];
  const chObj = D.CH_MAP[q.ch];
  const done = uiBlitz.picked !== null;
  const ok = uiBlitz.picked === q.ch;
  return {
    phase: 'playing', idx: uiBlitz.idx + 1, total: uiBlitz.list.length,
    combo: uiBlitz.combo, leftMs: uiBlitz.leftMs, leftSecText: (uiBlitz.leftMs / 1000).toFixed(1) + 's',
    barPct: Math.round(uiBlitz.leftMs / 15000 * 100),
    q: q.q, done: done, ok: ok, timeout: uiBlitz.picked === '__TIMEOUT__',
    feedbackHead: ok ? '✓ 定位精准！' : (uiBlitz.picked === '__TIMEOUT__' ? '⏱ 超时了！' : '✕ 定位偏差'),
    correctCh: chObj ? chObj.num + ' ' + chObj.title : q.ch, block: chObj ? chObj.block : '',
    plain: chObj ? chObj.plain : '', explain: q.explain || '',
    isLast: uiBlitz.idx + 1 >= uiBlitz.list.length,
    chapters: D.CHAPTERS.map(function (c) {
      let cls = 'rv-blitz-btn';
      if (done) { if (c.id === q.ch) cls += ' ok'; else if (c.id === uiBlitz.picked) cls += ' bad'; }
      return { id: c.id, num: c.num, short: c.short, cls: cls };
    })
  };
}
function buildMock(S, ui, uiMock) {
  if (!uiMock.active) return { phase: 'intro' };
  const data = M.mockQuestionData(S, uiMock, uiMock.cur);
  return Object.assign({ phase: 'exam' }, data);
}
function buildGen(S, ui, uiGen) {
  G.gensure(S);
  const batch = G.gcurrentBatch(S, uiGen);
  const items = G.gOrderedItems(batch);
  // 旧主观题退出活跃池后，历史 S.gen.memorized 中的旧题 ID 仅作向后兼容留存，
  // 不计入已背计数，保证 0 <= doneMem <= D.GEN_POOL.length（M1/M5）
  const doneMem = Object.keys(S.gen.memorized).filter(function (k) {
    const q = G.gqById(k);
    return S.gen.memorized[k] && q && D.isActiveType(q.type);
  }).length;
  const live = batch ? G.gLiveStat(batch, uiGen) : { total: 0, done: 0, right: 0 };
  const dist = D.GEN_ORDER.map(function (t) {
    const n = items.filter(function (x) { const q = G.gqById(x.id); return q && q.type === t; }).length;
    return n ? D.GEN_TYPE[t] + '×' + n : '';
  }).filter(Boolean).join('、');
  const typeOptions = [{ value: 'ALL', label: '全部题型' }].concat(Object.keys(D.GEN_TYPE).map(function (k) {
    return { value: k, label: D.GEN_TYPE[k] + '（' + ((k === 'single' || k === 'multi') ? '客观·有选项' : '主观·无选项') + '）' };
  }));
  const topicOptions = [{ value: 'ALL', label: '全部专题' }].concat(Object.keys(D.TOPIC_LABEL).map(function (k) { return { value: String(k), label: D.TOPIC_LABEL[k] }; }));
  const tagOptions = [{ value: 'ALL', label: '全部知识点' }].concat(D.GEN_TAGS.map(function (t) { return { value: t, label: t }; }));
  const levelOptions = [{ value: 'ALL', label: '全部难度' }, { value: '1', label: '基础·识记' }, { value: '2', label: '进阶·辨析' }, { value: '3', label: '冲刺·综合' }];
  const countOptions = [5, 10, 15, 20].map(function (n) { return { value: n, label: n + ' 题' }; });
  const optShuffleOptions = [{ value: '1', label: '每次打乱（推荐）' }, { value: '0', label: '保持原顺序' }];
  const groupShuffleOptions = [{ value: '1', label: '每次打乱（推荐）' }, { value: '0', label: '按题库顺序' }];
  const batches = S.gen.batches.slice().reverse().map(function (b) { return { no: b.no, label: '第 ' + b.no + ' 批（' + b.items.length + '题）', on: batch && batch.no === b.no }; });
  return {
    mode: uiGen.mode, entry: uiGen.entry, type: uiGen.type, topic: uiGen.topic,
    tag: uiGen.tag, level: uiGen.level, kw: uiGen.kw, count: uiGen.count,
    optShuffle: uiGen.optShuffle, groupShuffle: uiGen.groupShuffle,
    typeText: labelOf(typeOptions, uiGen.type), topicText: labelOf(topicOptions, uiGen.topic),
    tagText: labelOf(tagOptions, uiGen.tag), levelText: labelOf(levelOptions, uiGen.level),
    countText: labelOf(countOptions, uiGen.count),
    typeIdx: idxOf(typeOptions, uiGen.type), topicIdx: idxOf(topicOptions, uiGen.topic),
    tagIdx: idxOf(tagOptions, uiGen.tag), levelIdx: idxOf(levelOptions, uiGen.level),
    countIdx: idxOf(countOptions, uiGen.count),
    optShuffleIdx: idxOf(optShuffleOptions, uiGen.optShuffle ? '1' : '0'),
    groupShuffleIdx: idxOf(groupShuffleOptions, uiGen.groupShuffle ? '1' : '0'),
    batchIdx: Math.max(0, batches.findIndex(function (b) { return batch && batch.no === b.no; })),
    refCount: D.REF_QUESTIONS.length, poolCount: D.GEN_POOL.length,
    typeOptions: typeOptions, topicOptions: topicOptions, tagOptions: tagOptions,
    levelOptions: levelOptions, countOptions: countOptions,
    optShuffleOptions: optShuffleOptions,
    groupShuffleOptions: groupShuffleOptions,
    batches: batches,
    batch: batch ? { no: batch.no, total: items.length, dist: dist, chips: G.filterChips(uiGen), doneMem: doneMem, poolCount: D.GEN_POOL.length, optShuffle: uiGen.optShuffle, groupShuffle: uiGen.groupShuffle, refCount: D.REF_QUESTIONS.length } : null,
    modeTabs: [['practice', '✍ 答题练习（默认隐藏答案）'], ['recite', '📖 背诵复习（显示参考答案）']].map(function (t) { return { id: t[0], label: t[1], on: uiGen.mode === t[0] }; }),
    entryTabs: [['type', '按题型生成'], ['knowledge', '按知识点生成'], ['batch', '按批次生成']].map(function (t) { return { id: t[0], label: t[1], on: uiGen.entry === t[0] }; }),
    live: live, grade: uiGen.grade,
    cards: items.map(function (snap, idx) { const q = G.gqById(snap.id); return q ? G.gRenderCard(S, uiGen, q, snap, idx + 1) : null; }).filter(Boolean)
  };
}
function buildWrong(S, ui, nowMs) {
  const ids = C.activeStatIds(S, S.wrong);
  const due = ids.filter(function (id) { return C.isDue(S.qStats[id], nowMs); });
  const all = ids.map(function (id) {
    const q = C.findAnyQuestion(id);
    if (!q) return null;
    const w = S.wrong[id], st = S.qStats[id] || {};
    const isSubj = q.type === 'essay' || q.type === 'case';
    return {
      id: id, ch: q.ch, chShort: C.chShort(q.ch), typeText: D.TYPE_LABEL[q.type] || q.type,
      fromGen: !!q.fromGen, wrongTimes: st.wrong || 1,
      nextAtText: st.nextAt ? new Date(st.nextAt).toLocaleDateString('zh-CN') : '立即',
      q: q.q, answerLabel: isSubj ? '参考要点' : '正确答案',
      ans: isSubj ? (q.answerText || []).join('；') : q.answer.map(function (i) { return C.letterOf(i) + '. ' + q.options[i]; }).join('；'),
      explain: q.explain || '', src: C.srcList(q.src),
      reasons: [
        { ri: 0, placeholder: '① 这道题考哪一章/哪个点？', value: (w.reasons || [])[0] || '' },
        { ri: 1, placeholder: '② 我原来错在哪一步？', value: (w.reasons || [])[1] || '' },
        { ri: 2, placeholder: '③ 正确判断依据是什么？', value: (w.reasons || [])[2] || '' }
      ]
    };
  }).filter(Boolean);
  const chOptions = [{ value: 'ALL', label: '全部章节' }].concat(D.CHAPTERS.filter(function (c) {
    return all.some(function (it) { return it.ch === c.id; });
  }).map(function (c) { return { value: c.id, label: c.num + ' ' + c.short }; }));
  const fromOptions = [
    { value: 'ALL', label: '全部来源' }, { value: 'practice', label: '仅练习场' }, { value: 'gen', label: '仅类似题库' }
  ];
  const ch = chOptions.some(function (o) { return o.value === ui.wrongCh; }) ? ui.wrongCh : 'ALL';
  const from = fromOptions.some(function (o) { return o.value === ui.wrongFrom; }) ? ui.wrongFrom : 'ALL';
  const unattr = !!ui.wrongUnattributed;
  const list = all.filter(function (it) {
    if (ch !== 'ALL' && it.ch !== ch) return false;
    if (from === 'practice' && it.fromGen) return false;
    if (from === 'gen' && !it.fromGen) return false;
    if (unattr) {
      const rs = (S.wrong[it.id] && S.wrong[it.id].reasons) || [];
      if (rs.some(function (r) { return !!String(r || '').trim(); })) return false;
    }
    return true;
  });
  return {
    total: ids.length, due: due.length,
    srsLabel: C.getAdaptiveIntervals(nowMs).label,
    wrongCh: ch, wrongFrom: from, wrongUnattributed: unattr,
    chText: labelOf(chOptions, ch), fromText: labelOf(fromOptions, from),
    chIdx: idxOf(chOptions, ch), fromIdx: idxOf(fromOptions, from),
    chOptions: chOptions, fromOptions: fromOptions,
    filteredCount: list.length,
    items: list
  };
}
function buildProgress(S, ui, nowMs) {
  const learned = D.CONCEPTS.filter(function (c) { return S.cardKnown[c.id] === true; }).length;
  const doneQs = C.activeStatIds(S, S.qStats).filter(function (id) { return S.qStats[id].attempts > 0; }).length;
  const weak = weakestOf(S).map(function (x) {
    const cm = C.conceptMastery(S, x.c.id), qm = C.questionMastery(S, x.c.id);
    return {
      id: x.c.id, num: x.c.num, short: x.c.short, score: x.score,
      color: x.score >= 80 ? 'green' : (x.score >= 40 ? 'gold' : 'red'),
      cm: cm ? cm.known + '/' + cm.total : '—', qm: qm ? qm.done + '/' + qm.total : '—'
    };
  });
  return {
    mastery: C.overallMastery(S), learned: learned, conceptTotal: D.CONCEPTS.length,
    doneQs: doneQs, questionTotal: C.allActivePool().length,
    due: C.dueCount(S, nowMs), wrong: C.wrongCount(S),
    weak: weak, weakestTitle: weak[0].num + ' ' + D.CH_MAP[weak[0].id].title
  };
}
function buildSource(S, ui) {
  return {
    unverified: D.UNVERIFIED.map(function (u) {
      return { status: u.status, green: u.status.indexOf('纠正') >= 0 || u.status.indexOf('处理') >= 0, item: u.item, reason: u.reason };
    }),
    isbn: D.META.isbn,
    crossDomain: [
      ['Khan Academy 掌握学习', '四级掌握度；外部 MAP 成绩与达到 proficient+ 相关性强于单纯使用时长。', '按章掌握度热力、诊断起点、最弱三章专练'],
      ['认知负荷理论（Sweller）', '样例效应、问题完成效应、指导消退效应、专家逆转效应。', '概念卡“大白话→标准句”；L1→L2→L3 支架可切换'],
      ['检索练习 / 测试效应', 'Dunlosky 等评为最高效用；Karpicke & Roediger 间隔提取组一周后 80% vs 重复学习 36%。', '先分章后混排的练习场，即时反馈＋解析＋来源'],
      ['间隔重复（Anki FSRS / Duolingo HLR）', '同保留率下复习量较 SM-2 少约 20—30%；半衰期回归降低预测误差 45%+。', '1→3→7→16→35 天简化间隔队列，按答题表现动态调整'],
      ['交错练习（Rohrer 等）', '混合练习当时表现更差但延迟测验更好（30 天后 74% vs 42%）。', '章内练习后再开“随机提问／模拟小测”交错混排'],
      ['错题四步复盘 / 费曼自我解释', '错误后纠正性反馈优于无错学习；归因＋闭卷重做＋转卡比抄题有效。', '错题本三问归因、闭卷重做、概念卡大白话解释']
    ].map(function (r) { return { k: r[0], v: r[1], use: r[2] }; }),
    archives: D.ARCHIVES.map(function (a) { return { k: a[0], v: a[1] }; })
  };
}

/* 显式分发：各 builder 第 3 参语义不同（nowMs / uiBlitz / uiMock / uiGen），严禁 6 参一律透传 */
function buildView(view, S, ui, uiGen, uiBlitz, uiMock, nowMs) {
  switch (view) {
    case 'map': return buildMap(S, ui);
    case 'cards': return buildCards(S, ui);
    case 'visual': return buildVisual(S, ui);
    case 'tpl': return buildTpl(S, ui);
    case 'quiz': return buildQuiz(S, ui, nowMs);
    case 'blitz': return buildBlitz(S, ui, uiBlitz);
    case 'mock': return buildMock(S, ui, uiMock);
    case 'gen': return buildGen(S, ui, uiGen);
    case 'wrong': return buildWrong(S, ui, nowMs);
    case 'progress': return buildProgress(S, ui, nowMs);
    case 'source': return buildSource(S, ui);
    default: return buildHome(S, ui, nowMs);
  }
}

module.exports = { metricsOf, navOf, buildView };
