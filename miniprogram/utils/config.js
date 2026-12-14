/**
 * 小程序端可配置常量（唯一真源）。
 * 历史发版长注已归档至 docs/archive/CONFIG-HISTORY-COMMENTS.md。
 */

/** 订阅消息模板 ID（值日提醒 · 留空自动降级） */
const SUBSCRIBE_TEMPLATE_ID = 'jU9_n9F15wuTab9dQyehEGrd9fprneyXTiYt3dm0xok';

/** 订阅消息模板 ID（班级通知 · 留空自动降级） */
const NOTICE_TEMPLATE_ID = '';

/** 通知提醒点开后落到的小程序页面 */
const NOTICE_PAGE = 'pkg-affairs/notice/index';

/** 对外版本号（唯一真源，按 scripts/bump-version.js 末位递增） */
const APP_VERSION = '1.0.9.52';

/** ICP 备案号与工信部查询地址（我的 → 关于） */
const ICP_NO = '<ICP_NO>';
const MIIT_URL = 'https://beian.miit.gov.cn';

/** 课表默认班最后兜底常量（示例班级A，仅班级列表为空/profile 未就绪时兜底） */
const TIMETABLE_CLASS_ID = 3;

/** 深色模式总开关（true = 开启；主题真源为页面 tClass，禁 @media prefers-color-scheme） */
const DARK_MODE_ENABLED = true;

module.exports = {
  SUBSCRIBE_TEMPLATE_ID,
  NOTICE_TEMPLATE_ID,
  NOTICE_PAGE,
  APP_VERSION,
  ICP_NO,
  MIIT_URL,
  TIMETABLE_CLASS_ID,
  DARK_MODE_ENABLED
};
