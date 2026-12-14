#!/usr/bin/env node
/**
 * 门禁：通知回执未读/已读明细（2026-12-14 三项体验优化之一）
 * ============================================================
 * 静态锁住：后端 media.msgAckDetail 为只读 action（needBind + canSeeAck + noticeTouchable
 * 可见性闸 + 按 scope 收件人 + 无写 SQL + 不入 review-demo 写名单）；前端 notice 页点回执计数
 * 开站内 bottom-sheet 双段切换、纳入滚动锁、失败静默降级、严禁一键群发文案。
 * 行为回放：真跑 partitionAck 纯函数（收件人按已读集合切未读/已读两段）；
 * 变异自证：改坏任一关键锚点必须翻红（M2 假绿防护）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const P = {
  media: 'cloudfunctions/media/index.js',
  review: 'cloudfunctions/common/review-demo.js',
  api: 'miniprogram/utils/api.js',
  js: 'miniprogram/pkg-affairs/notice/index.js',
  wxml: 'miniprogram/pkg-affairs/notice/index.wxml'
};
const load = () => { const o = {}; Object.keys(P).forEach(k => { o[k] = read(P[k]); }); return o; };
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');

/** 按花括号配平抽一个方法/函数体（不靠行号，锚点唯一） */
function bodyOf(src, anchor) {
  const at = src.indexOf(anchor);
  if (at < 0) return null;
  const i = src.indexOf('{', at);
  let d = 0;
  for (let k = i; k < src.length; k += 1) {
    if (src[k] === '{') d += 1;
    else if (src[k] === '}') { d -= 1; if (!d) return src.slice(i + 1, k); }
  }
  return null;
}

