/**
 * 小程序入口：云开发初始化 + openid 无感登录 + 全局布局常量
 */
const req = require('./utils/request');
const api = require('./utils/api');
const mem = require('./utils/mem');
const notice = require('./utils/notice');
const theme = require('./utils/theme');
/** 前端远程配置下发（2026-10-26）：启动拉取 / 本地缓存 / 按 key 读取，超管改库即生效、免审 */
const remoteConfig = require('./utils/remote-config');
/** 使用埋点（2026-10-16）：页面浏览 / 功能入口点击上报。页面经 getApp().track 调用。 */
const track = require('./utils/track');

const ENV_ID = '<YOUR_ENV_ID>';

/**
 * 回前台重新核对身份的节流窗口（v0.7.17 需求④）。
 * 切前后台很频繁，而身份失效（被超管解绑）是低频事件 —— 20s 内不重复校验。
 */
const AUTH_RECHECK_MS = 20000;

/**
 * 自习室（pkg-review）授权姓名指纹（确定性不可逆双路哈希，2027-01-01 card#1393）：
 * 公开仓 0 明文 PII —— 只保存目标授权人的 16 位十六进制指纹，生产源码与门禁脚本
 * 一律不出现明文真实姓名；仅用于入口显隐与深链守卫，非安全边界（题库与进度全在本机）。
 */
function reviewNameFp(name) {
  const s = String(name == null ? '' : name).trim();
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul((h2 ^ c) + i, 0x85ebca6b) >>> 0;
  }
  h1 ^= h1 >>> 16; h1 = Math.imul(h1, 0x7feb352d) >>> 0;
  h1 ^= h1 >>> 15; h1 = Math.imul(h1, 0x846ca68b) >>> 0;
  h1 ^= h1 >>> 16;
  h2 ^= h2 >>> 13; h2 = Math.imul(h2, 0xc2b2ae35) >>> 0;
  h2 ^= h2 >>> 16;
  /* h1 用绝对值而非 >>> 0：负 h1 的旧算法 ('00000000'+h1.toString(16)).slice(-8) 恰好截去负号得
     |h1| 的 8 位十六进制，Math.abs(h1) 与之逐一等价（保持全部旧合法输出不变，目标指纹常量不变），
     同时消除 |h1| 不足 8 位时的负号非法串，已授权同学照常进入（1.1.0.5-rework-1 / card#1401）。 */
  return ('00000000' + Math.abs(h1).toString(16)).slice(-8) + ('00000000' + (h2 >>> 0).toString(16)).slice(-8);
}
/** 目标授权账号姓名指纹（不可逆，公开仓零明文 PII） */
const REVIEW_TARGET_FP = '4ddbcd6fa4eed09f';

/**
 * 远程配置拉取（2026-10-26）：config 下发。60s 节流（回前台频繁），失败静默回退本地缓存。
 * 不阻塞启动、绝不影响主流程。
 */
let _lastCfgPull = 0;
function pullRemoteConfig() {
  const now = Date.now();
  if (now - _lastCfgPull < 60000) return;
  _lastCfgPull = now;
  remoteConfig.loadRemoteConfig().catch(() => {});
}

/** 身份缓存：登录成功后落 storage，启动同步占位让门控卡片首帧就在 DOM，随入场动画一起出现；
 * auth 回来后真身覆盖。解绑/身份失效（_handleUnbound）必须清，防看到上一位成员身份。 */
const PROFILE_CACHE_KEY = 'profileCache';
/** 读缓存：{ profile, switched(模拟态), demo(体验版态), realIsSuper(真实超管身份) } */
function readCachedAuth() {
  try {
    const v = wx.getStorageSync(PROFILE_CACHE_KEY);
    return (v && typeof v === 'object' && v.profile) ? v : null;
  } catch (e) { return null; }
}
function writeCachedAuth(profile, switched, demo, realIsSuper) {
  try {
    if (profile) wx.setStorageSync(PROFILE_CACHE_KEY, { profile: profile, switched: !!switched, demo: !!demo, realIsSuper: !!realIsSuper });
    else wx.removeStorageSync(PROFILE_CACHE_KEY);
  } catch (e) { /* 缓存失败不影响主流程 */ }
}

/** 全局配置缓存（同身份缓存）：config.periodTime 异步赋值，老用户 profile 已同步还原而 config 仍 null
 * ⇒ 选修课退化「第N节」且 app.ready() 被跳过。login 后落 storage、onLaunch 同步占位，登录回来真身覆盖。
 * 跨班只存最近一次 config，切班首屏一瞬可能显示上班节次表，登录后自愈。 */
const CONFIG_CACHE_KEY = 'appConfigCache';
function readCachedConfig() {
  try {
    const v = wx.getStorageSync(CONFIG_CACHE_KEY);
    return (v && typeof v === 'object' && v.periodTime) ? v : null;
  } catch (e) { return null; }
}
function writeCachedConfig(config) {
  try {
    if (config && config.periodTime) wx.setStorageSync(CONFIG_CACHE_KEY, config);
    else wx.removeStorageSync(CONFIG_CACHE_KEY);
  } catch (e) { /* 缓存失败不影响主流程 */ }
}
function clearCachedConfig() {
  try { wx.removeStorageSync(CONFIG_CACHE_KEY); } catch (e) { /* ignore */ }
}

