#!/usr/bin/env node
/**
 * 门禁：5 Tab 同向左右平滑转场与消除切页闪烁（v1.0.9.83）
 * ------------------------------------------------------------
 * 契约：① 底栏 HANDOFF 传递方向（to>from 左进场 'l' / to<from 右进场 'r'）
 *       ② page-anim.playReady 读后即清 tabEnterDir，loading=false 秒出不等 app.ready()
 *       ③ 5 页根节点挂 {{paDir}}，回访 lite 明显顺方向横滑 ±40px/.22s、无错峰无淡入，方向类 .pa-dir-r 镜像
 *       ④ 通长轨线 .tab-track 走 --tab-track 红色系深浅双真源（v1.0.9.85）
 *       ⑤ 尊重 prefers-reduced-motion，严守 WXSS 铁律（无 ~ / 无 prefers-color-scheme）
 *
 * 自证：静态契约 + 真跑 page-anim 回放 + 内存变异自证（M2 改坏必红）。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripComments = (t) => t.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

const TABS = ['home', 'timetable', 'classinfo', 'duty', 'mine'];
const js = read('miniprogram/custom-tab-bar/index.js');
const pageAnimSrc = read('miniprogram/utils/page-anim.js');
const appWxss = stripComments(read('miniprogram/app.wxss'));
const tabbarWxss = stripComments(read('miniprogram/custom-tab-bar/index.wxss'));
const tabbarWxml = stripComments(read('miniprogram/custom-tab-bar/index.wxml'));

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const has = (s, re, m) => (re.test(s) ? ok(m) : bad(m));

console.log('── ① 底栏交接方向');
has(js, /HANDOFF\s*=\s*\{\s*to:\s*index,\s*from,\s*dir,\s*at:\s*Date\.now\(\)\s*\}/, 'HANDOFF 带 dir');
has(js, /const\s+dir\s*=\s*index\s*>\s*from\s*\?\s*'l'\s*:\s*'r'/, 'to>from 向左进场(l) / to<from 向右进场(r)');
has(js, /app\.globalData\.tabEnterDir\s*=\s*h\.dir\s*\|\|\s*'l'/, 'syncActive 消费交接时下发方向');
has(tabbarWxml, /<view class="tab-track"\s*\/>/, '通长轨线节点在位（贯穿整排 5 个 Tab）');
has(tabbarWxss, /\.tab-track\s*\{[^}]*left:\s*0[^}]*right:\s*0/, '通长轨线 left:0/right:0 贯穿整排');
// v1.0.9.85：通长轨线必须是醒目红色系深浅双真源（防退回浅灰线 M1）
{
  const lightTrack = (/\.t-light\s*\{[\s\S]*?--tab-track:\s*rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(read('miniprogram/app.wxss')) || []).slice(1).map(Number);
  const darkTrack = (/\.t-dark\s*\{[\s\S]*?--tab-track:\s*rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(read('miniprogram/app.wxss')) || []).slice(1).map(Number);
  const isRed = (c) => c.length === 3 && c[0] >= 200 && c[0] > c[1] + 100 && c[0] > c[2] + 100;
  if (isRed(lightTrack) && isRed(darkTrack)) ok('通长轨线深浅双真源均为醒目红色系（' + lightTrack.join(',') + ' / ' + darkTrack.join(',') + '）');
  else bad('通长轨线不是红色系深浅双真源（用户明确要红线）：' + JSON.stringify([lightTrack, darkTrack]));
}

console.log('\n── ② page-anim 秒出与方向');
const anim = require(path.join(ROOT, 'miniprogram/utils/page-anim.js'));
has(pageAnimSrc, /const\s+g\s*=\s*\(app\s*&&\s*app\.globalData\)\s*\|\|\s*\{\}/, 'playReady 从 app.globalData 取方向');
has(pageAnimSrc, /g\.tabEnterDir\s*=\s*null/, '取走即清空（读后即清，不复用旧方向）');
has(pageAnimSrc, /if\s*\(page\.data\.loading\s*===\s*false\)\s*\{\s*go\(\);\s*return;\s*\}/, '本地/缓存秒出立即开播、不白等 app.ready()');
if (anim.LITE_X >= 32 && anim.LITE_X <= 48) ok('导出 LITE_X = ' + anim.LITE_X + 'px（顺方向明显横滑位移，32~48px）');
else bad('LITE_X 应在 32~48px，实得 ' + anim.LITE_X);
if (anim.LITE_MS >= 200 && anim.LITE_MS <= 240) ok('导出 LITE_MS = ' + anim.LITE_MS + 'ms（顺滑横滑时长，200~240ms）');
else bad('LITE_MS 应在 200~240ms，实得 ' + anim.LITE_MS);
if (anim.READY_MS > 0 && anim.READY_MS <= 200) ok('导出 READY_MS = ' + anim.READY_MS + 'ms（首帧就绪兜底收敛，去空白闪黑）');
else bad('READY_MS 应在 1~200ms，实得 ' + anim.READY_MS);

console.log('\n── ③ 5 Tab 页接线');
for (const p of TABS) {
  const wxml = stripComments(read('miniprogram/pages/' + p + '/index.wxml'));
  const src = read('miniprogram/pages/' + p + '/index.js');
  if (/\{\{paDir\}\}/.test(wxml) && /paDir:\s*'pa-dir-l'/.test(src) && /pageAnim\.playReady\(this,\s*app\)/.test(src)) {
    ok(p + ' 页：{{paDir}} + paDir 初值 + playReady(this, app) 接线完整');
  } else bad(p + ' 页接线不全（' + [
    /\{\{paDir\}\}/.test(wxml) ? '' : '缺 {{paDir}}',
    /paDir:\s*'pa-dir-l'/.test(src) ? '' : '缺 paDir 初值',
    /pageAnim\.playReady\(this,\s*app\)/.test(src) ? '' : '缺 playReady(this, app)'
  ].filter(Boolean).join('、') + '）');
}

console.log('\n── ④ app.wxss 左右镜像与 WXSS 铁律');
const kf = (name) => (new RegExp('@keyframes\\s+' + name + '\\s*\\{([\\s\\S]*?)\\n\\}').exec(appWxss) || [])[1] || '';
const xs = (name) => Array.from(kf(name).matchAll(/translateX\((-?\d+(?:\.\d+)?)px\)/g)).map(m => Number(m[1]));
const lA = xs('paInLiteA'), lB = xs('paInLiteB'), rA = xs('paInLiteAR'), rB = xs('paInLiteBR');
if (lA.length && lB.length && lA[0] === anim.LITE_X && lB[0] === anim.LITE_X && anim.LITE_X >= 32) ok('paInLiteA/B 向左进场 +' + anim.LITE_X + 'px（从右明显滑入，内容一致可重播）');
else bad('paInLiteA/B 位移异常：' + JSON.stringify([lA, lB]));
if (rA.length && rB.length && rA[0] === -anim.LITE_X && rB[0] === -anim.LITE_X && anim.LITE_X >= 32) ok('paInLiteAR/BR 向右进场 -' + anim.LITE_X + 'px（从左明显滑入，与左进场镜像对称）');
else bad('paInLiteAR/BR 位移异常：' + JSON.stringify([rA, rB]));
has(appWxss, /\.pa-lite-a\s+\.st-item\s*\{[^}]*animation:\s*paInLiteA\s+\.22s\s+cubic-bezier/, '回访横滑 .22s 柔和减速曲线');
has(appWxss, /\.pa-lite-a\s+\.st-item,\s*\.pa-lite-b\s+\.st-item[\s\S]{0,160}?will-change:\s*transform\s*;/, '回访 lite will-change 仅 transform（去 opacity 合成层重绘暗闪）');
has(appWxss, /\.pa-dir-r\.pa-lite-a\s+\.st-item\s*\{[^}]*paInLiteAR/, '.pa-dir-r 高权重覆盖 pa-lite-a');
has(appWxss, /\.pa-dir-r\.pa-lite-b\s+\.st-item\s*\{[^}]*paInLiteBR/, '.pa-dir-r 高权重覆盖 pa-lite-b');
has(appWxss, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]{0,400}?\.pa-dir-r\.pa-lite-a/, 'reduced-motion 覆盖方向类（去位移，只留淡入）');
if (!/\bopacity\s*:/.test(kf('paInLiteA') + kf('paInLiteB') + kf('paInLiteAR') + kf('paInLiteBR'))) ok('回访 lite 无 opacity（不整页重新淡入 = 不闪白）');
else bad('回访 lite 含 opacity（切页会整页重新淡入）');
if (!/\s~\s/.test(appWxss.split('\n').map(l => l.replace(/\/\*[\s\S]*?\*\//g, '')).join('\n'))) ok('app.wxss 无通用兄弟选择器 ~（真机编译铁律）');
else bad('app.wxss 出现 ~ 选择器（真机 fatal 编译失败）');
if (!/@media\s*\(prefers-color-scheme/.test(appWxss + tabbarWxss)) ok('未用 @media prefers-color-scheme（主题靠 .t-dark 类）');
else bad('出现禁用的 @media prefers-color-scheme');

console.log('\n── ⑤ page-anim 真跑回放');
{
  const mkPage = (data) => {
    const p = { data: Object.assign({ animSeq: 0, paReady: false, paDir: 'pa-dir-l', loading: false }, data), sets: [] };
    p.setData = (o) => { Object.assign(p.data, o); p.sets.push(o); };
    return p;
  };
  // 缓存秒出：loading=false 且 app.ready 永不 resolve → 仍应立即开播
  const p1 = mkPage({ loading: false });
  const app1 = { globalData: { tabEnterDir: 'r' }, ready: () => new Promise(() => {}) };
  anim.playReady(p1, app1);
  if (p1.data.paReady === true && p1.data.paDir === 'pa-dir-r' && app1.globalData.tabEnterDir === null) {
    ok('回放：本地秒出(loading=false) 立即 paReady + pa-dir-r，且读后清空 tabEnterDir');
  } else bad('回放：本地秒出未立即开播或未清空方向：' + JSON.stringify(p1.sets));
  // 回访切页：_animPlayedOnce=true，方向 'r' → 立即 pa-dir-r 且轮换 animSeq
  const p2 = mkPage({ animSeq: 1, paReady: true, paDir: 'pa-dir-l' });
  p2._animPlayedOnce = true;
  const app2 = { globalData: { tabEnterDir: 'r' } };
  anim.playReady(p2, app2);
  if (p2.data.paDir === 'pa-dir-r' && p2.data.animSeq === 2 && app2.globalData.tabEnterDir === null) {
    ok('回放：回访右进场 pa-dir-r + animSeq 轮换(1→2) 重播，方向读后即清');
  } else bad('回放：回访方向/轮换不对：' + JSON.stringify(p2.sets));
  // 无交接默认左进场
  const p3 = mkPage({ loading: false });
  anim.playReady(p3, { globalData: {} });
  if (p3.data.paDir === 'pa-dir-l') ok('回放：无交接默认 pa-dir-l（向左进场）');
  else bad('回放：无交接方向不是 pa-dir-l');
}

console.log('\n── ⑥ 内存变异自证（改坏必红）');
{
  const coreFail = (j, a, w) => {
    let n = 0;
    const jt = (re) => { if (!re.test(j)) n++; };
    const at = (re) => { if (!re.test(a)) n++; };
    const wt = (re) => { if (!re.test(w)) n++; };
    jt(/const\s+dir\s*=\s*index\s*>\s*from\s*\?\s*'l'\s*:\s*'r'/);
    jt(/app\.globalData\.tabEnterDir\s*=\s*h\.dir\s*\|\|\s*'l'/);
    at(/g\.tabEnterDir\s*=\s*null/);
    at(/if\s*\(page\.data\.loading\s*===\s*false\)\s*\{\s*go\(\);\s*return;\s*\}/);
    at(/\.pa-dir-r\.pa-lite-a\s+\.st-item\s*\{[^}]*paInLiteAR/);
    at(/\.pa-dir-r\.pa-lite-b\s+\.st-item\s*\{[^}]*paInLiteBR/);
    at(new RegExp('@keyframes\\s+paInLiteAR\\s*\\{[\\s\\S]*?translateX\\(-' + anim.LITE_X + 'px\\)'));
    at(/\.pa-lite-a\s+\.st-item,\s*\.pa-lite-b\s+\.st-item[\s\S]{0,160}?will-change:\s*transform\s*;/);
    if (/\bopacity\s*:/.test((/@keyframes\s+paInLiteA\s*\{([\s\S]*?)\n\}/.exec(a) || [])[1] || '')) n++;
    // 通长红线深浅双真源均须红色系（防退回浅灰）
    const lt = (/\.t-light\s*\{[\s\S]*?--tab-track:\s*rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(a) || []).slice(1).map(Number);
    const dt = (/\.t-dark\s*\{[\s\S]*?--tab-track:\s*rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(a) || []).slice(1).map(Number);
    const isRed = (c) => c.length === 3 && c[0] >= 200 && c[0] > c[1] + 100 && c[0] > c[2] + 100;
    if (!(isRed(lt) && isRed(dt))) n++;
    wt(/<view class="tab-track"\s*\/>/);
    return n;
  };
  if (coreFail(js, appWxss + '\n' + pageAnimSrc, tabbarWxml) === 0) ok('基线：真实源码核心判据全过');
  else bad('基线：真实源码核心判据未全过');
  const muts = [
    ['方向恒左（丢 to<from 右进场）', () => [js.replace("const dir = index > from ? 'l' : 'r';", "const dir = 'l';"), appWxss + '\n' + pageAnimSrc, tabbarWxml]],
    ['不读后清空 tabEnterDir', () => [js, appWxss + '\n' + pageAnimSrc.replace('g.tabEnterDir = null;', ''), tabbarWxml]],
    ['去掉本地秒出守卫', () => [js, appWxss + '\n' + pageAnimSrc.replace('if (page.data.loading === false) { go(); return; }', ''), tabbarWxml]],
    ['撤掉 .pa-dir-r 方向类规则', () => [js, appWxss.replace(/\.pa-dir-r\.pa-lite-a \.st-item \{[^}]*\}\n/, ''), tabbarWxml]],
    ['回访塞回 opacity 淡入', () => [js, appWxss.replace('@keyframes paInLiteA {\n  from { transform: translateX(' + anim.LITE_X + 'px); }', '@keyframes paInLiteA {\n  from { opacity: 0; transform: translateX(' + anim.LITE_X + 'px); }'), tabbarWxml]],
    ['撤掉通长轨线节点', () => [js, appWxss + '\n' + pageAnimSrc, tabbarWxml.replace('<view class="tab-track" />', '')]],
    ['回访横滑退回 ±6px（滑入体感消失）', () => [js, appWxss.replace(/translateX\(40px\)/g, 'translateX(6px)').replace(/translateX\(-40px\)/g, 'translateX(-6px)') + '\n' + pageAnimSrc, tabbarWxml]],
    ['通长红线退回浅灰（红线变灰）', () => [js, appWxss.replace('--tab-track: rgba(245, 63, 63, 0.45);', '--tab-track: rgba(120, 130, 150, 0.28);').replace('--tab-track: rgba(255, 107, 107, 0.48);', '--tab-track: rgba(200, 215, 245, 0.24);') + '\n' + pageAnimSrc, tabbarWxml]],
    ['回访 will-change 塞回 opacity（合成层重绘暗闪）', () => [js, appWxss.replace('will-change: transform;\n}', 'will-change: opacity, transform;\n}') + '\n' + pageAnimSrc, tabbarWxml]]
  ];
  muts.forEach(([name, build]) => {
    const [j, a, w] = build();
    const n = coreFail(j, a, w);
    if (n > 0) ok('变异「' + name + '」→ 判红 ' + n + ' 项（改坏必抓）');
    else bad('变异「' + name + '」→ 假绿（判据未覆盖）');
  });
}

console.log('\n── ⑦ 5 主页横向溢出防护（rework-1：±40px 横滑不撑出页面级水平滚动）');
{
  const ROOT_RULE = { home: '.home', timetable: '.tt', classinfo: '.ci', duty: '.dt', mine: '.mn' };
  const pageWxss = {};
  for (const p of TABS) pageWxss[p] = stripComments(read('miniprogram/pages/' + p + '/index.wxss'));
  const overflowFail = (map) => {
    let n = 0;
    for (const p of TABS) {
      const cls = ROOT_RULE[p].replace('.', '\\.');
      const rule = (new RegExp('(?:^|\\n)' + cls + '\\s*\\{([^}]*)\\}').exec(map[p]) || [])[1] || '';
      if (!/overflow(?:-x)?:\s*hidden/.test(rule)) n++;
    }
    return n;
  };
  if (overflowFail(pageWxss) === 0) ok('5 主页根节点（.home/.tt/.ci/.dt/.mn）均有 overflow[: -x]:hidden 横向溢出防护');
  else bad('5 主页存在缺横向溢出防护的根节点（±40px 横滑会撑出水平滚动）');
  const muts = [
    ['课表 .tt 去掉 overflow-x:hidden', () => Object.assign({}, pageWxss, { timetable: pageWxss.timetable.replace('overflow-x: hidden', '') })],
    ['首页 .home 去掉 overflow:hidden', () => Object.assign({}, pageWxss, { home: pageWxss.home.replace('overflow: hidden', '') })]
  ];
  muts.forEach(([name, build]) => {
    const n = overflowFail(build());
    if (n > 0) ok('变异「' + name + '」→ 判红 ' + n + ' 项（改坏必抓）');
    else bad('变异「' + name + '」→ 假绿（判据未覆盖）');
  });
}

console.log('');
if (failed) { console.log('❌ 失败 ' + failed + ' 项'); process.exit(1); }
console.log('OK · 5 Tab 同向左右平滑转场与消除切页闪烁校验通过');
