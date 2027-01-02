/**
 * 小工具共享纯函数（随机抽奖 / 随机排序）
 * ============================================================
 * 两个工具页唯一的算法与文本真源。所有派生结果都在 JS 侧算好再 setData ——
 * WXML 不能调函数（项目铁律），也不允许两页各写一份洗牌/分组（M1 同源多点）。
 *
 * 不变量：
 *   · shuffle 用 Fisher-Yates，接受可注入随机源 rnd（门禁做行为回放）；
 *     绝不使用 arr.sort(() => Math.random() - 0.5) 这种有偏写法。
 *   · 数据源只产出 [{id, name}]：id 带前缀，避免班级成员/数字/自定义三类串号。
 *   · storage 只存自定义文本与最近一次结果；结果按 classId 校验后才恢复（M5）。
 */
const STORE_CUSTOM = 'tool_custom_items_v1';
const STORE_LOTTERY = 'tool_lottery_last_v1';
const STORE_SHUFFLE = 'tool_shuffle_last_v1';
// 2026-12-29 方案3：常用名单独立存储键（原 TEMPLATES 与 tool_custom_items_v1 一字不动）
const STORE_PRESETS = 'tool_custom_presets_v1';
const MAX_PRESETS = 5;
const MAX_PRESET_NAME = 12;
const MAX_ITEMS = 200;

function pad2(n) {
  const v = Number(n) || 0;
  return v < 10 ? '0' + v : String(v);
}

/** 精确到分钟的时间戳（本地时区，现场公示用） */
function stampNow(date) {
  const d = date || new Date();
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())
    + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

/** Fisher-Yates 无偏洗牌：返回新数组，不改入参；rnd 可注入做确定性回放 */
function shuffle(input, rnd) {
  const random = typeof rnd === 'function' ? rnd : Math.random;
  const a = (input || []).slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const tmp = a[i];
    a[i] = a[j];
    a[j] = tmp;
  }
  return a;
}

/** 班级成员 → 候选项（只读名单口径：过滤教职工 X 组与临时排除项） */
function memberItems(members, group, excluded) {
  const out = [];
  const ex = excluded || {};
  (members || []).forEach((m) => {
    if (!m || m.groupTag === 'X') return;
    const tag = String(m.groupTag || '');
    if (group && group !== 'ALL' && tag !== group) return;
    const rawId = m.id != null ? String(m.id) : '';
    const id = 'm:' + (rawId || m.name);
    // 排除键名双读兼容：tool-source 的 WXML 用裸成员 id 置灰（excluded[item.id]），
    // 早期这里只查 'm:' 前缀 ⇒ 两端永远对不上，卡片变灰但人照样被抽中/排入分组。
    // 只放宽「读」，输出 id 仍保持 'm:' 前缀，抽奖池 / sorted / 本地缓存 key 格式零变化。
    if ((rawId && ex[rawId]) || ex[id]) return;
    out.push({ id, name: String(m.name || '') });
  });
  return out.filter(it => it.name).slice(0, MAX_ITEMS);
}

/** 班级名单按学号序号升序（与成员页/考勤页同源口径）。
 *  · 入参成员应已带数值 seq：优先有效 x.seq，否则由调用方用 util.seqOf(x.studentNo) 补齐；
 *  · 序号相同用 studentNo / id 兜底，序号缺失（隐私闸拿不到，seq=0/NaN）安全降级到末尾，不报错；
 *  · 返回新数组不改入参。洗牌/抽取不依赖入参顺序，此处只决定展示与候选的初始顺序。 */
function orderedMembers(members) {
  return (members || []).map((m, i) => {
    const raw = m && m.seq != null ? Number(m.seq) : NaN;
    const seq = Number.isFinite(raw) && raw > 0 ? raw : 0;
    return { m, i, seq };
  }).sort((a, b) => {
    if (a.seq !== b.seq) {
      if (a.seq === 0) return 1;
      if (b.seq === 0) return -1;
      return a.seq - b.seq;
    }
    const an = String((a.m && a.m.studentNo) || '');
    const bn = String((b.m && b.m.studentNo) || '');
    if (an !== bn) return an < bn ? -1 : 1;
    const ai = Number((a.m && a.m.id) || 0);
    const bi = Number((b.m && b.m.id) || 0);
    if (ai !== bi) return ai - bi;
    return a.i - b.i;
  }).map(x => x.m);
}

/**
 * 2027-01-02 方案3：排除号码解析（空白/逗号/顿号/分号分隔的正整数去重集）
 * 非法项忽略、不改入参，供 numberItems 第三参单一真源消费。
 */
