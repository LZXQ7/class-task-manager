#!/usr/bin/env node
/**
 * 门禁：排班看板按人查排与芯片高亮（2026-12-21 · card#1035 方案3 + 独立验收退回就地整改）
 * ============================================================
 * 静态锁住：纯函数单一真源（复用 member-search 姓名/序号口径、不污染 daysRaw、
 *   课次级收窄保留完整 members、Set(hits) 二元 matched 标记、人次/场次/hasKw 派生）、
 *   board.initData 统一初始化（含 personHasKw）、manual/speech 双页同源调用、
 *   与 onlyUnfilled 互斥（纯空格不误关）、切周复位、personHasKw 驱动计数条/专属空态、
 *   清空按钮保持判 personKw、catchtap 清空、主题令牌深浅色可读。
 * 行为回放：真跑 filterBoardByPerson（姓名/序号/查无此人/空词/纯空格/同场搭档保留/
 *   countText·full 不被篡改/仅命中 matched:true），真跑 openPicker 筛选态同场搭档
 *   disabled + 标「已在此课次/场次」，真跑两页 _applyView / onPersonKw / onPersonClear /
 *   onToggleUnfilled / _applyWeek 状态流。
 * 变异自证：改坏任一关键锚点必须翻红（M1/M2/M5），断言只增不减。
 * 用法：node scripts/check-board-person-filter.js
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
  fn: 'miniprogram/pkg-manage/utils/schedule-gaps.js',
  core: 'miniprogram/pkg-manage/utils/schedule-board-core.js',
  search: 'miniprogram/utils/member-search.js',
  mJs: 'miniprogram/pkg-manage/manual/index.js',
  mWxml: 'miniprogram/pkg-manage/manual/index.wxml',
  mWxss: 'miniprogram/pkg-manage/manual/index.wxss',
  sJs: 'miniprogram/pkg-manage/speech/index.js',
  sWxml: 'miniprogram/pkg-manage/speech/index.wxml',
  sWxss: 'miniprogram/pkg-manage/speech/index.wxss'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function loadModule(code, requireStub, filename) {
  const box = { module: { exports: {} }, exports: {}, console, require: requireStub };
  box.exports = box.module.exports;
  vm.runInNewContext(code, box, { filename: filename });
  return box.module.exports;
}
function methodBody(src, name) {
  const m = src.match(new RegExp(name + '\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n  \\}'));
  return m ? m[1] : '';
}
function sampleDays() {
  return [
    { date: '2026-12-21', weekday: 1, sessions: [
      { sessionId: 11, dutyCount: 2, countText: '2/2', full: true, members: [
        { name: '张三', seq: 3, memberId: 1, dutyId: 101, id: 201 },
        { name: '李四', seq: 4, memberId: 2, dutyId: 102, id: 202 }
      ] },
      { sessionId: 12, dutyCount: 2, members: [{ name: '王五', seq: 5, memberId: 3, dutyId: 103, id: 203 }] }
    ] },
    { date: '2026-12-22', weekday: 2, sessions: [
      { sessionId: 13, dutyCount: 1, members: [{ name: '张三', seq: 3, memberId: 1, dutyId: 104, id: 201 }] }
    ] }
  ];
}

function judge(S) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const fn = stripJs(S.fn);
  const core = stripJs(S.core);
  const mJs = stripJs(S.mJs);
  const sJs = stripJs(S.sJs);
  const mWxml = stripWxml(S.mWxml);
  const sWxml = stripWxml(S.sWxml);

  // ---- 纯函数单一真源 ----
  p(S.fn.indexOf('function filterBoardByPerson(') >= 0 && /module\.exports\s*=\s*\{[^}]*filterBoardByPerson/.test(S.fn),
    'schedule-gaps 未导出 filterBoardByPerson');
  p(S.fn.indexOf("require('../../utils/member-search')") >= 0 && fn.indexOf('memberSearch.displayMembers(') >= 0,
    '按人过滤未复用 member-search 姓名/序号单一真源');
  p(fn.indexOf("const key = String(kw == null ? '' : kw).trim();") >= 0 && fn.indexOf('if (!key) return') >= 0,
    '空关键词未走原样返回分支');
  p(fn.indexOf('matchCount += hits.length') >= 0 &&
    fn.indexOf('sessionCount += 1') >= 0 && fn.indexOf('hasKw: true') >= 0,
    '人次／场次／hasKw 派生不齐全');
  p(fn.indexOf('const hitSet = new Set(hits);') >= 0 && fn.indexOf('matched: hitSet.has(m)') >= 0,
    '未用 Set(hits) 二元标记 matched（同场搭档被裁剪风险）');
  p(fn.indexOf('const members = s.members || [];') >= 0 &&
    fn.indexOf('members.map((m) => Object.assign({}, m, { matched: hitSet.has(m) }))') >= 0,
    '未保留命中课次内完整 members 副本');
  p(!/\b(wx\.|setStorage|getStorage|api\.|getApp\()/.test(fn), '纯函数引入运行时依赖');
  p(fn.indexOf('Object.assign({}, s,') >= 0 && fn.indexOf('Object.assign({}, d,') >= 0 &&
    fn.indexOf('Object.assign({}, m,') >= 0, '未返回全新展示副本（恐污染 daysRaw）');

  // ---- 共享初始态 ----
  p(core.indexOf("personKw: ''") >= 0 && core.indexOf('personHasKw: false') >= 0 &&
    core.indexOf('personMatchCount: 0') >= 0 && core.indexOf('personSessionCount: 0') >= 0,
    'board.initData 未统一初始化按人查排态（缺 personHasKw）');

  // ---- 双页同源 JS ----
  [['manual', mJs], ['speech', sJs]].forEach(([tag, js]) => {
    p(js.indexOf('gaps.filterBoardByPerson(shown, this.data.personKw)') >= 0,
      tag + ' 页 _applyView 未同源调用按人过滤');
    p(js.indexOf('personHasKw: person.hasKw') >= 0 &&
      js.indexOf('personMatchCount: person.matchCount') >= 0 &&
      js.indexOf('personSessionCount: person.sessionCount') >= 0, tag + ' 页未写回命中计数/personHasKw');
    const view = methodBody(js, '_applyView');
    p(view.indexOf('filterBoardByPerson') >= 0 && !/\bdaysRaw\s*:/.test(view) &&
      !/this\.data\.daysRaw\s*=/.test(view), tag + ' 页 _applyView 不应写回 daysRaw');
    const toggle = methodBody(js, 'onToggleUnfilled');
    p(toggle.indexOf('onlyUnfilled: true') >= 0 && toggle.indexOf("personKw: ''") >= 0 &&
      toggle.indexOf('personHasKw: false') >= 0 && toggle.indexOf('personMatchCount: 0') >= 0,
      tag + ' 页开启只看未满未清查人态');
    const kw = methodBody(js, 'onPersonKw');
    p(kw.indexOf('kw.trim()') >= 0 && kw.indexOf('personKw: kw') >= 0 &&
      kw.indexOf('onlyUnfilled: false') >= 0,
      tag + ' 页输入查人关键词未 trim 判空/未关只看未满');
    const clear = methodBody(js, 'onPersonClear');
    p(clear.indexOf("personKw: ''") >= 0 && clear.indexOf('personHasKw: false') >= 0 &&
      clear.indexOf('personMatchCount: 0') >= 0 && clear.indexOf('_applyView') >= 0,
      tag + ' 页清空未复位并重算');
    const week = methodBody(js, '_applyWeek');
    p(week.indexOf("personKw: ''") >= 0 && week.indexOf('personHasKw: false') >= 0 &&
      week.indexOf('personMatchCount: 0') >= 0 && week.indexOf('personSessionCount: 0') >= 0,
      tag + ' 页切周未清空查人态');
  });

  // ---- 双页 WXML / WXSS ----
  [['manual', mWxml, S.mWxss], ['speech', sWxml, S.sWxss]].forEach(([tag, wxml, wxss]) => {
    p(wxml.indexOf('class="ms-person"') >= 0 && wxml.indexOf('placeholder="查已排同学（姓名/序号）"') >= 0 &&
      wxml.indexOf('bindinput="onPersonKw"') >= 0, tag + ' 页缺按人查排输入栏');
    p(wxml.indexOf('wx:if="{{personHasKw}}" class="ms-person-count"') >= 0 &&
      wxml.indexOf('命中 {{personMatchCount}} 人次 / {{personSessionCount}} 场') >= 0,
      tag + ' 页命中计数条未改判 personHasKw');
    p(wxml.indexOf('wx:if="{{personKw}}" data-pressable class="ms-person-clear"') >= 0 &&
      wxml.indexOf('catchtap="onPersonClear"') >= 0,
      tag + ' 页清空按钮须保持判 personKw 以清除空格');
    p(wxml.indexOf('class="ms-chip {{m.matched ? \'matched\' : \'\'}}"') >= 0,
      tag + ' 页命中成员芯片未加高亮类');
    p(wxml.indexOf('personHasKw && daysRaw.length && !days.length') >= 0 &&
      wxml.indexOf('本周未安排该同学') >= 0, tag + ' 页查人专属空态未改判 personHasKw');
    p(wxml.indexOf('wx:if="{{!loading && !failed && daysRaw.length}}" class="ms-bar"') >= 0,
      tag + ' 页底栏未改判 daysRaw.length');
    p(wxss.indexOf('.ms-person-input') >= 0 && wxss.indexOf('.ms-person-clear') >= 0 &&
      wxss.indexOf('.ms-chip.matched') >= 0 && wxss.indexOf('var(--brand-light)') >= 0 &&
      wxss.indexOf('var(--fill-soft)') >= 0 && wxss.indexOf('var(--line-1)') >= 0,
      tag + ' 页 WXSS 缺高亮样式或主题令牌');
  });

  // ---- 行为回放：真跑纯函数 ----
  const searchMod = loadModule(S.search, () => ({}), 'member-search.js');
  const gapsMod = loadModule(S.fn, (id) => (id.indexOf('member-search') >= 0 ? searchMod : {}), 'schedule-gaps.js');
  const days = sampleDays();
  const before = JSON.stringify(days);
  const byName = gapsMod.filterBoardByPerson(days, '张三');
  p(byName.hasKw === true && byName.matchCount === 2 && byName.sessionCount === 2 &&
    byName.activeDays.length === 2, '按姓名过滤人次/场次错误（应 2 人次 / 2 场）');
  const s11 = byName.activeDays[0].sessions[0];
  p(s11.members.length === 2, '同场未命中搭档被裁掉（应保留完整 2 名成员）');
  p(s11.members.filter((m) => m.matched === true).length === 1 &&
    s11.members[0].matched === true && s11.members[1].matched === false,
    'matched 二元标记错误（仅命中成员 matched:true，未命中搭档 matched:false）');
  p(s11.countText === '2/2' && s11.full === true, '筛选篡改了 countText/full（应与后端 countText 对齐）');
  p(s11 !== days[0].sessions[0] && s11.members[0] !== days[0].sessions[0].members[0],
    '返回对象非副本（污染风险）');
  const bySeq = gapsMod.filterBoardByPerson(days, '3');
  p(bySeq.matchCount === 2 && bySeq.sessionCount === 2, '按序号过滤失效（应命中 seq=3 两次）');
  const byNone = gapsMod.filterBoardByPerson(days, '不存在的同学');
  p(byNone.hasKw === true && byNone.activeDays.length === 0 && byNone.matchCount === 0 &&
    byNone.sessionCount === 0, '查无此人未返回空展示副本');
  const byEmpty = gapsMod.filterBoardByPerson(days, '   ');
  p(byEmpty.hasKw === false && byEmpty.activeDays.length === 2 && byEmpty.matchCount === 0,
    '空关键词未原样返回整周');
  p(JSON.stringify(days) === before, 'filterBoardByPerson 污染了传入 daysRaw');

  // ---- 行为回放：筛选态 openPicker 同场搭档仍置灰标已在此课次/场次 ----
  function replayOpenPicker(coreSrc, cfg) {
    const utilStub = { weekdayCn: () => '周一', whenText: () => '第1节', toast() {} };
    const boardM = loadModule(coreSrc, (id) => (
      id.indexOf('schedule-gaps') >= 0 ? gapsMod : utilStub
    ), 'schedule-board-core.js');
    const page = {
      data: {
        days: byName.activeDays,
        daysRaw: days,
        roster: [
          { id: 1, name: '张三', seq: 3 },
          { id: 2, name: '李四', seq: 4 },
          { id: 3, name: '王五', seq: 5 }
        ]
      },
      setData(patch) { Object.assign(this.data, patch); }
    };
    boardM.openPicker(page, 'ADD', '2026-12-21', 11, 0, cfg);
    const partner = (page.data.pickerItems || []).find((x) => x.id === 2);
    // openPicker 的置灰原因写进 sub（hintSub 文案），list 里才是 badge
    return !!partner && partner.disabled === true &&
      String(partner.sub || '').indexOf(cfg.inSessionText) >= 0;
  }
  const manualCfg = { memberRowId: 'dutyId', pickerIdKey: 'pickerDutyId', swapRowKey: 'dutyId',
    checkLeave: false, showTestTag: false, inSessionText: '已在此课次',
    swapWhereLabel: () => '', swapTitle: () => '', pickTitle: () => '' };
  const speechCfg = { memberRowId: 'id', pickerIdKey: 'pickerSpeechId', swapRowKey: 'speechId',
    checkLeave: false, showTestTag: false, inSessionText: '已在此场次',
    swapWhereLabel: () => '', swapTitle: () => '', pickTitle: () => '' };
  p(replayOpenPicker(S.core, manualCfg), 'manual 筛选态 openPicker 同场搭档未 disabled/标已在此课次');
  p(replayOpenPicker(S.core, speechCfg), 'speech 筛选态 openPicker 同场搭档未 disabled/标已在此场次');

  // ---- 行为回放：真跑两页状态流 ----
  function replayPage(src, gapsM) {
    const utilStub = {
      weekdayCn: () => '周一', weekdayOfNum: () => 1, md: () => '12/21', whenText: () => '第1节',
      toast() {}, confirm: () => Promise.resolve(true)
    };
    const boardSrc = S.core;
    const boardM = loadModule(boardSrc, (id) => (
      id.indexOf('schedule-gaps') >= 0 ? gapsM : utilStub
    ), 'schedule-board-core.js');
    const apiStub = new Proxy({}, { get: () => () => Promise.resolve({}) });
    const box = {
      module: { exports: {} }, exports: {}, console,
      require: (id) => {
        const seg = String(id).split('/').pop();
        if (id.indexOf('schedule-gaps') >= 0) return gapsM;
        if (id.indexOf('schedule-board-core') >= 0) return boardM;
        if (seg === 'api') return apiStub;
        if (seg === 'util') return utilStub;
        if (seg === 'mem') return { keys: { manual: () => 'k' }, read: () => null, write() {}, invalidateSchedule() {}, clear() {} };
        if (seg === 'swipe') return { cancel() {}, shift() {}, begin() {}, end: () => null };
        if (seg === 'theme') return { rootClass: () => '', mount() {}, unmount() {} };
        return {};
      },
      getApp: () => ({ globalData: {}, track: null }), wx: {},
      Page: (def) => { box.__def = def; }
    };
    vm.runInNewContext(src, box, { filename: 'board-page.js' });
    const def = box.__def;
    const page = { data: Object.assign({}, def.data) };
    Object.keys(def).forEach((k) => { if (k !== 'data') page[k] = def[k]; });
    page.setData = function (patch, cb) { Object.assign(this.data, patch); if (cb) cb(); };
    page.load = function () {};
    return { def, page };
  }
  [['manual', S.mJs], ['speech', S.sJs]].forEach(([tag, src]) => {
    const { def, page } = replayPage(src, gapsMod);
    p(page.data.personKw === '' && page.data.personHasKw === false &&
      page.data.personMatchCount === 0 && page.data.personSessionCount === 0,
      tag + ' 页初始按人态非零');
    page.data.daysRaw = sampleDays();
    def._applyView.call(page);
    p(page.data.days.length === 2 && page.data.personHasKw === false,
      tag + ' 页空关键词应展示整周 2 天且 personHasKw=false');
    def.onPersonKw.call(page, { detail: { value: '张三' } });
    p(page.data.personKw === '张三' && page.data.personHasKw === true &&
      page.data.onlyUnfilled === false && page.data.personMatchCount === 2 &&
      page.data.personSessionCount === 2 && page.data.days.length === 2,
      tag + ' 页输入查人后未收窄/未计数/personHasKw');
    def.onToggleUnfilled.call(page);
    p(page.data.onlyUnfilled === true && page.data.personKw === '' &&
      page.data.personHasKw === false && page.data.personMatchCount === 0,
      tag + ' 页开只看未满未清查人态（互斥失效）');
    // 纯空格在「只看未满」态：不得误关筛选，personHasKw=false，下方仍按只看未满渲染
    def.onPersonKw.call(page, { detail: { value: '   ' } });
    p(page.data.personKw === '   ' && page.data.onlyUnfilled === true &&
      page.data.personHasKw === false, tag + ' 页纯空格误关只看未满/计数矛盾');
    def.onPersonClear.call(page);
    p(page.data.personKw === '' && page.data.personHasKw === false &&
      page.data.personMatchCount === 0, tag + ' 页清空未恢复');
    def.onToggleUnfilled.call(page); // 关只看未满回到整周
    p(page.data.onlyUnfilled === false, tag + ' 前置：只看未满已关闭');
    // 纯空格在普通态：下方整周全量，personHasKw=false（无「命中 0 人次 / 0 场」）
    def.onPersonKw.call(page, { detail: { value: '   ' } });
    p(page.data.personKw === '   ' && page.data.onlyUnfilled === false &&
      page.data.personHasKw === false && page.data.days.length === 2,
      tag + ' 页纯空格下方非整周全量/计数条误显');
    def.onPersonKw.call(page, { detail: { value: '王五' } });
    p(page.data.personKw === '王五' && page.data.onlyUnfilled === false &&
      page.data.personHasKw === true, tag + ' 页非空关键词应关互斥且计数条显');
    def.onPersonClear.call(page);
    def.onPersonKw.call(page, { detail: { value: '张三' } });
    def._applyWeek.call(page, 2);
    p(page.data.week === 2 && page.data.personKw === '' && page.data.personHasKw === false &&
      page.data.personMatchCount === 0, tag + ' 页切周未清空查人态');
  });

  return out;
}

const fails = judge(RAW);
if (fails.length) {
  console.error('[check-board-person-filter] FAIL ' + fails.length + ':');
  fails.forEach((f) => console.error('  - ' + f));
  process.exit(1);
}

function mutate(name, patch) {
  const S = Object.assign({}, RAW);
  patch(S);
  let f;
  try { f = judge(S); } catch (e) { return; }
  if (!f.length) { console.error('[check-board-person-filter] 变异未翻红: ' + name); process.exit(1); }
}
mutate('纯函数导出被改名', (S) => { S.fn = S.fn.replace('function filterBoardByPerson(', 'function _filterBoardByPerson('); });
mutate('纯函数未复用 member-search', (S) => { S.fn = S.fn.replace("require('../../utils/member-search')", "require('../../utils/_none')"); });
mutate('按人过滤退化为不过滤', (S) => { S.fn = S.fn.replace('memberSearch.displayMembers(members, key)', '(members || []).slice()'); });
mutate('同场搭档被裁剪（旧缺陷复现）', (S) => { S.fn = S.fn.replace('members.map((m) => Object.assign({}, m, { matched: hitSet.has(m) }))', 'hits.map((m) => Object.assign({}, m, { matched: true }))'); });
mutate('matched 恒 true（搭档也高亮）', (S) => { S.fn = S.fn.replace('matched: hitSet.has(m)', 'matched: true'); });
mutate('共享初始态删 personKw', (S) => { S.core = S.core.replace("personKw: ''", "personKwX: ''"); });
mutate('共享初始态删 personHasKw', (S) => { S.core = S.core.replace('personHasKw: false', 'personHasKwX: false'); });
mutate('manual 未同源调用', (S) => { S.mJs = S.mJs.replace('gaps.filterBoardByPerson(shown, this.data.personKw)', '{ activeDays: shown, matchCount: 0, sessionCount: 0, hasKw: false }'); });
mutate('双页 personHasKw 未写回', (S) => { S.mJs = S.mJs.split('personHasKw: person.hasKw').join('personHasKwX: person.hasKw'); S.sJs = S.sJs.split('personHasKw: person.hasKw').join('personHasKwX: person.hasKw'); });
mutate('speech 切周不清空', (S) => { S.sJs = S.sJs.replace("this.setData({ week: wk, personKw: '', personHasKw: false, personMatchCount: 0, personSessionCount: 0 });", 'this.setData({ week: wk });'); });
mutate('互斥写路径失效', (S) => { S.mJs = S.mJs.replace("onlyUnfilled: true, personKw: '', personHasKw: false, personMatchCount: 0, personSessionCount: 0", 'onlyUnfilled: true'); });
mutate('纯空格误关互斥', (S) => { S.mJs = S.mJs.replace('kw.trim()', 'true'); S.sJs = S.sJs.replace('kw.trim()', 'true'); });
mutate('manual 底栏回退判 days', (S) => { S.mWxml = S.mWxml.replace('wx:if="{{!loading && !failed && daysRaw.length}}" class="ms-bar"', 'wx:if="{{!loading && !failed && days.length}}" class="ms-bar"'); });
mutate('speech 清空改 bindtap', (S) => { S.sWxml = S.sWxml.replace('catchtap="onPersonClear"', 'bindtap="onPersonClear"'); });
mutate('manual 删查人专属空态', (S) => { S.mWxml = S.mWxml.replace('personHasKw && daysRaw.length && !days.length', 'false'); });
mutate('计数条回退判 personKw', (S) => { S.mWxml = S.mWxml.replace('wx:if="{{personHasKw}}" class="ms-person-count"', 'wx:if="{{personKw}}" class="ms-person-count"'); });
mutate('清空按钮误改判 personHasKw', (S) => { S.sWxml = S.sWxml.replace('wx:if="{{personKw}}" data-pressable class="ms-person-clear"', 'wx:if="{{personHasKw}}" data-pressable class="ms-person-clear"'); });
mutate('speech 芯片高亮样式被删', (S) => { S.sWxss = S.sWxss.split('.ms-chip.matched').join('.ms-chip.xmatched'); });
mutate('openPicker 同场搭档不置灰', (S) => { S.core = S.core.replace('inSession[m.memberId] = true;', 'inSession[m.memberId] = false;'); });

console.log('[check-board-person-filter] PASS — 静态断言 + 双页状态流回放 + 纯函数回放 + openPicker 置灰回放 + 20 组变异自证全绿');
