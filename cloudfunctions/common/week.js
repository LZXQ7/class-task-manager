/**
 * 学期周次 / 日期 / 单双周计算（与端上 utils/format.js 同源，开发文档 附录 A）
 * 全部以「东八区墙钟字符串」为准，避免服务器时区差异。
 */
const DAY_MS = 86400000;
const WEEK_MS = 7 * DAY_MS;

/* ============================================================
 * P1-4：容器内 60s 热缓存 + Stale-If-Error（2026-12-08 性能速赢包）
 * ------------------------------------------------------------
 * 只缓存「几行静态元数据」：班级配置 / 校历 / 演示班集合 / 远程配置。
 * 游标等强一致读必须传 { fresh: true } 直读 DB（schedule / cron-weekly 已接线）。
 * 写配置后调 invalidate(prefix) 立即失效；拿不到 DB 但容器里有旧值时回旧值兜底。
 * ============================================================ */
const MEMO_TTL = 60 * 1000;
const _memo = new Map();

function memo(key, loader, opt) {
  opt = opt || {};
  const hit = _memo.get(key);
  const now = Date.now();
  if (opt.fresh !== true && hit && now - hit.t < MEMO_TTL) return Promise.resolve(hit.v);
  return Promise.resolve().then(loader).then((v) => {
    _memo.set(key, { t: Date.now(), v });
    return v;
  }, (e) => {
    // Stale-If-Error：DB 瞬断回旧缓存；fresh:true（游标/强一致读）绝不回退陈旧值。
    if (hit && opt.fresh !== true) return hit.v;
    throw e;
  });
}

function invalidate(prefix) {
  if (!prefix) { _memo.clear(); return; }
  const ks = Array.from(_memo.keys());
  ks.forEach((k) => { if (String(k).indexOf(prefix) === 0) _memo.delete(k); });
}

function fmtDate(d) {
  return new Date(d.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

function stampOf(ms) {
  return new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
}

function nowStamp() {
  return stampOf(Date.now());
}

function addMinutes(min) {
  return stampOf(Date.now() + min * 60000);
}

function todayStr() {
  return fmtDate(new Date());
}

function nowHHmm() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(11, 16);
}

function toDate(dateStr) {
  return new Date(dateStr + 'T00:00:00+08:00');
}

/** 学期周次（1 起）；termStart: 'YYYY-MM-DD' */
function getWeek(termStart, dateStr) {
  const diff = toDate(dateStr).getTime() - toDate(termStart).getTime();
  return Math.floor(diff / WEEK_MS) + 1;
}

/** 某周某星期几对应的日期 */
function getDateOfWeekDay(termStart, week, dayOfWeek) {
  const ms = toDate(termStart).getTime() + ((week - 1) * 7 + (dayOfWeek - 1)) * DAY_MS;
  return fmtDate(new Date(ms));
}

/** 周一日期 */
function weekStart(termStart, week) {
  return getDateOfWeekDay(termStart, week, 1);
}

/**
 * 1=周一 ... 7=周日。
 *
 * 必须按「东八区墙钟」取星期：直接在日期分量上做 Date.UTC 再读 getUTCDay。
 * 不能写成 toDate(dateStr).getUTCDay()——toDate 会加上 +08:00 位移，
 * UTC 时刻落到**前一天**，星期就会整体差一天（曾导致首页「今日课次」
 * 查错 day_of_week、导出 CSV 的「星期」列也差一天）。
 */
function weekdayOf(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr == null ? '' : dateStr));
  if (!m) return 1;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const w = d.getUTCDay();
  return w === 0 ? 7 : w;
}

function matchesWeekRule(rule, week) {
  if (rule === 'ODD') return week % 2 === 1;
  if (rule === 'EVEN') return week % 2 === 0;
  return true;
}

