#!/usr/bin/env node
/**
 * 门禁：名册「未绑定」筛查（2026-12-05 方案3）
 *
 * 判据覆盖：
 *   ① 空态、计数与纯展示层过滤（members 全量数组不动）
 *   ② 权限双闸：芯片 wx:if + onFilterScope 入口拦截；普通成员/班委不可见也触发不了
 *   ③ 身份切换 / 模拟态降权时从 UNBOUND 自动回落 ALL
 *   ④ 顶部「已绑定」统计格可点直切；筛选动画仍走 _applyFilter，且 patch 同步空态文案
 *   ⑤ 2026-12-05 单行防孤行：容器横向滚动（scroll-x + 隐藏滚动条）+ 胶囊 inline-block
 *      + 直切 UNBOUND 滚入视野；任意一处缺失必红（旧「允许折行」判据已反转，防锁死错误口径）
 * 变异自证：改坏任一处必须翻红。
 * 用法：node scripts/check-roster-unbound-filter.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (t) => String(t || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const stripWxml = (t) => String(t || '').replace(/<!--[\s\S]*?-->/g, '');

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };

function judge(src) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const js = src.js, wxml = src.wxml, wxss = src.wxss;

  p(/UNBOUND:\s*'[^']*'/.test(js), 'EMPTY_TEXT 缺 UNBOUND 空态文案');
  p(/unboundCount:\s*null/.test(js), 'data 缺 unboundCount 初值（null 不误显示 0）');
  const fb = /_filterRows\(rows, scope\)\s*\{([\s\S]*?)\n  \},/.exec(js);
  p(!!fb, '缺 _filterRows');
  if (fb) {
    p(/scope === 'UNBOUND'/.test(fb[1]), '_filterRows 未识别 UNBOUND');
    p(/return list\.filter\(x => !x\.bound\)/.test(fb[1]),
      'UNBOUND 未按绑定态纯展示过滤（不得改 members 全量）');
  }
  p(/patch\.unboundCount = this\.data\.canManage \? rows\.filter\(x => !x\.bound && x\.groupTag !== 'X'\)\.length : null/.test(js),
    'unboundCount 未与 boundCount 同源现算（或没排除辅导员）');
  p(/if \(scope === 'UNBOUND' && !\(this\.data\.isSuper \|\| this\.data\.isCounselor\)\) return;/.test(js),
    'onFilterScope 缺 UNBOUND 权限双闸的第二道');
  p(/if \(this\.data\.groupFilter === 'UNBOUND' && !\(s2 \|\| c2\)\) this\._applyFilter\('ALL'\)/.test(js),
    '身份降权后未从 UNBOUND 自动回落 ALL');
  p(/this\._applyFilter\(scope\)/.test(js), '筛选过渡仍须走 _applyFilter（列表动画不能被绕开）');
  p(/patch: \(rows\) => \(\{ viewMembers: rows, groupFilter: scope, emptyText: EMPTY_TEXT\[scope\] \|\| EMPTY_TEXT\.ALL \}\)/.test(js),
    '_applyFilter 未同步 emptyText（切换筛选后空态会停留上一作用域文案，与 _applyMemberRows 不同源）');

  p((wxml.match(/data-scope="UNBOUND"/g) || []).length >= 2,
    '未绑定入口应有两处：筛选芯片 + 顶部已绑定统计格');
  p(/<view wx:if="\{\{isSuper \|\| isCounselor\}\}"[^>]*class="mb-chip[^"]*"[^>]*data-scope="UNBOUND"/.test(wxml),
    '未绑定芯片未做 wx:if 权限隔离');
  p(/class="rb-cell" data-pressable data-scope="UNBOUND" bindtap="onFilterScope"/.test(wxml),
    '顶部已绑定统计格未接可点直切');

  /* 2026-12-05 单行防孤行：1.0.9.35 的「flex-wrap:wrap」正是「未绑定」孤行的根因，
     判据必须反转为「不折行 + 横向滚动 + 滚入视野」，否则门禁会把错误口径锁死（M2）。 */
  p(/<scroll-view class="mb-filters" scroll-x enhanced show-scrollbar="\{\{false\}\}" scroll-into-view="\{\{filterIntoView\}\}">/.test(wxml),
    '筛选行未改为单行横向滚动（scroll-x + 隐藏滚动条 + scroll-into-view）');
  p(/id="mb-chip-unbound"/.test(wxml), '未绑定胶囊缺 scroll-into-view 锚点 id');
  p(/filterIntoView:\s*''/.test(js), 'data 缺 filterIntoView 初值');
  p(/this\.setData\(\{ filterIntoView: scope === 'UNBOUND' \? 'mb-chip-unbound' : '' \}\)/.test(js),
    '直切 UNBOUND 未把胶囊滚入视野（或离开时未清空锚点）');
  const mf = /\.mb-filters\s*\{([^}]*)\}/.exec(wxss);
  p(!!mf && /white-space:\s*nowrap/.test(mf[1]), '筛选行缺 white-space:nowrap，胶囊仍会折行');
  p(!mf || !/flex-wrap:\s*wrap/.test(mf[1]), '筛选行仍允许折行（未绑定会孤行）');
  const chip = /\.mb-chip\s*\{([^}]*)\}/.exec(wxss);
  p(!!chip && /display:\s*inline-block/.test(chip[1]), '胶囊未设 inline-block，单行滚动不生效');

  return out;
}

