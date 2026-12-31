#!/usr/bin/env node
/**
 * 门禁：随机排序切模式/改分组/改参数清空结果必须同步写空缓存（2026-12-31 每日巡检缺陷1）
 * ============================================================
 * 根因：1.0.9.95 仅修了 onSourceChange 清空时调 _save()，同文件 onOutputChange /
 *   onGroupByChange（且漏清 stampText）/ _clearResultForParamChange 三处清空结果未写空缓存，
 *   退出重进同数据源时 STORE_SHUFFLE 旧结果原地复活（M1/M5）。
 * vm 真加载生产源码 + 真实 random-tools 缓存读写回放「清空 → 退出重进」，末尾反向变异自证（M2）。
 * 用法：node scripts/check-shuffle-clear-cache.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const PAGE_FILE = 'miniprogram/pkg-tools/tool-shuffle/index.js';
const RT_FILE = 'miniprogram/pkg-tools/utils/random-tools.js';
const PAGE_SRC = fs.readFileSync(path.join(ROOT, PAGE_FILE), 'utf8');
const RT_SRC = fs.readFileSync(path.join(ROOT, RT_FILE), 'utf8');

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const check = (c, m) => (c ? ok(m) : bad(m));

function loadRt(store) {
  const wx = {
    getStorageSync: (k) => (k in store ? store[k] : ''),
    setStorageSync: (k, v) => { store[k] = v; }
  };
  const box = { module: { exports: {} }, exports: {}, wx, console, Object, String, Array, Number, Math, Date, RegExp };
  vm.runInNewContext(RT_SRC, box, { filename: 'random-tools.js' });
  return box.module.exports;
}

/** 真加载页面定义，注入真实 rt 与内存 storage */
function loadPage(pageSrc, store) {
  const rt = loadRt(store);
  const wx = {
    getStorageSync: (k) => (k in store ? store[k] : ''),
    setStorageSync: (k, v) => { store[k] = v; },
    showToast() {}, vibrate() {}, setClipboardData() {}
  };
  let def = null;
  const box = {
    module: { exports: {} }, exports: {}, wx, console,
    Object, String, Array, Number, Math, Date, RegExp, JSON,
    Page: (o) => { def = o; },
    getApp: () => ({ globalData: { statusBarHeight: 20 } }),
    require: (id) => {
      if (id.indexOf('random-tools') >= 0) return rt;
      if (id.indexOf('theme') >= 0) return { rootClass: () => '', mount() {}, unmount() {} };
      return {};
    }
  };
  vm.runInNewContext(pageSrc, box, { filename: 'tool-shuffle/index.js' });
  return { def, rt };
}

/** 构造最小 Page 实例（真方法体 + 真 setData 语义） */
function mkPage(def, rt) {
  const p = Object.assign({}, def);
  p.data = Object.assign({}, def.data);
  p.setData = function (patch, cb) { Object.assign(this.data, patch); if (typeof cb === 'function') cb(); };
  p._clearDefer = function () { this._deferStack = []; this.setData({ deferUndoLabel: '' }); };
  return p;
}

/** 预置旧结果缓存并模拟一次 onLoad 恢复 */
function seed(store, def, rt) {
  store[rt.STORE_SHUFFLE] = {
    classId: 7, outputMode: 'order', groupBy: 'count', groupValue: '4',
    rows: [{ id: 'm:1', no: 1, name: '甲', done: false }, { id: 'm:2', no: 2, name: '乙', done: true }],
    groups: [], stampText: '2026-12-31 08:00', leaderOn: false, sourceLabel: 'A 组'
  };
  const p = mkPage(def, rt);
  p.onLoad({ classId: 7 });
  return p;
}

