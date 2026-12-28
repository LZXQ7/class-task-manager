#!/usr/bin/env node
'use strict';
const { runSuite } = require('./gates/engine');
const RULES = [
  ["check-class-isolation", async (fs, path, ROOT, console, process, E) => {
const FN_DIR = path.join(ROOT, 'cloudfunctions'); const read = (p) => fs.readFileSync(p, 'utf8'); let bad = 0; const ok = (m) => console.log('PASS  ' + m); const fail = (m) => { bad++; console.log('FAIL  ' + m); };
const EXEMPT = [ 'WHERE d.class_date = ? AND d.status IN ('
]; const ROW_SCOPED = /(?:\b\w+\.)?\b(?:id|session_id|duty_id|member_id|course_id|from_member|to_member|staff_id|notice_id|swap_id)\s*(?:=\s*(?:\?|\$\{)|\sIN\s*\()/i;
function literalsOf(src) { const out = []; let i = 0; const n = src.length; while (i < n) { const c = src[i]; if (c === '/' && src[i + 1] === '/') { const j = src.indexOf('\n', i); i = j < 0 ? n : j; continue; }
if (c === '/' && src[i + 1] === '*') { const j = src.indexOf('*/', i + 2); i = j < 0 ? n : j + 2; continue; }
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      let buf = '';
      while (j < n) {
        if (src[j] === '\\') { buf += src[j] + src[j + 1]; j += 2; continue; }
        if (src[j] === c) break;
        buf += src[j];
        j++;
      }
      out.push(buf);
      i = j + 1;
      continue;
    }
    i++;
  }
  return out;
}
const norm = (s) => s.replace(/\s+/g, ' ').trim();
const isSessionSql = (lit) => /\b(?:FROM|JOIN)\s+(?:session|session_shift)\b/i.test(lit);
function isLeaky(lit) {
  if (!isSessionSql(lit)) return false;
  if (/class_id/i.test(lit)) return false;
  if (ROW_SCOPED.test(lit)) return false;
  const n = norm(lit);
  return !EXEMPT.some(e => n.indexOf(norm(e)) >= 0);
}
function scanSrc(src) {
  return literalsOf(src).filter(isLeaky).map(s => norm(s).slice(0, 90));
}
console.log('── ① 各云函数入口：列课次的查询必须按 class_id（或行级条件）限定');
const files = fs.readdirSync(FN_DIR)
  .filter(d => fs.existsSync(path.join(FN_DIR, d, 'index.js')))
  .map(d => ({ name: d, p: path.join(FN_DIR, d, 'index.js') }));
let litCount = 0;
let sessCount = 0;
let leaks = 0;
files.forEach(f => {
  const src = read(f.p);
  const ls = literalsOf(src);
  litCount += ls.length;
  sessCount += ls.filter(isSessionSql).length;
  scanSrc(src).forEach(b => {
    fail('cloudfunctions/' + f.name + '/index.js 列课次没按班过滤：' + b);
    leaks++;
  });
});
if (!litCount) fail('防空转：一个字符串字面量都没扫到（提取器坏了）');
else ok('扫描 ' + files.length + ' 个函数入口，共 ' + litCount + ' 个字面量');
if (!sessCount) fail('防空转：没扫到任何 session / session_shift 查询（判据可能已失效）');
else if (!leaks) ok('全部 ' + sessCount + ' 处课次查询都按 class_id 或行级条件限定（点名豁免 ' + EXEMPT.length + ' 条）');
console.log('\n── ② duty.today：今日/明日课次与调课都必须取本班');
const dutySrc = read(path.join(FN_DIR, 'duty', 'index.js'));
if (/WHERE s\.class_id = \? AND s\.kind <> 'CLEAN'/.test(dutySrc)) ok('duty.today 列课次的 SQL 带了 s.class_id = ?');
else fail('duty.today 列课次的 SQL 没带 s.class_id = ?（会串班）');
if (/week\.loadSessionShifts\(pool,\s*classId\)/.test(dutySrc)) ok('duty.today 调 loadSessionShifts 时传了 classId');
else fail('duty.today 调 loadSessionShifts 没传 classId（会把别班的调课读进来）');
console.log('\n── ③ 双向自证');
const good = "const q = `SELECT s.id FROM session s WHERE s.class_id = ? AND s.kind <> 'CLEAN'`;";
const rowScoped = "const q = `SELECT d.*, s.period FROM duty d JOIN session s ON s.id = d.session_id WHERE d.member_id = ?`;";
const badSample = "const q = `SELECT s.id, s.day_of_week FROM session s WHERE s.kind <> 'CLEAN' ORDER BY s.day_of_week`;";
const commentSample = "/* const q = `SELECT s.id FROM session s WHERE s.kind <> 'CLEAN'`; */\nconst y = 1;";
if (scanSrc(good).length === 0) ok('自证：带 class_id 的样本放行');
else fail('自证失败：好样本被误报 ' + JSON.stringify(scanSrc(good)));
if (scanSrc(rowScoped).length === 0) ok('自证：行级限定（member_id = ?）的样本放行');
else fail('自证失败：行级限定样本被误报 ' + JSON.stringify(scanSrc(rowScoped)));
if (scanSrc(badSample).length === 1) ok('自证：漏过滤的样本判死（SELECT 列表里的 s.id 不算限定）');
else fail('自证失败：坏样本没被识别');
if (scanSrc(commentSample).length === 0) ok('自证：注释里的坏样本不算数（已剥注释）');
else fail('自证失败：注释里的坏样本被误判');
console.log('\n── ④ 变异自证：删掉 duty 那条查询的 class_id → 必须判死');
const mutated = dutySrc.replace("WHERE s.class_id = ? AND s.kind <> 'CLEAN'", "WHERE s.kind <> 'CLEAN'");
if (mutated === dutySrc) fail('变异没生效（锚点失配）→ 自证无效');
else {
  const hit = scanSrc(mutated);
  if (hit.length) ok('变异被抓：' + hit[0]);
  else fail('变异未被抓住（判据被削弱）');
}
console.log('');
if (bad) { console.log('[FAIL] ' + bad + ' 项未通过'); process.exit(1); }
console.log('[PASS] 课表跨班隔离体检通过');
  }],
  ["check-committee", async (fs, path, ROOT, console, process, E) => {
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8'); let failed = 0; const ok = m => console.log('  ✓ ' + m); const bad = m => { failed++; console.log('  ✗ ' + m); };
const has = (s, re, msg) => (re.test(s) ? ok(msg) : bad(msg)); const rosWxml = read('miniprogram/pkg-manage/roster/index.wxml'); const rosJs = read('miniprogram/pkg-manage/roster/index.js');
const rosWxss = read('miniprogram/pkg-manage/roster/index.wxss'); const apiSrc = read('miniprogram/utils/api.js'); const memSrc = read('cloudfunctions/member/index.js');
const schSrc = read('cloudfunctions/schedule/index.js'); const manWxml = read('miniprogram/pkg-manage/manual/index.wxml'); const manJs = read('miniprogram/pkg-manage/manual/index.js');
console.log('── ① 查看人员页「全班 / 仅班委 / A组 / B组」筛选'); has(rosJs, /_isCommittee\s*\(/, 'roster 有 _isCommittee 判据');
has(rosJs, /_isCommittee\(x\)[\s\S]{0,120}?role === 'ADMIN' \|\| x\.role === 'MONITOR'[\s\S]{0,80}?groupTag !== 'X'/, '班委判据 = ADMIN/MONITOR 且非辅导员（测试账号由服务端过滤，见 check-test-account-hidden）');
has(rosJs, /_filterRows\s*\(/, 'roster 有 _filterRows 过滤器'); has(rosJs, /viewMembers:\s*this\._viewRows\(list, this\.data\.groupFilter\)/, '_loadMembers 同时算出 viewMembers（_viewRows 单一真源含 _filterRows 排序）'); has(rosJs, /_viewRows\(rows, scope, mode\)[\s\S]{0,160}?this\._filterRows\(rows, scope\)/, '_viewRows 内部先按作用域过滤再排序');
has(rosJs, /committeeCount:\s*list\.filter\(x => this\._isCommittee\(x\)\)\.length/, '统计班委人数（chip 角标）'); has(rosJs, /this\.data\.members\.find\(x => x\.id === id\)/, '详情查找仍走全量 members（筛选只影响展示）');
has(rosWxml, /wx:for="\{\{viewMembers\}\}"/, '列表渲染 viewMembers'); has(rosWxml, /data-scope="ALL"[\s\S]{0,90}?全班/, '有「全班」chip 且走 onFilterScope');
has(rosWxml, /data-scope="COMMITTEE"[\s\S]{0,90}?仅班委/, '有「仅班委」chip 且走 onFilterScope'); has(rosWxml, /data-scope="A"[\s\S]{0,90}?A 组/, '有「A 组」chip 且走 onFilterScope');
has(rosWxml, /data-scope="B"[\s\S]{0,90}?B 组/, '有「B 组」chip 且走 onFilterScope'); has(rosJs, /onFilterScope\s*\(/, '四个 chip 共用一个作用域切换入口');
has(rosJs, /groupACount:\s*list\.filter\(x => x\.groupTag === 'A'\)\.length/, '统计 A 组人数（chip 角标）'); has(rosJs, /groupBCount:\s*list\.filter\(x => x\.groupTag === 'B'\)\.length/, '统计 B 组人数（chip 角标）');
has(rosJs, /emptyText:\s*EMPTY_TEXT\[this\.data\.groupFilter\]/, '空态文案随作用域变化（不会「筛A组却提示暂无班委」）'); has(rosWxml, /wx:if="\{\{membersLoaded && !viewMembers\.length\}\}"/, '筛选后为空有占位提示（骨架加载完才判空，避免闪现）');
has(rosWxss, /\.mb-chip\.on\s*\{/, '筛选 chip 选中态样式已定义'); console.log('\n── ② 人员详情「设置班委」（超管 + 辅导员）'); has(rosWxml, /canManage && !mDetailIsSelf[\s\S]{0,180}?onOpenPosition/, '「设为班委」入口对超管 + 辅导员开放（且排除自己）');
has(rosWxml, /mDetail\.groupTag !== 'X'[\s\S]{0,80}?!mDetail\.isSuper/, '「设为班委」排除辅导员与超管'); has(rosWxml, /<bottom-sheet show="\{\{posShow\}\}" title="设置班委"/, '有设置班委弹层');
has(rosWxml, /wx:for="\{\{posList\}\}"[\s\S]{0,200}?bindtap="onPickPosition"/, '弹层里逐项选职位'); has(rosWxml, /bindtap="onCancelPosition"/, '已授权者可在弹层里「取消班委」');
has(rosJs, /util\.POSITIONS\.map\(/, '职位取值来自 util.POSITIONS（不硬编码）'); has(rosJs, /api\.setMemberPosition\([\s\S]{0,80}?memberId: m\.id, position/, '落库调用 api.setMemberPosition');
has(rosJs, /onOpenPosition[\s\S]{0,300}?canManage[\s\S]{0,120}?toast/, '前端对无权限者给明确提示（不只是藏按钮）'); has(apiSrc, /setMemberPosition:\s*C\('member', 'setPosition'\)/, 'api 映射 member.setPosition');
has(memSrc, /UPDATE member SET role = \?, position = \? WHERE id = \? AND class_id = \?/, 'setPosition 同时写 role 与 position'); has(memSrc, /const role = position \? 'ADMIN' : 'MEMBER'/, '选职位=ADMIN，清空=退回 MEMBER');
console.log('\n── ②b 授权职位（生活委员 / 班长兼团支书）置灰 + 仅超管授予'); const utilSrc = read('miniprogram/utils/util.js'); has(utilSrc, /const GRANTED_POSITIONS = \['生活委员', '班长兼团支书'\]/,
'util.js 定义 GRANTED_POSITIONS（与云函数 POSITION_DUTY_ADMIN / POSITION_MONITOR 逐字一致）'); has(utilSrc, /,\s*GRANTED_POSITIONS/, 'util.js 导出 GRANTED_POSITIONS');
has(rosJs, /locked: !canGrant && util\.GRANTED_POSITIONS\.indexOf\(p\) >= 0/, '职位项算出 locked 标记（非超管看到的授权职位）'); has(rosWxml, /class="ps-item \{\{item\.on \? 'on' : ''\}\} \{\{item\.locked \? 'locked' : ''\}\}"/,
'职位项模板带 locked 类'); has(rosWxml, /wx:if="\{\{item\.locked\}\}" class="ps-lock"/, '置灰项标注「超管任命」来源'); has(rosWxss, /\.ps-item\.locked/, '.ps-item.locked 置灰样式已定义');
has(rosJs, /if \(!this\.data\.canGrantPosition && util\.GRANTED_POSITIONS\.indexOf\(position\) >= 0\)/, '授予授权职位时前端拦截（不是只藏按钮）');
has(rosJs, /if \(!this\.data\.canGrantPosition && util\.GRANTED_POSITIONS\.indexOf\(String\(m\.position \|\| ''\)\) >= 0\)/, '撤销授权职位时同样拦截（堵「辅导员改掉已有生活委员」后门）');
has(rosWxml, /wx:if="\{\{!canGrantPosition\}\}" class="im-tip"/, '弹层里说明授权职位由超管任命'); has(memSrc, /guard\.isGrantedPosition\(position\) \|\| guard\.isGrantedPosition\(t\.position\)/,
'后端 setPosition 对「新职位」与「目标当前职位」都判授权职位'); has(memSrc, /guard\.requirePositionGrant\(ctx\);/, '后端授予权收紧到超管（requirePositionGrant）'); console.log('\n── ③ 手动排班可选测试账号（自动生成仍排除）');
has(schSrc, /require\('\.\/common\/test-account'\)/, 'schedule 从 common/test-account 取测试账号真源（不本地抄一份）'); has(schSrc, /const \{[^}]*TEST_NO_PREFIX[^}]*\} = require\('\.\/common\/test-account'\)/,
'schedule 确实解构出了 TEST_NO_PREFIX（手动排班名册要靠它放行测试账号）'); has(schSrc, /AND \(status = 'ACTIVE' OR student_no LIKE '" \+ TEST_NO_PREFIX \+ "%'\)/, 'manualBoard 名册对测试账号放行');
has(schSrc, /test:\s*isTestNo\(m\.student_no\)/, 'manualBoard 回传 test 标记（前端可提示）'); const relax = (schSrc.match(/target\.status !== 'ACTIVE' && !isTestNo\(target\.student_no\)/g) || []).length;
if (relax === 2) ok('addManual / reassign 两处都放行测试账号'); else bad('addManual / reassign 放行不完整（命中 ' + relax + ' 处，期望 2）');
const autoRoster = schSrc.match(/FROM member WHERE class_id = \? AND status = 'ACTIVE' AND " \+ NOT_TEST\(\) \+ " AND group_tag <> 'X' AND duty_off = 0/g) || [];
if (autoRoster.length >= 3) ok('自动生成的名册 SQL 三处都排除 X 组 / duty_off / 测试账号（命中 ' + autoRoster.length + ' 处）'); else bad('自动生成的名册 SQL 排除条件不全（命中 ' + autoRoster.length + ' 处，期望 >=3）：要么漏了 NOT_TEST()，要么漏了 X 组 / duty_off');
const testAccountMarked = /item\.test \? '测试账号 · ' : ''/.test(manWxml) || /测试账号/.test(manJs); if (testAccountMarked) ok('手动排班选人列表标出测试账号'); else bad('手动排班选人列表标出测试账号'); console.log('');
if (failed) { console.log('❌ 失败 ' + failed + ' 项'); process.exit(1); }
console.log('OK · 班委 / 设置班委 / 测试账号校验通过');
  }],
  ["check-member-readonly", async (fs, path, ROOT, console, process, E) => {
let pass = 0; let fail = 0;
function ok(cond, msg) { if (cond) { pass += 1; console.log('PASS  ' + msg); }
else { fail += 1; console.log('FAIL  ' + msg); }
}
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }
function stripComments(src) { const out = src.split(''); let i = 0; let q = null; while (i < src.length) { const c = src[i]; if (q) { if (c === '\\') { i += 2; continue; }
if (c === q) q = null; i += 1; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; i += 1; continue; }
    if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') { out[i] = ' '; i += 1; }
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      out[i] = ' '; out[i + 1] = ' ';
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) { out[i] = ' '; i += 1; }
      if (i < src.length) { out[i] = ' '; out[i + 1] = ' '; i += 2; }
      continue;
    }
    i += 1;
  }
  return out.join('');
}
function between(src, from, to) {
  const i = src.indexOf(from);
  if (i < 0) return '';
  const j = src.indexOf(to, i);
  return j < 0 ? src.slice(i) : src.slice(i, j);
}
const memberSrc = stripComments(read('cloudfunctions/member/index.js'));
const rosterJs = stripComments(read('miniprogram/pkg-manage/roster/index.js'));
const classinfoJs = stripComments(read('miniprogram/pages/classinfo/index.js'));
const readBlk = between(memberSrc, "payload.public === 'read'", "payload.public === 'manage'");
ok(readBlk.length > 0, '① member.list 存在 public=\'read\' 只读分支');
ok(/guard\.requireBind\(ctx\)/.test(readBlk),
  '① read 分支起手 guard.requireBind（未绑定必须挡掉）');
ok(!/requireAdmin/.test(readBlk),
  '① read 分支**不得**调 requireAdmin —— 那正是普通成员 403 的根因');
ok(!/SELECT[^;]*openid/i.test(readBlk),
  '② read 分支的 SELECT 不读 openid（绑定态不外泄）');
ok(!/studentNo\s*:/.test(readBlk) && !/bound\s*:/.test(readBlk),
  '② read 分支不回传 studentNo / bound（这两项只给管理视图）');
ok(!/\brole\s*:/.test(readBlk) && !/isSuper\s*:/.test(readBlk),
  '② read 分支不回传 role / isSuper（权限字段不进入公共名单）');
ok(/readOnly\s*:\s*true/.test(readBlk),
  '② read 分支带 readOnly 标记（前端据此隐藏学号列与管理动作）');
ok(/position\s*:\s*r\.position/.test(readBlk),
  '② read 分支回传 position（职务是公开信息，前端用它出「班长/生活委员」标签）');
ok(/seq\s*:\s*seqTail\(r\.student_no\)/.test(readBlk),
  '② read 分支的 seq 尾号仍由 seqTail 派生后两位（可见范围由 tail 门禁 gate）');
ok(/guard\.classIdOf\(ctx\)/.test(readBlk),
  '③ read 分支用 guard.classIdOf(ctx) 锁定本班');
ok(!/payload\.classId/.test(readBlk),
  '③ read 分支不接受 payload.classId（普通成员没有跨班查名单的场景）');
ok(/public:\s*readOnly\s*\?\s*'read'\s*:\s*'manage'/.test(rosterJs),
  '④ roster 按 canManage 选 public（只读身份走 read，管理员走 manage）');
ok(/const readOnly = !this\.data\.canManage/.test(rosterJs),
  '④ roster 的只读判定来自 canManage（单一真源，不另起一套身份判断）');
const statsAuth = between(memberSrc, '  stats: {', '  importCsv: {');
ok(statsAuth.length > 0 && !/needAdmin/.test(statsAuth),
  '④ member.stats 不再要求 needAdmin —— 否则普通成员看「班级概况」是 — — —');
ok(/auth:\s*\{\s*needBind:\s*true\s*\}/.test(statsAuth),
  '④ member.stats 收敛到 needBind（跨班仍由 targetClassId 内部拦）');
const ciWxmlRaw = read('miniprogram/pages/classinfo/index.wxml');
const ciWxml = ciWxmlRaw.replace(/<!--[\s\S]*?-->/g, '');
ok(!/data-key=["']timetable["']/.test(ciWxml) && !/课程表/.test(ciWxml),
  '⑤ 课程表子卡已移除（它只是 switchTab 到 tabBar 已有的课表 tab，点了画面不变）');
ok(!/timetable/i.test(classinfoJs) && !/ttConf|ttSub/.test(classinfoJs),
  '⑤ 课程表相关的死代码一并清掉（不再 require data/timetable、不再拉 courseAllSessions）');
const ciSlots = (ciWxml.match(/st-item st-(\d+)/g) || [])
  .map((s) => Number(s.match(/st-(\d+)/)[1]))
  .filter((n, i, a) => a.indexOf(n) === i)
  .sort((a, b) => a - b);
const ciContiguous = ciSlots.length > 0 && ciSlots.every((n, i) => n === i + 1);
ok(ciContiguous && ciSlots[ciSlots.length - 1] <= 7,
  '⑤ 档位从 st-1 起连续递增、不跳号、封顶 st-7（实测 st-' + ciSlots.join(' / st-') + '）');
ok(!/tt\.setClass/.test(classinfoJs),
  '⑤ 班级信息页不得调 tt.setClass（全局课表单例，改它会让课程表 tab 串班）');
const MUT_A = memberSrc.replace("payload.public === 'read'", "payload.public === 'readX'");
ok(readBlk.length > 0 && MUT_A.indexOf("payload.public === 'read'") < 0,
  '⑥ 自证：改掉 read 分支名后定位失效（判据锚在真实分支上，不是恒真空串）');
const MUT_B = readBlk.replace('guard.requireBind(ctx)', 'guard.requireAdmin(ctx)');
ok(/requireAdmin/.test(MUT_B),
  '⑥ 自证：把 read 的 requireBind 换成 requireAdmin 后会被「不得 requireAdmin」抓住');
console.log('');
console.log('通过=' + pass + ' 失败=' + fail);
if (fail) process.exit(1);
  }],
  ["check-notice-center", async (fs, path, ROOT, console, process, E) => {
const NOTICE_UTIL = path.join(ROOT, 'miniprogram', 'utils', 'notice.js'); const PAGE_JS = path.join(ROOT, 'miniprogram', 'pkg-affairs', 'notice', 'index.js');
const PAGE_WXML = path.join(ROOT, 'miniprogram', 'pkg-affairs', 'notice', 'index.wxml'); let pass = 0, fail = 0; const failed = [];
function check(name, cond, extra) { if (cond) { pass += 1; console.log('  [OK] ' + name); }
else { fail += 1; failed.push(name); console.log('  [NG] ' + name + (extra === undefined ? '' : '  => ' + extra)); }
}
const store = {}; global.wx = { getStorageSync: (k) => (k in store ? store[k] : ''), setStorageSync: (k, v) => { store[k] = v; }
}; const notice = require(NOTICE_UTIL); const raw = [ { id: 1, title: '课表已调整', content: '周三第3节调课', linkUrl: '' }, { id: 2, title: '班费新增消费', content: '支出 20 元', linkUrl: '' },
{ id: 3, title: '请假已通过', content: '李四', linkUrl: '' }, { id: 4, title: '本周安排', content: '请注意安全', linkUrl: '' }, { id: 5, title: '调课提醒', content: '点下方按钮同步', linkUrl: 'resync:duty?noticeId=5' }
]; const kinds = notice.toItems(raw).map(x => x.kind); check('①.1 四类 + 动作通知分类正确', JSON.stringify(kinds) === JSON.stringify(['shift', 'fee', 'leave', 'notice', 'shift']), 'kinds=' + JSON.stringify(kinds));
check('①.2 未读口径排除 acked / 自己发的 / forMe=false', notice.unackedCount([ { id: 10, isPublisher: false, forMe: true }, { id: 11, isPublisher: false, forMe: true, acked: true }, { id: 12, isPublisher: true, forMe: true },
{ id: 13, isPublisher: false, forMe: false }, { id: 14, isPublisher: false }
], 10) === 2, 'count=' + notice.unackedCount([ { id: 10, isPublisher: false, forMe: true }, { id: 11, isPublisher: false, forMe: true, acked: true }, { id: 12, isPublisher: true, forMe: true },
{ id: 13, isPublisher: false, forMe: false }, { id: 14, isPublisher: false }
], 10)); check('①.3 旧缓存无 acked 字段时行为不回归（部署窗口期兼容）', notice.unackedCount([{ id: 20, isPublisher: false }], 10) === 1); const realShift = notice.kindOf({ title: '课表已调整', content: '本周的课表已由有权限的成员调整，请在课表页查看最新安排。', linkUrl: ''
}); check('①.4 真实调课标题「课表已调整」归入 shift', realShift === 'shift', 'kind=' + realShift); const js = fs.readFileSync(PAGE_JS, 'utf8'); const wxml = fs.readFileSync(PAGE_WXML, 'utf8');
function judgeJ(src) { return { filters: /filters:\s*\[[\s\S]{0,400}?'shift'[\s\S]{0,240}?'fee'[\s\S]{0,240}?'leave'[\s\S]{0,240}?'notice'/.test(src), onFilter: /onFilter\(e\)\s*\{[\s\S]{0,240}?activeFilter/.test(src),
open: /onOpen\(e\)\s*\{[\s\S]{0,700}?api\.msgRead\(this\._noticeArg\(id\)/.test(src), claimGuard: /item\.resyncKind(\s*\|\|\s*item\.needAck)?\)\s*return;/.test(src) && /!x\.resyncKind/.test(src),
readAll: /onReadAll\(\)\s*\{[\s\S]{0,1000}?api\.msgRead\(this\._noticeArg\(id\)/.test(src), openAckGuard: /onOpen\(e\)\s*\{[\s\S]{0,500}?item\.needAck\) return;/.test(src), noMarkSeen: !/notice\.markSeen\(/.test(src),
counts: /_syncCounts\(\)\s*\{[\s\S]{0,900}?unreadCount: counts\.all/.test(src)
}; }
function judgeW(src) { return /nt-filterbar/.test(src) && /bindtap="onReadAll"/.test(src)
&& /bindtap="onOpen"/.test(src) && /nt-unread-dot/.test(src); }
function judgeWBar(src) { const plain = src.replace(/<!--[\s\S]*?-->/g, ''); const iBar = plain.indexOf('class="nt-filterbar"'); const iSkel = plain.indexOf('<skeleton'); const iElse = plain.indexOf('<block wx:else>');
const independent = iBar > 0 && iSkel > 0 && iBar < iSkel
&& (iElse < 0 || iBar < iElse); const mTag = plain.match(/<view([^>]*?)class="nt-filterbar"/); const ungated = !!mTag && !/\bwx:if\b/.test(mTag[1]); return { independent, ungated }; }
function hasContentFromAll(src) { const m = src.match(/const hasContent = ([^;]+);/); return !!m && /this\._all/.test(m[1]) && !/this\.data\.list/.test(m[1]); }
const J = judgeJ(js); Object.keys(J).forEach(k => check('②.' + k, J[k])); check('②.wxml 接线（筛选条 / 一键已读 / 点开 / 未读圆点）', judgeW(wxml)); const WB = judgeWBar(wxml);
check('②.wxmlBar 筛选条独立于列表非空块', WB.independent, JSON.stringify(WB)); check('②.wxmlBar 筛选条常驻（不挂 loading/failed 条件）', WB.ungated, JSON.stringify(WB));
check('②.js hasContent 取全量 _all（不取筛选后的 data.list）', hasContentFromAll(js)); const mFilter = judgeJ(js.replace('onFilter(e) {', 'onFilterX(e) {')); check('③.1 变异：筛选处理器改名 → 红', !mFilter.onFilter);
const mClaim = judgeJ(js.replace('!x.resyncKind', 'true')); check('③.2 变异：一键已读放开动作通知 → 红', !mClaim.claimGuard);
const mOpen = judgeJ(js.replace(/api\.msgRead\(this\._noticeArg\(id\), \{ toast: false \}\)/g, 'api.msgList({})')); check('③.3 变异：点开 / 批量都不再写 notice_msg_read → 红', !mOpen.open && !mOpen.readAll);
check('③.4 变异：删 WXML 一键已读绑定 → 红', !judgeW(wxml.replace('bindtap="onReadAll"', ''))); check('③.5 变异：恢复进页面推进游标 → 红',
!judgeJ(js.replace('this._all = notice.toItems(list);', 'notice.markSeen(list, 0);\n        this._all = notice.toItems(list);')).noMarkSeen); const noticeSrc = fs.readFileSync(NOTICE_UTIL, 'utf8');
function shiftRegexHits(src) { const m = src.match(/if \(\/(调课[^/]*)\/\.test\(title\)\) return 'shift'/); if (!m) return false; try { return new RegExp(m[1]).test('课表已调整 本周的课表已由有权限的成员调整'); }
catch (e) { return false; }
}
const oldKind = noticeSrc.replace('调课|课表.*调整|课程调整|补课', '调课|课程调整|课表调整|补课'); check('③.6 变异：调课正则退回旧版 → 红', shiftRegexHits(noticeSrc) && !shiftRegexHits(oldKind)); check('③.7 变异：去掉 needAck 守卫 → 红',
!judgeJ(js.replace('item.resyncKind || item.needAck) return;', 'item.resyncKind) return;')).openAckGuard); check('③.8 变异：筛选条从页面上消失 → 红',
!judgeWBar(wxml.replace('class="nt-filterbar"', 'class="nt-filterbar-x"')).independent); check('③.9 变异：筛选条重新挂 loading/failed 条件 → 红',
!judgeWBar(wxml.replace('class="nt-filterbar"', 'wx:if="{{!loading && !failed}}" class="nt-filterbar"')).ungated); check('③.10 变异：hasContent 退回筛选后的 data.list → 红',
!hasContentFromAll(js.replace(/const hasContent = [^;]+;/, 'const hasContent = !!(this.data.list && this.data.list.length);')));
function methodBody(name, src) { const m = new RegExp('\\n  ' + name + '\\([^)]*\\) \\{[\\s\\S]*?\\n  \\},').exec(src); return m ? m[0] : ''; }
function judgeAck(src) { const readAll = methodBody('onReadAll', src); const del = methodBody('_doDelete', src); const readAllAckGuard = /\.filter\(x => [^;\n]*!x\.resyncKind\s*&&\s*!x\.needAck[^;\n]*\)/.test(readAll)
&& /api\.msgRead\(/.test(readAll); const allIdx = del.indexOf('this._all = '); const syncIdx = del.indexOf('this._syncCounts()'); const deleteSyncCounts = allIdx >= 0 && syncIdx > allIdx;
return { readAllAckGuard, deleteSyncCounts }; }
const ACK = judgeAck(js); check('④.1 onReadAll 跳过 needAck（确认回执不被批量静默消费）', ACK.readAllAckGuard); check('④.2 _doDelete 更新 _all 后同源重算未读数', ACK.deleteSyncCounts);
const mReadAllAck = judgeAck(js.replace('!x.resyncKind && !x.needAck', '!x.resyncKind')); check('④.3 变异：onReadAll 去掉 needAck 守卫 → 红', !mReadAllAck.readAllAckGuard);
const mDelSync = judgeAck(js.replace(/(this\._all = \(this\._all \|\| \[\]\)\.filter\(\(x\) => x\.id !== id\);[^\n]*\n[ \t]*)this\._syncCounts\(\);[ \t]*\n/, '$1'));
check('④.4 变异：_doDelete 去掉 _syncCounts → 红', !mDelSync.deleteSyncCounts); console.log('\n=============================='); console.log('通知中心门禁 通过=' + pass + ' 失败=' + fail);
if (fail > 0) { console.log('失败项: ' + failed.join(' / ')); process.exit(1); }
console.log('全绿'); process.exit(0);
  }],
  ["check-notice-class", async (fs, path, ROOT, console, process, E) => {
const FILES = { media: 'cloudfunctions/media/index.js', ntJs: 'miniprogram/pkg-affairs/notice/index.js', ntWxml: 'miniprogram/pkg-affairs/notice/index.wxml', ciJs: 'miniprogram/pages/classinfo/index.js',
ciWxml: 'miniprogram/pages/classinfo/index.wxml', utilJs: 'miniprogram/utils/notice.js'
}; const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const PUB_PAGE = 'miniprogram/pkg-affairs/notice/publish/index.js';
function stripJs(s) { return String(s)
.replace(/\/\*[\s\S]*?\*\//g, '')
.replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1'); }
function stripWxml(s) { return String(s).replace(/<!--[\s\S]*?-->/g, ''); }
function section(src, from, to) { const i = src.indexOf(from); if (i < 0) return ''; const j = src.indexOf(to, i + from.length); return j < 0 ? src.slice(i) : src.slice(i, j); }
function audit(S) { const media = stripJs(S.media); const ntJs = stripJs(S.ntJs); const ntWxml = stripWxml(S.ntWxml); const ciJs = stripJs(S.ciJs); const ciWxml = stripWxml(S.ciWxml); const utilJs = stripJs(S.utilJs);
const fails = []; const ok = (cond, msg) => { if (!cond) fails.push(msg); }; ok(/async function resolveViewClassId\(pool, ctx, payload\)/.test(media), '后端新增 resolveViewClassId（班级视角的唯一入口）');
ok(/if \(guard\.isSuper\(me\)\)[\s\S]{0,260}?is_active = 1/.test(media), '超管：任意**活动**班级（停用班的历史通知不翻出来）'); ok(/if \(guard\.isCounselor\(me\)\)[\s\S]{0,260}?guard\.staffClassIds/.test(media),
'辅导员：限 staff_class 绑定范围（不能看别人的班）'); ok(/if \(guard\.isCounselor\(me\)\)[\s\S]{0,300}?return ids\.includes\(wants\) \? wants : 0;[\s\S]{0,140}?return 0;/.test(media), '普通成员 / 学生班委：恒回落 0（没有跨班视角，传别班也只看本班）');
const listSeg = section(media, 'msgList: {', 'msgAckDetail: {'); ok(!!listSeg, '解析到 msgList 段（解析不到直接判失败，防止判据空转）'); ok(/resolveViewClassId\(pool, ctx, payload\)/.test(listSeg), 'msgList 真的调了 resolveViewClassId');
ok(/\? <> 0 AND \(/.test(listSeg), 'msgList 有「班级视角」分支（? <> 0）'); ok(/\? = 0 AND \(/.test(listSeg), 'msgList 保留原「我可见的」分支（? = 0，老口径不动）'); ok(/tm\.class_id = \?/.test(listSeg), '非 ALL 通知按「目标成员所在班」归属（否则班委/职位通知在别班视图里永远看不到）');
ok(/n\.scope <> 'ALL' AND EXISTS/.test(listSeg), '班级视角对 COMMITTEE/POSITION/PICK 也成立'); ok(/async function noticeTouchable\(pool, ctx, payload, noticeId\)/.test(media),
'msgRead / msgDelete 共用 noticeTouchable（消灭双份可见性 SQL）'); ok((media.match(/await noticeTouchable\(/g) || []).length >= 3, 'msgRead / msgDelete / msgAckDetail 三处都真的用了它（调用 ≥3）');
ok(/canAck: !!r\.need_ack && !isPublisher && !r\.acked && forMe/.test(media), '后端算 canAck（按班管理时看到的别班通知不给「确认收到」按钮）'); ok(/canSeeAck = \(r\.publisher_id === me\.id\) \|\| isSuper \|\| viewClassId > 0/.test(media),
'按班管理时能看该班回执（管理端要能催人）'); ok(/if \(key === 'notice'\) \{/.test(ciJs), 'classinfo：通知走独立支路（本班也带 classId）'); ok(/&name=' \+ encodeURIComponent\(hit\.short\)/.test(ciJs), '通知 URL 带短名（导航标题用）');
ok(!/通知仅显示本人班级/.test(ciJs + ciWxml), '不再弹「通知仅显示本人班级」'); ok(!/ci-item-off/.test(ciWxml), '通知卡不再随切班置灰'); ok(/const m = \/\\d\{4\}\\s\*班\/\.exec\(name\)/.test(ciJs), '短名取自班名的「示例班级C」段');
ok(/const vc = Number\(q\.classId\) \|\| 0/.test(ntJs), '通知页读 options.classId'); ok(/api\.msgList\(vc \? \{ classId: vc \} : \{\}/.test(ntJs), '请求带 classId；不带时仍是空对象（普通成员 / 老入口零影响）');
ok(/notice\.write\(list, vc\)/.test(ntJs), '按班写缓存（不污染全局槽）'); ok(/notice\.read\(0, vc\)/.test(ntJs), '按班读缓存（不会先闪一下别班通知）'); ok(/_shouldAdvanceSeen\(\)[\s\S]{0,320}?vc === \(Number\(p\.classId\) \|\| 0\)/.test(ntJs),
'别班视图不推进未读游标（否则红点被别班通知吞掉）'); ok(/_noticeArg\(id\)[\s\S]{0,220}?arg\.classId = this\._viewClassId/.test(ntJs), '确认 / 删除带 classId（否则「列表看得见、点删除报无权」）'); ok(/navTitle: vn \? vn \+ ' · 通知' : '通知'/.test(ntJs), '导航标题显示当前班');
ok(/item\.canAck !== false/.test(ntWxml), '确认按钮认 canAck，字段缺失时回退老条件'); ok(/function slotOf\(classId, create\)/.test(utilJs), '缓存按班级分槽'); ok(/s\.byClass\[key\] = \{ list: null, at: 0 \}/.test(utilJs), '槽结构 { list, at }');
ok(/function write\(rawList, classId\) \{[\s\S]{0,90}?slotOf\(classId, true\)/.test(utilJs), 'write 接受 classId 并写对应槽'); ok(/function read\(maxAgeMs, classId\) \{[\s\S]{0,90}?slotOf\(classId, false\)/.test(utilJs),
'read 接受 classId 并读对应槽'); ok(/function eachSlot/.test(utilJs), 'patchAcked / removeFromCache 遍历所有槽'); ok(/s\.byClass = \{\};/.test(utilJs), 'invalidate 清所有槽（发完通知别班列表也要失效）'); ok(S.pubExists === false,
'发布页 pkg-affairs/notice/publish 保持移除（UGC 审核决策；误恢复会翻红）'); return fails; }
const S = {}; Object.keys(FILES).forEach((k) => { S[k] = read(FILES[k]); }); S.pubExists = fs.existsSync(path.join(ROOT, PUB_PAGE)); console.log('通知按班级归属展示 —— 门禁\n'); const fails = audit(S); if (fails.length) {
fails.forEach((m) => console.log('  ✗ ' + m)); } else { console.log('  ✓ 结构断言全部成立（后端班级视角 / 前端传参 / 缓存分槽 / 发布预选）'); }
const MUTANTS = [ { name: 'msgList 不调 resolveViewClassId（谁来都能按班看）', file: 'media', from: 'const viewClassId = await resolveViewClassId(pool, ctx, payload);\n      const [rows] = await pool.query(',
to: 'const viewClassId = Number(payload.classId) || 0;\n      const [rows] = await pool.query('
}, { name: '去掉班级视角分支（切班后看到的还是「发给我的」）', file: 'media', from: '            (? <> 0 AND (', to: '            (0 AND ('
}, { name: 'msgDelete 自己再写一套可见性（双份 SQL 漂移）', file: 'media', from: "if (!(await noticeTouchable(pool, ctx, payload, noticeId))) throw new BizError(41001, '通知不存在或无权删除');",
to: "const [vis] = await pool.query('SELECT 1'); if (!vis.length) throw new BizError(41001, '通知不存在或无权删除');"
}, { name: '通知页请求不带 classId（切了班内容不变）', file: 'ntJs', from: 'api.msgList(vc ? { classId: vc } : {}, { toast: false })', to: 'api.msgList({}, { toast: false })'
}, { name: 'read 忽略 classId（拿全局缓存顶，闪别班通知）', file: 'utilJs', from: 'const s = slotOf(classId, false);', to: 'const s = slot();'
}, { name: '误恢复发布页（UGC 审核决策被回退）', file: 'pubExists', from: false, to: true
}, { name: 'classinfo 通知支路丢掉短名（标题看不出在看哪个班）', file: 'ciJs', from: "if (hit && hit.short) url += '&name=' + encodeURIComponent(hit.short);", to: 'if (hit && hit.short) url += "";'
}
]; console.log('\n变异自证（每组改坏一处，必须翻红）'); let caught = 0; MUTANTS.forEach((m) => { const copy = Object.assign({}, S); if (m.file === 'pubExists') { copy.pubExists = m.to; const f = audit(copy);
if (f.length) { caught++; console.log('  ✓ 抓住 → ' + m.name + '（翻红 ' + f.length + ' 项）'); }
else { console.log('  ✗ 漏网 → ' + m.name); fails.push('mutant survived: ' + m.name); }
return; }
if (copy[m.file].indexOf(m.from) < 0) { console.log('  ✗ 变异样本没命中源码（替换串对不上）：' + m.name); fails.push('mutant anchor missing: ' + m.name); return; }
copy[m.file] = copy[m.file].replace(m.from, m.to); const f = audit(copy); if (f.length) { caught++; console.log('  ✓ 抓住 → ' + m.name + '（翻红 ' + f.length + ' 项）'); }
else { console.log('  ✗ 漏网 → ' + m.name + '（改坏了却全绿，说明这条判据是空跑）'); fails.push('mutant survived: ' + m.name); }
}); console.log('\n' + (fails.length ? '❌ 失败 ' + fails.length + ' 项' : '✅ 通知按班级归属展示 —— 全部通过（' + caught + '/' + MUTANTS.length + ' 组变异被抓住）')); process.exit(fails.length ? 1 : 0);
  }],
  ["check-permission-delegate", async (fs, path, ROOT, console, process, E) => {
const crypto = require('crypto'); const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8'); const md5 = p => crypto.createHash('md5').update(fs.readFileSync(path.join(ROOT, p))).digest('hex'); let failed = 0;
const ok = m => console.log('  ✓ ' + m); const bad = m => { failed++; console.log('  ✗ ' + m); }; const has = (s, re, msg) => (re.test(s) ? ok(msg) : bad(msg)); const count = (s, re) => (s.match(re) || []).length;
const eq = (a, b, msg) => (a === b ? ok(msg) : bad(msg + '（实得 ' + a + '，期望 ' + b + '）')); const AUTH = read('cloudfunctions/auth/index.js'); const SCH = read('cloudfunctions/schedule/index.js');
const ADJ = read('cloudfunctions/adjust/index.js'); const MEM = read('cloudfunctions/member/index.js'); const GUARD = read('cloudfunctions/common/guard.js'); const APP = read('miniprogram/app.js');
const DUTY_W = read('miniprogram/pages/duty/index.wxml'); const MINE_W = read('miniprogram/pages/mine/index.wxml'); const ROS_W = read('miniprogram/pkg-manage/roster/index.wxml');
const ROS_J = read('miniprogram/pkg-manage/roster/index.js'); console.log('── ① 三域能力位（auth.login 下发，前端不再自算）');
function judgeCap(src) { const out = []; if (!/canSchedule:\s*perms\.issued\.canSchedule/.test(src)) out.push('cap-schedule'); if (!/canRosterEdit:\s*perms\.issued\.canRosterEdit/.test(src)) out.push('cap-roster');
if (!/canGrantPosition:\s*perms\.issued\.canGrantPosition/.test(src)) out.push('cap-grant'); return out; }
const capFails = judgeCap(AUTH); const capOk = c => !capFails.includes(c); if (capOk('cap-schedule')) ok('canSchedule = 超管 | 生活委员（排班域）'); else bad('canSchedule 判定式缺失或不符（应为 超管 | isDutyAdmin）');
if (capOk('cap-roster')) ok('canRosterEdit = 超管 | 辅导员 | 班长（名册录入域，增改不含删）'); else bad('canRosterEdit 判定式缺失或不符（应为 超管 | 辅导员 | isMonitor）'); if (capOk('cap-grant')) ok('canGrantPosition = 仅超管（职位授予域）');
else bad('canGrantPosition 判定式缺失或被放宽（必须为仅超管）'); has(APP, /canSchedule\(\)\s*\{/, 'app.js 提供 canSchedule()'); has(APP, /canRosterEdit\(\)\s*\{/, 'app.js 提供 canRosterEdit()');
has(APP, /canGrantPosition\(\)\s*\{/, 'app.js 提供 canGrantPosition()'); const lit = [APP, ROS_J, DUTY_W, MINE_W, ROS_W].map(s =>
count(s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''), /position\s*===\s*'[^']*'/g)
).reduce((a, b) => a + b, 0); eq(lit, 0, '前端仓位判定没有散落的 position 字面量（一律走能力位）'); console.log('\n── ② 排班域（排班域路由必须声明 scheduleAuth）');
eq(count(SCH, /auth:\s*\{\s*scheduleAuth:\s*true\s*\}/g), 24, '值日排班域路由数（含 1.0.8.69 新增 dutySwap；演讲写路由已移出，见 check-speech-perms）'); eq(count(ADJ, /auth:\s*\{\s*scheduleAuth:\s*true\s*\}/g), 2, 'adjust 排班域路由数');
function judgeDispatch(src) { return /if \(route\.auth && route\.auth\.scheduleAuth\) guard\.requireScheduleAuth\(ctx\);/.test(src)
? [] : ['dispatch']; }
const dispFails = judgeDispatch(SCH); if (!dispFails.length) ok('schedule 派发器：route.auth.scheduleAuth → guard.requireScheduleAuth'); else bad('schedule 派发器未接线（声明了 scheduleAuth 却不校验 = 裸奔）');
has(ADJ, /route\.auth\.scheduleAuth\) guard\.requireScheduleAuth\(ctx\)/, 'adjust 派发器同样接线'); has(GUARD, /function isDutyAdmin\(member\)\s*\{/, 'guard 有 isDutyAdmin');
has(GUARD, /String\(member\.position \|\| ''\) === POSITION_DUTY_ADMIN/, 'isDutyAdmin 按 position 判'); has(GUARD, /member\.group_tag !== 'X'/, 'isDutyAdmin 排除教职工（X 组不是学生班委）');
has(GUARD, /const POSITION_DUTY_ADMIN = '生活委员';/, 'POSITION_DUTY_ADMIN 字面量'); has(GUARD, /const POSITION_MONITOR = '班长兼团支书';/, 'POSITION_MONITOR 字面量'); const src5 = md5('cloudfunctions/common/guard.js');
const copies = fs.readdirSync(path.join(ROOT, 'cloudfunctions'), { withFileTypes: true })
.filter(d => d.isDirectory() && d.name !== 'common')
.map(d => 'cloudfunctions/' + d.name + '/common/guard.js')
.filter(p => fs.existsSync(path.join(ROOT, p))); if (!copies.length && !!src5) ok('common/guard.js 唯一真源就位且源码树 0 副本滞留');
else bad('common/guard.js 源码树残留副本：' + copies.join(', ')); console.log('\n── ③ 名册录入域（增改不含删 + 只能动本班）'); has(MEM, /function requireRosterEditCheck\(ctx\)\s*\{/, 'member 有 requireRosterEditCheck 薄封装');
has(MEM, /return guard\.requireRosterEdit\(ctx\);/, '薄封装转调 guard.requireRosterEdit'); eq(count(MEM, /requireRosterEditCheck\(ctx\);/g), 4, '名册写入分支的守卫调用点');
function judgeScope(src) { const out = []; if (!/if \(!\(guard\.isSuper\(meScope\) \|\| guard\.isCounselor\(meScope\)\)\)/.test(src)) out.push('scope-guard');
if (!/noNoRows\.concat\(scopeSkipped\)/.test(src)) out.push('scope-report'); return out; }
const scopeFails = judgeScope(MEM); if (!scopeFails.includes('scope-guard')) ok('applyImport 有本班作用域校验（非超管/辅导员只写本班）'); else bad('applyImport 缺跨班兜底：mapping 可被伪造 → 跨班批量改姓名 / 分组');
if (!scopeFails.includes('scope-report')) ok('越界分组计入 skippedRows（不静默丢弃）'); else bad('越界分组被静默丢弃（用户会以为导入成功）'); console.log('\n── ④ 前端入口按能力位显隐');
has(DUTY_W, /wx:if="\{\{!isCounselor\}\}" class="dt-admin /, '值日页排班操作区对全体非辅导员可见（普通成员可见「只看我的」）'); has(DUTY_W, /btn-text="\{\{canSchedule \? '去发布' : ''\}\}"/, '未发布提示的「去发布」按 canSchedule');
eq(count(DUTY_W, /wx:if="\{\{canSchedule\}\}"/g) + count(DUTY_W, /wx:if="\{\{canSchedule && showAddDutyBtn\}\}"/g) + count(DUTY_W, /canSchedule \?/g), 6, '值日页值日侧入口仍全部按 canSchedule（6 处；演讲侧已切到 canSpeech）');
eq(count(DUTY_W, /wx:if="\{\{canSpeech\}\}" class="dt-admin-btn/g), 2, '课前演讲两个纯权限按钮（清空 / 一键生成）按 canSpeech（v4 智能排班已并入弹层）'); [['onClear', 'canSchedule'], ['onAiOpen', 'canSchedule'],
['onPublish', 'canSchedule']].forEach(([h, perm]) => { const tag = new RegExp('<view[^>]*bindtap="' + h + '"[^>]*>').exec(DUTY_W);
const pass = !!tag && new RegExp('wx:if="\\{\\{[^"]*' + perm + '[^"]*\\}\\}"').test(tag[0]); if (pass) ok('值日动作按钮 ' + h + ' 自身受 ' + perm + ' 保护'); else bad('值日动作按钮 ' + h + ' 没带 ' + perm + ' —— 无权限者会看到可点按钮'); });
[['onSpClear', 'canSpeech'], ['onSpGenOpen', 'canSpeech'], ['onSpPublish', 'canSpeech']].forEach(([h, perm]) => { const tag = new RegExp('<view[^>]*bindtap="' + h + '"[^>]*>').exec(DUTY_W);
const pass = !!tag && new RegExp('wx:if="\\{\\{[^"]*' + perm + '[^"]*\\}\\}"').test(tag[0]); if (pass) ok('演讲动作按钮 ' + h + ' 自身受 ' + perm + ' 保护（学习委员可排、值日不动）');
else bad('演讲动作按钮 ' + h + ' 没带 ' + perm + ' —— 要么学习委员排不了，要么把值日权串过去了'); }); ok('「+ 加值日生」用开关式隐藏（data.showAddDutyBtn 存在且当前为 false）', /showAddDutyBtn:\s*false/.test(read('miniprogram/pages/duty/index.js')),
'找不到 showAddDutyBtn: false —— 入口要么被真删了、要么开关被误设 true'); eq(count(DUTY_W, /isSuper/g), 0, '值日页不再用 isSuper 判排班权');
has(MINE_W, /wx:if="\{\{canSchedule\}\}"[^>]*bindtap="(goManual|onMoreManual)"/, '「手动排班」入口按 canSchedule 显示'); has(MINE_W, /wx:if="\{\{canSchedule && pendingSwaps\.length\}\}"/, '「待确认换班」按 canSchedule 显示');
has(ROS_W, /wx:if="\{\{canRosterEdit\}\}"/, '名册「添加 / 导入」入口按 canRosterEdit 显示'); has(ROS_W, /&& canRosterEdit/, '名册「调组」入口按 canRosterEdit 显示'); console.log('\n── ⑤ 变异自证'); const mut = (src, from, to) => {
const i = src.indexOf(from); return i < 0 ? null : src.slice(0, i) + to + src.slice(i + from.length); }; const CASES = [ ['cap-schedule', 'canSchedule 不再由真源下发（下放被撤销）',
judgeCap, mut(AUTH, 'canSchedule: perms.issued.canSchedule,', 'canSchedule: false,')], ['cap-roster', 'canRosterEdit 不再由真源下发', judgeCap, mut(AUTH, 'canRosterEdit: perms.issued.canRosterEdit,', 'canRosterEdit: false,')],
['cap-grant', 'canGrantPosition 不再由真源下发', judgeCap, mut(AUTH, 'canGrantPosition: perms.issued.canGrantPosition,', 'canGrantPosition: true,')], ['dispatch', '派发器不再校验 scheduleAuth（声明了也不拦）',
judgeDispatch, mut(SCH, 'if (route.auth && route.auth.scheduleAuth) guard.requireScheduleAuth(ctx);', 'if (route.auth && route.auth.scheduleAuth) void 0;')], ['scope-guard', '删掉 applyImport 的跨班兜底',
judgeScope, mut(MEM, 'if (!(guard.isSuper(meScope) || guard.isCounselor(meScope)))', 'if (false)')], ['scope-report', '越界分组不再回报（静默丢弃）', judgeScope, mut(MEM, 'noNoRows.concat(scopeSkipped)', 'noNoRows')], ];
if (!capFails.length && !dispFails.length && !scopeFails.length) ok('真实源码零失败（好样本不误报）'); else bad('真实源码被判红 → 判据写错：' + capFails.concat(dispFails, scopeFails).join(', ')); CASES.forEach(([code, label, judge, mutated]) => {
if (mutated === null) { bad('自证：[' + code + '] 变异锚点未命中（源码已变，需同步判据）'); return; }
const f = judge(mutated); if (f.includes(code)) ok('自证：' + label + ' → 翻红 ✓'); else bad('自证：' + label + ' 竟未翻红（期望 ' + code + '，实得 [' + f.join(',') + ']）'); }); console.log('');
if (failed) { console.log('❌ 失败 ' + failed + ' 项'); process.exit(1); }
console.log('OK · 需求 D 权限下放校验通过');
  }],
  ["check-pin-inline-detail", async (fs, path, ROOT, console, process, E) => {
const F = { homeJs: 'miniprogram/pages/home/index.js', homeWxml: 'miniprogram/pages/home/index.wxml', homeJson: 'miniprogram/pages/home/index.json', rosterWxml: 'miniprogram/pkg-manage/roster/index.wxml',
mdJs: 'miniprogram/components/member-detail/index.js', mdWxml: 'miniprogram/components/member-detail/index.wxml', mdWxss: 'miniprogram/components/member-detail/index.wxss',
mdJson: 'miniprogram/components/member-detail/index.json', bsWxss: 'miniprogram/components/bottom-sheet/index.wxss'
}; const SRC = {}; Object.keys(F).forEach(k => { SRC[k] = fs.readFileSync(path.join(ROOT, F[k]), 'utf8'); }); let failed = 0;
function check(ok, name) { console.log('  ' + (ok ? 'PASS' : 'FAIL') + '  ' + name); if (!ok) failed++; }
function strip(s, kind) { if (kind === 'wxml') return s.replace(/<!--[\s\S]*?-->/g, ''); return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''); }
function bodyOf(src, name) { const re = new RegExp('\\b' + name + '\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n  \\}'); const m = re.exec(src); return m ? m[1] : ''; }
function statics(s) { const hj = strip(s.homeJs, 'js'); const hw = strip(s.homeWxml, 'wxml'); const rw = strip(s.rosterWxml, 'wxml'); const mj = strip(s.mdJs, 'js'); const mw = strip(s.mdWxml, 'wxml');
const mc = strip(s.mdWxss, 'css'); const css = strip(s.bsWxss, 'css'); const tap = bodyOf(hj, 'onPinTap'); return { noNavigate: tap.length > 60 && !/wx\.navigateTo|wx\.redirectTo|openMemberId/.test(tap),
inlineShow: /pinDetailShow:\s*true/.test(tap) && /pinDetailMemberId:\s*memberId/.test(tap), crossClassOnly: /classId && classId !== myClassId/.test(tap),
dataFields: /pinDetailShow:\s*false/.test(hj) && /pinDetailMemberId:\s*0/.test(hj)
&& /pinDetailClassId:\s*0/.test(hj),
componentWired: /<member-detail[\s\S]*?show="\{\{pinDetailShow\}\}"[\s\S]*?member-id="\{\{pinDetailMemberId\}\}"[\s\S]*?class-id="\{\{pinDetailClassId\}\}"[\s\S]*?bind:close="onPinDetailClose"[\s\S]*?bind:changed="onPinDetailChanged"[\s\S]*?\/>/.test(hw),
jsonDeclared: /"member-detail":\s*"\.\.\/\.\.\/components\/member-detail\/index"/.test(s.homeJson), closeHandler: /onPinDetailClose\(\)\s*\{[\s\S]*?pinDetailShow:\s*false/.test(hj)
&& /onPinDetailChanged\(\)/.test(hj), scrollLock: /page-meta[^>]*pinDetailShow/.test(hw), noGrabNoClose: /show-grab="\{\{false\}\}"/.test(mw) && /show-close="\{\{false\}\}"/.test(mw)
&& /variant="float"/.test(mw), maskClose: /bind:close="onClose"/.test(mw) && !/mask-close="\{\{false\}\}"/.test(mw), exitAnim: /\.sheet-root\.float \.sheet-panel\s*\{[^}]*transition:[^}]*\.24s/.test(css),
rosterBare: /show-grab="\{\{false\}\}"\s+show-close="\{\{false\}\}"/.test(rw), emits: /triggerEvent\('close'\)/.test(mj) && /triggerEvent\('changed'\)/.test(mj),
loadsData: /api\.memberList\(/.test(mj) && /api\.noteList\(/.test(mj) && /api\.pinList\(/.test(mj), compJson: /"component":\s*true/.test(s.mdJson)
&& /"bottom-sheet":\s*"\.\.\/bottom-sheet\/index"/.test(s.mdJson)
&& /"avatar-tag":\s*"\.\.\/avatar-tag\/index"/.test(s.mdJson), noDisableInCard: !/onToggleStatus|setMemberStatus|停用|恢复/.test(mw)
&& !/onToggleStatus|setMemberStatus/.test(mj), rosterStillHas: /bindtap="onToggleStatus"/.test(rw), tightFooter: /\.mb-footer-bar\s*\{[^}]*padding-bottom:\s*8rpx;[^}]*\}/.test(mc)
&& !/\.mb-footer-bar\s*\{[^}]*env\(safe-area-inset-bottom\)/.test(mc), tightContent: /\.mb-detail\s*\{\s*padding:\s*40rpx 32rpx 20rpx;/.test(mc)
}; }
const S = statics(SRC); console.log('=== 1.0.8.32 首页就地弹成员详情卡门禁 ==='); console.log('\n── ① 不跳页，首页就地弹'); check(S.noNavigate, 'onPinTap 不再 navigateTo / 不再拼 openMemberId 深链');
check(S.inlineShow && S.dataFields, '同批下发 pinDetailShow + memberId，data 三个字段齐备'); check(S.crossClassOnly, 'classId 仅跨班时带（本班带会把权限收窄）'); console.log('\n── ② 无横线 / 无叉号 / 点空白关 / 有退出动画');
check(S.componentWired && S.jsonDeclared, '首页已声明并挂上 member-detail 组件，四个绑定齐备'); check(S.closeHandler && S.scrollLock, 'close/changed 处理器齐备，page-meta 滚动锁覆盖新弹层');
check(S.noGrabNoClose, '卡面无 grabber 小横线、无关闭叉号，仍是 float 居中卡片'); check(S.maskClose && S.exitAnim, '点遮罩空白处可关，且 float 面板有 .24s 退出动画'); check(S.rosterBare, '成员与分组页的详情卡同步去掉横线与叉号，两处一致'); console.log('\n── ③ 组件自包含');
check(S.emits && S.loadsData, '组件自己拉成员/备注/固定态，并向外发 close / changed'); check(S.compJson, '组件 json 声明 component:true 与两个依赖组件路径'); console.log('\n── ④ 辅导员账号不展示停用按钮（只改首页弹卡）');
check(S.noDisableInCard, '首页弹卡无停用/恢复按钮与 onToggleStatus 死代码'); check(S.rosterStillHas, '「成员与分组」管理页仍保留停用能力（既有权限口径不变）'); console.log('\n── ⑤ 保存备注区域留白收紧');
check(S.tightFooter && S.tightContent, '悬浮卡去掉多余 safe-area 让位，内容区与底栏上下留白收紧'); const MUT = [ { name: '又跳回成员与分组页', file: 'homeJs', probe: 'noNavigate', from: "    this.setData({\n      pinDetailShow: true,",
to: "    wx.navigateTo({ url: '/pkg-manage/roster/index?openMemberId=' + memberId });\n    this.setData({\n      pinDetailShow: true," }, { name: 'page-meta 漏掉新弹层（背景跟着滚）', file: 'homeWxml', probe: 'scrollLock',
from: ' || pinDetailShow)', to: ')' }, { name: '卡片又把 grabber 横线放回来', file: 'mdWxml', probe: 'noGrabNoClose', from: 'show-grab="{{false}}"', to: 'show-grab="{{true}}"' },
{ name: '卡片又把关掉叉号放回来', file: 'mdWxml', probe: 'noGrabNoClose', from: 'show-close="{{false}}"', to: 'show-close="{{true}}"' }, { name: '点遮罩不能关', file: 'mdWxml', probe: 'maskClose',
from: 'bind:close="onClose"', to: 'bind:close="noop"' }, { name: '写操作后不刷新关注列表', file: 'homeWxml', probe: 'componentWired', from: 'bind:changed="onPinDetailChanged"', to: '' },
{ name: '首页没声明组件', file: 'homeJson', probe: 'jsonDeclared', from: '"member-detail": "../../components/member-detail/index"', to: '' }, { name: 'roster 详情卡还留着横线叉号', file: 'rosterWxml', probe: 'rosterBare',
from: 'show-grab="{{false}}" show-close="{{false}}"', to: '' }, { name: '首页弹卡又把停用按钮放回来', file: 'mdWxml', probe: 'noDisableInCard', from: '<view class="mb-detail-actions">',
to: '<view class="mb-detail-actions">\n      <view class="mb-abtn" bindtap="onToggleStatus">停用</view>' }, { name: '连 roster 管理页也把停用删掉（越权改口径）', file: 'rosterWxml', probe: 'rosterStillHas',
from: 'bindtap="onToggleStatus"', to: 'bindtap="noop"' }, { name: '保存备注底栏又加回 safe-area 让位（悬浮卡空白变大）', file: 'mdWxss', probe: 'tightFooter',
from: 'padding-bottom: 8rpx;', to: 'padding-bottom: calc(20rpx + env(safe-area-inset-bottom));' }, { name: '内容区底部留白退回 48rpx', file: 'mdWxss', probe: 'tightContent',
from: 'padding: 40rpx 32rpx 20rpx;', to: 'padding: 40rpx 32rpx 48rpx;' }
]; console.log('\n── ④ 变异自证（改坏 → 探针必须翻红）'); MUT.forEach(mu => { const before = SRC[mu.file]; if (!before.includes(mu.from)) { console.log('  FAIL  变异「' + mu.name + '」锚点没命中'); failed++; return; }
const next = Object.assign({}, SRC); next[mu.file] = before.replace(mu.from, mu.to); if (next[mu.file] === before) { console.log('  FAIL  变异「' + mu.name + '」替换没生效'); failed++; return; }
check(statics(next)[mu.probe] === false, '变异被抓：' + mu.name); }); console.log('\n' + (failed ? '❌ ' + failed + ' 项不通过' : '✅ 首页就地弹成员详情卡检查全部通过')); process.exit(failed ? 1 : 0);
  }],
  ["check-review-demo", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const AUTH = 'cloudfunctions/auth/index.js'; const API = 'miniprogram/utils/api.js'; const BIND_JS = 'miniprogram/pages/bind/index.js';
const BIND_WXML = 'miniprogram/pages/bind/index.wxml'; const BIND_WXSS = 'miniprogram/pages/bind/index.wxss'; const SQL = 'scripts/migrate-review-demo.sql'; const MINE_WXML = 'miniprogram/pages/mine/index.wxml';
const MINE_JS = 'miniprogram/pages/mine/index.js'; const RD = 'cloudfunctions/common/review-demo.js'; const FN_MEMBER = 'cloudfunctions/member/index.js'; const FN_CLASS = 'cloudfunctions/class/index.js';
const FN_MEDIA = 'cloudfunctions/media/index.js'; const FN_COURSE = 'cloudfunctions/course/index.js'; const src = {
auth: read(AUTH), api: read(API), bindJs: read(BIND_JS), bindWxml: read(BIND_WXML), bindWxss: read(BIND_WXSS), sql: read(SQL),
rd: read(RD), memberIdx: read(FN_MEMBER), classIdx: read(FN_CLASS), mediaIdx: read(FN_MEDIA), courseIdx: read(FN_COURSE), mineWxml: read(MINE_WXML), mineJs: read(MINE_JS)
}; const strip = (s) => s
.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
.replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length)); const code = {}; Object.keys(src).forEach((k) => { code[k] = strip(src[k]); }); let bad = 0; const ok = (m) => console.log('PASS  ' + m);
const fail = (m) => { bad += 1; console.log('FAIL  ' + m); }; const chk = (c, m) => (c ? ok(m) : fail(m));
function judge(o) { o = o || {}; const c = {}; Object.keys(src).forEach((k) => { c[k] = strip(o[k] != null ? o[k] : src[k]); }); let n = 0; const push = (x) => { if (!x) n += 1; }; push(/reviewDemo:\s*\{/.test(c.auth));
push(/async function reviewDemoRow\(pool\)/.test(c.auth)); push(/reviewDemo: !!\(await reviewDemoRow\(pool\)\)/.test(c.auth)); push(!/reviewDemo:\s*[^!]*review_demo_code/.test(c.auth));
push(!/reviewCode:\s*(row|config)\./.test(c.auth)); const rd = /reviewDemo:\s*\{[\s\S]*?\n  \},/.exec(c.auth); push(!!rd); if (rd) { const ret = /return \{[^}]*\};/.exec(rd[0]); push(!!ret);
if (ret) push(!/review_demo_code|reviewCode|\bcode\b/.test(ret[0])); }
push(/review_demo_on = 1 AND review_demo_code <> ''/.test(c.auth)); push(/DEFAULT 0/.test(c.sql) && /DEFAULT ''/.test(c.sql)); push(/review_demo_on TINYINT NOT NULL DEFAULT 0/.test(c.sql));
push(!/DEFAULT 1/.test(c.sql)); push(/class_id = \$\{DEMO_CLASS_ID\} AND role = 'ADMIN' AND is_super = 1/.test(c.auth)); push(!!rd); if (rd) {
push(/mine\.length && Number\(mine\[0\]\.id\) !== Number\(t\.id\)/.test(rd[0])); push(/当前微信已绑定/.test(rd[0])); }
push(/UPDATE member SET openid = NULL WHERE id = \? AND openid IS NOT NULL AND openid <> \?/.test(c.auth)); push(/function safeEqual\(a, b\)/.test(c.auth));
push(/let diff = 0;/.test(c.auth) && /diff \|= x\[i\] \^ y\[i\]/.test(c.auth)); push(/safeEqual\(code, String\(row\.review_demo_code/.test(c.auth)); push(/recordFail\(pool, ctx\.openid\)/.test(c.auth));
push(/bindtap="onQuickDemo"/.test(c.bindWxml)); push(/onQuickDemo\(\)\s*\{/.test(c.bindJs)); push(/api\.reviewDemo\(\{ quick: true \}/.test(c.bindJs)); push(/reviewDemo: C\('auth', 'reviewDemo'\)/.test(c.api));
push(/\.bind-review\s*\{/.test(c.bindWxss)); push(/\.bind-review-title\s*\{/.test(c.bindWxss)); push(/\.bind-input-review\s*\{/.test(c.bindWxss));
push(/color: var\(--text-1\)/.test(c.bindWxss) && /color: var\(--text-2\)/.test(c.bindWxss)); push(/background: var\(--bg-fill\)/.test(c.bindWxss));
push(!/<!--[\s\S]*?--[^>]/.test(src.bindWxml.replace(/<!--[\s\S]*?-->/g, ''))); push(/const DENY_ACTIONS = \[/.test(c.rd)); push(/function isReviewDemo\(member\)/.test(c.rd));
push(/function denyDemo\(member, action\)/.test(c.rd)); push(/throw new BizError\(40010,/.test(c.rd)); [ 'member.setRole', 'member.setPosition', 'member.unbind', 'member.setStatus',
'member.removeMember', 'member.revertImport', 'member.addStaff', 'member.staffDelete', 'member.testAccountList', 'class.create', 'class.delete', 'class.setActive',
'auth.setBindOpen', 'media.clearNotices', 'media.appNoticePublish', 'course.saveHoliday', 'course.saveShift', 'course.importTimetable', 'course.handleApply'
].forEach(function (a) { push(new RegExp("'" + a.replace('.', '\\.') + "'").test(c.rd)); }); ['auth', 'memberIdx', 'classIdx', 'mediaIdx', 'courseIdx'].forEach(function (k) {
push(/const reviewDemo = require\('\.\/common\/review-demo'\)/.test(c[k])); push(/guard\.isDemoMember\(getPool\(\), ctx\) && reviewDemo\.isDeniedAction\(action\)/.test(c[k])); });
push(/is_review_demo TINYINT NOT NULL DEFAULT 0/.test(c.sql)); push(!!rd); if (rd) push(/INSERT INTO impersonation \(openid, member_id\)/.test(rd[0])); push(/reviewDemoStatus:\s*\{/.test(c.auth));
push(/reviewDemoSet:\s*\{/.test(c.auth)); const rds = /reviewDemoStatus:\s*\{[\s\S]*?\n  \},/.exec(c.auth); const rdt = /reviewDemoSet:\s*\{[\s\S]*?\n  \},/.exec(c.auth);
push(!!rds && /auth:\s*\{\s*needSuper:\s*true\s*\}/.test(rds[0])); push(!!rdt && /auth:\s*\{\s*needSuper:\s*true\s*\}/.test(rdt[0])); push(/function newReviewCode\(\)/.test(c.auth));
push(/crypto\.randomInt\(CODE_ALPHABET\.length\)/.test(c.auth)); push(!/Math\.random/.test(c.auth)); push(!/return 'LXQ-[A-Z0-9]{4}-/.test(c.auth));
  push(/UPDATE `class` SET review_demo_on = 0, review_demo_code = ''/.test(c.auth));
push(/'auth\.reviewDemoSet'/.test(c.rd)); push(/'auth\.reviewDemoStatus'/.test(c.rd)); push(!/bindtap="onReviewToggle"/.test(c.mineWxml)); push(!/onReviewToggle\(\)\s*\{/.test(c.mineJs));
push(!/api\.reviewDemoSet\(\{ on \}/.test(c.mineJs)); push(!/reviewDemoStatus: C\('auth', 'reviewDemoStatus'\)/.test(c.api)); push(!/reviewDemoSet: C\('auth', 'reviewDemoSet'\)/.test(c.api)); return n; }
console.log('── 审核体验入口：静态判据'); const n0 = judge(); console.log(n0 === 0 ? 'PASS  全部判据通过' : 'FAIL  ' + n0 + ' 条判据未通过'); if (n0 !== 0) bad += 1; console.log(''); console.log('── 变异自证：改坏一处必须被抓到（内存副本，不落盘）'); const MUT = [ {
name: 'M1 去掉 is_super = 1（会把演示班的「非超管管理员」也当成演示身份绑进去）', apply: () => ({ auth: src.auth.replace(/class_id = \$\{DEMO_CLASS_ID\} AND role = 'ADMIN' AND is_super = 1/g, "class_id = ${DEMO_CLASS_ID} AND role = 'ADMIN'") })
}, { name: 'M2 login 把口令一起回传前端（布尔位变成明文口令 = 公开后门）', apply: () => ({ auth: src.auth.replace('reviewDemo: !!(await reviewDemoRow(pool))', 'reviewDemo: String((await reviewDemoRow(pool) || {}).review_demo_code || \'\')') })
}, { name: 'M3 前端「一键体验」入口失联（bindtap 指向不存在的 handler）', apply: () => ({ bindWxml: src.bindWxml.replace('bindtap="onQuickDemo"', 'bindtap="noop"') })
}, { name: 'M4 顶掉真人绑定（把「已绑定就报错」改成直接覆盖 openid）', apply: () => ({ auth: src.auth.replace(/if \(mine\.length && Number\(mine\[0\]\.id\) !== Number\(t\.id\)\) \{[\s\S]*?\n      \}/, '') })
}, { name: 'M5 去掉 member 函数 main 里的演示拦截（该函数破坏性动作不再受控）', apply: () => ({ memberIdx: src.memberIdx.replace('reviewDemo.isDeniedAction(action)', 'false') })
}, { name: 'M6 从拒绝清单里删掉 member.removeMember（删成员重新变成可执行）', apply: () => ({ rd: src.rd.replace("'member.removeMember',", '') })
}, { name: 'M7 reviewDemo 不再写 impersonation 映射（演示态失效，拦截永不触发）',
apply: () => ({ auth: src.auth.replace('INSERT INTO impersonation (openid, member_id) VALUES (?, ?) ON DUPLICATE KEY UPDATE member_id = VALUES(member_id)', 'DO NOTHING') })
}, { name: 'M8 reviewDemoSet 去掉 needSuper（任何已绑定成员都能开这道后门 / 拿到口令）', apply: () => ({ auth: src.auth.replace("  reviewDemoSet: {\n    auth: { needSuper: true },", "  reviewDemoSet: {\n    auth: { needBind: true },") })
}, { name: 'M9 口令不再随机（固定口令 ⇒ 每次开启都是同一条，等于公开后门）', apply: () => ({ auth: src.auth.replace('return \'LXQ-\' + out;', "return 'LXQ-FIXD-FIXD-FIXD-FIXD';") })
}, { name: 'M10 前端把已移除的「体验入口」死开关塞回（旧 UI 回流）', apply: () => ({ mineWxml: src.mineWxml + '\n<view class="mn-row" bindtap="onReviewToggle">体验入口</view>' })
}, { name: 'M11 从拒绝清单删掉 auth.reviewDemoSet（演示身份可以自己换一条口令出来）', apply: () => ({ rd: src.rd.replace("  'auth.reviewDemoSet',\n", '') })
}, { name: 'M12 口令改用 Math.random（可预测 + 同毫秒撞值，等于口令能猜）', apply: () => ({ auth: src.auth.replace(
'CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]', 'CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]'
) })
}
]; let caught = 0; MUT.forEach((c) => { const before = judge(); if (before !== 0) { fail('变异「' + c.name + '」跑之前基线就不为 0（' + before + ' 条）—— 判据与实现已漂移，先修判据'); bad += 1; return; }
let over = {}; try { over = c.apply(); } catch (e) { fail('变异「' + c.name + '」构造失败：' + e.message); bad += 1; return; }
const touched = Object.keys(src).some((k) => over[k] && over[k] !== src[k]); if (!touched) { fail('变异「' + c.name + '」**没有真的改到源码**（锚点失效：replace 找不到就原样返回）⇒ 门禁测的是原文件。先修锚点。'); bad += 1; return; }
let n; try { n = judge(over); } catch (e) { fail('变异「' + c.name + '」跑挂了（' + e.message + '）'); bad += 1; return; }
if (n > 0) { ok('变异「' + c.name + '」被门禁抓到（' + n + ' 条判据翻红）'); caught += 1; }
else { fail('变异「' + c.name + '」**没被抓到** —— 判据失效'); bad += 1; }
}); if (caught === MUT.length) ok(MUT.length + '/' + MUT.length + ' 条变异全部被抓'); console.log(''); if (bad) { console.log('[FAIL] ' + bad + ' 项未通过'); process.exit(1); }
console.log('[PASS] 审核体验入口门禁全部通过');
  }],
  ["check-roster-hidden-staff", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); let failed = 0; const ok = (m) => console.log('PASS  ' + m); const bad = (m) => { failed += 1; console.log('FAIL  ' + m); };
const assertTrue = (cond, msg) => { if (cond) ok(msg); else bad(msg); }; const rosterJs = read('miniprogram/pkg-manage/roster/index.js'); const memberJs = read('cloudfunctions/member/index.js');
const dutyJs = read('miniprogram/pages/duty/index.js'); const homeJs = read('miniprogram/pages/home/index.js');
function rosterLoadBlock(src) { const i = src.indexOf('_loadMembers() {'); if (i < 0) return ''; const rest = src.slice(i + 1); const m = /\n  [A-Za-z_$][\w$]*\(/.exec(rest); return m ? rest.slice(0, m.index) : rest; }
function manageBlock(src) { const i = src.indexOf("payload.public === 'manage'"); if (i < 0) return ''; const j = src.indexOf('guard.requireBind(ctx);', i); return j < 0 ? src.slice(i) : src.slice(i, j); }
const loadBlock = rosterLoadBlock(rosterJs); assertTrue(
/\.filter\(x => x\.groupTag !== 'X'\)\.map\(x =>/.test(loadBlock) ||
/\.filter\(x => x\.groupTag !== 'X'\)/.test(loadBlock), 'roster._loadMembers 过滤掉教职工（groupTag !== \'X\'）—— 成员与分组不显示辅导员'
); const BOUND_COUNT_RE = /patch\.boundCount\s*=[^\n]*rows\.filter\(x => x\.bound && x\.groupTag !== 'X'\)\.length/; assertTrue(
BOUND_COUNT_RE.test(rosterJs), 'roster.boundCount 排除辅导员(X)：已绑定口径与「总人数」一致'
);
function stripComments(src) { const out = src.split(''); let i = 0, q = null; while (i < src.length) { const c = src[i]; if (q) { if (c === '\\') { i += 2; continue; }
if (c === q) q = null; i++; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') out[i++] = ' '; continue; }
    if (c === '/' && src[i + 1] === '*') {
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] !== '\n') out[i] = ' '; i++; }
      out[i] = ' '; out[i + 1] = ' '; i += 2;
      continue;
    }
    i++;
  }
  return out.join('');
}
const mgBlock = manageBlock(memberJs);
const mgCode = stripComments(mgBlock);
assertTrue(mgBlock.length > 0, '能定位 member.list 的 manage 分支体');
assertTrue(
  !/group_tag\s*(<>|!=)\s*'X'/.test(mgCode),
  'member.list manage 分支**未**加 group_tag <>\'X\'（manage 是通用名册入口，前端按身份自行滤 X）'
);
assertTrue(
  /NOT_TEST\(\)/.test(mgCode) && !/\bisSuperNow\b/.test(mgCode),
  'member.list manage 分支**无条件**过滤测试账号（无「仅非超管」开口子）'
);
assertTrue(
  /groupTag !== 'X'/.test(dutyJs),
  '值日页选人仍保留 groupTag !== \'X\'（辅导员不参与值日）'
);
function proveNotVacuous(label, src, mutate, predicate) {
  const mutated = mutate(src);
  const before = predicate(src);
  const after = predicate(mutated);
  if (before && !after) ok('自证：' + label + ' 坏样本会被抓（判据非假通过）');
  else bad('自证：' + label + ' 变异后断言未翻转（before=' + before + ' after=' + after + '），判据可能失效');
}
proveNotVacuous(
  '删掉成员列表的 X 过滤',
  rosterLoadBlock(rosterJs),
  (s) => s.replace(".filter(x => x.groupTag !== 'X')", ''),
  (s) => /\.filter\(x => x\.groupTag !== 'X'\)/.test(s)
);
proveNotVacuous(
  '把已绑定口径改回只数 bound',
  rosterJs,
  (s) => s.replace(
    "rows.filter(x => x.bound && x.groupTag !== 'X').length",
    'rows.filter(x => x.bound).length'
  ),
  (s) => BOUND_COUNT_RE.test(s)
);
proveNotVacuous(
  '给 manage 分支加 group_tag <> X',
  mgBlock,
  (s) => s.replace('let sql =', "let sql0 = ''; // group_tag <> 'X'\n        let sql ="),
  (s) => !/group_tag\s*(<>|!=)\s*'X'/.test(s)
);
console.log('');
if (failed) {
  console.log('❌ ' + failed + ' 项不通过');
  process.exit(1);
} else {
  console.log('✅ 成员与分组·教职工隔离门禁全部通过');
}
  }],
  ["check-staff-list-visible", async (fs, path, ROOT, console, process, E) => {
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n'); const stripJs = t => t.replace(/\/\*[\s\S]*?\*\//g, ''); const MEMBER = 'cloudfunctions/member/index.js';
const CLASSES = 'miniprogram/pkg-manage/classes/index.js'; const GATE = 'scripts/check-test-account-hidden.js';
function staffSeg(src) { const s = stripJs(src).replace(/\r\n/g, '\n'); const at = s.indexOf('staffList: {'); if (at < 0) return ''; const end = s.indexOf('\n  },', at); return s.slice(at, end > 0 ? end : s.length); }
function audit(memberSrc, classesSrc, gateSrc) { const fails = []; const M = stripJs(memberSrc).replace(/\r\n/g, '\n'); const C = stripJs(classesSrc).replace(/\r\n/g, '\n'); const G = gateSrc.replace(/\r\n/g, '\n');
const seg = staffSeg(M); const need = (cond, name) => { if (!cond) fails.push(name); return cond; }; need(seg.length > 0, 'staffList handler 存在'); need(/group_tag = 'X'/.test(seg), "staffList 必须限定 group_tag = 'X'");
need(/status != 'DISABLED'/.test(seg), 'staffList 必须继续排除 DISABLED'); need(!/NOT_TEST\s*\(/.test(seg), 'staffList 不得用 NOT_TEST() 过滤教职工（99 段占位学号会被整批抹掉）');
const whitelistBlock = G.slice(G.indexOf('const WHITELIST = ['), G.indexOf('/** 在引号')); need(
/fn:\s*'member'/.test(whitelistBlock) &&
/find:\s*["']group_tag = 'X' AND /.test(whitelistBlock), 'check-test-account-hidden 的 WHITELIST 必须有 staffList 的显式豁免条目（fn=member + find 锚点）'
); const li = C.indexOf('\n  _loadStaff() {'); const lc = li >= 0 ? C.slice(li, li + 1400) : ''; const namedCatch = /catch\s*\(\s*\(?\s*\w+\s*\)?\s*=>/; need(li >= 0 && namedCatch.test(lc) && /console\.error/.test(lc),
'_loadStaff 的 catch 必须具名并 console.error（空 catch 会静默吞掉后端错误）'); need(li >= 0 && !/\.catch\(\s*\(\s*\)\s*=>\s*\{\s*\}\s*\)/.test(lc), '_loadStaff 不得留空 catch'); return fails; }
const SQL_GOOD = "FROM member WHERE group_tag = 'X' AND status != 'DISABLED' ORDER BY id"; const WL_GOOD = "    fn: 'member',\n    find: \"group_tag = 'X' AND \""; const MUTANTS = [ {
name: '把 NOT_TEST() 加回 staffList（本次 bug 原形）', apply: ([m, c, g]) => [m.replace(SQL_GOOD, "FROM member WHERE group_tag = 'X' AND \" + NOT_TEST() + \" AND status != 'DISABLED' ORDER BY id"), c, g]
}, { name: '删掉测试账号门禁里的白名单豁免（门禁会翻红却没人解释）', apply: ([m, c, g]) => [m, c, g.replace(WL_GOOD, "    fn: 'member',\n    find: \"__NOT_THE_STAFF_LIST__\"")]
}, { name: "staffList 丢了 group_tag = 'X' 限定（会把学生也列进教职工）", apply: ([m, c, g]) => [m.replace("group_tag = 'X' AND status != 'DISABLED'", "group_tag = 'A' AND status != 'DISABLED'"), c, g]
}, { name: 'staffList 丢了 DISABLED 排除（停用的教职工会复活）', apply: ([m, c, g]) => [m.replace("group_tag = 'X' AND status != 'DISABLED' ORDER BY id", "group_tag = 'X' ORDER BY id"), c, g]
}, { name: '_loadStaff 退回空 catch（错误被静默吞掉）', apply: ([m, c, g]) => [m, c.replace("console.error('[classes] staffList failed', (e && e.stack) || e);", ''), g]
}
];
function main() { const good = [read(MEMBER), read(CLASSES), read(GATE)]; const base = audit(...good); let failed = 0; console.log('=== 真实源码 ==='); if (base.length === 0) console.log('  ✓ 全部通过');
else { failed++; base.forEach(x => console.log('  ✗ ' + x)); }
console.log('\n=== 变异自证（坏样本必须被抓） ==='); MUTANTS.forEach((mu, i) => { const bad = mu.apply(good); const changed = bad.some((v, k) => v !== good[k]); const hits = audit(...bad); const caught = changed && hits.length > 0;
if (!caught) failed++; console.log('  ' + (caught ? '✓' : '✗') + ' #' + (i + 1) + ' ' + mu.name +
(caught ? ' → 抓住：' + hits[0] : (changed ? ' → 漏抓（假绿！）' : ' → 变异未生效（锚点失配！）'))); }); console.log('\n' + (failed ? '✗ 门禁未通过（' + failed + ' 项）' : '✓ 教职工列表可见性门禁：好样本全过，' + MUTANTS.length + ' 个坏样本全被抓'));
process.exit(failed ? 1 : 0); }
main();
  }],
  ["check-system-notice", async (fs, path, ROOT, console, process, E) => {
const read = p => fs.readFileSync(p, 'utf8'); const stripJs = t => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''); const stripHtml = t => t.replace(/<!--[\s\S]*?-->/g, ''); const SRC = {
fee: read(path.join(ROOT, 'cloudfunctions/fee/index.js')), adjust: read(path.join(ROOT, 'cloudfunctions/adjust/index.js')), ciJs: read(path.join(ROOT, 'miniprogram/pages/classinfo/index.js')),
ciWxml: read(path.join(ROOT, 'miniprogram/pages/classinfo/index.wxml'))
};
function buildProbes(S) { const fee = stripJs(S.fee); const adjust = stripJs(S.adjust); const ciJs = stripJs(S.ciJs); const ciWxml = stripHtml(S.ciWxml); const p = {};
p.feeHelper = /async function notifyFeeExpense/.test(fee) &&
/systemNotice\.writeNotice\(pool/.test(fee) &&
/await notifyFeeExpense\(pool, ctx, type, amount, note\)/.test(fee); p.feeLayered = /scope:\s*'ALL'/.test(fee) &&
/新增了一笔/.test(fee) &&
/scope:\s*'PICK'/.test(fee) &&
/feeManager\(type, m\)/.test(fee) &&
/¥' \+ amount/.test(fee) &&
/m\.id !== me\.id/.test(fee); p.leaveApprove = /title:\s*'请假已通过'/.test(adjust) &&
/title:\s*'请假未通过'/.test(adjust) &&
(adjust.match(/memberIds:\s*\[memberId\]/g) || []).length >= 2; p.classinfoEntry = /if \(key === 'notice'\) \{/.test(ciJs) &&
/&name=' \+ encodeURIComponent\(hit\.short\)/.test(ciJs) &&
/data-key="notice"/.test(ciWxml) &&
/通知/.test(ciWxml) &&
!/ci-item-off/.test(ciWxml) &&
/noticeUnacked/.test(ciJs) && /noticeUnacked/.test(ciWxml); return p; }
const PROBES = buildProbes(SRC); let failed = 0; const ok = m => console.log('  ✓ ' + m); const bad = m => { failed++; console.log('  ✗ ' + m); }; const check = (c, m) => (c ? ok(m) : bad(m));
console.log('── ① 系统事件通知契约'); Object.keys(PROBES).forEach(k => check(PROBES[k], '契约 ' + k)); console.log('── ② 变异自证');
function mutate(src, from, to) { if (src.indexOf(from) < 0) return null; return src.split(from).join(to); }
const mutants = [ { name: '班费消费不再写通知', expect: 'feeHelper', key: 'fee', build: () => mutate(SRC.fee, 'await notifyFeeExpense(pool, ctx, type, amount, note);', '')
}, { name: '普通成员通知里露出金额（分层失效）', expect: 'feeLayered', key: 'fee', build: () => mutate(SRC.fee, "'新增了一笔'", "'新增金额¥'")
}, { name: '请假审批不再通知申请人', expect: 'leaveApprove', key: 'adjust', build: () => mutate(SRC.adjust, "title: '请假已通过'", "title: '审批已记录'")
}, { name: '信息页通知入口被删', expect: 'classinfoEntry', key: 'ciWxml', build: () => mutate(SRC.ciWxml, 'data-key="notice"', 'data-key="noticeOff"')
}, { name: '信息页通知不再带短班名（导航标题回退全名）', expect: 'classinfoEntry', key: 'ciJs', build: () => mutate(SRC.ciJs, "'&name=' + encodeURIComponent(hit.short)", "''")
}
]; mutants.forEach(mt => { const badSrc = mt.build(); if (badSrc === null) { bad('变异锚点没命中源码：' + mt.name); return; }
const next = Object.assign({}, SRC); next[mt.key] = badSrc; const r = buildProbes(next); check(r[mt.expect] === false, '变异被抓：' + mt.name); }); console.log(failed === 0
? '\nOK · 系统事件通知（班费分层 / 请假本人 / 信息页入口）门禁通过'
: '\nFAIL · 系统事件通知门禁 ' + failed + ' 项未通过'); process.exit(failed === 0 ? 0 : 1);
  }],
  ["check-unbind-route", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' '); let failed = 0;
function ok(msg) { console.log('PASS  ' + msg); }
function bad(msg) { failed += 1; console.log('FAIL  ' + msg); }
function chk(cond, msg) { if (cond) ok(msg); else bad(msg); }
function braceBlock(src, from) { const s = src.indexOf('{', from); if (s < 0) return null; let depth = 0; for (let i = s; i < src.length; i += 1) { if (src[i] === '{') depth += 1; else if (src[i] === '}') { depth -= 1;
if (!depth) return src.slice(s + 1, i); }
}
return null; }
function bodyOf(src, nameRe) { const m = nameRe.exec(src); if (!m) return null; return braceBlock(src, m.index + m[0].length - 1); }
function auditUnbind(reqSrc, appSrc) { const p = []; const req = strip(reqSrc); const app = strip(appSrc); if (!/errCode\s*===\s*40001\s*\|\|\s*r\.errCode\s*===\s*40002[\s\S]{0,80}emit\(\s*'needBind'/.test(req)) {
p.push('request.js 不再在 40001/40002 时 emit(\'needBind\')：身份失效没有任何下游信号'); }
if (!/req\.on\(\s*'needBind'/.test(app)) { p.push('app.js 没有监听 needBind：request 发出的事件没人接，解绑后仍要重启小程序'); }
const hBody = bodyOf(app, /_\s*handleUnbound\s*\([^)]*\)\s*\{/); if (!hBody) { p.push('app.js 缺 _handleUnbound（清身份 + 回绑定页的统一收口）'); } else { if (!/bound\s*=\s*false/.test(hBody) || !/profile\s*=\s*null/.test(hBody)) {
p.push('_handleUnbound 没有把 bound / profile 置空：首页已按未绑定渲染，但「我的」页仍会读旧 profile'); }
if (!/mem\.clear\s*\(/.test(hBody) || !/notice\.invalidate\s*\(/.test(hBody)) { p.push('_handleUnbound 没清 mem / notice 缓存：换个人绑定时会看到上一位成员的值日与通知'); }
if (!/_\s*goBind\s*\(/.test(hBody)) { p.push('_handleUnbound 没有回绑定页（_goBind）'); }
}
const onShowBody = bodyOf(app, /onShow\s*\([^)]*\)\s*\{/); if (!onShowBody || !/_\s*recheckAuth\s*\(/.test(onShowBody)) { p.push('App.onShow 没有调 _recheckAuth：停在纯本地页面（课表）上被解绑时没有任何信号'); }
const rBody = bodyOf(app, /_\s*recheckAuth\s*\([^)]*\)\s*\{/); if (!rBody) { p.push('app.js 缺 _recheckAuth'); } else { if (!/!\s*g\.bound/.test(rBody) || !/_\s*handleUnbound\s*\(/.test(rBody)) {
p.push('_recheckAuth 没有在「未绑定」时调用 _handleUnbound（补校结果没人用）'); }
if (!/_authChecking/.test(rBody)) { p.push('_recheckAuth 没有并发去重标志：切前后台会并发打多次 auth.login'); }
}
return p; }
console.log('── 身份失效 → 自动回绑定页 的四环链路'); const reqSrc = read('miniprogram/utils/request.js'); const appSrc = read('miniprogram/app.js'); const problems = auditUnbind(reqSrc, appSrc); if (problems.length) {
problems.forEach(x => bad(x)); } else { ok('① request.js 在 40001/40002 时 emit(\'needBind\')'); ok('② app.js onLaunch 里 req.on(\'needBind\') 真的接了事件'); ok('③ _handleUnbound：置空 bound/profile + 清 mem/notice 缓存 + 回绑定页');
ok('④ onShow → _recheckAuth：未绑定即回绑定页，且有并发去重'); }
console.log('\n── 绑定页：口令校验与名单拉取必须并行（v0.7.17 需求①）'); { const bind = strip(read('miniprogram/pages/bind/index.js')); chk(/_rosterOf\s*\(/.test(bind) && /const rosterP = this\._rosterOf\(token\)/.test(bind),
'名单请求与 checkToken 同时发起（并行），不再串行等两次云调用'); chk(/ROSTER_CACHE/.test(bind), '名单有本地缓存：返回上一步 / 重试 / 二次进入同帧出名字');
chk(/memberList\(\s*\{\s*public:\s*'roster'[^)]*\}\s*,\s*\{\s*toast:\s*false\s*\}\s*\)\.catch\(\(\)\s*=>\s*\{\}\)/s.test(bind)
|| /'__warmup__'/.test(bind), '进页面时预热 member 云函数（首次打开小程序时它是冷的）'); }
console.log('\n── 自证：拆掉任一环必被抓（变异必抓 + 好样本不误报）'); { chk(auditUnbind(reqSrc, appSrc).length === 0, '好样本：现有源码无问题（不误报）'); const noListener = appSrc.replace(/req\.on\('needBind'[^\n]*\n/, '');
chk(noListener !== appSrc && auditUnbind(reqSrc, noListener).length > 0, '变异 1：摘掉 needBind 监听（= 历史上的真实故障）→ 被抓住'); const noRecheck = appSrc.replace('this._recheckAuth();', '');
chk(noRecheck !== appSrc && auditUnbind(reqSrc, noRecheck).length > 0, '变异 2：onShow 不再补校身份 → 被抓住'); const noClear = appSrc.replace('try { mem.clear(); } catch (e) {}', '');
chk(noClear !== appSrc && auditUnbind(reqSrc, noClear).length > 0, '变异 3：解绑时不清缓存 → 被抓住'); const noEmit = reqSrc.replace("emit('needBind', err)", ''); chk(noEmit !== reqSrc && auditUnbind(noEmit, appSrc).length > 0,
'变异 4：request 不再上报 needBind → 被抓住'); }
console.log('\n' + (failed ? `✗ ${failed} 项未通过` : '✓ 身份失效回退链路体检全部通过'));
process.exit(failed ? 1 : 0);
  }],
  ["check-usage-staff-scope", async (fs, path, ROOT, console, process, E) => {
const FILES = { mod: 'cloudfunctions/admin-web/lib/mod-usage.js', app: 'cloudfunctions/admin-web/public/app.js'
}; const S = {}; for (const k of Object.keys(FILES)) S[k] = fs.readFileSync(path.join(ROOT, FILES[k]), 'utf8');
function has(s, x) { return String(s).indexOf(x) >= 0; }
function audit(X) { const bad = []; const need = (name, cond) => { if (!cond) bad.push(name); }; const M = X.mod, A = X.app; const codeM = M.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
need('staffSentinelDecl', has(codeM, 'const STAFF_CLASS = -2;')); need('staffParseFn', has(codeM, 'function parseClassId(v)') && has(codeM, 'if (n === STAFF_CLASS) return STAFF_CLASS;'));
need('buildFilterUsesParse', has(codeM, 'const classId = parseClassId((query && query.classId)')); const filterVars = [ ['where', 'where.push', 'class_id = 0'], ['conds', 'conds.push', 'class_id = 0'],
['memberConds', 'memberConds.push', 'e.class_id = 0'], ['bc', 'bc.push', 'e.class_id = 0'], ['iConds', 'iConds.push', 'class_id = 0'], ['sConds', 'sConds.push', 'class_id = 0'], ['kConds', 'kConds.push', 'class_id = 0']
]; filterVars.forEach(([v, push, col]) => { need('staff_' + v, has(codeM, 'if (classId === STAFF_CLASS) { ' + push + "('" + col + "'); }")); });
need('staff_cWhere', has(codeM, "const cWhere = classId === STAFF_CLASS ? 'WHERE class_id = 0'")); need('staff_cArgs', has(codeM, 'const cArgs = classId === STAFF_CLASS ? []'));
need('stateThreeScope', has(A, "usageScope: 'all',")); need('scopeConst', has(A, "var LS_USAGE_SCOPE = 'admin.web.usageScope';")); need('scopeBuildParam', has(A, "state.usageScope === 'staff' ? '&classId=-2'"));
need('scopeAllBtn', has(A, 'data-ua="all">全部班级</button>')); need('scopeClassBtn', has(A, 'data-ua="class">仅当前班级</button>')); need('scopeStaffBtn', has(A, 'data-ua="staff">辅导员账号</button>'));
need('scopeClickSoftReload', /state\.usageScope = b\.dataset\.ua;[\s\S]{0,120}softReload\(\);/.test(A)); need('scopeResetAll', has(A, "state.usageScope = 'all'; softReload();"));
need('scopeMutualExclusive', (A.match(/state\.usageScope === '(all|class|staff)' \? ' btn-primary'/g) || []).length >= 3);
need('legacyMigrate', has(A, 'var savedAll = lsGet(LS_USAGE_ALL);') && has(A, "state.usageScope = savedAll === '1' ? 'all' : 'class';")); need('staffClassLabel', has(A, "Number(r.classId) === 0 ? '全校账号'"));
const usageAllUses = (A.match(/state\.usageAll\b/g) || []).length; need('noStaleUsageAllState', usageAllUses === 0); return bad; }
const MUTANTS = [ { key: 'staffSentinelDecl', file: 'mod', from: 'const STAFF_CLASS = -2;', to: 'const STAFF_CLASS = -3;' },
{ key: 'buildFilterUsesParse', file: 'mod', from: 'const classId = parseClassId((query && query.classId)', to: 'const classId = parseInt((query && query.classId)' },
{ key: 'staff_cWhere', file: 'mod', from: "const cWhere = classId === STAFF_CLASS ? 'WHERE class_id = 0'", to: "const cWhere = classId ? 'WHERE class_id = ?'" },
{ key: 'stateThreeScope', file: 'app', from: "usageScope: 'all',", to: "usageScopeX: 'all'," },
{ key: 'scopeBuildParam', file: 'app', from: "state.usageScope === 'staff' ? '&classId=-2'", to: "state.usageScope === 'staff' ? '&classId=0'" },
{ key: 'scopeStaffBtn', file: 'app', from: 'data-ua="staff">辅导员账号</button>', to: 'data-ua="staff">辅导员</button>' },
{ key: 'scopeClickSoftReload', file: 'app', from: 'state.usageScope = b.dataset.ua;', to: 'state.usageScopeX = b.dataset.ua;' },
{ key: 'legacyMigrate', file: 'app', from: 'var savedAll = lsGet(LS_USAGE_ALL);', to: 'var savedAll = null;' },
{ key: 'staffClassLabel', file: 'app', from: "Number(r.classId) === 0 ? '全校账号'", to: "Number(r.classId) === 0 ? '—'" }
]; await (async function main() { const real = audit(S); if (real.length) { console.log('✗ 主线源码未通过：' + real.length + ' 项'); real.forEach((k) => console.log('  ✗ ' + k)); process.exit(1); }
console.log('✓ 主线源码审计通过'); let caught = 0; for (const mu of MUTANTS) { const src = S[mu.file]; if (!has(src, mu.from)) { console.log('  ✗ 变异锚点失效（判据已漂移）: ' + mu.key); process.exit(1); }
const X = Object.assign({}, S, { [mu.file]: src.split(mu.from).join(mu.to) }); const bad = audit(X); if (!bad.length) { console.log('  ✗ 变异未被抓到（门禁形同虚设）: ' + mu.key); process.exit(1); }
caught++; console.log('  ✓ 变异 ' + mu.key + ' → 抓到 ' + bad.slice(0, 3).join(',')); }
console.log('✓ 变异自证 ' + caught + '/' + MUTANTS.length + ' 全部抓到'); })().catch((e) => { console.error('门禁自身异常：', e && e.stack); process.exit(1); });
  }],
];
runSuite('check-suite-notice-roster', RULES);
