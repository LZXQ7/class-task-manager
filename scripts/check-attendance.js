#!/usr/bin/env node
/**
 * 课堂考勤门禁（2026-12-03 飞书新需求）
 * =============================================================
 * 静态锁住前后端接线（M1 同源多点），并真跑 home 的 _buildCourseInfo 验证
 * 迟到/旷课分段、空段省略、请假去重、课次适用组过滤。
 * 自带变异自证：改坏任一关键锚点必须翻红，避免「拿好样本当坏样本」的 M2 假绿。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const P = {
  adjust: 'cloudfunctions/adjust/index.js',
  attCore: 'cloudfunctions/common/attendance-core.js',
  api: 'miniprogram/utils/api.js',
  review: 'cloudfunctions/common/review-demo.js',
  sql: 'scripts/migrate-attendance.sql',
  home: 'miniprogram/pages/home/index.js',
  // 2026-12-09：课堂情况文本拼装单一真源（行为回放从此处抽，判据不删）
  course: 'miniprogram/utils/course-info-text.js',
  homeWxml: 'miniprogram/pages/home/index.wxml',
  rosterJs: 'miniprogram/pkg-manage/roster/index.js',
  rosterWxml: 'miniprogram/pkg-manage/roster/index.wxml',
  pageJs: 'miniprogram/pkg-manage/attendance/index.js',
  pageWxml: 'miniprogram/pkg-manage/attendance/index.wxml',
  pageWxss: 'miniprogram/pkg-manage/attendance/index.wxss',
  pageJson: 'miniprogram/pkg-manage/attendance/index.json',
  histJs: 'miniprogram/pkg-manage/attendance-history/index.js',
  histWxml: 'miniprogram/pkg-manage/attendance-history/index.wxml',
  histWxss: 'miniprogram/pkg-manage/attendance-history/index.wxss',
  modAtt: 'cloudfunctions/admin-web/lib/mod-attendance.js',
  adminIdx: 'cloudfunctions/admin-web/index.js',
  adminMod: 'cloudfunctions/admin-web/lib/mod-attendance.js',
  adminApp: 'cloudfunctions/admin-web/public/app.js',
  appJson: 'miniprogram/app.json',
  legal: 'miniprogram/data/legal.js'
};
const load = () => { const o = {}; Object.keys(P).forEach((k) => { o[k] = read(P[k]); }); return o; };

const reviewCopies = [];
(function walk(dir) {
  fs.readdirSync(dir).forEach((n) => {
    const p = path.join(dir, n);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p);
    else if (n === 'review-demo.js') reviewCopies.push(p);
  });
})(path.join(ROOT, 'cloudfunctions'));

function fails(S) {
  const out = [];
  const ck = (c, m) => { if (!c) out.push(m); };

  /* ---- 后端 ---- */
  ck(/attendanceList:\s*\{[\s\S]*?auth:\s*\{\s*needBind:\s*true/.test(S.adjust), 'adjust.attendanceList 存在且需登录');
  ck(/attendanceSave:\s*\{[\s\S]*?auth:\s*\{\s*needBind:\s*true/.test(S.adjust), 'adjust.attendanceSave 存在且需登录');
  ck(/function requireAttendanceEdit\(ctx\)[\s\S]*?guard\.isSuper\(me\)\s*\|\|\s*guard\.isCommittee\(me\)\s*\|\|\s*guard\.isCounselor\(me\)\s*\|\|\s*guard\.isMonitor\(me\)/.test(S.adjust),
    '点名权 = canLeave ∪ canRosterEdit 的后端同款（超管/班委/辅导员/班长）');
  ck(/ON DUPLICATE KEY UPDATE status = VALUES\(status\)/.test(S.adjust), '保存按唯一键 upsert 覆盖，不堆历史');
  ck(/class_id = \?[\s\S]{0,240} AND id IN \(/.test(S.adjust), '保存校验目标为本班在读学生');
  ck(/AND group_tag <> 'X'/.test(S.adjust) && /notTest\(''\)/.test(S.adjust), '保存排除辅导员与测试账号');
  ck(/FROM attendance WHERE class_id = \? AND class_date = \?/.test(S.adjust), '读取按班级 + 上课日过滤');
  ck(/attendanceList: C\('adjust', 'attendanceList'\)/.test(S.api) && /attendanceSave: C\('adjust', 'attendanceSave'\)/.test(S.api),
    'api.js 注册两条考勤接口');

  /* ---- 演示班写名单（Stage 4C：源码树 0 副本滞留，仅留唯一真源 + sync-common 打包一致） ---- */
  const diskCopies = reviewCopies.map((p) => fs.readFileSync(p, 'utf8'));
  ck(reviewCopies.length === 1 && reviewCopies[0].replace(/\\/g, '/').endsWith('/cloudfunctions/common/review-demo.js'),
    'review-demo.js 仅存唯一真源（源码树 0 份业务副本滞留）');
  ck(diskCopies.every((s) => s === S.review) && /--for/.test(read('scripts/sync-common.js')),
    '唯一真源与内存口径一致且 sync-common 支持按需物化');
  ck(/'attendanceSave'/.test(S.review), 'attendanceSave 已进演示班写名单');

  /* ---- SQL 迁移 ---- */
  ck(/CREATE TABLE IF NOT EXISTS attendance\s*\(/.test(S.sql), 'SQL 建 attendance 表且幂等');
  ck(/UNIQUE KEY uk_att \(class_id, session_id, class_date, member_id\)/.test(S.sql), '唯一键含 class_date（防补课串日期）');
  ck(/status\s+VARCHAR\(10\)/.test(S.sql) && /NORMAL\/LATE\/ABSENT/.test(S.sql), '状态白名单写在表定义里');

  /* ---- 新页面 ---- */
  const appPages = require('./lib/mp-paths').allAppPages(S.appJson);
  ck(appPages.includes('pkg-manage/attendance/index'), 'app.json 注册 pkg-manage/attendance/index');
  ['pageJs', 'pageWxml', 'pageJson'].forEach((k) => ck(!!S[k], P[k] + ' 存在'));
  // 2026-12-04：离开守卫（guardShow）与点名弹层共用滚动锁与 sheet-open，但开关独立
  ck(/<page-meta page-style="\{\{\(sheetShow \|\| guardShow\) \? 'overflow:hidden' : ''\}\}"><\/page-meta>/.test(S.pageWxml), '新页唯一 page-meta 覆盖点名弹层与离开守卫');
  ck(/<nav-bar[^>]*show-back="\{\{true\}\}"[^>]*sheet-open="\{\{sheetShow \|\| guardShow\}\}"/.test(S.pageWxml), '新页有返回键且 sheet-open 接线（含守卫）');
  ck(/onSessionTap/.test(S.pageJs) && /onDateChange/.test(S.pageJs) && /onGroupFilterChange/.test(S.pageJs), '新页支持选课次 / 选日期 / 唯一分组筛选');
  ck(/noText: pad2\(m\.seq\)/.test(S.pageJs), '卡片显示学号后两位（补零）');
  ck(/public: this\.data\.canManage \? 'manage' : 'read'/.test(S.pageJs),
    '名单档位与成员页同源：班委走 read，超管/辅导员走 manage（否则名单恒空）');
  ck(/width: calc\(25% - 16rpx\)/.test(read('miniprogram/pkg-manage/attendance/index.wxss')), '自适应矩形小卡布局');
  ck(/LATE_PRESETS = \[1, 2, 3, 5, 10, 15\]/.test(S.pageJs), '迟到常用分钟档位 + 自定义输入');
  ck(/scoped\.map\(\(m\) =>/.test(S.pageJs), '保存覆盖课次适用组全部成员，不被筛选漏掉');

  /* ---- 当天课次 + 分组筛选默认本账号（1.0.9.25 改钉真源 classDate，深锁见 check-attendance-date.js） ---- */
  ck(/api\.courseListWeek\(this\._payload\(\{ week: wk \}\)/.test(S.pageJs), '课次走 course.listWeek 真源（含周次规则/调课）');
  ck(/if \(!s\.classDate \|\| s\.classDate !== date\) return false;/.test(S.pageJs), '按 classDate 过滤当天实际生效课次');
  ck(/const wk = this\._weekOf\(this\.data\.date\)/.test(S.pageJs), '按所选日期算周次');
  ck(/const scopeParam = hasScope \? \(\(o\.scope === 'A' \|\| o\.scope === 'B'\) \? o\.scope : 'ALL'\) : '';/.test(S.pageJs) &&
    /const initGroup = scopeParam \|\| g \|\| 'ALL';/.test(S.pageJs) &&
    /groupFilter: initGroup/.test(S.pageJs),
    '直达课次适用组优先；无直达参数时默认跟随本账号分组，无 A/B 回落全体');
  ck(/onGroupFilterChange/.test(S.pageJs) && /bind:change="onGroupFilterChange"/.test(S.pageWxml) &&
    /value="\{\{groupFilter\}\}"/.test(S.pageWxml),
    '唯一分组筛选 handler 已接线到 segmented');
  ck(/weekdayText: util\.weekdayShort\(util\.weekdayOfNum\(date\)\)/.test(S.pageJs) && /周\{\{weekdayText\}\}/.test(S.pageWxml),
    '当天星期文案从 date 现算并展示（禁止悬空 dow）');

  /* ---- 分组去重 + 人数居中 + 历史考勤（2026-12-03 新需求） ---- */
  ck(!/onFilterChange|value="\{\{filter\}\}"/.test(S.pageWxml), '下方不再有第二处分组切换入口');
  ck(/class="at-count-row"/.test(S.pageWxml) && /\.at-count\s*\{[^}]*text-align:\s*center/.test(S.pageWxss),
    '应点人数只读派生且居中显示');
  ck(/const scoped = \(this\.data\.members \|\| \[\]\)\.filter\(\(m\) => group === 'ALL' \|\| m\.groupTag === group\)/.test(S.pageJs),
    '保存覆盖当前可见组全部成员（不被筛选漏人，也不写错组）');
  ck(/const group = s && \(s\.scope === 'A' \|\| s\.scope === 'B'\) \? s\.scope : this\.data\.groupFilter/.test(S.pageJs),
    '点分组课自动吸附唯一开关，避免切组后名单不变（M5）');
  ck(/padding: 16rpx 32rpx 24rpx/.test(S.pageWxss) &&
    /env\(safe-area-inset-bottom\)/.test(S.pageWxss),
    '点名面板状态区左右留白 + 底部按钮安全区留白');
  ck(/onHistoryOpen/.test(S.pageJs) && /\/pkg-manage\/attendance-history\/index/.test(S.pageJs) &&
    appPages.includes('pkg-manage/attendance-history/index'),
    '考勤页有历史入口且新页已注册');
  ck(/attendanceHistory:\s*\{[\s\S]*?guard\.requireLeaveView\(ctx\)/.test(S.adjust) &&
    /attendanceHistoryDetail:\s*\{[\s\S]*?guard\.requireLeaveView\(ctx\)/.test(S.adjust),
    '历史查询两条后端 action 只读同闸（班级隔离）');
  ck(/attendanceHistory: C\('adjust', 'attendanceHistory'\)/.test(S.api) &&
    /attendanceHistoryDetail: C\('adjust', 'attendanceHistoryDetail'\)/.test(S.api) &&
    /api\.attendanceHistory\(/.test(S.histJs) && /api\.attendanceHistoryDetail\(/.test(S.histJs),
    '历史页前后端 API 接线完整');
  ck(/empty-state/.test(S.histWxml) && /skeleton/.test(S.histWxml), '历史页有加载态与空态');

  /* ---- 迟到分钟选填 + 历史明细只显示三类（2026-12-03 增量） ---- */
  ck(/function normLate\(n\)[\s\S]{0,140}return v > 0 \? Math\.min\(120, Math\.max\(1, Math\.round\(v\)\)\) : 0;/.test(S.pageJs),
    '前端 normLate 纯函数：未填=0、填了收敛 1~120（M5 单一真源）');
  ck(/actLateMinutes: 0,\s*\n\s*actLateCustom: ''/.test(S.pageJs), '点名弹层默认不预选迟到分钟档位');
  ck(/const same = !this\.data\.actLateCustom && this\.data\.actLateMinutes === n;/.test(S.pageJs) &&
    /actLateMinutes: same \? 0 : n/.test(S.pageJs), '再点已选档位可取消选中（回到不填）');
  ck(/tag = normLate\(a\.lateMinutes\) > 0 \? \('迟到 ' \+ normLate\(a\.lateMinutes\) \+ ' 分'\) : '迟到';/.test(S.pageJs),
    '卡片角标：>0 才拼分钟，未填只显示「迟到」（不出现「迟到 0 分」）');
  ck(/const minutes = status === 'LATE' \? normLate\(raw\) : 0;/.test(S.pageJs), 'onActSave 允许 LATE + 0 分钟');
  ck(/lateMinutes: st === 'LATE' \? normLate\(a\.lateMinutes\) : 0/.test(S.pageJs), 'onSaveAll 允许 LATE + 0 分钟');
  ck(/迟到分钟（选填，可不填）/.test(S.pageWxml) && /不填只记「迟到」/.test(S.pageWxml),
    '点名面板明确标注「选填 / 可不填」');
  ck(/hint: '分钟数选填，可不填'/.test(S.pageJs), '状态选项提示语标明选填');
  ck(/rawLate > 0 \? Math\.min\(120, Math\.max\(1, Math\.round\(rawLate\)\)\) : 0/.test(S.adjust),
    '后端 attendanceSave 放宽：LATE 允许 0，填了收敛 1~120');
  ck(/AND a\.status <> 'NORMAL'/.test(S.attCore) && /attCore\.queryHistoryDetail\(/.test(S.adjust), '后端历史明细 SQL 排除正常出勤者');
  ck(/\.filter\(\(x\) => x\.status === 'LEAVE' \|\| x\.status === 'LATE' \|\| x\.status === 'ABSENT'\)/.test(S.histJs),
    '历史明细前端防御过滤：仅请假/迟到/旷课（兼容后端未部署）');
  ck(/本节课全勤，无请假、迟到、旷课/.test(S.histWxml), '历史明细空态明确提示全勤');
  ck(/extraText: x\.status === 'LATE' && Number\(x\.lateMinutes\) > 0/.test(S.histJs),
    '历史明细迟到分钟 >0 才拼分钟（不出现「迟到 0 分」）');

  /* ---- 2026-12-04 全链路 4 处缺陷（M1 同源多点 / M3 静默失败 / M5 状态语义） ---- */
  // ① 写入：课次 scope 是硬边界；请假人未显式点选不写 NORMAL
  ck(/const scope = s\.scope === 'A' \|\| s\.scope === 'B' \? s\.scope : '';/.test(S.pageJs),
    'onSaveAll 以课次 scope 为硬边界（单组课不跨组写入）');
  ck(/const group = scope \|\| this\.data\.groupFilter \|\| 'ALL';/.test(S.pageJs),
    '保存范围不被 groupFilter 反向污染');
  ck(/if \(lv\[m\.id\] && !explicit\[m\.id\]\) return null;/.test(S.pageJs),
    '请假人未显式点选不默认写 NORMAL（请假为权威真源）');
  ck(/this\._explicitIds\[id\] = 1;/.test(S.pageJs), '显式点名有追踪，可覆盖请假');
  // ② 首屏 / 切日期自动吸附；手动切组不吸附
  ck(/_applySessions\(snapGroup\)/.test(S.pageJs) && (S.pageJs.split('this._applySessions(true)').length - 1) >= 2,
    '首屏 / 切日期 / 切课次自动吸附课次适用组');
  /* 2026-12-17 方案3：切组同时复位连续快标态，判据随实现同步、语义不缩水 */
  ck(/groupFilter: key, searchKey: '', onlyAbnormal: false, statusFilter: '', onlyDirty: false, quickMode: 'off', quickLateMinutes: 0, sheetShow: false \}, \(\) => this\._applySessions\(\)\);/.test(S.pageJs),
    '手动切 groupFilter 不吸附，仍能查看其它组课次（并重置展示筛选态）');
  // ③ 两端读端同源：走 common/attendance-core 单一真源（课次 scope 过滤 + 请假权威去重）
  ck(/const gt = String\(x\.groupTag \|\| ''\);/.test(S.attCore) &&
    /if \(\(y\.scope === 'A' \|\| y\.scope === 'B'\) && gt !== y\.scope\) return;/.test(S.attCore) &&
    /attCore\.queryHistory\(/.test(S.adjust),
    'adjust 汇总按课次 scope 过滤请假，不串组');
  ck(/AND NOT EXISTS \([\s\S]{0,200}leave_request/.test(S.attCore) &&
    /attCore\.queryHistory\(/.test(S.adjust) &&
    /attCore\.queryHistory\(/.test(S.adminMod),
    '两端汇总把请假人从出勤扣除，消除重复计数');
  ck(/if \(scope\) \{ sql \+= ' AND m\.group_tag = \?'; args\.push\(scope\); \}/.test(S.attCore) &&
    /if \(scope\) \{ ls \+= ' AND m\.group_tag = \?'; la\.push\(scope\); \}/.test(S.attCore) &&
    /attCore\.queryHistoryDetail\(/.test(S.adjust),
    'adjust 明细考勤与请假都按课次 scope 过滤');
  ck(/if \(scope\) \{ sql \+= ' AND m\.group_tag = \?'; args\.push\(scope\); \}/.test(S.attCore) &&
    /if \(scope\) \{ ls \+= ' AND m\.group_tag = \?'; la\.push\(scope\); \}/.test(S.attCore) &&
    /AND a\.status <> 'NORMAL'/.test(S.attCore) &&
    /attCore\.queryHistoryDetail\(/.test(S.adminMod),
    'admin-web 明细与 adjust 同口径（scope 过滤 + 请假覆盖 NORMAL）');
  // ④ 历史标签小写类名 + 后台三处展示
  ck(/statusClass: 'hs-d-tag ' \+ String\(x\.status \|\| ''\)\.toLowerCase\(\)/.test(S.histJs) &&
    /class="\{\{d\.statusClass\}\}"/.test(S.histWxml) &&
    !/class="hs-d-tag \{\{d\.status\}\}"/.test(S.histWxml),
    '历史异常标签 JS 算完整小写类名，WXML 不再动态拼前缀');
  ck(/var day = v\.date \|\| v\.classDate \|\| '';/.test(S.adminApp) &&
    /esc\(day\)/.test(S.adminApp) && !/esc\(v\.classDate\)/.test(S.adminApp),
    '后台明细标题读后端实际返回的 date（classDate 仅作兜底）');
  ck(/Number\(r\.lateMinutes\) > 0 \? \('迟到 ' \+ r\.lateMinutes \+ ' 分'\) : '迟到'/.test(S.adminApp),
    '后台迟到 0 分钟只显示「迟到」');
  ck(/var leaveReason = \{ PUBLIC: '公假', SICK: '病假', PERSONAL: '事假', OTHER: '其他' \};/.test(S.adminApp) &&
    /leaveReason\[r\.reason\] \|\| '请假'/.test(S.adminApp),
    '后台请假原因中文映射 + 未知兜底');

  /* 行为回放：normLate 真跑，钉死选填语义 */
  const nm = /function normLate\(n\) \{[\s\S]*?\n\}/.exec(S.pageJs);
  ck(!!nm, '能抽到 normLate 函数体');
  if (nm) {
    const norm = new Function('return ' + nm[0])();
    ck(norm(0) === 0 && norm('') === 0 && norm(null) === 0, 'normLate：未填/0 = 0');
    ck(norm(5) === 5 && norm('5') === 5, 'normLate：档位值原样保留');
    ck(norm(1) === 1 && norm(120) === 120 && norm(200) === 120, 'normLate：1~120 收敛');
    ck(norm(-3) === 0, 'normLate：负数按未填处理');
  }

  /* ---- 2026-12-04 方案一：防误丢 + 首页 1 跳直达（纯前端） ---- */
  ck(/onCourseInfoGoAtt/.test(S.home) && /catchtap="onCourseInfoGoAtt"/.test(S.homeWxml) &&
    /wx:if="\{\{canCourseInfo && canLeave\}\}" class="ci-go"/.test(S.homeWxml) &&
    /wx\.navigateTo\(\{[\s\S]{0,300}\/pkg-manage\/attendance\/index/.test(S.home),
    '首页课堂情况「去考勤」1 跳直达且权限门控（canCourseInfo && canLeave）');
  ck(/courseInfoDate: util\.todayStr\(\)/.test(S.home) &&
    /courseInfoSessionId: Number\(s\.sessionId\) \|\| Number\(s\.id\) \|\| 0/.test(S.home) &&
    /courseInfoScope:/.test(S.home),
    '直达携带 date / sessionId / scope 与考勤页 onLoad 对齐');
  ck(/const target = this\._targetSessionId \|\| 0;/.test(S.pageJs) &&
    /if \(idx >= 0\) this\._targetSessionId = 0;/.test(S.pageJs),
    '按 sessionId 精确定位直达课次，找到后清目标不干扰后续切课');
  ck(/this\._savedAtt = this\._snapAtt\(\)/.test(S.pageJs) &&
    /const onlyDirty = !!\(this\.data\.onlyDirty && dc > 0\);/.test(S.pageJs) &&
    /dirtyCount: dc/.test(S.pageJs) &&
    /  _dirtyOf\(\) \{/.test(S.pageJs),
    '_savedAtt 基线快照 + dirtyCount 变更追踪（局部 onlyDirty/dc 同源）');
  ck(/if \(this\._guardThen\(\(\) => this\._doSessionTap\(i\)\)\) return;/.test(S.pageJs) &&
    /if \(this\._guardThen\(\(\) => this\._doDateChange\(d\)\)\) return;/.test(S.pageJs) &&
    /if \(this\._guardThen\(\(\) => this\._doGroupFilter\(key\)\)\) return;/.test(S.pageJs) &&
    /if \(this\._guardThen\(\(\) => wx\.navigateBack\(\)\)\) return;/.test(S.pageJs),
    '切课/切日期/切组/返回四条路径全部先过守卫');
  ck(/guardShow/.test(S.pageWxml) && /<dialog/.test(S.pageWxml) &&
    /"dialog": "\.\.\/\.\.\/components\/dialog\/index"/.test(read('miniprogram/pkg-manage/attendance/index.json')),
    '离开确认走站内 dialog（组件已注册）');
  ck(!/wx\.showModal/.test(S.pageJs), '点名页不用原生 wx.showModal 白板弹窗');
  ck(/wx\.enableAlertBeforeUnload/.test(S.pageJs) && /wx\.disableAlertBeforeUnload/.test(S.pageJs),
    '系统右滑/物理返回兜底，且无脏数据时及时关闭');
  ck(/statusCounts/.test(S.pageJs) && /statusCounts\.normal/.test(S.pageWxml) &&
    /statusCounts\.absent/.test(S.pageWxml),
    '实时状态计数栏正常/请假/迟到/旷课齐全');
  ck(/onSearchInput/.test(S.pageJs) && /onOnlyAbnormalTap/.test(S.pageJs) &&
    /只改 viewMembers/.test(S.pageJs) &&
    /const scoped = \(this\.data\.members \|\| \[\]\)\.filter/.test(S.pageJs),
    '搜索/仅看异常只作用展示层，保存集合仍按 groupFilter 派生');
  ck(/if \(lv\[m\.id\] && !explicit\[m\.id\]\) return null;/.test(S.pageJs),
    '请假人未显式点选不写考勤表（协查缺陷①：不重复算出勤）');
  ck(/dirtyCount \? '保存考勤（' \+ dirtyCount \+ ' 处未保存）'/.test(S.pageWxml),
    '主保存按钮实时显示未保存变更数');

  /* ---- 2026-12-04 方案二：历史按成员汇总 + 快捷时段（前端 + adjust/admin-web 只读） ---- */
  ck(/attendanceMemberStats:\s*\{[\s\S]*?guard\.requireLeaveView\(ctx\)/.test(S.adjust) &&
    /attendanceMemberDetail:\s*\{[\s\S]*?guard\.requireLeaveView\(ctx\)/.test(S.adjust),
    '两条成员只读 action 走 requireLeaveView + resolveClassId 班级隔离');
  ck(/AND \(s\.group_scope IS NULL OR s\.group_scope = '' OR s\.group_scope = m\.group_tag\)/.test(S.attCore) &&
    /attCore\.queryMemberStats\(/.test(S.adjust),
    '成员聚合 JOIN session 做课次 group_scope 隔离（协查缺陷②）');
  const memberSec = S.attCore.slice(S.attCore.indexOf('async function queryMemberStats'));
  ck(!/SUM\(a\.status = 'NORMAL'\)/.test(memberSec) &&
    /SUM\(a\.status = 'ABSENT'\) AS absentCount/.test(memberSec),
    '成员聚合只收 ABSENT/LATE，不把 NORMAL 计入异常');
  ck(/attendanceMemberStats: C\('adjust', 'attendanceMemberStats'\)/.test(S.api) &&
    /attendanceMemberDetail: C\('adjust', 'attendanceMemberDetail'\)/.test(S.api) &&
    /api\.attendanceMemberStats\(/.test(S.histJs) && /api\.attendanceMemberDetail\(/.test(S.histJs),
    '成员汇总/明细前后端 API 接线完整');
  ck(/quickRanges/.test(S.histJs) && /_rangeOf\(/.test(S.histJs) &&
    /cfg\.termStart/.test(S.histJs) &&
    /dateFrom: r\.from, dateTo: r\.to, quickRange: kind/.test(S.histJs),
    '本周/本月/本学期快捷区间，本学期起日与 config.termStart 同源');
  ck(/viewModes/.test(S.histJs) && /\{\{viewMode === 'session'\}\}/.test(S.histWxml) &&
    /\{\{viewMode === 'member'\}\}/.test(S.histWxml) &&
    /bind:change="onViewModeChange"/.test(S.histWxml),
    '按课次/按成员双视图切换接线');
  ck(/statusKey: String\(x\.status/.test(S.histJs) && /\{\{d\.statusKey\}\}/.test(S.histWxml) &&
    /\.hs-d-tag\.leave/.test(S.histWxss) && /\.hs-d-tag\.absent/.test(S.histWxss),
    '异常标签类名 JS 算好小写并补齐 WXSS（协查缺陷③：类名失效）');
  ck(/memberStats,\s*memberDetail/.test(S.modAtt) &&
    /app\.get\('\/api\/attendance\/member-stats', requirePerm\('attendance'\)/.test(S.adminIdx) &&
    /app\.get\('\/api\/attendance\/member-detail', requirePerm\('attendance'\)/.test(S.adminIdx) &&
    /data-at-view="member"/.test(S.adminApp) &&
    /api\('\/api\/attendance\/member-stats\?'/.test(S.adminApp),
    '后台按成员只读视图（模块 + 两路由 + 前端切换）同口径');
  ck(/atLeaveText\(r\.reason\)/.test(S.adminApp) &&
    /v\.date \|\| v\.classDate/.test(S.adminApp) &&
    /Number\(r\.lateMinutes\) > 0 \? \('迟到 '/.test(S.adminApp),
    '后台明细请假中文码 + 补日期 + 迟到 0 分修复（协查缺陷④）');

  /* ---- 成员与分组页入口 ---- */
  const actions = /<view wx:if="\{\{canRosterEdit \|\| canLeave\}\}" class="mb-actions">([\s\S]*?)<\/view>\s*<!-- 筛选/.exec(S.rosterWxml);
  ck(!!actions, '能定位成员页按钮行');
  if (actions) {
    ck(/onAttendanceOpen/.test(actions[1]) && />考勤<\/view>/.test(actions[1]), '按钮行含「考勤」入口');
    ck(!/onImportOpen/.test(actions[1]), '按钮行不再含「导入名单」入口');
    ck(/canLeave \|\| canRosterEdit/.test(actions[1]), '考勤入口权限 = canLeave || canRosterEdit');
  }
  ck(/onAttendanceOpen\(\)[\s\S]{0,400}wx\.navigateTo\(\{[\s\S]{0,200}\/pkg-manage\/attendance\/index/.test(S.rosterJs), '入口跳转考勤页');

  /* ---- 首页联动（静态） ---- */
  ck(/api\.attendanceList\([\s\S]{0,300}sessionId/.test(S.home), '课堂情况补拉该课次考勤');
  ck(/\.catch\(\(\) => \{ this\._courseAtt = \[\]; \}\)/.test(S.home), '考勤失败降级为空，不阻塞课堂情况');
  ck(/const attList = this\._courseAtt \|\| \[\];/.test(S.home), '首页包装层取显式考勤入参并交给单一真源');

  /* ---- 法律文本与实际能力一致 ---- */
  ck(!/不提供打卡、考勤或身份核验功能/.test(S.legal), '用户协议不再声称「不提供考勤」');
  ck(/课堂考勤记录：/.test(S.legal), '隐私政策登记课堂考勤记录');

  /* ---- 行为回放：真跑单一真源 buildCourseInfoText ---- */
  const body = /function buildCourseInfoText\(s, roster, leaveList, attList, dayStr\)\s*\{([\s\S]*?)\n\}/.exec(S.course);
  ck(!!body, '能抽到单一真源 buildCourseInfoText 函数体');
  if (body) {
    const utilStub = {
      todayStr: () => '2026-12-03',
      md: (s) => { const p = String(s).split('-'); return (+p[1]) + '月' + (+p[2]) + '日'; },
      weekdayShort: (n) => ['一', '二', '三', '四', '五', '六', '日'][n - 1] || '',
      weekdayOfNum: () => 4
    };
    const bpt = (p) => ({ 3: '下午第一大节' }[p] || ('第' + p + '大节'));
    const run = new Function('util', 'bigPeriodText',
      'return function(s, roster, leaveList, attList, dayStr){'
      + ' return (function(){' + body[1] + '\n}).call(null,s,roster,leaveList,attList,dayStr); };'
    )(utilStub, bpt);
    const s = { period: 3, name: '儿童文学', groupScope: '' };
    const roster = [
      { id: 1, name: '张三', studentNo: '000000000301', groupTag: 'A' },
      { id: 2, name: '李四', studentNo: '000000000302', groupTag: 'B' }
    ];
    const today = '2026-12-03';
    const mkLeave = (id, name, no, reason) => ({
      memberId: id, name, studentNo: no, groupTag: 'A', reason,
      startDate: today, endDate: today, startTime: '', endTime: '', periods: []
    });
    const linesOf = (leave, att) => run(s, roster, leave, att, today).text.split('\n');
    let L = linesOf([], []);
    ck(L[L.length - 1] === '无迟到旷课情况', '无考勤时仍输出兜底句');
    L = linesOf([], [{ memberId: 1, status: 'LATE', lateMinutes: 5 }, { memberId: 2, status: 'ABSENT', lateMinutes: 0 }]);
    ck(L.indexOf('迟到：') >= 0 && L[L.indexOf('迟到：') + 1] === '张三 000000000301', '迟到段 = 姓名 + 完整学号');
    ck(L.indexOf('旷课：') > L.indexOf('迟到：') && L[L.indexOf('旷课：') + 1] === '李四 000000000302', '旷课段排在迟到之后');
    ck(!L.some((x) => x === '无迟到旷课情况'), '有迟到/旷课时不输出兜底句');
    L = linesOf([mkLeave(1, '张三', '000000000301', 'SICK')], [{ memberId: 1, status: 'ABSENT', lateMinutes: 0 }]);
    ck(L.filter((x) => x === '张三 000000000301').length === 1, '请假 + 旷课并存不重复列出');
    const sA = { period: 3, name: '儿童文学', groupScope: 'A' };
    const runA = new Function('util', 'bigPeriodText',
      'return function(s, roster, leaveList, attList, dayStr){'
      + ' return (function(){' + body[1] + '\n}).call(null,s,roster,leaveList,attList,dayStr); };'
    )(utilStub, bpt);
    const linesA = runA(sA, roster, [], [{ memberId: 2, status: 'ABSENT', lateMinutes: 0 }], today).text.split('\n');
    ck(linesA.indexOf('旷课：') < 0 && linesA[linesA.length - 1] === '无迟到旷课情况',
      'A 组课只计 A 组考勤；B 组异常不串入');
  }
  return out;
}

const S = load();
const base = fails(S);
base.forEach((m) => console.log('FAIL  ' + m));
console.log('基础判据：' + (base.length ? base.length + ' 项未通过' : '全部通过'));

/* ---- 变异自证：改坏关键锚点必须翻红 ---- */
let caught = 0;
function variant(name, mutate) {
  const V = load();
  const note = mutate(V);
  const n = fails(V).length;
  const ok = n > base.length;
  if (ok) caught += 1;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + '变异「' + name + '」' + (ok ? '被抓到' : '没被抓到（假绿）') + (note ? ' → ' + note : ''));
}
variant('删掉 attendanceSave 的 upsert', (V) => { V.adjust = V.adjust.replace(' ON DUPLICATE KEY UPDATE status = VALUES(status), late_minutes = VALUES(late_minutes), updated_by = VALUES(updated_by)', ''); });
variant('演示班写名单漏掉 attendanceSave', (V) => { V.review = V.review.replace("  'attendanceSave',\n", ''); });
variant('SQL 唯一键去掉 class_date', (V) => { V.sql = V.sql.replace('class_id, session_id, class_date, member_id', 'class_id, session_id, member_id'); });
variant('兜底句改成无条件输出', (V) => {
  V.course = V.course.replace("if (!lateRows.length && !absentRows.length) lines.push('无迟到旷课情况');", "lines.push('无迟到旷课情况');");
});
variant('去掉请假去重', (V) => { V.course = V.course.replace('if (!m || !inScope(m) || leaveIds[id]) return;', 'if (!m || !inScope(m)) return;'); });
variant('成员页考勤入口权限收紧为 canRosterEdit', (V) => {
  V.rosterWxml = V.rosterWxml.replace('wx:if="{{canLeave || canRosterEdit}}" class="mb-act mb-act-primary" bindtap="onAttendanceOpen"', 'wx:if="{{canRosterEdit}}" class="mb-act mb-act-primary" bindtap="onAttendanceOpen"');
});
variant('首页不再补拉考勤', (V) => {
  V.home = V.home.replace("api.attendanceList(\n      { sessionId: Number(s && s.sessionId) || 0, date: util.todayStr() },", "api.leaveBoard({},");
});
variant('法律文本改回「不提供考勤」', (V) => {
  V.legal = V.legal.replace('课堂考勤仅是班级内部记录与提醒，不构成学校官方考勤，也不作为纪律处分依据。', '本小程序不提供打卡、考勤或身份核验功能。页面展示的值日安排仅为提醒用途，不作为考勤或纪律处分依据。');
});
variant('名单档位写死 manage（班委被 40003 ⇒ 名单恒空）', (V) => {
  V.pageJs = V.pageJs.replace("public: this.data.canManage ? 'manage' : 'read'", "public: 'manage'");
});
variant('课次不再按 classDate 过滤当天', (V) => {
  // 自动吸附后同一过滤出现在首屏与吸附两条路径，必须两处都改掉才算真变异（M2）
  V.pageJs = V.pageJs.split('if (!s.classDate || s.classDate !== date) return false;').join('');
});
variant('唯一分组默认写死全体', (V) => {
  V.pageJs = V.pageJs.replace("groupFilter: initGroup,", "groupFilter: 'ALL',");
});
variant('唯一分组没接到 segmented', (V) => {
  V.pageWxml = V.pageWxml.replace('bind:change="onGroupFilterChange"', 'bind:change="onFilterChange"');
});
variant('应点人数不再居中', (V) => {
  V.pageWxss = V.pageWxss.replace(
    '.at-count { font-size: 23rpx; color: var(--text-3); text-align: center; }',
    '.at-count { font-size: 23rpx; color: var(--text-3); }'
  );
});
variant('历史入口跳回考勤页', (V) => {
  V.pageJs = V.pageJs.replace("'/pkg-manage/attendance-history/index?classId='", "'/pkg-manage/attendance/index?classId='");
});
variant('默认又预选 5 分钟', (V) => { V.pageJs = V.pageJs.replace('actLateMinutes: 0,', 'actLateMinutes: 5,'); });
variant('normLate 又写死最小 1', (V) => {
  V.pageJs = V.pageJs.replace('return v > 0 ? Math.min(120, Math.max(1, Math.round(v))) : 0;',
    'return Math.min(120, Math.max(1, Math.round(v) || 1));');
});
variant('档位不能取消选中', (V) => {
  V.pageJs = V.pageJs.replace("const same = !this.data.actLateCustom && this.data.actLateMinutes === n;", 'const same = false;');
});
variant('卡片角标写死拼分钟', (V) => {
  V.pageJs = V.pageJs.replace("tag = normLate(a.lateMinutes) > 0 ? ('迟到 ' + normLate(a.lateMinutes) + ' 分') : '迟到';",
    "tag = '迟到 ' + a.lateMinutes + ' 分';");
});
variant('onActSave 又强制至少 1 分', (V) => {
  V.pageJs = V.pageJs.replace("const minutes = status === 'LATE' ? normLate(raw) : 0;",
    "const minutes = status === 'LATE' ? Math.max(1, normLate(raw)) : 0;");
});
variant('后端又强制至少 1 分', (V) => {
  V.adjust = V.adjust.replace('? (rawLate > 0 ? Math.min(120, Math.max(1, Math.round(rawLate))) : 0)',
    '? Math.min(120, Math.max(1, rawLate || 1))');
});
variant('历史明细后端不再排除正常出勤', (V) => {
  V.attCore = V.attCore.split("   AND a.status <> 'NORMAL'").join('   AND 1=1');
});
variant('历史明细前端不再防御过滤', (V) => {
  V.histJs = V.histJs.replace(".filter((x) => x.status === 'LEAVE' || x.status === 'LATE' || x.status === 'ABSENT')", '');
});
variant('历史明细空态改回旧文案', (V) => {
  V.histWxml = V.histWxml.replace('本节课全勤，无请假、迟到、旷课', '该场没有异常记录');
});
variant('历史明细迟到 0 分照拼', (V) => {
  V.histJs = V.histJs.split("x.status === 'LATE' && Number(x.lateMinutes) > 0 ?").join("x.status === 'LATE' ?");
});
variant('onSaveAll 不再用课次 scope 硬边界', (V) => {
  V.pageJs = V.pageJs.replace("const group = scope || this.data.groupFilter || 'ALL';", "const group = this.data.groupFilter || 'ALL';");
});
variant('请假人又默认写 NORMAL', (V) => {
  V.pageJs = V.pageJs.replace('if (lv[m.id] && !explicit[m.id]) return null;', '');
});
variant('首屏 / 切日期不再吸附课次适用组', (V) => {
  V.pageJs = V.pageJs.split('this._applySessions(true)').join('this._applySessions()');
});
variant('手动切组也吸附（无法查看其它组）', (V) => {
  V.pageJs = V.pageJs.replace("groupFilter: key, searchKey: '', onlyAbnormal: false, statusFilter: '', onlyDirty: false, quickMode: 'off', quickLateMinutes: 0, sheetShow: false }, () => this._applySessions());",
    "groupFilter: key, searchKey: '', onlyAbnormal: false, statusFilter: '', onlyDirty: false, quickMode: 'off', quickLateMinutes: 0, sheetShow: false }, () => this._applySessions(true));");
});
variant('adjust 汇总请假又串组', (V) => {
  V.attCore = V.attCore.replace("if ((y.scope === 'A' || y.scope === 'B') && gt !== y.scope) return;", '');
});
variant('adjust 汇总又重复计数', (V) => {
  V.attCore = V.attCore.split("AND NOT EXISTS (").join("AND 1=1 OR NOT EXISTS (");
});
variant('admin-web 明细又不排除 NORMAL（请假盖成正常）', (V) => {
  // 共享真源 attendance-core 与 admin-web 接线一起保护：打掉共享真源两处 NORMAL 排除即翻红
  V.attCore = V.attCore.split("   AND a.status <> 'NORMAL'").join('   AND 1=1 ');
});
variant('历史标签又动态拼大写状态', (V) => {
  V.histWxml = V.histWxml.replace('class="{{d.statusClass}}"', 'class="hs-d-tag {{d.status}}"');
});
variant('后台标题又读 classDate', (V) => {
  V.adminApp = V.adminApp.replace('esc(day)', 'esc(v.classDate)');
});
variant('后台迟到 0 分照拼', (V) => {
  // 明细与按成员两处都要翻红：replace 只改第一处会让另一处继续满足判据（假绿）
  V.adminApp = V.adminApp.split("Number(r.lateMinutes) > 0 ? ('迟到 ' + r.lateMinutes + ' 分') : '迟到'")
    .join("('迟到 ' + r.lateMinutes + ' 分')");
});
variant('后台请假原因又不映射', (V) => {
  V.adminApp = V.adminApp.replace("leaveReason[r.reason] || '请假'", "r.reason || '请假'");
});

/* ---- 2026-12-04 新增变异（两线合并：方案一 / 方案二 + 4 处缺陷）---- */
variant('首页「去考勤」取消权限门控', (V) => {
  V.homeWxml = V.homeWxml.replace('wx:if="{{canCourseInfo && canLeave}}" class="ci-go"', 'class="ci-go"');
});
variant('直达丢掉 sessionId', (V) => {
  V.home = V.home.replace('courseInfoSessionId: Number(s.sessionId) || Number(s.id) || 0,', 'courseInfoSessionId: 0,');
});
variant('脏态基线不再随云端刷新', (V) => {
  // 1.0.9.35 起该语句有三处（无课次清空 / 云端对账 / 保存后前移）；
  // 变异必须全替换，否则只打掉第一处会被另两处擎住造成 M2 假绿。
  V.pageJs = V.pageJs.split('this._savedAtt = this._snapAtt();').join('// baseline dropped');
});
variant('切课绕过离开守卫', (V) => {
  V.pageJs = V.pageJs.replace('if (this._guardThen(() => this._doSessionTap(i))) return;', '');
});
variant('系统返回兜底被删', (V) => {
  V.pageJs = V.pageJs.split('wx.enableAlertBeforeUnload').join('wx.noSuchAlert');
});
variant('展示层搜索污染保存集合（保存改筛 viewMembers 漏人）', (V) => {
  V.pageJs = V.pageJs.replace('const scoped = (this.data.members || []).filter', 'const scoped = (this.data.viewMembers || []).filter');
});
variant('成员聚合去掉课次 group_scope 隔离', (V) => {
  V.attCore = V.attCore.split("   AND (s.group_scope IS NULL OR s.group_scope = '' OR s.group_scope = m.group_tag) ").join('   AND 1=1 ');
});
variant('成员聚合又把 NORMAL 算进异常', (V) => {
  // 只改成员聚合段：queryHistory 本就有 ABSENT→absentCount，全局 replace 会打偏（M2）
  const k = V.attCore.indexOf('async function queryMemberStats');
  V.attCore = V.attCore.slice(0, k) + V.attCore.slice(k)
    .replace("SUM(a.status = 'ABSENT') AS absentCount", "SUM(a.status = 'NORMAL') AS absentCount");
});
variant('本学期快捷区间改成硬编码日期', (V) => {
  V.histJs = V.histJs.replace('const ts = String(cfg.termStart || \'\');', "const ts = '2026-09-14';");
});
variant('双视图切换被移除', (V) => {
  V.histWxml = V.histWxml.replace('bind:change="onViewModeChange"', 'bind:change="onGroupFilterChange"');
});
variant('异常标签类名改回大写（WXSS 失配）', (V) => {
  V.histWxml = V.histWxml.split('class="hs-d-tag {{d.statusKey}}"').join('class="hs-d-tag {{d.status}}"');
});
variant('后台按成员视图路由被移除', (V) => {
  V.adminApp = V.adminApp.replace("api('/api/attendance/member-stats?'", "api('/api/attendance?'");
});
variant('后台明细请假码不再翻译', (V) => {
  V.adminApp = V.adminApp.split('atLeaveText(r.reason)').join('r.reason');
});

console.log('变异自证：' + caught + '/48 抓到');
if (base.length || caught !== 48) { console.log('[FAIL] 考勤门禁未通过'); process.exit(1); }
console.log('[PASS] 考勤门禁 静态 + 行为回放 + 变异自证 全部通过');