function parseExcludedNumbers(raw) {
  const parts = String(raw == null ? '' : raw).split(/[\s,，、;；]+/);
  const seen = {};
  const nums = [];
  parts.forEach((s) => {
    if (!/^\d+$/.test(s)) return;
    const n = Number(s);
    if (!Number.isSafeInteger(n) || n < 1 || n > 9999 || seen[n]) return;
    seen[n] = true;
    nums.push(n);
  });
  return nums;
}

/** 数字范围 → 候选项（含合法性与上限校验；第三参 excludedRaw 可选，向后兼容二参契约） */
function numberItems(start, end, excludedRaw) {
  const a = Number(start);
  const b = Number(end);
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isInteger(a) || !Number.isInteger(b)) {
    return { items: [], error: '请输入整数号码', excludedCount: 0 };
  }
  if (a < 1 || b < 1 || a > 9999 || b > 9999) return { items: [], error: '号码需在 1 ~ 9999 之间', excludedCount: 0 };
  if (a > b) return { items: [], error: '起始号不能大于结束号', excludedCount: 0 };
  if (b - a + 1 > MAX_ITEMS) return { items: [], error: '一次最多 ' + MAX_ITEMS + ' 个号码', excludedCount: 0 };
  const excluded = {};
  parseExcludedNumbers(excludedRaw).forEach((n) => { if (n >= a && n <= b) excluded[n] = true; });
  const excludedCount = Object.keys(excluded).length;
  const items = [];
  for (let n = a; n <= b; n++) {
    if (excluded[n]) continue;
    items.push({ id: 'n:' + n, name: String(n) });
  }
  if (!items.length) return { items: [], error: '排除后无可用号码', excludedCount };
  return { items, error: '', excludedCount };
}

// 行首序号：1. / 2、/ 3)/ (4) / ① 等（cleanSolitaireText 唯一真源）
const LEADING_INDEX_RE = /^\s*(?:\d+\s*[.、)）:：]|[（(]\s*\d+\s*[）)]|[①②③④⑤⑥⑦⑧⑨⑩])\s*/;

/**
 * 2027-01-02 方案3：群接龙文本一键清洗（纯函数、不改入参）
 * 剔除开头 #接龙 标题/活动说明/格式说明行、剥离行首序号与行尾常见括号状态备注，
 * 再交给 parseCustom 单一真源拆项去重，保证 text / items / count 与 parseCustom(text) 100% 同源（M1/M5）。
 * 有编号接龙时首个编号行之前的全部行一律视为标题/说明剔除，防说明行混入名单；
 * 无编号名单则仅按标题/格式关键词剔除，保留纯人名行。
 * removed 精确统计行首序号、行尾状态备注、标题/空行与重复/超限剔除的清洗处数；
 * 首尾空白与纯换行先归一化，不把尾部空行误计为一次清洗（防干净名单误清抽奖/分组结果）。
 * 返回 { text, items, count, removed }。
 */
function cleanSolitaireText(text) {
  const normalized = String(text == null ? '' : text).replace(/\r\n?/g, '\n').trim();
  const lines = normalized.split('\n');
  const trimmed = lines.map((raw) => String(raw || '').trim());
  let firstIndexed = -1;
  for (let i = 0; i < trimmed.length; i++) {
    if (LEADING_INDEX_RE.test(trimmed[i])) { firstIndexed = i; break; }
  }
  const cleanLines = [];
  let removed = 0;
  let started = false;
  trimmed.forEach((line, idx) => {
    if (!line) { removed += 1; return; }
    if (!started) {
      // 有编号接龙：首个编号行之前都是 #接龙 标题/活动说明/格式说明，一律剔除
      if ((firstIndexed >= 0 && idx < firstIndexed)
          || /^#+\s*/.test(line) || /^[【\[]?\s*(群)?接龙\s*[】\]]?\s*[:：]?/.test(line)
          || /(?:按以下格式|格式[:：]|示例[:：]|请按格式|接龙规则)/.test(line)) {
        removed += 1;
        return;
      }
    }
    let clean = line;
    if (LEADING_INDEX_RE.test(clean)) { removed += 1; clean = clean.replace(LEADING_INDEX_RE, ''); }
    const noNote = clean.replace(/\s*[（(][^）)]*(?:接龙|完成|报名|确认|占位|待定|请假|取消|弃权|不参加|已到|备注)[^）)]*[）)]\s*$/, '');
    if (noNote !== clean) { removed += 1; clean = noNote; }
    clean = clean.trim();
    if (!clean) { removed += 1; return; }
    cleanLines.push(clean);
    started = true;
  });
  const joined = cleanLines.join('\n');
  const rawTokens = joined.split(/[\n\r,，、\s]+/).filter(Boolean);
  const items = parseCustom(joined);
  removed += Math.max(0, rawTokens.length - items.length);
  return {
    text: items.map((it) => it.name).join('\n'),
    items,
    count: items.length,
    removed
  };
}

