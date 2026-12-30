#!/usr/bin/env node
/**
 * 门禁：班级管理原生开学日选择 + 班名快搜与周次进度 + 一键复制入班/教职工邀请话术
 * （2026-12-29 · idea-20261229 方案1，card#1275）
 * ============================================================
 * 行为回放：真跑 classes-view.js 纯函数 + 生产 _applyFilter / onCopyJoinGuide /
 *   onCopyStaffCodeGuide 方法体，校验派生只读、空态区分、脱敏文案与双权限闸；
 * 静态锁住：不改 _allClasses、不新增 bottom-sheet、不动 page-meta 锁滚表达式与
 *   #cl-card-{{item.id}} 共享元素锚点、原生 <picker mode="date">、catchtap 防误触；
 * 变异自证：改坏任一关键锚点必须翻红（M1/M2/M3/M5）。
 * 用法：node scripts/check-classes-view.js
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
  view: 'miniprogram/pkg-manage/utils/classes-view.js',
  js: 'miniprogram/pkg-manage/classes/index.js',
  wxml: 'miniprogram/pkg-manage/classes/index.wxml',
  wxss: 'miniprogram/pkg-manage/classes/index.wxss'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function loadView(code) {
  const box = { module: { exports: {} }, exports: {}, Date, Math, Number, String, Object, Array };
  box.exports = box.module.exports;
  vm.runInNewContext(code, box, { filename: 'classes-view.js' });
  return box.module.exports;
}

/** 按大括号配对抽方法体（不改源码，供真跑回放） */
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

function runMethod(body, ctx, env) {
  const names = Object.keys(env || {});
  const fn = new Function(names.join(','), 'return (function() {' + body + '}).call(this);');
  return fn.apply(ctx, names.map(k => env[k]));
}
/** 同步 Promise 桩：让 onRandomToken 的双层 then 回调在同步回放里真跑 */
function syncThen(val) {
  return {
    then(fn) { return typeof fn === 'function' ? syncThen(fn(val)) : syncThen(val); },
    catch() { return syncThen(val); }
  };
}

const ALL = [
  { id: 1, name: '示例班级C', joinToken: 'JOIN-A1', inviteCode: '12345678', termStart: '2026-09-01', totalWeeks: 16, isMine: true, isActive: true },
  { id: 2, name: '示例班级B', joinToken: 'JOIN-B2', inviteCode: '87654321', termStart: '2026-11-10', totalWeeks: 16, isMine: false, isActive: true },
  { id: 3, name: '示例班级A', joinToken: 'JOIN-C3', inviteCode: '11112222', termStart: '2026-02-01', totalWeeks: 16, isMine: false, isActive: true }
];
const STAFF = [
  { id: 7, name: '王老师', classIds: [1, 2] },
  { id: 8, name: '李老师', classIds: [] }
];

