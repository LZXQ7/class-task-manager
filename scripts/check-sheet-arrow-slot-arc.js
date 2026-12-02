#!/usr/bin/env node
/**
 * 第 68 个门禁：弹层左上角箭头 / 请假时段三选一 / 归档角标宽度
 * =================================================================
 * 2026-10-09 用户实拍三条需求合设。三条都**没有报错、没有异常**，
 * 每一条都能"看起来做完了"却在某处静默失效，所以本门禁守的是**性质**不是像素。
 *
 * ① 弹层左上角箭头（用户原话：「所有弹窗左上角都有个箭头」）
 *    ------------------------------------------------------------------
 *    ⚠️ **箭头不是弹层里的元素** —— bottom-sheet / duty-sheet / dialog 三个组件
 *       内部都没有任何箭头。它是**页面 nav-bar 的返回按钮**从弹层左上角透出来。
 *    🔴 **物理上遮不住**：遮罩是 rgba(0,0,0,0.45)，**盖不暗一个亮色图标**；
 *       面板本身是半透明玻璃（rgba(255,255,255,0.72) + blur），
 *       把面板上移过去也只是把箭头从「遮罩后」挪到「玻璃后」，**仍然隐约可见**。
 *       （用户一开始选的正是「面板上移盖住」，实测不可行后才改成隐藏。）
 *    ✅ 唯一真解法 = **弹层打开时不渲染返回键**：nav-bar 组件加 `sheetOpen` 属性，
 *       wxml 判据 `showBack && !sheetOpen`。
 *    ⚠️ 本条最容易的失效方式：**某个带 show-back 的页面忘了接 sheet-open**
 *       ⇒ 那个页面的箭头又冒出来，而其他页都正常 ⇒ 极难联想到是漏接一行。
 *       所以下面按源码扫**全部**带 show-back 的页面，一个都不许漏。
 *
 * ② 请假时段：全天 / 上午 / 下午 / 晚上 四选一（前三档用户：「很多人都用不明白」；晚上 2026-10-12 补）
 *    ------------------------------------------------------------------
 *    · 钟点**写死**（上午 08:00–12:00 / 下午 13:00–18:00 / 晚上 18:00–21:00），页面只存 key。
 *    · 🔴 **判据极性 = 选中值必须先过白名单**：`setData({ leaveSlot: e.detail.key })`
 *      会让任意 key 写进 leaveSlot，而 `slotOf()` 对未知 key **回落到「全天」**
 *      —— 看着是安全兜底，实际是把「用户点了个不存在的档位」静默变成整天假。
 *    · 🔴 `<segmented>` 的契约是 `triggerEvent('change', { key })`，handler **必须读
 *      `e.detail.key`**。读 `.value` / `dataset` 拿到 undefined ⇒「点了没反应」
 *      （首页「查看名单」踩过；check-segmented.js 也守这条，本门禁做交叉确认）。
 *    · ⚠️ 后端口径**不变**（start_time/end_time 仍是区间内每天相同时段，两列空 = 整天）
 *      ⇒ 这是**纯前端**改动，**不需要重新部署云函数**。本门禁钉住「没碰后端」。
 *    · ⚠️ 历史行也要显示短标签，而 WXML **不能调方法** ⇒ 必须有 `slotText` 字段
 *      （在 JS 里算好）。少了它则新 UI 显示短标签、历史显示旧长串，两处不一致。
 *
 * ③ 归档角标「N 天清除」（用户：「7 天后清除这条太长了」）
 *    ------------------------------------------------------------------
 *    · `.lv-arc` 是 `display:inline-block` 且**本来没有宽度上限** ⇒ 文案变长就无限
 *      撑开，把同一行右侧的假条缩略图顶到边上（用户截图里就是这么花的）。
 *    · 缩短文案只是治标（天数将来若改，同一处穿帮再来一次）⇒ 必须同时钉 `max-width`。
 *
 * 变异自证（8 组，每组都必须被抓，否则是自欺）：
 *   M1 nav-bar 判据去掉 `!sheetOpen`（箭头又透出来）
 *   M2 某个页面漏接 sheet-open（逐页抽）
 *   M3 onLeaveSlot 去掉白名单校验（任意 key 都能写进 leaveSlot）
 *   M4 onLeaveSlot 改读 dataset（segmented 只 emit key ⇒ 点了没反应）
 *   M5 钟点写死改成可被外部改写（leaveSlot 不再是唯一真源）
 *   M6 历史行缺 slotText（新旧两处显示不一致）
 *   M7 .lv-arc 去掉 max-width（长文案又撑开挤掉缩略图）
 *   M8 文案改回「N 天后清除」（用户实拍过的宽度问题回归）
 *
 * 退出码 0 = 过；非 0 = 有问题。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

let bad = 0;
const ok = (m) => console.log('PASS  ' + m);
const fail = (m) => { bad += 1; console.log('FAIL  ' + m); };
const chk = (c, m) => (c ? ok(m) : fail(m));

const NAV_WXML = 'miniprogram/components/nav-bar/index.wxml';
const NAV_JS = 'miniprogram/components/nav-bar/index.js';
const ROSTER_JS = 'miniprogram/pages/roster/index.js';
const ROSTER_WXML = 'miniprogram/pages/roster/index.wxml';
const ROSTER_WXSS = 'miniprogram/pages/roster/index.wxss';
// 2026-11-02：请假时段选择从 roster 迁到 pages/leave（多时段 chips）；
// ②段判据读 leave 页，③段角标仍读 roster 页。
const LEAVE_JS = 'miniprogram/pages/leave/index.js';
const LEAVE_WXML = 'miniprogram/pages/leave/index.wxml';

const navWxml = read(NAV_WXML);
const navJs = read(NAV_JS);
const js = read(ROSTER_JS);
const wxml = read(ROSTER_WXML);
const wxss = read(ROSTER_WXSS);
const leaveJs = read(LEAVE_JS);
const leaveWxml = read(LEAVE_WXML);

/* ------------------------------------------------------------------ */
console.log('── ① 弹层左上角箭头：物理上遮不住，只能不渲染');

