#!/usr/bin/env node
/**
 * 门禁：点名「快标迟到预设分钟 + 未保存改动核对」（2026-12-26 方案1）
 * ------------------------------------------------------------
 * 静态锁 + 真源纯函数回放 + 页面方法体回放 + 内存变异自证（M2/M5）：
 *  ① attendance-diff.js 单一真源与 _dirtyOf 同口径（逐人状态/迟到分钟比对、缺记录回落 NORMAL）；
 *  ② dirtyTip 形如「原正常→旷课」「原旷课→正常」，changes 只含改动人，不污染入参；
 *  ③ _quickMark 内联 Math.min/max/round 归一迟到分钟（无外层 normLate 回放也能工作），
 *     默认 0 兼容原行为，绝不写 _explicitIds / Storage；
 *  ④ onlyDirty 与 onlyAbnormal / statusFilter 严格互斥，只滤 viewMembers，
 *     不碰 statusCounts 与 onSaveAll 保存集合；切日/切课/切组/保存/还原复位。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (t) => String(t || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const stripWxml = (t) => String(t || '').replace(/<!--[\s\S]*?-->/g, '');

const REL = {
  js: 'miniprogram/pkg-manage/attendance/index.js',
  wxml: 'miniprogram/pkg-manage/attendance/index.wxml',
  diff: 'miniprogram/pkg-manage/utils/attendance-diff.js'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function methodBody(src, name) {
  const m = new RegExp('\\b' + name + '\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n  \\}').exec(src);
  return m ? m[1] : '';
}
function loadDiff(src) {
  const mod = { exports: {} };
  new Function('module', 'exports', src)(mod, mod.exports);
  return mod.exports;
}

function audit(S) {
  const out = [];
  const ck = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js);
  const wxml = stripWxml(S.wxml);

  /* ---- 静态接线 ---- */
  ck(/require\('\.\.\/utils\/attendance-diff'\)/.test(js), '页面未接入 attendance-diff 单一真源');
  ck(/quickLateMinutes: 0/.test(js) && /quickLatePresets: \[0, 1, 2, 3, 5, 10, 15\]/.test(js), '快标迟到分钟预设/默认值缺失');
  ck(/onlyDirty: false/.test(js) && /dirtyChanges: \{\}/.test(js), '未保存改动核对态缺失');
  ck(/catchtap="onQuickLateTap"/.test(wxml) && /quickLatePresets/.test(wxml), '迟到分钟胶囊未渲染/接线');
  ck(/catchtap="onOnlyDirtyTap"/.test(wxml) && /本次改动 \{\{dirtyCount\}\}/.test(wxml), '本次改动 N 胶囊未渲染/接线');
  ck(/item\.dirtyTip/.test(wxml), '卡片改动提示未渲染');
  ck(/setStorage|getStorage/.test(js) === false, '新增态不得落 storage');

  const quickBody = methodBody(js, '_quickMark');
  ck(!!quickBody && /Math\.min\(120, Math\.max\(1, Math\.round\(raw\)\)\)/.test(quickBody),
    '_quickMark 未内联归一化迟到分钟（离线回放无外层 normLate）');
  ck(!!quickBody && /this\.data\.quickLateMinutes/.test(quickBody), '_quickMark 未读取预设分钟');
  ck(!!quickBody && /_explicitIds/.test(quickBody) === false, '_quickMark 不得写 _explicitIds（守请假权威）');
  ck(!!quickBody && /cur === status \? 'NORMAL' : status/.test(quickBody), '快标非「一键切换」语义');

  const mk = (fn) => methodBody(js, fn);
  ['_doDateChange', '_doGroupFilter', '_doSessionTap'].forEach((fn) => {
    const b = mk(fn);
    ck(!!b && /onlyDirty: false/.test(b) && /quickLateMinutes: 0/.test(b), fn + ' 未复位改动核对/预设分钟');
  });
  const decorate = mk('_decorate');
  ck(!!decorate && /attendanceDiff\.diffAttendance\(this\._savedAtt, att\)/.test(decorate),
    '_decorate 未接单一真源 diffAttendance');
  ck(!!decorate && /const dc = this\._dirtyOf\(\);\s*const onlyDirty = !!\(this\.data\.onlyDirty && dc > 0\);/.test(decorate),
    '保存/还原后改动归零未先算 dc 与局部 onlyDirty（M5 空屏）');
  ck(!!decorate && /if \(onlyDirty && !change\.changes\[c\.id\]\) return false;/.test(decorate),
    'onlyDirty 未只滤 viewMembers（或过滤未用局部变量）');
  ck(!!decorate && /onlyDirty,\s*dirtyCount: dc/.test(decorate),
    'setData 未与过滤同用局部 onlyDirty/dc');
  ck(!!decorate && /if \(this\.data\.onlyAbnormal && c\.cardStatus === 'normal'\) return false;/.test(decorate),
    '仅看异常过滤被误删');
  const onlyAb = mk('onOnlyAbnormalTap');
  const onlySt = mk('onStatusFilterTap');
  const onlyDt = mk('onOnlyDirtyTap');
  ck(!!onlyAb && /onlyDirty: on \? false/.test(onlyAb), '仅看异常未与 onlyDirty 互斥');
  ck(!!onlySt && /onlyDirty: next \? false/.test(onlySt), '单态筛选未与 onlyDirty 互斥');
  ck(!!onlyDt && /onlyAbnormal: on \? false/.test(onlyDt) && /statusFilter: on \? ''/.test(onlyDt),
    'onlyDirty 未与仅看异常/单态筛选互斥');

  /* ---- 纯函数真源回放 ---- */
  let m;
  try { m = loadDiff(S.diff); } catch (e) { out.push('attendance-diff 无法加载：' + e.message); }
  if (m) {
    const saved = { 1: { status: 'NORMAL', lateMinutes: 0 }, 2: { status: 'ABSENT', lateMinutes: 0 } };
    const cur = { 1: { status: 'ABSENT', lateMinutes: 0 }, 2: { status: 'NORMAL', lateMinutes: 0 }, 3: { status: 'LATE', lateMinutes: 5 } };
    const d = m.diffAttendance(saved, cur);
    ck(d.isDirty === true && d.dirtyCount === 3, 'diffAttendance 改动人数不符（含新增缺记录回落 NORMAL）');
    ck(Object.keys(d.changes).length === 3 && !d.changes[4], 'changes 只含改动人');
    ck(d.changes[1].tip === '原正常→旷课' && d.changes[2].tip === '原旷课→正常',
      'dirtyTip 变动提示不符（原正常→旷课 / 原旷课→正常）');
    ck(d.changes[3].tip === '原正常→迟到 5 分', '迟到分钟改动提示不符');
    ck(d.dirtyTip.indexOf('原正常→旷课') >= 0 && d.dirtyTip.indexOf('原旷课→正常') >= 0, 'dirtyTip 汇总串缺失');
    const same = m.diffAttendance(saved, JSON.parse(JSON.stringify(saved)));
    ck(same.isDirty === false && same.dirtyCount === 0 && same.dirtyTip === '', '无改动时应 isDirty=false');
    const snap = JSON.stringify(saved);
    m.diffAttendance(saved, cur);
    ck(JSON.stringify(saved) === snap, 'diffAttendance 不得污染入参');
    // 与页面 _dirtyOf 同口径回放
    const snapBody = methodBody(js, '_snapAtt');
    const dirtyBody = methodBody(js, '_dirtyOf');
    if (snapBody && dirtyBody) {
      const ctx = {
        data: { attMap: cur },
        _savedAtt: saved,
        _snapAtt: new Function('return function(){' + snapBody + '\n};')(),
        _dirtyOf: new Function('return function(){' + dirtyBody + '\n};')()
      };
      ck(ctx._dirtyOf.call(ctx) === d.dirtyCount, 'diffAttendance 与 _dirtyOf 计数不一致');
    }
  }

  /* ---- _quickMark 离线回放（无外层 normLate） ---- */
  if (quickBody) {
    let patched = null;
    let decorate = 0;
    const c = {
      data: { attMap: {}, quickLateMinutes: 5 },
      _explicitIds: {},
      setData(o, cb) { patched = o; if (typeof cb === 'function') cb(); },
      _decorate() { decorate++; }
    };
    const wxStub = { vibrateShort() {} };
    const fn = new Function('wx', 'id', 'status', quickBody);
    fn.call(c, wxStub, 1, 'LATE');
    ck(!!patched && patched.attMap[1].status === 'LATE' && patched.attMap[1].lateMinutes === 5,
      '回放：快标迟到未写入预设 5 分');
    c.data = { attMap: patched.attMap, quickLateMinutes: 5 };
    fn.call(c, wxStub, 1, 'LATE');
    ck(!!patched && patched.attMap[1].status === 'NORMAL' && patched.attMap[1].lateMinutes === 0,
      '回放：同分钟再点迟到未切回正常');
    c.data = { attMap: {}, quickLateMinutes: 0 };
    fn.call(c, wxStub, 2, 'LATE');
    ck(!!patched && patched.attMap[2].status === 'LATE' && patched.attMap[2].lateMinutes === 0,
      '回放：默认 0 时应记「迟到」不填分钟（兼容原行为）');
    c.data = { attMap: {}, quickLateMinutes: 999 };
    fn.call(c, wxStub, 3, 'LATE');
    ck(!!patched && patched.attMap[3].lateMinutes === 120, '回放：超长分钟未夹紧到 120');
    ck(Object.keys(c._explicitIds).length === 0, '回放：_quickMark 污染了 _explicitIds');
  }

  /* ---- _decorate 行为回放：改动归零（保存/还原）不得空屏（M5 rework） ---- */
  const decorateBody = mk('_decorate');
  if (decorateBody && m) {
    const runDecorate = (data, savedAtt) => {
      let patched = null;
      const c = {
        data: Object.assign({
          members: [{ id: 1, seq: 1, name: '甲' }, { id: 2, seq: 2, name: '乙' }],
          groupFilter: 'ALL', attMap: {}, leaveMap: {}, searchKey: '', statusFilter: '',
          onlyAbnormal: false, onlyDirty: false
        }, data),
        _savedAtt: savedAtt,
        _syncAlert() {},
        setData(o, cb) { patched = o; if (typeof cb === 'function') cb(); }
      };
      c._dirtyOf = new Function('return function(){' + methodBody(js, '_dirtyOf') + '\n};')();
      c._snapAtt = new Function('return function(){' + methodBody(js, '_snapAtt') + '\n};')();
      const fn = new Function('attendanceDiff', 'ms', 'pad2', 'normLate', decorateBody);
      fn.call(c, m, { matchName: () => false }, (n) => String(n || ''), (v) => Number(v) || 0);
      return patched;
    };
    // 场景 A：dc=0 且旧 onlyDirty=true（保存/还原后）→ 不得空屏，view 为全员且 onlyDirty 复位 false
    const zero = runDecorate({ onlyDirty: true, attMap: {} }, { 1: { status: 'NORMAL', lateMinutes: 0 }, 2: { status: 'NORMAL', lateMinutes: 0 } });
    ck(!!zero && zero.viewMembers.length === 2 && zero.onlyDirty === false && zero.dirtyCount === 0,
      '回放：改动归零后仅按旧 onlyDirty=true 进入 _decorate 不得空屏（view 应全员2人且 onlyDirty=false）');
    // 场景 B：dc=2 且 onlyDirty=true → 只列改动人
    const dirty = runDecorate({ onlyDirty: true, attMap: { 1: { status: 'ABSENT', lateMinutes: 0 }, 2: { status: 'LATE', lateMinutes: 5 } } },
      { 1: { status: 'NORMAL', lateMinutes: 0 }, 2: { status: 'NORMAL', lateMinutes: 0 } });
    ck(!!dirty && dirty.viewMembers.length === 2 && dirty.onlyDirty === true && dirty.dirtyCount === 2,
      '回放：有改动时 onlyDirty 仍只列改动人');
    // 场景 C：dc=2、onlyDirty=true 但改动仅 1 人 → view 恰 1 人
    const one = runDecorate({ onlyDirty: true, attMap: { 1: { status: 'ABSENT', lateMinutes: 0 }, 2: { status: 'NORMAL', lateMinutes: 0 } } },
      { 1: { status: 'NORMAL', lateMinutes: 0 }, 2: { status: 'NORMAL', lateMinutes: 0 } });
    ck(!!one && one.viewMembers.length === 1 && one.viewMembers[0].id === 1 && one.onlyDirty === true,
      '回放：onlyDirty 单人改动恰列 1 人');
  }
  return out;
}

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const base = audit(RAW);
if (base.length) base.forEach(bad);
else ok('全部基础判据通过（静态 + 纯函数回放 + 离线 _quickMark 回放）');

