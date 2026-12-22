#!/usr/bin/env node
/**
 * 门禁：班级通知「重要通知本机星标收藏 + 仅看星标」（2026-12-22 方案3 · card#1062）
 * ============================================================
 * 守十件用户可感知、且静默坏了查不出来的事：
 *   ① 纯函数真源：按 classId + 演示域分域、仅存数字 ID、上限 200 FIFO、零正文 PII；
 *   ② 自动对账：全量通知 ∪ 回收站 ID 并集，软删恢复仍保留星标、过期 ID 自动清理（M3）；
 *   ③ catchtap 隔离：点星标绝不误触 onOpen 消费未读 / onResync / 左滑手势；
 *   ④ 不修改 _all 真源与 isUnreadForMe 未读口径，仅星标只缩展示数组；
 *   ⑤ 「仅星标」开关全数据态常驻防困死，emptyTextOf 补无星标专属空态且旧四参行为零回归；
 *   ⑥ 深浅色走主题令牌、界面文案零 AI 字眼；
 *   ⑦ 1.0.9.69 rework：_starScope 单一真源（_viewClassId → profile.classId + demo 隔离），
 *      首页与班级信息页同域、体验演示班与正式班零串槽（M1/M5）；
 *   ⑧ onShow 切班递增 _loadGen 并复位 _onlyStarred/_starSet/onlyStarred；
 *   ⑨ load / _loadRecycleCount 捕获发起时代次与星标域，回包不一致即丢弃；
 *   ⑩ onRecycleClear 清空后按当前域对账清理过期星标。
 * 变异自证：改坏任一处契约必须翻红（≥17 组）。
 * 用法：node scripts/check-notice-star.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripJs = (t) => String(t || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const stripWxml = (t) => String(t || '').replace(/<!--[\s\S]*?-->/g, '');

const REL = {
  fn: 'miniprogram/pkg-affairs/utils/notice-star.js',
  js: 'miniprogram/pkg-affairs/notice/index.js',
  wxml: 'miniprogram/pkg-affairs/notice/index.wxml',
  wxss: 'miniprogram/pkg-affairs/notice/index.wxss'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function loadFn(code) {
  const box = { module: { exports: {} }, console };
  box.exports = box.module.exports;
  vm.runInNewContext(code, box, { filename: 'notice-star.js' });
  return box.module.exports;
}

function memStorage() {
  const map = {};
  return {
    map,
    getStorageSync(k) { return map[k] === undefined ? null : map[k]; },
    setStorageSync(k, v) { map[k] = v; }
  };
}

function topFn(name, src) {
  const m = new RegExp('\\nfunction ' + name + '\\(([^)]*)\\) \\{([\\s\\S]*?)\\n\\}').exec(src);
  if (!m) return null;
  return new Function(m[1], m[2]);
}

function methodBody(src, name) {
  const m = new RegExp('(?:^|\\n)[ \\t]*' + name + '\\s*\\(').exec(src);
  if (!m) return '';
  const open = src.indexOf('{', m.index + m[0].length - 1);
  if (open < 0) return '';
  let d = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') d++;
    else if (src[i] === '}' && --d === 0) return src.slice(open + 1, i);
  }
  return '';
}

function judge(S) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const js = stripJs(S.js);
  const wxml = stripWxml(S.wxml);
  let fn = null;
  try { fn = loadFn(S.fn); } catch (e) { out.push('notice-star 模块加载失败：' + e.message); }

  /* ---- ① 纯函数真源回放 ---- */
  if (fn) {
    const st = memStorage();
    p(fn.keyOf(101) === 'noticeStars_101' && fn.keyOf(0) === 'noticeStars_0', '按 classId 分域键错误');
    p(fn.keyOf(101, true) === 'noticeStars_demo_101' && fn.keyOf(0, true) === 'noticeStars_demo_0',
      '演示域分域键未隔离');
    p(fn.normIds([1, 2, 1, '3', -1, 0, 2.5, 'x']).join(',') === '1,2,3', 'ID 归一（正整数/去重）错误');
    const over = Array.from({ length: 205 }, (_, i) => i + 1);
    const capped = fn.normIds(over);
    p(capped.length === 200 && capped[0] === 6 && capped[199] === 205, '200 条 FIFO 截断错误');
    fn.toggleStar(st, 101, 12);
    fn.toggleStar(st, 101, 34);
    p(fn.readStars(st, 101).join(',') === '12,34', '点亮星标失败');
    p(fn.toggleStar(st, 101, 12).join(',') === '34', '取消星标失败');
    p(fn.readStars(st, 202).length === 0, '切班星标串号');
    // 对账：全量通知 ∪ 回收站并集 → 软删恢复保留星标，彻底清空清理过期 ID
    fn.writeStars(st, 101, [12, 34, 56]);
    const kept = fn.reconcileStars(st, 101, [12, 34, 78]);   // 34 仅在回收站、56 已彻底清空
    p(kept.join(',') === '12,34', '回收站并集对账错误（软删恢复应保留、过期应清理）');
    p(fn.readStars(st, 101).join(',') === '12,34', '对账未写回 storage');
    // 演示域隔离：演示域对账绝不触碰正式域星标
    fn.writeStars(st, 101, [99], true);
    fn.reconcileStars(st, 101, [12], true);
    p(fn.readStars(st, 101, false).join(',') === '12,34', '演示域对账串槽清空了正式班星标');
    p(fn.readStars(st, 101, true).join(',') === '', '演示域对账未清理自身过期星标');
    const set = fn.starSetOf([12, 34]);
    p(fn.isStarred(set, 12) === true && fn.isStarred(set, 99) === false, 'starSetOf / isStarred 错误');
    p(!/content|title|正文|手机号|学号/.test(stripJs(S.fn)), '星标存储泄露正文 / PII');
  }

  /* ---- ② 页面接线 ---- */
  p(/const noticeStar = require\('\.\.\/utils\/notice-star'\);/.test(js), '通知页未接入 notice-star 单一真源');
  p(/onToggleOnlyStarred\(\)/.test(js) && /bindtap="onToggleOnlyStarred"/.test(wxml), '仅看星标开关接线缺失');
  p(/_syncStars\(validIds\)/.test(js) && /noticeStar\.reconcileStars\(wx, scope\.cid, validIds, scope\.demo\)/.test(js),
    '对账未走 reconcileStars 单一真源（含演示域隔离）');
  p(/catchtap="onStarTap"/.test(wxml) && /onStarTap\(e\)/.test(js), '星标按钮 catchtap 隔离缺失');
  const starBody = (js.match(/onStarTap\(e\) \{[\s\S]*?\n  \},/) || [''])[0];
  p(!!starBody && !/msgRead|_markRead|onOpen|onResync|onDelete|onSwipe/.test(starBody),
    '点星标触碰了未读消费 / resync / 删除写链路');
  p(/noticeStar\.toggleStar\(wx, scope\.cid, id, scope\.demo\)/.test(starBody), '星标切换未走 toggleStar 单一真源');
  p(/patch\['list\[' \+ i \+ '\]\.starred'\] = on/.test(starBody), '星标就地打标未走路径 setData（重建 list 会丢 tap）');
  p(/if \(this\._onlyStarred && !on\) \{/.test(starBody), '仅看星标态取消星标未收敛列表');
  p(/if \(this\._onlyStarred\) \{\s*out = out\.filter\(\(x\) => !!this\._starSet\[String\(x\.id\)\]\);/.test(js),
    '_visible 仅星标过滤接线缺失');
  p(/if \(onlyStarred\) return \{ title: '还没有星标通知'/.test(S.js), 'emptyTextOf 缺无星标专属空态');
  const et = topFn('emptyTextOf', S.js);
  p(!!et && et('   ', true, 'all', '') .title === '没有未读通知'
    && et(null, false, 'all', '').title === '还没有通知'
    && et('  early  ', false, 'all', '').title === '没有找到相关通知'
    && et('', false, 'all', '', true).title === '还没有星标通知',
    'emptyTextOf 旧四参回归或第五参专属空态错误');
  p(/const ids = \(this\._all \|\| \[\]\)\.map\(\(x\) => x\.id\)\.concat\(\(list \|\| \[\]\)\.map\(\(x\) => x\.id\)\);/.test(js),
    '回收站回包未做全量 ∪ 回收站 ID 并集对账');
  p(/this\._onlyStarred = false;\s*this\._starSet = \{\};/.test(js), '切班星标视图态未初始化');
  p(/!ou \|\| isUnreadForMe\(x\) \|\| keep\[x\.id\]\)/.test(js), 'isUnreadForMe 未读口径被破坏');
  const starToggleTag = wxml.match(/<view([^>]*?)class="nt-star-toggle/);
  p(!!starToggleTag && !/\bwx:if\b/.test(starToggleTag[1]), '仅星标开关挂了 wx:if（空态困死）');
  p(/class="nt-star-toggle \{\{onlyStarred \? 'on' : ''\}\}"/.test(wxml), '仅星标开关常驻高亮态缺失');
  p(/\{\{item\.starred \? '已星标' : '星标'\}\}/.test(wxml) && /class="nt-star \{\{item\.starred \? 'on' : ''\}\}"/.test(wxml),
    '星标按钮高亮形态接线缺失');
  p(!/AI|智能/.test(S.wxml), '界面出现 AI 字眼');
  p(/\.nt-star-toggle\.on\s*\{[^}]*var\(--brand/.test(S.wxss)
    && /\.nt-star\.on\s*\{[^}]*var\(--brand-light\)/.test(S.wxss), '深浅色主题令牌缺失');

  /* ---- ③ 1.0.9.69 rework：星标域单一真源 + 切班复位 + 代次/域守卫 ---- */
  p(/_starScope\(\)/.test(js)
    && /Number\(this\._viewClassId\) \|\| Number\(p\.classId\) \|\| 0/.test(js)
    && /demo: !!gd\.demo/.test(js), '_starScope 未按「_viewClassId → profile.classId + demo」收口');
  p((js.match(/noticeStar\.(readStars|reconcileStars|toggleStar)\(wx, scope\.cid,[^)]*scope\.demo\)/g) || []).length >= 4,
    '星标读写/对账未全部走 _starScope 域（含演示域隔离）');
  const scopeBody = methodBody(js, '_starScope');
  const staleBody = methodBody(js, '_staleGen');
  const makeScope = scopeBody ? new Function('getApp', scopeBody) : null;
  const makeStale = staleBody ? new Function('gen', 'scope', staleBody) : null;
  const appOf = (classId, demo) => ({ globalData: { demo, profile: { classId } } });
  p(!!makeScope, '_starScope 方法体未找到');
  p(!!makeStale, '_staleGen 方法体未找到');
  if (makeScope) {
    const home = makeScope.call({ _viewClassId: 0 }, () => appOf(101, false));
    const fromClassInfo = makeScope.call({ _viewClassId: 101 }, () => appOf(101, false));
    const demoHome = makeScope.call({ _viewClassId: 0 }, () => appOf(101, true));
    p(home.cid === 101 && home.demo === false && fromClassInfo.cid === 101 && fromClassInfo.demo === false,
      '首页与班级信息页星标域未收口到同一 classId');
    p(demoHome.cid === 101 && demoHome.demo === true, '演示域未隔离');
    if (fn) {
      p(fn.keyOf(home.cid, home.demo) === fn.keyOf(fromClassInfo.cid, fromClassInfo.demo)
        && fn.keyOf(home.cid, home.demo) !== fn.keyOf(demoHome.cid, demoHome.demo),
        '演示域与正式域存储键未隔离');
    }
  }
  if (makeStale) {
    const scope = { cid: 101, demo: false };
    const changed = { cid: 101, demo: true };
    const self = { _loadGen: 1, _starScope: () => scope };
    p(makeStale.call(self, 1, scope) === false, '同代同域被误判为过期');
    self._loadGen = 2;
    p(makeStale.call(self, 1, scope) === true, '切班递增代次后旧回包未丢弃');
    self._loadGen = 1;
    self._starScope = () => changed;
    p(makeStale.call(self, 1, scope) === true, '演示域切换后旧回包未丢弃');
  }
  const onShowBody = (js.match(/onShow\(\) \{[\s\S]*?\n  \},/) || [''])[0];
  p(/this\._loadGen = \(this\._loadGen \|\| 0\) \+ 1;/.test(onShowBody)
    && /this\._onlyStarred = false;/.test(onShowBody)
    && /this\._starSet = \{\};/.test(onShowBody)
    && /onlyStarred: false/.test(onShowBody),
    'onShow 切班未递增代次并复位星标视图态');
  p((js.match(/if \(this\._staleGen\(gen, scope\)\) return;/g) || []).length >= 3,
    'load / _loadRecycleCount 缺代次/域守卫');
  const clearBody = (js.match(/onRecycleClear\(\) \{[\s\S]*?\n  \},/) || [''])[0];
  p(/this\._syncStars\(\(this\._all \|\| \[\]\)\.map\(\(x\) => x\.id\)\)/.test(clearBody),
    '清空回收站后未对账清理过期星标');
  return out;
}

let failed = 0;
const ok = (m) => console.log('  ✓ ' + m);
const bad = (m) => { failed++; console.log('  ✗ ' + m); };
const base = judge(RAW);
if (base.length) base.forEach(bad);
else ok('全部基础判据通过');

function mutate(label, key, from, to) {
  if (RAW[key].indexOf(from) < 0) { bad(label + '：变异锚点未命中'); return; }
  const S = Object.assign({}, RAW);
  S[key] = RAW[key].replace(from, to);
  const res = judge(S);
  if (res.length) ok(label + '：变异后翻红 ' + res.length + ' 项');
  else bad(label + '：变异后仍全绿（门禁失效）');
}
mutate('变异1 演示域分域键不再隔离', 'fn',
  "return PREFIX + (demo ? 'demo_' : '') + (Number(classId) || 0);",
  'return PREFIX + (Number(classId) || 0);');
mutate('变异2 去掉 200 条 FIFO 上限', 'fn',
  'return out.length > MAX_STARS ? out.slice(-MAX_STARS) : out;', 'return out;');
mutate('变异3 对账不再保留回收站项', 'fn',
  'const kept = cur.filter((x) => valid[x]);', 'const kept = [];');
mutate('变异4 星标按钮改冒泡（会误消未读）', 'wxml',
  'catchtap="onStarTap"', 'bindtap="onStarTap"');
mutate('变异5 仅看星标开关挂 loading 条件（空态困死）', 'wxml',
  'bindtap="onToggleOnlyStarred" class="nt-star-toggle',
  'wx:if="{{!loading}}" bindtap="onToggleOnlyStarred" class="nt-star-toggle');
mutate('变异6 取消星标时不收敛仅星标列表', 'js',
  'if (this._onlyStarred && !on) {', 'if (false && this._onlyStarred && !on) {');
mutate('变异7 _visible 不再过滤星标', 'js',
  'out = out.filter((x) => !!this._starSet[String(x.id)]);', 'void this._starSet;');
mutate('变异8 无星标专属空态丢失', 'js',
  "if (onlyStarred) return { title: '还没有星标通知', desc: '点通知卡片底部的「星标」收藏重要通知' };",
  'void onlyStarred;');
mutate('变异9 回收站并集退化为仅主列表', 'js',
  'const ids = (this._all || []).map((x) => x.id).concat((list || []).map((x) => x.id));',
  'const ids = (this._all || []).map((x) => x.id);');
mutate('变异10 演示域对账不再隔离', 'js',
  'noticeStar.reconcileStars(wx, scope.cid, validIds, scope.demo)',
  'noticeStar.reconcileStars(wx, scope.cid, validIds)');
mutate('变异11 _starScope 不回落 profile.classId', 'js',
  'cid: Number(this._viewClassId) || Number(p.classId) || 0, demo: !!gd.demo',
  'cid: Number(this._viewClassId) || 0, demo: !!gd.demo');
mutate('变异12 _starScope 不隔离演示域', 'js',
  'cid: Number(this._viewClassId) || Number(p.classId) || 0, demo: !!gd.demo',
  'cid: Number(this._viewClassId) || Number(p.classId) || 0, demo: false');
mutate('变异13 onShow 切班不递增代次', 'js',
  'this._loadGen = (this._loadGen || 0) + 1;', 'void this._loadGen;');
mutate('变异14 onShow 切班不复位 onlyStarred 视图态', 'js',
  "viewClassId: gView, viewClassName: '', navTitle: '通知', onlyStarred: false",
  "viewClassId: gView, viewClassName: '', navTitle: '通知'");
mutate('变异15 load 回包不做代次/域守卫', 'js',
  'if (this._staleGen(gen, scope)) return;\n        this._retriedOnce = false;',
  'this._retriedOnce = false;');
mutate('变异16 _loadRecycleCount 回包不做代次/域守卫', 'js',
  'if (this._staleGen(gen, scope)) return;\n        this.setData({ recycleCount: (list || []).length });',
  'this.setData({ recycleCount: (list || []).length });');
mutate('变异17 清空回收站后不清理过期星标', 'js',
  'this._syncStars((this._all || []).map((x) => x.id));',
  'void this._all;');

console.log(failed === 0 ? '✅ check-notice-star 全部通过' : '❌ check-notice-star 失败 ' + failed + ' 项');
process.exit(failed === 0 ? 0 : 1);
