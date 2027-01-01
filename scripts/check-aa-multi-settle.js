#!/usr/bin/env node
/**
 * 门禁：AA 分账「多笔垫付 + 最少转账结算」（2026-12-24 · card#1122 方案1）
 * ============================================================
 * 静态锁住：单一纯函数真源、零 wx/storage/请求、单笔路径原入口与门禁锚点零回归、
 *   删人先清绑定明细防孤儿 payerId、复制与删项/删人用 catchtap、脱敏复制零长数字与外链。
 * 行为回放：真跑 settleMulti / buildMultiCopyText / maskLongDigits（净额代数和恒 0、
 *   转账合计 = 人均合计 = 总花费、转账笔数 ≤ N-1、3 人 3 笔最少转账、页数上限）与页面态回放。
 * 变异自证：改坏任一关键锚点必翻红（M2/M5）。
 * 用法：node scripts/check-aa-multi-settle.js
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
  fn: 'miniprogram/pkg-tools/utils/aa-split.js',
  js: 'miniprogram/pkg-tools/tool-aa/index.js',
  wxml: 'miniprogram/pkg-tools/tool-aa/index.wxml',
  wxss: 'miniprogram/pkg-tools/tool-aa/index.wxss'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function loadFn(code) {
  const box = { module: { exports: {} } };
  box.exports = box.module.exports;
  vm.runInNewContext(code, box, { filename: 'aa-split.js' });
  return box.module.exports;
}

function loadPage(S, modAa, wxObj) {
  const box = {
    module: { exports: {} }, exports: {}, console, Date, Math, Number, String, Object, Array,
    require: (p) => (p.indexOf('aa-split') >= 0 ? modAa : { rootClass: () => '', mount() {}, unmount() {} }),
    getApp: () => ({}), wx: wxObj || {},
    Page: (def) => { box.__def = def; }
  };
  // 用本轮真实源码（支持 S.js 变异）
  vm.runInNewContext(S.js, box, { filename: 'tool-aa/index.js' });
  const def = box.__def;
  const page = Object.assign({}, def);
  page.data = Object.assign({}, def.data);
  page.setData = function (patch, cb) { Object.assign(this.data, patch); if (typeof cb === 'function') cb.call(this); };
  return { def, page };
}

function judge(S) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js);
  const wxml = stripWxml(S.wxml);

  // ① 单一真源与零运行时依赖
  p(S.fn.indexOf('function settleMulti(') >= 0 && S.fn.indexOf('function buildMultiCopyText(') >= 0 &&
    S.fn.indexOf('function normalizeNames(') >= 0 && S.fn.indexOf('function maskLongDigits(') >= 0,
  'aa-split 缺多笔结算真源函数');
  p(!/\b(wx\.|require\(|api\.|getApp\(|setStorage|getStorage)/.test(S.fn), '多笔真源引入运行时依赖');
  p(S.js.indexOf("require('../utils/aa-split')") >= 0 && js.indexOf('aa.settleMulti(') >= 0 &&
    js.indexOf('aa.buildMultiCopyText(') >= 0 && js.indexOf('aa.normalizeNames(') >= 0,
  'AA 页未调用多笔结算真源');
  p(!/\b(api\.|request\(|getStorage|setStorage)/.test(js), 'AA 页含请求或持久化（应纯本地）');

  // ② 单笔路径零回归
  p(js.indexOf('aa.toCents(') >= 0 && js.indexOf('aa.split(') >= 0 && js.indexOf('aa.buildCopyText(') >= 0,
  '单笔均摊路径被误伤');
  p(wxml.indexOf('type="digit"') >= 0 && wxml.indexOf('type="number"') >= 0 &&
    wxml.indexOf('catchtap="onCopy"') >= 0 && wxml.indexOf('catchtap="onClear"') >= 0,
  '单笔入口/复制清空 catchtap 被误伤');
  p(wxml.indexOf('mode === \'single\'') >= 0 && wxml.indexOf('data-mode="multi"') >= 0,
  '单笔/多笔轻切换入口缺失');
  p(wxml.indexOf('catchtap="onMultiItemDel"') >= 0 && wxml.indexOf('catchtap="onMultiMemberDel"') >= 0 &&
    wxml.indexOf('catchtap="onMultiItemAdd"') >= 0, '多笔增删明细/成员未接 catchtap');
  p(S.wxss.indexOf('var(--brand)') >= 0 && S.wxss.indexOf('var(--text-1)') >= 0 && S.wxss.indexOf('var(--fill-soft)') >= 0,
  '多笔样式未用主题令牌');
  // 2027-01-01 1.1.0.4-rework-1：方案3 样式单一干净规则块，禁止重复粘贴覆盖（M2/M5）
  ['.aa-edit ', '.aa-edit-cancel ', '.aa-settle ', '.aa-settle.on ', '.aa-copy-unsettled '].forEach((sel) => {
    p(S.wxss.split(sel).length - 1 === 1, '方案3 样式重复粘贴未去重: ' + sel);
  });
  p(S.wxss.indexOf('var(--brand-light)') < 0, '方案3 样式使用未定义主题令牌(--brand-light)');
  p(!/AI|智能/.test(wxml + js), '界面或逻辑出现技术字眼');
  p(!/https?:\/\/|收款码|二维码/.test(wxml + js), '出现外链或收款码字样');

  // ③ 删人先清绑定明细（防孤儿 payerId）
  const delMember = (js.match(/onMultiMemberDel\(e\)\s*\{([\s\S]*?)\n  \}/) || [])[1] || '';
  p(delMember.indexOf('it.payerId !== id') >= 0 && delMember.indexOf('m.id !== id') >= 0,
  '删成员未先清其绑定明细');
  const namesInput = (js.match(/onMultiNamesInput\(e\)\s*\{([\s\S]*?)\n  \}/) || [])[1] || '';
  p(namesInput.indexOf('validIds[it.payerId]') >= 0, '改名册未清已删成员的孤儿明细');
  const clearBody = (js.match(/onClear\(\)\s*\{([\s\S]*?)\n  \}/) || [])[1] || '';
  p(clearBody.indexOf("multiTotalText: '0.00'") >= 0 && clearBody.indexOf("multiPerText: '0.00'") >= 0 &&
    clearBody.indexOf("multiTransferSumText: '0.00'") >= 0, '清空未复位多笔文案（残留脏金额）');
  // rework 7 项前 5 项静态锁：去重 / 单一分隔符真源 / 字符串 payerId / 降序贪心
  p(S.fn.indexOf('if (v && !seen[v])') >= 0 && S.fn.indexOf('seen[v] = true;') >= 0,
  'normalizeNames 未按首次出现顺序去重');
  p(namesInput.indexOf('aa.normalizeNames(raw)') >= 0 && namesInput.indexOf('raw.split(') < 0,
  '改名册未直接传 raw 给单一真源 normalizeNames（分隔符漂移 M1）');
  p(namesInput.indexOf("String(this.data.multiPayerId || '')") >= 0 && namesInput.indexOf('validIds[payerId]') >= 0 &&
    js.indexOf("multiPayerId: ''") >= 0, '选中垫付人未走字符串口径（编辑成员即被重置）');
  p(S.fn.indexOf('creditors.sort((a, b) => b.left - a.left)') >= 0 &&
    S.fn.indexOf('debtors.sort((a, b) => b.left - a.left)') >= 0, '贪心撮合未按金额降序排序');
  // 删至 1 人 fail-closed 与 1 人态禁止记账（M1/M5）
  p(delMember.indexOf('if (members.length < 2)') >= 0 &&
    delMember.indexOf('multiMembers: [],') >= 0 && delMember.indexOf('multiItems: [],') >= 0 &&
    delMember.indexOf("multiPayerId: ''") >= 0, '删至 1 人未与 onMultiNamesInput 同源 fail-closed');
  const itemAdd = (js.match(/onMultiItemAdd\(\)\s*\{([\s\S]*?)\n  \}/) || [])[1] || '';
  p(itemAdd.indexOf('(this.data.multiMembers || []).length < 2') >= 0, 'onMultiItemAdd 缺人数下限守卫');
  p(js.indexOf("this.data.mode === 'multi' ? '请先填写至少 2 位成员' : '请先输入金额'") >= 0,
  'multi 模式无文案复制提示未区分口径');
  // 1.0.9.88-rework-1：逐字加人自动并入分摊人 + 删成员归零回落全员（M1 同源）
  p(namesInput.indexOf('prevIds[m.id] = true;') >= 0 && namesInput.indexOf('!prevIds[id] || keptPart.indexOf(id) >= 0') >= 0,
  'onMultiNamesInput 未让新增成员默认参与并保留旧成员手动取消态');
  p(delMember.indexOf('partIds = members.map((m) => m.id)') >= 0,
  'onMultiMemberDel 归零未与 onMultiNamesInput 同源回落全员');

  // ④ 行为回放：纯函数不变量
  const m = loadFn(S.fn);
  const names = ['甲', '乙', '丙'];
  const items = [
    { payer: '甲', cents: 3000, reason: '午餐' },
    { payer: '乙', cents: 1500, reason: '打车' },
    { payer: '丙', cents: 1500, reason: '饮料' }
  ];
  const r = m.settleMulti(names, items);
  p(!!r, 'settleMulti 正常输入返回空');
  p(r.totalCents === 6000 && r.perCents === 2000 && r.remainder === 0, '总花费/人均计算错误（6000/3=2000）');
  const netSum = r.shares.reduce((a, b) => a + b.netCents, 0);
  const paidSum = r.shares.reduce((a, b) => a + b.paidCents, 0);
  const fairSum = r.shares.reduce((a, b) => a + b.fairCents, 0);
  const posSum = r.shares.reduce((a, b) => a + Math.max(0, b.netCents), 0);
  p(netSum === 0, '净额代数和不为 0（' + netSum + '）');
  p(paidSum === r.totalCents && fairSum === r.totalCents, '实付/应担合计不等于总花费（守恒破坏）');
  p(r.transferSumCents === posSum, '转账合计不等于应收方净额之和（守恒破坏）');
  p(r.transferCount <= names.length - 1, '转账笔数超过 N-1（' + r.transferCount + '）');
  // 甲垫3000/乙1500/丙1500，人均2000 ⇒ 甲净+1000（应收）、乙丙各-500（各付500给甲）
  p(r.transferCount === 2 && r.transfers.every((t) => t.to === '甲' && t.cents === 500),
  '3 人 3 笔（甲垫30/乙15/丙15）应为 2 笔各「乙/丙转给甲 5.00 元」');
  p(r.shares[0].netCents === 1000 && r.shares[1].netCents === -500 && r.shares[2].netCents === -500,
  '每人净额错误（甲+1000/乙-500/丙-500）');

  // 余额余数分给前 N 人，守恒仍成立
  const rRem = m.settleMulti(['甲', '乙', '丙'], [{ payer: '甲', cents: 1000 }]);
  p(rRem.perCents === 333 && rRem.remainder === 1 && rRem.shares[0].fairCents === 334 &&
    rRem.shares[1].fairCents === 333 && rRem.shares[2].fairCents === 333, '余数分未给前 N 人');
  const remPos = rRem.shares.reduce((a, b) => a + Math.max(0, b.netCents), 0);
  p(rRem.shares.reduce((a, b) => a + b.fairCents, 0) === 1000 && rRem.transferSumCents === remPos,
  '余数场景守恒破坏');
  p(rRem.transferCount === 2 && rRem.transferCount <= 2, '余数场景转账笔数应 ≤ N-1=2');

  // 全平账 / 多笔复杂场景
  const rEven = m.settleMulti(['甲', '乙'], [{ payer: '甲', cents: 1000 }, { payer: '乙', cents: 1000 }]);
  p(rEven.transferCount === 0 && rEven.transferSumCents === 0, '已平账仍生成转账');
  const rBig = m.settleMulti(['a', 'b', 'c', 'd', 'e'], [
    { payer: 'a', cents: 999 }, { payer: 'b', cents: 1201 }, { payer: 'c', cents: 500 }, { payer: 'd', cents: 2300 }
  ]);
  const bigPos = rBig.shares.reduce((a, b) => a + Math.max(0, b.netCents), 0);
  p(rBig.shares.reduce((a, b) => a + b.netCents, 0) === 0 && rBig.transferSumCents === bigPos &&
    rBig.transferCount <= 4, '5 人复杂场景守恒或笔数失败');

  // 归一化与 fail-closed
  p(m.normalizeNames(['甲', ' ', '乙']).length === 2, '2 位成员归一失败');
  // rework：首次出现顺序去重、空格分隔单一真源、去重后 <2 人 fail-closed
  p(JSON.stringify(m.normalizeNames(['甲', '甲', '乙'])) === '["甲","乙"]', '重名未去重（财务守恒崩塌）');
  p(JSON.stringify(m.normalizeNames('甲 乙 丙')) === '["甲","乙","丙"]', '空格分隔归一失败（分隔符漂移）');
  p(m.normalizeNames('甲 甲').length === 0, '去重后不足 2 人未 fail-closed');
  const dupRes = m.settleMulti(['甲', '甲', '乙'], [{ payer: '甲', cents: 300 }]);
  p(dupRes && dupRes.names.length === 2 && dupRes.totalCents === 300 &&
    dupRes.shares.reduce((a, b) => a + b.paidCents, 0) === 300 &&
    dupRes.shares.reduce((a, b) => a + b.netCents, 0) === 0, '重名入参破坏财务守恒');
  // 4 人净额 [+50,+150,-150,-50] 对称用例应仅 2 笔（降序贪心）
  const sym = m.settleMulti(['a', 'b', 'c', 'd'], [
    { payer: 'a', cents: 250 }, { payer: 'b', cents: 350 },
    { payer: 'c', cents: 50 }, { payer: 'd', cents: 150 }
  ]);
  p(sym.shares.map((s) => s.netCents).join(',') === '50,150,-150,-50' &&
    sym.transferCount === 2 && sym.transferSumCents === 200 &&
    sym.shares.reduce((a, b) => a + b.netCents, 0) === 0, '4 人对称净额未跑出最优 2 笔（贪心未排序）');
  p(m.normalizeNames(['甲']).length === 0 && m.normalizeNames([]).length === 0, '少于 2 人未 fail-closed');
  const many = [];
  for (let i = 0; i < 25; i++) many.push('人' + i);
  p(m.normalizeNames(many).length === 20, '超过 20 人未截断');
  const manyItems = [];
  for (let i = 0; i < 40; i++) manyItems.push({ payer: '甲', cents: 100 });
  p(m.settleMulti(['甲', '乙'], manyItems).items.length === 30, '超过 30 笔未截断');
  p(m.settleMulti(['甲', '乙'], [{ payer: '不存在', cents: 100 }]).totalCents === 0, '孤儿 payer 未被忽略');
  p(m.settleMulti(['甲', '乙'], [{ payer: '甲', cents: -100 }]).totalCents === 0, '负数金额未被拦');

  // 脱敏复制：连续 6+ 位数字打码、零 undefined / 外链
  const txt = m.buildMultiCopyText(r);
  p(txt.indexOf('乙 转给 甲 5.00 元') >= 0 && txt.indexOf('3 人 / 3 笔') >= 0, '复制文案缺关键结算行');
  p(txt.indexOf('undefined') < 0 && !/https?:\/\//.test(txt), '复制文案含 undefined 或外链');
  const dirty = m.buildMultiCopyText(m.settleMulti(['甲'], []) || m.settleMulti(['甲', '乙'], [
    { payer: '甲', cents: 1000, reason: '手机号13812345678 学号20261234' }
  ]));
  p(dirty.indexOf('13812345678') < 0 && dirty.indexOf('20261234') < 0 && !/\d{6,}/.test(dirty),
  '连续 6+ 位数字未打码（学号/手机号泄漏）');
  p(m.maskLongDigits('ab1234567cd') === 'ab12**67cd', '长数字打码口径错误');
  p(m.maskLongDigits('3.34') === '3.34', '金额小数被误打码');

  // ⑤ 页面态回放：删成员先清明细 + 重算
  const { def, page } = loadPage(S, m);
  page.setData({
    mode: 'multi',
    multiMembers: [{ id: 'm0', name: '甲' }, { id: 'm1', name: '乙' }, { id: 'm2', name: '丙' }],
    multiNamesInput: '甲、乙、丙',
    multiPayerId: 'm0',
    multiItems: [
      { id: 'i1', payerId: 'm0', payer: '甲', cents: 3000, amountText: '30.00', reason: '' },
      { id: 'i2', payerId: 'm1', payer: '乙', cents: 1500, amountText: '15.00', reason: '' }
    ]
  });
  def._recomputeMulti.call(page);
  p(page.data.multiTransferCount === 1 && page.data.multiTransferSumText === '15.00', '页面多笔结算回放错误');
  def.onMultiMemberDel.call(page, { currentTarget: { dataset: { id: 'm1' } } });
  p(page.data.multiMembers.length === 2 && page.data.multiItems.length === 1 &&
    page.data.multiItems[0].payerId === 'm0', '删成员未同步清除其绑定明细（孤儿 payerId）');
  // 删人后仅剩甲(3000)/丙(0)，总 3000 人均 1500 ⇒ 应收方净额 1500，1 笔转账守恒
  p(page.data.multiTransferSumCents === 1500 && page.data.multiTotalCents === 3000 && page.data.multiTransferCount === 1,
  '删人重算后转账不守恒');
  // rework 页面态回放：空格分隔、重名去重、选中垫付人不被重置、清空归零
  def.onMultiNamesInput.call(page, { detail: { value: '甲 乙 丙' } });
  p(page.data.multiMembers.length === 3, '页面空格分隔成员归一失败');
  def.onMultiPayerTap.call(page, { currentTarget: { dataset: { id: 'm1_乙' } } });
  p(page.data.multiPayerId === 'm1_乙', '选择垫付人失败');
  def.onMultiNamesInput.call(page, { detail: { value: '甲 乙 丙 丁' } });
  p(page.data.multiPayerId === 'm1_乙' && page.data.multiMembers.length === 4,
  '编辑成员把选中垫付人重置回首位（字符串 id 被 Number 强转）');
  def.onMultiNamesInput.call(page, { detail: { value: '甲、甲、乙、丙、丁' } });
  p(page.data.multiMembers.length === 4 && page.data.multiPayerId === 'm1_乙',
  '页面重名未去重或垫付人错乱');
  def.onClear.call(page);
  p(page.data.multiTotalText === '0.00' && page.data.multiPerText === '0.00' &&
    page.data.multiTransferSumText === '0.00' && page.data.multiPayerId === '',
  '清空后残留多笔脏文案或垫付人');
  // 删至 1 人回放：零孤儿明细、总花费 0.00 且 itemsLen=0、保留剩余姓名便于补人
  page.setData({
    mode: 'multi', multiNamesInput: '甲、乙',
    multiMembers: [{ id: 'm0_甲', name: '甲' }, { id: 'm1_乙', name: '乙' }],
    multiPayerId: 'm0_甲',
    multiItems: [{ id: 'i1', payerId: 'm0_甲', payer: '甲', cents: 3000, amountText: '30.00', reason: '' }]
  });
  def._recomputeMulti.call(page);
  def.onMultiMemberDel.call(page, { currentTarget: { dataset: { id: 'm1_乙' } } });
  p(page.data.multiMembers.length === 0 && page.data.multiItems.length === 0 &&
    page.data.multiPayerId === '' && page.data.multiNamesInput === '甲' &&
    page.data.multiTotalText === '0.00' && page.data.multiCopyText === '',
  '删至 1 人未 fail-closed（残留孤儿明细/总花费撕裂）');
  // 1 人态禁止继续记入消费（与 onMultiNamesInput 行为同源）
  page.setData({ multiMembers: [{ id: 'm0_甲', name: '甲' }], multiPayerId: 'm0_甲',
    multiAmountInput: '10.00', multiItems: [], multiErr: '' });
  def.onMultiItemAdd.call(page);
  p(page.data.multiItems.length === 0 && page.data.multiErr === '请先填写至少 2 位成员简称',
  '不足 2 人时 onMultiItemAdd 仍可记账（与 onMultiNamesInput 行为漂移）');

  // ⑥ 1.0.9.88 按笔勾选参与人（部分分摊）静态契约 + 纯函数/页面态回放
  p(S.fn.indexOf('function validParticipants(') >= 0 && S.fn.indexOf('validParticipants(it.participants, paid)') >= 0,
  'settleMulti 未接入每笔参与人名单归一（缺省/归零回落全员）');
  p(js.indexOf('onMultiPartTap(') >= 0 && js.indexOf('onMultiPartAll(') >= 0 && js.indexOf('_pruneItems(') >= 0
    && js.indexOf('participantIds: partIds.slice()') >= 0, 'AA 页缺分摊人胶囊/一键全选/参与人剔除单一真源');
  p(wxml.indexOf('catchtap="onMultiPartTap"') >= 0 && wxml.indexOf('catchtap="onMultiPartAll"') >= 0
    && wxml.indexOf('{{item.partText}}') >= 0, 'WXML 缺分摊人胶囊或局部参与标注');
  p(S.wxss.indexOf('.aa-part-bar') >= 0 && S.wxss.indexOf('.aa-part-tag') >= 0, 'WXSS 缺按笔分摊样式令牌');
  const pItems = [
    { payer: '甲', cents: 3000, reason: '晚餐', participants: ['甲', '乙', '丙'] },
    { payer: '乙', cents: 1000, reason: '奶茶', participants: ['甲', '乙'] }
  ];
  const rp = m.settleMulti(names, pItems);
  const pNet = rp.shares.reduce((a, b) => a + b.netCents, 0);
  const pPaid = rp.shares.reduce((a, b) => a + b.paidCents, 0);
  const pFair = rp.shares.reduce((a, b) => a + b.fairCents, 0);
  const pPos = rp.shares.reduce((a, b) => a + Math.max(0, b.netCents), 0);
  p(rp.totalCents === 4000 && pPaid === 4000 && pFair === 4000 && pNet === 0
    && rp.transferSumCents === pPos && rp.transferCount <= 2, '部分分摊守恒破坏');
  p(rp.shares.map((s) => s.fairCents).join(',') === '1500,1500,1000'
    && rp.shares.map((s) => s.netCents).join(',') === '1500,-500,-1000',
  '部分分摊应担/净额计算错误（应担 1500/1500/1000，净额 +1500/-500/-1000）');
  const rPartOdd = m.settleMulti(names, [{ payer: '甲', cents: 1001, participants: ['乙', '丙'] }]);
  p(rPartOdd.shares.map((s) => s.fairCents).join(',') === '0,501,500',
  '按笔均摊余数未分给该笔参与顺序前 R 人');
  const rBadPart = m.settleMulti(names, [
    { payer: '甲', cents: 900, participants: [] },
    { payer: '乙', cents: 300, participants: ['不存在', '甲', '甲'] }
  ]);
  p(rBadPart.shares.map((s) => s.fairCents).join(',') === '600,300,300',
  '参与人归零/全非法未回落全员（除零或孤儿风险）');
  const ptxt = m.buildMultiCopyText(rp);
  p(ptxt.indexOf('按笔分摊') >= 0 && ptxt.indexOf('仅 甲、乙 分摊') >= 0, '复制文案未标出局部参与人');
  const fulltxt = m.buildMultiCopyText(m.settleMulti(names, pItems.map((it) => Object.assign({}, it, { participants: names }))));
  p(fulltxt.indexOf('人均：') >= 0 && fulltxt.indexOf('仅 ') < 0, '全员消费复制文案应保持简洁人均口径');
  // 页面态：分摊人胶囊多选 / 至少 1 人 / 全选 / 明细参与标注 / 删成员同步剔除与归零清理
  page.setData({
    mode: 'multi', multiMembers: [{ id: 'm0', name: '甲' }, { id: 'm1', name: '乙' }, { id: 'm2', name: '丙' }],
    multiNamesInput: '甲、乙、丙', multiPayerId: 'm0', multiPartIds: ['m0', 'm1', 'm2'], multiItems: []
  });
  def.onMultiPartTap.call(page, { currentTarget: { dataset: { id: 'm2' } } });
  p(page.data.multiPartIds.join(',') === 'm0,m1'
    && page.data.multiPartChips.every((c) => c.on === (c.id !== 'm2')), '分摊人胶囊取消参与失败');
  page.setData({ multiAmountInput: '10.00', multiReasonInput: '奶茶' });
  def.onMultiItemAdd.call(page);
  p(page.data.multiItems.length === 1 && page.data.multiItems[0].participantIds.join(',') === 'm0,m1'
    && page.data.multiItems[0].partText === '仅 甲、乙 分摊', '记一笔未记录参与人或明细未标部分分摊');
  p(page.data.multiPartial === true && page.data.multiCopyText.indexOf('仅 甲、乙 分摊') >= 0
    && page.data.multiShares.find((s) => s.name === '丙').fairText === '0.00', '页面部分分摊结算或复制文案错误');
  def.onMultiPartTap.call(page, { currentTarget: { dataset: { id: 'm1' } } });
  def.onMultiPartTap.call(page, { currentTarget: { dataset: { id: 'm0' } } });
  p(page.data.multiPartIds.join(',') === 'm0' && page.data.multiErr === '每笔至少保留 1 位分摊人',
  '分摊人取消至 0 未拦截（防除零）');
  def.onMultiPartAll.call(page);
  p(page.data.multiPartIds.length === 3 && page.data.multiPartChips.every((c) => c.on), '一键全选失败');
  page.setData({ multiItems: [], multiPayerId: 'm1', multiPartIds: ['m0', 'm1'], multiAmountInput: '6.00', multiReasonInput: 'A' });
  def.onMultiItemAdd.call(page);
  page.setData({ multiPayerId: 'm2', multiPartIds: ['m0'], multiAmountInput: '4.00', multiReasonInput: 'B' });
  def.onMultiItemAdd.call(page);
  p(page.data.multiItems.length === 2, '构造部分分摊明细失败');
  def.onMultiMemberDel.call(page, { currentTarget: { dataset: { id: 'm0' } } });
  p(page.data.multiItems.length === 1 && page.data.multiItems[0].participantIds.join(',') === 'm1'
    && page.data.multiItems[0].partText === '仅 乙 分摊' && page.data.multiCopyText.indexOf('NaN') < 0,
  '删成员未同步剔除参与人、归零笔未清理或出现 NaN');

  // ⑦ 1.0.9.88-rework-1 逐字加人全员默认选中回放（「甲、乙」→「甲、乙、丙」→「甲、乙、丙、丁」记 40 元）
  page.setData({
    mode: 'multi', multiNamesInput: '', multiMembers: [], multiItems: [],
    multiPayerId: '', multiPartIds: [], multiAmountInput: '40.00', multiReasonInput: ''
  });
  def.onMultiNamesInput.call(page, { detail: { value: '甲、乙' } });
  p(page.data.multiPartIds.join(',') === 'm0_甲,m1_乙', '逐字输入「甲、乙」未全员默认参与');
  def.onMultiNamesInput.call(page, { detail: { value: '甲、乙、丙' } });
  p(page.data.multiPartIds.join(',') === 'm0_甲,m1_乙,m2_丙', '逐字加「丙」未自动并入分摊人（漏分摊）');
  def.onMultiNamesInput.call(page, { detail: { value: '甲、乙、丙、丁' } });
  p(page.data.multiPartIds.join(',') === 'm0_甲,m1_乙,m2_丙,m3_丁', '逐字加「丁」未自动并入分摊人（漏分摊）');
  def.onMultiItemAdd.call(page);
  const four = page.data.multiShares.find((s) => s.name === '丁');
  p(!!four && four.fairText === '10.00' && four.netText === '10.00' && four.netSign === '应付',
  '40 元四人分摊后丁应担 10.00 元（实 ' + (four && four.fairText) + '/' + (four && four.netSign) + '）');
  // 旧成员手动取消态保留 + 再新增成员仍默认参与
  def.onMultiPartTap.call(page, { currentTarget: { dataset: { id: 'm3_丁' } } });
  def.onMultiNamesInput.call(page, { detail: { value: '甲、乙、丙、丁、戊' } });
  p(page.data.multiPartIds.join(',') === 'm0_甲,m1_乙,m2_丙,m4_戊',
  '逐字加「戊」未保留旧成员手动取消态或新成员未默认参与');
  // onMultiMemberDel 剔除后 partIds 归零回落全员（与 onMultiNamesInput 同源）
  page.setData({
    mode: 'multi', multiNamesInput: '甲、乙、丙',
    multiMembers: [{ id: 'm0_甲', name: '甲' }, { id: 'm1_乙', name: '乙' }, { id: 'm2_丙', name: '丙' }],
    multiPayerId: 'm0_甲', multiPartIds: ['m1_乙'], multiItems: []
  });
  def.onMultiMemberDel.call(page, { currentTarget: { dataset: { id: 'm1_乙' } } });
  p(page.data.multiPartIds.join(',') === 'm0_甲,m2_丙', '删成员致 partIds 归零未回落全员');

  // ⑧ 2027-01-01 方案3：未结清转账复制真源 + 稳定键 + 明细回填编辑与逐笔结清勾选
  p(S.fn.indexOf('function transferKey(') >= 0 && S.fn.indexOf('function buildUnsettledCopyText(') >= 0,
    'aa-split 缺未结清复制真源');
  p(js.indexOf('aa.buildUnsettledCopyText(') >= 0 && js.indexOf('aa.transferKey(') >= 0,
    'AA 页未接入未结清复制与稳定键真源');
  p(wxml.indexOf('catchtap="onMultiItemEdit"') >= 0 && wxml.indexOf('catchtap="onMultiItemEditCancel"') >= 0 &&
    wxml.indexOf('catchtap="onMultiSettleTap"') >= 0 && wxml.indexOf('catchtap="onCopyUnsettled"') >= 0,
    'WXML 方案3 编辑/结清/复制入口未接 catchtap');
  p(wxml.indexOf('{{multiEditId') >= 0 && wxml.indexOf('{{item.settled') >= 0, 'WXML 缺编辑态与结清态渲染');
  p(S.wxss.indexOf('.aa-settle') >= 0 && S.wxss.indexOf('.aa-edit') >= 0, 'WXSS 缺方案3样式令牌');
  p(js.indexOf("multiEditId: ''") >= 0 && js.indexOf('multiSettled: []') >= 0, 'data 缺编辑态与结清态');
  p(clearBody.indexOf("multiEditId: ''") >= 0 && clearBody.indexOf('multiSettled: []') >= 0,
    '清空未复位编辑态与结清态');
  const kTest = m.transferKey({ from: '乙', to: '甲', cents: 500 });
  p(kTest === '乙>甲#500', '稳定键口径错误（应 from>to#cents）');
  const rr = m.settleMulti(['甲', '乙', '丙'], [
    { payer: '甲', cents: 3000 }, { payer: '乙', cents: 1500 }, { payer: '丙', cents: 1500 }
  ]);
  const keys = rr.transfers.map((t) => m.transferKey(t));
  const unAll = m.buildUnsettledCopyText(rr, []);
  p(unAll.indexOf('未结清 2 笔 / 合计 10.00 元') >= 0 &&
    unAll.indexOf('共 2 笔 / 合计 10.00 元') >= 0 &&
    unAll.indexOf('乙 转给 甲 5.00 元') >= 0 && unAll.indexOf('丙 转给 甲 5.00 元') >= 0,
    '未结清全量文案错误（笔数/金额守恒）');
  const unOne = m.buildUnsettledCopyText(rr, [keys[0]]);
  p(unOne.indexOf('未结清 1 笔 / 合计 5.00 元') >= 0 &&
    unOne.indexOf('乙 转给 甲 5.00 元') < 0 && unOne.indexOf('丙 转给 甲 5.00 元') >= 0,
    '未结清部分勾选过滤错误');
  p(m.buildUnsettledCopyText(rr, keys) === '', '全清未返回空串');
  p(m.buildUnsettledCopyText(rr, ['乙>甲#999']) === unAll, '脏键/金额变动键误当已清');
  p(m.buildUnsettledCopyText(null, []) === '' && m.buildUnsettledCopyText({ transfers: [] }, []) === '',
    '无转账未返回空串');
  const dirtyUn = m.buildUnsettledCopyText(m.settleMulti(['甲13812345678', '乙'], [{ payer: '乙', cents: 1000 }]), []);
  p(dirtyUn.indexOf('13812345678') < 0 && !/\d{6,}/.test(dirtyUn), '未结清文案长数字未打码');
  // 页面态：明细回填编辑 + 原地更新重算 + 删人/清空复位 + 逐笔结清勾选与改账失效
  page.setData({
    mode: 'multi', multiNamesInput: '甲、乙、丙',
    multiMembers: [{ id: 'm0', name: '甲' }, { id: 'm1', name: '乙' }, { id: 'm2', name: '丙' }],
    multiPayerId: 'm0', multiPartIds: ['m0', 'm1', 'm2'], multiItems: [], multiEditId: '', multiSettled: []
  });
  page.setData({ multiAmountInput: '30.00', multiReasonInput: '午餐' });
  def.onMultiItemAdd.call(page);
  page.setData({ multiPayerId: 'm1', multiAmountInput: '15.00', multiReasonInput: '打车' });
  def.onMultiItemAdd.call(page);
  page.setData({ multiPayerId: 'm2', multiAmountInput: '15.00', multiReasonInput: '饮料' });
  def.onMultiItemAdd.call(page);
  p(page.data.multiItems.length === 3 && page.data.multiTransferCount === 2, '构造 3 笔消费失败');
  const editTarget = page.data.multiItems[1];
  def.onMultiItemEdit.call(page, { currentTarget: { dataset: { id: editTarget.id } } });
  p(page.data.multiEditId === editTarget.id && page.data.multiAmountInput === '15.00' &&
    page.data.multiReasonInput === '打车' && page.data.multiPayerId === 'm1', '明细「改」回填失败');
  page.setData({ multiAmountInput: '16.00', multiReasonInput: '打车加价' });
  def.onMultiItemAdd.call(page);
  p(page.data.multiEditId === '' && page.data.multiItems.length === 3 &&
    page.data.multiTotalCents === 6100 && page.data.multiItems[1].cents === 1600 &&
    page.data.multiItems[1].reason === '打车加价', '编辑保存未原地更新并重算守恒');
  def.onMultiItemEditCancel.call(page);
  p(page.data.multiEditId === '' && page.data.multiAmountInput === '', '取消编辑未复位编辑态');
  page.setData({
    multiItems: [
      { id: 'i1', payerId: 'm0', payer: '甲', cents: 3000, amountText: '30.00', reason: '', participantIds: ['m0', 'm1', 'm2'] },
      { id: 'i2', payerId: 'm1', payer: '乙', cents: 1500, amountText: '15.00', reason: '', participantIds: ['m0', 'm1', 'm2'] },
      { id: 'i3', payerId: 'm2', payer: '丙', cents: 1500, amountText: '15.00', reason: '', participantIds: ['m0', 'm1', 'm2'] }
    ]
  });
  def._recomputeMulti.call(page);
  const tk = page.data.multiTransfers[0].key;
  p(tk.indexOf('>') > 0 && tk.indexOf('#') > 0, '页面转账稳定键未绑定 from>to#cents');
  def.onMultiSettleTap.call(page, { currentTarget: { dataset: { key: tk } } });
  p(page.data.multiSettled.length === 1 && page.data.multiTransfers[0].settled === true &&
    page.data.multiSettledCopyText.indexOf('未结清 1 笔 / 合计 5.00 元') >= 0, '逐笔结清勾选与未结清复制错误');
  def.onMultiSettleTap.call(page, { currentTarget: { dataset: { key: '不存在>键#1' } } });
  p(page.data.multiSettled.length === 1, '非法稳定键未拦截');
  def.onMultiSettleTap.call(page, { currentTarget: { dataset: { key: tk } } });
  p(page.data.multiSettled.length === 0 && page.data.multiSettledCopyText.indexOf('未结清 2 笔') >= 0,
    '取消结清勾选失败');
  def.onMultiSettleTap.call(page, { currentTarget: { dataset: { key: tk } } });
  p(page.data.multiSettled.length === 1, '重新勾选失败');
  def.onMultiItemEdit.call(page, { currentTarget: { dataset: { id: 'i2' } } });
  page.setData({ multiAmountInput: '20.00' });
  def.onMultiItemAdd.call(page);
  p(page.data.multiSettled.length === 0 && page.data.multiTransfers.every((t) => t.settled === false),
    '改账后旧结清勾选未自动失效');
  def.onMultiItemEdit.call(page, { currentTarget: { dataset: { id: 'i1' } } });
  def.onMultiItemDel.call(page, { currentTarget: { dataset: { id: 'i1' } } });
  p(page.data.multiEditId === '', '删该笔未复位编辑态');
  def.onMultiItemEdit.call(page, { currentTarget: { dataset: { id: 'i3' } } });
  def.onClear.call(page);
  p(page.data.multiEditId === '' && page.data.multiSettled.length === 0 &&
    page.data.multiSettledCopyText === '', '清空未复位编辑态与结清态');
  let unClip = '', unToast = '';
  const pageUn = loadPage(S, m, {
    showToast: (o) => { unToast = o.title; },
    setClipboardData: (o) => { unClip = o.data; }
  });
  pageUn.page.data.multiSettledCopyText = unAll;
  pageUn.def.onCopyUnsettled.call(pageUn.page);
  p(unClip === unAll, '复制未结清未写剪贴板');
  unClip = ''; unToast = '';
  pageUn.page.data.multiSettledCopyText = '';
  pageUn.def.onCopyUnsettled.call(pageUn.page);
  p(unClip === '' && unToast !== '', '全清复制未结清有提示不写空剪贴板');

  // 2027-01-01 1.1.0.4-rework-1：编辑回填 / 取消编辑 / 保存编辑态后 multiPartIds 与 multiPartChips 严格同源（M1/M5）
  const pageE = loadPage(S, m);
  const defE = pageE.def, pe = pageE.page;
  const mem3 = [{ id: 'm0', name: '甲' }, { id: 'm1', name: '乙' }, { id: 'm2', name: '丙' }];
  pe.setData({
    mode: 'multi', multiMembers: mem3, multiPartIds: mem3.map((x) => x.id),
    multiPayerId: 'm0', multiAmountInput: '30.00', multiReasonInput: '晚餐'
  }, () => defE._recomputeMulti.call(pe));
  defE.onMultiItemAdd.call(pe); // i0 全员
  pe.setData({ multiPartIds: ['m0', 'm1'], multiAmountInput: '15.00', multiReasonInput: '打车' });
  defE.onMultiItemAdd.call(pe); // i1 仅甲乙
  p(pe.data.multiItems.length === 2 && pe.data.multiItems[1].participantIds.join(',') === 'm0,m1' &&
    pe.data.multiPartChips.map((c) => c.on).join(',') === 'true,true,false',
    '构造仅甲乙局部参与消费失败');
  // 编辑全员笔 i0：回填全员并同步刷新 chips（若漏 _recomputeMulti 则 chips 仍停留 true,true,false）
  defE.onMultiItemEdit.call(pe, { currentTarget: { dataset: { id: pe.data.multiItems[0].id } } });
  p(pe.data.multiEditId === pe.data.multiItems[0].id && pe.data.multiPartIds.join(',') === 'm0,m1,m2' &&
    pe.data.multiPartChips.map((c) => c.on).join(',') === 'true,true,true',
    'onMultiItemEdit 回填局部参与人未同步刷新 multiPartChips');
  // 模拟编辑态内用户改选局部分摊人（此时 chips 变为仅甲），再取消编辑必须复位全员
  pe.setData({ multiPartIds: ['m0'] }, () => defE._recomputeMulti.call(pe));
  p(pe.data.multiPartChips.map((c) => c.on).join(',') === 'true,false,false', '构造编辑态局部分摊人失败');
  // 取消编辑：复位全员并刷新胶囊，防下一笔静默按局部参与人记账（M5）
  defE.onMultiItemEditCancel.call(pe);
  p(pe.data.multiEditId === '' && pe.data.multiAmountInput === '' &&
    pe.data.multiPartIds.join(',') === 'm0,m1,m2' &&
    pe.data.multiPartChips.map((c) => c.on).join(',') === 'true,true,true',
    'onMultiItemEditCancel 未复位 multiPartIds 回全员并刷新 multiPartChips');
  pe.setData({ multiPayerId: 'm2', multiAmountInput: '9.00', multiReasonInput: '饮料' });
  defE.onMultiItemAdd.call(pe);
  p(pe.data.multiItems[2].participantIds.join(',') === 'm0,m1,m2' &&
    pe.data.multiPartIds.join(',') === 'm0,m1,m2' &&
    pe.data.multiPartChips.map((c) => c.on).join(',') === 'true,true,true',
    '取消编辑后记新消费残留旧局部参与人致错账');
  // 编辑局部笔 i1 并保存：multiPartIds / chips 与实际写入 participantIds 三者一致无残留
  defE.onMultiItemEdit.call(pe, { currentTarget: { dataset: { id: pe.data.multiItems[1].id } } });
  pe.setData({ multiAmountInput: '18.00' });
  defE.onMultiItemAdd.call(pe);
  p(pe.data.multiEditId === '' && pe.data.multiItems[1].participantIds.join(',') === 'm0,m1' &&
    pe.data.multiPartIds.join(',') === 'm0,m1' &&
    pe.data.multiPartChips.map((c) => c.on).join(',') === 'true,true,false',
    'onMultiItemAdd 保存编辑态后 multiPartIds/multiPartChips 与实际参与人不一致');
  // 编辑态分摊人归零回落全员时保存，multiPartIds 亦须同步全员（防残留空数组/旧局部致口径漂移）
  defE.onMultiItemEdit.call(pe, { currentTarget: { dataset: { id: pe.data.multiItems[1].id } } });
  pe.setData({ multiPartIds: [], multiAmountInput: '20.00' });
  defE.onMultiItemAdd.call(pe);
  p(pe.data.multiItems[1].participantIds.join(',') === 'm0,m1,m2' &&
    pe.data.multiPartIds.join(',') === 'm0,m1,m2' &&
    pe.data.multiPartChips.map((c) => c.on).join(',') === 'true,true,true',
    'onMultiItemAdd 保存回落全员时 multiPartIds 残留旧值');

  return out;
}

const fails = judge(RAW);
if (fails.length) {
  console.error('[check-aa-multi-settle] FAIL ' + fails.length + ':');
  fails.forEach((f) => console.error('  - ' + f));
  process.exit(1);
}

function mutate(name, patch) {
  const S = Object.assign({}, RAW);
  patch(S);
  let f;
  try { f = judge(S); } catch (e) { return; }
  if (!f.length) { console.error('[check-aa-multi-settle] 变异未翻红: ' + name); process.exit(1); }
}
mutate('真源缺 settleMulti', (S) => { S.fn = S.fn.replace('function settleMulti(', 'function _settleMulti('); });
mutate('净额改反向', (S) => { S.fn = S.fn.replace('netCents: (paid[name] || 0) - fairCents', 'netCents: fairCents - (paid[name] || 0)'); });
mutate('余数分给后 N 人', (S) => { S.fn = S.fn.replace('const fairCents = perCents + (i < remainder ? 1 : 0);', 'const fairCents = perCents + (i >= n - remainder ? 1 : 0);'); });
mutate('转账额不取最小', (S) => { S.fn = S.fn.replace('const amt = Math.min(c.left, d.left);', 'const amt = c.left;'); });
mutate('复制不打码长数字', (S) => { S.fn = S.fn.replace('return maskLongDigits(lines.join(\'\\n\'));', 'return lines.join(\'\\n\');'); });
mutate('页面删人未清明细', (S) => { S.js = S.js.replace('it.payerId !== id', 'true'); });
mutate('页面改名册未清孤儿', (S) => { S.js = S.js.replace('!!validIds[it.payerId]', 'true'); });
mutate('页面未调 settleMulti', (S) => { S.js = S.js.replace('aa.settleMulti(', 'aa._settleMulti('); });
mutate('WXML 切换改 bindtap', (S) => { S.wxml = S.wxml.replace('catchtap="onMultiItemDel"', 'bindtap="onMultiItemDel"'); });
mutate('页面引入持久化', (S) => { S.js = S.js.replace('  onModeTap(e) {', '  onModeTap(e) { wx.setStorageSync("k", 1);'); });
mutate('normalizeNames 去掉去重', (S) => { S.fn = S.fn.replace('if (v && !seen[v])', 'if (v)'); });
mutate('改名册退回页面 split', (S) => { S.js = S.js.replace('aa.normalizeNames(raw)', "aa.normalizeNames(raw.split(/[\\n,，、;；]+/))"); });
mutate('垫付人退回 Number 强转', (S) => { S.js = S.js.replace("String(this.data.multiPayerId || '')", 'Number(this.data.multiPayerId) || 0'); });
mutate('清空漏清 multiTotalText', (S) => { S.js = S.js.replace(/multiTotalText: '0\.00'/g, "multiTotalText: '90.00'"); });
mutate('清空漏清 multiPerText', (S) => { S.js = S.js.replace(/multiPerText: '0\.00'/g, "multiPerText: '30.00'"); });
mutate('清空漏清 multiTransferSumText', (S) => { S.js = S.js.replace(/multiTransferSumText: '0\.00'/g, "multiTransferSumText: '60.00'"); });
mutate('贪心撮合不再降序排序', (S) => { S.fn = S.fn.replace('creditors.sort((a, b) => b.left - a.left);', ''); });
mutate('删至 1 人 fail-closed 被去掉', (S) => { S.js = S.js.replace('if (members.length < 2) {', 'if (false) {'); });
mutate('onMultiItemAdd 人数守卫被去掉', (S) => { S.js = S.js.replace("if ((this.data.multiMembers || []).length < 2) { this.setData({ multiErr: '请先填写至少 2 位成员简称' }); return; }", ''); });
// 1.0.9.88 部分分摊新增 6 组变异
mutate('settleMulti 忽略每笔参与人名单', (S) => { S.fn = S.fn.replace('validParticipants(it.participants, paid)', 'validParticipants(null, paid)'); });
mutate('复制文案去掉局部参与标注', (S) => { S.fn = S.fn.replace("? '（仅 ' + it.participants.join('、') + ' 分摊）' : ''", "? '' : ''"); });
mutate('分摊人至少 1 人守卫被去掉', (S) => { S.js = S.js.replace("if (!next.length) { this.setData({ multiErr: '每笔至少保留 1 位分摊人' }); return; }", ''); });
mutate('删成员未从其余明细剔除参与人', (S) => { S.js = S.js.replace('const parts = it.participantIds.filter((pid) => !!validIds[pid]);', 'const parts = it.participantIds;'); });
mutate('记一笔未写入 participantIds', (S) => { S.js = S.js.replace('participantIds: partIds.slice()', 'participantIds: []'); });
mutate('WXML 分摊人胶囊改 bindtap', (S) => { S.wxml = S.wxml.replace('catchtap="onMultiPartTap"', 'bindtap="onMultiPartTap"'); });
// 1.0.9.88-rework-1 逐字加人漏分摊 2 组变异
mutate('逐字加人未并入新成员（退回旧 prevPart 口径）', (S) => {
  S.js = S.js.replace('const partIds = members.map((m) => m.id)\n      .filter((id) => !prevIds[id] || keptPart.indexOf(id) >= 0);',
    'const partIds = keptPart.length ? keptPart : members.map((m) => m.id);');
});
mutate('删成员归零回落单人而非全员', (S) => {
  S.js = S.js.replace('if (!partIds.length && members.length) partIds = members.map((m) => m.id);',
    'if (!partIds.length && members.length) partIds = [members[0].id];');
});

// 2027-01-01 方案3 反向变异自证
mutate('未结清文案不过滤已清转账', (S) => {
  S.fn = S.fn.replace('const left = res.transfers.filter((t) => !settled[transferKey(t)]);', 'const left = res.transfers.slice();');
});
mutate('未结清文案不打码长数字', (S) => {
  S.fn = S.fn.replace('  return maskLongDigits(lines.join(\'\\n\'));\n}\n\nmodule.exports',
    '  return lines.join(\'\\n\');\n}\n\nmodule.exports');
});
mutate('稳定键漏绑金额 cents', (S) => {
  S.fn = S.fn.replace("+ '#' + Math.max(0, Math.floor(Number(t && t.cents) || 0));", "+ '';");
});
mutate('明细「改」不回填金额', (S) => {
  S.js = S.js.replace('multiAmountInput: aa.formatCents(item.cents),', 'multiAmountInput: \'\',');
});
mutate('编辑保存退回新增而非原地更新', (S) => {
  S.js = S.js.replace('    if (editId) {\n      const idx = items.findIndex((it) => it.id === editId);\n      if (idx < 0) { this.setData({ multiEditId: \'\', multiErr: \'\' }); return; }\n      items[idx] = item;\n    } else items.push(item);',
    '    items.push(item);');
});
mutate('改账不失效旧结清勾选', (S) => {
  S.js = S.js.replace('const settled = (this.data.multiSettled || []).filter((k) => !!validKeys[k]);',
    'const settled = (this.data.multiSettled || []).slice();');
});
mutate('清空漏清 multiEditId', (S) => {
  S.js = S.js.replace('multiEditId: \'\', multiSettled: [], multiSettledCopyText: \'\'', 'multiEditId: \'i1\', multiSettled: [], multiSettledCopyText: \'\'');
});
mutate('WXML 结清勾选改冒泡', (S) => {
  S.wxml = S.wxml.replace('catchtap="onMultiSettleTap"', 'bindtap="onMultiSettleTap"');
});

// 2027-01-01 1.1.0.4-rework-1 反向变异自证（M1/M5/M2）
function aaReplaceInMethod(src, from, to, needle, repl) {
  const a = src.indexOf(from), b = src.indexOf(to, a);
  if (a < 0 || b < 0) return src;
  return src.slice(0, a) + src.slice(a, b).replace(needle, repl) + src.slice(b);
}
mutate('onMultiItemEdit 回填未同步刷新 multiPartChips', (S) => {
  S.js = aaReplaceInMethod(S.js, 'onMultiItemEdit(e) {', 'onMultiItemEditCancel() {',
    '    }, () => this._recomputeMulti());', '    });');
});
mutate('onMultiItemEditCancel 未复位 multiPartIds 回全员', (S) => {
  S.js = aaReplaceInMethod(S.js, 'onMultiItemEditCancel() {', 'onMultiItemDel(e) {',
    'multiPartIds: (this.data.multiMembers || []).map((m) => m.id),', '');
});
mutate('onMultiItemEditCancel 未刷新 multiPartChips', (S) => {
  S.js = aaReplaceInMethod(S.js, 'onMultiItemEditCancel() {', 'onMultiItemDel(e) {',
    '}, () => this._recomputeMulti());', '});');
});
mutate('onMultiItemAdd 保存编辑态残留 multiPartIds', (S) => {
  S.js = aaReplaceInMethod(S.js, 'onMultiItemAdd() {', 'onMultiItemEdit(e) {',
    '      multiPartIds: partIds,', '');
});
mutate('方案3 样式重复粘贴未去重', (S) => {
  S.wxss = S.wxss + '\n.aa-edit { margin-left: 12rpx; font-size: 24rpx; color: var(--brand); }\n';
});

console.log('[check-aa-multi-settle] PASS — 静态断言 + 行为回放 + 41 组变异自证全绿');
