#!/usr/bin/env node
/**
 * 2026-12-31 方案3：抽奖单人替补 + 极速直出 + 剩余候选池速查
 * ============================================================
 * 门禁做三件事：
 *   ① 行为：真跑 random-tools.remainingCandidates / replaceLotteryWinner，验证仅替换
 *      最新一轮第 idx 位、原中奖者弃权保留不放回、drawnIds/history/remaining 同步、
 *      余池空或非法 idx fail-closed、不改入参；
 *   ② 静态：tool-lottery 页接线（极速直出默认关跳过 SLOW_DOWN、换一位 catchtap 且
 *      !rolling 可见、剩余候选折叠不落 storage、切源/重置自动收起）与既有锚点不动；
 *   ③ 变异：故意破坏纯函数或页面接线，确认本门禁真的会红（M2 假绿防线）。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const stripXml = (s) => s.replace(/<!--[\s\S]*?-->/g, '');

let bad = 0;
const ok = (m) => console.log('PASS  ' + m);
const fail = (m) => { bad++; console.log('FAIL  ' + m); };
const p = (cond, m) => { if (cond) ok(m); else fail(m); };

const UTIL = 'miniprogram/pkg-tools/utils/random-tools.js';
const JS = 'miniprogram/pkg-tools/tool-lottery/index.js';
const WXML = 'miniprogram/pkg-tools/tool-lottery/index.wxml';
const WXSS = 'miniprogram/pkg-tools/tool-lottery/index.wxss';
const utilSrc = read(UTIL);
const jsSrc = stripJs(read(JS));
const wxmlSrc = stripXml(read(WXML));
const wxssSrc = read(WXSS);
const RT = require(path.join(ROOT, UTIL));

function evalModule(src) {
  const box = { module: { exports: {} }, exports: {} };
  vm.runInNewContext(src, box, { filename: 'random-tools-mutant.js' });
  return box.module.exports;
}

console.log('===== check-lottery-replace：单人替补 / 极速直出 / 剩余候选 =====');

/* ① 纯函数行为回放 */
p(typeof RT.remainingCandidates === 'function' && typeof RT.replaceLotteryWinner === 'function',
  '① util 导出 remainingCandidates / replaceLotteryWinner');
const poolItems = [
  { id: 'm:1', name: '甲' }, { id: 'm:2', name: '乙' }, { id: 'm:3', name: '丙' },
  { id: 'm:4', name: '丁' }, { id: 'm:5', name: '戊' }, { id: 'm:6', name: '己' }
];
const rounds = [
  { roundNo: 1, label: '第 1 轮', winners: [{ id: 'm:6', name: '己' }], stamp: '2026-12-31 09:00' },
  { roundNo: 2, label: '幸运奖', winners: [
    { id: 'm:1', name: '甲' }, { id: 'm:2', name: '乙' }, { id: 'm:3', name: '丙' }
  ], stamp: '2026-12-31 09:05' }
];
const drawnIds = ['m:6', 'm:1', 'm:2', 'm:3'];
const left = RT.remainingCandidates(poolItems, drawnIds, true);
p(left.length === 2 && left.every((x) => x.id === 'm:4' || x.id === 'm:5'), '① 剩余候选扣除已抽（丁、戊）');
p(RT.remainingCandidates(poolItems, drawnIds, false).length === 6, '① 可重复时返回全部名单');
const before = JSON.stringify({ rounds, drawnIds, poolItems });
const res = RT.replaceLotteryWinner(rounds, drawnIds, poolItems, true, 1, () => 0);
p(!!res && (res.winner.id === 'm:4' || res.winner.id === 'm:5'), '① 从剩余池无偏补抽 1 人');
const w = res.rounds[1].winners;
p(w.length === 3 && w[0].id === 'm:1' && w[2].id === 'm:3' && w[1].id === res.winner.id,
  '① 仅替换第 2 位，其余两位不变');
p(res.rounds[0].winners[0].id === 'm:6' && res.rounds[1].label === '幸运奖',
  '① 此前轮次与轮次标签不变');
p(res.drawnIds.indexOf('m:2') >= 0 && res.drawnIds.indexOf(res.winner.id) >= 0 && res.drawnIds.length === 5,
  '① 原中奖者按弃权保留不放回标记 + 新中奖者入 drawnIds');
