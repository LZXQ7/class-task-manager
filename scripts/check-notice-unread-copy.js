#!/usr/bin/env node
/**
 * 门禁：通知未读名单脱敏复制 + 已读概览（2026-12-20 · card#995 方案3）
 * ============================================================
 * 静态锁住：复用既有 onAckDetail/ackDetailShow 不另造弹层、纯函数单一真源、仅姓名脱敏、
 *   权限 wxml 与 handler 双闸、catchtap 防误触、接口失败静默降级、切班/删通知复位、零新请求。
 * 行为回放：真跑 buildUnreadCopy（仅姓名、无 seq/学号/手机号、0 人空串、长数字打码）；
 * 变异自证：改坏任一关键锚点必须翻红（M2/M3/M5）。
 * 用法：node scripts/check-notice-unread-copy.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (t) => String(t || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const stripWxml = (t) => String(t || '').replace(/<!--[\s\S]*?-->/g, '');

const REL = {
  fn: 'miniprogram/pkg-affairs/utils/notice-unread-copy.js',
  js: 'miniprogram/pkg-affairs/notice/index.js',
  wxml: 'miniprogram/pkg-affairs/notice/index.wxml'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function loadFn(code) {
  const box = { module: { exports: {} } };
  box.exports = box.module.exports;
  vm.runInNewContext(code, box, { filename: 'notice-unread-copy.js' });
  return box.module.exports;
}
function methodBody(src, name) {
  const re = new RegExp('\\n  ' + name + '\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n  \\}');
  const m = re.exec(src);
  return m ? m[1] : '';
}

function judge(S) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js);
  const wxml = stripWxml(S.wxml);

  p(S.fn.indexOf('function buildUnreadCopy(') >= 0 && S.fn.indexOf('function cleanName(') >= 0,
    'notice-unread-copy 单一真源函数不齐全');
  p(!/\b(wx\.|require\(|api\.|getApp\(|setStorage|getStorage)/.test(S.fn), '纯函数引入运行时依赖（应为零 wx/storage/请求）');
  p(js.indexOf("require('../utils/notice-unread-copy')") >= 0, '通知页未 require notice-unread-copy');
  p(js.indexOf('unreadCopy.buildUnreadCopy(') >= 0, 'handler 未用真源拼文案');
  p(js.indexOf('onUnreadCopy()') >= 0, '未读复制 handler 缺失');

  // 复用既有弹层，不另造第二套
  p(js.indexOf('onAckDetail(e)') >= 0 && js.indexOf('ackDetailShow: true') >= 0, '未复用既有 onAckDetail 弹层');
  p(js.indexOf('api.msgAckDetail(') >= 0 && js.indexOf('.catch(() => {') >= 0, '接口失败静默降级缺失');
  p(!/api\.(msgAckWrite|msgSend|msgBatch|msgGroup)/.test(js), '出现群发/通知他人写接口（应零新云函数）');

  // 权限双闸：wxml 入口 + handler 复核
  const copyBody = methodBody(js, 'onUnreadCopy');
  p(copyBody.indexOf('ackDetailCanCopy') >= 0 && copyBody.indexOf('item.canSeeAck') >= 0,
    'handler 未做 canCopy + canSeeAck 双闸复核');
  // 2026-12-29 方案2：新增「复制催办提醒」并列入口，两处都必须做 canCopy 门控（锚点唯一性防 M2 假绿）
  p((wxml.match(/wx:if="\{\{ackDetailCanCopy\}\}"/g) || []).length >= 2, 'wxml 两处复制入口未全部做 canCopy 门控');
  p(wxml.indexOf('catchtap="onUnreadCopy"') >= 0, '复制入口未接 catchtap（会误触 onOpen 消费未读）');
  p(js.indexOf('ackDetailCanCopy: !!(item && item.canSeeAck)') >= 0, 'onAckDetail 未从 canSeeAck 下发复制权限');
  // rework：已读概览改由 _syncAckView 从双池同源派生 ackOverviewText，
  // 加载中/降级不谎报 N/N，完整回包仍与明细同源
  p(wxml.indexOf('{{ackOverviewText}}') >= 0 &&
    js.indexOf('ackOverviewText: full ? (') >= 0 && js.indexOf('const full = !!this.data.ackDetailFull;') >= 0,
    '已读概览未与明细同源（ackOverviewText 派生缺失）');
  p(wxml.indexOf('>已收到 {{item.ackText}}') >= 0, '卡脚已读 x/y 概览被破坏');

  // 切班 / 删通知复位
  p((js.match(/ackDetailShow: false, ackDetailCanCopy: false, ackDetailId: 0/g) || []).length >= 2,
    '切班/删通知两处未都关闭并复位弹层');

  // 行为回放：真跑纯函数
  const m = loadFn(S.fn);
  const list = [{ name: '张三', seq: 3, key: 'a0' }, { name: '李四', seq: 5, key: 'a1' }];
  const text = m.buildUnreadCopy(list, '周末值日安排');
  p(text.indexOf('张三') >= 0 && text.indexOf('李四') >= 0, '未读名单缺姓名');
  p(text.indexOf('3号') < 0 && text.indexOf('seq') < 0, '脱敏失败：泄露了 seq/序号');
  p(text.indexOf('未读名单') >= 0 && text.indexOf('共 2 人未读') >= 0, '文案缺标题/人数');
  p(m.buildUnreadCopy([], 'x') === '' && m.buildUnreadCopy(null, 'x') === '', '0 人未返回空串');
  p(m.cleanName('  王 五  ') === '王 五', '姓名清洗未去首尾空白');
  p(m.cleanName('赵六13800138000') === '赵六***', '长数字串未打码（疑似手机号）');
  p(m.cleanName('测试123456学号') === '测试***学号', '连续 6 位数字未打码（疑似学号）');

  return out;
}

const fails = judge(RAW);
if (fails.length) {
  console.error('[check-notice-unread-copy] FAIL ' + fails.length + ':');
  fails.forEach((f) => console.error('  - ' + f));
  process.exit(1);
}

function mutate(name, patch) {
  const S = Object.assign({}, RAW);
  patch(S);
  let f;
  try { f = judge(S); } catch (e) { return; }
  if (!f.length) { console.error('[check-notice-unread-copy] 变异未翻红: ' + name); process.exit(1); }
}
mutate('纯函数缺 buildUnreadCopy', (S) => { S.fn = S.fn.replace('function buildUnreadCopy(', 'function _buildUnreadCopy('); });
mutate('泄露 seq', (S) => { S.fn = S.fn.replace("x && x.name", "x && (x.seq + '号' + x.name)"); });
mutate('长数字不打码', (S) => { S.fn = S.fn.replace("replace(/\\d{6,}/g, '***')", "replace(/\\d{6,}/g, '$&')"); });
mutate('页面未 require', (S) => { S.js = S.js.replace("require('../utils/notice-unread-copy')", "require('../../utils/_x')"); });
mutate('handler 去掉 canSeeAck 复核', (S) => { S.js = S.js.replace('!item.canSeeAck) return;', 'false) return;'); });
mutate('入口改 bindtap', (S) => { S.wxml = S.wxml.replace('catchtap="onUnreadCopy"', 'bindtap="onUnreadCopy"'); });
mutate('wxml 去掉门控', (S) => { S.wxml = S.wxml.replace('wx:if="{{ackDetailCanCopy}}"', 'wx:if="{{true}}"'); });
mutate('切班/删通知不复位', (S) => { S.js = S.js.replace(/ackDetailShow: false, ackDetailCanCopy: false, ackDetailId: 0/g, 'noop: 1'); });

console.log('[check-notice-unread-copy] PASS — 静态断言 + 行为回放 + 8 组变异自证全绿');