function mutate(label, key, from, to) {
  if (RAW[key].indexOf(from) < 0) { bad(label + '：变异锚点未命中'); return; }
  const S = Object.assign({}, RAW);
  S[key] = RAW[key].replace(from, to);
  const res = audit(S);
  if (res.length) ok(label + '：变异后翻红 ' + res.length + ' 项');
  else bad(label + '：变异后仍全绿（门禁失效）');
}
mutate('变异1 迟到分钟移除内联归一', 'js',
  'const min = raw > 0 ? Math.min(120, Math.max(1, Math.round(raw))) : 0;',
  'const min = raw;');
mutate('变异2 _quickMark 忽略预设分钟', 'js',
  'const raw = Number(this.data.quickLateMinutes) || 0;', 'const raw = 0;');
mutate('变异3 onlyDirty 未与 onlyAbnormal 互斥', 'js',
  'onlyDirty: on ? false : this.data.onlyDirty', 'onlyDirty: this.data.onlyDirty');
mutate('变异4 onlyDirty 过滤污染 statusCounts', 'js',
  'if (onlyDirty && !change.changes[c.id]) return false;', '');
mutate('变异5 切日不复位', 'js',
  "statusFilter: '', onlyDirty: false, quickMode: 'off', quickLateMinutes: 0, sheetShow: false }, () => {\n      this._loadLeave();",
  "statusFilter: '', quickMode: 'off', sheetShow: false }, () => {\n      this._loadLeave();");
