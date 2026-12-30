#!/usr/bin/env node
/**
 * 门禁：自习室（pkg-review）呈现契约、WXML 兼容与 setData 最小载荷守卫 + 内存变异自证（2026-12-27 · card#1217 / rework-1）
 * ==============================================================================
 * 校验 nav-bar/tClass 深浅双真源、page-meta 完整锁滚、禁 @media prefers-color-scheme 与 ~、
 * 纵向 scroll-view 显式 height、12 板块视图覆盖、setData 仅传当前视图；
 * rework-1 追加 WXML 禁 .join(/<b>/缺 %、16 picker 绑 value+data-opt、rv- 类名一致、
 * 错题跳 chCards、摘抄本唯一 key、JS onShow/claimsCh/clozeAll 与 mock pk 守卫静态契约；
 * 1.0.9.87 追加 _syncTimers 单一真源、防重入、_openCards、revealAll/fold 与 blitz/gen 守卫静态契约；
 * 1.0.9.89 校准为信息页 3 格单排缩小布局且已移除 review 入口、「我的」页仅本人真实超管可见
 * 「自习室」入口与跳转、pkg-review onLoad 同口径守卫。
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
const BLITZ_JS = 'pkg-review/utils/blitz.js';
const QUIZ_JS = 'pkg-review/utils/quiz.js';
const STARS_JS = 'pkg-review/utils/stars.js';
const DATA_INDEX = 'pkg-review/data/index.js';
const DATA_META = 'pkg-review/data/meta.js';
const CI_WXML = 'pages/classinfo/index.wxml';
const CI_WXSS = 'pages/classinfo/index.wxss';
const CI_JS = 'pages/classinfo/index.js';
const MINE_WXML = 'pages/mine/index.wxml';
const MINE_JS = 'pages/mine/index.js';
const FILES = [WXML, WXSS, JS, VIEWS_JS, CORE_JS, MOCK_JS, GEN_JS, BLITZ_JS, QUIZ_JS, STARS_JS, DATA_INDEX, DATA_META, CI_WXML, CI_WXSS, CI_JS, MINE_WXML, MINE_JS];
const stripCss = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
/** 按选择器精确抽 CSS 块（锚点含选择器本身，防宽泛词代理假绿 M2） */
function blockOf(src, sel) {
  const m = new RegExp('(?:^|\\n)[ \\t]*' + sel.replace(/\./g, '\\.') + '\\s*\\{').exec(src);
  if (!m) return '';
  const open = src.indexOf('{', m.index + m[0].length - 1);
  if (open < 0) return '';
  let d = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') d++;
    else if (src[i] === '}' && --d === 0) return src.slice(open, i + 1);
  }
  return '';
}