/**
 * weeks 串是否「未指定」。
 *
 * 🔴 必须把「未指定」与「指定了但一个合法周次都没有」**严格区分** —— 两者语义完全相反：
 *   · 未指定（null / undefined / 空串 / 纯空白）⇒ **每周都上**
 *     （存量课大量依赖这个语义：weeks 写空 + week_rule='ALL' 就是每周上）
 *   · 指定了但全是非法值（如 '99'，超出 1..53）⇒ **哪一周都不上**
 *
 * 早先这里只判 `weeks === ''`，而 matchesWeeks 用 `if (!arr.length)` 判断「未指定」。
 * 于是 `weeks='99'` 被 parseWeeks 的 1..53 过滤器滤成 `[]` ⇒ 走进「未指定」分支
 * ⇒ 判成**每一周都上**，与「隐藏这批课次」的意图**正好相反**。
 * 线上后果：`session` 表里 8 行用 `weeks='99'` 标记为隐藏的 A 组课，
 * 在首页「今日课次」和值日页排班各多冒出一节课（还牵连 10 行值日挂在不存在的课上）。
 */
function isWeeksBlank(weeks) {
  if (weeks === null || weeks === undefined) return true;
  return String(weeks).trim() === '';
}

/** 将逗号分隔的周次串解析为去重后的升序数字数组（未指定 / 全非法 → 空数组） */
function parseWeeks(weeks) {
  if (isWeeksBlank(weeks)) return [];
  // 🔴 必须支持**区间写法**「6-13」（2026-10-14 用户实踩）：
  //   后台「添加课次」的具体周次输入框允许直接写 `6-13`，而 parseInt('6-13') 只取到 **6**
  //   ⇒ 7~13 周被静默丢弃 ⇒ 那些周课表上看不到这节课（用户以为"没保存成功"）。
  //   课表导入器的 normalizeWeeks 一直支持区间，只有这条链路没做归一化，两端口径必须一致。
  const out = [];
  String(weeks).split(',').forEach(part => {
    const s = String(part).trim();
    if (!s) return;
    const rng = /^(\d+)\s*-\s*(\d+)$/.exec(s);
    if (rng) {
      let a = Number(rng[1]), b = Number(rng[2]);
      if (a > b) { const t = a; a = b; b = t; }      // 容错：写成 13-6 也按区间处理
      for (let i = a; i <= b; i++) out.push(i);
    } else {
      out.push(parseInt(s, 10));
    }
  });
  const arr = out.filter(n => Number.isInteger(n) && n >= 1 && n <= 53);
  return Array.from(new Set(arr)).sort((a, b) => a - b);
}

/**
 * 课次是否在本周生效。兼容旧 week_rule。
 *   · weeks 未指定 → 看 week_rule（ALL 每周上 / ODD 奇数周 / EVEN 偶数周）
 *   · weeks 有合法周次 → 命中集合才上
 *   · weeks 非空但全非法 → **永不上**（不再回落成「每周都上」）
 */
function matchesWeeks(weeks, week, weekRule) {
  if (isWeeksBlank(weeks)) return matchesWeekRule(weekRule, week);
  const arr = parseWeeks(weeks);
  if (!arr.length) return false;
  return arr.indexOf(week) >= 0;
}

function currentWeek(cfg) {
  const w = getWeek(cfg.term_start, todayStr());
  return Math.min(Math.max(w, 1), cfg.total_weeks);
}

/**
 * 读班级配置（含大节时间）。
 * 多班级（§43）：优先读 `class` 表按 classId 取；id=1 且 class 表缺行时回退 class_config 兜底。
 * @param {object} pool
 * @param {number} [classId] 班级 id，默认 1（存量数据迁移后 class_id 均为 1）
 */
