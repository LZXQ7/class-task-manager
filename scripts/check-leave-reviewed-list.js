#!/usr/bin/env node
/**
 * 2026-12-07 方案三：请假审批「已处理回看」门禁
 * ============================================================
 * 锁住三件事：
 *   ① 后端只读 action 的权限/班级隔离/终态口径（M1 与 leavePendingList 同源）；
 *   ② 只读 action 绝不进任何一份 review-demo 写名单（M1 演示班穿透）；
 *   ③ 前端普通成员完全隔离、审批后自动刷新、结果筛选行为正确（M3 陈旧缓存）。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

let bad = 0;
const ok = (m) => console.log('PASS  ' + m);
const fail = (m) => { bad++; console.log('FAIL  ' + m); };
const p = (cond, m) => { if (cond) ok(m); else fail(m); };

function braceBlock(src, idx) {
  const open = src.indexOf('{', idx);
  if (open < 0) return '';
  let d = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') d++;
    else if (src[i] === '}') { d--; if (!d) return src.slice(idx, i + 1); }
  }
  return '';
}
function routeBlock(src, action) {
  const re = new RegExp('(?:^|\\n)\\s{2}' + action + ":\\s*\\{");
  const m = re.exec(src);
  return m ? braceBlock(src, m.index + m[0].length - 1) : '';
}
function methodBody(src, name) {
  const re = new RegExp('(?:^|\\n)\\s{2}' + name + '\\s*\\(\\s*\\)\\s*\\{');
  const m = re.exec(src);
  if (!m) return '';
  const start = src.indexOf('{', m.index + m[0].length - 1);
  let d = 0;
  for (let i = start; i < src.length; i++) {
    if (src[i] === '{') d++;
    else if (src[i] === '}') { d--; if (!d) return src.slice(start + 1, i); }
  }
  return '';
}

console.log('===== check-leave-reviewed-list：审批已处理回看 =====');

const adjust = read('cloudfunctions/adjust/index.js');
const api = read('miniprogram/utils/api.js');
const js = strip(read('miniprogram/pkg-affairs/leave/index.js'));
const wxml = read('miniprogram/pkg-affairs/leave/index.wxml').replace(/<!--[\s\S]*?-->/g, '');
const b = routeBlock(adjust, 'leaveReviewedList');

/* ① 后端 action */
p(!!b, '① adjust 存在 leaveReviewedList 路由');
if (b) {
  p(b.indexOf('needBind: true') >= 0, '① 路由 needBind');
  p(/guard\.isLeaveApprover\(me\)/.test(b), '① 复用 guard.isLeaveApprover（非审批人 40003）');
  p(/guard\.isSuper\(me\)/.test(b), '① 保留超管跨班 / 非超管本班隔离');
  p(b.indexOf("l.status IN ('APPROVED','REJECTED')") >= 0, '① 只取已终态 APPROVED / REJECTED');
  p(b.indexOf("l.source = 'apply'") >= 0, '① 只取本人申请 source=apply（不混班委代登记）');
  p(/ORDER BY l\.approved_at DESC/.test(b) && /LIMIT 50/.test(b), '① 审批时间倒序 + LIMIT 50 控负载');
  p(b.indexOf('LEFT JOIN member ap ON ap.id = l.approved_by') >= 0 && b.indexOf('approvedByName') >= 0,
    '① 附审批人姓名（停用也不丢行）');
  p(b.indexOf('approvedAt:') >= 0, '① 附审批时间');
  p(/auth:\s*\{\s*needBind:\s*true\s*\}/.test(b), '① auth 声明只读 needBind');
}

/* ② Stage 4C：唯一真源 review-demo 写名单不含本只读 action，且 16 个业务函数零副本滞留 */
const fnDirs = fs.readdirSync(path.join(ROOT, 'cloudfunctions'))
  .filter((d) => d !== 'common' && d !== 'ai-proxy' && d !== 'core' && fs.statSync(path.join(ROOT, 'cloudfunctions', d)).isDirectory())
  .sort();
p(!/'leaveReviewedList'/.test(read('cloudfunctions/common/review-demo.js')), '② cloudfunctions/common/review-demo.js 未把只读 action 放进写名单');
fnDirs.forEach((d) => {
  p(!fs.existsSync(path.join(ROOT, 'cloudfunctions', d, 'common', 'review-demo.js')),
    '② ' + d + ' 无滞留 common/review-demo.js 副本（统一走真源）');
});

/* ③ api.js 注册 */
p(/leaveReviewedList:\s*C\('adjust',\s*'leaveReviewedList'\)/.test(api), '③ api.js 注册 leaveReviewedList');

