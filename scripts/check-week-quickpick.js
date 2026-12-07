#!/usr/bin/env node
/**
 * 门禁：2026-12-03 方案一「跨周快选与一键回本周」（M2 变异自证）
 * ============================================================
 * 守什么：
 *   ① week-switcher 非当前周在原「本周」槽位渲染「回本周」胶囊：
 *      catchtap 防冒泡（外层 ws-card 绑了 onPick）、锁定态不可点、发 change 而非 pick；
 *      小屏与 statusText 同行不换行不裁切（令牌带兜底）。
 *   ② duty / manual / speech 三页：bind:pick 接 onWeekPick + 同款周次网格 bottom-sheet
 *      （1~totalWeeks、高亮当前周）+ weekPickerShow 进 page-meta 滚动锁，
 *      二级页 manual/speech 还要进 nav-bar 的 sheet-open（防返回箭头透出）。
 *   ③ 选周统一走 onWeekChange（与箭头/滑动/回本周同一条路）——值日页双视图因此一起刷新。
 *
 * 纪律：唯一锚点（先断言出现 1 次再替换）、按语言剥注释（js/wxml/wxss）、
 *      每个变异必须让基线判据翻红，否则就是假绿门禁。
 * 用法：node scripts/check-week-quickpick.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const FILES = {
  wsJs: 'miniprogram/components/week-switcher/index.js',
  wsWxml: 'miniprogram/components/week-switcher/index.wxml',
  wsWxss: 'miniprogram/components/week-switcher/index.wxss',
  dutyJs: 'miniprogram/pages/duty/index.js',
  dutyWxml: 'miniprogram/pages/duty/index.wxml',
  dutyWxss: 'miniprogram/pages/duty/index.wxss',
  manualJs: 'miniprogram/pages/manual/index.js',
  manualWxml: 'miniprogram/pages/manual/index.wxml',
  manualWxss: 'miniprogram/pages/manual/index.wxss',
  speechJs: 'miniprogram/pages/speech/index.js',
  speechWxml: 'miniprogram/pages/speech/index.wxml',
  speechWxss: 'miniprogram/pages/speech/index.wxss'
};
const S = {};
Object.keys(FILES).forEach((k) => { S[k] = read(FILES[k]); });

/* 按对应语言剥注释，避免注释里提到属性名造成假通过 */
function stripJs(s) {
  return String(s || '').replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}
