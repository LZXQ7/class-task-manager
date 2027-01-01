#!/usr/bin/env node
/**
 * 门禁：信息页「小工具」双入口 + 随机抽奖 / 随机排序核心逻辑
 * ============================================================
 * 立规背景（2026-12-03）：倒数日卡换成小工具后，风险集中在三处——
 *   ① 入口接线漏一路（教职工切班 classId 没带过去，名单串班）；
 *   ② 两页各写一份洗牌/分组（M1 同源多点），一处修了另一处没修；
 *   ③ 用 Math.random()-0.5 排序造成有偏、均衡分组留下 1 人孤组。
 *
 * 判据分两层：
 *   · 静态：入口 / 共享组件 / 页面消费点 / Fisher-Yates 具体实现结构；
 *   · 行为：把 random-tools.js 真跑一遍（可注入随机源），回放去重、不放回、
 *     数字范围校验、均衡分组余数与「每组 N 人」末组孤组回退。
 * 末尾带变异自证：改坏四处必须各自翻红（M2 假绿防线）。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripWxml = (s) => s.replace(/<!--[\s\S]*?-->/g, '');
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

let bad = 0;
const ok = (m) => console.log('PASS  ' + m);
const fail = (m) => { bad++; console.log('FAIL  ' + m); };
function expect(cond, label, problems) { if (!cond) problems.push(label); }

/** 用可注入的 wx 桩真跑生产源码，拿到导出的纯函数 */
function loadUtil(src) {
  const sandbox = {
    module: { exports: {} },
    exports: {},
    console,
    wx: {
      getStorageSync: () => null,
      setStorageSync: () => {},
      setClipboardData: () => {},
      vibrateShort: () => {},
      showToast: () => {}
    },
    Date,
    Math,
    Number,
    String,
    Object,
    Array
  };
  vm.runInNewContext(src, sandbox, { filename: 'random-tools.js' });
  return sandbox.module.exports;
}

const S = {
  util: read('miniprogram/pkg-tools/utils/random-tools.js'),
  appJson: read('miniprogram/app.json'),
  ciJs: read('miniprogram/pages/classinfo/index.js'),
  ciWxml: read('miniprogram/pages/classinfo/index.wxml'),
  srcJs: read('miniprogram/pkg-tools/components/tool-source/index.js'),
  srcWxml: read('miniprogram/pkg-tools/components/tool-source/index.wxml'),
  lotJs: read('miniprogram/pkg-tools/tool-lottery/index.js'),
  lotWxml: read('miniprogram/pkg-tools/tool-lottery/index.wxml'),
  shJs: read('miniprogram/pkg-tools/tool-shuffle/index.js'),
  shWxml: read('miniprogram/pkg-tools/tool-shuffle/index.wxml'),
  lotJson: read('miniprogram/pkg-tools/tool-lottery/index.json'),
  shJson: read('miniprogram/pkg-tools/tool-shuffle/index.json'),
  lotWxss: read('miniprogram/pkg-tools/tool-lottery/index.wxss'),
  srcWxss: read('miniprogram/pkg-tools/components/tool-source/index.wxss'),
  shWxss: read('miniprogram/pkg-tools/tool-shuffle/index.wxss')
};

