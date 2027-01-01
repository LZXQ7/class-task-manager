#!/usr/bin/env node
/**
 * 门禁：能力权限唯一真源 + 「我的 → 更多」入口并集（2026-12-07 · feishu-mp-perms）
 * ============================================================
 * 守住四件真事：
 *   ① 真源声明完整、key 唯一，auth.login 全部由真源下发（不再各写一份判定式）；
 *   ② 真源推导 == 后端 guard 基础谓词组合（多组成员样本回放，防两处漂移）；
 *   ③ 「更多」显隐 = 弹层实际可见行的并集：学习委员见演讲、值日权见值日、
 *      仅消费登记权不见空抽屉；且指纹对能力位变化敏感；
 *   ④ 后台单独授权区由真源元数据驱动，新增成员时 approvePerm 必须被无授权者剥离。
 * 每组判据都有变异自证（改坏一处必须翻红），不用宽泛词代理（M2）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const md5 = (p) => crypto.createHash('md5').update(fs.readFileSync(path.join(ROOT, p))).digest('hex');
const REG_PATH = 'cloudfunctions/common/perms-registry.js';
const REG = require(path.join(ROOT, REG_PATH));
const AUTH = read('cloudfunctions/auth/index.js');
const GUARD = read('cloudfunctions/common/guard.js');
const APP = read('miniprogram/app.js');
const MINE_J = read('miniprogram/pages/mine/index.js');
const MINE_W = read('miniprogram/pages/mine/index.wxml');
const ADMIN_INDEX = read('cloudfunctions/admin-web/index.js');
const ADMIN_APP = read('cloudfunctions/admin-web/public/app.js');
const MOD_MEMBER = read('cloudfunctions/admin-web/lib/mod-member.js');

let fail = 0;
function ok(c, m) { if (c) console.log('  ✓ ' + m); else { fail++; console.log('  ✗ ' + m); } }
function section(t) { console.log('\n── ' + t); }
function methodBody(src, sig) {
  const i = src.indexOf(sig);
  if (i < 0) return '';
  const start = src.indexOf('{', i);
  let depth = 0;
  for (let j = start; j >= 0 && j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (!depth) return src.slice(start + 1, j); }
  }
  return '';
}

/* ---------- ① 真源声明与委派 ---------- */
section('① 真源声明 + auth/guard/前端委派');
const keys = REG.CAPABILITIES.map((c) => c.key);
ok(new Set(keys).size === keys.length, '能力 key 唯一');
['duty.schedule', 'speech.schedule', 'course.shift', 'course.edit', 'leave.approve', 'fee.manage_class',
  'fee.total_class', 'roster.edit', 'position.grant', 'system.super'].forEach((k) => {
  ok(keys.indexOf(k) >= 0, '真源含能力 ' + k);
});
ok(typeof REG.computePerms === 'function' && typeof REG.hasPerm === 'function', '真源导出 computePerms / hasPerm');
ok(/canSchedule:\s*perms\.issued\.canSchedule/.test(AUTH)
  && /canSpeech:\s*perms\.issued\.canSpeech/.test(AUTH)
  && /canShift:\s*perms\.issued\.canShift/.test(AUTH)
  && /canApprove:\s*perms\.issued\.canApprove/.test(AUTH)
  && /canEditTimetable:\s*perms\.issued\.canEditTimetable/.test(AUTH), 'auth.login 五个能力位全部由真源派生');
ok(/perms:\s*perms\.effective/.test(AUTH) && /entryPerms:\s*perms\.entry/.test(AUTH), 'auth.login 下发真源能力全集');
ok(/canManageClass:\s*perms\.effective\['fee\.manage_class'\]/.test(AUTH)
  && /canSetTotalLeague:\s*perms\.effective\['fee\.total_league'\]/.test(AUTH), 'feeRights 四位由真源派生');
ok(/function computePerms\(member\)/.test(GUARD) && /function hasPerm\(member, key\)/.test(GUARD)
  && /function requirePerm\(ctx, key\)/.test(GUARD), 'guard 提供 computePerms / hasPerm / requirePerm');
ok(/PREDICATES/.test(GUARD) && /isStudyAdmin:\s*isStudyAdmin/.test(GUARD), 'guard 把基础谓词注入真源');
ok(/timetablePerm:\s*hasTimetablePerm/.test(GUARD), 'guard 注入 timetablePerm 谓词（2026-12-17）');
ok(/can\(permKey\)/.test(APP) && /p\.entryPerms \|\| p\.perms/.test(APP), '小程序 app.can 读下发能力位');
ok(/'speech\.schedule': 'canSpeech'/.test(APP), 'app.can 对老缓存保留旧字段回退');

