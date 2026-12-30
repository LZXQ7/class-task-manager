#!/usr/bin/env node
/**
 * 门禁：随机排序「仅重排未完成接力 + 单组/未完成名单一键复制」（2026-12-30 方案3）
 * ------------------------------------------------------------
 * 静态锁 + 纯函数真源回放 + 页面方法体回放 + 内存变异自证（M1/M2/M5）：
 *  ① reshuffleUndoneOrder / reshuffleUndoneGroups 仅重洗未完成槽位，已完成原位锁死、
 *     组人数守恒、组长每非空组恰 1 位、未完成<2 fail-closed、rnd 可注入做确定性回放；
 *  ② singleGroupText / undoneSummaryText 只派生复制文本，6+ 位数字打码、全完成/空组返回空串；
 *  ③ 页面 onReshuffleUndone / onCopyUndone / onCopyGroup 复用唯一真源，重排后清撤回栈、
 *     退出互换态、同步进度与本地暂存，catchtap 隔离勾选与互换手势。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (t) => String(t || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const stripWxml = (t) => String(t || '').replace(/<!--[\s\S]*?-->/g, '');

const REL = {
  util: 'miniprogram/pkg-tools/utils/random-tools.js',
  js: 'miniprogram/pkg-tools/tool-shuffle/index.js',
  wxml: 'miniprogram/pkg-tools/tool-shuffle/index.wxml',
  wxss: 'miniprogram/pkg-tools/tool-shuffle/index.wxss'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function methodBody(src, name) {
  const m = new RegExp('\\b' + name + '\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n  \\}').exec(src);
  return m ? m[1] : '';
}
function topFnBody(src, name) {
  const m = new RegExp('function ' + name + '\\([^)]*\\)\\s*\\{').exec(src);
  if (!m) return '';
  let i = m.index + m[0].length, depth = 1;
  while (i < src.length && depth > 0) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') depth--;
    i++;
  }
  return src.slice(m.index, i);
}
function loadUtil(src) {
  const box = { module: { exports: {} }, exports: {} };
  new Function('module', 'exports', src)(box.module, box.exports);
  return box.module.exports;
}
/** 从 marker 起替换首个锚点（避开同名片段在前方函数重复出现导致变异打偏，M2） */
function patchFrom(src, marker, from, to) {
  const i = src.indexOf(marker);
  if (i < 0) return src;
  return src.slice(0, i) + src.slice(i).replace(from, to);
}

