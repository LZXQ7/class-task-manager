#!/usr/bin/env node
/**
 * 确定性单测门禁：手动设置值日 A/B 组已排到学号后，「按序号轮转」必从新游标往后排，
 * 且同周重复生成幂等、不被旧周快照或上一周排班反推顶回（2026-12-23）。
 * =================================================================
 * 背景：setSlots 只改 class.round_cursor_a/b 不够 —— loadWeekCursors 的兜底链是
 *   ① 本周快照 → ② 上周快照 end → ③ inferStartFromPrevWeek 反推 → ④ 全局游标。
 * 旧周快照或上周排班存在时，①②③ 会把紧接的「按序号轮转」顶回旧进度。
 * 修复：setSlots 显式传游标时，事务内更新全局游标 + 清空全部按周快照 +
 *   插入 week=0 哨兵快照（start=end=新游标），复用 ② 命中新游标、③ 永不触发，
 *   首次生成写入该周真实快照后同周重排命中 ① 保持幂等。
 *
 * 本门禁直接以 vm 执行 setSlots 里的**真实游标事务代码**（不复制伪代码），
 * 配合内存 SQL conn 与 schedule-core 真实 loadWeekCursors / saveWeekCursors，
 * 做端到端回放 + 内存变异自证，离线秒级跑、不依赖生产库。
 * 退出码 0 = 过；非 0 = 有问题。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const SCH = fs.readFileSync(path.join(ROOT, 'cloudfunctions/schedule/index.js'), 'utf8');
const CORE = require(path.join(ROOT, 'cloudfunctions/common/schedule-core.js'));
const UI = fs.readFileSync(path.join(ROOT, 'miniprogram/pages/duty/index.js'), 'utf8');
const WXML = fs.readFileSync(path.join(ROOT, 'miniprogram/pages/duty/index.wxml'), 'utf8');

let failures = 0;
let passed = 0;
function assert(cond, msg) {
  if (cond) { console.log('  ✓ ' + msg); passed += 1; }
  else { console.log('  ✗ ' + msg); failures += 1; }
}

/* 从 setSlots 源码精确抽取游标准备 + 事务内游标写入段（唯一锚点） */
const A = SCH.indexOf('      const hasCursorA =');
const B = SCH.indexOf('        /* 关掉「18:10 打扫」开关前的原状态', A);
if (A < 0 || B < 0) {
  console.log('  ✗ 无法定位 setSlots 游标事务代码块');
  process.exit(1);
}
const CURSOR_SEG = SCH.slice(A, B);

