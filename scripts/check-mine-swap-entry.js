#!/usr/bin/env node
/**
 * 专项门禁：我的页换班申请入口闭环（2026-12-02 方案二）
 * ============================================================
 * 守三件事：① 「换班待确认」按 canSchedule（修 M1 同源漏改：外层曾写死 isSuper）；
 *          ② 非辅导员普通成员有「我的换班申请」入口，复用 openApps / appShow，零新页零首屏请求；
 *          ③ 辅导员无管理行时不渲染空卡、st-1~st-5 档位连续、弹层标题/空态按本人申请数判定。
 *
 * 用法：node scripts/check-mine-swap-entry.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripWxml = (s) => s.replace(/<!--[\s\S]*?-->/g, '');

let failed = 0;
function check(cond, msg) {
  console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
  if (!cond) failed += 1;
}
const count = (s, re) => (s.match(re) || []).length;

/** 取某个 bindtap 所在的完整起始标签 */
function tagWith(src, attr) {
  const i = src.indexOf(attr);
  if (i < 0) return '';
  const start = src.lastIndexOf('<', i);
  const end = src.indexOf('>', i);
  return end > start ? src.slice(start, end + 1) : '';
}

const SRC = { wxml: read('miniprogram/pages/mine/index.wxml') };

function audit(S) {
  const bad = [];
  const need = (name, cond) => { if (!cond) bad.push(name); };
  const w = stripWxml(S.wxml);

  /* ① 审批入口不再写死 isSuper */
  const approveTag = tagWith(w, 'bindtap="openApps"');
  need('approveCanSchedule', /wx:if="\{\{canSchedule\}\}"/.test(approveTag));
  need('noSuperRow', !/wx:if="\{\{isSuper\}\}"[^>]*bindtap="openApps"/.test(w));
  /* 2026-12-07：外层补 canSpeech 兜底（学习委员只排演讲也要进管理卡），
   * 判据同时接受「含 canSpeech」与旧形态，但内层逐按钮权限仍由其它判据钉死。 */
  need('outerCanSchedule', /wx:if="\{\{isAdmin \|\| canSchedule \|\| canSpeech \|\| switched \|\| \(profile && !isCounselor\)\}\}" class="card mn-card st-item st-3"/.test(w));

  /* ② 申请人入口：两个视角互斥、共用既有处理函数 */
  need('twoEntries', count(w, /bindtap="openApps"/g) === 2);
  const mineTag = w.slice(w.indexOf('我的换班申请') - 600, w.indexOf('我的换班申请'));
  need('mineEntry', /wx:if="\{\{!isCounselor && !canSchedule\}\}"/.test(mineTag)
    && /bindtap="openApps"/.test(mineTag));
  need('counselorNoCard', !/wx:if="\{\{isAdmin \|\| switched\}\}" class="card mn-card st-item st-3"/.test(w));

  /* ③ 弹层沿用现有 appShow / 区块；标题与空态按 apps 判定 */
  need('sheetKeep', /<bottom-sheet show="\{\{appShow\}\}" title="待确认"/.test(w));
  need('pendingSection', /wx:if="\{\{canSchedule && pendingSwaps\.length\}\}"/.test(w));
  need('mineHeader', /<view wx:if="\{\{apps\.length\}\}" class="ap-sect">我的申请<\/view>/.test(w));
  need('emptyState', /<empty-state wx:if="\{\{!apps\.length && !pendingSwaps\.length\}\}"/.test(w));
  need('cancelAction', /bindtap="onSwapCancel"/.test(w));

  /* ④ 结构与边界：档位连续、没有新增锁滚动标志 */
  const tiers = (w.match(/st-item st-(\d)/g) || []).map((t) => Number(t.slice(-1)));
  need('tiers', tiers.length === 5 && tiers.every((n, i) => n === i + 1));
  const meta = /<page-meta[^>]*>/.exec(w);
  need('noNewLockFlag', !!meta && !/onlyMine|mineEntry|appsShow/.test(meta[0]));

  return bad;
}

console.log('── ① 审批入口 / ② 申请人入口 / ③ 弹层收敛 / ④ 结构与边界');
const S = audit(SRC);
if (!S.length) console.log('  ✓ 换班入口闭环全部判据通过');
else {
  console.log('  ✗ 未通过（' + S.length + ' 项）：' + S.join(', '));
  failed += S.length;
}

/* ================= 变异自证 ================= */
console.log('\n── 变异自证');
const MUT = [
  { name: '「换班待确认」退回 isSuper（M1 漏改复发）', probe: 'approveCanSchedule',
    from: 'wx:if="{{canSchedule}}" class="mn-row" hover-class="tap-hover" hover-start-time="0" hover-stay-time="60" bindtap="openApps"',
    to: 'wx:if="{{isSuper}}" class="mn-row" hover-class="tap-hover" hover-start-time="0" hover-stay-time="60" bindtap="openApps"' },
  { name: '普通成员「我的换班申请」入口被删', probe: 'mineEntry',
    from: '<text class="mn-row-text">我的换班申请</text>', to: '<text class="mn-row-text">说明</text>' },
  { name: '外层卡片退回 isAdmin（生活委员看不到入口）', probe: 'outerCanSchedule',
    from: 'wx:if="{{isAdmin || canSchedule || canSpeech || switched || (profile && !isCounselor)}}" class="card mn-card st-item st-3"',
    to: 'wx:if="{{isAdmin || switched}}" class="card mn-card st-item st-3"' },
  { name: '弹层「我的申请」标题退回旧位置', probe: 'mineHeader',
    from: '<view wx:if="{{apps.length}}" class="ap-sect">我的申请</view>', to: '<view class="ap-sect">申请</view>' },
  { name: '空态退回只看 pendingSwaps（普通成员空列表没说明）', probe: 'emptyState',
    from: '<empty-state wx:if="{{!apps.length && !pendingSwaps.length}}"', to: '<empty-state wx:elif="{{!pendingSwaps.length}}"' },
  { name: '撤销入口被删（普通成员提交后无法撤回）', probe: 'cancelAction',
    from: 'bindtap="onSwapCancel"', to: 'bindtap="onNothing"' },
  { name: '辅导员空卡又冒出来', probe: 'counselorNoCard',
    from: 'wx:if="{{isAdmin || canSchedule || canSpeech || switched || (profile && !isCounselor)}}" class="card mn-card st-item st-3"',
    to: 'wx:if="{{isAdmin || switched}}" class="card mn-card st-item st-3"' }
];
MUT.forEach((mu) => {
  const next = { wxml: SRC.wxml.replace(mu.from, mu.to) };
  if (next.wxml === SRC.wxml) {
    console.log('  ✗ 变异「' + mu.name + '」锚点没命中');
    failed += 1;
    return;
  }
  const bad = audit(next);
  check(bad.indexOf(mu.probe) >= 0, '变异被抓：' + mu.name);
});

console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 换班入口专项门禁全部通过'));
process.exit(failed ? 1 : 0);
