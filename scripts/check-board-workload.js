#!/usr/bin/env node
/**
 * 门禁：手动值日 & 演讲排班本周负荷分布与未排人员速查抽屉（2026-12-23 方案2）
 * ============================================================
 * 静态锁：双页同源（deriveWorkload 单一真源 + board 共享抽屉编排）、
 *   page-meta 滚动锁与 nav-bar sheet-open 含 workloadShow、swipe 守卫、底栏负荷胶囊 catchtap、
 *   切周/拉数复位、绝不改动 daysRaw 与发布全量口径。
 * 行为回放：真跑 deriveWorkload（次数降序/heavy/序号稳排/X 组过滤/ALL-A-B/摘要/不污染入参）
 *   + board 抽屉打开/分组切换/点人联动方法体回放。
 * 变异自证：改坏任一关键锚点必须翻红（M2）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const P = {
  gaps: 'miniprogram/pkg-manage/utils/schedule-gaps.js',
  core: 'miniprogram/pkg-manage/utils/schedule-board-core.js',
  mJs: 'miniprogram/pkg-manage/manual/index.js',
  mXml: 'miniprogram/pkg-manage/manual/index.wxml',
  mWxss: 'miniprogram/pkg-manage/manual/index.wxss',
  sJs: 'miniprogram/pkg-manage/speech/index.js',
  sXml: 'miniprogram/pkg-manage/speech/index.wxml',
  sWxss: 'miniprogram/pkg-manage/speech/index.wxss'
};
const load = () => { const o = {}; Object.keys(P).forEach(k => { o[k] = read(P[k]); }); return o; };
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
const stripXml = (s) => s.replace(/<!--[\s\S]*?-->/g, '');
function fnBody(src, name) {
  const m = new RegExp('function ' + name + '\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n\\}').exec(src);
  return m ? m[1] : '';
}
function evalGaps(src) {
  const box = { module: { exports: {} }, exports: {} };
  new Function('module', 'exports', 'require', src)(
    box.module, box.exports,
    (id) => require(path.join(ROOT, 'miniprogram/utils', path.basename(id) + '.js'))
  );
  return box.module.exports;
}

function fails(S) {
  const out = [];
  const need = (c, m) => { if (!c) out.push(m); };
  const core = stripJs(S.core);
  const mJs = stripJs(S.mJs);
  const sJs = stripJs(S.sJs);
  const mXml = stripXml(S.mXml);
  const sXml = stripXml(S.sXml);

  // 单一真源
  need(S.gaps.indexOf('function deriveWorkload(daysRaw, roster, group)') >= 0, '缺 deriveWorkload 单一真源');
  need(/module\.exports[\s\S]{0,200}deriveWorkload/.test(S.gaps), 'deriveWorkload 未导出');
  need(S.gaps.indexOf('count, heavy: count >= 2') >= 0, '缺 ≥2 次 high 负荷标');
  need(S.gaps.indexOf("r.groupTag === 'X'") >= 0, '未排人员未过滤 X 组');
  need(S.gaps.indexOf("g === 'A' || g === 'B'") >= 0, '未排人员不支持 ALL/A/B 分组切换');
  need(/module\.exports[\s\S]{0,300}refreshWorkload/.test(core)
    && /module\.exports[\s\S]{0,300}openWorkload/.test(core)
    && /module\.exports[\s\S]{0,300}switchWorkloadGroup/.test(core)
    && /module\.exports[\s\S]{0,300}pickWorkloadMember/.test(core), 'board 未导出负荷抽屉共享编排');
  need(core.indexOf("workloadShow: false, workloadGroup: 'ALL'") >= 0, 'board.initData 缺负荷抽屉初值');

  // 双页同源静态锁
  [['manual', mJs, mXml, S.mWxss], ['speech', sJs, sXml, S.sWxss]].forEach(([tag, js, xml, wxss]) => {
    need(js.indexOf('board.openWorkload(this)') >= 0 && js.indexOf('board.switchWorkloadGroup(this, e)') >= 0
      && js.indexOf('board.pickWorkloadMember(this, e)') >= 0, tag + ' 未委托 board 负荷抽屉编排');
    need((js.match(/workloadShow: false, workloadGroup: 'ALL'/g) || []).length >= 2,
      tag + ' 切周或拉数未复位负荷抽屉');
    need(js.indexOf('this.data.workloadShow) return;') >= 0, tag + ' onSwipeEnd 缺负荷抽屉守卫');
    need(/page-style="\{\{[^}]*workloadShow/.test(xml), tag + ' page-meta 滚动锁未含 workloadShow');
    need(/sheet-open="\{\{[^}]*workloadShow/.test(xml), tag + ' nav-bar sheet-open 未含 workloadShow');
    need(/catchtap="onWorkloadOpen"/.test(xml), tag + ' 底栏负荷胶囊未用 catchtap 阻断发布');
    need(/show="\{\{workloadShow\}\}"/.test(xml), tag + ' 缺负荷抽屉 bottom-sheet');
    need(/catchtap="onWorkloadGroup"/.test(xml) && /catchtap="onWorkloadPick"/.test(xml),
      tag + ' 抽屉分组/点人定位未接线');
    need(/wx:for="\{\{workload\.scheduled\}\}"/.test(xml) && /wx:for="\{\{workload\.unscheduled\}\}"/.test(xml),
      tag + ' 抽屉未绑定已排/未排列表');
    need(/workload\.summary\.text/.test(xml), tag + ' 抽屉未显示负荷摘要');
    need(/\.ms-bar-load\s*\{/.test(wxss) && /\.wl-item\s*\{/.test(wxss) && /var\(--brand-light\)/.test(wxss),
      tag + ' 负荷胶囊/抽屉样式或主题令牌缺失');
    need(js.indexOf('daysRaw: (r && r.days) || []') >= 0, tag + ' 发布全量 daysRaw 口径被破坏');
  });

  // 行为回放：真跑 deriveWorkload
  const G = evalGaps(S.gaps);
  if (typeof G.deriveWorkload !== 'function') {
    out.push('真源未导出可调用的 deriveWorkload');
    return out;
  }
  const daysRaw = [
    { date: '2026-12-07', sessions: [
      { sessionId: 1, members: [{ memberId: 1, name: '张三' }, { memberId: 2, name: '李四' }] },
      { sessionId: 2, members: [{ memberId: 1, name: '张三' }] }
    ] },
    { date: '2026-12-08', sessions: [
      { sessionId: 3, members: [{ memberId: 3, name: '王五' }] }
    ] }
  ];
  const roster = [
    { id: 1, name: '张三', seq: 3, groupTag: 'A' },
    { id: 2, name: '李四', seq: 1, groupTag: 'B' },
    { id: 3, name: '王五', seq: 2, groupTag: 'A' },
    { id: 4, name: '赵六', seq: 4, groupTag: 'B' },
    { id: 5, name: '孙七', seq: 5, groupTag: 'A' },
    { id: 6, name: '教职工', seq: 0, groupTag: 'X' },
    { id: 7, name: '', seq: 6, groupTag: 'A' }
  ];
  const snap = JSON.stringify(daysRaw) + JSON.stringify(roster);
  const w = G.deriveWorkload(daysRaw, roster, 'ALL');
  need(JSON.stringify(daysRaw) + JSON.stringify(roster) === snap, 'deriveWorkload 污染了入参');
  need(w.scheduled.length === 3 && w.scheduled[0].name === '张三' && w.scheduled[0].count === 2 && w.scheduled[0].heavy === true,
    '已排按次数降序 / ≥2 次 heavy 标错误');
  need(w.scheduled[1].name === '李四' && w.scheduled[1].count === 1 && w.scheduled[1].heavy === false,
    '单次已排不应打 heavy 标');
  need(w.summary.totalAssignments === 4 && w.summary.heavyCount === 1 && w.summary.scheduledPeople === 3,
    '负荷摘要错误');
  need(w.unscheduled.length === 2 && w.unscheduled.every(r => r.name !== '教职工' && r.name !== ''),
    '未排人员未过滤 X 组/无效项');
  const wA = G.deriveWorkload(daysRaw, roster, 'A');
  const wB = G.deriveWorkload(daysRaw, roster, 'B');
  need(wA.unscheduled.length === 1 && wA.unscheduled[0].name === '孙七', 'A 组未排筛选错误');
  need(wB.unscheduled.length === 1 && wB.unscheduled[0].name === '赵六', 'B 组未排筛选错误');
  const empty = G.deriveWorkload([], [], 'ALL');
  need(empty.scheduled.length === 0 && empty.unscheduled.length === 0 && empty.summary.totalAssignments === 0,
    '空数据应安全归零（M3）');

  // 行为回放：board 共享方法体
  const refreshBody = fnBody(core, 'refreshWorkload');
  const openBody = fnBody(core, 'openWorkload');
  const groupBody = fnBody(core, 'switchWorkloadGroup');
  const pickBody = fnBody(core, 'pickWorkloadMember');
  need(!!refreshBody && !!openBody && !!groupBody && !!pickBody, 'board 负荷抽屉方法体缺失（无法回放）');
  if (refreshBody && openBody && groupBody && pickBody) {
    const calls = [];
    const page = {
      data: { workloadShow: false, workloadGroup: 'ALL', daysRaw, roster, personKw: '', onlyUnfilled: true },
      setData: (patch, cb) => {
        Object.keys(patch).forEach(k => { page.data[k] = patch[k]; });
        calls.push(Object.keys(patch).join(','));
        if (typeof cb === 'function') cb();
      },
      _applyView: () => { calls.push('_applyView'); }
    };
    const refreshWorkload = (p) => new Function('page', 'gaps', refreshBody).call(null, p, G);
    new Function('page', 'gaps', 'refreshWorkload', openBody).call(null, page, G, refreshWorkload);
    need(page.data.workloadShow === true && page.data.workload.scheduled.length === 3,
      '打开抽屉未重算负荷');
    new Function('page', 'e', 'gaps', 'refreshWorkload', groupBody).call(
      null, page, { currentTarget: { dataset: { key: 'B' } } }, G, refreshWorkload
    );
    need(page.data.workloadGroup === 'B' && page.data.workload.unscheduled.length === 1,
      '分组切换未重算未排列表');
    new Function('page', 'e', 'gaps', 'refreshWorkload', groupBody).call(
      null, page, { currentTarget: { dataset: { key: 'evil' } } }, G, refreshWorkload
    );
    need(page.data.workloadGroup === 'B', '非法分组应被忽略');
    new Function('page', 'e', pickBody).call(null, page, { currentTarget: { dataset: { name: '张三' } } });
    need(page.data.workloadShow === false && page.data.personKw === '张三' && page.data.onlyUnfilled === false
      && calls.indexOf('_applyView') >= 0, '点已排同学未关抽屉并联动按人查排定位');
    new Function('page', 'e', pickBody).call(null, page, { currentTarget: { dataset: { name: '' } } });
    need(page.data.workloadShow === false, '空姓名不应误改 personKw');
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
variant('真源不再导出 deriveWorkload', V => { V.gaps = V.gaps.replace(', deriveWorkload', ''); });
variant('heavy 标失效', V => { V.gaps = V.gaps.replace('heavy: count >= 2', 'heavy: false'); });
variant('不再过滤 X 组', V => { V.gaps = V.gaps.replace("r.groupTag === 'X'", "false"); });
variant('不再按次数降序', V => { V.gaps = V.gaps.replace('(b.count - a.count) || (a.seq - b.seq)', '(a.seq - b.seq)'); });
variant('manual 抽屉未进滚动锁', V => { V.mXml = V.mXml.replace('actSheetShow || workloadShow', 'actSheetShow'); });
variant('speech nav-bar 未含 workloadShow', V => { V.sXml = V.sXml.replace('actSheetShow || workloadShow', 'actSheetShow'); });
variant('manual 负荷胶囊误触发布', V => { V.mXml = V.mXml.replace('catchtap="onWorkloadOpen"', 'bindtap="onWorkloadOpen"'); });
variant('speech onSwipeEnd 缺守卫', V => { V.sJs = V.sJs.replace(' || this.data.workloadShow', ''); });
variant('切周未复位负荷抽屉', V => { V.mJs = V.mJs.replace("this.setData({ workloadShow: false, workloadGroup: 'ALL' });\n    this.load();", 'this.load();'); });
variant('点人未联动 personKw 定位', V => { V.core = V.core.replace("personKw: name, onlyUnfilled: false", "personKw: '', onlyUnfilled: false"); });

console.log('变异自证：' + caught + '/10 抓到');
if (base.length || caught !== 10) { console.log('[FAIL] 排班负荷抽屉门禁未通过'); process.exit(1); }
console.log('[PASS] 排班负荷抽屉门禁 静态 + 行为回放 + 变异自证 全部通过');
