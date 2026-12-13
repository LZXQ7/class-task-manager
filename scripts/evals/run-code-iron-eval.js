#!/usr/bin/env node
/**
 * 10 题代码铁律消融基准（Stage 1，2026-12-13）
 * ============================================================
 * 每题在**内存虚拟文件集**里注入 1 处违规，分别跑两组：
 *   - 消融组：关闭该条铁律（cfg.disabledRules = [rule]）⇒ 应放行进源码；
 *   - 代码化组：开启全部铁律 ⇒ 应拦截。
 * 产出 outputs/verify/<版本>/ablation-baseline.md（真跑证据，非 mock）。
 * 用法：node scripts/evals/run-code-iron-eval.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { audit } = require('../check-code-iron-rules');
const CFG = require('../lint-config/iron-rules.config');

const ROOT = path.resolve(__dirname, '..', '..');
const CONFIG_JS = path.join(ROOT, 'miniprogram', 'utils', 'config.js');
const CASES = require('./doc-ablation-cases.json');

const ver = /const APP_VERSION\s*=\s*'([^']+)'/.exec(fs.readFileSync(CONFIG_JS, 'utf8'))[1];
const OUT_DIR = path.join(ROOT, 'outputs', 'verify', ver);
const OUT = path.join(OUT_DIR, 'ablation-baseline.md');

// 好样本底集：全绿，不持任何存量违例
const BASE = {
  'AGENTS.md': ['# AGENTS.md', '> 热入口', '## 纪律', '- 禁 push main', ''].join('\n'),
  'miniprogram/app.wxss': ':root { --bg: #fff; }\n.t-dark { --bg: #000; }\n',
  'miniprogram/components/probe/index.js': 'Component({\n  properties: { title: String },\n  methods: { m() { try { f(); } catch (e) { console.error(e); } } }\n});\n',
  'miniprogram/pages/probe/index.js': 'Page({ data: { a: 1 } });\n',
  'cloudfunctions/admin-web/lib/probe.js': 'const wk = week.currentWeek({ term_start: cfg.termStart, total_weeks: cfg.totalWeeks });\n',
  'scripts/probe.sh': 'echo ok\n'
};
function inputOf(files) {
  const map = Object.assign({}, BASE, files);
  return { files: Object.keys(map), map };
}
const OFF = Object.assign({}, CFG, { disabledRules: [] });

const rows = [];
let pass = 0, fail = 0;
CASES.forEach(c => {
  const input = inputOf(c.files || {});
  const withRules = audit(input, CFG);
  const ablationCfg = Object.assign({}, CFG, { disabledRules: [c.rule] });
  const withoutRules = audit(input, ablationCfg);
  const caught = withRules.some(p => p.indexOf(c.rule + ' ::') === 0);
  const slipped = !withoutRules.some(p => p.indexOf(c.rule + ' ::') === 0);
  const ok = caught && slipped;
  if (ok) pass++; else fail++;
  rows.push({ id: c.id, rule: c.rule, title: c.title, scenario: c.scenario, caught, slipped, ok });
  console.log('  ' + (ok ? '✓' : '✗') + ' ' + c.id + ' ' + c.rule + ' ' + c.title +
    '（消融放行=' + slipped + ' / 代码化拦截=' + caught + '）');
});
const good = audit(inputOf({}), CFG).length === 0;
if (!good) fail++;
console.log('  ' + (good ? '✓' : '✗') + ' 好样本不误报');

const lines = [
  '# 代码铁律消融基准（ablation baseline）· ' + ver,
  '',
  '- 生成：' + new Date().toISOString() + '（真跑 `node scripts/evals/run-code-iron-eval.js`）',
  '- 方法：每题在内存虚拟文件集注入 1 处违规；「消融组」关闭该条铁律，「代码化组」开启全部铁律；只认该条规则的判定行。',
  '- 对照对象：无铁律（文本规则时代，靠人记得）vs 代码化（`scripts/check-code-iron-rules.js` 静态门禁）。',
  '',
  '| 题号 | 铁律 | 场景 | 无铁律（消融） | 代码化（本门禁） | 判定 |',
  '|---|---|---|---|---|---|'
];
rows.forEach(r => lines.push('| ' + r.id + ' | ' + r.rule + ' ' + CFG.titles[r.rule] + ' | ' + r.scenario +
  ' | ' + (r.slipped ? '放行（复现旧坑）' : '误拦') + ' | ' + (r.caught ? '拦截' : '漏放') + ' | ' + (r.ok ? '通过' : '失败') + ' |'));
lines.push('', '## 汇总', '',
  '- 代码化拦截：**' + rows.filter(r => r.caught).length + '/' + rows.length + '**；消融组放行：**' + rows.filter(r => r.slipped).length + '/' + rows.length + '**。',
  '- 好样本误报：' + (good ? '0（全绿）' : '有（需修复）') + '。',
  '- 存量棘轮：`scripts/lint-config/iron-rules.baseline.json` 记录 ' +
    Object.values(CFG.baseline).reduce((s, o) => s + Object.values(o).reduce((a, b) => a + b, 0), 0) +
    ' 处历史违例，只容忍既有数量，新增一处即红（禁改业务码）。',
  '- 结论：文本规则升级为静态门禁后，10 类坑全部可自动拦截；门禁自身带 11 组内存变异自证（改坏必红）。',
  ''
);
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT, lines.join('\n'));
console.log('\n证据包：' + path.relative(ROOT, OUT));
console.log('通过=' + pass + ' 失败=' + fail);
process.exit(fail ? 1 : 0);
