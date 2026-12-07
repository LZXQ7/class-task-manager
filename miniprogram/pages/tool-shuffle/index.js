/**
 * 随机排序（2026-12-03 小工具）
 * ------------------------------------------------------------
 * 顺序排队 / 均衡分组双模式，洗牌与均衡算法只认 utils/random-tools.js 的唯一真源。
 * 结果逐条可勾「已完成 / 已发言」，随最近一次结果一起存本地（切出微信再回来不丢）。
 */
const theme = require('../../utils/theme');
const rt = require('../../utils/random-tools');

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
    rows: [],
    groups: [],
    stampText: '',
    hasResult: false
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
        hasResult: !!(last.outputMode === 'group' ? (last.groups || []).length : (last.rows || []).length)
      });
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
    const key = String(d.mode || '') + '|' + String(d.label || '');
    if (this._sourceKey && this._sourceKey !== key) {
      this.setData({ rows: [], groups: [], stampText: '', hasResult: false });
    }
    this._sourceKey = key;
  },

  onOutputChange(e) {
    const key = (e && e.detail && e.detail.key) || 'order';
    if (key === this.data.outputMode) return;
    this.setData({ outputMode: key, rows: [], groups: [], stampText: '', hasResult: false });
  },

  onGroupByChange(e) {
    const key = (e && e.detail && e.detail.key) || 'count';
    if (key === this.data.groupBy) return;
    this.setData({ groupBy: key, groupValue: key === 'size' ? '3' : '4', rows: [], groups: [], hasResult: false });
  },

  onGroupValueInput(e) {
    this.setData({ groupValue: (e && e.detail && e.detail.value) || '' });
  },

  onShuffle() {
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
      this.setData({ rows, groups: [], stampText: stamp, hasResult: true }, () => this._save());
    } else {
      const groups = rt.balancedGroups(items, this.data.groupBy, this.data.groupValue).map((g, i) => ({
        title: '第' + (i + 1) + '组',
        list: g.map(it => ({ id: it.id, name: it.name, done: false }))
      }));
      this.setData({ groups, rows: [], stampText: stamp, hasResult: true }, () => this._save());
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
      stampText: this.data.stampText
    });
  },

  onRowTap(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const gi = Number(ds.gi) || 0;
    const ri = Number(ds.ri) || 0;
    if (this.data.outputMode === 'group') {
      const groups = this.data.groups.map((g, i) => {
        if (i !== gi) return g;
        return Object.assign({}, g, {
          list: g.list.map((it, j) => (j === ri ? Object.assign({}, it, { done: !it.done }) : it))
        });
      });
      this.setData({ groups }, () => this._save());
      return;
    }
    const rows = this.data.rows.map((it, i) => (i === ri ? Object.assign({}, it, { done: !it.done }) : it));
    this.setData({ rows }, () => this._save());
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
  }
});
