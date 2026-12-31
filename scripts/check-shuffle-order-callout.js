#!/usr/bin/env node
/**
 * 门禁：随机排序「顺序排队现场叫号台与暂缓顺延」（2026-12-26 方案3）
 * ------------------------------------------------------------
 * 静态锁 + 纯函数真源回放 + 页面方法体回放 + 内存变异自证（M2/M5）：
 *  ① deriveOrderCallout 取首/次未完成项与 allDone，不改入参；
 *  ② deferOrderRow 将目标未完成项移至未完成区队尾并重编 no:1..N，
 *     已完成项原位不动，未完成<2 / 目标已完成 / 越界 fail-closed 原样返回副本；
 *  ③ 叫号台仅在 hasResult && outputMode==='order' 渲染，与下方列表/复制发群共用 rows 真源
 *     并同步 _recomputeProgress + _save；切源/切模式/再排/重置勾选/完成推进清撤回栈。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (t) => String(t || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const stripWxml = (t) => String(t || '').replace(/<!--[\s\S]*?-->/g, '');

const REL = {
  js: 'miniprogram/pkg-tools/tool-shuffle/index.js',
  wxml: 'miniprogram/pkg-tools/tool-shuffle/index.wxml',
  wxss: 'miniprogram/pkg-tools/tool-shuffle/index.wxss',
  util: 'miniprogram/pkg-tools/utils/random-tools.js'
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

function audit(S) {
  const out = [];
  const ck = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js);
  const wxml = stripWxml(S.wxml);

  /* ---- 静态接线 ---- */
  ck(/callout: null/.test(js) && /deferUndoLabel: ''/.test(js), '叫号台/撤回态初值缺失');
  ck(/wx:if="\{\{hasResult && outputMode === 'order' && callout\}\}"/.test(wxml), '叫号台未按 hasResult && order 门控');
  ck(/catchtap="onCalloutDone"/.test(wxml) && /catchtap="onCalloutDefer"/.test(wxml)
    && /catchtap="onCalloutUndo"/.test(wxml), '完成/顺延/撤销按钮未接线');
  ck(/\.sh-callout\s*\{/.test(S.wxss) && /var\(--brand-light\)/.test(S.wxss), '缺叫号台样式或主题令牌');
  const recompute = methodBody(js, '_recomputeProgress');
  ck(!!recompute && /this\._syncCallout\(\)/.test(recompute), '进度刷新未同步叫号台派生态');
  ck(/rt\.deriveOrderCallout\(this\.data\.rows\)/.test(js) && /rt\.deferOrderRow\(this\.data\.rows, c\.currentIdx\)/.test(js),
    '页面未接叫号台/顺延真源');
  ck(/onCalloutDone[\s\S]{0,400}this\._save\(\)/.test(js) && /onCalloutDefer[\s\S]{0,400}this\._save\(\)/.test(js)
    && /onCalloutUndo[\s\S]{0,400}this\._save\(\)/.test(js), '叫号台操作未写本地暂存');
  ['onSourceChange', 'onOutputChange', 'onGroupByChange', '_clearResultForParamChange', 'onShuffle', 'onRestoreChecks', 'onCalloutDone', 'onRowTap']
    .forEach((fn) => {
      const b = methodBody(js, fn);
      ck(!!b && /this\._clearDefer\(\)/.test(b), fn + ' 未清撤回栈');
    });
  /* 2026-12-26 rework：手动勾选与清结果入口同步置 callout: null（M5） */
  ['onSourceChange', 'onOutputChange', 'onGroupByChange', '_clearResultForParamChange']
    .forEach((fn) => {
      const b = methodBody(js, fn);
      ck(!!b && /callout: null/.test(b), fn + ' 清结果未同步置 callout: null');
    });
  const rowTap = methodBody(js, 'onRowTap');
  ck(!!rowTap && /this\._clearDefer\(\);[\s\S]{0,160}const rows = this\.data\.rows\.map/.test(rowTap),
    'onRowTap 顺序模式未先清撤回栈（撤销顺延会覆盖后续手动勾选）');
  const grpVal = methodBody(js, 'onGroupValueInput');
  ck(!!grpVal && /this\._clearResultForParamChange\(\)/.test(grpVal),
    'onGroupValueInput 未同源清旧结果与叫号台');

  /* ---- 纯函数真源静态锁（fail-closed 守卫，避免变异靠退化实现蒙混） ---- */
  const deferBody = topFnBody(S.util, 'deferOrderRow');
  ck(!!deferBody && /out\[i\]\.done\) return out;/.test(deferBody), 'deferOrderRow 缺「已完成项 fail-closed」守卫');
  ck(!!deferBody && /if \(slots\.length < 2\) return out;/.test(deferBody), 'deferOrderRow 缺「未完成<2 fail-closed」守卫');

  /* ---- 纯函数真源回放 ---- */
  let m;
  try { m = loadUtil(S.util); } catch (e) { out.push('random-tools 无法加载：' + e.message); }
  if (m) {
    const rows = [
      { id: '1', no: 1, name: '甲', done: false },
      { id: '2', no: 2, name: '乙', done: true },
      { id: '3', no: 3, name: '丙', done: false },
      { id: '4', no: 4, name: '丁', done: false }
    ];
    const snap = JSON.stringify(rows);
    const c = m.deriveOrderCallout(rows);
    ck(c.current && c.current.name === '甲' && c.currentIdx === 0, '当前进行项取错');
    ck(c.next && c.next.name === '丙' && c.nextIdx === 2, '下一位预告取错');
    ck(c.allDone === false && c.remaining === 3 && c.doneCount === 1 && c.totalCount === 4, '叫号台计数错误');
    ck(m.deriveOrderCallout([]).allDone === false, '空列表不得误报 allDone');
    ck(m.deriveOrderCallout([{ id: '1', no: 1, done: true }]).allDone === true, '全完成应 allDone=true');
    ck(JSON.stringify(rows) === snap, 'deriveOrderCallout 污染入参');

    const deferred = m.deferOrderRow(rows, 0);
    // 未完成槽位 0/2/3 原为 [甲,丙,丁] → [丙,丁,甲]，已完成槽位 1（乙）原位不动
    ck(deferred.map((r) => r.name).join(',') === '丙,乙,丁,甲', '暂缓顺延重排错误（已完成项应原位不动）');
    ck(deferred.map((r) => r.no).join(',') === '1,2,3,4', '顺延后 no 未重编 1..N');
    ck(deferred[1].done === true && deferred[0].done === false && deferred[3].done === false, '顺延已完成态被篡改');
    ck(rows[0].name === '甲' && rows[2].name === '丙', 'deferOrderRow 污染入参');
    const c2 = m.deriveOrderCallout(deferred);
    ck(c2.current.name === '丙' && c2.next.name === '丁', '顺延后叫号台未推进到原下一位');
    // fail-closed：目标已完成 / 越界 / 未完成<2 一律原样返回副本
    const doneTarget = m.deferOrderRow(rows, 1);
    ck(doneTarget.map((r) => r.name).join(',') === '甲,乙,丙,丁' && doneTarget !== rows, '已完成项顺延未 fail-closed');
    const oob = m.deferOrderRow(rows, 99);
    ck(oob.map((r) => r.name).join(',') === '甲,乙,丙,丁' && oob !== rows, '越界顺延未 fail-closed');
    const one = m.deferOrderRow([{ id: '1', no: 1, done: false }, { id: '2', no: 2, done: true }], 0);
    ck(one[0].id === '1' && one !== undefined, '未完成<2 未原样返回副本');
  }

  /* ---- 页面方法行为回放：顺延后手动勾掉再撤销顺延，不得覆盖后续手动勾选（M5 rework） ---- */
  const rowBody = methodBody(js, 'onRowTap');
  const clearBody = methodBody(js, '_clearDefer');
  const deferBodyJs = methodBody(js, 'onCalloutDefer');
  const undoBody = methodBody(js, 'onCalloutUndo');
  if (rowBody && clearBody && deferBodyJs && undoBody && m) {
    const mkCtx = () => {
      const c = {
        data: {
          outputMode: 'order', swapMode: false, onlyUndone: false,
          rows: [
            { id: '1', no: 1, name: '甲', done: false },
            { id: '2', no: 2, name: '乙', done: false },
            { id: '3', no: 3, name: '丙', done: false },
            { id: '4', no: 4, name: '丁', done: false }
          ],
          callout: null, deferUndoLabel: ''
        },
        _deferStack: [],
        _save() {},
        _recomputeProgress() { c._syncCallout(); },
        _syncCallout() {
          c.data.callout = m.deriveOrderCallout(c.data.rows);
          const st = c._deferStack || [];
          c.data.deferUndoLabel = st.length ? st[st.length - 1].name : '';
        },
        setData(o, cb) { Object.assign(this.data, o); if (typeof cb === 'function') cb(); }
      };
      c._clearDefer = new Function('return function(){' + clearBody + '\n};')();
      return c;
    };
    const rtStub = Object.assign({}, m, { vibrate() {} });
    const call = (body, ctx, arg) => new Function('rt', 'e', body).call(ctx, rtStub, arg);
    const c = mkCtx();
    c._syncCallout();
    // 1. 暂缓顺延：把当前「甲」移到队尾，撤回栈记下顺延前快照
    call(deferBodyJs, c);
    ck(c.data.rows.map((r) => r.name).join(',') === '乙,丙,丁,甲' && c._deferStack.length === 1,
      '回放：暂缓顺延后叫号台推进到乙且撤回栈记 1 条');
    // 2. 顺延后在下方手动勾选「丁」(ri=2)
    call(rowBody, c, { currentTarget: { dataset: { ri: 2 } } });
    ck(c.data.rows[2].done === true && c._deferStack.length === 0,
      '回放：顺延后手动勾选即时清撤回栈');
    // 3. 点「撤销顺延」：撤回栈已空，不得回滚覆盖手动勾选
    call(undoBody, c);
    ck(c.data.rows.map((r) => r.name).join(',') === '乙,丙,丁,甲' && c.data.rows[2].done === true,
      '回放：手动勾选后撤销顺延不覆盖后续手动勾选');
    // 4. 清结果入口（切源/切输出模式/分组/参数）同步置 callout: null
    ['onSourceChange', 'onOutputChange', 'onGroupByChange', '_clearResultForParamChange', 'onGroupValueInput'].forEach((fn) => {
      const b = methodBody(js, fn);
      const ctx = mkCtx();
      ctx.data.callout = { current: { name: '甲' }, currentIdx: 0 };
      ctx.data.hasResult = true;
      ctx._sourceKey = 'old';
      ctx._syncActive = function () {};
      ctx._clearResultForParamChange = function () {
        const bb = methodBody(js, '_clearResultForParamChange');
        new Function('return function(){' + bb + '\n};')().call(this);
      };
      let arg = {};
      if (fn === 'onSourceChange') arg = { detail: { mode: 'members', label: '班', empty: false } };
      if (fn === 'onOutputChange') arg = { detail: { key: 'group' } };
      if (fn === 'onGroupByChange') arg = { detail: { key: 'size' } };
      if (fn === 'onGroupValueInput') arg = { detail: { value: '5' } };
      call(b, ctx, arg);
      ck(ctx.data.callout === null && ctx.data.hasResult === false, '回放：' + fn + ' 清结果同步置 callout: null');
    });
  }
  return out;
}

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const base = audit(RAW);
if (base.length) base.forEach(bad);
else ok('全部基础判据通过（静态 + 纯函数真源回放）');

