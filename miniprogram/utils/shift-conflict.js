/**
 * 课表调课 / 建课冲突软提示（2026-12-10，纯函数、零网络、零 Storage 写入）
 * ------------------------------------------------------------
 * 单一真源：调课弹层与课程/选修表单都消费本函数，防止两处规则漂移（M1）。
 * 输入 coursesByWeek 必须来自 data/timetable.js 的 sessionsOfWeek(wk)（已解析
 * matchesWeeks、sessShifts 跨周调入/调出、resolveSlot），个人选修课由页面用
 * _personalToCell 映射后传入 —— 本模块只判重叠、不改任何传入数组。
 *
 * 语义：
 *   · 同组 / 全班 / 个人选修撞全班或本组 ⇒ hard（撞课）
 *   · A 组与 B 组同节不同组 ⇒ stagger（错峰，轻量提示，不算撞课）
 *   · 排除自身 sessionId / 自身选修 ID，编辑自己时不误报
 */
function scopeOf(v) {
  return (v === 'A' || v === 'B') ? v : null;
}

/** 两组是否真的会同时上课：任一方是全班（null）或同组 ⇒ 硬冲突，异组 ⇒ 错峰 */
function overlapKind(candidateScope, otherScope) {
  const a = scopeOf(candidateScope);
  const b = scopeOf(otherScope);
  return (!a || !b || a === b) ? 'hard' : 'stagger';
}

function collectWeek(o) {
  const out = [];
  const wk = Number(o.week) || 0;
  const day = Number(o.dayOfWeek) || 0;
  const period = Number(o.period) || 0;
  const sid = Number(o.excludeSid) || 0;
  const pid = Number(o.excludePid) || 0;
  const courses = o.courses || [];
  courses.forEach((c) => {
    if (!c || c.movedOut || c.isHoliday) return;
    if (Number(c.dayOfWeek) !== day || Number(c.period) !== period) return;
    // 编辑自己时不报自己；跨周调入的同课次也按 sessionId 一并排除
    if (sid && Number(c.sessionId) === sid) return;
    const g = scopeOf(c.groupScope);
    out.push({
      name: c.name || '未命名课程',
      kind: overlapKind(o.groupScope, c.groupScope),
      group: g ? (g + ' 组') : '全班',
      source: 'class'
    });
  });

  const electives = o.electives || [];
  electives.forEach((e) => {
    if (!e) return;
    const id = Number(e.pid || e.id) || 0;
    if (pid && id === pid) return;
    if (typeof o.matchesWeeks === 'function' && !o.matchesWeeks(e.weeks || '', wk)) return;
    if (Number(e.dayOfWeek) !== day || Number(e.period) !== period) return;
    const g = scopeOf(e.groupScope);
    out.push({
      name: e.name || '未命名选修',
      kind: overlapKind(o.groupScope, e.groupScope),
      group: '自选',
      source: 'elective'
    });
  });
  return out;
}

function weekText(weeks) {
  return weeks.slice().sort((a, b) => a - b).map((n) => ('第' + n + '周')).join('、');
}

/**
 * @param {Object} o weeks/dayOfWeek/period/groupScope/excludeSid/excludePid/
 *                   coursesByWeek{<wk>: courses[]}/electives[]/matchesWeeks(fn)
 * @returns {{level:'ok'|'stagger'|'hard', text:string}}
 */
function shiftConflictHint(o) {
  const opt = o || {};
  const weeks = (opt.weeks || []).map(Number).filter((n) => n > 0);
  if (!weeks.length) return { level: 'ok', label: '当前空闲', text: '未选择周次' };

  const byName = {};
  const byWeek = opt.coursesByWeek || {};
  weeks.forEach((wk) => {
    collectWeek(Object.assign({}, opt, { week: wk, courses: byWeek[wk] || opt.courses || [] })).forEach((c) => {
      const key = c.kind + '|' + c.name;
      if (!byName[key]) byName[key] = { name: c.name, kind: c.kind, group: c.group, weeks: [] };
      if (byName[key].weeks.indexOf(wk) < 0) byName[key].weeks.push(wk);
    });
  });

  const all = Object.keys(byName).map((k) => byName[k]);
  const hard = all.filter((x) => x.kind === 'hard');
  const stagger = all.filter((x) => x.kind === 'stagger');
  if (!hard.length && !stagger.length) {
    return { level: 'ok', label: '当前空闲', text: '空闲：' + weekText(weeks) + ' 这个时间没有冲突' };
  }

  const parts = [];
  hard.slice(0, 3).forEach((x) => {
    parts.push('「' + x.name + '」' + weekText(x.weeks) + '（' + x.group + '）撞课');
  });
  if (hard.length > 3) parts.push('另有 ' + (hard.length - 3) + ' 门撞课');
  stagger.slice(0, 2).forEach((x) => {
    parts.push('「' + x.name + '」' + weekText(x.weeks) + '（' + x.group + '）错峰');
  });
  if (stagger.length > 2) parts.push('另有 ' + (stagger.length - 2) + ' 门错峰');
  return {
    level: hard.length ? 'hard' : 'stagger',
    label: hard.length ? '撞课提醒' : '错峰提示',
    text: parts.join('；') + '，仍可正常保存'
  };
}

module.exports = { shiftConflictHint, overlapKind, scopeOf };
