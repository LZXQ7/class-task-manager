#!/usr/bin/env node
/**
 * 门禁：随机排序均衡分组一键抽组长 + 点击两两跨组微调互换（2026-12-23 方案3）
 * ============================================================
 * 静态锁：random-tools 导出 pickGroupLeaders / swapGroupMembers、shuffleText 附「（组长）」；
 *   页面抽组长/互换开关/复位/与只看未完成互斥、catchtap 阻断冒泡、wxml/wxss 接线。
 * 行为回放：真跑纯函数（无偏抽 1 位组长、人数守恒互换、fail-closed、旧版文案一字不差）
 *   + 页面抽组长/开关/互换点选/互斥方法体回放。
 * 变异自证：改坏任一关键锚点必须翻红（M2）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const P = {
  rt: 'miniprogram/pkg-tools/utils/random-tools.js',
  js: 'miniprogram/pkg-tools/tool-shuffle/index.js',
  wxml: 'miniprogram/pkg-tools/tool-shuffle/index.wxml',
  wxss: 'miniprogram/pkg-tools/tool-shuffle/index.wxss'
};
const load = () => { const o = {}; Object.keys(P).forEach(k => { o[k] = read(P[k]); }); return o; };
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
function methodBody(src, name) {
  const m = new RegExp(name + '\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n  \\}').exec(src);
  return m ? m[1] : '';
}
function evalModule(src) {
  const box = { module: { exports: {} }, exports: {} };
  new Function('module', 'exports', src)(box.module, box.exports);
  return box.module.exports;
}

function fails(S) {
  const out = [];
  const need = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js);

  // 静态锁：真源
  need(S.rt.indexOf('function pickGroupLeaders(groups, rnd)') >= 0, '缺 pickGroupLeaders 单一真源');
  need(S.rt.indexOf('function swapGroupMembers(groups, a, b)') >= 0, '缺 swapGroupMembers 单一真源');
  need(/module\.exports[\s\S]{0,300}pickGroupLeaders/.test(S.rt)
    && /module\.exports[\s\S]{0,300}swapGroupMembers/.test(S.rt), '新纯函数未导出');
  need(S.rt.indexOf("it && it.leader ? '（组长）' : ''") >= 0, 'shuffleText 未向后兼容附（组长）');
  need(S.rt.indexOf('if (ga === gb || ga < 0 || gb < 0') >= 0, '互换未校验不同组与合法下标');

  // 静态锁：页面状态与复位
  need(js.indexOf('leaderOn: false') >= 0 && js.indexOf('swapMode: false') >= 0 && js.indexOf('swapFirst: null') >= 0,
    '缺抽组长/互换开关/待互换初值');
  need((js.match(/swapMode: false, swapFirst: null/g) || []).length >= 9,
    '切名单/顺序分组模式/改组数/重排/抽组长复位不全');
  need(/onOutputChange[\s\S]{0,500}leaderOn: false, swapMode: false, swapFirst: null/.test(js),
    'onOutputChange 未复位组长/互换态');
  need(js.indexOf('rt.pickGroupLeaders(this.data.groups)') >= 0, '抽组长未复用真源');
  need(js.indexOf('rt.swapGroupMembers(this.data.groups, first, { gi, ri })') >= 0, '互换未复用真源');
  need(js.indexOf('swapPending: !!(this.data.swapMode && first && first.gi === gi && first.ri === ri)') >= 0,
    '待互换高亮未由 _syncShown 单一真源派生');
  need(js.indexOf('onlyUndone: false') >= 0 && js.indexOf('if (this.data.swapMode)') >= 0,
    '互换态与勾选已完成/只看未完成未互斥');
  need(js.indexOf('leaderOn: !!last.leaderOn') >= 0 && js.indexOf('leaderOn: this.data.leaderOn') >= 0,
    '组长标未随本地暂存保存/恢复');
  need(/catchtap="onLeaderTap"/.test(S.wxml) && /catchtap="onSwapModeTap"/.test(S.wxml),
    'wxml 抽组长/互换开关未用 catchtap');
  need(/\{\{it\.leader \? '（组长）' : ''\}\}/.test(S.wxml), 'wxml 未显示组长标');
  need(/\{\{it\.swapPending \? '待互换' :/.test(S.wxml), 'wxml 未显示待互换高亮');
  need(/\.sh-leader-bar\s*\{/.test(S.wxss) && /\.sh-row\.pending\s*\{/.test(S.wxss)
    && /var\(--brand-light\)/.test(S.wxss), '缺抽组长/待互换样式或主题令牌');
  need(js.indexOf('rt.balancedGroups(') >= 0 && js.indexOf('onCopy()') >= 0, '既有均衡分组/复制口径被破坏');

  // 行为回放：真跑纯函数
  const m = evalModule(S.rt);
  if (typeof m.pickGroupLeaders !== 'function' || typeof m.swapGroupMembers !== 'function') {
    out.push('真源未导出可调用的 pickGroupLeaders / swapGroupMembers');
    return out;
  }
  const groups = [
    { title: '第1组', list: [{ id: 'a', name: '张三' }, { id: 'b', name: '李四' }, { id: 'c', name: '王五' }] },
    { title: '第2组', list: [{ id: 'd', name: '赵六' }, { id: 'e', name: '孙七' }] },
    { title: '第3组', list: [] }
  ];
  const snap = JSON.stringify(groups);
  const led = m.pickGroupLeaders(groups, () => 0.99);
  need(JSON.stringify(groups) === snap, 'pickGroupLeaders 污染了入参');
  need(led.length === 3 && led[0].list.length === 3 && led[1].list.length === 2 && led[2].list.length === 0,
    '抽组长改变了各组人数');
  need(led[0].list.filter(x => x.leader).length === 1 && led[1].list.filter(x => x.leader).length === 1
    && led[2].list.filter(x => x.leader).length === 0, '每组应恰抽 1 位组长、空组跳过');
  need(led[0].list[2].leader === true && led[1].list[1].leader === true, '可注入 rnd 未生效（无偏下标）');
  need(m.pickGroupLeaders(groups, () => 0.01)[0].list[0].leader === true, '重抽组长未生效');
  /* 连续重抽回放：每次抽/重抽后每个非空组严格仅 1 位组长，旧 leader 必被清除，且不改入参 */
  let re = led;
  for (const r of [() => 0.01, () => 0.99, () => 0.5, () => 0.01]) {
    re = m.pickGroupLeaders(re, r);
    need(re[0].list.filter(x => x.leader).length === 1 && re[1].list.filter(x => x.leader).length === 1
      && re[2].list.filter(x => x.leader).length === 0, '连续重抽后每组应严格仅 1 位组长（旧 leader 残留）');
  }
  need(JSON.stringify(groups) === snap, '连续重抽污染了入参');
  const reTxt = m.shuffleText('随机排序', 'group', re, '2026-12-23 09:00');
  need((reTxt.match(/（组长）/g) || []).length === 2, '连续重抽后复制文本（组长）数量 ≠ 组长数');

  const swapped = m.swapGroupMembers(groups, { gi: 0, ri: 1 }, { gi: 1, ri: 0 });
  need(JSON.stringify(groups) === snap, 'swapGroupMembers 污染了入参');
  need(swapped[0].list.length === 3 && swapped[1].list.length === 2, '互换破坏各组人数均衡');
  need(swapped[0].list[1].id === 'd' && swapped[1].list[0].id === 'b', '跨组互换未生效');
  need(JSON.stringify(m.swapGroupMembers(groups, { gi: 0, ri: 0 }, { gi: 0, ri: 1 })) === snap, '同组互换应被拒');
  need(JSON.stringify(m.swapGroupMembers(groups, { gi: 0, ri: 0 }, { gi: 9, ri: 0 })) === snap, '越界组索引应被拒');
  need(JSON.stringify(m.swapGroupMembers(groups, { gi: 0, ri: 9 }, { gi: 1, ri: 0 })) === snap, '越界成员下标应被拒');

  const txtWith = m.shuffleText('随机排序', 'group', led, '2026-12-23 09:00');
  need(txtWith.indexOf('王五（组长）') >= 0 && txtWith.indexOf('孙七（组长）') >= 0, '复制文本未附（组长）');
  const txtOld = m.shuffleText('随机排序', 'group', groups, '2026-12-23 09:00');
  need(txtOld.indexOf('· 张三\n') >= 0 && txtOld.indexOf('（组长）') < 0, '无组长时与旧版文案不一致');

  /* 2026-12-24 M5：抽组长后三类跨组互换，均须保持每非空组严格 1 位组长、
     无 leader:undefined 脏键、原入参零污染、复制文本每组恰 1 个「（组长）」。 */
  const lead0 = m.pickGroupLeaders(groups, () => 0.01); // 第1组 leader=张三(0,0)，第2组 leader=赵六(1,0)
  const leadSnap = JSON.stringify(lead0);
  function assertSwapInvariant(res, label, aIdx, aId, bIdx, bId) {
    need(JSON.stringify(lead0) === leadSnap, label + '：污染了入参');
    need(res[0].list.length === 3 && res[1].list.length === 2 && res[2].list.length === 0,
      label + '：破坏各组人数均衡');
    need(res[0].list.filter(x => x.leader).length === 1 && res[1].list.filter(x => x.leader).length === 1
      && res[2].list.filter(x => x.leader).length === 0, label + '：未保持每非空组严格 1 位组长');
    need(!res.some(g => g.list.some(x => Object.prototype.hasOwnProperty.call(x, 'leader') && x.leader === undefined)),
      label + '：存在 leader:undefined 脏键');
    need(res[0].list[aIdx].id === aId && res[1].list[bIdx].id === bId, label + '：成员身份未随人互换');
    const t = m.shuffleText('随机排序', 'group', res, '2026-12-24 09:00');
    need((t.match(/（组长）/g) || []).length === 2, label + '：复制文本（组长）数量 ≠ 非空组数');
  }
  assertSwapInvariant(m.swapGroupMembers(lead0, { gi: 0, ri: 0 }, { gi: 1, ri: 1 }), '组长↔非组长', 0, 'e', 1, 'a');
  assertSwapInvariant(m.swapGroupMembers(lead0, { gi: 0, ri: 0 }, { gi: 1, ri: 0 }), '组长↔组长', 0, 'd', 0, 'a');
  assertSwapInvariant(m.swapGroupMembers(lead0, { gi: 0, ri: 1 }, { gi: 1, ri: 1 }), '非组长↔非组长', 1, 'e', 1, 'b');
  const withDone = m.pickGroupLeaders([
    { title: '第1组', list: [{ id: 'a', name: '张三', done: true }, { id: 'b', name: '李四' }] },
    { title: '第2组', list: [{ id: 'd', name: '赵六' }, { id: 'e', name: '孙七' }] }
  ], () => 0.01);
  const doneSwap = m.swapGroupMembers(withDone, { gi: 0, ri: 0 }, { gi: 1, ri: 1 });
  need(doneSwap[0].list[0].done === undefined && doneSwap[1].list[1].done === true,
    'done 勾选态未随个人走');
  need(doneSwap[0].list[0].leader === true && !Object.prototype.hasOwnProperty.call(doneSwap[1].list[1], 'leader'),
    '组长归属未留在原组槽位（或写了脏键）');

  // 行为回放：页面关键方法体
  const bodies = {
    leader: methodBody(js, 'onLeaderTap'),
    swapMode: methodBody(js, 'onSwapModeTap'),
    swapPick: methodBody(js, '_onSwapPick'),
    rowTap: methodBody(js, 'onRowTap'),
    onlyUndone: methodBody(js, 'onOnlyUndoneTap')
  };
  need(Object.keys(bodies).every(k => !!bodies[k]), '页面方法体缺失（无法回放）');
  if (Object.keys(bodies).every(k => !!bodies[k])) {
    const ctx = {
      data: {
        outputMode: 'group', hasResult: true, groups: JSON.parse(snap), rows: [],
        leaderOn: false, swapMode: false, swapFirst: null, onlyUndone: true,
        doneCount: 0, totalCount: 5, groupsShown: [], rowsShown: [], classId: 1, stampText: 't'
      },
      setData(patch, cb) { Object.keys(patch).forEach(k => { ctx.data[k] = patch[k]; }); if (cb) cb(); },
      _recomputeProgress() {}, _save() {}, _syncShown() {}
    };
    const rtStub = Object.assign({}, m, { vibrate() {} });
    const swapPick = (gi, ri) => new Function('rt', 'gi', 'ri', bodies.swapPick).call(ctx, rtStub, gi, ri);
    ctx._onSwapPick = swapPick;
    new Function('rt', bodies.leader).call(ctx, rtStub);
    need(ctx.data.leaderOn === true && ctx.data.groups[0].list.filter(x => x.leader).length === 1,
      '抽组长方法体未写 leader 标');
    new Function('rt', bodies.swapMode).call(ctx, rtStub);
    need(ctx.data.swapMode === true && ctx.data.swapFirst === null && ctx.data.onlyUndone === false,
      '开互换未与只看未完成互斥');
    swapPick(0, 0);
    need(ctx.data.swapFirst && ctx.data.swapFirst.gi === 0 && ctx.data.swapFirst.ri === 0, '首位未高亮待互换');
    swapPick(0, 0);
    need(ctx.data.swapFirst === null, '再点同人未取消待互换');
    new Function('rt', 'e', bodies.rowTap).call(
      ctx, rtStub, { currentTarget: { dataset: { gi: 0, ri: 0 } } }
    );
    new Function('rt', 'e', bodies.rowTap).call(
      ctx, rtStub, { currentTarget: { dataset: { gi: 1, ri: 0 } } }
    );
    need(ctx.data.groups[0].list[0].id === 'd' && ctx.data.groups[1].list[0].id === 'a',
      '互换态点击不同组两人未原地互换');
    const leaderOnBefore = ctx.data.leaderOn;
    const leaderCountBefore = ctx.data.groups.reduce((n, g) => n + g.list.filter(x => x.leader).length, 0);
    new Function('rt', bodies.onlyUndone).call(ctx, rtStub);
    need(ctx.data.onlyUndone === true && ctx.data.swapMode === false && ctx.data.swapFirst === null,
      '开只看未完成未退出互换态');
    need(ctx.data.leaderOn === leaderOnBefore && leaderOnBefore === true,
      '开只看未完成误改 leaderOn（按钮退回抽组长而列表仍标组长）');
    need(ctx.data.groups.reduce((n, g) => n + g.list.filter(x => x.leader).length, 0) === leaderCountBefore,
      '开只看未完成误清组成员 leader 标');
  }
  return out;
}

