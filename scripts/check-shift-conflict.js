#!/usr/bin/env node
/**
 * 课表调课 / 选修冲突实时软提示门禁（2026-12-10 方案二）
 * ============================================================
 * 静态：单一纯函数服务调课与建课两处、排除自身、同组/全班硬冲突 vs 异组错峰、
 *       多周按周聚合、就地软提示不弹窗不阻断、无 onSwipeStart / 滚动锁变动。
 * 行为：真编译 utils/shift-conflict.js 与 data/timetable.js（wx 桩），回放
 *       单周 / 多周 / 跨周、自身排除、个人选修区间周次、异组错峰、空闲态。
 * 变异：改坏任一关键锚点必须翻红（M2 假绿防护）。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const P = {
  util: 'miniprogram/utils/shift-conflict.js',
  js: 'miniprogram/pages/timetable/index.js',
  wxml: 'miniprogram/pages/timetable/index.wxml',
  wxss: 'miniprogram/pages/timetable/index.wxss',
  data: 'miniprogram/data/timetable.js'
};
const load = () => { const o = {}; Object.keys(P).forEach((k) => { o[k] = read(P[k]); }); return o; };

/** 按真实缩进抽方法体（M2：锚点唯一 + 方法体精确）；抽不到返回 null */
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

function compileModule(src) {
  const mod = { exports: {} };
  const wxStub = { getStorageSync: () => null, setStorageSync: () => {}, removeStorageSync: () => {}, getSystemInfoSync: () => ({}) };
  new Function('module', 'exports', 'wx', src)(mod, mod.exports, wxStub);
  return mod.exports;
}

