#!/usr/bin/env node
/**
 * 门禁：班费余额预扣预览 + 常用备注胶囊 + 搜索清空（2026-12-14 三项体验优化之一）
 * ============================================================
 * 静态锁住：fee-money 单一真源被页面 require 并在金额输入/切班切经费处重算、预览仅表单态展示、
 * 超支不阻断保存、胶囊点击回填、搜索清空恢复折叠态。
 * 行为回放：真跑 toCents / previewBalance / topNotes（整数分、编辑态回补、去重上限）；
 * 变异自证：改坏任一关键锚点必须翻红（M2 假绿防护）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const P = {
  money: 'miniprogram/pkg-affairs/utils/fee-money.js',
  js: 'miniprogram/pkg-affairs/fee/index.js',
  wxml: 'miniprogram/pkg-affairs/fee/index.wxml'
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
  const need = (cond, msg) => { if (!cond) out.push(msg); };
  const js = stripJs(S.js);
  const wxml = S.wxml;

  need(S.money.indexOf('function toCents(') >= 0 && S.money.indexOf('function previewBalance(') >= 0 && S.money.indexOf('function topNotes(') >= 0,
    'fee-money 单一真源函数不齐全');
  need(!/\b(wx\.|require\(|api\.)/.test(S.money), 'fee-money 引入运行时依赖/写接口（应为纯函数）');
  need(js.indexOf("require('../utils/fee-money')") >= 0, 'fee 页未 require fee-money');
  need(js.indexOf('feeMoney.previewBalance(') >= 0 && js.indexOf('feeMoney.topNotes(') >= 0, '页面未用真源算预览/胶囊');
  need(js.indexOf('_refreshPreview()') >= 0 && js.indexOf('onFeeSearchClear()') >= 0 && js.indexOf('onFeeNoteTap(e)') >= 0,
    '预览刷新/搜索清空/胶囊点击 handler 缺失');
  need(js.indexOf("this.setData({ feeAmount: String(e.detail.value || '') }, () => this._refreshPreview())") >= 0,
    '金额输入未触发预扣重算');
  need(wxml.indexOf("feeView === 'form' && feeAmount && feePreview") >= 0, '预扣预览未限定表单态且有金额');
  need(wxml.indexOf('fee-preview {{feePreview.over') >= 0, '超支预览未给温和警示态');
  need(!/disabled/.test(wxml.slice(wxml.indexOf('fee-preview'), wxml.indexOf('fee-preview') + 400)), '超支预览处误加阻断/disabled');
  need(wxml.indexOf('catchtap="onFeeSearchClear"') >= 0, '搜索清空未接 catchtap');
  need(wxml.indexOf('bindtap="onFeeNoteTap"') >= 0 && wxml.indexOf('data-note="{{item}}"') >= 0, '备注胶囊未接回填');

  // 行为回放：真跑纯函数
  const m = evalModule(S.money);
  need(m.toCents(0.29) === 29, '元转分发生浮点漂移（非四舍五入到分）');
  const fund = { balance: 100, total: 200, records: [{ id: 7, amount: 20, note: '卫生工具' }] };
  const p1 = m.previewBalance(fund, '30', 0);
  need(p1.cents === 7000 && p1.text === '70' && !p1.over, '新建态预扣余额错误');
  const p2 = m.previewBalance(fund, '30', 7);
  need(p2.cents === 9000 && p2.text === '90' && p2.oldCents === 2000, '编辑态未回补原金额差额');
  const p3 = m.previewBalance(fund, '150', 0);
  need(p3.cents === -5000 && p3.over === true && p3.text === '-50', '超支预览错误（应仅警示不抛错）');
  const notes = m.topNotes([
    { note: '卫生工具' }, { note: '打印资料' }, { note: '卫生工具' }, { note: '' }, { note: '  其他  ' }
  ], 6);
  need(notes[0] === '卫生工具', '高频备注未优先');
  need(notes.indexOf('') < 0 && notes.indexOf('其他') >= 0, '空备注未剔除或 trim 去重失效');
  need(new Set(notes).size === notes.length && notes.length <= 6, '胶囊未去重或超上限');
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
variant('元转分改 floor（浮点漂移）', (V) => { V.money = V.money.replace('Math.round(n * 100)', 'Math.floor(n * 100)'); });
variant('编辑态不回补原金额', (V) => { V.money = V.money.replace('const cents = balance - draftCents + oldCents;', 'const cents = balance - draftCents;'); });
variant('胶囊不去重（空词混入）', (V) => { V.money = V.money.replace('const out = ranked.slice(0, cap);', "const out = list.map(r => String((r && r.note) || ''));"); });
variant('金额输入不触发预览重算', (V) => { V.js = V.js.replace("this.setData({ feeAmount: String(e.detail.value || '') }, () => this._refreshPreview())", "this.setData({ feeAmount: String(e.detail.value || '') })"); });
variant('搜索清空 handler 被删', (V) => { V.js = V.js.replace('onFeeSearchClear()', 'onFeeSearchGone()'); });
variant('胶囊点击不回填', (V) => { V.wxml = V.wxml.replace('bindtap="onFeeNoteTap"', ''); });
variant('预览不再限定表单态', (V) => { V.wxml = V.wxml.replace("feeView === 'form' && feeAmount && feePreview", 'feePreview'); });

console.log('变异自证：' + caught + '/7 抓到');
if (base.length || caught !== 7) { console.log('[FAIL] 班费金额门禁未通过'); process.exit(1); }
console.log('[PASS] 班费金额门禁 静态 + 行为回放 + 变异自证 全部通过');
