#!/usr/bin/env node
/**
 * 门禁：选人即时搜索单一真源（2026-12-13，移植 0843 未被 1.0.9.40 覆盖的交互）
 * ============================================================
 * 守四件事：
 *   ① 纯函数 member-search.displayMembers 真跑：空词原样返回、姓名模糊、学号/尾号
 *      数字片段（含前导零）、不改传入数组；
 *   ② duty-sheet 的 SWAP/REASSIGN/ADD/DUAL 只把展示数组换成 displayCandidates，
 *      原 candidates 与 onPickTo / onSubmitAdjust 提交链路不动；
 *   ③ pages/duty 演讲换人/双向对调复用同一真源，只改展示，本人/同场次过滤不动；
 *   ④ 搜索态在关闭/取消/提交成功/重开时清空，不残留旧筛选（M5）。
 * 末尾带变异自证：改坏任一契约必须各自翻红（M2 假绿防线）。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

let bad = 0;
const ok = (m) => console.log('PASS  ' + m);
const fail = (m) => { bad++; console.log('FAIL  ' + m); };
function expect(cond, label, problems) { if (!cond) problems.push(label); }

function loadUtil(src) {
  // 1.0.9.67：member-search 依赖离线拼音首字母真源，vm 里 filename 是相对名，按真源路径解析。
  const sandbox = {
    module: { exports: {} }, exports: {}, console, String, Number, Array, Object,
    require: (id) => (id === './pinyin-initials'
      ? require(path.join(ROOT, 'miniprogram/utils/pinyin-initials.js')) : {})
  };
  vm.runInNewContext(src, sandbox, { filename: 'member-search.js' });
  return sandbox.module.exports;
}

function methodBody(src, name) {
  const m = new RegExp('\\n[ \\t]*' + name + '\\s*\\(').exec(src);
  if (!m) return '';
  const open = src.indexOf('{', m.index + m[0].length - 1);
  if (open < 0) return '';
  let d = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') d++;
    else if (src[i] === '}' && --d === 0) return src.slice(open, i + 1);
  }
  return '';
}

const S = {
  util: read('miniprogram/utils/member-search.js'),
  sheetJs: read('miniprogram/components/duty-sheet/index.js'),
  sheetWxml: read('miniprogram/components/duty-sheet/index.wxml'),
  dutyJs: read('miniprogram/pages/duty/index.js'),
  dutyWxml: read('miniprogram/pages/duty/index.wxml')
};

function judge(X) {
  const p = [];
  const utilSrc = stripJs(X.util);
  const sheetJs = stripJs(X.sheetJs);
  const dutyJs = stripJs(X.dutyJs);

  // ① 纯函数契约（真跑，不用 mock）
  expect(/function displayMembers\(list, keyword\)/.test(utilSrc), 'fnSignature', p);
  expect(/if \(!kw\) return rows;/.test(utilSrc), 'emptyPassthrough', p);
  expect(/String\(m\.name \|\| ''\)\.toLowerCase\(\)\.indexOf\(kw\)/.test(utilSrc), 'nameFuzzy', p);
  expect(/studentNo \|\| m\.no/.test(utilSrc) && /m\.seqText/.test(utilSrc), 'noAndSeq', p);
  const ms = loadUtil(X.util);
  const rows = [
    { id: 1, name: '张小明', studentNo: '000000000056', seq: 12, seqText: '12' },
    { id: 2, name: '李雷', studentNo: '000000000011', seq: 7, seqText: '07' },
    { id: 3, name: '韩梅梅', studentNo: '000000000088', seq: 33, seqText: '33' }
  ];
  expect(ms.displayMembers(rows, '') === rows, 'emptySameRef', p);
  expect(ms.displayMembers(rows, '   ').length === 3, 'blankSameResult', p);
  expect(ms.displayMembers(rows, '小明').map(x => x.id).join(',') === '1', 'nameMatch', p);
  expect(ms.displayMembers(rows, 'HAN').length === 0, 'nameCaseInsensitiveOnly', p);
  expect(ms.displayMembers(rows, '韩').map(x => x.id).join(',') === '3', 'nameMatch2', p);
  expect(ms.displayMembers(rows, '9956').map(x => x.id).join(',') === '1', 'studentNoMatch', p);
  expect(ms.displayMembers(rows, '07').map(x => x.id).join(',') === '2', 'tailMatch', p);
  expect(ms.displayMembers(rows, '不存在的同学').length === 0, 'noMatch', p);
  // ①a 1.0.9.71：混合词不得抠数字误命中公共学号前缀（与 tool-source/index.js:57 严格同源）
  expect(/const digits = \/\^\\d\+\$\/\.test\(kw\) \? kw : '';/.test(utilSrc), 'digitsPureGuard', p);
  expect(ms.displayMembers(rows, '不存在2').length === 0, 'mixedCnDigitNoLeak', p);
  expect(ms.displayMembers(rows, 'z6').length === 0 && ms.displayMembers(rows, 'a8').length === 0, 'mixedAlphaDigitNoLeak', p);
  expect(ms.displayMembers(rows, '9956').map(x => x.id).join(',') === '1'
    && ms.displayMembers(rows, '07').map(x => x.id).join(',') === '2', 'pureDigitsStillMatch', p);
  const before = JSON.stringify(rows);
  ms.displayMembers(rows, '韩');
  expect(JSON.stringify(rows) === before, 'noMutation', p);

  // ①b 1.0.9.67：拼音首字母 / 多音字 / 生僻字 / 高亮区间 / 原有中文回归
  expect(ms.matchName('示例成员01', 'sal') && ms.matchName('示例成员01', 'syl') &&
    ms.matchName('示例成员01', 'SAL') && ms.matchName('示例成员01', 'SYL'), 'pinyinSong', p);
  expect(ms.matchName('示例成员01', 'al') && ms.matchName('示例成员01', 'yl'), 'pinyinSub', p);
  expect(ms.matchName('示例成员13', 'my') && !ms.matchName('示例成员13', 'mm'), 'pinyinMeng', p);
  expect(ms.matchName('单田芳', 's') && ms.matchName('单田芳', 'c') &&
    ms.matchName('艾霖', 'al') && ms.matchName('艾霖', 'yl'), 'pinyinPolyphone', p);
  expect(ms.matchName('王曦', 'wx') && ms.matchName('陈玥', 'cy'), 'pinyinRare', p);
  const rr = ms.matchNameRange('示例成员01', 'yl');
  expect(!!rr && rr.start === 1 && rr.end === 3, 'pinyinRange', p);
  const cr = ms.matchNameRange('张小明', '明');
  expect(!!cr && cr.start === 2 && cr.end === 3, 'cnRange', p);
  expect(!ms.matchName('韩梅梅', 'HAN'), 'pinyinNoFalsePositive', p);
  expect(ms.displayMembers([{ name: '示例成员01' }, { name: '示例成员13' }], 'sal').length === 1, 'displayPinyin', p);

  // ② duty-sheet：搜索只派生展示数组，原 candidates 不动
  expect(/require\('\.\.\/\.\.\/utils\/member-search'\)/.test(X.sheetJs), 'sheetUtilWired', p);
  expect(/candidateKw: ''/.test(X.sheetJs) && /displayCandidates: \[\]/.test(X.sheetJs), 'sheetState', p);
  expect(/displayCandidates: ms\.displayMembers\(this\.data\.candidates, this\.data\.candidateKw\)/.test(sheetJs), 'sheetDisplayDerived', p);
  expect(/onCandidateSearch/.test(X.sheetJs) && /bindinput="onCandidateSearch"/.test(X.sheetWxml), 'sheetSearchWired', p);
  expect((X.sheetWxml.match(/wx:for="\{\{displayCandidates\}\}"/g) || []).length === 2, 'sheetGridUsesDisplay', p);
  expect(!/wx:for="\{\{candidates\}\}"/.test(X.sheetWxml), 'sheetNoRawGrid', p);
  expect(/toMemberId: Number\(e\.currentTarget\.dataset\.id\)/.test(sheetJs), 'sheetPickUnchanged', p);
  expect(/\(this\.data\.candidates \|\| \[\]\)\.find\(/.test(sheetJs), 'sheetSubmitUnchanged', p);
  expect(/没有匹配的同学，换个关键词试试/.test(X.sheetWxml), 'sheetEmptyHint', p);
  const closeBlock = (/show, dutyId/.test(X.sheetJs)
    ? (X.sheetJs.match(/'show, dutyId': function \(show, dutyId\) \{[\s\S]*?\n    \}/) || [''])[0] : '');
  expect(/candidateKw: '', displayCandidates: \[\]/.test(closeBlock), 'sheetCloseClears', p);
  expect(/candidateKw: '', displayCandidates: \[\]/.test(methodBody(X.sheetJs, 'onCancelAdjust')), 'sheetCancelClears', p);
  expect(/candidateKw: '', displayCandidates: \[\]/.test(methodBody(X.sheetJs, 'onSubmitAdjust')), 'sheetSubmitClears', p);

  // ③ 演讲弹层复用同一真源（搜索只改展示，原候选与提交不动）
  expect(/require\('\.\.\/\.\.\/utils\/member-search'\)/.test(X.dutyJs), 'dutyUtilWired', p);
  expect(/spSwapDisplay: ms\.displayMembers\(this\.data\.spSwapCandidates, kw\)/.test(dutyJs), 'dutySwapDisplay', p);
  expect(/spExchangeDisplay: ms\.displayMembers\(this\.data\.spExchangeCandidates, kw\)/.test(dutyJs), 'dutyExchangeDisplay', p);
  expect(/bindinput="onSpSwapSearch"/.test(X.dutyWxml)
    && /bindinput="onSpExchangeSearch"/.test(X.dutyWxml), 'dutySearchWired', p);
  expect(/wx:for="\{\{spSwapDisplay\}\}"/.test(X.dutyWxml)
    && /wx:for="\{\{spExchangeDisplay\}\}"/.test(X.dutyWxml)
    && !/wx:for="\{\{spSwapCandidates\}\}"/.test(X.dutyWxml)
    && !/wx:for="\{\{spExchangeCandidates\}\}"/.test(X.dutyWxml), 'dutyGridUsesDisplay', p);
  expect(/spSwapKw: '', spSwapDisplay: \[\]/.test(methodBody(X.dutyJs, 'onSpSwapClose'))
    && /spExchangeKw: '', spExchangeDisplay: \[\]/.test(methodBody(X.dutyJs, 'onSpExchangeClose')), 'dutyCloseClears', p);
  return p;
}

console.log('===== check-member-search：选人即时搜索单一真源 =====');
const problems = judge(S);
problems.forEach(fail);
if (!problems.length) ok('全部判据通过（真函数回放 + 四处静态接线与清空语义）');

console.log('\n── 变异自证');
let pass = 0, miss = 0;
function mutate(name, patch, label) {
  const X = Object.assign({}, S, patch);
  const p = judge(X);
  if (p.indexOf(label) >= 0) { pass++; console.log('  ✓ 抓到 → ' + name); }
  else { miss++; console.log('  ✗ 漏放 → ' + name + '（期望 ' + label + '，实得 ' + p.join(',') + '）'); }
}
mutate('空关键词不再原样返回（无谓重建渲染）',
  { util: S.util.replace('if (!kw) return rows;', 'if (!kw) return [];') }, 'emptySameRef');
mutate('姓名匹配改成精确相等（失去模糊）',
  { util: S.util.replace("String(m.name || '').toLowerCase().indexOf(kw) >= 0", "String(m.name || '') === kw") }, 'nameMatch');
mutate('学号/尾号匹配整段被删',
  { util: S.util.replace("if (no && no.indexOf(digits) >= 0) return true;", '') }, 'studentNoMatch');
mutate('前导零序号匹配被删（07 漏人）',
  { util: S.util.replace('if (m.seqText) seqs.push(String(m.seqText).replace(/\\D/g, \'\'));', '') }, 'tailMatch');
mutate('拼音首字母命中被删（displayMembers 不再复用真源）',
  { util: S.util.replace('if (initialsRange(m.name, kw)) return true;', '') }, 'displayPinyin');
mutate('拼音前缀剪枝被删（多字首字母失配）',
  { util: S.util.replace('if (k.indexOf(np) === 0) next.push(np);', '') }, 'pinyinSong');
mutate('数字提取退回混合词抠数字（误命中全班）',
  { util: S.util.replace("const digits = /^\\d+$/.test(kw) ? kw : '';", "const digits = kw.replace(/\\D/g, '');") }, 'mixedCnDigitNoLeak');
mutate('duty-sheet 搜索不再作用于展示数组',
  { sheetJs: S.sheetJs.replace('displayCandidates: ms.displayMembers(this.data.candidates, this.data.candidateKw)', 'displayCandidates: this.data.candidates') }, 'sheetDisplayDerived');
mutate('duty-sheet 候选网格退回原数组（搜索白输）',
  { sheetWxml: S.sheetWxml.replace(/wx:for="\{\{displayCandidates\}\}"/g, 'wx:for="{{candidates}}"') }, 'sheetGridUsesDisplay');
mutate('duty-sheet 取消调整不清关键词（残留旧筛选）',
  { sheetJs: (() => {
    const body = methodBody(S.sheetJs, 'onCancelAdjust');
    return S.sheetJs.replace(body, body.replace("candidateKw: '', displayCandidates: []", ''));
  })() }, 'sheetCancelClears');
mutate('duty-sheet 提交成功不清关键词（残留旧筛选）',
  { sheetJs: (() => {
    const body = methodBody(S.sheetJs, 'onSubmitAdjust');
    return S.sheetJs.replace(body, body.replace("candidateKw: '', displayCandidates: []", ''));
  })() }, 'sheetSubmitClears');
mutate('演讲换人搜索不再复用真源',
  { dutyJs: S.dutyJs.replace('spSwapDisplay: ms.displayMembers(this.data.spSwapCandidates, kw)', 'spSwapDisplay: this.data.spSwapCandidates') }, 'dutySwapDisplay');
mutate('演讲对调搜索不再复用真源',
  { dutyJs: S.dutyJs.replace('spExchangeDisplay: ms.displayMembers(this.data.spExchangeCandidates, kw)', 'spExchangeDisplay: this.data.spExchangeCandidates') }, 'dutyExchangeDisplay');
mutate('演讲弹层网格退回原候选（搜索失效）',
  { dutyWxml: S.dutyWxml.replace('wx:for="{{spSwapDisplay}}"', 'wx:for="{{spSwapCandidates}}"') }, 'dutyGridUsesDisplay');
mutate('演讲弹层关闭不清关键词（残留旧筛选）',
  { dutyJs: S.dutyJs.replace("this.setData({ spSwapShow: false, spSwapKw: '', spSwapDisplay: [] });", 'this.setData({ spSwapShow: false });') }, 'dutyCloseClears');

console.log('\n通过=' + pass + ' 漏放=' + miss + ' 主判据失败=' + problems.length);
process.exit(problems.length || miss ? 1 : 0);