p(res.history.length === 4 && res.history[1].name === res.winner.name, '① history 与 rounds 同源同步');
p(res.remaining === 1, '① remaining 同步为剩余候选数（实际 ' + res.remaining + '）');
p(JSON.stringify({ rounds, drawnIds, poolItems }) === before, '① 纯函数不改入参');
p(RT.replaceLotteryWinner(rounds, drawnIds, poolItems, true, -1) === null, '① 非法 idx(-1) fail-closed');
p(RT.replaceLotteryWinner(rounds, drawnIds, poolItems, true, 3) === null, '① 非法 idx(越界) fail-closed');
p(RT.replaceLotteryWinner(rounds, drawnIds, poolItems, true, 1.5) === null, '① 非法 idx(小数) fail-closed');
p(RT.replaceLotteryWinner(rounds, poolItems.map((x) => x.id), poolItems, true, 1) === null, '① 余池为空 fail-closed');
p(RT.replaceLotteryWinner([], drawnIds, poolItems, true, 0) === null, '① 无轮次 fail-closed');

/* ①b rework-1 真实回放：非法 idx 拒绝（同 onCopyGroup 口径，杜绝 Number("")===0 篡改第 0 位） */
const simpleRounds = [{ roundNo: 1, label: '第 1 轮', winners: [{ id: 'm:1', name: '甲' }, { id: 'm:2', name: '乙' }] }];
['', null, false, ' ', '1.5', -1, 9].forEach((badIdx) => {
  p(RT.replaceLotteryWinner(simpleRounds, [], poolItems, false, badIdx, () => 0) === null,
    '①b 非法 idx ' + JSON.stringify(badIdx) + ' fail-closed 不篡改第 0 位');
});
p(RT.replaceLotteryWinner(simpleRounds, [], poolItems, false, 1, () => 0).replaced.id === 'm:2',
  '①b 合法 idx=1 精确替换第 2 位');
/* ①c rework-1 真实回放：候选池排除原中奖者 old.id（noRepeat=false 不自换、noRepeat=true 不抽回刚弃权者且补写 nextDrawn） */
const onePool = [{ id: 'm:1', name: '甲' }];
p(RT.replaceLotteryWinner([{ winners: [{ id: 'm:1', name: '甲' }] }], ['m:1'], onePool, false, 0, () => 0) === null,
  '①c noRepeat=false 1 人池排除 old.id 后无候选 → null fail-closed，不把自己换成自己');
const threeForReplace = [{ id: 'm:1', name: '甲' }, { id: 'm:2', name: '乙' }, { id: 'm:3', name: '丙' }];
const nrFalse = RT.replaceLotteryWinner(simpleRounds, [], threeForReplace, false, 0, () => 0.99);
p(!!nrFalse && nrFalse.replaced.id === 'm:1' && nrFalse.winner.id === 'm:3',
  '①c noRepeat=false 多人池排除本轮全部在位中奖者，不抽回原中奖者自己与同轮其余中奖者');
const oldMissingDrawn = [{ winners: [{ id: 'm:1', name: '甲' }, { id: 'm:3', name: '丙' }] }];
let everReclaim = false;
for (let k = 0; k < 30; k++) {
  const r = RT.replaceLotteryWinner(oldMissingDrawn, ['m:1'], poolItems, true, 1, () => k / 100);
  if (r && r.winner.id === 'm:3') everReclaim = true;
}
p(!everReclaim, '①c noRepeat=true 且 drawnIds 缺 old.id 时排除原弃权者，30 次回放从未抽回');
const nrTrue = RT.replaceLotteryWinner(oldMissingDrawn, ['m:1'], poolItems, true, 1, () => 0);
p(nrTrue.drawnIds.map(String).indexOf('m:3') >= 0 && nrTrue.drawnIds.map(String).indexOf(nrTrue.winner.id) >= 0,
  '①c noRepeat=true 把原弃权者 old.id 与新中奖者都补写入 nextDrawn');

/* ①d rework-2 真实回放：本轮全部在位中奖者互不重复（场景A noRepeat=false / 场景B false->true 或旧缓存 drawnIds 缺本轮其余中奖者） */
const twoNamedPool = [{ id: 'm:1', name: '张三' }, { id: 'm:2', name: '李四' }];
const twoDrawnRounds = [{ roundNo: 1, label: '第 1 轮', winners: [
  { id: 'm:1', name: '张三' }, { id: 'm:2', name: '李四' }
] }];
p(RT.replaceLotteryWinner(twoDrawnRounds, [], twoNamedPool, false, 0, () => 0) === null,
  '①d 场景A noRepeat=false 2 人池一轮抽 2 人换第 0 位 → 排除全部在位中奖者后余池空 → null fail-closed');
p(RT.replaceLotteryWinner(twoDrawnRounds, [], twoNamedPool, true, 0, () => 0) === null,
  '①d 场景B noRepeat=true / drawnIds=[] 2 人池换第 0 位 → null fail-closed');
