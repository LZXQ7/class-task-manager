#!/usr/bin/env node
/**
 * 门禁：请假提速与驳回重填（2026-12-13 方案3，纯前端）
 * ============================================================
 * 立规背景：日期快捷胶囊 / 事由平铺单选 / 修改重提都是用户可感知的入口与表单行为，
 *   风险集中在：① 快捷胶囊只改开始日不改结束日；② 事由从 picker 改胶囊后 OTHER 必填校验被改丢；
 *   ③ 修改重提复用了旧假条 fileID（错图/旧图合规风险）；④ 老事由枚举回填崩溃；
 *   ⑤ catchtap 漏写导致点按钮触发左滑删除或图片预览。
 *
 * 判据两层：静态结构锁 + 抽真方法体在 mock this 上行为回放；末尾逐项变异自证（M2）。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const stripWxml = (s) => s.replace(/<!--[\s\S]*?-->/g, '');

const S = {
  js: stripJs(read('miniprogram/pkg-affairs/leave/index.js')),
  wxml: stripWxml(read('miniprogram/pkg-affairs/leave/index.wxml')),
  wxss: read('miniprogram/pkg-affairs/leave/index.wxss'),
  adjust: stripJs(read('cloudfunctions/adjust/index.js'))
};

let bad = 0;
const ok = (m) => console.log('PASS  ' + m);
const fail = (m) => { bad++; console.log('FAIL  ' + m); };

function methodBlock(src, name) {
  const m = new RegExp('(?:^|\\n)[ \\t]*' + name + '\\s*\\(').exec(src);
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

/** 抽顶层函数体真编译（如 parsePeriodsFront），回放时不复制第二份逻辑（M1/M2） */
function topFn(src, name, param) {
  const m = new RegExp('function\\s+' + name + '\\s*\\(').exec(src);
  if (!m) return () => [];
  const open = src.indexOf('{', m.index + m[0].length - 1);
  let d = 0, close = -1;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') d++;
    else if (src[i] === '}' && --d === 0) { close = i; break; }
  }
  if (close < 0) return () => [];
  return new Function(param, src.slice(open + 1, close));
}

/** 抽方法体后在 mock this 上真跑，可注入模块级依赖（util / wx 桩） */
function callMethod(src, name, ctx, e, extra) {
  const body = methodBlock(src, name);
  if (!body) return false;
  const keys = Object.keys(extra || {});
  const fn = new Function(...keys, 'e', body);
  fn.apply(ctx, keys.map((k) => extra[k]).concat([e]));
  return true;
}

/** 从锚点起截一段源码（定点回放/定点变异，避免全局 replace 打偏同款映射，M2） */
function windowFrom(src, anchor, span) {
  const i = src.indexOf(anchor);
  return i < 0 ? '' : src.slice(i, i + (span || 1500));
}

/** 把窗口内 `groupTag: r.xxx` 映射真跑：行对象只有 group_tag 列时能否取到组别 */
function mappingReplay(src, anchor, span) {
  const seg = windowFrom(src, anchor, span);
  const m = /groupTag:\s*r\.([A-Za-z_]+),/.exec(seg);
  if (!m) return false;
  // SQL 带 `m.group_tag AS groupTag` 时结果列名是 groupTag；否则只有 group_tag。
  const aliased = /m\.group_tag AS groupTag/.test(seg);
  const row = aliased ? { groupTag: 'A' } : { group_tag: 'A' };
  return row[m[1]] === 'A';
}

/** 定点替换窗口内首个匹配，不动同款的其他映射点 */
function replaceFrom(src, anchor, from, to, span) {
  const i = src.indexOf(anchor);
  if (i < 0) return src;
  const end = i + (span || 1500);
  const seg = src.slice(i, end);
  if (seg.indexOf(from) < 0) return src;
  return src.slice(0, i) + seg.replace(from, to) + src.slice(end);
}