function judge(S) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js);
  const wxml = stripWxml(S.wxml);
  let v = null;
  try { v = loadView(S.view); } catch (e) { out.push('classes-view 加载失败：' + e.message); }
  if (!v) return out;

  /* ---- 静态契约：守住既有真源、锁滚、共享元素锚点 ---- */
  p(!/\b(wx\.|require\(|api\.|getApp\(|setStorage|getStorage)/.test(S.view),
    'classes-view 引入运行时依赖（应为零 wx/storage/请求）');
  p(js.indexOf("require('../utils/classes-view')") >= 0, '班级页未 require classes-view');
  p(js.indexOf('this._allClasses = util.sortClasses(list)') >= 0, '_allClasses 真源被破坏');
  p((wxml.match(/<bottom-sheet\b/g) || []).length === (stripWxml(RAW.wxml).match(/<bottom-sheet\b/g) || []).length,
    '新增了 bottom-sheet（不得新增，沿用既有弹层）');
  p(wxml.indexOf('<page-meta page-style="{{(createShow || renameShow || qrShow || wbShow || importShow || staffMgrShow || delShow) ? \'overflow:hidden\' : \'\'}}"></page-meta>') >= 0,
    'page-meta 锁滚表达式被改动');
  p(wxml.indexOf('id="cl-card-{{item.id}}"') >= 0, '#cl-card-{{item.id}} 共享元素锚点丢失');
  p(wxml.indexOf('<picker mode="date"') >= 0 && wxml.indexOf('bindchange="onCreateTerm"') >= 0,
    '新建班级开学日期未升级为原生 date picker');
  p(wxml.indexOf('bindinput="onClassKw"') >= 0 && wxml.indexOf('catchtap="onClassKwClear"') >= 0,
    '快搜框 / catchtap 清空接线缺失');
  p(wxml.indexOf('{{item.termLabel}}') >= 0, '卡片学期周次徽章缺失');
  p(wxml.indexOf('{{classEmptyText}}') >= 0, '空态区分文案未接线');
  p(wxml.indexOf('catchtap="onCopyJoinGuide"') >= 0, '复制入班指引未接 catchtap');
  p(wxml.indexOf('catchtap="onCopyStaffCodeGuide"') >= 0, '复制教职工邀请话术未接 catchtap');
  p(wxml.indexOf('bindtap="onCopyStaffCode"') >= 0 && wxml.indexOf('bindtap="onCopyToken"') >= 0,
    '原单码复制按钮被改动');
  p(!/AI|智能/.test(S.wxml), '界面出现 AI 字眼');
  p(/_applyFilter\(\) \{[\s\S]{0,400}classesView\.filterClasses\(/.test(stripJs(S.js)),
    '_applyFilter 未走 classes-view 单一真源');
  p(stripJs(S.js).indexOf('/^\\d{4}-\\d{2}-\\d{2}$/.test(termStart)') >= 0,
    '开学日期合法性校验缺失');
  // 2026-12-29 rework-1：口令真源同步 + 教职工绑班多选与顶部筛选视图解耦
  p(js.indexOf('allClasses: [],') >= 0 && /this\.setData\(\{ allClasses: this\._allClasses \}\);/.test(js),
    '_load 未同步写入只读全量 allClasses');
  p(/onRandomToken\(\) \{[\s\S]{0,1400}this\._allClasses = allClasses;[\s\S]{0,400}this\._applyFilter\(\);/.test(js),
    'onRandomToken 未同步真源 _allClasses 并重跑 _applyFilter');
  p((wxml.match(/wx:for="\{\{allClasses\}\}"/g) || []).length === 2
    && (wxml.match(/wx:for="\{\{classes\}\}"/g) || []).length === 1,
    '教职工绑班两处多选未改遍历只读全量 allClasses / 顶部卡片列表被误改');

  /* ---- 行为回放：纯函数 ---- */
  const m1 = v.deriveClassMeta(ALL[0], '2026-09-10');
  p(m1.termState === 'in' && m1.termLabel === '第 2/16 周', '学期中周次派生错误：' + JSON.stringify(m1));
  p(v.deriveClassMeta(ALL[0], '2026-08-20').termLabel === '未开学', '未开学标签错误');
  p(v.deriveClassMeta(ALL[0], '2028-01-10').termLabel === '已结课', '已结课标签错误');
  p(v.deriveClassMeta({ termStart: 'bad', totalWeeks: 16 }, '2026-09-10').termLabel === '', '非法开学日未 fail-closed');
  p(v.deriveClassMeta(ALL[0], '2026-09-01').termLabel === '第 1/16 周', '开学首日周次错误');

  const snap = ALL.map(x => Object.assign({}, x));
  const f1 = v.filterClasses(ALL, 7, STAFF, '');
  p(f1.length === 2 && f1[0].id === 1 && f1[1].id === 2, '教职工筛选错误');
  const f2 = v.filterClasses(ALL, 7, STAFF, 'join-b2');
  p(f2.length === 1 && f2[0].id === 2, '教职工筛选与口令快搜叠加错误');
  const f3 = v.filterClasses(ALL, 0, STAFF, '示例班级A');
  p(f3.length === 1 && f3[0].id === 3, '班名快搜错误');
  p(JSON.stringify(ALL) === JSON.stringify(snap), 'filterClasses 改写了入参真源');
  p(v.emptyTextOf(0, '  ') === '暂无班级' && v.emptyTextOf(8, '').indexOf('未绑定班级') >= 0
    && v.emptyTextOf(0, 'xyz').indexOf('没有匹配') >= 0, '三类空态文案区分错误');

  const guide = v.buildJoinGuide(ALL[0]);
  p(guide.indexOf('示例班级C') >= 0 && guide.indexOf('JOIN-A1') >= 0 && guide.indexOf('12345678') >= 0
    && guide.indexOf('绑定班级') >= 0, '入班指引不完整');
  p(guide.indexOf('学号') < 0 && guide.indexOf('seq') < 0, '入班指引泄露学号隐私字段');
  p(v.buildJoinGuide(null) === '', '空班级入班指引未返回空串');
  const sguide = v.buildStaffCodeGuide('王老师', 'ABCD1234', 48);
  p(sguide.indexOf('王老师') >= 0 && sguide.indexOf('ABCD1234') >= 0 && sguide.indexOf('48 小时') >= 0
    && sguide.indexOf('我是老师') >= 0, '教职工邀请话术不完整');
  p(v.buildStaffCodeGuide('王老师', '', 48) === '', '空码邀请话术未返回空串');

  /* ---- 行为回放：生产 _applyFilter ---- */
  const applyBody = methodBody(S.js, '_applyFilter');
  p(!!applyBody && stripJs(S.js).indexOf('_todayStr()') >= 0, '生产 _applyFilter / _todayStr 缺失');
  if (applyBody) {
    const ctx = {
      data: { staffFilterId: 0, staffList: STAFF, classKw: '' },
      _allClasses: ALL,
      // 固定回放日期，使周次断言不随运行当天漂移
      _todayStr() { return '2026-09-10'; },
      setData(patch) { Object.assign(this.data, patch); }
    };
    runMethod(applyBody, ctx, { classesView: v });
    p(ctx.data.classes.length === 3 && ctx.data.classes[0].termLabel === '第 2/16 周',
      '_applyFilter 未派生学期周次徽章');
    ctx.data.staffFilterId = 7;
    ctx.data.classKw = 'JOIN-B2';
    runMethod(applyBody, ctx, { classesView: v });
    p(ctx.data.classes.length === 1 && ctx.data.classes[0].id === 2,
      '_applyFilter 教职工 + 口令叠加筛选失败');
    ctx.data.classKw = '不存在';
    runMethod(applyBody, ctx, { classesView: v });
    p(ctx.data.classes.length === 0 && ctx.data.classEmptyText.indexOf('没有匹配') >= 0,
      '_applyFilter 空态未区分无搜索结果');
    p(JSON.stringify(ctx._allClasses) === JSON.stringify(ALL), '_applyFilter 污染了 _allClasses 真源');
  }

  /* ---- 2026-12-29 rework-1 行为回放：onRandomToken 真源同步 + 快搜新口令不回滚 ---- */
  const randBody = methodBody(S.js, 'onRandomToken');
  p(!!randBody, '生产 onRandomToken 方法体缺失');
  if (randBody && applyBody) {
    const ctx = {
      data: {
        staffFilterId: 0, staffList: STAFF, classKw: '',
        qrClass: Object.assign({}, ALL[0]),
        classes: ALL.map(x => Object.assign({}, x)),
        allClasses: ALL.map(x => Object.assign({}, x))
      },
      _allClasses: ALL.map(x => Object.assign({}, x)),
      _todayStr() { return '2026-09-10'; },
      _regenQr() {},
      _applyFilter: function () { return runMethod(applyBody, this, { classesView: v }); },
      setData(patch) { Object.assign(this.data, patch); }
    };
    const util = { confirm() { return syncThen(true); }, toast() {} };
    const api = { classRandomToken() { return syncThen({ joinToken: 'NEW-TOKEN' }); } };
    runMethod(randBody, ctx, { util, api });
    p(ctx._allClasses[0].joinToken === 'NEW-TOKEN'
      && ctx.data.allClasses[0].joinToken === 'NEW-TOKEN'
      && ctx.data.qrClass.joinToken === 'NEW-TOKEN',
      'onRandomToken 未同步 _allClasses / allClasses / qrClass 真源');
    ctx.data.classKw = 'NEW-TOKEN';
    ctx._applyFilter();
    p(ctx.data.classes.length === 1 && ctx.data.classes[0].joinToken === 'NEW-TOKEN',
      'onRandomToken 后顶部快搜新口令命中 0 条');
    ctx.data.classKw = '';
    ctx._applyFilter();
    p(ctx.data.classes[0].joinToken === 'NEW-TOKEN',
      'onRandomToken 后清空搜索卡片口令回滚旧值');
  }

  /* ---- 行为回放：复制 handler ---- */
  const joinBody = methodBody(S.js, 'onCopyJoinGuide');
  const staffBody = methodBody(S.js, 'onCopyStaffCodeGuide');
  p(!!joinBody && !!staffBody, '复制指引 handler 缺失');
  if (joinBody && staffBody) {
    const clips = [];
    const wx = { setClipboardData(o) { clips.push(o.data); } };
    const util = { toast() {} };
    const c1 = { data: { qrClass: ALL[0] } };
    runMethod(joinBody, c1, { classesView: v, wx, util });
    p(clips.length === 1 && clips[0].indexOf('JOIN-A1') >= 0, 'onCopyJoinGuide 未写入完整入班指引');
    const c2 = { data: { staffCodeShow: false, staffCode: 'ABCD1234', staffCodeName: '王老师', staffCodeHours: 48 } };
    runMethod(staffBody, c2, { classesView: v, wx, util });
    p(clips.length === 1, 'onCopyStaffCodeGuide 未做 staffCodeShow 权限闸');
    c2.data.staffCodeShow = true;
    runMethod(staffBody, c2, { classesView: v, wx, util });
    p(clips.length === 2 && clips[1].indexOf('ABCD1234') >= 0, 'onCopyStaffCodeGuide 未写入邀请话术');
  }

  /* ---- 2026-12-30 每日巡检缺陷4 回放：冷启动异步身份就绪补拉教职工 + 本班 isMine 重算 ---- */
  const loadBody = methodBody(S.js, '_load');
  const roleBody = methodBody(S.js, '_syncRole');
  p(!!loadBody && !!roleBody, '_load / _syncRole 方法体缺失');
  if (loadBody && roleBody) {
    const staffCalls = [], filterCalls = [];
    let superNow = false, readyCb = null;
    const app = {
      globalData: { profile: null, authChecked: false },
      isSuper: () => superNow,
      ready: () => ({ then: (cb) => { readyCb = cb; return { catch: () => {} }; }, catch: () => {} })
    };
    const ctx = {
      data: { isSuper: false, staffList: [], staffFilterId: 0, classKw: '' },
      setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); },
      _loadStaff() { staffCalls.push(true); },
      _applyFilter() { filterCalls.push(true); },
      _syncRole() { runMethod(roleBody, this, { getApp: () => app }); }
    };
    const api = { classList: () => syncThen([{ id: 1, name: '一班' }, { id: 7, name: '七班' }]) };
    const util = { sortClasses: (l) => l };
    // 冷启动 onLoad 先 _load()：profile 为空 → myClassId=1、isSuper=false 跳过 _loadStaff
    runMethod(loadBody, ctx, { getApp: () => app, api, util });
    p(ctx._myClassId === 1 && ctx._allClasses[0].isMine === true
        && ctx._allClasses[1].isMine === false && staffCalls.length === 0,
      '_load 冷启动基线或 _myClassId 记录错误');
    // onShow 先按未就绪身份同步（挂 ready 回调）
    runMethod(roleBody, ctx, { getApp: () => app });
    p(typeof readyCb === 'function', '_syncRole 未在 authChecked=false 时挂 app.ready() 补刷');
    // app.ready() 就绪：profile 到达 classId=7、isSuper 翻真
    staffCalls.length = 0; filterCalls.length = 0;
    superNow = true;
    app.globalData.authChecked = true;
    app.globalData.profile = { id: 42, classId: 7 };
    if (typeof readyCb === 'function') readyCb();
    p(ctx.data.isSuper === true && staffCalls.length === 1,
      '_syncRole 身份翻真后未补调 _loadStaff()');
    p(ctx._allClasses[0].isMine === false && ctx._allClasses[1].isMine === true
        && ctx.data.allClasses[1].isMine === true && filterCalls.length === 1,
      '_syncRole 本班 classId 变化后未重算 _allClasses/allClasses isMine 并重跑 _applyFilter()');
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
mutate('变异1 学期进度周次写死', 'view', "const week = Math.floor(diff / 7) + 1;", 'const week = 1;');
mutate('变异2 快搜不叠加教职工筛选', 'view',
  'list = list.filter(c => ids.indexOf(Number(c && c.id)) >= 0);', '/* noop */');
mutate('变异3 快搜不搜口令', 'view',
  '[c && c.name, c && c.joinToken, c && c.inviteCode]', '[c && c.name]');
mutate('变异4 入班指引泄露学号', 'view',
  "if (cls.joinToken) lines.push('班级口令：' + cls.joinToken);",
  "if (cls.joinToken) lines.push('班级口令：' + cls.joinToken + ' 学号：' + (cls.sampleNo || '20260001'));");
mutate('变异5 邀请话术空码不返回空串', 'view',
  "if (!c) return '';", '/* noop */');
mutate('变异6 _applyFilter 不走单一真源', 'js',
  'classesView.filterClasses(this._allClasses || [], fid, this.data.staffList || [], kw)',
  '(this._allClasses || [])');
mutate('变异7 新建日期改回文本框', 'wxml',
  '<picker mode="date" value="{{createTermStart}}" start="2000-01-01" end="2099-12-31" bindchange="onCreateTerm">',
  '<input value="{{createTermStart}}" bindinput="onCreateTerm" />');
mutate('变异8 复制指引改为冒泡', 'wxml', 'catchtap="onCopyJoinGuide"', 'bindtap="onCopyJoinGuide"');
mutate('变异9 教职工邀请话术漏双闸', 'js',
  'if (!this.data.staffCodeShow || !this.data.staffCode) return;',
  'if (!this.data.staffCode) return;');
mutate('变异10 page-meta 锁滚表达式被改', 'wxml',
  "(createShow || renameShow || qrShow || wbShow || importShow || staffMgrShow || delShow)",
  '(createShow || delShow)');
mutate('变异11 onRandomToken 漏同步 _allClasses 真源', 'js',
  'this._allClasses = allClasses;', '/* noop */');
mutate('变异12 onRandomToken 漏重跑 _applyFilter', 'js',
  "          this._applyFilter();\n          util.toast('已生成新口令');",
  "          util.toast('已生成新口令');");
mutate('变异13 新建绑班多选改回遍历 classes', 'wxml',
  'wx:for="{{allClasses}}"\n            wx:key="id"',
  'wx:for="{{classes}}"\n            wx:key="id"');
mutate('变异14 行内绑班编辑器改回遍历 classes', 'wxml',
  'wx:for="{{allClasses}}"\n              wx:for-item="c"',
  'wx:for="{{classes}}"\n              wx:for-item="c"');
// 2026-12-30 每日巡检缺陷4：冷启动异步身份就绪补刷反向变异
mutate('变异15 _syncRole 身份翻真漏补拉教职工', 'js',
  '      if (!prevSuper && isSuper && !(this.data.staffList || []).length) this._loadStaff();', '');
mutate('变异16 _syncRole 漏重算 isMine', 'js',
  '        this._allClasses = this._allClasses.map(c => Object.assign({}, c, {\n          isMine: Number(c.id) === Number(myClassId)\n        }));', '');
mutate('变异17 _load 回包漏记 _myClassId 基线', 'js',
  '        this._myClassId = myClassId;\n', '');

console.log(failed === 0 ? '✅ check-classes-view 全部通过' : '❌ check-classes-view 失败 ' + failed + ' 项');
process.exit(failed === 0 ? 0 : 1);