/** 回放单个清结果入口 → 检查 data 与落盘缓存同步清空，且退出重进不复活；返回本轮新增失败数 */
function replayEntry(pageSrc, fn, arg) {
  const start = failed;
  const store = {};
  const { def, rt } = loadPage(pageSrc, store);
  const p = seed(store, def, rt);
  check(p.data.hasResult && p.data.rows.length === 2 && p.data.stampText === '2026-12-31 08:00',
    fn + ' 前置：旧结果已恢复');
  if (fn === 'onOutputChange') p.data.outputMode = 'order';
  if (fn === 'onGroupByChange') p.data.groupBy = 'count';
  p[fn](arg);
  const last = rt.readLast(rt.STORE_SHUFFLE, 7);
  const empty = last && !(last.rows || []).length && !(last.groups || []).length
    && !last.stampText && !last.hasResult;
  check(!p.data.hasResult && !(p.data.rows || []).length && !(p.data.groups || []).length
    && p.data.stampText === '', fn + ' 清空内存结果、分组与 stampText');
  check(!!empty, fn + ' 同步写空缓存（防退出重进旧结果复活）');
  const p2 = mkPage(def, rt);
  p2.onLoad({ classId: 7 });
  check(!p2.data.hasResult && !(p2.data.rows || []).length,
    fn + ' 退出重进同数据源不复活旧结果');
  return failed - start;
}

console.log('===== check-shuffle-clear-cache：切模式/分组/参数清空写空缓存 =====');
replayEntry(PAGE_SRC, 'onOutputChange', { detail: { key: 'group' } });
replayEntry(PAGE_SRC, 'onGroupByChange', { detail: { key: 'size' } });
replayEntry(PAGE_SRC, '_clearResultForParamChange', undefined);

/** 反向变异自证：删掉任一处 _save() 或漏清 stampText，对应回放必须翻红 */
function mutate(label, fn, arg, from, to) {
  const before = failed;
  if (PAGE_SRC.indexOf(from) < 0) { bad(label + '：变异锚点未命中'); return; }
  const S = PAGE_SRC.replace(from, to);
  const delta = replayEntry(S, fn, arg);
  failed = before; // 变异回放的失败只作「门禁有牙」证据，不计入基线失败数
  check(delta > 0, label + '：变异后翻红（门禁有牙）');
}

mutate('变异1 onOutputChange 不清空缓存', 'onOutputChange', { detail: { key: 'group' } },
  "      leaderOn: false, swapMode: false, swapFirst: null, callout: null\n    });\n    this._save();\n    this._clearDefer();\n  },\n\n  onGroupByChange",
  "      leaderOn: false, swapMode: false, swapFirst: null, callout: null\n    });\n    this._clearDefer();\n  },\n\n  onGroupByChange");
mutate('变异2 onGroupByChange 不清空缓存', 'onGroupByChange', { detail: { key: 'size' } },
  "      leaderOn: false, swapMode: false, swapFirst: null, callout: null\n    });\n    this._save();\n    this._clearDefer();\n  },\n\n  onGroupValueInput",
  "      leaderOn: false, swapMode: false, swapFirst: null, callout: null\n    });\n    this._clearDefer();\n  },\n\n  onGroupValueInput");
mutate('变异3 _clearResultForParamChange 不清空缓存', '_clearResultForParamChange', undefined,
  "      leaderOn: false, swapMode: false, swapFirst: null, callout: null\n    });\n    this._save();\n    this._clearDefer();\n  },\n\n  onShuffle",
  "      leaderOn: false, swapMode: false, swapFirst: null, callout: null\n    });\n    this._clearDefer();\n  },\n\n  onShuffle");
mutate('变异4 onGroupByChange 漏清 stampText', 'onGroupByChange', { detail: { key: 'size' } },
  "      groupBy: key, groupValue: key === 'size' ? '3' : '4',\n      rows: [], groups: [], rowsShown: [], groupsShown: [],\n      doneCount: 0, totalCount: 0, onlyUndone: false, stampText: '', hasResult: false,",
  "      groupBy: key, groupValue: key === 'size' ? '3' : '4',\n      rows: [], groups: [], rowsShown: [], groupsShown: [],\n      doneCount: 0, totalCount: 0, onlyUndone: false, hasResult: false,");

console.log(failed === 0 ? '✅ check-shuffle-clear-cache 全部通过' : '❌ check-shuffle-clear-cache 失败 ' + failed + ' 项');
process.exit(failed === 0 ? 0 : 1);