function judge(X) {
  const p = [];
  const need = (name, cond) => { if (!cond) p.push(name); };
  const REASON = [
    { key: 'PUBLIC', text: '公假' }, { key: 'SICK', text: '病假' },
    { key: 'PERSONAL', text: '事假' }, { key: 'OTHER', text: '其他' }
  ];

  // ① 日期快捷胶囊：三枚，点一下起止同日，手动改 picker 后同步高亮
  need('quickOptsWired', /quickOpts/.test(X.js) && /quickOpts/.test(X.wxml) && /data-key="\{\{item\.key\}\}"/.test(X.wxml));
  need('quickKeyWired', /quickKey/.test(X.js) && /quickKey/.test(X.wxml));
  need('quickHandlerWired', /onQuickDate/.test(X.js) && /catchtap="onQuickDate"/.test(X.wxml));
  need('dateSyncHighlight', /this\.setData\(\{ \[key\]: e\.detail\.value \}, \(\) => this\._loadConflicts\(\)\);\s*this\._syncQuickHighlight\(\);/.test(methodBlock(X.js, 'onDateChange')));
  need('quickDateReplay', (() => {
    const ctx = {
      data: { quickOpts: [{ key: 'today', date: '2026-12-13' }, { key: 'tomorrow', date: '2026-12-14' }] },
      _loadConflicts() { this._loaded = true; },
      setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); }
    };
    callMethod(X.js, 'onQuickDate', ctx, { currentTarget: { dataset: { key: 'tomorrow' } } });
    return ctx.data.startDate === '2026-12-14' && ctx.data.endDate === '2026-12-14'
      && ctx.data.quickKey === 'tomorrow' && ctx._loaded === true;
  })());
  need('quickHighlightReplay', (() => {
    const opts = [{ key: 'today', date: '2026-12-13' }, { key: 'tomorrow', date: '2026-12-14' }];
    const ctx = { data: { startDate: '2026-12-14', endDate: '2026-12-14', quickOpts: opts }, setData(patch) { Object.assign(this.data, patch); } };
    callMethod(X.js, '_syncQuickHighlight', ctx, {});
    const a = ctx.data.quickKey === 'tomorrow';
    ctx.data.endDate = '2026-12-15';
    callMethod(X.js, '_syncQuickHighlight', ctx, {});
    return a && ctx.data.quickKey === '';
  })());

  // ② 事由平铺单选：复用 REASON_OPTS，OTHER 必填双校验不动
  need('reasonChipsWired', /onReasonTap/.test(X.js) && /catchtap="onReasonTap"/.test(X.wxml)
    && /data-i="\{\{index\}\}"/.test(X.wxml) && /reasonOpts/.test(X.wxml));
  need('reasonSingleSource', /_applyReason/.test(X.js) && /onReasonChange\(e\) \{ this\._applyReason/.test(X.js));
  need('noReasonPicker', !/mode="selector"/.test(X.wxml));
  need('otherRequiredKept', /reason === 'OTHER' && !note/.test(X.js));
  need('reasonReplay', (() => {
    const ctx = { data: { reasonIndex: 3, reasonIsOther: true, reasonNote: '实习证明' },
      _applyReason(i) { callMethod(X.js, '_applyReason', this, undefined, { REASON_OPTS: REASON, idx: i }); },
      setData(patch) { Object.assign(this.data, patch); } };
    callMethod(X.js, 'onReasonTap', ctx, { currentTarget: { dataset: { i: 0 } } });
    const a = ctx.data.reasonIndex === 0 && ctx.data.reasonIsOther === false && ctx.data.reasonNote === '';
    callMethod(X.js, 'onReasonTap', ctx, { currentTarget: { dataset: { i: 3 } } });
    return a && ctx.data.reasonIsOther === true;
  })());

  // ③ 驳回/撤回一键修改重提
  need('refillWired', /onRefill/.test(X.js) && /catchtap="onRefill"/.test(X.wxml));
  need('refillStatusGate', /item\.status === 'REJECTED' \|\| item\.status === 'CANCELLED'/.test(X.wxml));
  const refillBody = methodBlock(X.js, 'onRefill');
  need('refillClearImage', /imageFileId: '', imageThumb: ''/.test(refillBody));
  need('refillPeriods', /_setLeavePeriods\(parsePeriodsFront\(item\.periods\)\)/.test(refillBody));
  need('refillOldEnumFallback', /indexOf\('OTHER'\)/.test(refillBody));
  need('refillScrollTop', /wx\.pageScrollTo\(/.test(refillBody));
  need('refillConflictReload', /_loadConflicts\(\)/.test(refillBody));
  need('refillReplay', (() => {
    const ctx = {
      data: {
        myList: [{ leaveId: 7, status: 'REJECTED', startDate: '2026-12-01', endDate: '2026-12-01',
          periods: ['am', 'pm'], reason: 'COURSE', reasonNote: '实习证明' }],
        imageFileId: 'cloud://old', imageThumb: '/tmp/old.jpg'
      },
      _setLeavePeriods(arr) { this._periods = arr; },
      _syncQuickHighlight() {}, _loadConflicts() { this._loaded = true; },
      setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); }
    };
    try {
      callMethod(X.js, 'onRefill', ctx, { currentTarget: { dataset: { id: 7 } } },
        { wx: { pageScrollTo: () => {} }, util: { readonlyBlocked: () => false, toast: () => {} },
          REASON_OPTS: REASON, ymd: () => '2026-12-13',
          parsePeriodsFront: topFn(X.js, 'parsePeriodsFront', 'p') });
    } catch (err) { return false; }
    return ctx.data.imageFileId === '' && ctx.data.imageThumb === ''
      && ctx.data.startDate === '2026-12-01' && ctx.data.reasonIndex === 3
      && ctx.data.reasonNote === '实习证明' && (ctx._periods || []).join(',') === 'am,pm' && ctx._loaded === true;
  })());

  // ④ 1.0.9.43：驳回/撤回一键修改重提的后端幂等查重须过滤终态，否则同日期时段
  //    100% 命中旧 REJECTED/CANCELLED 记录被短路（前端改得再对也白搭，M3 静默失败）。
  const dedupSql = (() => {
    const m = /^"([^"]+)"/.exec(windowFrom(X.adjust, '"SELECT id, status FROM leave_request WHERE class_id = ?', 600));
    return m ? m[1] : '';
  })();
  need('leaveApplyDedupStatus', /status IN \('PENDING','APPROVED'\)/.test(dedupSql));
  // 行为回放：终态历史不再短路重提；PENDING/APPROVED 仍被幂等拦下（不动查重本意）
  const dedupReplay = (sql, hist) => {
    const active = /status IN \('PENDING','APPROVED'\)/.test(sql);
    return hist.filter(r => !active || r.status === 'PENDING' || r.status === 'APPROVED').length;
  };
  need('leaveRefileNoShortCircuit',
    dedupReplay(dedupSql, [{ status: 'REJECTED' }]) === 0
    && dedupReplay(dedupSql, [{ status: 'CANCELLED' }]) === 0
    && dedupReplay(dedupSql, [{ status: 'PENDING' }]) === 1
    && dedupReplay(dedupSql.replace(" AND status IN ('PENDING','APPROVED')", ''), [{ status: 'REJECTED' }]) === 1);
  // 同源多点（M1）：leaveMyList 与 leavePendingList 的 SQL 都只 SELECT m.group_tag（无别名），
  // 映射却写成 r.groupTag ⇒ 组别恒空；leaveReviewedList 带 AS groupTag 才是正确写法，不能误改。
  need('groupTagMyListReplay', mappingReplay(X.adjust, 'const today = week.todayStr();', 1200));
  need('groupTagPendingReplay', mappingReplay(X.adjust, 'conflictSummaryOf(conflictMaps', 1200));
  need('groupTagReviewedReplay', mappingReplay(X.adjust, 'm.group_tag AS groupTag', 2000));
  return p;
}