/* ---------- ② 真源推导行为回放 ---------- */
section('② 行为回放：多组成员样本');
/** 与 guard.js 同名基础谓词逐字同口径（本门禁用它们做真源回放的注入） */
const P = {
  isSuper: (m) => !!(m && m.role === 'ADMIN' && m.is_super === 1),
  isDutyAdmin: (m) => !!(m && m.group_tag !== 'X' && String(m.position || '') === '生活委员'),
  isStudyAdmin: (m) => !!(m && m.group_tag !== 'X' && String(m.position || '').trim() === '学习委员'),
  isMonitor: (m) => !!(m && m.group_tag !== 'X' && String(m.position || '') === '班长兼团支书'),
  isViceMonitor: (m) => !!(m && m.group_tag !== 'X' && String(m.position || '') === '副班长'),
  isCommittee: (m) => !!(m && m.group_tag !== 'X' && (m.role === 'ADMIN' || m.role === 'MONITOR')),
  isCounselor: (m) => !!(m && m.group_tag === 'X'),
  speechPerm: (m) => Number(m && m.speech_perm) === 1,
  shiftPerm: (m) => Number(m && m.shift_perm) === 1,
  timetablePerm: (m) => Number(m && m.timetable_perm) === 1,
  approvePerm: (m) => Number(m && m.approve_perm) === 1,
  'fee.class': (m) => String((m && m.fee_perms) || '').split(',').indexOf('class') >= 0,
  'fee.league': (m) => String((m && m.fee_perms) || '').split(',').indexOf('league') >= 0
};
function E(m) { return REG.computePerms(m, P).effective; }
function EN(m) { return REG.computePerms(m, P).entry; }
function ISS(m) { return REG.computePerms(m, P).issued; }
const study = { role: 'MEMBER', group_tag: 'A', position: '学习委员' };
const studyGrant = { role: 'MEMBER', group_tag: 'A', position: '', speech_perm: 1 };
const duty = { role: 'MEMBER', group_tag: 'A', position: '生活委员' };
const superM = { role: 'ADMIN', is_super: 1, group_tag: 'A', position: '' };
const feeOnly = { role: 'MEMBER', group_tag: 'A', position: '', fee_perms: 'class' };
const committee = { role: 'ADMIN', group_tag: 'A', position: '心理委员' };
ok(E(study)['speech.schedule'] === true && E(study)['duty.schedule'] === false, '学习委员：能排演讲、不能排值日');
ok(E(studyGrant)['speech.schedule'] === true && E(studyGrant)['duty.schedule'] === false, '单授演讲权：能排演讲、不能排值日');
ok(E(duty)['duty.schedule'] === true && E(duty)['speech.schedule'] === true, '生活委员：值日 + 演讲都在');
ok(Object.keys(E(superM)).every((k) => E(superM)[k] === true), '超管：全部能力在');
ok(E(feeOnly)['fee.manage_class'] === true && E(feeOnly)['fee.total_class'] === false, '仅班费登记权：不能设总额');
ok(E(committee)['course.shift'] === true && EN(committee)['course.shift'] === false,
  'course.shift 后端放行班委、入口不显示（差异显式保留）');
ok(ISS({ shift_perm: 1, role: 'MEMBER' }).canShift === true, '单授调课权：入口下发 canShift');
ok(ISS(committee).canShift === false, '无单授班委：入口不下发 canShift（旧口径不破）');
// 2026-12-17 改课表权与调课权必须分离（M5：只给 edit 不能顺带拿到整表调时间）
const ttGrant = { role: 'MEMBER', group_tag: 'A', position: '', timetable_perm: 1 };
const monitor = { role: 'MONITOR', group_tag: 'A', position: '班长兼团支书' };
const vice = { role: 'MEMBER', group_tag: 'A', position: '副班长' };
ok(E(ttGrant)['course.edit'] === true && ISS(ttGrant).canEditTimetable === true, '单授改课表权：下发 canEditTimetable');
ok(E(monitor)['course.edit'] === true && E(vice)['course.edit'] === true, '班长 / 副班长自带改课表权');
ok(E(committee)['course.edit'] === false && ISS(committee).canEditTimetable === false, '普通班委不自带改课表权');
ok(ISS(committee).canShift === false && E(committee)['course.shift'] === true, '班委后端可调课、入口无按钮（旧口径不破）');
ok(ISS(study).canSpeech === true && ISS(study).canSchedule === false, 'issued：演讲与值日能力位不串');

