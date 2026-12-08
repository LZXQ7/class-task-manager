#!/usr/bin/env node
/**
 * 离线自检：双向对调唯一键撞键 + 候选污染 + 值日演讲对调呈现（2026-12-08）
 * --------------------------------------------------------------------------------
 * 三条同源缺陷：
 *   ① schedule.dutySwap / speechSwap：uq_duty / uq_speech 不含 status，同场次/同课次
 *      互换、目标场已有对方行（含历史 SWAPPED_OUT 占位行）都会两阶段 UPDATE 撞键 500。
 *   ② manual / speech 的 _openPicker SWAP 分支遍历展示态 days（onlyUnfilled 过滤后
 *      候选丢失），且未跳过当前场次与本人。
 *   ③ duty 页演讲对调：slot 大小写写反、未过滤同场次他人与本人跨场次、无防重入、
 *      弹层未给 TabBar 让位。
 * 本门禁同时守：
 *   ① 静态契约（含 M1 双页同构）；
 *   ② 本地行为回放——真实 handler 体 + mock DB **强制唯一键**，旧写法必 reproduce 500；
 *   ③ 变异自证——静态锚点与行为回放两条线逐项翻红（M2 假绿防线）。
 * 用法：node scripts/check-bidirectional-swap-conflicts.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const SRC = {
  sch: read('cloudfunctions/schedule/index.js'),
  manual: read('miniprogram/pages/manual/index.js'),
  speech: read('miniprogram/pages/speech/index.js'),
  dutyJ: read('miniprogram/pages/duty/index.js'),
  dutyW: read('miniprogram/pages/duty/index.wxml')
};

let failed = 0;
function check(cond, msg) {
  console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
  if (!cond) failed += 1;
}

/** 花括号配对取方法体（锚点由调用方保证唯一） */
function braceSlice(src, open) {
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') { depth -= 1; if (depth === 0) return src.slice(open + 1, i); }
  }
  return '';
}
function handlerBody(src, name) {
  const at = src.indexOf('\n  ' + name + ': {');
  if (at < 0) return '';
  const h = src.indexOf('handler: async (payload, ctx) => {', at);
  if (h < 0) return '';
  return braceSlice(src, src.indexOf('{', h));
}
function methodBody(src, name) {
  const at = src.indexOf('\n  ' + name + '(');
  if (at < 0) return '';
  return braceSlice(src, src.indexOf('{', at));
}
function swapBranch(src) {
  const start = src.indexOf('_openPicker(');
  const at = src.indexOf("if (mode === 'SWAP') {", start < 0 ? 0 : start);
  if (at < 0) return '';
  return braceSlice(src, src.indexOf('{', at));
}
function sheetBlock(src, show) {
  const i = src.indexOf('show="{{' + show + '}}"');
  return i < 0 ? '' : src.slice(i, src.indexOf('</bottom-sheet>', i));
}

const DUTY = handlerBody(SRC.sch, 'dutySwap');
const SPEECH = handlerBody(SRC.sch, 'speechSwap');
const MANUAL = swapBranch(SRC.manual);
const SPCH_PICK = swapBranch(SRC.speech);
const DUTY_EX = methodBody(SRC.dutyJ, 'onSpActionExchange');
const DUTY_PICK = methodBody(SRC.dutyJ, 'onSpExchangePick');
const DUTY_CLOSE = methodBody(SRC.dutyJ, 'onSpExchangeClose');
const DUTY_SHEET = sheetBlock(SRC.dutyW, 'spExchangeShow');

