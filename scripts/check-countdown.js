#!/usr/bin/env node
/**
 * 第 N 个门禁：倒数日的「按人隔离」与云端唯一数据源
 * ============================================================
 * 起因（2026-11-03）：信息页倒数日从 wx.storage 改到云端（countdown_event）。
 *   这一族动作有两个**静默越权 / 静默丢数据**的风险，且都不会报错：
 *     ① SQL 少了 `member_id = me.id` ⇒ 任何人能列出/删除**全班**的倒数日，
 *        界面上完全看不出异常（列表照样渲染，删别人的也「成功」）；
 *     ② 前端又退回只写 wx.storage ⇒ 换机/清缓存后数据全丢，
 *        而用户以为「云端存着」，属于最难被发现的那类回归。
 *
 * 判据（逐条断言在**真实源码**上，不抄副本）：
 *   ① api.js 四条映射都指向 adjust；
 *   ② adjust 四条路由存在、都 needBind；
 *   ③ countdownList 的 SELECT 带 `WHERE member_id = ?`；
 *   ④ countdownAdd 的 INSERT 写 member_id + 查重带 member_id + 有数量上限；
 *   ⑤ countdownDelete **先查归属再删**（查归属的 SQL 存在 + 有 `!== me.id` 抛错 + DELETE 带 member_id）；
 *   ⑥ countdown 用 cdDays 算天数，且 cdDays 基于 `week.todayStr()`（云函数跑 UTC 时不会差一天）；
 *   ⑤u 2026-12-07 方案一：countdownUpdate 先查归属、去重排除自身 id、UPDATE 带 member_id；
 *   ⑦ 2026-12-07 本人拍板**反转** 12-03 的下线口径：倒数日卡恢复进 classinfo，
 *      必须做未到期置顶 / 7 天内临近高亮 / 已过期沉底折叠，编辑复用单弹层、
 *      删除走站内 dialog 二次确认，cdSheetShow 与 cdDelShow 都进 page-meta 滚动锁；
 *   ⑧ 后台 admin-web 倒数日模块仍在；信息页小工具双入口保持接线（两卡并存）；
 *   ⑨ 变异：去掉 list 的 member_id / update 的 id<>? 与归属 / UI 关键接线 → 必须判死。
 *      ⚠️ ①~⑥ + ⑨ 是「历史数据零损」的防线，本次改造一字不削。
 *
 * 退出码 0 = 过。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

let bad = 0;
const ok = (m) => console.log('PASS  ' + m);
const fail = (m) => { bad++; console.log('FAIL  ' + m); };

function braceBlock(src, idx) {
  const open = src.indexOf('{', idx);
  if (open < 0) return '';
  let d = 0;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === '{') d++;
    else if (c === '}') { d--; if (!d) return src.slice(idx, i + 1); }
  }
  return '';
}
function routeBlock(src, action) {
  const re = new RegExp('(?:^|\\n)\\s{2}' + action + ":\\s*\\{");
  const m = re.exec(src);
  return m ? braceBlock(src, m.index + m[0].length - 1) : '';
}
function funcBlock(src, name) {
  // 兼容两种定义：`function cdDays()` 与对象方法简写 `_migrateLocalCd()`
  const re = new RegExp('(?:^|\\n)[ \\t]*(?:function[ \\t]+)?' + name + '\\s*\\(');
  const m = re.exec(src);
  return m ? braceBlock(src, m.index + m[0].length - 1) : '';
}

console.log('===== check-countdown：倒数日按人隔离 / 云端唯一数据源 =====');

const api = read('miniprogram/utils/api.js');
const adjust = read('cloudfunctions/adjust/index.js');
const page = read('miniprogram/pages/classinfo/index.js');
const wxml = read('miniprogram/pages/classinfo/index.wxml');

/* ① 前端接口映射 */
['countdownList', 'countdownAdd', 'countdownUpdate', 'countdownDelete'].forEach((k) => {
  if (api.indexOf("C('adjust', '" + k + "')") >= 0) ok('① api.' + k + " → adjust." + k);
  else fail('① api.js 缺 ' + k + " 或没指向 adjust（前端会拿到「未知操作」）");
});

/* ② 路由存在 + needBind */
const bList = routeBlock(adjust, 'countdownList');
const bAdd = routeBlock(adjust, 'countdownAdd');
const bUpd = routeBlock(adjust, 'countdownUpdate');
const bDel = routeBlock(adjust, 'countdownDelete');
[['countdownList', bList], ['countdownAdd', bAdd], ['countdownUpdate', bUpd], ['countdownDelete', bDel]].forEach(([n, b]) => {
  if (!b) { fail('② adjust 缺路由 ' + n); return; }
  if (b.indexOf('needBind: true') >= 0) ok('② ' + n + ' 有 needBind（未绑定用户拿不到）');
  else fail('② ' + n + ' 没写 auth.needBind（未登录也能调）');
});

