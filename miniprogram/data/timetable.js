/**
 * 本地课表数据源（离线）
 * ============================================================
 * 为什么是本地：课表是**一学期不变的静态数据**，却原来每次进课表页都要走一次
 * 云函数 + 数据库查询；一旦云函数/公共模块出任何问题，整页就变成「数据没加载出来」。
 * 现在课表直接写在小程序里，打开就有、断网也有。
 *
 * 数据来自数据库真实课表（2026-09-24 导出）：18 门 course / 25 个 session。
 * 值日生成仍在服务端跑（读库），与这里的课表是同一份数据的两个副本，
 * 若手工改过库里的课表，请同步改本文件的 SESSIONS。
 *
 * 节假日 / 调课：种子数据写在 HOLIDAYS / SHIFTS，管理员在「校历」里的改动
 * 会存到 wx.Storage 覆盖种子值，并尽力同步到数据库（值日生成读库里的那份）。
 */

const TERM_START = '2026-09-14';
const TOTAL_WEEKS = 16;

/**
 * 课表页要**隐藏**的值日保洁课次（kind='CLEAN'）——它们只在值日页 / 手动排班板出现。
 *
 * ⚠️ 这里必须同时覆盖两种名字：周一/三/四/五叫「**打扫410**」，
 *    周二（全校大扫除）叫「**410大扫除**」（2026-10-13 改名，不含「打」字 ⇒ 只写
 *    `/打扫/` 会漏掉它，周二那节保洁就会跑进课程表页，把「课程表不显示保洁」的
 *    既有口径打破）。以后再改保洁课名，改这一处即可。
 */
const CLEAN_NAME_RE = /打扫|大扫除/;

/**
 * 大节数的**兜底值**（2026-10-14）。
 *
 * 🔴 过去全链路把「一天 5 个大节」写死（前端 grid 5 行 / periodChips [1..5] /
 *    upsert 校验 period<=5 / replaceSessions 校验 period<=5 / admin-web 同样）。
 *    现实是 `class.period_time` **每班可配**，后台「配置班级 → 大节时间」能加第 6 行，
 *    但小程序端会把第 6 节课**直接过滤掉看不见**，甚至整批拒收（replaceSessions 的 bad 判定）。
 *    现在改为「节次数跟随本班 period_time」，本常量只做「配置没到位 / 网络失败」时的兜底。
 *
 * 取 10 而不是更大：一天排 10 个大节已远超现实，够用且能挡住脏数据。
 */
const MAX_PERIOD = 10;
/** 兜底节次数 = 5（与历史行为一致，保证配置晚到时页面不塌） */
const DEFAULT_PERIODS = 5;

/** 当前班级已配置的节次数（periodTime 由 class.list 下发，见 setPeriods）；未配置 ⇒ 5 */
let _periodCount = DEFAULT_PERIODS;

/**
 * 设置当前班级的节次数。传入本班 `class.period_time` 数组（class.list 已带该字段）。
 * 取「数组长度」与「最大 period 号」的较大者 ⇒ 管理员写 `1 08:00-09:40\n3 14:00-15:00`
 * 这种跳号配置也能正确显示到第 3 节。
 */
function setPeriods(periodTime) {
  let n = DEFAULT_PERIODS;
  if (Array.isArray(periodTime) && periodTime.length) {
    periodTime.forEach(p => {
      const v = Number(p && p.period);
      if (Number.isInteger(v) && v >= 1 && v <= MAX_PERIOD) n = Math.max(n, v);
    });
    // 数组更长时也认（period 号缺失/非法但行数有效）
    n = Math.max(n, Math.min(periodTime.length, MAX_PERIOD));
  }
  _periodCount = n;
  return _periodCount;
}

/** 当前班级节次数（渲染层网格行数 / 节次选择器都用它） */
const periodCount = () => _periodCount;

const KEY_SESSIONS = 'timetable_sessions_v1';
const KEY_HOLIDAYS = 'timetable_holidays_v1';
const KEY_SHIFTS = 'timetable_shifts_v1';
/** 临时调课（按周生效的课次例外），与服务端 session_shift 表一一对应 */
const KEY_SESS_SHIFTS = 'timetable_sess_shifts_v1';

/* ------------------------------------------------------------------
 * 多班级支持（辅导员/超管切班查看，2026-10）：模块内持有「当前班级」与「当前学期」，
 * 所有读/写本地课表的操作都按当前班级各自的 Storage 键隔离，互不串台。
 * 默认班级 = 3（TIMETABLE_CLASS_ID，原硬编码单班逻辑，向后兼容）；其余班级无种子数据，
 * 首屏由云端 allSessions 拉取后写入各自键，离线也能看。
 * ------------------------------------------------------------------ */
