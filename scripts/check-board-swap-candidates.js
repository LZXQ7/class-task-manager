#!/usr/bin/env node
/**
 * 门禁：双排班页双向对调候选预筛（双向分组 + 互占 + 同课次同周冲突，2026-12-31 每日巡检缺陷3）
 * ============================================================
 * 根因：openPicker 的 SWAP 分支与 duty-sheet._dualCandidates 及后端 dutySwap/speechSwap 漂移，
 *   未过滤跨组、互占、同课次同周冲突，致弹层列出必败候选且占住 byMember 吞掉后续合法场次（M1/M3）。
 * vm 真加载 schedule-board-core.js 回放 manual（值日）/ speech（演讲）双页 SWAP 候选，末尾反向变异自证（M2）。
 * 用法：node scripts/check-board-swap-candidates.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const CORE_SRC = fs.readFileSync(path.join(ROOT, 'miniprogram/pkg-manage/utils/schedule-board-core.js'), 'utf8');
const MS = require(path.join(ROOT, 'miniprogram/utils/member-search.js'));

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const check = (c, m) => (c ? ok(m) : bad(m));

const UTIL = { toast() {}, confirm: () => Promise.resolve(true), weekdayCn: (n) => '周' + n, weekdayOfNum: () => 1, whenText: () => '第3节' };
const GAPS = {
  loadHints: () => ({}), hintSub: (s) => s, sortByLoad: (a) => a,
  deriveSwapQuickView: (c, k) => ({ tabs: [], dayKey: String(k || 'ALL'), list: Array.isArray(c) ? c.slice() : [] })
};

function loadCore(src) {
  const box = {
    module: { exports: {} }, exports: {}, console,
    Object, String, Array, Number, Math, Date, RegExp, JSON,
    require: (id) => {
      if (id.indexOf('member-search') >= 0) return MS;
      if (id.indexOf('schedule-gaps') >= 0) return GAPS;
      return UTIL;
    }
  };
  vm.runInNewContext(src, box, { filename: 'schedule-board-core.js' });
  return box.module.exports;
}

const MANUAL_CFG = {
  memberRowId: 'dutyId', pickerIdKey: 'pickerDutyId', swapRowKey: 'dutyId',
  swapWhereLabel: (d, s) => UTIL.weekdayCn(d.weekday) + ' ' + UTIL.whenText(s.kind, s.period),
  swapTitle: (day, s) => '双向对调 · ' + day.weekdayText + ' ' + UTIL.whenText(s.kind, s.period)
};
const SPEECH_CFG = {
  memberRowId: 'id', pickerIdKey: 'pickerSpeechId', swapRowKey: 'speechId',
  swapWhereLabel: (d, s) => UTIL.weekdayCn(UTIL.weekdayOfNum(d.date)) + ' ' + (s.whenText || s.slot || ''),
  swapTitle: (_day, s) => '双向对调 · ' + s.whenText
};
const ROSTER = [
  { id: 1, name: '甲', groupTag: 'A' }, { id: 2, name: '乙', groupTag: 'A' },
  { id: 3, name: '丙', groupTag: 'B' }, { id: 4, name: '丁', groupTag: 'B' },
  { id: 5, name: '戊', groupTag: 'A' }, { id: 7, name: '庚', groupTag: 'A' },
  { id: 8, name: '辛', groupTag: 'A' }
];

function mkPage(days, curDay, curSession, roster) {
  return {
    data: {
      days: [{ date: curDay, sessions: [curSession] }],
      daysRaw: days,
      roster: roster || ROSTER,
      kw: '', submitting: false
    },
    setData(patch) { Object.assign(this.data, patch); }
  };
}

function names(core, page) {
  return (page._swapCandidates || []).map((x) => x.name).sort().join(',');
}

/** 值日模式 SWAP 回放 */
function replayDuty(core) {
  const curSession = {
    sessionId: 11, period: 3, groupScope: 'A',
    members: [
      { dutyId: 101, memberId: 1, name: '甲', groupTag: 'A' },
      { dutyId: 109, memberId: 6, name: '己', groupTag: 'A' }
    ]
  };
  const days = [
    { date: '2026-12-21', weekday: 1, sessions: [
      // 乙(A) 进 B 组课：己方 A 组 vs 对方 scope B → 双向分组拒；丙(B) 进 A 组课：本课 scope A vs 对方 B → 拒
      { sessionId: 12, groupScope: 'B', members: [
        { dutyId: 102, memberId: 3, name: '丙', groupTag: 'B' },
        { dutyId: 103, memberId: 2, name: '乙', groupTag: 'A' }
      ] }
    ] },
    { date: '2026-12-22', weekday: 2, sessions: [
      // 丁(B) 与本课 A 组不符拒；戊(A) 合法候选
      { sessionId: 13, groupScope: 'A', members: [
        { dutyId: 104, memberId: 4, name: '丁', groupTag: 'B' },
        { dutyId: 105, memberId: 5, name: '戊', groupTag: 'A' }
      ] }
    ] },
    { date: '2026-12-23', weekday: 3, sessions: [
      // 同 sessionId=11 跨周补课格：同课次同周冲突，仅在此出现的庚不得列为候选
      { sessionId: 11, groupScope: 'A', members: [{ dutyId: 106, memberId: 7, name: '庚', groupTag: 'A' }] },
      // 甲(1) 本人跳过；乙(2) 己方已在对方场次（selfTaken）→ 拒
      { sessionId: 14, groupScope: null, members: [
        { dutyId: 107, memberId: 1, name: '甲', groupTag: 'A' },
        { dutyId: 108, memberId: 2, name: '乙', groupTag: 'A' }
      ] }
    ] },
    { date: '2026-12-24', weekday: 4, sessions: [
      // 己(6) 对方已在本场（inSession）→ 拒
      { sessionId: 15, groupScope: 'A', members: [{ dutyId: 110, memberId: 6, name: '己', groupTag: 'A' }] }
    ] }
  ];
  const page = mkPage(days, '2026-12-21', curSession);
  core.openPicker(page, 'SWAP', '2026-12-21', 11, 101, MANUAL_CFG);
  check(names(core, page) === '戊', '值日 SWAP 仅保留合法候选「戊」（双向分组/互占/同课次同周全滤）');
  check((page.data.pickerItems || []).length === 1 && page.data.pickerItems[0].id === 5
    && (page.pickerAll || []).length === 1, 'pickerItems 与 pickerAll 同源、无必败候选');
}

