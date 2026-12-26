/**
 * 门禁：「弹线落点」底部导航栏（v1.0.9.82 改版，前身 v0.7.14 液态 Tab 指示器，第 32 个门禁）
 * ------------------------------------------------------------
 * 背景：用户要求底部导航栏改版为「弹线落点」——切换 Tab 时底部出现弹性红色曲线，
 *   像橡皮筋从旧选中格弹到新选中格（先拉伸再回弹），末端落点小圆点轻微弹跳震动；
 *   浅色悬浮圆角胶囊 + 线性图标，简约干净。
 *
 * 为什么值得上门禁：
 *   · 两拍（stretch → settle）靠 setTimeout 接力，时长写在 JS（IND_MS）、
 *     节奏写在 CSS（.tab-ind.stretch 的 .14s）—— 改一处忘另一处不会报错，
 *     只是回弹手感对不上；
 *   · 「先拉伸再回弹」的命门是 settle 用 overshoot 曲线（第二控制点 >1），
 *     stretch 拍 width 覆盖 from→to 全跨距 + 预冲，settle 拍收拢回落点格 ——
 *     谁把它改回匀速平移，橡皮筋手感就没了，静态看不出来；
 *   · 落点圆点必须靠 @keyframes（挂 .settle 类即播），不能用 CSS transition
 *     —— 真机切换是换实例、无 0→1 跃迁，transition 根本不播（M3 静默失败）；
 *   · 弹线节点必须在 tab-item 之前（天然垫底）；切失败回退必须连弹线一起归位；
 *   · 胶囊几何（占位 98rpx / 左右内缩 85rpx / TABBAR_LIFT_PX=32）与全站 6 处让位
 *     一字不动，少改一处就是悬浮按钮被压住 / 弹层底部被遮。
 *
 * 自证：① 完整链路（离场实例不起拍 → 落地页预置到起点格 → 消费交接播三拍，
 *       stretch 拍 width 覆盖 from→to + 预冲、settle 拍收拢回落点格并挂弹跳）；
 *       ② 几何：落点格内居中、覆盖本格中心、拉伸覆盖全跨距且不越出胶囊内容宽；
 *       ③ 内存变异自证（撤弹线/圆点、恢复蓝色遮罩、去回弹、去交接均必红，M2）。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

let failed = 0;
const ok = m => console.log('  ✓ ' + m);
const bad = m => { failed++; console.log('  ✗ ' + m); };
const has = (s, re, msg) => (re.test(s) ? ok(msg) : bad(msg));

/** 剥注释：注释里提到的类名/数值不能算数（本项目踩过两次误报） */
const stripComments = (t) => t.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

const wxml = stripComments(read('miniprogram/custom-tab-bar/index.wxml'));
const wxss = stripComments(read('miniprogram/custom-tab-bar/index.wxss'));
const js = read('miniprogram/custom-tab-bar/index.js');

/* ============================================================
 * ① wxml：弹线落点节点 + 位置（tab-item 之前 = 垫底）
 * ============================================================ */
console.log('── ① wxml 结构');
has(wxml, /class="tab-track"\s*\/>/, '通长轨线节点 .tab-track 在位（贯穿整排 5 个 Tab，v1.0.9.83）');
const trackPos = wxml.indexOf('tab-track');
const indPos0 = wxml.indexOf('tab-ind');
if (trackPos >= 0 && indPos0 >= 0 && trackPos < indPos0) ok('通长轨线在 .tab-ind 之前（DOM 顺序垫底，红色弧线叠在轨线上滑动）');
else bad('通长轨线必须在 .tab-ind 之前（否则盖住红色弹性弧线）');
has(wxml, /class="tab-ind \{\{indCls\}\}"/, '弹线容器 class 绑定 indCls（两拍换速）');
has(wxml, /left:\{\{indLeft\}\}rpx;width:\{\{indWidth\}\}rpx/, '弹线 left/width 由 JS 下发（rpx）');
has(wxml, /class="tab-ind[^"]*"[\s\S]*?class="tab-elastic-line"/, '弹线容器内嵌弹性红色弧线 .tab-elastic-line');
has(wxml, /class="tab-elastic-line"[\s\S]*?class="tab-landing-dot"/, '落点小圆点 .tab-landing-dot 位于弧线之后（同帧叠放）');
const indPos = wxml.indexOf('tab-ind');
const itemPos = wxml.indexOf('tab-item');
if (indPos >= 0 && itemPos >= 0 && indPos < itemPos) ok('弹线容器在 tab-item 之前（DOM 顺序垫底，不遮图标）');
else bad('弹线容器必须在 tab-item 之前（挪到后面会盖住图标）');

/* ============================================================
 * ② wxss：两拍节奏 + 弹簧回弹 + 落点圆点 + 配色 + 层级 + reduced-motion
 * ============================================================ */
console.log('\n── ② wxss 节奏与视觉');
has(wxss, /\.tab-ind\s*\{[^}]*position:\s*absolute/, '.tab-ind 绝对定位（不占布局，文字/命中区不动）');
has(wxss, /\.tab-ind\.stretch\s*\{[^}]*transition:\s*left[^}]*width/, '.stretch 同时声明 left/width 过渡（橡皮筋拉伸）');
has(wxss, /\.tab-ind\.settle\s*\{[^}]*transition:\s*left[^}]*width/, '.settle 同时过渡 left 与 width（收拢落位）');
// 回弹命门：settle 的 left 过渡曲线 y1（第二个数）必须 >1（overshoot）；stretch 不许 overshoot
// ⚠️ 必须显式锁定 left 过渡那一条 cubic-bezier —— 用 `[^}]*cubic-bezier(...)` 贪婪匹配会取到 width 那条，
//    只改 left 曲线时产生假绿（M2），故非贪婪 + 锚定 `left <t>s cubic-bezier(...)`。
const settleBez = (/\.tab-ind\.settle\s*\{[^}]*?left\s+\.?[\d.]+s\s+cubic-bezier\(([^)]*)\)/.exec(wxss) || [])[1] || '';
const settleParts = settleBez.split(',').map(Number);
if (settleParts.length === 4 && settleParts[1] > 1 && settleParts[3] <= 1) {
  ok('.settle 用 overshoot 回弹曲线（cubic-bezier(' + settleBez + ')，y1 >1 越过再落回）');
} else bad('.settle 曲线没有 overshoot（回弹消失）：cubic-bezier(' + settleBez + ')');
const stretchBez = (/\.tab-ind\.stretch\s*\{[^}]*?left\s+\.?[\d.]+s\s+cubic-bezier\(([^)]*)\)/.exec(wxss) || [])[1] || '';
const stretchParts = stretchBez.split(',').map(Number);
if (stretchParts.length === 4 && stretchParts[1] <= 1 && stretchParts[3] <= 1) ok('.stretch 用加速曲线（先慢后快，像被目标吸过去）');
else bad('.stretch 曲线不应带 overshoot（拉长段回弹会抖）');
if (settleBez !== stretchBez) ok('两拍曲线不同（形成「先拉伸再回弹」轮廓）');
else bad('两拍曲线相同（无法形成「先拉伸再回弹」轮廓）');
// stretch 拍时长与 JS IND_MS 一致（⚠️ CSS .14s 的换算：Number('0.' + '14') * 1000）
const stretchRaw = (/\.tab-ind\.stretch\s*\{[^}]*left\s+\.?([\d.]+)s/.exec(wxss) || [])[1];
const stretchMs = stretchRaw ? Math.round(Number('0.' + String(stretchRaw).replace(/^0?\./, '')) * 1000) : 0;
if (stretchMs === 140) ok('.stretch 时长 140ms（与 JS IND_MS 一致）');
else bad('.stretch 时长应为 140ms（与 JS IND_MS 一致），实得 ' + stretchMs + 'ms');
has(wxss, /\.tabbar\s*\{[^}]*position:\s*relative/, '.tabbar 是定位基准（弹线随 tabBar 而不随视口）');
has(wxss, /\.tab-item\s*\{[^}]*z-index:\s*1/, 'tab-item 抬到 z-index:1（内容永远在弹线之上）');
has(wxss, /prefers-reduced-motion[\s\S]{0,260}?\.tab-ind\.stretch/, '尊重 prefers-reduced-motion');
has(wxss, /prefers-reduced-motion[\s\S]{0,400}?\.tab-ind\.settle \.tab-landing-dot/, 'reduced-motion 关闭落点圆点弹跳动画');

