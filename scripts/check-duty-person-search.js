#!/usr/bin/env node
/**
 * 门禁：值日 / 课前演讲按人快查（2026-12-17 · card#918 方案2）
 * 静态接线 + 纯函数回放（姓名/学号过滤、不污染源、清空还原）+ 方法体回放 + 内存变异自证（M2/M5）。
 * 用法：node scripts/check-duty-person-search.js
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
  fn: 'miniprogram/utils/duty-filter.js',
  js: 'miniprogram/pages/duty/index.js',
  wxml: 'miniprogram/pages/duty/index.wxml'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function methodBody(src, name) {
  const m = new RegExp(name + '\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n  \\}').exec(src);
  return m ? m[1] : '';
}
function loadDutyFilter(code) {
  const sandbox = { module: { exports: {} } };
  const ms = { displayMembers(list, kw) {
    const k = String(kw || '').trim().toLowerCase();
    if (!k) return list;
    return (list || []).filter(m => String(m.name || '').toLowerCase().indexOf(k) >= 0 ||
      String(m.seqText || '').indexOf(k) >= 0);
  } };
  sandbox.require = (p) => (p === './member-search' ? ms : {});
  vm.runInNewContext(code, sandbox, { filename: 'duty-filter.js' });
  return sandbox.module.exports;
}

function audit(S) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js);
  const wxml = stripWxml(S.wxml);

  /* ---- 静态接线 ---- */
  p(/const dutyFilter = require\('\.\.\/\.\.\/utils\/duty-filter'\)/.test(js), '值日页未接入 duty-filter 单一真源');
  p(/const ms = require\('\.\/member-search'\)/.test(stripJs(S.fn)), 'duty-filter 未复用 member-search 口径（M1）');
  p(!/wx\.|setStorage|getStorage/.test(stripJs(S.fn)), 'duty-filter 不得碰 wx / storage');
  p(/class="dt-person-search"/.test(wxml) && /bindinput="onDutyPersonSearch"/.test(wxml), '按人快查搜索栏未渲染');
  p(/catchtap="onDutyPersonClear"/.test(wxml), '一键清空缺 catchtap');
  p(!/dt-person-search[\s\S]{0,120}st-item/.test(wxml), '搜索栏不得挂 st-item（守 st-1~st-5 档位）');
  const searchBody = methodBody(js, 'onDutyPersonSearch');
  p(!!searchBody && /onlyMine: false/.test(searchBody), '输入搜索未关「只看我的」（互斥失效）');
  p(!!searchBody && /dutyFilter\.filter(Duty|Speech)Days/.test(searchBody), '搜索未走 duty-filter 纯函数派生');
  const clearBody = methodBody(js, 'onDutyPersonClear');
  p(!!clearBody && /_activeDaysBase|_speechActiveBase/.test(clearBody), '清空未从基线整份还原');
  ['onViewMode', '_applyWeek', 'onDutyClass'].forEach((fn) => {
    const b = methodBody(js, fn);
    p(!!b && /_resetPersonSearch\(\)/.test(b), fn + ' 未复位按人快查');
  });
  p(/this\._activeDaysBase = activeDays/.test(js), '_paint 未存值日还原基线');
  p(/this\._speechActiveBase = split\.speechActiveDays/.test(js), 'loadSpeech 未存演讲还原基线');

  /* ---- 纯函数回放 ---- */
  let fn = null;
  try { fn = loadDutyFilter(S.fn); } catch (e) { out.push('duty-filter 加载失败：' + e.message); }
  if (fn) {
    const days = [{
      date: '2026-12-17',
      duties: [
        { id: 1, name: '张三', seqText: '07' },
        { id: 2, name: '李四', seqText: '12' }
      ],
      mergedDuties: [
        { id: 'g1', members: [{ id: 1, name: '张三', seqText: '07' }] },
        { id: 'g2', members: [{ id: 2, name: '李四', seqText: '12' }] }
      ]
    }];
    const before = JSON.stringify(days);
    const byName = fn.filterDutyDays(days, '张三');
    p(byName.length === 1 && byName[0].mergedDuties.length === 1 && byName[0].mergedDuties[0].members[0].name === '张三',
      '值日按姓名过滤错误');
    const byNo = fn.filterDutyDays(days, '12');
    p(byNo.length === 1 && byNo[0].mergedDuties[0].members[0].name === '李四', '值日按学号尾号过滤错误');
    p(fn.filterDutyDays(days, '') === days, '空关键词未原样返回（无谓重建）');
    p(JSON.stringify(days) === before, '过滤污染了源数组 days');
    const spDays = [{
      date: '2026-12-17',
      amGroups: [{ scope: 'A', label: 'A组', people: [{ id: 1, name: '王五', seqText: '03' }, { id: 2, name: '赵六', seqText: '09' }] }],
      pmGroups: [{ scope: 'ALL', label: '全体', people: [{ id: 3, name: '孙七', seqText: '15' }] }]
    }];
    const spBefore = JSON.stringify(spDays);
    const sp = fn.filterSpeechDays(spDays, '赵六');
    p(sp.length === 1 && sp[0].amGroups.length === 1 && sp[0].amGroups[0].people.length === 1 &&
      sp[0].amGroups[0].people[0].name === '赵六' && !sp[0].pmGroups.length, '演讲按人过滤错误');
    p(JSON.stringify(spDays) === spBefore, '过滤污染了源数组 speechDays');
    p(fn.filterSpeechDays(spDays, '') === spDays, '演讲空关键词未原样返回');
  }

  /* ---- 方法体回放 ---- */
  if (searchBody) {
    let patched = null;
    const c = {
      data: { viewMode: 'duty', dutyKw: '', speechKw: '', onlyMine: true },
      setData(o) { patched = o; }
    };
    const f = loadDutyFilter(RAW.fn).filterDutyDays;
    new Function('e', 'dutyFilter', searchBody).call(c,
      { detail: { value: '张三' } }, { filterDutyDays: f, filterSpeechDays() { return []; } });
    p(!!patched && patched.dutyKw === '张三' && patched.onlyMine === false,
      '回放：输入搜索未写 dutyKw / 未关 onlyMine');
  }
  if (clearBody) {
    let patched = null;
    const base = [{ date: 'x', mergedDuties: [{ id: 'g1', members: [{ name: '张三' }] }] }];
    const c = {
      data: { dutyKw: '张三', viewMode: 'duty', activeDays: [], speechActiveDays: [] },
      _activeDaysBase: base,
      setData(pt) { patched = pt; }
    };
    new Function(clearBody).call(c);
    p(!!patched && patched.dutyKw === '' && patched.activeDays === base, '清空回放未整份还原渲染数组');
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
mutate('变异1 值日过滤失效', 'fn', "      members: ms.displayMembers(g.members || [], kw)", "      members: g.members || []");
mutate('变异2 演讲过滤失效', 'fn', "    people: ms.displayMembers(g.people || [], kw)", "    people: g.people || []");
mutate('变异3 搜索不关只看我的', 'js',
  '        onlyMine: false,\n        activeDays: dutyFilter.filterDutyDays(base, kw)',
  '        onlyMine: true,\n        activeDays: dutyFilter.filterDutyDays(base, kw)');
mutate('变异4 清空非 catchtap', 'wxml', 'class="dt-person-clear" catchtap="onDutyPersonClear"', 'class="dt-person-clear" bindtap="onDutyPersonClear"');
mutate('变异5 搜索栏挂 st-item', 'wxml', '<view class="dt-person-search">', '<view class="dt-person-search st-item st-1">');
mutate('变异6 切视图不复位', 'js', '    this._resetPersonSearch();\n    this.setData({ viewMode: mode', '    this.setData({ viewMode: mode');
mutate('变异7 还原基线缺失', 'js', '    this._activeDaysBase = activeDays;', '    this._activeDaysBase = [];');

console.log(failed === 0 ? '✅ check-duty-person-search 全部通过' : '❌ check-duty-person-search 失败 ' + failed + ' 项');
process.exit(failed === 0 ? 0 : 1);