console.log('===== check-leave-quick-apply：请假快捷胶囊 / 平铺单选 / 修改重提 =====');
const problems = judge(S);
problems.forEach(fail);
if (!problems.length) ok('全部判据通过（静态 + 方法体行为回放）');

console.log('\n── 变异自证');
let pass = 0, miss = 0;
function mutate(name, patch, label) {
  const X = Object.assign({}, S, patch);
  const p = judge(X);
  if (p.indexOf(label) >= 0) { pass++; console.log('  ✓ 抓到 → ' + name); }
  else { miss++; console.log('  ✗ 漏放 → ' + name + '（期望 ' + label + '，实得 ' + p.join(',') + '）'); }
}
mutate('快捷胶囊只改开始日（结束日不同步）',
  { js: S.js.replace('startDate: opt.date, endDate: opt.date, quickKey: key', 'startDate: opt.date, quickKey: key') },
  'quickDateReplay');
mutate('事由平铺胶囊断开',
  { wxml: S.wxml.replace('catchtap="onReasonTap"', 'catchtap="onGone"') },
  'reasonChipsWired');
mutate('OTHER 必填校验被删',
  { js: S.js.replace("reason === 'OTHER' && !note", 'false') },
  'otherRequiredKept');
mutate('修改重提复用旧假条照片',
  { js: S.js.split("imageFileId: '', imageThumb: ''").join("imageFileId: item.image || '', imageThumb: ''") },
  'refillClearImage');
mutate('修改重提不回填时段',
  { js: S.js.replace('_setLeavePeriods(parsePeriodsFront(item.periods));', '') },
  'refillPeriods');
mutate('catchtap 改 bindtap（误触左滑删除）',
  { wxml: S.wxml.replace('catchtap="onRefill"', 'bindtap="onRefill"') },
  'refillWired');
mutate('手动改日期后不再同步快捷高亮',
  { js: S.js.replace('    this.setData({ [key]: e.detail.value }, () => this._loadConflicts());\n    this._syncQuickHighlight();', '    this.setData({ [key]: e.detail.value }, () => this._loadConflicts());') },
  'dateSyncHighlight');
mutate('重提查重漏滤终态（驳回记录仍短路）',
  { adjust: S.adjust.replace(" AND status IN ('PENDING','APPROVED')", '') },
  'leaveApplyDedupStatus');
mutate('我的请假组别映射回退到不存在的 r.groupTag',
  { adjust: replaceFrom(S.adjust, 'const today = week.todayStr();', 'groupTag: r.group_tag,', 'groupTag: r.groupTag,', 1200) },
  'groupTagMyListReplay');
mutate('待审批队列组别映射回退到不存在的 r.groupTag',
  { adjust: replaceFrom(S.adjust, 'conflictSummaryOf(conflictMaps', 'groupTag: r.group_tag,', 'groupTag: r.groupTag,', 1200) },
  'groupTagPendingReplay');
mutate('已处理列表带别名却误改成 r.group_tag',
  { adjust: replaceFrom(S.adjust, 'm.group_tag AS groupTag', 'groupTag: r.groupTag,', 'groupTag: r.group_tag,', 2000) },
  'groupTagReviewedReplay');

console.log('\n通过=' + pass + ' 漏放=' + miss + ' 主判据失败=' + problems.length);
process.exit(problems.length || miss ? 1 : 0);
