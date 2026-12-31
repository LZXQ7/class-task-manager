/**
 * 班费金额展示层纯函数真源（2026-12-14 三项体验优化之一）
 * ============================================================
 * 后端 fee.loadFund 按「元」存金额、运行时算余额（total - SUM(amount)），本模块不动存储口径，
 * 只把「预扣余额预览」与「常用备注胶囊」收敛到一处纯函数，供页面与门禁共用（M1/M5）。
 * 关键：金额一律先转**整数分**再运算，杜绝 0.1+0.2 这类浮点漂移（编辑态回补原金额差额）。
 */

/** 元 → 整数分（四舍五入到分；非法/空值按 0） */
function toCents(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

/** 整数分 → 元 */
function fromCents(c) {
  return (Number(c) || 0) / 100;
}

/** 与页面 _fmtMoney 同款的简洁金额文案（去尾随 0，保留负号） */
function moneyText(cents) {
  const v = fromCents(cents);
  const sign = v < 0 ? '-' : '';
  return sign + Math.abs(v).toFixed(2).replace(/\.?0+$/, '');
}

/**
 * 提交表单后的预计余额（整数分计算）。
 * 新建：预计 = 当前余额 - 草稿金额；
 * 编辑：草稿金额替换原记录金额 ⇒ 预计 = 当前余额 - 草稿金额 + 原金额。
 * @param {object} fund 当前经费（total/balance/records）
 * @param {string|number} draftAmount 表单金额（元）
 * @param {number} editId 编辑中的记录 id（0 = 新建）
 * @returns {{cents:number,text:string,over:boolean,draftCents:number,oldCents:number}}
 */
function previewBalance(fund, draftAmount, editId) {
  const f = fund || {};
  const balance = toCents(f.balance);
  const draftCents = toCents(draftAmount);
  let oldCents = 0;
  const id = Number(editId) || 0;
  if (id) {
    const rec = ((f.records || []).find(r => Number(r.id) === id));
    oldCents = rec ? toCents(rec.amount) : 0;
  }
  const cents = balance - draftCents + oldCents;
  return {
    cents,
    text: moneyText(cents),
    over: cents < 0,
    draftCents,
    oldCents
  };
}

/** 通用备注兜底词：高频备注不足上限时补入，不去改底层记录 */
const COMMON_NOTES = ['卫生工具', '打印资料', '班级活动', '清洁用品', '学习用品', '其他'];

/**
 * 从当前经费记录派生常用备注胶囊（去重 + 高频优先 + 通用词补足，最多 limit 枚）。
 * 只读取 records，不修改任何底层数据；词按 trim 后去重，空串剔除。
 */
function topNotes(records, limit) {
  const cap = Number(limit) > 0 ? Number(limit) : 6;
  const list = Array.isArray(records) ? records : [];
  const count = new Map();
  const order = [];
  list.forEach((r) => {
    const note = String((r && r.note) || '').trim();
    if (!note) return;
    if (!count.has(note)) { count.set(note, 0); order.push(note); }
    count.set(note, count.get(note) + 1);
  });
  const ranked = order
    .slice()
    .sort((a, b) => (count.get(b) - count.get(a)) || (order.indexOf(a) - order.indexOf(b)));
  const out = ranked.slice(0, cap);
  COMMON_NOTES.forEach((w) => {
    if (out.length < cap && out.indexOf(w) < 0) out.push(w);
  });
  return out.slice(0, cap);
}

/**
 * 2026-12-16 方案3：全期对账汇总（只读、整数分）。
 * 收入 = fund.total、支出 = fund.expenseTotal、结余 = fund.balance，
 * 全部先转整数分再拼文案，杜绝 0.1+0.2 浮点漂移；不改后端余额口径。
 */
function reconcileSummary(fund) {
  const f = fund || {};
  const incomeCents = toCents(f.total);
  const expenseCents = toCents(f.expenseTotal);
  const balanceCents = toCents(f.balance);
  const incomeText = moneyText(incomeCents);
  const expenseText = moneyText(expenseCents);
  const balanceText = moneyText(balanceCents);
  return {
    incomeCents, expenseCents, balanceCents,
    incomeText, expenseText, balanceText,
    text: '总收入 ¥' + incomeText + ' · 总支出 ¥' + expenseText + ' · 结余 ¥' + balanceText
  };
}

/** 凭证维度：images 非空即「有凭证」；只读判定，不改 records */
function hasVoucher(rec) {
  return Array.isArray(rec && rec.images) && rec.images.length > 0;
}

/** 2026-12-16 方案3：筛选态对账摘要（'all' / 'with' / 'without'），笔数+金额+有无凭证数 */
function voucherSummary(records, filter) {
  const list = Array.isArray(records) ? records : [];
  const f = String(filter == null ? 'all' : filter);
  const picked = list.filter(r => f === 'with' ? hasVoucher(r) : (f === 'without' ? !hasVoucher(r) : true));
  let cents = 0;
  let withN = 0;
  let withoutN = 0;
  picked.forEach((r) => {
    cents += toCents(r && r.amount);
    if (hasVoucher(r)) withN += 1; else withoutN += 1;
  });
  const label = f === 'with' ? '有凭证' : (f === 'without' ? '无凭证' : '全部');
  return {
    filter: f, label,
    count: picked.length,
    amountCents: cents,
    amountText: moneyText(cents),
    withVoucher: withN,
    withoutVoucher: withoutN,
    text: label + '：' + picked.length + ' 笔 · 金额 ¥' + moneyText(cents)
      + ' · 有凭证 ' + withN + ' 笔 · 无凭证 ' + withoutN + ' 笔'
  };
}

/**
 * 2026-12-18 方案②：近 N 月消费迷你柱（只读派生）。
 * 复用当前经费 records 的 createdAt 按 YYYY-MM 聚合；后端已按 created_at DESC 返回，
 * 取前 N 组即「近 N 月」。金额先转整数分再累加，杜绝浮点漂移（M5）。
 * 空记录 / 无合法日期的月份一律跳过；柱高按组内最大月支出归一，最小 8% 保证可见。
 * @param {Array} records 当前经费记录
 * @param {number} limit 最多几根柱（1..6，默认 3）
 * @returns {Array<{key:string,label:string,cents:number,text:string,heightPct:number}>}
 */
function recentSpendBars(records, limit) {
  const list = Array.isArray(records) ? records : [];
  const n = Math.max(1, Math.min(6, Number(limit) || 3));
  const byKey = {};
  const bars = [];
  list.forEach((r) => {
    const m = /^(\d{4})-(\d{2})/.exec(String((r && r.createdAt) || ''));
    if (!m) return;
    const key = m[1] + '-' + m[2];
    let b = byKey[key];
    if (!b) {
      b = { key, label: Number(m[2]) + '月', cents: 0 };
      byKey[key] = b;
      bars.push(b);
    }
    b.cents += toCents(r && r.amount);
  });
  const picked = bars.slice(0, n);
  const max = picked.reduce((v, b) => Math.max(v, b.cents), 0);
  return picked.map((b) => ({
    key: b.key,
    label: b.label,
    cents: b.cents,
    text: moneyText(b.cents),
    heightPct: max > 0 ? Math.max(8, Math.round(b.cents / max * 100)) : 0
  }));
}

/** 2026-12-18 方案②：最大单笔消费角标（整数分比较，避免浮点误判；无正金额返回 null） */
function bigSpendBadge(records) {
  const list = Array.isArray(records) ? records : [];
  let top = null;
  list.forEach((r) => {
    const cents = toCents(r && r.amount);
    if (cents > 0 && (!top || cents > top.cents)) top = { cents, text: moneyText(cents) };
  });
  return top;
}

/**
 * 2026-12-19 方案②：按经手人汇总（只读整数分派生）。
 * 输入必须是**当前筛选后的记录**（与月度分组同源）；按 operatorName 聚合金额/笔数/占比。
 * 不变量：各行 cents 之和 === totalCents === 明细逐笔整数分之和；占比除零 / 空数据一律 0%。
 * 空经手人归入「未填经手人」，不丢笔数；排序按金额降序、笔数降序、姓名升序稳定展示。
 */
function byHandlerSummary(records) {
  const list = Array.isArray(records) ? records : [];
  const map = {};
  const rows = [];
  let totalCents = 0;
  list.forEach((r) => {
    const name = String((r && r.operatorName) || '').trim() || '未填经手人';
    const cents = toCents(r && r.amount);
    let row = map[name];
    if (!row) {
      row = { name, count: 0, cents: 0, details: [] };
      map[name] = row;
      rows.push(row);
    }
    row.count += 1;
    row.cents += cents;
    row.details.push(r);
    totalCents += cents;
  });
  rows.sort((a, b) => (b.cents - a.cents) || (b.count - a.count) || a.name.localeCompare(b.name));
  return {
    totalCents,
    totalText: moneyText(totalCents),
    totalCount: list.length,
    rows: rows.map((r) => {
      const pct = totalCents > 0 ? Math.round(r.cents / totalCents * 100) : 0;
      return {
        name: r.name, count: r.count, cents: r.cents,
        amountText: moneyText(r.cents), pct, pctText: pct + '%',
        // 2026-12-23 方案1：与汇总行同源的只读明细（按 operatorName 精确归属），
        // 整数分逐笔之和恒等于本行 cents；图片浅拷贝供缩略图复用 onFeePreviewImage。
        details: r.details.map((d) => ({
          id: d.id,
          date: String(d.createdAt || '').slice(0, 10),
          cents: toCents(d.amount),
          amount: Number(d.amount) || 0,
          amountText: moneyText(toCents(d.amount)),
          note: String(d.note || ''),
          images: Array.isArray(d.images) ? d.images.slice() : []
        }))
      };
    })
  };
}

/** 脱敏：连续 6 位及以上数字（学号/手机号等）一律打码，零 PII 外泄 */
function maskDigits(s) {
  return String(s == null ? '' : s).replace(/\d{6,}/g, '******');
}

/**
 * 2026-12-23 方案1：单人报销单脱敏复制文本（纯函数，只读派生）。
 * 仅含经手人、日期、金额、备注与合计；备注/姓名中连续 6+ 位数字打码，零学号/手机号。
 * 空明细返回空串，不制造无意义剪贴板内容（M3）。
 */
function handlerCopyText(row, fundLabel) {
  const r = row || {};
  const details = Array.isArray(r.details) ? r.details : [];
  if (!details.length) return '';
  const label = fundLabel === '团费' ? '团费' : '班费';
  const lines = ['【' + label + ' · ' + maskDigits(r.name) + ' 报销单】'];
  details.forEach((d) => {
    const note = maskDigits(d && d.note);
    lines.push((d && d.date ? d.date : '') + '  -¥' + (d && d.amountText ? d.amountText : '')
      + (note ? '  ' + note : ''));
  });
  lines.push('合计：' + details.length + ' 笔 · ¥' + (r.amountText || moneyText(r.cents)));
  return lines.join('\n');
}

/**
 * 2026-12-26 方案2：按金额降序排行（只读整数分派生）。
 * 排序：整数分降序 → 时间倒序 → id 升序稳排；附 rank(1..N)、pct、pctText。
 * 总支出整数分为 0 时 pct 一律兜底 0%；浅拷贝不改入参。
 */
function sortByAmountDesc(records) {
  const list = Array.isArray(records) ? records : [];
  const rows = list.map((r) => Object.assign({}, r, { cents: toCents(r && r.amount) }));
  rows.sort((a, b) => (b.cents - a.cents)
    || String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    || (Number(a.id) || 0) - (Number(b.id) || 0));
  const totalCents = rows.reduce((v, r) => v + r.cents, 0);
  return rows.map((r, i) => {
    const pct = totalCents > 0 ? Math.round(r.cents / totalCents * 100) : 0;
    return Object.assign({}, r, {
      amountText: moneyText(r.cents),
      rank: i + 1,
      pct,
      pctText: pct + '%'
    });
  });
}

/**
 * 2026-12-26 方案2：当前筛选明细脱敏复制文本（纯函数，只读派生）。
 * 整数分逐笔合计与总额守恒；备注/经手人/筛选描述中连续 6+ 位数字打码，零 PII。
 * 空明细返回空串（M3 不制造无意义剪贴板内容）。
 */
function filteredDetailCopyText(records, fundLabel, desc) {
  const list = Array.isArray(records) ? records : [];
  if (!list.length) return '';
  const label = fundLabel === '团费' ? '团费' : '班费';
  const sub = desc ? ' · ' + maskDigits(desc) : '';
  const lines = ['【' + label + ' · 消费明细' + sub + '】'];
  let totalCents = 0;
  list.forEach((r) => {
    const cents = toCents(r && r.amount);
    totalCents += cents;
    const note = maskDigits(r && r.note);
    const who = maskDigits(r && r.operatorName);
    lines.push(String((r && r.createdAt) || '').slice(0, 10) + '  -¥' + moneyText(cents)
      + (note ? '  ' + note : '') + (who ? '（' + who + '）' : ''));
  });
  lines.push('合计：' + list.length + ' 笔 · ¥' + moneyText(totalCents));
  return lines.join('\n');
}

/**
 * 2026-12-31 方案2：按备注标准化归并支出用途构成（只读整数分派生）。
 * 输入必须是当前筛选后的 matched 记录（与月度分组/按人汇总/大额排行同源）。
 * 备注标准化：去金额数字与常见量词、去标点空白、转小写，使「打印资料 20元」与「打印资料」同类；
 * 按金额降序取前 5 大类，其余全部归入「其他」；严格保证 sum(row.cents) === totalCents。
 * 空数组 / 总分为 0 安全兜底；空备注与归并「其他」标 disabled 仅查看、不可回填搜索。
 */
function normalizeNoteKey(s) {
  return String(s == null ? '' : s)
    .replace(/\d+(?:\.\d+)?\s*(?:元|块|份|个|张|包|瓶|支|本|次)?/g, '')
    .replace(/[\s，,。.、；;：:（）()\[\]【】\-_/\\·]+/g, '')
    .trim()
    .toLowerCase();
}

function byNoteCategorySummary(records) {
  const list = Array.isArray(records) ? records : [];
  const buckets = {};
  const order = [];
  let totalCents = 0;
  list.forEach((r) => {
    const rawNote = String((r && r.note) || '').trim();
    const key = normalizeNoteKey(rawNote);
    const cents = toCents(r && r.amount);
    totalCents += cents;
    let b = buckets[key];
    if (!b) {
      b = { key, counts: {}, cents: 0, count: 0, examples: [] };
      buckets[key] = b;
      order.push(key);
    }
    b.cents += cents;
    b.count += 1;
    if (rawNote) {
      b.counts[rawNote] = (b.counts[rawNote] || 0) + 1;
      if (b.examples.indexOf(rawNote) < 0) b.examples.push(rawNote);
    }
  });
  const displayOf = (b) => {
    const top = Object.keys(b.counts).sort((a, c) => (b.counts[c] - b.counts[a]) || a.localeCompare(c))[0];
    return top || '未填备注';
  };
  const sorted = order.map((k) => {
    const b = buckets[k];
    return {
      key: k,
      name: displayOf(b),
      count: b.count,
      cents: b.cents,
      other: false,
      emptyNote: !k,
      disabled: !k
    };
  }).sort((a, b) => (b.cents - a.cents) || (b.count - a.count) || a.name.localeCompare(b.name));
  const top = sorted.slice(0, 5);
  const rest = sorted.slice(5);
  if (rest.length) {
    top.push({
      key: '__other__', name: '其他',
      count: rest.reduce((v, x) => v + x.count, 0),
      cents: rest.reduce((v, x) => v + x.cents, 0),
      other: true, emptyNote: false, disabled: true
    });
  }
  const rows = top.map((x) => {
    const pct = totalCents > 0 ? Math.round(x.cents / totalCents * 100) : 0;
    return Object.assign({}, x, {
      amountText: moneyText(x.cents),
      pct,
      pctText: pct + '%'
    });
  });
  return {
    totalCents,
    totalText: moneyText(totalCents),
    totalCount: list.length,
    rows
  };
}

/**
 * 2026-12-31 方案2：支出构成脱敏公示复制文本（纯函数，只读派生）。
 * 6+ 位连续数字打码、零外链；空明细返回空串（M3 不制造无意义剪贴板内容）。
 */
function categoryCopyText(summary, fundLabel) {
  const s = summary || {};
  const rows = Array.isArray(s.rows) ? s.rows : [];
  if (!rows.length || !s.totalCount) return '';
  const label = fundLabel === '团费' ? '团费' : '班费';
  const lines = [
    '【' + label + ' · 支出构成】',
    '共 ' + s.totalCount + ' 笔 · 合计 ¥' + (s.totalText || moneyText(s.totalCents))
  ];
  rows.forEach((r) => {
    lines.push(maskDigits(r && r.name) + '  ¥' + (r && r.amountText ? r.amountText : '')
      + ' · ' + (r && r.count ? r.count : 0) + ' 笔 · ' + (r && r.pctText ? r.pctText : '0%'));
  });
  return lines.join('\n');
}

module.exports = {
  toCents, fromCents, moneyText, previewBalance, topNotes, COMMON_NOTES,
  reconcileSummary, hasVoucher, voucherSummary, recentSpendBars, bigSpendBadge,
  byHandlerSummary, handlerCopyText, sortByAmountDesc, filteredDetailCopyText,
  byNoteCategorySummary, categoryCopyText, normalizeNoteKey
};
