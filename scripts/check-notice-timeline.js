#!/usr/bin/env node
/**
 * 门禁：通知按天时间轴 + 相对时间（2026-12-19 方案①）
 * ============================================================
 * 静态锁住：唯一真源 notice-timeline.js 为纯函数，通知页在唯一装饰出口 withSwipe 调用它；
 *   wxml 分组头作为 .nt-wrap 首个子节点（不破坏堆叠测量与左滑 data-index），meta 用相对时间且保留 absolute 兜底。
 * 行为回放：真跑纯函数（今天/昨天/周几/更早/非法/ISO 时区/不污染入参/跨天出头）。
 * 变异自证：改坏任一关键锚点必须翻红（M2）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const P = {
  util: 'miniprogram/pkg-affairs/utils/notice-timeline.js',
  js: 'miniprogram/pkg-affairs/notice/index.js',
  wxml: 'miniprogram/pkg-affairs/notice/index.wxml',
  wxss: 'miniprogram/pkg-affairs/notice/index.wxss'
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

  need(S.util.indexOf('function withTimeline(list, now)') >= 0, '缺 withTimeline 单一真源');
  need(S.util.indexOf('function isLunchBreakGap') < 0, '时间轴真源误混入细带逻辑');
  need(!/\b(wx\.|require\(|api\.|getApp\()/.test(S.util), '时间轴真源引入运行时依赖（应为纯函数）');
  need(js.indexOf("require('../utils/notice-timeline')") >= 0, '通知页未 require 时间轴真源');
  need(js.indexOf('noticeTimeline.withTimeline(list).map(') >= 0, 'withSwipe 未在唯一装饰出口派生时间轴（M1）');
  need((S.wxml.match(/<block wx:for="\{\{list\}\}" wx:key="id">/g) || []).length === 1, '列表 wx:for 未挪到 block 上');
  need(S.wxml.indexOf('class="nt-wrap {{item.flying ? \'nt-fly-x\' : \'\'}}"') >= 0, '.nt-wrap 不再承担列表循环（堆叠测量会错位）');
  need(S.wxml.indexOf('wx:if="{{item.showDayLabel}}" class="nt-day"') >= 0, '分组头未作为 .nt-wrap 首个子节点');
  need(S.wxml.indexOf('{{item.dayLabel}}') >= 0, 'wxml 未绑定分组头文案');
  need(S.wxml.indexOf('{{item.relativeTime || item.createdAt}}') >= 0, 'meta 未用相对时间（且缺绝对时间兜底）');
  need(/\.nt-day\s*\{/.test(S.wxss) && /var\(--brand\)/.test(S.wxss), '缺分组头样式或语义色令牌');
  // 既有门禁锚点只增不减
  need(S.wxml.indexOf('bindtap="onReadAll"') >= 0 && S.wxml.indexOf('bindtap="onToggleOnlyUnread"') >= 0,
    '既有一键已读 / 仅看未读入口被破坏');
  need(S.wxml.indexOf('data-index="{{index}}" bindtap="onDelete"') >= 0, '既有左滑删除入口被破坏');

  // 行为回放（真跑纯函数）
  const m = evalModule(S.util);
  const now = new Date(2026, 11, 19, 12, 0, 0); // 2026-12-19 12:00 本地
  const rows = [
    { id: 1, createdAt: '2026-12-19 11:30:00' },
    { id: 2, createdAt: '2026-12-19 09:00:00' },
    { id: 3, createdAt: '2026-12-18 20:00:00' },
    { id: 4, createdAt: '2026-12-15 08:00:00' },
    { id: 5, createdAt: '2026-11-01 10:00:00' },
    { id: 6, createdAt: 'bad-time' }
  ];
  const outRows = m.withTimeline(rows, now);
  need(outRows.length === 6, 'withTimeline 条目数错误');
  need(outRows[0].dayLabel === '今天' && outRows[0].relativeTime === '30分钟前' && outRows[0].showDayLabel === true,
    '今天分组 / 相对时间（分钟）派生错误');
  need(outRows[1].showDayLabel === false && outRows[1].relativeTime === '今天 09:00',
    '同一天不应重复出分组头 / 今天绝对时分错误');
  need(outRows[2].dayLabel === '昨天' && outRows[2].relativeTime === '昨天 20:00' && outRows[2].showDayLabel === true,
    '昨天分组 / 相对时间派生错误');
  need(outRows[3].dayLabel.indexOf('周二') === 0 && outRows[3].relativeTime.indexOf('周二') === 0,
    '周几分组 / 相对时间派生错误');
  need(outRows[4].dayLabel === '11月1日' && outRows[4].relativeTime === '11月1日 10:00',
    '更早日期分组 / 相对时间派生错误');
  need(outRows[5].dayLabel === '未标日期' && outRows[5].relativeTime === '' && outRows[5].showDayLabel === true,
    '非法时间应归入未标日期且不抛错（M3）');
  need(rows[0].dayLabel === undefined && outRows[0] !== rows[0], '派生污染了输入真源（应返回新数组）');
  need(m.withTimeline([{ id: 7, createdAt: '2026-12-18T20:00:00+08:00' }], now)[0].dayLabel === '昨天',
    '带时区 ISO 未按本地墙钟解析');
  need(m.dayKeyOf(m.localDateOf('2026-12-19 11:30:00')) === '2026-12-19', '本地日期键错误');
  need(m.withTimeline(null, now).length === 0, '空列表应安全返回空数组');
  // 行为回放（2026-12-20 整改：昨天超 24h 仍归「昨天」，与分组头同源，M5）
  const laterNow = new Date(2026, 11, 20, 18, 0, 0);
  const yesterdayMorning = m.withTimeline([{ id: 8, createdAt: '2026-12-19 09:00:00' }], laterNow)[0];
  need(yesterdayMorning.dayLabel === '昨天' && yesterdayMorning.relativeTime === '昨天 09:00',
    '今天 18:00 看昨天 09:00 相对时间应仍为「昨天 09:00」（与分组头同源）');
  const lateNightNow = new Date(2026, 11, 20, 23, 30, 0);
  const yesterdayLate = m.withTimeline([{ id: 9, createdAt: '2026-12-19 00:05:00' }], lateNightNow)[0];
  need(yesterdayLate.relativeTime === '昨天 00:05', '昨天凌晨超 24h 仍应显示「昨天 HH:mm」');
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
variant('通知页不再 require 真源', V => { V.js = V.js.replace("require('../utils/notice-timeline')", "require('../../utils/notice-copy')"); });
variant('withSwipe 不再派生时间轴', V => { V.js = V.js.replace('noticeTimeline.withTimeline(list).map(', '(list || []).map('); });
variant('分组头移出 .nt-wrap', V => { V.wxml = V.wxml.replace('class="nt-wrap', 'class="nt-wrap-x'); });
variant('不显示分组头', V => { V.wxml = V.wxml.replace('wx:if="{{item.showDayLabel}}" class="nt-day"', 'wx:if="{{false}}" class="nt-day"'); });
variant('分组头文案被删', V => { V.wxml = V.wxml.replace('{{item.dayLabel}}', ''); });
variant('meta 不显示相对时间', V => { V.wxml = V.wxml.replace('{{item.relativeTime || item.createdAt}}', '{{item.createdAt}}'); });
variant('去掉绝对时间兜底', V => { V.wxml = V.wxml.replace('{{item.relativeTime || item.createdAt}}', '{{item.relativeTime}}'); });
variant('分组头样式被删', V => { V.wxss = V.wxss.replace('.nt-day {', '.nt-day-x {'); });
variant('昨天超 24h 口径撕裂', V => { V.util = V.util.replace("if (diff === 1) return '昨天 ' + hhmm(d);", "if (diff === 1 && ago < 24 * 60 * 60 * 1000) return '昨天 ' + hhmm(d);"); });

console.log('变异自证：' + caught + '/9 抓到');
if (base.length || caught !== 9) { console.log('[FAIL] 通知时间轴门禁未通过'); process.exit(1); }
console.log('[PASS] 通知时间轴门禁 静态 + 行为回放 + 变异自证 全部通过');
