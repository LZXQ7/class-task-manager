#!/usr/bin/env node
/**
 * 离线自检：课前演讲换人撞 uq_speech 唯一键（2026-12-07）
 * --------------------------------------------------------------------------------
 * 背景：uq_speech(class_id,week,class_date,slot,member_id) 不含 status。旧 speechReassign
 *   先 UPDATE 原行 SWAPPED_OUT 再 INSERT MANUAL：选本人 / 选同场次已在名单的人 / 换回历史上
 *   被换出过的人，都会撞键报 500（前端显示「服务开小差了，请稍后重试」）。
 * 本门禁同时守静态契约与**本地行为回放**：
 *   ① 静态：目标校验、历史行复用、友好 BizError、前端连点守卫与弹层让位；
 *   ② 回放：A→B、A→B→A（含历史 SWAPPED_OUT）、选本人、同场重复、speechAdd 复活历史行；
 *   ③ 变异自证：改坏任一关键判据必须翻红（M2 假绿防线）。
 * 用法：node scripts/check-speech-reassign-dup.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const SRC = {
  sch: read('cloudfunctions/schedule/index.js'),
  dutyJ: read('miniprogram/pages/duty/index.js'),
  dutyW: read('miniprogram/pages/duty/index.wxml')
};

let failed = 0;
function check(cond, msg) {
  console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
  if (!cond) failed += 1;
}

/** 抽 handler 函数体（花括号配对，锚点唯一） */
function handlerBody(src, name) {
  const at = src.indexOf('\n  ' + name + ': {');
  if (at < 0) return '';
  const h = src.indexOf('handler: async (payload, ctx) => {', at);
  if (h < 0) return '';
  const open = src.indexOf('{', h);
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') { depth -= 1; if (depth === 0) return src.slice(open + 1, i); }
  }
  return '';
}

/** 抽页面方法体（花括号配对，锚点带缩进唯一）——把变异自证限定在单个方法内 */
function methodBody(src, name) {
  const at = src.indexOf('\n  ' + name + '(');
  if (at < 0) return '';
  const open = src.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}' && --depth === 0) return src.slice(open, i + 1);
  }
  return '';
}

const REASSIGN = handlerBody(SRC.sch, 'speechReassign');
const ADD = handlerBody(SRC.sch, 'speechAdd');
const dutyPick = (SRC.dutyJ.match(/onSpSwapPick\(e\)\s*\{[\s\S]*?\n  \}/) || [''])[0];
const dutySwapSheet = (() => {
  const i = SRC.dutyW.indexOf('show="{{spSwapShow}}"');
  return i < 0 ? '' : SRC.dutyW.slice(i, SRC.dutyW.indexOf('</bottom-sheet>', i));
})();

class BizError extends Error {
  constructor(code, msg) { super(msg); this.code = code; this.errMsg = msg; }
}
function makeDb(rows, nextId) {
  const state = { rows: rows, nextId: nextId || 100, inserts: 0, deletes: 0 };
  const query = (sql, p) => {
    p = p || [];
    if (/^SELECT \* FROM speech WHERE id = \? AND class_id = \?/.test(sql)) {
      return [state.rows.filter(r => r.id === p[0] && r.class_id === p[1])];
    }
    if (/^SELECT id, status FROM speech WHERE class_id = \?/.test(sql)) {
      return [state.rows.filter(r => r.class_id === p[0] && r.week === p[1]
        && r.class_date === p[2] && r.slot === p[3] && r.member_id === p[4])
        .map(r => ({ id: r.id, status: r.status }))];
    }
    if (/^SELECT id FROM speech WHERE class_id = \?/.test(sql)) {
      return [state.rows.filter(r => r.class_id === p[0] && r.week === p[1]
        && r.class_date === p[2] && r.slot === p[3] && r.member_id === p[4]
        && (sql.indexOf("status <> 'SWAPPED_OUT'") < 0 || r.status !== 'SWAPPED_OUT'))
        .map(r => ({ id: r.id }))];
    }
    if (sql.indexOf('FROM member WHERE id = ?') >= 0) return [[{ id: p[0], group_tag: 'A' }]];
    if (/^UPDATE speech SET status = 'SWAPPED_OUT' WHERE id = \?/.test(sql)) {
      state.rows.filter(r => r.id === p[0]).forEach(r => { r.status = 'SWAPPED_OUT'; });
      return [{}];
    }
    if (/^UPDATE speech SET status = 'PENDING', source = 'MANUAL'/.test(sql)) {
      state.rows.filter(r => r.id === p[1]).forEach(r => {
        r.status = 'PENDING'; r.source = 'MANUAL'; r.scope = p[0];
      });
      return [{}];
    }
    if (sql.indexOf('INSERT INTO speech') >= 0) {
      state.inserts += 1;
      state.rows.push({ id: state.nextId++, class_id: p[0], week: p[1], class_date: p[2],
        slot: p[3], member_id: p[4], scope: p[5], source: 'MANUAL', status: 'PENDING' });
      return [{}];
    }
    if (sql.indexOf('DELETE FROM speech') >= 0) { state.deletes += 1; return [{}]; }
    return [[]];
  };
  const conn = { query: query, beginTransaction: () => {}, commit: () => {}, rollback: () => {}, release: () => {} };
  return { state: state, query: query, getConnection: async () => conn };
}

