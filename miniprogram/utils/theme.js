/**
 * 主题管理器（C-4 深色模式）
 * ============================================================
 * 三种模式：'system'（跟随系统）| 'light' | 'dark'。
 * - 跟随系统时，解析值随 `wx.onThemeChange` 实时变（并走圆形揭示）。
 * - 手动覆盖时，解析值固定为所选，不再跟系统。
 * 解析值（'light' | 'dark'）决定页面挂 `t-light` / `t-dark` 哪个 class。
 *
 * 切换动效（圆形揭示）由 nav-bar 里的 overlay 负责，本模块只管「状态 + 解析值」。
 * 切换的圆心：用户点按钮 = 触点；系统变更 = 屏幕中心（见 nav-bar）。
 */
const { DARK_MODE_ENABLED } = require('./config');

const KEY = 'theme_mode';
/* 窗口底层背景色（v1.0.9.85 根治 5 Tab 切换瞬间黑闪，rework-1 三处同源）：
 * 与 app.wxss 的 .t-light{background-color:#F1F4F9} / .t-dark{background-color:#0B0E13}
 * 及 theme.json 的 light/dark backgroundColor + navigationBarBackgroundColor 严格同源。
 * 此前 theme.json 窗口底色是 #0E1116，且从未调用 wx.setBackgroundColor 同步当前 resolved
 * 主题 —— 系统深色或原生 switchTab 切换 5 个独立 WebView 瞬间，窗口底层会露出 #0E1116
 * 深黑底，与页面极光底色不一致 ⇒ 肉眼一瞬间「闪黑」。
 * 改为静态首帧三处同源 + 每页 mount / setTabBar / 主题初始化 / 每次切换 / 回前台时
 * 按 resolved 同步窗口底色，首帧即与页面同色。 */
const WINDOW_BG = { light: '#F1F4F9', dark: '#0B0E13' };
let listeners = [];
let currentMode = 'system';
let resolved = 'light';
let inited = false;

/** 按当前 resolved 主题同步窗口背景色（含上/下拉回弹区），不支持环境 try/catch 降级。 */
function syncBackgroundColor() {
  try {
    if (!wx.setBackgroundColor) return;
    const hex = resolved === 'dark' ? WINDOW_BG.dark : WINDOW_BG.light;
    wx.setBackgroundColor({ backgroundColor: hex, backgroundColorTop: hex, backgroundColorBottom: hex });
  } catch (e) {
    console.warn('[theme] 窗口底色同步降级', e);
  }
}

/**
 * 读手机系统当前外观（'dark' | 'light'）。
 * 🔴 2026-11-11 修「自动深色不跟随系统」：`wx.getWindowInfo()` **只返回窗口尺寸，
 *    不含 theme**；早先写成 `(wx.getWindowInfo() || wx.getSystemInfoSync())`，
 *    前者恒有值 ⇒ 短路掉后者 ⇒ `info.theme` 恒 undefined ⇒ 恒返回 'light'，
 *    冷启动「自动」档永远是浅色（用户实测切系统外观不变）。
 *    theme 由 `wx.getAppBaseInfo()`（基础库 2.20.1+）或 `wx.getSystemInfoSync()`
 *    在 app.json `darkmode:true` 下返回，两条通道都保留以兼容低版本。
 */
function getSystemTheme() {
  try {
    const info = (wx.getAppBaseInfo && wx.getAppBaseInfo()) || wx.getSystemInfoSync();
    return info && info.theme === 'dark' ? 'dark' : 'light';
  } catch (e) {
    try {
      const si = wx.getSystemInfoSync();
      return si && si.theme === 'dark' ? 'dark' : 'light';
    } catch (_) { return 'light'; }
  }
}

/**
 * 算出解析值（'light' | 'dark'）。
 * 🔴 开关关闭时**一律浅色**：不跟随系统、也不认手动档（见 config.DARK_MODE_ENABLED 的说明）。
 *    这条是「彻底关闭」的 ③ —— 只藏按钮不锁这里的话，手机深色模式下页面照样变深色。
 */
