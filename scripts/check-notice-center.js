#!/usr/bin/env node
/**
 * 通知中心升级门禁（2026-11-29 方案2：未读点开才消 / 分类筛选 / 一键已读）
 * ============================================================
 * 真跑生产 utils/notice.js 的 kindOf / toItems / unackedCount，再静态核对通知页接线：
 *   ① 四类 tab + 全部：分类只能从 title/content/linkUrl 派生（notice_msg 无 kind 列）；
 *   ② 进页面不推进 seen 游标，点开普通通知写 api.msgRead（notice_msg_read，幂等）；
 *   ③ 动作通知 resync: 绝不写 notice_msg_read —— 那张表同时是 schedule.resyncAfterShift
 *      的一次性 claim，批量已读误写会让重排按钮永久失效（来源二/三阶注意项①）；
 *   ④ 角标与筛选 tab 未读数同源（都走 unackedCount 口径：排除自己发的 / forMe=false / acked）。
 * 每组判据带变异自证；任一失败 exit 1。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const NOTICE_UTIL = path.join(ROOT, 'miniprogram', 'utils', 'notice.js');
const PAGE_JS = path.join(ROOT, 'miniprogram', 'pages', 'notice', 'index.js');
const PAGE_WXML = path.join(ROOT, 'miniprogram', 'pages', 'notice', 'index.wxml');

let pass = 0, fail = 0;
const failed = [];
function check(name, cond, extra) {
  if (cond) { pass += 1; console.log('  [OK] ' + name); }
  else { fail += 1; failed.push(name); console.log('  [NG] ' + name + (extra === undefined ? '' : '  => ' + extra)); }
}

/* ---------- ① 真跑 utils/notice.js ---------- */
const store = {};
global.wx = {
  getStorageSync: (k) => (k in store ? store[k] : ''),
  setStorageSync: (k, v) => { store[k] = v; }
};
const notice = require(NOTICE_UTIL);

const raw = [
  { id: 1, title: '课表已调整', content: '周三第3节调课', linkUrl: '' },
  { id: 2, title: '班费新增消费', content: '支出 20 元', linkUrl: '' },
  { id: 3, title: '请假已通过', content: '李四', linkUrl: '' },
  { id: 4, title: '本周安排', content: '请注意安全', linkUrl: '' },
  { id: 5, title: '调课提醒', content: '点下方按钮同步', linkUrl: 'resync:duty?noticeId=5' }
];
const kinds = notice.toItems(raw).map(x => x.kind);
check('①.1 四类 + 动作通知分类正确',
  JSON.stringify(kinds) === JSON.stringify(['shift', 'fee', 'leave', 'notice', 'shift']),
  'kinds=' + JSON.stringify(kinds));
check('①.2 未读口径排除 acked / 自己发的 / forMe=false',
  notice.unackedCount([
    { id: 10, isPublisher: false, forMe: true },
    { id: 11, isPublisher: false, forMe: true, acked: true },
    { id: 12, isPublisher: true, forMe: true },
    { id: 13, isPublisher: false, forMe: false },
    { id: 14, isPublisher: false }
  ], 10) === 2, 'count=' + notice.unackedCount([
    { id: 10, isPublisher: false, forMe: true },
    { id: 11, isPublisher: false, forMe: true, acked: true },
    { id: 12, isPublisher: true, forMe: true },
    { id: 13, isPublisher: false, forMe: false },
    { id: 14, isPublisher: false }
  ], 10));
check('①.3 旧缓存无 acked 字段时行为不回归（部署窗口期兼容）',
  notice.unackedCount([{ id: 20, isPublisher: false }], 10) === 1);
/* ①.4 真机反馈回归：course 给普通成员的调课通知标题是「课表已调整」（"已调整"，
 * 不是"调整"），内容也不含"调课"二字。旧正则漏判成公告 ⇒ 调课 tab 恒空。 */
const realShift = notice.kindOf({
  title: '课表已调整',
  content: '本周的课表已由有权限的成员调整，请在课表页查看最新安排。',
  linkUrl: ''
});
check('①.4 真实调课标题「课表已调整」归入 shift', realShift === 'shift', 'kind=' + realShift);

