#!/usr/bin/env node
/**
 * 门禁：班费按人视图点击展开明细 + 单人报销单复制（2026-12-23 方案1）
 * ============================================================
 * 静态锁住：byHandlerSummary 同源派生 details（与汇总行整数分小计严格相等）、
 *   handlerCopyText 脱敏纯函数导出；wxml 汇总行 catchtap 展开、复制 catchtap 阻断冒泡、
 *   缩略图复用 onFeePreviewImage；切班/切类型/搜索/凭证/切月复位展开态。
 * 行为回放：真跑纯函数（同源合计/脱敏报销单/空态/不污染入参）、展开与复制方法体回放。
 * 变异自证：改坏任一关键锚点必须翻红（M2）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const P = {
  money: 'miniprogram/pkg-affairs/utils/fee-money.js',
  js: 'miniprogram/pkg-affairs/fee/index.js',
  wxml: 'miniprogram/pkg-affairs/fee/index.wxml',
  wxss: 'miniprogram/pkg-affairs/fee/index.wxss'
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
  const js = stripJs(S.js);

  // 静态锁：真源单一真源与导出
  need(S.money.indexOf('function handlerCopyText(row, fundLabel)') >= 0, '缺 handlerCopyText 单一真源');
  need(/module\.exports[\s\S]{0,300}handlerCopyText/.test(S.money), 'handlerCopyText 未导出');
  need(S.money.indexOf('details: r.details.map(') >= 0, 'byHandlerSummary 未同源派生 details');
  need(S.money.indexOf('row.details.push(r)') >= 0, 'byHandlerSummary 未收集归属明细');
  need(S.money.indexOf('replace(/\\d{6,}/g') >= 0, '缺连续 6+ 位数字脱敏（学号/手机号）');

  // 静态锁：页面展开态与复位
  need(js.indexOf('feeHandlerOpen: {}') >= 0, '缺按人展开态初值');
  need(['onFeeClassPick', 'onTypeSwitch', 'onFeeSearchInput', 'onFeeSearchClear', 'onFeeVoucher', 'onFeeViewSwitch', 'onFeeCategoryTap']
    .every(fn => new RegExp(fn + '[\\s\\S]{0,400}feeHandlerOpen: \\{\\}').test(js)), '切班/切类型/搜索/凭证/切月/点类复位不全');
  need(js.indexOf('onFeeHandlerTap(e)') >= 0 && js.indexOf('onFeeHandlerCopy(e)') >= 0, '缺展开/复制处理器');
  need(js.indexOf('handler.rows.forEach((row) => { row.open = !!hOpen[row.name]; });') >= 0,
    '展开态未由 _refreshGroups 单一真源按 feeHandlerOpen 派生');
  need(js.indexOf('openMap[name] = !row.open;') >= 0,
    'onFeeHandlerTap 未基于 !row.open 翻转写回（与派生同源）');
  need(js.indexOf('feeMoney.handlerCopyText(row, fundLabel)') >= 0, '复制入口未复用脱敏真源');
  need(js.indexOf('util.toast(\'此人明细已复制\')') >= 0, '复制成功缺可见反馈（M3）');
  need(js.indexOf('console.error(\'[fee] 复制单人明细失败\'') >= 0, '复制失败缺留痕（M3 禁空 catch）');

  // 静态锁：wxml 交互与样式
  need(S.wxml.indexOf('catchtap="onFeeHandlerTap"') >= 0, '汇总行未绑定展开入口');
  need(S.wxml.indexOf('catchtap="onFeeHandlerCopy"') >= 0, '复制入口未绑定');
  need(S.wxml.indexOf('data-name="{{item.name}}"') >= 0, '展开/复制未传经手人姓名');
  need(S.wxml.indexOf('wx:for="{{item.details}}"') >= 0, '未渲染归属明细数组');
  need(/data-id="\{\{d\.id\}\}"[\s\S]{0,300}bindtap="onFeePreviewImage"/.test(S.wxml),
    '明细缩略图未复用既有图片预览');
  need(S.wxml.indexOf('fee-handler-dfoot') >= 0, '明细区未显示合计');
  need(/\.fee-handler-detail\s*\{/.test(S.wxss) && /var\(--bg-fill\)/.test(S.wxss), '缺明细样式或主题令牌');

  // 行为回放：真跑纯函数
  const m = evalModule(S.money);
  if (typeof m.byHandlerSummary !== 'function' || typeof m.handlerCopyText !== 'function') {
    out.push('真源未导出可调用的 byHandlerSummary / handlerCopyText');
    return out;
  }
  const records = [
    { id: 1, operatorName: '张三', amount: 60.10, note: '买纸 13800138000', createdAt: '2026-12-20 10:00', images: ['cloud://a'] },
    { id: 2, operatorName: '李四', amount: 40, note: '卫生工具', createdAt: '2026-12-19 11:00', images: [] },
    { id: 3, operatorName: '张三', amount: 10, note: '学号 2026123456', createdAt: '2026-12-18 09:30', images: [] }
  ];
  const snap = JSON.stringify(records);
  const sum = m.byHandlerSummary(records);
  need(JSON.stringify(records) === snap, 'byHandlerSummary 污染了输入真源');
  const zs = sum.rows.find(r => r.name === '张三');
  const zsDetails = (zs && zs.details) || [];
  need(!!zs && zs.count === 2 && zs.cents === 7010, '张三汇总行错误');
  need(zsDetails.length === 2 && zsDetails.reduce((v, d) => v + d.cents, 0) === zs.cents,
    '张三明细之和 ≠ 汇总行整数分小计');
  need(zsDetails[0] && zsDetails[0].date === '2026-12-20' && zsDetails[0].amountText === '60.1'
    && zsDetails[0].images.length === 1 && zsDetails[0].images[0] === 'cloud://a', '明细字段派生错误');
  need(sum.rows.every(r => Array.isArray(r.details) && r.details.reduce((v, d) => v + d.cents, 0) === r.cents),
    '存在汇总行与明细合计不一致');
  need(zsDetails[0] !== records[0], '明细应返回只读副本而非原记录引用');

  const text = m.handlerCopyText(zs, '班费');
  need(text.indexOf('【班费 · 张三 报销单】') === 0, '报销单标题错误');
  need(text.indexOf('2026-12-20  -¥60.1  买纸 ******') >= 0, '手机号未脱敏或明细行格式错误');
  need(text.indexOf('学号 ******') >= 0, '学号未脱敏');
  need(text.indexOf('13800138000') < 0 && text.indexOf('2026123456') < 0, '报销单残留长数字 PII');
  need(text.indexOf('合计：2 笔 · ¥70.1') >= 0, '报销单合计错误');
  need(m.handlerCopyText(zs, '团费').indexOf('【团费 · 张三 报销单】') === 0, '团费标签未生效');
  need(m.handlerCopyText({ name: '甲', details: [] }, '班费') === '', '空明细应返回空串（M3）');
  need(m.handlerCopyText(null, '班费') === '', '空入参应安全返回空串（M3）');

  // 行为回放：展开/收起方法体（真跑）
  const tapBody = methodBody(js, 'onFeeHandlerTap');
  need(!!tapBody, '缺 onFeeHandlerTap 方法体（无法回放）');
  if (tapBody) {
    const row = { name: '张三', count: 2, cents: 7010, open: false, details: [] };
    const c = {
      data: { feeHandlerOpen: {}, feeHandler: { rows: [row] } },
      setData: (patch) => { Object.keys(patch).forEach(k => { c.data[k] = patch[k]; }); }
    };
    const ev = { currentTarget: { dataset: { name: '张三' } } };
    new Function('e', tapBody).call(c, ev);
    need(c.data.feeHandlerOpen['张三'] === true && c.data.feeHandler.rows[0].open === true, '点击未展开');
    new Function('e', tapBody).call(c, ev);
    need(c.data.feeHandlerOpen['张三'] === false && c.data.feeHandler.rows[0].open === false, '再点未收起');
    new Function('e', tapBody).call(c, { currentTarget: { dataset: { name: '不存在' } } });
    need(c.data.feeHandler.rows.length === 1, '非法姓名不应改动视图');
  }
  // 行为回放：筛选态展开 + 刷新 + 再次点击（真跑 _refreshGroups 派生行 + onFeeHandlerTap 方法体）
  const deriveLine = (js.match(/handler\.rows\.forEach\(\(row\) => \{ row\.open = [^;]+; \}\);/) || [])[0];
  need(!!deriveLine, '缺 _refreshGroups 展开态派生行（无法回放）');
  if (tapBody && deriveLine) {
    const c2 = {
      data: {
        feeHandlerOpen: {},
        feeHandler: { rows: [{ name: '张三', count: 2, cents: 7010, open: false, details: [] }] }
      },
      setData: (patch) => { Object.keys(patch).forEach(k => { c2.data[k] = patch[k]; }); }
    };
    /* 真跑从源码抽取的派生行，模拟筛选态（filtered=true）下每次 _refreshGroups 重算 */
    const refresh = () => new Function('handler', 'hOpen', 'filtered', deriveLine)(
      c2.data.feeHandler, c2.data.feeHandlerOpen, true
    );
    const ev2 = { currentTarget: { dataset: { name: '张三' } } };
    refresh();
    need(c2.data.feeHandler.rows[0].open === false, '筛选态初始应折叠');
    new Function('e', tapBody).call(c2, ev2);
    need(c2.data.feeHandlerOpen['张三'] === true && c2.data.feeHandler.rows[0].open === true,
      '筛选态首次点击未展开');
    refresh();
    need(c2.data.feeHandler.rows[0].open === true, '筛选态展开后刷新被强制收起（状态分裂）');
    new Function('e', tapBody).call(c2, ev2);
    need(c2.data.feeHandlerOpen['张三'] === false && c2.data.feeHandler.rows[0].open === false,
      '筛选态刷新后再点一次静默失效（未基于 !row.open 翻转）');
    new Function('e', tapBody).call(c2, ev2);
    need(c2.data.feeHandlerOpen['张三'] === true && c2.data.feeHandler.rows[0].open === true,
      '筛选态再次点击未重新展开');
  }
  // 行为回放：复制方法体（catchtap 阻断冒泡、剪贴板成功/失败反馈）
  const copyBody = methodBody(js, 'onFeeHandlerCopy');
  need(!!copyBody, '缺 onFeeHandlerCopy 方法体（无法回放）');
  if (copyBody) {
    let copied = '';
    const toasts = [];
    const wx = {
      setClipboardData: (o) => { copied = o.data; o.success && o.success(); }
    };
    const utilMock = { toast: (t) => toasts.push(t) };
    const c = {
      data: {
        feeType: 'class',
        feeHandler: { rows: [{ name: '张三', amountText: '70.1', cents: 7010, details: zs.details }] }
      },
      setData: () => {}
    };
    new Function('e', 'wx', 'util', 'feeMoney', copyBody).call(
      c, { currentTarget: { dataset: { name: '张三' } } }, wx, utilMock, m
    );
    need(copied.indexOf('【班费 · 张三 报销单】') === 0 && copied.indexOf('合计：2 笔 · ¥70.1') >= 0,
      '复制方法体未产出脱敏报销单');
    need(toasts.indexOf('此人明细已复制') >= 0, '复制成功缺 toast');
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
  const n = fails(V).length;
  const ok = n > base.length;
  if (ok) caught += 1;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + '变异「' + name + '」' + (ok ? '被抓到' : '没被抓到（假绿）'));
}
variant('真源不再导出 handlerCopyText', V => { V.money = V.money.replace(', handlerCopyText', ''); });
variant('汇总行不再派生 details', V => { V.money = V.money.replace('details: r.details.map(', 'details: [] || ('); });
variant('不再收集归属明细', V => { V.money = V.money.replace('row.details.push(r);', 'void r;'); });
variant('长数字不再脱敏', V => { V.money = V.money.replace('/\\d{6,}/g', '/\\d{99,}/g'); });
variant('展开态复位被删', V => { V.js = V.js.replace('this.setData({ feeHandlerOpen: {} });', ''); });
variant('展开态不再由 _refreshGroups 派生', V => { V.js = V.js.replace('row.open = !!hOpen[row.name];', 'row.open = false;'); });
variant('筛选态刷新误强制收起（退回旧状态分裂）', V => { V.js = V.js.replace('row.open = !!hOpen[row.name];', 'row.open = filtered ? false : !!hOpen[row.name];'); });
variant('展开翻转退回按 openMap 而非 row.open', V => { V.js = V.js.replace('openMap[name] = !row.open;', 'openMap[name] = !openMap[name];'); });
variant('复制不再复用脱敏真源', V => { V.js = V.js.replace('feeMoney.handlerCopyText(row, fundLabel)', 'String(row.name)'); });
variant('汇总行改回 bindtap 误触折叠', V => { V.wxml = V.wxml.replace('catchtap="onFeeHandlerTap"', 'bindtap="onFeeHandlerTap"'); });
variant('复制入口不阻断冒泡', V => { V.wxml = V.wxml.replace('catchtap="onFeeHandlerCopy"', 'bindtap="onFeeHandlerCopy"'); });
variant('明细缩略图不再复用图片预览', V => { V.wxml = V.wxml.replace(/(data-id="\{\{d\.id\}\}"[\s\S]{0,300})bindtap="onFeePreviewImage"/, '$1bindtap="noop"'); });

console.log('变异自证：' + caught + '/12 抓到');
if (base.length || caught !== 12) { console.log('[FAIL] 班费按人明细门禁未通过'); process.exit(1); }
console.log('[PASS] 班费按人明细门禁 静态 + 行为回放 + 变异自证 全部通过');
