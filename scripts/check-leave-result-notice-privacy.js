#!/usr/bin/env node
/**
 * 门禁：请假审批结果通知「仅当事人可见」（2026-12-02 用户反馈）
 * ================================================================
 * 用户原话：示例成员13申请、示例成员11驳回，「你的请假申请未通过审批」却出现在我的号（超管）通知里。
 * 生产库证据：notice_msg #110 发布者=示例成员11(23)、target=[示例成员13(25)]，超管(13)非 target 却可见。
 *
 * 根因：media.msgList 的可见性分支②有超管短路 `(? = 1)`（给管理者 oversight 用），
 *       审批结果通知虽已 PICK 给申请人，却没有像「日程提醒」「请假待审批」那样按 target 收窄。
 *
 * 判据：
 *   ① 写入端 adjust.leaveApprove 通过/驳回都只写 memberIds:[memberId]（申请人）
 *   ② 展示端 media.msgList 对「请假已通过/请假未通过」按 notice_msg_target 收窄
 *   ③ 操作端 media.noticeTouchable（msgRead/msgDelete）同样收窄，防直接调 API 绕过
 *   ④ 回放 #110：超管看不到别人的驳回结果；申请人本人可见；发布者不可见
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(p, 'utf8');
const stripJs = t => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const SRC = {
  adjust: read(path.join(ROOT, 'cloudfunctions/adjust/index.js')),
  media: read(path.join(ROOT, 'cloudfunctions/media/index.js'))
};

/** 从 marker 起截取到文件末尾（本门禁只关心该 action / 函数体内的 SQL） */
const tail = (s, marker) => {
  const i = s.indexOf(marker);
  return i < 0 ? '' : s.slice(i);
};

function buildProbes(S) {
  const adjust = stripJs(S.adjust);
  const media = stripJs(S.media);
  const list = tail(media, '  msgList: {');
  const touch = tail(media, 'async function noticeTouchable');
  const p = {};
  p.writeToApplicant = (adjust.match(/memberIds:\s*\[memberId\]/g) || []).length >= 2;
  p.listGuard = /n\.title NOT IN \('请假已通过','请假未通过'\)/.test(list) &&
    /notice_msg_target t3/.test(list) && /t3\.member_id = \?/.test(list);
  p.touchGuard = /n\.title NOT IN \('请假已通过','请假未通过'\)/.test(touch) &&
    /notice_msg_target tp/.test(touch) && /tp\.member_id = \?/.test(touch);
  return p;
}

/** 回放可见性：按 msgList 分支②原口径 + 可选隐私收窄，判定 viewer 能否看到该通知 */
function visible(title, viewer, publisher, targets, isSuper, guarded) {
  const inTarget = targets.indexOf(viewer) >= 0;
  let ok = !!isSuper || publisher === viewer || inTarget;
  if (guarded && (title === '请假已通过' || title === '请假未通过')) ok = inTarget;
  return ok;
}

const PROBES = buildProbes(SRC);
let failed = 0;
const ok = m => console.log('  ✓ ' + m);
const bad = m => { failed++; console.log('  ✗ ' + m); };
const check = (c, m) => (c ? ok(m) : bad(m));

console.log('── ① 源码契约');
Object.keys(PROBES).forEach(k => check(PROBES[k], '契约 ' + k));

console.log('── ② 回放生产库 #110（超管13 / 发布者23 / target=[25] / 请假未通过）');
const C = { title: '请假未通过', publisher: 23, targets: [25] };
check(visible(C.title, 13, C.publisher, C.targets, true, PROBES.listGuard) === false,
  '超管(13)不再看到发给申请人(25)的驳回结果');
check(visible(C.title, 25, C.publisher, C.targets, true, PROBES.listGuard) === true,
  '申请人(25)本人仍可见自己的驳回结果');
check(visible(C.title, 23, C.publisher, C.targets, false, PROBES.listGuard) === false,
  '审批人(23)作为发布者不再看到该结果（仅当事人）');
check(visible('请假已通过', 13, 13, [25], true, PROBES.listGuard) === false,
  '通过结果同样受收窄（超管审批别人时自己不收到）');
check(visible('班级通知', 13, 23, [25], true, PROBES.listGuard) === true,
  '普通通知不受影响，超管 oversight 仍在');

console.log('── ③ 变异自证');
/** 只在指定函数切片内做变异：两处约束文本相同，全局 replace 会命中错的那处 */
function mutateScoped(src, marker, re, replacement) {
  const i = src.indexOf(marker);
  if (i < 0) return null;
  const seg = src.slice(i);
  const next = seg.replace(re, replacement || '');
  return next === seg ? null : src.slice(0, i) + next;
}
const GUARD_RE = /\s*AND \(n\.title NOT IN \('请假已通过','请假未通过'\)[\s\S]{0,260}?member_id = \?\)\)/;
const mutants = [
  {
    name: 'msgList 去掉审批结果隐私收窄', expect: 'listGuard', key: 'media',
    build: s => mutateScoped(s, '  msgList: {', GUARD_RE)
  },
  {
    name: 'msgList 只收窄通过、漏掉未通过', expect: 'listGuard', key: 'media',
    build: s => mutateScoped(s, '  msgList: {', /'请假已通过','请假未通过'/, "'请假已通过','其它'")
  },
  {
    name: 'noticeTouchable 去掉审批结果隐私收窄', expect: 'touchGuard', key: 'media',
    build: s => mutateScoped(s, 'async function noticeTouchable', GUARD_RE)
  },
  {
    name: '审批结果改发给审批人本人', expect: 'writeToApplicant', key: 'adjust',
    build: s => {
      const i = s.indexOf("title: '请假未通过'");
      if (i < 0) return null;
      const seg = s.slice(i, i + 400).replace('memberIds: [memberId]', 'memberIds: [me.id]');
      return s.slice(0, i) + seg + s.slice(i + 400);
    }
  }
];
mutants.forEach(mt => {
  const badSrc = mt.build(SRC[mt.key]);
  if (badSrc === null) { bad('变异锚点没命中源码：' + mt.name); return; }
  const next = Object.assign({}, SRC);
  next[mt.key] = badSrc;
  const r = buildProbes(next);
  check(r[mt.expect] === false, '变异被抓：' + mt.name);
});

console.log(failed === 0
  ? '\nOK · 请假审批结果通知仅当事人可见门禁通过'
  : '\nFAIL · 请假审批结果通知隐私门禁 ' + failed + ' 项未通过');
process.exit(failed === 0 ? 0 : 1);