async function loadConfigRaw(pool, cid) {
  let c = null;
  const [rows] = await pool.query('SELECT * FROM `class` WHERE id = ?', [cid]);
  if (rows.length) c = rows[0];
  if (!c && cid === 1) {
    const [legacy] = await pool.query('SELECT * FROM class_config WHERE id = 1');
    if (legacy.length) c = legacy[0];
  }
  if (!c) throw new Error('班级配置未初始化（class_id=' + cid + '）');
  let periodTime = [];
  try {
    periodTime = typeof c.period_time === 'string' ? JSON.parse(c.period_time) : c.period_time || [];
  } catch (e) { periodTime = []; }
  return {
    classId: cid,
    name: c.name,
    termStart: fmtDate(new Date(c.term_start)),
    totalWeeks: c.total_weeks,
    joinToken: c.join_token,
    inviteCode: c.invite_code,
    // 绑定入口开关（防爆破：24h 累计失败过多自动关闭，超管可手动开回）
    bindOpen: c.bind_open !== 0,
    isActive: c.is_active !== 0,
    periodTime,
    /* 值日轮转游标（2026-10-07 新增）：「A 组本轮已排到哪个序号 / B 组本轮已排到哪个序号」。
     * 权威存储是 class.round_cursor_a / round_cursor_b，SELECT * 顺带读出来，不额外查库。
     * 缺失（旧库未加列 / NULL）时按 0 处理 = 本轮还没开始，从最小序号排起。 */
    cursorA: Number(c.round_cursor_a) || 0,
    cursorB: Number(c.round_cursor_b) || 0
  };
}

/** P1-4：带 60s 热缓存的读班级配置；{ fresh: true } 直读 DB（游标场景） */
function getConfig(pool, classId, opt) {
  const cid = Number(classId) || 1;
  return memo('cfg:' + cid, () => loadConfigRaw(pool, cid), opt);
}

function periodMap(config) {
  const map = {};
  (config.periodTime || []).forEach(p => { map[p.period] = p; });
  return map;
}

/**
 * 本班**大节数**（2026-10-14 新增）。
 *
 * 🔴 过去全链路把「一天 5 个大节」写死（upsert 校验 period<=5 / 前端网格 5 行 /
 *    节次选择器 [1..5] / replaceSessions 校验 <=5），于是 `class.period_time`
 *    虽然**每班可配**、后台也能加第 6 行，小程序端却把第 6 节课直接过滤掉看不见，
 *    甚至整批课次被 replaceSessions 判为非法而拒收（课表空白）。
 *    现改为节次数一律跟随本班配置。
 *
 * 取「数组长度」与「最大 period 号」的较大者 ⇒ 跳号配置（如只写 1、3）也能正确显示到第 3 节；
 * 配置缺失/为空 ⇒ 兜底 5（与历史行为一致，保证配置晚到时页面不塌）。
 */
const DEFAULT_PERIOD_COUNT = 5;
const MAX_PERIOD_COUNT = 10;   // 上限：挡脏数据（一天排 10 大节已远超现实）

function periodCount(config) {
  // ⚠️ period_time 在库里是 JSON **字符串**（mysql2 对 JSON 列也返回字符串），
  //   getConfig 会先 parse 好，但 admin-web 的 classPeriodCfg 等直读场景拿到的仍是字符串。
  //   这里必须自己兜住解析，否则字符串会被当成「非数组」⇒ 无声兜底成 5（2026-10-14 实踩：
  //   用户配了 7 个大节，后台却按 5 校验，编辑第 6/7 节时报「大节应为 1-5」）。
  let arr = (config && (config.periodTime || config.period_time)) || [];
  if (typeof arr === 'string') {
    try { arr = JSON.parse(arr); } catch (e) { arr = []; }
  }
  let n = DEFAULT_PERIOD_COUNT;
  if (Array.isArray(arr) && arr.length) {
    arr.forEach(p => {
      const v = Number(p && p.period);
      if (Number.isInteger(v) && v >= 1 && v <= MAX_PERIOD_COUNT) n = Math.max(n, v);
    });
    n = Math.max(n, Math.min(arr.length, MAX_PERIOD_COUNT));
  }
  return n;
}

/* ============================================================
 * 校历：节假日 / 调休 / 调课（按天整体调课）
 * ============================================================ */

/** DATE 列在 dateStrings=true 下已是 'YYYY-MM-DD'，这里做一次兜底归一 */
function dateStr(v) {
  if (!v) return '';
  if (typeof v === 'string') return v.slice(0, 10);
  return fmtDate(new Date(v));
}

/**
 * 载入校历。
 * holiday.kind: OFF=放假不上课；MAKEUP=调休上班（周末补课日）
 * day_shift: 把 from_date 当天的课整体挪到 to_date 上
 * 表不存在时降级为空校历（不阻断主流程）
 */
