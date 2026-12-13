#!/usr/bin/env node
/**
 * 门禁：首批 10 条代码铁律静态审计（Stage 1，2026-12-13）
 * ============================================================
 * 设计取舍（跨领域对标）：借鉴 ESLint/clippy 的「规则即代码 + 配置分离」，
 * 以及变异测试（Stryker）的「改坏必红」自证；不引 npm、不建根 package.json，
 * 复用 scripts/lib/changed-files.js 的 sourceFiles 作唯一信号源（M1/M2）。
 *
 * 存量违例：R02/R03/R08 用 scripts/lint-config/iron-rules.baseline.json
 * 按「规则+文件」计数棘轮：历史数量容忍，新增一处即翻红；禁改业务码。
 *
 * 用法：node scripts/check-code-iron-rules.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const cf = require('./lib/changed-files');
const CFG = require('./lint-config/iron-rules.config');

const ROOT = path.resolve(__dirname, '..');

/** 去 JS 注释但保留换行（行号可用于定位）；字符串/模板原样保留。 */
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
function stripCssComments(code) { return code.replace(/\/\*[\s\S]*?\*\//g, ''); }
function balancedBlock(code, open) {
  let depth = 0, q = null;
  for (let i = open; i < code.length; i++) {
    const c = code[i];
    if (q) { if (c === '\\') { i++; continue; } if (c === q) q = null; continue; }
    if (c === "'" || c === '"' || c === '`') { q = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return code.slice(open, i + 1); }
  }
  return code.slice(open);
}

/** 纯函数审计：输入 {files:string[], map:{path:content}}，输出问题数组。 */
function audit(input, cfg) {
  const { files, map } = input;
  const hits = [];
  const push = (rule, file, line, detail) => hits.push({ rule, file, line: line || 0, detail });
  const text = (f) => map[f] || '';

  // R01 组件 properties 禁 id/class/style/slot
  files.filter(f => /^miniprogram\/components\/.*\.js$/.test(f)).forEach(f => {
    const code = stripJsComments(text(f));
    const re = /properties\s*:\s*\{/g;
    let m;
    while ((m = re.exec(code))) {
      const open = re.lastIndex - 1;
      const block = balancedBlock(code, open);
      cfg.forbiddenComponentProps.forEach(prop => {
        const br = new RegExp('\\b' + prop + '\\s*:', 'g');
        let x;
        while ((x = br.exec(block))) {
          const line = code.slice(0, open).split('\n').length + block.slice(0, x.index).split('\n').length - 1;
          push('R01', f, line, 'properties 出现保留属性 ' + prop);
        }
      });
    }
  });

  // R02 数组默认禁 () => []
  files.filter(f => /^miniprogram\/.*\.js$/.test(f)).forEach(f => {
    stripJsComments(text(f)).split('\n').forEach((ln, i) => {
      if (/\(\)\s*=>\s*\[\]/.test(ln)) push('R02', f, i + 1, ln.trim().slice(0, 120));
    });
  });

  // R03 禁空 catch（整段匹配，兼容跨行）
  files.filter(f => /^(miniprogram|cloudfunctions)\/.*\.js$/.test(f)).forEach(f => {
    const code = stripJsComments(text(f));
    const re = /catch\s*(\([^)]*\))?\s*\{\s*\}/g;
    let m;
    while ((m = re.exec(code))) {
      push('R03', f, code.slice(0, m.index).split('\n').length, m[0].slice(0, 80));
    }
  });

  // R04 禁对象重复键（轻量词法：逐字符栈 + 同行首 key 判定）
  files.filter(f => /^miniprogram\/.*\.js$/.test(f)).forEach(f => {
    const code = stripJsComments(text(f));
    const frames = [];
    let line = 1, q = null;
    for (let i = 0; i < code.length; i++) {
      const c = code[i];
      if (c === '\n') { line++; continue; }
      if (q) { if (c === '\\') { i++; continue; } if (c === q) q = null; continue; }
      if (c === "'" || c === '"' || c === '`') { q = c; continue; }
      if (c === '{') { frames.push({ keys: new Map() }); continue; }
      if (c === '}') { frames.pop(); continue; }
      if (/[A-Za-z_$]/.test(c)) {
        let j = i + 1;
        while (j < code.length && /[\w$]/.test(code[j])) j++;
        const id = code.slice(i, j);
        let k = j;
        while (k < code.length && /\s/.test(code[k])) k++;
        if (code[k] === ':' && code[k + 1] !== ':') {
          let p = i - 1;
          while (p >= 0 && (code[p] === ' ' || code[p] === '\t')) p--;
          const fr = frames[frames.length - 1];
          if (fr && (p < 0 || code[p] === '{' || code[p] === ',' || code[p] === '\n')) {
            if (fr.keys.has(id)) push('R04', f, line, '同一对象重复键 ' + id);
            else fr.keys.set(id, line);
          }
        }
        i = j - 1; continue;
      }
    }
  });

  // R05 WXSS 禁 prefers-color-scheme
  files.filter(f => /^miniprogram\/.*\.wxss$/.test(f)).forEach(f => {
    const code = stripCssComments(text(f));
    const re = /@media[^{]*prefers-color-scheme/g;
    let m;
    while ((m = re.exec(code))) push('R05', f, code.slice(0, m.index).split('\n').length, m[0].slice(0, 80));
  });

  // R06 无兜底 var(--*) 须在 miniprogram 真源有定义
  const defs = new Set();
  files.filter(f => /^miniprogram\/.*\.(wxss|wxml|js)$/.test(f)).forEach(f => {
    const re = /(--[A-Za-z0-9_-]+)\s*:/g;
    let m;
    while ((m = re.exec(text(f)))) defs.add(m[1]);
  });
  files.filter(f => /^miniprogram\/.*\.wxss$/.test(f)).forEach(f => {
    const code = stripCssComments(text(f));
    const re = /var\(\s*(--[A-Za-z0-9_-]+)\s*\)/g;
    let m;
    while ((m = re.exec(code))) {
      if (!defs.has(m[1])) push('R06', f, code.slice(0, m.index).split('\n').length, '未定义变量 ' + m[1] + '（无兜底）');
    }
  });

  // R07 禁恢复小程序更新日志入口/页/数据
  files.forEach(f => {
    if (cfg.forbiddenChangelogPaths.indexOf(f) >= 0) push('R07', f, 0, '禁用路径复活');
  });
  files.filter(f => f.startsWith('miniprogram/')).forEach(f => {
    const body = text(f);
    cfg.forbiddenChangelogTokens.forEach(t => {
      if (body.indexOf(t) >= 0) push('R07', f, 0, '出现禁用 token ' + t);
    });
  });

  // R08 脚本禁危险命令（字面量来自配置拼接，审计源码自身不触发）
  files.filter(f => /^scripts\/.*\.(js|sh)$/.test(f)).forEach(f => {
    const raw = text(f);
    const code = f.endsWith('.js') ? stripJsComments(raw) : raw.split('\n').filter(l => !/^\s*#/.test(l)).join('\n');
    cfg.forbiddenScriptCommands.forEach(cmd => {
      let at = code.indexOf(cmd);
      while (at >= 0) {
        push('R08', f, code.slice(0, at).split('\n').length, '禁用命令 ' + cmd);
        at = code.indexOf(cmd, at + cmd.length);
      }
    });
  });

  // R09 admin-web currentWeek 下划线入参契约（整 cfg 直传 ⇒ NaN 周次）
  files.filter(f => /^cloudfunctions\/admin-web\/.*\.js$/.test(f)).forEach(f => {
    stripJsComments(text(f)).split('\n').forEach((ln, i) => {
      if (/function\s+currentWeek\s*\(/.test(ln)) return;
      if (/(?:^|[^\w$])currentWeek\(\s*[A-Za-z_$][\w$]*\s*\)/.test(ln)) {
        push('R09', f, i + 1, ln.trim().slice(0, 120));
      }
    });
  });

  // R10 AGENTS.md 热入口 ≤80 行且无模板回流
  const agents = text('AGENTS.md');
  if (!agents) {
    push('R10', 'AGENTS.md', 0, '热入口缺失');
  } else {
    const n = agents.split('\n').length;
    if (n > cfg.agentsMaxLines) push('R10', 'AGENTS.md', 0, '行数 ' + n + ' > ' + cfg.agentsMaxLines);
    cfg.refluxTokens.forEach(t => {
      if (agents.indexOf(t) >= 0) push('R10', 'AGENTS.md', 0, '模板回流 ' + t);
    });
  }

  // 消融开关：仅供 scripts/evals 做「无铁律 vs 代码化」对照，真门禁配置不开。
  const off = new Set(cfg.disabledRules || []);
  const counted = {};
  hits.filter(h => !off.has(h.rule)).forEach(h => {
    const k = h.rule + '|' + h.file;
    (counted[k] || (counted[k] = [])).push(h);
  });
  const problems = [];
  Object.keys(counted).forEach(k => {
    const arr = counted[k];
    const rule = arr[0].rule, file = arr[0].file;
    const base = (cfg.baseline[rule] && cfg.baseline[rule][file]) || 0;
    if (arr.length > base) {
      problems.push(rule + ' :: ' + file + ' :: 新增 ' + (arr.length - base) + ' 处（基线 ' + base + ' / 现 ' + arr.length + '）例：' + arr[0].detail);
    }
  });
  return problems;
}

/** 真实文件集：共享原语唯一信号源（受跟踪 + 未跟踪，排除 gitignore）。 */
function collect() {
  const files = cf.sourceFiles(ROOT);
  const map = {};
  files.forEach(f => {
    if (!/\.(js|wxml|wxss|sh|md)$/.test(f)) return;
    try { map[f] = fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { /* 删除中的文件跳过 */ }
  });
  return { files, map };
}

module.exports = { audit, stripJsComments, stripCssComments, collect };

if (require.main === module) {
/* ================= 真实门禁 ================= */
const REAL = collect();
const problems = audit(REAL, CFG);
if (!problems.length) {
  console.log('  ✓ 10 条代码铁律：现行源码全绿（基线棘轮 ' +
    Object.values(CFG.baseline).reduce((s, o) => s + Object.values(o).reduce((a, b) => a + b, 0), 0) + ' 处存量容忍）');
} else {
  console.log('  ✗ 代码铁律未通过（' + problems.length + ' 项）：');
  problems.forEach(p => console.log('    · ' + p));
}

/* ================= 变异自证（全内存，写真文件零） ================= */
console.log('\n── 自证（改坏一处必须翻红）');
const BASE_AGENTS = ['# AGENTS.md', '> 热入口', '## 纪律', '- 禁 push main', ''].join('\n');
const BASE = {
  'AGENTS.md': BASE_AGENTS,
  'miniprogram/app.wxss': ':root { --bg: #fff; }\n.t-dark { --bg: #000; }\n',
  'miniprogram/components/probe/index.js': 'Component({\n  properties: { title: String },\n  methods: { m() { try { f(); } catch (e) { console.error(e); } } }\n});\n',
  'miniprogram/pages/probe/index.js': 'Page({ data: { a: 1 } });\n',
  'cloudfunctions/admin-web/lib/probe.js': 'const wk = week.currentWeek({ term_start: cfg.termStart, total_weeks: cfg.totalWeeks });\n',
  'scripts/probe.sh': 'echo ok\n'
};
function withFile(p, content) {
  const map = Object.assign({}, BASE);
  map[p] = content;
  return { files: Object.keys(map), map };
}
const GIT_ADD_A = 'git add' + ' -A';
const MUT = [
  { rule: 'R01', name: '组件 properties 加回 id', input: withFile('miniprogram/components/__mut01/index.js', 'Component({ properties: { id: String } });') },
  { rule: 'R02', name: '页面脚本加回 () => [] 默认', input: withFile('miniprogram/pages/__mut02/index.js', 'Page({ properties: { items: { type: Array, value: () => [] } } });') },
  { rule: 'R03', name: '新增空 catch', input: withFile('miniprogram/utils/__mut03.js', 'try { f(); } catch (e) {}') },
  { rule: 'R04', name: '对象塞重复键', input: withFile('miniprogram/pages/__mut04/index.js', 'Page({ data: { a: 1, a: 2 } });') },
  { rule: 'R05', name: 'WXSS 塞回 prefers-color-scheme', input: withFile('miniprogram/pages/__mut05/index.wxss', '@media (prefers-color-scheme: dark) { .a { color: #fff; } }') },
  { rule: 'R06', name: 'WXSS 引用未定义且无兜底的变量', input: withFile('miniprogram/pages/__mut06/index.wxss', '.a { color: var(--never-defined-probe); }') },
  { rule: 'R07', name: '恢复小程序更新日志数据文件', input: withFile('miniprogram/data/changelog.js', 'module.exports = {};') },
  { rule: 'R08', name: '脚本塞入危险命令', input: withFile('scripts/__mut08.sh', 'echo start\n' + GIT_ADD_A + '\n') },
  { rule: 'R09', name: 'admin-web 把整 cfg 直传 currentWeek', input: withFile('cloudfunctions/admin-web/lib/__mut09.js', 'const wk = week.currentWeek(cfg);\n') },
  { rule: 'R10', name: 'AGENTS.md 超过 80 行', input: withFile('AGENTS.md', 'x\n'.repeat(90)) },
  { rule: 'R10', name: 'AGENTS.md 模板回流', input: withFile('AGENTS.md', BASE_AGENTS + '\n> 见 `.codebuddy/skills/` 加载\n') }
];
let pass = 0, fail = 0;
function chk(cond, name) {
  if (cond) { pass++; console.log('  ✓ 抓到 → ' + name); }
  else { fail++; console.log('  ✗ 漏放 → ' + name); }
}
MUT.forEach(mu => {
  chk(audit(mu.input, CFG).some(p => p.indexOf(mu.rule + ' ::') === 0), mu.name);
});
chk(audit({ files: Object.keys(BASE), map: BASE }, CFG).length === 0, '好样本不误报（现行规则基线样本全绿）');

console.log('\n通过=' + pass + ' 失败=' + (fail + problems.length));
process.exit(problems.length || fail ? 1 : 0);
}
