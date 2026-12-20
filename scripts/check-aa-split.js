#!/usr/bin/env node
/**
 * 门禁：AA 分账计算器（2026-12-20 · card#995 方案2）
 * ============================================================
 * 静态锁住：整数分单一真源、纯函数零 wx/storage/请求、分包页注册与入口透传 classId、
 *   复制/清空用 catchtap 防误触、整页零请求零落库、主题令牌深浅色可读。
 * 行为回放：真跑 toCents/split/formatCents/buildCopyText（10元3人→334/333/333、非法输入、脱敏文案）；
 * 变异自证：改坏任一关键锚点必须翻红（M2/M5）。
 * 用法：node scripts/check-aa-split.js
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
  fn: 'miniprogram/pkg-tools/utils/aa-split.js',
  js: 'miniprogram/pkg-tools/tool-aa/index.js',
  wxml: 'miniprogram/pkg-tools/tool-aa/index.wxml',
  wxss: 'miniprogram/pkg-tools/tool-aa/index.wxss',
  json: 'miniprogram/pkg-tools/tool-aa/index.json',
  app: 'miniprogram/app.json',
  classJs: 'miniprogram/pages/classinfo/index.js',
  classWxml: 'miniprogram/pages/classinfo/index.wxml'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function loadFn(code) {
  const box = { module: { exports: {} } };
  box.exports = box.module.exports;
  vm.runInNewContext(code, box, { filename: 'aa-split.js' });
  return box.module.exports;
}

function judge(S) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js);
  const wxml = stripWxml(S.wxml);
  const classJs = stripJs(S.classJs);
  const classWxml = stripWxml(S.classWxml);

  p(S.fn.indexOf('function toCents(') >= 0 && S.fn.indexOf('function split(') >= 0 &&
    S.fn.indexOf('function formatCents(') >= 0 && S.fn.indexOf('function buildCopyText(') >= 0,
  'aa-split 单一真源函数不齐全');
  p(!/\b(wx\.|require\(|api\.|getApp\(|setStorage|getStorage)/.test(S.fn), '纯函数引入运行时依赖（应为零 wx/storage/请求）');
  p(js.indexOf("require('../utils/aa-split')") >= 0, 'AA 页未 require aa-split');
  p(js.indexOf('aa.toCents(') >= 0 && js.indexOf('aa.split(') >= 0 && js.indexOf('aa.buildCopyText(') >= 0,
  'AA 页未用真源换算/均摊/拼文案');
  p(!/\b(api\.|request\(|getStorage|setStorage)/.test(js), 'AA 页含请求或持久化（应纯本地）');
  p(js.indexOf('onLoad(options)') >= 0 && js.indexOf('classId: id') >= 0, 'AA 页未接收 classId 透传');
  const clearBody = (js.match(/onClear\(\)\s*\{([\s\S]*?)\n  \}/) || [])[1] || '';
  p(clearBody.indexOf("amountInput: ''") >= 0 && clearBody.indexOf("peopleInput: '3'") >= 0 && clearBody.indexOf('shares: []') >= 0,
  '清空未把金额/人数/结果归位（重开清空口径）');
  p(js.indexOf('wx.setClipboardData(') >= 0, '复制未写剪贴板');
  p(wxml.indexOf('catchtap="onCopy"') >= 0 && wxml.indexOf('catchtap="onClear"') >= 0, '复制/清空未接 catchtap');
  p(wxml.indexOf('type="digit"') >= 0 && wxml.indexOf('type="number"') >= 0, '金额/人数输入类型不对');
  p(S.wxss.indexOf('var(--text-1)') >= 0 && S.wxss.indexOf('var(--brand)') >= 0 && S.wxss.indexOf('var(--fill-soft)') >= 0,
  'WXSS 未用主题令牌（深浅色可读性无保障）');
  p(S.json.indexOf('"bottom-sheet"') < 0, 'AA 页 json 不应引入无关组件');
  p(S.app.indexOf('"tool-aa/index"') >= 0, 'app.json 未注册 tool-aa 分包页');
  p(classJs.indexOf("key === 'aa' ? '/pkg-tools/tool-aa/index'") >= 0, 'classinfo 入口未映射 aa');
  p(classJs.indexOf("'?classId=' + (Number(this.data.viewClassId) || 0)") >= 0, '入口未透传 classId');
  p(classWxml.indexOf('data-key="aa"') >= 0, 'classinfo 小工具区未加 AA 入口');

  // 行为回放：真跑纯函数
  const m = loadFn(S.fn);
  p(m.toCents('10') === 1000, '元转分错误（10→1000）');
  p(m.toCents('10.5') === 1050, '小数元转分错误（10.5→1050）');
  p(m.toCents('10.34') === 1034, '两位小数转分错误');
  p(m.toCents('0.29') === 29 && m.toCents('19.99') === 1999, '小数转分发生浮点漂移（应四舍五入到分）');
  p(m.toCents('abc') === null, '非法金额未返回 null');
  p(m.toCents('') === 0, '空金额应转 0');
  p(m.formatCents(334) === '3.34' && m.formatCents(333) === '3.33', '分转元文本错误');
  const r = m.split(1000, 3);
  p(r.shares.length === 3 && r.shares[0] === 334 && r.shares[1] === 333 && r.shares[2] === 333,
  '10元3人均摊错误（应 334/333/333，余数给前 N 人）');
  p(r.shares.reduce((a, b) => a + b, 0) === 1000, '分账合计不等于总额');
  const r2 = m.split(100, 3);
  p(r2.shares[0] === 34 && r2.shares[1] === 33 && r2.shares[2] === 33, '1元3人均摊错误');
  p(m.normalizePeople(0) === 1 && m.normalizePeople(101) === 100 && m.normalizePeople(3.7) === 3,
  '人数归一（1..100 / 取整）错误');
  const text = m.buildCopyText(r);
  p(text.indexOf('3.34') >= 0 && text.indexOf('3.33') >= 0 && text.indexOf('第1人') >= 0, '复制文案缺金额或序号');
  p(text.indexOf('undefined') < 0 && !/\d{7,}/.test(text), '复制文案含 undefined 或疑似学号/手机号');
  p(m.buildCopyText(m.split(0, 3)) !== '', '0 元也应有可复制文案');

  // 删空金额回到空态（独立验收退回整改，2026-12-20 card#995）
  const recomputeBody = (js.match(/_recompute\(\)\s*\{([\s\S]*?)\n  \}/) || [])[1] || '';
  p(recomputeBody.indexOf('.trim()') >= 0 && recomputeBody.indexOf("copyText: ''") >= 0 && recomputeBody.indexOf('shares: []') >= 0,
    '_recompute 未做删空回空态分支');
  function recomputeOf(amountInput) {
    const modAa = loadFn(S.fn);
    const themeStub = { rootClass: () => '', mount() {}, unmount() {} };
    const box = {
      module: { exports: {} }, exports: {}, console,
      require: (p) => (p.indexOf('aa-split') >= 0 ? modAa : themeStub),
      getApp: () => ({}), wx: {},
      Page: (def) => { box.__def = def; }
    };
    vm.runInNewContext(S.js, box, { filename: 'tool-aa/index.js' });
    const def = box.__def;
    const page = Object.assign({}, def.data);
    page.data = Object.assign({}, def.data);
    page.data.amountInput = amountInput;
    page.setData = function (patch) { Object.assign(this.data, patch); };
    def._recompute.call(page);
    return page.data;
  }
  const emptyState = recomputeOf('');
  p(emptyState.shares.length === 0 && emptyState.copyText === '' && emptyState.amountErr === false &&
    emptyState.totalCents === 0 && emptyState.sumCents === 0 && emptyState.sumText === '0.00',
    '删空金额未回空态（生成 0 元账单）');
  p(recomputeOf('   ').shares.length === 0, '纯空格金额未回空态');
  const filledState = recomputeOf('10');
  p(filledState.shares.length === 3 && filledState.copyText !== '', '正常金额分账被空态分支误伤');

  return out;
}

const fails = judge(RAW);
if (fails.length) {
  console.error('[check-aa-split] FAIL ' + fails.length + ':');
  fails.forEach((f) => console.error('  - ' + f));
  process.exit(1);
}

function mutate(name, patch) {
  const S = Object.assign({}, RAW);
  patch(S);
  let f;
  try { f = judge(S); } catch (e) { return; }
  if (!f.length) { console.error('[check-aa-split] 变异未翻红: ' + name); process.exit(1); }
}
mutate('纯函数缺 toCents', (S) => { S.fn = S.fn.replace('function toCents(', 'function _toCents('); });
mutate('元转分改用浮点乘', (S) => { S.fn = S.fn.replace('return yuan * 100 + Number(padded);', 'return Number(s) * 100;'); });
mutate('余数分给后 N 人', (S) => { S.fn = S.fn.replace('i < remainder ? 1 : 0', 'i >= n - remainder ? 1 : 0'); });
mutate('页面未 require', (S) => { S.js = S.js.replace("require('../utils/aa-split')", "require('../utils/_x')"); });
mutate('清空不清金额', (S) => { S.js = S.js.replace("amountInput: '', peopleInput: '3'", "amountInput: this.data.amountInput, peopleInput: '3'"); });
mutate('复制改 bindtap', (S) => { S.wxml = S.wxml.replace('catchtap="onCopy"', 'bindtap="onCopy"'); });
mutate('app.json 未注册', (S) => { S.app = S.app.replace('"tool-aa/index"', '"tool-xx/index"'); });
mutate('入口未映射 aa', (S) => { S.classJs = S.classJs.replace("key === 'aa' ? '/pkg-tools/tool-aa/index'", "key === 'aa' ? ''"); });
mutate('删空回空态分支失效', (S) => { S.js = S.js.replace("if (!String(this.data.amountInput == null ? '' : this.data.amountInput).trim()) {", "if (false) {"); });

console.log('[check-aa-split] PASS — 静态断言 + 行为回放 + 9 组变异自证全绿');
