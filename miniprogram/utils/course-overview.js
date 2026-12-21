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
 * 把临时调课落到周次集合（只处理 sessionId 命中的本课次自己的调课）：
 *   OFF              → 删掉该周；
 *   跨周 MOVE        → 从原周挪到合法目标周（toWeek 必须为正整数且 ≠ 原周）；
 *   同周 MOVE        → 只是改了星期/节次，周次不变，原周必须保留。
 * ⚠️ 旧实现两处错：① 同周 MOVE（toWeek 为 null/0）先 delete 原周、又因 tw>0 不成立
 *    不再补回，把该周整周删丢；② 把「别人调课的目标周」按 toDay/toPeriod 命中加到本课次，
 *    实际是别的课跨周补到本格，不该算进本课次的周次（会污染他课）。
 * 与逐周视图（sessionsOfWeek）保持一致，避免「总览有、逐周没有」的假信息（M5）。
 */
function applyShifts(sessionId, day, period, weeks, shifts) {
  const set = {};
  (Array.isArray(weeks) ? weeks : []).forEach(w => { set[w] = 1; });
  (Array.isArray(shifts) ? shifts : []).forEach((sh) => {
    if (!sh) return;
    // 只认本课次自己的调课：别门课的 shift 不得动本行周次（撞号/污染防护）
    if (Number(sh.sessionId) !== Number(sessionId)) return;
    const wk = Number(sh.week);
    if (!Number.isInteger(wk) || wk < 1) return;
    const kind = String(sh.kind || '');
    if (kind === 'OFF') delete set[wk];
    if (kind === 'MOVE') {
      const tw = Number(sh.toWeek);
      // 仅跨周且目标周有效才挪周；同周 MOVE（无目标周/等于原周）保留原周
      if (Number.isInteger(tw) && tw > 0 && tw !== wk) {
        delete set[wk];
        set[tw] = 1;
      }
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
 * viewGroup 缺省 'ALL' 保持兼容；传入时按与页面 _filterByGroup 严格同源的口径过滤：
 *   'ALL' 不过滤；'A'/'B' 留「全体课 + 该组」；'' 只留全体课（无组账号）。
 * 分组字段统一取 groupScope || group || groupTag（sessions 用 group、personal 用 groupTag）。
 */
function aggregateOverview(sessions, personal, shifts, totalWeeks, currentWeek, viewGroup) {
  const g = String(viewGroup == null ? 'ALL' : viewGroup);
  const inGroup = (it) => {
    if (g === 'ALL') return true;
    const gs = String(it.groupScope || it.group || it.groupTag || '');
    if (g === 'A' || g === 'B') return !gs || gs === g;
    return !gs;
  };
  const map = {};
  const add = (src, isPersonal) => {
    (Array.isArray(src) ? src : []).forEach((it) => {
      if (!it) return;
      if (!inGroup(it)) return;  // 按当前分组视图隔离，别组课不进总览
      const name = String(it.name || '').trim();
      if (!name || /打扫|大扫除/.test(name)) return;  // 与逐周视图同口径排除主教室
      const groupScope = it.groupScope || it.group || it.groupTag || '';
      const key = rowKey({ name, teacher: it.teacher, room: it.room, groupScope });
      const sid = Number(it.id || it.sessionId || it.courseId || 0) || 0;
      const day = (it.day != null ? it.day : it.dayOfWeek);
      // 个人选修课不套班级调课：personal_course.id 可能与 course_session.id 撞号，
      // 误吃班级 OFF/MOVE 会把选修周的周次算错；选修只按自身 weeks 展开。
      const weeks = isPersonal
        ? expandWeeks(it.weeks, totalWeeks)
        : applyShifts(sid, day, it.period, expandWeeks(it.weeks, totalWeeks), shifts);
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

/**
 * 展示层筛选：课名 / 教师 / 教室，大小写不敏感；不改原数组。
 * 2026-12-16 方案2：新增第三参 scope（默认 'all' 保持旧二参签名 100% 兼容）：
 *   'all'      全部
 *   'current'  本周有课（复用 aggregateOverview 已算好的 currentOn）
 *   'active'   未结课（attended < total）
 *   'elective' 个人选修（row.personal）
 * 与关键词叠加生效：先按 scope 筛，再按 query 筛。
 */
/** 第四参 nameMatch 可选：页面注入 matchName 支持教师姓名拼音；省略则用纯本地 indexOf，保持本模块零依赖。 */
function filterOverview(rows, query, scope, nameMatch) {
  const all = Array.isArray(rows) ? rows : [];
  const s = String(scope == null ? 'all' : scope);
  let list = all;
  if (s === 'current') list = list.filter(r => !!(r && r.currentOn));
  else if (s === 'active') list = list.filter(r => !!(r) && (Number(r.attended) || 0) < (Number(r.total) || 0));
  else if (s === 'elective') list = list.filter(r => !!(r && r.personal));
  const q = String(query == null ? '' : query).trim().toLowerCase();
  if (!q) return list;
  const match = typeof nameMatch === 'function' ? nameMatch
    : (n, k) => String(n == null ? '' : n).toLowerCase().indexOf(k) >= 0;
  return list.filter(r => [r && r.name, r && r.teacher, r && r.room]
    .some(v => String(v == null ? '' : v).toLowerCase().indexOf(q) >= 0)
    || match(r && r.teacher, q));
}

/** 课次详情弹层的学期进度行：复用同一套周次展开 + 调课口径 */
function progressForCourse(course, shifts, totalWeeks, currentWeek) {
  if (!course) return { attended: 0, total: 0, text: '' };
  const sid = Number(course.sessionId || course.courseId || 0) || 0;
  const day = (course.dayOfWeek != null ? course.dayOfWeek : course.day);
  // 个人选修课同样不套班级调课（id 撞号会误吃 OFF/MOVE），只按自身 weeks 展开
  const weeks = course.personal
    ? expandWeeks(course.weeks, totalWeeks)
    : applyShifts(sid, day, course.period, expandWeeks(course.weeks, totalWeeks), shifts);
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