/** 自定义文本：换行 / 中英文逗号 / 顿号 / 空白拆项，去空去重 */
function parseCustom(text) {
  const parts = String(text || '').split(/[\n\r,，、\s]+/);
  const seen = {};
  const items = [];
  parts.forEach((raw) => {
    const name = String(raw || '').trim();
    if (!name || seen[name] || items.length >= MAX_ITEMS) return;
    seen[name] = true;
    items.push({ id: 'c:' + name, name });
  });
  return items;
}

/** 不放回抽取：从候选池里剔除已中奖 id，再做无偏抽取 */
function pick(items, count, withoutRepeat, drawnIds) {
  const drawn = {};
  (drawnIds || []).forEach((id) => { drawn[id] = true; });
  const pool = withoutRepeat
    ? (items || []).filter(it => !drawn[it.id])
    : (items || []).slice();
  const n = Math.max(0, Math.min(Math.floor(Number(count) || 0), pool.length));
  const shuffled = shuffle(pool);
  return {
    winners: shuffled.slice(0, n),
    remaining: pool.length - n,
    exhausted: withoutRepeat && pool.length - n === 0
  };
}

/**
 * 均衡分组：先无偏洗牌再摊派。
 * mode='count' → 分成 N 组，余数摊到前几组；
 * mode='size'  → 每组 N 人，若末组只剩 1 人且组数>1，回退一组重摊，避免末尾孤组。
 */
function balancedGroups(items, mode, value) {
  const pool = shuffle(items || []);
  const total = pool.length;
  if (!total) return [];
  let groups;
  if (mode === 'size') {
    let size = Math.floor(Number(value) || 1);
    if (size < 1) size = 1;
    if (size > total) size = total;
    groups = Math.ceil(total / size);
    const rem = total % size;
    if (rem === 1 && groups > 1) groups -= 1;
  } else {
    groups = Math.floor(Number(value) || 1);
    if (groups < 1) groups = 1;
    if (groups > total) groups = total;
  }
  const base = Math.floor(total / groups);
  const rem = total % groups;
  const out = [];
  let at = 0;
  for (let g = 0; g < groups; g++) {
    const size = base + (g < rem ? 1 : 0);
    out.push(pool.slice(at, at + size));
    at += size;
  }
  return out;
}

/* ---------------- storage：只存派生结果，失败要留痕（M3 禁止空 catch） ---------------- */
function readStore(key) {
  try {
    const raw = wx.getStorageSync(key);
    return raw && typeof raw === 'object' ? raw : null;
  } catch (e) {
    console.error('[random-tools] 读本地缓存失败', key, e && e.message ? e.message : e);
    return null;
  }
}

function writeStore(key, value) {
  try {
    wx.setStorageSync(key, value);
  } catch (e) {
    console.error('[random-tools] 写本地缓存失败', key, e && e.message ? e.message : e);
  }
}

function readCustom() {
  const v = readStore(STORE_CUSTOM);
  return v && typeof v.text === 'string' ? v.text : '';
}

function saveCustom(text) {
  writeStore(STORE_CUSTOM, { text: String(text || '').slice(0, 4000) });
}

/** 结果按 classId 校验：切班/切号不串上一次的奖池与进度 */
function readLast(key, classId) {
  const v = readStore(key);
  if (!v || Number(v.classId || 0) !== Number(classId || 0)) return null;
  return v;
}

function writeLast(key, classId, payload) {
  writeStore(key, Object.assign({ classId: Number(classId) || 0 }, payload || {}));
}

function lotteryText(title, winners, stamp) {
  const lines = ['【' + (title || '随机抽奖') + '】', '时间：' + (stamp || stampNow())];
  winners.forEach((it, i) => lines.push((i + 1) + '. ' + (it && it.name ? it.name : '')));
  return lines.join('\n');
}

/**
 * 2026-12-25 方案1：抽奖轮次归档纯函数（预设标签 + 分轮中奖榜 + 总榜一键导出）。
 * rounds 为按抽取顺序正序的轮次数组 [{roundNo,label,winners:[{id,name}],stamp}]；
 * 每条展示项生成唯一渲染键 roundNo + '_' + idx，根治放回模式下 wx:key='id' 重复（M5）。
 * 全部纯函数不改入参；旧缓存无 rounds 时由扁平 history 平滑降级，不崩溃不丢状态。
 */