App({
  /** 埋点助手：getApp().track.pageView(page) / getApp().track.action(key, ref) */
  track,

  globalData: {
    envId: ENV_ID,
    /* 布局常量（px） */
    statusBarHeight: 20,
    navBarHeight: 44,
    tabBarHeight: 50,
    safeBottom: 0,
    /* 底栏底部兜底留白(px) —— 1.0.5 需求①「安卓底栏贴着屏幕底」：
       底栏 `.tabbar-wrap` 的 padding-bottom 取 `max(safeBottom, tabbarLiftPx)`。
       iPhone(safeBottom≈34) 取安全区 ⇒ 完全不动；安卓(0) 兜底到 32 ⇒ 与 iPhone 观感一致。
       ⚠️ 唯一数值来源：custom-tab-bar/index.js 的 TABBAR_LIFT_PX 必须与本值相等
          （check-tabbar-liquid 守）；改这里要一并同步 sheetMetrics 的 tabbarPx 与
          4 处 `calc(…rpx + max(env(safe-area-inset-bottom), 32px))` 让位值。 */
    tabbarLiftPx: 32,
    windowWidth: 375,
    windowHeight: 812,
    /* 身份 */
    openid: '',
    bound: false,
    demo: false,     // 切换体验版（演示态）标记：true 时不显示顶部「模拟中」横幅、按钮变为「切换正式版」
    /* 真实绑定身份是超管（2026-11-13）：登录权威下发，**不受 impersonation 影响**。
       口令页 / 一键体验进演示班时生效身份也是演示班超管，只看 profile.isSuper 会让普通体验者
       在「我的 → 更多」看到「切换测试账号 / 切换正式版」两项（点不动）。
       「更多」这两项的可见性 = isSuper && realIsSuper。 */
    realIsSuper: false,
    profile: null,   // { id, name, role, groupTag, studentNoMasked, status }
    config: null,    // { name, termStart, totalWeeks, periodTime, currentWeek }
    /* 启动参数 */
    launchOptions: null,
    scene: '',       // 扫码邀请码 scene
    /* 状态 */
    authChecked: false,
    authError: '',
    /* 换班脏标记（1.0.4.4 #28）：在「我的」页同意/拒绝/撤销换班后置位，
       值日页 / 首页 / 我的 三处 onShow 检测后强制重拉并清标记，
       修复「换班同意后值日表不更新、须重进小程序才更新」的 bug。 */
    dutyDirty: false,
    /* 当前查看班级（跨班视角）：班级信息页切班时写入，其余 Tab 跟随。
       0 = 跟随本人本班（profile.classId）；非 0 = 显式查看的班级 id。
       ⚠️ 仅超管/辅导员可跨班（普通成员无切班入口，恒为 0）；后端 resolveClassId 负责越权回落。 */
    viewClassId: 0
  },

  onLaunch(options) {
    this.globalData.launchOptions = options || {};
    // 深色模式（C-4）：**必须最先初始化**。
    // theme.init() 读 storage 里的用户选择 + 系统当前主题，算出解析值（light/dark）
    // 并注册 wx.onThemeChange。页面在自己的 onLoad 里读 theme.themeClass() 挂到根节点，
    // 所以这里要在任何页面起来之前就把值算好，否则首帧会先画浅色再跳到深色（闪一下）。
    // ⚠️ 解析值只是「算出来」；真正落色靠 app.wxss 的 .t-light / .t-dark 作用域 ——
    //    app.json 的 darkmode + themeLocation 只管原生导航栏/下拉框，不管页面里的 CSS。
    try { theme.init(); } catch (e) { /* 主题不可用不该拖垮启动 */ }
    // v0.7.32：先用**上次身份**同步占位（不等 auth）—— 身份门控的卡片才能在首帧就参与入场动画。
    // ⚠️ 模拟态标记（switched）必须一并还原：impersonate 横幅据此渲染，否则会出现
    //    「以别人身份显示、却还没有护栏」的窗口。auth 回来后 _bootstrap 用真身覆盖。
    const cached = readCachedAuth();
    if (cached) {
      this.globalData.profile = cached.profile || null;
      this.globalData.switched = !!cached.switched;
      this.globalData.demo = !!cached.demo;
      this.globalData.realIsSuper = !!cached.realIsSuper;
    }
    // 与 profile 同款同步占位：config.periodTime 也先还原，避免首屏合并选修课退化为「第N节」
    const cachedCfg = readCachedConfig();
    if (cachedCfg) this.globalData.config = cachedCfg;
    this._initSystemInfo();
    this._pickScene(options);
    this._installLoadingGuard();
    this._checkUpdate();
    req.cloudInit();
    this._watchUnbound();
    this._ready = this._bootstrap(options);
    pullRemoteConfig();   // 远程配置下发：启动即拉（60s 节流在内部）
  },

  /**
   * 身份失效 → 立刻回绑定页（v0.7.17 需求④）
   * ------------------------------------------------------------
   * `request.js` 收到 40001 / 40002（未绑定 / 身份无效）时会 `emit('needBind')`，
   * 但此前**一个监听者都没有** —— 事件发出去就没了。后果是：被解绑的那台设备上，
   * 首页自己 catch 到 40001 画出了「未绑定」，而「我的」读的仍是 globalData 里的旧
   * profile、照旧显示原账号；整机只有**杀掉小程序重进**才会走到绑定页。
   * 这里补上监听：任何一次云调用发现「你已经不是绑定态」，就清身份 + 回绑定页。
   */
  _watchUnbound() {
    req.on('needBind', () => this._handleUnbound());
  },

  /**
   * 清身份与本地缓存，回绑定页。
   * 缓存必须一起清：解绑后换个人绑定，绝不能让他看到上一位成员的首页/值日/通知缓存。
   */
  _handleUnbound() {
    const g = this.globalData;
    if (g._unbinding) return;      // 一次失效会引发多个并发请求各报一次 40001
    g._unbinding = true;
    g.bound = false;
    g.profile = null;
    g.switched = false;
    g.demo = false;
    g.realIsSuper = false;   // 解绑后「本人是超管」也必须失效，否则下一位绑定者会继承
    g.authChecked = true;
    writeCachedAuth(null, false, false, false);      // v0.7.32：身份缓存必须一起清，绝不能留上一位成员
    try { mem.clear(); } catch (e) {}
    try { clearCachedConfig(); } catch (e) {}
    try { notice.invalidate(); } catch (e) {}
    this._goBind();
    setTimeout(() => { g._unbinding = false; }, 1500);
  },

  /**
   * 遮罩看门狗
   * ------------------------------------------------------------
   * `wx.showLoading({ mask: true })` 是全屏原生遮罩，会吞掉**所有**点击，
   * 包括底部自定义 tabBar。只要有一处漏调 hideLoading（或回调永远不触发，
   * 比如 canvasToTempFilePath 在开发者工具里静默失败），整个小程序就再也点不动，
   * 表现为「tabBar 点了没反应」。
   *
   * 这里接管原生 API：超时强制收起，保证界面永远不会被遮罩锁死。
   */
  _installLoadingGuard() {
    try {
      const GUARD_MS = 20000;
      const rawShow = wx.showLoading && wx.showLoading.bind(wx);
      const rawHide = wx.hideLoading && wx.hideLoading.bind(wx);
      if (!rawShow) return;
      let timer = null;
      const clear = () => { if (timer) { clearTimeout(timer); timer = null; } };
      wx.showLoading = (o) => {
        clear();
        timer = setTimeout(() => {
          timer = null;
          console.warn('[guard] showLoading 超过 ' + GUARD_MS + 'ms 未关闭，已强制收起');
          if (rawHide) rawHide();
        }, GUARD_MS);
        return rawShow(Object.assign({}, o || {}));
      };
      wx.hideLoading = (o) => { clear(); return rawHide ? rawHide(o) : undefined; };
    } catch (e) {
      console.warn('[guard] 遮罩看门狗未启用', e);
    }
  },

  /** 新版本检测：onUpdateReady 弹「立即重启」并 applyUpdate，跳过等下次冷启动。
   * 回调只绑一次（_umBound），checkForUpdate 按 60s 节流；真机验证勾选「下次编译时模拟更新」。 */
  _checkUpdate() {
    if (typeof wx.getUpdateManager !== 'function') return;   // 基础库 < 1.9.90
    const um = wx.getUpdateManager();
    if (!this._umBound) {
      this._umBound = true;
      um.onUpdateReady(() => {
        wx.showModal({
          title: '版本更新',
          content: '新版本已就绪，需要重启小程序才能生效。',
          showCancel: false,
          confirmText: '立即重启',
          success: () => um.applyUpdate()
        });
      });
      um.onUpdateFailed(() => {
        wx.showModal({
          title: '更新失败',
          content: '新版本下载失败，请删除小程序后重新搜索打开。',
          showCancel: false
        });
      });
    }
    const now = Date.now();
    if (this._lastUpdCheck && now - this._lastUpdCheck < 60000) return;
    this._lastUpdCheck = now;
    try { um.checkForUpdate(); } catch (e) {}
  },

  onShow(options) {
    if (options && options.query && options.query.scene) {
      this._pickScene(options);
    }
    this._recheckAuth();
    this._checkUpdate();
    pullRemoteConfig();   // 远程配置下发：回前台刷新（60s 节流在内部）
    // 🔴 2026-11-11：系统在后台被切了深浅色时，微信未必补发 wx.onThemeChange，
    //    回前台重核一次，否则「自动」档会卡在旧主题（resync 只在真变了才通知页面）。
    try { theme.resync(); } catch (e) { /* 主题不可用不该拖垮回前台 */ }
    // 窗口底层底色同步（v1.0.9.85）：回前台/切页后按当前 resolved 主题对齐窗口背景，
    // 根治原生 switchTab 切换 5 个 WebView 瞬间露出 theme.json 深色 #0E1116 黑底（M1 单一真源在 theme.js）。
    try { theme.syncBackgroundColor(); } catch (e) { console.warn('[app] 窗口底色同步跳过', e); }
  },

  /** 节流式身份重校（唯一实现）：App.onShow 与四 tab 页 onShow 都调（要返回值）。
   * 课表页 100% 本地渲染不发云调用，被超管解绑只靠 needBind 会漏，故回前台补 auth.login（20s 节流）。
   * 首次启动由 onLaunch 的 _bootstrap 负责。@returns 本次是否真重校且身份变化 */
  _recheckAuth() {
    const g = this.globalData;
    if (!g.authChecked || g._unbinding) return Promise.resolve(false);
    const now = Date.now();
    if (g._authChecking) return Promise.resolve(false);
    if (g._lastAuthCheck && now - g._lastAuthCheck < AUTH_RECHECK_MS) return Promise.resolve(false);
    g._authChecking = true;
    g._lastAuthCheck = now;      // 先占位：嵌套调用会被节流挡掉，不会打转
    const before = this._identitySig();
    return this.refreshAuth()
      .then(() => {
        if (!g.bound) this._handleUnbound();
        return this._identitySig() !== before;
      })
      .catch(() => false)
      .then((changed) => { g._authChecking = false; return changed; });
  },

  /** 页面 onShow 用：与 `_recheckAuth()` 同一实现（名字面向页面，语义即「重校身份」） */
  recheckAuth() {
    return this._recheckAuth();
  },

  /** 身份指纹（重校前后比对用）：任一维度变了就当「身份变了」
   *  ⚠️ realIsSuper 必须在内（2026-11-13）：升级后的首次冷启动，storage 里还没有这个字段
   *     ⇒ 先按 false 占位、login 回来才是 true；不进指纹的话「我的」页 onShow 拿到的是旧值
   *     且判定为「身份没变」，两枚超管入口要等下次切页才出来。 */
  _identitySig() {
    const g = this.globalData;
    const p = g.profile || {};
    /* 能力位（2026-12-07）：后台单独授权后切页要即时刷新入口，指纹必须对能力变化敏感。
     * key 固定顺序拼接，避免对象键序抖动误判「身份变了」（M5）。 */
    const caps = p.entryPerms || p.perms || {};
    const capBits = Object.keys(caps).sort().map((k) => (caps[k] ? '1' : '0')).join('');
    return [p.id || 0, p.role || '', p.position || '', p.groupTag || '', p.classId || 0, g.switched ? 1 : 0, g.realIsSuper ? 1 : 0, g.bound ? 1 : 0, g.demo ? 1 : 0, this.canOpenReview() ? 1 : 0, capBits].join('/');
  },

  onError(err) {
    console.error('[app] onError', err);
  },

  /* ---------- 系统信息 ---------- */
  _initSystemInfo() {
    let win = null;
    try {
      if (wx.getWindowInfo) win = wx.getWindowInfo();
      else win = wx.getSystemInfoSync();
    } catch (e) {
      win = {};
    }
    const g = this.globalData;
    g.statusBarHeight = win.statusBarHeight || 20;
    g.windowWidth = win.windowWidth || 375;
    g.windowHeight = win.windowHeight || 812;
    const safeBottom = (win.safeArea && win.screenHeight)
      ? Math.max(0, win.screenHeight - win.safeArea.bottom)
      : (win.safeAreaInsets ? win.safeAreaInsets.bottom : 0);
    g.safeBottom = safeBottom || 0;
  },

  _pickScene(options) {
    const q = (options && options.query) || {};
    if (q.scene) {
      try { this.globalData.scene = decodeURIComponent(q.scene); }
      catch (e) { this.globalData.scene = String(q.scene); }
    }
  },

  /**
   * 导航度量（惰性计算 + 全局缓存）
   * ------------------------------------------------------------
   * `nav-bar` / `bottom-sheet` 都要用「状态栏高度」「胶囊按钮左边界」「窗口宽度」。
   * 这些值在**整个 App 生命周期内不会变**，但每个组件实例的 `attached` 都去调
   * `wx.getMenuButtonBoundingClientRect()` / `wx.getWindowInfo()` —— 那是**同步跨线程调用**，
   * 回调里还要 `setData` 一次触发二次渲染。于是每打开一个二级页就白付一次同步 IPC，
   * 表现为「点进去先卡一下」。改为在这里算一次、存 `globalData`，组件只读缓存。
   *
   * ⚠️ 胶囊位置只在**窗口真正布局好之后**才拿得到，过早调用会返回全 0。
   * 所以**只有拿到有效值（mb.left > 0）才写缓存**，否则不缓存、下次再试 ——
   * 避免把一个「0」锁死一整个生命周期。
   *
   * 🔴 2026-10-07 顺带吐出 `windowWidth` / `windowHeight`：
   * 深色模式给 nav-bar 的主题按钮加了垂直居中偏移（导航行 88rpx − 按钮 64rpx
   * 的一半 = 24rpx），这个值必须按屏宽折成 px —— 写死 12 会在 iPad / 折叠屏
   * （宽 500+）上偏出导航中线。当时图省事在 `attached` 里写了 `wx.getWindowInfo()`，
   * 正是本函数注释里骂的那种「每实例一次同步跨线程调用」，被 check-perf.js 判红。
   * 这两个值 `_initSystemInfo()` 在 onLaunch 已经取过、存在 globalData 里了，
   * **这里只是把已有缓存多带一个字段，不新增任何同步调用**。
   * 判据纪律：组件需要新度量就往这里加，不要在组件里自己取。
   */
  navMetrics() {
    const g = this.globalData;
    if (g._navMetrics) return g._navMetrics;
    const statusBarHeight = g.statusBarHeight || 20;
    const windowWidth = g.windowWidth || 375;
    const windowHeight = g.windowHeight || 812;
    let padRight = 0;
    /* 胶囊在本机的实际占位（px，屏幕坐标）：
     *   capsuleH      —— 胶囊高度，用来算导航行该多高（见 nav-bar 的 bodyHpx）
     *   capsuleBottom —— 胶囊底沿，弹层顶沿的硬上限（sheetMetrics 用同一份数据）
     * 取不到时都为 0，调用方据此回退到 88rpx 等常量。 */
    let capsuleH = 0;
    let capsuleBottom = 0;
    let valid = false;
    try {
      const mb = (typeof wx.getMenuButtonBoundingClientRect === 'function')
        ? wx.getMenuButtonBoundingClientRect() : null;
      if (mb && mb.left > 0 && g.windowWidth) {
        // 胶囊按钮避让：右侧插槽内容左移出胶囊区域（+2px 视觉间隙）
        padRight = Math.round(g.windowWidth - mb.left) + 2;
        capsuleH = Math.round(mb.height || 0);
        capsuleBottom = Math.round(mb.bottom || 0);
        valid = true;
      }
    } catch (e) {
      padRight = 0;
    }
    /* 🔴 拿不到胶囊位置时**绝不能回落成 0**：0 的语义是「右侧不需要避让」，
     *   于是右插槽按钮会直接被画到胶囊底下（旧基础库 / 布局未就绪的时机都会走到这里）。
     *   按「胶囊宽 87px + 右间隙 10px」推一个保守值 99，宁可多让出几像素也不压住胶囊。
     *   ⚠️ 这个估算值**不进缓存**（valid 仍为 false）—— 下次调用还会重新问一次真值。 */
    if (!valid) padRight = 99;
    const m = { statusBarHeight, padRight, windowWidth, windowHeight, capsuleH, capsuleBottom, capsuleKnown: valid };
    if (valid) g._navMetrics = m;
    return m;
  },

  /** 弹层度量：安全区底部（px）+ 自定义 tabBar 高度（px，98rpx 换算 =
   *  悬浮胶囊高 92rpx + 底部留白 6rpx；v0.7.14 第 6 轮底栏「整体缩小一号」后 112→98） */
  sheetMetrics() {
    const g = this.globalData;
    if (g._sheetMetrics) return g._sheetMetrics;
    /* 胶囊安全上限（1.0.4.4）：面板顶沿不得钻进右上角胶囊底下 ——
     * max-height = 100vh - (胶囊底沿 + 12px)。tall 档（92vh）顶沿 8vh、固定 height
     * 的大面板（智能生成 1280 / 加值日生 1240 / 导入 1180rpx）在小屏机型上都会撞，
     * 所以统一在 bottom-sheet 上套这条 inline 上限；取不到胶囊信息时留空，
     * 回退到组件 wxss 的原档位（78vh / 92vh）。 */
    let sheetCapStyle = '';
    try {
      if (typeof wx !== 'undefined' && wx.getMenuButtonBoundingClientRect) {
        const rect = wx.getMenuButtonBoundingClientRect();
        if (rect && rect.bottom > 0) {
          sheetCapStyle = 'max-height:calc(100vh - ' + Math.round(rect.bottom + 12) + 'px);';
        }
      }
    } catch (e) { sheetCapStyle = ''; }
    g._sheetMetrics = {
      safeBottom: g.safeBottom || 0,
      /* 弹层 body 的底部让位（px）：占位 98rpx + **无安全区时的兜底留白**。
         与底栏实际离屏底的距离保持一致（iPhone 由 safeBottom 覆盖，故不再叠加 lift）。 */
      tabbarPx: Math.round(98 * (g.windowWidth || 375) / 750) + ((g.safeBottom > 0) ? 0 : (g.tabbarLiftPx || 0)),
      sheetCapStyle
    };
    return g._sheetMetrics;
  },

  /* ---------- 无感登录 ---------- */
  async _bootstrap(options) {
    const g = this.globalData;
    try {
      const r = await api.login();
      g.bound = !!(r && r.bound);
      g.profile = r && r.member ? r.member : null;
      g.config = r && r.config ? r.config : null;
      if (g.config) writeCachedConfig(g.config);
      g.switched = !!(r && r.switched);   // 超管「切换测试账号」模拟态
      g.demo = !!(r && r.demo);           // 演示态标记由 login 权威下发（免绑定 reviewDemo / 超管 switchDemo）
      g.realIsSuper = !!(r && r.realIsSuper);   // 真实身份是超管（不受 impersonation 影响）
      /* v1.0.8.76：本地缓存加密密钥由 auth.login 下发（HMAC(服务端secret, openid)），
         **只存内存、绝不落 Storage** —— 落了就等于把锁和钥匙放一起。
         req-cache 取不到它时自动跳过 Storage（只读内存），功能不受影响。 */
      g.cacheKey = (r && r.cacheKey) || '';
      g.authChecked = true;
      writeCachedAuth(g.profile, g.switched, g.demo, g.realIsSuper);   // v0.7.32：落身份缓存（未绑定 → null 即清除）

      // 体验版（trial）演示态**不跨进程留存**（2026-10-29 需求②）：冷启动若仍处于演示身份
      // （impersonation 映射还在），先清掉再回登录态 —— 保证「退出小程序再进 = 口令页」，
      // 而不是自动落回演示班。进入演示只能由用户在口令页点「一键体验」显式触发。
      if (this._isTrial() && g.demo) {
        try {
          await api.switchAccount({ memberId: 0 }, { toast: false });
          const r2 = await api.login();
          g.bound = !!(r2 && r2.bound);
          g.profile = r2 && r2.member ? r2.member : null;
          g.config = r2 && r2.config ? r2.config : g.config;
          g.switched = !!(r2 && r2.switched);
          g.demo = !!(r2 && r2.demo);
          g.realIsSuper = !!(r2 && r2.realIsSuper);
          g.cacheKey = (r2 && r2.cacheKey) || '';   // v1.0.8.76：二次 login 同步刷新缓存密钥
          writeCachedAuth(g.profile, g.switched, g.demo, g.realIsSuper);
        } catch (e) {
          console.warn('[app] 体验版清理演示态失败', e);
        }
      }

      if (!g.bound && !g.demo) {
        this._goBind();
      } else {
        /* 错峰到首帧渲染后预热：避免 12 路读请求与首页首屏 + recheckAuth 同时打向冷容器
           （check-startup-race 守的「连接失败」竞态）。延迟 0 即下一事件循环，不阻塞 onShow。 */
        setTimeout(() => this._prefetchTabs(), 0);
      }
      return g;
    } catch (e) {
      console.error('[app] login failed', e);
      g.authChecked = true;
      g.authError = (e && e.errMsg) || '登录失败';
      // 云环境不可用时也进入绑定页，避免白屏
      if (e && (e.errCode === 40001 || e.errCode === 40002)) this._goBind();
      return g;
    }
  },

  /**
   * 后台预热其余 Tab 的数据
   * ------------------------------------------------------------
   * 「首次打开小程序，底部选项切换会很慢」的主体是**云函数冷启动**：每个 Tab 页的
   * 首屏都在等自己的那次调用，而首次启动时它们全是冷的（各要 1~3 秒）。
   *
   * 四个 Tab 里只有**值日页**需要预热：
   *   · 课表 = 100% 本地渲染（不联网，无需预热）；
   *   · 我的 = 页面本身是静态的（无骨架），角标走 notice 缓存；
   *   · 首页 = 落地页，自己会立刻拉。
   * 所以这里只预热值日页那一次 schedule.listWeek，写进内存缓存；等用户真的点到
   * 值日页时，函数已经热了、内容也已经在了 —— 不再有那几秒的骨架屏。
   *
   * 失败一律吞掉：预热是纯优化，绝不能影响启动。
   */
  _prefetchTabs() {
    /* 五 Tab 首屏数据预热（2026-11-28，用户「打开后五个页面都开始加载」）
     * ---------------------------------------------------------------
     * 登录后把五个 tab 页首屏读接口各打一遍，结果由 request.js 成功分支自动写进
     * req-cache（读接口 + 白名单 + cache.write）。用户进到对应页时 payload 一致 ⇒
     * req-cache 直接返回旧值、不再发云函数 ⇒ 切页秒显，不再「点开才转圈」。
     *
     * ⚠️ payload 必须与页面首开**逐字对齐**：req-cache key = 接口 + 身份 + stable(payload)，
     *    多/少一个键（例如把 classId:undefined 写成不传）都算不同 key、预热白做。
     * ⚠️ 全部失败吞掉、toast:false、不 await —— 纯优化，绝不阻塞登录与首屏。
     * 由 _bootstrap 在首帧后用 setTimeout(0) 调用，避开启动期的请求风暴。 */
    try {
      const gd = this.globalData || {};
      const p = gd.profile || {};
      const cfg = gd.config || {};
      const week = cfg.currentWeek || 1;
      const ownCid = (p.classId || cfg.classId || 0);
      // 冷启动 viewClassId 恒 0；跨班切换由页面自己重拉（needClassReload），预热只覆盖「本班」
      const viewCid = Number(gd.viewClassId) || 0;
      const isStaff = p.groupTag === 'X' || !!(this.isSuper && this.isSuper());
      // 每路独立兜底：一路抛错不影响其余预热
      const warm = (fn) => {
        try { Promise.resolve(fn()).catch(() => {}); } catch (e) { /* 预热失败不影响主流程 */ }
      };

      /* ---- 首页 home：viewClassId() = viewCid || profile.classId ---- */
      const homeCid = viewCid || ownCid;
      if (homeCid) warm(() => api.dutyToday({ classId: homeCid }, { toast: false }));
      warm(() => api.electiveList({}, { toast: false }));
      // 通知（首页角标 / 信息页通知入口共用），写入 notice 缓存供首帧秒显
      if (!notice.read(0)) {
        warm(() => api.msgList({}, { toast: false }).then((list) => { notice.write(list); }));
      }

      /* ---- 课表 timetable：_loadTimetableClasses + _syncFromCloud ---- */
      warm(() => api.classList({}, { toast: false }));
      if (homeCid) warm(() => api.courseAllSessions({ classId: homeCid }, { toast: false }));

      /* ---- 信息 classinfo：普通成员 arg={}，教职工带 classId ---- */
      const infoArg = isStaff && homeCid ? { classId: homeCid } : {};
      warm(() => api.memberStats(infoArg, { toast: false }));
      warm(() => api.feeSummary(infoArg, { toast: false }));
      warm(() => api.classList({ all: true }, { toast: false }));
      warm(() => api.countdownList({}, { toast: false }));

      /* ---- 值日 duty：页面 payload = { week, classId: cid || undefined } ---- */
      // 冷启动 cid=0 ⇒ 必须带 undefined 键，否则 req-cache key 与页面首开对不上、预热白做
      const dutyPayload = viewCid ? { week, classId: viewCid } : { week, classId: undefined };
      const dutyKey = mem.keys.duty(week);
      if (!mem.read(dutyKey)) {
        warm(() => api.scheduleListWeek(dutyPayload, { toast: false })
          .then((r) => { mem.write(dutyKey, r); }));
      }
      warm(() => api.speechList(dutyPayload, { toast: false }));

      /* ---- 我的 mine ---- */
      warm(() => api.dutyMyStats({}, { toast: false }));
    } catch (e) {
      console.warn('[app] 预热跳过', e);
    }
  },

  _goBind() {
    // 延迟一帧，确保首个 tabBar 页面已完成初始渲染，避免 reLaunch 抖动
    setTimeout(() => {
      const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
      const cur = pages.length ? pages[pages.length - 1] : null;
      if (cur && cur.route === 'pages/bind/index') return;
      wx.reLaunch({ url: '/pages/bind/index' });
    }, 0);
  },

  /** 是否体验版（trial）：未绑定微信号进体验版即自动进入演示态，不真绑定（2026-10-29） */
  _isTrial() {
    try {
      const env = (wx.getAccountInfoSync && wx.getAccountInfoSync().miniProgram && wx.getAccountInfoSync().miniProgram.envVersion) || '';
      return env === 'trial';
    } catch (e) { return false; }
  },

  /** 页面/组件可 await 的登录就绪 Promise */
  ready() {
    return this._ready || Promise.resolve(this.globalData);
  },

  /** 绑定成功后刷新身份 */
  async refreshAuth() {
    const g = this.globalData;
    const r = await api.login();
    g.bound = !!(r && r.bound);
    g.profile = r && r.member ? r.member : null;
    g.config = r && r.config ? r.config : null;
    if (g.config) writeCachedConfig(g.config);
    g.switched = !!(r && r.switched);
    g.demo = !!(r && r.demo);   // 演示态标记由 login 权威下发，不再因非模拟态而被误清（2026-10-29）
    g.realIsSuper = !!(r && r.realIsSuper);   // 真实身份是超管（切换体验版 / 切换测试账号后可能变化）
    g.cacheKey = (r && r.cacheKey) || '';   // v1.0.8.76：绑定/切账号后重登，同步刷新缓存密钥
    writeCachedAuth(g.profile, g.switched, g.demo, g.realIsSuper);   // v0.7.32：切换测试账号 / 恢复本人 后同步身份缓存
    return g;
  },

  /**
   * tabBar 选中态同步（自定义 tabBar 必须手动设置）
   * ------------------------------------------------------------
   * ⚠️ 不能用 `this.getTabBar()` —— `getTabBar` 是**页面**实例上的方法，App 实例上没有，
   * 所以那样写 `typeof this.getTabBar === 'function'` 恒为 false，整个函数**静默空转**
   * （这正是以前各页宁可内联写 `this.getTabBar().setData({active})` 的原因）。
   * 正确姿势：从 `getCurrentPages()` 取当前页，再问它要 tabBar —— 那才是屏幕上这一个。
   */
  setTabBar(index) {
    this.globalData.tabIndex = index;
    /* 2026-12-26 rework-1：wx.setBackgroundColor 为当前页级 API，switchTab 不触发
       App.onShow，切 Tab 时在此同步一次窗口底色（theme.js mount 同源兜底），
       保证 5 Tab 每次切换后窗口底色对齐当前 resolved 主题（M1/M3）。 */
    try { theme.syncBackgroundColor(); } catch (e) { console.warn('[app] 切页窗口底色同步跳过', e); }
    const pages = (typeof getCurrentPages === 'function' && getCurrentPages()) || [];
    const cur = pages.length ? pages[pages.length - 1] : null;
    if (!cur || typeof cur.getTabBar !== 'function') return;
    const tb = cur.getTabBar();
    if (!tb) return;
    /*
     * ⚠️ 这里**不能**用「active 已相等就跳过」当守卫。
     * 点击时 tabBar 会把 active **乐观预置**成目标格（见 custom-tab-bar/index.js），
     * 于是目标页实例的 active 早在 click 那一刻就等于 index 了 —— 老守卫会直接
     * return，`syncActive` 永远收不到「跨页指示器交接」，指示器只能瞬移到目标格
     * （2026-09-26 用户反馈：「从首页直接点我的，动画就直接消失了，蓝色遮罩变成
     * 瞬间出现在选择的页面位置」）。
     * 去重的职责下沉到组件 `syncActive` 内部（它自己判重，重复值不产生多余渲染）。
     */
    if (typeof tb.syncActive === 'function') tb.syncActive(index);
    else tb.setData({ active: index });
  },

  isAdmin() {
    const p = this.globalData.profile;
    return !!(p && (p.role === 'ADMIN' || p.role === 'MONITOR'));
  },

  /** 超级管理员：role=ADMIN 且 isSuper=true（最高权限：解绑账号、安排值日） */
  isSuper() {
    const p = this.globalData.profile;
    return !!(p && p.role === 'ADMIN' && p.isSuper);
  },

  /**
   * 真实绑定身份是否超管（2026-11-13）：`isSuper()` 看的是**生效身份**，演示态下它恒为
   * 演示班超管；本函数看的是**本人**（login 下发的 realIsSuper，不受 impersonation 影响）。
   * 用途：口令页 / 一键体验进演示班的普通体验者，不该看到「切换测试账号 / 切换正式版」。
   */
  isRealSuper() {
    return !!this.globalData.realIsSuper;
  },

  /**
   * 自习室（pkg-review）入口可见与进入权限单一真源（2027-01-01 card#1393）：
   * fail-closed —— 演示态 / 超管切换测试账号模拟态 / 未绑定 / profile 为空或异常一律 false；
   * 满足以下任一才放行：① 本人真实超管（isSuper() && isRealSuper()）；
   * ② 真实绑定学生成员（groupTag !== 'X'）且姓名指纹命中目标授权人（公开仓零明文 PII）。
   * 「我的」页入口显隐、openReview 跳转、pkg-review onLoad 守卫三处统一调用本方法（M1 不漂移）。
   */
  canOpenReview() {
    const g = this.globalData || {};
    if (g.demo || g.switched) return false;
    /* 冷启动缓存占位期（!g.authChecked）onLaunch 仅还原缓存 profile、bound 仍 false，
       按同口径放行缓存身份；已确认未绑定（authChecked && !g.bound）一律 false。 */
    const placeholder = !g.authChecked && !!g.profile && typeof g.profile === 'object';
    if (!g.bound && !placeholder) return false;
    const p = g.profile;
    if (!p || typeof p !== 'object') return false;
    if (typeof this.isSuper === 'function' && typeof this.isRealSuper === 'function'
      && this.isSuper() && this.isRealSuper()) return true;
    if (p.groupTag === 'X') return false;
    return reviewNameFp(String(p.name || '').trim()) === REVIEW_TARGET_FP;
  },

  /**
   * 学生班委（超管亦属）：role ∈ {ADMIN, MONITOR} 且非教职工（group_tag <> 'X'）。
   * 与后端 guard.isCommittee 同口径；前端只决定「入口显不显示」，真正拦截在云函数侧。
   */
  isCommittee() {
    const p = this.globalData.profile;
    return !!(p && p.group_tag !== 'X' && (p.role === 'ADMIN' || p.role === 'MONITOR'));
  },

  /*
   * 需求 D：权限下放 —— 入口可见性三问。
   * 后端 auth.login 已用 common/guard.js 统一算好并下发（canSchedule / canRosterEdit /
   * canGrantPosition），前端**不再自己比对 position 字面量** —— 判定式散落两处必然漂移。
   * ⚠️ 这三个只决定「入口显不显示」，**不是安全边界**：真正拦截一律在云函数侧
   * （前端可伪造）。后端返回缺字段（老客户端）时一律 false，表现为入口不显示，不会越权。
   */

  /**
   * 统一能力读取（2026-12-07）：新页面一律用 app.can('能力key')，判定式只在真源一处。
   * 优先读登录下发的 entryPerms（入口口径），其次 perms；两者都缺的老缓存按旧字段回退，
   * 避免升级后老用户反而看不到入口。缺字段一律 false，不会凭空越权。
   */
  can(permKey) {
    const p = this.globalData.profile || {};
    const src = p.entryPerms || p.perms;
    if (src && typeof src === 'object' && Object.prototype.hasOwnProperty.call(src, permKey)) {
      return !!src[permKey];
    }
    const legacy = {
      'duty.schedule': 'canSchedule', 'speech.schedule': 'canSpeech', 'course.shift': 'canShift',
      'roster.edit': 'canRosterEdit', 'position.grant': 'canGrantPosition',
      'leave.register': 'canLeave', 'leave.approve': 'canApprove'
    };
    const key = legacy[permKey];
    return !!(key && p[key]);
  },

  /** 排班域：超管（可跨班）或本班生活委员 */
  canSchedule() {
    return this.can('duty.schedule');
  },

  /**
   * 课前演讲排班（2026-11-17 用户要求）：超管 / 生活委员 / **学习委员** / 后台单独授予。
   * 与 canSchedule **刻意分开**：学习委员只排演讲，值日仍归生活委员。
   * 与 canSchedule 一样只决定入口显隐，真正拦截在 schedule 云函数侧。
   */
  canSpeech() {
    return this.can('speech.schedule');
  },

  /** 名册录入（增改不含删）：超管 / 辅导员 / 本班班长 */
  canRosterEdit() {
    const p = this.globalData.profile;
    return !!(p && p.canRosterEdit);
  },

  /** 授予「生活委员 / 班长兼团支书」：仅超管 */
  canGrantPosition() {
    const p = this.globalData.profile;
    return !!(p && p.canGrantPosition);
  },

  /** 请假登记（1.0.5 需求④）：超管 / 本班**学生班委**（role ADMIN|MONITOR 且非教职工） */
  canLeave() {
    const p = this.globalData.profile;
    return !!(p && p.canLeave);
  },

  /**
   * 请假审批（2026-11-01 请假 v3）：本人自申请需审批，审批人 = 本班班长 / 副班长 / 超管。
   * 与 canLeave 区分：班委能「代登记即时生效」（canLeave），但不一定都能「审别人的申请」；
   * 审批权以 auth.login 下发的 canApprove 为唯一权威（后端 isLeaveApprover 口径）。
   */
  canApprove() {
    const p = this.globalData.profile;
    return !!(p && p.canApprove);
  }
});