function methodBlock(src, name) {
  const m = new RegExp('(?:^|\\n)[ \\t]*' + name + '\\s*\\(').exec(src);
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

/** 抽方法体后在 mock this 上真跑（可注入模块级依赖如 rt/wx），用于行为回放而非宽泛词代理（M2） */
function callMethod(src, name, ctx, e, extra) {
  const body = methodBlock(src, name);
  if (!body) return false;
  const keys = Object.keys(extra || {});
  const fn = new Function(...keys, 'e', body);
  fn.apply(ctx, keys.map((k) => extra[k]).concat([e]));
  return true;
}

/** 按选择器抽 CSS 块（锚点含选择器本身，保证变异只打目标块，不会误命中同款声明） */
function cssBlock(src, sel) {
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

/** 断言媒体查询里 .ts-members 的列数（锁「屏宽 → 列数」断点，防假绿） */
function mediaColumns(src, px, cols) {
  const re = new RegExp('@media\\s*\\(min-width:\\s*' + px + 'px\\)\\s*\\{[\\s\\S]*?'
    + '\\.ts-members\\s*\\{[^}]*repeat\\(' + cols + ',\\s*minmax\\(0,\\s*1fr\\)\\)[^}]*\\}');
  return re.test(src);
}

function judge(X) {
  const p = [];
  const ciJs = stripJs(X.ciJs);
  const ciWxml = stripWxml(X.ciWxml);
  const util = X.util;
  const utilCode = stripJs(util);

  // ① 页面注册与共享组件接线
  const pages = require('./lib/mp-paths').allAppPages(X.appJson);
  expect(pages.indexOf('pkg-tools/tool-lottery/index') >= 0, 'appPagesLottery', p);
  expect(pages.indexOf('pkg-tools/tool-shuffle/index') >= 0, 'appPagesShuffle', p);
  expect(/tool-source/.test(X.lotJson) && /tool-source/.test(X.shJson), 'componentRegistered', p);
  expect(/getItems\(\)/.test(X.lotJs) && /getItems\(\)/.test(X.shJs), 'pagesPullItems', p);

  // ② 信息页入口
  expect(/小工具/.test(ciWxml), 'ciToolTitle', p);
  expect(/data-key="lottery"/.test(ciWxml), 'ciLotteryBtn', p);
  expect(/data-key="shuffle"/.test(ciWxml), 'ciShuffleBtn', p);
  expect(/onToolTap/.test(ciJs) && /pkg-tools\/tool-lottery/.test(ciJs) && /pkg-tools\/tool-shuffle/.test(ciJs), 'ciNavWiring', p);
  expect(/\?classId='/.test(methodBlock(ciJs, 'onToolTap')), 'ciClassIdPassed', p);
  // 2026-12-07 本人拍板恢复倒数日卡，与「小工具」双入口并存；原「信息页无倒数日 UI」
  // 判据反转，防止有人再把倒数日卡悄悄下线（旧口径保留作历史，不回改记录）。
  expect(/cdSheetShow/.test(ciJs) && /onCdAdd/.test(ciJs) && /ci-cd/.test(ciWxml), 'ciCountdownUiRestored', p);

  // ③ Fisher-Yates 结构（禁 sort 有偏写法）
  expect(/for \(let i = a\.length - 1; i > 0; i--\)/.test(utilCode), 'shuffleLoop', p);
  expect(/Math\.floor\(random\(\) \* \(i \+ 1\)\)/.test(utilCode), 'shuffleIndex', p);
  expect(!/sort\(\s*\(\)\s*=>\s*Math\.random\(\)\s*-\s*0\.5/.test(utilCode), 'noBiasedSort', p);

  const rt = loadUtil(util);
  const items = [1, 2, 3, 4, 5].map(n => ({ id: 'n:' + n, name: String(n) }));

  // ④ 行为回放：无偏洗牌保留全部元素
  const fixed = rt.shuffle(items, () => 0.99);
  expect(fixed.length === items.length && items.every(it => fixed.some(x => x.id === it.id)), 'shuffleComplete', p);

  // ⑤ 不放回 + 去重
  const pick = rt.pick(items, 2, true, ['n:1']);
  expect(pick.winners.length === 2 && !pick.winners.some(w => w.id === 'n:1'), 'pickNoRepeat', p);
  expect(pick.remaining === 2 && pick.exhausted === false, 'pickRemaining', p);

  // ⑥ 自定义拆分去重 + 数字范围校验
  const custom = rt.parseCustom('张三, 李四\n王五，张三');
  expect(custom.length === 3, 'parseDedupe', p);
  expect(rt.numberItems(1, 3).items.length === 3, 'numberRange', p);
  expect(!!rt.numberItems(5, 1).error && !!rt.numberItems(1, 201).error, 'numberGuard', p);

  // ⑦ 均衡分组余数 / 末组孤组回退
  const byCount = rt.balancedGroups(items.slice(0, 5), 'count', 3).map(g => g.length);
  expect(byCount.join(',') === '2,2,1', 'balanceCount', p);
  const items10 = Array.from({ length: 10 }, (_, i) => ({ id: 'n:' + (i + 1), name: String(i + 1) }));
  const bySize = rt.balancedGroups(items10, 'size', 3).map(g => g.length);
  expect(bySize.join(',') === '4,3,3', 'balanceNoSingleton', p);

  // ⑧ 成员口径：教职工 X 与临时排除不进候选
  const members = [
    { id: 1, name: '甲', groupTag: 'A' },
    { id: 2, name: '乙', groupTag: 'B' },
    { id: 3, name: '师', groupTag: 'X' }
  ];
  expect(rt.memberItems(members, 'ALL', { 'm:2': true }).length === 1, 'memberFilter', p);
  // 1.0.9.35：WXML data-id 给的是裸成员 id（excluded[item.id]），原实现只查 'm:' 前缀
  // ⇒ 卡片置灰但「已选 N 人」不减、被排除者照样进抽奖池。真跑生产函数复现并钉死。
  expect(/\(rawId && ex\[rawId\]\) \|\| ex\[id\]/.test(utilCode), 'memberExcludeBothKeys', p);
  expect(rt.memberItems(members, 'ALL', { 2: true }).length === 1, 'memberFilterBareId', p);
  expect(rt.memberItems(members, 'ALL', { 2: true }).every(x => x.id !== 'm:2'), 'memberFilterBareIdItems', p);
  expect(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(rt.stampNow(new Date(2026, 11, 3, 9, 5))), 'stampFormat', p);

  // ⑨ 两页消费点
  expect(/rt\.pick\(/.test(X.lotJs) && /onResetPool/.test(X.lotJs) && /onCopy/.test(X.lotJs), 'lotteryCore', p);
  expect(/rt\.balancedGroups\(/.test(X.shJs) && /onRowTap/.test(X.shJs) && /onCopy/.test(X.shJs), 'shuffleCore', p);
  expect(/noRepeat/.test(X.lotWxml) && /switch/.test(X.lotWxml), 'noRepeatSwitch', p);
  expect(/振|vibrate/.test(X.lotJs + X.shJs + util), 'vibrateFeedback', p);

  // ⑩ 1.0.9.30 四项反馈修复
  const stage = cssBlock(X.lotWxss, '.lt-stage');
  expect(/margin:\s*24rpx 32rpx 0/.test(stage) && /padding:\s*28rpx 32rpx/.test(stage), 'stageAlign', p);

  expect(/displayMembers/.test(X.srcJs) && /displayMembers/.test(X.srcWxml), 'displayMembersWired', p);
  expect(/class="ts-chip-tail">\{\{item\.tail\}\}<\/text>/.test(X.srcWxml)
    && /class="ts-chip-name">\{\{item\.name\}\}<\/text>/.test(X.srcWxml)
    && /tail:\s*tailOf\(x\)/.test(X.srcJs), 'memberTail', p);
  const membersBlock = cssBlock(X.srcWxss, '.ts-members');
  expect(/display:\s*grid/.test(membersBlock)
    && /grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\)/.test(membersBlock)
    && /gap:\s*8rpx/.test(membersBlock)
    && !/display:\s*flex|flex-wrap/.test(membersBlock)
    && mediaColumns(X.srcWxss, 480, 5)
    && mediaColumns(X.srcWxss, 680, 6), 'memberGrid', p);
  const chipBlock = cssBlock(X.srcWxss, '.ts-chip');
  expect(/box-sizing:\s*border-box/.test(chipBlock)
    && /height:\s*76rpx/.test(chipBlock)
    && /padding:\s*0 4rpx/.test(chipBlock)
    && /font-size:\s*22rpx/.test(chipBlock)
    && /justify-content:\s*center/.test(chipBlock)
    && /overflow:\s*hidden/.test(chipBlock), 'chipBox', p);
  expect(/flex:\s*0 0 2em/.test(cssBlock(X.srcWxss, '.ts-chip-tail'))
    && /font-variant-numeric:\s*tabular-nums/.test(cssBlock(X.srcWxss, '.ts-chip-tail')), 'tailFixed', p);
  expect(/flex:\s*1 1 auto/.test(cssBlock(X.srcWxss, '.ts-chip-name'))
    && /min-width:\s*0/.test(cssBlock(X.srcWxss, '.ts-chip-name'))
    && /text-align:\s*center/.test(cssBlock(X.srcWxss, '.ts-chip-name'))
    && /text-overflow:\s*ellipsis/.test(cssBlock(X.srcWxss, '.ts-chip-name')), 'nameFixed', p);
  // 锚点必须锁 tailOf 内那一处（新增的序号提取也含 x.studentNo，宽泛词会假绿）
  expect(/String\(\(x && x\.studentNo\) \|\| ''\)/.test(X.srcJs) && /x\.seq/.test(X.srcJs), 'tailSources', p);
  expect(/excluded\[item\.id\]/.test(X.srcWxml), 'excludedKept', p);

  // ⑪ 名单按序号统一升序：全体跨组连续（01、02、03…），不再先 A 组后 B 组
  expect(/function orderedMembers\(/.test(utilCode) && /rt\.orderedMembers\(/.test(X.srcJs), 'memberSeqSortWired', p);
  expect(/util\.seqOf\(x\.studentNo\)/.test(X.srcJs), 'memberSeqSource', p);
  const abMembers = [
    { id: 1, name: 'A01', groupTag: 'A', seq: 1, studentNo: '20260101' },
    { id: 2, name: 'A03', groupTag: 'A', seq: 3, studentNo: '20260103' },
    { id: 3, name: 'B02', groupTag: 'B', seq: 2, studentNo: '20260102' },
    { id: 4, name: 'B04', groupTag: 'B', seq: 4, studentNo: '20260104' }
  ];
  const ordered = rt.orderedMembers(abMembers);
  expect(ordered.map(m => m.seq).join(',') === '1,2,3,4', 'memberSeqOrder', p);
  expect(ordered.map(m => m.name).join(',') === 'A01,B02,A03,B04', 'memberSeqAll', p);
  expect(rt.memberItems(ordered, 'ALL', {}).map(x => x.name).join(',') === 'A01,B02,A03,B04', 'memberSeqItemsAll', p);
  expect(rt.memberItems(ordered, 'A', {}).map(x => x.name).join(',') === 'A01,A03', 'memberSeqGroupA', p);
  expect(rt.memberItems(ordered, 'B', {}).map(x => x.name).join(',') === 'B02,B04', 'memberSeqGroupB', p);
  // 隐私闸拿不到序号：安全降级到末尾、不抛错、同序号按 id 稳定
  const noSeq = rt.orderedMembers([
    { id: 1, name: '甲01', groupTag: 'A', seq: 1 },
    { id: 7, name: '无号乙', groupTag: 'A' },
    { id: 8, name: '无号甲', groupTag: 'A' }
  ]);
  expect(noSeq.map(m => m.name).join(',') === '甲01,无号乙,无号甲', 'memberSeqNoSeqSafe', p);

  expect(/countInput/.test(X.lotJs) && /countInput/.test(X.lotWxml), 'countInputWired', p);
  expect(/type="number"/.test(X.lotWxml) && /bindblur="onCountBlur"/.test(X.lotWxml), 'countInputEvents', p);
  expect(/_normalizeCount\(/.test(X.lotJs) && /Math\.min\(this\._countMax\(\)/.test(X.lotJs), 'countNormalize', p);
  expect(/onCountInput/.test(X.lotJs) && /onCountInput/.test(X.lotWxml), 'countInputSync', p);

  expect(!/width="\{\{660\}\}"/.test(X.srcWxml + X.shWxml)
    && /width="\{\{622\}\}"/.test(X.srcWxml)
    && /width="\{\{622\}\}"/.test(X.shWxml), 'segWidth', p);
  expect(/padding:\s*28rpx 32rpx/.test(cssBlock(X.srcWxss, '.ts')), 'tsPadding', p);
  expect(/margin-bottom/.test(cssBlock(X.shWxss, '.sh-sec-t')), 'shSecGap', p);

  // ⑫ 2026-12-13 方案2：小工具课堂实战增强
  // 自动请假排除与手动临时排除解耦成双集合，合并后才喂候选（不污染 name / 复制文案）
  expect(/manualExcluded/.test(X.srcJs) && /autoExcluded/.test(X.srcJs), 'exDualSets', p);
  expect(/const excluded = Object\.assign\(\{\}, d\.manualExcluded \|\| \{\}, d\.autoExcluded \|\| \{\}\);/.test(X.srcJs), 'exMerge', p);
  expect(/app\.canLeave/.test(X.srcJs) && /groupTag === 'X'/.test(X.srcJs) && /_canLeaveView\(\)/.test(X.srcJs), 'exPermGate', p);
  expect(/api\.leaveBoard\(/.test(X.srcJs), 'exLeaveBoardCall', p);
  expect(/excludedCount/.test(X.srcJs) && /excludedCount/.test(X.srcWxml), 'exCount', p);
  expect(/onRestoreAll/.test(X.srcJs) && /onRestoreAll/.test(X.srcWxml), 'exRestoreAll', p);
  expect(/onLeaveExcludeChange/.test(X.srcJs) && /onLeaveExcludeChange/.test(X.srcWxml), 'exToggle', p);
  expect(/canLeaveView && leaveTodayCount > 0/.test(X.srcWxml), 'exTogglePrivHide', p);
  expect(/_leaveGen/.test(X.srcJs), 'exClassReset', p);
  // 行为回放：开→关只撤回自动排除，手动排除仍在（M5 状态语义）
  const exCtx = {
    data: { canLeaveView: true, leaveTodayCount: 2, manualExcluded: { 1: true }, autoExcluded: {}, leaveExcludeOn: false },
    _autoMap: () => ({ 2: true, 3: true }),
    _emit() {},
    setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); }
  };
  callMethod(X.srcJs, 'onLeaveExcludeChange', exCtx, { detail: { value: true } });
  expect(exCtx.data.leaveExcludeOn === true && exCtx.data.autoExcluded['2'] === true && exCtx.data.manualExcluded['1'] === true, 'exToggleOn', p);
  callMethod(X.srcJs, 'onLeaveExcludeChange', exCtx, { detail: { value: false } });
  expect(exCtx.data.leaveExcludeOn === false && Object.keys(exCtx.data.autoExcluded).length === 0
    && exCtx.data.manualExcluded['1'] === true, 'exToggleOffKeepsManual', p);

  // 抽奖：remaining 以 sourceItems − drawnIds 为单一真源，名单一变即重算
  expect(/_recomputeRemaining\(\)/.test(methodBlock(X.lotJs, 'onSourceChange')), 'lotRemainingWired', p);
  expect(/onRedraw/.test(X.lotWxml) && /catchtap="onRedraw"/.test(X.lotWxml), 'lotRedrawWired', p);
  expect(/this\.data\.rolling \|\| !this\.data\.hasResult/.test(methodBlock(X.lotJs, 'onRedraw')), 'lotRedrawGuard', p);
  const lotCtx = {
    data: { sourceItems: [{ id: 'm:1' }, { id: 'm:2' }, { id: 'm:3' }], drawnIds: ['m:2'], noRepeat: true, remaining: 99 },
    setData(patch) { Object.assign(this.data, patch); }
  };
  callMethod(X.lotJs, '_recomputeRemaining', lotCtx, {});
  expect(lotCtx.data.remaining === 2, 'lotRemainingSingleSource', p);
  lotCtx.data.noRepeat = false;
  callMethod(X.lotJs, '_recomputeRemaining', lotCtx, {});
  expect(lotCtx.data.remaining === 3, 'lotRemainingNoRepeat', p);
  // history/roundGroups 严格同源 derived.history（M5 单一真源）：两轮各 1 人，重抽弹最新整轮
  const redrawRounds = [
    { roundNo: 1, label: '第 1 轮', winners: [{ id: 'm:3', name: '丙' }], stamp: '2026-12-25 09:00' },
    { roundNo: 2, label: '第 2 轮', winners: [{ id: 'm:1', name: '甲' }], stamp: '2026-12-25 09:05' }
  ];
  const redrawDerived = loadUtil(S.util).lotteryGroups(redrawRounds);
  const redrawCtx = {
    data: { rolling: false, hasResult: true, result: [{ id: 'm:1', name: '甲' }], drawnIds: ['m:1', 'm:2'],
      rounds: redrawRounds, roundGroups: redrawDerived.groups, history: redrawDerived.history,
      classId: 0, sourceItems: [{ id: 'm:1' }, { id: 'm:2' }], noRepeat: true },
    setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); },
    _recomputeRemaining() {},
    onDraw() { this._drew = true; }
  };
  callMethod(X.lotJs, 'onRedraw', redrawCtx, {}, {
    rt: Object.assign({}, loadUtil(S.util), { STORE_LOTTERY: 'k', writeLast: () => {} })
  });
  expect(redrawCtx.data.drawnIds.join(',') === 'm:2' && redrawCtx.data.history.length === 1
    && redrawCtx.data.history[0].id === 'm:3' && redrawCtx._drew === true, 'lotRedrawRollback', p);

  // 排序：进度/只看未完成只派生展示数组，底层序号与复制全文不动
  expect(/_recomputeProgress/.test(X.shJs) && /_syncShown/.test(X.shJs), 'shProgressWired', p);
  expect(/rowsShown/.test(X.shWxml) && /groupsShown/.test(X.shWxml), 'shShownWired', p);
  expect(/onOnlyUndoneTap/.test(X.shJs) && /onOnlyUndoneTap/.test(X.shWxml), 'shFilterWired', p);
  expect(/onRestoreChecks/.test(X.shJs) && /onRestoreChecks/.test(X.shWxml), 'shResetWired', p);
  const copyBody = methodBlock(X.shJs, 'onCopy');
  expect(/this\.data\.groups/.test(copyBody) && /this\.data\.rows/.test(copyBody)
    && !/rowsShown|groupsShown/.test(copyBody), 'shCopyFull', p);
  const shCtx = {
    data: { outputMode: 'order', rows: [{ id: '1', no: 1, done: true }, { id: '2', no: 2, done: false }],
      groups: [], onlyUndone: false },
    _syncShown() { callMethod(X.shJs, '_syncShown', this, {}); },
    // 2026-12-26 方案3：_recomputeProgress 同步叫号台派生态，回放补桩（断言不变）
    _syncCallout() { callMethod(X.shJs, '_syncCallout', this, {}, { rt: Object.assign({}, rt) }); },
    setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); }
  };
  callMethod(X.shJs, '_recomputeProgress', shCtx, {});
  expect(shCtx.data.totalCount === 2 && shCtx.data.doneCount === 1 && (shCtx.data.rowsShown || []).length === 2, 'shProgress', p);
  shCtx.data.onlyUndone = true;
  callMethod(X.shJs, '_syncShown', shCtx, {});
  expect((shCtx.data.rowsShown || []).length === 1 && shCtx.data.rowsShown[0].id === '2'
    && shCtx.data.rows.length === 2 && shCtx.data.rows[0].no === 1, 'shOnlyUndone', p);
  const restoreCtx = {
    data: { hasResult: true, outputMode: 'order', rows: [{ id: '1', done: true }, { id: '2', done: false }] },
    setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); },
    _save() { this._saved = true; }, _recomputeProgress() {}, _clearDefer() {}
  };
  callMethod(X.shJs, 'onRestoreChecks', restoreCtx, {}, { wx: { showToast: () => {} } });
  expect(restoreCtx.data.rows.every((r) => r.done === false) && restoreCtx._saved === true, 'shResetChecks', p);

  // ⑬ 1.0.9.43 三处每日 Bug：双排除放回 / 名单代次守卫 / 切源中止滚动 + 跨源缓存核对
  // (a) 同时命中自动与手动排除时，首次点击须两套集合一并移除再 _emit（否则静默无变化 M1/M3）
  expect(/auto\[id\] \|\| manual\[id\]/.test(methodBlock(X.srcJs, 'onMemberTap')), 'memberTapBothSets', p);
  const tapCtx = {
    data: { autoExcluded: { 7: true }, manualExcluded: { 7: true } },
    _emit() { this._emitted = true; },
    setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); }
  };
  callMethod(X.srcJs, 'onMemberTap', tapCtx, { currentTarget: { dataset: { id: 7 } } });
  expect(!tapCtx.data.autoExcluded['7'] && !tapCtx.data.manualExcluded['7'] && tapCtx._emitted === true,
    'memberTapRestoresBoth', p);
  const tapManualCtx = {
    data: { autoExcluded: {}, manualExcluded: { 8: true } },
    _emit() {},
    setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); }
  };
  callMethod(X.srcJs, 'onMemberTap', tapManualCtx, { currentTarget: { dataset: { id: 8 } } });
  expect(!tapManualCtx.data.manualExcluded['8'], 'memberTapManualToggle', p);

  // (b) _loadMembers 代次守卫：切班后在途旧班回包不得覆盖新班名单（与 _leaveGen 同源 M5）
  expect(/_memberGen/.test(X.srcJs)
    && /if \(gen !== this\._memberGen\) return;/.test(methodBlock(X.srcJs, '_loadMembers')), 'memberGenGuard', p);
  const genCtx = {
    data: {}, properties: { classId: 0 },
    setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); },
    _emit() {},
    _canManage() { return false; }
  };
  let memberThen = null;
  callMethod(X.srcJs, '_loadMembers', genCtx, {}, {
    getApp: () => ({ globalData: {}, isSuper: () => false }),
    api: { memberList: () => ({ then(cb) { memberThen = cb; return { catch() {} }; } }) },
    rt: { orderedMembers: (rows) => rows },
    util: { seqOf: () => 0 },
    tailOf: () => ''
  });
  const genAtLoad = genCtx._memberGen;
  genCtx._memberGen = genAtLoad + 10;
  if (memberThen) memberThen([{ id: 1, name: '旧班', groupTag: 'A' }]);
  expect(!(genCtx.data.members || []).length, 'memberGenStaleDropped', p);
  genCtx._memberGen = genAtLoad;
  if (memberThen) memberThen([{ id: 2, name: '新班', groupTag: 'A' }]);
  expect((genCtx.data.members || []).some(m => m.name === '新班'), 'memberGenFreshApplied', p);

  // (c) 切数据源：正在滚动先停定时器；首次 change 与恢复的缓存 sourceLabel 核对，不一致清池（M3/M5）
  const lotSrcBlock = methodBlock(X.lotJs, 'onSourceChange');
  expect(/if \(this\.data\.rolling\)/.test(lotSrcBlock) && /this\._stopRoll\(\)/.test(lotSrcBlock),
    'lotSourceStopRoll', p);
  const lotWrites = [];
  const rtSpy = Object.assign({}, rt, {
    writeLast: (key, cid, payload) => lotWrites.push({ key, cid, payload })
  });
  const staleCtx = {
    data: { rolling: true, sourceItems: [], sourceLabel: '', result: [{ id: 'old' }],
      history: [{ id: 'old' }], drawnIds: ['old'], remaining: 3, stampText: '旧', hasResult: true },
    setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); },
    _stopRoll() { this._stopped = true; },
    _recomputeRemaining() {}
  };
  staleCtx._restoredSourceLabel = 'A组名单';
  callMethod(X.lotJs, 'onSourceChange', staleCtx,
    { detail: { mode: 'class', label: '全体名单', items: [{ id: 1 }] } }, { rt: rtSpy });
  expect(staleCtx._stopped === true && staleCtx.data.rolling === false
    && staleCtx.data.result.length === 0 && staleCtx.data.history.length === 0
    && staleCtx.data.drawnIds.length === 0 && staleCtx.data.remaining === 0
    && staleCtx.data.stampText === '' && staleCtx.data.hasResult === false, 'lotSourceCacheReset', p);
  expect(lotWrites.length === 1 && lotWrites[0].key === rt.STORE_LOTTERY
    && lotWrites[0].payload.drawnIds.length === 0 && lotWrites[0].payload.result.length === 0
    && lotWrites[0].payload.sourceLabel === '全体名单', 'lotSourceCacheWrite', p);
  const sameCtx = {
    data: { rolling: false, sourceItems: [], sourceLabel: '', result: [{ id: 'keep' }],
      history: [], drawnIds: [], remaining: 1, stampText: '今', hasResult: true },
    setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); },
    _stopRoll() { this._stopped = true; },
    _recomputeRemaining() {}
  };
  sameCtx._restoredSourceLabel = '全体名单';
  callMethod(X.lotJs, 'onSourceChange', sameCtx,
    { detail: { mode: 'class', label: '全体名单', items: [] } }, { rt: rtSpy });
  expect(sameCtx.data.hasResult === true && sameCtx.data.result[0].id === 'keep'
    && sameCtx._stopped !== true && lotWrites.length === 1,
    'lotSourceCacheKept', p);
  return p;
}

