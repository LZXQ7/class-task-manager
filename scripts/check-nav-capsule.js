#!/usr/bin/env node
/**
 * 导航胶囊避让审计（可复跑门禁）
 * ---------------------------------------------------------------------------
 * 小程序 `navigationStyle: "custom"` 之后，右上角胶囊仍由微信绘制，开发者拿不到它、
 * 也压不住它。凡是把按钮塞进导航栏插槽的页面，都存在「按钮钻进胶囊底下 / 压住居中标题」的风险 ——
 * 风险大小随机型（胶囊 left 不同）和插槽按钮数量/字数变化，**必须在多种机型上分别算**，
 * 不能只看自己那台。
 *
 * 本脚本不做截图，只做**几何判决**：把 nav-bar 的布局规则（88rpx 行高、96rpx 侧栏最小宽、
 * padRight 胶囊避让、.nav-title 绝对居中、.tt-nav-btn 字号与内边距）按真实 CSS 换算成 px，
 * 再对每个机型逐条比较，算出：
 *   ① 左插槽全部按钮是否越过居中标题左沿（横向）
 *   ② 右插槽全部按钮是否越过居中标题右沿（横向）
 *   ③ 右插槽内容是否越界压到胶囊（横向）
 *   ④ 导航行是否矮于胶囊（纵向：胶囊会探出导航行下沿）
 *
 * 🔴 2026-12-23 修（card#1115）：原 parsePage 在 slot="right" 内遇到**第一个 `</text>` 即截断**，
 *    只估算「校历」2 字，漏算「课程」与「冲突N」，产生假阴性漏报（真机上报重合）。
 *    现完整解析 slot="left" 与 slot="right" 内**全部 .tt-nav-btn 文本**并累加宽度，
 *    动态条件按最坏静态分支估、「冲突N」按最坏两位数字估，并补内存变异自证。
 *
 * 判据直接来自源码，所以**改了 nav-bar / 页面按钮样式后本脚本会自动跟着变**（见 NAV 常量表
 * 与 main() 里对 wxss 的实测覆盖）。若某个数字被写死而这里没同步，属于脚本自身失真。
 *
 * 用法：node scripts/check-nav-capsule.js [--json]
 * 退出码：0 全部通过；1 存在冲突（门禁判红）。
 */
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const MINI = path.join(ROOT, 'miniprogram');

/* ---------------- nav-bar 的布局常量（必须与组件源码一致） ----------------
 * ⚠️ 这些是**缺省值**：main() 会用 nav-bar/index.wxss、timetable/index.wxss 的实测值
 *    覆盖 sideMinRpx / bodyPadRpx 与按钮字号/内边距，避免改了 wxss 脚本还按老常量算
 *    ⇒ 判决与真机脱节、变异自证变成「拿好样本当坏样本」（见 MEMORY 铁律 M2）。
 */
const NAV = {
  bodyHRpx: 88,        // .nav-body 行高
  bodyPadRpx: 16,      // .nav-body 左右内边距
  sideMinRpx: 96,      // .nav-side 最小宽（2026-11-14 由 120 收窄，见 nav-bar/index.wxss）
  titleFontRpx: 34,    // .nav-title 字号
  btnFontRpx: 30,      // .tt-nav-btn 字号
  btnPadRpx: 12,       // .tt-nav-btn 左右内边距（单侧 rpx）
  capsuleGapPx: 2,     // padRight 视觉间隙
  capsuleVPadPx: 12,   // 导航行内胶囊上下留白（nav-bar 的 bodyHpx 推导同源）
  padFallbackPx: 99    // 取不到胶囊时的保守避让（app.js navMetrics）
};

/* ---------------- 真实机型胶囊度量（wx.getMenuButtonBoundingClientRect 实测值） ----------------
 * left/right/top/bottom 单位 px。安卓胶囊比 iOS 更宽、更靠内，是压力最大的档。
 */
