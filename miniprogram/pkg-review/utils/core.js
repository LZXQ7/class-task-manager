/**
 * 自习室核心算法真源（纯函数，零 DOM / 零页面耦合）。
 * 完整复刻《习概期末复习助手.html》的 SRS、掌握度、客观判分、主观采分点、
 * Cloze 遮词与统一双题库适配；storage 仅在本模块边界读写，便于门禁真跑与变异自证。
 */
const D = require('../data/index');

const STORE_KEY = 'xigai_review_v1';
const INTERVALS = [1, 3, 7, 16, 35];

function defaultState() {
  return {
    theme: 'light', cardKnown: {}, seen: {}, qStats: {}, wrong: {}, counter: 0,
    stars: {},
    blitz: { bestCombo: 0, total: 0, right: 0 },
    gen: { batches: [], usedIds: [], memorized: {}, answers: {}, counter: 0 }
  };
}
function normState(o) {
  const s = Object.assign(defaultState(), o || {});
  s.gen = Object.assign(defaultState().gen, (o && o.gen) || {});
  s.blitz = Object.assign(defaultState().blitz, (o && o.blitz) || {});
  // 2026-12-28 方案3：向后兼容扩展可选 stars（旧 xigai_review_v1 无此键时补空对象，结构不破坏）
  s.stars = Object.assign({}, (o && o.stars) || {});
  return s;
}
function loadState(storage) {
  try {
    const raw = storage ? storage.getStorageSync(STORE_KEY) : '';
    if (raw) return normState(typeof raw === 'string' ? JSON.parse(raw) : raw);
  } catch (e) {
    console.error('[自习室] 读取本地学习进度失败，已回落初始状态', e && e.message ? e.message : e);
  }
  return defaultState();
}
function saveState(S, storage) {
  try { if (storage && storage.setStorageSync) storage.setStorageSync(STORE_KEY, JSON.stringify(S)); }
  catch (e) { console.error('[自习室] 保存本地学习进度失败', e && e.message ? e.message : e); }
  return S;
}
function todayStr(nowMs) {
  const d = new Date(nowMs == null ? Date.now() : nowMs);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function addDays(n, nowMs) { return (nowMs == null ? Date.now() : nowMs) + n * 86400000; }
function examMs() { return new Date(D.META.examDate + 'T09:00:00+08:00').getTime(); }
function daysToExam(nowMs) { return Math.ceil((examMs() - (nowMs == null ? Date.now() : nowMs)) / 86400000); }
function isDue(st, nowMs) {
  if (!st || !st.nextAt) return true;
  return st.nextAt <= (nowMs == null ? Date.now() : nowMs);
}
function getAdaptiveIntervals(nowMs) {
  const d = daysToExam(nowMs);
  if (d <= 3 && d > 0) return { label: '考前极速冲刺（0.15→0.35→0.7→1→1.5天）', arr: [0.15, 0.35, 0.7, 1, 1.5] };
  if (d <= 14 && d > 0) return { label: '考前压缩调度（0.5→1→2→4→6天）', arr: [0.5, 1, 2, 4, 6] };
  return { label: '常规间隔调度（1→3→7→16→35天）', arr: INTERVALS.slice() };
}
function computeNextReview(streak, nowMs) {
  const now = nowMs == null ? Date.now() : nowMs;
  const cfg = getAdaptiveIntervals(now);
  const idx = Math.min(cfg.arr.length - 1, Math.max(0, (streak || 1) - 1));
  let nextAt = addDays(cfg.arr[idx], now);
  const capMs = examMs() - 12 * 3600000;
  if (now < capMs && nextAt > capMs) nextAt = capMs;
  return { interval: cfg.arr[idx], nextAt: nextAt };
}
function chName(id) { const c = D.CH_MAP[id]; return c ? (c.num + ' ' + c.title) : id; }
function chShort(id) { const c = D.CH_MAP[id]; return c ? (c.num + ' ' + c.short) : id; }
function srcList(s) {
  return String(s || '').split(/[；;]/).map(function (x) { return x.trim(); }).filter(Boolean).map(function (id) {
    return { id: id, full: D.META.sourceShort[id] || '' };
  });
}
function letterOf(i) { return String.fromCharCode(65 + i); }
function shuffle(a, rnd) {
  const r = rnd || Math.random;
  const b = a.slice();
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    const t = b[i]; b[i] = b[j]; b[j] = t;
  }
  return b;
}
function normalizeGenQ(g) {
  if (!g) return null;
  const isObj = g.type === 'single' || g.type === 'multi';
  const ansIdx = isObj ? String(g.answer || '').split('').map(function (ch) { return ch.charCodeAt(0) - 65; }).filter(function (i) { return i >= 0; }) : [];
  const tMap = { single: 'single', multi: 'multi', essay: 'essay', material: 'case', composition: 'essay' };
  return {
    id: g.id, ch: g.ch || 'D0', type: tMap[g.type] || g.type, origType: g.type, level: g.level || 2,
    q: (g.material ? g.material + '\n' : '') + g.stem,
    options: g.options || [], answer: ansIdx, answerText: g.answerText || [],
    explain: g.explain || '', src: g.src || '', fromGen: true, tag: g.tag || ''
  };
}
function allActivePool() {
  return D.QUESTIONS.filter(function (q) { return D.isActiveType(q.type); })
    .concat(D.GEN_QUESTIONS.filter(function (g) { return D.isActiveType(g.type); }).map(normalizeGenQ));
}
function findAnyQuestion(id) {
  const q1 = D.QUESTIONS.find(function (x) { return x.id === id && D.isActiveType(x.type); });
  if (q1) return q1;
  const g1 = D.GEN_QUESTIONS.find(function (x) { return x.id === id && D.isActiveType(x.type); });
  return g1 ? normalizeGenQ(g1) : null;
}
function recordOutcome(S, qId, ok, opts, nowMs) {
  const o = opts || {};
  const now = nowMs == null ? Date.now() : nowMs;
  const st = S.qStats[qId] || { attempts: 0, correct: 0, wrong: 0, streak: 0, interval: 0, nextAt: 0 };
  st.attempts++;
  if (ok) {
    st.correct++; st.streak = (st.streak || 0) + 1; st.wrong = 0; st.shaky = false;
    const nxt = computeNextReview(st.streak, now);
    st.interval = nxt.interval; st.nextAt = nxt.nextAt;
    delete S.wrong[qId];
  } else {
    st.wrong = (st.wrong || 0) + 1; st.streak = 0; st.interval = 0; st.nextAt = addDays(0.02, now); st.shaky = false;
    S.wrong[qId] = S.wrong[qId] || { addedAt: now, reasons: ['', '', ''], reviews: 0, fromGen: !!o.fromGen };
    S.wrong[qId].reviews++;
  }
  S.qStats[qId] = st; S.counter++;
  return st;
}
function markShaky(S, qId, nowMs) {
  const st = S.qStats[qId];
  if (!st) return false;
  st.shaky = true; st.streak = 1; st.interval = 0.25; st.nextAt = addDays(0.25, nowMs);
  return true;
}
function conceptMastery(S, chId) {
  const cs = D.CONCEPTS.filter(function (c) { return c.ch === chId; });
  if (!cs.length) return null;
  const known = cs.filter(function (c) { return S.cardKnown[c.id] === true; }).length;
  return { known: known, total: cs.length, pct: Math.round(known / cs.length * 100) };
}
function questionMastery(S, chId) {
  const qs = allActivePool().filter(function (q) { return q.ch === chId; });
  if (!qs.length) return null;
  const done = qs.filter(function (q) { return S.qStats[q.id] && S.qStats[q.id].attempts > 0; });
  const right = done.filter(function (q) {
    const st = S.qStats[q.id];
    return st.correct > 0 && st.wrong === 0 && !st.shaky;
  });
  return { done: done.length, total: qs.length, pct: done.length ? Math.round(right.length / qs.length * 100) : 0 };
}
/* 向后兼容：旧 xigai_review_v1 存储里可能残留已退出的主观题 ID，读数一律过滤、绝不物理删数据 */
function isActiveQuestionId(id) { return !!findAnyQuestion(id); }
function activeStatIds(S, map) {
  return Object.keys((S && map) || {}).filter(isActiveQuestionId);
}
function overallMastery(S) {
  const pool = allActivePool();
  const cDone = D.CONCEPTS.filter(function (c) { return S.cardKnown[c.id] === true; }).length;
  const qDone = activeStatIds(S, S.qStats).filter(function (id) { return S.qStats[id].attempts > 0; }).length;
  const qRight = activeStatIds(S, S.qStats).filter(function (id) {
    const st = S.qStats[id];
    return st.correct > 0 && st.wrong === 0 && !st.shaky;
  }).length;
  const cPart = D.CONCEPTS.length ? cDone / D.CONCEPTS.length : 0;
  const qPart = pool.length ? (qRight / pool.length * 0.65 + qRight / Math.max(1, qDone) * 0.35) : 0;
  return Math.round((cPart * 0.45 + qPart * 0.55) * 100);
}
function dueCount(S, nowMs) {
  return activeStatIds(S, S.qStats).filter(function (id) { return isDue(S.qStats[id], nowMs) && S.qStats[id].attempts > 0; }).length;
}
function shakyCount(S) {
  return activeStatIds(S, S.qStats).filter(function (id) { return S.qStats[id].shaky; }).length;
}
function wrongCount(S) { return activeStatIds(S, S.wrong).length; }

