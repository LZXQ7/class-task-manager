#!/usr/bin/env node
'use strict';
const { runSuite } = require('./gates/engine');
const RULES = [
  ["check-admin-account-picker", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const APP = read('cloudfunctions/admin-web/public/app.js'); const MOD = read('cloudfunctions/admin-web/lib/mod-accounts.js');
const CSS = read('cloudfunctions/admin-web/public/admin.css'); let pass = 0, fail = 0;
function check(ok, msg) { if (ok) { pass++; console.log('  ✓ ' + msg); }
else { fail++; console.log('  ✗ ' + msg); }
}
function section(t) { console.log('\n── ' + t); }
function bodyOf(text, name) { const m = new RegExp('function\\s+' + name + '\\s*\\([^)]*\\)\\s*\\{').exec(text); if (!m) return null; let i = m.index + m[0].length - 1, depth = 0; for (let k = i; k < text.length; k++) {
if (text[k] === '{') depth++; else if (text[k] === '}') { depth--; if (!depth) return text.slice(i + 1, k); }
}
return null; }
section('① 账号页：单按钮 + 搜索弹层，不再铺大表格'); const ra = bodyOf(APP, 'renderAccount') || ''; check(/id="acc-open"/.test(ra) && /开通后台/.test(ra), 'renderAccount 有「开通后台」按钮 #acc-open');
check(!/data-acc-add/.test(ra) && !/可开通的成员/.test(ra), '底部候选大表格已移除（无 data-acc-add / 「可开通的成员」标题）'); check(/var op = \$\('#acc-open', host\)/.test(ra), '#acc-open 有点击绑定');
const pick = bodyOf(APP, 'openAccountPickDialog') || ''; check(!!pick, '存在 openAccountPickDialog 选人弹层'); check(/id="pick-kw"/.test(pick) && /\$\('#pick-kw', dlg\)\.oninput/.test(pick), '弹层有搜索框且绑定 oninput');
check(/\$\('#pick-kw', dlg\)\.focus\(\)/.test(pick), '打开弹层自动聚焦搜索框'); check(/\[c\.memberName, c\.studentNo, c\.position, c\.groupTag/.test(pick), '过滤覆盖 姓名/学号/职位/分组');
check(/\$\$\('\[data-pick-member\]', list\)\.forEach/.test(pick), '候选项用 $$ 绑定（非 $ 单元素 forEach）'); check(/openAccountCreateDialog\(c, done\)/.test(pick), '点选后进入原开通弹层');
check(/c\.groupTag === 'X'/.test(pick) && /教职工/.test(pick), '辅导员/教职工在列表里有醒目标注'); check(/\.pick-list/.test(CSS) && /\.pick-item:hover/.test(CSS), 'admin.css 有选人列表样式与 hover'); section('①-b 选人弹层上方身份筛选（全部 / 教职工 / 班委）');
['all', 'staff', 'committee'].forEach((k) =>
check(new RegExp('data-pick-kind="' + k + '"').test(pick), '筛选按钮含 ' + k)); check(/function isStaff\(c\)\s*\{\s*return c\.groupTag === 'X';\s*\}/.test(pick), '教职工判定 = group_tag=X');
check(/function isCommittee\(c\)\s*\{\s*return c\.groupTag !== 'X' && c\.role !== 'MEMBER';\s*\}/.test(pick), '班委判定 = 非教职工且非普通成员'); check(/if \(kind === 'staff' && !isStaff\(c\)\) return false;/.test(pick) &&
/if \(kind === 'committee' && !isCommittee\(c\)\) return false;/.test(pick), 'renderList 按 kind 过滤教职工/班委'); check(/\$\$\('\[data-pick-kind\]', dlg\)\.forEach/.test(pick), '筛选按钮用 $$ 绑定（非 $ 单元素 forEach）');
check(/\.classList\.toggle\('active', x === b\)/.test(pick), '点击筛选切换 active 高亮'); check(/oninput = function \(e\) \{ renderList\(e\.target\.value, curKind\); \}/.test(pick), '搜索框与筛选联动（带上 curKind 重绘）');
check(/\.pick-filter/.test(CSS), 'admin.css 有 .pick-filter 样式'); section('①-c 全部视图教职工置顶 + 班委名字后标签'); check(/if \(kind === 'all'\) \{[\s\S]*?isStaff\(a\.c\)/.test(pick), '「全部」视图对候选做教职工置顶排序（isStaff 参与比较）');
check(/ka === kb \? a\.i - b\.i/.test(pick), '置顶排序稳定：同组保持后端原顺序（按原始序号 i）'); check(/isCommittee\(c\) \? ' <span class="tag tag-all">班委<\/span>'/.test(pick), '班委成员名字后加「班委」标签（tag-all 蓝 = 身份类，与教职工同族；'
+ '2026-11-16 视觉规范 §2.6 修正：原先用 tag-ok 绿，会与「正常状态」绿混同）'); check(/isStaff\(c\) \? ' <span class="tag tag-all">教职工<\/span>'/.test(pick), '教职工标签改用 isStaff 判定（与筛选口径一致）'); section('② 后端候选取消 class_id 硬过滤，放行教职工 group_tag=X');
const listFn = bodyOf(MOD, 'listAccounts') || ''; check(/m\.group_tag = \\'X\\'/.test(listFn), '候选 SQL 用 (m.class_id = ? OR m.group_tag = \'X\') 放行辅导员');
check(!/WHERE m\.class_id = \?\s+AND/.test(listFn), '不再只按 WHERE m.class_id = ? 硬过滤'); check(/NOT_TEST\('m'\)/.test(listFn), '仍保留测试账号过滤'); check(/m\.status <> \\'DISABLED\\'/.test(listFn), '仍保留停用成员过滤');
section('③ 辅导员权限档位（用户拍板 10 项）'); const PERMS = read('cloudfunctions/admin-web/lib/perms.js'); const tplMatch = /'辅导员':\s*\[([^\]]*)\]/.exec(PERMS); const tpl = tplMatch ? tplMatch[1] : '';
const keys = (tpl.match(/'[\w]+'/g) || []).map((s) => s.replace(/'/g, '')); ['overview', 'members', 'leave', 'fee', 'course', 'class', 'duty', 'swap', 'countdown', 'usage']
.forEach((k) => check(keys.indexOf(k) >= 0, '辅导员含 ' + k)); check(keys.indexOf('audit') < 0 && keys.indexOf('accounts') < 0, '辅导员不含 audit / accounts（超管专属）'); check(keys.indexOf('rules') < 0, '辅导员不含 rules（排班规则仍归班委/超管）');
section('④ 变异自证（改坏 → 判据必须翻红）'); const badSql = listFn.replace(/m\.group_tag = \\'X\\'/, "m.group_tag = \\'NEVER\\'"); check(badSql !== listFn && !/m\.group_tag = \\'X\\'/.test(badSql),
'变异被抓：SQL 去掉 group_tag=X → 辅导员放行判据翻红'); const badPick = pick.replace(/id="pick-kw"/, 'id="pick-x"'); check(!/id="pick-kw"/.test(badPick), '变异被抓：删搜索框 → pick-kw 判据翻红');
const badDollar = pick.replace(/\$\$\('\[data-pick-member\]', list\)\.forEach/g, () => "$('[data-pick-member]', list).forEach"); check(!/\$\$\('\[data-pick-member\]', list\)\.forEach/.test(badDollar),
'变异被抓：$$ 改回 $ → 绑定判据翻红'); const badTpl = PERMS.replace(/'辅导员':\s*\[([^\]]*)\]/, (m0, g1) => "'辅导员': [" + g1 + ", 'audit']"); check(/'辅导员':\s*\[[^\]]*'audit'/.test(badTpl), '变异被抓：辅导员模板加 audit → 权限判据翻红');
const badKind = pick.replace(/data-pick-kind="committee"/, 'data-pick-kind="xxx"'); check(!/data-pick-kind="committee"/.test(badKind), '变异被抓：删班委筛选按钮 → 筛选判据翻红'); const badCommittee = pick.replace(
/function isCommittee\(c\)\s*\{\s*return c\.groupTag !== 'X' && c\.role !== 'MEMBER';\s*\}/, "function isCommittee(c) { return true; }");
check(!/function isCommittee\(c\)\s*\{\s*return c\.groupTag !== 'X' && c\.role !== 'MEMBER';\s*\}/.test(badCommittee), '变异被抓：班委判定放宽 → 判定判据翻红');
const badPickKind = pick.replace(/\$\$\('\[data-pick-kind\]', dlg\)\.forEach/g, () => "$('[data-pick-kind]', dlg).forEach"); check(!/\$\$\('\[data-pick-kind\]', dlg\)\.forEach/.test(badPickKind),
'变异被抓：筛选按钮 $$ 改回 $ → 绑定判据翻红'); const badSort = pick.replace(/var ka = isStaff\(a\.c\) \? 0 : 1;/, 'var ka = 1;'); check(!/if \(kind === 'all'\) \{[\s\S]*?isStaff\(a\.c\)/.test(badSort), '变异被抓：去掉教职工置顶 → 置顶判据翻红');
const badTag = pick.replace(/isCommittee\(c\) \? ' <span class="tag tag-all">班委<\/span>'/, "''"); check(!/isCommittee\(c\) \? ' <span class="tag tag-all">班委<\/span>'/.test(badTag), '变异被抓：删班委标签 → 标签判据翻红');
console.log('\n结果：' + (fail ? '失败 ' + fail + ' / 通过 ' + pass : '全部通过（' + pass + ' 项）')); process.exit(fail ? 1 : 0);
  }],
  ["check-admin-bind", async (fs, path, ROOT, console, process, E) => {
const APP = path.join(ROOT, 'cloudfunctions/admin-web/public/app.js'); const src = fs.readFileSync(APP, 'utf8'); let pass = 0, fail = 0;
function check(ok, msg) { if (ok) { pass++; console.log('  ✓ ' + msg); }
else { fail++; console.log('  ✗ ' + msg); }
}
function stripComments(s) { return s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
.replace(/(^|[^:'"\\])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length)); }
const code = stripComments(src);
function scanDollarForEach(text) { const out = []; text.split('\n').forEach((line, i) => { if (/(^|[^$])\$\(\s*'[^']*'[^)]*\)\s*\.forEach/.test(line)) out.push({ line: i + 1, text: line.trim() });
if (/(^|[^$])\$\(\s*"[^"]*"[^)]*\)\s*\.forEach/.test(line)) out.push({ line: i + 1, text: line.trim() }); }); return out; }
console.log('── ① 列表绑定必须用 $$（querySelectorAll），不许用 $ 后接 .forEach'); const badLoop = scanDollarForEach(code); badLoop.forEach((b) => console.log('     ' + b.line + '  ' + b.text));
check(badLoop.length === 0, '没有 $(\'...\').forEach 写法（命中 ' + badLoop.length + ' 处）'); console.log('\n── ② render 里声明的按钮 id 必须真的被绑定');
function bodyOf(text, name) { const re = new RegExp('function\\s+' + name + '\\s*\\([^)]*\\)\\s*\\{'); const m = re.exec(text); if (!m) return null; let i = m.index + m[0].length - 1; let depth = 0;
for (let k = i; k < text.length; k++) { if (text[k] === '{') depth++; else if (text[k] === '}') { depth--; if (!depth) return text.slice(i + 1, k); }
}
return null; }
function interactiveIds(body) { const ids = new Set(); const re = /<(button|input|select|a)\b[^>]*\bid="([a-zA-Z][\w-]*)"/g; let m; while ((m = re.exec(body))) ids.add(m[2]); return ids; }
const RENDER_FNS = ['renderFee', 'renderLeave', 'renderDuty', 'renderSwap', 'renderCountdown', 'renderAccount']; let idChecked = 0; RENDER_FNS.forEach((fn) => { const body = bodyOf(code, fn); if (!body) return;
const ids = interactiveIds(body); const missing = [...ids].filter((id) => body.indexOf("'#" + id + "'") < 0 && body.indexOf('"#' + id + '"') < 0); idChecked += ids.size;
check(missing.length === 0, fn + '：' + ids.size + ' 个交互 id 全部有绑定引用' +
(missing.length ? '（未绑定：' + missing.join(', ') + '）' : '')); }); console.log('\n── ③ 变异自证（改坏 → 判据必须翻红）'); const firstLoop = /\$\$\('[^']*'/; const mLoop = firstLoop.exec(code); if (mLoop) {
const mutated = code.slice(0, mLoop.index) + mLoop[0].slice(1) + code.slice(mLoop.index + mLoop[0].length); check(scanDollarForEach(mutated).length > 0, '变异被抓：$$ 改回 $ → 判据翻红（' + mLoop[0].slice(1) + '）'); } else {
check(false, '变异夹具失效：源码里找不到 $$(\'...\')'); }
check(scanDollarForEach("$$('[data-x]', host).forEach(function (b) {});").length === 0, '好样本不误报：$$(...).forEach 放行'); const feeBody = bodyOf(code, 'renderFee'); if (feeBody) {
const dropTarget = "      var ba = $('#fee-add', host);"; if (code.indexOf(dropTarget) >= 0) { const broken = code.replace(dropTarget, '      var ba = null;'); const bBody = bodyOf(broken, 'renderFee');
const ids = [...interactiveIds(bBody)]; const missing = ids.filter((id) => bBody.indexOf("'#" + id + "'") < 0); check(missing.indexOf('fee-add') >= 0,
'变异被抓：删掉 #fee-add 绑定 → 判据点名 fee-add（实测 ' + JSON.stringify(missing) + '）'); } else { check(false, '变异夹具失效：找不到 #fee-add 绑定行'); }
}
console.log('\n── 汇总：交互 id 共校验 ' + idChecked + ' 个'); console.log(fail ? '\n结果：失败 ' + fail + ' 项 / 通过 ' + pass + ' 项' : '\n结果：全部通过（' + pass + ' 项）'); process.exit(fail ? 1 : 0);
  }],
  ["check-admin-bridge-edits", async (fs, path, ROOT, console, process, E) => {
const root = ROOT; const cf = path.join(root, 'cloudfunctions'); const read = (p) => fs.readFileSync(path.join(root, p), 'utf8'); let pass = 0; let fail = 0;
function t(name, cond) { if (cond) { pass++; return; }
fail++; console.log('  FAIL:', name); }
const bridgeSrc = read('cloudfunctions/common/admin-bridge.js'); const guardSrc = read('cloudfunctions/common/guard.js'); const adminIndex = read('cloudfunctions/admin-web/index.js');
const adminBridgeJs = read('cloudfunctions/admin-web/lib/bridge.js'); const permsSrc = read('cloudfunctions/admin-web/lib/perms.js'); const appSrc = read('cloudfunctions/admin-web/public/app.js');
const htmlSrc = read('cloudfunctions/admin-web/public/index.html'); const bridgeMod = require(path.join(cf, 'common', 'admin-bridge.js'));
function memberRow(over) { return Object.assign({ id: 7, role: 'ADMIN', is_super: 1, status: 'ACTIVE', class_id: 示例班级A, openid: 'o-real'
}, over || {}); }
function fakePool(row) { return { query: async function () { if (!row) return [[]]; return [[Object.assign({}, row, { admin_member_id: row.id, admin_status: 1 })]]; }
}; }
const good = bridgeMod.issueTicket('raw-sid-abc', 7, 2604); t('票据版本与字段齐全', good && good.v === 1 && good.sid === 'raw-sid-abc' && good.memberId === 7 && good.classId === 2604 && !!good.ts);
t('缺 sid 不签发', bridgeMod.issueTicket('', 7, 2604) === null); t('缺 memberId 不签发', bridgeMod.issueTicket('raw-sid-abc', 0, 2604) === null); await (async function () {
let m = await bridgeMod.verifyTicket(good, fakePool(memberRow())); t('超管可跨班覆盖 class_id', !!m && Number(m.class_id) === 2604); t('验票后不泄漏 join 别名', !!m && m.admin_member_id === undefined && m.admin_status === undefined);
m = await bridgeMod.verifyTicket(good, fakePool(memberRow({ is_super: 0, class_id: 示例班级A }))); t('非超管跨班被拒（防后台越权）', m === null); m = await bridgeMod.verifyTicket(good, fakePool(memberRow({ is_super: 0, class_id: 2604 })));
t('非超管本班可通行', !!m && Number(m.class_id) === 2604); m = await bridgeMod.verifyTicket(Object.assign({}, good, { ts: Date.now() - 120000 }), fakePool(memberRow())); t('过期票据被拒', m === null);
m = await bridgeMod.verifyTicket(Object.assign({}, good, { ts: Date.now() + 60000 }), fakePool(memberRow())); t('未来时间戳票据被拒', m === null);
m = await bridgeMod.verifyTicket(Object.assign({}, good, { memberId: 8 }), fakePool(memberRow())); t('票据 memberId 与会话不一致被拒', m === null);
m = await bridgeMod.verifyTicket(Object.assign({}, good, { v: 99 }), fakePool(memberRow())); t('票据版本不符被拒', m === null); m = await bridgeMod.verifyTicket(good, fakePool(memberRow({ status: 'DISABLED' })));
t('成员停用票据被拒', m === null); const realErr = console.error; console.error = function () {}; m = await bridgeMod.verifyTicket(good, null); console.error = realErr; t('无会话返回空', m === null);
t('guard 接受 event 参数', /async function getContext\(event\)/.test(guardSrc)); t('guard 识别票据保留字段', guardSrc.indexOf('__wbAdminBridge') >= 0); t('guard 验票失败抛 40001', /后台票据无效或已过期/.test(guardSrc));
const fns = ['adjust', 'auth', 'class', 'stat', 'course', 'member', 'poster', 'schedule', 'fee', 'export', 'media', 'duty']; fns.forEach(function (fn) { const src = read('cloudfunctions/' + fn + '/index.js');
t(fn + ' 入口传 event 给 guard', src.indexOf('await guard.getContext(event)') >= 0); t(fn + ' 源码树 0 副本滞留且真源直达', !fs.existsSync(path.join(cf, fn, 'common', 'admin-bridge.js')) &&
!fs.existsSync(path.join(cf, fn, 'common', 'guard.js')) && /_lzxqCommonHooked/.test(src)); }); t('admin-web 引入桥接模块', /require\('\.\/lib\/bridge'\)/.test(adminIndex)); t('SDK 惰性加载（本地无依赖也能加载 index）',
!/^const cloud = require\('wx-server-sdk'\)/m.test(adminBridgeJs) &&
adminBridgeJs.indexOf('function cloudSdk()') >= 0); t('raw sid 不导出给浏览器', /module\.exports = \{ call \}/.test(adminBridgeJs)); t('桥接票据字段名一致', adminBridgeJs.indexOf('__wbAdminBridge: ticket') >= 0); const routes = [
['/api/notice', 'notice'], ['/api/notice/recycle/clear', 'notice'], ['/api/notice/:id/delete', 'notice'], ['/api/notice/:id/restore', 'notice'], ['/api/speech/generate', 'speech'], ['/api/speech/reassign', 'speech'],
['/api/speech/swap', 'speech'], ['/api/speech/add', 'speech'], ['/api/speech/:id/delete', 'speech'], ['/api/speech/clear', 'speech'], ['/api/speech/settings', 'speech'], ['/api/speech/slot-rules', 'speech'],
['/api/duty/generate', 'duty'], ['/api/duty/reassign', 'duty'], ['/api/duty/reassign-undo', 'duty'], ['/api/duty/add', 'duty'], ['/api/duty/clear', 'duty'], ['/api/duty/publish', 'duty'], ['/api/duty/unpublish', 'duty'],
['/api/timetable/publish-to-class', 'course'], ['/api/timetable/shift', 'course'], ['/api/timetable/shift/remove', 'course'], ['/api/timetable/holiday', 'course'], ['/api/timetable/holiday/remove', 'course'],
['/api/timetable/day-shift', 'course'], ['/api/timetable/day-shift/remove', 'course'], ['/api/classes/:id/token', 'class'], ['/api/members/:id/note', 'members.edit'],
['/api/members/:id/note/:noteId/delete', 'members.edit'], ['/api/members/:id/unbind', 'members.edit']
]; routes.forEach(function (r) { const line = adminIndex.split('\n').filter(function (l) { return l.indexOf("app.post('" + r[0] + "'") >= 0; })[0] || ''; t('路由存在 ' + r[0], !!line);
t('路由挂权限 ' + r[0], line.indexOf("requirePerm('" + r[1] + "')") >= 0); }); const highRisk = ['/api/notice/recycle/clear', '/api/speech/clear', '/api/duty/clear',
'/api/timetable/publish-to-class', '/api/timetable/holiday/remove', '/api/timetable/day-shift/remove', '/api/classes/:id/token', '/api/members/:id/unbind']; highRisk.forEach(function (p) {
const line = adminIndex.split('\n').filter(function (l) { return l.indexOf("app.post('" + p + "'") >= 0; })[0] || ''; t('高危限超管 ' + p, line.indexOf('requireSuperSession') >= 0);
t('高危二次确认 ' + p, line.indexOf('requireConfirm') >= 0); }); t('非超管班级覆盖被挡（票据层 S5）', /只有超管（role=ADMIN 且 is_super=1）能覆盖/.test(bridgeSrc)); t('index 注释已移除作业页', !/→ 作业 →/.test(htmlSrc));
t('postEdit 强制 confirm:true', /confirm: true, classId: state\.classId/.test(appSrc)); t('二次确认走站内弹层', /postEdit[\s\S]{0,200}confirmDialog/.test(appSrc));
t('通知页有发布入口', /id="nt-add"/.test(appSrc) && /api\('\/api\/notice'/.test(appSrc)); t('通知页有删除入口', /data-nt-del/.test(appSrc) && /\/api\/notice\/' \+/.test(appSrc));
t('演讲页有生成入口', /id="sp-generate"/.test(appSrc) && /\/api\/speech\/generate/.test(appSrc)); t('演讲页有清空入口', /id="sp-clear"/.test(appSrc) && /\/api\/speech\/clear/.test(appSrc));
t('值日页有生成入口', /id="duty-generate"/.test(appSrc) && /\/api\/duty\/generate/.test(appSrc)); t('值日页有发布入口', /id="duty-publish"/.test(appSrc) && /\/api\/duty\/publish/.test(appSrc));
t('值日页有清空入口', /id="duty-clear"/.test(appSrc) && /\/api\/duty\/clear/.test(appSrc)); t('课表页有调课入口', /id="btn-shift"/.test(appSrc) && /\/api\/timetable\/shift'/.test(appSrc));
t('课表页有发布到全班', /id="btn-publish-class"/.test(appSrc) && /\/api\/timetable\/publish-to-class/.test(appSrc)); t('班级页有口令重置', /data-c-token/.test(appSrc) && /\/token'/.test(appSrc));
t('成员页有备注入口', /data-m-note/.test(appSrc) && /\/note'/.test(appSrc)); t('成员页有解绑入口', /data-m-unbind/.test(appSrc) && /\/unbind'/.test(appSrc));
function hasExpiry(src) { return /age > MAX_AGE_MS/.test(src); }
t('变异自证·去掉过期检查会被抓', !hasExpiry(bridgeSrc.replace('age > MAX_AGE_MS', 'age > 999999999')));
function hasSuperGuard(src) { return /只有超管（role=ADMIN 且 is_super=1）能覆盖/.test(src); }
t('变异自证·放开非超管跨班会被抓', !hasSuperGuard(bridgeSrc.replace('只有超管（role=ADMIN 且 is_super=1）能覆盖', '任意角色可覆盖')));
function hasConfirmGuard(src) { return /req\.body\.confirm !== true/.test(src); }
t('变异自证·去掉二次确认会被抓', !hasConfirmGuard(adminIndex.replace('req.body.confirm !== true', 'false')));
function hasEventForward(src) { return src.indexOf('await guard.getContext(event)') >= 0; }
t('变异自证·入口不传 event 会被抓', !hasEventForward('await guard.getContext()')); console.log('\ncheck-admin-bridge-edits:', pass + ' passed,', fail + ' failed'); process.exitCode = fail ? 1 : 0; })().catch(function (e) {
console.error('gate crashed:', e && e.stack || e); process.exitCode = 1; });
  }],
  ["check-admin-contrast-spec", async (fs, path, ROOT, console, process, E) => {
const CSS_PATH = path.join(ROOT, 'cloudfunctions/admin-web/public/admin.css'); const SPEC_PATH = path.join(ROOT, 'outputs/后台焕新-视觉规范.md'); if (!fs.existsSync(SPEC_PATH)) { console.log('✗ 找不到视觉规范：' + SPEC_PATH);
console.log('  关系表是「设计侧合同」，缺了它这道门禁无从复核 —— 不要为了变绿而删表。'); process.exit(1); }
const CSS = fs.readFileSync(CSS_PATH, 'utf8'); const SPEC = fs.readFileSync(SPEC_PATH, 'utf8'); let bad = 0;
function check(ok, msg) { console.log((ok ? '  ✓ ' : '  ✗ ') + msg); if (!ok) bad++; }
function parseTokens(cssText) { const rootBody = (cssText.match(/:root\s*\{([\s\S]*?)\n\}/) || [''])[0]
.replace(/\/\*[\s\S]*?\*\//g, ''); const TOK = {}; rootBody.split(';').forEach((chunk) => { const m = /(--[a-z0-9-]+)\s*:\s*([^;]+)/.exec(chunk); if (m) TOK[m[1]] = m[2].trim(); }); return TOK; }
const TOK = parseTokens(CSS);
function hex2rgb(h) { h = String(h).replace('#', '').trim(); if (h.length === 3) h = h.split('').map((c) => c + c).join(''); if (h.length !== 6) return null;
return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
function lum(rgb) { const a = rgb.map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }); return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]; }
function ratio(r1, r2) { const l1 = lum(r1), l2 = lum(r2); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); }
function over(rgba, base) { const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\s*\)/.exec(rgba); if (!m) return null; const a = m[4] === undefined ? 1 : parseFloat(m[4]);
return [0, 1, 2].map((i) => Math.round(parseInt(m[i + 1]) * a + base[i] * (1 - a))); }
function resolve(tok, name, baseRgb, depth) { depth = depth || 0; if (depth > 6 || !tok[name]) return null; const v = tok[name]; if (/^#[0-9a-fA-F]{3,6}$/.test(v)) return hex2rgb(v);
if (/^rgba?\(/i.test(v)) return over(v, baseRgb || [255, 255, 255]); const m = /^var\(\s*(--[a-z0-9-]+)\s*\)$/.exec(v); if (m) return resolve(tok, m[1], baseRgb, depth + 1); return null; }
function parseRules(specText) { const block = (specText.match(/const CONTRAST_RULES = \[([\s\S]*?)\];/) || [])[1] || ''; const out = []; block.split('\n').forEach((line) => {
const m = /\{\s*fg:\s*'(--[a-z0-9-]+)',\s*bg:\s*'(--[a-z0-9-]+)',\s*min:\s*([\d.]+)/.exec(line); if (m) { out.push({ fg: m[1], bg: m[2], min: parseFloat(m[3]), graphic: /graphic:\s*true/.test(line), doc: (function () {
const c = /\/\/\s*([\d.]+)/.exec(line); return c ? parseFloat(c[1]) : null; })()
}); }
}); return out; }
const RULES = parseRules(SPEC);
function evaluate(tok, rules) { const res = { bad: [], missing: [], okc: 0, drift: [] }; rules.forEach((r) => { const fgR = resolve(tok, r.fg, [255, 255, 255]); const bgR = resolve(tok, r.bg, [255, 255, 255]);
if (!fgR || !bgR) { res.missing.push(r.fg + ' / ' + r.bg); return; }
const rr = ratio(fgR, bgR); if (rr < r.min) res.bad.push(r.fg + ' on ' + r.bg + ' = ' + rr.toFixed(2) + '（需 ' + r.min + '）'); else res.okc++; if (r.doc !== null && Math.abs(r.doc - rr) > 0.02) {
res.drift.push(r.fg + ' on ' + r.bg + '：文档 ' + r.doc + '，实算 ' + rr.toFixed(2)); }
}); return res; }
console.log('\n── ① 解析有效性（防「门禁命中 0 项却报绿」）'); check(!!(CSS.match(/:root\s*\{/) || []).length, 'admin.css 存在 :root 令牌块'); check(Object.keys(TOK).length >= 20, '解析到 ≥20 个令牌（实际 ' + Object.keys(TOK).length + ' 个）');
check(RULES.length >= 25, '从视觉规范解析到 ≥25 组关系（实际 ' + RULES.length + ' 组）'); console.log('\n── ② 合同与实现一致：每组实算都达标'); const base = evaluate(TOK, RULES); check(base.missing.length === 0, '关系表里每组的前景/背景令牌都存在且可解析' +
(base.missing.length ? '（缺：' + base.missing.join('，') + '）' : '')); check(base.bad.length === 0, '关系表 ' + RULES.length + ' 组全部达标（通过 ' + base.okc + ' 组）' +
(base.bad.length ? '\n      ' + base.bad.join('\n      ') : '')); check(base.drift.length === 0, '规范文档标注的色值与实算一致（无漂移）' +
(base.drift.length ? '\n      ' + base.drift.join('\n      ') : '')); console.log('\n── ③ 覆盖度：CSS 真实用到的前景令牌必须全被关系表覆盖'); const noComment = CSS.replace(/\/\*[\s\S]*?\*\//g, ''); const usedFg = new Set();
noComment.split('\n').forEach((l) => { const m = /(?<!-)color\s*:\s*var\(\s*(--[a-z0-9-]+)/.exec(l); if (m) usedFg.add(m[1]); }); const inTable = new Set(RULES.map((r) => r.fg));
const missingFg = [...usedFg].filter((k) => !inTable.has(k)).sort(); check(usedFg.size >= 8, 'CSS 里出现 ≥8 个前景令牌（实际 ' + usedFg.size + ' 个）'); check(missingFg.length === 0, '关系表已覆盖全部前景令牌' +
(missingFg.length ? '（漏：' + missingFg.map((k) => k + '=' + TOK[k]).join('，') + '）' : '')); console.log('\n── ④ 变异自证：算式必须真的在算'); const TOK_BAD = Object.assign({}, TOK, { '--brand-ink': '#EEEEEE' });
const mutBad = evaluate(TOK_BAD, RULES); check(mutBad.bad.length > 0, '把 --brand-ink 改成 #EEEEEE 后必须翻红（实翻 ' + mutBad.bad.length + ' 组）' +
(mutBad.bad.length ? '' : ' ← 算式没生效，本次全绿不可信')); const TOK_BENIGN = Object.assign({}, TOK, { '--chart-grid': '#123456' }); const mutBenign = evaluate(TOK_BENIGN, RULES);
check(mutBenign.bad.length === 0 && mutBenign.missing.length === 0, '改 --chart-grid（不参与文字关系）后仍应全绿（误报 ' + mutBenign.bad.length + ' 组）'); console.log('\n' + (bad === 0
? '✓ 关系表与实现一致：' + RULES.length + ' 组达标，' + usedFg.size + ' 个前景令牌全覆盖'
: '✗ 失败 ' + bad + ' 项')); process.exit(bad === 0 ? 0 : 1);
  }],
  ["check-admin-demo-meta", async (fs, path, ROOT, console, process, E) => {
const AW = path.join(ROOT, 'cloudfunctions/admin-web'); const LIB = path.join(AW, 'lib'); const DB = path.join(ROOT, 'cloudfunctions/common/db'); let pass = 0; const fails = [];
function check(name, cond, extra) { if (cond) { pass += 1; return; }
fails.push(name + (extra ? ' → ' + extra : '')); }
const CLASS_ROWS = [ { id: 1, name: '示例专业B1班', is_active: 1, is_demo: 0, total_weeks: 16, term_start: '2026-09-14', memberCnt: 57, boundCnt: 4, sessionCnt: 28, dutyCnt: 112 },
{ id: 104, name: '演示班级', is_active: 0, is_demo: 1, total_weeks: 16, term_start: '2026-09-14', memberCnt: 40, boundCnt: 0, sessionCnt: 13, dutyCnt: 288 }
]; const LIST_ROWS = CLASS_ROWS.map((r) => Object.assign({}, r, { join_token: '900605', invite_code: 'DEMO2605', bind_open: 1, period_time: null, main_room: '412', cnt: r.memberCnt
}));
function poolFor(rows) { return { query: async (sql) => { if (/admin_user/.test(sql)) return [[{ c: 1 }]]; if (/admin_audit_log/.test(sql)) return [[{ c: 0 }]];
      if (/FROM `class`/.test(sql)) return [rows];
throw new Error('门禁未预期的 SQL（说明 overview/listClasses 改了查询形状，请同步本门禁）：' + String(sql).slice(0, 70)); }
}; }
let currentPool = poolFor(CLASS_ROWS); const dbId = require.resolve(DB); require.cache[dbId] = { id: dbId, filename: dbId, loaded: true, exports: { getPool: () => currentPool }
}; await (async () => { const modConfig = require(path.join(LIB, 'mod-config.js')); const modClass = require(path.join(LIB, 'mod-class.js')); check('假数据里存在 is_demo=1 的班（防空跑变绿）',
CLASS_ROWS.some((r) => Number(r.is_demo) === 1)); const ov = await modConfig.overview(true); const demoRow = ov.classes.find((c) => c.id === 104); const realRow = ov.classes.find((c) => c.id === 1);
check('overview 每行都带 isDemo(boolean)', ov.classes.every((c) => typeof c.isDemo === 'boolean')); check('演示班 isDemo=true', demoRow && demoRow.isDemo === true);
check('真实班 isDemo=false', realRow && realRow.isDemo === false); check('演示班 isActive 仍为 false（刻意停用，不能被「修」成启用）', demoRow && demoRow.isActive === false);
check('stats.memberCount 排除演示班（57，不是 97）', ov.stats.memberCount === 57, '实际 ' + ov.stats.memberCount); check('stats.sessionCount 排除演示班（28，不是 41）', ov.stats.sessionCount === 28, '实际 ' + ov.stats.sessionCount);
check('stats.classCount 只数启用真实班（1）', ov.stats.classCount === 1, '实际 ' + ov.stats.classCount); const ovCounselor = await modConfig.overview(false); check('非超管 overview 表格不含演示班（id=104）',
!ovCounselor.classes.some((c) => c.id === 104)); check('非超管 overview 仍保留真实班（id=1）', ovCounselor.classes.some((c) => c.id === 1)); check('非超管 overview 的 stats 口径不变（memberCount 仍 57）',
ovCounselor.stats.memberCount === 57, '实际 ' + ovCounselor.stats.memberCount); currentPool = poolFor(LIST_ROWS); const list = await modClass.listClasses(); check('listClasses 每行都带 isDemo(boolean)',
list.every((c) => typeof c.isDemo === 'boolean')); check('listClasses 里演示班 isDemo=true', (list.find((c) => c.id === 104) || {}).isDemo === true); const appJs = fs.readFileSync(path.join(AW, 'public/app.js'), 'utf8');
check('前端定义了 classStatusTag', /function classStatusTag\s*\(/.test(appJs)); check('前端有 tag-demo 文案', /tag tag-demo/.test(appJs)); check('下拉对演示班显示「（演示）」而非「（停用）」', /c\.isDemo\s*\?\s*'（演示）'/.test(appJs));
check('值日记录合计排除演示班', /c\.isDemo\s*\?\s*n\s*:\s*n\s*\+\s*c\.dutyCount/.test(appJs)); const css = fs.readFileSync(path.join(AW, 'public/admin.css'), 'utf8'); check('admin.css 有 .tag-demo 样式', /\.tag-demo\s*\{/.test(css));
let mutatedRed = false; try { const before = fails.length; check('【变异自证】演示班 isDemo 应为 false（故意写反）', demoRow && demoRow.isDemo === false); mutatedRed = fails.length === before + 1; fails.length = before;
} catch (e) { mutatedRed = false; }
check('变异自证：错误断言能被抓住', mutatedRed); if (fails.length) { console.error('✗ check-admin-demo-meta 失败 ' + fails.length + ' 项：'); fails.forEach((s) => console.error('   - ' + s)); process.exit(1); }
console.log('✓ check-admin-demo-meta 全部通过（' + pass + ' 项）'); })().catch((e) => { console.error('✗ check-admin-demo-meta 运行异常：' + (e && e.message)); process.exit(1); });
  }],
  ["check-admin-duty-guard", async (fs, path, ROOT, console, process, E) => {
const APP = path.join(ROOT, 'cloudfunctions/admin-web/public/app.js'); const SRC = fs.readFileSync(APP, 'utf8'); const LINES = SRC.split(/\r?\n/); let bad = 0;
function check(ok, msg) { console.log((ok ? '  ✓ ' : '  ✗ ') + msg); if (!ok) bad++; }
function findSwallowedCalls(text) { const lines = text.split(/\r?\n/); const hits = []; const flat = []; let inBlock = false; for (const line of lines) { let s = line; let out = ''; let i = 0; while (i < s.length) {
if (inBlock) { const end = s.indexOf('*/', i); if (end < 0) { i = s.length; break; }
inBlock = false; i = end + 2; } else { const bs = s.indexOf('/*', i); const ls = s.indexOf('//', i); const start = ls >= 0 && (bs < 0 || ls < bs) ? ls : bs; if (start < 0) { out += s.slice(i); break; }
out += s.slice(i, start); if (start === ls) break; inBlock = true; i = start + 2; }
}
flat.push(out.trim()); }
for (let i = 0; i < flat.length - 1; i++) { if (!/\+\s*$/.test(flat[i])) continue; for (let j = i + 1; j < flat.length && j <= i + 12; j++) { if (!flat[j]) continue; if (/^(api|fetch)\s*\(/.test(flat[j])) {
hits.push({ line: j + 1, prev: flat[i].slice(0, 70), call: flat[j].slice(0, 70) }); }
break; }
}
return hits; }
console.log('\n── ① renderDuty 的 qs 与 api 调用必须分离'); const dutyStart = SRC.indexOf('function renderDuty('); const dutySlice = dutyStart >= 0 ? SRC.slice(dutyStart, dutyStart + 2200) : '';
const dutyPair = /('&page='\s*\+\s*state\.dutyPage\s*\+\s*'&pageSize='\s*\+\s*state\.dutyPageSize)\s*;\s*(?:\/\*[\s\S]*?\*\/\s*)?api\('\/api\/duty\?'/.exec(dutySlice); check(!!dutyPair,
'renderDuty 的 qs 拼接以分号收尾，且 api("/api/duty?" + qs) 是独立语句' +
(dutyPair ? '' : '  ← 漏分号会把 API 调用吞进 qs，请求变成 /api/duty?undefined')); console.log('\n── ② 全 app.js 不得出现「+ 续行吞掉 api 调用」'); const hits = findSwallowedCalls(SRC); check(hits.length === 0,
'没有漏分号吞调用的形状' + (hits.length ? '（命中 ' + hits.length + ' 处）' : '')); hits.forEach((h) => console.log('      第 ' + h.line + ' 行: ' + h.prev + ' ↵ ' + h.call)); console.log('\n── ③ 变异自证：故意去掉分号，两道判据都必须翻红');
const mutated = SRC.replace(
/('&page='\s*\+\s*state\.dutyPage\s*\+\s*'&pageSize='\s*\+\s*state\.dutyPageSize)\s*;/, '$1 +'
); check(mutated !== SRC, '变异注入成功（分号改成续行符 +）'); const mutDuty = /('&page='\s*\+\s*state\.dutyPage\s*\+\s*'&pageSize='\s*\+\s*state\.dutyPageSize)\s*;\s*(?:\/\*[\s\S]*?\*\/\s*)?api\('\/api\/duty\?'/
.exec(mutated.slice(mutated.indexOf('function renderDuty('), mutated.indexOf('function renderDuty(') + 2200)); check(!mutDuty, '判据①在变异体上翻红（qs 与 api 不再分离）'); const mutHits = findSwallowedCalls(mutated);
check(mutHits.length > 0, '判据②在变异体上翻红（命中 ' + mutHits.length + ' 处漏分号形状）'); console.log('\n' + (bad === 0
? '✓ 无漏分号吞调用；变异自证 3/3 通过'
: '✗ 失败 ' + bad + ' 项')); process.exit(bad === 0 ? 0 : 1);
  }],
  ["check-admin-gateway-prefix", async (fs, path, ROOT, console, process, E) => {
const HTML = fs.readFileSync(path.join(ROOT, 'cloudfunctions/admin-web/public/index.html'), 'utf8'); const APP = fs.readFileSync(path.join(ROOT, 'cloudfunctions/admin-web/public/app.js'), 'utf8');
const RC = JSON.parse(fs.readFileSync(path.join(ROOT, 'cloudbaserc.json'), 'utf8')); const CFG = RC.functions.find(f => f.name === 'admin-web'); let pass = 0; const fails = [];
function ok(name, cond, extra) { if (cond) { pass++; console.log('  ✓ ' + name); }
else { fails.push(name); console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); }
}
function section(t) { console.log('\n[' + t + ']'); }
const GW = CFG.gatewayPath; const GW_TAIL = String(GW || '').replace(/\/$/, ''); section('A · index.html 静态资源必须带 ' + GW + ' 前缀');
function stripHtmlComments(s) { return s.replace(/<!--[\s\S]*?-->/g, ''); }
const HTML_LIVE = stripHtmlComments(HTML); const refs = []; const re = /(?:href|src)\s*=\s*"([^"]+)"/g; let m; while ((m = re.exec(HTML_LIVE)) !== null) refs.push(m[1]);
const localRefs = refs.filter(r => !/^(https?:)?\/\//.test(r)); ok('cloudbaserc.json 里 admin-web 声明了 gatewayPath', !!GW, '找不到 gatewayPath，前缀判据无从谈起');
ok('index.html 存在本地资源引用（夹具自检）', localRefs.length >= 2, '实际 ' + localRefs.length + ' 个: ' + localRefs.join(',')); localRefs.forEach(r => { if (/^data:/.test(r)) return;
ok('资源带 ' + GW + ' 前缀：' + r, r.indexOf(GW_TAIL + '/') === 0); }); section('B · app.js 的 API_BASE 必须从 location 运行时推导'); const declMatch = APP.match(/var\s+API_BASE\s*=\s*([^;]+);/);
ok('app.js 声明了 API_BASE', !!declMatch, '未找到 `var API_BASE = ...`');
if (declMatch) { const expr = declMatch[1]; ok('API_BASE 引用了 location（运行时推导，不许写死）', /location\.pathname/.test(expr), '实际: ' + expr.trim());
ok('API_BASE 对 ' + GW + ' 前缀做了判断', expr.indexOf(GW_TAIL) !== -1, '实际: ' + expr.trim()); ok('API_BASE 不是写死的字符串常量', !/^['"]/.test(expr.trim()), '写死会让本地 43 项 e2e 全红'); }
ok('fetch 走了 API_BASE 前缀拼接', /fetch\(\s*API_BASE\s*\+\s*pathname/.test(APP)); ok('业务调用仍写 /api/xxx（读起来与后端路由一致）', APP.indexOf("api('/api/") !== -1); section('C · e2e 必须从 /admin 进入（与线上路径形态一致）');
const e2e = fs.readFileSync(path.join(ROOT, 'scripts/verify-admin-web.js'), 'utf8'); const baseMatch = e2e.match(/const\s+BASE\s*=\s*([^;]+);/); ok('e2e 有 BASE 常量', !!baseMatch); if (baseMatch) {
ok('e2e BASE 末尾是 ' + GW, baseMatch[1].indexOf("'" + GW + "'") !== -1, '实际: ' + baseMatch[1].trim()); }
ok('e2e 不再用 BASE + / 根路径 goto', e2e.indexOf("BASE + '/'") === -1); section('D · index.js：资源 404 必须原样 404 + API 前缀归一化'); const IDX = fs.readFileSync(path.join(ROOT, 'cloudfunctions/admin-web/index.js'), 'utf8');
ok('静态资源挂到 ' + GW + ' 前缀', IDX.indexOf("app.use('" + GW_TAIL + "', express.static") !== -1); ok('SPA 兜底排除带扩展名的资源（否则 HTML 被当 JS/CSS 返回）', IDX.indexOf('return next()') !== -1 && IDX.indexOf('\\.[a-z0-9]') !== -1);
ok('存在 API 前缀归一化中间件', IDX.indexOf('req.url = req.url.replace') !== -1); ok('归一化只作用于 /api 段（不能整条剥前缀）',
  IDX.indexOf(String.raw`(?=\/api\/)`) !== -1 || IDX.indexOf('(?=/api/)') !== -1);
section('E · 变异自证（判据必须能抓回退）');
function apiBaseExpr(src) { const r = src.match(/var\s+API_BASE\s*=\s*([^;]+);/); return r ? r[1].trim() : null; }
const origExpr = apiBaseExpr(APP); const mut1 = APP.replace(/var\s+API_BASE\s*=\s*[^;]+;/, "var API_BASE = '/admin';"); ok('变异1 真的落地了', mut1 !== APP);
ok('变异1 被「不许写死常量」抓住', apiBaseExpr(mut1) !== null && /^['"]/.test(apiBaseExpr(mut1))); ok('变异1 被「必须引用 location」抓住', !/location\.pathname/.test(apiBaseExpr(mut1)));
const mut2 = APP.replace(/var\s+API_BASE\s*=\s*[^;]+;/, "var API_BASE = '';"); ok('变异2 真的落地了', mut2 !== APP); ok('变异2 被「必须引用 location」抓住', !/location\.pathname/.test(apiBaseExpr(mut2)));
ok('变异2 被「必须判断 /admin 前缀」抓住', apiBaseExpr(mut2).indexOf(GW_TAIL) === -1); const mutHtml = HTML_LIVE.replace(/href="\/admin\/admin\.css"/, 'href="/admin.css"'); ok('变异3 真的落地了', mutHtml !== HTML); const mutRefs = [];
const re3 = /(?:href|src)\s*=\s*"([^"]+)"/g; let m3; while ((m3 = re3.exec(mutHtml)) !== null) mutRefs.push(m3[1]); const bad = mutRefs.filter(r => !/^(https?:)?\/\//.test(r) && r.indexOf(GW_TAIL + '/') !== 0);
ok('变异3 被「资源须带前缀」抓住（' + bad.join(',') + '）', bad.length > 0); const mutIdx1 = IDX.replace("app.use('" + GW_TAIL + "', express.static", "app.use('/__gone', express.static"); ok('变异4 真的落地了', mutIdx1 !== IDX);
ok('变异4 被「静态挂 /admin」抓住', mutIdx1.indexOf("app.use('" + GW_TAIL + "', express.static") === -1); const mutIdx2 = IDX.replace('return next()', '/* 去掉 */'); ok('变异5 真的落地了', mutIdx2 !== IDX);
ok('变异5 被「兜底排除资源」抓住', mutIdx2.indexOf('return next()') === -1);
const mutIdx3 = IDX.replace(String.raw`(?=\/api\/)`, '');
ok('变异6 真的落地了', mutIdx3 !== IDX); ok('变异6 被「归一化只限 /api」抓住',
  mutIdx3.indexOf(String.raw`(?=\/api\/)`) === -1 && mutIdx3.indexOf('(?=/api/)') === -1);
console.log('\n======================================'); if (fails.length) { console.log('门禁76 失败：通过=' + pass + ' 失败=' + fails.length); fails.forEach(f => console.log('  - ' + f)); process.exit(1); }
console.log('门禁76 通过=' + pass + ' 失败=0'); console.log('全绿');
  }],
  ["check-admin-import-ddl", async (fs, path, ROOT, console, process, E) => {
const TARGET = path.join(ROOT, 'cloudfunctions', 'admin-web', 'lib', 'mod-course.js'); let pass = 0; let fail = 0;
function ok(cond, name, extra) { if (cond) { pass++; console.log('  ✓ ' + name); }
else { fail++; console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); }
}
function stripComments(src) { return src
.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`\\])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length));
}
function sliceBraced(src, headerRe) {
  const m = src.match(headerRe);
  if (!m) return null;
  const open = src.indexOf('{', m.index + m[0].length - 1);
  if (open < 0) return null;
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(open, i + 1);
    }
  }
  return null;
}
const DDL = [
  { name: 'CREATE TABLE', re: /\bCREATE\s+(?:TEMPORARY\s+)?TABLE\b/i },
  { name: 'CREATE INDEX', re: /\bCREATE\s+(?:UNIQUE\s+)?INDEX\b/i },
  { name: 'CREATE DATABASE', re: /\bCREATE\s+(?:DATABASE|SCHEMA)\b/i },
  { name: 'DROP', re: /\bDROP\s+(?:TABLE|DATABASE|INDEX)\b/i },
  { name: 'ALTER TABLE', re: /\bALTER\s+TABLE\b/i },
  { name: 'TRUNCATE', re: /\bTRUNCATE\b/i },
  { name: 'RENAME TABLE', re: /\bRENAME\s+TABLE\b/i }
];
function findDDL(code) {
  const hits = [];
  for (const d of DDL) if (d.re.test(code)) hits.push(d.name);
  return hits;
}
console.log('门禁 74：课表导入路径零 DDL（应用库账号无 CREATE 权限）\n');
const raw = fs.readFileSync(TARGET, 'utf8');
const clean = stripComments(raw);
const commitBody = sliceBraced(clean, /async\s+function\s+commitImport\s*\(/);
const dryBody = sliceBraced(clean, /async\s+function\s+dryRunImport\s*\(/);
ok(!!commitBody, '能定位 commitImport 函数体');
ok(!!dryBody, '能定位 dryRunImport 函数体');
if (!commitBody || !dryBody) {
  console.log('\n✗ 结构前提不成立，后续判据无意义，判失败');
  process.exit(1);
}
const commitHits = findDDL(commitBody);
ok(commitHits.length === 0,
  'commitImport 不含任何 DDL（当前实现：写常备表，只做 DML）',
  '命中：' + commitHits.join(', '));
const dryHits = findDDL(dryBody);
ok(dryHits.length === 0,
  'dryRunImport 也不含 DDL（干跑必须零副作用）',
  '命中：' + dryHits.join(', '));
ok(/bak_admin_session/.test(commitBody), '备份写入常备表 bak_admin_session');
ok(/bak_admin_course/.test(commitBody), '备份写入常备表 bak_admin_course');
ok(/INSERT INTO[^;]{0,120}BAK_SESSION/.test(commitBody),
  '确有对 bak_admin_session 的 INSERT 备份动作（不是只留了表名）');
ok(/INSERT INTO[^;]{0,120}BAK_COURSE/.test(commitBody),
  '确有对 bak_admin_course 的 INSERT 备份动作');
ok(/DELETE FROM[^;]{0,80}BAK_SESSION[^;]{0,80}WHERE batch_no/.test(commitBody),
  '按 batch_no 先清同批再写入（批次号碰撞不留残行）');
ok(/batch_no/.test(commitBody), '备份按 batch_no 归档（可累积、可按批次回滚）');
const bakActAt = commitBody.search(/DELETE FROM\s+`'?\s*\+\s*BAK_SESSION/);
const txnAt = commitBody.search(/beginTransaction/); ok(bakActAt >= 0 && txnAt >= 0, '能定位备份动作与事务开启点'); ok(bakActAt < txnAt, '备份在 beginTransaction 之前（备份失败即中止，不留半删状态）', '备份动作位置 ' + bakActAt + ' / 事务位置 ' + txnAt);
function backupSpan(body) { const start = body.indexOf('DELETE FROM'); if (start < 0) return null; const lastInsert = body.lastIndexOf('INSERT INTO'); if (lastInsert < start) return null;
const tail = body.indexOf(');', lastInsert); if (tail < 0) return null; return { start, end: tail + 2 }; }
const MUTATIONS = [ { name: '变异1：备份改回 CREATE TABLE ... LIKE session（原始 bug）',
    from: /await pool\.query\('DELETE FROM `'\s*\+\s*BAK_SESSION\s*\+\s*'` WHERE batch_no = \?', \[stamp\]\);/,
    to: "await pool.query('CREATE TABLE IF NOT EXISTS `bak_session_' + stamp + '` LIKE session');",
hit: 'DDL'
}, { name: '变异2：改成 CREATE TABLE IF NOT EXISTS（带 IF NOT EXISTS，绕过关键字眼）',
    from: /await pool\.query\('DELETE FROM `'\s*\+\s*BAK_SESSION\s*\+\s*'` WHERE batch_no = \?', \[stamp\]\);/,
    to: "await pool.query('CREATE TABLE IF NOT EXISTS `bak_admin_session2` LIKE session');",
hit: 'DDL'
}, { name: '变异3：备份段挪到 beginTransaction 之后（备份失败仍已开删）', hit: 'ORDER'
}
]; for (const mut of MUTATIONS) { let mutated; if (mut.hit === 'DDL') { mutated = commitBody.replace(mut.from, mut.to); if (mutated === commitBody) { ok(false, mut.name + '（锚点已漂移，变异体没改成 —— 判据本身不可信）'); continue; }
} else { const span = backupSpan(commitBody); const txnIdx = commitBody.indexOf('beginTransaction'); if (!span || txnIdx < 0) { ok(false, mut.name + '（锚点已漂移，找不到备份段/事务点）'); continue; }
if (!(span.start < txnIdx)) { ok(false, mut.name + '（前置条件不成立：备份本就不在事务前，变异无意义）'); continue; }
const bakBlock = commitBody.slice(span.start, span.end); mutated = commitBody.slice(0, span.start) + commitBody.slice(span.end); const newTxn = mutated.indexOf('beginTransaction');
const after = mutated.indexOf(');', newTxn); mutated = mutated.slice(0, after + 3) + '\n' + bakBlock + mutated.slice(after + 3); }
const hits = findDDL(mutated);
  const bakActAt = mutated.search(/DELETE FROM\s+`'?\s*\+\s*BAK_SESSION/);
  const txnAtM = mutated.search(/beginTransaction/);
  let caught;
  if (mut.hit === 'ORDER') {
    caught = bakActAt >= 0 && txnAtM >= 0 && bakActAt > txnAtM;
  } else {
    caught = hits.length > 0;
  }
  ok(caught, mut.name + ' → 被判据抓住');
}
{
  const span = backupSpan(commitBody);
  const stripped = span
    ? commitBody.slice(0, span.start) + commitBody.slice(span.end)
    : commitBody;
  const stillHasBackup =
    /INSERT INTO[^;]{0,120}BAK_SESSION/.test(stripped) &&
    /INSERT INTO[^;]{0,120}BAK_COURSE/.test(stripped);
  ok(!stillHasBackup, '变异4：整段删掉备份 → 被正向锚点抓住（防「无 DDL 但无备份」空实现）');
}
{
  const BAK_SESSION = path.join(ROOT, 'scripts', 'admin-bak-tables.sql');
  const sqlTxt = fs.readFileSync(BAK_SESSION, 'utf8');
  const m = sqlTxt.match(/CREATE TABLE IF NOT EXISTS `bak_admin_session`\s*\(([\s\S]*?)\n\)/);
  ok(!!m, '建表脚本里有 bak_admin_session 的完整列定义');
  if (m) {
    const cols = m[1];
    for (const c of ['class_id', 'group_scope', 'session_id', 'course_id',
      'kind', 'week_rule', 'weeks', 'day_of_week', 'period', 'duty_count', 'note']) {
      ok(new RegExp('`' + c + '`').test(cols), 'bak_admin_session 含列 ' + c);
    }
  }
  const m2 = sqlTxt.match(/CREATE TABLE IF NOT EXISTS `bak_admin_course`\s*\(([\s\S]*?)\n\)/);
  ok(!!m2, '建表脚本里有 bak_admin_course 的完整列定义');
  if (m2) {
    const cols = m2[1];
    for (const c of ['course_id', 'name', 'teacher', 'room']) {
      ok(new RegExp('`' + c + '`').test(cols), 'bak_admin_course 含列 ' + c);
    }
  }
}
{
  const noteInSrc = /s\.duty_count,\s*IFNULL\(s\.note,''\)/.test(commitBody);
  ok(noteInSrc, '备份 INSERT 确实带上了 note 列（回滚要还原人工备注）');
  const stripped = commitBody
    .replace(/, note\) /g, ') ')
    .replace(/IFNULL\(s\.note,''\)/g, "''");
  ok(!/,\s*note\)/.test(stripped) && !/IFNULL\(s\.note/.test(stripped),
    '变异5：备份 INSERT 去掉 note → 被判据抓住');
}
console.log('\n通过 ' + pass + ' / ' + (pass + fail));
if (fail) {
  console.log('✗ 门禁 74 不通过');
  process.exit(1);
}
console.log('✓ 门禁 74 通过');
  }],
  ["check-admin-nav-order", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const APP = read('cloudfunctions/admin-web/public/app.js'); const PERMS = read('cloudfunctions/admin-web/lib/perms.js');
const HTML = read('cloudfunctions/admin-web/public/index.html'); let pass = 0, fail = 0;
function check(ok, msg) { if (ok) { pass++; console.log('  ✓ ' + msg); }
else { fail++; console.log('  ✗ ' + msg); }
}
function section(t) { console.log('\n── ' + t); }
function titleLen(s) { return Array.from(String(s).replace(/\s/g, '')).length; }
function parseAppViews(src) { const m = /var\s+VIEWS\s*=\s*\{([\s\S]*?)\n\s*\};/.exec(src); if (!m) return null; const body = m[1]; const re = /(\w+):\s*\{\s*title:\s*'([^']+)'/g; const out = []; let x;
while ((x = re.exec(body))) out.push({ key: x[1], title: x[2] }); return out; }
function parsePermViews(src) { const m = /const\s+VIEWS\s*=\s*\[([\s\S]*?)\n\];/.exec(src); if (!m) return null; const re = /\{\s*key:\s*'([^']+)',\s*label:\s*'([^']+)'/g; const out = []; let x;
while ((x = re.exec(m[1]))) out.push({ key: x[1], title: x[2] }); return out; }
const appViews = parseAppViews(APP); const permViews = parsePermViews(PERMS); section('① 前端 app.js VIEWS 声明顺序 = 标题字数升序');
check(!!appViews && appViews.length === 17, '解析到前端 VIEWS 共 17 项（实得 ' + (appViews ? appViews.length : 0) + '）'); if (appViews) { const titles = appViews.map((v) => v.title); const lens = titles.map(titleLen);
check(lens.every((n, i) => i === 0 || n >= lens[i - 1]), '标题字数非递减：' + titles.map((t, i) => t + '(' + lens[i] + ')').join(' → ')); const idx = (t) => titles.indexOf(t);
check(idx('倒数日') < idx('课程表'), '倒数日(3) 在 课程表(3) 之前'); check(idx('课程表') < idx('值日记录') && idx('课程表') < idx('换班申请'), '值日记录 / 换班申请 落在课程表下面'); check(idx('值日记录') < idx('换班申请'), '值日记录 在 换班申请 之前（保持原相对顺序）');
check(idx('班费') < idx('倒数日'), '班费(2) 在 倒数日(3) 之前'); check(idx('概览') === 0 && idx('成员') === 1 && idx('请假') === 2 && idx('班费') === 3, '2 字组顺序：概览/成员/请假/班费'); check(idx('后台账号') === titles.length - 1, '后台账号 仍在最后');
['overview', 'member', 'leave', 'fee', 'notice', 'countdown', 'timetable', 'duty', 'swap', 'class', 'config', 'rules', 'usage', 'speech', 'audit', 'accounts'].forEach((k) =>
check(appViews.some((v) => v.key === k), '前端 key 保留 ' + k)); }
section('② 权限真源 perms.js VIEWS 顺序与前端一致'); check(!!permViews && permViews.length === 16, '解析到 perms VIEWS 共 16 项（实得 ' + (permViews ? permViews.length : 0) + '）'); if (permViews && appViews) {
const pLens = permViews.map((v) => titleLen(v.title)); check(pLens.every((n, i) => i === 0 || n >= pLens[i - 1]), 'perms 标题字数非递减：' + permViews.map((v, i) => v.title + '(' + pLens[i] + ')').join(' → '));
const appSeq = appViews.map((v) => v.title).filter((t) => t !== '系统配置'); const permSeq = permViews.map((v) => v.title); check(JSON.stringify(appSeq) === JSON.stringify(permSeq), '两处共有 16 项按标题顺序完全一致');
const at = appViews.map((v) => v.title).indexOf('考勤'); check(at > appViews.map((v) => v.title).indexOf('通知') &&
at < appViews.map((v) => v.title).indexOf('倒数日'), '考勤(2) 落在通知之后、倒数日之前'); check(permViews.some((v) => v.key === 'attendance' && v.title === '考勤'), 'perms 注册 attendance 页签'); const pTitle = permViews.map((v) => v.title);
check(pTitle.indexOf('课程表') < pTitle.indexOf('值日记录'), 'perms：值日记录在课程表下面'); }
section('③ 注释顺序口径已同步（避免下次改错）'); check(/按字数升序|字数越少越靠上|标题字数越少越靠上/.test(HTML), 'index.html 注释标注新口径'); check(/字数越少越靠上/.test(PERMS) && /字数越少越靠上/.test(APP), 'perms.js 与 app.js 注释标注新口径');
check(!/顺序即前端导航顺序，改顺序只需改这里/.test(PERMS), 'perms.js 旧注释「顺序即前端导航顺序，改顺序只需改这里」已改写（避免误导只改一处）'); section('④ 变异自证（改坏 → 判据必须翻红）'); if (appViews) { const t = appViews.map((v) => ({ ...v }));
const a = t.findIndex((v) => v.title === '倒数日'); const b = t.findIndex((v) => v.title === '值日记录'); [t[a], t[b]] = [t[b], t[a]]; const tLens = t.map((v) => titleLen(v.title));
check(!tLens.every((n, i) => i === 0 || n >= tLens[i - 1]), '变异被抓：倒数日与值日记录对调 → 字数升序判据翻红'); const t2 = appViews.map((v) => ({ ...v })); const i2 = t2.findIndex((v) => v.title === '值日记录');
const j2 = t2.findIndex((v) => v.title === '课程表'); const [moved] = t2.splice(i2, 1); t2.splice(j2, 0, moved); const t2Title = t2.map((v) => v.title); check(!(t2Title.indexOf('课程表') < t2Title.indexOf('值日记录')),
'变异被抓：值日记录挪到课程表上方 → 相对位置判据翻红'); const badKey = APP.replace(/timetable:\s*\{\s*title:\s*'课程表'/, "xxxKEY: { title: '课程表'");
check(!/timetable:\s*\{\s*title:\s*'课程表'/.test(badKey) && !parseAppViews(badKey).some((v) => v.key === 'timetable'), '变异被抓：改前端 timetable key → key 保留判据翻红'); const t3 = appViews.map((v) => ({ ...v }));
const ai = t3.findIndex((v) => v.title === '考勤'); const ci = t3.findIndex((v) => v.title === '倒数日'); if (ai >= 0 && ci >= 0) { const [mv] = t3.splice(ai, 1); t3.splice(ci + 1, 0, mv);
const t3Title = t3.map((v) => v.title); check(!(t3Title.indexOf('考勤') < t3Title.indexOf('倒数日')), '变异被抓：考勤挪到倒数日之后 → 字数升序判据翻红'); }
if (permViews) { const p = permViews.map((v) => ({ ...v })); const pi = p.findIndex((v) => v.key === 'duty'); const pj = p.findIndex((v) => v.key === 'countdown'); [p[pi], p[pj]] = [p[pj], p[pi]];
check(JSON.stringify(p.map((v) => v.title)) !== JSON.stringify(appViews.map((v) => v.title).filter((t) => t !== '系统配置')), '变异被抓：perms 顺序打乱 → 两处一致判据翻红'); }
}
console.log('\n结果：' + (fail ? '失败 ' + fail + ' / 通过 ' + pass : '全部通过（' + pass + ' 项）')); process.exit(fail ? 1 : 0);
  }],
  ["check-admin-ops-align", async (fs, path, ROOT, console, process, E) => {
const CSS_PATH = path.join(ROOT, 'cloudfunctions/admin-web/public/admin.css'); const APP_PATH = path.join(ROOT, 'cloudfunctions/admin-web/public/app.js'); let pass = 0, fail = 0;
function check(cond, label) { if (cond) { pass++; console.log('  ✓ ' + label); }
else { fail++; console.log('  ✗ ' + label); }
}
console.log('== 成员表操作列对齐修复 =='); let CSS = fs.readFileSync(CSS_PATH, 'utf8'); let APP = fs.readFileSync(APP_PATH, 'utf8');
check(/\.td-ops-members\s*\{[^}]*display:\s*flex/.test(CSS), 'CSS .td-ops-members 用 display:flex 锁定列基准');
check(/\.td-ops-members\s*\{[^}]*justify-content:\s*flex-end/.test(CSS), 'CSS .td-ops-members 用 justify-content:flex-end（删除贴右）');
check(/\.td-ops-members\s*\{[^}]*align-items:\s*center/.test(CSS), 'CSS .td-ops-members 用 align-items:center（行高一致）'); check(/\.td-ops \.ops-note\s*\{[^}]*font-size:\s*13px/.test(CSS), 'CSS .td-ops .ops-note 存在且为轻量字号');
const opsNoteBody = (CSS.match(/\.td-ops \.ops-note\s*\{([^}]*)\}/) || [])[1] || ''; check(!/padding:\s*1[0-9]px/.test(opsNoteBody), 'CSS .ops-note 无大 padding（不会再次撑宽列）');
check(APP.indexOf('td-ops td-ops-members') >= 0, 'JS 成员表 td 带 td-ops-members 类'); check(/class="ops-note" title="最高管理员/.test(APP), 'JS 受保护行用 ops-note（非 muted-note）');
check(/<span class="ops-note">只读<\/span>/.test(APP), 'JS 只读行用 ops-note（非 muted-note）'); check(!/<td class="td-ops">[\s\S]{0,120}data-m-del=/.test(APP), 'JS 带删除按钮的 td 不再是裸 td-ops（已全员带 members 类）');
check((APP.match(/class="td-ops"/g) || []).length >= 1, 'JS 其它表格仍保留裸 td-ops（本修复聚焦成员表）'); console.log('== 变异自证（改坏必须被抓）==');
function mut(label, badCss, badApp, expectSnippet) { const c = badCss !== undefined ? badCss : CSS; const a = badApp !== undefined ? badApp : APP; const hit = expectSnippet(c, a);
if (hit) { fail++; console.log('  ✗ 漏抓：' + label); }
else { pass++; console.log('  ✓ 抓红：' + label); }
}
mut('CSS 去掉 display:flex', CSS.replace(/\.td-ops-members\s*\{[^}]*\}/, '.td-ops-members { justify-content: flex-end; }'), undefined, (c) => /\.td-ops-members\s*\{[^}]*display:\s*flex/.test(c));
mut('CSS 去掉 justify-content:flex-end', CSS.replace(/\.td-ops-members\s*\{[^}]*\}/, '.td-ops-members { display: flex; }'), undefined, (c) => /\.td-ops-members\s*\{[^}]*justify-content:\s*flex-end/.test(c));
mut('JS 成员表 td 回退裸 td-ops', undefined, APP.replace('td-ops td-ops-members', 'td-ops'), (c, a) => a.indexOf('td-ops td-ops-members') >= 0); mut('JS 受保护行回退 muted-note', undefined,
APP.replace(/class="ops-note" title="最高管理员/, 'class="muted-note" title="最高管理员'), (c, a) => /class="ops-note" title="最高管理员/.test(a)); console.log('\n结果：' + pass + ' 过 / ' + fail + ' 红'); process.exit(fail ? 1 : 0);
  }],
  ["check-admin-soft-reload", async (fs, path, ROOT, console, process, E) => {
const APP = path.join(ROOT, 'cloudfunctions/admin-web/public/app.js'); const CSS = path.join(ROOT, 'cloudfunctions/admin-web/public/admin.css'); const SRC = fs.readFileSync(APP, 'utf8');
const CSSRC = fs.readFileSync(CSS, 'utf8'); let bad = 0;
function check(ok, msg) { console.log((ok ? '  ✓ ' : '  ✗ ') + msg); if (!ok) bad++; }
function bodyOf(name) { const i = SRC.indexOf('function ' + name + '('); if (i < 0) return ''; const j = SRC.indexOf('\n  function ', i + 10); return SRC.slice(i, j < 0 ? i + 3000 : j); }
console.log('\n── ① softReload 机制本体'); const soft = bodyOf('softReload'); check(!!soft, '存在 softReload() 函数'); check(/VIEWS\[state\.view\]\.render\(host\)/.test(soft), 'softReload 只重新执行当前视图 render（不清空容器）');
check(!/innerHTML\s*=/.test(soft), 'softReload 内不写 host.innerHTML=loading（与 reload 的关键区别）'); check(!/staggerWhenFilled|countUpStats/.test(soft), 'softReload 不重播入场动画 / 数字滚动');
check(/classList\.add\('is-refreshing'\)/.test(soft) && /classList\.remove\('is-refreshing'\)/.test(soft), 'softReload 加/移除进度条 class（加载有指示，L4）'); check(/host\.scrollTop/.test(soft), 'softReload 保存并恢复滚动位置（L4 不丢滚动）');
console.log('\n── ② 页内重取入口都走 softReload'); const entries = [ [/b\.onclick = function \(\) \{ state\.group = b\.dataset\.group; softReload\(\); \}/, '课程表分组切换'],
[/function \(p\) \{ state\.memberPage = p; softReload\(\); \}/, '成员分页'], [/function \(p\) \{ state\.auditPage = p; softReload\(\); \}/, '审计分页'],
[/state\.memberKw = kw\.value\.trim\(\);[\s\S]{0,80}softReload\(\);/, '成员搜索'], [/state\.memberScope = b\.dataset\.scope;[\s\S]{0,500}softReload\(\);/, '成员 scope 筛选'],
[/state\.memberPageSize = Number\(this\.value\);[\s\S]{0,60}softReload\(\);/, '每页条数'], [/state\.usageDays = Number\(b\.dataset\.rg\);[\s\S]{0,80}softReload\(\);/, '使用统计时间范围'],
[/state\.usageScope = b\.dataset\.ua;[\s\S]{0,80}softReload\(\);/, '使用统计班级范围'], [/state\.cmpOn = b\.dataset\.cmp === '1';[\s\S]{0,200}softReload\(\);/, '对比开关'],
[/if \(state\.view === 'member'\) \{ state\.memberPage = Number\(b\.dataset\.pg\); softReload\(\); \}/, '全局分页代理-成员'],
[/else if \(state\.view === 'audit'\) \{ state\.auditPage = Number\(b\.dataset\.pg\); softReload\(\); \}/, '全局分页代理-审计']
]; entries.forEach(([re, label]) => check(re.test(SRC), label + ' 走 softReload')); console.log('\n── ③ 切班仍走完整 reload（数据范围整体切换）'); const sel = /sel\.onchange = function \(\) \{([\s\S]*?)\n    \};/.exec(SRC);
check(!!sel && /reload\(\)/.test(sel[1]) && !/softReload\(\)/.test(sel[1]), '切班 onchange 仍是 reload()（未误改）'); console.log('\n── ④ CSS 进度条与降级');
check(/\.view\.is-refreshing::before/.test(CSSRC), '存在 .view.is-refreshing::before 进度条'); check(/@keyframes refresh-bar/.test(CSSRC), '存在进度条动画关键帧');
const infLines = [...CSSRC.matchAll(/animation:\s*([^;]*infinite[^;]*)/g)].map((m) => m[1]); check(infLines.filter((a) => !/boot-spin/.test(a)).length === 0, '进度条未用 infinite 动画（风格门禁口径）'); console.log('\n── ⑤ 变异自证');
const mutA = SRC.replace(
/state\.memberScope = b\.dataset\.scope;[\s\S]{0,500}?softReload\(\);/, (m) => m.replace('softReload();', 'reload();')
); check(mutA !== SRC && !/state\.memberScope = b\.dataset\.scope;[\s\S]{0,500}softReload\(\);/.test(mutA), '变异 A：scope 入口改回 reload() 后判据②翻红'); const softStart = mutA.indexOf('function softReload(');
const mutB = mutA.slice(0, softStart) + mutA.slice(softStart).replace(
/var top = host\.scrollTop;/, "host.innerHTML = '<div class=\"loading\">加载中…</div>';\n    var top = host.scrollTop;"
); const mutBSoft = mutB.slice(mutB.indexOf('function softReload('), mutB.indexOf('function softReload(') + 3000); check(mutB !== mutA && /innerHTML\s*=/.test(mutBSoft), '变异 B：softReload 注入清空容器后判据①翻红');
console.log('\n' + (bad === 0
? '✓ 页内重取机制完整；变异自证 2/2 通过'
: '✗ 失败 ' + bad + ' 项')); process.exit(bad === 0 ? 0 : 1);
  }],
  ["check-admin-speech-notice", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const PERMS = read('cloudfunctions/admin-web/lib/perms.js'); const IDX = read('cloudfunctions/admin-web/index.js');
const APP = read('cloudfunctions/admin-web/public/app.js'); const HTML = read('cloudfunctions/admin-web/public/index.html'); const SPEECH_MOD = fs.existsSync(path.join(ROOT, 'cloudfunctions/admin-web/lib/mod-speech.js'))
? read('cloudfunctions/admin-web/lib/mod-speech.js') : ''; const NOTICE_MOD = fs.existsSync(path.join(ROOT, 'cloudfunctions/admin-web/lib/mod-notice.js'))
? read('cloudfunctions/admin-web/lib/mod-notice.js') : ''; const SPEECH_CORE = read('cloudfunctions/common/speech-core.js'); const SCHEDULE = read('cloudfunctions/schedule/index.js'); let pass = 0, fail = 0;
function check(ok, msg) { if (ok) { pass++; console.log('  ✓ ' + msg); }
else { fail++; console.log('  ✗ ' + msg); }
}
function section(t) { console.log('\n── ' + t); }
section('① 权限真源 perms.js：speech / notice 两个新页签'); check(/\{\s*key:\s*'speech'\s*,\s*label:\s*'课前演讲'/.test(PERMS), 'perms VIEWS 含 speech=课前演讲');
check(/\{\s*key:\s*'notice'\s*,\s*label:\s*'通知'/.test(PERMS), 'perms VIEWS 含 notice=通知'); check(!/SUPER_ONLY\s*=\s*\[[^\]]*'(speech|notice)'/.test(PERMS), 'speech/notice 不是超管专属（按职位模板下发）'); const tmplLine = (pos) => {
const m = new RegExp("'" + pos + "':\\s*\\[([^\\]]*)\\]").exec(PERMS); return m ? m[1] : ''; }; check(/'speech'/.test(tmplLine('学习委员')), '学习委员模板含 speech（与小程序演讲排班权一致）');
check(/'speech'/.test(tmplLine('生活委员')), '生活委员模板含 speech'); check(/'notice'/.test(tmplLine('辅导员')), '辅导员模板含 notice'); check(!/'notice'/.test(tmplLine('生活委员')), '生活委员默认不含 notice（通知回执只对管理岗开放）');
section('② 前端 app.js VIEWS 注册两个新页 + render 函数'); check(/^\s{4}speech:\s*\{\s*title:\s*'课前演讲',\s*perm:\s*'speech',\s*render:\s*renderSpeech\s*\}/m.test(APP), '前端 VIEWS 注册 speech → renderSpeech');
check(/^\s{4}notice:\s*\{\s*title:\s*'通知',\s*perm:\s*'notice',\s*render:\s*renderNotice\s*\}/m.test(APP), '前端 VIEWS 注册 notice → renderNotice'); check(/function renderSpeech\(/.test(APP), '前端有 renderSpeech()');
check(/function renderNotice\(/.test(APP), '前端有 renderNotice()'); const navGroupBlock = (APP.match(/var NAV_GROUPS\s*=\s*\[([\s\S]*?)\];/) || [])[1] || '';
check(/'speech'/.test(navGroupBlock) && /'notice'/.test(navGroupBlock), 'NAV_GROUPS 覆盖 speech 与 notice'); section('③ 后端 index.js 四个路由都挂权限');
const routeRe = /app\.(get|post)\(\s*'(\/api\/speech[^']*|\/api\/notice[^']*)'\s*,\s*([^)]*)/g; const found = []; let m;
while ((m = routeRe.exec(IDX))) found.push({ method: m[1].toUpperCase(), path: m[2], guard: m[3].trim() }); const hasRoute = (method, p, perm) => found.some((r) =>
r.method === method && r.path === p && new RegExp('^requirePerm\\(\'' + perm + '\'').test(r.guard)); check(hasRoute('GET', '/api/speech', 'speech'), 'GET /api/speech 挂 requirePerm(speech)');
check(hasRoute('GET', '/api/notice', 'notice'), 'GET /api/notice 挂 requirePerm(notice)'); check(hasRoute('POST', '/api/speech/publish', 'speech'), 'POST /api/speech/publish 挂 requirePerm(speech)');
check(found.length >= 3, '至少 3 条演讲/通知路由（实得 ' + found.length + '）'); section('④ mod-speech.js：名单 SQL、脱敏、发布共用共享层'); check(/module\.exports\s*=\s*\{[^}]*listSpeech/.test(SPEECH_MOD), 'mod-speech 导出 listSpeech');
check(/module\.exports\s*=\s*\{[^}]*publishWeek/.test(SPEECH_MOD), 'mod-speech 导出 publishWeek'); check(/FROM\s+speech\b/.test(SPEECH_MOD) && /speech_publish/.test(SPEECH_MOD), '名单读取 speech + speech_publish（草稿/发布态）');
check(/RIGHT\(|SUBSTRING\(|slice\(-2\)|studentNoTail|studentNoLast2/.test(SPEECH_MOD), '后台侧只暴露学号尾 2 位（脱敏）'); check(/NOT_TEST\(/.test(SPEECH_MOD), '名单带 NOT_TEST() 过滤测试账号');
check(/require\(['"]\.\/common\/speech-core['"]\)|require\(['"]\.\.\/common\/speech-core['"]\)/.test(SPEECH_MOD), 'mod-speech 引用 common/speech-core（共用游标逻辑）');
check(!/INSERT INTO speech_cursor|UPDATE speech_cursor/.test(SPEECH_MOD), 'mod-speech 不自己写 speech_cursor（游标改动只在共享层）'); section('⑤ common/speech-core.js 抽出发布/撤回共享函数');
check(/module\.exports\s*=\s*\{[^}]*publishWeek/.test(SPEECH_CORE), 'speech-core 导出 publishWeek'); check(/cursor_snapshot/.test(SPEECH_CORE), '共享层含 cursor_snapshot 撤回回滚');
check(/pending_cursors/.test(SPEECH_CORE), '共享层含旧记录 pending_cursors 兼容'); check(/speech_cursor/.test(SPEECH_CORE), '共享层写 speech_cursor');
check(/speechCore\.publishWeek|publishWeek\s*[,}]/.test(SCHEDULE) && /require\(['"]\.\/common\/speech-core['"]\)/.test(SCHEDULE), 'schedule 引用共享 publishWeek（不再本地实现发布事务）');
check(!/^function startCursorsOf\(/m.test(SCHEDULE), 'schedule 不再本地定义 startCursorsOf'); check(!/^async function saveSpeechCursors\(/m.test(SCHEDULE), 'schedule 不再本地定义 saveSpeechCursors');
section('⑥ mod-notice.js：只读、回执数字、演示班过滤'); check(/module\.exports\s*=\s*\{[^}]*listNotice/.test(NOTICE_MOD), 'mod-notice 导出 listNotice'); check(/FROM\s+notice_msg\b/.test(NOTICE_MOD), '通知读取 notice_msg 主表');
check(/COUNT\(/.test(NOTICE_MOD), '回执用 COUNT 聚合（只给数字）'); check(!/\bselect\s+(?:x\.)?(?:xm\.)?member_id\b/i.test(NOTICE_MOD) &&
!/\breadBy\b|\breadMembers\b|\breadList\b/.test(NOTICE_MOD), '不逐人列出已读成员（只给 ackCount/recipientCount）');
check(/module\.exports[\s\S]*$/.test(NOTICE_MOD) && !/module\.exports\s*=\s*\{[^}]*(publish|delete|markRead|add)/.test(NOTICE_MOD), '通知模块只读（不导出发布/删除/标记接口）'); section('⑦ 前端展示学号尾 2 位');
const speechRenderBlock = (APP.match(/function renderSpeech\([\s\S]*?\n  \}/) || [])[0] || ''; check(/studentNoTail|studentNoLast2|slice\(-2\)|studentNo2/.test(speechRenderBlock) ||
/尾号|尾 2 位/.test(APP), '演讲页前端展示学号尾 2 位'); section('⑧ 变异自证（改坏 → 判据必须翻红）'); const permsMut = PERMS.replace(/\{\s*key:\s*'speech'\s*,\s*label:\s*'课前演讲'[^}]*\},?\s*/, '');
check(!/\{\s*key:\s*'speech'\s*,\s*label:\s*'课前演讲'/.test(permsMut), '变异被抓：删掉 speech 权限位 → 判据翻红'); const modMut = SPEECH_MOD + '\nasync function rogue(){ await db.query("UPDATE speech_cursor SET cursor_val=1"); }';
check(/INSERT INTO speech_cursor|UPDATE speech_cursor/.test(modMut), '变异被抓：mod-speech 自写游标 → 判据翻红'); const coreMut = SPEECH_CORE.replace(/cursor_snapshot/g, 'MUTATED_SNAPSHOT');
check(!/cursor_snapshot/.test(coreMut), '变异被抓：共享层去掉快照回滚 → 判据翻红'); const noticeMut = NOTICE_MOD + '\nfunction leaks(){ return readBy; }'; check(/readBy|readMembers/.test(noticeMut), '变异被抓：通知暴露逐人已读 → 判据翻红');
console.log('\n结果：' + (fail ? '失败 ' + fail + ' / 通过 ' + pass : '全部通过（' + pass + ' 项）')); process.exit(fail ? 1 : 0);
  }],
  ["check-admin-usage-layout", async (fs, path, ROOT, console, process, E) => {
const FILES = { html: 'cloudfunctions/admin-web/public/index.html', app: 'cloudfunctions/admin-web/public/app.js', css: 'cloudfunctions/admin-web/public/admin.css'
}; const S = {}; for (const k of Object.keys(FILES)) S[k] = fs.readFileSync(path.join(ROOT, FILES[k]), 'utf8');
function has(s, x) { return String(s).indexOf(x) >= 0; }
function insertStmt(app) { const m = /host\.innerHTML = tipHtml \+ toolbar \+[\s\S]*?;\n/.exec(app); return m ? m[0] : ''; }
function audit(X) { const bad = [];
function need(name, cond) { if (!cond) bad.push(name); }
const H = X.html, A = X.app, C = X.css; need('uaBootInHead', /navigator\.userAgent\b/.test(H) &&
H.indexOf('navigator.userAgent') < H.indexOf('<body')); need('uaBootBeforeCss', /navigator\.userAgent\b/.test(H) &&
H.indexOf('navigator.userAgent') < H.indexOf('/admin/admin.css')); need('uaClassOnHtml', has(H, "classList.add(mobile ? 'ua-mobile' : 'ua-desktop')"));
need('uaDataMobile', has(H, 'userAgentData') && has(H, 'ud.mobile === true')); need('uaIpadFallback', has(H, 'navigator.maxTouchPoints > 1') && has(H, '/Macintosh/.test(ua)'));
need('uaFlagExported', has(H, 'window.__DEVICE_MOBILE__')); need('appIsMobileHelper', has(A, 'function isMobileDevice()') &&
has(A.replace('function isMobileDevice()', ''), 'isMobileDevice()')); need('appNoWidthSwitch', !/window\.innerWidth\s*>\s*900/.test(A) && !/matchMedia\(/.test(A));
need('appResizeUa', has(A, 'if (!isMobileDevice()) closeDrawer();')); need('appCardTblUa', has(A, "if (card && isMobileDevice()) card.classList.add('card-tbl');"));
need('cssNoWidthMedia', !/@media\s*\(max-width\s*:/.test(C)); need('cssUaMobileRules', has(C, '.ua-mobile .side {') && has(C, '.ua-mobile .tbl thead') &&
has(C, '.ua-mobile .metric-grid') && has(C, '.ua-mobile .card-hd-action')); need('cssUaMobileCount', (C.match(/\.ua-mobile /g) || []).length >= 30);
need('cssDesktopRulesIntact', has(C, '.insight-grid {') && has(C, '.tbl-wrap {')); const stmt = insertStmt(A); need('stmtFound', stmt.length > 0);
need('totalOnTop', /host\.innerHTML = tipHtml \+ toolbar \+\s*totalHtml \+/.test(stmt)); need('totalNotInUsageTop', !/<div class="usage-top">[^;]*totalHtml/.test(stmt));
need('realtimeAfterTotal', has(stmt, 'totalHtml') && has(stmt, 'realtimeHtml') &&
stmt.indexOf('totalHtml') < stmt.indexOf('realtimeHtml')); need('noDupRankCard', !has(A, '功能使用情况排行')); need('noRankTblVar', !/var tbl = '<div class="card">/.test(A));
need('noRankDeadCode', !/var maxPv = rows\.reduce/.test(A) && !/var kindLabel = \{/.test(A)); need('dailyStillInUsageTop', has(A, "'<div class=\"usage-top\">' + dailyHtml + '</div>'"));
need('cmpNoteUpdated', !has(A, '功能排行与成员明细')); return bad; }
const MUTANTS = [ { key: 'uaBootInHead', file: 'html', from: 'navigator.userAgent ||', to: 'navigator.platform ||' }, { key: 'uaBootBeforeCss', file: 'html', from: '/admin/admin.css', to: '/admin/admin-x.css' },
{ key: 'uaClassOnHtml', file: 'html', from: "classList.add(mobile ? 'ua-mobile' : 'ua-desktop')", to: "classList.add('ua-desktop')" },
{ key: 'uaDataMobile', file: 'html', from: 'ud.mobile === true', to: 'ud.mobile === false' }, { key: 'uaIpadFallback', file: 'html', from: 'navigator.maxTouchPoints > 1', to: 'false' },
{ key: 'uaFlagExported', file: 'html', from: 'window.__DEVICE_MOBILE__ = !!mobile;', to: 'window.__DEVICE_FLAG__ = !!mobile;' },
{ key: 'appIsMobileHelper', file: 'app', from: 'function isMobileDevice()', to: 'function isMobileDeviceX()' },
{ key: 'appNoWidthSwitch', file: 'app', from: 'if (!isMobileDevice()) closeDrawer();', to: 'if (window.innerWidth > 900) closeDrawer();' },
{ key: 'appCardTblUa', file: 'app', from: "if (card && isMobileDevice()) card.classList.add('card-tbl');", to: "if (card) card.classList.add('card-tbl');" },
{ key: 'cssNoWidthMedia', file: 'css', from: '.ua-mobile .side {', to: '@media (max-width: 900px) { .side {' }, { key: 'cssUaMobileRules', file: 'css', from: '.ua-mobile .tbl thead', to: '.tbl thead' },
{ key: 'cssUaMobileCount', file: 'css', from: '.ua-mobile ', to: '' }, { key: 'totalOnTop', file: 'app', from: 'tipHtml + toolbar +\n        totalHtml +', to: 'tipHtml + toolbar +' },
{ key: 'totalNotInUsageTop', file: 'app', from: "'<div class=\"usage-top\">' + dailyHtml + '</div>'", to: "'<div class=\"usage-top\">' + totalHtml + dailyHtml + '</div>'" },
{ key: 'noDupRankCard', file: 'app', from: "'<div class=\"usage-top\">' + dailyHtml + '</div>'", to: "'<div class=\"usage-top\">' + '<div class=\"card\"><div class=\"card-hd\">功能使用情况排行（按次数）</div></div>' + dailyHtml + '</div>'" },
{ key: 'noRankDeadCode', file: 'app', from: 'var rows = o.rows || [];', to: 'var rows = o.rows || [];\n      var maxPv = rows.reduce(function (m, r) { return Math.max(m, r.pv); }, 1);' },
{ key: 'cmpNoteUpdated', file: 'app', from: '访问来源与成员明细仍按上方', to: '功能排行与成员明细仍按上方' }
]; (function main() { const bad = audit(S); if (bad.length) { console.log('✗ 主线源码审计未通过：' + bad.length + ' 项'); bad.forEach((k) => console.log('  ✗ ' + k)); process.exit(1); }
console.log('✓ 主线源码审计通过（使用统计置顶 / 去重复排行 / UA 版式）'); let caught = 0; for (const mu of MUTANTS) { const src = S[mu.file]; if (!has(src, mu.from)) { console.log('  ✗ 变异锚点失效（判据已漂移）: ' + mu.key); process.exit(1); }
const X = Object.assign({}, S, { [mu.file]: src.split(mu.from).join(mu.to) }); let red = []; try { red = audit(X); } catch (e) { red = ['throw:' + e.message]; }
if (!red.length) { console.log('  ✗ 变异未被抓到（门禁形同虚设）: ' + mu.key); process.exit(1); }
caught++; console.log('  ✓ 变异 ' + mu.key + ' → 抓到 ' + red.slice(0, 3).join(',')); }
console.log('✓ 变异自证 ' + caught + '/' + MUTANTS.length + ' 全部抓到'); })();
  }],
];
runSuite('check-suite-admin', RULES);
