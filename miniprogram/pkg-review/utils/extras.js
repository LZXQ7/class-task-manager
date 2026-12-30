/**
 * 全局秒搜 + 考前急救小抄纯函数真源（浏览器 Cmd+K / window.print 能力的小程序平替）。
 */
const C = require('./core');
const D = C.D;

function searchAll(kw) {
  const q = String(kw || '').trim().toLowerCase();
  const hits = [];
  D.CHAPTERS.forEach(function (c) {
    const hay = (c.num + ' ' + c.title + ' ' + c.short + ' ' + c.plain + ' ' + c.points.join(' ')).toLowerCase();
    if (!q || hay.indexOf(q) >= 0) hits.push({
      kind: '章节', color: 'red', title: c.num + ' ' + c.title, desc: c.plain,
      action: { view: 'map', detailCh: c.id }
    });
  });
  D.CONCEPTS.forEach(function (c) {
    const hay = (c.title + ' ' + c.plain + ' ' + c.standard + ' ' + c.exam).toLowerCase();
    if (q && hay.indexOf(q) >= 0) hits.push({
      kind: '概念卡', color: 'gold', title: c.title + '（' + C.chShort(c.ch) + '）', desc: c.standard,
      action: { view: 'cards', cardCh: 'ALL', cardKw: c.title }
    });
  });
  D.TIMELINE.forEach(function (t) {
    const hay = (t.y + ' ' + t.tag + ' ' + t.desc).toLowerCase();
    if (q && hay.indexOf(q) >= 0) hits.push({
      kind: '时间轴', color: 'blue', title: t.y + ' · ' + t.tag, desc: t.desc,
      action: { view: 'visual', visualTab: 'timeline' }
    });
  });
  D.COMPARE.forEach(function (c) {
    const hay = (c.title + ' ' + c.note + ' ' + JSON.stringify(c.rows)).toLowerCase();
    if (q && hay.indexOf(q) >= 0) hits.push({
      kind: '易混对比', color: 'purple', title: c.title, desc: c.note,
      action: { view: 'visual', visualTab: 'compare' }
    });
  });
  D.CLAIMS.forEach(function (c) {
    const hay = (c.text + ' ' + c.why).toLowerCase();
    if (q && hay.indexOf(q) >= 0) hits.push({
      kind: '重点论断', color: 'green', title: c.text.slice(0, 44), desc: c.why,
      action: { view: 'visual', visualTab: 'claims', claimsCh: c.ch }
    });
  });
  if (q) {
    C.allActivePool().forEach(function (item) {
      const hay = (item.q + ' ' + item.explain + ' ' + (item.tag || '')).toLowerCase();
      if (hay.indexOf(q) >= 0) hits.push({
        kind: item.fromGen ? '类似题' : '练习题', color: 'blue',
        title: item.q.slice(0, 55), desc: item.explain,
        action: { view: 'quiz', singleId: item.id }
      });
    });
  }
  return hits.slice(0, 30);
}
function buildCheatSheet(S, nowMs) {
  const lines = [];
  lines.push('《习近平新时代中国特色社会主义思想概论》考前急救小抄（' + C.todayStr(nowMs) + '）');
  lines.push('考试口径：单选 → 多选 → 论述 → 资料分析（无选项）→ 作文（无简答/无判断）｜距考 ' + C.daysToExam(nowMs) + ' 天｜2030前碳达峰、2060碳中和');
  lines.push('');
  lines.push('一、主观题三大方向骨架（12-24 老师明确点名）');
  D.META.threeDirections.forEach(function (d) { lines.push('· ' + d.ch + ' · ' + d.title + '：' + d.key); });
  lines.push('');
  lines.push('二、高频时间轴与老师 8 条硬规则');
  D.TIMELINE.slice(0, 12).forEach(function (t) { lines.push('· ' + t.y + '：' + t.tag + '（' + t.desc.slice(0, 36) + '）'); });
  D.META.teacherRules.forEach(function (r, i) { lines.push((i + 1) + '. ' + r); });
  lines.push('');
  const wrongIds = C.activeStatIds(S, S.wrong);
  lines.push('三、个人当前错题急救清单（共 ' + wrongIds.length + ' 道）');
  if (!wrongIds.length) lines.push('当前无错题记录，可先做一轮摸底或模考后再看个人错题清单。');
  wrongIds.slice(0, 18).forEach(function (id, i) {
    const q = C.findAnyQuestion(id);
    if (!q) return;
    const ans = (q.type === 'single' || q.type === 'multi')
      ? q.answer.map(function (idx) { return q.options[idx]; }).join('；')
      : (q.answerText || []).slice(0, 2).join('；');
    lines.push((i + 1) + '. [' + C.chShort(q.ch) + '] ' + q.q.slice(0, 95) + '  答：' + ans);
  });
  return lines.join('\n');
}

module.exports = { searchAll, buildCheatSheet };