async function loadCalendarRaw(pool) {
  let holidays = [];
  let shifts = [];
  try {
    const [h] = await pool.query('SELECT holiday_date, name, kind FROM holiday ORDER BY holiday_date');
    holidays = h.map(r => ({ date: dateStr(r.holiday_date), name: r.name, kind: r.kind }));
  } catch (e) { /* holiday 表未建：忽略 */ }
  try {
    const [s] = await pool.query('SELECT id, week, from_date, to_date, note FROM day_shift ORDER BY from_date');
    shifts = s.map(r => ({
      id: r.id,
      week: r.week,
      from: dateStr(r.from_date),
      to: dateStr(r.to_date),
      note: r.note || ''
    }));
  } catch (e) { /* day_shift 表未建：忽略 */ }
  const off = new Set(holidays.filter(x => x.kind === 'OFF').map(x => x.date));
  const makeup = new Set(holidays.filter(x => x.kind === 'MAKEUP').map(x => x.date));
  const shiftFrom = {};
  shifts.forEach(s => { shiftFrom[s.from] = s.to; });
  return { holidays, shifts, off, makeup, shiftFrom };
}

/** P1-4：带 60s 热缓存的校历读取；{ fresh: true } 直读 DB */
function loadCalendar(pool, opt) {
  return memo('calendar', () => loadCalendarRaw(pool), opt);
}

/* ============================================================
 * 名册序号：全项目唯一的「序号」定义
 * 000000000301 → 1，000000000311 → 11；非数字/空 → 0
 * 取值天然等于 A/B 分组（奇=A、偶=B）
 * ============================================================ */
function seqOf(studentNo) {
  const s = String(studentNo == null ? '' : studentNo).replace(/\D/g, '');
  if (!s) return 0;
  const n = parseInt(s.slice(-2), 10);
  return isNaN(n) ? 0 : n;
}

/**
 * 某周某星期几课次的「实际上课日期」。
 * 返回 null 表示当天放假不上课；有调课记录时返回调课后的日期。
 */
function classDateOf(cfg, wk, dayOfWeek, cal) {
  const base = getDateOfWeekDay(cfg.termStart, wk, dayOfWeek);
  const c = cal || { off: new Set(), shiftFrom: {} };
  if (c.shiftFrom && c.shiftFrom[base]) return c.shiftFrom[base];
  if (c.off && c.off.has(base)) return null;
  return base;
}

/**
 * 值日展示态推导（1.0.4.4 状态机；2026-10-14 改翻转口径）：库内 PENDING + 时间窗 → ONGOING / DONE / EXPIRED
 * - 库内 status 非 PENDING（DONE/LEAVE/SWAPPED_OUT/EXPIRED）→ 原样返回（DB 写入为准）
 * - 过期日期 → EXPIRED（已结束）；未来日期 → PENDING（待值日）
 * - 今天：
 *   · 课次（COURSE）：课中时间窗内 = 进行中；**下课 10 分钟宽限**（值日生下课后打扫）后
 *     → DONE（已值日）
 *   · 保洁（CLEAN）：18:00 前 = 待值日；18:00 起 = 已值日（对应「18点前打扫完」口径）
 * 纯派生，不回写 DB（游标 / 统计口径以 duty 表行数为准，不受影响）。
 *
 * 🔴 历史口径（勿回退）：翻转点曾是「下一节课开始」（flipTimeOf），导致下午无课时
 *    上午的课到 21:00 还是「进行中」；用户口径 = 下课 10 分钟即已值日。
 */
function effectiveStatus(duty, periods) {
  if (duty.status !== 'PENDING') return duty.status;
  const dateStr = typeof duty.class_date === 'string' ? duty.class_date.slice(0, 10) : duty.class_date;
  const today = todayStr();
  if (dateStr < today) return 'EXPIRED';
  if (dateStr > today) return 'PENDING';
  // 今天
  const now = nowHHmm();
  if (duty.kind === 'CLEAN') {
    return now >= '18:00' ? 'DONE' : 'PENDING';
  }
  const p = periods[duty.period] || { start: '00:00', end: '23:59' };
  if (now < p.start) return 'PENDING';
  if (now <= p.end) return 'ONGOING'; // 课中
  // 已过下课时刻：10 分钟打扫宽限，过后翻「已值日」
  return now >= addHHmm(p.end, 10) ? 'DONE' : 'ONGOING';
}