/* ---------------- 静态探针（对传入源码求值，供变异自证复用） ---------------- */
function probes(S) {
  return {
    anchorFound: !!S.DUTY && !!S.SPEECH && !!S.MANUAL && !!S.SPCH_PICK && !!S.DUTY_EX && !!S.DUTY_PICK,
    dutySame: /a\.session_id === b\.session_id && a\.week === b\.week/.test(S.DUTY),
    dutyConflict: /SELECT id FROM duty WHERE class_id = \?[\s\S]*session_id = \? AND week = \? AND member_id = \?/.test(S.DUTY)
      && /if \(conflicts\.length\)/.test(S.DUTY),
    dutySafe: !/DELETE FROM duty/.test(S.DUTY) && !/round_cursor|bumpCursor/.test(S.DUTY)
      && /duty_log/.test(S.DUTY) && /last_duty_at/.test(S.DUTY),
    speechSame: /a\.week === b\.week && a\.class_date === b\.class_date && a\.slot === b\.slot/.test(S.SPEECH),
    speechTargetRead: (S.SPEECH.match(/SELECT id, status FROM speech WHERE class_id = \?/g) || []).length === 2,
    speechGuard: /aReuse && aReuse\.status !== 'SWAPPED_OUT'/.test(S.SPEECH)
      && /bReuse && bReuse\.status !== 'SWAPPED_OUT'/.test(S.SPEECH),
    speechReuse: /UPDATE speech SET status = 'PENDING', source = 'MANUAL', scope = \?/.test(S.SPEECH)
      && /UPDATE speech SET status = 'SWAPPED_OUT' WHERE id = \?/.test(S.SPEECH)
      && /\[a\.scope, aReuse\.id, classId\]/.test(S.SPEECH)
      && /\[b\.scope, bReuse\.id, classId\]/.test(S.SPEECH),
    speechSafe: !/DELETE FROM speech/.test(S.SPEECH)
      && !/speech_cursor|base_cursors|saveSpeechCursors/.test(S.SPEECH),
    manualRaw: /this\.data\.daysRaw \|\| \[\]/.test(S.MANUAL) && !/this\.data\.days \|\| \[\]/.test(S.MANUAL),
    manualSkip: /selfMemberId/.test(S.MANUAL) && /d\.date === date && s\.sessionId === sessionId/.test(S.MANUAL),
    manualWhere: /util\.weekdayCn\(d\.weekday\)/.test(S.MANUAL),
    speechRaw: /this\.data\.daysRaw \|\| \[\]/.test(S.SPCH_PICK) && !/this\.data\.days \|\| \[\]/.test(S.SPCH_PICK),
    speechSkip: /selfMemberId/.test(S.SPCH_PICK) && /d\.date === date && s\.sessionId === sessionId/.test(S.SPCH_PICK),
    speechWhere: /util\.weekdayCn\(util\.weekdayOfNum\(d\.date\)\)/.test(S.SPCH_PICK),
    dutySlot: /slot === 'am' \? '上午' : '下午'/.test(S.DUTY_EX) && !/slot === 'AM'/.test(S.DUTY_EX),
    dutyFilter: /selfMemberId/.test(S.DUTY_EX) && /d\.date === selfDate && slot === selfSlot/.test(S.DUTY_EX),
    dutyBusy: /if \(this\._spExchangeBusy\) return;/.test(S.DUTY_PICK)
      && /this\._spExchangeBusy = false;/.test(S.DUTY_CLOSE)
      && (S.DUTY_PICK.match(/this\._spExchangeBusy = false;/g) || []).length >= 2,
    dutyTabbar: /tabbar="\{\{true\}\}"/.test(S.DUTY_SHEET)
  };
}

/* ---------------- mock DB：真实唯一键约束（含 status 占位行） ---------------- */
class BizError extends Error {
  constructor(code, msg) { super(msg); this.code = code; this.errMsg = msg; }
}
const guard = { classIdOf: () => 7 };
const NOT_TEST = () => '1 = 1';
const quietConsole = { log: () => {} };
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