const guard = { classIdOf: () => 7 };
const NOT_TEST = () => '1 = 1';
const speechCore = { AM_PERIOD: 1 };
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const quietConsole = { log: () => {} };
function runReassign(db, id, memberId) {
  const fn = new AsyncFunction('payload', 'ctx', 'BizError', 'guard', 'NOT_TEST', 'getPool', 'console', REASSIGN);
  return fn({ id: id, memberId: memberId }, { member: { id: 1 } },
    BizError, guard, NOT_TEST, () => db, quietConsole);
}
function runAdd(db, sessionId, week, memberId) {
  const fn = new AsyncFunction('payload', 'ctx', 'BizError', 'guard', 'NOT_TEST',
    'getPool', 'loadSpeechSessions', 'speechCore', 'console', ADD);
  return fn({ sessionId: sessionId, week: week, memberId: memberId }, { member: { id: 1 } },
    BizError, guard, NOT_TEST, () => db,
    async () => [{ id: sessionId, class_date: '2026-12-07', period: 1, group_scope: null }], speechCore, quietConsole);
}
function seed() {
  return makeDb([{ id: 1, class_id: 7, week: 12, class_date: '2026-12-07', slot: 'AM',
    member_id: 11, scope: 'ALL', source: 'AUTO', status: 'PENDING' }], 2);
}

async function replay() {
  const out = {};
  /* ① A→B：原行换出，新行插入，无异常 */
  const a = seed();
  await runReassign(a, 1, 22);
  out.normal = a.state.rows.filter(r => r.status !== 'SWAPPED_OUT').length === 1
    && a.state.rows.some(r => r.member_id === 22 && r.status === 'PENDING')
    && a.state.rows.some(r => r.member_id === 11 && r.status === 'SWAPPED_OUT');
  /* ② A→B→A：历史换出行就地复活，不再 INSERT，无异常 */
  const b = seed();
  await runReassign(b, 1, 22);
  await runReassign(b, 2, 11);
  out.roundTrip = b.state.rows.filter(r => r.status !== 'SWAPPED_OUT').length === 1
    && b.state.rows.some(r => r.member_id === 11 && r.status === 'PENDING' && r.id === 1)
    && b.state.rows.some(r => r.member_id === 22 && r.status === 'SWAPPED_OUT');
  /* ③ 选本人：友好 41007，不改数据 */
  const c = seed();
  let selfErr = null;
  try { await runReassign(c, 1, 11); } catch (e) { selfErr = e; }
  out.self = selfErr && selfErr.code === 41007 && c.state.rows.length === 1;
  /* ④ 同场次已有他人：友好 41007 */
  const d = seed();
  await runReassign(d, 1, 22);
  let dupErr = null;
  try { await runReassign(d, 2, 11); } catch (e) { dupErr = e; }
  /* d 的 id=2 是 22；选 22 本人必被拦 */
  const d2 = seed();
  await runReassign(d2, 1, 22);
  let dupErr2 = null;
  try { await runReassign(d2, 1, 33); } catch (e) { dupErr2 = e; }
  const e2 = seed();
  e2.state.rows.push({ id: 2, class_id: 7, week: 12, class_date: '2026-12-07', slot: 'AM',
    member_id: 33, scope: 'ALL', source: 'MANUAL', status: 'PENDING' });
  let dupErr3 = null;
  try { await runReassign(e2, 1, 33); } catch (e) { dupErr3 = e; }
  out.dup = dupErr3 && dupErr3.code === 41007 && e2.state.rows.length === 2;
  /* ⑤ speechAdd 加曾被换出的同学：复活历史行而非 INSERT */
  const f = seed();
  await runReassign(f, 1, 22);
  const insertsBefore = f.state.inserts;
  await runAdd(f, 55, 12, 11);
  out.addOld = f.state.inserts === insertsBefore
    && f.state.rows.some(r => r.member_id === 11 && r.status === 'PENDING')
    && f.state.rows.filter(r => r.status !== 'SWAPPED_OUT').length === 2;
  /* ⑥ speechAdd 全新同学仍走 INSERT */
  const g = seed();
  await runAdd(g, 55, 12, 44);
  out.addNew = g.state.inserts === 1 && g.state.rows.some(r => r.member_id === 44 && r.status === 'PENDING');
  return out;
}

