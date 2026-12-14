#!/usr/bin/env node
/**
 * 离线自检：深色模式（C-4）
 * ============================================================
 * 背景（用户原话「深色模式切换没有实装」）：
 *   上一轮建好了 `utils/theme.js` + `theme.json`，但**整条链没接线** ——
 *   app.json 没开 darkmode、app.js 没调 init()、页面根节点没有主题 class、
 *   全局令牌写死在 `page{}` 里（永远浅色）。东西齐了但一行都没通电。
 *
 * 深色模式最容易出的六类事故，这个门禁逐条钉死：
 *
 *   ① **接线层**：app.json 的 darkmode / themeLocation、app.js 的 theme.init()。
 *      缺任一条 ⇒ 系统层面根本不会把 dark 主题发给小程序，wx.onThemeChange 不触发。
 *   ② **作用域层**：WXSS 的 `page` 只能选元素本身、**不能选 class**，
 *      所以主题 class 必须由每个页面挂在**自己的根 view** 上。
 *      漏挂一个页面 ⇒ 那个页面在深色下仍是浅色（令牌全在 `page{}` 里，作用域不命中）。
 *   ③ **令牌层**：`.t-light` 与 `.t-dark` 的令牌集合必须**严格一致**。
 *      只在浅色定义 ⇒ 深色下该令牌缺失，`var()` 回退到继承/初始值（多半是透明或黑）。
 *      这是最容易在迭代中漏的一处：加了一个新令牌只写浅色，深色下就悄悄坏掉。
 *   ④ **组件层**：nav-bar 的 bg/color 默认值必须走 `var(--token)`；
 *      写死 `rgba(255,255,255,.5)` ⇒ 深色下导航栏是一块惨白玻璃条。
 *   ⑤ **动效层**：圆形揭示必须用 `clip-path: circle()`（不能用 scale，
 *      那会把底下内容一起缩放变形），必须尊重 prefers-reduced-motion。
 *   ⑥ **写死白色兜底**：`@supports not (backdrop-filter)` 与
 *      `prefers-reduced-transparency` 两处兜底都写死了白色 —— 用户若同时开着
 *      系统「降低透明度」又用深色模式，会看到一整片纯白卡片，正好把深色模式废掉。
 *      这两处**必须**各有一份 `.t-dark` 覆盖。
 *
 * 末尾带**五组变异自证**（全部在内存副本上做，绝不写盘 —— 见 MEMORY 铁律）：
 * 每条判据都有一个「删掉就必红」的坏样本，以及一个「原样不误报」的好样本。
 *
 * 用法：node scripts/check-dark-mode.js
 */
const fs = require('fs');
const path = require('path');
const Module = require('module');

const ROOT = path.resolve(__dirname, '..');
const MINI = path.join(ROOT, 'miniprogram');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(ROOT, p));

/*
 * 深色模式总开关（config.DARK_MODE_ENABLED）当前值。
 * ------------------------------------------------------------
 * 🔴 本门禁是**开关感知**的：开关关着时验「入口已隐藏 + 渲染锁浅色」，
 *    开着时验「入口在场 + 三态可用」。两边都要验 ——
 *    否则会出现「只把开关改了、某个入口却忘了同步」的半吊子状态。
 *
 * ⚠️ 但**行为仿真不依赖这个当前值**：下面用 loadTheme(src, true/false)
 *    两种形态都编译一份跑，所以无论开关现在是开是关，两种语义都被验到
 *    （否则「关闭态」的断言在开关开着时会被跳过，等于没验）。
 */
const CONFIG_PATH = path.join(ROOT, 'miniprogram', 'utils', 'config.js');
const DARK_MODE_ENABLED = (() => {
  const m = /const\s+DARK_MODE_ENABLED\s*=\s*(true|false)\s*;/.exec(read('miniprogram/utils/config.js'));
  if (!m) { console.log('  ✗ config.js 里读不到 DARK_MODE_ENABLED（判据锚点失效）'); process.exit(1); }
  return m[1] === 'true';
})();

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed += 1; console.log('  ✗ ' + m); };
const chk = (cond, m) => (cond ? ok(m) : bad(m));

/* ============================================================
 * 工具
 * ============================================================ */
/**
 * 剥注释 —— 等长空白替换，保留换行（换行必须留着，否则行号/上下文全乱）。
 * ⚠️ 本门禁所有源码判据都必须先剥注释：注释里大量出现 `var(--text-1)`、
 *    `.t-dark`、`.page` 这些字面量，不剥必然假失败。
 */
function stripComments(src) {
  return String(src || '')
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
}

/** 取 `.name {` 之后第一个配对花括号块的内容（不含外层括号） */
function braceBlock(src, name) {
  const i = src.indexOf('\n' + name + ' {');
  if (i < 0) return null;
  const s = src.indexOf('{', i);
  let depth = 0;
  for (let k = s; k < src.length; k += 1) {
    if (src[k] === '{') depth += 1;
    else if (src[k] === '}') {
      depth -= 1;
      if (!depth) return src.slice(s + 1, k);
    }
  }
  return null;
}

/** 块内的自定义属性名列表（去重） */
function tokensOf(body) {
  const out = [];
  const re = /(--[\w-]+)\s*:/g;
  let m;
  while ((m = re.exec(body || ''))) if (out.indexOf(m[1]) < 0) out.push(m[1]);
  return out;
}

/** 从 wxml 里取根节点（第一个 class 里带 page 的元素）的 class 值 */
function rootClassOf(wxml) {
  const bare = stripComments(wxml);
  let m;
  const re = /<view\b[^>]*\sclass="([^"]*)"/g;
  while ((m = re.exec(bare))) {
    const cls = m[1];
    if (/(^|\s)page(\s|$)/.test(cls)) return cls;
  }
  return null;
}

/** app.json 里的全部注册页面（主包 pages[] + 分包 subpackages[]，页面注册表的唯一来源） */
function registeredPages() {
  return require('./lib/mp-paths').allAppPages(read('miniprogram/app.json'));
}

/* ============================================================
 * ① 接线层
 * ============================================================ */
