#!/usr/bin/env node
/**
 * 门禁：首页值日同伴名字一键直达成员详情（2026-12-18 方案③）
 * ============================================================
 * 静态锁住：catchtap 阻冒泡 + canCourseInfo 权限闸 + 复用 pinDetail/member-detail（零新组件/零新埋点键）
 *   + 现成只读 memberList 解析 id + 跨班 classId 口径 + 代次守卫 + 失败可见 toast。
 * 行为回放：真跑 onHeroPeerTap 方法体（本班 / 跨班 / 无权 / 未找到 / 切班旧回包 / 请求失败）。
 * 变异自证：改坏任一关键锚点必须翻红（M2/M3/M5）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const P = {
  js: 'miniprogram/pages/home/index.js',
  wxml: 'miniprogram/pages/home/index.wxml',
  json: 'miniprogram/pages/home/index.json'
};
const load = () => { const o = {}; Object.keys(P).forEach(k => { o[k] = read(P[k]); }); return o; };
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
function fnBody(src, name) {
  const i = src.indexOf(name + '(e) {');
  if (i < 0) return null;
  const start = src.indexOf('{', i);
  let depth = 0;
  for (let j = start; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(start + 1, j); }
  }
  return null;
}
function deferred() {
  let resolve, reject;
  const p = new Promise((a, b) => { resolve = a; reject = b; });
  return { p, resolve, reject };
}
const tick = () => new Promise(r => setTimeout(r, 0));

function staticFails(S) {
  const out = [];
  const need = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js);
  const wxml = S.wxml;
  need((wxml.match(/catchtap="onHeroPeerTap"/g) || []).length >= 2, '两位同伴名字都应 catchtap 阻冒泡（不误触 onHero）');
  need(wxml.indexOf('data-name="{{heroDuty.peers[0].name}}"') >= 0
    && wxml.indexOf('data-name="{{heroDuty.peers[1].name}}"') >= 0, '同伴名字未带 data-name');
  need(wxml.indexOf('wx:if="{{canCourseInfo}}"') >= 0 && wxml.indexOf('heroDuty.peers') >= 0
    && wxml.indexOf('class="hero-more"') >= 0, '权限闸 / 同伴来源 / 查看详情既有锚点被破坏');
  need(js.indexOf('onHeroPeerTap(e) {') >= 0 && js.indexOf('if (!this.data.canCourseInfo) return;') >= 0,
    '同伴点击 handler 或权限闸缺失');
  need(js.indexOf("api.memberList({ public: 'manage', classId: cid }") >= 0, '未用现成只读名单解析成员 id');
  need(js.indexOf('this._heroPeerGen') >= 0, '缺切班代次守卫');
  need(js.indexOf('pinDetailShow: true') >= 0 && js.indexOf('pinDetailClassId:') >= 0
    && js.indexOf('pinDetailMemberId: memberId') >= 0, '未复用已挂载的 member-detail 状态');
  need(js.indexOf("util.toast('未找到该成员')") >= 0 && js.indexOf("util.toast('成员信息加载失败，请重试')") >= 0,
    '未找到 / 请求失败缺少可见提示（M3）');
  need(S.json.indexOf('"member-detail"') >= 0, '首页未注册 member-detail 组件');
  const body = fnBody(js, 'onHeroPeerTap') || '';
  need(!/\btrack\./.test(body), '新增埋点键（本方案明确零新埋点键）');
  return out;
}

function harness(body, opt) {
  const calls = [], toasts = [], sets = [], pending = [];
  const api = { memberList: (p) => { calls.push(p); const d = deferred(); pending.push(d); return d.p; } };
  const util = { toast: (t) => toasts.push(t) };
  const getApp = () => ({ globalData: { profile: { classId: opt.myClassId || 0 } } });
  const ctx = {
    data: { canCourseInfo: opt.can !== false },
    viewClassId: () => opt.cid || 0,
    setData: (p) => sets.push(p)
  };
  const invoke = (name) => new Function('api', 'util', 'getApp', 'e', body).call(
    ctx, api, util, getApp, { currentTarget: { dataset: { name } } });
  return { calls, toasts, sets, pending, invoke };
}

async function behaviorFails(S) {
  const out = [];
  const need = (c, m) => { if (!c) out.push(m); };
  const body = fnBody(stripJs(S.js), 'onHeroPeerTap');
  if (!body) return ['抽不到 onHeroPeerTap 方法体'];

  const a = harness(body, { name: '张三', cid: 0, myClassId: 2 });
  a.invoke('张三');
  need(a.calls.length === 1 && a.calls[0].public === 'manage' && a.calls[0].classId === 0, '未按本班 manage 口径解析名单');
  a.pending[0].resolve([{ id: 7, name: '张三' }]); await a.pending[0].p; await tick();
  need(a.sets.length === 1 && a.sets[0].pinDetailMemberId === 7 && a.sets[0].pinDetailClassId === 0
    && a.sets[0].pinDetailName === '张三' && a.sets[0].pinDetailShow === true, '本班同伴未正确打开成员详情');

  const b = harness(body, { name: '李四', cid: 3, myClassId: 2 });
  b.invoke('李四');
  b.pending[0].resolve([{ id: 8, name: '李四' }]); await b.pending[0].p; await tick();
  need(b.sets.length === 1 && b.sets[0].pinDetailClassId === 3, '跨班同伴未带真实 classId（详情会串班）');

  const c = harness(body, { name: '张三', can: false });
  c.invoke('张三');
  need(c.calls.length === 0 && c.sets.length === 0, '无权限身份仍能解析/打开成员详情（越权）');

  const d = harness(body, { name: '王五' });
  d.invoke('王五');
  d.pending[0].resolve([{ id: 9, name: '张三' }]); await d.pending[0].p; await tick();
  need(d.sets.length === 0 && d.toasts.indexOf('未找到该成员') >= 0, '同名未命中时未提示（静默）');

  const e = harness(body, { name: '张三' });
  e.invoke('张三'); e.invoke('李四');
  e.pending[1].resolve([{ id: 8, name: '李四' }]); await e.pending[1].p; await tick();
  e.pending[0].resolve([{ id: 7, name: '张三' }]); await e.pending[0].p; await tick();
  need(e.sets.length === 1 && e.sets[0].pinDetailMemberId === 8, '切班/换人旧回包未作废（串人）');

  const f = harness(body, { name: '张三' });
  f.invoke('张三');
  f.pending[0].reject(new Error('fail')); await tick();
  need(f.sets.length === 0 && f.toasts.indexOf('成员信息加载失败，请重试') >= 0, '请求失败未给可见提示');
  return out;
}

(async () => {
  const base = [...staticFails(load()), ...await behaviorFails(load())];
  base.forEach(m => console.log('FAIL  ' + m));
  console.log('基础判据：' + (base.length ? base.length + ' 项未通过' : '全部通过'));

  let caught = 0;
  async function variant(name, mutate) {
    const V = load();
    mutate(V);
    const n = (await Promise.all([Promise.resolve(staticFails(V)), behaviorFails(V)])).flat().length;
    const ok = n > base.length;
    if (ok) caught += 1;
    console.log((ok ? 'PASS  ' : 'FAIL  ') + '变异「' + name + '」' + (ok ? '被抓到' : '没被抓到（假绿）'));
  }
  await variant('同伴名字不再 catchtap', V => { V.wxml = V.wxml.replace('catchtap="onHeroPeerTap"', ''); });
  await variant('权限闸被删', V => { V.js = V.js.replace('if (!this.data.canCourseInfo) return;', ''); });
  await variant('不再用现成名单解析 id', V => { V.js = V.js.replace("api.memberList({ public: 'manage', classId: cid }", 'api.memberList({ public: "read" }'); });
  await variant('代次守卫被删', V => { V.js = V.js.replace('if (seq !== this._heroPeerGen) return;', ''); });
  await variant('跨班 classId 被写死 0', V => { V.js = V.js.replace('pinDetailClassId: (cid && cid !== myClassId) ? cid : 0,', 'pinDetailClassId: 0,'); });
  await variant('失败提示被吞', V => { V.js = V.js.replace("util.toast('成员信息加载失败，请重试')", ''); });
  await variant('姓名匹配反转', V => { V.js = V.js.replace("String((x && x.name) || '') === name", "String((x && x.name) || '') !== name"); });
  await variant('组件注册被删', V => { V.json = V.json.replace(/"member-detail"[^\n]*\n?/, ''); });

  console.log('变异自证：' + caught + '/8 抓到');
  if (base.length || caught !== 8) { console.log('[FAIL] 同伴直达门禁未通过'); process.exit(1); }
  console.log('[PASS] 同伴直达门禁 静态 + 行为回放 + 变异自证 全部通过');
})();