let _classId = 3;
let _termStart = TERM_START;
let _totalWeeks = TOTAL_WEEKS;

/** 当前班级的课表 Storage 键（默认班沿用旧键，兼容既有缓存） */
function classKey(id) {
  return Number(id) === 3 ? KEY_SESSIONS : KEY_SESSIONS + '_' + Number(id);
}
/** 当前班级的种子课次（仅默认班内置，其余班靠云端下发） */
function classSeed(id) {
  return Number(id) === 3 ? SEED_SESSIONS : [];
}
/**
 * 切换当前班级（辅导员/超管切班）。termStart/totalWeeks 为该班的学期配置，
 * 不传则回落默认班的常量（仅默认班需要）。
 */
function setClass(id, termStart, totalWeeks) {
  _classId = Number(id) || 3;
  if (termStart) _termStart = String(termStart);
  if (totalWeeks) _totalWeeks = Number(totalWeeks) || TOTAL_WEEKS;
}
const currentClassId = () => _classId;
const currentTermStart = () => _termStart;
const currentTotalWeeks = () => _totalWeeks;

/* ------------------------------------------------------------------
 * 课次：与库里 session 一一对应
 * id      = session.id（值日表关联用，务必与库一致）
 * cid     = course.id（仅用于配色，同一门课同色）
 * ------------------------------------------------------------------ */
const SEED_SESSIONS = [
  // ── 周一 ──
  { id: 1, cid: 1, name: '形势与政策', teacher: '示例老师01', room: '3号楼208', day: 1, period: 1, group: null, weeks: '6,8,10,12' },
  { id: 2, cid: 2, name: '微课设计与制作', teacher: '示例老师02', room: '3号楼109', day: 1, period: 2, group: 'A', weeks: '' },
  { id: 5, cid: 4, name: '习近平新时代中国特色社会主义思想概论', teacher: '示例老师03', room: '3号楼213', day: 1, period: 3, group: null, weeks: '' },
  { id: 3, cid: 2, name: '微课设计与制作', teacher: '示例老师02', room: '3号楼109', day: 1, period: 4, group: 'B', weeks: '1,2,3,4,5,6,7,8' },
  { id: 4, cid: 3, name: '微课设计与制作', teacher: '示例老师04', room: '3号楼109', day: 1, period: 4, group: 'B', weeks: '9,10,11,12,13,14,15,16' },

  // ── 周二 ──
  { id: 8, cid: 6, name: '小学人工智能教育', teacher: '示例老师05', room: '3号楼110', day: 2, period: 1, group: 'A', weeks: '' },
  { id: 10, cid: 7, name: '小学数学课程与教学论', teacher: '示例老师06', room: '3号楼305', day: 2, period: 2, group: null, weeks: '1,2,3,4' },
  { id: 25, cid: 8, name: '小学数学课程与教学论', teacher: '示例老师06', room: '3号楼112', day: 2, period: 2, group: 'A', weeks: '5,6,7,8,9,10,11,12,13,14,15,16' },
  { id: 22, cid: 17, name: '三笔字', teacher: '示例老师07', room: '3号楼111', day: 2, period: 5, group: 'A', weeks: '' },

  // ── 周三 ──
  { id: 9, cid: 6, name: '小学人工智能教育', teacher: '示例老师05', room: '3号楼110', day: 3, period: 1, group: 'B', weeks: '' },
  { id: 11, cid: 8, name: '小学数学课程与教学论', teacher: '示例老师06', room: '3号楼112', day: 3, period: 2, group: 'B', weeks: '5,6,7,8,9,10,11,12,13,14,15,16' },
  { id: 12, cid: 9, name: '小学生心理健康指导', teacher: '示例老师08', room: '3号楼222', day: 3, period: 3, group: null, weeks: '1,3,5,7,9,11,13,15' },
  { id: 13, cid: 10, name: '小学生心理健康指导', teacher: '示例老师08', room: '3号楼121', day: 3, period: 3, group: 'A', weeks: '2,4,6,8,10,12,14,16' },
  { id: 14, cid: 11, name: '小学生心理健康指导', teacher: '示例老师08', room: '3号楼123', day: 3, period: 4, group: 'B', weeks: '2,4,6,8,10,12,14,16' },
  { id: 15, cid: 12, name: '音乐基础', teacher: '示例老师09', room: '二区302', day: 3, period: 5, group: 'A', weeks: '' },

  // ── 周四 ──
  { id: 18, cid: 14, name: '小学语文课程与教学论', teacher: '示例老师10', room: '一区212', day: 4, period: 1, group: 'A', weeks: '5,6,7,8,9,10,11,12,13,14,15,16' },
  { id: 17, cid: 13, name: '小学语文课程与教学论', teacher: '示例老师10', room: '3号楼303', day: 4, period: 2, group: null, weeks: '1,2,3,4' },
  { id: 19, cid: 14, name: '小学语文课程与教学论', teacher: '示例老师10', room: '一区212', day: 4, period: 2, group: 'B', weeks: '5,6,7,8,9,10,11,12,13,14,15,16' },
  { id: 6, cid: 4, name: '习近平新时代中国特色社会主义思想概论', teacher: '示例老师03', room: '3号楼213', day: 4, period: 3, group: null, weeks: '1,3,5,7,9,11,15' },
  { id: 7, cid: 5, name: '习近平新时代中国特色社会主义思想概论', teacher: '示例老师03', room: '精神谱系馆', day: 4, period: 3, group: null, weeks: '13' },
  { id: 16, cid: 12, name: '音乐基础', teacher: '示例老师09', room: '二区302', day: 4, period: 5, group: 'B', weeks: '' },

  // ── 周五 ──
  { id: 20, cid: 15, name: '小学综合实践活动设计', teacher: '示例老师11', room: '3号楼110', day: 5, period: 1, group: 'A', weeks: '' },
  { id: 23, cid: 17, name: '三笔字', teacher: '示例老师07', room: '3号楼111', day: 5, period: 1, group: 'B', weeks: '' },
  { id: 21, cid: 16, name: '小学综合实践活动设计', teacher: '示例老师11', room: '3号楼113', day: 5, period: 2, group: 'B', weeks: '' },
  { id: 24, cid: 18, name: '儿童文学', teacher: '示例老师12', room: '3号楼205', day: 5, period: 3, group: null, weeks: '' }
];

