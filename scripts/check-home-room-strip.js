#!/usr/bin/env node
/**
 * 门禁：首页今日课次「相邻异教室通勤细带」（2026-12-18 方案①）
 * ============================================================
 * 静态锁住：单一真源 buildRoomChangeStrips 被首页 require 并用同源 minsOfTime 派生；
 *   今日课次两份渲染分支都在 wx:for 内插 course-room-strip，既有 onCourseTap / tag next 断言不回退。
 * 行为回放：真跑纯函数（相邻异教室 40 分钟 / 同教室 / 单节 / 无时间 / 选修 / 重叠 / 多段 / 无解析器）。
 * 变异自证：改坏任一关键锚点必须翻红（M2）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const P = {
  util: 'miniprogram/utils/room-change-strip.js',
  js: 'miniprogram/pages/home/index.js',
  wxml: 'miniprogram/pages/home/index.wxml',
  wxss: 'miniprogram/pages/home/index.wxss'
};
const load = () => { const o = {}; Object.keys(P).forEach(k => { o[k] = read(P[k]); }); return o; };
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
function evalModule(src) {
  const box = { module: { exports: {} }, exports: {} };
  new Function('module', 'exports', src)(box.module, box.exports);
  return box.module.exports;
}

function fails(S) {
  const out = [];
  const need = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js);
  const wxml = S.wxml;

  need(S.util.indexOf('function buildRoomChangeStrips(sessions, mins)') >= 0, '缺 buildRoomChangeStrips 单一真源');
  need(S.util.indexOf('function isLunchBreakGap(prevEndMin, nextStartMin)') >= 0, '缺午休跨越判定单一真源');
  need(S.util.indexOf('!isLunchBreakGap(pe, ns)') >= 0, '通勤细带未排除午休跨越');
  need(!/\b(wx\.|require\(|api\.|getApp\()/.test(S.util), '细带真源引入运行时依赖（应为纯函数）');
  need(js.indexOf("require('../../utils/room-change-strip')") >= 0, '首页未 require 细带真源');
  need(js.indexOf('roomStrip.buildRoomChangeStrips(') >= 0 && js.indexOf(')), minsOfTime)') >= 0,
    '首页未用同源 minsOfTime 派生细带（M1）');
  need((wxml.match(/class="course-room-strip"/g) || []).length === 2, '今日课次两份渲染分支都必须插通勤细带');
  need((wxml.match(/<block wx:for="\{\{sessions\}\}" wx:key="key" wx:for-index="ci">/g) || []).length === 2,
    '两份渲染分支都应改为 block 循环（细带必须是循环内兄弟节点）');
  need((wxml.match(/item\.roomChangeStrip/g) || []).length >= 2, 'wxml 未绑定 roomChangeStrip');
  // 既有门禁锚点只增不减
  need((wxml.match(/class="tag next"/g) || []).length === 2, '既有一处「下一节」角标被破坏');
  need((wxml.match(/bindtap="onCourseTap" data-idx="\{\{ci\}\}"/g) || []).length === 2, '既有课次点击分支被破坏');
  need(/\.course-room-strip\s*\{/.test(S.wxss) && /var\(--brand\)/.test(S.wxss), '缺通勤细带样式或语义色令牌');

  // 行为回放（真跑纯函数）
  const m = evalModule(S.util);
  const mins = (t) => { const x = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); return x ? (+x[1] * 60 + +x[2]) : null; };
  const row = (room, s, e, extra) => Object.assign({ room, periodTime: { start: s, end: e } }, extra || {});
  const a = row('410', '08:00', '08:50');
  const b = row('312', '09:30', '10:20');
  const two = m.buildRoomChangeStrips([a, b], mins);
  need(two[0].roomChangeStrip === '' && two[1].roomChangeStrip === '换教室·课间40分钟', '相邻异教室未正确派生 40 分钟细带');
  need(two[0] !== a && a.roomChangeStrip === undefined, '派生污染了输入真源（应返回新数组）');
  need(m.buildRoomChangeStrips([a, row('410', '09:30', '10:20')], mins)[1].roomChangeStrip === '', '同教室不应显示细带');
  need(m.buildRoomChangeStrips([a], mins)[0].roomChangeStrip === '', '单节课不应显示细带');
  need(m.buildRoomChangeStrips([{ room: '410' }, b], mins)[1].roomChangeStrip === '', '缺结束时间不应显示细带');
  need(m.buildRoomChangeStrips([a, row('312', '09:30', '10:20', { isPersonal: true })], mins)[1].roomChangeStrip === '',
    '个人选修课不应显示细带');
  need(m.buildRoomChangeStrips([a, row('312', '08:30', '09:10')], mins)[1].roomChangeStrip === '', '时间重叠/非正间隙不应显示细带');
  const three = m.buildRoomChangeStrips([a, b, row('410', '10:50', '11:40')], mins);
  need(three[1].roomChangeStrip === '换教室·课间40分钟' && three[2].roomChangeStrip === '换教室·课间30分钟',
    '多段换教室未逐相邻对派生');
  need(m.buildRoomChangeStrips([a, b], null).every(x => x.roomChangeStrip === ''), '无时间解析器时应不派生（防假绿）');
  // 2026-12-19：上午末节→下午首节跨午休不显示，其余相邻异教室仍显示
  const noon = row('410', '11:10', '12:00');
  const afternoon = row('312', '13:00', '13:50');
  need(m.buildRoomChangeStrips([noon, afternoon], mins)[1].roomChangeStrip === '', '跨午休不应显示换教室细带');
  need(m.isLunchBreakGap(12 * 60, 13 * 60) === true && m.isLunchBreakGap(11 * 60, 12 * 60) === false,
    '午休边界判定口径错误（am.end=12:00 / pm.start=13:00）');
  need(m.buildRoomChangeStrips([noon, row('312', '12:30', '13:20')], mins)[1].roomChangeStrip === '换教室·课间30分钟',
    '非午休相邻异教室仍应显示细带');
  return out;
}

const base = fails(load());
base.forEach(m => console.log('FAIL  ' + m));
console.log('基础判据：' + (base.length ? base.length + ' 项未通过' : '全部通过'));

let caught = 0;
function variant(name, mutate) {
  const V = load();
  mutate(V);
  const n = fails(V).length;
  const ok = n > base.length;
  if (ok) caught += 1;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + '变异「' + name + '」' + (ok ? '被抓到' : '没被抓到（假绿）'));
}
variant('首页不再 require 真源', V => { V.js = V.js.replace("require('../../utils/room-change-strip')", "require('../../utils/course-copy')"); });
variant('首页不再用 minsOfTime 派生', V => { V.js = V.js.replace(')), minsOfTime)', '))'); });
variant('普通成员分支细带被删', V => { V.wxml = V.wxml.replace(/class="course-room-strip"/, 'class="course-room-strip-off"'); });
variant('wxml 不绑定细带文本', V => { V.wxml = V.wxml.replace(/\{\{item\.roomChangeStrip\}\}/g, ''); });
variant('去掉异教室比较', V => { V.util = V.util.replace('from !== to', 'true'); });
variant('去掉正间隙守卫', V => { V.util = V.util.replace('ns > pe', 'true'); });
variant('去掉选修排除', V => { V.util = V.util.replace('!cur.isPersonal && !prev.isPersonal', 'true'); });
variant('细带样式被删', V => { V.wxss = V.wxss.replace('.course-room-strip {', '.course-room-strip-off {'); });
variant('午休跨越判定被绕过', V => { V.util = V.util.replace('!isLunchBreakGap(pe, ns)', 'true'); });
variant('午休开始边界被放宽', V => { V.util = V.util.replace('nextStartMin >= LUNCH_BEGIN', 'nextStartMin >= 0'); });

console.log('变异自证：' + caught + '/10 抓到');
if (base.length || caught !== 10) { console.log('[FAIL] 通勤细带门禁未通过'); process.exit(1); }
console.log('[PASS] 通勤细带门禁 静态 + 行为回放 + 变异自证 全部通过');
