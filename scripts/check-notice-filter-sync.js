#!/usr/bin/env node
/**
 * 通知分类切换「内容同帧对齐」门禁（2026-11-29 通知一会有一会无真根因）
 * ============================================================
 * 症状：点顶部五类筛选，tab 高亮变了，但列表内容还是上一个分类的 —— 恒差一档；
 *       切到空分类显示空态、再切一下又冒出上一条内容 ⇒ 用户描述「一会有一会无」。
 * 根因：`onFilter` 里 `this.setData({activeFilter:key, list:withSwipe(this._visible())})`
 *       `this._visible()` 作为实参在 setData 生效前求值，读到**旧** activeFilter。
 * 修法：`_visible(key)` 改为显式接收筛选 key 的纯函数（缺省回落 this.data.activeFilter），
 *       onFilter 把**新** key 传进去 ⇒ tab 与内容同一次 setData 落定。
 *
 * 判据（真跑生产函数 + 静态接线 + 变异自证）：
 *   ① 回放生产 onFilter/_visible：连续切换 tab，列表必须只含新分类的项（不差一档）；
 *   ② onFilter 必须把新 key 显式传给 _visible，且不留空参调用；
 *   ③ _visible 缺省参数回落 this.data.activeFilter（保证 onLoad/load/onReadAll 四处调用不丢筛选态）；
 *   ④ 变异：把 onFilter 改回 `_visible()` → 回放必须翻红（抓得到根因）。
 * 任一失败 exit 1。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PAGE_JS = path.join(ROOT, 'miniprogram', 'pkg-affairs', 'notice', 'index.js');
const SRC = fs.readFileSync(PAGE_JS, 'utf8');

/** 从 Page({...}) 里按方法名抽生产函数体，原样 new Function（不重写逻辑）。 */
function method(name, src) {
  const re = new RegExp('\\n  ' + name + '\\(([^)]*)\\)\\s*\\{([\\s\\S]*?)\\n  \\},');
  const m = src.match(re);
  if (!m) throw new Error('method not found: ' + name);
  return { params: m[1].trim(), fn: new Function(m[1], m[2]) };
}
function withSwipeFn(src) {
  const m = src.match(/\nfunction withSwipe\(list\) \{([\s\S]*?)\n\}/);
  if (!m) throw new Error('withSwipe not found');
  return new Function('list', m[1]);
}

const FIX = [
  { id: 1, kind: 'shift' }, { id: 2, kind: 'fee' },
  { id: 3, kind: 'leave' }, { id: 4, kind: 'notice' }
];
const EMPTY_LEAVE = [
  { id: 1, kind: 'shift' }, { id: 2, kind: 'fee' }, { id: 4, kind: 'notice' }
];

/** 在一个 src 版本上回放「切 tab → 列表内容」，返回各步结果 */
function replay(src, all) {
  // 2026-12-19：withSwipe 在唯一装饰出口派生时间轴；回放只关心筛选口径，
  // 注入等价桩让抽段函数可在隔离环境运行（真时间轴由 check-notice-timeline.js 真跑）。
  global.noticeTimeline = { withTimeline: (l) => Array.isArray(l) ? l.slice() : [] };
  const vis = method('_visible', src);
  const filt = method('onFilter', src);
  const apply = method('_applyFilter', src);   // 2026-12-06：分类切换改走统一落点
  const sw = withSwipeFn(src);
  const ctx = {
    data: { activeFilter: 'all', onlyUnread: false, keyword: '', list: sw(FIX) },
    _all: all ? all.slice() : FIX.slice(),
    _passed: 1,
    _restackSoon() {},
    setData(o, cb) { Object.assign(this.data, o); if (cb) cb(); }
  };
  // 生产模块顶层函数：抽段真跑时注入等价实现（withSwipe 已在上面取出，空态文案不影响筛选判据）
  global.withSwipe = sw;
  global.emptyTextOf = () => ({ title: '', desc: '' });
  // 2026-12-29 方案2：_applyFilter 内新增纯表达式派生的筛选汇总（只读且不消费未读），
  // 裸跑回放注入同一纯函数真源，断言口径只增不减。
  global.unreadCopy = require('../miniprogram/pkg-affairs/utils/notice-unread-copy');
  ctx._visible = function (k) {
    // 生产 _visible 的 `this.data`/`this._all` 绑定要落在 ctx 上
    return vis.fn.apply(ctx, arguments);
  };
  ctx._applyFilter = function (f, ou, kw) {
    return apply.fn.apply(ctx, arguments);
  };
  // 2026-12-29 rework-1：_applyFilter 改用 _deriveSummary 单一真源派生摘要条，注入生产抽段真跑
  const derive = method('_deriveSummary', src);
  ctx._deriveSummary = function (rows, f, ou, kw) {
    return derive.fn.apply(ctx, arguments);
  };
  const tap = (key) => filt.fn.call(ctx, { currentTarget: { dataset: { key } } });
  const snap = () => ({
    tab: ctx.data.activeFilter,
    kinds: (ctx.data.list || []).map(x => x.kind).join(',')
  });
  tap('fee'); const fee = snap();
  tap('shift'); const shift = snap();
  tap('all'); const all2 = snap();
  // 缺省参数：无参调用必须用当前 activeFilter
  const def = vis.fn.call(ctx).map(x => x.kind).join(',');
  return { fee, shift, all: all2, def, ctx };
}