/** 'HH:mm' + minutes，跨天取模回绕（'23:59' + 10 → '00:09'）；非法串兜底 '23:59' */
function addHHmm(hhmm, minutes) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm == null ? '' : hhmm));
  if (!m) return '23:59';
  let total = Number(m[1]) * 60 + Number(m[2]) + Number(minutes || 0);
  total = ((total % 1440) + 1440) % 1440;
  const h = Math.floor(total / 60);
  const mm = total % 60;
  return ('0' + h).slice(-2) + ':' + ('0' + mm).slice(-2);
}

/* ============================================================
 * 临时调课（session_shift）：按周生效的课次覆盖
 * ------------------------------------------------------------
 * 为什么单独一张表：用「改 session.weeks」表达「本周不上」会改掉整学期的课表计划，
 * 而且不可逆；这里存**那一周**的例外，原始课表一行不动，随时可撤销。
 *   kind=OFF  → 该课次本周不上
 *   kind=MOVE → 该课次本周改到 to_day / to_period（同周内，不跨周）
 *   to_room（2026-12-17）→ 本周临时教室；NULL = 沿用原课表教室（不动整学期教室）。
 *     仅换教室时 to_day / to_period 均为 NULL，时间不变、不挪值日、不误报撞车。
 * ⚠️ 端上 `miniprogram/data/timetable.js` 有一份同构的本地实现，改这里必须同步改那边。
 * ============================================================ */

const shiftKey = (sessionId, week) => Number(sessionId) + '#' + Number(week);

/**
 * 载入临时调课。表不存在时降级为「没有任何临时调课」（不阻断主流程，与其他校历表一致）。
 * 多班级（§43）：session_shift 已加 class_id；传 classId 则按班级过滤，缺省则取全部（兼容存量单班）。
 * @param {object} pool
 * @param {number} [classId] 班级 id，缺省不按班级过滤
 * @returns {Object} map: '<sessionId>#<week>' → { kind, toDay, toPeriod, note }
 */
async function loadSessionShifts(pool, classId) {
  const map = {};
  const put = (r) => {
    map[shiftKey(r.session_id, r.week)] = {
      sessionId: Number(r.session_id),
      fromWeek: Number(r.week),
      kind: r.kind,
      toDay: r.to_day === null ? null : Number(r.to_day),
      toPeriod: r.to_period === null ? null : Number(r.to_period),
      // to_week（2026-11-09 跨周调课）：目标周次；NULL = 同周调课（旧行为）。
      toWeek: (r.to_week === null || r.to_week === undefined) ? null : Number(r.to_week),
      // to_room（2026-12-17 按周临时换教室）：本周临时教室；NULL = 沿用原教室。
      // 老库未加列时 r.to_room === undefined → null，行为与升级前完全一致。
      toRoom: (r.to_room === null || r.to_room === undefined || r.to_room === '')
        ? null : String(r.to_room),
      note: r.note || ''
    };
  };
  const readRows = async (cols) => {
    let sql = 'SELECT ' + cols + ' FROM session_shift';
    const args = [];
    if (classId) { sql += ' WHERE class_id = ?'; args.push(classId); }
    const [rows] = await pool.query(sql, args);
    return rows;
  };
  // 三档降级：最新列（含 to_room）→ 仅 to_week → 两者都没有（升级前老库）。
  // 任何一档失败只因「列不存在」，前一档的全部数据按下一档重读，绝不丢调课记录。
  const COLS_ROOM = 'session_id, week, kind, to_day, to_period, to_week, to_room, note';
  const COLS_WEEK = 'session_id, week, kind, to_day, to_period, to_week, note';
  const COLS_OLD = 'session_id, week, kind, to_day, to_period, note';
  try {
    (await readRows(COLS_ROOM)).forEach(put);
  } catch (e) {
    // 老库还没执行 migrate-shift-room（无 to_room 列）→ 退回不含 to_room 的查询。
    try {
      (await readRows(COLS_WEEK)).forEach(put);
    } catch (e2) {
      // 老库连 to_week 都没有（未执行 migrate-shift-toweek）→ 全部按同周调课解释。
      try { (await readRows(COLS_OLD)).forEach(put); } catch (e3) { /* 表未建：当作没有临时调课 */ }
    }
  }
  return map;
}

