/**
 * 自习室（习概期末复习助手完整复刻）独立按需分包主页面。
 * 12 个功能板块单页切换，setData 仅传当前视图最小字段；纯本地 wx Storage，零网络请求。
 */
const theme = require('../utils/theme');
const C = require('./utils/core');
const G = require('./utils/gen');
const Q = require('./utils/quiz');
const B = require('./utils/blitz');
const M = require('./utils/mock');
const E = require('./utils/extras');
const V = require('./utils/views');
const ST = require('./utils/stars');
const D = C.D;

function defaultUi() {
  return {
    view: 'home', visualTab: 'timeline', cardCh: 'ALL', cardLevel: 'ALL', cardKnown: 'ALL', cardKw: '', claimsCh: 'ALL',
    detailCh: null, tplOpen: null, cloze: false, clozeOpen: {}, openCards: {},
    quizMode: 'random', quizCh: 'ALL', quizType: 'ALL', quizLevel: 'ALL', scaffold: 1,
    qIndex: 0, qList: [], submitted: false, grading: false, selection: [], shortPoints: [],
    shortInput: '', rubricResult: null, qCorrect: null, sessionRight: 0, sessionTotal: 0, quizModeLabel: '练习',
    wrongCh: 'ALL', wrongFrom: 'ALL', wrongUnattributed: false,
    cardStarOnly: false, claimStarOnly: false
  };
}
function defaultUiBlitz() {
  return { active: false, list: [], idx: 0, combo: 0, maxCombo: 0, right: 0, times: [], picked: null, startAt: 0, leftMs: 15000 };
}
function defaultUiMock() {
  return { active: false, submitted: false, items: [], cur: 0, pick: {}, text: {}, flags: {}, leftSec: 5400, paused: false, report: null };
}