function resolve() {
  if (!DARK_MODE_ENABLED) {
    resolved = 'light';
    return resolved;
  }
  resolved = currentMode === 'system' ? getSystemTheme() : currentMode;
  return resolved;
}

function loadMode() {
  try {
    currentMode = wx.getStorageSync(KEY) || 'system';
  } catch (e) {
    currentMode = 'system';
  }
  return resolve();
}

function notify() {
  listeners.forEach((fn) => {
    try { fn(resolved, currentMode); } catch (e) { /* ignore */ }
  });
}

// 由 app 在 onLaunch 调用一次
function init() {
  if (inited) return resolved;
  inited = true;
  loadMode();
  syncBackgroundColor();
  try {
    if (wx.onThemeChange) {
      wx.onThemeChange((res) => {
        // 🔴 开关关闭：不跟系统翻（这条路**不经过 resolve()**，是回调里直接赋值，
        //    所以守卫必须写在这里 —— 只在 resolve() 里判的话这里会漏掉）。
        if (!DARK_MODE_ENABLED) return;
        // 仅「跟随系统」时才随系统翻转；手动覆盖不受系统影响
        if (currentMode === 'system') {
          resolved = res && res.theme === 'dark' ? 'dark' : 'light';
          syncBackgroundColor();
          notify();
        }
      });
    }
  } catch (e) { /* ignore */ }
  return resolved;
}

/**
 * 设置模式（'system' | 'light' | 'dark'），返回新的解析值。
 * ⚠️ 开关关闭期间本函数**照常落 storage、只是解析值被强制成 'light'** ——
 *    这是有意的：保留用户原来的选择，改回开关即原样恢复（清档见 config 注释）。
 */
function setMode(mode) {
  currentMode = mode;
  try { wx.setStorageSync(KEY, mode); } catch (e) { /* ignore */ }
  resolve();
  syncBackgroundColor();
  notify();
  return resolved;
}

/**
 * 回前台重新核对系统外观（2026-11-11）。
 * ------------------------------------------------------------
 * 小程序退到后台后，用户可能在系统设置里切了深浅色，而 `wx.onThemeChange`
 * 未必补发 ⇒ 回前台时 `resolved` 还是旧值。App.onShow 调本函数重算一次，
 * 只有真正变了才 notify（避免每次回前台都让所有页面白 setData 一次）。
 * ⚠️ 不能复用 init()：它带 `inited` 幂等守卫，第二次调用直接返回旧值。
 */
function resync() {
  if (!DARK_MODE_ENABLED || currentMode !== 'system') return resolved;
  const before = resolved;
  resolve();
  syncBackgroundColor();
  if (resolved !== before) notify();
  return resolved;
}

function themeClass() {
  return resolved === 'dark' ? 't-dark' : 't-light';
}

/**
 * 根节点最终 class = 主题类 + 当前启用的动效类（m-press / m-stagger / m-aura / m-glass …）。
 * 动效类由 utils/motion.js 的 enabledClasses() 给出（FLAGS + 远程 + 设备 + 减弱动效 全过）。
 * 🔴 懒加载 motion：theme.js 被 motion.js require 过，若顶部静态 require 会形成循环依赖；
 *    运行到这里时 motion.js 早已加载完（app.js 在 onLaunch 就 require 了它），缓存命中，无副作用。
 * 取不到就只返回主题类 —— 宁多播一次动效，也不要把主题搞坏。
 */
function rootClass() {
  /* 2026-11-15 首帧闪浅色修复：现在每个页面的 **data 初始值**会同步调用本函数，
     比 onLoad 里的 theme.mount() 更早。加载顺序通常是 app.onLaunch → 页面模块，
     但自定义 tabBar / 分包预热可能更早 ⇒ 这里自己兜底一次 init()，保证任何时机
     都能拿到正确的首帧主题（init 幂等，重复调用无副作用）。 */
  if (!inited) { try { init(); } catch (e) { /* ignore */ } }
  let c = themeClass();
  try {
    const m = require('./motion');
    const mc = (m.enabledClasses && m.enabledClasses()) || '';
    if (mc) c += ' ' + mc;
  } catch (e) { /* ignore */ }
  return c;
}

