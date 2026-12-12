#!/usr/bin/env node
/**
 * 门禁：2026-12-03 方案二「班费记录可编辑与月度汇总」（M2 变异自证）
 * ============================================================
 * 守什么：
 *   ① fee.updateRecord 复用 feeManager(type, me)、class_id + type 三重隔离、
 *      金额/备注校验；**不重发通知、不碰 images 列**（编辑不是新增消费）；
 *   ② 写名单 fee.updateRecord 进真源 common/review-demo.js 且同步全部副本（演示班不穿透）；
 *   ③ api.js 注册 feeUpdateRecord；
 *   ④ 页面：编辑入口复用内联表单（编辑态保留原图 / 缩略图可放大）、本地搜索 +
 *      「YYYY年M月」分组月小计/笔数 —— **纯展示层派生**，不篡改
 *      feeClass/feeLeague 底层数组与余额口径。
 *
 * 纪律：唯一锚点（先断言出现 1 次再替换）、按语言剥注释、变异必须翻红。
 * 用法：node scripts/check-fee-edit-summary.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const stripJs = (s) => String(s || '').replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
const stripWxml = (s) => String(s || '').replace(/<!--[\s\S]*?-->/g, '');
const stripWxss = (s) => String(s || '').replace(/\/\*[\s\S]*?\*\//g, '');

function methodBody(js, name) {
  let i = js.indexOf('\n  ' + name + '(');
  if (i < 0) i = js.indexOf(name + '(');
  if (i < 0) return '';
  const rest = js.slice(i);
  const next = rest.slice(1).search(/\n {2}[a-zA-Z_$][\w$]*\(/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

const CF_DIR = path.join(ROOT, 'cloudfunctions');
const COPY_PATHS = fs.readdirSync(CF_DIR).filter((d) => {
  const p = path.join(CF_DIR, d, 'common', 'review-demo.js');
  return d !== 'common' && fs.existsSync(p);
}).map((d) => 'cloudfunctions/' + d + '/common/review-demo.js');

const S = {
  cf: read('cloudfunctions/fee/index.js'),
  rdCommon: read('cloudfunctions/common/review-demo.js'),
  api: read('miniprogram/utils/api.js'),
  pageJs: read('miniprogram/pages/fee/index.js'),
  pageWxml: read('miniprogram/pages/fee/index.wxml'),
  pageWxss: read('miniprogram/pages/fee/index.wxss')
};
COPY_PATHS.forEach((p) => { S[p] = read(p); });

function judge(X) {
  const out = [];
  const p = (cond, msg) => { if (!cond) out.push(msg); };
  const cf = stripJs(X.cf);
  const js = stripJs(X.pageJs);
  const wxml = stripWxml(X.pageWxml);
  const css = stripWxss(X.pageWxss);

  /* ---------- ① 云函数 updateRecord ---------- */
  p(/^\s{2}updateRecord:\s*\{/m.test(cf), 'fee 云函数缺 updateRecord 路由');
  const i = cf.indexOf('  updateRecord: {');
  const j = i >= 0 ? cf.indexOf('\n  },', i) : -1;
  const body = i >= 0 && j > i ? cf.slice(i, j) : '';
  p(!!body, 'updateRecord 路由体无法定位');
  if (body) {
    p(/feeManager\(type, me\)/.test(body), 'updateRecord 未复用 feeManager(type, me) 权限');
    p(/TYPES\.indexOf\(payload\.type\)/.test(body), 'updateRecord 未校验 type');
    p(/Number\(payload\.id\)/.test(body), 'updateRecord 未校验记录 id');
    p(/class_id = \? AND type = \?/.test(body), 'updateRecord 未做 class_id + type 隔离');
    p(/UPDATE class_fund_record SET amount = \?, note = \? WHERE id = \?/.test(body),
      'updateRecord 的 UPDATE 语句形状不对');
    p(!/notifyFeeExpense/.test(body), '编辑保存不应重发支出通知');
    p(!/\bimages\b/.test(body), 'updateRecord 不应触碰 images 列（原凭证图必须保留）');
    p(/Number\.isFinite\(amount\)/.test(body) && /MAX_AMOUNT/.test(body), '金额合法性校验缺失');
    p(/MAX_NOTE/.test(body), '备注长度校验缺失');
    p(/rec\.length/.test(body), '未先核对记录存在（跨班/跨类型会误更新）');
  }

  /* ---------- ② 写名单（真源 + 全部副本） ---------- */
  const rdList = X.rdCommon.split('const DEMO_WRITE_SET')[0];
  p(/'updateRecord'/.test(rdList), 'common/review-demo.js 写名单缺 fee.updateRecord');
  p(COPY_PATHS.length >= 16, 'review-demo 副本数量异常（应 ≥16 份业务函数副本）');
  COPY_PATHS.forEach((pth) => {
    p(X[pth] === X.rdCommon, '副本与真源不一致：' + pth + '（sync-common 未同步）');
  });

  /* ---------- ③ api 封装 ---------- */
  p(/feeUpdateRecord:\s*C\('fee', 'updateRecord'\)/.test(stripJs(X.api)),
    'api.js 未注册 feeUpdateRecord');

  /* ---------- ④ 页面逻辑 ---------- */
  const derive = methodBody(js, '_deriveGroups');
  p(!!derive, 'fee 页缺 _deriveGroups');
  if (derive) {
    p(/String\(r\.note \|\| ''\)\.toLowerCase\(\)\.indexOf\(kw\) >= 0/.test(derive), '搜索未按备注过滤');
    p(/String\(r\.operatorName \|\| ''\)\.toLowerCase\(\)\.indexOf\(kw\) >= 0/.test(derive), '搜索未按经手人过滤');
    p(derive.indexOf('(\\d{4})-(\\d{2})') >= 0, '未按 YYYY-MM 解析 createdAt');
    p(/Number\(ym\[1\]\) \+ '年' \+ Number\(ym\[2\]\) \+ '月'/.test(derive), '月分组文案不是「YYYY年M月」');
    p(/amountText/.test(derive) && /count/.test(derive), '缺月度小计 / 笔数派生');
    p(!/this\.setData/.test(derive), '_deriveGroups 必须是纯函数（不得副作用）');
    p(!/feeClass|feeLeague/.test(derive), '_deriveGroups 不得改动 feeClass/feeLeague 底层数据');
  }
  const refresh = methodBody(js, '_refreshGroups');
  p(/this\._deriveGroups\(/.test(refresh), '_refreshGroups 未调用 _deriveGroups');
  p(/feeGroups: view/.test(refresh) && /feeMatchCount: count/.test(refresh),
    '_refreshGroups 未写入展示派生态（2026-12-09 起带折叠 open 态）');
  p(!/feeClass:|feeLeague:|feeActive:/.test(refresh),
    '_refreshGroups 篡改了底层 funds（M5 状态语义契约）');
  p(/feeSearch:/.test(methodBody(js, 'onFeeSearchInput')) && /_refreshGroups\(\)/.test(methodBody(js, 'onFeeSearchInput')),
    '搜索输入未触发展示层重算');

  const edit = methodBody(js, 'onFeeEditTap');
  p(/feeCanManage/.test(edit), '编辑入口未做管理人权限门控');
  p(/feeEditId: id/.test(edit), '编辑入口未设 feeEditId（新建/编辑态不分）');
  p(/\(rec\.images \|\| \[\]\)\.slice\(\)/.test(edit), '编辑态未带出原凭证图（只读展示）');
  const submit = methodBody(js, 'onFeeSubmit');
  p(/api\.feeUpdateRecord\(/.test(submit), '提交未调用 feeUpdateRecord');
  p(/util\.toast\('已保存修改'\)/.test(submit), '编辑保存未给明确反馈');
  p(/this\._loadFee\(true\)/.test(submit), '编辑改金额后未重拉余额');
  const editBranch = submit.slice(submit.indexOf('if (editId) {'), submit.indexOf('const localImgs'));
  p(editBranch.indexOf('request.uploadFile') < 0, '编辑态不应上传图片（原图保持不变）');
  p(/if \(this\.data\.feeEditId\) return;/.test(methodBody(js, 'onFeePickImage')),
    '编辑态「添加图片」未拦截');
  p(/if \(this\.data\.feeEditId\) return;/.test(methodBody(js, 'onFeeRemoveImage')),
    '编辑态「移除图片」未拦截');
  p(/_previewImages\(imgs, idx\)/.test(methodBody(js, 'onFeeFormPreviewImage')),
    '表单缩略图未接放大预览');
  p(/wx\.previewImage/.test(methodBody(js, '_previewImages')), '预览实现缺 wx.previewImage');

  /* ---------- ⑤ 页面呈现 ---------- */
  p(/bindinput="onFeeSearchInput"/.test(wxml), 'WXML 缺搜索框');
  p(/wx:for="\{\{feeGroups\}\}" wx:for-item="grp"/.test(wxml), '列表未按 feeGroups 分组渲染');
  p(/\{\{grp\.amountText\}\}/.test(wxml) && /\{\{grp\.count\}\} 笔/.test(wxml), '月小计/笔数未展示');
  p(/wx:for="\{\{grp\.records\}\}" wx:for-item="rec"/.test(wxml), '组内记录未遍历');
  p(!/wx:for="\{\{feeActive\.records\}\}"/.test(wxml), '仍直接遍历 feeActive.records（分组未生效）');
  p(/data-id="\{\{rec\.id\}\}" bindtap="onFeeEditTap"/.test(wxml), '记录卡缺「编辑」入口');
  p(/bindtap="onFeeFormPreviewImage"/.test(wxml), '表单缩略图未绑放大预览');
  p(/feeEditId \? '编辑消费记录' : '新增消费'/.test(wxml), '表单未区分新建/编辑态');
  p(/feeEditId \? '保存修改' : '提交消费'/.test(wxml), '提交按钮未区分新建/编辑态');
  p(/\.fee-search\s*\{/.test(css) && /\.fee-month-head\s*\{/.test(css) &&
    /\.fee-rec-edit\s*\{/.test(css) && /\.fee-form-title\s*\{/.test(css),
    'WXSS 缺搜索/分组/编辑/态标识样式');

  return out;
}

let bad = 0;
const ok = (m) => console.log('  ✓ ' + m);
const fail = (m) => { bad += 1; console.log('  ✗ ' + m); };

const errors = judge(S);
if (errors.length) {
  fail('基线校验未通过：');
  errors.forEach((e) => console.log('    - ' + e));
} else {
  ok('基线全通过（云函数 + 写名单 + api + 页面全部判据）');
}

/** 变异：锚点必须唯一，判据必须翻红 */
const MUT = [
  ['updateRecord 去掉 feeManager 权限', 'cf',
    "      if (!feeManager(type, me)) {\n        throw new BizError(40003, type === 'league' ? '仅班长兼团支书或超级管理员可编辑团费记录' : '仅班委或超级管理员可编辑班费记录');\n      }", ''],
  ['UPDATE 误写 images 列', 'cf',
    'UPDATE class_fund_record SET amount = ?, note = ? WHERE id = ?',
    'UPDATE class_fund_record SET amount = ?, note = ?, images = ? WHERE id = ?'],
  ['编辑保存重发支出通知', 'cf',
    "      console.log(JSON.stringify({ fn: 'fee', action: 'updateRecord', by: me.id, recId, classId, type, amount }));",
    "      await notifyFeeExpense(pool, ctx, type, amount, note);\n      console.log(JSON.stringify({ fn: 'fee', action: 'updateRecord', by: me.id, recId, classId, type, amount }));"],
  ['真源写名单删掉 updateRecord', 'rdCommon', "'updateRecord', ", ''],
  ['api.js 去掉 feeUpdateRecord 封装', 'api',
    "  feeUpdateRecord: C('fee', 'updateRecord'),\n", ''],
  ['搜索不再按经手人过滤', 'pageJs',
    "      String(r.operatorName || '').toLowerCase().indexOf(kw) >= 0\n    ) : list;",
    '      false\n    ) : list;'],
  ['_refreshGroups 篡改底层 feeClass', 'pageJs',
    '      feeGroups: view,\n      feeMatchCount: count,',
    '      feeGroups: view,\n      feeMatchCount: count,\n      feeClass: {},'],
  ['编辑态误走图片上传', 'pageJs',
    "      api.feeUpdateRecord({ type: this.data.feeType, id: editId, amount, note: this.data.feeNote.trim() })",
    "      request.uploadFile('x', 'y');\n      api.feeUpdateRecord({ type: this.data.feeType, id: editId, amount, note: this.data.feeNote.trim() })"],
  ['记录卡去掉「编辑」入口', 'pageWxml',
    '<view data-pressable class="fee-rec-edit" data-id="{{rec.id}}" bindtap="onFeeEditTap" hover-class="press-dim" hover-start-time="0" hover-stay-time="60">编辑</view>', ''],
  ['列表退回平铺（不经分组）', 'pageWxml',
    'wx:for="{{feeGroups}}" wx:for-item="grp"', 'wx:for="{{feeActive.records}}"']
];

MUT.forEach((m) => {
  const [name, key, from, to] = m;
  const count = S[key].split(from).length - 1;
  if (count !== 1) {
    fail('变异「' + name + '」锚点出现 ' + count + ' 次（应为 1，疑似假绿）');
    return;
  }
  const next = Object.assign({}, S);
  next[key] = S[key].replace(from, to);
  const errs = judge(next);
  if (errs.length) ok('变异被抓：' + name);
  else fail('变异「' + name + '」没被抓（门禁假绿）');
});

console.log('\n' + (bad ? '✗ ' + bad + ' 项未通过' :
  '✓ 全部通过（' + (MUT.length + 1) + ' 项，含 ' + MUT.length + ' 组变异自证）'));
process.exit(bad ? 1 : 0);