Page({
  data: {
    tClass: theme.rootClass(),
    statusBarHeight: 20,
    view: 'home',
    nav: [],
    metrics: {},
    searchShow: false, searchKw: '', searchResults: [],
    cheatShow: false, cheatText: '', backupShow: false, backupText: '', toast: ''
  },

  onLoad() {
    const app = getApp();
    /* 2027-01-01 card#1393：与「我的」页入口显隐 canReview 同源于 app.canOpenReview()。
       未授权账号经深链或异常路径直跳时友好提示并安全返回，navigateBack 失败回首页。 */
    if (!(app && app.canOpenReview && app.canOpenReview())) {
      this._denied = true;
      wx.showToast({ title: '仅已授权账号可进入自习室', icon: 'none' });
      wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/home/index' }) });
      return;
    }
    /* 冷启动缓存占位放行首帧后，auth 就绪异步复核；未授权立即提示并安全返回。
       页面已卸载或被拒则跳过，防泄漏。 */
    const g = app && app.globalData;
    if (g && !g.authChecked && typeof app.ready === 'function') {
      app.ready().then(() => {
        if (this._denied || this._unloaded) return;
        if (!(app.canOpenReview && app.canOpenReview())) {
          this._denied = true;
          this._clearTimers();
          wx.showToast({ title: '仅已授权账号可进入自习室', icon: 'none' });
          wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/home/index' }) });
        }
      }).catch((e) => console.error('[pkg-review] ready 复核失败', e));
    }
    theme.mount(this);
    this.S = C.loadState(wx);
    this.ui = defaultUi();
    this.uiGen = G.defaultUiGen();
    this.uiBlitz = defaultUiBlitz();
    this.uiMock = defaultUiMock();
    this._blitzTimer = null;
    this._mockTimer = null;
    this._draftTextAt = 0;
    this.mockDraft = M.loadDraft(wx);
    this.setData({ statusBarHeight: (app && app.globalData && app.globalData.statusBarHeight) || 20 });
    this._render();
  },
  onHide() { this._saveMockDraft(false); this._clearTimers(); },
  onShow() {
    if (this._denied || !this.ui) return;
    this._syncTimers();
  },
  onUnload() { this._saveMockDraft(false); this._clearTimers(); this._unloaded = true; theme.unmount(this); },
  onBack() { wx.navigateBack(); },
  _clearTimers() {
    if (this._blitzTimer) { clearInterval(this._blitzTimer); this._blitzTimer = null; }
    if (this._mockTimer) { clearInterval(this._mockTimer); this._mockTimer = null; }
  },
  _syncTimers() {
    const ub = this.uiBlitz, um = this.uiMock;
    if (this.ui.view === 'blitz' && ub && ub.active && ub.picked === null && ub.idx < ub.list.length) {
      this._startBlitzClock(false);
    }
    if (this.ui.view === 'mock' && um && um.active && !um.submitted && !um.paused && um.leftSec > 0) {
      this._startMockClock();
    }
  },

  _toast(msg) { wx.showToast({ title: String(msg || ''), icon: 'none' }); },
  _copy(text, okMsg) {
    wx.setClipboardData({ data: String(text || ''), success: () => this._toast(okMsg || '已复制到剪贴板') });
  },
  _render() {
    const v = this.ui.view;
    const now = Date.now();
    const patch = {
      view: v, nav: V.navOf(this.S, v, now), metrics: V.metricsOf(this.S, now),
      lockScroll: !!(this.data.searchShow || this.data.cheatShow || this.data.backupShow)
    };
    patch[v] = V.buildView(v, this.S, this.ui, this.uiGen, this.uiBlitz, this.uiMock, now);
    if (v === 'mock' && patch.mock.phase === 'intro' && this.mockDraft) {
      patch.mock.draft = M.draftSummary(this.mockDraft);
    }
    this.setData(patch);
  },
  _saveMockDraft(throttleText) {
    if (!this.uiMock || !this.uiMock.active || this.uiMock.submitted) return;
    const now = Date.now();
    if (throttleText && this._draftTextAt && now - this._draftTextAt < 400) return;
    this._draftTextAt = now;
    this.mockDraft = M.saveDraft(wx, this.uiMock, now);
  },
  _clearMockDraft() {
    M.clearDraft(wx);
    this.mockDraft = null;
    this._draftTextAt = 0;
  },
  _switch(v) {
    if (v !== 'mock' && this.uiMock && this.uiMock.active && !this.uiMock.submitted) this._saveMockDraft(false);
    if (v !== 'blitz') { if (this._blitzTimer) { clearInterval(this._blitzTimer); this._blitzTimer = null; } }
    if (v !== 'mock') { if (this._mockTimer) { clearInterval(this._mockTimer); this._mockTimer = null; } }
    this.ui.view = v;
    this._syncTimers();
    this._render();
  },
  _openCards(ch, kw) {
    this.ui.cardCh = ch || 'ALL';
    this.ui.cardLevel = 'ALL';
    this.ui.cardKnown = 'ALL';
    this.ui.cardKw = kw || '';
    this.ui.cardStarOnly = false;
    this._switch('cards');
  },
  _startSession(mode, ch, type, level) {
    const res = Q.startSessionPool(this.S, mode, ch, type, level);
    if (!res) { this._toast('该条件下暂无题目，请放宽筛选'); return false; }
    this.ui.qList = res.ids; this.ui.qIndex = 0; this.ui.submitted = false; this.ui.grading = false;
    this.ui.selection = []; this.ui.shortPoints = []; this.ui.shortInput = ''; this.ui.rubricResult = null;
    this.ui.qCorrect = null; this.ui.sessionRight = 0; this.ui.sessionTotal = 0;
    this.ui.quizMode = mode; this.ui.quizModeLabel = res.modeLabel;
    // 2026-12-29 每日巡检：回写实际生效的组卷筛选，跨入口「再来一组」不串题（M1/M5）
    this.ui.quizCh = ch || 'ALL'; this.ui.quizType = type || 'ALL'; this.ui.quizLevel = level || 'ALL';
    this._switch('quiz');
    return true;
  },
  _nextQuestion() {
    this.ui.qIndex++; this.ui.submitted = false; this.ui.grading = false; this.ui.selection = [];
    this.ui.shortPoints = []; this.ui.shortInput = ''; this.ui.rubricResult = null; this.ui.qCorrect = null;
    this._render();
  },
  /** 2026-12-28 方案3：标星集一键进入练习场速刷（与下拉开练/quizAgain 同源 startSessionPool） */
  _startStarredSession() {
    if (!ST.starredQuestionIds(this.S).length) { this._toast('还没有标星的题目，先在练习场点 ☆ 标星'); return false; }
    return this._startSession('starred', 'ALL', 'ALL', 'ALL');
  },

  /* ---------------- 统一点击分发 ---------------- */
  onTap(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const act = ds.act || '';
    switch (act) {
      case 'nav': this._switch(ds.id || 'home'); return;
      case 'go': this._switch(ds.to || 'home'); return;
      case 'search': {
        this.setData({ searchShow: true, searchKw: '', searchResults: E.searchAll('') });
        return;
      }
      case 'closeSearch': this.setData({ searchShow: false }); return;
      case 'searchHit': {
        const hits = this.data.searchResults || [];
        const h = hits[Number(ds.i) || 0];
        if (!h) return;
        const a = h.action || {};
        this.setData({ searchShow: false });
        if (a.singleId) {
          this.ui.qList = [a.singleId]; this.ui.qIndex = 0; this.ui.submitted = false; this.ui.grading = false;
          this.ui.selection = []; this.ui.shortPoints = []; this.ui.shortInput = ''; this.ui.rubricResult = null;
          this.ui.qCorrect = null; this.ui.sessionRight = 0; this.ui.sessionTotal = 0;
          this.ui.quizModeLabel = '秒搜直达单题'; this._switch('quiz');
        } else if (a.view === 'cards') {
          this._openCards(a.cardCh || 'ALL', a.cardKw || '');
        } else {
          if (a.detailCh) this.ui.detailCh = a.detailCh;
          if (a.cardCh) this.ui.cardCh = a.cardCh;
          if (a.cardKw) this.ui.cardKw = a.cardKw;
          if (a.visualTab) this.ui.visualTab = a.visualTab;
          if (a.claimsCh) this.ui.claimsCh = a.claimsCh;
          // 2026-12-29 每日巡检：秒搜跳重点论断复位仅看已标星，防落地 0 条空屏（与 _openCards 同源 M1/M5）
          if (a.visualTab === 'claims' || a.claimsCh) this.ui.claimStarOnly = false;
          this._switch(a.view || 'home');
        }
        return;
      }
      case 'cheat': this.setData({ cheatShow: true, cheatText: E.buildCheatSheet(this.S) }); return;
      case 'closeCheat': this.setData({ cheatShow: false }); return;
      case 'copyCheat': this._copy(this.data.cheatText, '考前急救小抄已复制'); return;
      case 'reset': {
        wx.showModal({
          title: '重置学习记录', content: '确定清空本机全部复习进度、错题与归因记录吗？此操作不可撤销。',
          success: (r) => {
            if (r.confirm) {
              this.S = C.defaultState(); C.saveState(this.S, wx); this._clearMockDraft();
              this.ui = defaultUi(); this.uiGen = G.defaultUiGen(); this.uiBlitz = defaultUiBlitz(); this.uiMock = defaultUiMock();
              this._clearTimers(); this._render(); this._toast('已重置');
            }
          }
        });
        return;
      }
      case 'homeStep': this._startSession(ds.mode || 'quick'); return;
      case 'homeWeak': this.ui.detailCh = ds.id || null; this._switch('map'); return;
      case 'chPick': this.ui.detailCh = ds.id || null; this._render(); return;
      case 'chPractice': this._startSession('chapter', ds.id); return;
      case 'chCards': this._openCards(ds.id || 'ALL'); return;
      case 'chSeen': {
        const id = ds.id || this.ui.detailCh;
        if (!id) return;
        this.S.seen[id] = !this.S.seen[id]; C.saveState(this.S, wx);
        this._render(); this._toast(this.S.seen[id] ? '已标记学过' : '已取消标记');
        return;
      }
      case 'cardToggle': {
        const id = ds.id;
        this.ui.openCards[id] = !this.ui.openCards[id];
        this._render();
        return;
      }
      case 'cardKnown': {
        const id = ds.id;
        this.S.cardKnown[id] = !this.S.cardKnown[id]; C.saveState(this.S, wx);
        this._render();
        return;
      }
      case 'cardPracticeCh': this._startSession('chapter', ds.id); return;
      case 'cloze': {
        this.ui.cloze = !this.ui.cloze;
        this._render(); this._toast(this.ui.cloze ? '已开启遮词自测，点遮罩块揭晓' : '已关闭遮词模式');
        return;
      }
      case 'clozeReveal': {
        const key = ds.key;
        this.ui.clozeOpen[key] = !this.ui.clozeOpen[key];
        this._render();
        return;
      }
      case 'clozeAll': {
        const v = this.ui.view;
        let keys = [];
        if (v === 'cards') {
          (this.data.cards && this.data.cards.list || []).forEach((c) => {
            c.standard.forEach((s, i) => { if (s.cloze) keys.push('card_' + c.id + '_' + i); });
          });
        } else if (v === 'tpl') {
          (this.data.tpl && this.data.tpl.templates || []).forEach((t) => {
            t.points.forEach((segs, pi) => segs.forEach((s, i) => { if (s.cloze) keys.push('tpl_' + t.id + '_' + pi + '_' + i); }));
          });
          (this.data.tpl && this.data.tpl.claims || []).forEach((c) => {
            c.segs.forEach((s, i) => { if (s.cloze) keys.push('claim_' + c.idx + '_' + i); });
          });
        }
        const anyHidden = keys.some((k) => !this.ui.clozeOpen[k]);
        keys.forEach((k) => { this.ui.clozeOpen[k] = anyHidden; });
        this._render();
        return;
      }
      case 'vtab': this.ui.visualTab = ds.id || 'timeline'; this._render(); return;
      case 'tplToggle': this.ui.tplOpen = this.ui.tplOpen === ds.id ? null : ds.id; this._render(); return;
      case 'quizScaffold': this.ui.scaffold = Number(ds.n) || 1; this._render(); return;
      case 'quizStart': this._startSession(this.ui.quizMode, this.ui.quizCh, this.ui.quizType, this.ui.quizLevel); return;
      case 'opt': {
        if (this.ui.submitted) return;
        const i = Number(ds.i);
        const q = C.findAnyQuestion(this.ui.qList[this.ui.qIndex]);
        if (!q) return;
        if (q.type === 'multi') {
          const idx = this.ui.selection.indexOf(i);
          if (idx >= 0) this.ui.selection.splice(idx, 1); else this.ui.selection.push(i);
        } else this.ui.selection = [i];
        this._render();
        return;
      }
      case 'quizSubmit': {
        if (this.ui.submitted) return;
        const q = C.findAnyQuestion(this.ui.qList[this.ui.qIndex]);
        if (!q) return;
        if ((q.type === 'single' || q.type === 'multi') && !this.ui.selection.length) {
          this._toast('请先选择答案再提交'); return;
        }
        const r = Q.submitQuiz(this.S, q, this.ui);
        C.saveState(this.S, wx);
        this._render();
        this._toast(r.grading ? '已自动检测得分术语（命中率 ' + r.hitRate + '%），可勾选微调后确认自评'
          : (r.ok ? '答对了，已按考前自适应曲线排期' : '已收进统一错题本，记得做三问归因'));
        return;
      }
      case 'quizCheckPoint': {
        const i = Number(ds.i);
        const idx = this.ui.shortPoints.indexOf(i);
        if (idx >= 0) this.ui.shortPoints.splice(idx, 1); else this.ui.shortPoints.push(i);
        this._render();
        return;
      }
      case 'quizGradeShort': {
        if (!this.ui.grading) return;
        const q = C.findAnyQuestion(this.ui.qList[this.ui.qIndex]);
        if (!q) return;
        const ok = Q.finalizeQuiz(this.S, q, this.ui.shortPoints.length >= Math.ceil((q.answerText || []).length * 0.6), this.ui);
        C.saveState(this.S, wx);
        this._render();
        this._toast(ok ? '自评通过，已按考前自适应曲线排期' : '已收进统一错题本');
        return;
      }
      case 'quizNext': case 'quizSkip': this._nextQuestion(); return;
      case 'quizMarkShaky': {
        const q = C.findAnyQuestion(this.ui.qList[this.ui.qIndex]);
        if (q && C.markShaky(this.S, q.id)) { C.saveState(this.S, wx); this._render(); this._toast('已标为「靠猜/不太稳」，6 小时后将优先回访'); }
        return;
      }
      case 'quizToCard': {
        const q = C.findAnyQuestion(this.ui.qList[this.ui.qIndex]);
        if (q) this._openCards(q.ch);
        return;
      }
      case 'quizAgain': this._startSession(this.ui.quizMode, this.ui.quizCh, this.ui.quizType, this.ui.quizLevel); return;
      case 'quizGoWrong': this._switch('wrong'); return;
      case 'quizGoProgress': this._switch('progress'); return;
      case 'wrongPractice': this._startSession('wrong'); return;
      case 'wrongRedoOne': {
        const id = ds.id;
        if (!id || !C.findAnyQuestion(id)) return;
        this.ui.qList = [id]; this.ui.qIndex = 0; this.ui.submitted = false; this.ui.grading = false;
        this.ui.selection = []; this.ui.shortPoints = []; this.ui.shortInput = ''; this.ui.rubricResult = null;
        this.ui.qCorrect = null; this.ui.sessionRight = 0; this.ui.sessionTotal = 0; this.ui.quizModeLabel = '错题单题重做';
        this._switch('quiz');
        return;
      }
      case 'wrongFilterToggle': this.ui.wrongUnattributed = !this.ui.wrongUnattributed; this._render(); return;
      case 'wrongRemove': {
        const id = ds.id;
        if (id && this.S.wrong[id]) { delete this.S.wrong[id]; C.saveState(this.S, wx); this._render(); this._toast('已移出错题本'); }
        return;
      }
      case 'heat': this.ui.detailCh = ds.id || null; this._switch('map'); return;
      case 'weakPractice': {
        const ids = (this.data.progress && this.data.progress.weak || []).slice(0, 3).map((x) => x.id);
        const pool = C.shuffle(D.QUESTIONS.filter((q) => ids.indexOf(q.ch) >= 0));
        if (!pool.length) { this._toast('该条件下暂无题目'); return; }
        this.ui.qList = pool.map((q) => q.id); this.ui.qIndex = 0; this.ui.submitted = false; this.ui.grading = false;
        this.ui.selection = []; this.ui.shortPoints = []; this.ui.shortInput = ''; this.ui.rubricResult = null;
        this.ui.qCorrect = null; this.ui.sessionRight = 0; this.ui.sessionTotal = 0; this.ui.quizModeLabel = '最弱三章专练';
        this._switch('quiz');
        return;
      }
      case 'duePractice': this._startSession('due'); return;
      case 'bzStart': this._startBlitz(Number(ds.count) || 10); return;
      case 'bzCh': this._pickBlitz(ds.id || '__TIMEOUT__'); return;
      case 'bzNext': {
        this.uiBlitz.idx++; this.uiBlitz.picked = null;
        if (this.uiBlitz.idx < this.uiBlitz.list.length) this._startBlitzClock(true);
        else { if (this._blitzTimer) { clearInterval(this._blitzTimer); this._blitzTimer = null; } }
        this._render();
        return;
      }
      case 'bzStop': if (this._blitzTimer) { clearInterval(this._blitzTimer); this._blitzTimer = null; } this.uiBlitz.active = false; this._render(); return;
      case 'bzAgain': this._startBlitz(10); return;
      case 'mockResume': {
        const restored = this.mockDraft && M.restoreMockFromDraft(this.mockDraft);
        if (!restored) { this._clearMockDraft(); this._render(); this._toast('草稿已失效，请重新组卷'); return; }
        this.uiMock = restored;
        this._clearMockDraft();
        if (!this.uiMock.paused) this._startMockClock();
        this._saveMockDraft(false);
        this._render();
        return;
      }
      case 'mockDiscard': this._clearMockDraft(); this._render(); this._toast('已放弃草稿，可重新组卷'); return;
      case 'mockStart': this._startMock(); return;
      case 'mockNew': this._startMock(); return;
      case 'mockPause':
        this.uiMock.paused = !this.uiMock.paused;
        if (this.uiMock.paused) { if (this._mockTimer) { clearInterval(this._mockTimer); this._mockTimer = null; } }
        else this._startMockClock();
        this._saveMockDraft(false);
        this._render(); return;
      case 'mockSubmit':
        wx.showModal({
          title: '交卷评分', content: '确定交卷并评分吗？',
          success: (r) => { if (r.confirm) this._gradeMock(); }
        });
        return;
      case 'mockExit': if (this._mockTimer) { clearInterval(this._mockTimer); this._mockTimer = null; } this._clearMockDraft(); this.uiMock.active = false; this._render(); return;
      case 'mockFlag': {
        const snap = this.uiMock.items[this.uiMock.cur];
        if (!snap) return;
        const q = G.gqById(snap.id);
        if (!q) return;
        this.uiMock.flags[q.id] = !this.uiMock.flags[q.id]; this._saveMockDraft(false); this._render(); return;
      }
      case 'mockPrev': if (this.uiMock.cur > 0) { this.uiMock.cur--; this._saveMockDraft(false); this._render(); } return;
      case 'mockNext': if (this.uiMock.cur < this.uiMock.items.length - 1) { this.uiMock.cur++; this._saveMockDraft(false); this._render(); } return;
      case 'mockJump': this.uiMock.cur = Number(ds.i) || 0; this._saveMockDraft(false); this._render(); return;
      case 'mockOpt': {
        if (this.uiMock.submitted) return;
        const snap = this.uiMock.items[this.uiMock.cur];
        if (!snap) return;
        const q = G.gqById(snap.id);
        if (!q) return;
        const ch = ds.ch;
        if (q.type === 'single') this.uiMock.pick[q.id] = [ch];
        else {
          const a = this.uiMock.pick[q.id] || [];
          this.uiMock.pick[q.id] = a.indexOf(ch) >= 0 ? a.filter((x) => x !== ch) : a.concat([ch]);
        }
        this._saveMockDraft(false);
        this._render();
        return;
      }
      case 'mockSyncWrong': {
        const ids = (this.uiMock.report && this.uiMock.report.wrongIds) || [];
        ids.forEach((id) => C.recordOutcome(this.S, id, false, { fromGen: true }));
        C.saveState(this.S, wx);
        if (this._mockTimer) { clearInterval(this._mockTimer); this._mockTimer = null; }
        this.uiMock.active = false;
        this._switch('wrong'); this._toast('已将 ' + ids.length + ' 道错题同步进「错题回顾」');
        return;
      }
      case 'gen': this._genTap(ds); return;
      /* 2026-12-28 方案3：标星收藏夹 + 本机进度备份/恢复 */
      case 'star': {
        const key = String(ds.key || '');
        if (!key) return;
        const on = ST.toggleStar(this.S, key);
        C.saveState(this.S, wx);
        this._render();
        this._toast(on ? '已标星' : '已取消标星');
        return;
      }
      case 'cardStarOnly': this.ui.cardStarOnly = !this.ui.cardStarOnly; this._render(); return;
      case 'claimStarOnly': this.ui.claimStarOnly = !this.ui.claimStarOnly; this._render(); return;
      case 'starPractice': this._startStarredSession(); return;
      case 'starGo': this._openCards('ALL', ''); this.ui.cardStarOnly = true; this._render(); return;
      case 'backup':
        this.setData({ backupShow: true, backupText: ST.buildBackupText(this.S) }, () => this._render());
        return;
      case 'closeBackup': this.setData({ backupShow: false }, () => this._render()); return;
      case 'backupCopy': this._copy(this.data.backupText || ST.buildBackupText(this.S), '备份文本已复制'); return;
      case 'backupRestore': {
        const parsed = ST.parseBackupText(this.data.backupText);
        if (!parsed) { this._toast('备份内容格式不正确，未覆盖现有进度'); return; }
        this.S = parsed;
        C.saveState(this.S, wx);
        this._clearMockDraft();
        this._clearTimers();
        this.ui = defaultUi(); this.uiGen = G.defaultUiGen(); this.uiBlitz = defaultUiBlitz(); this.uiMock = defaultUiMock();
        this.setData({ backupShow: false }, () => { this._render(); this._toast('学习进度已完整恢复'); });
        return;
      }
      default: return;
    }
  },

  /* ---------------- 统一输入 / 选择器 ---------------- */
  onInput(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const val = String((e && e.detail && e.detail.value) || '');
    switch (ds.act) {
      case 'searchInput': this.setData({ searchKw: val, searchResults: E.searchAll(val) }); return;
      case 'cardKw': this.ui.cardKw = val; this._render(); return;
      case 'backupText': this.setData({ backupText: val }); return;
      case 'quizShort': this.ui.shortInput = val; return;
      case 'genKw': this.uiGen.kw = val.trim(); this._render(); return;
      case 'genText': {
        const id = ds.id;
        this.uiGen.text[id] = val;
        return;
      }
      case 'mockText': {
        const snap = this.uiMock.items[this.uiMock.cur];
        if (!snap) return;
        const q = G.gqById(snap.id);
        if (!q) return;
        this.uiMock.text[q.id] = val;
        this._saveMockDraft(true);
        return;
      }
      case 'wrongReason': {
        const id = ds.id, ri = Number(ds.ri);
        const w = this.S.wrong[id];
        if (!w) return;
        w.reasons = w.reasons || ['', '', '']; w.reasons[ri] = val;
        C.saveState(this.S, wx);
        return;
      }
      default: return;
    }
  },
  _optByPath(path) {
    return String(path || '').split('.').reduce((o, k) => (o == null ? null : o[k]), this.data);
  },
  onPicker(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const idx = Number((e && e.detail && e.detail.value));
    const opts = this._optByPath(ds.opt);
    if (!Array.isArray(opts) || !Number.isInteger(idx) || idx < 0 || idx >= opts.length) return;
    const hit = opts[idx] || {};
    const val = (ds.act === 'genField' && ds.field === 'batchNo') ? hit.no : hit.value;
    if (val === undefined || val === null) return;
    switch (ds.act) {
      case 'cardCh': this.ui.cardCh = String(val); this._render(); return;
      case 'cardLevel': this.ui.cardLevel = String(val); this._render(); return;
      case 'cardKnown': this.ui.cardKnown = String(val); this._render(); return;
      case 'wrongCh': this.ui.wrongCh = String(val); this._render(); return;
      case 'wrongFrom': this.ui.wrongFrom = String(val); this._render(); return;
      case 'claimsCh': this.ui.claimsCh = String(val); this._render(); return;
      case 'quizField': this.ui[ds.field] = String(val); this._render(); return;
      case 'genField': {
        const f = ds.field;
        if (f === 'count') this.uiGen.count = Number(val) || 10;
        else if (f === 'optShuffle') this.uiGen.optShuffle = String(val) === '1';
        else if (f === 'groupShuffle') this.uiGen.groupShuffle = String(val) === '1';
        else if (f === 'batchNo') { this.uiGen.batchNo = Number(val); this._clearGenAnswer(); }
        else this.uiGen[f] = String(val);
        this._render();
        return;
      }
      default: return;
    }
  },
  _clearGenAnswer() {
    this.uiGen.submitted = false; this.uiGen.pick = {}; this.uiGen.text = {};
    this.uiGen.revealed = {}; this.uiGen.checked = {}; this.uiGen.fold = {}; this.uiGen.grade = null;
  },

  /* ---------------- 定位闪电战 ---------------- */
  _startBlitz(count) {
    if (this._blitzTimer) { clearInterval(this._blitzTimer); this._blitzTimer = null; }
    const r = B.startBlitz(count);
    this.uiBlitz = {
      active: true, list: r.list, idx: 0, combo: 0, maxCombo: 0, right: 0,
      times: [], picked: null, startAt: Date.now(), leftMs: 15000
    };
    this._startBlitzClock(true);
    this._render();
  },
  _startBlitzClock(reset) {
    if (this._blitzTimer) { clearInterval(this._blitzTimer); this._blitzTimer = null; }
    if (reset !== false) this.uiBlitz.leftMs = 15000;
    this.uiBlitz.startAt = Date.now() - (15000 - this.uiBlitz.leftMs);
    this._blitzTimer = setInterval(() => {
      if (!this.uiBlitz.active || this.uiBlitz.picked !== null || this.ui.view !== 'blitz' || this.uiBlitz.idx >= this.uiBlitz.list.length) {
        clearInterval(this._blitzTimer); this._blitzTimer = null; return;
      }
      this.uiBlitz.leftMs = Math.max(0, 15000 - (Date.now() - this.uiBlitz.startAt));
      this.setData({
        'blitz.leftMs': this.uiBlitz.leftMs,
        'blitz.leftSecText': (this.uiBlitz.leftMs / 1000).toFixed(1) + 's',
        'blitz.barPct': Math.round(this.uiBlitz.leftMs / 15000 * 100)
      });
      if (this.uiBlitz.leftMs <= 0) { clearInterval(this._blitzTimer); this._blitzTimer = null; this._pickBlitz('__TIMEOUT__'); }
    }, 100);
  },
  _pickBlitz(chId) {
    if (this.uiBlitz.picked !== null) return;
    if (this._blitzTimer) { clearInterval(this._blitzTimer); this._blitzTimer = null; }
    const r = B.pickBlitz(this.S, this.uiBlitz, chId);
    if (!r) return;
    C.saveState(this.S, wx);
    this._render();
  },

  /* ---------------- 全真模拟考 ---------------- */
  _startMockClock() {
    if (this._mockTimer) { clearInterval(this._mockTimer); this._mockTimer = null; }
    this._mockTimer = setInterval(() => {
      if (!this.uiMock.active || this.uiMock.submitted || this.uiMock.paused) return;
      this.uiMock.leftSec = Math.max(0, this.uiMock.leftSec - 1);
      this.setData({ 'mock.clock': M.fmtClock(this.uiMock.leftSec) });
      if (this.uiMock.leftSec === 0) { clearInterval(this._mockTimer); this._mockTimer = null; this._gradeMock(); this._toast('考试时间到，已自动交卷！'); }
    }, 1000);
  },
  _startMock() {
    if (this._mockTimer) { clearInterval(this._mockTimer); this._mockTimer = null; }
    this._clearMockDraft();
    this.uiMock = {
      active: true, submitted: false, items: M.startMockItems(this.S), cur: 0,
      pick: {}, text: {}, flags: {}, leftSec: 5400, paused: false, report: null
    };
    this._startMockClock();
    this._saveMockDraft(false);
    this._render();
    this._toast('全真模拟卷已生成（20 题，90 分钟），请开始作答！');
  },
  _gradeMock() {
    if (this._mockTimer) { clearInterval(this._mockTimer); this._mockTimer = null; }
    M.gradeMockExam(this.S, this.uiMock);
    this._clearMockDraft();
    this._render();
  },

  /* ---------------- 类似题生成器 ---------------- */
  _genTap(ds) {
    const op = ds.op || '';
    const g = this.uiGen, S = this.S;
    switch (op) {
      case 'mode': g.mode = ds.v; this._clearGenAnswer(); this._render(); return;
      case 'entry':
        g.entry = ds.v;
        if (g.entry === 'type') { g.topic = 'ALL'; g.tag = 'ALL'; g.kw = ''; }
        if (g.entry === 'knowledge') { g.type = 'ALL'; }
        this._render(); return;
      case 'generate': {
        const batch = G.generateBatch(S, g);
        if (!batch) { this._toast('该条件下暂无新题，请放宽筛选'); return; }
        C.saveState(S, wx); this._render(); this._toast('已生成第 ' + batch.no + ' 批，共 ' + batch.items.length + ' 道新题');
        return;
      }
      case 'clear': Object.assign(g, { type: 'ALL', topic: 'ALL', tag: 'ALL', kw: '', level: 'ALL' }); this._render(); return;
      case 'submit': {
        const b = G.gcurrentBatch(S, g); if (!b) return;
        const st = G.gLiveStat(b, g);
        g.submitted = true; g.grade = { right: st.right, total: st.total, pct: st.total ? Math.round(st.right / st.total * 100) : 100 };
        C.saveState(S, wx); this._render();
        this._toast('已提交的客观题 ' + st.done + ' / ' + st.total + '，答对 ' + st.right + ' 题');
        return;
      }
      case 'revealAll': { const b = G.gcurrentBatch(S, g); if (b) b.items.forEach((s) => { g.revealed[s.id] = true; g.fold[s.id] = false; }); this._render(); return; }
      case 'retry': this._clearGenAnswer(); this._render(); return;
      case 'toggleAll': {
        const b = G.gcurrentBatch(S, g); if (!b) return;
        const anyOpen = b.items.some((s) => !g.fold[s.id]);
        b.items.forEach((s) => { g.fold[s.id] = anyOpen; });
        this._render(); return;
      }
      case 'reshuffle': {
        const b = G.gReshuffleOptions(S, g);
        if (!b) { this._toast('请先生成一批题目'); return; }
        C.saveState(S, wx); this._render(); this._toast('已重新打乱本批选择题选项，答案已同步更新');
        return;
      }
      case 'exportQ': case 'exportA': {
        const text = G.gExportText(S, g, op === 'exportA');
        if (!text) { this._toast('请先生成一批题目'); return; }
        this._copy(text, op === 'exportA' ? '含解析版已复制' : '纯题目版已复制');
        return;
      }
      case 'pick': {
        const q = G.gqById(ds.id); if (!q || g.mode !== 'practice') return;
        if (q.type === 'multi' && g.checked[q.id]) return;
        const arr = g.pick[q.id] || [], ch = ds.ch;
        if (q.type === 'single') {
          if (arr.length === 1 && arr[0] === ch) { g.pick[q.id] = []; g.revealed[q.id] = false; delete g.fold[q.id]; }
          else {
            const snap = this._genSnapOf(q.id);
            g.pick[q.id] = [ch]; g.revealed[q.id] = true; g.fold[q.id] = false;
            const ok = G.gcorrect(q, snap, [ch]);
            C.recordOutcome(S, q.id, ok, { fromGen: true }); C.saveState(S, wx);
            if (!ok) this._toast('答错了，已自动同步至「错题回顾」');
          }
        } else {
          g.pick[q.id] = arr.indexOf(ch) >= 0 ? arr.filter((x) => x !== ch) : arr.concat([ch]);
        }
        this._render();
        return;
      }
      case 'submitone': {
        const q = G.gqById(ds.id); if (!q || q.type !== 'multi' || g.mode !== 'practice') return;
        if (!(g.pick[q.id] || []).length) { this._toast('请先勾选选项后再提交本题'); return; }
        g.checked[q.id] = true; g.fold[q.id] = false;
        const ok = G.gcorrect(q, this._genSnapOf(q.id), g.pick[q.id]);
        C.recordOutcome(S, q.id, ok, { fromGen: true }); C.saveState(S, wx);
        if (!ok) this._toast('多选答错，已自动同步至「错题回顾」');
        this._render();
        return;
      }
      case 'redo': {
        const id = ds.id;
        delete g.pick[id]; delete g.text[id]; delete g.checked[id]; delete g.revealed[id]; delete g.fold[id];
        this._render(); return;
      }
      case 'reveal': g.revealed[ds.id] = !g.revealed[ds.id]; this._render(); return;
      case 'fold': {
        const q = G.gqById(ds.id);
        const isObj = !!q && (q.type === 'single' || q.type === 'multi');
        const graded = g.mode === 'practice' && isObj && (q.type === 'multi'
          ? !!g.checked[q.id] : (g.pick[q.id] || []).length > 0 && !!g.revealed[q.id]);
        if (g.mode === 'practice' && isObj && !graded) g.revealed[ds.id] = !g.revealed[ds.id];
        else g.fold[ds.id] = !g.fold[ds.id];
        this._render();
        return;
      }
      case 'mem': {
        G.gensure(S); S.gen.memorized[ds.id] = !S.gen.memorized[ds.id];
        C.saveState(S, wx); this._render(); return;
      }
      default: return;
    }
  },
  _genSnapOf(id) {
    const b = G.gcurrentBatch(this.S, this.uiGen);
    return (b && b.items.find((s) => s.id === id)) || null;
  }
});
