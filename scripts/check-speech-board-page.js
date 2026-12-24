#!/usr/bin/env node
/**
 * 离线自检：演讲排班页 + 更多页入口 + 课前演讲点人名动作菜单（1.0.8.67）
 * --------------------------------------------------------------------------------
 * 用户四条诉求中的 ③④：
 *   ③ 更多页「手动排班」→「值日排班」，黄色标签「排班」→「手动」，下方新增「演讲排班」入口；
 *   ④ 课前演讲页点人名 → 取消 / 换人；新增演讲排班页 → 增加 / 取消 / 修改排班。
 *
 * 判据（真扫源码 + 变异自证）：
 *   ① 更多页文案 + 新入口（canSpeech 显隐 + goSpeech 跳 pages/speech）；
 *   ② 演讲排班页存在且注册：speechBoard 读 + speechAdd/Remove/Reassign/Publish 写；
 *   ③ 课前演讲页点人名先弹站内动作菜单（取消 / 换人），走 speechRemove / 换人弹层；
 *   ④ app.json 注册 pkg-manage/speech/index。
 *
 * 用法：node scripts/check-speech-board-page.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(ROOT, p));
const stripXml = (s) => s.replace(/<!--[\s\S]*?-->/g, '');

let failed = 0;
function check(cond, msg) {
  console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
  if (!cond) failed += 1;
}

const F = {
  homeW: 'miniprogram/pages/home/index.wxml',
  timetableW: 'miniprogram/pages/timetable/index.wxml',
  classinfoW: 'miniprogram/pages/classinfo/index.wxml',
  mineW: 'miniprogram/pages/mine/index.wxml',
  mineJ: 'miniprogram/pages/mine/index.js',
  dutyW: 'miniprogram/pages/duty/index.wxml',
  dutyJ: 'miniprogram/pages/duty/index.js',
  speechW: 'miniprogram/pkg-manage/speech/index.wxml',
  speechJ: 'miniprogram/pkg-manage/speech/index.js',
  appJson: 'miniprogram/app.json'
};
/* 5 个常驻自定义悬浮底栏（custom-tab-bar）的 Tab 页：
   <bottom-sheet> 必须保留 tabbar 让位，绝不可写死 tabbar="{{false}}" 致内容落入底栏遮挡区（M1 反向锁）。 */
const TAB_WXML = ['homeW', 'timetableW', 'classinfoW', 'dutyW', 'mineW'];
const SRC = {};
Object.keys(F).forEach((k) => { SRC[k] = exists(F[k]) ? read(F[k]) : ''; });