function makeDb(seed, opts) {
  opts = opts || {};
  const state = {
    duty: (seed.duty || []).map(r => Object.assign({}, r)),
    speech: (seed.speech || []).map(r => Object.assign({}, r)),
    logs: [], deletes: 0, commits: 0, rollbacks: 0
  };
  const dup = (name) => { const e = new Error('ER_DUP_ENTRY: ' + name); e.code = 'ER_DUP_ENTRY'; throw e; };
  const kSpeech = r => [r.class_id, r.week, r.class_date, r.slot, r.member_id].join('|');
  const kDuty = r => [r.class_id, r.session_id, r.week, r.member_id].join('|');
  const groupOf = (id) => (opts.groups && opts.groups[id]) || 'ALL';

  const query = async (sql, p) => {
    p = p || [];
    /* ---- duty ---- */
    if (/FROM duty d JOIN session s/.test(sql)) {
      return [state.duty.filter(r => (r.id === p[0] || r.id === p[1]) && r.class_id === p[2]
        && ['PENDING', 'ONGOING', 'EXPIRED'].indexOf(r.status) >= 0)
        .map(r => Object.assign({}, r, { group_scope: groupOf(r.member_id) }))];
    }
    if (/FROM duty WHERE class_id = \?[\s\S]*session_id = \?/.test(sql)) {
      return [state.duty.filter(r => r.class_id === p[0]
        && ((r.session_id === p[1] && r.week === p[2] && r.member_id === p[3])
          || (r.session_id === p[4] && r.week === p[5] && r.member_id === p[6])))
        .map(r => ({ id: r.id }))];
    }
    if (/^SELECT group_tag FROM member WHERE id = \?/.test(sql)) return [[{ group_tag: groupOf(p[0]) }]];
    if (/^UPDATE duty SET member_id = \?/.test(sql)) {
      const row = state.duty.filter(r => r.id === p[1] && r.class_id === p[2])[0];
      if (!row) return [{}];
      const probe = Object.assign({}, row, { member_id: p[0] });
      if (state.duty.some(r => r.id !== row.id && kDuty(r) === kDuty(probe))) dup('uq_duty');
      row.member_id = p[0];
      return [{}];
    }
    if (/^UPDATE member SET last_duty_at = \?/.test(sql)) return [{}];
    if (/^INSERT INTO duty_log/.test(sql)) { state.logs.push(p); return [{}]; }
    /* ---- speech ---- */
    if (/FROM speech sp LEFT JOIN member m/.test(sql)) {
      return [state.speech.filter(r => (r.id === p[0] || r.id === p[1]) && r.class_id === p[2]
        && r.status !== 'SWAPPED_OUT')
        .map(r => Object.assign({}, r, { group_tag: groupOf(r.member_id) }))];
    }
    if (/^SELECT id, status FROM speech WHERE class_id = \?/.test(sql)) {
      return [state.speech.filter(r => r.class_id === p[0] && r.week === p[1]
        && r.class_date === p[2] && r.slot === p[3] && r.member_id === p[4])
        .map(r => ({ id: r.id, status: r.status }))];
    }
    if (/^SELECT id, group_tag FROM member WHERE id = \?/.test(sql)) {
      return [p[0] > 0 ? [{ id: p[0], group_tag: groupOf(p[0]) }] : []];
    }
    if (/^UPDATE speech SET status = 'SWAPPED_OUT' WHERE id = \?/.test(sql)) {
      state.speech.filter(r => r.id === p[0]).forEach(r => { r.status = 'SWAPPED_OUT'; });
      return [{}];
    }
    if (/^UPDATE speech SET status = 'PENDING', source = 'MANUAL'/.test(sql)) {
      state.speech.filter(r => r.id === p[1] && r.class_id === p[2]).forEach(r => {
        r.status = 'PENDING'; r.source = 'MANUAL'; r.scope = p[0];
      });
      return [{}];
    }
    if (/^UPDATE speech SET member_id = \?/.test(sql)) {
      const row = state.speech.filter(r => r.id === p[1] && r.class_id === p[2])[0];
      if (!row) return [{}];
      const probe = Object.assign({}, row, { member_id: p[0] });
      if (state.speech.some(r => r.id !== row.id && kSpeech(r) === kSpeech(probe))) dup('uq_speech');
      row.member_id = p[0];
      return [{}];
    }
    if (/DELETE FROM/.test(sql)) { state.deletes += 1; return [{}]; }
    return [[]];
  };
  const conn = {
    query,
    beginTransaction: async () => {},
    commit: async () => {
      if (opts.failCommit) throw new Error('mock commit failure');
      state.commits += 1;
    },
    rollback: async () => { state.rollbacks += 1; },
    release: async () => {}
  };
  return { state, query, conn };
}

async function run(body, kind, seed, opts) {
  const db = makeDb(seed, opts);
  const fn = new AsyncFunction('payload', 'ctx', 'BizError', 'guard', 'NOT_TEST', 'getPool', 'console', body);
  const payload = kind === 'duty' ? { dutyIdA: 1, dutyIdB: 2 } : { idA: 1, idB: 2 };
  let err = null;
  try {
    await fn(payload, { member: { id: 1 } }, BizError, guard, NOT_TEST,
      () => ({ getConnection: async () => db.conn }), quietConsole);
  } catch (e) { err = e; }
  return { err, state: db.state };
}

const sp = (id, day, slot, member, status, scope) => ({
  id, class_id: 7, week: 12, class_date: day, slot, member_id: member,
  scope: scope || 'ALL', source: 'AUTO', status: status || 'PENDING'
});
const du = (id, session, week, member, day) => ({
  id, class_id: 7, session_id: session, week, member_id: member,
  class_date: day, status: 'PENDING'
});
const speechSeed = () => ({ speech: [sp(1, '2026-12-07', 'AM', 11), sp(2, '2026-12-08', 'PM', 22)] });
const dutySeed = () => ({ duty: [du(1, 5, 12, 11, '2026-12-07'), du(2, 6, 12, 22, '2026-12-08')] });

