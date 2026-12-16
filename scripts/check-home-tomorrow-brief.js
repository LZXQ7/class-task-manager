#!/usr/bin/env node
/**
 * 门禁：首页「明日课次」只读详情（2026-12-11 方案2）
 * ============================================================
 * 用户口径：明日课次可点开看详情，但**所有身份**（含班委/超管）一律只读——
 *   绝不进「课堂情况」、不拉名单、不去考勤；个人选修课沿用今日课次守卫，纯展示不弹层。
 *
 * 为什么必须单独守：这条功能坏掉时无报错、无 toast，症状只是「班委点明日课次被带去考勤」
 *   或「选修课点了弹出『全体』误导」。两条 silent lane：
 *     ① JS 分流里加了 canCourseInfo 判断 ⇒ 班委/超管被放进课堂情况；
 *     ② WXML 把 bindtap 绑到 onCourseTap（今日处理器）⇒ 同样绕过只读。
 *
 * 判据：① JS 方法存在且接线；② isPersonal 守卫在最前；③ 不读 canCourseInfo；
 *       ④ 只 setData courseBriefShow，不碰 courseInfoShow；⑤ 五个字段齐全；
 *       ⑥ WXML 绑 onTomorrowCourseTap + data-idx，hover 按 isPersonal 关；
 *       ⑦ 执行回放（真跑方法体）：选修课不弹、班委也只读、字段正确。
 * 变异自证：改坏任一处必须翻红。
 * 用法：node scripts/check-home-tomorrow-brief.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (s) => String(s || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const stripWxml = (s) => String(s || '').replace(/<!--[\s\S]*?-->/g, '');

/** 取 page 方法完整源码（含签名），按两个空格缩进的方法定义定位 */
function methodSrc(src, name) {
  const a = new RegExp('^  ' + name + '\\(', 'm').exec(src);
  if (!a) return '';
  const s = src.indexOf('{', a.index);
  let d = 0;
  for (let i = s; i < src.length; i++) {
    if (src[i] === '{') d++;
    else if (src[i] === '}') { d--; if (d === 0) return src.slice(a.index, i + 1); }
  }
  return '';
}
/** 取方法的内层函数体（不含首尾花括号），供 new Function 回放 */
function methodInner(src, name) {
  const m = methodSrc(src, name);
  if (!m) return '';
  const s = m.indexOf('{');
  return s < 0 ? '' : m.slice(s + 1, m.lastIndexOf('}'));
}

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed += 1; console.log('  ✗ ' + m); };

function judge(S) {
  const out = [];
  const need = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js), wxml = stripWxml(S.wxml);
  const tap = methodSrc(js, 'onTomorrowCourseTap');
  need(!!tap, '缺 onTomorrowCourseTap 方法');
  if (tap) {
    const iPerson = tap.indexOf('s.isPersonal');
    const iSet = tap.indexOf('setData({');
    need(iPerson >= 0 && iSet >= 0 && iPerson < iSet, 'isPersonal 守卫必须在 setData 之前（否则弹层已开）');
    need(/this\.data\.tomorrowSessions/.test(tap), '明日课次必须从 tomorrowSessions 取数（不是今日 sessions）');
    need(/courseBriefShow:\s*true/.test(tap), '未打开只读课次信息弹层 courseBriefShow');
    need(!/courseInfoShow:\s*true/.test(tap), '明日课次不得进「课堂情况」courseInfoShow');
    need(!/canCourseInfo/.test(tap), '不得读 canCourseInfo —— 所有身份一律只读');
    ['name: s.name', 'periodText:', 'teacher: s.teacher', 'room: s.room', 'groupScope: s.groupScope']
      .forEach((k) => need(tap.indexOf(k) >= 0, '只读弹层缺字段映射 ' + k));
  }

  const loops = wxml.match(/<view[^>]*wx:for="\{\{tomorrowSessions\}\}"[^>]*>/g) || [];
  need(loops.length === 1, '明日课次应有且仅有一处渲染分支，实得 ' + loops.length);
  if (loops.length === 1) {
    need(/bindtap="onTomorrowCourseTap"/.test(loops[0]), '明日课次未绑 onTomorrowCourseTap（可能误绑今日 onCourseTap）');
    need(/bindtap="onCourseTap"/.test(loops[0]) === false, '明日课次不得绑今日 onCourseTap');
    need(/data-idx="\{\{ti\}\}"/.test(loops[0]), '明日课次缺 data-idx（点不中具体课次）');
    need(/hover-class="\{\{item\.isPersonal \? '' : 'press-dim'\}\}"/.test(loops[0]),
      '选修课 hover 未关（纯展示行不该给可点反馈）');
  }
  const brief = /<bottom-sheet show="\{\{courseBriefShow\}\}"[\s\S]*?<\/bottom-sheet>/.exec(wxml);
  need(!!brief, '缺只读课次信息弹层');
  if (brief) {
    need(!/考勤|navigateTo|bindtap/.test(brief[0]), '只读弹层出现写操作 / 跳转按钮');
    /* 2026-12-16 方案2：唯一获准的「复制上课信息」本地次按钮（catchtap），其余复制/跳转仍禁 */
    need((brief[0].match(/catchtap="onCourseBriefCopy"/g) || []).length === 1, '只读弹层缺获准的复制上课信息次按钮');
  }
  return out;
}

