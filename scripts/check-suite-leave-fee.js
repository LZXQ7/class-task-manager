#!/usr/bin/env node
'use strict';
const { runSuite } = require('./gates/engine');
const RULES = [
  ["check-countdown", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); let bad = 0; const ok = (m) => console.log('PASS  ' + m); const fail = (m) => { bad++; console.log('FAIL  ' + m); };
function braceBlock(src, idx) { const open = src.indexOf('{', idx); if (open < 0) return ''; let d = 0; for (let i = open; i < src.length; i++) { const c = src[i]; if (c === '{') d++;
else if (c === '}') { d--; if (!d) return src.slice(idx, i + 1); }
}
return ''; }
function routeBlock(src, action) { const re = new RegExp('(?:^|\\n)\\s{2}' + action + ":\\s*\\{"); const m = re.exec(src); return m ? braceBlock(src, m.index + m[0].length - 1) : ''; }
function funcBlock(src, name) { const re = new RegExp('(?:^|\\n)[ \\t]*(?:function[ \\t]+)?' + name + '\\s*\\('); const m = re.exec(src); return m ? braceBlock(src, m.index + m[0].length - 1) : ''; }
console.log('===== check-countdown：倒数日按人隔离 / 云端唯一数据源 ====='); const api = read('miniprogram/utils/api.js'); const adjust = read('cloudfunctions/adjust/index.js');
const page = read('miniprogram/pages/classinfo/index.js'); const wxml = read('miniprogram/pages/classinfo/index.wxml'); ['countdownList', 'countdownAdd', 'countdownUpdate', 'countdownDelete'].forEach((k) => {
if (api.indexOf("C('adjust', '" + k + "')") >= 0) ok('① api.' + k + " → adjust." + k); else fail('① api.js 缺 ' + k + " 或没指向 adjust（前端会拿到「未知操作」）"); }); const bList = routeBlock(adjust, 'countdownList');
const bAdd = routeBlock(adjust, 'countdownAdd'); const bUpd = routeBlock(adjust, 'countdownUpdate'); const bDel = routeBlock(adjust, 'countdownDelete');
[['countdownList', bList], ['countdownAdd', bAdd], ['countdownUpdate', bUpd], ['countdownDelete', bDel]].forEach(([n, b]) => { if (!b) { fail('② adjust 缺路由 ' + n); return; }
if (b.indexOf('needBind: true') >= 0) ok('② ' + n + ' 有 needBind（未绑定用户拿不到）'); else fail('② ' + n + ' 没写 auth.needBind（未登录也能调）'); });
if (bList && bList.indexOf('WHERE member_id = ?') >= 0) ok('③ countdownList 的 WHERE 带 member_id（看不到别人的）'); else fail('③ countdownList 没按 member_id 过滤 → 会列出全表的倒数日'); if (bAdd) {
if (bAdd.indexOf('INSERT INTO countdown_event (member_id, name, target_date)') >= 0) ok('④ countdownAdd 显式写 member_id'); else fail('④ countdownAdd 的 INSERT 没写 member_id（数据无归属）');
if (bAdd.indexOf('FROM countdown_event WHERE member_id = ? AND name = ? AND target_date = ?') >= 0) ok('④ countdownAdd 查重带 member_id（不会拦到别人的同名）'); else fail('④ countdownAdd 查重没带 member_id');
if (bAdd.indexOf('CD_MAX_ITEMS') >= 0) ok('④ countdownAdd 有数量上限（防刷）'); else fail('④ countdownAdd 无数量上限'); }
if (bDel) { if (bDel.indexOf('SELECT member_id FROM countdown_event WHERE id = ?') >= 0) ok('⑤ countdownDelete 先查归属'); else fail('⑤ countdownDelete 没查归属（删谁的都是成功）');
if (/!==\s*me\.id/.test(bDel)) ok('⑤ countdownDelete 归属不符即抛错'); else fail('⑤ countdownDelete 没比较 member_id（越权静默通过）');
if (bDel.indexOf('DELETE FROM countdown_event WHERE id = ? AND member_id = ?') >= 0) ok('⑤ DELETE 语句自身也带 member_id（双保险）'); else fail('⑤ DELETE 没带 member_id'); }
if (bUpd) { if (bUpd.indexOf('UPDATE countdown_event SET name = ?, target_date = ? WHERE id = ? AND member_id = ?') >= 0) { ok('⑤u countdownUpdate 用独立 UPDATE 且带 member_id（不会先删后增丢数据）');
} else fail('⑤u countdownUpdate 不是带 member_id 的独立 UPDATE'); if (bUpd.indexOf('SELECT member_id FROM countdown_event WHERE id = ?') >= 0 && /!==\s*me\.id/.test(bUpd)) { ok('⑤u countdownUpdate 先查归属，越权抛 40003');
} else fail('⑤u countdownUpdate 缺归属校验'); if (bUpd.indexOf('AND id <> ? LIMIT 1') >= 0) ok('⑤u 去重排除自身 id（原名原日期可保存）'); else fail('⑤u 去重没排除自身 id（编辑会被自己的旧记录挡住）'); } else fail('⑤u adjust 缺 countdownUpdate 路由');
const cdDays = funcBlock(adjust, 'cdDays'); if (cdDays && cdDays.indexOf('week.todayStr()') >= 0) ok('⑥ cdDays 用 week.todayStr()（UTC 云函数不差一天）'); else fail('⑥ cdDays 没用 week.todayStr()（换时区会差一天）');
if (bList && bList.indexOf('cdDays(') >= 0) ok('⑥ 列表返回 days 由后端算'); else fail('⑥ 列表没调用 cdDays'); const stripJsComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const stripWxmlComments = (s) => s.replace(/<!--[\s\S]*?-->/g, ''); const pageCode = stripJsComments(page); const wxmlCode = stripWxmlComments(wxml);
const cdProxSrc = stripJsComments(read('miniprogram/utils/countdown-proximity.js')); const needJs = [ ['loadCountdowns 拉取', /loadCountdowns\s*\(/], ['_enrichCd 纯展示层派生', /_enrichCd\s*\(/], ['cdActive 未到期置顶', /cdActive:/],
['cdExpired 过期沉底', /cdExpired:/], ['_enrichCd 复用共享真源', /countdownProximity\.enrichCountdowns\(/], ['cdSheetShow 单弹层', /cdSheetShow:/], ['cdEditId 编辑态', /cdEditId:/], ['countdownUpdate 调用', /api\.countdownUpdate\(/],
['站内 dialog 删除确认', /cdDelShow:/], ['countdownDelete 调用', /api\.countdownDelete\(/]
]; needJs.forEach(([name, re]) => { if (re.test(pageCode)) ok('⑦ JS ' + name); else fail('⑦ JS 缺 ' + name); }); if (/near:\s*diff\s*>=\s*0\s*&&\s*diff\s*<=\s*7/.test(cdProxSrc)) ok('⑦ JS 7 天内临近标记（共享真源）');
else fail('⑦ JS 共享真源缺 7 天内临近标记'); if (/nearestWithinDays/.test(cdProxSrc)) ok('⑦ 共享真源提供首页临近查询'); else fail('⑦ 共享真源缺 nearestWithinDays'); const needWxml = [ ['倒数日卡', /ci-cd/], ['临近高亮接线', /item\.near/],
['过期折叠文案', /已过期 \{\{cdExpired\.length\}\} 条/], ['弹层编辑标题', /cdEditId \? '编辑倒数日' : '添加倒数日'/], ['底部删除按钮', /bindtap="onCdDelete"/], ['站内 dialog', /<dialog[\s\S]*?show="\{\{cdDelShow\}\}"/],
['page-meta 覆盖 cdSheetShow + cdDelShow', /page-style="\{\{\(cdSheetShow \|\| cdDelShow\) \? 'overflow:hidden' : ''\}\}"/]
]; needWxml.forEach(([name, re]) => { if (re.test(wxmlCode)) ok('⑦ WXML ' + name); else fail('⑦ WXML 缺 ' + name); }); if (!/wx\.showModal/.test(pageCode)) ok('⑦ 已彻底弃用原生 wx.showModal（深色白板）');
else fail('⑦ 仍有原生 wx.showModal'); if (!/wx\.setStorageSync\('countdown_events_v1'/.test(pageCode)) ok('⑦ 前端不再把本地 storage 当倒数日数据源'); else fail('⑦ classinfo 仍在写 countdown_events_v1');
const adminPublic = read('cloudfunctions/admin-web/public/app.js'); if (/倒数日/.test(adminPublic)) ok('⑧ 后台倒数日模块仍在（历史数据可查）'); else fail('⑧ admin-web 倒数日模块不见了 → 历史数据入口被误删');
if (/小工具/.test(wxmlCode) && /data-key="lottery"/.test(wxmlCode) && /data-key="shuffle"/.test(wxmlCode)
&& /onToolTap/.test(pageCode) && /pkg-tools\/tool-lottery/.test(pageCode) && /pkg-tools\/tool-shuffle/.test(pageCode)) { ok('⑧ 信息页小工具双入口已接线（抽奖 / 排序）'); } else { fail('⑧ 信息页小工具入口缺按钮或跳转未接线'); }
function mutate(src, from, to) { if (src.indexOf(from) < 0) return src; return src.replace(from, to); }
const mutList = mutate(adjust, 'FROM countdown_event WHERE member_id = ? ORDER BY', 'FROM countdown_event WHERE 1 = 1 ORDER BY'); if (mutList === adjust) { console.log('SKIP  ⑨ 变异基线未命中（源码结构已改，请更新本门禁的变异锚点）'); } else {
const b = routeBlock(mutList, 'countdownList'); if (b && b.indexOf('WHERE member_id = ?') < 0) ok('⑨ 变异自证：去掉 list 的 member_id → 本门禁会红'); else fail('⑨ 变异自证失败：去掉 member_id 后本门禁仍然通过（判据失效）'); }
const mutUpd = mutate(adjust, 'AND id <> ? LIMIT 1', 'AND id <> 0 LIMIT 1'); if (mutUpd === adjust) console.log('SKIP  ⑨u 变异基线未命中'); else { const b = routeBlock(mutUpd, 'countdownUpdate');
if (b && b.indexOf('AND id <> ? LIMIT 1') < 0) ok('⑨u 变异自证：update 去重去掉排除自身 → 本门禁会红'); else fail('⑨u 变异自证失败'); }
const mutNear = mutate(cdProxSrc, 'near: diff >= 0 && diff <= 7', 'near: diff >= 0'); if (mutNear === cdProxSrc) console.log('SKIP  ⑨v 变异基线未命中');
else if (!/near:\s*diff\s*>=\s*0\s*&&\s*diff\s*<=\s*7/.test(stripJsComments(mutNear))) ok('⑨v 变异自证：共享真源去掉 7 天临近口径 → 本门禁会红'); else fail('⑨v 变异自证失败'); const mutDel = mutate(wxml, 'bindtap="onCdDelete"', 'bindtap="noop"');
if (mutDel === wxml) console.log('SKIP  ⑨w 变异基线未命中'); else if (!/bindtap="onCdDelete"/.test(stripWxmlComments(mutDel))) ok('⑨w 变异自证：删除按钮改绑无害方法 → 本门禁会红'); else fail('⑨w 变异自证失败');
console.log(bad === 0 ? '✅ check-countdown 全部通过' : '❌ check-countdown 失败 ' + bad + ' 项'); process.exit(bad === 0 ? 0 : 1);
  }],
  ["check-fee-delete-confirm", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const stripXml = (s) => s.replace(/<!--[\s\S]*?-->/g, ''); const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
let failed = 0;
function check(cond, msg) { console.log((cond ? '  ✓ ' : '  ✗ ') + msg); if (!cond) failed += 1; }
const F = { wxml: 'miniprogram/pkg-affairs/fee/index.wxml', js: 'miniprogram/pkg-affairs/fee/index.js', json: 'miniprogram/pkg-affairs/fee/index.json'
}; const SRC = {}; Object.keys(F).forEach((k) => { SRC[k] = read(F[k]); });
function evalAll(s) { const w = stripXml(s.wxml); const j = stripJs(s.js); const body = (() => { const i = j.indexOf('onFeeDeleteConfirm('); if (i < 0) return ''; const rest = j.slice(i);
const next = rest.slice(1).search(/\n {2}[a-zA-Z_$][\w$]*\(/); return next < 0 ? rest : rest.slice(0, next + 1); })(); return { tapOpensDialog: /bindtap="onFeeDeleteTap"/.test(w)
&& /onFeeDeleteTap\s*\([\s\S]{0,300}?delShow:\s*true/.test(j), tapNoDirectDelete: !/onFeeDeleteTap\s*\([\s\S]{0,300}?feeDeleteRecord/.test(j),
hasDialog: /<dialog[\s>]/.test(w) && /bind:confirm="onFeeDeleteConfirm"/.test(w), dialogRegistered: /"dialog"\s*:\s*"[^"]*components\/dialog\/index"/.test(s.json), confirmDeletes: /api\.feeDeleteRecord\(/.test(body),
noHoldConfirm: !/<hold-confirm[\s>]/.test(w)
}; }
const S = evalAll(SRC); console.log('── ① 「删除」= 点击 → 弹窗确认 → 才删'); check(S.tapOpensDialog, '点「删除」只是打开确认框（onFeeDeleteTap → delShow: true）'); check(S.tapNoDirectDelete, 'onFeeDeleteTap 里**没有**直接调 feeDeleteRecord');
check(S.confirmDeletes, '真正的 api.feeDeleteRecord 只出现在 onFeeDeleteConfirm 里'); check(S.hasDialog, '页面有 <dialog> 且绑定 bind:confirm="onFeeDeleteConfirm"'); check(S.dialogRegistered, 'index.json 注册了 dialog 组件（站内弹窗，深色不会变纯白）');
check(S.noHoldConfirm, '页面上没有 <hold-confirm>（那个长按圆环已按用户要求移除）'); console.log('\n── ② 变异自证（改坏 → 判据必须翻红）'); const MUT = [ { name: '删除按钮改回「点一下直接删」', probe: 'tapNoDirectDelete',
from: 'this.setData({ delId: id, delShow: true });', to: 'api.feeDeleteRecord({ type: this.data.feeType, id });' }, { name: '删掉确认框、删除恢复成 hold-confirm 长按', probe: 'noHoldConfirm', file: 'wxml',
from: '<dialog\n    show="{{delShow}}"', to: '<hold-confirm label="删除" bind:confirm="onFeeDeleteConfirm"></hold-confirm>\n  <dialog\n    show="{{delShow}}"' }, { name: '确认回调里不删（只剩 toast）', probe: 'confirmDeletes',
from: 'api.feeDeleteRecord({ type: this.data.feeType, id })', to: 'util.toast(\'x\')' }
]; MUT.forEach((mu) => { const before = SRC[mu.file || 'js'] || SRC.js; const file = mu.file || 'js'; const src = SRC[file]; if (src.indexOf(mu.from) < 0) { console.log('  ✗ 变异「' + mu.name + '」锚点没命中'); failed += 1;
return; }
const next = Object.assign({}, SRC, { [file]: src.replace(mu.from, mu.to) }); check(evalAll(next)[mu.probe] === false, '变异被抓：' + mu.name); }); console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 班费删除二次确认检查全部通过'));
process.exit(failed ? 1 : 0);
  }],
  ["check-fee-edit-summary", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const stripJs = (s) => String(s || '').replace(/\/\*[\s\S]*?\*\//g, '')
.replace(/(^|[^:])\/\/[^\n]*/g, '$1'); const stripWxml = (s) => String(s || '').replace(/<!--[\s\S]*?-->/g, ''); const stripWxss = (s) => String(s || '').replace(/\/\*[\s\S]*?\*\//g, '');
function methodBody(js, name) { let i = js.indexOf('\n  ' + name + '('); if (i < 0) i = js.indexOf(name + '('); if (i < 0) return ''; const rest = js.slice(i);
const next = rest.slice(1).search(/\n {2}[a-zA-Z_$][\w$]*\(/); return next < 0 ? rest : rest.slice(0, next + 1); }
const CF_DIR = path.join(ROOT, 'cloudfunctions'); const COPY_PATHS = fs.readdirSync(CF_DIR).filter((d) => { const p = path.join(CF_DIR, d, 'common', 'review-demo.js'); return d !== 'common' && fs.existsSync(p);
}).map((d) => 'cloudfunctions/' + d + '/common/review-demo.js'); const S = { cf: read('cloudfunctions/fee/index.js'), rdCommon: read('cloudfunctions/common/review-demo.js'), api: read('miniprogram/utils/api.js'),
pageJs: read('miniprogram/pkg-affairs/fee/index.js'), pageWxml: read('miniprogram/pkg-affairs/fee/index.wxml'), pageWxss: read('miniprogram/pkg-affairs/fee/index.wxss')
}; COPY_PATHS.forEach((p) => { S[p] = read(p); });
function judge(X) { const out = []; const p = (cond, msg) => { if (!cond) out.push(msg); }; const cf = stripJs(X.cf); const js = stripJs(X.pageJs); const wxml = stripWxml(X.pageWxml); const css = stripWxss(X.pageWxss);
p(/^\s{2}updateRecord:\s*\{/m.test(cf), 'fee 云函数缺 updateRecord 路由'); const i = cf.indexOf('  updateRecord: {'); const j = i >= 0 ? cf.indexOf('\n  },', i) : -1; const body = i >= 0 && j > i ? cf.slice(i, j) : '';
p(!!body, 'updateRecord 路由体无法定位'); if (body) { p(/feeManager\(type, me\)/.test(body), 'updateRecord 未复用 feeManager(type, me) 权限'); p(/TYPES\.indexOf\(payload\.type\)/.test(body), 'updateRecord 未校验 type');
p(/Number\(payload\.id\)/.test(body), 'updateRecord 未校验记录 id'); p(/class_id = \? AND type = \?/.test(body), 'updateRecord 未做 class_id + type 隔离');
p(/UPDATE class_fund_record SET amount = \?, note = \? WHERE id = \?/.test(body), 'updateRecord 的 UPDATE 语句形状不对'); p(!/notifyFeeExpense/.test(body), '编辑保存不应重发支出通知');
p(!/\bimages\b/.test(body), 'updateRecord 不应触碰 images 列（原凭证图必须保留）'); p(/Number\.isFinite\(amount\)/.test(body) && /MAX_AMOUNT/.test(body), '金额合法性校验缺失'); p(/MAX_NOTE/.test(body), '备注长度校验缺失');
p(/rec\.length/.test(body), '未先核对记录存在（跨班/跨类型会误更新）'); }
const rdList = X.rdCommon.split('const DEMO_WRITE_SET')[0]; p(/'updateRecord'/.test(rdList), 'common/review-demo.js 写名单缺 fee.updateRecord'); p(COPY_PATHS.length === 0, 'review-demo 源码树 0 副本滞留（现 ' + COPY_PATHS.length + ' 份）');
COPY_PATHS.forEach((pth) => { p(X[pth] === X.rdCommon, '副本与真源不一致：' + pth + '（sync-common 未同步）'); }); p(/feeUpdateRecord:\s*C\('fee', 'updateRecord'\)/.test(stripJs(X.api)), 'api.js 未注册 feeUpdateRecord');
const derive = methodBody(js, '_deriveGroups'); p(!!derive, 'fee 页缺 _deriveGroups'); if (derive) { p(/String\(r\.note \|\| ''\)\.toLowerCase\(\)\.indexOf\(kw\) >= 0/.test(derive), '搜索未按备注过滤');
p(/String\(r\.operatorName \|\| ''\)\.toLowerCase\(\)\.indexOf\(kw\) >= 0/.test(derive), '搜索未按经手人过滤'); p(derive.indexOf('(\\d{4})-(\\d{2})') >= 0, '未按 YYYY-MM 解析 createdAt');
p(/Number\(ym\[1\]\) \+ '年' \+ Number\(ym\[2\]\) \+ '月'/.test(derive), '月分组文案不是「YYYY年M月」'); p(/amountText/.test(derive) && /count/.test(derive), '缺月度小计 / 笔数派生');
p(!/this\.setData/.test(derive), '_deriveGroups 必须是纯函数（不得副作用）'); p(!/feeClass|feeLeague/.test(derive), '_deriveGroups 不得改动 feeClass/feeLeague 底层数据'); }
const refresh = methodBody(js, '_refreshGroups'); p(/this\._deriveGroups\(/.test(refresh), '_refreshGroups 未调用 _deriveGroups'); p(/feeGroups: view/.test(refresh) && /feeMatchCount: count/.test(refresh),
'_refreshGroups 未写入展示派生态（2026-12-09 起带折叠 open 态）'); p(!/feeClass:|feeLeague:|feeActive:/.test(refresh), '_refreshGroups 篡改了底层 funds（M5 状态语义契约）');
p(/feeSearch:/.test(methodBody(js, 'onFeeSearchInput')) && /_refreshGroups\(\)/.test(methodBody(js, 'onFeeSearchInput')), '搜索输入未触发展示层重算'); const edit = methodBody(js, 'onFeeEditTap');
p(/feeCanManage/.test(edit), '编辑入口未做管理人权限门控'); p(/feeEditId: id/.test(edit), '编辑入口未设 feeEditId（新建/编辑态不分）'); p(/\(rec\.images \|\| \[\]\)\.slice\(\)/.test(edit), '编辑态未带出原凭证图（只读展示）');
const submit = methodBody(js, 'onFeeSubmit'); p(/api\.feeUpdateRecord\(/.test(submit), '提交未调用 feeUpdateRecord'); p(/util\.toast\('已保存修改'\)/.test(submit), '编辑保存未给明确反馈');
p(/this\._loadFee\(true\)/.test(submit), '编辑改金额后未重拉余额'); const editBranch = submit.slice(submit.indexOf('if (editId) {'), submit.indexOf('const localImgs'));
p(editBranch.indexOf('request.uploadFile') < 0, '编辑态不应上传图片（原图保持不变）'); p(/if \(this\.data\.feeEditId\) return;/.test(methodBody(js, 'onFeePickImage')), '编辑态「添加图片」未拦截');
p(/if \(this\.data\.feeEditId\) return;/.test(methodBody(js, 'onFeeRemoveImage')), '编辑态「移除图片」未拦截'); p(/_previewImages\(imgs, idx\)/.test(methodBody(js, 'onFeeFormPreviewImage')), '表单缩略图未接放大预览');
p(/wx\.previewImage/.test(methodBody(js, '_previewImages')), '预览实现缺 wx.previewImage'); p(/bindinput="onFeeSearchInput"/.test(wxml), 'WXML 缺搜索框');
p(/wx:for="\{\{feeGroups\}\}" wx:for-item="grp"/.test(wxml), '列表未按 feeGroups 分组渲染'); p(/\{\{grp\.amountText\}\}/.test(wxml) && /\{\{grp\.count\}\} 笔/.test(wxml), '月小计/笔数未展示');
p(/wx:for="\{\{grp\.records\}\}" wx:for-item="rec"/.test(wxml), '组内记录未遍历'); p(!/wx:for="\{\{feeActive\.records\}\}"/.test(wxml), '仍直接遍历 feeActive.records（分组未生效）');
p(/data-id="\{\{rec\.id\}\}" bindtap="onFeeEditTap"/.test(wxml), '记录卡缺「编辑」入口'); p(/bindtap="onFeeFormPreviewImage"/.test(wxml), '表单缩略图未绑放大预览'); p(/feeEditId \? '编辑消费记录' : '新增消费'/.test(wxml), '表单未区分新建/编辑态');
p(/feeEditId \? '保存修改' : '提交消费'/.test(wxml), '提交按钮未区分新建/编辑态'); p(/\.fee-search\s*\{/.test(css) && /\.fee-month-head\s*\{/.test(css) &&
/\.fee-rec-edit\s*\{/.test(css) && /\.fee-form-title\s*\{/.test(css), 'WXSS 缺搜索/分组/编辑/态标识样式'); return out; }
let bad = 0; const ok = (m) => console.log('  ✓ ' + m); const fail = (m) => { bad += 1; console.log('  ✗ ' + m); }; const errors = judge(S); if (errors.length) { fail('基线校验未通过：');
errors.forEach((e) => console.log('    - ' + e)); } else { ok('基线全通过（云函数 + 写名单 + api + 页面全部判据）'); }
const MUT = [ ['updateRecord 去掉 feeManager 权限', 'cf', "      if (!feeManager(type, me)) {\n        throw new BizError(40003, type === 'league' ? '仅班长兼团支书或超级管理员可编辑团费记录' : '仅班委或超级管理员可编辑班费记录');\n      }", ''],
['UPDATE 误写 images 列', 'cf', 'UPDATE class_fund_record SET amount = ?, note = ? WHERE id = ?', 'UPDATE class_fund_record SET amount = ?, note = ?, images = ? WHERE id = ?'], ['编辑保存重发支出通知', 'cf',
"      console.log(JSON.stringify({ fn: 'fee', action: 'updateRecord', by: me.id, recId, classId, type, amount }));",
"      await notifyFeeExpense(pool, ctx, type, amount, note);\n      console.log(JSON.stringify({ fn: 'fee', action: 'updateRecord', by: me.id, recId, classId, type, amount }));"],
['真源写名单删掉 updateRecord', 'rdCommon', "'updateRecord', ", ''], ['api.js 去掉 feeUpdateRecord 封装', 'api', "  feeUpdateRecord: C('fee', 'updateRecord'),\n", ''], ['搜索不再按经手人过滤', 'pageJs',
"      String(r.operatorName || '').toLowerCase().indexOf(kw) >= 0 ||\n      ms.matchName(r.operatorName, kw)\n    ) : byVoucher;", '      false\n    ) : byVoucher;'], ['_refreshGroups 篡改底层 feeClass', 'pageJs', '      feeGroups: view,\n      feeMatchCount: count,',
'      feeGroups: view,\n      feeMatchCount: count,\n      feeClass: {},'], ['编辑态误走图片上传', 'pageJs', "      api.feeUpdateRecord({ type: this.data.feeType, id: editId, amount, note: this.data.feeNote.trim() })",
"      request.uploadFile('x', 'y');\n      api.feeUpdateRecord({ type: this.data.feeType, id: editId, amount, note: this.data.feeNote.trim() })"], ['记录卡去掉「编辑」入口', 'pageWxml',
'<view data-pressable class="fee-rec-edit" data-id="{{rec.id}}" bindtap="onFeeEditTap" hover-class="press-dim" hover-start-time="0" hover-stay-time="60">编辑</view>', ''], ['列表退回平铺（不经分组）', 'pageWxml',
'wx:for="{{feeGroups}}" wx:for-item="grp"', 'wx:for="{{feeActive.records}}"']
]; MUT.forEach((m) => { const [name, key, from, to] = m; const count = S[key].split(from).length - 1; if (count !== 1) { fail('变异「' + name + '」锚点出现 ' + count + ' 次（应为 1，疑似假绿）'); return; }
const next = Object.assign({}, S); next[key] = S[key].replace(from, to); const errs = judge(next); if (errs.length) ok('变异被抓：' + name); else fail('变异「' + name + '」没被抓（门禁假绿）'); });
console.log('\n' + (bad ? '✗ ' + bad + ' 项未通过' :
'✓ 全部通过（' + (MUT.length + 1) + ' 项，含 ' + MUT.length + ' 组变异自证）')); process.exit(bad ? 1 : 0);
  }],
  ["check-leave-apply-visibility", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const strip = (t) => t.replace(/\/\*[\s\S]*?\*\//g, ''); const base = { media: read('cloudfunctions/media/index.js'),
adjust: read('cloudfunctions/adjust/index.js'), api: read('miniprogram/utils/api.js'), leaveJs: read('miniprogram/pkg-affairs/leave/index.js'), leaveWxml: read('miniprogram/pkg-affairs/leave/index.wxml'),
homeJs: read('miniprogram/pages/home/index.js'), demo: fs.readdirSync(path.join(ROOT, 'cloudfunctions'))
.map((d) => path.join(ROOT, 'cloudfunctions', d, 'common', 'review-demo.js'))
.filter((f) => fs.existsSync(f))
.concat([path.join(ROOT, 'cloudfunctions', 'common', 'review-demo.js')])
.map((f) => ({ name: path.relative(ROOT, f), text: fs.readFileSync(f, 'utf8') }))
}; let failed = 0; const ok = (m) => console.log('  ✓ ' + m); const bad = (m) => { failed++; console.log('  ✗ ' + m); };
function judge(s) { const out = []; const p = (cond, msg) => { if (!cond) out.push(msg); }; const m = strip(s.media); const a = strip(s.adjust); p(/n\.title <> '请假待审批'\s*OR\s*n\.publisher_id <> \?/.test(m),
'msgList 缺「请假待审批发布者不可见」约束'); p(/me\.id,\s*\/\/.*?请假待审批/.test(s.media), 'msgList 参数表缺该约束对应的 me.id（占位符错位）'); const la = /\n  leaveApply:\s*\{([\s\S]*?)\n  \},/.exec(a); p(!!la && /approve_perm = 1/.test(la[1]),
'leaveApply 审批人 SQL 缺 approve_perm=1（单独授权者收不到待审批通知）'); const myDel = /\n  leaveMyDelete:\s*\{([\s\S]*?)\n  \},/.exec(a); p(!!myDel, 'adjust 缺 leaveMyDelete action'); if (myDel) { const b = myDel[1];
p(/auth:\s*\{\s*needBind:\s*true\s*\}/.test(b), 'leaveMyDelete 缺 needBind'); p(/SELECT id, member_id, status, leave_image FROM leave_request WHERE id = \? AND class_id = \? AND member_id = \?/.test(b),
'leaveMyDelete SELECT 缺本人 + 班级隔离'); p(/DELETE FROM leave_request WHERE id = \? AND class_id = \? AND member_id = \?/.test(b), 'leaveMyDelete DELETE 缺本人 + 班级隔离');
p(/row\.status === 'APPROVED'/.test(b), 'leaveMyDelete 未拒 APPROVED（会断值日证据链）'); p(/cloud\.deleteFile/.test(b), 'leaveMyDelete 未删假条图'); }
p(/leaveMyDelete: C\('adjust', 'leaveMyDelete'\)/.test(s.api), 'api.js 未注册 leaveMyDelete'); p(/bindtouchstart="onSwipeStart"/.test(s.leaveWxml)
&& /bindtouchmove="onSwipeMove"/.test(s.leaveWxml)
&& /bindtouchend="onSwipeEnd"/.test(s.leaveWxml), '我的申请列表未绑左滑手势'); p(/class="lv-del-zone/.test(s.leaveWxml), '我的申请缺左滑删除区'); p(/bindtap="onSwipeDelete"/.test(s.leaveWxml), '删除区未绑 onSwipeDelete');
p(/util\.confirmStrict\([^)]*删除这条请假申请/.test(s.leaveJs), '删除缺二次确认（真删假条图）'); p(/api\.leaveMyDelete\(\{ leaveId: id \}/.test(s.leaveJs), '前端未调 api.leaveMyDelete');
p(!/titleColor: '#1D2129'/.test(s.homeJs) && !/subColor: '#4E5969'/.test(s.homeJs), 'home HERO 仍写死深色文字（深色模式看不清）'); p(/titleColor: 'var\(--text-1/.test(s.homeJs) && /subColor: 'var\(--text-2/.test(s.homeJs),
'home HERO 未用主题令牌'); p(s.demo.length === 1, 'review-demo.js 仅存唯一真源、源码树 0 业务副本（当前 ' + s.demo.length + '）'); const missed = s.demo.filter((f) => f.text.indexOf("'leaveMyDelete'") < 0);
p(missed.length === 0, '演示班写名单缺 leaveMyDelete：' + missed.map((f) => f.name).join(', ')); return out; }
console.log('── ① 全链路接线'); const before = judge(base); before.forEach(bad); if (!before.length) ok('全链路 ' + [ '通知可见性', '审批人收件 SQL', '本人删除 action', '前端左滑 + 二次确认', '深色令牌', '17 份写名单'
].length + ' 组判据全过'); console.log('\n── ② 变异自证（改坏必翻红）'); const M = [ { name: 'M1 去掉「待审批发布者不可见」约束', key: 'media', from: "n.title <> '请假待审批' OR n.publisher_id <> ?", to: '1 = 1'
}, { name: 'M2 审批人 SQL 去掉 approve_perm=1', key: 'adjust', from: "position IN ('班长兼团支书','副班长') OR approve_perm = 1", to: "position IN ('班长兼团支书','副班长')"
}, { name: 'M3 本人删除 SELECT 去掉 member_id 隔离', key: 'adjust', from: 'WHERE id = ? AND class_id = ? AND member_id = ?', to: 'WHERE id = ? AND class_id = ?'
}, { name: 'M4 home HERO 改回写死深灰字', key: 'homeJs', from: "titleColor: 'var(--text-1, #1D2129)'", to: "titleColor: '#1D2129'"
}, { name: 'M5 去掉删除二次确认', key: 'leaveJs', from: "util.confirmStrict('删除这条请假申请？假条照片会一并删除，不可恢复。', '删除申请')", to: "Promise.resolve({ act: 'confirm' })"
}, { name: 'M6 演示班写名单去掉 leaveMyDelete', key: 'demoAll', from: ", 'leaveMyDelete'", to: ''
}
]; let caught = 0; for (const c of M) { const mutated = Object.assign({}, base); if (c.key === 'demoAll') { mutated.demo = base.demo.map((f) => ({ name: f.name, text: f.text.replace(c.from, c.to)
})); if (mutated.demo.every((f, i) => f.text === base.demo[i].text)) { bad('变异「' + c.name + '」没改到源码（锚点失效）'); continue; }
} else { const hit = base[c.key].indexOf(c.from) >= 0; if (!hit) { bad('变异「' + c.name + '」没改到源码（锚点失效）'); continue; }
mutated[c.key] = base[c.key].replace(c.from, c.to); }
const n = judge(mutated).length; if (n > 0) { ok('变异「' + c.name + '」被抓到（' + n + ' 条翻红）'); caught++; }
else bad('变异「' + c.name + '」没被抓到（判据失效）'); }
console.log('\n' + (failed === 0
? '[PASS] 请假三项改动全链路体检通过（' + caught + '/' + M.length + ' 变异全抓）'
: '[FAIL] ' + failed + ' 项未通过')); process.exit(failed ? 1 : 0);
  }],
  ["check-leave-approved-display", async (fs, path, ROOT, console, process, E) => {
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8'); const stripJs = t => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''); const stripHtml = t => t.replace(/<!--[\s\S]*?-->/g, ''); const SRC = {
adjust: read('cloudfunctions/adjust/index.js'), media: read('cloudfunctions/media/index.js'), vm: read('miniprogram/utils/notice.js'), page: read('miniprogram/pkg-affairs/notice/index.js'),
wxml: read('miniprogram/pkg-affairs/notice/index.wxml')
};
function buildProbes(S) { const adjust = stripJs(S.adjust); const media = stripJs(S.media); const vm = stripJs(S.vm); const page = stripJs(S.page); const wxml = stripHtml(S.wxml); const p = {}; p.adjustMarker =
/INSERT INTO notice_msg \(class_id, publisher_id, title, content, scope, week, link_name\)/.test(adjust) &&
!/INSERT INTO notice_msg \([^)]*need_ack/.test(adjust) &&
(adjust.match(/linkName:\s*'leave:' \+ leaveId/g) || []).length >= 3; p.mediaGate =
/guard\.isLeaveApprover\(ctx\.member\)/.test(media) &&
/leave_request lr JOIN member mm ON mm\.id = lr\.approved_by/.test(media) &&
/lr\.status = 'APPROVED'/.test(media) &&
/approvedNames\.get\(/.test(media) &&
/leaveIds\.add\(/.test(media); p.vmFields =
/\^leave:\(\\d\+\)\$/.test(vm) &&
/isLeaveNotice:\s*!!leaveId/.test(vm) &&
/approvedByName:\s*String\(x\.approvedByName \|\| ''\)/.test(vm); p.pageGate =
/canApprove:\s*false/.test(page) &&
/app\.canApprove\(\)/.test(page) &&
/canApprove,\s*demo:\s*isDemo/.test(page); p.wxmlLabel =
/item\.approvedByName \? \(item\.approvedByName \+ '已审批'\)/.test(wxml) &&
/item\.isLeaveNotice && canApprove/.test(wxml) &&
/nt-acknum \{\{item\.approvedByName \? 'approved' : ''\}\}/.test(wxml) &&
!/class="nt-acktag on"[\s\S]{0,40}item\.approvedByName/.test(wxml) &&
/!item\.isPublisher && !item\.isLeaveNotice && item\.canAck !== false/.test(wxml); return p; }
const PROBES = buildProbes(SRC); let failed = 0; const ok = m => console.log('  ✓ ' + m); const bad = m => { failed++; console.log('  ✗ ' + m); }; const check = (c, m) => (c ? ok(m) : bad(m));
console.log('── ① 契约（标记 / 门控 / 渲染 / 不确认收到）'); Object.keys(PROBES).forEach(k => check(PROBES[k], '契约 ' + k)); console.log('── ② 变异自证（改坏一处必须翻红）');
function mutate(src, from, to) { if (src.indexOf(from) < 0) return null; return src.split(from).join(to); }
const mutants = [ { name: '请假通知不再写 leave 标记', expect: 'adjustMarker', key: 'adjust', build: () => mutate(SRC.adjust, "linkName: 'leave:' + leaveId", "linkName: ''")
}, { name: '审批人姓名不再按审批权门控（全员可见）', expect: 'mediaGate', key: 'media', build: () => mutate(SRC.media, 'guard.isLeaveApprover(ctx.member)', 'true')
}, { name: '审批人姓名不再从 approved_by 取', expect: 'mediaGate', key: 'media', build: () => mutate(SRC.media, 'JOIN member mm ON mm.id = lr.approved_by', 'JOIN member mm ON mm.id = lr.member_id')
}, { name: '视图模型不再识别请假通知', expect: 'vmFields', key: 'vm', build: () => mutate(SRC.vm, 'isLeaveNotice: !!leaveId', 'isLeaveNotice: false')
}, { name: '通知页不再按 canApprove 渲染', expect: 'pageGate', key: 'page', build: () => mutate(SRC.page, 'const canApprove = !!(app && app.canApprove && app.canApprove());', 'const canApprove = false;')
}, { name: '模板恢复「确认收到」按钮给请假通知', expect: 'wxmlLabel', key: 'wxml', build: () => mutate(SRC.wxml, '!item.isPublisher && !item.isLeaveNotice && item.canAck !== false', '!item.isPublisher && item.canAck !== false')
}, { name: '模板不再显示「已审批」标签', expect: 'wxmlLabel', key: 'wxml', build: () => mutate(SRC.wxml, "item.approvedByName + '已审批'", "item.approvedByName + '已收到'")
}, { name: '右上角又渲染一份已审批（与底部重复）', expect: 'wxmlLabel', key: 'wxml', build: () => mutate(SRC.wxml, '<view class="nt-head-right">', '<view class="nt-head-right"><view class="nt-acktag on">{{item.approvedByName}}已审批</view>')
}
]; mutants.forEach(mt => { const badSrc = mt.build(); if (badSrc === null) { bad('变异锚点没命中源码：' + mt.name); return; }
const next = Object.assign({}, SRC); next[mt.key] = badSrc; const r = buildProbes(next); check(r[mt.expect] === false, '变异被抓：' + mt.name); }); console.log(failed === 0
? '\nOK · 请假待审批「某某已审批」（仅审批人 / 不确认收到）门禁通过'
: '\nFAIL · 请假审批显示门禁 ' + failed + ' 项未通过'); process.exit(failed === 0 ? 0 : 1);
  }],
  ["check-leave-delete", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); let bad = 0; const ok = (m) => console.log('PASS  ' + m); const fail = (m) => { bad += 1; console.log('FAIL  ' + m); };
const chk = (c, m) => (c ? ok(m) : fail(m)); const ADJUST = 'cloudfunctions/adjust/index.js'; const ROSTER_JS = 'miniprogram/pkg-manage/roster/index.js'; const ROSTER_WXML = 'miniprogram/pkg-manage/roster/index.wxml';
const ROSTER_WXSS = 'miniprogram/pkg-manage/roster/index.wxss'; const API = 'miniprogram/utils/api.js'; const adjust = read(ADJUST); const js = read(ROSTER_JS); const wxml = read(ROSTER_WXML); const wxss = read(ROSTER_WXSS);
const api = read(API); const strip = (src) => src
.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
.replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length)); const adjustCode = strip(adjust); const jsCode = strip(js); const wxmlCode = strip(wxml); console.log('── ① 后端 action：存在 + 五条硬约束');
const fn = /\n  leaveDelete:\s*\{([\s\S]*?)\n  \},/.exec(adjust); chk(!!fn, '能定位 leaveDelete action'); if (fn) { const b = fn[1]; const bc = strip(fn[1]); chk(/auth:\s*\{\s*needBind:\s*true\s*\}/.test(b),
'action 声明 needBind'); chk(/guard\.requireLeaveRegister\(ctx\)/.test(bc), '🔴⚠️⚠️ 权限 = requireLeaveRegister（超管+班委，与 cancelLeave 同一套）');
chk(!/requireLeaveView|requireBind\(ctx\)\s*;?\s*$/m.test(bc.split('const leaveId')[0] || ''), '🔴⚠️ 不许放宽到 requireLeaveView（那会让**辅导员**也能删 ⇒ 数据被破坏）'); chk(!/guard\.requireSuper\(ctx\)/.test(bc),
'🔴 未改成 requireSuper（用户 2026-10-09 明确选了「超管 + 班委」同撤销权限）'); chk(/const leaveId = Number\(payload\.leaveId\);/.test(bc) && /if \(!leaveId\) throw new BizError/.test(bc), '参数校验 leaveId');
chk(/SELECT id, member_id, status, leave_image FROM leave_request WHERE id = \? AND class_id = \?/.test(bc), '🔴⚠️ SELECT 带 class_id（跨班传 id 一律「记录不存在」= 越权防护）');
chk(/DELETE FROM leave_request WHERE id = \? AND class_id = \?/.test(bc), '🔴⚠️ DELETE 带 class_id（**光 SELECT 校验不够**，竞态下会删到别班）');
chk(/if \(row\.status !== 'CANCELLED'\) throw new BizError\(41001, '只能删除已撤销的请假记录'\);/.test(bc), '🔴⚠️⚠️ **只有 CANCELLED 能删**（写成 !== APPROVED 会让**进行中**的记录也能删 ⇒ 值日不再标记）');
chk(/const fileId = row\.leave_image \|\| '';/.test(bc) && /cloud\.deleteFile\(\{ fileList: \[fileId\] \}\)/.test(bc), '🔴⚠️⚠️ 连带删云存储假条文件（已过归档期，留着就是纯垃圾）'); chk(/try \{ await cloud\.deleteFile/.test(bc),
'⚠️ 删文件包在 try 里（删不掉不应让「记录已删」变成失败）'); chk(/if \(fileId\) \{/.test(bc), '⚠️ 只在有图时调 deleteFile（空 fileID 不该发请求）'); chk(/console\.log\(JSON\.stringify\(\{/.test(bc) && /action: 'leaveDelete'/.test(bc),
'有操作日志（与其他 action 同口径，便于事后追溯谁删的）'); }
console.log(''); console.log('── ② 前端：api + handler + UI'); chk(/leaveDelete: C\('adjust', 'leaveDelete'\)/.test(api), '🔴⚠️ api.leaveDelete 已注册（后端 action 改了，前端不注册 = 点了报「未知 action」）');
const h = /onHistDelete\(e\)\s*\{([\s\S]*?)\n  \},/.exec(js); chk(!!h, '能定位 onHistDelete'); if (h) { const b = h[1]; chk(/if \(row\.state !== 'CANCELLED'\) \{ util\.toast/.test(b),
'🔴⚠️⚠️ 前端也校验「只有已撤销能删」（光靠后端 ⇒ 用户点了没反应会以为功能坏了）'); chk(/util\.confirmStrict\(/.test(b), '🔴⚠️⚠️ 走 util.confirmStrict 二次确认（不可恢复的破坏性操作）'); chk(/confirmStrict\([\s\S]*?,\s*\n\s*'删除已撤销的请假'\s*\n\s*\)\.then/.test(b),
'⚠️ confirmStrict 按 (content, title) 传参并用 .then 接（**它返回 Promise、不是回调**）'); chk(/if \(r === 'confirm'\) this\._doHistDelete\(id\);/.test(b), '⚠️ 只在 confirm 时才真删（cancel/fail 都不动）');
chk(/row\.hasImage \? '[^']*假条照片会一并删除/.test(b), '⚠️ 有假条时在确认文案里说明「照片一并删除」'); chk(/const id = Number\(e\.currentTarget\.dataset\.id\);/.test(b), '从 dataset 取 leaveId'); chk(/if \(!id\) return;/.test(b), 'id 为空直接返回（不弹确认）');
}
const dh = /_doHistDelete\(id\)\s*\{([\s\S]*?)\n  \},/.exec(js); chk(!!dh, '能定位 _doHistDelete'); if (dh) { const b = dh[1]; chk(/api\.leaveDelete\(\{ leaveId: id \}/.test(b), '调 api.leaveDelete');
const thenPart = (b.split('.catch')[0] || ''); const catchPart = (b.split('.catch')[1] || ''); chk(/this\._loadLeaveHistory\(false\)/.test(thenPart),
    '🔴⚠️⚠️ 删除成功后**重拉历史**（组头人数/空组/筛选都由 `_applyHistoryFilter` 算，本地 splice 会漂移）');
chk(/const row = \(this\.data\.leaveHistory \|\| \[\]\)\.find/.test(b), '⚠️ 在**重拉之前**先把 image 取出来（重拉后 leaveHistory 已被替换，那时找不到了）'); chk(/delete urls\[img\];/.test(b) && /leaveImgUrls/.test(b),
    '⚠️ 清临时链接缓存用 `leaveImgUrls`（今日名单与历史**共用同一份**，别自造 histImgUrls）');
chk(/this\._loadLeaveHistory\(false\)/.test(catchPart), '⚠️ **失败也重拉**（后端可能已删成功但响应丢了 ⇒ 让列表回到真实状态）'); }
chk(/catchtap="onHistDelete"/.test(wxmlCode), '删除按钮绑了 onHistDelete'); chk(/wx:if="\{\{canLeave && item\.state === 'CANCELLED'\}\}"/.test(wxmlCode), '🔴⚠️⚠️ 删除按钮只给**已撤销**的行（不是所有状态都给）');
const upImg = /wx:if="\{\{canLeave && item\.state !== 'CANCELLED'\}\}"/.test(wxmlCode)
|| /wx:elif="\{\{canLeave && item\.state !== 'CANCELLED'\}\}"/.test(wxmlCode); chk(upImg, '⚠️ 传假条按钮**排除**已撤销（已撤销的不该再传假条；与删除按钮并存）');
const histBlock = /wx:for="\{\{grp\.items\}\}"[\s\S]*?<\/view>\s*<\/view>/.exec(wxml) || { 0: '' }; const histCode = strip(histBlock[0]); chk(!/wx:elif="\{\{canLeave\}\}"/.test(histCode),
  '🔴⚠️ 历史区不存在裸的 `wx:elif="{{canLeave}}"`（否则已撤销行也渲染「传假条」，与删除按钮冲突）');
chk(/wx:if="\{\{canLeave && item\.state !== 'CANCELLED'\}\}"/.test(histCode)
|| /wx:elif="\{\{canLeave && item\.state !== 'CANCELLED'\}\}"/.test(histCode), '⚠️⚠️ 历史区的传假条判据带 state 条件（限定在历史区判，别全站一刀切）'); chk(/class="lv-del"/.test(wxmlCode), '删除按钮用独立的 lv-del 类（不复用主色按钮）');
chk(/data-id="\{\{item\.leaveId\}\}"/.test(wxmlCode), '按钮带 data-id'); const del = /\.lv-del\s*\{([^}]*)\}/.exec(wxss); chk(!!del, 'wxss 有 .lv-del 规则'); if (del) { const b = del[1];
chk(/flex-shrink:\s*0/.test(b), 'flex-shrink:0（与同行缩略图一致，防止被压扁）'); chk(/color:\s*var\(--danger\)/.test(b) && /background:\s*var\(--danger-bg\)/.test(b), '🔴 用 danger token（写死色值会在深色模式下瞎眼；app.wxss:169-170 有对应深色值）');
chk(/height:\s*56rpx/.test(b),
    '⚠️ 高 56rpx，与 `.lv-btn.ghost` 同高（同一条行里两个按钮不齐会显得歪）');
}
console.log(''); console.log('── ③ 变异自证：改坏一处必须被抓到（内存副本，不落盘）');
function judge(o) { o = o || {}; const vAdjust = o.adjust || adjust; const vJs = o.js || js; const vWxml = o.wxml || wxml; const vWxss = o.wxss || wxss; const vApi = o.api || api; let n = 0;
const push = (x) => { if (!x) n += 1; }; const f = /\n  leaveDelete:\s*\{([\s\S]*?)\n  \},/.exec(vAdjust); push(!!f); if (f) { const b = strip(f[1]); push(/auth:\s*\{\s*needBind:\s*true\s*\}/.test(f[1]));
push(/guard\.requireLeaveRegister\(ctx\)/.test(b)); push(!/guard\.requireLeaveView\(ctx\)/.test(b)); push(!/guard\.requireSuper\(ctx\)/.test(b));
push(/const leaveId = Number\(payload\.leaveId\);/.test(b) && /if \(!leaveId\) throw new BizError/.test(b)); push(/SELECT id, member_id, status, leave_image FROM leave_request WHERE id = \? AND class_id = \?/.test(b));
push(/DELETE FROM leave_request WHERE id = \? AND class_id = \?/.test(b)); push(/if \(row\.status !== 'CANCELLED'\) throw new BizError\(41001, '只能删除已撤销的请假记录'\);/.test(b));
push(/const fileId = row\.leave_image \|\| '';/.test(b) && /cloud\.deleteFile\(\{ fileList: \[fileId\] \}\)/.test(b)); push(/try \{ await cloud\.deleteFile/.test(b)); push(/if \(fileId\) \{/.test(b));
push(/action: 'leaveDelete'/.test(b)); }
push(/leaveDelete: C\('adjust', 'leaveDelete'\)/.test(vApi)); const c1 = strip(vJs); const c2 = strip(vWxml); const hf = /onHistDelete\(e\)\s*\{([\s\S]*?)\n  \},/.exec(vJs); push(!!hf); if (hf) { const b = hf[1];
push(/if \(row\.state !== 'CANCELLED'\) \{ util\.toast/.test(b)); push(/util\.confirmStrict\(/.test(b)); push(/confirmStrict\([\s\S]*?,\s*\n\s*'删除已撤销的请假'\s*\n\s*\)\.then/.test(b));
push(/if \(r === 'confirm'\) this\._doHistDelete\(id\);/.test(b)); push(/row\.hasImage \? '[^']*假条照片会一并删除/.test(b)); push(/const id = Number\(e\.currentTarget\.dataset\.id\);/.test(b));
push(/if \(!id\) return;/.test(b)); }
const df = /_doHistDelete\(id\)\s*\{([\s\S]*?)\n  \},/.exec(vJs); push(!!df); if (df) { const b = df[1]; const thenPart = (b.split('.catch')[0] || ''); const catchPart = (b.split('.catch')[1] || '');
push(/api\.leaveDelete\(\{ leaveId: id \}/.test(b)); push(/this\._loadLeaveHistory\(false\)/.test(thenPart), '🔴⚠️⚠️ 删除**成功**后重拉历史（只判函数体里有会被失败分支那处蒙过去）');
push(/const row = \(this\.data\.leaveHistory \|\| \[\]\)\.find/.test(b)); push(/delete urls\[img\];/.test(b) && /leaveImgUrls/.test(b)); push(/this\._loadLeaveHistory\(false\)/.test(catchPart),
'⚠️ **失败也重拉**（后端可能已删成功但响应丢了 ⇒ 让列表回到真实状态）'); }
push(/catchtap="onHistDelete"/.test(c2)); push(/wx:if="\{\{canLeave && item\.state === 'CANCELLED'\}\}"/.test(c2)); push(/wx:if="\{\{canLeave && item\.state !== 'CANCELLED'\}\}"/.test(c2)
|| /wx:elif="\{\{canLeave && item\.state !== 'CANCELLED'\}\}"/.test(c2)); const hb = /wx:for="\{\{grp\.items\}\}"[\s\S]*?<\/view>\s*<\/view>/.exec(vWxml) || { 0: '' }; const hc = strip(hb[0]);
push(!/wx:elif="\{\{canLeave\}\}"/.test(hc)); push(/wx:if="\{\{canLeave && item\.state !== 'CANCELLED'\}\}"/.test(hc)
|| /wx:elif="\{\{canLeave && item\.state !== 'CANCELLED'\}\}"/.test(hc)); push(/class="lv-del"/.test(c2)); push(/data-id="\{\{item\.leaveId\}\}"/.test(c2)); const dl = /\.lv-del\s*\{([^}]*)\}/.exec(vWxss); push(!!dl);
if (dl) { const b = dl[1]; push(/flex-shrink:\s*0/.test(b)); push(/color:\s*var\(--danger\)/.test(b) && /background:\s*var\(--danger-bg\)/.test(b)); push(/height:\s*56rpx/.test(b)); }
return n; }
const MUT = [ { name: 'M1 权限放宽到 requireLeaveView（**辅导员也能删** ⇒ 数据可被破坏）',
apply: () => ({ adjust: adjust.replace('guard.requireLeaveRegister(ctx);\n      const classId = guard.classIdOf(ctx);\n      const leaveId = Number(payload.leaveId);\n      if (!leaveId) throw new BizError(41001, \'参数错误\');\n      const pool = getPool();\n      const [lr] = await pool.query(\n        \'SELECT id, member_id, status, leave_image FROM leave_request WHERE id = ? AND class_id = ?\',',
'guard.requireLeaveView(ctx);\n      const classId = guard.classIdOf(ctx);\n      const leaveId = Number(payload.leaveId);\n      if (!leaveId) throw new BizError(41001, \'参数错误\');\n      const pool = getPool();\n      const [lr] = await pool.query(\n        \'SELECT id, member_id, status, leave_image FROM leave_request WHERE id = ? AND class_id = ?\',') })
}, {
    name: 'M2 状态判据写成 `!== APPROVED`（**进行中/已结束的也能删** ⇒ 删掉生效中的请假）',
apply: () => ({ adjust: adjust.replace("if (row.status !== 'CANCELLED') throw new BizError(41001, '只能删除已撤销的请假记录');", "if (row.status !== 'APPROVED') throw new BizError(41001, '只能删除已撤销的请假记录');")
})
}, { name: 'M3 去掉 DELETE 的班级隔离（竞态下能删到别班的记录 = 越权）', apply: () => ({ adjust: adjust.replace("await pool.query('DELETE FROM leave_request WHERE id = ? AND class_id = ?', [leaveId, classId]);",
"await pool.query('DELETE FROM leave_request WHERE id = ?', [leaveId]);")
})
}, { name: 'M4 不删假条文件（云存储只涨不减，且已过归档期永远不会被清）', apply: () => ({ adjust: adjust.replace('if (fileId) {\n        try { await cloud.deleteFile({ fileList: [fileId] }); } catch (e) { /* 删不掉不影响记录已删 */ }\n      }', '')
})
}, { name: 'M5 前端不校验状态（光靠后端拒 ⇒ 用户点了「没反应」会以为功能坏了）', apply: () => ({ js: js.replace("if (row.state !== 'CANCELLED') { util.toast('只能删除已撤销的记录'); return; }", '')
})
}, { name: 'M6 去掉二次确认（不可恢复的破坏性操作一点保护都没有）', apply: () => ({ js: js.replace(/util\.confirmStrict\([\s\S]*?\)\.then\(\(r\) => \{ if \(r === 'confirm'\) this\._doHistDelete\(id\); \}\);/, "this._doHistDelete(id);")
})
}, { name: 'M7 删完不重拉历史（组头人数/空组/筛选都是前端算的 ⇒ 数字与行数不符）', apply: () => ({
      js: js.replace(`          this.setData({ leaveImgUrls: urls });
        }
        this._loadLeaveHistory(false);`,
        `          this.setData({ leaveImgUrls: urls });
        }`)
})
}, { name: 'M8 删除按钮给所有状态（进行中的也能删）', apply: () => ({ wxml: wxml.replace("wx:if=\"{{canLeave && item.state === 'CANCELLED'}}\"", 'wx:if="{{canLeave}}"')
})
}, { name: 'M9 历史区传假条退回裸写法（已撤销行也渲染「传假条」，与删除按钮冲突）', apply: () => ({ wxml: wxml.replace("wx:elif=\"{{canLeave && item.state !== 'CANCELLED'}}\"", 'wx:elif="{{canLeave}}"')
})
}
]; let caught = 0; MUT.forEach((c) => { const before = judge(); if (before !== 0) { fail('变异「' + c.name + '」跑之前基线就不为 0（' + before + ' 条）—— 判据与实现已漂移，先修判据'); bad += 1; return; }
let over = {}; try { over = c.apply(); } catch (e) { fail('变异「' + c.name + '」构造失败：' + e.message); bad += 1; return; }
const orig = { adjust, js, wxml, wxss, api }; const touched = ['adjust', 'js', 'wxml', 'wxss', 'api'].some((k) => over[k] && over[k] !== orig[k]); if (!touched) {
fail('变异「' + c.name + '」**没有真的改到源码**（锚点失效：replace 找不到就原样返回）⇒ 门禁测的是原文件。**先修锚点。**'); bad += 1; return; }
let n; try { n = judge(over); } catch (e) { fail('变异「' + c.name + '」跑挂了（' + e.message + '）—— 变异体必须能真跑'); bad += 1; return; }
if (n > 0) { ok('变异「' + c.name + '」被门禁抓到（' + n + ' 条判据翻红）'); caught += 1; }
else { fail('变异「' + c.name + '」**没被抓到** —— 判据失效'); bad += 1; }
}); if (caught === MUT.length) ok(MUT.length + '/' + MUT.length + ' 条变异全部被抓'); console.log(''); if (bad) { console.log('[FAIL] ' + bad + ' 项未通过'); process.exit(1); }
console.log('[PASS] 删除已撤销请假记录体检全部通过');
  }],
  ["check-leave-hist-edit", async (fs, path, ROOT, console, process, E) => {
const crypto = require('crypto'); const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const strip = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '');
const demoFiles = fs.readdirSync(path.join(ROOT, 'cloudfunctions'))
.map((d) => path.join(ROOT, 'cloudfunctions', d, 'common', 'review-demo.js'))
.filter((f) => fs.existsSync(f)); demoFiles.push(path.join(ROOT, 'cloudfunctions', 'common', 'review-demo.js')); const base = { adjust: read('cloudfunctions/adjust/index.js'), api: read('miniprogram/utils/api.js'),
rosterJs: read('miniprogram/pkg-manage/roster/index.js'), rosterWxml: read('miniprogram/pkg-manage/roster/index.wxml'), reviewDemo: demoFiles.map((f) => ({ name: path.relative(ROOT, f), text: fs.readFileSync(f, 'utf8') }))
}; let failed = 0; const ok = (m) => console.log('  ✓ ' + m); const bad = (m) => { failed++; console.log('  ✗ ' + m); };
function judge(s) { const out = []; const p = (cond, msg) => { if (!cond) out.push(msg); }; const a = strip(s.adjust); const m = /\n  leaveHistEdit:\s*\{([\s\S]*?)\n  \},/.exec(a);
p(!!m, 'adjust 缺 leaveHistEdit action'); if (m) { const b = m[1]; p(/requireLeaveRegister\(ctx\)/.test(b), 'leaveHistEdit 未用 requireLeaveRegister（辅导员会越权编辑）');
p(/id = \? AND class_id = \? AND status = \?/.test(b) && /'APPROVED'/.test(b), 'leaveHistEdit SELECT 缺班级隔离 + 只改 APPROVED'); p(/spanDays\(startDate, endDate\) > LEAVE_MAX_DAYS/.test(b), 'leaveHistEdit 缺天数上限');
p(/LEAVE_REASONS\.includes\(payload\.reason\)/.test(b), 'leaveHistEdit 事由未过白名单'); p(/reason === 'OTHER' && !reasonNote/.test(b), 'leaveHistEdit「其他」未强制手填说明');
p(/status = \?/.test(b) && !/SET[^']*status = \?/.test(b.split('UPDATE leave_request')[1] || ''), 'leaveHistEdit 不得改 status（撤销不能靠编辑绕过）'); p(/markDutiesLeave\(pool, classId, leave\.member_id, startDate, endDate/.test(b),
'leaveHistEdit 日期变化后未重标新区间值日'); p(/LEAVE_EDIT_RESTORE/.test(b), 'leaveHistEdit 未恢复旧区间被覆盖的 LEAVE（会留脏标记）'); p(/other\.length/.test(b) && /id <> \?/.test(b), 'leaveHistEdit 恢复时未排除本条（会误恢复别的假）');
p(/NOT NULL|classId/.test(b) && /gateDemoWrite/.test(s.adjust), 'adjust 须有演示班写闸'); }
const hist = /\n  leaveHistory:\s*\{([\s\S]*?)\n  \},/.exec(a); p(!!hist && /l\.reason, l\.reason_note/.test(hist[1]), 'leaveHistory SELECT 未下发 reason/reason_note');
p(!!hist && /reason: LEAVE_REASONS\.includes\(r\.reason\)/.test(hist[1]), 'leaveHistory 未回传 reason 给编辑弹层'); p(/leaveHistEdit: C\('adjust', 'leaveHistEdit'\)/.test(s.api), 'api.js 未注册 leaveHistEdit');
const j = s.rosterJs; const w = s.rosterWxml; p(/onHistEditTap\(e\)/.test(j), 'roster 缺 onHistEditTap'); const et = /\n  onHistEditTap\(e\) \{([\s\S]*?)\n  \},/.exec(j);
p(!!et && /if \(!this\.data\.canLeave\)/.test(et[1]), 'onHistEditTap 未校验 canLeave'); p(!!et && /state === 'CANCELLED'/.test(et[1]) && /已撤销的记录不能编辑/.test(et[1]), 'onHistEditTap 未挡已撤销记录');
p(/onEdSave\(\)/.test(j) && /api\.leaveHistEdit\(/.test(j), 'roster 缺 onEdSave 或没调 api.leaveHistEdit'); p(/edPeriods: \[\]/.test(j) && /edReasonIndex: 0/.test(j), '编辑弹层字段未与今日表单隔离（ed* 前缀缺失）');
p(/_setEdPeriods\(arr\)/.test(j), '缺 _setEdPeriods（时段白名单派生）'); p(/catchtap="onHistEditTap"/.test(w), '历史行缺编辑入口'); p(/canLeave && item\.state !== 'CANCELLED'/.test(w), '编辑入口未按 canLeave + 未撤销显隐');
p(/bind:close="onHistEditClose"/.test(w) && /leaveEditShow/.test(w), '编辑 bottom-sheet 缺 show/close 绑定'); p(/data-kind="start" bindchange="onEdDate"/.test(w) && /data-k="all" bindtap="onEdPeriodTap"/.test(w),
'编辑弹层缺日期/时段控件'); p(/leaveEditShow.*overflow:hidden/.test(w), 'page-meta 未把 leaveEditShow 纳入滚动锁'); const demoTexts = s.reviewDemo.map((x) => x.text);
p(demoFiles.length === 1, 'review-demo.js 仅存唯一真源、源码树 0 业务副本（现 ' + demoFiles.length + '）'); p(demoTexts.every((t) => t.indexOf("'leaveHistEdit'") >= 0), 'review-demo.js 唯一真源缺 leaveHistEdit');
const hashes = new Set(demoTexts.map((t) => crypto.createHash('sha256').update(t).digest('hex'))); p(hashes.size === 1, 'review-demo.js 哈希校验通过（' + hashes.size + ' 种）'); return out; }
const real = judge(base); if (!real.length) console.log('  ✓ 历史请假编辑全链路判据通过'); else { console.log('  ✗ 未通过（' + real.length + ' 项）：' + real.join(', ')); real.forEach(bad); }
console.log('\n── 变异自证'); const MUT = [ { name: '去掉 requireLeaveRegister（辅导员越权）', file: 'adjust', contains: 'requireLeaveRegister（辅导员',
from: "const me = guard.requireLeaveRegister(ctx);\n      const classId = guard.classIdOf(ctx);\n      const pool = getPool();\n      const leaveId = Number(payload.leaveId);",
to: "const me = guard.requireLeaveView(ctx);\n      const classId = guard.classIdOf(ctx);\n      const pool = getPool();\n      const leaveId = Number(payload.leaveId);" },
{ name: '去掉班级隔离（改别的班）', file: 'adjust', contains: '班级隔离 + 只改 APPROVED', from: "'SELECT * FROM leave_request WHERE id = ? AND class_id = ? AND status = ?'",
to: "'SELECT * FROM leave_request WHERE id = ? AND status = ?'" }, { name: 'UPDATE 里加 status（撤销可绕过）', file: 'adjust', contains: '不得改 status',
from: 'UPDATE leave_request SET start_date = ?, end_date = ?, start_time = ?, end_time = ?, periods = ?, reason = ?, reason_note = ? WHERE id = ?',
to: 'UPDATE leave_request SET start_date = ?, end_date = ?, status = ?, reason = ?, reason_note = ? WHERE id = ?' }, { name: '去掉旧区间恢复（留脏标记）', file: 'adjust', contains: '未恢复旧区间',
from: "await pool.query('INSERT INTO duty_log (duty_id, operator_id, action, from_member) VALUES (?,?,?,?)',\n              [d.id, me.id, 'LEAVE_EDIT_RESTORE', leave.member_id]);", to: '/* no restore log */' },
{ name: 'leaveHistory 不下发 reason', file: 'adjust', contains: '未下发 reason', from: 'l.start_time, l.end_time, l.periods, l.reason, l.reason_note,', to: 'l.start_time, l.end_time, l.periods,' },
{ name: '前端删编辑入口', file: 'rosterWxml', contains: '历史行缺编辑入口', from: 'catchtap="onHistEditTap"', to: 'catchtap="onNothing"' }, { name: '前端去掉 canLeave 校验', file: 'rosterJs', contains: '未校验 canLeave',
from: "if (!this.data.canLeave) { util.toast('你没有编辑请假的权限'); return; }", to: '' }, { name: '演示班写名单去掉 leaveHistEdit（副本不全）', file: 'reviewDemo0', contains: '缺 leaveHistEdit',
from: "'leaveHistEdit'", to: "'LEAVE_HIST_EDIT_DISABLED'" }
]; MUT.forEach((mu) => { const next = Object.assign({}, base); if (mu.file === 'reviewDemo0') { next.reviewDemo = base.reviewDemo.map((x, i) => i === 0
? { name: x.name, text: x.text.replace(mu.from, mu.to) } : x); if (next.reviewDemo[0].text === base.reviewDemo[0].text) { bad('变异「' + mu.name + '」锚点没命中'); return; }
} else { next[mu.file] = base[mu.file].replace(mu.from, mu.to); if (next[mu.file] === base[mu.file]) { bad('变异「' + mu.name + '」锚点没命中'); return; }
}
const bads = judge(next); const caught = bads.some((x) => x.indexOf(mu.contains) >= 0); if (caught) ok('变异被抓：' + mu.name); else bad('变异没被抓：' + mu.name + '（判据：' + mu.contains + '；实际红项：' + bads.join('|') + '）'); });
console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 历史请假编辑门禁全部通过')); process.exit(failed ? 1 : 0);
  }],
  ["check-leave-home-filter-resize", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const wxml = read('miniprogram/pages/home/index.wxml'); const js = read('miniprogram/pages/home/index.js');
function replaceInMethod(src, method, from, to) { const re = new RegExp('(  ' + method + '\\(\\)\\s*\\{[\\s\\S]*?\\n  \\},)'); const m = re.exec(src); if (!m || m[1].indexOf(from) < 0) return src;
return src.slice(0, m.index) + m[1].replace(from, to) + src.slice(m.index + m[1].length); }
function judge(W, J) { const tags = W.match(/<bottom-sheet[^>]*>/g) || []; const ls = tags.filter((s) => /show="\{\{leaveHomeShow\}\}"/.test(s)); const tag = ls[0] || ''; const r = {}; r.sheetUnique = ls.length === 1;
r.hasId = /id="leaveHomeSheet"/.test(tag); r.hasAnim = /resizeAnim="\{\{true\}\}"/.test(tag); const af = /_applyLeaveHomeType\(\)\s*\{([\s\S]*?)\n  \},/.exec(J); const body = af ? af[1] : '';
const cb = /\}, \(\) => \{([\s\S]*?)\n    \}\);/.exec(body); const cbBody = cb ? cb[1] : ''; r.hasFn = !!af; r.hasCb = !!cb; r.callsResize = /resizeScroll\(\)/.test(cbBody);
r.rightInstance = /selectComponent\('#leaveHomeSheet'\)/.test(body); const si = body.indexOf('this.setData('); const ri = body.indexOf('resizeScroll'); r.afterSetData = si >= 0 && ri > si; return r; }
const R = judge(wxml, js); let bad = 0; const chk = (c, m) => { if (!c) { bad++; console.log('  [FAIL] ' + m); } else console.log('  [OK]   ' + m); }; console.log('── ① 弹层声明：id + resizeAnim 双开');
chk(R.sheetUnique, '能唯一定位首页请假弹层标签（实际匹配数由 judge 判定）'); chk(R.hasId, '请假弹层带 id="leaveHomeSheet"（页面要用 selectComponent 拿实例）'); chk(R.hasAnim, '请假弹层开 resizeAnim="{{true}}"（内容高度变化才播过渡）');
console.log('── ② 筛选回调：setData 回调里调 resizeScroll'); chk(R.hasFn, '能定位 _applyLeaveHomeType'); chk(R.hasCb, 'setData 带第二参数回调（内容重排后才量高度）'); chk(R.callsResize, '回调里调用 resizeScroll()（触发面板高度补间）');
chk(R.rightInstance, "用 selectComponent('#leaveHomeSheet') 拿实例（选对弹层）"); chk(R.afterSetData, 'resizeScroll 在 setData 之后调用（不能量到旧内容高度）'); console.log('── ③ 变异自证（去掉任一环必须判死）'); const muts = [ { name: 'M1 去掉 id ⇒ 拿不到实例',
run: () => judge(wxml.replace('id="leaveHomeSheet" ', ''), js), key: 'hasId'
}, { name: 'M2 去掉 resizeAnim ⇒ 面板不补间', run: () => judge(wxml.replace(' resizeAnim="{{true}}"', ''), js), key: 'hasAnim'
}, { name: 'M3 去掉回调里的 resizeScroll ⇒ 无触发', run: () => judge(wxml, replaceInMethod(js, '_applyLeaveHomeType', 'if (sheet && sheet.resizeScroll) sheet.resizeScroll();', '')), key: 'callsResize'
}, { name: 'M4 selectComponent 选错弹层 ⇒ 拿到 null', run: () => judge(wxml, replaceInMethod(js, '_applyLeaveHomeType', "selectComponent('#leaveHomeSheet')", "selectComponent('#wrongSheet')")), key: 'rightInstance'
}, { name: 'M5 resizeScroll 挪到 setData 之前 ⇒ 量到旧高度', run: () => judge(wxml, js.replace('    this.setData({\n      leaveHomeListA:',
"    if (sheet && sheet.resizeScroll) sheet.resizeScroll();\n    this.setData({\n      leaveHomeListA:")), key: 'afterSetData'
}
]; muts.forEach((m) => { const badR = m.run(); chk(badR[m.key] === false, '自证：' + m.name + ' ⇒ 判据 ' + m.key + ' 翻红'); }); console.log(''); if (bad) { console.log('[FAIL] ' + bad + ' 项未通过'); process.exit(1); }
console.log('[PASS] 首页请假筛选高度过渡接线体检通过（8 判据 + 5 组变异）');
  }],
  ["check-leave-jiatiao-image", async (fs, path, ROOT, console, process, E) => {
const read = (p) => { try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); } catch (e) { return ''; }
}; const WXML = 'miniprogram/pkg-affairs/leave/index.wxml'; const WXSS = 'miniprogram/pkg-affairs/leave/index.wxss'; const JS = 'miniprogram/pkg-affairs/leave/index.js';
function judge(wxml, wxss, js) { let n = 0; const push = (c, m) => { if (!c) { n += 1; console.log('FAIL  ' + m); } else { console.log('PASS  ' + m); } };
push(!/class="lv-img-row"/.test(wxml), 'WXML 不得再有 lv-img-row（老缩略图整行）'); push(!/class="lv-img"/.test(wxml), 'WXML 不得再有 lv-img（老缩略图）'); push(!/class="lv-img-del"/.test(wxml), 'WXML 不得再有 lv-img-del（删除链接）');
push(!/onRemoveImage/.test(wxml), 'WXML 不得再绑定 onRemoveImage'); push(!/onRemoveImage/.test(js), 'JS 不得再有 onRemoveImage 处理函数'); push(/class="lv-upload"/.test(wxml), 'WXML 必须保留 lv-upload 上传按钮容器');
push(/上传假条照片/.test(wxml), 'WXML 上传按钮文案含「上传假条照片」'); push(/重新上传假条照片/.test(wxml), 'WXML 已选图后按钮应显示「重新上传假条照片」'); push(/class="lv-shot-wrap"/.test(wxml), 'WXML 必须有就地预览容器 lv-shot-wrap');
push(/class="lv-shot"/.test(wxml), 'WXML 必须有就地缩略图 lv-shot'); push(/bindtap="onPreviewLocalImage"/.test(wxml), 'WXML 缩略图须绑定 onPreviewLocalImage');
push(/onPreviewLocalImage\(\)\s*\{/.test(js), 'JS 必须有 onPreviewLocalImage 处理函数'); push(/wx\.previewImage\(\{\s*urls:\s*\[p\]/.test(js), 'JS 须用本地临时路径直接 wx.previewImage');
push(/\.lv-shot\s*\{/.test(wxss), 'WXSS 必须有 .lv-shot 样式'); push(!/\.lv-img-row/.test(wxss), 'WXSS 不得再有 .lv-img-row'); push(!/\.lv-img\b/.test(wxss), 'WXSS 不得再有 .lv-img');
push(!/\.lv-img-del/.test(wxss), 'WXSS 不得再有 .lv-img-del'); return n; }
if (require.main === module) { const wxml = read(WXML); const wxss = read(WXSS); const js = read(JS); console.log('── 请假表单「假条」：就地预览 + 重传保留，无删除链接'); const bad = judge(wxml, wxss, js);
console.log('\n── 变异自证（改坏任一关键结构必须翻红）'); let mut = 0; const probe = (name, w, s, j) => { if (judge(w, s, j) === 0) { mut++; console.log('FAIL  变异未被抓: ' + name); } else { console.log('PASS  变异被抓: ' + name); } };
probe('删掉就地预览节点', wxml.replace(/<view wx:if="\{\{imageThumb\}\}" data-pressable class="lv-shot-wrap"[\s\S]*?<\/view>/, ''), wxss, js);
probe('删掉放大处理函数', wxml, wxss, js.replace(/onPreviewLocalImage\(\)\s*\{[\s\S]*?\n  \},/, '')); probe('上传按钮文案丢失', wxml.replace('重新上传假条照片', '换一张'), wxss, js); console.log('');
if (bad) { console.log('[FAIL] ' + bad + ' 项未通过'); process.exit(1); }
if (mut) { console.log('[FAIL] ' + mut + ' 组变异自证未通过'); process.exit(1); }
console.log('[PASS] 就地预览与重传保留，删除入口仍封死，变异自证通过'); }
module.exports = { judge };
  }],
  ["check-leave-reason-required", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); let bad = 0; const ok = (m) => console.log('PASS  ' + m); const fail = (m) => { bad += 1; console.log('FAIL  ' + m); };
const chk = (c, m) => (c ? ok(m) : fail(m)); const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
.replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length)); const leaveJs = read('miniprogram/pkg-affairs/leave/index.js'); const leaveWxml = read('miniprogram/pkg-affairs/leave/index.wxml');
const rosterJs = read('miniprogram/pkg-manage/roster/index.js'); const rosterWxml = read('miniprogram/pkg-manage/roster/index.wxml'); const adjust = read('cloudfunctions/adjust/index.js'); const adjustCode = strip(adjust);
console.log('── ① 提交请假申请：选「其他」必填事由说明'); chk(/\{ key: 'PUBLIC', text: '公假' \}/.test(leaveJs) && /\{ key: 'OTHER', text: '其他' \}/.test(leaveJs), 'leave 页事由四选项（公假/病假/事假/其他）齐全');
const submitFn = /onSubmitApply\(\)\s*\{([\s\S]*?)\n  \},/.exec(leaveJs); chk(!!submitFn, '能定位 onSubmitApply'); if (submitFn) { const b = submitFn[1]; chk(/reason === 'OTHER' && !note/.test(b) && /请填写事由说明/.test(b),
'⚠️⚠️ leave 页提交时拦「其他」空说明（前端第一道闸）'); }
chk(/请填写具体事由（必填/.test(leaveWxml), 'leave 页输入框 placeholder 写「必填」（不再是选填）'); const applyFn = /leaveApply: \{([\s\S]*?)\n  \},/.exec(adjust); chk(!!applyFn, '能定位后端 leaveApply'); if (applyFn) { const b = applyFn[1];
chk(/reason === 'OTHER' && !reasonNote/.test(b) && /请填写事由说明/.test(b), '⚠️⚠️ 后端 leaveApply 拦「其他」空说明（绕过界面直调也挡住）'); }
console.log(''); console.log('── ② 请假登记：新增事由 + 选「其他」必填'); chk(/const REASON_OPTS = \[/.test(rosterJs) && /\{ key: 'PUBLIC', text: '公假' \}/.test(rosterJs), 'roster 页有与申请页同口径的事由四选项');
chk(/leaveReasonOpts: REASON_OPTS/.test(rosterJs) && /leaveReasonIndex: 0/.test(rosterJs), 'roster data 有事由状态（默认公假）'); const pickFn = /onLeavePick\(e\)\s*\{([\s\S]*?)\n  \},/.exec(rosterJs);
chk(!!pickFn, '能定位 onLeavePick'); if (pickFn) { const b = pickFn[1]; chk(/reason === 'OTHER' && !reasonNote/.test(b) && /请填写事由说明/.test(b), '⚠️⚠️ 登记提交时拦「其他」空说明（前端第一道闸）');
chk(/reason,/.test(b) && /reasonNote/.test(b), '登记 payload 带 reason 与 reasonNote'); }
const reasonChange = /onLeaveReasonChange\(e\)\s*\{([\s\S]*?)\n  \},/.exec(rosterJs); chk(!!reasonChange && /REASON_OPTS\[idx\]/.test(reasonChange[1]), 'roster 有事由变更 handler（读 picker 下标）');
chk(/catchtap="onLeaveReasonTap"/.test(rosterWxml) && /leaveReasonIsOther/.test(rosterWxml), 'roster wxml 有事由平铺胶囊 + 「其他」手填框（2027-01-01 升级）'); const addFn = /addLeave: \{([\s\S]*?)\n  \},/.exec(adjust);
chk(!!addFn, '能定位后端 addLeave'); if (addFn) { const b = addFn[1]; chk(/LEAVE_REASONS\.includes\(payload\.reason\)/.test(b), '后端 addLeave 事由过白名单'); chk(/reason === 'OTHER' && !reasonNote/.test(b) && /请填写事由说明/.test(b),
'⚠️⚠️ 后端 addLeave 拦「其他」空说明（第二道闸）'); chk(/source, reason, reason_note\)/.test(b) && /reasonNote \|\| null/.test(b), '后端 addLeave 把 reason/reason_note 落库'); }
console.log(''); console.log('── ③ 后端下发 reason（课堂情况分列要用到）'); const reasonSelect = (adjust.match(/l\.start_time, l\.end_time, l\.periods, l\.leave_image, l\.reason,/g) || []).length;
chk(reasonSelect >= 2, 'leaveBoard 与 leaveSummary 两处 SQL 都 SELECT 了 l.reason'); const reasonMap = (adjust.match(/reason: r\.reason \|\| '',/g) || []).length; chk(reasonMap >= 2, '两处 list 映射都回 reason 字段');
console.log(''); if (bad) { console.log('[FAIL] ' + bad + ' 项未通过'); process.exit(1); }
console.log('[PASS] 请假事由（必填 + 登记 + 下发）体检全部通过');
  }],
  ["check-leave-register", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); let bad = 0; const ok = (m) => console.log('PASS  ' + m); const fail = (m) => { bad++; console.log('FAIL  ' + m); };
function braceBlock(src, idx) { const open = src.indexOf('{', idx); if (open < 0) return ''; let d = 0; for (let i = open; i < src.length; i++) { const c = src[i]; if (c === '{') d++;
else if (c === '}') { d--; if (!d) return src.slice(idx, i + 1); }
}
return ''; }
function routeBlock(src, action) { const re = new RegExp('(?:^|\\n)\\s{2}' + action + ":\\s*\\{"); const m = re.exec(src); return m ? braceBlock(src, m.index + m[0].length - 1) : ''; }
function fnBody(src, name) { const re = new RegExp('(?:async\\s+)?function\\s+' + name + '\\s*\\('); const m = re.exec(src); return m ? braceBlock(src, m.index) : ''; }
const adjust = read('cloudfunctions/adjust/index.js'); const guardSrc = read('cloudfunctions/common/guard.js'); const auth = read('cloudfunctions/auth/index.js'); const appJs = read('miniprogram/app.js');
const rosterJs = read('miniprogram/pkg-manage/roster/index.js'); const rosterWxml = read('miniprogram/pkg-manage/roster/index.wxml');
function audit(adjustSrc) { const p = []; ['leaveBoard', 'leaveSummary'].forEach((a) => { const b = routeBlock(adjustSrc, a); if (!b) { p.push('缺少路由 ' + a); return; }
if (!/guard\.requireLeaveView\s*\(/.test(b)) p.push(a + ' 没有 requireLeaveView 守卫（辅导员应可读不可写）'); if (!/guard\.resolveClassId\s*\(/.test(b)) p.push(a + ' 取班没有用 guard.resolveClassId（跨班会串班）');
if (/guard\.classIdOf\s*\(/.test(b)) p.push(a + ' 用了 classIdOf（忽略传入 classId，超管看别班也会显示本班人数）'); }); ['addLeave', 'cancelLeave'].forEach((a) => { const b = routeBlock(adjustSrc, a); if (!b) { p.push('缺少路由 ' + a); return; }
if (!/guard\.requireLeaveRegister\s*\(/.test(b)) p.push(a + ' 没有 requireLeaveRegister 守卫'); }); const add = routeBlock(adjustSrc, 'addLeave'); if (add) {
if (!/INSERT INTO leave_request\s*\(\s*class_id\s*,/.test(add)) p.push('addLeave 写 leave_request 时没有显式 class_id'); if (!/group_tag\s*<>\s*'X'/.test(add)) p.push('addLeave 没有排除教职工（group_tag <> \'X\'）');
if (!/notTest\s*\(/.test(add)) p.push('addLeave 没有排除测试账号'); if (!/status\s*=\s*'APPROVED'[\s"'+]*AND\s+start_date\s*=\s*\?/.test(add)) { p.push('addLeave 缺少幂等检查（同人同区间重复提交会双写）'); }
if (!/IFNULL\(\s*periods\s*,/.test(add)) { p.push('addLeave 的幂等没比时段（半天假会被同日的整天假吞掉，登记不进去）'); }
}
const apply = routeBlock(adjustSrc, 'applyLeave'); if (apply && !/INSERT INTO leave_request\s*\(\s*class_id\s*,/.test(apply)) { p.push('applyLeave 写 leave_request 时没有显式 class_id（靠 DEFAULT 1 蒙对，多班会串班）'); }
const cancel = routeBlock(adjustSrc, 'cancelLeave'); if (cancel) { if (!/status\s*=\s*'APPROVED'/.test(cancel)) p.push('cancelLeave 没有复查「是否仍被另一条生效请假覆盖」');
if (!/continue;/.test(cancel)) p.push('cancelLeave 缺少「仍被覆盖则不恢复」的 continue 分支'); }
return p; }
console.log('── ① 路由与守卫'); const problems = audit(adjust); problems.forEach(fail); if (!problems.length) ok('leaveBoard / leaveSummary（查看）用 requireLeaveView；addLeave / cancelLeave（写）用 requireLeaveRegister');
console.log('\n── ② guard.js：学生班委判定'); const isC = fnBody(guardSrc, 'isCommittee'); if (!isC) fail('guard.js 缺 isCommittee');
else if (!/group_tag\s*!==\s*'X'/.test(isC)) fail('isCommittee 没有排除教职工（辅导员也是 role=ADMIN/MONITOR，必须按 group_tag 排除）'); else ok('isCommittee 排除了教职工（group_tag !== \'X\'）');
if (!/function\s+requireLeaveRegister\s*\(/.test(guardSrc)) fail('guard.js 缺 requireLeaveRegister'); else ok('requireLeaveRegister 存在');
if (!/function\s+requireLeaveView\s*\(/.test(guardSrc)) fail('guard.js 缺 requireLeaveView'); else ok('requireLeaveView 存在');
if (!/module\.exports[\s\S]*isCommittee[\s\S]*requireLeaveRegister[\s\S]*requireLeaveView/.test(guardSrc)) fail('isCommittee / requireLeaveRegister / requireLeaveView 没有导出'); else ok('三者均已导出');
console.log('\n── ③ 能力位单一来源（auth → app → 页面）'); if (!/canLeave:\s*perms\.issued\.canLeave/.test(auth)) { fail('auth.login 未由真源下发 canLeave（应来自 duty/leave.register 能力）');
} else ok('auth.login 由真源下发 canLeave（等价 isSuper || isCommittee）'); if (!/canLeave\(\)\s*\{[\s\S]*?p\.canLeave/.test(appJs)) fail('app.js 缺 canLeave() 读取 profile.canLeave'); else ok('app.js 读取 profile.canLeave（前端不自算角色）');
if (!/canLeave\s*:/.test(rosterJs) || !/canLeave\s*&&/.test(rosterJs)) fail('roster 页没有用 canLeave 控制入口/加载'); else ok('roster 页按 canLeave 控制入口与看板加载');
const apiHits = ['leaveBoard', 'leaveAdd', 'leaveCancel'].filter(n => rosterJs.indexOf('api.' + n + '(') >= 0);
if (apiHits.length !== 3) fail('roster 页没有接线全部三个 api（缺 ' + ['leaveBoard', 'leaveAdd', 'leaveCancel'].filter(n => apiHits.indexOf(n) < 0).join('/') + '）'); else ok('roster 页接线 leaveBoard / leaveAdd / leaveCancel');
if (!/leaveShow/.test(rosterWxml)) fail('请假弹层没有进 page-meta 的滚动锁表达式（滚动穿透）'); else ok('leaveShow 已进 page-meta 滚动锁'); console.log('\n── ⑥ 前端兜底：请假名单必须与本班名单交叉过滤（防后端串班）');
if (/_sanitizeLeaveRows\s*\(/.test(rosterJs) && /rows\.filter\(r => ids\[r\.memberId\]\)/.test(rosterJs)) { ok('roster 页用本班名单交叉过滤请假行（后端串班时的兜底）'); } else fail('roster 页没有「只保留本班成员」的请假行过滤');
if (/if \(kw \|\| !members\.length\) return rows;/.test(rosterJs)) { ok('过滤只在成员搜索为空时启用（搜索态 members 是子集，过滤会误删本班的人）'); } else fail('过滤缺「搜索态跳过」保护 —— 搜索时会把本班请假的人误删'); if (/_resanitizeLeave\(\)/.test(rosterJs)) {
ok('名单到齐后会再过滤一次（处理 leaveBoard 与 member.list 的到达顺序竞态）'); } else fail('缺「名单到齐后重新过滤」—— leaveBoard 先返回时兜底不生效'); if (/dropped\s*\n?\s*\?/.test(rosterJs) || /dropped/.test(rosterJs)) {
ok('发生过过滤时统计按过滤后的行重算（否则「请假人数」仍是后端那份串班数字）'); } else fail('过滤后没有重算统计'); console.log('\n── ④ 变异自证：删掉 addLeave 的守卫 → 必须判死');
const mutated = adjust.replace(/(\n\s{2}addLeave:\s*\{[\s\S]*?)guard\.requireLeaveRegister\(ctx\);/, '$1'); if (mutated === adjust) fail('变异没生效（锚点失配）→ 自证无效'); else { const mp = audit(mutated);
if (mp.some(x => x.indexOf('addLeave') >= 0 && x.indexOf('requireLeaveRegister') >= 0)) ok('变异被抓：' + mp.find(x => x.indexOf('addLeave') >= 0)); else fail('变异未被抓住（判据被削弱）：' + JSON.stringify(mp)); }
console.log('\n── ⑤ 变异自证：leaveBoard 取班改成 classIdOf（跨班串号）→ 必须判死'); const m2 = adjust.replace(
/(leaveBoard:\s*\{[\s\S]*?)const classId = await guard\.resolveClassId\(pool, ctx, payload\);/, '$1const classId = guard.classIdOf(ctx);'
); if (m2 === adjust) fail('变异没生效（锚点失配）→ 自证无效'); else { const mp2 = audit(m2); const hit = mp2.find(x => x.indexOf('leaveBoard') >= 0 && x.indexOf('classIdOf') >= 0); if (hit) ok('变异被抓：' + hit);
else fail('变异未被抓住（判据被削弱）：' + JSON.stringify(mp2)); }
console.log(''); if (bad) { console.log('[FAIL] ' + bad + ' 项未通过'); process.exit(1); }
console.log('[PASS] 请假登记权限与多班隔离体检通过');
  }],
  ["check-leave-result-notice-privacy", async (fs, path, ROOT, console, process, E) => {
const read = p => fs.readFileSync(p, 'utf8'); const stripJs = t => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''); const SRC = { adjust: read(path.join(ROOT, 'cloudfunctions/adjust/index.js')),
media: read(path.join(ROOT, 'cloudfunctions/media/index.js'))
}; const tail = (s, marker) => { const i = s.indexOf(marker); return i < 0 ? '' : s.slice(i); };
function buildProbes(S) { const adjust = stripJs(S.adjust); const media = stripJs(S.media); const list = tail(media, '  msgList: {'); const touch = tail(media, 'async function noticeTouchable'); const p = {};
p.writeToApplicant = (adjust.match(/memberIds:\s*\[memberId\]/g) || []).length >= 2; p.listGuard = /n\.title NOT IN \('请假已通过','请假未通过'\)/.test(list) &&
/notice_msg_target t3/.test(list) && /t3\.member_id = \?/.test(list); p.touchGuard = /n\.title NOT IN \('请假已通过','请假未通过'\)/.test(touch) &&
/notice_msg_target tp/.test(touch) && /tp\.member_id = \?/.test(touch); return p; }
function visible(title, viewer, publisher, targets, isSuper, guarded) { const inTarget = targets.indexOf(viewer) >= 0; let ok = !!isSuper || publisher === viewer || inTarget;
if (guarded && (title === '请假已通过' || title === '请假未通过')) ok = inTarget; return ok; }
const PROBES = buildProbes(SRC); let failed = 0; const ok = m => console.log('  ✓ ' + m); const bad = m => { failed++; console.log('  ✗ ' + m); }; const check = (c, m) => (c ? ok(m) : bad(m)); console.log('── ① 源码契约');
Object.keys(PROBES).forEach(k => check(PROBES[k], '契约 ' + k)); console.log('── ② 回放生产库 #110（超管13 / 发布者23 / target=[25] / 请假未通过）'); const C = { title: '请假未通过', publisher: 23, targets: [25] };
check(visible(C.title, 13, C.publisher, C.targets, true, PROBES.listGuard) === false, '超管(13)不再看到发给申请人(25)的驳回结果'); check(visible(C.title, 25, C.publisher, C.targets, true, PROBES.listGuard) === true,
'申请人(25)本人仍可见自己的驳回结果'); check(visible(C.title, 23, C.publisher, C.targets, false, PROBES.listGuard) === false, '审批人(23)作为发布者不再看到该结果（仅当事人）'); check(visible('请假已通过', 13, 13, [25], true, PROBES.listGuard) === false,
'通过结果同样受收窄（超管审批别人时自己不收到）'); check(visible('班级通知', 13, 23, [25], true, PROBES.listGuard) === true, '普通通知不受影响，超管 oversight 仍在'); console.log('── ③ 变异自证');
function mutateScoped(src, marker, re, replacement) { const i = src.indexOf(marker); if (i < 0) return null; const seg = src.slice(i); const next = seg.replace(re, replacement || '');
return next === seg ? null : src.slice(0, i) + next; }
const GUARD_RE = /\s*AND \(n\.title NOT IN \('请假已通过','请假未通过'\)[\s\S]{0,260}?member_id = \?\)\)/; const mutants = [ { name: 'msgList 去掉审批结果隐私收窄', expect: 'listGuard', key: 'media',
build: s => mutateScoped(s, '  msgList: {', GUARD_RE)
}, { name: 'msgList 只收窄通过、漏掉未通过', expect: 'listGuard', key: 'media', build: s => mutateScoped(s, '  msgList: {', /'请假已通过','请假未通过'/, "'请假已通过','其它'")
}, { name: 'noticeTouchable 去掉审批结果隐私收窄', expect: 'touchGuard', key: 'media', build: s => mutateScoped(s, 'async function noticeTouchable', GUARD_RE)
}, { name: '审批结果改发给审批人本人', expect: 'writeToApplicant', key: 'adjust', build: s => { const i = s.indexOf("title: '请假未通过'"); if (i < 0) return null;
const seg = s.slice(i, i + 400).replace('memberIds: [memberId]', 'memberIds: [me.id]'); return s.slice(0, i) + seg + s.slice(i + 400); }
}
]; mutants.forEach(mt => { const badSrc = mt.build(SRC[mt.key]); if (badSrc === null) { bad('变异锚点没命中源码：' + mt.name); return; }
const next = Object.assign({}, SRC); next[mt.key] = badSrc; const r = buildProbes(next); check(r[mt.expect] === false, '变异被抓：' + mt.name); }); console.log(failed === 0
? '\nOK · 请假审批结果通知仅当事人可见门禁通过'
: '\nFAIL · 请假审批结果通知隐私门禁 ' + failed + ' 项未通过'); process.exit(failed === 0 ? 0 : 1);
  }],
  ["check-leave-tag-realtime", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); let bad = 0; const ok = (m) => console.log('PASS  ' + m); const fail = (m) => { bad += 1; console.log('FAIL  ' + m); };
const chk = (c, m) => (c ? ok(m) : fail(m)); const ROSTER_JS = 'miniprogram/pkg-manage/roster/index.js'; const ROSTER_WXML = 'miniprogram/pkg-manage/roster/index.wxml'; const js = read(ROSTER_JS); const wxml = read(ROSTER_WXML);
const strip = (src) => src
.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
.replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length)); const code = strip(js); console.log('── ① 「请假中」标签必须用实时口径');
const fn = /_applyLeaveRows\(list, backendStat, dropped\)\s*\{([\s\S]*?)\n {2}\},\n\n {2}\/\*\*/.exec(js); chk(!!fn, '能定位 _applyLeaveRows'); if (fn) { const body = strip(fn[1]);
chk(/nowList\.forEach\(x => \{ map\[x\.memberId\] = true; \}\);/.test(body),
    '🔴⚠️⚠️ `leaveMap` 由 **nowList**（实时口径）填 —— 用 `list`（日期全列）填就是本 bug');
chk(!/list\.forEach\(x => \{ map\[x\.memberId\] = true; \}\);/.test(body),
    '🔴⚠️ 不得用日期口径的 `list` 填 leaveMap（半天假过了时段仍标「请假中」= 用户实拍）');
const iNow = body.indexOf('const nowList = list.filter'); const iMap = body.indexOf('nowList.forEach'); chk(iNow >= 0, '方法体内有 nowList 的定义'); chk(iNow < iMap,
    '🔴⚠️⚠️ `nowList` 的定义**必须在前**、填 map 在后（反了会读到 undefined ⇒ 标签全没了）');
chk(/nowList\s*=\s*list\.filter\(x => inLeaveWindowFront\(x,\s*clock/.test(body)
&& /inLeaveWindowFront\(row, clock, today\)/.test(js), '⚠️⚠️ 半天假按共享函数 inLeaveWindowFront 判定（多时段 + 跨天首中末日；整天假恒在假）'); chk(/leave:\s*nowList\.length/.test(body),
    '⚠️ `leaveNow` 计数也用 nowList（与标签同源，两处不许一个实时一个日期）');
chk(/leaveList:\s*list,/.test(body),
    '🔴⚠️ `leaveList` 仍是**日期口径全列**（弹层「今日请假 N 人」= 今天请过假的人，含已过时段）；'
+ '⚠️ 不许跟着标签一起改成实时 ⇒ 名单会只剩此刻在假的人，与「N 人」计数对不上'); }
chk(/const clock = this\._clockNow\(\);/.test(code), '⚠️ 取时刻用 this._clockNow()（项目自己的钟，不要 new Date() 手搓）'); chk(/method: 'POST'/, js, '（无关项，仅确保文件可读）'); console.log(''); console.log('── ② WXML：标签的显示条件');
chk(/wx:if="\{\{leaveMap\[item\.id\]\}\}" class="mb-tag leave">请假中<\/view>/.test(strip(wxml)), '「请假中」标签由 leaveMap 查表驱动（WXML 不能调方法 ⇒ 必须 JS 算好 map）'); chk(/leaveMap: \{\}/.test(js), 'leaveMap 有初值 {}（不设初值首渲染会 undefined）');
console.log(''); console.log('── ③ 变异自证：改坏一处必须被抓到（内存副本，不落盘）');
function judge(o) { const src = o || {}; const v = src.js || js; const vb = strip(v); let n = 0; const push = (x) => { if (!x) n += 1; };
const f = /_applyLeaveRows\(list, backendStat, dropped\)\s*\{([\s\S]*?)\n {2}\},\n\n {2}\/\*\*/.exec(v); push(!!f); if (f) { const body = strip(f[1]);
push(/nowList\.forEach\(x => \{ map\[x\.memberId\] = true; \}\);/.test(body)); push(!/list\.forEach\(x => \{ map\[x\.memberId\] = true; \}\);/.test(body)); const iNow = body.indexOf('const nowList = list.filter');
const iMap = body.indexOf('nowList.forEach'); push(iNow >= 0); push(iNow >= 0 && iNow < iMap); push(/nowList\s*=\s*list\.filter\(x => inLeaveWindowFront\(x,\s*clock/.test(body)
&& /inLeaveWindowFront\(row, clock, today\)/.test(v)); push(/leave:\s*nowList\.length/.test(body)); push(/leaveList:\s*list,/.test(body)); }
push(/const clock = this\._clockNow\(\);/.test(vb)); push(/leaveMap: \{\}/.test(v)); return n; }
const MUT = [ { name: 'M1 leaveMap 退回日期口径（**本 bug 本身**：半天假过了时段仍标「请假中」）', apply: () => ({ js: js.replace('nowList.forEach(x => { map[x.memberId] = true; });', 'list.forEach(x => { map[x.memberId] = true; });')
})
}, { name: 'M2 半天假不看时段（整天假与半天假一律算「请假中」）', apply: () => ({ js: js.replace('const nowList = list.filter(x => inLeaveWindowFront(x, clock, util.todayStr()));', 'const nowList = list.slice();')
})
}, { name: 'M3 标签反了（不在假里才算请假中 —— 正好相反）', apply: () => ({ js: js.replace('const nowList = list.filter(x => inLeaveWindowFront(x, clock, util.todayStr()));',
'const nowList = list.filter(x => !inLeaveWindowFront(x, clock, util.todayStr()));')
})
}, { name: 'M4 nowList 定义挪到填 map 之后（读到 undefined ⇒ 标签全没了）', apply: () => ({
js: js.replace('const nowList = list.filter(x => inLeaveWindowFront(x, clock, util.todayStr()));\n    const map = {};\n    nowList.forEach(x => { map[x.memberId] = true; });',
'const map = {};\n    nowList.forEach(x => { map[x.memberId] = true; });\n    const nowList = list.filter(x => inLeaveWindowFront(x, clock, util.todayStr()));')
})
}, { name: 'M5 弹层名单 leaveList 也改成实时（名单只剩此刻在假的人 ⇒ 与「N 人」计数对不上）', apply: () => ({ js: js.replace('leaveList: list,', 'leaveList: nowList,')
})
}
]; let caught = 0; MUT.forEach((c) => { const before = judge(); if (before !== 0) { fail('变异「' + c.name + '」跑之前基线就不为 0（' + before + ' 条）—— 判据与实现已漂移，先修判据'); bad += 1; return; }
let over = {}; try { over = c.apply(); } catch (e) { fail('变异「' + c.name + '」构造失败：' + e.message); bad += 1; return; }
const orig = { js }; const touched = ['js'].some((k) => over[k] && over[k] !== orig[k]); if (!touched) { fail('变异「' + c.name + '」**没有真的改到源码**（锚点失效：replace 找不到就原样返回）'
+ ' ⇒ 门禁测的是原文件，这就是「变异没被抓到」的典型假通过。**先修锚点。**'); bad += 1; return; }
let n; try { n = judge(over); } catch (e) { fail('变异「' + c.name + '」跑挂了（' + e.message + '）—— 变异体必须能真跑'); bad += 1; return; }
if (n > 0) { ok('变异「' + c.name + '」被门禁抓到（' + n + ' 条判据翻红）'); caught += 1; }
else { fail('变异「' + c.name + '」**没被抓到** —— 判据失效'); bad += 1; }
}); if (caught === MUT.length) ok(MUT.length + '/' + MUT.length + ' 条变异全部被抓'); console.log(''); if (bad) { console.log('[FAIL] ' + bad + ' 项未通过'); process.exit(1); }
console.log('[PASS] 「请假中」标签实时口径体检通过');
  }],
];
runSuite('check-suite-leave-fee', RULES);