// 三处硬铁律（都对应 2026-09-26 用户截图里的真实故障）
has(wxss, /\.tab-ind\s*\{[^}]*top:\s*0[;\s}]/, '.tab-ind top:0（从胶囊顶边起，不留上方空白）');
has(wxss, /\.tab-ind\s*\{[^}]*bottom:\s*0[;\s}]/, '.tab-ind bottom:0（铺满胶囊高度，与底栏等高）');
if (!/\.tab-ind\s*\{[^}]*height\s*:/.test(wxss)) ok('.tab-ind 没有写死 height（等高由 top/bottom 决定，胶囊改高不会再留空白）');
else bad('.tab-ind 写死了 height —— 胶囊高度一变就会重新出现「上方空白」');
if (/\.tab-ind\s*\{[^}]*border-radius:\s*46rpx/.test(wxss)) ok('.tab-ind 圆角 46rpx = 胶囊半径（四角同心，不顶出圆角）');
else bad('.tab-ind 圆角应与胶囊半径一致（46rpx）');
has(wxss, /\.tab-item\s*\{[^}]*justify-content:\s*center/, '.tab-item 垂直居中（消除「上方有空白」的不对称留白）');
if (!/\.tab-item\s*\{[^}]*padding-top/.test(wxss)) ok('.tab-item 没有 padding-top 下压内容（改用居中）');
else bad('.tab-item 仍有 padding-top，会把内容下压成不对称留白');
// 胶囊左右内缩量必须与 JS 的 SIDE_RPX 一致（否则弹线整条偏移）
// ⚠️ 第二个值可能写成无单位的 `0`（`margin: 0 0 8rpx`），所以单位要可选
const sideM = (/\.tabbar\s*\{[^}]*margin:\s*0\s+(\d+)(?:rpx)?\s/.exec(wxss) || [])[1];
const sideJs = Number((/SIDE_RPX\s*=\s*(\d+)/.exec(js) || [])[1]);
if (sideM !== undefined && !Number.isNaN(sideJs) && Number(sideM) === sideJs) ok('胶囊左右内缩 JS(' + sideJs + 'rpx)/CSS(' + sideM + 'rpx) 一致');
else bad('胶囊左右内缩 JS(' + sideJs + 'rpx) 与 CSS(' + sideM + 'rpx) 不一致 —— 弹线会整条偏移');

