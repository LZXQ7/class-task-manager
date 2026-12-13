#!/usr/bin/env node
/**
 * 门禁：首页演讲直达与临近倒数日（2026-12-12 方案3）
 *
 * 判据覆盖：
 *   ① hero-speech 用 catchtap 阻断冒泡，onHero 本体与展示卡口径不变
 *   ② 一次性意图：写入 globalData + switchTab 值日页，失败回滚；值日页读后立即清空并复用切周链
 *   ③ 倒数日 7 天临近单一真源，classinfo 与首页同源；首页静默读取，不改 st 档位、不新增弹层
 *   ④ 身份边界：辅导员隐藏提醒条；无临近项隐藏；失败静默降级不阻塞首屏
 * 变异自证：静态改坏 + 一次性意图执行回放改坏都必须翻红。
 * 用法：node scripts/check-home-speech-countdown.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (t) => String(t || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const stripWxml = (t) => String(t || '').replace(/<!--[\s\S]*?-->/g, '');

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };

function judge(src) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const homeW = src.homeWxml, homeJ = src.homeJs, homeCss = src.homeCss;
  const duty = src.dutyJs, ci = src.classinfoJs, util = src.util;

  /* ① 首页直达：冒泡隔离 */
  p(/class="hero-speech"[^>]*catchtap="onHeroSpeech"/.test(homeW), 'hero-speech 未用 catchtap 阻断冒泡');
  p(/data-date="\{\{item\.date\}\}"/.test(homeW), '演讲行未带目标日期');
  p(/catchtap="onCountdownRemind"/.test(homeW) && /class="cd-remind"/.test(homeW), '缺倒数日提醒条或仍用冒泡');
  p(!/class="cd-remind[^"]*st-item/.test(homeW), '提醒条不得占 st-item 档位');
  p(/<page-meta page-style="\{\{\(sheetShow \|\| anncSheetShow \|\| npopSheetShow \|\| leaveHomeShow \|\| courseInfoShow \|\| courseBriefShow \|\| pinDetailShow\) \? 'overflow:hidden' : ''\}\}"><\/page-meta>/.test(homeW),
    '首页 page-meta 弹层锁被改动（提醒条不应新增弹层）');
  const hero = /onHero\(\) \{([\s\S]*?)\n  \},/.exec(homeJ);
  p(!!hero && /const d = this\.data\.heroDuty \|\| this\.data\.myDuty/.test(hero[1]) && /sheetShow: true/.test(hero[1]),
    'onHero 本体被改动');
  p(homeJ.indexOf('onHeroSpeech(e)') > 0 && homeJ.indexOf('onHeroSpeech(e)') > homeJ.indexOf('onHero()'),
    'onHeroSpeech 必须放在 onHero 之后（回放边界）');
  const speech = /onHeroSpeech\(e\) \{([\s\S]*?)\n  \},/.exec(homeJ);
  p(!!speech, '缺 onHeroSpeech 方法体');
  if (speech) {
    const b = speech[1];
    p(/globalData\.speechIntent = \{ viewMode: 'speech', week: wk/.test(b), '未写一次性演讲意图');
    p(/tt\.weekOfDate\(date, cfg\.termStart\)/.test(b), '目标周次未按班级开学日 cfg.termStart 派生');
    p(/url: '\/pages\/duty\/index'/.test(b), '未 switchTab 到值日页');
    p((b.match(/globalData\.speechIntent = null/g) || []).length === 1, 'switchTab 失败未回滚意图');
    p(!/onHero\(\)/.test(b), 'onHeroSpeech 不得回调 onHero');
  }

  /* ② 一次性消费：值日页 */
  const show = /onShow\(\) \{([\s\S]*?)\n    \/\/ 按当前分段上报/.exec(duty);
  p(!!show, '缺 onShow 意图消费段');
  if (show) {
    const b = show[1];
    p(/const speechIntent = app\.globalData && app\.globalData\.speechIntent/.test(b), '值日页未读意图');
    p(/app\.globalData\.speechIntent = null/.test(b), '值日页读后未立即清空');
    p(/this\.setData\(\{ viewMode: 'speech', viewAnim: 'vp-anim' \}\)/.test(b), '未切到演讲视图');
    p(/this\.onWeekChange\(\{ detail: \{ week: targetWeek \} \}\)/.test(b), '目标周未复用切周链');
    p(/this\.loadSpeech\(\)/.test(b), '无有效目标周时未补拉演讲');
    // 2026-12-13 修复：意图消费同步锁手动周，杜绝 _syncWeek / app.ready 在动画回调前拉偏
    p(/const validWeek = targetWeek >= 1 && targetWeek <= Number\(this\.data\.totalWeeks\)/.test(b), '意图周次未先校验有效性');
    p(/if \(validWeek\) this\._weekManual = true;/.test(b), '意图消费未同步锁定 _weekManual（切周竞态）');
    p(/if \(validWeek && targetWeek !== Number\(this\.data\.week\)\)/.test(b), '切周分支未用 validWeek 守卫');
  }
  // loadSpeech 代次守卫：并发切周/切班/切号只认最后一次回包
  const ls = /loadSpeech\(\) \{([\s\S]*?)\n  \},/.exec(duty);
  p(!!ls && /const seq = \(this\._speechReqSeq \|\| 0\) \+ 1;/.test(ls[1])
    && /this\._speechReqSeq = seq;/.test(ls[1])
    && (ls[1].match(/if \(seq !== this\._speechReqSeq\) return;/g) || []).length === 2,
    'loadSpeech 缺递增代次守卫（then/catch 双处丢弃过期回包）');
  p(/if \(this\.data\.viewMode === 'speech' && \(corrected \|\| needClassReload\)\) this\.loadSpeech\(\);/.test(duty),
    'onShow 演讲重拉同行被改动（check-duty-week-speech-reload）');
  const applyWeek = /_applyWeek\(wk\) \{([\s\S]*?)\n  \},/.exec(duty);
  p(!!applyWeek && /_weekManual = true/.test(applyWeek[1]) && /this\._hasData = false;/.test(applyWeek[1])
    && /this\.load\(\);/.test(applyWeek[1])
    && /if \(this\.data\.viewMode === 'speech'\) this\.loadSpeech\(\);/.test(applyWeek[1]),
    '_applyWeek 三行不变量被改动');

  /* ③ 倒数日单一真源 */
  p(/near: diff >= 0 && diff <= 7/.test(util), '共享真源缺 7 天临近口径');
  p(/function nearestWithinDays\(list, days, now\)/.test(util), '共享真源缺 nearestWithinDays');
  p(/countdownProximity = require\('..\/..\/utils\/countdown-proximity'\)/.test(ci)
    && /countdownProximity\.enrichCountdowns\(list, new Date\(\)\)/.test(ci),
    'classinfo 未复用共享真源');
  const cd = /_loadCountdownReminder\(\) \{([\s\S]*?)\n  \},/.exec(homeJ);
  p(!!cd, '缺 _loadCountdownReminder');
  if (cd) {
    const b = cd[1];
    p(/api\.countdownList\(\{\}, \{ toast: false \}\)/.test(b), '首页未按只读缓存口径拉倒数日');
    p(!/cache: false/.test(b), '首页不得绕过预热缓存另发请求');
    p(/countdownProximity\.nearestWithinDays\(\(d && d\.list\) \|\| \[\], 7\)/.test(b), '未用共享 7 天判断');
    p(/\.catch\(\(\) => \{/.test(b), '失败未静默降级');
    p(!/loading: true/.test(b), '倒数日读取不得阻塞首屏');
    p((b.match(/groupTag === 'X' \|\| this\.data\.isCounselor/g) || []).length === 2, '辅导员隐藏边界缺入口+回包双检');
    p(/const seq = \(this\._cdSeq \|\| 0\) \+ 1;/.test(b) && /this\._cdSeq = seq;/.test(b)
      && /if \(seq !== this\._cdSeq\) return;/.test(b),
      '倒数日异步回包缺代次守卫（快速切辅导员残显）');
  }
  p(/cdRemindText: ''/.test(homeJ), '缺 cdRemindText 初值');
  p(/\.cd-remind\s*\{/.test(homeCss) && /background: var\(--brand-light\)/.test(homeCss)
    && /color: var\(--brand\)/.test(homeCss), '提醒条样式未走主题令牌');
  p(!/wx\.showModal/.test(homeJ), '不得用原生弹窗提醒');

  return out;
}

/* 执行回放：真跑共享倒数日真源 */
function loadUtil(src) {
  const m = { exports: {} };
  const fn = new Function('module', 'exports', stripJs(src) + '\nreturn module.exports;');
  return fn(m, m.exports);
}
const U = loadUtil(read('miniprogram/utils/countdown-proximity.js'));
const NOW = new Date(2026, 11, 12);
const list = [
  { id: 1, name: '已过', date: '2026-12-01', days: -11 },
  { id: 2, name: '远期', date: '2027-03-01', days: 79 },
  { id: 3, name: '今天', date: '2026-12-12', days: 0 },
  { id: 4, name: '七天后', date: '2026-12-19', days: 7 },
  { id: 5, name: '八天后', date: '2026-12-20', days: 8 }
];
const enriched = U.enrichCountdowns(list, NOW);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const near = enriched.filter(x => x.near).map(x => x.id);
if (!eq(near, [3, 4])) bad('回放：7 天临近边界错误 ' + JSON.stringify(near));
else ok('回放：7 天临近边界正确（今天 / 第 7 天）');
const hit = U.nearestWithinDays(list, 7, NOW);
if (!hit || hit.id !== 3 || hit.dayText !== '今天') bad('回放：最近临近项错误 ' + JSON.stringify(hit));
else ok('回放：最近临近项 = 今天');
if (U.nearestWithinDays([list[0], list[1], list[4]], 7, NOW) !== null) bad('回放：无临近项应返回 null');
else ok('回放：无临近项返回 null（提醒条隐藏）');
if (!eq(enriched.map(x => x.id), [1, 3, 4, 5, 2])) bad('回放：排序被破坏 ' + JSON.stringify(enriched.map(x => x.id)));
else ok('回放：按日期升序分层');

/* 执行回放：一次性意图消费 */
function intentFn(dutyJs) {
  const start = dutyJs.indexOf('const speechIntent = app.globalData && app.globalData.speechIntent;');
  const end = dutyJs.indexOf('// 按当前分段上报', start);
  if (start < 0 || end < 0) return null;
  const body = stripJs(dutyJs.slice(start, end)).replace(/this\./g, 'self.');
  return new Function('app', 'self', body + '\nreturn self.__calls;');
}
function runIntent(fn, intent) {
  const calls = { setData: [], week: [], speech: 0 };
  const app = { globalData: { speechIntent: intent, totalWeeks: 18 } };
  const self = {
    data: { totalWeeks: 18, week: 3, viewMode: 'duty' },
    __calls: calls,
    setData(p) { calls.setData.push(p); Object.assign(this.data, p); },
    onWeekChange(e) { calls.week.push(e.detail.week); this._applyWeek(e.detail.week); },
    _applyWeek(w) { this.data.week = w; this._weekManual = true; },
    loadSpeech() { calls.speech++; }
  };
  fn(app, self);
  return { calls, cleared: app.globalData.speechIntent === null, self };
}
const dutySrc = read('miniprogram/pages/duty/index.js');
const IF = intentFn(dutySrc);
if (!IF) bad('意图回放：抽不到消费段');
else {
  const a = runIntent(IF, { viewMode: 'speech', week: 7 });
  if (!a.cleared || a.self.data.viewMode !== 'speech' || !eq(a.calls.week, [7])) {
    bad('意图回放：有效演讲意图未正确消费 ' + JSON.stringify(a.calls));
  } else ok('意图回放：切演讲 + 定位第 7 周 + 立即清空');
  const b = runIntent(IF, { viewMode: 'speech', week: 99 });
  if (!b.cleared || b.calls.week.length || b.calls.speech !== 1) {
    bad('意图回放：超范围周次应只切视图并补拉 ' + JSON.stringify(b.calls));
  } else ok('意图回放：超范围周次不误跳');
  const c = runIntent(IF, null);
  if (c.calls.setData.length || c.calls.week.length || c.calls.speech) bad('意图回放：无意图不应有副作用');
  else ok('意图回放：无意图零副作用');
  // 一次性：同一 app 第二次 onShow 不得再强切
  const app = { globalData: { speechIntent: { viewMode: 'speech', week: 7 }, totalWeeks: 18 } };
  let weekCalls = 0, speechCalls = 0;
  const self = {
    data: { totalWeeks: 18, week: 3, viewMode: 'speech' }, __calls: { setData: [], week: [], speech: 0 },
    setData(p) { Object.assign(this.data, p); },
    onWeekChange() { weekCalls++; }, _applyWeek() {},
    loadSpeech() { speechCalls++; }
  };
  IF(app, self);
  IF(app, self);
  if (app.globalData.speechIntent !== null || weekCalls !== 1 || speechCalls !== 0) {
    bad('意图回放：二次 onShow 残留强切 week=' + weekCalls + ' speech=' + speechCalls);
  } else ok('意图回放：一次性消费，切走再回不重切');
}

/* 基线 + 变异 */
const base = {
  homeWxml: stripWxml(read('miniprogram/pages/home/index.wxml')),
  homeJs: stripJs(read('miniprogram/pages/home/index.js')),
  homeCss: read('miniprogram/pages/home/index.wxss'),
  dutyJs: read('miniprogram/pages/duty/index.js'),
  classinfoJs: stripJs(read('miniprogram/pages/classinfo/index.js')),
  util: stripJs(read('miniprogram/utils/countdown-proximity.js'))
};
const errors = judge(base);
if (errors.length) { bad('基线校验未通过：'); errors.forEach(e => console.log('    - ' + e)); }
else ok('基线全通过');

const MUT = [
  { name: 'hero-speech 改冒泡', file: 'homeWxml', from: 'catchtap="onHeroSpeech" data-date="{{mySpeech[0].date}}"', to: 'bindtap="onHeroSpeech" data-date="{{mySpeech[0].date}}"' },
  { name: '提醒条改冒泡', file: 'homeWxml', from: 'class="cd-remind" catchtap="onCountdownRemind"', to: 'class="cd-remind" bindtap="onCountdownRemind"' },
  { name: '提醒条误占 st 档位', file: 'homeWxml', from: 'class="cd-remind" catchtap', to: 'class="cd-remind st-item st-6" catchtap' },
  { name: '失败不回滚意图', file: 'homeJs', from: 'globalData.speechIntent = null;\n        wx.showToast', to: 'wx.showToast' },
  { name: '首页绕过缓存拉倒数日', file: 'homeJs', from: "api.countdownList({}, { toast: false })", to: "api.countdownList({}, { toast: false, cache: false })" },
  { name: '辅导员边界移除', file: 'homeJs', from: "p.groupTag === 'X' || this.data.isCounselor", to: 'false' },
  { name: '值日页读后不清空', file: 'dutyJs', from: 'app.globalData.speechIntent = null;', to: '// cleared' },
  { name: '值日页不走切周链', file: 'dutyJs', from: 'this.onWeekChange({ detail: { week: targetWeek } });', to: 'this.setData({ week: targetWeek });' },
  { name: 'classinfo 不复用真源', file: 'classinfoJs', from: 'countdownProximity.enrichCountdowns(list, new Date())', to: 'list' },
  { name: '共享真源 7 天放宽', file: 'util', from: 'near: diff >= 0 && diff <= 7', to: 'near: diff >= 0' },
  { name: 'home 用默认开学日算周', file: 'homeJs', from: 'tt.weekOfDate(date, cfg.termStart)', to: 'tt.weekOfDate(date)' },
  { name: 'home 倒数日去代次守卫', file: 'homeJs', from: 'if (seq !== this._cdSeq) return;', to: '' },
  { name: '意图消费不锁手动周', file: 'dutyJs', from: 'if (validWeek) this._weekManual = true;', to: '' },
  { name: 'loadSpeech 去代次守卫', file: 'dutyJs', from: 'if (seq !== this._speechReqSeq) return;', to: '' }
];
MUT.forEach((mu) => {
  const next = Object.assign({}, base);
  next[mu.file] = base[mu.file].replace(mu.from, mu.to);
  if (next[mu.file] === base[mu.file]) { bad('变异「' + mu.name + '」锚点没命中'); return; }
  const errs = judge(next);
  if (errs.length) ok('变异被抓：' + mu.name);
  else bad('变异「' + mu.name + '」没被抓（门禁假绿）');
});

// 回放级变异：不清空意图时，二次 onShow 必须能被抓（此处直接验证清空语句在位）
const mutDuty = read('miniprogram/pages/duty/index.js').replace('app.globalData.speechIntent = null;', 'void 0;');
const MF = intentFn(mutDuty);
if (!MF) bad('意图回放变异抽不到消费段');
else {
  const app = { globalData: { speechIntent: { viewMode: 'speech', week: 7 }, totalWeeks: 18 } };
  const self = {
    data: { totalWeeks: 18, week: 3, viewMode: 'duty' }, __calls: { setData: [], week: [], speech: 0 },
    setData(p) { Object.assign(this.data, p); }, onWeekChange() {}, _applyWeek() {}, loadSpeech() {}
  };
  MF(app, self);
  if (app.globalData.speechIntent) ok('回放变异被抓：不清空则意图残留');
  else bad('回放变异没被抓');
}

console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 全部通过（基线 + 倒数日回放 + 意图回放 + ' + MUT.length + ' 组静态变异 + 1 组回放变异）'));
process.exit(failed ? 1 : 0);