chk(/sheetOpen:\s*\{\s*type:\s*Boolean,\s*value:\s*false\s*\}/.test(navJs),
  'nav-bar 有 sheetOpen 属性且**默认 false**（默认关 ⇒ 没弹层的页不受影响）');
chk(/wx:if="\{\{showBack && !sheetOpen\}\}"/.test(navWxml),
  '⚠️⚠️ 返回键判据是 `showBack && !sheetOpen`（弹层开着就不渲染 —— 遮罩/玻璃都遮不住它）');
chk(!/wx:if="\{\{showBack\}\}"/.test(navWxml),
  '⚠️⚠️ 不存在裸的 `wx:if="{{showBack}}"`（那会把 sheetOpen 白改，箭头照样透出来）');

/* ⚠️ 本门禁最重要的一条：**所有**带 show-back 的页面都必须接 sheet-open。
 * 漏一个 ⇒ 那个页面箭头又冒出来，而其他页正常 ⇒ 极难联想到是漏接一行。 */
const pagesDir = path.join(ROOT, 'miniprogram/pages');
const pageFiles = fs.readdirSync(pagesDir)
  .filter((d) => fs.existsSync(path.join(pagesDir, d, 'index.wxml')))
  .map((d) => 'miniprogram/pages/' + d + '/index.wxml');

const backPages = [];
const missingSheet = [];
const noSheetNeeded = [];
pageFiles.forEach((f) => {
  const t = read(f);
  // 带返回按钮 = nav-bar 标签里出现 show-back（无论 true 还是插值）
  const m = /<nav-bar\b[\s\S]*?>/.exec(t);
  if (!m) return;
  if (!/show-back/.test(m[0])) return;
  // 🔴 只有「**贴左上角的底部弹层**」才需要 sheet-open：
  //    `<dialog>` 是**居中**弹窗（z-index 1100），面板不贴左上角 ⇒ 不会穿出箭头。
  if (!/<bottom-sheet\b/.test(t) && !/<duty-sheet\b/.test(t)) {
    noSheetNeeded.push(f.split('/')[2]);
    return;
  }
  backPages.push(f);
  if (!/sheet-open/.test(m[0])) missingSheet.push(f);
});
chk(backPages.length >= 5,
  '扫到「带 show-back 且有底部弹层」的页面 ' + backPages.length + ' 个（'
  + backPages.map((f) => f.split('/')[2]).join('/') + '）');
chk(missingSheet.length === 0,
  '⚠️⚠️ 每个「带 show-back 且有底部弹层」的页面都接了 sheet-open —— 漏接：'
  + (missingSheet.length ? missingSheet.map((f) => f.split('/')[2]).join(', ') : '无'));
