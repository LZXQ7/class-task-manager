#!/usr/bin/env node
/**
 * 门禁：班费「迷你柱钻取 + 最大单笔钻取 + 大额排行脱敏复制」（2026-12-26 方案2）
 * ------------------------------------------------------------
 * 静态锁 + 纯函数真源回放 + 页面方法体回放 + 内存变异自证（M2/M5）：
 *  ① sortByAmountDesc 整数分降序、时间倒序、id 稳排，附 rank/pct/pctText，分母 0 兜底 0%；
 *  ② filteredDetailCopyText 复用 maskDigits 6+ 位打码、整数分合计守恒、空明细返回空串；
 *  ③ 迷你柱 / 最大单笔 / 按金额排序 / 复制当前明细 catchtap 接线，切班/切按人复位；
 *  ④ 钻取只改展示态与视图模式，不污染 feeClass/feeMonthOpen 筛选态折叠守卫与 onSaveAll 保存集合。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (t) => String(t || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const stripWxml = (t) => String(t || '').replace(/<!--[\s\S]*?-->/g, '');

const REL = {
  js: 'miniprogram/pkg-affairs/fee/index.js',
  wxml: 'miniprogram/pkg-affairs/fee/index.wxml',
  money: 'miniprogram/pkg-affairs/utils/fee-money.js'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function methodBody(src, name) {
  const m = new RegExp('\\b' + name + '\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n  \\}').exec(src);
  return m ? m[1] : '';
}
function loadMoney(src) {
  const box = { module: { exports: {} }, exports: {} };
  new Function('module', 'exports', src)(box.module, box.exports);
  return box.module.exports;
}

function audit(S) {
  const out = [];
  const ck = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js);
  const wxml = stripWxml(S.wxml);

  /* ---- 静态接线 ---- */
  ck(/feeAmountRank: false/.test(js) && /feeRankedRows: \[\]/.test(js), '排行态初值缺失');
  ck(/feeMiniFocusKey: ''/.test(js), '迷你柱聚焦态初值缺失');
  ck(/feeRankedRows: feeMoney\.sortByAmountDesc\(matched\)/.test(js), '_refreshGroups 未接金额排行真源');
  ck(/catchtap="onFeeMiniBarTap"/.test(wxml) && /data-key="\{\{item\.key\}\}"/.test(wxml), '迷你柱钻取未接线');
  ck(/feeMiniFocusKey === item\.key \? 'focus' : ''/.test(wxml), '迷你柱聚焦态未同步进 data 做高亮');
  ck(/id="fee-m-\{\{grp\.key\}\}"/.test(wxml), '.fee-month 未挂 id=\'fee-m-{{grp.key}}\' 供精确定位');
  ck(/catchtap="onFeeBigBadgeTap"/.test(wxml), '最大单笔钻取未接线');
  ck(/catchtap="onFeeAmountRankTap"/.test(wxml) && /catchtap="onFeeRankCopy"/.test(wxml), '排行开关/复制明细未接线');
  ck(/wx:for="\{\{feeRankedRows\}\}"/.test(wxml) && /r\.rank/.test(wxml) && /r\.pctText/.test(wxml), '排行列表未绑定排序/占比');
  ck(/feeViewMode === 'month'/.test(wxml) && /<block wx:else>/.test(wxml), '月度/按人视图结构被破坏');
  ck(/feeViewItems: \[\{ key: 'month', text: '按月' \}, \{ key: 'handler', text: '按人' \}\]/.test(js),
    '按月/按人两项视图被破坏');
  ck(/onFeeClassPick[\s\S]{0,400}feeAmountRank: false/.test(js) && /onTypeSwitch[\s\S]{0,400}feeAmountRank: false/.test(js),
    '切班/切类型未复位排行');
  ck(/feeAmountRank: key === 'month' \? this\.data\.feeAmountRank : false/.test(js), '切按人未关闭排行');
  const clearFocus = methodBody(js, '_clearMiniFocus');
  ck(!!clearFocus && /_miniFocusKey = ''/.test(clearFocus) && /feeMiniFocusKey: ''/.test(clearFocus),
    '缺 _clearMiniFocus 单一真源复位');
  ['onFeeViewSwitch', 'onFeeClassPick', 'onTypeSwitch', 'onFeeSearchInput', 'onFeeSearchClear', 'onFeeVoucher', 'onFeeBigBadgeTap', 'onFeeAmountRankTap']
    .forEach((fn) => {
      const b = methodBody(js, fn);
      ck(!!b && /this\._clearMiniFocus\(\)/.test(b), fn + ' 未复位迷你柱聚焦态');
    });

  const mini = methodBody(js, 'onFeeMiniBarTap');
  ck(!!mini && /feeMonthOpen: openMap/.test(mini) && /wx\.pageScrollTo/.test(mini), '迷你柱钻取未展开对应月并定位');
  ck(!!mini && /selector: '#fee-m-' \+ key/.test(mini), '迷你柱未精确定位到目标月（通用 .fee-month 永远滚到第1月）');
  ck(!!mini && /feeMiniFocusKey: key/.test(mini), '迷你柱聚焦态未同步进 data');
  ck(!!mini && /this\._miniFocusKey === key && this\.data\.feeViewMode === 'month' && !this\.data\.feeAmountRank/.test(mini),
    '仅「按月非排行态再点同柱」才取消聚焦未落实');
  ck(!!mini && /feeSearch|feeVoucher/.test(mini) === false, '迷你柱钻取不得破坏筛选态折叠守卫');
  const badge = methodBody(js, 'onFeeBigBadgeTap');
  ck(!!badge && /feeAmountRank: true/.test(badge) && /wx\.pageScrollTo/.test(badge), '最大单笔钻取未开排行并定位');
  ck(!!badge && /feeMonthOpen/.test(badge) === false, '最大单笔钻取不得清空 feeMonthOpen 用户折叠态（M5）');
  const copy = methodBody(js, 'onFeeRankCopy');
  ck(!!copy && /feeMoney\.filteredDetailCopyText\(rows, '班费', desc\)/.test(copy), '复制当前明细未接脱敏真源');
  ck(!!copy && /this\.data\.feeAmountRank[\s\S]{0,160}feeRankedRows[\s\S]{0,160}feeGroups/.test(copy),
    '复制明细未按 feeAmountRank 决定数据源（排行用 feeRankedRows / 按月用 feeGroups 展平）');
  ck(!!copy && /if \(!text\) \{ util\.toast\('暂无可复制的消费明细'\); return; \}/.test(copy),
    '空明细复制缺友好提示（M3 静默失败）');
  const refresh = methodBody(js, '_refreshGroups');
  ck(!!refresh && /feeClass:|feeLeague:|feeActive:/.test(refresh) === false, '_refreshGroups 篡改底层 funds');

  /* ---- 纯函数真源回放 ---- */
  let m;
  try { m = loadMoney(S.money); } catch (e) { out.push('fee-money 无法加载：' + e.message); }
  if (m) {
    const recs = [
      { id: 1, createdAt: '2026-12-01 10:00', amount: 0.1, note: '买笔 13800138000', operatorName: '张三', images: [] },
      { id: 2, createdAt: '2026-12-05 10:00', amount: 0.2, note: '买纸', operatorName: '李四', images: ['cloud://a'] },
      { id: 3, createdAt: '2026-12-03 10:00', amount: 45, note: '学号 2026123456 打印', operatorName: '王五', images: [] }
    ];
    const snap = JSON.stringify(recs);
    const ranked = m.sortByAmountDesc(recs);
    ck(ranked.length === 3 && ranked[0].id === 3 && ranked[1].id === 2 && ranked[2].id === 1,
      '金额排行整数分降序/时间倒序错误');
    ck(ranked[0].rank === 1 && ranked[2].rank === 3 && ranked[0].cents === 4500, '排名/整数分派生错误');
    ck(ranked[0].pctText === '99%' && ranked[1].pctText === '0%' && ranked[2].pctText === '0%',
      '占比派生/四舍五入错误（4500/4530=99%）');
    const zero = m.sortByAmountDesc([{ id: 9, amount: 0, createdAt: '2026-12-01' }]);
    ck(zero[0].pct === 0 && zero[0].pctText === '0%', '分母 0 未兜底 0%');
    ck(JSON.stringify(recs) === snap, 'sortByAmountDesc 污染入参');
    // 同分按时间倒序、再按 id 稳排
    const tie = m.sortByAmountDesc([
      { id: 3, amount: 10, createdAt: '2026-12-01' },
      { id: 1, amount: 10, createdAt: '2026-12-02' },
      { id: 2, amount: 10, createdAt: '2026-12-02' }
    ]);
    ck(tie[0].id === 1 && tie[1].id === 2 && tie[2].id === 3, '同金额时间倒序/id 稳排错误');

    const text = m.filteredDetailCopyText(ranked, '班费', '按金额排序');
    ck(text.indexOf('【班费 · 消费明细 · 按金额排序】') === 0, '复制明细标题错误');
    ck(text.indexOf('13800138000') < 0 && text.indexOf('2026123456') < 0, '复制明细残留长数字 PII');
    ck(text.indexOf('******') >= 0, '复制明细未脱敏打码');
    ck(text.indexOf('合计：3 笔 · ¥45.3') >= 0, '复制明细整数分合计不守恒（0.1+0.2+45=45.3）');
    ck(m.filteredDetailCopyText([], '班费', '') === '', '空明细应返回空串');
  }

  /* ---- 页面方法行为回放：迷你柱定位/聚焦复位、最大单笔不抹折叠态、复制顺序与空提示 ---- */
  const miniBody = methodBody(js, 'onFeeMiniBarTap');
  const bigBody = methodBody(js, 'onFeeBigBadgeTap');
  const copyBody = methodBody(js, 'onFeeRankCopy');
  const switchBody = methodBody(js, 'onFeeViewSwitch');
  const clearBody = methodBody(js, '_clearMiniFocus');
  if (m && miniBody && bigBody && copyBody && switchBody && clearBody) {
    let scrollSel = '';
    let clipboard = null;
    let toast = '';
    const toastStub = (t) => { toast = t; };
    const wxStub = {
      pageScrollTo(o) { scrollSel = o.selector; },
      setClipboardData(o) { clipboard = o.data; if (o.success) o.success(); }
    };
    const utilStub = { toast: toastStub };
    const mkCtx = (data) => {
      const c = {
        data: Object.assign({ feeViewMode: 'month', feeAmountRank: false, feeMonthOpen: {}, feeVoucher: 'all', feeMiniFocusKey: '' }, data),
        _miniFocusKey: '',
        _refreshGroups() {},
        setData(o, cb) { Object.assign(this.data, o); if (typeof cb === 'function') cb(); }
      };
      c._clearMiniFocus = new Function('return function(){' + clearBody + '\n};')();
      return c;
    };
    const call = (body, ctx, arg) => new Function('wx', 'util', 'feeMoney', 'e', body)
      .call(ctx, wxStub, utilStub, m, arg);
    // 1. 点 10 月柱 → 聚焦高亮 + 精确定位 '#fee-m-2026-10'
    const c1 = mkCtx({});
    call(miniBody, c1, { currentTarget: { dataset: { key: '2026-10' } } });
    ck(c1.data.feeMiniFocusKey === '2026-10' && c1._miniFocusKey === '2026-10'
      && c1.data.feeMonthOpen['2026-10'] === true && scrollSel === '#fee-m-2026-10',
      '回放：点10月柱聚焦态进 data 且滚动到 #fee-m-2026-10');
    // 2. 切按人 → 聚焦态复位 → 再点 10 月柱不得静默失效
    call(switchBody, c1, { currentTarget: { dataset: { key: 'handler' } } });
    ck(c1.data.feeMiniFocusKey === '' && c1._miniFocusKey === '' && c1.data.feeViewMode === 'handler',
      '回放：切按人复位聚焦态');
    scrollSel = '';
    call(miniBody, c1, { currentTarget: { dataset: { key: '2026-10' } } });
    ck(c1.data.feeMiniFocusKey === '2026-10' && scrollSel === '#fee-m-2026-10',
      '回放：切按人后再点同柱重新聚焦并定位（不静默 return）');
    // 3. 按月非排行态再点同柱 → 取消聚焦
    call(miniBody, c1, { currentTarget: { dataset: { key: '2026-10' } } });
    ck(c1.data.feeMiniFocusKey === '' && c1._miniFocusKey === '', '回放：按月非排行态再点同柱取消聚焦');
    // 4. 用户手动展开历史月后点最大单笔 → 不得抹掉 feeMonthOpen
    const c2 = mkCtx({ feeMonthOpen: { '2026-08': true, '2026-09': false } });
    call(bigBody, c2);
    ck(c2.data.feeMonthOpen['2026-08'] === true && c2.data.feeMonthOpen['2026-09'] === false
      && c2.data.feeAmountRank === true, '回放：点最大单笔不抹用户折叠态 feeMonthOpen');
    // 5. 复制明细：排行态用 feeRankedRows 顺序，按月态用 feeGroups 展平顺序，空明细 toast
    const recsA = [{ id: 1, amount: 1, createdAt: '2026-12-01', note: '甲', operatorName: '张三' }];
    const recsB = [{ id: 2, amount: 9, createdAt: '2026-11-01', note: '乙', operatorName: '李四' }];
    const ranked = m.sortByAmountDesc([recsB[0], recsA[0]]); // 金额降序：乙(9) 在前，甲(1) 在后
    const c3 = mkCtx({
      feeAmountRank: true, feeRankedRows: ranked,
      feeGroups: [{ key: '2026-12', records: recsA }, { key: '2026-11', records: recsB }]
    });
    clipboard = null; toast = '';
    call(copyBody, c3);
    ck(!!clipboard && clipboard.indexOf('乙') < clipboard.indexOf('甲'),
      '回放：排行态复制按金额降序（乙在甲前）');
    c3.data.feeAmountRank = false;
    clipboard = null; toast = '';
    call(copyBody, c3);
    ck(!!clipboard && clipboard.indexOf('甲') < clipboard.indexOf('乙'),
      '回放：按月态复制按 feeGroups 展平时间倒序（甲在乙前，与屏幕一致）');
    c3.data.feeGroups = [];
    c3.data.feeRankedRows = [];
    clipboard = null; toast = '';
    call(copyBody, c3);
    ck(clipboard === null && toast === '暂无可复制的消费明细', '回放：空明细点击提示且不动剪贴板');
  }
  return out;
}

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const base = audit(RAW);
if (base.length) base.forEach(bad);
else ok('全部基础判据通过（静态 + 纯函数回放 + 页面方法体回放）');

