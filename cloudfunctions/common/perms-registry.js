/**
 * 能力权限唯一真源（2026-12-07 · feishu-mp-perms）
 * ============================================================
 * 为什么有这个文件：
 *   权限判定原先散在 guard.js / fee-perms.js / auth.login / admin-web / app.js / 各页面。
 *   本次根因就是「我的 → 更多」的 showMore 漏算 canSpeech：同一件事两处写，必漂移（M1）。
 *
 * 本文件只声明「一个能力由哪些**基础谓词**组成」以及「它对应哪个旧字段/单独授权列」，
 * **不重复写谓词实现** —— 谓词仍由 guard.js 的同名函数提供（门禁钉着它们），
 * 通过 computePerms(member, predicates) 注入，避免循环依赖与双份判定式。
 *
 * 新增/调整能力的操作：
 *   ① 在 CAPABILITIES 里改一行（默认谓词组合 / 中文名 / 分组 / 下发旧字段 / 单独授权列）；
 *   ② 若需要新的基础谓词，才在 guard.js 加一个纯函数并注册进 PREDICATES；
 *   ③ 跑 scripts/check-perms-registry.js（真源↔guard↔auth↔后台↔前端的回放与变异自证）。
 *   业务路由、小程序入口、后台单独授权区都不需要改。
 *
 * ⚠️ course.shift 刻意保留「后端有效权 vs 小程序入口权」两种口径：
 *    班委原本就能临时调课（后端放行），但入口不给他们突然多出按钮。
 *    用 entry + issuedFrom:'entry' 显式表达，不把差异藏进调用处。
 *
 * ⚠️ 本轮不新增数据库列：duty.schedule 的单独授权标记为 enabled:false，
 *    后台只显示禁用说明，不提供会写失败/写不进的死开关；启用需本人拍板后加列（DDL 见
 *    docs/permissions.md 的迁移说明）。
 */
'use strict';

/** 能力声明。any = 逻辑或的基础谓词名；entry = 入口可见口径（缺省同 any）。 */
const CAPABILITIES = [
  {
    key: 'duty.schedule', label: '值日排班', group: '排班',
    any: ['isSuper', 'isDutyAdmin'],
    issued: ['canSchedule'],
    // 单授需新增列，本轮不启用（线上表不动）
    grant: { column: null, field: 'dutySchedulePerm', label: '可值日排班', enabled: false,
      note: '值日排班单授需新增授权列，当前未启用；请先确认迁移方案' }
  },
  {
    key: 'speech.schedule', label: '课前演讲排班', group: '排班',
    any: ['isSuper', 'isDutyAdmin', 'isStudyAdmin', 'speechPerm'],
    issued: ['canSpeech'],
    grant: { column: 'speech_perm', field: 'speechPerm', label: '可排课前演讲', enabled: true,
      hint: '学习委员、生活委员、超管本就自带；勾上等于额外授予某人，不撤销任何职位权限。' }
  },
  {
    key: 'course.shift', label: '临时调课', group: '课表',
    any: ['isSuper', 'isCommittee', 'shiftPerm'],
    entry: ['isSuper', 'shiftPerm'], issued: ['canShift'], issuedFrom: 'entry',
    grant: { column: 'shift_perm', field: 'shiftPerm', label: '可临时调课', enabled: true,
      hint: '超管与班委本就能调课，无需勾选；此项用于单独授权其他成员。保存后重新进入小程序即生效。' }
  },
  {
    key: 'course.edit', label: '修改课表', group: '课表',
    any: ['isSuper', 'isMonitor', 'isViceMonitor', 'timetablePerm'],
    issued: ['canEditTimetable'],
    // ⚠️ 与 course.shift（整表调时间）刻意分离（2026-12-17）：只有本能力者仅可改课次 /
    //    临时换教室，不越权开放整表调时间；两者兼具时前端平滑融合、后端两守卫各自独立。
    grant: { column: 'timetable_perm', field: 'timetablePerm', label: '可修改课表', enabled: true,
      hint: '超管、班长兼团支书、副班长本就自带；勾上等于额外授予某人修改课表权限，保存后重新进入小程序即生效。' }
  },
  {
    key: 'course.publish', label: '课表发布', group: '课表',
    any: ['isSuper', 'isMonitor', 'isViceMonitor'], issued: [], grant: null
  },
  {
    key: 'leave.register', label: '代登记 / 撤销请假', group: '请假',
    any: ['isSuper', 'isCommittee'], issued: ['canLeave'], grant: null
  },
  {
    key: 'leave.view', label: '请假看板', group: '请假',
    any: ['isSuper', 'isCommittee', 'isCounselor'], issued: [], grant: null
  },
  {
    key: 'leave.approve', label: '请假审批', group: '请假',
    any: ['isSuper', 'isMonitor', 'isViceMonitor', 'approvePerm'],
    issued: ['canApprove'],
    grant: { column: 'approve_perm', field: 'approvePerm', label: '可审批请假', enabled: true,
      hint: '班长 / 副班长 / 超管本就自带；勾上等于额外授权某人审批本班请假，重新进入小程序即生效。' }
  },
  {
    key: 'roster.edit', label: '名册增改', group: '名册',
    any: ['isSuper', 'isCounselor', 'isMonitor'], issued: ['canRosterEdit'], grant: null
  },
  {
    key: 'position.grant', label: '任命带权职位', group: '名册',
    any: ['isSuper'], issued: ['canGrantPosition'], grant: null
  },
  {
    key: 'fee.manage_class', label: '登记班费消费', group: '班费',
    any: ['isSuper', 'isMonitor', 'isViceMonitor', 'isDutyAdmin', 'fee.class'],
    issued: [],
    grant: { column: 'fee_perms', field: 'feePerms', value: 'class', label: '可登记班费消费', enabled: true,
      group: '班费消费登记' }
  },
  {
    key: 'fee.manage_league', label: '登记团费消费', group: '班费',
    any: ['isSuper', 'isMonitor', 'fee.league'],
    issued: [],
    grant: { column: 'fee_perms', field: 'feePerms', value: 'league', label: '可登记团费消费', enabled: true,
      group: '班费消费登记' }
  },
  {
    key: 'fee.total_class', label: '设置班费总额', group: '班费',
    any: ['isSuper', 'isDutyAdmin'], issued: [], grant: null
  },
  {
    key: 'fee.total_league', label: '设置团费总额', group: '班费',
    any: ['isSuper', 'isMonitor'], issued: [], grant: null
  },
  {
    key: 'notice.publish', label: '发布班级通知', group: '其他',
    any: ['isSuper', 'isCommittee', 'isCounselor'], issued: [], grant: null
  },
  {
    key: 'attendance.edit', label: '课堂点名', group: '其他',
    any: ['isSuper', 'isCommittee', 'isCounselor'], issued: [], grant: null
  },
  {
    key: 'class.manage', label: '班级管理', group: '其他',
    any: ['isSuper', 'isCounselor'], issued: [], grant: null
  },
  {
    key: 'system.super', label: '超级管理员', group: '系统',
    any: ['isSuper'], issued: [], grant: null
  }
];

