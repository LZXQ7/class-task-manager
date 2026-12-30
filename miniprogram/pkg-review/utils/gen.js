/**
 * 类似题目生成器纯函数真源（与源 HTML 的 g* 系列逐条同源）。
 * 卷面大类顺序随 ACTIVE_TYPES 收敛为 单选→多选（2026-12-30）；批次/选项打乱/即时判分/复制导出。
 */
const C = require('./core');
const D = C.D;

const GEN_POOL_INDEX = new Map(D.GEN_POOL.map(function (q, i) { return [q.id, i]; }));

function defaultUiGen() {
  return {
    mode: 'practice', entry: 'type', type: 'ALL', topic: 'ALL', tag: 'ALL', kw: '', level: 'ALL', count: 10,
    optShuffle: true, groupShuffle: true, batchNo: null,
    pick: {}, text: {}, submitted: false, revealed: {}, checked: {}, fold: {}, grade: null
  };
}
function gensure(S) {
  if (!S.gen) S.gen = C.defaultState().gen;
  S.gen = Object.assign(C.defaultState().gen, S.gen);
  if (Array.isArray(S.gen.batches)) {
    S.gen.batches = S.gen.batches.map(function (b) {
      return Object.assign({}, b, {
        items: (b.items || []).filter(function (s) {
          const q = gqById(s.id);
          return q && D.GEN_ORDER.indexOf(q.type) >= 0;
        })
      });
    }).filter(function (b) { return b.items.length > 0; });
  }
  return S;
}
function gcurrentBatch(S, uiGen) {
  gensure(S);
  if (uiGen.batchNo == null) return S.gen.batches[S.gen.batches.length - 1] || null;
  return S.gen.batches.find(function (b) { return b.no === uiGen.batchNo; }) || S.gen.batches[S.gen.batches.length - 1] || null;
}
function gqById(id) { return D.GEN_QUESTIONS.find(function (q) { return q.id === id; }); }
function gfindRef(q) {
  const same = D.REF_QUESTIONS.filter(function (r) { return r.topic === q.topic && r.type === q.type; });
  const key = String(q.tag || '').split('·')[0].slice(0, 4);
  return same.find(function (r) { return String(r.stem || '').indexOf(key) >= 0; }) || same[0]
    || D.REF_QUESTIONS.find(function (r) { return r.topic === q.topic && D.GEN_ORDER.indexOf(r.type) >= 0; }) || null;
}
function gOrderedItems(batch) {
  if (!batch) return [];
  const rank = function (t) { const r = D.GEN_ORDER.indexOf(t); return r < 0 ? D.GEN_ORDER.length : r; };
  return batch.items.slice().sort(function (a, b) {
    const qa = gqById(a.id), qb = gqById(b.id);
    return rank(qa ? qa.type : '') - rank(qb ? qb.type : '');
  });
}
function gSortQuestions(list, uiGen) {
  let out = [];
  D.GEN_ORDER.forEach(function (t) {
    let g = list.filter(function (q) { return q.type === t; });
    if (uiGen.groupShuffle) g = C.shuffle(g);
    else g = g.slice().sort(function (a, b) { return (GEN_POOL_INDEX.get(a.id) || 0) - (GEN_POOL_INDEX.get(b.id) || 0); });
    out = out.concat(g);
  });
  return out;
}
function gMakeSnap(q, uiGen) {
  if (q.type !== 'single' && q.type !== 'multi') return { id: q.id };
  if (!uiGen.optShuffle) return { id: q.id, options: q.options.slice(), answer: q.answer };
  const order = C.shuffle(q.options.map(function (_, i) { return i; }));
  const opts = order.map(function (i) { return q.options[i]; });
  const ans = q.answer.split('').map(function (ch) {
    return C.letterOf(order.indexOf(ch.charCodeAt(0) - 65));
  }).sort().join('');
  return { id: q.id, options: opts, answer: ans };
}
function gReshuffleOptions(S, uiGen) {
  const b = gcurrentBatch(S, uiGen);
  if (!b) return null;
  const keep = uiGen.optShuffle;
  uiGen.optShuffle = true;
  b.items = b.items.map(function (s) {
    const q = gqById(s.id);
    return (q && (q.type === 'single' || q.type === 'multi')) ? gMakeSnap(q, uiGen) : s;
  });
  uiGen.optShuffle = keep;
  uiGen.pick = {}; uiGen.submitted = false; uiGen.revealed = {}; uiGen.checked = {}; uiGen.fold = {}; uiGen.grade = null;
  return b;
}
function ganswerText(q, snap) {
  if (q.type === 'single' || q.type === 'multi') {
    const ans = (snap && snap.answer) || q.answer;
    const opts = (snap && snap.options) || q.options;
    return ans.split('').map(function (ch) { return ch + '. ' + (opts[ch.charCodeAt(0) - 65] || ''); }).join('　');
  }
  return (q.answerText || []).join(' ');
}
function gcorrect(q, snap, picked) {
  if (q.type !== 'single' && q.type !== 'multi') return null;
  const a = ((snap && snap.answer) || q.answer || '').split('').sort().join('');
  const b = (picked || []).slice().sort().join('');
  return a === b && b !== '';
}
function gJudge(q, snap, picked) {
  const ans = ((snap && snap.answer) || q.answer || '').split('').sort();
  const pick = (picked || []).slice().sort();
  const wrong = pick.filter(function (ch) { return ans.indexOf(ch) < 0; });
  const missed = ans.filter(function (ch) { return pick.indexOf(ch) < 0; });
  const ok = pick.length > 0 && wrong.length === 0 && missed.length === 0;
  let state = 'ok', msg = '✓ 回答正确';
  if (wrong.length) { state = 'bad'; msg = '✗ 含错误选项（' + wrong.join('、') + '），正确答案：' + ans.join('、'); }
  else if (missed.length) { state = 'bad'; msg = '✗ 少选，还需补选：' + missed.join('、'); }
  else if (!pick.length) { state = 'idle'; msg = ''; }
  return { ok: ok, state: state, msg: msg, ans: ans, picked: pick, missed: missed, wrong: wrong };
}
function gLiveStat(batch, uiGen) {
  let total = 0, done = 0, right = 0;
  (batch.items || []).forEach(function (s) {
    const q = gqById(s.id);
    if (!q || (q.type !== 'single' && q.type !== 'multi')) return;
    total++;
    const pick = uiGen.pick[q.id] || [];
    const submitted = q.type === 'single' ? !!uiGen.revealed[q.id] : !!uiGen.checked[q.id];
    if (submitted && pick.length) { done++; if (gcorrect(q, s, pick)) right++; }
  });
  return { total: total, done: done, right: right };
}
function gpool(uiGen) {
  const f = uiGen;
  return D.GEN_POOL.filter(function (q) {
    if (f.type !== 'ALL' && q.type !== f.type) return false;
    if (f.topic !== 'ALL' && q.topic !== +f.topic) return false;
    if (f.tag !== 'ALL' && q.tag !== f.tag) return false;
    if (f.level !== 'ALL' && q.level !== +f.level) return false;
    if (f.kw && !((q.stem || '') + ' ' + (q.tag || '') + ' ' + (q.explain || '') + ' ' + (q.material || '')).includes(f.kw)) return false;
    return true;
  });
}
function filterChips(uiGen) {
  const t = D.GEN_TYPE[uiGen.type] || '全部题型';
  const tp = uiGen.topic === 'ALL' ? '全部专题' : (D.TOPIC_LABEL[uiGen.topic] || uiGen.topic);
  return '题型：' + t + ' · 范围：' + tp
    + (uiGen.tag !== 'ALL' ? ' · 知识点：' + uiGen.tag : '')
    + (uiGen.kw ? ' · 关键词：' + uiGen.kw : '');
}
function generateBatch(S, uiGen) {
  gensure(S);
  const pool = gpool(uiGen);
  if (!pool.length) return null;
  const used = new Set(S.gen.usedIds || []);
  const fresh = C.shuffle(pool.filter(function (q) { return !used.has(q.id); }));
  const old = C.shuffle(pool.filter(function (q) { return used.has(q.id); }));
  let chosen = fresh.concat(old).slice(0, Math.min(uiGen.count, pool.length));
  if (chosen.length < uiGen.count) {
    const extra = C.shuffle(pool.filter(function (q) { return chosen.indexOf(q) < 0; }));
    while (chosen.length < uiGen.count && extra.length) chosen.push(extra.shift());
  }
  const items = gSortQuestions(chosen, uiGen).map(function (q) { return gMakeSnap(q, uiGen); });
  S.gen.counter = (S.gen.counter || 0) + 1;
  const batch = {
    no: S.gen.counter, ts: Date.now(),
    filter: {
      type: uiGen.type, topic: uiGen.topic, tag: uiGen.tag, kw: uiGen.kw, level: uiGen.level,
      count: uiGen.count, entry: uiGen.entry, optShuffle: uiGen.optShuffle, groupShuffle: uiGen.groupShuffle
    },
    items: items
  };
  S.gen.batches.push(batch);
  if (S.gen.batches.length > 20) S.gen.batches = S.gen.batches.slice(-20);
  S.gen.usedIds = (S.gen.usedIds || []).concat(chosen.map(function (q) { return q.id; })).slice(-140);
  uiGen.batchNo = batch.no;
  uiGen.pick = {}; uiGen.text = {}; uiGen.submitted = false; uiGen.revealed = {}; uiGen.checked = {}; uiGen.fold = {}; uiGen.grade = null;
  return batch;
}
function gExportText(S, uiGen, withAns) {
  const b = gcurrentBatch(S, uiGen);
  if (!b) return '';
  const lines = ['《习近平新时代中国特色社会主义思想概论》类似题训练 · 第 ' + b.no + ' 批', '筛选：' + filterChips(uiGen), ''];
  gOrderedItems(b).forEach(function (s, i) {
    const q = gqById(s.id);
    if (!q) return;
    lines.push((i + 1) + '. [' + D.GEN_TYPE[q.type] + '｜' + q.tag + '｜难度' + q.level + '] ' + q.stem);
    if (q.material) lines.push('   ' + q.material);
    if (s.options) s.options.forEach(function (o, j) { lines.push('   ' + C.letterOf(j) + '. ' + o); });
    else lines.push('   作答要求：' + D.GEN_REQ[q.type]);
    if (withAns) {
      lines.push('   参考答案：' + ganswerText(q, s));
      if (!s.options && q.answerText) q.answerText.forEach(function (a, k) { lines.push('     ' + (k + 1) + ') ' + a); });
      lines.push('   解析：' + q.explain);
      lines.push('   依据：' + q.src);
    }
    lines.push('');
  });
  return lines.join('\n');
}
function gRenderCard(S, uiGen, q, snap, no) {
  const f = uiGen;
  const isObj = q.type === 'single' || q.type === 'multi';
  const isMulti = q.type === 'multi';
  const opts = snap.options || q.options || [];
  const picked = f.pick[q.id] || [];
  const isPractice = f.mode === 'practice';
  const graded = isPractice && isObj && (isMulti ? !!f.checked[q.id] : picked.length > 0 && !!f.revealed[q.id]);
  const showAns = f.mode === 'recite' ? !f.fold[q.id] : (graded ? !f.fold[q.id] : !!f.revealed[q.id]);
  const judge = graded ? gJudge(q, snap, picked) : null;
  const cardOpts = opts.map(function (o, i) {
    const ch = C.letterOf(i);
    let cls = 'rv-gq-opt';
    if (picked.indexOf(ch) >= 0) cls += ' sel';
    if (judge) {
      if (judge.ans.indexOf(ch) >= 0) cls += picked.indexOf(ch) >= 0 ? ' right' : ' miss';
      else if (picked.indexOf(ch) >= 0) cls += ' wrong';
    }
    return { ch: ch, text: o, cls: cls };
  });
  let answerBlock = null;
  if (showAns) {
    const ref = gfindRef(q);
    answerBlock = {
      ansLine: isObj ? ((snap.answer || q.answer) + '　' + ganswerText(q, snap)) : '',
      points: isObj ? [] : (q.answerText || []),
      explain: q.explain || '',
      src: q.src || '',
      levelText: ['', '基础·识记', '进阶·辨析', '冲刺·综合'][q.level] || '',
      ref: ref ? {
        id: ref.id, typeText: D.GEN_TYPE[ref.type] || ref.type, stem: ref.stem,
        options: ref.options ? ref.options.map(function (o, i) { return C.letterOf(i) + '. ' + o; }).join('　') : '',
        answer: ref.answer || (ref.answerText || []).slice(0, 2).join(' / '),
        source: ref.source || '', warn: ref.warn || ''
      } : null
    };
  }
  return {
    id: q.id, no: no, typeText: D.GEN_TYPE[q.type], isObj: isObj,
    objTag: isObj ? '客观·选择题' : '主观·无选项', tag: q.tag,
    level: q.level, material: q.material || '', stem: q.stem,
    isPractice: isPractice, isMulti: isMulti, graded: graded, judge: judge,
    showAns: showAns, req: D.GEN_REQ[q.type] || '', text: f.text[q.id] || '',
    options: cardOpts, mem: !!S.gen.memorized[q.id], answerBlock: answerBlock
  };
}

module.exports = {
  defaultUiGen, gensure, gcurrentBatch, gqById, gfindRef, gOrderedItems, gSortQuestions,
  gMakeSnap, gReshuffleOptions, ganswerText, gcorrect, gJudge, gLiveStat, gpool, filterChips,
  generateBatch, gExportText, gRenderCard
};
