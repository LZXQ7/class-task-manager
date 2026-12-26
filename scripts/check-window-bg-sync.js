#!/usr/bin/env node
/**
 * 门禁：窗口底层背景色随主题同步，根治 5 Tab 切换瞬间黑闪（v1.0.9.85 / rework-1）
 * ------------------------------------------------------------
 * 契约：① utils/theme.js 导出 WINDOW_BG / syncBackgroundColor，且与 app.wxss
 *          .t-light / .t-dark 的 background-color 严格同源（单一真源 M1）
 *       ② theme.json 的 light/dark backgroundColor 与 navigationBarBackgroundColor
 *          与 WINDOW_BG / app.wxss 三处同源；nav-bar 圆形揭示 revealColor 同源
 *          theme.WINDOW_BG（rework-1 消除静态首帧与揭示露旧黑底 #0E1116）
 *       ③ init / setMode / resync / onThemeChange / mount(page) 五处均同步窗口底色
 *       ④ app.js onLaunch / onShow / setTabBar 三处接线
 *       ⑤ 真跑回放（Module._compile + 假 wx）：init/setMode/onThemeChange/resync/
 *          mount(page)/app.setTabBar 每条路径均调用 wx.setBackgroundColor 且三色一致
 *       ⑥ 内存变异自证（改坏必红，M2）
 */
const fs = require('fs');
const path = require('path');
const Module = require('module');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const THEME_PATH = path.join(ROOT, 'miniprogram', 'utils', 'theme.js');
const themeSrc = read('miniprogram/utils/theme.js');
const appJs = read('miniprogram/app.js');
const appWxss = read('miniprogram/app.wxss');
const themeJsonSrc = read('miniprogram/theme.json');
const themeJson = JSON.parse(themeJsonSrc);
const navBarSrc = read('miniprogram/components/nav-bar/index.js');

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const has = (s, re, m) => (re.test(s) ? ok(m) : bad(m));

