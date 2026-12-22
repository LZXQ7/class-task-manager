/**
 * P7 · 我的（Tab 4）+ 内联 P8 关于 / 我的申请
 * （成员与分组已迁出到独立页 pages/roster/index，由首页「成员与分组」入口进入）
 */
const api = require('../../utils/api');
const util = require('../../utils/util');
const subscribe = require('../../utils/subscribe');
const pageAnim = require('../../utils/page-anim');
const config = require('../../utils/config');
const impersonate = require('../../utils/impersonate');
const theme = require('../../utils/theme');
const textClean = require('../../utils/ai-text-clean');

/**
 * 智能排班固定 DeepSeek（2026-11-21 收敛）：不再提供多服务商预设 / 接口地址输入，
 * 密钥与模型之外的一切都走 ai-proxy 默认 https://api.deepseek.com。
 * 保存/测试/获取模型时显式传空 baseUrl，强制回落官方默认，顺带冲掉历史自定义地址。
 */
const AI_DEFAULTS = { provider: 'deepseek', baseUrl: '' };

/** 数据新鲜度窗口：切换回「我的」时，只要在这个窗口内拉过数据，就直接复用、不再发起请求 */

/* 🔴 2026-11-15：换班状态色改**主题令牌**（理由与 utils/util.js 的 DUTY_STATUS 同）。
 * 这组值由 `_loadApps` 写成 `statusBg / statusFg`，wxml 内联到 `.ap-status` 上 ——
 * 写死 hex 的话深色模式永远是浅底深字的一块浅色胶囊。浅色值与原来逐值相同。 */
const SWAP_STATUS = {
  PENDING_PEER: { text: '待对方确认', bg: 'var(--warning-bg, #FFF7E8)', fg: 'var(--warning, #FF7D00)' },
  PENDING_ADMIN: { text: '待管理员确认', bg: 'var(--brand-light, #F0F5FF)', fg: 'var(--brand, #3370FF)' },
  DONE: { text: '已完成', bg: 'var(--success-bg, #E8FFEA)', fg: 'var(--success, #00B42A)' },
  REJECTED: { text: '已拒绝', bg: 'var(--danger-bg, #FFECE8)', fg: 'var(--danger, #F53F3F)' },
  CANCELLED: { text: '已撤销', bg: 'var(--bg-fill, #F2F3F5)', fg: 'var(--text-3, #86909C)' }
};
const REASON_TEXT = { COURSE: '有课冲突', SICK: '身体不适', INTERN: '实习外出', OTHER: '其他' };

