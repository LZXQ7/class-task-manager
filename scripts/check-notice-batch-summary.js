#!/usr/bin/env node
/**
 * 门禁：通知页多维筛选汇总重置 + 当前筛选一键汇总 + 回执未读 @提醒催办
 * （2026-12-29 · idea-20261229 方案2，card#1275）
 * ============================================================
 * 行为回放：真跑 notice-unread-copy.js 两个新增纯函数 + 生产 _applyFilter /
 *   onResetFilter / onCopyBatchSummary / onUnreadRemindCopy 方法体；
 * 静态锁住：不改 _all / isUnreadForMe / FOLD_MS/FLY_MS/STACK_*，不消费未读，
 *   全部 catchtap + 双权限复核，重置同步复位四重筛选；
 * 变异自证：改坏任一关键锚点必须翻红（M1/M2/M3/M5）。
 * 用法：node scripts/check-notice-batch-summary.js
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
  fn: 'miniprogram/pkg-affairs/utils/notice-unread-copy.js',
  js: 'miniprogram/pkg-affairs/notice/index.js',
  wxml: 'miniprogram/pkg-affairs/notice/index.wxml',
  wxss: 'miniprogram/pkg-affairs/notice/index.wxss'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function loadFn(code) {
  const box = { module: { exports: {} }, exports: {}, Date, Math, Number, String, Object, Array };
  box.exports = box.module.exports;
  vm.runInNewContext(code, box, { filename: 'notice-unread-copy.js' });
  return box.module.exports;
}
function methodBody(src, name) {
  const m = new RegExp('(?:^|\\n)[ \\t]*' + name + '\\s*\\([^)]*\\)\\s*\\{').exec(src);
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
function runMethod(body, ctx, env, args, params) {
  const names = Object.keys(env || {});
  const formal = params || [];
  const all = names.concat(formal);
  return new Function(all.join(','),
    'return (function(' + formal.join(',') + ') {' + body + '}).call(this, ' + formal.join(',') + ');')
    .apply(ctx, names.map(k => env[k]).concat(args || []));
}

const FILTERS = [
  { key: 'all', text: '全部' }, { key: 'shift', text: '调课' },
  { key: 'fee', text: '班费' }, { key: 'leave', text: '请假' }, { key: 'notice', text: '公告' }
];
const LIST = [
  { id: 1, kind: 'fee', titleText: '班费收缴',
    content: '本周班费每人 20 元，请于周五前交给生活委员，逾期未交的同学请在群里说明情况，谢谢大家的配合与支持，班委会在周末统一公示明细与收据照片，如有疑问可私聊生活委员核对账目',
    dayLabel: '今天' },
  { id: 2, kind: 'fee', titleText: ' TEST123456 报销', content: '学号20230101的同学请核对', dayLabel: '昨天' }
];

function judge(S) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js);
  const wxml = stripWxml(S.wxml);
  let m = null;
  try { m = loadFn(S.fn); } catch (e) { out.push('纯函数加载失败：' + e.message); }
  if (!m) return out;

  /* ---- 静态契约 ---- */
  p(!/\b(wx\.|require\(|api\.|getApp\(|setStorage|getStorage)/.test(S.fn),
    'notice-unread-copy 引入运行时依赖');
  p(m.buildUnreadCopy && m.cleanName && m.buildUnreadRemindCopy && m.buildNoticeBatchSummary,
    '纯函数真源函数不齐全');
  p(js.indexOf('unreadCopy.buildUnreadRemindCopy(') >= 0
    && js.indexOf('unreadCopy.buildNoticeBatchSummary(') >= 0, '页面未接新增纯函数');
  p(js.indexOf('function isUnreadForMe(x)') >= 0 && js.indexOf('const FOLD_MS = 280;') >= 0
    && js.indexOf('const FLY_MS = 520;') >= 0 && js.indexOf('const STACK_MIN = 6;') >= 0,
    '未读口径或动画时间常量被改动');
  // 真跑生产未读口径，防「只改函数体不动函数名」的静默漂移（M5）
  const unreadM = /\nfunction isUnreadForMe\(x\) \{([\s\S]*?)\n\}/.exec(S.js);
  const isUnread = unreadM ? new Function('x', unreadM[1]) : () => false;
  p(isUnread({ acked: false, isPublisher: false, forMe: true }) === true
    && isUnread({ acked: true }) === false
    && isUnread({ acked: false, isPublisher: true }) === false
    && isUnread({ acked: false, forMe: false }) === false,
    '生产 isUnreadForMe 未读口径被改');
  p((wxml.match(/catchtap="onResetFilter"/g) || []).length === 1
    && (wxml.match(/catchtap="onCopyBatchSummary"/g) || []).length === 1,
    '摘要条重置/复制入口未接 catchtap');
  p(wxml.indexOf('catchtap="onUnreadRemindCopy"') >= 0, '催办提醒入口未接 catchtap');
  p((wxml.match(/wx:if="\{\{ackDetailCanCopy\}\}"/g) || []).length >= 2,
    '回执弹层复制入口未全部做 canCopy 门控');
  p(/onUnreadRemindCopy\(\) \{[\s\S]{0,260}ackDetailCanCopy[\s\S]{0,120}canSeeAck/.test(js),
    '催办 handler 未做 canCopy + canSeeAck 双闸复核');
  p(/onResetFilter\(\) \{[\s\S]{0,120}_applyFilter\('all', false, ''\)/.test(js),
    '重置筛选未同步复位四重筛选');
  p(/_applyFilter\(f, ou, kw\) \{[\s\S]{0,900}hasActiveFilter: active/.test(js),
    '_applyFilter 内未纯表达式派生 hasActiveFilter');
  // 2026-12-29 rework-1：摘要条单一真源 + 切班清空旧摘要 + 复制基于当前 list 实时派生
  p(/_deriveSummary\(rows, f, ou, kw\) \{[\s\S]{0,900}hasActiveFilter: active/.test(js),
    '_deriveSummary 单一真源未派生 hasActiveFilter');
  p(/onCopyBatchSummary\(\) \{[\s\S]{0,260}this\._deriveSummary\(this\.data\.list/.test(js),
    'onCopyBatchSummary 未基于当前 list 实时派生');
  p(/onlyStarred: false, list: \[\], hasActiveFilter: false, filterDesc: '', filterSummaryText: ''/.test(js),
    'onShow 切班未即刻清空旧摘要条（跨班泄露风险）');
  ['onReadAll', 'onStarTap', '_doDelete', 'load', '_loadRecycleCount', 'onRecycleClear'].forEach((h) => {
    const b = methodBody(S.js, h);
    p(!!b && /this\._deriveSummary\(/.test(b), h + ' 改 list 后未同步刷新摘要条');
  });
  p(!/AI|智能/.test(S.wxml), '界面出现 AI 字眼');

  /* ---- 行为回放：新增纯函数 ---- */
  const unacked = [{ name: '张三', seq: 3 }, { name: '李四13800138000', seq: 5 }];
  const remind = m.buildUnreadRemindCopy(unacked, '周末值日安排');
  p(remind.indexOf('@张三') >= 0 && remind.indexOf('@李四***') >= 0
    && remind.indexOf('确认收到') >= 0, '催办话术未生成 @姓名 + 确认收到');
  p(remind.indexOf('3号') < 0 && remind.indexOf('seq') < 0, '催办话术泄露 seq/学号');
  p(m.buildUnreadRemindCopy([], 'x') === '' && m.buildUnreadRemindCopy(null, 'x') === '',
    '0 人催办未返回空串');
  const summary = m.buildNoticeBatchSummary(LIST, '班费 · 仅未读');
  p(summary.indexOf('共 2 条') >= 0 && summary.indexOf('1. 班费收缴（今天）') >= 0
    && summary.indexOf('2.') >= 0 && summary.indexOf('TEST***') >= 0
    && summary.indexOf('学号***的同学') >= 0, '批量汇总格式或脱敏错误');
  p(summary.indexOf('…') >= 0, '长摘要未截断');
  p(m.buildNoticeBatchSummary([], 'x') === '', '0 条汇总未返回空串');

  /* ---- 行为回放：生产 _applyFilter / onResetFilter ---- */
  const applyBody = methodBody(S.js, '_applyFilter');
  const resetBody = methodBody(S.js, 'onResetFilter');
  p(!!applyBody && !!resetBody, '生产 _applyFilter / onResetFilter 方法体缺失');
  const visBody = methodBody(S.js, '_visible');
  const deriveBody = methodBody(S.js, '_deriveSummary');
  p(!!deriveBody, '生产 _deriveSummary 方法体缺失');
  if (applyBody && resetBody && deriveBody) {
    const ctx = {
      data: { filters: FILTERS, viewClassName: '', keyword: '', activeFilter: 'all', onlyUnread: false, onlyStarred: false },
      _all: LIST,
      _onlyStarred: false,
      _starSet: {},
      _readKeep: {},
      _restackSoon() { this._restacked = (this._restacked || 0) + 1; },
      _deriveSummary: function (rows, f, ou, kw) {
        return runMethod(deriveBody, this, ENV, [rows, f, ou, kw], ['rows', 'f', 'ou', 'kw']);
      },
      _visible: function (f, ou, kw) {
        return runMethod(visBody, this, {
          isUnreadForMe: (x) => !x.acked && !x.isPublisher && x.forMe !== false,
          ms: { matchName: () => false }
        }, [f, ou, kw], ['filterKey', 'onlyUnread', 'keyword']);
      },
      _applyFilter: function (f, ou, kw) {
        return runMethod(applyBody, this, ENV, [f, ou, kw], ['f', 'ou', 'kw']);
      },
      setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); }
    };
    const ENV = {
      clearTimeout() {}, withSwipe: (l) => (l || []).slice(),
      emptyTextOf: () => ({ title: '', desc: '' }), unreadCopy: m
    };
    ctx._applyFilter('all', false, '');
    p(ctx.data.hasActiveFilter === false && ctx.data.filterSummaryText === '',
      '无筛选时摘要条不应激活');
    // 模拟点「班费」
    ctx.data.activeFilter = 'fee';
    ctx._applyFilter('fee', false, '');
    p(ctx.data.hasActiveFilter === true && ctx.data.filterDesc === '班费'
      && ctx.data.filterSummaryText.indexOf('共 2 条') >= 0, '分类筛选摘要条派生错误');
    // 叠加仅未读 + 仅星标 + 搜索
    ctx._onlyStarred = true;
    ctx._applyFilter('fee', true, '班费');
    p(ctx.data.filterDesc.indexOf('仅未读') >= 0 && ctx.data.filterDesc.indexOf('仅星标') >= 0
      && ctx.data.filterDesc.indexOf('搜索') >= 0, '多维筛选描述未完整叠加');
    const before = JSON.stringify(ctx._all);
    runMethod(resetBody, ctx, {});
    p(ctx.data.activeFilter === 'all' && ctx.data.onlyUnread === false
      && ctx.data.keyword === '' && ctx._onlyStarred === false
      && ctx.data.hasActiveFilter === false && ctx._restacked > 0,
      '重置筛选未复位四重筛选并触发 _restackSoon');
    p(JSON.stringify(ctx._all) === before, '筛选/重置污染了 _all 真源');
  }

  /* ---- 行为回放：复制 handler ---- */
  const batchBody = methodBody(S.js, 'onCopyBatchSummary');
  const remindBody = methodBody(S.js, 'onUnreadRemindCopy');
  p(!!batchBody && !!remindBody, '复制 handler 缺失');
  if (batchBody && remindBody) {
    const clips = [];
    const wx = { setClipboardData(o) { clips.push(o.data); } };
    const util = { toast() {} };
    const deriveFn = function (rows, f, ou, kw) {
      return runMethod(deriveBody, this, ENV_DERIVE, [rows, f, ou, kw], ['rows', 'f', 'ou', 'kw']);
    };
    const ENV_DERIVE = { unreadCopy: m };
    // 基于当前 list 实时派生：过期的 filterSummaryText 不被采信，当前列表有内容则复制新汇总
    const c1 = {
      data: { list: LIST, activeFilter: 'fee', onlyUnread: false, keyword: '', filterSummaryText: '【旧汇总】' },
      _deriveSummary: deriveFn
    };
    runMethod(batchBody, c1, { wx, util });
    p(clips.length === 1 && clips[0].indexOf('通知汇总') >= 0 && clips[0].indexOf('旧汇总') < 0,
      'onCopyBatchSummary 未基于当前 list 实时派生汇总');
    const c2 = {
      data: { ackDetailId: 1, ackDetailCanCopy: true, ackDetailTitle: '值日', ackDetailUnacked: unacked },
      _all: [{ id: 1, canSeeAck: true }]
    };
    runMethod(remindBody, c2, { wx, util, unreadCopy: m });
    p(clips.length === 2 && clips[1].indexOf('@张三') >= 0, 'onUnreadRemindCopy 未写入 @催办');
    c2.data.ackDetailCanCopy = false;
    runMethod(remindBody, c2, { wx, util, unreadCopy: m });
    p(clips.length === 2, 'onUnreadRemindCopy 未做 canCopy 权限闸');
    c2.data.ackDetailCanCopy = true;
    c2._all = [{ id: 1, canSeeAck: false }];
    runMethod(remindBody, c2, { wx, util, unreadCopy: m });
    p(clips.length === 2, 'onUnreadRemindCopy 未做 canSeeAck 权限闸');
    // 0 条时必须拒绝复制旧汇总（切班/一键已读后 list 归零仍挂旧 filterSummaryText 的回归）
    const clips0 = [], toasts0 = [];
    const c0 = {
      data: { list: [], activeFilter: 'fee', onlyUnread: true, keyword: '', filterSummaryText: '【通知汇总】共 2 条' },
      _onlyStarred: false,
      _deriveSummary: deriveFn
    };
    runMethod(batchBody, c0, { wx: { setClipboardData(o) { clips0.push(o.data); } }, util: { toast(t) { toasts0.push(t); } } });
    p(clips0.length === 0 && toasts0.length === 1 && toasts0[0].indexOf('没有通知') >= 0,
      'onCopyBatchSummary 0 条未拒绝复制旧汇总');
  }

  /* ---- 2026-12-30 每日巡检缺陷2 回放：onShow 切班同步收敛真源与顶栏计数 ---- */
  const onShowBody = methodBody(S.js, 'onShow');
  const syncCountsBody = methodBody(S.js, '_syncCounts');
  p(!!onShowBody && !!syncCountsBody, 'onShow / _syncCounts 方法体缺失');
  if (onShowBody && syncCountsBody) {
    const ctx = {
      _viewClassId: 11, _loadGen: 3, _onlyStarred: true, _starSet: { 1: true },
      _all: LIST.map((x) => Object.assign({}, x, { acked: false, isPublisher: false, forMe: true })),
      _readKeep: { 1: true }, _retriedOnce: true, _passed: 4,
      data: { filters: FILTERS, filterCounts: { all: 2 }, unreadCount: 2 },
      setData(patch) { Object.assign(this.data, patch); },
      _syncCounts() { runMethod(syncCountsBody, this, { isUnreadForMe: isUnread }); },
      load() { this._loaded = true; }
    };
    runMethod(onShowBody, ctx, { getApp: () => ({ globalData: { viewClassId: 22 } }) });
    p(ctx._all.length === 0 && Object.keys(ctx._readKeep).length === 0
        && ctx._retriedOnce === false && ctx._passed === 0,
      'onShow 切班未同步清空 _all/_readKeep/_retriedOnce/_passed');
    p(ctx.data.unreadCount === 0 && ctx.data.filterCounts.all === 0,
      'onShow 切班未调用 _syncCounts 清零顶栏未读计数');
    p(ctx._loaded === true && ctx._loadGen === 4 && ctx._onlyStarred === false,
      'onShow 切班未递增代次并进入 load()');
  }
  return out;
}

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const base = judge(RAW);
if (base.length) base.forEach(bad); else ok('全部基础判据通过');

function mutate(label, key, from, to) {
  if (RAW[key].indexOf(from) < 0) { bad(label + '：变异锚点未命中'); return; }
  const S = Object.assign({}, RAW);
  S[key] = RAW[key].replace(from, to);
  const res = judge(S);
  if (res.length) ok(label + '：变异后翻红 ' + res.length + ' 项');
  else bad(label + '：变异后仍全绿（门禁失效）');
}
mutate('变异1 催办 @ 符号丢失', 'fn', "'@' + cleanName(x && x.name)", 'cleanName(x && x.name)');
mutate('变异2 催办长数字不打码', 'fn',
  "replace(/\\d{6,}/g, '***')", "replace(/\\d{6,}/g, '$&')");
mutate('变异3 批量汇总无序号', 'fn', "(i + 1) + '. ' + (title || '班级通知')", "(title || '班级通知')");
mutate('变异4 批量汇总不脱敏', 'fn', 'const body = cleanName(raw);', 'const body = raw;');
mutate('变异5 摘要条改 bindtap', 'wxml', 'catchtap="onCopyBatchSummary"', 'bindtap="onCopyBatchSummary"');
mutate('变异6 催办入口改冒泡', 'wxml', 'catchtap="onUnreadRemindCopy"', 'bindtap="onUnreadRemindCopy"');
mutate('变异7 重置筛选漏复位', 'js', "this._applyFilter('all', false, '');", "this._applyFilter('all', this.data.onlyUnread, this.data.keyword);");
mutate('变异8 催办 handler 漏双闸', 'js',
  'onUnreadRemindCopy() {\n    const id = Number(this.data.ackDetailId) || 0;\n    const item = (this._all || []).find((x) => Number(x.id) === id) || null;\n    if (!this.data.ackDetailCanCopy || !item || !item.canSeeAck) return;',
  'onUnreadRemindCopy() {\n    const id = Number(this.data.ackDetailId) || 0;\n    const item = (this._all || []).find((x) => Number(x.id) === id) || null;\n    if (!item) return;');
mutate('变异9 _applyFilter 汇总恒空', 'js',
  'filterSummaryText: active ? unreadCopy.buildNoticeBatchSummary(rows, filterDesc) : \'\'',
  "filterSummaryText: ''");
mutate('变异10 未读口径被改', 'js',
  'return !x.acked && !x.isPublisher && x.forMe !== false;',
  'return true;');
mutate('变异11 _deriveSummary 汇总恒空', 'js',
  "filterSummaryText: active ? unreadCopy.buildNoticeBatchSummary(rows, filterDesc) : ''",
  "filterSummaryText: ''");
mutate('变异12 onShow 切班不清旧摘要', 'js',
  "onlyStarred: false, list: [], hasActiveFilter: false, filterDesc: '', filterSummaryText: ''",
  'onlyStarred: false');
mutate('变异13 复制改回读过期 filterSummaryText', 'js',
  "const summary = this._deriveSummary(this.data.list || [], this.data.activeFilter, this.data.onlyUnread, this.data.keyword);\n    const text = summary.filterSummaryText;",
  'const text = this.data.filterSummaryText;');
mutate('变异14 onReadAll 漏同步摘要条', 'js',
  'this.setData(Object.assign({ list: rows }, this._deriveSummary(rows, this.data.activeFilter, this.data.onlyUnread, this.data.keyword)), () => this._restackSoon());\n        this._syncCounts();',
  'this.setData({ list: rows }, () => this._restackSoon());\n        this._syncCounts();');
// 2026-12-30 每日巡检缺陷2：onShow 切班状态收敛反向变异
mutate('变异15 onShow 切班漏清 _all', 'js', '      this._all = [];\n', '');
mutate('变异16 onShow 切班漏清 _readKeep', 'js', '      this._readKeep = {};\n', '');
mutate('变异17 onShow 切班漏复位 _retriedOnce', 'js', '      this._retriedOnce = false;\n', '');
mutate('变异18 onShow 切班漏复位 _passed', 'js', '      this._passed = 0;\n', '');
mutate('变异19 onShow 切班漏调 _syncCounts', 'js',
  '      this._syncCounts();\n      this.load();', '      this.load();');

console.log(failed === 0 ? '✅ check-notice-batch-summary 全部通过' : '❌ check-notice-batch-summary 失败 ' + failed + ' 项');
process.exit(failed === 0 ? 0 : 1);