/* ④ 前端接线与权限隔离 */
['subTab', 'pendingCount', 'reviewFilter', 'reviewList', 'reviewShown'].forEach((f) => {
  p(new RegExp(f + ':').test(js), '④ data 含 ' + f);
});
p(/if \(this\.data\.canApprove\) \{[\s\S]{0,120}_loadPending\(\);[\s\S]{0,120}_loadReviewed\(\);/
  .test(js), '④ load() 两个审批列表都由 canApprove 门控（普通成员不发请求）');
p(/api\.leaveReviewedList\(\{\}, \{ toast: false, cache: false \}\)/.test(js), '④ 已处理列表 cache:false 拉新');
p(/if \(!this\.data\.canApprove\) \{ this\.setData\(\{ reviewList: \[\], reviewShown: \[\] \}\); return; \}/.test(js),
  '④ _loadReviewed 自身再挡一道 canApprove（构造调用也不越权）');
const approveStart = js.indexOf('_doApprove(id, agree, rejectReason) {');
p(approveStart >= 0 && /_loadReviewed\(\);/.test(js.slice(approveStart, approveStart + 1200)),
  '④ 审批成功后自动刷新已处理列表');
p(/onSubTab/.test(js) && /onReviewFilter/.test(js) && /_applyReviewFilter/.test(js), '④ 子切换与结果筛选 handler 齐全');
p(/<page-meta page-style="\{\{rejectSheetShow \? 'overflow:hidden' : ''\}\}">/.test(wxml),
  '④ page-meta 仍只由驳回弹层控制（未新增弹层标志）');
p(/data-sub="pending"/.test(wxml) && /data-sub="reviewed"/.test(wxml), '④ 待审批 / 已处理子切换接线');
['ALL', 'APPROVED', 'REJECTED'].forEach((f) => {
  p(new RegExp('data-filter="' + f + '"').test(wxml), '④ 结果筛选 ' + f + ' 接线');
});
p(/bindtap="onPreviewImage"/.test(wxml) && /lv-thumb/.test(wxml), '④ 已处理列表保留假条缩略图预览');
p(/approvedByName/.test(wxml) && /approvedAt/.test(wxml), '④ 已处理卡片显示审批人与审批时间');
p(/最近 50 条/.test(wxml), '④ 告知用户 LIMIT 50 上限');

/* ⑤ 行为回放：真跑 _applyReviewFilter 方法体 */
const body = methodBody(js, '_applyReviewFilter');
p(!!body, '⑤ 能取到 _applyReviewFilter 方法体');
if (body) {
  const ctx = {
    data: {
      reviewFilter: 'APPROVED',
      reviewList: [
        { leaveId: 1, status: 'APPROVED' },
        { leaveId: 2, status: 'REJECTED' },
        { leaveId: 3, status: 'APPROVED' }
      ]
    },
    setData(patch) { Object.assign(this.data, patch); }
  };
  // 2027-01-01 方案2：已处理时间快筛接入 leave-view-stats 单一真源，回放注入真源（M2 禁造桩）
  const leaveViewReal = require(path.join(ROOT, 'miniprogram/pkg-affairs/utils/leave-view-stats.js'));
  const ymdReal = (d) => d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  new Function('leaveView', 'ymd', body).call(ctx, leaveViewReal, ymdReal);
  p(ctx.data.reviewShown.length === 2 && ctx.data.reviewShown.every((x) => x.status === 'APPROVED'),
    '⑤ 已通过筛选回放 = 2 条（实际 ' + ctx.data.reviewShown.length + '）');
  const ctxAll = {
    data: { reviewFilter: 'ALL', reviewList: ctx.data.reviewList },
    setData(patch) { Object.assign(this.data, patch); }
  };
  new Function('leaveView', 'ymd', body).call(ctxAll, leaveViewReal, ymdReal);
  p(ctxAll.data.reviewShown.length === 3, '⑤ 全部筛选回放 = 3 条');
}

/* ⑥ 变异自证：破坏后本门禁必须会红 */
function mutate(src, from, to) {
  if (src.indexOf(from) < 0) return src;
  return src.replace(from, to);
}
const mutGuard = mutate(adjust, 'if (!guard.isLeaveApprover(me)) throw new BizError(40003, \'仅班长、副班长或超管可查看审批记录\');', 'void 0;');
if (mutGuard === adjust) fail('⑥ 变异锚点未命中：isLeaveApprover');
else p(!/guard\.isLeaveApprover\(me\)/.test(routeBlock(mutGuard, 'leaveReviewedList')),
  '⑥ 变异自证：去掉审批人守卫 → 本门禁会红');
const mutStatus = mutate(adjust, "l.status IN ('APPROVED','REJECTED')", "l.status = 'APPROVED'");
if (mutStatus === adjust) fail('⑥ 变异锚点未命中：status 终态');
else p(!/l\.status IN \('APPROVED','REJECTED'\)/.test(routeBlock(mutStatus, 'leaveReviewedList')),
  '⑥ 变异自证：终态集合收窄为已通过 → 本门禁会红');
const mutCache = mutate(js, 'api.leaveReviewedList({}, { toast: false, cache: false })', 'api.leaveReviewedList({}, { toast: false })');
if (mutCache === js) fail('⑥ 变异锚点未命中：cache:false');
else p(!/api\.leaveReviewedList\(\{\}, \{ toast: false, cache: false \}\)/.test(mutCache),
  '⑥ 变异自证：去掉 cache:false → 本门禁会红');
if (body) {
  const mutBody = body.replace('f === \'ALL\' ? list : list.filter((x) => x.status === f)', 'list');
  if (mutBody === body) fail('⑥ 变异锚点未命中：筛选表达式');
  else {
    const ctx = {
      data: { reviewFilter: 'APPROVED', reviewList: [{ leaveId: 1, status: 'APPROVED' }, { leaveId: 2, status: 'REJECTED' }] },
      setData(patch) { Object.assign(this.data, patch); }
    };
    const lv = require(path.join(ROOT, 'miniprogram/pkg-affairs/utils/leave-view-stats.js'));
    const ymd = (d) => d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    new Function('leaveView', 'ymd', mutBody).call(ctx, lv, ymd);
    p(ctx.data.reviewShown.length === 2, '⑥ 变异自证：筛选恒为全部 → 行为回放判定会红');
  }
}

console.log(bad === 0 ? '✅ check-leave-reviewed-list 全部通过' : '❌ check-leave-reviewed-list 失败 ' + bad + ' 项');
process.exit(bad === 0 ? 0 : 1);