/** 2026 法定节假日（国办发明电〔2025〕7 号）：OFF=放假，MAKEUP=调休上班 */
const SEED_HOLIDAYS = [
  { date: '2026-09-20', name: '国庆节调休上班', kind: 'MAKEUP' },
  { date: '2026-09-25', name: '中秋节', kind: 'OFF' },
  { date: '2026-09-26', name: '中秋节', kind: 'OFF' },
  { date: '2026-09-27', name: '中秋节', kind: 'OFF' },
  { date: '2026-10-01', name: '国庆节', kind: 'OFF' },
  { date: '2026-10-02', name: '国庆节', kind: 'OFF' },
  { date: '2026-10-03', name: '国庆节', kind: 'OFF' },
  { date: '2026-10-04', name: '国庆节', kind: 'OFF' },
  { date: '2026-10-05', name: '国庆节', kind: 'OFF' },
  { date: '2026-10-06', name: '国庆节', kind: 'OFF' },
  { date: '2026-10-07', name: '国庆节', kind: 'OFF' },
  { date: '2026-10-10', name: '国庆节调休上班', kind: 'MAKEUP' },
  { date: '2027-01-01', name: '元旦', kind: 'OFF' }
];

const SEED_SHIFTS = [];

/* ---------------------------- 日期 / 周次 ---------------------------- */

function pad(n) { return n < 10 ? '0' + n : String(n); }

/** 学期起始日 + 周次 + 星期(1-7) → 'YYYY-MM-DD'（本地时区，不加 UTC 偏移） */
function dateOfWeekDay(termStart, week, weekday) {
  const p = String(termStart || '').split('-');
  if (p.length !== 3) return '';
  const base = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  if (isNaN(base.getTime())) return '';
  base.setDate(base.getDate() + (Number(week) - 1) * 7 + (Number(weekday) - 1));
  return base.getFullYear() + '-' + pad(base.getMonth() + 1) + '-' + pad(base.getDate());
}

/** weeks 为空串 = 每周都上；否则只有在集合里才上 */
/**
 * 周次串是否命中本周。
 *
 * 🔴 必须与后端 `common/week.js parseWeeks` **同口径**：支持逗号分隔（`7,9,11`）
 *    **与区间写法（`6-13`）**。早前这里只做 `split(',') + Number()`，
 *    遇到后台手填的 `6-13` ⇒ `Number('6-13')` = NaN ⇒ 整批周次判否
 *    ⇒ 「书香校园」第 6 周起只在第 6 周出现、其余周全消失（2026-10-14 用户实锤）。
 */
function matchesWeeks(weeks, wk) {
  const s = String(weeks || '').trim();
  if (!s) return true;
  const set = {};
  s.split(',').forEach(part => {
    const seg = String(part).trim();
    if (!seg) return;
    const rng = /^(\d+)\s*-\s*(\d+)$/.exec(seg);
    if (rng) {
      let a = Number(rng[1]), b = Number(rng[2]);
      if (a > b) { const t = a; a = b; b = t; }
      for (let i = a; i <= b; i++) set[i] = 1;
      return;
    }
    const n = Number(seg);
    if (n) set[n] = 1;
  });
  return !!set[Number(wk)];
}

