#!/usr/bin/env node
/**
 * 门禁：班费近 3 月消费迷你柱 + 最大单笔角标（2026-12-18 方案②）
 * ============================================================
 * 静态锁住：整数分真源在 fee-money 中导出、页面 _refreshGroups 只派生不回写折叠/搜索态、
 *   余额卡下有柱与角标渲染、样式走语义色令牌。
 * 行为回放：真跑 recentSpendBars / bigSpendBadge（整数分聚合、近 3 月截断、最大单笔、空态）。
 * 变异自证：改坏任一关键锚点必须翻红（M2/M5）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const P = {
  money: 'miniprogram/pkg-affairs/utils/fee-money.js',
  js: 'miniprogram/pkg-affairs/fee/index.js',
  wxml: 'miniprogram/pkg-affairs/fee/index.wxml',
  wxss: 'miniprogram/pkg-affairs/fee/index.wxss'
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

  need(S.money.indexOf('function recentSpendBars(records, limit)') >= 0 && S.money.indexOf('function bigSpendBadge(records)') >= 0,
    'fee-money 缺近 3 月柱 / 最大单笔真源');
  need(!/\b(wx\.|require\(|api\.|getApp\()/.test(S.money), '金额真源引入运行时依赖（应为纯函数）');
  need(/module\.exports[\s\S]{0,400}recentSpendBars[\s\S]{0,200}bigSpendBadge/.test(S.money), '两个新函数未导出');
  need(js.indexOf('feeMoney.recentSpendBars(fund.records, 3)') >= 0 && js.indexOf('feeMoney.bigSpendBadge(fund.records)') >= 0,
    '页面未用真源派生柱与角标');
  need(js.indexOf('feeMiniBars: []') >= 0 && js.indexOf('feeBigBadge: null') >= 0, 'data 缺展示字段初值');
  need(!/patch\.feeMonthOpen\s*=\s*\{\s*\}/.test(js), '派生柱时回写了折叠态真源（M5）');
  need(S.wxml.indexOf('wx:if="{{feeMiniBars.length}}"') >= 0 && S.wxml.indexOf('wx:for="{{feeMiniBars}}"') >= 0
    && S.wxml.indexOf('feeBigBadge.text') >= 0, '余额卡下未渲染迷你柱 / 角标');
  need(/\.fee-mini-bars\s*\{/.test(S.wxss) && /\.fee-mini-fill\s*\{/.test(S.wxss), '缺迷你柱样式');

  // 行为回放
  const m = evalModule(S.money);
  if (typeof m.recentSpendBars !== 'function' || typeof m.bigSpendBadge !== 'function') {
    out.push('真源未导出可调用的 recentSpendBars / bigSpendBadge');
    return out;
  }
  const recs = [
    { createdAt: '2026-12-05', amount: 0.1 },
    { createdAt: '2026-12-18', amount: 0.2 },
    { createdAt: '2026-11-09', amount: 45 },
    { createdAt: '2026-10-01', amount: 10 },
    { createdAt: '2026-09-30', amount: 88 },
    { createdAt: 'bad-date', amount: 999 }
  ];
  const bars = m.recentSpendBars(recs, 3);
  need(bars.length === 3 && bars[0].key === '2026-12' && bars[1].key === '2026-11' && bars[2].key === '2026-10',
    '近 3 月截断/排序错误');
  need(bars[0].cents === 30 && bars[0].text === '0.3', '整数分聚合失效（0.1+0.2 应为 0.3）');
  need(bars[0].heightPct === 8 && bars[1].heightPct === 100 && bars[2].heightPct === 22,
    '柱高归一/最小可见高度异常');
  need(m.recentSpendBars(recs, 99).length === 4, 'limit 未夹紧到有效月份数（或非法日期未跳过）');
  need(m.recentSpendBars([], 3).length === 0, '空记录应无柱');
  const badge = m.bigSpendBadge(recs);
  need(badge && badge.cents === 99900 && badge.text === '999', '最大单笔角标取错（应取 999 元整数分）');
  need(m.bigSpendBadge([]) === null && m.bigSpendBadge([{ amount: 0 }]) === null, '无正金额时角标应不显示');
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
variant('柱函数不再导出', V => { V.money = V.money.replace(', recentSpendBars, bigSpendBadge', ''); });
variant('金额改浮点直加（漂移）', V => { V.money = V.money.replace('b.cents += toCents(r && r.amount);', 'b.cents += Number(r && r.amount) || 0;'); });
variant('近 3 月不截断', V => { V.money = V.money.replace('const picked = bars.slice(0, n);', 'const picked = bars;'); });
variant('最大单笔改首笔', V => { V.money = V.money.replace('if (cents > 0 && (!top || cents > top.cents))', 'if (cents > 0 && !top)'); });
variant('页面不再派生柱', V => { V.js = V.js.replace('feeMoney.recentSpendBars(fund.records, 3)', '[]'); });
variant('页面不再派生角标', V => { V.js = V.js.replace('feeMoney.bigSpendBadge(fund.records)', 'null'); });
variant('wxml 柱循环被删', V => { V.wxml = V.wxml.replace('wx:for="{{feeMiniBars}}"', ''); });
variant('柱样式被删', V => { V.wxss = V.wxss.replace('.fee-mini-fill {', '.fee-mini-fill-off {'); });

console.log('变异自证：' + caught + '/8 抓到');
if (base.length || caught !== 8) { console.log('[FAIL] 班费趋势门禁未通过'); process.exit(1); }
console.log('[PASS] 班费趋势门禁 静态 + 行为回放 + 变异自证 全部通过');
