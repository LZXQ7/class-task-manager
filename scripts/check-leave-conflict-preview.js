#!/usr/bin/env node
/**
 * 门禁：请假「已发布排班冲突预警 + 驳回理由」（2026-12-01 方案3）
 * ============================================================
 * 守四件用户可感知、且静默坏了查不出来的事：
 *   ① 草稿隔离：duty/speech 必须 JOIN schedule_publish / speech_publish 的
 *      status='PUBLISHED'，未发布周与 SWAPPED_OUT 行绝不进结果（用假 pool 真跑 helper）；
 *   ② 单一实现：提单预览与审批摘要共用 queryPublishedConflicts / conflictSummaryOf，
 *      审批侧按 class_id 分组批量查，不做 N+1；
 *   ③ 驳回理由：去换行/压空白/限 30 字，只拼进「请假未通过」通知正文，
 *      不新增数据库列；CAS 闸门与班级隔离保持原样；
 *   ④ 前端串号防护：改日期后重拉，seq 不同丢弃在途旧响应；冲突只提示不阻断提交；
 *      驳回走站内 bottom-sheet 并带 page-meta 滚动锁。
 *
 * 变异自证：删掉 JOIN / 删掉 seq 守卫 / 删掉理由清洗 ⇒ 对应判据必翻红。
 * 用法：node scripts/check-leave-conflict-preview.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const ADJUST = read('cloudfunctions/adjust/index.js');
const LEAVE = read('miniprogram/pkg-affairs/leave/index.js');
const WXML = read('miniprogram/pkg-affairs/leave/index.wxml');
const JSONF = read('miniprogram/pkg-affairs/leave/index.json');
const API = read('miniprogram/utils/api.js');

let fail = 0;
function check(cond, msg, extra) {
  const good = !!cond;
  if (!good) fail++;
  console.log((good ? 'PASS  ' : 'FAIL  ') + msg + (extra ? '   -> ' + extra : ''));
}

/* ---------- ① 真跑 helper：草稿 / 换出必须被挡 ---------- */
function helpers(src) {
  const a = src.indexOf('const CONFLICT_MAX_ITEMS');
  const b = src.indexOf('const routes = {', a);
  return a >= 0 && b > a ? src.slice(a, b) : '';
}

const DUTY_ROWS = [
  { member_id: 42, class_date: '2026-12-03', period: 3, session_kind: 'PE', course_name: '物理', week: 5, status: 'PENDING' },
  { member_id: 42, class_date: '2026-12-04', period: 1, session_kind: 'PE', course_name: '', week: 6, status: 'PENDING' },   // 未发布周
  { member_id: 42, class_date: '2026-12-05', period: 2, session_kind: 'PE', course_name: '', week: 5, status: 'SWAPPED_OUT' } // 已换出
];
const SPEECH_ROWS = [
  { member_id: 42, class_date: '2026-12-05', slot: 'AM', week: 5, status: 'PENDING' },
  { member_id: 42, class_date: '2026-12-06', slot: 'PM', week: 6, status: 'PENDING' }  // 未发布周
];

function makePool() {
  return {
    query(sql) {
      if (/FROM duty d/.test(sql)) {
        const gated = /JOIN schedule_publish p/.test(sql) && /p\.status = 'PUBLISHED'/.test(sql)
          && /d\.status <> 'SWAPPED_OUT'/.test(sql) && /d\.status IN \('PENDING','ONGOING'\)/.test(sql);
        return Promise.resolve([DUTY_ROWS.filter(r => !gated || (r.week === 5 && r.status === 'PENDING'))]);
      }
      if (/FROM speech sp/.test(sql)) {
        const gated = /JOIN speech_publish p/.test(sql) && /p\.status = 'PUBLISHED'/.test(sql)
          && /sp\.status <> 'SWAPPED_OUT'/.test(sql);
        return Promise.resolve([SPEECH_ROWS.filter(r => !gated || (r.week === 5 && r.status === 'PENDING'))]);
      }
      return Promise.resolve([[]]);
    }
  };
}

function runHelpers(src) {
  const code = helpers(src) + '\n;module.exports.__x = { queryPublishedConflicts, conflictSummaryOf };';
  const box = {
    module: { exports: {} }, Promise, Number, String, Array, Map, console: { log() {} },
    week: { dateStr: v => String(v || '').slice(0, 10) }
  };
  box.exports = box.module.exports;
  vm.runInNewContext(code, box, { filename: 'adjust/helpers.js' });
  return box.module.exports.__x;
}