function fails(S) {
  const out = [];
  const ck = (c, m) => { if (!c) out.push(m); };
  const util = compileModule(S.util);
  const tt = compileModule(S.data);
  const hint = util.shiftConflictHint;

  /* ---- 单一真源（静态） ---- */
  ck(/require\('..\/..\/utils\/shift-conflict'\)/.test(S.js), '课表页复用冲突纯函数单一真源');
  ck(/return \(!a \|\| !b \|\| a === b\) \? 'hard' : 'stagger';/.test(S.util), '同组/全班撞课、异组错峰判据');
  ck(/if \(!c \|\| c\.movedOut \|\| c\.isHoliday\) return;/.test(S.util), '调出课与假期课不误报');
  ck(/if \(sid && Number\(c\.sessionId\) === sid\) return;/.test(S.util), '编辑课程排除自身 sessionId');
  ck(/if \(pid && id === pid\) return;/.test(S.util), '编辑选修排除自身 ID');
  ck(/o\.matchesWeeks\(e\.weeks \|\| '', wk\)/.test(S.util), '个人选修按同源 matchesWeeks 判周次');
  ck(/byName\[key\]\.weeks\.indexOf\(wk\) < 0/.test(S.util), '多周按周聚合冲突周次');
  ck(/formHint: null/.test(S.js) && /shiftHint: null/.test(S.js), '提示态只在页内 data');

  const formSync = (S.js.match(/_syncFormHint\(\)/g) || []).length;
  const shiftSync = (S.js.match(/_syncShiftHint\(\)/g) || []).length;
  ck(formSync === 7, '表单打开/分组/分组切换/周次/快捷各处都重算提示（含定义共 7 处）');
  // 2026-12-17：临时教室输入 / 仅换教室开关也即时重算提示，12 → 14 处
  ck(shiftSync === 14, '调课打开/切页签/选课/方式/日子/节次/周次/分组/长按/快捷/教室/仅换教室都重算提示（含定义共 14 处）');
  ck((S.js.match(/shiftConflict\.shiftConflictHint\(\{/g) || []).length === 2, '调课与建课都调用同一纯函数');
  ck((S.js.match(/coursesByWeek\[wk\] = tt\.sessionsOfWeek\(wk\)/g) || []).length === 2,
    '两处都消费 sessionsOfWeek 同源数据');
  const syncBodies = ['_syncFormHint', '_syncShiftHint']
    .map((n) => { const m = new RegExp('\\b' + n + '\\([^)]*\\)\\s*\\{').exec(S.js); return m ? S.js.slice(m.index, m.index + 1400) : ''; })
    .join('\n');
  ck(!/showModal|showActionSheet|formShow: true|shiftShow: true|wx\.setStorage/.test(syncBodies),
    '软提示绝不弹窗、不改弹层开关、不落缓存');
  ck(!/onSwipeStart/.test(S.wxml), '课表页不挂切周手势');
  ck(/<view wx:if="\{\{formHint && formHint\.text\}\}" class="cf-hint \{\{formHint\.level\}\}">/.test(S.wxml)
    && /\{\{formHint\.label\}\}/.test(S.wxml), '表单就地提示条接线');
  ck(/wx:if="\{\{shiftKind === 'MOVE' && !shiftRoomOnly && shiftHint && shiftHint\.text\}\}" class="cf-hint \{\{shiftHint\.level\}\}"/.test(S.wxml)
    && /\{\{shiftHint\.label\}\}/.test(S.wxml), '调课就地提示条接线（仅 MOVE 且非仅换教室）');
  ck(/\.cf-hint\.hard/.test(S.wxss) && /\.cf-hint\.stagger/.test(S.wxss)
    && /var\(--warning-bg\)/.test(S.wxss) && /var\(--danger-bg\)/.test(S.wxss),
    '提示条语义色走主题令牌（深浅色可读）');

  /* ---- 行为回放（真纯函数 + 真 matchesWeeks） ---- */
  const base = (extra) => Object.assign({
    weeks: [3], dayOfWeek: 1, period: 1, groupScope: 'A',
    excludeSid: 0, excludePid: 0, coursesByWeek: {}, electives: [], matchesWeeks: tt.matchesWeeks
  }, extra || {});
  const course = (o) => Object.assign({ sessionId: 2, name: '高等数学', dayOfWeek: 1, period: 1, groupScope: 'A' }, o || {});

  let r = hint(base({ coursesByWeek: { 3: [course()] } }));
  ck(r.level === 'hard' && /高等数学/.test(r.text) && /第3周/.test(r.text), '同组同节判硬冲突并给出课名周次');
  ck(r.label === '撞课提醒' && /仍可正常保存/.test(r.text), '硬提示带标签且明确不阻断保存');
  r = hint(base({ coursesByWeek: { 3: [course({ groupScope: 'B' })] } }));
  ck(r.level === 'stagger' && /错峰/.test(r.text) && !/撞课/.test(r.text), 'A/B 异组同节只提示错峰');
  r = hint(base({ groupScope: null, coursesByWeek: { 3: [course({ groupScope: 'B' })] } }));
  ck(r.level === 'hard', '全班课撞 B 组课判硬冲突');
  r = hint(base({ coursesByWeek: { 3: [course({ sessionId: 7 })] }, excludeSid: 7 }));
  ck(r.level === 'ok' && /空闲/.test(r.text), '编辑自身课次不误报');
  r = hint(base({
    coursesByWeek: { 3: [course({ movedOut: true }), course({ isHoliday: true, name: '假期课' })] }
  }));
  ck(r.level === 'ok', '调出课与假期课不进冲突');

  const elective = { id: 9, pid: 9, name: '电影赏析', dayOfWeek: 1, period: 1, weeks: '6-13', groupScope: 'A' };
  r = hint(base({ weeks: [3], electives: [elective] }));
  ck(r.level === 'ok', '区间周次 6-13 在第 3 周不误报');
  r = hint(base({ weeks: [8], electives: [elective] }));
  ck(r.level === 'hard' && /电影赏析/.test(r.text), '区间周次 6-13 在第 8 周命中选修冲突');
  r = hint(base({ weeks: [8], electives: [elective], excludePid: 9 }));
  ck(r.level === 'ok', '编辑自身选修不误报');

  r = hint(base({
    weeks: [3, 4],
    coursesByWeek: {
      3: [course({ name: '微课', groupScope: 'A' })],
      4: [course({ sessionId: 5, name: '音乐', groupScope: null })]
    }
  }));
  ck(/微课/.test(r.text) && /第3周/.test(r.text) && /音乐/.test(r.text) && /第4周/.test(r.text),
    '多周聚合提示不同周次与课程名');

  /* ---- 2026-12-11 四处 Bug 修复锚点（静态，锁具体实现） ---- */
  const openBody = methodBody(S.js, '_openElectiveForm') || '';
  const syncFormBody = methodBody(S.js, '_syncFormHint') || '';
  const shiftTabBody = methodBody(S.js, 'onShiftTab') || '';
  const groupBody = methodBody(S.js, '_electiveGroupOf') || '';
  ck(groupBody.indexOf('tag = p ? p.groupTag : profile.groupTag') >= 0,
    '选修归属组唯一真源：编辑优先课 groupTag，新增取本人 profile 组别');
  ck(openBody.indexOf('groupScope: this._electiveGroupOf(p)') >= 0,
    '选修表单初值走真实组别，不再写死 A 组');
  ck(syncFormBody.indexOf('this._electiveGroupOf(') >= 0,
    '选修实时提示走同源组别兜底，与表单初值同口径');
  ck(/this\.setData\(\{ shiftTab: key \}, \(\) => \{[\s\S]{0,120}_syncShiftHint\(\)/.test(shiftTabBody),
    '切「本周 / 多周次」页签后即时重算提示');
  ck(S.js.indexOf('if (pick > 0 && pick !== Number(this.data.week)) excludeSid = 0;') >= 0,
    '跨周调课不排除目标周同课次原有常规课');

  /* ---- 2026-12-11 行为回放（真 handler 体 + 真纯函数） ---- */
  // 归属组纯函数：编辑优先课 groupTag，新增取 profile，仅 A/B 有效
  const groupOf = (profileTag) => {
    const getApp = () => ({ globalData: { profile: { groupTag: profileTag } } });
    const obj = new Function('getApp', 'return {_electiveGroupOf(p){' + groupBody + '\n}};')(getApp);
    return obj._electiveGroupOf;
  };
  ck(groupOf('B')(null) === 'B', 'B 组同学新增选修按本人真实 B 组取组');
  ck(groupOf('A')(null) === 'A', 'A 组同学新增选修按本人真实 A 组取组');
  ck(groupOf('X')(null) === null && groupOf('')(null) === null, '无分组 / 教职工新增选修不误当 A 组');
  ck(groupOf('A')({ groupTag: 'B' }) === 'B', '编辑选修优先该课既有 B 组');
  ck(groupOf('A')({ groupTag: '' }) === null, '编辑无分组旧选修不误当 A 组');

  const openElective = (profileTag, p) => {
    const self = Object.assign({
      data: {}, setData(o) { Object.assign(this.data, o); },
      _syncFormHint() {}, _syncWeekBtns() {}
    }, { _electiveGroupOf: groupOf(profileTag) });
    new Function('return function(p){' + openBody + '\n};')().call(self, p);
    return self.data.form;
  };
  const pB = [{ id: 9, name: '电影赏析', groupTag: 'B', dayOfWeek: 1, period: 1, weeks: [8] }];
  const fEditB = openElective('A', pB[0]);
  ck(fEditB.groupScope === 'B', '编辑 B 组选修表单组别名不再是写死 A');
  ck(openElective('X', null).groupScope === null, '无分组用户新增选修表单组别名留空');

  // B 组选修撞 B 组课判 hard、撞 A 组课判 stagger（真 _syncFormHint 体 + 真纯函数）
  const formHintArgs = (profileTag, form, personal) => {
    const self = Object.assign({
      data: { formShow: true, form, formMode: 'elective', week: 8 },
      _personal: personal,
      _electiveGroupOf: groupOf(profileTag),
      _personalToCell(p) {
        return { pid: Number(p.id), key: 'p' + Number(p.id), name: p.name, sessionId: 0,
          dayOfWeek: 1, period: 1, weeks: '8', groupScope: (p.groupTag === 'A' || p.groupTag === 'B') ? p.groupTag : null };
      },
      setData(o) { Object.assign(this.data, o); }
    });
    let args = null;
    const run = new Function('tt', 'shiftConflict', 'return function(){' + syncFormBody + '\n};')
      (tt, { shiftConflictHint(o) { args = o; return { level: 'ok', text: 'OK', label: 'x' }; } });
    run.call(self);
    return args;
  };
  let fa = formHintArgs('A', fEditB, pB);
  fa.coursesByWeek = { 8: [course({ groupScope: 'B' })] };
  let hr = hint(Object.assign({}, fa, { matchesWeeks: tt.matchesWeeks }));
  ck(fa.groupScope === 'B' && hr.level === 'hard', 'B 组选修撞 B 组课判硬冲突');
  fa = formHintArgs('A', fEditB, pB);
  fa.coursesByWeek = { 8: [course({ groupScope: 'A' })] };
  hr = hint(Object.assign({}, fa, { matchesWeeks: tt.matchesWeeks }));
  ck(hr.level === 'stagger', 'B 组选修撞 A 组课只提示错峰');

  // onShiftTab 切页签即时重算提示，list / ai 分支保留原行为
  const runTab = new Function('return function(e){' + shiftTabBody + '\n};')();
  const tabSelf = { data: {}, calls: [], setData(o, cb) { Object.assign(this.data, o); if (cb) cb(); },
    _loadShiftItems() { this.calls.push('list'); }, _loadAiPrompt() { this.calls.push('ai'); },
    _syncShiftHint() { this.calls.push('hint'); } };
  runTab.call(tabSelf, { detail: { key: 'week' } });
  ck(tabSelf.data.shiftTab === 'week' && tabSelf.calls.indexOf('hint') >= 0, '切到本周页签即时重算提示');
  tabSelf.calls = [];
  runTab.call(tabSelf, { detail: { key: 'multi' } });
  ck(tabSelf.calls.indexOf('hint') >= 0, '切到多周次页签即时重算提示');
  tabSelf.calls = [];
  runTab.call(tabSelf, { detail: { key: 'list' } });
  ck(tabSelf.calls.indexOf('hint') < 0 && tabSelf.calls.indexOf('list') >= 0,
    '切到列表页签保留原加载、不误算提示');

  // 跨周补课：目标周同课次原格仍判 hard；同周 / 多周仍排除自身
  const shiftArgs = (state, session) => {
    const body = methodBody(S.js, '_syncShiftHint') || '';
    let args = null;
    const self = Object.assign({ data: state, _targetSession() { return session; },
      setData(o) { Object.assign(this.data, o); } });
    new Function('tt', 'shiftConflict', 'return function(){' + body + '\n};')
      (tt, { shiftConflictHint(o) { args = o; return { level: 'ok', text: 'OK', label: 'x' }; } }).call(self);
    return args;
  };
  const sess = course({ sessionId: 2 });
  const crossState = { week: 3, shiftTab: 'week', shiftToWeekIndex: 5, shiftKind: 'MOVE', shiftToDay: 1, shiftToPeriod: 1 };
  let sa = shiftArgs(crossState, sess);
  ck(sa.excludeSid === 0 && sa.weeks[0] === 5, '跨周补课不排除目标周原有常规课');
  sa.coursesByWeek = { 5: [course({ sessionId: 2, name: '高等数学', groupScope: 'A' })] };
  hr = hint(Object.assign({}, sa, { matchesWeeks: tt.matchesWeeks }));
  ck(hr.level === 'hard' && /高等数学/.test(hr.text), '跨周补到目标周同课次原格判硬冲突');
  sa = shiftArgs({ week: 3, shiftTab: 'week', shiftToWeekIndex: 0, shiftKind: 'MOVE', shiftToDay: 1, shiftToPeriod: 1 }, sess);
  ck(sa.excludeSid === 2, '本周调课仍排除自身课次');
  sa = shiftArgs({ week: 3, shiftTab: 'week', shiftToWeekIndex: 3, shiftKind: 'MOVE', shiftToDay: 1, shiftToPeriod: 1 }, sess);
  ck(sa.excludeSid === 2, '目标周等于当前周按同周处理、仍排除自身');
  sa = shiftArgs({ week: 3, shiftTab: 'multi', shiftWeeks: [4, 5], shiftKind: 'MOVE', shiftToDay: 1, shiftToPeriod: 1 }, sess);
  ck(sa.excludeSid === 2 && sa.weeks.length === 2, '多周调课仍排除自身课次');

  return out;
}

const base = fails(load());
if (base.length) {
  base.forEach((p) => console.log('FAIL  ' + p));
  console.log('基础判据：失败 ' + base.length + ' 项');
}

const M = [
  { name: '同组判据被放宽', patch: { util: (s) => s.replace("return (!a || !b || a === b) ? 'hard' : 'stagger';", "return (a && b && a === b) ? 'hard' : 'stagger';") }, judge: /硬冲突|撞课|异组/ },
  { name: '不再排除自身课次', patch: { util: (s) => s.replace('if (sid && Number(c.sessionId) === sid) return;', '') }, judge: /自身 sessionId|自身课次/ },
  { name: '不再排除自身选修', patch: { util: (s) => s.replace('if (pid && id === pid) return;', '') }, judge: /自身 ID|自身选修/ },
  { name: '调出课也参与冲突', patch: { util: (s) => s.replace('if (!c || c.movedOut || c.isHoliday) return;', 'if (!c) return;') }, judge: /调出课|假期课/ },
  { name: '选修周次不再解析区间', patch: { util: (s) => s.replace("if (typeof o.matchesWeeks === 'function' && !o.matchesWeeks(e.weeks || '', wk)) return;", '') }, judge: /区间周次|matchesWeeks/ },
  { name: '周次文案不再显示周号', patch: { util: (s) => s.replace("('第' + n + '周')", "('周' + n)") }, judge: /第3周|第4周|周次/ },
  { name: '表单提示条文案源被改', patch: { wxml: (s) => s.replace('{{formHint.label}}', '{{formHint.text}}') }, judge: /就地提示条|label|文案/ },
  { name: '少一处调课重算入口', patch: { js: (s) => s.replace('this.setData({ shiftToPeriod: Number(e.currentTarget.dataset.value) }, () => this._syncShiftHint());', 'this.setData({ shiftToPeriod: Number(e.currentTarget.dataset.value) });') }, judge: /14 处|重算提示/ },
  { name: '选修表单组别又写死 A', patch: { js: (s) => s.replace('groupScope: this._electiveGroupOf(p),', "groupScope: 'A',") }, judge: /写死 A|真实 B 组|表单初值/ },
  { name: '选修实时提示不走同源组别兜底', patch: { js: (s) => s.replace('this._electiveGroupOf((this._personal || []).find(x => Number(x.id) === Number(f.electiveId)) || null)', 'f.groupScope') }, judge: /同源|真实 B 组|错峰/ },
  { name: '切调课页签漏刷提示', patch: { js: (s) => s.replace("this.setData({ shiftTab: key }, () => {\n      if (key === 'week' || key === 'multi') this._syncShiftHint();\n    });", 'this.setData({ shiftTab: key });') }, judge: /页签|重算提示/ },
  { name: '跨周调课仍排除自身课次', patch: { js: (s) => s.replace('if (pick > 0 && pick !== Number(this.data.week)) excludeSid = 0;', 'if (false) excludeSid = 0;') }, judge: /跨周|排除自身|目标周/ }
];
let caught = 0;
M.forEach((m) => {
  const S = load();
  Object.keys(m.patch).forEach((k) => { S[k] = m.patch[k](S[k]); });
  const b = fails(S);
  if (b.length > base.length && b.some((p) => m.judge.test(p))) { caught += 1; console.log('  ✓ 抓到 → ' + m.name); }
  else console.log('  ✗ 没抓到 → ' + m.name + '（' + b.length + ' vs ' + base.length + '）');
});

console.log('通过=' + (base.length ? 0 : 1) + ' 失败=' + base.length + ' 变异=' + caught + '/' + M.length);
process.exit(base.length || caught !== M.length ? 1 : 0);
