#!/usr/bin/env node
/**
 * 门禁：每日 06:00 提前 3 天站内提醒（值日 / 课前演讲）
 * ================================================================
 * 用户口径（2026-11-29 拍板站内通知 + 2026-11-30 修正数据口径）：
 *   cron-weekly 每日扫「3 天后」的值日 / 演讲，**只认当前有效事项**（周次已发布、
 *   非 SWAPPED_OUT、非测试账号、ACTIVE、有 openid），写 need_ack=0 的站内通知给当事人；
 *   文案必须含「3天后（YYYY-MM-DD）星期四，你有：」；排班变更后按（标题,接收人）
 *   upsert 自愈，不新增重复行、不删历史行；publisher_id=0 系统通知必须可见。
 *
 * ⚠️ 判据锁具体实现结构（M2：禁用宽泛词代理），关键变异必须翻红，否则门禁假绿。
 * 用法：node scripts/check-upcoming-reminder.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const stripJs = t => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const js = stripJs(read('cloudfunctions/cron-weekly/index.js'));
const media = stripJs(read('cloudfunctions/media/index.js'));

/** 按唯一边界抽函数体；抽不到返回空串，对应探针自然判红 */
function bodyOf(name) {
  const start = js.indexOf('async function ' + name + '(');
  if (start < 0) return '';
  const end = js.indexOf('\n}', start);
  return end < 0 ? '' : js.slice(start, end + 2);
}
function plainBodyOf(name) {
  const start = js.indexOf('function ' + name + '(');
  if (start < 0) return '';
  const end = js.indexOf('\n}', start);
  return end < 0 ? '' : js.slice(start, end + 2);
}
/** 按唯一边界抽 daily 分支 */
function dailyBranch() {
  const a = js.indexOf("} else if (trigger === 'daily') {");
  const b = js.indexOf("} else if (trigger === 'remind') {", a + 1);
  return (a < 0 || b < 0) ? '' : js.slice(a, b);
}

const remind = bodyOf('remindUpcoming');
const valid = bodyOf('upcomingValidItems');
const content = plainBodyOf('upcomingContent');
const daily = dailyBranch();