async function replay() {
  const out = {};
  /* speech ① 不同场次正常对调 */
  const a = await run(SPEECH, 'speech', speechSeed());
  out.speechNormal = !a.err && a.state.commits === 1 && a.state.deletes === 0
    && a.state.speech.some(r => r.id === 1 && r.member_id === 22)
    && a.state.speech.some(r => r.id === 2 && r.member_id === 11);
  /* speech ② 同场次 → 友好 41007 */
  const same = speechSeed();
  same.speech[1].class_date = '2026-12-07'; same.speech[1].slot = 'AM';
  const b = await run(SPEECH, 'speech', same);
  out.speechSame = b.err && b.err.code === 41007 && b.state.commits === 0;
  /* speech ③ 目标场已有对方有效行 → 友好 41007，不覆盖 */
  const dupSeed = speechSeed();
  dupSeed.speech.push(sp(3, '2026-12-07', 'AM', 22));
  const c = await run(SPEECH, 'speech', dupSeed);
  out.speechValidDup = c.err && c.err.code === 41007 && c.state.commits === 0
    && c.state.speech.filter(r => r.id === 3)[0].status === 'PENDING';
  /* speech ④ 单侧历史占位行 → 就地复活，不删行/不 INSERT */
  const hist = speechSeed();
  hist.speech.push(sp(3, '2026-12-07', 'AM', 22, 'SWAPPED_OUT'));
  const d = await run(SPEECH, 'speech', hist);
  out.speechOneSide = !d.err && d.state.commits === 1 && d.state.deletes === 0
    && d.state.speech.some(r => r.id === 1 && r.status === 'SWAPPED_OUT')
    && d.state.speech.some(r => r.id === 3 && r.member_id === 22 && r.status === 'PENDING' && r.source === 'MANUAL' && r.scope === 'ALL')
    && d.state.speech.some(r => r.id === 2 && r.member_id === 11);
  /* speech ⑤ 两侧历史占位行 → 两侧都复活，无 member_id 更新 */
  const both = speechSeed();
  both.speech.push(sp(3, '2026-12-07', 'AM', 22, 'SWAPPED_OUT'));
  both.speech.push(sp(4, '2026-12-08', 'PM', 11, 'SWAPPED_OUT'));
  const e = await run(SPEECH, 'speech', both);
  out.speechBothSides = !e.err && e.state.commits === 1 && e.state.deletes === 0
    && e.state.speech.filter(r => r.status === 'PENDING').length === 2
    && e.state.speech.some(r => r.id === 3 && r.member_id === 22)
    && e.state.speech.some(r => r.id === 4 && r.member_id === 11);
  /* speech ⑥ commit 抛错 → rollback 一次 */
  const f = await run(SPEECH, 'speech', speechSeed(), { failCommit: true });
  out.speechRollback = !!f.err && f.state.rollbacks === 1;
  /* duty ① 正常对调 + 两条 SWAP 日志 */
  const g = await run(DUTY, 'duty', dutySeed());
  out.dutyNormal = !g.err && g.state.commits === 1 && g.state.logs.length === 2
    && g.state.duty.some(r => r.id === 1 && r.member_id === 22)
    && g.state.duty.some(r => r.id === 2 && r.member_id === 11);
  /* duty ② 同课次同周 → 友好 41001 */
  const ds = dutySeed();
  ds.duty[1].session_id = 5;
  const h = await run(DUTY, 'duty', ds);
  out.dutySame = h.err && h.err.code === 41001 && h.state.commits === 0;
  /* duty ③ 目标课次同周已有对方行 → 友好 41001 */
  const dc = dutySeed();
  dc.duty.push(du(3, 5, 12, 22, '2026-12-07'));
  const i = await run(DUTY, 'duty', dc);
  out.dutyConflict = i.err && i.err.code === 41001 && i.state.commits === 0
    && i.state.duty.filter(r => r.id === 3)[0].member_id === 22;
  /* duty ④ commit 抛错 → rollback */
  const j = await run(DUTY, 'duty', dutySeed(), { failCommit: true });
  out.dutyRollback = !!j.err && j.state.rollbacks === 1;
  return out;
}

