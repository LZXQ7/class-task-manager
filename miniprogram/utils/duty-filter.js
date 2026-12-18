const ms = require('./member-search');

function filterDutyDays(days, keyword) {
  const kw = String(keyword == null ? '' : keyword).trim();
  if (!kw) return days;
  const out = [];
  (days || []).forEach((d) => {
    if (!d) return;
    const merged = (d.mergedDuties || []).map((g) => Object.assign({}, g, {
      members: ms.displayMembers(g.members || [], kw)
    })).filter((g) => g.members.length > 0);
    if (!merged.length) return;
    const count = merged.reduce((n, g) => n + g.members.length, 0);
    out.push(Object.assign({}, d, {
      mergedDuties: merged,
      totalText: count + ' 人'
    }));
  });
  return out;
}

function filterSpeechDays(days, keyword) {
  const kw = String(keyword == null ? '' : keyword).trim();
  if (!kw) return days;
  const pick = (groups) => (groups || []).map((g) => Object.assign({}, g, {
    people: ms.displayMembers(g.people || [], kw)
  })).filter((g) => g.people.length > 0);
  const out = [];
  (days || []).forEach((d) => {
    if (!d) return;
    const amGroups = pick(d.amGroups);
    const pmGroups = pick(d.pmGroups);
    if (!amGroups.length && !pmGroups.length) return;
    out.push(Object.assign({}, d, { amGroups, pmGroups }));
  });
  return out;
}

module.exports = { filterDutyDays, filterSpeechDays };
