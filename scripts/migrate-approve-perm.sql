-- 请假审批权·后台单独授予（2026-12-02 用户要求）
-- ---------------------------------------------------------------------------
-- 口径：与 member.shift_perm / speech_perm 同一套「只额外授予」语义 ——
--       勾上 = 这个人能在小程序「请假」页看到「审批」页签并审批本班请假；
--       不勾也不会撤销既有权限（班长 / 副班长 / 超管本就有审批权）。
-- 判定真源：cloudfunctions/common/guard.js 的 hasApprovePerm / isLeaveApprover；
--           小程序入口由 auth.login 下发的 profile.canApprove 控制
--           ⇒ 后台改完权限，用户重新进小程序即生效，无需发版/审核。
--           真正拦截在 adjust.leaveApprove 的 guard.isLeaveApprover。
-- 后台入口：admin-web 成员编辑弹层「单独授予权限（请假审批）」。
--
-- ⚠️ 本环境 TDSQL **不支持** `ADD COLUMN IF NOT EXISTS`，重复执行会报 1060。
--    执行前先探测：SHOW COLUMNS FROM member LIKE 'approve_perm';
--    有结果 = 已加过，跳过本脚本。
-- ---------------------------------------------------------------------------
ALTER TABLE member
  ADD COLUMN approve_perm TINYINT NOT NULL DEFAULT 0 COMMENT '后台单独授予的请假审批权 1=有';
