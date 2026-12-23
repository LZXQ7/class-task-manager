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
  legal: 'miniprogram/data/legal.js',
  requestJs: 'miniprogram/utils/request.js'
};

// 云函数面向用户文案源（2026-12-22）：BizError/fail/warnings 的字符串字面量零 AI 字眼
const CF_FILES = {
  sched: 'cloudfunctions/schedule/index.js',
  core: 'cloudfunctions/common/schedule-core.js',
  proxy: 'cloudfunctions/ai-proxy/index.js'
};
const SRC = Object.assign({}, FILES, CF_FILES);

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
  out.requestJs = jsVisibleStrings(S.requestJs).join(' | ');
  return out;
}

function badHits(S) {
  const vis = collectVisible(S);
  const hits = [];
  Object.keys(vis).forEach((k) => {
    const m = vis[k].match(AI_WORD);
    if (m) hits.push(k + ' → ' + m.slice(0, 6).join(' / '));
  });
  Object.keys(CF_FILES).forEach((k) => {
    const m = jsVisibleStrings(S[k]).join(' | ').match(AI_WORD);
    if (m) hits.push('cloud:' + k + ' → ' + m.slice(0, 6).join(' / '));
  });
  return hits;
}

const load = () => { const o = {}; Object.keys(SRC).forEach(k => { o[k] = read(SRC[k]); }); return o; };

// 结构断言：一键排班弹层灰注与模型展示已移除，自检入口保留
function structFails(S) {
  const out = [];
  const need = (c, m) => { if (!c) out.push(m); };
  need(!/class="ai-tip"/.test(S.dutyWxml), '一键排班弹层灰注 ai-tip 仍在');
  need(!/ai-meta-k|ai-meta-v|aiModel \|\| 'DeepSeek'/.test(S.dutyWxml), '一键排班弹层模型展示仍在');
  /* 2026-12-23 反向锁：暂不开放智能排班，值日一键生成弹层零自检入口/零 AI 输入/零智能排班按钮，
   * 仅保留按序号轮转单主按钮（onGenerate）与排班方式入口（.ai-slot）。 */
  need(!/bindtap="onAiDiag"|class="ai-input"|bindtap="onAiRun"/.test(S.dutyWxml), '值日一键生成弹层仍残留自检/AI 输入/智能排班入口');
  need(/bindtap="onGenerate"/.test(S.dutyWxml) && /ai-btn-solo/.test(S.dutyWxml), '值日「按序号轮转」单主按钮缺失');
  need(!/AI 说明/.test(S.dutyWxml), '预览区「AI 说明」前缀仍在');
  need(/textClean\.clean\(/.test(S.dutyJs) && /textClean\.clean\(/.test(S.ttJs) && /textClean\.clean\(/.test(S.mineJs),
    '前端错误展示层缺去字眼兜底清洗');
  // 2026-12-22 rework：request.js 用户可见报错 toast 单一真源清洗 + 回包 warnings/notes/error 清洗
  need(/const cleanText\s*=/.test(S.requestJs) && /title:\s*cleanText\(/.test(S.requestJs),
    '结构 → request.js 报错 toast 未走 cleanText 兜底清洗');
  need(/aiWarnings:\s*textClean\.cleanList\(/.test(S.dutyJs) && /aiNotes:\s*textClean\.clean\(/.test(S.dutyJs),
    '结构 → 值日 aiWarnings/aiNotes 回包未清洗');
  need(/spAiError:\s*textClean\.clean\(/.test(S.dutyJs) && /spAiNotes:\s*textClean\.cleanList\(/.test(S.dutyJs),
    '结构 → 演讲 spAiError/spAiNotes 回包未清洗');
  need(/aiWarnings:\s*textClean\.cleanList\(/.test(S.ttJs) && /aiNotes:\s*textClean\.clean\(/.test(S.ttJs),
    '结构 → 课表 aiWarnings/aiNotes 回包未清洗');
  need((S.mineJs.match(/textClean\.clean\(\(d && d\.error\)/g) || []).length >= 2,
    '结构 → 我的两处 d.error 回包未全部清洗');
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
variant('值日自检入口复原', V => { V.dutyWxml = V.dutyWxml.replace('<view class="ai">', '<view class="ai">\n<view class="ai-meta" bindtap="onAiDiag">自检</view>'); });
variant('值日智能排班按钮复原', V => { V.dutyWxml = V.dutyWxml.replace('<view class="ai">', '<view class="ai">\n<view bindtap="onAiRun">智能排班</view>'); });
variant('云函数错误文案注入字眼', V => { V.sched = V.sched.replace('智能排班失败', 'AI 排班失败'); });
variant('云函数告警文案注入字眼', V => { V.core = V.core.replace('智能返回了不存在的课次', 'AI 返回了不存在的课次'); });
variant('前端清洗调用移除', V => { V.dutyJs = V.dutyJs.replace(/textClean\.clean\(/g, 'String('); });
variant('request.js 报错清洗移除', V => { V.requestJs = V.requestJs.replace(/title:\s*cleanText\(/g, 'title: String('); });
variant('值日 warnings 清洗移除', V => { V.dutyJs = V.dutyJs.replace(/aiWarnings:\s*textClean\.cleanList\(/g, 'aiWarnings: ('); });
variant('演讲 notes 清洗移除', V => { V.dutyJs = V.dutyJs.replace(/spAiNotes:\s*textClean\.cleanList\(/g, 'spAiNotes: ('); });
variant('课表 notes 清洗移除', V => { V.ttJs = V.ttJs.replace(/aiNotes:\s*textClean\.clean\(/g, 'aiNotes: ('); });
variant('我的 d.error 清洗移除一处', V => { V.mineJs = V.mineJs.replace(/textClean\.clean\(\(d && d\.error\)/, 'String((d && d.error)'); });

console.log('变异自证：' + caught + '/15 抓到');
if (base.length || caught !== 15) { console.log('[FAIL] 零 AI 字眼门禁未通过'); process.exit(1); }
console.log('[PASS] 零 AI 字眼门禁 静态 + 结构 + 变异自证 全部通过');
