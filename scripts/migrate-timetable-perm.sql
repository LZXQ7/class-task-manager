-- 修改课表权·后台单独授予（2026-12-17 · feishu-mp-single-session-room 功能二）
-- ---------------------------------------------------------------------------
-- 口径：与 member.speech_perm / shift_perm / approve_perm 同一套「只额外授予」语义 ——
--       勾上 = 这个人能在小程序课表页看到「编辑 / 删除课次 / 临时换教室」入口并落库；
--       不勾也不会撤销既有权限（超管 / 班长兼团支书 / 副班长本就自带改课表权）。
-- 判定真源：cloudfunctions/common/guard.js 的 hasTimetablePerm / canEditTimetable /
--           requireTimetableEdit，能力声明在 common/perms-registry.js 的 course.edit；
--           前端入口由 auth.login 下发的 profile.canEditTimetable 控制
--           ⇒ 后台改完权限，用户重新进小程序即生效，无需发版/审核。
-- 后台入口：admin-web 成员编辑弹层「单独授予权限（课表）」。
--
-- ⚠️ 本环境 TDSQL **不支持** `ADD COLUMN IF NOT EXISTS`，重复执行会报 1060。
--    执行前先探测：SHOW COLUMNS FROM member LIKE 'timetable_perm';
--    有结果 = 已加过，跳过本脚本。
-- ---------------------------------------------------------------------------
ALTER TABLE member
  ADD COLUMN timetable_perm TINYINT NOT NULL DEFAULT 0 COMMENT '后台单独授予的修改课表权 1=有';