/** 'YYYY-MM-DD' → {y,m,d} 或 null */
function ymdToParts(date) {
  const p = String(date || '').split('-');
  if (p.length !== 3) return null;
  const y = Number(p[0]); const m = Number(p[1]); const d = Number(p[2]);
  if (!y || !m || !d) return null;
  return { y, m, d };
}

/** 星期几（1=周一 … 7=周日），本地时区 */
function dowOfDate(date) {
  const parts = ymdToParts(date);
  if (!parts) return 0;
  const dt = new Date(parts.y, parts.m - 1, parts.d);
  const w = dt.getDay();
  return w === 0 ? 7 : w;
}

/**
 * 某个日期属于第几周（从开学日算，开学前返回 0）。
 * termStartOverride 可选：首页等未进过课表页的场景，传班级 config.termStart 算本周，
 * 避免落到 tt 模块默认的 3 班开学日（跨班开学日不同会算错周次）；缺省仍用模块 _termStart。
 */
function weekOfDate(date, termStartOverride) {
  const parts = ymdToParts(date);
  if (!parts) return 0;
  const baseStr = (typeof termStartOverride === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(termStartOverride))
    ? termStartOverride : _termStart;
  const bp = String(baseStr || '').split('-');
  if (bp.length !== 3) return 0;
  const base = new Date(Number(bp[0]), Number(bp[1]) - 1, Number(bp[2]));
  const dt = new Date(parts.y, parts.m - 1, parts.d);
  const diff = Math.round((dt.getTime() - base.getTime()) / 86400000);
  if (diff < 0) return 0;
  return Math.floor(diff / 7) + 1;
}

/** 'YYYY-MM-DD' → 'MM/DD'（表头 / 角标展示用） */
function mdText(date) {
  const parts = ymdToParts(date);
  if (!parts) return '';
  return pad(parts.m) + '/' + pad(parts.d);
}

/* ---------------------------- 存储读写 ---------------------------- */

function _read(key, fallback) {
  try {
    const v = wx.getStorageSync(key);
    if (Array.isArray(v)) return v;
  } catch (e) { /* 读不到就用种子值 */ }
  return fallback.slice();
}

function _write(key, list) {
  try { wx.setStorageSync(key, list || []); } catch (e) { /* 忽略写入失败 */ }
}

const holidays = () => _read(KEY_HOLIDAYS, SEED_HOLIDAYS);
const shifts = () => _read(KEY_SHIFTS, SEED_SHIFTS);
const saveHolidays = list => _write(KEY_HOLIDAYS, list);
const saveShifts = list => _write(KEY_SHIFTS, list);

/**
 * 一次性清理旧版「本地调课」残留（2026-11-09，1.0.8.27）。
 *
 * 1.0.8.26 之前，临时调课**只写本机**、从不下发（`_syncFromCloud` 那时也不收 sessShifts）。
 * 于是出现一个不对称的死角：服务端把某条调课删掉（或撤销）后，本机那条**永远留着**
 * ⇒ 那节课在这一周被永久藏掉，用户在界面上怎么调都调不回来。
 * 实锤：误把第 11 周「微课设计与制作」设成本周不上，库里的记录已删除，
 *       端上仍看不见 —— 这就是本条迁移要解决的现象。
 *
 * 真源已统一到云端（`allSessions` 随课表下发 sessShifts ⇒ `replaceSessShifts` 全量覆盖），
 * 所以这里**清一次**本地缓存即可：之后每次进课表页都由云端重建，不会再有幽灵调课。
 * 用独立标记键保证只清一次，不会反复抹掉正常调课。
 */
const KEY_SESS_SHIFTS_PURGED = 'timetable_sess_shifts_purged_v1';
function _purgeLegacySessShifts() {
  try {
    if (wx.getStorageSync(KEY_SESS_SHIFTS_PURGED)) return;
    wx.removeStorageSync(KEY_SESS_SHIFTS);
    wx.setStorageSync(KEY_SESS_SHIFTS_PURGED, 1);
  } catch (e) {
    // 清理失败不影响渲染（最坏只是继续用旧缓存），但必须留痕，别做空 catch
    console.error('[timetable] 清理本地调课残留失败', e);
  }
}
_purgeLegacySessShifts();