/** 退回旧写法：去掉友好预检 + 去掉历史行复活，只留三阶段 UPDATE member_id */
function toOldStyle(body) {
  return body
    .replace("if (aReuse && aReuse.status !== 'SWAPPED_OUT') {", 'if (false) {')
    .replace("if (bReuse && bReuse.status !== 'SWAPPED_OUT') {", 'if (false) {')
    .replace(/if \(aReuse\) \{[\s\S]*?\n        \}/, '')
    .replace(/if \(bReuse\) \{[\s\S]*?\n        \}/, '')
    .replace(/if \(!aReuse && !bReuse\) \{[\s\S]*?\n        \} else if \(!aReuse\) \{[\s\S]*?\n        \} else if \(!bReuse\) \{[\s\S]*?\n        \}/,
      "const tmpMember = -idA;\n        await conn.query('UPDATE speech SET member_id = ? WHERE id = ? AND class_id = ?', [tmpMember, idA, classId]);\n        await conn.query('UPDATE speech SET member_id = ? WHERE id = ? AND class_id = ?', [a.member_id, idB, classId]);\n        await conn.query('UPDATE speech SET member_id = ? WHERE id = ? AND class_id = ?', [b.member_id, idA, classId]);");
}

async function replayMutations() {
  const out = {};
  /* 退回旧写法 + 目标场已有对方有效行 → 两阶段 UPDATE 必撞唯一键（模拟 500） */
  const noGuard = toOldStyle(SPEECH);
  const dupSeed = speechSeed();
  dupSeed.speech.push(sp(3, '2026-12-07', 'AM', 22));
  const a = await run(noGuard, 'speech', dupSeed);
  out.speechGuard = a.err && a.err.code === 'ER_DUP_ENTRY' && a.state.commits === 0;
  /* 退回旧写法 + 目标场只有历史占位行 → 历史行仍占键，必撞 500 */
  const noReuse = toOldStyle(SPEECH);
  const hist = speechSeed();
  hist.speech.push(sp(3, '2026-12-07', 'AM', 22, 'SWAPPED_OUT'));
  const b = await run(noReuse, 'speech', hist);
  out.speechReuse = b.err && b.err.code === 'ER_DUP_ENTRY' && b.state.commits === 0;
  /* duty 去掉目标预检 → 撞 uq_duty 500 */
  const noDutyGuard = DUTY.replace('if (conflicts.length) throw', 'if (false) throw');
  const dc = dutySeed();
  dc.duty.push(du(3, 5, 12, 22, '2026-12-07'));
  const c = await run(noDutyGuard, 'duty', dc);
  out.dutyGuard = c.err && c.err.code === 'ER_DUP_ENTRY' && c.state.commits === 0;
  return out;
}

