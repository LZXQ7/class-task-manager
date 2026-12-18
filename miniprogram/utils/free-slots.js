
function occupies(c, group) {
  if (!c) return false;
  if (group === 'A' || group === 'B') {
    const scope = c.groupScope;
    return !scope || scope === 'ALL' || scope === group;
  }
  return true;
}

function findFreeSlots(courses, dates, periods, group) {
  const list = courses || [];
  const g = group === 'A' || group === 'B' ? group : 'ALL';
  const slots = [];
  (dates || []).forEach((d) => {
    if (!d || d.isHoliday) return;
    const dow = Number(d.dow);
    if (!Number.isFinite(dow)) return;
    (periods || []).forEach((p0) => {
      const p = Number(p0 && p0.p);
      if (!Number.isFinite(p)) return;
      const busy = list.some(c => c && !c.movedOut && !c.isHoliday &&
        Number(c.dayOfWeek) === dow && Number(c.period) === p && occupies(c, g));
      if (busy) return;
      const short = d.short || ('周' + dow);
      slots.push({
        key: 'f' + dow + '-' + p,
        dow,
        short,
        day: d.day || '',
        p,
        label: short + ' 第' + p + '节'
      });
    });
  });
  return slots;
}

function buildFreeSlotText(slot, week) {
  if (!slot) return '';
  const w = Number(week) > 0 ? ('第' + Number(week) + '周 · ') : '';
  const when = slot.short || ('周' + slot.dow);
  return w + when + ' 第' + slot.p + '节 · 空课';
}

module.exports = { findFreeSlots, buildFreeSlotText };