/* ------------------- 临时调课（按周生效的课次例外） -------------------
 * 存的是一个数组（wx.Storage 读写数组最稳），每项：
 *   { sessionId, week, kind: 'OFF' | 'MOVE', toDay, toPeriod, toWeek, toRoom, note }
 * kind=OFF  → 该课次这一周不上
 * kind=MOVE → 该课次这一周改到 toDay / toPeriod（同周内，不跨周）
 * toRoom（2026-12-17）→ 本周临时教室；NULL=沿用原课表教室（仅换教室时 toDay/toPeriod 为空）
 * 「按天整体调课」（shifts）解决的是「某一天整体挪走」，
 * 这里解决的是「某一节课这一周例外」，两者正交、可叠加。
 * ------------------------------------------------------------------ */
const SEED_SESS_SHIFTS = [];
const sessShifts = () => _read(KEY_SESS_SHIFTS, SEED_SESS_SHIFTS);
const saveSessShifts = list => _write(KEY_SESS_SHIFTS, list);

const shiftKey = (sessionId, week) => Number(sessionId) + '#' + Number(week);

/** 数组 → '<sessionId>#<week>' 索引，方便 O(1) 查 */
function sessShiftMap(list) {
  const map = {};
  (list || sessShifts()).forEach((s) => {
    if (!s) return;
    map[shiftKey(s.sessionId, s.week)] = s;
  });
  return map;
}

/**
 * 一个课次在某一周的「实际落位」——**与云端 common/week.js 的 resolveSlot 同构**。
 * @returns {null|{day,period,shifted,toRoom,roomChanged}} null = 这一周不上；
 *   roomChanged=true 时渲染方应优先显示 toRoom（否则沿用课次原教室）。
 */
function resolveSlot(sessionId, dayOfWeek, period, week, map) {
  const m = map || sessShiftMap();
  const ov = m[shiftKey(sessionId, week)];
  if (ov) {
    if (ov.kind === 'OFF') return null;
    // 跨周调出（2026-11-09）：这节课被补到别的周去了，本周期不上。
    //   只影响源周 —— 目标周查的是另一个 key，该课次在目标周原有的常规课照常。
    if (ov.toWeek && Number(ov.toWeek) !== Number(week)) return null;
    return {
      day: Number(ov.toDay) || Number(dayOfWeek),
      period: Number(ov.toPeriod) || Number(period),
      shifted: true,
      toRoom: ov.toRoom || null,
      roomChanged: !!(ov.toRoom && String(ov.toRoom).trim())
    };
  }
  return {
    day: Number(dayOfWeek), period: Number(period), shifted: false,
    toRoom: null, roomChanged: false
  };
}

/** 写入 / 覆盖若干条临时调课（按 sessionId#week 去重） */
function upsertSessShifts(items) {
  const list = sessShifts().slice();
  (items || []).forEach((it) => {
    if (!it || !it.sessionId || !it.week) return;
    const i = list.findIndex(x => Number(x.sessionId) === Number(it.sessionId)
      && Number(x.week) === Number(it.week));
    const item = {
      sessionId: Number(it.sessionId),
      week: Number(it.week),
      kind: it.kind === 'MOVE' ? 'MOVE' : 'OFF',
      toDay: it.kind === 'MOVE' ? Number(it.toDay) || null : null,
      toPeriod: it.kind === 'MOVE' ? Number(it.toPeriod) || null : null,
      // 跨周调课的目标周（2026-11-09）；空 = 同周
      toWeek: it.kind === 'MOVE' ? (Number(it.toWeek) || null) : null,
      toRoom: it.toRoom ? String(it.toRoom).trim().slice(0, 32) : null,
      note: String(it.note || '')
    };
    if (i >= 0) list[i] = item; else list.push(item);
  });
  _write(KEY_SESS_SHIFTS, list);
  return list;
}

/**
 * 全量替换临时调课（服务端 allSessions 随课表一起下发）。
 * 之前端上只在**本机操作成功后**写本地缓存 ⇒ 换设备 / 重装 / 别的同学登录
 * 都看不到调课，课表与「调课结果」列表会和真实库不一致。云端为准，这里整体覆盖。
 */
function replaceSessShifts(list) {
  const arr = (list || []).map((it) => {
    const kind = it && it.kind === 'MOVE' ? 'MOVE' : 'OFF';
    return {
      sessionId: Number(it && it.sessionId),
      week: Number(it && it.week),
      kind: kind,
      toDay: kind === 'MOVE' ? (Number(it.toDay) || null) : null,
      toPeriod: kind === 'MOVE' ? (Number(it.toPeriod) || null) : null,
      toWeek: kind === 'MOVE' ? (Number(it.toWeek) || null) : null,
      toRoom: (it && it.toRoom) ? String(it.toRoom).trim().slice(0, 32) : null,
      note: String((it && it.note) || '')
    };
  }).filter(x => x.sessionId && x.week);
  _write(KEY_SESS_SHIFTS, arr);
  return arr;
}