const DEVICES = [
  { name: 'iPhone SE1 320',   w: 320, h: 568, sb: 20, cap: { left: 223, right: 310, top: 24, bottom: 56 } },
  { name: 'iPhone SE2 375',   w: 375, h: 667, sb: 20, cap: { left: 278, right: 365, top: 26, bottom: 58 } },
  { name: 'iPhone 13 375',    w: 375, h: 812, sb: 44, cap: { left: 278, right: 365, top: 48, bottom: 80 } },
  { name: 'iPhone 15 Pro 393',w: 393, h: 852, sb: 54, cap: { left: 296, right: 383, top: 58, bottom: 90 } },
  { name: 'iPhone ProMax 430',w: 430, h: 932, sb: 59, cap: { left: 333, right: 420, top: 63, bottom: 95 } },
  { name: 'Android 360',      w: 360, h: 780, sb: 24, cap: { left: 264, right: 357, top: 28, bottom: 60 } },
  { name: 'Android 393',      w: 393, h: 851, sb: 32, cap: { left: 293, right: 386, top: 36, bottom: 68 } },
  { name: 'Android 412',      w: 412, h: 915, sb: 28, cap: { left: 312, right: 405, top: 32, bottom: 64 } },
  { name: '折叠屏展开 690',   w: 690, h: 812, sb: 30, cap: { left: 593, right: 680, top: 34, bottom: 66 } },
  { name: 'iPad 768',         w: 768, h: 1024,sb: 24, cap: { left: 671, right: 758, top: 28, bottom: 60 } }
];

/* ---------------- 抓页面：标题 + 左/右插槽全部按钮 ---------------- */
function listPages() {
  const mp = require('./lib/mp-paths');
  const appJson = fs.readFileSync(path.join(MINI, 'app.json'), 'utf8');
  return mp.allAppPages(appJson)
    .map((p) => path.join(MINI, p + '.wxml'))
    .filter((f) => fs.existsSync(f));
}

/** 截出插槽容器的内部内容：从 slot="left|right" 所在开标签之后到同名闭合标签 */
function extractSlot(inner, name) {
  const at = inner.indexOf('slot="' + name + '"');
  if (at < 0) return null;
  const lt = inner.lastIndexOf('<', at);
  const open = inner.slice(lt, inner.indexOf('>', at) + 1);
  const tm = /^<([a-zA-Z][\w-]*)/.exec(open);
  if (!tm) return null;
  const body = inner.slice(inner.indexOf('>', at) + 1);
  const end = body.search(new RegExp('</' + tm[1] + '>'));
  return end >= 0 ? body.slice(0, end) : body;
}

/** 完整抓取插槽内全部 .tt-nav-btn 文本（不再在第一个 </text> 处截断） */
function parseSlotButtons(slotBody) {
  if (!slotBody) return [];
  const btns = [];
  const re = /<text\b([^>]*)>([\s\S]*?)<\/text>/g;
  let m;
  while ((m = re.exec(slotBody))) {
    const attrs = m[1] || '';
    if (!/class="[^"]*\btt-nav-btn\b/.test(attrs)) continue;
    let txt = m[2].replace(/<!--[\s\S]*?-->/g, '');
    // {{三元}} 取最长静态分支；纯计数表达式（如 {{conflictCount}}）按最坏两位数估
    txt = txt.replace(/\{\{([^}]*)\}\}/g, (_, e) => {
      const br = (e.match(/'[^']*'|"[^"]*"/g) || []).map(s => s.slice(1, -1))
        .sort((a, b) => b.length - a.length);
      return br.length ? br[0] : '99';
    });
    const words = txt.replace(/<[^>]*>/g, '').trim();
    if (words) btns.push(words);
  }
  return btns;
}

function parsePage(file) {
  const src = fs.readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const rel = path.relative(MINI, file).replace(/\\/g, '/');
  const bars = [];
  const re = /<nav-bar\b([\s\S]*?)(\/>|>([\s\S]*?)<\/nav-bar>)/g;
  let m;
  while ((m = re.exec(src))) {
    const attrs = m[1] || '';
    const inner = m[3] || '';
    const tm = /title="([^"]*)"/.exec(attrs);
    const raw = tm ? tm[1] : '';
    // 纯静态标题才算（含 {{}} 的是动态：取最长的静态分支做最坏估计）
    let title = raw;
    if (/\{\{/.test(raw)) {
      const branches = raw.match(/[^{}|]+/g) || [];
      title = branches.map(s => s.trim()).filter(Boolean)
        .sort((a, b) => b.length - a.length)[0] || '';
    }
    const leftBtns = parseSlotButtons(extractSlot(inner, 'left'));
    const rightBtns = parseSlotButtons(extractSlot(inner, 'right'));
    bars.push({ title, leftBtns, rightBtns, hasLeft: leftBtns.length > 0, hasRight: rightBtns.length > 0 });
  }
  return { rel, bars };
}

/* ---------------- 几何判决 ---------------- */
const rpx = (v, w) => v * w / 750;
const btnW = (text, w) => Array.from(text).length * rpx(NAV.btnFontRpx, w) + rpx(2 * NAV.btnPadRpx, w);