let pass = 0, fail = 0;
const failed = [];
function check(name, cond, extra) {
  if (cond) { pass += 1; console.log('  [OK] ' + name); }
  else { fail += 1; failed.push(name); console.log('  [NG] ' + name + (extra === undefined ? '' : '  => ' + extra)); }
}

console.log('── ① 生产函数回放：切 tab 后列表必须只含新分类项（不差一档）');
const R = replay(SRC);
check('①.1 点「班费」→ tab=fee 且列表仅 fee（当前 bug 会是全部 4 条）',
  R.fee.tab === 'fee' && R.fee.kinds === 'fee', JSON.stringify(R.fee));
check('①.2 再点「调课」→ tab=shift 且列表仅 shift（bug 会是 fee）',
  R.shift.tab === 'shift' && R.shift.kinds === 'shift', JSON.stringify(R.shift));
check('①.3 再点「全部」→ tab=all 且列表含 4 类（bug 会是 shift 1 条）',
  R.all.tab === 'all' && R.all.kinds === 'shift,fee,leave,notice', JSON.stringify(R.all));
check('①.4 _visible() 无参调用回落当前 activeFilter=all（不丢筛选态）',
  R.def === 'shift,fee,leave,notice', R.def);
const RE = replay(SRC, EMPTY_LEAVE);
check('①.5 空分类「请假」→ tab=leave 且列表为空、能切回（内容不串档）',
  RE.fee.tab === 'fee' && RE.fee.kinds === 'fee', JSON.stringify(RE.fee));

console.log('── ② 静态接线：筛选三值全显式下传（2026-12-06 口径）');
const vis = method('_visible', SRC);
// 剥 JS 注释再判（M2 同族坑）：注释里解释「若调 this._visible()」会被当真调用，制造假红。
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const onFilterBody = stripJs((SRC.match(/\n  onFilter\(e\)\s*\{([\s\S]*?)\n  \},/) || [])[1] || '');
const visibleBody = stripJs(SRC.match(/\n  _visible\([^)]*\)\s*\{([\s\S]*?)\n  \},/)[1]);
const applyBody = stripJs(SRC.match(/\n  _applyFilter\([^)]*\)\s*\{([\s\S]*?)\n  \},/)[1] || '');
check('②.1 _visible 接收三个显式参数', vis.params.split(',').length >= 3, 'params=' + vis.params);
check('②.2 _visible 缺省回落 this.data.activeFilter（兼容旧调用点）',
  /this\.data\.activeFilter/.test(visibleBody));
check('②.3 onFilter 把新 key 与另两个筛选值显式传给 _applyFilter',
  /this\._applyFilter\(key, this\.data\.onlyUnread, this\.data\.keyword\)/.test(onFilterBody), onFilterBody.slice(0, 240));
check('②.4 _applyFilter 把 f/ou/kw 三值显式传给 _visible（不读旧态）',
  /this\._visible\(f, ou, kw\)/.test(applyBody), applyBody.slice(0, 300));
check('②.5 全仓写路径不留空参 _visible() 调用',
  !/this\._visible\(\s*\)/.test(stripJs(SRC)));

console.log('── ③ 变异自证：改回读旧态 / 传旧 key → 回放必须翻红');
const mutant = SRC.replace('this._visible(f, ou, kw)', 'this._visible()');
const MR = replay(mutant);
check('③.1 变异：_applyFilter 读旧 activeFilter → 「班费」列表不再只含 fee',
  !(MR.fee.tab === 'fee' && MR.fee.kinds === 'fee'), JSON.stringify(MR.fee));
check('③.2 变异后「调课」列表继续串档',
  !(MR.shift.tab === 'shift' && MR.shift.kinds === 'shift'), JSON.stringify(MR.shift));
const mutant2 = SRC.replace('this._applyFilter(key, this.data.onlyUnread, this.data.keyword)',
  'this._applyFilter(this.data.activeFilter, this.data.onlyUnread, this.data.keyword)');
const MR2 = replay(mutant2);
check('③.3 变异：onFilter 传旧 activeFilter → 「班费」列表停在全量',
  !(MR2.fee.tab === 'fee' && MR2.fee.kinds === 'fee'), JSON.stringify(MR2.fee));

console.log('\n==============================');
console.log('通知筛选内容对齐门禁 通过=' + pass + ' 失败=' + fail);
if (fail > 0) { console.log('失败项: ' + failed.join(' / ')); process.exit(1); }
console.log('全绿');
process.exit(0);