console.log('===== check-mini-tools：小工具入口 / 无偏随机 / 均衡分组 =====');
const problems = judge(S);
problems.forEach(fail);
if (!problems.length) ok('全部判据通过（静态 + 行为回放）');

/* ---------- 变异自证：改坏任一处契约必须各自翻红 ---------- */
console.log('\n── 变异自证');
let pass = 0, miss = 0;
function mutate(name, patch, label) {
  const X = Object.assign({}, S, patch);
  const p = judge(X);
  if (p.indexOf(label) >= 0) { pass++; console.log('  ✓ 抓到 → ' + name); }
  else { miss++; console.log('  ✗ 漏放 → ' + name + '（期望 ' + label + '，实得 ' + p.join(',') + '）'); }
}
mutate('洗牌循环改成正序（破坏 Fisher-Yates 结构）',
  { util: S.util.replace('for (let i = a.length - 1; i > 0; i--)', 'for (let i = 0; i < a.length; i++)') },
  'shuffleLoop');
mutate('去掉每组 N 人的孤组回退',
  { util: S.util.replace('if (rem === 1 && groups > 1) groups -= 1;', '') },
  'balanceNoSingleton');
mutate('自定义去重失效',
  { util: S.util.replace('seen[name] = true;', '') },
  'parseDedupe');
