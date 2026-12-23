#!/usr/bin/env node
'use strict';
const { runSuite } = require('./gates/engine');
const RULES = [
  ["check-home-personal-course", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const JS = read('miniprogram/pages/home/index.js'); const WXML = read('miniprogram/pages/home/index.wxml');
const WXSS = read('miniprogram/pages/home/index.wxss');
function methodBody(name, nextName) { const def = new RegExp('^  ' + name + '\\(', 'm').exec(JS); if (!def) throw new Error('找不到方法定义 ' + name);
const nxt = new RegExp('^  ' + nextName + '\\(', 'm').exec(JS.slice(def.index)); return JS.slice(def.index, nxt ? def.index + nxt.index : JS.length); }
let pass = 0; const fails = []; const pin = (name, fn) => { try { fn(); pass++; console.log('  ✓ ' + name); }
catch (e) { fails.push({ name, msg: e.message }); console.log('  ✗ ' + name + '  → ' + e.message); }
}; const need = (cond, msg) => { if (!cond) throw new Error(msg); }; pin('① 三个方法都已定义', () => { ['_mergePersonalCourses(list, personal, targetDow, weekNo)', '_loadPersonalCourses()', '_tomorrowWeekday()']
.forEach((sig) => need(JS.includes(sig), '缺少 ' + sig)); }); pin('② 今日与明日课次都并入选修课', () => { // 2026-12-18 方案①：今日 sessions 外层新增 roomStrip.buildRoomChangeStrips 只读派生，
// 仍必须经由 _markDone(_mergePersonalCourses( 接线（核心断言不放宽，只兼容新包装层）
need(/sessions:\s*(?:roomStrip\.buildRoomChangeStrips\()?this\._markDone\(this\._mergePersonalCourses\(/.test(JS), '今日 sessions 未接线');
need(/tomorrowSessions:\s*this\._mergePersonalCourses\(/.test(JS), '明日 tomorrowSessions 未接线'); const s1 = JS.match(/sessions:\s*(?:roomStrip\.buildRoomChangeStrips\()?this\._markDone\(this\._mergePersonalCourses\(([\s\S]*?)\)\)/);
const s2 = JS.match(/tomorrowSessions:\s*this\._mergePersonalCourses\(([\s\S]*?)\),\n/); need(s1 && /this\._filterSessions\(/.test(s1[1]), '今日：选修课必须并入「已过滤去重」的全班课次之后');
need(s2 && /this\._filterSessions\(/.test(s2[1]), '明日：选修课必须并入「已过滤去重」的全班课次之后'); }); pin('③ electiveList 与 dutyToday 并行拉取（不串行多等一个 RTT）', () => { need(/const pToday = api\.dutyToday\(/.test(JS), 'dutyToday 未拆成独立 promise');
need(/const pPersonal = this\._loadPersonalCourses\(\)/.test(JS), '选修课未并行发起'); need(/Promise\.all\(\[pToday, pPersonal\]\)/.test(JS), '未用 Promise.all 并行');
need(/api\.electiveList\(\{\}, \{[^}]*toast: false/.test(JS), '选修课未走 api.electiveList（须 toast:false）');
need(/_loadPersonalCourses\(\)[\s\S]*?\.catch\(\(\) => \{ this\._personalCourses = \[\]; \}\)/.test(JS), '选修课失败未兜空数组'); }); pin('④ 选修课不参与值日（sessionId=0 + isPersonal 标记）', () => {
const body = methodBody('_mergePersonalCourses', '_loadPersonalCourses'); need(/sessionId:\s*0/.test(body), '选修课 sessionId 必须为 0（不挂值日表）'); need(/isPersonal:\s*true/.test(body), '缺 isPersonal 标记');
need(/pid:\s*Number\(p\.id\)/.test(body), '缺 pid（供 wx:key 与 session 区分）'); need(/groupScope:\s*null/.test(body), '选修课不该有分组语义'); need(!/isMine:\s*true/.test(body), '选修课不得被置 isMine（否则会被算成"我的值日"）'); });
pin('⑤ 班长点选修课不弹「课堂情况」（否则是一份空名单）', () => { const m = JS.match(/onCourseTap\(e\)[\s\S]*?\n  \},/); need(m, '找不到 onCourseTap'); need(/if \(s\.isPersonal\) return;/.test(m[0]), 'onCourseTap 缺少 isPersonal 守卫');
need(m[0].indexOf('isPersonal') < m[0].indexOf('setData({'), '守卫必须在 setData 之前（否则弹层已开）'); });
pin('⑥ wx:key 用 JS 预计算的 `key` 字段（区分选修课且不写表达式）', () => {
const loops = WXML.match(/wx:for="\{\{(tomorrowSessions|sessions)\}\}"[^>]*wx:key="[^"]*"/g) || []; need(loops.length >= 3, '预期至少 3 处 wx:for（今日×2 分支 + 明日），实际 ' + loops.length); loops.forEach((l) => {
need(/wx:key="key"/.test(l), 'wx:key 必须是裸属性名 "key"：' + l.slice(0, 90)); need(!/\{\{/.test(l.replace(/wx:for="\{\{[^}]*\}\}"/, '')), 'wx:key 不得写表达式：' + l.slice(0, 90)); });
need(/_withRowKey\(arr\)\s*\{/.test(JS), '缺 _withRowKey 方法'); const kb = methodBody('_withRowKey', '_mergePersonalCourses'); need(/'s' \+ \(Number\(cur\.sessionId\)/.test(kb), '全班课次 key 未用 sessionId 前缀');
need(/'p' \+ \(Number\(cur\.pid\)/.test(kb), '选修课 key 未用 pid 前缀（sessionId 恒 0 会撞 key）'); const mb = methodBody('_mergePersonalCourses', '_loadPersonalCourses');
const wraps = (mb.match(/return this\._withRowKey\(out\)/g) || []).length; need(wraps >= 2, '今日/明日汇合点的两条 return 都要补 key（含 !dow 早退分支），实际 ' + wraps + ' 处'); }); pin('⑦ 选修课显「选修」角标，且不落进「全体」分支', () => {
const n = (WXML.match(/class="tag elective">选修<\/view>/g) || []).length; need(n >= 3, '「选修」角标应出现在 3 处（今日×2 + 明日），实际 ' + n);
need(/<view wx:if="\{\{item\.isPersonal\}\}" class="tag elective">选修<\/view>\s*<block wx:else>/.test(WXML), '「选修」必须用 block wx:else 与「A/B 组 / 全体」互斥');
need(/\.tag\.elective\s*\{/.test(WXSS), 'wxss 缺 .tag.elective 定义（check-wxss 会判 wxml 类无样式）'); }); pin('⑧ 周次过滤优先用后端 currentWeek（兜底才本地算）', () => { const body = methodBody('_mergePersonalCourses', '_loadPersonalCourses');
need(/Number\(weekNo\) \|\| tt\.weekOfDate/.test(body), '未「优先用后端 currentWeek，兜底本地算」'); need(/if \(!week\) return;/.test(body), '周次算不出来时应宁缺毋滥（直接返回）');
need(/tt\.matchesWeeks\(p\.weeks \|\| '', week, p\.weekRule \|\| 'ALL'\)/.test(body), '未按周次过滤选修课'); need(/const tt = require\('\.\.\/\.\.\/data\/timetable'\)/.test(JS), '首页未引入 tt 模块'); });
pin('⑨ 明日星期跨周回绕（周日→1，否则永远匹配不上）', () => { need(/return \(util\.todayWeekday\(\) % 7\) \+ 1;/.test(JS), '明日星期未回绕'); }); pin('⑩ 选修课从班级节次表补 periodTime（否则时间列退化成「第N节」）', () => {
const body = methodBody('_mergePersonalCourses', '_loadPersonalCourses'); need(/config\.periodTime/.test(body), '未读取班级 config.periodTime'); need(/ptMap\[/.test(body), '未按节次建时间映射（period → {start,end}）');
need(/periodTime:\s*[\s\S]{0,120}?start:\s*pt\.start/.test(body), '未用节次时间构造 periodTime.start'); need(/periodTime:\s*[\s\S]{0,120}?end:\s*pt\.end/.test(body), '未用节次时间构造 periodTime.end');
need(!/periodTime:\s*null\s*,?\s*\n/.test(body), 'periodTime 仍被写死为 null'); }); pin('⑪ 选修课行无常驻浅蓝底（11-02 决策：未到的课不上色，靠角标区分）', () => { const m = WXSS.match(/\.course-row\.personal\s*\{([^}]*)\}/);
need(m, '找不到 .course-row.personal 样式'); need(!/background(?:-color)?\s*:/.test(m[1]), '选修课行不应再有常驻背景色（11-02 用户要求未到的课不上色），实得 ' + m[1].trim()); need(/\.tag\.elective\s*\{/.test(WXSS), '缺少「选修」角标样式（选修课唯一的视觉区分）');
need(/\.course-row\.current\s*\{/.test(WXSS), '缺少当前课加深样式（唯一允许上色的行）'); }); console.log(''); if (fails.length) { console.log('[FAIL] ' + fails.length + ' 项未过'); process.exit(1); }
console.log('[PASS] 首页并入本人选修课门禁全过（' + pass + ' 项）');
  }],
  ["check-leave-realtime-courseinfo", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); let bad = 0; const ok = (m) => console.log('PASS  ' + m); const fail = (m) => { bad += 1; console.log('FAIL  ' + m); };
const chk = (c, m) => (c ? ok(m) : fail(m)); const COURSE_PATH = 'miniprogram/utils/course-info-text.js'; const HOME_JS = 'miniprogram/pages/home/index.js'; const HOME_WXML = 'miniprogram/pages/home/index.wxml';
const HOME_WXSS = 'miniprogram/pages/home/index.wxss'; const DUTY_JS = 'cloudfunctions/duty/index.js'; const ADJUST_JS = 'cloudfunctions/adjust/index.js'; const UTIL_JS = 'miniprogram/utils/util.js';
const js = read(HOME_JS); const course = read(COURSE_PATH); const wxml = read(HOME_WXML); const wxss = read(HOME_WXSS); const duty = read(DUTY_JS); const adjustSrc = read(ADJUST_JS); const util = read(UTIL_JS);
const strip = (src) => src
.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
.replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length)); const jsCode = strip(js); const wxmlCode = strip(wxml); console.log('── ① 请假卡：数字走实时口径，名单走日期口径');
const setFn = /_setLeaveHomeClass\(r\)\s*\{([\s\S]*?)\n  \},/.exec(js); chk(!!setFn, '能定位 _setLeaveHomeClass'); if (setFn) { const b = setFn[1]; chk(/const now = \(r && r\.now\) \|\| null;/.test(b),
    '⚠️ 读了后端返回的 `now`（实时口径；原来只读 stat，整个 now 被丢了）');
chk(/patch\.leaveHomeLeave = now\.leave;/.test(b), '⚠️⚠️ 卡片大数字 = now.leave（**实时**：此刻真在请假时段内）'); chk(/if \(now && now\.leave != null\)/.test(b), 'now 缺失时有独立分支处理'); chk(/patch\.leaveHomeHasNow = false;/.test(b),
'⚠️⚠️ now 缺失 ⇒ leaveHomeHasNow=false（而不是回落 stat —— 回落**正是这个 bug**）'); const elseBranch = /\} else \{([\s\S]*?)\n    \};?\s*$/m.exec(b.split('if (now && now.leave != null) {')[1] || '');
chk(!/leaveHomeLeave\s*=\s*stat\.leave/.test(b), "⚠️⚠️ 不存在「now 缺失时 leaveHomeLeave = stat.leave」的回落（那是 bug 本身）"); const rawOk = /leaveHomeRaw:\s*rows\s*[,}]/.test(b) || /patch\.leaveHomeRaw = rows\s*;/.test(b); chk(rawOk,
'⚠️⚠️ 名单（leaveHomeRaw/ListA/ListB）用**日期口径全列** rows，不做实时过滤'
+ '（写成 rows.filter(...) 就等于把已过时段的人从名单里抹掉）'); chk(/leaveHomeNowList = rows\.filter\(\(x\) => !x\.over\);/.test(b), '⚠️ 实时名单单独存 leaveHomeNowList（课堂情况弹层用它，与卡片数字同源）');
chk(/leaveHomeTotal = stat\.leave != null \? stat\.leave : rows\.length;/.test(b), '⚠️ 日期口径行数单独存 leaveHomeTotal（供「今日共 N 人请假」用，与名单行数恒等）'); }
chk(/const markOver = \(x\) => \{/.test(jsCode), '有 markOver：按「这一刻是否已过该请假的最后时段」标 over'); chk(/const today = util\.todayStr\(\);/.test(jsCode)
&& /const d1 = String\(x\.endDate \|\| x\.startDate \|\| today\);/.test(jsCode), '🔴⚠️⚠️ markOver 按**日期区间**判定（取 util.todayStr() 与 endDate）——'
+ '旧实现只比时钟、丢了 endDate ⇒ 多天假在最后一天之前就被误标（2026-10-10 报障）'); chk(/if \(today < d1\) return Object\.assign\(\{\}, x, \{ over: false \}\);/.test(jsCode), '🔴⚠️⚠️ 区间还有未来天数（today < endDate）⇒ over:false —— '
+ '**这正是「10-10~10-11 下午假」在 10-10 晚被误标已过的根因**'); chk(/if \(today > d1\) return Object\.assign\(\{\}, x, \{ over: true \}\);/.test(jsCode), '⚠️ 区间整体已过去（today > endDate）⇒ over:true（防御分支）');
chk(/if \(!x\.startTime && !x\.endTime\) return Object\.assign\(\{\}, x, \{ over: false \}\);/.test(jsCode), '⚠️⚠️ 整天假显式 over:false（两列都空时不能拿空串去比大小，否则整天假被误标成「已过时段」）'); chk(/over: now2 > String\(x\.endTime\)/.test(jsCode),
'⚠️ 今天=最后一天时：时钟越过 endTime 才算已过（不再用「不在 [startTime,endTime] 内」——'
+ '那会把「今天晚些时候才开始的假」也算已过）'); chk(/wx:if="\{\{item\.over\}\}" class="lv-over"/.test(wxml), '⚠️ wxml 渲染「已过时段」角标（不标的话用户看到「卡片 0 人、名单有人」却无解释）'); chk(/\.lv-over\s*\{[^}]*background:\s*var\(--bg-fill\)/.test(wxss),
'⚠️ .lv-over 用 token --bg-fill（**没有** --fill-2，写错不报错只是背景透明）'); chk(/_scheduleLeaveWindowTimer\(\)/.test(js), '有 _scheduleLeaveWindowTimer（实时数字得**自己会变**，只靠 onShow 的话用户盯着不动就永远不翻）');
const timerFn = /_scheduleLeaveWindowTimer\(\)\s*\{([\s\S]*?)\n  \},/.exec(js); chk(!!timerFn, '能定位 _scheduleLeaveWindowTimer'); if (timerFn) { const b = timerFn[1];
chk(/setTimeout/.test(b), '用的是 setTimeout **链**（不是 setInterval —— 后台补发一串过期请求）'); chk(/util\.clockNow\(\)/.test(b), '基准时间走 util.clockNow()（本地时区 HH:mm）');
chk(/waitMs = Math\.max\(1000,/.test(b), '⚠️ waitMs 有下限（差值为负/ 0 时不能立即触发死循环）'); chk(/this\._loadLeaveHome\(\)/.test(b), '到点重拉 leaveBoard'); chk(/if \(this\._leaveWinTimer\) \{ clearTimeout/.test(b), '重排前先清旧定时器（否则链会叠）'); }
chk(/onHide\(\)\s*\{[^}]*_leaveWinTimer/.test(jsCode), '🔴 onHide 里清定时器（页面切走仍触发 ⇒ 对已销毁实例 setData）'); chk(/onUnload[\s\S]{0,400}?_leaveWinTimer/.test(jsCode), '🔴 onUnload 里也清（最长可跨小时，不清就是泄漏）');
chk(/function clockNow\(\)/.test(util) && /seqOf, clockNow/.test(util), '⚠️ util.clockNow 存在且已导出（两个页面要用同一份，漂移的后果是「首页说在请假、名单说不在」）'); console.log(''); console.log('── ② 课堂情况弹窗');
const idFn = /_applyIdentity\(\)\s*\{([\s\S]*?)\n  \},/.exec(js); chk(!!idFn, '能定位 _applyIdentity'); if (idFn) { const b = idFn[1]; chk(/const canCourseInfo = canLeave && !isCounselor;/.test(b),
'⚠️⚠️ canCourseInfo = canLeave && !isCounselor（复用请假权限口径；辅导员视角是隐藏学生功能的）'); chk(/canCourseInfo[,:]/.test(b) && /(patch\.canCourseInfo = canCourseInfo|canCourseInfo[,:])/.test(b), 'canCourseInfo 进了 setData'); }
chk(/bindtap="onCourseTap"/.test(wxml), '课次行绑了 onCourseTap（**字面量**，不是插值）'); chk(!/bindtap="\{\{[^}]*[a-zA-Z]+Course|bindtap="\{\{canCourseInfo/.test(wxml), '⚠️ 课次行的 bindtap 不是插值（条件为假时会绑成一个**空 handler 名**：真机照样能点、'
+ '只是没反应 =「点了没反应又不报错」那类最难查的形态）'); chk(/wx:if="\{\{canCourseInfo\}\}"/.test(wxml) && /wx:else/.test(wxml), '⚠️ 课次行按权限**渲染两份**（从根上不存在「绑了空handler」这个分支）'); chk(/data-idx="\{\{ci\}\}"/.test(wxml), '行上带 data-idx（点哪一节要能取到）');
chk(/wx:for-index="ci"/.test(wxml), '⚠️ 显式 wx:for-index（要用下标反查 sessions，不写默认是 item）'); chk(/wx:for="\{\{sessions\}\}"/.test(wxml) && /wx:for="\{\{tomorrowSessions\}\}"/.test(wxml), '今日与明日课次都还在（明日**不做**弹窗，但不能把它的行删掉）');
const tmrTap = /<block wx:else>\s*<view wx:for="\{\{tomorrowSessions\}\}"[\s\S]{0,200}?bindtap/.test(wxml); chk(!tmrTap, '⚠️ 明日课次不绑 tap（明天还没上，不存在课堂情况）'); const pm = /page-meta[^>]*page-style="\{\{([^}]*)\}\}/.exec(wxml);
chk(!!pm && /courseInfoShow/.test(pm[1]), '⚠️⚠️ page-meta 的锁定表达式含 courseInfoShow（漏了 ⇒ 弹层开着页面还能滚）'); chk(/courseInfoText: ''/.test(js), 'data 里有 courseInfoText');
chk(/onCourseInfoCopy\(\)\s*\{([\s\S]*?)\n  \},/.test(js), '有 onCourseInfoCopy'); const copyFn = /onCourseInfoCopy\(\)\s*\{([\s\S]*?)\n  \},/.exec(js); if (copyFn) { const b = copyFn[1];
chk(/const t = this\.data\.courseInfoText \|\| '';/.test(b), '⚠️⚠️ 复制读的是 courseInfoText（与弹层预览同一个字段 ⇒ 不会「看到的≠复制的」）'); chk(/if \(!t\) \{ util\.toast/.test(b), '⚠️ 内容为空时拒绝复制并 toast（复制出去是残的比报错更糟）');
chk(/wx\.setClipboardData/.test(b) && /success/.test(b) && /fail/.test(b), '⚠️ setClipboardData 同时有 success/fail（fail 要给手动复制兜底）'); }
chk(/bindtap="onCourseInfoCopy"/.test(wxml), '弹层底部有复制按钮'); const buildFn = /function buildCourseInfoText\(s, roster, leaveList, attList, dayStr\)\s*\{([\s\S]*?)\n\}/.exec(course);
chk(!!buildFn, '能定位单一真源 buildCourseInfoText'); if (buildFn) { const b = buildFn[1]; const bc = strip(buildFn[1]); chk(/const scope = String\(\(s && s\.groupScope\) \|\| ''\)\.trim\(\);/.test(b),
'⚠️ 读课次 groupScope（空 = 全体课）'); chk(/const inScope = \(x\) => \(!scope \|\| String\(x\.groupTag \|\| ''\) === scope\);/.test(b), '⚠️⚠️ inScope 按 groupScope 过滤（单组课不能按全班算应到）');
chk(/const expected = rows\.filter\(inScope\)\.length;/.test(b), '⚠️ 应到 = 落在该组的在册人数'); chk(/const absentees = \(leaveList \|\| \[\]\)\.filter\(inScope\)\.filter\(overlap\);/.test(b), '⚠️⚠️ 请假者按「组口径 + 时段交集」两重过滤');
chk(/return String\(x\.startTime\) <= ce && String\(x\.endTime\) >= cs;/.test(b), '🔴⚠️⚠️ 时段交集判定：leaveStart <= courseEnd 且 leaveEnd >= courseStart'
+ '（去掉它 ⇒ 下午的课会把上午请假的人也算成缺勤）'); chk(/if \(!cs \|\| !ce\) return true;/.test(b), '⚠️ 课次没拿到 periodTime 时退化为「当天请假就算」（宁可多算不可漏算：'
+ '漏算会把缺席的人报成全勤）'); chk(!/x\.over/.test(bc),
    '🔴⚠️⚠️ `buildCourseInfoText` 的**代码**里不许用 `x.over` —— 它是「已过时段」不是「已撤销」；'
+ '用它过滤 ⇒ 上午的假到了下午被当成撤销 ⇒ 上午那节课实到 = 应到（用户实拍）'
    + '；⚠️ 必须判**剥注释后**的代码，否则上方那段解释 `over` 含义的注释会自己把自己判死');
chk(/已撤销.*不会出现在.*list|status = 'APPROVED'/.test(b) || /leaveHomeRaw/.test(b),
    '⚠️ 已撤销的记录由后端 `WHERE status = APPROVED` 挡掉，前端不重复判');
chk(/const actual = Math\.max\(0, expected - absentees\.length\);/.test(b), '实到 = 应到 − 请假数，且下限 0（不能是负数）'); chk(!/【|】/.test(bc), '⚠️⚠️ 用户明确要求：课堂情况文本首尾不带【】括号（初版加了，已去掉）');
chk(/const dateText = util\.md\(day\) \+ '星期' \+ util\.weekdayShort\(util\.weekdayOfNum\(day\)\);/.test(b), '⚠️ 第一行是「M月D日星期X」（中文星期，走 util.weekdayShort；日期由显式 day 算出）');
chk(/bigPeriodText\(s && s\.period\)/.test(b), '⚠️ 第二行大节描述走 bigPeriodText(period)'); chk(/'课程:' \+ \(\(s && s\.name\) \|\| ''\)/.test(b), '⚠️ 第三行是「课程:课程名」');
chk(/const isPublic = \(x\) => String\(x\.reason \|\| ''\) === 'PUBLIC';/.test(b), '⚠️⚠️ 公假按 reason=PUBLIC 分流（病假/事假/其他/老数据无事由都算请假人员）'); chk(/lines\.push\('请假人员：'\)/.test(b) && /lines\.push\('公假人员:'\)/.test(b),
'⚠️ 请假人员/公假人员两段标题（照用户模板的全角/半角冒号）'); chk(/if \(leaveRows\.length\)/.test(b) && /if \(publicRows\.length\)/.test(b), '⚠️⚠️ 空段整段省略（用户选的口径）：没有该类人员连标题都不写');
chk(/lines\.push\(\(x\.name \|\| ''\) \+ ' ' \+ String\(x\.studentNo \|\| ''\)\);/.test(b), '⚠️⚠️ 每行「姓名 空格 完整学号」（姓名在前、完整学号在后，照用户模板）'); chk(!/String\(x\.seq/.test(bc),
    '🔴⚠️ 不许拿 `seq`（后两位）当学号塞进文本 —— 模板要完整学号');
chk(/lines\.push\('无迟到旷课情况'\)/.test(b), '⚠️ 末行是「无迟到旷课情况」（无结尾括号）'); chk(/lines: text\.split\(/.test(b), '⚠️ 预览行由 text 拆出（看到的=复制的，单一真源产出）');
const boardBlock = /const list = rows\.map\(r => \(\{[\s\S]*?image: r\.leave_image \|\| ''\s*\}\)\);/.exec(adjustSrc); chk(!!boardBlock && /studentNo: String\(r\.student_no \|\| ''\)/.test(boardBlock[0]),
'🔴⚠️⚠️ 后端 leaveBoard 的行映射回 studentNo（SQL 早选了 m.student_no，'
+ '只是映射时漏了 ⇒ 前端拿到空串 ⇒ 复制出去少了学号，用户实拍）'); chk(!/'应到' \+ expected \+ '人'/.test(b), '旧文案「应到N人」已移除（新模板不要应到实到）'); chk(!/'课堂情况：正常'/.test(b), '旧文案「课堂情况：正常」已移除（新模板固定「无迟到旷课情况」）');
chk(/const expected = rows\.filter\(inScope\)\.length;/.test(b)
&& /const actual = Math\.max\(0, expected - absentees\.length\);/.test(b), '⚠️ 应到/实到仍计算（口径守卫），只是不写进新模板文本'); }
chk(/_buildCourseInfo\(s, roster, this\.data\.leaveHomeRaw \|\| \[\]\)/.test(js), '⚠️⚠️ 请假名单传的是 **leaveHomeRaw（日期口径全列）**，不是 leaveHomeNowList'
+ '（用户 2026-10-09 定：课堂情况问「这节课谁没来」，答「在这节课时段内请过假的人」；'
+ '用实时名单 ⇒ 上午的假下午就不算 ⇒ 那节上午的课被算成实到 = 应到，**这是本 bug 本身**）'); chk(/c\.name, c\.room, c\.teacher/.test(duty), '⚠️⚠️ sessionsOnDate 的 SELECT 带了 c.teacher（course 表本来就有这列，课表页已在用）'); chk(/teacher: s\.teacher \|\| ''/.test(duty),
"⚠️ 回 teacher 空串兜底（老课次没填教师名时前端能识别，而不是显示 undefined）"); chk(/class="ci-card"/.test(wxmlCode), '⚠️ 文本装进 .ci-card 卡片框（散在弹层背景上与全站 .card 不统一）'); chk(/wx:for="\{\{courseInfoLines\}\}"/.test(wxmlCode),
'⚠️⚠️ 弹层预览按 courseInfoLines 逐行渲染（新模板：日期/大节/课程/两段名单/末行）'); chk(!/\{\{classFullName \|\| leaveHomeClassName \|\| '（班级）'\}\}/.test(wxmlCode), '⚠️ 旧的班级名预览行已移除（新模板第一行是「M月D日星期X」，不再是班级全称）');
chk(/courseInfoLines: result\.lines/.test(jsCode) && /courseInfoLines: \[\]/.test(jsCode), '⚠️⚠️ courseInfoLines 由单一真源的 lines 接线且在 data 有初值（预览与复制同源，不会「看到的≠复制的」）');
const rosterWxss = read('miniprogram/pkg-manage/roster/index.wxss'); chk(/\.ci\s*\{[^}]*padding:\s*8rpx 32rpx 0;/.test(wxss),
  '🔴⚠️⚠️ `.ci` 左右有 32rpx 内边距（原来左右是 0 ⇒ 卡片贴到弹层边缘，'
+ '用户实拍「右侧大面积空白不好看」）；⚠️ 32rpx 是**全站标准**，别自造数值'); chk(/\.mb-detail-actions\s*\{[^}]*justify-content:\s*center;/.test(rosterWxss), '🔴⚠️⚠️ .mb-detail-actions 有 justify-content:center（.mb-abtn 固定 46% 是为**两个**按钮对称，'
+ '普通管理员只有「调至B组」一个 ⇒ 贴左；用户实拍要求居中对称）'); chk(/flex:\s*0 1 46%/.test(rosterWxss), '⚠️ .mb-abtn 仍是 46%（**不要**改成 flex:1 让它满宽 —— 调组是次要操作，满宽比「设为班委」更重）'); chk(/\.ci-foot\s*\{[^}]*padding-bottom:\s*calc\(114rpx/.test(wxss),
'🔴⚠️⚠️ .ci-foot 有底部让位 padding-bottom: calc(114rpx …)（悬浮 tabBar 会压住 footer，不让位则按钮点不到 —— 用户实拍）'); chk(/max\(env\(safe-area-inset-bottom\), 32px\)/.test(wxss),
'⚠️ 让位用 max(env(), 32px) 兜底（部分 WebView 不认 env()，照 duty-sheet 的同名处理）'); chk(/\.ci-card\s*\{[^}]*backdrop-filter:\s*var\(--glass-blur\)/.test(wxss), '⚠️ .ci-card 带 backdrop-filter（少它玻璃就不"透"，看着像块灰板）；写法照 app.wxss 的 .card');
chk(/background:\s*var\(--glass-bg\)/.test(wxss) && /var\(--r-md\)/.test(wxss), '⚠️ .ci-card 用全站玻璃令牌与圆角令牌（写死色值会与全站卡片漂移）'); chk(!/\.ci-prev\s*\{/.test(wxss), '⚠️ 旧的 .ci-prev 已移除（改成卡片框后它成了死样式）');
const HOME_JS_R = read(HOME_JS); chk(/classFullName: r\.className \|\| this\.data\.classFullName \|\| ''/.test(HOME_JS_R), '🔴⚠️⚠️ classFullName 来自 duty.home 的 className（首屏就有 = 零额外请求）');
chk(/SELECT name FROM `class` WHERE id = \?/.test(duty) && /className,/g.test(duty),
'🔴⚠️⚠️ duty 后端查 class 表并回 className'); chk(!/classFullName: \(r && r\.className\) \|\| ''/.test(HOME_JS_R), '🔴⚠️ **不再**从 leaveBoard 的 r.className 取（那个字段根本不存在 ⇒ 白留一层误导）'); const homeCode = HOME_JS_R
.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
.replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length)); chk(!/needClass/.test(homeCode), '🔴⚠️ 那个按需补拉班级名的分支已从**代码**里删掉（它拉的 leaveBoard 不返回 className ⇒ 纯白拉一次）'
+ '；⚠️ 判据必须剥注释再判，因为这个名字现在只出现在注释里'); chk(/\(s && s\.name\)|cls \|\| '（班级）'/.test(course), '占位仍是「（班级）」不是「本班」（后者像真名，会被直接发到群里；文本真源已迁到 utils）'); console.log(''); console.log('── ③ 变异自证：改坏一处必须被抓到（内存副本，不落盘）');
function judge(o) { o = o || {}; const vJs = o.js || js; const vCourse = o.course || course; const vWxml = o.wxml || wxml; const vWxss = o.wxss || wxss; const vDuty = o.duty || duty;
const vAdjustAll = o.adjust || adjustSrc; const vUtil = o.util || util; const c1 = strip(vJs); const c2 = strip(vWxml); let n = 0; const push = (x) => { if (!x) n += 1; };
const sf = /_setLeaveHomeClass\(r\)\s*\{([\s\S]*?)\n  \},/.exec(vJs); push(!!sf); if (sf) { const b = sf[1]; push(/const now = \(r && r\.now\) \|\| null;/.test(b)); push(/patch\.leaveHomeLeave = now\.leave;/.test(b));
push(/if \(now && now\.leave != null\)/.test(b)); push(/patch\.leaveHomeHasNow = false;/.test(b)); push(!/leaveHomeLeave\s*=\s*stat\.leave/.test(b));
push(/leaveHomeRaw:\s*rows\s*[,}]/.test(b) || /patch\.leaveHomeRaw = rows\s*;/.test(b)); push(/leaveHomeNowList = rows\.filter\(\(x\) => !x\.over\);/.test(b));
push(/leaveHomeTotal = stat\.leave != null \? stat\.leave : rows\.length;/.test(b)); }
push(/const markOver = \(x\) => \{/.test(c1)); push(/const today = util\.todayStr\(\);/.test(c1) && /const d1 = String\(x\.endDate \|\| x\.startDate \|\| today\);/.test(c1));
push(/if \(today < d1\) return Object\.assign\(\{\}, x, \{ over: false \}\);/.test(c1)); push(/if \(today > d1\) return Object\.assign\(\{\}, x, \{ over: true \}\);/.test(c1));
push(/if \(!x\.startTime && !x\.endTime\) return Object\.assign\(\{\}, x, \{ over: false \}\);/.test(c1)); push(/over: now2 > String\(x\.endTime\)/.test(c1)); push(/wx:if="\{\{item\.over\}\}" class="lv-over"/.test(c2));
push(/\.lv-over\s*\{[^}]*background:\s*var\(--bg-fill\)/.test(vWxss)); push(/_scheduleLeaveWindowTimer\(\)/.test(vJs)); const tf = /_scheduleLeaveWindowTimer\(\)\s*\{([\s\S]*?)\n  \},/.exec(vJs); push(!!tf); if (tf) {
const b = tf[1]; push(/setTimeout/.test(b)); push(/util\.clockNow\(\)/.test(b)); push(/waitMs = Math\.max\(1000,/.test(b)); push(/this\._loadLeaveHome\(\)/.test(b));
push(/if \(this\._leaveWinTimer\) \{ clearTimeout/.test(b)); }
push(/onHide\(\)\s*\{[^}]*_leaveWinTimer/.test(c1)); push(/onUnload[\s\S]{0,400}?_leaveWinTimer/.test(c1)); push(/function clockNow\(\)/.test(vUtil) && /seqOf, clockNow/.test(vUtil));
const idf = /_applyIdentity\(\)\s*\{([\s\S]*?)\n  \},/.exec(vJs); push(!!idf); if (idf) { const b = idf[1]; push(/const canCourseInfo = canLeave && !isCounselor;/.test(b));
push(/canCourseInfo[,:]/.test(b) && /(patch\.canCourseInfo = canCourseInfo|canCourseInfo[,:])/.test(b)); }
push(/bindtap="onCourseTap"/.test(c2)); push(!/bindtap="\{\{[^}]*[a-zA-Z]+Course|bindtap="\{\{canCourseInfo/.test(c2)); push(/wx:if="\{\{canCourseInfo\}\}"/.test(c2) && /wx:else/.test(c2));
push(/data-idx="\{\{ci\}\}"/.test(c2)); push(/wx:for-index="ci"/.test(c2)); push(/wx:for="\{\{sessions\}\}"/.test(c2) && /wx:for="\{\{tomorrowSessions\}\}"/.test(c2));
push(!/<block wx:else>\s*<view wx:for="\{\{tomorrowSessions\}\}"[\s\S]{0,200}?bindtap/.test(c2)); const pmx = /page-meta[^>]*page-style="\{\{([^}]*)\}\}/.exec(c2); push(!!pmx && /courseInfoShow/.test(pmx[1]));
push(/courseInfoText: ''/.test(vJs)); const cf = /onCourseInfoCopy\(\)\s*\{([\s\S]*?)\n  \},/.exec(vJs); push(!!cf); if (cf) { const b = cf[1]; push(/const t = this\.data\.courseInfoText \|\| '';/.test(b));
push(/if \(!t\) \{ util\.toast/.test(b)); push(/wx\.setClipboardData/.test(b) && /success/.test(b) && /fail/.test(b)); }
push(/bindtap="onCourseInfoCopy"/.test(c2)); const bf = /function buildCourseInfoText\(s, roster, leaveList, attList, dayStr\)\s*\{([\s\S]*?)\n\}/.exec(vCourse); push(!!bf); if (bf) { const b = bf[1];
const bcs = strip(bf[1]); push(/const scope = String\(\(s && s\.groupScope\) \|\| ''\)\.trim\(\);/.test(b)); push(/const inScope = \(x\) => \(!scope \|\| String\(x\.groupTag \|\| ''\) === scope\);/.test(b));
push(/const expected = rows\.filter\(inScope\)\.length;/.test(b)); push(/return String\(x\.startTime\) <= ce && String\(x\.endTime\) >= cs;/.test(b)); push(!/x\.over/.test(bcs));
push(/const absentees = \(leaveList \|\| \[\]\)\.filter\(inScope\)\.filter\(overlap\);/.test(b)); push(/const isPublic = \(x\) => String\(x\.reason \|\| ''\) === 'PUBLIC';/.test(b));
push(/lines\.push\('请假人员：'\)/.test(b) && /lines\.push\('公假人员:'\)/.test(b)); push(/lines\.push\(\(x\.name \|\| ''\) \+ ' ' \+ String\(x\.studentNo \|\| ''\)\);/.test(b)); push(!/String\(x\.seq/.test(bcs));
push(/lines\.push\('无迟到旷课情况'\)/.test(b)); push(!/【|】/.test(bcs) && /dateText,/.test(b) && /bigPeriodText\(s && s\.period\)/.test(b) && /'课程:'/.test(b));
push(/const dateText = util\.md\(day\) \+ '星期' \+ util\.weekdayShort\(util\.weekdayOfNum\(day\)\);/.test(b)); push(/lines: text\.split\(/.test(b));
const bb = /const list = rows\.map\(r => \(\{[\s\S]*?image: r\.leave_image \|\| ''\s*\}\)\);/.exec(vAdjustAll); push(!!bb && /studentNo: String\(r\.student_no \|\| ''\)/.test(bb[0]));
push(!!bb && /reason: r\.reason \|\| ''/.test(bb[0])); push(/const actual = Math\.max\(0, expected - absentees\.length\);/.test(b)); }
push(/_buildCourseInfo\(s, roster, this\.data\.leaveHomeRaw \|\| \[\]\)/.test(vJs)); push(/c\.name, c\.room, c\.teacher/.test(vDuty)); push(/teacher: s\.teacher \|\| ''/.test(vDuty)); push(/class="ci-card"/.test(c2));
push(/wx:for="\{\{courseInfoLines\}\}"/.test(c2)); push(!/\{\{classFullName \|\| leaveHomeClassName \|\| '（班级）'\}\}/.test(c2)); push(/courseInfoLines: result\.lines/.test(c1) && /courseInfoLines: \[\]/.test(c1));
push(/\.ci\s*\{[^}]*padding:\s*8rpx 32rpx 0;/.test(vWxss)); push(!/needClass/.test(c1)); const rosterW = read('miniprogram/pkg-manage/roster/index.wxss');
push(/\.mb-detail-actions\s*\{[^}]*justify-content:\s*center;/.test(rosterW)); push(/flex:\s*0 1 46%/.test(rosterW)); push(/classFullName: r\.className \|\| this\.data\.classFullName \|\| ''/.test(c1));
push(!/classFullName: \(r && r\.className\) \|\| ''/.test(c1));
  push(/SELECT name FROM `class` WHERE id = \?/.test(vDuty));
push(/\.ci-foot\s*\{[^}]*padding-bottom:\s*calc\(114rpx/.test(vWxss)); push(/max\(env\(safe-area-inset-bottom\), 32px\)/.test(vWxss)); push(/\.ci-card\s*\{[^}]*backdrop-filter:\s*var\(--glass-blur\)/.test(vWxss));
push(/background:\s*var\(--glass-bg\)/.test(vWxss) && /var\(--r-md\)/.test(vWxss)); push(!/\.ci-prev\s*\{/.test(vWxss)); return n; }
const MUT = [ { name: 'M1 now 缺失时回落到 stat（**这正是本 bug 本身**：老后端没 now 时显示错数字）', apply: () => ({ js: js.replace('patch.leaveHomeHasNow = false;',
'patch.leaveHomeHasNow = true;\n      patch.leaveHomeLeave = stat.leave != null ? stat.leave : rows.length;')
})
}, { name: 'M2 卡片数字改回读 stat（回到修这个 bug 之前的样子）', apply: () => ({ js: js.replace('patch.leaveHomeLeave = now.leave;', 'patch.leaveHomeLeave = stat.leave != null ? stat.leave : rows.length;')
})
}, { name: 'M3 名单也过滤成实时（已过时段的人从名单消失 ⇒ 用户以为漏了记录）', apply: () => ({ js: js.replace('leaveHomeRaw: rows,', 'leaveHomeRaw: rows.filter((x) => !x.over),')
})
}, { name: 'M4 整天假也标 over（两列都空时拿空串比大小 ⇒ 整天假被误标成「已过时段」）', apply: () => ({ js: js.replace('if (!x.startTime && !x.endTime) return Object.assign({}, x, { over: false });', '')
})
}, { name: 'M5 改成插值 bindtap（条件为假时绑成空 handler 名 ⇒ 点了没反应也不报错）', apply: () => ({ wxml: wxml.replace('bindtap="onCourseTap" data-idx="{{ci}}"', "bindtap=\"{{canCourseInfo ? 'onCourseTap' : ''}}\" data-idx=\"{{ci}}\"")
})
}, { name: 'M6 canCourseInfo 不排辅导员（辅导员也弹课堂情况，而他们的视角该隐藏学生功能）', apply: () => ({ js: js.replace('const canCourseInfo = canLeave && !isCounselor;', 'const canCourseInfo = canLeave;')
})
}, { name: 'M7 应到不按 groupScope 过滤（单组课按全班算 ⇒ 应到人数错一倍）', apply: () => ({ course: course.replace('const inScope = (x) => (!scope || String(x.groupTag || \'\') === scope);', 'const inScope = () => true;')
})
}, { name: 'M8 复制读的不是 courseInfoText（复制出去与弹层预览不一致）', apply: () => ({ js: js.replace("const t = this.data.courseInfoText || '';", "const t = this.data.courseInfoTitle || '';")
})
}, { name: 'M10 请假名单退回实时口径（上午的假下午就不算 ⇒ 实到 = 应到，**这正是用户实拍的现象**）', apply: () => ({ js: js.replace('this._buildCourseInfo(s, roster, this.data.leaveHomeRaw || []);',
'this._buildCourseInfo(s, roster, this.data.leaveHomeNowList || []);')
})
}, { name: 'M11 去掉时段交集判定（当天任何请假都算缺勤⇒ 下午的课把上午请假的人也算进去）', apply: () => ({ course: course.replace('return String(x.startTime) <= ce && String(x.endTime) >= cs;', 'return true;')
})
}, {
    name: 'M12 把 `x.over`（已过时段）当「已撤销」过滤（**本轮真 bug**：上午的假下午被丢 ⇒ 实到 = 应到）',
apply: () => ({ course: course.replace('const overlap = (x) => {', 'const overlap = (x) => {\n      if (x.over) return false;')
})
}, { name: 'M13 后端 leaveBoard 映射漏掉 studentNo（**本轮真 bug**：文本里少了学号）', apply: () => ({ adjust: adjustSrc.replace("        studentNo: String(r.student_no || ''),\n", '')
})
}, {
    name: 'M14 拿 `seq`（后两位）当学号顶替（模板要的是完整学号）',
apply: () => ({ course: course.replace("lines.push((x.name || '') + ' ' + String(x.studentNo || ''));", "lines.push((x.name || '') + ' ' + String(x.seq || ''));")
})
}, { name: 'M15 去掉日期区间守卫（today < endDate 也算已过 ⇒ **本轮 bug**：多天假在最后一天前就被误标）', apply: () => ({ js: js.replace('if (today < d1) return Object.assign({}, x, { over: false });', '')
})
}
]; let caught = 0; MUT.forEach((c) => { const before = judge(); if (before !== 0) { fail('变异「' + c.name + '」跑之前基线就不为 0（' + before + ' 条）—— 判据与实现已漂移，先修判据'); bad += 1; return; }
let over = {}; try { over = c.apply(); } catch (e) { fail('变异「' + c.name + '」构造失败：' + e.message); bad += 1; return; }
const orig = { js, course, wxml, wxss, duty, adjust: adjustSrc }; const touched = ['js', 'course', 'wxml', 'wxss', 'duty', 'adjust'].some((k) => over[k] && over[k] !== orig[k]); if (!touched) {
fail('变异「' + c.name + '」**没有真的改到源码**（锚点失效：replace 找不到就原样返回）'
+ ' ⇒ 门禁测的是原文件，这就是「变异没被抓到」的典型假通过。**先修锚点。**'); bad += 1; return; }
let n; try { n = judge(over); } catch (e) { fail('变异「' + c.name + '」跑挂了（' + e.message + '）—— 变异体必须能真跑'); bad += 1; return; }
if (n > 0) { ok('变异「' + c.name + '」被门禁抓到（' + n + ' 条判据翻红）'); caught += 1; }
else { fail('变异「' + c.name + '」**没被抓到** —— 判据失效'); bad += 1; }
}); if (caught === MUT.length) ok(MUT.length + '/' + MUT.length + ' 条变异全部被抓'); console.log(''); if (bad) { console.log('[FAIL] ' + bad + ' 项未通过'); process.exit(1); }
console.log('[PASS] 请假卡实时口径 / 课堂情况弹窗体检全部通过');
  }],
  ["check-period-count", async (fs, path, ROOT, console, process, E) => {
const assert = require('assert'); const R = ROOT; const read = (p) => fs.readFileSync(path.join(R, p), 'utf8'); const weekSrc = read('cloudfunctions/common/week.js');
const courseSrc = read('cloudfunctions/course/index.js'); const ttSrc = read('miniprogram/data/timetable.js'); const pageSrc = read('miniprogram/pages/timetable/index.js');
const wxmlSrc = read('miniprogram/pages/timetable/index.wxml'); const modCourseSrc = read('cloudfunctions/admin-web/lib/mod-course.js'); const appSrc = read('cloudfunctions/admin-web/public/app.js');
const indexSrc = read('cloudfunctions/admin-web/index.js'); let failed = 0;
function pin(name, fn) { try { fn(); console.log('  ✓ ' + name); }
catch (e) { failed++; console.log('  ✗ ' + name + ' → ' + e.message); }
}
pin('A1 week.js 导出 periodCount', () => { assert.ok(/function periodCount\(config\)/.test(weekSrc), 'periodCount 未定义'); assert.ok(/periodMap, periodCount,/.test(weekSrc), 'periodCount 未导出'); });
pin('A2 periodCount 兜底 5 + 上限 10（MAX_PERIOD_COUNT）', () => { assert.ok(/DEFAULT_PERIOD_COUNT\s*=\s*5/.test(weekSrc), '缺兜底 5'); assert.ok(/MAX_PERIOD_COUNT\s*=\s*10/.test(weekSrc), '缺上限 10'); });
pin('A2b periodCount 必须能吃 JSON **字符串**（mysql2 对 JSON 列返回字符串）', () => { assert.ok(/typeof arr === 'string'/.test(weekSrc), 'periodCount 未处理字符串形态');
assert.ok(/JSON\.parse\(arr\)/.test(weekSrc), 'periodCount 未解析 JSON 字符串'); }); pin('A3 course upsert 校验改用 week.periodCount(cfg)（不再 period<=5）', () => {
assert.ok(/const nPeriods = week\.periodCount\(cfg\)/.test(courseSrc), 'upsert 未用 periodCount'); assert.ok(/period >= 1 && period <= nPeriods/.test(courseSrc), 'upsert 仍写死上界');
const hits = courseSrc.match(/period >= 1 && period <= 5/g) || []; assert.ok(hits.length === 0, 'course 仍有 ' + hits.length + ' 处 period<=5'); }); pin('A4 course applyTimetable 同样用 periodCount', () => {
assert.ok(/const nPeriods2 = week\.periodCount\(cfg\)/.test(courseSrc), 'apply 未用 periodCount'); }); pin('B1 data/timetable.js 有 setPeriods / periodCount / MAX_PERIOD 并导出', () => {
assert.ok(/function setPeriods\(periodTime\)/.test(ttSrc), '缺 setPeriods'); assert.ok(/const periodCount = \(\) => _periodCount;/.test(ttSrc), '缺 periodCount 读取');
assert.ok(/const MAX_PERIOD = 10;/.test(ttSrc), '缺 MAX_PERIOD'); assert.ok(/setPeriods,/.test(ttSrc) && /periodCount,/.test(ttSrc) && /MAX_PERIOD,/.test(ttSrc), '未导出三者'); });
pin('B2 replaceSessions 校验用 MAX_PERIOD（不再写死 5）', () => { const fn = ttSrc.slice(ttSrc.indexOf('function replaceSessions'), ttSrc.indexOf('function classDateOf'));
assert.ok(/s\.period >= 1 && s\.period <= MAX_PERIOD/.test(fn), 'replaceSessions 上限未用 MAX_PERIOD'); assert.ok(!/period <= 5/.test(fn), 'replaceSessions 仍写死 5'); });
pin('C1 课表页网格行数不再写死（读 tt.periodCount 并按本周实际节次取大者）', () => { assert.ok(/Math\.max\(1, tt\.periodCount\(\), maxUsedPeriod\)/.test(pageSrc), '缺 nPeriods = max(1, tt.periodCount(), maxUsedPeriod)（配置节次数与本周实际取大者）');
assert.ok(/maxUsedPeriod = \(courses \|\| \[\]\)\.reduce/.test(pageSrc), '缺 maxUsedPeriod（本周实际最高节次）计算'); assert.ok(/if \(c\.movedOut\) return mx;/.test(pageSrc), 'maxUsedPeriod 未排除「调出」的课');
assert.ok(/p <= nPeriods/.test(pageSrc), '网格循环未用 nPeriods'); assert.ok(/if \(p < 1 \|\| p > nPeriods\) return;/.test(pageSrc), '过滤未用 nPeriods'); assert.ok(!/p <= 5; p\+\+\)/.test(pageSrc), '仍有 p<=5 硬编码循环');
assert.ok(!/p > 5\) return;/.test(pageSrc), '仍有 p>5 硬编码过滤'); }); pin('C2 class.list 结果带 periodTime，且按班重算节次数', () => { assert.ok(/periodTime: c\.periodTime \|\| \[\]/.test(pageSrc), 'chips 未带 periodTime');
assert.ok(/_syncPeriodCount\(classId\)/.test(pageSrc), '缺 _syncPeriodCount'); const calls = pageSrc.match(/this\._syncPeriodCount\(/g) || [];
assert.ok(calls.length >= 2, '_syncPeriodCount 调用点只有 ' + calls.length + ' 处（应含初载与切班）'); }); pin('C3 wxml：节次选择器读 periodChips、骨架屏读 periods，无 [1,2,3,4,5] 硬编码', () => {
const chips = wxmlSrc.slice(wxmlSrc.indexOf('f-chips')); assert.ok(/wx:for="\{\{periodChips\}\}"/.test(chips), '节次选择器未用 periodChips'); const skel = wxmlSrc.slice(wxmlSrc.indexOf('wx:elif="{{loading}}"'));
const head = skel.slice(0, 400); assert.ok(/wx:for="\{\{periods\}\}"/.test(head) ||
/wx:for="\{\{periods\.length \? periods : [A-Za-z_$][\w$]*\}\}"/.test(head), '骨架屏未用 periods（允许 periods 或 periods.length ? periods : 兜底变量）');
assert.ok(!/wx:for="\{\{\[1,2,3,4,5\]\}\}"/.test(wxmlSrc), '仍有 [1,2,3,4,5] 硬编码'); assert.ok(!/1-2 上午 · 3-4 下午 · 5 晚上/.test(wxmlSrc), '节次提示仍写死 5 节口径'); }); pin('D1 mod-course 的 period 校验改读班级配置（新增与编辑同口径）', () => {
assert.ok(/period >= 1 && period <= 5/.test(modCourseSrc) === false, 'mod-course 仍写死 period<=5'); assert.ok(/timetableWeek\.periodCount\(/.test(modCourseSrc), 'mod-course 未用 week.periodCount');
assert.ok(/async function classPeriodCfg\(pool, classId\)/.test(modCourseSrc), '缺 classPeriodCfg 取本班 period_time'); const upd = modCourseSrc.slice(modCourseSrc.indexOf('async function updateSession'),
modCourseSrc.indexOf('async function', modCourseSrc.indexOf('async function updateSession') + 10)); assert.ok(/timetableWeek\.periodCount\(/.test(upd), 'updateSession 未按本班配置校验（编辑比新增严 ⇒ 只能删不能改）');
assert.ok(/before\.period/.test(upd), 'updateSession 未容错「课次原本就是这个大节」'); }); pin('D2 admin-web 解析器上限放宽到 10（否则第 6 节整行被丢）', () => { assert.ok(/period > 10\) continue/.test(appSrc), '解析器上限未放宽');
assert.ok(!/period > 5\) continue/.test(appSrc), '解析器仍写死 5'); }); pin('D3 admin-web 大节下拉按本班 periodTime 生成（periodOptions）', () => { assert.ok(/function periodOptions\(cls, mustInclude\)/.test(appSrc), '缺 periodOptions');
const add = appSrc.slice(appSrc.indexOf('function openAddDialog')); assert.ok(/periodOptions\(cls\)/.test(add), '添加弹层未用 periodOptions'); const edit = appSrc.slice(appSrc.indexOf('function openSessionDialog'));
assert.ok(/periodOptions\(currentClass\(\), r\.period\)/.test(edit), '编辑弹层未传 mustInclude'); assert.ok(!/\[1, 2, 3, 4, 5\]\.map/.test(appSrc), 'app.js 仍有 [1,2,3,4,5].map 硬编码'); });
pin('D4 /api/me 的班级清单放行 periodTime 与 mainRoom', () => { const meIdx = indexSrc.indexOf("app.get('/api/me'"); assert.ok(meIdx > 0, '找不到 /api/me 路由'); const nextRoute = indexSrc.indexOf("\napp.", meIdx + 10);
const meBlock = indexSrc.slice(meIdx, nextRoute > 0 ? nextRoute : meIdx + 3000); assert.ok(/periodTime:\s*c\.periodTime/.test(meBlock), '/api/me 未放行 periodTime（下拉只能走兜底 5 项）');
assert.ok(/mainRoom:\s*c\.mainRoom/.test(meBlock), '/api/me 未放行 mainRoom'); assert.ok(!/classes: classes\.map\(\(c\) => \(\{ id: c\.id, name: c\.name, isActive: c\.isActive \}\)\)/.test(meBlock),
'/api/me 仍是三字段精简映射（会丢 periodTime）'); }); pin('D5 保存班级配置后必须刷新 state.classes（否则当次不生效）', () => { assert.ok(/function refreshClasses\(\)/.test(appSrc), '缺 refreshClasses');
const saveIdx = appSrc.indexOf("api('/api/classes/' + id, { method: 'POST'"); assert.ok(saveIdx > 0, '找不到班级保存调用'); const after = appSrc.slice(saveIdx, saveIdx + 400);
assert.ok(/refreshClasses\(\)\.then\(reload\)/.test(after), '保存后未刷新班级清单（改了配置当次不生效）'); assert.ok(!/toast\('已保存', 'ok'\); reload\(\);/.test(after), '保存后仍是裸 reload()（不重拉 /api/me）'); });
pin('D6 后台课表页无「保洁」死代码（过滤 CLEAN 后不应留标签分支）', () => { assert.ok(/r\.kind !== 'CLEAN'/.test(appSrc), '课表页不再过滤 CLEAN 课次'); assert.ok(!/tag-clean/.test(appSrc), '仍有 tag-clean 标签分支（被 filter 掉，永不命中的死代码）'); });
pin('F1 后端 parseWeeks 支持区间 6-13', () => { const src = weekSrc.slice(weekSrc.indexOf('function parseWeeks'), weekSrc.indexOf('function', weekSrc.indexOf('function parseWeeks') + 20));
assert.ok(src.indexOf('(\\d+)\\s*-\\s*(\\d+)') >= 0, 'parseWeeks 缺区间分支 /^(\\d+)\\s*-\\s*(\\d+)$/'); assert.ok(/for \(let i = a; i <= b; i\+\+\)/.test(src), 'parseWeeks 未做区间展开');
assert.ok(/isWeeksBlank\(weeks\)/.test(src), 'parseWeeks 丢了 isWeeksBlank 前置判断'); const tSrc = ttSrc.slice(ttSrc.indexOf('function matchesWeeks'), ttSrc.indexOf('/**', ttSrc.indexOf('function matchesWeeks')));
assert.ok(tSrc.indexOf('(\\d+)\\s*-\\s*(\\d+)') >= 0, '端上 matchesWeeks 的区间正则与后端不一致'); }); pin('F2 端上 matchesWeeks 支持区间 6-13（与后端同口径）', () => {
const src = ttSrc.slice(ttSrc.indexOf('function matchesWeeks'), ttSrc.indexOf('/**', ttSrc.indexOf('function matchesWeeks'))); assert.ok(/\\d\+/.test(src) && /for \(let i = a; i <= b; i\+\+\)/.test(src),
'端上 matchesWeeks 未做区间展开 ⇒ 课表页看不到 6-13 周的课'); }); pin('F3 后台新增课次时周次归一化后再落库', () => { assert.ok(/timetableWeek\.parseWeeks\(/.test(modCourseSrc), 'addSession 未用 parseWeeks 归一化周次（裸区间会入库）'); });
pin('F4 allSessions 回传 duty_count（端上不写死 2）', () => { const coSrc = read('cloudfunctions/course/index.js'); const seg = coSrc.slice(coSrc.indexOf('allSessions'), coSrc.indexOf('shiftList'));
assert.ok(/s\.duty_count/.test(seg), 'allSessions 的 SQL 未取 duty_count ⇒ 端上只能写死 2'); assert.ok(/dutyCount:\s*r\.duty_count/.test(seg), 'allSessions 返回未带 dutyCount');
const occ = (ttSrc.match(/dutyCount:\s*2,/g) || []).length; assert.ok(occ === 0, 'data/timetable.js 仍有 ' + occ + ' 处 dutyCount: 2 写死'); }); pin('E1 变异自证：replaceSessions 上限写回字面量 5 ⇒ B2 判据必须红', () => {
const mutated = ttSrc.replace(
/s\.period >= 1 && s\.period <= MAX_PERIOD/, 's.period >= 1 && s.period <= 5'
); assert.ok(mutated !== ttSrc, '变异未生效（锚点漂移，需更新判据）'); const fn = mutated.slice(mutated.indexOf('function replaceSessions'), mutated.indexOf('function classDateOf'));
const stillOk = /s\.period >= 1 && s\.period <= MAX_PERIOD/.test(fn) && !/period <= 5/.test(fn); assert.ok(!stillOk, '变异后判据仍判绿 ⇒ 判据抓不住回退（需改锚点）'); }); pin('E2 变异自证：前端 p>5 硬编码 ⇒ C1 判据必须红', () => {
const mutated = pageSrc.replace('if (p < 1 || p > nPeriods) return;', 'if (p < 1 || p > 5) return;'); assert.ok(mutated !== pageSrc, '变异未生效'); assert.ok(!/p > nPeriods/.test(mutated), '变异后 C1 判据仍判绿 ⇒ 抓不住回退'); });
console.log(failed ? '\n[FAIL] ' + failed + ' 项未过' : '\n[PASS] 大节数动态化门禁全过'); process.exit(failed ? 1 : 0);
  }],
  ["check-today-course", async (fs, path, ROOT, console, process, E) => {
const R = path.join(ROOT, 'miniprogram'); const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const readM = (p) => fs.readFileSync(path.join(R, p), 'utf8'); let failed = 0;
function ok(msg) { console.log('PASS  ' + msg); }
function bad(msg) { failed += 1; console.log('FAIL  ' + msg); }
function assertTrue(cond, msg) { if (cond) ok(msg); else bad(msg); }
console.log('\n── ① duty.today：按实际上课日期算今日 / 明日课次'); const dutyCf = read('cloudfunctions/duty/index.js'); assertTrue(/const sessionsOnDate = \(targetDate\) => \{/.test(dutyCf),
'抽出 sessionsOnDate(targetDate)：今日 / 明日共用同一套判定'); assertTrue(/week\.getWeek\(cfg\.termStart, targetDate\)/.test(dutyCf), '按目标日期重算周次（周日的明天是下周一，跨周天然正确）');
assertTrue(/week\.resolveSlot\(s\.id, s\.day_of_week, s\.period, targetWk, shifts\)/.test(dutyCf), '过 resolveSlot：临时调课 OFF 不出现、MOVE 用挪过去的星期 / 节次');
assertTrue(/week\.classDateOf\(cfg, targetWk, (?:slot\.)?day, cal\) !== targetDate/.test(dutyCf), '用 classDateOf(...) === targetDate 判定「这一节到底上不上在目标日期」'); assertTrue(/week\.incomingOf\(shifts, targetWk\)/.test(dutyCf)
&& /push\(s, Number\(ov\.toDay\)[\s\S]{0,80}Number\(ov\.toPeriod\)/.test(dutyCf), '跨周补课也进今日 / 明日课次（incomingOf 追加，落在 to_day/to_period）'); assertTrue(/week\.loadCalendar\(pool\)/.test(dutyCf),
'先 loadCalendar 拿校历（holidays / shifts / makeup）'); assertTrue(!/const weekday = week\.weekdayOf\(today\)/.test(dutyCf), '已删掉旧的「只比星期几」实现（放假的工作日不会再列出当天课次）');
assertTrue(/const todaySessions = sessionsOnDate\(today\);/.test(dutyCf)
&& /const tomorrowSessions = sessionsOnDate\(tomorrow\);/.test(dutyCf), '今日 / 明日都走 sessionsOnDate'); assertTrue(/const tomorrow = week\.fmtDate\(new Date\(Date\.now\(\) \+ DAY_MS\)\);/.test(dutyCf),
'明天 = fmtDate(Date.now() + DAY_MS)（fmtDate 内部已 +8h，不能再加一次）'); assertTrue(/^\s*tomorrow,$/m.test(dutyCf) && /^\s*tomorrowSessions,$/m.test(dutyCf), 'duty.today 返回值里带上 tomorrow / tomorrowSessions');
assertTrue(/if \(s\.group_scope && myTag && s\.group_scope !== myTag\) return;/.test(dutyCf), '分组课只算自己那组（A 组同学不会在首页看到 B 组课）'); assertTrue(/out\.sort\(\(a, b\) => a\.period - b\.period\);/.test(dutyCf), '课次按节次升序');
console.log('\n── ② 首页：今日无课 + 明日课次卡片'); const homeWxml = readM('pages/home/index.wxml');
function auditNoCourse(wxml) { const p = []; const texts = []; const re = /class="no-course"[^>]*>([^<]*)<\/view>/g; let m; while ((m = re.exec(wxml))) texts.push(m[1]); if (texts.length < 2) {
p.push('首页 .no-course 空态不是两个（今日 / 明日各一），实际 ' + texts.length + ' 个'); }
texts.forEach((t, i) => { if (!/无课/.test(t)) p.push('第 ' + (i + 1) + ' 个 .no-course 空态不含「无课」：' + JSON.stringify(t)); }); if (/今天没有课/.test(wxml)) p.push('旧文案「今天没有课」又回来了'); const tm = wxml.indexOf('明日课次');
if (tm < 0) p.push('找不到「明日课次」卡片标题'); else if (texts.length >= 2) { const firstAfterTm = wxml.slice(tm).search(/class="no-course"/); if (firstAfterTm < 0) p.push('「明日课次」卡片内没有 .no-course 空态'); }
return p; }
{ const problems = auditNoCourse(homeWxml); if (problems.length) problems.forEach(x => bad(x)); else ok('今日 / 明日各有一个含「无课」的 .no-course 空态，且明日那个在「明日课次」卡片内'); }
assertTrue(/<text class="card-title">明日课次<\/text>/.test(homeWxml), '今日课次下方新增「明日课次」卡片'); assertTrue(/<text class="card-sub">\{\{tomorrowText\}\}<\/text>/.test(homeWxml), '明日课次卡片头右侧显示日期（tomorrowText）');
assertTrue(/wx:for="\{\{tomorrowSessions\}\}" wx:key="key"/.test(homeWxml)
&& /class="course-row/.test(homeWxml), '明日课次用与今日课次同一套 course-row 渲染（wx:key 用 JS 预计算的 key 字段）'); const homeJs = readM('pages/home/index.js');
assertTrue(/tomorrowSessions: \[\],/.test(homeJs) && /tomorrowText: '',/.test(homeJs), 'data 里有 tomorrowSessions / tomorrowText');
assertTrue(/tomorrowSessions: this\._mergePersonalCourses\(\s*this\._filterSessions\(r\.tomorrowSessions \|\| \[\]/.test(homeJs), '明日课次同样过 _filterSessions（与今日课次一致，可带分组 tag 参数）；选修课合并在其后');
assertTrue(/const groupTag = \(r\.member && r\.member\.groupTag\) \|\| this\._groupTag\(\);/.test(homeJs), '首页课次分组可见性取 dutyToday 返回的 member.groupTag（模拟态下不被超管本人组串掉）');
assertTrue(/!s\.groupScope \|\| s\.groupScope === t/.test(homeJs), '前端 _filterSessions 按分组过滤：仅保留「本组 + 全体」课次'); assertTrue(/list\.filter\(s => !s\.groupScope\)/.test(homeJs), '无分组时仅保留「全体」课次（班委/超管未分到 A/B 也不该把两组课都列出来）');
assertTrue(/tomorrowText: this\._fmtDay\(r\.tomorrow\)/.test(homeJs), 'tomorrowText 由 r.tomorrow 格式化而来'); assertTrue(/_fmtDay\(dateStr\) \{[\s\S]{0,400}月[\s\S]{0,200}周/.test(homeJs),
'_fmtDay 把 2026-09-25 渲染成「9月25日 周五」'); assertTrue(/\['日',\s*'一',\s*'二',\s*'三',\s*'四',\s*'五',\s*'六'\]\[d\.getDay\(\)\]/.test(homeJs), '_fmtDay 用本地日期取星期（不走 Date.parse，避免时区偏一天）');
const homeWxss = readM('pages/home/index.wxss'); assertTrue(/\.card-sub \{/.test(homeWxss), '首页 wxss 有 .card-sub（明日课次卡片头右侧日期）'); console.log('\n── ③ 自证：空态判据锁意图但不放水'); {
assertTrue(auditNoCourse(homeWxml).length === 0, '好样本：现有源码无问题（不误报）'); const reword = homeWxml
.replace('今天无课🎉', '今日全天无课安排')
.replace('明日无课🎉', '明天暂时无课'); assertTrue(reword !== homeWxml && auditNoCourse(reword).length === 0, '改措辞 / 去 emoji（「今天无课🎉」→「今日全天无课安排」）→ 仍判过（不锁死用户可见文案）'); const legacy = homeWxml.replace('今天无课🎉', '今天没有课');
assertTrue(auditNoCourse(legacy).length > 0, '变异 1：退回旧文案「今天没有课」→ 被抓住'); const oneState = homeWxml.replace('<view wx:else class="no-course">明日无课🎉</view>', '');
assertTrue(oneState !== homeWxml && auditNoCourse(oneState).length > 0, '变异 2：删掉明日空态（只剩一个 .no-course）→ 被抓住'); const wrongText = homeWxml.replace('明日无课🎉', '暂无');
assertTrue(auditNoCourse(wrongText).length > 0, '变异 3：明日空态不含「无课」→ 被抓住'); }
console.log('\n' + (failed ? `✗ ${failed} 项未通过` : '✓ 首页今日 / 明日课次自检全部通过'));
process.exit(failed ? 1 : 0);
  }],
  ["check-trial-demo-session", async (fs, path, ROOT, console, process, E) => {
const APP = fs.readFileSync(path.join(ROOT, 'miniprogram', 'app.js'), 'utf8'); const strip = (s) => String(s || '')
.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
.replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length));
function judge(src) { const s = strip(src); const p = []; if (/api\.reviewDemo\(\s*\{\s*quick:\s*true\s*\}/.test(s)) { p.push('A app 启动仍会自动进演示（应删除，改为口令页 + 手动一键体验）'); }
if (!/_isTrial\(\)\s*&&\s*[A-Za-z_]\.demo/.test(s)) { p.push('B 缺「体验版 + 演示态」判定（冷启动应清演示留存在口令页）'); }
if (!/switchAccount\(\s*\{\s*memberId:\s*0\s*\}/.test(s)) { p.push('C 冷启动未清 impersonation（switchAccount memberId:0）'); }
if (!/_goBind\(\)/.test(s)) { p.push('D 缺 _goBind（未绑定应回口令页）'); }
return p; }
let bad = 0; const probs = judge(APP); if (probs.length) { probs.forEach((x) => { console.log('FAIL  ' + x); bad += 1; }); }
else console.log('PASS  A 不自动进演示 / B 体验版冷启动清演示 / C 清 impersonation / D 未绑定回口令页');
function mut(label, mutate, predicate) { const before = predicate(APP); const after = mutate(APP); if (after === APP) { console.log('FAIL  变异「' + label + '」没改到源码（锚点失效）'); bad += 1; return; }
const a = predicate(after); if (before === true && a === false) console.log('PASS  变异「' + label + '」被抓'); else { console.log('FAIL  变异「' + label + '」未被抓（before=' + before + ' after=' + a + '）'); bad += 1; }
}
mut('启动塞回自动进演示', (s) => s.replace('      if (this._isTrial() && g.demo) {', '      if (false) { await api.reviewDemo({ quick: true }, { toast: false }); }\n      if (this._isTrial() && g.demo) {'),
(s) => !/api\.reviewDemo\(\s*\{\s*quick:\s*true\s*\}/.test(strip(s))); mut('删掉冷启动清演示判定', (s) => s.replace('this._isTrial() && g.demo', 'false'), (s) => /_isTrial\(\)\s*&&\s*[A-Za-z_]\.demo/.test(strip(s)));
mut('清演示改用错的 memberId', (s) => s.replace('api.switchAccount({ memberId: 0 }, { toast: false })', 'api.switchAccount({ memberId: 9 }, { toast: false })'),
(s) => /switchAccount\(\s*\{\s*memberId:\s*0\s*\}/.test(strip(s))); console.log(''); if (bad) { console.log('[FAIL] ' + bad + ' 项未过'); process.exit(1); }
console.log('[PASS] 体验版演示态留存门禁全过');
  }],
  ["check-week-quickpick", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const FILES = { wsJs: 'miniprogram/components/week-switcher/index.js', wsWxml: 'miniprogram/components/week-switcher/index.wxml',
wsWxss: 'miniprogram/components/week-switcher/index.wxss', dutyJs: 'miniprogram/pages/duty/index.js', dutyWxml: 'miniprogram/pages/duty/index.wxml', dutyWxss: 'miniprogram/pages/duty/index.wxss',
manualJs: 'miniprogram/pkg-manage/manual/index.js', manualWxml: 'miniprogram/pkg-manage/manual/index.wxml', manualWxss: 'miniprogram/pkg-manage/manual/index.wxss', speechJs: 'miniprogram/pkg-manage/speech/index.js',
speechWxml: 'miniprogram/pkg-manage/speech/index.wxml', speechWxss: 'miniprogram/pkg-manage/speech/index.wxss'
}; const S = {}; Object.keys(FILES).forEach((k) => { S[k] = read(FILES[k]); });
function stripJs(s) { return String(s || '').replace(/\/\*[\s\S]*?\*\//g, '')
.replace(/(^|[^:])\/\/[^\n]*/g, '$1'); }
function stripWxml(s) { return String(s || '').replace(/<!--[\s\S]*?-->/g, ''); }
function stripWxss(s) { return String(s || '').replace(/\/\*[\s\S]*?\*\//g, ''); }
function methodBody(js, name, indent) { const n = ' '.repeat(indent); let i = js.indexOf('\n' + n + name + '('); if (i < 0) i = js.indexOf(n + name + '('); if (i < 0) return ''; const rest = js.slice(i);
const re = new RegExp('\\n' + n + '[a-zA-Z_$][\\w$]*\\('); const next = rest.slice(1).search(re); return next < 0 ? rest : rest.slice(0, next + 1); }
const PAGES = [ { key: 'duty', total: 18, secondary: false }, { key: 'manual', total: 16, secondary: true }, { key: 'speech', total: 16, secondary: true }
];
function judge(X) { const out = []; const p = (cond, msg) => { if (!cond) out.push(msg); }; const wsJs = stripJs(X.wsJs); const wsWxml = stripWxml(X.wsWxml); const wsWxss = stripWxss(X.wsWxss);
p(/isCurrent:\s*Number\(this\.data\.current\) === wk/.test(wsJs), '组件 _calc 未派生 isCurrent'); const back = methodBody(wsJs, 'onBackToCurrent', 4); p(!!back, 'week-switcher 缺 onBackToCurrent 方法'); if (back) {
p(/if \(this\.data\.locked\) return;/.test(back), '回本周未做锁定态拦截'); p(/Number\(this\.data\.current\)/.test(back), '回本周未取 current（当前周）'); p(/triggerEvent\('change', \{ week: wk \}\)/.test(back), '回本周未发 change（必须走同一条换周路径）');
}
p(!/^\s{4}(id|class|style|slot):\s*\{/m.test(wsJs), '组件属性使用了保留名 id/class/style/slot（M3 静默失败）'); p(/catchtap="onBackToCurrent"/.test(wsWxml), '回本周未用 catchtap（会冒泡同时打开周次网格）');
p(/wx:if="\{\{isCurrent\}\}"[\s\S]{0,400}wx:else[^>]*ws-back/.test(wsWxml), '非当前周未在「本周」槽位渲染回本周'); p(/locked \? 'off'/.test(wsWxml), '锁定态未渲染禁用态'); p(/回本周/.test(wsWxml), '回本本文案缺失');
p(/\.ws-back\s*\{/.test(wsWxss), 'WXSS 缺 .ws-back 胶囊样式'); p(/\.ws-back\.off\s*\{/.test(wsWxss), 'WXSS 缺 .ws-back.off 锁定态样式'); p(/\.ws-sub\s*\{[^}]*flex-wrap:\s*nowrap/.test(wsWxss), '.ws-sub 未禁换行（小屏会拆行/裁切）');
p(/\.ws-odd\s*\{[^}]*white-space:\s*nowrap/.test(wsWxss), '.ws-odd 未禁折行'); p(/\.ws-back\s*\{[\s\S]{0,300}var\(--brand,/.test(wsWxss), '回本周颜色未用令牌且缺兜底（M3）'); PAGES.forEach((pg) => { const js = stripJs(X[pg.key + 'Js']);
const wxml = stripWxml(X[pg.key + 'Wxml']); const wxss = stripWxss(X[pg.key + 'Wxss']); const tag = pg.key; p(/weekPickerShow: false/.test(js), tag + ' data 缺 weekPickerShow 初值');
p(/weekList: \[\]/.test(js), tag + ' data 缺 weekList 初值'); const open = methodBody(js, 'onWeekPick', 2); p(!!open, tag + ' 缺 onWeekPick'); if (open) {
p(/for \(let i = 1; i <= total; i\+\+\) list\.push\(i\)/.test(open), tag + ' 周次网格未按 1~totalWeeks 现算'); p(/weekList: list, weekPickerShow: true/.test(open), tag + ' 打开弹层未带周次网格'); }
const close = methodBody(js, 'onWeekPickerClose', 2); p(/weekPickerShow: false/.test(close), tag + ' 缺关闭周次弹层'); const pick = methodBody(js, 'onPickWeek', 2); p(!!pick, tag + ' 缺 onPickWeek'); if (pick) {
p(/this\.onWeekChange\(\{ detail: \{ week: wk \} \}\)/.test(pick), tag + ' 选周未统一走 onWeekChange（双视图/箭头/滑动会不一致）'); p(/weekPickerShow: false/.test(pick), tag + ' 选周后未关弹层'); }
p(/bind:pick="onWeekPick"/.test(wxml), tag + ' week-switcher 未接 bind:pick'); p((wxml.match(/show="\{\{weekPickerShow\}\}"/g) || []).length === 1, tag + ' 周次网格 bottom-sheet 应且仅应有一处');
p(/bind:close="onWeekPickerClose"/.test(wxml), tag + ' 周次弹层未接关闭'); p(/wx:for="\{\{weekList\}\}"/.test(wxml), tag + ' 周次网格未遍历 weekList'); p(/bindtap="onPickWeek"/.test(wxml), tag + ' 周次格子未绑 onPickWeek');
p(/week === item \? 'on'/.test(wxml), tag + ' 网格未高亮选中周'); p(/current === item \? 'cur'/.test(wxml), tag + ' 网格未高亮当前周'); const meta = (/<page-meta[^>]*>/.exec(wxml) || [''])[0];
p(/weekPickerShow/.test(meta), tag + ' page-meta 滚动锁漏了 weekPickerShow'); if (pg.secondary) { const nav = (/<nav-bar[\s\S]*?\/>/.exec(wxml) || [''])[0]; p(/sheet-open="\{\{[^}]*\}\}"/.test(nav)
&& /pickerShow/.test(nav) && /weekPickerShow/.test(nav) && /actSheetShow/.test(nav), tag + ' nav-bar sheet-open 漏了 pickerShow / weekPickerShow / actSheetShow（返回箭头会透出）'); }
p(/\.wk-grid\s*\{/.test(wxss) && /\.wk-chip\.on\s*\{/.test(wxss) && /\.wk-chip\.cur/.test(wxss), tag + ' 缺周次网格样式（与课表页同款）'); }); return out; }
let bad = 0; const ok = (m) => console.log('  ✓ ' + m); const fail = (m) => { bad += 1; console.log('  ✗ ' + m); }; const errors = judge(S); if (errors.length) { fail('基线校验未通过：');
errors.forEach((e) => console.log('    - ' + e)); } else { ok('基线全通过（组件 + 三页全部判据）'); }
const MUT = [ ['回本周改用 bindtap（会冒泡弹周次网格）', 'wsWxml', 'catchtap="onBackToCurrent"', 'bindtap="onBackToCurrent"'], ['回本周去掉锁定态拦截', 'wsJs', "onBackToCurrent() {\n      if (this.data.locked) return;", 'onBackToCurrent() {'],
['回本周误发 pick（不走换周重拉）', 'wsJs', "triggerEvent('change', { week: wk });", "triggerEvent('pick', { week: wk });"], ['值日页漏接 bind:pick', 'dutyWxml', 'bind:pick="onWeekPick"', 'bind:pick="onNoop"'],
['手动排班选周绕过 onWeekChange', 'manualJs', 'this.onWeekChange({ detail: { week: wk } });', 'this.setData({ week: wk });'], ['演讲页 nav-bar 漏 weekPickerShow', 'speechWxml',
'sheet-open="{{pickerShow || weekPickerShow || actSheetShow || workloadShow}}"', 'sheet-open="{{pickerShow}}"'], ['值日页滚动锁漏 weekPickerShow', 'dutyWxml', 'spExchangeShow || weekPickerShow', 'spExchangeShow'], ['回本周同行规则被删（小屏折行）', 'wsWxss',
'  flex-wrap: nowrap;\n  margin-top: 4rpx;', '  margin-top: 4rpx;'], ['手动排班网格不高亮当前周', 'manualWxml', "{{current === item ? 'cur' : ''}}", "''"], ['锁定态禁用样式被删', 'wsWxss', '.ws-back.off { opacity: .36; }', ''],
['周次弹层不再关（点选后遮罩残留）', 'dutyJs', 'this.setData({ weekPickerShow: false });\n    this.onWeekChange', 'this.onWeekChange']
]; MUT.forEach((m) => { const [name, key, from, to] = m; const count = S[key].split(from).length - 1; if (count !== 1) { fail('变异「' + name + '」锚点出现 ' + count + ' 次（应为 1，疑似假绿）'); return; }
const next = Object.assign({}, S); next[key] = S[key].replace(from, to); const errs = judge(next); if (errs.length) ok('变异被抓：' + name); else fail('变异「' + name + '」没被抓（门禁假绿）'); });
console.log('\n' + (bad ? '✗ ' + bad + ' 项未通过' :
'✓ 全部通过（' + (MUT.length + 1) + ' 项，含 ' + MUT.length + ' 组变异自证）')); process.exit(bad ? 1 : 0);
  }],
  ["check-week", async (fs, path, ROOT, console, process, E) => {
const store = {}; global.wx = { getStorageSync: k => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : ''), setStorageSync: (k, v) => { store[k] = v; }, removeStorageSync: k => { delete store[k]; }
}; const week = require(path.join(ROOT, 'cloudfunctions/common/week.js')); const util = require(path.join(ROOT, 'miniprogram/utils/util.js')); const tt = require(path.join(ROOT, 'miniprogram/data/timetable.js'));
let fail = 0;
function check(label, cond, extra) { if (!cond) fail++; console.log((cond ? 'PASS  ' : 'FAIL  ') + label + (extra ? '   → ' + extra : '')); }
const TERM_START = tt.TERM_START; const TOTAL_WEEKS = tt.TOTAL_WEEKS; console.log('学期起始:', TERM_START, '| 总周次:', TOTAL_WEEKS); console.log(); console.log('--- ① weekdayOf 双端一致（整学期逐日） ---'); let mismatch = [];
for (let w = 1; w <= TOTAL_WEEKS; w++) { for (let d = 1; d <= 7; d++) { const date = week.getDateOfWeekDay(TERM_START, w, d); const s = week.weekdayOf(date); const c = util.weekdayOfNum(date);
if (s !== c || s !== d) mismatch.push(date + ' server=' + s + ' client=' + c + ' expect=' + d); }
}
check('week.weekdayOf 与 util.weekdayOfNum 全学期一致，且等于预期星期', mismatch.length === 0, mismatch.length ? mismatch.slice(0, 5).join(' | ') : (TOTAL_WEEKS * 7) + ' 天全部一致'); const named = [
['2026-09-14', 1], ['2026-09-20', 7], ['2026-09-21', 1], ['2026-09-24', 4], ['2026-09-25', 5], ['2026-10-02', 5], ['2027-01-01', 5]
]; const namedBad = named.filter(([d, exp]) => week.weekdayOf(d) !== exp); check('weekdayOf 关键日期正确（含周日与跨年）', namedBad.length === 0,
namedBad.length ? JSON.stringify(namedBad) : named.map(x => x[0] + '=' + x[1]).join(' ')); let safe = true; try { week.weekdayOf(''); week.weekdayOf(null); week.weekdayOf(undefined); } catch (e) { safe = false; }
check('weekdayOf 对空/非法输入不抛异常', safe); console.log(); console.log('--- ② getDateOfWeekDay 双端一致 ---'); let dateBad = []; for (let w = 1; w <= TOTAL_WEEKS; w++) { for (let d = 1; d <= 7; d++) {
const s = week.getDateOfWeekDay(TERM_START, w, d); const c = tt.dateOfWeekDay(TERM_START, w, d); if (s !== c) dateBad.push('wk' + w + '/dow' + d + ' server=' + s + ' client=' + c); }
}
check('week.getDateOfWeekDay 与 timetable.dateOfWeekDay 全学期一致', dateBad.length === 0, dateBad.length ? dateBad.slice(0, 5).join(' | ') : (TOTAL_WEEKS * 7) + ' 天全部一致'); console.log();
console.log('--- ③ classDateOf（放假跳过 / 调课改期） ---'); const cal = { off: new Set(['2026-10-02']), shiftFrom: { '2026-09-21': '2026-09-26' } };
check('放假当天返回 null（第3周周五 10/02）', week.classDateOf({ termStart: TERM_START }, 3, 5, cal) === null, String(week.classDateOf({ termStart: TERM_START }, 3, 5, cal)));
check('有调课记录时返回调课后的日期', week.classDateOf({ termStart: TERM_START }, 2, 1, cal) === '2026-09-26', String(week.classDateOf({ termStart: TERM_START }, 2, 1, cal)));
check('无假期无调课时返回原始日期', week.classDateOf({ termStart: TERM_START }, 2, 1, { off: new Set(), shiftFrom: {} }) === '2026-09-21', String(week.classDateOf({ termStart: TERM_START }, 2, 1, { off: new Set(), shiftFrom: {} })));
console.log(); console.log('--- ④ 序号与周次编码 ---'); check('seqOf 取学号后两位', week.seqOf(000000000301) === 1 && week.seqOf('000000000356') === 56, week.seqOf(000000000301) + ',' + week.seqOf('000000000356'));
check('seqOf 空值返回 0', week.seqOf('') === 0 && week.seqOf(null) === 0); check('parseWeeks 去重升序', JSON.stringify(week.parseWeeks('2,4,4,6')) === '[2,4,6]', JSON.stringify(week.parseWeeks('2,4,4,6')));
check('matchesWeeks 空串 = 每周都上', week.matchesWeeks('', 5, null) === true); check('matchesWeeks 命中集合才上', week.matchesWeeks('2,4,6', 4, null) === true && week.matchesWeeks('2,4,6', 5, null) === false);
check('matchesWeeks 兼容旧 ODD/EVEN', week.matchesWeeks('', 3, 'ODD') === true && week.matchesWeeks('', 4, 'ODD') === false); console.log(); console.log('--- ⑤ 临时调课 resolveSlot 双端一致 ---'); const shifts = {
[week.shiftKey(5, 2)]: { kind: 'OFF', toDay: null, toPeriod: null, note: '' }, [week.shiftKey(7, 2)]: { kind: 'MOVE', toDay: 5, toPeriod: 1, note: '' },
[week.shiftKey(3, 4)]: { kind: 'MOVE', toDay: 1, toPeriod: 5, note: '' }
}; const cases = [ ['没有调课 → 原样', 1, 3, 4, 2], ['OFF → null（本周不上）', 5, 2, 2, 2], ['MOVE → 改到周五第 1 节', 7, 4, 2, 2], ['MOVE 跨到周一第 5 节', 3, 1, 4, 4], ['别的周不受影响（同一课次第 3 周）', 5, 2, 3, 2]
]; let slotBad = []; cases.forEach(([label, sid, dow, per, wk]) => { const s = week.resolveSlot(sid, dow, per, wk, shifts); const c = tt.resolveSlot(sid, dow, per, wk, shifts);
if (JSON.stringify(s) !== JSON.stringify(c)) { slotBad.push(label + ' server=' + JSON.stringify(s) + ' client=' + JSON.stringify(c)); }
}); check('resolveSlot 服务端 / 端上逐项一致', slotBad.length === 0, slotBad.length ? slotBad.join(' | ') : cases.length + ' 个用例全部一致'); // 2026-12-17：resolveSlot 新增 toRoom / roomChanged 两字段（双端同构），精确 JSON 判据同步扩展
check('resolveSlot 没有调课记录时原样返回',
JSON.stringify(week.resolveSlot(1, 3, 4, 2, shifts)) === '{"day":3,"period":4,"shifted":false,"toRoom":null,"roomChanged":false}', JSON.stringify(week.resolveSlot(1, 3, 4, 2, shifts))); check('resolveSlot OFF 返回 null',
week.resolveSlot(5, 2, 2, 2, shifts) === null); check('resolveSlot MOVE 换格子并标记 shifted', JSON.stringify(week.resolveSlot(7, 4, 2, 2, shifts)) === '{"day":5,"period":1,"shifted":true,"toRoom":null,"roomChanged":false}',
JSON.stringify(week.resolveSlot(7, 4, 2, 2, shifts))); check('resolveSlot 只影响被点名的那一周', week.resolveSlot(5, 2, 2, 3, shifts) !== null); check('resolveSlot 对空 shifts 不抛异常',
week.resolveSlot(5, 2, 2, 2, null) !== null && week.resolveSlot(5, 2, 2, 2, {}) !== null); check('shiftKey 两端同构', week.shiftKey(12, 3) === tt.shiftKey(12, 3), week.shiftKey(12, 3) + ' vs ' + tt.shiftKey(12, 3));
console.log(); console.log('--- ⑥ sessionsOfWeek 应用临时调课（端上） ---'); const wk2Before = tt.sessionsOfWeek(2); const offTarget = wk2Before.find(c => c.dayOfWeek === 2 && c.period === 2);
check('第 2 周存在周二第 2 节的课（用于测试）', !!offTarget, offTarget ? offTarget.name : '未找到'); if (offTarget) { tt.upsertSessShifts([{ sessionId: offTarget.sessionId, week: 2, kind: 'OFF', note: 'test' }]);
const afterOff = tt.sessionsOfWeek(2); check('OFF 后该课次从 sessionsOfWeek 消失', !afterOff.some(c => Number(c.sessionId) === Number(offTarget.sessionId)), '剩余 ' + afterOff.length + ' 节');
check('OFF 后第 2 周课次数 -1', afterOff.length === wk2Before.length - 1, afterOff.length + ' vs ' + wk2Before.length);
tt.upsertSessShifts([{ sessionId: offTarget.sessionId, week: 2, kind: 'MOVE', toDay: 4, toPeriod: 5, note: 'test' }]); const afterMove = tt.sessionsOfWeek(2);
const moved = afterMove.find(c => Number(c.sessionId) === Number(offTarget.sessionId)); check('MOVE 后该课次换到周四第 5 节', !!moved && moved.dayOfWeek === 4 && moved.period === 5,
moved ? ('周' + moved.dayOfWeek + ' 第' + moved.period + '节') : '未找到'); check('MOVE 后课次总数不变', afterMove.length === wk2Before.length);
tt.upsertSessShifts([{ sessionId: offTarget.sessionId, week: 2, kind: 'MOVE', toDay: 6, toPeriod: 1, note: 'test' }]);
const movedHoliday = tt.sessionsOfWeek(2).find(c => Number(c.sessionId) === Number(offTarget.sessionId)); check('MOVE 到放假日（第2周周六 9/26 中秋）→ 仍照常显示且标注 isHoliday',
!!movedHoliday && movedHoliday.isHoliday === true && movedHoliday.dayOfWeek === 6 && movedHoliday.period === 1,
movedHoliday ? ('周' + movedHoliday.dayOfWeek + ' 第' + movedHoliday.period + '节 holiday=' + movedHoliday.isHoliday) : '未找到'); tt.removeSessShifts([offTarget.sessionId], [2]); check('撤销后回到原样',
tt.sessionsOfWeek(2).length === wk2Before.length
&& !!tt.sessionsOfWeek(2).find(c => Number(c.sessionId) === Number(offTarget.sessionId))); }
tt.upsertSessShifts([{ sessionId: 8, week: 5, kind: 'OFF', note: 'x' }]); const items5 = tt.sessShiftsOfWeek(5); check('sessShiftsOfWeek 只返回该周，且带上课程名',
items5.length === 1 && items5[0].sessionId === 8 && !!items5[0].name, JSON.stringify(items5.map(i => i.name))); check('sessShiftsOfWeek 对其它周返回空', tt.sessShiftsOfWeek(6).length === 0); tt.removeSessShifts([8], [5]);
check('removeSessShifts 之后清单为空', tt.sessShiftsOfWeek(5).length === 0); console.log(); if (fail) { console.log('❌ 失败 ' + fail + ' 项'); process.exitCode = 1; } else { console.log('全部通过 ✅'); }
  }],
];
runSuite('check-suite-timetable', RULES);
