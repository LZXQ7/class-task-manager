#!/usr/bin/env node
/**
 * 门禁：首页请假名单复制 + 审批已处理快搜（2026-12-15 · card#823 方案1）
 *
 * 判据覆盖：
 *   ① 首页接入 leave-copy 单一真源，onLeaveHomeCopy 消费筛选后的 A/B 展示列表、失败 toast 不静默；
 *   ② WXML 复制次按钮 catchtap 防冒泡；
 *   ③ 审批「已处理」区关键词即时派生 reviewShown + 一键清空，catchtap 不误触筛选 chip；
 *   ④ 执行回放：真跑 buildLeaveCopy 多组输入 + _applyReviewFilter 方法体（含关键词 / 清空）。
 * 变异自证：改坏任一环必须翻红（≥6 组）。
 * 用法：node scripts/check-leave-copy-search.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (t) => String(t || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const stripWxml = (t) => String(t || '').replace(/<!--[\s\S]*?-->/g, '');

const REL = {
  fn: 'miniprogram/utils/leave-copy.js',
  homeJs: 'miniprogram/pages/home/index.js',
  homeWxml: 'miniprogram/pages/home/index.wxml',
  leaveJs: 'miniprogram/pkg-affairs/leave/index.js',
  leaveWxml: 'miniprogram/pkg-affairs/leave/index.wxml'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function methodBody(src, name) {
  const m = new RegExp(name + '\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n  \\}').exec(src);
  return m ? m[1] : '';
}
function loadFn(code) {
  const sandbox = { module: { exports: {} } };
  sandbox.exports = sandbox.module.exports;
  vm.runInNewContext(code, sandbox, { filename: 'leave-copy.js' });
  return sandbox.module.exports;
}

function judge(S) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const homeJs = stripJs(S.homeJs);
  const homeWxml = stripWxml(S.homeWxml);
  const leaveJs = stripJs(S.leaveJs);
  const leaveWxml = stripWxml(S.leaveWxml);

  /* ---- 静态判据 ---- */
  p(/const leaveCopy = require\('\.\.\/\.\.\/utils\/leave-copy'\);/.test(homeJs), '首页未接入 leave-copy 单一真源');
  const copyBody = methodBody(homeJs, 'onLeaveHomeCopy');
  p(!!copyBody, '缺 onLeaveHomeCopy 方法');
  p(/leaveCopy\.buildLeaveCopy\(/.test(copyBody), '复制方法未走 buildLeaveCopy 单一真源');
  p(/leaveHomeListA/.test(copyBody) && /leaveHomeListB/.test(copyBody), '复制方法未消费筛选后的 A/B 展示列表');
  p(/fail\(\)\s*\{\s*util\.toast\(/.test(copyBody), '复制失败未 toast（静默失败 M3）');
  p(!/api\.[a-zA-Z]+\s*\(/.test(copyBody), '复制方法不得新增云请求');
  p(/catchtap="onLeaveHomeCopy"/.test(homeWxml), '复制次按钮缺 catchtap（会误触弹层磁吸 / 滚动锁）');

  p(/reviewKw:\s*''/.test(leaveJs), '缺 reviewKw 关键词状态');
  p(/onReviewKw\(e\)/.test(leaveJs) && /onReviewKwClear\(\)/.test(leaveJs), '缺关键词输入 / 清空 handler');
  p(/bindinput="onReviewKw"/.test(leaveWxml), '搜索框未绑定 onReviewKw');
  p(/catchtap="onReviewKwClear"/.test(leaveWxml), '清空按钮缺 catchtap（会误触筛选 chip）');

  /* ---- 行为回放：纯函数 ---- */
  let fn = null;
  try { fn = loadFn(S.fn); } catch (e) { out.push('leave-copy 模块加载失败：' + e.message); }
  if (fn) {
    const a = [{ name: '张三', reasonText: '病假', startDate: '2026-12-15', endDate: '2026-12-15', startTime: '08:00', endTime: '09:00' }];
    const b = [{ name: '李四', reasonText: '事假', startDate: '2026-12-15', endDate: '2026-12-15', startTime: '10:00', endTime: '11:00' }];
    const t1 = fn.buildLeaveCopy('示例班级A', '2026-12-15', a, b);
    p(/示例班级A/.test(t1) && /A组/.test(t1) && /B组/.test(t1) && /张三/.test(t1) && /李四/.test(t1) && /08:00-09:00/.test(t1),
      '正常名单文案缺班级 / 分组 / 姓名 / 时段');
    p(fn.buildLeaveCopy('', '', [], []) === '', '0 人未返回空串');
    const t2 = fn.buildLeaveCopy('', '', [{ name: '13812345678', reasonText: '病假', startDate: '2026-12-15' }], []);
    p(!/13812345678/.test(t2) && /\*{4}/.test(t2), '手机号 / 学号未打码（脱敏红线）');
    const t3 = fn.buildLeaveCopy('', '', [{ name: '王五', startDate: '2026-12-15' }], []);
    p(!/（）/.test(t3) && !/undefined/.test(t3), '缺事由残留空括号 / undefined');
    const t4 = fn.buildLeaveCopy('', '', [{ name: '赵六', startDate: '2026-12-15', endDate: '2026-12-16' }], []);
    p(/2026-12-15~2026-12-16/.test(t4), '跨天日期未合并为起~止');
    const t5 = fn.buildLeaveCopy('', '', a, []);
    p(/A组/.test(t5) && !/B组/.test(t5), '空组残留分组标题');
  }

  /* ---- 行为回放：搜索 / 清空 ---- */
  const body = methodBody(leaveJs, '_applyReviewFilter');
  p(!!body, '缺 _applyReviewFilter 方法体');
  if (body) {
    const list = [
      { name: '张三', startDate: '2026-12-15', reasonText: '病假', status: 'APPROVED' },
      { name: '李四', startDate: '2026-12-14', reasonText: '事假', status: 'APPROVED' },
      { name: '王五', startDate: '2026-12-15', reasonText: '公假', status: 'REJECTED' }
    ];
    const replay = (data) => {
      const c = { data: Object.assign({}, data), setData(pt) { Object.assign(this.data, pt); } };
      // 1.0.9.67：申请人姓名拼音首字母命中复用 member-search 单一真源，回放注入。
      // 2027-01-01 方案2：已处理时间快筛接入 leave-view-stats 单一真源，同步注入真源（M2 禁造桩）。
      const leaveViewReal = require(path.join(ROOT, 'miniprogram/pkg-affairs/utils/leave-view-stats.js'));
      const ymdReal = (d) => d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
      new Function('ms', 'leaveView', 'ymd', body).call(
        c, require(path.join(ROOT, 'miniprogram/utils/member-search.js')), leaveViewReal, ymdReal);
      return c.data.reviewShown;
    };
    p(replay({ reviewFilter: 'ALL', reviewList: list, reviewKw: '张' }).length === 1, '姓名关键词过滤失效');
    p(replay({ reviewFilter: 'ALL', reviewList: list, reviewKw: '2026-12-14' }).length === 1, '日期关键词过滤失效');
    p(replay({ reviewFilter: 'ALL', reviewList: list, reviewKw: '公假' }).length === 1, '事由关键词过滤失效');
    p(replay({ reviewFilter: 'ALL', reviewList: list, reviewKw: '' }).length === 3, '清空关键词未恢复全列表');
    p(replay({ reviewFilter: 'APPROVED', reviewList: list, reviewKw: '2026-12-14' }).length === 1, '结果筛选 + 关键词组合失效');
  }
  return out;
}

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const base = judge(RAW);
if (base.length) base.forEach(bad);
else ok('全部基础判据通过');

/* ---- 变异自证：改坏任一环必须翻红 ---- */
function mutate(label, key, from, to) {
  if (RAW[key].indexOf(from) < 0) { bad(label + '：变异锚点未命中'); return; }
  const S = Object.assign({}, RAW);
  S[key] = RAW[key].replace(from, to);
  const res = judge(S);
  if (res.length) ok(label + '：变异后翻红 ' + res.length + ' 项');
  else bad(label + '：变异后仍全绿（门禁失效）');
}
mutate('变异1 脱敏正则放宽', 'fn', 'replace(/\\d{6,}/g', 'replace(/\\d{99,}/g');
mutate('变异2 0人不返回空串', 'fn', "if (!lines.length) return '';", 'if (false) return \'\';');
mutate('变异3 A组标题改坏', 'fn', "['A组', listA]", "['甲组', listA]");
mutate('变异4 复制按钮去掉 catchtap', 'homeWxml', 'catchtap="onLeaveHomeCopy"', 'bindtap="onLeaveHomeCopy"');
mutate('变异5 复制失败静默', 'homeJs', "fail() { util.toast('复制失败，请重试'); }", 'fail() {}');
mutate('变异6 关键词过滤短路', 'leaveJs', "if (kw) {\n      shown = shown.filter", "if (false) {\n      shown = shown.filter");
mutate('变异7 清空按钮改冒泡', 'leaveWxml', 'catchtap="onReviewKwClear"', 'bindtap="onReviewKwClear"');

console.log(failed === 0 ? '✅ check-leave-copy-search 全部通过' : '❌ check-leave-copy-search 失败 ' + failed + ' 项');
process.exit(failed === 0 ? 0 : 1);
