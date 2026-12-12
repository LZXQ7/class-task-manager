/**
 * 选人即时搜索（值日详情弹层 / 演讲换人弹层共用，纯函数、无副作用）
 * ------------------------------------------------------------
 * 支持两种输入：姓名模糊（大小写不敏感）与学号/尾号数字片段。
 * ⚠️ 只用来派生「展示数组」，绝不改写传入的候选数组——选中回填与提交语义
 *    必须继续读原 candidates（M1 状态语义漂移 / M3 静默错人）。
 * ⚠️ 空关键词原样返回同一数组，避免无谓重建渲染节点。
 */

function displayMembers(list, keyword) {
  const rows = list || [];
  const kw = String(keyword == null ? '' : keyword).trim().toLowerCase();
  if (!kw) return rows;
  const digits = kw.replace(/\D/g, '');
  return rows.filter((m) => {
    if (!m) return false;
    if (String(m.name || '').toLowerCase().indexOf(kw) >= 0) return true;
    if (!digits) return false;
    const no = String(m.studentNo || m.no || '').replace(/\D/g, '');
    if (no && no.indexOf(digits) >= 0) return true;
    // 序号与展示尾号都试：seq=7 的展示尾号是 '07'，只比 seq 会漏掉带前导零的输入
    const seqs = [];
    if (m.seq != null) seqs.push(String(m.seq).replace(/\D/g, ''));
    if (m.seqText) seqs.push(String(m.seqText).replace(/\D/g, ''));
    return seqs.some((s) => !!s && s.indexOf(digits) >= 0);
  });
}

module.exports = { displayMembers };