function audit(S) {
  const out = [];
  const ck = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js);
  const wxml = stripWxml(S.wxml);
  const util = S.util;

  /* ---- 静态锁：唯一真源导出与 fail-closed 守卫 ---- */
  ['maskLongDigits', 'reshuffleUndoneOrder', 'reshuffleUndoneGroups', 'singleGroupText', 'undoneSummaryText']
    .forEach((fn) => {
      ck(util.indexOf('function ' + fn + '(') >= 0, '真源缺 ' + fn + ' 单一函数');
      ck(new RegExp('module\\.exports[\\s\\S]{0,900}\\b' + fn + '\\b').test(util), '真源未导出 ' + fn);
    });
  ck(util.indexOf('/\\d{6,}/g') >= 0, '缺连续 6+ 位数字打码口径');
  const orderBody = topFnBody(util, 'reshuffleUndoneOrder');
  ck(!!orderBody && /if \(slots\.length < 2\) return out;/.test(orderBody), 'reshuffleUndoneOrder 缺未完成<2 fail-closed');
  ck(!!orderBody && /shuffle\(slots\.map\(\(k\) => out\[k\]\), rnd\)/.test(orderBody), 'reshuffleUndoneOrder 未走无偏 shuffle');
  ck(!!orderBody && /return out\.map\(\(r, k\) => Object\.assign\(\{\}, r, \{ no: k \+ 1 \}\)\);/.test(orderBody),
    'reshuffleUndoneOrder 未重编 no:1..N');
  const grpBody = topFnBody(util, 'reshuffleUndoneGroups');
  ck(!!grpBody && /if \(slots\.length < 2\) return list;/.test(grpBody), 'reshuffleUndoneGroups 缺未完成<2 fail-closed');
  ck(!!grpBody && /shuffle\(slots\.map\(\(s\) => list\[s\.gi\]\.list\[s\.ri\]\), rnd\)/.test(grpBody),
    'reshuffleUndoneGroups 未走无偏 shuffle');
  ck(!!grpBody && /if \(hadLeader\)/.test(grpBody), 'reshuffleUndoneGroups 缺组长守恒维护');

  /* ---- 静态锁：页面接线与样式 ---- */
  ck(/catchtap="onReshuffleUndone"/.test(wxml) && /catchtap="onCopyUndone"/.test(wxml), '未完成接力操作栏未用 catchtap 接线');
  ck(/data-gi="\{\{g\._gi\}\}"[^>]*catchtap="onCopyGroup"/.test(wxml), '单组复制未传组下标或未按 catchtap 隔离');
  ck(/\.sh-undone-bar\s*\{/.test(S.wxss) && /\.sh-group-copy\s*\{/.test(S.wxss), '缺未完成栏/单组复制样式');
  const cssNew = S.wxss.slice(S.wxss.indexOf('/* 2026-12-30 方案3'));
  ck(cssNew.indexOf('#') < 0 && /var\(--brand\)/.test(cssNew), '方案3样式含硬编码色或缺主题令牌');
  /* rework-1：组标题 flex 两端对齐 + 单组复制去浮动、复制组 rawGi 严格校验 */
  ck(/\.sh-group-t\s*\{[^}]*display:\s*flex;[^}]*align-items:\s*center;[^}]*justify-content:\s*space-between;/.test(S.wxss),
    '组标题 .sh-group-t 未改 flex 两端对齐');
  ck(/\.sh-group-copy\s*\{[^}]*\}/.test(S.wxss) && !/\.sh-group-copy\s*\{[^}]*float:\s*right/.test(S.wxss),
    '单组复制 .sh-group-copy 仍用 float:right 易溢入下方行');
  const bCopyGroupStatic = methodBody(js, 'onCopyGroup');
  ck(!!bCopyGroupStatic && /typeof rawGi !== 'boolean'/.test(bCopyGroupStatic)
    && /\/\^\\d\+\$\/\.test\(String\(rawGi\)\.trim\(\)\)/.test(bCopyGroupStatic)
    && /gi < \(this\.data\.groups \|\| \[\]\)\.length/.test(bCopyGroupStatic),
    'onCopyGroup 缺原始 rawGi 非空非负整数与越界校验');
  ['onReshuffleUndone', 'onCopyUndone', 'onCopyGroup'].forEach((fn) => {
    ck(!!methodBody(js, fn), '页面缺 ' + fn + ' 方法体');
  });
  ck(/rt\.reshuffleUndoneGroups\(this\.data\.groups\)/.test(js) && /rt\.reshuffleUndoneOrder\(this\.data\.rows\)/.test(js),
    '页面未复用重排唯一真源');
  ck(/rt\.undoneSummaryText\(this\.data\.outputMode, this\.data\.rows, this\.data\.groups, this\.data\.stampText\)/.test(js),
    '复制未完成未复用唯一真源');
  ck(/rt\.singleGroupText\(g, this\.data\.stampText\)/.test(js), '单组复制未复用唯一真源');
  ck(/onReshuffleUndone[\s\S]{0,700}this\._clearDefer\(\)/.test(js), '重排未完成未清顺延撤回栈');
  ck(/onReshuffleUndone[\s\S]{0,700}\{ swapMode: false, swapFirst: null \}/.test(js), '重排未完成未退出互换态');
  ck(/onReshuffleUndone[\s\S]{0,700}this\._recomputeProgress\(\); this\._save\(\)/.test(js),
    '重排未完成未同步进度与本地暂存');

  /* ---- 纯函数真源回放 ---- */
  let m;
  try { m = loadUtil(util); } catch (e) { out.push('random-tools 无法加载：' + e.message); }
  if (m) {
    // reshuffleUndoneOrder：rnd=()=>0 对 [甲,丙,丁] 洗成 [丙,丁,甲]，已完成槽位 1（乙）锁死
    const rows = [
      { id: '1', no: 1, name: '甲', done: false },
      { id: '2', no: 2, name: '乙', done: true },
      { id: '3', no: 3, name: '丙', done: false },
      { id: '4', no: 4, name: '丁', done: false }
    ];
    const snap = JSON.stringify(rows);
    const ro = m.reshuffleUndoneOrder(rows, () => 0);
    ck(JSON.stringify(rows) === snap, 'reshuffleUndoneOrder 污染入参');
    ck(ro.map((r) => r.name).join(',') === '丙,乙,丁,甲', 'reshuffleUndoneOrder 已完成位未锁死或洗牌错误');
    ck(ro.map((r) => r.no).join(',') === '1,2,3,4', 'reshuffleUndoneOrder 未重编 no:1..N');
    ck(ro[1].done === true && ro[0].done === false && ro[2].done === false && ro[3].done === false,
      'reshuffleUndoneOrder 篡改完成态');
    const few = [{ id: '1', no: 1, name: '甲', done: false }, { id: '2', no: 2, name: '乙', done: true }];
    const fewOut = m.reshuffleUndoneOrder(few, () => 0);
    ck(fewOut.map((r) => r.name).join(',') === '甲,乙' && fewOut !== few, 'reshuffleUndoneOrder 未完成<2 未 fail-closed');
    const allDone = [{ id: '1', no: 1, name: '甲', done: true }, { id: '2', no: 2, name: '乙', done: true }];
    ck(m.reshuffleUndoneOrder(allDone, () => 0).map((r) => r.name).join(',') === '甲,乙', '全完成列表重排应原样');

    // reshuffleUndoneGroups：已完成原位锁死、组人数守恒、每非空组恰 1 位组长
    const groups = [
      { title: '第1组', list: [
        { id: 'a', name: '张三', done: false, leader: true },
        { id: 'b', name: '李四', done: true },
        { id: 'c', name: '王五', done: false }
      ] },
      { title: '第2组', list: [{ id: 'd', name: '赵六', done: false }, { id: 'e', name: '孙七', done: false }] }
    ];
    const gsnap = JSON.stringify(groups);
    const rgId = m.reshuffleUndoneGroups(groups, () => 0.99);
    ck(JSON.stringify(groups) === gsnap, 'reshuffleUndoneGroups 污染入参');
    ck(rgId[0].list.length === 3 && rgId[1].list.length === 2, 'reshuffleUndoneGroups 破坏组人数守恒');
    ck(rgId[0].list[1].done === true && rgId[0].list[1].name === '李四', 'reshuffleUndoneGroups 已完成位未锁死');
    ck(rgId[0].list.filter((x) => x.leader).length === 1 && rgId[1].list.filter((x) => x.leader).length === 1,
      'reshuffleUndoneGroups 组长数未守恒');
    const rg0 = m.reshuffleUndoneGroups(groups, () => 0);
    ck(JSON.stringify(groups) === gsnap, 'reshuffleUndoneGroups 二次调用污染入参');
    ck(rg0[0].list[1].done === true && rg0[0].list[1].name === '李四', 'reshuffleUndoneGroups 洗牌移动了已完成项');
    ck(rg0[0].list.length === 3 && rg0[1].list.length === 2, 'reshuffleUndoneGroups 洗牌破坏组人数');
    ck(rg0[0].list.filter((x) => x.leader).length === 1 && rg0[1].list.filter((x) => x.leader).length === 1,
      'reshuffleUndoneGroups 洗牌后每非空组未恰 1 位组长');
    ck(!rg0.some((g) => g.list.some((x) => Object.prototype.hasOwnProperty.call(x, 'leader') && x.leader === undefined)),
      'reshuffleUndoneGroups 写 leader:undefined 脏键');
    const gFew = [{ title: '第1组', list: [{ id: 'a', name: '张三', done: false }, { id: 'b', name: '李四', done: true }] }];
    const gFewOut = m.reshuffleUndoneGroups(gFew, () => 0);
    ck(gFewOut[0].list[0].name === '张三' && gFewOut !== gFew, 'reshuffleUndoneGroups 未完成<2 未 fail-closed');

    // 脱敏与复制文本
    ck(m.maskLongDigits('20260907张三') === '20****07张三', 'maskLongDigits 6+ 位数字未打码');
    const sg = m.singleGroupText({ title: '第1组', list: [
      { name: '张三', leader: true, done: false },
      { name: '20260907李四', done: true }
    ] }, '2026-12-30 09:00');
    ck(sg.indexOf('1. 张三（组长）') >= 0 && sg.indexOf('2. 20****07李四（已完成）') >= 0,
      'singleGroupText 组长/已完成标记或打码错误');
    ck(sg.indexOf('20260907') < 0, 'singleGroupText 泄漏连续 6+ 位数字');
    ck(m.singleGroupText({ title: '空组', list: [] }, 't') === '', '空组应返回空串');
    const uo = m.undoneSummaryText('order', rows, [], '2026-12-30 09:00');
    ck(uo.indexOf('剩余 3 位：') >= 0 && uo.indexOf('1. 甲') >= 0 && uo.indexOf('乙') < 0,
      'undoneSummaryText 顺序模式未排除已完成');
    const ug = m.undoneSummaryText('group', [], groups, '2026-12-30 09:00');
    ck(ug.indexOf('第1组（2 人）：') >= 0 && ug.indexOf('张三（组长）') >= 0 && ug.indexOf('李四') < 0,
      'undoneSummaryText 分组模式未排除已完成或漏组长标');
    ck(m.undoneSummaryText('order', [{ id: '1', name: '甲', done: true }], [], 't') === '',
      '全完成顺序模式应返回空串');
    ck(m.undoneSummaryText('group', [], [{ title: '第1组', list: [{ id: 'a', name: '甲', done: true }] }], 't') === '',
      '全完成分组模式应返回空串');
  }

  /* ---- 页面方法体行为回放 ---- */
  const bReshuffle = methodBody(js, 'onReshuffleUndone');
  const bCopyUndone = methodBody(js, 'onCopyUndone');
  const bCopyGroup = methodBody(js, 'onCopyGroup');
  if (bReshuffle && bCopyUndone && bCopyGroup && m) {
    const mkCtx = (outputMode) => {
      const c = {
        data: {
          hasResult: true, outputMode,
          rows: [
            { id: '1', no: 1, name: '甲', done: false },
            { id: '2', no: 2, name: '乙', done: true },
            { id: '3', no: 3, name: '丙', done: false },
            { id: '4', no: 4, name: '丁', done: false }
          ],
          groups: [
            { title: '第1组', list: [
              { id: 'a', name: '张三', done: false },
              { id: 'b', name: '李四', done: true },
              { id: 'c', name: '王五', done: false }
            ] },
            { title: '第2组', list: [{ id: 'd', name: '赵六', done: false }, { id: 'e', name: '孙七', done: false }] }
          ],
          swapMode: true, swapFirst: { gi: 0, ri: 0 }, stampText: '2026-12-30 09:00', classId: 1
        },
        deferCleared: false, progressRecomputed: false, saved: false,
        _clearDefer() { c.deferCleared = true; },
        _recomputeProgress() { c.progressRecomputed = true; },
        _save() { c.saved = true; },
        setData(o, cb) { Object.assign(this.data, o); if (typeof cb === 'function') cb(); }
      };
      return c;
    };
    const toasts = [];
    const copied = [];
    const wxStub = { showToast(o) { toasts.push(o.title); } };
    const rtStub = Object.assign({}, m, {
      vibrate() { rtStub.vibrated = true; },
      copyText(t) { copied.push(t); }
    });
    const call = (body, ctx, arg) => new Function('rt', 'wx', 'e', body).call(ctx, rtStub, wxStub, arg);

    const cOrder = mkCtx('order');
    call(bReshuffle, cOrder);
    ck(cOrder.deferCleared && cOrder.progressRecomputed && cOrder.saved && rtStub.vibrated === true,
      '回放 order：重排未完成未清栈/同步进度/存本地/震动');
    ck(cOrder.data.swapMode === false && cOrder.data.swapFirst === null, '回放 order：重排未退出互换态');
    ck(cOrder.data.rows[1].done === true && cOrder.data.rows[1].name === '乙', '回放 order：已完成项被移动');
    ck(cOrder.data.rows.map((r) => r.no).join(',') === '1,2,3,4', '回放 order：no 未重编');

    rtStub.vibrated = false;
    const cGroup = mkCtx('group');
    call(bReshuffle, cGroup);
    ck(cGroup.data.groups[0].list[1].done === true && cGroup.data.groups[0].list[1].name === '李四',
      '回放 group：已完成项被移动');
    ck(cGroup.data.groups[0].list.length === 3 && cGroup.data.groups[1].list.length === 2,
      '回放 group：组人数不守恒');
    ck(cGroup.saved && rtStub.vibrated === true, '回放 group：未存本地或震动');

    const cFew = mkCtx('order');
    cFew.data.rows = [{ id: '1', no: 1, name: '甲', done: false }, { id: '2', no: 2, name: '乙', done: true }];
    const before = JSON.stringify(cFew.data.rows);
    toasts.length = 0;
    call(bReshuffle, cFew);
    ck(JSON.stringify(cFew.data.rows) === before && toasts.indexOf('未完成不足 2 人，无需重排') >= 0,
      '回放：未完成<2 未友好提示或误重排');

    const cCopy = mkCtx('order');
    copied.length = 0;
    call(bCopyUndone, cCopy);
    ck(copied.length === 1 && copied[0].indexOf('剩余 3 位：') >= 0 && copied[0].indexOf('乙') < 0,
      '回放：复制未完成文本错误');
    cCopy.data.rows = [{ id: '1', no: 1, name: '甲', done: true }];
    toasts.length = 0; copied.length = 0;
    call(bCopyUndone, cCopy);
    ck(copied.length === 0 && toasts.some((t) => t.indexOf('全部完成') >= 0), '回放：全完成复制未完成未友好提示');

    const cGroupCopy = mkCtx('group');
    copied.length = 0;
    call(bCopyGroup, cGroupCopy, { currentTarget: { dataset: { gi: 1 } } });
    ck(copied.length === 1 && copied[0].indexOf('第2组 · 随机排序') >= 0 && copied[0].indexOf('赵六') >= 0,
      '回放：复制本组未取对应组');
    toasts.length = 0; copied.length = 0;
    call(bCopyGroup, cGroupCopy, { currentTarget: { dataset: { gi: 9 } } });
    ck(copied.length === 0 && toasts.some((t) => t.indexOf('暂无成员') >= 0), '回放：越界组复制未友好提示');

    /* rework-1：非法 gi（空串/null/空白/false/true/负/小数/非数字）均不得误复制第 1 组 */
    ['', null, undefined, '   ', false, true, '-1', '1.5', 'abc', {}, 9, -1].forEach((badGi) => {
      toasts.length = 0; copied.length = 0;
      call(bCopyGroup, cGroupCopy, { currentTarget: { dataset: { gi: badGi } } });
      ck(copied.length === 0 && toasts.indexOf('该组暂无成员') >= 0,
        '回放：非法 gi=' + JSON.stringify(badGi) + ' 误复制第 1 组或未友好提示');
    });
    copied.length = 0; toasts.length = 0;
    call(bCopyGroup, cGroupCopy, { currentTarget: { dataset: { gi: 0 } } });
    ck(copied.length === 1 && copied[0].indexOf('第1组 · 随机排序') >= 0, '回放：合法数字下标 0 仍复制第 1 组');
    copied.length = 0;
    call(bCopyGroup, cGroupCopy, { currentTarget: { dataset: { gi: '1' } } });
    ck(copied.length === 1 && copied[0].indexOf('第2组 · 随机排序') >= 0, '回放：合法字符串下标 "1" 仍复制第 2 组');
  }
  return out;
}

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const base = audit(RAW);
if (base.length) base.forEach(bad);
else ok('全部基础判据通过（静态 + 纯函数真源回放 + 页面方法体回放）');