(async () => {
  const S = probes({ DUTY, SPEECH, MANUAL, SPCH_PICK, DUTY_EX, DUTY_PICK, DUTY_CLOSE, DUTY_SHEET });
  const R = await replay();
  const M = await replayMutations();

  console.log('── ① 静态契约');
  check(S.anchorFound, '两个后端 handler 与四处前端方法体都能定位');
  check(S.dutySame, 'dutySwap 拦截同课次同周互换');
  check(S.dutyConflict, 'dutySwap 预检目标课次同周对方行（含历史占位行）');
  check(S.dutySafe, 'dutySwap 不删数据/不动游标，保留 SWAP 日志与 last_duty_at');
  check(S.speechSame, 'speechSwap 拦截同场次互换');
  check(S.speechTargetRead && S.speechGuard, 'speechSwap 双侧预检目标行（含历史）且有效行友好拒绝');
  check(S.speechReuse, 'speechSwap 历史占位行就地复活为 MANUAL/PENDING 并同步当场次 scope');
  check(S.speechSafe, 'speechSwap 不删任何行、不动游标/发布态');
  check(S.manualRaw && S.manualWhere, 'manual SWAP 候选取全量 daysRaw 且 weekday 现算');
  check(S.manualSkip, 'manual SWAP 先跳过当前课次与本人');
  check(S.speechRaw && S.speechWhere, 'speech SWAP 与 manual 严格同构（全量 daysRaw + weekday 现算）');
  check(S.speechSkip, 'speech SWAP 先跳过当前场次与本人');
  check(S.dutySlot, 'duty 对调文案按小写 am/pm 判断上午下午');
  check(S.dutyFilter, 'duty 对调候选过滤同场次他人与本人跨场次');
  check(S.dutyBusy, 'duty 对调连点防重入且 close/then/catch 三处复位');
  check(S.dutyTabbar, 'duty 对调弹层已给悬浮 TabBar 让位');

  console.log('\n── ② 本地行为回放（真实 handler 体 + 强制唯一键的 mock DB）');
  check(R.speechNormal, '不同场次正常对调：两条 member_id 互换、无 500');
  check(R.speechSame, '同场次对调：41007 友好提示，不提交');
  check(R.speechValidDup, '目标场已有对方有效行：41007 友好提示，不覆盖他人');
  check(R.speechOneSide, '单侧历史占位行：原行换出+历史行复活，不删行/不新增');
  check(R.speechBothSides, '两侧历史占位行：两侧都复活，无撞键');
  check(R.speechRollback, 'commit 异常：事务回滚一次，不留半途数据');
  check(R.dutyNormal, '值日正常对调：member_id 互换 + 两条 SWAP 日志');
  check(R.dutySame, '同课次同周对调：41001 友好提示，不提交');
  check(R.dutyConflict, '目标课次同周已有对方行：41001 友好提示，不覆盖');
  check(R.dutyRollback, '值日 commit 异常：事务回滚一次');

  console.log('\n── ③ 变异自证（改坏判据 → 必须翻红）');
  const MUT = [
    { name: 'dutySwap 删掉同课次同周拦截', probe: 'dutySame', src: 'DUTY',
      apply: (s) => s.replace('if (a.session_id === b.session_id && a.week === b.week) {', 'if (false) {') },
    { name: 'dutySwap 删掉目标课次预检', probe: 'dutyConflict', src: 'DUTY',
      apply: (s) => s.replace('if (conflicts.length) throw', 'if (false) throw') },
    { name: 'speechSwap 删掉同场次拦截', probe: 'speechSame', src: 'SPEECH',
      apply: (s) => s.replace('if (a.week === b.week && a.class_date === b.class_date && a.slot === b.slot) {', 'if (false) {') },
    { name: 'speechSwap 删掉目标有效行预检', probe: 'speechGuard', src: 'SPEECH',
      apply: (s) => s.replace("if (aReuse && aReuse.status !== 'SWAPPED_OUT') {", 'if (false) {')
        .replace("if (bReuse && bReuse.status !== 'SWAPPED_OUT') {", 'if (false) {') },
    { name: 'speechSwap 历史行不复活', probe: 'speechReuse', src: 'SPEECH',
      apply: (s) => s.split("source = 'MANUAL'").join("source = 'AUTO'") },
    { name: 'manual 候选退回展示态 days', probe: 'manualRaw', src: 'MANUAL',
      apply: (s) => s.replace('this.data.daysRaw || []', 'this.data.days || []') },
    { name: 'speech 候选退回展示态 days', probe: 'speechRaw', src: 'SPCH_PICK',
      apply: (s) => s.replace('this.data.daysRaw || []', 'this.data.days || []') },
    { name: 'duty 文案退回大写 AM', probe: 'dutySlot', src: 'DUTY_EX',
      apply: (s) => s.replace("slot === 'am' ? '上午' : '下午'", "slot === 'AM' ? '上午' : '下午'") },
    { name: 'duty 去掉连点守卫', probe: 'dutyBusy', src: 'DUTY_PICK',
      apply: (s) => s.replace('if (this._spExchangeBusy) return;', '') },
    { name: 'duty 弹层退回不让位 TabBar', probe: 'dutyTabbar', src: 'DUTY_SHEET',
      apply: (s) => s.replace('tabbar="{{true}}"', 'tabbar="{{false}}"') }
  ];
  const BASE = { DUTY, SPEECH, MANUAL, SPCH_PICK, DUTY_EX, DUTY_PICK, DUTY_CLOSE, DUTY_SHEET };
  MUT.forEach((mu) => {
    const next = Object.assign({}, BASE);
    next[mu.src] = mu.apply(BASE[mu.src]);
    if (next[mu.src] === BASE[mu.src]) { check(false, '变异「' + mu.name + '」锚点没命中'); return; }
    const p = probes(next);
    check(p[mu.probe] === false, '变异被抓：' + mu.name);
  });

  console.log('\n── ④ 变异自证（行为回放：旧写法必 reproduce 500）');
  check(M.speechGuard, '去掉 speechSwap 预检 → 模拟线上撞唯一键 500');
  check(M.speechReuse, '历史行不复活 → 模拟线上撞唯一键 500');
  check(M.dutyGuard, '去掉 dutySwap 预检 → 模拟线上撞唯一键 500');

  console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 双向对调冲突门禁全部通过'));
  process.exit(failed ? 1 : 0);
})();