function buildProbes(S) {
  const p = {};
  p.fnExists = /async function remindUpcoming\(pool\) \{[\s\S]*?\n\}/.test(S.js);
  p.requireHelper = /require\('\.\/common\/system-notice'\)/.test(S.js) &&
    /systemNotice\.writeNotice\(pool/.test(S.remind);
  p.notSubscribe = !/subscribeMessage\.send/.test(S.remind);
  p.needAck0 = /needAck:\s*0/.test(S.remind);
  p.lead3 = /UPCOMING_LEAD_DAYS\s*=\s*3/.test(S.js) &&
    /UPCOMING_LEAD_DAYS \* DAY_MS/.test(S.remind) &&
    /week\.fmtDate\(new Date\(Date\.now\(\) \+/.test(S.remind);
  p.bothTables = /FROM duty d\b/.test(S.valid) && /FROM speech sp\b/.test(S.valid);
  p.notTestBoth = (S.valid.match(/NOT_TEST\('m'\)/g) || []).length >= 2;
  // 🔴 本轮核心：发布态门禁 + 规范过滤，防止草稿/已换出行被当成「你有」
  p.publishedGate = /schedule_publish/.test(S.valid) && /speech_publish/.test(S.valid) &&
    (S.valid.match(/status === 'PUBLISHED'/g) || []).length >= 2;
  p.canonicalFilters = (S.valid.match(/status <> 'SWAPPED_OUT'/g) || []).length >= 2 &&
    (S.valid.match(/group_tag <> 'X'/g) || []).length >= 2;
  // 用户给定文案：星期几 + 「你有：」；weekdayOf 必须复用 week 唯一真源
  p.weekdayText = /week\.weekdayOf\(targetDate\)/.test(S.js) &&
    /upcomingWeekday\(targetDate\)/.test(S.content) && /你有：/.test(S.content);
  p.contentExact = /'3天后（' \+ targetDate \+ '）' \+ upcomingWeekday\(targetDate\) \+ '，'/.test(S.content);
  // 自愈：按（标题,人）比对内容，变化就 UPDATE 同一行
  p.upsertSelfHeal = /SELECT n\.id, n\.content, t\.member_id/.test(S.remind) &&
    /n\.title = \?/.test(S.remind) &&
    /String\(row\.content \|\| ''\) !== content/.test(S.remind) &&
    /UPDATE notice_msg SET content = \?/.test(S.remind);
  p.noDelete = !/DELETE FROM notice_msg/.test(S.js);
  p.dedupKeyHasDate = /function upcomingTitle\(targetDate\)[\s\S]*?String\(targetDate\)\.slice\(0, 10\)/.test(S.js);
  p.wiredDaily = /result\.upcomingReminder = await remindUpcoming\(pool\);/.test(S.daily);
  p.errorIsolated = /try \{[\s\S]*?await remindUpcoming\(pool\)/.test(S.daily) &&
    /console\.error\('\[cron-weekly\] upcoming reminder failed'/.test(S.daily);
  // publisher_id=0 的系统通知必须能在 msgList 里出现（否则写入成功但用户永远看不到）
  p.systemNoticeVisible = /LEFT JOIN member m ON m\.id = n\.publisher_id/.test(S.media) &&
    /COALESCE\(m\.name, '系统通知'\) AS publisherName/.test(S.media) &&
    !/JOIN member m ON m\.id = n\.publisher_id/.test(S.media.replace(/LEFT JOIN member m ON m\.id = n\.publisher_id/g, ''));
  return p;
}

const SRC = { js, remind, valid, content, daily, media };
const PROBES = buildProbes(SRC);
let failed = 0;
const ok = m => console.log('  ✓ ' + m);
const bad = m => { failed++; console.log('  ✗ ' + m); };
const check = (c, m) => (c ? ok(m) : bad(m));

console.log('── ① 实现契约（锚定具体结构）');
Object.keys(PROBES).forEach(k => check(PROBES[k], '契约 ' + k));

console.log('── ② 变异自证（抽掉即须翻红）');
/** 锚点必须唯一：先断言出现 1 次，再替换，避免改错位置（M2） */
function mutateOnce(src, anchor, replacement) {
  const n = src.split(anchor).length - 1;
  if (n !== 1) return null;
  return src.split(anchor).join(replacement);
}
/** 同源多点变异：先断言出现次数完全匹配，再一次性替换（M1 双查询 / 双列表） */
function mutateAll(src, anchor, replacement, expectedCount) {
  const n = src.split(anchor).length - 1;
  if (n !== expectedCount) return null;
  return src.split(anchor).join(replacement);
}
const mutants = [
  {
    name: '提醒改成 need_ack=1（污染待确认角标）', expect: 'needAck0', key: 'remind',
    build: () => mutateOnce(SRC.remind, 'needAck: 0', 'needAck: 1')
  },
  {
    name: '改走订阅消息（耗额度，违背拍板口径）', expect: 'requireHelper', key: 'remind',
    build: () => mutateOnce(SRC.remind, 'systemNotice.writeNotice(pool', 'cloud.openapi.subscribeMessage.send(')
  },
  {
    name: '提前天数从 3 改成 7', expect: 'lead3', key: 'js',
    build: () => mutateOnce(SRC.js, 'UPCOMING_LEAD_DAYS = 3', 'UPCOMING_LEAD_DAYS = 7')
  },
  {
    name: '漏扫课前演讲（M1 同源漏改）', expect: 'bothTables', key: 'valid',
    build: () => mutateOnce(SRC.valid, 'FROM speech sp', 'FROM speech_other sp')
  },
  {
    name: '两处查询都漏过滤测试账号', expect: 'notTestBoth', key: 'valid',
    build: () => mutateAll(SRC.valid,
      "AND m.status = 'ACTIVE' AND m.openid IS NOT NULL AND m.group_tag <> 'X' AND ${NOT_TEST('m')}",
      "AND m.status = 'ACTIVE' AND m.openid IS NOT NULL AND m.group_tag <> 'X'", 2)
  },
  {
    name: '去掉已发布门禁（草稿行又被当成「你有」）', expect: 'publishedGate', key: 'valid',
    build: () => mutateAll(SRC.valid, "status === 'PUBLISHED'", "status === 'DRAFT'", 2)
  },
  {
    name: '去掉 SWAPPED_OUT 规范过滤', expect: 'canonicalFilters', key: 'valid',
    build: () => mutateOnce(SRC.valid, "AND d.status <> 'SWAPPED_OUT'", '')
  },
  {
    name: '文案去掉星期几（用户原话不满足）', expect: 'contentExact', key: 'content',
    build: () => mutateOnce(SRC.content, " + upcomingWeekday(targetDate)", " + ''")
  },
  {
    name: '文案去掉「你有：」', expect: 'weekdayText', key: 'content',
    build: () => mutateOnce(SRC.content, "'你有：'", "'安排：'")
  },
  {
    name: '去掉自愈 UPDATE（陈旧提醒永不纠正）', expect: 'upsertSelfHeal', key: 'remind',
    build: () => mutateOnce(SRC.remind, 'UPDATE notice_msg SET content = ? WHERE id = ?', 'SELECT 1 WHERE id = ?')
  },
  {
    name: '去重键不带日期（换日后被误判已发）', expect: 'dedupKeyHasDate', key: 'js',
    build: () => mutateOnce(SRC.js, "return '日程提醒（' + String(targetDate).slice(0, 10) + '）';", "return '日程提醒';")
  },
  {
    name: '不再挂到每日任务（功能永不触发）', expect: 'wiredDaily', key: 'daily',
    build: () => mutateOnce(SRC.daily, 'result.upcomingReminder = await remindUpcoming(pool);', '')
  },
  {
    name: '新任务异常拖垮既有每日任务', expect: 'errorIsolated', key: 'daily',
    build: () => mutateOnce(SRC.daily, "console.error('[cron-weekly] upcoming reminder failed', e);", 'void e;')
  },
  {
    name: '系统通知被 INNER JOIN 丢掉（写入成功但不可见）', expect: 'systemNoticeVisible', key: 'media',
    build: () => mutateAll(SRC.media, 'LEFT JOIN member m ON m.id = n.publisher_id', 'JOIN member m ON m.id = n.publisher_id', 2)
  }
];

mutants.forEach(mt => {
  const badSrc = mt.build();
  if (badSrc === null) { bad('变异锚点未唯一命中：' + mt.name); return; }
  const next = Object.assign({}, SRC);
  next[mt.key] = badSrc;
  check(buildProbes(next)[mt.expect] === false, '变异被抓：' + mt.name);
});

console.log(failed === 0
  ? '\nOK · 提前 3 天站内提醒门禁通过（17 契约 + 14 变异）'
  : '\nFAIL · 提前 3 天站内提醒门禁 ' + failed + ' 项未通过');
process.exit(failed === 0 ? 0 : 1);
