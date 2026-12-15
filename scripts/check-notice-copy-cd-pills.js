#!/usr/bin/env node
/**
 * 门禁：通知正文复制 + 倒数日校园节点胶囊（2026-12-15 · card#823 方案2）
 *
 * 判据覆盖：
 *   ① 通知页接入 notice-copy 单一真源，onNoticeCopy 只读全字段、绝不碰 msgRead / onOpen / resync；
 *   ② WXML 复制入口 catchtap 阻断冒泡（onOpen 消费未读链路保持原样）；
 *   ③ 纯函数拼「标题+发布时间+正文+外链」，缺段省略、无 undefined、折叠态读全字段；
 *   ④ 倒数日 6 枚校园节点胶囊静态回填 cdName，catchtap 不误触弹层关闭。
 * 变异自证：改坏任一环必须翻红（≥6 组）。
 * 用法：node scripts/check-notice-copy-cd-pills.js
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
  fn: 'miniprogram/utils/notice-copy.js',
  noticeJs: 'miniprogram/pkg-affairs/notice/index.js',
  noticeWxml: 'miniprogram/pkg-affairs/notice/index.wxml',
  classJs: 'miniprogram/pages/classinfo/index.js',
  classWxml: 'miniprogram/pages/classinfo/index.wxml'
};
const RAW = {};
Object.keys(REL).forEach((k) => { RAW[k] = read(REL[k]); });

function methodBody(src, name) {
  const m = new RegExp(name + '\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n  \\}').exec(src);
  return m ? m[1] : '';
}
function loadFn(code) {
  const sandbox = { module: { exports: {} } };
  sandbox.exports = sandbox.module.exports;
  vm.runInNewContext(code, sandbox, { filename: 'notice-copy.js' });
  return sandbox.module.exports;
}

function judge(S) {
  const out = [];
  const p = (c, m) => { if (!c) out.push(m); };
  const noticeJs = stripJs(S.noticeJs);
  const noticeWxml = stripWxml(S.noticeWxml);
  const classJs = stripJs(S.classJs);
  const classWxml = stripWxml(S.classWxml);

  /* ---- 静态判据 ---- */
  p(/const noticeCopy = require\('\.\.\/\.\.\/utils\/notice-copy'\);/.test(noticeJs), '通知页未接入 notice-copy 单一真源');
  const copyBody = methodBody(noticeJs, 'onNoticeCopy');
  p(!!copyBody, '缺 onNoticeCopy 方法');
  p(/noticeCopy\.buildNoticeCopy\(item\)/.test(copyBody), '复制方法未走 buildNoticeCopy 单一真源');
  p(/fail\(\)\s*\{\s*util\.toast\(/.test(copyBody), '复制失败未 toast（静默失败 M3）');
  p(!/msgRead|_markRead|onOpen|onResync|resync/.test(copyBody), '复制方法触碰了未读消费 / resync 写链路');
  p(/catchtap="onNoticeCopy"/.test(noticeWxml), '复制入口缺 catchtap（会误触 onOpen 消费未读）');
  p(/<view class="nt-head" data-id="\{\{item.id\}\}" bindtap="onOpen">/.test(noticeWxml), '原 nt-head 未读消费链路被破坏');

  /* ---- 纯函数回放 ---- */
  let fn = null;
  try { fn = loadFn(S.fn); } catch (e) { out.push('notice-copy 模块加载失败：' + e.message); }
  if (fn) {
    const full = fn.buildNoticeCopy({ titleText: '考试安排', createdAt: '2026-12-15 09:00', content: '完整正文（折叠态也复制这一段）', linkUrl: 'https://example.com/x' });
    p(/考试安排/.test(full) && /2026-12-15 09:00/.test(full) && /完整正文/.test(full) && /https:\/\/example.com\/x/.test(full),
      '四段文案（标题/时间/正文/外链）缺段');
    p(full.split('\n').length === 4, '四段未按行分隔');
    p(!/undefined/.test(full) && !/null/.test(full), '缺段出现 undefined / null');
    const partial = fn.buildNoticeCopy({ titleText: '仅标题', content: '仅正文' });
    p(!/undefined/.test(partial) && partial.split('\n').length === 2, '缺发布时间 / 外链未自动省略');
    p(fn.buildNoticeCopy(null) === '' && fn.buildNoticeCopy({}) === '', '空项未返回空串');
    const long = 'X'.repeat(500);
    p(fn.buildNoticeCopy({ content: long }).indexOf(long) >= 0, '折叠态长正文未整段复制');
  }

  /* ---- 倒数日胶囊 ---- */
  p(/cdPills:\s*\[[^\]]*'期末考试'[^\]]*'教资考试'[^\]]*'四六级'[^\]]*'放假'[^\]]*'答辩'[^\]]*'班会'[^\]]*\]/.test(classJs),
    '倒数日 6 枚校园节点胶囊不全 / 文案不符');
  const pillBody = methodBody(classJs, 'onCdPillTap');
  p(!!pillBody && /setData\(\{ cdName: name \}\)/.test(pillBody), '缺 onCdPillTap 回填 cdName');
  p(/data-name="\{\{item\}\}" catchtap="onCdPillTap"/.test(classWxml), '胶囊缺 catchtap 回填接线');
  p(/wx:for="\{\{cdPills\}\}"/.test(classWxml), '胶囊未渲染 cdPills');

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
mutate('变异1 复制丢标题', 'fn', "if (title) parts.push(title);", 'void title;');
mutate('变异2 复制丢正文', 'fn', "if (content) parts.push(content);", 'void content;');
mutate('变异3 复制丢外链', 'fn', "if (link) parts.push(link);", 'void link;');
mutate('变异4 复制按钮改冒泡', 'noticeWxml', 'catchtap="onNoticeCopy"', 'bindtap="onNoticeCopy"');
mutate('变异5 复制误消费未读', 'noticeJs', 'const item = (this._all || []).find((x) => x.id === id);', 'this.onOpen(e); const item = (this._all || []).find((x) => x.id === id);');
mutate('变异6 胶囊少一枚', 'classJs', "'班会'", "'周会'");
mutate('变异7 胶囊不回填', 'classJs', "this.setData({ cdName: name });", 'void name;');

console.log(failed === 0 ? '✅ check-notice-copy-cd-pills 全部通过' : '❌ check-notice-copy-cd-pills 失败 ' + failed + ' 项');
process.exit(failed === 0 ? 0 : 1);