/** 删除若干条临时调课；weeks 为空数组表示不限周次 */
function removeSessShifts(sessionIds, weeks) {
  const ids = (sessionIds || []).map(Number);
  const wks = (weeks || []).map(Number);
  const list = sessShifts().filter((x) => {
    if (ids.length && ids.indexOf(Number(x.sessionId)) < 0) return true;
    if (wks.length && wks.indexOf(Number(x.week)) < 0) return true;
    return false;
  });
  _write(KEY_SESS_SHIFTS, list);
  return list;
}

/** 本周的临时调课清单（供「调课结果」列表展示，已带上课程名） */
function sessShiftsOfWeek(wk) {
  const n = Number(wk);
  const byId = {};
  sessions().forEach(s => { byId[Number(s.id)] = s; });
  return sessShifts()
    .filter(x => Number(x.week) === n || (x.toWeek && Number(x.toWeek) === n))
    .map((x) => {
      const s = byId[Number(x.sessionId)] || {};
      const fromWeek = Number(x.week);
      const toWeek = x.toWeek ? Number(x.toWeek) : null;
      const cross = !!(toWeek && toWeek !== fromWeek);
      return {
        sessionId: Number(x.sessionId),
        name: s.name || ('课次 #' + x.sessionId),
        room: fmtRoom(x.toRoom || s.room) || '',
        originRoom: fmtRoom(s.room) || '',
        roomChanged: !!x.toRoom,
        toRoom: x.toRoom || null,
        fromDay: Number(s.day) || 0,
        fromPeriod: Number(s.period) || 0,
        kind: x.kind,
        toDay: x.toDay,
        toPeriod: x.toPeriod,
        toWeek: toWeek,
        fromWeek: fromWeek,
        cross: cross,
        // 'out' = 从本周调走；'in' = 从别的周调到本周；'self' = 同周内改格子 / 本周不上
        side: cross ? (toWeek === n ? 'in' : 'out') : 'self',
        // 撤回时服务端要按「记录所在的那一周」删，所以两侧都指向源周
        undoWeek: fromWeek,
        note: x.note || '',
        week: fromWeek
      };
    })
    .sort((a, b) => (a.fromDay - b.fromDay) || (a.fromPeriod - b.fromPeriod));
}


/**
 * 课次列表：优先读 Storage（管理员改过），否则用内置的种子数据。
 * 种子数据本身就是库里真实课表的一份快照，所以断网/未登录也有完整课表。
 */
/**
 * 课表教室短化（纯展示层，不改数据库 / 不影响值日）：
 * 库里 room 长格式 "3号教学楼109（教育技术与远程互动实验室）" 在课表上只显示 "3号楼109"。
 *   · 3号教学楼 → 3号楼
 *   · 综合实验楼（一区/二区）→ 去掉前缀，只留 "一区 / 二区 + 房号"
 *   · 去掉括号内说明文字（中英文括号都处理）
 */
function fmtRoom(room) {
  if (!room) return room;
  return String(room)
    .replace(/3号教学楼/g, '3号楼')
    .replace(/综合实验楼/g, '')
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/\s+/g, '')
    .trim();
}

const sessions = () => _read(classKey(_classId), classSeed(_classId));

/** 新增 / 更新一条课次（管理员编辑课表后调用，与数据库同步后落本地） */
function upsertSession(item) {
  const list = sessions().slice();
  const i = list.findIndex(s => Number(s.id) === Number(item.id));
  if (i >= 0) list[i] = item; else list.push(item);
  _write(classKey(_classId), list);
  return list;
}

/** 删除一条课次 */
function removeSession(id) {
  const list = sessions().filter(s => Number(s.id) !== Number(id));
  _write(classKey(_classId), list);
  return list;
}

/** 恢复内置课表（清掉本地改动） */
function resetSessions() { _write(classKey(_classId), classSeed(_classId).slice()); }

/**
 * 用服务端下发的课次**整体替换**本地课表（2026-07-07 接真源）。
 *
 * 为什么需要：本地种子是 2026-09-24 的硬编码快照，而真源是 `session` 表
 * （班委发布 / 青果导入）。不刷新就会出现「教室对不上」「班委改了页面不变」。
 * 云端 `course.allSessions` 返回的字段与 SEED_SESSIONS 同构，这里直接落 Storage，
 * 上面的日期 / 放假 / 调课解析逻辑即可原样复用，渲染层一行不用改。
 *
 * ⚠️ 只在「拿到非空列表」时覆盖 —— 网络失败返回空数组时**必须保留本地那份**，
 *    否则一次断网就会把课表清空。
 * @returns {boolean} 是否真的写入成功
 */
