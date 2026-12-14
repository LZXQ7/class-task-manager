#!/usr/bin/env node
/**
 * 门禁：我的页值日全览与直达详情（2026-12-14 三项体验优化之一，纯前端）
 * ============================================================
 * 静态锁住：第一格「本学期」type=all 入口、dutyMyList({type}) 复用、duty-sheet 注册与
 * bind:changed、列表关+详情开同一条 setData、changed 后置 dutyDirty 并刷新 mine、
 * sheetShow 纳入页面滚动锁；不动 st-1~st-5 与 reward。
 * 行为回放：真跑 onDutyRowTap / onSheetChanged 方法体（沙盒 this）；
 * 变异自证：改坏任一关键锚点必须翻红（M2 假绿防护）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const P = {
  js: 'miniprogram/pages/mine/index.js',
  json: 'miniprogram/pages/mine/index.json',
  wxml: 'miniprogram/pages/mine/index.wxml'
};
const load = () => { const o = {}; Object.keys(P).forEach(k => { o[k] = read(P[k]); }); return o; };
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
const stripWxml = (s) => s.replace(/<!--[\s\S]*?-->/g, '');

function methodBody(src, name) {
  const re = new RegExp('\\b' + name + '\\([^)]*\\)\\s*\\{');
  const m = re.exec(src);
  if (!m) return null;
  const i = src.indexOf('{', m.index);
  let d = 0;
  for (let k = i; k < src.length; k += 1) {
    if (src[k] === '{') d += 1;
    else if (src[k] === '}') { d -= 1; if (!d) return src.slice(i + 1, k); }
  }
  return null;
}

function fails(S) {
  const out = [];
  const need = (cond, msg) => { if (!cond) out.push(msg); };
  const js = stripJs(S.js);
  const wxml = stripWxml(S.wxml);

  need(js.indexOf('onShowDutyList(e)') >= 0, '缺 onShowDutyList');
  need(js.indexOf("type === 'all' ? '本学期值日'") >= 0, 'all 类型缺全览标题口径');
  need(js.indexOf('api.dutyMyList({ type }') >= 0, '未复用 dutyMyList({type})');
  need(js.indexOf('onDutyRowTap(e)') >= 0, '缺条目点击 handler');
  need(js.indexOf('dutyDirty = true') >= 0 && js.indexOf('this.load(true)') >= 0, 'changed 后置位 dutyDirty 并刷新');
  need(S.json.indexOf('"duty-sheet"') >= 0, 'mine/index.json 未注册 duty-sheet');

  need(/data-type="all"[^>]*bindtap="onShowDutyList"|bindtap="onShowDutyList"[^>]*data-type="all"/.test(wxml), '第一格未见 type=all 入口');
  need(pageMetaHas(wxml, 'sheetShow'), 'sheetShow 未进 page-meta 滚动锁');
  need(/<duty-sheet[\s\S]*?duty-id="\{\{sheetDutyId\}\}"[\s\S]*?bind:changed="onSheetChanged"/.test(wxml), 'wxml 缺 duty-sheet 绑定 changed');
  need(/class="dl-item"[^>]*bindtap="onDutyRowTap"/.test(wxml), '列表条目未接 onDutyRowTap');
  need(wxml.indexOf('st-item st-2') >= 0, '统计卡 st-2 锚点丢失（不得动 st-1~st-5）');

  // 行为回放 ①：onDutyRowTap 必须关列表 + 开详情在同一条 setData
  const tap = methodBody(S.js, 'onDutyRowTap');
  need(!!tap, 'onDutyRowTap 方法体抽不到');
  if (tap) {
    let patches = [];
    const self = { setData: (p) => { patches.push(p); } };
    const fn = new Function('return function(e){' + tap + '\n};')();
    fn.call(self, { currentTarget: { dataset: { id: '42' } } });
    need(patches.length === 1, 'onDutyRowTap 不是单条 setData（两弹层会叠）');
    const p = patches[0] || {};
    need(p.dutyListShow === false && p.sheetShow === true && p.sheetDutyId === 42, '关列表/开详情参数错误');
  }

  // 行为回放 ②：onSheetChanged 置 dutyDirty 并 load(true)
  const chg = methodBody(S.js, 'onSheetChanged');
  need(!!chg, 'onSheetChanged 方法体抽不到');
  if (chg) {
    const calls = [];
    const app = { globalData: {} };
    const self = { load: (f) => { calls.push(f); } };
    const fn = new Function('getApp', 'return function(){' + chg + '\n};')(() => app);
    fn.call(self);
    need(app.globalData.dutyDirty === true, 'changed 未置 dutyDirty=true');
    need(calls.length === 1 && calls[0] === true, 'changed 未以 force=true 刷新 mine');
  }
  return out;
}

function pageMetaHas(wxml, flag) {
  const m = /<page-meta[^>]*page-style="([^"]*)"/.exec(wxml);
  return !!m && m[1].indexOf(flag) >= 0;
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
variant('第一格去掉 type=all', (V) => { V.wxml = V.wxml.replace('bindtap="onShowDutyList" data-type="all"', 'bindtap="onShowDutyList"'); });
variant('写死 type=pending', (V) => { V.js = V.js.replace('api.dutyMyList({ type }', "api.dutyMyList({ type: 'pending' }"); });
variant('撤销 duty-sheet 注册', (V) => { V.json = V.json.replace('\n    "duty-sheet": "../../components/duty-sheet/index",', ''); });
variant('关列表与开详情拆两条 setData', (V) => { V.js = V.js.replace('this.setData({ dutyListShow: false, sheetShow: true, sheetDutyId: id });', 'this.setData({ dutyListShow: false }); this.setData({ sheetShow: true, sheetDutyId: id });'); });
variant('changed 不置 dutyDirty', (V) => { V.js = V.js.replace('if (app && app.globalData) app.globalData.dutyDirty = true;', 'if (app && app.globalData) app.globalData.dutyDirty = false;'); });
variant('sheetShow 漏进滚动锁', (V) => { V.wxml = V.wxml.replace('dutyListShow || sheetShow ||', 'dutyListShow ||'); });
variant('去掉 bind:changed', (V) => { V.wxml = V.wxml.replace('bind:changed="onSheetChanged"', ''); });

console.log('变异自证：' + caught + '/7 抓到');
if (base.length || caught !== 7) { console.log('[FAIL] 我的页值日全览门禁未通过'); process.exit(1); }
console.log('[PASS] 我的页值日全览门禁 静态 + 行为回放 + 变异自证 全部通过');
