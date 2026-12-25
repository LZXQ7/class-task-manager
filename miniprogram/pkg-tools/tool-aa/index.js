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
    mode: 'single',
    amountInput: '',
    peopleInput: '3',
    totalCents: 0,
    shares: [],
    sumCents: 0,
    sumText: '0.00',
    copyText: '',
    amountErr: false,
    /* 2026-12-24 方案1：多笔垫付 + 最少转账结算（纯页内态，零 storage/请求） */
    multiNamesInput: '',
    multiMembers: [],
    multiItems: [],
    multiPayerId: '',
    multiAmountInput: '',
    multiReasonInput: '',
    multiTotalCents: 0,
    multiTotalText: '0.00',
    multiPerCents: 0,
    multiPerText: '0.00',
    multiRemainder: 0,
    multiShares: [],
    multiTransfers: [],
    multiTransferCount: 0,
    multiTransferSumCents: 0,
    multiTransferSumText: '0.00',
    multiCopyText: '',
    multiErr: ''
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

  /** 一键清空：金额归零、人数回默认 3、结果清空（多笔态一并复位） */
  onClear() {
    this.setData({
      amountInput: '', peopleInput: '3', totalCents: 0, shares: [], sumCents: 0, sumText: '0.00', copyText: '', amountErr: false,
      multiNamesInput: '', multiMembers: [], multiItems: [], multiPayerId: '', multiAmountInput: '', multiReasonInput: '',
      multiTotalCents: 0, multiTotalText: '0.00', multiPerCents: 0, multiPerText: '0.00', multiRemainder: 0,
      multiShares: [], multiTransfers: [], multiTransferCount: 0, multiTransferSumCents: 0,
      multiTransferSumText: '0.00', multiCopyText: '', multiErr: ''
    });
  },

  /** 顶部轻切换：单笔均摊 / 多笔结算（默认单笔路径一字不动） */
  onModeTap(e) {
    const mode = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode) || '') === 'multi' ? 'multi' : 'single';
    if (mode === this.data.mode) return;
    this.setData({ mode: mode }, () => {
      if (mode === 'multi') this._recomputeMulti();
      else this._recompute();
    });
  },

  /** 多笔成员简称输入：换行/逗号/顿号/空格分隔，2~20 位；按名称复用稳定 id，删人先清其绑定明细防孤儿 */
  onMultiNamesInput(e) {
    const raw = String((e && e.detail && e.detail.value) || '');
    // 分隔符走单一真源 aa.normalizeNames（含 \s 与首次出现去重），不在页面另写 split
    const names = aa.normalizeNames(raw);
    const prev = this.data.multiMembers || [];
    const members = names.map((name, i) => {
      const old = prev.find((m) => m.name === name);
      return { id: old ? old.id : ('m' + i + '_' + name), name: name };
    });
    const validIds = {};
    members.forEach((m) => { validIds[m.id] = true; });
    // 先清掉绑定已删成员的明细，绝不留下孤儿 payerId
    const items = (this.data.multiItems || []).filter((it) => !!validIds[it.payerId]);
    // 字符串口径：成员 id 形如 'm1_乙'，Number() 强转会成 NaN→0 致每次编辑重置垫付人
    let payerId = String(this.data.multiPayerId || '');
    if (!validIds[payerId]) payerId = members.length ? members[0].id : '';
    this.setData({ multiNamesInput: raw, multiMembers: members, multiItems: items, multiPayerId: payerId }, () => this._recomputeMulti());
  },

  /** 选择垫付人（轻量胶囊，catchtap 防误触） */
  onMultiPayerTap(e) {
    const id = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || '');
    if (!id) return;
    this.setData({ multiPayerId: id });
  },

  /** 单笔消费金额输入 */
  onMultiAmountInput(e) {
    this.setData({ multiAmountInput: String((e && e.detail && e.detail.value) || '') }, () => this._recomputeMulti());
  },

  /** 单笔消费事由输入（选填） */
  onMultiReasonInput(e) {
    this.setData({ multiReasonInput: String((e && e.detail && e.detail.value) || '').slice(0, 24) }, () => this._recomputeMulti());
  },

  /** 新增一笔消费：垫付人合法 + 金额为正数分 + 最多 30 笔，纯内存 push */
  onMultiItemAdd() {
    if ((this.data.multiMembers || []).length < 2) { this.setData({ multiErr: '请先填写至少 2 位成员简称' }); return; }
    const payerId = this.data.multiPayerId;
    const member = (this.data.multiMembers || []).find((m) => m.id === payerId);
    if (!member) { this.setData({ multiErr: '请先填写至少 2 位成员简称' }); return; }
    const cents = aa.toCents(this.data.multiAmountInput);
    if (cents === null || cents <= 0) { this.setData({ multiErr: '请输入大于 0 的消费金额' }); return; }
    if ((this.data.multiItems || []).length >= 30) { this.setData({ multiErr: '最多记录 30 笔消费' }); return; }
    const item = {
      id: 'i' + Date.now() + '_' + Math.floor(Math.random() * 100000),
      payerId: payerId,
      payer: member.name,
      cents: cents,
      amountText: aa.formatCents(cents),
      reason: String(this.data.multiReasonInput || '').trim().slice(0, 24)
    };
    this.setData({
      multiItems: (this.data.multiItems || []).concat([item]),
      multiAmountInput: '',
      multiReasonInput: '',
      multiErr: ''
    }, () => this._recomputeMulti());
  },

  /** 删除一笔消费（按 item.id，即时重算） */
  onMultiItemDel(e) {
    const id = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || '');
    if (!id) return;
    this.setData({ multiItems: (this.data.multiItems || []).filter((it) => it.id !== id), multiErr: '' }, () => this._recomputeMulti());
  },

  /** 删除一名成员：先清其绑定明细防孤儿 payerId，再即时重算 */
  onMultiMemberDel(e) {
    const id = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || '');
    if (!id) return;
    const members = (this.data.multiMembers || []).filter((m) => m.id !== id);
    const items = (this.data.multiItems || []).filter((it) => it.payerId !== id);
    let payerId = this.data.multiPayerId;
    if (payerId === id) payerId = members.length ? members[0].id : '';
    // 删至不足 2 人时与 onMultiNamesInput 同源 fail-closed：保留剩余姓名到输入框便于继续补人，
    // 清空成员/明细/垫付人再重算，杜绝「消费明细 1 笔 / 总花费 0.00 元」状态撕裂（M1/M5）。
    if (members.length < 2) {
      this.setData({
        multiNamesInput: members.map((m) => m.name).join('、'),
        multiMembers: [],
        multiItems: [],
        multiPayerId: '',
        multiErr: ''
      }, () => this._recomputeMulti());
      return;
    }
    this.setData({
      multiMembers: members,
      multiNamesInput: members.map((m) => m.name).join('、'),
      multiItems: items,
      multiPayerId: payerId,
      multiErr: ''
    }, () => this._recomputeMulti());
  },

  /** 多笔结算：只派生展示副本，绝不写持久层 */
  _recomputeMulti() {
    const members = this.data.multiMembers || [];
    const items = (this.data.multiItems || []).map((it) => ({
      payer: it.payer, cents: it.cents, reason: it.reason
    }));
    const res = aa.settleMulti(members.map((m) => m.name), items);
    if (!res) {
      this.setData({
        multiErr: '',       multiTotalCents: 0, multiTotalText: '0.00', multiPerCents: 0, multiPerText: '0.00', multiRemainder: 0,
      multiShares: [], multiTransfers: [], multiTransferCount: 0, multiTransferSumCents: 0,
      multiTransferSumText: '0.00', multiCopyText: ''
      });
      return;
    }
    const shares = res.shares.map((s, i) => ({
      i: i + 1, name: s.name, paidText: aa.formatCents(s.paidCents),
      fairText: aa.formatCents(s.fairCents), netText: aa.formatCents(Math.abs(s.netCents)),
      netSign: s.netCents > 0 ? '应收' : (s.netCents < 0 ? '应付' : '两清')
    }));
    const transfers = res.transfers.map((t) => ({
      key: t.from + '>' + t.to, from: t.from, to: t.to, amountText: aa.formatCents(t.cents)
    }));
    this.setData({
      multiErr: '', multiTotalCents: res.totalCents, multiTotalText: aa.formatCents(res.totalCents),
      multiPerCents: res.perCents, multiPerText: aa.formatCents(res.perCents), multiRemainder: res.remainder,
      multiShares: shares, multiTransfers: transfers, multiTransferCount: res.transferCount,
      multiTransferSumCents: res.transferSumCents, multiTransferSumText: aa.formatCents(res.transferSumCents),
      multiCopyText: aa.buildMultiCopyText(res)
    });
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
    const text = this.data.mode === 'multi' ? this.data.multiCopyText : this.data.copyText;
    if (!text) {
      wx.showToast({ title: this.data.mode === 'multi' ? '请先填写至少 2 位成员' : '请先输入金额', icon: 'none' });
      return;
    }
    wx.setClipboardData({
      data: text,
      success() { wx.showToast({ title: '已复制 AA 结果', icon: 'none' }); },
      fail() { wx.showToast({ title: '复制失败，请重试', icon: 'none' }); }
    });
  }
});
