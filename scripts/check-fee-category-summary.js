#!/usr/bin/env node
/**
 * 2026-12-31 方案2：班费支出用途构成统计 + 点类筛查与公示复制
 * ============================================================
 * 门禁做三件事：
 *   ① 行为：真跑 fee-money.byNoteCategorySummary / categoryCopyText，验证整数分守恒、
 *      标准化归并、前 5 大类 + 其他、空态安全、脱敏与零外链；
 *   ② 静态：fee 页接线（默认收起、切班复位、点类回填 feeSearch 触发 _refreshGroups、
 *      复制构成 catchtap），且不动 feeViewItems/feeViewMode/feeAmountRank 既有锚点；
 *   ③ 变异：故意破坏纯函数或页面接线，确认本门禁真的会红（M2 假绿防线）。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const stripXml = (s) => s.replace(/<!--[\s\S]*?-->/g, '');

let bad = 0;
const ok = (m) => console.log('PASS  ' + m);
const fail = (m) => { bad++; console.log('FAIL  ' + m); };
const p = (cond, m) => { if (cond) ok(m); else fail(m); };

const MONEY = 'miniprogram/pkg-affairs/utils/fee-money.js';
const JS = 'miniprogram/pkg-affairs/fee/index.js';
const WXML = 'miniprogram/pkg-affairs/fee/index.wxml';
const WXSS = 'miniprogram/pkg-affairs/fee/index.wxss';
const moneySrc = read(MONEY);
const jsSrc = stripJs(read(JS));
const wxmlSrc = stripXml(read(WXML));
const wxssSrc = read(WXSS);
const M = require(path.join(ROOT, MONEY));

function evalModule(src) {
  const box = { module: { exports: {} }, exports: {} };
  vm.runInNewContext(src, box, { filename: 'fee-money-mutant.js' });
  return box.module.exports;
}

console.log('===== check-fee-category-summary：支出构成 / 整数分守恒 / 脱敏 =====');

/* ① 纯函数行为回放 */
p(typeof M.byNoteCategorySummary === 'function' && typeof M.categoryCopyText === 'function',
  '① fee-money 导出 byNoteCategorySummary / categoryCopyText');
const recs = [
  { amount: 12.5, note: '打印资料 20元' },
  { amount: 0.1, note: '打印资料' },
  { amount: 0.2, note: '卫生工具' },
  { amount: 30, note: '班级活动' },
  { amount: 20, note: '清洁用品' },
  { amount: 15, note: '学习用品' },
  { amount: 8, note: '饮水' },
  { amount: 50, note: '' }
];
const s = M.byNoteCategorySummary(recs);
const sumCents = s.rows.reduce((v, x) => v + x.cents, 0);
p(sumCents === s.totalCents && s.totalCents === 13580,
  '① 整数分守恒 sum(cat.cents) === totalCents === 13580（实际 ' + sumCents + '/' + s.totalCents + '）');
p(s.totalCount === recs.length, '① 总笔数守恒');
p(s.rows.length === 6, '① 前 5 大类 + 其余归并「其他」共 6 类（实际 ' + s.rows.length + '）');
const printRow = s.rows.find((r) => r.name === '打印资料');
p(printRow && printRow.count === 2 && printRow.cents === 1260,
  '① 备注标准化归并「打印资料 20元」与「打印资料」为同类（2 笔 · 1260 分）');
p(s.rows[0].cents >= s.rows[1].cents, '① 类别按金额降序稳排');
const other = s.rows.find((r) => r.other);
p(other && other.name === '其他' && other.disabled === true, '① 归并「其他」标 disabled 仅查看');
const emptyRow = s.rows.find((r) => r.emptyNote);
p(emptyRow && emptyRow.disabled === true, '① 空备注标 disabled 仅查看');
const empty = M.byNoteCategorySummary([]);
p(empty.rows.length === 0 && empty.totalCents === 0 && empty.totalCount === 0, '① 空数组安全兜底');
const copy = M.categoryCopyText(s, '班费');
p(/【班费 · 支出构成】/.test(copy) && /打印资料/.test(copy) && /合计/.test(copy || s.totalText),
  '① 公示复制文本含标题、类别与总计');
