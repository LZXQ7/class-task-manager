/**
 * 排班缺口快筛与选人软提示（2026-12-07 方案二）
 * ------------------------------------------------------------
 * manual（手动值日）与 speech（演讲排班）两页**共用这一份纯函数**，
 * 而不是各写一份——M1 同源多点漏改在两页同构场景里是最高发风险。
 *
 * 只读展示层：不修改传入的 days、不写 storage、不参与保存/发布的数据口径。
 * 缺口筛选只改变「看到的课次」，发布时仍用后端返回的全量数据。
 */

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

module.exports = { slotNeed, deriveGaps, loadHints, hintSub, sortByLoad };
