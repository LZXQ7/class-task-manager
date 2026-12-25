#!/usr/bin/env node
/**
 * 门禁：通知回执弹层「已读率进度条 + 跨池拼音秒查」（2026-12-24 · card#1122 方案2）
 * ============================================================
 * 静态锁住：纯函数真源复用主包 matchName、零 wx/storage/请求；只读派生副本不篡改
 *   ackDetailUnacked/ackDetailAcked 与 onUnreadCopy 真源；不碰未读红点与 onOpen/onAck/onResync；
 *   catchtap 清空、关弹层/换通知/切班/删通知复位；接口失败静默降级；主题令牌深浅色可读。
 * 行为回放：真跑 ackProgress（0 分母兜底、整数百分比、全读绿标）与 searchAckPools
 *   （中文/拼音首字母/多音字、纯数字学号尾号守卫、混合词不误命中、双池徽章）+ 页面态复位回放。
 * 变异自证：改坏任一关键锚点必翻红（M2/M5）。
 * 用法：node scripts/check-notice-ack-search.js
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
  fn: 'miniprogram/pkg-affairs/utils/notice-ack-view.js',
  js: 'miniprogram/pkg-affairs/notice/index.js',
  wxml: 'miniprogram/pkg-affairs/notice/index.wxml',
  wxss: 'miniprogram/pkg-affairs/notice/index.wxss'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function loadFn(code) {
  const box = {
    module: { exports: {} }, exports: {},
    require: (p) => require(path.resolve(ROOT, 'miniprogram/pkg-affairs/utils', p))
  };
  box.exports = box.module.exports;
  vm.runInNewContext(code, box, { filename: 'notice-ack-view.js' });
  return box.module.exports;
}

function loadPage(S, modFn) {
  const box = {
    module: { exports: {} }, exports: {}, console, Date, Math, Number, String, Object, Array,
    require: (p) => {
      if (p.indexOf('notice-ack-view') >= 0) return modFn;
      if (p.indexOf('theme') >= 0) return { rootClass: () => '', mount() {}, unmount() {} };
      return require(path.resolve(ROOT, 'miniprogram/pkg-affairs/notice', p));
    },
    getApp: () => ({ globalData: {} }), wx: {},
    Page: (def) => { box.__def = def; }
  };
  vm.runInNewContext(S.js, box, { filename: 'notice/index.js' });
  const def = box.__def;
  const page = Object.assign({}, def);
  page.data = Object.assign({}, def.data);
  page.setData = function (patch, cb) { Object.assign(this.data, patch); if (typeof cb === 'function') cb.call(this); };
  return { def, page };
}

function judge(S) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js);
  const wxml = stripWxml(S.wxml);

  // ① 单一真源与零运行时依赖
  p(S.fn.indexOf('function ackProgress(') >= 0 && S.fn.indexOf('function searchAckPools(') >= 0,
  'notice-ack-view 纯函数不齐全');
  p(S.fn.indexOf("require('../../utils/member-search')") >= 0 && S.fn.indexOf('ms.matchName(') >= 0,
  '未复用主包单一真源 member-search.matchName');
  p(S.fn.indexOf("/^\\d+$/.test(k)") >= 0, '缺纯数字学号尾号守卫');
  p(!/\b(wx\.|getApp\(|setStorage|getStorage|api\.)/.test(S.fn), '纯函数引入运行时依赖');
  p(js.indexOf("require('../utils/notice-ack-view')") >= 0 && js.indexOf('ackView.ackProgress(') >= 0 &&
    js.indexOf('ackView.searchAckPools(') >= 0, '通知页未调用回执展示真源');

  // ② 只读派生：绝不篡改真源与未读复制口径、不碰未读红点/onOpen/onAck/onResync
  const syncBody = (js.match(/_syncAckView\(\)\s*\{([\s\S]*?)\n  \}/) || [])[1] || '';
  p(syncBody.indexOf('ackView.ackProgress(') >= 0 && syncBody.indexOf('ackView.searchAckPools(') >= 0,
  '_syncAckView 未派生进度与跨池命中');
  p(!/ackDetailUnacked:\s*\[|ackDetailAcked:\s*\[/.test(syncBody), '_syncAckView 篡改了回执真源数组');
  p(js.indexOf('unreadCopy.buildUnreadCopy(this.data.ackDetailUnacked, this.data.ackDetailTitle)') >= 0,
  'onUnreadCopy 未读名单复制真源被改动');
  p(S.js.indexOf('静默降级：保留已有 ackList') >= 0 && js.indexOf('api.msgAckDetail(this._noticeArg(id), { toast: false })') >= 0,
  '接口失败静默降级被破坏');
  p(wxml.indexOf('catchtap="onUnreadCopy"') >= 0 && wxml.indexOf('wx:if="{{ackDetailCanCopy}}"') >= 0,
  '复制未读名单权限/防冒泡被破坏');
  // rework：仅完整回包才按双池渲染进度条，加载中/降级绝不误刷 100% 绿条
  p(wxml.indexOf('{{ackOverviewText}}') >= 0 &&
    wxml.indexOf('已读 {{ackDetailAcked.length}} / {{ackDetailAcked.length + ackDetailUnacked.length}} 人') < 0,
  '已读概览仍无条件按双池直算（加载中/降级误报 N/N）');
  p(wxml.indexOf('<view class="ad-progress" wx:if="{{ackDetailFull}}">') >= 0,
  '进度条未按 ackDetailFull 完整回包守卫');
  p(js.indexOf('ackDetailFull: false') >= 0 && js.indexOf('ackDetailLoading: false, ackDetailFull: true') >= 0 &&
    js.indexOf('const full = !!this.data.ackDetailFull;') >= 0 && syncBody.indexOf('const full = !!this.data.ackDetailFull;') >= 0,
  'ackDetailFull 加载完成标志未贯穿开/成功/降级/派生');
  p(wxml.indexOf('ad-pfill') >= 0 && wxml.indexOf('ad-search-input') >= 0 &&
    wxml.indexOf('catchtap="onAckSearchClear"') >= 0, '进度条/搜索框/一键清空入口缺失');
  p(js.indexOf('onAckSearchInput(e)') >= 0 && js.indexOf('onAckSearchClear()') >= 0, '搜索输入/清空 handler 缺失');
  p((js.match(/ackSearchKw: '', ackHasSearch: false/g) || []).length >= 4,
  '关弹层/换通知/切班/删通知未复位搜索态');
  const closeBody = (js.match(/onAckDetailClose\(\)\s*\{([\s\S]*?)\}/) || [])[1] || '';
  p(closeBody.indexOf("ackSearchKw: ''") >= 0, '关弹层未清搜索词');
  p(closeBody.indexOf('ackDetailFull: false') >= 0, '关弹层未复位 ackDetailFull');
  p(S.wxss.indexOf('var(--brand)') >= 0 && S.wxss.indexOf('var(--bg-fill)') >= 0, '进度条/搜索样式未用主题令牌');
  const pfill = (S.wxss.match(/\.ad-pfill\s*\{([\s\S]*?)\}/) || [])[1] || '';
  p(pfill.indexOf('var(--brand)') >= 0, '进度条填充未用主题令牌');
  p(!/AI|智能/.test(wxml + S.fn), '界面出现技术字眼');

  // ③ 行为回放：纯函数不变量
  const m = loadFn(S.fn);
  const zero = m.ackProgress(0, 0);
  p(zero.pct === 0 && zero.allRead === false && zero.text.indexOf('暂无回执数据') >= 0, '0 分母未兜底 0%');
  const full = m.ackProgress(3, 0);
  p(full.pct === 100 && full.allRead === true, '全读未标 100% / 绿标');
  p(m.ackProgress(1, 2).pct === 33 && m.ackProgress(2, 3).pct === 40, '整数百分比进度错误');
  p(m.ackProgress(3, -1).pct === 100, '负数未兜底');
  p(m.searchAckPools([{ name: '甲', seq: 1 }], [], '').hasKw === false, '空词应返回空命中');

  // 夹具严格对齐后端真实结构（cloudfunctions/media partitionAck 与 notice/index keyed
  // 仅产出 {name, seq, key}，不含 studentNo/seqText），杜绝虚构字段致门禁假绿（M2）。
  const unacked = [
    { name: '示例成员01', seq: 7, key: 'a0' },
    { name: '示例成员13', seq: 3, key: 'a1' }
  ];
  const acked = [
    { name: '陈熙', seq: 12, key: 'a0' },
    { name: '撒贝宁', seq: 5, key: 'a1' }
  ];
  const byPinyin = m.searchAckPools(unacked, acked, 'syl');
  p(byPinyin.count === 1 && byPinyin.hits[0].name === '示例成员01' && byPinyin.hits[0].badge === '未读',
  '拼音首字母 syl 未命中未读池示例成员01');
  const byPoly = m.searchAckPools(unacked, acked, 'cx');
  p(byPoly.count === 1 && byPoly.hits[0].name === '陈熙' && byPoly.hits[0].badge === '已读',
  '多音字 cx 未命中已读池陈熙');
  const byPoly2 = m.searchAckPools(unacked, acked, 'sbn');
  p(byPoly2.count === 1 && byPoly2.hits[0].name === '撒贝宁', '多音字 sbn 未命中已读池撒贝宁');
  const byCn = m.searchAckPools(unacked, acked, '孟');
  p(byCn.count === 1 && byCn.hits[0].name === '示例成员13' && byCn.hits[0].pool === 'unacked', '中文跨池检索错误');
  const byDigits = m.searchAckPools(unacked, acked, '07');
  p(byDigits.count === 1 && byDigits.hits[0].name === '示例成员01' && byDigits.hits[0].badge === '未读',
  '纯数字两位尾号 07 未命中（无 studentNo 真实后端结构）');
  // 两位补零串回放：01~09 命中 1~9 号，单数字 "0" 不误命中，两位 "07" 不误命中 70 号
  const byDigits03 = m.searchAckPools(unacked, acked, '03');
  p(byDigits03.count === 1 && byDigits03.hits[0].name === '示例成员13' && byDigits03.hits[0].pool === 'unacked',
  '两位尾号 03 未命中 3 号');
  const byDigits7 = m.searchAckPools(unacked, acked, '7');
  p(byDigits7.count === 1 && byDigits7.hits[0].name === '示例成员01', '单数字 7 未命中');
  const byDigit0 = m.searchAckPools(unacked, acked, '0');
  p(byDigit0.count === 0, '单数字 0 误命中 1~9 号补零串');
  const byDigits70 = m.searchAckPools([{ name: '七十号', seq: 70, key: 'a0' }], [], '07');
  p(byDigits70.count === 0, '两位尾号 07 误命中 70 号');
  const byMixed = m.searchAckPools(unacked, acked, '不存在2');
  p(byMixed.count === 0, '混合词「不存在2」抠数字误命中');
  const neither = m.searchAckPools(unacked, acked, 'z9');
  p(neither.count === 0, '混合词 z9 不应命中任何池');
  // 输入数组零变异
  const snapshot = JSON.stringify([unacked, acked]);
  m.searchAckPools(unacked, acked, '孟');
  p(JSON.stringify([unacked, acked]) === snapshot, 'searchAckPools 篡改了入参真源');

  // ④ 页面态回放：关弹层 / 清空搜索复位
  const { def, page } = loadPage(S, m);
  // rework：打开瞬间加载中（ackDetailFull=false）与降级（加载完但无未读名单）绝不刷 100% 绿条
  page.setData({
    ackDetailShow: true, ackDetailLoading: true, ackDetailFull: false,
    ackDetailUnacked: [], ackDetailAcked: acked, ackSearchKw: '', ackHasSearch: false
  });
  def._syncAckView.call(page);
  p(page.data.ackProgressPct === 0 && page.data.ackProgressAllRead === false &&
    page.data.ackProgressText.indexOf('加载中') >= 0 &&
    page.data.ackOverviewText.indexOf('100%') < 0, '回执加载中误刷 100% 绿条');
  page.setData({ ackDetailLoading: false, ackDetailFull: false });
  def._syncAckView.call(page);
  p(page.data.ackProgressPct === 0 && page.data.ackProgressAllRead === false &&
    page.data.ackProgressText.indexOf('未读名单暂未加载') >= 0 &&
    page.data.ackOverviewText.indexOf('100%') < 0, '接口降级缺未读名单误刷 100% 绿条');
  // 完整回包才按双池派生进度
  page.setData({ ackDetailFull: true, ackDetailUnacked: unacked, ackDetailAcked: acked,
    ackSearchKw: 'syl', ackHasSearch: true });
  def._syncAckView.call(page);
  p(page.data.ackProgressPct === 50 && page.data.ackProgressAllRead === false &&
    page.data.ackOverviewText === '已读 2 / 4 人' &&
    page.data.ackSearchCount === 1 && page.data.ackSearchHits[0].name === '示例成员01',
  '页面跨池派生回放错误');
  page.setData({ ackDetailUnacked: [], ackDetailAcked: acked, ackSearchKw: '' });
  def._syncAckView.call(page);
  p(page.data.ackProgressPct === 100 && page.data.ackProgressAllRead === true &&
    page.data.ackOverviewText === '已读 2 / 2 人', '完整全读回包未标 100% 绿标');
  def.onAckSearchClear.call(page);
  p(page.data.ackSearchKw === '' && page.data.ackHasSearch === false && page.data.ackSearchCount === 0,
  '一键清空搜索未复位');
  page.setData({ ackSearchKw: '孟', ackHasSearch: true, ackSearchHits: [{ name: '示例成员13' }] });
  def.onAckDetailClose.call(page);
  p(page.data.ackDetailShow === false && page.data.ackDetailFull === false &&
    page.data.ackSearchKw === '' && page.data.ackHasSearch === false &&
    page.data.ackSearchHits.length === 0, '关弹层未复位搜索态');

  return out;
}

const fails = judge(RAW);
if (fails.length) {
  console.error('[check-notice-ack-search] FAIL ' + fails.length + ':');
  fails.forEach((f) => console.error('  - ' + f));
  process.exit(1);
}

function mutate(name, patch) {
  const S = Object.assign({}, RAW);
  patch(S);
  let f;
  try { f = judge(S); } catch (e) { return; }
  if (!f.length) { console.error('[check-notice-ack-search] 变异未翻红: ' + name); process.exit(1); }
}
mutate('进度分母 0 未兜底', (S) => { S.fn = S.fn.replace('const pct = total ? Math.min(100, Math.floor((a * 100) / total)) : 0;', 'const pct = Math.floor((a * 100) / total);'); });
mutate('全读绿标恒 false', (S) => { S.fn = S.fn.replace('const allRead = total > 0 && a === total;', 'const allRead = false;'); });
mutate('复用 matchName 被改回 indexOf', (S) => { S.fn = S.fn.replace('if (ms.matchName(name, kw)) return true;', 'if (name.indexOf(kw) >= 0) return true;'); });
mutate('纯数字守卫被去掉', (S) => { S.fn = S.fn.replace('const digits = /^\\d+$/.test(k) ? k : \'\';', 'const digits = k;'); });
mutate('未读复制真源被改', (S) => { S.js = S.js.replace('unreadCopy.buildUnreadCopy(this.data.ackDetailUnacked, this.data.ackDetailTitle)', "'fixed'"); });
mutate('页面未调 notice-ack-view', (S) => { S.js = S.js.replace("require('../utils/notice-ack-view')", "require('../utils/_x')"); });
mutate('搜索清空改 bindtap', (S) => { S.wxml = S.wxml.replace('catchtap="onAckSearchClear"', 'bindtap="onAckSearchClear"'); });
mutate('关弹层未清搜索态', (S) => { S.js = S.js.replace("onAckDetailClose() { this.setData({ ackDetailShow: false, ackDetailCanCopy: false, ackDetailFull: false, ackSearchKw: '', ackHasSearch: false, ackSearchHits: [], ackSearchCount: 0 }); }", 'onAckDetailClose() { this.setData({ ackDetailShow: false, ackDetailCanCopy: false, ackDetailFull: false }); }'); });
mutate('进度条样式去令牌', (S) => { S.wxss = S.wxss.replace('background: var(--brand); transition: width 200ms ease;', 'background: #333;'); });
mutate('派生忽略加载完成标志', (S) => { S.js = S.js.replace('const full = !!this.data.ackDetailFull;', 'const full = true;'); });
mutate('成功回包未置 ackDetailFull', (S) => { S.js = S.js.replace('ackDetailLoading: false, ackDetailFull: true', 'ackDetailLoading: false'); });
mutate('进度条丢 ackDetailFull 守卫', (S) => { S.wxml = S.wxml.replace('<view class="ad-progress" wx:if="{{ackDetailFull}}">', '<view class="ad-progress">'); });
mutate('关弹层未复位 ackDetailFull', (S) => { S.js = S.js.replace('onAckDetailClose() { this.setData({ ackDetailShow: false, ackDetailCanCopy: false, ackDetailFull: false,', 'onAckDetailClose() { this.setData({ ackDetailShow: false, ackDetailCanCopy: false,'); });
mutate('两位补零串派生被去掉', (S) => { S.fn = S.fn.replace("if (seq.length === 1 && seq !== '0' && digits.length >= 2 && ('0' + seq).indexOf(digits) >= 0) return true;", ''); });
mutate('补零串丢 digits≥2 守卫', (S) => { S.fn = S.fn.replace('digits.length >= 2 && ', ''); });

console.log('[check-notice-ack-search] PASS — 静态断言 + 行为回放 + 15 组变异自证全绿');