const base = {
  js: stripJs(read('miniprogram/pkg-manage/roster/index.js')),
  wxml: stripWxml(read('miniprogram/pkg-manage/roster/index.wxml')),
  wxss: read('miniprogram/pkg-manage/roster/index.wxss')
};
const errors = judge(base);
if (errors.length) { bad('基线校验未通过：'); errors.forEach((e) => console.log('    - ' + e)); }
else ok('基线全通过');

/* 执行回放：真跑 _filterRows 的 UNBOUND 分支 */
const fb = /_filterRows\(rows, scope\)\s*\{([\s\S]*?)\n  \},/.exec(base.js);
if (!fb) bad('执行回放：抽不到 _filterRows');
else {
  const filterRows = new Function('return function(rows, scope){' + fb[1] + '\n};')();
  const rows = [{ name: 'A', bound: true, groupTag: 'A' }, { name: 'B', bound: false, groupTag: 'B' }];
  const got = filterRows.call({ _isCommittee: () => false }, rows, 'UNBOUND');
  if (got.length !== 1 || got[0].name !== 'B') bad('执行回放：UNBOUND 未筛出未绑定成员 → ' + JSON.stringify(got));
  else ok('执行回放：UNBOUND 只留未绑定成员，且原始 members 未被改动');
  if (rows.length !== 2) bad('执行回放：过滤污染了原始 members 数组');
  else ok('执行回放：原始 members 全量保持不变');
}

/* 执行回放：真跑 _applyFilter 的 patch，验 5 个作用域空态文案都随筛选同步 */
const et = /const EMPTY_TEXT = \{([\s\S]*?)\n\};/.exec(base.js);
const pm = /patch: \(rows\) => \(\{([^}]*)\}\)/.exec(base.js);
if (!et || !pm) bad('空态回放：抽不到 EMPTY_TEXT 或 _applyFilter patch');
else {
  const EMPTY_TEXT = new Function('return {' + et[1] + '\n};')();
  const makePatch = new Function('rows', 'scope', 'EMPTY_TEXT', 'return {' + pm[1] + '};');
  let wrong = 0;
  ['ALL', 'COMMITTEE', 'A', 'B', 'UNBOUND'].forEach((scope) => {
    const got = makePatch([], scope, EMPTY_TEXT);
    if (got.emptyText !== EMPTY_TEXT[scope]) {
      wrong++;
      bad('空态回放：切到 ' + scope + ' 后 emptyText 错为 ' + JSON.stringify(got.emptyText));
    }
    if (got.groupFilter !== scope || got.viewMembers.length !== 0) wrong++;
  });
  if (!wrong) ok('空态回放：5 个作用域的 emptyText 全部随筛选同步，且 viewMembers/groupFilter 不变');
}

