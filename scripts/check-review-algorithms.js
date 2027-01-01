#!/usr/bin/env node
/**
 * 门禁：自习室（pkg-review）核心算法与数据完整性定向真跑 + 内存变异自证（2026-12-27 · card#1217）
 * ==============================================================================
 * 真源码加载 data/index.js 与 utils/{core,gen,quiz,blitz,mock,extras,views}.js，
 * 校验 12 板块 / 全量题库 / 考前自适应 SRS / 客观判分与主观采分点 / 模拟组卷 /
 * 类似题生成 / 入口跳转 / 4 项每日巡检缺陷 Page 交互回放，并跑 70 组内存变异自证（改坏必红，M2）。
 * 用法：node scripts/check-review-algorithms.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const PKG = path.join(ROOT, 'miniprogram', 'pkg-review');

function loadRel(rel, overrides, seen, cache) {
  overrides = overrides || {};
  seen = seen || {};
  const key = rel + '|' + Object.keys(overrides).map(function (k) { return k + ':' + overrides[k]; }).join(',');
  if (cache[key]) return cache[key].exports;
  if (seen[rel]) throw new Error('循环依赖: ' + rel);
  seen[rel] = true;
  const abs = path.join(PKG, rel);
  const src = Object.prototype.hasOwnProperty.call(overrides, rel)
    ? overrides[rel] : fs.readFileSync(abs, 'utf8');
  const mod = { exports: {} };
  const localRequire = (spec) => {
    const joined = path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec));
    const target = joined.endsWith('.js') ? joined : joined + '.js';
    if (Object.prototype.hasOwnProperty.call(overrides, target) || fs.existsSync(path.join(PKG, target))) {
      return loadRel(target, overrides, Object.assign({}, seen), cache);
    }
    return require(spec);
  };
  new Function('require', 'module', 'exports', src)(localRequire, mod, mod.exports);
  seen[rel] = false;
  cache[key] = mod;
  return mod.exports;
}

function audit(overrides) {
  overrides = overrides || {};
  const bad = [];
  const cache = {};
  const chk = (cond, name) => { if (!cond) bad.push(name); };
  let D, C, G, Q, B, M, E, V, ST;
  try {
    D = loadRel('data/index.js', overrides, {}, cache);
    C = loadRel('utils/core.js', overrides, {}, cache);
    G = loadRel('utils/gen.js', overrides, {}, cache);
    Q = loadRel('utils/quiz.js', overrides, {}, cache);
    B = loadRel('utils/blitz.js', overrides, {}, cache);
    M = loadRel('utils/mock.js', overrides, {}, cache);
    E = loadRel('utils/extras.js', overrides, {}, cache);
    V = loadRel('utils/views.js', overrides, {}, cache);
    ST = loadRel('utils/stars.js', overrides, {}, cache);
  } catch (err) {
    return { bad: ['加载模块失败: ' + err.message], detail: {} };
  }

  // ① 全量数据完整性
  const counts = {
    CHAPTERS: [D.CHAPTERS.length, 18], CONCEPTS: [D.CONCEPTS.length, 62], CLAIMS: [D.CLAIMS.length, 27],
    CONFUSES: [D.CONFUSES.length, 22], TIMELINE: [D.TIMELINE.length, 16], COMPARE: [D.COMPARE.length, 11],
    FLOW: [D.FLOW.length, 5], TEMPLATES: [D.TEMPLATES.length, 5], ARCHIVES: [D.ARCHIVES.length, 25],
    UNVERIFIED: [D.UNVERIFIED.length, 8], QUESTIONS: [D.QUESTIONS.length, 92],
    RAW_QUESTIONS: [D.RAW_QUESTIONS.length, 103],
    REF_QUESTIONS: [D.REF_QUESTIONS.length, 419], GEN_QUESTIONS: [D.GEN_QUESTIONS.length, 196],
    NAV: [D.NAV.length, 12], GEN_POOL: [D.GEN_POOL.length, 108]
  };
  Object.keys(counts).forEach((k) => chk(counts[k][0] === counts[k][1], '数据规模 ' + k + '=' + counts[k][0] + '（应为 ' + counts[k][1] + '）'));
  chk(D.META.examDate === '2027-01-05', '考试日期真源 2027-01-05');
  chk(D.META.examTypes.length === 5, '五类考试题型口径（背诵资料保留）');
  chk(D.ACTIVE_TYPES.join(',') === 'single,multi', '答题练习活跃题型单一真源仅单选/多选');
  chk(D.ACTIVE_GEN_TYPES.join(',') === 'single,multi' && D.GEN_ORDER.join(',') === 'single,multi', '类似题大类顺序收敛为单选→多选');
  chk(Object.keys(D.TYPE_LABEL).join(',') === 'single,multi' && Object.keys(D.GEN_TYPE).join(',') === 'single,multi'
    && Object.keys(D.GEN_REQ).join(',') === 'single,multi', '题型标签/要求仅单选/多选（无写作/材料分析/论述）');
  chk(C.allActivePool().length === 200, '双题库活跃池 92+108=200');
  chk(C.allActivePool().every((q) => D.ACTIVE_TYPES.indexOf(q.type) >= 0), '活跃池零主观题漏入');
  chk(D.QUESTIONS.every((q) => q.id && q.ch && q.q && q.type && D.ACTIVE_TYPES.indexOf(q.type) >= 0), '练习活跃题字段齐全且纯选择题');
  chk(D.GEN_QUESTIONS.every((q) => q.id && q.ch && q.stem && q.type && ((q.type === 'single' || q.type === 'multi') ? q.options : q.answerText)), '原始生成题字段齐全（主观题仅留作溯源、不入活跃池）');

  // ② 考前自适应 SRS（注入 nowMs 保证确定性）
  const now = new Date('2026-12-27T09:00:00+08:00').getTime();
  chk(C.getAdaptiveIntervals(now).arr.join(',') === '0.5,1,2,4,6', '距考 9 天压缩调度 0.5→1→2→4→6');
  chk(C.getAdaptiveIntervals(new Date('2027-01-03T09:00:00+08:00').getTime()).arr.join(',') === '0.15,0.35,0.7,1,1.5', '距考 2 天极速冲刺');
  chk(C.getAdaptiveIntervals(new Date('2026-12-01T09:00:00+08:00').getTime()).arr.join(',') === '1,3,7,16,35', '常规间隔 1→3→7→16→35');
  const nxt = C.computeNextReview(1, now);
  chk(nxt.interval === 0.5 && nxt.nextAt > now, 'computeNextReview 首轮 0.5 天');
  chk(nxt.nextAt <= C.examMs() - 12 * 3600000, '下次复习不超过考前 12 小时 cap');
  const S = C.defaultState();
  C.recordOutcome(S, 'q001', true, {}, now);
  chk(S.qStats.q001.attempts === 1 && S.qStats.q001.streak === 1 && !S.wrong.q001, '答对入 qStats 并清错题');
  C.recordOutcome(S, 'q001', false, {}, now);
  chk(S.qStats.q001.streak === 0 && !!S.wrong.q001 && S.wrong.q001.reviews === 1, '答错重置连击并收错题本');
  C.markShaky(S, 'q001', now);
  chk(S.qStats.q001.shaky === true && S.qStats.q001.interval === 0.25, '靠猜标记 0.25 天回访');
  chk(C.overallMastery(S) >= 0 && C.overallMastery(S) <= 100, '综合掌握度在 0..100');

  // ③ 客观判分 + 主观采分点 + Cloze 遮词
  const q1 = D.QUESTIONS[0];
  chk(C.gradeObjective(q1, q1.answer.slice()) === true, '客观题全对判真');
  chk(C.gradeObjective(q1, []) === false && C.gradeObjective({ answer: [] }, []) === false, '客观题空选/空答案判假（不得因空选误判对）');
  chk(C.gradeObjective(q1, q1.answer.slice(0, 1)) === (q1.answer.length === 1), '少选判假（多选）');
  const rubric = C.analyzeRubric('科技自立自强，卡脖子，2030 年前', ['科技自立自强是关键，突破卡脖子，2030 年前碳达峰']);
  chk(rubric.hitRate > 0 && rubric.hitRate <= 100 && rubric.hitKeywords.length > 0
    && rubric.hitRate === Math.round(rubric.hitKeywords.length / rubric.totalKws * 100), '主观采分点关键词命中率与命中数严格同源');
  const segs = C.clozeSegments('坚持“两个结合”，2030 年前碳达峰', true);
  chk(segs.some((s) => s.cloze && s.text === '两个结合') && !segs.some((s) => s.cloze && s.text === '2030 年前'), 'Cloze 遮词仅遮核心得分词');

  // ④ 练习场组卷
  const pool = Q.startSessionPool(S, 'chapter', 'D0', 'ALL', 'ALL', now);
  chk(pool && pool.ids.length > 0 && pool.ids.every((id) => C.findAnyQuestion(id)), '练习场章节组卷池有效');
  chk(!Q.startSessionPool(C.defaultState(), 'wrong', 'ALL', 'ALL', 'ALL', now), '无错题时错题模式返回空（不崩）');

  // ⑤ 类似题生成 + 选项打乱同步
  const Sg = C.defaultState(), ug = G.defaultUiGen();
  const batch = G.generateBatch(Sg, ug);
  chk(batch && batch.items.length === 10 && Sg.gen.counter === 1, '生成首批 10 题');
  const ordered = G.gOrderedItems(batch).map((s) => G.gqById(s.id).type);
  chk(ordered.join(',') === ordered.slice().sort((a, b) => D.GEN_ORDER.indexOf(a) - D.GEN_ORDER.indexOf(b)).join(','), '批次按卷面大类排序');
  const snap = G.gMakeSnap(D.GEN_QUESTIONS.find((q) => q.type === 'single' && q.options.length === 4), { optShuffle: true });
  const orig = D.GEN_QUESTIONS.find((q) => q.id === snap.id);
  chk(snap.options.length === orig.options.length && snap.answer.length === orig.answer.length
    && snap.options[snap.answer.charCodeAt(0) - 65] === orig.options[orig.answer.charCodeAt(0) - 65],
  '选项打乱后答案字母与文本严格同步');
  let shuffledOnce = false;
  for (let k = 0; k < 16; k++) {
    const sn2 = G.gMakeSnap(orig, { optShuffle: true });
    if (sn2.options.join('|') !== orig.options.join('|')) { shuffledOnce = true; break; }
  }
  chk(shuffledOnce, '选项打乱真实生效（非恒定原序）');
  const judge = G.gJudge(orig, snap, snap.answer.split(''));
  chk(judge.ok === true && judge.state === 'ok', '客观题即时判分正确');
  chk(G.gExportText(Sg, ug, true).indexOf('参考答案') >= 0, '导出含解析版文本完整');

  // ⑥ 闪电战 + 全真模拟考组卷与判分
  const bl = B.startBlitz(10);
  chk(bl.list.length === 10 && bl.leftMs === 15000, '闪电战 10 题 + 15 秒限时');
  const ub = { active: true, list: bl.list, idx: 0, combo: 0, maxCombo: 0, right: 0, times: [], picked: null, startAt: now - 3000 };
  const Sbl = C.defaultState();
  const bp = B.pickBlitz(Sbl, ub, bl.list[0].ch, now);
  chk(bp.ok === true && Sbl.blitz.bestCombo === 1, '闪电战定位命中与连击记账');
  const Sm = C.defaultState(), um = M.startMockItems(Sm);
  chk(um.length === 20 && um.slice(0, 12).every((s) => G.gqById(s.id).type === 'single')
    && um.slice(12).every((s) => G.gqById(s.id).type === 'multi'), '模拟卷 12+8=20 题纯选择题按卷面顺序');
  const uiMock = { items: um, pick: {}, text: {}, submitted: false, report: null };
  const rep = M.gradeMockExam(Sm, uiMock);
  chk(rep.sTot === 12 && rep.mTot === 8 && rep.wrongIds.length === 20 && Object.keys(rep.subjRubrics).length === 0,
    '空卷交卷判分与失分章节统计（零主观题采分项）');
  chk(M.fmtClock(5400) === '90:00', '90 分钟倒计时格式');

  // ⑦ 全局秒搜 + 急救小抄 + 12 视图渲染数据
  chk(E.searchAll('2060').some((h) => h.kind === '概念卡'), '全局秒搜命中概念卡');
  chk(E.searchAll('两个结合').length > 0, '全局秒搜命中关键词');
  chk(E.buildCheatSheet(S, now).indexOf('主观题三大方向') >= 0, '考前急救小抄含三大方向');
  const uiStub = {
    view: 'home', visualTab: 'timeline', cardCh: 'ALL', cardLevel: 'ALL', cardKnown: 'ALL', cardKw: '',
    detailCh: null, tplOpen: null, cloze: false, clozeOpen: {}, openCards: {},
    quizMode: 'random', quizCh: 'ALL', quizType: 'ALL', quizLevel: 'ALL', scaffold: 1,
    qIndex: 0, qList: [], submitted: false, grading: false, selection: [], shortPoints: [],
    shortInput: '', rubricResult: null, sessionRight: 0, sessionTotal: 0
  };
  D.NAV.forEach((n) => chk(!!V.buildView(n.id, S, uiStub, ug, ub, uiMock, now), '视图构建 ' + n.id));

  // ⑧ 入口跳转与分包声明（读真实文件，不走内存覆盖）
  const ciJs = fs.readFileSync(path.join(ROOT, 'miniprogram/pages/classinfo/index.js'), 'utf8');
  const ciWxml = fs.readFileSync(path.join(ROOT, 'miniprogram/pages/classinfo/index.wxml'), 'utf8');
  const mineJs = fs.readFileSync(path.join(ROOT, 'miniprogram/pages/mine/index.js'), 'utf8');
  const mineWxml = fs.readFileSync(path.join(ROOT, 'miniprogram/pages/mine/index.wxml'), 'utf8');
  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'miniprogram/app.json'), 'utf8'));
  const mpPaths = fs.readFileSync(path.join(__dirname, 'lib/mp-paths.js'), 'utf8');
  chk(!/data-key="review"/.test(ciWxml) && !/key === 'review'/.test(ciJs), '信息页已移除「自习室」入口与 review 跳转');
  chk(/wx:if="\{\{canReview\}\}"[^>]*bindtap="openReview"/.test(mineWxml)
    && /<text class="mn-row-text">自习室<\/text>/.test(mineWxml)
    && /openReview\(\) \{[\s\S]*?app\.canOpenReview\(\)[\s\S]*?\/pkg-review\/index/.test(mineJs),
  '「我的」页按 canReview 显隐「自习室」入口并跳 /pkg-review/index');
  chk((appJson.subpackages || []).some((s) => s.root === 'pkg-review' && s.pages.indexOf('index') >= 0), 'app.json 声明 pkg-review 分包');
  chk(!Object.values(appJson.preloadRule || {}).some((r) => (r.packages || []).indexOf('pkg-review') >= 0), 'pkg-review 不在 preloadRule');
  chk(/review:\s*'pkg-review'/.test(mpPaths), 'mp-paths.js 登记 review 页面');

  // ⑨ 真实 Page 交互回放（装载 index.js，注入 wx/theme/定时桩，验证 12 视图实态与交互链路）
  const NOW = new Date('2026-12-27T09:00:00+08:00').getTime();
  function FakeDate() { return arguments.length ? new Date.apply(null, arguments) : new Date(NOW); }
  FakeDate.now = () => NOW;
  const themeStub = { rootClass: () => 't-light', mount: () => {}, unmount: () => {} };
  const reqMap = {
    '../utils/theme': themeStub, './utils/core': C, './utils/gen': G, './utils/quiz': Q,
    './utils/blitz': B, './utils/mock': M, './utils/extras': E, './utils/views': V,
    './utils/stars': ST
  };
  const pageSrc = Object.prototype.hasOwnProperty.call(overrides, 'index.js')
    ? overrides['index.js'] : fs.readFileSync(path.join(PKG, 'index.js'), 'utf8');
  chk(/app\.canOpenReview && app\.canOpenReview\(\)/.test(pageSrc)
    && pageSrc.split('仅已授权账号可进入自习室').length - 1 === 2
    && /wx\.navigateBack\(\{ fail: \(\) => wx\.switchTab\(\{ url: '\/pages\/home\/index' \}\) \}\)/.test(pageSrc),
  'pkg-review onLoad 单一真源 canOpenReview 守卫 + 仅已授权账号提示（首帧与异步复核两处同源）+ navigateBack 失败回首页');
  let pageDef = null;
  const pageStore = {};
  const wxStub = {
    getStorageSync: (k) => (k in pageStore ? pageStore[k] : ''),
    setStorageSync: (k, v) => { pageStore[k] = v; },
    removeStorageSync: (k) => { delete pageStore[k]; },
    showToast: () => {}, showModal: () => {}, navigateBack: () => {}, setClipboardData: () => {}, switchTab: () => {}
  };
  new Function('require', 'Page', 'getApp', 'wx', 'Date', 'setInterval', 'clearInterval', 'console', pageSrc)(
    (spec) => reqMap[spec] || require(spec), (o) => { pageDef = o; },
    () => ({ globalData: { statusBarHeight: 20, realIsSuper: true, demo: false }, isSuper: () => true, isRealSuper: () => true, canOpenReview: () => true }),
    wxStub, FakeDate, () => 1, () => {}, console
  );
  chk(!!pageDef && typeof pageDef.onLoad === 'function' && typeof pageDef.onShow === 'function'
    && typeof pageDef.onPicker === 'function', 'Page 含 onLoad/onShow/onPicker 生命周期');
  const page = Object.assign({}, pageDef);
  page.data = Object.assign({}, pageDef.data);
  page.setData = function (patch) {
    Object.keys(patch).forEach((k) => {
      if (k.indexOf('.') < 0) this.data[k] = patch[k];
      else {
        const parts = k.split('.');
        let cur = this.data;
        for (let i = 0; i < parts.length - 1; i++) cur = cur && cur[parts[i]];
        if (cur) cur[parts[parts.length - 1]] = patch[k];
      }
    });
  };
  page.onLoad();
  const tap = (act, extra) => page.onTap({ currentTarget: { dataset: Object.assign({ act: act }, extra || {}) } });
  const pick = (opt, idx, act, extra) => page.onPicker({
    currentTarget: { dataset: Object.assign({ act: act || 'genField', opt: opt }, extra || {}) },
    detail: { value: String(idx) }
  });
  // 12 视图实态 + 传参分发（nowMs / uiBlitz / uiMock / uiGen 各归其位）
  D.NAV.forEach((n) => { page._switch(n.id); chk(!!page.data[n.id], 'Page 交互 12 视图实态 ' + n.id); });
  const Sfixed = page.S;
  Sfixed.qStats.q001 = { attempts: 1, correct: 1, wrong: 0, streak: 1, interval: 0.5, shaky: false, nextAt: NOW - 1000 };
  page._switch('home');
  chk(page.data.home.due >= 1 && /考前压缩/.test(page.data.home.srsLabel), 'buildView 传 nowMs：home.due 与 srsLabel 考前压缩生效');
  chk(page.data.home.threeDirections.every((d) => d.src.length > 0), '主观题三大方向依据来源 d.source 非空');
  page._switch('progress');
  chk(page.data.progress.due >= 1 && page.data.progress.questionTotal === C.allActivePool().length, 'progress 分母 questionTotal 与双库分子同源');
  Sfixed.qStats.q001.nextAt = NOW + 86400000 * 20;
  page._render();
  chk(page.data.progress.due === 0, 'buildView 传 nowMs：未到期题 due 归零（非恒 0 假象）');
  // blitz / mock 启动进 playing / exam
  page._switch('blitz');
  tap('bzStart', { count: '10' });
  chk(page.uiBlitz.active === true && page.data.blitz.phase === 'playing'
    && page.data.blitz.chapters.every((c) => c.cls.indexOf('rv-blitz-btn') === 0), 'blitz 启动进 playing + rv-blitz-btn 类名');
  page._switch('mock');
  tap('mockStart');
  chk(page.uiMock.active === true && page.data.mock.phase === 'exam'
    && page.data.mock.options.every((o) => o.cls.indexOf('rv-gq-opt') === 0)
    && page.data.mock.sheet.every((s) => s.cls.indexOf('rv-sheet-num') === 0), 'mock 启动进 exam + rv-gq-opt/rv-sheet-num 类名');
  // 16 处 picker 下标转真值（代表路径全覆盖）
  page._switch('cards');
  pick('cards.chOptions', 1, 'cardCh');
  chk(page.ui.cardCh === 'D0' && page.data.cards.count === 7, 'picker cardCh 下标 1 → D0（7 张，非下标字串归零）');
  page._switch('quiz');
  pick('quiz.setup.modeOptions', 1, 'quizField', { field: 'quizMode' });
  chk(page.ui.quizMode === 'chapter', 'picker quizMode 下标 1 → chapter');
  page._switch('gen');
  pick('gen.countOptions', 3, 'genField', { field: 'count' });
  chk(page.uiGen.count === 20, 'picker count 下标 3 → 20 题');
  pick('gen.optShuffleOptions', 0, 'genField', { field: 'optShuffle' });
  chk(page.uiGen.optShuffle === true, 'picker optShuffle 下标 0 → true（非反转）');
  pick('gen.groupShuffleOptions', 0, 'genField', { field: 'groupShuffle' });
  chk(page.uiGen.groupShuffle === true, 'picker groupShuffle 下标 0 → true（非反转）');
  tap('gen', { op: 'generate' });
  pick('gen.batches', 0, 'genField', { field: 'batchNo' });
  chk(page.uiGen.batchNo === page.data.gen.batches[0].no, 'picker batchNo 下标 → batches[idx].no 真值');
  chk(page.data.gen.cards.every((c) => !c.isObj || c.options.every((o) => o.cls.indexOf('rv-gq-opt') === 0)), 'gen 选项 rv-gq-opt 类名');
  // 重点论断默认非空 / 错题跳概念卡 / 摘抄本唯一 key
  page._switch('visual');
  tap('vtab', { id: 'claims' });
  chk(page.ui.claimsCh === 'ALL' && page.data.visual.body.items.length === D.CLAIMS.length, '重点论断默认 claimsCh=ALL 非空');
  tap('chCards', { id: 'D0' });
  chk(page.ui.view === 'cards' && page.ui.cardCh === 'D0', '错题「回看本章概念卡」跳 chCards 视图');
  page._switch('tpl');
  chk(page.data.tpl.claims.length === 16 && page.data.tpl.claims.every((c, i) => c.idx === i),
    '摘抄本 16 条唯一序号 idx（消灭重复 ch 作 key）');
  // 采分点文本字段单一真源 + 答题卡空选判错
  chk(typeof rubric.hitKeywordsText === 'string' && rubric.hitKeywordsText === rubric.hitKeywords.join('、')
    && rubric.missKeywordsText === rubric.missKeywords.join('、'), 'analyzeRubric 预拼 hit/missKeywordsText 单真源');
  // ⑩ 每日巡检 4 项缺陷真实 Page 交互回放（计时器生命周期 / 防重入 / 概念卡复位 / 展开全部解析）
  // 缺陷1：闪电战结算态回前台不起表 + 越界 pickBlitz 不崩不脏记账 + 切页/回前台按剩余续计
  page._switch('blitz');
  tap('bzStart', { count: '10' });
  const totalBefore = (page.S.blitz && page.S.blitz.total) || 0;
  page.uiBlitz.idx = page.uiBlitz.list.length;
  page.uiBlitz.picked = null;
  page.onHide();
  chk(page._blitzTimer === null, '闪电战 onHide 清计时器');
  page.onShow();
  chk(page._blitzTimer === null, '闪电战结算态回前台不重启计时器（防 TypeError 崩溃）');
  chk(B.pickBlitz(page.S, page.uiBlitz, '__TIMEOUT__', NOW) === null
    && (page.S.blitz && page.S.blitz.total || 0) === totalBefore, 'pickBlitz 越界返回 null 不脏写 S.blitz.total');
  page._switch('blitz');
  tap('bzStart', { count: '10' });
  page.uiBlitz.leftMs = 6200;
  page.onHide();
  page.onShow();
  chk(page._blitzTimer !== null && page.uiBlitz.leftMs === 6200
    && page.uiBlitz.startAt === NOW - (15000 - 6200), '闪电战回前台按剩余 leftMs 续计（不白嫖重置 15 秒）');
  page._switch('home');
  chk(page._blitzTimer === null, '切离 blitz 清计时器');
  page._switch('blitz');
  chk(page._blitzTimer !== null && page.uiBlitz.leftMs === 6200, '切回 blitz 恢复计时器且保留剩余时间');
  page._switch('mock');
  tap('mockStart');
  page.uiMock.leftSec = 1200;
  page._switch('home');
  chk(page._mockTimer === null, '切离 mock 清计时器');
  page._switch('mock');
  chk(page._mockTimer !== null && page.uiMock.leftSec === 1200, '切回 mock 恢复计时器且保留剩余秒数');
  page.onHide();
  page.onShow();
  chk(page._mockTimer !== null, 'mock 回前台恢复计时器');
  // 缺陷2：客观题空选 toast 拦截 + 提交/自评防重入
  const objQ = D.QUESTIONS.find((q) => q.type === 'single' || q.type === 'multi');
  let lastToast = '';
  page._toast = (m) => { lastToast = String(m || ''); };
  page.ui.qList = [objQ.id]; page.ui.qIndex = 0; page.ui.submitted = false; page.ui.grading = false; page.ui.selection = [];
  const objAttemptBefore = (page.S.qStats[objQ.id] && page.S.qStats[objQ.id].attempts) || 0;
  tap('quizSubmit');
  chk(page.ui.submitted === false && lastToast.indexOf('请先选择答案') >= 0
    && ((page.S.qStats[objQ.id] && page.S.qStats[objQ.id].attempts) || 0) === objAttemptBefore,
  '练习场客观题空选 toast 拦截、不静默判错入错题本');
  page.ui.selection = objQ.answer.slice();
  tap('quizSubmit');
  chk(page.ui.submitted === true && ((page.S.qStats[objQ.id] && page.S.qStats[objQ.id].attempts) || 0) === objAttemptBefore + 1,
  '练习场客观题选中后正常提交判分');
  tap('quizSubmit');
  chk(((page.S.qStats[objQ.id] && page.S.qStats[objQ.id].attempts) || 0) === objAttemptBefore + 1,
  'quizSubmit 防重入：重复提交不重复记账');
  // 2026-12-30 纯选择题收敛：旧主观题 ID 向后兼容 fail-closed + quizGradeShort 防重入回放
  const legacySubj = D.RAW_QUESTIONS.find((q) => q.type === 'essay' || q.type === 'case');
  chk(!!legacySubj && C.findAnyQuestion(legacySubj.id) === null
    && C.isActiveQuestionId(legacySubj.id) === false,
    '旧主观题 ID 在活跃池 findAnyQuestion 中 fail-closed 忽略（不物理删母题）');
  const sLegacy = C.defaultState();
  sLegacy.wrong[legacySubj.id] = { addedAt: NOW, reviews: 1, reasons: ['', '', ''] };
  sLegacy.qStats[legacySubj.id] = { attempts: 1, correct: 0, wrong: 1, streak: 0, interval: 0, nextAt: NOW - 1000 };
  sLegacy.stars['q:' + legacySubj.id] = true;
  chk(C.wrongCount(sLegacy) === 0 && C.dueCount(sLegacy, NOW) === 0 && C.shakyCount(sLegacy) === 0
    && ST.starredQuestionIds(sLegacy).length === 0
    && V.buildView('wrong', sLegacy, uiStub, ug, ub, uiMock, NOW).total === 0
    && V.buildView('progress', sLegacy, uiStub, ug, ub, uiMock, NOW).doneQs === 0
    && E.buildCheatSheet(sLegacy, NOW).indexOf(legacySubj.q.slice(0, 12)) < 0,
    '旧主观题残留 wrong/qStats/stars 在统计、错题、看板、急救小抄均向后兼容忽略');
  // 1.0.9.96-rework-1：旧主观题残留 stars / gen.memorized 向后兼容计数收敛（不物理删旧数据）
  sLegacy.stars[ST.starKey('c', D.CONCEPTS[0].id)] = true;
  sLegacy.stars['claim:2'] = true;
  const activeGqId = D.GEN_POOL[0].id;
  sLegacy.gen.memorized[legacySubj.id] = true;
  sLegacy.gen.memorized[activeGqId] = true;
  sLegacy.gen.batches = [{ no: 1, items: [{ id: activeGqId }] }];
  const genLegacyView = V.buildView('gen', sLegacy, uiStub, G.defaultUiGen(), ub, uiMock, NOW);
  chk(ST.starCount(sLegacy) === 2 && V.metricsOf(sLegacy, NOW).star === 2
    && genLegacyView.batch.doneMem === 1 && genLegacyView.batch.doneMem <= D.GEN_POOL.length
    && sLegacy.stars['q:' + legacySubj.id] === true
    && sLegacy.gen.memorized[legacySubj.id] === true,
    '旧主观题残留 stars/gen.memorized 不计入 starCount、metrics.star 与 buildGen doneMem，概念卡/论断/活跃题计数不受影响且不物理删旧数据');
  const coreLegacy = Object.assign({}, C, {
    findAnyQuestion: (id) => (id === legacySubj.id ? legacySubj : C.findAnyQuestion(id))
  });
  let pageLegacyDef = null;
  const reqMapLegacy = Object.assign({}, reqMap, { './utils/core': coreLegacy });
  new Function('require', 'Page', 'getApp', 'wx', 'Date', 'setInterval', 'clearInterval', 'console', pageSrc)(
    (spec) => reqMapLegacy[spec] || require(spec), (o) => { pageLegacyDef = o; },
    () => ({ globalData: { statusBarHeight: 20, realIsSuper: true, demo: false }, isSuper: () => true, isRealSuper: () => true, canOpenReview: () => true }),
    wxStub, FakeDate, () => 1, () => {}, console
  );
  const pageLegacy = Object.assign({}, pageLegacyDef);
  pageLegacy.data = Object.assign({}, pageLegacyDef.data);
  pageLegacy.setData = page.setData;
  pageLegacy.onLoad();
  const tapLegacy = (act, extra) => pageLegacy.onTap({ currentTarget: { dataset: Object.assign({ act: act }, extra || {}) } });
  pageLegacy.ui.qList = [legacySubj.id]; pageLegacy.ui.qIndex = 0; pageLegacy.ui.submitted = false;
  pageLegacy.ui.grading = true; pageLegacy.ui.shortPoints = [];
  const legacyAttemptBefore = (pageLegacy.S.qStats[legacySubj.id] && pageLegacy.S.qStats[legacySubj.id].attempts) || 0;
  tapLegacy('quizGradeShort');
  chk(pageLegacy.ui.grading === false && ((pageLegacy.S.qStats[legacySubj.id] && pageLegacy.S.qStats[legacySubj.id].attempts) || 0) === legacyAttemptBefore + 1,
    'quizGradeShort 首次自评正常记账（旧主观题兼容分支回放）');
  tapLegacy('quizGradeShort');
  chk(((pageLegacy.S.qStats[legacySubj.id] && pageLegacy.S.qStats[legacySubj.id].attempts) || 0) === legacyAttemptBefore + 1,
    'quizGradeShort 防重入：双击不重复累加 attempts');
  // 缺陷3：三处跨入口跳概念卡统一复位筛选态
  const dirtyCards = () => { page.ui.cardCh = 'C99'; page.ui.cardLevel = '3'; page.ui.cardKnown = '2'; page.ui.cardKw = '旧词'; };
  dirtyCards(); tap('chCards', { id: 'D0' });
  chk(page.ui.view === 'cards' && page.ui.cardCh === 'D0' && page.ui.cardLevel === 'ALL'
    && page.ui.cardKnown === 'ALL' && page.ui.cardKw === '', 'chCards 入口复位层级/掌握/关键词筛选');
  dirtyCards(); tap('quizToCard');
  const qForCard = C.findAnyQuestion(page.ui.qList[page.ui.qIndex]);
  chk(page.ui.view === 'cards' && page.ui.cardCh === qForCard.ch && page.ui.cardLevel === 'ALL'
    && page.ui.cardKnown === 'ALL' && page.ui.cardKw === '', 'quizToCard 入口复位筛选态');
  dirtyCards();
  page.data.searchResults = [{ action: { view: 'cards', cardCh: 'ALL', cardKw: '两个结合' } }];
  tap('searchHit', { i: 0 });
  chk(page.ui.view === 'cards' && page.ui.cardCh === 'ALL' && page.ui.cardLevel === 'ALL'
    && page.ui.cardKnown === 'ALL' && page.ui.cardKw === '两个结合', 'searchHit 概念卡命中复位旧筛选并带命中词');
  // 缺陷4：展开全部清 fold + 未答单选不误标 graded + 展开后可逐题收起
  page.uiGen = G.defaultUiGen(); page._switch('gen'); tap('gen', { op: 'generate' });
  const gb = G.gcurrentBatch(page.S, page.uiGen);
  const anySingle = gb.items.find((s) => G.gqById(s.id).type === 'single');
  const anyObj = gb.items.find((s) => {
    const t = G.gqById(s.id).type; return t === 'single' || t === 'multi';
  });
  const singleQ = G.gqById(anySingle.id), snapS = G.gMakeSnap(singleQ, page.uiGen);
  chk(G.gRenderCard(page.S, page.uiGen, singleQ, snapS, 1).graded === false, 'gen.js 未答单选默认不标 graded');
  page.uiGen.revealed[singleQ.id] = true;
  chk(G.gRenderCard(page.S, page.uiGen, singleQ, snapS, 1).graded === false
    && G.gRenderCard(page.S, page.uiGen, singleQ, snapS, 1).showAns === true,
  'gen.js 未答单选展开解析不误标 graded（picked.length>0 守卫）');
  page.uiGen.fold[anySingle.id] = true;
  tap('gen', { op: 'revealAll' });
  chk(page.uiGen.fold[anySingle.id] === false
    && gb.items.every((s) => page.uiGen.revealed[s.id] === true), 'revealAll 同步清 fold 并展全部题解析');
  tap('gen', { op: 'fold', id: anyObj.id });
  chk(page.uiGen.revealed[anyObj.id] === false
    && !page.data.gen.cards.find((c) => c.id === anyObj.id).showAns, '展开全部后未提交客观题点收起可收起解析');
  tap('gen', { op: 'revealAll' });
  page.uiGen.pick[singleQ.id] = [snapS.answer];
  tap('gen', { op: 'fold', id: singleQ.id });
  chk(page.uiGen.fold[singleQ.id] === true, '已答单选用 fold 收起解析');
  page.uiGen.fold[singleQ.id] = true;
  tap('gen', { op: 'revealAll' });
  chk(page.uiGen.fold[singleQ.id] === false, '单题收起后再点展开全部生效');
  const emptyMock = { items: M.startMockItems(C.defaultState()), cur: 0, pick: {}, text: {}, flags: {}, submitted: true, leftSec: 0, paused: false, report: null };
  const emptySheet = M.mockQuestionData(C.defaultState(), emptyMock, 0).sheet[0];
  chk(emptySheet.cls.indexOf('bad') >= 0 && emptySheet.cls.indexOf(' ok') < 0, '答题卡空选交卷判 bad（pk!==\'\' 守卫）');

  // ⑪ 1.0.9.88 模考断点续答草稿 + 错题快筛真跑回放（草稿纯函数 fail-closed + Page 交互）
  const uDraft = { active: true, submitted: false, items: um, cur: 4,
    pick: {}, text: {}, flags: {}, leftSec: 4321, paused: false, report: null };
  uDraft.pick[um[0].id] = ['A'];
  uDraft.text[um[19].id] = '主观题文字（旧草稿兼容字段）';
  uDraft.flags[um[3].id] = true;
  const ser = M.serializeDraft(uDraft, NOW);
  chk(ser && M.isValidDraft(ser) && M.DRAFT_KEY === 'xigai_mock_draft_v1'
    && ser.items.length === 20 && ser.cur === 4, '草稿序列化独立键 xigai_mock_draft_v1 与 20 题结构合法');
  const sum = M.draftSummary(ser);
  chk(sum && sum.answered === 1 && sum.total === 20 && sum.clock === '72:01', '草稿摘要 answered/total/clock 准确');
  const restored = M.restoreMockFromDraft(ser);
  chk(restored && restored.active && !restored.submitted && restored.cur === 4
    && restored.leftSec === 4321 && restored.pick[um[0].id][0] === 'A'
    && restored.text[um[19].id] === uDraft.text[um[19].id]
    && restored.flags[um[3].id] === true && restored.items[0].options.join('|') === um[0].options.join('|'),
  '草稿恢复完整还原题号/选项/文字/标旗/倒计时');
  const realErr = console.error; console.error = () => {};
  pageStore[M.DRAFT_KEY] = '{bad json';
  chk(M.loadDraft(wxStub) === null, '草稿 JSON 损坏 fail-closed 忽略');
  pageStore[M.DRAFT_KEY] = JSON.stringify(Object.assign({}, ser, { items: [] }));
  chk(M.loadDraft(wxStub) === null, '草稿结构非法 fail-closed 忽略');
  // 2026-12-30：旧 23 题或含主观题的草稿 fail-closed 忽略（不污染新卷）
  const subjGen = D.GEN_QUESTIONS.find((q) => q.type === 'essay');
  const legacyDraft = JSON.parse(JSON.stringify(ser));
  legacyDraft.items[19] = { id: subjGen.id, answer: '', options: [] };
  chk(M.isValidDraft(legacyDraft) === false, '20 题草稿混入主观题 fail-closed 忽略（D.isActiveType 守卫）');
  legacyDraft.items = ser.items.concat([{ id: subjGen.id, answer: '', options: [] }]);
  chk(M.isValidDraft(legacyDraft) === false, '旧 23 题草稿（含主观题）fail-closed 忽略');
  pageStore[M.DRAFT_KEY] = JSON.stringify(legacyDraft);
  chk(M.loadDraft(wxStub) === null, '旧 23 题草稿读取 fail-closed 忽略（不污染新卷）');
  // rework-1：深层类型 fail-closed，pick 非字符串数组 / text 非字符串 / flags 非布尔一律忽略（防 gradeMockExam 崩页）
  const badPick = JSON.parse(JSON.stringify(ser));
  badPick.pick[um[0].id] = 'A';
  pageStore[M.DRAFT_KEY] = JSON.stringify(badPick);
  chk(M.loadDraft(wxStub) === null && M.isValidDraft(badPick) === false,
    '草稿 pick[id] 非字符串数组 fail-closed 忽略（防 gradeMockExam 崩页）');
  const badText = JSON.parse(JSON.stringify(ser));
  badText.text[um[19].id] = 123;
  pageStore[M.DRAFT_KEY] = JSON.stringify(badText);
  chk(M.loadDraft(wxStub) === null, '草稿 text 项非字符串 fail-closed 忽略');
  const badFlags = JSON.parse(JSON.stringify(ser));
  badFlags.flags[um[3].id] = 'true';
  pageStore[M.DRAFT_KEY] = JSON.stringify(badFlags);
  chk(M.loadDraft(wxStub) === null, '草稿 flags 项非布尔 fail-closed 忽略');
  console.error = realErr;
  delete pageStore[M.DRAFT_KEY];
  page.mockDraft = null;
  page._switch('mock');
  tap('mockStart');
  chk(!!pageStore[M.DRAFT_KEY] && JSON.parse(pageStore[M.DRAFT_KEY]).leftSec === 5400,
    '_startMock 开考即时落盘草稿（leftSec=5400）');
  tap('mockOpt', { ch: 'A' });
  tap('mockJump', { i: 4 });
  tap('mockFlag');
  page._draftTextAt = 0;
  page.onInput({ currentTarget: { dataset: { act: 'mockText' } }, detail: { value: '主观题文字' } });
  chk(!!pageStore[M.DRAFT_KEY] && !!page.mockDraft, '模考选选项/切题/标旗/文本输入自动落盘');
  const savedCur = page.uiMock.cur, savedLeft = page.uiMock.leftSec;
  page.onHide();
  chk(!!pageStore[M.DRAFT_KEY] && page._mockTimer === null, 'onHide 冲刷草稿并清计时器');
  let pageDef2 = null;
  new Function('require', 'Page', 'getApp', 'wx', 'Date', 'setInterval', 'clearInterval', 'console', pageSrc)(
    (spec) => reqMap[spec] || require(spec), (o) => { pageDef2 = o; },
    () => ({ globalData: { statusBarHeight: 20, realIsSuper: true, demo: false }, isSuper: () => true, isRealSuper: () => true, canOpenReview: () => true }),
    wxStub, FakeDate, () => 1, () => {}, console
  );
  const page2 = Object.assign({}, pageDef2);
  page2.data = Object.assign({}, pageDef2.data);
  page2.setData = page.setData;
  page2.onLoad();
  page2._switch('mock');
  chk(page2.data.mock.phase === 'intro' && page2.data.mock.draft
    && page2.data.mock.draft.answered >= 1 && page2.data.mock.draft.clock === M.fmtClock(savedLeft),
  '重进模考 intro 显示「继续上次模考」草稿摘要');
  const tap2 = (act, extra) => page2.onTap({ currentTarget: { dataset: Object.assign({ act: act }, extra || {}) } });
  tap2('mockResume');
  chk(page2.uiMock.active && page2.uiMock.cur === savedCur && page2.uiMock.leftSec === savedLeft
    && page2._mockTimer !== null && !!pageStore[M.DRAFT_KEY], '继续上次模考完整恢复并起表、草稿同步续存');
  tap2('mockDiscard');
  chk(!pageStore[M.DRAFT_KEY] && page2.mockDraft === null, '放弃草稿重新组卷清理草稿');
  tap2('mockStart'); tap2('mockOpt', { ch: 'A' });
  chk(!!pageStore[M.DRAFT_KEY], '新开模考落盘草稿');
  tap2('mockExit');
  chk(!page2.uiMock.active && !pageStore[M.DRAFT_KEY], '主动退出模考清理草稿');
  tap('mockStart'); tap('mockOpt', { ch: 'A' });
  chk(!!pageStore[M.DRAFT_KEY], '交卷前存在草稿');
  page._gradeMock();
  chk(!pageStore[M.DRAFT_KEY] && page.mockDraft === null, '交卷评分后自动清理草稿');
  // rework-1：onUnload（点返回销毁）在清定时器前强制冲刷草稿，400ms 节流窗内文字与倒计时均不丢
  delete pageStore[M.DRAFT_KEY];
  page.mockDraft = null;
  page._switch('mock');
  tap('mockStart');
  page.uiMock.leftSec = 4200;
  page.uiMock.cur = 19;
  page._draftTextAt = NOW;
  page.onInput({ currentTarget: { dataset: { act: 'mockText' } }, detail: { value: '节流窗内新文字' } });
  const beforeUnload = pageStore[M.DRAFT_KEY] ? JSON.parse(pageStore[M.DRAFT_KEY]) : null;
  chk(!!beforeUnload && beforeUnload.text[page.uiMock.items[19].id] !== '节流窗内新文字',
    '400ms 节流窗内文本输入被节流跳过（前置条件）');
  page.onUnload();
  const afterUnload = pageStore[M.DRAFT_KEY] ? JSON.parse(pageStore[M.DRAFT_KEY]) : null;
  chk(!!afterUnload && afterUnload.leftSec === 4200
    && afterUnload.text[page.uiMock.items[19].id] === '节流窗内新文字' && page._mockTimer === null,
  'onUnload 清定时器前强制冲刷草稿（节流窗内文字与倒计时均不丢）');
  const Sx = page.S;
  C.recordOutcome(Sx, 'q001', false, {}, NOW);
  const genWrong = D.GEN_POOL.find((q) => q.type === 'single');
  C.recordOutcome(Sx, genWrong.id, false, { fromGen: true }, NOW);
  Sx.wrong.q001.reasons = ['考第一章', '', ''];
  page._switch('wrong');
  const wAll = page.data.wrong;
  chk(wAll.total === Object.keys(Sx.wrong).length && wAll.filteredCount === wAll.items.length && wAll.total >= 2,
  '错题全量统计与展示同源');
  const chIdx = Math.max(1, wAll.chIdx);
  pick('wrong.chOptions', chIdx, 'wrongCh');
  const wCh = page.data.wrong;
  chk(wCh.items.every((it) => it.ch === wCh.wrongCh) && wCh.total === wAll.total, '按章快筛只过滤展示、保留全量统计');
  pick('wrong.chOptions', 0, 'wrongCh');
  pick('wrong.fromOptions', 2, 'wrongFrom');
  const wGen = page.data.wrong;
  chk(wGen.items.every((it) => it.fromGen) && wGen.total === wAll.total, '来源快筛「仅类似题库」准确且保留全量');
  pick('wrong.fromOptions', 0, 'wrongFrom');
  tap('wrongFilterToggle');
  const wUn = page.data.wrong;
  chk(wUn.wrongUnattributed === true && wUn.items.every((it) => !(Sx.wrong[it.id].reasons || []).some((r) => !!String(r || '').trim())),
  '「仅看未写三问归因」筛选准确');
  const redoId = wUn.items[0] && wUn.items[0].id;
  tap('wrongRedoOne', { id: redoId });
  chk(page.ui.view === 'quiz' && page.ui.qList.length === 1 && page.ui.qList[0] === redoId
    && page.ui.quizModeLabel === '错题单题重做', '错题卡片「单题重做」直达练习场单题模式');

  // 1.0.9.91 每日巡检 2 项自习室缺陷真实 Page 交互回放（类似题折叠态复位 / 搜题直达统计复位）
  page._switch('gen');
  const gBatch = G.gcurrentBatch(page.S, page.uiGen);
  const gSingle = gBatch && gBatch.items.map((s) => G.gqById(s.id)).find((q) => q && q.type === 'single');
  chk(!!gSingle, '类似题当前批次含单选客观题（回放前置）');
  const gid = gSingle && gSingle.id;
  // 缺陷2① 切背诵模式（_clearGenAnswer）必须清 fold，收起态不带进背诵模式
  page.uiGen.fold[gid] = true;
  tap('gen', { op: 'mode', v: 'recite' });
  chk(Object.keys(page.uiGen.fold).length === 0, '类似题切背诵模式 _clearGenAnswer 同步清 fold');
  tap('gen', { op: 'mode', v: 'practice' });
  // 缺陷2② 重排选项（gReshuffleOptions）必须清 fold，重答后解析可展开
  page.uiGen.fold[gid] = true;
  tap('gen', { op: 'reshuffle' });
  chk(Object.keys(page.uiGen.fold).length === 0, '类似题重排选项 gReshuffleOptions 同步清 fold');
  // 缺陷2③ 单选 pick 改选置 fold=false、反选取消删 fold
  page.uiGen.fold[gid] = true;
  tap('gen', { op: 'pick', id: gid, ch: 'A' });
  chk(page.uiGen.fold[gid] === false, '单选改选同步复位 fold=false（判分后解析可展开）');
  page.uiGen.fold[gid] = true;
  tap('gen', { op: 'pick', id: gid, ch: 'A' });
  chk(!(gid in page.uiGen.fold), '单选反选取消删除 fold（不残留收起态）');
  // 缺陷3 全局检索直达单题练习必须清零上轮本组统计
  page._switch('home');
  page.ui.sessionRight = 7; page.ui.sessionTotal = 10;
  page.data.searchResults = [{ action: { singleId: 'q001' } }];
  tap('searchHit', { i: 0 });
  chk(page.ui.view === 'quiz' && page.ui.qList.length === 1 && page.ui.qList[0] === 'q001'
    && page.ui.sessionRight === 0 && page.ui.sessionTotal === 0,
  '全局检索直达单题清零 sessionRight/sessionTotal（不残留上轮 7/10）');

  // 守卫回放：未授权账号 / 演示态访客深链直跳被拒 + 友好提示 + navigateBack 失败回首页
  const guardCases = [
    ['未授权账号', () => ({ globalData: { statusBarHeight: 20, demo: false }, canOpenReview: () => false })],
    ['演示态访客', () => ({ globalData: { statusBarHeight: 20, demo: true }, canOpenReview: () => false })],
    ['普通成员', () => ({ globalData: { statusBarHeight: 20, demo: false }, canOpenReview: () => false })],
    ['无真源方法', () => ({ globalData: { statusBarHeight: 20, demo: false } })]
  ];
  guardCases.forEach(([label, makeApp]) => {
    let toastMsg = '', backCalls = 0, switchCalls = 0;
    const guardWx = Object.assign({}, wxStub, {
      showToast: (o) => { toastMsg = (o && o.title) || ''; },
      navigateBack: (o) => { backCalls++; if (o && o.fail) o.fail(); },
      switchTab: () => { switchCalls++; }
    });
    let deniedDef = null;
    new Function('require', 'Page', 'getApp', 'wx', 'Date', 'setInterval', 'clearInterval', 'console', pageSrc)(
      (spec) => reqMap[spec] || require(spec), (o) => { deniedDef = o; },
      makeApp, guardWx, FakeDate, () => 1, () => {}, console
    );
    const denied = Object.assign({}, deniedDef);
    denied.data = Object.assign({}, deniedDef.data);
    denied.setData = function (patch) { Object.assign(this.data, patch); };
    denied.onLoad();
    chk(denied._denied === true && !denied.ui && /自习室/.test(toastMsg) && backCalls === 1 && switchCalls === 1,
      'pkg-review 守卫拒绝（' + label + '）：友好提示 + navigateBack 失败回首页');
  });

  // ⑬ 2026-12-28 方案3：标星收藏夹 + 本机进度备份/恢复 fail-closed 回放
  const sStar = C.defaultState();
  chk(sStar.stars && Object.keys(sStar.stars).length === 0
    && C.normState({ theme: 'light' }).stars
    && Object.keys(C.normState({ theme: 'light' }).stars).length === 0
    && typeof C.normState({ theme: 'light', stars: 123 }).stars === 'object'
    && Object.keys(C.normState({ theme: 'light', stars: 123 }).stars).length === 0,
    'defaultState/normState 向后兼容扩展并规范化 stars（旧 xigai_review_v1 不破坏）');
  const cKey = ST.starKey('c', D.CONCEPTS[0].id);
  chk(ST.toggleStar(sStar, cKey) === true && ST.isStarred(sStar, cKey)
    && ST.toggleStar(sStar, cKey) === false && !ST.isStarred(sStar, cKey),
    '标星切换幂等与持久化态一致');
  ST.toggleStar(sStar, cKey);
  ST.toggleStar(sStar, 'claim:2');
  ST.toggleStar(sStar, 'q:' + D.QUESTIONS[0].id);
  chk(ST.starCount(sStar) === 3 && ST.starredQuestionIds(sStar).length === 1,
    '三类标星计数与标星题目集正确');
  const bk = ST.buildBackupText(sStar, NOW);
  const restoredS = ST.parseBackupText(bk);
  chk(!!restoredS && ST.starCount(restoredS) === 3 && restoredS.stars['claim:2'] === true,
    '备份文本严格解析完整还原 stars 与学习进度');
  chk(ST.parseBackupText('{bad json') === null
    && ST.parseBackupText('{"app":"other","v":1,"savedAt":1,"state":{}}') === null
    && ST.parseBackupText('{"app":"xigai_review","v":1,"savedAt":1,"state":{"theme":"weird"}}') === null
    && ST.parseBackupText(JSON.stringify({ app: 'xigai_review', v: 1, savedAt: 1,
      state: Object.assign(C.defaultState(), { cardKnown: { a: 'bad' } }) })) === null,
    '坏串 / 异源 / 错类型备份 fail-closed 返回 null（绝不覆盖现存进度）');
  const uiStar = { cardCh: 'ALL', cardLevel: 'ALL', cardKnown: 'ALL', cardKw: '', cardStarOnly: true,
    cloze: false, clozeOpen: {}, openCards: {} };
  const cardsStar = V.buildView('cards', sStar, uiStar, G.defaultUiGen(), {}, {}, NOW);
  chk(cardsStar.count === 1 && cardsStar.starOnly === true && cardsStar.list[0].starred === true,
    'buildCards 仅看已标星过滤 + starred/starKey 派生');
  const uiClaim = { visualTab: 'claims', claimsCh: 'ALL', claimStarOnly: true };
  const visualStar = V.buildView('visual', sStar, uiClaim, G.defaultUiGen(), {}, {}, NOW);
  chk(visualStar.body.count === 1 && visualStar.body.items[0].starred === true,
    'buildVisual 重点论断仅看已标星过滤 + starred/starKey 派生');
  chk(/qd\.starKey = ST\.starKey\('q', q\.id\);/.test(fs.readFileSync(path.join(PKG, 'utils/views.js'), 'utf8')),
    '练习场题目卡派生 starKey/starred');

  // ⑭ 1.0.9.92-rework-1 暗卷实跑 6 处缺陷真实回放与 fail-closed 自证
  chk(/return this\._startSession\('starred', 'ALL', 'ALL', 'ALL'\);/.test(pageSrc),
    '_startStarredSession 复用 _startSession 单一真源');
  // 缺陷2：quiz.js starred 模式（0 标星空池 null / 1 标星仅 1 题 / 兼容章筛选 / 三入口单一真源）
  const sQuiz = C.defaultState();
  chk(Q.startSessionPool(sQuiz, 'starred', 'ALL', 'ALL', 'ALL', NOW) === null
    && Q.MODE_LABEL.starred === '标星速刷',
    'starred 模式 0 标星返回 null 触发提示 + MODE_LABEL.starred 在位');
  const qStarId = D.QUESTIONS[0].id;
  sQuiz.stars['q:' + qStarId] = true;
  const poolStar = Q.startSessionPool(sQuiz, 'starred', 'ALL', 'ALL', 'ALL', NOW);
  chk(!!poolStar && poolStar.ids.length === 1 && poolStar.ids[0] === qStarId
    && poolStar.modeLabel === '标星速刷',
    'starred 模式 1 标星仅下发 1 题且 modeLabel=标星速刷（非全量 103 题）');
  chk(Q.startSessionPool(sQuiz, 'starred', D.QUESTIONS[0].ch, 'ALL', 'ALL', NOW) !== null
    && Q.startSessionPool(sQuiz, 'starred', 'NO_SUCH_CH', 'ALL', 'ALL', NOW) === null,
    'starred 模式兼容章筛选与不匹配空池返回 null');
  page.S.stars = { ['q:' + qStarId]: true };
  page.ui.quizCh = 'ALL'; page.ui.quizType = 'ALL'; page.ui.quizLevel = 'ALL';
  tap('starPractice');
  chk(page.ui.view === 'quiz' && page.ui.qList.length === 1 && page.ui.qList[0] === qStarId
    && page.ui.quizMode === 'starred' && page.ui.quizModeLabel === '标星速刷',
    'starPractice 经 _startSession 单一真源生成标星题集');
  tap('quizAgain');
  chk(page.ui.view === 'quiz' && page.ui.qList.length === 1 && page.ui.qList[0] === qStarId
    && page.ui.quizModeLabel === '标星速刷',
    'quizAgain 复用 startSessionPool starred 而非下发全量题库');
  // 缺陷3：_openCards 复位 cardStarOnly + starGo 先清旧筛选
  page.ui.cardStarOnly = true; page.ui.cardCh = 'C01'; page.ui.cardKw = '旧词';
  tap('chCards', { id: 'C02' });
  chk(page.ui.cardStarOnly === false && page.ui.cardCh === 'C02' && page.ui.cardKw === '',
    '_openCards 跨入口复位 cardStarOnly=false（不空屏）');
  page.ui.cardCh = 'C01'; page.ui.cardKw = '旧词'; page.ui.cardLevel = '2'; page.ui.cardKnown = 'YES';
  tap('starGo');
  chk(page.ui.cardStarOnly === true && page.ui.cardCh === 'ALL' && page.ui.cardKw === ''
    && page.ui.cardLevel === 'ALL' && page.ui.cardKnown === 'ALL',
    'starGo 先清旧筛选再置 cardStarOnly=true（已标星卡片不空屏）');
  // 缺陷5：backupRestore 同步清计时器（闪电战进行中执行恢复）
  page._blitzTimer = 1; page._mockTimer = 2;
  page.data.backupText = ST.buildBackupText(C.defaultState(), NOW);
  tap('backupRestore');
  chk(page._blitzTimer === null && page._mockTimer === null,
    'backupRestore 同步清 _blitzTimer/_mockTimer（不空跑）');
  // 缺陷6：损坏 gen.batches / usedIds / memorized 备份 fail-closed 不崩页
  const badBatches = [
    [null, { no: 1, items: 'not-an-array' }],
    [{ no: 0, items: [{ id: 'g1' }] }],
    [{ no: 1.5, items: [{ id: 'g1' }] }],
    [{ no: 1, items: [{ id: 123 }] }],
    [{ no: 1, items: [null] }]
  ];
  const wrapBackup = (genPatch) => JSON.stringify({
    app: ST.BACKUP_APP, v: ST.BACKUP_V, savedAt: NOW,
    state: Object.assign(C.defaultState(), { gen: Object.assign(C.defaultState().gen, genPatch) })
  });
  let allBadBatchesRejected = true;
  badBatches.forEach((batches) => {
    if (ST.parseBackupText(wrapBackup({ batches: batches })) !== null) allBadBatchesRejected = false;
  });
  chk(allBadBatchesRejected && ST.parseBackupText(wrapBackup({ usedIds: [123] })) === null
    && ST.parseBackupText(wrapBackup({ memorized: { g1: 'yes' } })) === null,
    '损坏 gen.batches/usedIds/memorized 备份 fail-closed 返回 null（防 buildView gen 崩页）');

  // ⑩ 2026-12-29 每日巡检 4 处纯前端缺陷真实 Page 交互回放（断言只增不减）
  // 缺陷1：重点论断「仅看已标星」态下全局秒搜命中未标星论断须复位 claimStarOnly（防 0 条空屏）
  page._switch('visual');
  tap('vtab', { id: 'claims' });
  tap('claimStarOnly');
  chk(page.ui.claimStarOnly === true && page.data.visual.body.items.length === 0,
    '重点论断仅看已标星且无标星时 0 条（复现前提成立）');
  const claimHit = E.searchAll(String(D.CLAIMS[0].text).slice(0, 6))
    .find(function (h) { return h.action && h.action.visualTab === 'claims'; });
  chk(!!claimHit && !!claimHit.action.claimsCh, '全局秒搜按关键词命中重点论断');
  page.data.searchResults = [claimHit];
  tap('searchHit', { i: 0 });
  const hitClaims = D.CLAIMS.filter(function (c) { return c.ch === claimHit.action.claimsCh; });
  chk(page.ui.view === 'visual' && page.ui.visualTab === 'claims'
    && page.ui.claimsCh === claimHit.action.claimsCh && page.ui.claimStarOnly === false
    && page.data.visual.body.items.length === hitClaims.length && hitClaims.length > 0,
    'searchHit 跳重点论断复位 claimStarOnly=false（不空屏）');

  // 缺陷2：_startSession 成功组卷回写生效筛选，跨入口「再来一组」不串题；失败保持原筛选
  page.ui.quizMode = 'random'; page.ui.quizCh = 'C1'; page.ui.quizType = 'single'; page.ui.quizLevel = '1';
  const ch3 = D.CHAPTERS[2].id;
  tap('chPractice', { id: ch3 });
  chk(page.ui.view === 'quiz' && page.ui.quizMode === 'chapter'
    && page.ui.quizCh === ch3 && page.ui.quizType === 'ALL' && page.ui.quizLevel === 'ALL',
    '_startSession 成功回写生效筛选 chapter/章/ALL/ALL');
  const againIds = page.ui.qList.slice();
  tap('quizAgain');
  chk(JSON.stringify(page.ui.qList) === JSON.stringify(againIds)
    && page.ui.quizCh === ch3 && page.ui.quizType === 'ALL' && page.ui.quizLevel === 'ALL',
    '跨入口 quizAgain 沿用生效筛选不串题');
  page.ui.quizCh = 'C2'; page.ui.quizType = 'ALL'; page.ui.quizLevel = 'ALL';
  chk(page._startSession('wrong', 'C1', 'single', '1') === false
    && page.ui.quizCh === 'C2' && page.ui.quizType === 'ALL' && page.ui.quizLevel === 'ALL',
    '组卷失败返回 false 时保持用户原筛选不改');

  // 缺陷3：备份恢复深层字段 options/answer 与 wrong[].reasons 元素类型 fail-closed
  const badDeepPatches = [
    { batches: [{ no: 1, items: [{ id: 'g1', options: 'NOT_ARRAY' }] }] },
    { batches: [{ no: 1, items: [{ id: 'g1', options: [123] }] }] },
    { batches: [{ no: 1, items: [{ id: 'g1', answer: 123 }] }] }
  ];
  const stateBadReason = C.defaultState();
  stateBadReason.wrong = { q001: { addedAt: NOW, reviews: 0, reasons: [123] } };
  const goodDeepState = C.defaultState();
  goodDeepState.gen.batches = [{ no: 1, items: [{ id: 'g1', options: ['A', 'B'], answer: 'A' }] }];
  chk(badDeepPatches.every(function (p) { return ST.parseBackupText(wrapBackup(p)) === null; })
    && ST.parseBackupText(JSON.stringify({ app: ST.BACKUP_APP, v: ST.BACKUP_V, savedAt: NOW, state: stateBadReason })) === null
    && ST.parseBackupText(JSON.stringify({ app: ST.BACKUP_APP, v: ST.BACKUP_V, savedAt: NOW, state: goodDeepState })) !== null,
    '损坏 options/answer/wrong[].reasons 备份 fail-closed，合法深层字段放行（防类似题页崩页）');

  // ⑮ 2026-12-30 纯选择题收敛反向锁（练习/模拟/类似题/闪电战/秒搜/标星零主观题）
  const sPure = C.defaultState();
  sPure.wrong[legacySubj.id] = { addedAt: NOW, reviews: 1 };
  sPure.stars['q:' + legacySubj.id] = true;
  ['random', 'chapter', 'quick', 'mock', 'due', 'wrong', 'starred'].forEach((mode) => {
    const r = Q.startSessionPool(sPure, mode, 'ALL', 'ALL', 'ALL', NOW);
    if (r) chk(r.ids.every((id) => {
      const q = C.findAnyQuestion(id);
      return q && (q.type === 'single' || q.type === 'multi');
    }), '练习场 ' + mode + ' 模式零主观题漏入');
  });
  const gPure = G.defaultUiGen();
  const bPure = G.generateBatch(C.defaultState(), gPure);
  chk(!!bPure && bPure.items.every((s) => {
    const q = G.gqById(s.id);
    return q && D.ACTIVE_TYPES.indexOf(q.type) >= 0 && !!s.options;
  }) && bPure.items.map((s) => G.gqById(s.id).type).join(',') === bPure.items.map((s) => G.gqById(s.id).type)
    .sort((a, b) => D.GEN_ORDER.indexOf(a) - D.GEN_ORDER.indexOf(b)).join(','),
  '类似题生成池与批次排序纯单选/多选（无主观题无缺选项）');
  chk(G.gRenderCard(C.defaultState(), gPure, G.gqById(bPure.items[0].id), bPure.items[0], 1).isObj === true
    && G.gExportText(C.defaultState(), gPure, true).indexOf('作答要求：') < 0,
  '类似题卡片与导出文本纯客观选择题（无主观作答要求）');
  const blPure = B.startBlitz(50);
  chk(blPure.list.every((q) => D.ACTIVE_TYPES.indexOf(q.type) >= 0 && q.options.length > 0),
    '闪电战 50 题抽池纯单选/多选（无主观题）');
  chk(['论述', '作文', '主观题', '2060'].every((kw) =>
    E.searchAll(kw).filter((h) => h.action && h.action.view === 'quiz')
      .every((h) => { const q = C.findAnyQuestion(h.action.singleId); return q && D.ACTIVE_TYPES.indexOf(q.type) >= 0; })),
  '全局秒搜题目结果零主观题漏入（背诵类资料不受影响）');
  chk(D.GEN_TAGS.length > 0 && D.GEN_POOL.every((q) => D.ACTIVE_TYPES.indexOf(q.type) >= 0),
    '类似题知识点标签与活跃池同源纯选择题');

  return { bad, detail: { pool: C.allActivePool().length, nxtInterval: nxt.interval, mockTotal: um.length, batchNo: batch.no } };
}

console.log('===== 门禁 check-review-algorithms（自习室核心算法 + Page 交互真跑回放 + 70 组内存变异自证）=====');
const R = audit();
let pass = 0, fail = 0;
function report(bad, label) {
  if (bad.length === 0) { pass++; console.log('  [OK] ' + label); }
  else { fail++; console.log('  [NG] ' + label + ' => ' + bad.slice(0, 3).join('; ')); }
}
report(R.bad, '实态：全量算法与数据完整性真跑');
console.log('  核心数字：双库池=' + R.detail.pool + '，首轮间隔=' + R.detail.nxtInterval + '天，模拟卷=' + R.detail.mockTotal + '题，类似题批次=#' + R.detail.batchNo);

function mut(rel, from, to) {
  const abs = path.join(PKG, rel);
  const src = fs.readFileSync(abs, 'utf8');
  if (src.indexOf(from) < 0) throw new Error('变异锚点缺失: ' + rel + ' :: ' + from);
  const o = {}; o[rel] = src.replace(from, to);
  return o;
}
const MUTANTS = [
  ['变异1：SRS 常规间隔改坏', () => mut('utils/core.js', 'const INTERVALS = [1, 3, 7, 16, 35];', 'const INTERVALS = [2, 4, 8, 9, 10];')],
  ['变异2：客观判分允许空选', () => mut('utils/core.js', 'return a === b && b !== \'\';', 'return a === b;')],
  ['变异3：模拟卷单选 12→6 题', () => mut('utils/mock.js', "['single', 12]", "['single', 6]")],
  ['变异4：选项打乱退化为原序', () => mut('utils/gen.js', 'if (!uiGen.optShuffle) return { id: q.id, options: q.options.slice(), answer: q.answer };', 'return { id: q.id, options: q.options.slice(), answer: q.answer };')],

  ['变异5：考试日期改 2028', () => mut('data/meta.js', 'examDate: "2027-01-05"', 'examDate: "2028-01-05"')],
  ['变异6：NAV 砍掉 1 个板块', () => mut('data/index.js', "  { id: 'home', ico: '◎', name: '考前导航' },\n", '')],
  ['变异7：主观采分点全命中', () => mut('utils/core.js', 'const hitRate = allKws.length ? Math.round(hitKeywords.length / allKws.length * 100) : 0;', 'const hitRate = 100;')],

  ['变异8：buildView 退回 6 参一律透传', () => mut('utils/views.js', "case 'blitz': return buildBlitz(S, ui, uiBlitz);", "case 'blitz': return buildBlitz(S, ui, uiGen);")],
  ['变异9：onPicker 退回直接赋下标', () => mut('index.js', "const val = (ds.act === 'genField' && ds.field === 'batchNo') ? hit.no : hit.value;", "const val = ds.act === 'genField' && ds.field === 'batchNo' ? hit.no : String((e && e.detail && e.detail.value) || '');")],
  ['变异10：defaultUi 去掉 claimsCh', () => mut('index.js', "cardKnown: 'ALL', cardKw: '', claimsCh: 'ALL'", "cardKnown: 'ALL', cardKw: ''")],
  ['变异11：摘抄本退回重复 ch 作 key', () => mut('utils/views.js', "return { idx: i, ch: c.ch, chShort: C.chShort(c.ch), segs: segsOf(c.text, ui.cloze, 'claim_' + i, ui), src: C.srcList(c.src) };", "return { idx: c.ch, ch: c.ch, chShort: C.chShort(c.ch), segs: segsOf(c.text, ui.cloze, 'claim_' + c.ch, ui), src: C.srcList(c.src) };")],
  ['变异12：progress 分母退回单库', () => mut('utils/views.js', 'doneQs: doneQs, questionTotal: C.allActivePool().length,', 'doneQs: doneQs, questionTotal: D.QUESTIONS.length,')],
  ['变异13：三大方向依据退回 d.src', () => mut('utils/views.js', 'src: C.srcList(d.source)', 'src: C.srcList(d.src)')],
  ['变异14：analyzeRubric 去掉预拼文本字段', () => mut('utils/core.js', "hitKeywordsText: hitKeywords.join('、'), missKeywordsText: missKeywords.join('、'),", '')],
  ['变异15：views.js blitz 类名退回裸名', () => mut('utils/views.js', "let cls = 'rv-blitz-btn';", "let cls = 'blitz-btn';")],
  ['变异16：mock.js 选项/答题卡类名退回裸名', () => mut('utils/mock.js', "let cls = 'rv-gq-opt';", "let cls = 'gq-opt';")],
  ['变异17：gen.js 选项类名退回裸名', () => mut('utils/gen.js', "let cls = 'rv-gq-opt';", "let cls = 'gq-opt';")],

  ['变异18：blitz.js 去掉越界守卫', () => mut('utils/blitz.js', '  const q = uiBlitz.list[uiBlitz.idx];\n  if (!q) return null;', '  const q = uiBlitz.list[uiBlitz.idx];')],
  ['变异19：_syncTimers 去掉 idx<list.length 守卫', () => mut('index.js', 'ub.picked === null && ub.idx < ub.list.length', 'ub.picked === null')],
  ['变异20：_startBlitzClock(false) 恢复改重置 15 秒', () => mut('index.js', 'this._startBlitzClock(false);', 'this._startBlitzClock(true);')],
  ['变异21：quizSubmit 去掉防重入', () => mut('index.js', "case 'quizSubmit': {\n        if (this.ui.submitted) return;", "case 'quizSubmit': {")],
  ['变异22：quizGradeShort 去掉防重入', () => mut('index.js', "case 'quizGradeShort': {\n        if (!this.ui.grading) return;", "case 'quizGradeShort': {")],
  ['变异23：_openCards 漏清 cardLevel/cardKw', () => mut('index.js', "    this.ui.cardLevel = 'ALL';\n    this.ui.cardKnown = 'ALL';\n    this.ui.cardKw = kw || '';", "    this.ui.cardKnown = 'ALL';")],
  ['变异24：revealAll 漏清 fold', () => mut('index.js', 'g.revealed[s.id] = true; g.fold[s.id] = false;', 'g.revealed[s.id] = true;')],
  ['变异25：gen.js 单选 graded 退回仅看 revealed', () => mut('utils/gen.js', 'picked.length > 0 && !!f.revealed[q.id]', '!!f.revealed[q.id]')],
  ['变异26：case fold 退回只切 fold', () => mut('index.js',
    "      case 'fold': {\n        const q = G.gqById(ds.id);\n        const isObj = !!q && (q.type === 'single' || q.type === 'multi');\n        const graded = g.mode === 'practice' && isObj && (q.type === 'multi'\n          ? !!g.checked[q.id] : (g.pick[q.id] || []).length > 0 && !!g.revealed[q.id]);\n        if (g.mode === 'practice' && isObj && !graded) g.revealed[ds.id] = !g.revealed[ds.id];\n        else g.fold[ds.id] = !g.fold[ds.id];\n        this._render();\n        return;\n      }",
    "      case 'fold': g.fold[ds.id] = !g.fold[ds.id]; this._render(); return;")],

  // 1.0.9.88 模考草稿 + 错题快筛新增 6 组变异
  ['变异27：草稿键退回 xigai_review_v1（破坏独立键）', () => mut('utils/mock.js', "const DRAFT_KEY = 'xigai_mock_draft_v1';", "const DRAFT_KEY = 'xigai_review_v1';")],
  ['变异28：loadDraft 去掉 fail-closed 结构校验', () => mut('utils/mock.js', 'return isValidDraft(d) ? d : null;', 'return d;')],
  ['变异29：_gradeMock 交卷漏清草稿', () => mut('index.js', 'M.gradeMockExam(this.S, this.uiMock);\n    this._clearMockDraft();', 'M.gradeMockExam(this.S, this.uiMock);')],
  ['变异30：buildWrong total 退回筛选后计数', () => mut('utils/views.js', 'total: ids.length, due: due.length,', 'total: list.length, due: due.length,')],
  ['变异31：错题单题重做退回全量模式', () => mut('index.js', "this.ui.quizModeLabel = '错题单题重做';", "this.ui.quizModeLabel = '练习';")],
  ['变异32：仅看未归因开关失效', () => mut('index.js', "case 'wrongFilterToggle': this.ui.wrongUnattributed = !this.ui.wrongUnattributed; this._render(); return;", "case 'wrongFilterToggle': this._render(); return;")],

  // 1.0.9.88-rework-1 退出丢草稿与深层校验新增 3 组变异
  ['变异33：onUnload 去掉草稿冲刷', () => mut('index.js', 'onUnload() { this._saveMockDraft(false); this._clearTimers(); theme.unmount(this); },', 'onUnload() { this._clearTimers(); theme.unmount(this); },')],
  ['变异34：_startMock 开考未即时落盘', () => mut('index.js', 'this._startMockClock();\n    this._saveMockDraft(false);\n    this._render();', 'this._startMockClock();\n    this._render();')],
  ['变异35：isValidDraft 去掉深层类型校验', () => mut('utils/mock.js', 'if (!pickOk || !textOk || !flagsOk) return false;', '')],

  // 1.0.9.89 入口权限守卫 + 1.1.0.5 单一真源迁移新增 3 组变异
  ['变异36：onLoad 去掉 canOpenReview 守卫', () => mut('index.js', 'if (!(app && app.canOpenReview && app.canOpenReview())) {', 'if (false) {')],
  ['变异37：onLoad 守卫提示语回退旧口径', () => mut('index.js', '仅已授权账号可进入自习室', '仅本人账号可进入自习室')],
  ['变异38：onLoad 守卫 navigateBack 失败不回首页', () => mut('index.js', "wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/home/index' }) });", 'wx.navigateBack({});')],

  // 1.0.9.91 每日巡检折叠态与单题统计复位新增 5 组变异
  ['变异39：_clearGenAnswer 漏清 fold', () => mut('index.js', 'this.uiGen.revealed = {}; this.uiGen.checked = {}; this.uiGen.fold = {}; this.uiGen.grade = null;', 'this.uiGen.revealed = {}; this.uiGen.checked = {}; this.uiGen.grade = null;')],
  ['变异40：gReshuffleOptions 漏清 fold', () => mut('utils/gen.js', 'uiGen.pick = {}; uiGen.submitted = false; uiGen.revealed = {}; uiGen.checked = {}; uiGen.fold = {}; uiGen.grade = null;', 'uiGen.pick = {}; uiGen.submitted = false; uiGen.revealed = {}; uiGen.checked = {}; uiGen.grade = null;')],
  ['变异41：单选 pick 反选取消不删 fold', () => mut('index.js', 'g.pick[q.id] = []; g.revealed[q.id] = false; delete g.fold[q.id];', 'g.pick[q.id] = []; g.revealed[q.id] = false;')],
  ['变异42：单选 pick 改选不复位 fold', () => mut('index.js', 'g.pick[q.id] = [ch]; g.revealed[q.id] = true; g.fold[q.id] = false;', 'g.pick[q.id] = [ch]; g.revealed[q.id] = true;')],
  ['变异43：searchHit 直达单题漏重置本组统计', () => mut('index.js', "this.ui.qCorrect = null; this.ui.sessionRight = 0; this.ui.sessionTotal = 0;\n          this.ui.quizModeLabel = '秒搜直达单题';", "this.ui.qCorrect = null;\n          this.ui.quizModeLabel = '秒搜直达单题';")],

  // 1.0.9.92 方案3 标星收藏夹 + 备份恢复新增 4 组变异
  ['变异44：core.js normState 去掉 stars 向后兼容补齐', () => mut('utils/core.js', "s.stars = Object.assign({}, (o && o.stars) || {});", '')],
  ['变异45：stars.js parseBackupText 去掉严格结构校验', () => mut('utils/stars.js', 'if (!validStateShape(parsed.state)) return null;', '')],
  ['变异46：stars.js toggleStar 取消反选', () => mut('utils/stars.js', 'if (S.stars[key] === true) { delete S.stars[key]; return false; }', 'S.stars[key] = true; return true;')],
  ['变异47：views.js buildCards 去掉仅看已标星快筛', () => mut('utils/views.js', "if (ui.cardStarOnly) list = list.filter(function (c) { return ST.isStarred(S, ST.starKey('c', c.id)); });", '')],

  // 1.0.9.92-rework-1 暗卷实跑 6 处缺陷整改新增 6 组变异
  ['变异48：quiz.js 去掉 MODE_LABEL.starred', () => mut('utils/quiz.js', "  starred: '标星速刷'\n", '')],
  ['变异49：quiz.js startSessionPool 去掉 starred 过滤', () => mut('utils/quiz.js', "  if (mode === 'starred') pool = pool.filter(function (q) { return !!(S && S.stars && S.stars['q:' + q.id] === true); });\n", '')],
  ['变异50：_startStarredSession 退回自建 qList', () => mut('index.js', "    return this._startSession('starred', 'ALL', 'ALL', 'ALL');", "    this.ui.qList = ST.starredQuestionIds(this.S); this.ui.qIndex = 0; this.ui.quizMode = 'starred'; this.ui.quizModeLabel = '标星速刷'; this._switch('quiz'); return true;")],
  ['变异51：_openCards 漏复位 cardStarOnly', () => mut('index.js', "    this.ui.cardKw = kw || '';\n    this.ui.cardStarOnly = false;", "    this.ui.cardKw = kw || '';")],
  ['变异52：starGo 退回只置 cardStarOnly 不清旧筛选', () => mut('index.js', "case 'starGo': this._openCards('ALL', ''); this.ui.cardStarOnly = true; this._render(); return;", "case 'starGo': this.ui.cardStarOnly = true; this._switch('cards'); return;")],
  ['变异53：backupRestore 漏清计时器', () => mut('index.js', '        this._clearMockDraft();\n        this._clearTimers();', '        this._clearMockDraft();')],

  // 1.0.9.93 每日巡检 4 处缺陷修复新增 7 组变异
  ['变异54：searchHit 跳重点论断漏复位 claimStarOnly', () => mut('index.js',
    "          if (a.visualTab === 'claims' || a.claimsCh) this.ui.claimStarOnly = false;\n", '')],
  ['变异55：_startSession 漏回写 quizCh', () => mut('index.js',
    "    this.ui.quizCh = ch || 'ALL'; this.ui.quizType = type || 'ALL'; this.ui.quizLevel = level || 'ALL';\n",
    "    this.ui.quizType = type || 'ALL'; this.ui.quizLevel = level || 'ALL';\n")],
  ['变异56：_startSession 漏回写 quizType', () => mut('index.js',
    "    this.ui.quizCh = ch || 'ALL'; this.ui.quizType = type || 'ALL'; this.ui.quizLevel = level || 'ALL';\n",
    "    this.ui.quizCh = ch || 'ALL'; this.ui.quizLevel = level || 'ALL';\n")],
  ['变异57：_startSession 漏回写 quizLevel', () => mut('index.js',
    "    this.ui.quizCh = ch || 'ALL'; this.ui.quizType = type || 'ALL'; this.ui.quizLevel = level || 'ALL';\n",
    "    this.ui.quizCh = ch || 'ALL'; this.ui.quizType = type || 'ALL';\n")],
  ['变异58：validStateShape 漏检 options 元素类型', () => mut('utils/stars.js',
    "          && (s.options === undefined || (Array.isArray(s.options) && s.options.every(function (o) { return typeof o === 'string'; })))\n", '')],
  ['变异59：validStateShape 漏检 answer 类型', () => mut('utils/stars.js',
    "          && (s.answer === undefined || typeof s.answer === 'string');", '          && true;')],
  ['变异60：validStateShape 漏检 wrong[].reasons 元素类型', () => mut('utils/stars.js',
    "(x.reasons === undefined || (Array.isArray(x.reasons) && x.reasons.every(function (r) { return typeof r === 'string'; })))",
    '(x.reasons === undefined || Array.isArray(x.reasons))')],

  // 1.0.9.96 纯选择题收敛新增 8 组反向变异
  ['变异61：ACTIVE_TYPES 放回论述题', () => mut('data/index.js', "const ACTIVE_TYPES = ['single', 'multi'];", "const ACTIVE_TYPES = ['single', 'multi', 'essay'];")],
  ['变异62：QUESTIONS 出口漏过滤主观题', () => mut('data/index.js', 'const QUESTIONS = RAW_QUESTIONS.filter(function (q) { return isActiveType(q.type); });', 'const QUESTIONS = RAW_QUESTIONS;')],
  ['变异63：GEN_POOL 放回主观题', () => mut('data/index.js', 'const GEN_POOL = GEN_QUESTIONS.filter(function (q) { return isActiveType(q.type); });', "const GEN_POOL = GEN_QUESTIONS.filter(function (q) { return ['single', 'multi', 'essay', 'material', 'composition'].indexOf(q.type) >= 0; });")],
  ['变异64：TYPE_LABEL 放回主观题筛选项', () => mut('data/meta.js', 'const TYPE_LABEL = { single:"单选题（客观）", multi:"多选题（客观）" };', 'const TYPE_LABEL = { single:"单选题（客观）", multi:"多选题（客观）", essay:"论述题（主观）" };')],
  ['变异65：allActivePool 类似题漏 isActiveType 过滤', () => mut('utils/core.js', 'D.GEN_QUESTIONS.filter(function (g) { return D.isActiveType(g.type); })', 'D.GEN_QUESTIONS')],
  ['变异66：模拟卷 PLAN 放回主观题', () => mut('utils/mock.js', "const PLAN = [['single', 12], ['multi', 8]];", "const PLAN = [['single', 12], ['multi', 8], ['essay', 1], ['material', 1], ['composition', 1]];")],
  ['变异67：isValidDraft 漏非选择题守卫', () => mut('utils/mock.js', '|| !q || !D.isActiveType(q.type)) return false;', '|| !q) return false;')],
  ['变异68：views.js buildWrong 漏历史主观题 ID 过滤', () => mut('utils/views.js', 'const ids = C.activeStatIds(S, S.wrong);', 'const ids = Object.keys(S.wrong);')],

  // 1.0.9.96-rework-1 旧主观题向后兼容计数 2 组反向变异
  ['变异69：stars.js starCount 退回统计全部 true 键（幽灵标星数）', () => mut('utils/stars.js',
    "    return stars[k] === true && (k.indexOf('q:') !== 0 || C.isActiveQuestionId(k.slice(2)));",
    '    return stars[k] === true;')],
  ['变异70：views.js buildGen doneMem 退回统计全部已背键（分子超分母）', () => mut('utils/views.js',
    '    return S.gen.memorized[k] && q && D.isActiveType(q.type);',
    '    return S.gen.memorized[k];')]
];
console.log('── 反向变异自证（改坏必红）');
MUTANTS.forEach(([name, make]) => {
  let bad;
  try { bad = audit(make()).bad; } catch (e) { bad = [e.message]; }
  if (bad.length > 0) { pass++; console.log('  [OK] ' + name + '（抓到：' + bad[0] + '）'); }
  else { fail++; console.log('  [NG] ' + name + ' => 未捕获变异（假绿）'); }
});

console.log('===================================================');
console.log('门禁结果 通过=' + pass + ' 失败=' + fail);
if (fail > 0) process.exitCode = 1;