function mutate(label, key, from, to) {
  if (RAW[key].indexOf(from) < 0) { bad(label + '：变异锚点未命中'); return; }
  const S = Object.assign({}, RAW);
  S[key] = RAW[key].replace(from, to);
  const res = audit(S);
  if (res.length) ok(label + '：变异后翻红 ' + res.length + ' 项');
  else bad(label + '：变异后仍全绿（门禁失效）');
}
mutate('变异1 叫号台取错当前项', 'util', 'current: undone.length ? undone[0].row : null,', 'current: undone.length ? undone[1].row : null,');
mutate('变异2 顺延不改 no', 'util', 'return out.map((r, k) => Object.assign({}, r, { no: k + 1 }));', 'return out;');
mutate('变异3 顺延不限制未完成<2', 'util', 'if (slots.length < 2) return out;', 'if (slots.length < 1) return out;');
mutate('变异4 顺延改已完成项', 'util', 'if (!Number.isInteger(i) || i < 0 || i >= out.length || !out[i] || out[i].done) return out;', 'if (!Number.isInteger(i) || i < 0 || i >= out.length) return out;');
mutate('变异5 叫号台渲染不门控 order', 'wxml', "hasResult && outputMode === 'order' && callout", 'hasResult && callout');
mutate('变异6 完成按钮改 bindtap', 'wxml', 'catchtap="onCalloutDone"', 'bindtap="onCalloutDone"');
mutate('变异7 顺延不清撤回栈', 'js', 'this._clearDefer();\n    const inst = this.selectComponent', 'const inst = this.selectComponent');
mutate('变异8 进度刷新不同步叫号台', 'js', 'this._syncCallout();\n  },\n\n  /** 2026-12-26 方案3：现场叫号台', '},\n\n  /** 2026-12-26 方案3：现场叫号台');
mutate('变异9 onRowTap 顺序模式不清撤回栈', 'js',
  'this._clearDefer();\n    const rows = this.data.rows.map((it, i) => (i === ri ? Object.assign({}, it, { done: !it.done }) : it));',
  'const rows = this.data.rows.map((it, i) => (i === ri ? Object.assign({}, it, { done: !it.done }) : it));');
