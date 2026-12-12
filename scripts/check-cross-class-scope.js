#!/usr/bin/env node
/**
 * 门禁：跨班越权隔离（2026-12-09 每日巡检本地修复）
 * ------------------------------------------------------------------
 * 守两处后端硬闸，防「前端藏入口但后端放行」的越权：
 *   ① schedule.reassignUndo：duty_reassign 表无 class_id 列，必须按 rec.duty_id
 *      查出的 duty.class_id 做归属校验；超管放行（admin-web 票据桥接 / 超管切班），
 *      非超管生活委员只可还原本班，校验在任何 UPDATE 之前。
 *   ② class detail/create/update/delete/randomToken：非超管辅导员只可操作
 *      staff_class 管辖集合内的班级；create 补插映射时列名必须是 staff_id，
 *      且必须保底同步原主班，避免「新建一班反丢原主班权」（M5 状态语义漂移）。
 *
 * 判据 = 静态结构（剥注释后锁实现） + 真实 handler 体 mock DB 行为回放
 *      + 逐项变异自证（坏一处必翻红，M2 假绿防线）。
 * 用法：node scripts/check-cross-class-scope.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const SRC = {
  sch: read('cloudfunctions/schedule/index.js'),
  cls: read('cloudfunctions/class/index.js')
};

let failed = 0;
function check(cond, msg) {
  console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
  if (!cond) failed += 1;
}
function stripJs(s) { return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''); }
function bodyFromOpen(src, open) {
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
  return bodyFromOpen(src, src.indexOf('{', h));
}
function helperBody(src) {
  const sig = 'async function requireManagedClass(pool, me, cid) {';
  const at = src.indexOf(sig);
  return at < 0 ? '' : bodyFromOpen(src, src.indexOf('{', at));
}

function judge(S) {
  const sch = stripJs(S.sch);
  const cls = stripJs(S.cls);
  const undo = handlerBody(sch, 'reassignUndo');
  const detail = handlerBody(cls, 'detail');
  const update = handlerBody(cls, 'update');
  const del = handlerBody(cls, 'delete');
  const token = handlerBody(cls, 'randomToken');
  const create = handlerBody(cls, 'create');
  const helper = helperBody(cls);
  const superAt = undo.indexOf('guard.isSuper(ctx.member || ctx.realMember)');
  const classAt = undo.indexOf('Number(duty.class_id) !== Number(guard.classIdOf(ctx))');
  const writeAt = undo.indexOf('UPDATE duty SET member_id');
  return {
    undoSuper: superAt >= 0 && /BizError\(40003, '无权操作其他班级值日'\)/.test(undo),
    undoClassCheck: classAt >= 0,
    undoBeforeWrite: superAt >= 0 && writeAt >= 0 && superAt < writeAt && classAt < writeAt,
    undoBothPaths: /reassignId/.test(undo) && /duty_id = \?/.test(undo),
    helper: /guard\.isSuper\(me\)/.test(helper) && /guard\.isCounselor\(me\)/.test(helper)
      && /guard\.staffClassIds\(pool, me\)/.test(helper)
      && /BizError\(40003, '无权操作非管辖班级'\)/.test(helper),
    detailCall: /requireManagedClass\(pool, me, cid\)/.test(detail),
    // 2026-12-10：管辖硬闸必须只在辅导员分支调用，普通成员查本班不得被 40003
    detailScopedCall: (() => {
      const g = detail.indexOf('guard.isCounselor(me) && !guard.isSuper(me)');
      const c = detail.indexOf('await requireManagedClass(pool, me, cid)');
      return g >= 0 && c > g && c - g < 140;
    })(),
    updateCall: /requireManagedClass\(pool, me, cid\)/.test(update),
    deleteCall: /requireManagedClass\(pool, me, cid\)/.test(del),
    tokenCall: /requireManagedClass\(pool, me, cid\)/.test(token),
    createColumn: /INSERT IGNORE INTO staff_class \(staff_id, class_id\)/.test(create)
      && !/INSERT IGNORE INTO staff_class \(member_id/.test(create),
    createMainFallback: /Number\(me\.class_id\) \|\| 0/.test(create) && /bindIds\.push\(main\)/.test(create),
    // 2026-12-10：每个 (?, ?) 必须对应一对 [me.id, classId]，不能只拼一个 me.id
    createPairedParams: /bindIds\.reduce\(\(acc, id\) => acc\.concat\(\[me\.id, id\]\), \[\]\)/.test(create)
  };
}

/* ---------------- ① 静态结构 ---------------- */
console.log('── ① 后端跨班硬闸的结构判据（剥注释后锁实现）');
const R = judge(SRC);
check(R.undoSuper && R.undoClassCheck && R.undoBothPaths,
  'reassignUndo：超管放行 + 按 duty.class_id 校验 + 覆盖 reassignId/dutyId 两条入口');
