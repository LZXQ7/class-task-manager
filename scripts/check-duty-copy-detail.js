#!/usr/bin/env node
/**
 * 门禁：「复制值日详情」入口迁移 + 双节格式（2026-12-04 迁移 / 2026-12-05 节次改口径）
 *   旧口径（1.0.9.14/15）：按钮在 components/duty-sheet 的成员详情弹层。
 *   迁移口径：按钮只放值日页「课次成员首弹层」(groupShow)，duty-sheet 彻底移除；
 *             四行文案抽到 utils/duty-copy.js 单一真源（M1）。
 *   12-05 口径：按钮移到成员列表**下方**；上课节次由「第X节」改为教务大节
 *             「X-X节」（1→1-2、2→3-4、3→5-6、4→7-8、5→9-10），CLEAN 仍「18点前」。
 *
 * 判据覆盖：
 *   ① 后端 duty.detail 仍并行下发 className（复制内容权威来源）
 *   ② duty-sheet 无 canCopy / onCopyDetail / 复制 WXML / .ds-btn.copy 样式
 *   ③ 共享纯函数四行文案 + M.D 日期 + 去重名单 + periodText 双节转换 + 剪贴板提示
 *   ④ 值日页 canCopy 用 app.canLeave（全体班委）、onGroupCopy 接线
 *   ⑤ 值日页课次成员弹层：按钮在 dt-group-list 成员列表**之后**、全局仅一处、样式走令牌
 *   ⑥ 执行回放：period 1~5 / CLEAN / 自带「第N节」 / 仅 whenText 四种输入真跑
 * 变异自证：改坏任一处必须翻红。
 * 用法：node scripts/check-duty-copy-detail.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const strip = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '');

const base = {
  dutyFn: read('cloudfunctions/duty/index.js'),
  sheetJs: read('miniprogram/components/duty-sheet/index.js'),
  sheetWxml: read('miniprogram/components/duty-sheet/index.wxml'),
  sheetWxss: read('miniprogram/components/duty-sheet/index.wxss'),
  copyJs: read('miniprogram/utils/duty-copy.js'),
  dutyJs: read('miniprogram/pages/duty/index.js'),
  dutyWxml: read('miniprogram/pages/duty/index.wxml'),
  dutyWxss: read('miniprogram/pages/duty/index.wxss')
};

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };

function judge(s) {
  const out = [];
  const p = (cond, msg) => { if (!cond) out.push(msg); };
  const fn = strip(s.dutyFn);
  const sheet = strip(s.sheetJs);
  const copy = strip(s.copyJs);
  const page = strip(s.dutyJs);
  const wxml = s.dutyWxml;

  /* ① 后端：duty.detail 并行首批查班级名 + 返回 className */
  const detail = /detail:\s*\{([\s\S]*?)\n  \},/.exec(fn);
  p(!!detail, 'duty 云函数缺 detail action');
  if (detail) {
    const b = detail[1];
    p(/Promise\.all\(\[/.test(b), 'detail 首批未并行');
    p(/SELECT name FROM `class` WHERE id = \?/.test(b), 'detail 未查班级名');
    p(/className,/.test(b), 'detail 返回体未下发 className');
  }

  /* ② duty-sheet：复制相关实现必须清零 */
  p(!/canCopy/.test(sheet), 'duty-sheet 仍残留 canCopy');
  p(!/onCopyDetail/.test(sheet), 'duty-sheet 仍残留 onCopyDetail');
  p(!/复制值日详情/.test(s.sheetWxml), 'duty-sheet WXML 仍露出「复制值日详情」按钮');
  p(!/\.ds-btn\.copy/.test(s.sheetWxss), 'duty-sheet WXSS 仍残留 .ds-btn.copy 样式');
  p(/'canAct, adjusting, detail'/.test(sheet), '组件 footer 观察器未随复制入口迁移收敛');
  p(/canAct \|\| adjusting/.test(sheet), '组件 footer need 仍把 canCopy 算在内');

  /* ③ 共享文案唯一真源 */
  p(/function mdOf\(/.test(copy) && /Number\(p\[1\]\) \+ '\.' \+ Number\(p\[2\]\)/.test(copy),
    '共享文案缺 M.D 日期转换');
  p(/function periodText\(kind, period, fallback\)/.test(copy), '共享文案缺 periodText 双节纯函数');
  p(/if \(kind === 'CLEAN'\) return util\.CLEAN_WHEN/.test(copy),
    'periodText 未让保洁课输出「18点前」');
  p(/\(2 \* p - 1\) \+ '-' \+ \(2 \* p\) \+ '节'/.test(copy),
    'periodText 未按 (2p-1)-(2p)节 转换大节');
  const build = /function buildDutyCopyText\(info\)\s*\{([\s\S]*?)\n\}/.exec(copy);
  p(!!build, '共享文案缺 buildDutyCopyText');
  if (build) {
    const c = build[1];
    p(/上课时间：/.test(c) && /任课教师：/.test(c) && /上课班级：/.test(c) && /打扫卫生：/.test(c),
      '共享文案缺四行字段');
    p(/info\.className/.test(c), '共享文案班级名未取 info.className');
    p(/duty\.teacher/.test(c), '共享文案未用任课教师字段');
    p(/periodText\(duty\.kind, duty\.period, duty\.whenText\)/.test(c),
      '复制文案未走 periodText（自带「第N节」会绕过双节转换）');
    p(!/util\.whenText\(duty\.kind, duty\.period\)/.test(c),
      '复制文案仍用 util.whenText，会输出「第N节」');
    p(/info\.peers \|\| \[\]/.test(c) && /seen\[n\]/.test(c), '共享文案名单未按人去重');
  }
  p(/wx\.setClipboardData/.test(copy) && /已复制值日详情/.test(copy), '共享文案未写剪贴板或成功提示');
  p(/fail:\s*\(e\)\s*=>/.test(copy) && /复制失败，请重试/.test(copy),
    '剪贴板失败未给用户提示（M3 静默吞错）');

  /* ④ 值日页：权限 + 复制接线 */
  p(/dutyCopy = require\('\.\.\/\.\.\/utils\/duty-copy'\)/.test(page), '值日页未引入共享复制模块');
  p(/canCopy: !!\(app && app\.canLeave && app\.canLeave\(\)\)/.test(page),
    '值日页 canCopy 未用 app.canLeave（全体班委口径）');
  const row = /onRow\(e\)\s*\{([\s\S]*?)\n  \},/.exec(page);
  p(!!row, '值日页缺 onRow');
  if (row) {
    p(!/members\.length\s*===\s*1/.test(row[1]),
      'onRow 仍保留单人课次专用分支（值日课次均为多人，不应有此分支）');
    p(/members\.length > 1/.test(row[1]), 'onRow 未以合并行（>1 人）作为成员弹层入口');
    p(/groupShow: true/.test(row[1]) && /groupMembers: members/.test(row[1]),
      'onRow 未把成员灌进课次成员弹层');
  }
  const copyFn = /onGroupCopy\(\)\s*\{([\s\S]*?)\n  \},/.exec(page);
  p(!!copyFn, '值日页缺 onGroupCopy');
  if (copyFn) {
    const c = copyFn[1];
    p(/this\.data\.canCopy/.test(c), 'onGroupCopy 未校验 canCopy');
    p(/api\.dutyDetail/.test(c), 'onGroupCopy 未取 duty.detail 权威字段');
    p(/dutyCopy\.copyDetail/.test(c), 'onGroupCopy 未走共享文案真源');
    p(/groupCopyBusy/.test(c), 'onGroupCopy 未防连点');
    p(/console\.error/.test(c) && /util\.toast/.test(c) && /复制失败，请重试/.test(c),
      'onGroupCopy 接口失败静默吞错（M3）');
  }

  /* ⑤ 值日页弹层 WXML / WXSS：按钮必须在成员列表之后、且全页仅一处 */
  p(/bindtap="onGroupCopy"/.test(wxml), '课次成员弹层复制按钮未接线');
  p(/canCopy && groupMembers\.length/.test(wxml), '复制按钮 wx:if 权限/空态条件不全');
  p(/复制值日详情/.test(wxml), '课次成员弹层缺复制按钮文案');
  p((wxml.match(/class="dt-group-copy"/g) || []).length === 1,
    '课次成员弹层复制按钮不唯一（上方/下方重复出现）');
  p(/class="dt-group-list"/.test(wxml), '成员列表缺 dt-group-list 容器');
  p(/class="dt-group-list"[\s\S]{0,300}wx:for="\{\{groupMembers\}\}"/.test(wxml),
    'dt-group-list 容器未包住 groupMembers 列表');
  p(wxml.indexOf('class="dt-group-copy"') > wxml.indexOf('class="dt-group-list"'),
    '复制按钮未在成员列表之后（应位于 wx:for 列表下方）');
  p(/\.dt-group-row:last-child\s*\{\s*border-bottom:\s*none/.test(s.dutyWxss),
    '列表末行底边框规则丢失（按钮下移后需靠容器保持）');
  p(/\.dt-group-copy\s*\{[^}]*margin:\s*16rpx/.test(s.dutyWxss),
    '复制按钮未调整上下间距（与列表之间无留白）');
  p(/\.dt-group-copy\s*\{[^}]*background:\s*var\(--brand-light\)/.test(s.dutyWxss),
    '复制按钮样式缺失或未走主题令牌');

  return out;
}

const errors = judge(base);
if (errors.length) {
  bad('基线校验未通过：');
  errors.forEach((e) => console.log('    - ' + e));
} else {
  ok('基线全通过');
}

/* ---- 执行回放：真跑 buildDutyCopyText + periodText，覆盖四种输入形态 ----
 * 静态判据只能看到「写了 periodText」，看不到「真的输出 1-2节」；这里真跑生产函数体。 */
function replayDutyCopy(src) {
  const bm = /function buildDutyCopyText\(info\)\s*\{([\s\S]*?)\n\}/.exec(src);
  const pm = /function periodText\(kind, period, fallback\)\s*\{([\s\S]*?)\n\}/.exec(src);
  if (!bm || !pm) return null;
  const sandbox = {
    module: { exports: {} }, exports: {}, console,
    wx: { showToast() {}, getAccountInfoSync() { return { miniProgram: { envVersion: 'release' } }; } }
  };
  require('vm').runInNewContext(read('miniprogram/utils/util.js'), sandbox, { filename: 'util.js' });
  const mdOf = (d) => {
    const p = String(d || '').split('-');
    return p.length >= 3 ? (Number(p[1]) + '.' + Number(p[2])) : String(d || '');
  };
  const periodText = new Function('util', 'return function(kind, period, fallback){' + pm[1] + '\n};')(sandbox.module.exports);
  const build = new Function('mdOf', 'util', 'periodText', 'return function(info){' + bm[1] + '\n};')(
    mdOf, sandbox.module.exports, periodText
  );
  const duty = (o) => Object.assign({ classDate: '2026-12-05', kind: 'COURSE', teacher: '王老师', name: '张三' }, o);
  const first = (x) => String((x || '').split('\n')[0]);
  return {
    p1: first(build({ duty: duty({ period: 1 }), peers: [], className: '示例班级A' })),
    p2: first(build({ duty: duty({ period: 2 }), peers: [], className: '示例班级A' })),
    p3: first(build({ duty: duty({ period: 3 }), peers: [], className: '示例班级A' })),
    p4: first(build({ duty: duty({ period: 4 }), peers: [], className: '示例班级A' })),
    p5: first(build({ duty: duty({ period: 5 }), peers: [], className: '示例班级A' })),
    clean: first(build({ duty: duty({ kind: 'CLEAN', period: 4 }), peers: [], className: '示例班级A' })),
    withWhen: first(build({ duty: duty({ period: 1, whenText: '第1节' }), peers: [], className: '示例班级A' })),
    fallbackOnly: first(build({ duty: duty({ kind: undefined, period: undefined, whenText: '第3节' }), peers: [], className: '示例班级A' }))
  };
}
const rp = replayDutyCopy(base.copyJs);
if (!rp) bad('执行回放：抽不到 buildDutyCopyText / periodText 方法体');
else {
  [['p1', '1-2节'], ['p2', '3-4节'], ['p3', '5-6节'], ['p4', '7-8节'], ['p5', '9-10节']].forEach(([k, want]) => {
    if (rp[k].indexOf(want) < 0) bad('执行回放：' + k + ' 未输出「' + want + '」→ ' + rp[k]);
    else ok('执行回放：' + k + ' 输出「' + want + '」');
  });
  if (rp.clean.indexOf('18点前') < 0) bad('执行回放：CLEAN 未输出「18点前」→ ' + rp.clean);
  else ok('执行回放：CLEAN 输出「18点前」');
  if (rp.withWhen.indexOf('1-2节') < 0) bad('执行回放：自带「第1节」未转成「1-2节」→ ' + rp.withWhen);
  else ok('执行回放：自带「第1节」被转成「1-2节」');
  if (rp.fallbackOnly.indexOf('5-6节') < 0) bad('执行回放：仅 whenText「第3节」未兜底成「5-6节」→ ' + rp.fallbackOnly);
  else ok('执行回放：仅 whenText「第3节」兜底成「5-6节」');
}

/* 变异自证：改坏任一处必须翻红 */
const MUT = [
  { name: '后端不下发 className', file: 'dutyFn', from: '        reassign,\n        className,\n        duty: {', to: '        reassign,\n        duty: {' },
  { name: '后端不查班级名', file: 'dutyFn', from: "        pool.query('SELECT name FROM `class` WHERE id = ?', [classId])\n      ]);", to: '        Promise.resolve([[]])\n      ]);' },
  { name: 'duty-sheet 重新加回复制按钮', file: 'sheetWxml', from: '  </view>\n</bottom-sheet>', to: '    <view class="ds-btn copy" bindtap="onCopyDetail">复制值日详情</view>\n  </view>\n</bottom-sheet>' },
  { name: '共享文案去掉班级名', file: 'copyJs', from: "'上课班级：' + (info.className || '本班')", to: "'上课班级：本班'" },
  { name: '共享文案去掉任课教师', file: 'copyJs', from: "'任课教师：' + (duty.teacher || '未填')", to: "'任课教师：未填'" },
  { name: '共享文案日期不转 M.D', file: 'copyJs', from: "Number(p[1]) + '.' + Number(p[2])", to: 'p[1] + p[2]' },
  { name: '共享文案名单不去重', file: 'copyJs', from: 'if (n && !seen[n]) { seen[n] = true; names.push(n); }', to: 'if (n) { names.push(n); }' },
  { name: '复制节次退回 util.whenText（第N节）', file: 'copyJs',
    from: '  const whenText = periodText(duty.kind, duty.period, duty.whenText);',
    to: "  const whenText = duty.whenText || util.whenText(duty.kind, duty.period);" },
  { name: 'periodText 不把大节转成双节', file: 'copyJs',
    from: '  if (p > 0 && Number.isInteger(p)) return (2 * p - 1) + \'-\' + (2 * p) + \'节\';',
    to: "  if (p > 0 && Number.isInteger(p)) return '第' + p + '节';" },
  { name: 'CLEAN 不显示 18点前', file: 'copyJs',
    from: "  if (kind === 'CLEAN') return util.CLEAN_WHEN || '18点前';",
    to: "  if (kind === 'CLEAN') return '第4节';" },
  { name: '自带 whenText 绕过转换', file: 'copyJs',
    from: '  const whenText = periodText(duty.kind, duty.period, duty.whenText);',
    to: "  const whenText = duty.whenText || periodText(duty.kind, duty.period, '');" },
  { name: '值日页 canCopy 退回 canSchedule', file: 'dutyJs', from: 'canCopy: !!(app && app.canLeave && app.canLeave()),', to: 'canCopy: !!(app && app.canSchedule && app.canSchedule()),' },
  { name: '恢复单人课次专用分支', file: 'dutyJs', from: 'if (members.length > 1) {', to: 'if (members.length > 1 || (members.length === 1 && this.data.canCopy)) {' },
  { name: 'onGroupCopy 不走共享文案', file: 'dutyJs', from: 'dutyCopy.copyDetail({', to: 'wx.setClipboardData({' },
  { name: '复制按钮移回成员列表上方（顶部多一处）', file: 'dutyWxml',
    from: '<view class="dt-group-list">\n        <view data-pressable',
    to: '<view wx:if="{{canCopy && groupMembers.length}}" class="dt-group-copy" bindtap="onGroupCopy">复制值日详情</view>\n      <view class="dt-group-list">\n        <view data-pressable' },
  { name: '删掉成员列表容器', file: 'dutyWxml', from: '<view class="dt-group-list">', to: '<view class="dt-group-list-mut">' },
  { name: '复制按钮去掉权限判断', file: 'dutyWxml', from: 'canCopy && groupMembers.length', to: 'groupMembers.length' },
  { name: '复制按钮改绑错误事件', file: 'dutyWxml', from: 'bindtap="onGroupCopy"', to: 'bindtap="onNothing"' },
  { name: '复制按钮样式删掉', file: 'dutyWxss', from: '.dt-group-copy {', to: '.dt-group-copy-unused {' },
  { name: '剪贴板失败回调被删', file: 'copyJs', from: '    fail: (e) => {', to: '    _unusedFail: (e) => {' },
  { name: '取详情失败静默吞错', file: 'dutyJs',
    from: "        util.toast('复制失败，请重试');\n        this.setData({ groupCopyBusy: false });",
    to: '        this.setData({ groupCopyBusy: false });' }
];

MUT.forEach((mu) => {
  const next = Object.assign({}, base);
  next[mu.file] = base[mu.file].replace(mu.from, mu.to);
  if (next[mu.file] === base[mu.file]) { bad('变异「' + mu.name + '」锚点没命中'); return; }
  const errs = judge(next);
  if (errs.length) ok('变异被抓：' + mu.name);
  else bad('变异「' + mu.name + '」没被抓（门禁假绿）');
});

/* 执行回放自身的变异自证：去掉 periodText 接线后双节必丢，防止回放变成假绿 */
const rpMut = Object.assign({}, base);
rpMut.copyJs = base.copyJs.replace(
  '  const whenText = periodText(duty.kind, duty.period, duty.whenText);',
  "  const whenText = duty.whenText || '';"
);
if (rpMut.copyJs === base.copyJs) bad('执行回放变异锚点没命中');
else {
  const r2 = replayDutyCopy(rpMut.copyJs);
  if (!r2 || /1-2节/.test(r2.p1) || /18点前/.test(r2.clean)) {
    bad('执行回放变异没被抓（假绿）');
  } else ok('执行回放变异被抓：去掉 periodText 后 COURSE/CLEAN 双节均丢失');
}

console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 全部通过（基线 + 执行回放 + ' + MUT.length + ' 组静态变异 + 1 组回放变异）'));
process.exit(failed ? 1 : 0);
