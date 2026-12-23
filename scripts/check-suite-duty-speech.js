#!/usr/bin/env node
'use strict';
const { runSuite } = require('./gates/engine');
const RULES = [
  ["check-bidirectional-swap-conflicts", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const SRC = { sch: read('cloudfunctions/schedule/index.js'), manual: read('miniprogram/pkg-manage/manual/index.js'),
speech: read('miniprogram/pkg-manage/speech/index.js'), board: read('miniprogram/pkg-manage/utils/schedule-board-core.js'), dutyJ: read('miniprogram/pages/duty/index.js'), dutyW: read('miniprogram/pages/duty/index.wxml')
}; let failed = 0;
function check(cond, msg) { console.log((cond ? '  ✓ ' : '  ✗ ') + msg); if (!cond) failed += 1; }
function braceSlice(src, open) { let depth = 0; for (let i = open; i < src.length; i += 1) { if (src[i] === '{') depth += 1; else if (src[i] === '}') { depth -= 1; if (depth === 0) return src.slice(open + 1, i); }
}
return ''; }
function handlerBody(src, name) { const at = src.indexOf('\n  ' + name + ': {'); if (at < 0) return ''; const h = src.indexOf('handler: async (payload, ctx) => {', at); if (h < 0) return '';
return braceSlice(src, src.indexOf('{', h)); }
function methodBody(src, name) { const at = src.indexOf('\n  ' + name + '('); if (at < 0) return ''; return braceSlice(src, src.indexOf('{', at)); }
function swapBranch(src, coreSrc) { if (coreSrc && /board\.openPicker\(/.test(src)) { const at = coreSrc.indexOf("if (mode === 'SWAP') {"); if (at >= 0) return braceSlice(coreSrc, coreSrc.indexOf('{', at)) + '\n' + src; } const start = src.indexOf('_openPicker('); const at = src.indexOf("if (mode === 'SWAP') {", start < 0 ? 0 : start); if (at < 0) return ''; return braceSlice(src, src.indexOf('{', at)); }
function sheetBlock(src, show) { const i = src.indexOf('show="{{' + show + '}}"'); return i < 0 ? '' : src.slice(i, src.indexOf('</bottom-sheet>', i)); }
const DUTY = handlerBody(SRC.sch, 'dutySwap'); const SPEECH = handlerBody(SRC.sch, 'speechSwap'); const MANUAL = swapBranch(SRC.manual, SRC.board); const SPCH_PICK = swapBranch(SRC.speech, SRC.board);
const DUTY_EX = methodBody(SRC.dutyJ, 'onSpActionExchange'); const DUTY_PICK = methodBody(SRC.dutyJ, 'onSpExchangePick'); const DUTY_CLOSE = methodBody(SRC.dutyJ, 'onSpExchangeClose');
const DUTY_SHEET = sheetBlock(SRC.dutyW, 'spExchangeShow');
function probes(S) { return { anchorFound: !!S.DUTY && !!S.SPEECH && !!S.MANUAL && !!S.SPCH_PICK && !!S.DUTY_EX && !!S.DUTY_PICK, dutySame: /a\.session_id === b\.session_id && a\.week === b\.week/.test(S.DUTY),
dutyConflict: /SELECT id FROM duty WHERE class_id = \?[\s\S]*session_id = \? AND week = \? AND member_id = \?/.test(S.DUTY)
&& /if \(conflicts\.length\)/.test(S.DUTY), dutySafe: !/DELETE FROM duty/.test(S.DUTY) && !/round_cursor|bumpCursor/.test(S.DUTY)
&& /duty_log/.test(S.DUTY) && /last_duty_at/.test(S.DUTY), speechSame: /a\.week === b\.week && a\.class_date === b\.class_date && a\.slot === b\.slot/.test(S.SPEECH),
speechTargetRead: (S.SPEECH.match(/SELECT id, status FROM speech WHERE class_id = \?/g) || []).length === 2, speechGuard: /aReuse && aReuse\.status !== 'SWAPPED_OUT'/.test(S.SPEECH)
&& /bReuse && bReuse\.status !== 'SWAPPED_OUT'/.test(S.SPEECH), speechReuse: /UPDATE speech SET status = 'PENDING', source = 'MANUAL', scope = \?/.test(S.SPEECH)
&& /UPDATE speech SET status = 'SWAPPED_OUT' WHERE id = \?/.test(S.SPEECH)
&& /\[a\.scope, aReuse\.id, classId\]/.test(S.SPEECH)
&& /\[b\.scope, bReuse\.id, classId\]/.test(S.SPEECH), speechSafe: !/DELETE FROM speech/.test(S.SPEECH)
&& !/speech_cursor|base_cursors|saveSpeechCursors/.test(S.SPEECH), manualRaw: /(?:this|page)\.data\.daysRaw \|\| \[\]/.test(S.MANUAL) && !/(?:this|page)\.data\.days \|\| \[\]/.test(S.MANUAL),
manualSkip: /selfMemberId/.test(S.MANUAL) && /d\.date === date && s\.sessionId === sessionId/.test(S.MANUAL), manualWhere: /util\.weekdayCn\(d\.weekday\)/.test(S.MANUAL),
speechRaw: /(?:this|page)\.data\.daysRaw \|\| \[\]/.test(S.SPCH_PICK) && !/(?:this|page)\.data\.days \|\| \[\]/.test(S.SPCH_PICK),
speechSkip: /selfMemberId/.test(S.SPCH_PICK) && /d\.date === date && s\.sessionId === sessionId/.test(S.SPCH_PICK), speechWhere: /util\.weekdayCn\(util\.weekdayOfNum\(d\.date\)\)/.test(S.SPCH_PICK),
dutySlot: /slot === 'am' \? '上午' : '下午'/.test(S.DUTY_EX) && !/slot === 'AM'/.test(S.DUTY_EX), dutyFilter: /selfMemberId/.test(S.DUTY_EX) && /d\.date === selfDate && slot === selfSlot/.test(S.DUTY_EX),
dutyBusy: /if \(this\._spExchangeBusy\) return;/.test(S.DUTY_PICK)
&& /this\._spExchangeBusy = false;/.test(S.DUTY_CLOSE)
&& (S.DUTY_PICK.match(/this\._spExchangeBusy = false;/g) || []).length >= 2, dutyTabbar: /tabbar="\{\{true\}\}"/.test(S.DUTY_SHEET)
}; }
class BizError extends Error { constructor(code, msg) { super(msg); this.code = code; this.errMsg = msg; }
}
const guard = { classIdOf: () => 7 }; const NOT_TEST = () => '1 = 1'; const quietConsole = { log: () => {} }; const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
function makeDb(seed, opts) { opts = opts || {}; const state = { duty: (seed.duty || []).map(r => Object.assign({}, r)), speech: (seed.speech || []).map(r => Object.assign({}, r)),
logs: [], deletes: 0, commits: 0, rollbacks: 0
}; const dup = (name) => { const e = new Error('ER_DUP_ENTRY: ' + name); e.code = 'ER_DUP_ENTRY'; throw e; }; const kSpeech = r => [r.class_id, r.week, r.class_date, r.slot, r.member_id].join('|');
const kDuty = r => [r.class_id, r.session_id, r.week, r.member_id].join('|'); const groupOf = (id) => (opts.groups && opts.groups[id]) || 'ALL'; const query = async (sql, p) => { p = p || [];
if (/FROM duty d JOIN session s/.test(sql)) { return [state.duty.filter(r => (r.id === p[0] || r.id === p[1]) && r.class_id === p[2]
&& ['PENDING', 'ONGOING', 'EXPIRED'].indexOf(r.status) >= 0)
.map(r => Object.assign({}, r, { group_scope: groupOf(r.member_id) }))]; }
if (/FROM duty WHERE class_id = \?[\s\S]*session_id = \?/.test(sql)) { return [state.duty.filter(r => r.class_id === p[0]
&& ((r.session_id === p[1] && r.week === p[2] && r.member_id === p[3])
|| (r.session_id === p[4] && r.week === p[5] && r.member_id === p[6])))
.map(r => ({ id: r.id }))]; }
if (/^SELECT group_tag FROM member WHERE id = \?/.test(sql)) return [[{ group_tag: groupOf(p[0]) }]]; if (/^UPDATE duty SET member_id = \?/.test(sql)) {
const row = state.duty.filter(r => r.id === p[1] && r.class_id === p[2])[0]; if (!row) return [{}]; const probe = Object.assign({}, row, { member_id: p[0] });
if (state.duty.some(r => r.id !== row.id && kDuty(r) === kDuty(probe))) dup('uq_duty'); row.member_id = p[0]; return [{}]; }
if (/^UPDATE member SET last_duty_at = \?/.test(sql)) return [{}]; if (/^INSERT INTO duty_log/.test(sql)) { state.logs.push(p); return [{}]; }
if (/FROM speech sp LEFT JOIN member m/.test(sql)) { return [state.speech.filter(r => (r.id === p[0] || r.id === p[1]) && r.class_id === p[2]
&& r.status !== 'SWAPPED_OUT')
.map(r => Object.assign({}, r, { group_tag: groupOf(r.member_id) }))]; }
if (/^SELECT id, status FROM speech WHERE class_id = \?/.test(sql)) { return [state.speech.filter(r => r.class_id === p[0] && r.week === p[1]
&& r.class_date === p[2] && r.slot === p[3] && r.member_id === p[4])
.map(r => ({ id: r.id, status: r.status }))]; }
if (/^SELECT id, group_tag FROM member WHERE id = \?/.test(sql)) { return [p[0] > 0 ? [{ id: p[0], group_tag: groupOf(p[0]) }] : []]; }
if (/^UPDATE speech SET status = 'SWAPPED_OUT' WHERE id = \?/.test(sql)) { state.speech.filter(r => r.id === p[0]).forEach(r => { r.status = 'SWAPPED_OUT'; }); return [{}]; }
if (/^UPDATE speech SET status = 'PENDING', source = 'MANUAL'/.test(sql)) { state.speech.filter(r => r.id === p[1] && r.class_id === p[2]).forEach(r => { r.status = 'PENDING'; r.source = 'MANUAL'; r.scope = p[0]; });
return [{}]; }
if (/^UPDATE speech SET member_id = \?/.test(sql)) { const row = state.speech.filter(r => r.id === p[1] && r.class_id === p[2])[0]; if (!row) return [{}]; const probe = Object.assign({}, row, { member_id: p[0] });
if (state.speech.some(r => r.id !== row.id && kSpeech(r) === kSpeech(probe))) dup('uq_speech'); row.member_id = p[0]; return [{}]; }
if (/DELETE FROM/.test(sql)) { state.deletes += 1; return [{}]; }
return [[]]; }; const conn = { query, beginTransaction: async () => {}, commit: async () => { if (opts.failCommit) throw new Error('mock commit failure'); state.commits += 1; },
rollback: async () => { state.rollbacks += 1; }, release: async () => {}
}; return { state, query, conn }; }
async function run(body, kind, seed, opts) { const db = makeDb(seed, opts); const fn = new AsyncFunction('payload', 'ctx', 'BizError', 'guard', 'NOT_TEST', 'getPool', 'console', body);
const payload = kind === 'duty' ? { dutyIdA: 1, dutyIdB: 2 } : { idA: 1, idB: 2 }; let err = null; try { await fn(payload, { member: { id: 1 } }, BizError, guard, NOT_TEST,
() => ({ getConnection: async () => db.conn }), quietConsole); } catch (e) { err = e; }
return { err, state: db.state }; }
const sp = (id, day, slot, member, status, scope) => ({ id, class_id: 7, week: 12, class_date: day, slot, member_id: member, scope: scope || 'ALL', source: 'AUTO', status: status || 'PENDING'
}); const du = (id, session, week, member, day) => ({ id, class_id: 7, session_id: session, week, member_id: member, class_date: day, status: 'PENDING'
}); const speechSeed = () => ({ speech: [sp(1, '2026-12-07', 'AM', 11), sp(2, '2026-12-08', 'PM', 22)] }); const dutySeed = () => ({ duty: [du(1, 5, 12, 11, '2026-12-07'), du(2, 6, 12, 22, '2026-12-08')] });
async function replay() { const out = {}; const a = await run(SPEECH, 'speech', speechSeed()); out.speechNormal = !a.err && a.state.commits === 1 && a.state.deletes === 0
&& a.state.speech.some(r => r.id === 1 && r.member_id === 22)
&& a.state.speech.some(r => r.id === 2 && r.member_id === 11); const same = speechSeed(); same.speech[1].class_date = '2026-12-07'; same.speech[1].slot = 'AM'; const b = await run(SPEECH, 'speech', same);
out.speechSame = b.err && b.err.code === 41007 && b.state.commits === 0; const dupSeed = speechSeed(); dupSeed.speech.push(sp(3, '2026-12-07', 'AM', 22)); const c = await run(SPEECH, 'speech', dupSeed);
out.speechValidDup = c.err && c.err.code === 41007 && c.state.commits === 0
&& c.state.speech.filter(r => r.id === 3)[0].status === 'PENDING'; const hist = speechSeed(); hist.speech.push(sp(3, '2026-12-07', 'AM', 22, 'SWAPPED_OUT')); const d = await run(SPEECH, 'speech', hist);
out.speechOneSide = !d.err && d.state.commits === 1 && d.state.deletes === 0
&& d.state.speech.some(r => r.id === 1 && r.status === 'SWAPPED_OUT')
&& d.state.speech.some(r => r.id === 3 && r.member_id === 22 && r.status === 'PENDING' && r.source === 'MANUAL' && r.scope === 'ALL')
&& d.state.speech.some(r => r.id === 2 && r.member_id === 11); const both = speechSeed(); both.speech.push(sp(3, '2026-12-07', 'AM', 22, 'SWAPPED_OUT')); both.speech.push(sp(4, '2026-12-08', 'PM', 11, 'SWAPPED_OUT'));
const e = await run(SPEECH, 'speech', both); out.speechBothSides = !e.err && e.state.commits === 1 && e.state.deletes === 0
&& e.state.speech.filter(r => r.status === 'PENDING').length === 2
&& e.state.speech.some(r => r.id === 3 && r.member_id === 22)
&& e.state.speech.some(r => r.id === 4 && r.member_id === 11); const f = await run(SPEECH, 'speech', speechSeed(), { failCommit: true }); out.speechRollback = !!f.err && f.state.rollbacks === 1;
const g = await run(DUTY, 'duty', dutySeed()); out.dutyNormal = !g.err && g.state.commits === 1 && g.state.logs.length === 2
&& g.state.duty.some(r => r.id === 1 && r.member_id === 22)
&& g.state.duty.some(r => r.id === 2 && r.member_id === 11); const ds = dutySeed(); ds.duty[1].session_id = 5; const h = await run(DUTY, 'duty', ds); out.dutySame = h.err && h.err.code === 41001 && h.state.commits === 0;
const dc = dutySeed(); dc.duty.push(du(3, 5, 12, 22, '2026-12-07')); const i = await run(DUTY, 'duty', dc); out.dutyConflict = i.err && i.err.code === 41001 && i.state.commits === 0
&& i.state.duty.filter(r => r.id === 3)[0].member_id === 22; const j = await run(DUTY, 'duty', dutySeed(), { failCommit: true }); out.dutyRollback = !!j.err && j.state.rollbacks === 1; return out; }
function toOldStyle(body) { return body
.replace("if (aReuse && aReuse.status !== 'SWAPPED_OUT') {", 'if (false) {')
.replace("if (bReuse && bReuse.status !== 'SWAPPED_OUT') {", 'if (false) {')
.replace(/if \(aReuse\) \{[\s\S]*?\n        \}/, '')
.replace(/if \(bReuse\) \{[\s\S]*?\n        \}/, '')
.replace(/if \(!aReuse && !bReuse\) \{[\s\S]*?\n        \} else if \(!aReuse\) \{[\s\S]*?\n        \} else if \(!bReuse\) \{[\s\S]*?\n        \}/,
"const tmpMember = -idA;\n        await conn.query('UPDATE speech SET member_id = ? WHERE id = ? AND class_id = ?', [tmpMember, idA, classId]);\n        await conn.query('UPDATE speech SET member_id = ? WHERE id = ? AND class_id = ?', [a.member_id, idB, classId]);\n        await conn.query('UPDATE speech SET member_id = ? WHERE id = ? AND class_id = ?', [b.member_id, idA, classId]);");
}
async function replayMutations() { const out = {}; const noGuard = toOldStyle(SPEECH); const dupSeed = speechSeed(); dupSeed.speech.push(sp(3, '2026-12-07', 'AM', 22)); const a = await run(noGuard, 'speech', dupSeed);
out.speechGuard = a.err && a.err.code === 'ER_DUP_ENTRY' && a.state.commits === 0; const noReuse = toOldStyle(SPEECH); const hist = speechSeed(); hist.speech.push(sp(3, '2026-12-07', 'AM', 22, 'SWAPPED_OUT'));
const b = await run(noReuse, 'speech', hist); out.speechReuse = b.err && b.err.code === 'ER_DUP_ENTRY' && b.state.commits === 0; const noDutyGuard = DUTY.replace('if (conflicts.length) throw', 'if (false) throw');
const dc = dutySeed(); dc.duty.push(du(3, 5, 12, 22, '2026-12-07')); const c = await run(noDutyGuard, 'duty', dc); out.dutyGuard = c.err && c.err.code === 'ER_DUP_ENTRY' && c.state.commits === 0; return out; }
await (async () => { const S = probes({ DUTY, SPEECH, MANUAL, SPCH_PICK, DUTY_EX, DUTY_PICK, DUTY_CLOSE, DUTY_SHEET }); const R = await replay(); const M = await replayMutations(); console.log('── ① 静态契约');
check(S.anchorFound, '两个后端 handler 与四处前端方法体都能定位'); check(S.dutySame, 'dutySwap 拦截同课次同周互换'); check(S.dutyConflict, 'dutySwap 预检目标课次同周对方行（含历史占位行）'); check(S.dutySafe, 'dutySwap 不删数据/不动游标，保留 SWAP 日志与 last_duty_at');
check(S.speechSame, 'speechSwap 拦截同场次互换'); check(S.speechTargetRead && S.speechGuard, 'speechSwap 双侧预检目标行（含历史）且有效行友好拒绝'); check(S.speechReuse, 'speechSwap 历史占位行就地复活为 MANUAL/PENDING 并同步当场次 scope');
check(S.speechSafe, 'speechSwap 不删任何行、不动游标/发布态'); check(S.manualRaw && S.manualWhere, 'manual SWAP 候选取全量 daysRaw 且 weekday 现算'); check(S.manualSkip, 'manual SWAP 先跳过当前课次与本人');
check(S.speechRaw && S.speechWhere, 'speech SWAP 与 manual 严格同构（全量 daysRaw + weekday 现算）'); check(S.speechSkip, 'speech SWAP 先跳过当前场次与本人'); check(S.dutySlot, 'duty 对调文案按小写 am/pm 判断上午下午');
check(S.dutyFilter, 'duty 对调候选过滤同场次他人与本人跨场次'); check(S.dutyBusy, 'duty 对调连点防重入且 close/then/catch 三处复位'); check(S.dutyTabbar, 'duty 对调弹层已给悬浮 TabBar 让位'); console.log('\n── ② 本地行为回放（真实 handler 体 + 强制唯一键的 mock DB）');
check(R.speechNormal, '不同场次正常对调：两条 member_id 互换、无 500'); check(R.speechSame, '同场次对调：41007 友好提示，不提交'); check(R.speechValidDup, '目标场已有对方有效行：41007 友好提示，不覆盖他人'); check(R.speechOneSide, '单侧历史占位行：原行换出+历史行复活，不删行/不新增');
check(R.speechBothSides, '两侧历史占位行：两侧都复活，无撞键'); check(R.speechRollback, 'commit 异常：事务回滚一次，不留半途数据'); check(R.dutyNormal, '值日正常对调：member_id 互换 + 两条 SWAP 日志'); check(R.dutySame, '同课次同周对调：41001 友好提示，不提交');
check(R.dutyConflict, '目标课次同周已有对方行：41001 友好提示，不覆盖'); check(R.dutyRollback, '值日 commit 异常：事务回滚一次'); console.log('\n── ③ 变异自证（改坏判据 → 必须翻红）'); const MUT = [ { name: 'dutySwap 删掉同课次同周拦截', probe: 'dutySame', src: 'DUTY',
apply: (s) => s.replace('if (a.session_id === b.session_id && a.week === b.week) {', 'if (false) {') }, { name: 'dutySwap 删掉目标课次预检', probe: 'dutyConflict', src: 'DUTY',
apply: (s) => s.replace('if (conflicts.length) throw', 'if (false) throw') }, { name: 'speechSwap 删掉同场次拦截', probe: 'speechSame', src: 'SPEECH',
apply: (s) => s.replace('if (a.week === b.week && a.class_date === b.class_date && a.slot === b.slot) {', 'if (false) {') }, { name: 'speechSwap 删掉目标有效行预检', probe: 'speechGuard', src: 'SPEECH',
apply: (s) => s.replace("if (aReuse && aReuse.status !== 'SWAPPED_OUT') {", 'if (false) {')
.replace("if (bReuse && bReuse.status !== 'SWAPPED_OUT') {", 'if (false) {') }, { name: 'speechSwap 历史行不复活', probe: 'speechReuse', src: 'SPEECH', apply: (s) => s.split("source = 'MANUAL'").join("source = 'AUTO'") },
{ name: 'manual 候选退回展示态 days', probe: 'manualRaw', src: 'MANUAL', apply: (s) => s.replace(/(this|page)\.data\.daysRaw \|\| \[\]/, '$1.data.days || []') }, { name: 'speech 候选退回展示态 days', probe: 'speechRaw', src: 'SPCH_PICK',
apply: (s) => s.replace(/(this|page)\.data\.daysRaw \|\| \[\]/, '$1.data.days || []') }, { name: 'duty 文案退回大写 AM', probe: 'dutySlot', src: 'DUTY_EX',
apply: (s) => s.replace("slot === 'am' ? '上午' : '下午'", "slot === 'AM' ? '上午' : '下午'") }, { name: 'duty 去掉连点守卫', probe: 'dutyBusy', src: 'DUTY_PICK', apply: (s) => s.replace('if (this._spExchangeBusy) return;', '') },
{ name: 'duty 弹层退回不让位 TabBar', probe: 'dutyTabbar', src: 'DUTY_SHEET', apply: (s) => s.replace('tabbar="{{true}}"', 'tabbar="{{false}}"') }
]; const BASE = { DUTY, SPEECH, MANUAL, SPCH_PICK, DUTY_EX, DUTY_PICK, DUTY_CLOSE, DUTY_SHEET }; MUT.forEach((mu) => { const next = Object.assign({}, BASE); next[mu.src] = mu.apply(BASE[mu.src]);
if (next[mu.src] === BASE[mu.src]) { check(false, '变异「' + mu.name + '」锚点没命中'); return; }
const p = probes(next); check(p[mu.probe] === false, '变异被抓：' + mu.name); }); console.log('\n── ④ 变异自证（行为回放：旧写法必 reproduce 500）'); check(M.speechGuard, '去掉 speechSwap 预检 → 模拟线上撞唯一键 500');
check(M.speechReuse, '历史行不复活 → 模拟线上撞唯一键 500'); check(M.dutyGuard, '去掉 dutySwap 预检 → 模拟线上撞唯一键 500'); console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 双向对调冲突门禁全部通过')); process.exit(failed ? 1 : 0); })();
  }],
  ["check-duty-columns", async (fs, path, ROOT, console, process, E) => {
let failed = 0;
function ok(msg) { console.log('PASS  ' + msg); }
function bad(msg) { failed += 1; console.log('FAIL  ' + msg); }
const DUTY_COLUMNS = new Set([ 'id', 'class_id', 'session_id', 'week', 'class_date', 'member_id', 'status', 'source', 'done_at', 'created_at'
]); const NOT_ALIAS = /^(?:AS|WHERE|JOIN|INNER|LEFT|RIGHT|ON|ORDER|GROUP|LIMIT|SET|USING|AND|OR|STRAIGHT_JOIN)$/i;
function extractStrings(src) { const out = []; const n = src.length; let i = 0; while (i < n) { const c = src[i]; const c2 = src[i + 1]; if (c === '/' && c2 === '/') { while (i < n && src[i] !== '\n') i++;
} else if (c === '/' && c2 === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++; i += 2;
    } else if (c === '"' || c === "'" || c === '`') {
      const quote = c;
      let j = i + 1;
      let buf = '';
      while (j < n) {
        const ch = src[j];
        if (ch === '\\') { buf += src[j + 1] || ''; j += 2; continue; }
        if (ch === quote) break;
        buf += ch;
        j++;
      }
      out.push({ text: buf, index: i });
      i = j + 1;
    } else {
      i++;
    }
  }
  return out;
}
function lineOf(src, idx) {
  let line = 1;
  for (let i = 0; i < idx && i < src.length; i++) if (src[i] === '\n') line++;
  return line;
}
function scanSql(sql, label, locator) {
  const violations = [];
  const seen = new Set();
  let checked = 0;
  if (!/\bduty\b/i.test(sql)) return { violations, checked };
  const aliases = new Set();
  const reAlias = /\b(?:FROM|JOIN)\s+duty\s+(?:AS\s+)?([A-Za-z_]\w*)/gi;
  let m;
  while ((m = reAlias.exec(sql))) {
    if (!NOT_ALIAS.test(m[1])) aliases.add(m[1]);
  }
  for (const a of aliases) {
    const reCol = new RegExp('\\b' + a + '\\.([A-Za-z_]\\w*)', 'g');
    let cm;
    while ((cm = reCol.exec(sql))) {
      const col = cm[1];
      if (col === '*') continue;
      checked += 1;
      if (DUTY_COLUMNS.has(col)) continue;
      const line = locator ? locator(cm.index) : null;
      const key = label + ':' + line + ':' + a + '.' + col;
      if (seen.has(key)) continue;
      seen.add(key);
      violations.push({ label, line, alias: a, col, snip: sql.replace(/\s+/g, ' ').trim().slice(0, 110) });
    }
  }
  return { violations, checked };
}
function scanSource(src, label) {
  let violations = [];
  let checked = 0;
  for (const s of extractStrings(src)) {
    const r = scanSql(s.text, label, (off) => lineOf(src, s.index + 1 + off));
    violations = violations.concat(r.violations);
    checked += r.checked;
  }
  return { violations, checked };
}
function collectJs(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (e.name === 'node_modules') continue;
      collectJs(path.join(dir, e.name), out);
    } else if (e.isFile() && e.name.endsWith('.js')) {
      out.push(path.join(dir, e.name));
    }
  }
  return out;
}
console.log('── ① 扫描 cloudfunctions 全部源码：duty 别名不得引用不存在的列');
const files = collectJs(path.join(ROOT, 'cloudfunctions'), []).sort();
console.log('     文件数：' + files.length);
const allViolations = [];
let totalChecked = 0;
for (const f of files) {
  const rel = path.relative(ROOT, f).split(path.sep).join('/');
  const src = fs.readFileSync(f, 'utf8');
  const r = scanSource(src, rel);
  totalChecked += r.checked;
  for (const v of r.violations) allViolations.push(v);
}
if (!allViolations.length) {
  ok('全部 ' + files.length + ' 个云函数文件：duty 别名的列引用均为真实列');
} else {
  for (const v of allViolations) {
    bad(v.label + ':' + v.line + '  `' + v.alias + '.' + v.col + '` 不是 duty 的列（duty 列：' +
      [...DUTY_COLUMNS].join('/') + '）\n        ' + v.snip);
  }
}
if (totalChecked > 0) ok('实际校验 ' + totalChecked + ' 处 `<别名>.<列>` 引用（判据确实在分析，非空转）');
else bad('一处 duty 列引用都没校验到 —— 判据疑似失效');
console.log('\n── ② 剥注释自证：注释中的 d.kind 字样不算违规');
const dutySrc = fs.readFileSync(path.join(ROOT, 'cloudfunctions/duty/index.js'), 'utf8');
const commentMentions = (dutySrc.match(/d\.kind/g) || []).length;
if (commentMentions > 0) {
  const r2 = scanSource(dutySrc, 'in-memory');
  if (!r2.violations.length) ok('duty/index.js 注释含 ' + commentMentions + ' 处 `d.kind` 字样，扫描仍 0 违规（剥注释生效）');
  else bad('注释里的 `d.kind` 被当成了违规（剥注释失效）：' + JSON.stringify(r2.violations[0]));
} else {
  bad('duty/index.js 里找不到 `d.kind` 注释锚点——事故说明注释被删了？本项自证失效，请复查');
}
console.log('\n── ③ 反向自证：把生产源码的 `s.kind AS sessionKind` 变异成 `d.kind AS sessionKind`');
const NEEDLE = 's.kind AS sessionKind';
const codeText = extractStrings(dutySrc).map((s) => s.text).join('\n');
const hits = codeText.split(NEEDLE).length - 1;
if (hits === 0) {
  bad('源码里找不到变异锚点 `' + NEEDLE + '`（判据已失效，必须复查门禁本身）');
} else {
  const mutated = dutySrc.split(NEEDLE).join('d.kind AS sessionKind');
  const r3 = scanSource(mutated, 'mutated');
  const kinds = r3.violations.filter((v) => v.col === 'kind');
  if (kinds.length >= hits) {
    ok('变异 ' + hits + ' 处（仅代码处） → 抓出 ' + kinds.length + ' 处 `d.kind` 违规（如 行' + kinds[0].line + '）');
  } else {
    bad('变异 ' + hits + ' 处，却只抓出 ' + kinds.length + ' 处 —— 判据漏检');
  }
}
console.log('\n── ④ 反向自证：`d.*` 与合法列不误报');
const goodSql = 'SELECT d.*, d.id, d.class_date, s.kind FROM duty d JOIN session s ON s.id = d.session_id';
const r4 = scanSql(goodSql, 'good-sample', null);
if (!r4.violations.length && r4.checked > 0) ok('`d.*` / `d.id` / `d.class_date` 放行（实校 ' + r4.checked + ' 处，0 违规）');
else bad('好样本结果异常：violations=' + JSON.stringify(r4.violations) + ' checked=' + r4.checked);
const badSql = 'SELECT d.doneAt FROM duty d';
const r5 = scanSql(badSql, 'bad-sample', null);
if (r5.violations.length === 1 && r5.violations[0].col === 'doneAt') ok('坏样本 `d.doneAt`（驼峰误写）被抓出');
else bad('坏样本未被抓出或抓错：' + JSON.stringify(r5));
console.log('');
if (failed) {
  console.log('✗ check-duty-columns 失败 ' + failed + ' 项');
  process.exit(1);
}
console.log('✓ check-duty-columns 全部通过');
  }],
  ["check-duty-detail-swap", async (fs, path, ROOT, console, process, E) => {
const F = { sheetJs: 'miniprogram/components/duty-sheet/index.js', sheetWxml: 'miniprogram/components/duty-sheet/index.wxml', dutyJs: 'miniprogram/pages/duty/index.js', dutyWxml: 'miniprogram/pages/duty/index.wxml',
api: 'miniprogram/utils/api.js'
}; const SRC = {}; Object.keys(F).forEach(k => { SRC[k] = fs.readFileSync(path.join(ROOT, F[k]), 'utf8'); });
function stripJs(s) { return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''); }
function stripWxml(s) { return s.replace(/<!--[\s\S]*?-->/g, ''); }
function method(src, sig) { const a = src.indexOf(sig); if (a < 0) return ''; const b = src.indexOf('\n  },', a); return b < 0 ? src.slice(a) : src.slice(a, b); }
function between(s, a, b) { const i = s.indexOf(a), j = s.indexOf(b); return (i >= 0 && j > i) ? s.slice(i, j) : ''; }
function lastSlice(s, marker, len) { const i = s.lastIndexOf(marker); return i < 0 ? '' : s.slice(i, i + len); }
function judge(S) { const js = stripJs(S.sheetJs); const wx = stripWxml(S.sheetWxml); const dj = stripJs(S.dutyJs); const dw = stripWxml(S.dutyWxml); const ap = stripJs(S.api);
const dualBlock = method(js, '\n    _dualCandidates() {'); const submitBody = method(js, '\n    onSubmitAdjust() {'); const adjustBody = method(js, '\n    onAdjust(e) {');
const dualOpen = between(adjustBody, "if (type === 'DUAL')", "if (type === 'SWAP'"); const dualDone = lastSlice(submitBody, "if (type === 'DUAL')", 260); const paintBody = method(dj, '\n  _paint(r) {');
const superFooter = between(wx, 'wx:if="{{isSuper}}"', 'wx:elif="{{mineActs}}"'); return { entry: /data-type="DUAL"[^>]*>\s*双向对调\s*<\/view>/.test(wx),
entryGated: /wx:if="\{\{swapCandidates\.length\}\}"[^>]*data-type="DUAL"/.test(wx), entrySuper: /data-type="DUAL"/.test(superFooter),
candList: /wx:if="\{\{adjusting === 'DUAL'\}\}"/.test(wx) && /\{\{item\.where\}\}/.test(wx), noReason: (wx.match(/wx:if="\{\{adjusting !== 'DUAL'\}\}"/g) || []).length >= 2,
labels: /\{\{adjustTitle\}\}/.test(wx) && /\{\{submitLabel\}\}/.test(wx)
&& /DUAL:\s*'确认对调'/.test(js) && /DUAL:\s*'跟哪位同学对调/.test(js), noDeepTernary: !/adjusting === 'DUAL' \?/.test(wx), passed: /swap-candidates="\{\{swapCandidates\}\}"/.test(dw),
paintPush: /swapCandidates\.push\(/.test(paintBody), paintFields: /dutyId:\s*x\.id/.test(paintBody) && /sessionScope:\s*x\.groupScope/.test(paintBody)
&& /groupTag:\s*x\.groupTag/.test(paintBody) && /where:/.test(paintBody), paintSwappable: /\['PENDING',\s*'ONGOING',\s*'EXPIRED'\]/.test(paintBody)
&& /SWAPPABLE\.indexOf\(x\.status\)\s*<\s*0/.test(paintBody), paintSessionId: /sessionId:\s*x\.sessionId/.test(paintBody), paintNoEarlyDedupe: !/seenMember/.test(paintBody),
paintSet: /setData\(\{[\s\S]*?\bpastDays,\s*swapCandidates\s*\}/.test(paintBody), prop: /swapCandidates:\s*\{\s*type:\s*Array,\s*value:\s*\[\]\s*\}/.test(js)
&& !/swapCandidates:[\s\S]{0,80}=>\[\]/.test(js), filterSelf: /x\.dutyId === d\.id/.test(dualBlock) && /x\.id === d\.memberId/.test(dualBlock),
filterSameSession: /x\.sessionId && d\.sessionId && x\.sessionId === d\.sessionId/.test(dualBlock), filterGroup: /x\.groupTag && d\.groupScope/.test(dualBlock) && /d\.groupTag && x\.sessionScope/.test(dualBlock),
filterDedupe: /seen\[x\.id\]/.test(dualBlock), openLocal: /_dualCandidates\(\)/.test(dualOpen) && !/api\./.test(dualOpen),
swapCall: /type === 'DUAL'[\s\S]{0,400}api\.scheduleSwap\(\{\s*dutyIdA:\s*d\.id,\s*dutyIdB:\s*other\.dutyId\s*\}\)/.test(submitBody)
&& !/type === 'DUAL'[\s\S]{0,400}api\.applySwap/.test(submitBody), apiMap: /scheduleSwap:\s*C\('schedule',\s*'dutySwap'\)/.test(ap),
closeAfter: /triggerEvent\('changed'\);[\s\S]{0,120}triggerEvent\('close'\)/.test(dualDone), noNative: !/wx\.showActionSheet|wx\.showModal/.test(js)
}; }
const R = judge(SRC); let failed = 0;
function check(cond, msg) { console.log((cond ? '  ✓ ' : '  ✗ ') + msg); if (!cond) failed++; }
console.log('── ① 值日详情底部有「双向对调」入口（仅超管、且本周有已排他人）'); check(R.entry, 'duty-sheet 底部有 data-type="DUAL" 的「双向对调」按钮'); check(R.entryGated, '按钮按 swapCandidates.length 门控（首页复用本弹层不显示）');
check(R.entrySuper, '按钮在超管操作区（不是本人请假/申请换班区）'); console.log('\n── ② 选人弹层与文案（WXML 不做 4 层三元）'); check(R.candList, 'DUAL 模式独立候选列表，副信息显示 {{item.where}} 场次'); check(R.noReason, '对调不走换班申请：原因区被 wx:if 排除');
check(R.labels, '标题 / 提交按钮文案在 JS 里算好（确认对调）'); check(R.noDeepTernary, 'WXML 无 4 层嵌套三元（wcc 会编译失败）'); check(R.noNative, '未引入无法跟随深色的原生弹窗'); console.log('\n── ③ 值日页下发整周候选');
check(R.passed, 'duty 页把 swapCandidates 传给 duty-sheet'); check(R.paintPush && R.paintSet, '_paint 构造 swapCandidates 并随整周名单一起 setData'); check(R.paintFields, '候选带 dutyId / groupTag / sessionScope / where');
check(R.paintSwappable && R.paintSessionId && R.paintNoEarlyDedupe, '候选取可对调态 PENDING/ONGOING/EXPIRED + 传 sessionId + 不在页面层过早按人截断'); console.log('\n── ④ 组件过滤 + 真调对调接口');
check(R.prop, 'properties.swapCandidates 默认值是 []（不是 () => [] 工厂函数）'); check(R.filterSelf && R.filterSameSession && R.filterGroup && R.filterDedupe, '过滤本人/当前值日/同场次他人/分组不符，并在组件侧按人去重');
check(R.openLocal, '点入口用本地整周名单，不再发请求'); check(R.swapCall && R.apiMap, 'DUAL 走 api.scheduleSwap → schedule.dutySwap（不是申请换班）'); check(R.closeAfter, '对调成功后 changed 重拉 + close 关掉失效详情'); console.log('\n── ⑤ 变异自证');
const MUT = [ { name: '删掉底部「双向对调」按钮', file: 'sheetWxml', probe: 'entry', apply: s => s.replace(/<view[^>]*data-type="DUAL"[^>]*>双向对调<\/view>/, '') }, { name: '去掉候选门控（首页也显示空按钮）', file: 'sheetWxml', probe: 'entryGated',
apply: s => s.replace('wx:if="{{swapCandidates.length}}" ', '') }, { name: '候选列表退回换人模式（不显示场次）', file: 'sheetWxml', probe: 'candList', apply: s => s.replace('{{item.where}}', '{{item.dutyCount}}') },
{ name: '对调也弹「原因（选填）」', file: 'sheetWxml', probe: 'noReason', apply: s => s.replace(/wx:if="\{\{adjusting !== 'DUAL'\}\}" /g, '') }, { name: '提交文案退回旧三元（4 层）', file: 'sheetWxml', probe: 'noDeepTernary',
apply: s => s.replace('{{submitLabel}}', "{{submitting ? '处理中' : (adjusting === 'DUAL' ? '确认对调' : '提交申请')}}") }, { name: '页面不再下发候选', file: 'dutyWxml', probe: 'passed',
apply: s => s.replace('    swap-candidates="{{swapCandidates}}"\n', '') }, { name: '_paint 构造候选时丢掉 dutyId', file: 'dutyJs', probe: 'paintFields', apply: s => s.replace('dutyId: x.id,', 'dutyId: 0,') },
{ name: '_paint 去掉可对调态过滤（不可换的也下发）', file: 'dutyJs', probe: 'paintSwappable', apply: s => s.replace('      if (!x.memberId || SWAPPABLE.indexOf(x.status) < 0) return;\n', '      if (!x.memberId) return;\n') },
{ name: '_paint 不再传 sessionId（同场次过滤失效）', file: 'dutyJs', probe: 'paintSessionId', apply: s => s.replace('        dutyId: x.id,\n        sessionId: x.sessionId,\n', '        dutyId: x.id,\n') },
{ name: '_paint 退回页面层过早按人截断', file: 'dutyJs', probe: 'paintNoEarlyDedupe', apply: s => s.replace("    const SWAPPABLE = ['PENDING', 'ONGOING', 'EXPIRED'];\n",
"    const seenMember = {};\n    const SWAPPABLE = ['PENDING', 'ONGOING', 'EXPIRED'];\n")
.replace('      if (!x.memberId || SWAPPABLE.indexOf(x.status) < 0) return;\n',
'      if (!x.memberId || SWAPPABLE.indexOf(x.status) < 0) return;\n      if (seenMember[x.memberId]) return;\n      seenMember[x.memberId] = true;\n') },
{ name: '_paint 不再 setData 候选', file: 'dutyJs', probe: 'paintSet', apply: s => s.replace('      pastDays,\n      swapCandidates\n', '      pastDays\n') }, { name: '组件默认值改成 () => [] 工厂函数', file: 'sheetJs', probe: 'prop',
apply: s => s.replace('swapCandidates: { type: Array, value: [] }', 'swapCandidates: { type: Array, value: () => [] }') }, { name: '候选过滤去掉「排除当前这条值日」', file: 'sheetJs', probe: 'filterSelf',
apply: s => s.replace('x.dutyId === d.id || ', '') }, { name: '候选过滤丢掉同场次排除', file: 'sheetJs', probe: 'filterSameSession',
apply: s => s.replace('        if (x.sessionId && d.sessionId && x.sessionId === d.sessionId) return false;\n', '') }, { name: '候选过滤丢掉按人去重', file: 'sheetJs', probe: 'filterDedupe',
apply: s => s.replace('        if (seen[x.id]) return false;\n        seen[x.id] = true;\n', '') }, { name: '候选过滤丢掉分组双向校验', file: 'sheetJs', probe: 'filterGroup',
apply: s => s.replace("if (d.groupTag && x.sessionScope && d.groupTag !== x.sessionScope) return false;", '') }, { name: '对调错调成申请换班接口', file: 'sheetJs', probe: 'swapCall',
apply: s => s.replace('api.scheduleSwap({ dutyIdA: d.id, dutyIdB: other.dutyId })', 'api.applySwap({ dutyId: d.id, toMemberId: other.id, reason: "OTHER" })') },
{ name: '成功后不关详情（详情已换成别人）', file: 'sheetJs', probe: 'closeAfter', apply: s => s.replace("          this.triggerEvent('close');\n          return;", '          return;') }
]; MUT.forEach(mu => { const next = mu.apply(SRC[mu.file]); if (next === SRC[mu.file]) { console.log('  ✗ 变异「' + mu.name + '」锚点没命中'); failed++; return; }
const over = Object.assign({}, SRC); over[mu.file] = next; check(judge(over)[mu.probe] === false, '变异被抓：' + mu.name); }); console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 值日详情双向对调门禁全部通过'));
process.exit(failed ? 1 : 0);
  }],
  ["check-duty-marker-symmetry", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const blank = (s) => s
.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
.replace(/\/\/[^\n]*/g, (m) => m.replace(/[^\n]/g, ' ')); let failed = 0;
function ok(msg) { console.log('PASS  ' + msg); }
function bad(msg) { failed += 1; console.log('FAIL  ' + msg); }
function chk(cond, msg) { if (cond) ok(msg); else bad(msg); }
function braceSpan(src, from) { const s = src.indexOf('{', from); if (s < 0) return null; let depth = 0; for (let i = s; i < src.length; i += 1) { if (src[i] === '{') depth += 1; else if (src[i] === '}') { depth -= 1;
if (!depth) return { start: s, end: i, body: src.slice(s + 1, i) }; }
}
return null; }
function bodyOf(src, nameRe) { const m = nameRe.exec(src); if (!m) return null; const sp = braceSpan(src, m.index + m[0].length - 1); return sp ? sp.body : null; }
function blocksOf(src) { const out = []; const push = (re) => { re.lastIndex = 0; let m; while ((m = re.exec(src))) { const sp = braceSpan(src, m.index + m[0].length - 1); if (sp) out.push(sp); }
}; push(/^(?:async\s+)?function\s+[A-Za-z_$][\w$]*\s*\([^)]*\)\s*\{/gm); push(/^  [A-Za-z_$][\w$]*\s*:\s*\{/gm); return out; }
function enclosingBody(blocks, idx) { let best = null; for (const b of blocks) { if (b.start <= idx && idx <= b.end && (!best || (b.end - b.start) < (best.end - best.start))) best = b; }
return best ? best.body : null; }
function lineOf(src, idx) { return src.slice(0, idx).split('\n').length; }
const SCAN_FILES = [ 'cloudfunctions/schedule/index.js', 'cloudfunctions/course/index.js', 'cloudfunctions/cron-weekly/index.js', 'cloudfunctions/member/index.js', 'cloudfunctions/common/timetable-import.js'
]; const COMPENSATION = [ /rollbackDutyMarkers\s*\(/, /duty_count\s*-\s*\?/, /duty_count\s*=\s*duty_count\s*-\s*1/, /-\s*\(\s*ownAuto\.get\(/
]; const EXEMPT = [ { file: 'cloudfunctions/member/index.js', sql: /DELETE FROM duty WHERE member_id = \? AND class_id = \? AND status = 'PENDING' AND class_date >= \?/,
why: 'removeMember：只删即将被移出班级的成员**本人**的未来值日，紧接着 member 行本身也被删 —— 游标已无意义'
}
]; const F_SCHEDULE = 'cloudfunctions/schedule/index.js'; const F_COURSE = 'cloudfunctions/course/index.js'; const F_MEMBER = 'cloudfunctions/member/index.js';
const F_TT_IMPORT = 'cloudfunctions/common/timetable-import.js';
function audit(raw) { const p = []; const s = {}; SCAN_FILES.forEach(f => { s[f] = blank(raw[f] || ''); }); const siteRe = /DELETE\s+FROM\s+duty\b(?!_log)/g; SCAN_FILES.forEach((f) => { const src = s[f];
const blocks = blocksOf(src); siteRe.lastIndex = 0; let m; while ((m = siteRe.exec(src))) { const head = src.slice(m.index, m.index + 220); if (EXEMPT.some(e => e.file === f && e.sql.test(head))) continue;
const body = enclosingBody(blocks, m.index); if (!body) { p.push(f + ' 第 ' + lineOf(src, m.index) + ' 行：删值日站点不在任何函数体内（无法审计）'); } else if (!COMPENSATION.some(r => r.test(body))) {
p.push(f + ' 第 ' + lineOf(src, m.index) + ' 行：删值日却看不到轮转标记回滚'
+ '（duty_count 只增不减 → 该成员在轮转队列里被往后推，最终整周排不上）'); }
}
}); { const rm = bodyOf(s[F_SCHEDULE], /remove\s*:\s*\{/); if (!rm) { p.push('schedule：找不到 remove 路由'); } else { if (/source\s*===\s*'AUTO'/.test(rm)) { p.push('schedule.remove：又拿 source === \'AUTO\' 当回滚条件了 —— '
+ '手动加人（addManual）与换人（reassign）产生的行同样是 +1 过的，取消时不回滚 → 游标永久 +1'); }
if (!/status\s*!==\s*'SWAPPED_OUT'/.test(rm)) { p.push('schedule.remove：回滚条件不是 status !== \'SWAPPED_OUT\'（SWAPPED_OUT 历史行不该重复扣）'); }
if (!/duty_count\s*=\s*duty_count\s*-\s*1/.test(rm)) { p.push('schedule.remove：没有把该成员的 duty_count 减回去'); }
}
}
{ const add = bodyOf(s[F_SCHEDULE], /addManual\s*:\s*\{/); if (!add || !/duty_count\s*=\s*duty_count\s*\+\s*1/.test(add)) { p.push('schedule.addManual：不再无条件 duty_count + 1；'
+ '若写入侧不算「本轮已排」，则 remove 的无条件回滚会反向漂移（两处必须成对）'); }
}
{ const course = s[F_COURSE]; if (!/async\s+function\s+rollbackDutyMarkers\s*\(/.test(course)) { p.push('course：缺 rollbackDutyMarkers() —— 临时调课删值日会再开一条游标泄漏通道'); } else {
const CALL_RE = /await\s+rollbackDutyMarkers\s*\(\s*conn\s*,/g; const callsInCourse = (course.match(CALL_RE) || []).length; const callsInImport = ((s[F_TT_IMPORT] || '').match(CALL_RE) || []).length;
const calls = callsInCourse + callsInImport; if (calls !== 8) { p.push('course：rollbackDutyMarkers 的 await 调用是 ' + calls + ' 处'
+ '（course/index.js ' + callsInCourse + ' + common/timetable-import.js ' + callsInImport
+ '；应为 8：'
+ 'OFF 整节取消 / MOVE 撞上同日重复 / importTimetable 提交覆盖重导（在 common 里）/ '
+ 'publishToClass 班委发布覆盖重导 / moveSessionSlots 批量挪位撞同日重复 / '
+ 'appendSessionSlots 搬迁撞唯一键 / sessionAppendRemove 搬回撞唯一键 / '
+ 'sessionAppendRemove 找不到原课次只能删，八处删除分支都要先回滚）'); }
if (callsInImport !== 1) { p.push('common/timetable-import.js：writeTimetable 的删行前回滚应恰好 1 处（实为 '
+ callsInImport + ' 处）—— importTimetable 覆盖重导删课次不回滚值日标记 = 轮转游标单向漂移'); }
const helper = bodyOf(course, /async\s+function\s+rollbackDutyMarkers\s*\([^)]*\)\s*\{/); if (!helper || !/status\s*<>\s*'SWAPPED_OUT'/.test(helper)) {
p.push('course.rollbackDutyMarkers：没有排除 status = \'SWAPPED_OUT\' 的历史行（会把已回滚过的又扣一遍）'); }
}
}
return p; }
console.log('── 值日轮转游标「删行必回滚」体检'); const SRC = { [F_SCHEDULE]: read(F_SCHEDULE), [F_COURSE]: read(F_COURSE), 'cloudfunctions/cron-weekly/index.js': read('cloudfunctions/cron-weekly/index.js'), [F_MEMBER]: read(F_MEMBER),
[F_TT_IMPORT]: read(F_TT_IMPORT)
}; const problems = audit(SRC); if (problems.length) problems.forEach(x => bad(x)); else { ok('① 全仓 7 个「删值日」站点的所在函数体内都有轮转标记回滚（第 8 处 = removeMember，已登记豁免）');
ok('② schedule.remove 按 status !== \'SWAPPED_OUT\' 无条件回滚（不再只认 AUTO）'); ok('③ schedule.addManual 仍无条件 +1（写入侧与回滚侧对称）'); ok('④ course 的八处删除分支都 await rollbackDutyMarkers'); ok('⑤ rollbackDutyMarkers 自己排除了 SWAPPED_OUT 历史行');
}
console.log('\n── 自证：拆掉任一环必被抓（变异必抓 + 好样本不误报）'); { chk(audit(SRC).length === 0, '好样本：现有源码无问题（不误报）'); const S = F_SCHEDULE; const C = F_COURSE; const CW = 'cloudfunctions/cron-weekly/index.js';
const all = (s, a, b) => s.split(a).join(b); const m1 = Object.assign({}, SRC, { [S]: SRC[S].replace("if (rows[0].status !== 'SWAPPED_OUT') {", "if (rows[0].source === 'AUTO') {")
}); chk(m1[S] !== SRC[S] && audit(m1).length > 0, '变异 1：remove 退回「只对 AUTO 回滚」→ 被抓住'); const m2 = Object.assign({}, SRC, { [C]: SRC[C].replace('    await rollbackDutyMarkers(conn, ids);\n', '')
}); chk(m2[C] !== SRC[C] && audit(m2).length > 0, '变异 2：course OFF 分支去掉回滚 → 被抓住'); const m3 = Object.assign({}, SRC, { [C]: SRC[C].replace('    await rollbackDutyMarkers(conn, dupIds);\n', '')
}); chk(m3[C] !== SRC[C] && audit(m3).length > 0, '变异 3：course MOVE-dup 分支去掉回滚 → 被抓住'); const m4 = Object.assign({}, SRC, { [S]: all(SRC[S], '- (ownAuto.get(Number(m.id)) || 0)', '+ 0')
}); chk(m4[S] !== SRC[S] && audit(m4).length > 0, '变异 4：generate 不再扣本周 AUTO（标记重复累加）→ 被抓住'); const m5 = Object.assign({}, SRC, { [CW]: all(SRC[CW], '- (ownAuto.get(Number(m.id)) || 0)', '+ 0')
}); chk(m5[CW] !== SRC[CW] && audit(m5).length > 0, '变异 5：cron-weekly 不再扣本周 AUTO → 被抓住'); const m6 = Object.assign({}, SRC, { [F_MEMBER]: SRC[F_MEMBER].replace(
"DELETE FROM duty WHERE member_id = ? AND class_id = ? AND status = 'PENDING' AND class_date >= ?", "DELETE FROM duty WHERE class_id = ? AND status = 'PENDING' AND class_date >= ?")
}); chk(m6[F_MEMBER] !== SRC[F_MEMBER] && audit(m6).length > 0, '变异 6：removeMember 的删除范围被放大 → 豁免失效、被抓住'); const m7 = Object.assign({}, SRC, {
[S]: all(SRC[S], 'UPDATE member SET duty_count = duty_count + 1, last_duty_at = ? WHERE id = ?', 'UPDATE member SET last_duty_at = ? WHERE id = ?')
}); chk(m7[S] !== SRC[S] && audit(m7).length > 0, '变异 7：addManual 不再 +1 → 被抓住'); const m8 = Object.assign({}, SRC, { [C]: SRC[C].replace('    await rollbackDutyMarkers(conn, dupIds);\n', '')
}); chk(m8[C] !== SRC[C] && audit(m8).length > 0, '变异 8：MOVE-dup 分支的回滚被移走（同文件别处还在）→ 仍被抓住'); const m9 = Object.assign({}, SRC, { [C]: all(SRC[C],
      "          if (duties.length) await rollbackDutyMarkers(conn, duties.map(r => Number(r.id)));\n          await conn.query(\n            `DELETE d FROM duty d JOIN session s ON s.id = d.session_id\n              WHERE s.id IN (${ph}) AND s.class_id = ? AND d.status IN ('PENDING','ONGOING') AND d.class_date >= ?`,\n            ids.concat([classId, week.todayStr()])\n          );\n          try { await conn.query(`DELETE FROM session_shift WHERE class_id = ? AND session_id IN (${ph})`, [classId].concat(ids)); } catch (e) { /* 表未建 */ }\n          await conn.query(`DELETE FROM session WHERE id IN (${ph})`, ids);\n        }\n        // ③ 孤立课程清理",
      "          await conn.query(\n            `DELETE d FROM duty d JOIN session s ON s.id = d.session_id\n              WHERE s.id IN (${ph}) AND s.class_id = ? AND d.status IN ('PENDING','ONGOING') AND d.class_date >= ?`,\n            ids.concat([classId, week.todayStr()])\n          );\n          try { await conn.query(`DELETE FROM session_shift WHERE class_id = ? AND session_id IN (${ph})`, [classId].concat(ids)); } catch (e) { /* 表未建 */ }\n          await conn.query(`DELETE FROM session WHERE id IN (${ph})`, ids);\n        }\n        // ③ 孤立课程清理")
}); chk(m9[C] !== SRC[C] && audit(m9).length > 0, '变异 9：publishToClass 覆盖重导不回滚值日标记 → 被抓住'); const m10 = Object.assign({}, SRC, { [C]: all(SRC[C], '                await rollbackDutyMarkers(conn, dIds);',
'                /* 故意不回滚 */')
}); chk(m10[C] !== SRC[C] && audit(m10).length > 0, '变异 10：sessionAppendRemove 删值日不回滚游标 → 被抓住'); const TT = F_TT_IMPORT; const m11 = Object.assign({}, SRC, { [TT]: all(SRC[TT],
'if (duties.length) await rollbackDutyMarkers(conn, duties.map((r) => Number(r.id)));', 'if (duties.length) { /* 故意不回滚 */ }')
}); chk(m11[TT] !== SRC[TT] && audit(m11).length > 0, '变异 11：common/timetable-import 的删课次前回滚被去掉 → 被抓住'); const m12 = Object.assign({}, SRC, { [TT]: all(SRC[TT],
'if (duties.length) await rollbackDutyMarkers(conn, duties.map((r) => Number(r.id)));', 'if (duties.length) { /* 搬走了 */ }'),
[C]: SRC[C] + '\nasync function __dummyHolder() {\n  const c = { query: null };\n  if (c) await rollbackDutyMarkers(c, [1]);\n}\n'
}); chk(audit(m12).length > 0, '变异 12：回滚被挪到无关函数凑数（总数仍为 8）→ 仍被抓住'); }
console.log('\n' + (failed ? `✗ ${failed} 项未通过` : '✓ 轮转游标对称性体检全部通过'));
process.exit(failed ? 1 : 0);
  }],
  ["check-mine-swap-entry", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const stripWxml = (s) => s.replace(/<!--[\s\S]*?-->/g, ''); let failed = 0;
function check(cond, msg) { console.log((cond ? '  ✓ ' : '  ✗ ') + msg); if (!cond) failed += 1; }
const count = (s, re) => (s.match(re) || []).length;
function tagWith(src, attr) { const i = src.indexOf(attr); if (i < 0) return ''; const start = src.lastIndexOf('<', i); const end = src.indexOf('>', i); return end > start ? src.slice(start, end + 1) : ''; }
const SRC = { wxml: read('miniprogram/pages/mine/index.wxml') };
function audit(S) { const bad = []; const need = (name, cond) => { if (!cond) bad.push(name); }; const w = stripWxml(S.wxml); const approveTag = tagWith(w, 'bindtap="openApps"');
need('approveCanSchedule', /wx:if="\{\{canSchedule\}\}"/.test(approveTag)); need('noSuperRow', !/wx:if="\{\{isSuper\}\}"[^>]*bindtap="openApps"/.test(w));
need('outerCanSchedule', /wx:if="\{\{isAdmin \|\| canSchedule \|\| canSpeech \|\| switched \|\| \(profile && !isCounselor\)\}\}" class="card mn-card st-item st-3"/.test(w));
need('twoEntries', count(w, /bindtap="openApps"/g) === 2); const mineTag = w.slice(w.indexOf('我的换班申请') - 600, w.indexOf('我的换班申请')); need('mineEntry', /wx:if="\{\{!isCounselor && !canSchedule\}\}"/.test(mineTag)
&& /bindtap="openApps"/.test(mineTag)); need('counselorNoCard', !/wx:if="\{\{isAdmin \|\| switched\}\}" class="card mn-card st-item st-3"/.test(w));
need('sheetKeep', /<bottom-sheet show="\{\{appShow\}\}" title="待确认"/.test(w)); need('pendingSection', /wx:if="\{\{canSchedule && pendingSwaps\.length\}\}"/.test(w));
need('mineHeader', /<view wx:if="\{\{apps\.length\}\}" class="ap-sect">我的申请<\/view>/.test(w)); need('emptyState', /<empty-state wx:if="\{\{!apps\.length && !pendingSwaps\.length\}\}"/.test(w));
need('cancelAction', /bindtap="onSwapCancel"/.test(w)); const tiers = (w.match(/st-item st-(\d)/g) || []).map((t) => Number(t.slice(-1))); need('tiers', tiers.length === 5 && tiers.every((n, i) => n === i + 1));
const meta = /<page-meta[^>]*>/.exec(w); need('noNewLockFlag', !!meta && !/onlyMine|mineEntry|appsShow/.test(meta[0])); return bad; }
console.log('── ① 审批入口 / ② 申请人入口 / ③ 弹层收敛 / ④ 结构与边界'); const S = audit(SRC); if (!S.length) console.log('  ✓ 换班入口闭环全部判据通过'); else { console.log('  ✗ 未通过（' + S.length + ' 项）：' + S.join(', ')); failed += S.length; }
console.log('\n── 变异自证'); const MUT = [ { name: '「换班待确认」退回 isSuper（M1 漏改复发）', probe: 'approveCanSchedule',
from: 'wx:if="{{canSchedule}}" class="mn-row" hover-class="tap-hover" hover-start-time="0" hover-stay-time="60" bindtap="openApps"',
to: 'wx:if="{{isSuper}}" class="mn-row" hover-class="tap-hover" hover-start-time="0" hover-stay-time="60" bindtap="openApps"' }, { name: '普通成员「我的换班申请」入口被删', probe: 'mineEntry',
from: '<text class="mn-row-text">我的换班申请</text>', to: '<text class="mn-row-text">说明</text>' }, { name: '外层卡片退回 isAdmin（生活委员看不到入口）', probe: 'outerCanSchedule',
from: 'wx:if="{{isAdmin || canSchedule || canSpeech || switched || (profile && !isCounselor)}}" class="card mn-card st-item st-3"', to: 'wx:if="{{isAdmin || switched}}" class="card mn-card st-item st-3"' },
{ name: '弹层「我的申请」标题退回旧位置', probe: 'mineHeader', from: '<view wx:if="{{apps.length}}" class="ap-sect">我的申请</view>', to: '<view class="ap-sect">申请</view>' }, { name: '空态退回只看 pendingSwaps（普通成员空列表没说明）', probe: 'emptyState',
from: '<empty-state wx:if="{{!apps.length && !pendingSwaps.length}}"', to: '<empty-state wx:elif="{{!pendingSwaps.length}}"' }, { name: '撤销入口被删（普通成员提交后无法撤回）', probe: 'cancelAction',
from: 'bindtap="onSwapCancel"', to: 'bindtap="onNothing"' }, { name: '辅导员空卡又冒出来', probe: 'counselorNoCard',
from: 'wx:if="{{isAdmin || canSchedule || canSpeech || switched || (profile && !isCounselor)}}" class="card mn-card st-item st-3"', to: 'wx:if="{{isAdmin || switched}}" class="card mn-card st-item st-3"' }
]; MUT.forEach((mu) => { const next = { wxml: SRC.wxml.replace(mu.from, mu.to) }; if (next.wxml === SRC.wxml) { console.log('  ✗ 变异「' + mu.name + '」锚点没命中'); failed += 1; return; }
const bad = audit(next); check(bad.indexOf(mu.probe) >= 0, '变异被抓：' + mu.name); }); console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 换班入口专项门禁全部通过')); process.exit(failed ? 1 : 0);
  }],
  ["check-round-robin", async (fs, path, ROOT, console, process, E) => {
const { pickBySeq, buildState, inferCursor } = require(path.join(ROOT, 'cloudfunctions/common/round-robin')); const CORE_SRC = fs.readFileSync(path.join(ROOT, 'cloudfunctions/common/schedule-core.js'), 'utf8');
const RR_SRC = fs.readFileSync(path.join(ROOT, 'cloudfunctions/common/round-robin.js'), 'utf8'); const SCHED_SRC = fs.readFileSync(path.join(ROOT, 'cloudfunctions/schedule/index.js'), 'utf8');
const CRON_SRC = fs.readFileSync(path.join(ROOT, 'cloudfunctions/cron-weekly/index.js'), 'utf8'); const stripComments = src => src
.replace(/\/\*[\s\S]*?\*\//g, '')
.replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1'); let fail = 0;
function check(label, cond, extra) { const okFlag = !!cond; if (!okFlag) fail++; console.log((okFlag ? 'PASS  ' : 'FAIL  ') + label + (extra ? '   → ' + extra : '')); }
function roster() { const out = []; for (let i = 2; i <= 56; i++) out.push({ id: i, seq: i, group: i % 2 === 1 ? 'A' : 'B', name: 'S' + i }); return out; }
const sizeOf = (r, g) => r.filter(m => m.group === g).length; const seqs = (arr) => arr.map(m => m.seq); const J = (a) => JSON.stringify(a); console.log('=== 第 1 部分：A=47/B=48 续排 + 回绕（用户原话）==='); { const r = roster();
const st = buildState(r, { A: 47, B: 48 }); const a = pickBySeq(r, 'A', 2, st); const b = pickBySeq(r, 'B', 2, st); check('A 组第一节课 = 49,51（接着 47 往后排，不回退到 1 号）', J(seqs(a.chosen)) === '[49,51]', seqs(a.chosen).join(','));
check('B 组第一节课 = 50,52（接着 48 往后排）', J(seqs(b.chosen)) === '[50,52]', seqs(b.chosen).join(',')); }
{ const r = roster(); const st = buildState(r, { A: 47, B: 48 }); const seen = { A: [], B: [] }; for (let i = 0; i < 4; i++) seen.A.push(...seqs(pickBySeq(r, 'A', 2, st).chosen));
check('A 组：49,51,53,55 之后回绕到 03,05,07,09', J(seen.A) === '[49,51,53,55,3,5,7,9]', seen.A.join(',')); const bseen = []; for (let i = 0; i < 3; i++) bseen.push(...seqs(pickBySeq(r, 'B', 2, st).chosen));
check('B 组：50,52,54,56 之后回绕到 02,04（🔴 A 组回绕不得抹掉 B 组进度）', J(bseen) === '[50,52,54,56,2,4]', bseen.join(',')); }
{ const r = roster(); const st = buildState(r, { A: 47, B: 48 }); const a1 = seqs(pickBySeq(r, 'A', 2, st).chosen); const b1 = seqs(pickBySeq(r, 'B', 2, st).chosen); const a2 = seqs(pickBySeq(r, 'A', 2, st).chosen);
check('A/B 交叉取人互不串扰（A=49,51→53,55，B 始终是 50,52）', J(a1) === '[49,51]' && J(b1) === '[50,52]' && J(a2) === '[53,55]', 'A=' + a1 + ',' + a2 + ' B=' + b1); }
console.log('\n=== 第 2 部分：一轮不漏人（每组的 55 人中各排满）==='); { const r = roster(); const st = buildState(r, { A: 0, B: 0 }); const got = { A: [], B: [] };
for (let i = 0; i < 14; i++) for (const g of ['A', 'B']) got[g].push(...seqs(pickBySeq(r, g, 2, st).chosen)); for (const g of ['A', 'B']) { const uniq = [...new Set(got[g])].sort((x, y) => x - y);
check(g + ' 组一轮覆盖 ' + uniq.length + '/' + sizeOf(r, g) + ' 人', uniq.length === sizeOf(r, g), uniq.length + '/' + sizeOf(r, g)); const expect = r.filter(m => m.group === g).map(m => m.seq).sort((x, y) => x - y);
check(g + ' 组覆盖的正是全组名单（无漏无重）', J(uniq) === J(expect)); }
}
console.log('\n=== 第 3 部分：同轮序号严格递增，只回绕 1 次 ==='); { const r = roster(); const st = buildState(r, { A: 47, B: 48 }); const got = []; for (let i = 0; i < 13; i++) got.push(...seqs(pickBySeq(r, 'A', 2, st).chosen));
let wraps = 0; for (let i = 1; i < got.length; i++) if (got[i] < got[i - 1]) wraps++; check('A 组 26 人次只回绕 1 次', wraps === 1, 'wraps=' + wraps); check('A 组覆盖 26 人', new Set(got).size === 26, new Set(got).size + '');
got.push(...seqs(pickBySeq(r, 'A', 2, st).chosen)); check('第 14 节补齐最后一人（全组 27 人）', new Set(got).size === 27, new Set(got).size + ''); }
console.log('\n=== 第 4 部分：补漏（中间被跳过的人本轮内必补上）==='); { const r = roster(); const st = buildState(r, { A: 47, B: 48 }); const x = pickBySeq(r, 'A', 2, st, { avoidSameDay: true, busySeqs: new Set([49]) });
check('49 当天有值日 → 本次取 51,53（游标越过）', J(seqs(x.chosen)) === '[51,53]', seqs(x.chosen).join(',')); const y = pickBySeq(r, 'A', 2, st, {});
check('下一节先补 49 再取 55（游标不回退）', J(seqs(y.chosen)) === '[49,55]', seqs(y.chosen).join(',')); const all = new Set([...seqs(x.chosen), ...seqs(y.chosen)]);
for (let i = 0; i < 12; i++) seqs(pickBySeq(r, 'A', 2, st).chosen).forEach(q => all.add(q)); check('A 组本轮最终覆盖 ' + sizeOf(r, 'A') + ' 人', all.size === sizeOf(r, 'A'), all.size + ''); }
console.log('\n=== 第 5 部分：全体课（scope=null）落后组优先 + 回绕护栏 ==='); { const r = roster(); const st = buildState(r, { A: 47, B: 48 }); const s = []; for (let i = 0; i < 5; i++) s.push(seqs(pickBySeq(r, null, 2, st).chosen));
check('全体课第1~4节 = (49,50)(51,52)(53,54)(55,56)', J(s.slice(0, 4)) === '[[49,50],[51,52],[53,54],[55,56]]', JSON.stringify(s.slice(0, 4))); check('第5节两组同时回绕 = (2,3)', J(s[4]) === '[2,3]', J(s[4]));
const a = seqs(pickBySeq(r, 'A', 2, st).chosen); const b = seqs(pickBySeq(r, 'B', 2, st).chosen); check('分组课接着各自游标：A=5,7 / B=4,6', J(a) === '[5,7]' && J(b) === '[4,6]', 'A=' + a + ' B=' + b); }
{ const r = roster(); const scopes = ['A','B',null,'A',null,'B',null,'A','B',null,'A','B',null,'A','B',null,'A','B',null,'B','A','B',null,'A','B',null,'A','B',null,'A']; const st = buildState(r, { A: 0, B: 0 });
const got = []; for (const sc of scopes) got.push(...seqs(pickBySeq(r, sc, 2, st).chosen)); const uniq = [...new Set(got)].sort((a, b) => a - b);
check('30 节（分组+全体混排）覆盖全部 55 人（一轮不漏）', uniq.length === 55, uniq.length + ''); }
console.log('\n=== 第 6 部分：按周幂等（无随机性）==='); { const sim = () => { const r = roster(); const st = buildState(r, { A: 47, B: 48 }); const out = []; const scopes = ['A', 'B', null, 'A', null, 'B', null, 'A', 'B', null,
'A', 'B', null, 'A', 'B', null, 'A', 'B', null, 'B']; for (const sc of scopes) out.push(...seqs(pickBySeq(r, sc, 2, st).chosen)); return out.join(','); }; const run1 = sim(); const run2 = sim();
check('同一游标起点重复生成 → 名单完全一致（无随机性）', run1 === run2, run1.slice(0, 40) + '…'); }
console.log('\n=== 第 7 部分：代码卫生（单一来源 + 游标落库）==='); check('旧 rotationPick 已从内核删除', !/function rotationPick\s*\(/.test(CORE_SRC)); check('旧 repairRoundMarks 已从内核删除', !/function repairRoundMarks\s*\(/.test(CORE_SRC));
check('轮转内核 pickBySeq 只定义在 round-robin.js（单一来源）', /function pickBySeq\s*\(/.test(RR_SRC)
&& !/function pickBySeq\s*\(/.test(SCHED_SRC)
&& !/function pickBySeq\s*\(/.test(CRON_SRC)
&& !/function pickBySeq\s*\(/.test(CORE_SRC)); check('schedule 通过 require 用内核，无本地副本（rotationPick 已迁走）', /require\('\.\/common\/schedule-core'\)/.test(SCHED_SRC) && !/function pickBySeq\s*\(/.test(SCHED_SRC));
check('cron-weekly 通过 require 用内核，无本地副本', /require\('\.\/common\/schedule-core'\)/.test(CRON_SRC) && !/function pickBySeq\s*\(/.test(CRON_SRC)); check('cron-weekly 无 Math.random()（不可复现 / 会跨天重复）',
!/Math\.random\(\)/.test(stripComments(CRON_SRC))); check('schedule-core 导出游标读写（loadWeekCursors / saveWeekCursors / syncGlobalCursors / dropWeekCursorsFrom）', /function loadWeekCursors\s*\(/.test(CORE_SRC)
&& /function saveWeekCursors\s*\(/.test(CORE_SRC)
&& /function syncGlobalCursors\s*\(/.test(CORE_SRC)
&& /function dropWeekCursorsFrom\s*\(/.test(CORE_SRC)); check('schedule 生成后落游标（saveWeekCursors + syncGlobalCursors 都在）', /saveWeekCursors\(/.test(SCHED_SRC) && /syncGlobalCursors\(/.test(SCHED_SRC));
check('cron-weekly 生成后也落游标（两条链路同口径）', /saveWeekCursors\(/.test(CRON_SRC) && /syncGlobalCursors\(/.test(CRON_SRC)); check('cron-weekly 已删除对 roundFix 的引用（曾导致每代必报 50000）', !/roundFix/.test(CRON_SRC));
check('schedule 已删除对 roundFix / repairRoundMarks 的引用（剥注释后）', !/roundFix/.test(stripComments(SCHED_SRC)) && !/repairRoundMarks/.test(stripComments(SCHED_SRC))); check('内核 round-robin.js 完全不读 duty_count（轮转位置与统计彻底解耦，剥注释后）',
!/duty_count/.test(stripComments(RR_SRC))); check('schedule / cron-weekly 仍把 duty_count 当纯统计回写（CASE 写法）', /UPDATE member SET duty_count = CASE/.test(SCHED_SRC) && /UPDATE member SET duty_count = CASE/.test(CRON_SRC));
check('一键生成 / 每周自动生成都不再「全员 mark>0 → 全班清零」（轮转位置不会被打回 1 号）', !/roster\.every\([^)]*mark\s*>\s*0/.test(stripComments(SCHED_SRC))
&& !/roster\.every\([^)]*mark\s*>\s*0/.test(stripComments(CRON_SRC))); console.log('\n=== 第 8 部分：AI 排班 × 不排值日 / 排班方式 / 不重复 ===');
const { resolveNeed: _rn, fillByRotation: _fbr } = require(path.join(ROOT, 'cloudfunctions/common/schedule-core')); check('不排值日 duty_count=0 → 0 人（AI 不再误排）', _rn({ duty_count: 0 }, [], 0, 1, 2, 'NORMAL') === 0);
check('排班方式槽位 needN=3 覆盖默认 duty_count=2', _rn({ duty_count: 2 }, [{ weekday: 3, period: 4, needN: 3, kind: 'NORMAL' }], 0, 3, 4, 'NORMAL') === 3);
check('无槽位 → 回落 duty_count=2', _rn({ duty_count: 2 }, [], 0, 3, 4, 'NORMAL') === 2); check('已手动排 1 人 → 自动只补 1 人', _rn({ duty_count: 2 }, [], 1, 3, 4, 'NORMAL') === 1); {
const r = [{ id: 1, seq: 2, group: 'A' }, { id: 2, seq: 4, group: 'A' }, { id: 3, seq: 6, group: 'A' }, { id: 4, seq: 8, group: 'A' }]; const st = buildState(r, { A: 0, B: 0 }); const usedInPlan = new Set();
const day = new Set(); const p1 = _fbr(r, 'A', 1, st, { usedInPlan, day, avoidSameDay: true, busySeqs: day }).picked.map(m => m.seq);
const p2 = _fbr(r, 'A', 1, st, { usedInPlan, day, avoidSameDay: true, busySeqs: day }).picked.map(m => m.seq); check('同日第二节不再排第一节已排的人（53/55 类反复排的根因）', p1[0] === 2 && p2[0] !== 2, 'p1=' + p1 + ' p2=' + p2); }
{ const r = [{ id: 1, seq: 2, group: 'A' }, { id: 2, seq: 4, group: 'A' }, { id: 3, seq: 6, group: 'A' }, { id: 4, seq: 8, group: 'A' }]; const st = buildState(r, { A: 0, B: 0 }); const usedInPlan = new Set([2]);
const day2 = new Set(); const p = _fbr(r, 'A', 1, st, { usedInPlan, day: day2, avoidSameDay: true, busySeqs: day2 }).picked.map(m => m.seq);
check('跨天仍不重复排已排过的人（usedInPlan 护栏生效）', p[0] !== 2, 'p=' + p + ' used=' + [...usedInPlan]); }
{ const r = [{ id: 1, seq: 2, group: 'A' }, { id: 2, seq: 4, group: 'A' }, { id: 3, seq: 6, group: 'A' }, { id: 4, seq: 8, group: 'A' }]; const st = buildState(r, { A: 0, B: 0 }); const usedInPlan = new Set();
const day = new Set([2]); const p = _fbr(r, 'A', 1, st, { usedInPlan, day, avoidSameDay: false, busySeqs: day, softSeqs: day }).picked.map(m => m.seq);
check('规则关闭时 softSeqs 仍软避让同日已排的人（优先不排 2 号）', p[0] !== 2, 'p=' + p + ' day=2'); }
check('schedule 不再用 `duty_count || 1` 误把不排值日当排 1 人（剥注释后）',
!/duty_count\s*\|\|\s*1/.test(stripComments(SCHED_SRC))); check('schedule 已收口 resolveNeed（与 generate/cron 同口径）', /resolveNeed\(/.test(SCHED_SRC)); check('cron-weekly 已收口 resolveNeed', /resolveNeed\(/.test(CRON_SRC));
check('fillByRotation 兜底不再撤掉 usedInPlan（仍按跨天唯一护栏，剥注释后）', !/avoidSeqs:\s*new Set\(picked/.test(stripComments(SCHED_SRC))); check('schedule / cron-weekly 的 loadSlots / slotOf 已收口到 common/schedule-core（无本地副本，剥注释后）',
!/async function loadSlots\s*\(/.test(stripComments(SCHED_SRC)) && !/async function loadSlots\s*\(/.test(stripComments(CRON_SRC))
&& !/function slotOf\s*\(/.test(stripComments(SCHED_SRC)) && !/function slotOf\s*\(/.test(stripComments(CRON_SRC))); console.log('\n' + (fail === 0 ? '全部通过 ✅' : fail + ' 项失败 ❌')); process.exit(fail === 0 ? 0 : 1);
  }],
  ["check-schedule-rules", async (fs, path, ROOT, console, process, E) => {
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8'); let failed = 0; const ok = m => console.log('  ✓ ' + m); const bad = m => { failed++; console.log('  ✗ ' + m); };
const has = (s, re, msg) => (re.test(s) ? ok(msg) : bad(msg)); const hasNot = (s, re, msg) => (re.test(s) ? bad(msg) : ok(msg)); console.log('── ① 免排（member.duty_off）'); let scheduleSrc = '', cronSrc = '';
try { scheduleSrc = read('cloudfunctions/schedule/index.js'); } catch (e) { bad('schedule/index.js 不存在'); }
try { cronSrc = read('cloudfunctions/cron-weekly/index.js'); } catch (e) { bad('cron-weekly/index.js 不存在'); }
if (scheduleSrc) { const dutyOffHits = (scheduleSrc.match(/duty_off\s*=\s*0/g) || []).length; if (dutyOffHits >= 3) ok('schedule 有 ' + dutyOffHits + ' 处 duty_off = 0（generate/AI/手动排班都排除豁免人）');
else bad('schedule 的 duty_off = 0 过滤不足（期望≥3，实际 ' + dutyOffHits + '）'); }
if (cronSrc) has(cronSrc, /duty_off\s*=\s*0/, 'cron-weekly 定时自动排班排除豁免人（duty_off = 0）'); let modMemberSrc = '';
try { modMemberSrc = read('cloudfunctions/admin-web/lib/mod-member.js'); } catch (e) { bad('admin-web/lib/mod-member.js 不存在'); }
if (modMemberSrc) { has(modMemberSrc, /dutyOff:\s*Number\(r\.duty_off\)\s*===\s*1/, 'admin-web 读取 dutyOff'); has(modMemberSrc, /patch\.dutyOff[\s\S]{0,80}put\('duty_off'/, 'admin-web 可写 duty_off（免排开关）'); }
console.log('\n── ② schedule 规则读写（makeup_days）'); if (scheduleSrc) { has(scheduleSrc, /makeupDays:\s*\(r\.makeup_days[\s\S]{0,40}\)\s*\?\s*3\s*:\s*Number\(r\.makeup_days\)/, 'loadRules 读 makeup_days（缺省 3）');
has(scheduleSrc, /INSERT INTO schedule_rules[\s\S]{0,200}makeup_days/, 'setRules INSERT 含 makeup_days 列');
has(scheduleSrc, /ON DUPLICATE KEY UPDATE[\s\S]{0,300}makeup_days=VALUES\(makeup_days\)/, 'setRules ON DUPLICATE 更新 makeup_days');
has(scheduleSrc, /const rawMd = Number\(r\.makeupDays\)[\s\S]{0,120}rawMd >= 0 && rawMd <= 60/, 'setRules 对 makeupDays 钳制 0–60'); }
console.log('\n── ③ duty 补录窗口（读 schedule_rules.makeup_days）'); let dutySrc = ''; try { dutySrc = read('cloudfunctions/duty/index.js'); } catch (e) { bad('duty/index.js 不存在'); }
if (dutySrc) { hasNot(dutySrc, /const\s+EXPIRED_MAKEUP_DAYS\s*=\s*3/, 'duty 不再写死 EXPIRED_MAKEUP_DAYS = 3'); has(dutySrc, /SELECT makeup_days FROM schedule_rules WHERE class_id/, 'duty 从 schedule_rules 读 makeup_days');
has(dutySrc, /> makeupDays \* DAY_MS/, 'duty 用 makeupDays 判超期'); }
console.log('\n── ④ admin-web 排班规则面板'); let rulesLib = ''; try { rulesLib = read('cloudfunctions/admin-web/lib/mod-schedule-rules.js'); } catch (e) { bad('admin-web/lib/mod-schedule-rules.js 不存在'); }
if (rulesLib) { has(rulesLib, /module\.exports\s*=\s*\{\s*getScheduleRules,\s*saveScheduleRules\s*\}/, '规则模块导出 get/save'); has(rulesLib, /makeup_days/, '规则模块读写 makeup_days');
has(rulesLib, /ON DUPLICATE KEY UPDATE[\s\S]{0,200}makeup_days=VALUES\(makeup_days\)/, '规则模块按 class_id upsert（含 makeup_days）'); }
let awIndex = ''; try { awIndex = read('cloudfunctions/admin-web/index.js'); } catch (e) { bad('admin-web/index.js 不存在'); }
if (awIndex) { has(awIndex, /require\('\.\/lib\/mod-schedule-rules'\)/, 'index.js 引入 mod-schedule-rules'); has(awIndex, /app\.get\('\/api\/schedule-rules'/, 'index.js 注册 GET /api/schedule-rules');
has(awIndex, /app\.post\('\/api\/schedule-rules'/, 'index.js 注册 POST /api/schedule-rules'); }
let awApp = ''; try { awApp = read('cloudfunctions/admin-web/public/app.js'); } catch (e) { bad('admin-web/public/app.js 不存在'); }
if (awApp) { has(awApp, /function renderRules\(host\)/, 'app.js 有 renderRules'); has(awApp, /rules:\s*\{[^}]*title:\s*'排班规则'[^}]*render:\s*renderRules[^}]*\}/, 'VIEWS 注册「排班规则」'); has(awApp, /f-dutyoff/, '成员编辑含「不排值日」下拉');
}
let awHtml = ''; try { awHtml = read('cloudfunctions/admin-web/public/index.html'); } catch (e) { bad('admin-web/public/index.html 不存在'); }
if (awHtml) has(awHtml, /<nav[^>]*id="nav"/, '导航容器存在（导航项按权限动态渲染）'); console.log(''); if (failed) { console.log('❌ 失败 ' + failed + ' 项'); process.exit(1); }
console.log('OK · 排班规则可远程配置（免排 duty_off / makeup_days / admin-web 面板）校验通过');
  }],
  ["check-tuesday-clean", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); let failed = 0; const ok = (m) => console.log('PASS  ' + m); const bad = (m) => { failed += 1; console.log('FAIL  ' + m); };
function pin(desc, src, re, mutate) { if (!re.test(src)) { bad(desc + ' —— 判据未命中（规则没落实或被改回去了）'); return; }
const mutated = mutate(src); if (mutated === src) { bad(desc + ' —— 变异没生效（mutate 函数没改到东西，自证无效）'); return; }
if (re.test(mutated)) { bad(desc + ' —— 变异后仍命中：判据是恒真的假闸'); return; }
ok(desc); }
console.log('── A. 种子 scripts/init.sql'); const initSql = read('scripts/init.sql'); pin('init.sql 新增课程「410大扫除」且 duty_count=4', initSql, /SELECT\s+'410大扫除',\s*NULL,\s*'410',\s*'ALL',\s*4,/,
(s) => s.replace(/SELECT\s+'410大扫除',\s*NULL,\s*'410',\s*'ALL',\s*4,/, "SELECT '410大扫除', NULL, '410', 'ALL', 2,")); pin('init.sql 把周二 CLEAN 课次改挂「410大扫除」并置 duty_count=4', initSql,
/UPDATE session s[\s\S]{0,240}?SET s\.course_id\s*=\s*c2\.id,\s*s\.duty_count\s*=\s*4[\s\S]{0,200}?day_of_week\s*=\s*2\s*AND\s*s\.period\s*=\s*4/, (s) => s.replace(/s\.duty_count\s*=\s*4/, 's.duty_count = 2'));
if (/day_of_week\s*=\s*2\s*AND\s*s\.period\s*=\s*4/.test(initSql)) { ok('init.sql 的改挂动作限定在「周二 + 第4节」'); } else { bad('init.sql 的改挂动作没有限定星期二（会误伤其它天）'); }
console.log('\n── B. 生产迁移 scripts/migrate-tuesday-clean.sql'); const migPath = path.join(ROOT, 'scripts/migrate-tuesday-clean.sql'); if (!fs.existsSync(migPath)) {
bad('缺少 scripts/migrate-tuesday-clean.sql（生产库没有可照做的迁移步骤）'); } else { const mig = read('scripts/migrate-tuesday-clean.sql'); pin('迁移 SQL 用 INSERT ... WHERE NOT EXISTS 保证幂等', mig,
/INSERT INTO course\s*\([\s\S]{0,200}?'410大扫除'[\s\S]{0,200}?WHERE NOT EXISTS/, (s) => s.replace(/WHERE NOT EXISTS \(SELECT 1 FROM course WHERE name = '410大扫除'\)/, '')); pin('迁移 SQL 只把周二 CLEAN 课次改成 4 人', mig,
/UPDATE session s[\s\S]{0,240}?SET s\.course_id\s*=\s*c_to\.id,\s*s\.duty_count\s*=\s*4[\s\S]{0,200}?s\.day_of_week\s*=\s*2\s*AND\s*s\.period\s*=\s*4/, (s) => s.replace(/s\.duty_count\s*=\s*4/, 's.duty_count = 2'));
if ((mig.match(/day_of_week\s*=\s*2/g) || []).length >= 2) { ok('迁移 SQL 两处 UPDATE 都带 day_of_week=2 限定（周一/三/四/五不受影响）'); } else { bad('迁移 SQL 有 UPDATE 没带 day_of_week=2 限定（会误伤其它天）'); }
if (/UPDATE session s[\s\S]*?WHERE s\.kind = 'CLEAN'/.test(mig)) { ok('迁移 SQL 的 UPDATE 都带 kind=\'CLEAN\' 限定（不会误改普通课次）'); } else { bad('迁移 SQL 有 UPDATE 没带 kind=\'CLEAN\' 限定（会误改普通课次）'); }
}
console.log('\n── C. 排班取人 cloudfunctions/schedule/index.js · buildCleaningPlan'); const sched = read('cloudfunctions/schedule/index.js'); pin('保洁课次取人数量 = session.duty_count − 已占（不写死 2，周二才能排满 4 人）', sched,
/const need = Number\(s\.duty_count \?\? 2\) - taken\.size;/, (s) => s.replace(/const need = Number\(s\.duty_count \?\? 2\) - taken\.size;/, 'const need = 2 - taken.size;')); pin('保洁课次名回显取 courseName（前端据此显示「410大扫除」）',
sched, /course: s\.courseName \|\| '打扫410'/, (s) => s.replace(/course: s\.courseName \|\| '打扫410'/, "course: '打扫410'")); console.log('\n── D. 微信订阅消息提醒 cloudfunctions/cron-weekly/index.js');
const cron = read('cloudfunctions/cron-weekly/index.js'); pin('保洁提醒文案 = 「18点前」+ courseName（周二自动显示「18点前410大扫除」）', cron, /cur\.items\.push\('18点前' \+ \(r\.courseName \|\| '打扫410'\)\)/,
(s) => s.replace(/cur\.items\.push\('18点前' \+ \(r\.courseName \|\| '打扫410'\)\)/, "cur.items.push('18点前打扫410')")); pin('纯保洁日「课程名称」格用当天保洁课次名顶格（周二不能退回「打扫410」）', cron,
/info\.courses\.join\('、'\) \|\| info\.cleanCourses\.join\('、'\) \|\| '打扫410'/, (s) => s.replace(/info\.courses\.join\('、'\) \|\| info\.cleanCourses\.join\('、'\) \|\| '打扫410'/, "info.courses.join('、') || '打扫410'"));
console.log('\n── E. 前端展示 miniprogram/pages/duty'); const dutyJs = read('miniprogram/pages/duty/index.js'); pin('值日页保洁分组标题以 courseName 开头（周二显示「410大扫除 · 410」）', dutyJs,
/g\.groupTitle = g\.isClean\s*\n?\s*\? \(\(g\.courseName \|\| '打扫410'\) \+ ' · '/, (s) => s.replace(/\(\(g\.courseName \|\| '打扫410'\) \+ ' · '/, "('打扫410' + ' · '"));
const dutyWxml = read('miniprogram/pages/duty/index.wxml');
/* 2026-12-23：一键生成预览确认区已按用户要求移除，原「预览保洁标签取 courseName」断言改为反向锁：
 * 钉死旧预览标签不回退；保洁 courseName 口径由上方 dutyJs 分组标题与后端 cron 继续承载。 */
pin('一键生成预览区已移除（旧保洁标签 {{item.course || 打扫410}} 不回退）', dutyWxml, /^(?![\s\S]*\{\{item\.course \|\| '打扫410'\}\})[\s\S]*$/, (s) => s.replace('<view class="ai">', '<view class="ai"><text>{{item.course || \'打扫410\'}}</text>'));
console.log('\n── F. 边界：其它四天仍是「18点前 / 打扫410」'); const utilJs = read('miniprogram/utils/util.js'); if (/return kind === 'CLEAN' \? CLEAN_WHEN : \('第' \+ period \+ '节'\)/.test(utilJs)) {
ok('util.whenText 仍把全部保洁课次统一显示「18点前」（周二也是「18点前」）'); } else { bad('util.whenText 不再是「保洁一律 18点前」口径'); }
const doc = read('docs/微信订阅消息接入指引.md'); if (/周二为「\*\*18点前410大扫除\*\*」、其余为「\*\*18点前打扫410\*\*」/.test(doc)) { ok('订阅消息文档已写清周二与其它天的区别'); } else { bad('订阅消息文档没写清周二与其它天的区别'); }
console.log('\n── G. 轮转算法/游标语义保持原样'); const core = read('cloudfunctions/common/round-robin.js'); if (/softSeqs/.test(core) && /avoidSeqs/.test(core)) { ok('轮转内核 pickBySeq 仍带 softSeqs（一轮里每人最多一次）'); } else {
bad('轮转内核的 softSeqs/avoidSeqs 约束被删了（会出现同一人一周多次）'); }
if (/const need = Number\(s\.duty_count \?\? 2\) - taken\.size;/.test(sched)
&& !/day_of_week === 2/.test(sched)) { ok('schedule 侧没有「按星期二特判」的分支（周二靠 duty_count 数据生效，不是代码分支）'); } else { bad('schedule 侧出现了按星期二特判的分支 —— 应只靠数据（duty_count / course.name）生效'); }
console.log('\n── H. 课程表页仍隐藏保洁课次（含改名后的周二）'); const tt = read('miniprogram/data/timetable.js'); { const re = /CLEAN_NAME_RE\s*=\s*\/(打扫\|大扫除)\//; pin('课程表的保洁过滤同时覆盖「打扫410」与「410大扫除」', tt, re,
(s) => s.replace(/CLEAN_NAME_RE\s*=\s*\/(打扫\|大扫除)\//, 'CLEAN_NAME_RE = /打扫/')); const uses = (tt.match(/CLEAN_NAME_RE\.test\(s\.name \|\| ''\)/g) || []).length; if (uses >= 2) ok('两处课次遍历都用了同一个过滤常量   → ' + uses + ' 处');
else bad('只有 ' + uses + ' 处用了过滤常量（应 ≥2：正常课次 + 调课调入）');
  if (!/\/打扫\/\.test/.test(tt)) ok('已无散写的 `/打扫/` 字面量（过滤口径收在单一常量里）');
  else bad('仍有散写的 `/打扫/` 字面量 —— 改保洁名时容易漏改');
}
console.log('\n' + (failed ? '❌ 失败 ' + failed + ' 项' : '✅ 全部通过')); process.exit(failed ? 1 : 0);
  }],
];
runSuite('check-suite-duty-speech', RULES);
