#!/usr/bin/env node
/**
 * 门禁：日程提醒（个人事项提醒）严格仅当事人可见（2026-11-30）
 * ================================================================
 * 用户口径：
 *   「值日/课前演讲提前 3 天提醒」措辞是「你有：…」，属于高度私人通知。
 *   超管/班委「按班查看」时，原 msgList 分支①会让管理者看到发给本班同学的
 *   PICK 通知 —— 于是管理者看到别人的日程提醒，误以为是自己的。
 *   修复：日程提醒类通知（title 前缀「日程提醒（」）无论哪个可见性分支，
 *   都只有在 notice_msg_target 里含 viewing member 时才可见；其它通知逐字不受影响。
 *
 * 做法：在 msgList 的 WHERE 链末尾加一条独立约束（不动分支①②的参数顺序）：
 *   AND (n.title NOT LIKE '日程提醒（%' OR EXISTS (target WHERE t2.member_id = 我))
 *
 * 用法：node scripts/check-upcoming-privacy.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const media = fs.readFileSync(path.join(ROOT, 'cloudfunctions/media/index.js'), 'utf8');

let failed = 0;
const ok = m => console.log('  ✓ ' + m);
const bad = m => { failed++; console.log('  ✗ ' + m); };
const chk = (c, m) => (c ? ok(m) : bad(m));
const strip = t => t.replace(/\/\*[\s\S]*?\*\//g, '');

function probes(M) {
  const s = strip(M);
  const msgList = (/msgList:\s*\{[\s\S]*?\n  \},/.exec(s) || [])[0] || '';
  return {
    // 日程提醒按标题前缀识别（与 cron.weekly 的 upcomingTitle 同源）
    titlePrefix: /日程提醒（%/.test(msgList),
    // 约束：非日程提醒放行；日程提醒须 target 含我
    guard: /n\.title NOT LIKE '日程提醒（%'\s*OR\s*EXISTS\s*\([\s\S]{0,160}notice_msg_target[\s\S]{0,120}t2\.member_id\s*=\s*\?/.test(msgList),
    // 参数：delete 约束 → 日程提醒约束 → 请假待审批发布者约束 → 请假审批结果隐私约束（均 2026-12-02）
    //       四个 me.id 依序排列，最后才是 bind_time 的 ...isDemo。
    //       ⚠️ 中途插入新约束时必须同步放宽这段，否则门禁假红掩盖真实错位。
    paramOrder: (() => {
      const tail = /me\.id,\s*\/\/.*?删除可见性约束[\s\S]{0,120}?me\.id,\s*\/\/.*?日程提醒隐私约束[\s\S]{0,160}?me\.id,\s*\/\/.*?请假待审批[\s\S]{0,160}?me\.id,\s*\/\/.*?请假审批结果[\s\S]{0,80}?\.\.\.\(isDemo/.exec(M);
      return !!tail;
    })()
  };
}

console.log('── ① 契约：日程提醒仅当事人可见');
const p = probes(media);
chk(p.titlePrefix, 'msgList 用「日程提醒（」标题前缀识别个人提醒');
chk(p.guard, 'WHERE 链有独立约束：非提醒放行 / 提醒须 target 含 viewing member');
chk(p.paramOrder, '新增 me.id 参数在 delete 约束之后、bind_time 之前（占位符不错位）');

console.log('── ② 变异自证（改坏必翻红）');
function mutate(src, from, to) {
  if (src.indexOf(from) < 0) return null;
  return src.split(from).join(to);
}
const mutants = [
  {
    name: '移除日程提醒可见性约束（退回旧行为）', expect: 'guard',
    build: () => mutate(media, "n.title NOT LIKE '日程提醒（%'", "1 = 1")
  },
  {
    name: '日程提醒约束改为恒真（等于没约束）', expect: 'guard',
    build: () => mutate(media, "n.title NOT LIKE '日程提醒（%' OR EXISTS", "1 = 1 OR EXISTS")
  }
];
mutants.forEach(mt => {
  const badSrc = mt.build();
  if (badSrc === null) { bad('变异锚点没命中：' + mt.name); return; }
  chk(probes(badSrc)[mt.expect] === false, '变异被抓：' + mt.name);
});

console.log(failed === 0
  ? '\nOK · 日程提醒仅当事人可见门禁通过'
  : '\nFAIL · 日程提醒可见性门禁 ' + failed + ' 项未通过');
process.exit(failed === 0 ? 0 : 1);