function autoRoundLabel(roundNo) {
  return '第 ' + (Number(roundNo) || 1) + ' 轮';
}

function normalizeRoundLabel(label, roundNo) {
  const s = String(label == null ? '' : label).trim().slice(0, 12);
  return s || autoRoundLabel(roundNo);
}

function appendLotteryRound(rounds, round) {
  const list = (rounds || []).slice();
  const roundNo = list.length + 1;
  const winners = ((round && round.winners) || []).map((w) => ({
    id: w && w.id != null ? String(w.id) : '',
    name: w && w.name ? String(w.name) : ''
  })).filter((w) => w.name);
  if (!winners.length) return list;
  list.push({
    roundNo,
    label: normalizeRoundLabel(round && round.label, roundNo),
    winners,
    stamp: String((round && round.stamp) || stampNow())
  });
  return list;
}

function popLastLotteryRound(rounds) {
  const list = (rounds || []).slice();
  return { rounds: list.slice(0, -1), last: list.length ? list[list.length - 1] : null };
}

/** 倒序分组展示：每组 rows 带唯一 key，并派生扁平 history（M1 单一真源） */
function lotteryGroups(rounds) {
  const groups = (rounds || []).slice().reverse().map((r) => ({
    roundNo: r.roundNo,
    label: r.label || autoRoundLabel(r.roundNo),
    stamp: r.stamp || '',
    rows: (r.winners || []).map((w, idx) => ({
      key: String(r.roundNo) + '_' + idx,
      id: w.id,
      name: w.name,
      stamp: r.stamp || '',
      roundNo: r.roundNo,
      label: r.label || autoRoundLabel(r.roundNo)
    }))
  }));
  const history = [];
  groups.forEach((g) => g.rows.forEach((row) => history.push(row)));
  return { groups, history };
}

/** 按轮次正序导出整场完整中奖清单 */
function lotterySummaryText(rounds, title, stamp) {
  const lines = ['【' + (title || '随机抽奖中奖清单') + '】', '时间：' + (stamp || stampNow())];
  (rounds || []).forEach((r) => {
    lines.push('');
    // 留空自动标签或已带「第 N 轮」时仅输出轮次标题，不重复拼前缀；仅自定义标签拼「第N轮·<label>」
    const label = r.label || autoRoundLabel(r.roundNo);
    const head = /^第\s*\d+\s*轮$/.test(label) ? label : ('第' + r.roundNo + '轮·' + label);
    lines.push(head + (r.stamp ? '（' + r.stamp + '）' : ''));
    (r.winners || []).forEach((w, i) => lines.push((i + 1) + '. ' + (w && w.name ? w.name : '')));
  });
  return lines.join('\n');
}

/**
 * 2026-12-31 方案3：剩余候选池速查（只读派生，不改入参）。
 * noRepeat 为真时扣除 drawnIds（字符串归一化，与 rounds 的 id 字符串口径同源），
 * 否则返回当前名单全部浅拷贝；供「剩余候选 N 人」折叠胶囊核对未抽名单。
 */
function remainingCandidates(items, drawnIds, noRepeat) {
  const list = Array.isArray(items) ? items.slice() : [];
  if (!noRepeat) return list;
  const drawn = {};
  (drawnIds || []).forEach((id) => { drawn[String(id)] = true; });
  return list.filter((it) => !drawn[String(it && it.id)]);
}

/**
 * 2026-12-31 方案3：单人弃权替补（仅替换最新一轮第 idx 位中奖者，不扰其余中奖者）。
 * 原中奖者按弃权保留不放回标记（留在 drawnIds，不再进池），从剩余池无偏补抽 1 人原位替换，
 * 同步 rounds / drawnIds / history / groups / remaining；余池为空或非法 idx fail-closed 返回 null、不改入参。
 */