check(R.undoBeforeWrite, 'reassignUndo：归属校验早于任何 UPDATE（拒绝时零写入）');
check(R.helper, 'class：单一 helper 统一做超管放行 / 辅导员 staffClassIds 校验');
check(R.detailCall && R.updateCall && R.deleteCall && R.tokenCall,
  'class：detail / update / delete / randomToken 四处都调用管辖硬闸');
check(R.detailScopedCall,
  'class.detail：管辖硬闸仅在辅导员分支调用，普通成员查本班直接放行');
check(R.createColumn && R.createMainFallback && R.createPairedParams,
  'class.create：staff_class 列 staff_id + 保底原主班 + 实参按 (staff_id, class_id) 成对传入');

/* ---------------- ② handler 体行为回放 ---------------- */
class BizError extends Error {
  constructor(code, msg) { super(msg); this.code = code; this.errMsg = msg; }
}
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
function makeFn(body, params) { return new AsyncFunction(...params, body); }
const quiet = { log() {}, error() {} };
async function expectCode(fn, code) {
  try { await fn(); return false; } catch (e) { return e.code === code; }
}

/* ②-1 schedule.reassignUndo */
const undoBody = handlerBody(SRC.sch, 'reassignUndo');
function makeUndoDb() {
  const state = {
    recs: [{ id: 5, duty_id: 100, to_member: 22, from_member: 11, undone: 0 }],
    duties: [{ id: 100, class_id: 9, member_id: 22 }],
    writes: 0
  };
  const query = (sql, p) => {
    p = p || [];
    if (/^SELECT \* FROM duty_reassign WHERE id = \?/.test(sql)) return [state.recs.filter(r => r.id === p[0])];
    if (/^SELECT \* FROM duty_reassign WHERE duty_id = \?/.test(sql)) return [state.recs.filter(r => r.duty_id === p[0] && r.undone === 0)];
    if (/^SELECT \* FROM duty WHERE id = \?/.test(sql)) return [state.duties.filter(d => d.id === p[0])];
    if (/^UPDATE duty SET member_id/.test(sql)) { state.writes += 1; return [{}]; }
    if (/^INSERT INTO duty_log/.test(sql)) return [{}];
    if (/^UPDATE duty_reassign SET undone/.test(sql)) return [{}];
    return [[]];
  };
  return { state, query };
}
function undoGuardOf(me) {
  return {
    isSuper: m => !!(m && m.role === 'ADMIN' && m.is_super === 1),
    classIdOf: c => Number((c && (c.member || c.realMember) || {}).class_id) || 1
  };
}
function runUndo(db, me, payload) {
  const ctx = { member: me };
  return makeFn(undoBody, ['payload', 'ctx', 'BizError', 'guard', 'getPool', 'week', 'console'])(
    payload, ctx, BizError, undoGuardOf(me), () => db, { nowStamp: () => '2026-12-09 10:00:00' }, quiet);
}
const superMe = { id: 1, role: 'ADMIN', is_super: 1, class_id: 1 };
const ownMe = { id: 2, role: 'ADMIN', is_super: 0, class_id: 9, position: '生活委员' };
const otherMe = { id: 3, role: 'ADMIN', is_super: 0, class_id: 3, position: '生活委员' };

