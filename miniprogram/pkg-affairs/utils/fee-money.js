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

module.exports = {
  toCents, fromCents, moneyText, previewBalance, topNotes, COMMON_NOTES,
  reconcileSummary, hasVoucher, voucherSummary
};
