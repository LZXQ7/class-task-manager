/** 演示班固定名单真源：确定性数据，零云函数/大模型调用；每次返回同一套，可复现演示。 */
'use strict';

const NAMES = ['赵子涵', '钱雨桐', '孙嘉禾', '李思远', '周语嫣', '吴柏舟', '郑亦航', '王梓萱'];
const NOTE = '演示班级固定安排，仅供预览';
const DAYS = ['周一', '周二', '周三', '周四', '周五'];

const pair = (i) => [NAMES[i % 8], NAMES[(i + 1) % 8]];
const seqs = (i) => [i % 8 + 1, (i + 1) % 8 + 1];
const txt = (i) => pair(i).join('、');

const DUTY = [
  { sessionId: 'd1', dayText: '周一', period: 1, groupScope: '' },
  { sessionId: 'd2', dayText: '周一', period: 2, groupScope: 'A' },
  { sessionId: 'd3', dayText: '周二', period: 1, groupScope: '' },
  { sessionId: 'd4', dayText: '周三', period: 2, groupScope: 'B' },
  { sessionId: 'd5', dayText: '周四', period: 1, groupScope: '' },
  { sessionId: 'd6', dayText: '周五', period: 2, groupScope: '' }
].map((x, i) => Object.assign({}, x, {
  names: pair(i), namesText: txt(i), memberSeqs: seqs(i)
}));

const CLEAN = DAYS.map((d, i) => ({
  sessionId: 'c' + i, dayText: d, period: 4,
  names: pair(i), namesText: txt(i), memberSeqs: seqs(i),
  whenText: '18:10', course: '打扫412'
}));

const SPEECH = DAYS.map((d, i) => ({
  date: d, time: '第' + (i % 4 + 1) + '节',
  name: NAMES[i], studentNo: String(i + 1).padStart(2, '0'),
  source: 'AUTO', scope: i % 2 ? 'B' : 'A'
}));

const SHIFT = [
  { sessionId: 's1', name: '教育心理学', fromText: '周三 第3节', effect: '周五 第3节', note: '固定演示调课' },
  { sessionId: 's2', name: '高等数学', fromText: '周五 第4节', effect: '周四 第4节', note: '固定演示调课' }
];
const OPS = [{ sessionIds: ['s1', 's2'], kind: 'MOVE', toDay: 5, toPeriod: 3, note: '智能调课' }];

// 深拷贝隔离：仅克隆确实存在的数组字段（names/memberSeqs/sessionIds 等），
// 不向原本无该字段的对象（演讲 rows / 调课 preview）写入 undefined 脏键。
const copy = (x) => {
  const o = {};
  for (const k in x) {
    if (!Object.prototype.hasOwnProperty.call(x, k)) continue;
    const v = x[k];
    o[k] = Array.isArray(v) ? v.slice() : v;
  }
  return o;
};
const dutyPlan = () => ({
  plan: DUTY.map(copy), cleaningPlan: CLEAN.map(copy),
  warnings: [], notes: NOTE, skipSeqs: []
});
const speechPlan = () => ({
  rows: SPEECH.map(copy), short: 0, notes: NOTE, pending: null
});
const shiftPlan = () => ({
  preview: SHIFT.map(copy), operations: [copy(OPS[0])], warnings: [], notes: NOTE
});

module.exports = { dutyPlan, speechPlan, shiftPlan };