function audit(F) {
  const bad = [];
  const chk = (cond, name) => { if (!cond) bad.push(name); };
  const wxml = F[WXML] || '', wxss = F[WXSS] || '', js = F[JS] || '';
  const viewsJs = F[VIEWS_JS] || '', coreJs = F[CORE_JS] || '', mockJs = F[MOCK_JS] || '', genJs = F[GEN_JS] || '', blitzJs = F[BLITZ_JS] || '';
  const ciWxml = F[CI_WXML] || '', ciWxss = F[CI_WXSS] || '', ciJs = F[CI_JS] || '';
  const mineWxml = F[MINE_WXML] || '', mineJs = F[MINE_JS] || '';
  const css = stripCss(wxss);

  // ① 全站统一 nav-bar 与 tClass 深浅双真源
  chk(/<nav-bar title="自习室" show-back="\{\{true\}\}" bind:back="onBack"\s*\/>/.test(wxml), '统一 <nav-bar title="自习室" show-back="{{true}}" />');
  chk(/class="page page-fade \{\{tClass\}\} rv-page"/.test(wxml), '页面根节点带 {{tClass}} 深浅双色真源');
  chk(/theme\.mount\(this\)/.test(js) && /theme\.unmount\(this\)/.test(js) && /theme\.rootClass\(\)/.test(js), 'JS 挂载/卸载 theme 并 rootClass 首帧');
  chk(!/theme\.rootClass\(\)/.test(wxss), 'WXSS 不自行构造主题类');

  // ② 多弹层 page-meta 完整锁滚 + 纵向 scroll-view 显式 height
  const meta = (wxml.match(/<page-meta[^>]*>/) || [])[0] || '';
  chk(/page-style=/.test(meta) && /overflow:hidden/.test(meta), 'page-meta 含 overflow:hidden 锁滚');
  chk(/searchShow/.test(meta) && /cheatShow/.test(meta) && /backupShow/.test(meta), 'page-meta 锁滚覆盖搜索、急救小抄与备份恢复三弹层');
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

  // ⑥ 信息页小工具 3 格单排缩小布局 + 已移除「自习室」入口（1.0.9.89 card#1241）
  chk(!/data-key="review"/.test(ciWxml) && !/<text class="ci-tool-name">自习室<\/text>/.test(ciWxml), '信息页已移除「自习室」入口');
  chk((ciWxml.match(/class="ci-tool"/g) || []).length === 3
    && /data-key="lottery"/.test(ciWxml) && /data-key="shuffle"/.test(ciWxml) && /data-key="aa"/.test(ciWxml),
  '信息页小工具保留抽奖/排序/AA 三格');
  chk((ciWxml.match(/<view class="ci-tool-ic"><app-icon[^>]*size="\{\{32\}\}" \/>/g) || []).length === 3, '小工具三格图标均缩小为 32');
  const ciCss = stripCss(ciWxss);
  chk(/grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/.test(blockOf(ciCss, '.ci-tools-grid'))
    && /gap:\s*12rpx/.test(blockOf(ciCss, '.ci-tools-grid')), '小工具网格一行三列且间距 12rpx');
  chk(/padding:\s*18rpx 8rpx/.test(blockOf(ciCss, '.ci-tool'))
    && /border-radius:\s*18rpx/.test(blockOf(ciCss, '.ci-tool')), '小工具卡片缩小内边距与圆角');
  chk(/width:\s*52rpx/.test(blockOf(ciCss, '.ci-tool-ic'))
    && /height:\s*52rpx/.test(blockOf(ciCss, '.ci-tool-ic')), '小工具图标容器缩小为 52rpx');
  chk(/font-size:\s*24rpx/.test(blockOf(ciCss, '.ci-tool-name'))
    && /font-size:\s*20rpx/.test(blockOf(ciCss, '.ci-tool-sub')), '小工具主副标题字号缩小');
  chk(!/key === 'review'/.test(ciJs) && !/\/pkg-review\/index/.test(ciJs)
    && /\?classId='/.test(ciJs), 'onToolTap 移除 review 跳转且三工具仍带 classId');

  // ⑦ 「我的」页仅本人真实超管可见入口 + 跳转 + pkg-review 同口径守卫
  chk(/wx:if="\{\{isSuper && realIsSuper && !demo\}\}"[^>]*bindtap="openReview"/.test(mineWxml)
    && /<text class="mn-row-text">自习室<\/text>/.test(mineWxml),
  '「我的」页管理卡「自习室」入口按 isSuper && realIsSuper && !demo 显隐');
  chk(/openReview\(\) \{[\s\S]*?app\.globalData\.demo[\s\S]*?app\.isSuper\(\)[\s\S]*?app\.isRealSuper\(\)[\s\S]*?\/pkg-review\/index/.test(mineJs),
  'mine openReview 运行时三重身份校验后跳转 /pkg-review/index');
  chk(/onLoad\(\) \{[\s\S]*?app\.isSuper && app\.isSuper\(\) && app\.isRealSuper && app\.isRealSuper\(\) && !g\.demo[\s\S]*?wx\.showToast[\s\S]*?wx\.navigateBack\(\{ fail: \(\) => wx\.switchTab\(\{ url: '\/pages\/home\/index' \}\) \}\)[\s\S]*?return;/.test(js),
  'pkg-review onLoad 同口径守卫 + 友好提示 + navigateBack 失败回首页');

  // ⑧ rework-1 WXML 兼容性、picker 真值绑定与 rv- 类名一致
  chk(!/\.join\s*\(/.test(wxml), 'WXML 禁 .join( 方法调用（采分点用预拼文本字段）');
  chk(/hitKeywordsText/.test(wxml) && /missKeywordsText/.test(wxml), '采分点直显 hit/missKeywordsText 预拼字段');
  chk(!/<b>|<\/b>/.test(wxml), 'WXML 禁非法 HTML <b> 标签');
  chk(/style="width:\{\{home\.mastery\}\}%"/.test(wxml), 'rv-bar-in width 补全 % 单位');
  const pickers = wxml.match(/<picker\b[^>]*>/g) || [];
  chk(pickers.length === 18, '18 处 selector picker 齐全（含错题按章/来源快筛 2 处）');
  chk(pickers.every((p) => /value="\{\{[^}]+\}\}"/.test(p) && /data-opt="[^"]+"/.test(p)), '全部 picker 绑定当前下标 value 与 data-opt 真值源');
  chk(!/class="[^"]*\brv-(?:metric-v|kpi-num|bold)\s+(?:red|blue|green|gold)\b[^"]*"/.test(wxml), 'rv-metric-v/rv-kpi-num/rv-bold 禁裸用 red/blue/green/gold');
  chk(/rv-bold \{\{item\.color === 'green' \? 'rv-green' : \(item\.color === 'gold' \? 'rv-gold' : 'rv-red'\)\}\}/.test(wxml), 'rv-bold 动态三元输出 rv- 前缀色类名');
  chk(/data-act="chCards"[^>]*>回看本章概念卡/.test(wxml), '错题「回看本章概念卡」绑 chCards（非 cardPracticeCh）');
  chk(/wx:for="\{\{tpl\.claims\}\}" wx:key="idx"/.test(wxml) && /data-key="claim_\{\{item\.idx\}\}_\{\{index\}\}"/.test(wxml), '摘抄本 wx:key 与 cloze key 用唯一 idx');

  // ⑨ rework-1 JS 生命周期、状态语义与类名真源静态契约
  chk(/onShow\(\)\s*\{[\s\S]*?_syncTimers\(\);/.test(js) && /_switch\(v\) \{[\s\S]*?_syncTimers\(\);/.test(js)
    && /_syncTimers\(\) \{[\s\S]*?_startBlitzClock\(false\)/.test(js) && /_syncTimers\(\) \{[\s\S]*?_startMockClock\(\)/.test(js),
  'index.js onShow/_switch 共用 _syncTimers 单一真源（blitz false 续计 + mock 恢复）');
  chk(/ub\.picked === null && ub\.idx < ub\.list\.length/.test(js), '_syncTimers 闪电战续计含 idx<list.length 结算态守卫');
  chk(/if \(!q\) return null;/.test(blitzJs), 'blitz.js pickBlitz 越界守卫 if (!q) return null');
  chk(/if \(reset !== false\) this\.uiBlitz\.leftMs = 15000;/.test(js)
    && /this\.uiBlitz\.startAt = Date\.now\(\) - \(15000 - this\.uiBlitz\.leftMs\);/.test(js),
  '_startBlitzClock(reset) 参数化且续计按剩余 leftMs 反推 startAt');
  chk(/case 'quizSubmit': \{\s*if \(this\.ui\.submitted\) return;/.test(js)
    && /case 'quizGradeShort': \{\s*if \(!this\.ui\.grading\) return;/.test(js),
  '练习场 quizSubmit/quizGradeShort 防重入守卫');
  chk(/_openCards\(ch, kw\) \{[\s\S]*?cardLevel = 'ALL';[\s\S]*?cardKnown = 'ALL';[\s\S]*?cardKw = kw \|\| '';/.test(js)
    && (js.match(/this\._openCards\(/g) || []).length >= 3,
  '_openCards 单一真源复位筛选并收口三处入口');
  chk(/g\.revealed\[s\.id\] = true; g\.fold\[s\.id\] = false;/.test(js), 'revealAll 同步清 fold');
  chk(/picked\.length > 0 && !!f\.revealed\[q\.id\]/.test(genJs), 'gen.js 单选 graded 含 picked.length>0 守卫');
  chk(/wx:if="\{\{item\.graded \|\| item\.showAns\}\}"[^>]*data-op="fold"/.test(wxml),
  '练习模式客观题在 item.graded || item.showAns 显示收起/展开解析按钮');
  chk(/if \(g\.mode === 'practice' && isObj && !graded\) g\.revealed\[ds\.id\] = !g\.revealed\[ds\.id\];/.test(js),
  'case fold 对未 graded 客观题切换 revealed 保证收起按钮生效');
  chk(/claimsCh: 'ALL'/.test(js) && /'claim_' \+ c\.idx/.test(js), 'defaultUi claimsCh=ALL 且 clozeAll 同步 claim 唯一序号');
  chk(!/return fn\(S, ui, uiGen, uiBlitz, uiMock, nowMs\);/.test(viewsJs) && /case 'blitz': return buildBlitz\(S, ui, uiBlitz\);/.test(viewsJs), 'buildView 显式分发各视图参数（禁 6 参透传）');
  chk(/hitKeywordsText:\s*hitKeywords\.join\('、'\)/.test(coreJs), 'analyzeRubric 预拼 hit/missKeywordsText 单真源');
  chk(!/let cls = '(?:blitz-btn|gq-opt|sheet-num)'/.test(viewsJs + mockJs + genJs), 'JS 侧禁裸用 blitz-btn/gq-opt/sheet-num');
  chk(/const ok = pk !== '' && \(s\.answer \|\| qq\.answer \|\| ''\)/.test(mockJs), 'mock.js 答题卡交卷判对含 pk!==\'\' 空选守卫');

  // ⑩ 1.0.9.88 模考断点续答草稿 + 错题快筛静态契约
  chk(/const DRAFT_KEY = 'xigai_mock_draft_v1';/.test(mockJs)
    && /function isValidDraft\(d\)/.test(mockJs) && /function serializeDraft\(uiMock, savedAt\)/.test(mockJs)
    && /function restoreMockFromDraft\(d\)/.test(mockJs),
  'mock.js 草稿独立键 xigai_mock_draft_v1 + 序列化/结构校验/恢复纯函数');
  chk(/this\.mockDraft = M\.loadDraft\(wx\);/.test(js) && /_saveMockDraft\(throttleText\)/.test(js)
    && /onHide\(\) \{ this\._saveMockDraft\(false\); this\._clearTimers\(\); \}/.test(js)
    && /v !== 'mock' && this\.uiMock && this\.uiMock\.active && !this\.uiMock\.submitted\) this\._saveMockDraft\(false\)/.test(js),
  'index.js onLoad 读草稿 + onHide/_switch 切板块落盘（含节流参数）');
  chk(/if \(v === 'mock' && patch\.mock\.phase === 'intro' && this\.mockDraft\)/.test(js)
    && /patch\.mock\.draft = M\.draftSummary\(this\.mockDraft\);/.test(js)
    && /case 'mockResume':/.test(js) && /case 'mockDiscard':/.test(js)
    && /M\.gradeMockExam\(this\.S, this\.uiMock\);\s*this\._clearMockDraft\(\);/.test(js)
    && /case 'mockExit':[^\n]*this\._clearMockDraft\(\);/.test(js),
  'intro 显示续答摘要 + 恢复/放弃/交卷/退出清理草稿闭环');
  chk(/wrongCh: 'ALL', wrongFrom: 'ALL', wrongUnattributed: false/.test(js)
    && /case 'wrongCh':/.test(js) && /case 'wrongFrom':/.test(js)
    && /case 'wrongFilterToggle':/.test(js) && /case 'wrongRedoOne':/.test(js),
  '错题按章/来源/未归因快筛与单题重做点击分发');
  chk(/data-act="mockResume"/.test(wxml) && /data-act="mockDiscard"/.test(wxml)
    && /mock\.draft\.answered/.test(wxml) && /mock\.draft\.clock/.test(wxml)
    && /data-act="wrongCh"/.test(wxml) && /data-act="wrongFrom"/.test(wxml)
    && /data-act="wrongFilterToggle"/.test(wxml) && /data-act="wrongRedoOne"/.test(wxml),
  'WXML 续答提示条 + 错题快筛胶囊 + 单题重做按钮');
  chk(/chOptions: chOptions, fromOptions: fromOptions,/.test(viewsJs)
    && /filteredCount: list\.length,/.test(viewsJs) && /total: ids\.length, due: due\.length,/.test(viewsJs),
  'buildWrong 只过滤展示列表、保留全量 total/due 统计');
  // 1.0.9.88-rework-1：onUnload 冲刷 + 开考即落盘 + isValidDraft 深层类型 fail-closed
  chk(/onUnload\(\) \{ this\._saveMockDraft\(false\); this\._clearTimers\(\);/.test(js)
    && /_startMock\(\) \{[\s\S]*?this\._startMockClock\(\);\s*this\._saveMockDraft\(false\);/.test(js),
  'index.js onUnload 清定时器前冲刷草稿 + _startMock 开考即落盘');
  chk(/Object\.keys\(d\.pick\)\.every\(/.test(mockJs) && /Array\.isArray\(d\.pick\[k\]\)/.test(mockJs)
    && /typeof d\.text\[k\] === 'string'/.test(mockJs) && /typeof d\.flags\[k\] === 'boolean'/.test(mockJs)
    && /if \(!pickOk \|\| !textOk \|\| !flagsOk\) return false;/.test(mockJs),
  'mock.js isValidDraft 深层 fail-closed 校验（pick 字符串数组 / text 字符串 / flags 布尔）');

  // ⑪ 1.0.9.91 每日巡检：类似题折叠态复位与搜题直达统计复位静态契约
  chk(/_clearGenAnswer\(\) \{[\s\S]*?this\.uiGen\.fold = \{\};/.test(js),
  '_clearGenAnswer 同步清 fold（切背诵/重作答不残留收起态）');
  chk(/uiGen\.optShuffle = keep;\s*uiGen\.pick = \{\}; uiGen\.submitted = false; uiGen\.revealed = \{\}; uiGen\.checked = \{\}; uiGen\.fold = \{\}; uiGen\.grade = null;/.test(genJs),
  'gReshuffleOptions 同步清 fold（重排选项后解析可展开）');
  chk(/g\.pick\[q\.id\] = \[\]; g\.revealed\[q\.id\] = false; delete g\.fold\[q\.id\];/.test(js)
    && /g\.pick\[q\.id\] = \[ch\]; g\.revealed\[q\.id\] = true; g\.fold\[q\.id\] = false;/.test(js),
  '单选 pick 反选取消删 fold、改选置 fold=false');
  chk(/this\.ui\.qCorrect = null; this\.ui\.sessionRight = 0; this\.ui\.sessionTotal = 0;\s*this\.ui\.quizModeLabel = '秒搜直达单题';/.test(js),
    'searchHit 直达单题清零 sessionRight/sessionTotal（不残留上轮本组统计）');

  // ⑫ 2026-12-28 方案3：标星收藏夹 + 本机进度备份/恢复静态契约（断言只增不减）
  const starsJs = F[STARS_JS] || '';
  chk(/const ST = require\('\.\/utils\/stars'\);/.test(js), 'index.js 接入 stars 单一真源');
  chk(/stars: \{\}/.test(coreJs)
    && /s\.stars = Object\.assign\(\{\}, \(o && o\.stars\) \|\| \{\}\);/.test(coreJs),
    'core.js defaultState/normState 向后兼容扩展可选 stars');
  chk(/function parseBackupText\(raw\)/.test(starsJs)
    && /if \(!validStateShape\(parsed\.state\)\) return null;/.test(starsJs)
    && /try \{ parsed = JSON\.parse\(raw\); \} catch \(e\) \{ return null; \}/.test(starsJs),
    'stars.js 备份恢复严格 schema 校验 fail-closed');
  chk(/cardStarOnly: false, claimStarOnly: false/.test(js)
    && /case 'star':/.test(js) && /case 'cardStarOnly':/.test(js)
    && /case 'claimStarOnly':/.test(js) && /case 'starPractice':/.test(js)
    && /case 'starGo':/.test(js), '标星切换/仅看已标星/速刷点击分发在位');
  chk(/case 'backup':/.test(js) && /case 'backupRestore':/.test(js)
    && /ST\.parseBackupText\(this\.data\.backupText\)/.test(js)
    && /if \(!parsed\) \{ this\._toast\('备份内容格式不正确，未覆盖现有进度'\); return; \}/.test(js)
    && /backupShow: false, backupText: ''/.test(js)
    && /lockScroll: !!\(this\.data\.searchShow \|\| this\.data\.cheatShow \|\| this\.data\.backupShow\)/.test(js),
    '备份/恢复弹层锁滚同源 + fail-closed 恢复');
  chk(/if \(ui\.cardStarOnly\) list = list\.filter/.test(viewsJs)
    && /starred: ST\.isStarred\(S, ST\.starKey\('c', c\.id\)\)/.test(viewsJs),
    'buildCards 仅看已标星快筛与标星态派生');
  chk((wxml.match(/data-act="star"[^>]*catchtap="onTap"/g) || []).length === 3
    && !/data-act="star"[^>]*bindtap/.test(wxml)
    && /data-act="cardStarOnly"/.test(wxml) && /data-act="claimStarOnly"/.test(wxml)
    && /data-act="starPractice"/.test(wxml) && /data-act="backup"/.test(wxml)
    && /data-act="backupRestore"[^>]*catchtap="onTap"/.test(wxml)
    && /data-act="backupText"/.test(wxml), 'WXML 标星/快筛/速刷/备份恢复按钮 catchtap 接线');
  chk(/\.rv-star-btn\.on\s*\{/.test(css) && /\.rv-backup-ta\s*\{/.test(css),
    'WXSS 标星选中态与备份文本域样式');

  // ⑬ 1.0.9.92-rework-1：暗卷实跑 6 处缺陷就地整改静态契约（断言只增不减）
  chk(/class="rv-ta rv-backup-ta"[^>]*maxlength="\{\{-1\}\}"/.test(wxml),
    '备份恢复 textarea 显式 maxlength={{-1}}（解除微信默认 140 字截断）');
  chk(/this\.ui\.cardStarOnly = false;\s*this\._switch\('cards'\);/.test(js),
    '_openCards 同步复位 cardStarOnly=false（跨入口跳概念卡不空屏）');
  chk(/case 'starGo': this\._openCards\('ALL', ''\); this\.ui\.cardStarOnly = true;/.test(js),
    'starGo 先清旧筛选再置 cardStarOnly=true（不残留 cardCh/cardKw）');
  chk(/this\._clearMockDraft\(\);\s*this\._clearTimers\(\);/.test(js),
    'backupRestore 同步调用 _clearTimers()（与 case reset 同源清后台计时器）');
  chk(/if \(mode === 'starred'\) pool = pool\.filter/.test(F[QUIZ_JS] || '')
    && /starred: '标星速刷'/.test(F[QUIZ_JS] || ''),
    'quiz.js 补齐 MODE_LABEL.starred 与 startSessionPool starred 过滤');
  chk(/Number\.isInteger\(b\.no\) && b\.no > 0/.test(starsJs)
    && /typeof s\.id === 'string'/.test(starsJs)
    && /s\.options === undefined \|\| \(Array\.isArray\(s\.options\) && s\.options\.every/.test(starsJs)
    && /s\.answer === undefined \|\| typeof s\.answer === 'string'/.test(starsJs)
    && /if \(!bOk\) return false;/.test(starsJs)
    && /g\.usedIds\.every\(function \(id\) \{ return typeof id === 'string'; \}\)/.test(starsJs)
    && /validBoolMap\(g\.memorized\)/.test(starsJs)
    && /x\.reasons\.every\(function \(r\) \{ return typeof r === 'string'; \}\)/.test(starsJs),
    'stars.js validStateShape 加固 gen.batches/usedIds/memorized/options/answer/reasons 深层 fail-closed');

  // ⑭ 1.0.9.93 每日巡检 4 处纯前端缺陷修复静态契约（断言只增不减）
  chk(/if \(a\.visualTab === 'claims' \|\| a\.claimsCh\) this\.ui\.claimStarOnly = false;/.test(js),
    'searchHit 跳重点论断复位 claimStarOnly=false（不空屏）');
  chk(/this\.ui\.quizCh = ch \|\| 'ALL'; this\.ui\.quizType = type \|\| 'ALL'; this\.ui\.quizLevel = level \|\| 'ALL';/.test(js),
    '_startSession 成功组卷回写生效 quizCh/quizType/quizLevel（再来一组不串题）');

  // ⑮ 1.0.9.96 纯选择题收敛静态契约（练习/模拟/类似题零主观题口径，背诵模块不变）
  const dataIndexJs = F[DATA_INDEX] || '', dataMetaJs = F[DATA_META] || '';
  chk(/const ACTIVE_TYPES = \['single', 'multi'\];/.test(dataIndexJs)
    && /const QUESTIONS = RAW_QUESTIONS\.filter\(function \(q\) \{ return isActiveType\(q\.type\); \}\);/.test(dataIndexJs)
    && /const GEN_ORDER = ACTIVE_TYPES\.slice\(\);/.test(dataIndexJs),
  'data/index.js ACTIVE_TYPES 单一真源派生 QUESTIONS/GEN_ORDER');
  chk(/const TYPE_LABEL = \{ single:"单选题（客观）", multi:"多选题（客观）" \};/.test(dataMetaJs),
  'data/meta.js TYPE_LABEL 仅单选/多选');
  chk(/const PLAN = \[\['single', 12\], \['multi', 8\]\];/.test(mockJs)
    && /\|\| !q \|\| !D\.isActiveType\(q\.type\)\) return false;/.test(mockJs),
  'mock.js PLAN 20 题纯选择题 + isValidDraft 非选择题 fail-closed');
  chk(/pool = pool\.filter\(function \(q\) \{ return D\.isActiveType\(q\.type\); \}\);/.test(F[QUIZ_JS] || '')
    && /C\.activeStatIds\(S, S\.wrong\)/.test(viewsJs),
  'quiz.js 组卷纯选择题过滤 + views.js 错题统计向后兼容过滤');
  chk(wxml.indexOf('论述、资料分析都是主观题') < 0
    && wxml.indexOf('21 论述') < 0 && wxml.indexOf('23 作文') < 0
    && wxml.indexOf('大类顺序固定 单选→多选→论述') < 0
    && wxml.indexOf('仅保留单选题与多选题') >= 0
    && wxml.indexOf('共 20 题') >= 0,
  'WXML 练习/模拟/类似题口径收敛为纯选择题（背诵模块文案保留）');
  chk(/全真模拟卷已生成（20 题，90 分钟）/.test(js), 'index.js 模拟卷开考提示 20 题');

  return bad;
}

console.log('===== 门禁 check-review-page（自习室呈现契约 + 75 组内存变异自证）=====');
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
  ['变异4：page-meta 漏掉搜索锁滚', (f) => { f[WXML] = f[WXML].replace('(searchShow || cheatShow || backupShow)', '(cheatShow || backupShow)'); }],
  ['变异5：小工具网格退回 2 列', (f) => { f[CI_WXSS] = f[CI_WXSS].replace('repeat(3, minmax(0, 1fr))', 'repeat(2, minmax(0, 1fr))'); }],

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
  ['变异18：rv-bold 动态三元退回裸色类名', (f) => { f[WXML] = f[WXML].replace("? 'rv-green' : (item.color === 'gold' ? 'rv-gold' : 'rv-red')", "? 'green' : (item.color === 'gold' ? 'gold' : 'red')"); }],

  ['变异19：WXML 收起解析按钮退回仅 graded', (f) => { f[WXML] = f[WXML].replace('wx:if="{{item.graded || item.showAns}}"', 'wx:if="{{item.graded}}"'); }],
  ['变异20：blitz.js 去掉越界守卫', (f) => { f[BLITZ_JS] = f[BLITZ_JS].replace('  if (!q) return null;\n', ''); }],
  ['变异21：_syncTimers 去掉 idx<list.length', (f) => { f[JS] = f[JS].replace('ub.picked === null && ub.idx < ub.list.length', 'ub.picked === null'); }],
  ['变异22：_startBlitzClock(false) 改重置', (f) => { f[JS] = f[JS].replace('this._startBlitzClock(false);', 'this._startBlitzClock(true);'); }],
  ['变异23：quizSubmit 去掉防重入', (f) => { f[JS] = f[JS].replace("case 'quizSubmit': {\n        if (this.ui.submitted) return;", 'case \'quizSubmit\': {'); }],
  ['变异24：quizGradeShort 去掉防重入', (f) => { f[JS] = f[JS].replace("case 'quizGradeShort': {\n        if (!this.ui.grading) return;", 'case \'quizGradeShort\': {'); }],
  ['变异25：_openCards 漏清 cardLevel/cardKw', (f) => { f[JS] = f[JS].replace("    this.ui.cardLevel = 'ALL';\n    this.ui.cardKnown = 'ALL';\n    this.ui.cardKw = kw || '';", "    this.ui.cardKnown = 'ALL';"); }],
  ['变异26：revealAll 漏清 fold', (f) => { f[JS] = f[JS].replace('g.revealed[s.id] = true; g.fold[s.id] = false;', 'g.revealed[s.id] = true;'); }],
  ['变异27：gen.js 单选 graded 退回仅 revealed', (f) => { f[GEN_JS] = f[GEN_JS].replace('picked.length > 0 && !!f.revealed[q.id]', '!!f.revealed[q.id]'); }],
  ['变异28：case fold 退回只切 fold', (f) => { f[JS] = f[JS].replace("if (g.mode === 'practice' && isObj && !graded) g.revealed[ds.id] = !g.revealed[ds.id];", ''); }],

  // 1.0.9.88 新增 5 组变异
  ['变异29：WXML 去掉续答入口 mockResume', (f) => { f[WXML] = f[WXML].replace('data-act="mockResume"', 'data-act="mockStart"'); }],
  ['变异30：WXML 去掉错题按章快筛 picker', (f) => { f[WXML] = f[WXML].replace('data-act="wrongCh"', 'data-act="wrongChX"'); }],
  ['变异31：mock.js 草稿键改回 xigai_review_v1', (f) => { f[MOCK_JS] = f[MOCK_JS].replace("const DRAFT_KEY = 'xigai_mock_draft_v1';", "const DRAFT_KEY = 'xigai_review_v1';"); }],
  ['变异32：onHide 去掉草稿冲刷', (f) => { f[JS] = f[JS].replace('onHide() { this._saveMockDraft(false); this._clearTimers(); }', 'onHide() { this._clearTimers(); }'); }],
  ['变异33：buildWrong total 退回筛选后计数', (f) => { f[VIEWS_JS] = f[VIEWS_JS].replace('total: ids.length, due: due.length,', 'total: list.length, due: due.length,'); }],
  // 1.0.9.88-rework-1 新增 3 组变异
  ['变异34：onUnload 去掉草稿冲刷', (f) => { f[JS] = f[JS].replace('onUnload() { this._saveMockDraft(false); this._clearTimers();', 'onUnload() { this._clearTimers();'); }],
  ['变异35：_startMock 开考未即时落盘', (f) => { f[JS] = f[JS].replace('this._startMockClock();\n    this._saveMockDraft(false);\n    this._render();', 'this._startMockClock();\n    this._render();'); }],
  ['变异36：isValidDraft 去掉深层类型校验', (f) => { f[MOCK_JS] = f[MOCK_JS].replace('if (!pickOk || !textOk || !flagsOk) return false;', ''); }],

  // 1.0.9.89 信息页 3 格 + 「我的」页入口 + pkg-review 守卫新增 9 组变异
  ['变异37：信息页塞回 review 入口', (f) => { f[CI_WXML] = f[CI_WXML].replace('        <view data-pressable data-key="aa"', '        <view data-pressable data-key="review" class="ci-tool"></view>\n        <view data-pressable data-key="aa"'); }],
  ['变异38：小工具图标退回 40', (f) => { f[CI_WXML] = f[CI_WXML].replace('size="{{32}}"', 'size="{{40}}"'); }],
  ['变异39：小工具网格间距退回 16rpx', (f) => { f[CI_WXSS] = f[CI_WXSS].replace('gap: 12rpx;\n  margin-top: 18rpx;', 'gap: 16rpx;\n  margin-top: 18rpx;'); }],
  ['变异40：小工具主标题字号退回 28rpx', (f) => { f[CI_WXSS] = f[CI_WXSS].replace('font-size: 24rpx;\n  line-height: 34rpx;\n  font-weight: 600;\n  color: var(--text-1);\n  white-space: nowrap;', 'font-size: 28rpx;\n  line-height: 40rpx;\n  font-weight: 600;\n  color: var(--text-1);\n  white-space: nowrap;'); }],
  ['变异41：「我的」页入口去掉 realIsSuper', (f) => { f[MINE_WXML] = f[MINE_WXML].replace('isSuper && realIsSuper && !demo', 'isSuper && !demo'); }],
  ['变异42：「我的」页入口去掉 !demo', (f) => { f[MINE_WXML] = f[MINE_WXML].replace('isSuper && realIsSuper && !demo', 'isSuper && realIsSuper'); }],
  ['变异43：mine openReview 去掉 isRealSuper 校验', (f) => { f[MINE_JS] = f[MINE_JS].replace('if (!(app.isSuper && app.isSuper() && app.isRealSuper && app.isRealSuper())) return;', 'if (!(app.isSuper && app.isSuper())) return;'); }],
  ['变异44：pkg-review onLoad 去掉守卫', (f) => { f[JS] = f[JS].replace('if (!(app && app.isSuper && app.isSuper() && app.isRealSuper && app.isRealSuper() && !g.demo)) {', 'if (false) {'); }],
  ['变异45：pkg-review 守卫 navigateBack 失败不回首页', (f) => { f[JS] = f[JS].replace("wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/home/index' }) });", 'wx.navigateBack({});'); }],

  // 1.0.9.91 每日巡检折叠态与单题统计复位新增 4 组变异
  ['变异46：_clearGenAnswer 漏清 fold', (f) => { f[JS] = f[JS].replace('this.uiGen.revealed = {}; this.uiGen.checked = {}; this.uiGen.fold = {}; this.uiGen.grade = null;', 'this.uiGen.revealed = {}; this.uiGen.checked = {}; this.uiGen.grade = null;'); }],
  ['变异47：gReshuffleOptions 漏清 fold', (f) => { f[GEN_JS] = f[GEN_JS].replace('uiGen.pick = {}; uiGen.submitted = false; uiGen.revealed = {}; uiGen.checked = {}; uiGen.fold = {}; uiGen.grade = null;', 'uiGen.pick = {}; uiGen.submitted = false; uiGen.revealed = {}; uiGen.checked = {}; uiGen.grade = null;'); }],
  ['变异48：单选 pick 反选/改选不复位 fold', (f) => { f[JS] = f[JS].replace('g.pick[q.id] = []; g.revealed[q.id] = false; delete g.fold[q.id];', 'g.pick[q.id] = []; g.revealed[q.id] = false;'); }],
  ['变异49：searchHit 直达单题漏重置本组统计', (f) => { f[JS] = f[JS].replace("this.ui.qCorrect = null; this.ui.sessionRight = 0; this.ui.sessionTotal = 0;\n          this.ui.quizModeLabel = '秒搜直达单题';", "this.ui.qCorrect = null; this.ui.quizModeLabel = '秒搜直达单题';"); }],

  // 1.0.9.92 方案3 标星收藏夹 + 备份恢复新增 9 组变异
  ['变异50：core.js normState 去掉 stars 向后兼容补齐', (f) => { f[CORE_JS] = f[CORE_JS].replace("s.stars = Object.assign({}, (o && o.stars) || {});", ''); }],
  ['变异51：index.js 去掉 stars 单一真源接入', (f) => { f[JS] = f[JS].replace("const ST = require('./utils/stars');", ''); }],
  ['变异52：page-meta 锁滚漏 backupShow', (f) => { f[WXML] = f[WXML].replace('(searchShow || cheatShow || backupShow)', '(searchShow || cheatShow)'); }],
  ['变异53：index.js lockScroll 漏 backupShow', (f) => { f[JS] = f[JS].replace('lockScroll: !!(this.data.searchShow || this.data.cheatShow || this.data.backupShow)', 'lockScroll: !!(this.data.searchShow || this.data.cheatShow)'); }],
  ['变异54：buildCards 去掉仅看已标星快筛', (f) => { f[VIEWS_JS] = f[VIEWS_JS].replace("if (ui.cardStarOnly) list = list.filter(function (c) { return ST.isStarred(S, ST.starKey('c', c.id)); });", ''); }],
  ['变异55：backupRestore 去掉 fail-closed 判空', (f) => { f[JS] = f[JS].replace("if (!parsed) { this._toast('备份内容格式不正确，未覆盖现有进度'); return; }", ''); }],
  ['变异56：标星按钮改冒泡', (f) => { f[WXML] = f[WXML].replace('data-act="star" data-key="{{item.starKey}}" catchtap="onTap"', 'data-act="star" data-key="{{item.starKey}}" bindtap="onTap"'); }],
  ['变异57：恢复按钮改冒泡', (f) => { f[WXML] = f[WXML].replace('data-act="backupRestore" catchtap="onTap"', 'data-act="backupRestore" bindtap="onTap"'); }],
  ['变异58：WXSS 去掉标星选中态样式', (f) => { f[WXSS] = f[WXSS].replace('.rv-star-btn.on {', '.rv-star-btn-off {'); }],

  // 1.0.9.92-rework-1 暗卷实跑 6 处缺陷整改新增 6 组变异
  ['变异59：备份恢复 textarea 去掉 maxlength={{-1}}', (f) => { f[WXML] = f[WXML].replace('maxlength="{{-1}}" ', ''); }],
  ['变异60：_openCards 漏复位 cardStarOnly', (f) => { f[JS] = f[JS].replace("    this.ui.cardKw = kw || '';\n    this.ui.cardStarOnly = false;", "    this.ui.cardKw = kw || '';"); }],
  ['变异61：starGo 退回只置 cardStarOnly 不清旧筛选', (f) => { f[JS] = f[JS].replace("case 'starGo': this._openCards('ALL', ''); this.ui.cardStarOnly = true; this._render(); return;", "case 'starGo': this.ui.cardStarOnly = true; this._switch('cards'); return;"); }],
  ['变异62：backupRestore 漏清计时器', (f) => { f[JS] = f[JS].replace('        this._clearMockDraft();\n        this._clearTimers();', '        this._clearMockDraft();'); }],
  ['变异63：quiz.js 去掉 starred 模式标签与过滤', (f) => { f[QUIZ_JS] = f[QUIZ_JS].replace("  starred: '标星速刷'\n", '').replace("  if (mode === 'starred') pool = pool.filter(function (q) { return !!(S && S.stars && S.stars['q:' + q.id] === true); });\n", ''); }],
  ['变异64：stars.js validStateShape 去掉 gen.batches 深层校验', (f) => { f[STARS_JS] = f[STARS_JS].replace('  if (!bOk) return false;\n', ''); }],

  // 1.0.9.93 每日巡检 4 处缺陷修复新增 5 组变异
  ['变异65：searchHit 跳重点论断漏复位 claimStarOnly', (f) => { f[JS] = f[JS].replace("          if (a.visualTab === 'claims' || a.claimsCh) this.ui.claimStarOnly = false;\n", ''); }],
  ['变异66：_startSession 漏回写 quizCh/Type/Level', (f) => { f[JS] = f[JS].replace("    this.ui.quizCh = ch || 'ALL'; this.ui.quizType = type || 'ALL'; this.ui.quizLevel = level || 'ALL';\n", ''); }],
  ['变异67：validStateShape 漏检 options 类型', (f) => { f[STARS_JS] = f[STARS_JS].replace("          && (s.options === undefined || (Array.isArray(s.options) && s.options.every(function (o) { return typeof o === 'string'; })))\n", ''); }],
  ['变异68：validStateShape 漏检 answer 类型', (f) => { f[STARS_JS] = f[STARS_JS].replace("          && (s.answer === undefined || typeof s.answer === 'string');", '          && true;'); }],
  ['变异69：validStateShape 漏检 wrong[].reasons 元素类型', (f) => { f[STARS_JS] = f[STARS_JS].replace("(x.reasons === undefined || (Array.isArray(x.reasons) && x.reasons.every(function (r) { return typeof r === 'string'; })))", '(x.reasons === undefined || Array.isArray(x.reasons))'); }],

  // 1.0.9.96 纯选择题收敛新增 6 组变异
  ['变异70：ACTIVE_TYPES 放回论述题', (f) => { f[DATA_INDEX] = f[DATA_INDEX].replace("const ACTIVE_TYPES = ['single', 'multi'];", "const ACTIVE_TYPES = ['single', 'multi', 'essay'];"); }],
  ['变异71：QUESTIONS 出口漏过滤主观题', (f) => { f[DATA_INDEX] = f[DATA_INDEX].replace('const QUESTIONS = RAW_QUESTIONS.filter(function (q) { return isActiveType(q.type); });', 'const QUESTIONS = RAW_QUESTIONS;'); }],
  ['变异72：TYPE_LABEL 放回主观题筛选项', (f) => { f[DATA_META] = f[DATA_META].replace('const TYPE_LABEL = { single:"单选题（客观）", multi:"多选题（客观）" };', 'const TYPE_LABEL = { single:"单选题（客观）", multi:"多选题（客观）", essay:"论述题（主观）" };'); }],
  ['变异73：mock.js PLAN 放回主观题', (f) => { f[MOCK_JS] = f[MOCK_JS].replace("const PLAN = [['single', 12], ['multi', 8]];", "const PLAN = [['single', 12], ['multi', 8], ['essay', 1]];"); }],
  ['变异74：WXML 模拟卷说明退回 23 题', (f) => { f[WXML] = f[WXML].replace('仅含选择题：单选题（12 题）→ 多选题（8 题），共 20 题', '21 论述 · 22 资料 · 23 作文'); }],
  ['变异75：index.js 模拟卷 toast 退回 23 题', (f) => { f[JS] = f[JS].replace('全真模拟卷已生成（20 题，90 分钟）', '全真模拟卷已生成（23 题，90 分钟）'); }]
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