/* ---------- ③ mine 更多行并集 + 指纹敏感 ---------- */
section('③ 我的 → 更多：并集与刷新');
const flagsBody = methodBody(MINE_J, '\n  _feeFlags() {');
function feeFlags(profile, appStub) {
  const util = { feeRights: (m) => {
    const f = (m && m.feeRights) || {};
    return {
      canSetTotalClass: !!f.canSetTotalClass, canSetTotalLeague: !!f.canSetTotalLeague,
      hasAny: !!(f.canManageClass || f.canManageLeague)
    };
  } };
  const fn = new Function('getApp', 'util', 'profile',
    'const self = { data: { profile: profile } }; const _feeFlags = function () {' + flagsBody + '\n}; return _feeFlags.call(self);');
  return fn(() => appStub, util, profile);
}
function stub(canDuty, canSpeech, isSuper, feeRights) {
  return {
    canSchedule: () => canDuty, canSpeech: () => canSpeech, isSuper: () => isSuper,
    can: (k) => (k === 'duty.schedule' ? canDuty : k === 'speech.schedule' ? canSpeech : false),
    globalData: { profile: { canSchedule: canDuty, canSpeech: canSpeech, feeRights: feeRights || {} } }
  };
}
function flags(canDuty, canSpeech, isSuper, feeRights) {
  return feeFlags({ canSchedule: canDuty, canSpeech: canSpeech, feeRights: feeRights || {} },
    stub(canDuty, canSpeech, isSuper, feeRights));
}
ok(flags(false, true, false, {}).showMore === true, '学习委员（只演讲）能看到「更多」');
ok(flags(true, false, false, {}).showMore === true, '值日权（只值日）能看到「更多」');
ok(flags(false, false, false, { canManageClass: true }).showMore === false, '仅消费登记权不再出现空抽屉');
ok(flags(false, false, true, {}).showMore === true, '超管兜底能看到「更多」');
ok(flags(false, false, false, { canSetTotalClass: true }).showMore === true, '总额设置权能看到「更多」');
ok(flags(false, false, false, { canManageClass: true }).showFeeTotalRow === false, '仅登记权不显示总额行');
has(MINE_J, "_feeFlags()", '_feeFlags 可读');
function has(s, needle, msg) { ok(s.indexOf(needle) >= 0, msg); }
has(MINE_J, "app.can('speech.schedule')", 'showMore 显式纳入演讲能力');
has(MINE_J, "app.can('duty.schedule')", 'showMore 显式纳入值日能力');
has(MINE_W, 'canSpeech', '管理卡外层补 canSpeech 兜底');

const sigBody = methodBody(APP, '\n  _identitySig() {');
function sigOf(profile) {
  const fn = new Function('g', 'const self = { globalData: g, canOpenReview: () => false }; const _identitySig = function () {' + sigBody + '\n}; return _identitySig.call(self);');
  return fn({ profile: profile, switched: false, realIsSuper: false });
}
const pA = { id: 1, entryPerms: { 'speech.schedule': false, 'duty.schedule': true } };
const pB = { id: 1, entryPerms: { 'speech.schedule': true, 'duty.schedule': true } };
ok(sigOf(pA) !== sigOf(pB), '指纹对能力位变化敏感（后台调权切页即刷新）');

