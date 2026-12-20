#!/usr/bin/env node
/**
 * 门禁：今日课次一键请假 / 换班（2026-12-19 方案③）
 * ============================================================
 * 静态锁住：预填真源纯函数白名单解析；首页两个弹层都带预填且直达现有页；
 *   请假页仍走 _setLeavePeriods + _loadConflicts（假条必传不变），课表复用 onCellAction 权限/撞车原路径。
 * 行为回放：真跑纯函数（时段映射 / 日期校验 / 预填派生 / query 白名单 / 不污染入参）。
 * 变异自证：改坏任一关键锚点必须翻红（M2）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const P = {
  util: 'miniprogram/pkg-affairs/utils/course-quick-action.js',
  home: 'miniprogram/pages/home/index.js',
  homeWxml: 'miniprogram/pages/home/index.wxml',
  homeWxss: 'miniprogram/pages/home/index.wxss',
  leave: 'miniprogram/pkg-affairs/leave/index.js',
  table: 'miniprogram/pages/timetable/index.js',
  appjson: 'miniprogram/app.json'
};
const load = () => { const o = {}; Object.keys(P).forEach(k => { o[k] = read(P[k]); }); return o; };
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
function methodBody(src, name) {
  const m = new RegExp(name + '\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n  \\}').exec(src);
  return m ? m[1] : '';
}
function evalModule(src) {
  const box = { module: { exports: {} }, exports: {} };
  new Function('module', 'exports', src)(box.module, box.exports);
  return box.module.exports;
}

function fails(S) {
  const out = [];
  const need = (c, m) => { if (!c) out.push(m); };
  const home = stripJs(S.home), leave = stripJs(S.leave), table = stripJs(S.table);

  need(S.util.indexOf('function periodKeyOf(startTime)') >= 0 && S.util.indexOf('function parseLeavePrefill(options)') >= 0
    && S.util.indexOf('function parseShiftPrefill(options)') >= 0, '缺预填纯函数单一真源');
  need(!/\b(wx\.|require\(|api\.|getApp\()/.test(S.util), '预填真源引入运行时依赖（应为纯函数）');
  need(home.indexOf('function quickPrefillOf(s)') >= 0, '首页缺本地预填派生（主包体积口径，真源逻辑在分包）');
  need((home.match(/quickPrefillOf\(s\)/g) || []).length === 3, '今日课次两份渲染入口都要现算预填');
  need(home.indexOf('onCourseQuickLeave()') >= 0 && home.indexOf('/pkg-affairs/leave/index?date=') >= 0, '缺一键请假直达处理器');
  need(home.indexOf('onCourseQuickShift()') >= 0 && home.indexOf('wx.switchTab({') >= 0
    && home.indexOf("url: '/pages/timetable/index'") >= 0, '换班未改走 switchTab 跳课表页');
  need(home.indexOf('/pages/timetable/index?sid=') < 0, '残留 navigateTo 跳课表假绿路径');
  need(home.indexOf("app.globalData._pendingShift = { sid, key: 'week', at: Date.now() };") >= 0,
    '首页未写 globalData 一次性换班意图');
  need(home.indexOf('this.data.canShift') >= 0, '换班入口缺权限门控');
  // 禁止 wx.navigateTo 跳 app.json tabBar.list 内任一页面（tabBar 页 navigateTo 必静默失败，M3）
  const tabList = ((JSON.parse(S.appjson).tabBar || {}).list || []).map(x => String(x.pagePath || ''));
  tabList.forEach((pp) => {
    const re = new RegExp("wx\\.navigateTo\\(\\{\\s*url:\\s*['\"]/" + pp.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    need(tabList.length > 0 && !re.test(home), '首页 wx.navigateTo 跳 tabBar 页 ' + pp + '（必静默失败）');
  });
  need((S.homeWxml.match(/catchtap="onCourseQuickLeave"/g) || []).length >= 2, '两份弹层都要有一键请假入口');
  need((S.homeWxml.match(/catchtap="onCourseQuickShift"/g) || []).length >= 2, '两份弹层都要有换班入口');
  need(/\.cb-quick-btn\s*\{/.test(S.homeWxss) && /\.ci-quick-btn\s*\{/.test(S.homeWxss), '缺课次快捷按钮样式');
  need(leave.indexOf("require('../utils/course-quick-action')") >= 0 && leave.indexOf('courseQuick.parseLeavePrefill(options)') >= 0,
    '请假页未白名单解析预填');
  need(leave.indexOf('this._setLeavePeriods(pre.periods') >= 0 && leave.indexOf('this._loadConflicts()') >= 0,
    '预填未走既有时段派生与冲突校验（假条必传不可绕过）');
  need(leave.indexOf('_setLeavePeriods(arr, cb)') >= 0, '_setLeavePeriods 未支持预填后的冲突校验回调');
  need(table.indexOf('onLoad(options)') >= 0
    && (table.match(/\['week', 'multi', 'room', 'off', 'list'\]\.indexOf\(key\)/g) || []).length >= 1,
    '课表 onShow 未白名单解析换班预填（主包体积口径内联）');
  need(table.indexOf('_takePendingShift(app)') >= 0 && table.indexOf('g._pendingShift = null') >= 0,
    '课表 onShow 未读即清 globalData 换班意图');
  need(table.indexOf('_consumePendingShift()') >= 0 && table.indexOf('this.onCellAction(') >= 0,
    '换班预填未复用 onCellAction 权限/撞车原路径（单一真源）');
  // 既有门禁锚点只增不减
  need(home.indexOf('onCourseInfoGoAtt()') >= 0 && S.homeWxml.indexOf('catchtap="onCourseBriefCopy"') >= 0, '既有课次按钮被破坏');
  need(leave.indexOf("util.toast('请先上传假条照片')") >= 0, '假条必传校验被破坏');

  // 行为回放（真跑纯函数）
  const m = evalModule(S.util);
  need(m.periodKeyOf('08:00') === 'am' && m.periodKeyOf('09:30') === 'am', '上午时段映射错误');
  need(m.periodKeyOf('13:30') === 'pm' && m.periodKeyOf('17:00') === 'pm', '下午时段映射错误');
  need(m.periodKeyOf('19:00') === 'eve' && m.periodKeyOf('') === '', '晚上/空时段映射错误');
  need(m.validYmd('2026-12-19') === true && m.validYmd('2026-13-40') === false && m.validYmd('2026-2-3') === false,
    '日期白名单校验错误');
  const session = { name: '语文', sessionId: 12, periodTime: { start: '09:30', end: '10:20' } };
  const pre = m.leavePrefillOf(session, new Date(2026, 11, 19, 12, 0));
  need(pre.date === '2026-12-19' && pre.periods.length === 1 && pre.periods[0] === 'am' && pre.sessionId === 12,
    '请假预填（日期/时段/课次）派生错误');
  need(m.leavePrefillOf({ name: '自习' }, new Date(2026, 11, 19, 12, 0)).periods.length === 0,
    '无起课时间应留空=全天，不臆造时段');
  need(session.periods === undefined, '派生污染了输入真源（应返回新对象）');
  const parsed = m.parseLeavePrefill({ date: '2026-12-19', periods: 'pm,am,bad' });
  need(parsed.date === '2026-12-19' && parsed.periods.join(',') === 'am,pm', '请假 query 白名单解析错误');
  need(m.parseLeavePrefill({ date: 'evil', periods: 'drop' }).date === ''
    && m.parseLeavePrefill({ date: 'evil', periods: 'drop' }).periods.length === 0, '非法 query 应回落默认');
  const sh = m.parseShiftPrefill({ sid: '12', key: 'week' });
  need(sh.sid === 12 && sh.key === 'week', '换班 query 解析错误');
  need(m.parseShiftPrefill({ sid: 0 }).sid === 0 && m.parseShiftPrefill({ sid: '5', key: 'evil' }).sid === 0,
    '非法换班参数应被丢弃（防越权/注入）');

  // 行为回放（switchTab 一次性意图：读即清 + 白名单 + 单次消费，真跑方法体）
  const takeBody = methodBody(table, '_takePendingShift');
  const consumeBody = methodBody(table, '_consumePendingShift');
  need(!!takeBody && !!consumeBody, '缺 _takePendingShift / _consumePendingShift 方法体（无法回放）');
  if (takeBody) {
    const app = { globalData: { _pendingShift: { sid: 12, key: 'week' } } };
    const ctx = {};
    new Function('app', takeBody).call(ctx, app);
    need(ctx._pendingShiftSid === 12 && ctx._pendingShiftKey === 'week' && app.globalData._pendingShift === null,
      'onShow 读换班意图未白名单解析 / 未读即清');
    const appBad = { globalData: { _pendingShift: { sid: 0, key: 'evil' } } };
    const ctxBad = {};
    new Function('app', takeBody).call(ctxBad, appBad);
    need(!ctxBad._pendingShiftSid && !ctxBad._pendingShiftKey && appBad.globalData._pendingShift === null,
      '非法换班意图应被丢弃且仍读即清');
    const appNone = { globalData: {} };
    const ctxNone = { _pendingShiftSid: 9 };
    new Function('app', takeBody).call(ctxNone, appNone);
    need(ctxNone._pendingShiftSid === 9, '无意图时不应改动已有 _pendingShiftSid');
  }
  if (consumeBody) {
    let acted = null;
    const c = {
      _pendingShiftSid: 12, _pendingShiftKey: 'week',
      setData: (patch, cb) => { c.cellActionSid = patch.cellActionSid; cb && cb(); },
      onCellAction: (e) => { acted = e; }
    };
    new Function(consumeBody).call(c);
    need(acted && acted.currentTarget.dataset.key === 'week' && c._pendingShiftSid === 0 && c.cellActionSid === 12,
      '换班意图未单次消费 / 未触发 onCellAction');
    acted = null;
    new Function(consumeBody).call(c);
    need(acted === null, '消费后再次调用不应重复弹层');
  }
  return out;
}

const base = fails(load());
base.forEach(m => console.log('FAIL  ' + m));
console.log('基础判据：' + (base.length ? base.length + ' 项未通过' : '全部通过'));

let caught = 0;
function variant(name, mutate) {
  const V = load();
  mutate(V);
  let n;
  try { n = fails(V).length; } catch (e) { n = base.length + 1; }
  const ok = n > base.length;
  if (ok) caught += 1;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + '变异「' + name + '」' + (ok ? '被抓到' : '没被抓到（假绿）'));
}
variant('首页不再派生预填', V => { V.home = V.home.replace('function quickPrefillOf(s)', 'function quickPrefillOfDisabled(s)'); });
variant('班委入口不再预填', V => { V.home = V.home.replace('quickPrefillOf(s),', ''); });
variant('一键请假入口被删', V => { V.homeWxml = V.homeWxml.replace(/catchtap="onCourseQuickLeave"/g, 'catchtap="gone"'); });
variant('换班入口被删', V => { V.homeWxml = V.homeWxml.replace(/catchtap="onCourseQuickShift"/g, 'catchtap="gone"'); });
variant('请假页不再解析预填', V => { V.leave = V.leave.replace('courseQuick.parseLeavePrefill(options)', 'courseQuick.parseLeavePrefill({})'); });
variant('预填不再走时段派生', V => { V.leave = V.leave.replace('this._setLeavePeriods(pre.periods, () => this._loadConflicts());', 'this._loadConflicts();'); });
variant('课表不再解析换班预填', V => { V.table = V.table.replace("['week', 'multi', 'room', 'off', 'list'].indexOf(key)", "[].indexOf(key)"); });
variant('课表不再复用 onCellAction', V => { V.table = V.table.replace('this.onCellAction({ currentTarget: { dataset: { key } } })', 'void key'); });
variant('换班改回 navigateTo 跳 tabBar', V => { V.home = V.home.replace("wx.switchTab({ url: '/pages/timetable/index',", "wx.navigateTo({ url: '/pages/timetable/index',"); });
variant('首页不再写换班意图', V => { V.home = V.home.replace("app.globalData._pendingShift = { sid, key: 'week', at: Date.now() };", 'void sid;'); });
variant('onShow 读后不清空意图', V => { V.table = V.table.replace('g._pendingShift = null;', 'void g;'); });
variant('消费后不清零（会重复弹）', V => { V.table = V.table.replace('this._pendingShiftSid = 0;', 'void sid;'); });

console.log('变异自证：' + caught + '/12 抓到');
if (base.length || caught !== 12) { console.log('[FAIL] 今日课次一键请假换班门禁未通过'); process.exit(1); }
console.log('[PASS] 今日课次一键请假换班门禁 静态 + 行为回放 + 变异自证 全部通过');
