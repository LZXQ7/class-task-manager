#!/usr/bin/env node
/**
 * 门禁：请假三条链路（2026-12-02 用户实测三连）
 *   ① 申请人在通知里不看到自己发的「请假待审批」（发布者可见口径收口）
 *   ② 我的申请可左滑删除（本人删自己，真删假条图 ⇒ 二次确认）
 *   ③ 首页值日 Hero 深色模式文字用主题令牌，不写死浅色值
 *   ④ 连带：后台单独授予审批权者必须进待审批通知收件人 SQL
 *
 * 全链路判据 + 变异自证（改坏任一处必须抓红）。
 * 用法：node scripts/check-leave-apply-visibility.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const strip = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '');

const base = {
  media: read('cloudfunctions/media/index.js'),
  adjust: read('cloudfunctions/adjust/index.js'),
  api: read('miniprogram/utils/api.js'),
  leaveJs: read('miniprogram/pages/leave/index.js'),
  leaveWxml: read('miniprogram/pages/leave/index.wxml'),
  homeJs: read('miniprogram/pages/home/index.js'),
  demo: fs.readdirSync(path.join(ROOT, 'cloudfunctions'))
    .map((d) => path.join(ROOT, 'cloudfunctions', d, 'common', 'review-demo.js'))
    .filter((f) => fs.existsSync(f))
    .concat([path.join(ROOT, 'cloudfunctions', 'common', 'review-demo.js')])
    .map((f) => ({ name: path.relative(ROOT, f), text: fs.readFileSync(f, 'utf8') }))
};

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };

/** 返回所有不通过项；变异后调用可判断是否被抓红 */
function judge(s) {
  const out = [];
  const p = (cond, msg) => { if (!cond) out.push(msg); };
  const m = strip(s.media);
  const a = strip(s.adjust);

  /* ① 通知：申请人（发布者）不可见自己发的待审批通知 */
  p(/n\.title <> '请假待审批'\s*OR\s*n\.publisher_id <> \?/.test(m),
    'msgList 缺「请假待审批发布者不可见」约束');
  p(/me\.id,\s*\/\/.*?请假待审批/.test(s.media),
    'msgList 参数表缺该约束对应的 me.id（占位符错位）');

  /* ④ 审批人 SQL 必须与 guard.hasApprovePerm 同口径 */
  const la = /\n  leaveApply:\s*\{([\s\S]*?)\n  \},/.exec(a);
  p(!!la && /approve_perm = 1/.test(la[1]),
    'leaveApply 审批人 SQL 缺 approve_perm=1（单独授权者收不到待审批通知）');

  /* ② 本人删除 action */
  const myDel = /\n  leaveMyDelete:\s*\{([\s\S]*?)\n  \},/.exec(a);
  p(!!myDel, 'adjust 缺 leaveMyDelete action');
  if (myDel) {
    const b = myDel[1];
    p(/auth:\s*\{\s*needBind:\s*true\s*\}/.test(b), 'leaveMyDelete 缺 needBind');
    p(/SELECT id, member_id, status, leave_image FROM leave_request WHERE id = \? AND class_id = \? AND member_id = \?/.test(b),
      'leaveMyDelete SELECT 缺本人 + 班级隔离');
    p(/DELETE FROM leave_request WHERE id = \? AND class_id = \? AND member_id = \?/.test(b),
      'leaveMyDelete DELETE 缺本人 + 班级隔离');
    p(/row\.status === 'APPROVED'/.test(b), 'leaveMyDelete 未拒 APPROVED（会断值日证据链）');
    p(/cloud\.deleteFile/.test(b), 'leaveMyDelete 未删假条图');
  }
  p(/leaveMyDelete: C\('adjust', 'leaveMyDelete'\)/.test(s.api), 'api.js 未注册 leaveMyDelete');
  p(/bindtouchstart="onSwipeStart"/.test(s.leaveWxml)
    && /bindtouchmove="onSwipeMove"/.test(s.leaveWxml)
    && /bindtouchend="onSwipeEnd"/.test(s.leaveWxml), '我的申请列表未绑左滑手势');
  p(/class="lv-del-zone/.test(s.leaveWxml), '我的申请缺左滑删除区');
  p(/bindtap="onSwipeDelete"/.test(s.leaveWxml), '删除区未绑 onSwipeDelete');
  p(/util\.confirmStrict\([^)]*删除这条请假申请/.test(s.leaveJs), '删除缺二次确认（真删假条图）');
  p(/api\.leaveMyDelete\(\{ leaveId: id \}/.test(s.leaveJs), '前端未调 api.leaveMyDelete');

  /* ③ 深色 Hero 不用写死色 */
  p(!/titleColor: '#1D2129'/.test(s.homeJs) && !/subColor: '#4E5969'/.test(s.homeJs),
    'home HERO 仍写死深色文字（深色模式看不清）');
  p(/titleColor: 'var\(--text-1/.test(s.homeJs) && /subColor: 'var\(--text-2/.test(s.homeJs),
    'home HERO 未用主题令牌');

  /* 演示班写闸：新 action 必须进名单，否则静默穿透 */
  p(s.demo.length === 17, 'review-demo.js 副本数不是 17（当前 ' + s.demo.length + '）');
  const missed = s.demo.filter((f) => f.text.indexOf("'leaveMyDelete'") < 0);
  p(missed.length === 0, '演示班写名单缺 leaveMyDelete：' + missed.map((f) => f.name).join(', '));
  return out;
}

console.log('── ① 全链路接线');
const before = judge(base);
before.forEach(bad);
if (!before.length) ok('全链路 ' + [
  '通知可见性', '审批人收件 SQL', '本人删除 action', '前端左滑 + 二次确认', '深色令牌', '17 份写名单'
].length + ' 组判据全过');

console.log('\n── ② 变异自证（改坏必翻红）');
/** 每个变异必须：① 真的改到源码；② judge 翻红 */
const M = [
  {
    name: 'M1 去掉「待审批发布者不可见」约束',
    key: 'media', from: "n.title <> '请假待审批' OR n.publisher_id <> ?", to: '1 = 1'
  },
  {
    name: 'M2 审批人 SQL 去掉 approve_perm=1',
    key: 'adjust', from: "position IN ('班长兼团支书','副班长') OR approve_perm = 1",
    to: "position IN ('班长兼团支书','副班长')"
  },
  {
    name: 'M3 本人删除 SELECT 去掉 member_id 隔离',
    key: 'adjust',
    from: 'WHERE id = ? AND class_id = ? AND member_id = ?',
    to: 'WHERE id = ? AND class_id = ?'
  },
  {
    name: 'M4 home HERO 改回写死深灰字',
    key: 'homeJs',
    from: "titleColor: 'var(--text-1, #1D2129)'", to: "titleColor: '#1D2129'"
  },
  {
    name: 'M5 去掉删除二次确认',
    key: 'leaveJs',
    from: "util.confirmStrict('删除这条请假申请？假条照片会一并删除，不可恢复。', '删除申请')",
    to: "Promise.resolve({ act: 'confirm' })"
  },
  {
    name: 'M6 演示班写名单去掉 leaveMyDelete',
    key: 'demoAll', from: ", 'leaveMyDelete'", to: ''
  }
];

let caught = 0;
for (const c of M) {
  const mutated = Object.assign({}, base);
  if (c.key === 'demoAll') {
    mutated.demo = base.demo.map((f) => ({
      name: f.name, text: f.text.replace(c.from, c.to)
    }));
    if (mutated.demo.every((f, i) => f.text === base.demo[i].text)) {
      bad('变异「' + c.name + '」没改到源码（锚点失效）'); continue;
    }
  } else {
    const hit = base[c.key].indexOf(c.from) >= 0;
    if (!hit) { bad('变异「' + c.name + '」没改到源码（锚点失效）'); continue; }
    mutated[c.key] = base[c.key].replace(c.from, c.to);
  }
  const n = judge(mutated).length;
  if (n > 0) { ok('变异「' + c.name + '」被抓到（' + n + ' 条翻红）'); caught++; }
  else bad('变异「' + c.name + '」没被抓到（判据失效）');
}

console.log('\n' + (failed === 0
  ? '[PASS] 请假三项改动全链路体检通过（' + caught + '/' + M.length + ' 变异全抓）'
  : '[FAIL] ' + failed + ' 项未通过'));
process.exit(failed ? 1 : 0);
