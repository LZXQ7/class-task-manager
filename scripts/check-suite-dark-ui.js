#!/usr/bin/env node
'use strict';
const { runSuite } = require('./gates/engine');
const RULES = [
  ["check-chip-anim", async (fs, path, ROOT, console, process, E) => {
const MINI = path.join(ROOT, 'miniprogram'); const read = (rel) => fs.readFileSync(path.join(MINI, rel), 'utf8'); let failed = 0; const ok = (m) => console.log('PASS  ' + m);
const bad = (m) => { failed += 1; console.log('FAIL  ' + m); }; const chk = (c, m) => (c ? ok(m) : bad(m)); console.log('── ① 共享动画类 .chip-motion（唯一来源：app.wxss）'); const appWxss = read('app.wxss'); {
const m = /\.chip-motion\s*\{([^}]*)\}/.exec(appWxss); chk(!!m, 'app.wxss 定义了 .chip-motion'); const body = m ? m[1] : ''; chk(/transition:[^;]*\bpadding\b/.test(body), '过渡的是 **padding**（布局属性）—— 邻项才会跟着让位，而不是只改绘制');
chk(/transition:[^;]*\btransform\b/.test(body), '过渡列表里有 transform（选中轻微顶起的手感）'); chk(/transition:[^;]*background-color/.test(body) && /transition:[^;]*color/.test(body), '过渡列表里有颜色（选中态换色不再硬切）');
chk(!/transition:\s*all/.test(body), '没有用 transition: all（会把 margin/height 一起过渡，整行逐帧重排）'); ['height', 'width', 'margin', 'top', 'left'].forEach((p) => { chk(!new RegExp('transition:[^;]*\\b' + p + '\\b').test(body),
'过渡列表里没有 ' + p + '（布局属性，会触发整行重排）'); }); const on = /\.chip-motion\.on\s*\{([^}]*)\}/.exec(appWxss); chk(!!on && /transform:\s*scale\(/.test(on[1]), '.chip-motion.on 有 scale（选中的那一下「顶起来」）');
chk(!/\.chip-motion\s*\{[^}]*will-change/.test(appWxss), '没有常驻 will-change（这个类挂在 50+ 个成员格上，常驻提示层白吃内存）'); const rm = /@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.chip-motion[\s\S]*?\}\s*\}/.exec(appWxss);
chk(!!rm, '开启「减少动态效果」时标签动画退化为瞬时（无障碍兜底）'); }
console.log('\n── ② 每一族多选标签：挂了 class + 给了变宽目标值'); const CHIPS = [ { page: 'roster', cls: 'mb-chip', kind: 'grow', what: '名册 · 全班/仅班委筛选' },
{ page: 'timetable', cls: 'f-chip', kind: 'grow', what: '课表表单 · 分组/星期/节次/周次/调课' }, { page: 'timetable', cls: 'wk-chip', kind: 'pop', what: '课表 · 周次选择' }
];
function padRpx(src, selector) { const re = new RegExp('\\.' + selector.replace('.', '\\.') + '\\s*\\{([^}]*)\\}'); const m = re.exec(src); if (!m) return NaN; const p = /padding:\s*([^;]+);?/.exec(m[1]);
if (!p) return NaN; const nums = (p[1].match(/(\d+(?:\.\d+)?)rpx/g) || []).map((x) => parseFloat(x)); return nums.length ? nums[nums.length - 1] : NaN; }
function occurrences(wxml, cls) { const re = new RegExp('class="' + cls + '(?=[\\s"])([^"]*)"', 'g'); const out = []; let m; while ((m = re.exec(wxml))) out.push(m[1]); return out; }
CHIPS.forEach((c) => { const mp = require('./lib/mp-paths'); const wxml = read(mp.pageRel(c.page, 'index.wxml')); const wxss = read(mp.pageRel(c.page, 'index.wxss')) + '\n' + read('app.wxss'); const occ = occurrences(wxml, c.cls);
chk(occ.length > 0, c.page + ' · .' + c.cls + '（' + c.what + '）在 wxml 里有使用（' + occ.length + ' 处）'); const missing = occ.filter((rest) => !/\bchip-motion\b/.test(rest)); chk(missing.length === 0,
c.page + ' · .' + c.cls + ' 每一处都挂了 chip-motion（漏挂 ' + missing.length + ' 处）'); const own = new RegExp('\\.' + c.cls + '\\s*\\{([^}]*)\\}').exec(wxss); const ownBody = own ? own[1] : '';
const onBody = (new RegExp('\\.' + c.cls + '\\.on\\s*\\{([^}]*)\\}').exec(wxss) || [])[1] || ''; chk(!/transition\s*:/.test(ownBody), c.page + ' · .' + c.cls + ' 自己没有再写 transition（写了会覆盖 .chip-motion，动画静默消失）');
if (c.kind === 'grow') { const base = padRpx(wxss, c.cls); const on = padRpx(wxss, c.cls + '.on'); chk(!Number.isNaN(base) && !Number.isNaN(on) && on > base,
c.page + ' · .' + c.cls + ' 选中后横向 padding 变大（' + base + 'rpx → ' + on
+ 'rpx）—— 没有目标值 = 宽度没变 = 动画看不见'); } else { chk(/width:\s*\d+rpx/.test(ownBody), c.page + ' · .' + c.cls + ' 是固定宽格子（只轻微顶起、不挤开邻项，避免 50+ 格整片重排）'); chk(!/transform\s*:/.test(onBody),
c.page + ' · .' + c.cls + '.on 没有自己的 transform（会盖掉 .chip-motion.on 的 scale）'); }
if (/border\s*:/.test(onBody)) { chk(/border:\s*\d+rpx solid transparent/.test(ownBody) || /box-sizing:\s*border-box/.test(ownBody), c.page + ' · .' + c.cls + ' 默认挂透明边框 / border-box（选中只换颜色，盒子不会被凭空撑大 4rpx）'); }
}); console.log('\n── ③ 有意排除的：单选且等分的 segmented（不是多选标签）'); { const seg = read('components/segmented/index.wxss'); const segItem = /\.seg-item\s*\{([^}]*)\}/.exec(seg);
chk(!!segItem && /transition:[^;]*background/.test(segItem[1]), 'segmented：单选等分，不参与挤开；已有 background/color 过渡（切换不是硬切）'); }
console.log('\n── ④ 双向自证'); { const badMotion = '.chip-motion { transition: transform .22s ease; }'; chk(!/transition:[^;]*\bpadding\b/.test(badMotion), '自证：只过渡 transform 的样本会被判「邻项不会让位」');
const badWxss = '.np-cls { padding: 0 24rpx; }\n.np-cls.on { color: #FFF; background: #3370FF; }'; chk(Number.isNaN(padRpx(badWxss, 'np-cls.on')), '自证：.on 没给 padding 的样本会被抓到（动画等于没加）');
const badWxml = '<view class="np-cls {{noticeAllClasses ? \'on\' : \'\'}}">全部班级</view>'; chk(occurrences(badWxml, 'np-cls').filter((r) => !/\bchip-motion\b/.test(r)).length === 1, '自证：wxml 漏挂 chip-motion 的样本会被抓到');
const goodWxml = '<view class="np-chips"><view class="np-chip chip-motion {{on ? \'on\' : \'\'}}">x</view></view>'; chk(occurrences(goodWxml, 'np-chip').length === 1, '自证：.np-chips（容器）不会被误当成 .np-chip（标签）'); }
console.log(''); if (failed) { console.log('❌ 失败 ' + failed + ' 项'); process.exit(1); }
console.log('✅ 多选标签「挤开」动画校验通过（覆盖 ' + CHIPS.length + ' 族标签）');
  }],
  ["check-committee-action-card", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const SRC = { js: read('miniprogram/pages/home/index.js'), wxml: read('miniprogram/pages/home/index.wxml'), wxss: read('miniprogram/pages/home/index.wxss')
};
function methodBody(src, signature) { const i = src.indexOf(signature); if (i < 0) return ''; const rest = src.slice(i + signature.length); const end = rest.search(/\n  [\w$]+\([^)]*\) \{/);
return end < 0 ? rest : rest.slice(0, end); }
function audit(S) { const bad = []; const need = (name, cond) => { if (!cond) bad.push(name); }; const js = S.js, methods = {}; methods.load = methodBody(js, '  load(force) {');
methods.act = methodBody(js, '  _loadCommitteeActions() {'); methods.cache = methodBody(js, '  _writeHomeCache('); methods.leaveNav = methodBody(js, '  onActionLeave() {');
methods.swapNav = methodBody(js, '  onActionSwap() {'); need('gateMethod', !!methods.act); need('gateApprove', /app\.canApprove\(\)/.test(methods.act)); need('gateSchedule', /app\.canSchedule\(\)/.test(methods.act));
need('gateLeaveApi', /api\.leavePendingList\(/.test(methods.act)); need('gateSwapApi', /api\.adjustPending\(/.test(methods.act)); need('noSwapCountAlias', methods.act.indexOf('pendingSwapCount') < 0);
need('gateInFlight', /if \(this\._actInFlight\)/.test(methods.act)); need('gateSeqGuard', /seq !== this\._actSeq/.test(methods.act));
need('gatePreserve', /this\.data\.leavePendingCount/.test(methods.act) && /this\.data\.swapPendingCount/.test(methods.act)); need('gateNoZeroOnFail', /actionsFailed: failed/.test(methods.act));
need('gateHook', methods.load.indexOf('this._loadCommitteeActions();') >= 0); const ci = methods.load.indexOf('this._writeHomeCache({');
const cacheCall = ci >= 0 ? methods.load.slice(ci, methods.load.indexOf('});', ci) + 3) : ''; need('gateNoCache', cacheCall.indexOf('leavePendingCount') < 0 && cacheCall.indexOf('swapPendingCount') < 0);
need('gateLeaveNav', /\/pkg-affairs\/leave\/index\?tab=approve/.test(methods.leaveNav) && /fail: \(\) => wx\.showToast/.test(methods.leaveNav));
need('gateSwapNav', /globalData\.openApps = true/.test(methods.swapNav) && /wx\.switchTab/.test(methods.swapNav) && /globalData\.openApps = false/.test(methods.swapNav) && /wx\.showToast/.test(methods.swapNav));
need('gateWxmlCard', /wx:if="\{\{showActionCard\}\}"/.test(S.wxml)); need('gateWxmlRows', /bindtap="onActionLeave"/.test(S.wxml) && /bindtap="onActionSwap"/.test(S.wxml));
need('gateWxmlRefresh', /bindtap="onActionRefresh"/.test(S.wxml) && /失败·重试/.test(S.wxml)); need('gateWxss', /\.act-card\s*\{/.test(S.wxss) && /\.act-row\s*\{/.test(S.wxss) && /\.act-num\s*\{/.test(S.wxss));
const doc = fs.readFileSync(path.join(ROOT, 'DECISIONS.md'), 'utf8') + '\n' + (() => { try { return fs.readFileSync(path.join(ROOT, 'docs/archive/DECISIONS-2026-11-30-to-12-20.md'), 'utf8'); } catch (e) { return ''; } })(); need('gateDecision', doc.indexOf('## 2026-11-30 · 首页班委行动卡') >= 0
    && doc.indexOf('`miniprogram/pages/home/index.wxml`') >= 0);
return bad; }
const problems = audit(SRC); if (!problems.length) console.log('  ✓ 班委行动卡门禁：数字来源 / 门控 / 并发 / 失败保留 / 直达入口 / 0 待办隐藏 全部在位'); else { console.log('  ✗ 班委行动卡门禁未通过（' + problems.length + ' 项）：');
problems.forEach(p => console.log('    · ' + p)); }
console.log('\n── 变异自证（改坏一处必须翻红）'); let pass = 0, fail = 0;
function chk(cond, name) { if (cond) { pass++; console.log('  ✓ 抓到 → ' + name); } else { fail++; console.log('  ✗ 漏放 → ' + name); } }
const M = [ { name: '去掉请假审批权门控', patch: { js: SRC.js.replace("const canApprove = !!(app && typeof app.canApprove === 'function' && app.canApprove());", 'const canApprove = true;') },
judge: b => b.some(x => /gateApprove/.test(x))
}, { name: '换班数改从 dutyToday 别名取（队列错配）', patch: { js: SRC.js.replace('api.adjustPending({}, { toast: false, retry: 1 })', 'Promise.resolve([r.dutyTodayPending])') }, judge: b => b.some(x => /gateSwapApi/.test(x))
}, { name: '去掉在途并发锁', patch: { js: SRC.js.replace('if (this._actInFlight) { this._actPending = true; return Promise.resolve(); }', 'if (false) { /* 去掉并发锁 */ }') }, judge: b => b.some(x => /gateInFlight/.test(x))
}, { name: '失败时把数字清零（伪装暂无待办）', patch: { js: SRC.js.replace("(this.data.leavePendingCount || 0)", '0') }, judge: b => b.some(x => /gatePreserve/.test(x))
}, { name: '去掉身份切换旧响应丢弃', patch: { js: SRC.js.split('seq !== this._actSeq').join('false') }, judge: b => b.some(x => /gateSeqGuard/.test(x))
}, { name: '直达请假审批失败静默', patch: { js: SRC.js.replace("fail: () => wx.showToast({ title: '打开请假审批失败，请重试', icon: 'none' })", 'fail: () => {}') }, judge: b => b.some(x => /gateLeaveNav/.test(x))
}, { name: '行动卡不再做 0 待办隐藏', patch: { wxml: SRC.wxml.replace('wx:if="{{showActionCard}}"', 'wx:if="{{true}}"') }, judge: b => b.some(x => /gateWxmlCard/.test(x))
}, { name: '计数写进 homeSnap 持久缓存', patch: { js: SRC.js.replace('this._writeHomeCache({', 'this._writeHomeCache({ leavePendingCount: 1,') }, judge: b => b.some(x => /gateNoCache/.test(x)) }
]; M.forEach(mu => { const X = Object.assign({}, SRC, mu.patch); chk(mu.judge(audit(X)), mu.name); }); console.log('\n通过=' + pass + ' 失败=' + (fail + problems.length)); process.exit(problems.length || fail ? 1 : 0);
  }],
  ["check-corner-clip", async (fs, path, ROOT, console, process, E) => {
const MINI = path.join(ROOT, 'miniprogram'); let failed = 0; const ok = (m) => console.log('PASS  ' + m); const bad = (m) => { failed += 1; console.log('FAIL  ' + m); };
const readMini = (rel) => fs.readFileSync(path.join(MINI, rel), 'utf8');
function stripCss(src) { return src.replace(/\/\*[\s\S]*?\*\//g, ''); }
function stripWxml(src) { return src.replace(/<!--[\s\S]*?-->/g, ''); }
function blockOf(css, cls) { const re = new RegExp('\\.' + cls.replace(/[-]/g, '\\-') + '\\s*\\{', 'g'); let m; while ((m = re.exec(css))) { const before = css.slice(Math.max(0, m.index - 1), m.index);
if (/[A-Za-z0-9_-]/.test(before)) continue; const open = m.index + m[0].length - 1; let depth = 0; for (let i = open; i < css.length; i++) { if (css[i] === '{') depth += 1; else if (css[i] === '}') { depth -= 1;
if (depth === 0) return css.slice(open + 1, i); }
}
return ''; }
return ''; }
function tagWith(wxml, cls) { const re = new RegExp('<[a-z-]+[^>]*class="[^"]*\\b' + cls.replace(/[-]/g, '\\-') + '\\b[^"]*"[^>]*>', 'g'); const out = []; let m; while ((m = re.exec(wxml))) out.push(m[0]); return out; }
const PAGE = { noticeWxss: stripCss(readMini('pkg-affairs/notice/index.wxss')), noticeWxml: stripWxml(readMini('pkg-affairs/notice/index.wxml')), classesWxss: stripCss(readMini('pkg-manage/classes/index.wxss')),
classesWxml: stripWxml(readMini('pkg-manage/classes/index.wxml')), appWxss: stripCss(readMini('app.wxss')), }; console.log('--- C1 左滑裁切容器与卡片圆角一致（通知 / 班级） ---'); { const cases = [
{ name: '通知页', w: PAGE.noticeWxss, wxml: PAGE.noticeWxml, clip: 'nt-item', card: 'nt-card', cardGlobal: { css: PAGE.appWxss, cls: 'card' }, shadow: '--glass-shadow' },
{ name: '班级页', w: PAGE.classesWxss, wxml: PAGE.classesWxml, clip: 'cl-swipe', card: 'cl-card', cardGlobal: null, shadow: '--shadow-1' }, ]; for (const c of cases) { const clip = blockOf(c.w, c.clip);
const card = blockOf(c.w, c.card); if (!clip || !card) {
      bad(`${c.name} 抽不出 .${c.clip} / .${c.card} 规则块`);
continue; }
    if (/(^|[;\s])overflow\s*:\s*hidden/.test(clip)) ok(`${c.name} .${c.clip} 仍是裁切层（左滑不会漏出卡片）`);
    else bad(`${c.name} .${c.clip} 不再是 overflow:hidden —— 左滑会漏出整块卡片`);
let cardR = (/border-radius\s*:\s*([^;]+)/.exec(card) || [])[1];
    let src = `.${c.card}`;
if (!cardR && c.cardGlobal) { const g = tagWith(c.wxml, c.card).some((t) => new RegExp('class="[^"]*\\b' + c.cardGlobal.cls + '\\b').test(t)); if (!g) {
        bad(`${c.name} .${c.card} 没写圆角，也没挂全局 .${c.cardGlobal.cls} —— 取不到有效圆角`);
continue; }
cardR = (/border-radius\s*:\s*([^;]+)/.exec(blockOf(c.cardGlobal.css, c.cardGlobal.cls)) || [])[1];
      src = `全局 .${c.cardGlobal.cls}（${c.card} 元素实际挂的类）`;
}
const clipR = (/border-radius\s*:\s*([^;]+)/.exec(clip) || [])[1]; if (clipR && cardR && clipR.trim() === cardR.trim()) {
      ok(`${c.name} .${c.clip} 圆角（${clipR.trim()}）= 卡片有效圆角（${cardR.trim()}，来源 ${src}）→ 四角缺口消失`);
} else {
      bad(`${c.name} .${c.clip} 圆角（${clipR || '无'}）≠ 卡片有效圆角（${cardR || '无'}，来源 ${src}）→ 四角会留灰肩`);
}
    if (clip.includes(c.shadow)) ok(`${c.name} .${c.clip} 自己承担外投影（${c.shadow}）`);
    else bad(`${c.name} .${c.clip} 没有外投影 —— 卡片会失去层次`);
    if (!card.includes(c.shadow)) ok(`${c.name} .${c.card} 不再重复画外投影（避免双倍阴影 / 被裁掉后残留）`);
    else bad(`${c.name} .${c.card} 仍画着外投影 ${c.shadow}（会被裁切层切掉并残留在四角）`);
}
}
console.log(''); console.log('--- C2 半透明卡片后方的删除区：静止态必须透明 ---'); { const cases = [ { name: '通知页', wxml: PAGE.noticeWxml, css: PAGE.noticeWxss, cls: 'nt-del-zone', key: 'offset' },
{ name: '班级页', wxml: PAGE.classesWxml, css: PAGE.classesWxss, cls: 'cl-del', key: 'offset' }, ]; for (const c of cases) { const tags = tagWith(c.wxml, c.cls);
    if (!tags.length) { bad(`${c.name} 找不到 .${c.cls} 开标签`); continue; }
const driven = tags.some((t) => new RegExp('\\{\\{\\s*item\\.' + c.key + '\\s*\\?[^}]*\\}\\}').test(t));
    if (driven) ok(`${c.name} .${c.cls} 的显隐由 item.${c.key} 驱动（静止态不参与渲染）`);
    else bad(`${c.name} .${c.cls} 没有按 item.${c.key} 驱动显隐 —— 半透明卡片会泛出粉底`);
const base = blockOf(c.css, c.cls);
    if (/opacity\s*:\s*0\s*(;|$)/.test(base)) ok(`${c.name} .${c.cls} 静止态 opacity:0`);
    else bad(`${c.name} .${c.cls} 静止态不透明 —— 粉底会隔着卡片透上来`);
const on = blockOf(c.css, c.cls + '.on');
    if (/opacity\s*:\s*1/.test(on)) ok(`${c.name} .${c.cls}.on 左滑后恢复不透明`);
    else bad(`${c.name} 缺少 .${c.cls}.on { opacity:1 }（左滑后删除区不显形）`);
}
}
console.log(''); console.log('--- C3 回收站空态图标居中（app-icon 是 block 的 image） ---'); { const b = blockOf(PAGE.noticeWxss, 'rc-empty'); if (/display\s*:\s*flex/.test(b) && /align-items\s*:\s*center/.test(b)) {
ok('.rc-empty 用 flex + align-items:center 承担居中（text-align 管不了块级 <image>）'); } else { bad('.rc-empty 只靠 text-align:center —— block 的 <image> 图标会贴在左侧'); }
if (/flex-direction\s*:\s*column/.test(b)) ok('.rc-empty 纵向排列（图标 → 标题 → 副标题）'); else bad('.rc-empty 未声明 flex-direction:column'); const iconCss = stripCss(readMini('components/app-icon/index.wxss'));
if (/display\s*:\s*block/.test(blockOf(iconCss, 'app-icon'))) { ok('前提复核：.app-icon 是 display:block（所以 text-align:center 对它无效）'); } else { bad('前提变了：.app-icon 不再 display:block，C3 的判据需要重新推导'); }
}
console.log(''); console.log('--- 自证（变异样本必须翻红） ---'); { const oldClip = '.nt-item { position: relative; overflow: hidden; margin: 16rpx 32rpx 0; }';
const clipR = (/border-radius\s*:\s*([^;]+)/.exec(blockOf(oldClip, 'nt-item')) || [])[1]; if (!clipR) ok('自证①：旧 .nt-item（无 border-radius）能被判为「圆角不一致」'); else bad('自证①失败：旧样本被误判为有圆角');
const oldCardShadow = '.nt-card { padding: 20rpx; box-shadow: var(--glass-shadow), var(--glass-highlight); }'; if (blockOf(oldCardShadow, 'nt-card').includes('--glass-shadow')) { ok('自证②：卡片自带外投影的旧写法能被判为「重复画投影」');
} else bad('自证②失败：卡片自带投影的样本没被识别'); const oldTag = '<view class="nt-del-zone" data-id="{{item.id}}" bindtap="onDelete">';
const driven = tagWith(oldTag, 'nt-del-zone').some((t) => /\{\{\s*item\.offset\s*\?[^}]*\}\}/.test(t)); if (!driven) ok('自证③：不带 item.offset 绑定的旧删除区能被判为「静止态会泛粉」'); else bad('自证③失败：旧删除区样本没被识别');
const oldEmpty = '.rc-empty { padding: 80rpx 32rpx; text-align: center; }'; const b2 = blockOf(oldEmpty, 'rc-empty'); if (!/display\s*:\s*flex/.test(b2)) ok('自证④：旧 .rc-empty（无 flex）能被判为「图标不居中」');
else bad('自证④失败：旧空态样本被误判为已居中'); const withComment = '/* .nt-item { border-radius: var(--r-md) } .rc-empty { display:flex } */\n.nt-item { overflow: hidden; }'; const cleaned = stripCss(withComment);
if (!/border-radius/.test(cleaned) && !/display\s*:\s*flex/.test(cleaned)) { ok('自证⑤：剥注释后，注释里写着的圆角/flex 不会被当成真代码'); } else bad('自证⑤失败：判据命中了注释内容'); }
console.log(''); if (failed) { console.log('❌ ' + failed + ' 项不通过'); process.exit(1); }
console.log('✅ 圆角裁切容器一致性检查全部通过');
  }],
  ["check-count-align", async (fs, path, ROOT, console, process, E) => {
const R = path.join(ROOT, 'miniprogram'); const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const readM = (p) => fs.readFileSync(path.join(R, p), 'utf8'); let failed = 0;
function ok(msg) { console.log('PASS  ' + msg); }
function bad(msg) { failed += 1; console.log('FAIL  ' + msg); }
function note(msg) { console.log('  ·   ' + msg); }
function eq(actual, expect, msg) { if (actual === expect) ok(msg + '   → ' + JSON.stringify(actual)); else bad(msg + '   → 实际 ' + JSON.stringify(actual) + '，期望 ' + JSON.stringify(expect)); }
function assertTrue(cond, msg, detail) { if (cond) ok(msg); else bad(msg + (detail ? '   → ' + detail : '')); }
const VOID = new Set(['image', 'input', 'icon', 'import', 'include', 'open-data', 'web-view']); const isSelfClose = (raw, tag) => /\/>$/.test(raw) || VOID.has(tag); const attrsOf = (s) => s || '';
const classesOf = (attrs) => { const m = /(?:^|\s)class="([^"]*)"/.exec(attrs); return m ? m[1].split(/\s+/).filter(Boolean) : []; };
function collectScrollViews() { const out = []; ['pages', 'components', 'custom-tab-bar', 'pkg-manage', 'pkg-affairs', 'pkg-tools'].forEach((base) => { const b = path.join(R, base); if (!fs.existsSync(b)) return; fs.readdirSync(b).forEach((n) => {
const dir = path.join(b, n); if (!fs.statSync(dir).isDirectory()) return; const file = path.join(dir, 'index.wxml'); if (!fs.existsSync(file)) return; const rel = path.relative(R, file).replace(/\\/g, '/');
const src = fs.readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, ''); const re = /<\/?([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g; const stack = []; let m; while ((m = re.exec(src))) { const raw = m[0];
const tag = m[1]; const attrs = attrsOf(m[2]); if (raw.startsWith('</')) { if (stack.length && stack[stack.length - 1].tag === tag) stack.pop(); continue; }
if (tag === 'scroll-view') { out.push({ file: rel, attrs, ancestors: stack.map(s => s.attrs) }); }
if (isSelfClose(raw, tag)) continue; stack.push({ tag, attrs }); }
}); }); return out; }
const stripCss = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '');
function heightClasses(cssRaw) { const out = new Set(); const css = stripCss(cssRaw); const re = /([^{}]+)\{([^{}]*)\}/g; let m; while ((m = re.exec(css))) { if (/(?:^|[;\s])height\s*:/.test(m[2])) {
(m[1].match(/\.[A-Za-z0-9_-]+/g) || []).forEach(c => out.add(c.slice(1))); }
}
return out; }
function explicitHeight(wxssRel, sel) { const body = new RegExp('\\' + sel + '\\s*\\{([^}]*)\\}').exec(stripCss(readM(wxssRel))); if (!body) return ''; const m = /(?:^|[;\s])height\s*:\s*([^;\n]+)/.exec(body[1]);
return m ? m[1].trim() : ''; }
const wxmlCache = {};
function wxssOf(rel) { return readM(rel.replace(/index\.wxml$/, 'index.wxss')); }
const scrolls = collectScrollViews(); console.log('── ①-a 弹层内 scroll-view 的滑动不被 catchtouchmove 吞掉'); const scrollProblems = []; scrolls.forEach((s) => { s.ancestors.forEach((a) => {
if (!/catchtouchmove|catch:touchmove/.test(a)) return; const cls = classesOf(a); scrollProblems.push(s.file + '：<scroll-view> 的祖先'
+ (cls.length ? ' .' + cls[0] : '') + ' 上挂着 catchtouchmove → 该列表会滑不动'); }); }); eq(scrollProblems.length, 0, '没有任何 scroll-view 的祖先挂着 catchtouchmove'); scrollProblems.forEach(bad);
const dsWxml = readM('components/duty-sheet/index.wxml'); assertTrue(/<bottom-sheet\b/.test(dsWxml) && /show="\{\{show\}\}"/.test(dsWxml), 'duty-sheet 已并入 <bottom-sheet>（show 透传，外壳不再自建）');
assertTrue(!/class="ds-mask|class="ds-panel|class="ds-root/.test(dsWxml), 'duty-sheet 不再自带遮罩/面板外壳（否则会出现两层遮罩）'); console.log('\n── ①-c 弹层打开时锁页面滚动（防滚动链传导）'); const dutyWxml = readM('pages/duty/index.wxml');
assertTrue(/<page-meta[^>]*page-style="\{\{[^}]*sheetShow[^}]*aiShow[^}]*groupShow[^}]*addShow[^}]*overflow\s*:\s*hidden/.test(dutyWxml), 'pages/duty 用 page-meta 在弹层打开时给 page 加 overflow:hidden');
assertTrue(/<\/page-meta>/.test(dutyWxml) && dutyWxml.indexOf('<page-meta') < dutyWxml.indexOf('class="page dt'), 'page-meta 是页面第一个节点（否则不生效）');
assertTrue(/class="page dt/.test(dutyWxml) && /\.dt\s*\{[^}]*height\s*:\s*100vh[^}]*overflow\s*:\s*hidden/.test(stripCss(readM('pages/duty/index.wxss'))),
'值日页是固定视口（.dt height:100vh + overflow:hidden），滚动收在 spring-scroll 内 —— 弹层锁仍靠 page-meta'); console.log('\n── ①-b 纵向 scroll-view 的高度是「显式」的（否则滚不动、手势穿透）'); const vertical = scrolls.filter(s => /scroll-y/.test(s.attrs));
assertTrue(vertical.length >= 2, '扫到 ' + vertical.length + ' 个 scroll-y 的 scroll-view（原第 3 个为已删孤儿页 timetable-apply）', String(vertical.length)); const noHeight = []; vertical.forEach((s) => { const css = wxssOf(s.file); const own = classesOf(s.attrs);
const anc = s.ancestors.reduce((a, x) => a.concat(classesOf(x)), []); const inline = [s.attrs].concat(s.ancestors).some(a => /style="[^"]*height\s*:/.test(a)); const set = heightClasses(css + '\n' + readM('app.wxss'));
const okCss = own.concat(anc).some(c => set.has(c)); if (!inline && !okCss) { noHeight.push(s.file + '：<scroll-view class="' + (own[0] || '?') + '"> 自身与祖先都没有显式 height'); }
}); eq(noHeight.length, 0, '所有纵向 scroll-view 都有显式高度来源'); noHeight.forEach(bad); const HEIGHT_SITES = [ ['pages/bind/index.wxss', '.roster-scroll', '绑定页名单：自身 height:calc(100vh - 320rpx)']
]; HEIGHT_SITES.forEach(([wxss, sel, tip]) => { const h = explicitHeight(wxss, sel); assertTrue(!!h, tip + '（' + sel + ' 有显式 height）', '实际 height: ' + (h || '无')); });
const bsWxml = readM('components/bottom-sheet/index.wxml'); assertTrue(/class="sheet-panel[^"]*"[\s\S]*?style="[^"]*\{\{height \? 'height:' \+ height \+ 'rpx' : ''\}\}/.test(bsWxml),
'通用弹层：宿主传入的 height 会以内联 height 落到 .sheet-panel（有它，.sheet-body 才滚得动）'); assertTrue(/height="\{\{sheetH\}\}"/.test(dsWxml), '值日详情：把高度传给 <bottom-sheet>（.sheet-panel 拿到显式 height，body 才滚得动）');
assertTrue(/wh\s*\*\s*0\.78/.test(readM('components/duty-sheet/index.js')), '值日详情：sheetH 仍按 78vh 口径换算（与并入前同高）'); assertTrue(!/\.ds-body\s*\{/.test(stripCss(readM('components/duty-sheet/index.wxss'))),
'值日详情：不再自带滚动容器样式（滚动交给 bottom-sheet 的 .sheet-body）'); note('bottom-sheet 只在传 height 的弹层里有确定高度：未传 height 的（我的申请 / 关于）内容超长时同样滚不动，暂未暴露'); console.log('\n── ② 「值日 N 次」= 值日 + 定宽数字 + 次'); const COUNT_SITES = [
['pages/duty/index.wxml', 0, 0, 'pages/duty/index.wxss'], ['pkg-manage/roster/index.wxml', 2, 0, 'pkg-manage/roster/index.wxss'], ['components/duty-sheet/index.wxml', 1, 0, 'components/duty-sheet/index.wxss']
]; COUNT_SITES.forEach(([wxml, nDuty, nWeek, wxss]) => { const t = readM(wxml); const parts = (t.match(/class="cnt-num"/g) || []).length; eq(parts, nDuty + nWeek, wxml + ' 的定宽数字槽数量');
const dutyHits = (t.match(/值日<\/text><text class="cnt-num">\{\{[^}]+\}\}<\/text><text>次<\/text>/g) || []).length;
const weekHits = (t.match(/本周<\/text><text class="cnt-num">\{\{[^}]+\}\}<\/text><text>次<\/text>/g) || []).length; eq(dutyHits, nDuty, wxml + ' 的「值日 + 数字 + 次」三段结构'); eq(weekHits, nWeek, wxml + ' 的「本周 + 数字 + 次」三段结构');
const bare = t.match(/(?:值日|本周)\s*\{\{/g); eq(bare ? bare.length : 0, 0, wxml + ' 没有「值日/本周 {{n}} 次」的旧写法'); const onText = (t.match(/<text class="cnt-num">/g) || []).length;
eq(onText, nDuty + nWeek, wxml + ' 定宽数字槽都写在 <text> 上'); const css = readM(wxss); if (nDuty + nWeek > 0) { const rule = /\.cnt-num\s*\{([^}]*)\}/.exec(css); assertTrue(!!rule, wxss + ' 定义了 .cnt-num'); if (rule) {
const b = rule[1]; assertTrue(/display\s*:\s*inline-block/.test(b), wxss + ' .cnt-num 是 inline-block'); assertTrue(/text-align\s*:\s*center/.test(b), wxss + ' .cnt-num 数字居中');
const w = /min-width\s*:\s*(\d+)rpx/.exec(b); assertTrue(!!w && Number(w[1]) >= 40, wxss + ' .cnt-num 定宽 ≥40rpx（够放两位数字）', w ? w[1] + 'rpx' : '没有 min-width'); }
}
}); console.log('\n── ③ 成员绑定状态与成员详情权限'); const rosWxml = readM('pkg-manage/roster/index.wxml'); const rosJs = readM('pkg-manage/roster/index.js'); const rosWxss = readM('pkg-manage/roster/index.wxss');
assertTrue(/class="mb-nameline"/.test(rosWxml), '成员行有 mb-nameline（姓名 + 绑定状态同一行）'); assertTrue(/class="mb-bind \{\{item\.bound \? 'on' : ''\}\}"/.test(rosWxml), '绑定状态用 mb-bind 渲染');
assertTrue(/已绑定/.test(rosWxml) && /未绑定/.test(rosWxml), '已绑定 / 未绑定两种状态都在模板里'); assertTrue(!/mb-tag[^>]*\{\{item\.bound/.test(rosWxml), '绑定状态没有塞进右侧 mb-tag 标签区（避免挤窄「学号 · 值日 N 次」）');
assertTrue(/\.mb-bind\s*\{/.test(rosWxss), '.mb-bind 样式已定义'); assertTrue(/boundCount/.test(rosJs), 'roster/index.js 统计了已绑定人数'); assertTrue(/if \(!kw\)\s*\{?\s*patch\.boundCount/.test(rosJs), '只在未搜索时统计已绑定人数（搜索结果不能当全班）');
assertTrue(/boundCount/.test(rosWxml) && /memberStats\.total/.test(rosWxml), '弹层里显示了已绑定 / 总人数'); assertTrue(/role: r\.role, status: r\.status, bound: !!r\.openid/.test(read('cloudfunctions/member/index.js')),
'member.list(public=manage) 仍回传 bound 字段'); assertTrue(/wx:if="\{\{!mDetailIsSelf && \(isSuper \|\| isCounselor\)\}\}"/.test(rosWxml), '停用/恢复按钮按「非自己且超管或辅导员」显示（自保 + 权限双闸）');
assertTrue(/mDetailIsSelf/.test(rosJs), 'roster/index.js 计算了 mDetailIsSelf'); assertTrue(/globalData && app\.globalData\.profile/.test(rosJs) || /globalData\.profile/.test(rosJs), 'mDetailIsSelf 与登录身份（profile.id）比对');
assertTrue(/调至 \{\{mDetail\.groupTag === 'A' \? 'B' : 'A'\}\} 组/.test(rosWxml), '按钮文案为「调至 X 组」'); assertTrue(!/调到 \{\{mDetail\.groupTag/.test(rosWxml), '已无「调到 X 组」旧文案');
assertTrue(/这是你自己的账号/.test(rosWxml), '选中自己时有提示文案说明为何少了几个操作'); const unbind = /onUnbindMember\(\)\s*\{([\s\S]*?)\n  \}/.exec(rosJs); assertTrue(!!unbind, '找得到 onUnbindMember'); if (unbind) { const body = unbind[1];
eq((body.match(/util\.confirm\(/g) || []).length, 1, 'onUnbindMember 有一次 util.confirm'); assertTrue(/mDetailIsSelf[\s\S]{0,60}?return/.test(body), 'onUnbindMember 自身也挡住「解绑自己」');
assertTrue(/api\.unbindMember\(/.test(body), 'onUnbindMember 调 member.unbind'); }
assertTrue(/wx:if="\{\{isSuper && !mDetailIsSelf\}\}"[^>]*bindtap="onUnbindMember"/.test(rosWxml), '「解除微信绑定」按钮只对他人显示（不给自己，避免把自己锁在外面）'); assertTrue(/canManage && !mDetailIsSelf[\s\S]{0,80}onRemoveMember/.test(rosWxml),
'「移出班级」按钮同样排除自己'); console.log('\n' + (failed ? '❌ 失败 ' + failed + ' 项' : '全部通过 ✅')); process.exit(failed ? 1 : 0);
  }],
  ["check-dark-first-frame", async (fs, path, ROOT, console, process, E) => {
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8'); let failed = 0;
function check(ok, name) { console.log('  ' + (ok ? 'PASS' : 'FAIL') + '  ' + name); if (!ok) failed++; }
function strip(s) { return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''); }
const F = { themeJs: 'miniprogram/utils/theme.js', appWxss: 'miniprogram/app.wxss', navWxss: 'miniprogram/components/nav-bar/index.wxss', bsJs: 'miniprogram/components/bottom-sheet/index.js'
}; const SRC = {}; Object.keys(F).forEach(k => { SRC[k] = read(F[k]); });
function mountedPages() { const out = [];
function walk(dir) { fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).forEach(e => { const rel = dir + '/' + e.name; if (e.isDirectory()) walk(rel);
else if (e.name.endsWith('.js') && /theme\.mount\(this\)/.test(read(rel))) out.push(rel); }); }
['miniprogram/pages', 'miniprogram/pkg-manage', 'miniprogram/pkg-affairs', 'miniprogram/pkg-tools'].forEach((d) => { if (fs.existsSync(path.join(ROOT, d))) walk(d); }); const tab = 'miniprogram/custom-tab-bar/index.js'; if (/theme\.mount\(this\)/.test(read(tab))) out.push(tab); return out; }
const PAGES = mountedPages(); const PAGE_SRC = {}; PAGES.forEach(p => { PAGE_SRC[p] = read(p); });
function statics(s, pages) { const tj = strip(s.themeJs), aw = strip(s.appWxss); const nw = strip(s.navWxss), bj = strip(s.bsJs);
const missing = Object.keys(pages).filter(p => !/tClass:\s*theme\.rootClass\(\)/.test(pages[p])); return { allPagesSynced: Object.keys(pages).length >= 15 && missing.length === 0, missing,
rootClassInit: /function rootClass\(\)\s*\{[\s\S]{0,400}?if \(!inited\)/.test(tj), rootClassExport: /module\.exports[\s\S]*rootClass/.test(tj), noMediaTheme: !/@media \(prefers-color-scheme/.test(aw),
lightFallbackKept: /background-color:\s*#F1F4F9;/.test(aw), darkEdgeNoGradient: /--nav-edge-fill:\s*none;/.test(aw)
&& /background:\s*var\(--nav-edge-fill/.test(nw)
&& !/\.t-dark \.nav-edge/.test(nw), edgeAnchorKept: /104rpx\)/.test(nw) && /linear-gradient\(180deg/.test(nw), detentsLiteral: /detents:\s*\{\s*type:\s*Array,\s*value:\s*\[\s*\]\s*\}/.test(bj),
detentsNoFactory: !/detents:\s*\{\s*type:\s*Array,\s*value:\s*\(\)\s*=>/.test(bj), guardCount: (bj.match(/Array\.isArray\(this\.properties\.detents\)/g) || []).length >= 4
}; }
const S = statics(SRC, PAGE_SRC); console.log('=== 1.0.8.32 深色首帧 / 状态栏白块 / detents 门禁 ==='); console.log('\n── ① 首帧主题（' + Object.keys(PAGE_SRC).length + ' 个页面）');
check(S.allPagesSynced, '所有挂 theme.mount 的页面 data 初始值都同步注入 tClass'
+ (S.missing.length ? '（漏：' + S.missing.join(', ') + '）' : '')); check(S.rootClassInit && S.rootClassExport, 'rootClass 自己兜底 init()，早于 app.onLaunch 也不会算错');
check(S.noMediaTheme && S.lightFallbackKept, '主题只由 JS class 决定（不用 prefers-color-scheme 主方案），浅色 page{} 兜底仍在'); console.log('\n── ② 状态栏白块');
check(S.darkEdgeNoGradient, '深色靠令牌关掉 .nav-edge 白色渐变（不许再写 .t-dark .nav-edge 那种跨组件不命中的选择器）'); check(S.edgeAnchorKept, '浅色 .nav-edge 的 104rpx 渐变锚点仍在（check-nav-glass 变异自证依赖）'); console.log('\n── ③ detents 崩溃');
check(S.detentsLiteral && S.detentsNoFactory, 'detents 默认值是字面空数组，不是工厂函数'); check(S.guardCount, '四处读取都有 Array.isArray 守卫（_restYs / _autoDetent / onHeadEnd / 初始档）'); const MUT = [
{ name: '某个页面漏掉同步 tClass', file: 'homePage', probe: 'allPagesSynced', from: '    tClass: theme.rootClass(),\n', to: '' }, { name: 'rootClass 不兜底 init（模块早加载会算成浅色）', file: 'themeJs', probe: 'rootClassInit',
from: "  if (!inited) { try { init(); } catch (e) { /* ignore */ } }\n", to: '' }, { name: '又把 prefers-color-scheme 媒体查询放回来（主题双真源）', file: 'appWxss', probe: 'noMediaTheme',
from: '  -webkit-font-smoothing: antialiased;\n}', to: '  -webkit-font-smoothing: antialiased;\n}\n@media (prefers-color-scheme: dark) { page { background: #0B0E13; } }' },
{ name: '深色 --nav-edge-fill 令牌又把白渐变放回来', file: 'appWxss', probe: 'darkEdgeNoGradient', from: '  --nav-edge-fill: none;',
to: '  --nav-edge-fill: linear-gradient(180deg, rgba(255, 255, 255, 0.9) 0rpx, rgba(255, 255, 255, 0) 104rpx);' }, { name: 'nav-edge 不走令牌、写死浅色渐变（深色又露白条）', file: 'navWxss', probe: 'darkEdgeNoGradient',
from: 'background: var(--nav-edge-fill, linear-gradient(180deg,', to: 'background: linear-gradient(180deg,' }, { name: 'detents 改回工厂函数（真机 ds.forEach 崩溃）', file: 'bsJs', probe: 'detentsLiteral',
from: 'detents: { type: Array, value: [] },', to: 'detents: { type: Array, value: () => [] },' }, { name: '删掉全部 Array.isArray 守卫', file: 'bsJs', probe: 'guardCount',
from: 'Array.isArray(this.properties.detents)', to: 'this.properties.detents' }
]; console.log('\n── ④ 变异自证（改坏 → 探针必须翻红）'); const HOME = 'miniprogram/pages/home/index.js'; MUT.forEach(mu => { let next; if (mu.file === 'homePage') { const before = PAGE_SRC[HOME];
if (!before.includes(mu.from)) { console.log('  FAIL  变异「' + mu.name + '」锚点没命中'); failed++; return; }
next = { s: Object.assign({}, SRC), p: Object.assign({}, PAGE_SRC, { [HOME]: before.replace(mu.from, mu.to) }) }; } else { const before = SRC[mu.file];
if (!before.includes(mu.from)) { console.log('  FAIL  变异「' + mu.name + '」锚点没命中'); failed++; return; }
next = { s: Object.assign({}, SRC, { [mu.file]: before.replace(mu.from, mu.to) }), p: PAGE_SRC }; }
check(statics(next.s, next.p)[mu.probe] === false, '变异被抓：' + mu.name); }); console.log('\n' + (failed ? '❌ ' + failed + ' 项不通过' : '✅ 深色首帧 / 状态栏白块 / detents 检查全部通过')); process.exit(failed ? 1 : 0);
  }],
  ["check-dark-ui-fixes", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1'); const stripCss = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const stripXml = (s) => s.replace(/<!--[\s\S]*?-->/g, ''); let failed = 0;
function check(cond, msg) { console.log((cond ? '  ✓ ' : '  ✗ ') + msg); if (!cond) failed += 1; }
const F = { mineJs: 'miniprogram/pages/mine/index.js', mineWxml: 'miniprogram/pages/mine/index.wxml', mineJson: 'miniprogram/pages/mine/index.json', ssWxml: 'miniprogram/components/spring-scroll/index.wxml',
ssWxss: 'miniprogram/components/spring-scroll/index.wxss', tiltWxss: 'miniprogram/components/tilt-card/index.wxss', rmWxss: 'miniprogram/components/radial-menu/index.wxss',
ttWxss: 'miniprogram/pages/timetable/index.wxss', ttWxml: 'miniprogram/pages/timetable/index.wxml'
}; const SRC = {}; Object.keys(F).forEach((k) => { SRC[k] = read(F[k]); });
function rule(css, selector) { const body = stripCss(css); const i = body.indexOf(selector); if (i < 0) return ''; const s = body.indexOf('{', i); if (s < 0) return ''; let d = 0;
for (let k = s; k < body.length; k += 1) { if (body[k] === '{') d += 1; else if (body[k] === '}') { d -= 1; if (!d) return body.slice(s + 1, k); }
}
return ''; }
function evalAll(s) { const mj = stripJs(s.mineJs); const mw = stripXml(s.mineWxml); const pm = (/<page-meta[^>]*page-style="\{\{([^}]*)\}\}"/.exec(mw) || ['', ''])[1]; const ssW = stripXml(s.ssWxml);
const ssC = stripCss(s.ssWxss); const glare = rule(s.tiltWxss, '.tg-glare'); const rmBtn = rule(s.rmWxss, '.rm-btn'); const fab = rule(s.ttWxss, '.fab '); return { noNativeSheet: !/wx\.showActionSheet\s*\(/.test(mj),
noNativeModal: !/wx\.showModal\s*\(/.test(mj), hasDialogTag: (mw.match(/<dialog[\s>]/g) || []).length >= 2, hasAccSheet: /<bottom-sheet[^>]*show="\{\{accSheetShow\}\}"/.test(mw),
dialogRegistered: /"dialog"\s*:\s*"[^"]*components\/dialog\/index"/.test(s.mineJson), lockAll: ['accSheetShow', 'demoConfirmShow', 'bindConfirmShow'].every((x) => pm.indexOf(x) >= 0),
noRingNode: !/ss-indicator/.test(ssW) && !/ss-ring/.test(ssW), noRingCss: !/\.ss-ring/.test(ssC) && !/ss-spin/.test(ssC) && !/\.ss-indicator/.test(ssC),
noGlareRule: glare.length === 0 && !/\.tg-glare/.test(stripCss(s.tiltWxss)), noRadialGlow: !/radial-gradient/.test(stripCss(s.tiltWxss)) && !/outline\s*:/.test(stripCss(s.tiltWxss)),
noGlareKeyframes: !/tgGlareBreath/.test(stripCss(s.tiltWxss)), rmGlass: /background:\s*var\(--tabbar-bg\b/.test(rmBtn) && !/linear-gradient\(140deg/.test(rmBtn),
rmFallbacks: /@supports not \(\(backdrop-filter/.test(s.rmWxss) && /prefers-reduced-transparency/.test(s.rmWxss), rmBrandText: /color:\s*var\(--brand\b/.test(rmBtn),
fabGlass: /background:\s*var\(--tabbar-bg\b/.test(fab), fabPlusText: /\.fab-plus-h,\s*\.fab-plus-v\s*\{[^}]*background:\s*var\(--brand\b/.test(stripCss(s.ttWxss))
&& /<view class="fab-plus">[\s\S]*?<view class="fab-plus-h"><\/view>[\s\S]*?<view class="fab-plus-v"><\/view>/.test(stripXml(s.ttWxml))
&& !/name="plus"/.test(stripXml(s.ttWxml))
}; }
const S = evalAll(SRC); console.log('── ① 深色原生弹窗 → 站内组件（' + F.mineJs + '）'); check(S.noNativeSheet, '不再调用 wx.showActionSheet（客户端画的，深色必然是白板）'); check(S.noNativeModal, '不再调用 wx.showModal（同因）');
check(S.hasDialogTag, 'wxml 里有 ≥2 个 <dialog>（切换体验版 / 绑定入口）'); check(S.hasAccSheet, '测试账号列表走 bottom-sheet（accSheetShow）'); check(S.dialogRegistered, 'index.json 注册了 dialog 组件');
check(S.lockAll, 'page-meta 的滚动锁把三个新弹层全列进去了（check-scroll-lock 同款要求）'); console.log('\n── ② 下拉刷新的小圆环已整段删除'); check(S.noRingNode, 'spring-scroll wxml 没有 .ss-indicator / .ss-ring 节点');
check(S.noRingCss, 'spring-scroll wxss 没有 .ss-indicator / .ss-ring / ss-spin 关键帧'); console.log('\n── ③ 卡片光源整体移除（真机仍闪 → 用户要求去掉光）'); check(S.noGlareRule, '.tg-glare 规则与节点已删除');
check(S.noRadialGlow, 'radial-gradient 柔光与 outline 描边已删除'); check(S.noGlareKeyframes, 'tgGlareBreath 关键帧不存在'); console.log('\n── ④ 圆形浮层按钮 = 与底栏同一套玻璃'); check(S.rmGlass, '弧形菜单 .rm-btn 用 var(--tabbar-bg)（不再是实心渐变 / 品牌玻璃）');
check(S.rmBrandText, '弧形菜单按钮文字转品牌色（中性玻璃上白字看不见）'); check(S.rmFallbacks, 'radial-menu 补了 @supports not + prefers-reduced-transparency 两条降级'); check(S.fabGlass, '课表 .fab 用 var(--tabbar-bg)（与底栏、弧形菜单同一组令牌）');
check(S.fabPlusText, '课表「＋」是品牌色几何线而不是 plus 图标或全角字形（图标库只有 white 变体）'); console.log('\n── ⑤ 变异自证（改坏 → 对应契约必须翻红）'); const MUT = [ { name: '「我的」页又用 wx.showActionSheet', file: 'mineJs', probe: 'noNativeSheet',
from: '_showSwitchSheet(accounts) {', to: '_showSwitchSheet(accounts) {\n    wx.showActionSheet({ itemList: [] });' }, { name: '「我的」页又用 wx.showModal', file: 'mineJs', probe: 'noNativeModal',
from: 'onSwitchDemo() {', to: 'onSwitchDemo() {\n    wx.showModal({ title: \'x\' });' }, { name: '测试账号列表退回原生（删掉 bottom-sheet 入口）', file: 'mineWxml', probe: 'hasAccSheet',
from: 'show="{{accSheetShow}}"', to: 'show="{{accSheetHidden}}"' }, { name: '新增弹层漏进 page-meta 滚动锁', file: 'mineWxml', probe: 'lockAll', from: ' || accSheetShow || demoConfirmShow || bindConfirmShow', to: '' },
{ name: '把下拉刷新圆环加回来（wxml）', file: 'ssWxml', probe: 'noRingNode', from: 'class="ss-content"', to: 'class="ss-ring"' }, { name: '柔光规则回潮（白光又开始闪）', file: 'tiltWxss', probe: 'noGlareRule',
from: '.tg-surface {\n  position: relative;\n  border-radius: var(--r-md, 24rpx);\n}',
to: '.tg-surface {\n  position: relative;\n  border-radius: var(--r-md, 24rpx);\n}\n.tg-glare { background: radial-gradient(circle, #fff, transparent); }' }, { name: '描边/渐变回潮', file: 'tiltWxss', probe: 'noRadialGlow',
from: '  border-radius: var(--r-md, 24rpx);\n}', to: '  border-radius: var(--r-md, 24rpx);\n  outline: 2rpx solid #fff;\n}' }, { name: '弧形菜单按钮改回实心蓝渐变', file: 'rmWxss', probe: 'rmGlass',
from: '  background: var(--tabbar-bg, rgba(255, 255, 255, 0.35));', to: '  background: linear-gradient(140deg, #5A97FF 0%, #3370FF 100%);' }, { name: '弧形菜单按钮文字又写死白色', file: 'rmWxss', probe: 'rmBrandText',
from: '  color: var(--brand, #3370FF);', to: '  color: #FFFFFF;' }, { name: '课表加号改回实心蓝', file: 'ttWxss', probe: 'fabGlass', from: '  background: var(--tabbar-bg, rgba(255, 255, 255, 0.35));',
to: '  background: rgba(51,112,255,0.84);' }, { name: '课表「＋」改回 white 图标（浅色玻璃上会消失）', file: 'ttWxml', probe: 'fabPlusText', from: '<view class="fab-plus-h"></view>\n      <view class="fab-plus-v"></view>',
to: '<app-icon name="plus" variant="white" size="{{44}}" />' }
]; MUT.forEach((mu) => { const before = SRC[mu.file]; if (before.indexOf(mu.from) < 0) { console.log('  ✗ 变异「' + mu.name + '」锚点没命中（锚点必须唯一且与真实缩进一致）'); failed += 1; return; }
const next = Object.assign({}, SRC, { [mu.file]: before.replace(mu.from, mu.to) }); check(evalAll(next)[mu.probe] === false, '变异被抓：' + mu.name); });
console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 深色 UI 修复检查全部通过')); process.exit(failed ? 1 : 0);
  }],
  ["check-duty-glass-view", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const stripCss = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ''); const stripXml = (s) => s.replace(/<!--[\s\S]*?-->/g, ''); let failed = 0;
const ok = (m) => console.log('  ✓ ' + m); const bad = (m) => { failed += 1; console.log('  ✗ ' + m); }; const chk = (c, m) => (c ? ok(m) : bad(m));
function rule(css, sel) { const re = new RegExp('(?:^|\\})[^{}]*' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^{}]*)\\}', 'g'); const out = []; let m; while ((m = re.exec(css))) out.push(m[1]); return out; }
function stripAtRules(css) { let out = ''; let i = 0; while (i < css.length) { const s = css.indexOf('@', i); if (s < 0) { out += css.slice(i); break; }
out += css.slice(i, s); const ob = css.indexOf('{', s); if (ob < 0) { out += css.slice(s); break; }
let depth = 0; let j = ob; for (; j < css.length; j += 1) { if (css[j] === '{') depth += 1; else if (css[j] === '}') { depth -= 1; if (!depth) { j += 1; break; } }
}
i = j; }
return out; }
function atBlock(css, marker) { const i = css.indexOf(marker); if (i < 0) return null; const s = css.indexOf('{', i); if (s < 0) return null; let depth = 0; for (let j = s; j < css.length; j += 1) {
if (css[j] === '{') depth += 1; else if (css[j] === '}') { depth -= 1; if (!depth) return css.slice(s + 1, j); }
}
return null; }
function audit(wxmlRaw, wxssRaw) { const wxml = stripXml(wxmlRaw); const wxss = stripCss(wxssRaw); const base = stripAtRules(wxss); const out = []; const track = rule(base, '.dt-view-tabs')[0] || '';
if (!/var\(--tabbar-bg/.test(track)) out.push('.dt-view-tabs 底色未走 var(--tabbar-bg)'); if (!/backdrop-filter\s*:/.test(track)) out.push('.dt-view-tabs 缺 backdrop-filter（不是玻璃）');
if (!/var\(--tabbar-edge/.test(track)) out.push('.dt-view-tabs 缺亮边 var(--tabbar-edge)'); const on = rule(base, '.dt-view-tab.on')[0] || ''; if (!/var\(--tab-ind/.test(on)) out.push('选中胶囊未走 var(--tab-ind) 品牌 tint');
if (!/var\(--brand/.test(on)) out.push('选中胶囊文字未走 var(--brand)'); if (/background\s*:\s*var\(--brand\b/.test(on)) out.push('选中胶囊回退成实底蓝 var(--brand)（旧写法）'); const btn = rule(base, '.dt-admin-btn')[0] || '';
if (!/var\(--tabbar-bg/.test(btn)) out.push('.dt-admin-btn 底色未走 var(--tabbar-bg)'); if (!/backdrop-filter\s*:/.test(btn)) out.push('.dt-admin-btn 缺 backdrop-filter');
if (!/var\(--tabbar-edge/.test(btn)) out.push('.dt-admin-btn 缺亮边 var(--tabbar-edge)'); ['ghost', 'danger', 'primary'].forEach((k) => { const b = rule(base, '.dt-admin-btn.' + k)[0] || '';
if (/background\s*:\s*var\(--(?:bg-fill|brand|danger-bg)\b/.test(b)) { out.push('.dt-admin-btn.' + k + ' 仍是旧实底（应只改文字色，底交给玻璃基类）'); }
}); const hist = rule(base, '.dt-hist')[0] || ''; if (/background\s*:\s*var\(--bg-fill\b/.test(hist)) out.push('.dt-hist 仍是旧实底 var(--bg-fill)'); const supports = atBlock(wxss, '@supports not') || '';
const reducedT = atBlock(wxss, 'prefers-reduced-transparency') || ''; ['.dt-view-tabs', '.dt-admin-btn'].forEach((sel) => { if (supports.indexOf(sel) < 0) out.push('@supports not 降级未覆盖 ' + sel);
if (reducedT.indexOf(sel) < 0) out.push('prefers-reduced-transparency 降级未覆盖 ' + sel); }); const kf = atBlock(wxss, '@keyframes dtViewIn') || '';
if (!/opacity\s*:\s*0\b/.test(kf) || !/opacity\s*:\s*1\b/.test(kf)) out.push('dtViewIn 缺 opacity 0→1'); if (!/translateY\(\s*0?\.?\d+rpx\s*\)/.test(kf)) out.push('dtViewIn 缺 translateY 位移（要轻微上浮）');
const vp = rule(base, '.dt-vp.vp-anim')[0] || rule(base, '.dt-vp')[0] || ''; if (!/animation\s*:\s*dtViewIn/.test(vp)) out.push('.dt-vp 未挂 dtViewIn 动画'); const dur = /animation\s*:\s*dtViewIn\s+([\d.]+)s/.exec(vp);
if (!dur || Number(dur[1]) > 0.3) out.push('dtViewIn 时长缺失或 >300ms'); if (!/cubic-bezier/.test(vp)) out.push('dtViewIn 用缓动曲线而非生硬 linear/default'); const reducedM = atBlock(wxss, 'prefers-reduced-motion') || '';
if (!/\.dt-vp[\s\S]{0,120}animation\s*:\s*none/.test(reducedM)) out.push('减弱动效下未关掉 .dt-vp 动画'); const vpNodes = (wxml.match(/class="dt-vp \{\{viewAnim\}\}"/g) || []).length;
if (vpNodes < 2) out.push('两个视图分支未各包一层 .dt-vp（实测 ' + vpNodes + ' 个）'); if (!/wx:if="\{\{viewMode === 'duty'\}\}"/.test(wxml)) out.push('值日分支 wx:if 丢失'); if (!/wx:else>/.test(wxml)) out.push('演讲分支 wx:else 丢失');
const form = rule(base, '.sp-form')[0] || ''; const pad = /padding\s*:\s*([\d.]+)rpx\s+([\d.]+)rpx/.exec(form); if (!pad) out.push('.sp-form 未声明 padding，弹窗内容会贴边');
else if (Number(pad[2]) < 24) out.push('.sp-form 左右留白只有 ' + pad[2] + 'rpx（<24rpx，内容贴边）'); if (wxml.indexOf('class="f-actions sp-ai-actions"') >= 0) { out.push('演讲一键生成弹层仍残留智能排班预览操作条 sp-ai-actions（card#1155 应仅留单主按钮+排班方式）'); }
const aiBtn = rule(base, '.sp-ai-actions .btn')[0] || ''; if (!/var\(--tabbar-bg/.test(aiBtn)) out.push('.sp-ai-actions .btn 底色未走 var(--tabbar-bg)');
if (!/backdrop-filter\s*:/.test(aiBtn)) out.push('.sp-ai-actions .btn 缺 backdrop-filter（不是玻璃）'); if (!/var\(--tabbar-edge/.test(aiBtn)) out.push('.sp-ai-actions .btn 缺亮边 var(--tabbar-edge)');
const aiPrimary = rule(base, '.sp-ai-actions .btn.f-save')[0] || ''; if (!/var\(--brand/.test(aiPrimary)) out.push('确认排班未用 var(--brand) 文字色区分主操作');
const aiScope = (base.match(/\.sp-ai-actions[^{}]*\{[^{}]*\}/g) || []).join(' '); if (/linear-gradient/.test(aiScope)) out.push('智能排班按钮仍叠彩色渐变（应纯玻璃）');
const aiFallback = (atBlock(wxss, '@supports not') || '') + (atBlock(wxss, 'prefers-reduced-transparency') || ''); if (aiFallback.indexOf('.sp-ai-actions') < 0) out.push('弹窗按钮缺两条降级路径（不支持模糊 / 降低透明度）');
const tabLines = wxml.split('\n').filter((l) => /class="dt-view-tab(?: |\{\{)/.test(l)); if (tabLines.length < 2) out.push('分段控件标签不足 2 个'); tabLines.forEach((l) => {
if (l.indexOf('data-pressable') < 0) out.push('分段标签缺 data-pressable：' + l.trim().slice(0, 60)); if (l.indexOf('hover-class="press-dim"') < 0) out.push('分段标签缺 hover-class="press-dim"：' + l.trim().slice(0, 60)); });
return out; }
console.log('── ① 好样本：当前值日页源码'); const WXML = 'miniprogram/pages/duty/index.wxml'; const WXSS = 'miniprogram/pages/duty/index.wxss'; const good = audit(read(WXML), read(WXSS)); good.forEach((p) => bad(p));
if (!good.length) ok('玻璃按钮 + 视图切换动画 + 点击反馈判据全过'); console.log('\n── ② 变异自证：改回旧写法必须被抓'); const wxmlGood = read(WXML); const wxssGood = read(WXSS);
function mutant(name, wxml, wxss, needle) { const changed = wxml !== wxmlGood || wxss !== wxssGood; if (!changed) { bad(name + '：变异没生效（别拿好样本当坏样本）'); return; }
const problems = audit(wxml, wxss); chk(problems.some((p) => p.indexOf(needle) >= 0), name + ' → 被抓住'); }
mutant('变异1：轨道底色换回 --bg-fill', wxmlGood, wxssGood.replace(/(\.dt-view-tabs\s*\{[\s\S]{0,200}?)var\(--tabbar-bg/, '$1var(--bg-fill'), '.dt-view-tabs 底色未走 var(--tabbar-bg)'); mutant('变异2：选中胶囊换回实底蓝', wxmlGood,
wxssGood.replace(/background:\s*var\(--tab-ind,[^;]*;/, 'background: var(--brand);'), '选中胶囊回退成实底蓝'); mutant('变异3：删掉 dtViewIn 动画', wxmlGood, wxssGood.replace(/animation\s*:\s*dtViewIn[^;]*;/, ''),
'.dt-vp 未挂 dtViewIn 动画'); mutant('变异4：删掉分段标签的 hover-class', wxmlGood.replace(/ hover-class="press-dim"/g, ''), wxssGood, '分段标签缺 hover-class'); mutant('变异5：删掉操作按钮的 backdrop-filter', wxmlGood, (() => {
const i = wxssGood.indexOf('/* 玻璃按钮（2026-11-17）'); const s = wxssGood.slice(0, i); const tail = wxssGood.slice(i).replace(/-?webkit-?backdrop-filter\s*:[^;]*;/g, '').replace(/backdrop-filter\s*:[^;]*;/, '');
return s + tail; })(), '.dt-admin-btn 缺 backdrop-filter'); mutant('变异6：@supports 降级漏掉按钮', wxmlGood, wxssGood.replace(/(\.dt-admin-btn\s*\{[^}]*var\(--tabbar-solid[^}]*\})/, ''), '@supports not 降级未覆盖 .dt-admin-btn');
mutant('变异7：弹窗内容留白退回 8rpx', wxmlGood, wxssGood.replace(/\.sp-form\s*\{[^}]*\}/, '.sp-form { padding: 8rpx 8rpx 20rpx; }'), '.sp-form 左右留白只有'); mutant('变异8：删掉弹窗按钮的 backdrop-filter', wxmlGood, (() => {
const i = wxssGood.lastIndexOf('.sp-ai-actions .btn {'); if (i < 0) return wxssGood; const s = wxssGood.slice(0, i);
const tail = wxssGood.slice(i).replace(/-?webkit-?backdrop-filter\s*:[^;]*;\s*/g, '').replace(/backdrop-filter\s*:[^;]*;\s*/, ''); return s + tail; })(), '.sp-ai-actions .btn 缺 backdrop-filter');
mutant('变异9：弹窗按钮叠回彩色渐变', wxmlGood, (() => { const i = wxssGood.lastIndexOf('.sp-ai-actions .btn {'); if (i < 0) return wxssGood; const at = wxssGood.indexOf('{', i) + 1;
return wxssGood.slice(0, at) + '\n  background: linear-gradient(135deg, #7C5CFF 0%, #3370FF 100%);'
+ wxssGood.slice(at); })(), '仍叠彩色渐变'); mutant('变异10：演讲弹层复原智能排班预览操作条', wxmlGood.replace('title="一键生成课前演讲" bind:close="onSpAiClose">', 'title="一键生成课前演讲" bind:close="onSpAiClose">\n    <view class="f-actions sp-ai-actions"></view>'), wxssGood, '仍残留智能排班预览操作条');
console.log('\n' + (failed ? `✗ ${failed} 项未通过` : '✓ 值日页玻璃按钮与视图动画体检全部通过'));
process.exit(failed ? 1 : 0);
  }],
  ["check-fee-view-anim", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1'); let failed = 0;
function check(cond, msg) { console.log((cond ? '  ✓ ' : '  ✗ ') + msg); if (!cond) failed += 1; }
const F = { wxml: 'miniprogram/pkg-affairs/fee/index.wxml', js: 'miniprogram/pkg-affairs/fee/index.js', wxss: 'miniprogram/pkg-affairs/fee/index.wxss'
}; const S = {}; Object.keys(F).forEach((k) => { S[k] = fs.existsSync(path.join(ROOT, F[k])) ? read(F[k]) : ''; });
function methodSrc(js, name) { const i = js.indexOf(name + '('); if (i < 0) return ''; const open = js.indexOf('{', i); if (open < 0) return ''; let d = 0; for (let k = open; k < js.length; k += 1) {
if (js[k] === '{') d += 1; else if (js[k] === '}') { d -= 1; if (!d) return js.slice(i, k + 1); }
}
return ''; }
function evalAll(s) { const wxml = s.wxml; const js = stripJs(s.js); const wxss = s.wxss; const vpWrappers = (wxml.match(/class="fee-vp \{\{feeViewAnim\}\}"/g) || []).length;
const listBlock = (wxml.match(/<block wx:if="\{\{feeView === 'list'\}\}">[\s\S]*?<\/block>/) || [''])[0]; const formBlock = (wxml.match(/<block wx:if="\{\{feeView === 'form'\}\}">[\s\S]*?<\/block>/) || [''])[0];
const firstFrameEmpty = /feeViewAnim:\s*''/.test(js); const open = methodSrc(js, 'onFeeAddOpen'); const back = methodSrc(js, 'onFeeFormBack'); const typeSwitch = methodSrc(js, 'onTypeSwitch');
const submitBlock = js.slice(js.indexOf('已登记消费'), js.indexOf('已登记消费') + 400); const kf = (wxss.match(/@keyframes feeViewIn\s*\{[^}]*\{[^}]*\}[^}]*\}/) || [''])[0];
const animRule = (wxss.match(/\.fee-vp\.vp-anim\s*\{[^}]*\}/) || [''])[0]; const transformOnly = /transform:\s*translateY\(/.test(kf) && /opacity:/.test(kf)
&& !/translateX/.test(kf) && !/\b(width|height|margin|padding|top|left)\s*:/.test(kf); const shift = (kf.match(/translateY\((\d+)rpx\)/) || [])[1]; const shiftOk = shift !== undefined && Number(shift) <= 16;
const motionOff = /@media \(prefers-reduced-motion:\s*reduce\)\s*\{\s*\.fee-vp\.vp-anim\s*\{\s*animation:\s*none/.test(wxss); return { vpWrappers: vpWrappers === 2,
listWrapped: /class="fee-vp \{\{feeViewAnim\}\}"/.test(listBlock), formWrapped: /class="fee-vp \{\{feeViewAnim\}\}"/.test(formBlock), firstFrameEmpty, openAnim: /feeViewAnim:\s*'vp-anim'/.test(open),
backAnim: /feeViewAnim:\s*'vp-anim'/.test(back), typeAnim: /feeViewAnim:\s*'vp-anim'/.test(typeSwitch), submitAnim: /feeViewAnim:\s*'vp-anim'/.test(submitBlock), animRule: /animation:\s*feeViewIn/.test(animRule),
transformOnly, shiftOk, motionOff
}; }
const R = evalAll(S); console.log('── ① 两个视图 wrapper'); check(R.vpWrappers, 'list 与 form 两块各包一层 .fee-vp（共 2 处）'); check(R.listWrapped, '列表视图带 feeViewAnim 动画 class'); check(R.formWrapped, '表单视图带 feeViewAnim 动画 class');
console.log('\n── ② 首屏不播 + 四条切换路径都播'); check(R.firstFrameEmpty, 'feeViewAnim 首屏为空（不与页面入场动画叠加）'); check(R.openAnim, '进表单（onFeeAddOpen）设 vp-anim'); check(R.backAnim, '返回列表（onFeeFormBack）设 vp-anim（用户「切回来也一样」）');
check(R.typeAnim, '切换班费/团费（onTypeSwitch）设 vp-anim'); check(R.submitAnim, '提交成功回列表设 vp-anim'); console.log('\n── ③ 动画性质 + ④ 无障碍'); check(R.animRule, '.fee-vp.vp-anim 挂 feeViewIn 动画');
check(R.transformOnly, '动画只动 transform/opacity（合成层，不碰布局）'); check(R.shiftOk, '上浮位移 ≤16rpx（与全站入场同量级，不夸张）'); check(R.motionOff, 'prefers-reduced-motion 下关闭动画'); console.log('\n── ⑤ 变异自证（改坏 → 判据必须翻红）'); const MUT = [
{ name: '表单视图去掉动画 wrapper', probe: 'formWrapped', file: 'wxml',
apply: (x) => x.replace('<block wx:if="{{feeView === \'form\'}}">\n       <view class="fee-vp {{feeViewAnim}}">', '<block wx:if="{{feeView === \'form\'}}">') }, { name: '返回列表不带动画（切回来又硬切）', probe: 'backAnim', file: 'js',
from: "this.setData({ feeView: 'list', feeViewAnim: 'vp-anim', feeAmount: '', feeNote: '', feeImages: [] });", to: "this.setData({ feeView: 'list', feeAmount: '', feeNote: '', feeImages: [] });" },
{ name: '首屏就播动画（与入场叠加）', probe: 'firstFrameEmpty', file: 'js', from: "feeViewAnim: '',", to: "feeViewAnim: 'vp-anim'," }, { name: '动画改动 margin（触发布局重排）', probe: 'transformOnly', file: 'wxss',
from: 'from { opacity: 0; transform: translateY(16rpx); }', to: 'from { opacity: 0; margin-top: 16rpx; }' }, { name: '去掉 reduced-motion 关闭', probe: 'motionOff', file: 'wxss',
apply: (x) => x.replace(/@media \(prefers-reduced-motion:\s*reduce\)\s*\{\s*\.fee-vp\.vp-anim\s*\{\s*animation:\s*none;\s*\}\s*\}/, '') }
]; MUT.forEach((mu) => { const src = S[mu.file]; const next = mu.apply ? mu.apply(src) : src.replace(mu.from, mu.to); if (next === src) { console.log('  ✗ 变异「' + mu.name + '」锚点失配/未改变源码'); failed += 1; return; }
check(evalAll(Object.assign({}, S, { [mu.file]: next }))[mu.probe] === false, '变异被抓：' + mu.name); }); console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 班费视图切换动画检查全部通过')); process.exit(failed ? 1 : 0);
  }],
  ["check-fixed-in-scroll", async (fs, path, ROOT, console, process, E) => {
const R = path.join(ROOT, 'miniprogram', 'pages'); const problems = []; const BLACKLIST = new Set(['nav-bar', 'bottom-sheet', 'duty-sheet', 'dialog']);
const VOID = new Set(['image', 'input', 'icon', 'open-data', 'web-view', 'canvas']);
function checkPage(wxml) { const t = fs.readFileSync(wxml, 'utf8').replace(/<!--[\s\S]*?-->/g, ''); const reTag = /<\/?([a-zA-Z][\w-]*)([^>]*?)(\/?)>/g; let m; const stack = []; let inSpring = false; let springDepth = 0;
while ((m = reTag.exec(t))) { const raw = m[0]; const tag = m[1]; const closing = raw.startsWith('</'); const selfClose = m[3] === '/' || VOID.has(tag); if (closing) { if (stack.length) stack.pop();
if (tag === 'spring-scroll' && inSpring) { if (--springDepth <= 0) { inSpring = false; springDepth = 0; }
}
continue; }
if (!selfClose) { stack.push(tag); if (tag === 'spring-scroll') { if (!inSpring) inSpring = true; springDepth++; }
if (inSpring && BLACKLIST.has(tag)) {
        problems.push(`${wxml}: <${tag}> 出现在 <spring-scroll> 内部，会被 .ss-content 的 transform 包含块破坏 fixed 定位`);
}
}
}
}
if (fs.existsSync(R)) { fs.readdirSync(R).forEach((n) => { const p = path.join(R, n); if (!fs.statSync(p).isDirectory()) return; const wxml = path.join(p, 'index.wxml'); if (fs.existsSync(wxml)) checkPage(wxml); }); }
{
  const bad = `
<view class="page">
  <spring-scroll>
    <bottom-sheet show="{{true}}"></bottom-sheet>
  </spring-scroll>
</view>`;
  const good = `
<view class="page">
  <spring-scroll></spring-scroll>
  <bottom-sheet show="{{true}}"></bottom-sheet>
</view>`;
const badErrs = []; const save = problems.slice(); problems.length = 0; checkPage.__selfcheck = checkPage;
function runOn(src, sink) { const t = src.replace(/<!--[\s\S]*?-->/g, ''); const reTag = /<\/?([a-zA-Z][\w-]*)([^>]*?)(\/?)>/g; const VOID2 = new Set(['image', 'input', 'icon', 'open-data', 'web-view', 'canvas']); let m;
const stack = []; let inSpring = false; let springDepth = 0; while ((m = reTag.exec(t))) { const raw = m[0]; const tag = m[1]; const closing = raw.startsWith('</'); const selfClose = m[3] === '/' || VOID2.has(tag);
if (closing) { if (stack.length) stack.pop(); if (tag === 'spring-scroll' && inSpring) { if (--springDepth <= 0) { inSpring = false; springDepth = 0; }
}
continue; }
if (!selfClose) { stack.push(tag); if (tag === 'spring-scroll') { if (!inSpring) inSpring = true; springDepth++; }
if (inSpring && BLACKLIST.has(tag)) {
          sink.push(`__selfcheck__: <${tag}> 出现在 <spring-scroll> 内部`);
}
}
}
}
const badOut = []; runOn(bad, badOut); if (!badOut.length) problems.push('check-fixed-in-scroll 自证失败：坏样本 <bottom-sheet> 在 spring-scroll 内未被捕获'); const goodOut = []; runOn(good, goodOut);
if (goodOut.length) problems.push('check-fixed-in-scroll 自证失败：好样本被误报 → ' + goodOut[0]); problems.push(...save); }
if (problems.length) { console.error('FAIL · 固定覆盖层组件位置校验未通过'); problems.forEach((p) => console.error('  - ' + p)); process.exit(1); }
console.log('OK · 所有固定覆盖层组件均位于 <spring-scroll> 之外（含双向自证）');
  }],
  ["check-glass", async (fs, path, ROOT, console, process, E) => {
const MINI = path.join(ROOT, 'miniprogram'); const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); let failed = 0;
function ok(msg) { console.log('PASS  ' + msg); }
function bad(msg) { failed += 1; console.log('FAIL  ' + msg); }
function chk(cond, msg) { if (cond) ok(msg); else bad(msg); }
function braceBlock(src, from) { const s = src.indexOf('{', from); if (s < 0) return null; let depth = 0; for (let i = s; i < src.length; i += 1) { if (src[i] === '{') depth += 1; else if (src[i] === '}') { depth -= 1;
if (!depth) return src.slice(s + 1, i); }
}
return null; }
function auditGlass(src) { const problems = []; if (!/backdrop-filter\s*:/.test(src)) return problems; const iSup = src.search(/@supports\s+not\s*\(\(\s*(-webkit-)?backdrop-filter/); if (iSup < 0) {
    problems.push('用了 backdrop-filter 却没有 `@supports not (backdrop-filter …)` 兜底：不支持模糊的机型上底色仍是半透明，正文会透上来');
} else { const body = braceBlock(src, iSup); if (!body || !/background\s*:/.test(body)) {
      problems.push('`@supports not` 兜底块里没有改 background（空兜底 = 没兜底）');
}
}
if (!/prefers-reduced-transparency/.test(src)) {
    problems.push('用了 backdrop-filter 却没有 `prefers-reduced-transparency` 分支：系统开了「降低透明度」时仍会做模糊');
}
return problems; }
function walkWxss(dir, out) { fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => { const p = path.join(dir, e.name); if (e.isDirectory()) { if (e.name === 'node_modules') return; walkWxss(p, out);
} else if (e.name.endsWith('.wxss')) { out.push(p); }
}); return out; }
console.log('── ① 每条玻璃配方都必须带两条降级路径（不支持模糊 / 系统降低透明度）'); const files = walkWxss(MINI, []); let glassFiles = 0; files.forEach((f) => { const rel = path.relative(ROOT, f).replace(/\\/g, '/');
const src = fs.readFileSync(f, 'utf8'); const problems = auditGlass(src); if (/backdrop-filter\s*:/.test(src)) glassFiles += 1; if (problems.length) { bad(rel); problems.forEach((p) => console.log('        · ' + p)); }
});
if (glassFiles < 4) bad(`只扫到 ${glassFiles} 个玻璃文件（预期 ≥4：卡片/弹层/导航/底栏），检查扫描器`);
else ok(`${glassFiles} 个玻璃文件全部带 `+"`@supports not` 兜底 + `prefers-reduced-transparency`");
console.log('\n── ② 玻璃令牌与环境色晕（app.wxss）'); const appWxss = read('miniprogram/app.wxss'); ['--glass-bg', '--glass-blur', '--glass-edge', '--glass-shadow', '--glass-highlight'].forEach((t) => {
  chk(new RegExp('\\' + t + '\\s*:').test(appWxss), `玻璃令牌已定义 ${t}`);
});
chk(/background-image\s*:/.test(appWxss), '`page` 垫了环境色晕（background-image）—— 没有它，blur 的结果还是纯色，玻璃会和白卡一样');
chk(/\.card\s*\{[\s\S]{0,400}?backdrop-filter/.test(appWxss), '`.card` 已换成玻璃材质（全站卡片的主力表面）');
chk(/\.page\s*\{[\s\S]{0,120}?background:\s*transparent/.test(appWxss), '`.page` 透明，环境色晕才透得上来（否则被整层底色盖住）');
console.log('\n── ③ 底栏「更透明」但不牺牲可读性'); const tabWxss = read('miniprogram/custom-tab-bar/index.wxss'); { const m = /\.tabbar\s*\{([\s\S]*?)\n\}/.exec(tabWxss); const body = m ? m[1] : '';
const alpha = /rgba\(\s*255\s*,\s*255\s*,\s*255\s*,\s*([\d.]+)\s*\)/.exec(body); const a = alpha ? Number(alpha[1]) : null;
  chk(a !== null && a <= 0.4, `底栏底色是真的半透明（实测 alpha=${a}，≤0.4）`);
chk(/backdrop-filter/.test(body), '底栏仍带背景模糊（透明的那一半靠模糊撑住，不是纯降 alpha）'); }
console.log('\n── 自证：降级路径缺失必被抓（变异必抓 + 好样本不误报）'); { const dialog = read('miniprogram/components/dialog/index.wxss'); const good = auditGlass(dialog); chk(good.length === 0, '好样本：dialog 现有写法无任何问题（不误报）');
const noSupports = dialog.replace(/@supports not \(\(backdrop-filter[\s\S]*?\r?\n\}\r?\n/, '');
  chk(noSupports !== dialog && auditGlass(noSupports).length > 0, '变异 1：删掉 `@supports not` 兜底 → 被抓住');
const noTransparency = dialog.replace(/@media \(prefers-reduced-transparency: reduce\)[\s\S]*?\r?\n\}\r?\n/, '');
  chk(noTransparency !== dialog && auditGlass(noTransparency).length > 0, '变异 2：删掉 `prefers-reduced-transparency` 分支 → 被抓住');
const emptySupports = dialog.replace(
/(@supports not \([^\n]*\)\s*\{[\s\S]*?)background\s*:\s*[^;]+;/, '$1'
); chk(emptySupports !== dialog && auditGlass(emptySupports).length > 0, '变异 3：兜底块被掏空（不写 background）→ 被抓住'); }
console.log('\n' + (failed ? `✗ ${failed} 项未通过` : '✓ 液态玻璃材质体检全部通过'));
process.exit(failed ? 1 : 0);
  }],
  ["check-icon-variants", async (fs, path, ROOT, console, process, E) => {
const MINI = path.join(ROOT, 'miniprogram'); const icons = require(path.join(MINI, 'utils', 'icons.js')); const uses = [];
function walk(d) { fs.readdirSync(d).forEach((n) => { const p = path.join(d, n); if (fs.statSync(p).isDirectory()) return walk(p); if (!/\.(wxml|js)$/.test(n)) return; const t = fs.readFileSync(p, 'utf8');
const re = /name="([a-z0-9-]+)"\s+variant="([a-z]+)"/g; let m; while ((m = re.exec(t))) {
uses.push({ name: m[1], variant: m[2], file: path.relative(ROOT, p).replace(/\\/g, '/'), line: t.slice(0, m.index).split('\n').length }); }
}); }
walk(MINI); const bad = []; const seen = new Set(); uses.forEach(u => { const key = u.name + '|' + u.variant; if (seen.has(key)) return; seen.add(key); const item = icons.ICONS[u.name];
if (!item) { bad.push({ ...u, why: '图标名不存在' }); return; }
if (!item[u.variant]) { bad.push({ ...u, why: '变体不存在 ⇒ 回落成 ' + Object.keys(item)[0] }); }
}); console.log('扫描到 ' + uses.length + ' 处 name+variant 用法（去重后 ' + seen.size + ' 组）'); if (!bad.length) console.log('✓ 全部变体都存在'); else { console.log('✗ ' + bad.length + ' 组变体缺失：');
bad.forEach(b => console.log('  ' + b.file + ':' + b.line + '  ' + b.name + '/' + b.variant + '  → ' + b.why)); }
process.exit(bad.length ? 1 : 0);
  }],
  ["check-icons", async (fs, path, ROOT, console, process, E) => {
const R = path.join(ROOT, 'miniprogram'); const icons = require(path.join(R, 'utils/icons.js')); const keys = Object.keys(icons.ICONS || icons); const used = new Set();
function walk(d) { fs.readdirSync(d).forEach((n) => { const p = path.join(d, n); const s = fs.statSync(p); if (s.isDirectory()) return walk(p); if (!/\.(wxml|js)$/.test(n)) return; const t = fs.readFileSync(p, 'utf8');
let m; const re1 = /name="([a-z0-9-]+)"/g; while ((m = re1.exec(t))) used.add(m[1]); const re2 = /icon="([a-z0-9-]+)"/g; while ((m = re2.exec(t))) used.add(m[1]); const re3 = /icon:\s*'([a-z0-9-]+)'/g;
while ((m = re3.exec(t))) used.add(m[1]); const re4 = /get\('([a-z0-9-]+)'/g; while ((m = re4.exec(t))) used.add(m[1]); }); }
walk(R); const miss = [...used].filter((x) => !keys.includes(x)); console.log('icons defined:', keys.length, '| used:', used.size); console.log('undefined icons:', miss.length ? miss : 'none');
console.log('unused icons:', keys.filter((k) => !used.has(k)).join(', ') || 'none');
  }],
  ["check-leave-no-morph", async (fs, path, ROOT, console, process, E) => {
const R = (f) => path.join(ROOT, f); const SRC = { hw: 'miniprogram/pages/home/index.wxml', hj: 'miniprogram/pages/home/index.js', hc: 'miniprogram/pages/home/index.wxss',
bj: 'miniprogram/components/bottom-sheet/index.js', bw: 'miniprogram/components/bottom-sheet/index.wxml', bc: 'miniprogram/components/bottom-sheet/index.wxss', mj: 'miniprogram/pkg-manage/utils/morph.js'
}; const OLD_GATES = [ 'scripts/check-leave-morph.js', 'scripts/check-leave-face.js', 'scripts/check-morph-align.js'
]; let bad = 0; const ok = (m) => console.log('PASS  ' + m); const fail = (m) => { bad++; console.log('FAIL  ' + m); };
function strip(s) { return s
.replace(/<!--[\s\S]*?-->/g, '')
.replace(/\/\*[\s\S]*?\*\//g, '')
.replace(/^\s*\/\/.*$/gm, ''); }
function oldGatesExist() { return OLD_GATES.some((f) => fs.existsSync(R(f))); }
function probes(files, gatesExist) { const hw = strip(files.hw), hj = strip(files.hj), hc = strip(files.hc); const bj = strip(files.bj), bw = strip(files.bw), bc = strip(files.bc), mj = strip(files.mj);
const openBody = (hj.match(/_openLeaveSheet\(patch\)\s*\{[\s\S]*?\n  \}/) || [''])[0]; const closeBody = (hj.match(/onLeaveHomeClose\(\)\s*\{[\s\S]*?\n  \}/) || [''])[0]; return {
noOriginProp: !/origin-rect\s*=/.test(hw) && !/originRect/.test(bj), noFaceSlot: !/slot="face"/.test(hw) && !/class="sheet-face"/.test(bw)
&& !/\.sheet-face\s*\{/.test(bc) && !/lh-face-card/.test(hc), noHiddenSource: !/lh-src-hidden/.test(hw) && !/lh-src-hidden/.test(hc)
&& !/lh-src-box/.test(hw) && !/lh-src-box/.test(hc)
&& !/leaveHomeCardHidden/.test(hj), noTemplate: !/<template name="lhFace">/.test(hw) && !/is="lhFace"/.test(hw), noMorphCss: !/\.sheet-root\.morph/.test(bc) && !/morph-show/.test(bc),
noMorphWxml: !/morphCls/.test(bw) && !/morphStyle/.test(bw) && !/morphFaceStyle/.test(bw), noMorphData: !/morphStyle|morphCls|morphFaceStyle|_morphPrepare|_morphReset|_morphGeo|_morphTo|_morphTimer/.test(bj),
noMorphGeom: !/sheetTargetRect|flipFromTo|morphInline|faceInline|MORPH_MS|MORPH_EASE/.test(mj), dialogKept: /setSource/.test(mj) && /getSource/.test(mj) && /clearSource/.test(mj)
&& /captureFromEvent/.test(mj) && /module\.exports/.test(mj), sheetDrawer: /<bottom-sheet id="leaveHomeSheet" show="\{\{leaveHomeShow\}\}"[^>]*resizeAnim="\{\{true\}\}"[^>]*bind:close="onLeaveHomeClose">/.test(hw)
&& !/variant="float"/.test(hw), simpleOpen: /_openLeaveSheet\(patch\)\s*\{[\s\S]{0,220}?leaveHomeShow:\s*true/.test(hj)
&& !/boundingClientRect/.test(openBody), simpleClose: /onLeaveHomeClose\(\)\s*\{[\s\S]{0,220}?leaveHomeShow:\s*false/.test(hj)
&& !/boundingClientRect/.test(closeBody), pageMetaOk: /page-meta[^>]*leaveHomeShow/.test(hw), tiltCardOk: /<tilt-card wx:if="\{\{showLeaveHome\}\}">/.test(hw),
stItemOk: /id="leave-home-card" class="card mt16 leave-home st-item st-5"/.test(hw), noOldGates: !gatesExist
}; }
const files = {}; Object.keys(SRC).forEach((k) => { files[k] = fs.readFileSync(R(SRC[k]), 'utf8'); }); const P = probes(files, oldGatesExist()); console.log('── ① 静态契约（共享元素转场必须彻底回退）'); const LABEL = {
noOriginProp: '首页不传 origin-rect，组件不声明 originRect', noFaceSlot: '卡面层 .sheet-face / slot=face / lh-face-card 全清', noHiddenSource: '源卡不再隐藏（lh-src-box / leaveHomeCardHidden 全清）', noTemplate: 'lhFace template 已内联回源卡',
noMorphCss: 'WXSS 无 .sheet-root.morph / morph-show 规则', noMorphWxml: 'WXML 无 morphCls / morphStyle / morphFaceStyle 绑定', noMorphData: '组件 JS 无 morph 数据字段与 _morph* 方法', noMorphGeom: 'pkg-manage/utils/morph.js 无容器 FLIP 几何函数',
dialogKept: 'dialog 所需的 setSource/getSource/clearSource/captureFromEvent 仍在', sheetDrawer: '请假弹层是默认贴底抽屉（非 float），绑定未变', simpleOpen: '_openLeaveSheet 一步 setData，不量矩形', simpleClose: 'onLeaveHomeClose 一步 setData，不量矩形',
pageMetaOk: 'page-meta 滚动锁仍含 leaveHomeShow', tiltCardOk: 'tilt-card 的 wx:if 判据未丢', stItemOk: '源卡 st-item st-5 档位未丢', noOldGates: '三个旧转场门禁已删除且未复活'
}; Object.keys(P).forEach((k) => { P[k] ? ok(LABEL[k]) : fail(LABEL[k]); }); console.log('\n── ② 变异自证（内存改坏，不改磁盘）');
const SHEET_LINE = '  <bottom-sheet id="leaveHomeSheet" show="{{leaveHomeShow}}" title="{{leaveHomeViewTitle}}" resizeAnim="{{true}}" resizeHandle="{{true}}" resizeDetents="{{leaveHomeDetents}}" bind:resize="onLeaveHomeResize" bind:close="onLeaveHomeClose">';
const MUTATIONS = [ { name: '把 origin-rect 接回请假弹层', file: 'hw', probe: 'noOriginProp', from: SHEET_LINE, to: SHEET_LINE.replace(' bind:close', ' origin-rect="{{leaveHomeOriginRect}}" bind:close') },
{ name: '把 face slot 卡面层接回来', file: 'hw', probe: 'noFaceSlot', from: SHEET_LINE, to: SHEET_LINE + '\n    <view slot="face" class="card leave-home lh-face-card"></view>' },
{ name: '把源卡隐藏容器接回来', file: 'hw', probe: 'noHiddenSource', from: '      <tilt-card wx:if="{{showLeaveHome}}">',
to: '      <view class="lh-src-box {{leaveHomeCardHidden ? \'lh-src-hidden\' : \'\'}}">\n      <tilt-card wx:if="{{showLeaveHome}}">' }, { name: '把 lhFace template 定义接回来', file: 'hw', probe: 'noTemplate',
from: '\n<view class="page home ', to: '\n<template name="lhFace"></template>\n<view class="page home ' }, { name: '把 morphStyle 数据字段接回组件', file: 'bj', probe: 'noMorphData',
from: "    safeBottom: 0, tabbarPx: 49, capStyle: '', bodyMaxH: '',", to: "    safeBottom: 0, tabbarPx: 49, capStyle: '', bodyMaxH: '',\n    morphStyle: ''," },
{ name: '把 .sheet-root.morph 层级规则接回 WXSS', file: 'bc', probe: 'noMorphCss', from: '.sheet-footer {\n  flex-shrink: 0;', to: '.sheet-root.morph { z-index: 1200; }\n.sheet-footer {\n  flex-shrink: 0;' },
{ name: '把 morphCls 绑定接回 WXML', file: 'bw', probe: 'noMorphWxml', from: 'class="sheet-root {{variant === \'float\' ? \'float\' : \'\'}}">',
to: 'class="sheet-root {{variant === \'float\' ? \'float\' : \'\'}} {{morphCls}}">' }, { name: '把容器几何函数接回 morph.js', file: 'mj', probe: 'noMorphGeom',
from: 'module.exports = {', to: 'function sheetTargetRect() { return null; }\nmodule.exports = {' }, { name: '把请假弹层改成 float 居中卡', file: 'hw', probe: 'sheetDrawer',
from: SHEET_LINE, to: SHEET_LINE.replace(' bind:close', ' variant="float" bind:close') }, { name: '打开时又去量源卡矩形', file: 'hj', probe: 'simpleOpen',
from: '  _openLeaveSheet(patch) {\n    this.setData(Object.assign({ leaveHomeShow: true }, patch));',
to: "  _openLeaveSheet(patch) {\n    wx.createSelectorQuery().select('#leave-home-card').boundingClientRect(function () {});\n    this.setData(Object.assign({ leaveHomeShow: true }, patch));" },
{ name: '关闭时又去量源卡矩形', file: 'hj', probe: 'simpleClose', from: '  onLeaveHomeClose() {\n    this.setData({',
to: "  onLeaveHomeClose() {\n    wx.createSelectorQuery().select('#leave-home-card').boundingClientRect(function () {});\n    this.setData({" }, { name: 'page-meta 漏掉 leaveHomeShow', file: 'hw', probe: 'pageMetaOk',
from: 'leaveHomeShow || courseInfoShow', to: 'courseInfoShow' }, { name: 'tilt-card 的 wx:if 被挪走', file: 'hw', probe: 'tiltCardOk', from: '<tilt-card wx:if="{{showLeaveHome}}">', to: '<tilt-card>' },
{ name: '源卡丢掉 st-item 档位', file: 'hw', probe: 'stItemOk', from: 'class="card mt16 leave-home st-item st-5"', to: 'class="card mt16 leave-home"' }
]; MUTATIONS.forEach((m) => { const original = files[m.file]; const n = original.split(m.from).length - 1; if (n !== 1) { fail('变异锚点失配（命中 ' + n + ' 次）：' + m.name); return; }
if (P[m.probe] !== true) { fail('好样本该项本就未通过，自证无意义：' + m.name); return; }
const next = Object.assign({}, files); next[m.file] = original.replace(m.from, m.to); probes(next, false)[m.probe] === false
? ok(m.name + ' → ' + m.probe + ' 翻红')
: fail(m.name + ' → 判据没抓到（假通过）'); }); if (P.noOldGates === true && probes(files, true).noOldGates === false) { ok('旧门禁文件复活 → noOldGates 翻红'); } else { fail('旧门禁复活的判据没抓到'); }
console.log(''); if (bad) { console.log('[FAIL] ' + bad + ' 项未通过'); process.exit(1); }
console.log('[PASS] 首页本班请假仍是标准贴底抽屉，共享元素转场未回归');
  }],
  ["check-member-timetable", async (fs, path, ROOT, console, process, E) => {
const COURSE = 'cloudfunctions/course/index.js'; const GUARD_SRC = 'cloudfunctions/common/guard.js';
function read(p) { return fs.readFileSync(p, 'utf8'); }
function stripComments(src) { return src
.replace(/\/\*[\s\S]*?\*\//g, ' ')
.replace(/(^|[^:])\/\/[^\n]*/g, '$1 '); }
function actionBody(src, action) { const start = src.indexOf('\n  ' + action + ': {'); if (start < 0) return ''; const rest = src.slice(start + 1); const next = rest.slice(1).search(/\n {2}[a-zA-Z_$][\w$]*: \{/);
return next < 0 ? rest : rest.slice(0, next + 1); }
const problems = [];
function need(cond, msg) { if (!cond) problems.push(msg); }
const rawCourse = read(COURSE); const rawGuard = read(GUARD_SRC); const course = stripComments(rawCourse); const guard = stripComments(rawGuard);
const ACTIONS = ['myList', 'mySave', 'myDelete', 'myImport', 'syncFromClass', 'publishToClass', 'myClear']; ACTIONS.forEach(a => { need(new RegExp('\\n {2}' + a + ': \\{').test(course), 'course：缺少 action ' + a); });
const myList = actionBody(course, 'myList'); const mySave = actionBody(course, 'mySave'); const myDelete = actionBody(course, 'myDelete'); const myImport = actionBody(course, 'myImport');
const sync = actionBody(course, 'syncFromClass'); const publish = actionBody(course, 'publishToClass'); const myClear = actionBody(course, 'myClear');
need(/classIdOf\s*\(\s*ctx\s*\)/.test(myList), 'myList：未用 guard.classIdOf(ctx) 取本班'); need(/member\.id/.test(myList), 'myList：未用 ctx.member.id 限定本人');
need(/member_id\s*=\s*\?/.test(myList) && /class_id\s*=\s*\?/.test(myList), 'myList：WHERE 必须同时按 member_id 与 class_id 过滤（个人课表不得跨班/见他人）'); need(!/payload\.\s*memberId/.test(myList), 'myList：不得采信 payload.memberId');
need(/classIdOf\s*\(\s*ctx\s*\)/.test(mySave), 'mySave：未用 guard.classIdOf(ctx) 取本班'); need(!/payload\.\s*memberId/.test(mySave), 'mySave：不得采信 payload.memberId（否则可写他人课表）');
const upd = /UPDATE\s+member_timetable[\s\S]*?WHERE[\s\S]*?member_id\s*=\s*\?/i.test(mySave); need(upd, 'mySave：UPDATE 必须带 member_id 条件（否则按 id 裸改可篡改他人课表）');
need(/INSERT INTO member_timetable[\s\S]*?member_id/i.test(mySave), 'mySave：新增必须写入 member_id'); need(/affectedRows[\s\S]{0,120}?BizError/.test(mySave), 'mySave：更新命中 0 行时必须抛错（不得静默成功）');
need(!/payload\.\s*memberId/.test(myDelete), 'myDelete：不得采信 payload.memberId'); need(/DELETE FROM member_timetable[\s\S]*?member_id\s*=\s*\?[\s\S]*?class_id\s*=\s*\?/i.test(myDelete),
'myDelete：DELETE 必须同时带 member_id 与 class_id（防删他人课表）'); need(/affectedRows[\s\S]{0,120}?BizError/.test(myDelete), 'myDelete：删除 0 行时必须抛错');
need(/auth:\s*\{\s*needBind:\s*true\s*\}/.test(myImport), 'myImport：auth 必须是 needBind（谁都能导自己的课表）'); need(!/payload\.\s*memberId/.test(myImport), 'myImport：不得采信 payload.memberId');
need(/member_id\s*=\s*\?/.test(myImport) && /class_id\s*=\s*\?/.test(myImport), 'myImport：DELETE 必须带 member_id + class_id（覆盖只能清自己的）');
need(/DELETE\s+FROM\s+member_timetable\s+WHERE\s+class_id\s*=\s*\?\s+AND\s+member_id\s*=\s*\?/i.test(myImport), 'myImport：必须先清空本人旧课表再导入（覆盖式），且条件锁定本人');
need(/INSERT\s+INTO\s+member_timetable/i.test(myImport), 'myImport：必须写 member_timetable（不是全班 session）');
need(/member\.id/.test(myImport) && /classIdOf\s*\(\s*ctx\s*\)/.test(myImport), 'myImport：写入须用 ctx.member.id + 本班 classId');
need(/kind\s*===\s*'COURSE'/.test(myImport) || /'COURSE'\s*\)/.test(myImport), 'myImport：只应导入 COURSE（个人课表不承载保洁值日）'); need(/parseTimetableXlsx/.test(myImport), 'myImport：必须复用 import-parse 的解析器（不得重复实现）');
need(/base64/.test(myImport), 'myImport：必须收 base64（云函数在 VPC 内回下载云存储极慢会 20s 超时）'); need(/if\s*\(\s*!payload\.commit\s*\)/.test(myImport), 'myImport：必须有 commit 开关（默认预览、确认后才落库）');
need(/auth:\s*\{\s*needBind:\s*true\s*\}/.test(sync), 'syncFromClass：auth 必须是 needBind（人人可用自己的课表）'); need(!/payload\.\s*memberId/.test(sync), 'syncFromClass：不得采信 payload.memberId');
need(/classIdOf\s*\(\s*ctx\s*\)/.test(sync), 'syncFromClass：未用 classIdOf（必须锁本班）'); need(/DELETE\s+FROM\s+member_timetable\s+WHERE\s+class_id\s*=\s*\?\s+AND\s+member_id\s*=\s*\?/i.test(sync),
'syncFromClass：必须先清空本人旧课表（覆盖式）且条件锁定本人'); need(/FROM\s+session\s+s\s+JOIN\s+course\s+c\s+ON\s+c\.id\s*=\s*s\.course_id/i.test(sync), 'syncFromClass：源必须是 session JOIN course（拿全班课次）');
need(/s\.class_id\s*=\s*\?/.test(sync) && /kind\s*=\s*'COURSE'/.test(sync), 'syncFromClass：必须按本班 + 只取 COURSE（保洁值日课次不进个人课表）');
need(/INSERT\s+INTO\s+member_timetable/i.test(sync), 'syncFromClass：必须写 member_timetable（不是全班 session）'); need(/member\.id/.test(sync), 'syncFromClass：写入须用 ctx.member.id');
need(/if\s*\(\s*!payload\.commit\s*\)/.test(sync), 'syncFromClass：必须有 commit 开关（覆盖式必须先预览再确认）'); need(/member\.group_tag\s*===\s*'A'/.test(sync) && /member\.group_tag\s*===\s*'B'/.test(sync),
'syncFromClass：必须按 member.group_tag（A/B）决定组过滤口径'); need(/group_scope\s+IS\s+NULL/.test(sync) && /s\.group_scope\s*=\s*\?/.test(sync), 'syncFromClass：源查询必须含「全体课(IS NULL) + 本组课(= ?)」的组过滤条件');
need(/const seen = \{\};/.test(sync)
&& /if\s*\(seen\[k\]\)\s*return;/.test(sync)
&& /\[r\.name,\s*r\.day_of_week,\s*r\.period,\s*r\.weeks,\s*r\.week_rule\]/.test(sync), 'syncFromClass：写入前必须按（课名+星期+节次+周次+规则）去重'); need(!/rollbackDutyMarkers/.test(sync), 'syncFromClass：不应回滚 duty 标记（它不删 session，删了反而错）');
need(/auth:\s*\{\s*needBind:\s*true\s*\}/.test(myClear), 'myClear：auth 必须是 needBind（人人可清自己的课表）'); need(!/payload\.\s*memberId/.test(myClear), 'myClear：不得采信 payload.memberId');
need(/classIdOf\s*\(\s*ctx\s*\)/.test(myClear), 'myClear：未用 classIdOf（必须锁本班）'); need(/DELETE\s+FROM\s+member_timetable\s+WHERE\s+class_id\s*=\s*\?\s+AND\s+member_id\s*=\s*\?/i.test(myClear),
'myClear：DELETE 必须同时带 class_id 与 member_id（防清他人/跨班）'); need(/member\.id/.test(myClear), 'myClear：删除须用 ctx.member.id（锁本人）'); need(!/rollbackDutyMarkers/.test(myClear), 'myClear：不应回滚 duty 标记（个人课表清空不影响值日）');
need(/needTimetablePublish:\s*true/.test(publish), 'publishToClass：auth 必须是 needTimetablePublish（超管/班长/副班长）'); need(!/requireSuper/.test(publish), 'publishToClass：不得降级成仅超管');
need(/classIdOf\s*\(\s*ctx\s*\)/.test(publish), 'publishToClass：未用 classIdOf（班委必须仅限本班，不得采信 payload.classId）'); need(!/payload\.classId/.test(publish), 'publishToClass：不得采信 payload.classId（跨班覆盖越权）');
need(/FROM member_timetable[\s\S]*?member_id\s*=\s*\?/i.test(publish), 'publishToClass：源必须限定 member_id=本人'); need(/kind\s*=\s*'COURSE'/.test(publish), 'publishToClass：只应发布 COURSE（保洁课次不随个人课表覆盖）');
const rollbackBeforeDelete = /await\s+rollbackDutyMarkers\s*\(\s*conn[\s\S]*?DELETE FROM session/.test(publish); need(rollbackBeforeDelete, 'publishToClass：删 session 前必须先 await rollbackDutyMarkers（否则值日游标漂移）');
need(/DELETE\s+d\s+FROM\s+duty/.test(publish) || /status\s+IN\s*\(\s*'PENDING'\s*,\s*'ONGOING'\s*\)/.test(publish), 'publishToClass：删课次时必须连带清理未开始的 PENDING/ONGOING 值日行');
need(/session_shift/.test(publish), 'publishToClass：删课次前必须清 session_shift（否则留下幽灵调课记录）'); need(/beginTransaction/.test(publish) && /commit/.test(publish) && /rollback/.test(publish),
'publishToClass：必须走事务（删+插跨多语句，中途失败会留下空课表）'); need(/POSITION_VICE_MONITOR\s*=\s*'副班长'/.test(guard), "guard：缺 POSITION_VICE_MONITOR = '副班长'"); need(/function\s+isViceMonitor\s*\(/.test(guard), 'guard：缺 isViceMonitor()');
need(/function\s+requireTimetablePublish\s*\(/.test(guard), 'guard：缺 requireTimetablePublish()'); const pubBody = (guard.match(/function\s+requireTimetablePublish\s*\([^)]*\)\s*\{[\s\S]*?\n\}/) || [''])[0];
need(/isSuper\s*\(/.test(pubBody) && /isMonitor\s*\(/.test(pubBody) && /isViceMonitor\s*\(/.test(pubBody), 'requireTimetablePublish：必须同时放行 超管 / 班长 / 副班长');
need(!/isCounselor\s*\(/.test(pubBody), 'requireTimetablePublish：不得放行辅导员（发布覆盖全班课表，授权面须窄于名册编辑）'); const viceBody = (guard.split('function isViceMonitor')[1] || '').split('\nfunction ')[0];
need(/group_tag\s*!==\s*'X'/.test(viceBody), "isViceMonitor：必须排除 group_tag='X'（教职工不得靠改职位混进学生权限）"); console.log('── 门禁 #60：个人课表后端契约 ──'); if (problems.length) { problems.forEach(p => console.log('FAIL  ' + p)); } else {
console.log('PASS  ① myList 只读本人本班（不采信 payload.memberId）'); console.log('PASS  ② mySave 更新/新增都锁 member_id，0 行抛错'); console.log('PASS  ③ myDelete 带 member_id+class_id，0 行抛错');
console.log('PASS  ④ myImport 覆盖式写个人表（先清本人）、只导 COURSE、复用解析器、有 commit 开关'); console.log('PASS  ⑤ syncFromClass 全班→个人（人人可用、只取本班 COURSE、按 A/B 组过滤、覆盖式、有 commit）');
console.log('PASS  ⑥ publishToClass 仅 超管/班长/副班长，且只发本人本班 COURSE'); console.log('PASS  ⑦ publishToClass 删 session 前回滚 duty 标记 + 清 session_shift + 走事务');
console.log('PASS  ⑧ guard 有 副班长 常量 / isViceMonitor / requireTimetablePublish（不含辅导员）'); console.log('PASS  ⑨ myClear 清空本人课表（needBind、锁本人、不回滚 duty 标记）'); }
console.log('\n── 自证：逐条变异必被抓 ──'); let caught = 0, total = 0;
function mutate(name, fn) { total++; const m = fn(); const bad = audit(m.course, m.guard); if (bad.length) { console.log('PASS  ' + name + ' → 被抓住'); caught++; }
else { console.log('FAIL  ' + name + ' → 变异放行（判据不实）'); }
}
function audit(c, g) { const save = problems.length; problems.length = 0; const A = ACTIONS.map(a => new RegExp('\\n {2}' + a + ': \\{').test(c)); if (A.some(x => !x)) problems.push('action 缺失');
const L = actionBody(c, 'myList'), S = actionBody(c, 'mySave'), D = actionBody(c, 'myDelete'), I = actionBody(c, 'myImport'), Y = actionBody(c, 'syncFromClass'), P = actionBody(c, 'publishToClass'),
C2 = actionBody(c, 'myClear'); if (!/member_id\s*=\s*\?/.test(L) || !/class_id\s*=\s*\?/.test(L)) problems.push('myList 过滤');
if (/payload\.\s*memberId/.test(S) || /payload\.\s*memberId/.test(D) || /payload\.\s*memberId/.test(L) || /payload\.\s*memberId/.test(I) || /payload\.\s*memberId/.test(Y) || /payload\.\s*memberId/.test(C2)) problems.push('采信 payload.memberId');
if (!/UPDATE\s+member_timetable[\s\S]*?WHERE[\s\S]*?member_id\s*=\s*\?/i.test(S)) problems.push('mySave 更新无 member_id');
if (!/DELETE FROM member_timetable[\s\S]*?member_id\s*=\s*\?/i.test(D)) problems.push('myDelete 无 member_id');
if (!/DELETE\s+FROM\s+member_timetable\s+WHERE\s+class_id\s*=\s*\?\s+AND\s+member_id\s*=\s*\?/i.test(I)) problems.push('myImport 覆盖未锁本人');
if (!/INSERT\s+INTO\s+member_timetable/i.test(I)) problems.push('myImport 写错表（必须是 member_timetable，不能写全班 session）'); if (!/parseTimetableXlsx/.test(I)) problems.push('myImport 未复用解析器');
if (!/DELETE\s+FROM\s+member_timetable\s+WHERE\s+class_id\s*=\s*\?\s+AND\s+member_id\s*=\s*\?/i.test(Y)) problems.push('syncFromClass 覆盖未锁本人');
if (!/INSERT\s+INTO\s+member_timetable/i.test(Y)) problems.push('syncFromClass 写错表'); if (/rollbackDutyMarkers/.test(Y)) problems.push('syncFromClass 不该回滚 duty 标记');
if (!/if\s*\(\s*!payload\.commit\s*\)/.test(Y)) problems.push('syncFromClass 缺 commit 开关（覆盖式无预览）');
if (!/member\.group_tag\s*===\s*'A'/.test(Y) || !/group_scope\s+IS\s+NULL/.test(Y) || !/s\.group_scope\s*=\s*\?/.test(Y)) problems.push('syncFromClass 缺组过滤（A/B 会互串）');
if (!/if\s*\(seen\[k\]\)\s*return;/.test(Y) || !/\[r\.name,\s*r\.day_of_week,\s*r\.period,\s*r\.weeks,\s*r\.week_rule\]/.test(Y)) problems.push('syncFromClass 缺去重（同格叠两门）');
if (!/DELETE\s+FROM\s+member_timetable\s+WHERE\s+class_id\s*=\s*\?\s+AND\s+member_id\s*=\s*\?/i.test(C2)) problems.push('myClear 未锁本人'); if (/rollbackDutyMarkers/.test(C2)) problems.push('myClear 不该回滚 duty 标记');
if (!/needTimetablePublish:\s*true/.test(P)) problems.push('publish 无权限门'); if (/payload\.classId/.test(P)) problems.push('publish 采信 classId');
if (!/await\s+rollbackDutyMarkers\s*\(\s*conn[\s\S]*?DELETE FROM session/.test(P)) problems.push('publish 未回滚标记'); if (!/POSITION_VICE_MONITOR\s*=\s*'副班长'/.test(g)) problems.push('缺副班长常量');
if (/isCounselor\s*\(/.test((g.match(/function\s+requireTimetablePublish\s*\([^)]*\)\s*\{[\s\S]*?\n\}/) || [''])[0])) problems.push('发布守卫放行辅导员'); const r = problems.slice(); problems.length = save; return r; }
mutate('myList 去掉 class_id 过滤（跨班可见）', () => ({ course: course.replace('WHERE class_id = ? AND member_id = ?\n          ORDER BY day_of_week', 'WHERE member_id = ?\n          ORDER BY day_of_week'), guard
})); mutate('mySave 改采信 payload.memberId', () => ({
course: course.replace('const member = guard.requireBind(ctx);\n      const classId = guard.classIdOf(ctx);\n      const pool = getPool();\n      const cfg = await week.getConfig(pool, classId);',
'const member = guard.requireBind(ctx);\n      const classId = guard.classIdOf(ctx);\n      const pool = getPool();\n      const cfg = await week.getConfig(pool, classId);\n      if (payload.memberId) member.id = payload.memberId;'),
guard
})); mutate('mySave 的 UPDATE 去掉 member_id（可改他人）', () => ({ course: course.replace('WHERE id=? AND member_id=? AND class_id=?', 'WHERE id=? AND class_id=?'), guard
})); mutate('myDelete 去掉 member_id（可删他人）', () => ({ course: course.replace('DELETE FROM member_timetable WHERE id = ? AND member_id = ? AND class_id = ?', 'DELETE FROM member_timetable WHERE id = ? AND class_id = ?'),
guard
})); mutate('myClear 去掉 member_id（可清他人课表）', () => { const s0 = course.indexOf('\n  myClear: {'); const head = course.slice(0, s0); let tail = course.slice(s0); tail = tail.replace(
'DELETE FROM member_timetable WHERE class_id = ? AND member_id = ?', 'DELETE FROM member_timetable WHERE class_id = ?'
); return { course: head + tail, guard }; }); mutate('publishToClass 撤掉权限门', () => ({
course: course.replace('publishToClass: {\n    auth: { needTimetablePublish: true },', 'publishToClass: {\n    auth: { needBind: true },'), guard
})); mutate('publishToClass 采信 payload.classId（跨班覆盖）', () => { const pubStart = course.indexOf('\n  publishToClass: {'); const head = course.slice(0, pubStart); let tail = course.slice(pubStart);
const mutatedTail = tail.replace(
'const classId = guard.classIdOf(ctx);', 'const classId = Number(payload.classId) || guard.classIdOf(ctx);'
); return { course: head + mutatedTail, guard }; }); mutate('publishToClass 删 session 前不回滚 duty 标记', () => { const pubStart = course.indexOf('\n  publishToClass: {'); const head = course.slice(0, pubStart);
let tail = course.slice(pubStart); const mutatedTail = tail.replace(
/if \(duties\.length\) await rollbackDutyMarkers\(conn, duties\.map\(r => Number\(r\.id\)\)\);\n/, ''
); return { course: head + mutatedTail, guard }; }); mutate('发布守卫放进辅导员', () => ({
course, guard: guard.replace('if (isSuper(m) || isMonitor(m) || isViceMonitor(m)) return m;', 'if (isSuper(m) || isCounselor(m) || isMonitor(m) || isViceMonitor(m)) return m;')
})); mutate('myImport 改成写全班 session（越权改他人课表）', () => { const s0 = course.indexOf('\n  myImport: {'); const head = course.slice(0, s0); let tail = course.slice(s0); tail = tail.replace(
'INSERT INTO member_timetable (class_id, member_id, name, teacher, room, day_of_week, period, weeks, week_rule, kind) VALUES ',
'INSERT INTO session (class_id, course_id, kind, week_rule, weeks, day_of_week, period, group_scope, duty_count) VALUES '
); return { course: head + tail, guard }; }); mutate('myImport 覆盖时不清旧行（改为直接累加）', () => { const s0 = course.indexOf('\n  myImport: {'); const head = course.slice(0, s0); let tail = course.slice(s0); tail = tail.replace(
/await pool\.query\('DELETE FROM member_timetable WHERE class_id = \? AND member_id = \?', \[classId, member\.id\]\);/, ''
); return { course: head + tail, guard }; }); mutate('syncFromClass 覆盖时不清旧行（累加变脏）', () => { const s0 = course.indexOf('\n  syncFromClass: {'); const head = course.slice(0, s0); let tail = course.slice(s0);
tail = tail.replace(
/await pool\.query\('DELETE FROM member_timetable WHERE class_id = \? AND member_id = \?', \[classId, member\.id\]\);/, ''
); return { course: head + tail, guard }; }); mutate('syncFromClass 去掉组过滤（A/B 两组课全量拷进个人课表）', () => { const s0 = course.indexOf('\n  syncFromClass: {'); const head = course.slice(0, s0); let tail = course.slice(s0);
tail = tail.replace(
"const myGroup = (member.group_tag === 'A' || member.group_tag === 'B') ? member.group_tag : '';", "const myGroup = '';"
); return { course: head + tail, guard }; }); mutate('syncFromClass 组条件退化成全量（全体+本组 → 全部课次）', () => { const s0 = course.indexOf('\n  syncFromClass: {'); const head = course.slice(0, s0); let tail = course.slice(s0);
tail = tail.replace(
"const grpCond = myGroup ? '(s.group_scope IS NULL OR s.group_scope = ?)' : 's.group_scope IS NULL';", "const grpCond = 'TRUE';"
); return { course: head + tail, guard }; }); mutate('syncFromClass 改成写全班 session（越权）', () => { const s0 = course.indexOf('\n  syncFromClass: {'); const head = course.slice(0, s0); let tail = course.slice(s0);
tail = tail.replace(
'INSERT INTO member_timetable (class_id, member_id, name, teacher, room, day_of_week, period, weeks, week_rule, kind) VALUES ',
'INSERT INTO session (class_id, course_id, kind, week_rule, weeks, day_of_week, period, group_scope, duty_count) VALUES '
); return { course: head + tail, guard }; }); mutate('syncFromClass 去掉 commit 开关（覆盖式无预览）', () => { const s0 = course.indexOf('\n  syncFromClass: {'); const head = course.slice(0, s0); let tail = course.slice(s0);
tail = tail.replace('if (!payload.commit) {', 'if (false) {'); return { course: head + tail, guard }; }); mutate('syncFromClass 误加 rollbackDutyMarkers（不删 session 却回滚标记）', () => {
const s0 = course.indexOf('\n  syncFromClass: {'); const head = course.slice(0, s0); let tail = course.slice(s0); tail = tail.replace(
'const seen = {};', 'await rollbackDutyMarkers(conn, []);\n      const seen = {};'
); return { course: head + tail, guard }; }); mutate('syncFromClass 去掉去重（同格叠两门课）', () => { const s0 = course.indexOf('\n  syncFromClass: {'); const head = course.slice(0, s0); let tail = course.slice(s0);
tail = tail.replace(/if\s*\(seen\[k\]\)\s*return;\n\s*/, ''); return { course: head + tail, guard }; }); console.log('\n' + (caught === total && !problems.length
? '✓ 门禁 #60 全部通过（含 ' + total + ' 项变异自证）'
: '✗ 变异自证 ' + caught + '/' + total + '，' + problems.length + ' 项主判据未通过')); process.exit(caught === total && !problems.length ? 0 : 1);
  }],
  ["check-nav-glass", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const SRC = { wxml: read('miniprogram/components/nav-bar/index.wxml'), wxss: read('miniprogram/components/nav-bar/index.wxss'),
js: read('miniprogram/components/nav-bar/index.js')
};
function stripComments(css) { return css.replace(/\/\*[\s\S]*?\*\//g, ''); }
function stripWxmlComments(wxml) { return wxml.replace(/<!--[\s\S]*?-->/g, ''); }
function rule(css, selector) { const i = css.indexOf(selector); if (i < 0) return ''; const s = css.indexOf('{', i); if (s < 0) return ''; let depth = 0; for (let k = s; k < css.length; k++) {
if (css[k] === '{') depth++; else if (css[k] === '}') { depth--; if (depth === 0) return css.slice(s + 1, k); }
}
return ''; }
function evalContract(src) { const CSS = stripComments(src.wxss); const WXML = stripWxmlComments(src.wxml); const out = []; const add = (id, ok, msg) => out.push({ id, ok: !!ok, msg });
add('node-edge', /class="nav-edge"/.test(WXML), 'wxml 里有 .nav-edge 真实节点（边缘折射）'); const edgeRule = rule(CSS, '.nav-edge'); add('no-pseudo', !/::(before|after)/.test(edgeRule),
'玻璃边缘没有用 ::before/::after 伪元素（组件 wxss 里伪元素不命中）'); add('no-sheen-node', !/class="nav-sheen"/.test(WXML), 'wxml 里没有 .nav-sheen 节点（流光已删除）'); add('no-sheen-css', !/\.nav-sheen/.test(CSS) && !/glassSheen/.test(CSS),
'wxss 里没有 .nav-sheen 规则 / glassSheen 关键帧（流光已删除）'); add('edge-border', /border-(top|bottom)/.test(edgeRule), '.nav-edge 用 border 画亮暗边');
add('edge-no-shadow', !/box-shadow/.test(edgeRule), '.nav-edge 不用 box-shadow（组件 wxss 里不渲染）'); const stops = (edgeRule.match(/rgba\([^)]*\)\s+[^;]*?\d+%[^;]*/g) || []);
add('grad-no-percent', stops.length === 0, '组件 wxss 里的渐变没有用百分比色标（必须 rpx/px）'); const multiBg = (edgeRule.match(/background-image/g) || []).length > 1
|| (edgeRule.match(/background-size/g) || []).length > 0
|| (edgeRule.match(/background-position/g) || []).length > 0; add('single-bg', !multiBg, '.nav-edge 用单层 background（多层会被丢弃）'); add('self-flag', /motion\.flagClass\('glass'\)/.test(src.js), 'nav-bar 自己算 m-glass');
add('flag-on-root', /glassClass/.test(src.wxml), 'nav-bar 根节点带上 glassClass'); return out; }
const base = evalContract(SRC); console.log('真实源码断言：'); let failed = 0; base.forEach(a => { console.log('  ' + (a.ok ? '✓' : '✗') + ' ' + a.msg); if (!a.ok) failed++; });
function mutate(src, from, to) { const i = src.indexOf(from); if (i < 0) return null; return src.slice(0, i) + to + src.slice(i + from.length); }
const MUT = [ { name: 'wxml 删掉 .nav-edge 节点（CSS 有规则但节点不存在 ⇒ 折射从未渲染）', apply: (s) => { const w = mutate(s.wxml, 'class="nav-edge"', 'class="nav-edge-removed"'); return w ? Object.assign({}, s, { wxml: w }) : null; }
}, { name: '把边缘折射改回 inset box-shadow（组件 wxss 里不渲染）', apply: (s) => { const w = mutate(s.wxss, 'border-top: 4rpx solid rgba(255, 255, 255, 0.9);', 'box-shadow: inset 0 3rpx 0 rgba(255,255,255,.9);');
return w ? Object.assign({}, s, { wxss: w }) : null; }
}, { name: '把渐变色标改回百分比（组件 wxss 里整条不渲染）', apply: (s) => { const w = mutate(s.wxss, '104rpx', '50%'); return w ? Object.assign({}, s, { wxss: w }) : null; }
}, { name: '把流光带塞回来（wxml 加回 .nav-sheen 节点 + wxss 加回 .nav-sheen 规则与 glassSheen 关键帧）', apply: (s) => { let w = mutate(s.wxml, '<view class="nav-edge"></view>',
'<view class="nav-edge"></view>\n  <view class="nav-sheen"></view>'); if (!w) return null; let c = mutate(s.wxss, '.nav-edge {', '.nav-sheen { width: 26%; }\n.nav-edge {'); if (!c) return null;
c = mutate(c, '@supports not ((backdrop-filter', '@keyframes glassSheen { 0% { opacity: 0; } 100% { opacity: 1; } }\n@supports not ((backdrop-filter'); if (!c) return null;
return Object.assign({}, s, { wxml: w, wxss: c }); }
}, { name: '把玻璃边缘改回 ::before/::after 伪元素', apply: (s) => { const w = mutate(s.wxml, 'class="nav-edge"', 'class="nav-edge-ps"'); if (!w) return null; const w2 = mutate(s.wxss, '.nav-edge {', '.nav-edge::before {');
return w2 ? Object.assign({}, s, { wxml: w, wxss: w2 }) : null; }
}, { name: 'nav-bar 不再自己算 flag 类（改回靠页面根节点的类 ⇒ 组件作用域拿不到）', apply: (s) => { const w = mutate(s.js, "motion.flagClass('glass')", "''"); return w ? Object.assign({}, s, { js: w }) : null; }
}
]; console.log('\n变异自证（每条都必须让契约翻红）：'); let mutFail = 0; MUT.forEach(m => { const bad = m.apply(SRC); if (!bad) { console.log('  ✗ ' + m.name + ' —— 锚点没命中（变异没生效 ⇒ 自证无效）'); mutFail++; return; }
const res = evalContract(bad); const basePass = base.filter(a => a.ok).length; const badPass = res.filter(a => a.ok).length; if (badPass < basePass) console.log('  ✓ ' + m.name); else {
console.log('  ✗ ' + m.name + ' —— 未被抓'); mutFail++; }
}); if (failed || mutFail) { console.log('\n✗ 导航栏液态玻璃门禁未通过（断言失败 ' + failed + ' 项，变异漏抓 ' + mutFail + ' 项）'); process.exit(1); }
console.log('\n✓ 导航栏液态玻璃门禁通过（' + base.length + ' 组断言 + ' + MUT.length + ' 条变异自证）');
  }],
  ["check-overscroll", async (fs, path, ROOT, console, process, E) => {
const COMP = path.join(ROOT, 'miniprogram', 'components'); let failed = 0; const ok = (m) => console.log('PASS  ' + m); const bad = (m) => { failed += 1; console.log('FAIL  ' + m); };
const read = (p) => fs.readFileSync(p, 'utf8'); const stripXml = (s) => s.replace(/<!--[\s\S]*?-->/g, '');
const springJs = read(path.join(COMP, 'spring-scroll', 'index.js')); const springWxml = stripXml(read(path.join(COMP, 'spring-scroll', 'index.wxml')));
const springWxss = read(path.join(COMP, 'spring-scroll', 'index.wxss')); const bsWxml = read(path.join(COMP, 'bottom-sheet', 'index.wxml'));
function assertTrue(cond, msg) { if (cond) ok(msg); else bad(msg); }
assertTrue(/<scroll-view\b[\s\S]*?\bscroll-y\b/.test(springWxml), 'spring-scroll 已切换为微信原生纵向 <scroll-view scroll-y>');
assertTrue(/enhanced\s*=\s*"\{\{\s*true\s*\}\}"/.test(springWxml) && /bounces\s*=\s*"\{\{\s*true\s*\}\}"/.test(springWxml), 'spring-scroll 开启 enhanced="{{true}}" 与 bounces="{{true}}" 原生弹性滚动');
assertTrue(/show-scrollbar\s*=\s*"\{\{\s*false\s*\}\}"/.test(springWxml), 'spring-scroll 隐藏原生滚动条 show-scrollbar="{{false}}"');
assertTrue(/refresher-enabled\s*=\s*"\{\{\s*refreshable\s*\}\}"/.test(springWxml) && /refresher-default-style\s*=\s*"none"/.test(springWxml), 'spring-scroll 原生下拉刷新绑定 refreshable 且禁用系统圆环（refresher-default-style="none"）');
assertTrue(!/touchmove|touchstart|touchend/.test(springWxml), 'spring-scroll wxml 不再接管手写 touchmove/touchstart/touchend 事件');
assertTrue(!/setTimeout|requestAnimationFrame/.test(springJs), 'spring-scroll js 零滚动定时器循环（滚动期 0 setData）');
assertTrue(/\.ss-viewport\s*\{[\s\S]*?height:\s*100%;[\s\S]*?flex:\s*1;[\s\S]*?min-height:\s*0;/.test(springWxss), '.ss-viewport 保留 height:100% + flex:1 + min-height:0 双高度路径');
assertTrue(!/transition:\s*300ms/.test(springWxss) && !/300ms/.test(springWxss) && !/will-change:\s*transform/.test(springWxss), 'spring-scroll wxss 无固定 300ms 过渡与多余 will-change:transform');
assertTrue(springJs.split(/\r?\n/).length <= 95, 'spring-scroll/index.js 精简为薄壳（≤95 行，实际 ' + springJs.split(/\r?\n/).length + ' 行）');
assertTrue(/<spring-scroll\b/.test(bsWxml), 'bottom-sheet 的 body 仍保持使用 spring-scroll（全站引用契约不动）');
function proveNotVacuous(label, src, mutate, predicate) { const mutated = mutate(src); const before = predicate(src); const after = predicate(mutated); if (before && !after) ok('自证：' + label + ' 坏样本会被抓（判据非假通过）');
else bad('自证：' + label + ' 变异后断言未翻转（before=' + before + ' after=' + after + '），判据可能失效'); }
proveNotVacuous(
'关掉原生 bounces 弹性', springWxml, (s) => s.replace('bounces="{{true}}"', 'bounces="{{false}}"'), (s) => /enhanced\s*=\s*"\{\{\s*true\s*\}\}"/.test(s) && /bounces\s*=\s*"\{\{\s*true\s*\}\}"/.test(s)
); proveNotVacuous(
'删掉 refresher-default-style="none" 露出系统圆环', springWxml, (s) => s.replace('refresher-default-style="none"', 'refresher-default-style="black"'), (s) => /refresher-enabled\s*=\s*"\{\{\s*refreshable\s*\}\}"/.test(s) && /refresher-default-style\s*=\s*"none"/.test(s)
); proveNotVacuous(
'在 spring-scroll/index.js 塞回 setTimeout 滚动循环', springJs, (s) => s + '\nsetTimeout(() => {}, 16);', (s) => !/setTimeout|requestAnimationFrame/.test(s)
); console.log(''); if (failed) { console.log('❌ ' + failed + ' 项不通过'); process.exit(1); } else { console.log('✅ overscroll 门禁全部通过'); }
  }],
  ["check-popup-anim", async (fs, path, ROOT, console, process, E) => {
const MINI = path.join(ROOT, 'miniprogram'); const COMP = path.join(MINI, 'components'); let failed = 0; const ok = (m) => console.log('PASS  ' + m); const bad = (m) => { failed += 1; console.log('FAIL  ' + m); };
const read = (p) => fs.readFileSync(p, 'utf8');
function stripComments(src, kind) { let s = src.replace(/\/\*[\s\S]*?\*\//g, ''); if (kind === 'wxml') s = s.replace(/<!--[\s\S]*?-->/g, ''); else s = s.replace(/^\s*\/\/.*$/gm, ''); return s; }
function transitionMs(css) { const out = []; const re = /transition:[^;]*(?:^|[^\d.])(\d*\.?\d+)s/g; let m; while ((m = re.exec(css))) out.push(Math.round(Number(m[1]) * 1000)); return out; }
console.log('--- ① components/popup-anim.js ---'); const animPath = path.join(COMP, 'popup-anim.js'); if (!fs.existsSync(animPath)) { bad('components/popup-anim.js 不存在（三个弹层的动画都靠它）'); process.exit(1); }
const animSrc = stripComments(read(animPath), 'js'); const durM = /const\s+DURATION\s*=\s*(\d+)/.exec(animSrc);
if (!durM) bad('popup-anim.js 里找不到 `const DURATION = <数字>`');
else ok('DURATION = ' + durM[1] + 'ms'); const DURATION = durM ? Number(durM[1]) : 240; const checksAnim = [ [/module\.exports\s*=\s*Behavior\(/, '以 Behavior 形式导出'], [/animSync\s*\(\s*show\s*\)/, '提供 animSync(show) 方法'],
[/data:\s*\{[\s\S]{0,120}mounted:[^,]*,[\s\S]{0,120}active:/, 'data 里同时有 mounted 与 active']
]; checksAnim.forEach(([re, desc]) => { if (re.test(animSrc)) ok('popup-anim.js ' + desc); else bad('popup-anim.js ' + desc + ' —— 没找到'); }); if (!/\bproperties\s*:/.test(animSrc)) {
ok('popup-anim.js 没有自己声明 properties（show 的 observer 必须留在各组件里）'); } else { bad('popup-anim.js 声明了 properties —— 若其中含 show，组件的同名声明会覆盖掉 observer，动画静默失效'); }
const TARGETS = [ { name: 'bottom-sheet', root: 'sheet-root', mask: 'sheet-mask', panel: 'sheet-panel', cls: 'in', panelCls: 'up' },
{ name: 'dialog', root: 'dlg-root', mask: 'dlg-mask', panel: 'dlg-box', cls: 'in', panelCls: 'in' }, { name: 'duty-sheet', delegate: 'bottom-sheet' }
];
function blockOf(css, selector) { const re = new RegExp('\\' + selector.replace(/^\./, '') === selector ? '' : ''); const i = css.indexOf(selector + ' {'); const i2 = css.indexOf(selector + '{');
const at = i >= 0 ? i : i2; if (at < 0) return ''; const open = css.indexOf('{', at); const close = css.indexOf('}', open); return close < 0 ? css.slice(open) : css.slice(open + 1, close); }
for (const t of TARGETS) { console.log('\n--- ② ' + t.name + ' ---'); const jsPath = path.join(COMP, t.name, 'index.js'); const wxmlPath = path.join(COMP, t.name, 'index.wxml');
const wxssPath = path.join(COMP, t.name, 'index.wxss'); const js = read(jsPath); const rawW = read(wxmlPath); const wxml = stripComments(rawW, 'wxml'); const wxss = stripComments(read(wxssPath), 'css'); {
const op = (rawW.match(/<!--/g) || []).length; const cl = (rawW.match(/-->/g) || []).length; if (op === cl) ok(t.name + '/index.wxml 注释成对（' + op + ' 组）');
    else bad(t.name + '/index.wxml 有 ' + op + ' 个 `<!--` 但只有 ' + cl + ' 个 `-->` —— 未闭合注释会吞掉后续节点');
}
if (t.delegate) { if (new RegExp('<' + t.delegate + '\\b').test(wxml)) ok(t.name + '/index.wxml 渲染 <' + t.delegate + '>（外壳交给共享组件）'); else bad(t.name + '/index.wxml 没有渲染 <' + t.delegate + '>');
if (/show\s*=\s*"\{\{\s*show\s*\}\}"/.test(wxml)) ok(t.name + ' 把 show 透传给 ' + t.delegate); else bad(t.name + ' 没有把 show 透传给 ' + t.delegate);
if (!/require\(\s*['"]\.\.\/popup-anim['"]\s*\)/.test(js) && !/behaviors:\s*\[\s*popupAnim\s*\]/.test(js)) { ok(t.name + '/index.js 不再自带 popup-anim（不重复实现开合动画）');
} else bad(t.name + '/index.js 还自带 popup-anim —— 与共享弹层重复'); if (!/\.ds-root\s*\{/.test(wxss) && !/\.ds-panel\s*\{/.test(wxss) && !/\.ds-mask\s*\{/.test(wxss)) {
ok(t.name + '/index.wxss 不再自带外壳样式（ds-root / ds-mask / ds-panel）'); } else bad(t.name + '/index.wxss 还留着外壳样式 —— 会出现两套遮罩/面板');
if (/wx:if\s*=\s*"\{\{show\}\}"/.test(wxml)) bad(t.name + '/index.wxml 用 wx:if="{{show}}" 自建了弹层'); continue; }
const jsOk = [ [/behaviors:\s*\[\s*popupAnim\s*\]/, 'behaviors: [popupAnim]'], [/require\(\s*['"]\.\.\/popup-anim['"]\s*\)/, 'require 了 ../popup-anim'],
[/show:\s*\{[^}]*observer\s*\(\s*\w+\s*\)\s*\{\s*this\.animSync\(/, 'show 的 observer 调 this.animSync()']
]; jsOk.forEach(([re, desc]) => { if (re.test(js)) ok(t.name + '/index.js ' + desc); else bad(t.name + '/index.js ' + desc + ' —— 没找到'); }); if (/wx:if\s*=\s*"\{\{show\}\}"/.test(wxml)) {
bad(t.name + '/index.wxml 仍在用 wx:if="{{show}}" —— 节点是「带终态类」创建的，动画不会执行（这就是瞬间打开的根因）'); } else { ok(t.name + '/index.wxml 没有 wx:if="{{show}}"'); }
if (/wx:if\s*=\s*"\{\{mounted\}\}"/.test(wxml)) ok(t.name + '/index.wxml 用 wx:if="{{mounted}}"'); else bad(t.name + '/index.wxml 没有 wx:if="{{mounted}}"');
if (/\{\{\s*active\s*\?\s*'in'\s*:\s*''\s*\}\}/.test(wxml)) ok(t.name + '/index.wxml 动画类绑 active'); else bad(t.name + '/index.wxml 动画类没绑 active（还是绑 show 就没有动画）'); const durs = transitionMs(wxss);
if (durs.length && durs.every(d => d === DURATION)) { ok(t.name + '/index.wxss 过渡时长 ' + durs[0] + 'ms 与 DURATION 一致'); } else {
bad(t.name + '/index.wxss 过渡时长 [' + durs.join(', ') + ']ms 与 popup-anim.js 的 DURATION=' + DURATION + ' 不一致'
+ '（CSS 更长 → 动画没播完就被卸载；更短 → 提前到位白等）'); }
const rootBody = blockOf(wxss, '.' + t.root); if (/pointer-events\s*:\s*none/.test(rootBody)) { ok(t.name + '/index.wxss .' + t.root + ' 关闭期 pointer-events:none（空壳不吞点击）'); } else {
bad(t.name + '/index.wxss .' + t.root + ' 没置 pointer-events:none —— 关闭动画的 240ms 里会吞掉页面点击'); }
const restoreMask = new RegExp('\\.' + t.mask + '\\.' + t.cls + '\\s*\\{[^}]*pointer-events\\s*:\\s*auto');
const restorePanel = new RegExp('\\.' + t.panel + '\\.' + t.panelCls + '\\s*\\{[^}]*pointer-events\\s*:\\s*auto'); if (restoreMask.test(wxss) && restorePanel.test(wxss)) {
ok(t.name + '/index.wxss 终态把 pointer-events 拿回来了（遮罩 + 面板）'); } else { bad(t.name + '/index.wxss 终态没把 pointer-events 拿回来（它可继承，不拿回来弹层里点不动）'); }
}
console.log('\n--- ③ Tab 页入场动画 ---'); const appWxss = stripComments(read(path.join(MINI, 'app.wxss')), 'css'); const pageAnimSrc = read(path.join(MINI, 'utils', 'page-anim.js'));
if (/\.pa-first\s+\.st-item\s*\{/.test(appWxss)
&& /\.pa-lite-a\s+\.st-item\s*\{/.test(appWxss)
&& /\.pa-lite-b\s+\.st-item\s*\{/.test(appWxss)) { ok('app.wxss 定义了 .pa-first / .pa-lite-a / .pa-lite-b（入场动画三档）'); } else { bad('app.wxss 缺入场动画 class（.pa-first / .pa-lite-a / .pa-lite-b 之一）'); }
if (/@keyframes\s+paInFull/.test(appWxss)
&& /@keyframes\s+paInLiteA/.test(appWxss)
&& /@keyframes\s+paInLiteB/.test(appWxss)) { ok('app.wxss 有 paInFull / paInLiteA / paInLiteB 三组 keyframes'); } else { bad('app.wxss 缺入场 keyframes（两套 lite 只留一套的话回访不会重播）'); }
const kfBody = (appWxss.match(/@keyframes\s+paIn\w*\s*\{[\s\S]*?\n\}/g) || []).join('\n'); if (!kfBody) { bad('取不到入场 keyframes 内容，无法确认是否用了安全属性');
} else if (/filter\s*:|perspective\s*:|(^|[^-\w])(width|height|margin|padding|top|left|right|bottom)\s*:/.test(kfBody)) { bad('入场 keyframes 用了 filter / perspective / 布局属性 —— 会触发重排或破坏 fixed 定位，'
+ '入场动画只允许动 transform + opacity'); } else { ok('入场 keyframes 只动 transform + opacity（不触发重排）'); }
if (/function\s+play\s*\(/.test(pageAnimSrc) && /play\s*[,}]/.test(pageAnimSrc.slice(pageAnimSrc.lastIndexOf('module.exports')))) { ok('utils/page-anim.js 导出 play()'); } else { bad('utils/page-anim.js 没有导出 play()'); }
const TABS = ['home', 'timetable', 'duty', 'mine']; for (const p of TABS) { const wxml = stripComments(read(path.join(MINI, 'pages', p, 'index.wxml')), 'wxml'); const js = read(path.join(MINI, 'pages', p, 'index.js'));
const hasThree = /'pa-first'/.test(wxml) && /'pa-lite-a'/.test(wxml) && /'pa-lite-b'/.test(wxml) && /'pa-hold'/.test(wxml); const noInterp = !/pa-\{\{/.test(wxml); const hasSeq = /animSeq:\s*0/.test(js);
const callsPlay = /pageAnim\.(?:play|playReady)\(this/.test(js); if (hasThree && noInterp && hasSeq && callsPlay) { ok('pages/' + p + ' 入场动画接线完整（animSeq:0 + onShow 调 play/playReady + 四元完整类名）'); } else {
bad('pages/' + p + ' 入场动画接线不全：'
+ [hasThree ? '' : '缺 pa-hold / pa-first / pa-lite-a / pa-lite-b', noInterp ? '' : '用了 pa-{{}} 插值（check-wxss 无法静态校验）',
hasSeq ? '' : '缺 animSeq: 0', callsPlay ? '' : 'onShow 未调 pageAnim.play/playReady(this, …)'].filter(Boolean).join('；')); }
}
const badWxml = '<view wx:if="{{show}}" class="x-root"><view class="mask {{show ? \'in\' : \'\'}}"></view></view>';
const badHit = /wx:if\s*=\s*"\{\{show\}\}"/.test(badWxml) && /\{\{\s*show\s*\?\s*'in'\s*:\s*''\s*\}\}/.test(badWxml); if (badHit) ok('自证：wx:if="{{show}}" + 动画类绑 show 的样本会被判为问题'); else bad('自证失败：写错的样本没被识别');
const goodWxml = '<view wx:if="{{mounted}}" class="x-root"><view class="mask {{active ? \'in\' : \'\'}}"></view></view>'; const goodOk = /wx:if\s*=\s*"\{\{mounted\}\}"/.test(goodWxml)
&& !/wx:if\s*=\s*"\{\{show\}\}"/.test(goodWxml)
&& /\{\{\s*active\s*\?\s*'in'\s*:\s*''\s*\}\}/.test(goodWxml); if (goodOk) ok('自证：mounted / active 的正确样本判为正常'); else bad('自证失败：正确样本没被识别'); console.log('\n--- ⑤ bottom-sheet 下拉关闭 ---');
const bsJs = read(path.join(COMP, 'bottom-sheet', 'index.js')); const bsW = stripComments(read(path.join(COMP, 'bottom-sheet', 'index.wxml')), 'wxml');
const bsC = stripComments(read(path.join(COMP, 'bottom-sheet', 'index.wxss')), 'css'); if (/draggable:\s*\{\s*type:\s*Boolean/.test(bsJs)) ok('① draggable 开关存在（表单类弹层可关掉拖拽）'); else bad('① 缺 draggable 开关');
if (/class="sheet-grab"/.test(bsW) && /\.sheet-grab::after/.test(bsC)) ok('① 有 grabber 指示条'); else bad('① 缺 grabber 指示条'); if (/class="sheet-drag"[\s\S]{0,260}?bindtouchstart="onHeadStart"/.test(bsW)
&& /class="sheet-drag"[\s\S]{0,320}?catchtouchmove="onHeadMove"/.test(bsW)) { ok('①⑥ 拖动感应区 = .sheet-drag（grabber + 整条标题栏），且自己 catchtouchmove'); } else bad('①⑥ .sheet-drag 没同时接住 touchstart 与 catchtouchmove');
if (!/<scroll-view[^>]*(bindtouchstart|bindtouchmove|catchtouchmove)/.test(bsW)) ok('⑥ 内容区 scroll-view 不接拖动手势（滚动不触发拖动）'); else bad('⑥ 内容区 scroll-view 挂了拖动手势 —— 会把列表滑动误当拖动');
if (/style="\{\{maskStyle\}\}"/.test(bsW)) ok('④ 遮罩透明度由 maskStyle 驱动（跟手减淡）'); else bad('④ 遮罩没有跟手的内联透明度');
if (/RUBBER_MAX/.test(bsJs) && /rubber\s*\(/.test(bsJs)) ok('② 向上拖有 rubber-banding（指数衰减、渐近 RUBBER_MAX）'); else bad('② 缺 rubber-banding');
if (/FLICK_V/.test(bsJs) && /y\s*>\s*h\s*\/\s*2/.test(bsJs)) ok('③ 关闭判定 = 位移过半 **或** 速度（FLICK_V）'); else bad('③ 关闭判定不是「位移 + 速度」双判据');
if (/dur\s*=\s*Math\.round\(clamp\(/.test(bsJs)) ok('③ 回弹/关闭时长由松手速度算出（不是固定时长）'); else bad('③ 时长写死了 —— 没有把速度带进动画');
if (/_freeze\(\)/.test(bsJs) && /_curOffset\(\)/.test(bsJs)) ok('⑤ 可打断：接住当前位移 + 速度继续拖'); else bad('⑤ 缺打断（_freeze / _curOffset）');
if (/triggerEvent\('close'\)[\s\S]{0,80}?\}\)/.test(bsJs) && /_anim\s*=\s*\{\s*t0/.test(bsJs)) ok('关闭：先播滑出动画再通知关闭（不立即销毁节点）'); else bad('关闭：没有「先动画后卸载」');
const dragStyleBits = (bsJs.match(/dragStyle|maskStyle/g) || []).length; const layoutWrite = /(dragStyle|maskStyle)\s*=\s*'[^']*(width|height|margin|padding|top|left|right|bottom)\s*:/i.test(bsJs);
if (dragStyleBits > 0 && !layoutWrite) ok('拖动只改 transform / opacity（不重排、不闪）'); else bad('拖动样式里出现了布局属性 —— 会重排/闪烁'); console.log(''); if (failed) { console.log('❌ ' + failed + ' 项不通过'); process.exit(1); }
console.log('✅ 弹层开合动画机制检查全部通过');
  }],
  ["check-reward-theme", async (fs, path, ROOT, console, process, E) => {
const MINI = path.join(ROOT, 'miniprogram'); let pass = 0; let fail = 0; const ok = (m) => { pass++; console.log('PASS  ' + m); }; const bad = (m) => { fail++; console.log('FAIL  ' + m); };
const stripWxml = (t) => t.replace(/<!--[\s\S]*?-->/g, ''); const stripCss = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '');
function judge(wxml, wxss) { const problems = []; const code = stripWxml(wxml); const tags = code.match(/<reward\b[^>]*>/g) || []; if (!tags.length) problems.push('找不到 <reward /> 标签'); const tag = tags[0] || '';
if (/\b(?:white|light)\b/.test(tag)) { problems.push('theme 含 white / light → 组件画 #FFFFFF 纯白实底，与页面玻璃背景割裂'); }
if (!/wx:if="\{\{rewardSupported\}\}"/.test(code)) { problems.push('缺少低版本基础库门控 wx:if="{{rewardSupported}}"'); }
const block = (stripCss(wxss).match(/\.mn-reward\s*\{[^}]*\}/) || [''])[0]; if (/background\s*:/.test(block)) { problems.push('.mn-reward 容器不应写死背景色（底色交给组件 theme）'); }
return problems; }
function collect(dir, out = []) { if (!fs.existsSync(dir)) return out; for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) {
if (e.name === 'node_modules') continue; collect(p, out); } else if (e.name.endsWith('.wxml')) out.push(p); }
return out; }
console.log('── ① 全仓库 <reward /> 唯一性 + 页尾视觉约束'); const files = collect(MINI); const withReward = files.filter((f) => /<reward[\s/>]/.test(stripWxml(fs.readFileSync(f, 'utf8'))));
if (withReward.length === 1) ok('全仓库只有 1 个页面放 <reward />：' + path.relative(ROOT, withReward[0]).replace(/\\/g, '/'));
else bad('应有且仅有 1 个页面放 <reward />，实得 ' + withReward.length + ' 个：' + withReward.map((f) => path.relative(ROOT, f)).join(', ')); const wxmlPath = path.join(MINI, 'pages', 'mine', 'index.wxml');
const wxssPath = path.join(MINI, 'pages', 'mine', 'index.wxss'); const problems = judge(fs.readFileSync(wxmlPath, 'utf8'), fs.readFileSync(wxssPath, 'utf8'));
if (!problems.length) ok('页尾赞赏组件约束全部满足（无纯白实底 / 有低版本门控 / 容器不写死背景）'); else problems.forEach((p) => bad('① ' + p)); console.log('\n── ② 双向自证（判据必须能抓坏样本、不误伤好样本）'); const goodCss = '.mn-reward { margin: 40rpx 32rpx 0; }';
const good = '<view wx:if="{{rewardSupported}}" class="mn-reward"><reward theme="transparent" /></view>'; const cases = [
['坏样本：theme="white" 必须被抓', judge(good.replace('transparent', 'white'), goodCss).some((x) => /纯白实底/.test(x))],
['坏样本：动态 theme 的 light 分支必须被抓', judge(good.replace('transparent', "{{x ? 'dark' : 'light'}}"), goodCss).some((x) => /纯白实底/.test(x))], ['好样本：theme="transparent" 不得误报', judge(good, goodCss).length === 0],
['坏样本：删掉 wx:if 门控必须被抓', judge(good.replace(' wx:if="{{rewardSupported}}"', ''), goodCss).length > 0], ['坏样本：容器写死 background 必须被抓', judge(good, '.mn-reward { background: #FFFFFF; }').length > 0],
['坏样本：完全没有 <reward> 必须被抓', judge('<view class="mn-reward"></view>', goodCss).length > 0]
]; cases.forEach(([label, cond]) => (cond ? ok(label) : bad(label))); console.log(''); if (fail) { console.error('❌ 失败 ' + fail + ' 项'); process.exit(1); }
console.log('OK · 赞赏组件视觉 / 唯一性校验通过（' + pass + ' 项）');
  }],
  ["check-scroll-lock", async (fs, path, ROOT, console, process, E) => {
const R = path.join(ROOT, 'miniprogram'); const PAGES = path.join(R, 'pages'); const COMPONENTS = path.join(R, 'components'); const SCROLL_MODALS = ['bottom-sheet', 'duty-sheet']; let failed = 0;
function ok(msg) { console.log('  ✓ ' + msg); }
function bad(msg) { failed++; console.log('  ✗ ' + msg); }
function stripComments(s) { return String(s || '').replace(/<!--[\s\S]*?-->/g, ''); }
function missingFlags(styleExpr, flags) { const expr = String(styleExpr || ''); const out = []; flags.forEach((f) => { if (!new RegExp('(^|[^A-Za-z0-9_$])' + f + '([^A-Za-z0-9_$]|$)').test(expr)) out.push(f); });
return out; }
function flagsOf(attrValue) { const inner = String(attrValue || ''); const ids = inner.match(/[A-Za-z_$][A-Za-z0-9_$]*/g) || []; return ids.filter(x => x !== 'true' && x !== 'false'); }
console.log('── ⓞ 门禁自证（双向）'); (function selfTest() { const good = "{{(a || b) ? 'overflow:hidden' : ''}}"; const bad = "{{a ? 'overflow:hidden' : ''}}"; const noLock = "{{a ? '' : ''}}";
if (missingFlags(good, ['a', 'b']).length === 0) ok('完整表达式放行'); else bad('自证失败：完整表达式被误判为缺标志'); const m1 = missingFlags(bad, ['a', 'b']); if (m1.length === 1 && m1[0] === 'b') ok('漏写的标志被抓到（b）');
else bad('自证失败：漏写的标志没被抓到 → ' + JSON.stringify(m1)); if (!/overflow:hidden/.test(noLock)) ok('未含 overflow:hidden 会被规则 B 拦下'); else bad('自证失败：规则 B 失效');
if (missingFlags("{{(abFlag) ? 'overflow:hidden' : ''}}", ['abFlag']).length === 0
&& missingFlags("{{(abFlag) ? 'overflow:hidden' : ''}}", ['bFlag']).length === 1) { ok('标志名按整词匹配（abFlag 不命中 bFlag）'); } else bad('自证失败：标志名整词匹配有误'); })(); (function selfTestSpring() {
const isNativeSpring = (s) => /<scroll-view\b[\s\S]*?\bscroll-y\b[\s\S]*?enhanced\s*=\s*"\{\{\s*true\s*\}\}"/.test(s);
const withNative = '<scroll-view class="ss-viewport" scroll-y enhanced="{{true}}"><view class="ss-content"></view></scroll-view>'; const noEnhanced = '<scroll-view class="ss-viewport" scroll-y><view class="ss-content"></view></scroll-view>';
if (isNativeSpring(withNative)) ok('自证：spring-scroll 原生 scroll-view enhanced 放行'); else bad('自证失败：原生 enhanced 被误判'); if (!isNativeSpring(noEnhanced)) ok('自证：spring-scroll 缺 enhanced 必被抓');
else bad('自证失败：缺 enhanced 没被抓到'); })(); console.log('\n── ① 页面 page-meta 滚动锁（含弹层标志覆盖性）');
function inspectPage(file, raw) { const problems = []; const text = stripComments(raw); const flags = []; const modalRe = new RegExp('<(?:' + SCROLL_MODALS.join('|') + ')\\b([\\s\\S]*?)>', 'g'); let m;
while ((m = modalRe.exec(text))) { const tag = m[0].replace(/\s[\s\S]*$/, ''); const showAttr = /show\s*=\s*"([^"]*)"/.exec(m[1]); if (!showAttr) problems.push('弹层 ' + tag + ' 没有 show 属性（无法锁定）');
else flagsOf(showAttr[1]).forEach(f => { if (flags.indexOf(f) < 0) flags.push(f); }); }
if (!flags.length) return problems; const pmCount = (text.match(/<page-meta\b/g) || []).length; const pmRe = /<page-meta\b([\s\S]*?)>/; const pm = pmRe.exec(text); if (!pm) {
problems.push('含 ' + SCROLL_MODALS.join('/') + ' 但没有 <page-meta page-style="…overflow:hidden…">'); return problems; }
if (pmCount !== 1) problems.push('页面里有 ' + pmCount + ' 个 <page-meta>（小程序只允许一个）'); const firstView = text.search(/<view\b/); if (firstView >= 0 && pm.index > firstView) {
problems.push('<page-meta> 不是页面第一个节点（必须放在第一个 <view> 之前）'); }
const styleAttr = /page-style\s*=\s*"([^"]*)"/.exec(pm[1]); if (!styleAttr) { problems.push('<page-meta> 缺少 page-style'); } else if (!/overflow\s*:\s*hidden/.test(styleAttr[1])) {
problems.push('page-style 未包含 overflow:hidden'); } else { const miss = missingFlags(styleAttr[1], flags); if (miss.length) { problems.push('page-style 漏锁弹层标志：' + miss.join(', ')
+ '（弹层共 ' + flags.length + ' 个：' + flags.join(', ') + '）'); }
}
return problems; }
const pageDirs = fs.readdirSync(PAGES).filter(d => fs.statSync(path.join(PAGES, d)).isDirectory()); let locked = 0; pageDirs.forEach((d) => { const f = path.join(PAGES, d, 'index.wxml'); if (!fs.existsSync(f)) return;
const text = stripComments(fs.readFileSync(f, 'utf8')); const problems = inspectPage(f, text); const hasModal = new RegExp('<(?:' + SCROLL_MODALS.join('|') + ')\\b').test(text); if (!hasModal) return;
if (problems.length) problems.forEach(p => bad('pages/' + d + '/index.wxml: ' + p)); else { locked++; ok('pages/' + d + '/index.wxml 已锁（' + (/page-style\s*=\s*"([^"]*)"/.exec(text)[1].trim()) + '）'); }
}); console.log('\n── ② 弹层组件兜底（body 滚动容器防穿透 + 遮罩 catchtouchmove）'); SCROLL_MODALS.forEach((c) => { const f = path.join(COMPONENTS, c, 'index.wxml'); if (!fs.existsSync(f)) { bad('找不到组件 ' + c); return; }
const t = stripComments(fs.readFileSync(f, 'utf8')); if (c === 'duty-sheet') { if (/<bottom-sheet\b/.test(t)) ok(c + ' 已并入 <bottom-sheet>（body 滚动容器由共享组件提供）'); else bad(c + ' 既没有 body 滚动容器，也没有并入 <bottom-sheet>'); return;
}
const usesSpring = /<spring-scroll\b/.test(t); const body = /<scroll-view\b([\s\S]*?)>/.exec(t); if (!body && !usesSpring) { bad(c + ' 没有找到 body <scroll-view> 或 <spring-scroll>'); return; }
if (!/class="[^"]*mask[^"]*"[\s\S]{0,80}?catchtouchmove/.test(t)
&& !/catchtouchmove[^>]*class="[^"]*mask[^"]*"/.test(t)) bad(c + ' 遮罩缺 catchtouchmove（点击遮罩外区域时应吞掉手势）'); if (usesSpring) { const sc = path.join(COMPONENTS, 'spring-scroll', 'index.wxml');
if (!fs.existsSync(sc)) { bad(c + ' 用了 <spring-scroll> 但找不到 spring-scroll 组件'); return; }
const sct = stripComments(fs.readFileSync(sc, 'utf8')); if (!/<scroll-view\b[\s\S]*?\bscroll-y\b[\s\S]*?enhanced\s*=\s*"\{\{\s*true\s*\}\}"/.test(sct) && !/catchtouchmove/.test(sct)) bad(c + ' 的 spring-scroll 缺原生 enhanced scroll-view 或 catchtouchmove（滚动穿透未收口）');
else ok(c + ' 用 spring-scroll：滚动穿透由原生 scroll-view(enhanced) 收口'); } else { const attrs = body[1]; if (!/enhanced\s*=\s*"\{\{\s*true\s*\}\}"/.test(attrs)) bad(c + ' body scroll-view 缺 enhanced="{{true}}"');
if (!/bounces\s*=\s*"\{\{\s*false\s*\}\}"/.test(attrs)) bad(c + ' body scroll-view 缺 bounces="{{false}}"'); if (!/enhanced/.test(attrs) || !/bounces/.test(attrs)) return;
ok(c + ' 组件侧兜底完整（scroll-view + enhanced + bounces=false）'); }
}); console.log(''); if (failed) { console.log('❌ 失败 ' + failed + ' 项'); process.exit(1); }
console.log('OK · 滚动穿透防护校验通过（已锁页面 ' + locked + ' 个）');
  }],
  ["check-sheet-arrow-slot-arc", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); let bad = 0; const ok = (m) => console.log('PASS  ' + m); const fail = (m) => { bad += 1; console.log('FAIL  ' + m); };
const chk = (c, m) => (c ? ok(m) : fail(m)); const NAV_WXML = 'miniprogram/components/nav-bar/index.wxml'; const NAV_JS = 'miniprogram/components/nav-bar/index.js'; const ROSTER_JS = 'miniprogram/pkg-manage/roster/index.js';
const ROSTER_WXML = 'miniprogram/pkg-manage/roster/index.wxml'; const ROSTER_WXSS = 'miniprogram/pkg-manage/roster/index.wxss'; const LEAVE_JS = 'miniprogram/pkg-affairs/leave/index.js';
const LEAVE_WXML = 'miniprogram/pkg-affairs/leave/index.wxml'; const navWxml = read(NAV_WXML); const navJs = read(NAV_JS); const js = read(ROSTER_JS); const wxml = read(ROSTER_WXML); const wxss = read(ROSTER_WXSS);
const leaveJs = read(LEAVE_JS); const leaveWxml = read(LEAVE_WXML); console.log('── ① 弹层左上角箭头：物理上遮不住，只能不渲染'); chk(/sheetOpen:\s*\{\s*type:\s*Boolean,\s*value:\s*false\s*\}/.test(navJs),
'nav-bar 有 sheetOpen 属性且**默认 false**（默认关 ⇒ 没弹层的页不受影响）'); chk(/wx:if="\{\{showBack && !sheetOpen\}\}"/.test(navWxml),
  '⚠️⚠️ 返回键判据是 `showBack && !sheetOpen`（弹层开着就不渲染 —— 遮罩/玻璃都遮不住它）');
chk(!/wx:if="\{\{showBack\}\}"/.test(navWxml),
  '⚠️⚠️ 不存在裸的 `wx:if="{{showBack}}"`（那会把 sheetOpen 白改，箭头照样透出来）');
const mp = require('./lib/mp-paths'); const pageFiles = mp.allAppPages(read('miniprogram/app.json'))
.map((p) => 'miniprogram/' + p + '.wxml')
.filter((f) => fs.existsSync(path.join(ROOT, f))); const backPages = []; const missingSheet = []; const noSheetNeeded = []; pageFiles.forEach((f) => { const t = read(f); const m = /<nav-bar\b[\s\S]*?>/.exec(t);
if (!m) return; if (!/show-back/.test(m[0])) return; if (!/<bottom-sheet\b/.test(t) && !/<duty-sheet\b/.test(t)) { noSheetNeeded.push(f.split('/')[2]); return; }
backPages.push(f); if (!/sheet-open/.test(m[0])) missingSheet.push(f); }); chk(backPages.length >= 5, '扫到「带 show-back 且有底部弹层」的页面 ' + backPages.length + ' 个（'
+ backPages.map((f) => f.split('/')[2]).join('/') + '）'); chk(missingSheet.length === 0, '⚠️⚠️ 每个「带 show-back 且有底部弹层」的页面都接了 sheet-open —— 漏接：'
+ (missingSheet.length ? missingSheet.map((f) => f.split('/')[2]).join(', ') : '无')); chk(noSheetNeeded.indexOf('doc') >= 0, '自证：doc 页（带 show-back 但**无任何弹层**）被正确排除，不判它漏接'); chk(noSheetNeeded.indexOf('bind') >= 0,
'自证：bind 页（带 show-back 但用的是**居中 dialog**）被正确排除'); pageFiles.forEach((f) => { const t = read(f); const m = /<nav-bar\b[\s\S]*?>/.exec(t); if (!m || !/sheet-open/.test(m[0])) return; const page = f.split('/')[2];
let flags = null; let m1 = /page-meta[^>]*page-style="\{\{\(([^)]*)\)/.exec(t); if (m1) flags = m1[1].match(/[A-Za-z]+Show/g) || []; else { const m2 = /page-meta[^>]*page-style="\{\{\s*([A-Za-z]+Show)\s*\?/.exec(t);
if (m2) flags = [m2[1]]; }
if (!flags) { fail(page + '：sheet-open 接了，但本页没有 page-meta 表达式可核对（无法确认覆盖全）'); return; }
const navExpr = /sheet-open="\{\{([^}]*)\}\}"/.exec(m[0]); const navTxt = navExpr ? navExpr[1] : ''; const lack = flags.filter((x) => navTxt.indexOf(x) < 0); chk(lack.length === 0,
page + '：sheet-open 覆盖 page-meta 里全部 ' + flags.length + ' 个弹层标志'
+ (lack.length ? '（漏：' + lack.join(', ') + '）' : '')); }); console.log(''); console.log('── ② 请假时段 = 全天 / 上午 / 下午 / 晚上 可多选（2026-11-02 多时段制）'); const stripCode = (src) => src
.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
.replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length)); const jsCode = stripCode(js); const wxmlCode = stripCode(wxml); const leaveCode = stripCode(leaveJs);
const leaveWxmlCode = stripCode(leaveWxml); chk(/const PERIOD_ORDER = \['am', 'pm', 'eve'\]/.test(leaveJs), 'PERIOD_ORDER 固定顺序 = am/pm/eve（文案顺序与点选先后无关）');
const defBlock = /const PERIOD_DEFS_FRONT = \{([\s\S]*?)\n\};/.exec(leaveJs); chk(!!defBlock, '能定位 PERIOD_DEFS_FRONT（钟点唯一真源）'); if (defBlock) { const b = defBlock[1];
chk(/am:\s*\{\s*label:\s*'上午',\s*start:\s*'08:00',\s*end:\s*'12:00'/.test(b), "⚠️ 上午 = 08:00–12:00（用户定的作息）"); chk(/pm:\s*\{\s*label:\s*'下午',\s*start:\s*'13:00',\s*end:\s*'18:00'/.test(b), "⚠️ 下午 = 13:00–18:00");
chk(/eve:\s*\{\s*label:\s*'晚上',\s*start:\s*'18:00',\s*end:\s*'21:00'/.test(b), "⚠️ 晚上 = 18:00–21:00；钟点写错整档就废了"); }
['all', 'am', 'pm', 'eve'].forEach((k) => { chk(new RegExp('data-k="' + k + '"[^>]*bindtap="onPeriodTap"').test(leaveWxmlCode),
    '时段 chip `' + k + '` 挂 onPeriodTap（多时段可组合）');
}); chk(!/<segmented\b[\s\S]*?leaveSlot/.test(leaveWxmlCode), '旧的四选一 segmented(leaveSlot) 已移除（多时段制不再单选）'); const tapFn = /onPeriodTap\(e\)\s*\{([\s\S]*?)\n  \},/.exec(leaveJs); chk(!!tapFn, '能定位 onPeriodTap');
if (tapFn) { const b = tapFn[1]; chk(/e\.currentTarget\.dataset\.k/.test(b), '读 e.currentTarget.dataset.k（chip 是 tap 视图，key 放 data-k）'); chk(/k === 'all'[\s\S]{0,80}_setLeavePeriods\(\[\]\)/.test(b),
'「全天」= 清空选择（[] ⇒ 后端判整天假）'); chk(/\['am', 'pm', 'eve'\]\.indexOf\(k\) < 0\) return/.test(b), '⚠️ 非法 key 先过白名单再改（防止拼出非法 periods 到后端）'); chk(/_setLeavePeriods\(/.test(b), '点选统一走 _setLeavePeriods（改档位只有单一入口）'); }
const setFn = /_setLeavePeriods\(arr(?:, cb)?\)\s*\{([\s\S]*?)\n  \},/.exec(leaveJs); chk(!!setFn, '能定位 _setLeavePeriods'); if (setFn) { const b = setFn[1]; chk(/norm\.indexOf\(k\) < 0/.test(b), '⚠️ periods 去重（同一档不能出现两次）');
chk(/leavePeriodHint:\s*hint/.test(b), '提示文案走 periodRangeText（固定顺序 + 相邻合并，与点选先后无关）'); chk(/periodAllOn|periodAmOn|periodPmOn|periodEveOn/.test(b), '四个 chip 的选中态由 periods 反推（单一数据源，不另存布尔）'); }
const applyFn = /api\.leaveApply\(\{([\s\S]*?)\}, \{ toast: false \}\)/.exec(leaveJs); chk(!!applyFn, '能定位 leaveApply 调用'); if (applyFn) { chk(/periods,/.test(applyFn[1]),
'⚠️ 提交 payload 带 periods 数组（权威字段；不再传 slot.start/end）'); }
chk(/const \{ startDate, endDate, leavePeriods/.test(leaveJs), '提交入口从 data 取 leavePeriods（单一数据源）'); chk(/const periods = leavePeriods \|\| \[\];/.test(leaveJs)
&& !/this\.data\.myPeriods|leaveTimes \|\|/.test(leaveCode), '⚠️ periods 唯一来源是 leavePeriods（不许掺第二份私有字段 ⇒ 前端成第二个真源）'); chk(!/leaveStartTime|leaveEndTime|leaveTimes|leaveSlot/.test(leaveCode),
'旧时段字段（leaveSlot / leaveTimes / leaveStart/EndTime）已彻底删除'); chk(!/<picker mode="time"/.test(leaveWxmlCode), '旧 time picker 已移除（多时段制不手输时分）'); chk(/periodRangeText\(x\.periods\)/.test(leaveJs),
'JS 里把 periods 反推成 periodsText（WXML 不能调方法）'); chk(/\{\{item\.periodsText\}\}/.test(leaveWxmlCode), '历史行用 {{item.periodsText}} 渲染时段'); const adj = read('cloudfunctions/adjust/index.js');
chk(/const PERIOD_DEFS = \{/.test(adj) && /function periodsToTime\(periods\)/.test(adj), '后端 periods 权威（PERIOD_DEFS + periodsToTime 派生回填）；前后端口径同源'); console.log(''); console.log('── ③ 归档角标「N 天清除」');
const arcFn = /\.lv-arc\s*\{([^}]*)\}/.exec(wxss); chk(!!arcFn, 'wxss 有 .lv-arc 规则'); if (arcFn) { const b = arcFn[1]; chk(/max-width:\s*\d+rpx/.test(b), '⚠️⚠️ .lv-arc 有 max-width（它是 inline-block，没上限就会随文案撑开、把右侧缩略图挤出去）');
chk(/overflow:\s*hidden/.test(b) && /white-space:\s*nowrap/.test(b) && /text-overflow:\s*ellipsis/.test(b), '⚠️ 配套 overflow:hidden + nowrap + ellipsis（只写 max-width 不会省略，会被容器裁出半个字）'); }
chk(/clearInDays > 0 \? \(x\.clearInDays \+ ' 天清除'\)/.test(jsCode), "⚠️⚠️ 文案是「N 天清除」而不是「N 天后清除」（用户实拍「这条太长了」）"); chk(!/天后清除/.test(jsCode), '⚠️ 不再出现「天后清除」（文案改回去了 = 宽度问题回归）'); console.log('');
console.log('── ④ 变异自证：改坏一处必须被抓到（内存副本，不落盘）');
function judge(over) { const o = over || {}; const vNavWxml = o.navWxml || navWxml; const vNavJs = o.navJs || navJs; const vJs = o.js || js; const vWxml = o.wxml || wxml; const vWxss = o.wxss || wxss;
const vLeaveJs = o.leaveJs || leaveJs; const vLeaveWxml = o.leaveWxml || leaveWxml; const vPages = o.pages || null; let n = 0; const push = (c) => { if (!c) n += 1; };
push(/sheetOpen:\s*\{\s*type:\s*Boolean,\s*value:\s*false\s*\}/.test(vNavJs)); push(/wx:if="\{\{showBack && !sheetOpen\}\}"/.test(vNavWxml)); push(!/wx:if="\{\{showBack\}\}"/.test(vNavWxml));
const files = vPages && !Array.isArray(vPages) ? pageFiles : (vPages || pageFiles); const table = (vPages && !Array.isArray(vPages)) ? vPages : null; let missing = 0; files.forEach((f) => {
const t = (table && table[f]) ? table[f] : read(f); const m = /<nav-bar\b[\s\S]*?>/.exec(t); if (!m) return; if (!/show-back/.test(m[0])) return; if (!/<bottom-sheet\b/.test(t) && !/<duty-sheet\b/.test(t)) return;
if (!/sheet-open/.test(m[0])) missing += 1; }); push(missing === 0); const vCode = stripCode(vJs); const vWxmlCode = stripCode(vWxml); const vLeaveCode = stripCode(vLeaveJs); const vLeaveWxmlCode = stripCode(vLeaveWxml);
push(/const PERIOD_ORDER = \['am', 'pm', 'eve'\]/.test(vLeaveJs)); const db = /const PERIOD_DEFS_FRONT = \{([\s\S]*?)\n\};/.exec(vLeaveJs); push(!!db); if (db) { const b = db[1];
push(/am:\s*\{\s*label:\s*'上午',\s*start:\s*'08:00',\s*end:\s*'12:00'/.test(b)); push(/pm:\s*\{\s*label:\s*'下午',\s*start:\s*'13:00',\s*end:\s*'18:00'/.test(b));
push(/eve:\s*\{\s*label:\s*'晚上',\s*start:\s*'18:00',\s*end:\s*'21:00'/.test(b)); }
['all', 'am', 'pm', 'eve'].forEach((k) => { push(new RegExp('data-k="' + k + '"[^>]*bindtap="onPeriodTap"').test(vLeaveWxmlCode)); }); push(!/<segmented\b[\s\S]*?leaveSlot/.test(vLeaveWxmlCode));
const tf = /onPeriodTap\(e\)\s*\{([\s\S]*?)\n  \},/.exec(vLeaveJs); push(!!tf); if (tf) { const b = tf[1]; push(/e\.currentTarget\.dataset\.k/.test(b)); push(/k === 'all'[\s\S]{0,80}_setLeavePeriods\(\[\]\)/.test(b));
push(/\['am', 'pm', 'eve'\]\.indexOf\(k\) < 0\) return/.test(b)); push(/_setLeavePeriods\(/.test(b)); }
const sf = /_setLeavePeriods\(arr(?:, cb)?\)\s*\{([\s\S]*?)\n  \},/.exec(vLeaveJs); push(!!sf); if (sf) { const b = sf[1]; push(/norm\.indexOf\(k\) < 0/.test(b)); push(/leavePeriodHint:\s*hint/.test(b));
push(/periodAllOn|periodAmOn|periodPmOn|periodEveOn/.test(b)); }
const ap = /api\.leaveApply\(\{([\s\S]*?)\}, \{ toast: false \}\)/.exec(vLeaveJs); push(!!ap); if (ap) push(/periods,/.test(ap[1])); push(/const \{ startDate, endDate, leavePeriods/.test(vLeaveJs));
push(/const periods = leavePeriods \|\| \[\];/.test(vLeaveJs)
&& !/this\.data\.myPeriods|leaveTimes \|\|/.test(vLeaveCode)); push(!/leaveStartTime|leaveEndTime|leaveTimes|leaveSlot/.test(vLeaveCode)); push(!/<picker mode="time"/.test(vLeaveWxmlCode));
push(/periodRangeText\(x\.periods\)/.test(vLeaveJs)); push(/\{\{item\.periodsText\}\}/.test(vLeaveWxmlCode)); const af = /\.lv-arc\s*\{([^}]*)\}/.exec(vWxss); push(!!af); if (af) { const b = af[1];
push(/max-width:\s*\d+rpx/.test(b)); push(/overflow:\s*hidden/.test(b) && /white-space:\s*nowrap/.test(b) && /text-overflow:\s*ellipsis/.test(b)); }
push(/clearInDays > 0 \? \(x\.clearInDays \+ ' 天清除'\)/.test(vCode)); push(!/天后清除/.test(vCode)); return n; }
const MUT = [ { name: 'M1 nav-bar 判据去掉 !sheetOpen（箭头又从弹层左上角透出来）', apply: () => ({ navWxml: navWxml.replace('showBack && !sheetOpen', 'showBack') })
}, { name: 'M2 只漏 roster 一页的 sheet-open（单页漏接 ⇒ 该页箭头又冒出来，其他页正常）', pagesMutate: (t, f) => (f.indexOf('/roster/') >= 0
? t.replace(/\s+sheet-open="\{\{[^}]*\}\}"/, '')
: t)
}, { name: 'M3 _setLeavePeriods 去掉去重（同一档可进两次 ⇒ periods 脏数据）', apply: () => ({ leaveJs: leaveJs.replace("if (['am', 'pm', 'eve'].indexOf(k) >= 0 && norm.indexOf(k) < 0) norm.push(k);",
"if (['am', 'pm', 'eve'].indexOf(k) >= 0) norm.push(k);")
})
}, { name: 'M4 onPeriodTap 去掉白名单校验（任意 key 都能进 periods ⇒ 后端静默丢弃）', apply: () => ({ leaveJs: leaveJs.replace("if (['am', 'pm', 'eve'].indexOf(k) < 0) return;", '')
})
}, { name: 'M5 提交时 periods 换第二份私有数据（前端又成第二个真源）', apply: () => ({ leaveJs: leaveJs.replace('const periods = leavePeriods || [];', 'const periods = this.data.myPeriods || leavePeriods || [];')
})
}, { name: 'M6 历史行缺 periodsText（新 UI 显示短标签、历史显示旧长串 ⇒ 两处不一致）', apply: () => ({ leaveWxml: leaveWxml.replace(/\{\{item\.periodsText\}\}/g, '{{item.startDate}}')
})
}, { name: 'M7 .lv-arc 去掉 max-width（长文案又撑开、把右侧假条缩略图挤出去）', apply: () => ({ wxss: wxss.replace(/max-width: 200rpx;\n/, '') })
}, { name: 'M8 角标文案改回「N 天后清除」（用户实拍过的宽度问题回归）', apply: () => ({ js: js.replace("+ ' 天清除'", "+ ' 天后清除'") })
}
]; let caught = 0; MUT.forEach((c) => { const before = judge(); if (before !== 0) { fail('变异「' + c.name + '」跑之前基线就不为 0（' + before + ' 条）—— 判据与实现已漂移，先修判据'); bad += 1; return; }
let over = {}; try { if (c.pagesMutate) { const patched = {}; pageFiles.forEach((f) => { patched[f] = c.pagesMutate(read(f), f); }); over.pages = patched; }
if (c.apply) over = Object.assign(over, c.apply()); } catch (e) { fail('变异「' + c.name + '」构造失败：' + e.message); bad += 1; return; }
let n; try { n = judge(over); } catch (e) { fail('变异「' + c.name + '」跑挂了（' + e.message + '）—— 变异体必须能真跑'); bad += 1; return; }
if (n > 0) { ok('变异「' + c.name + '」被门禁抓到（' + n + ' 条判据翻红）'); caught += 1; }
else { fail('变异「' + c.name + '」**没被抓到** —— 判据失效'); bad += 1; }
}); if (caught === MUT.length) ok(MUT.length + '/' + MUT.length + ' 条变异全部被抓'); console.log(''); if (bad) { console.log('[FAIL] ' + bad + ' 项未通过'); process.exit(1); }
console.log('[PASS] 弹层箭头/请假时段/归档角标体检全部通过');
  }],
  ["check-surface-tokens", async (fs, path, ROOT, console, process, E) => {
const MINI = path.join(ROOT, 'miniprogram'); let failed = 0; const ok = (m) => console.log('  ✓ ' + m); const bad = (m) => { failed += 1; console.log('  ✗ ' + m); }; const chk = (cond, m) => (cond ? ok(m) : bad(m));
function lum(hex) { const h = /^#?([0-9a-f]{3,8})$/i.exec(hex); if (!h) return null; let v = h[1]; if (v.length === 3) v = v.split('').map((c) => c + c).join(''); if (v.length === 8) v = v.slice(0, 6);
const n = parseInt(v, 16); return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; }
const HEXPAT = '#[0-9a-fA-F]{3,8}\\b';
const SURF_PROPS = ['background', 'background-color', 'border', 'border-top', 'border-bottom', 'border-left', 'border-right', 'border-color', 'border-top-color', 'border-bottom-color', 'border-left-color', 'border-right-color'];
function stripComments(src) { return String(src || '')
.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' ')); }
function audit(text) { const out = []; const lines = text.split('\n'); lines.forEach((line, idx) => { for (const prop of SURF_PROPS) {
let re = new RegExp('(^|[^\\w-])(' + prop.replace(/-/g, '\\-') + ')\\s*:\\s*(' + HEXPAT + ')(\\s*!important)?\\s*;', 'i'); let m = re.exec(line); if (m) { const h = m[3].toLowerCase(); const L = lum(h);
if (L !== null && L > 0.82) out.push((idx + 1) + ': ' + prop + ':' + h + ' (lum=' + L.toFixed(2) + ')'); continue; }
if (/^border(-(top|bottom|left|right))?$/.test(prop)) { re = new RegExp('(^|[^\\w-])(' + prop.replace(/-/g, '\\-') + ')\\s*:\\s*[^;]*?(' + HEXPAT + ')[^;]*;', 'i'); m = re.exec(line); if (m) {
const h = m[3].toLowerCase(); const L = lum(h); if (L !== null && L > 0.82) out.push((idx + 1) + ': ' + prop + ':' + h + ' (lum=' + L.toFixed(2) + ')'); }
}
}
}); return out; }
const TEXT_HEX = ['#1d2129', '#4e5969', '#86909c', '#c9cdd4'];
function auditText(text) { const out = []; text.split('\n').forEach((line, idx) => { const m = /(^|[;\s{])color\s*:\s*(#[0-9a-fA-F]{6})\b/.exec(line); if (!m) return; const h = m[2].toLowerCase();
if (TEXT_HEX.indexOf(h) >= 0) out.push((idx + 1) + ': color:' + h); }); return out; }
console.log('── 表面令牌守门（禁止页面级浅色裸 hex 倒退）'); const TARGETS = [];
function walk(dir) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p); }
else if (e.name.endsWith('.wxss')) { const rel = path.relative(MINI, p).replace(/\\/g, '/'); if (rel === 'app.wxss') continue; TARGETS.push(rel); }
}
}
walk(path.join(MINI, 'pages')); walk(path.join(MINI, 'components')); walk(path.join(MINI, 'custom-tab-bar')); let violations = 0; for (const rel of TARGETS) { const raw = fs.readFileSync(path.join(MINI, rel), 'utf8');
const v = audit(stripComments(raw)); if (v.length) { bad(rel + ' 仍有浅色裸 hex 表面：\n      ' + v.join('\n      ')); violations += v.length; }
}
if (!violations) ok('全部 ' + TARGETS.length + ' 个页面 / 组件 wxss 已无浅色裸 hex 表面（白岛不再倒退）'); let textViolations = 0; for (const rel of TARGETS) { const raw = fs.readFileSync(path.join(MINI, rel), 'utf8');
const v = auditText(stripComments(raw)); if (v.length) { bad(rel + ' 仍有写死的中性文字色（深色下黑字压深底）：\n      ' + v.join('\n      ')); textViolations += v.length; }
}
if (!textViolations) ok('文本中性色全部走 --text-N 令牌（深色下自动反色）'); console.log('\n── 变异自证'); { const badSrc = '.foo {\n  background: #FFFFFF;\n}'; const bv = audit(stripComments(badSrc));
chk(bv.length > 0, '坏样本：background: #FFFFFF 被抓到（' + (bv[0] || '') + '）'); const good1 = '.foo {\n  background: var(--bg-card);\n}'; chk(audit(stripComments(good1)).length === 0, '好样本：background: var(--bg-card) 不误报');
const good2 = '.foo {\n  background: #1C2027;\n}'; chk(audit(stripComments(good2)).length === 0, '好样本：深色写死 #1C2027 不误报（本身非白岛）'); const good3 = '.foo {\n  background: linear-gradient(135deg, #FFFFFF, #3370FF);\n}';
chk(audit(stripComments(good3)).length === 0, '好样本：渐变里的浅色 stop 不误报（非裸 hex 声明）'); chk(auditText('.foo {\n  color: #1D2129;\n}').length > 0, '文本坏样本：color:#1D2129 被抓到');
chk(auditText('.foo {\n  color: var(--text-1);\n}').length === 0, '文本好样本：color: var(--text-1) 不误报'); chk(auditText('.foo {\n  color: #FFFFFF;\n}').length === 0, '文本好样本：彩底白字 color:#FFFFFF 不误报'); }
console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 表面 / 文本令牌守门全部通过')); process.exit(failed ? 1 : 0);
  }],
  ["check-tab-enter", async (fs, path, ROOT, console, process, E) => {
const MINI = path.join(ROOT, 'miniprogram'); const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8'); const exists = p => fs.existsSync(path.join(ROOT, p)); let failed = 0; const ok = m => console.log('  ✓ ' + m);
const bad = m => { failed++; console.log('  ✗ ' + m); }; const has = (s, re, msg) => (re.test(s) ? ok(msg) : bad(msg)); const stripComments = (t) => t.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
function fixedClasses(cssText) { const out = new Set(); const re = /([^{}]+)\{([^}]*)\}/g; let m; while ((m = re.exec(cssText))) { if (!/position:\s*fixed/.test(m[2])) continue; const cre = /\.([a-zA-Z][\w-]*)/g; let c;
while ((c = cre.exec(m[1]))) out.add(c[1]); }
return out; }
const TAG_RE = /<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'/])*)\s*(\/?)>/g;
function auditStructure(wxml, fixedSet) { const stack = []; const out = { total: 0, nested: [], fixedInside: [], onFixed: [], depths: new Set(), selfCloseMismatch: [] }; let m; TAG_RE.lastIndex = 0;
while ((m = TAG_RE.exec(wxml))) { const closing = m[1] === '/'; const name = m[2]; const attrs = m[3] || ''; const selfClose = m[4] === '/'; const virtual = name === 'block';
if (!closing && /\/\s*>$/.test(m[0]) && !selfClose) out.selfCloseMismatch.push(name); if (closing) { for (let i = stack.length - 1; i >= 0; i--) { if (stack[i].name === name) { stack.length = i; break; }
}
continue; }
const cls = (/(?:^|\s)class="([^"]*)"/.exec(attrs) || [])[1] || ''; const hasSt = /\bst-item\b/.test(cls); const fixes = Array.from(fixedSet).filter(f => new RegExp('\\b' + f + '\\b').test(cls));
const ancestorSt = stack.some(s => s.st); if (!virtual) { if (hasSt) { out.total++; out.depths.add(stack.length); if (ancestorSt) out.nested.push(name + '（.' + cls.trim() + '）');
if (fixes.length) out.onFixed.push(fixes.join('/') + '（.' + cls.trim() + '）'); } else if (fixes.length && ancestorSt) { out.fixedInside.push(fixes.join('/') + '（.' + cls.trim() + '）'); }
}
if (!selfClose && !virtual) stack.push({ name, st: hasSt }); }
return out; }
function tierDelays(css, prefix) { const out = {}; const re = new RegExp('\\.' + prefix + '\\s+\\.st-item\\.st-(\\d)\\s*\\{[^}]*animation-delay:\\s*(\\d+)ms', 'g'); let m;
while ((m = re.exec(css))) out[Number(m[1])] = Number(m[2]); return out; }
function siblingSquiggles(cssText) { const hits = []; cssText.split('\n').forEach((line, i) => { const code = line.replace(/\/\*[\s\S]*?\*\//g, '');
if (/\s~\s/.test(code) && !/~=/.test(code)) hits.push((i + 1) + ': ' + line.trim()); }); return hits; }
function tierSeq(wxml) { const seq = []; const tagScan = /<[a-zA-Z][\w-]*((?:"[^"]*"|'[^']*'|[^>"'/])*?)\s*\/?>/g; let m; while ((m = tagScan.exec(wxml))) {
const cls = (/(?:^|\s)class="([^"]*)"/.exec(m[1]) || [])[1] || ''; if (!/\bst-item\b/.test(cls)) continue; const t = /\bst-(\d)\b/.exec(cls); seq.push(t ? Number(t[1]) : 0); }
return seq; }
const wantTier = (i, cap) => Math.min(i + 1, cap);
function kfYs(css, name) { return Array.from(kfBody(css, name).matchAll(/translateY\(([\d.]+)px\)/g)).map(x => Number(x[1])); }
function kfXs(css, name) { return Array.from(kfBody(css, name).matchAll(/translateX\((-?[\d.]+)px\)/g)).map(x => Number(x[1])); }
function kfBody(css, name) { return (new RegExp('@keyframes\\s+' + name + '\\s*\\{([\\s\\S]*?)\\n\\}').exec(css) || [])[1] || ''; }
function kfHasOpacity(css, name) { return /\bopacity\s*:/.test(kfBody(css, name)); }
const TABS = ['home', 'timetable', 'duty', 'mine', 'classinfo']; const TAB_LABEL = { home: '首页', timetable: '课表页', duty: '值日页', mine: '我的页', classinfo: '班级信息页' }; console.log('── ① page-anim.js 行为自证');
const animPath = path.join(MINI, 'utils', 'page-anim.js'); let anim = null; if (!exists('miniprogram/utils/page-anim.js')) bad('缺少 miniprogram/utils/page-anim.js'); else { anim = require(animPath);
if (typeof anim.play === 'function') ok('导出 play()'); else bad('page-anim.js 没有导出 play()'); const fake = (seq) => { const p = { data: { animSeq: seq }, sets: [] };
p.setData = (o) => { Object.assign(p.data, o); p.sets.push(o); }; return p; }; const p = fake(0); anim.play(p); if (p.sets.length === 0) ok('首次进入不 setData（元素创建时 CSS animation 已经开播，再设会打断）');
else bad('首次进入不该 setData（会打断刚播几毫秒的动画），实得 ' + JSON.stringify(p.sets)); const seqs = []; for (let i = 0; i < 3; i++) { anim.play(p); seqs.push(p.data.animSeq); }
if (seqs.join(',') === '1,2,1') ok('回访在 1 / 2 之间轮换（换 class 名 = 重播动画）：' + seqs.join(' → ')); else bad('回访 class 轮换不对：' + seqs.join(' → '));
if (typeof anim.playReady === 'function') ok('导出 playReady()（就绪后统一播，页面用它替代 play(this)）'); else bad('page-anim.js 没有导出 playReady()'); const pr = { data: { animSeq: 0, paReady: true }, sets: [] };
pr.setData = (o) => { Object.assign(pr.data, o); pr.sets.push(o); }; pr._animPlayedOnce = true; anim.playReady(pr, null); if (pr.data.animSeq === 1) ok('playReady：已就绪(paReady=true)时直接轮换 class（animSeq 0→1，回访重播）');
else bad('playReady 已就绪分支没轮换 class：' + JSON.stringify(pr.sets)); const need = ['FULL_MS', 'LITE_MS', 'FULL_Y', 'LITE_Y', 'LITE_X', 'ST_STEP_MS', 'LITE_STEP_MS', 'ST_CAP', 'FULL_TOTAL_MS', 'LITE_TOTAL_MS', 'READY_MS'];
const miss = need.filter(k => typeof anim[k] !== 'number'); if (!miss.length) ok('导出强度常量：' + need.join(' / ')); else bad('缺少强度常量：' + miss.join(' / ')); if (!miss.length) {
if (anim.FULL_Y > 0 && anim.FULL_Y <= 12) ok('首次位移 ' + anim.FULL_Y + 'px（存在且 ≤12px，不退回「整页 14px」量级）'); else bad('首次位移应在 1~12px 之间，实得 ' + anim.FULL_Y + 'px');
if (anim.LITE_X >= 32 && anim.LITE_X <= 48) ok('回访顺方向明显横滑位移（' + anim.LITE_X + 'px，v1.0.9.85 由 6px 升级）'); else bad('回访水平位移应在 32~48px，实得 ' + anim.LITE_X + 'px');
if (anim.LITE_MS >= 200 && anim.LITE_MS <= 240 && anim.LITE_MS > anim.FULL_MS) ok('回访横滑时长 ' + anim.LITE_MS + 'ms（200~240ms 柔和减速、长于首次 ' + anim.FULL_MS + 'ms，v1.0.9.85）'); else bad('回访横滑时长应在 200~240ms 且长于首次，实得 ' + anim.LITE_MS + 'ms');
if (anim.LITE_STEP_MS === 0) ok('回访无档位错峰（整体顺方向平滑滑入，取代原上下错峰抖动，v1.0.9.83）'); else bad('回访错峰应为 0（整体平滑滑入），实得 ' + anim.LITE_STEP_MS + 'ms');
if (anim.ST_CAP >= 2 && anim.ST_CAP <= 7) ok('错峰封顶第 ' + anim.ST_CAP + ' 块'); else bad('ST_CAP 应在 2~5 之间，实得 ' + anim.ST_CAP); const fTotal = anim.FULL_MS + (anim.ST_CAP - 1) * anim.ST_STEP_MS;
const lTotal = anim.LITE_MS + (anim.ST_CAP - 1) * anim.LITE_STEP_MS; if (anim.FULL_TOTAL_MS === fTotal && anim.LITE_TOTAL_MS === lTotal) ok('总时长自洽（首次 ' + fTotal + 'ms / 回访 ' + lTotal + 'ms）');
else bad('总时长与「单块 + 错峰×档数」不自洽：' + anim.FULL_TOTAL_MS + ' / ' + anim.LITE_TOTAL_MS); if (anim.FULL_TOTAL_MS <= 460) ok('首次总时长在 460ms 预算内（' + anim.FULL_TOTAL_MS + 'ms）');
else bad('首次总时长 ' + anim.FULL_TOTAL_MS + 'ms 超出 460ms 预算'); if (anim.READY_MS > 0 && anim.READY_MS <= 200) ok('就绪兜底 READY_MS = ' + anim.READY_MS + 'ms（v1.0.9.85 收敛至 ≤200ms，去首帧空白闪黑）'); else bad('READY_MS 应在 1~200ms 之间，实得 ' + anim.READY_MS);
}
}
console.log('\n── ② 四个 Tab 页接线'); const css = stripComments(read('miniprogram/app.wxss')); const fixed = fixedClasses(css + '\n' + TABS.map(p => { const f = path.join(MINI, 'pages', p, 'index.wxss');
return fs.existsSync(f) ? stripComments(fs.readFileSync(f, 'utf8')) : ''; }).join('\n')); ok('从 wxss 提取到 ' + fixed.size + ' 个 fixed 类名：' + Array.from(fixed).join(' / ')); for (const p of TABS) {
const wxml = stripComments(read('miniprogram/pages/' + p + '/index.wxml')); const js = read('miniprogram/pages/' + p + '/index.js'); const label = TAB_LABEL[p];
has(js, /animSeq:\s*0/, label + ' data 初始 animSeq: 0（首次播完整版）'); has(js, /paReady:\s*false/, label + ' data 初始 paReady: false（就绪前根节点挂 pa-hold）');
has(js, /paDir:\s*'pa-dir-l'/, label + ' data 初始 paDir: pa-dir-l（v1.0.9.83 转场方向类）'); has(wxml, /\{\{paDir\}\}/, label + ' 根节点挂 {{paDir}}（顺点击方向左右滑入）');
has(js, /pageAnim\.playReady\(this/, label + ' onShow 调 pageAnim.playReady(this, …)（就绪后统一播）'); const four = /'pa-first'/.test(wxml) && /'pa-lite-a'/.test(wxml) && /'pa-lite-b'/.test(wxml) && /'pa-hold'/.test(wxml);
if (four) ok(label + ' 根节点四元写全 pa-hold + 三个动画类名（插值会让 check-wxss 看不到）'); else bad(label + ' 根节点没写全 pa-hold / pa-first / pa-lite-a / pa-lite-b'); const n = (wxml.match(/st-item/g) || []).length;
if (n >= 2) ok(label + ' 至少 2 个入场块（实得 ' + n + '）'); else bad(label + ' 入场块不足 2 个（实得 ' + n + '，等于没做入场）'); const cap = (anim && anim.ST_CAP) || 4; const seq = tierSeq(wxml);
const want = seq.map((_, i) => wantTier(i, cap)); const firstBad = seq.findIndex((v, i) => v !== want[i]); if (!seq.length) bad(label + ' 读不到任何 .st-item 档位');
else if (firstBad < 0) ok(label + ' 档位连续且封顶 st-' + cap + '（共 ' + seq.length + ' 块：' + seq.map(n => 'st-' + n).join(' ') + '）'); else bad(label + ' 第 ' + (firstBad + 1) + ' 个 .st-item 档位应为 st-' + want[firstBad] + '，实得 ' +
(seq[firstBad] ? 'st-' + seq[firstBad] : '无档位') + '（实测序列 ' + seq.join(',') + '）'); const aud = auditStructure(wxml, fixed); if (!aud.selfCloseMismatch.length) ok(label + ' 自闭合标签解析正常（扫描器未被贪婪属性段骗到）');
else bad(label + ' 扫描器把自闭合标签当成开标签：' + aud.selfCloseMismatch.join(' / ') + ' —— 先修 TAG_RE，别信后面的嵌套结论'); if (!aud.nested.length) ok(label + ' 所有 .st-item 互为兄弟（' + aud.total + ' 个，无嵌套 → 位移不会叠加）');
else bad(label + ' 有 .st-item 套在另一个 .st-item 里（位移会叠成两倍）：' + aud.nested.join('；')); if (!aud.onFixed.length) ok(label + ' 没有 .st-item 落在 fixed 元素上'); else bad(label + ' .st-item 撞上 fixed 元素：' + aud.onFixed.join('；'));
if (!aud.fixedInside.length) ok(label + ' 没有 fixed 元素待在 .st-item 内部（transform 建包含块不会让它飞）'); else bad(label + ' fixed 元素被包在 .st-item 里，动画期间会飞走：' + aud.fixedInside.join('；')); Array.from(fixed).forEach(f => {
const re = new RegExp('^ {2}<[a-zA-Z][\\w-]*\\b[^>]*class="[^"]*\\b' + f + '\\b[^"]*"', 'm'); const inPage = new RegExp('class="[^"]*\\b' + f + '\\b').test(wxml);
if (inPage && !re.test(wxml)) bad(label + ' 的 .' + f + ' 不是根节点直接子节点（可能被动画容器包住，fixed 会失效）'); }); }
console.log('\n── ③ app.wxss 动画定义'); [['paInFull', '首次完整版'], ['paInLiteA', '回访向左进场 A'], ['paInLiteB', '回访向左进场 B'], ['paInLiteAR', '回访向右进场 A'], ['paInLiteBR', '回访向右进场 B'], ['paReduce', 'reduced-motion 降级']].forEach(([kf, label]) => {
has(css, new RegExp('@keyframes\\s+' + kf + '\\s*\\{'), '定义了 @keyframes ' + kf + '（' + label + '）'); }); const enterKf = (css.match(/@keyframes\s+(?:paIn\w*|paReduce)\s*\{[\s\S]*?\n\}/g) || []).join('\n');
if (!enterKf) bad('没解析到入场 keyframes'); else { const badFn = enterKf.match(/\b(?:translate3d|scale[XYZ]?|rotate|skew|matrix)\b/g);
if (!badFn) ok('入场 keyframes 无 scale / rotate / skew / matrix（首次 Y 轴位移、回访 X 轴顺方向滑入，v1.0.9.83）'); else bad('入场 keyframes 出现禁止变换：' + Array.from(new Set(badFn)).join(' / '));
if (!/\b(?:width|height|margin|padding|top|left|right|bottom|font-size)\s*:/.test(enterKf)) ok('入场 keyframes 不动布局属性（只动 opacity + transform，不触发重排）'); else bad('入场 keyframes 动了布局属性，长列表会掉帧'); }
has(css, /\.pa-first\s+\.st-item\s*\{[^}]*animation:\s*paInFull/, '.pa-first .st-item 用 paInFull'); has(css, /\.pa-lite-a\s+\.st-item\s*\{[^}]*animation:\s*paInLiteA/, '.pa-lite-a .st-item 用 paInLiteA');
has(css, /\.pa-lite-b\s+\.st-item\s*\{[^}]*animation:\s*paInLiteB/, '.pa-lite-b .st-item 用 paInLiteB'); has(css, /\.pa-hold\s+\.st-item\s*\{[^}]*opacity:\s*0/, '.pa-hold .st-item 透明（未就绪不显示）');
has(css, /\.pa-dir-r\.pa-lite-a\s+\.st-item\s*\{[^}]*animation:\s*paInLiteAR/, '.pa-dir-r.pa-lite-a 用 paInLiteAR（向右进场镜像，权重 0-3-0）');
has(css, /\.pa-dir-r\.pa-lite-b\s+\.st-item\s*\{[^}]*animation:\s*paInLiteBR/, '.pa-dir-r.pa-lite-b 用 paInLiteBR（向右进场镜像，权重 0-3-0）');
['pa-first', 'pa-lite-a', 'pa-lite-b'].forEach(sel => { const all = Array.from(css.matchAll(new RegExp('\\.' + sel + '\\s+\\.st-item\\s*\\{([^}]*)\\}', 'g'))).map(m => m[1]);
const base = all.find(b => /animation:/.test(b)); if (base && !/animation-delay/.test(base)) ok('.' + sel + ' 基档无 animation-delay（第 1 块立即开始）'); else bad('.' + sel + ' 基档带了 animation-delay 或找不到基档规则（整段会被整体推迟）'); });
if (anim) { const d = tierDelays(css, 'pa-first'); const step = anim.ST_STEP_MS; const tiers = [];
for (let n = 2; n <= anim.ST_CAP; n++) tiers.push(n); const missing = tiers.filter(n => d[n] === undefined); const wrong = tiers.filter(n => d[n] !== undefined && d[n] !== (n - 1) * step);
const extra = Object.keys(d).map(Number).filter(n => n > anim.ST_CAP); if (!Object.keys(d).length) bad('.pa-first 没有任何档位延迟规则（退化成整体节拍 = 第 ⑤ 版）'); else if (!missing.length && !wrong.length && !extra.length) {
ok('.pa-first 档位错峰 = ' + tiers.map(n => d[n] + 'ms@st-' + n).join(' / ') + '，第 ' + (anim.ST_CAP + 1) + ' 块起封顶'); } else bad('.pa-first 档位错峰不对：实得 ' + JSON.stringify(d) +
'（应 step=' + step + 'ms、覆盖 st-2..st-' + anim.ST_CAP + '、不得有更高档）');
['pa-lite-a', 'pa-lite-b'].forEach(sel => { const dl = tierDelays(css, sel); if (!Object.keys(dl).length) ok('.' + sel + ' 无档位错峰（回访整块顺方向平滑滑入，取代原上下错峰抖动）');
else bad('.' + sel + ' 仍残留档位错峰延迟：' + JSON.stringify(dl) + '（回访应整体平滑滑入）'); }); }
const squiggles = siblingSquiggles(css);
if (!squiggles.length) ok('app.wxss 无通用兄弟选择器 `~`（WXSS 不支持，真机会 fatal 编译失败）');
else bad('app.wxss 出现 `~` 选择器 —— WXSS 编译直接失败、全站样式丢失：' + squiggles.join(' | '));
const bareTier = css.match(/\.(?:pa-first|pa-lite-a|pa-lite-b)\s+\.st-[1-9]\s*\{/g); if (!bareTier) ok('档位规则都绑了 .st-item（权重 0-3-0 压过 animation 简写，不依赖书写顺序）');
else bad('档位规则裸写 .st-N（与基档同权重 0-2-0，简写会重置 animation-delay）：' + bareTier.join(' ')); ['pa-first', 'pa-lite-a', 'pa-lite-b'].forEach(sel => {
has(css, new RegExp('\\.' + sel + '\\s+\\.st-item\\s*\\{[^}]*backwards'), '.' + sel + ' .st-item 带 fill-mode: backwards'); }); const liteA = kfBody(css, 'paInLiteA'), liteB = kfBody(css, 'paInLiteB');
const liteAR = kfBody(css, 'paInLiteAR'), liteBR = kfBody(css, 'paInLiteBR');
if (liteA && liteB && liteA.replace(/\s+/g, '') === liteB.replace(/\s+/g, '')) ok('向左进场两套 lite keyframes 内容一致（只差名字，用来重播）');
else bad('向左进场两套 lite keyframes 内容不一致（回访观感会一重一轻）');
if (liteAR && liteBR && liteAR.replace(/\s+/g, '') === liteBR.replace(/\s+/g, '')) ok('向右进场两套 lite keyframes 内容一致（只差名字，用来重播）');
else bad('向右进场两套 lite keyframes 内容不一致');
const xL = kfXs(css, 'paInLiteA'), xR = kfXs(css, 'paInLiteAR');
if (xL.length && xR.length && xL[0] > 0 && xR[0] === -xL[0]) ok('左右进场镜像对称（+' + xL[0] + 'px 从右滑入 / ' + xR[0] + 'px 从左滑入，v1.0.9.83）');
else bad('左右进场不对称（left=' + JSON.stringify(xL) + ' / right=' + JSON.stringify(xR) + '）'); const liteOpacity = ['paInLiteA', 'paInLiteB'].filter(k => kfHasOpacity(css, k)); if (!liteOpacity.length) ok('⑧ 两套 lite keyframes 无 opacity（回访不淡入，切 Tab 不会整页重新淡入）');
else bad('⑧ 回访 lite keyframes 仍带 opacity：' + liteOpacity.join(' / ') + ' —— 每次切页整页会「白一下」'); if (kfHasOpacity(css, 'paInFull')) ok('⑧ 首次 paInFull 保留淡入（pa-hold 门控 → 首次出现的柔和过渡，只播一次）');
else bad('⑧ 首次 paInFull 丢了淡入 —— 内容会从 pa-hold 的透明「啪」地全显'); if (anim) { const durOf = (sel) => { const m = new RegExp('\\.' + sel + '\\s+\\.st-item\\s*\\{[^}]*animation:\\s*\\w+\\s+\\.?([\\d.]+)s').exec(css);
return m ? Math.round(parseFloat('0.' + String(m[1]).replace(/^0?\./, '')) * 1000) : null; }; const fullDur = durOf('pa-first'); const liteDur = durOf('pa-lite-a');
if (fullDur === anim.FULL_MS) ok('首次单块时长 JS/CSS 一致（' + fullDur + 'ms）'); else bad('首次单块时长不一致：JS ' + anim.FULL_MS + 'ms vs CSS ' + fullDur + 'ms'); if (liteDur === anim.LITE_MS) ok('回访单块时长 JS/CSS 一致（' + liteDur + 'ms）');
else bad('回访单块时长不一致：JS ' + anim.LITE_MS + 'ms vs CSS ' + liteDur + 'ms'); const liteBDur = durOf('pa-lite-b'); if (liteBDur === anim.LITE_MS) ok('pa-lite-b 时长与 a 一致（' + liteBDur + 'ms）');
else bad('pa-lite-b 时长与 a 不一致：' + liteBDur + 'ms'); const yFull = kfYs(css, 'paInFull'); const xLiteL = kfXs(css, 'paInLiteA'); const xLiteR = kfXs(css, 'paInLiteAR'); const maxY = arr => (arr.length ? Math.max.apply(null, arr) : 0);
if (maxY(yFull) === anim.FULL_Y) ok('首次位移 JS/CSS 一致（' + anim.FULL_Y + 'px）'); else bad('首次位移不一致：JS ' + anim.FULL_Y + 'px vs CSS ' + maxY(yFull) + 'px');
if (xLiteL.some(v => v === anim.LITE_X) && xLiteR.some(v => v === -anim.LITE_X)) ok('回访左右水平位移 JS/CSS 一致（±' + anim.LITE_X + 'px）');
else bad('回访水平位移不一致：JS ±' + anim.LITE_X + 'px vs CSS ' + JSON.stringify(xLiteL) + '/' + JSON.stringify(xLiteR)); }
if (/prefers-reduced-motion[\s\S]{0,400}?\.pa-first\s+\.st-item/.test(css)) ok('尊重 prefers-reduced-motion'); else bad('入场动画没有 prefers-reduced-motion 兜底');
const rmBlock = (/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\n\}/.exec(css) || [])[0] || ''; if (rmBlock && /animation:\s*paReduce/.test(rmBlock)) ok('reduced-motion 降级为 paReduce（更轻而非直接关掉）');
else bad('reduced-motion 没有引用 paReduce 做降级'); const rmZero = rmBlock && /\.st-item\.st-2[\s\S]{0,400}?animation-delay:\s*0s/.test(rmBlock); if (rmZero) ok('reduced-motion 显式清零档位延迟（档位权重 0-3-0 更高，不会被简写重置）');
else bad('reduced-motion 没有清零档位延迟 —— 档位规则权重更高，会绕过 .pa-first .st-item 的简写重置'); const rmYs = kfYs(css, 'paReduce'); if (!rmYs.length) ok('reduced-motion 关键帧零位移（只做淡入）');
else bad('reduced-motion 关键帧仍有位移：' + rmYs.join('/') + 'px'); console.log('\n── ④ 范围（只 Tab 页）');
const allPagesTab = require('./lib/mp-paths').allAppPages(read('miniprogram/app.json')); const leaked = []; allPagesTab.forEach(p => { const d = p.split('/')[1]; if (TABS.indexOf(d) >= 0) return;
const f = 'miniprogram/' + p + '.wxml'; if (!fs.existsSync(path.join(ROOT, f))) return;
const t = stripComments(read(f)); if (/\bst-item\b/.test(t)) leaked.push(d); }); if (!leaked.length) ok('二级页都没有加 st-item（navigateTo 自带系统转场，二级页走自己的进场动画）');
else bad('这些非 Tab 页加了 st-item：' + leaked.join(' / ')); console.log('\n── ⑤ 双向自证'); const badSample = '<view class="fab st-item">+</view>'; const badHit = /\bst-item\b/.test(badSample) && /\bfab\b/.test(badSample);
if (badHit) ok('自证：fixed 元素带 st-item 的样本会被判为撞车'); else bad('自证失败：坏样本没被识别'); const goodSample = '<view class="card mt16 st-item">今日课次</view>';
const goodOk = /\bst-item\b/.test(goodSample) && !Array.from(fixed).some(f => new RegExp('\\b' + f + '\\b').test(goodSample)); if (goodOk) ok('自证：普通内容块带 st-item 的样本判为正常（不误报）'); else bad('自证失败：好样本被误判');
const seqOk = tierSeq('<view class="card st-item st-1">a</view><view class="card st-item st-2">b</view>'); if (seqOk.join(',') === '1,2') ok('自证：档位连续样本读出正确序列（' + seqOk.join(',') + '）');
else bad('自证失败：档位序列读取不对（' + seqOk.join(',') + '）'); const seqBad = tierSeq('<view class="card st-item st-1">a</view><view class="card st-item st-3">b</view>');
if (seqBad[1] === 3 && seqBad[1] !== wantTier(1, 4)) ok('自证：档位跳号（st-1 → st-3）会被序列校验抓住'); else bad('自证失败：跳号样本没被识别');
const seqCap = tierSeq('<view class="st-item st-1">a</view><view class="st-item st-2">b</view><view class="st-item st-3">c</view><view class="st-item st-4">d</view><view class="st-item st-4">e</view>');
if (seqCap.join(',') === '1,2,3,4,4' && seqCap.every((v, i) => v === wantTier(i, 4))) ok('自证：第 5 块封顶 st-4 的样本合法（' + seqCap.join(',') + '）'); else bad('自证失败：封顶样本被判错（' + seqCap.join(',') + '）');
const seqNone = tierSeq('<view class="card st-item">a</view>'); if (seqNone.join(',') === '0') ok('自证：完全没标档位的样本会被判为 0（不等于期望的 st-1）'); else bad('自证失败：无档位样本没被识别（' + seqNone.join(',') + '）');
const squiggleSample = '.pa-first .st-item ~ .st-item { animation-delay: 20ms; }';
if (siblingSquiggles(squiggleSample).length === 1) ok('自证：`~` 选择器会被抓住（真机编译 fatal）');
else bad('自证失败：`~` 选择器没被识别');
const plusSample = '.ps-row + .ps-row::before { margin-top: 8rpx; }';
if (siblingSquiggles(plusSample).length === 0) ok('自证：`+` 选择器不误报（项目大量在用且线上正常）');
else bad('自证失败：`+` 被误报为 `~`');
const attrSample = '.a[data-x~="y"] { color: red; }';
if (siblingSquiggles(attrSample).length === 0) ok('自证：属性选择器 `~=` 不误报');
else bad('自证失败：`~=` 被误报为兄弟选择器');
const nestSample = '<block wx:if="{{ok}}"><view class="card st-item"><view class="hero st-item">x</view></view></block>'; const nestAud = auditStructure(nestSample, new Set());
if (nestAud.nested.length === 1 && nestAud.total === 2) ok('自证：st-item 嵌套样本会被抓住（位移会叠成两倍）'); else bad('自证失败：嵌套样本没被识别（nested=' + JSON.stringify(nestAud.nested) + '）');
const fixedInSample = '<block wx:else><view class="card st-item"><view class="fab">+</view></view></block>'; const fixedAud = auditStructure(fixedInSample, new Set(['fab']));
if (fixedAud.fixedInside.length === 1) ok('自证：fixed 待在 st-item 内的样本会被抓住（动画期间会飞走）'); else bad('自证失败：fixed-inside 样本没被识别'); const fixedSibling = '<view class="card st-item">a</view><view class="fab">+</view>';
const sibAud = auditStructure(fixedSibling, new Set(['fab'])); if (!sibAud.fixedInside.length && !sibAud.nested.length) ok('自证：fixed 与 st-item 平级的样本不误报'); else bad('自证失败：平级样本被误报');
const selfCloseSample = '<view class="card st-item">a</view>\n<app-icon size="{{36}}" />\n<view class="fab">+</view>'; const scAud = auditStructure(selfCloseSample, new Set(['fab']));
if (!scAud.selfCloseMismatch.length && !scAud.fixedInside.length && !scAud.nested.length) {
  ok('自证：`<app-icon ... />` 自闭合样本不误报（属性段不吃收尾斜杠）');
} else bad('自证失败：自闭合样本骗过了扫描器（mismatch=' + JSON.stringify(scAud.selfCloseMismatch) + '）'); const slashInAttr = '<view class="card st-item"><image src="/img/a.png" /><view class="x">{{a / b}}</view></view>';
const saAud = auditStructure(slashInAttr, new Set());
if (saAud.total === 1 && !saAud.nested.length) ok('自证：属性值内的 `/` 不影响标签解析（src / 表达式）');
else bad('自证失败：属性值内的 `/` 让解析跑偏（total=' + saAud.total + '）');
const liteWithOp = '@keyframes paInLiteA {\n  from { opacity: 0; transform: translateY(5px); }\n  to { opacity: 1; transform: translateY(0); }\n}';
const litePure = '@keyframes paInLiteB {\n  from { transform: translateY(5px); }\n  to { transform: translateY(0); }\n}'; if (kfHasOpacity(liteWithOp, 'paInLiteA') && !kfHasOpacity(litePure, 'paInLiteB')) {
ok('自证：⑧ 塞回 opacity 会被判红、纯位移样本不误报（反向断言真能区分新旧形态）'); } else bad('自证失败：⑧ 的「回访无淡入」判据区分不出新旧形态'); console.log(''); if (failed) { console.log('❌ 失败 ' + failed + ' 项'); process.exit(1); }
console.log('OK · Tab 页入场动画（首次分块淡入 + 回访无淡入上浮）校验通过');
  }],
  ["check-theme-token-scope", async (fs, path, ROOT, console, process, E) => {
const COMP = path.join(ROOT, 'miniprogram/components'); const APP = path.join(ROOT, 'miniprogram/app.wxss'); let failed = 0;
function check(cond, msg) { console.log((cond ? '  ✓ ' : '  ✗ ') + msg); if (!cond) failed += 1; }
function stripComments(s) { return s.replace(/\/\*[\s\S]*?\*\//g, ''); }
function walkWxss(dir, out) { fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => { const p = path.join(dir, e.name); if (e.isDirectory()) walkWxss(p, out); else if (e.name.endsWith('.wxss')) out.push(p); });
return out; }
function scan(files) { const bad = []; files.forEach((f) => { const body = stripComments(fs.readFileSync(f, 'utf8')); const re = /\.t-(?:dark|light)\b[^{};]*\{/g; const m = body.match(re);
if (m) bad.push({ file: path.relative(ROOT, f).replace(/\\/g, '/'), hit: m.join(' | ') }); }); return bad; }
const FILES = walkWxss(COMP, []); const BAD = scan(FILES); console.log('── ① 组件 wxss 不使用主题类选择器（' + FILES.length + ' 个文件）'); if (BAD.length) { BAD.forEach((b) => console.log('    · ' + b.file + '  →  ' + b.hit)); } else {
console.log('    （无违规）'); }
check(BAD.length === 0, '组件里没有 `.t-dark` / `.t-light` 选择器（跨组件边界不命中 ⇒ 死代码）');
console.log('\n── ② 令牌真源存在（app.wxss 的 .t-light / .t-dark 各一份）'); const app = stripComments(fs.readFileSync(APP, 'utf8'));
function themeBlock(css, sel) { const i = css.indexOf(sel + ' {'); if (i < 0) return ''; const s = css.indexOf('{', i); let d = 0; for (let k = s; k < css.length; k += 1) { if (css[k] === '{') d += 1;
else if (css[k] === '}') { d -= 1; if (!d) return css.slice(s + 1, k); }
}
return ''; }
const LIGHT = themeBlock(app, '.t-light'); const DARK = themeBlock(app, '.t-dark'); const TOKENS = ['--nav-edge-fill', '--nav-edge-top', '--nav-edge-bottom', '--nav-line', '--nav-solid',
'--tilt-ring', '--float-shadow-color']; TOKENS.forEach((t) => { check(new RegExp('\\' + t + '\\s*:').test(LIGHT), '浅色定义了 ' + t); check(new RegExp('\\' + t + '\\s*:').test(DARK), '深色覆盖了 ' + t); });
console.log('\n── ③ 变异自证（把死规则塞回去 / 令牌缺失，探针必须翻红）'); const MUT = [ {
    name: 'nav-bar wxss 又写回 `.t-dark .nav-edge`（深色状态栏又露白条）',
apply: () => [{ path: path.join(COMP, 'nav-bar/index.wxss'), text: '.t-dark .nav-edge { background: none; }\n'
}]
}, {
    name: 'radial-menu wxss 又写回 `.t-dark .rm-btn`（深色按钮又用浅色玻璃）',
apply: () => [{ path: path.join(COMP, 'radial-menu/index.wxss'), text: '.t-dark .rm-btn { background: #000; }\n'
}]
}, { name: '注释里提到 .t-dark 不算违规（防止用「删注释」绕过）', apply: () => [{ path: path.join(COMP, 'tilt-card/index.wxss'), text: '/* 说明：不要写 .t-dark .tg-surface { … } */\n'
}], expect: 'clean'
}
]; MUT.forEach((mu) => { const additions = mu.apply(); const fake = FILES.map((f) => { const add = additions.find((a) => a.path === f);
const text = add ? fs.readFileSync(f, 'utf8') + '\n' + add.text : fs.readFileSync(f, 'utf8'); return { path: f, text }; }); const bad = fake.filter((f) => /\.t-(?:dark|light)\b[^{};]*\{/.test(stripComments(f.text)));
if (mu.expect === 'clean') { check(bad.length === 0, '变异不被误判：' + mu.name); } else { check(bad.length > 0, '变异被抓：' + mu.name); }
}); console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 主题令牌作用域检查全部通过')); process.exit(failed ? 1 : 0);
  }],
  ["check-wxml-expr-depth", async (fs, path, ROOT, console, process, E) => {
const MINI = path.join(ROOT, 'miniprogram'); let pass = 0, fail = 0;
function check(label, cond, extra) { if (cond) { pass++; console.log('  PASS  ' + label); }
else { fail++; console.log('  FAIL  ' + label, extra === undefined ? '' : JSON.stringify(extra)); }
}
function collectWxml(dir, out) { fs.readdirSync(dir).forEach(f => { const p = path.join(dir, f); const st = fs.statSync(p); if (st.isDirectory()) { if (f === 'node_modules' || f === '.workbuddy') return;
collectWxml(p, out); } else if (f.endsWith('.wxml')) out.push(p); }); return out; }
function ternDepth(s) { const stack = []; let paren = 0; let max = 0; let inStr = null; for (let i = 0; i < s.length; i++) { const c = s[i]; if (inStr) { if (c === inStr) inStr = null; continue; }
if (c === "'" || c === '"') { inStr = c; continue; }
if (c === '(') { stack.push(1); paren++; continue; }
if (c === ')') { paren = stack.length ? stack.pop() - 1 : 0; continue; }
if (c === '?') { if (paren + 1 > max) max = paren + 1; }
}
return max; }
function judgeLine(line, maxDepth) { const hits = []; const re = /\{\{([\s\S]*?)\}\}/g; let m; while ((m = re.exec(line))) { const expr = m[1]; const d = ternDepth(expr);
if (d > maxDepth) hits.push({ expr: expr.trim().slice(0, 90), depth: d }); }
return hits; }
const MAX_DEPTH = 3; const files = collectWxml(MINI, []); console.log('【A】扫源码：嵌套三元不得超过 ' + MAX_DEPTH + ' 层'); let total = 0; files.forEach(f => { fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
const hits = judgeLine(line, MAX_DEPTH); if (hits.length) { total += hits.length; const rel = path.relative(ROOT, f).replace(/\\/g, '/');
console.log('  FAIL  ' + rel + ' L' + (i + 1) + ' depth=' + hits.map(h => h.depth).join(',')
+ ' | ' + hits[0].expr); }
}); }); check('A1 全仓无超过 ' + MAX_DEPTH + ' 层的嵌套三元', total === 0, total + ' 处超限'); console.log('\n【B】变异自证（内存副本，不写盘）');
const realBad = "{{shiftMode === 'date' ? '日期间调课' : (shiftMode === 'week' ? '单周次调课' : (shiftMode === 'multi' ? '批量周次调课' : (shiftMode === 'batch' ? '批量课程调课' : 'AI 智能调课'))))}}";
check('B1 变异（项目真实 4 层表达式）必须判死', judgeLine(realBad, MAX_DEPTH).length === 1, JSON.stringify(judgeLine(realBad, MAX_DEPTH))); check('B1b 前置检查：真实表达式层数确为 4', ternDepth(realBad.slice(2, -2)) === 4,
ternDepth(realBad.slice(2, -2))); const realOk3 = "{{paReady ? (animSeq === 0 ? 'pa-first' : (animSeq === 1 ? 'pa-lite-a' : 'pa-lite-b')) : 'pa-hold'}}";
check('B2 项目真实 3 层表达式不得误报', judgeLine(realOk3, MAX_DEPTH).length === 0, '算出 ' + ternDepth(realOk3.slice(2, -2))); check('B3 右结合压平成 1 层要能识破：a ? 1 : (b ? 2 : (c ? 3 : (d ? 4 : 5))) = 4 层',
ternDepth("a === 1 ? 'x' : (b === 2 ? 'y' : (c === 3 ? 'z' : (d === 4 ? 'w' : 'v')))") === 4); check('B4 括号内单三元 = 2 层', ternDepth("(a ? '1' : '2')") === 2); check('B5 平铺三元 = 1 层', ternDepth("a ? '1' : '2'") === 1);
const realStr = "{{shiftMode === 'batch' ? '改的是课程本身的时段，周次保留 —— 对每一周都生效' : '只改上课的星期与节次'}}"; check('B6 字符串字面量里的标点不计入层数', judgeLine(realStr, MAX_DEPTH).length === 0, '算出 ' + ternDepth(realStr.slice(2, -2)));
const realOr = "{{(detailShow || formShow || weekPickerShow || shiftMenuShow || shiftShow || calShow) ? 'overflow:hidden' : ''}}"; check('B7 长 || 串联表达式不误报', judgeLine(realOr, MAX_DEPTH).length === 0,
'算出 ' + ternDepth(realOr.slice(2, -2))); const two = "{{a ? '1' : '2'}} x {{p === 1 ? 'y' : (q === 2 ? 'z' : (r === 3 ? 'w' : (s === 4 ? 'q' : 'r'))))}}"; check('B8 同行多表达式只报超限那个', judgeLine(two, MAX_DEPTH).length === 1,
judgeLine(two, MAX_DEPTH).length); console.log(); if (fail) { console.log('❌ 失败 ' + fail + ' 项 / 共 ' + (pass + fail)); process.exitCode = 1; } else { console.log('全部通过 ✅（' + pass + ' 项）'); }
  }],
  ["check-wxml", async (fs, path, ROOT, console, process, E) => {
const R = path.join(ROOT, 'miniprogram'); const VOID = new Set(['image', 'input', 'icon', 'import', 'include', 'open-data', 'web-view']);
function methodsOf(js) { const s = fs.readFileSync(js, 'utf8'); const names = new Set(); let m; const re = /^\s{2}(?:async\s+)?([A-Za-z_$][\w$]*)\s*\(/gm; while ((m = re.exec(s))) names.add(m[1]);
const re2 = /^\s{4}(?:async\s+)?([A-Za-z_$][\w$]*)\s*\(/gm; while ((m = re2.exec(s))) names.add(m[1]); return names; }
const problems = [];
function checkDir(dir) { const wxml = path.join(dir, 'index.wxml'); const js = path.join(dir, 'index.js'); if (!fs.existsSync(wxml)) return; const t = fs.readFileSync(wxml, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
const methods = fs.existsSync(js) ? methodsOf(js) : new Set(); let m; const reEvt = /(?:bind|catch|capture-bind|capture-catch):?([a-zA-Z:]+)\s*=\s*"([A-Za-z_$][\w$]*)"/g; while ((m = reEvt.exec(t))) {
const handler = m[2]; if (/^(true|false)$/.test(handler)) continue;
    if (!methods.has(handler)) problems.push(`${wxml}: 事件 ${m[1]}="${handler}" 未定义`);
}
const reBoth = /<([a-zA-Z-]+)\b[^>]*\bwx:for\b[^>]*\bwx:if\b[^>]*>/g; while ((m = reBoth.exec(t))) {
    if (!/<block/.test(m[0])) problems.push(`${wxml}: <${m[1]}> 同时存在 wx:for 与 wx:if`);
}
const reBoth2 = /<([a-zA-Z-]+)\b[^>]*\bwx:if\b[^>]*\bwx:for\b[^>]*>/g; while ((m = reBoth2.exec(t))) {
    if (!/<block/.test(m[0])) problems.push(`${wxml}: <${m[1]}> 同时存在 wx:if 与 wx:for`);
}
const stack = []; const reTag = /<\/?([a-zA-Z][\w-]*)([^>]*?)(\/?)>/g; let r; while ((r = reTag.exec(t))) { const raw = r[0]; const tag = r[1]; const closing = raw.startsWith('</');
const selfClose = r[3] === '/' || VOID.has(tag); if (closing) { if (stack[stack.length - 1] !== tag) {
        problems.push(`${wxml}: 标签失配，期望 </${stack[stack.length - 1] || '空'}> 实际 </${tag}>`);
} else stack.pop(); } else if (!selfClose) { stack.push(tag); }
}
  if (stack.length) problems.push(`${wxml}: 未闭合标签 ${stack.join(',')}`);
}
function walkWxml(dir, out) { if (!fs.existsSync(dir)) return out; fs.readdirSync(dir).forEach((n) => { const p = path.join(dir, n); const st = fs.statSync(p); if (st.isDirectory()) walkWxml(p, out);
else if (n.endsWith('.wxml')) out.push(p); }); return out; }
function checkExprCalls(file, raw, sink) { const out = sink || problems; const t = raw.replace(/<!--[\s\S]*?-->/g, ''); const re = /\{\{([\s\S]*?)\}\}/g; let m; while ((m = re.exec(t))) { const expr = m[1];
const call = /[A-Za-z_$][\w$]*\s*\(/.exec(expr); if (!call) continue; const line = t.slice(0, m.index).split('\n').length; out.push(
      `${file.replace(/\\/g, '/')}:${line}: WXML 表达式不支持方法调用 → "{{${expr.trim()}}}"` +
      `（含 ${call[0].trim()}，运行期静默失效）→ 请在 JS 里算好查表对象再绑`
); }
}
function checkWxKeyAttr(file, raw, sink) { const out = sink || problems; const t = String(raw).replace(/<!--[\s\S]*?-->/g, ''); const re = /wx:key\s*=\s*"([^"]*)"/g; let m; while ((m = re.exec(t))) {
if (!/\{\{/.test(m[1])) continue; const line = t.slice(0, m.index).split('\n').length; out.push(
      `${file.replace(/\\/g, '/')}:${line}: wx:key 不得写表达式 → wx:key="${m[1]}"`
      + `（wx:key 只接受**属性名**，框架内部做 item[key]；写表达式会让渲染层报`
      + ` missing ) after argument list / FLOW_INITIAL_CREATION 框架内部错误）`
      + ` ⇒ 请在 JS 里算好唯一字段（前缀区分 id 空间）再绑 wx:key="key"`
); }
}
function checkBranchAttrs(file, raw, sink) { const out = sink || problems; const t = String(raw).replace(/<!--[\s\S]*?-->/g, ''); const reTag = /<([a-zA-Z][\w-]*)\b([^>]*)>/g; let m; while ((m = reTag.exec(t))) {
const attrs = m[2]; const line = t.slice(0, m.index).split('\n').length; const elifM = /wx:elif\s*=\s*"([^"]*)"/.exec(attrs); const bareElif = /\bwx:elif\b/.test(attrs) && !elifM;
if (bareElif || (elifM && !elifM[1].trim())) {
      out.push(`${file.replace(/\\/g, '/')}:${line}: wx:elif 必须带条件表达式（如 wx:elif="{{x}}"），`
        + `无条件「否则」用 wx:else；缺值会被真机编译器拒绝（value not set）⇒ 无头上传直接失败`);
}
if (/wx:else\s*=/.test(attrs)) {
      out.push(`${file.replace(/\\/g, '/')}:${line}: wx:else 不得带值，写 wx:else="…" 属非法属性`);
}
}
}
function checkCommentNest(file, raw, sink) { const out = sink || problems; const t = String(raw).replace(/\r\n/g, '\n'); const marks = []; let i = 0; while (i < t.length) { const o = t.indexOf('<!--', i);
const c = t.indexOf('-->', i); if (o < 0 && c < 0) break; if (o >= 0 && (c < 0 || o < c)) { marks.push({ k: 'O', at: o }); i = o + 4; } else { marks.push({ k: 'C', at: c }); i = c + 3; }
}
for (let k = 1; k < marks.length; k++) { if (marks[k].k === marks[k - 1].k) { const line = t.slice(0, marks[k].at).split('\n').length; out.push(
        `${file.replace(/\\/g, '/')}:${line}: 注释**提前闭合**（连续两个结束标记）`
        + ` ⇒ 注释体内写了结束标记，真机直接编译失败（报错位置会落在后面某行的普通标签上）`
        + ` ⇒ 提到结束标记时请用中文说法代替符号本身`
); return; }
}
}
['pages', 'components', 'custom-tab-bar'].forEach((base) => { const b = path.join(R, base); if (!fs.existsSync(b)) return; fs.readdirSync(b).forEach((n) => { const p = path.join(b, n);
if (fs.statSync(p).isDirectory()) checkDir(p); }); }); const allWxml = []; ['pages', 'components', 'custom-tab-bar'].forEach((base) => walkWxml(path.join(R, base), allWxml));
allWxml.forEach((f) => checkExprCalls(f, fs.readFileSync(f, 'utf8'))); allWxml.forEach((f) => checkCommentNest(f, fs.readFileSync(f, 'utf8'))); allWxml.forEach((f) => checkWxKeyAttr(f, fs.readFileSync(f, 'utf8')));
allWxml.forEach((f) => checkBranchAttrs(f, fs.readFileSync(f, 'utf8'))); { const bad = [];
  checkExprCalls('__selfcheck__.wxml', `<view class="{{ a.indexOf(b) >= 0 ? 'on' : '' }}">x</view>`, bad);
  if (!bad.length) problems.push('check-wxml 自证失败：`arr.indexOf(x)` 这类方法调用没被抓到');
const good = [];
  checkExprCalls('__selfcheck__.wxml', `<view class="{{ picked[item.id] ? 'on' : '' }}">{{ item.name }}</view>`, good);
if (good.length) problems.push('check-wxml 自证失败：合法属性访问被误报 → ' + good[0]); const badNest = []; checkCommentNest('__selfcheck__.wxml', '<!-- 说明：注释用 <!-- --> 这种成对写法 -->' + '\n<view>x</view>', badNest);
if (!badNest.length) problems.push('check-wxml 自证失败：注释提前闭合没被抓到（本轮真机编译失败就是它）'); const goodNest = []; checkCommentNest('__selfcheck__.wxml',
    `<!-- 直接写 wx:if="{{show}}" + {{show?'in':''}} 会瞬间打开 -->\n<view>x</view>`, goodNest);
if (goodNest.length) problems.push('check-wxml 自证失败：注释内含插值被误报 → ' + goodNest[0]); const goodNest2 = []; checkCommentNest('__selfcheck__.wxml', '<!-- 一 -->\n<view>x</view>\n<!-- 二 -->\n<view>y</view>', goodNest2);
if (goodNest2.length) problems.push('check-wxml 自证失败：正常多注释被误报 → ' + goodNest2[0]); const badKey = []; checkWxKeyAttr('__selfcheck__.wxml',
    `<view wx:for="{{sessions}}" wx:key="{{item.isPersonal ? 'pid' : 'sessionId'}}">x</view>`, badKey);
if (!badKey.length) problems.push('check-wxml 自证失败：wx:key 里的表达式没被抓到（本轮渲染层 SyntaxError 就是它）'); const badKey2 = []; checkWxKeyAttr('__selfcheck__.wxml',
    `<view wx:for="{{list}}" wx:key="{{item.id}}">x</view>`, badKey2);
if (!badKey2.length) problems.push('check-wxml 自证失败：wx:key="{item.id}" 这种简写也没被抓到'); const goodKey = []; checkWxKeyAttr('__selfcheck__.wxml',
    `<view wx:for="{{sessions}}" wx:key="key">x</view>`
    + `<view wx:for="{{list}}" wx:key="*this">y</view>`
    + `<view wx:for="{{list}}" wx:key="id">z</view>`, goodKey);
if (goodKey.length) problems.push('check-wxml 自证失败：裸属性名 wx:key 被误报 → ' + goodKey[0]); const goodKeyComment = []; checkWxKeyAttr('__selfcheck__.wxml',
    `<!-- 口径：wx:key="{{item.a ? 'x' : 'y'}}" 这种写法已废弃 -->\n<view wx:key="key">x</view>`, goodKeyComment);
if (goodKeyComment.length) problems.push('check-wxml 自证失败：注释里的 wx:key 被误报 → ' + goodKeyComment[0]); const badElif = []; checkBranchAttrs('__selfcheck__.wxml',
    `<view wx:if="{{isCurrent}}">本周</view>\n<view wx:elif class="ws-back">回本周</view>`, badElif);
if (!badElif.length) problems.push('check-wxml 自证失败：wx:elif 缺条件值没被抓到（本轮上传失败就是它）'); const badElse = [];
  checkBranchAttrs('__selfcheck__.wxml', `<view wx:else="1">x</view>`, badElse);
if (!badElse.length) problems.push('check-wxml 自证失败：wx:else 带值没被抓到'); const goodBranch = []; checkBranchAttrs('__selfcheck__.wxml',
    `<view wx:if="{{isCurrent}}"><text>本周</text></view>\n<view wx:else class="ws-back">回本周</view>`
    + `\n<view wx:elif="{{other}}">其他</view>`, goodBranch);
if (goodBranch.length) problems.push('check-wxml 自证失败：合法 wx:if/wx:else/wx:elif 被误报 → ' + goodBranch[0]); const goodBranchComment = []; checkBranchAttrs('__selfcheck__.wxml',
    `<!-- 注意 wx:elif 缺值会被真机拒绝，要用 wx:else -->\n<view wx:else>x</view>`, goodBranchComment);
if (goodBranchComment.length) problems.push('check-wxml 自证失败：注释里的 wx:elif 被误报 → ' + goodBranchComment[0]); }
const appJsonPath = path.join(R, 'app.json'); if (fs.existsSync(appJsonPath)) { const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
const tabPaths = new Set(((appJson.tabBar && appJson.tabBar.list) || []).map(x => x.pagePath)); require('./lib/mp-paths').allAppPages(appJson).forEach((p) => { if (tabPaths.has(p)) return; const pj = path.join(R, p + '.json');
if (fs.existsSync(pj)) { try { if (JSON.parse(fs.readFileSync(pj, 'utf8')).navigationStyle === 'default') return; } catch (e) {   }
}
const wxml = path.join(R, p + '.wxml'); if (!fs.existsSync(wxml)) return; const t = fs.readFileSync(wxml, 'utf8'); if (!/show-back\s*=\s*"\{\{\s*true\s*\}\}"/.test(t)) {
      problems.push(`${p}.wxml: 非 Tab 二级页缺少返回键（需 <nav-bar show-back="{{true}}" …>，或页面 json 声明 navigationStyle=default 用原生导航栏）`);
}
}); }
if (!problems.length) console.log('OK · WXML 事件与结构校验通过'); else { problems.forEach((p) => console.log('X ' + p)); process.exitCode = 1; }
  }],
];
runSuite('check-suite-dark-ui', RULES);
