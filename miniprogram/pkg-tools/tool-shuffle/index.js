/**
 * 随机排序（2026-12-03 小工具）
 * ------------------------------------------------------------
 * 顺序排队 / 均衡分组双模式，洗牌与均衡算法只认 utils/random-tools.js 的唯一真源。
 * 结果逐条可勾「已完成 / 已发言」，随最近一次结果一起存本地（切出微信再回来不丢）。
 */
const theme = require('../../utils/theme');
const rt = require('../utils/random-tools');

const OUTPUT_MODES = [
  { key: 'order', text: '顺序排队' },
  { key: 'group', text: '均衡分组' }
];
const GROUP_BY = [
  { key: 'count', text: '分成 N 组' },
  { key: 'size', text: '每组 N 人' }
];

Page({
  data: {
    tClass: theme.rootClass(),
    statusBarHeight: 20,
    classId: 0,
    sourceLabel: '',
    sourceItems: [],
    outputModes: OUTPUT_MODES,
    outputMode: 'order',
    groupByItems: GROUP_BY,
    groupBy: 'count',
    groupValue: '4',
    /* 2026-12-16 方案3：均衡分组常用预设胶囊（分成 N 组 / 每组 N 人） */
    groupCountPresets: [
      { key: '2', text: '2 组' }, { key: '3', text: '3 组' }, { key: '4', text: '4 组' },
      { key: '6', text: '6 组' }, { key: '8', text: '8 组' }
    ],
    groupSizePresets: [
      { key: '2', text: '2 人' }, { key: '3', text: '3 人' }, { key: '4', text: '4 人' },
      { key: '5', text: '5 人' }
    ],
    rows: [],
    groups: [],
    stampText: '',
    hasResult: false,
    /* 2026-12-13：进度与「只看未完成」只派生展示数组，不改底层 rows/groups 的序号与复制逻辑 */
    doneCount: 0,
    totalCount: 0,
    onlyUndone: false,
    rowsShown: [],
    groupsShown: [],
    /* 2026-12-23 方案3：组组长与跨组微调互换态（页内临时态，切名单/参数/重排自动复位） */
    leaderOn: false,
    swapMode: false,
    swapFirst: null,
    /* 2026-12-26 方案3：顺序排队现场叫号台（只读派生）+ 一步内存「撤销顺延」标签 */
    callout: null,
    deferUndoLabel: ''
  },

  onLoad(options) {
    theme.mount(this);
    const app = getApp();
    const id = Number((options || {}).classId) || 0;
    this.setData({
      classId: id,
      statusBarHeight: (app && app.globalData && app.globalData.statusBarHeight) || 20
    });
    const last = rt.readLast(rt.STORE_SHUFFLE, id);
    if (last) {
      this.setData({
        outputMode: last.outputMode || 'order',
        groupBy: last.groupBy || 'count',
        groupValue: String(last.groupValue || '4'),
        rows: last.rows || [],
        groups: last.groups || [],
        stampText: last.stampText || '',
        leaderOn: !!last.leaderOn,
        hasResult: !!(last.outputMode === 'group' ? (last.groups || []).length : (last.rows || []).length)
      }, () => this._recomputeProgress());
      // 2026-12-30 每日巡检缺陷3：记下缓存所属数据源，首次 onSourceChange 据此核对，
      // 防别的数据源恢复的旧数字范围 rows 串进本源；旧缓存无 sourceLabel 时留空平滑兼容（M5）
      this._restoredSourceLabel = last.sourceLabel ? String(last.sourceLabel) : '';
    }
  },

  onUnload() {
    theme.unmount(this);
  },

  onBack() {
    wx.navigateBack();
  },

  onSourceChange(e) {
    const d = e && e.detail ? e.detail : {};
    this.setData({ sourceItems: d.items || [], sourceLabel: d.label || '' });
    // 2026-12-16：自定义区清空后 mode|label 不变，须靠 empty 标志判源失效（M5）
    const key = String(d.mode || '') + '|' + String(d.label || '') + '|' + (d.empty ? '0' : '1');
    // 2026-12-30 每日巡检缺陷3：首次 change 与 onLoad 恢复缓存的 sourceLabel 核对（与抽奖同源），
    // 仅当旧缓存有非空 sourceLabel 且不等于当前 label 时判不匹配，平滑兼容无该字段老缓存（M5）
    const label = String(d.label || '');
    const cacheMismatch = !this._sourceKey && this._restoredSourceLabel
      && this._restoredSourceLabel !== label;
    // 2026-12-29 rework-1：反选/套用常用名单/模板由 d.reset 显式透传，与切源同源清空旧 rows/callout（M5）
    if ((this._sourceKey && this._sourceKey !== key) || cacheMismatch || !!d.reset) {
      // 切班/切组/切数据源：结果与过滤态一并复位，杜绝旧结果串到新名单（M5）
      this.setData({
        rows: [], groups: [], rowsShown: [], groupsShown: [],
        doneCount: 0, totalCount: 0, onlyUndone: false, stampText: '', hasResult: false,
        leaderOn: false, swapMode: false, swapFirst: null, callout: null
      });
      // 2026-12-30 每日巡检缺陷3：同步写空缓存，否则退出重进同数据源复活旧 rows（M1/M5）
      this._save();
      this._clearDefer();
    }
    this._sourceKey = key;
    this._restoredSourceLabel = null; // 仅首次核对，之后一律以 _sourceKey 为准
  },

  /** 进度与展示过滤从底层 rows/groups 派生，原序号 no/组序 title 与复制全文一字不动（M1/M5） */
  _recomputeProgress() {
    let total = 0, done = 0;
    if (this.data.outputMode === 'group') {
      (this.data.groups || []).forEach((g) => {
        (g.list || []).forEach((it) => { total++; if (it.done) done++; });
      });
    } else {
      total = (this.data.rows || []).length;
      done = (this.data.rows || []).filter((it) => it.done).length;
    }
    this.setData({ totalCount: total, doneCount: done }, () => this._syncShown());
    this._syncCallout();
  },

  /** 2026-12-26 方案3：现场叫号台只读派生态（与 rows / 进度 / 复制发群同源，单一真源） */
  _syncCallout() {
    const callout = this.data.outputMode === 'order' && this.data.hasResult
      ? rt.deriveOrderCallout(this.data.rows)
      : null;
    const stack = this._deferStack || [];
    this.setData({
      callout,
      deferUndoLabel: stack.length ? stack[stack.length - 1].name : ''
    });
  },
  /** 清撤回栈（切源/切模式/再排/重置勾选自动清，一步内存不落 storage） */
  _clearDefer() {
    this._deferStack = [];
    this.setData({ deferUndoLabel: '' });
  },
  /** 「完成并叫下一位」：把当前未完成项标 done，推进叫号台并写本地暂存 */
  onCalloutDone() {
    const c = this.data.callout;
    if (!c || !c.current || c.currentIdx < 0) return;
    const idx = c.currentIdx;
    const rows = (this.data.rows || []).map((it, i) => (i === idx ? Object.assign({}, it, { done: true }) : it));
    this._clearDefer();
    this.setData({ rows }, () => { this._recomputeProgress(); this._save(); });
    rt.vibrate();
  },
  /** 「暂缓顺延」：把当前未完成项移到未完成区队尾并重编 no，一键内存撤销 */
  onCalloutDefer() {
    const c = this.data.callout;
    if (!c || !c.current || c.currentIdx < 0 || c.remaining < 2) return;
    const rows = rt.deferOrderRow(this.data.rows, c.currentIdx);
    this._deferStack = [{ rows: (this.data.rows || []).slice(), name: c.current.name || '' }];
    this.setData({ rows }, () => { this._recomputeProgress(); this._save(); });
    rt.vibrate();
  },
  /** 一步内存「撤销顺延」：恢复顺延前的 rows 真源并写本地暂存 */
  onCalloutUndo() {
    const stack = this._deferStack || [];
    if (!stack.length) return;
    const prev = stack.pop();
    this._deferStack = stack;
    this.setData({ rows: prev.rows }, () => { this._recomputeProgress(); this._save(); });
  },

  _syncShown() {
    const only = !!this.data.onlyUndone;
    if (this.data.outputMode === 'group') {
      const first = this.data.swapFirst;
      const groupsShown = (this.data.groups || []).map((g, gi) => {
        const list = [];
        (g.list || []).forEach((it, ri) => {
          if (only && it.done) return;
          list.push(Object.assign({}, it, {
            _ri: ri,
            swapPending: !!(this.data.swapMode && first && first.gi === gi && first.ri === ri)
          }));
        });
        return Object.assign({}, g, { _gi: gi, list });
      });
      this.setData({ groupsShown });
    } else {
      const rowsShown = [];
      (this.data.rows || []).forEach((it, ri) => {
        if (only && it.done) return;
        rowsShown.push(Object.assign({}, it, { _ri: ri }));
      });
      this.setData({ rowsShown });
    }
  },

  onOnlyUndoneTap() {
    const next = !this.data.onlyUndone;
    // 开「只看未完成」时仅退出互换态（严格互斥，M5），不得改写 leaderOn
    // —— 否则按钮退回「抽组长」而列表仍标「（组长）」造成状态分裂（M5）。
    this.setData(next
      ? { onlyUndone: true, swapMode: false, swapFirst: null }
      : { onlyUndone: false }, () => this._syncShown());
  },

  /** 重置勾选：全部恢复未完成并写回本地暂存，刷新进度与展示过滤 */
  onRestoreChecks() {
    if (!this.data.hasResult) return;
    const apply = (arr) => (arr || []).map((it) => Object.assign({}, it, { done: false }));
    const patch = this.data.outputMode === 'group'
      ? { groups: (this.data.groups || []).map((g) => Object.assign({}, g, { list: apply(g.list) })) }
      : { rows: apply(this.data.rows) };
    this._clearDefer();
    this.setData(patch, () => { this._recomputeProgress(); this._save(); });
    wx.showToast({ title: '已重置勾选', icon: 'none' });
  },

  onOutputChange(e) {
    const key = (e && e.detail && e.detail.key) || 'order';
    if (key === this.data.outputMode) return;
    this.setData({
      outputMode: key, rows: [], groups: [], rowsShown: [], groupsShown: [],
      doneCount: 0, totalCount: 0, onlyUndone: false, stampText: '', hasResult: false,
      leaderOn: false, swapMode: false, swapFirst: null, callout: null
    });
    this._save();
    this._clearDefer();
  },

  onGroupByChange(e) {
    const key = (e && e.detail && e.detail.key) || 'count';
    if (key === this.data.groupBy) return;
    this.setData({
      groupBy: key, groupValue: key === 'size' ? '3' : '4',
      rows: [], groups: [], rowsShown: [], groupsShown: [],
      doneCount: 0, totalCount: 0, onlyUndone: false, stampText: '', hasResult: false,
      leaderOn: false, swapMode: false, swapFirst: null, callout: null
    });
    this._save();
    this._clearDefer();
  },

  onGroupValueInput(e) {
    /* 2026-12-26 rework：手动改分组值与预设/步进器同源清旧结果并置 callout: null（M5） */
    this.setData({ groupValue: (e && e.detail && e.detail.value) || '' }, () => this._clearResultForParamChange());
  },

  /** 2026-12-16 方案3：预设胶囊一键写入 N（边界兜底正整数 2..60） */
  onGroupPresetTap(e) {
    const key = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || '');
    const n = Number(key);
    if (!/^\d+$/.test(key) || !Number.isInteger(n) || n < 2 || n > 60) return;
    this.setData({ groupValue: key }, () => this._clearResultForParamChange());
  },

  /** +/- 步进器：越界夹到 [2,60]，空值按当前分组方式回落默认值 */
  onGroupValueStep(e) {
    const delta = Number((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.delta) || 0);
    if (delta !== 1 && delta !== -1) return;
    const cur = Number(this.data.groupValue);
    const base = Number.isInteger(cur) && cur >= 2 ? cur : (this.data.groupBy === 'size' ? 3 : 4);
    const next = Math.max(2, Math.min(60, base + delta));
    this.setData({ groupValue: String(next) }, () => this._clearResultForParamChange());
  },

  /** 2026-12-31 每日巡检缺陷1：切模式/改分组/改参数与 onSourceChange 同源清空结果并写空缓存，杜绝旧结果复活（M1/M5） */
  _clearResultForParamChange() {
    this.setData({
      rows: [], groups: [], rowsShown: [], groupsShown: [],
      doneCount: 0, totalCount: 0, onlyUndone: false, stampText: '', hasResult: false,
      leaderOn: false, swapMode: false, swapFirst: null, callout: null
    });
    this._save();
    this._clearDefer();
  },

  onShuffle() {
    this._clearDefer();
    const inst = this.selectComponent('#toolSource');
    const items = (inst && inst.getItems()) || this.data.sourceItems || [];
    if (!items.length) {
      wx.showToast({ title: '请先选好参与名单', icon: 'none' });
      return;
    }
    const stamp = rt.stampNow();
    if (this.data.outputMode === 'order') {
      const rows = rt.shuffle(items).map((it, i) => ({
        id: it.id, no: i + 1, name: it.name, done: false
      }));
      this.setData({
        rows, groups: [], stampText: stamp, hasResult: true,
        leaderOn: false, swapMode: false, swapFirst: null
      }, () => {
        this._recomputeProgress(); this._save();
      });
    } else {
      const groups = rt.balancedGroups(items, this.data.groupBy, this.data.groupValue).map((g, i) => ({
        title: '第' + (i + 1) + '组',
        list: g.map(it => ({ id: it.id, name: it.name, done: false }))
      }));
      this.setData({
        groups, rows: [], stampText: stamp, hasResult: true,
        leaderOn: false, swapMode: false, swapFirst: null
      }, () => {
        this._recomputeProgress(); this._save();
      });
    }
    rt.vibrate();
  },

  _save() {
    rt.writeLast(rt.STORE_SHUFFLE, this.data.classId, {
      outputMode: this.data.outputMode,
      groupBy: this.data.groupBy,
      groupValue: this.data.groupValue,
      rows: this.data.rows,
      groups: this.data.groups,
      stampText: this.data.stampText,
      leaderOn: this.data.leaderOn,
      sourceLabel: this.data.sourceLabel
    });
  },

  /** 2026-12-23 方案3：均衡分组一键抽组长（可重抽，写本地暂存） */
  onLeaderTap() {
    if (this.data.outputMode !== 'group' || !this.data.hasResult || !(this.data.groups || []).length) return;
    const groups = rt.pickGroupLeaders(this.data.groups);
    this.setData(Object.assign({ groups, leaderOn: true }, { swapMode: false, swapFirst: null }), () => {
      this._recomputeProgress(); this._save();
    });
    rt.vibrate();
  },
  /** 2026-12-23 方案3：「调组互换」开关（默认关闭，与勾选已完成严格互斥） */
  onSwapModeTap() {
    if (this.data.outputMode !== 'group' || !this.data.hasResult) return;
    const next = !this.data.swapMode;
    this.setData(next
      ? { swapMode: true, swapFirst: null, onlyUndone: false }
      : { swapMode: false, swapFirst: null }, () => this._syncShown());
  },
  /** 互换态点选：首位高亮「待互换」→ 再点同人取消 → 点另一组人原地互换并轻震动 */
  _onSwapPick(gi, ri) {
    const g = (this.data.groups || [])[gi];
    const it = g && (g.list || [])[ri];
    if (!it) return;
    const first = this.data.swapFirst;
    if (!first || (first.gi === gi && first.ri === ri)) {
      this.setData({ swapFirst: first ? null : { gi, ri, id: it.id, name: it.name } }, () => this._syncShown());
      return;
    }
    if (first.gi === gi) {
      // 同组不互换，改选新首位
      this.setData({ swapFirst: { gi, ri, id: it.id, name: it.name } }, () => this._syncShown());
      return;
    }
    const groups = rt.swapGroupMembers(this.data.groups, first, { gi, ri });
    this.setData({ groups, swapFirst: null }, () => { this._recomputeProgress(); this._save(); });
    rt.vibrate();
  },

  onRowTap(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const gi = Number(ds.gi) || 0;
    const ri = Number(ds.ri) || 0;
    if (this.data.outputMode === 'group') {
      if (this.data.swapMode) {
        this._onSwapPick(gi, ri);
        return;
      }
      const groups = this.data.groups.map((g, i) => {
        if (i !== gi) return g;
        return Object.assign({}, g, {
          list: g.list.map((it, j) => (j === ri ? Object.assign({}, it, { done: !it.done }) : it))
        });
      });
      this.setData({ groups }, () => { this._recomputeProgress(); this._save(); });
      return;
    }
    /* 2026-12-26 rework：手动勾选作废顺延撤回栈，防撤销顺延回滚覆盖（M5） */
    this._clearDefer();
    const rows = this.data.rows.map((it, i) => (i === ri ? Object.assign({}, it, { done: !it.done }) : it));
    this.setData({ rows }, () => { this._recomputeProgress(); this._save(); });
  },

  onCopy() {
    if (!this.data.hasResult) {
      wx.showToast({ title: '还没有排序结果', icon: 'none' });
      return;
    }
    const list = this.data.outputMode === 'group'
      ? this.data.groups
      : [{ list: this.data.rows }];
    rt.copyText(rt.shuffleText('随机排序', this.data.outputMode, list, this.data.stampText));
  },

  /* ---- 2026-12-30 方案3：仅重排未完成接力 + 单组/未完成名单一键复制 ---- */
  /** 仅重排未完成：已完成原位锁死，退出互换态、清顺延栈并同步叫号台/进度/本地暂存 */
  onReshuffleUndone() {
    if (!this.data.hasResult) return;
    const isGroup = this.data.outputMode === 'group';
    const undone = isGroup
      ? (this.data.groups || []).reduce((n, g) => n + ((g.list || []).filter((it) => !it.done).length), 0)
      : (this.data.rows || []).filter((it) => !it.done).length;
    if (undone < 2) {
      wx.showToast({ title: '未完成不足 2 人，无需重排', icon: 'none' });
      return;
    }
    const patch = isGroup
      ? { groups: rt.reshuffleUndoneGroups(this.data.groups) }
      : { rows: rt.reshuffleUndoneOrder(this.data.rows) };
    this._clearDefer();
    this.setData(Object.assign(patch, { swapMode: false, swapFirst: null }), () => {
      this._recomputeProgress(); this._save();
    });
    rt.vibrate();
  },

  /** 复制未完成名单（全完成友好提示不写空串） */
  onCopyUndone() {
    if (!this.data.hasResult) {
      wx.showToast({ title: '还没有排序结果', icon: 'none' });
      return;
    }
    const text = rt.undoneSummaryText(this.data.outputMode, this.data.rows, this.data.groups, this.data.stampText);
    if (!text) {
      wx.showToast({ title: '本轮已全部完成，没有未完成名单', icon: 'none' });
      return;
    }
    rt.copyText(text);
  },

  /** 均衡分组每组标题旁 catchtap 一键复制本组（隔离勾选与互换） */
  onCopyGroup(e) {
    const rawGi = ((e && e.currentTarget && e.currentTarget.dataset) || {}).gi;
    const okGi = rawGi != null && rawGi !== '' && typeof rawGi !== 'boolean'
      && /^\d+$/.test(String(rawGi).trim());
    const gi = okGi ? Number(String(rawGi).trim()) : -1;
    const g = okGi && gi < (this.data.groups || []).length ? (this.data.groups || [])[gi] : null;
    const text = rt.singleGroupText(g, this.data.stampText);
    if (!text) {
      wx.showToast({ title: '该组暂无成员', icon: 'none' });
      return;
    }
    rt.copyText(text);
  }
});
