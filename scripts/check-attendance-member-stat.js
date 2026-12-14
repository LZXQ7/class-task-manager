#!/usr/bin/env node
/**
 * 历史考勤「按成员汇总」专项门禁（2026-12-04 方案二）
 * =============================================================
 * 行为级：抽 adjust.attendanceMemberStats 真 handler，注入假连接池真跑，
 * 验证异常降序、旷课/迟到/累计分/请假四列分列、不把 NORMAL 算进异常。
 * 静态级：班级隔离 / 在读过滤 / 测试账号 / 课次 group_scope 隔离 / LIMIT / 双端接线。
 * 变异自证：改坏关键锚点必须翻红（M2 假绿防线）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const ADJUST = read('cloudfunctions/adjust/index.js');
const ATT_CORE = read('cloudfunctions/common/attendance-core.js');
const API = read('miniprogram/utils/api.js');
const HIST_JS = read('miniprogram/pkg-manage/attendance-history/index.js');
const MOD = read('cloudfunctions/admin-web/lib/mod-attendance.js');
const IDX = read('cloudfunctions/admin-web/index.js');
const APP = read('cloudfunctions/admin-web/public/app.js');

function handlerBody(src, name) {
  const re = new RegExp(name + ':\\s*\\{\\s*auth: \\{ needBind: true \\},\\s*handler: async \\(payload, ctx\\) => \\{([\\s\\S]*?)\\n    \\}\\n  \\},');
  const m = re.exec(src);
  return m ? m[1] : '';
}

function makeRunner(S) {
  const body = handlerBody(S.adjust, 'attendanceMemberStats');
  if (!body) return null;
  class BizError extends Error { constructor(code, msg) { super(msg); this.errCode = code; } }
  const guard = {
    requireLeaveView() { guard.viewChecked = true; },
    async resolveClassId() { return 1; }
  };
  const pool = {
    async query(sql) {
      if (/FROM leave_request/.test(sql)) return [FIX.leave];
      if (/FROM member WHERE/.test(sql)) return [FIX.members];
      return [FIX.att];
    }
  };
  const notTestFn = (a) => (a ? a + '.' : '') + "student_no NOT LIKE '0000000000%'";
  const coreMod = { exports: {} };
  new Function('module', 'exports', 'require', S.attCore)(
    coreMod, coreMod.exports, (id) => (id === './test-account' ? { NOT_TEST: notTestFn } : require(id))
  );
  const attCore = coreMod.exports;
  const fn = new Function(
    'guard', 'getPool', 'normDate', 'BizError', 'notTest', 'week', 'ATT_STATUS', 'attCore',
    'return async (payload, ctx) => {' + body + '\n};'
  )(guard, () => pool, (v) => String(v == null ? '' : v).slice(0, 10), BizError,
    notTestFn,
    { dateStr: (v) => String(v == null ? '' : v).slice(0, 10) },
    ['NORMAL', 'LATE', 'ABSENT'], attCore);
  return fn;
}

const FIX = {
  // 模拟 SQL 已聚合的返回：NORMAL 行不会出现在 att 里（真实 SQL 只 SUM ABSENT/LATE）
  att: [
    { memberId: 1, absentCount: 2, lateCount: 1, lateMinutes: 25 },
    { memberId: 2, absentCount: 0, lateCount: 3, lateMinutes: 0 },
    { memberId: 3, absentCount: 9, lateCount: 0, lateMinutes: 0 }
  ],
  leave: [
    { memberId: 1, leaveCount: 1 },
    { memberId: 4, leaveCount: 2 }
  ],
  members: [
    { id: 1, name: '甲', student_no: '000000000301', group_tag: 'A' },
    { id: 2, name: '乙', student_no: '000000000302', group_tag: 'B' },
    { id: 3, name: '丙', student_no: '000000000303', group_tag: 'A' },
    { id: 4, name: '丁', student_no: '000000000304', group_tag: 'B' },
    { id: 5, name: '戊', student_no: '000000000305', group_tag: 'A' }
  ]
};

async function check(S) {
  const bad = [];
  const ck = (c, m) => { if (!c) bad.push(m); };

  let run = null;
  try { run = makeRunner(S); } catch (e) { run = null; }
  ck(!!run, '能抽到 attendanceMemberStats handler');
  if (run) {
    const r = await run({ dateFrom: '2026-09-14', dateTo: '2026-12-04', group: '' }, {});
    const ids = (r.list || []).map((x) => x.memberId);
    ck(ids.join(',') === '3,1,2,4,5', '按异常合计降序：' + ids.join(','));
    ck(r.stat.absent === 11 && r.stat.late === 4 && r.stat.lateMinutes === 25 && r.stat.leave === 3,
      '四列统计正确（旷 11 / 迟 4 / 累计 25 分 / 假 3 条）');
    const m4 = (r.list || []).filter((x) => x.memberId === 4)[0];
    ck(!!m4 && m4.leave === 2 && m4.absent === 0 && m4.late === 0,
      '请假与迟到/旷课分列，不混加');
    ck(!('normal' in (r.list[0] || {})), '成员视角不输出「正常出勤」列（NORMAL 不计数）');
  }

  const sec = S.adjust.slice(S.adjust.indexOf('attendanceMemberStats:'), S.adjust.indexOf('attendanceMemberDetail:'));
  const coreSec = S.attCore.slice(S.attCore.indexOf('async function queryMemberStats'), S.attCore.indexOf('async function queryMemberDetail'));
  ck(/guard\.requireLeaveView\(ctx\)/.test(sec) && /guard\.resolveClassId\(pool, ctx, payload\)/.test(sec),
    '同闸：requireLeaveView + resolveClassId 班级隔离');
  ck(/attCore\.queryMemberStats\(/.test(sec) && /attCore\.queryMemberStats\(/.test(S.mod),
    'adjust 与 admin-web 共用 common/attendance-core.queryMemberStats 单一真源');
  ck(/m\.status <> 'DISABLED'/.test(coreSec) && /m\.group_tag <> 'X'/.test(coreSec) && /NOT_TEST\('m'\)/.test(coreSec),
    '在读学生 + 排除辅导员/测试账号');
  ck(/AND \(s\.group_scope IS NULL OR s\.group_scope = '' OR s\.group_scope = m\.group_tag\)/.test(coreSec),
    '课次 group_scope 隔离（单组课不串组）');
  ck(!/SUM\(a\.status = 'NORMAL'\)/.test(coreSec) && /LIMIT 200/.test(coreSec),
    '不收 NORMAL + 返回上限');
  ck(/l\.status = 'APPROVED'/.test(coreSec) && /l\.start_date <= \? AND l\.end_date >= \?/.test(coreSec),
    '请假以 leave_request APPROVED 为权威且区间重叠');
  ck(/attendanceMemberStats: C\('adjust', 'attendanceMemberStats'\)/.test(S.api) &&
    /attendanceMemberDetail: C\('adjust', 'attendanceMemberDetail'\)/.test(S.api) &&
    /api\.attendanceMemberStats\(/.test(S.histJs) && /api\.attendanceMemberDetail\(/.test(S.histJs),
    '小程序前后端接线完整');
  ck(/async function memberStats\(q\)/.test(S.mod) && /memberStats,\s*memberDetail/.test(S.mod) &&
    /app\.get\('\/api\/attendance\/member-stats', requirePerm\('attendance'\)/.test(S.idx) &&
    /api\('\/api\/attendance\/member-stats\?'/.test(S.app),
    '后台只读同口径（模块 + 路由 + 权限 + 前端）');
  return bad;
}

(async () => {
  const S = { adjust: ADJUST, attCore: ATT_CORE, api: API, histJs: HIST_JS, mod: MOD, idx: IDX, app: APP };
  const base = await check(S);
  base.forEach((m) => console.log('FAIL  ' + m));
  console.log('基础判据：' + (base.length ? base.length + ' 项未通过' : '全部通过'));

  let caught = 0;
  async function variant(name, mutate) {
    const V = Object.assign({}, S);
    mutate(V);
    const n = (await check(V)).length;
    const ok = n > base.length;
    if (ok) caught += 1;
    console.log((ok ? 'PASS  ' : 'FAIL  ') + '变异「' + name + '」' + (ok ? '被抓到' : '没被抓到（假绿）'));
  }
  await variant('异常降序被改成按学号升序', (V) => {
    V.attCore = V.attCore.replace('.sort((x, y) => y.anomaly - x.anomaly || x.studentNo.localeCompare(y.studentNo));',
      '.sort((x, y) => x.studentNo.localeCompare(y.studentNo));');
  });
  await variant('请假数被抹零', (V) => {
    const k = V.attCore.indexOf('async function queryMemberStats');
    V.attCore = V.attCore.slice(0, k) + V.attCore.slice(k).replace('const leave = lv[id] || 0;', 'const leave = 0;');
  });
  await variant('课次 group_scope 隔离被删', (V) => {
    V.attCore = V.attCore.split("   AND (s.group_scope IS NULL OR s.group_scope = '' OR s.group_scope = m.group_tag) ").join('   AND 1=1 ');
  });
  await variant('测试账号过滤被删', (V) => {
    const k = V.attCore.indexOf('async function queryMemberStats');
    const section = V.attCore.slice(k).split("NOT_TEST('m')").join("'1=1'");
    V.attCore = V.attCore.slice(0, k) + section;
  });
  await variant('后台成员路由丢权限', (V) => {
    V.idx = V.idx.replace("app.get('/api/attendance/member-stats', requirePerm('attendance')", "app.get('/api/attendance/member-stats'");
  });

  console.log('变异自证：' + caught + '/5 抓到');
  if (base.length || caught !== 5) { console.log('[FAIL] 按成员汇总门禁未通过'); process.exit(1); }
  console.log('[PASS] 按成员汇总门禁 静态 + 行为回放 + 变异自证 全部通过');
})().catch((e) => { console.error(e); process.exit(1); });
