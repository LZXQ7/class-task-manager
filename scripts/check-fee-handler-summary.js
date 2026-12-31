#!/usr/bin/env node
/**
 * 门禁：班费按经手人汇总（2026-12-19 方案②）
 * ============================================================
 * 静态锁住：整数分真源 byHandlerSummary 导出，_refreshGroups 从月度分组已筛记录派生（不重写筛选）；
 *   按月/按人胶囊与切班/切类型复位齐全，wxml 只读绑定汇总行与占比。
 * 行为回放：真跑纯函数（按人聚合 / 合计=明细合计 / 占比除零 / 空数据 / 负数 / 不污染入参）。
 * 变异自证：改坏任一关键锚点必须翻红（M2）。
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
function methodBody(src, name) {
  const m = new RegExp(name + '\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n  \\}').exec(src);
  return m ? m[1] : '';
}
function evalModule(src) {
  const box = { module: { exports: {} }, exports: {} };
  new Function('module', 'exports', src)(box.module, box.exports);
  return box.module.exports;
}

function fails(S) {
  const out = [];
  const need = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js);

  need(S.money.indexOf('function byHandlerSummary(records)') >= 0, '缺 byHandlerSummary 单一真源');
  need(/module\.exports[\s\S]{0,300}byHandlerSummary/.test(S.money), 'byHandlerSummary 未导出');
  need(js.indexOf('feeMoney.byHandlerSummary(matched)') >= 0, '_refreshGroups 未派生按人汇总');
  need(js.indexOf('(g.records || []).forEach((r) => matched.push(r));') >= 0, '按人汇总未复用月度分组已筛记录（M1）');
  need(js.indexOf("feeViewMode: 'month'") >= 0 && js.indexOf("feeViewItems: [{ key: 'month', text: '按月' }, { key: 'handler', text: '按人' }]") >= 0,
    '缺按月/按人视图初值与胶囊配置');
  need(js.indexOf('onFeeViewSwitch(e)') >= 0
    && js.indexOf('e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key') >= 0,
    '胶囊切换处理器未读 currentTarget.dataset.key');
  need(js.indexOf('e && e.detail && e.detail.key') < 0, '胶囊切换残留读 detail.key（原生 tap 无此字段，M3）');
  need((js.match(/feeViewMode: 'month'/g) || []).length >= 3, '切班/切类型未复位按月视图（防串）');
  // 2026-12-26：钻取新增的 feeViewMode: 'month' 不得掩盖切班/切类型复位丢失（M2 防假绿，断言只增不减）
  need(/onFeeClassPick[\s\S]{0,400}feeViewMode: 'month'/.test(js)
    && /onTypeSwitch[\s\S]{0,400}feeViewMode: 'month'/.test(js),
    '切班/切类型复位按月视图被钻取新增遮蔽（M2）');
  need(S.wxml.indexOf('catchtap="onFeeViewSwitch"') >= 0, 'wxml 未绑定按月/按人胶囊');
  need(S.wxml.indexOf("feeViewMode === 'month'") >= 0 && S.wxml.indexOf('<block wx:else>') >= 0, '月度/按人视图未互斥切换');
  need(S.wxml.indexOf('wx:for="{{feeHandler.rows}}"') >= 0 && S.wxml.indexOf('占比 {{item.pctText}}') >= 0, 'wxml 未绑定汇总行与占比');
  need(S.wxml.indexOf('¥{{feeHandler.totalText}}') >= 0, 'wxml 未绑定汇总合计');
  need(/\.fee-handler-row\s*\{/.test(S.wxss) && /var\(--fill-soft\)/.test(S.wxss), '缺汇总行样式或主题令牌');
  need(js.indexOf('feeGroups: view') >= 0 && js.indexOf('feeMatchCount: count') >= 0, '既有月度分组断言被破坏');

  // 行为回放（真跑纯函数）
  const m = evalModule(S.money);
  if (typeof m.byHandlerSummary !== 'function') {
    out.push('真源未导出可调用的 byHandlerSummary');
    return out;
  }
  const records = [
    { operatorName: '张三', amount: 60.10 },
    { operatorName: '李四', amount: 40 },
    { operatorName: '张三', amount: 10 },
    { operatorName: '王五', amount: 0 },
    { operatorName: '', amount: 5 }
  ];
  const sum = m.byHandlerSummary(records);
  need(sum.totalCents === 11510 && sum.totalText === '115.1', '整数分合计错误（浮点漂移）');
  need(sum.totalCount === 5, '合计笔数错误');
  need(sum.rows.length === 4 && sum.rows[0].name === '张三' && sum.rows[0].cents === 7010 && sum.rows[0].count === 2,
    '按人聚合 / 排序错误');
  need(sum.rows[2].name === '未填经手人' && sum.rows[2].cents === 500, '空经手人未归入未填经手人');
  const rowSum = sum.rows.reduce((v, r) => v + r.cents, 0);
  need(rowSum === sum.totalCents, '按人合计 ≠ 明细合计（整数分不变量）');
  need(sum.rows[0].pct === 61 && sum.rows[1].pct === 35 && sum.rows[2].pct === 4 && sum.rows[3].pct === 0,
    '占比按整数分计算错误');
  const empty = m.byHandlerSummary([]);
  need(empty.totalCents === 0 && empty.rows.length === 0 && empty.totalText === '0', '空数据应安全返回零值（M3）');
  const zero = m.byHandlerSummary([{ operatorName: '甲', amount: 10 }, { operatorName: '乙', amount: -10 }]);
  need(zero.totalCents === 0 && zero.rows.every(r => r.pct === 0), '占比除零保护失败（M5）');
  need(records[0].pct === undefined && sum.rows[0] !== records[0], '派生污染了输入真源（应返回新数组）');

  // 行为回放（原生 view tap：detail 只有 x/y，必须读 currentTarget.dataset.key，真跑方法体）
  const viewBody = methodBody(js, 'onFeeViewSwitch');
  need(!!viewBody, '缺 onFeeViewSwitch 方法体（无法回放）');
  if (viewBody) {
    const c = {
      data: { feeViewMode: 'month' },
      _clearMiniFocus() { this.setData({ feeMiniFocusKey: '' }); },
      setData: (patch) => { Object.keys(patch).forEach(k => { c.data[k] = patch[k]; }); }
    };
    const tap = { detail: { x: 120, y: 340 }, currentTarget: { dataset: { key: 'handler' } } };
    new Function('e', viewBody).call(c, tap);
    need(c.data.feeViewMode === 'handler', '原生 view tap 未切到「按人」视图');
    const tapBack = { detail: { x: 60, y: 200 }, currentTarget: { dataset: { key: 'month' } } };
    new Function('e', viewBody).call(c, tapBack);
    need(c.data.feeViewMode === 'month', '原生 view tap 未切回「按月」视图');
    const tapBad = { detail: { x: 1, y: 1 }, currentTarget: { dataset: { key: 'evil' } } };
    new Function('e', viewBody).call(c, tapBad);
    need(c.data.feeViewMode === 'month', '非法 key 应被忽略');
  }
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
variant('真源不再导出按人汇总', V => { V.money = V.money.replace('byHandlerSummary, handlerCopyText', 'handlerCopyText'); });
variant('页面不再派生按人汇总', V => { V.js = V.js.replace('feeMoney.byHandlerSummary(matched)', '[]'); });
variant('不再复用已筛记录', V => { V.js = V.js.replace('(g.records || []).forEach((r) => matched.push(r));', 'void g;'); });
variant('切班不再复位按月视图', V => { V.js = V.js.replace("feeVoucher: 'all', feeViewMode: 'month', feeAmountRank: false });", "feeVoucher: 'all' });"); });
variant('胶囊未绑定切换处理器', V => { V.wxml = V.wxml.replace('catchtap="onFeeViewSwitch"', 'catchtap="onFeeViewSwitchGone"'); });
variant('汇总行未绑定占比', V => { V.wxml = V.wxml.replace('占比 {{item.pctText}}', ''); });
variant('汇总合计被删', V => { V.wxml = V.wxml.replace(/¥\{\{feeHandler\.totalText\}\}/g, ''); });
variant('占比除零保护被绕过', V => { V.money = V.money.replace('totalCents > 0 ? Math.round(r.cents / totalCents * 100) : 0', 'rows.length > 0 ? Math.round(r.cents / totalCents * 100) : 0'); });
variant('胶囊改回读 detail.key', V => { V.js = V.js.replace('e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key', 'e && e.detail && e.detail.key'); });

console.log('变异自证：' + caught + '/9 抓到');
if (base.length || caught !== 9) { console.log('[FAIL] 班费按人汇总门禁未通过'); process.exit(1); }
console.log('[PASS] 班费按人汇总门禁 静态 + 行为回放 + 变异自证 全部通过');
