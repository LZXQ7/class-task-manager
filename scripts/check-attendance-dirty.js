#!/usr/bin/env node
/**
 * 考勤点名「防误丢」专项门禁（2026-12-04 方案一）
 * =============================================================
 * 行为级：抽真源页面的 _snapAtt / _dirtyOf 方法体，在 mock this 上真跑，
 * 验证「未保存变更数」语义（新增/改状态/改分钟/删记录都计数，NORMAL 空记不算）。
 * 静态级：锁切课/切日期/切组/返回四条守卫路径、站内 dialog 接线与系统返回兜底。
 * 变异自证：改坏任一关键锚点必须翻红（M2 假绿防线）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const JS = read('miniprogram/pkg-manage/attendance/index.js');
const WXML = read('miniprogram/pkg-manage/attendance/index.wxml');
const JSONSRC = read('miniprogram/pkg-manage/attendance/index.json');
const HOME = read('miniprogram/pages/home/index.js');
const HOME_WXML = read('miniprogram/pages/home/index.wxml');

function methodBody(src, name) {
  const re = new RegExp('  ' + name + '\\(\\) \\{([\\s\\S]*?)\\n  \\},');
  const m = re.exec(src);
  return m ? m[1] : '';
}

function check(S) {
  const bad = [];
  const ck = (c, m) => { if (!c) bad.push(m); };

  const snapBody = methodBody(S.js, '_snapAtt');
  const dirtyBody = methodBody(S.js, '_dirtyOf');
  ck(!!snapBody && !!dirtyBody, '能抽到 _snapAtt / _dirtyOf 方法体');
  if (snapBody && dirtyBody) {
    const snap = new Function('return function() {' + snapBody + '\n};')();
    const dirty = new Function('return function() {' + dirtyBody + '\n};')();
    const ctxOf = (base, attMap) => ({
      data: { attMap },
      _savedAtt: base,
      _snapAtt: snap,
      _dirtyOf: dirty
    });
    const d = (base, map) => dirty.call(ctxOf(base, map));
    ck(d({}, {}) === 0, '空基线 + 空点名 = 0 处未保存');
    ck(d({}, { 1: { status: 'LATE', lateMinutes: 5 } }) === 1, '新增一处迟到 = 1 处未保存');
    ck(d({ 1: { status: 'LATE', lateMinutes: 5 } }, { 1: { status: 'LATE', lateMinutes: 5 } }) === 0,
      '与基线一致 = 0（保存后不再误拦）');
    ck(d({ 1: { status: 'LATE', lateMinutes: 5 } }, { 1: { status: 'LATE', lateMinutes: 8 } }) === 1,
      '只改迟到分钟也计 1 处');
    ck(d({ 1: { status: 'ABSENT' } }, {}) === 1, '删掉一条已有异常记录也计 1 处');
    ck(d({}, { 1: { status: 'NORMAL', lateMinutes: 0 } }) === 0, '新增 NORMAL 空记不算未保存');
  }

  ck(/if \(this\._guardThen\(\(\) => this\._doSessionTap\(i\)\)\) return;/.test(S.js), '切课先过守卫');
  ck(/if \(this\._guardThen\(\(\) => this\._doDateChange\(d\)\)\) return;/.test(S.js), '切日期先过守卫');
  ck(/if \(this\._guardThen\(\(\) => this\._doGroupFilter\(key\)\)\) return;/.test(S.js), '切组先过守卫');
  ck(/if \(this\._guardThen\(\(\) => wx\.navigateBack\(\)\)\) return;/.test(S.js), '返回先过守卫');
  ck(/<dialog/.test(S.wxml) && /show="\{\{guardShow\}\}"/.test(S.wxml),
    '离开确认用站内 dialog（非原生 wx.showModal）');
  ck(!/wx\.showModal/.test(S.js), '不用原生 wx.showModal 白板弹窗');
  ck(/"dialog": "\.\.\/\.\.\/components\/dialog\/index"/.test(S.json), 'dialog 组件已注册');
  ck(/<page-meta page-style="\{\{\(sheetShow \|\| guardShow\)/.test(S.wxml), '守卫接入 page-meta 滚动锁');
  ck(/sheet-open="\{\{sheetShow \|\| guardShow\}\}"/.test(S.wxml), '守卫接入 nav-bar sheet-open');
  ck(/wx\.enableAlertBeforeUnload/.test(S.js) && /wx\.disableAlertBeforeUnload/.test(S.js),
    '系统右滑/物理返回兜底 + 无脏数据时关闭');
  ck(/onSearchInput/.test(S.js) && /onOnlyAbnormalTap/.test(S.js), '搜索 / 仅看异常 handler 在位');
  ck(/if \(this\.data\.onlyAbnormal && c\.cardStatus === 'normal'\) return false;/.test(S.js),
    '仅看异常只过滤展示层卡片');
  ck(/wx:if="\{\{canCourseInfo && canLeave\}\}" class="ci-go"/.test(S.homeWxml) &&
    /onCourseInfoGoAtt/.test(S.home) && /courseInfoSessionId/.test(S.home),
    '首页「去考勤」权限门控 + 直达参数');

  /* 1.0.9.35 三处纯前端缺陷的静态锁（行为回放见 checkSessionScope） */
  ck(/if \(!sessionId\) \{[\s\S]{0,220}this\.setData\(\{ attMap: \{\} \}/.test(S.js),
    '当天无课次未早退清空 attMap（sessionId=0 会串拉全天记录）');
  ck(/console\.error\('\[attendance\] 考勤记录重拉失败'/.test(S.js) && /考勤记录加载失败，请重试/.test(S.js),
    '重拉失败静默吞错（M3）');
  ck(/this\._explicitIds = \{\};\s*this\._savedAtt = this\._snapAtt\(\);/.test(S.js),
    '保存成功未清空 _explicitIds 并就地前移基线');
  return bad.concat(checkSessionScope(S));
}

/** 行为回放：抽真源方法体在 mock this 上跑，专抓静态看不到的串显/残留（M2 假绿防线）。 */
function checkSessionScope(S) {
  const bad = [];
  const ck = (c, m) => { if (!c) bad.push(m); };
  const loadBody = methodBody(S.js, '_loadAttendance');
  const saveBody = methodBody(S.js, 'onSaveAll');
  const snapBody = methodBody(S.js, '_snapAtt');
  ck(!!loadBody && !!saveBody && !!snapBody, '能抽到 _loadAttendance / onSaveAll / _snapAtt 方法体');
  if (!loadBody || !saveBody || !snapBody) return bad;

  const snap = new Function('return function() {' + snapBody + '\n};')();
  const utilStub = { toast() {} };

  // ① 当天无课次（sessions 为空 → sessionId=0）：一次请求都不能发，派生态全清且必须重绘
  if (loadBody) {
    let calls = 0;
    let decorated = 0;
    const ctx = {
      data: { sessions: [], sessionIndex: 0, date: '2026-12-05', attMap: { 1: { status: 'LATE', lateMinutes: 5 } } },
      _explicitIds: { 1: 1 },
      _savedAtt: { 1: { status: 'LATE', lateMinutes: 5 } },
      setData(patch, cb) { this.data = Object.assign({}, this.data, patch); if (cb) cb(); },
      _snapAtt: snap,
      _decorate() { decorated += 1; },
      _payload: (o) => o
    };
    const api = { attendanceList: () => { calls += 1; return { then() { return { catch() {} }; } }; } };
    try {
      new Function('api', 'util', 'return function(){' + loadBody + '\n};')(api, utilStub).call(ctx);
    } catch (e) { bad.push('无课次回放抛异常：' + e.message); }
    ck(calls === 0, '无课次仍发 attendanceList 请求（sessionId=0 串显）');
    ck(Object.keys(ctx.data.attMap).length === 0, '无课次未清空 attMap');
    ck(Object.keys(ctx._savedAtt).length === 0, '无课次未清空 _savedAtt');
    ck(Object.keys(ctx._explicitIds).length === 0, '无课次未清空 _explicitIds');
    ck(decorated === 1, '无课次未回调 _decorate（M3 静默不刷新）');
  }

  // ② 保存成功：显式覆盖请假态消费掉、基线就地前移，重拉失败也不误弹未保存
  if (saveBody) {
    let reloaded = 0;
    const ctx = {
      data: {
        canEdit: true, saving: false,
        sessions: [{ id: 328, scope: '' }], sessionIndex: 0,
        groupFilter: 'ALL', date: '2026-12-05',
        members: [{ id: 1, name: '甲', groupTag: 'A' }],
        attMap: { 1: { status: 'NORMAL', lateMinutes: 0 } },
        leaveMap: { 1: { text: '病假' } }
      },
      _explicitIds: { 1: 1 },
      _savedAtt: {},
      setData(patch, cb) { this.data = Object.assign({}, this.data, patch); if (cb) cb(); },
      _snapAtt: snap,
      _decorate() {},
      _payload: (o) => o,
      _loadAttendance() { reloaded += 1; }
    };
    const thenable = { then(fn) { fn(); return { catch() {} }; } };
    const api = { attendanceSave: () => thenable };
    try {
      new Function('api', 'util', 'normLate', 'return function(){' + saveBody + '\n};')(
        api, utilStub, (n) => Math.max(0, Number(n) || 0)
      ).call(ctx);
    } catch (e) { bad.push('保存成功回放抛异常：' + e.message); }
    ck(Object.keys(ctx._explicitIds).length === 0, '保存成功未清空 _explicitIds');
    ck(!!ctx._savedAtt[1], '保存成功未以当前 attMap 前移基线 _savedAtt');
    ck(reloaded === 1, '保存成功后未云端对账 _loadAttendance');
  }
  return bad;
}

const S = { js: JS, wxml: WXML, json: JSONSRC, home: HOME, homeWxml: HOME_WXML };
const base = check(S);
base.forEach((m) => console.log('FAIL  ' + m));
console.log('基础判据：' + (base.length ? base.length + ' 项未通过' : '全部通过'));

let caught = 0;
function variant(name, mutate, judge) {
  const V = Object.assign({}, S);
  mutate(V);
  const n = check(V).length;
  const ok = judge ? judge(n, base.length) : n > base.length;
  if (ok) caught += 1;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + '变异「' + name + '」' + (ok ? '被抓到' : '没被抓到（假绿）'));
}
variant('脏态比对恒返回 0', (V) => {
  // 行为变异：把 _dirtyOf 的 return n 直接改成 return 0
  const m = /  _dirtyOf\(\) \{([\s\S]*?)\n  \},/.exec(V.js);
  V.js = V.js.replace(m[0], m[0].replace('    return n;', '    return 0;'));
});
variant('切课不过守卫', (V) => { V.js = V.js.replace('if (this._guardThen(() => this._doSessionTap(i))) return;', ''); });
variant('dialog 组件注册被删', (V) => { V.json = V.json.replace(/,\s*"dialog": "[^"]+"/, ''); });
variant('系统返回兜底被删', (V) => { V.js = V.js.split('wx.enableAlertBeforeUnload').join('wx.noSuchAlert'); });
variant('首页去考勤取消权限门控', (V) => { V.homeWxml = V.homeWxml.replace('wx:if="{{canCourseInfo && canLeave}}" class="ci-go"', 'class="ci-go"'); });
variant('无课次仍拉全天考勤', (V) => {
  const from = "    if (!sessionId) {\n      if (this._unloaded || seq !== this._attSeq) return;\n      this._explicitIds = {};\n      this.setData({ attMap: {} }, () => {\n        this._savedAtt = this._snapAtt();\n        this._decorate();\n      });\n      return;\n    }\n";
  V.js = V.js.replace(from, '');
});
variant('保存成功不清 _explicitIds', (V) => {
  V.js = V.js.replace("        this._explicitIds = {};\n        this._savedAtt = this._snapAtt();\n        this._decorate();\n", '');
});

console.log('变异自证：' + caught + '/7 抓到');
if (base.length || caught !== 7) { console.log('[FAIL] 防误丢门禁未通过'); process.exit(1); }
console.log('[PASS] 防误丢门禁 静态 + 行为回放 + 变异自证 全部通过');
