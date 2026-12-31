/**
 * 云函数：cron-weekly —— 定时任务（开发文档 8.2 #10）
 * 触发器（CloudBase 7 段 cron，部署时经 API 创建，**整体覆盖语义，须一次传齐全部**）：
 *   weekly    周日 20:00  生成下周草稿（幂等）
 *   daily     每日 06:00  过期扫描（昨日未确认 → EXPIRED）
 *   hourly    每小时      换班申请超时撤销 / AUDITING 超 24h 未回调 → BLOCKED
 *   remind    每日 21:00  次日值日订阅提醒（当晚预告：明天有你的值日）
 *   remindAM  每日 07:00  当日值日订阅提醒（当天早上：今天有你的值日）★ v0.7.15 新增
 *
 * ⚠️ 提醒为什么要两条（2026-09-26 用户需求②）：
 *   21:00 那条是「预告」，学生可能已经睡了或没看手机；早上 7:00 那条是「临场」，
 *   出门前能看到具体第几节、哪个教室。两条共用 `remindDuty()`，只在「日期」与
 *   「今天/明天」用词上不同 —— 文案与字段拼装必须同源，禁止再抄第二份。
 * ⚠️ 一次性订阅额度：「同意一次 = 1 条」。**一天两条 = 每人每天要 2 条额度**，
 *   所以前端「开启微信提醒」入口要引导学生多点几次累积额度（见 utils/subscribe.js）。
 */
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

