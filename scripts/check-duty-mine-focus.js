#!/usr/bin/env node
/**
 * 专项门禁：值日 / 课前演讲「本人聚焦」（2026-12-02 方案一）
 * ============================================================
 * 守三件事：① 演讲 isMine 由 speechList.memberId 与当前 profile.id 现算（不是写死 / 不拿 0 兜人）；
 *          ② 「只看我的」是两视图共用的展示层开关，底层 days / speechDays / 历史弹层不动；
 *          ③ 明确不做「复制排班 / 一键群发文案」，深浅色高亮走令牌、不破坏既有门禁锚点。
 *
 * 判据既有文本结构也有真跑：markSpeechMine 抽出来在沙盒里用真实形状回放，
 * 变异（=== 改 !==、去掉胶囊、去掉筛选、加回群发按钮）必须翻红。
 * 用法：node scripts/check-duty-mine-focus.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
const stripWxml = (s) => s.replace(/<!--[\s\S]*?-->/g, '');

let failed = 0;
function check(cond, msg) {
  console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
  if (!cond) failed += 1;
}
const count = (s, re) => (s.match(re) || []).length;

/** 抽一个顶层函数（按花括号配平，不靠行号），真跑它 */
function extractFn(js, name) {
  const sig = 'function ' + name + '(';
  const i = js.indexOf(sig);
  if (i < 0) return null;
  const b = js.indexOf('{', i);
  if (b < 0) return null;
  let d = 0;
  for (let k = b; k < js.length; k += 1) {
    if (js[k] === '{') d += 1;
    else if (js[k] === '}') {
      d -= 1;
      if (d === 0) {
        try { return new Function('return ' + js.slice(i, k + 1))(); } catch (e) { return null; }
      }
    }
  }
  return null;
}
function methodBody(js, name) {
  let i = js.indexOf('\n  ' + name + '(');
  if (i < 0) i = js.indexOf(name + '(');
  if (i < 0) return '';
  const rest = js.slice(i);
  const next = rest.slice(1).search(/\n {2}[a-zA-Z_$][\w$]*\(/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

const SRC = {
  js: read('miniprogram/pages/duty/index.js'),
  wxml: read('miniprogram/pages/duty/index.wxml'),
  wxss: read('miniprogram/pages/duty/index.wxss')
};

function audit(S) {
  const bad = [];
  const need = (name, cond) => { if (!cond) bad.push(name); };
  const j = stripJs(S.js);
  const w = stripWxml(S.wxml);
  const css = stripJs(S.wxss);
  const load = methodBody(j, 'loadSpeech');
  const paint = methodBody(j, '_paint');
  const show = methodBody(j, 'onShow');

  /* ① isMine 派生：纯函数真跑 + 接线 */
  const fn = extractFn(j, 'markSpeechMine');
  let behaveOk = false;
  if (fn) {
    const days = [{ amGroups: [{ people: [{ memberId: 7, name: '甲' }, { memberId: 8, name: '乙' }] }],
      pmGroups: [{ people: [{ memberId: 7, name: '甲' }] }] }];
    fn(days, 7);
    behaveOk = days[0].amGroups[0].people[0].isMine === true
      && days[0].amGroups[0].people[1].isMine === false
      && days[0].amGroups[0].mineCount === 1
      && days[0].pmGroups[0].people[0].isMine === true
      && days[0].mineCount === 2;
    const zero = [{ amGroups: [{ people: [{ memberId: 7 }] }], pmGroups: [] }];
    fn(zero, 0);
    behaveOk = behaveOk && zero[0].amGroups[0].people[0].isMine === false && zero[0].mineCount === 0;
  }
  need('fnOk', !!fn);
  need('behave', behaveOk);
  need('meIdFromProfile', /Number\(\(getApp\(\)\.globalData\.profile \|\| \{\}\)\.id\)/.test(load));
  need('markWired', /markSpeechMine\(days, meId\)/.test(load));
  need('speechCount', /speechMineCount/.test(load) && /speechMineCount,/.test(load));
  need('dutyCount', /loading: false,[\s\S]{0,120}dutyMineCount/.test(paint));
  need('authReload', /_reloadSpeechForMine\(\)/.test(show) && /_reloadSpeechForMine\(\)\s*\{/.test(j));

  /* ② 展示层开关：共用、只翻布尔、辅导员不展示 */
  /* 2026-12-17：按人快查搜索 handler 里也写了 onlyMine:false（互斥），
     dataFlag 必须锚到 data 段紧邻 dutyKw 的那处默认值，避免变异数据段仍假绿（M2）。 */
  need('dataFlag', /onlyMine: false,\s*dutyKw: ''/.test(j));
  /* 2026-12-17 方案2：onOnlyMine 改为「先算 on、再组 patch、末了 setData」，
     开启时顺带清按人快查关键词（互斥），判据随实现同步、语义不缩水。 */
  need('toggle', /onOnlyMine\(\)\s*\{[\s\S]{0,200}const on = !this\.data\.onlyMine;[\s\S]{0,400}this\.setData\(patch\)/.test(j));
  /* 2026-12-02 用户要求②：胶囊从独立一行收进 .dt-admin 按钮行（原「撤回发布」格位），
     值日 / 演讲两视图各一处（共用同一份 data.onlyMine），故为 2 处。
     容器条件由 canSchedule/canSpeech 放宽为 !isCounselor —— 普通成员最需要这个开关。 */
  need('capsuleOnce', count(w, /bindtap="onOnlyMine"/g) === 2);
  need('capsuleCounselorGuard', /wx:if="\{\{!isCounselor\}\}" class="dt-admin st-item st-3"/.test(w));
  need('capsuleInButtonRow', count(w, /class="dt-admin-btn dt-mine-btn \{\{onlyMine \? 'on' : ''\}\}" bindtap="onOnlyMine"/g) === 2);

  /* ③ 筛选只作用在主列表 / 演讲列表；历史弹层保持原样
     2026-12-11 方案2：演讲主列表渲染源从 speechDays 换成 speechActiveDays（底层 speechDays 仍整周下发）；
     历史弹层按 viewMode 分支渲染 speechPastDays，与主列表演讲卡同构，故组/人/高亮节点各 2 份 → 计数 4。 */
  need('dutyDayHidden', count(w, /hidden="\{\{onlyMine && !item\.mineCount\}\}" wx:for="\{\{activeDays\}\}"/g) === 1);
  need('dutyRowHidden', count(w, /hidden="\{\{onlyMine && !g\.isMine\}\}"/g) === 1);
  need('speechDayHidden', count(w, /hidden="\{\{onlyMine && !item\.mineCount\}\}" wx:for="\{\{speechActiveDays\}\}"/g) === 1);
  need('speechLineHidden', count(w, /hidden="\{\{onlyMine && !grp\.mineCount\}\}"/g) === 4);
  need('speechPersonHidden', count(w, /hidden="\{\{onlyMine && !p\.isMine\}\}" wx:for="\{\{grp\.people\}\}"/g) === 4);
  need('historyIntact', /wx:for="\{\{pastDays\}\}"/.test(w) && /wx:for="\{\{speechPastDays\}\}"/.test(w));
  need('noWxIfFor', !/<[^>]*wx:if="[^"]*"[^>]*wx:for=/.test(w));
  need('emptyState', /本周没有你的值日/.test(w) && /本周没有你的演讲/.test(w));

  /* ④ 本人高亮：令牌安全 + 不改 .sp-person 原类名 */
  need('ringNode', count(w, /<view wx:if="\{\{p\.isMine\}\}" class="sp-mine-ring">/g) === 4);
  need('ringStyle', /\.sp-mine-ring\s*\{[^}]*box-shadow:\s*inset 0 0 0 2rpx var\(--brand\)/.test(css));
  need('pillStyle', /\.dt-mine-btn\.on\s*\{[^}]*var\(--brand\)/.test(css));
  need('personClass', count(w, /class="sp-person"/g) === 4);

  /* ⑤ 明确不做的东西（用户原话裁掉方案 1 的群发文案）。
     ⚠️ 页面原有「复制诊断码」是诊断入口（2026-12-20 由「复制自检信息」改名，仅文案），与排班/群发无关，保留；只拦新增的剪贴板入口。 */
  const all = j + w + css;
  need('noClipboard', !/setClipboardData|clipboard/i.test(w + css)
    && count(j, /setClipboardData/g) === 1 && /已复制诊断码/.test(j));
  need('noBulkText', !/一键群发|复制排班|群发文案/.test(all));

  return bad;
}

console.log('── ① isMine 派生与接线');
console.log('── ② 共用开关 / ③ 展示层过滤 / ④ 高亮 / ⑤ 不做的东西');
const S = audit(SRC);
if (!S.length) console.log('  ✓ 本人聚焦全部判据通过');
else {
  console.log('  ✗ 未通过（' + S.length + ' 项）：' + S.join(', '));
  failed += S.length;
}

/* ================= 变异自证（改坏一处必须翻红） ================= */
console.log('\n── 变异自证');
const MUT = [
  { name: 'isMine 比较符反过来（本人不高亮，别人高亮）', file: 'js', probe: 'behave',
    from: 'Number(p && p.memberId) === me', to: 'Number(p && p.memberId) !== me' },
  { name: '演讲不再按当前身份派生 isMine', file: 'js', probe: 'markWired',
    from: 'markSpeechMine(days, meId);', to: '/* no mine mark */' },
  { name: '「只看我的」开关默认开启（用户没点就过滤）', file: 'js', probe: 'dataFlag',
    from: 'onlyMine: false,\n    /* 2026-12-17 方案2', to: 'onlyMine: true,\n    /* 2026-12-17 方案2' },
  { name: '胶囊换成别的点击处理（开关失效）', file: 'wxml', probe: 'capsuleOnce',
    from: 'bindtap="onOnlyMine"', to: 'bindtap="onNothing"' },
  { name: '胶囊被挪出按钮行（又占单独一行）', file: 'wxml', probe: 'capsuleInButtonRow',
    from: 'class="dt-admin-btn dt-mine-btn {{onlyMine ? \'on\' : \'\'}}" bindtap="onOnlyMine"',
    to: 'class="dt-mine-pill" bindtap="onOnlyMine"' },
  { name: '辅导员也显示「只看我的」', file: 'wxml', probe: 'capsuleCounselorGuard',
    from: 'wx:if="{{!isCounselor}}" class="dt-admin st-item st-3"', to: 'class="dt-admin st-item st-3"' },
  { name: '值日主列表不再按本人筛', file: 'wxml', probe: 'dutyRowHidden',
    from: 'hidden="{{onlyMine && !g.isMine}}"', to: 'hidden="{{false}}"' },
  { name: '演讲姓名胶囊不再按本人筛', file: 'wxml', probe: 'speechPersonHidden',
    from: 'hidden="{{onlyMine && !p.isMine}}"', to: 'hidden="{{false}}"' },
  { name: '历史弹层也被过滤（不该动）', file: 'wxml', probe: 'historyIntact',
    from: 'wx:for="{{pastDays}}"', to: 'wx:for="{{activeDays}}"' },
  { name: '加回一键群发文案按钮', file: 'wxml', probe: 'noBulkText',
    from: 'bindtap="onOnlyMine"', to: 'bindtap="onOnlyMine" text="一键群发文案"' },
  { name: '本人高亮环样式被删掉', file: 'wxss', probe: 'ringStyle',
    from: 'box-shadow: inset 0 0 0 2rpx var(--brand);', to: 'box-shadow: none;' }
];
MUT.forEach((mu) => {
  const next = Object.assign({}, SRC);
  next[mu.file] = SRC[mu.file].replace(mu.from, mu.to);
  if (next[mu.file] === SRC[mu.file]) {
    console.log('  ✗ 变异「' + mu.name + '」锚点没命中（先修锚点，别拿好样本当坏样本）');
    failed += 1;
    return;
  }
  const bad = audit(next);
  check(bad.indexOf(mu.probe) >= 0, '变异被抓：' + mu.name);
});

console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 本人聚焦专项门禁全部通过'));
process.exit(failed ? 1 : 0);