function mutate(label, key, from, to) {
  if (RAW[key].indexOf(from) < 0) { bad(label + '：变异锚点未命中'); return; }
  const S = Object.assign({}, RAW);
  S[key] = RAW[key].replace(from, to);
  const res = audit(S);
  if (res.length) ok(label + '：变异后翻红 ' + res.length + ' 项');
  else bad(label + '：变异后仍全绿（门禁失效）');
}
mutate('变异1 排行改金额升序', 'money',
  'rows.sort((a, b) => (b.cents - a.cents)\n    || String(b.createdAt || \'\').localeCompare(String(a.createdAt || \'\'))',
  'rows.sort((a, b) => (a.cents - b.cents)\n    || String(b.createdAt || \'\').localeCompare(String(a.createdAt || \'\'))');
mutate('变异2 分母 0 未兜底', 'money',
  'const pct = totalCents > 0 ? Math.round(r.cents / totalCents * 100) : 0;\n    return Object.assign({}, r, {',
  'const pct = Math.round(r.cents / totalCents * 100);\n    return Object.assign({}, r, {');
mutate('变异3 复制明细不脱敏', 'money', 'const note = maskDigits(r && r.note);', 'const note = String((r && r.note) || \'\');');
mutate('变异4 迷你柱钻取破坏筛选态', 'js', 'this.setData({ feeViewMode: \'month\', feeAmountRank: false, feeMiniFocusKey: key, feeMonthOpen: openMap }',
  'this.setData({ feeViewMode: \'month\', feeAmountRank: false, feeMiniFocusKey: key, feeMonthOpen: openMap, feeSearch: \'\', feeVoucher: \'all\' }');
