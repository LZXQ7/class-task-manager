/**
 * 班费 / 团费（独立页，从首页底部弹层迁出；2026-10-27）
 * ------------------------------------------------------------
 * 入口：班级信息页「班费」子卡 → navigateTo 进本页。
 * 设计：顶端 segmented 切换 班费 / 团费（团费仅有权限者可见）；
 *       下方为当前选中经费的 余额 + 消费明细 + 增加消费（管理人）/ 仅查看。
 * ⚠️ 本页是二级页（navigateTo），走系统转场，不用 st-item 入场（见门禁 check-tab-enter ④）。
 *     结构：nav-bar（带回退） + 原生滚动（无 bottom-sheet，无需 page-meta 锁滚动）+ theme 挂卸。
 */
const api = require('../../utils/api');
const util = require('../../utils/util');
const request = require('../../utils/request');
const ms = require('../../utils/member-search');
const theme = require('../../utils/theme');
const feeMoney = require('../utils/fee-money');

/** 经费数据默认形状（与后端 feeSummary 对齐；未拉到时先用它占位） */
const EMPTY_FUND = {
  total: 0, expenseTotal: 0, balance: 0,
  totalText: '0', expenseText: '0', balanceText: '0', records: []
};

Page({
  data: {
    /* 首帧主题：同步注入，不等 onLoad 的异步 setData（深色模式不闪浅色） */
    tClass: theme.rootClass(),
    loading: true,
    failed: false,
    unbound: false,
    /** 删除确认框（2026-11-15）：delShow 控制显隐，delId 是待删记录 id */
    delShow: false,
    delId: 0,

    isCounselor: false,
    feeCanManageClass: false,
    feeCanManageLeague: false,
    showLeagueCard: false,
    /**
     * 班费/团费切换条：仅 showLeagueCard 时才有「团费」一项。
     * ⚠️ 形状必须是 **{ key, text }** —— 全站 <segmented> 的契约（组件内部渲染
     *    `{{item.text}}`、用 `value === item.key` 判高亮、wx:key="key"）。
     *    2026-10-28 真机：这里写成了 { value, label } ⇒ item.text 为 undefined ⇒
     *    控件渲染成**一个没有字的空胶囊**（用户报「左上角有没用的形状」），
     *    且 value === item.key 恒不成立 ⇒ 点了不高亮。别再改回去。
     */
    feeTabs: [{ key: 'class', text: '班费' }],

    feeType: 'class',          // 当前选中的经费：'class' | 'league'
    feeCanManage: false,       // 当前选中经费是否可管理
    navTitle: '班费',          // 导航标题随选中经费变化
    feeActive: EMPTY_FUND,     // 当前展示的经费（余额/明细）
    feeClass: EMPTY_FUND,      // 班费（恒拉取，切换不重拉）
    feeLeague: EMPTY_FUND,     // 团费（恒拉取，切换不重拉）

    /* 班费/团费跨班查看：**仅辅导员**的可查看班级列表（=staffClassIds）；其余身份恒空 */
    feeClassList: [],
    feeViewClassId: 0,

    /* 列表视图 / 表单视图（仅管理人可进表单）
       feeViewAnim：视图切换动画 class（v1.0.8.74）。首屏为空不播；每次切 list↔form
       与 feeView 同一次 setData 置 'vp-anim'，新插入的 .fee-vp 节点带 class 播一次淡入上浮。 */
    feeView: 'list',
    feeViewAnim: '',
    feeAmount: '',
    feeNote: '',
    feeImages: [],
    feeBusy: false,

    /* 2026-12-03 方案二：编辑态 0 = 新建、>0 = 正在编辑的记录 id；
       凭证图在编辑态只读展示（updateRecord 不动 images，增删图仍走卡片「追加图片」）。 */
    feeEditId: 0,
    /** 本地搜索关键字（备注 / 经手人），只作用于展示层 */
    feeSearch: '',
    /** 按「YYYY年M月」派生的分组视图（不落回 feeClass/feeLeague） */
    feeGroups: [],
    feeMatchCount: 0,
    /* 2026-12-19 方案②：按月 / 按人视图切换（纯展示态，默认按月，切班/切类型复位） */
    feeViewMode: 'month',
    feeViewItems: [{ key: 'month', text: '按月' }, { key: 'handler', text: '按人' }],
    feeHandler: { totalCents: 0, totalText: '0', totalCount: 0, rows: [] },
    /* 2026-12-23 方案1：按人视图展开态真源（页内内存，不落 storage；切班/切类型/搜索/凭证/切月复位） */
    feeHandlerOpen: {},
    /** 2026-12-09 方案三：余额消耗进度条（纯展示派生，不改后端余额口径） */
    feeProgress: { percent: 0, width: '0%', text: '0%', cls: 'empty', over: false, low: false },
    /* 2026-12-18 方案②：近 3 月消费迷你柱 + 最大单笔角标（只读派生，随 _refreshGroups 重算；切班/切类型自动复位） */
    feeMiniBars: [],
    feeBigBadge: null,
    /** 月度折叠态真源（页内内存，不落 storage）：key → 是否展开；切班/切类型复位 */
    feeMonthOpen: {},
    /* 2026-12-14 三项体验优化：整数分预扣余额预览 + 常用备注胶囊 */
    feePreview: null,
    feeNoteCaps: [],
    /* 2026-12-16 方案3：凭证快筛（'all' / 'with' / 'without'），与 feeSearch 叠加、只派发展示 */
    feeVoucher: 'all',
    feeVoucherItems: [
      { key: 'all', text: '全部' },
      { key: 'with', text: '有凭证' },
      { key: 'without', text: '无凭证' }
    ],
    feeSummaryText: ''
  },

  onLoad(options) {
    theme.mount(this);   // 深色模式（C-4）：挂 t-light / t-dark 到本页根节点
    const t = (options && options.type) || 'class';
    /* 「班级信息」页切班后带过来的 classId（2026-10-28）：作为「查看班级」的初始选中。
     * 不传（普通成员、或看的就是本班）时保持 0 ⇒ _loadFee 发 {} ⇒ 后端 resolveClassId 回落本班。
     * ⚠️ 这里只设初始值，切换器仍在辅导员手里（fee 页自己的 feeClassList）；
     *    _loadFeeClassList 的「oldSel 在列表内就保留」逻辑会尊重这个初值，不会弹回主班。 */
    const cid = Number(options && options.classId) || 0;
    this.setData({ feeType: t === 'league' ? 'league' : 'class', feeViewClassId: cid });
    // 进入即记一次曝光（与首页 fee_open 同源）
    if (getApp().track) getApp().track.action('fee_open', this.data.feeType);
  },

  onShow() {
    this._applyIdentity();
    this._loadFee(true);
  },

  onUnload() {
    theme.unmount(this);   // 深色模式（C-4）：摘掉主题订阅，否则 setData 到已销毁实例
  },

  /** 身份与权限（仅取班费相关字段）：判定统一走 util.feeRights（与首页/我的页同源）。
   *  同时决定 团费 切换项是否出现、跨班查看列表是否拉取。 */
  _applyIdentity() {
    const app = getApp();
    const p = (app && app.globalData && app.globalData.profile) || null;
    const isSuper = !!(app && app.isSuper && app.isSuper());
    const isCounselor = !!(p && p.groupTag === 'X');
    const feeR = util.feeRights({
      isSuper,
      position: p ? p.position : '',
      feeRights: p ? p.feeRights : null
    });
    const showLeagueCard = feeR.showLeagueCard;
    // ⚠️ 字段名必须用组件的契约 { key, text }（components/segmented 的 properties 与 wxml
    //    都只认这两个名字）。写成 { value, label } 的后果：文字取不到 → 渲染成一个**没有字的
    //    空胶囊**（用户报「左上角有没用的形状」，2026-10-27），且 value === item.key 恒不成立
    //    ⇒ 点了也不高亮。别改回去。
    const tabs = [{ key: 'class', text: '班费' }];
    if (showLeagueCard) tabs.push({ key: 'league', text: '团费' });
    // 若（理论上不会）权限丢掉导致当前选中的是团费，回落班费
    const feeType = (this.data.feeType === 'league' && !showLeagueCard) ? 'class' : this.data.feeType;
    this.setData({
      isCounselor,
      feeCanManageClass: feeR.canManageClass,
      feeCanManageLeague: feeR.canManageLeague,
      showLeagueCard,
      feeTabs: tabs,
      feeType,
      unbound: !p,
      loading: !!p   // 未绑定时直接进 unbound 态，不卡加载骨架
    });
    // 班费/团费跨班查看（v0.7.43）：**仅辅导员**可切班看其负责班级的钱。
    if (isCounselor && !this.data.feeClassList.length) this._loadFeeClassList();
    this._syncActive();
  },

  /** 当前选中经费 → 同步 feeActive / feeCanManage / 导航标题 */
  _syncActive() {
    const type = this.data.feeType;
    const canManage = !!(type === 'class' ? this.data.feeCanManageClass : this.data.feeCanManageLeague);
    const fund = type === 'class' ? this.data.feeClass : this.data.feeLeague;
    this.setData({
      feeActive: fund,
      feeCanManage: canManage,
      navTitle: type === 'class' ? '班费' : '团费'
    });
    // 2026-12-14：切班/切经费同步重算备注胶囊与预扣预览（单一真源 fee-money）
    this.setData({ feeNoteCaps: feeMoney.topNotes(fund && fund.records, 6) });
    this._refreshPreview();
    this._refreshGroups();
  },
  /** 表单金额/编辑态变化时重算预计余额（整数分，编辑态回补原金额差额） */
  _refreshPreview() {
    this.setData({
      feePreview: feeMoney.previewBalance(this.data.feeActive, this.data.feeAmount, this.data.feeEditId)
    });
  },

  /* ---------------- 班费 / 团费（从首页迁出，逻辑不变） ---------------- */
  _fmtMoney(n) {
    const v = Number(n) || 0;
    const sign = v < 0 ? '-' : '';
    const s = Math.abs(v).toFixed(2).replace(/\.?0+$/, '');
    return sign + s;
  },
  _fmtFund(f) {
    f = f || {};
    return {
      total: Number(f.total) || 0,
      expenseTotal: Number(f.expenseTotal) || 0,
      balance: Number(f.balance) || 0,
      totalText: this._fmtMoney(f.total),
      expenseText: this._fmtMoney(f.expenseTotal),
      balanceText: this._fmtMoney(f.balance),
      records: (f.records || []).map(rec => ({
        id: rec.id,
        amount: Number(rec.amount) || 0,
        amountText: this._fmtMoney(rec.amount),
        note: rec.note || '',
        images: rec.images || [],
        createdAt: rec.createdAt || '',
        operatorName: rec.operatorName || ''
      }))
    };
  },
  /**
   * 2026-12-09 方案三：余额消耗进度条（**纯展示派生**，不改后端余额口径）。
   * 边界：total<=0 → 0% 安全空态（不产生 NaN/Infinity）；
   *       超支（expenseTotal>total 或 balance<0）→ 封顶 100% + 警示态；
   *       剩余占比<20% → 低余额预警语义色；全部走主题令牌适配深浅色。
   */
  _deriveProgress(f) {
    const total = Number(f && f.total) || 0;
    const expense = Number(f && f.expenseTotal) || 0;
    const balance = Number(f && f.balance) || 0;
    if (!(total > 0)) {
      return { percent: 0, width: '0%', text: '0%', cls: 'empty', over: false, low: false };
    }
    const over = expense > total || balance < 0;
    const pct = over ? 100 : Math.max(0, Math.min(100, Math.round((expense / total) * 100)));
    const low = !over && (balance / total) < 0.2;
    return {
      percent: pct,
      width: pct + '%',
      text: pct + '%',
      cls: over ? 'over' : (low ? 'low' : 'normal'),
      over,
      low
    };
  },

  /**
   * 2026-12-03 方案二：月度分组 + 本地搜索（**纯展示层派生**）。
   * ⚠️ 只读 records，绝不修改 feeClass / feeLeague 底层数组；余额仍由后端
   *    `total - SUM(amount)` 决定，这里的 group.amount 只是该月记录的展示小计。
   * 后端已按 created_at DESC 返回，分组按首次出现顺序即倒序，无需再排。
   */
  _deriveGroups(records, keyword, voucher) {
    const list = Array.isArray(records) ? records : [];
    /* 2026-12-16 方案3：第三参默认 'all' 保持旧二参签名兼容（门禁回放用二参）；
       凭证筛选与关键词叠加，只筛展示分组，不改 feeClass/feeLeague 真源。 */
    const v = String(voucher == null ? 'all' : voucher);
    const byVoucher = v === 'all' ? list : list.filter(r => v === 'with' ? feeMoney.hasVoucher(r) : !feeMoney.hasVoucher(r));
    const kw = String(keyword || '').trim().toLowerCase();
    const matched = kw ? byVoucher.filter((r) =>
      String(r.note || '').toLowerCase().indexOf(kw) >= 0 ||
      String(r.operatorName || '').toLowerCase().indexOf(kw) >= 0 ||
      ms.matchName(r.operatorName, kw)
    ) : byVoucher;
    const map = {};
    const groups = [];
    matched.forEach((r) => {
      const ym = /^(\d{4})-(\d{2})/.exec(String(r.createdAt || ''));
      const key = ym ? (ym[1] + '-' + ym[2]) : '';
      const label = ym ? (Number(ym[1]) + '年' + Number(ym[2]) + '月') : '未标日期';
      let g = map[key];
      if (!g) {
        g = { key, label, amount: 0, count: 0, records: [] };
        map[key] = g;
        groups.push(g);
      }
      g.amount += Number(r.amount) || 0;
      g.count += 1;
      g.records.push(r);
    });
    return groups.map((g) => Object.assign({}, g, { amountText: this._fmtMoney(g.amount) }));
  },
  /** 由当前 feeActive + feeSearch 重算展示分组与进度条
   *  （四处调用：拉数回填 / 切班费团费 / 输入搜索 / 月度折叠切换）。
   *  2026-12-09：默认只展开最近 1 个月；搜索命中月临时全展、清空恢复当前折叠态；
   *  折叠态仅存页内 data 不落 storage。 */
  _refreshGroups() {
    const fund = this.data.feeActive || EMPTY_FUND;
    const voucher = String(this.data.feeVoucher || 'all');
    const groups = this._deriveGroups(fund.records, this.data.feeSearch, voucher);
    let count = 0;
    /* 2026-12-19：按人汇总直接吃月度分组已筛好的 records（凭证+关键词同源），
       不重写筛选逻辑（M1），也不回写 feeClass/feeLeague 真源（M5）。 */
    const matched = [];
    groups.forEach((g) => {
      count += g.count;
      (g.records || []).forEach((r) => matched.push(r));
    });
    const kw = String(this.data.feeSearch || '').trim();
    /* 2026-12-16：搜索态或凭证筛选态只算展示层 view，绝不回写折叠态（与搜索态同口径 M5） */
    const filtered = !!kw || voucher !== 'all';
    const stored = this.data.feeMonthOpen || {};
    const nextOpen = {};
    const view = groups.map((g, i) => {
      const k = g.key || ('__i' + i);
      // 搜索 / 凭证筛选时命中月临时全展（仅展示层），清空后恢复每个 key 已存的折叠态
      const opened = filtered ? true : (Object.prototype.hasOwnProperty.call(stored, k) ? !!stored[k] : (i === 0));
      nextOpen[k] = opened;
      return Object.assign({}, g, { open: opened });
    });
    /* 2026-12-23 方案1：按人汇总同源派生明细，展开态只活页内内存且不污染真源；
       展开态直接由 feeHandlerOpen 派生，与 onFeeHandlerTap 的 !row.open 翻转严格同源（M5）。
       筛选变更入口（onFeeSearchInput/onFeeSearchClear/onFeeVoucher）已主动清空 feeHandlerOpen，
       故筛选态展开后即使刷新也不会因强制 row.open=false 与 openMap 分裂而静默失效。 */
    const handler = feeMoney.byHandlerSummary(matched);
    const hOpen = this.data.feeHandlerOpen || {};
    handler.rows.forEach((row) => { row.open = !!hOpen[row.name]; });
    const patch = {
      feeGroups: view,
      feeMatchCount: count,
      feeProgress: this._deriveProgress(fund),
      /* 2026-12-18 方案②：柱与角标只从当前经费记录派生，不回写 feeMonthOpen / feeSearch（M5） */
      feeMiniBars: feeMoney.recentSpendBars(fund.records, 3),
      feeBigBadge: feeMoney.bigSpendBadge(fund.records),
      feeHandler: handler,
      /* 只读摘要：全期对账 + 当前凭证筛选态，随每次重算同步刷新 */
      feeSummaryText: feeMoney.reconcileSummary(fund).text + ' ｜ ' + feeMoney.voucherSummary(fund.records, voucher).text
    };
    if (!filtered) patch.feeMonthOpen = nextOpen;
    this.setData(patch);
  },

  /** 2026-12-09 方案三：月度头点击折叠/展开（只改展示层 feeGroups，不碰底层记录与余额口径） */
  onFeeMonthTap(e) {
    // 搜索 / 凭证筛选态全展，点月头不误折叠、不回写折叠态（M5）
    if (this.data.feeSearch || String(this.data.feeVoucher || 'all') !== 'all') return;
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const i = Number(ds.i) || 0;
    const g = this.data.feeGroups[i];
    if (!g) return;
    const k = g.key || ('__i' + i);
    const next = !g.open;
    const openMap = Object.assign({}, this.data.feeMonthOpen || {});
    openMap[k] = next;
    const groups = this.data.feeGroups.map((x, idx) => (idx === i ? Object.assign({}, x, { open: next }) : x));
    this.setData({ feeGroups: groups, feeMonthOpen: openMap });
  },

  /** 2026-12-09 方案三：按 feeGroups 同源数据复制当月公示（catchtap 阻断冒泡，不触发折叠） */
  onFeeCopyMonth(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const i = Number(ds.i) || 0;
    const g = this.data.feeGroups[i];
    if (!g) return;
    const typeText = this.data.feeType === 'league' ? '团费' : '班费';
    const lines = [typeText + ' · ' + g.label, '共 ' + g.count + ' 笔 · 月支出 ¥' + g.amountText];
    (g.records || []).forEach((r) => {
      const who = r.operatorName ? '（' + r.operatorName + '）' : '';
      lines.push(String(r.createdAt || '').slice(0, 10) + '  -¥' + (r.amountText || '') + (r.note ? '  ' + r.note : '') + who);
    });
    const text = lines.join('\n');
    wx.setClipboardData({
      data: text,
      success: () => util.toast('本月公示已复制'),
      fail: () => util.toast('复制失败，请手动复制')
    });
  },
  onFeeSearchInput(e) {
    this.setData({ feeSearch: String((e && e.detail && e.detail.value) || ''), feeHandlerOpen: {} }, () => this._refreshGroups());
  },

  /**
   * 班费 / 团费：拉取余额与明细（不阻塞首屏）。
   * 班费与团费**一次性**都拉回来，切换只换展示对象、不重拉（省一次请求）。
   * 写操作传 force 跳过 2s 去重窗口（否则「刚提交完」会被去重吃掉，看起来像没保存）。
   * @param {boolean} [force] 强制刷新
   */
  _loadFee(force) {
    if (this.data.unbound) return;
    const now = Date.now();
    if (!force) {
      if (this._feeLoading) return;
      if (this._feeLoadedAt && now - this._feeLoadedAt < 2000) return;
    }
    this._feeLoading = true;
    this._feeLoadedAt = now;
    // 跨班查看：把当前选中的查看班级带给后端（0/空=本人主班，resolveClassId 回退）
    const viewCid = Number(this.data.feeViewClassId) || 0;
    const arg = viewCid ? { classId: viewCid } : {};
    api.feeSummary(arg, { toast: false })
      .then((r) => {
        const feeClass = this._fmtFund(r && r.class);
        const feeLeague = this._fmtFund(r && r.league);
        const type = this.data.feeType;
        const feeActive = type === 'class' ? feeClass : feeLeague;
        const canManage = !!(type === 'class' ? this.data.feeCanManageClass : this.data.feeCanManageLeague);
        this.setData({
          loading: false, failed: false,
          // ⚠️ 这里必须是局部量 canManage。写成 feeCanManage 会 ReferenceError（data 上没有
          //    这个键时 setData 不报错，但取值时抛），而下面的 catch 会把成功响应也画成失败页。
          //    2026-10-28 实踩：班费页恒显「数据没加载出来」，云函数本身 errCode 0 完全正常。
          feeClass, feeLeague, feeActive, canManage
        }, () => this._refreshGroups());
      })
      .catch((e) => {
        // 不吞：真实原因（超时 / 业务码 / JS 异常）一律落 console，下次一眼可见
        console.error('[fee] getSummary failed', e);
        this.setData({ failed: true, loading: false });
      })
      .then(() => { this._feeLoading = false; });
  },
  /**
   * 班费/团费跨班查看（v0.7.43）：拉「可查看班级」列表 —— **仅辅导员**。
   * 默认选中：若当前 feeViewClassId 不在列表内（含初始 0），优先本人主班，否则第一班并强制重拉一次费用。
   */
  _loadFeeClassList() {
    api.classList({ all: true }, { toast: false })
      .then((list) => {
        const arr = Array.isArray(list) ? list : [];
        const ids = arr.map(c => Number(c.id));
        const oldSel = Number(this.data.feeViewClassId) || 0;
        let sel = oldSel;
        if (!ids.includes(sel)) {
          const own = Number((getApp() && getApp().globalData && getApp().globalData.profile || {}).classId) || 0;
          sel = ids.includes(own) ? own : (arr.length ? ids[0] : 0);
        }
        this.setData({ feeClassList: arr, feeViewClassId: sel });
        if (sel && sel !== oldSel) this._loadFee(true);
      })
      .catch(() => {});
  },
  /** 班费/团费切班：选中某个可查看班级后立即重拉该班的钱 */
  onFeeClassPick(e) {
    // 2026-11-14：来源从 chips 的 dataset 改为 class-picker 的 detail.id；
    // 两种都认（组件契约变更时不必回头找所有调用点）。
    const id = Number((e && e.detail && e.detail.id) ||
      (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id)) || 0;
    if (!id || id === Number(this.data.feeViewClassId)) return;
    // 2026-12-09：切班复位月度折叠态（默认只展最近 1 月）
    this.setData({ feeViewClassId: id, feeMonthOpen: {}, feeVoucher: 'all', feeViewMode: 'month' });
    this.setData({ feeHandlerOpen: {} });
    this._loadFee(true);
  },
  /** 顶端 segmented 切换 班费/团费：仅换展示对象，不重拉（数据已在 _loadFee 一次性拿回） */
  onTypeSwitch(e) {
    // ⚠️ segmented 只 emit key：取选中值必须读 e.detail.key（读成 value 会拿到字符串 "undefined"，
    //    表现就是「点了没反应」，见 check-segmented 的历史事故）
    const type = e.detail.key;
    if (type !== 'class' && type !== 'league') return;
    if (type === this.data.feeType) return;
    this.setData({ feeType: type, feeView: 'list', feeViewAnim: 'vp-anim', feeAmount: '', feeNote: '', feeImages: [], feeMonthOpen: {}, feeVoucher: 'all', feeViewMode: 'month' });
    this.setData({ feeHandlerOpen: {} });
    this._syncActive();
    if (getApp().track) getApp().track.action('fee_open', type);
  },
  /** 列表视图 → 表单视图（点「增加消费」）；仅管理人可进 */
  onFeeAddOpen() {
    if (!this.data.feeCanManage) return;
    this.setData({ feeView: 'form', feeViewAnim: 'vp-anim', feeEditId: 0, feeAmount: '', feeNote: '', feeImages: [] });
    this._refreshPreview();
  },
  /**
   * 2026-12-03 方案二：记录卡「编辑」入口，复用同一张内联表单。
   * 编辑态只带出金额 / 备注；凭证图只读展示（feeImages 里放云端 fileID，
   * 但 updateRecord 不改 images 列，WXML 在编辑态隐藏增删图控件）。
   */
  onFeeEditTap(e) {
    if (util.readonlyBlocked()) return;
    if (!this.data.feeCanManage) return;
    const id = Number(e.currentTarget.dataset.id);
    if (!id) return;
    const rec = ((this.data.feeActive && this.data.feeActive.records) || []).find(r => Number(r.id) === id);
    if (!rec) return;
    this.setData({
      feeView: 'form', feeViewAnim: 'vp-anim', feeEditId: id,
      feeAmount: String(rec.amount), feeNote: rec.note || '',
      feeImages: (rec.images || []).slice()
    });
    this._refreshPreview();
  },
  /** 给「已有消费记录」补图（仅管理人；当前图数 < 9 才能补）。选图即上传追加，不进表单。 */
  onFeeAppendTap(e) {
    if (util.readonlyBlocked()) return;   // 只读预览（演示班 / 体验版）：不选图、不上传
    if (!this.data.feeCanManage) return;
    const id = Number(e.currentTarget.dataset.id);
    if (!id) return;
    const rec = (this.data.feeActive && this.data.feeActive.records || []).find(r => Number(r.id) === id);
    if (!rec) return;
    const cur = (rec.images && rec.images.length) || 0;
    const left = 9 - cur;
    if (left <= 0) { util.toast('图片最多 9 张'); return; }
    wx.chooseMedia({
      count: left, mediaType: ['image'], sizeType: ['compressed'], sourceType: ['album', 'camera'],
      success: (r) => {
        const local = (r.tempFiles || []).map(f => f.tempFilePath).filter(Boolean).slice(0, left);
        if (!local.length) return;
        this._uploadAndAppend(id, local);
      }
    });
  },
  _uploadAndAppend(id, local) {
    if (util.readonlyBlocked()) return;   // 只读预览（演示班 / 体验版）：兜底拦截
    wx.showLoading({ title: '上传图片 0/' + local.length, mask: true });
    let done = 0;
    Promise.all(local.map((p, i) =>
      request.uploadFile('fee/' + Date.now() + '-' + i + '-' + Math.floor(Math.random() * 10000) + '.jpg', p)
        .then((fid) => { done++; wx.showLoading({ title: '上传图片 ' + done + '/' + local.length, mask: true }); return fid; })
        .catch(() => { throw new Error('图片上传失败'); })
    ))
      .then((fileIds) => {
        wx.hideLoading();
        return api.feeAppendImages({ type: this.data.feeType, id, images: fileIds });
      })
      .then(() => {
        wx.hideLoading();
        util.toast('已补充图片');
        this._loadFee(true);
      })
      .catch((err) => {
        wx.hideLoading();
        console.error('[fee] 补充图片失败', err);
        util.toast('补充图片失败，请重试');
      });
  },
  /** 表单视图 → 列表视图（点「返回」）；已填的内容清空，避免返回后再填出现残留 */
  onFeeFormBack() {
    this.setData({ feeView: 'list', feeViewAnim: 'vp-anim', feeAmount: '', feeNote: '', feeImages: [] });
    this.setData({ feeEditId: 0 });
    this._refreshPreview();
  },
  onFeeAmountInput(e) {
    this.setData({ feeAmount: String(e.detail.value || '') }, () => this._refreshPreview());
  },
  onFeeNoteInput(e) { this.setData({ feeNote: String(e.detail.value || '') }); },
  /** 搜索框一键清空：清词后由 _refreshGroups 恢复用户此前的月度折叠态 */
  onFeeSearchClear() {
    this.setData({ feeSearch: '', feeHandlerOpen: {} }, () => this._refreshGroups());
  },

  /** 2026-12-16 方案3：凭证快筛胶囊，与关键词叠加、只派发展示，绝不回写折叠态 */
  onFeeVoucher(e) {
    const key = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || 'all');
    if (key !== 'all' && key !== 'with' && key !== 'without') return;
    this.setData({ feeVoucher: key, feeHandlerOpen: {} }, () => this._refreshGroups());
  },
  /** 2026-12-19 方案②：按月 / 按人胶囊切换（纯展示态，不回写记录、搜索或折叠态） */
  onFeeViewSwitch(e) {
    // 原生 <view data-key catchtap> 的 e.detail 只含 x/y，读 e.detail.key 恒空（真机 100% 无反应）；
    // 与紧邻 onFeeVoucher 同口径读 currentTarget.dataset.key（M1/M3）。
    const key = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || '');
    if (key !== 'month' && key !== 'handler') return;
    if (key === this.data.feeViewMode) return;
    // 切回按月自动收起按人展开态（M5 防跨视图残留）
    this.setData({ feeViewMode: key, feeHandlerOpen: {} });
  },
  /** 2026-12-23 方案1：按人汇总行点击展开/收起该经手人的只读明细（页内内存，不落 storage） */
  onFeeHandlerTap(e) {
    const name = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.name) || '');
    if (!name) return;
    const row = ((this.data.feeHandler && this.data.feeHandler.rows) || []).find(r => r.name === name);
    if (!row) return;
    const openMap = Object.assign({}, this.data.feeHandlerOpen || {});
    /* 基于当前 row.open 翻转写回，与 _refreshGroups 的 !!hOpen[row.name] 严格同源（M5），
       杜绝筛选态展开后刷新再点一次静默失效的状态分裂。 */
    openMap[name] = !row.open;
    const rows = this.data.feeHandler.rows.map((r) => (r.name === name ? Object.assign({}, r, { open: openMap[name] }) : r));
    this.setData({ feeHandlerOpen: openMap, feeHandler: Object.assign({}, this.data.feeHandler, { rows }) });
  },
  /** 2026-12-23 方案1：复制单人脱敏报销单（catchtap 阻断冒泡防误折起） */
  onFeeHandlerCopy(e) {
    const name = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.name) || '');
    if (!name) return;
    const row = ((this.data.feeHandler && this.data.feeHandler.rows) || []).find(r => r.name === name);
    if (!row) return;
    const fundLabel = this.data.feeType === 'league' ? '团费' : '班费';
    const text = feeMoney.handlerCopyText(row, fundLabel);
    if (!text) return;
    wx.setClipboardData({
      data: text,
      success: () => util.toast('此人明细已复制'),
      fail: (err) => {
        console.error('[fee] 复制单人明细失败', err && (err.errMsg || err.stack) ? (err.errMsg || err.stack) : err);
        util.toast('复制失败，请重试');
      }
    });
  },

  /** 2026-12-16 方案3：复制当前对账汇总（全期 + 当前凭证筛选态），整数分口径、不写云端 */
  onFeeCopySummary() {
    const fund = this.data.feeActive || EMPTY_FUND;
    const text = feeMoney.reconcileSummary(fund).text + '\n'
      + feeMoney.voucherSummary(fund.records, this.data.feeVoucher).text;
    wx.setClipboardData({
      data: text,
      success: () => util.toast('汇总已复制'),
      fail: (e) => {
        console.error('[fee] 复制汇总失败', e && (e.errMsg || e.stack) ? (e.errMsg || e.stack) : e);
        util.toast('复制失败，请重试');
      }
    });
  },
  /** 常用备注胶囊：点一下回填备注（仅表单态可见） */
  onFeeNoteTap(e) {
    const note = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.note) || '');
    if (!note) return;
    this.setData({ feeNote: note });
  },
  onFeePickImage() {
    if (util.readonlyBlocked()) return;   // 只读预览（演示班 / 体验版）：不选图
    if (this.data.feeEditId) return;       // 编辑态不改图（新增/删除仍走卡片「追加图片」）
    const left = 9 - this.data.feeImages.length;
    if (left <= 0) { util.toast('图片最多 9 张'); return; }
    wx.chooseMedia({
      count: left, mediaType: ['image'], sizeType: ['compressed'], sourceType: ['album', 'camera'],
      success: (r) => {
        const add = (r.tempFiles || []).map(f => f.tempFilePath).filter(Boolean).slice(0, left);
        if (add.length) this.setData({ feeImages: this.data.feeImages.concat(add) });
      }
    });
  },
  onFeeRemoveImage(e) {
    if (this.data.feeEditId) return;       // 编辑态不改图
    const i = Number(e.currentTarget.dataset.i);
    const arr = this.data.feeImages.slice();
    if (i >= 0 && i < arr.length) { arr.splice(i, 1); this.setData({ feeImages: arr }); }
  },
  /**
   * 预览消费凭证图（v0.7.43）：取该条记录的全部图片一起进原生预览器，点任意一张即直接打开。
   * 以被点击图片自身（data-src）为准在整条记录图片数组里 indexOf 反查下标，
   * 规避嵌套 wx:for 内外层默认都叫 index 的坑。
   */
  onFeePreviewImage(e) {
    const ds = e.currentTarget.dataset;
    const recId = Number(ds.id);
    const tapped = ds.src || '';
    const rec = ((this.data.feeActive && this.data.feeActive.records) || [])
      .find(r => Number(r.id) === recId);
    const imgs = (rec && rec.images && rec.images.length) ? rec.images.slice()
      : (tapped ? [tapped] : []);
    if (!imgs.length) return;
    let idx = tapped ? imgs.indexOf(tapped) : -1;
    if (idx < 0) idx = Math.max(0, Number(ds.idx) || 0);
    if (idx >= imgs.length) idx = imgs.length - 1;
    this._previewImages(imgs, idx);
  },
  /** 图片预览统一实现：本地临时图直接看、cloud:// 先换临时 URL（两处共用，M1 同源） */
  _previewImages(imgs, idx) {
    const needCloud = imgs.some(u => typeof u === 'string' && u.indexOf('cloud://') === 0);
    if (!needCloud) {
      wx.previewImage({ urls: imgs, current: imgs[idx] });
      return;
    }
    request.getTempFileURL(imgs).then((map) => {
      const resolved = imgs.map(u => (map && map[u]) || '');
      const urls = resolved.filter(Boolean);
      if (!urls.length) { util.toast('图片预览失败'); return; }
      let i = urls.indexOf(resolved[idx]);
      if (i < 0) i = Math.min(idx, urls.length - 1);
      wx.previewImage({ urls, current: urls[i] });
    }).catch(() => util.toast('图片预览失败'));
  },
  /** 2026-12-03 方案二：表单缩略图点击放大核对（编辑态云端图 / 新建态本地临时图） */
  onFeeFormPreviewImage(e) {
    const idx = Number(e.currentTarget.dataset.i);
    const imgs = (this.data.feeImages || []).slice();
    if (!imgs.length || idx < 0 || idx >= imgs.length) return;
    this._previewImages(imgs, idx);
  },
  onFeeSubmit() {
    if (util.readonlyBlocked()) return;   // 只读预览（演示班 / 体验版）：不登记消费
    if (this.data.feeBusy) return;
    const amount = Number(this.data.feeAmount);
    if (!Number.isFinite(amount) || amount <= 0) { util.toast('请填写大于 0 的金额'); return; }
    /* 2026-12-03 方案二：编辑态只改金额/备注——不发通知、不上传图片、不动凭证图。
       后端 updateRecord 同样不碰 images 列，两端语义对齐（M5 状态语义契约）。 */
    const editId = Number(this.data.feeEditId) || 0;
    if (editId) {
      this.setData({ feeBusy: true });
      api.feeUpdateRecord({ type: this.data.feeType, id: editId, amount, note: this.data.feeNote.trim() })
        .then(() => {
          wx.hideLoading();
          util.toast('已保存修改');
          this.setData({ feeBusy: false, feeView: 'list', feeViewAnim: 'vp-anim', feeEditId: 0, feeAmount: '', feeNote: '', feeImages: [], feeMonthOpen: {} });
          this._loadFee(true);   // 金额变了余额要跟着变，搜索/分组也随新数据重算（最新月保持展开）
        })
        .catch((err) => {
          this.setData({ feeBusy: false });
          console.error('[fee] 编辑消费失败', err);
          util.toast('保存失败，请重试');
        });
      return;
    }
    const localImgs = this.data.feeImages.slice();
    this.setData({ feeBusy: true });
    Promise.resolve()
      .then(() => {
        if (!localImgs.length) return [];
        wx.showLoading({ title: '上传图片 0/' + localImgs.length, mask: true });
        let done = 0;
        return Promise.all(localImgs.map((p, i) =>
          request.uploadFile('fee/' + Date.now() + '-' + i + '-' + Math.floor(Math.random() * 10000) + '.jpg', p)
            .then((id) => { done++; wx.showLoading({ title: '上传图片 ' + done + '/' + localImgs.length, mask: true }); return id; })
            .catch(() => { throw new Error('图片上传失败'); })
        ));
      })
      .then((fileIds) => {
        wx.hideLoading();
        return api.feeAddExpense({ type: this.data.feeType, amount, note: this.data.feeNote.trim(), images: fileIds });
      })
      .then(() => {
        wx.hideLoading();
        util.toast('已登记消费');
        // 提交成功回到列表视图；force 立刻拉新值，不能被 2s 去重吃掉
        this.setData({ feeBusy: false, feeView: 'list', feeViewAnim: 'vp-anim', feeAmount: '', feeNote: '', feeImages: [], feeMonthOpen: {} });
        this._loadFee(true);
      })
      .catch((err) => {
        wx.hideLoading();
        this.setData({ feeBusy: false });
        console.error('[fee] 登记消费失败', err);
        util.toast('登记失败，请重试');
      });
  },
  /** 点「删除」→ 先弹站内确认框（2026-11-15：恢复成弹窗确认，不再用长按圆环） */
  onFeeDeleteTap(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (!id) return;
    this.setData({ delId: id, delShow: true });
  },
  onFeeDeleteCancel() { this.setData({ delShow: false, delId: 0 }); },
  onFeeDeleteConfirm() {
    const id = Number(this.data.delId);
    this.setData({ delShow: false });
    if (!id) return;
    api.feeDeleteRecord({ type: this.data.feeType, id })
      .then(() => {
        util.toast('已删除');
        // 2026-12-09：新增/编辑/删除后强制最新月展开，便于班委即时确认刚操作的条目
        this.setData({ feeMonthOpen: {} });
        this._loadFee(true);
      })
      .catch(() => {});
    this.setData({ delId: 0 });
  },

  onReload() { this._loadFee(true); },
  goBind() { wx.reLaunch({ url: '/pages/bind/index' }); },

  noop() {}
});