(async () => {
  console.log('=== ① 后端 helper 真跑：草稿 / 换出被已发布门禁挡住 ===');
  const H = runHelpers(ADJUST);
  const tuple = { memberId: 42, startDate: '2026-12-01', endDate: '2026-12-07' };
  const map = await H.queryPublishedConflicts(makePool(), 7, [tuple]);
  const s = H.conflictSummaryOf(map, tuple);
  check(s.count === 2, '只数已发布且有效项（1 值日 + 1 演讲）', 'count=' + s.count);
  check(s.dutyCount === 1 && s.speechCount === 1, '值日/演讲分项计数正确');
  check(/12-03 值日（第3节 物理）/.test(s.summary), '已发布值日摘要正确');
  check(/12-05 课前演讲（上午第1节前）/.test(s.summary), '已发布演讲摘要正确');
  check(!/12-04/.test(s.summary) && !/12-06/.test(s.summary), '未发布草稿日期不泄露');
  check(!/12-05 值日/.test(s.summary), 'SWAPPED_OUT 的值日不进结果');

  console.log('\n=== ② 单一实现 / 批量查 / 接口与权限 ===');
  check(/const map = await queryPublishedConflicts\(pool, guard\.classIdOf\(ctx\), \[tuple\]\)/.test(ADJUST),
    '提单预览只查本人（classIdOf + me.id，无 payload memberId）');
  check(/leaveScheduleConflicts:\s*\{[\s\S]*?auth: \{ needBind: true \}/.test(ADJUST),
    '新只读 action 需要绑定身份');
  check(/conflicts: conflictSummaryOf\(conflictMaps\[Number\(r\.class_id\)\]/ .test(ADJUST),
    '审批卡片回带申请人冲突摘要');
  check(/for \(const cid of Object\.keys\(byClass\)\)/.test(ADJUST),
    '审批侧按班级分组批量查（非 N+1）');
  check(/leaveScheduleConflicts:\s*C\('adjust', 'leaveScheduleConflicts'\)/.test(API),
    '前端 api.js 已封装新只读接口');

  console.log('\n=== ③ 驳回理由：清洗 + 零表结构迁移 + 幂等不变 ===');
  check(/const rejectReason = String\(payload\.rejectReason == null \? '' : payload\.rejectReason\)/.test(ADJUST),
    '后端读取可选 rejectReason');
  check(/replace\(\/\[\\r\\n\\t\]\+\/g, ' '\)\.replace\(\/\\s\+\/g, ' '\)\.trim\(\)\.slice\(0, 30\)/.test(ADJUST),
    '去换行/压空白/限 30 字');
  check(/未通过审批。' \+ rejectTail/.test(ADJUST), '理由拼入「请假未通过」通知正文');
  check(!/ALTER TABLE|reject_reason/.test(ADJUST), '不新增数据库列（零表结构迁移）');
  check(/UPDATE leave_request SET status = 'REJECTED'[^;]*AND status = 'PENDING'/.test(ADJUST),
    '驳回 CAS 闸门保持原样（幂等门禁另守）');
  check(/if \(!guard\.isSuper\(me\) && Number\(leave\.class_id\) !== guard\.classIdOf\(ctx\)\)/.test(ADJUST),
    '跨班越权校验保持原样');

  console.log('\n=== ④ 前端：串号防护 / 软提示 / 站内弹层 ===');
  check(/this\.setData\(\{ \[key\]: e\.detail\.value \}, \(\) => this\._loadConflicts\(\)\)/.test(LEAVE),
    '改日期后重拉冲突');
  check(/if \(seq !== this\._conflictSeq\) return;/.test(LEAVE), '在途旧响应按序号丢弃（串号防护）');
  check(/api\.leaveScheduleConflicts\(\{ startDate, endDate \}, \{ toast: false, cache: false \}\)/.test(LEAVE),
    '冲突预览失败静默、绕过缓存');
  const submitBody = (LEAVE.match(/onSubmitApply\(\)\s*\{[\s\S]*?\n  \},/) || [''])[0];
  check(!!submitBody && !/conflictInfo/.test(submitBody), '冲突只提示不阻断提交（提交校验不读 conflictInfo）');
  check(/<page-meta page-style="\{\{rejectSheetShow \? 'overflow:hidden' : ''\}\}"><\/page-meta>/.test(WXML),
    'leave 页补唯一 page-meta 滚动锁');
  check(/"bottom-sheet"\s*:\s*"\.\.\/\.\.\/components\/bottom-sheet\/index"/.test(JSONF),
    '站内驳回弹层组件已注册');
  check(/bindtap="onRejectConfirm"/.test(WXML) && /onRejectConfirm\(\)/.test(LEAVE),
    '驳回确认走站内弹层，不再用原生 showModal');
  check(/data-text="\{\{item\}\}"/.test(WXML) && /rejectOpts: REJECT_QUICK/.test(LEAVE),
    '快捷理由芯片已接线');
  check(/onRejectConfirm[\s\S]{0,400}rejectReason/.test(LEAVE), '确认驳回时带上理由');

  console.log('\n=== ⑤ 变异自证 ===');
  const mutJoin = ADJUST.replace("JOIN schedule_publish p ON p.class_id = d.class_id AND p.week = d.week AND p.status = 'PUBLISHED'", '');
  check(mutJoin !== ADJUST, '变异锚点命中（后端 PUBLISHED JOIN）');
  const mutH = runHelpers(mutJoin);
  const mutMap = await mutH.queryPublishedConflicts(makePool(), 7, [tuple]);
  const mutS = mutH.conflictSummaryOf(mutMap, tuple);
  check(mutS.count === 4, '变异被抓：去掉 JOIN 后草稿/换出全泄', 'count=' + mutS.count);

  const MUT_SEQ = 'if (seq !== this._conflictSeq) return;';
  const mutSeq = LEAVE.split(MUT_SEQ).join('');
  check(mutSeq !== LEAVE && mutSeq.indexOf(MUT_SEQ) < 0,
    '变异被抓：去掉全部序号守卫则旧响应可覆盖新日期');

  const mutReason = ADJUST.replace(".replace(/[\\r\\n\\t]+/g, ' ').replace(/\\s+/g, ' ').trim()", '');
  check(mutReason !== ADJUST, '变异锚点命中（理由清洗）');
  check(!/\.replace\(\/\[\\r\\n\\t\]\+\/g/.test(mutReason), '变异被抓：理由不再去换行/压空白');

  console.log('\n' + (fail ? '✗ ' + fail + ' 项未通过' : '✓ 请假冲突预警与驳回理由门禁全部通过'));
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.log('FAIL  门禁自身异常: ' + (e && e.stack || e));
  process.exit(1);
});
