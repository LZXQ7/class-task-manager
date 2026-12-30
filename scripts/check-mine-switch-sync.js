#!/usr/bin/env node
/**
 * 门禁：「我的」页切换测试账号/体验版后身份徽章与值日统计完整同步（2026-12-28 · 每日巡检缺陷4）
 * ==============================================================================
 * 真跑 pages/mine/index.js 的 _afterSwitch 方法体（沙盒 this），锁住：
 *   ① 与 onShow / recheckAuth 同源下发 isCounselor / selfTag / selfTier
 *   ② setData 回调调用 this.load() 重拉值日统计，不留旧身份数据（M5）
 *   ③ canSchedule / canSpeech / realIsSuper / demo / _feeFlags() 口径不变
 * 另真跑 onShow 中 authChecked=false 的 app.ready() 就绪补刷块（2026-12-29 每日巡检缺陷4）：
 *   ④ bindOpen/selfTag/selfTier 完整下发 + setData 回调 this.load()
 *   ⑤ canSchedule 真补 _loadAiSetting()、isSuper 真补 _loadTestAccounts()
 * 末尾带 9 组内存变异自证（改坏必红，绝不写盘 —— M2 假绿防护）。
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

/** 真跑 onShow 中 authChecked=false 的 app.ready() 就绪补刷块（同步捕获 then 回调，无微任务竞态） */
function replayReady(src, opts) {
  const onShow = methodBody(src, 'onShow');
  const marker = 'if (app && app.globalData && !app.globalData.authChecked)';
  if (!onShow || onShow.indexOf(marker) < 0) return { bad: ['缺冷启动 authChecked 就绪补刷块'] };
  const idx = onShow.indexOf(marker);
  const open = onShow.indexOf('{', idx);
  let close = -1, d = 0;
  for (let k = open; k < onShow.length; k += 1) {
    if (onShow[k] === '{') d += 1;
    else if (onShow[k] === '}') { d -= 1; if (!d) { close = k; break; } }
  }
  if (close < 0) return { bad: ['就绪补刷块括号失配'] };
  const block = onShow.slice(open + 1, close);
  const bad = [], patches = [], loads = [], pending = [], ai = [], accounts = [];
  let readyCb = null;
  const app = {
    globalData: { profile: opts.profile, switched: true, demo: false, realIsSuper: false,
      authChecked: false, config: { bindOpen: false } },
    isAdmin: () => false,
    isSuper: () => opts.isSuper,
    canSchedule: () => opts.canSchedule,
    canSpeech: () => false,
    ready: () => ({ then: (cb) => { readyCb = cb; } })
  };
  const self = {
    setData: function (p, cb) { patches.push(p); if (typeof cb === 'function') cb(); },
    load: () => loads.push(true),
    _avatarChar: () => '',
    _selfRoleTag: () => opts.roleTag,
    _feeFlags: () => ({ feeEditable: false }),
    _loadPending: () => pending.push(true),
    _loadAiSetting: () => ai.push(true),
    _loadTestAccounts: () => accounts.push(true)
  };
  const fn = new Function('app', 'impersonate', 'return (function(){' + block + '\n});')(
    app, { bannerText: () => '' }
  );
  fn.call(self);
  if (typeof readyCb === 'function') readyCb();
  const p = patches[0] || {};
  if (patches.length !== 1) bad.push('就绪后应只发一次 setData');
  if (p.bindOpen !== false) bad.push('bindOpen 未按 config 下发');
  if (p.selfTag !== opts.roleTag.text || p.selfTier !== opts.roleTag.tier) bad.push('selfTag/selfTier 未按就绪后身份下发');
  if (p.isCounselor !== (opts.profile.groupTag === 'X')) bad.push('isCounselor 未按就绪后 profile 下发');
  if (loads.length !== 1) bad.push('setData 回调未调用 this.load() 重拉值日统计');
  if (opts.canSchedule && (pending.length !== 1 || ai.length !== 1)) bad.push('canSchedule 真时漏 _loadPending/_loadAiSetting');
  if (!opts.canSchedule && (pending.length !== 0 || ai.length !== 0)) bad.push('canSchedule 假时误发排班请求');
  if (opts.isSuper ? accounts.length !== 1 : accounts.length !== 0) bad.push('isSuper 态 _loadTestAccounts 补刷不符');
  return { bad, patches };
}