function mutate(label, key, from, to) {
  if (RAW[key].indexOf(from) < 0) { bad(label + '：变异锚点未命中'); return; }
  const S = Object.assign({}, RAW);
  S[key] = RAW[key].replace(from, to);
  const res = audit(S);
  if (res.length) ok(label + '：变异后翻红 ' + res.length + ' 项');
  else bad(label + '：变异后仍全绿（门禁失效）');
}
function mutateFrom(label, key, marker, from, to) {
  if (patchFrom(RAW[key], marker, from, to) === RAW[key]) { bad(label + '：变异锚点未命中'); return; }
  const S = Object.assign({}, RAW);
  S[key] = patchFrom(RAW[key], marker, from, to);
  const res = audit(S);
  if (res.length) ok(label + '：变异后翻红 ' + res.length + ' 项');
  else bad(label + '：变异后仍全绿（门禁失效）');
}

mutateFrom('变异1 顺序重排不做无偏洗牌', 'util', 'function reshuffleUndoneOrder',
  'const items = shuffle(slots.map((k) => out[k]), rnd);', 'const items = slots.map((k) => out[k]);');
mutateFrom('变异2 顺序重排不锁已完成项', 'util', 'function reshuffleUndoneOrder',
  'if (!(r && r.done)) slots.push(k);', 'slots.push(k);');