function replaceLotteryWinner(rounds, drawnIds, poolItems, noRepeat, idx, rnd) {
  const list = Array.isArray(rounds) ? rounds.slice() : [];
  if (!list.length) return null;
  const last = list[list.length - 1];
  const winners = ((last && last.winners) || []).slice();
  /* 严格校验原始 idx 为非空非负整数（与 onCopyGroup 同口径），
     拒绝 "" / null / false / " " / 非整数 / 负数 / 越界，杜绝 Number("")===0 静默篡改第 0 位。 */
  const okIdx = idx != null && idx !== '' && typeof idx !== 'boolean'
    && /^\d+$/.test(String(idx).trim());
  const i = okIdx ? Number(String(idx).trim()) : -1;
  if (!Number.isInteger(i) || i < 0 || i >= winners.length) return null;
  const old = winners[i];
  const oldId = String(old && old.id);
  /* 本轮全部在位中奖者 ID 集合（自然含 oldId 与同轮其余中奖者，与 pick() 单轮互不重复契约同源）：
     候选池必须排除全部 curWinnerIds，杜绝「换一位」把同轮其余在位中奖者再抽回来造成同轮重复；
     noRepeat===false 与 true 均排除，排除后无其他候选返回 null fail-closed。 */
  const curWinnerIds = {};
  winners.forEach((w) => { curWinnerIds[String(w && w.id)] = true; });
  const pool = remainingCandidates(poolItems, drawnIds, noRepeat)
    .filter((it) => !curWinnerIds[String(it && it.id)]);
  if (!pool.length) return null;
  const picked = shuffle(pool, rnd)[0];
  const winner = { id: String(picked.id), name: String(picked.name || '') };
  winners[i] = winner;
  list[list.length - 1] = Object.assign({}, last, { winners });
  const nextDrawn = (drawnIds || []).slice();
  /* noRepeat===true 时把本轮全部原 winners 的 ID（含 oldId 及同轮其余中奖者）与新补抽 winner.id
     一并补齐写入 nextDrawn（不重复追加），确保 false->true 切换后下一轮也不再抽回本轮在位中奖者。 */
  if (noRepeat) {
    const drawnSet = {};
    nextDrawn.forEach((id) => { drawnSet[String(id)] = true; });
    Object.keys(curWinnerIds).concat([winner.id]).forEach((wid) => {
      if (!drawnSet[wid]) { drawnSet[wid] = true; nextDrawn.push(wid); }
    });
  }
  const derived = lotteryGroups(list);
  return {
    rounds: list,
    drawnIds: nextDrawn,
    history: derived.history,
    groups: derived.groups,
    winner,
    replaced: old,
    remaining: noRepeat ? remainingCandidates(poolItems, nextDrawn, true).length : (poolItems || []).length
  };
}

/** 旧缓存降级：无 rounds 时把扁平 history 归一为单轮，绝不崩溃不丢状态 */
function normalizeLotteryRounds(last) {
  if (!last) return [];
  if (Array.isArray(last.rounds) && last.rounds.length) return last.rounds.slice();
  const flat = (last.history || []).map((w) => ({
    id: w && w.id != null ? String(w.id) : '',
    name: w && w.name ? String(w.name) : ''
  })).filter((w) => w.name);
  if (!flat.length) return [];
  return appendLotteryRound([], { label: autoRoundLabel(1), winners: flat, stamp: last.stampText || '' });
}

/**
 * 2026-12-23 方案3：每组无偏抽 1 位组长（可注入 rnd 供门禁回放）。
 * 返回全新数组不改入参，保持各组人数与顺序；先清除每个成员的旧 leader 标，
 * 再仅给抽中成员打 leader:true，空组跳过；重复调用可重抽（无偏单下标抽取），
 * 保证任意非空组每次抽/重抽后严格仅有 1 位组长（M5 状态语义）。
 */
function pickGroupLeaders(groups, rnd) {
  const random = typeof rnd === 'function' ? rnd : Math.random;
  return (groups || []).map((g) => {
    const list = (g && g.list) || [];
    if (!list.length) return Object.assign({}, g, { list: list.slice() });
    const idx = Math.floor(random() * list.length);
    const picked = Math.max(0, Math.min(list.length - 1, idx));
    return Object.assign({}, g, {
      list: list.map((it, i) => {
        const next = Object.assign({}, it);
        if (i === picked) next.leader = true;
        else delete next.leader;
        return next;
      })
    });
  });
}

/**
 * 2026-12-23 方案3：两两跨组微调互换（a/b = {gi, ri}）。
 * 严格校验不同组索引与合法下标；返回新数组不改入参、各组人数守恒。
 * 互换双方成员身份与个人状态（含 done），但 leader 归属留在各自原组槽位，
 * 保证抽组长后任意跨组互换仍使每非空组严格仅 1 位组长（M5）；无 leader 时 delete，绝不写脏键。
 * 非法入参一律原样返回副本，fail-closed 防串组（M3/M5）。
 */