/* Cloze 主动提取遮词引擎：返回 [{text, cloze}] 段落数组，供小程序 WXML 渲染（无 innerHTML） */
const CHATTY_RE = /[，。！？、]|记住|考试|及格|老师|同学|一定|不要|不能|必须背|可能/;
const KW_RE = /(1919|1949|1956|1978|1988|1992|1997|1999|2012|2013|2019|2020|2021|2027|2030|2035|2060|本世纪中叶|中国具体实际|中华优秀传统文化|马克思主义基本原理|十个明确|十四个坚持|十三个方面成就|六个必须坚持|两个结合|两个确立|两个维护|四个意识|四个自信|五位一体|四个全面|三个第一|两个毫不动摇|三个没有变|三去一降一补|五个中国特色|五大要素|五大统筹|国家富强|民族振兴|人民幸福|美好生活需要|不平衡不充分|社会主义初级阶段|最大发展中国家|公有制为主体|多种所有制|按劳分配|社会主义市场经济体制|人口规模巨大|全体人民共同富裕|物质文明和精神文明相协调|人与自然和谐共生|走和平发展道路|全过程人民民主|人民当家作主|依法治国|以德治国|人民民主专政|人民代表大会制度|高质量发展|新发展理念|新发展格局|科技自立自强|新型举国体制|第一生产力|第一资源|第一动力|思政引领力|文化自信|为人民服务|为社会主义服务|百花齐放|百家争鸣|尽力而为|量力而行|绿水青山就是金山银山|山水林田湖草沙|碳达峰|碳中和|人民安全|政治安全|经济安全|听党指挥|能打胜仗|作风优良|爱国者治港|爱国者治澳|和平统一|一国两制|人类命运共同体|和平共处五项原则|共商共建共享|全面从严治党|政治建设|思想建设|组织建设|作风建设|制度建设|自我革命|人民监督政府|不敢腐|不能腐|不想腐|江山就是人民|人民就是江山|一切为了群众|一切依靠群众|从群众中来|到群众中去|坚定理想信念|提高理论水平|增强实践能力|根本保证|首要任务|本质特征|最大优势|根本立场|根本动力|关键一招|生命线|根本工作路线|头等大事|根本性建设|基础性建设)/g;
const OPEN = '\u0001', CLOSE = '\u0002';
function clozeSegments(rawText, enabled) {
  const text = String(rawText == null ? '' : rawText);
  if (!enabled) return [{ text: text, cloze: false }];
  let out = text;
  out = out.replace(/“([^”]{2,14})”/g, function (full, m) {
    if (CHATTY_RE.test(m)) return full;
    return '“' + OPEN + m + CLOSE + '”';
  });
  out = out.replace(/(\u0001[^\u0002]*\u0002)|([^\u0001]+)/g, function (m, tag, txt) {
    return tag ? tag : txt.replace(KW_RE, function (k) { return OPEN + k + CLOSE; });
  });
  if (out.indexOf(OPEN) < 0) out = out.replace(/：([^，。；：（\(]{2,12})/g, function (_, m) { return '：' + OPEN + m + CLOSE; });
  if (out.indexOf(OPEN) < 0) out = out.replace(/([^，。；：、／→\(\)（）]{2,10})(?=[、／→])/g, function (m) { return OPEN + m + CLOSE; });
  if (out.indexOf(OPEN) < 0) out = out.replace(/(确立|是|包括)([^，。；]{2,12})/g, function (_, p, m) { return p + OPEN + m + CLOSE; });
  const segs = [];
  let buf = '', i = 0;
  while (i < out.length) {
    if (out[i] === OPEN) {
      if (buf) { segs.push({ text: buf, cloze: false }); buf = ''; }
      const end = out.indexOf(CLOSE, i + 1);
      if (end < 0) { buf += out.slice(i + 1); break; }
      segs.push({ text: out.slice(i + 1, end), cloze: true });
      i = end + 1;
    } else { buf += out[i]; i++; }
  }
  if (buf) segs.push({ text: buf, cloze: false });
  return segs;
}

/* 主观题采分点关键词自动检测 */
const STOP = new Set(['坚持', '推进', '加强', '完善', '实现', '发展', '建设', '中国', '我国', '社会', '国家', '工作', '问题', '体系', '制度', '能力', '方面', '关系', '要求', '重要', '基本', '全面', '主义', '时代', '人民', '就是', '不是', '必须', '应该', '通过', '结合', '材料', '体现', '说明', '指出', '以下', '可以', '主要']);
const ROOT_RE = /(科技自立自强|卡脖子|新型举国体制|教育科技人才|第一生产力|第一资源|第一动力|绿水青山|金山银山|人与自然和谐共生|山水林田湖草沙|碳达峰|碳中和|绿色生产方式|全面从严治党|政治建设|思想建设|作风建设|自我革命|历史周期率|人民监督政府|不敢腐|不能腐|不想腐|两个确立|两个维护|两个结合|中国式现代化|共同富裕|全过程人民民主|依法治国|文化自信|人类命运共同体|一带一路|共商共建共享|总体国家安全观|一国两制|爱国者治港|高质量发展|新发展理念|新发展格局|实体经济|供给侧结构性改革|群众路线|党的领导|以人民为中心)/g;
function extractKeywords(text) {
  const s = String(text || '');
  const kws = new Set();
  let m;
  const qRe = /“([^”]{2,12})”/g;
  while ((m = qRe.exec(s)) !== null) kws.add(m[1]);
  const nRe = /(20\d\d年?|19\d\d年?|[一二三四五六七八九十百]+[个大条点步项种][^，。；：、（）\s]{1,6})/g;
  while ((m = nRe.exec(s)) !== null) kws.add(m[1].replace(/[，。；：、（）]/g, ''));
  s.split(/[，。；：、（）\(\)\s\/—·]+/).forEach(function (seg) {
    const t = seg.trim();
    if (t.length >= 2 && t.length <= 8 && !STOP.has(t)) kws.add(t);
    else if (t.length > 8) {
      let sub;
      ROOT_RE.lastIndex = 0;
      while ((sub = ROOT_RE.exec(t)) !== null) kws.add(sub[1]);
    }
  });
  return Array.from(kws).slice(0, 14);
}
function analyzeRubric(userText, answerPoints) {
  const u = String(userText || '').replace(/\s+/g, '');
  const allKws = [], seen = new Set();
  const pointHits = (answerPoints || []).map(function (pt) {
    const pkws = extractKeywords(pt);
    let hit = 0;
    pkws.forEach(function (k) {
      if (!seen.has(k)) { seen.add(k); allKws.push(k); }
      if (u.indexOf(k) >= 0) hit++;
    });
    return { hit: hit, total: pkws.length, matched: pkws.length ? hit > 0 : false };
  });
  const hitKeywords = allKws.filter(function (k) { return u.indexOf(k) >= 0; });
  const missKeywords = allKws.filter(function (k) { return u.indexOf(k) < 0; });
  const hitRate = allKws.length ? Math.round(hitKeywords.length / allKws.length * 100) : 0;
  return {
    hitKeywords: hitKeywords, missKeywords: missKeywords,
    hitKeywordsText: hitKeywords.join('、'), missKeywordsText: missKeywords.join('、'),
    hitRate: hitRate, pointHits: pointHits, totalKws: allKws.length
  };
}

/* 练习场客观题判分：答案索引数组 vs 选择索引数组（严格相等且非空） */
function gradeObjective(q, selection) {
  const a = q.answer.slice().sort().join(',');
  const b = (selection || []).slice().sort().join(',');
  return a === b && b !== '';
}

module.exports = {
  D, STORE_KEY, INTERVALS, defaultState, normState, loadState, saveState, todayStr,
  addDays, examMs, daysToExam, isDue, getAdaptiveIntervals, computeNextReview,
  chName, chShort, srcList, letterOf, shuffle, normalizeGenQ, allActivePool, findAnyQuestion,
  isActiveQuestionId, activeStatIds,
  recordOutcome, markShaky, conceptMastery, questionMastery, overallMastery,
  dueCount, shakyCount, wrongCount, clozeSegments, extractKeywords, analyzeRubric, gradeObjective
};
