#!/usr/bin/env node
/**
 * 门禁：名册搜索一键清空 + 未绑定名单只读复制（2026-12-15 · card#812 方案一）
 *
 * 判据覆盖：
 *   ① 搜索栏尾清空按钮：wx:if 门控（memberKw 非空且未折叠）+ catchtap 阻止冒泡 + 清空后重刷
 *   ② _loadMembers 请求代次守卫：每次自增、旧回包（then / catch 两处）一律丢弃
 *   ③ 未绑定复制胶囊：身份 + UNBOUND 作用域 + 非空名单三重门控，catchtap 入口
 *   ④ 脱敏文案纯函数单一真源：只出姓名 + 学号后两位，不出现完整学号 / 手机号
 *   ⑤ 执行回放：真跑 buildUnboundCopyText / 清空方法体 / 代次守卫语句
 * 变异自证：改坏任一环必须翻红。
 * 用法：node scripts/check-roster-copy-clear.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (t) => String(t || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const stripWxml = (t) => String(t || '').replace(/<!--[\s\S]*?-->/g, '');

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };

const REL = {
  js: 'miniprogram/pkg-manage/roster/index.js',
  wxml: 'miniprogram/pkg-manage/roster/index.wxml',
  wxss: 'miniprogram/pkg-manage/roster/index.wxss',
  fn: 'miniprogram/pkg-manage/utils/roster-copy.js'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function methodBody(src, name) {
  const m = new RegExp(name + '\\(\\)\\s*\\{([\\s\\S]*?)\\n  \\}').exec(src);
  return m ? m[1] : '';
}

function judge(S) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js);
  const wxml = stripWxml(S.wxml);
  const wxss = S.wxss;
  const fn = stripJs(S.fn);

  p(/const rosterCopy = require\('\.\.\/utils\/roster-copy'\);/.test(js), '名册页未接入 roster-copy 单一真源');
  const clear = methodBody(js, 'onMemberKwClear');
  p(!!clear, '缺 onMemberKwClear 方法');
  p(/if \(!this\.data\.memberKw\) return;/.test(clear), '清空入口缺空词早退（空点也应省一次请求）');
  p(/this\.setData\(\{ memberKw: '', searchFocus: true \}\);/.test(clear), '清空未把 memberKw 置空并聚焦输入框');
  p(/this\._loadMembers\(\);/.test(clear), '清空后未重刷全班名单');

  const load = /_loadMembers\(\)\s*\{([\s\S]*?)\n  \},/.exec(js);
  p(!!load, '抽不到 _loadMembers');
  if (load) {
    const body = load[1];
    p(/const gen = \(this\._rosterGen = \(this\._rosterGen \|\| 0\) \+ 1\);/.test(body), '_loadMembers 缺请求代次自增');
    const stale = (body.match(/if \(gen !== this\._rosterGen\) return;/g) || []).length;
    p(stale >= 2, '代次守卫不足两处（then 与 catch 都要拦旧回包），实得 ' + stale);
  }

  p(/<view wx:if="\{\{memberKw && !searchCollapsed\}\}" class="mb-kw-clear" catchtap="onMemberKwClear"/.test(wxml),
    '搜索尾清空按钮缺 wx:if 门控或没用 catchtap（冒泡会误触 onSearchToggle）');
  p(/class="mb-unbound-copy" catchtap="onCopyUnbound"/.test(stripWxml(S.wxml)), '复制胶囊未用 catchtap 入口');
  p(/wx:if="\{\{\(isSuper \|\| isCounselor\) && groupFilter === 'UNBOUND' && viewMembers\.length > 0\}\}"/.test(wxml),
    '复制胶囊缺「身份 + UNBOUND + 非空名单」三重门控');

  const copy = methodBody(js, 'onCopyUnbound');
  p(!!copy, '缺 onCopyUnbound 方法');
  p(/if \(!\(this\.data\.isSuper \|\| this\.data\.isCounselor\) \|\| this\.data\.groupFilter !== 'UNBOUND'\) return;/.test(copy),
    '复制方法入口缺身份 / 作用域双闸（wxml 被绕过时会漏名单）');
  p(/rosterCopy\.copyUnbound\(\{ className: className, members: list \}\);/.test(copy), '复制方法未走单一真源');

  p(/\.mb-kw-clear\s*\{/.test(wxss), '缺 .mb-kw-clear 样式');
  p(/\.mb-unbound-copy\s*\{/.test(wxss), '缺 .mb-unbound-copy 样式（复制胶囊无样式）');
  p(!/class="mb-chip[^"]*mb-unbound-copy/.test(wxml), '复制胶囊不应复用筛选 chip 语义（chip-motion 挤开动画）');

  const tail = /function tailOf\(row\)\s*\{([\s\S]*?)\n\}/.exec(fn);
  p(!!tail && /if \(row\.seq !== undefined && row\.seq !== null && row\.seq !== ''\) return String\(row\.seq\);/.test(tail ? tail[1] : ''),
    'tailOf 未优先使用已派生的 seq（改用完整学号会脱敏失效）');
  p(!/return String\(row\.studentNo\)/.test(fn), 'tailOf 不得把完整学号写进文案');
  p(/function tailOf\(row\)/.test(fn) && /util\.seqOf\(digits\)/.test(fn), '纯函数缺学号后两位派生');
  p(/function buildUnboundCopyText\(info\)/.test(fn), '缺 buildUnboundCopyText 单一真源');
  p(/未绑定微信（' \+ parts\.length \+ '人）：/.test(fn), '文案缺「未绑定微信（N人）」前缀（人数须按实际写出姓名数）');
  p(/parts\.join\('、'\)/.test(fn), '名单分隔符不是「、」');
  p(!/info\.className \+/.test(fn) || /const className = String\(info\.className \|\| ''\)\.trim\(\)/.test(fn),
    '班级名前缀未做空值兜底（会出现 undefined）');

  /* 2026-12-28 方案1：管理视图值日负荷排序 + 当前视角脱敏复制（静态契约，断言只增不减） */
  p(/const SORT_MODES = \[/.test(fn) && /function sortViewMembers\(rows, mode\)/.test(fn)
    && /function buildCurrentCopyText\(info\)/.test(fn) && /function copyCurrent\(info\)/.test(fn),
    'roster-copy 缺 SORT_MODES / sortViewMembers / buildCurrentCopyText / copyCurrent 单一真源');
  p(/const list = \(Array\.isArray\(rows\) \? rows : \[\]\)\.slice\(\);/.test(fn)
    && /const ax = a && a\.groupTag === 'X' \? 1 : 0;/.test(fn)
    && /if \(ac !== bc\) return key === 'dutyAsc' \? ac - bc : bc - ac;\n    return aseq - bseq;/.test(fn),
    'sortViewMembers 缺不改真源 / X 组固定末尾 / 同次数学号升序稳排');
  p(/const seeNo = !!info\.canSeeNo;/.test(fn) && /if \(seeNo\) \{/.test(fn)
    && /if \(!parts\.length\) return '';/.test(fn),
    'buildCurrentCopyText 缺 canSeeNo 双闸或空名单早退');
  p(/function copyCurrent\(info\)/.test(fn) && /util\.toast\('已复制当前名单'\)/.test(fn)
    && (fn.match(/util\.toast\('复制失败，请重试'\)/g) || []).length >= 2,
    'copyCurrent 缺成功/失败可见 toast（M3 不静默）');
  p(/sortMode: 'seq'/.test(js) && /_viewRows\(rows, scope, mode\)/.test(js)
    && /onSortMode\(e\)/.test(js) && /onCopyCurrent\(\)/.test(js),
    '名册页缺 sortMode / _viewRows / onSortMode / onCopyCurrent 接线');
  p(/this\._viewRows\(list, this\.data\.groupFilter\)/.test(js)
    && /next: \(\) => this\._viewRows\(this\.data\.members, scope\)/.test(js)
    && /viewMembers: this\._viewRows\(this\.data\.members, this\.data\.groupFilter, mode\)/.test(js),
    '_applyMemberRows / _applyFilter / onSortMode 未走 _viewRows 单一派生');
  p(/if \(!this\.data\.canManage\) return;/.test(js)
    && /canSeeNo: !!this\.data\.canSeeNo/.test(js),
    '排序入口缺管理视图闸或复制未透传 canSeeNo 双闸');
  p(/class="rb-viewbar"/.test(wxml) && /data-mode="dutyAsc"/.test(wxml)
    && /data-mode="dutyDesc"/.test(wxml)
    && (wxml.match(/catchtap="onSortMode"/g) || []).length === 3
    && !/bindtap="onSortMode"/.test(wxml),
    '视图工具条缺三态排序 catchtap 接线');
  p(/class="rb-copy-current" catchtap="onCopyCurrent"/.test(wxml)
    && /wx:if="\{\{groupFilter !== 'UNBOUND' && viewMembers\.length > 0\}\}"/.test(wxml),
    '当前名单复制胶囊缺与 UNBOUND 互斥门控或 catchtap');
  p(/\.rb-viewbar-pill\.on\s*\{/.test(wxss) && /\.rb-copy-current\s*\{/.test(wxss),
    '缺排序胶囊选中态与当前名单复制胶囊样式');

  /* 2026-12-29 每日巡检缺陷4：冷启动 authChecked=false 就绪后权限翻转补拉成员（断言只增不减） */
  const ready = /if \(app && app\.globalData && !app\.globalData\.authChecked\) \{([\s\S]*?)\n    \}\n    this\._loadStats\(\);/.exec(js);
  p(!!ready, '缺冷启动 authChecked=false 就绪补刷块');
  if (ready) {
    const rb = ready[1];
    p(/const prevManage = this\.data\.canManage;\n\s*const prevSeeNo = this\.data\.canSeeNo;/.test(rb),
      '就绪回调缺旧权限闸快照 prevManage/prevSeeNo');
    p(/if \(\(s2 \|\| c2\) !== prevManage \|\| \(s2 \|\| c2 \|\| l2\) !== prevSeeNo\) this\._loadMembers\(\);/.test(rb),
      '权限闸翻转未补调 _loadMembers()（全员误显「未绑定」、值日负荷排序失效）');
    // 真跑就绪块：权限翻转补拉一次、未翻转不多拉、降权回落 ALL
    function replayReady(o) {
      let readyCb = null;
      const app = {
        globalData: { authChecked: false, profile: o.profile },
        isSuper: () => o.s2, isAdmin: () => false,
        canRosterEdit: () => false, canGrantPosition: () => false,
        canLeave: () => o.l2,
        ready: () => ({ then: (cb) => { readyCb = cb; } })
      };
      const ctx = {
        data: { canManage: o.prevManage, canSeeNo: o.prevSeeNo, groupFilter: o.groupFilter || 'ALL' },
        setData(patch, cb) { this.data = Object.assign({}, this.data, patch); if (typeof cb === 'function') cb(); },
        _loadLeaveBoard() { this.calls.push('leaveBoard'); },
        _loadMembers() { this.calls.push('members'); },
        _applyFilter(scope) { this.calls.push('filter:' + scope); this.data.groupFilter = scope; },
        calls: []
      };
      try {
        new Function('app', 'return (function(){' + rb + '\n});')(app).call(ctx);
        if (typeof readyCb === 'function') readyCb();
      } catch (e) { out.push('冷启动回放异常：' + e.message); return ctx; }
      return ctx;
    }
    const flip = replayReady({ s2: true, c2: false, l2: false, profile: { groupTag: 'A' }, prevManage: false, prevSeeNo: false });
    p(flip.data.canManage === true && flip.data.canSeeNo === true
      && flip.calls.filter((x) => x === 'members').length === 1,
      '冷启动回放：权限闸翻转未补拉 _loadMembers() 一次');
    const same = replayReady({ s2: true, c2: false, l2: true, profile: { groupTag: 'A' }, prevManage: true, prevSeeNo: true });
    p(same.calls.filter((x) => x === 'members').length === 0,
      '冷启动回放：权限闸未翻转时多发 _loadMembers()');
    const demote = replayReady({ s2: false, c2: false, l2: false, profile: { groupTag: 'A' },
      prevManage: true, prevSeeNo: true, groupFilter: 'UNBOUND' });
    p(demote.data.canSeeNo === false && demote.calls.indexOf('filter:ALL') >= 0,
      '冷启动回放：降权后未回落 ALL');
  }
  return out;
}

const baseErrors = judge(RAW);
if (baseErrors.length) { bad('基线校验未通过：'); baseErrors.forEach((e) => console.log('    - ' + e)); }
else ok('基线全通过');

/* ---------- 执行回放 ①：真跑脱敏文案纯函数 ---------- */
const rosterCopy = require('../miniprogram/pkg-manage/utils/roster-copy');
const cases = [
  {
    name: '班级名 + seq 尾号',
    info: { className: '示例班级A', members: [{ name: '张三', seq: 1 }, { name: '李四', seq: 56 }] },
    want: '示例班级A · 未绑定微信（2人）：张三(1)、李四(56)'
  },
  {
    name: '缺 seq 时从完整学号现算尾号且不外泄完整学号',
    info: { className: '', members: [{ name: '王五', studentNo: '<JOIN_TOKEN>0107', phone: '13800138000' }] },
    want: '未绑定微信（1人）：王五(7)'
  },
  { name: '空名单不拼空文案', info: { className: '示例班级A', members: [] }, want: '' },
  {
    name: '无姓名行被跳过',
    info: { className: '示例班级A', members: [{ seq: 3 }, { name: '赵六', seq: 9 }] },
    want: '示例班级A · 未绑定微信（1人）：赵六(9)'
  }
];
cases.forEach((c) => {
  const got = rosterCopy.buildUnboundCopyText(c.info);
  if (got !== c.want) bad('文案回放「' + c.name + '」不符：' + JSON.stringify(got) + ' ≠ ' + JSON.stringify(c.want));
  else ok('文案回放「' + c.name + '」通过');
  if (/<JOIN_TOKEN>0107|13800138000|undefined/.test(got)) bad('文案回放「' + c.name + '」泄漏完整学号/手机号或出现 undefined');
});

/* ---------- 执行回放 ②：真跑清空方法体 ---------- */
const clearBody = methodBody(stripJs(RAW.js), 'onMemberKwClear');
if (!clearBody) bad('方法回放：抽不到 onMemberKwClear');
else {
  const run = new Function('return function(){\n' + clearBody + '\n};')();
  const mk = (kw) => {
    const ctx = { data: { memberKw: kw, searchFocus: false }, calls: [], setData(p) { this.data = Object.assign({}, this.data, p); this.calls.push(p); }, _loadMembers() { this.calls.push('load'); } };
    run.call(ctx);
    return ctx;
  };
  const a = mk('张三');
  if (a.data.memberKw !== '' || a.data.searchFocus !== true || a.calls.filter(x => x === 'load').length !== 1) {
    bad('清空回放：未清空关键词/未聚焦/未重刷 → ' + JSON.stringify(a));
  } else ok('清空回放：关键词清空 + 聚焦 + 重刷一次，全部正确');
  const b = mk('');
  if (b.calls.filter(x => x === 'load').length !== 0) bad('清空回放：空词时仍发请求（应早退）');
  else ok('清空回放：空词早退，不发多余请求');
}

/* ---------- 执行回放 ③：真跑代次守卫语句（从源码抽取，不抄实现） ---------- */
const loadBody = /_loadMembers\(\)\s*\{([\s\S]*?)\n  \},/.exec(stripJs(RAW.js));
const genStmt = loadBody && /const gen = \(this\._rosterGen = \(this\._rosterGen \|\| 0\) \+ 1\);/.exec(loadBody[1]);
const staleStmts = loadBody && loadBody[1].match(/if \(gen !== this\._rosterGen\) return;/g);
if (!genStmt || !staleStmts || staleStmts.length < 2) bad('代次回放：抽不到守卫语句');
else {
  // 自增语句原样从源码抽取执行
  const nextGen = new Function(genStmt[0] + '\nreturn gen;');
  // 过期守卫语句原样从源码抽取，gen 由调用方传入（模拟在途旧回包）
  const staleCheck = new Function('gen', staleStmts.join('\n') + '\nreturn gen;');
  const ctx = { _rosterGen: 0 };
  const g1 = nextGen.call(ctx);
  const g2 = nextGen.call(ctx);
  if (g1 !== 1 || g2 !== 2 || ctx._rosterGen !== 2) bad('代次回放：自增不正确 → ' + JSON.stringify({ g1, g2, ctx }));
  else ok('代次回放：每次请求自增 1 → 2');
  // 用旧代次 g1 在最新代次已是 3 的上下文里跑过期守卫，提前 return ⇒ undefined
  ctx._rosterGen = 3;
  if (staleCheck.call(ctx, g1) !== undefined) bad('代次回放：旧回包未被丢弃（假绿）');
  else ok('代次回放：旧代次回包被丢弃，不会覆盖清空态');
}

/* ---------- 执行回放 ④：方案1 排序与当前名单脱敏复制纯函数 ---------- */
const sortRows = [
  { id: 1, name: '甲', seq: 3, dutyCount: 2, groupTag: 'A', roleTag: '' },
  { id: 2, name: '乙', seq: 1, dutyCount: 5, groupTag: 'B', roleTag: '' },
  { id: 3, name: '丙', seq: 2, dutyCount: 2, groupTag: 'A', roleTag: '班长' },
  { id: 4, name: '丁', seq: 999, dutyCount: 0, groupTag: 'X', roleTag: '辅导员' }
];
const sortSnap = JSON.stringify(sortRows);
const idsOf = (rows) => rows.map((x) => x.id).join(',');
if (idsOf(rosterCopy.sortViewMembers(sortRows, 'seq')) !== '2,3,1,4'
  || idsOf(rosterCopy.sortViewMembers(sortRows, 'dutyAsc')) !== '3,1,2,4'
  || idsOf(rosterCopy.sortViewMembers(sortRows, 'dutyDesc')) !== '2,3,1,4'
  || idsOf(rosterCopy.sortViewMembers(sortRows, 'bogus')) !== '2,3,1,4') {
  bad('排序回放：三态排序（同次数按学号升序、X 组末尾、非法态回落按学号）不符');
} else ok('排序回放：三态排序 + 同次数学号升序 + X 组固定末尾 + 非法态回落 全部正确');
if (JSON.stringify(sortRows) !== sortSnap) bad('排序回放：sortViewMembers 污染了入参真源');
else ok('排序回放：入参真源零污染');
const copyAll = rosterCopy.buildCurrentCopyText({ className: '示例班级A', members: sortRows.slice(0, 3), canSeeNo: true });
const copyRo = rosterCopy.buildCurrentCopyText({ className: '示例班级A', members: sortRows.slice(0, 3), canSeeNo: false });
if (copyAll !== '示例班级A · 当前名单（3人）：甲(3)、乙(1)、丙(2)·班长') bad('当前名单脱敏回放：管理/班委视角格式不符 → ' + copyAll);
else ok('当前名单脱敏回放：班委附职位、成员姓名+学号尾号');
if (copyRo !== '示例班级A · 当前名单（3人）：甲、乙、丙' || /\(|·班长/.test(copyRo)) bad('当前名单脱敏回放：只读成员未守住仅姓名双闸 → ' + copyRo);
else ok('当前名单脱敏回放：普通只读成员仅姓名、不露尾号与负荷');
if (rosterCopy.buildCurrentCopyText({ className: '示例班级A', members: [], canSeeNo: true }) !== '') bad('当前名单脱敏回放：空名单应返回空串');
else ok('当前名单脱敏回放：空名单不拼空壳');

/* ---------- 执行回放 ⑤：真跑页面 _viewRows / onSortMode / onCopyCurrent 方法体 ---------- */
function extractBody(src, name) {
  const m = new RegExp('(?:^|\\n)[ \\t]*' + name + '\\([^)]*\\)\\s*\\{').exec(src);
  if (!m) return '';
  const open = src.indexOf('{', m.index + m[0].length - 1);
  let d = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') d++;
    else if (src[i] === '}' && --d === 0) return src.slice(open + 1, i);
  }
  return '';
}
const jsStripped = stripJs(RAW.js);
const viewRowsBody = extractBody(jsStripped, '_viewRows');
const sortModeBody = extractBody(jsStripped, 'onSortMode');
const copyCurBody = extractBody(jsStripped, 'onCopyCurrent');
if (!viewRowsBody || !sortModeBody || !copyCurBody) bad('页面方法回放：抽不到 _viewRows / onSortMode / onCopyCurrent');
else {
  const ctx = {
    data: { canManage: true, sortMode: 'seq', groupFilter: 'ALL', members: sortRows,
      viewMembers: sortRows.slice(), canSeeNo: true, navTitle: '成员与分组', isSuper: true },
    rosterCopy: Object.assign({}, rosterCopy, {
      sortViewMembers: rosterCopy.sortViewMembers,
      SORT_MODES: rosterCopy.SORT_MODES,
      copyCurrent(info) { this.captured.push(info); return true; },
      captured: []
    }),
    setData(p) { this.data = Object.assign({}, this.data, p); },
    _filterRows(rows, scope) { return scope === 'ALL' ? rows : []; }
  };
  const sandbox = { rosterCopy: ctx.rosterCopy, console };
  vm.runInNewContext('this.fns = {\n'
    + '_viewRows: function(rows, scope, mode){\n' + viewRowsBody + '\n},\n'
    + 'onSortMode: function(e){\n' + sortModeBody + '\n},\n'
    + 'onCopyCurrent: function(){\n' + copyCurBody + '\n}\n};', sandbox);
  ctx._viewRows = sandbox.fns._viewRows;
  ctx.onSortMode = sandbox.fns.onSortMode;
  ctx.onCopyCurrent = sandbox.fns.onCopyCurrent;
  ctx.onSortMode({ currentTarget: { dataset: { mode: 'dutyAsc' } } });
  if (ctx.data.sortMode !== 'dutyAsc' || idsOf(ctx.data.viewMembers) !== '3,1,2,4'
    || idsOf(ctx.data.members) !== '1,2,3,4') bad('页面方法回放：onSortMode 未仅重派生 viewMembers → ' + JSON.stringify({ sortMode: ctx.data.sortMode, viewMembers: idsOf(ctx.data.viewMembers), members: idsOf(ctx.data.members) }));
  else ok('页面方法回放：onSortMode 排序后 members 真源不变');
  ctx.data.canManage = false;
  ctx.onSortMode({ currentTarget: { dataset: { mode: 'dutyDesc' } } });
  if (ctx.data.sortMode !== 'dutyAsc') bad('页面方法回放：非管理视图未挡住排序入口');
  else ok('页面方法回放：非管理视图排序入口被挡');
  ctx.data.canSeeNo = false;
  ctx.onCopyCurrent();
  const cap = ctx.rosterCopy.captured;
  if (cap.length !== 1 || cap[0].canSeeNo !== false) bad('页面方法回放：onCopyCurrent 未走单一真源或未透传 canSeeNo 双闸');
  else ok('页面方法回放：onCopyCurrent 走单一真源并透传 canSeeNo 双闸');
}

/* ---------- 变异自证 ---------- */
const MUT = [
  { n: '清空按钮去掉 catchtap（会冒泡误触展开）', f: 'wxml', from: 'class="mb-kw-clear" catchtap="onMemberKwClear"', to: 'class="mb-kw-clear" bindtap="onMemberKwClear"' },
  { n: '清空按钮去掉 wx:if 空词门控', f: 'wxml', from: '<view wx:if="{{memberKw && !searchCollapsed}}" class="mb-kw-clear"', to: '<view class="mb-kw-clear"' },
  { n: '清空按钮改 bindtap 且移除 disabled 条件', f: 'wxml', from: 'wx:if="{{memberKw && !searchCollapsed}}"', to: 'wx:if="{{!searchCollapsed}}"' },
  { n: '复制胶囊去掉三重门控', f: 'wxml', from: 'wx:if="{{(isSuper || isCounselor) && groupFilter === \'UNBOUND\' && viewMembers.length > 0}}"', to: '' },
  { n: '复制胶囊去掉身份 / 作用域双闸', f: 'js', from: "    if (!(this.data.isSuper || this.data.isCounselor) || this.data.groupFilter !== 'UNBOUND') return;\n", to: '' },
  { n: '清空方法删掉重刷', f: 'js', from: "    this.setData({ memberKw: '', searchFocus: true });\n    this._loadMembers();", to: "    this.setData({ memberKw: '', searchFocus: true });" },
  { n: '代次自增被删', f: 'js', from: 'const gen = (this._rosterGen = (this._rosterGen || 0) + 1);', to: 'const gen = 0;' },
  { n: 'then 回包代次守卫被删', f: 'js', from: '        if (gen !== this._rosterGen) return;\n', to: '' },
  { n: 'catch 回包代次守卫被删', f: 'js', from: '        if (gen !== this._rosterGen) return;\n        if (!cached)', to: '        if (!cached)' },
  { n: '文案改用完整学号（脱敏失效）', f: 'fn', from: "  if (row.seq !== undefined && row.seq !== null && row.seq !== '') return String(row.seq);\n", to: "  if (row.studentNo) return String(row.studentNo);\n" },
  { n: '名单分隔符被改（格式契约漂移）', f: 'fn', from: "parts.join('、')", to: "parts.join(',')", all: true },
  { n: '清空按钮样式被删', f: 'wxss', from: '.mb-kw-clear {\n', to: '.mb-kw-clear-unused {\n' },
  /* 2026-12-28 方案1 新增变异（断言只增不减） */
  { n: '排序去掉 X 组固定末尾', f: 'fn', from: "    const ax = a && a.groupTag === 'X' ? 1 : 0;\n", to: '' },
  { n: '排序去掉同次数学号升序稳排', f: 'fn', from: '    if (ac !== bc) return key === \'dutyAsc\' ? ac - bc : bc - ac;\n    return aseq - bseq;', to: '    return 0;' },
  { n: '当前名单文案去掉 canSeeNo 双闸', f: 'fn', from: '  const seeNo = !!info.canSeeNo;', to: '  const seeNo = true;' },
  { n: '当前名单复制失败静默无 toast', f: 'fn', from: "      util.toast('复制失败，请重试');", to: '' },
  { n: '_applyMemberRows 改回 _filterRows 绕过排序', f: 'js', from: 'viewMembers: this._viewRows(list, this.data.groupFilter),', to: 'viewMembers: this._filterRows(list, this.data.groupFilter),' },
  { n: '_applyFilter 改回 _filterRows 绕过排序', f: 'js', from: 'next: () => this._viewRows(this.data.members, scope),', to: 'next: () => this._filterRows(this.data.members, scope),' },
  { n: 'onSortMode 去掉管理视图闸', f: 'js', from: '    if (!this.data.canManage) return;\n    const mode =', to: '    const mode =' },
  { n: 'onCopyCurrent 不透传 canSeeNo 双闸', f: 'js', from: '      canSeeNo: !!this.data.canSeeNo', to: '      canSeeNo: true' },
  { n: '排序胶囊改 bindtap（冒泡误触行点击）', f: 'wxml', from: 'catchtap="onSortMode"', to: 'bindtap="onSortMode"' },
  { n: '当前名单复制与 UNBOUND 胶囊失去互斥', f: 'wxml', from: "wx:if=\"{{groupFilter !== 'UNBOUND' && viewMembers.length > 0}}\"", to: 'wx:if="{{viewMembers.length > 0}}"' },
  { n: '排序工具条样式被删', f: 'wxss', from: '.rb-viewbar-pill.on {\n', to: '.rb-viewbar-pill-off {\n' },
  /* 2026-12-29 每日巡检缺陷4 新增变异（断言只增不减） */
  { n: '冷启动就绪回调缺旧权限闸快照', f: 'js',
    from: '        const prevManage = this.data.canManage;\n        const prevSeeNo = this.data.canSeeNo;\n', to: '' },
  { n: '冷启动权限翻转漏补拉 _loadMembers()', f: 'js',
    from: '          if ((s2 || c2) !== prevManage || (s2 || c2 || l2) !== prevSeeNo) this._loadMembers();\n', to: '' },
  { n: '冷启动就绪无条件重拉 _loadMembers()（权限未翻转多发请求）', f: 'js',
    from: 'if ((s2 || c2) !== prevManage || (s2 || c2 || l2) !== prevSeeNo) this._loadMembers();',
    to: 'this._loadMembers();' }
];
MUT.forEach((mu) => {
  const next = Object.assign({}, RAW);
  next[mu.f] = mu.all ? RAW[mu.f].split(mu.from).join(mu.to) : RAW[mu.f].replace(mu.from, mu.to);
  if (next[mu.f] === RAW[mu.f]) { bad('变异「' + mu.n + '」锚点没命中'); return; }
  const errs = judge(next);
  if (errs.length) ok('变异被抓：' + mu.n);
  else bad('变异「' + mu.n + '」没被抓（门禁假绿）');
});

if (failed) { console.log('❌ 失败 ' + failed + ' 项'); process.exit(1); }
console.log('✅ 名册清空 + 未绑定复制门禁通过');