/** 真跑 load() 方法体，核验统计缓存键按 profile.classId 分域（2026-12-30 每日巡检缺陷1） */
async function replayStatsKey(src, profile) {
  const body = methodBody(src, 'load');
  if (!body) return { bad: ['load 方法体抽不到'], keys: [] };
  const keys = [];
  const app = { globalData: { profile } };
  const wx = {
    getStorageSync: (k) => { keys.push(k); return null; },
    setStorageSync: (k) => keys.push(k)
  };
  const api = { dutyMyStats: () => Promise.resolve({ termCount: 1 }) };
  const self = { data: { isCounselor: false }, setData() {} };
  const fn = new Function('getApp', 'wx', 'api', 'return function(force){' + body + '\n};')(
    () => app, wx, api
  );
  fn.call(self, false);
  await Promise.resolve();
  return { bad: [], keys };
}

async function fails(src) {
  const out = [];
  const a = await replay(src, { id: 9, groupTag: 'X', position: '辅导员' }, { text: '辅导员', tier: 'X' });
  const b = await replay(src, { id: 21, groupTag: 'A', position: '生活委员' }, { text: '班委', tier: 'A' });
  out.push.apply(out, a.bad.map((m) => '切辅导员：' + m));
  out.push.apply(out, b.bad.map((m) => '切普通成员：' + m));
  const c = replayReady(src, { profile: { id: 9, groupTag: 'X' }, roleTag: { text: '辅导员', tier: 'X' }, isSuper: true, canSchedule: true });
  const d = replayReady(src, { profile: { id: 21, groupTag: 'A' }, roleTag: { text: '成员', tier: 'A' }, isSuper: false, canSchedule: false });
  out.push.apply(out, c.bad.map((m) => '冷启动超管/排班员：' + m));
  out.push.apply(out, d.bad.map((m) => '冷启动普通成员：' + m));
  const k1 = await replayStatsKey(src, { id: 42, classId: 42 });
  const k2 = await replayStatsKey(src, { id: 42, classId: 7 });
  const k3 = await replayStatsKey(src, { id: 42, class_id: 7 });
  if (k1.bad.length || k2.bad.length || k3.bad.length) out.push('load 统计缓存键方法体缺失');
  else {
    if (!k1.keys.length || k1.keys.some((k) => k !== 'mnStats:42:42')) {
      out.push('统计缓存键未按驼峰 classId 拼装（应 mnStats:42:42，实际 ' + k1.keys.join(',') + '）');
    }
    if (!k2.keys.length || k2.keys.some((k) => k !== 'mnStats:7:42')) {
      out.push('统计缓存键未按 classId 分域（应 mnStats:7:42）');
    }
    if (!k3.keys.length || k3.keys.some((k) => k !== 'mnStats:7:42')) {
      out.push('统计缓存键未兼容旧 class_id 兜底');
    }
  }
  return out;
}

(async () => {
  let pass = 0, fail = 0;
  const base = await fails(SRC);
  base.forEach((m) => console.log('FAIL  ' + m));
  if (base.length === 0) { pass++; console.log('  [OK] 实态：_afterSwitch 同步 + 冷启动 ready 补刷完整（辅导员/普通成员双态 × 两路径）'); }
  else { fail++; console.log('  [NG] 实态：身份同步'); }

  const MUTANTS = [
    ['变异1：去掉 isCounselor 刷新', "        isCounselor: !!(p && p.groupTag === 'X'),\n", ''],
    ['变异2：去掉 selfTag 刷新', '        selfTag: rt.text,\n', ''],
    ['变异3：去掉 selfTier 刷新', '        selfTier: rt.tier\n', ''],
    ['变异4：setData 回调去掉 this.load()', '}, this._feeFlags()), () => this.load());', '}, this._feeFlags()));'],
    ['变异5：ready 回调去掉 bindOpen', '          bindOpen: !!(app.globalData.config && app.globalData.config.bindOpen !== false),\n', ''],
    ['变异6：ready 回调去掉 selfTag/selfTier', '          selfTag: this._selfRoleTag().text,\n          selfTier: this._selfRoleTag().tier\n', ''],
    ['变异7：ready setData 回调去掉 this.load()', '          selfTier: this._selfRoleTag().tier\n        }, this._feeFlags()), () => this.load());', '          selfTier: this._selfRoleTag().tier\n        }, this._feeFlags()));'],
    ['变异8：ready 回调 cs 真漏 _loadAiSetting()', '          this._loadPending();\n          this._loadAiSetting();', '          this._loadPending();'],
    ['变异9：ready 回调 s 真漏 _loadTestAccounts()', '        if (s) this._loadTestAccounts();', ''],
    ['变异10：统计缓存键退回不存在的 class_id',
      "('mnStats:' + Number(p.classId || p.class_id || 0) + ':' + p.id)",
      "('mnStats:' + p.class_id + ':' + p.id)"]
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