mutate('信息页删掉随机排序按钮',
  { ciWxml: S.ciWxml.replace('data-key="shuffle"', 'data-key="gone"') },
  'ciShuffleBtn');
mutate('信息页不再传班级 id',
  { ciJs: S.ciJs.replace("url + '?classId=' + (Number(this.data.viewClassId) || 0)", 'url') },
  'ciClassIdPassed');
mutate('结果卡去掉左右 margin/padding（退回贴边）',
  { lotWxss: S.lotWxss.replace(/\.lt-stage \{\r?\n  margin: 24rpx 32rpx 0;\r?\n  padding: 28rpx 32rpx;\r?\n  min-height: 300rpx;\r?\n\}/, '.lt-stage {\n  min-height: 300rpx;\n}') },
  'stageAlign');
mutate('下方名单退回全量 members（切组不切换）',
  { srcWxml: S.srcWxml.replace(/displayMembers/g, 'members') },
  'displayMembersWired');
mutate('成员 chip 去掉独立尾号元素',
  { srcWxml: S.srcWxml.replace('<text class="ts-chip-tail">{{item.tail}}</text>', '') },
  'memberTail');
mutate('成员列表退回三列（破坏保底 4 列）',
  { srcWxss: S.srcWxss.replace('grid-template-columns: repeat(4, minmax(0, 1fr))', 'grid-template-columns: repeat(3, minmax(0, 1fr))') },
  'memberGrid');