/**
 * 系统是否要求「减弱动效」。**惰性算一次 + 进程内缓存**。
 * ------------------------------------------------------------
 * 为什么要缓存：`wx.getSystemInfoSync()` 是**同步跨线程调用**，而调用方
 * （nav-bar 的圆形揭示）是「每切一次主题走一次」—— 不缓存就是每点一下白付一次 IPC。
 * 这个值一个App 生命周期内不会变，缓存零代价。
 *
 * ⚠️ 小程序没有 `prefers-reduced-motion` 的 JS API，CSS 侧已用
 *    `@media (prefers-reduced-motion: reduce)` 关掉CSS 动画（各页 wxss 里），
 *    但**JS 驱动的逐帧动画不受 media 管**，必须在这里判。
 * 取不到 / 基础库没给字段时返回 false —— 宁多播一次，也不要把动效永久关掉。
 */
let _reduced = null;
function prefersReducedMotion() {
  if (_reduced !== null) return _reduced;
  _reduced = false;
  try {
    const si = wx.getSystemInfoSync();
    // 部分基础库会在开启「减少动态效果」时置 disableGestureAnimation / 相应标记
    _reduced = !!(si && (si.disableGestureAnimation === true || si.prefersReducedMotion === true));
  } catch (e) {
    _reduced = false;
  }
  return _reduced;
}

function onThemeChange(fn) {
  if (typeof fn === 'function') listeners.push(fn);
}
function offThemeChange(fn) {
  listeners = listeners.filter((x) => x !== fn);
}

/**
 * 把主题 class 挂到页面根节点上，并自动跟随切换。
 * ------------------------------------------------------------
 * 用法（每个页面 onLoad 里调一次）：
 *     const theme = require('../../utils/theme');
 *     onLoad() { theme.mount(this); }
 * 根节点 wxml 须写成 `class="page xxx {{tClass}}"`。
 *
 * 为什么必须由页面自己挂：主题作用域的 class 只能挂在**视图**上
 * （WXSS 的 `page` 只能选元素本身、不能选 class），
 * 而每个页面的根 view 互不相同，没有全局办法能替所有页面设 class。
 *
 * ⚠️ onUnload 必须调 `theme.unmount(this)` —— 否则 listeners 里会一直留着
 *    已销毁的页面实例，切换主题时 setData 到死页面上（内存泄漏 + 无效渲染）。
 */
const mounted = [];   // 已挂载的页面实例（用 onUnload 摘除）

function mount(page) {
  if (!page || !page.setData) return resolved;
  unmount(page);                       // 重复挂载（热重载 / onLoad 重入）先清一次
  /* 2026-12-26 rework-1：wx.setBackgroundColor 是**当前页级** API，5 Tab 间 switchTab
     不触发 App.onShow，setMode 后切新 Tab 走 mount 时必须在此同步窗口底色，
     否则新 WebView 首帧仍露 theme.json 旧黑底（M1/M3）。 */
  syncBackgroundColor();
  try {
    page.setData({ tClass: rootClass() });
  } catch (e) { /* ignore */ }
  const fn = () => {
    try { page.setData({ tClass: rootClass() }); } catch (e) { /* ignore */ }
  };
  onThemeChange(fn);
  mounted.push({ page, fn });
  return resolved;
}

function unmount(page) {
  for (let i = mounted.length - 1; i >= 0; i--) {
    if (mounted[i].page === page) {
      offThemeChange(mounted[i].fn);
      mounted.splice(i, 1);
    }
  }
}

module.exports = {
  KEY,
  WINDOW_BG,
  syncBackgroundColor,
  init,
  loadMode,
  getSystemTheme,
  setMode,
  resync,
  getMode: () => currentMode,
  getResolved: () => resolved,
  themeClass,
  /* 1.0.8.32：各页面 data 初始值同步调用它注入首帧主题 class —— 必须导出，
     否则 17 个页面在 Page() 定义阶段就会抛 theme.rootClass is not a function。 */
  rootClass,
  prefersReducedMotion,
  mount,
  unmount,
  onThemeChange,
  offThemeChange
};