// 反向自证：确实存在「带返回键但**不需要** sheet-open」的页
//   （bind 用的是居中 dialog、doc 根本没弹层）
// ⇒ 证明上面那条判据做了区分，不是「一律要求接」蒙对的。
chk(noSheetNeeded.indexOf('doc') >= 0,
  '自证：doc 页（带 show-back 但**无任何弹层**）被正确排除，不判它漏接');
chk(noSheetNeeded.indexOf('bind') >= 0,
  '自证：bind 页（带 show-back 但用的是**居中 dialog**）被正确排除');

/* 页面上的 sheet-open 表达式必须覆盖该页**全部**弹层标志。
 * 判据：与同页 page-meta 的表达式比对（page-meta 已列了全部 show 标志，是现成真源）。
 * ⚠️ page-meta 的表达式**可能没有外层括号**（单标志时作者常写成
 *    `{{pickerShow ? ... }}`），所以要把「有括号」和「无括号」两种形态都认掉，
 *    否则 manual 页会被误判成「没有 page-meta 可核对」（第一版就踩了）。 */
pageFiles.forEach((f) => {
  const t = read(f);
  const m = /<nav-bar\b[\s\S]*?>/.exec(t);
  if (!m || !/sheet-open/.test(m[0])) return;
  const page = f.split('/')[2];
  // 两种形态：{{(a || b)}} 与 {{a}}
  let flags = null;
  let m1 = /page-meta[^>]*page-style="\{\{\(([^)]*)\)/.exec(t);
  if (m1) flags = m1[1].match(/[A-Za-z]+Show/g) || [];
  else {
    const m2 = /page-meta[^>]*page-style="\{\{\s*([A-Za-z]+Show)\s*\?/.exec(t);
    if (m2) flags = [m2[1]];
  }
  if (!flags) {
    fail(page + '：sheet-open 接了，但本页没有 page-meta 表达式可核对（无法确认覆盖全）');
    return;
  }
  const navExpr = /sheet-open="\{\{([^}]*)\}\}"/.exec(m[0]);
  const navTxt = navExpr ? navExpr[1] : '';
  const lack = flags.filter((x) => navTxt.indexOf(x) < 0);
  chk(lack.length === 0,
    page + '：sheet-open 覆盖 page-meta 里全部 ' + flags.length + ' 个弹层标志'
    + (lack.length ? '（漏：' + lack.join(', ') + '）' : ''));
});

/* ------------------------------------------------------------------ */
console.log('');
console.log('── ② 请假时段 = 全天 / 上午 / 下午 / 晚上 可多选（2026-11-02 多时段制）');
/* ⚠️ 2026-11-02 起时段从「四选一 segmented（leaveSlot + LEAVE_SLOTS + slotOf/slotLabel）」
 * 改为「多时段 period chips（am/pm/eve 任意组合 + all 清空）」；periods 数组是权威字段，
 * start_time/end_time 仅由其派生回填（供旧读取路径兼容），不再参与实时判定。
 * 旧判据钉的是已消失的 segmented ⇒ 全部假红。以下按新实现钉真实不变量。 */

const stripCode = (src) => src
  .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
  .replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length));
const jsCode = stripCode(js);
const wxmlCode = stripCode(wxml);
// ②段时段在 leave 页；③段角标仍在 roster 页 —— 两套变量别混。
const leaveCode = stripCode(leaveJs);
const leaveWxmlCode = stripCode(leaveWxml);

/* ① 时段档位唯一真源：PERIOD_ORDER + PERIOD_DEFS_FRONT（钟点写死，页面只存 key） */
chk(/const PERIOD_ORDER = \['am', 'pm', 'eve'\]/.test(leaveJs),
  'PERIOD_ORDER 固定顺序 = am/pm/eve（文案顺序与点选先后无关）');