/**
 * 一个课次在某一周的「实际落位」——**全项目唯一的解释器**。
 * @returns {null|{day:number, period:number, shifted:boolean, toRoom:string|null, roomChanged:boolean}}
 *   null = 这周不上；roomChanged=true 时消费端应优先显示 toRoom（否则沿用课次原教室）。
 */
function resolveSlot(sessionId, dayOfWeek, period, week, shifts) {
  const ov = shifts && shifts[shiftKey(sessionId, week)];
  if (ov) {
    if (ov.kind === 'OFF') return null;
    // 跨周调出（2026-11-09）：这节课被排到 toWeek 那一周去了 ⇒ 本周期不上。
    //   注意只影响**源周**：目标周查的是 shiftKey(sid, toWeek)，与这条记录的 key 不同，
    //   所以该课次在目标周原有的常规课上不受影响（补课是「多一次」，不是「换过去」）。
    if (ov.toWeek && Number(ov.toWeek) !== Number(week)) return null;
    return {
      day: ov.toDay || Number(dayOfWeek),
      period: ov.toPeriod || Number(period),
      shifted: true,
      // 临时教室（2026-12-17）：仅换教室时 toDay/toPeriod 为 NULL，落位时间不变。
      toRoom: ov.toRoom || null,
      roomChanged: !!(ov.toRoom && String(ov.toRoom).trim())
    };
  }
  return {
    day: Number(dayOfWeek), period: Number(period), shifted: false,
    toRoom: null, roomChanged: false
  };
}

/**
 * 某一周「从别的周补过来」的课次（跨周调课的调入侧）。
 * 与 resolveSlot 分工：resolveSlot 管「这节课本周在不在 / 挪到哪个格子」，
 * 本函数管「本周凭空多出来的一次课」—— 它不属于该课次本周的常规落位，
 * 必须由渲染方（课表、今日课程、撞车预检）显式追加，否则用户看不到补课。
 * @returns {Array<{sessionId,fromWeek,toWeek,toDay,toPeriod,toRoom,note,kind}>}
 */
function incomingOf(shifts, week) {
  const wk = Number(week);
  const out = [];
  if (!shifts || !wk) return out;
  Object.keys(shifts).forEach((k) => {
    const ov = shifts[k];
    if (!ov || ov.kind !== 'MOVE') return;
    if (!ov.toWeek || Number(ov.toWeek) !== wk) return;
    if (Number(ov.fromWeek) === wk) return;   // 同周调课由 resolveSlot 负责
    out.push(ov);
  });
  return out.sort((a, b) => (Number(a.toDay) - Number(b.toDay))
    || (Number(a.toPeriod) - Number(b.toPeriod))
    || (Number(a.sessionId) - Number(b.sessionId)));
}

/**
 * 值日行的「展示落位」（2026-11-11 跨周调课值日随课搬移）。
 * ------------------------------------------------------------
 * `duty` 表不存星期 / 节次，读取时靠 resolveSlot 从 session + session_shift 解析。
 * 但跨周 MOVE 时值日行会连 `week` / `class_date` 一起搬到目标周，而
 * session_shift 的 key 仍是 `sid#源周` ⇒ resolveSlot(sid, …, 目标周) 查不到，
 * 会退回课次原本的星期 / 节次（用户例子里节次都是第 4 节看不出来，改到第 2 节就露馅）。
 *
 * 这里用「该行实际日期的星期」去匹配本周的跨周补课记录：命中就用补课的
 * toDay / toPeriod 覆盖；没命中完全走 resolveSlot（旧行为零变化）。
 * ⚠️ 只给 **duty 读取端** 用，课表渲染方继续用 resolveSlot / incomingOf，
 *    否则会把「补课是多一次、目标周常规课不受影响」的语义改坏。
 * @param {object} d duty 行（需含 session_id / day_of_week / period / class_date）
 * @param {object} shifts week.loadSessionShifts() 的结果
 * @param {number} wk 该 duty 行**自己**的周次（不是当前周！）
 * @param {object} [cfg] 可选 class 配置；与 cal 同时传入时按 classDateOf 匹配调休后真实日期
 * @param {object} [cal] 可选 week.loadCalendar() 结果；缺失时回落旧 actualDow 口径（向后兼容）
 */