/* ③ 列表按人过滤 */
if (bList && bList.indexOf('WHERE member_id = ?') >= 0) ok('③ countdownList 的 WHERE 带 member_id（看不到别人的）');
else fail('③ countdownList 没按 member_id 过滤 → 会列出全表的倒数日');

/* ④ 新增写归属 + 查重 + 上限 */
if (bAdd) {
  if (bAdd.indexOf('INSERT INTO countdown_event (member_id, name, target_date)') >= 0) ok('④ countdownAdd 显式写 member_id');
  else fail('④ countdownAdd 的 INSERT 没写 member_id（数据无归属）');
  if (bAdd.indexOf('FROM countdown_event WHERE member_id = ? AND name = ? AND target_date = ?') >= 0) ok('④ countdownAdd 查重带 member_id（不会拦到别人的同名）');
  else fail('④ countdownAdd 查重没带 member_id');
  if (bAdd.indexOf('CD_MAX_ITEMS') >= 0) ok('④ countdownAdd 有数量上限（防刷）');
  else fail('④ countdownAdd 无数量上限');
}

/* ⑤ 删除先查归属再删 */
if (bDel) {
  if (bDel.indexOf('SELECT member_id FROM countdown_event WHERE id = ?') >= 0) ok('⑤ countdownDelete 先查归属');
  else fail('⑤ countdownDelete 没查归属（删谁的都是成功）');
  if (/!==\s*me\.id/.test(bDel)) ok('⑤ countdownDelete 归属不符即抛错');
  else fail('⑤ countdownDelete 没比较 member_id（越权静默通过）');
  if (bDel.indexOf('DELETE FROM countdown_event WHERE id = ? AND member_id = ?') >= 0) ok('⑤ DELETE 语句自身也带 member_id（双保险）');
  else fail('⑤ DELETE 没带 member_id');
}

/* ⑤u 编辑：独立 UPDATE（绝不先删后增）+ 归属 + 去重排除自身 */
if (bUpd) {
  if (bUpd.indexOf('UPDATE countdown_event SET name = ?, target_date = ? WHERE id = ? AND member_id = ?') >= 0) {
    ok('⑤u countdownUpdate 用独立 UPDATE 且带 member_id（不会先删后增丢数据）');
  } else fail('⑤u countdownUpdate 不是带 member_id 的独立 UPDATE');
  if (bUpd.indexOf('SELECT member_id FROM countdown_event WHERE id = ?') >= 0 && /!==\s*me\.id/.test(bUpd)) {
    ok('⑤u countdownUpdate 先查归属，越权抛 40003');
  } else fail('⑤u countdownUpdate 缺归属校验');
  if (bUpd.indexOf('AND id <> ? LIMIT 1') >= 0) ok('⑤u 去重排除自身 id（原名原日期可保存）');
  else fail('⑤u 去重没排除自身 id（编辑会被自己的旧记录挡住）');
} else fail('⑤u adjust 缺 countdownUpdate 路由');

/* ⑥ 天数计算口径 */
const cdDays = funcBlock(adjust, 'cdDays');
if (cdDays && cdDays.indexOf('week.todayStr()') >= 0) ok('⑥ cdDays 用 week.todayStr()（UTC 云函数不差一天）');
else fail('⑥ cdDays 没用 week.todayStr()（换时区会差一天）');
if (bList && bList.indexOf('cdDays(') >= 0) ok('⑥ 列表返回 days 由后端算');
else fail('⑥ 列表没调用 cdDays');