function replaceSessions(list) {
  if (!Array.isArray(list) || !list.length) return false;
  // 上限取 MAX_PERIOD（10）而不是写死 5：某些班（如 2601/示例班级B/示例班级A 后面要加的「书香校园」）
  // 可能配到第 6 个大节，写死 5 会让**整批**课次被拒收 ⇒ 课表直接空白。
  const bad = list.some(s => !s || !s.name || !(s.day >= 1 && s.day <= 7) || !(s.period >= 1 && s.period <= MAX_PERIOD));
  if (bad) {
    console.warn('[timetable] replaceSessions 收到不合法课次，已保留本地课表', list);
    return false;
  }
  _write(classKey(_classId), list.map(s => Object.assign({}, s)));
  return true;
}

/**
 * 某周某星期几的实际上课日期。
 * 放假且没有调课 → null（本周这天不上课）
 * 有调课记录 → 返回调课后的日期
 */
function classDateOf(wk, dayOfWeek) {
  const date = dateOfWeekDay(_termStart, wk, dayOfWeek);
  if (!date) return { date: '', shifted: false };
  const sh = shifts().find(s => String(s.from).slice(0, 10) === date);
  if (sh) return { date: String(sh.to).slice(0, 10), shifted: true, originalDate: date };
  const h = holidays().find(x => String(x.date).slice(0, 10) === date);
  if (h && h.kind === 'OFF') return { date: '', shifted: false };
  return { date, shifted: false };
}

/**
 * 某周的课次列表，字段命名沿用服务端 course.listWeek，页面无需改结构。
 * 处理顺序：
 *   ① 过滤上课周次；
 *   ② 套「临时调课」session_shift（OFF→本周不上；MOVE→换到别的格）；
 *   ③ 套「按天整体调课」day_shift（校历级）：
 *        - 调出日：当天的课从原列消失，打「调至 MM/DD」；
 *        - 调入日：把调出日那天的课加进来，打「自 MM/DD 调入」；
 *      两者都只改「显示 / 值日日期」，不删课次本身。
 *   ④ 放假照常显示，仅打「假期」标记（便于长按临时调课）。
 * 每个 (星期, 节次) 可能有多节课（调入 + 原本就有的），所以返回扁平列表，
 * 由页面 _build 按 (dayOfWeek, period) 聚合成「一格多课」。
 */