mutate('变异5 最大单笔不进排行', 'js', 'this.setData({ feeViewMode: \'month\', feeAmountRank: true }, () => {',
  'this.setData({ feeViewMode: \'month\', feeAmountRank: false }, () => {');
mutate('变异6 切班不复位排行', 'js', 'feeVoucher: \'all\', feeViewMode: \'month\', feeAmountRank: false', 'feeVoucher: \'all\', feeViewMode: \'month\'');
mutate('变异7 复制按钮改 bindtap', 'wxml', 'catchtap="onFeeRankCopy"', 'bindtap="onFeeRankCopy"');
mutate('变异8 迷你柱改 bindtap', 'wxml', 'catchtap="onFeeMiniBarTap"', 'bindtap="onFeeMiniBarTap"');
mutate('变异9 迷你柱通用 selector 定位第1月', 'js', "selector: '#fee-m-' + key", "selector: '.fee-month'");
mutate('变异10 聚焦态不进 data 高亮', 'js', 'feeMiniFocusKey: key, feeMonthOpen: openMap', 'feeMonthOpen: openMap');
mutate('变异11 切按人不复位聚焦态', 'js', "this.setData({ feeViewMode: key, feeHandlerOpen: {}, feeAmountRank: key === 'month' ? this.data.feeAmountRank : false });\n    this._clearMiniFocus();",
  "this.setData({ feeViewMode: key, feeHandlerOpen: {}, feeAmountRank: key === 'month' ? this.data.feeAmountRank : false });");
mutate('变异12 最大单笔清空 feeMonthOpen', 'js',
  "this.setData({ feeViewMode: 'month', feeAmountRank: true }, () => {",
  "this.setData({ feeViewMode: 'month', feeAmountRank: true, feeMonthOpen: {} }, () => {");
mutate('变异13 复制明细总用金额降序', 'js',
  'const rows = this.data.feeAmountRank\n      ? (this.data.feeRankedRows || [])\n      : (this.data.feeGroups || []).reduce((acc, g) => acc.concat((g && g.records) || []), []);',
  'const rows = this.data.feeRankedRows || [];');
mutate('变异14 空明细静默无提示', 'js', "if (!text) { util.toast('暂无可复制的消费明细'); return; }", 'if (!text) return;');
mutate('变异15 .fee-month 去 id', 'wxml', 'id="fee-m-{{grp.key}}" class="fee-month"', 'class="fee-month"');

console.log(failed === 0 ? '✅ check-fee-amount-rank 全部通过' : '❌ check-fee-amount-rank 失败 ' + failed + ' 项');
process.exit(failed === 0 ? 0 : 1);
