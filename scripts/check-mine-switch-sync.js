#!/usr/bin/env node
/**
 * 门禁：「我的」页切换测试账号/体验版后身份徽章与值日统计完整同步（2026-12-28 · 每日巡检缺陷4）
 * ==============================================================================
 * 真跑 pages/mine/index.js 的 _afterSwitch 方法体（沙盒 this），锁住：
 *   ① 与 onShow / recheckAuth 同源下发 isCounselor / selfTag / selfTier
 *   ② setData 回调调用 this.load() 重拉值日统计，不留旧身份数据（M5）
 *   ③ canSchedule / canSpeech / realIsSuper / demo / _feeFlags() 口径不变
 * 末尾带 4 组内存变异自证（改坏必红，绝不写盘 —— M2 假绿防护）。
 * 用法：node scripts/check-mine-switch-sync.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const FILE = path.resolve(__dirname, '..', 'miniprogram/pages/mine/index.js');
const SRC = fs.readFileSync(FILE, 'utf8');

function methodBody(src, name) {
  const re = new RegExp('\\b' + name + '\\([^)]*\\)\\s*\\{');
  const m = re.exec(src);
  if (!m) return null;
  const i = src.indexOf('{', m.index);
  let d = 0;
  for (let k = i; k < src.length; k += 1) {
    if (src[k] === '{') d += 1;
    else if (src[k] === '}') { d -= 1; if (!d) return src.slice(i + 1, k); }
  }
  return null;
}

async function replay(src, profile, roleTag) {
  const body = methodBody(src, '_afterSwitch');
  if (!body) return { bad: ['_afterSwitch 方法体抽不到'], patches: [], loads: [], toasts: [] };
  const bad = [];
  const patches = [], loads = [], toasts = [];
  const app = {
    globalData: { profile, switched: true, demo: false, realIsSuper: false },
    isAdmin: () => false,
    isSuper: () => false,
    canSchedule: () => true,
    canSpeech: () => false,
    refreshAuth: () => Promise.resolve()
  };
  const self = {
    setData: function (p, cb) { patches.push(p); if (typeof cb === 'function') cb(); },
    load: function () { loads.push(true); },
    _avatarChar: (p) => (p && p.avatarChar) || '',
    _selfRoleTag: () => roleTag,
    _feeFlags: () => ({ feeEditable: false })
  };
  const fn = new Function('getApp', 'util', 'impersonate', 'return function(tip){' + body + '\n};')(
    () => app,
    { toast: (t) => toasts.push(t) },
    { bannerText: () => '' }
  );
  await fn.call(self, '已切换');
  const p = patches[0] || {};
  if (patches.length !== 1) bad.push('切换后应只发一次 setData');
  if (p.isCounselor !== (profile.groupTag === 'X')) bad.push('isCounselor 未按新 profile.groupTag 刷新');
  if (p.selfTag !== roleTag.text || p.selfTier !== roleTag.tier) bad.push('selfTag/selfTier 未按新身份刷新');
  if (loads.length !== 1) bad.push('setData 回调未调用 this.load() 重拉值日统计');
  if (p.canSchedule !== true || p.canSpeech !== false || p.realIsSuper !== false || p.demo !== false) {
    bad.push('canSchedule/canSpeech/realIsSuper/demo 口径被改动');
  }
  if (p.feeEditable !== false) bad.push('_feeFlags() 口径被改动');
  if (toasts.length !== 1 || toasts[0] !== '已切换') bad.push('切换提示 toast 丢失');
  return { bad, patches, loads, toasts };
}

async function fails(src) {
  const out = [];
  const a = await replay(src, { id: 9, groupTag: 'X', position: '辅导员' }, { text: '辅导员', tier: 'X' });
  const b = await replay(src, { id: 21, groupTag: 'A', position: '生活委员' }, { text: '班委', tier: 'A' });
  out.push.apply(out, a.bad.map((m) => '切辅导员：' + m));
  out.push.apply(out, b.bad.map((m) => '切普通成员：' + m));
  return out;
}

(async () => {
  let pass = 0, fail = 0;
  const base = await fails(SRC);
  base.forEach((m) => console.log('FAIL  ' + m));
  if (base.length === 0) { pass++; console.log('  [OK] 实态：_afterSwitch 身份徽章与值日统计完整同步（辅导员 / 普通成员双态回放）'); }
  else { fail++; console.log('  [NG] 实态：_afterSwitch 同步'); }

  const MUTANTS = [
    ['变异1：去掉 isCounselor 刷新', "        isCounselor: !!(p && p.groupTag === 'X'),\n", ''],
    ['变异2：去掉 selfTag 刷新', '        selfTag: rt.text,\n', ''],
    ['变异3：去掉 selfTier 刷新', '        selfTier: rt.tier\n', ''],
    ['变异4：setData 回调去掉 this.load()', '}, this._feeFlags()), () => this.load());', '}, this._feeFlags()));']
  ];
  for (const [name, from, to] of MUTANTS) {
    if (SRC.indexOf(from) < 0) { fail++; console.log('  [NG] ' + name + ' => 变异锚点缺失'); continue; }
    const bad = await fails(SRC.split(from).join(to));
    if (bad.length > 0) { pass++; console.log('  [OK] ' + name + '（抓到：' + bad[0] + '）'); }
    else { fail++; console.log('  [NG] ' + name + ' => 未捕获变异（假绿）'); }
  }
  console.log('门禁结果 通过=' + pass + ' 失败=' + fail);
  if (fail > 0) process.exitCode = 1;
})();