console.log('\n── ② reassignUndo 行为回放（真实 handler 体 + mock DB）');
(async () => {
  const a = makeUndoDb();
  await runUndo(a, superMe, { reassignId: 5 });
  check(a.state.writes === 1, '超管跨班还原他班值日：放行');
  const b = makeUndoDb();
  await runUndo(b, ownMe, { reassignId: 5 });
  check(b.state.writes === 1, '非超管还原本班值日：放行');
  const c = makeUndoDb();
  const cReject = await expectCode(() => runUndo(c, otherMe, { reassignId: 5 }), 40003);
  check(cReject && c.state.writes === 0, '非超管伪造他班 reassignId：40003 且零写入');
  const d = makeUndoDb();
  const dReject = await expectCode(() => runUndo(d, otherMe, { dutyId: 100 }), 40003);
  check(dReject && d.state.writes === 0, '非超管伪造他班 dutyId：40003 且零写入');

  /* ②-2 class 路由 */
  const helper = helperBody(SRC.cls);
  const routes = {
    detail: handlerBody(SRC.cls, 'detail'),
    update: handlerBody(SRC.cls, 'update'),
    delete: handlerBody(SRC.cls, 'delete'),
    randomToken: handlerBody(SRC.cls, 'randomToken'),
    create: handlerBody(SRC.cls, 'create')
  };
  function guardOf(me, staffIds) {
    return {
      isSuper: m => !!(m && m.role === 'ADMIN' && m.is_super === 1),
      isCounselor: m => !!(m && m.group_tag === 'X'),
      classIdOf: c => {
        const m = (c && (c.member || c.realMember)) || {};
        return m.group_tag === 'X' ? (Number(m.class_id) || 0) : (Number(m.class_id) || 1);
      },
      isDemoMember: async () => false,
      staffClassIds: async () => staffIds
    };
  }
  function makeClassDb() {
    const state = {
      classes: [{ id: 3, name: '三班' }, { id: 7, name: '七班' }, { id: 9, name: '九班' }],
      nextId: 20, writes: 0, staffInserts: []
    };
    const query = (sql, p) => {
      p = p || [];
      if (/^SELECT \* FROM `class` WHERE id = \? LIMIT 1$/.test(sql)) return [state.classes.filter(r => r.id === p[0])];
      if (/^SELECT COUNT\(\*\) AS c FROM member/.test(sql)) return [[{ c: 0 }]];
      if (/^SELECT id FROM `class` WHERE name = \?/.test(sql)) return [[]];
      if (/^INSERT INTO `class`/.test(sql)) {
        const id = state.nextId; state.nextId += 1;
        state.classes.push({ id, name: p[0] });
        return [{ insertId: id }];
      }
      if (/^INSERT IGNORE INTO staff_class/.test(sql)) {
        // 2026-12-10：mysql2 实参个数必须等于占位符个数，错位会抛 Bind parameters 500
        const holes = (sql.match(/\?/g) || []).length;
        if (holes !== p.length) throw new Error('staff_class 占位符 ' + holes + ' ≠ 实参 ' + p.length);
        state.staffInserts.push(p.slice()); return [{}];
      }
      if (/^UPDATE `class` SET/.test(sql)) { state.writes += 1; return [{}]; }
      if (/^DELETE FROM `class`/.test(sql)) { state.writes += 1; return [{}]; }
      return [[]];
    };
    return { state, query };
  }
  function runRoute(name, db, me, payload, staffIds) {
    const ctx = { member: me };
    const g = guardOf(me, staffIds);
    const scoped = makeFn(helper, ['pool', 'me', 'cid', 'guard', 'BizError']);
    const fn = makeFn(routes[name], ['payload', 'ctx', 'BizError', 'guard', 'getPool',
      'requireManagedClass', 'maskRow', 'NOT_TEST', 'nextJoinToken', 'nextInviteCode', 'DEFAULT_PERIODS']);
    return fn(payload, ctx, BizError, g, () => db,
      (pool, m, cid) => scoped(pool, m, cid, g, BizError),
      r => r, () => '1 = 1', async () => '123456', async () => 'CLS26A99', []);
  }
  const coun = { id: 72, role: 'ADMIN', is_super: 0, group_tag: 'X', class_id: 0 };
  const sup = { id: 1, role: 'ADMIN', is_super: 1, group_tag: 'X', class_id: 1 };
  const staffIds = [3, 9];

  console.log('\n── ③ class 路由行为回放（真实 handler 体 + mock DB）');
  const e1 = makeClassDb();
  await runRoute('detail', e1, coun, { classId: 9 }, staffIds);
  check(true, '辅导员查看详情：管辖内班级 9 → 放行');
  const e2 = makeClassDb();
  const e2Rej = await expectCode(() => runRoute('detail', e2, coun, { classId: 7 }, staffIds), 40003);
  check(e2Rej, '辅导员查看详情：非管辖班级 7 → 40003');
  const e3 = makeClassDb();
  check(await expectCode(() => runRoute('update', e3, coun, { classId: 7, name: '改名' }, staffIds), 40003)
    && e3.state.writes === 0, '辅导员改名：非管辖班级 → 40003 且零写入');
  const e4 = makeClassDb();
  check(await expectCode(() => runRoute('delete', e4, coun, { classId: 7 }, staffIds), 40003)
    && e4.state.writes === 0, '辅导员删班：非管辖班级 → 40003 且零写入');
  const e5 = makeClassDb();
  check(await expectCode(() => runRoute('randomToken', e5, coun, { classId: 7 }, staffIds), 40003)
    && e5.state.writes === 0, '辅导员重置口令：非管辖班级 → 40003 且零写入');
  const e6 = makeClassDb();
  await runRoute('detail', e6, sup, { classId: 7 }, [1]);
  check(true, '超管查看详情：非管辖班级 7 → 放行（票据桥接 / 切班不被锁死）');
  const e7 = makeClassDb();
  const legacy = { id: 72, role: 'ADMIN', is_super: 0, group_tag: 'X', class_id: 3 };
  await runRoute('create', e7, legacy, { name: '新班', termStart: '2026-09-01', totalWeeks: 16 }, []);
  const ins = e7.state.staffInserts[0] || [];
  check(ins.indexOf(20) >= 0 && ins.indexOf(3) >= 0,
    '辅导员建班：新班 20 与原主班 3 同时写入 staff_class（列 staff_id）');
  check(ins.length === 4 && ins[0] === 72 && ins[1] === 20 && ins[2] === 72 && ins[3] === 3,
    '辅导员建班：实参成对 [me.id(72), 新班(20), me.id(72), 原主班(3)]，占位符数一致');

  // 2026-12-10：普通学生 / 班委查本班放行、查他班 40003
  const normal = { id: 5, role: 'USER', is_super: 0, group_tag: 'A', class_id: 9 };
  const e8 = makeClassDb();
  let e8ok = true;
  try { await runRoute('detail', e8, normal, { classId: 9 }, []); } catch (e) { e8ok = false; }
  check(e8ok, '普通学生查本班详情：放行（不再被管辖硬闸误报 40003）');
  const e9 = makeClassDb();
  const e9Rej = await expectCode(() => runRoute('detail', e9, normal, { classId: 7 }, []), 40003);
  check(e9Rej, '普通学生查他班详情：40003（前置守卫仍拦）');
  const counOwn = { id: 72, role: 'ADMIN', is_super: 0, group_tag: 'X', class_id: 3 };
  const e10 = makeClassDb();
  let e10ok = true;
  try { await runRoute('detail', e10, counOwn, { classId: 3 }, [3, 9]); } catch (e) { e10ok = false; }
  check(e10ok, '班委查自己管辖内的本班详情：放行');

  /* ---------------- ④ 变异自证 ---------------- */
  console.log('\n── ④ 变异自证：坏一处必须翻红');
  const MUT = [
    { name: 'reassignUndo 去掉超管放行', probe: 'undoSuper', file: 'sch',
      apply: s => s.replace("      if (!guard.isSuper(ctx.member || ctx.realMember)\n        && Number(duty.class_id) !== Number(guard.classIdOf(ctx))) {",
        '      if (false) {') },
    { name: 'reassignUndo 去掉 class_id 校验', probe: 'undoClassCheck', file: 'sch',
      apply: s => s.replace('&& Number(duty.class_id) !== Number(guard.classIdOf(ctx))', '&& false') },
    { name: 'reassignUndo 校验挪到 UPDATE 之后', probe: 'undoBeforeWrite', file: 'sch',
      apply: s => s.replace("      if (!guard.isSuper(ctx.member || ctx.realMember)\n        && Number(duty.class_id) !== Number(guard.classIdOf(ctx))) {\n        throw new BizError(40003, '无权操作其他班级值日');\n      }\n", '') },
    { name: 'helper 去掉 staffClassIds 管辖校验', probe: 'helper', file: 'cls',
      apply: s => s.replace("  if (!guard.isCounselor(me)) throw new BizError(40003, '无权操作该班级');\n  const ids = await guard.staffClassIds(pool, me);",
        "  if (!guard.isCounselor(me)) throw new BizError(40003, '无权操作该班级');\n  const ids = [Number(cid)];") },
    { name: 'detail 漏掉管辖硬闸', probe: 'detailCall', file: 'cls',
      apply: s => s.replace('      if (guard.isCounselor(me) && !guard.isSuper(me)) {\n        await requireManagedClass(pool, me, cid);\n      }\n', '') },
    { name: 'detail 无条件调用管辖硬闸（普通成员被误伤）', probe: 'detailScopedCall', file: 'cls',
      apply: s => s.replace('      if (guard.isCounselor(me) && !guard.isSuper(me)) {\n        await requireManagedClass(pool, me, cid);\n      }',
        '      await requireManagedClass(pool, me, cid);') },
    { name: 'update 漏掉管辖硬闸', probe: 'updateCall', file: 'cls',
      apply: s => s.replace('      // 2026-12-09：辅导员只可改管辖班级（超管保留跨班；各字段超管专属校验不变）\n      await requireManagedClass(pool, me, cid);\n', '') },
    { name: 'delete 漏掉管辖硬闸', probe: 'deleteCall', file: 'cls',
      apply: s => s.replace('      // 2026-12-09：辅导员只可删管辖班级（超管保留跨班）\n      await requireManagedClass(pool, me, cid);\n', '') },
    { name: 'randomToken 漏掉管辖硬闸', probe: 'tokenCall', file: 'cls',
      apply: s => s.replace('      // 2026-12-09：辅导员只可重置管辖班级口令（超管保留跨班）\n      await requireManagedClass(pool, me, cid);\n', '') },
    { name: 'create 映射表列名错写 member_id', probe: 'createColumn', file: 'cls',
      apply: s => s.replace('INSERT IGNORE INTO staff_class (staff_id, class_id) VALUES ',
        'INSERT IGNORE INTO staff_class (member_id, class_id) VALUES ') },
    { name: 'create 不再保底同步原主班', probe: 'createMainFallback', file: 'cls',
      apply: s => s.replace('        if (main > 0 && main !== r.insertId) bindIds.push(main);\n', '') },
    { name: 'create 实参退回只拼一个 me.id（占位符错位）', probe: 'createPairedParams', file: 'cls',
      apply: s => s.replace('bindIds.reduce((acc, id) => acc.concat([me.id, id]), [])', '[me.id].concat(bindIds)') }
  ];
  MUT.forEach((mu) => {
    const next = mu.apply(SRC[mu.file]);
    if (next === SRC[mu.file]) { console.log('  ✗ 变异「' + mu.name + '」锚点没命中'); failed += 1; return; }
    const over = Object.assign({}, SRC);
    over[mu.file] = next;
    check(judge(over)[mu.probe] === false, '变异被抓：' + mu.name);
  });

  console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 跨班越权隔离门禁全部通过'));
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error('  ✗ 回放异常：' + (e && e.stack || e));
  process.exit(1);
});