mutateFrom('变异3 顺序重排不重编 no', 'util', 'function reshuffleUndoneOrder',
  'return out.map((r, k) => Object.assign({}, r, { no: k + 1 }));', 'return out;');
mutateFrom('变异4 顺序重排放宽未完成<2', 'util', 'function reshuffleUndoneOrder',
  'if (slots.length < 2) return out;', 'if (slots.length < 1) return out;');
mutateFrom('变异5 分组重排不做无偏洗牌', 'util', 'function reshuffleUndoneGroups',
  'const items = shuffle(slots.map((s) => list[s.gi].list[s.ri]), rnd);',
  'const items = slots.map((s) => list[s.gi].list[s.ri]);');
mutateFrom('变异6 分组重排不维护组长', 'util', 'function reshuffleUndoneGroups',
  'if (hadLeader) {', 'if (false) {');
mutateFrom('变异7 分组重排移动已完成项', 'util', 'function reshuffleUndoneGroups',
  'if (!(it && it.done)) slots.push({ gi, ri });', 'slots.push({ gi, ri });');
mutate('变异8 连续 6+ 位数字不打码', 'util', 'replace(/\\d{6,}/g', 'replace(/\\d{99,}/g');
mutateFrom('变异9 单组复制丢组长标', 'util', 'function singleGroupText',
  "+ (it.leader ? '（组长）' : '')", "+ ''");