function fails(S) {
  const out = [];
  const need = (cond, msg) => { if (!cond) out.push(msg); };
  const media = S.media;
  need(media.indexOf('msgAckDetail: {') >= 0, '后端缺 msgAckDetail action');
  const handler = bodyOf(media, 'msgAckDetail: {');
  need(!!handler, 'msgAckDetail 方法体抽不到');
  if (handler) {
    const h = stripJs(handler);
    need(/auth:\s*\{\s*needBind:\s*true\s*\}/.test(h) || /needBind:\s*true/.test(media.slice(media.indexOf('msgAckDetail: {') - 20, media.indexOf('msgAckDetail: {') + 80)), 'msgAckDetail 未沿用 needBind 鉴权');
    need(h.indexOf('canSeeAck') >= 0, 'msgAckDetail 未复用 canSeeAck 权限');
    need(h.indexOf('if (!await noticeTouchable(pool, ctx, payload, noticeId))') >= 0, 'msgAckDetail 未过 noticeTouchable 可见性闸');
    need(h.indexOf("n.scope === 'ALL'") >= 0 && h.indexOf("n.scope === 'COMMITTEE'") >= 0, 'msgAckDetail 未覆盖 scope 收件人口径');
    need(h.indexOf('partitionAck(recRows') >= 0, 'msgAckDetail 未复用 partitionAck 真源');
    need(!/\b(INSERT|UPDATE|DELETE|REPLACE)\b/i.test(h), 'msgAckDetail 含写 SQL（只读 action 不得写库）');
  }
  need(S.review.indexOf('msgAckDetail') < 0, 'msgAckDetail 误入 review-demo 写名单');
  need(/msgAckDetail:\s*C\('media',\s*'msgAckDetail'\)/.test(S.api), 'api.js 缺 msgAckDetail 封装');

  need(S.js.indexOf('onAckDetail(e)') >= 0, 'notice 页缺 onAckDetail handler');
  need(S.js.indexOf('api.msgAckDetail(this._noticeArg(id), { toast: false })') >= 0, '前端未调 msgAckDetail 且未静默');
  need(S.js.indexOf('静默降级：保留已有 ackList') >= 0, '失败降级分支缺失');
  need(S.js.indexOf('onAckDetailClose()') >= 0 && S.js.indexOf('onAckDetailTab(e)') >= 0, '明细弹层缺少关闭/双段切换 handler');
  need(/page-style="\{\{\([^}]*ackDetailShow/.test(S.wxml), 'ackDetailShow 未纳入 page-meta 滚动锁');
  need(S.wxml.indexOf('<bottom-sheet show="{{ackDetailShow}}"') >= 0, '缺回执明细 bottom-sheet');
  need(S.wxml.indexOf('bind:close="onAckDetailClose"') >= 0, '明细弹层未接关闭事件');
  need(!/群发|一键催|批量催办/.test(S.wxml), '出现一键群发/催办文案（需求严禁）');

  // 行为回放：真跑 partitionAck 纯函数
  const fnAt = media.indexOf('function partitionAck(');
  need(fnAt >= 0, 'partitionAck 纯函数缺失');
  if (fnAt >= 0) {
    const i = media.indexOf('{', fnAt);
    let d = 0, end = -1;
    for (let k = i; k < media.length; k += 1) {
      if (media[k] === '{') d += 1;
      else if (media[k] === '}') { d -= 1; if (!d) { end = k; break; } }
    }
    const src = media.slice(fnAt, end + 1);
    const weekStub = { seqOf: (s) => Number(String(s == null ? '' : s).replace(/\D/g, '').slice(-2)) || 0 };
    const fn = new Function('week', 'return (' + src + ');')(weekStub);
    const rows = [
      { id: 1, name: '张三', student_no: '260101' },
      { id: 2, name: '李四', student_no: '260102' },
      { id: 3, name: '王五', student_no: '260103' }
    ];
    const r1 = fn(rows, [2]);
    need(r1.ackedList.length === 1 && r1.ackedList[0].name === '李四', '已读切分错误');
    need(r1.unackedList.length === 2 && r1.unackedList[0].name === '张三' && r1.unackedList[1].name === '王五', '未读切分错误');
    const r2 = fn(rows, new Set([1, 3]));
    need(r2.ackedList.length === 2 && r2.unackedList.length === 1 && r2.unackedList[0].name === '李四', 'Set 入参回放错误');
  }
  return out;
}

const base = fails(load());
base.forEach(m => console.log('FAIL  ' + m));
console.log('基础判据：' + (base.length ? base.length + ' 项未通过' : '全部通过'));

let caught = 0;
function variant(name, mutate) {
  const V = load();
  mutate(V);
  const n = fails(V).length;
  const ok = n > base.length;
  if (ok) caught += 1;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + '变异「' + name + '」' + (ok ? '被抓到' : '没被抓到（假绿）'));
}
variant('去掉 msgAckDetail 路由', (V) => { V.media = V.media.replace('msgAckDetail: {', 'msgAckDetailGone: {'); });
variant('可见性闸被移除', (V) => { V.media = V.media.replace('if (!await noticeTouchable(pool, ctx, payload, noticeId))', 'if (false)'); });
variant('只读 action 写入库', (V) => { V.media = V.media.replace('return partitionAck(recRows,', "INSERT INTO x VALUES (1); return partitionAck(recRows,"); });
variant('partitionAck 把未读全算已读', (V) => { V.media = V.media.replace('rows.filter(r => read.has(Number(r.id))).map(toView)', 'rows.map(toView)'); });
variant('漏配 api 封装', (V) => { V.api = V.api.replace("msgAckDetail: C('media', 'msgAckDetail')", "msgAckDetail: C('media', 'msgList')"); });
variant('明细弹层漏进滚动锁', (V) => { V.wxml = V.wxml.replace('recycleShow || viewerShow || ackDetailShow', 'recycleShow || viewerShow'); });
variant('失败降级被改成抛错', (V) => { V.js = V.js.replace('// 静默降级：保留已有 ackList，仅清加载态', '// 抛错'); });
variant('加回一键群发文案', (V) => { V.wxml = V.wxml.replace('未读 {{ackDetailUnacked.length}}', '一键群发 未读 {{ackDetailUnacked.length}}'); });

console.log('变异自证：' + caught + '/8 抓到');
if (base.length || caught !== 8) { console.log('[FAIL] 回执明细门禁未通过'); process.exit(1); }
console.log('[PASS] 回执明细门禁 静态 + 行为回放 + 变异自证 全部通过');