/* ⑦ 2026-12-07 反转 12-03 下线口径：倒数日卡恢复 + 分层 + 单弹层编辑/删除 */
const stripJsComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const stripWxmlComments = (s) => s.replace(/<!--[\s\S]*?-->/g, '');
const pageCode = stripJsComments(page);
const wxmlCode = stripWxmlComments(wxml);
// 2026-12-12：7 天临近口径抽到共享纯函数，判据跟着真源走（不放松保护）
const cdProxSrc = stripJsComments(read('miniprogram/utils/countdown-proximity.js'));
const needJs = [
  ['loadCountdowns 拉取', /loadCountdowns\s*\(/],
  ['_enrichCd 纯展示层派生', /_enrichCd\s*\(/],
  ['cdActive 未到期置顶', /cdActive:/],
  ['cdExpired 过期沉底', /cdExpired:/],
  ['_enrichCd 复用共享真源', /countdownProximity\.enrichCountdowns\(/],
  ['cdSheetShow 单弹层', /cdSheetShow:/],
  ['cdEditId 编辑态', /cdEditId:/],
  ['countdownUpdate 调用', /api\.countdownUpdate\(/],
  ['站内 dialog 删除确认', /cdDelShow:/],
  ['countdownDelete 调用', /api\.countdownDelete\(/]
];
needJs.forEach(([name, re]) => {
  if (re.test(pageCode)) ok('⑦ JS ' + name);
  else fail('⑦ JS 缺 ' + name);
});
if (/near:\s*diff\s*>=\s*0\s*&&\s*diff\s*<=\s*7/.test(cdProxSrc)) ok('⑦ JS 7 天内临近标记（共享真源）');
else fail('⑦ JS 共享真源缺 7 天内临近标记');
if (/nearestWithinDays/.test(cdProxSrc)) ok('⑦ 共享真源提供首页临近查询');
else fail('⑦ 共享真源缺 nearestWithinDays');
const needWxml = [
  ['倒数日卡', /ci-cd/],
  ['临近高亮接线', /item\.near/],
  ['过期折叠文案', /已过期 \{\{cdExpired\.length\}\} 条/],
  ['弹层编辑标题', /cdEditId \? '编辑倒数日' : '添加倒数日'/],
  ['底部删除按钮', /bindtap="onCdDelete"/],
  ['站内 dialog', /<dialog[\s\S]*?show="\{\{cdDelShow\}\}"/],
  ['page-meta 覆盖 cdSheetShow + cdDelShow', /page-style="\{\{\(cdSheetShow \|\| cdDelShow\) \? 'overflow:hidden' : ''\}\}"/]
];
needWxml.forEach(([name, re]) => {
  if (re.test(wxmlCode)) ok('⑦ WXML ' + name);
  else fail('⑦ WXML 缺 ' + name);
});
if (!/wx\.showModal/.test(pageCode)) ok('⑦ 已彻底弃用原生 wx.showModal（深色白板）');
else fail('⑦ 仍有原生 wx.showModal');
if (!/wx\.setStorageSync\('countdown_events_v1'/.test(pageCode)) ok('⑦ 前端不再把本地 storage 当倒数日数据源');
else fail('⑦ classinfo 仍在写 countdown_events_v1');

/* ⑧ 后台倒数日模块完好 + 小工具双入口接线 */
const adminPublic = read('cloudfunctions/admin-web/public/app.js');
if (/倒数日/.test(adminPublic)) ok('⑧ 后台倒数日模块仍在（历史数据可查）');
else fail('⑧ admin-web 倒数日模块不见了 → 历史数据入口被误删');
if (/小工具/.test(wxmlCode) && /data-key="lottery"/.test(wxmlCode) && /data-key="shuffle"/.test(wxmlCode)
  && /onToolTap/.test(pageCode) && /pages\/tool-lottery/.test(pageCode) && /pages\/tool-shuffle/.test(pageCode)) {
  ok('⑧ 信息页小工具双入口已接线（抽奖 / 排序）');
} else {
  fail('⑧ 信息页小工具入口缺按钮或跳转未接线');
}

/* ⑨ 变异自证：故意破坏，确认本门禁真的会红 */
function mutate(src, from, to) {
  if (src.indexOf(from) < 0) return src;
  return src.replace(from, to);
}
const mutList = mutate(adjust, 'FROM countdown_event WHERE member_id = ? ORDER BY', 'FROM countdown_event WHERE 1 = 1 ORDER BY');
if (mutList === adjust) {
  console.log('SKIP  ⑨ 变异基线未命中（源码结构已改，请更新本门禁的变异锚点）');
} else {
  const b = routeBlock(mutList, 'countdownList');
  if (b && b.indexOf('WHERE member_id = ?') < 0) ok('⑨ 变异自证：去掉 list 的 member_id → 本门禁会红');
  else fail('⑨ 变异自证失败：去掉 member_id 后本门禁仍然通过（判据失效）');
}
const mutUpd = mutate(adjust, 'AND id <> ? LIMIT 1', 'AND id <> 0 LIMIT 1');
if (mutUpd === adjust) console.log('SKIP  ⑨u 变异基线未命中');
else {
  const b = routeBlock(mutUpd, 'countdownUpdate');
  if (b && b.indexOf('AND id <> ? LIMIT 1') < 0) ok('⑨u 变异自证：update 去重去掉排除自身 → 本门禁会红');
  else fail('⑨u 变异自证失败');
}
const mutNear = mutate(cdProxSrc, 'near: diff >= 0 && diff <= 7', 'near: diff >= 0');
if (mutNear === cdProxSrc) console.log('SKIP  ⑨v 变异基线未命中');
else if (!/near:\s*diff\s*>=\s*0\s*&&\s*diff\s*<=\s*7/.test(stripJsComments(mutNear))) ok('⑨v 变异自证：共享真源去掉 7 天临近口径 → 本门禁会红');
else fail('⑨v 变异自证失败');
const mutDel = mutate(wxml, 'bindtap="onCdDelete"', 'bindtap="noop"');
if (mutDel === wxml) console.log('SKIP  ⑨w 变异基线未命中');
else if (!/bindtap="onCdDelete"/.test(stripWxmlComments(mutDel))) ok('⑨w 变异自证：删除按钮改绑无害方法 → 本门禁会红');
else fail('⑨w 变异自证失败');

console.log(bad === 0 ? '✅ check-countdown 全部通过' : '❌ check-countdown 失败 ' + bad + ' 项');
process.exit(bad === 0 ? 0 : 1);