function swapGroupMembers(groups, a, b) {
  const list = (groups || []).map((g) => Object.assign({}, g, { list: ((g && g.list) || []).slice() }));
  const ga = a && Number(a.gi), gb = b && Number(b.gi);
  const ia = a && Number(a.ri), ib = b && Number(b.ri);
  if (!Number.isInteger(ga) || !Number.isInteger(gb) || !Number.isInteger(ia) || !Number.isInteger(ib)) return list;
  if (ga === gb || ga < 0 || gb < 0 || ga >= list.length || gb >= list.length) return list;
  const la = list[ga].list, lb = list[gb].list;
  if (ia < 0 || ia >= la.length || ib < 0 || ib >= lb.length) return list;
  const fromA = la[ia], fromB = lb[ib];
  const nextA = Object.assign({}, fromB);
  const nextB = Object.assign({}, fromA);
  if (fromA.leader) nextA.leader = true;
  else delete nextA.leader;
  if (fromB.leader) nextB.leader = true;
  else delete nextB.leader;
  la[ia] = nextA;
  lb[ib] = nextB;
  return list;
}

/**
 * 2026-12-26 方案3：顺序排队「现场叫号台」派生（只读）。
 * 取首/次未完成项作为「当前进行」与「下一位预告」，并派生 allDone / 剩余人数 / 进度。
 * 不改入参；空列表时 allDone=false（无结果，不误报已全部完成）。
 */
function deriveOrderCallout(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const undone = [];
  let doneCount = 0;
  list.forEach((r, i) => {
    if (r && r.done) doneCount += 1;
    else undone.push({ row: r, idx: i });
  });
  return {
    current: undone.length ? undone[0].row : null,
    currentIdx: undone.length ? undone[0].idx : -1,
    next: undone.length > 1 ? undone[1].row : null,
    nextIdx: undone.length > 1 ? undone[1].idx : -1,
    allDone: list.length > 0 && undone.length === 0,
    remaining: undone.length,
    doneCount,
    totalCount: list.length
  };
}

/**
 * 2026-12-26 方案3：顺序排队「暂缓顺延」——把目标未完成项移到未完成区队尾并重编 no:1..N。
 * 已完成项原位不动（done 状态保留），未完成 <2 或目标已完成/越界一律原样返回副本（fail-closed）。
 * 返回全新数组不改入参；与派生/复制发群读写同一 rows 真源。
 */
function deferOrderRow(rows, idx) {
  const list = Array.isArray(rows) ? rows : [];
  const out = list.map((r) => Object.assign({}, r));
  const i = Number(idx);
  if (!Number.isInteger(i) || i < 0 || i >= out.length || !out[i] || out[i].done) return out;
  const slots = [];
  out.forEach((r, k) => { if (!r.done) slots.push(k); });
  if (slots.length < 2) return out;
  const items = slots.map((k) => out[k]);
  const target = items.splice(slots.indexOf(i), 1)[0];
  items.push(target);
  slots.forEach((k, j) => { out[k] = Object.assign({}, items[j]); });
  return out.map((r, k) => Object.assign({}, r, { no: k + 1 }));
}

function shuffleText(title, mode, groups, stamp) {
  const lines = ['【' + (title || '随机排序') + '】', '时间：' + (stamp || stampNow())];
  (groups || []).forEach((g, gi) => {
    lines.push(mode === 'group' ? ('第' + (gi + 1) + '组：') : '顺序：');
    (g.list || []).forEach((it, i) => {
      // 有 leader 时姓名后附「（组长）」；无 leader 与旧版一字不差（向后兼容）。
      lines.push((mode === 'order' ? (i + 1) + '. ' : '· ') + (it && it.name ? it.name : '')
        + (it && it.leader ? '（组长）' : '')
        + (it && it.done ? '（已完成）' : ''));
    });
  });
  return lines.join('\n');
}

/* ---------------- 2026-12-29 方案3：名单一键反选 + 本机常用名单收藏 ---------------- */

/**
 * 翻转「当前分组」的手动排除 manualExcluded（返回新对象，不改入参）。
 * 严格锁定 autoExcluded（今日请假自动排除名单）：请假成员绝不因反选被拉回参与。
 * 与 tool-source 同一键空间（裸成员 id，兼容旧 'm:' 前缀），仅翻转当前组，
 * 其余组手动排除原样保留。
 */
