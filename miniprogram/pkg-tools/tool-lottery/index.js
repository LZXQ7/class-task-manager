/**
 * 随机抽奖（2026-12-03 小工具）
 * ------------------------------------------------------------
 * 三合一数据源由共享组件 tool-source 提供；洗牌 / 不放回 / 复制文本全部走
 * utils/random-tools.js 的唯一真源。展示层用「高速滚动 + 指数减速定格」，
 * 不用大转盘（人多会糊、且要 canvas），3~100 人都看得清。
 *
 * ⚠️ 开抽前从组件实例同步取 items，避免 change 事件与点击同帧拿到旧数组；
 * ⚠️ 动画 timer 在 onUnload 收口，切页后不继续 setData（M3 静默失败）。
 */
const theme = require('../../utils/theme');
const rt = require('../utils/random-tools');

const COUNT_OPTS = [1, 2, 3, 5];
const ROUND_TAG_OPTS = ['一等奖', '二等奖', '三等奖', '幸运奖'];
const SLOW_DOWN = [90, 120, 170, 240, 330, 460];

Page({
  data: {
    tClass: theme.rootClass(),
    statusBarHeight: 20,
    classId: 0,
    sourceLabel: '',
    sourceItems: [],
    countOpts: COUNT_OPTS,
    drawCount: 1,
    countInput: '1',
    noRepeat: true,
    rolling: false,
    rollName: '准备开始',
    result: [],
    history: [],
    rounds: [],
    roundGroups: [],
    roundLabel: '',
    roundTagOpts: ROUND_TAG_OPTS,
    allRoundCount: 0,
    drawnIds: [],
    remaining: 0,
    stampText: '',
    hasResult: false,
    /* 2026-12-31 方案3：极速直出开关（默认关保留滚动仪式感）+ 剩余候选速查（页内态不落 storage） */
    fastDraw: false,
    remainingShow: false,
    remainingNames: []
  },

  onLoad(options) {
    theme.mount(this);
    const app = getApp();
    const id = Number((options || {}).classId) || 0;
    this.setData({
      classId: id,
      statusBarHeight: (app && app.globalData && app.globalData.statusBarHeight) || 20
    });
    const last = rt.readLast(rt.STORE_LOTTERY, id);
    if (last) {
      // 旧缓存无 rounds 时由扁平 history 平滑降级为单轮，不崩溃不丢状态（M5）
      const rounds = rt.normalizeLotteryRounds(last);
      const derived = rt.lotteryGroups(rounds);
      this.setData({
        // WXML 已改 wx:key="key"：恢复旧缓存 result 须补唯一 key，否则渲染键告警（M5）
        result: (last.result || []).map((w, i) => Object.assign({ key: 'cur_' + i }, w)),
        rounds,
        roundGroups: derived.groups,
        history: derived.history.length ? derived.history : (last.history || []),
        allRoundCount: rounds.length,
        drawnIds: last.drawnIds || [],
        remaining: Number(last.remaining) || 0,
        stampText: last.stampText || '',
        hasResult: !!(last.result && last.result.length)
      });
      // 记下缓存所属数据源：首次 onSourceChange 据此核对，防跨数据源恢复旧奖池（M5）
      this._restoredSourceLabel = String(last.sourceLabel || '');
    }
  },

  onUnload() {
    theme.unmount(this);
    this._stopRoll();
  },

  onBack() {
    wx.navigateBack();
  },

  onSourceChange(e) {
    const d = e && e.detail ? e.detail : {};
    // 切源时若正在滚动，先停掉在途定时器/开奖回调：否则旧源 setTimeout 仍会触发
    // _finishDraw，把旧奖池结果写进新数据源的缓存（M3 静默失败 / M5 跨源串池）。
    if (this.data.rolling) {
      this._stopRoll();
      this.setData({ rolling: false });
    }
    this.setData({ sourceItems: d.items || [], sourceLabel: d.label || '', remainingShow: false });
    // 2026-12-16：自定义区清空后 mode|label 不变，须靠 empty 标志判源失效（M5）
    const key = String(d.mode || '') + '|' + String(d.label || '') + '|' + (d.empty ? '0' : '1');
    // 数据源一变，上一份奖池/中奖记录立即失效：不让 A 班的已抽名单串到 B 班（M5）。
    // 首次 change 还要与 onLoad 恢复的缓存 sourceLabel 核对——此时 _sourceKey 还是空的，
    // 旧逻辑只比 _sourceKey 会放过缓存，导致别的数据源恢复的旧结果串进本源。
    const label = String(d.label || '');
    const cacheMismatch = !this._sourceKey && this._restoredSourceLabel != null
      && this._restoredSourceLabel !== label;
    // 2026-12-29 rework-1：反选/套用常用名单/模板等「同标识内容变更」由 d.reset 显式透传，
    // 与切源同源清空旧 result/rounds/drawnIds，杜绝同名候选被旧 drawnIds 锁死（M5）
    if ((this._sourceKey && this._sourceKey !== key) || cacheMismatch || !!d.reset) {
      this.setData({ result: [], history: [], rounds: [], roundGroups: [], roundLabel: '',
        allRoundCount: 0, drawnIds: [], remaining: 0, stampText: '', hasResult: false });
      // 2026-12-30 每日巡检缺陷3：内存态清空同步写空缓存，否则退出重进同 sourceLabel 源会复活旧 drawnIds/hasResult（M1/M5）
      rt.writeLast(rt.STORE_LOTTERY, this.data.classId, {
        result: [], history: [], rounds: [], drawnIds: [], remaining: 0, stampText: '', sourceLabel: label
      });
    }
    this._sourceKey = key;
    this._restoredSourceLabel = null; // 仅首次核对，之后一律以 _sourceKey 为准
    // 2026-12-13：名单增删/排除/恢复后按单一真源实时重算剩余，不再保留过期剩余数
    this._recomputeRemaining();
  },

  /** 剩余候选 = 当前名单扣除已抽 id（不放回口径）；sourceItems 与 drawnIds 是唯一真源（M1/M5） */
  _recomputeRemaining() {
    const items = this.data.sourceItems || [];
    const drawn = {};
    (this.data.drawnIds || []).forEach((id) => { drawn[String(id)] = true; });
    const left = this.data.noRepeat ? items.filter((it) => !drawn[String(it.id)]) : items.slice();
    this.setData({
      remaining: left.length,
      remainingNames: left.map((it) => String((it && it.name) || '')).filter(Boolean)
    });
  },

  /** 人数上限：与 − / ＋ 步进按钮同一口径，避免两套上限（M1） */
  _countMax() {
    return Math.min(20, Math.max(1, (this.data.sourceItems || []).length));
  },

  /** 编辑态字符串 → 权威整数：删空 / NaN / 超额一律收敛到 1 ~ max，并回写输入框文本 */
  _normalizeCount(raw) {
    const max = this._countMax();
    let n = parseInt(String(raw == null ? '' : raw).trim(), 10);
    if (!Number.isFinite(n) || n < 1) n = Number(this.data.drawCount) || 1;
    n = Math.min(max, Math.max(1, n));
    return { count: n, text: String(n) };
  },

  onCountTap(e) {
    if (this.data.rolling) return;
    const n = Number((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.n) || 0);
    if (n > 0) this.setData({ drawCount: n, countInput: String(n) });
  },

  onStep(e) {
    if (this.data.rolling) return;
    const dir = Number((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.dir) || 0);
    const next = Math.min(this._countMax(), Math.max(1, this.data.drawCount + dir));
    this.setData({ drawCount: next, countInput: String(next) });
  },

  /** 输入时只保存原始文本供「删空重填」，合法值同步权威 drawCount 让快捷标签高亮跟随 */
  onCountInput(e) {
    if (this.data.rolling) return;
    const raw = (e && e.detail && e.detail.value != null) ? String(e.detail.value) : '';
    const patch = { countInput: raw };
    const n = Number(raw);
    if (Number.isInteger(n) && n >= 1) patch.drawCount = Math.min(this._countMax(), n);
    this.setData(patch);
  },

  onCountBlur(e) {
    if (this.data.rolling) return;
    const raw = (e && e.detail && e.detail.value != null) ? e.detail.value : this.data.countInput;
    const v = this._normalizeCount(raw);
    this.setData({ drawCount: v.count, countInput: v.text });
  },

  onNoRepeatChange(e) {
    if (this.data.rolling) return;
    this.setData({ noRepeat: !!(e && e.detail && e.detail.value) }, () => this._recomputeRemaining());
  },

  /** 2026-12-31 方案3：极速直出开关（默认关） */
  onFastDrawChange(e) {
    if (this.data.rolling) return;
    this.setData({ fastDraw: !!(e && e.detail && e.detail.value) });
  },
  /** 2026-12-31 方案3：剩余候选 N 人折叠/展开（页内态，不落 storage） */
  onRemainingToggle() {
    this.setData({ remainingShow: !this.data.remainingShow });
  },
  /** 2026-12-31 方案3：单人弃权替补（仅替换本轮第 idx 位，原中奖者保留不放回标记） */
  onReplaceWinner(e) {
    if (this.data.rolling || !this.data.hasResult) return;
    const rawIdx = ((e && e.currentTarget && e.currentTarget.dataset) || {}).idx;
    const okIdx = rawIdx != null && rawIdx !== '' && typeof rawIdx !== 'boolean'
      && /^\d+$/.test(String(rawIdx).trim());
    const idx = okIdx ? Number(String(rawIdx).trim()) : -1;
    const inst = this.selectComponent('#toolSource');
    const items = (inst && inst.getItems()) || this.data.sourceItems || [];
    const res = rt.replaceLotteryWinner(this.data.rounds || [], this.data.drawnIds || [], items, this.data.noRepeat, idx);
    if (!res) {
      wx.showToast({ title: '剩余候选不足，无法替补', icon: 'none' });
      return;
    }
    const last = res.rounds[res.rounds.length - 1];
    const result = ((last && last.winners) || []).map((w, i) => Object.assign({ key: 'cur_' + i }, w));
    this.setData({
      result,
      rounds: res.rounds,
      roundGroups: res.groups,
      history: res.history,
      allRoundCount: res.rounds.length,
      drawnIds: res.drawnIds,
      remaining: res.remaining,
      hasResult: true
    }, () => {
      this._recomputeRemaining();
      rt.vibrate();
      rt.writeLast(rt.STORE_LOTTERY, this.data.classId, {
        result: this.data.result,
        history: this.data.history,
        rounds: this.data.rounds,
        drawnIds: this.data.drawnIds,
        remaining: this.data.remaining,
        stampText: this.data.stampText,
        sourceLabel: this.data.sourceLabel
      });
    });
    wx.showToast({ title: '已换一位：' + res.winner.name, icon: 'none' });
  },

  _stopRoll() {
    if (this._rollTimer) {
      clearInterval(this._rollTimer);
      this._rollTimer = null;
    }
    (this._timers || []).forEach(t => clearTimeout(t));
    this._timers = [];
  },

  onDraw() {
    if (this.data.rolling) return;
    const inst = this.selectComponent('#toolSource');
    const items = (inst && inst.getItems()) || this.data.sourceItems || [];
    if (!items.length) {
      wx.showToast({ title: '请先选好参与名单', icon: 'none' });
      return;
    }
    // 直接点「开始抽取」不经过 blur 也要兜住 0 / NaN / 超额（M3 静默失败防线）
    const v = this._normalizeCount(this.data.countInput);
    if (v.count !== this.data.drawCount || v.text !== this.data.countInput) {
      this.setData({ drawCount: v.count, countInput: v.text });
    }
    const drawn = {};
    this.data.drawnIds.forEach(id => { drawn[id] = true; });
    const pool = this.data.noRepeat ? items.filter(it => !drawn[it.id]) : items.slice();
    if (!pool.length) {
      wx.showToast({ title: '奖池已抽完，请先重置', icon: 'none' });
      return;
    }
    this._stopRoll();
    this.setData({ rolling: true, rollName: pool[0].name, hasResult: false });
    // 2026-12-31 方案3：极速直出跳过 SLOW_DOWN 滚动定时器直接定格（_finishDraw 内含轻震动）
    if (this.data.fastDraw) {
      this._finishDraw(items);
      return;
    }
    this._rollTimer = setInterval(() => {
      const p = pool.length ? pool : items;
      this.setData({ rollName: p[Math.floor(Math.random() * p.length)].name });
    }, 60);
    this._timers = [];
    let i = 0;
    const step = () => {
      if (i >= SLOW_DOWN.length) {
        this._stopRoll();
        this._finishDraw(items);
        return;
      }
      this._timers.push(setTimeout(step, SLOW_DOWN[i++]));
    };
    this._timers.push(setTimeout(step, 800));
  },

  _finishDraw(items) {
    const r = rt.pick(items, this.data.drawCount, this.data.noRepeat, this.data.drawnIds);
    if (!r.winners.length) {
      this.setData({ rolling: false });
      return;
    }
    const stamp = rt.stampNow();
    const drawnIds = this.data.noRepeat ? this.data.drawnIds.concat(r.winners.map(w => w.id)) : this.data.drawnIds;
    const rounds = rt.appendLotteryRound(this.data.rounds || [], {
      label: this.data.roundLabel, winners: r.winners, stamp
    });
    const derived = rt.lotteryGroups(rounds);
    this.setData({
      rolling: false,
      result: r.winners.map((w, i) => Object.assign({ key: 'cur_' + i }, w)),
      rounds,
      roundGroups: derived.groups,
      history: derived.history,
      allRoundCount: rounds.length,
      roundLabel: '',
      drawnIds,
      remaining: r.remaining,
      stampText: stamp,
      hasResult: true
    }, () => {
      this._recomputeRemaining();
      rt.vibrate();
      rt.writeLast(rt.STORE_LOTTERY, this.data.classId, {
        result: this.data.result,
        history: this.data.history,
        rounds: this.data.rounds,
        drawnIds: this.data.drawnIds,
        remaining: this.data.remaining,
        stampText: this.data.stampText,
        sourceLabel: this.data.sourceLabel
      });
    });
  },

  /** 重抽本轮：只退回本轮 winners（从 drawnIds 移出 + 弹出本轮历史），保留此前各轮与不放回约束。
   *  ⚠️ _finishDraw 用 winners.concat(oldHistory)，本轮历史在数组头部；派单口语「末条」= 逻辑上最后一轮。 */
  onRedraw() {
    if (this.data.rolling || !this.data.hasResult) return;
    const winners = this.data.result || [];
    if (!winners.length) return;
    // 精准弹出最新一整轮；自定义标签沿用，自动「第 N 轮」留空让下一轮按计数重编
    const popped = rt.popLastLotteryRound(this.data.rounds || []);
    const rounds = popped.rounds;
    const derived = rt.lotteryGroups(rounds);
    const last = popped.last;
    const roundLabel = last && last.label && !/^第\s*\d+\s*轮$/.test(last.label) ? last.label : '';
    // 退回口径与弹出轮次严格同源：以 last.winners 退 drawnIds，但弹出后剩余轮次仍含同人须保留其不放回标记（M5）
    const ids = {};
    ((last && last.winners) || []).forEach((w) => { ids[String(w.id)] = true; });
    const keepIds = {};
    rounds.forEach((rd) => ((rd && rd.winners) || []).forEach((w) => { keepIds[String(w.id)] = true; }));
    const drawnIds = (this.data.drawnIds || []).filter((id) => !ids[String(id)] || keepIds[String(id)]);
    const history = derived.history;
    this.setData({ drawnIds, history, rounds, roundGroups: derived.groups, roundLabel,
      allRoundCount: rounds.length, result: [], hasResult: false, stampText: '' }, () => {
      // 先落盘退回态：重抽动画途中退出也不会恢复到旧结果
      rt.writeLast(rt.STORE_LOTTERY, this.data.classId, {
        result: [], history, rounds, drawnIds, remaining: 0, stampText: '', sourceLabel: this.data.sourceLabel
      });
      this._recomputeRemaining();
      this.onDraw();
    });
  },

  onResetPool() {
    if (this.data.rolling) return;
    this.setData({ result: [], history: [], rounds: [], roundGroups: [], roundLabel: '',
      allRoundCount: 0, drawnIds: [], remaining: 0, stampText: '', hasResult: false, remainingShow: false }, () => this._recomputeRemaining());
    rt.writeLast(rt.STORE_LOTTERY, this.data.classId, {
      result: [], history: [], rounds: [], drawnIds: [], remaining: 0, stampText: '', sourceLabel: this.data.sourceLabel
    });
    wx.showToast({ title: '奖池已重置', icon: 'none' });
  },

  /** 预设奖项标签：再点同一枚取消，留空自动记为「第 N 轮」 */
  onRoundTagTap(e) {
    if (this.data.rolling) return;
    const tag = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.tag) || '');
    this.setData({ roundLabel: this.data.roundLabel === tag ? '' : tag });
  },

  onRoundLabelInput(e) {
    if (this.data.rolling) return;
    const raw = (e && e.detail && e.detail.value != null) ? String(e.detail.value) : '';
    this.setData({ roundLabel: raw.slice(0, 12) });
  },

  /** 复制全部中奖：按轮次正序导出整场完整清单（区分底部「复制结果」仅当轮） */
  onCopyAll() {
    const rounds = this.data.rounds || [];
    if (!rounds.length) {
      wx.showToast({ title: '还没有中奖记录', icon: 'none' });
      return;
    }
    rt.copyText(rt.lotterySummaryText(rounds, '随机抽奖中奖清单'));
  },

  onCopy() {
    if (!this.data.result.length) {
      wx.showToast({ title: '还没有抽奖结果', icon: 'none' });
      return;
    }
    rt.copyText(rt.lotteryText('随机抽奖结果', this.data.result, this.data.stampText));
  }
});