function sessionsOfWeek(wk) {
  const out = [];
  const map = sessShiftMap();
  const holidayMap = {};
  holidays().forEach(h => { holidayMap[String(h.date).slice(0, 10)] = h; });
  const dayShifts = shifts();

  // ③ 调入：to 日期落在本周的 day_shift → 把 from 那天（from 所在周）的课搬进来
  dayShifts.forEach(sh => {
    const toDate = String(sh.to).slice(0, 10);
    if (weekOfDate(toDate) !== Number(wk)) return;
    const fromDate = String(sh.from).slice(0, 10);
    const fromWk = weekOfDate(fromDate);
    const toDay = dowOfDate(toDate);
    sessions().forEach(s => {
      if (CLEAN_NAME_RE.test(s.name || '')) return; // 课表不显示保洁类课次（打扫410 / 410大扫除）
      if (Number(s.day) !== dowOfDate(fromDate)) return;
      if (!matchesWeeks(s.weeks, fromWk)) return;
      const slot = resolveSlot(s.id, s.day, s.period, fromWk, map);
      if (!slot) return; // from 那天的这节课本来就不上，无需搬入
      out.push({
        sessionId: s.id,
        courseId: s.cid,
        name: s.name,
        teacher: s.teacher,
        room: fmtRoom(slot.roomChanged ? slot.toRoom : s.room),
        originRoom: fmtRoom(s.room),
        roomChanged: !!slot.roomChanged,
        weekRule: 'ALL',
        weeks: s.weeks || '',
        groupScope: s.group || null,
        // 取课次自身的 duty_count（云端 allSessions 已回传）；缺失才回落 2。
        // 写死 2 会让「不排值日」的课在端上显示成 2 人值日（2026-10-14 实踩）。
        dutyCount: (s.dutyCount === 0 || s.dutyCount) ? Number(s.dutyCount) : 2,
        dayOfWeek: toDay,
        period: slot.period,
        note: s.note || '',
        classDate: toDate,
        originalDate: toDate,
        shifted: true,
        shiftKind: 'DAY_IN',
        isHoliday: false,
        holidayName: '',
        movedOut: false,
        movedIn: true,
        shiftToText: '',
        shiftFromText: mdText(fromDate),
        duties: []
      });
    });
  });

  // ① ② ④ 正常课次 + 调出
  sessions().forEach(s => {
    if (CLEAN_NAME_RE.test(s.name || '')) return; // 课表不显示保洁类课次（打扫410 / 410大扫除）
    if (!matchesWeeks(s.weeks, wk)) return;
    const slot = resolveSlot(s.id, s.day, s.period, wk, map);
    if (!slot) return;
    const rawDate = dateOfWeekDay(_termStart, wk, slot.day);
    if (!rawDate) return;
    // 这节课所在日期被「按天调出」了吗？
    const outShift = dayShifts.find(sh => String(sh.from).slice(0, 10) === rawDate);
    const movedOut = !!outShift;
    const shiftToDate = outShift ? String(outShift.to).slice(0, 10) : '';
    const h = holidayMap[rawDate];
    const isHoliday = !!(h && h.kind === 'OFF') && !movedOut;
    out.push({
      sessionId: s.id,
      courseId: s.cid,
      name: s.name,
      teacher: s.teacher,
      room: fmtRoom(slot.roomChanged ? slot.toRoom : s.room),
      originRoom: fmtRoom(s.room),
      roomChanged: !!slot.roomChanged,
      weekRule: 'ALL',
      weeks: s.weeks || '',
      groupScope: s.group || null,
      dutyCount: (s.dutyCount === 0 || s.dutyCount) ? Number(s.dutyCount) : 2,
      dayOfWeek: slot.day,
      period: slot.period,
      note: s.note || '',
      classDate: movedOut ? shiftToDate : rawDate,
      originalDate: rawDate,
      shifted: movedOut || slot.shifted,
      shiftKind: movedOut ? 'DAY_OUT' : (slot.shifted ? 'SESSION' : ''),
      isHoliday: isHoliday,
      holidayName: isHoliday ? h.name : '',
      movedOut: movedOut,
      movedIn: false,
      shiftToText: movedOut ? mdText(shiftToDate) : '',
      shiftFromText: '',
      duties: []
    });
  });

  /* ⑤ 跨周调入（2026-11-09）：某节课被补到本周 —— 这是「多出来的一次」，
   *   该课次在本周的常规课仍由上面 ①② 段正常产生（补课 ≠ 搬家）。
   *   源周那条记录由 resolveSlot 判成「不上」，两侧合起来才是一笔完整调课。 */
  sessShifts().forEach((x) => {
    if (x.kind !== 'MOVE') return;
    const toWk = Number(x.toWeek) || 0;
    if (toWk !== Number(wk)) return;
    if (Number(x.week) === toWk) return;         // 同周调课由 resolveSlot 处理
    const s = sessions().find(y => Number(y.id) === Number(x.sessionId));
    if (!s) return;
    if (CLEAN_NAME_RE.test(s.name || '')) return;
    const day = Number(x.toDay) || Number(s.day);
    const period = Number(x.toPeriod) || Number(s.period);
    const date = dateOfWeekDay(_termStart, wk, day) || '';
    out.push({
      sessionId: s.id,
      courseId: s.cid,
      name: s.name,
      teacher: s.teacher,
      room: fmtRoom(x.toRoom || s.room),
      originRoom: fmtRoom(s.room),
      roomChanged: !!x.toRoom,
      weekRule: 'ALL',
      weeks: s.weeks || '',
      groupScope: s.group || null,
      dutyCount: (s.dutyCount === 0 || s.dutyCount) ? Number(s.dutyCount) : 2,
      dayOfWeek: day,
      period: period,
      note: s.note || '',
      classDate: date,
      originalDate: date,
      shifted: true,
      shiftKind: 'WEEK_IN',
      isHoliday: false,
      holidayName: '',
      movedOut: false,
      movedIn: true,
      shiftToText: '',
      shiftFromText: '第 ' + Number(x.week) + ' 周调入',
      duties: []
    });
  });

  return out;
}

module.exports = {
  TERM_START,
  TOTAL_WEEKS,
  SEED_SESSIONS,
  SEED_HOLIDAYS,
  SEED_SHIFTS,
  SEED_SESS_SHIFTS,
  sessions,
  upsertSession,
  removeSession,
  resetSessions,
  replaceSessions,
  /* 多班级（辅导员/超管切班查看） */
  setClass,
  classId: currentClassId,
  termStart: currentTermStart,
  totalWeeks: currentTotalWeeks,
  /* 节次数跟随本班 period_time（2026-10-14：不再写死 5，支持第 6 节等 45 分钟短课） */
  setPeriods,
  periodCount,
  MAX_PERIOD,
  holidays,
  shifts,
  saveHolidays,
  saveShifts,
  dateOfWeekDay,
  matchesWeeks,
  weekOfDate,
  classDateOf,
  sessionsOfWeek,
  /* 临时调课 */
  shiftKey,
  sessShifts,
  saveSessShifts,
  replaceSessShifts,
  sessShiftMap,
  resolveSlot,
  upsertSessShifts,
  removeSessShifts,
  sessShiftsOfWeek
};