const threeNamedPool = [
  { id: 'm:1', name: '张三' }, { id: 'm:2', name: '李四' }, { id: 'm:3', name: '王五' }
];
const threeDrawnRounds = [{ roundNo: 1, label: '第 1 轮', winners: [
  { id: 'm:1', name: '张三' }, { id: 'm:2', name: '李四' }
] }];
[false, true].forEach((nr) => {
  let dupCount = 0;
  let lastRes = null;
  for (let k = 0; k < 30; k++) {
    const r = RT.replaceLotteryWinner(threeDrawnRounds, [], threeNamedPool, nr, 0, () => k / 100);
    if (!r) { dupCount++; continue; }
    lastRes = r;
    const ids = r.rounds[0].winners.map((x) => String(x.id));
    if (new Set(ids).size !== ids.length) dupCount++;
  }
  p(dupCount === 0, '①d 场景' + (nr ? 'B' : 'A') + ' 3 人池抽 2 人 30 轮换第 0 位 0 次同轮重复');
  if (nr) {
    p(!!lastRes && ['m:1', 'm:2', lastRes.winner.id].every(
      (wid) => lastRes.drawnIds.map(String).indexOf(wid) >= 0) && lastRes.drawnIds.length === 3,
      '①d 场景B noRepeat=true nextDrawn 补齐本轮全部原中奖者(m:1/m:2)与新中奖者且不重复追加');
  }
});

/* ② 页面接线与既有锚点不动 */
p(/fastDraw: false/.test(jsSrc) && /remainingShow: false/.test(jsSrc) && /remainingNames: \[\]/.test(jsSrc),
  '② 开关/折叠/名单初值齐全（默认关、默认收起）');
p(/if \(this\.data\.fastDraw\) \{\s*this\._finishDraw\(items\);\s*return;\s*\}/.test(jsSrc),
  '② 极速直出跳过 SLOW_DOWN 定时链直接定格');
p(/onFastDrawChange\(e\)/.test(jsSrc) && /onRemainingToggle\(\)/.test(jsSrc) && /onReplaceWinner\(e\)/.test(jsSrc),
  '② 三个 handler 齐全');
