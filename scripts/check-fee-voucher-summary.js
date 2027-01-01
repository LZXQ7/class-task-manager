#!/usr/bin/env node
/**
 * 门禁：班费凭证快筛与整数分对账汇总（2026-12-16 方案3）
 * 静态接线 + 整数分回放 + 内存变异自证（M2）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const MONEY = read('miniprogram/pkg-affairs/utils/fee-money.js');
const PAGE_JS = read('miniprogram/pkg-affairs/fee/index.js');
const PAGE_WXML = read('miniprogram/pkg-affairs/fee/index.wxml');

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const check = (c, m) => { if (c) ok(m); else bad(m); };
const load = (src) => {
  const sandbox = { module: { exports: {} }, require() { return {}; }, console, wx: {} };
  vm.runInNewContext(src, sandbox, { filename: 'fee-money.js' });
  return sandbox.module.exports;
};
const m = load(MONEY);

console.log('===== check-fee-voucher-summary：班费凭证快筛与汇总 =====');

/* ① 静态接线 */
check(/require\('\.\.\/utils\/fee-money'\)/.test(PAGE_JS), '班费页引用 pkg-affairs 真源（不在 utils 新建副本）');
check(typeof m.reconcileSummary === 'function' && typeof m.voucherSummary === 'function' && typeof m.hasVoucher === 'function',
  '真源导出对账/凭证纯函数');
check(/feeMoney\.reconcileSummary\(fund\)/.test(PAGE_JS) && /feeMoney\.voucherSummary\(/.test(PAGE_JS),
  '页面两处复用真源（refresh + 复制汇总）');
check(/_deriveGroups\(records, keyword, voucher\)/.test(PAGE_JS), '_deriveGroups 第三参兼容旧二参签名');
check(/feeVoucher:\s*'all'/.test(PAGE_JS) && /feeVoucherItems:/.test(PAGE_JS), '凭证筛选初值与胶囊配置');
check(/onFeeVoucher\(e\)/.test(PAGE_JS) && /catchtap="onFeeVoucher"/.test(PAGE_WXML), '凭证胶囊 handler 与 WXML 接线');
check(/data-key="\{\{item\.key\}\}"/.test(PAGE_WXML)
  && ['all', 'with', 'without'].every(k => new RegExp("key: '" + k + "'").test(PAGE_JS)),
  'WXML 筛选胶囊与三种 scope 配置齐全');
check(/onFeeCopySummary\(\)/.test(PAGE_JS) && /catchtap="onFeeCopySummary"/.test(PAGE_WXML), '复制汇总按钮接线');
check(/onFeeClassPick[\s\S]{0,600}feeVoucher: 'all'/.test(PAGE_JS), '切班复位凭证筛选');
check(/onTypeSwitch[\s\S]{0,400}feeVoucher: 'all'/.test(PAGE_JS), '切班费/团费复位凭证筛选');
check(/if \(this\.data\.feeSearch \|\| String\(this\.data\.feeVoucher \|\| 'all'\) !== 'all'\) return;/.test(PAGE_JS),
  '凭证/搜索态点月头不回写折叠态');

/* ② 整数分对账回放 */
check(m.toCents(0.1) + m.toCents(0.2) === 30, '整数分杜绝 0.1+0.2 浮点漂移');
const fund = { total: 100, expenseTotal: 30.5, balance: 69.5 };
const rec = m.reconcileSummary(fund);
check(rec.incomeText === '100' && rec.expenseText === '30.5' && rec.balanceText === '69.5',
  '全期对账金额按 moneyText 去尾零');
check(/总收入 ¥100/.test(rec.text) && /总支出 ¥30\.5/.test(rec.text) && /结余 ¥69\.5/.test(rec.text),
  '对账文案含收入/支出/结余');

/* ③ 凭证筛选回放 */
const records = [
  { amount: 10, images: ['a'] },
  { amount: 20, images: [] },
  { amount: 30, images: ['b', 'c'] }
];
const all = m.voucherSummary(records, 'all');
const withV = m.voucherSummary(records, 'with');
const withoutV = m.voucherSummary(records, 'without');
check(all.count === 3 && all.amountText === '60' && all.withVoucher === 2 && all.withoutVoucher === 1,
  '全部：笔数/金额/有无凭证数一致');
check(withV.count === 2 && withV.amountText === '40' && withV.withoutVoucher === 0, '有凭证：只收带图记录');
check(withoutV.count === 1 && withoutV.amountText === '20', '无凭证：只收无图记录');
check(!/undefined|NaN/.test(all.text + withV.text + withoutV.text), '摘要无 undefined/NaN');

/* ④ 变异自证 */
function mutate(name, src, judge) {
  if (judge(src)) ok('变异被抓：' + name); else bad('变异「' + name + '」漏放（假绿）');
}
mutate('toCents 改成浮点乘法',
  MONEY.replace('return Number.isFinite(n) ? Math.round(n * 100) : 0;', 'return Number.isFinite(n) ? n * 100 : 0;'),
  (v) => load(v).toCents(0.29) !== 29);
mutate('凭证筛选忽略 filter',
  MONEY.replace("f === 'with' ? hasVoucher(r) : (f === 'without' ? !hasVoucher(r) : true)", 'true'),
  (v) => load(v).voucherSummary(records, 'with').count === 3);
mutate('切班不再复位凭证筛选',
  PAGE_JS.replace("this.setData({ feeViewClassId: id, feeMonthOpen: {}, feeVoucher: 'all', feeViewMode: 'month', feeAmountRank: false, feeSearch: '' });", "this.setData({ feeViewClassId: id, feeMonthOpen: {} });"),
  (v) => !/onFeeClassPick[\s\S]{0,600}feeVoucher: 'all'/.test(v));
mutate('复制汇总按钮被删',
  PAGE_WXML.replace('catchtap="onFeeCopySummary"', 'catchtap="onFeeCopySummaryGone"'),
  (v) => !/catchtap="onFeeCopySummary"/.test(v));

if (failed) { console.log('[FAIL] 班费凭证汇总门禁未通过：' + failed + ' 项'); process.exit(1); }
console.log('[PASS] 班费凭证汇总门禁 静态 + 回放 + 变异自证 全部通过');