const base = { js: read('miniprogram/pages/home/index.js'), wxml: read('miniprogram/pages/home/index.wxml') };
const errors = judge(base);
if (errors.length) {
  bad('基线校验未通过：');
  errors.forEach((e) => console.log('    - ' + e));
} else ok('基线全通过');

/* ---- 执行回放：真跑 onTomorrowCourseTap ---- */
function replay(src) {
  const inner = methodInner(stripJs(src), 'onTomorrowCourseTap');
  if (!inner) return null;
  const fn = new Function('return function onTomorrowCourseTap(e){' + inner + '\n};')();
  const run = (sessions, idx, canCourseInfo) => {
    let patch = null;
    const ctx = {
      data: { tomorrowSessions: sessions, canCourseInfo },
      setData: (p) => { patch = p; }
    };
    fn.call(ctx, { currentTarget: { dataset: { idx } } });
    return patch;
  };
  const normal = { name: '高等数学', period: 3, periodTime: { start: '09:00', end: '09:50' }, teacher: '王老师', room: '3号楼101', groupScope: 'A' };
  const personal = { name: '摄影赏析', isPersonal: true, period: 5, teacher: '李老师', room: '自选' };
  return {
    personal: run([personal], 0, true),
    normal: run([normal], 0, true),   // 班委/超管（canCourseInfo=true）也必须只读
    member: run([normal], 0, false)   // 普通成员同样只读
  };
}
const rp = replay(base.js);
if (!rp) bad('执行回放：抽不到 onTomorrowCourseTap 方法体');
else {
  if (rp.personal !== null) bad('执行回放：个人选修课不应弹层，实得 ' + JSON.stringify(rp.personal));
  else ok('执行回放：个人选修课纯展示，不弹层');
  [['班委/超管', rp.normal], ['普通成员', rp.member]].forEach(([who, patch]) => {
    if (!patch || patch.courseBriefShow !== true || patch.courseInfoShow !== undefined) {
      bad('执行回放：' + who + '点明日课次必须只读 → ' + JSON.stringify(patch));
    } else ok('执行回放：' + who + '点明日课次 → 只读详情，不进课堂情况');
  });
  const brief = rp.normal && rp.normal.courseBrief;
  if (!brief || brief.name !== '高等数学' || brief.periodText !== '09:00-09:50'
    || brief.teacher !== '王老师' || brief.room !== '3号楼101' || brief.groupScope !== 'A') {
    bad('执行回放：只读字段错 → ' + JSON.stringify(brief));
  } else ok('执行回放：课程名/节次时间/教师/教室/分组五字段齐全');
}

/* ---- 变异自证 ---- */
const MUT = [
  { name: '删掉 isPersonal 守卫', file: 'js', from: 'if (!s || s.isPersonal) return;', to: 'if (!s) return;' },
  { name: '加回 canCourseInfo 分流（班委被带去课堂情况）', file: 'js',
    from: '    this.setData({\n      courseBriefShow: true,', to: '    if (this.data.canCourseInfo) return;\n    this.setData({\n      courseBriefShow: true,' },
  { name: '改成打开课堂情况', file: 'js', scope: 'method', from: 'courseBriefShow: true,', to: 'courseInfoShow: true,' },
  { name: '改成读今日 sessions', file: 'js', from: 'this.data.tomorrowSessions || []', to: 'this.data.sessions || []' },
  { name: '只读弹层缺分组字段', file: 'js', scope: 'method', from: 'groupScope: s.groupScope || \'\'', to: 'groupScope: \'\'' },
  { name: '明日课次不绑只读点击', file: 'wxml', from: 'bindtap="onTomorrowCourseTap" data-idx="{{ti}}"', to: '' },
  { name: '明日课次误绑今日处理器', file: 'wxml', from: 'bindtap="onTomorrowCourseTap"', to: 'bindtap="onCourseTap"' }
];
MUT.forEach((mu) => {
  const next = Object.assign({}, base);
  if (mu.scope === 'method') {
    // 只在本方法体内变异：整文件里 courseBriefShow/groupScope 在 onCourseTap 也有同名字段，
    // 整文件 replace 会打到今日处理器上，导致「拿好样本当坏样本」的假自证（M2）。
    const ms = methodSrc(base.js, 'onTomorrowCourseTap');
    const changed = ms.replace(mu.from, mu.to);
    if (!ms || changed === ms) { bad('变异「' + mu.name + '」锚点没命中'); return; }
    next.js = base.js.replace(ms, changed);
  } else {
    next[mu.file] = base[mu.file].replace(mu.from, mu.to);
  }
  if (next[mu.file] === base[mu.file]) { bad('变异「' + mu.name + '」锚点没命中'); return; }
  const errs = judge(next);
  if (errs.length) ok('变异被抓：' + mu.name);
  else bad('变异「' + mu.name + '」没被抓（门禁假绿）');
});

/* 回放自身变异：去掉 isPersonal 守卫必须让「选修课不弹层」翻红 */
const rpMut = base.js.replace('if (!s || s.isPersonal) return;', 'if (!s) return;');
if (rpMut === base.js) bad('回放变异锚点没命中');
else {
  const r = replay(rpMut);
  if (r && r.personal === null) bad('回放变异没被抓（假绿）');
  else ok('回放变异被抓：去掉 isPersonal 守卫后选修课也会弹层');
}

console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 全部通过（基线 + 执行回放 + ' + MUT.length + ' 组静态变异 + 1 组回放变异）'));
process.exit(failed ? 1 : 0);
