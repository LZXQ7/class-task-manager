#!/usr/bin/env node
/**
 * 2026-12-06 两项新内容防回归门禁
 * ============================================================
 * 方案二（首页 Hero 下次值日预告与直达）：
 *   ① duty.today 的 myNextDuty 必须 SQL 层 JOIN schedule_publish 且 status='PUBLISHED'、
 *      class_date > tomorrow、d.status <> 'SWAPPED_OUT' —— 草稿绝不泄露；
 *      未来演讲同样 JOIN speech_publish 且 PUBLISHED、日期 > 明天。
 *   ② 前端 heroDuty = myDuty || tomorrowDuty || nextDuty 是唯一展示对象；
 *      onHero 从它取 id，同伴与「查看详情 ›」统一从它渲染（明日/下次可点开详情换班）。
 *   ③ nextDutyText 纯函数按东八区墙钟算日期/星期/距今天数，跨零点不漂移；
 *      plain + next 柔和态只走主题令牌；homeSnap 冷启动缓存向后兼容且写入新字段。
 *
 * 方案三（通知搜索 + 仅看未读）：
 *   ④ 搜索栏与「仅未读」开关是导航 chrome，常驻于 loading/failed/空结果之外；
 *   ⑤ _visible(filterKey, onlyUnread, keyword) 三值全显式：按标题/正文/发布人
 *      大小写不敏感模糊匹配，仅未读排除已读但暂留 _readKeep 中的刚读项；
 *   ⑥ 切分类/开关/关键词/刷新统一经 _applyFilter 清暂留、重置堆叠、收起左滑项；
 *      _markRead 就地打补丁防跳闪；_syncCounts 仍认全量 _all，不变量守恒。
 *
 * 判据 = 静态锁实现结构 + 抽生产函数真跑 + 变异自证（改坏任一关键处必须翻红）。
 * 用法：node scripts/check-next-duty-notice.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const F = {
  dutyCloud: 'cloudfunctions/duty/index.js',
  homeJs: 'miniprogram/pages/home/index.js',
  homeWxml: 'miniprogram/pages/home/index.wxml',
  homeWxss: 'miniprogram/pages/home/index.wxss',
  noticeJs: 'miniprogram/pkg-affairs/notice/index.js',
  noticeWxml: 'miniprogram/pkg-affairs/notice/index.wxml',
  noticeWxss: 'miniprogram/pkg-affairs/notice/index.wxss'
};
const SRC = {};
Object.keys(F).forEach((k) => { SRC[k] = read(F[k]); });
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
const stripXml = (s) => s.replace(/<!--[\s\S]*?-->/g, '');

let pass = 0, fail = 0;
const failed = [];
function check(name, cond, extra) {
  if (cond) { pass += 1; console.log('  ✓ ' + name); }
  else { fail += 1; failed.push(name); console.log('  ✗ ' + name + (extra === undefined ? '' : '  => ' + extra)); }
}
/** 按方法名抽 Page({...}) 里的方法体，原样 new Function（不重写逻辑） */
function method(name, src) {
  const re = new RegExp('\\n  ' + name + '\\(([^)]*)\\)\\s*\\{([\\s\\S]*?)\\n  \\},');
  const m = src.match(re);
  if (!m) throw new Error('method not found: ' + name);
  return { params: m[1].trim(), fn: new Function(m[1], m[2]) };
}
// nextDutyText 里用到模块级 WEEK_CN，抽段真跑时注入（与生产同值）
global.WEEK_CN = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
// 1.0.9.67：通知发布人姓名拼音首字母命中复用 member-search 单一真源，抽段真跑时注入。
global.ms = require(path.join(ROOT, 'miniprogram/utils/member-search.js'));
function topFn(name, src) {
  const re = new RegExp('\\nfunction ' + name + '\\(([^)]*)\\) \\{([\\s\\S]*?)\\n\\}');
  const m = src.match(re);
  if (!m) throw new Error('top function not found: ' + name);
  return new Function(m[1], m[2]);
}

/* ================= ① 方案二：后端草稿硬锁 ================= */
console.log('\n── ① 方案二后端：未发布排班/演讲绝不泄露');
const duty = stripJs(SRC.dutyCloud);
check('①.1 myNextDuty JOIN schedule_publish 且硬锁 PUBLISHED',
  /JOIN schedule_publish sp ON sp\.class_id = d\.class_id AND sp\.week = d\.week AND sp\.status = 'PUBLISHED'/.test(duty));