function evalAll(s) {
  const mw = stripXml(s.mineW);
  const dw = stripXml(s.dutyW);
  const sw = stripXml(s.speechW);
  const aj = s.appJson;

  /* ③ 更多页文案 + 新入口 */
  const mineValueDuty = /<text class="mn-row-text">值日排班<\/text>/.test(mw);
  const mineTagManual = /bindtap="onMoreManual"[\s\S]{0,200}?<view class="mn-mini-tag super">手动<\/view>/.test(mw);
  const mineSpeechEntry = /bindtap="onMoreSpeech"[\s\S]{0,200}?<text class="mn-row-text">演讲排班<\/text>/.test(mw)
    && /wx:if="\{\{canSpeech\}\}"[^>]*bindtap="onMoreSpeech"/.test(mw);
  const mineGoSpeech = /goSpeech\(\)\s*\{/.test(s.mineJ)
    && /url: '\/pkg-manage\/speech\/index'/.test(s.mineJ)
    && /app\.canSpeech && app\.canSpeech\(\)/.test(s.mineJ);
  const mineCanSpeechData = /canSpeech:\s*false/.test(s.mineJ)
    && /canSpeech:\s*!!\(app(?:\s*&&\s*app)?\.canSpeech && app\.canSpeech\(\)\)/.test(s.mineJ);

  /* ④ 课前演讲点人名动作菜单 */
  const dutyActionData = /spActionShow:\s*false/.test(s.dutyJ) && /spActionTarget:\s*null/.test(s.dutyJ);
  const dutyTapOpensAction = /onSpSwapTap\(e\)[\s\S]{0,220}?spActionShow:\s*true/.test(s.dutyJ);
  const dutyActionMethods = /onSpActionRemove\(\)[\s\S]{0,320}?api\.speechRemove\(/.test(s.dutyJ)
    // 2026-12-13：换人入口先派生候选再开弹层（中间多了初始化展示数组），仍须打开 spSwapShow
    && /onSpActionReassign\(\)[\s\S]{0,420}?spSwapShow:\s*true/.test(s.dutyJ);
  const dutyActionSheetW = /show="\{\{spActionShow\}\}"[\s\S]{0,600}?onSpActionReassign/.test(dw)
    && /bindtap="onSpActionRemove"/.test(dw);
  /* 只看真实调用，剥掉注释（注释里解释「不用 showActionSheet」不该判死） */
  const dutyJsNoComment = s.dutyJ.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  const dutyNoNativeSheet = !/wx\.showActionSheet\s*\(/.test(dutyJsNoComment);

  /* 演讲排班页：读写接口 */
  const spReadBoard = /api\.speechBoard\(/.test(s.speechJ);
  const spWrites = /api\.speechAdd\(/.test(s.speechJ) && /api\.speechRemove\(/.test(s.speechJ)
    && /api\.speechReassign\(/.test(s.speechJ) && /api\.speechPublish\(/.test(s.speechJ);
  const spAddRemove = /onAdd\(/.test(s.speechJ) && /_removeSpeech\(/.test(s.speechJ);
  const spWxmlOps = /bindtap="onAdd"/.test(sw) && /bindtap="onMemberTap"/.test(sw)
    && /bindtap="onPublish"/.test(sw) && /bindtap="onUnpublish"/.test(sw);
  const registered = require('./lib/mp-paths').allAppPages(aj).indexOf('pkg-manage/speech/index') >= 0;

  /* ⑤ Tab 页 bottom-sheet 底栏让位反向锁（断言只增不减）：
     剥注释后逐页核对每页确有 <bottom-sheet>，且无一处写死 tabbar="{{false}}"；
     只锁 5 个 Tab 页，不影响分包内非 Tab 页的合法贴底用法。 */
  const tabSheets = TAB_WXML.map(k => stripXml(s[k]));
  const tabHasSheets = tabSheets.every(w => (w.match(/<bottom-sheet\b/g) || []).length > 0);
  const tabSheetsNoTabbarFalse = tabHasSheets
    && tabSheets.every(w => w.indexOf('tabbar="{{false}}"') < 0);

  return {
    mineValueDuty, mineTagManual, mineSpeechEntry, mineGoSpeech, mineCanSpeechData,
    dutyActionData, dutyTapOpensAction, dutyActionMethods, dutyActionSheetW, dutyNoNativeSheet,
    spReadBoard, spWrites, spAddRemove, spWxmlOps, registered, tabHasSheets, tabSheetsNoTabbarFalse
  };
}

const S = evalAll(SRC);

console.log('── ① 更多页文案与演讲排班入口');
check(S.mineValueDuty, '「手动排班」文案已改为「值日排班」');
check(S.mineTagManual, '黄色小标签「排班」已改为「手动」');
check(S.mineSpeechEntry, '新增「演讲排班」入口，按 canSpeech 显隐');
check(S.mineGoSpeech, 'goSpeech() 跳 /pkg-manage/speech/index，判 app.canSpeech()');
check(S.mineCanSpeechData, 'mine.js 有 canSpeech data 位且多处补算');

console.log('\n── ② 课前演讲点人名：动作菜单（取消 / 换人）');
check(S.dutyActionData, 'duty.js 有 spActionShow / spActionTarget 状态');
check(S.dutyTapOpensAction, '点人名先弹动作菜单（onSpSwapTap → spActionShow=true）');
check(S.dutyActionMethods, '取消走 api.speechRemove；换人重开换人名册');
check(S.dutyActionSheetW, '动作菜单弹层有「换人 / 取消该场」两项');
check(S.dutyNoNativeSheet, 'duty.js 未引入原生 showActionSheet（守深色）');

console.log('\n── ③ 演讲排班页读写与注册');
check(S.spReadBoard, '演讲排班页用 api.speechBoard 读全部场次（含空场）');
check(S.spWrites, '写操作接 speechAdd / speechRemove / speechReassign / speechPublish');
check(S.spAddRemove, '有 onAdd / _removeSpeech 增删处理');
check(S.spWxmlOps, '页面有添加 / 成员 / 发布 / 撤回按钮');
check(S.registered, 'app.json 注册 pkg-manage/speech/index');

console.log('\n── ④ Tab 页 bottom-sheet 底栏让位反向锁（1.0.9.75，防 M1 同源漏改）');
check(S.tabHasSheets, '5 个 Tab 页均含 <bottom-sheet>（防空串假绿）');
check(S.tabSheetsNoTabbarFalse, '5 个 Tab 页 bottom-sheet 均无 tabbar="{{false}}"（悬浮底栏让位同源）');

console.log('\n── ⑤ 变异自证（改坏 → 判据必须翻红）');
const MUT = [
  { name: '更多页文案退回「手动排班」', probe: 'mineValueDuty', file: 'mineW',
    from: '<text class="mn-row-text">值日排班</text>', to: '<text class="mn-row-text">手动排班</text>' },
  { name: '演讲排班入口按 canSchedule 显隐（学习委员看不到）', probe: 'mineSpeechEntry', file: 'mineW',
    from: 'wx:if="{{canSpeech}}" class="mn-row" hover-class="tap-hover" hover-start-time="0" hover-stay-time="60" bindtap="onMoreSpeech"',
    to: 'class="mn-row" hover-class="tap-hover" hover-start-time="0" hover-stay-time="60" bindtap="onMoreSpeech"' },
  { name: '点人名退回直接换人（跳过动作菜单）', probe: 'dutyTapOpensAction', file: 'dutyJ',
    from: 'this.setData({ endedSheetShow: false, spActionShow: true, spActionTarget: { id: d.id, name: d.name } });',
    to: 'this.setData({ spSwapShow: true, spSwapTarget: { id: d.id, name: d.name } });' },
  { name: '取消演讲改成原生 showActionSheet', probe: 'dutyNoNativeSheet', file: 'dutyJ',
    from: 'onSpActionRemove() {', to: 'onSpActionRemove() { wx.showActionSheet({itemList:[]});' },
  { name: '演讲排班页去掉 speechBoard（列不出空场次）', probe: 'spReadBoard', file: 'speechJ',
    from: 'api.speechBoard({ week: this.data.week }', to: 'api.speechList({ week: this.data.week }' },
  { name: '演讲排班页去掉 speechAdd（无法加人）', probe: 'spWrites', file: 'speechJ',
    from: 'api.speechAdd({ week: this.data.week, sessionId: session.sessionId, memberId })',
    to: 'Promise.resolve()' },
  { name: 'app.json 删掉演讲排班页注册', probe: 'registered', file: 'appJson',
    from: ',\n        "speech/index"', to: '' },
  { name: '演讲动作菜单 tabbar="{{false}}" 误关底栏让位（M1 复发）', probe: 'tabSheetsNoTabbarFalse', file: 'dutyW',
    from: 'title="{{spActionTarget ? spActionTarget.name : \'演讲安排\'}}" bind:close="onSpActionClose"',
    to: 'title="{{spActionTarget ? spActionTarget.name : \'演讲安排\'}}" tabbar="{{false}}" bind:close="onSpActionClose"' }
];

MUT.forEach((mu) => {
  const src = SRC[mu.file];
  if (src.indexOf(mu.from) < 0) {
    console.log('  ✗ 变异「' + mu.name + '」锚点没命中');
    failed += 1;
    return;
  }
  const nextSrc = src.replace(mu.from, mu.to);
  if (nextSrc === src) {
    console.log('  ✗ 变异「' + mu.name + '」未改变源码');
    failed += 1;
    return;
  }
  const next = Object.assign({}, SRC, { [mu.file]: nextSrc });
  check(evalAll(next)[mu.probe] === false, '变异被抓：' + mu.name);
});

console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 演讲排班页 / 更多页入口 / 点人名菜单检查全部通过'));
process.exit(failed ? 1 : 0);