Page({
  data: {
    /* 首帧主题：同步注入，不等 onLoad 的异步 setData（深色模式不闪浅色） */
    tClass: theme.rootClass(),
    statusBarHeight: 20,
    /** Tab 入场动画序号：0 = 还没进过（播完整版），之后在 1 / 2 之间轮换（轻量版），见 utils/page-anim.js */
    animSeq: 0,
    /** 入场动画就绪标记（v0.7.31）：false = 根节点挂 pa-hold（块透明），等首屏身份+数据就绪再统一开播 */
    paReady: false,
    loading: true,
    profile: null,
    /** 头像图加载失败的 src（cloud:// 被清 / 网络问题）：记下**失败的那个** src，
        渲染时 `avatarUrl !== avatarErrSrc` 才显示图片，否则回落姓氏色块。
        换头像后 src 一变条件自动不成立 —— 不用在每个 setData profile 的地方补重置。 */
    avatarErrSrc: '',
    /** 头像回落字符（无头像 / 图片加载失败时显示）：有姓名取首字、无姓名「?」、未登录「我」。
        ⚠️ WXML 表达式不支持方法调用（slice 会静默失效，见 scripts/check-wxml.js），
           所以必须在 JS 算好再绑 —— 每个 setData profile 的地方都要同步带上它。 */
    avatarChar: '我',
    isAdmin: false,
    isSuper: false,
    /**
     * 排班域能力位（需求 D）：超管 | 本班生活委员。
     * 单一来源是 `auth.login` 下发的 canSchedule（经 app.canSchedule() 读），
     * 前端**不自己比对 position 字面量** —— 判定式散落两处必然漂移。
     * 只决定入口显隐，**不是安全边界**（真拦截在云函数 guard.requireScheduleAuth）。
     */
    canSchedule: false,
    /* 演讲排班入口（1.0.8.67）：与 canSchedule 同源的独立能力位 —— 学习委员只排演讲，
       值日仍归生活委员。真拦截在云函数 guard.requireSpeechAuth。 */
    canSpeech: false,
    /* -------- 更多 / 班费总额（2026-10-14，2026-12-07 修口径） --------
       showMore = 弹层内实际可见行的并集（值日排班 / 演讲排班 / 总额设置 / 超管入口），
       不再用消费登记权代理，杜绝「点开是空抽屉」；弹层内部每行仍按自己权限二次判定。 */
    showMore: false,
    moreShow: false,
    /* -------- 站内账号切换 / 二次确认（2026-11-15） --------
       🔴 原来是 wx.showActionSheet + wx.showModal —— 那是**微信原生弹窗**，
          颜色由客户端决定，小程序没有任何接口改它的背景 ⇒ 深色模式下必然是一块纯白
          （用户实拍两次）。现在拆成三个自绘弹层，全部走 --sheet-* / --dlg-* 令牌。 */
    accSheetShow: false,
    accList: [],
    demoConfirmShow: false,
    bindConfirmShow: false,
    bindConfirmTitle: '',
    bindConfirmOkText: '确定',
    /** 班费 / 团费总额设置权：班费 = 超管 / 生活委员；团费 = 超管 / 班长兼团支书 */
    feeCanSetTotalClass: false,
    feeCanSetTotalLeague: false,
    /** 「更多」里那行是否显示（任一总额设置权）+ 行尾金额摘要 */
    showFeeTotalRow: false,
    feeTotalRowText: '',
    /** 总额编辑弹层：分段切换（班费 ⇄ 团费，同值日页按日/按人的 segmented） */
    feeTotalShow: false,
    feeTotalTabs: [],
    feeTotalType: 'class',
    feeTotalCurrentText: '0',
    /** 两档各自的输入草稿：切换档位不丢已输入的内容 */
    feeInputClass: '',
    feeInputLeague: '',
    feeTotalBusy: false,
    /* 智能排班设置（自带密钥，跟随本人；仅 DeepSeek，2026-11-21 收敛）。
       ⚠️ aiKey 只用于**输入**，永不回填服务端明文（接口只回掩码）。
       接口地址不再展示/输入：固定走 ai-proxy 默认 DeepSeek（见 AI_DEFAULTS）。 */
    aiShow: false,
    aiModel: '',
    aiKey: '',
    aiKeyMask: '',
    aiConfigured: false,
    aiBusy: false,
    aiTestResult: '',
    /** 模型下拉项（始终至少 deepseek-chat；点「获取」后灌官方列表，选完不清空，可反复选） */
    aiModelOptions: ['deepseek-chat'],
    /** 当前选中项在 aiModelOptions 里的下标（picker value） */
    aiModelIndex: 0,
    isCounselor: false,
    /** 个人卡职位头衔（来自登录 profile.position；超管金 / 班委蓝 / 辅导员青） */
    selfTag: '',
    selfTier: '',
    /** 超管「切换测试账号」模拟态：true 时显示「恢复本人」入口 */
    switched: false,
    /**
     * 超管「切换体验版」演示态标记（2026-10-29）：true 时不显示顶部「模拟中」横幅，
     * 「我的 → 更多」里本按钮文案在「切换体验版 ⇄ 切换正式版」间切换承担退出入口。
     * 来源 app.globalData.demo（onSwitchDemo 进入时置 true，recover/boot 清 false）。
     */
    demo: false,
    /**
     * 真实绑定身份是超管（2026-11-13）：来源 app.globalData.realIsSuper（login 权威下发）。
     * 「更多」里「切换测试账号」「切换体验版 / 切换正式版」两行的可见性 = isSuper && realIsSuper ——
     * 口令页 / 一键体验进演示班的普通体验者，生效身份也是演示班超管（isSuper 为真），
     * 但本人不是超管（realIsSuper 为假），这两行对他们没有意义（点了只会报「仅超级管理员可切换」）。
     */
    realIsSuper: false,
    /**
     * 是否体验版（trial）（2026-10-29）：静态求值一次（wx.getAccountInfoSync 同步可用）。
     * 「返回登录页」的显示条件 = `demo && (!realIsSuper || isTrial)`（2026-11-13 扩展）：
     *   · 本人非超管（口令页 / 一键体验进来的体验者）→ 任何时候都显示，保证有退出口；
     *   · 本人是超管 → 仅体验版显示（正式版走「更多 → 切换正式版」，原行为不变）。
     * 异常一律按「非体验版」兜底。
     */
    isTrial: (function () {
      try { return wx.getAccountInfoSync().miniProgram.envVersion === 'trial'; } catch (e) { return false; }
    })(),
    /** 「切换测试账号」模拟态顶部横幅（v1.0.5）：非空即渲染红色护栏条，内含「恢复本人」 */
    impersonateBanner: '',
    /** 班级绑定入口开关（仅超管可见可操作，防爆破自动锁死后在这里开回） */
    bindOpen: true,
    stats: null,

    appShow: false,
    apps: [],
    /** 超管：全班待确认的换班申请（成员提交 → 生活委员拍板） */
    pendingSwaps: [],
    pendingCount: 0,

    aboutShow: false,
    appVersion: config.APP_VERSION,
    icpNo: config.ICP_NO,
    swapStatusMap: SWAP_STATUS,
    reasonMap: REASON_TEXT,

    /* 发送更新公告（v0.7.25→改，仅超管）：版本号/标题自动，只填内容 */
    anncShow: false,
    anncContent: '',
    anncBusy: false,

    /* 值日明细（需求：「待值日 / 已结束」数字可点开查看具体条目） */
    dutyListShow: false,
    dutyListLoading: false,
    dutyListTitle: '',
    dutyList: [],
    /* 2026-12-14：值日全览条目点开详情（复用既有 duty-sheet，自带 bottom-sheet）。
       列表先关、详情单弹层再开，两弹层不叠；changed 后刷新 mine 并置 dutyDirty。 */
    sheetShow: false,
    sheetDutyId: 0,

    /**
     * 深色模式总开关（config.DARK_MODE_ENABLED）—— 「外观」卡的整体显隐。
     * 直接取常量：首帧即正确，不用等 onLoad 补 setData（否则会先渲染一帧再抽掉，看着像跳）。
     */
    themeEnabled: config.DARK_MODE_ENABLED,

    /* 外观（深色模式 C-4）：紧凑三段控制（自动 / 浅色 / 深色），复用全站 segmented 组件。
       选项表静态写死在 data 里，不用 wxml 内联数组字面量（每次 setData 生成新数组浪费 diff）。 */
    themeSegs: [
      { key: 'system', text: '自动' },
      { key: 'light', text: '浅色' },
      { key: 'dark', text: '深色' }
    ],
    /** 当前模式（'system' | 'light' | 'dark'）—— 只读展示 + 点击切换用，别处不要散落字面量 */
    themeMode: 'system',

    /* -------- 赞赏组件（「喜欢开发者」，基础库 3.17.5+） --------
       官方兼容口径：新增组件在旧版本「不会被处理，但也不报错」⇒ 不挡就会在页尾留白。
       🔴 版本号必须逐段数值比较，不能按字符串比（官方明确 '2.29.1' > '2.3.0' 为 false）。
       取版本优先 wx.getAppBaseInfo（2.20.1+），低版本回落 getSystemInfoSync；
       取不到 / 抛错一律按「不支持」兜底 —— 宁可不显示，也不留一块空白占位。
       ⚠️ 全小程序只允许一个页面放 reward 组件，本页是唯一入口（见 index.wxml 页尾）。 */
    rewardSupported: (function () {
      try {
        const info = (wx.getAppBaseInfo && wx.getAppBaseInfo()) || wx.getSystemInfoSync();
        const cur = String((info && info.SDKVersion) || '').split('.').map(Number);
        const min = [3, 17, 5];
        for (let i = 0; i < min.length; i++) {
          const part = cur[i] || 0;
          if (part > min[i]) return true;
          if (part < min[i]) return false;
        }
        return true;
      } catch (e) {
        console.error('[mine] rewardSupported 探测失败', e);
        return false;
      }
    })()
  },

  onLoad() {
    const app = getApp();
    theme.mount(this);   // 深色模式（C-4）：挂 t-light / t-dark 到本页根节点
    // 「我的」页是 tab 页 ⇒ nav-bar 左上角**也有**切换按钮，用户可能从那里换主题。
    // 只在 onLoad 读一次 mode 会导致按钮切完、下面这排单选还显示旧档 ⇒ 另订一个订阅同步过来。
    this._syncTheme = () => {
      const m = theme.getMode();
      if (m !== this.data.themeMode) this.setData({ themeMode: m });
    };
    theme.onThemeChange(this._syncTheme);
    this._syncTheme();
    this.setData({ statusBarHeight: app.globalData.statusBarHeight || 20 });
  },

  onUnload() {
    theme.unmount(this);   // 深色模式（C-4）：摘掉主题订阅
    if (this._syncTheme) {
      theme.offThemeChange(this._syncTheme);
      this._syncTheme = null;
    }
  },

  /**
   * 外观三态切换（C-4）
   * ------------------------------------------------------------
   * ⚠️ 必须复用 nav-bar 的 applyTheme，不能直接调 theme.setMode：
   *    直接切 = 硬切，用户会看到一瞬间的色闪；走 nav-bar 才有圆形揭示，
   *    且与左上角按钮那条路径**完全同一段逻辑**（圆心、半径、两段式顺序都不会走样）。
   * 圆心用点击位置（clientX/Y，页面坐标）—— tap 事件的 detail.x/y 是相对触发元素的
   * 局部坐标，而单选行几乎横跨整屏，用局部坐标当圆心会明显偏。
   */
  onThemePick(e) {
    // segmented 组件 emit `change` → e.detail.key；白名单防脏值
    const key = String((e && e.detail && e.detail.key) || '');
    if (key !== 'system' && key !== 'light' && key !== 'dark') return;
    if (key === theme.getMode()) return;                                  // 原地再点一次：不播动画
    // 复用 nav-bar 的 applyTheme（圆形揭示）；不传圆心 = 屏幕中心
    const nav = this.selectComponent('#mnNav');
    if (nav && nav.applyTheme) {
      nav.applyTheme(key);
    } else {
      // 兜底：nav-bar 实例没拿到（不该发生）就直接切，绝不因为动效缺失而卡住功能
      theme.setMode(key);
      this.setData({ themeMode: key });
    }
  },

  onShow() {
    const app = getApp();
    if (app.track) app.track.pageView('mine');
    app.setTabBar(4);
    // v0.7.31：不再立即播 —— 等「身份(app.ready) + 首屏数据(loading=false)」就绪、或 READY_MS 兜底超时再统一开播
    pageAnim.playReady(this, getApp());
    const isSuperNow = !!(app && app.isSuper && app.isSuper());
    /* 排班域（需求 D）：「待确认换班」与「手动排班」入口改为按 canSchedule 显隐 ——
       生活委员也进了排班域，继续用 isSuper 会让 TA 看不到自己该处理的换班申请。 */
    const canScheduleNow = !!(app && app.canSchedule && app.canSchedule());
    const canSpeechNow = !!(app && app.canSpeech && app.canSpeech());
    const p = app.globalData.profile || null;
    this.setData(Object.assign({
      profile: p,
      avatarChar: this._avatarChar(p),
      isAdmin: !!(app && app.isAdmin && app.isAdmin()),
      isSuper: isSuperNow,
      canSchedule: canScheduleNow,
      canSpeech: canSpeechNow,
      isCounselor: !!(p && p.groupTag === 'X'),
      switched: !!(app.globalData.switched),
      demo: !!(app.globalData.demo),
      realIsSuper: !!(app.globalData.realIsSuper),
      impersonateBanner: impersonate.bannerText(),
      bindOpen: !!(app.globalData.config && app.globalData.config.bindOpen !== false),
      selfTag: this._selfRoleTag().text,
      selfTier: this._selfRoleTag().tier
    }, this._feeFlags()));
    this.load();
    if (canScheduleNow) {
      this._loadPending();
      // 「智能排班设置」行的「已配置」角标（只取掩码，不取明文）
      this._loadAiSetting();
    }
    // v0.7.32 问题③：超管预取「可切换的测试账号」→ 点「切换测试账号」时立即弹 ActionSheet
    if (isSuperNow) this._loadTestAccounts();
    // 登录可能晚于 onShow 完成：就绪后补一次身份，否则排班负责人首屏看不到「待确认换班」
    if (app && app.globalData && !app.globalData.authChecked) {
      app.ready().then(() => {
        const s = !!(app.isSuper && app.isSuper());
        const cs = !!(app.canSchedule && app.canSchedule());
        const cp = !!(app.canSpeech && app.canSpeech());
        const p2 = app.globalData.profile || null;
        this.setData(Object.assign({
          profile: p2,
          avatarChar: this._avatarChar(p2),
          isAdmin: !!(app.isAdmin && app.isAdmin()),
          isSuper: s,
          canSchedule: cs,
          canSpeech: cp,
          isCounselor: !!(p2 && p2.groupTag === 'X'),
          switched: !!(app.globalData.switched),
          demo: !!(app.globalData.demo),
          realIsSuper: !!(app.globalData.realIsSuper),
          impersonateBanner: impersonate.bannerText()
        }, this._feeFlags()));
        if (cs) this._loadPending();
      });
    }
    if (app.globalData.openApps) {
      app.globalData.openApps = false;
      this.openApps();
    }
    /*
     * v0.7.32 问题②：切 tab 也做一次节流身份重校 —— 别人把你设为班委后，
     * 不必杀进程重开；身份变了就重套身份 + 重拉统计。
     */
    if (typeof app.recheckAuth === 'function') {
      app.recheckAuth().then((changed) => {
        if (!changed) return;
        const p3 = app.globalData.profile || null;
        this.setData(Object.assign({
          profile: p3,
          avatarChar: this._avatarChar(p3),
          isAdmin: !!(app.isAdmin && app.isAdmin()),
          isSuper: !!(app.isSuper && app.isSuper()),
          canSchedule: !!(app.canSchedule && app.canSchedule()),
          canSpeech: !!(app.canSpeech && app.canSpeech()),
          isCounselor: !!(p3 && p3.groupTag === 'X'),
          switched: !!(app.globalData.switched),
          demo: !!(app.globalData.demo),
          realIsSuper: !!(app.globalData.realIsSuper),
          impersonateBanner: impersonate.bannerText(),
          selfTag: this._selfRoleTag().text,
          selfTier: this._selfRoleTag().tier
        }, this._feeFlags()), () => this.load());
      }).catch(() => {});
    }
  },

  /** 个人卡职位头衔：超管金 / 班委蓝 / 辅导员青，由登录 profile 推导 */
  _selfRoleTag() {
    const app = getApp();
    const p = (app && app.globalData && app.globalData.profile) || this.data.profile;
    const rt = util.roleTag({
      isSuper: !!(app && app.isSuper && app.isSuper()),
      groupTag: p ? p.groupTag : '',
      role: p ? p.role : '',
      position: p ? p.position : ''
    });
    return rt || { text: '', tier: '' };
  },

  /** 头像回落字符：有姓名取首字、无姓名「?」、未登录「我」（与 avatar-tag 组件的 firstChar 口径一致）。
      WXML 不支持方法调用，故在 JS 算好绑 avatarChar；profile 为 null 时给「我」。 */
  _avatarChar(p) {
    const n = (p && p.name) ? String(p.name).trim() : '';
    return n ? n.slice(0, 1) : (p ? '?' : '我');
  },

  load(force) {
    /*
     * v0.7.16（需求③「本学期 / 待值日更新慢」）：改为 **SWR** ——
     * 旧值先显示（不清屏、不闪骨架），每次进入页面都**后台重拉**统计。
     * 旧实现有 20s 静默窗：被超管加值日 / 值日状态变化后切回「我的」，
     * 窗口内不重拉，表现为「数字要等几秒或来回切页才更新」。
     * duty.myStats 是一次小查询，每次 onShow 拉一遍没有性能顾虑；
     * `force` 语义保留（写操作后显式刷新），只是不再决定「拉不拉」。
     *
     * v1.0.6（真机反馈「待值日最后才显示出来」）：v0.7.16 只做了一半 ——
     * 「后台重拉」有了，但 stats 初始 null、**没有旧值回填**，统计卡
     * `wx:if="{{stats && ...}}"` 首帧整块空白，要等云函数往返（含 duty 冷启动）
     * 才出现；而其它卡（身份 / 日历 / 提醒开关）全是本地数据首帧就有，
     * 感知上就是「统计（待值日）最后才出来」。现在补上真缓存：
     * 每次 onShow 先回填**当前身份**上次成功的统计（key 按成员隔离，
     * 切换测试账号 / 换绑后各读各的），接口返回后原位刷新并写回缓存。
     */
    // 辅导员不参与值日：统计块对他整块不渲染（v0.7.17 需求⑤），这一次请求也一并省掉
    if (this.data.isCounselor) {
      this.setData({ loading: false, stats: null });
      return Promise.resolve();
    }
    const app = getApp();
    const p = app.globalData.profile || null;
    const cacheKey = p ? ('mnStats:' + p.class_id + ':' + p.id) : '';
    if (cacheKey) {
      const cached = wx.getStorageSync(cacheKey);
      if (cached && cached.termCount != null) {
        this.setData({ loading: false, stats: cached });
      }
    }
    return api.dutyMyStats({}, { toast: false })
      .then((r) => {
        this._hasData = true; this._lastLoad = Date.now();
        this.setData({ loading: false, stats: r });
        if (cacheKey) wx.setStorageSync(cacheKey, r);
      })
      .catch(() => this.setData({ loading: false }));
    /* v0.7.22 需求④：本页不再有「通知」入口 → 通知角标（_loadNoticeBadge）随之删除；
     * utils/notice 的列表缓存改由首页独力写入（首页的通知入口保留）。 */
  },

  /* v1.0.5：spring-scroll 下拉刷新 → 强制重载并收起指示器 */
  onRefresh() {
    Promise.resolve(this.load(true)).then(() => {
      const sc = this.selectComponent('#mineMain');
      if (sc && sc.finishRefresh) sc.finishRefresh();
    }).catch(() => {
      const sc = this.selectComponent('#mineMain');
      if (sc && sc.finishRefresh) sc.finishRefresh();
    });
  },

  /* ---------------- 切换测试账号（仅超管） ---------------- */
  /**
   * 拉 99 段测试账号 → ActionSheet 选择 → 切换身份。
   * 切换后所有云函数的生效身份变成目标账号（guard 按 impersonation 映射），
   * 真实 openid 仍是本人，随时可一键恢复。
   *
   * ⚠️ 数据源是 member.testAccountList，**不是** memberList({public:'manage'})（2026-10-08）：
   *   「所有人员列表不显示测试账号」是一律不显示（含超管），manage 照此执行后
   *   这个调试入口就再也拿不到人 —— 功能会被自己的规则干掉。
   *   两者是目的相反的两类列表，必须两个 action，不能靠参数开关混（见云函数注释）。
   */
  /** 预取可切换的测试账号：超管进页面就拉一次、缓存在实例上，
   *  点「切换测试账号」时**立即**弹 ActionSheet，不再现场等网络。 */
  _loadTestAccounts() {
    if (this._testAccounts) return;
    api.testAccountList({}, { toast: false })
      .then((list) => { this._testAccounts = list || []; })
      .catch(() => {});
  },
  /**
   * 打开「切换测试账号」列表（2026-11-15 改自 wx.showActionSheet）。
   *
   * 🔴 为什么不用原生 ActionSheet：它的底色由**微信客户端**决定，小程序没有任何 API
   *    能改（连 backgroundColor 都没有），深色模式下必然弹出一整块纯白面板 ——
   *    用户实拍两次。现在换成 bottom-sheet（贴底抽屉），材质走 --sheet-* 令牌，
   *    深浅色随主题自动翻转，观感与「更多」完全一致。
   *
   * itemList 的文案口径保持原样：`姓名（组别）`+ 超管后缀，辅导员特判为「辅导员」。
   */
  _showSwitchSheet(accounts) {
    if (!accounts || !accounts.length) { util.toast('没有可切换的测试账号'); return; }
    // 当前生效身份打「当前」标：原来原生 ActionSheet 无法表达选中态，这里顺带补上
    // ⚠️ profile 的形状是 { id, name, role, groupTag, studentNoMasked, status }（见 app.js），
    //    没有 memberId 字段 —— 这里必须读 id，写错就永远不会高亮。
    const meId = Number((this.data.profile && this.data.profile.id) || 0);
    const list = accounts.map((x) => ({
      id: x.id,
      current: !!meId && Number(x.id) === meId,
      label: x.name +
        (x.groupTag === 'X' ? '（辅导员）' : '（' + x.groupTag + ' 组）') +
        (x.isSuper ? ' · 超管' : '')
    }));
    this._accAccounts = accounts;
    this.setData({ accList: list, accSheetShow: true });
  },

  onAccClose() { this.setData({ accSheetShow: false }); },

  /** 选中一条：先收起列表（带退出动画），再切身份 —— 不叠两层弹层 */
  onAccPick(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const list = this.data.accList || [];
    if (!(idx >= 0) || idx >= list.length) return;
    const target = (this._accAccounts || [])[idx];
    if (!target) return;
    this.setData({ accSheetShow: false });
    if (list[idx].current) { util.toast('已经是这个身份了'); return; }
    api.switchAccount({ memberId: target.id }, { loading: '切换中' })
      .then(() => {
        // 演示态与切换测试账号共用同一个 impersonation 行（互斥）：一旦进入后者，前者标记必须清掉
        getApp().globalData.demo = false;
        this._afterSwitch('已切换为 ' + target.name);
      })
      .catch(() => {});
  },

  onSwitchAccount() {
    if (getApp().track) getApp().track.action('switch_account');
    // 已预取 → 立即弹；没预取到（首次进入 / 预取失败）→ 现拉一次再弹，并回填缓存
    if (this._testAccounts) { this._showSwitchSheet(this._testAccounts); return; }
    api.testAccountList({}, { toast: false })
      .then((list) => {
        this._testAccounts = list || [];
        this._showSwitchSheet(this._testAccounts);
      })
      .catch(() => {});
  },
  /** 顶部「模拟中」横幅的「恢复本人」（v1.0.5）：与其余 3 个 Tab 页共用同一份实现 */
  onRecoverSelf() {
    impersonate.recover();
  },
  /**
   * 体验版演示态 →「返回登录页」（口令页）（2026-10-29）：
   * 清演示身份（impersonation；并自愈旧版 reviewDemo 的真绑定污染）→ 未绑定 → reLaunch 回口令页。
   * 与「切换正式版」同一底层（impersonate.recover），但入口更直白、结果就是「回到登录页」。
   */
  onBackToLogin() {
    if (getApp().track) getApp().track.action('demo_back_login');
    impersonate.recover();
  },
  /**
   * 切换体验版 / 切换正式版（2026-10-29，仅超管）：一键 impersonate 到演示班 104 超管（全虚拟数据），
   * 无需第二账号、不解绑真实身份。与「切换测试账号」的区别：**不显示顶部「模拟中」横幅**
   * （避免打扰演示体验），而是让本按钮在「切换体验版 ⇄ 切换正式版」之间切换文案来承担退出入口。
   *   · 当前非演示态 → 点「切换体验版」进入（api.switchDemo + 置 g.demo=true）。
   *   · 当前已是演示态 → 点「切换正式版」退出（impersonate.recover 清 impersonation，reLaunch 回首页）。
   * 两种模拟态共用同一个 impersonation 行（互斥），故退出演示态不会影响「切换测试账号」的语义。
   */
  onSwitchDemo() {
    const app = getApp();
    // 已在体验版 ⇒ 点「切换正式版」退出演示态
    if (app.globalData.demo) {
      if (getApp().track) getApp().track.action('switch_demo_exit');
      impersonate.recover();   // 清 impersonation → switched/demo 一并失效，reLaunch 回首页
      return;
    }
    if (getApp().track) getApp().track.action('switch_demo');
    /* 🔴 2026-11-15：原来是 wx.showModal —— 微信原生弹窗，深色模式下必然是一块纯白卡片
       （客户端决定颜色，小程序改不了）。改成站内 <dialog>，走 --dlg-* 令牌。 */
    this.setData({ demoConfirmShow: true });
  },

  onDemoClose() { this.setData({ demoConfirmShow: false }); },

  onDemoConfirm() {
    const app = getApp();
    this.setData({ demoConfirmShow: false });
    api.switchDemo({}, { loading: '切换中' })
      .then((r) => {
        app.globalData.demo = true;   // 演示态标记：不显示顶部横幅、按钮变「切换正式版」
        this._afterSwitch('已切换为体验版 · ' + ((r && r.name) || '演示班'));
      })
      .catch(() => {});
  },
  /**
   * 绑定入口开关（仅超管）。关闭后所有人无法走「口令 → 选人 → 学号验证」流程，
   * 已绑定成员不受影响。防爆破自动锁死（24h 累计失败 ≥500）后在这里手动开回；
   * 开启前建议先确认失败日志（云函数日志 fn=auth ALERT）。
   */
  onToggleBind() {
    const next = !this.data.bindOpen;
    /* 同上方：wx.showModal 是原生弹窗，深色下纯白 ⇒ 换站内 <dialog> */
    this.setData({
      bindConfirmShow: true,
      bindConfirmTitle: next ? '开放班级绑定入口？' : '关闭班级绑定入口？关闭后新成员将无法绑定',
      bindConfirmOkText: next ? '开放' : '关闭'
    });
  },

  onBindConfirmClose() { this.setData({ bindConfirmShow: false }); },

  onBindConfirm() {
    const next = !this.data.bindOpen;
    this.setData({ bindConfirmShow: false });
    api.setBindOpen({ open: next }, { loading: '处理中' })
      .then(() => {
        this.setData({ bindOpen: next });
        util.toast(next ? '绑定入口已开放' : '绑定入口已关闭');
      })
      .catch(() => {});
  },

  _afterSwitch(tip) {
    const app = getApp();
    app.refreshAuth().then(() => {
      this.setData(Object.assign({
        profile: app.globalData.profile,
        avatarChar: this._avatarChar(app.globalData.profile),
        isAdmin: !!(app.isAdmin && app.isAdmin()),
        isSuper: !!(app.isSuper && app.isSuper()),
        /* 切换账号后权限整体变了（含排班域），canSchedule 必须一起补，
           否则从超管切到生活委员后「待确认换班」会沿用旧值不刷新 */
        canSchedule: !!(app.canSchedule && app.canSchedule()),
        canSpeech: !!(app.canSpeech && app.canSpeech()),
        switched: !!(app.globalData.switched),
        demo: !!(app.globalData.demo),
        realIsSuper: !!(app.globalData.realIsSuper),
        impersonateBanner: impersonate.bannerText()
      }, this._feeFlags()));
      util.toast(tip);
    }).catch(() => util.toast('已切换，下拉刷新后生效'));
  },

  /* ---------------- 更多 / 班费总额（2026-10-14） ----------------
   * 「更多」把低频的管理 / 设置入口收起来，让「我的」页保持干净；
   * 班费 / 团费总额原先在首页弹层，迁到这里的理由见 index.wxml 的注释。
   * ⚠️ 权限判定一律走 util.feeRights —— 与首页、后端 fee 云函数同一份实现。 */
  _feeFlags() {
    const app = getApp();
    const p = (app && app.globalData && app.globalData.profile) || this.data.profile;
    const r = util.feeRights({
      isSuper: !!(app && app.isSuper && app.isSuper()),
      position: p ? p.position : '',
      feeRights: p ? p.feeRights : null
    });
    /* 2026-12-07：showMore 必须 = 弹层内**实际可见行**的并集，不能用消费登记权 hasAny 代理 ——
       只被单独授予登记权的人会点开一个几乎空的抽屉；漏掉 canSpeech 则学习委员看不到演讲排班。
       弹层各行条件见 mine/index.wxml：isSuper(切换/绑定) / canSchedule(值日+智能) /
       canSpeech(演讲) / showFeeTotalRow(总额)，这里逐项对齐（M1）。 */
    const isSuper = !!(app && app.isSuper && app.isSuper());
    const showFeeTotalRow = r.canSetTotalClass || r.canSetTotalLeague;
    return {
      feeCanSetTotalClass: r.canSetTotalClass,
      feeCanSetTotalLeague: r.canSetTotalLeague,
      showMore: isSuper
        || !!(app && app.can && app.can('duty.schedule'))
        || !!(app && app.can && app.can('speech.schedule'))
        || showFeeTotalRow,
      showFeeTotalRow: showFeeTotalRow
    };
  },
  onMoreOpen() {
    this.setData({ moreShow: true });
    // 有总额设置权才拉汇总：用来显示当前总额、开编辑框时预填
    if (this.data.feeCanSetTotalClass || this.data.feeCanSetTotalLeague) this._loadFeeSummary();
  },
  onMoreClose() { this.setData({ moreShow: false }); },
  /**
   * 关掉「更多」**之后**再做事：给收起动画约 200ms 喘息。
   * 否则两个弹层同时过场（一个在退、一个在进），遮罩会瞬间叠深一层，看着像闪了一下。
   * ⚠️ 用 setTimeout 而不是直接连着 setData —— 同类多处都这么处理，见 utils/page-anim 的过场节奏。
   */
  _afterMoreClose(fn) {
    if (!this.data.moreShow) { fn(); return; }
    this.setData({ moreShow: false }, () => setTimeout(fn, 200));
  },
  onMoreSwitch() { this._afterMoreClose(() => this.onSwitchAccount()); },
  onMoreSwitchDemo() { this._afterMoreClose(() => this.onSwitchDemo()); },
  onMoreAi() { this._afterMoreClose(() => this.openAiSetting()); },
  onMoreManual() { this._afterMoreClose(() => this.goManual()); },
  onMoreSpeech() { this._afterMoreClose(() => this.goSpeech()); },
  _loadFeeSummary() {
    return api.feeSummary({}, { toast: false })
      .then((r) => {
        const c = (r && r.class) || {};
        const l = (r && r.league) || {};
        // 留一份原始值：打开编辑弹层时预填、保存后同步用（文本只是展示）
        this._feeRaw = { class: Number(c.total) || 0, league: Number(l.total) || 0 };
        // 「更多」行尾摘要：只显示你有设置权的那几档
        const parts = [];
        if (this.data.feeCanSetTotalClass) parts.push('班费 ¥' + this._fmtMoney(this._feeRaw.class));
        if (this.data.feeCanSetTotalLeague) parts.push('团费 ¥' + this._fmtMoney(this._feeRaw.league));
        this.setData({ feeTotalRowText: parts.join(' · ') });
        return this._feeRaw;
      })
      .catch(() => {});
  },
  /** 金额格式化：与首页 _fmtMoney 同口径（去掉多余的 0，保留两位以内的有效位） */
  _fmtMoney(n) {
    const v = Number(n) || 0;
    const sign = v < 0 ? '-' : '';
    return sign + Math.abs(v).toFixed(2).replace(/\.?0+$/, '');
  },
  /**
   * 打开总额弹层：按设置权生成分段档位（只有一档时不渲染分段控件）。
   * 两档草稿都按当前值预填 —— 用户是在「改」一个数，不是从空框开始猜。
   */
  onFeeTotalOpen() {
    const tabs = [];
    if (this.data.feeCanSetTotalClass) tabs.push({ key: 'class', text: '班费' });
    if (this.data.feeCanSetTotalLeague) tabs.push({ key: 'league', text: '团费' });
    if (!tabs.length) return;
    this._afterMoreClose(() => {
      this.setData({
        feeTotalShow: true,
        feeTotalTabs: tabs,
        feeTotalType: tabs[0].key,
        feeTotalBusy: false
      });
      this._prefillFeeInputs();
    });
  },
  /** 草稿预填：_feeRaw 已有就直接用；没有先拉一次汇总（拉不到就留空，别阻塞打开） */
  _prefillFeeInputs() {
    const apply = (raw) => {
      this.setData({
        feeInputClass: this._fmtMoney(raw.class),
        feeInputLeague: this._fmtMoney(raw.league),
        feeTotalCurrentText: this._fmtMoney(raw[this.data.feeTotalType])
      });
    };
    if (this._feeRaw) { apply(this._feeRaw); return; }
    this._loadFeeSummary().then((raw) => { if (raw) apply(raw); });
  },
  /** 分段切换（e.detail.key = 'class' | 'league'）；草稿各自持有，切回去输入还在 */
  onFeeTotalTab(e) {
    const key = String((e.detail && e.detail.key) || 'class');
    const cur = (this._feeRaw && this._feeRaw[key]) || 0;
    this.setData({
      feeTotalType: key,
      feeTotalCurrentText: this._fmtMoney(cur)
    });
  },
  onFeeTotalInput(e) {
    const v = String(e.detail.value || '');
    if (this.data.feeTotalType === 'league') this.setData({ feeInputLeague: v });
    else this.setData({ feeInputClass: v });
  },
  onFeeTotalClose() { this.setData({ feeTotalShow: false }); },
  onFeeTotalSave() {
    if (this.data.feeTotalBusy) return;
    const type = this.data.feeTotalType;
    const total = Number(type === 'league' ? this.data.feeInputLeague : this.data.feeInputClass);
    if (!Number.isFinite(total) || total < 0) { util.toast('请填写不小于 0 的总额'); return; }
    this.setData({ feeTotalBusy: true });
    api.feeSetTotal({ type, total })
      .then(() => {
        util.toast('已保存' + (type === 'league' ? '团费' : '班费') + '总额');
        // 本地同步：当前档的「当前值」与草稿，避免保存后框里还是旧数
        if (this._feeRaw) this._feeRaw[type] = total;
        this.setData({
          feeTotalBusy: false,
          feeTotalCurrentText: this._fmtMoney(total)
        });
        // 「更多」行尾的金额摘要同步 —— 否则存了却看列表还是旧值，像没生效
        this._loadFeeSummary();
        // 置脏：首页切回来时强制重拉班费（与 swapDirty / dutyDirty / rosterDirty 同一套套路），
        // 避免它落在「2 秒内刚拉过」的去重窗口里、用户看到的还是改之前的数。
        try { const a = getApp(); if (a && a.globalData) a.globalData.feeDirty = true; } catch (e) {}
      })
      .catch(() => { this.setData({ feeTotalBusy: false }); });
  },

  /* ---------------- 提醒 ---------------- */
  /**
   * 点自己的头像 → 从手机相册/拍摄选一张图作为头像（不再调用微信「选择头像」面板，避免取微信头像）。
   * 选中本地图片 → 上传云存储拿 fileID（小程序 image 组件直接支持 cloud:// 显示）→ 存库。
   * 取消选图不提示；其他错误轻提示。
   */
  onPickAvatar() {
    if (util.readonlyBlocked()) return;   // 只读预览（演示班 / 体验版）：不选图、不上传头像
    const me = this.data.profile;
    if (!me) { util.toast('请先绑定班级'); return; }
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
      success: (res) => {
        const tempPath = res && res.tempFiles && res.tempFiles[0] && res.tempFiles[0].tempFilePath;
        if (!tempPath) { util.toast('未获取到图片'); return; }
        this._uploadAvatar(tempPath);
      },
      fail: (err) => {
        if (err && err.errMsg && err.errMsg.indexOf('cancel') !== -1) return;
        console.error('chooseMedia avatar fail:', err);
        util.toast('选择图片失败，请重试');
      }
    });
  },

  /**
   * 头像图片加载失败（cloud:// 失效 / 网络问题）：回落成姓氏色块。
   * 记下**失败的那个 src**（此刻就是 profile.avatarUrl）—— 换头像后 avatarUrl 变化，
   * `avatarUrl !== avatarErrSrc` 自动恢复显示图片，无需在各处补重置。
   * （2026-10-18：button 内改用内置 <image> 后接管原 avatar-tag 组件的 binderror 回落。）
   */
  onAvatarImgError() {
    this.setData({ avatarErrSrc: (this.data.profile && this.data.profile.avatarUrl) || '' });
  },

  /** 本地图片 → 上传云存储 → 更新头像 URL（与旧 chooseAvatar 链路一致）。 */
  _uploadAvatar(tempPath) {
    if (util.readonlyBlocked()) return;   // 只读预览（演示班 / 体验版）：兜底拦截
    const app = getApp();
    const me = this.data.profile;
    const memberId = (me && me.id) || 'me';
    const cloudPath = 'avatars/' + memberId + '-' + Date.now() + '.png';
    wx.showLoading({ title: '保存中', mask: true });
    wx.cloud.uploadFile({
      cloudPath,
      filePath: tempPath,
      success: (res) => {
        const fileID = res && res.fileID;
        if (!fileID) { wx.hideLoading(); util.toast('头像上传失败'); return; }
        api.updateAvatar({ avatarUrl: fileID }, { toast: false })
          .then(() => app.refreshAuth())
          .then(() => {
            wx.hideLoading();
            this.setData({ profile: app.globalData.profile, avatarChar: this._avatarChar(app.globalData.profile) });
            util.toast('头像已更新');
          })
          .catch((err) => {
            wx.hideLoading();
            console.error('[mine] 头像更新失败', err);
            util.toast('头像保存失败，请重试');
          });
      },
      fail: () => {
        wx.hideLoading();
        util.toast('头像上传失败，请重试');
      }
    });
  },

  /* ---------------- 我的申请 ---------------- */
  openApps() {
    this.setData({ appShow: true });
    this._loadApps();
    if (this.data.canSchedule) this._loadPending();
  },
  onAppClose() { this.setData({ appShow: false }); },

  /* ---------------- 发送更新公告（v0.7.25→改，仅超管） ---------------- */
  /* 版本号自动取 APP_VERSION、标题固定「版本更新公告」，超管只需填更新内容 */
  openAnnc() {
    this.setData({ anncShow: true, anncContent: '', anncBusy: false });
  },
  onAnncClose() { this.setData({ anncShow: false }); },
  onAnncContent(e) { this.setData({ anncContent: e.detail.value }); },
  onAnncSend() {
    if (this.data.anncBusy) { util.toast('正在发送，请稍候'); return; }
    const version = config.APP_VERSION;
    const title = '版本更新公告';
    const content = (this.data.anncContent || '').trim();
    if (!content) { util.toast('请填更新内容'); return; }
    util.confirmStrict(
      '版本 ' + version + '「版本更新公告」：发送后所有人下次打开小程序时主页弹窗展示一次。确认发送？',
      '发送更新公告'
    ).then((r) => {
      if (r !== 'confirm') return;
      this.setData({ anncBusy: true });
      api.appNoticePublish({ version, title, content }, { loading: '发送中' })
        .then(() => {
          this.setData({ anncShow: false, anncBusy: false });
          util.toast('公告已发送');
        })
        .catch(() => this.setData({ anncBusy: false }));
    }).catch(() => {});
  },
  _loadApps() {
    api.adjustListMine({}, { toast: false })
      .then((list) => {
        const apps = (list || []).map(x => {
          const s = SWAP_STATUS[x.status] || SWAP_STATUS.CANCELLED;
          const pending = x.status === 'PENDING_PEER' || x.status === 'PENDING_ADMIN';
          return Object.assign({}, x, {
            statusText: s.text, statusBg: s.bg, statusFg: s.fg,
            reasonText: REASON_TEXT[x.reason] || '其他',
            // 保洁课次显示「18点前」，其它课次显示「第 N 节」
            whenText: util.whenText(x.kind, x.period),
            // 排班域（需求 D）：超管 | 本班生活委员可同意/拒绝；申请人自己只能撤销
            canAgree: !!(pending && this.data.canSchedule && x.direction === 'out'),
            canCancel: !!(pending && x.direction === 'out')
          });
        });
        this.setData({ apps });
      })
      .catch(() => this.setData({ apps: [] }));
  },
  /** 排班域（需求 D：超管 | 本班生活委员）：全班待确认的换班申请 */
  _loadPending() {
    api.adjustPending({}, { toast: false })
      .then((list) => {
        const pendingSwaps = (list || []).map(x => Object.assign({}, x, {
          whenText: util.whenText(x.kind, x.period)
        }));
        this.setData({ pendingSwaps, pendingCount: pendingSwaps.length });
      })
      .catch(() => this.setData({ pendingSwaps: [], pendingCount: 0 }));
  },
  /** 换班审批二次确认（1.0.8.85）：同意/拒绝会改动双方值日安排，统一先弹确认。 */
  _swapConfirm(id, agree, after) {
    if (!id) return;
    util.confirmStrict(
      agree ? '同意后两位同学的值日安排会互换，之后需重新发起换班申请才能再改。' : '拒绝后该换班申请会关闭，双方值日维持原样。',
      agree ? '同意这次换班？' : '拒绝这次换班？'
    ).then((act) => {
      if (act === 'fail') { util.toast('确认弹窗没打开，请重试'); return; }
      if (act !== 'confirm') return;
      api.adjustConfirm({ swapId: id, agree: agree }, { loading: '处理中' })
        .then(() => { util.toast(agree ? '已确认换班' : '已拒绝'); if (after) after(); })
        .catch(() => {});
    });
  },
  onPendingAgree(e) {
    const id = Number(e.currentTarget.dataset.id);
    const that = this;
    this._swapConfirm(id, true, () => { that._loadApps(); that._loadPending(); that.load(); that._syncSwapDot(); });
  },
  onPendingReject(e) {
    const id = Number(e.currentTarget.dataset.id);
    const that = this;
    this._swapConfirm(id, false, () => { that._loadApps(); that._loadPending(); that._syncSwapDot(); });
  },
  onSwapAgree(e) {
    const id = Number(e.currentTarget.dataset.id);
    const that = this;
    this._swapConfirm(id, true, () => { that._loadApps(); that.load(); that._syncSwapDot(); });
  },
  onSwapReject(e) {
    const id = Number(e.currentTarget.dataset.id);
    const that = this;
    this._swapConfirm(id, false, () => { that._loadApps(); that._syncSwapDot(); });
  },
  onSwapCancel(e) {
    const id = Number(e.currentTarget.dataset.id);
    util.confirm('撤销后该申请立即失效', '撤销申请').then(ok => {
      if (!ok) return;
      api.adjustCancel({ swapId: id }, { loading: '处理中' })
        .then(() => { util.toast('已撤销'); this._loadApps(); this.load(); this._syncSwapDot(); })
        .catch(() => {});
    });
  },
  /**
   * 换班操作后：用 duty.today 的真实待确认数直接同步底部「值日」tab 红点，
   * 并把首页 badge 标脏（swapDirty），让首页 onShow 强制重载 ——
   * 修复「确认/拒绝换班后，首页黄条 + 值日 tab 红点不消失」的 bug。
   * 直接读真实计数而非本地推断，超管（全班待确认）与普通成员（仅自己）都正确。
   */
  _syncSwapDot() {
    const app = getApp();
    if (app && app.globalData) {
      // swapDirty：首页红点 / 黄条立即失效（既有逻辑）
      app.globalData.swapDirty = true;
      // dutyDirty：换班同意/拒绝/撤销后值日表已变，值日页 / 首页 / 我的 下次 onShow 强刷
      app.globalData.dutyDirty = true;
    }
    api.dutyToday({}, { toast: false })
      .then((r) => {
        const tb = this.getTabBar();
        if (tb) tb.setData({ dot: (r.pendingSwapCount || 0) > 0 });
      })
      .catch(() => {});
  },

  /* ---------------- 关于 ---------------- */
  onAbout() { if (getApp().track) getApp().track.action('about'); this.setData({ aboutShow: true }); },
  onAboutClose() { this.setData({ aboutShow: false }); },
  /* 备案号（2026-10-12）：小程序不能用 web-view 打开工信部域名（非自有域名、无法配业务域名），
     所以「可点击」= 把工信部查询地址复制到剪贴板，用户可自行粘贴到浏览器核对。 */
  onIcp() {
    wx.setClipboardData({
      data: config.MIIT_URL,
      success: () => util.toast('已复制工信部查询地址'),
      fail: () => util.toast('复制失败，请手动访问 beian.miit.gov.cn')
    });
  },

  /* ---------------- 值日明细（待值日 / 已结束 可点开） ----------------
   * 只读清单：每条 = 日期 + 时间段 + 课程 + 教室 + 状态标签，不可点（grill-me 定案）。
   * type: pending（待值日+进行中）/ past（已过期+已完成）。 */
  _dutyStatusView(d) {
    const map = {
      PENDING: { text: '待值日', cls: 'pending' },
      ONGOING: { text: '进行中', cls: 'ongoing' },
      EXPIRED: { text: '已过期', cls: 'expired' },
      DONE:    { text: '已值日', cls: 'done' }
    };
    const s = map[d.status] || { text: '未知', cls: '' };
    // 保洁课次（CLEAN）→ 时间段统一显示「18点前」，不显示具体节次
    const periodText = (d.kind === 'CLEAN')
      ? '18点前'
      : (d.periodTime ? (d.periodTime.start + '-' + d.periodTime.end) : ('第' + d.period + '节'));
    return Object.assign({}, d, { statusText: s.text, statusCls: s.cls, periodText });
  },
  onShowDutyList(e) {
    const type = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.type) || 'pending';
    if (this.data.dutyListLoading) return; // 防连点：静默忽略，不报错（避免「点了没反应」无反馈的歧义）
    const title = type === 'all' ? '本学期值日' : (type === 'past' ? '已结束的值日' : '待值日');
    this.setData({ dutyListShow: true, dutyListLoading: true, dutyListTitle: title, dutyList: [] });
    api.dutyMyList({ type }, { toast: false })
      .then((r) => {
        const list = (r && r.list || []).map(x => this._dutyStatusView(x));
        this.setData({ dutyList: list, dutyListLoading: false });
      })
      .catch((err) => {
        // 保留真实错误到控制台便于排查；给用户的仍是可读文案，不暴露后端细节
        console.error('[mine] dutyMyList 加载失败', err);
        this.setData({ dutyList: [], dutyListLoading: false });
        util.toast('加载失败，请重试');
      });
  },
  onDutyListClose() { this.setData({ dutyListShow: false }); },

  /** 值日全览条目点击（2026-12-14）：同一条 setData 关列表、开详情单弹层，绝不叠两层。
   *  与值日页 onGroupPick 同构；列表关掉后详情浮起，changed 时刷新 mine 并置 dutyDirty。 */
  onDutyRowTap(e) {
    const id = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || 0;
    if (!id) return;
    this.setData({ dutyListShow: false, sheetShow: true, sheetDutyId: id });
  },
  onSheetClose() { this.setData({ sheetShow: false }); },
  onSheetChanged() {
    const app = getApp();
    if (app && app.globalData) app.globalData.dutyDirty = true;
    this.load(true);
  },

  /** 用户协议 / 隐私政策：先收起「关于」弹层，再进二级页，回来时不会还挂着弹层 */
  onAgreement() { this._openDoc('agreement'); },
  onPrivacy() { this._openDoc('privacy'); },
  _openDoc(type) {
    this.setData({ aboutShow: false });
    wx.navigateTo({ url: '/pkg-affairs/doc/index?type=' + type });
  },

  /* ---------------- 其它 ---------------- */
  /* ---------------- 智能排班设置（需求 D：自带密钥） ----------------
   * 密钥**跟随本人**而非班级，且接口只回掩码 —— 明文一旦保存就再也读不出来，
   * 所以这里只做「覆盖写入」：留空 = 不改，填了 = 覆盖。
   */
  openAiSetting() {
    this.setData({
      aiShow: true, aiBusy: false, aiTestResult: '', aiKey: '',
      aiModelOptions: ['deepseek-chat'], aiModelIndex: 0
    });
    this._loadAiSetting();
  },
  onAiClose() { this.setData({ aiShow: false }); },
  onAiKey(e) { this.setData({ aiKey: e.detail.value }); },
  /** 把拉回的模型列表灌进 picker：始终含 deepseek-chat 作默认项；选中项下标跟随当前 aiModel */
  _setModelOptions(models) {
    const list = Array.isArray(models) ? models.slice() : [];
    const opts = list.indexOf('deepseek-chat') >= 0 ? list : ['deepseek-chat'].concat(list);
    const cur = this.data.aiModel || 'deepseek-chat';
    const idx = Math.max(0, opts.indexOf(cur));
    this.setData({ aiModelOptions: opts, aiModelIndex: idx });
  },
  /** 获取模型列表：强制 DeepSeek 官方默认地址，带（新填或已存）密钥 */
  onAiFetchModels() {
    if (this.data.aiBusy) return;
    this.setData({ aiBusy: true, aiTestResult: '' });
    const p = { baseUrl: AI_DEFAULTS.baseUrl };
    if (this.data.aiKey) p.apiKey = this.data.aiKey;
    api.aiSettingModels(p, { loading: '获取模型' })
      .then((d) => {
        const models = (d && d.models) || [];
        this.setData({ aiBusy: false });
        if (!models.length) {
          this.setData({ aiTestResult: textClean.clean((d && d.error) || '该接口未返回可用模型（可能不支持 /models）') });
        } else {
          this._setModelOptions(models);
        }
      })
      .catch((e) => {
        this.setData({ aiBusy: false });
        util.toast(textClean.clean(String((e && e.errMsg) || e || '获取失败')));
      });
  },
  /** picker 选中：e.detail.value 是下标，回填 aiModel；列表保留，随时可再点重选 */
  onPickModel(e) {
    const idx = Number(e.detail.value);
    const opts = this.data.aiModelOptions;
    if (!opts.length || idx < 0 || idx >= opts.length) return;
    this.setData({ aiModelIndex: idx, aiModel: opts[idx] });
  },
  _loadAiSetting() {
    api.aiSettingGet({}, { toast: false })
      .then((r) => {
        const d = r || {};
        // 已存模型要能在下拉里高亮：不在默认项里就补进去（历史自定义模型不丢）
        const stored = d.model || '';
        const opts = this.data.aiModelOptions.slice();
        if (stored && opts.indexOf(stored) < 0) opts.push(stored);
        this.setData({
          aiConfigured: !!d.configured,
          aiKeyMask: d.keyMask || '',
          aiModel: stored,
          aiModelOptions: opts,
          aiModelIndex: Math.max(0, opts.indexOf(stored || 'deepseek-chat'))
        });
      })
      .catch(() => {});
  },
  onAiTest() {
    if (this.data.aiBusy) return;
    this.setData({ aiBusy: true, aiTestResult: '' });
    const p = {
      baseUrl: AI_DEFAULTS.baseUrl,
      provider: AI_DEFAULTS.provider,
      model: this.data.aiModel
    };
    if (this.data.aiKey) p.apiKey = this.data.aiKey;
    api.aiSettingTest(p, { loading: '测试中' })
      .then((d) => {
        const okEgress = d && d.egress === 'ok';
        this.setData({
          aiBusy: false,
          aiTestResult: okEgress
            ? '连通正常（HTTP ' + (d.httpStatus || 0) + '）'
            : '未连通：' + textClean.clean((d && d.error) || '未知原因')
        });
      })
      .catch((e) => this.setData({ aiBusy: false, aiTestResult: textClean.clean('未连通：' + String((e && e.errMsg) || e || '')) }));
  },
  onAiSave() {
    if (this.data.aiBusy) return;
    this.setData({ aiBusy: true, aiTestResult: '' });
    const p = {
      baseUrl: AI_DEFAULTS.baseUrl,
      provider: AI_DEFAULTS.provider,
      model: this.data.aiModel
    };
    // 留空 = 不改；填了才覆盖
    if (this.data.aiKey) p.apiKey = this.data.aiKey;
    api.aiSettingSave(p, { loading: '保存中' })
      .then((r) => {
        const d = r || {};
        this.setData({
          aiBusy: false,
          aiKey: '',
          aiConfigured: !!d.configured,
          aiKeyMask: d.keyMask || '',
          aiTestResult: d.configured ? '已保存' : '已保存（未配置密钥）'
        });
        util.toast('已保存');
      })
      .catch((e) => {
        this.setData({ aiBusy: false });
        util.toast(textClean.clean(String((e && e.errMsg) || e || '保存失败')));
      });
  },
  onAiClear() {
    if (this.data.aiBusy) return;
    util.confirmStrict('清除后密钥无法恢复（系统只存这一份，也不回显），需要重新填写。确认清除？', '清除密钥')
      .then((r) => {
        if (r !== 'confirm') return;
        this.setData({ aiBusy: true });
        api.aiSettingClear({}, { loading: '清除中' })
          .then(() => {
            this.setData({ aiBusy: false, aiConfigured: false, aiKeyMask: '', aiKey: '', aiModel: '', aiTestResult: '', aiModelOptions: ['deepseek-chat'], aiModelIndex: 0 });
            util.toast('已清除');
          })
          .catch((e) => {
            this.setData({ aiBusy: false });
            util.toast(textClean.clean(String((e && e.errMsg) || e || '清除失败')));
          });
      })
      .catch(() => {});
  },

  /**
   * 手动排班（P5 唯一入口）：排班域（需求 D：超管 | 本班生活委员）进「手动排班」页，
   * 可把同学安排到某节课（含空课次）；其余人仍去值日页看结果即可。
   * ⚠️ 这里只是「给不给入口」，真拦截在云函数侧（schedule 路由的 scheduleAuth）。
   */
  goManual() {
    const app = getApp();
    if (app && app.canSchedule && app.canSchedule()) {
      wx.navigateTo({
        url: '/pkg-manage/manual/index',
        fail: () => wx.switchTab({ url: '/pages/duty/index' })
      });
      return;
    }
    wx.switchTab({ url: '/pages/duty/index' });
  },

  /**
   * 演讲排班（1.0.8.67，唯一入口）：演讲权（超管 | 生活委员 | 学习委员 | 单独授予）
   * 进「演讲排班」页，可增删/换人/发布本周演讲。学习委员有演讲权但无值日权，
   * 故这里只用 canSpeech，不能用 canSchedule。真拦截在云函数 guard.requireSpeechAuth。
   */
  goSpeech() {
    const app = getApp();
    if (app && app.canSpeech && app.canSpeech()) {
      wx.navigateTo({
        url: '/pkg-manage/speech/index',
        fail: () => wx.switchTab({ url: '/pages/duty/index' })
      });
      return;
    }
    wx.switchTab({ url: '/pages/duty/index' });
  },

  noop() {}
});
