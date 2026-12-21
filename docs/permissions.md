# 权限体系说明（2026-12-07 · 唯一真源版）

> 本文只描述**现役口径**。唯一机器可读真源是 `cloudfunctions/common/perms-registry.js`（Stage 4C 起源码树只留真源、0 副本，部署期按需物化；改后 `scripts/sync-common.js --for <fn>` 物化、`--clean` 清理）。本文与 `DECISIONS.md` 的当日条目一起看。

## 一、新功能/调权怎么接（一处配置）

1. 在 `perms-registry.js` 的 `CAPABILITIES` 增/改一行：能力 key、中文名、分组、组成它的基础谓词（`any`）、是否下发旧字段（`issued`）、单独授权列映射（`grant`）。
2. 只有**没有现成基础谓词**时，才去 `cloudfunctions/common/guard.js` 加一个纯函数并注册进 `PREDICATES`。
3. 跑 `node scripts/sync-common.js`，再跑 `node scripts/check-perms-registry.js` 与全量门禁。

业务路由用 `guard.requirePerm(ctx, key)` / `guard.hasPerm(ctx.member, key)`；小程序页面用 `app.can(key)`；后台「单独授予权限」区由 `GET /api/perm-capabilities` 自动渲染。**都不需要再写一份角色字面量判断。**

## 二、角色 → 能力矩阵（默认口径）

| 能力 key | 中文 | 默认持有 | 单独授权列 |
|---|---|---|---|
| `duty.schedule` | 值日排班 / 换班审批 / AI 排班 | 超管、生活委员 | 暂无（见第四节） |
| `speech.schedule` | 课前演讲排班 | 超管、生活委员、学习委员 | `speech_perm` |
| `course.shift` | 临时调课 | 超管、学生班委 | `shift_perm` |
| `course.edit` | 修改课表 | 超管、班长兼团支书、副班长 | `timetable_perm` |
| `course.publish` | 课表发布到全班 | 超管、班长兼团支书、副班长 | — |
| `leave.register` | 代登记 / 撤销请假 | 超管、学生班委 | — |
| `leave.view` | 请假看板 | 超管、学生班委、辅导员 | — |
| `leave.approve` | 请假审批 | 超管、班长兼团支书、副班长 | `approve_perm` |
| `roster.edit` | 名册增改（不含删） | 超管、辅导员、班长兼团支书 | — |
| `position.grant` | 任命带权职位 | 仅超管 | — |
| `fee.manage_class` | 登记班费消费 | 超管、班长、副班长、生活委员 | `fee_perms` 中 `class` |
| `fee.manage_league` | 登记团费消费 | 超管、班长 | `fee_perms` 中 `league` |
| `fee.total_class` | 设置班费总额 | 超管、生活委员 | — |
| `fee.total_league` | 设置团费总额 | 超管、班长 | — |
| `notice.publish` / `attendance.edit` | 发通知 / 课堂点名 | 超管、学生班委、辅导员 | — |
| `class.manage` | 班级管理 | 超管、辅导员 | — |
| `system.super` | 超级管理员 | 仅超管 | — |

术语：**学生班委** = role ∈ {ADMIN, MONITOR} 且 group_tag ≠ X；**辅导员** = group_tag = X。X 组不参与学生排班。`course.shift` 刻意保留差异：后端放行班委，小程序入口只给超管与单授者（真源 `entry` 字段显式表达）。

## 三、前端兼容

`auth.login` 同时下发 `perms`（后端有效能力）与 `entryPerms`（入口可见能力），并保留 `canSchedule` / `canSpeech` / `canShift` / `canApprove` / `feeRights` 等旧字段。老缓存 profile 没有新字段时，`app.can(key)` 按能力键回退旧字段，不会凭空越权也不会突然看不到入口。`_identitySig()` 纳入能力位（按 key 排序），后台单独授权后切页即刷新。

## 四、待拍板：值日排班单独授权的新列

当前 `duty.schedule` 的 `grant.enabled = false`：后台只显示「未启用」说明，**不显示会写失败的开关**，线上表未改、数据未动。

若本人拍板启用，需先在**线上数据库**执行（TDSQL 不支持 `IF NOT EXISTS`，先查列再执行）：

```sql
ALTER TABLE member ADD COLUMN duty_schedule_perm TINYINT NOT NULL DEFAULT 0;
```

然后把真源该项改成 `grant: { column: 'duty_schedule_perm', field: 'dutySchedulePerm', label: '可值日排班', enabled: true, hint: '...' }`，并在 `mod-member.js` 的 `validate` / `updateMember` / `addMember` 三处补同款白名单校验与剥离（与 `approve_perm` 同构）。**上述 SQL 未执行、不得由自动化擅自执行。**

## 五、本轮安全边界

- 无 grant 权限的后台账号新增成员时，`feePerms` / `speechPerm` / `shiftPerm` / `approvePerm` / `timetablePerm` 五项一律静默剥离（`addMember` 与 `updateMember` 双闸）。
- 所有能力只决定入口显隐，真正拦截永远在云函数守卫侧。
- 只读能力清单接口挂 `members.view`，不写库、不进演示写名单。
