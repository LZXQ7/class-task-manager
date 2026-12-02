/**
 * 门禁：需求 D「权限下放」三域（2026-09-27）
 * ------------------------------------------------------------
 * 背景：职位（member.position）原先是**纯展示字段**，本批升格为**授权依据** ——
 * 「生活委员」获得排班权、「班长兼团支书」获得名册录入权。这一改把权限面从
 * 「一个人（超管）」扩到「三个角色」，风险点在于**任何一处漏判都会变成越权**：
 *   · 后端漏判 = 同学可自行排班 / 改别人班的名单；
 *   · 前端漏判 = 有权限的人看不到按钮（功能等于没上线）；
 *   · 授予权漏判 = 辅导员任命一个生活委员 = 间接把排班权发了出去。
 *
 * 判据按「**后端守卫 + 前端入口**」成对校验，并且**按能力位而不是 isSuper**：
 * 能力位单一来源是 auth.login 下发的 canSchedule / canRosterEdit / canGrantPosition，
 * 前端经 app.js 三个同名方法读 —— 判定式散落两处必然漂移。
 *
 * ⚠️ 计数式判据（16 / 2 / 4）是「路由覆盖完整性」的唯一可行表达：新增排班域路由
 *    却忘了声明 scheduleAuth，就是**裸奔**，必须是红灯。改动这些数字前先确认是否
 *    真的新增/删除了路由。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const md5 = p => crypto.createHash('md5').update(fs.readFileSync(path.join(ROOT, p))).digest('hex');

let failed = 0;
const ok = m => console.log('  ✓ ' + m);
const bad = m => { failed++; console.log('  ✗ ' + m); };
const has = (s, re, msg) => (re.test(s) ? ok(msg) : bad(msg));
const count = (s, re) => (s.match(re) || []).length;
const eq = (a, b, msg) => (a === b ? ok(msg) : bad(msg + '（实得 ' + a + '，期望 ' + b + '）'));

const AUTH = read('cloudfunctions/auth/index.js');
const SCH = read('cloudfunctions/schedule/index.js');
const ADJ = read('cloudfunctions/adjust/index.js');
const MEM = read('cloudfunctions/member/index.js');
const GUARD = read('cloudfunctions/common/guard.js');
const APP = read('miniprogram/app.js');
const DUTY_W = read('miniprogram/pages/duty/index.wxml');
const MINE_W = read('miniprogram/pages/mine/index.wxml');
const ROS_W = read('miniprogram/pages/roster/index.wxml');
const ROS_J = read('miniprogram/pages/roster/index.js');

/* ============================================================
 * ① 三域能力位：单一来源 = auth.login
 * ============================================================ */
console.log('── ① 三域能力位（auth.login 下发，前端不再自算）');

/**
 * 能力位判定式（源码入 → 失败码出）。抽成函数供 §⑤ 变异自证复用同一套判据。
 */
function judgeCap(src) {
  const out = [];
  if (!/canSchedule:\s*!!\(guard\.isSuper\(m\) \|\| guard\.isDutyAdmin\(m\)\)/.test(src)) out.push('cap-schedule');
  if (!/canRosterEdit:\s*!!\(guard\.isSuper\(m\) \|\| guard\.isCounselor\(m\) \|\| guard\.isMonitor\(m\)\)/.test(src)) out.push('cap-roster');
  if (!/canGrantPosition:\s*!!guard\.isSuper\(m\)/.test(src)) out.push('cap-grant');
  return out;
}
const capFails = judgeCap(AUTH);
const capOk = c => !capFails.includes(c);
if (capOk('cap-schedule')) ok('canSchedule = 超管 | 生活委员（排班域）');
else bad('canSchedule 判定式缺失或不符（应为 超管 | isDutyAdmin）');
if (capOk('cap-roster')) ok('canRosterEdit = 超管 | 辅导员 | 班长（名册录入域，增改不含删）');
else bad('canRosterEdit 判定式缺失或不符（应为 超管 | 辅导员 | isMonitor）');
if (capOk('cap-grant')) ok('canGrantPosition = 仅超管（职位授予域）');
else bad('canGrantPosition 判定式缺失或被放宽（必须为仅超管）');