function staticProbes() {
  const addBody = ADD;
  return {
    reassignFound: !!REASSIGN && !!ADD,
    selfCheck: /memberId === o\.member_id/.test(REASSIGN) && /41007/.test(REASSIGN),
    targetRows: /SELECT id, status FROM speech WHERE class_id = \?/.test(REASSIGN)
      && !/SELECT id, status FROM speech WHERE class_id = \?[^;]*status <> 'SWAPPED_OUT'/.test(REASSIGN),
    reuse: /status = 'PENDING', source = 'MANUAL'/.test(REASSIGN)
      && /status = 'PENDING', source = 'MANUAL'/.test(addBody),
    noDelete: !/DELETE FROM speech/.test(REASSIGN) && !/DELETE FROM speech/.test(addBody),
    keepRoster: /BizError\(41006/.test(REASSIGN) && !/duty_off/.test(REASSIGN),
    addDedup: /status <> 'SWAPPED_OUT'/.test(addBody) && /41007/.test(addBody),
    frontBusy: /if \(this\._spSwapBusy\) return;/.test(dutyPick)
      && /this\._spSwapBusy = false;/.test(dutyPick),
    // 2026-12-13：搜索只派生展示数组，原候选数组、本人/同场次过滤与提交语义都不动
    frontFilter: /_spSwapCandidates\(t\.id\)/.test(SRC.dutyJ)
      && /occupied\[m\.id\]/.test(SRC.dutyJ)
      && /spSwapCandidates: candidates, spSwapKw: '', spSwapDisplay: ms\.displayMembers\(candidates, ''\)/.test(SRC.dutyJ)
      && /wx:for="\{\{spSwapDisplay\}\}"/.test(dutySwapSheet),
    searchReset: /spSwapKw: '', spSwapDisplay: \[\]/.test(methodBody(SRC.dutyJ, 'onSpSwapClose'))
      && /spExchangeKw: '', spExchangeDisplay: \[\]/.test(methodBody(SRC.dutyJ, 'onSpExchangeClose'))
      && /onSpSwapSearch/.test(SRC.dutyJ) && /onSpExchangeSearch/.test(SRC.dutyJ),
    frontTabbar: /tabbar="\{\{true\}\}"/.test(dutySwapSheet)
  };
}

(async () => {
  const S = staticProbes();
  const R = await replay();

  console.log('── ① 静态契约');
  check(S.reassignFound, 'speechReassign / speechAdd 两个 handler 都能定位');
  check(S.selfCheck, '换人拒绝「选本人」并返回友好 41007');
  check(S.targetRows, '目标行一次性读出（含历史 SWAPPED_OUT）用于防撞键');
  check(S.reuse, '换人/加人都会就地复活历史行（MANUAL/PENDING）');
  check(S.noDelete, '两条写路径都不删任何 speech 行');
  check(S.keepRoster, '仍有 41006 名册校验且未混入 duty_off');
  check(S.addDedup, 'speechAdd 同场去重文案仍在（41007）');
  check(S.frontBusy, '前端换人连点防重入且成功/失败都解锁');
  check(S.frontFilter, '前端换人候选已在弹层过滤本人与同场次同学，搜索只改展示数组');
  check(S.searchReset, '换人/对调搜索在关闭弹层时清空，不残留旧筛选');
  check(S.frontTabbar, '换人弹层已给悬浮 TabBar 让位');

  console.log('\n── ② 本地行为回放（真实 handler 体 + mock DB）');
  check(R.normal, 'A→B 正常换人：一条有效行，原人转历史行');
  check(R.roundTrip, 'A→B→A 来回换人：复活历史行，不再 INSERT，无 500');
  check(R.self, '选本人：41007 友好提示，数据不变');
  check(R.dup, '同场次已有他人：41007 友好提示，数据不变');
  check(R.addOld, 'speechAdd 加曾被换出的同学：复活历史行而非 INSERT');
  check(R.addNew, 'speechAdd 加全新同学：仍走 INSERT');

  console.log('\n── ③ 变异自证（改坏 → 判据必须翻红）');
  const MUT = [
    { name: '删掉「选本人」拦截', probe: 'selfCheck', src: 'sch',
      apply: (s) => s.replace("if (memberId === o.member_id) throw new BizError(41007, '该同学已经是本场演讲人，无需换人');", '') },
    { name: '历史行不复活，退回无条件 INSERT', probe: 'reuse', src: 'sch',
      apply: (s) => s.split("UPDATE speech SET status = 'PENDING', source = 'MANUAL', scope = ?").join("UPDATE speech SET status = 'PENDING', source = 'AUTO', scope = ?") },
    { name: '前端去掉连点守卫', probe: 'frontBusy', src: 'dutyJ',
      apply: (s) => s.replace('if (this._spSwapBusy) return;', '') },
    { name: '前端换人弹层退回不让位 TabBar', probe: 'frontTabbar', src: 'dutyW',
      apply: (s) => {
        const i = s.indexOf('show="{{spSwapShow}}"');
        const j = s.indexOf('</bottom-sheet>', i);
        return s.slice(0, i) + s.slice(i, j).replace('tabbar="{{true}}"', 'tabbar="{{false}}"') + s.slice(j);
      } },
    { name: '搜索直接改原候选数组（破坏提交语义）', probe: 'frontFilter', src: 'dutyJ',
      apply: (s) => s.replace("spSwapCandidates: candidates, spSwapKw: '', spSwapDisplay: ms.displayMembers(candidates, '')", 'spSwapCandidates: candidates') },
    { name: '换人弹层退回直接渲染原候选（搜索失效）', probe: 'frontFilter', src: 'dutyW',
      apply: (s) => s.replace('wx:for="{{spSwapDisplay}}"', 'wx:for="{{spSwapCandidates}}"') },
    { name: '关闭弹层不清搜索关键词（残留旧筛选）', probe: 'searchReset', src: 'dutyJ',
      apply: (s) => s.replace("this.setData({ spSwapShow: false, spSwapKw: '', spSwapDisplay: [] });", 'this.setData({ spSwapShow: false });') }
  ];
  MUT.forEach((mu) => {
    const next = Object.assign({}, SRC, { [mu.src]: mu.apply(SRC[mu.src]) });
    if (next[mu.src] === SRC[mu.src]) { check(false, '变异「' + mu.name + '」锚点没命中'); return; }
    const mutSrc = {
      sch: mu.src === 'sch' ? next.sch : SRC.sch,
      dutyJ: mu.src === 'dutyJ' ? next.dutyJ : SRC.dutyJ,
      dutyW: mu.src === 'dutyW' ? next.dutyW : SRC.dutyW
    };
    const mutStatic = {
      reassignFound: !!handlerBody(mutSrc.sch, 'speechReassign') && !!handlerBody(mutSrc.sch, 'speechAdd'),
      selfCheck: /memberId === o\.member_id/.test(handlerBody(mutSrc.sch, 'speechReassign')),
      reuse: /status = 'PENDING', source = 'MANUAL'/.test(handlerBody(mutSrc.sch, 'speechReassign')),
      frontBusy: /if \(this\._spSwapBusy\) return;/.test((mutSrc.dutyJ.match(/onSpSwapPick\(e\)\s*\{[\s\S]*?\n  \}/) || [''])[0]),
      frontFilter: /_spSwapCandidates\(t\.id\)/.test(mutSrc.dutyJ)
        && /occupied\[m\.id\]/.test(mutSrc.dutyJ)
        && /spSwapCandidates: candidates, spSwapKw: '', spSwapDisplay: ms\.displayMembers\(candidates, ''\)/.test(mutSrc.dutyJ)
        && /wx:for="\{\{spSwapDisplay\}\}"/.test((() => {
          const i = mutSrc.dutyW.indexOf('show="{{spSwapShow}}"');
          return i < 0 ? '' : mutSrc.dutyW.slice(i, mutSrc.dutyW.indexOf('</bottom-sheet>', i));
        })()),
      searchReset: /spSwapKw: '', spSwapDisplay: \[\]/.test(methodBody(mutSrc.dutyJ, 'onSpSwapClose'))
        && /spExchangeKw: '', spExchangeDisplay: \[\]/.test(methodBody(mutSrc.dutyJ, 'onSpExchangeClose'))
        && /onSpSwapSearch/.test(mutSrc.dutyJ) && /onSpExchangeSearch/.test(mutSrc.dutyJ),
      frontTabbar: (() => {
        const i = mutSrc.dutyW.indexOf('show="{{spSwapShow}}"');
        return i >= 0 && /tabbar="\{\{true\}\}"/.test(
          mutSrc.dutyW.slice(i, mutSrc.dutyW.indexOf('</bottom-sheet>', i)));
      })()
    };
    check(mutStatic[mu.probe] === false, '变异被抓：' + mu.name);
  });

  console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 演讲换人唯一键冲突门禁全部通过'));
  process.exit(failed ? 1 : 0);
})();