mutate('去掉宽屏 5 列断点（大屏留白）',
  { srcWxss: S.srcWxss.replace('min-width: 480px', 'min-width: 1480px') },
  'memberGrid');
mutate('去掉宽屏 6 列断点（大屏留白）',
  { srcWxss: S.srcWxss.replace('min-width: 680px', 'min-width: 1680px') },
  'memberGrid');
mutate('网格 gap 退回 12rpx（4 列挤压）',
  { srcWxss: S.srcWxss.replace('gap: 8rpx;', 'gap: 12rpx;') },
  'memberGrid');
mutate('chip 去掉统一高度（退回内容撑高）',
  { srcWxss: S.srcWxss.replace('height: 76rpx;', 'height: auto;') },
  'chipBox');
mutate('chip 退回宽内边距（4 列挤压换行）',
  { srcWxss: S.srcWxss.replace('padding: 0 4rpx;', 'padding: 0 20rpx;') },
  'chipBox');
mutate('chip 退回大字号（4 列挤压换行）',
  { srcWxss: S.srcWxss.replace(/(\.ts-chip \{[\s\S]*?font-size: )22rpx(;)/, '${1}32rpx${2}') },
  'chipBox');
mutate('尾号去掉等宽数字锁定',
  { srcWxss: S.srcWxss.replace('font-variant-numeric: tabular-nums;', '') },
  'tailFixed');
mutate('姓名区退回定宽（4 列下挤压/截断 3 字名）',
  { srcWxss: S.srcWxss.replace('flex: 1 1 auto;', 'flex: 0 1 2em;') },
  'nameFixed');
mutate('姓名区去掉安全省略',
  { srcWxss: S.srcWxss.replace('text-overflow: ellipsis;', '') },
  'nameFixed');
mutate('尾号来源去掉 studentNo',
  { srcJs: S.srcJs.replace("String((x && x.studentNo) || '')", "String((x && x.no) || '')") },
  'tailSources');
mutate('被临时排除的人从展示里消失（应置灰保留）',
  { srcWxml: S.srcWxml.replace(/excluded\[item\.id\] \? 'off' : ''/, "''") },
  'excludedKept');
mutate('自定义人数输入框断开接线',
  { lotWxml: S.lotWxml.replace(/countInput/g, 'countTxt') },
  'countInputWired');
mutate('自定义人数输入框去掉失焦校验',
  { lotWxml: S.lotWxml.replace('bindblur="onCountBlur"', 'bindblur=""') },
  'countInputEvents');
mutate('输入时不再同步快捷标签高亮',
  { lotJs: S.lotJs.replace(/onCountInput/g, 'onCountX') },
  'countInputSync');
mutate('开抽/失焦不再归一化人数',
  { lotJs: S.lotJs.replace(/_normalizeCount/g, '_gone') },
  'countNormalize');
mutate('分段宽度退回 660（右侧溢出）',
  { srcWxml: S.srcWxml.replace('width="{{622}}"', 'width="{{660}}"') },
  'segWidth');
mutate('共享卡片内边距退回 24rpx',
  { srcWxss: S.srcWxss.replace(/\.ts \{\r?\n  margin: 24rpx 32rpx 0;\r?\n  padding: 28rpx 32rpx;\r?\n\}/, '.ts {\n  margin: 24rpx 32rpx 0;\n  padding: 28rpx 24rpx;\n}') },
  'tsPadding');
mutate('排序方式标题去掉下方间距',
  { shWxss: S.shWxss.replace(/\.sh-sec-t \{\r?\n  margin-bottom: 14rpx;\r?\n/, '.sh-sec-t {\n') },
  'shSecGap');
mutate('组件不再按序号重排名单（退回后端先 A 后 B）',
  { srcJs: S.srcJs.replace('const ordered = rt.orderedMembers(rows);', 'const ordered = rows;') },
  'memberSeqSortWired');
mutate('组件不再提取学号序号（隐私闸口径丢失）',
  { srcJs: S.srcJs.replace('util.seqOf(x.studentNo)', '0') },
  'memberSeqSource');
mutate('序号反序排列（全体又乱序）',
  { util: S.util.replace('return a.seq - b.seq;', 'return b.seq - a.seq;') },
  'memberSeqOrder');
mutate('无序号成员不再安全降级到末尾',
  { util: S.util.replace('if (a.seq === 0) return 1;', 'if (a.seq === 0) return -1;') },
  'memberSeqNoSeqSafe');
mutate('临时排除退回只认 m: 前缀键（裸 id 失效）',
  { util: S.util.replace('if ((rawId && ex[rawId]) || ex[id]) return;', 'if (ex[id]) return;') },
  'memberFilterBareId');
mutate('自动/手动排除不再合并（请假排除失效）',
  { srcJs: S.srcJs.replace('const excluded = Object.assign({}, d.manualExcluded || {}, d.autoExcluded || {});', 'const excluded = Object.assign({}, d.manualExcluded || {});') },
  'exMerge');
mutate('关请假开关误留自动排除（误清/残留）',
  { srcJs: S.srcJs.replace('on ? this._autoMap() : {}', 'this._autoMap()') },
  'exToggleOffKeepsManual');
mutate('普通成员也渲染请假开关（隐私破防）',
  { srcWxml: S.srcWxml.replace('canLeaveView && leaveTodayCount > 0', 'true') },
  'exTogglePrivHide');
mutate('不再静默调用请假看板',
  { srcJs: S.srcJs.replace('api.leaveBoard(payload, { toast: false })', 'Promise.resolve({ list: [] })') },
  'exLeaveBoardCall');
mutate('抽奖剩余数不再随名单重算（保留过期数）',
  { lotJs: S.lotJs.replace('    this._recomputeRemaining();\n  },\n\n  /** 剩余候选', '  },\n\n  /** 剩余候选') },
  'lotRemainingWired');
mutate('重抽本轮按钮断开',
  { lotWxml: S.lotWxml.replace('catchtap="onRedraw"', 'catchtap="onGone"') },
  'lotRedrawWired');
mutate('重抽本轮弹出旧记录（退错轮）',
  { lotJs: S.lotJs.replace('const popped = rt.popLastLotteryRound(this.data.rounds || []);', 'const popped = { rounds: (this.data.rounds || []).slice(1), last: (this.data.rounds || [])[0] || null };') },
  'lotRedrawRollback');
mutate('只看未完成开关断开',
  { shWxml: S.shWxml.replace('catchtap="onOnlyUndoneTap"', 'catchtap="onGone"') },
  'shFilterWired');
mutate('复制文案改用过滤后数组（发群漏人）',
  { shJs: S.shJs.replace('? this.data.groups\n      : [{ list: this.data.rows }]', '? this.data.groupsShown\n      : [{ list: this.data.rowsShown }]') },
  'shCopyFull');
mutate('完成后进度不更新',
  { shJs: S.shJs.replace('this.setData({ totalCount: total, doneCount: done }, () => this._syncShown());', 'this.setData({ totalCount: total, doneCount: done });') },
  'shProgress');
mutate('双命中成员点击只清自动集合（首次放回静默失效）',
  { srcJs: S.srcJs.replace('        delete auto[id];\n        delete manual[id];\n        this.setData({ autoExcluded: auto, manualExcluded: manual }, () => this._emit());',
    '        delete auto[id];\n        this.setData({ autoExcluded: auto }, () => this._emit());') },
  'memberTapRestoresBoth');
mutate('名单加载去掉代次守卫（旧班回包覆盖新班）',
  { srcJs: S.srcJs.replace('          if (gen !== this._memberGen) return;\n          const rows', '          const rows') },
  'memberGenStaleDropped');
mutate('切源不再中止在途滚动（旧源结果写进新源）',
  { lotJs: S.lotJs.replace('    if (this.data.rolling) {\n      this._stopRoll();\n      this.setData({ rolling: false });\n    }\n', '') },
  'lotSourceStopRoll');
mutate('切源不再核对恢复缓存的数据源（跨源串池）',
  { lotJs: S.lotJs.replace('&& this._restoredSourceLabel !== label;', '&& false;') },
  'lotSourceCacheReset');
mutate('抽奖清空不再同步写空缓存（退出重进复活旧 drawnIds）',
  { lotJs: S.lotJs.replace(
    "      rt.writeLast(rt.STORE_LOTTERY, this.data.classId, {\n        result: [], history: [], rounds: [], drawnIds: [], remaining: 0, stampText: '', sourceLabel: label\n      });", '') },
  'lotSourceCacheWrite');

console.log('\n通过=' + pass + ' 漏放=' + miss + ' 主判据失败=' + problems.length);
process.exit(problems.length || miss ? 1 : 0);
