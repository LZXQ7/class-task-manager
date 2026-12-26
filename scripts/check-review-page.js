#!/usr/bin/env node
/**
 * 门禁：自习室（pkg-review）呈现契约、WXML 兼容与 setData 最小载荷守卫 + 内存变异自证（2026-12-27 · card#1217 / rework-1）
 * ==============================================================================
 * 校验 nav-bar/tClass 深浅双真源、page-meta 完整锁滚、禁 @media prefers-color-scheme 与 ~、
 * 纵向 scroll-view 显式 height、12 板块视图覆盖、setData 仅传当前视图、信息页 2×2「自习室」入口；
 * rework-1 追加 WXML 禁 .join(/<b>/缺 %、16 picker 绑 value+data-opt、rv- 类名一致、
 * 错题跳 chCards、摘抄本唯一 key、JS onShow/claimsCh/clozeAll 与 mock pk 守卫静态契约。
 * 用法：node scripts/check-review-page.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const MP = path.join(ROOT, 'miniprogram');
const read = (rel) => fs.readFileSync(path.join(MP, rel), 'utf8');
const WXML = 'pkg-review/index.wxml';
const WXSS = 'pkg-review/index.wxss';
const JS = 'pkg-review/index.js';
const VIEWS_JS = 'pkg-review/utils/views.js';
const CORE_JS = 'pkg-review/utils/core.js';
const MOCK_JS = 'pkg-review/utils/mock.js';
const GEN_JS = 'pkg-review/utils/gen.js';
const CI_WXML = 'pages/classinfo/index.wxml';
const CI_WXSS = 'pages/classinfo/index.wxss';
const CI_JS = 'pages/classinfo/index.js';
const FILES = [WXML, WXSS, JS, VIEWS_JS, CORE_JS, MOCK_JS, GEN_JS, CI_WXML, CI_WXSS, CI_JS];
const stripCss = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

function audit(F) {
  const bad = [];
  const chk = (cond, name) => { if (!cond) bad.push(name); };
  const wxml = F[WXML] || '', wxss = F[WXSS] || '', js = F[JS] || '';
  const viewsJs = F[VIEWS_JS] || '', coreJs = F[CORE_JS] || '', mockJs = F[MOCK_JS] || '', genJs = F[GEN_JS] || '';
  const ciWxml = F[CI_WXML] || '', ciWxss = F[CI_WXSS] || '', ciJs = F[CI_JS] || '';
  const css = stripCss(wxss);

  // ① 全站统一 nav-bar 与 tClass 深浅双真源
  chk(/<nav-bar title="自习室" show-back="\{\{true\}\}" bind:back="onBack"\s*\/>/.test(wxml), '统一 <nav-bar title="自习室" show-back="{{true}}" />');
  chk(/class="page page-fade \{\{tClass\}\} rv-page"/.test(wxml), '页面根节点带 {{tClass}} 深浅双色真源');
  chk(/theme\.mount\(this\)/.test(js) && /theme\.unmount\(this\)/.test(js) && /theme\.rootClass\(\)/.test(js), 'JS 挂载/卸载 theme 并 rootClass 首帧');
  chk(!/theme\.rootClass\(\)/.test(wxss), 'WXSS 不自行构造主题类');

  // ② 多弹层 page-meta 完整锁滚 + 纵向 scroll-view 显式 height
  const meta = (wxml.match(/<page-meta[^>]*>/) || [])[0] || '';
  chk(/page-style=/.test(meta) && /overflow:hidden/.test(meta), 'page-meta 含 overflow:hidden 锁滚');
  chk(/searchShow/.test(meta) && /cheatShow/.test(meta), 'page-meta 锁滚覆盖搜索与急救小抄两弹层');
  const scrolls = wxml.match(/<scroll-view[^>]*>/g) || [];
  const vertical = scrolls.filter((s) => /scroll-y/.test(s));
  chk(vertical.length >= 2 && vertical.every((s) => /height:\d+rpx/.test(s)), '纵向 scroll-view 全部显式 height');

  // ③ WXSS 硬约束：禁 @media prefers-color-scheme、禁 ~ 选择器、var(--*) 有真源或兜底
  chk(!/@media\s*\([^)]*prefers-color-scheme/.test(css), 'WXSS 禁 @media prefers-color-scheme');
  chk(!/(^|[^~=])~([^=]|$)/m.test(css.replace(/url\([^)]*\)/g, '')), 'WXSS 禁通用兄弟选择器 ~');
  const defined = new Set();
  let m;
  const defRe = /(--[a-z0-9-]+)\s*:/g;
  const appCss = stripCss(read('app.wxss'));
  [appCss, css].forEach((src) => { while ((m = defRe.exec(src)) !== null) defined.add(m[1]); });
  const usedRe = /var\((--[a-z0-9-]+)(?:\s*,|\))/g;
  const undef = [];
  while ((m = usedRe.exec(css)) !== null) {
    const ctx = css.slice(m.index, m.index + m[0].length + 24);
    if (!defined.has(m[1]) && !/,/.test(ctx.slice(0, m[0].length))) undef.push(m[1]);
  }
  chk(undef.length === 0, 'WXSS var(--*) 均有真源定义或兜底（' + undef.join(',') + '）');
  chk(/\.rv-sheet-num\.flag\s*\{/.test(css), 'WXSS 补 .rv-sheet-num.flag 样式');

  // ④ 组件保留属性：nav-bar 标签禁 id/class/style/slot
  const navTag = (wxml.match(/<nav-bar[^>]*>/) || [])[0] || '';
  chk(!/\s(id|class|style|slot)=/.test(navTag), 'nav-bar 组件未使用保留属性 id/class/style/slot');

  // ⑤ 12 板块视图覆盖 + setData 最小载荷
  const views = ['home', 'map', 'cards', 'visual', 'tpl', 'quiz', 'blitz', 'mock', 'gen', 'wrong', 'progress', 'source'];
  views.forEach((v) => chk(wxml.indexOf('wx:if="{{view === \'' + v + '\'}}"') >= 0, '视图渲染块 ' + v));
  chk(/patch\[v\] = V\.buildView\(v,/.test(js) && /this\.setData\(patch\)/.test(js), '_render 仅 setData 当前视图字段');
  chk(/this\.ui\.view = v;/.test(js) && /_switch\(v\)/.test(js), '单页 view 切换编排');

  // ⑥ 信息页第 4 格「自习室」入口 + 2×2 网格
  chk(/data-key="review"/.test(ciWxml) && /<text class="ci-tool-name">自习室<\/text>/.test(ciWxml), '信息页新增第 4 格「自习室」');
  chk(/习概 · 期末复习/.test(ciWxml), '「自习室」副标题为「习概 · 期末复习」');
  chk(/grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/.test(stripCss(ciWxss)), '小工具网格适配为 2×2');
  chk(/key === 'review'/.test(ciJs) && /\/pkg-review\/index/.test(ciJs), 'onToolTap 跳转 /pkg-review/index');

  // ⑦ rework-1 WXML 兼容性、picker 真值绑定与 rv- 类名一致
  chk(!/\.join\s*\(/.test(wxml), 'WXML 禁 .join( 方法调用（采分点用预拼文本字段）');
  chk(/hitKeywordsText/.test(wxml) && /missKeywordsText/.test(wxml), '采分点直显 hit/missKeywordsText 预拼字段');
  chk(!/<b>|<\/b>/.test(wxml), 'WXML 禁非法 HTML <b> 标签');
  chk(/style="width:\{\{home\.mastery\}\}%"/.test(wxml), 'rv-bar-in width 补全 % 单位');
  const pickers = wxml.match(/<picker\b[^>]*>/g) || [];
  chk(pickers.length === 16, '16 处 selector picker 齐全');
  chk(pickers.every((p) => /value="\{\{[^}]+\}\}"/.test(p) && /data-opt="[^"]+"/.test(p)), '全部 picker 绑定当前下标 value 与 data-opt 真值源');
  chk(!/class="[^"]*\brv-(?:metric-v|kpi-num|bold)\s+(?:red|blue|green|gold)\b[^"]*"/.test(wxml), 'rv-metric-v/rv-kpi-num/rv-bold 禁裸用 red/blue/green/gold');
  chk(/rv-bold \{\{item\.color === 'green' \? 'rv-green' : \(item\.color === 'gold' \? 'rv-gold' : 'rv-red'\)\}\}/.test(wxml), 'rv-bold 动态三元输出 rv- 前缀色类名');
  chk(/data-act="chCards"[^>]*>回看本章概念卡/.test(wxml), '错题「回看本章概念卡」绑 chCards（非 cardPracticeCh）');
  chk(/wx:for="\{\{tpl\.claims\}\}" wx:key="idx"/.test(wxml) && /data-key="claim_\{\{item\.idx\}\}_\{\{index\}\}"/.test(wxml), '摘抄本 wx:key 与 cloze key 用唯一 idx');

  // ⑧ rework-1 JS 生命周期、状态语义与类名真源静态契约
  chk(/onShow\(\)\s*\{/.test(js) && /_startMockClock\(\)/.test(js), 'index.js 含 onShow 计时器恢复并复用 _startMockClock');
  chk(/claimsCh: 'ALL'/.test(js) && /'claim_' \+ c\.idx/.test(js), 'defaultUi claimsCh=ALL 且 clozeAll 同步 claim 唯一序号');
  chk(!/return fn\(S, ui, uiGen, uiBlitz, uiMock, nowMs\);/.test(viewsJs) && /case 'blitz': return buildBlitz\(S, ui, uiBlitz\);/.test(viewsJs), 'buildView 显式分发各视图参数（禁 6 参透传）');
  chk(/hitKeywordsText:\s*hitKeywords\.join\('、'\)/.test(coreJs), 'analyzeRubric 预拼 hit/missKeywordsText 单真源');
  chk(!/let cls = '(?:blitz-btn|gq-opt|sheet-num)'/.test(viewsJs + mockJs + genJs), 'JS 侧禁裸用 blitz-btn/gq-opt/sheet-num');
  chk(/const ok = pk !== '' && \(s\.answer \|\| qq\.answer \|\| ''\)/.test(mockJs), 'mock.js 答题卡交卷判对含 pk!==\'\' 空选守卫');

  return bad;
}

console.log('===== 门禁 check-review-page（自习室呈现契约 + 18 组内存变异自证）=====');
function load() {
  const F = {};
  FILES.forEach((rel) => { F[rel] = read(rel); });
  return F;
}
const F = load();
let pass = 0, fail = 0;
function report(bad, label) {
  if (bad.length === 0) { pass++; console.log('  [OK] ' + label); }
  else { fail++; console.log('  [NG] ' + label + ' => ' + bad.slice(0, 3).join('; ')); }
}
report(audit(F), '实态：呈现契约与 setData 最小载荷');

const MUTANTS = [
  ['变异1：nav-bar 标题改回「习概复习」', (f) => { f[WXML] = f[WXML].replace('title="自习室"', 'title="习概复习"'); }],
  ['变异2：根节点去掉 {{tClass}}', (f) => { f[WXML] = f[WXML].replace('{{tClass}} rv-page', 'rv-page'); }],
  ['变异3：WXSS 塞回 @media prefers-color-scheme', (f) => { f[WXSS] += '\n@media (prefers-color-scheme: dark) { .rv-page { color: #fff; } }\n'; }],
  ['变异4：page-meta 漏掉搜索锁滚', (f) => { f[WXML] = f[WXML].replace('(searchShow || cheatShow)', '(cheatShow)'); }],
  ['变异5：小工具网格退回 3 列', (f) => { f[CI_WXSS] = f[CI_WXSS].replace('repeat(2, minmax(0, 1fr))', 'repeat(3, minmax(0, 1fr))'); }],

  ['变异6：WXML 塞回 .join(', (f) => { f[WXML] = f[WXML].replace('hitKeywordsText}}', "hitKeywords.join('、')}}"); }],
  ['变异7：WXML 塞回非法 <b> 标签', (f) => { f[WXML] = f[WXML].replace('<text class="rv-bold">考点解析：</text>', '<b>考点解析：</b>'); }],
  ['变异8：rv-bar-in width 去掉 %', (f) => { f[WXML] = f[WXML].replace('style="width:{{home.mastery}}%"', 'style="width:{{home.mastery}}"'); }],
  ['变异9：picker 去掉下标 value 绑定', (f) => { f[WXML] = f[WXML].replace('value="{{cards.chIdx}}" ', ''); }],
  ['变异10：错题按钮退回 cardPracticeCh', (f) => { f[WXML] = f[WXML].replace('data-act="chCards" data-id="{{item.ch}}"', 'data-act="cardPracticeCh" data-id="{{item.ch}}"'); }],
  ['变异11：摘抄本 wx:key 退回 ch', (f) => { f[WXML] = f[WXML].replace('wx:for="{{tpl.claims}}" wx:key="idx"', 'wx:for="{{tpl.claims}}" wx:key="ch"'); }],
  ['变异12：WXSS 删除 .rv-sheet-num.flag', (f) => { f[WXSS] = f[WXSS].replace(/\.rv-sheet-num\.flag \{[^}]*\}\n/, ''); }],
  ['变异13：index.js 删除 onShow 恢复', (f) => { f[JS] = f[JS].replace(/  onShow\(\) \{[\s\S]*?\n  \},\n/, ''); }],
  ['变异14：defaultUi 去掉 claimsCh:ALL', (f) => { f[JS] = f[JS].replace("cardKnown: 'ALL', cardKw: '', claimsCh: 'ALL'", "cardKnown: 'ALL', cardKw: ''"); }],
  ['变异15：buildView 退回 6 参一律透传', (f) => { f[VIEWS_JS] = f[VIEWS_JS].replace("case 'blitz': return buildBlitz(S, ui, uiBlitz);", "case 'blitz': return buildBlitz(S, ui, uiGen);"); }],
  ['变异16：analyzeRubric 去掉预拼文本字段', (f) => { f[CORE_JS] = f[CORE_JS].replace("hitKeywordsText: hitKeywords.join('、'), missKeywordsText: missKeywords.join('、'),", ''); }],
  ['变异17：mock.js 答题卡去掉 pk 守卫', (f) => { f[MOCK_JS] = f[MOCK_JS].replace("const ok = pk !== '' && (s.answer || qq.answer || '')", "const ok = (s.answer || qq.answer || '')"); }],
  ['变异18：rv-bold 动态三元退回裸色类名', (f) => { f[WXML] = f[WXML].replace("? 'rv-green' : (item.color === 'gold' ? 'rv-gold' : 'rv-red')", "? 'green' : (item.color === 'gold' ? 'gold' : 'red')"); }]
];
console.log('── 反向变异自证（改坏必红）');
MUTANTS.forEach(([name, make]) => {
  const f = Object.assign({}, F);
  make(f);
  const bad = audit(f);
  if (bad.length > 0) { pass++; console.log('  [OK] ' + name + '（抓到：' + bad[0] + '）'); }
  else { fail++; console.log('  [NG] ' + name + ' => 未捕获变异（假绿）'); }
});
console.log('===================================================');
console.log('门禁结果 通过=' + pass + ' 失败=' + fail);
if (fail > 0) process.exitCode = 1;