/** 演讲模式 SWAP 回放 */
function replaySpeech(core) {
  const curSession = {
    sessionId: 21, slot: 'AM', scope: 'A', groupScope: 'A', whenText: '上午 · 课前',
    members: [{ id: 201, memberId: 1, name: '甲', scope: 'A' }]
  };
  const days = [
    { date: '2026-12-21', sessions: [
      // 同日同 slot（AM）不同 sessionId：同场次冲突，仅在此出现的辛不得列入
      { sessionId: 22, slot: 'AM', scope: 'A', groupScope: 'A', whenText: '上午 · 课前',
        members: [{ id: 202, memberId: 8, name: '辛', scope: 'A' }] },
      // 同日 PM scope A：乙(A) 合法
      { sessionId: 23, slot: 'PM', scope: 'A', groupScope: 'A', whenText: '下午 · 课前',
        members: [{ id: 203, memberId: 2, name: '乙', scope: 'A' }] }
    ] },
    { date: '2026-12-22', sessions: [
      // 次日 AM scope B：丙(B) 进 B 组课与己方 A 组不符拒；丁(B) 进 B 组课拒
      { sessionId: 24, slot: 'AM', scope: 'B', groupScope: 'B', whenText: '上午 · 课前',
        members: [{ id: 204, memberId: 3, name: '丙', scope: 'B' }, { id: 205, memberId: 4, name: '丁', scope: 'B' }] },
      // 次日 AM scope A：戊(A) 合法
      { sessionId: 25, slot: 'AM', scope: 'A', groupScope: 'A', whenText: '上午 · 课前',
        members: [{ id: 206, memberId: 5, name: '戊', scope: 'A' }] }
    ] }
  ];
  const page = mkPage(days, '2026-12-21', curSession);
  core.openPicker(page, 'SWAP', '2026-12-21', 21, 201, SPEECH_CFG);
  check(names(core, page) === '乙,戊', '演讲 SWAP 仅保留合法候选「乙,戊」（同日同 slot 与双向分组全滤）');
}

console.log('===== check-board-swap-candidates：双排班页双向对调候选预筛 =====');
replayDuty(loadCore(CORE_SRC));
replaySpeech(loadCore(CORE_SRC));

/** 反向变异自证：去掉任一预筛条件，回放必须翻红 */
function mutate(label, from, to) {
  const before = failed;
  if (CORE_SRC.indexOf(from) < 0) { bad(label + '：变异锚点未命中'); return; }
  const c = loadCore(CORE_SRC.replace(from, to));
  replayDuty(c);
  replaySpeech(c);
  const delta = failed - before;
  failed = before;
  check(delta > 0, label + '：变异后翻红（门禁有牙）');
}
mutate('变异1 去掉双向分组·本课 scope 对对方 groupTag',
  "if (selfScope && otherGroup && selfScope !== 'ALL' && selfScope !== otherGroup) return;",
  'if (false) return;');
mutate('变异2 去掉双向分组·己方 groupTag 对对方 scope',
  "if (selfGroup && otherScope && otherScope !== 'ALL' && selfGroup !== otherScope) return;",
  'if (false) return;');
mutate('变异3 去掉互占预筛',
  'if (inSession[m.memberId] || selfTaken) return;',
  'if (false) return;');
mutate('变异4 去掉同课次同周冲突预筛',
  'if (!isSpeech ? s.sessionId === sessionId : (d.date === date && s.slot === session.slot)) return;',
  'if (false) return;');

console.log(failed === 0 ? '✅ check-board-swap-candidates 全部通过' : '❌ check-board-swap-candidates 失败 ' + failed + ' 项');
process.exit(failed === 0 ? 0 : 1);
