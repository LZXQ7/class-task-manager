/**
 * 排班缺口快筛与选人软提示（2026-12-07 方案二）
 * ------------------------------------------------------------
 * manual（手动值日）与 speech（演讲排班）两页**共用这一份纯函数**，
 * 而不是各写一份——M1 同源多点漏改在两页同构场景里是最高发风险。
 *
 * 只读展示层：不修改传入的 days、不写 storage、不参与保存/发布的数据口径。
 * 缺口筛选只改变「看到的课次」，发布时仍用后端返回的全量数据。
 */
const memberSearch = require('../../utils/member-search');

/** 单个槽位需要几个人：值日读 dutyCount，演讲读 need（缺字段按 1 人兜底） */
function slotNeed(s, kind) {
  const raw = kind === 'speech'
    ? (s && s.need != null ? s.need : s && s.dutyCount)
    : (s && s.dutyCount);
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

/**
 * 从当周 days 派生缺口数与「只看未满」展示列表。
 * 返回全新的 days 副本，原始 days 一字不动。
 */
function deriveGaps(days, kind) {
  const list = Array.isArray(days) ? days : [];
  let unfilledCount = 0;
  const activeDays = list.map((d) => {
    const sessions = (d.sessions || []).map((s) => {
      const need = slotNeed(s, kind);
      const have = (s.members || []).length;
      const gap = Math.max(0, need - have);
      if (gap > 0) unfilledCount += gap;
      return Object.assign({}, s, { need, gap, unfilled: gap > 0 });
    });
    return Object.assign({}, d, {
      sessions,
      dayUnfilled: sessions.reduce((sum, s) => sum + s.gap, 0)
    });
  });
  return { unfilledCount, activeDays };
}

/** 选人器软提示：当周每人「当天已有 / 本周已排 N 次」 */
function loadHints(days, date) {
  const map = {};
  (Array.isArray(days) ? days : []).forEach((d) => {
    (d.sessions || []).forEach((s) => {
      (s.members || []).forEach((m) => {
        const id = Number(m.memberId);
        if (!id) return;
        const row = map[id] || (map[id] = { today: 0, week: 0 });
        row.week += 1;
        if (d.date === date) row.today += 1;
      });
    });
  });
  return map;
}

/** 把软提示拼成 name-autocomplete 可搜索的 sub 文本（保留调用方原有的 base 文案） */
function hintSub(base, hint) {
  const h = hint || { today: 0, week: 0 };
  return (base ? base + ' · ' : '') +
    '今天已有 ' + h.today + ' 次 · 本周已排 ' + h.week + ' 次';
}

/**
 * 本周未排前置：按 week 次数升序稳定排序。
 * 只排序、不置灰——特殊连排场景允许继续选（本人明确不强硬阻断）。
 */
function sortByLoad(items, hints) {
  return (items || []).slice().map((it, i) => ({
    it, i, w: Number(((hints || {})[it.id] || {}).week) || 0
  })).sort((a, b) => (a.w - b.w) || (a.i - b.i)).map((x) => x.it);
}

/**
 * 2026-12-31 方案1：选人弹层可选置顶 + 本周未排直选（双页同源只读展示层）
 * ------------------------------------------------------------
 * 对标 Jira/Linear 指派器「可用优先置顶 + 空搜索直出推荐」与排班换班「仅看本周空闲」。
 * 保留 sortByLoad 签名与行为一字不动（既有门禁锚点），另起纯函数派生直点列表：
 *   - 可选成员（!disabled）严格置顶、不可选（请假/跨组/已在本课）沉底；
 *   - 同组内按本周已排次数升序稳排（原下标保序），不改入参；
 *   - filterMode: unassigned（本周 0 次且可选）/ available（全部可选）/ all（全班）；
 *   - 返回 { list, counts: { unassigned, available, all } }，供三态轻胶囊与计数。
 */
function derivePickerQuickList(items, hints, filterMode) {
  /* 过滤/跳过 null 或 undefined 空元素，防 weekOf(it) 裸读 it.id 抛 TypeError 崩溃（M3） */
  const arr = (Array.isArray(items) ? items : []).filter((it) => it != null);
  const h = hints || {};
  const weekOf = (it) => Number((h[it.id] || {}).week) || 0;
  const counts = { unassigned: 0, available: 0, all: arr.length };
  arr.forEach((it) => {
    if (it && !it.disabled) {
      counts.available += 1;
      if (weekOf(it) === 0) counts.unassigned += 1;
    }
  });
  const mode = ['unassigned', 'available', 'all'].indexOf(filterMode) >= 0 ? filterMode : 'unassigned';
  const list = arr.map((it, i) => ({
    it, i, w: weekOf(it), off: !!it.disabled
  })).filter((x) => {
    if (mode === 'all') return true;
    if (x.off) return false;
    return mode === 'available' ? true : x.w === 0;
  }).sort((a, b) => (Number(a.off) - Number(b.off)) || (a.w - b.w) || (a.i - b.i))
    .map((x) => x.it);
  return { list, counts };
}

/**
 * 按人查排（2026-12-21 方案3 · 双页同源只读展示层）
 * ------------------------------------------------------------
 * 对标 Jira/Linear 看板按负责人过滤 + Notion/Airtable 视图过滤不改源：
 * 只在展示副本上收窄课次、为命中成员打 matched:true，绝不改动 daysRaw / 发布数据。
 * 复用全站 member-search 的姓名/序号匹配口径（M1 单一真源），manual 与 speech 共用本函数。
 * 返回 { activeDays, matchCount, sessionCount, hasKw }：matchCount=命中人次，sessionCount=命中场次。
 */
function filterBoardByPerson(days, kw) {
  const key = String(kw == null ? '' : kw).trim();
  const list = Array.isArray(days) ? days : [];
  if (!key) return { activeDays: list.slice(), matchCount: 0, sessionCount: 0, hasKw: false };
  let matchCount = 0;
  let sessionCount = 0;
  const activeDays = [];
  list.forEach((d) => {
    const sessions = [];
    (d.sessions || []).forEach((s) => {
      const members = s.members || [];
      const hits = memberSearch.displayMembers(members, key);
      if (!hits.length) return;
      sessionCount += 1;
      matchCount += hits.length;
      // 只做课次级收窄：保留命中课次内完整 members 副本（同场搭档不裁掉），
      // 用 Set 仅给命中成员打 matched:true、未命中搭档打 matched:false。
      // 裁成员会让 openPicker 的 inSession 丢同场搭档、full/countText 与后端 countText 分裂（暗卷实锤）。
      const hitSet = new Set(hits);
      sessions.push(Object.assign({}, s, {
        members: members.map((m) => Object.assign({}, m, { matched: hitSet.has(m) }))
      }));
    });
    if (!sessions.length) return;
    activeDays.push(Object.assign({}, d, { sessions }));
  });
  return { activeDays, matchCount, sessionCount, hasKw: true };
}

/**
 * 2026-12-23 方案2：本周负荷分布与未排人员速查（双页同源只读展示层）
 * ------------------------------------------------------------
 * 对标团队看板成员工作量面板与排班工具发布前负荷体检：按次数降序标高负荷、
 * 零负荷分组可筛、点已排同学联动定位。绝不改动 daysRaw 与发布全量口径。
 * 派生：①本周已排（按次数降序、序号稳排，≥2 次 heavy 标）
 *      ②本周未排（过滤 X 组/无效项，支持 ALL/A/B 分组切换）
 *      ③负荷摘要（已排/未排人数、总人次、高负荷人数）。
 */
function deriveWorkload(daysRaw, roster, group) {
  const days = Array.isArray(daysRaw) ? daysRaw : [];
  const people = Array.isArray(roster) ? roster : [];
  const countById = {};
  const nameById = {};
  days.forEach((d) => {
    (d.sessions || []).forEach((s) => {
      (s.members || []).forEach((m) => {
        const id = Number(m && (m.memberId != null ? m.memberId : m.id));
        if (!id) return;
        countById[id] = (countById[id] || 0) + 1;
        if (!nameById[id]) nameById[id] = String((m && m.name) || '');
      });
    });
  });
  const seqOf = (r) => {
    const v = Number(r && r.seq);
    return Number.isFinite(v) && v > 0 ? v : 0;
  };
  const rowOf = (r, id, count) => {
    const seq = seqOf(r);
    return {
      id, name: String((r && r.name) || nameById[id] || ''),
      seq, seqText: seq ? String(seq) : '·',
      groupTag: String((r && r.groupTag) || ''),
      count, heavy: count >= 2
    };
  };
  const scheduled = Object.keys(countById).map((k) => {
    const id = Number(k);
    const r = people.find((p) => p && Number(p.id) === id) || {};
    return rowOf(r, id, countById[id]);
  }).sort((a, b) => (b.count - a.count) || (a.seq - b.seq) || a.name.localeCompare(b.name));

  const g = String(group == null ? 'ALL' : group);
  const unscheduled = people.filter((r) => {
    const id = Number(r && r.id);
    if (!id || !r || !r.name || r.groupTag === 'X') return false;
    if (countById[id]) return false;
    return g === 'A' || g === 'B' ? String(r.groupTag || '') === g : true;
  }).map((r) => rowOf(r, Number(r.id), 0))
    .sort((a, b) => (a.seq - b.seq) || a.name.localeCompare(b.name));

  const heavyCount = scheduled.filter((x) => x.heavy).length;
  const totalAssignments = scheduled.reduce((v, x) => v + x.count, 0);
  return {
    scheduled,
    unscheduled,
    summary: {
      scheduledPeople: scheduled.length,
      unscheduledPeople: unscheduled.length,
      totalAssignments,
      heavyCount,
      text: '已排 ' + scheduled.length + ' 人 · 未排 ' + unscheduled.length + ' 人 · 共 '
        + totalAssignments + ' 人次 · 高负荷 ' + heavyCount + ' 人'
    }
  };
}

/**
 * 2026-12-27 方案3：请假与同日连排冲突预警（双页同源只读展示层）
 * ------------------------------------------------------------
 * 对标团队排班系统「行内冲突徽章 + 互斥冲突快筛 + 发布前软确认体检」。
 * 基于已下发 day.leaveIds（演讲页缺省 [] 自动降级）与当日各课次 members，
 * 识别「先排后批假（memberId 命中 day.leaveIds）」与「同日连排（同一人当日出现 ≥2 场）」，
 * 只在展示副本给成员挂 conflictBadge/conflictCls 与课次挂 hasConflict，
 * 绝不改 daysRaw 与 openPicker 全量对调候选，不阻断特殊连排场景。
 * 返回 { activeDays, leaveConflictPeople, sameDayPairs, conflictSessions,
 *        leaveMemberIds, sameDayMemberIds }。
 * sameDayPairs 按「日期 + 人」计处数（对齐文案「N 处同日连排」），
 * sameDayMemberIds 仍按人跨全周去重（供按人统计口径）。
 */
function deriveBoardConflicts(daysRaw, kind) {
  const list = Array.isArray(daysRaw) ? daysRaw : [];
  const leaveSetAll = {};
  const sameDayAll = {};
  const sameDayPairSeen = {};
  let conflictSessions = 0;
  const memberIdOf = (m) => Number(m && (m.memberId != null ? m.memberId : m.id)) || 0;
  const activeDays = list.map((d) => {
    const leaveIds = Array.isArray(d.leaveIds) ? d.leaveIds : [];
    const leaveSet = {};
    leaveIds.forEach((id) => { const n = Number(id); if (n) leaveSet[n] = true; });
    const dayCount = {};
    (d.sessions || []).forEach((s) => {
      (s.members || []).forEach((m) => {
        const id = memberIdOf(m);
        if (id) dayCount[id] = (dayCount[id] || 0) + 1;
      });
    });
    const sessions = (d.sessions || []).map((s) => {
      let hasConflict = false;
      const members = (s.members || []).map((m) => {
        const id = memberIdOf(m);
        const onLeave = !!id && !!leaveSet[id];
        const dayN = id ? (dayCount[id] || 0) : 0;
        const sameDay = dayN >= 2;
        let conflictBadge = '';
        let conflictCls = '';
        if (onLeave) { conflictBadge = '请假'; conflictCls = 'red'; }
        else if (sameDay) { conflictBadge = '同日×' + dayN; conflictCls = 'orange'; }
        if (conflictBadge) {
          hasConflict = true;
          if (onLeave) leaveSetAll[id] = true;
          if (sameDay) {
            sameDayAll[id] = true;
            sameDayPairSeen[d.date + ':' + id] = true;
          }
        }
        return Object.assign({}, m, {
          conflictBadge: conflictBadge, conflictCls: conflictCls,
          conflictOnLeave: onLeave, conflictSameDay: sameDay
        });
      });
      if (hasConflict) conflictSessions += 1;
      return Object.assign({}, s, { members: members, hasConflict: hasConflict });
    });
    return Object.assign({}, d, { sessions: sessions, dayHasConflict: sessions.some((s) => s.hasConflict) });
  });
  return {
    activeDays: activeDays,
    leaveConflictPeople: Object.keys(leaveSetAll).length,
    sameDayPairs: Object.keys(sameDayPairSeen).length,
    conflictSessions: conflictSessions,
    leaveMemberIds: Object.keys(leaveSetAll).map(Number),
    sameDayMemberIds: Object.keys(sameDayAll).map(Number)
  };
}

/**
 * 2027-01-02 方案1：双向对调按日快筛与直选列表（双页同源只读展示层）
 * ------------------------------------------------------------
 * 对标排班换班市场与看板按日分栏直选：从 SWAP 候选派生「全部 + 有课日」胶囊 tabs
 * 与对应直选列表，过滤空/无效项、不改入参；dayKey 默认 'ALL'，传入无效键回落 'ALL'。
 * 与 derivePickerQuickList（仅 ADD/REASSIGN）严格隔离，互不影响。
 */
function deriveSwapQuickView(candidates, dayKey) {
  const arr = (Array.isArray(candidates) ? candidates : []).filter((it) => {
    if (it == null || it.id == null) return false;
    const s = String(it.id).trim();
    return /^\d+$/.test(s) && Number(s) > 0;
  });
  const seen = {};
  const tabs = [{ key: 'ALL', text: '全部', count: arr.length }];
  arr.forEach((it) => {
    const k = it.dayKey != null ? String(it.dayKey) : '';
    if (!k || seen[k]) return;
    seen[k] = true;
    tabs.push({ key: k, text: String(it.dayLabel || k), count: 0 });
  });
  tabs.forEach((t) => {
    if (t.key !== 'ALL') t.count = arr.filter((x) => String(x.dayKey) === t.key).length;
  });
  const raw = dayKey == null ? 'ALL' : String(dayKey);
  const key = raw === 'ALL' || seen[raw] ? raw : 'ALL';
  const list = key === 'ALL' ? arr.slice() : arr.filter((x) => String(x.dayKey) === key);
  return { tabs, dayKey: key, list };
}

module.exports = {
  slotNeed, deriveGaps, loadHints, hintSub, sortByLoad, derivePickerQuickList, deriveSwapQuickView, filterBoardByPerson, deriveWorkload, deriveBoardConflicts
};