p(/rt\.replaceLotteryWinner\(/.test(jsSrc) && /remainingNames: left\.map/.test(jsSrc),
  '② 替补走单一真源、剩余名单同源派生');
p(/rt\.writeLast\(rt\.STORE_LOTTERY, this\.data\.classId, \{[\s\S]{0,260}rounds: this\.data\.rounds/.test(jsSrc),
  '② 替补后同步 STORE_LOTTERY 缓存');
p(/onSourceChange[\s\S]{0,600}remainingShow: false/.test(jsSrc)
  && /onResetPool\(\)[\s\S]{0,400}remainingShow: false/.test(jsSrc),
  '② 切源/重置自动收起剩余候选');
p(/bindchange="onFastDrawChange"/.test(wxmlSrc), '② 极速直出开关接线');
p(/catchtap="onRemainingToggle"/.test(wxmlSrc) && /wx:if="\{\{remainingShow\}\}"/.test(wxmlSrc)
  && /remainingNames/.test(wxmlSrc), '② 剩余候选折叠与只读名单接线');
p(/catchtap="onReplaceWinner"/.test(wxmlSrc) && /wx:if="\{\{!rolling\}\}"/.test(wxmlSrc)
  && /data-idx="\{\{index\}\}"/.test(wxmlSrc), '② 换一位仅 !rolling 可见且带 idx');
p(/catchtap="onRedraw"/.test(wxmlSrc) && /catchtap="onCopyAll"/.test(wxmlSrc)
  && /SLOW_DOWN = \[90, 120, 170, 240, 330, 460\]/.test(jsSrc),
  '② 不动 onRedraw/onCopyAll/SLOW_DOWN 既有锚点');
p(/\.lt-replace\s*\{/.test(wxssSrc) && /\.lt-remain-names\s*\{/.test(wxssSrc), '② 替补与剩余名单样式齐全');

/* ③ 反向变异自证 */
function mutate(src, from, to) {
  if (src.indexOf(from) < 0) return src;
  return src.replace(from, to);
}
const mKept = mutate(utilSrc, 'Object.keys(curWinnerIds).concat([winner.id])', 'Object.keys(curWinnerIds)');
if (mKept === utilSrc) fail('③ 变异锚点未命中：新中奖者入 nextDrawn');
else {
  const r = evalModule(mKept).replaceLotteryWinner(rounds, drawnIds, poolItems, true, 1, () => 0);
  p(r && r.drawnIds.map(String).indexOf(r.winner.id) < 0, '③ 变异自证：移出新中奖者入 nextDrawn → 弃权不放回失效 → 本门禁会红');
}
const mIdx = mutate(utilSrc, 'if (!Number.isInteger(i) || i < 0 || i >= winners.length) return null;', '');
if (mIdx === utilSrc) fail('③ 变异锚点未命中：非法 idx 守卫');
else p(evalModule(mIdx).replaceLotteryWinner(rounds, drawnIds, poolItems, true, 9, () => 0) !== null,
  '③ 变异自证：去掉 idx 守卫 → 非法 idx 不再 fail-closed → 本门禁会红');
const mFast = mutate(jsSrc, 'if (this.data.fastDraw) {\n      this._finishDraw(items);\n      return;\n    }', '');
if (mFast === jsSrc) fail('③ 变异锚点未命中：极速直出');
else p(!/if \(this\.data\.fastDraw\)/.test(mFast), '③ 变异自证：极速直出失效 → 本门禁会红');
const mTap = mutate(wxmlSrc, 'catchtap="onReplaceWinner"', '');
if (mTap === wxmlSrc) fail('③ 变异锚点未命中：换一位接线');
else p(!/catchtap="onReplaceWinner"/.test(mTap), '③ 变异自证：换一位失效 → 本门禁会红');
const mIdxGuard = mutate(utilSrc,
  "const okIdx = idx != null && idx !== '' && typeof idx !== 'boolean'\n    && /^\\d+$/.test(String(idx).trim());\n  const i = okIdx ? Number(String(idx).trim()) : -1;",
  'const i = Number(idx);');
if (mIdxGuard === utilSrc) fail('③ 变异锚点未命中：idx 严格校验');
else p(evalModule(mIdxGuard).replaceLotteryWinner(simpleRounds, [], poolItems, false, '', () => 0) !== null,
  '③ 变异自证：退回 Number("")===0 → 空 idx 静默篡改第 0 位 → 本门禁会红');
const mExcludeOld = mutate(utilSrc,
  '.filter((it) => !curWinnerIds[String(it && it.id)]);', ';');
if (mExcludeOld === utilSrc) fail('③ 变异锚点未命中：候选池排除全部在位中奖者');
else {
  const mMod = evalModule(mExcludeOld);
  const selfSwap = mMod.replaceLotteryWinner([{ winners: [{ id: 'm:1', name: '甲' }] }], ['m:1'], onePool, false, 0, () => 0);
  p(!!selfSwap && selfSwap.winner.id === 'm:1',
    '③ 变异自证：去掉排除全部在位中奖者 → 1 人池把自己换成自己 → 本门禁会红');
}
/* rework-2 反向变异：退回「仅排除 oldId」（curWinnerIds 只收 oldId），场景A/B 必红 */
const mOnlyOld = mutate(utilSrc,
  'winners.forEach((w) => { curWinnerIds[String(w && w.id)] = true; });',
  'curWinnerIds[oldId] = true;');
if (mOnlyOld === utilSrc) fail('③ 变异锚点未命中：curWinnerIds 覆盖 winners 全部元素');
else {
  const mMod = evalModule(mOnlyOld);
  p(mMod.replaceLotteryWinner(twoDrawnRounds, [], twoNamedPool, false, 0, () => 0) !== null,
    '③ 变异自证：退回仅排除 oldId → 场景A 2 人池不再 null 而产出同轮重复 → 本门禁会红');
  const bMut = mMod.replaceLotteryWinner(threeDrawnRounds, [], threeNamedPool, true, 0, () => 0);
  p(!!bMut && bMut.drawnIds.map(String).indexOf('m:2') < 0,
    '③ 变异自证：退回仅排除 oldId → 场景B nextDrawn 漏同轮其余中奖者 m:2 → 本门禁会红');
}
const mOldDrawn = mutate(utilSrc,
  'Object.keys(curWinnerIds).concat([winner.id])', '[oldId, winner.id]');
if (mOldDrawn === utilSrc) fail('③ 变异锚点未命中：补写本轮全部原 winners 入 nextDrawn');
else {
  const r = evalModule(mOldDrawn).replaceLotteryWinner(threeDrawnRounds, [], threeNamedPool, true, 0, () => 0);
  p(r && r.drawnIds.map(String).indexOf('m:2') < 0,
    '③ 变异自证：退回仅补 old.id → 场景B nextDrawn 漏同轮其余中奖者 m:2 → 本门禁会红');
}
const mPageIdx = mutate(jsSrc,
  "const okIdx = rawIdx != null && rawIdx !== '' && typeof rawIdx !== 'boolean'\n      && /^\\d+$/.test(String(rawIdx).trim());\n    const idx = okIdx ? Number(String(rawIdx).trim()) : -1;",
  'const idx = Number(rawIdx);');
if (mPageIdx === jsSrc) fail('③ 变异锚点未命中：页面 onReplaceWinner idx 严格校验');
else p(!/const okIdx = rawIdx/.test(mPageIdx), '③ 变异自证：页面退回 Number(rawIdx) → 本门禁会红');

console.log(bad === 0 ? '✅ check-lottery-replace 全部通过' : '❌ check-lottery-replace 失败 ' + bad + ' 项');
process.exit(bad === 0 ? 0 : 1);