/** 构造内存 conn：仅实现游标事务与 loadWeekCursors 用到的 SQL */
function memConn(state) {
  const rows = () => state.snapshots;
  return {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: async () => {},
    async query(sql, args) {
      const a = args || [];
      if (/SELECT round_cursor_a, round_cursor_b FROM `class`/.test(sql)) {
        return [[{ round_cursor_a: state.classA, round_cursor_b: state.classB }]];
      }
      if (/UPDATE `class` SET round_cursor_a = \?, round_cursor_b = \?/.test(sql)) {
        state.classA = Number(a[0]) || 0;
        state.classB = Number(a[1]) || 0;
        return [[]];
      }
      if (/DELETE FROM duty_week_cursor WHERE class_id = \?$/.test(sql.trim())) {
        state.snapshots = [];
        return [[]];
      }
      if (/INSERT INTO duty_week_cursor/.test(sql)) {
        /* 哨兵 SQL：VALUES (?, 0, ?, ?, ?, ?)，week 为字面量（从 SQL 解析，供变异自证），
         * 参数 5 项 = [classId, curA, curB, curA, curB] */
        const wm = /VALUES \(\?, (\d+),/.exec(sql);
        rows().push({
          class_id: Number(a[0]), week: wm ? Number(wm[1]) : 0,
          start_a: Number(a[1]), start_b: Number(a[2]),
          end_a: Number(a[3]), end_b: Number(a[4])
        });
        return [[]];
      }
      if (/SELECT start_a, start_b FROM duty_week_cursor WHERE class_id = \? AND week = \?/.test(sql)) {
        return [rows().filter(r => r.class_id === Number(a[0]) && r.week === Number(a[1]))];
      }
      if (/SELECT end_a, end_b FROM duty_week_cursor WHERE class_id = \? AND week < \? ORDER BY week DESC LIMIT 1/.test(sql)) {
        const cand = rows().filter(r => r.class_id === Number(a[0]) && r.week < Number(a[1]))
          .sort((x, y) => y.week - x.week);
        return [cand.length ? [cand[0]] : []];
      }
      if (/SELECT end_a, end_b FROM duty_week_cursor WHERE class_id = \? ORDER BY week DESC LIMIT 1/.test(sql)) {
        const cand = rows().filter(r => r.class_id === Number(a[0])).sort((x, y) => y.week - x.week);
        return [cand.length ? [cand[0]] : []];
      }
      if (/SELECT week FROM duty_week_cursor WHERE class_id = \? AND week = \?/.test(sql)) {
        return [rows().filter(r => r.class_id === Number(a[0]) && r.week === Number(a[1]))];
      }
      if (/INSERT IGNORE INTO duty_week_cursor/.test(sql)) {
        const exists = rows().some(r => r.class_id === Number(a[0]) && r.week === Number(a[1]));
        if (!exists) rows().push({
          class_id: Number(a[0]), week: Number(a[1]),
          start_a: Number(a[2]), start_b: Number(a[3]),
          end_a: Number(a[4]), end_b: Number(a[5])
        });
        return [[]];
      }
      if (/UPDATE duty_week_cursor SET end_a = \?, end_b = \?/.test(sql)) {
        const t = rows().find(r => r.class_id === Number(a[2]) && r.week === Number(a[3]));
        if (t) { t.end_a = Number(a[0]); t.end_b = Number(a[1]); }
        return [[]];
      }
      if (/MAX\(week\) AS pw FROM duty/.test(sql)) return [[{ pw: state.prevDutyWeek ?? null }]];
      if (/MAX\(d\.id\) AS max_id/.test(sql)) return [state.maxIdRows || []];
      if (/WHERE d\.id IN/.test(sql)) return [state.seqRows || []];
      return [[]];
    }
  };
}

class FakeBizError extends Error {
  constructor(code, msg) { super(msg); this.code = code; }
}

/** 在给定代码段与场景下跑一次真实游标事务，返回内存状态 */
async function runCursorTx(seg, payload, init) {
  const state = Object.assign({
    classA: 7, classB: 10,
    snapshots: [
      { class_id: 1, week: 8, start_a: 7, start_b: 10, end_a: 20, end_b: 22 },
      { class_id: 1, week: 9, start_a: 20, start_b: 22, end_a: 30, end_b: 32 }
    ],
    /* 上周实际排班反推会给出与旧游标不同的值，用来验证反推不会顶回新游标 */
    prevDutyWeek: 8,
    maxIdRows: [{ g: 'A', max_id: 101 }, { g: 'B', max_id: 102 }],
    seqRows: [{ g: 'A', student_no: '00000000030141' }, { g: 'B', student_no: '00000000030142' }]
  }, init || {});
  const conn = memConn(state);
  const ctx = {
    payload, classId: 1, conn, pool: { getConnection: async () => conn },
    BizError: FakeBizError, Number, String, Math, console
  };
  /* 抽取段含 setSlots 事务的 `try {`，补 catch 闭合（不改业务语义） */
  await vm.runInNewContext('(async () => {\n' + seg + '\n} catch (e) { throw e; }\n})()', ctx);
  return { state, conn };
}

console.log('===== ① 静态锚点（前端 + 后端同源） =====');
assert(/SELECT main_room, round_cursor_a, round_cursor_b FROM `class`/.test(SCH), '后端 getSlots 一并返回 cursorA/cursorB（class.round_cursor_a/b）');
assert(/cursorA: Number\(\(roomRows\[0\] && roomRows\[0\]\.round_cursor_a\) \|\| 0\) \|\| 0/.test(SCH), '后端 getSlots 回 cursorA，向后兼容缺省回落 0');
assert(/cursorB: Number\(\(roomRows\[0\] && roomRows\[0\]\.round_cursor_b\) \|\| 0\) \|\| 0/.test(SCH), '后端 getSlots 回 cursorB，向后兼容缺省回落 0');
assert(/'UPDATE `class` SET round_cursor_a = \?, round_cursor_b = \? WHERE id = \?'/.test(CURSOR_SEG), '后端 setSlots 事务内更新 class.round_cursor_a/b');
assert(/'DELETE FROM duty_week_cursor WHERE class_id = \?'/.test(CURSOR_SEG), '后端 setSlots 显式传游标时清空全部按周快照');
assert(/'INSERT INTO duty_week_cursor \(class_id, week, start_a, start_b, end_a, end_b\) VALUES \(\?, 0, \?, \?, \?, \?\)'/.test(CURSOR_SEG), '后端 setSlots 插 week=0 哨兵快照（start=end=新游标）');
assert(/if \(curA !== oldA \|\| curB !== oldB\)/.test(CURSOR_SEG), '后端 setSlots 仅游标真变化才更新全局游标与清空按周快照（同周幂等）');
assert(/cursorA: Number\(a\), cursorB: Number\(b\)/.test(UI), '前端 onSlotSave 随 scheduleSetSlots 一并提交 cursorA/cursorB');
assert(/cursorA: String\(cursorA\),\s*cursorB: String\(cursorB\)/.test(UI), '前端 _loadSlots 回填 cursorA/cursorB');
assert(/value="\{\{cursorA\}\}" bindinput="onCursorA"/.test(WXML) && /value="\{\{cursorB\}\}" bindinput="onCursorB"/.test(WXML), '前端排班方式弹层含 A/B 组已排到学号输入框');

console.log('===== ② 确定性回放（真实 setSlots 事务 + 真实 loadWeekCursors） =====');
const FALLBACK = { A: 23, B: 24 };
(async () => {
  const { state: S1, conn: C1 } = await runCursorTx(CURSOR_SEG, { cursorA: 23, cursorB: 24 });
  assert(S1.classA === 23 && S1.classB === 24, 'T1 手动设游标后 class.round_cursor_a/b 更新为 23/24');
  assert(S1.snapshots.length === 1 && S1.snapshots[0].week === 0 &&
    S1.snapshots[0].start_a === 23 && S1.snapshots[0].end_b === 24, 'T2 旧周快照清空、仅留 week=0 哨兵且 start=end=新游标');
  const cur8 = await CORE.loadWeekCursors(C1, 1, 8, FALLBACK);
  assert(cur8.A === 23 && cur8.B === 24, 'T3 本周（wk=8）首生成起点 = 新游标（不被旧快照/反推顶回）');
  const cur9 = await CORE.loadWeekCursors(C1, 1, 9, FALLBACK);
  assert(cur9.A === 23 && cur9.B === 24, 'T4 新周（wk=9）首生成起点 = 新游标');
  await CORE.saveWeekCursors(C1, 1, 8, { A: 23, B: 24 }, { A: 35, B: 36 });
  const cur8Again = await CORE.loadWeekCursors(C1, 1, 8, { A: 35, B: 36 });
  assert(cur8Again.A === 23 && cur8Again.B === 24 && cur8Again.hasSnapshot === true, 'T5 同周重复生成命中本周快照起点（幂等保留）');
  const cur10 = await CORE.loadWeekCursors(C1, 1, 10, { A: 35, B: 36 });
  assert(cur10.A === 35 && cur10.B === 36, 'T6 生成后新周沿上周结束游标接着排（进度正常前进）');

  /* 字段缺省 = 不改：未传游标时不动 class 与快照 */
  const { state: S2, conn: C2 } = await runCursorTx(CURSOR_SEG, { slots: [] });
  assert(S2.classA === 7 && S2.classB === 10 && S2.snapshots.length === 2, 'T7 字段缺省=不改（未传游标时 class 与快照原样保留）');
  const curOld = await CORE.loadWeekCursors(C2, 1, 10, { A: 7, B: 10 });
  assert(curOld.A === 30 && curOld.B === 32, 'T8 未传游标时仍按既有快照/反推链接续（零回归）');

  /* 只传 A 组：B 组沿用 class 原值 */
  const { state: S3 } = await runCursorTx(CURSOR_SEG, { cursorA: 40 });
  assert(S3.classA === 40 && S3.classB === 10, 'T9 只传 cursorA 时 B 组沿用原游标（字段缺省=不改）');

  /* 非负整数校验 */
  let rejected = 0;
  for (const bad of [{ cursorA: -1 }, { cursorB: -3 }, { cursorA: 1.5 }, { cursorB: 'abc' }]) {
    try { await runCursorTx(CURSOR_SEG, bad); } catch (e) { if (e && e.code === 41001) rejected += 1; }
  }
  assert(rejected === 4, 'T10 负数/小数/非数字被 41001 拦截（4/4）');

  /* 原样提交当前游标保存（如仅改主教室/岗位）：游标未变化 → 全部周快照完整保留、同周重排仍走原起点 */
  const initSame = {
    classA: 25, classB: 26,
    snapshots: [
      { class_id: 1, week: 8, start_a: 10, start_b: 12, end_a: 25, end_b: 26 }
    ]
  };
  const { state: S4, conn: C4 } = await runCursorTx(CURSOR_SEG, { cursorA: 25, cursorB: 26 }, initSame);
  assert(S4.classA === 25 && S4.classB === 26 && S4.snapshots.length === 1
    && S4.snapshots[0].week === 8 && S4.snapshots[0].start_a === 10 && S4.snapshots[0].end_b === 26,
    'T11 原样提交当前游标 25/26 → 全局游标与第 8 周快照原样保留（未误清空/误插哨兵）');
  const cur8Same = await CORE.loadWeekCursors(C4, 1, 8, { A: 99, B: 100 });
  assert(cur8Same.A === 10 && cur8Same.B === 12 && cur8Same.hasSnapshot === true,
    'T12 原样提交游标后同周重排仍走第 8 周原起点 10/12（幂等不变量）');
  /* 两组均传但仅一组变化：变化即清快照、插新游标哨兵 */
  const { state: S5 } = await runCursorTx(CURSOR_SEG, { cursorA: 25, cursorB: 27 }, initSame);
  assert(S5.classA === 25 && S5.classB === 27 && S5.snapshots.length === 1 && S5.snapshots[0].week === 0
    && S5.snapshots[0].start_b === 27, 'T13 仅 B 组游标真变化 26→27 → 清旧快照并插新哨兵');

  console.log('===== ③ 内存变异自证（改坏真实代码必翻红） =====');
  const MUTANTS = [
    { n: '删清空按周快照', f: s => s.replace("await conn.query('DELETE FROM duty_week_cursor WHERE class_id = ?', [classId]);", ''),
      check: async (seg) => { const { conn } = await runCursorTx(seg, { cursorA: 23, cursorB: 24 }); const c = await CORE.loadWeekCursors(conn, 1, 8, FALLBACK); return c.A === 23 && c.B === 24; } },
    { n: '哨兵 week 改为 999（② 不命中→反推顶回）', f: s => s.replace('VALUES (?, 0, ?, ?, ?, ?)', 'VALUES (?, 999, ?, ?, ?, ?)'),
      check: async (seg) => { const { conn } = await runCursorTx(seg, { cursorA: 23, cursorB: 24 }); const c = await CORE.loadWeekCursors(conn, 1, 8, FALLBACK); return c.A === 23 && c.B === 24; } },
    { n: '删更新 class 全局游标', f: s => s.replace(/await conn\.query\(\s*'UPDATE `class` SET round_cursor_a = \?, round_cursor_b = \? WHERE id = \?',\s*\[curA, curB, classId\]\s*\);/, ''),
      check: async (seg) => { const { state, conn } = await runCursorTx(seg, { cursorA: 23, cursorB: 24 }); const c = await CORE.loadWeekCursors(conn, 1, 8, FALLBACK); return state.classA === 23 && c.A === 23; } },
    { n: '取消非负整数校验', f: s => s.replace(/if \(!Number\.isInteger\(nextCursorA\) \|\| nextCursorA < 0\) \{[\s\S]*?\}/, '{}'),
      check: async (seg) => { let threw = false; try { await runCursorTx(seg, { cursorA: -1 }); } catch (e) { threw = !!(e && e.code === 41001); } return threw; } },
    { n: '未改游标也清空全部周快照（退回旧无条件清空）',
      f: s => s.replace('if (curA !== oldA || curB !== oldB) {', 'if (true) {'),
      check: async (seg) => {
        const { state, conn } = await runCursorTx(seg, { cursorA: 25, cursorB: 26 }, initSame);
        const c = await CORE.loadWeekCursors(conn, 1, 8, { A: 99, B: 100 });
        return state.snapshots.length === 1 && state.snapshots[0].week === 8 && c.A === 10 && c.B === 12;
      } }
  ];
  let caught = 0;
  for (const mu of MUTANTS) {
    const seg = mu.f(CURSOR_SEG);
    const stillOk = await mu.check(seg);
    if (!stillOk) { caught += 1; console.log('  ✓ 变异「' + mu.n + '」被抓到'); }
    else console.log('  ✗ 变异「' + mu.n + '」没被抓到（假绿）');
  }
  assert(caught === MUTANTS.length, '变异自证 ' + caught + '/' + MUTANTS.length + ' 全部抓到');

  console.log('');
  console.log('通过=' + passed + ' 变异=' + caught + '/' + MUTANTS.length + ' 失败=' + failures);
  if (failures || caught !== MUTANTS.length) process.exit(1);
})();