const defBlock = /const PERIOD_DEFS_FRONT = \{([\s\S]*?)\n\};/.exec(leaveJs);
chk(!!defBlock, '能定位 PERIOD_DEFS_FRONT（钟点唯一真源）');
if (defBlock) {
  const b = defBlock[1];
  chk(/am:\s*\{\s*label:\s*'上午',\s*start:\s*'08:00',\s*end:\s*'12:00'/.test(b),
    "⚠️ 上午 = 08:00–12:00（用户定的作息）");
  chk(/pm:\s*\{\s*label:\s*'下午',\s*start:\s*'13:00',\s*end:\s*'18:00'/.test(b),
    "⚠️ 下午 = 13:00–18:00");
  chk(/eve:\s*\{\s*label:\s*'晚上',\s*start:\s*'18:00',\s*end:\s*'21:00'/.test(b),
    "⚠️ 晚上 = 18:00–21:00；钟点写错整档就废了");
}

/* ② UI：四个 lv-chip（all/am/pm/eve）+ onPeriodTap，不是 segmented 四选一 */
['all', 'am', 'pm', 'eve'].forEach((k) => {
  chk(new RegExp('data-k="' + k + '"[^>]*bindtap="onPeriodTap"').test(leaveWxmlCode),
    '时段 chip `' + k + '` 挂 onPeriodTap（多时段可组合）');
});
chk(!/<segmented\b[\s\S]*?leaveSlot/.test(leaveWxmlCode),
  '旧的四选一 segmented(leaveSlot) 已移除（多时段制不再单选）');

/* ③ handler：白名单 + all 清空 + 单一入口 _setLeavePeriods 归一（去重、固定顺序、算好提示文案） */
const tapFn = /onPeriodTap\(e\)\s*\{([\s\S]*?)\n  \},/.exec(leaveJs);
chk(!!tapFn, '能定位 onPeriodTap');
if (tapFn) {
  const b = tapFn[1];
  chk(/e\.currentTarget\.dataset\.k/.test(b),
    '读 e.currentTarget.dataset.k（chip 是 tap 视图，key 放 data-k）');
  chk(/k === 'all'[\s\S]{0,80}_setLeavePeriods\(\[\]\)/.test(b),
    '「全天」= 清空选择（[] ⇒ 后端判整天假）');
  chk(/\['am', 'pm', 'eve'\]\.indexOf\(k\) < 0\) return/.test(b),
    '⚠️ 非法 key 先过白名单再改（防止拼出非法 periods 到后端）');
  chk(/_setLeavePeriods\(/.test(b), '点选统一走 _setLeavePeriods（改档位只有单一入口）');
}
const setFn = /_setLeavePeriods\(arr\)\s*\{([\s\S]*?)\n  \},/.exec(leaveJs);
chk(!!setFn, '能定位 _setLeavePeriods');
if (setFn) {
  const b = setFn[1];
  chk(/norm\.indexOf\(k\) < 0/.test(b), '⚠️ periods 去重（同一档不能出现两次）');
  chk(/leavePeriodHint:\s*hint/.test(b),
    '提示文案走 periodRangeText（固定顺序 + 相邻合并，与点选先后无关）');
  chk(/periodAllOn|periodAmOn|periodPmOn|periodEveOn/.test(b),
    '四个 chip 的选中态由 periods 反推（单一数据源，不另存布尔）');
}

/* ④ 提交：periods 数组是权威字段，前端不存具体时分（钟点只在 PERIOD_DEFS_FRONT） */
const applyFn = /api\.leaveApply\(\{([\s\S]*?)\}, \{ toast: false \}\)/.exec(leaveJs);
chk(!!applyFn, '能定位 leaveApply 调用');
if (applyFn) {
  chk(/periods,/.test(applyFn[1]),
    '⚠️ 提交 payload 带 periods 数组（权威字段；不再传 slot.start/end）');
}
chk(/const \{ startDate, endDate, leavePeriods/.test(leaveJs),
  '提交入口从 data 取 leavePeriods（单一数据源）');
chk(/const periods = leavePeriods \|\| \[\];/.test(leaveJs)
  && !/this\.data\.myPeriods|leaveTimes \|\|/.test(leaveCode),
  '⚠️ periods 唯一来源是 leavePeriods（不许掺第二份私有字段 ⇒ 前端成第二个真源）');
chk(!/leaveStartTime|leaveEndTime|leaveTimes|leaveSlot/.test(leaveCode),
  '旧时段字段（leaveSlot / leaveTimes / leaveStart/EndTime）已彻底删除');
chk(!/<picker mode="time"/.test(leaveWxmlCode), '旧 time picker 已移除（多时段制不手输时分）');

/* ⑤ 显示：历史行用 periodsText（JS 在映射时算好，WXML 不能调方法） */
chk(/periodRangeText\(x\.periods\)/.test(leaveJs),
  'JS 里把 periods 反推成 periodsText（WXML 不能调方法）');
chk(/\{\{item\.periodsText\}\}/.test(leaveWxmlCode),
  '历史行用 {{item.periodsText}} 渲染时段');

/* ⑥ 后端口径：PERIOD_DEFS + periodsToTime 存在（start/end_time 只作派生兼容） */
const adj = read('cloudfunctions/adjust/index.js');
chk(/const PERIOD_DEFS = \{/.test(adj) && /function periodsToTime\(periods\)/.test(adj),
  '后端 periods 权威（PERIOD_DEFS + periodsToTime 派生回填）；前后端口径同源');

/* ------------------------------------------------------------------ */
console.log('');
console.log('── ③ 归档角标「N 天清除」');

const arcFn = /\.lv-arc\s*\{([^}]*)\}/.exec(wxss);
chk(!!arcFn, 'wxss 有 .lv-arc 规则');
if (arcFn) {
  const b = arcFn[1];
  chk(/max-width:\s*\d+rpx/.test(b),
    '⚠️⚠️ .lv-arc 有 max-width（它是 inline-block，没上限就会随文案撑开、把右侧缩略图挤出去）');
  chk(/overflow:\s*hidden/.test(b) && /white-space:\s*nowrap/.test(b) && /text-overflow:\s*ellipsis/.test(b),
    '⚠️ 配套 overflow:hidden + nowrap + ellipsis（只写 max-width 不会省略，会被容器裁出半个字）');
}
chk(/clearInDays > 0 \? \(x\.clearInDays \+ ' 天清除'\)/.test(jsCode),
  "⚠️⚠️ 文案是「N 天清除」而不是「N 天后清除」（用户实拍「这条太长了」）");
chk(!/天后清除/.test(jsCode),
  '⚠️ 不再出现「天后清除」（文案改回去了 = 宽度问题回归）');

/* ------------------------------------------------------------------ */
console.log('');
console.log('── ④ 变异自证：改坏一处必须被抓到（内存副本，不落盘）');

/** 跑判据，返回失败条数；只用于变异对比 */
function judge(over) {
  const o = over || {};
  const vNavWxml = o.navWxml || navWxml;
  const vNavJs = o.navJs || navJs;
  const vJs = o.js || js;
  const vWxml = o.wxml || wxml;
  const vWxss = o.wxss || wxss;
  const vLeaveJs = o.leaveJs || leaveJs;
  const vLeaveWxml = o.leaveWxml || leaveWxml;
  const vPages = o.pages || null;
  let n = 0;
  const push = (c) => { if (!c) n += 1; };

  // ① nav-bar
  push(/sheetOpen:\s*\{\s*type:\s*Boolean,\s*value:\s*false\s*\}/.test(vNavJs));
  push(/wx:if="\{\{showBack && !sheetOpen\}\}"/.test(vNavWxml));
  push(!/wx:if="\{\{showBack\}\}"/.test(vNavWxml));
  // 逐页：带 show-back 且有**底部弹层**的都必须接 sheet-open
  //（dialog 居中不贴左上角 ⇒ 不需要，否则 bind 页会被误判成漏接）
  // ⚠️ `vPages` 既是**文件列表**（基线）又是**内容覆盖表**（页面级变异），
  //    两种形态都支持：`Array.isArray` 分开走，否则下面的 forEach 会挂在对象上。
  //    （第一版只写了数组一种，页面级变异一跑就 `scan.forEach is not a function`。）
  const files = vPages && !Array.isArray(vPages) ? pageFiles : (vPages || pageFiles);
  const table = (vPages && !Array.isArray(vPages)) ? vPages : null;
  let missing = 0;
  files.forEach((f) => {
    const t = (table && table[f]) ? table[f] : read(f);
    const m = /<nav-bar\b[\s\S]*?>/.exec(t);
    if (!m) return;
    if (!/show-back/.test(m[0])) return;
    if (!/<bottom-sheet\b/.test(t) && !/<duty-sheet\b/.test(t)) return;
    if (!/sheet-open/.test(m[0])) missing += 1;
  });
  push(missing === 0);

  // ② 时段（2026-11-02 多时段制，在 leave 页；vCode/vWxmlCode 留给用户③段角标=roster）
  const vCode = stripCode(vJs);
  const vWxmlCode = stripCode(vWxml);
  const vLeaveCode = stripCode(vLeaveJs);
  const vLeaveWxmlCode = stripCode(vLeaveWxml);
  push(/const PERIOD_ORDER = \['am', 'pm', 'eve'\]/.test(vLeaveJs));
  const db = /const PERIOD_DEFS_FRONT = \{([\s\S]*?)\n\};/.exec(vLeaveJs);
  push(!!db);
  if (db) {
    const b = db[1];
    push(/am:\s*\{\s*label:\s*'上午',\s*start:\s*'08:00',\s*end:\s*'12:00'/.test(b));
    push(/pm:\s*\{\s*label:\s*'下午',\s*start:\s*'13:00',\s*end:\s*'18:00'/.test(b));
    push(/eve:\s*\{\s*label:\s*'晚上',\s*start:\s*'18:00',\s*end:\s*'21:00'/.test(b));
  }
  ['all', 'am', 'pm', 'eve'].forEach((k) => {
    push(new RegExp('data-k="' + k + '"[^>]*bindtap="onPeriodTap"').test(vLeaveWxmlCode));
  });
  push(!/<segmented\b[\s\S]*?leaveSlot/.test(vLeaveWxmlCode));
  const tf = /onPeriodTap\(e\)\s*\{([\s\S]*?)\n  \},/.exec(vLeaveJs);
  push(!!tf);
  if (tf) {
    const b = tf[1];
    push(/e\.currentTarget\.dataset\.k/.test(b));
    push(/k === 'all'[\s\S]{0,80}_setLeavePeriods\(\[\]\)/.test(b));
    push(/\['am', 'pm', 'eve'\]\.indexOf\(k\) < 0\) return/.test(b));
    push(/_setLeavePeriods\(/.test(b));
  }
  const sf = /_setLeavePeriods\(arr\)\s*\{([\s\S]*?)\n  \},/.exec(vLeaveJs);
  push(!!sf);
  if (sf) {
    const b = sf[1];
    push(/norm\.indexOf\(k\) < 0/.test(b));
    push(/leavePeriodHint:\s*hint/.test(b));
    push(/periodAllOn|periodAmOn|periodPmOn|periodEveOn/.test(b));
  }
  const ap = /api\.leaveApply\(\{([\s\S]*?)\}, \{ toast: false \}\)/.exec(vLeaveJs);
  push(!!ap);
  if (ap) push(/periods,/.test(ap[1]));
  push(/const \{ startDate, endDate, leavePeriods/.test(vLeaveJs));
  push(/const periods = leavePeriods \|\| \[\];/.test(vLeaveJs)
    && !/this\.data\.myPeriods|leaveTimes \|\|/.test(vLeaveCode));
  push(!/leaveStartTime|leaveEndTime|leaveTimes|leaveSlot/.test(vLeaveCode));
  push(!/<picker mode="time"/.test(vLeaveWxmlCode));
  push(/periodRangeText\(x\.periods\)/.test(vLeaveJs));
  push(/\{\{item\.periodsText\}\}/.test(vLeaveWxmlCode));

  // ③ 角标
  const af = /\.lv-arc\s*\{([^}]*)\}/.exec(vWxss);
  push(!!af);
  if (af) {
    const b = af[1];
    push(/max-width:\s*\d+rpx/.test(b));
    push(/overflow:\s*hidden/.test(b) && /white-space:\s*nowrap/.test(b) && /text-overflow:\s*ellipsis/.test(b));
  }
  push(/clearInDays > 0 \? \(x\.clearInDays \+ ' 天清除'\)/.test(vCode));
  push(!/天后清除/.test(vCode));
  return n;
}

const MUT = [
  {
    name: 'M1 nav-bar 判据去掉 !sheetOpen（箭头又从弹层左上角透出来）',
    apply: () => ({ navWxml: navWxml.replace('showBack && !sheetOpen', 'showBack') })
  },
  {
    // ⚠️ 这模拟的是最真实的事故形态：**只漏一页**，其他页都正常 ⇒
    //    线上表现是「成员页有箭头、首页没有」，极难联想到是漏接一行。
    //    （用**单页覆盖表**而不是全局 replace —— 全局改会让 5 页一起红，
    //     判据就测不出「漏一页」这个真实场景。）
    //
    // 🔴 变异手法必须是**删掉整个属性**而不是改名（`sheet-open=` → `sheet-opened=`）：
    //    改名之后 `/sheet-open/` 判据**仍然为真**（它是 `sheet-opened` 的子串）⇒
    //    变异体没被真正改坏，门禁测不到「漏接」⇒ 假自证。第一版就栽在这。
    name: 'M2 只漏 roster 一页的 sheet-open（单页漏接 ⇒ 该页箭头又冒出来，其他页正常）',
    pagesMutate: (t, f) => (f.indexOf('/roster/') >= 0
      ? t.replace(/\s+sheet-open="\{\{[^}]*\}\}"/, '')
      : t)
  },
  {
    name: 'M3 _setLeavePeriods 去掉去重（同一档可进两次 ⇒ periods 脏数据）',
    apply: () => ({
      leaveJs: leaveJs.replace("if (['am', 'pm', 'eve'].indexOf(k) >= 0 && norm.indexOf(k) < 0) norm.push(k);",
        "if (['am', 'pm', 'eve'].indexOf(k) >= 0) norm.push(k);")
    })
  },
  {
    name: 'M4 onPeriodTap 去掉白名单校验（任意 key 都能进 periods ⇒ 后端静默丢弃）',
    apply: () => ({
      leaveJs: leaveJs.replace("if (['am', 'pm', 'eve'].indexOf(k) < 0) return;", '')
    })
  },
  {
    name: 'M5 提交时 periods 换第二份私有数据（前端又成第二个真源）',
    apply: () => ({
      leaveJs: leaveJs.replace('const periods = leavePeriods || [];',
        'const periods = this.data.myPeriods || leavePeriods || [];')
    })
  },
  {
    name: 'M6 历史行缺 periodsText（新 UI 显示短标签、历史显示旧长串 ⇒ 两处不一致）',
    apply: () => ({
      leaveWxml: leaveWxml.replace(/\{\{item\.periodsText\}\}/g, '{{item.startDate}}')
    })
  },
  {
    name: 'M7 .lv-arc 去掉 max-width（长文案又撑开、把右侧假条缩略图挤出去）',
    apply: () => ({ wxss: wxss.replace(/max-width: 200rpx;\n/, '') })
  },
  {
    name: 'M8 角标文案改回「N 天后清除」（用户实拍过的宽度问题回归）',
    apply: () => ({ js: js.replace("+ ' 天清除'", "+ ' 天后清除'") })
  }
];

let caught = 0;
MUT.forEach((c) => {
  // ⚠️ **每组变异跑之前先确认基线为 0**：基线非 0 说明「判据与实现已漂移」，
  //    此时「抓到变异」毫无意义（可能是那条本来就红的判据在背锅）⇒ 单独判死。
  const before = judge();
  if (before !== 0) {
    fail('变异「' + c.name + '」跑之前基线就不为 0（' + before + ' 条）—— 判据与实现已漂移，先修判据');
    bad += 1;
    return;
  }
  let over = {};
  try {
    // ⚠️ 绝不用 sed -i（本机 Git Bash 的 /tmp 不可写 ⇒ 变异静默失败 ⇒ **假自证**）。
    //    一律在**内存**里改写后交给 judge。
    if (c.pagesMutate) {
      // 页面级变异：整页内容改写成覆盖表，judge 用 vPages 读它
      const patched = {};
      pageFiles.forEach((f) => { patched[f] = c.pagesMutate(read(f), f); });
      over.pages = patched;
    }
    if (c.apply) over = Object.assign(over, c.apply());
  } catch (e) {
    fail('变异「' + c.name + '」构造失败：' + e.message);
    bad += 1;
    return;
  }
  let n;
  try {
    n = judge(over);
  } catch (e) {
    fail('变异「' + c.name + '」跑挂了（' + e.message + '）—— 变异体必须能真跑');
    bad += 1;
    return;
  }
  if (n > 0) { ok('变异「' + c.name + '」被门禁抓到（' + n + ' 条判据翻红）'); caught += 1; }
  else { fail('变异「' + c.name + '」**没被抓到** —— 判据失效'); bad += 1; }
});

if (caught === MUT.length) ok(MUT.length + '/' + MUT.length + ' 条变异全部被抓');

console.log('');
if (bad) {
  console.log('[FAIL] ' + bad + ' 项未通过');
  process.exit(1);
}
console.log('[PASS] 弹层箭头/请假时段/归档角标体检全部通过');