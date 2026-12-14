#!/usr/bin/env node
/**
 * 考勤点名筛态与汇报闭环门禁（2026-12-09 方案二）
 * =============================================================
 * 静态锁住：顶部四态计数格单态筛选（与仅看异常互斥、切日期/课次/组同步重置）、
 * 搜索一键清空、同源复制考勤汇报（dirtyCount 守卫 + 显式日期 + 剪贴板双回调）；
 * 行为回放：真跑 onStatusFilterTap / onOnlyAbnormalTap / onCopyReport 方法体；
 * 变异自证：改坏任一关键锚点必须翻红（M2 假绿防护）。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const P = {
  js: 'miniprogram/pkg-manage/attendance/index.js',
  wxml: 'miniprogram/pkg-manage/attendance/index.wxml',
  wxss: 'miniprogram/pkg-manage/attendance/index.wxss',
  home: 'miniprogram/pages/home/index.js',
  course: 'miniprogram/utils/course-info-text.js'
};
const load = () => { const o = {}; Object.keys(P).forEach((k) => { o[k] = read(P[k]); }); return o; };

/** 按花括号配对抽对象方法体（真源码，不靠缩进） */
function methodBody(src, name) {
  const re = new RegExp('\\b' + name + '\\([^)]*\\)\\s*\\{');
  const m = re.exec(src);
  if (!m) return null;
  const i = src.indexOf('{', m.index);
  let d = 0;
  for (let k = i; k < src.length; k += 1) {
    if (src[k] === '{') d += 1;
    else if (src[k] === '}') { d -= 1; if (!d) return src.slice(i + 1, k); }
  }
  return null;
}

/** 方法体真跑：this = self，参数 e 注入 */
function runBody(body, self, e, deps) {
  const fn = new Function('util', 'wx', 'getApp', 'courseInfoText', 'return function(e){' + body + '\n};')(
    deps.util, deps.wx, deps.getApp, deps.courseInfoText
  );
  return fn.call(self, e);
}

