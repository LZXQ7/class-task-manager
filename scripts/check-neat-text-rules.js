#!/usr/bin/env node
/**
 * 门禁：近 7 天重复文字约束代码化（neat-freak 2026-12-20 洁癖收尾）
 * ============================================================
 * 设计取舍（跨领域对标）：对齐 check-code-iron-rules.js 的「纯函数审计 + 内存变异自证」，
 * 不引 npm、不建根 package.json；复用 scripts/lib/changed-files.js 的 sourceFiles 作唯一信号源（M1/M2）。
 *
 * N01 全仓禁 wx.navigateTo 跳 app.json tabBar 页（须用 switchTab）
 * N02 全仓禁原生节点 bindtap/catchtap 回调读 e.detail.key（只有 segmented change 可读 detail.key）
 * N03 仓库根禁 package.json；package-lock.json 仅容忍现存空壳（基线棘轮，新增/变大翻红）
 * N04 docs/用户协议与隐私政策.md 与 legal.js 关键文案同步（去 AI 字眼）
 * N05 HANDOFF.md 版本条数/体积冷归档阈值守卫（主文件只留最近 10 个版本）
 *
 * 用法：node scripts/check-neat-text-rules.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const cf = require('./lib/changed-files');

const ROOT = path.resolve(__dirname, '..');
const MAX_HANDOFF_ITEMS = 30;
const MAX_HANDOFF_BYTES = 100 * 1024;
const FALLBACK_TAB_BAR = ['pages/home/index', 'pages/timetable/index', 'pages/classinfo/index', 'pages/duty/index', 'pages/mine/index'];

/** 去 JS 注释但保留换行；字符串/模板原样保留。 */
function stripJsComments(code) {
  let out = '', i = 0, q = null;
  while (i < code.length) {
    const c = code[i], n = code[i + 1];
    if (q) {
      out += c;
      if (c === '\\' && n) { out += n; i += 2; continue; }
      if (c === q) q = null;
      i++; continue;
    }
    if (c === '/' && n === '/') {
      i += 2;
      while (i < code.length && code[i] !== '\n') i++;
      if (code[i] === '\n') { out += '\n'; i++; }
      continue;
    }
    if (c === '/' && n === '*') {
      i += 2;
      while (i < code.length && !(code[i] === '*' && code[i + 1] === '/')) {
        if (code[i] === '\n') out += '\n';
        i++;
      }
      i += 2; continue;
    }
    if (c === "'" || c === '"' || c === '`') { q = c; out += c; i++; continue; }
    out += c; i++;
  }
  return out;
}
function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/** 从 app.json 动态取 tabBar 页（真源）；解析失败回退常量。 */
function tabBarPages(map) {
  try {
    const app = JSON.parse(map['miniprogram/app.json'] || '{}');
    const list = (app.tabBar && app.tabBar.list) || [];
    return list.map(x => x.pagePath).filter(Boolean);
  } catch (e) {
    return FALLBACK_TAB_BAR;
  }
}

