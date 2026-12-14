-- Phase 1 / P1-5：补齐高频查询缺失的 8 个复合索引（2026-12-08）
-- ⚠️ 本文件只落盘，不代表已执行。严禁由 Agent 连接线上数据库执行；
--    须由本人在维护窗口授权后手工执行，并先做下方探查与执行后复核。
-- 约定：MySQL 5.7+/8.0，utf8mb4；ADD INDEX 幂等性由「先探查、缺才加」保证。

-- ── 探查（执行前）：确认哪些索引已存在，避免重复添加 ──────────────────
-- SELECT table_name, index_name, seq_in_index, column_name
--   FROM information_schema.statistics
--  WHERE table_schema = DATABASE()
--    AND index_name IN ('idx_class_week','idx_member_class_date','idx_class_status_date',
--                       'idx_class_id','idx_pub_id','idx_audit_trace','idx_openid')
--  ORDER BY table_name, index_name, seq_in_index;

-- ── 迁移（8 条，按需取用；已存在的先跳过）──────────────────────────────

-- 1. duty：按班级 + 周次取排班（duty.today / weekDuty 高频过滤）
ALTER TABLE `duty` ADD INDEX `idx_class_week` (`class_id`, `week`);

-- 2. duty：我的值日按成员 + 班级 + 日期（deriveMyDuties / myStats / myList）
ALTER TABLE `duty` ADD INDEX `idx_member_class_date` (`member_id`, `class_id`, `class_date`);

-- 3. leave_request：请假看板按班 + 状态 + 日期区间
ALTER TABLE `leave_request` ADD INDEX `idx_class_status_date` (`class_id`, `status`, `start_date`, `end_date`);

-- 4. notice_msg：按班级 + id 倒序取通知列表
ALTER TABLE `notice_msg` ADD INDEX `idx_class_id` (`class_id`, `id`);

-- 5. notice_msg：按发布人 + id 取「我发布的」回执明细
ALTER TABLE `notice_msg` ADD INDEX `idx_pub_id` (`publisher_id`, `id`);

-- 6. attachment：内容安全回扫按 audit_trace 过滤
ALTER TABLE `attachment` ADD INDEX `idx_audit_trace` (`audit_trace`);

-- 7. usage_event：使用统计按 openid 汇总
ALTER TABLE `usage_event` ADD INDEX `idx_openid` (`openid`);

-- 8. session_shift：临时调课按班级 + 周次解析（loadSessionShifts 已按班过滤）
ALTER TABLE `session_shift` ADD INDEX `idx_class_week` (`class_id`, `week`);

-- ── 复核（执行后）：确认 8 个索引全部到位 ───────────────────────────────
-- SELECT table_name, index_name, GROUP_CONCAT(column_name ORDER BY seq_in_index) AS cols
--   FROM information_schema.statistics
--  WHERE table_schema = DATABASE()
--    AND index_name IN ('idx_class_week','idx_member_class_date','idx_class_status_date',
--                       'idx_class_id','idx_pub_id','idx_audit_trace','idx_openid')
--  GROUP BY table_name, index_name
--  ORDER BY table_name, index_name;

-- ── 复核（可选）：确认新增索引命中，未出现 ALL 全表扫描 ──────────────────
-- EXPLAIN SELECT * FROM duty WHERE class_id = 1 AND week = 5;
-- EXPLAIN SELECT * FROM duty WHERE member_id = 1 AND class_id = 1 AND class_date = '2026-12-08';
-- EXPLAIN SELECT id FROM notice_msg WHERE class_id = 1 ORDER BY id DESC LIMIT 100;