function fails(S) {
  const out = [];
  const ck = (c, m) => { if (!c) out.push(m); };

  /* ---- 静态：展示层筛选接线 ---- */
  ck(/statusFilter: ''/.test(S.js), 'data 有单态筛选初值 statusFilter');
  ck(/onStatusFilterTap/.test(S.js) && /onStatusFilterTap/.test(S.wxml), '四态格点击 handler 前后端接线');
  ['normal', 'leave', 'late', 'absent'].forEach((k) => {
    ck(new RegExp('data-k="' + k + '"').test(S.wxml), '状态格 ' + k + ' 带 data-k');
  });
  ck((S.wxml.match(/catchtap="onStatusFilterTap"/g) || []).length === 4,
    '四个状态格都用 catchtap（不冒泡误触课次）');
  ck(/if \(sf && c\.cardStatus !== sf\) return false;/.test(S.js),
    '单态筛选只过滤 viewMembers 派生链');
  ck(/const counts = \{ normal: 0, leave: 0, late: 0, absent: 0 \};[\s\S]{0,160}calls?|cards\.forEach\(\(c\) => \{ counts\[c\.cardStatus\]/.test(S.js),
    'statusCounts 仍由未过滤本组卡片派生');
  ck(/onlyAbnormal ? ''/.test(S.js) || /statusFilter: on \? ''/.test(S.js),
    '仅看异常与单态筛选互斥（开启仅看异常清单态）');
  ck(/statusFilter: next, onlyAbnormal: next \? false/.test(S.js),
    '选单态关仅看异常');
  ck(/_doDateChange[\s\S]{0,260}statusFilter: ''/.test(S.js), '切日期重置展示筛选态');
  ck(/_doGroupFilter[\s\S]{0,220}statusFilter: ''/.test(S.js), '切组重置展示筛选态');
  ck(/_doSessionTap\(i\) \{\n[\s\S]{0,1000}statusFilter: ''/.test(S.js), '切课次重置展示筛选态');
  ck(/const scoped = \(this\.data\.members \|\| \[\]\)\.filter/.test(S.js),
    'onSaveAll 仍按本组全员保存，不被筛选漏人');

  /* ---- 静态：搜索一键清空 ---- */
  ck(/onSearchClear\(\)/.test(S.js) && /onSearchClear/.test(S.wxml), '搜索清空 handler 接线');
  ck(/wx:if="\{\{searchKey\}\}"/.test(S.wxml) && /class="at-search-clear"/.test(S.wxml),
    '仅 searchKey 非空时渲染清空按钮');
  ck(/this\.setData\(\{ searchKey: '' \}, \(\) => this\._decorate\(\)\)/.test(S.js),
    '清空后立即重算 viewMembers');

  /* ---- 静态：复制考勤汇报 ---- */
  ck(/onCopyReport\(\)/.test(S.js) && /onCopyReport/.test(S.wxml), '复制考勤汇报 handler 接线');
  ck(/if \(this\.data\.dirtyCount > 0\)/.test(S.js) && /请先保存点名/.test(S.js),
    '未保存时先提示保存再复制');
  ck(/courseInfoText\.buildCourseInfoText\(s, roster, leaveRaw, attList, this\.data\.date\)/.test(S.js),
    '复制汇报复用单一真源且显式传当前日期（今日/历史均可）');
  ck(/require\('..\/..\/utils\/course-info-text'\)/.test(S.js), '考勤页 require 单一真源');
  ck(/buildCourseInfoText\(s, roster, leaveList, attList, dayStr\)/.test(S.course), '单一真源支持显式日期入参');
  ck(/wx\.setClipboardData/.test(S.js) && /success:/.test(S.js) && /fail:/.test(S.js),
    '剪贴板写入带 success/fail 双回调');
  ck(/onSaveAll\(\)/.test(S.home) || /courseInfoText\.buildCourseInfoText/.test(S.home),
    '首页仍走同一真源（课堂情况零回归）');

  /* ---- 行为回放：单态筛选切换与互斥 ---- */
  const tapBody = methodBody(S.js, 'onStatusFilterTap');
  const abnormalBody = methodBody(S.js, 'onOnlyAbnormalTap');
  ck(!!tapBody && !!abnormalBody, '能抽到两个筛选 handler 方法体');
  if (tapBody && abnormalBody) {
    const mkSelf = (data) => ({
      data,
      _decorate() {},
      setData(o, cb) { Object.assign(this.data, o); if (cb) cb(); }
    });
    const noopUtil = { toast() {} };
    const deps = { util: noopUtil, wx: {}, getApp: () => ({}), courseInfoText: {} };
    const self1 = mkSelf({ statusFilter: '', onlyAbnormal: true });
    runBody(tapBody, self1, { currentTarget: { dataset: { k: 'late' } } }, deps);
    ck(self1.data.statusFilter === 'late' && self1.data.onlyAbnormal === false,
      '点状态格：选中单态且自动关闭仅看异常');
    runBody(tapBody, self1, { currentTarget: { dataset: { k: 'late' } } }, deps);
    ck(self1.data.statusFilter === '', '再点同一格：取消回全部');
    const self2 = mkSelf({ statusFilter: 'late', onlyAbnormal: false });
    runBody(abnormalBody, self2, null, deps);
    ck(self2.data.onlyAbnormal === true && self2.data.statusFilter === '',
      '开仅看异常：清掉单态筛选（互斥）');
  }

  /* ---- 行为回放：复制汇报的脏守卫 + 显式日期 ---- */
  const copyBody = methodBody(S.js, 'onCopyReport');
  ck(!!copyBody, '能抽到 onCopyReport 方法体');
  if (copyBody) {
    let toastMsg = '';
    let clipboard = null;
    let callArgs = null;
    const deps = {
      util: { toast: (m) => { toastMsg = m; }, todayStr: () => '2026-12-09' },
      wx: { setClipboardData: (o) => { clipboard = o; if (o.success) o.success(); } },
      getApp: () => ({ globalData: { config: { periodTime: [{ period: 3, start: '13:30', end: '15:10' }] } } }),
      courseInfoText: {
        buildCourseInfoText: (...a) => { callArgs = a; return { text: 'REPORT-TEXT' }; }
      }
    };
    const mkSelf = (data) => ({
      data, _leaveRaw: [], _decorate() {},
      setData(o, cb) { Object.assign(this.data, o); if (cb) cb(); }
    });
    // 脏态：必须拒绝复制
    runBody(copyBody, mkSelf({ dirtyCount: 1 }), null, deps);
    ck(clipboard === null && /请先保存/.test(toastMsg), '有未保存改动时拒绝复制并提示保存');
    // 干净态：按所选日期拼装并复制
    clipboard = null; callArgs = null;
    const self3 = mkSelf({
      dirtyCount: 0,
      sessions: [{ id: 9, period: 3, name: '语文', scope: '' }],
      sessionIndex: 0,
      members: [{ id: 1, name: '张三', studentNo: '000000000301', groupTag: 'A' }],
      attMap: {},
      date: '2026-12-08'
    });
    runBody(copyBody, self3, null, deps);
    ck(!!callArgs && callArgs[4] === '2026-12-08', '复制汇报把当前日期显式传给真源（历史日期生效）');
    ck(clipboard && clipboard.data === 'REPORT-TEXT', '复制内容取真源文本（看到的=复制的）');
  }
  return out;
}

const base = fails(load());
base.forEach((m) => console.log('FAIL  ' + m));
console.log('基础判据：' + (base.length ? base.length + ' 项未通过' : '全部通过'));

/* ---- 变异自证 ---- */
let caught = 0;
function variant(name, mutate) {
  const V = load();
  mutate(V);
  const n = fails(V).length;
  const ok = n > base.length;
  if (ok) caught += 1;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + '变异「' + name + '」' + (ok ? '被抓到' : '没被抓到（假绿）'));
}
variant('单态筛选不再作用于展示层', (V) => {
  V.js = V.js.replace('if (sf && c.cardStatus !== sf) return false;', '');
});
variant('statusCounts 改从筛选后的 viewMembers 派生', (V) => {
  V.js = V.js.replace('cards.forEach((c) => { counts[c.cardStatus] = (counts[c.cardStatus] || 0) + 1; });',
    'view.forEach((c) => { counts[c.cardStatus] = (counts[c.cardStatus] || 0) + 1; });');
});
variant('onSaveAll 改按筛选后的 viewMembers 保存（漏人）', (V) => {
  V.js = V.js.replace('const scoped = (this.data.members || []).filter', 'const scoped = (this.data.viewMembers || []).filter');
});
variant('去掉未保存复制守卫', (V) => {
  V.js = V.js.replace("util.toast('请先保存点名，再复制考勤汇报');", "util.toast('复制中');");
});
variant('复制汇报日期改回 util.todayStr（历史日期错）', (V) => {
  V.js = V.js.replace('attList, this.data.date).text', "attList, util.todayStr()).text");
});
variant('去掉搜索清空按钮', (V) => {
  V.wxml = V.wxml.replace('catchtap="onSearchClear"', 'catchtap="onSearchInput"');
});

console.log('变异自证：' + caught + '/6 抓到');
if (base.length || caught !== 6) { console.log('[FAIL] 考勤筛态与汇报门禁未通过'); process.exit(1); }
console.log('[PASS] 考勤筛态与汇报门禁 静态 + 行为回放 + 变异自证 全部通过');