/** 能力 key → 中文名（给 requirePerm 的错误文案用） */
const LABELS = {};
CAPABILITIES.forEach(function (c) { LABELS[c.key] = c.label; });

/**
 * 由真源推导出三组结果：
 *   effective —— 后端真正放行的能力（云函数守卫用）
 *   entry     —— 小程序入口可见性（course.shift 刻意窄于 effective）
 *   issued    —— auth.login 下发的旧字段（保持向后兼容，前端不用逐个改）
 */
function computePerms(member, predicates) {
  const p = predicates || {};
  const call = function (name) {
    return typeof p[name] === 'function' && !!p[name](member);
  };
  const effective = {}, entry = {}, issued = {};
  CAPABILITIES.forEach(function (c) {
    const on = (c.any || []).some(call);
    effective[c.key] = on;
    entry[c.key] = c.entry ? c.entry.some(call) : on;
    const source = c.issuedFrom === 'entry' ? entry : effective;
    c.issued.forEach(function (name) { issued[name] = source[c.key]; });
  });
  return { effective: effective, entry: entry, issued: issued };
}

/** 单一能力判定（新功能接入点：guard.hasPerm(ctx.member, key)） */
function hasPerm(member, key, predicates) {
  return !!computePerms(member, predicates).effective[key];
}

/** 后台「单独授予权限」区：只返回已启用的列映射，由后端元数据驱动前端渲染 */
function adminGrantCapabilities() {
  return CAPABILITIES.filter(function (c) {
    return c.grant && c.grant.enabled === true;
  }).map(function (c) {
    return {
      key: c.key, label: c.grant.label, group: c.grant.group || c.group,
      field: c.grant.field, value: c.grant.value || null,
      hint: c.grant.hint || ''
    };
  });
}

/** 尚未启用的单授项（后台显示禁用说明，不给死开关） */
function pendingGrants() {
  return CAPABILITIES.filter(function (c) {
    return c.grant && c.grant.enabled === false;
  }).map(function (c) {
    return { key: c.key, label: c.grant.label, note: c.grant.note || '' };
  });
}

module.exports = {
  CAPABILITIES,
  LABELS,
  computePerms,
  hasPerm,
  adminGrantCapabilities,
  pendingGrants
};