function invertManualExcluded(members, manualExcluded, autoExcluded, group) {
  const manual = Object.assign({}, manualExcluded || {});
  const auto = autoExcluded || {};
  const g = group || 'ALL';
  let invertedCount = 0;
  (members || []).forEach((m) => {
    if (!m) return;
    // 与 memberItems() 同源：教职工 X 组绝不参与学生名单反选（M1）
    if (m.groupTag === 'X') return;
    if (g !== 'ALL' && String(m.groupTag || '') !== g) return;
    const k = String(m.id);
    if (!k) return;
    // 今日请假自动排除：锁定不翻转，绝不让请假人回到参与集合
    if (auto[k] || auto['m:' + k]) return;
    if (manual[k] || manual['m:' + k]) {
      delete manual[k];
      delete manual['m:' + k];
    } else {
      manual[k] = true;
    }
    invertedCount += 1;
  });
  return { manualExcluded: manual, invertedCount };
}

/** 常用名单严格结构校验：损坏 JSON / 非法项 fail-closed 返回空数组，最多 5 套、名称 ≤12 字 */
function normalizePresets(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = {};
  const out = [];
  for (let i = 0; i < raw.length && out.length < MAX_PRESETS; i++) {
    const it = raw[i];
    if (!it || typeof it !== 'object' || Array.isArray(it)) continue;
    const name = String(it.name == null ? '' : it.name).trim().slice(0, MAX_PRESET_NAME);
    const text = String(it.text == null ? '' : it.text).trim().slice(0, 4000);
    if (!name || !text || seen[name] || parseCustom(text).length === 0) continue;
    seen[name] = true;
    out.push({ name, text });
  }
  return out;
}

/** 本机读常用名单（独立键；失败留痕不吞异常，损坏 fail-closed） */
function readPresets() {
  const v = readStore(STORE_PRESETS);
  if (!v) return [];
  return normalizePresets(Array.isArray(v) ? v : v.presets);
}

function savePresets(list) {
  writeStore(STORE_PRESETS, { presets: normalizePresets(list) });
}

/** 新增一套常用名单（纯函数，不改入参；返回 {presets,error}） */
function addPreset(presets, name, text) {
  const list = normalizePresets(presets);
  const n = String(name == null ? '' : name).trim().slice(0, MAX_PRESET_NAME);
  const t = String(text == null ? '' : text).trim();
  if (!n) return { presets: list, error: '请填写名单名称（最多 12 字）' };
  if (!t || parseCustom(t).length === 0) return { presets: list, error: '请先填好自定义名单内容' };
  if (list.length >= MAX_PRESETS) return { presets: list, error: '最多收藏 ' + MAX_PRESETS + ' 套常用名单' };
  if (list.some(x => x.name === n)) return { presets: list, error: '已有同名常用名单' };
  return { presets: list.concat([{ name: n, text: t.slice(0, 4000) }]), error: '' };
}

/** 删除一套常用名单（越界 / 非法下标一律原样返回副本） */
function deletePreset(presets, idx) {
  const list = normalizePresets(presets);
  const i = Number(idx);
  if (!Number.isInteger(i) || i < 0 || i >= list.length) return list;
  return list.filter((_, k) => k !== i);
}

/** 取某套常用名单的正文（套用走 _emit 防跨源串池；越界返回空串） */
function presetText(presets, idx) {
  const list = normalizePresets(presets);
  const it = list[Number(idx)];
  return it ? it.text : '';
}

/* ---------------- 2026-12-30 方案3：仅重排未完成接力 + 单组/未完成名单一键复制 ---------------- */

/** 连续 6+ 位数字打码（与历史考勤/请假同口径，零完整学号/手机号） */
function maskLongDigits(s) {
  return String(s == null ? '' : s).replace(/\d{6,}/g, (m) => m.slice(0, 2) + '****' + m.slice(-2));
}

/**
 * 顺序排队「仅重排未完成」：已完成项原位锁死，仅在未完成槽位内无偏打乱并重编 no:1..N。
 * 未完成 <2 fail-closed 返回副本，不改入参；rnd 可注入供门禁确定性回放。
 */
function reshuffleUndoneOrder(rows, rnd) {
  const list = Array.isArray(rows) ? rows : [];
  const out = list.map((r) => Object.assign({}, r));
  const slots = [];
  out.forEach((r, k) => { if (!(r && r.done)) slots.push(k); });
  if (slots.length < 2) return out;
  const items = shuffle(slots.map((k) => out[k]), rnd);
  slots.forEach((k, j) => { out[k] = Object.assign({}, items[j]); });
  return out.map((r, k) => Object.assign({}, r, { no: k + 1 }));
}

/**
 * 均衡分组「仅重排未完成」：各组已完成项原位锁死，仅在跨组未完成槽位内无偏重洗，
 * 各组人数守恒；若原已抽组长，重洗后仍维护每个非空组严格仅 1 位合法组长。
 * 未完成 <2 fail-closed 返回副本，不改入参。
 */
