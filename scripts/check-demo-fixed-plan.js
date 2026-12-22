#!/usr/bin/env node
/**
 * 门禁：演示班固定名单确定性 + 零云函数接口 + 三页演示短路接线（2026-12-22）
 * 静态锁 + 内存变异自证（断言只增不减，M2）；adapted from M1/M4/M5。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const S = {
  fix: read('miniprogram/utils/demo-fixed-plan.js'),
  clean: read('miniprogram/utils/ai-text-clean.js'),
  duty: read('miniprogram/pages/duty/index.js'),
  tt: read('miniprogram/pages/timetable/index.js')
};
const loadFrom = (src) => {
  const m = { exports: {} };
  new Function('module', 'exports', src)(m, m.exports);
  return m.exports;
};
const method = (src, name) => {
  const i = src.indexOf(name + '() {');
  return i < 0 ? '' : src.slice(i, src.indexOf('\n  },', i));
};
const ordered = (src, name, apiCall) => {
  const b = method(src, name);
  return b.indexOf('util.isDemo()') >= 0 && b.indexOf(apiCall) > b.indexOf('util.isDemo()');
};
// 断言 a 在 b 之前（用于「演示短路早于 !text 校验」这类顺序口径）
const before = (src, name, a, b) => {
  const body = method(src, name);
  return body.indexOf(a) >= 0 && body.indexOf(b) >= 0 && body.indexOf(a) < body.indexOf(b);
};

function audit(X) {
  const bad = [];
  const need = (c, k) => { if (!c) bad.push(k); };
  let F, C;
  try { F = loadFrom(X.fix); C = loadFrom(X.clean); } catch (e) { return ['loadFailed']; }
  need(JSON.stringify(F.dutyPlan()) === JSON.stringify(F.dutyPlan()), 'dutyDeterminism');
  need(JSON.stringify(F.speechPlan()) === JSON.stringify(F.speechPlan()), 'speechDeterminism');
  need(JSON.stringify(F.shiftPlan()) === JSON.stringify(F.shiftPlan()), 'shiftDeterminism');
  need(F.dutyPlan().plan.length > 0 && F.dutyPlan().cleaningPlan.length > 0, 'dutyPreviewNonEmpty');
  need(F.speechPlan().rows.length > 0, 'speechPreviewNonEmpty');
  need(/赵子涵/.test(X.fix) && /钱雨桐/.test(X.fix), 'demoNames');
  need(!/api\.|wx\.cloud|callFunction|scheduleAiPlan|speechAiParse|aiShiftPlan|deepseek|fetch\(/.test(X.fix), 'noApi');
  const probe = F.dutyPlan(); probe.plan[0].names.push('污染'); probe.plan[0].memberSeqs.push(99);
  need(F.dutyPlan().plan[0].names.indexOf('污染') < 0, 'copyIsolation');
  need(F.dutyPlan().plan[0].memberSeqs.indexOf(99) < 0, 'memberSeqsIsolation');
  const cleanProbe = F.dutyPlan(); cleanProbe.cleaningPlan[0].memberSeqs.push(98);
  need(F.dutyPlan().cleaningPlan[0].memberSeqs.indexOf(98) < 0, 'cleaningSeqsIsolation');
  const shiftProbe = F.shiftPlan(); shiftProbe.operations[0].sessionIds.push('x');
  need(F.shiftPlan().operations[0].sessionIds.indexOf('x') < 0, 'sessionIdsIsolation');
  const speech = F.speechPlan(), spReview = F.shiftPlan();
  need(!Object.prototype.hasOwnProperty.call(speech.rows[0], 'names'), 'speechNoDirtyNames');
  need(!Object.prototype.hasOwnProperty.call(spReview.preview[0], 'names'), 'shiftNoDirtyNames');
  need(C.clean('AI 排班') === '智能排班', 'cleanDuty');
  need(C.clean('ai 密钥') === '服务密钥', 'cleanCaseInsensitive');
  need(C.clean('你还没有配置自己的 AI 密钥') === '你还没有配置自己的服务密钥', 'cleanAbsorbSpace');
  need(C.clean('被 AI 安排') === '被智能安排', 'cleanAbsorbSpaceGeneric');
  need(C.clean('AI 设置') === '智能排班设置', 'cleanSetting');
  need(C.clean('AI 密钥') === '服务密钥', 'cleanKey');
  need(C.clean('AI_PROXY_TOKEN') === 'AI_PROXY_TOKEN', 'keepIdentifier');
  need(C.clean('普通文案') === '普通文案', 'plainTextUntouched');
  need(ordered(X.duty, '_checkAi', 'api.scheduleAiCheck'), 'dutyCheckShortCircuit');
  need(ordered(X.duty, 'onAiDiag', 'api.scheduleAiCheck'), 'dutyDiagShortCircuit');
  need(ordered(X.duty, 'onAiRun', 'api.scheduleAiPlan'), 'dutyRunShortCircuit');
  need(ordered(X.duty, 'onSpAiParse', 'api.speechAiParse'), 'speechParseShortCircuit');
  need(ordered(X.tt, 'onAiPlan', 'api.aiShiftPlan'), 'ttPlanShortCircuit');
  need(before(X.tt, 'onAiPlan', 'util.isDemo()', 'if (!text)'), 'ttPlanDemoBeforeText');
  need(/DEMO_AI_PROMPT/.test(X.tt), 'ttDemoPromptConstant');
  need(ordered(X.tt, '_loadAiPrompt', 'api.aiShiftPrompt'), 'ttPromptDemoShortCircuit');
  need(ordered(X.tt, 'onAiPromptReset', 'api.aiShiftPrompt'), 'ttPromptResetDemoShortCircuit');
  need(ordered(X.tt, 'onAiCheck', 'api.scheduleAiCheck'), 'ttCheckShortCircuit');
  need(method(X.duty, 'onAiApply').indexOf('util.readonlyHint()') >= 0, 'dutyApplyReadonly');
  need(method(X.duty, 'onGenerate').indexOf('util.readonlyHint()') >= 0, 'dutyGenerateReadonly');
  need(/if \(util\.isDemo\(\)\) \{ util\.toast\(util\.readonlyHint\(\)\); return; \}/.test(method(X.duty, 'onSpGenerate')), 'dutySpGenerateReadonly');
  need(/if \(util\.isDemo\(\)\) \{ util\.toast\(util\.readonlyHint\(\)\); return; \}/.test(method(X.duty, 'onSpAiApply')), 'dutySpAiApplyReadonly');
  need(method(X.tt, 'onAiApply').indexOf('util.readonlyHint()') >= 0, 'ttApplyReadonly');
  need(/demoFixed\.dutyPlan\(\)/.test(X.duty) && /demoFixed\.speechPlan\(\)/.test(X.duty), 'dutyConsumesFixture');
  need(/demoFixed\.shiftPlan\(\)/.test(X.tt), 'ttConsumesFixture');
  return bad;
}

let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } }

console.log('===== ① 固定名单确定性与零云函数接口 =====');
const base = audit(S);
ok(base.length === 0, '主线判据全过（' + (base.length ? base.join(',') : '23 项') + '）');

console.log('===== ② 内存变异自证（改坏必翻红）=====');
const MUTANTS = [
  { n: '固定名单改随机', f: (X) => { X.fix = X.fix.replace('const copy =', 'const copy = (x) => Object.assign({}, x, { names: [NAMES[Math.floor(Math.random() * 8)]] }); const oldCopy ='); }, e: 'dutyDeterminism' },
  { n: '固定模块接回云接口', f: (X) => { X.fix = X.fix.replace('const NOTE =', "const apiCall = 'api.scheduleAiPlan';\nconst NOTE ="); }, e: 'noApi' },
  { n: '删 AI 设置映射', f: (X) => { X.clean = X.clean.replace(/\.replace\(\/AI\\s\*设置\/gi, '智能排班设置'\)\n\s*/, ''); }, e: 'cleanSetting' },
  { n: '删值日自检演示短路', f: (X) => { X.duty = X.duty.replace("if (util.isDemo()) { this.setData({ aiHasKey: true }); return; }", ''); }, e: 'dutyCheckShortCircuit' },
  { n: '删值日排班演示短路', f: (X) => { X.duty = X.duty.replace(/if \(util\.isDemo\(\)\) \{\n      const fixed = demoFixed\.dutyPlan\(\);[\s\S]*?\n      return;\n    \}/, ''); }, e: 'dutyRunShortCircuit' },
  { n: '删演讲解析演示短路', f: (X) => { X.duty = X.duty.replace(/if \(util\.isDemo\(\)\) \{\n      const fixed = demoFixed\.speechPlan\(\);[\s\S]*?\n      return;\n    \}/, ''); }, e: 'speechParseShortCircuit' },
  { n: '删课表调课演示短路', f: (X) => { X.tt = X.tt.replace(/if \(util\.isDemo\(\)\) \{\n      const fixed = demoFixed\.shiftPlan\(\);[\s\S]*?\n      return;\n    \}/, ''); }, e: 'ttPlanShortCircuit' },
  { n: '删值日只读拦截', f: (X) => { X.duty = X.duty.replace(/if \(util\.isDemo\(\)\) \{ util\.toast\(util\.readonlyHint\(\)\); return; \}/g, ''); }, e: 'dutyApplyReadonly' },
  { n: '删课表只读拦截', f: (X) => { X.tt = X.tt.replace("if (util.isDemo()) { util.toast(util.readonlyHint()); return; }", ''); }, e: 'ttApplyReadonly' },
  { n: '仅克隆 names 撤除 memberSeqs 隔离', f: (X) => { X.fix = X.fix.replace("o[k] = Array.isArray(v) ? v.slice() : v;", "o[k] = Array.isArray(v) && k === 'names' ? v.slice() : v;"); }, e: 'memberSeqsIsolation' },
  { n: '写死 names 脏键', f: (X) => { X.fix = X.fix.replace("  const o = {};", "  const o = { names: undefined };"); }, e: 'speechNoDirtyNames' },
  { n: '清洗正则去大小写不敏感', f: (X) => { X.clean = X.clean.replace(/\/gi/g, '/g'); }, e: 'cleanCaseInsensitive' },
  { n: '删除多余空格吸收规则', f: (X) => { X.clean = X.clean.split('\n').filter((l) => l.indexOf("'$1'") < 0).join('\n'); }, e: 'cleanAbsorbSpace' },
  { n: '课表演示短路挪到空输入校验之后', f: (X) => {
      const demo = "    if (util.isDemo()) {\n      const fixed = demoFixed.shiftPlan();\n      this.setData({ aiBusy: false, aiPreview: fixed.preview, aiOps: fixed.operations, aiWarnings: fixed.warnings, aiNotes: fixed.notes, aiError: '' });\n      return;\n    }\n";
      const gate = "    if (!text) { util.toast('请先说说要怎么调课'); return; }\n";
      X.tt = X.tt.replace(demo, '').replace(gate, gate + demo);
    }, e: 'ttPlanDemoBeforeText' },
  { n: '删切tab提示词演示短路', f: (X) => { X.tt = X.tt.replace("    if (util.isDemo()) { this.setData({ aiPrompt: DEMO_AI_PROMPT }); return; }\n", ''); }, e: 'ttPromptDemoShortCircuit' },
  { n: '删提示词重置演示短路', f: (X) => {
      const s = "    if (util.isDemo()) { this.setData({ aiPrompt: DEMO_AI_PROMPT }); return; }\n";
      const i = X.tt.lastIndexOf(s);
      X.tt = X.tt.slice(0, i) + X.tt.slice(i + s.length);
    }, e: 'ttPromptResetDemoShortCircuit' },
  { n: '删演讲生成只读守卫', f: (X) => { X.duty = X.duty.replace("  onSpGenerate() {\n    if (util.isDemo()) { util.toast(util.readonlyHint()); return; }\n", "  onSpGenerate() {\n"); }, e: 'dutySpGenerateReadonly' },
  { n: '删演讲方案应用只读守卫', f: (X) => { X.duty = X.duty.replace("  onSpAiApply() {\n    if (util.isDemo()) { util.toast(util.readonlyHint()); return; }\n", "  onSpAiApply() {\n"); }, e: 'dutySpAiApplyReadonly' }
];
let caught = 0;
MUTANTS.forEach((mu) => {
  const V = Object.assign({}, S);
  mu.f(V);
  const b = audit(V);
  if (b.indexOf(mu.e) >= 0) { caught++; console.log('  ✓ 变异「' + mu.n + '」被抓到'); }
  else console.log('  ✗ 变异「' + mu.n + '」没被抓到（假绿）');
});
ok(caught === MUTANTS.length, '变异自证 ' + caught + '/' + MUTANTS.length + ' 全部抓到');

console.log('\n通过=' + pass + ' 失败=' + fail);
process.exit(fail ? 1 : 0);
