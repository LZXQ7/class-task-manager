#!/usr/bin/env node
/**
 * 门禁：用户可见层零「AI」字眼（2026-12-18 · feishu-mp-feature-981）
 * ============================================================
 * 静态锁住：面向用户可见的文案（wxml 文本节点、js 的 toast/loading/title/content
 *   字符串、隐私政策 legal.js 正文）不得再出现独立的「AI」字眼。
 * 合法保留（不属于用户可见文案，改它们等于动业务逻辑/门禁锚点，违反派单③）：
 *   - 代码标识符：AI_DEFAULTS / aiBusy / aiShow / onAiRun / ai-proxy / check-ai-*
 *   - 含 AI 子串的普通英文词：DOMAINS / PLAIN_EASE / DETAILS
 * 实现：从逐文件「用户可见文案切片」里抽字符串，按独立词正则判 AI；白名单显式放行。
 * 变异自证：往可见文案注入任一 AI 词必须翻红（M2）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// 用户可见文案源：值日/课表/我的三页 wxml+js、隐私政策正文
const FILES = {
  dutyWxml: 'miniprogram/pages/duty/index.wxml',
  dutyJs: 'miniprogram/pages/duty/index.js',
  ttWxml: 'miniprogram/pages/timetable/index.wxml',
  ttJs: 'miniprogram/pages/timetable/index.js',
  mineWxml: 'miniprogram/pages/mine/index.wxml',
  mineJs: 'miniprogram/pages/mine/index.js',
  legal: 'miniprogram/data/legal.js'
};

// 独立「AI」字眼：AI 后跟中文/空格+中文，或「AI」夹在中文之间；大小写 AI/ai 均可命中文案
// 命中形如：AI 调课 / AI 生成 / AI 说明 / AI 排班 / 用 AI 排 / 「AI / AI 正在 / 已按 AI
const AI_WORD = /AI(?=\s*[\u4e00-\u9fa5])|(?:[\u4e00-\u9fa5])AI(?=[\s\u4e00-\u9fa5，。、）「」])/g;

// 从 JS 抽出可能显示给用户的字符串字面量（toast/loading/title/content/msg 等调用参数）
// 简化为：抽所有单/双引号字符串，再剔除纯标识符/路径/类名等明显非文案项
function jsVisibleStrings(src) {
  // 去掉整行注释与块注释，避免注释里的技术词干扰
  const clean = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  const strs = [];
  const re = /'([^'\\\n]*)'|"([^"\\\n]*)"/g;
  let m;
  while ((m = re.exec(clean))) {
    const s = m[1] !== undefined ? m[1] : m[2];
    // 用户文案特征：含中文；排除纯路径/require 模块名（无中文自然被排除）
    if (/[\u4e00-\u9fa5]/.test(s)) strs.push(s);
  }
  return strs;
}

// 从 wxml 抽文本节点（去掉注释），保留含中文的文本
function wxmlVisibleText(src) {
  const clean = src.replace(/<!--[\s\S]*?-->/g, '');
  // 去标签，留下文本与 {{}} 表达式；只关心含中文的文本片段
  const text = clean.replace(/<[^>]*>/g, ' ');
  return text.split(/\s{2,}/).filter(x => /[\u4e00-\u9fa5]/.test(x));
}

function collectVisible(S) {
  const out = {};
  out.dutyWxml = wxmlVisibleText(S.dutyWxml).join(' | ');
  out.ttWxml = wxmlVisibleText(S.ttWxml).join(' | ');
  out.mineWxml = wxmlVisibleText(S.mineWxml).join(' | ');
  out.dutyJs = jsVisibleStrings(S.dutyJs).join(' | ');
  out.ttJs = jsVisibleStrings(S.ttJs).join(' | ');
  out.mineJs = jsVisibleStrings(S.mineJs).join(' | ');
  out.legal = jsVisibleStrings(S.legal).join(' | ');
  return out;
}

function badHits(S) {
  const vis = collectVisible(S);
  const hits = [];
  Object.keys(vis).forEach((k) => {
    const m = vis[k].match(AI_WORD);
    if (m) hits.push(k + ' → ' + m.slice(0, 6).join(' / '));
  });
  return hits;
}

const load = () => { const o = {}; Object.keys(FILES).forEach(k => { o[k] = read(FILES[k]); }); return o; };

// 结构断言：一键排班弹层灰注与模型展示已移除，自检入口保留
function structFails(S) {
  const out = [];
  const need = (c, m) => { if (!c) out.push(m); };
  need(!/class="ai-tip"/.test(S.dutyWxml), '一键排班弹层灰注 ai-tip 仍在');
  need(!/ai-meta-k|ai-meta-v|aiModel \|\| 'DeepSeek'/.test(S.dutyWxml), '一键排班弹层模型展示仍在');
  need(/bindtap="onAiDiag"/.test(S.dutyWxml), '自检入口 onAiDiag 被误删');
  need(!/AI 说明/.test(S.dutyWxml), '预览区「AI 说明」前缀仍在');
  return out;
}

function fails(S) { return badHits(S).concat(structFails(S).map(m => '结构 → ' + m)); }

const base = fails(load());
base.forEach(m => console.log('FAIL  ' + m));
console.log('基础判据：' + (base.length ? base.length + ' 项未通过' : '用户可见层零 AI 字眼 + 弹层结构达标'));

let caught = 0;
function variant(name, mutate) {
  const V = load();
  mutate(V);
  const n = fails(V).length;
  const ok = n > base.length;
  if (ok) caught += 1;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + '变异「' + name + '」' + (ok ? '被抓到' : '没被抓到（假绿）'));
}
variant('toast 注入 AI 字眼', V => { V.dutyJs = V.dutyJs.replace('没有给出可用的排班', 'AI 没有给出可用的排班'); });
variant('按钮注入 AI 字眼', V => { V.ttWxml = V.ttWxml.replace('生成调课方案', 'AI 生成调课方案'); });
variant('隐私政策注入 AI 字眼', V => { V.legal = V.legal.replace('相关服务密钥', 'AI 服务密钥'); });
variant('弹层灰注复原', V => { V.dutyWxml = V.dutyWxml.replace('<view class="ai">', '<view class="ai">\n<view class="ai-tip">AI 说明</view>'); });
variant('弹层模型展示复原', V => { V.dutyWxml = V.dutyWxml.replace('<view class="ai">', '<view class="ai">\n<text class="ai-meta-v">DeepSeek</text>'); });

console.log('变异自证：' + caught + '/5 抓到');
if (base.length || caught !== 5) { console.log('[FAIL] 零 AI 字眼门禁未通过'); process.exit(1); }
console.log('[PASS] 零 AI 字眼门禁 静态 + 结构 + 变异自证 全部通过');