mutateFrom('变异10 未完成名单不排除已完成', 'util', 'function undoneSummaryText',
  'const undone = (rows || []).filter((it) => it && !it.done && it.name);',
  'const undone = (rows || []).filter((it) => it && it.name);');
mutate('变异11 仅重排未完成改 bindtap', 'wxml', 'catchtap="onReshuffleUndone"', 'bindtap="onReshuffleUndone"');
mutate('变异12 复制本组不传组下标', 'wxml', 'data-gi="{{g._gi}}" catchtap="onCopyGroup"', 'catchtap="onCopyGroup"');
mutateFrom('变异13 页面重排不清撤回栈', 'js', 'onReshuffleUndone()', 'this._clearDefer();', '');
mutateFrom('变异14 页面重排不退出互换态', 'js', 'onReshuffleUndone()',
  '{ swapMode: false, swapFirst: null }', '{}');
mutateFrom('变异15 页面重排不同步进度与暂存', 'js', 'onReshuffleUndone()',
  'this._recomputeProgress(); this._save();', 'this._recomputeProgress();');
mutateFrom('变异16 单组复制固定取第1组', 'js', 'onCopyGroup(e)',
  'rt.singleGroupText(g, this.data.stampText)', 'rt.singleGroupText(this.data.groups[0], this.data.stampText)');
mutate('变异17 删除单组复制样式', 'wxss', '.sh-group-copy {', '.sh-group-copy-x {');
mutateFrom('变异18 复制组下标0退回无原始校验', 'js', 'onCopyGroup(e)',
  "    const okGi = rawGi != null && rawGi !== '' && typeof rawGi !== 'boolean'\n      && /^\\d+$/.test(String(rawGi).trim());\n    const gi = okGi ? Number(String(rawGi).trim()) : -1;",
  '    const gi = Number(rawGi);\n    const okGi = Number.isInteger(gi);');
mutate('变异19 组标题退回非 flex 布局', 'wxss',
  '.sh-group-t {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;',
  '.sh-group-t {\n  display: block;');
mutate('变异20 单组复制恢复 float:right', 'wxss',
  '.sh-group-copy {\n  font-size: 20rpx;',
  '.sh-group-copy {\n  float: right; font-size: 20rpx;');

console.log(failed === 0
  ? '✅ check-shuffle-undone-relay 全部通过（静态 + 纯函数回放 + 页面回放 + 20 组变异自证）'
  : '❌ check-shuffle-undone-relay 失败 ' + failed + ' 项');
process.exit(failed === 0 ? 0 : 1);