function stripWxml(s) { return String(s || '').replace(/<!--[\s\S]*?-->/g, ''); }
function stripWxss(s) { return String(s || '').replace(/\/\*[\s\S]*?\*\//g, ''); }

/** 按缩进抽方法体（页内别处有 this.xxx() 调用，裸 indexOf 会命中调用点） */
function methodBody(js, name, indent) {
  const n = ' '.repeat(indent);
  let i = js.indexOf('\n' + n + name + '(');
  if (i < 0) i = js.indexOf(n + name + '(');
  if (i < 0) return '';
  const rest = js.slice(i);
  const re = new RegExp('\\n' + n + '[a-zA-Z_$][\\w$]*\\(');
  const next = rest.slice(1).search(re);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

const PAGES = [
  { key: 'duty', total: 18, secondary: false },
  { key: 'manual', total: 16, secondary: true },
  { key: 'speech', total: 16, secondary: true }
];

function judge(X) {
  const out = [];
  const p = (cond, msg) => { if (!cond) out.push(msg); };
  const wsJs = stripJs(X.wsJs);
  const wsWxml = stripWxml(X.wsWxml);
  const wsWxss = stripWxss(X.wsWxss);

  /* ---------- ① 组件 ---------- */
  p(/isCurrent:\s*Number\(this\.data\.current\) === wk/.test(wsJs), '组件 _calc 未派生 isCurrent');
  const back = methodBody(wsJs, 'onBackToCurrent', 4);
  p(!!back, 'week-switcher 缺 onBackToCurrent 方法');
  if (back) {
    p(/if \(this\.data\.locked\) return;/.test(back), '回本周未做锁定态拦截');
    p(/Number\(this\.data\.current\)/.test(back), '回本周未取 current（当前周）');
    p(/triggerEvent\('change', \{ week: wk \}\)/.test(back), '回本周未发 change（必须走同一条换周路径）');
  }
  p(!/^\s{4}(id|class|style|slot):\s*\{/m.test(wsJs), '组件属性使用了保留名 id/class/style/slot（M3 静默失败）');
  p(/catchtap="onBackToCurrent"/.test(wsWxml), '回本周未用 catchtap（会冒泡同时打开周次网格）');
  // 钉不变量而非具体分支写法：wx:if="{{isCurrent}}" 的本周标记之后，else 分支渲染回本周胶囊。
  // 2026-12-03 修正：原写成无条件的 wx:elif 被真机编译器拒绝（value not set），改 wx:else 后
  // 判据同步钉「isCurrent 条件 + else 分支 + ws-back 胶囊」，不因合法写法调整而假红。
  p(/wx:if="\{\{isCurrent\}\}"[\s\S]{0,400}wx:else[^>]*ws-back/.test(wsWxml), '非当前周未在「本周」槽位渲染回本周');
  p(/locked \? 'off'/.test(wsWxml), '锁定态未渲染禁用态');
  p(/回本周/.test(wsWxml), '回本本文案缺失');
  p(/\.ws-back\s*\{/.test(wsWxss), 'WXSS 缺 .ws-back 胶囊样式');
  p(/\.ws-back\.off\s*\{/.test(wsWxss), 'WXSS 缺 .ws-back.off 锁定态样式');
  p(/\.ws-sub\s*\{[^}]*flex-wrap:\s*nowrap/.test(wsWxss), '.ws-sub 未禁换行（小屏会拆行/裁切）');
  p(/\.ws-odd\s*\{[^}]*white-space:\s*nowrap/.test(wsWxss), '.ws-odd 未禁折行');
  p(/\.ws-back\s*\{[\s\S]{0,300}var\(--brand,/.test(wsWxss), '回本周颜色未用令牌且缺兜底（M3）');

  /* ---------- ② 三页接线 ---------- */
  PAGES.forEach((pg) => {
    const js = stripJs(X[pg.key + 'Js']);
    const wxml = stripWxml(X[pg.key + 'Wxml']);
    const wxss = stripWxss(X[pg.key + 'Wxss']);
    const tag = pg.key;

    p(/weekPickerShow: false/.test(js), tag + ' data 缺 weekPickerShow 初值');
    p(/weekList: \[\]/.test(js), tag + ' data 缺 weekList 初值');
    const open = methodBody(js, 'onWeekPick', 2);
    p(!!open, tag + ' 缺 onWeekPick');
    if (open) {
      p(/for \(let i = 1; i <= total; i\+\+\) list\.push\(i\)/.test(open), tag + ' 周次网格未按 1~totalWeeks 现算');
      p(/weekList: list, weekPickerShow: true/.test(open), tag + ' 打开弹层未带周次网格');
    }
    const close = methodBody(js, 'onWeekPickerClose', 2);
    p(/weekPickerShow: false/.test(close), tag + ' 缺关闭周次弹层');
    const pick = methodBody(js, 'onPickWeek', 2);
    p(!!pick, tag + ' 缺 onPickWeek');
    if (pick) {
      p(/this\.onWeekChange\(\{ detail: \{ week: wk \} \}\)/.test(pick),
        tag + ' 选周未统一走 onWeekChange（双视图/箭头/滑动会不一致）');
      p(/weekPickerShow: false/.test(pick), tag + ' 选周后未关弹层');
    }

    p(/bind:pick="onWeekPick"/.test(wxml), tag + ' week-switcher 未接 bind:pick');
    p((wxml.match(/show="\{\{weekPickerShow\}\}"/g) || []).length === 1,
      tag + ' 周次网格 bottom-sheet 应且仅应有一处');
    p(/bind:close="onWeekPickerClose"/.test(wxml), tag + ' 周次弹层未接关闭');
    p(/wx:for="\{\{weekList\}\}"/.test(wxml), tag + ' 周次网格未遍历 weekList');
    p(/bindtap="onPickWeek"/.test(wxml), tag + ' 周次格子未绑 onPickWeek');
    p(/week === item \? 'on'/.test(wxml), tag + ' 网格未高亮选中周');
    p(/current === item \? 'cur'/.test(wxml), tag + ' 网格未高亮当前周');
    const meta = (/<page-meta[^>]*>/.exec(wxml) || [''])[0];
    p(/weekPickerShow/.test(meta), tag + ' page-meta 滚动锁漏了 weekPickerShow');
    if (pg.secondary) {
      const nav = (/<nav-bar[\s\S]*?\/>/.exec(wxml) || [''])[0];
      // 2026-12-07 方案二：新增 actSheetShow 后改为覆盖式判据（三个弹层标志都要在 sheet-open 里）
      p(/sheet-open="\{\{[^}]*\}\}"/.test(nav)
        && /pickerShow/.test(nav) && /weekPickerShow/.test(nav) && /actSheetShow/.test(nav),
      tag + ' nav-bar sheet-open 漏了 pickerShow / weekPickerShow / actSheetShow（返回箭头会透出）');
    }
    p(/\.wk-grid\s*\{/.test(wxss) && /\.wk-chip\.on\s*\{/.test(wxss) && /\.wk-chip\.cur/.test(wxss),
      tag + ' 缺周次网格样式（与课表页同款）');
  });

  return out;
}

let bad = 0;
const ok = (m) => console.log('  ✓ ' + m);
const fail = (m) => { bad += 1; console.log('  ✗ ' + m); };

const errors = judge(S);
if (errors.length) {
  fail('基线校验未通过：');
  errors.forEach((e) => console.log('    - ' + e));
} else {
  ok('基线全通过（组件 + 三页全部判据）');
}

/** 变异：先断言锚点恰好 1 次，再替换，判据必须翻红 */
const MUT = [
  ['回本周改用 bindtap（会冒泡弹周次网格）', 'wsWxml', 'catchtap="onBackToCurrent"', 'bindtap="onBackToCurrent"'],
  ['回本周去掉锁定态拦截', 'wsJs',
    "onBackToCurrent() {\n      if (this.data.locked) return;",
    'onBackToCurrent() {'],
  ['回本周误发 pick（不走换周重拉）', 'wsJs',
    "triggerEvent('change', { week: wk });", "triggerEvent('pick', { week: wk });"],
  ['值日页漏接 bind:pick', 'dutyWxml', 'bind:pick="onWeekPick"', 'bind:pick="onNoop"'],
  ['手动排班选周绕过 onWeekChange', 'manualJs',
    'this.onWeekChange({ detail: { week: wk } });', 'this.setData({ week: wk });'],
  ['演讲页 nav-bar 漏 weekPickerShow', 'speechWxml',
    'sheet-open="{{pickerShow || weekPickerShow || actSheetShow}}"', 'sheet-open="{{pickerShow}}"'],
  ['值日页滚动锁漏 weekPickerShow', 'dutyWxml',
    'spExchangeShow || weekPickerShow', 'spExchangeShow'],
  ['回本周同行规则被删（小屏折行）', 'wsWxss',
    '  flex-wrap: nowrap;\n  margin-top: 4rpx;', '  margin-top: 4rpx;'],
  ['手动排班网格不高亮当前周', 'manualWxml',
    "{{current === item ? 'cur' : ''}}", "''"],
  ['锁定态禁用样式被删', 'wsWxss', '.ws-back.off { opacity: .36; }', ''],
  ['周次弹层不再关（点选后遮罩残留）', 'dutyJs',
    'this.setData({ weekPickerShow: false });\n    this.onWeekChange', 'this.onWeekChange']
];

MUT.forEach((m) => {
  const [name, key, from, to] = m;
  const count = S[key].split(from).length - 1;
  if (count !== 1) {
    fail('变异「' + name + '」锚点出现 ' + count + ' 次（应为 1，疑似假绿）');
    return;
  }
  const next = Object.assign({}, S);
  next[key] = S[key].replace(from, to);
  const errs = judge(next);
  if (errs.length) ok('变异被抓：' + name);
  else fail('变异「' + name + '」没被抓（门禁假绿）');
});

console.log('\n' + (bad ? '✗ ' + bad + ' 项未通过' :
  '✓ 全部通过（' + (MUT.length + 1) + ' 项，含 ' + MUT.length + ' 组变异自证）'));
process.exit(bad ? 1 : 0);