/* Stage 4C 本地回退：无 ./common 时解析上级唯一真源 ../common（云端物化 ./common 时不触发） */
try { const _f = require('fs'), _p = require('path'), _M = require('module'), _rc = _p.resolve(__dirname, '..', 'common'); if (!_f.existsSync(_p.join(__dirname, 'common')) && _f.existsSync(_rc) && !_M._lzxqCommonHooked) { const _o = _M._resolveFilename; _M._resolveFilename = function (r, pt, im, op) { try { return _o.call(this, r, pt, im, op); } catch (er) { if (pt && pt.filename) { if (/^\.{1,2}\/common\//.test(r)) { const m = _p.resolve(_p.dirname(pt.filename), r).replace(/\\/g, '/').match(/\/cloudfunctions\/[^/]+\/common\/(.+)$/); if (m) return _o.call(this, _p.join(_rc, m[1]), pt, im, op); } if (!r.startsWith('.') && !_p.isAbsolute(r) && pt.filename.replace(/\\/g, '/').includes('/cloudfunctions/common/')) { for (let p = pt.parent; p; p = p.parent) { try { return _o.call(this, r, p, im, op); } catch (_e2) { void _e2; } } } } throw er; } }; _M._lzxqCommonHooked = true; } } catch (_e) { void _e; }
const { getPool } = require('./common/db');
const week = require('./common/week');
// 轮转取人内核：与 schedule 的「一键生成」共用同一份实现（禁止再写第二套算法）
const {
  pickBySeq, buildState, loadDayBlocks, incomingDutyPlan, loadCursors, toSeqSet,
  loadWeekCursors, saveWeekCursors, syncGlobalCursors,
  resolveNeed, loadSlots, slotOf
} = require('./common/schedule-core');
/* 测试账号唯一真源（见 common/test-account.js）：
 * 自动排班的轮转名册**必须**过滤测试账号 —— 每周 cron 是无人值守的，
 * 一旦把测试账号排进课次，超管手动排班的「测试账号只在手动时存在」这个前提就破了。 */
const { NOT_TEST } = require('./common/test-account');
/* 系统事件通知写入助手：与 common/system-notice.js 单一真源，禁止在此另写一份
 * notice_msg + notice_msg_target 双记录逻辑（M1 同源漏改）。 */
const systemNotice = require('./common/system-notice');

const DAY_MS = 86400000;
const DAY_TEXT = ['一', '二', '三', '四', '五', '六', '日'];

/**
 * 每周自动生成（weekly 触发器，周日 20:00 生成下周草稿）。
 *
 * ⚠️ 取人必须与超管手动「一键生成」完全同源 —— `common/schedule-core.js` 的 rotationPick。
 * 旧版这里自己写了一套「按 duty_count 排序 + `Math.random()` 打破平局」的算法，有两个致命问题：
 *   ① 不可复现：同一份数据每次跑出来的人不一样；
 *   ② **会把同一个人排进多个课次** —— duty_count 相同的一批人被随机打散到不同的天，
 *      于是同一个人周一、周三各值一次（2026-09-24 用户报的「一键生成会重复安排」）。
 * 另外旧版直接用 `getDateOfWeekDay` 算日期，不看校历、不看临时调课，
 * 会自动给中秋节 / 国庆当天排值日，也不认「这周这节课不上」。这些现在都补齐了。
 */
/* ---------------- 排班岗位槽（2026-10-28） ----------------
 * ⚠️ loadSlots / slotOf 已收口到 common/schedule-core.js（与 schedule 云函数共用，
 *    单一真源，2026-10-30 起改一处自动两处生效）。槽位表为空 ⇒ 返回空数组 ⇒
 *    generateWeek 完全走原逻辑，现有班级零影响。
 */

async function generateWeek(pool, wk, classId) {
  const cfg = await week.getConfig(pool, classId, { fresh: true });
  if (wk > cfg.totalWeeks) return { skipped: true, reason: 'week overflow' };
  const [rulesRows] = await pool.query('SELECT * FROM schedule_rules WHERE class_id = ? ORDER BY id LIMIT 1', [classId]);
  const rules = rulesRows[0] || {};
  const avoidSameDay = !!rules.avoid_same_day;
  const conn = await pool.getConnection();
  let created = 0;
  let roundReset = false;
  let holidaySkipped = 0;
  let shiftSkipped = 0;
  let cursorStr = '';
  const warnings = [];
  try {
    await conn.beginTransaction();
    const cal = await week.loadCalendar(conn);
    const shifts = await week.loadSessionShifts(conn, classId);
    const [sessRows] = await conn.query(
      `SELECT s.id, s.weeks, s.week_rule, s.day_of_week, s.period, s.group_scope, s.duty_count, s.kind
         FROM session s WHERE s.class_id = ? ORDER BY s.day_of_week, s.period`, [classId]
    );
    // 只排「这一周实际上课」的课次（weeks 数组 + week_rule 双条件）；
    // 跨周调入课次的源周 weeks 可能不含本周，故 incomingDutyPlan 传原始 sessRows（M1 同源）
    const sessions = sessRows.filter(s => week.matchesWeeks(s.weeks, wk, s.week_rule));

    // ── 轮转名册 ──
    // 本周已有的 AUTO 值日马上会被下面的 DELETE 删掉，先扣掉它们 —— duty_count 是
    // 统计口径（累计值日次数），重复生成同一周不能把它算重。
    const [memRows] = await conn.query(
      "SELECT id, student_no, group_tag, duty_count FROM member WHERE class_id = ? AND status = 'ACTIVE' AND " + NOT_TEST() + " AND group_tag <> 'X' AND duty_off = 0", [classId]
    );
    const [oldAuto] = await conn.query(
      "SELECT member_id, COUNT(*) AS n FROM duty WHERE class_id = ? AND week = ? AND source = 'AUTO' GROUP BY member_id", [classId, wk]
    );
    const ownAuto = new Map(oldAuto.map(r => [Number(r.member_id), Number(r.n) || 0]));
    const roster = memRows.map(m => ({
      id: m.id,
      seq: week.seqOf(m.student_no),
      group: m.group_tag,
      // mark 只是 duty_count 的搬运工，**不参与选人**（轮转位置由游标承载）
      mark: Math.max(0, (Number(m.duty_count) || 0) - (ownAuto.get(Number(m.id)) || 0))
    })).sort((a, b) => (a.seq - b.seq) || (a.id - b.id));
    const seqById = new Map(roster.map(r => [r.id, r.seq]));
    /* 轮转起点 = 本周快照（重复生成同一周 ⇒ 幂等）；无快照则接着全局游标。 */
    const curStart = await loadWeekCursors(conn, classId, wk, loadCursors(cfg));
    const state = buildState(roster, curStart);

    await conn.query("DELETE FROM duty WHERE class_id = ? AND week = ? AND source = 'AUTO'", [classId, wk]);
    // v0.7.25：作废全部「悬空申请」（引用的 duty 已不存在）—— 排班重建/删除会不断产生这种幽灵，
    // 它们永远无法被确认却一直计入「待确认」提醒（§73）。每周重建时顺带清一次，保证计数=列表。
    await conn.query(
      `UPDATE swap_request SET status = 'CANCELLED'
        WHERE status IN ('PENDING_PEER','PENDING_ADMIN')
          AND NOT EXISTS (SELECT 1 FROM duty d WHERE d.id = duty_id)`
    );

    // 手动排班视为已占用：不重排他，也算「本周已经值过日」（一轮里每人只排一次）
    const [manualRows] = await conn.query(
      "SELECT DISTINCT session_id, class_date, member_id FROM duty WHERE class_id = ? AND week = ? AND source = 'MANUAL' AND status <> 'SWAPPED_OUT'",
      [classId, wk]
    );
    const assignedByDate = {};
    const assignedWeek = new Set();
    /* 已被手动排班占用的课次 -> 人（2026-10-08：手动排满的课次要原样保留，只补空缺）。
     * 与 schedule.generate / buildCleaningPlan 三处同口径，改一处必须同步另两处。 */
    const manualFilled = {};
    const seqGroupOf = new Map(roster.map(r => [r.seq, r.group === 'B' ? 'B' : 'A']));
    /* 岗位槽模板（2026-10-28）：空数组 = 未启用槽位制，下面完全走原逻辑 */
    const slots = await loadSlots(conn, classId);
    /* 保洁（18:10 打扫主教室）一旦配过槽，本班保洁的排班权就**完全交给槽位**：
     * 没配的星期一律不排，而不是回落到 duty_count 硬排 2 人（与 schedule.generate 同口径） */
    const cleanMode = slots.some(x => x.kind === 'CLEAN');
    /* 同一 (日期, 槽) 只取一次人 —— 一人包全天时当天每节要写同一个人，
     * 不能每节重新轮转（那会退化成「每节换人」）。 */
    const slotCache = new Map();
    manualRows.forEach(m => {
      const date = String(m.class_date).slice(0, 10);
      (assignedByDate[date] = assignedByDate[date] || new Set()).add(Number(m.member_id));
      assignedWeek.add(Number(m.member_id));
      // 2026-12-31 rework-2：与 schedule.generate 完全同口径按 session_id#date 复合键归组
      // （向后兼容无日期兜底）。只看 session_id 会让同一课次本周的常规课与跨周补课互相串台：
      // 常规课手动排满 2 人时，补课的 alreadyFilled 也误算成 2 → created=0 静默漏排整节补课（M1）。
      const sid = Number(m.session_id);
      const key = date ? sid + '#' + date : String(sid);
      (manualFilled[key] = manualFilled[key] || new Set()).add(Number(m.member_id));
      // 手动排的人算「本轮已排」，周自动生成从他之后接着往下排
      const q = seqById.get(Number(m.member_id));
      if (q) state.used[seqGroupOf.get(q) || 'A'].add(q);
    });

    /* 轮转取人顺序 = 实际上课日期顺序（同日按节次、课次 id）。
     * ⚠️ 与 schedule.generate 同一道坑（2026-10-05 国庆调休 10/7→10/10 实锤）：
     * 不能按 SQL 的 day_of_week 顺序迭代 —— 调休（MOVE）只是把「周三的课」挪到周六，
     * session 的 day_of_week 仍是 3，于是调来的 10/10 被排在 10/8、10/9 前面分配序号。
     * 自动生成与手动「一键生成」必须同口径，否则两条链路给出的名单不一致。 */
    const rotatePlan = [];
    for (const s of sessions) {
      // 临时调课优先：OFF → 本周这节课不上；MOVE → 用调课后的星期 / 节次算日期
      const slot = week.resolveSlot(s.id, s.day_of_week, s.period, wk, shifts);
      if (!slot) { shiftSkipped += 1; continue; }
      // 法定放假且无调课 → 本周不上，不排值日
      const classDate = week.classDateOf(cfg, wk, slot.day, cal);
      if (!classDate) { holidaySkipped += 1; continue; }
      rotatePlan.push({ s, slot, classDate });
    }
    /* 2026-11-28：跨周调入的补课也要进每周自动生成 —— 与 schedule.generate / AI 上下文
       / duty 读取端同源（共享内核 incomingDutyPlan），否则自动草稿会漏掉补的那一节。 */
    incomingDutyPlan(sessRows, wk, cfg, cal, shifts, week).forEach(x => rotatePlan.push(x));
    rotatePlan.sort((a, b) => (
      a.classDate < b.classDate ? -1
        : a.classDate > b.classDate ? 1
          /* 🔴 先按节次；同节次内打扫410（CLEAN）压在课次后面：第4节课 → 打扫410 → 第5节。
           * 与 schedule.generate 同口径（用户 2026-10-25 纠正：保洁节次就是第4节，
           * 「不是每天最后」）。CLEAN 只是 period 之后的 tie-breaker。 */
          : (Number(a.slot.period) - Number(b.slot.period))
            || ((a.s.kind === 'CLEAN') ? 1 : 0) - ((b.s.kind === 'CLEAN') ? 1 : 0)
            || (a.s.id - b.s.id)
    ));

    for (const { s, slot, classDate } of rotatePlan) {
      // 名额 = 应排人数 − 本课次本日期已被手动排班占用的人数；排满则整课次跳过（游标也不为它前进）
      // 2026-12-31 rework-2：与 schedule.generate 逐字同口径，按 session_id#classDate 精确扣减，
      // 无日期兜底 String(sid)；避免常规课手动排满误扣同一课次跨周补课的名额（M1）。
      const manualKey = Number(s.id) + '#' + classDate;
      const manualSet = manualFilled[manualKey] || manualFilled[String(Number(s.id))] || new Set();
      const alreadyFilled = manualSet.size;
      /* ── 槽位模式（2026-10-28）──
       * 匹配到岗位槽就按槽取人，否则走原逻辑。三种制度：
       *   全天槽(period=null) → 当天所有课次复用 slotCache 同一批人
       *   精确槽(period=n)     → 每节各一槽，等价于原「每节换人」
       *   固定槽(fixedSeq)     → 直接指定，不推进游标 */
      const slotRec = slots.length ? slotOf(slots, slot.day, slot.period, s.kind) : null;
      /* 保洁由槽位定义：配了 CLEAN 槽的班，保洁课次只认 CLEAN 槽 ——
       * 没配到槽、或只蹭到普通课次槽（那种槽的人已经在上大课值日了），都不排。 */
      if (s.kind === 'CLEAN' && cleanMode && (!slotRec || slotRec.kind !== 'CLEAN')) continue;
      /* 🔴 人数口径（与 schedule.generate 逐字同口径）：
       *   ① duty_count = 0 = 课次级显式「不排值日」（书香校园那类）—— 连槽位也不排；
       *   ② 其余以槽位 needN 为准：duty_count 是课次级默认值（多数 2），拿它兜底会截断 needN。 */
      // 每节应排人数单一真源 resolveNeed：duty_count=0=不排值日，否则取槽位 needN，再减手动已排
      const n = resolveNeed(s, slots, alreadyFilled, slot.day, slot.period, s.kind);
      if (n <= 0) continue;
      const blocks = await loadDayBlocks(conn, classDate);
      // 取人 = 与超管手动「一键生成」完全同源（`common/schedule-core.js` 的 pickBySeq）。
      // 旧版这里的 rotationPick 已被删除（v0.7.31 轮转位置彻底改成显式游标）。
      let chosenM;
      if (slotRec) {
        /* ── 槽位取人（与 schedule.generate 逐字同口径；2026-11-09 修两处「重复的人」）
         * ① 缓存只在**全天槽**（period === null）复用；精确槽每个课次各取各的人 ——
         *    同一节可能同时有 A/B 两组两门课，复用缓存 = 同一人在同一节值两门课。
         * ② 精确槽只取「本课次还缺的人数」，不能传 needN —— 手动已占名额时多取的人
         *    会被丢弃，但游标/used 已推进（幽灵消耗），后续课次会把本周已值过日的人
         *    当「漏排」补回来。详见 schedule/index.js 同位置注释。 */
        const reuseAllDay = slotRec.period === null;
        const ck = classDate + '|' + slotRec.id;
        let people = reuseAllDay ? slotCache.get(ck) : null;
        if (!people) {
          if (slotRec.fixedSeq) {
            const fm = roster.find(r => Number(r.seq) === Number(slotRec.fixedSeq));
            people = fm ? [fm] : [];
            if (!fm) {
              warnings.push('周' + (DAY_TEXT[slot.day - 1] || '?')
                + ' 的固定值日生（序号 ' + slotRec.fixedSeq + '）不在名册，本周跳过');
            }
          } else {
            const wantN = reuseAllDay ? slotRec.needN : Math.max(0, n);
            if (wantN > 0) {
              const p = pickBySeq(roster, s.group_scope, wantN, state, {
                avoidSeqs: toSeqSet(assignedByDate[classDate] || new Set(), seqById),
                busySeqs: toSeqSet(blocks.busy, seqById),
                inBatchSeqs: toSeqSet(assignedByDate[classDate] || new Set(), seqById),
                avoidSameDay: !!avoidSameDay,
                softSeqs: toSeqSet(assignedWeek, seqById)
              });
              if (p.wrapped) roundReset = true;
              if (p.short > 0) {
                warnings.push('周' + (DAY_TEXT[slot.day - 1] || '?') + ' 岗位槽候选不足（还需 ' + p.short + ' 人）');
              }
              people = p.chosen;
            } else {
              people = [];
            }
          }
          if (reuseAllDay) slotCache.set(ck, people);
        }
        /* 只补本课次名额：手动排过的人已在本课次本日期的 manualSet 里，不能重复追加
         * （2026-12-31 rework-2：与 schedule.generate 同源按 manualSet 去重，M1 同步） */
        chosenM = people.filter(m => !manualSet.has(m.id)).slice(0, n);
      } else {
        const picked = pickBySeq(roster, s.group_scope, n, state, {
          avoidSeqs: toSeqSet(assignedByDate[classDate] || new Set(), seqById),
          busySeqs: toSeqSet(blocks.busy, seqById),
          inBatchSeqs: toSeqSet(assignedByDate[classDate] || new Set(), seqById),
          avoidSameDay: !!avoidSameDay,
          // 本周已值过日的人（含手动排班）优先不排，没人时才用
          softSeqs: toSeqSet(assignedWeek, seqById)
        });
        if (picked.wrapped) roundReset = true;
        if (picked.short > 0) {
          warnings.push('周' + (DAY_TEXT[slot.day - 1] || '?') + '第' + slot.period
            + '节候选不足（还需 ' + picked.short + ' 人）');
        }
        chosenM = picked.chosen;
      }
      chosenM.forEach(m => { assignedWeek.add(m.id); });
      // duty_count 是统计口径（累计值日次数），每排一人 +1，须与实际 duty 行对称
      chosenM.forEach(m => { m.mark += 1; });
      for (const m of chosenM) {
        try {
          const ins = await conn.query(
            `INSERT IGNORE INTO duty (class_id, session_id, week, class_date, member_id, status, source)
             VALUES (?, ?, ?, ?, ?, 'PENDING', 'AUTO')`, [classId, s.id, wk, classDate, m.id]
          );
          // 已存在同课次同人 → 幂等跳过；**不能**在这里给 duty_count 加一，
          // 否则这一行被 IGNORE 掉了却仍然计数（旧版就是无条件 +1）
          if (!ins[0] || !ins[0].affectedRows) continue;
          await conn.query('UPDATE member SET last_duty_at = ? WHERE id = ?', [classDate, m.id]);
          created += 1;
          (assignedByDate[classDate] = assignedByDate[classDate] || new Set()).add(m.id);
        } catch (e) { /* 幂等 */ }
      }
    }

    // 回写统计口径 duty_count（累计值日次数，须与实际 duty 行对称；TDSQL 一次只允许一条语句）。
    // ⚠️ 这里只回写「统计」，轮转位置由下方游标落库承载，二者彻底解耦。
    if (roster.length) {
      const caseSql = 'UPDATE member SET duty_count = CASE id '
        + roster.map(r => `WHEN ${Number(r.id)} THEN ${Number(r.mark)}`).join(' ')
        + ' END WHERE id IN (' + roster.map(r => Number(r.id)).join(',') + ')';
      await conn.query(caseSql);
    }
    /* 落游标：先写本周快照（start 只在首次落，保证重复生成幂等），
     * 再把全局游标对齐到「已生成的最大周次的结束游标」。 */
    const curEnd = { A: state.cursors.A, B: state.cursors.B };
    cursorStr = curStart.A + '/' + curStart.B + ' → ' + curEnd.A + '/' + curEnd.B;
    await saveWeekCursors(conn, classId, wk, curStart, curEnd);
    await syncGlobalCursors(conn, classId);
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  return { created, week: wk, roundReset, holidaySkipped, shiftSkipped, cursor: cursorStr, warnings };
}

/** 每日：昨日未确认 → EXPIRED */
async function markExpired(pool) {
  const today = week.todayStr();
  const [r] = await pool.query(
    "UPDATE duty SET status = 'EXPIRED' WHERE status IN ('PENDING','ONGOING') AND class_date < ?", [today]
  );
  return { expired: r.affectedRows };
}

/**
 * 假条图片回收站清理（每日 06:00，幂等）。
 * 清的是什么：请假**结束**后假条就没用了，留 7 天当「后悔药」，到期物理删除云存储文件。
 *   · APPROVED：end_date 次日 0 点进归档态（前端显示「N 天后清除」），
 *     清除日 = end_date + 8 天（归档起算满 7 天）
 *     例：请到 10-08 → 10-09 凌晨归档 → 10-16 凌晨删除
 *   · CANCELLED：撤销即归档，清除日 = cancelled_at + 7 天
 * ⚠️ 必须**先删云存储再清列**，且两者都要做 —— 只清列会让云存储只涨不减。
 * ⚠️ 与本函数里的「值日 / 换班 / 审核」清理互不干涉，删失败不影响其它任务。
 */
async function purgeLeaveImages(pool) {
  const [rows] = await pool.query(
    `SELECT id, leave_image FROM leave_request
      WHERE leave_image IS NOT NULL AND leave_image <> ''
        AND (
          (status = 'APPROVED'  AND end_date <= DATE_SUB(CURDATE(), INTERVAL 8 DAY))
       OR (status = 'CANCELLED' AND cancelled_at <= DATE_SUB(NOW(), INTERVAL 7 DAY))
        )
      LIMIT 200`
  );
  let deleted = 0;
  let cleared = 0;
  for (const r of rows) {
    try {
      await cloud.deleteFile({ fileList: [r.leave_image] });
      deleted += 1;
    } catch (e) { /* 文件可能已被手工删掉：照样清列，避免下次再捞一遍 */ }
    const [u] = await pool.query('UPDATE leave_request SET leave_image = NULL WHERE id = ?', [r.id]);
    cleared += Number(u.affectedRows) || 0;
  }
  return { scanned: rows.length, fileDeleted: deleted, columnCleared: cleared };
}

/**
 * P1-6：原「每小时空转」任务收敛为纯附件兜底。
 * 换班超时已改为**读时过期**（week.isSwapExpired + 各入口拒绝/懒置 CANCELLED），
 * 不再需要每小时扫 swap_request；超 24h 仍 AUDITING 的附件并入每日 06:00 daily。
 * 函数名保留以兼容手动触发的兜底分支。
 */
async function hourlyJobs(pool) {
  const cutoff = week.stampOf(Date.now() - 24 * 3600 * 1000);
  const [atts] = await pool.query(
    "SELECT id, file_id FROM attachment WHERE audit_status = 'AUDITING' AND created_at < ?", [cutoff]
  );
  let blocked = 0;
  for (const a of atts) {
    await pool.query("UPDATE attachment SET audit_status = 'BLOCKED' WHERE id = ?", [a.id]);
    try { await cloud.deleteFile({ fileList: [a.file_id] }); } catch (e) { /* 忽略 */ }
    blocked += 1;
  }
  return { auditBlocked: blocked };
}

/* ---------- 提前 3 天站内提醒（值日 / 课前演讲） ---------- */

/**
 * 提前多少天提醒。用户口径定死 3 天；抽成常量便于门禁真值核对。
 * 用 DAY_MS + week.fmtDate（内部已 +8h）算东八区墙钟日期，与系统其余日期口径同源。
 */
const UPCOMING_LEAD_DAYS = 3;

/** 去重键 = 目标日期钉进标题；按（标题, 接收人）做 upsert，不按标题盲目跳过 */
function upcomingTitle(targetDate) {
  return '日程提醒（' + String(targetDate).slice(0, 10) + '）';
}

/** 星期几文案：复用 week.weekdayOf 唯一真源（东八区墙钟），不在本文件另算一套 */
function upcomingWeekday(targetDate) {
  return '星期' + ['一', '二', '三', '四', '五', '六', '日'][week.weekdayOf(targetDate) - 1];
}

/** 文案唯一真源：有事项 → 用户给定原话；无事项 → 明确告知「已按最新排班更新」 */
function upcomingContent(targetDate, items) {
  const head = '3天后（' + targetDate + '）' + upcomingWeekday(targetDate) + '，';
  return items.length
    ? head + '你有：' + items.join('；') + '。请提前做好准备。'
    : head + '当前没有你的值日或课前演讲安排（已按最新排班更新）。';
}

/**
 * 目标日「当前有效」的值日 / 演讲事项，按人聚合。
 *
 * 🔴 本轮（2026-11-30）修复的核心：旧实现（未并入 main 的功能分支）直接把
 *    duty / speech 的**原始草稿行**冻结成通知正文，排班重排 / 草稿未发布后错误永久留存。
 *    现在与 `schedule.listWeek` / `speechList` 的学生可见口径同源 —— 周次必须已发布
 *    （`schedule_publish` / `speech_publish` 的 status = 'PUBLISHED'），未发布一律不提醒。
 *    同时补齐规范过滤：SWAPPED_OUT 已换出、X 组、测试账号、非 ACTIVE、无 openid 都不算有效。
 */
async function upcomingValidItems(pool, classId, targetDate) {
  const cfg = await week.getConfig(pool, classId, { fresh: true });
  const wk = week.getWeek(cfg.termStart, targetDate);
  const byMember = new Map();
  if (wk < 1 || wk > cfg.totalWeeks) return { wk, byMember };
  const [dutyPub] = await pool.query(
    'SELECT status FROM schedule_publish WHERE class_id = ? AND week = ? LIMIT 1', [classId, wk]
  );
  const [speechPub] = await pool.query(
    'SELECT status FROM speech_publish WHERE class_id = ? AND week = ? LIMIT 1', [classId, wk]
  );
  if (dutyPub.length && dutyPub[0].status === 'PUBLISHED') {
    const [rows] = await pool.query(
      `SELECT d.member_id, s.period, s.kind AS sessionKind, co.name AS courseName
         FROM duty d
         JOIN member m ON m.id = d.member_id
         LEFT JOIN session s ON s.id = d.session_id
         LEFT JOIN course co ON co.id = s.course_id
        WHERE d.class_id = ? AND d.class_date = ? AND d.status IN ('PENDING','ONGOING')
          AND d.status <> 'SWAPPED_OUT'
          AND m.status = 'ACTIVE' AND m.openid IS NOT NULL AND m.group_tag <> 'X' AND ${NOT_TEST('m')}`,
      [classId, targetDate]
    );
    rows.forEach(r => {
      const mid = Number(r.member_id);
      const cur = byMember.get(mid) || { memberId: mid, classId, items: [] };
      const item = r.sessionKind === 'CLEAN'
        ? '值日（18点前主教室）'
        : '值日（第' + Number(r.period) + '节' + (r.courseName ? ' ' + r.courseName : '') + '）';
      if (cur.items.indexOf(item) < 0) cur.items.push(item);
      byMember.set(mid, cur);
    });
  }
  if (speechPub.length && speechPub[0].status === 'PUBLISHED') {
    const [rows] = await pool.query(
      `SELECT sp.member_id, sp.slot
         FROM speech sp
         JOIN member m ON m.id = sp.member_id
        WHERE sp.class_id = ? AND sp.class_date = ? AND sp.status = 'PENDING'
          AND sp.status <> 'SWAPPED_OUT'
          AND m.status = 'ACTIVE' AND m.openid IS NOT NULL AND m.group_tag <> 'X' AND ${NOT_TEST('m')}`,
      [classId, targetDate]
    );
    rows.forEach(r => {
      const mid = Number(r.member_id);
      const cur = byMember.get(mid) || { memberId: mid, classId, items: [] };
      const item = '课前演讲（' + (r.slot === 'PM' ? '下午第3节前' : '上午第1节前') + '）';
      if (cur.items.indexOf(item) < 0) cur.items.push(item);
      byMember.set(mid, cur);
    });
  }
  return { wk, byMember };
}

/**
 * 每日 06:00 给「3 天后」有当前有效事项的同学写一条站内通知（need_ack=0）。
 *
 * 为什么是站内通知而不是订阅消息（用户 2026-11-29 拍板）：
 *   系统事件统一走 notice_msg（common/system-notice.js），不消耗稀缺的一次性订阅额度；
 *   need_ack=0，不进「待确认」角标，避免把提醒做成待办噪音。
 *
 * 自愈（本轮新增）：同一 (标题, 接收人) 已存在通知时不再跳过，而是比对当前内容 ——
 *   排班重排 / 撤回发布后事项变了 ⇒ UPDATE 同一行；已无有效事项 ⇒ 改成「当前没有安排」。
 *   既不新增重复行，也不删历史行（线上数据由本人决定是否处理）。
 */
async function remindUpcoming(pool) {
  const target = week.fmtDate(new Date(Date.now() + UPCOMING_LEAD_DAYS * DAY_MS));
  const title = upcomingTitle(target);
  const result = { date: target, title, classes: 0, receivers: 0, notices: 0, updated: 0 };
  const validByMember = new Map();
  const [classes] = await pool.query('SELECT id FROM `class` WHERE is_active = 1 ORDER BY id');
  for (const c of classes) {
    const classId = Number(c.id);
    result.classes += 1;
    try {
      const { byMember } = await upcomingValidItems(pool, classId, target);
      byMember.forEach((v, k) => validByMember.set(k, v));
    } catch (e) {
      // 单班配置缺失不能拖垮其它班（M3：错误必须留痕，不静默吞）
      console.error('[cron-weekly] upcoming valid items failed', classId, String((e && e.message) || e));
    }
  }
  result.receivers = validByMember.size;

  // ① 自愈已发通知：按标题 + 接收人比对，内容变了就 UPDATE（不新增行、不删行）
  const [existing] = await pool.query(
    `SELECT n.id, n.content, t.member_id
       FROM notice_msg n JOIN notice_msg_target t ON t.notice_id = n.id
      WHERE n.title = ?`, [title]
  );
  const seen = new Set();
  for (const row of existing) {
    const mid = Number(row.member_id);
    seen.add(mid);
    const items = (validByMember.get(mid) || { items: [] }).items;
    const content = upcomingContent(target, items);
    if (String(row.content || '') !== content) {
      await pool.query('UPDATE notice_msg SET content = ? WHERE id = ?', [content, row.id]);
      result.updated += 1;
    }
  }

  // ② 新增：有当前有效事项、且该目标日还没通知过的人
  for (const [mid, cur] of validByMember) {
    if (seen.has(mid)) continue;
    await systemNotice.writeNotice(pool, {
      classId: cur.classId,
      publisherId: 0,
      scope: 'PICK',
      memberIds: [mid],
      needAck: 0,
      title,
      content: upcomingContent(target, cur.items)
    });
    result.notices += 1;
  }
  return result;
}

/* ---------- 订阅消息（值日提醒） ---------- */

/**
 * 订阅消息关键词字段名。必须与公众平台所选模板的关键词**数量与类型**一致，
 * 模板不同时只改这组环境变量即可，不用动代码。
 *
 * 当前线上模板（编号 17406「日程提醒」/ 类目：信息查询）：
 *   日程主题 thing1 · 备注 thing5 · 课程名称 thing8   ← 三个都是 thing 类，各限 20 字符
 * 对应关系（2026-09-27 实测：模板 jU9_n9F15wuTab9dQyehEGrd9fprneyXTiYt3dm0xok 的关键词是 thing1/thing5/thing8）：
 *   TEMPLATE_REMIND_F_TITLE    默认 thing1  日程主题  ← 「明天有 N 项值日」
 *   TEMPLATE_REMIND_F_DIGEST   应配 thing5   备注      ← 具体值日内容（18点前打扫410、第2节大学英语）
 *   TEMPLATE_REMIND_F_COURSE   应配 thing8   课程名称  ← 第一门课程名（纯保洁日填课次名：周二=410大扫除，其余=打扫410）
 *   TEMPLATE_REMIND_F_DATE     默认未配置             ← 模板若带「日期」关键词才需要设（如 date2）
 *
 * ⚠️ 只填模板里真实存在的关键词。多传一个不存在的字段（例如模板没有 date 却传了 date2）
 *    会直接 47003 发送失败，所以日期字段默认留空、按需开启。
 */
const REMIND_FIELDS = {
  title: process.env.TEMPLATE_REMIND_F_TITLE || 'thing1',
  // 模板 jU9_n9F15wuTab9dQyehEGrd9fprneyXTiYt3dm0xok 真实关键词为 thing1/thing5/thing8；
  // env 已将上述字段映射到正确关键词，默认兜底也用 thing5/thing8 防止 env 丢失时发错格。
  digest: process.env.TEMPLATE_REMIND_F_DIGEST || 'thing5',
  course: process.env.TEMPLATE_REMIND_F_COURSE || 'thing8',
  date: process.env.TEMPLATE_REMIND_F_DATE || ''
};

/** 截断：thing 类关键词上限 20 个字符，超长会导致整条消息发送失败 */
function cut20(s) {
  const t = String(s == null ? '' : s);
  return t.length <= 20 ? t : t.slice(0, 19) + '…';
}

/** 日期类关键词用中文格式，如 2026年09月25日 */
function cnDate(dateStr) {
  const p = String(dateStr).split('-');
  return p.length === 3 ? (p[0] + '年' + p[1] + '月' + p[2] + '日') : String(dateStr);
}

/**
 * 值日订阅提醒（21:00 预告明天 / 07:00 提醒今天，**同源实现**）。
 *
 * 规则（2026-09-24 定稿，2026-09-26 加「当天早上」与「教室」）：
 *  1. 只提醒「该日有值日」的同学；`when='tomorrow'` 取明天、`'today'` 取今天。
 *  2. 一人一条：一次性订阅「同意一次 = 1 条额度」，一人当天多节课/还有保洁时必须
 *     合并成一条发，否则第二条一定失败。
 *  3. 未配置 TEMPLATE_REMIND 直接跳过，不影响其它定时任务。
 *  4. 43101 = 用户未订阅或额度用尽，属正常情况，静默计数不上报错误。
 *  5. 保洁（session.kind = 'CLEAN'）统一写「18点前+课次名」（周二=410大扫除，其余=打扫410），不写「第4节」——
 *     它挂在第 4 节上只是为了有个排班位，学生看到「第 4 节打扫 410」会以为是去上课。
 *  6. **具体课次 + 教室**（用户需求②原话：「提醒第二天有你的值日，具体课次和教室」）：
 *     「备注」这一格放「时间地点」= 第N节 + 教室，「课程名称」那一格放课程名。
 *     两格分装是必要的 —— thing 类关键词每格上限 20 字符，课次+教室+课名塞一格
 *     必然被截断（`cut20` 会补省略号，学生看到的是「第2节大学英语(4…」）。
 *
 * @param {'tomorrow'|'today'} when 提醒的是哪一天的值日
 */
async function remindDuty(pool, when) {
  const templateId = process.env.TEMPLATE_REMIND;
  if (!templateId) return { skipped: true, reason: 'no template' };
  const isToday = when === 'today';
  // 东八区「今天 / 明天」：fmtDate 内部已 +8h，这里只加一天。重复再加 8h 会算成后天（曾踩过）。
  const date = isToday ? week.todayStr() : week.fmtDate(new Date(Date.now() + DAY_MS));
  const lead = isToday ? '今天' : '明天';
  const [rows] = await pool.query(
    `SELECT d.id, d.week, d.class_id AS classId, m.id AS memberId, m.openid, m.name,
            s.id AS sessionId, s.day_of_week, s.period, s.kind AS sessionKind,
            c.name AS courseName, c.room AS room
       FROM duty d
       JOIN member m ON m.id = d.member_id
       JOIN session s ON s.id = d.session_id
       JOIN course c ON c.id = s.course_id
      WHERE d.class_date = ? AND d.status IN ('PENDING','ONGOING')
        AND m.openid IS NOT NULL AND m.status = 'ACTIVE'
      ORDER BY m.id, s.period`,
    [date]
  );
  // 2026-12-17：订阅提醒里的教室也要跟随本周临时换教室（与课表/值日/导出同源）
  // 2026-12-31：并行取回公共校历 cal，并按 class_id 缓存 cfg 传给 dutySlotOf，
  // 以匹配法定调休周叠加跨周补课的真实上课日期（与写入侧 manualSlotOf 同源）。
  const [shifts, cal] = await Promise.all([
    week.loadSessionShifts(pool),
    week.loadCalendar(pool)
  ]);
  if (!rows.length) return { when, date, receivers: 0, sent: 0, refused: 0, failed: 0 };
  const cfgByClass = new Map();

  // 按 openid 聚合：一个人当天可能既上课值日、又要打扫 410
  const byOpenid = new Map();
  for (const r of rows) {
    const cur = byOpenid.get(r.openid) || { name: r.name, memberIds: [], items: [], courses: [], cleanCourses: [] };
    if (!cur.memberIds.includes(Number(r.memberId))) cur.memberIds.push(Number(r.memberId));
    if (r.sessionKind === 'CLEAN') {
      // 保洁课次名来自课次对应的 course（周二=「410大扫除」、其余=「打扫410」），
      // 不再写死「打扫410」，保证「每周二全校大扫除」的对外名称正确。
      cur.items.push('18点前' + (r.courseName || '打扫410'));
      /* 「课程名称」格的保洁兜底也必须是**这条课次自己的名字**：
       * 纯保洁日 courses 为空，只能拿课次名顶格 —— 若统一写「打扫410」，
       * 周二同学收到的通知就会说成「打扫410」，与「410大扫除」的对外口径冲突。
       * 单独收一条 cleanCourses，只在 courses 为空时才用（混合日仍是纯课程名，
       * 周一/三/四/五的既有表现一字不变）。 */
      cur.cleanCourses.push(r.courseName || '打扫410');
    } else {
      // 「第2节410」= 具体课次 + 教室。教室字段（course.room）可能为空 ——
      // 空着就只写节次，不允许拿课程名去顶（课名另有「课程名称」那一格，不必重复）。
      const cid = Number(r.classId) || 1;
      if (!cfgByClass.has(cid)) cfgByClass.set(cid, await week.getConfig(pool, cid));
      const slot = week.dutySlotOf(
        { session_id: r.sessionId, day_of_week: r.day_of_week, period: r.period, class_date: date },
        shifts, r.week, cfgByClass.get(cid), cal
      );
      const room = (slot && slot.roomChanged)
        ? String(slot.toRoom).trim()
        : (r.room ? String(r.room).trim() : '');
      cur.items.push('第' + r.period + '节' + room);
      if (r.courseName) cur.courses.push(r.courseName);
    }
    byOpenid.set(r.openid, cur);
  }

  const f = REMIND_FIELDS;
  let sent = 0, refused = 0, failed = 0;
  const okOpenids = [], refOpenids = [];
  for (const [openid, info] of byOpenid) {
    const data = {};
    data[f.title] = { value: cut20(lead + '有 ' + info.items.length + ' 项值日') };
    data[f.digest] = { value: cut20(info.items.join('、')) };
    // 纯保洁日没有课程名，「课程名称」这一格不能空着 —— 用**当天保洁课次名**顶上
    // （周二=「410大扫除」，其余=「打扫410」）；混合日仍只写课程名，与既有表现一致。
    data[f.course] = { value: cut20(info.courses.join('、') || info.cleanCourses.join('、') || '打扫410') };
    if (f.date) data[f.date] = { value: cnDate(date) };
    try {
      await cloud.openapi.subscribeMessage.send({
        touser: openid,
        templateId,
        page: process.env.TEMPLATE_REMIND_PAGE || 'pages/duty/index',
        miniprogramState: process.env.TEMPLATE_REMIND_STATE || 'formal',
        lang: 'zh_CN',
        data
      });
      sent += 1;
      okOpenids.push(openid);
    } catch (e) {
      const code = Number((e && (e.errCode || e.errcode)) || 0);
      if (code === 43101) { refused += 1; refOpenids.push(openid); }
      else {
        failed += 1;
        console.error('[cron-weekly] remind send fail', code, String((e && e.errMsg) || e).slice(0, 160));
      }
    }
  }

  /*
   * 「额度耗尽」标记（v0.7.15）：一次性订阅没有长期通道，额度用尽后发送静默失败，
   * 学生完全无感知 —— 必须把这件事写回库里，前端才能把人拉回来重新授权。
   *   发送成功 → remind_block = 0（说明他还有额度，之前误标的一并纠正）
   *   43101    → remind_block = 1（首页据此弹「微信提醒已失效，点此重新开启」）
   * 其它错误码不动标记（可能是模板/权限问题，不是学生的额度问题）。
   */
  if (okOpenids.length) {
    await pool.query(
      'UPDATE member SET remind_block = 0 WHERE openid IN (' + okOpenids.map(() => '?').join(',') + ')', okOpenids
    );
  }
  if (refOpenids.length) {
    await pool.query(
      'UPDATE member SET remind_block = 1 WHERE openid IN (' + refOpenids.map(() => '?').join(',') + ')', refOpenids
    );
  }
  return { when, date, receivers: byOpenid.size, sent, refused, failed, blockSet: refOpenids.length, blockClear: okOpenids.length };
}

exports.main = async (event) => {
  const pool = getPool();
  const trigger = (event && (event.TriggerName || event.triggerName)) || '';
  const result = { trigger, at: week.nowStamp() };
  try {
    if (trigger === 'weekly') {
      // 多班级（§43）：遍历所有启用班级，逐个生成下周草稿
      const [classes] = await pool.query('SELECT id, term_start, total_weeks FROM `class` WHERE is_active = 1 ORDER BY id');
      const perClass = [];
      for (const c of classes) {
        const classId = Number(c.id);
        const [rulesRows] = await pool.query('SELECT cron_enabled FROM schedule_rules WHERE class_id = ? ORDER BY id LIMIT 1', [classId]);
        const enabled = !rulesRows.length || !!rulesRows[0].cron_enabled;
        if (!enabled) {
          perClass.push({ classId, skipped: true, reason: 'cron disabled' });
          continue;
        }
        const nextWeek = week.currentWeek({ term_start: week.fmtDate(new Date(c.term_start)), total_weeks: c.total_weeks }) + 1;
        try {
          const r = await generateWeek(pool, nextWeek, classId);
          perClass.push({ classId, ...r });
        } catch (e) {
          perClass.push({ classId, error: String((e && e.message) || e) });
        }
      }
      result.weekly = { classes: perClass };
    } else if (trigger === 'daily') {
      result.daily = await markExpired(pool);
      // P1-6：超 24h still-AUDITING 附件兜底并入每日（原每小时任务只保留这一段）
      result.attachmentAudit = await hourlyJobs(pool);
      // 假条图片回收站：结束后满 7 天物理清除（与过期扫描同一趟，幂等）
      result.leaveImagePurge = await purgeLeaveImages(pool);
      // 提前 3 天站内提醒：只认当前有效事项；新任务异常不得拖垮既有每日任务（M3）
      try {
        result.upcomingReminder = await remindUpcoming(pool);
      } catch (e) {
        console.error('[cron-weekly] upcoming reminder failed', e);
        result.upcomingReminder = { error: String((e && e.message) || e) };
      }
    } else if (trigger === 'remind') {
      // 每日 21:00：预告明天
      result.remind = await remindDuty(pool, 'tomorrow');
    } else if (trigger === 'remindAM') {
      /*
       * ⚠️ 额度优化（2026-10-12）：一次性订阅**一条额度换一条消息**，而 21:00 与 07:00
       *    **共用同一个模板**（`TEMPLATE_REMIND`）⇒ 两条一起发 = **每天烧 2 个额度**。
       *    一学期 18 周 × 5 天 ≈ 90 天 ⇒ 需要 180 次授权，学生不可能点得到；
       *    这正是「43101 额度耗尽 → remind_block=1」的根因。
       *    默认只发 21:00（当晚预告：今晚就知道明天第几节、哪个教室，**行动价值最高**
       *    —— 今晚就能把东西准备好；早上那条虽离出发更近，但来不及准备）。
       *    ⚠️ 触发器**保留不删**：dispatch 要靠它进这个分支，且触发器是**整体覆盖**语义；
       *    这里只是不发消息。切换：环境变量 `REMIND_MODE`
       *    = evening（默认，只 21:00）/ morning（只 07:00）/ both（恢复两条）。
       */
      const rmode = String(process.env.REMIND_MODE || 'evening');
      if (rmode === 'morning' || rmode === 'both') {
        result.remindAM = await remindDuty(pool, 'today');
      } else {
        result.remindAM = { skipped: true, reason: 'REMIND_MODE=' + rmode + '：额度优化，每天只发一条' };
      }
    } else {
      // hourly 与手动触发：跑全部幂等任务，保证任何入口都收敛
      result.hourly = await hourlyJobs(pool);
      result.daily = await markExpired(pool);
      result.leaveImagePurge = await purgeLeaveImages(pool);
    }
    console.log(JSON.stringify({ fn: 'cron-weekly', result }));
    return { errCode: 0, errMsg: 'ok', data: result };
  } catch (e) {
    console.error('[cron-weekly] failed', trigger, e);
    return { errCode: 50000, errMsg: String(e && e.message || e), data: result };
  }
};