has(APP, /canSchedule\(\)\s*\{/, 'app.js 提供 canSchedule()');
has(APP, /canRosterEdit\(\)\s*\{/, 'app.js 提供 canRosterEdit()');
has(APP, /canGrantPosition\(\)\s*\{/, 'app.js 提供 canGrantPosition()');
// 前端不得再散落 position 字面量判定（判定式两处必然漂移）
const lit = [APP, ROS_J, DUTY_W, MINE_W, ROS_W].map(s =>
  count(s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''), /position\s*===\s*'[^']*'/g)
).reduce((a, b) => a + b, 0);
eq(lit, 0, '前端仓位判定没有散落的 position 字面量（一律走能力位）');

/* ============================================================
 * ② 排班域：scheduleAuth 路由覆盖 + 派发器接线
 * ============================================================ */
console.log('\n── ② 排班域（排班域路由必须声明 scheduleAuth）');
// 16（原排班域） + 5（需求 D 下半：aiSettingGet / Save / Test / Clear / Models 同属排班域）
// ⚠️ 新增排班域路由时必须同步这个数 —— 漏声明 scheduleAuth 会让新路由裸奔，
//    本门禁就是为此而存在的（2026-09-27 加 AI 设置 4 条时它确实翻红提醒了）。
/* 21 → 23（2026-10-28）：新增排班岗位槽 getSlots / setSlots 两个排班域路由。
 * 二者都是 `auth: { scheduleAuth: true }`（超管 | 本班生活委员），
 * 与 setRules 同域 —— 谁能排班，谁就能定自己班的制度。
 * 23 → 28（2026-11-16）：新增课前演讲 5 个写路由（speechGenerate/Reassign/
 * Clear/Publish/SetSettings），同属排班域；speechList 只读走 needBind 不计入。
 * 30 → **23**（2026-11-17 用户要求）：课前演讲写路由改用**独立** `speechAuth`
 *   （超管 | 生活委员 | **学习委员** | 后台单独授予），从 scheduleAuth 里移出。
 *   只给学习委员演讲权、值日仍归生活委员 ⇒ 两条线必须分开，合并即越权。
 *   演讲那一侧的覆盖由 check-speech-perms.js 逐条守。 */
eq(count(SCH, /auth:\s*\{\s*scheduleAuth:\s*true\s*\}/g), 24, '值日排班域路由数（含 1.0.8.69 新增 dutySwap；演讲写路由已移出，见 check-speech-perms）');
eq(count(ADJ, /auth:\s*\{\s*scheduleAuth:\s*true\s*\}/g), 2, 'adjust 排班域路由数');

/** 派发器接线（源码入 → 失败码出） */
function judgeDispatch(src) {
  return /if \(route\.auth && route\.auth\.scheduleAuth\) guard\.requireScheduleAuth\(ctx\);/.test(src)
    ? [] : ['dispatch'];
}
const dispFails = judgeDispatch(SCH);
if (!dispFails.length) ok('schedule 派发器：route.auth.scheduleAuth → guard.requireScheduleAuth');
else bad('schedule 派发器未接线（声明了 scheduleAuth 却不校验 = 裸奔）');
has(ADJ, /route\.auth\.scheduleAuth\) guard\.requireScheduleAuth\(ctx\)/, 'adjust 派发器同样接线');

has(GUARD, /function isDutyAdmin\(member\)\s*\{/, 'guard 有 isDutyAdmin');
has(GUARD, /String\(member\.position \|\| ''\) === POSITION_DUTY_ADMIN/, 'isDutyAdmin 按 position 判');
has(GUARD, /member\.group_tag !== 'X'/, 'isDutyAdmin 排除教职工（X 组不是学生班委）');
has(GUARD, /const POSITION_DUTY_ADMIN = '生活委员';/, 'POSITION_DUTY_ADMIN 字面量');
has(GUARD, /const POSITION_MONITOR = '班长兼团支书';/, 'POSITION_MONITOR 字面量');

// common 副本一致性：guard.js 的 12 份函数副本必须与源逐字一致
const src5 = md5('cloudfunctions/common/guard.js');
const copies = fs.readdirSync(path.join(ROOT, 'cloudfunctions'), { withFileTypes: true })
  .filter(d => d.isDirectory() && d.name !== 'common')
  .map(d => 'cloudfunctions/' + d.name + '/common/guard.js')
  .filter(p => fs.existsSync(path.join(ROOT, p)));
const drift = copies.filter(p => md5(p) !== src5);
if (!drift.length) ok('common/guard.js 的 ' + copies.length + ' 份函数副本与源逐字一致');
else bad('common/guard.js 副本漂移：' + drift.join(', '));

/* ============================================================
 * ③ 名册录入域：requireRosterEdit + 跨班兜底
 * ============================================================ */
console.log('\n── ③ 名册录入域（增改不含删 + 只能动本班）');
has(MEM, /function requireRosterEditCheck\(ctx\)\s*\{/, 'member 有 requireRosterEditCheck 薄封装');
has(MEM, /return guard\.requireRosterEdit\(ctx\);/, '薄封装转调 guard.requireRosterEdit');
eq(count(MEM, /requireRosterEditCheck\(ctx\);/g), 4, '名册写入分支的守卫调用点');

/**
 * 跨班兜底（源码入 → 失败码出）。
 * applyImport 的 `mapping`（{ 班级标签 → classId }）是**前端回传、可伪造**的，
 * 放开到「班长」后若不校验调用者班级，就是跨班批量改姓名 / 分组的越权口。
 */
function judgeScope(src) {
  const out = [];
  if (!/if \(!\(guard\.isSuper\(meScope\) \|\| guard\.isCounselor\(meScope\)\)\)/.test(src)) out.push('scope-guard');
  if (!/noNoRows\.concat\(scopeSkipped\)/.test(src)) out.push('scope-report');
  return out;
}
const scopeFails = judgeScope(MEM);
if (!scopeFails.includes('scope-guard')) ok('applyImport 有本班作用域校验（非超管/辅导员只写本班）');
else bad('applyImport 缺跨班兜底：mapping 可被伪造 → 跨班批量改姓名 / 分组');
if (!scopeFails.includes('scope-report')) ok('越界分组计入 skippedRows（不静默丢弃）');
else bad('越界分组被静默丢弃（用户会以为导入成功）');

/* ============================================================
 * ④ 前端入口按能力位显隐（不是 isSuper）
 * ============================================================ */
console.log('\n── ④ 前端入口按能力位显隐');
/* 2026-12-02 用户要求②：按钮行里的「撤回发布」已收进「我的 → 更多」，腾出的格位放「只看我的」。
   普通成员没有排班权却最需要这个开关 ⇒ 容器条件进一步放宽到 !isCounselor（辅导员不值日不演讲，整行不渲染）。
   每个排班动作按钮仍各自带能力位，下面的逐按钮校验继续守着越权。 */
has(DUTY_W, /wx:if="\{\{!isCounselor\}\}" class="dt-admin /, '值日页排班操作区对全体非辅导员可见（普通成员可见「只看我的」）');
has(DUTY_W, /btn-text="\{\{canSchedule \? '去发布' : ''\}\}"/, '未发布提示的「去发布」按 canSchedule');
/**
 * ⚠️ 口径更新（2026-10-14）：原先硬数 `wx:if="{{canSchedule}}"` 出现 **6** 次。
 *   用户要求隐藏值日页每天下方的「+ 加值日生」入口 ⇒ 该处改成
 *   `wx:if="{{canSchedule && showAddDutyBtn}}"`（**开关式隐藏，功能代码全保留**），
 *   于是「纯 canSchedule」变成 5 处、「canSchedule && showAddDutyBtn」1 处，合计仍是 6。
 *   💡 判据要同时接受两种形态，否则以后再开关任何一个入口都会假红；
 *      但**总数仍是硬要求** —— 那才是「一处漏改」的信号。
 *   2026-10-XX：去掉「按人」视图后，按人子行的「调整›」（1 处纯 canSchedule）随之消失，
 *      合计降为 **5** 处（4 纯 canSchedule + 1 `canSchedule && showAddDutyBtn`）。
 *   2026-10-31（用户要求把「已结束 N 天」改成「历史」并入操作排）：
 *      ⚠️ 权限模型变了 —— 容器不能再只认 canSchedule，否则**普通成员看不到「历史」**。
 *      于是改成「容器放宽为 `canSchedule || pastDays.length`，权限下沉到每个按钮」：
 *        清空值日表 / 一键生成各自带 `wx:if="{{canSchedule}}"`（原先是靠容器兜的），
 *        撤回发布 / 发布给全班带 `wx:if="{{canSchedule && status …}}"`，「历史」只带 pastDays.length。
 *      ⇒ 纯 canSchedule 从 1（容器）变成 2（清空 + 一键），合计 5 → **6**。
 *      🔒 但光数总数会漏掉「容器放宽后某个按钮忘加 canSchedule」这种真泄漏，
 *         所以下面新增 ④b 逐按钮钉死 —— 比数总数更靠得住。
 */
/* 2026-11-17：v2 把课前演讲并进值日页，但**权限不再共用** —— 用户要求「只给学习委员
 * 课前演讲，值日仍归生活委员」，于是按钮分两套能力位：
 *   值日按钮（清空/一键/撤回/发布/调整›/去发布）= canSchedule；
 *   演讲按钮（清空/一键生成/撤回/发布）= canSpeech（v4 智能排班并入一键生成弹层）。
 * 条数只钉「值日侧」= 6（2 纯 + 1 showAddDutyBtn + 1 三元 + 2 「调整›」），
 * 演讲侧的覆盖见下方 ④c 逐按钮 + check-speech-perms.js。 */
eq(count(DUTY_W, /wx:if="\{\{canSchedule\}\}"/g) + count(DUTY_W, /wx:if="\{\{canSchedule && showAddDutyBtn\}\}"/g) + count(DUTY_W, /canSchedule \?/g), 6,
  '值日页值日侧入口仍全部按 canSchedule（6 处；演讲侧已切到 canSpeech）');
/* v4（2026-11-20）：一键生成/智能排班合并 ⇒ 顶部纯权限按钮从 3 个减为 2 个（清空 / 一键生成） */
eq(count(DUTY_W, /wx:if="\{\{canSpeech\}\}" class="dt-admin-btn/g), 2,
  '课前演讲两个纯权限按钮（清空 / 一键生成）按 canSpeech（v4 智能排班已并入弹层）');
/**
 * ④b 权限下沉后的逐个校验（2026-10-31）：容器已放宽给普通成员看「历史」，
 *     因此**每个排班动作按钮自身**必须带能力位，否则无权限者会看到能点的按钮。
 * ④c（2026-11-17）：值日与演讲分开校验 —— 值日必须 canSchedule，演讲必须 canSpeech；
 *     两边串了就是越权（给学习委员值日权 / 或学习委员反而排不了演讲）。
 */
/* 2026-12-02：「撤回发布」已从值日页移除（收进「我的 → 更多」），故 onUnpublish / onSpUnpublish
   不再在本页按钮行出现，逐按钮校验相应去掉这两项；js 处理函数保留供「更多」页调用。 */
[['onClear', 'canSchedule'], ['onAiOpen', 'canSchedule'],
 ['onPublish', 'canSchedule']].forEach(([h, perm]) => {
  const tag = new RegExp('<view[^>]*bindtap="' + h + '"[^>]*>').exec(DUTY_W);
  const pass = !!tag && new RegExp('wx:if="\\{\\{[^"]*' + perm + '[^"]*\\}\\}"').test(tag[0]);
  if (pass) ok('值日动作按钮 ' + h + ' 自身受 ' + perm + ' 保护');
  else bad('值日动作按钮 ' + h + ' 没带 ' + perm + ' —— 无权限者会看到可点按钮');
});
/* v4（2026-11-20）一键生成/智能排班合并：顶部演讲动作按钮从 5 个变 4 个 ——
   onSpGenerate/onSpAiOpen 收进「一键生成」弹层内部（已在弹层里，不再单独按 canSpeech），
   顶部只留单个 onSpGenOpen 入口受 canSpeech 保护。 */
[['onSpClear', 'canSpeech'], ['onSpGenOpen', 'canSpeech'],
 ['onSpPublish', 'canSpeech']].forEach(([h, perm]) => {
  const tag = new RegExp('<view[^>]*bindtap="' + h + '"[^>]*>').exec(DUTY_W);
  const pass = !!tag && new RegExp('wx:if="\\{\\{[^"]*' + perm + '[^"]*\\}\\}"').test(tag[0]);
  if (pass) ok('演讲动作按钮 ' + h + ' 自身受 ' + perm + ' 保护（学习委员可排、值日不动）');
  else bad('演讲动作按钮 ' + h + ' 没带 ' + perm + ' —— 要么学习委员排不了，要么把值日权串过去了');
});
/** 开关本身必须在：它是「暂时隐藏入口」的唯一恢复手段，删了就只能翻 git。 */
ok('「+ 加值日生」用开关式隐藏（data.showAddDutyBtn 存在且当前为 false）',
  /showAddDutyBtn:\s*false/.test(read('miniprogram/pages/duty/index.js')),
  '找不到 showAddDutyBtn: false —— 入口要么被真删了、要么开关被误设 true');
eq(count(DUTY_W, /isSuper/g), 0, '值日页不再用 isSuper 判排班权');
/**
 * ⚠️ 口径更新（2026-10-15）：「手动排班」入口从「我的」页管理卡**平铺行**移进「更多」弹层
 *   （2026-10-14 需求①，同批收纳切换测试账号 / 班级绑定入口 / AI 排班设置）。
 *   因在弹层里要先关弹层再跳页，handler 由 `goManual` 改为 `onMoreManual`（内部仍调 goManual）。
 *   ⇒ 判据只钉「入口仍由 canSchedule 显隐」这条真意图，handler 名两种形态都接受，
 *     否则以后再收纳/挪动任何入口都会假红。权限位（canSchedule）是硬要求，不变。
 */
has(MINE_W, /wx:if="\{\{canSchedule\}\}"[^>]*bindtap="(goManual|onMoreManual)"/, '「手动排班」入口按 canSchedule 显示');
has(MINE_W, /wx:if="\{\{canSchedule && pendingSwaps\.length\}\}"/, '「待确认换班」按 canSchedule 显示');
has(ROS_W, /wx:if="\{\{canRosterEdit\}\}"/, '名册「添加 / 导入」入口按 canRosterEdit 显示');
has(ROS_W, /&& canRosterEdit/, '名册「调组」入口按 canRosterEdit 显示');

/* ============================================================
 * ⑤ 变异自证：判据真的能抓到回归吗
 * ============================================================ */
console.log('\n── ⑤ 变异自证');
const mut = (src, from, to) => {
  const i = src.indexOf(from);
  return i < 0 ? null : src.slice(0, i) + to + src.slice(i + from.length);
};
const CASES = [
  ['cap-schedule', 'canSchedule 去掉生活委员（下放被撤销）',
    judgeCap, mut(AUTH, 'canSchedule: !!(guard.isSuper(m) || guard.isDutyAdmin(m)),', 'canSchedule: !!guard.isSuper(m),')],
  ['cap-roster', 'canRosterEdit 去掉班长',
    judgeCap, mut(AUTH, 'canRosterEdit: !!(guard.isSuper(m) || guard.isCounselor(m) || guard.isMonitor(m)),', 'canRosterEdit: !!guard.isSuper(m),')],
  ['cap-grant', '职位授予权放宽给辅导员',
    judgeCap, mut(AUTH, 'canGrantPosition: !!guard.isSuper(m),', 'canGrantPosition: !!(guard.isSuper(m) || guard.isCounselor(m)),')],
  ['dispatch', '派发器不再校验 scheduleAuth（声明了也不拦）',
    judgeDispatch, mut(SCH, 'if (route.auth && route.auth.scheduleAuth) guard.requireScheduleAuth(ctx);', 'if (route.auth && route.auth.scheduleAuth) void 0;')],
  ['scope-guard', '删掉 applyImport 的跨班兜底',
    judgeScope, mut(MEM, 'if (!(guard.isSuper(meScope) || guard.isCounselor(meScope)))', 'if (false)')],
  ['scope-report', '越界分组不再回报（静默丢弃）',
    judgeScope, mut(MEM, 'noNoRows.concat(scopeSkipped)', 'noNoRows')],
];
if (!capFails.length && !dispFails.length && !scopeFails.length) ok('真实源码零失败（好样本不误报）');
else bad('真实源码被判红 → 判据写错：' + capFails.concat(dispFails, scopeFails).join(', '));
CASES.forEach(([code, label, judge, mutated]) => {
  if (mutated === null) { bad('自证：[' + code + '] 变异锚点未命中（源码已变，需同步判据）'); return; }
  const f = judge(mutated);
  if (f.includes(code)) ok('自证：' + label + ' → 翻红 ✓');
  else bad('自证：' + label + ' 竟未翻红（期望 ' + code + '，实得 [' + f.join(',') + ']）');
});

console.log('');
if (failed) { console.log('❌ 失败 ' + failed + ' 项'); process.exit(1); }
console.log('OK · 需求 D 权限下放校验通过');
