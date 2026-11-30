#!/usr/bin/env node
/**
 * 门禁：请假待审批通知「某某已审批」（2026-11-29）
 * ================================================================
 * 用户口径：
 *   ① 请假待审批通知底部的「已收到」改为只读「某某已审批」，仅审批人（超管/班长/副班长）可见；
 *   ② 数据源 = leave_request.approved_by + member.name，status=APPROVED 才显示，驳回不显示；
 *   ③ 请假类通知 need_ack=0，不配「确认收到」按钮；普通成员不下发审批人姓名。
 *
 * 做法：adjust.leaveApply 在 link_name 写 `leave:<leaveId>`；media.msgList 批量 join
 * 审批人姓名并按 guard.isLeaveApprover 门控；前端视图模型解析标记、通知页按 canApprove 渲染。
 *
 * 用法：node scripts/check-leave-approved-display.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = t => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const stripHtml = t => t.replace(/<!--[\s\S]*?-->/g, '');

const SRC = {
  adjust: read('cloudfunctions/adjust/index.js'),
  media: read('cloudfunctions/media/index.js'),
  vm: read('miniprogram/utils/notice.js'),
  page: read('miniprogram/pages/notice/index.js'),
  wxml: read('miniprogram/pages/notice/index.wxml')
};

function buildProbes(S) {
  const adjust = stripJs(S.adjust);
  const media = stripJs(S.media);
  const vm = stripJs(S.vm);
  const page = stripJs(S.page);
  const wxml = stripHtml(S.wxml);
  const p = {};

  // ① 后端写标记：INSERT 带 link_name（不带 need_ack，保持默认 0），三处请假通知都挂标记
  p.adjustMarker =
    /INSERT INTO notice_msg \(class_id, publisher_id, title, content, scope, week, link_name\)/.test(adjust) &&
    !/INSERT INTO notice_msg \([^)]*need_ack/.test(adjust) &&
    (adjust.match(/linkName:\s*'leave:' \+ leaveId/g) || []).length >= 3;

  // ② 后端门控：审批人才能拿姓名；join approved_by → member.name；仅 APPROVED；一次 IN 批量查询
  p.mediaGate =
    /guard\.isLeaveApprover\(ctx\.member\)/.test(media) &&
    /leave_request lr JOIN member mm ON mm\.id = lr\.approved_by/.test(media) &&
    /lr\.status = 'APPROVED'/.test(media) &&
    /approvedNames\.get\(/.test(media) &&
    /leaveIds\.add\(/.test(media);

  // ③ 视图模型解析标记（含未部署后端时的兜底），下发两个字段
  p.vmFields =
    /\^leave:\(\\d\+\)\$/.test(vm) &&
    /isLeaveNotice:\s*!!leaveId/.test(vm) &&
    /approvedByName:\s*String\(x\.approvedByName \|\| ''\)/.test(vm);

  // ④ 通知页按 auth 下发的 canApprove 渲染（与 leave/classinfo 同源，不本地比对 position）
  p.pageGate =
    /canApprove:\s*false/.test(page) &&
    /app\.canApprove\(\)/.test(page) &&
    /canApprove,\s*demo:\s*isDemo/.test(page);

  // ⑤ 模板：审批人看到「已审批」（2026-11-30 只在卡片底部一处，右上角已移除避免重复）；
  //    普通成员不渲染；确认收到按钮对请假类恒不显示
  p.wxmlLabel =
    /item\.approvedByName \? \(item\.approvedByName \+ '已审批'\)/.test(wxml) &&
    /item\.isLeaveNotice && canApprove/.test(wxml) &&
    /nt-acknum \{\{item\.approvedByName \? 'approved' : ''\}\}/.test(wxml) &&
    /* 右上角不得再渲染请假已审批（否则与底部重复）——只留普通通知的已收到/待收到 */
    !/class="nt-acktag on"[\s\S]{0,40}item\.approvedByName/.test(wxml) &&
    /!item\.isPublisher && !item\.isLeaveNotice && item\.canAck !== false/.test(wxml);

  return p;
}

const PROBES = buildProbes(SRC);
let failed = 0;
const ok = m => console.log('  ✓ ' + m);
const bad = m => { failed++; console.log('  ✗ ' + m); };
const check = (c, m) => (c ? ok(m) : bad(m));

console.log('── ① 契约（标记 / 门控 / 渲染 / 不确认收到）');
Object.keys(PROBES).forEach(k => check(PROBES[k], '契约 ' + k));

console.log('── ② 变异自证（改坏一处必须翻红）');
function mutate(src, from, to) {
  if (src.indexOf(from) < 0) return null;
  return src.split(from).join(to);
}
const mutants = [
  {
    name: '请假通知不再写 leave 标记', expect: 'adjustMarker', key: 'adjust',
    build: () => mutate(SRC.adjust, "linkName: 'leave:' + leaveId", "linkName: ''")
  },
  {
    name: '审批人姓名不再按审批权门控（全员可见）', expect: 'mediaGate', key: 'media',
    build: () => mutate(SRC.media, 'guard.isLeaveApprover(ctx.member)', 'true')
  },
  {
    name: '审批人姓名不再从 approved_by 取', expect: 'mediaGate', key: 'media',
    build: () => mutate(SRC.media, 'JOIN member mm ON mm.id = lr.approved_by', 'JOIN member mm ON mm.id = lr.member_id')
  },
  {
    name: '视图模型不再识别请假通知', expect: 'vmFields', key: 'vm',
    build: () => mutate(SRC.vm, 'isLeaveNotice: !!leaveId', 'isLeaveNotice: false')
  },
  {
    name: '通知页不再按 canApprove 渲染', expect: 'pageGate', key: 'page',
    build: () => mutate(SRC.page, 'const canApprove = !!(app && app.canApprove && app.canApprove());', 'const canApprove = false;')
  },
  {
    name: '模板恢复「确认收到」按钮给请假通知', expect: 'wxmlLabel', key: 'wxml',
    build: () => mutate(SRC.wxml, '!item.isPublisher && !item.isLeaveNotice && item.canAck !== false', '!item.isPublisher && item.canAck !== false')
  },
  {
    name: '模板不再显示「已审批」标签', expect: 'wxmlLabel', key: 'wxml',
    build: () => mutate(SRC.wxml, "item.approvedByName + '已审批'", "item.approvedByName + '已收到'")
  },
  {
    name: '右上角又渲染一份已审批（与底部重复）', expect: 'wxmlLabel', key: 'wxml',
    build: () => mutate(SRC.wxml,
      '<view class="nt-head-right">',
      '<view class="nt-head-right"><view class="nt-acktag on">{{item.approvedByName}}已审批</view>')
  }
];

mutants.forEach(mt => {
  const badSrc = mt.build();
  if (badSrc === null) { bad('变异锚点没命中源码：' + mt.name); return; }
  const next = Object.assign({}, SRC);
  next[mt.key] = badSrc;
  const r = buildProbes(next);
  check(r[mt.expect] === false, '变异被抓：' + mt.name);
});

console.log(failed === 0
  ? '\nOK · 请假待审批「某某已审批」（仅审批人 / 不确认收到）门禁通过'
  : '\nFAIL · 请假审批显示门禁 ' + failed + ' 项未通过');
process.exit(failed === 0 ? 0 : 1);
