#!/usr/bin/env node
/**
 * 门禁：课堂点名连续快标模式（2026-12-17 · card#918 方案3）
 * 静态接线 + 方法体回放（三态切换 / 请假走详情 / 切日切课切组复位）+ 内存变异自证（M2/M5）。
 * 用法：node scripts/check-attendance-quick-mark.js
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
  wxml: 'miniprogram/pkg-manage/attendance/index.wxml'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function methodBody(src, name) {
  const m = new RegExp(name + '\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n  \\}').exec(src);
  return m ? m[1] : '';
}

function audit(S) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js);
  const wxml = stripWxml(S.wxml);

  /* ---- 静态判据 ---- */
  p(/quickMode: 'off',\s*quickModeItems:/.test(js), '快标态默认值非「关」');
  p(/setStorage|getStorage|wx\.setStorage/.test(js) === false, '快标态不得落 storage');
  p(/catchtap="onQuickMode"/.test(wxml) && /quickModeItems/.test(wxml), '快标切换未渲染 / 缺 catchtap');
  p(/数据/.test('') === false && /data-k="\{\{item\.key\}\}"/.test(wxml), '快标档位缺 data-k');

  const modeBody = methodBody(js, 'onQuickMode');
  p(!!modeBody && /k !== 'off' && k !== 'ABSENT' && k !== 'LATE'/.test(modeBody), '快标档位未做白名单校验');
  p(!!modeBody && /this\.setData\(\{ quickMode: k \}\)/.test(modeBody), '快标切换未写 quickMode');

  const tapBody = methodBody(js, 'onMemberTap');
  p(!!tapBody && /this\._quickMark\(id, mode\)/.test(tapBody), '点卡片未接快标分支');
  p(!!tapBody && /mode !== 'off' && !l/.test(tapBody), '快标缺「未请假卡片」门控');
  p(!!tapBody && /actLeaveText/.test(tapBody), '请假卡片详情提示被误删');

  const quickBody = methodBody(js, '_quickMark');
  p(!!quickBody && /cur === status \? 'NORMAL' : status/.test(quickBody), '快标非「一键切换」语义');
  p(!!quickBody && /wx\.vibrateShort/.test(quickBody), '快标缺轻震动');
  p(!!quickBody && /_explicitIds/.test(quickBody) === false, '快标不得写 _explicitIds（守请假权威）');
  p(!!quickBody && /this\._decorate\(\)/.test(quickBody), '快标未刷新展示计数');

  ['_doDateChange', '_doGroupFilter', '_doSessionTap'].forEach((fn) => {
    const b = methodBody(js, fn);
    p(!!b && /quickMode: 'off'/.test(b), fn + ' 未复位快标态');
  });

  /* ---- 方法体回放 ---- */
  if (modeBody) {
    let patched = null;
    const c = { data: {}, setData(o) { patched = o; } };
    new Function('e', modeBody).call(c, { currentTarget: { dataset: { k: 'ABSENT' } } });
    p(!!patched && patched.quickMode === 'ABSENT', '回放：onQuickMode 未写合法档位');
    patched = null;
    new Function('e', modeBody).call(c, { currentTarget: { dataset: { k: 'HACK' } } });
    p(patched === null, '回放：onQuickMode 接受了非法档位');
  }
  if (quickBody) {
    let patched = null;
    let decorate = 0;
    let vibrate = 0;
    const c = {
      data: { attMap: { 1: { status: 'NORMAL', lateMinutes: 0 } } },
      _explicitIds: {},
      setData(o, cb) { patched = o; if (typeof cb === 'function') cb(); },
      _decorate() { decorate++; }
    };
    const wxStub = { vibrateShort() { vibrate++; } };
    new Function('wx', 'id', 'status', quickBody).call(c, wxStub, 1, 'ABSENT');
    p(!!patched && patched.attMap[1].status === 'ABSENT', '回放：未请假卡片未标成旷课');
    p(decorate === 1 && vibrate === 1, '回放：快标未刷新 / 未震动');
    c.data = { attMap: patched.attMap };
    new Function('wx', 'id', 'status', quickBody).call(c, wxStub, 1, 'ABSENT');
    p(!!patched && patched.attMap[1].status === 'NORMAL', '回放：再点同档位未切回正常');
  }
  if (tapBody) {
    let quickCalled = 0;
    let sheetPatched = null;
    const mkCtx = (l) => ({
      data: { canEdit: true, sessions: [{ id: 9 }], sessionIndex: 0, members: [{ id: 1, name: '张三' }], attMap: {}, leaveMap: l ? { 1: { text: '病假' } } : {}, quickMode: 'ABSENT' },
      setData(o) { sheetPatched = o; },
      _quickMark() { quickCalled++; }
    });
    const utilMock = { toast() {} };
    const evt = { currentTarget: { dataset: { id: 1 } } };
    let c = mkCtx(false);
    new Function('e', 'util', tapBody).call(c, evt, utilMock);
    p(quickCalled === 1 && sheetPatched === null, '回放：快标未请假卡片仍弹了详情');
    c = mkCtx(true); sheetPatched = null;
    new Function('e', 'util', tapBody).call(c, evt, utilMock);
    p(quickCalled === 1 && !!sheetPatched && sheetPatched.sheetShow === true && /病假/.test(sheetPatched.actLeaveText),
      '回放：请假卡片未强制走详情弹层');
  }
  return out;
}

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const base = audit(RAW);
if (base.length) base.forEach(bad);
else ok('全部基础判据通过');

function mutate(label, key, from, to) {
  if (RAW[key].indexOf(from) < 0) { bad(label + '：变异锚点未命中'); return; }
  const S = Object.assign({}, RAW);
  S[key] = RAW[key].replace(from, to);
  const res = audit(S);
  if (res.length) ok(label + '：变异后翻红 ' + res.length + ' 项');
  else bad(label + '：变异后仍全绿（门禁失效）');
}
mutate('变异1 快标恒关', 'js', "quickMode: 'off',\n    quickModeItems:", "quickMode: 'ABSENT',\n    quickModeItems:");
mutate('变异2 档位无白名单', 'js', "if (k !== 'off' && k !== 'ABSENT' && k !== 'LATE') return;", '');
mutate('变异3 快标不切换（恒设状态）', 'js', "cur === status ? 'NORMAL' : status", 'status');
mutate('变异4 请假卡片也被快标', 'js', "if (mode !== 'off' && !l) { this._quickMark(id, mode); return; }", "if (mode !== 'off') { this._quickMark(id, mode); return; }");
mutate('变异5 快标写显式覆盖集合', 'js', "    map[id] = { status: cur === status ? 'NORMAL' : status, lateMinutes: 0 };", "    map[id] = { status: cur === status ? 'NORMAL' : status, lateMinutes: 0 };\n    this._explicitIds[id] = 1;");
mutate('变异6 切日不复位', 'js', "statusFilter: '', onlyDirty: false, quickMode: 'off', quickLateMinutes: 0, sheetShow: false }, () => {\n      this._loadLeave();", "statusFilter: '', sheetShow: false }, () => {\n      this._loadLeave();");
mutate('变异7 清空非 catchtap', 'wxml', 'catchtap="onQuickMode"', 'bindtap="onQuickMode"');

console.log(failed === 0 ? '✅ check-attendance-quick-mark 全部通过' : '❌ check-attendance-quick-mark 失败 ' + failed + ' 项');
process.exit(failed === 0 ? 0 : 1);