mutate('变异10 切源清结果不置 callout: null', 'js',
  "leaderOn: false, swapMode: false, swapFirst: null, callout: null\n      });\n      // 2026-12-30 每日巡检缺陷3：同步写空缓存，否则退出重进同数据源复活旧 rows（M1/M5）\n      this._save();\n      this._clearDefer();",
  "leaderOn: false, swapMode: false, swapFirst: null\n      });\n      // 2026-12-30 每日巡检缺陷3：同步写空缓存，否则退出重进同数据源复活旧 rows（M1/M5）\n      this._save();\n      this._clearDefer();");
mutate('变异11 切输出模式不置 callout: null', 'js',
  "leaderOn: false, swapMode: false, swapFirst: null, callout: null\n    });\n    this._save();\n    this._clearDefer();\n  },\n\n  onGroupByChange",
  "leaderOn: false, swapMode: false, swapFirst: null\n    });\n    this._save();\n    this._clearDefer();\n  },\n\n  onGroupByChange");
mutate('变异12 切分组方式不置 callout: null', 'js',
  "leaderOn: false, swapMode: false, swapFirst: null, callout: null\n    });\n    this._save();\n    this._clearDefer();\n  },\n\n  onGroupValueInput",
  "leaderOn: false, swapMode: false, swapFirst: null\n    });\n    this._save();\n    this._clearDefer();\n  },\n\n  onGroupValueInput");
mutate('变异13 改分组值不清结果/叫号台', 'js',
  "this.setData({ groupValue: (e && e.detail && e.detail.value) || '' }, () => this._clearResultForParamChange());",
  "this.setData({ groupValue: (e && e.detail && e.detail.value) || '' });");

console.log(failed === 0 ? '✅ check-shuffle-order-callout 全部通过' : '❌ check-shuffle-order-callout 失败 ' + failed + ' 项');
process.exit(failed === 0 ? 0 : 1);