function judge(dev, page) {
  const { w, sb, cap } = dev;
  // nav-bar 的 padRight：右插槽内容整体左移出胶囊区
  const padRight = Math.round(w - cap.left) + NAV.capsuleGapPx;
  const capH = cap.bottom - cap.top;
  // nav-bar 的 bodyHpx 规则：88rpx 与「胶囊高 + 上下各 6px」取大者
  const bodyH = Math.max(rpx(NAV.bodyHRpx, w), capH + NAV.capsuleVPadPx);
  const sideMin = rpx(NAV.sideMinRpx, w);
  const titleW = Array.from(page.title).length * rpx(NAV.titleFontRpx, w);
  const titleLeft = w / 2 - titleW / 2;
  const titleRight = w / 2 + titleW / 2;
  const bodyPad = rpx(NAV.bodyPadRpx, w);

  const res = { vertGap: bodyH - (cap.bottom - sb), leftOverlap: 0, rightOverlap: 0, capHit: 0 };
  if (page.hasLeft) {
    const leftW = Math.max(sideMin, page.leftBtns.reduce((s, t) => s + btnW(t, w), 0));
    res.leftRight = bodyPad + leftW;
    res.leftOverlap = Math.max(0, res.leftRight - titleLeft);
  } else res.leftRight = null;

  if (page.hasRight) {
    const rightW = Math.max(sideMin, page.rightBtns.reduce((s, t) => s + btnW(t, w), 0));
    res.contentRight = w - padRight;
    res.slotLeft = res.contentRight - rightW;
    // ① 胶囊左沿 = cap.left；插槽内容右边界不得越过它
    res.capHit = Math.max(0, res.contentRight - cap.left);
    // ② 标题文字右沿（居中）不得被右插槽覆盖
    res.rightOverlap = Math.max(0, titleRight - res.slotLeft);
  } else { res.slotLeft = null; res.contentRight = null; }
  res.titleLeft = titleLeft;
  res.titleRight = titleRight;
  return res;
}

/* ---------------- 内存变异自证（不放回原重合布局就必红） ----------------
 * 用真实解析出的页面对象在内存中做变异，绝不落盘；至少一条判红才算自证成立。
 */
function mutationProof(pages) {
  const tt = pages.find(p => /pages\/timetable\/index\.wxml/.test(p.file) && p.hasLeft);
  const checks = [];
  const countRed = (p) => DEVICES.reduce((n, d) => {
    const r = judge(d, p);
    return n + ((r.leftOverlap > 0 || r.rightOverlap > 0 || r.capHit > 0 || r.vertGap < 0) ? 1 : 0);
  }, 0);
  if (!tt) return [{ name: '定位课表左插槽页面', ok: false, red: 0 }];

  // 变异1：把三枚按钮放回原右插槽 + 旧 padding 16rpx（原重合布局）⇒ 必红
  const oldBtnPad = NAV.btnPadRpx;
  const orig = { ...tt, hasLeft: false, leftBtns: [], hasRight: true, rightBtns: ['校历', '课程', '冲突99'] };
  NAV.btnPadRpx = 16;
  const red1 = countRed(orig);
  NAV.btnPadRpx = oldBtnPad;
  checks.push({ name: '放回原右插槽重合布局（旧 padding 16rpx）必判红', ok: red1 > 0, red: red1 });

  // 变异2：放宽左插槽按钮 padding 使撞标题 ⇒ 必红
  NAV.btnPadRpx = 28;
  const red2 = countRed(tt);
  NAV.btnPadRpx = oldBtnPad;
  checks.push({ name: '左插槽按钮 padding 放宽至 28rpx 撞标题必判红', ok: red2 > 0, red: red2 });

  // 变异3：反证原假阴性解析（只估「校历」2 字）对原重合布局误判绿 ⇒ 证明旧解析漏报
  const fakeOld = { ...orig, rightBtns: ['校历'] };
  NAV.btnPadRpx = 16;
  const red3 = countRed(fakeOld);
  NAV.btnPadRpx = oldBtnPad;
  checks.push({ name: '旧「首个 </text> 截断」解析对原布局误判绿（反证假阴性）', ok: red3 === 0, red: red3 });

  return checks;
}

