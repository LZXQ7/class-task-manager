#!/usr/bin/env node
/**
 * 历史考勤筛查与阶段汇总复制门禁（2026-12-10 方案一）
 * ============================================================
 * 静态：搜索 / 仅看异常只派生 viewMemberList，顶部汇总与原始数据不动；
 *       复制按钮 catchtap、剪贴板双回调、不落 Storage、令牌色。
 * 行为：真跑 member-search / attendance-history-copy 源码与页面 handler 体
 *       （搜索归一、仅看异常、视角文案、全勤口径、冒泡守卫）。
 * 变异：改坏任一关键锚点必须翻红（M2 假绿防护）。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const P = {
  js: 'miniprogram/pkg-manage/attendance-history/index.js',
  wxml: 'miniprogram/pkg-manage/attendance-history/index.wxml',
  wxss: 'miniprogram/pkg-manage/attendance-history/index.wxss',
  search: 'miniprogram/utils/member-search.js',
  copy: 'miniprogram/pkg-manage/utils/attendance-history-copy.js'
};
const load = () => { const o = {}; Object.keys(P).forEach((k) => { o[k] = read(P[k]); }); return o; };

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
function compileModule(src) {
  const mod = { exports: {} };
  // 1.0.9.67：member-search 新增离线拼音真源依赖，按真源路径解析（其余依赖维持原样）。
  const req = (id) => (id === './pinyin-initials'
    ? require(path.join(ROOT, 'miniprogram/utils/pinyin-initials.js')) : require(id));
  new Function('module', 'exports', 'require', src)(mod, mod.exports, req);
  return mod.exports;
}

function fails(S) {
  const out = [];
  const ck = (c, m) => { if (!c) out.push(m); };
  const search = compileModule(S.search);
  const copy = compileModule(S.copy);
  const viewBody = methodBody(S.js, '_applyMemberView') || '';
  const phaseBody = methodBody(S.js, 'onCopyPhaseSummary') || '';
  const detailBody = methodBody(S.js, 'onCopySessionAnomaly') || '';
  const copyBody = methodBody(S.js, '_copyText') || '';

  /* ---- 单一真源与展示层派生（静态） ---- */
  ck(/require\('..\/..\/utils\/member-search'\)/.test(S.js), '页面复用 member-search 单一真源');
  ck(/require\('\.\.\/utils\/attendance-history-copy'\)/.test(S.js), '页面复用文案单一真源');
  ck(/searchKey: ''/.test(S.js) && /onlyAnomaly: false/.test(S.js) && /viewMemberList: \[\]/.test(S.js),
    '筛选态只存页内 data');
  ck(/searchKey: '', onlyAnomaly: false, viewMemberList: \[\]/.test(S.js), '切视角 / 分组 / 区间同步重置筛选与展开态');
  ck(/memberSearch\.displayMembers\(this\.data\.memberList \|\| \[\], this\.data\.searchKey\)/.test(viewBody),
    '_applyMemberView 从 memberList 派生展示数组');
  ck(/\.filter\(\(m\) => Number\(m\.anomaly\) > 0\)/.test(viewBody), '仅看异常按 anomaly>0 过滤');
  ck(/_applyMemberView\(\)\);/.test(S.js) && /memberList: list,[\s\S]{0,160}_applyMemberView/.test(S.js),
    '加载完成后重算展示数组');
  ck(/\(this\.data\.viewMemberList \|\| \[\]\)\.filter/.test(S.js), '成员行展开读展示数组而非原始列表');
  ck(!/setStorage(Sync)?\(/.test(S.js), '筛选态不落本地缓存');

  /* ---- WXML / WXSS（静态） ---- */
  ck(/wx:for="\{\{viewMemberList\}\}"/.test(S.wxml), '成员列表渲染 viewMemberList');
  ck(!/wx:for="\{\{memberList\}\}"/.test(S.wxml), '成员列表不再直接渲染原始数据');
  ck(/\{\{memberStat\.absent\}\}/.test(S.wxml) && /\{\{memberStat\.lateMinutes\}\}/.test(S.wxml),
    '顶部汇总数字保持原样');
  ck(/catchtap="onSearchClear"/.test(S.wxml) && /catchtap="onOnlyAnomalyTap"/.test(S.wxml), '清空 / 仅看异常按钮接线');
  ck(/catchtap="onCopyPhaseSummary"/.test(S.wxml), '复制阶段汇总按钮接线');
  ck(/data-key="\{\{item\.key\}\}" catchtap="onCopySessionAnomaly"/.test(S.wxml)
    && !/bindtap="onCopySessionAnomaly"/.test(S.wxml), '复制本场异常用 catchtap 阻断折叠');
  ck(/wx\.setClipboardData\(/.test(S.js), '复制写入剪贴板');
  ck(/\.hs-search \{/.test(S.wxss) && /\.hs-copy \{/.test(S.wxss) && /\.hs-detail-copy \{/.test(S.wxss),
    '新增样式有定义且走主题令牌');
  ck(/var\(--brand\)/.test(S.wxss) && !/#[0-9a-fA-F]{6}/.test(S.wxss), '深浅色共用令牌、无硬编码色');

  /* ---- 搜索纯函数行为回放 ---- */
  const rows = [
    { name: 'ZhangSan', studentNo: '20260907', seq: 7, anomaly: 2 },
    { name: '李四', studentNo: '20260815', seq: 15, anomaly: 0 },
    { name: '王五', studentNo: '20261003', seq: 3, anomaly: 1 }
  ];
  ck(search.displayMembers(rows, '') === rows, '空关键词原样返回同一数组');
  ck(search.displayMembers(rows, '  zhang ').length === 1, '姓名子串大小写 / 空格归一');
  ck(search.displayMembers(rows, '07')[0].name === 'ZhangSan', '学号尾号带前导零可命中');
  ck(search.displayMembers(rows, '15')[0].name === '李四', '学号片段命中');
  ck(search.displayMembers(rows, '不存在的同学').length === 0 && rows.length === 3, '无命中不改写原数组');

  /* ---- _applyMemberView 行为回放（真 handler 体） ---- */
  // 2026-12-25：_applyMemberView 叠加 5 维排序单一真源，回放注入 historyCopy（断言只增不减）
  const runView = new Function('memberSearch', 'historyCopy',
    'return function(){' + viewBody + '\n};')({ displayMembers: search.displayMembers }, copy);
  const self = {
    data: { memberList: rows, memberStat: { absent: 3, late: 0, lateMinutes: 0, leave: 0 }, searchKey: '', onlyAnomaly: true },
    setData(p) { Object.assign(this.data, p); }
  };
  runView.call(self);
  ck(self.data.viewMemberList.length === 2 && self.data.viewMemberList[0].name === 'ZhangSan', '仅看异常按 anomaly 降序来源保留');
  ck(self.data.memberList === rows && self.data.memberStat.absent === 3, '筛选不改原始数据与顶部汇总');
  self.data.searchKey = '07'; self.data.onlyAnomaly = false;
  runView.call(self);
  ck(self.data.viewMemberList.length === 1 && self.data.viewMemberList[0].name === 'ZhangSan', '搜索与仅看异常可叠加且即时重算');

  /* ---- 复制文案行为回放（真纯函数 + 真 handler 体） ---- */
  const FILTERS = [{ key: 'ALL', text: '全体' }, { key: 'A', text: 'A 组' }, { key: 'B', text: 'B 组' }];
  let captured = '';
  const toasts = [];
  const utilStub = { toast: (t) => toasts.push(t) };
  const runPhase = new Function('FILTERS', 'historyCopy', 'return function(){' + phaseBody + '\n};')(FILTERS, copy);
  const pSelf = { data: {
    className: '示例班级', viewMode: 'member', dateFrom: '2026-11-10', dateTo: '2026-12-10', groupFilter: 'A',
    stat: { normal: 40, leave: 1, late: 2, absent: 3 }, memberStat: { absent: 3, late: 2, lateMinutes: 15, leave: 1 },
    viewMemberList: rows, memberList: rows, list: [{ dateText: '12/08', periodText: '上午第一大节', courseName: '微课', normal: 40, leave: 1, late: 2, absent: 3 }]
  }, _copyText(t) { captured = t; } };
  runPhase.call(pSelf);
  ck(/阶段考勤汇总/.test(captured) && /2026-11-10 ~ 2026-12-10 · A 组/.test(captured), '阶段汇总含区间与分组');
  ck(/成员统计：旷课 3 次/.test(captured) && /ZhangSan/.test(captured), '阶段汇总用当前视角同源数据');
  pSelf.data.viewMode = 'session';
  runPhase.call(pSelf);
  ck(/课次统计：出勤 40/.test(captured) && /微课/.test(captured), '按课次视角拼装另一套同源文案');

  const runDetail = new Function('util', 'historyCopy', 'return function(e){' + detailBody + '\n};')(utilStub, copy);
  const dSelf = { data: {
    list: [{ key: '1@2026-12-08', dateText: '12/08', periodText: '上午第一大节', courseName: '微课', scopeText: '全班' }],
    expandedKey: '1@2026-12-08', detailLoading: false, detailList: []
  }, _copyText(t) { captured = t; } };
  runDetail.call(dSelf, { currentTarget: { dataset: { key: '1@2026-12-08' } } });
  ck(/本节课全勤，无请假、迟到、旷课/.test(captured), '空异常与页面空态口径一致');
  dSelf.data.detailList = [{ noText: '07', name: '张三', statusText: '请假', reasonText: '病假', extraText: '' }];
  runDetail.call(dSelf, { currentTarget: { dataset: { key: '1@2026-12-08' } } });
  ck(/张三 请假（病假）/.test(captured), '本场异常含姓名 / 状态 / 事由');
  dSelf.data.expandedKey = 'other';
  const before = captured;
  runDetail.call(dSelf, { currentTarget: { dataset: { key: '1@2026-12-08' } } });
  ck(captured === before && toasts.length === 1, '未展开时复制不生效并给用户提示');

  const runCopy = new Function('util', 'wx', 'return function(text){' + copyBody + '\n};')(utilStub, {
    setClipboardData(o) { captured = o.data; o.success(); },
    getClipboardData() { captured = ''; }
  });
  runCopy.call({}, '复制内容');
  ck(captured === '复制内容' && toasts.length === 2, '剪贴板写入并给成功反馈');

  /* ---- 2026-12-11：阶段汇总异常名单过滤（真纯函数行为回放） ---- */
  ck(S.copy.indexOf('.filter((m) => num(m.anomaly) > 0 ||') >= 0,
    '异常成员先过滤有效异常再排序切片');
  const phaseText = (members) => copy.phaseSummaryText({ className: '示例班级', viewMode: 'member',
    dateFrom: '2026-11-10', dateTo: '2026-12-10', groupText: '全体',
    memberStat: { absent: 0, late: 0, lateMinutes: 0, leave: 0 }, members });
  const allFull = [
    { noText: '01', name: '全勤甲', anomaly: 0, absent: 0, late: 0, leave: 0 },
    { noText: '02', name: '全勤乙', anomaly: 0, absent: 0, late: 0, leave: 0 }
  ];
  const txt = phaseText(allFull);
  ck(/异常成员：无/.test(txt) && !/异常成员（前 8）/.test(txt) && !/全勤甲|全勤乙/.test(txt),
    '全班全勤时异常成员输出「无」，不列零异常同学');
  const mixed = [
    { noText: '07', name: '张三', anomaly: 2, absent: 2, late: 0, leave: 0 },
    { noText: '15', name: '李四', anomaly: 0, absent: 0, late: 0, leave: 0 },
    { noText: '03', name: '王五', anomaly: 1, absent: 0, late: 1, leave: 0 }
  ];
  const txt2 = phaseText(mixed);
  ck(/张三/.test(txt2) && /王五/.test(txt2) && !/李四/.test(txt2) && !/另有 1 人未列出/.test(txt2),
    '零异常全勤同学不进异常名单、不计入未列出人数');
  const txt3 = phaseText([{ noText: '08', name: '异常零标记', anomaly: 0, absent: 1, late: 0, leave: 0 }]);
  ck(/异常零标记/.test(txt3), '异常计数缺失但旷课>0 的仍进异常名单（防御脏数据）');

  return out;
}

const base = fails(load());
if (base.length) {
  base.forEach((p) => console.log('FAIL  ' + p));
  console.log('基础判据：失败 ' + base.length + ' 项');
}

const M = [
  { name: '空关键词不再原样返回', patch: { search: (s) => s.replace('if (!kw) return rows;', 'if (!kw) return [];') }, judge: /空关键词/ },
  { name: '仅看异常判据放宽到全量', patch: { js: (s) => s.replace('Number(m.anomaly) > 0', 'Number(m.anomaly) >= 0') }, judge: /仅看异常/ },
  { name: '成员列表改回原始数据', patch: { wxml: (s) => s.replace('wx:for="{{viewMemberList}}"', 'wx:for="{{memberList}}"') }, judge: /viewMemberList|原始数据/ },
  { name: '复制本场异常改成冒泡', patch: { wxml: (s) => s.replace('catchtap="onCopySessionAnomaly"', 'bindtap="onCopySessionAnomaly"') }, judge: /catchtap/ },
  { name: '全勤文案被改错', patch: { copy: (s) => s.replace("lines.push('本节课全勤，无请假、迟到、旷课');", "lines.push('无异常');") }, judge: /全勤|空异常|空态/ },
  { name: '阶段汇总不再分视角', patch: { copy: (s) => s.replace("if (c.viewMode === 'member') {", 'if (false) {') }, judge: /视角|成员统计/ },
  { name: '复制不写剪贴板', patch: { js: (s) => s.replace('wx.setClipboardData({', 'wx.getClipboardData({') }, judge: /剪贴板/ },
  { name: '阶段汇总异常名单不再过滤零异常', patch: { copy: (s) => s.replace('.filter((m) => num(m.anomaly) > 0 || (num(m.absent) + num(m.late) + num(m.leave)) > 0)', '') }, judge: /零异常|全勤|未列出/ }
];
let caught = 0;
M.forEach((m) => {
  const S = load();
  Object.keys(m.patch).forEach((k) => { S[k] = m.patch[k](S[k]); });
  const b = fails(S);
  if (b.length > base.length && b.some((p) => m.judge.test(p))) { caught += 1; console.log('  ✓ 抓到 → ' + m.name); }
  else console.log('  ✗ 没抓到 → ' + m.name + '（' + b.length + ' vs ' + base.length + '）');
});

console.log('通过=' + (base.length ? 0 : 1) + ' 失败=' + base.length + ' 变异=' + caught + '/' + M.length);
process.exit(base.length || caught !== M.length ? 1 : 0);