const MUT = [
  { name: '删掉 UNBOUND 空态', file: 'js', from: "  UNBOUND: '本班成员都已绑定微信'", to: "  UNBOUND_UNUSED: '本班成员都已绑定微信'" },
  { name: '删掉 unboundCount 现算', file: 'js', from: "      patch.unboundCount = this.data.canManage ? rows.filter(x => !x.bound && x.groupTag !== 'X').length : null;", to: '' },
  { name: '_filterRows 删掉 UNBOUND 分支', file: 'js', from: "    if (scope === 'UNBOUND') return list.filter(x => !x.bound);", to: '' },
  { name: 'onFilterScope 删掉权限双闸', file: 'js', from: "    if (scope === 'UNBOUND' && !(this.data.isSuper || this.data.isCounselor)) return;", to: '' },
  { name: '删掉降权回落 ALL', file: 'js', from: "          if (this.data.groupFilter === 'UNBOUND' && !(s2 || c2)) this._applyFilter('ALL');", to: '' },
  { name: '_applyFilter 漏同步 emptyText', file: 'js',
    from: ', groupFilter: scope, emptyText: EMPTY_TEXT[scope] || EMPTY_TEXT.ALL }', to: ', groupFilter: scope }' },
  { name: '芯片去掉 wx:if 权限隔离', file: 'wxml', from: '<view wx:if="{{isSuper || isCounselor}}" hover-class="press-shrink" hover-start-time="0" hover-stay-time="60" data-pressable id="mb-chip-unbound" class="mb-chip chip-motion {{groupFilter === \'UNBOUND\' ? \'on\' : \'\'}}" data-scope="UNBOUND"', to: '<view hover-class="press-shrink" hover-start-time="0" hover-stay-time="60" data-pressable id="mb-chip-unbound" class="mb-chip chip-motion {{groupFilter === \'UNBOUND\' ? \'on\' : \'\'}}" data-scope="UNBOUND"' },
  { name: '已绑定统计格去掉直切', file: 'wxml', from: 'class="rb-cell" data-pressable data-scope="UNBOUND" bindtap="onFilterScope"', to: 'class="rb-cell"' },
  { name: '筛选行去掉横向滚动', file: 'wxml', from: 'class="mb-filters" scroll-x enhanced', to: 'class="mb-filters" enhanced' },
  { name: '筛选行去掉滚入视野接线', file: 'wxml', from: ' scroll-into-view="{{filterIntoView}}"', to: '' },
  { name: '未绑定胶囊去掉锚点 id', file: 'wxml', from: ' id="mb-chip-unbound"', to: '' },
  { name: 'JS 去掉滚入视野设置', file: 'js', from: "    this.setData({ filterIntoView: scope === 'UNBOUND' ? 'mb-chip-unbound' : '' });\n", to: '' },
  { name: '胶囊改回块级（单行滚动失效）', file: 'wxss', from: '  display: inline-block;\n  vertical-align: middle;', to: '  display: block;\n  vertical-align: middle;' },
  { name: '筛选行放回折行（未绑定孤行复发）', file: 'wxss', from: '  white-space: nowrap;\n  padding: 16rpx 32rpx 16rpx;', to: '  flex-wrap: wrap;\n  padding: 16rpx 32rpx 16rpx;' }
];
MUT.forEach((mu) => {
  const next = Object.assign({}, base);
  next[mu.file] = base[mu.file].replace(mu.from, mu.to);
  if (next[mu.file] === base[mu.file]) { bad('变异「' + mu.name + '」锚点没命中'); return; }
  const errs = judge(next);
  if (errs.length) ok('变异被抓：' + mu.name);
  else bad('变异「' + mu.name + '」没被抓（门禁假绿）');
});

/* 回放自身变异：把 UNBOUND 分支改成返回全量，必须翻红 */
const rpMut = Object.assign({}, base);
rpMut.js = base.js.replace('return list.filter(x => !x.bound);', 'return list;');
if (rpMut.js === base.js) bad('回放变异锚点没命中');
else {
  const b2 = /_filterRows\(rows, scope\)\s*\{([\s\S]*?)\n  \},/.exec(rpMut.js);
  const fn2 = new Function('return function(rows, scope){' + b2[1] + '\n};')();
  const got2 = fn2.call({ _isCommittee: () => false }, [{ name: 'A', bound: true }, { name: 'B', bound: false }], 'UNBOUND');
  if (got2.length === 1) bad('回放变异没被抓（假绿）');
  else ok('回放变异被抓：UNBOUND 退回全量会被识破');
}

/* 空态回放自身变异：patch 把 emptyText 常量化必须翻红 */
const rpEmpty = Object.assign({}, base);
rpEmpty.js = base.js.replace('emptyText: EMPTY_TEXT[scope] || EMPTY_TEXT.ALL })', 'emptyText: EMPTY_TEXT.ALL })');
if (rpEmpty.js === base.js) bad('空态回放变异锚点没命中');
else {
  const pm2 = /patch: \(rows\) => \(\{([^}]*)\}\)/.exec(rpEmpty.js);
  const mk2 = new Function('rows', 'scope', 'EMPTY_TEXT', 'return {' + pm2[1] + '};');
  const got2 = mk2([], 'UNBOUND', { ALL: 'A', UNBOUND: 'U' });
  if (got2.emptyText === 'U') bad('空态回放变异没被抓（假绿）');
  else ok('空态回放变异被抓：空态文案常量化会被识破');
}

console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 全部通过（基线 + 执行回放 + 空态回放 + ' + MUT.length + ' 组静态变异 + 2 组回放变异）'));
process.exit(failed ? 1 : 0);