/* —— v1.0.9.82 弹线落点视觉契约 —— */
console.log('  ── 弹线落点视觉契约');
has(wxss, /\.tab-track\s*\{[^}]*position:\s*absolute[^}]*left:\s*0[^}]*right:\s*0/, '通长轨线 left:0/right:0 贯穿整排 5 个 Tab（非仅选中格下一小段）');
has(wxss, /\.tab-track\s*\{[^}]*var\(--tab-track,/, '通长轨线走 --tab-track 深浅双真源（带兜底，零外部依赖）');
has(wxss, /\.tab-track\s*\{[^}]*pointer-events:\s*none/, '通长轨线 pointer-events:none（纯装饰，不拦 tab 命中）');
{
  const num = (re) => { const m = re.exec(wxss); return m ? Number(m[1]) : NaN; };
  const trackBottom = num(/\.tab-track\s*\{[^}]*bottom:\s*([\d.]+)rpx/);
  const trackH = num(/\.tab-track\s*\{[^}]*height:\s*([\d.]+)rpx/);
  const textBottom = num(/\.tab-text\s*\{[^}]*bottom:\s*([\d.]+)rpx/);
  const lineBottom = num(/\.tab-elastic-line\s*\{[^}]*bottom:\s*([\d.]+)rpx/);
  const lineH = num(/\.tab-elastic-line\s*\{[^}]*height:\s*([\d.]+)rpx/);
  if (trackBottom + trackH <= textBottom && trackBottom + trackH > lineBottom && lineBottom + lineH >= trackBottom) {
    ok('通长轨线 [' + trackBottom + ',' + (trackBottom + trackH) + '] 位于红色弧线 [' + lineBottom + ',' + (lineBottom + lineH)
      + '] 区间内且 <= 文字下沿 ' + textBottom + '（不压字、不叠圆点）');
  } else bad('通长轨线垂直坐标与弧线/圆点/文字重叠或压字');
}
if (!/\.tab-ind::after/.test(wxss)) ok('已移除原蓝色液态满格遮罩块 .tab-ind::after');
else bad('仍残留 .tab-ind::after 蓝色遮罩块 —— 弹线落点改版未完成');
has(wxss, /\.tab-elastic-line\s*\{[^}]*border-radius:\s*50%\s*\/\s*100%/, '弹性弧线为微拱橄榄形（border-radius: 50% / 100%）');
has(wxss, /\.tab-elastic-line\s*\{[^}]*var\(--tab-line,\s*var\(--danger/, '弹性弧线走红色 --tab-line（回退 --danger，零外部依赖）');
has(wxss, /\.tab-ind\.stretch \.tab-elastic-line\s*\{[^}]*scaleY\(\.55\)/, 'stretch 拍压平弧线（scaleY .55，橡皮筋张力）');
has(wxss, /@keyframes\s+tabLineSpring\s*\{[\s\S]*?scaleY\(1\.28\)/, 'settle 拍弹簧回弹拱起（@keyframes tabLineSpring overshoot）');
has(wxss, /\.tab-landing-dot\s*\{[^}]*border-radius:\s*50%/, '落点小圆点为正圆（border-radius: 50%）');
has(wxss, /\.tab-ind\.settle \.tab-landing-dot\s*\{[^}]*animation:\s*tabLandDot/, '落点圆点随 .settle 挂类即播 @keyframes（跨页换实例必播）');
has(wxss, /@keyframes\s+tabLandDot\s*\{[\s\S]*?translateY\(-1rpx\)[\s\S]*?scale\(\.92\)/, '落点圆点弹跳 + 回弹震动（translateY / scale 关键帧）');
// M5：常态/无交接小圆点可见、仅 stretch 拉伸期隐藏、settle 落位期弹跳
{
  const dotRule = (/\.tab-landing-dot\s*\{([^}]*)\}/.exec(wxss) || [])[1] || '';
  if (/opacity:\s*1\s*;/.test(dotRule)) ok('落点圆点基础规则 opacity:1（冷启动 / 二级页返回 / 切失败回退 / reduced-motion 静态可见，M5）');
  else bad('落点圆点基础规则不是 opacity:1 —— 无交接时小圆点会永久隐身（M5）');
  has(wxss, /\.tab-ind\.stretch \.tab-landing-dot\s*\{[^}]*opacity:\s*0[^}]*transform:\s*scale\(\.4\)/, 'stretch 拉伸期隐藏落点圆点（opacity:0 + scale(.4)）');
  has(wxss, /@keyframes\s+tabLandDot\s*\{[\s\S]*?0%\s*\{[^}]*opacity:\s*0[\s\S]*?100%\s*\{[^}]*opacity:\s*1/, 'settle 落位期 tabLandDot 从 opacity:0 弹跳到 100% opacity:1');
}
// 92rpx 胶囊内垂直坐标不重叠数值断言（从真实 wxss 解析各坐标，杜绝弧线/圆点叠团压字）
{
  const num = (re) => { const m = re.exec(wxss); return m ? Number(m[1]) : NaN; };
  const lineBottom = num(/\.tab-elastic-line\s*\{[^}]*bottom:\s*([\d.]+)rpx/);
  const lineH = num(/\.tab-elastic-line\s*\{[^}]*height:\s*([\d.]+)rpx/);
  const dotBottom = num(/\.tab-landing-dot\s*\{[^}]*bottom:\s*([\d.]+)rpx/);
  const dotH = num(/\.tab-landing-dot\s*\{[^}]*height:\s*([\d.]+)rpx/);
  const textBottom = num(/\.tab-text\s*\{[^}]*bottom:\s*([\d.]+)rpx/);
  const textLH = num(/\.tab-text\s*\{[^}]*line-height:\s*([\d.]+)rpx/);
  const iconH = num(/\.tab-icon-box\s*\{[^}]*height:\s*([\d.]+)rpx/);
  const iconLift = num(/\.tab-item\.on \.tab-icon-box\s*\{[^}]*translateY\(-([\d.]+)rpx\)/);
  const barH = num(/\.tabbar\s*\{[^}]*height:\s*([\d.]+)rpx/);
  const springScale = num(/@keyframes\s+tabLineSpring\s*\{[\s\S]*?55%\s*\{[^}]*scaleY\(([\d.]+)\)/);
  const dotJump = num(/@keyframes\s+tabLandDot\s*\{[\s\S]*?45%\s*\{[^}]*translateY\(-([\d.]+)rpx\)/);
  const dotScale = num(/@keyframes\s+tabLandDot\s*\{[\s\S]*?45%\s*\{[^}]*scale\(([\d.]+)\)/);
  const liftPeak = num(/@keyframes\s+tabIconLift\s*\{[\s\S]*?72%\s*\{[^}]*translateY\(-([\d.]+)rpx\)/);
  const lineTop = lineBottom + lineH;
  const linePeak = lineBottom + lineH * springScale;
  const dotTop = dotBottom + dotH;
  const dotPeak = dotBottom + dotH / 2 + (dotH * dotScale) / 2 + dotJump;
  const textTop = textBottom + textLH;
  const iconBot = (barH - iconH) / 2 + iconLift;
  const iconPeakTop = (barH - iconH) / 2 + liftPeak + iconH;
  const geomOk = [
    lineTop <= textBottom, linePeak <= textBottom, dotTop <= textBottom, dotPeak <= textBottom,
    dotBottom >= lineTop, iconBot > textTop, iconPeakTop <= barH
  ].every(Boolean);
  if (geomOk) {
    ok('垂直坐标分层不重叠：弧线[' + lineBottom + ',' + lineTop + '] 峰值' + linePeak.toFixed(2)
      + ' / 圆点[' + dotBottom + ',' + dotTop + '] 峰值' + dotPeak.toFixed(2)
      + ' 均 <= 文字下沿' + textBottom + '；文字[' + textBottom + ',' + textTop + '] < 图标底沿' + iconBot
      + '；图标峰值顶沿' + iconPeakTop + ' <= 胶囊高' + barH);
  } else bad('垂直坐标重叠/压字/顶出胶囊：弧线[' + lineBottom + ',' + lineTop + ']峰值' + linePeak.toFixed(2)
    + ' 圆点[' + dotBottom + ',' + dotTop + ']峰值' + dotPeak.toFixed(2)
    + ' 文字[' + textBottom + ',' + textTop + '] 图标底' + iconBot + ' 图标峰顶' + iconPeakTop + ' 胶囊' + barH);
}
{
  const appWxss = read('miniprogram/app.wxss');
  const lightLine = (/\.t-light\s*\{[\s\S]*?--tab-line:\s*(#[0-9A-Fa-f]{6})/.exec(appWxss) || [])[1];
  const darkLine = (/\.t-dark\s*\{[\s\S]*?--tab-line:\s*(#[0-9A-Fa-f]{6})/.exec(appWxss) || [])[1];
  if (lightLine && darkLine && lightLine !== darkLine) {
    ok('弹线色 --tab-line 在 app.wxss 深浅双真源（' + lightLine + ' / ' + darkLine + ' 高对比，无 prefers-color-scheme）');
  } else bad('app.wxss 缺少 --tab-line 深浅双真源（组件内不得只写浅色兜底）');
  const lightTrack = (/\.t-light\s*\{[\s\S]*?--tab-track:\s*([^;]+);/.exec(appWxss) || [])[1];
  const darkTrack = (/\.t-dark\s*\{[\s\S]*?--tab-track:\s*([^;]+);/.exec(appWxss) || [])[1];
  if (lightTrack && darkTrack && lightTrack.trim() !== darkTrack.trim()) {
    ok('通长轨线色 --tab-track 在 app.wxss 深浅双真源（' + lightTrack.trim() + ' / ' + darkTrack.trim() + '）');
  } else bad('app.wxss 缺少 --tab-track 深浅双真源（通长轨线深浅主题需各有取值）');
  // v1.0.9.85：用户明确「底部导航栏下方的线是红线」，通长轨线深浅双真源均须红色系（防退回灰线）
  const rgbaOf = (s) => ((/rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(s || '') || []).slice(1).map(Number));
  const isRed = (c) => c.length === 3 && c[0] >= 200 && c[0] > c[1] + 100 && c[0] > c[2] + 100;
  const lRgb = rgbaOf(lightTrack), dRgb = rgbaOf(darkTrack);
  if (isRed(lRgb) && isRed(dRgb)) ok('通长轨线深浅双真源均为醒目红色系（与 --tab-line 同色系，用户明确要红线）');
  else bad('通长轨线不是红色系（' + lightTrack + ' / ' + darkTrack + '）—— 用户明确要红线，不接受灰线');
}
has(wxss, /\.tab-text\.on\s*\{[^}]*color:\s*var\(--tab-line,/, '选中文字配色与红色弹线同源（--tab-line）');
if (!/@media\s*\(prefers-color-scheme/.test(wxss)) ok('深色模式未用 @media prefers-color-scheme');
else bad('WXSS 禁用 @media prefers-color-scheme（主题靠 .t-dark 类）');

/* ============================================================
 * ③ js：几何常量 + 跨页交接 + 两拍接力（真实行为自证）
 * ============================================================ */
console.log('\n── ③ js 行为自证');
has(js, /SIDE_RPX\s*=\s*\d+\s*;/, '几何：SIDE_RPX 为显式常量（具体值只由 JS/CSS 绑定一致保证，不写死）');
has(js, /BAR_W_RPX\s*=\s*750\s*-\s*SIDE_RPX\s*\*\s*2/, '几何：可用宽 = 750 − 2×内缩（= 胶囊内容宽）');
has(js, /CELL_RPX\s*=\s*BAR_W_RPX\s*\/\s*5/, '几何：按胶囊内容宽五等分（不是 750/5）');
has(js, /LINE_W_RPX\s*=\s*\d+\s*;/, '几何：落点弹线常态宽 LINE_W_RPX 为显式常量');
has(js, /OVER_RPX\s*=\s*\d+\s*;/, '手感：OVER_RPX 为显式预冲常量');
has(js, /lineLeft\s*=\s*\(i\)\s*=>\s*Math\.round\(i\s*\*\s*CELL_RPX\s*\+\s*\(CELL_RPX\s*-\s*LINE_W_RPX\)\s*\/\s*2\)/, '几何：常态落点格内居中（lineLeft，不贴边）');
has(js, /stretchLeft\s*=\s*\(i,\s*from\)\s*=>\s*\(i\s*<\s*from\s*\?\s*lineLeft\(i\)\s*-\s*OVER_RPX\s*:\s*lineLeft\(from\)\)/, '手感：拉伸拍左缘双向预冲（向左切 i<from 时左缘越过目标 OVER_RPX、向右切锚在起点格）');
has(js, /stretchWidth\s*=\s*\(i,\s*from\)\s*=>\s*Math\.abs\(lineLeft\(i\)\s*-\s*lineLeft\(from\)\)\s*\+\s*LINE_W_RPX\s*\+\s*OVER_RPX/, '手感：拉伸拍宽度双向镜像对称（恒为全跨距 + OVER_RPX，与方向无关）');
has(js, /_indMove\(index,\s*from\)/, '起拍时把「起拍格」传给 _indMove（拉伸区间与预冲方向正确）');
has(js, /indCls:\s*'stretch'[\s\S]{0,340}indCls:\s*'settle'/, '两拍接力：stretch 先行 → settle 落位');
has(js, /indLeft:\s*stretchLeft\(index,\s*f\)[\s\S]{0,80}indWidth:\s*stretchWidth\(index,\s*f\)/, 'stretch 拍用 stretchLeft / stretchWidth 拉长橡皮筋');
has(js, /IND_MS\s*=\s*140/, '两拍接力：IND_MS = 140（与 wxss .stretch 时 left 时长一致）');
has(js, /if\s*\(this\._indTimer\)\s*\{\s*clearTimeout\(this\._indTimer\)/, '连续点击清掉在途定时器（旧拍不覆盖新拍）');
// 回退归位
has(js, /_syncActiveFromRoute[\s\S]{0,600}indCls:\s*''/, '切失败回退时弹线归位（indCls 清空 = 无过渡瞬移）');
has(js, /detached\(\)[\s\S]{0,120}clearTimeout\(this\._indTimer\)/, 'detached 清理定时器');

/* —— v0.7.15 跨页交接：修「首页直接点我的 = 瞬移」—— */
console.log('  ── 跨页交接（v0.7.15，弹线落点沿用）');
has(js, /let\s+HANDOFF\s*=\s*null/, '跨页交接：HANDOFF 是**模块级**变量（同一 JS 模块在所有页面实例间共享，上方 LIST 已证明这点）');
has(js, /HANDOFF\s*=\s*\{\s*to:\s*index,\s*from,\s*dir,\s*at:\s*Date\.now\(\)\s*\}/, 'onChange 写入交接 {to, from, dir, at}（dir 供目标页顺方向滑入，v1.0.9.83）');
has(js, /const\s+dir\s*=\s*index\s*>\s*from\s*\?\s*'l'\s*:\s*'r'/, '转场方向：to > from 向左进场(l)、to < from 向右进场(r)');
has(js, /app\.globalData\.tabEnterDir\s*=\s*h\.dir\s*\|\|\s*'l'/, 'syncActive 消费交接时把方向交给目标页 globalData.tabEnterDir');
has(js, /const\s+INSTANCES\s*=\s*new\s+Set\(\)/, '实例注册表 INSTANCES（每个 Tab 页一个实例，须登记才能定位落地页）');
has(js, /INSTANCES\.add\(this\)/, 'attached 注册实例');
has(js, /INSTANCES\.delete\(this\)/, 'detached 注销实例（防引用泄漏）');
has(js, /this\._route\s*=\s*this\._currentRoute\(\)/, 'attached 记下所属页面路由（预置时用它挑出「落地页那一个实例」）');
has(js, /inst\._route\s*!==\s*url/, '_preplace 只动路由相符的实例（不广播给全部：否则隐藏页留陈旧位置，从二级页回来会闪一下）');
has(js, /freshHandoff\s*=\s*\(index\)\s*=>/, '交接有**过期**语义（switchTab 失败 / 用户中途离开后不会误播）');
has(js, /syncActive\(index\)\s*\{[\s\S]{0,400}_takeHandoff\(index\)/, 'syncActive 先消费交接再走普通路径');
has(js, /popIndex:\s*index,\s*indCls:\s*''[\s\S]{0,140}?=>\s*this\._indMove\(index,\s*h\.from\)/, '交接消费分两拍：先无过渡画在起点格 → 渲染回调里起拍（塞进同一次 setData 会退化成瞬移）');
has(js, /HANDOFF\s*=\s*null;[\s\S]{0,160}_syncActiveFromRoute\(\)/, 'switchTab fail 同时作废交接（否则下次无关 onShow 会从旧起点再滑一遍）');
has(js, /popIndex:\s*index/, 'popIndex 改在落地页实例的 syncActive 里置位（弹跳必须发生在屏幕上这一个实例）');
// 命门：onChange 自身不得再碰指示器 class —— 它所在的实例马上会被 switchTab 隐藏
{
  const onChStart = js.indexOf('onChange(e)');
  const swStart = js.indexOf('wx.switchTab(', onChStart);
  const onChBody = (onChStart >= 0 && swStart > onChStart) ? js.slice(onChStart, swStart) : '';
  if (onChBody && !/indCls/.test(onChBody)) {
    ok('onChange 自身不再碰指示器 class（旧 bug：在即将被隐藏的实例上起拍，动画随页面一起消失）');
  } else bad('onChange 仍在离场实例上操作 indCls —— 动画会被 switchTab 吃掉');
}

// 完整链路自证：点击 → 交接 → 落地页实例播三拍
{
  const timers = [];
  const sandbox = {
    setTimeout: (fn, ms) => { timers.push({ fn, ms, cleared: false }); return timers.length; },
    clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].cleared = true; },
    wx: { switchTab: () => {} }
  };
  const get = () => ({ data: '' });   // icons 桩（模块顶部的 require 已被剥掉）
  const getApp = () => null;          // attached 里读 safeBottom，自证用不到
  /* theme 桩：tabBar 自己挂主题 class（独立渲染树继承不到页面根令牌）。
     沙箱里没有模块系统，require 行统一剥掉后用这个桩顶上，否则 data/attached 里
     的 theme.rootClass() / theme.mount() 会 ReferenceError，整段自证直接崩。 */
  const themeStub = {
    themeClass: () => 't-light',
    rootClass: () => 't-light',
    mount: () => {},
    unmount: () => {}
  };
  const src = js
    .replace(/^\s*(?:const|let|var)\s+[^\n]*?=\s*require\([^\n]*\)\s*;?\s*$/gm, '')
    .replace(/\bsetTimeout\b/g, 'sandbox.setTimeout')
    .replace(/\bclearTimeout\b/g, 'sandbox.clearTimeout')
    .replace(/\bwx\./g, 'sandbox.wx.')
    // 暴露模块内部状态：追加的代码与 INSTANCES/HANDOFF 同处一个作用域，可直接闭包读到
    + '\nsandbox.INSTANCES = INSTANCES;'
    + '\nsandbox.setHandoff = (h) => { HANDOFF = h; };'
    + '\nsandbox.getHandoff = () => HANDOFF;'
    + '\nsandbox.stretchLeft = stretchLeft;'
    + '\nsandbox.stretchWidth = stretchWidth;';
  let compDef = null;
  const Component = (def) => { compDef = def; };
  new Function('sandbox', 'get', 'getApp', 'Component', 'theme', '"use strict";' + src)(sandbox, get, getApp, Component, themeStub);

  if (!compDef) { bad('自证失败：没能从 index.js 解析出 Component 定义'); }
  else {
    const sideV = Number((/SIDE_RPX\s*=\s*(\d+)/.exec(js) || [])[1]);
    const barW = 750 - sideV * 2;
    const cell = barW / 5;
    const lw = Number((/LINE_W_RPX\s*=\s*(\d+)/.exec(js) || [])[1]);
    const ov = Number((/OVER_RPX\s*=\s*(\d+)/.exec(js) || [])[1]);
    const lL = i => Math.round(i * cell + (cell - lw) / 2);
    /* 期望值用「左缘 / 右缘」几何定义独立推导（与 JS 的 Math.abs 写法不同路径，交叉验证）：
       向左切(i<f) 左缘预冲至 lineLeft(i)-ov、右缘锚在起点格右沿 lineLeft(f)+lw；
       向右切(i>=f) 左缘锚在起点格 lineLeft(f)、右缘预冲至 lineLeft(i)+lw+ov。 */
    const sL = (i, f) => (i < f ? lL(i) - ov : lL(f));
    const sR = (i, f) => (i < f ? lL(f) + lw : lL(i) + lw + ov);
    const sW = (i, f) => sR(i, f) - sL(i, f);

    /** 造一个假实例：data 深拷贝 + 指定路由；setData 记录补丁并收集渲染回调（两拍接力靠它） */
    const mk = (route, active) => {
      const inst = { data: JSON.parse(JSON.stringify(compDef.data)), sets: [], cbs: [], _route: route };
      inst.data.active = active;
      inst.data.indLeft = lL(active);
      inst.setData = (o, cb) => {
        Object.assign(inst.data, o);
        inst.sets.push(o);
        if (typeof cb === 'function') inst.cbs.push(cb);
      };
      ['_indMove', '_preplace', 'onChange', '_takeHandoff', '_syncActiveFromRoute', 'syncActive']
        .forEach(k => { inst[k] = compDef.methods[k]; });
      inst._currentRoute = () => route;
      return inst;
    };

    const home = mk('/pages/home/index', 0);      // 当前显示中的页（点击发生在它身上）
    const mine = mk('/pages/mine/index', 4);      // 已缓存的目标页：旧实现里它的 active 早就是 4 → 被守卫挡回
    sandbox.INSTANCES.add(home);
    sandbox.INSTANCES.add(mine);

    /* —— 点击「我的」（首页 → 我的，跨 4 格 = 用户截图那一路）—— */
    home.onChange({ currentTarget: { dataset: { index: 4 } } });

    if (home.data.active === 4 && !home.sets.some(s => s.indCls === 'stretch')) {
      ok('自证：点击后离场实例只置 active、**不起拍**（旧 bug 正是「在被隐藏的实例上起拍」）');
    } else bad('自证：离场实例仍在起拍 / 未置 active —— ' + JSON.stringify(home.sets));

    if (mine.data.indLeft === lL(0) && mine.data.active === 4) {
      ok('自证：落地页实例被预置到**起点格** left=' + mine.data.indLeft + 'rpx（不是终点 ' + lL(4) + '）');
    } else bad('自证：落地页实例未被预置到起点格，实得 left=' + mine.data.indLeft + '（期望 ' + lL(0) + '）');

    // 预置补丁本身必须无过渡（indCls === ''）—— 带上 transition 会从旧位置滑一下，等于多播一段
    const preCard = mine.sets[0] || {};
    if (preCard.indCls === '' && preCard.indLeft === lL(0) && preCard.indWidth === lw && preCard.active === 4) {
      ok('自证：预置补丁 = {active:4, indCls:\'\', indLeft:' + preCard.indLeft + ', indWidth:' + lw + '}（无过渡瞬移，不额外播动画）');
    } else bad('自证：预置补丁不对，实得 ' + JSON.stringify(preCard));

    const h1 = sandbox.getHandoff();
    if (h1 && h1.to === 4 && h1.from === 0) ok('自证：交接 {to:4, from:0} 已写入模块级状态（跨实例可见）');
    else bad('自证：交接未写入 / 内容不对：' + JSON.stringify(h1));

    /* —— 落地页 onShow → app.setTabBar(4) → syncActive(4)：必须播完整三拍 —— */
    const tBefore = timers.length;
    mine.sets.length = 0;                          // 清掉预置补丁，下面按节拍取下标
    mine.syncActive(4);

    const beat1 = mine.sets[0] || {};
    if (beat1.indCls === '' && beat1.indLeft === lL(0) && beat1.popIndex === 4) {
      ok('自证：第一拍无过渡画在起点格（left=' + beat1.indLeft + '）并置 popIndex（弹跳落在屏幕上这个实例）');
    } else bad('自证：第一拍不是「无过渡画在起点格」，实得 ' + JSON.stringify(beat1));

    mine.cbs.splice(0).forEach(f => f());          // 渲染回调 = 起点格已落地 → 起拍
    const beat2 = mine.sets[1] || {};
    if (beat2.indCls === 'stretch' && beat2.indLeft === sL(4, 0) && beat2.indWidth === sW(4, 0) && beat2.indWidth > lw) {
      ok('自证：第二拍 stretch 拉长橡皮筋（left=' + beat2.indLeft + ', width=' + beat2.indWidth + 'rpx > 常态 ' + lw + '，覆盖 0→4 格 + 预冲 ' + ov + '）');
    } else bad('自证：第二拍不是 stretch 拉长，实得 ' + JSON.stringify(beat2));

    const t1 = timers[tBefore];
    if (t1 && t1.ms === 140) {
      t1.fn();                                     // 140ms 后 settle 落位
      const beat3 = mine.sets[2] || {};
      if (beat3.indCls === 'settle' && beat3.indLeft === lL(4) && beat3.indWidth === lw) {
        ok('自证：第三拍 settle 收拢回落点格（left=' + beat3.indLeft + ', width=' + beat3.indWidth + 'rpx，挂 .settle 播圆点弹跳）');
      } else bad('自证：settle 未落位，实得 ' + JSON.stringify(beat3));
    } else bad('自证：stretch 拍没有挂上 140ms 的 settle 定时器（实得 ' + JSON.stringify(t1 || null) + '）');

    if (!sandbox.getHandoff()) ok('自证：交接被一次性消费（后来的无关 onShow 不会重复播放）');
    else bad('自证：交接消费后未清空');

    const setsAfter = mine.sets.length;
    mine.syncActive(4);
    if (mine.sets.length === setsAfter) ok('自证：状态已一致时 syncActive 不产生多余 setData（去重职责已从 app.js 下沉到这里）');
    else bad('自证：syncActive 重复 setData（每次 onShow 都白渲染一次）');

    /* —— 向左切真跑回放（我的 4 → 首页 0）：在 mine 实例上点「首页」，落地页 home 消费交接 ——
       stretch 拍必须左缘预冲至 lineLeft(0)-OVER_RPX 且宽度与 0->4 镜像对称 —— */
    sandbox.setHandoff(null);
    mine.data.active = 4; mine.data.indLeft = lL(4);
    home.data.active = 0; home.data.indLeft = lL(0);
    home.sets.length = 0;
    home.cbs.length = 0;
    const tLeftBefore = timers.length;
    mine.onChange({ currentTarget: { dataset: { index: 0 } } });   // 在 mine(4) 上点首页(0)
    // _preplace(4, 0) 已把 home 预置到起点格 lineLeft(4)=500，须清掉预置补丁再读三拍
    home.sets.length = 0;
    home.syncActive(0);
    home.cbs.splice(0).forEach(f => f());          // 渲染回调 → 起拍
    const lBeat2 = home.sets[1] || {};
    const tLeft = timers[tLeftBefore];
    if (lBeat2.indCls === 'stretch' && lBeat2.indLeft === sL(0, 4) && lBeat2.indWidth === sW(0, 4)
      && lBeat2.indWidth === sW(4, 0) && tLeft && tLeft.ms === 140) {
      tLeft.fn();
      const lBeat3 = home.sets[2] || {};
      if (lBeat3.indCls === 'settle' && lBeat3.indLeft === lL(0) && lBeat3.indWidth === lw) {
        ok('自证：向左 4->0 三拍真跑（stretch left=' + lBeat2.indLeft + ' width=' + lBeat2.indWidth
          + 'rpx 左缘预冲且与 0->4 等宽 → settle 回落 ' + lBeat3.indLeft + 'rpx）');
      } else bad('自证：向左 4->0 的 settle 未回落点格：' + JSON.stringify(lBeat3));
    } else bad('自证：向左 4->0 的 stretch 未左缘预冲/与向右不对称，实得 ' + JSON.stringify(lBeat2));

    /* —— 首次访问该 Tab（实例还不存在）也要能续接：起点只能来自交接 —— */
    sandbox.setHandoff(null);
    home.data.active = 0;
    home.onChange({ currentTarget: { dataset: { index: 1 } } });
    const tt = mk('/pages/timetable/index', 0);
    compDef.lifetimes.attached.call(tt);
    if (tt.data.indLeft === lL(0) && tt.data.active === 1) {
      ok('自证：**新建**实例首帧也画在起点格（left=' + tt.data.indLeft + 'rpx），不会先闪在终点再回头');
    } else bad('自证：新建实例未按交接定位，实得 left=' + tt.data.indLeft + '（期望 ' + lL(0) + '）');

    /* —— 对照反证：拿掉交接后必须落在**终点格**，说明上面两条断言真能区分新旧行为 —— */
    sandbox.setHandoff(null);
    const tt2 = mk('/pages/timetable/index', 0);
    compDef.lifetimes.attached.call(tt2);
    if (tt2.data.indLeft === lL(1)) {
      ok('对照（反证）：无交接时新建实例直接落在终点格 ' + lL(1) + 'rpx ≠ 有交接时的 ' + lL(0) + 'rpx —— 断言确实能抓住这个 bug');
    } else bad('对照失败：无交接时定位异常，实得 ' + tt2.data.indLeft + '（期望 ' + lL(1) + ' = 课程表格）');

    /* —— 过期交接不播放（switchTab 失败 / 用户中途离开）—— */
    sandbox.setHandoff({ to: 2, from: 0, at: Date.now() - 5000 });
    mine.data.active = 4; mine.data.indLeft = lL(4);
    mine.sets.length = 0;
    mine.syncActive(2);
    if (mine.sets.length === 1 && 'indCls' in mine.sets[0] && mine.sets[0].indCls === '' && mine.sets[0].indLeft === lL(2)) {
      ok('自证：过期交接按「无交接」处理 —— 只瞬移归位、不播动画（回调里不会再起拍）');
    } else bad('自证：过期交接行为不对：' + JSON.stringify(mine.sets));
    if (mine.cbs.length === 0) ok('自证：过期交接不触发起拍回调（无动画）');
    else bad('自证：过期交接仍触发了起拍');

    /* —— 几何：落点格内居中 / 覆盖格中心 / 拉伸区间与预冲幅度 —— */
    if (Number.isInteger(cell)) ok('自证：格宽为整数 ' + cell + 'rpx（SIDE_RPX=' + sideV + ' 为奇数 → 750−2S 被 5 整除）');
    else bad('自证：格宽 ' + cell + 'rpx 非整数 —— SIDE_RPX 必须取奇数');
    let centerOk = true;
    const padL = lL(0), padR = barW - (lL(4) + lw);
    for (let i = 0; i < 5; i++) {
      const center = i * cell + cell / 2;
      if (!(lL(i) < center && center < lL(i) + lw)) centerOk = false;   // 常态覆盖本格中心
    }
    if (centerOk && padL === padR && padL > 0) ok('自证：5 档落点格内居中对称（左右留白 ' + padL + 'rpx，各覆盖本格中心）');
    else bad('自证：落点未格内居中对称（左留白 ' + padL + '、右留白 ' + padR + '）');
    let spanOk = true, symOk = true, leftPreOk = true, jsOk = true;
    for (let i = 0; i < 5; i++) {
      for (let f = 0; f < 5; f++) {
        const base = Math.abs(lL(i) - lL(f)) + lw;   // 全跨距 = 两档中心距 + 弧线宽
        const L = sL(i, f), W = sW(i, f);
        if (L < 0 || L + W > barW) spanOk = false;                        // 拉伸不越出胶囊内容宽
        if (W - base !== ov) symOk = false;                               // 宽度恒 = 全跨距 + OVER_RPX（与方向无关）
        if (i < f && L !== lL(i) - ov) leftPreOk = false;                 // 向左切左缘预冲 OVER_RPX
        if (i >= f && L !== lL(f)) leftPreOk = false;                     // 向右切左缘锚定起点格
        // 真实 JS 的 stretchLeft/stretchWidth 必须与几何期望逐组一致（抓 M2 门禁/业务同源写错公式）
        if (sandbox.stretchLeft(i, f) !== L || sandbox.stretchWidth(i, f) !== W) jsOk = false;
      }
    }
    if (spanOk) ok('自证：拉伸区间 25 组全不越出胶囊内容宽 0..' + barW + 'rpx（无需裁切、无露白）');
    else bad('自证：拉伸拍越出胶囊内容宽');
    if (symOk) ok('自证：拉伸宽度恒为全跨距 + ' + ov + 'rpx（25 组双向镜像对称，4->0 与 0->4 等宽）');
    else bad('自证：拉伸宽度不对称（存在向右超冲或向左倒缩）');
    if (leftPreOk) ok('自证：向左切左端预冲 OVER_RPX（lineLeft(0)-' + ov + '=' + (lL(0) - ov) + '>=0），向右切左缘锚起点格');
    else bad('自证：向左切左端无预冲或右端倒缩');
    if (jsOk) ok('自证：真实 JS stretchLeft / stretchWidth 25 组与几何期望逐组一致（门禁与业务双实现不漂移）');
    else bad('自证：真实 JS stretchLeft / stretchWidth 与几何期望不符（M1/M2 同源公式漂移）');
    // 关键对照：4->0 与 0->4、1->0 与 0->1 严格镜像对称宽度（附具体数值供验收）
    if (sW(0, 4) === sW(4, 0) && sW(0, 1) === sW(1, 0)
      && sL(0, 4) === lL(0) - ov && sL(0, 4) + sW(0, 4) === lL(4) + lw) {
      ok('自证：向左 4->0(i=0,f=4) = [' + sL(0, 4) + ',' + (sL(0, 4) + sW(0, 4)) + '] width=' + sW(0, 4)
        + ' 与向右 0->4(i=4,f=0) = [' + sL(4, 0) + ',' + (sL(4, 0) + sW(4, 0)) + '] width=' + sW(4, 0) + ' 镜像对称');
    } else bad('自证：向左跨多格 4->0 与向右 0->4 不对称');
    // 自证（回归保护）：JS 的 SIDE_RPX 若与真实内缩不符，末格必须能被判为明显偏心。
    const trueRight = barW;
    const wrongSide = sideV === 0 ? 40 : 0;
    const wrongBar = 750 - wrongSide * 2;
    const bugOff = Math.abs(wrongBar - trueRight);
    if (bugOff > 20) ok('自证：内缩量算错时（' + sideV + ' → ' + wrongSide + 'rpx）末格右缘偏 ' + Math.round(bugOff) + 'rpx，可被几何校验抓住');
    else bad('自证失败：内缩量算错的偏差只有 ' + bugOff.toFixed(1) + 'rpx，几何校验抓不住这个 bug');
  }
}

/* ============================================================
 * ④ 底栏占位联动（第 6 轮新增）
 * 胶囊尺寸一变，**所有给底栏让位的数值必须整体同步**。
 * 约定：每处让位值 = 胶囊占位 + 固定余量（余量是历史遗留，不随轮次变）。
 * 少改一处的表现：悬浮按钮被底栏压住 / 弹层底部被遮 / 课表算少一行 —— 都要滑到底才看得见。
 * ============================================================ */
console.log('\n── ④ 底栏占位联动');
{
  const barH = Number((/\.tabbar\s*\{[^}]*height:\s*(\d+)rpx/.exec(wxss) || [])[1]);
  const barB = Number((/\.tabbar\s*\{[^}]*margin:\s*0\s+\d+(?:rpx)?\s+(\d+)rpx/.exec(wxss) || [])[1]);
  const occOk = barH > 0 && barB >= 0;
  const occ = occOk ? barH + barB : NaN;
  if (occOk) ok('胶囊占位 = 高 ' + barH + ' + 底部悬空 ' + barB + ' = ' + occ + 'rpx');
  else bad('没能从 wxss 解析出胶囊高 / 底部悬空（占位联动无法校验）');

  // 4 处 wxss 让位值：占位 + 固定余量
  const RPX_SPOTS = [
    // 2026-10-16：首页 .remind-fab（系统日历/值日微信提醒悬浮胶囊）整体下线（需求①），
    //   首页已无底部 fixed 元素需让位，故移除该项断言（否则正则失配恒红）。
    ['pages/timetable/index.wxss',       /\.fab\s*\{[\s\S]*?bottom:\s*calc\((\d+)rpx/,               40,  'timetable .fab'],
    ['pages/timetable/index.wxss',       /\.fab-menu\s*\{[\s\S]*?bottom:\s*calc\((\d+)rpx/,         46,  'timetable .fab-menu'],
    ['components/duty-sheet/index.wxss', /\.ds-foot\s*\{[\s\S]*?padding-bottom:\s*calc\((\d+)rpx/,   16,  'duty-sheet .ds-foot']
  ];
  RPX_SPOTS.forEach(([file, re, gap, name]) => {
    const m = re.exec(read('miniprogram/' + file));
    if (!m) { bad(name + '：没能解析出让位值（正则失配）'); return; }
    const v = Number(m[1]);
    if (!occOk) { bad(name + ' = ' + v + 'rpx（占位未知，无法判定）'); return; }
    if (v === occ + gap) ok(name + ' = ' + v + 'rpx = 占位 ' + occ + ' + ' + gap);
    else bad(name + ' = ' + v + 'rpx，应为 ' + (occ + gap) + 'rpx（占位 ' + occ + ' + ' + gap + '）—— 底栏改尺寸后忘了同步这一处');
  });

  // 2 处 js 让位值
  const reserve = Number((/const\s+reserve\s*=\s*(\d+)/.exec(read('miniprogram/pages/timetable/index.js')) || [])[1]);
  if (!reserve) bad('timetable _fitHeight()：没能解析出 reserve');
  else if (occOk && reserve === occ + 108) ok('timetable _fitHeight() reserve = ' + reserve + ' = 占位 ' + occ + ' + 108');
  else bad('timetable _fitHeight() reserve = ' + reserve + '，应为 ' + (occ + 108) + '（占位 ' + occ + ' + 108）');

  const appJs = read('miniprogram/app.js');
  const tbPx = Number((/tabbarPx:\s*Math\.round\((\d+)\s*\*/.exec(appJs) || [])[1]);
  if (occOk && tbPx === occ) ok('app.js sheetMetrics().tabbarPx 换算基准 = ' + occ + 'rpx（与胶囊占位一致）');
  else bad('app.js sheetMetrics().tabbarPx 基准 = ' + tbPx + 'rpx，应为 ' + occ + 'rpx');

  const bsJs = read('miniprogram/components/bottom-sheet/index.js');
  const bsPx = Array.from(bsJs.matchAll(/tabbarPx:\s*(\d+)/g)).map(m => Number(m[1]));
  const wantPx = occOk ? Math.round(occ * 375 / 750) : NaN;
  if (!bsPx.length) bad('bottom-sheet：没能解析出兜底 tabbarPx');
  else if (bsPx.every(v => v === wantPx)) ok('bottom-sheet 兜底 tabbarPx = ' + wantPx + 'px（两处一致；' + occ + 'rpx @375px 屏）');
  else bad('bottom-sheet 兜底 tabbarPx 应为 ' + wantPx + 'px（' + occ + 'rpx @375），实得 ' + JSON.stringify(bsPx));
}

/* ------------------------------------------------------------------
 * ⑤ 无安全区机型的底部兜底留白（1.0.5 需求①「安卓底栏贴着屏幕底」）
 * ------------------------------------------------------------------
 * 现象：`.tabbar-wrap` 的 `padding-bottom` 只取 `safeBottom`（= screenHeight − safeArea.bottom）。
 *   · iPhone（Home Indicator）safeBottom ≈ 34 ⇒ 胶囊下沿离屏幕底 ~37px（用户认可的观感）；
 *   · 安卓绝大多数无安全区 ⇒ 0 ⇒ 胶囊**紧贴屏幕底** —— 用户报的 bug。
 * 修法：`max(safeBottom, TABBAR_LIFT_PX)` —— iPhone 取安全区（不动），安卓兜底。
 * ⚠️ 这是一个**跨 4 个文件共享的单值**：组件常量 ↔ app.js globalData 必须相等，
 *    且 4 处让位值都要带 `max(env(safe-area-inset-bottom), <lift>px)` 兜底 ——
 *    否则安卓上按钮/页脚会被抬高后的胶囊压住。
 * ------------------------------------------------------------------ */
console.log('\n── ⑤ 无安全区兜底留白（安卓底栏贴底修复）');
{
  const compJs = read('miniprogram/custom-tab-bar/index.js');
  const compWxml = read('miniprogram/custom-tab-bar/index.wxml');
  const lift = Number((/const\s+TABBAR_LIFT_PX\s*=\s*(\d+)/.exec(compJs) || [])[1]);
  if (!lift) bad('custom-tab-bar：没能解析出 TABBAR_LIFT_PX（兜底留白丢了？）');
  else ok('custom-tab-bar 的 TABBAR_LIFT_PX = ' + lift + 'px');

  if (/tabbarPad:\s*Math\.max\(sb,\s*TABBAR_LIFT_PX\)/.test(compJs)) ok('施加值用 Math.max(sb, TABBAR_LIFT_PX)（iPhone 完全不动）');
  else bad('custom-tab-bar 没有用 Math.max(sb, TABBAR_LIFT_PX) —— 有安全区的机型会被额外顶高');

  if (/padding-bottom:\{\{tabbarPad\}\}px/.test(compWxml)) ok('wxml 的 padding-bottom 绑定 tabbarPad');
  else bad('custom-tab-bar/index.wxml 的 .tabbar-wrap 没有绑定 tabbarPad（兜底留白不会生效）');

  const appSrc = read('miniprogram/app.js');
  const appLift = Number((/tabbarLiftPx:\s*(\d+)/.exec(appSrc) || [])[1]);
  if (lift && appLift === lift) ok('app.js globalData.tabbarLiftPx = ' + appLift + '（与组件常量一致，单值来源）');
  else bad('app.js tabbarLiftPx = ' + appLift + '，应与组件 TABBAR_LIFT_PX = ' + lift + ' 相等');

  const tbLine = (appSrc.split('\n').find(l => /tabbarPx:/.test(l) && /Math\.round/.test(l)) || '');
  const liftOk = /g\.safeBottom\s*>\s*0/.test(tbLine) && /g\.tabbarLiftPx/.test(tbLine);
  if (liftOk && /tabbarPx:\s*Math\.round\(/.test(tbLine)) {
    ok('sheetMetrics().tabbarPx 含「无安全区时叠加 lift」（弹层 body 让位同步）');
  } else bad('app.js sheetMetrics().tabbarPx 没有叠加无安全区的 lift —— 弹层内容会被抬高后的胶囊压住');

  const LIFT_SPOTS = [
    ['pages/timetable/index.wxss', /\.fab\s*\{[\s\S]*?\}/, 'timetable .fab'],
    ['pages/timetable/index.wxss', /\.fab-menu\s*\{[\s\S]*?\}/, 'timetable .fab-menu'],
    ['components/duty-sheet/index.wxss', /\.ds-foot\s*\{[\s\S]*?\}/, 'duty-sheet .ds-foot']
  ];
  LIFT_SPOTS.forEach(([file, re, name]) => {
    const block = (re.exec(read('miniprogram/' + file)) || [])[0] || '';
    if (!block) { bad(name + '：没能解析出规则块（正则失配）'); return; }
    const maxRe = new RegExp('max\\(env\\(safe-area-inset-bottom\\),\\s*' + lift + 'px\\)');
    const envCount = (block.match(/env\(safe-area-inset-bottom\)/g) || []).length;
    if (!maxRe.test(block)) bad(name + '：缺少 `max(env(safe-area-inset-bottom), ' + lift + 'px)` 兜底 —— 安卓上会被抬高后的胶囊压住');
    else if (envCount < 2) bad(name + '：兜底行覆盖了回退行（必须**保留** `calc(… + env(…))` 原行做老引擎回退）');
    else ok(name + '：带 max(env(…), ' + lift + 'px) 兜底 + 保留 env 回退行');
  });

  // 变异自证：把组件的常量改掉 → 与 app.js 不一致必须判死
  const mutated = compJs.replace(/const\s+TABBAR_LIFT_PX\s*=\s*\d+/, 'const TABBAR_LIFT_PX = ' + (lift + 8));
  const mLift = Number((/const\s+TABBAR_LIFT_PX\s*=\s*(\d+)/.exec(mutated) || [])[1]);
  if (mLift && appLift && mLift !== appLift) ok('变异（组件常量 ' + lift + '→' + mLift + '）→ 与 app.js 不一致会被判死');
  else bad('变异自证失败：常量不一致时判据仍放行');
}

/* ============================================================
 * ⑥ 内存变异自证（M2：把「弹线落点」核心契约改坏，每条都必须判红）
 * ============================================================ */
console.log('\n── ⑥ 弹线落点变异自证（改坏必红）');
{
  /** 弹线落点核心判据集合：返回失败数（静默，供变异对照；不重复刷屏） */
  const coreFail = (w, s, j) => {
    let n = 0;
    const t = (re) => { if (!re.test(s)) n++; };
    const q = (re) => { if (!re.test(w)) n++; };
    const jt = (re) => { if (!re.test(j)) n++; };
    q(/class="tab-track"\s*\/>/);
    q(/class="tab-elastic-line"/);
    q(/class="tab-landing-dot"/);
    t(/\.tab-track\s*\{[^}]*left:\s*0[^}]*right:\s*0/);
    t(/\.tab-track\s*\{[^}]*var\(--tab-track,/);
    // 变异信号源与防护目标同一集合（M2 第 5 条）：组件兜底红 + app.wxss 深浅双真源红
    const fb = ((/\.tab-track\s*\{[^}]*var\(--tab-track,\s*rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(s) || []).slice(1).map(Number));
    const appSrc = read('miniprogram/app.wxss');
    const lt = ((/\.t-light\s*\{[\s\S]*?--tab-track:\s*rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(appSrc) || []).slice(1).map(Number));
    const dt = ((/\.t-dark\s*\{[\s\S]*?--tab-track:\s*rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(appSrc) || []).slice(1).map(Number));
    const isRed = (c) => c.length === 3 && c[0] >= 200 && c[0] > c[1] + 100 && c[0] > c[2] + 100;
    if (!(isRed(fb) && isRed(lt) && isRed(dt))) n++;
    if (/\.tab-ind::after/.test(s)) n++;
    t(/\.tab-ind\.stretch \.tab-elastic-line\s*\{[^}]*scaleY\(\.55\)/);
    t(/\.tab-ind\.stretch \.tab-landing-dot\s*\{[^}]*opacity:\s*0[^}]*transform:\s*scale\(\.4\)/);
    t(/\.tab-ind\.settle \.tab-landing-dot\s*\{[^}]*animation:\s*tabLandDot/);
    t(/\.tab-landing-dot\s*\{[^}]*border-radius:\s*50%[^}]*opacity:\s*1\s*;/);
    t(/@keyframes\s+tabLandDot\s*\{[\s\S]*?translateY\(-1rpx\)/);
    const bz = (/\.tab-ind\.settle\s*\{[^}]*?left\s+\.?[\d.]+s\s+cubic-bezier\(([^)]*)\)/.exec(s) || [])[1] || '';
    const p = bz.split(',').map(Number);
    if (!(p.length === 4 && p[1] > 1 && p[3] <= 1)) n++;
    jt(/HANDOFF\s*=\s*\{\s*to:\s*index,\s*from,\s*dir,\s*at:\s*Date\.now\(\)\s*\}/);
    jt(/const\s+dir\s*=\s*index\s*>\s*from\s*\?\s*'l'\s*:\s*'r'/);
    jt(/indWidth:\s*stretchWidth\(index,\s*f\)/);
    jt(/stretchLeft\s*=\s*\(i,\s*from\)\s*=>\s*\(i\s*<\s*from\s*\?\s*lineLeft\(i\)\s*-\s*OVER_RPX\s*:\s*lineLeft\(from\)\)/);
    jt(/stretchWidth\s*=\s*\(i,\s*from\)\s*=>\s*Math\.abs\(lineLeft\(i\)\s*-\s*lineLeft\(from\)\)\s*\+\s*LINE_W_RPX\s*\+\s*OVER_RPX/);
    // 垂直坐标不重叠（数值判据随源码真实值计算）
    const num = (re) => { const m = re.exec(s); return m ? Number(m[1]) : NaN; };
    const lineTop = num(/\.tab-elastic-line\s*\{[^}]*bottom:\s*([\d.]+)rpx/) + num(/\.tab-elastic-line\s*\{[^}]*height:\s*([\d.]+)rpx/);
    const dotB = num(/\.tab-landing-dot\s*\{[^}]*bottom:\s*([\d.]+)rpx/);
    const dotH = num(/\.tab-landing-dot\s*\{[^}]*height:\s*([\d.]+)rpx/);
    const textB = num(/\.tab-text\s*\{[^}]*bottom:\s*([\d.]+)rpx/);
    const dotPeak = dotB + dotH / 2 + (dotH * 1.1) / 2 + 1;
    if (!(lineTop <= textB && dotB + dotH <= textB && dotPeak <= textB && dotB >= lineTop)) n++;
    return n;
  };
  if (coreFail(wxml, wxss, js) === 0) ok('基线：真实源码弹线落点 + 通长轨线 + 转场方向核心判据全过');
  else bad('基线：真实源码核心判据未全过');
  const muts = [
    ['撤掉通长轨线节点（退回仅选中格下一小段，v1.0.9.83）', () => [wxml.replace('<view class="tab-track" />', ''), wxss, js]],
    ['通长轨线不通长（left:36rpx）', () => [wxml, wxss.replace('.tab-track {\n  position: absolute;\n  left: 0;', '.tab-track {\n  position: absolute;\n  left: 36rpx;'), js]],
    ['通长轨线丢掉 --tab-track 真源', () => [wxml, wxss.replace('var(--tab-track, rgba(245, 63, 63, 0.45))', 'rgba(245, 63, 63, 0.45)'), js]],
    ['通长红线退回浅灰兜底（红线变灰，v1.0.9.85）', () => [wxml, wxss.replace('var(--tab-track, rgba(245, 63, 63, 0.45))', 'var(--tab-track, rgba(120, 130, 150, 0.28))'), js]],
    ['撤掉弹性弧线节点', () => [wxml.replace('<view class="tab-elastic-line" />', ''), wxss, js]],
    ['撤掉落点圆点节点', () => [wxml.replace('<view class="tab-landing-dot" />', ''), wxss, js]],
    ['恢复蓝色遮罩块 .tab-ind::after', () => [wxml, wxss + '\n.tab-ind::after { content: ""; background: var(--tab-ind); }', js]],
    ['settle 去 overshoot 回弹', () => [wxml, wxss.replace('left .24s cubic-bezier(.32, 1.5, .64, 1)', 'left .24s cubic-bezier(.2, 0, .2, 1)'), js]],
    ['stretch 去弧线压平', () => [wxml, wxss.replace('transform: scaleY(.55);', 'transform: none;'), js]],
    ['落点圆点去弹跳动画', () => [wxml, wxss.replace('animation: tabLandDot .28s cubic-bezier(.32, 1.5, .64, 1) both;', 'animation: none;'), js]],
    ['交接写入作废（退化瞬移）', () => [wxml, wxss, js.replace('HANDOFF = { to: index, from, dir, at: Date.now() };', 'HANDOFF = null;')]],
    ['交接丢失方向 dir（退化上下抖动/无方向）', () => [wxml, wxss, js.replace("const dir = index > from ? 'l' : 'r';", "const dir = 'l';")]],
    ['stretch 宽度不拉长', () => [wxml, wxss, js.replace('indWidth: stretchWidth(index, f)', 'indWidth: LINE_W_RPX')]],
    ['落点圆点常态隐身（退回 opacity:0，M5）', () => [wxml, wxss.replace('box-shadow: 0 0 0 2rpx var(--tab-line-glow, rgba(245, 63, 63, .18));\n  opacity: 1;', 'box-shadow: 0 0 0 2rpx var(--tab-line-glow, rgba(245, 63, 63, .18));\n  opacity: 0;'), js]],
    ['stretch 期不隐藏落点圆点', () => [wxml, wxss.replace('.tab-ind.stretch .tab-landing-dot {\n  opacity: 0;\n  transform: scale(.4);\n}', '.tab-ind.stretch .tab-landing-dot { /* 变异：不隐藏 */ }'), js]],
    ['向左切无左预冲（退回旧左缘公式）', () => [wxml, wxss, js.replace('const stretchLeft = (i, from) => (i < from ? lineLeft(i) - OVER_RPX : lineLeft(from));', 'const stretchLeft = (i, from) => lineLeft(Math.min(from, i));')]],
    ['向左切右端倒缩（退回旧单向预冲宽度）', () => [wxml, wxss, js.replace('const stretchWidth = (i, from) => Math.abs(lineLeft(i) - lineLeft(from)) + LINE_W_RPX + OVER_RPX;', 'const stretchWidth = (i, from) => { const a = Math.min(from, i), b = Math.max(from, i); const over = i >= from ? OVER_RPX : -OVER_RPX; return Math.max(LINE_W_RPX, Math.round(lineLeft(b) + LINE_W_RPX + over - lineLeft(a))); };')]],
    ['垂直坐标压字（.tab-text 下移到 bottom:10rpx）', () => [wxml, wxss.replace('bottom: 20rpx;\n  text-align: center;', 'bottom: 10rpx;\n  text-align: center;'), js]]
  ];
  muts.forEach(([name, build]) => {
    const [w, s, j] = build();
    const n = coreFail(w, s, j);
    if (n > 0) ok('变异「' + name + '」→ 判红 ' + n + ' 项（改坏必抓）');
    else bad('变异「' + name + '」→ 假绿（判据未覆盖）');
  });
}

console.log('');
if (failed) { console.log('❌ 失败 ' + failed + ' 项'); process.exit(1); }
console.log('OK · 弹线落点 Tab 指示器校验通过');
