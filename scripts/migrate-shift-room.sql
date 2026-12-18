-- 按周单节/多周临时换教室（2026-12-17 · feishu-mp-single-session-room 功能一）
-- ---------------------------------------------------------------------------
-- 口径：在按周例外表 session_shift 上新增可选列 to_room，仿照历史 to_week 列。
--       只表达「这一周这节课临时换个教室」，原始 session / course 的整学期教室
--       一行不动；撤销即删例外行，自动恢复原教室。
--   to_room = NULL（缺省）→ 沿用原课表教室，行为与升级前完全一致。
--   to_room 有值          → 本周（或 to_week 指定的补课周）优先显示该教室。
-- 判定真源：cloudfunctions/common/week.js 的 loadSessionShifts / resolveSlot /
--           dutySlotOf / incomingOf，与 miniprogram/data/timetable.js 同构。
-- 前端入口：课表页长按课程 →「临时换教室」，保存后重新拉取课表即生效。
--
-- ⚠️ 本环境 TDSQL **不支持** `ADD COLUMN IF NOT EXISTS`，重复执行会报 1060。
--    执行前先探测：SHOW COLUMNS FROM session_shift LIKE 'to_room';
--    有结果 = 已加过，跳过本脚本。
-- ---------------------------------------------------------------------------
ALTER TABLE session_shift
  ADD COLUMN to_room VARCHAR(32) DEFAULT NULL COMMENT '本周临时教室（NULL=沿用原课表教室）';
