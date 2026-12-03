-- 课堂考勤记录（2026-12-03 飞书新需求）
-- ---------------------------------------------------------------------------
-- 口径：
--   · 一行 = 某班某课次某上课日某成员的一条考勤状态；保存按主键 upsert 覆盖，
--     不堆历史 —— 重复点名/二次修改只改同一行，控制表膨胀。
--   · 主键含 class_date：调课/补课会让同一 session_id 落到不同日期，
--     只按 session_id 定位会串日期（M5 状态语义漂移）。
--   · 不存请假与事由：请假是 leave_request 的权威数据，由 adjust.leaveBoard
--     现算带出（撤销后自动消失），考勤表只记班委现场点的 NORMAL/LATE/ABSENT。
--   · status 白名单：NORMAL（正常，可由「正常」主动清除异常）/ LATE（迟到，
--     late_minutes>0）/ ABSENT（旷课/缺勤）。
--
-- ⚠️ TDSQL 没有 ADD COLUMN IF NOT EXISTS，建表用 CREATE TABLE IF NOT EXISTS（幂等）。
--    本脚本只建表、不写任何数据；线上执行须本人在回执中拍板后引。
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS attendance (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  class_id     INT            NOT NULL COMMENT '班级 id',
  session_id   INT            NOT NULL COMMENT '课次 id（course.id）',
  class_date   DATE           NOT NULL COMMENT '实际上课日期（调课后按真实落位）',
  member_id    INT            NOT NULL COMMENT '被点名成员 id',
  status       VARCHAR(10)    NOT NULL DEFAULT 'NORMAL' COMMENT 'NORMAL/LATE/ABSENT',
  late_minutes INT            NOT NULL DEFAULT 0 COMMENT '迟到分钟数，仅 LATE 有效',
  updated_by   INT            NOT NULL DEFAULT 0 COMMENT '最后点名操作人 member id',
  created_at   DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_att (class_id, session_id, class_date, member_id),
  KEY idx_att_class_date (class_id, class_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='课堂考勤记录（班委手动点名，非学校官方考勤）';
