/**
 * 课表全学期总览纯函数（2026-12-12 方案2，单一真源）
 * ============================================================
 * 只吃调用方传入的「已加载数组」，不读模块全局态、不发请求、不碰 wx.*：
 *   sessions  = tt.sessions()      当前班云端/本地课次真源
 *   personal  = this._personal     「我」的个人选修课（已由 _showPersonal 门控）
 *   shifts    = tt.sessShifts()   临时调课原始记录
 * 因此切班（tt.setClass 换真源）、切组、切号后，页面只要重新传入新数组重算，
 * 就不可能把上一个班的课带进总览（M1 同源隔离）。
 */
'use strict';

/** '1,3,5' / '1-8' / '1,3-5' → 去重升序周次数组；空串 = 未指定（由 expandWeeks 按全学期展开） */
function parseWeeks(weeks) {
  const out = [];
  if (Array.isArray(weeks)) {
    weeks.forEach((w) => {
      const n = Number(w);
      if (Number.isInteger(n) && n > 0 && out.indexOf(n) < 0) out.push(n);
    });
    return out.sort((a, b) => a - b);
  }
  const s = String(weeks == null ? '' : weeks).trim();
  if (!s) return out;
  s.split(',').forEach((seg) => {
    const t = String(seg).trim();
    const range = /^(\d+)\s*-\s*(\d+)$/.exec(t);
    if (range) {
      const a = Number(range[1]);
      const b = Number(range[2]);
      if (a > 0 && b >= a) {
        for (let w = a; w <= b; w++) if (out.indexOf(w) < 0) out.push(w);
      }
      return;
    }
    if (/^\d+$/.test(t)) {
      const n = Number(t);
      if (n > 0 && out.indexOf(n) < 0) out.push(n);
    }
  });
  return out.sort((a, b) => a - b);
}

/** 课次的实际上课周次：空 weeks = 1..totalWeeks；非空则夹到合法范围 */
function expandWeeks(weeks, totalWeeks) {
  const total = Math.max(0, Math.floor(Number(totalWeeks) || 0));
  const arr = parseWeeks(weeks);
  if (!arr.length) {
    const all = [];
    for (let w = 1; w <= total; w++) all.push(w);
    return all;
  }
  return arr.filter(w => w >= 1 && w <= total);
}

/**
 * 把临时调课落到周次集合：
 *   OFF           → 删掉该周；
 *   MOVE + toWeek → 从原周挪到目标周；
 *   别人调进本课次（toDay/toPeriod 命中、sessionId 不同）→ 加上目标周。
 * 与逐周视图（sessionsOfWeek）保持一致，避免「总览有、逐周没有」的假信息（M5）。
 */
function applyShifts(sessionId, day, period, weeks, shifts) {
  const set = {};
  (Array.isArray(weeks) ? weeks : []).forEach(w => { set[w] = 1; });
  (Array.isArray(shifts) ? shifts : []).forEach((sh) => {
    if (!sh) return;
    const wk = Number(sh.week);
    if (!Number.isInteger(wk) || wk < 1) return;
    const kind = String(sh.kind || '');
    if (Number(sh.sessionId) === Number(sessionId)) {
      if (kind === 'OFF') delete set[wk];
      if (kind === 'MOVE') {
        delete set[wk];
        const tw = Number(sh.toWeek);
        if (Number.isInteger(tw) && tw > 0) set[tw] = 1;
      }
    } else if (kind === 'MOVE'
      && Number(sh.toDay) === Number(day) && Number(sh.toPeriod) === Number(period)) {
      const tw = Number(sh.toWeek);
      if (Number.isInteger(tw) && tw > 0) set[tw] = 1;
    }
  });
  return Object.keys(set).map(Number).sort((a, b) => a - b);
}

/** 去重键：课名 + 教师 + 教室 + 分组（同课多节次合并成一行） */
function rowKey(it) {
  return [it.name || '', it.teacher || '', it.room || '', it.groupScope || ''].join('|');
}

/** 学期进度：已上周数 = 周次 <= 当前查看周；总周数 = 该课所有上课周 */
function progressOf(weeks, currentWeek) {
  const arr = Array.isArray(weeks) ? weeks : [];
  const cw = Number(currentWeek) || 0;
  const attended = arr.filter(w => w <= cw).length;
  const total = arr.length;
  return { attended, total, text: '已上 ' + attended + '/' + total + ' 周' };
}

/**
 * 全学期总览：汇总去重课程 / 教师 / 教室 / 周次与进度。
 * personal 行带 personal:true，只用于展示区分，绝不写回任何真源。
 */
function aggregateOverview(sessions, personal, shifts, totalWeeks, currentWeek) {
  const map = {};
  const add = (src, isPersonal) => {
    (Array.isArray(src) ? src : []).forEach((it) => {
      if (!it) return;
      const name = String(it.name || '').trim();
      if (!name || /打扫|大扫除/.test(name)) return;  // 与逐周视图同口径排除助教室
      const groupScope = it.groupScope || it.group || it.groupTag || '';
      const key = rowKey({ name, teacher: it.teacher, room: it.room, groupScope });
      const sid = Number(it.id || it.sessionId || it.courseId || 0) || 0;
      const day = (it.day != null ? it.day : it.dayOfWeek);
      const weeks = applyShifts(sid, day, it.period, expandWeeks(it.weeks, totalWeeks), shifts);
      let row = map[key];
      if (!row) {
        row = {
          key,
          name,
          teacher: String(it.teacher || ''),
          room: String(it.room || ''),
          groupScope: String(groupScope || ''),
          weeks: [],
          personal: false
        };
        map[key] = row;
      }
      weeks.forEach(w => { if (row.weeks.indexOf(w) < 0) row.weeks.push(w); });
      if (isPersonal) row.personal = true;
    });
  };
  add(sessions, false);
  add(personal, true);
  const rows = Object.keys(map).map((k) => {
    const row = map[k];
    row.weeks.sort((a, b) => a - b);
    row.weeksText = row.weeks.length ? ('第 ' + row.weeks.join('、') + ' 周') : '每周';
    const pg = progressOf(row.weeks, currentWeek);
    row.attended = pg.attended;
    row.total = pg.total;
    row.progressText = pg.text;
    row.currentOn = row.weeks.indexOf(Number(currentWeek)) >= 0;
    return row;
  }).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'zh-CN'));
  return rows;
}

/** 展示层筛选：课名 / 教师 / 教室，大小写不敏感；不改原数组 */
function filterOverview(rows, query) {
  const q = String(query == null ? '' : query).trim().toLowerCase();
  const all = Array.isArray(rows) ? rows : [];
  if (!q) return all;
  return all.filter(r => [r.name, r.teacher, r.room]
    .some(v => String(v == null ? '' : v).toLowerCase().indexOf(q) >= 0));
}

/** 课次详情弹层的学期进度行：复用同一套周次展开 + 调课口径 */
function progressForCourse(course, shifts, totalWeeks, currentWeek) {
  if (!course) return { attended: 0, total: 0, text: '' };
  const sid = Number(course.sessionId || course.courseId || 0) || 0;
  const day = (course.dayOfWeek != null ? course.dayOfWeek : course.day);
  const weeks = applyShifts(sid, day, course.period, expandWeeks(course.weeks, totalWeeks), shifts);
  return progressOf(weeks, currentWeek);
}

module.exports = {
  parseWeeks,
  expandWeeks,
  applyShifts,
  rowKey,
  progressOf,
  aggregateOverview,
  filterOverview,
  progressForCourse
};