const base = fails(load());
base.forEach(m => console.log('FAIL  ' + m));
console.log('基础判据：' + (base.length ? base.length + ' 项未通过' : '全部通过'));

let caught = 0;
function variant(name, mutate) {
  const V = load();
  mutate(V);
  const n = fails(V).length;
  const ok = n > base.length;
  if (ok) caught += 1;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + '变异「' + name + '」' + (ok ? '被抓到' : '没被抓到（假绿）'));
}
variant('真源不再导出 pickGroupLeaders', V => { V.rt = V.rt.replace(',\n  pickGroupLeaders,', ','); });
variant('真源不再导出 swapGroupMembers', V => { V.rt = V.rt.replace('  pickGroupLeaders,\n  swapGroupMembers,', '  pickGroupLeaders,'); });
variant('互换不再校验不同组', V => { V.rt = V.rt.replace('if (ga === gb || ga < 0', 'if (ga < 0'); });
variant('复制文本不再附（组长）', V => { V.rt = V.rt.replace("it && it.leader ? '（组长）' : ''", "''"); });
variant('抽组长不再复用真源', V => { V.js = V.js.replace('rt.pickGroupLeaders(this.data.groups)', 'this.data.groups'); });
variant('互换不再复用真源', V => { V.js = V.js.replace('rt.swapGroupMembers(this.data.groups, first, { gi, ri })', 'this.data.groups'); });
variant('切模式不再复位组长标', V => { V.js = V.js.replace('stampText: \'\', hasResult: false,\n      leaderOn: false, swapMode: false, swapFirst: null, callout: null\n    });\n    this._save();\n    this._clearDefer();\n  },\n\n  onGroupByChange', "stampText: '', hasResult: false, callout: null\n    });\n    this._save();\n    this._clearDefer();\n  },\n\n  onGroupByChange"); });
variant('点人不再走互换分支', V => { V.js = V.js.replace('if (this.data.swapMode) {', 'if (false) {'); });
variant('抽组长按钮误触勾选', V => { V.wxml = V.wxml.replace('catchtap="onLeaderTap"', 'bindtap="onLeaderTap"'); });
variant('组长标不再显示', V => { V.wxml = V.wxml.replace("{{it.leader ? '（组长）' : ''}}", ''); });
variant('重抽不清旧 leader（旧组长残留）', V => { V.rt = V.rt.replace('else delete next.leader;', 'else next.leader = it.leader;'); });
variant('开只看未完成误改 leaderOn', V => { V.js = V.js.replace('? { onlyUndone: true, swapMode: false, swapFirst: null }', '? { onlyUndone: true, leaderOn: false, swapMode: false, swapFirst: null }'); });
variant('跨组互换退回直接交换整个人对象（组长随人漂移）', V => { V.rt = V.rt.replace(/const fromA = la\[ia\], fromB = lb\[ib\];[\s\S]*?lb\[ib\] = nextB;/, 'const tmp = la[ia]; la[ia] = lb[ib]; lb[ib] = tmp;'); });
variant('无组长槽位写 leader:undefined 脏键', V => { V.rt = V.rt.replace('else delete nextA.leader;', 'else nextA.leader = undefined;'); });

console.log('变异自证：' + caught + '/14 抓到');
if (base.length || caught !== 14) { console.log('[FAIL] 抽组长与互换门禁未通过'); process.exit(1); }
console.log('[PASS] 抽组长与互换门禁 静态 + 行为回放 + 变异自证 全部通过');