function reshuffleUndoneGroups(groups, rnd) {
  const list = (groups || []).map((g) => Object.assign({}, g, {
    list: ((g && g.list) || []).map((it) => Object.assign({}, it))
  }));
  const slots = [];
  list.forEach((g, gi) => (g.list || []).forEach((it, ri) => {
    if (!(it && it.done)) slots.push({ gi, ri });
  }));
  if (slots.length < 2) return list;
  const hadLeader = list.some((g) => (g.list || []).some((it) => it && it.leader));
  const items = shuffle(slots.map((s) => list[s.gi].list[s.ri]), rnd);
  slots.forEach((s) => { delete list[s.gi].list[s.ri].leader; });
  slots.forEach((s, j) => { list[s.gi].list[s.ri] = Object.assign({}, items[j]); });
  if (hadLeader) {
    list.forEach((g) => {
      const rows = g.list || [];
      if (!rows.length || rows.some((it) => it && it.leader)) return;
      const pick = rows.find((it) => !(it && it.done)) || rows[0];
      if (pick) pick.leader = true;
    });
  }
  return list;
}

/** 单组一键复制文本（含组长/已完成标记，连续 6+ 位数字打码，空组返回空串） */
function singleGroupText(group, stamp) {
  const g = group || {};
  const rows = (g.list || []).filter((it) => it && it.name);
  if (!rows.length) return '';
  const lines = ['【' + (g.title || '本组') + ' · 随机排序】', '时间：' + (stamp || stampNow())];
  rows.forEach((it, i) => {
    lines.push((i + 1) + '. ' + maskLongDigits(String(it.name).trim())
      + (it.leader ? '（组长）' : '')
      + (it.done ? '（已完成）' : ''));
  });
  return lines.join('\n');
}

/** 未完成名单一键复制（按模式列剩余成员，脱敏；全完成返回空串） */
function undoneSummaryText(mode, rows, groups, stamp) {
  const lines = ['【随机排序 · 未完成名单】', '时间：' + (stamp || stampNow())];
  let count = 0;
  if (mode === 'group') {
    (groups || []).forEach((g, gi) => {
      const undone = ((g && g.list) || []).filter((it) => it && !it.done && it.name);
      if (!undone.length) return;
      lines.push((g.title || ('第' + (gi + 1) + '组')) + '（' + undone.length + ' 人）：');
      undone.forEach((it) => {
        count++;
        lines.push('· ' + maskLongDigits(String(it.name).trim()) + (it.leader ? '（组长）' : ''));
      });
    });
  } else {
    const undone = (rows || []).filter((it) => it && !it.done && it.name);
    if (!undone.length) return '';
    lines.push('剩余 ' + undone.length + ' 位：');
    undone.forEach((it, i) => { count++; lines.push((i + 1) + '. ' + maskLongDigits(String(it.name).trim())); });
  }
  if (!count) return '';
  return lines.join('\n');
}

function copyText(text) {
  wx.setClipboardData({
    data: String(text || ''),
    fail: (e) => {
      console.error('[random-tools] 复制失败', e && e.errMsg ? e.errMsg : e);
      wx.showToast({ title: '复制失败，请重试', icon: 'none' });
    }
  });
}

function vibrate() {
  if (typeof wx.vibrateShort === 'function') wx.vibrateShort({ type: 'light' });
}

module.exports = {
  STORE_LOTTERY,
  STORE_SHUFFLE,
  STORE_PRESETS,
  MAX_PRESETS,
  MAX_PRESET_NAME,
  MAX_ITEMS,
  pad2,
  stampNow,
  shuffle,
  memberItems,
  orderedMembers,
  numberItems,
  parseExcludedNumbers,
  cleanSolitaireText,
  parseCustom,
  pick,
  balancedGroups,
  pickGroupLeaders,
  swapGroupMembers,
  readCustom,
  saveCustom,
  readLast,
  writeLast,
  lotteryText,
  autoRoundLabel,
  normalizeRoundLabel,
  appendLotteryRound,
  popLastLotteryRound,
  lotteryGroups,
  lotterySummaryText,
  remainingCandidates,
  replaceLotteryWinner,
  normalizeLotteryRounds,
  deriveOrderCallout,
  deferOrderRow,
  invertManualExcluded,
  normalizePresets,
  readPresets,
  savePresets,
  addPreset,
  deletePreset,
  presetText,
  shuffleText,
  maskLongDigits,
  reshuffleUndoneOrder,
  reshuffleUndoneGroups,
  singleGroupText,
  undoneSummaryText,
  copyText,
  vibrate
};