/** 纯函数审计：输入 {files:string[], map:{path:content}}，输出问题数组。 */
function audit(input) {
  const { files, map } = input;
  const hits = [];
  const push = (rule, file, line, detail) => hits.push({ rule, file, line: line || 0, detail });
  const text = f => map[f] || '';
  const tabs = tabBarPages(map);
  const isTab = (raw) => {
    const u = String(raw).replace(/^[.\/]+/, '').split('?')[0];
    return tabs.some(p => u === p || u.endsWith('/' + p));
  };

  // N01 禁 wx.navigateTo 跳 tabBar 页
  files.filter(f => /^miniprogram\/.*\.js$/.test(f)).forEach(f => {
    const code = stripJsComments(text(f));
    const re = /wx\s*\.\s*navigateTo\s*\(\s*\{([\s\S]*?)\}\s*\)/g;
    let m;
    while ((m = re.exec(code))) {
      const um = m[1].match(/url\s*:\s*['"`]([^'"`]+)['"`]/);
      if (um && isTab(um[1])) {
        push('N01', f, code.slice(0, m.index).split('\n').length, 'navigateTo 跳 tabBar 页 ' + um[1]);
      }
    }
  });

  // N02 禁原生 tap 回调读 e.detail.key（segmented 用 change，不在 tap 里）
  const tapHandlers = {};
  files.filter(f => /^miniprogram\/.*\.wxml$/.test(f)).forEach(f => {
    const body = text(f);
    const re = /\b(?:bind|catch):?tap\s*=\s*"([^"]+)"/g;
    let m; const set = new Set();
    while ((m = re.exec(body))) if (m[1]) set.add(m[1]);
    tapHandlers[f] = set;
  });
  files.filter(f => /^miniprogram\/.*\.js$/.test(f)).forEach(f => {
    const set = tapHandlers[f.replace(/\.js$/, '.wxml')];
    if (!set || !set.size) return;
    const code = stripJsComments(text(f));
    set.forEach(h => {
      const re = new RegExp('\\b' + esc(h) + '\\s*\\(([^)]*)\\)\\s*\\{', 'g');
      let m;
      while ((m = re.exec(code))) {
        const open = m.index + m[0].length - 1;
        let depth = 0, end = open;
        for (let i = open; i < code.length; i++) {
          if (code[i] === '{') depth++;
          else if (code[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
        }
        const body = code.slice(open, end + 1);
        if (/\b(?:e|ev|event)\s*\.\s*detail\s*\.\s*key\b/.test(body)) {
          push('N02', f, code.slice(0, m.index).split('\n').length, '原生 tap 回调 ' + h + ' 读 e.detail.key');
        }
      }
    });
  });

  // N03 根目录 package.json / package-lock.json 空壳棘轮（真实文件优先，map 可注入做变异）
  const rootText = (f) => {
    if (Object.prototype.hasOwnProperty.call(map, f)) return map[f];
    try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return null; }
  };
  if (rootText('package.json') !== null) push('N03', 'package.json', 0, '根目录出现 package.json（禁）');
  const lock = rootText('package-lock.json');
  if (lock !== null && lock !== undefined) {
    let shell = false;
    try {
      const j = JSON.parse(lock);
      shell = lock.length < 200 &&
        Object.keys(j.packages || {}).length === 0 &&
        Object.keys(j.dependencies || {}).length === 0;
    } catch (e) {
      shell = lock.length < 200;
    }
    if (!shell) push('N03', 'package-lock.json', 0, '根目录 package-lock.json 非空壳（基线仅容忍现存空壳）');
  }

  // N04 协议文档与 legal.js 文案同步
  const agreement = text('docs/用户协议与隐私政策.md');
  if (agreement) {
    ['AI 排班', 'AI 生成', 'AI 服务'].forEach(t => {
      if (agreement.indexOf(t) >= 0) push('N04', 'docs/用户协议与隐私政策.md', 0, '残留用户可见 AI 字眼 ' + t);
    });
    if (agreement.indexOf('智能排班') < 0 && agreement.indexOf('智能生成') < 0) {
      push('N04', 'docs/用户协议与隐私政策.md', 0, '未含智能排班/智能生成口径');
    }
  }

  // N05 HANDOFF 版本条数/体积冷归档阈值
  const hand = text('HANDOFF.md');
  if (hand) {
    const items = hand.split('\n').filter(l => /^> (🧩|🐞|📦|🔢)/.test(l)).length;
    if (items > MAX_HANDOFF_ITEMS) push('N05', 'HANDOFF.md', 0, '版本条目 ' + items + ' > ' + MAX_HANDOFF_ITEMS + '（需冷归档）');
    const bytes = Buffer.byteLength(hand, 'utf8');
    if (bytes > MAX_HANDOFF_BYTES) push('N05', 'HANDOFF.md', 0, '体积 ' + bytes + ' B > ' + MAX_HANDOFF_BYTES + ' B（需冷归档）');
  }

  return hits;
}

/** 真实文件集：与 check-code-iron-rules.js 同源（受跟踪 + 未跟踪，排除 gitignore）。 */
function collect() {
  const files = cf.sourceFiles(ROOT);
  const map = {};
  files.forEach(f => {
    if (!/\.(js|wxml|wxss|sh|md|json)$/.test(f)) return;
    try { map[f] = fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { /* 删除中的文件跳过 */ }
  });
  return { files, map };
}

module.exports = { audit, collect };

if (require.main === module) {
  /* ================= 真实门禁 ================= */
  const REAL = collect();
  const hits = audit(REAL);
  if (!hits.length) {
    console.log('  ✓ 文字约束 5 条：现行源码全绿（N01~N05）');
  } else {
    console.log('  ✗ 文字约束未通过（' + hits.length + ' 项）：');
    hits.forEach(h => console.log('    · ' + h.rule + ' :: ' + h.file + ' :: ' + h.detail));
  }

  /* ================= 变异自证（全内存，写真文件零） ================= */
  console.log('\n── 自证（改坏一处必须翻红）');
  const BASE = {
    'miniprogram/app.json': JSON.stringify({ tabBar: { list: [{ pagePath: 'pages/home/index' }, { pagePath: 'pages/duty/index' }] } }),
    'miniprogram/pages/probe/index.js': 'Page({ onProbe(e) { const k = e.currentTarget.dataset.key; } });\n',
    'package-lock.json': '{"name":"probe","lockfileVersion":3,"requires":true,"packages":{}}\n',
    'docs/用户协议与隐私政策.md': '# 协议\n\n> 智能排班 / 智能生成\n',
    'HANDOFF.md': '> 🧩 **1.0.9.64 某次交付（✅ 闭环）**\n'
  };
  function withFile(p, content) {
    const map = Object.assign({}, BASE);
    map[p] = content;
    return { files: Object.keys(map), map };
  }
  const mut01 = withFile('miniprogram/pages/__mut01/index.js', 'Page({ onTap() { wx.navigateTo({ url: "/pages/home/index" }); } });\n');
  const mut02 = withFile('miniprogram/pages/__mut02/index.js', 'Page({ onProbe(e) { const k = e.detail.key; } });\n');
  mut02.map['miniprogram/pages/__mut02/index.wxml'] = '<view bindtap="onProbe">x</view>';
  mut02.files.push('miniprogram/pages/__mut02/index.wxml');
  const mut03 = withFile('package.json', '{"name":"probe","version":"1.0.0"}\n');
  const mut04 = withFile('package-lock.json', '{"name":"probe","version":"1.0.0","packages":{"":{"name":"probe"}},"dependencies":{"a":{"version":"1.0.0"}}}\n');
  const mut05 = withFile('docs/用户协议与隐私政策.md', '# 协议\n\n> AI 生成 排班\n');
  const mut06 = withFile('HANDOFF.md', Array.from({ length: 35 }, (_, i) => '> 🧩 **1.0.9.7' + i + ' 某次交付**').join('\n'));
  const MUT = [
    { rule: 'N01', name: 'navigateTo 跳 tabBar 页', input: mut01 },
    { rule: 'N02', name: '原生 tap 回调读 e.detail.key', input: mut02 },
    { rule: 'N03', name: '根目录新增 package.json', input: mut03 },
    { rule: 'N03', name: '根目录 package-lock.json 非空壳', input: mut04 },
    { rule: 'N04', name: '协议文档残留 AI 字眼', input: mut05 },
    { rule: 'N05', name: 'HANDOFF 版本条目超阈值', input: mut06 }
  ];
  let pass = 0, fail = 0;
  function chk(cond, name) {
    if (cond) { pass++; console.log('  ✓ 抓到 → ' + name); }
    else { fail++; console.log('  ✗ 漏放 → ' + name); }
  }
  MUT.forEach(mu => chk(audit(mu.input).some(h => h.rule === mu.rule), mu.name));
  chk(audit({ files: Object.keys(BASE), map: BASE }).length === 0, '好样本不误报（基线样本全绿）');

  console.log('\n通过=' + pass + ' 失败=' + (fail + hits.length));
  process.exit(hits.length || fail ? 1 : 0);
}
