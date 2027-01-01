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
    multiErr: '',
    /* 2026-12-27 方案2：按笔勾选参与人（默认全员，至少保留 1 人防除零） */
    multiPartIds: [],
    multiPartChips: [],
    multiPartial: false,
    /* 2027-01-01 方案3：明细行回填编辑 + 最少转账逐笔结清勾选（纯内存，零 storage/请求） */
    multiEditId: '',
    multiSettled: [],
    multiSettledCopyText: ''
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
      multiTransferSumText: '0.00', multiCopyText: '', multiErr: '',
      multiPartIds: [], multiPartChips: [], multiPartial: false,
      multiEditId: '', multiSettled: [], multiSettledCopyText: ''
    });
  },

  /** 顶部轻切换：单笔均摊 / 多笔结算（默认单笔路径一字不动） */
  onModeTap(e) {
    const mode = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode) || '') === 'multi' ? 'multi' : 'single';
    if (mode === this.data.mode) return;
    // 切模式清空编辑态防孤儿（结算勾选保留，切回仍在同一批账）
    this.setData({ mode: mode, multiEditId: '' }, () => {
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
    const prevIds = {};
    prev.forEach((m) => { prevIds[m.id] = true; });
    const members = names.map((name, i) => {
      const old = prev.find((m) => m.name === name);
      return { id: old ? old.id : ('m' + i + '_' + name), name: name };
    });
    const validIds = {};
    members.forEach((m) => { validIds[m.id] = true; });
    // 单一真源：清孤儿 payerId + 从其余明细参与人中剔除已删成员，归零笔直接清理防孤儿/NaN
    const items = this._pruneItems(
      (this.data.multiItems || []).filter((it) => !!validIds[it.payerId]),
      validIds
    );
    // 新增成员（不在旧名册 prevIds 中）默认自动参与，仅保留对旧成员的手动取消态
    const keptPart = (this.data.multiPartIds || []).filter((pid) => !!validIds[pid]);
    const partIds = members.map((m) => m.id)
      .filter((id) => !prevIds[id] || keptPart.indexOf(id) >= 0);
    // 字符串口径：成员 id 形如 'm1_乙'，Number() 强转会成 NaN→0 致每次编辑重置垫付人
    let payerId = String(this.data.multiPayerId || '');
    if (!validIds[payerId]) payerId = members.length ? members[0].id : '';
    this.setData({
      multiNamesInput: raw, multiMembers: members, multiItems: items,
      multiPayerId: payerId, multiPartIds: partIds,
      multiEditId: this._validEditId(items, this.data.multiEditId)
    }, () => this._recomputeMulti());
  },

  /** 明细变更后编辑态 id 单一真源：目标笔已被清掉即复位，防孤儿编辑态（M1/M5） */
  _validEditId(items, editId) {
    if (!editId) return '';
    return (items || []).some((it) => it.id === editId) ? editId : '';
  },

  /** 成员变更后的明细同步单一真源（M1）：清孤儿垫付人 + 参与人剔除，归零笔清理 */
  _pruneItems(items, validIds) {
    return (items || []).filter((it) => !!validIds[it.payerId]).map((it) => {
      if (!Array.isArray(it.participantIds)) return it;
      const parts = it.participantIds.filter((pid) => !!validIds[pid]);
      return parts.length ? Object.assign({}, it, { participantIds: parts }) : null;
    }).filter(Boolean);
  },

  /** 选择垫付人（轻量胶囊，catchtap 防误触） */
  onMultiPayerTap(e) {
    const id = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || '');
    if (!id) return;
    this.setData({ multiPayerId: id });
  },

  /** 记一笔「分摊人」胶囊多选：默认全选、至少保留 1 人防除零 */
  onMultiPartTap(e) {
    const id = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || '');
    const members = this.data.multiMembers || [];
    if (!id || !members.some((m) => m.id === id)) return;
    const cur = this.data.multiPartIds || [];
    const next = cur.indexOf(id) >= 0 ? cur.filter((x) => x !== id) : cur.concat([id]);
    if (!next.length) { this.setData({ multiErr: '每笔至少保留 1 位分摊人' }); return; }
    this.setData({ multiPartIds: next, multiErr: '' }, () => this._recomputeMulti());
  },

  /** 一键全选当前成员参与本笔 */
  onMultiPartAll() {
    const members = this.data.multiMembers || [];
    if (!members.length) return;
    this.setData({ multiPartIds: members.map((m) => m.id), multiErr: '' }, () => this._recomputeMulti());
  },

  /** 单笔消费金额输入 */
  onMultiAmountInput(e) {
    this.setData({ multiAmountInput: String((e && e.detail && e.detail.value) || '') }, () => this._recomputeMulti());
  },

  /** 单笔消费事由输入（选填） */
  onMultiReasonInput(e) {
    this.setData({ multiReasonInput: String((e && e.detail && e.detail.value) || '').slice(0, 24) }, () => this._recomputeMulti());
  },

  /** 新增一笔消费 / 编辑态原地更新：垫付人合法 + 金额为正数分 + 最多 30 笔，纯内存 */
  onMultiItemAdd() {
    if ((this.data.multiMembers || []).length < 2) { this.setData({ multiErr: '请先填写至少 2 位成员简称' }); return; }
    const payerId = this.data.multiPayerId;
    const member = (this.data.multiMembers || []).find((m) => m.id === payerId);
    if (!member) { this.setData({ multiErr: '请先填写至少 2 位成员简称' }); return; }
    const cents = aa.toCents(this.data.multiAmountInput);
    if (cents === null || cents <= 0) { this.setData({ multiErr: '请输入大于 0 的消费金额' }); return; }
    const editId = String(this.data.multiEditId || '');
    const items = (this.data.multiItems || []).slice();
    if (!editId && items.length >= 30) { this.setData({ multiErr: '最多记录 30 笔消费' }); return; }
    const validIds = {};
    (this.data.multiMembers || []).forEach((m) => { validIds[m.id] = true; });
    const chosen = (this.data.multiPartIds || []).filter((pid) => !!validIds[pid]);
    const partIds = chosen.length ? chosen : (this.data.multiMembers || []).map((m) => m.id);
    const item = {
      id: editId || ('i' + Date.now() + '_' + Math.floor(Math.random() * 100000)),
      payerId: payerId,
      payer: member.name,
      cents: cents,
      amountText: aa.formatCents(cents),
      reason: String(this.data.multiReasonInput || '').trim().slice(0, 24),
      participantIds: partIds.slice()
    };
    if (editId) {
      const idx = items.findIndex((it) => it.id === editId);
      if (idx < 0) { this.setData({ multiEditId: '', multiErr: '' }); return; }
      items[idx] = item;
    } else items.push(item);
    this.setData({
      multiItems: items,
      multiPartIds: partIds,
      multiEditId: '',
      multiAmountInput: '',
      multiReasonInput: '',
      multiErr: ''
    }, () => this._recomputeMulti());
  },

  /** 2027-01-01 方案3：明细行「改」回填垫付人/金额/事由/分摊人进编辑态（原地更新，保存走 onMultiItemAdd） */
  onMultiItemEdit(e) {
    const id = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || '');
    const item = (this.data.multiItems || []).find((it) => it.id === id);
    if (!item) return;
    const validIds = {};
    (this.data.multiMembers || []).forEach((m) => { validIds[m.id] = true; });
    const partIds = (Array.isArray(item.participantIds) ? item.participantIds : [])
      .filter((pid) => !!validIds[pid]);
    const nextPartIds = partIds.length ? partIds : (this.data.multiMembers || []).map((m) => m.id);
    this.setData({
      multiEditId: item.id,
      multiPayerId: validIds[item.payerId] ? item.payerId : '',
      multiAmountInput: aa.formatCents(item.cents),
      multiReasonInput: String(item.reason || '').slice(0, 24),
      multiPartIds: nextPartIds,
      multiErr: ''
    }, () => this._recomputeMulti());
  },

  /** 2027-01-01 方案3：取消明细编辑，保留原明细不动，分摊人复位全员并同源刷新胶囊（M1/M5） */
  onMultiItemEditCancel() {
    this.setData({
      multiPartIds: (this.data.multiMembers || []).map((m) => m.id),
      multiEditId: '', multiAmountInput: '', multiReasonInput: '', multiErr: ''
    }, () => this._recomputeMulti());
  },

  /** 删除一笔消费（按 item.id，即时重算；同步清编辑态防孤儿） */
  onMultiItemDel(e) {
    const id = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || '');
    if (!id) return;
    const items = (this.data.multiItems || []).filter((it) => it.id !== id);
    this.setData({
      multiItems: items,
      multiEditId: this._validEditId(items, this.data.multiEditId),
      multiErr: ''
    }, () => this._recomputeMulti());
  },

  /** 删除一名成员：先清其绑定明细防孤儿 payerId，再即时重算 */
  onMultiMemberDel(e) {
    const id = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || '');
    if (!id) return;
    const members = (this.data.multiMembers || []).filter((m) => m.id !== id);
    const validIds = {};
    members.forEach((m) => { validIds[m.id] = true; });
    // 先清其绑定明细，再从其余明细参与人中剔除该成员，参与人归零的笔直接清理（防孤儿/NaN）
    const items = this._pruneItems((this.data.multiItems || []).filter((it) => it.payerId !== id), validIds);
    let payerId = this.data.multiPayerId;
    if (payerId === id) payerId = members.length ? members[0].id : '';
    let partIds = (this.data.multiPartIds || []).filter((pid) => !!validIds[pid]);
    // 归零时与 onMultiNamesInput 同源回落全员，杜绝仅剩单人分摊的静默漏算
    if (!partIds.length && members.length) partIds = members.map((m) => m.id);
    // 删至不足 2 人时与 onMultiNamesInput 同源 fail-closed：保留剩余姓名到输入框便于继续补人，
    // 清空成员/明细/垫付人再重算，杜绝「消费明细 1 笔 / 总花费 0.00 元」状态撕裂（M1/M5）。
    if (members.length < 2) {
      this.setData({
        multiNamesInput: members.map((m) => m.name).join('、'),
        multiMembers: [],
        multiItems: [],
        multiPayerId: '',
        multiPartIds: [],
        multiEditId: '',
        multiErr: ''
      }, () => this._recomputeMulti());
      return;
    }
    this.setData({
      multiMembers: members,
      multiNamesInput: members.map((m) => m.name).join('、'),
      multiItems: items,
      multiPayerId: payerId,
      multiPartIds: partIds,
      multiEditId: this._validEditId(items, this.data.multiEditId),
      multiErr: ''
    }, () => this._recomputeMulti());
  },

  /** 多笔结算：只派生展示副本，绝不写持久层 */
  _recomputeMulti() {
    const members = this.data.multiMembers || [];
    const allNames = members.map((m) => m.name);
    const nameById = {};
    members.forEach((m) => { nameById[m.id] = m.name; });
    const partIds = (this.data.multiPartIds || []).filter((pid) => !!nameById[pid]);
    const chips = members.map((m) => ({ id: m.id, name: m.name, on: !partIds.length || partIds.indexOf(m.id) >= 0 }));
    // 每笔参与人按当前成员名册映射（与 payerId 同源），归零/失效回落全员防孤儿/NaN
    const items = (this.data.multiItems || []).map((it) => {
      const ps = (Array.isArray(it.participantIds) ? it.participantIds : [])
        .map((pid) => nameById[pid]).filter(Boolean);
      const uniq = ps.filter((x, i) => ps.indexOf(x) === i);
      const participants = uniq.length === allNames.length ? allNames : (uniq.length ? uniq : allNames);
      return Object.assign({}, it, {
        participants: participants,
        partText: participants.length < allNames.length ? ('仅 ' + participants.join('、') + ' 分摊') : ''
      });
    });
    const res = aa.settleMulti(allNames, items);
    const partial = items.some((it) => !!it.partText);
    if (!res) {
      this.setData({
        multiErr: '',       multiTotalCents: 0, multiTotalText: '0.00', multiPerCents: 0, multiPerText: '0.00', multiRemainder: 0,
      multiShares: [], multiTransfers: [], multiTransferCount: 0, multiTransferSumCents: 0,
      multiTransferSumText: '0.00', multiCopyText: '', multiSettled: [], multiSettledCopyText: '',
      multiPartChips: chips, multiPartial: false, multiItems: items
      });
      return;
    }
    // 稳定键绑定 from>to#cents：改账致金额变动自动失效旧勾选（M1/M5 防误销）
    const validKeys = {};
    res.transfers.forEach((t) => { validKeys[aa.transferKey(t)] = true; });
    const settled = (this.data.multiSettled || []).filter((k) => !!validKeys[k]);
    const shares = res.shares.map((s, i) => ({
      i: i + 1, name: s.name, paidText: aa.formatCents(s.paidCents),
      fairText: aa.formatCents(s.fairCents), netText: aa.formatCents(Math.abs(s.netCents)),
      netSign: s.netCents > 0 ? '应收' : (s.netCents < 0 ? '应付' : '两清')
    }));
    const transfers = res.transfers.map((t) => {
      const key = aa.transferKey(t);
      return { key: key, from: t.from, to: t.to, amountText: aa.formatCents(t.cents), settled: settled.indexOf(key) >= 0 };
    });
    this.setData({
      multiErr: '', multiTotalCents: res.totalCents, multiTotalText: aa.formatCents(res.totalCents),
      multiPerCents: res.perCents, multiPerText: aa.formatCents(res.perCents), multiRemainder: res.remainder,
      multiShares: shares, multiTransfers: transfers, multiTransferCount: res.transferCount,
      multiTransferSumCents: res.transferSumCents, multiTransferSumText: aa.formatCents(res.transferSumCents),
      multiCopyText: aa.buildMultiCopyText(res),
      multiSettled: settled, multiSettledCopyText: aa.buildUnsettledCopyText(res, settled),
      multiPartChips: chips, multiPartial: partial, multiItems: items
    });
  },

  /** 2027-01-01 方案3：最少转账行逐笔「待收/已清」勾选（纯内存，改账自动失效旧勾选） */
  onMultiSettleTap(e) {
    const key = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || '');
    const valid = {};
    (this.data.multiTransfers || []).forEach((t) => { valid[t.key] = true; });
    if (!valid[key]) return;
    const cur = (this.data.multiSettled || []).filter((k) => !!valid[k]);
    const next = cur.indexOf(key) >= 0 ? cur.filter((k) => k !== key) : cur.concat([key]);
    this.setData({ multiSettled: next }, () => this._recomputeMulti());
  },

  /** 2027-01-01 方案3：复制未结清转账清单（全清提示已全部结清，不写空剪贴板） */
  onCopyUnsettled() {
    const text = this.data.multiSettledCopyText || '';
    if (!text) {
      wx.showToast({ title: this.data.multiTransferCount ? '已全部结清' : '请先完成结算', icon: 'none' });
      return;
    }
    wx.setClipboardData({
      data: text,
      fail() { wx.showToast({ title: '复制失败，请重试', icon: 'none' }); }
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