/* ---------- ② 静态接线判据（可重跑做变异自证） ---------- */
const js = fs.readFileSync(PAGE_JS, 'utf8');
const wxml = fs.readFileSync(PAGE_WXML, 'utf8');
function judgeJ(src) {
  return {
    filters: /filters:\s*\[[\s\S]{0,400}?'shift'[\s\S]{0,240}?'fee'[\s\S]{0,240}?'leave'[\s\S]{0,240}?'notice'/.test(src),
    onFilter: /onFilter\(e\)\s*\{[\s\S]{0,240}?activeFilter/.test(src),
    open: /onOpen\(e\)\s*\{[\s\S]{0,700}?api\.msgRead\(this\._noticeArg\(id\)/.test(src),
    // needAck 守卫是后补的，判据要兼容「resyncKind) return」与「resyncKind || needAck) return」两态
    claimGuard: /item\.resyncKind(\s*\|\|\s*item\.needAck)?\)\s*return;/.test(src) && /!x\.resyncKind/.test(src),
    readAll: /onReadAll\(\)\s*\{[\s\S]{0,1000}?api\.msgRead\(this\._noticeArg\(id\)/.test(src),
    // ① 真机反馈回归：needAck 通知点开头部不能写 notice_msg_read（=确认收到回执），
    // 否则「确认收到」按钮当场消失。必须显式跳过 needAck。
    openAckGuard: /onOpen\(e\)\s*\{[\s\S]{0,500}?item\.needAck\) return;/.test(src),
    noMarkSeen: !/notice\.markSeen\(/.test(src),
    counts: /_syncCounts\(\)\s*\{[\s\S]{0,900}?unreadCount: counts\.all/.test(src)
  };
}
function judgeW(src) {
  return /nt-filterbar/.test(src) && /bindtap="onReadAll"/.test(src)
    && /bindtap="onOpen"/.test(src) && /nt-unread-dot/.test(src);
}
/** 真机反馈回归：筛选条是导航 chrome，必须与「数据状态」彻底解耦。
 *  旧版它在 <block wx:else> 里（切到空分类随空态消失）；上一版外移后仍挂
 *  wx:if="!loading && !failed"，刷新 / 网络失败 / 切空分类时 loading/failed 抖动
 *  照样让它时隐时现。正确形态：常驻，不挂任何 wx:if。 */
function judgeWBar(src) {
  // 先按 wxml 语法剥注释：注释里解释旧结构时会提到 wx:if / <block wx:else>，不能当真结构判（M2 同族坑）
  const plain = src.replace(/<!--[\s\S]*?-->/g, '');
  const iBar = plain.indexOf('class="nt-filterbar"');
  const iSkel = plain.indexOf('<skeleton');
  const iElse = plain.indexOf('<block wx:else>');
  const independent = iBar > 0 && iSkel > 0 && iBar < iSkel
    && (iElse < 0 || iBar < iElse);
  // 标签上不得挂任何 wx:if —— 尤其 loading/failed。取标签本体（剥过注释），别被注释里的
  // 示意写法或别处的 wx:if 干扰（M2：判据必须锁具体实现结构）。
  const mTag = plain.match(/<view([^>]*?)class="nt-filterbar"/);
  const ungated = !!mTag && !/\bwx:if\b/.test(mTag[1]);
  return { independent, ungated };
}

/** 真源判据：load() 的 hasContent 必须取全量 _all，不能取筛选后的 data.list。
 *  data.list 在通知中心升级后只是可见切片，取它做「有无内容」判定会让空分类时
 *  loading/failed 抖动 ⇒ 筛选条闪烁消失 + 误触重试/错误态（真机回归 2026-11-29）。 */
function hasContentFromAll(src) {
  const m = src.match(/const hasContent = ([^;]+);/);
  return !!m && /this\._all/.test(m[1]) && !/this\.data\.list/.test(m[1]);
}
const J = judgeJ(js);
Object.keys(J).forEach(k => check('②.' + k, J[k]));
check('②.wxml 接线（筛选条 / 一键已读 / 点开 / 未读圆点）', judgeW(wxml));
const WB = judgeWBar(wxml);
check('②.wxmlBar 筛选条独立于列表非空块', WB.independent, JSON.stringify(WB));
check('②.wxmlBar 筛选条常驻（不挂 loading/failed 条件）', WB.ungated, JSON.stringify(WB));
check('②.js hasContent 取全量 _all（不取筛选后的 data.list）', hasContentFromAll(js));

/* ---------- ③ 变异自证：改坏任一关键处必须翻红 ---------- */
const mFilter = judgeJ(js.replace('onFilter(e) {', 'onFilterX(e) {'));
check('③.1 变异：筛选处理器改名 → 红', !mFilter.onFilter);
const mClaim = judgeJ(js.replace('!x.resyncKind', 'true'));
check('③.2 变异：一键已读放开动作通知 → 红', !mClaim.claimGuard);
const mOpen = judgeJ(js.replace(/api\.msgRead\(this\._noticeArg\(id\), \{ toast: false \}\)/g, 'api.msgList({})'));
check('③.3 变异：点开 / 批量都不再写 notice_msg_read → 红', !mOpen.open && !mOpen.readAll);
check('③.4 变异：删 WXML 一键已读绑定 → 红', !judgeW(wxml.replace('bindtap="onReadAll"', '')));
check('③.5 变异：恢复进页面推进游标 → 红',
  !judgeJ(js.replace('this._all = notice.toItems(list);', 'notice.markSeen(list, 0);\n        this._all = notice.toItems(list);')).noMarkSeen);
/* ③.6~③.9 真机反馈回归的变异自证：三处修复任一被改回去，门禁必须立刻翻红。 */
const noticeSrc = fs.readFileSync(NOTICE_UTIL, 'utf8');
function shiftRegexHits(src) {
  const m = src.match(/if \(\/(调课[^/]*)\/\.test\(title\)\) return 'shift'/);
  if (!m) return false;
  try { return new RegExp(m[1]).test('课表已调整 本周的课表已由有权限的成员调整'); }
  catch (e) { return false; }
}
const oldKind = noticeSrc.replace('调课|课表.*调整|课程调整|补课', '调课|课程调整|课表调整|补课');
check('③.6 变异：调课正则退回旧版 → 红', shiftRegexHits(noticeSrc) && !shiftRegexHits(oldKind));
check('③.7 变异：去掉 needAck 守卫 → 红',
  !judgeJ(js.replace('item.resyncKind || item.needAck) return;', 'item.resyncKind) return;')).openAckGuard);
check('③.8 变异：筛选条从页面上消失 → 红',
  !judgeWBar(wxml.replace('class="nt-filterbar"', 'class="nt-filterbar-x"')).independent);
check('③.9 变异：筛选条重新挂 loading/failed 条件 → 红',
  !judgeWBar(wxml.replace('class="nt-filterbar"', 'wx:if="{{!loading && !failed}}" class="nt-filterbar"')).ungated);
check('③.10 变异：hasContent 退回筛选后的 data.list → 红',
  !hasContentFromAll(js.replace(/const hasContent = [^;]+;/, 'const hasContent = !!(this.data.list && this.data.list.length);')));

/* ---------- ④ 2026-12-01 三处前端缺陷回归（onReadAll / _doDelete） ---------- */
/** 按方法名抽生产方法体（含签名），判据锁具体实现结构，别用宽泛词代理（M2）。 */
function methodBody(name, src) {
  const m = new RegExp('\\n  ' + name + '\\([^)]*\\) \\{[\\s\\S]*?\\n  \\},').exec(src);
  return m ? m[0] : '';
}
function judgeAck(src) {
  const readAll = methodBody('onReadAll', src);
  const del = methodBody('_doDelete', src);
  // onReadAll 的 ids 过滤必须同时排除动作通知与 needAck（needAck 的 notice_msg_read 是业务回执），
  // 且仍逐条走 api.msgRead —— 不能靠删功能假通过。
  const readAllAckGuard = /\.filter\(x => [^;\n]*!x\.resyncKind\s*&&\s*!x\.needAck[^;\n]*\)/.test(readAll)
    && /api\.msgRead\(/.test(readAll);
  // _doDelete 更新 this._all 之后必须立刻同源重算筛选栏/角标未读数。
  const allIdx = del.indexOf('this._all = ');
  const syncIdx = del.indexOf('this._syncCounts()');
  const deleteSyncCounts = allIdx >= 0 && syncIdx > allIdx;
  return { readAllAckGuard, deleteSyncCounts };
}
const ACK = judgeAck(js);
check('④.1 onReadAll 跳过 needAck（确认回执不被批量静默消费）', ACK.readAllAckGuard);
check('④.2 _doDelete 更新 _all 后同源重算未读数', ACK.deleteSyncCounts);
/* 变异自证：任一处改回去必须翻红 */
const mReadAllAck = judgeAck(js.replace('!x.resyncKind && !x.needAck', '!x.resyncKind'));
check('④.3 变异：onReadAll 去掉 needAck 守卫 → 红', !mReadAllAck.readAllAckGuard);
const mDelSync = judgeAck(js.replace(/(this\._all = \(this\._all \|\| \[\]\)\.filter\(\(x\) => x\.id !== id\);[^\n]*\n[ \t]*)this\._syncCounts\(\);[ \t]*\n/, '$1'));
check('④.4 变异：_doDelete 去掉 _syncCounts → 红', !mDelSync.deleteSyncCounts);

console.log('\n==============================');
console.log('通知中心门禁 通过=' + pass + ' 失败=' + fail);
if (fail > 0) { console.log('失败项: ' + failed.join(' / ')); process.exit(1); }
console.log('全绿');
process.exit(0);