mutate('变异6 改动提示文案改错', 'diff',
  "const tip = '原' + fromText + '→' + toText;", "const tip = '已改';");
mutate('变异7 胶囊改 bindtap', 'wxml', 'catchtap="onOnlyDirtyTap"', 'bindtap="onOnlyDirtyTap"');
mutate('变异8 迟到分钟胶囊改 bindtap', 'wxml', 'catchtap="onQuickLateTap"', 'bindtap="onQuickLateTap"');
mutate('变异9 过滤仍用旧 this.data.onlyDirty（改动归零空屏）', 'js',
  'if (onlyDirty && !change.changes[c.id]) return false;', 'if (this.data.onlyDirty && !change.changes[c.id]) return false;');
mutate('变异10 dc 后置（局部 onlyDirty 恒旧值）', 'js',
  'const onlyDirty = !!(this.data.onlyDirty && dc > 0);', 'const onlyDirty = !!this.data.onlyDirty;');
mutate('变异11 setData 忘了复位 onlyDirty', 'js',
  'onlyDirty,\n      dirtyCount: dc', 'onlyDirty: this.data.onlyDirty,\n      dirtyCount: dc');

console.log(failed === 0 ? '✅ check-attendance-diff 全部通过' : '❌ check-attendance-diff 失败 ' + failed + ' 项');
process.exit(failed === 0 ? 0 : 1);
