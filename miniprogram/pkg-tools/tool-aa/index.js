/**
 * AA 分账计算器（2026-12-20 · card#995 方案2）
 * ------------------------------------------------------------
 * 输入总额 + 人数，整数分均摊、余数分给前 N 人，一键复制脱敏文本。
 * 全程纯本地：不发请求、不写库、不落 storage、零收款 / 外链 / 群发；
 * 重开即清空（不读任何缓存），改人数 / 总额即时重算。
 */
const theme = require('../../utils/theme');
const aa = require('../utils/aa-split');

Page({
  data: {
    tClass: theme.rootClass(),
    statusBarHeight: 20,
    classId: 0,
    amountInput: '',
    peopleInput: '3',
    totalCents: 0,
    shares: [],
    sumCents: 0,
    sumText: '0.00',
    copyText: '',
    amountErr: false
  },

  onLoad(options) {
    theme.mount(this);
    const app = getApp();
    const id = Number((options || {}).classId) || 0;
    // 重开清空：不读 storage / 不回填上次金额（方案2 口径）
    this.setData({
      classId: id,
      statusBarHeight: (app && app.globalData && app.globalData.statusBarHeight) || 20
    });
  },

  onUnload() { theme.unmount(this); },
  onBack() { wx.navigateBack(); },

  /** 总额输入：即时重算（整数分，非法输入只提示不崩） */
  onAmountInput(e) {
    this.setData({ amountInput: String((e && e.detail && e.detail.value) || '') }, () => this._recompute());
  },

  /** 人数输入：即时重算 */
  onPeopleInput(e) {
    this.setData({ peopleInput: String((e && e.detail && e.detail.value) || '') }, () => this._recompute());
  },

  /** 人数步进：− / ＋，范围 1..100 */
  onStep(e) {
    const dir = Number((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.dir)) || 0;
    const cur = aa.normalizePeople(this.data.peopleInput);
    const next = aa.normalizePeople(cur + dir);
    this.setData({ peopleInput: String(next) }, () => this._recompute());
  },

  /** 一键清空：金额归零、人数回默认 3、结果清空 */
  onClear() {
    this.setData({ amountInput: '', peopleInput: '3', totalCents: 0, shares: [], sumCents: 0, sumText: '0.00', copyText: '', amountErr: false });
  },

  /** 按当前输入派生结果（纯展示态，不写任何持久层） */
  _recompute() {
    // 删空金额输入框回到「输入总额后自动计算」空态，不生成 0 元账单
    if (!String(this.data.amountInput == null ? '' : this.data.amountInput).trim()) {
      this.setData({ amountErr: false, totalCents: 0, shares: [], sumCents: 0, sumText: '0.00', copyText: '' });
      return;
    }
    const cents = aa.toCents(this.data.amountInput);
    if (cents === null) {
      this.setData({ amountErr: true, totalCents: 0, shares: [], sumCents: 0, sumText: '0.00', copyText: '' });
      return;
    }
    const result = aa.split(cents, this.data.peopleInput);
    const sum = result.shares.reduce((a, b) => a + b, 0);
    this.setData({
      amountErr: false,
      totalCents: result.totalCents,
      shares: result.shares.map((v, i) => ({ i: i + 1, cents: v, text: aa.formatCents(v) })),
      sumCents: sum,
      sumText: aa.formatCents(sum),
      copyText: aa.buildCopyText(result)
    });
  },

  /** 复制脱敏文本（catchtap 阻断冒泡，只写剪贴板，不碰任何写链路） */
  onCopy() {
    if (!this.data.copyText) { wx.showToast({ title: '请先输入金额', icon: 'none' }); return; }
    wx.setClipboardData({
      data: this.data.copyText,
      success() { wx.showToast({ title: '已复制 AA 结果', icon: 'none' }); },
      fail() { wx.showToast({ title: '复制失败，请重试', icon: 'none' }); }
    });
  }
});