check('①.2 未来值日严格晚于明天且排除已换出/请假',
  /d\.class_date > \?/.test(duty) && /d\.status NOT IN \('SWAPPED_OUT', 'LEAVE'\)/.test(duty));
check('①.3 未来值日只取最近 1 条（ORDER BY 日期/节次 + LIMIT 1）',
  /ORDER BY d\.class_date, s\.period LIMIT 1/.test(duty));
check('①.4 未来演讲 JOIN speech_publish 且硬锁 PUBLISHED、不早于明天',
  /JOIN speech_publish pu ON pu\.class_id = sp\.class_id AND pu\.week = sp\.week AND pu\.status = 'PUBLISHED'/.test(duty)
  && /sp\.class_date > \?/.test(duty));
check('①.5 myNextDuty 复用 dutySlotOf / effectiveStatus / peers（同源口径 M1）',
  (duty.match(/week\.dutySlotOf\(/g) || []).length >= 3 && /week\.effectiveStatus\(d, periods\)/.test(duty)
  && (duty.match(/d\.status != 'SWAPPED_OUT'/g) || []).length >= 2);
check('①.6 两处新字段都进 duty.today 返回体',
  /myTomorrowDuty,\s*myNextDuty,\s*mySpeech,/.test(SRC.dutyCloud));

/* ================= ② 方案二：前端 Hero 唯一展示对象 ================= */
console.log('\n── ② 方案二前端：heroDuty 单点 + 明日/下次可点直达');
const homeJs = stripJs(SRC.homeJs);
const homeWxml = stripXml(SRC.homeWxml);
check('②.1 heroDuty = myDuty || tomorrowDuty || nextDuty 四段承接',
  /const heroDuty = myDuty \|\| tomorrowDuty \|\| nextDuty;/.test(homeJs));
check('②.2 onHero 从 heroDuty 取 id（不再只认 myDuty）',
  /onHero\(\) \{[\s\S]{0,260}?const d = this\.data\.heroDuty \|\| this\.data\.myDuty/.test(homeJs));
check('②.3 wxml 按 heroDuty 渲染，同伴与「查看详情 ›」不再只认 myDuty',
  /wx:if="\{\{heroDuty\}\}"/.test(homeWxml) && /heroDuty\.peers/.test(homeWxml)
  && /class="hero-more"/.test(homeWxml));
check('②.4 未来预告走 plain + next 柔和态，字色走主题令牌',
  /cls: \(hero\.cls \|\| 'plain'\) \+ ' next'/.test(homeJs)
  && /\.hero\.next \.hero-sub/.test(SRC.homeWxss)
  && /var\(--text-1, #1D2129\)/.test(homeJs) && /var\(--text-2, #4E5969\)/.test(homeJs));
check('②.5 homeSnap 向后兼容：旧快照派生 heroDuty 且写入新字段',
  /if \(!v\.heroDuty\) v\.heroDuty = v\.myDuty \|\| v\.tomorrowDuty \|\| v\.nextDuty/.test(SRC.homeJs)
  && /nextDuty: patch\.nextDuty, heroDuty: patch\.heroDuty, heroNext: patch\.heroNext/.test(SRC.homeJs));
check('②.6 换班后刷新链仍在（duty-sheet changed → load(true)）',
  /bind:changed="onSheetChanged"/.test(SRC.homeWxml) && /onSheetChanged\(\) \{ this\.load\(true\); \}/.test(SRC.homeJs));
check('②.7 辅导员视角 Hero 仍隐藏',
  /<tilt-card wx:if="\{\{!isCounselor\}\}">/.test(SRC.homeWxml)
  && /class="hero \{\{hero \? hero\.cls/.test(SRC.homeWxml));

/* nextDutyText 真跑：东八区日期/星期/天数 */
console.log('\n── ③ 方案二：nextDutyText 东八区纯函数真跑');
const nextDutyText = topFn('nextDutyText', SRC.homeJs);
const nt = nextDutyText('2026-12-06', '2026-12-10');
check('③.1 日期/星期/距今天数正确（12月10日 · 星期四 · 4天后）',
  nt && nt.dateText === '12月10日' && nt.weekText === '星期四' && nt.daysText === '4天后' && nt.days === 4,
  JSON.stringify(nt));
check('③.2 非法日期返回空对象（不抛错）',
  JSON.stringify(nextDutyText('2026-12-06', 'bad')) === '{}');
check('③.3 今天/过去天数不产生负数文案',
  nextDutyText('2026-12-06', '2026-12-06').daysText === '今天'
  && nextDutyText('2026-12-06', '2026-12-01').daysText === '');

/* ================= ④ 方案三：常驻筛选 chrome ================= */
console.log('\n── ④ 方案三：搜索栏与仅未读开关常驻');
const noticeWxml = stripXml(SRC.noticeWxml);
const iBar = noticeWxml.indexOf('class="nt-searchbar"');
const iSkeleton = noticeWxml.indexOf('<skeleton');
const iEmpty = noticeWxml.indexOf('<empty-state');
const iElse = noticeWxml.indexOf('<block wx:else>');
const tag = noticeWxml.match(/<view([^>]*?)class="nt-searchbar"/);
check('④.1 搜索行位于骨架/空态/列表块之前且无 wx:if',
  iBar > 0 && iSkeleton > iBar && iEmpty > iBar && (iElse < 0 || iElse > iBar)
  && !!tag && !/\bwx:if\b/.test(tag[1]), JSON.stringify({ iBar, iSkeleton, iEmpty, iElse }));
check('④.2 输入框/清空/仅未读三个入口接线齐全',
  /bindinput="onKeyword"/.test(noticeWxml) && /bindtap="onClearKeyword"/.test(noticeWxml)
  && /bindtap="onToggleOnlyUnread"/.test(noticeWxml)
  && /class="nt-unread-toggle \{\{onlyUnread \? 'on' : ''\}\}"/.test(noticeWxml));
check('④.3 空态文案在 JS 算好（不写深层嵌套三元）',
  /emptyTitle/.test(noticeWxml) && /emptyDesc/.test(noticeWxml)
  && /function emptyTextOf\(/.test(SRC.noticeJs));
check('④.4 样式走主题令牌（搜索框/开关无写死浅底深字）',
  /\.nt-searchbar\s*\{/.test(SRC.noticeWxss) && /\.nt-unread-toggle\.on\s*\{/.test(SRC.noticeWxss)
  && /var\(--brand/.test(SRC.noticeWxss) && /var\(--bg-fill/.test(SRC.noticeWxss));

/* ================= ⑤ 方案三：_visible 真跑 ================= */
console.log('\n── ⑤ 方案三：_visible 三值显式 + 搜索/仅未读真跑');
const FIX = [
  { id: 1, kind: 'shift', titleText: '课表已调整', content: '本周三的课调了', publisherName: '学习委员', acked: false },
  { id: 2, kind: 'fee', titleText: '班费消费明细', content: '买了粉笔', publisherName: '生活委员', acked: true },
  { id: 3, kind: 'leave', titleText: '请假通过', content: '公假', publisherName: '班长', acked: false },
  { id: 4, kind: 'notice', titleText: '班级通知', content: '周会 EARLY', publisherName: '学习委员', acked: false }
];
function replayVisible(src, fixtures) {
  const vis = method('_visible', src);
  // 生产 isUnreadForMe 是模块级纯函数；抽段真跑时注入到全局（与 withSwipe/emptyTextOf 同款）
  global.isUnreadForMe = topFn('isUnreadForMe', src);
  const ctx = {
    data: { activeFilter: 'all', onlyUnread: false, keyword: '' },
    _all: (fixtures || FIX).map(x => Object.assign({}, x)),
    _readKeep: {}
  };
  const call = (f, ou, kw) => vis.fn.apply(ctx, [f, ou, kw]).map(x => x.id).join(',');
  return { ctx, call };
}
const RV = replayVisible(SRC.noticeJs);
check('⑤.1 仅未读只留未读（id 2 已读被排除）',
  RV.call('all', true, '') === '1,3,4', RV.call('all', true, ''));
check('⑤.2 关键词对标题/正文/发布人大小写不敏感模糊匹配',
  RV.call('all', false, 'early') === '4' && RV.call('all', false, '学习委员') === '1,4'
  && RV.call('all', false, '粉笔') === '2', RV.call('all', false, 'early'));
check('⑤.3 分类与搜索/仅未读可组合',
  RV.call('shift', false, '学习委员') === '1' && RV.call('notice', true, '') === '4');
check('⑤.4 刚读暂留名单可保住已读项（防跳闪）',
  (RV.ctx._readKeep[2] = 1, RV.call('all', true, '') === '1,2,3,4'), RV.call('all', true, ''));
check('⑤.5 空关键词回落为「不过滤」', RV.call('all', false, '   ') === '1,2,3,4');

/* 2026-12-07 M1：仅未读列表与筛选计数同源——自己发布 / forMe=false 不得混入 */
const FIX_UNREAD = FIX.concat([
  { id: 5, kind: 'notice', titleText: '我发布的通知', content: '我自己发的', publisherName: '我', acked: false, isPublisher: true },
  { id: 6, kind: 'notice', titleText: '发给别人的', content: '不是给我的', publisherName: '班长', acked: false, forMe: false }
]);
const RVU = replayVisible(SRC.noticeJs, FIX_UNREAD);
check('⑤.6 仅未读：自己发布 / forMe=false 不出现（与计数同源 M1）',
  RVU.call('all', true, '') === '1,3,4', RVU.call('all', true, ''));
check('⑤.7 非仅未读时两者仍可见（过滤只作用于未读视图）',
  RVU.call('all', false, '') === '1,2,3,4,5,6', RVU.call('all', false, ''));

/* ================= ⑥ 方案三：不变量守恒 ================= */
console.log('\n── ⑥ 方案三：不变量守恒 + 统一落点');
const noticeJs = stripJs(SRC.noticeJs);
check('⑥.1 _visible 三值全显式，写路径无空参调用',
  method('_visible', SRC.noticeJs).params.split(',').length >= 3
  && /this\._visible\(f, ou, kw\)/.test(noticeJs)
  && !/this\._visible\(\s*\)/.test(noticeJs));
check('⑥.2 _applyFilter 清暂留 + 重置 _passed + withSwipe 收起左滑项',
  /_applyFilter\(f, ou, kw\) \{[\s\S]{0,200}?this\._passed = 0;[\s\S]{0,120}?this\._readKeep = \{\};/.test(noticeJs)
  && /const visible = this\._visible\(f, ou, kw\);/.test(noticeJs)
  && /const rows = withSwipe\(visible\);/.test(noticeJs)
  && /list: rows,/.test(noticeJs));
check('⑥.3 _markRead 在仅未读态记暂留、就地打补丁不重建数组',
  /if \(this\.data\.onlyUnread\) \{[\s\S]{0,120}?this\._readKeep\[id\] = 1;/.test(noticeJs)
  && /this\.setData\(\{ list: \(this\.data\.list \|\| \[\]\)\.map\(patchOne\) \}\)/.test(noticeJs));
check('⑥.4 未读计数仍认全量 _all（搜索/仅未读不改变角标）',
  /_syncCounts\(\) \{[\s\S]{0,300}?\(this\._all \|\| \[\]\)\.forEach/.test(SRC.noticeJs)
  && /unreadCount: counts\.all/.test(SRC.noticeJs));
check('⑥.5 一键已读仍跳过 needAck / resyncKind',
  /!x\.resyncKind && !x\.needAck/.test(noticeJs));
check('⑥.6 刷新/一键已读显式收敛暂留名单',
  (noticeJs.match(/this\._readKeep = \{\};/g) || []).length >= 3);
check('⑥.7 搜索输入防抖 + 清空取消在途防抖',
  /onKeyword\(e\) \{/.test(SRC.noticeJs) && /setTimeout\(\(\) => \{[\s\S]{0,120}?_applyFilter/.test(noticeJs)
  && /onClearKeyword\(\) \{[\s\S]{0,80}?clearTimeout\(this\._kwTimer\)/.test(SRC.noticeJs));
check('⑥.8 防抖在销毁/显式筛选/整批重拉/一键已读四处清理（消除竞态与销毁后回调）',
  /onUnload\(\) \{[\s\S]{0,120}?clearTimeout\(this\._kwTimer\)/.test(SRC.noticeJs)
  && /_applyFilter\(f, ou, kw\) \{\s*clearTimeout\(this\._kwTimer\)/.test(SRC.noticeJs)
  && /load\(done\) \{\s*clearTimeout\(this\._kwTimer\)/.test(SRC.noticeJs)
  && /onReadAll\(\) \{\s*clearTimeout\(this\._kwTimer\)/.test(SRC.noticeJs));
check("⑥.9 空态文案与 _visible 同源：keyword 先 String(null→'') 再 trim",
  topFn('emptyTextOf', SRC.noticeJs)('   ', true, 'all', '').title === '没有未读通知'
  && topFn('emptyTextOf', SRC.noticeJs)(null, false, 'all', '').title === '还没有通知'
  && topFn('emptyTextOf', SRC.noticeJs)('  early  ', false, 'all', '').title === '没有找到相关通知');

/* ================= ⑦ 变异自证 ================= */
console.log('\n── ⑦ 变异自证（改坏关键处必须翻红）');
const MUT = [
  { name: '未来值日不锁发布态（草稿泄露）', file: 'dutyCloud',
    from: "sp.status = 'PUBLISHED'", to: "sp.status = 'DRAFT'", probe: () => !/sp\.status = 'PUBLISHED'/.test(stripJs(SRC.dutyCloud.replace("sp.status = 'PUBLISHED'", "sp.status = 'DRAFT'"))) },
  { name: 'onHero 退回只认今日', file: 'homeJs',
    from: 'const d = this.data.heroDuty || this.data.myDuty || this.data.tomorrowDuty || this.data.nextDuty;',
    to: 'const d = this.data.myDuty;',
    probe: (s) => !/const d = this\.data\.heroDuty \|\| this\.data\.myDuty/.test(stripJs(s)) },
  { name: '东八区星期算回 UTC（跨日漂移）', file: 'homeJs',
    from: 'ms + 8 * 3600 * 1000', to: 'ms',
    probe: (s) => topFn('nextDutyText', s)('2026-12-06', '2026-12-10').weekText !== '星期四' },
  { name: '仅未读去掉暂留（点开即跳闪）', file: 'noticeJs',
    from: '&& (!ou || isUnreadForMe(x) || keep[x.id]))', to: '&& (!ou || isUnreadForMe(x)))',
    probe: (s) => { const r = replayVisible(s); r.ctx._readKeep[2] = 1; return r.call('all', true, '') === '1,3,4'; } },
  { name: '关键词过滤被删（搜索失效）', file: 'noticeJs',
    from: 'if (kw) {\n      out = out.filter', to: 'if (false) {\n      out = out.filter',
    probe: (s) => replayVisible(s).call('all', false, 'early') === '1,2,3,4' },
  { name: '搜索行挂上 loading 条件（空态困住用户）', file: 'noticeWxml',
    from: 'class="nt-searchbar"', to: 'wx:if="{{!loading && !failed}}" class="nt-searchbar"',
    probe: (s) => { const w = stripXml(s); const t = w.match(/<view([^>]*?)class="nt-searchbar"/); return !!t && /\bwx:if\b/.test(t[1]); } },
  { name: '一键已读放开 needAck（业务回执被误消）', file: 'noticeJs',
    from: '!x.resyncKind && !x.needAck', to: '!x.resyncKind',
    probe: (s) => !/!x\.resyncKind && !x\.needAck/.test(stripJs(s)) },
  { name: '未读同源被拆开（自己发布/forMe=false 混入仅未读）', file: 'noticeJs',
    from: 'return !x.acked && !x.isPublisher && x.forMe !== false;', to: 'return !x.acked;',
    probe: (s) => {
      global.isUnreadForMe = topFn('isUnreadForMe', s);
      const vis = method('_visible', s);
      const ctx = { data: {}, _all: FIX_UNREAD.map(x => Object.assign({}, x)), _readKeep: {} };
      return vis.fn.apply(ctx, ['all', true, '']).map(x => x.id).join(',') === '1,3,4,5,6';
    } },
  { name: 'onUnload 不清防抖（销毁后 setData 回调）', file: 'noticeJs',
    from: '    clearTimeout(this._kwTimer);   // 2026-12-07：页面销毁后不再回调 setData\n', to: '',
    probe: (s) => !/onUnload\(\) \{[\s\S]{0,120}?clearTimeout\(this\._kwTimer\)/.test(stripJs(s)) },
  { name: '空态文案不 trim（纯空格误报搜索无结果）', file: 'noticeJs',
    from: "  const kw = String(keyword == null ? '' : keyword).trim();\n  if (kw)", to: '  const kw = keyword;\n  if (kw)',
    probe: (s) => topFn('emptyTextOf', s)('   ', true, 'all', '').title === '没有找到相关通知' }
];
MUT.forEach((mu) => {
  const nextSrc = SRC[mu.file].replace(mu.from, mu.to);
  if (nextSrc === SRC[mu.file]) { check('变异锚点命中：' + mu.name, false); return; }
  check('变异被抓：' + mu.name, mu.probe(nextSrc) === true);
});

console.log('\n==============================');
console.log('下次值日 + 通知搜索门禁 通过=' + pass + ' 失败=' + fail);
if (fail > 0) { console.log('失败项: ' + failed.join(' / ')); process.exit(1); }
console.log('全绿');
process.exit(0);
