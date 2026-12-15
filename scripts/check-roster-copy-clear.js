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
  { n: '名单分隔符被改（格式契约漂移）', f: 'fn', from: "parts.join('、')", to: "parts.join(',')" },
  { n: '清空按钮样式被删', f: 'wxss', from: '.mb-kw-clear {\n', to: '.mb-kw-clear-unused {\n' },
];
MUT.forEach((mu) => {
  const next = Object.assign({}, RAW);
  next[mu.f] = RAW[mu.f].replace(mu.from, mu.to);
  if (next[mu.f] === RAW[mu.f]) { bad('变异「' + mu.n + '」锚点没命中'); return; }
  const errs = judge(next);
  if (errs.length) ok('变异被抓：' + mu.n);
  else bad('变异「' + mu.n + '」没被抓（门禁假绿）');
});

if (failed) { console.log('❌ 失败 ' + failed + ' 项'); process.exit(1); }
console.log('✅ 名册清空 + 未绑定复制门禁通过');
