/**
 * 云函数：duty —— 值日提醒所需的数据（开发文档 8.2 #5）
 * action: today / myStats / detail / noticeAudio
 *
 * 产品口径：本工具只做「值日提醒」，不做打卡、不收照片凭证。
 * 因此 detail 不再返回照片，前端也不再暴露完成/撤销入口。
 * confirm / undoConfirm 两个旧接口暂时保留在下方：历史库里存在 DONE 数据，
 * 且未来若恢复打卡可直接复用；前端已无任何调用点。
 */
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

/* Stage 4C 本地回退：无 ./common 时解析上级唯一真源 ../common（云端物化 ./common 时不触发） */
try { const _f = require('fs'), _p = require('path'), _M = require('module'), _rc = _p.resolve(__dirname, '..', 'common'); if (!_f.existsSync(_p.join(__dirname, 'common')) && _f.existsSync(_rc) && !_M._lzxqCommonHooked) { const _o = _M._resolveFilename; _M._resolveFilename = function (r, pt, im, op) { try { return _o.call(this, r, pt, im, op); } catch (er) { if (pt && pt.filename) { if (/^\.{1,2}\/common\//.test(r)) { const m = _p.resolve(_p.dirname(pt.filename), r).replace(/\\/g, '/').match(/\/cloudfunctions\/[^/]+\/common\/(.+)$/); if (m) return _o.call(this, _p.join(_rc, m[1]), pt, im, op); } if (!r.startsWith('.') && !_p.isAbsolute(r) && pt.filename.replace(/\\/g, '/').includes('/cloudfunctions/common/')) { for (let p = pt.parent; p; p = p.parent) { try { return _o.call(this, r, p, im, op); } catch (_e2) { void _e2; } } } } throw er; } }; _M._lzxqCommonHooked = true; } } catch (_e) { void _e; }
const { getPool } = require('./common/db');
const guard = require('./common/guard');
const week = require('./common/week');
const { BizError, ok, fail } = require('./common/resp');
const reviewDemo = require('./common/review-demo');   // 演示班级写操作硬闸（2026-11-13）

const DAY_MS = 86400000;
// 补录窗口天数改由 schedule_rules.makeup_days 远程配置（默认 3）。见 confirm 内读取。

/**
 * 值日状态的**分桶**（唯一来源）。
 * ⚠️ 「我的」页顶部数字（myStats）与弹层明细（myList）**必须**走同一套分桶 ——
 *    2026-09-29 修复：myStats 原来自己写 SQL 数 `duty.status` 列，而该列在库里
 *    **恒为 'PENDING'**（状态是**读时派生**的，见 week.effectiveStatus）→
 *    顶部显示「待值日 4 / 已结束 0」，弹层明细却是「3 / 1」，两处对不上。
 * @param {string} status week.effectiveStatus 派生的状态
 * @returns {'pending'|'past'|'other'}
 */
function dutyBucket(status) {
  if (status === 'PENDING' || status === 'ONGOING') return 'pending';
  if (status === 'EXPIRED' || status === 'DONE' || status === 'LEAVE') return 'past';
  return 'other'; // SWAPPED_OUT 等：这条值日已经不属于本人
}

/**
 * 「我的值日」派生明细 —— myList / myStats 的**唯一**数据来源。
 * 状态一律经 week.effectiveStatus 读时派生；`SWAPPED_OUT` 行整体剔除
 * （值日已被换走，不算本人的），因此恒有 termCount === pendingCount + expiredCount。
 * 禁止在别处另写一套过滤 / 计数。
 */
async function deriveMyDuties(pool, classId, memberId) {
  const cfg = await week.getConfig(pool, classId);
  const periods = week.periodMap(cfg);
  const shifts = await week.loadSessionShifts(pool, classId);   // P1-5：补传班级，避免扫全表
  const cal = await week.loadCalendar(pool);   // 60s 热缓存，供 dutySlotOf 匹配调休周真实日期
  const [rows] = await pool.query(
    `SELECT d.id, d.session_id, d.class_date, d.week, d.status,
            s.kind AS sessionKind, s.day_of_week, s.period, s.group_scope,
            c.name AS courseName, c.room
       FROM duty d
       JOIN session s ON s.id = d.session_id
       JOIN course c ON c.id = s.course_id
      WHERE d.member_id = ?
      /* 排序口径（用户 2026-10-25 纠正）：先节次，同节次内打扫410(CLEAN)压在课次后面
       * —— 第4节课 → 打扫410 → 第5节。保洁节次就是第4节，不是「每天最后」，
       * (kind='CLEAN') 只能当 period 之后的 tie-breaker。 */
      ORDER BY d.class_date, s.period, (s.kind = 'CLEAN')`, [memberId]
  );
  const list = [];
  for (const d of rows) {
    const status = week.effectiveStatus(d, periods);
    if (dutyBucket(status) === 'other') continue; // 换走的行不计入本人值日
    // 2026-11-11：跨周调课随课搬到目标周的值日行，shift 仍挂在源周 key ⇒ dutySlotOf
    // 2026-12-31：补传 cfg/cal，匹配法定调休周叠加跨周补课的真实上课日期
    const slot = week.dutySlotOf(d, shifts, d.week, cfg, cal)
      || { day: d.day_of_week, period: d.period };
    list.push({
      id: d.id,
      classDate: String(d.class_date).slice(0, 10),
      period: slot.period,
      // kind 取自 session（duty 表无此列，SQL 里已 AS sessionKind）
      kind: d.sessionKind || 'COURSE',
      courseName: d.courseName,
      // 本周临时教室优先（2026-12-17）：仅换教室时日期/节次不变，但教室要显示新值
      room: slot.roomChanged ? slot.toRoom : (d.room || ''),
      originRoom: d.room || '',
      roomChanged: !!slot.roomChanged,
      groupScope: d.group_scope,
      status,
      periodTime: (d.sessionKind === 'CLEAN') ? null : (periods[slot.period] || null)
    });
  }
  return list;
}

const routes = {
  /** 首页聚合接口：我的今日值日 + 今日课次 + 待办数 + 未读语音通知 */
  today: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireBind(ctx);
      const pool = getPool();
      const classId = await guard.resolveClassId(pool, ctx, payload);
      const cfg = await week.getConfig(pool, classId);
      const periods = week.periodMap(cfg);
      const today = week.todayStr();
      /* 1.0.8.84：明天日期在这里就算好——首页 Hero 要在「今天没值日」时显示「明天值日」，
         下方的 tomorrowSessions 也复用同一个值（避免两次 Date.now() 跨零点漂移）。 */
      const tomorrow = week.fmtDate(new Date(Date.now() + DAY_MS));
      const wk = week.currentWeek({ term_start: cfg.termStart, total_weeks: cfg.totalWeeks });
      // 临时调课：某节课这一周可能被取消或挪到别的日子 / 节次。
      // duty 表只存日期，节次与星期都要靠 resolveSlot 解析才准。
      const shifts = await week.loadSessionShifts(pool, classId);   // 按班取，避免别班的调课串进来
      const cal = await week.loadCalendar(pool);   // 2026-12-31：供 dutySlotOf 匹配法定调休周（下方 mainTasks 复用）

      // P1-5：班级名已含在 week.getConfig 的返回值里（SELECT * FROM class），
      // 原「再查一次 class 表」是重复查询，直接复用 cfg.name。
      const className = cfg.name || '';

      /* P1-5：今明两天值日合并为 1 条查询（等价 IN(?,?)，用 OR 写法以兼容既有门禁的
         「按明天日期查 duty 表」判据）；原来两条逐条查 + 两次同伴串行查询。 */
      const [myDutyRows] = await pool.query(
        `SELECT d.*, s.day_of_week, s.period, s.group_scope, s.kind AS sessionKind, c.name AS courseName, c.room, c.teacher
           FROM duty d
           JOIN session s ON s.id = d.session_id
           JOIN course c ON c.id = s.course_id
          WHERE d.member_id = ? AND d.class_id = ?
            AND (d.class_date = ? OR d.class_date = ?)
          ORDER BY d.class_date, s.period`, [me.id, classId, today, tomorrow]
      );
      let myDuty = null;
      const todayRow = myDutyRows.find(r => String(r.class_date).slice(0, 10) === today);
      if (todayRow) {
        const d = todayRow;
        // 2026-11-11：跨周调课随课搬到目标周的值日行，shift 仍挂在源周 key ⇒ dutySlotOf
        const slot = week.dutySlotOf(d, shifts, d.week, cfg, cal)
          || { day: d.day_of_week, period: d.period };
        // 同伴
        const [peers] = await pool.query(
          `SELECT m.name, m.group_tag FROM duty d JOIN member m ON m.id = d.member_id
            WHERE d.session_id = ? AND d.week = ? AND d.member_id != ? AND d.status != 'SWAPPED_OUT'`,
          [d.session_id, d.week, me.id]
        );
        myDuty = {
          id: d.id, dutyId: d.id, sessionId: d.session_id,
          classDate: today, period: slot.period, courseName: d.courseName,
          room: slot.roomChanged ? slot.toRoom : (d.room || ''),
          originRoom: d.room || '', roomChanged: !!slot.roomChanged,
          groupScope: d.group_scope,
          // CLEAN = 保洁课次（打扫 410）。前端据此把「第 4 节」显示成「18点前」。
          // ⚠️ kind 是 session 表的列（duty 表没有 kind 列），SQL 里必须显式取 s.kind AS sessionKind，
          //    绝不要写成 d.kind —— 那会报 1054 Unknown column（myList 曾因此整表报错）。
          kind: d.sessionKind || 'COURSE',
          status: week.effectiveStatus(d, periods),
          // 保洁不展示「第 4 节 16:00-17:40」：它挂在第 4 节只是为了有个排班位，
          // 真正的要求是「18 点前打扫完」，给上课时间反而误导。前端统一显示「18点前」。
          periodTime: (d.sessionKind === 'CLEAN') ? null : (periods[slot.period] || null),
          peers: peers.map(p => ({ name: p.name, groupTag: p.group_tag }))
        };
      }

      /* 1.0.8.84 首页 Hero ①「明天值日」：今天没值日时，若明天有则显示明天安排。
         与 myDuty 同一张 duty 表、同一套 resolveSlot / effectiveStatus 口径，
         只把日期换成 tomorrow；前端据此把卡片改成「明天你值日」。 */
      let myTomorrowDuty = null;
      {
        const tomorrowRow = myDutyRows.find(r => String(r.class_date).slice(0, 10) === tomorrow);
        if (tomorrowRow) {
          const d = tomorrowRow;
          const slot = week.dutySlotOf(d, shifts, d.week, cfg, cal)
            || { day: d.day_of_week, period: d.period };
          const [peers] = await pool.query(
            `SELECT m.name, m.group_tag FROM duty d JOIN member m ON m.id = d.member_id
              WHERE d.session_id = ? AND d.week = ? AND d.member_id != ? AND d.status != 'SWAPPED_OUT'`,
            [d.session_id, d.week, me.id]
          );
          myTomorrowDuty = {
            id: d.id, dutyId: d.id, sessionId: d.session_id,
            classDate: tomorrow, period: slot.period, courseName: d.courseName,
            room: slot.roomChanged ? slot.toRoom : (d.room || ''),
            originRoom: d.room || '', roomChanged: !!slot.roomChanged,
            groupScope: d.group_scope,
            kind: d.sessionKind || 'COURSE',
            status: week.effectiveStatus(d, periods),
            periodTime: (d.sessionKind === 'CLEAN') ? null : (periods[slot.period] || null),
            peers: peers.map(p => ({ name: p.name, groupTag: p.group_tag }))
          };
        }
      }

      /* 2026-12-06 方案二：今明都没值日时，补「未来最近一次已发布值日」预告。
         🔴 草稿绝不泄露：SQL 层 JOIN schedule_publish 且 status='PUBLISHED' 硬锁，
            d.status NOT IN ('SWAPPED_OUT','LEAVE') 排除已换走 / 请假的行；日期严格 > tomorrow（今明两档已有则不动），
            复用与 myDuty / myTomorrowDuty 完全相同的 dutySlotOf / effectiveStatus / peers 口径（M1）。
            只读不写库，不改任何 review-demo 写名单。 */
      let myNextDuty = null;
      if (!myDuty && !myTomorrowDuty) {
        const [nRows] = await pool.query(
          `SELECT d.*, s.day_of_week, s.period, s.group_scope, s.kind AS sessionKind, c.name AS courseName, c.room, c.teacher
             FROM duty d
             JOIN session s ON s.id = d.session_id
             JOIN course c ON c.id = s.course_id
             JOIN schedule_publish sp ON sp.class_id = d.class_id AND sp.week = d.week AND sp.status = 'PUBLISHED'
            WHERE d.member_id = ? AND d.class_id = ? AND d.class_date > ?
              AND d.status NOT IN ('SWAPPED_OUT', 'LEAVE')
            ORDER BY d.class_date, s.period LIMIT 1`, [me.id, classId, tomorrow]
        );
        if (nRows.length) {
          const d = nRows[0];
          const slot = week.dutySlotOf(d, shifts, d.week, cfg, cal)
            || { day: d.day_of_week, period: d.period };
          const [peers] = await pool.query(
            `SELECT m.name, m.group_tag FROM duty d JOIN member m ON m.id = d.member_id
              WHERE d.session_id = ? AND d.week = ? AND d.member_id != ? AND d.status != 'SWAPPED_OUT'`,
            [d.session_id, d.week, me.id]
          );
          myNextDuty = {
            id: d.id, dutyId: d.id, sessionId: d.session_id,
            classDate: String(d.class_date).slice(0, 10),
            period: slot.period, courseName: d.courseName,
            room: d.room || '', groupScope: d.group_scope,
            kind: d.sessionKind || 'COURSE',
            status: week.effectiveStatus(d, periods),
            periodTime: (d.sessionKind === 'CLEAN') ? null : (periods[slot.period] || null),
            peers: peers.map(p => ({ name: p.name, groupTag: p.group_tag }))
          };
        }
      }

      /* 1.0.8.84 首页 Hero ②「课前演讲」：本人今天/明天的演讲场次。
         只回**已发布**的周（草稿不给同学看）；已演讲判定用服务端东八区时钟，
         与值日页 speechList.clock 同口径（上午 08:10 / 下午 14:40 为界）。
         2026-12-06：今明都没有时，补未来 7 天内最近 1 条已发布演讲（同样 SQL 硬锁 PUBLISHED）。 */
      let [speechRows] = await pool.query(
        `SELECT sp.id, sp.class_date, sp.slot, sp.scope,
                pu.status AS publishStatus
           FROM speech sp
           LEFT JOIN speech_publish pu ON pu.class_id = sp.class_id AND pu.week = sp.week
          WHERE sp.class_id = ? AND sp.member_id = ? AND sp.class_date IN (?, ?)
            AND sp.status <> 'SWAPPED_OUT'
          ORDER BY sp.class_date, sp.slot`, [classId, me.id, today, tomorrow]
      );
      if (!speechRows.some(r => r.publishStatus === 'PUBLISHED')) {
        const weekEnd = week.fmtDate(new Date(Date.now() + 7 * DAY_MS));
        const [future] = await pool.query(
          `SELECT sp.id, sp.class_date, sp.slot, sp.scope,
                  pu.status AS publishStatus
             FROM speech sp
             JOIN speech_publish pu ON pu.class_id = sp.class_id AND pu.week = sp.week AND pu.status = 'PUBLISHED'
            WHERE sp.class_id = ? AND sp.member_id = ? AND sp.class_date > ? AND sp.class_date <= ?
              AND sp.status <> 'SWAPPED_OUT'
            ORDER BY sp.class_date, sp.slot LIMIT 1`, [classId, me.id, tomorrow, weekEnd]
        );
        speechRows = future;
      }
      const nowHHmm = week.nowHHmm();
      const mySpeech = speechRows
        .filter(r => r.publishStatus === 'PUBLISHED')
        .map((r) => {
          const date = String(r.class_date).slice(0, 10);
          const slot = r.slot === 'AM' ? 'am' : 'pm';
          const endHHmm = slot === 'pm' ? '14:40' : '08:10';
          return {
            id: r.id, date, slot, scope: r.scope || 'ALL',
            time: slot === 'am' ? '08:00' : '14:30',
            done: date < today || (date === today && nowHHmm >= endHHmm)
          };
        });

      // 今日 / 明日全部课次（按周次 + 临时调课 + 校历 + 分组可见性过滤）
      // 排除保洁课次（kind='CLEAN'）：「打扫 410」不属于课程，只在值日页 / 手动排班板出现，
      // 不占首页「今日课次」的位置（用户 2026-09-24 要求）。
      // 注意：myDuty（首页 Hero）另有查询，保洁值日照常能被提示到，不受这里影响。
      // ⚠️ 必须按 `s.class_id` 过滤（v0.7.32 问题①）：`course`/`session` 在 migrate-multiclass.sql
      //    里加了 class_id，别班也各有自己的课表。这里曾漏掉该条件 ⇒ 首页「今日/明日课次」
      //    把**所有班**的课次混在一起（当时只有 示例班级A 有课，于是人人看到 示例班级A 的课表）。
      /* P1-5：校历 cal 已在上方取回（60s 缓存），直接复用，不重复查库。 */
      const mainTasks = [
        pool.query(
          `SELECT s.id, s.day_of_week, s.period, s.week_rule, s.weeks, s.group_scope, c.name, c.room, c.teacher
             FROM session s JOIN course c ON c.id = s.course_id
            WHERE s.class_id = ? AND s.kind <> 'CLEAN'
            ORDER BY s.day_of_week, s.period`, [classId]
        ).then(r => r[0])
      ];
      const [sessions] = await Promise.all(mainTasks);
      const myTag = me.group_tag;

      /**
       * 取「某一天实际要上的课」。
       * 判据不是「星期几对上」，而是 **该课次的实际上课日期 === 目标日期**：
       *   · 临时调课（session_shift，按周生效）→ resolveSlot 给本周真实落位；
       *   · 校历放假（holiday kind=OFF）→ classDateOf 返回 null，当天自然一节课都没有；
       *   · 校历调课（day_shift 把某天的课整体挪走）→ classDateOf 返回挪过去的日期。
       * 旧实现只比了「星期几」，所以国庆这类「工作日放假」时首页照样把当天课次列出来
       * （用户 2026-09-25 反馈：节假日 / 无课当天应显示「今日无课」）。
       * 明日可能跨周（周日的明天是下周一），这里按目标日期重算周次，天然正确。
       */
      const sessionsOnDate = (targetDate) => {
        const targetWk = week.getWeek(cfg.termStart, targetDate);
        const out = [];
        const push = (s, day, period, room) => {
          if (s.group_scope && myTag && s.group_scope !== myTag) return;
          if (week.classDateOf(cfg, targetWk, day, cal) !== targetDate) return;
          out.push({
            sessionId: s.id, period: period, name: s.name, room: room || s.room || '',
            // ⚠️ 2026-10-09：首页「课堂情况」弹层要显示教师名。
            //    `course.teacher` 这一列一直存在（课表页 course.list 已在读），
            //    只是 sessionsOnDate 当初没SELECT 出来 —— 这里补上。
            //    空串兜底：老课次可能没填教师名，前端据此隐藏那一段而不是显示「undefined」。
            teacher: s.teacher || '',
            groupScope: s.group_scope,
            periodTime: periods[period] || null,
            isMine: myDuty ? myDuty.sessionId === s.id : false
          });
        };
        sessions.forEach((s) => {
          if (!week.matchesWeeks(s.weeks, targetWk, s.week_rule)) return;
          const slot = week.resolveSlot(s.id, s.day_of_week, s.period, targetWk, shifts);
          if (!slot) return;                                        // 本周不上
          // 仅换教室：时间不变但教室取本周临时值（2026-12-17）
          push(s, slot.day, slot.period, slot.roomChanged ? slot.toRoom : s.room);
        });
        // 跨周补课（2026-11-09）：某节课从别的周补到这一周 —— 它不属于该课次本周的
        // 常规落位（上面那轮已按常规位判过），必须单独追加，否则补课当天首页会显示「今日无课」。
        week.incomingOf(shifts, targetWk).forEach((ov) => {
          const s = sessions.find(x => Number(x.id) === Number(ov.sessionId));
          if (!s) return;
          push(s, Number(ov.toDay) || Number(s.day_of_week), Number(ov.toPeriod) || Number(s.period),
            ov.toRoom || s.room);
        });
        out.sort((a, b) => a.period - b.period);
        return out;
      };

      const todaySessions = sessionsOnDate(today);
      const tomorrowSessions = sessionsOnDate(tomorrow);

      // 待办：待我确认的换班 + 我发起进行中的。
      // 换班确认权归超级管理员（2026-09-24），所以超管看到的是「全班待拍板的申请」。
      // v0.7.25 两处修正：
      // ① JOIN duty —— swap_request 可能引用已被重建排班删掉的 duty（幽灵申请），
      //    这类申请永远无法被确认（confirm 按 duty_id 取不到原值日），计入只会让红点永远不灭；
      // ② 不再按班过滤 —— 与 adjust.pendingList（v0.7.25 起超管跨班可见）口径一致，
      //    否则「主页计数 > 0、待确认列表为空」。列表能看到的 = 计数能数到的。
      /* P1-5：第二批并行 —— 待办计数与未读语音通知互不依赖。 */
      const superUser = guard.isSuper(me);
      const badgeTasks = [
        pool.query(
          superUser
            ? `SELECT COUNT(*) AS n FROM swap_request sr
                JOIN duty d ON d.id = sr.duty_id
              WHERE sr.status IN ('PENDING_PEER','PENDING_ADMIN')
                /* P1-6：超时的 PENDING_PEER 读时视为已过期，不再计入待办 */
                AND NOT (sr.status = 'PENDING_PEER' AND sr.expire_at < NOW())`
          : `SELECT COUNT(*) AS n FROM swap_request sr
              JOIN duty d ON d.id = sr.duty_id
              WHERE ((sr.to_member = ? AND sr.status = 'PENDING_PEER' AND sr.expire_at >= NOW())
                 OR (sr.from_member = ? AND sr.status IN ('PENDING_PEER','PENDING_ADMIN')))`,
          superUser ? [] : [me.id, me.id]
        ).then(r => r[0]),
        // 未读语音通知：LEFT JOIN notice_read 一次过滤已读，消灭原 for 循环里逐条 SELECT 1。
        pool.query(
          `SELECT n.id, n.duration_ms, n.created_at, n.week, m.name AS publisherName, a.audit_status, a.file_id
             FROM notice n
             JOIN member m ON m.id = n.publisher_id
             JOIN attachment a ON a.id = n.audio_id
             LEFT JOIN notice_read nr ON nr.notice_id = n.id AND nr.member_id = ?
            WHERE n.class_id = ? AND a.audit_status != 'BLOCKED' AND nr.notice_id IS NULL
            ORDER BY n.id DESC LIMIT 5`, [me.id, classId]
        ).then(r => r[0])
      ];
      const [pending, notices] = await Promise.all(badgeTasks);
      let unreadNotice = null;
      for (const n of notices) {
          let audioUrl = '';
          try {
            const t = await cloud.getTempFileURL({ fileIdList: [n.file_id] });
            const f = (t.fileList || [])[0];
            audioUrl = (f && f.tempFileURL) || '';
          } catch (e) { /* 取链失败不影响首页 */ }
          unreadNotice = {
            id: n.id,
            durationMs: n.duration_ms,
            publisherName: n.publisherName,
            createdAt: String(n.created_at).slice(0, 16),
            audioReady: n.audit_status === 'PASS',
            url: audioUrl,
            week: n.week || null
          };
          break;
      }

      return {
        today,
        tomorrow,
        currentWeek: wk,
        // 班级全称（2026-10-09）：首页课堂情况弹层用。空串兜底（查不到就让前端显示占位）。
        className,
        myDuty,
        /* 1.0.8.84 首页 Hero：明天值日 + 我的课前演讲（今天/明天，已发布）
           2026-12-06：今明为空时追加 myNextDuty（未来最近一次已发布值日）与未来 7 天已发布演讲 */
        myTomorrowDuty,
        myNextDuty,
        mySpeech,
        sessions: todaySessions,
        tomorrowSessions,
        pendingSwapCount: Number(pending[0].n) || 0,
        unreadNotice,
        isAdmin: guard.isAdmin(ctx.member),
        // 微信提醒「额度耗尽」标记（v0.7.15）：cron 发订阅消息吃到 43101 时由 cron-weekly 置 1。
        // 首页据此把提醒悬浮胶囊换成「微信提醒已失效，点此重新开启」，把同学拉回来再授权。
        member: { id: me.id, name: me.name, groupTag: me.group_tag, remindBlock: Number(me.remind_block) === 1 }
      };
    }
  },

  /** 确认完成（含补录：过期 ≤ 3 天）。前端已不调用，保留以兼容历史数据。 */
  confirm: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireBind(ctx);
      const admin = guard.isAdmin(ctx.member);
      const dutyId = Number(payload.dutyId);
      const classId = guard.classIdOf(ctx);
      const pool = getPool();
      const cfg = await week.getConfig(pool, classId);
      const periods = week.periodMap(cfg);
      const [rows] = await pool.query('SELECT * FROM duty WHERE id = ? AND class_id = ?', [dutyId, classId]);
      const duty = rows[0];
      if (!duty) throw new BizError(41001, '值日不存在');
      if (duty.member_id !== me.id && !admin) throw new BizError(40003, '仅能操作自己的值日');
      const eff = week.effectiveStatus(duty, periods);
      if (!['PENDING', 'ONGOING', 'EXPIRED'].includes(eff)) throw new BizError(41001, '当前状态不可确认');
      const dateStr = String(duty.class_date).slice(0, 10);
      const today = week.todayStr();
      // 补录窗口天数：远程配置 schedule_rules.makeup_days（默认 3），超管后台可调，免代码改。
      const [[mdRow]] = await pool.query('SELECT makeup_days FROM schedule_rules WHERE class_id = ?', [classId]);
      const makeupDays = (mdRow && Number(mdRow.makeup_days) >= 0) ? Number(mdRow.makeup_days) : 3;
      if (eff === 'EXPIRED' && new Date(today + 'T00:00:00+08:00').getTime() - new Date(dateStr + 'T00:00:00+08:00').getTime() > makeupDays * DAY_MS) {
        throw new BizError(40007, '已超过可补录时间（' + makeupDays + ' 天内可补录）');
      }
      await pool.query("UPDATE duty SET status = 'DONE', done_at = ? WHERE id = ?", [week.nowStamp(), dutyId]);
      await pool.query(
        'INSERT INTO duty_log (duty_id, operator_id, action, from_member) VALUES (?,?,?,?)',
        [dutyId, me.id, 'DONE', duty.member_id]
      );
      return {};
    }
  },

  /** 撤销完成：当日 23:59 前。前端已不调用，保留以兼容历史数据。 */
  undoConfirm: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireBind(ctx);
      const admin = guard.isAdmin(ctx.member);
      const dutyId = Number(payload.dutyId);
      const pool = getPool();
      const [rows] = await pool.query('SELECT * FROM duty WHERE id = ?', [dutyId]);
      const duty = rows[0];
      if (!duty) throw new BizError(41001, '值日不存在');
      if (duty.member_id !== me.id && !admin) throw new BizError(40003, '仅能操作自己的值日');
      if (duty.status !== 'DONE') throw new BizError(41001, '当前状态不可撤销');
      const doneDate = String(duty.done_at || '').slice(0, 10);
      if (doneDate !== week.todayStr()) throw new BizError(41001, '已过当日，不能撤销');
      await pool.query("UPDATE duty SET status = 'PENDING', done_at = NULL WHERE id = ?", [dutyId]);
      await pool.query(
        'INSERT INTO duty_log (duty_id, operator_id, action, from_member) VALUES (?,?,?,?)',
        [dutyId, me.id, 'UNDO', duty.member_id]
      );
      return {};
    }
  },

  /** 我的值日统计：本学期总次数 / 待值日 / 已结束（过去的日期） */
  myStats: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireBind(ctx);
      const classId = guard.classIdOf(ctx);
      const pool = getPool();
      // ⚠️ 必须与 myList 走同一条派生链（deriveMyDuties）—— 不要再自行 SQL 数 duty.status：
      //    该列在库里恒为 'PENDING'，直接 SUM 会得到「待值日 = 全部、已结束 = 0」。
      const list = await deriveMyDuties(pool, classId, me.id);
      let pendingCount = 0;
      let expiredCount = 0;
      for (const d of list) {
        const b = dutyBucket(d.status);
        if (b === 'pending') pendingCount++;
        else if (b === 'past') expiredCount++;
      }
      const [sw] = await pool.query(
        "SELECT COUNT(*) AS n FROM swap_request WHERE from_member = ? AND status IN ('PENDING_PEER','PENDING_ADMIN','DONE')", [me.id]
      );
      return {
        termCount: list.length,
        pendingCount,
        expiredCount,
        applyCount: Number(sw[0].n) || 0
      };
    }
  },

  /**
   * 我的值日明细列表（需求：「我的」页「待值日 / 已结束」数字可点开查看具体条目）。
   * 只读清单：每条返回 日期 + 时间段 + 课程 + 教室 + 状态；前端不可点。
   * type: all（默认，全部）/ pending（待值日+进行中）/ past（已过期+已完成）。
   * 时间段对「保洁课次（CLEAN）」返回 null，前端统一显示「18点前」。
   */
  myList: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireBind(ctx);
      const type = (payload && payload.type) || 'all'; // all | pending | past
      const classId = guard.classIdOf(ctx);
      const pool = getPool();
      // 与 myStats 同源（deriveMyDuties + dutyBucket）——
      // 保证「顶部数字」与「弹层明细条数」永远相等。
      const all = await deriveMyDuties(pool, classId, me.id);
      const list = (type === 'all') ? all : all.filter(d => dutyBucket(d.status) === type);
      return { list };
    }
  },

  /** 值日详情（Sheet 数据）：值日信息 + 同节次同伴 + 操作日志（不含照片） */
  detail: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireBind(ctx);
      const dutyId = Number(payload.dutyId);
      const classId = guard.classIdOf(ctx);
      const pool = getPool();
      /* v1.0.8.72：详情加载加速 —— 原实现 7-10 次 DB 往返**全串行**（用户反馈「点开很慢」）。
         第一批 4 项互相独立（班级配置 / 主记录 / 调课表 / 操作日志），改 Promise.all 并行；
         peers 与 reassign 依赖主记录 d，放第二批。鉴权 getContext 在路由层，不在这里。 */
      const [cfgResult, calResult, rowsResult, shiftsResult, logsResult, clsResult] = await Promise.all([
        week.getConfig(pool, classId),
        week.loadCalendar(pool),
        pool.query(
          `SELECT d.*, s.day_of_week, s.period, s.group_scope, s.week_rule, s.kind AS sessionKind,
                  c.name AS courseName, c.room, c.teacher,
                  m.name AS memberName, m.group_tag AS memberGroup, m.student_no
             FROM duty d
             JOIN session s ON s.id = d.session_id
             JOIN course c ON c.id = s.course_id
             JOIN member m ON m.id = d.member_id
            WHERE d.id = ? AND d.class_id = ?`, [dutyId, classId]
        ),
        week.loadSessionShifts(pool, classId),
        pool.query(
          `SELECT l.action, l.created_at, m.name AS operatorName, l.from_member, l.to_member
             FROM duty_log l LEFT JOIN member m ON m.id = l.operator_id
            WHERE l.duty_id = ? ORDER BY l.id DESC LIMIT 10`, [dutyId]
        ),
        // 班级全称（2026-12-02）：值日详情弹层「复制值日详情」要拼「上课班级：示例专业A1班」。
        // 前端其它常驻接口都不返回班级名，只能在这里顺手多查一行（与首批并行，零额外往返）。
        pool.query('SELECT name FROM `class` WHERE id = ?', [classId])
      ]);
      const cfg = cfgResult;
      const cal = calResult;
      const rows = rowsResult[0];
      const logs = logsResult[0];
      const className = (clsResult[0] && clsResult[0][0] && clsResult[0][0].name) || '';
      const periods = week.periodMap(cfg);
      if (!rows.length) throw new BizError(41001, '值日不存在');
      const d = rows[0];
      // 临时调课后的真实落位（节次可能变了；duty 表里没有节次这一列）
      // 2026-11-11：跨周搬移行用 dutySlotOf 反查补课格，裸 resolveSlot 会退回源周节次
      // 2026-11-20：调课表已在上批并行取回，shiftsResult 直接复用，不再单独 await
      const slot = week.dutySlotOf(d, shiftsResult, d.week, cfg, cal)
        || { day: d.day_of_week, period: d.period };
      // 第二批：peers 依赖 d.session_id/week，与上面的结果无依赖但只能现在查
      const [peers] = await pool.query(
        `SELECT m.name, m.group_tag, m.student_no, d.status FROM duty d JOIN member m ON m.id = d.member_id
          WHERE d.session_id = ? AND d.week = ? AND d.class_id = ? AND d.status != 'SWAPPED_OUT'`, [d.session_id, d.week, classId]
      );
      /**
       * 这条值日是不是「被换人换上来的」？是的话，超级管理员可以在详情里一键还原。
       * 换人是**原地替换**（只有这一条值日记录），所以按 duty_id 反查即可；
       * 再加 `to_member = 当前值日人` 是为了防止「这条值日之后又被换过」时
       * 还给出一个会覆盖后续操作的还原按钮。
       */
      let reassign = null;
      if (guard.isSuper(me)) {
        const [rr] = await pool.query(
          'SELECT id, from_member FROM duty_reassign WHERE duty_id = ? AND to_member = ? AND undone = 0 ORDER BY id DESC LIMIT 1',
          [d.id, d.member_id]
        );
        if (rr.length) {
          const [fm] = await pool.query('SELECT name FROM member WHERE id = ?', [rr[0].from_member]);
          reassign = {
            reassignId: rr[0].id,
            fromMemberId: rr[0].from_member,
            fromName: (fm[0] && fm[0].name) || '原值日同学'
          };
        }
      }
      return {
        reassign,
        className,
        duty: {
          id: d.id, dutyId: d.id, week: d.week, sessionId: d.session_id,
          classDate: String(d.class_date).slice(0, 10),
          dayOfWeek: slot.day, period: slot.period,
          periodTime: (d.sessionKind === 'CLEAN') ? null : (periods[slot.period] || null),
          courseName: d.courseName, room: d.room || '', teacher: d.teacher || '',
          groupScope: d.group_scope, weekRule: d.week_rule,
          // CLEAN = 保洁课次（打扫 410）→ 前端显示「18点前」而不是「第 4 节」
          // （kind 是 session 表的列，SQL 里已 AS sessionKind，不要写成 d.kind）
          kind: d.sessionKind || 'COURSE',
          memberId: d.member_id, name: d.memberName, groupTag: d.memberGroup,
          seq: week.seqOf(d.student_no),
          status: week.effectiveStatus(d, periods),
          isMine: d.member_id === me.id
        },
        peers: peers.map(p => ({ name: p.name, groupTag: p.group_tag, seq: week.seqOf(p.student_no), status: p.status })),
        logs: logs.map(l => ({
          action: l.action,
          operatorName: l.operatorName || '系统',
          createdAt: String(l.created_at).slice(0, 16)
        }))
      };
    }
  },

  /** 扫码播放：按 noticeId 取语音（只读，任何已绑定成员可听） */
  noticeAudio: {
    auth: { needBind: true },
    handler: async (payload) => {
      const noticeId = Number(payload.noticeId);
      if (!noticeId) throw new BizError(41001, '参数错误');
      const pool = getPool();
      const [rows] = await pool.query(
        `SELECT n.id, n.duration_ms, n.created_at, m.name AS publisherName, a.file_id, a.audit_status
           FROM notice n
           JOIN member m ON m.id = n.publisher_id
           JOIN attachment a ON a.id = n.audio_id
          WHERE n.id = ? LIMIT 1`, [noticeId]
      );
      const n = rows[0];
      if (!n) throw new BizError(41001, '语音不存在或已删除');
      if (n.audit_status === 'BLOCKED') throw new BizError(43001, '该语音未通过内容审核');
      let url = '';
      try {
        const t = await cloud.getTempFileURL({ fileIdList: [n.file_id] });
        const f = (t.fileList || [])[0];
        url = (f && f.tempFileURL) || '';
      } catch (e) { /* ignore */ }
      if (!url) throw new BizError(41002, '语音读取失败，请稍后重试');
      return {
        noticeId: n.id,
        url,
        durationMs: n.duration_ms,
        publisherName: n.publisherName,
        createdAt: String(n.created_at).slice(0, 16)
      };
    }
  }
};

exports.main = async (event) => {
  let action;
  try {
    action = event && event.action;
    const route = routes[action];
    if (!route) return fail(41001, '未知操作');
    const payload = (event && event.payload) || {};
    const ctx = await guard.getContext(event);
    await reviewDemo.gateDemoWrite(getPool(), guard, ctx, action);   // 演示班级只读硬闸
    if (route.auth && route.auth.needBind) guard.requireBind(ctx);
    if (route.auth && route.auth.needAdmin) guard.requireAdmin(ctx);
    const data = await route.handler(payload, ctx);
    return ok(data);
  } catch (e) {
    if (e && e.errCode) return fail(e.errCode, e.errMsg, e.data);
    console.error('[duty] unhandled', action, e);
    return fail(50000, '服务开小差了，请稍后重试');
  }
};
