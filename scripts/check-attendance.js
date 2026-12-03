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
  api: 'miniprogram/utils/api.js',
  review: 'cloudfunctions/common/review-demo.js',
  sql: 'scripts/migrate-attendance.sql',
  home: 'miniprogram/pages/home/index.js',
  rosterJs: 'miniprogram/pages/roster/index.js',
  rosterWxml: 'miniprogram/pages/roster/index.wxml',
  pageJs: 'miniprogram/pages/attendance/index.js',
  pageWxml: 'miniprogram/pages/attendance/index.wxml',
  pageJson: 'miniprogram/pages/attendance/index.json',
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

  /* ---- 演示班写名单（17 份必须齐全，M1 同源） ---- */
  const diskCopies = reviewCopies.map((p) => fs.readFileSync(p, 'utf8'));
  ck(reviewCopies.length === 17, 'review-demo.js 共 17 份（源 + 16 副本）');
  ck(diskCopies.every((s) => s === S.review), '16 份副本与真源逐字一致（sync-common 已同步）');
  ck(/'attendanceSave'/.test(S.review), 'attendanceSave 已进演示班写名单');

  /* ---- SQL 迁移 ---- */
  ck(/CREATE TABLE IF NOT EXISTS attendance\s*\(/.test(S.sql), 'SQL 建 attendance 表且幂等');
  ck(/UNIQUE KEY uk_att \(class_id, session_id, class_date, member_id\)/.test(S.sql), '唯一键含 class_date（防补课串日期）');
  ck(/status\s+VARCHAR\(10\)/.test(S.sql) && /NORMAL\/LATE\/ABSENT/.test(S.sql), '状态白名单写在表定义里');

  /* ---- 新页面 ---- */
  const app = JSON.parse(S.appJson);
  ck((app.pages || []).includes('pages/attendance/index'), 'app.json 注册 pages/attendance/index');
  ['pageJs', 'pageWxml', 'pageJson'].forEach((k) => ck(!!S[k], P[k] + ' 存在'));
  ck(/<page-meta page-style="\{\{sheetShow \? 'overflow:hidden' : ''\}\}"><\/page-meta>/.test(S.pageWxml), '新页唯一 page-meta 覆盖点名弹层');
  ck(/<nav-bar[^>]*show-back="\{\{true\}\}"[^>]*sheet-open="\{\{sheetShow\}\}"/.test(S.pageWxml), '新页有返回键且 sheet-open 接线');
  ck(/onSessionTap/.test(S.pageJs) && /onDateChange/.test(S.pageJs) && /onFilterChange/.test(S.pageJs), '新页支持选课次 / 选日期 / A-B 筛选');
  ck(/noText: pad2\(m\.seq\)/.test(S.pageJs), '卡片显示学号后两位（补零）');
  ck(/public: this\.data\.canManage \? 'manage' : 'read'/.test(S.pageJs),
    '名单档位与成员页同源：班委走 read，超管/辅导员走 manage（否则名单恒空）');
  ck(/width: calc\(25% - 16rpx\)/.test(read('miniprogram/pages/attendance/index.wxss')), '自适应矩形小卡布局');
  ck(/LATE_PRESETS = \[1, 2, 3, 5, 10, 15\]/.test(S.pageJs), '迟到常用分钟档位 + 自定义输入');
  ck(/scoped\.map\(\(m\) =>/.test(S.pageJs), '保存覆盖课次适用组全部成员，不被筛选漏掉');

  /* ---- 当天课次 + 分组筛选默认本账号（1.0.9.25 改钉真源 classDate，深锁见 check-attendance-date.js） ---- */
  ck(/api\.courseListWeek\(this\._payload\(\{ week: wk \}\)/.test(S.pageJs), '课次走 course.listWeek 真源（含周次规则/调课）');
  ck(/if \(!s\.classDate \|\| s\.classDate !== date\) return false;/.test(S.pageJs), '按 classDate 过滤当天实际生效课次');
  ck(/const wk = this\._weekOf\(this\.data\.date\)/.test(S.pageJs), '按所选日期算周次');
  ck(/sessionFilter: g \|\| 'ALL'/.test(S.pageJs) && /filter: g \|\| 'ALL'/.test(S.pageJs),
    '课次筛选与成员筛选默认当前账号分组，无 A/B 分组回落全体');
  ck(/onSessionFilterChange/.test(S.pageJs) && /bind:change="onSessionFilterChange"/.test(S.pageWxml),
    '课次分组筛选 handler 已接线到 segmented');
  ck(/weekdayText: util\.weekdayShort\(util\.weekdayOfNum\(date\)\)/.test(S.pageJs) && /周\{\{weekdayText\}\}/.test(S.pageWxml),
    '当天星期文案从 date 现算并展示（禁止悬空 dow）');

  /* ---- 成员与分组页入口 ---- */
  const actions = /<view wx:if="\{\{canRosterEdit \|\| canLeave\}\}" class="mb-actions">([\s\S]*?)<\/view>\s*<!-- 筛选/.exec(S.rosterWxml);
  ck(!!actions, '能定位成员页按钮行');
  if (actions) {
    ck(/onAttendanceOpen/.test(actions[1]) && />考勤<\/view>/.test(actions[1]), '按钮行含「考勤」入口');
    ck(!/onImportOpen/.test(actions[1]), '按钮行不再含「导入名单」入口');
    ck(/canLeave \|\| canRosterEdit/.test(actions[1]), '考勤入口权限 = canLeave || canRosterEdit');
  }
  ck(/onAttendanceOpen\(\)[\s\S]{0,400}wx\.navigateTo\(\{[\s\S]{0,200}\/pages\/attendance\/index/.test(S.rosterJs), '入口跳转考勤页');

  /* ---- 首页联动（静态） ---- */
  ck(/api\.attendanceList\([\s\S]{0,300}sessionId/.test(S.home), '课堂情况补拉该课次考勤');
  ck(/\.catch\(\(\) => \{ this\._courseAtt = \[\]; \}\)/.test(S.home), '考勤失败降级为空，不阻塞课堂情况');
  ck(/const attList = this\._courseAtt \|\| \[\];/.test(S.home), '_buildCourseInfo 取显式考勤入参');

  /* ---- 法律文本与实际能力一致 ---- */
  ck(!/不提供打卡、考勤或身份核验功能/.test(S.legal), '用户协议不再声称「不提供考勤」');
  ck(/课堂考勤记录：/.test(S.legal), '隐私政策登记课堂考勤记录');

  /* ---- 行为回放：真跑 _buildCourseInfo ---- */
  const body = /_buildCourseInfo\(s, roster, leaveList\)\s*\{([\s\S]*?)\n  \},/.exec(S.home);
  ck(!!body, '能抽到 _buildCourseInfo 函数体');
  if (body) {
    const utilStub = {
      todayStr: () => '2026-12-03',
      md: (s) => { const p = String(s).split('-'); return (+p[1]) + '月' + (+p[2]) + '日'; },
      weekdayShort: (n) => ['一', '二', '三', '四', '五', '六', '日'][n - 1] || '',
      todayWeekday: () => 4
    };
    const bpt = (p) => ({ 3: '下午第一大节' }[p] || ('第' + p + '大节'));
    const run = new Function('util', 'bigPeriodText',
      'return function(s, roster, leaveList, att){ var out=null; var self={data:{},_courseAtt:att,setData:function(o){out=o;}};'
      + '(function(){' + body[1].replace(/this\.setData/g, 'self.setData') + '\n}).call(self,s,roster,leaveList); return out; };'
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
    const linesOf = (leave, att) => run(s, roster, leave, att).courseInfoText.split('\n');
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
      'return function(s, roster, leaveList, att){ var out=null; var self={data:{},_courseAtt:att,setData:function(o){out=o;}};'
      + '(function(){' + body[1].replace(/this\.setData/g, 'self.setData') + '\n}).call(self,s,roster,leaveList); return out; };'
    )(utilStub, bpt);
    const linesA = runA(sA, roster, [], [{ memberId: 2, status: 'ABSENT', lateMinutes: 0 }]).courseInfoText.split('\n');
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
  V.home = V.home.replace("if (!lateRows.length && !absentRows.length) lines.push('无迟到旷课情况');", "lines.push('无迟到旷课情况');");
});
variant('去掉请假去重', (V) => { V.home = V.home.replace('if (!m || !inScope(m) || leaveIds[id]) return;', 'if (!m || !inScope(m)) return;'); });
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
  V.pageJs = V.pageJs.replace('if (!s.classDate || s.classDate !== date) return false;', '');
});
variant('两个分组筛选默认写死全体', (V) => {
  V.pageJs = V.pageJs.replace("sessionFilter: g || 'ALL',\n      filter: g || 'ALL',", "sessionFilter: 'ALL',\n      filter: 'ALL',");
});
variant('课次分组筛选没接到 segmented', (V) => {
  V.pageWxml = V.pageWxml.replace('bind:change="onSessionFilterChange"', 'bind:change="onFilterChange"');
});

console.log('变异自证：' + caught + '/12 抓到');
if (base.length || caught !== 12) { console.log('[FAIL] 考勤门禁未通过'); process.exit(1); }
console.log('[PASS] 考勤门禁 静态 + 行为回放 + 变异自证 全部通过');