console.log('── ① 接线（app.json / app.js）');
const appJsonRaw = read('miniprogram/app.json');
{
  const cfg = JSON.parse(appJsonRaw);
  chk(cfg.darkmode === true, 'app.json 开了 darkmode（系统才会把 dark 主题发给小程序，wx.onThemeChange 才会触发）');
  chk(cfg.themeLocation === 'theme.json', 'app.json 的 themeLocation 指向 theme.json（原生导航栏/下拉框取色靠它）');
  chk(exists('miniprogram/theme.json'), 'theme.json 存在');
  chk(exists('miniprogram/utils/theme.js'), 'utils/theme.js 存在');

  const tj = JSON.parse(read('miniprogram/theme.json'));
  const names = Object.keys(tj);
  chk(!!tj.light, 'theme.json 有 light 套');
  chk(!!tj.dark, 'theme.json 有 dark 套');
  // ⚠️ dark 套若与 light 套逐字相同 = 没配。挑两个最关键的颜色比。
  if (tj.light && tj.dark) {
    chk(tj.light.navigationBarBackgroundColor !== tj.dark.navigationBarBackgroundColor,
      'theme.json 的 dark 导航栏底色与 light 不同（相同 = 复制粘贴没改，等于没开）');
    chk(tj.light.navigationBarTextStyle !== tj.dark.navigationBarTextStyle,
      'theme.json 的 dark 导航栏文字色与 light 不同（深色下白图标配白底会看不见）');
  }
  chk(names.indexOf('light') >= 0 && names.indexOf('dark') >= 0, 'theme.json 顶层键：' + names.join(' / '));

  const appJs = stripComments(read('miniprogram/app.js'));
  chk(/require\(['"]\.\/utils\/theme['"]\)/.test(appJs), 'app.js require 了 utils/theme');
  const onLaunch = appJs.slice(appJs.indexOf('onLaunch('), appJs.indexOf('onShow(') > 0 ? appJs.indexOf('onShow(') : appJs.length);
  chk(/theme\.init\(\)/.test(onLaunch), 'app.js 的 onLaunch 里调了 theme.init()');
  // ⚠️ 顺序：init 必须**早于**任何身份/页面逻辑，否则首帧先画浅色再跳深色（闪一下）
  const iInit = onLaunch.indexOf('theme.init()');
  const iProfile = onLaunch.search(/globalData\.profile|app\.ready\(|checkAuth/);
  chk(iInit >= 0 && (iProfile < 0 || iInit < iProfile),
    'theme.init() 在 onLaunch 里的位置早于身份加载（否则首帧先浅后深，闪一下）');
}

/* ============================================================
 * ② 作用域层：每个页面都得挂 t-light / t-dark
 * ============================================================ */
console.log('\n── ② 主题作用域（每个页面根节点 + mount/unmount）');
const PAGES = registeredPages();
chk(PAGES.length >= 8, 'app.json 注册了 ' + PAGES.length + ' 个页面');
const noTClass = [];
const noMount = [];
const noUnmount = [];
PAGES.forEach((p) => {
  const wxmlPath = 'miniprogram/' + p + '.wxml';
  const jsPath = 'miniprogram/' + p + '.js';
  if (!exists(wxmlPath) || !exists(jsPath)) {
    bad(p + '：注册了但文件不存在（pages/ 目录必须与 app.json 的 pages[] 一一对应）');
    return;
  }
  const cls = rootClassOf(read(wxmlPath));
  if (!cls || cls.indexOf('{{tClass}}') < 0) noTClass.push(p);
  const js = stripComments(read(jsPath));
  if (!/theme\.mount\(this\)/.test(js)) noMount.push(p);
  // onUnload 可能不存在（页面很少被 navigateTo 销毁）。若没有 onUnload 则不算漏，
  // 有 onUnload 就必须带 unmount —— 否则 listeners 里会一直留着已销毁的实例。
  const u = js.match(/onUnload\s*\(\s*\)\s*\{([\s\S]*?)\n  \}/);
  if (u && !/theme\.unmount\(this\)/.test(u[1])) noUnmount.push(p);
});
if (noTClass.length) bad('这些页面根节点没挂 {{tClass}}（深色下整页仍是浅色）：' + noTClass.join(' / '));
else ok(PAGES.length + ' 个页面根节点都挂了 {{tClass}}');
if (noMount.length) bad('这些页面没调 theme.mount(this)：' + noMount.join(' / '));
else ok(PAGES.length + ' 个页面都在 onLoad 调了 theme.mount(this)');
if (noUnmount.length) bad('这些页面有 onUnload 却没调 theme.unmount(this)（主题订阅泄漏）：' + noUnmount.join(' / '));
else ok('所有存在的 onUnload 都调了 theme.unmount(this)');

/* ============================================================
 * ③ 令牌层：.t-light / .t-dark 对齐 + page 只留主题无关量
 * ============================================================ */
console.log('\n── ③ 令牌（app.wxss）');
const appWxssRaw = read('miniprogram/app.wxss');
const appWxss = stripComments(appWxssRaw);
const lightBody = braceBlock(appWxss, '.t-light');
const darkBody = braceBlock(appWxss, '.t-dark');
const pageBody = braceBlock(appWxss, 'page');
chk(!!lightBody, 'app.wxss 有 .t-light 作用域');
chk(!!darkBody, 'app.wxss 有 .t-dark 作用域');
chk(!!pageBody, 'app.wxss 有 page 作用域');
if (lightBody && darkBody) {
  const L = tokensOf(lightBody);
  const D = tokensOf(darkBody);
  const lightOnly = L.filter((t) => D.indexOf(t) < 0);
  const darkOnly = D.filter((t) => L.indexOf(t) < 0);
  if (!lightOnly.length && !darkOnly.length) ok('.t-light 与 .t-dark 令牌集合严格一致（各 ' + L.length + ' 个）');
  else {
    if (lightOnly.length) bad('只在 .t-light 定义、深色下缺失（var() 会回退成透明/黑）：' + lightOnly.join(' / '));
    if (darkOnly.length) bad('只在 .t-dark 定义，浅色下缺失：' + darkOnly.join(' / '));
  }
  // 逐个令牌比「值不能相同」——全部一模一样就等于没做深色
  const same = L.filter((t) => {
    const re = new RegExp(t + '\\s*:\\s*([^;]+);');
    const a = re.exec(lightBody);
    const b = re.exec(darkBody);
    return a && b && a[1].trim() === b[1].trim();
  });
  if (!same.length) ok('.t-dark 每个令牌的值都与 .t-light 不同（确实换了配色，不是复制粘贴）');
  else bad('这些令牌 light/dark 取值完全相同（深色下等于没换）：' + same.join(' / '));
  // 深色底色必须真的是「暗」的：--bg-page / --bg-card 的亮度要显著低于浅色版
  const lum = (hex) => {
    const h = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
    if (!h) return null;
    const v = parseInt(h[1], 16);
    return (0.299 * ((v >> 16) & 255) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255)) / 255;
  };
  const readTok = (body, t) => {
    const m = new RegExp(t + '\\s*:\\s*(#[0-9a-fA-F]{3,8})').exec(body || '');
    return m ? m[1] : null;
  };
  [['--bg-page', '页面底色'], ['--bg-card', '卡片底色'], ['--text-1', '主文字色']].forEach(([t, label]) => {
    const a = lum(readTok(lightBody, t));
    const b = lum(readTok(darkBody, t));
    if (a === null || b === null) { bad(t + '（' + label + '）取不到 hex 色值，跳过亮度校验'); return; }
    if (t === '--text-1') {
      chk(b > a + 0.3, t + ' 深色版更亮（' + label + '：浅 ' + a.toFixed(2) + ' → 深 ' + b.toFixed(2) + '，深色下必须反色）');
    } else {
      chk(b < a - 0.3, t + ' 深色版更暗（' + label + '：浅 ' + a.toFixed(2) + ' → 深 ' + b.toFixed(2) + '）');
    }
  });
  // 玻璃：深色下若还用「白 + 低不透明度」会变成一块块发灰的脏斑
  const gDark = /--glass-bg\s*:\s*rgba\(\s*255/.test(darkBody);
  chk(!gDark, '.t-dark 的 --glass-bg 不是白色 tint（深色下白 tint 会糊成灰斑）');
}
if (pageBody) {
  // page 里只该留主题无关量（圆角/布局常量/模糊半径）。颜色若还留在 page ⇒
  // 优先级低于 .t-light/.t-dark（都是单类 0-1-0，page 元素选择器是 0-0-1，
  // 后写胜出），但语义上已错位：改 page 会同时改两个主题。
  const colorInPage = /(--(?:text|bg|line|brand|success|warning|danger|purple|glass-(?:bg|edge|shadow|highlight))[\w-]*)\s*:/.test(pageBody);
  chk(!colorInPage, 'page{} 里不再定义颜色类令牌（全在 .t-light / .t-dark）');
  chk(/--r-md/.test(pageBody), 'page{} 保留了主题无关量（圆角 --r-*）');
  chk(/--glass-blur/.test(pageBody), 'page{} 保留了主题无关量（模糊半径 --glass-blur）');

  // ⑦ 极光兜底**必须**留在 page{}（2026-10-08 补，曾在 C-4 重构时被整体搬进 .t-light
  //    并顺手删掉兜底 ⇒ 任何漏挂 tClass 的页面整片纯白、玻璃的 blur 背后没颜色 ⇒
  //    「主题发白 + 玻璃质感消失」）。`page` 是元素选择器、进容器即命中；`.t-light`
  //    要等 theme.mount() 的 setData 推到根节点才生效，那一帧之前不命中。
  chk(/EAF1FF/.test(pageBody) && /background-image\s*:\s*linear-gradient/.test(pageBody),
    'page{} 保留了极光背景兜底（漏挂 tClass 的页面不会整片纯白）');
  // 兜底值必须与 .t-light 一致，否则首帧与 tClass 到达后会闪一下色差
  // （复用已 stripComments 的 lightBody，避免注释里的字面量被当成真值）
  const grab = (src) => {
    const m = src.match(/background-image\s*:\s*(linear-gradient\([^;]+\))/);
    return m ? m[1].replace(/\s+/g, '') : '';
  };
  chk(grab(pageBody) === grab(lightBody) && grab(pageBody) !== '',
    'page{} 的极光兜底与 .t-light 真源一致（不会首帧闪色差）');
}

/* ============================================================
 * ④ 写死白色的降级兜底（两处必须各有一份 .t-dark 覆盖）
 * ============================================================ */
console.log('\n── ④ 降级兜底（@supports not / prefers-reduced-transparency）');
/** 在 app.wxss 里找「写死浅色底」的两个降级块，检查有没有 .t-dark 覆盖 */
function auditFallback(src) {
  const problems = [];
  const specs = /@supports\s+not\s*\(\(\s*backdrop-filter[\s\S]*?\n\}/g;
  const medias = /@media\s*\(prefers-reduced-transparency:\s*reduce\)[\s\S]*?\n\}/g;
  [['@supports not(backdrop-filter)', specs], ['prefers-reduced-transparency', medias]].forEach(([label, re]) => {
    let m;
    let found = false;
    while ((m = re.exec(src))) {
      found = true;
      const body = m[0];
      // 该块内若出现写死白底（#FFFFFF 或 rgba(255,255,255,…)），同块（或紧随其后的 .t-dark 规则）必须有覆盖
      const hardWhite = /background\s*:\s*(#FFFFFF|#FFF\b|rgba\(\s*255\s*,\s*255\s*,\s*255\s*,)/i.test(body);
      if (!hardWhite) continue;
      const hasDark = /\.t-dark[^{]*\{[^}]*background\s*:/.test(body);
      if (!hasDark) problems.push(label + ' 的兜底块写死了白底，但没有 .t-dark 覆盖（深色 + 降低透明度 = 一整片纯白卡片）');
    }
    if (!found) problems.push('找不到 ' + label + ' 的降级块');
  });
  return problems;
}
const fbProblems = auditFallback(appWxss);
if (!fbProblems.length) ok('两处降级兜底都带了 .t-dark 覆盖（深色 + 降低透明度不会变纯白）');
else fbProblems.forEach((p) => bad(p));

/* ============================================================
 * ⑤ 组件层：nav-bar 走令牌 + 圆形揭示形态正确
 * ============================================================ */
console.log('\n── ⑤ nav-bar（令牌 + 切换入口 + 揭示动效）');
/**
 * 全仓最高的 z-index（**排除 nav-bar 自己**）—— 揭示层必须压过它。
 * ⚠️ 放在模块作用域而不是 ⑤ 的 { } 块里：⑧ 的变异自证要用它，
 *    块内 const 到外面看不见（ReferenceError，且报错位置离出错点很远，难查）。
 * 动态扫、不写死清单 ⇒ 以后新增浮层（1200 / 1300…）这条判据自动跟上。
 */
const TOP_OVERLAY_Z = (function () {
  const all = [];
  (function walk(dir) {
    fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p); }
      else if (e.name.endsWith('.wxss')) {
        const t = stripComments(fs.readFileSync(p, 'utf8'));
        const re = /z-index\s*:\s*(\d+)/g;
        let m;
        while ((m = re.exec(t))) {
          const rel = path.relative(ROOT, p).replace(/\\/g, '/');
          if (/nav-bar\/index\.wxss$/.test(rel)) continue;
          all.push([Number(m[1]), rel]);
        }
      }
    });
  })(MINI);
  all.sort((a, b) => b[0] - a[0]);
  return all[0] || [0, '(无)'];
})();
/** 揭示层是否盖得住全仓所有浮层（抽成函数供 ⑧ 复用） */
const revealZCovers = (wxssText) => {
  const z = /\.theme-reveal\s*\{[^}]*z-index:\s*(\d+)/.exec(wxssText);
  return !!z && Number(z[1]) > TOP_OVERLAY_Z[0];
};
/** 遮罩色判据（抽成函数：正文与 ⑧ 的变异自证必须复用同一条，否则会出现「变异说抓到、正文却是绿的」） */
function auditMaskColor(js, darkCss, appCss) {
  const m = /nextTheme\s*===\s*'dark'\s*\?\s*'(#[0-9a-fA-F]{3,8})'\s*:\s*'(#[0-9a-fA-F]{3,8})'/.exec(js);
  if (!m) return false;
  const cssDark = /--bg-page\s*:\s*(#[0-9a-fA-F]{3,8})/.exec(darkCss);
  const cssLight = /\.t-light\s*\{[\s\S]*?background-color\s*:\s*(#[0-9a-fA-F]{3,8})/.exec(appCss);
  return !!cssDark && !!cssLight &&
    cssDark[1].toLowerCase() === m[1].toLowerCase() &&
    cssLight[1].toLowerCase() === m[2].toLowerCase();
}
const navJsRaw = read('miniprogram/components/nav-bar/index.js');
const navJs = stripComments(navJsRaw);
const navWxmlRaw = read('miniprogram/components/nav-bar/index.wxml');
const navWxml = stripComments(navWxmlRaw);
const navWxssRaw = read('miniprogram/components/nav-bar/index.wxss');
const navWxss = stripComments(navWxssRaw);

/**
 * nav-bar 的深色模式判据（纯函数：吃源码文本，吐问题列表）。
 * ⚠️ 写成函数而不是内联 if，是为了让 ⑧ 的变异自证能**复用同一条判据** ——
 *    两处各写一遍的话，改了其中一处就会出现「变异说是抓到了、正文却是绿的」。
 */
function auditNavBar(js) {
  const problems = [];
  const bgDef = /bg\s*:\s*\{\s*type\s*:\s*String\s*,\s*value\s*:\s*'([^']*)'/.exec(js);
  if (!bgDef || !/^var\(--/.test(bgDef[1])) problems.push('bg 默认值没走 var(--token)' + (bgDef ? '（实得 ' + bgDef[1] + '）' : '（读不到）'));
  const colorDef = /color\s*:\s*\{\s*type\s*:\s*String\s*,\s*value\s*:\s*'([^']*)'/.exec(js);
  if (!colorDef || !/^var\(--/.test(colorDef[1])) problems.push('color 默认值没走 var(--token)' + (colorDef ? '（实得 ' + colorDef[1] + '）' : '（读不到）'));
  if (/value\s*:\s*'rgba\(\s*255/.test(js)) problems.push('nav-bar 写死了半透明白底（深色下是一块惨白玻璃条）');
  if (!/applyTheme\s*\(/.test(js)) problems.push('没有对外的 applyTheme（页内设置项无法复用同一条切换逻辑）');
  return problems;
}
{
  // ① 属性默认值必须走 var(--token)
  const bgDef = /bg\s*:\s*\{\s*type\s*:\s*String\s*,\s*value\s*:\s*'([^']*)'/.exec(navJs);
  const colorDef = /color\s*:\s*\{\s*type\s*:\s*String\s*,\s*value\s*:\s*'([^']*)'/.exec(navJs);
  chk(bgDef && /^var\(--/.test(bgDef[1]), 'nav-bar 的 bg 默认值走 var(--token)：' + (bgDef ? bgDef[1] : '(读不到)'));
  chk(colorDef && /^var\(--/.test(colorDef[1]), 'nav-bar 的 color 默认值走 var(--token)：' + (colorDef ? colorDef[1] : '(读不到)'));
  chk(auditNavBar(navJs).length === 0, 'nav-bar 令牌/入口判据全过：' + auditNavBar(navJs).join(' / '));

  // ② 对外的 applyTheme（页内「我的」页设置项复用同一条逻辑；左上角按钮已移除，仅保留此处入口）
  chk(/applyTheme\s*\(/.test(navJs), 'nav-bar 有对外的 applyTheme（页内「我的」页设置项复用，避免两条入口走样）');
  chk(/setMode\(/.test(navJs), 'nav-bar 调 theme.setMode 落库');

  // ③ 揭示动效形态
  chk(/clip-path:\s*circle\(/i.test(navWxml), '揭示用 clip-path: circle()（scale 会把底下内容一起缩放变形）');
  chk(!/scale\(/.test(navWxml), '揭示层没有 scale（circle 只裁剪、不变形）');
  chk(/pointer-events:\s*none/.test(navWxss), '揭示层 pointer-events: none（不拦点击）');
  chk(/will-change:\s*clip-path/.test(navWxss), '揭示层 will-change: clip-path（走合成器，逐帧 radius 才不掉帧）');
  const revealZ = /\.theme-reveal\s*\{[^}]*z-index:\s*(\d+)/.exec(navWxss);
  chk(!!revealZ, '揭示层定义了 z-index（' + (revealZ ? revealZ[1] : '?') + '）');
  // 🔴 揭示层还必须高于**全站所有浮层**（bottom-sheet 1000 / dialog 1100）：
  //    主题切换是「整屏换肤」，遮罩只盖页面、弹层浮在上面不变色 ⇒ 看起来就是 bug。
  //    TOP_OVERLAY_Z 在模块作用域动态扫全仓 wxss 得来，不写死清单。
  chk(revealZ && Number(revealZ[1]) > TOP_OVERLAY_Z[0],
    '揭示层 z-index 高于全仓最高的其它浮层（' + (revealZ ? revealZ[1] : '?') + ' > ' +
    TOP_OVERLAY_Z[0] + '（' + TOP_OVERLAY_Z[1] + '））');
  chk(/prefers-reduced-motion/.test(navWxss), '揭示动效尊重 prefers-reduced-motion（CSS 侧）');
  chk(/_prefersReducedMotion|prefersReducedMotion/.test(navJs), '揭示动效尊重「减弱动效」（JS 侧逐帧 radius 不受 CSS media 管，必须自己判）');
  /*
   * 🔴 2026-10-07：JS 侧的判据**不能直接写在 nav-bar 里**。
   *   判系统「减弱动效」得调 `wx.getSystemInfoSync()` —— 同步跨线程调用，
   *   而 check-perf.js 是**全文扫描 nav-bar**（含 methods），出现即判红。
   *   正解：判据下沉到 utils/theme.prefersReducedMotion()，**惰性算一次 + 进程内缓存**
   *   （值一个生命周期内不变），nav-bar 只调它。
   *   所以这里要同时验三件事，别只验「nav-bar 提到了 prefersReducedMotion」——
   *   那条判据在同步 API 还写在 nav-bar 里时同样会通过（它只查名字）。
   */
  chk(/require\('\.\.\/\.\.\/utils\/theme'\)\.prefersReducedMotion\(\)/.test(navJs),
    'nav-bar 的减弱动效判据委托 utils/theme.prefersReducedMotion()（同步 API 不许出现在组件里）');
  {
    const themeRaw = read('miniprogram/utils/theme.js');
    const rmFn = (themeRaw.match(/function prefersReducedMotion[\s\S]*?\n\}/) || [''])[0];
    chk(rmFn.length > 0, 'utils/theme 导出 prefersReducedMotion()');
    chk(/wx\.getSystemInfoSync\(/.test(rmFn), '减弱动效判据确实读了系统信息');
    chk(/_reduced\s*!==\s*null/.test(rmFn) && /_reduced\s*=/.test(rmFn),
      'utils/theme 的减弱动效判据做了惰性缓存（否则每切一次主题白付一次同步 IPC）');
    chk(/prefersReducedMotion,/.test(themeRaw), 'prefersReducedMotion 已导出');
  }
  // 半径必须到最远角（只算到边的距离 ⇒ 屏幕四角露缝）
  chk(/Math\.max\(\s*x\s*\*\s*x/.test(navJs) && /Math\.max\(\s*y\s*\*\s*y/.test(navJs),
    '揭示半径取「圆心到最远角」（只用 x/y 各取 max 才不会在屏幕角上露缝）');
  // 两段式顺序：先盖（revealR:0）再 setMode
  const playIdx = navJs.indexOf('_playReveal(');
  chk(playIdx > 0, 'nav-bar 有 _playReveal');
  chk(/revealR:\s*0/.test(navJs), '揭示从半径 0 起（先盖住，再揭开）');
  // 遮罩颜色取**新**主题底色
  chk(/nextTheme\s*===\s*'dark'\s*\?\s*'#/.test(navJs), '遮罩颜色按「新」主题取（取旧色会在揭开瞬间闪一次色差）');
  //🔴 遮罩色是 app.wxss `background-color` 的**手工副本**（不能写 var()：
  //    遮罩要的是「盖住时那个纯色」，用带渐变的层去盖会露出渐变 ⇒ 揭开会闪）。
  //    代价是改了背景色它不会跟着变 ⇒ 这里钉死一致性。
  const maskDark = /nextTheme\s*===\s*'dark'\s*\?\s*'(#[0-9a-fA-F]{3,8})'\s*:\s*'(#[0-9a-fA-F]{3,8})'/.exec(navJs);
  if (maskDark) {
    const cssDark = /--bg-page\s*:\s*(#[0-9a-fA-F]{3,8})/.exec(darkBody);
    const cssLightBg = /\.t-light\s*\{[\s\S]*?background-color\s*:\s*(#[0-9a-fA-F]{3,8})/.exec(appWxss);
    chk(!!cssDark && cssDark[1].toLowerCase() === maskDark[1].toLowerCase(),
      '遮罩深色色值 = .t-dark 的 --bg-page（' + maskDark[1] + ' vs ' + (cssDark ? cssDark[1] : '?') + '）');
    chk(!!cssLightBg && cssLightBg[1].toLowerCase() === maskDark[2].toLowerCase(),
      '遮罩浅色色值 = .t-light 的 background-color（' + maskDark[2] + ' vs ' + (cssLightBg ? cssLightBg[1] : '?') + '）');
  } else bad('读不出遮罩色值（nextTheme === "dark" ? "#xxx" : "#yyy"）');
  chk(auditMaskColor(navJs, darkBody, appWxss), '遮罩色一致性判据全过（auditMaskColor）');

  // ④ 定位铁律：fixed 祖先链不能有 filter/backdrop-filter/transform
  //    ⇒ 按钮与 overlay 必须是 .nav 的兄弟节点，不能是它的子节点
  const navInner = /<view class="nav[\s\S]*?\n<\/view>/.exec(navWxml);
  chk(!!navInner && navInner[0].indexOf('theme-btn') < 0 && navInner[0].indexOf('theme-reveal') < 0,
    '主题按钮与揭示层在 .nav **之外**（.nav 有 backdrop-filter，会让 fixed 退化成相对它定位）');
  // ⑤ 左上角主题切换按钮已移除（用户要求只保留「我的」页入口）；开关逻辑仍由 themeEnabled 控制
  chk(!/theme-btn/.test(navWxml) && !/\.theme-btn/.test(navWxss),
    'nav-bar 已移除左上角主题切换按钮（仅保留「我的」页入口；开关仍由 themeEnabled 控制）');
  chk(/themeEnabled:\s*DARK_MODE_ENABLED/.test(navJs),
    'nav-bar 的 themeEnabled 直接取 config.DARK_MODE_ENABLED（首帧即正确，不用等 attached 纠正）');
  chk(/require\('\.\.\/\.\.\/utils\/config'\)/.test(navJs), 'nav-bar 引了 utils/config（开关唯一来源）');
  // 按钮被隐藏时，即便有人从别处调 applyTheme 也不能生效（否则「按钮不显示、主题却被改掉」，最难查）
  chk(/if\s*\(!this\.data\.themeEnabled\)\s*return;/.test(navJs),
    'applyTheme 有开关守卫（防将来从别处调过来时悄悄改掉主题）');
}

/* ============================================================
 * ⑥ 行为仿真：真 require utils/theme.js，验三态语义
 * ============================================================ */
console.log('\n── ⑥ theme.js 行为（真模块 + 假 wx）');
/**
 * 在**内存**里编译一份 theme.js（绑定假 wx），返回其 exports + 操纵手柄。
 * 🔴 绝不用 new Function / 字符串拼 require 绕开模块 —— 用 Module._compile，
 *    与真require 的加载路径一致（能验出语法错、循环依赖等）。
 *
 * ⚠️🔴 必须挂到 **global.wx**：小程序模块里写的是裸 `wx.xxx`（自由变量），
 *    Node 里会去 global 上找 —— 只在 `g.wx` 上放一份的话模块拿到的是 undefined，
 *    而 theme.js 每个 wx 调用都包在 try/catch 里 ⇒ 全部静默吞掉，
 *    表现为「system 不跟系统 / setMode 不落库」这类**假失败**，极易误判成生产代码有 bug。
 *    （本门禁第一版就踩了这个：16 项红里有一半是它造成的。）
 */
function loadTheme(srcText, darkEnabled) {
  const store = {};
  const calls = [];
  /*
   * 🔴 真机 API 契约（2026-11-11 修「自动深色不跟随系统」）：
   *   `wx.getWindowInfo()` **只返回窗口尺寸，不含 theme**；theme 由
   *   `wx.getAppBaseInfo()` / `wx.getSystemInfoSync()` 在 darkmode:true 下返回。
   *   早先门禁把带 theme 的 sys 直接挂给 getWindowInfo ⇒ 伪造了字段，
   *   「getWindowInfo() 读不到 theme」这个线上 bug 永远测不出来（假绿）。
   */
  const sys = { theme: 'light', windowWidth: 375, windowHeight: 812 };
  const windowInfo = { windowWidth: 375, windowHeight: 812, statusBarHeight: 20, pixelRatio: 2 };
  const cbs = [];
  const prevWx = global.wx;
  /*
   * 让 `require('./config')` 拿到**指定**的开关值。
   * theme.js 是从 config 里解构 `DARK_MODE_ENABLED` 的，不注入的话沙盒只会拿到
   * config.js 里的当前值 ⇒ 「开」「关」两种形态没法同时验。
   * 做法：往 require.cache 里塞一个改造过的 config 模块（Module._compile 走真 require，
   * 会命中缓存），跑完在 restore() 里还原。
   */
  const prevCfg = require.cache[CONFIG_PATH];
  if (darkEnabled !== undefined) {
    const cfgMod = new Module(CONFIG_PATH, null);
    cfgMod.filename = CONFIG_PATH;
    cfgMod.loaded = true;
    cfgMod.exports = Object.assign({}, require(CONFIG_PATH), { DARK_MODE_ENABLED: darkEnabled });
    require.cache[CONFIG_PATH] = cfgMod;
  }
  global.wx = {
    getStorageSync(k) { return store[k]; },
    setStorageSync(k, v) { store[k] = v; calls.push(['set', k, v]); },
    getWindowInfo() { return windowInfo; },   // 真机：不含 theme
    getAppBaseInfo() { return sys; },
    getSystemInfoSync() { return sys; },
    onThemeChange(cb) { cbs.push(cb); }
  };
  const THEME_PATH = path.join(ROOT, 'miniprogram', 'utils', 'theme.js');
  const m = new Module('theme-fake');
  /*
   * 🔴 必须设 `filename`：模块里的 `require('./config')` 是先**解析**再查缓存的，
   *    而解析用的是 `module.filename` 的所在目录。不设的话假模块的 filename 是
   *    光秃秃的 'theme-fake' ⇒ './config' 解析不到任何地方 ⇒ MODULE_NOT_FOUND，
   *    上面那套 require.cache 注入也就永远不会命中。
   *    （theme.js 原先没有任何 require，所以第一版不设也能跑；加了 config 就必须设。）
   */
  m.filename = THEME_PATH;
  m.paths = Module._nodeModulePaths(path.dirname(THEME_PATH));
  m._compile(srcText, THEME_PATH);
  const g = {
    mod: m.exports,
    store, calls,
    /** 只改系统主题，不触发回调（测 getSystemTheme 的直读路径） */
    setSystem(t) { sys.theme = t; },
    /** 模拟系统主题变化（真机上由 wx.onThemeChange 回调） */
    systemChange(t) { sys.theme = t; cbs.forEach((cb) => cb({ theme: t })); },
    /** 还原 global.wx —— 必须还原，否则后续门禁/脚本看到一个假的全局 wx */
    restore() {
      if (prevWx === undefined) delete global.wx; else global.wx = prevWx;
      if (darkEnabled !== undefined) {
        if (prevCfg === undefined) delete require.cache[CONFIG_PATH];
        else require.cache[CONFIG_PATH] = prevCfg;
      }
    }
  };
  return g;
}
const themeSrc = read('miniprogram/utils/theme.js');
/* 🔴 注入开关 = **开**：下面这批断言（跟随系统 / 手动覆盖）只有在深色模式启用时才有意义。
 *    不注入的话，config 当前值是 false ⇒ resolve() 恒返回 light ⇒ 这些断言全红，
 *    而那不是 bug、是开关关着。所以这里显式要「开」的那份语义。 */
const T = loadTheme(themeSrc, true);
{
  // 前置断言：假 wx 真的挂上了（否则下面全是无意义的假失败）
  chk(global.wx && typeof global.wx.onThemeChange === 'function', '假 wx 已挂到 global.wx（模块里的裸 wx.xxx 才绑得上）');
  const th = T.mod;
  ['init', 'setMode', 'getMode', 'getResolved', 'themeClass', 'mount', 'unmount',
    'onThemeChange', 'offThemeChange', 'resync'].forEach((k) => {
    chk(typeof th[k] === 'function', 'theme.js 导出 ' + k + '()');
  });

  // 默认跟随系统
  T.setSystem('light');
  T.store.theme_mode = undefined;
  chk(th.init() === 'light', '默认 system + 系统浅色 ⇒ 解析为 light');
  chk(th.getMode() === 'system', '默认模式是 system（跟随系统）');
  chk(th.themeClass() === 't-light', '浅色 ⇒ t-light');

  // 系统切深色，system 模式下应跟随
  T.systemChange('dark');
  chk(th.getResolved() === 'dark', 'system 模式下系统切深色 ⇒ 解析为 dark');
  chk(th.themeClass() === 't-dark', '深色 ⇒ t-dark');

  // 手动覆盖后不再跟系统
  th.setMode('light');
  T.systemChange('dark');
  chk(th.getResolved() === 'light', '手动 light 后系统切深色也不变（手动覆盖优先）');
  chk(T.store.theme_mode === 'light', 'setMode 已落 storage');
  th.setMode('dark');
  T.systemChange('light');
  chk(th.getResolved() === 'dark', '手动 dark 后系统切浅色也不变');
  th.setMode('system');
  chk(th.getResolved() === 'light', '切回 system ⇒ 立即跟当前系统（light）');
  // mount / unmount：切主题时只通知还活着的页面
  const mkPage = () => {
    const p = { data: {}, sets: 0, setData(o) { Object.assign(this.data, o); this.sets += 1; } };
    return p;
  };
  const p1 = mkPage();
  th.mount(p1);
  // ⚠️ tClass 现在 = 主题类 + 动效降级类（theme.rootClass() 并入 motion.enabledClasses()，
  //    见 utils/motion.js 注释）。主题类始终在最前，故用 startsWith 校验「主题类已正确写入」，
  //    同时容纳后续追加的 .m-* 降级类（门禁设计随动效系统演进，严格 === 会误伤）。
  chk(p1.data.tClass.indexOf('t-light') === 0, 'mount 立刻把当前主题 class 写进页面');
  const p2 = mkPage();
  th.mount(p2);
  th.setMode('dark');
  chk(p1.data.tClass.indexOf('t-dark') === 0 && p2.data.tClass.indexOf('t-dark') === 0, '切主题时所有已挂载页面都更新');
  th.unmount(p1);
  const before = p1.sets;
  th.setMode('light');
  chk(p1.sets === before, 'unmount 之后不再 setData 到已销毁页面（否则泄漏 + 无效渲染）');
  chk(p2.data.tClass.indexOf('t-light') === 0, 'unmount 只摘自己那个，另一个仍正常');
  // 重复挂载幂等（热重载 / onLoad 重入不会注册两个 listener）
  const p3 = mkPage();
  th.mount(p3); th.mount(p3);
  const c3 = p3.sets;
  th.setMode('dark');
  const d3 = p3.sets - c3;
  chk(d3 === 1, '重复 mount 幂等（一次切换只 setData 一次，实得 ' + d3 + '）');
  th.unmount(p2); th.unmount(p3);
  // 白名单：非法模式必须回落而不是把 currentMode 写成脏值
  th.setMode('nope');
  chk(th.getMode() === 'nope' && th.themeClass() === 't-light',
    '非法模式 themeClass 仍返回合法 class（不会算出空 class 导致主题作用域整体失效）');
  th.setMode('system');
  T.restore();
}

/* ============================================================
 * ⑥c 真机 API 契约：冷启动「自动」必须按手机系统外观初始化（2026-11-11 用户报障）
 * ------------------------------------------------------------
 * 根因：`getSystemTheme()` 用 `wx.getWindowInfo()` 读 `.theme`，但该 API 不返回此字段，
 * 且 `|| wx.getSystemInfoSync()` 因短路永不执行 ⇒ 恒 'light' ⇒ 冷启动永远浅色。
 * 这里用「不含 theme 的 getWindowInfo + 系统深色」的假 wx 精确复现用户症状。
 * ============================================================ */
console.log('\n── ⑥c 真机 API 契约（自动模式跟随手机深色）');
{
  const Tsys = loadTheme(themeSrc, true);
  Tsys.setSystem('dark');
  Tsys.store.theme_mode = undefined;
  const initResolved = Tsys.mod.init();
  chk(initResolved === 'dark', '冷启动「自动」+ 系统深色 ⇒ 解析为 dark（修复前恒 light）', initResolved);
  chk(Tsys.mod.themeClass() === 't-dark', '冷启动首帧就挂 t-dark（不会先闪一下浅色）');
  chk(Tsys.mod.getSystemTheme() === 'dark', 'getSystemTheme() 读得到真机系统深色');
  Tsys.restore();

  // 回前台补偿：小程序在后台时用户改了系统外观，微信未必补发 onThemeChange
  const T4 = loadTheme(themeSrc, true);
  T4.setSystem('light');
  T4.store.theme_mode = undefined;
  T4.mod.init();
  T4.setSystem('dark');   // 直接改系统值、不触发回调（模拟事件丢失）
  chk(T4.mod.getResolved() === 'light', '回前台前 resolved 仍是旧值（事件丢失场景成立）');
  if (typeof T4.mod.resync === 'function') {
    const r = T4.mod.resync();
    chk(r === 'dark' && T4.mod.getResolved() === 'dark',
      'resync() 补核对系统主题 ⇒ 自动档重新变深（回前台兜底）', r);
    T4.mod.setMode('light');
    T4.setSystem('dark');
    chk(T4.mod.resync() === 'light', '手动档 resync 不覆盖用户选择');
  } else {
    chk(false, 'resync() 缺失 ⇒ 回前台无法纠正系统外观变化');
  }
  T4.restore();
  const appJs = read('miniprogram/app.js');
  chk(/onShow\([\s\S]{0,600}?theme\.resync\(/.test(appJs),
    'app.js onShow 调 theme.resync()（每次回前台重核对系统外观）');
}

/* ============================================================
 * ⑥b 开关**关闭**形态：必须锁浅色
 * ------------------------------------------------------------
 * 否则就是「藏了按钮、但手机处于深色模式时页面照样变深色」——
 * 而页面 wxss 还有 1000+ 处硬编码浅色没迁移，那正是要临时关闭的原因。
 * ============================================================ */
console.log('\n── ⑥b 开关关闭态（DARK_MODE_ENABLED=false ⇒ 一律浅色）');
{
  const Toff = loadTheme(themeSrc, false);
  const th = Toff.mod;
  Toff.setSystem('dark');          // 手机系统处于深色
  Toff.store.theme_mode = undefined;
  chk(th.init() === 'light', '关闭态：默认 system + 系统深色 ⇒ 仍解析为 light（不跟系统）');
  chk(th.themeClass() === 't-light', '关闭态：themeClass 恒 t-light');
  // 系统翻深色 ⇒ 仍不翻（这条走 onThemeChange 回调、**不经过 resolve()**，
  // 所以 theme.js 里必须**两处**都设守卫 —— 这里验的正是回调那处）
  Toff.systemChange('dark');
  chk(th.getResolved() === 'light', '关闭态：系统切深色也不跟随（回调里的守卫不能漏）');
  // 手动档即便被写成 dark 也必须是浅色 —— 防止「之前切到深色、藏了按钮后卡住」
  th.setMode('dark');
  chk(th.getResolved() === 'light', '关闭态：手动档为 dark 时解析值仍是 light（不会有人卡在深色里）');
  chk(th.themeClass() === 't-light', '关闭态：手动档为 dark 时 themeClass 仍 t-light');
  // 但落 storage 照常保留（改回开关即恢复用户原选择 —— 见 config 注释）
  chk(Toff.store.theme_mode === 'dark', '关闭态：setMode 仍落 storage（保留原选择，恢复开关即生效）');
  const p = { data: {}, sets: 0, setData(o) { Object.assign(this.data, o); this.sets += 1; } };
  th.mount(p);
  chk(p.data.tClass.indexOf('t-light') === 0, '关闭态：mount 写进页面的是 t-light');
  th.unmount(p);
  Toff.restore();
}

/* ============================================================
 * ⑦「我的」页的三态入口
 * ============================================================ */
console.log('\n── ⑦「我的」页外观设置项（二级页没有左上角按钮）');
{
  const js = stripComments(read('miniprogram/pages/mine/index.js'));
  const wxml = stripComments(read('miniprogram/pages/mine/index.wxml'));
  const wxss = stripComments(read('miniprogram/pages/mine/index.wxss'));
  chk(/themeSegs\s*:\s*\[/.test(js), 'mine 的 data 里有 themeSegs');
  ['system', 'light', 'dark'].forEach((k) => {
    chk(new RegExp("key\\s*:\\s*'" + k + "'").test(js), 'themeSegs 含 ' + k);
  });
  chk(/onThemePick\s*\(/.test(js), 'mine 有 onThemePick（点选切换）');
  chk(/nav\.applyTheme\(/.test(js) || /\.applyTheme\(/.test(js), 'mine 复用 nav-bar 的 applyTheme（动效与按钮一致，不硬切）');
  chk(/id="mnNav"/.test(wxml), 'mine 的 nav-bar 挂了 id（selectComponent 要靠它拿实例）');
  chk(/selectComponent\('#mnNav'\)/.test(js), 'mine 用 selectComponent 拿 nav-bar 实例');
  chk(/<segmented[^>]*bind:change="onThemePick"/.test(wxml), '外观控制用 segmented 组件并绑定 onThemePick');
  // 总开关闭合时整行不渲染（与 nav-bar 按钮同一开关，不能只藏一处）
  chk(/<view wx:if="\{\{themeEnabled\}\}" class="mn-theme st-item st-4">/.test(wxml),
    '外观行 wx:if="{{themeEnabled}}" 受同一开关控制（开关关闭时不渲染）');
  chk(/themeEnabled:\s*config\.DARK_MODE_ENABLED/.test(js),
    'mine 的 themeEnabled 取 config.DARK_MODE_ENABLED（与 nav-bar 同源）');
  chk(/value="\{\{themeMode\}\}"/.test(wxml), 'segmented 选中态按 value="{{themeMode}}" 绑定（与 themeMode 同步）');
  // 新写的样式必须走令牌
  chk(/\.mn-theme-label\s*\{[^}]*var\(--text-1\)/.test(wxss), '外观行标签走 var(--text-1)（深色下反色）');
  chk(/\.mn-theme\s*\{[^}]*var\(--glass-bg\)/.test(wxss), '外观行容器走 var(--glass-bg)（玻璃材质自动翻深色）');
  // segmented 组件自身的深色适配（外观控制现在用它）：选中文字 + 深色轨道都走令牌
  const segWxss = stripComments(read('miniprogram/components/segmented/index.wxss'));
  chk(/\.seg-item\.on\s*\{[^}]*var\(--text-1\)/.test(segWxss), 'segmented 选中文字走 var(--text-1)（深色下不写死深色文字）');
  chk(/\.seg\s*\{[^}]*background:\s*var\(--glass-bg/.test(segWxss),
    'segmented 轨道底色走 var(--glass-bg, 浅色兜底)（组件内 .t-dark 后代选择器不命中）');
  // 白名单：脏 key 不得把主题设成非法值
  chk(/key\s*!==\s*'system'\s*&&\s*key\s*!==\s*'light'\s*&&\s*key\s*!==\s*'dark'/.test(js),
    'onThemePick 对 e.detail.key 做了白名单校验（非法值回落）');
}

/* ============================================================
 * ⑧ 变异自证（全部在内存副本上做，绝不写盘）
 * ============================================================ */
console.log('\n── ⑧ 变异自证（内存副本，不落盘）');
{
  // 判据一：令牌集合对齐
  const missInDark = darkBody.replace(/--brand\s*:[^;]+;/, '');
  const D2 = tokensOf(missInDark);
  const L2 = tokensOf(lightBody);
  const gap = L2.filter((t) => D2.indexOf(t) < 0);
  chk(gap.length > 0, '变异 1：.t-dark 删掉一个令牌 → 集合比对报出缺口（' + gap.join(' / ') + '）');

  // 判据二：降级兜底的 .t-dark 覆盖
  const noDarkFallback = appWxss.replace(/\.t-dark \.card,\s*\.t-dark \.card-bordered\s*\{[^}]*\}/g, '');
  const p2 = auditFallback(noDarkFallback);
  chk(p2.length > 0, '变异 2：抽掉降级块的 .t-dark 覆盖 → 被抓住（' + (p2[0] || '').slice(0, 40) + '…）');
  chk(auditFallback(appWxss).length === 0, '好样本：源码原样无问题（不误报）');

  // 判据三：nav-bar bg 默认值写死（复用 ⑤ 的判据，不重写一遍 —— 两处判据写法不同就会「一处红一处绿」）
  // ⚠️ 锚点必须允许属性对象后面那个**尾逗号**（`value: '…' },`），漏了它就匹配不上 ⇒ 自证变假绿。
  const hardBg = navJs.replace(/bg:\s*\{\s*type:\s*String,\s*value:\s*'var\(--glass-bg-strong\)'\s*,?\s*\}/,
    "bg: { type: String, value: 'rgba(255,255,255,0.5)' },");
  chk(hardBg !== navJs, '变异 3 的锚点命中源码（锚点漂移 ⇒ 这一组自证是假的，先修锚点）');
  const hardProblems = auditNavBar(hardBg);
  chk(hardProblems.length > 0,
    '变异 3：nav-bar 的 bg 写死半透明白 → 被抓住（' + (hardProblems[0] || '') + '）');

  // 判据四：揭示动效换成 scale（几何变形）
  const scaleReveal = navWxml.replace(/clip-path:\s*circle\(\{\{revealR\}\}px at \{\{revealX\}\}px \{\{revealY\}\}px\)/,
    'transform: scale({{revealR}})');
  chk(!/clip-path:\s*circle\(/i.test(scaleReveal), '变异 4：揭示层改用 scale → 被抓住');

  // 判据五：theme.js 的 system 模式不跟系统
  // ⚠️ 必须变异 **onThemeChange 回调里那行赋值**，不能变异 resolve()：
  //    「系统主题变化」这条路径走的是回调（回调里直接给 resolved 赋值，**不经过 resolve()**），
  //    改 resolve() 对这条路径完全没有影响 —— 那样这组自证就是假绿。
  const noFollow = themeSrc.replace(
    /resolved\s*=\s*res\s*&&\s*res\.theme\s*===\s*'dark'\s*\?\s*'dark'\s*:\s*'light';/,
    'resolved = currentMode;');
  chk(noFollow !== themeSrc, '变异 5 的锚点命中源码（锚点漂移 ⇒ 这一组自证是假的，先修锚点）');
  // 🔴 必须显式注入「开关=开」：这条变异验的是「跟随系统」语义，
  //    开关关闭时 resolve() 恒返回 light ⇒ 坏样本与好样本都是 light，自证会变成**假绿**。
  const T2 = loadTheme(noFollow, true);
  T2.setSystem('light');
  T2.mod.init();
  T2.systemChange('dark');
  chk(T2.mod.getResolved() !== 'dark', '变异 5：system 模式不跟系统 → 行为仿真抓到（应为 dark）');
  T2.restore();
  const T3 = loadTheme(themeSrc, true);
  T3.setSystem('light');
  T3.mod.init();
  T3.systemChange('dark');
  chk(T3.mod.getResolved() === 'dark', '好样本：theme.js 原样会跟系统（不误报）');
  T3.restore();

  /* 变异 9：开关关闭时的「锁浅色」守卫被拿掉。
   * 这正是「藏了按钮但手机深色时照样变深色」的成因 —— 必须有一组自证钉住它。 */
  const noLock = themeSrc.replace(
    /if\s*\(!DARK_MODE_ENABLED\)\s*\{\s*resolved\s*=\s*'light';\s*return resolved;\s*\}/, '');
  chk(noLock !== themeSrc, '变异 9 的锚点命中源码（锚点漂移 ⇒ 这一组自证是假的，先修锚点）');
  const T9 = loadTheme(noLock, false);
  T9.setSystem('dark');
  T9.store.theme_mode = undefined;
  T9.mod.init();
  chk(T9.mod.getResolved() === 'dark', '变异 9：resolve() 去掉开关守卫 → 关闭态仍解析出 dark（被抓到）');
  T9.restore();

  /* 变异 9b：onThemeChange 回调里的开关守卫被拿掉。
   * 系统主题变化这条路径**不经过 resolve()**，守卫漏在这里同样会翻深色。 */
  const noCbLock = themeSrc.replace(
    /if\s*\(!DARK_MODE_ENABLED\)\s*return;\s*\n(\s*)\/\/ 仅「跟随系统」时才随系统翻转/, '$1// 仅「跟随系统」时才随系统翻转');
  chk(noCbLock !== themeSrc, '变异 9b 的锚点命中源码（锚点漂移 ⇒ 这一组自证是假的，先修锚点）');
  const T9b = loadTheme(noCbLock, false);
  T9b.setSystem('dark');
  T9b.store.theme_mode = undefined;
  T9b.mod.init();
  T9b.systemChange('dark');
  chk(T9b.mod.getResolved() === 'dark', '变异 9b：回调里的开关守卫被拿掉 → 系统切深色时仍会翻（被抓到）');
  T9b.restore();
  // 好样本：源码原样在关闭态下必须锁住浅色（不误报）
  const T9c = loadTheme(themeSrc, false);
  T9c.setSystem('dark');
  T9c.store.theme_mode = undefined;
  T9c.mod.init();
  T9c.systemChange('dark');
  T9c.mod.setMode('dark');
  chk(T9c.mod.getResolved() === 'light', '好样本：源码原样在关闭态锁住浅色（不误报）');
  T9c.restore();

  // 判据六：页面漏挂 tClass
  const mineWxml = read('miniprogram/pages/mine/index.wxml');
  const rootCls = rootClassOf(mineWxml);
  chk(!!rootCls && rootCls.indexOf('{{tClass}}') >= 0, '好样本：mine 根节点确实挂了 {{tClass}}');
  const dropped = mineWxml.replace(' {{tClass}}', '');
  const rc2 = rootClassOf(dropped);
  chk(rc2 && rc2.indexOf('{{tClass}}') < 0, '变异 6：拿掉 {{tClass}} → 根节点判据报缺失');

  // 判据七：揭示层 z-index 低于某个浮层（此时遮罩只盖页面、弹层浮在上面不变色）
  const lowZ = navWxss.replace(/(\.theme-reveal\s*\{[^}]*z-index:\s*)\d+/, '$1700');
  chk(lowZ !== navWxss, '变异 7 的锚点命中源码（锚点漂移 ⇒ 这一组自证是假的，先修锚点）');
  chk(revealZCovers(navWxss) && !revealZCovers(lowZ),
    '变异 7：揭示层 z-index 压到全仓最高浮层之下 → 被抓住');
  chk(revealZCovers(navWxss), '好样本：源码原样盖得住所有浮层（不误报）');

  // 判据八：遮罩色与 app.wxss 的底色脱钩（改了背景色它不跟着变 ⇒ 揭开时闪色差）
  const maskRe = /nextTheme\s*===\s*'dark'\s*\?\s*'(#[0-9a-fA-F]{3,8})'\s*:\s*'(#[0-9a-fa-fA-F]{3,8})'/;
  const drift = navJs.replace(maskRe, (m, d) => m.replace(d, '#123456'));
  chk(drift !== navJs, '变异 8 的锚点命中源码（锚点漂移 ⇒ 这一组自证是假的，先修锚点）');
  chk(!auditMaskColor(drift, darkBody, appWxss),
    '变异 8：遮罩深色色值与 --bg-page 脱钩 → 被抓住');
}

/* ============================================================
 * ⑨ 反向清单：不该出现的写法
 * ============================================================ */
console.log('\n── ⑨ 反向清单');
{
  // 主题 class 不能挂在 page 上（WXSS 的 page 不能选 class ⇒ 永不命中）
  chk(!/class="[^"]*\bpage\b[^"]*\bt-light\b/.test(appWxmlSafe('miniprogram/pages/mine/index.wxml')),
    '没有把 t-light/t-dark 写到 page 元素上（WXSS 选不中，等于没写）');
  chk(!/^\s*page\.t-(light|dark)/m.test(appWxss), 'app.wxss 没有 page.t-light / page.t-dark 选择器（page 不能选 class）');
  // 不许用 media (prefers-color-scheme) 做主方案：它跟 wx.onThemeChange 不是一回事，
  // 且小程序 webview 里对它的支持不稳；主方案必须是 JS 算出的 class。
  chk(!/prefers-color-scheme/.test(appWxss), 'app.wxss 不用 prefers-color-scheme 做主方案（以 JS 算出的 class 为准）');
}
function appWxmlSafe(p) { return stripComments(read(p)); }

/* ============================================================
 * ⑩ 课程色块：色值必须走令牌，不能是 JS 里写死的裸 hex
 * ------------------------------------------------------------
 * 事故背景（2026-11-04，用户报「课表色块比较亮」）：
 *   util.courseColor() 以前返回 '#D6E0FF' 这类裸 hex，被内联进
 *   `style="background:..."`。**内联样式的优先级高于 class 规则**，
 *   所以切深色时它不会翻 —— 整张课表仍是一片马卡龙色，在深色页上发光。
 *   一旦色板回到裸 hex，深色适配会**静默失效**（页面不报错，只是不黑），
 *   所以必须由门禁钉住形态：返回值只能是 `var(--co-N-xx, <浅色兜底>)`。
 */
console.log('\n── ⑩ 课程色块');
{
  const utilJs = stripComments(read('miniprogram/utils/util.js'));
  const board = (utilJs.match(/const COURSE_COLORS\s*=\s*\[[\s\S]*?\];/) || [''])[0];
  chk(!!board, 'util.js 有 COURSE_COLORS 色板（锚点命中）');
  chk(!/\b(bg|fg)\s*:\s*'#[0-9a-fA-F]{3,8}'/.test(board),
    '色板里没有裸 hex（裸 hex 内联后不随主题翻 ⇒ 深色下课表一片发光）');
  chk((board.match(/var\(--co-/g) || []).length >= 10, '5 组色号的 bg / fg 全部走 var(--co-N-*)');
  chk(/var\(--co-1-bg,\s*#[0-9a-fA-F]{3,8}\)/.test(board),
    'var() 带浅色兜底（首帧 tClass 未挂上时不至于全军透明）');

  // 令牌要两端都有 —— 缺一边 ⇒ 那一边的色块底色掉成透明
  const lightBody = braceBlock(appWxss, '.t-light') || '';
  const darkBody = braceBlock(appWxss, '.t-dark') || '';
  const need = ['--co-1-bg', '--co-1-fg', '--co-2-bg', '--co-3-bg', '--co-4-bg', '--co-5-bg', '--co-5-fg', '--co-p-bg', '--co-p-fg'];
  const missL = need.filter((t) => lightBody.indexOf(t) < 0);
  const missD = need.filter((t) => darkBody.indexOf(t) < 0);
  chk(!missL.length, '浅色作用域定义了全部课程色令牌' + (missL.length ? '（缺 ' + missL.join(',') + '）' : ''));
  chk(!missD.length, '深色作用域定义了全部课程色令牌' + (missD.length ? '（缺 ' + missD.join(',') + '）' : ''));

  // 课格：字色要下到块上（深色左侧色条靠 currentColor 取色），深色要真有一条色条
  const ttWxml = stripComments(read('miniprogram/pages/timetable/index.wxml'));
  chk(/style="background:\{\{co\.bg\}\};color:\{\{co\.fg\}\}/.test(ttWxml),
    '课格把 color 也下到块上（色条要用 currentColor，写到子节点上就取不到了）');
  const ttWxss = stripComments(read('miniprogram/pages/timetable/index.wxss'));
  chk(/\.t-dark \.tt-cell::before\s*\{/.test(ttWxss), '深色课格有 ::before 左侧色条');
  chk(/background:\s*currentColor/.test(ttWxss), '色条取 currentColor（与课名同色，不必逐色号写规则）');
  chk(!/\.t-dark \.tt-cell\s*\{[^}]*background:\s*#/.test(ttWxss),
    '深色课格块底没有写死 hex（真源在 --co-N-bg）');

  // 变异自证：把 var() 换回裸 hex，上面那条必须先红
  const mutated = board.replace("'var(--co-1-bg, #D6E0FF)'", "'#D6E0FF'");
  chk(mutated !== board, '变异锚点命中（锚点漂移 ⇒ 这一组自证是假的，先修锚点）');
  chk(/\b(bg|fg)\s*:\s*'#[0-9a-fA-F]{3,8}'/.test(mutated),
    '变异：色板里塞回一个裸 hex → 被「没有裸 hex」那条抓住');
}

/* ============================================================
 * ⑪ 浮层表面（弹层 / 对话框 / 底栏）—— 2026-11-04 用户报「各种弹层依旧是亮色」
 * ------------------------------------------------------------
 * 事故背景：bottom-sheet / dialog / custom-tab-bar 的面板底色一直是**硬编码白玻璃**
 *   `background: rgba(255,255,255,.72)`；而标题 `color: var(--text-1)` 会翻白。
 *   结果深色下是「白标题压浅灰板」——用户所说的半吊子适配。
 *   页面内容层早就令牌化了，所以漏的只是**底板**这三个组件。
 * 三条必须钉死的形态：
 *   ① 表面令牌在 .t-light / .t-dark **两端齐备**（缺一端 ⇒ 那一端 var() 掉成透明）；
 *   ② 组件里不许再出现裸 `background: rgba(255,255,255,…)`（必须走 var(..., 兜底)）；
 *   ③ tabBar 是**独立渲染树**，继承不到页面根的 .t-dark ⇒ 必须自己挂主题 class，
 *      并抵掉 .t-dark 自带的整屏极光背景（它是 fixed 底栏，不能画极光）。
 */
console.log('\n── ⑪ 浮层表面（弹层 / 对话框 / 底栏）');
{
  const lightBody = braceBlock(appWxss, '.t-light') || '';
  const darkBody = braceBlock(appWxss, '.t-dark') || '';
  const SURFACE = [
    '--sheet-bg', '--sheet-solid', '--sheet-edge', '--sheet-line', '--sheet-grab',
    '--dlg-bg', '--dlg-solid', '--dlg-edge', '--dlg-shadow',
    '--tabbar-bg', '--tabbar-solid', '--tabbar-edge', '--tabbar-shadow', '--tabbar-highlight'
  ];
  const missL = SURFACE.filter((t) => lightBody.indexOf(t + ':') < 0);
  const missD = SURFACE.filter((t) => darkBody.indexOf(t + ':') < 0);
  chk(!missL.length, '浅色作用域定义了全部浮层表面令牌' + (missL.length ? '（缺 ' + missL.join(',') + '）' : ''));
  chk(!missD.length, '深色作用域定义了全部浮层表面令牌' + (missD.length ? '（缺 ' + missD.join(',') + '）' : ''));
  // 深色底必须是深蓝黑近实心，不能还是一张亮玻璃
  const darkSheet = /--sheet-bg\s*:\s*rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(darkBody);
  chk(!!darkSheet && Number(darkSheet[1]) < 80 && Number(darkSheet[2]) < 80 && Number(darkSheet[3]) < 80,
    '深色弹层底是深蓝黑（不是白色 tint）—— 实测 RGB=' + (darkSheet ? darkSheet.slice(1, 4).join(',') : '?'));

  /* 裸白底检测：只认「background 的值直接以白 rgba 开头」，
     `var(--sheet-bg, rgba(255,255,255,.72))` 里的兜底不算（前面是逗号，不是冒号）。 */
  const bareWhite = (src) => /(^|[;{\s])background\s*:\s*rgba\(\s*255\s*,\s*255\s*,\s*255/m.test(src);
  const LAYERS = [
    'miniprogram/components/bottom-sheet/index.wxss',
    'miniprogram/components/dialog/index.wxss',
    'miniprogram/custom-tab-bar/index.wxss'
  ];
  LAYERS.forEach((p) => {
    const s = stripComments(read(p));
    const rel = p.replace('miniprogram/', '');
    chk(!bareWhite(s), rel + ' 没有裸白底（面板底色走 var(--…, 兜底)）');
    chk(/var\(--(sheet|dlg|tabbar)-/.test(s), rel + ' 引用了浮层表面令牌');
    chk(/var\(--bg-mask/.test(s) || /var\(--tabbar-/.test(s), rel + ' 遮罩/底栏也随主题翻色');
    // 两条降级路径（check-glass 已守，这里再钉一次令牌化后的形态）
    chk(/prefers-reduced-transparency[\s\S]{0,240}var\(--(sheet|dlg|tabbar)-solid/.test(s),
      rel + ' 的「降低透明度」降级也走实心令牌（不再写死白）');
  });

  // 分隔线 / 拖动条也不能漏
  const sheetWxss = stripComments(read('miniprogram/components/bottom-sheet/index.wxss'));
  chk(/border-bottom:\s*2rpx solid var\(--sheet-line/.test(sheetWxss), 'bottom-sheet 头部线走 --sheet-line');
  chk(/border-top:\s*2rpx solid var\(--sheet-line/.test(sheetWxss), 'bottom-sheet 底部线走 --sheet-line');
  chk(/var\(--sheet-grab/.test(sheetWxss), '拖动指示条走 --sheet-grab');

  /* tabBar：独立渲染树，必须自己挂主题；且要清掉 .t-dark 的极光背景副作用 */
  const tbJs = stripComments(read('miniprogram/custom-tab-bar/index.js'));
  const tbWxml = stripComments(read('miniprogram/custom-tab-bar/index.wxml'));
  const tbWxss2 = stripComments(read('miniprogram/custom-tab-bar/index.wxss'));
  /* 🔴 2026-11-15：这里原来只认 `theme.themeClass()`，而 check-dark-first-frame 只认
     `theme.rootClass()` —— 两条门禁互相打架，结果组件里同时写了两个 tClass 键（后者覆盖前者，
     重复键还把两个门禁都骗过去了）。正确做法是**两种写法都接受**：rootClass() 内部就是
     init() + themeClass() + 动效类，语义上是超集，且 theme.mount() 下发的正是 rootClass()。 */
  chk(/tClass:\s*theme\.(?:rootClass|themeClass)\(\)/.test(tbJs), 'tabBar data 有 tClass（独立渲染树继承不到页面根令牌）');
  chk(/theme\.mount\(this\)/.test(tbJs) && /theme\.unmount\(this\)/.test(tbJs),
    'tabBar 成对 mount/unmount（切主题跟随 + 销毁时不留死监听）');
  chk(/class="tabbar-wrap \{\{tClass\}\}"/.test(tbWxml), 'tabBar 根节点真的挂了 tClass');
  chk(/\.tabbar-wrap\.t-dark[\s\S]{0,180}background-image:\s*none/.test(tbWxss2),
    'tabBar 抵掉了 .t-dark 的极光背景（fixed 底栏不能画整屏渐变）');

  // 变异自证：任一处把 var() 换回裸白 → 「没有裸白底」必须判红
  const sample = '  .sheet-panel {\r\n  background: rgba(255, 255, 255, 0.72);\r\n  }\r\n';
  chk(bareWhite(sample), '变异：塞回裸白底 → 被「没有裸白底」抓住');
  chk(!bareWhite('  .sheet-panel { background: var(--sheet-bg, rgba(255, 255, 255, 0.72)); }'),
    '好样本：var() 里的浅色兜底不误报');
  chk(!bareWhite(sheetWxss), '好样本：当前 bottom-sheet 源码不误报');
}

/* ============================================================================
 * ⑫ 组件表面：week-switcher 日期卡 / segmented 轨道（2026-11-11 用户报障）
 * ------------------------------------------------------------
 * 用户原话：「深色模式，课程表、值日页上方的日期显示还是浅色」。
 * 两页共用的 <week-switcher> 把白玻璃写死在**组件自己的 wxss**，深色覆盖写成
 * `.t-dark .ws-card` 后代选择器；但 `.t-dark` 挂在**页面根节点**（组件外部），
 * 小程序组件样式隔离下祖先部分匹配不到 ⇒ 深色下日期卡仍是白底白描边。
 * 正解：组件内一律 `var(--token, 浅色兜底)`，靠 CSS 变量继承翻色
 *（与 nav-bar 的 bg / custom-tab-bar 的 --tabbar-* 同一范式）。
 * ========================================================================== */
console.log('\n── ⑫ 组件表面（日期卡 / 分段轨道）');
{
  const COMP = [
    { p: 'miniprogram/components/week-switcher/index.wxss', nodes: ['.ws-bubble', '.ws-card'], forbidDescendant: true },
    { p: 'miniprogram/components/segmented/index.wxss', nodes: ['.seg'], forbidDescendant: false }
  ];
  /* 只查「声明冒号后直接是白 rgba」：
     var(--token, rgba(255,255,255,.52)) 里的浅色兜底是合法且必要的（首帧 tClass 未挂上时用），
     前面是逗号不是冒号，不会被误报；box-shadow 里的白内高光同样允许写在 var 兜底里。 */
  const bareWhiteSurface = (src) =>
    /(^|[;{\s])(background|border(?:-color)?)\s*:\s*(1rpx\s+solid\s+)?rgba\(\s*255\s*,\s*255\s*,\s*255/im.test(src);
  COMP.forEach(({ p, nodes, forbidDescendant }) => {
    const s = stripComments(read(p));
    const rel = p.replace('miniprogram/', '');
    chk(!bareWhiteSurface(s), rel + ' 没有写死的白底 / 白描边 / 白内高光（表面走 var(--…, 兜底)）');
    nodes.forEach((n) => {
      const esc = n.replace('.', '\\.');
      const m = new RegExp(esc + '\\s*\\{([^}]*)\\}').exec(s);
      chk(!!m && /var\(--glass-/.test(m[1]), rel + ' ' + n + ' 表面走玻璃令牌（深色自动翻色）');
    });
    // week-switcher 的两页日期卡是本次报障主体：组件内绝不许再靠 `.t-dark <内部节点>` 翻色
    if (forbidDescendant) {
      chk(!/\.t-dark\s+\.(ws|seg|nav)-/.test(s),
        rel + ' 不再用组件内 `.t-dark <内部节点>` 后代选择器（页面根的 t-dark 跨组件不命中）');
    }
  });
  const ws = stripComments(read('miniprogram/components/week-switcher/index.wxss'));
  chk(/@supports not/.test(ws) && /prefers-reduced-transparency/.test(ws),
    'week-switcher 有「不支持模糊」与「降低透明度」两条降级路径');
  chk(/var\(--bg-card/.test(ws), 'week-switcher 降级底色走 --bg-card（深色不反白）');
  const appJson = read('miniprogram/app.json');
  chk(/"darkmode"\s*:\s*true/.test(appJson) && /"@navigationBarBackgroundColor"/.test(appJson),
    'app.json 原生条颜色用 @变量 引用 theme.json（darkmode 配置完整）');
  // 变异自证（内存字符串，不写盘）
  const bad = '  .ws-card {\r\n  background: rgba(255, 255, 255, 0.42);\r\n  }\r\n';
  chk(bareWhiteSurface(bad), '变异：塞回写死白底 → 「没有裸白表面」抓住');
  chk(!bareWhiteSurface('  .ws-card { background: var(--glass-bg-strong, rgba(255, 255, 255, 0.52)); }'),
    '好样本：var() 里的浅色兜底不误报');
  chk(!bareWhiteSurface(ws), '好样本：当前 week-switcher 源码不误报');

  /* ------------------------------------------------------------
   * 同族残留（2026-11-11）：segmented 选中胶囊 `.seg-ind` 基础是
   * `var(--bg-card)`（深色 #1C2027，比轨道还暗 ⇒ 读成「凹陷」），
   * 深色覆盖却写成组件内 `.t-dark .seg-ind`（祖先在页面根，跨组件不命中）。
   * 正解与 .seg 相同：专用令牌 --seg-ind，浅/深各一份，浅色值等于原值零变化。
   * ---------------------------------------------------------- */
  console.log('\n── ⑫b segmented 选中胶囊（深色不凹陷）');
  const seg = stripComments(read('miniprogram/components/segmented/index.wxss'));
  const appWxss = stripComments(read('miniprogram/app.wxss'));
  chk(/\.seg-ind\s*\{[^}]*background:\s*var\(--seg-ind/.test(seg),
    '.seg-ind 底色走 var(--seg-ind, 浅色兜底)（不靠组件内后代选择器翻色）');
  chk(!/\.t-dark\s+\.seg-ind/.test(seg),
    'segmented 不再有组件内 .t-dark .seg-ind 后代选择器（跨组件不命中）');
  chk((appWxss.match(/--seg-ind\s*:/g) || []).length >= 2,
    'app.wxss 的 .t-light / .t-dark 各定义一份 --seg-ind');
  const badInd = seg.replace(/var\(--seg-ind[^)]*\)/, 'var(--bg-card)');
  chk(badInd !== seg && !/\.seg-ind\s*\{[^}]*background:\s*var\(--seg-ind/.test(badInd),
    '变异：换回 --bg-card ⇒ 判据翻红（不是假绿）');
}

console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 深色模式体检全部通过'));
process.exit(failed ? 1 : 0);