const lightBg = ((/\.t-light\s*\{[\s\S]*?background-color:\s*(#[0-9A-Fa-f]{6})/.exec(appWxss) || [])[1] || '').toUpperCase();
const darkBg = ((/\.t-dark\s*\{[\s\S]*?background-color:\s*(#[0-9A-Fa-f]{6})/.exec(appWxss) || [])[1] || '').toUpperCase();
const winLight = ((/WINDOW_BG\s*=\s*\{[^}]*light:\s*'(#[0-9A-Fa-f]{6})'/.exec(themeSrc) || [])[1] || '').toUpperCase();
const winDark = ((/WINDOW_BG\s*=\s*\{[^}]*dark:\s*'(#[0-9A-Fa-f]{6})'/.exec(themeSrc) || [])[1] || '').toUpperCase();
const tj = (o, k) => String(o && o[k] || '').toUpperCase();

/** 在内存里编译一份 theme.js（绑定假 wx），返回导出与调用记录 */
function loadTheme(srcText) {
  const store = {};
  const bgCalls = [];
  const sys = { theme: 'light', windowWidth: 375, windowHeight: 812 };
  const cbs = [];
  const prevWx = global.wx;
  global.wx = {
    getStorageSync(k) { return store[k]; },
    setStorageSync(k, v) { store[k] = v; },
    getWindowInfo() { return { windowWidth: 375, windowHeight: 812, statusBarHeight: 20, pixelRatio: 2 }; },
    getAppBaseInfo() { return sys; },
    getSystemInfoSync() { return sys; },
    onThemeChange(cb) { cbs.push(cb); },
    setBackgroundColor(o) { bgCalls.push(o); }
  };
  const m = new Module('theme-bg-fake');
  m.filename = THEME_PATH;
  m.paths = Module._nodeModulePaths(path.dirname(THEME_PATH));
  m._compile(srcText, THEME_PATH);
  return {
    mod: m.exports,
    bgCalls,
    systemChange(t) { sys.theme = t; cbs.forEach((cb) => cb({ theme: t })); },
    restore() { if (prevWx === undefined) delete global.wx; else global.wx = prevWx; }
  };
}

/** 按真实大括号边界从 app.js 抽出 setTabBar(index) 方法体，在内存编译为可执行函数 */
function extractSetTabBar(srcText) {
  const start = srcText.indexOf('  setTabBar(index) {');
  if (start < 0) return null;
  const brace = srcText.indexOf('{', start);
  let depth = 0, end = -1;
  for (let i = brace; i < srcText.length; i++) {
    if (srcText[i] === '{') depth++;
    else if (srcText[i] === '}') { depth--; if (depth === 0) { end = i + 1; break; } }
  }
  if (end < 0) return null;
  const body = srcText.slice(start + '  '.length, end);
  return new Function('theme', 'getCurrentPages', 'console', 'return ({ ' + body + ' }).setTabBar;');
}

/** 一次性真跑回放：返回 8 段期望窗口底色调用与实际调用，供正向断言与变异自证共用 */
function replay(srcText, appText) {
  const T = loadTheme(srcText);
  const calls = [];
  try {
    const th = T.mod;
    th.init();                       // 1
    th.setMode('dark');              // 2
    th.setMode('light');             // 3
    th.setMode('system');            // 4
    T.systemChange('dark');          // 5
    th.resync();                     // 6
    const page = { data: {}, setData(o) { Object.assign(this.data, o); } };
    th.mount(page);                  // 7
    const buildSetTabBar = extractSetTabBar(appText);
    const fakeApp = { globalData: {} };
    if (buildSetTabBar) {
      const fn = buildSetTabBar(th, () => [], console);
      fn.call(fakeApp, 0);           // 8
    }
    for (const c of T.bgCalls) calls.push(c);
    return { calls, page, tabIndex: fakeApp.globalData.tabIndex, hasSetTabBar: !!buildSetTabBar };
  } finally {
    T.restore();
  }
}

console.log('── ① 单一真源与三处同源');
if (winLight && winDark && winLight === lightBg && winDark === darkBg) {
  ok('WINDOW_BG 与 app.wxss .t-light/.t-dark 的 background-color 严格同源（' + winLight + ' / ' + winDark + '）');
} else bad('WINDOW_BG 与页面底色不同步（' + JSON.stringify([winLight, winDark]) + ' vs ' + JSON.stringify([lightBg, darkBg]) + '）');
if (tj(themeJson.light, 'backgroundColor') === winLight &&
    tj(themeJson.light, 'navigationBarBackgroundColor') === winLight &&
    tj(themeJson.dark, 'backgroundColor') === winDark &&
    tj(themeJson.dark, 'navigationBarBackgroundColor') === winDark) {
  ok('theme.json light/dark 的 backgroundColor 与 navigationBarBackgroundColor 同 WINDOW_BG / app.wxss 三处同源');
} else bad('theme.json 与 WINDOW_BG/app.wxss 不同源：' + JSON.stringify([
  tj(themeJson.light, 'backgroundColor'), tj(themeJson.light, 'navigationBarBackgroundColor'),
  tj(themeJson.dark, 'backgroundColor'), tj(themeJson.dark, 'navigationBarBackgroundColor')
]));
has(navBarSrc, /revealColor:\s*nextTheme\s*===\s*'dark'\s*\?\s*theme\.WINDOW_BG\.dark\s*:\s*theme\.WINDOW_BG\.light/,
  'nav-bar 圆形揭示 revealColor 同源 theme.WINDOW_BG（深色不写死 #0E1116）');
has(themeSrc, /function\s+syncBackgroundColor\s*\(/, '导出 syncBackgroundColor() 单一真源');
has(themeSrc, /function\s+init\(\)[\s\S]{0,400}?syncBackgroundColor\(\)/, 'init 同步窗口底色');
has(themeSrc, /function\s+setMode\([^)]*\)[\s\S]{0,300}?syncBackgroundColor\(\)/, 'setMode 同步窗口底色');
has(themeSrc, /function\s+resync\(\)[\s\S]{0,300}?syncBackgroundColor\(\)/, 'resync 同步窗口底色');
has(themeSrc, /wx\.onThemeChange\([\s\S]{0,600}?syncBackgroundColor\(\)/, 'onThemeChange 回调同步窗口底色');
has(themeSrc, /function\s+mount\([^)]*\)[\s\S]{0,400}?syncBackgroundColor\(\)/, 'mount(page) 同步当前页窗口底色（5 Tab 切页级 M1/M3）');
has(themeSrc, /wx\.setBackgroundColor\([^;]*\);[\s\S]{0,80}?catch\s*\(\s*e\s*\)\s*\{\s*console\.warn/, 'setBackgroundColor 不支持环境 try/catch 降级（有日志非空 catch）');
has(appJs, /onLaunch\(options\)[\s\S]{0,900}?theme\.init\(\)/, 'app.js onLaunch 调 theme.init()（内部同步窗口底色）');
has(appJs, /onShow\(options\)[\s\S]{0,900}?theme\.syncBackgroundColor\(\)/, 'app.js onShow 调 theme.syncBackgroundColor()');
has(appJs, /setTabBar\(index\)\s*\{[\s\S]{0,300}?theme\.syncBackgroundColor\(\)/, 'app.js setTabBar 同步当前页窗口底色（5 Tab 切换 M1/M3）');

console.log('\n── ② 真跑回放（假 wx 记录每次 setBackgroundColor）');
{
  const r = replay(themeSrc, appJs);
  const expected = [winLight, winDark, winLight, winLight, winDark, winDark, winDark, winDark];
  const pass = r.hasSetTabBar && r.calls.length === expected.length && expected.every((hex, i) => {
    const c = r.calls[i] || {};
    return c.backgroundColor === hex && c.backgroundColorTop === hex && c.backgroundColorBottom === hex;
  });
  if (pass) ok('回放：init / setMode(dark,light,system) / onThemeChange / resync / mount(page) / app.setTabBar 八路径均同步窗口上下底色');
  else bad('回放：窗口底色同步调用缺失或取值错：' + JSON.stringify(r.calls));
  if (r.page && /^t-dark\b/.test(String(r.page.data.tClass || '')) && r.tabIndex === 0) {
    ok('回放：mount(page) 挂 t-dark 且 app.setTabBar(0) 写 tabIndex=0（切页级链路真实贯通）');
  } else bad('回放：mount/setTabBar 未贯通：' + JSON.stringify([r.page && r.page.data, r.tabIndex]));
}

console.log('\n── ③ 内存变异自证（改坏必红）');
{
  const coreFail = (s, j, tjSrc, nav) => {
    let n = 0;
    const t = (re) => { if (!re.test(s)) n++; };
    const a = (re) => { if (!re.test(j)) n++; };
    const wl = ((/WINDOW_BG\s*=\s*\{[^}]*light:\s*'(#[0-9A-Fa-f]{6})'/.exec(s) || [])[1] || '').toUpperCase();
    const wd = ((/WINDOW_BG\s*=\s*\{[^}]*dark:\s*'(#[0-9A-Fa-f]{6})'/.exec(s) || [])[1] || '').toUpperCase();
    if (wl !== lightBg || wd !== darkBg) n++;
    let cfg;
    try { cfg = JSON.parse(tjSrc); } catch (e) { cfg = {}; }
    if (tj(cfg.light, 'backgroundColor') !== wl || tj(cfg.light, 'navigationBarBackgroundColor') !== wl ||
        tj(cfg.dark, 'backgroundColor') !== wd || tj(cfg.dark, 'navigationBarBackgroundColor') !== wd) n++;
    if (!/revealColor:\s*nextTheme\s*===\s*'dark'\s*\?\s*theme\.WINDOW_BG\.dark\s*:\s*theme\.WINDOW_BG\.light/.test(nav)) n++;
    t(/function\s+init\(\)[\s\S]{0,400}?syncBackgroundColor\(\)/);
    t(/function\s+setMode\([^)]*\)[\s\S]{0,300}?syncBackgroundColor\(\)/);
    t(/function\s+resync\(\)[\s\S]{0,300}?syncBackgroundColor\(\)/);
    t(/wx\.onThemeChange\([\s\S]{0,600}?syncBackgroundColor\(\)/);
    t(/function\s+mount\([^)]*\)[\s\S]{0,400}?syncBackgroundColor\(\)/);
    a(/onShow\(options\)[\s\S]{0,900}?theme\.syncBackgroundColor\(\)/);
    a(/setTabBar\(index\)\s*\{[\s\S]{0,300}?theme\.syncBackgroundColor\(\)/);
    // 行为回放自证：八路径实跑缺一次即判红
    const r = replay(s, j);
    const expected = [lightBg, darkBg, lightBg, lightBg, darkBg, darkBg, darkBg, darkBg];
    if (!r.hasSetTabBar || r.calls.length !== expected.length || !expected.every((hex, i) => {
      const c = r.calls[i] || {};
      return c.backgroundColor === hex && c.backgroundColorTop === hex && c.backgroundColorBottom === hex;
    })) n++;
    return n;
  };
  if (coreFail(themeSrc, appJs, themeJsonSrc, navBarSrc) === 0) ok('基线：真实源码窗口底色同步判据全过');
  else bad('基线：真实源码窗口底色同步判据未全过');
  const muts = [
    ['init 去掉窗口底色同步', () => [themeSrc.replace('  loadMode();\n  syncBackgroundColor();', '  loadMode();'), appJs, themeJsonSrc, navBarSrc]],
    ['setMode 去掉窗口底色同步', () => [themeSrc.replace('  resolve();\n  syncBackgroundColor();\n  notify();', '  resolve();\n  notify();'), appJs, themeJsonSrc, navBarSrc]],
    ['resync 去掉窗口底色同步', () => [themeSrc.replace('  resolve();\n  syncBackgroundColor();\n  if (resolved !== before)', '  resolve();\n  if (resolved !== before)'), appJs, themeJsonSrc, navBarSrc]],
    ['onThemeChange 回调去掉窗口底色同步', () => [themeSrc.replace('          syncBackgroundColor();\n          notify();', '          notify();'), appJs, themeJsonSrc, navBarSrc]],
    ['mount(page) 去掉当前页窗口底色同步', () => [themeSrc.replace('  syncBackgroundColor();\n  try {\n    page.setData({ tClass: rootClass() });', '  try {\n    page.setData({ tClass: rootClass() });'), appJs, themeJsonSrc, navBarSrc]],
    ['WINDOW_BG 深色退回 theme.json 黑底 #0E1116', () => [themeSrc.replace("dark: '#0B0E13'", "dark: '#0E1116'"), appJs, themeJsonSrc, navBarSrc]],
    ['app.js onShow 去掉同步调用', () => [themeSrc, appJs.replace('    try { theme.syncBackgroundColor(); } catch (e) { console.warn(\'[app] 窗口底色同步跳过\', e); }', ''), themeJsonSrc, navBarSrc]],
    ['app.js setTabBar 去掉同步调用', () => [themeSrc, appJs.replace("    try { theme.syncBackgroundColor(); } catch (e) { console.warn('[app] 切页窗口底色同步跳过', e); }\n", ''), themeJsonSrc, navBarSrc]],
    ['theme.json light 窗口底色退回 #F5F6F8', () => [themeSrc, appJs, themeJsonSrc.replace(/"navigationBarBackgroundColor": "#F1F4F9"/, '"navigationBarBackgroundColor": "#F5F6F8"').replace(/"backgroundColor": "#F1F4F9"/, '"backgroundColor": "#F5F6F8"'), navBarSrc]],
    ['theme.json dark 窗口底色退回 #0E1116', () => [themeSrc, appJs, themeJsonSrc.replace(/"navigationBarBackgroundColor": "#0B0E13"/, '"navigationBarBackgroundColor": "#0E1116"').replace(/"backgroundColor": "#0B0E13"/, '"backgroundColor": "#0E1116"'), navBarSrc]],
    ['nav-bar 揭示深色退回写死 #0E1116', () => [themeSrc, appJs, themeJsonSrc, navBarSrc.replace('revealColor: nextTheme === \'dark\' ? theme.WINDOW_BG.dark : theme.WINDOW_BG.light', "revealColor: nextTheme === 'dark' ? '#0E1116' : '#F1F4F9'")]]
  ];
  muts.forEach(([name, build]) => {
    const [s, j, tjSrc, nav] = build();
    const n = coreFail(s, j, tjSrc, nav);
    if (n > 0) ok('变异「' + name + '」→ 判红 ' + n + ' 项（改坏必抓）');
    else bad('变异「' + name + '」→ 假绿（判据未覆盖）');
  });
}

console.log('');
if (failed) { console.log('❌ 失败 ' + failed + ' 项'); process.exit(1); }
console.log('OK · 窗口底层背景色随主题同步校验通过');