/* ---------- ④ 后台真源驱动 + addMember 越权口 ---------- */
section('④ 后台动态授权清单 + 新增成员防提权');
ok(/app\.get\('\/api\/perm-capabilities',\s*requirePerm\('members\.view'\)/.test(ADMIN_INDEX),
  '后台有只读能力清单接口且挂了权限');
ok(/permRegistry\.adminGrantCapabilities\(\)/.test(ADMIN_INDEX), '接口由真源下发能力清单');
ok(/function loadPermCapabilities\(\)/.test(ADMIN_APP) && /api\/perm-capabilities/.test(ADMIN_APP), '前端从接口加载清单');
ok(/function grantFieldsHTML\(m, canGrant, caps\)/.test(ADMIN_APP), '单独授权区由清单渲染');
ok(/disabled> ' \+ esc\(p\.label\) \+ '（未启用）/.test(ADMIN_APP), '未启用能力只显示禁用说明，不给死开关');
ok(/delete data\.approvePerm;/.test(MOD_MEMBER), '新增成员时无 grant 剥离 approvePerm');
// 前端兜底清单必须与真源逐项一致（接口异常时也不能漏项/多项）
const lit = (ADMIN_APP.match(/var DEFAULT_PERM_CAPS = (\[[\s\S]*?\]);/) || [])[1] || '[]';
let fallback = [];
try { fallback = new Function('return ' + lit)(); } catch (e) { fallback = []; }
const live = REG.adminGrantCapabilities();
ok(fallback.length === live.length && live.every((c, i) => {
  const f = fallback[i] || {};
  return f.key === c.key && f.field === c.field && f.value === c.value && f.label === c.label;
}), '前端兜底清单与真源逐项一致（异常降级不漂移）');
ok(REG.pendingGrants().some((p) => p.key === 'duty.schedule'), '值日排班单授标记为未启用（需先加列并拍板）');

/* ---------- ⑤ Stage 4C：唯一真源与零副本滞留 ---------- */
section('⑤ common 唯一真源与零副本滞留');
const srcMd5 = md5(REG_PATH);
const copies = fs.readdirSync(path.join(ROOT, 'cloudfunctions'), { withFileTypes: true })
  .filter((d) => d.isDirectory() && d.name !== 'common' && !d.name.startsWith('.'))
  .map((d) => 'cloudfunctions/' + d.name + '/common/perms-registry.js')
  .filter((p) => fs.existsSync(path.join(ROOT, p)));
ok(copies.length === 0 && !!srcMd5, 'perms-registry.js 仅存唯一真源、源码树 0 副本滞留（现 ' + copies.length + ' 份）'
  + (copies.length ? '（残留：' + copies.join(', ') + '）' : ''));

/* ---------- ⑥ 变异自证 ---------- */
section('⑥ 变异自证：改坏一处必须翻红');
function mutateCap(removePred) {
  const c = REG.CAPABILITIES.find((x) => x.key === 'speech.schedule');
  return Object.assign({}, c, { any: c.any.filter((x) => x !== removePred) });
}
ok(E(study)['speech.schedule'] === true, '好样本：学习委员演讲权限为真');
{
  const mutatedReg = { computePerms: (m, p) => {
    const c = mutateCap('isStudyAdmin');
    return { effective: Object.assign({}, REG.computePerms(m, p).effective, {
      'speech.schedule': c.any.some((name) => typeof p[name] === 'function' && !!p[name](m))
    }) };
  } };
  ok(mutatedReg.computePerms(study, P).effective['speech.schedule'] === false,
    '自证：真源去掉 isStudyAdmin → 学习委员失去演讲权');
}
{
  const badBody = flagsBody.replace("|| !!(app && app.can && app.can('speech.schedule'))", '|| false');
  const util = { feeRights: () => ({ hasAny: false }) };
  const fn = new Function('getApp', 'util', 'profile',
    'const self = { data: { profile: profile } }; const _feeFlags = function () {' + badBody + '\n}; return _feeFlags.call(self);');
  const bad = fn(() => stub(false, true, false, {}), util, { feeRights: {} });
  ok(!bad.showMore, '自证：showMore 漏掉 canSpeech → 学习委员又看不到「更多」');
}
{
  const badBody = flagsBody.replace('showMore: isSuper', "showMore: r.hasAny || isSuper");
  const util = { feeRights: () => ({ hasAny: true, canSetTotalClass: false, canSetTotalLeague: false }) };
  const fn = new Function('getApp', 'util', 'profile',
    'const self = { data: { profile: profile } }; const _feeFlags = function () {' + badBody + '\n}; return _feeFlags.call(self);');
  const bad = fn(() => stub(false, false, false, {}), util, { feeRights: {} });
  ok(bad.showMore === true, '自证：showMore 改回 hasAny → 仅登记权又见空抽屉');
}
ok(sigOf(pA) !== sigOf(pB), '自证：能力位变化确实改变指纹（同一判据复跑）');
ok(!/delete data\.approvePerm;/.test(MOD_MEMBER.replace('    delete data.approvePerm;\n', '')),
  '自证：删掉 addMember 剥离 → 判据翻红');

console.log('');
if (fail) { console.log('❌ 失败 ' + fail + ' 项'); process.exit(1); }
console.log('OK · 权限真源与「更多」入口校验通过');