function main() {
  const asJson = process.argv.includes('--json');

  /* ---------------- 源码契约（防止「几何算过了但代码改回去了」） ---------------- */
  const navJs = fs.readFileSync(path.join(MINI, 'components/nav-bar/index.js'), 'utf8');
  const navXml = fs.readFileSync(path.join(MINI, 'components/nav-bar/index.wxml'), 'utf8');
  const navWxss = fs.readFileSync(path.join(MINI, 'components/nav-bar/index.wxss'), 'utf8');
  const ttWxss = fs.readFileSync(path.join(MINI, 'pages/timetable/index.wxss'), 'utf8');
  const appJs = fs.readFileSync(path.join(MINI, 'app.js'), 'utf8');

  const contract = [];
  const ck = (name, cond, hint) => contract.push({ name, ok: !!cond, hint });

  ck('nav-bar 按胶囊高度推导导航行高', /capH\s*\+\s*12/.test(navJs) && /bodyHpx/.test(navJs),
    'nav-body 应取 max(88rpx, 胶囊高 + 12px)');
  ck('nav-bar 的 wxml 真的用了 bodyHpx', /bodyHpx\s*\?\s*bodyHpx\s*\+\s*'px'/.test(navXml),
    'wxml 的 height 仍需回落 88rpx，否则大屏会被 px 固化');
  ck('占位块高度与导航行同步', /nav-placeholder[\s\S]{0,200}bodyHpx/.test(navXml),
    '占位块不同步 → 正文被顶错高度');
  ck('.nav-side 最小宽为 ' + NAV.sideMinRpx + 'rpx', new RegExp('min-width:\\s*' + NAV.sideMinRpx + 'rpx').test(navWxss),
    '收窄侧栏是为了给居中标题让位');
  ck('取不到胶囊时 padRight 有兜底（不给 0）', new RegExp('padRight\\s*=\\s*' + NAV.padFallbackPx).test(appJs),
    '0 的语义是「不避让」，会让右插槽直接钻进胶囊');
  ck('兜底值不进缓存（真值仍会重试）', /if\s*\(!valid\)\s*padRight\s*=/.test(appJs) && /if\s*\(valid\)\s*g\._navMetrics\s*=/.test(appJs),
    '把估算值缓存下来会把错误位置锁死一整个生命周期');
  const ttWxml = fs.readFileSync(path.join(MINI, 'pages/timetable/index.wxml'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  ck('课表三枚导航按钮收进空闲左插槽', /slot="left"\s+class="tt-nav-left"/.test(ttWxml) && !/slot="right"/.test(ttWxml),
    '右侧被胶囊 padRight 挤占，三枚按钮必须走左插槽避让');

  const contractBad = contract.filter(c => !c.ok);

  /* 用 wxss 实测值覆盖缺省常量：改了源码，几何判决立刻跟着变 */
  const sideMinM = /\.nav-side\s*\{[^}]*?min-width:\s*([\d.]+)rpx/.exec(navWxss);
  if (sideMinM) NAV.sideMinRpx = parseFloat(sideMinM[1]);
  const bodyPadM = /\.nav-body\s*\{[^}]*?padding:\s*0\s+([\d.]+)rpx/.exec(navWxss);
  if (bodyPadM) NAV.bodyPadRpx = parseFloat(bodyPadM[1]);
  const btnFontM = /\.tt-nav-btn\s*\{[^}]*?font-size:\s*([\d.]+)rpx/.exec(ttWxss);
  if (btnFontM) NAV.btnFontRpx = parseFloat(btnFontM[1]);
  const btnPadM = /\.tt-nav-btn\s*\{[^}]*?padding:\s*0\s+([\d.]+)rpx/.exec(ttWxss);
  if (btnPadM) NAV.btnPadRpx = parseFloat(btnPadM[1]);

  const rows = [];
  const parsed = listPages().flatMap(f => {
    const p = parsePage(f);
    return p.bars.map(b => Object.assign({ file: p.rel }, b));
  });

  /* 插槽白名单：新增一处必须在这里登记 —— 登记动作本身就是「算过几何」的确认 */
  const LEFT_SLOT_ALLOW = { 'pages/timetable/index.wxml': 1 };
  const RIGHT_SLOT_ALLOW = {};
  const usedLeft = {}, usedRight = {};
  for (const p of parsed) {
    if (p.hasLeft) usedLeft[p.file] = (usedLeft[p.file] || 0) + 1;
    if (p.hasRight) usedRight[p.file] = (usedRight[p.file] || 0) + 1;
  }
  const diff = (used, allow) => ({
    unlisted: Object.keys(used).filter(k => !allow[k]),
    overQuota: Object.keys(allow).filter(k => (used[k] || 0) > allow[k])
  });
  const dLeft = diff(usedLeft, LEFT_SLOT_ALLOW), dRight = diff(usedRight, RIGHT_SLOT_ALLOW);

  let red = 0;
  for (const p of parsed) {
    if (!/pages\//.test(p.file)) continue;
    for (const dev of DEVICES) {
      const r = judge(dev, p);
      const bad = (r.capHit > 0) || (r.leftOverlap > 0) || (r.rightOverlap > 0) || (r.vertGap < 0);
      if (bad) red++;
      rows.push({ page: p.file, title: p.title, left: p.leftBtns.join(''), right: p.rightBtns.join(''), dev: dev.name, bad, ...r });
    }
  }
  const proofs = mutationProof(parsed);

  if (asJson) {
    const bad = rows.filter(r => r.bad);
    console.log(JSON.stringify({ total: rows.length, red, contractBad, dLeft, dRight, proofs, bad }, null, 2));
    const bad2 = contractBad.length + dLeft.unlisted.length + dLeft.overQuota.length + dRight.unlisted.length + dRight.overQuota.length
      + proofs.filter(p => !p.ok).length;
    return process.exit((red || bad2) ? 1 : 0);
  }

  // 只打印「有插槽的页面」和「纵向不适配的机型」，其余静默通过
  const withSlot = rows.filter(r => r.leftRight !== null || r.slotLeft !== null);
  if (!withSlot.length) {
    console.log('[nav-capsule] 无页面使用导航插槽 —— 横向无冲突面');
  } else {
    console.log('[nav-capsule] 插槽横向判决（负 = 安全余量，正 = 冲突 px）');
    console.log('页面'.padEnd(34) + '机型'.padEnd(18) + '标题'.padEnd(10) + '标题左沿  左插槽右沿 标题右沿  右插槽左沿 标题重叠  胶囊压入');
    for (const r of withSlot) {
      const overlap = Math.max(r.leftOverlap, r.rightOverlap);
      const flag = r.bad ? ' ✗' : '';
      console.log(
        r.page.padEnd(34) + r.dev.padEnd(18) + (r.title || '-').padEnd(10) +
        String(Math.round(r.titleLeft)).padEnd(10) + String(r.leftRight === null ? '-' : Math.round(r.leftRight)).padEnd(12) +
        String(Math.round(r.titleRight)).padEnd(10) + String(r.slotLeft === null ? '-' : Math.round(r.slotLeft)).padEnd(12) +
        String(Math.round(overlap)).padEnd(10) + String(Math.round(r.capHit)) + flag
      );
    }
  }

  const vt = rows.filter(r => r.vertGap < 0);
  if (vt.length) {
    console.log('\n[nav-capsule] 纵向：导航行矮于胶囊');
    for (const r of vt) console.log('  ' + r.dev + ' 行高缺口=' + Math.round(r.vertGap) + 'px');
  }

  console.log('\n[nav-capsule] 源码契约');
  for (const c of contract) console.log('  ' + (c.ok ? 'OK  ' : 'FAIL') + ' ' + c.name + (c.ok ? '' : '  → ' + c.hint));
  console.log('\n[nav-capsule] 内存变异自证');
  for (const p of proofs) console.log('  ' + (p.ok ? 'OK  ' : 'FAIL') + ' ' + p.name + '（红 ' + p.red + '/' + DEVICES.length + '）');

  let bad2 = contractBad.length + proofs.filter(p => !p.ok).length;
  for (const [label, d] of [['左', dLeft], ['右', dRight]]) {
    if (d.unlisted.length) {
      console.log('\n[nav-capsule] ✗ 有页面新增了导航' + label + '插槽但未在白名单登记：');
      for (const k of d.unlisted) console.log('  ' + k + ' —— 先在 ' + label + '白名单登记并确认几何判决通过');
      bad2 += d.unlisted.length;
    }
    if (d.overQuota.length) {
      console.log('\n[nav-capsule] ✗ ' + label + '插槽数量超过登记值：' + d.overQuota.join(', '));
      bad2 += d.overQuota.length;
    }
  }

  console.log('\n[nav-capsule] ' + (red || bad2 ? '✗ ' + (red + bad2) + ' 项问题' : '✓ 全部机型通过')
    + '（共 ' + rows.length + ' 组判决）');
  process.exit((red || bad2) ? 1 : 0);
}

main();