function dutySlotOf(d, shifts, wk, cfg, cal) {
  const base = resolveSlot(d.session_id, d.day_of_week, d.period, wk, shifts);
  const date = String(d.class_date || '').slice(0, 10);
  const actualDow = weekdayOf(date);
  // 2026-12-31：与写入侧 common/schedule-core.js manualSlotOf 同源——法定节假日调休周
  // （cal.shiftFrom，如周三 10-07 调休至周六 10-10）叠加跨周调入到周三的补课时，
  // duty 行 class_date 的 weekdayOf=6 与课表 toDay=3 恒不等，按 actualDow 匹配必失配；
  // 传入 cfg && cal 时改按 classDateOf(cfg, wk, toDay, cal) === date 匹配真实上课日期。
  // 未传 cfg/cal 时保持旧 actualDow 回落，兼容旧调用与既有门禁三参回放。
  const inc = incomingOf(shifts, wk).find(o => {
    if (Number(o.sessionId) !== Number(d.session_id)) return false;
    if (cfg && cal) {
      return !!date && classDateOf(cfg, wk, Number(o.toDay) || Number(d.day_of_week), cal) === date;
    }
    return Number(o.toDay) === Number(actualDow);
  });
  // 2026-12-31：先按 actualDow 匹配本周跨周调入，命中即返回补课落位（含临时教室）。
  // 旧实现先 `if (!base) return null`，当本周原课 OFF / 调出（resolveSlot 为 null）
  // 但另有别的周同一课次跨周调入到本周时，会把这条补课值日行的展示落位直接丢弃，
  // 值日页错退回原星期 / 节次。调入侧命中优先于源周 resolveSlot，未命中才走 resolveSlot。
  if (inc) {
    const b = base || {};
    return {
      day: Number(inc.toDay) || b.day || Number(d.day_of_week),
      period: Number(inc.toPeriod) || b.period || Number(d.period),
      shifted: true,
      // 跨周补课的临时教室（2026-12-17）：调入侧例外优先，源周例外兜底。
      toRoom: inc.toRoom || b.toRoom || null,
      roomChanged: !!(inc.toRoom || b.roomChanged)
    };
  }
  return base;
}

/* ============================================================
 * P1-6：换班申请「读时过期」统一判据（2026-12-08）
 * ------------------------------------------------------------
 * 口径：只有 PENDING_PEER 且 expire_at < 当前东八区墙钟才算超时；
 * 与 SQL `status='PENDING_PEER' AND expire_at < NOW()` 完全同义（全库东八区）。
 * 所有读取/操作入口共用这一份谓词，避免各处各写一套（M1）。
 * ⚠️ 放在 matchesWeeks 之后：check-weeks-semantics 的 C5 变异取「首个 return false;」
 *    作锚点，前置新函数会打偏它（门禁锚点唯一性，M2）。
 * ============================================================ */
function isSwapExpired(row, nowStampStr) {
  if (!row || row.status !== 'PENDING_PEER' || !row.expire_at) return false;
  const exp = String(row.expire_at).slice(0, 19).replace('T', ' ');
  const now = nowStampStr || nowStamp();
  return exp < now;
}

module.exports = {
  fmtDate, stampOf, nowStamp, addMinutes, todayStr, nowHHmm,
  getWeek, getDateOfWeekDay, weekStart, weekdayOf,
  matchesWeekRule, matchesWeeks, parseWeeks, isWeeksBlank, currentWeek, getConfig, periodMap, periodCount, effectiveStatus,
  dateStr, loadCalendar, classDateOf,
  seqOf,
  shiftKey, loadSessionShifts, resolveSlot, incomingOf, dutySlotOf,
  memo, invalidate, MEMO_TTL, isSwapExpired
};
