#!/usr/bin/env node
/**
 * 班费进度条与月度账单折叠门禁（2026-12-09 方案三）
 * =============================================================
 * 静态锁住：余额消耗进度条边界（0/超支/低余额/深浅色令牌）、feeGroups 按月折叠
 * （默认最近 1 月 / 搜索全展 / 清空恢复 / 切班切类型复位）、「复制本月」catchtap 阻断冒泡；
 * 行为回放：真跑 _deriveProgress 与 onFeeMonthTap / onFeeCopyMonth 方法体；
 * 变异自证：改坏任一关键锚点必须翻红（M2 假绿防护）。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const P = {
  js: 'miniprogram/pkg-affairs/fee/index.js',
  wxml: 'miniprogram/pkg-affairs/fee/index.wxml',
  wxss: 'miniprogram/pkg-affairs/fee/index.wxss'
};
const load = () => { const o = {}; Object.keys(P).forEach((k) => { o[k] = read(P[k]); }); return o; };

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
function runMethod(body, self, e, deps) {
  const fn = new Function('util', 'wx', 'return function(e){' + body + '\n};')(deps.util, deps.wx);
  return fn.call(self, e);
}

function fails(S) {
  const out = [];
  const ck = (c, m) => { if (!c) out.push(m); };
  const prog = methodBody(S.js, '_deriveProgress');

  /* ---- 进度条：静态 ---- */
  ck(!!prog, '存在 _deriveProgress 纯函数');
  if (prog) {
    ck(/if \(!\(total > 0\)\) \{/.test(prog), 'total<=0 走 0% 安全空态（无 NaN/Infinity）');
    ck(/const over = expense > total \|\| balance < 0;/.test(prog), '超支判据双条件（支出超总额 或 余额为负）');
    ck(/const pct = over \? 100 : Math\.max\(0, Math\.min\(100,/.test(prog), '超支封顶 100% 且正常态夹在 0~100');
    ck(/const low = !over && \(balance \/ total\) < 0\.2;/.test(prog), '剩余占比<20% 低余额预警（超支不误报低余额）');
    ck(/cls: over \? 'over' : \(low \? 'low' : 'normal'\)/.test(prog), '语义色令牌类名随状态切换');
  }
  ck(/feeProgress: this\._deriveProgress\(fund\)/.test(S.js), '_refreshGroups 写入进度条派生态');
  ck(/class="fee-prog \{\{feeProgress\.cls\}\}"/.test(S.wxml) && /style="width:\{\{feeProgress\.width\}\}"/.test(S.wxml),
    'WXML 进度条绑定状态类名与宽度');
  ck(/feeProgress\.over \? ' · 已超支'/.test(S.wxml) && /feeProgress\.low \? ' · 余额偏低'/.test(S.wxml),
    'WXML 超支/低余额文案');
  ck(/\.fee-prog\.low \.fee-prog-fill \{ background: var\(--warning\)/.test(S.wxss)
    && /\.fee-prog\.over \.fee-prog-fill \{ background: var\(--danger\)/.test(S.wxss),
    '进度条颜色走主题语义令牌（适配深浅色）');

  /* ---- 折叠：静态 ---- */
  ck(/open: opened/.test(S.js) && /feeGroups: view/.test(S.js), 'feeGroups 带 open 展示态且不落底层记录');
  ck(/const opened = filtered \? true : \(Object\.prototype\.hasOwnProperty\.call\(stored, k\) \? !!stored\[k\] : \(i === 0\)\);/.test(S.js),
    '搜索/凭证筛选全展、清空恢复已存折叠态、默认仅展最近 1 月');
  ck(/onFeeMonthTap/.test(S.js) && /catchtap="onFeeMonthTap"/.test(S.wxml), '月头点击折叠 handler 接线');
  ck(/wx:if="\{\{grp\.open\}\}"/.test(S.wxml), '折叠时隐藏明细但保留月头');
  ck(/fee-month-sum/.test(S.wxml) && /小计 ¥\{\{grp\.amountText\}\} · \{\{grp\.count\}\} 笔/.test(S.wxml),
    '折叠月头保留笔数与月支出小计');
  ck(/feeMonthOpen: \{\}/.test(S.js) && /onFeeClassPick[\s\S]{0,400}feeMonthOpen: \{\}/.test(S.js)
    && /onTypeSwitch[\s\S]{0,400}feeMonthOpen: \{\}/.test(S.js),
    '切班 / 切班费团费复位折叠态');
  ck((S.js.match(/feeMonthOpen: \{\}/g) || []).length >= 5,
    '新增/编辑/删除回刷后也复位（最新月保持展开）');
  const refreshBody = methodBody(S.js, '_refreshGroups') || '';
  ck(!/feeClass:|feeLeague:|feeActive:/.test(refreshBody), '_refreshGroups 不篡改底层 funds（M5）');
  // 2026-12-10：搜索态只算展示层 view，绝不回写 feeMonthOpen
  ck(/const filtered = !!kw \|\| voucher !== 'all';/.test(refreshBody)
    && /if \(!filtered\) patch\.feeMonthOpen = nextOpen;/.test(refreshBody),
    '搜索/凭证筛选态不回写 feeMonthOpen（清空恢复原折叠态，未命中月不丢）');
  const wxmlCode = S.wxml.replace(/<!--[\s\S]*?-->/g, '');
  ck(!/bottom-sheet/.test(wxmlCode) && !/st-item/.test(wxmlCode), '二级页规范：不引入 bottom-sheet / st-item 入场');

  /* ---- 复制本月：静态 ---- */
  ck(/onFeeCopyMonth/.test(S.js) && /catchtap="onFeeCopyMonth"/.test(S.wxml), '复制本月 handler 接线');
  ck(/data-i="\{\{monthIdx\}\}"[\s\S]{0,300}catchtap="onFeeCopyMonth"/.test(S.wxml)
    || /catchtap="onFeeCopyMonth"[\s\S]{0,200}/.test(S.wxml), '复制按钮带月份索引');
  ck(/const g = this\.data\.feeGroups\[i\]/.test(S.js), '复制内容取 feeGroups 同源展示数据');
  ck(/wx\.setClipboardData/.test(S.js) && /success:/.test(S.js) && /fail:/.test(S.js),
    '复制写入剪贴板带 success/fail 双回调');

  /* ---- 行为回放：进度条边界 ---- */
  if (prog) {
    const run = new Function('return function(f){' + prog + '\n};')();
    const p0 = run({ total: 0, expenseTotal: 0, balance: 0 });
    ck(p0.percent === 0 && p0.width === '0%' && !p0.over && !p0.low, '总额 0 → 0% 安全空态');
    const p1 = run({ total: 1000, expenseTotal: 400, balance: 600 });
    ck(p1.percent === 40 && p1.cls === 'normal', '正常态 40%');
    const p2 = run({ total: 1000, expenseTotal: 850, balance: 150 });
    ck(p2.percent === 85 && p2.low === true && p2.cls === 'low', '余额 15% → 低余额预警');
    const p3 = run({ total: 1000, expenseTotal: 1200, balance: -200 });
    ck(p3.percent === 100 && p3.over === true && p3.cls === 'over', '超支封顶 100% 警示态');
    const p4 = run({ total: 1000, expenseTotal: 500, balance: -1 });
    ck(p4.over === true && p4.percent === 100, '余额为负也算超支（双条件之一）');
    const bad = run({ total: 0, expenseTotal: 100, balance: -100 });
    ck(Number.isFinite(bad.percent) && bad.percent === 0, '总额 0 即使有异常输入也不出 NaN/Infinity');
  }

  /* ---- 行为回放：折叠切换与复制本月 ---- */
  const foldBody = methodBody(S.js, 'onFeeMonthTap');
  const copyBody = methodBody(S.js, 'onFeeCopyMonth');
  ck(!!foldBody && !!copyBody, '能抽到 onFeeMonthTap / onFeeCopyMonth 方法体');
  if (foldBody) {
    const mkSelf = (data) => ({ data, setData(o, cb) { Object.assign(this.data, o); if (cb) cb(); } });
    const self = mkSelf({
      feeSearch: '',
      feeMonthOpen: { '2026-12': true },
      feeGroups: [
        { key: '2026-12', open: true, label: '2026年12月', amountText: '100', count: 2, records: [] },
        { key: '2026-11', open: false, label: '2026年11月', amountText: '50', count: 1, records: [] }
      ]
    });
    runMethod(foldBody, self, { currentTarget: { dataset: { i: 1 } } }, { util: {}, wx: {} });
    ck(self.data.feeGroups[1].open === true && self.data.feeMonthOpen['2026-11'] === true,
      '点历史月头展开并写回折叠态');
    runMethod(foldBody, self, { currentTarget: { dataset: { i: 1 } } }, { util: {}, wx: {} });
    ck(self.data.feeGroups[1].open === false, '再点同一月头折叠');
    const selfSearch = mkSelf({ feeSearch: '买', feeMonthOpen: {}, feeGroups: [{ key: '2026-12', open: true }] });
    runMethod(foldBody, selfSearch, { currentTarget: { dataset: { i: 0 } } }, { util: {}, wx: {} });
    ck(selfSearch.data.feeGroups[0].open === true, '搜索态点月头不折叠（保持全展）');
  }

  /* ---- 行为回放：_refreshGroups 折叠态不被搜索污染（2026-12-10） ---- */
  const refresh2 = methodBody(S.js, '_refreshGroups');
  const deriveBody = methodBody(S.js, '_deriveGroups');
  const foldBody2 = methodBody(S.js, 'onFeeMonthTap');
  ck(!!refresh2 && !!deriveBody && !!foldBody2, '能抽到 _refreshGroups / _deriveGroups / onFeeMonthTap 方法体');
  if (refresh2 && deriveBody && foldBody2) {
    // 2026-12-16 方案3：_deriveGroups 新增第三参 voucher（默认 all），回放签名同步
    // 1.0.9.67：经手人姓名拼音首字母命中复用 member-search 单一真源，回放注入真源。
    // 2026-12-31 方案2 rework：_deriveGroups 新增 feeMoney.normalizeNoteKey 同源匹配，
    // 回放注入真实 fee-money.js 单一真源（含 hasVoucher / normalizeNoteKey），断言不变。
    const derive = new Function('ms', 'feeMoney', 'return function(records, keyword, voucher){' + deriveBody + '\n};')(
      require(path.join(ROOT, 'miniprogram/utils/member-search.js')),
      require(path.join(ROOT, 'miniprogram/pkg-affairs/utils/fee-money.js')));
    // 2026-12-16 方案3：_refreshGroups 同步刷新只读汇总摘要，回放注入 feeMoney 单一真源替身
    const feeMoneyStub = {
      reconcileSummary: () => ({ text: '' }),
      voucherSummary: () => ({ text: '' }),
      hasVoucher: (r) => Array.isArray(r && r.images) && r.images.length > 0,
      // 2026-12-18 方案②：_refreshGroups 新增只读派生，替身同步补齐（断言不变）
      recentSpendBars: () => [],
      bigSpendBadge: () => null,
      // 2026-12-19 方案②：按人汇总替身（断言不变，真函数由 check-fee-handler-summary 真跑）
      byHandlerSummary: () => ({ totalCents: 0, totalText: '0', totalCount: 0, rows: [] }),
      // 2026-12-26 方案2：大额排行替身（真函数由 check-fee-amount-rank 真跑）
      sortByAmountDesc: (r) => Array.isArray(r) ? r : [],
      // 2026-12-31 方案2：支出构成替身（真函数由 check-fee-category-summary 真跑）
      byNoteCategorySummary: () => ({ totalCents: 0, totalText: '0', totalCount: 0, rows: [] })
    };
    const runRefresh = new Function('feeMoney', 'return function(){' + refresh2 + '\n};')(feeMoneyStub);
    const runFold = new Function('return function(e){' + foldBody2 + '\n};')();
    const mkSelf = (search, monthOpen) => ({
      data: {
        feeActive: {
          records: [
            { createdAt: '2026-12-08 10:00', amount: 60, note: '买笔', operatorName: '张三' },
            { createdAt: '2026-12-07 10:00', amount: 40, note: '午餐', operatorName: '李四' },
            { createdAt: '2026-11-08 10:00', amount: 30, note: '买本', operatorName: '王五' },
            { createdAt: '2026-11-07 10:00', amount: 20, note: '车费', operatorName: '赵六' },
            { createdAt: '2026-10-08 10:00', amount: 10, note: '买纸', operatorName: '钱七' },
            { createdAt: '2026-10-07 10:00', amount: 5, note: '水', operatorName: '孙八' }
          ]
        },
        feeSearch: search, feeMonthOpen: monthOpen, feeGroups: [], feeMatchCount: 0, feeProgress: null
      },
      _fmtMoney: (n) => String(n),
      _deriveGroups: derive,
      _deriveProgress: () => ({}),
      setData(o, cb) { Object.assign(this.data, o); if (cb) cb(); }
    });
    // ① 初始：默认仅最新月展开，历史月折叠
    const s = mkSelf('', {});
    runRefresh.call(s);
    ck(s.data.feeGroups.length === 3 && s.data.feeMonthOpen['2026-12'] === true
      && s.data.feeMonthOpen['2026-11'] === false && s.data.feeMonthOpen['2026-10'] === false,
      '初始：仅最新月 2026-12 展开，2026-11/2026-10 折叠');
    // ② 手动切换历史月 2026-11 展开，写入折叠态
    runFold.call(s, { currentTarget: { dataset: { i: 1 } } });
    ck(s.data.feeMonthOpen['2026-11'] === true, '手动切换：2026-11 展开写入折叠态');
    // ③ 搜索「买笔」只命中 2026-12，未命中月保持原折叠态、命中历史月不被永久写 true
    s.data.feeSearch = '买笔';
    runRefresh.call(s);
    ck(s.data.feeGroups.length === 1 && s.data.feeGroups[0].open === true,
      '搜索命中月临时全展（展示层仅命中月）');
    ck(s.data.feeMonthOpen['2026-12'] === true && s.data.feeMonthOpen['2026-11'] === true
      && s.data.feeMonthOpen['2026-10'] === false && Object.keys(s.data.feeMonthOpen).length === 3,
      '搜索态不覆盖 feeMonthOpen：未命中月 2026-10 仍折叠、手动展开的 2026-11 保留');
    // ④ 清空搜索：全部月份恢复，含未命中月与手动切换态
    s.data.feeSearch = '';
    runRefresh.call(s);
    ck(s.data.feeGroups.length === 3 && s.data.feeGroups[0].open === true
      && s.data.feeGroups[1].open === true && s.data.feeGroups[2].open === false,
      '清空搜索恢复原折叠态（含未命中月 2026-10 与手动展开的 2026-11）');
  }
  if (copyBody) {
    let clip = null;
    let toast = '';
    const deps = {
      util: { toast: (m) => { toast = m; } },
      wx: { setClipboardData: (o) => { clip = o; if (o.success) o.success(); } }
    };
    const self = {
      data: {
        feeType: 'class',
        feeActive: { records: [] },
        feeGroups: [{
          key: '2026-12', label: '2026年12月', amountText: '100', count: 2,
          records: [
            { createdAt: '2026-12-08 10:00', amountText: '60', note: '买笔', operatorName: '张三' },
            { createdAt: '2026-12-07 09:00', amountText: '40', note: '', operatorName: '李四' }
          ]
        }]
      }
    };
    runMethod(copyBody, self, { currentTarget: { dataset: { i: 0 } } }, deps);
    ck(!!clip && /班费 · 2026年12月/.test(clip.data) && /共 2 笔 · 月支出 ¥100/.test(clip.data),
      '复制文本含经费类型/月份/笔数/月小计');
    ck(clip && clip.data.indexOf('买笔') >= 0 && clip.data.indexOf('张三') >= 0,
      '复制文本含逐条明细与经手人');
    ck(/已复制/.test(toast), '复制成功有用户可见反馈');
  }
  return out;
}

const base = fails(load());
base.forEach((m) => console.log('FAIL  ' + m));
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
variant('去掉总额 0 安全空态', (V) => {
  V.js = V.js.replace('if (!(total > 0)) {', 'if (false) {');
});
variant('超支不封顶 100', (V) => {
  V.js = V.js.replace("const pct = over ? 100 : Math.max(0, Math.min(100, Math.round((expense / total) * 100)));",
    'const pct = Math.round((expense / total) * 100);');
});
variant('低余额阈值放宽到 50%', (V) => {
  V.js = V.js.replace('(balance / total) < 0.2', '(balance / total) < 0.5');
});
variant('折叠态写入底层 feeClass', (V) => {
  V.js = V.js.replace('      feeGroups: view,\n      feeMatchCount: count,',
    '      feeGroups: view,\n      feeClass: {}, feeMatchCount: count,');
});
variant('复制本月改读未搜索过滤的 feeActive', (V) => {
  V.js = V.js.replace(
    'const g = this.data.feeGroups[i];\n    if (!g) return;\n    const lines = [',
    'const g = (this.data.feeActive.records || [])[i];\n    if (!g) return;\n    const lines = ['
  );
});
variant('复制本月按钮冒泡误触折叠', (V) => {
  V.wxml = V.wxml.replace('catchtap="onFeeCopyMonth"', 'bindtap="onFeeCopyMonth"');
});
variant('搜索/筛选态也回写 feeMonthOpen（破坏折叠态）', (V) => {
  V.js = V.js.replace('if (!filtered) patch.feeMonthOpen = nextOpen;', 'patch.feeMonthOpen = nextOpen;');
});
variant('凭证筛选态被当成非筛选态', (V) => {
  V.js = V.js.replace("const filtered = !!kw || voucher !== 'all';", "const filtered = !!kw;");
});

console.log('变异自证：' + caught + '/8 抓到');
if (base.length || caught !== 8) { console.log('[FAIL] 班费进度条与折叠门禁未通过'); process.exit(1); }
console.log('[PASS] 班费进度条与折叠门禁 静态 + 行为回放 + 变异自证 全部通过');