p(!/https?:\/\//.test(copy), '① 公示复制零外链');
p(M.categoryCopyText({ rows: [], totalCount: 0 }, '班费') === '', '① 空明细返回空串');
const sensitive = M.byNoteCategorySummary([{ amount: 10, note: '报销 13812345678' }]);
p(!/\d{6,}/.test(M.categoryCopyText(sensitive, '班费')), '① 6+ 位连续数字打码脱敏');

/* ①b rework-1 真实回放：点类别回填 normalizeNoteKey 后的 key，经 _deriveGroups 同源匹配必须筛出该类全部记录。
   暗卷实锤「活动-零食」「打印 10份 资料」「班会（投影）」「购买 20元 物料」4/5 合法类别点击后 feeMatchCount=0。 */
const realRecs = [
  { amount: 12, note: '活动-零食', operatorName: '张三', createdAt: '2026-12-01 10:00' },
  { amount: 20, note: '打印 10份 资料', operatorName: '张三', createdAt: '2026-12-01 10:00' },
  { amount: 30, note: '班会（投影）', operatorName: '张三', createdAt: '2026-12-01 10:00' },
  { amount: 40, note: '购买 20元 物料', operatorName: '张三', createdAt: '2026-12-01 10:00' },
  { amount: 50, note: '卫生工具', operatorName: '张三', createdAt: '2026-12-01 10:00' }
];
const mSearch = require('path').join(ROOT, 'miniprogram/utils/member-search.js');
function evalPageDerive(pageSrc) {
  const body = /_deriveGroups\(records, keyword, voucher\) \{([\s\S]*?)\n  \},/.exec(pageSrc);
  if (!body) return null;
  const box = {
    feeMoney: M,
    ms: require(mSearch),
    module: { exports: {} }, exports: {}, console
  };
  const fnBody = body[1].replace(/this\._fmtMoney/g, '__fmtMoney');
  vm.runInNewContext(
    'var __fmtMoney = function(n){ return String(n); };' +
    'this.__derive = function(records, keyword, voucher) {' + fnBody + '\n};', box,
    { filename: 'fee-derive-replay.js' }
  );
  return box.__derive;
}
const derive = evalPageDerive(jsSrc);
p(typeof derive === 'function', '①b 从真实 fee/index.js 抽出 _deriveGroups 回放');
const catSummary = M.byNoteCategorySummary(realRecs);
const activeRows = catSummary.rows.filter((r) => !r.disabled);
p(activeRows.length === 5, '①b 5 类均非禁用可点（实际 ' + activeRows.length + '）');
activeRows.forEach((r) => {
  const groups = derive(realRecs, r.key, 'all');
  const feeMatchCount = groups.reduce((v, g) => v + g.count, 0);
  p(feeMatchCount === r.count && feeMatchCount > 0,
    '①b 点类别「' + r.name + '」回填 key=' + JSON.stringify(r.key) + ' → feeMatchCount=' + feeMatchCount + ' = 该类 ' + r.count + ' 笔');
});

/* ② 页面接线与既有锚点不动 */
p(/require\('\.\.\/utils\/fee-money'\)/.test(jsSrc), '② fee 页接入 fee-money 单一真源');
p(/feeCategoryOpen: false/.test(jsSrc) && /feeCategory: \{/.test(jsSrc), '② 默认收起与初值齐全');
p(/feeCategory: feeMoney\.byNoteCategorySummary\(matched\)/.test(jsSrc),
  '② 支出构成与当前筛选 matched 同源派生');
p(/onFeeClassPick[\s\S]{0,600}feeCategoryOpen: false/.test(jsSrc), '② 切班复位收起');
p(/onFeeCategoryTap\(e\)/.test(jsSrc) && /this\.setData\(\{ feeSearch: key, feeHandlerOpen: \{\} \}, \(\) => this\._refreshGroups\(\)\)/.test(jsSrc),
  '② 点类别回填 feeSearch 触发 _refreshGroups');
p(/ds\.disabled === '1'/.test(jsSrc) && /仅可查看/.test(jsSrc), '② 归并其他/空备注仅查看');
p(/feeMoney\.categoryCopyText\(this\.data\.feeCategory, '班费'\)/.test(jsSrc), '② 复制构成走脱敏真源');
p(/feeViewItems: \[\{ key: 'month', text: '按月' \}, \{ key: 'handler', text: '按人' \}\]/.test(jsSrc)
  && /feeAmountRank: false/.test(jsSrc), '② 不动 feeViewItems / feeViewMode / feeAmountRank 既有锚点');
p(/catchtap="onFeeCategoryToggle"/.test(wxmlSrc) && /catchtap="onFeeCategoryCopy"/.test(wxmlSrc)
  && /catchtap="onFeeCategoryTap"/.test(wxmlSrc), '② wxml 三处事件接线');
p(/wx:if="\{\{feeCategoryOpen\}\}"/.test(wxmlSrc), '② 默认收起（wx:if 控制）');
p(/支出构成（\{\{feeCategory\.rows\.length\}\} 类）/.test(wxmlSrc), '② 面板标题显示类别数');
p(/\.fee-cat-fill\s*\{[^}]*background:\s*var\(--brand\)/.test(wxssSrc), '② 占比条样式真源变量');

/* ③ 反向变异自证 */
function mutate(src, from, to) {
  if (src.indexOf(from) < 0) return src;
  return src.replace(from, to);
}
const mConserve = mutate(moneySrc, 'b.cents += cents;', 'b.cents += Math.round(cents / 2);');
if (mConserve === moneySrc) fail('③ 变异锚点未命中：整数分守恒');
else p(evalModule(mConserve).byNoteCategorySummary(recs).rows.reduce((v, x) => v + x.cents, 0) !== s.totalCents,
  '③ 变异自证：类别金额不守恒 → 本门禁会红');
const mOther = mutate(moneySrc, 'const rest = sorted.slice(5);', 'const rest = [];');
if (mOther === moneySrc) fail('③ 变异锚点未命中：其他归并');
else p(evalModule(mOther).byNoteCategorySummary(recs).rows.length !== 6,
  '③ 变异自证：去掉其余归并「其他」 → 类别数变化 → 本门禁会红');
const mMask = mutate(moneySrc, "maskDigits(r && r.name)", '(r && r.name)');
if (mMask === moneySrc) fail('③ 变异锚点未命中：脱敏');
else p(/\d{6,}/.test(evalModule(mMask).categoryCopyText(sensitive, '班费')),
  '③ 变异自证：去掉脱敏 → 长数字泄露 → 本门禁会红');
const mSource = mutate(jsSrc, 'feeMoney.byNoteCategorySummary(matched)', 'feeMoney.byNoteCategorySummary(fund.records)');
if (mSource === jsSrc) fail('③ 变异锚点未命中：matched 同源');
else p(!/feeMoney\.byNoteCategorySummary\(matched\)/.test(mSource),
  '③ 变异自证：构成改吃未筛选全量 → 本门禁会红');
const mTap = mutate(wxmlSrc, 'catchtap="onFeeCategoryTap"', '');
if (mTap === wxmlSrc) fail('③ 变异锚点未命中：点类筛查');
else p(!/catchtap="onFeeCategoryTap"/.test(mTap), '③ 变异自证：点类筛查失效 → 本门禁会红');
const mNorm = mutate(jsSrc,
  '(!!normKw && String(feeMoney.normalizeNoteKey(r.note)).indexOf(normKw) >= 0) ||', '');
if (mNorm === jsSrc) fail('③ 变异锚点未命中：normalizeNoteKey 同源匹配');
else {
  const mDerive = evalPageDerive(mNorm);
  const zeroRows = activeRows.filter((r) => mDerive(realRecs, r.key, 'all').reduce((v, g) => v + g.count, 0) === 0);
  p(zeroRows.length === 4, '③ 变异自证：去掉 normalizeNoteKey 同源匹配 → 4/5 合法类别 feeMatchCount=0 空屏 → 本门禁会红（实际 ' + zeroRows.length + '）');
}

console.log(bad === 0 ? '✅ check-fee-category-summary 全部通过' : '❌ check-fee-category-summary 失败 ' + bad + ' 项');
process.exit(bad === 0 ? 0 : 1);
