/**
 * 班费（独立页，从首页底部弹层迁出；2026-10-27；2026-12-26 去掉团费仅留班费）
 * ------------------------------------------------------------
 * 入口：班级信息页「班费」子卡 → navigateTo 进本页。
 * 设计：仅保留班费（feeType 恒 'class'，入参 ?type=league 亦回落班费）；
 *       下方为班费的 余额 + 消费明细 + 增加消费（管理人）/ 仅查看。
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
     * 2026-12-26：团费入口下线，feeTabs 恒为单项班费、不再渲染切换条。
     * ⚠️ 形状仍守全站 <segmented> 的 { key, text } 契约（见 check-classinfo-fee）。
     */
    feeTabs: [{ key: 'class', text: '班费' }],

    feeType: 'class',          // 恒锁定 'class'（入参 ?type=league 亦回落班费）
    feeCanManage: false,       // 班费是否可管理
    navTitle: '班费',          // 导航标题恒为「班费」
    feeActive: EMPTY_FUND,     // 当前展示的班费（余额/明细）
    feeClass: EMPTY_FUND,      // 班费（恒拉取）
    feeLeague: EMPTY_FUND,     // 兼容保留：后端 getSummary 同包返回，前端不展示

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
    /* 2026-12-26 方案2：按金额降序排行（默认 false，派生自当前筛选明细，切班/切按人自动复位） */
    feeAmountRank: false,
    feeRankedRows: [],
    /* 2026-12-26 rework：迷你柱聚焦态（进 data 做高亮） */
    feeMiniFocusKey: '',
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
    /* 2026-12-31 方案2：支出用途构成统计（默认收起、只读整数分派生，切班复位收起） */
    feeCategoryOpen: false,
    feeCategory: { totalCents: 0, totalText: '0', totalCount: 0, rows: [] },
    feeSummaryText: ''
  },

  onLoad(options) {
    theme.mount(this);   // 深色模式（C-4）：挂 t-light / t-dark 到本页根节点
    /* 「班级信息」页切班后带过来的 classId（2026-10-28）：作为「查看班级」的初始选中。
     * 不传（普通成员、或看的就是本班）时保持 0 ⇒ _loadFee 发 {} ⇒ 后端 resolveClassId 回落本班。
     * ⚠️ 这里只设初始值，切换器仍在辅导员手里（fee 页自己的 feeClassList）；
     *    _loadFeeClassList 的「oldSel 在列表内就保留」逻辑会尊重这个初值，不会弹回主班。
     * 2026-12-26：入参 ?type=league 一律回落 'class'，仅保留班费。 */
    const cid = Number(options && options.classId) || 0;
    this.setData({ feeType: 'class', feeViewClassId: cid });
    // 进入即记一次曝光（与首页 fee_open 同源）
    if (getApp().track) getApp().track.action('fee_open', 'class');
  },

  onShow() {
    const app = getApp();
    this._applyIdentity();
    this._loadFee(true);
    // 无缓存冷启动（authChecked === false）：等登录就绪后补刷身份与费用，杜绝 unbound 态永不重拉（M1/M3/M5）
    if (!this._readyBound && app && app.globalData && app.globalData.authChecked === false && typeof app.ready === 'function') {
      this._readyBound = true;
      // app.ready() 是无参 Promise 方法（与 home/mine/duty 等 11 处同源，M1/M3）
      app.ready().then(() => {
        if (this._destroyed) return;
        this._applyIdentity();
        this._loadFee(true);
      }).catch((e) => console.error('[fee] app.ready failed', e && e.stack ? e.stack : e));
    }
  },

  onUnload() {
    this._destroyed = true;
    theme.unmount(this);   // 深色模式（C-4）：摘掉主题订阅，否则 setData 到已销毁实例
  },

  /** 身份与权限（仅取班费相关字段）：判定统一走 util.feeRights（与首页/我的页同源）。
   *  2026-12-26：团费入口下线，showLeagueCard 恒 false、feeType 恒 'class'；
   *  跨班查看列表拉取与班费权限位原样保留。 */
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
    // ⚠️ 字段名守组件契约 { key, text }（见 check-classinfo-fee，勿改 { value, label }）
    const tabs = [{ key: 'class', text: '班费' }];
    this.setData({
      isCounselor,
      feeCanManageClass: feeR.canManageClass,
      feeCanManageLeague: feeR.canManageLeague,
      showLeagueCard: false,
      feeTabs: tabs,
      feeType: 'class',
      unbound: !p,
      loading: !!p   // 未绑定时直接进 unbound 态，不卡加载骨架
    });
    // 跨班查看（v0.7.43）：**仅辅导员**可切班看其负责班级的钱。
    if (isCounselor && !this.data.feeClassList.length) this._loadFeeClassList();
    this._syncActive();
  },

  /** 班费 → 同步 feeActive / feeCanManage / 导航标题（恒「班费」） */
  _syncActive() {
    const fund = this.data.feeClass;
    this.setData({
      feeActive: fund,
      feeCanManage: !!this.data.feeCanManageClass,
      navTitle: '班费'
    });
    // 2026-12-14：切班同步重算备注胶囊与预扣预览（单一真源 fee-money）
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
    /* 2026-12-31 方案2 rework：点类别回填的 key 经 normalizeNoteKey 剥离标点/空白/量词，
       与原始子串 indexOf 同源匹配（key 非空才启用），保证点任意非禁用类别均准确筛出该类全部记录；
       普通关键词搜索仍走原子串/经手人逻辑，向后兼容（M1 单一真源）。 */
    const normKw = feeMoney.normalizeNoteKey(kw);
    const matched = kw ? byVoucher.filter((r) =>
      String(r.note || '').toLowerCase().indexOf(kw) >= 0 ||
      (!!normKw && String(feeMoney.normalizeNoteKey(r.note)).indexOf(normKw) >= 0) ||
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
      /* 2026-12-26：金额排行与「复制当前明细」同取当前筛选后的 matched（凭证+搜索同源），
         不污染 feeClass/feeMonthOpen 真源（M5）。 */
      feeRankedRows: feeMoney.sortByAmountDesc(matched),
      feeHandler: handler,
      /* 2026-12-31 方案2：支出用途构成与当前筛选 matched 同源，整数分守恒 */
      feeCategory: feeMoney.byNoteCategorySummary(matched),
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
    const lines = ['班费 · ' + g.label, '共 ' + g.count + ' 笔 · 月支出 ¥' + g.amountText];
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
    this._clearMiniFocus();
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
    // 切班并发乱序守卫：旧班回包/超时均不得覆写新班的余额明细与成功态（M3/M5）
    const seq = (this._feeSeq = (this._feeSeq || 0) + 1);
    // 跨班查看：把当前选中的查看班级带给后端（0/空=本人主班，resolveClassId 回退）
    const viewCid = Number(this.data.feeViewClassId) || 0;
    const arg = viewCid ? { classId: viewCid } : {};
    api.feeSummary(arg, { toast: false })
      .then((r) => {
        if (this._destroyed || seq !== this._feeSeq) return;
        this._feeLoading = false;
        const feeClass = this._fmtFund(r && r.class);
        const feeLeague = this._fmtFund(r && r.league);
        // 2026-12-26：仅保留班费，feeActive 恒取 feeClass、canManage 恒取班费管理权
        const feeActive = feeClass;
        const canManage = !!this.data.feeCanManageClass;
        this.setData({
          loading: false, failed: false,
          // ⚠️ 这里必须是局部量 canManage（见 check-classinfo-fee 事故②）
          feeClass, feeLeague, feeActive, canManage,
          // 常用备注胶囊随真实经费记录同步重算（不与 _syncActive 的 EMPTY_FUND 态漂移，M1/M5）
          feeNoteCaps: feeMoney.topNotes(feeActive && feeActive.records, 6)
        }, () => { this._refreshGroups(); this._refreshPreview(); });
      })
      .catch((e) => {
        if (this._destroyed || seq !== this._feeSeq) return;
        this._feeLoading = false;
        // 不吞：真实原因（超时 / 业务码 / JS 异常）一律落 console，下次一眼可见
        console.error('[fee] getSummary failed', e);
        this.setData({ failed: true, loading: false });
      });
  },
  /**
   * 班费/团费跨班查看（v0.7.43）：拉「可查看班级」列表 —— **仅辅导员**。
   * 默认选中：若当前 feeViewClassId 不在列表内（含初始 0），优先本人主班，否则第一班并强制重拉一次费用。
   */
  _loadFeeClassList() {
    api.classList({ all: true }, { toast: false })
      .then((list) => {
        if (this._destroyed) return;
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
      .catch((e) => {
        if (this._destroyed) return;
        console.error('[fee] classList failed', e && e.stack ? e.stack : e);
      });
  },
  /** 班费/团费切班：选中某个可查看班级后立即重拉该班的钱 */
  onFeeClassPick(e) {
    // 2026-11-14：来源从 chips 的 dataset 改为 class-picker 的 detail.id；
    // 两种都认（组件契约变更时不必回头找所有调用点）。
    const id = Number((e && e.detail && e.detail.id) ||
      (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id)) || 0;
    if (!id || id === Number(this.data.feeViewClassId)) return;
    // 2026-12-09：切班复位月度折叠态（默认只展最近 1 月）
    this.setData({ feeViewClassId: id, feeMonthOpen: {}, feeVoucher: 'all', feeViewMode: 'month', feeAmountRank: false, feeSearch: '' }); // 切班清搜索词，防旧班备注过滤新班明细（M1/M5）
    this.setData({ feeHandlerOpen: {} });
    this.setData({ feeCategoryOpen: false });
    this._clearMiniFocus();
    this._loadFee(true);
  },
  /** 2026-12-26：团费入口下线，切换条已撤；保留方法壳兜底回落班费（兼容旧调用与门禁） */
  onTypeSwitch() {
    this.setData({ feeType: 'class', feeView: 'list', feeViewAnim: 'vp-anim', feeAmount: '', feeNote: '', feeImages: [], feeMonthOpen: {}, feeVoucher: 'all', feeViewMode: 'month', feeAmountRank: false });
    this.setData({ feeHandlerOpen: {} });
    this.setData({ feeCategoryOpen: false });
    this._clearMiniFocus();
    this._syncActive();
    if (getApp().track) getApp().track.action('fee_open', 'class');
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
    this._clearMiniFocus();
  },

  /** 2026-12-16 方案3：凭证快筛胶囊，与关键词叠加、只派发展示，绝不回写折叠态 */
  onFeeVoucher(e) {
    const key = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || 'all');
    if (key !== 'all' && key !== 'with' && key !== 'without') return;
    this.setData({ feeVoucher: key, feeHandlerOpen: {} }, () => this._refreshGroups());
    this._clearMiniFocus();
  },
  /** 2026-12-19 方案②：按月 / 按人胶囊切换（纯展示态，不回写记录、搜索或折叠态） */
  onFeeViewSwitch(e) {
    // 原生 <view data-key catchtap> 的 e.detail 只含 x/y，读 e.detail.key 恒空（真机 100% 无反应）；
    // 与紧邻 onFeeVoucher 同口径读 currentTarget.dataset.key（M1/M3）。
    const key = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || '');
    if (key !== 'month' && key !== 'handler') return;
    if (key === this.data.feeViewMode) return;
    // 切回按月自动收起按人展开态；切到按人自动关金额排行（M5 防跨视图残留）
    this.setData({ feeViewMode: key, feeHandlerOpen: {}, feeAmountRank: key === 'month' ? this.data.feeAmountRank : false });
    this._clearMiniFocus();
  },
  /** 2026-12-26 rework：迷你柱聚焦态单一真源复位 */
  _clearMiniFocus() {
    this._miniFocusKey = '';
    this.setData({ feeMiniFocusKey: '' });
  },
  /** 2026-12-26 方案2：点余额卡近 3 月迷你柱 → 切回按月、展开对应月并定位；再点同一柱取消聚焦 */
  onFeeMiniBarTap(e) {
    const key = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || '');
    if (!key) return;
    // 仅「按月非排行态」再点同柱才取消聚焦；切视图/切班已复位，故重点不静默失效（M3/M5）
    if (this._miniFocusKey === key && this.data.feeViewMode === 'month' && !this.data.feeAmountRank) {
      this._clearMiniFocus();
      return;
    }
    this._miniFocusKey = key;
    const openMap = Object.assign({}, this.data.feeMonthOpen || {});
    openMap[key] = true;
    // 不破坏筛选态折叠守卫：只改 feeMonthOpen 展示态与视图模式，不碰 feeSearch/feeVoucher
    this.setData({ feeViewMode: 'month', feeAmountRank: false, feeMiniFocusKey: key, feeMonthOpen: openMap }, () => {
      this._refreshGroups();
      if (typeof wx.pageScrollTo === 'function') wx.pageScrollTo({ selector: '#fee-m-' + key, duration: 200 });
    });
  },
  /** 2026-12-26 方案2：点最大单笔角标 → 切回按月、开金额排行并定位首位；不抹用户折叠态 feeMonthOpen（M5） */
  onFeeBigBadgeTap() {
    this._clearMiniFocus();
    this.setData({ feeViewMode: 'month', feeAmountRank: true }, () => {
      this._refreshGroups();
      if (typeof wx.pageScrollTo === 'function') wx.pageScrollTo({ selector: '.fee-rank', duration: 200 });
    });
  },
  /** 2026-12-26 方案2：按月区旁「按金额排序」轻开关（默认关闭、切班/切按人复位） */
  onFeeAmountRankTap() {
    this._clearMiniFocus();
    this.setData({ feeAmountRank: !this.data.feeAmountRank });
  },
  /** 2026-12-26 方案2：复制当前明细（与屏幕同源、脱敏、整数分合计自洽；catchtap 阻断冒泡） */
  onFeeRankCopy() {
    // 排行态屏幕为金额降序 feeRankedRows；按月态为 feeGroups 时间倒序展平，复制顺序必须与屏幕一致（M5）
    const rows = this.data.feeAmountRank
      ? (this.data.feeRankedRows || [])
      : (this.data.feeGroups || []).reduce((acc, g) => acc.concat((g && g.records) || []), []);
    const desc = this.data.feeAmountRank ? '按金额排序' : (this.data.feeVoucher === 'all' ? '' : '筛选后');
    const text = feeMoney.filteredDetailCopyText(rows, '班费', desc);
    if (!text) { util.toast('暂无可复制的消费明细'); return; }
    wx.setClipboardData({
      data: text,
      success: () => util.toast('当前明细已复制'),
      fail: (e) => {
        console.error('[fee] 复制当前明细失败', e && (e.errMsg || e.stack) ? (e.errMsg || e.stack) : e);
        util.toast('复制失败，请重试');
      }
    });
  },
  /** 2026-12-31 方案2：支出构成折叠/展开（默认收起，切班复位） */
  onFeeCategoryToggle() {
    this.setData({ feeCategoryOpen: !this.data.feeCategoryOpen });
  },
  /** 2026-12-31 方案2：点类别回填 feeSearch 筛出对应明细与凭证；归并「其他」/空备注仅查看 */
  onFeeCategoryTap(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const key = String(ds.key || '');
    if (ds.disabled === '1' || !key) {
      util.toast('该类别包含多个用途，仅可查看');
      return;
    }
    this.setData({ feeSearch: key, feeHandlerOpen: {} }, () => this._refreshGroups());
    this._clearMiniFocus();
  },
  /** 2026-12-31 方案2：复制支出构成公示（脱敏、零外链、空返回空串） */
  onFeeCategoryCopy() {
    const text = feeMoney.categoryCopyText(this.data.feeCategory, '班费');
    if (!text) { util.toast('暂无可复制的支出构成'); return; }
    wx.setClipboardData({
      data: text,
      success: () => util.toast('支出构成已复制'),
      fail: (e) => {
        console.error('[fee] 复制支出构成失败', e && (e.errMsg || e.stack) ? (e.errMsg || e.stack) : e);
        util.toast('复制失败，请重试');
      }
    });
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
    const fundLabel = '班费';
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
