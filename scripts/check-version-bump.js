#!/usr/bin/env node
/**
 * 门禁：版本号四段式递增规则与脚本自证（2026-12-07）
 * ============================================================
 * 判据：
 *   ① miniprogram/utils/config.js 的 APP_VERSION 必须是四段式 a.b.c.d，且末位严格在 0..99；
 *   ② scripts/bump-version.js 必须存在、导出纯函数 bumpVersion、支持 --dry-run 与写回 config.js；
 *   ③ 边界回放：1.0.9.35→36、1.0.9.98→99、1.0.9.99→1.0.10.0、1.0.10.0→1.0.10.1、1.0.10.99→1.0.11.0；
 *   ④ 非法输入必须翻红：末位 100、非四段式、非数字、空值、非字符串；
 *   ⑤ 变异自证：把真源脚本的三处关键逻辑改坏后回放必须至少错一组，证明用例有牙（M2）。
 *
 * 本门禁复用 bump-version.js 导出的纯函数作为唯一真源，不复制第二份递增逻辑（M1）。
 * 用法：node scripts/check-version-bump.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CONFIG = path.join(ROOT, 'miniprogram', 'utils', 'config.js');
const SCRIPT = path.join(ROOT, 'scripts', 'bump-version.js');

let pass = 0, fail = 0;
const ok = (name) => { pass++; console.log('  ✓ ' + name); };
const bad = (name, detail) => { fail++; console.log('  ✗ ' + name + (detail ? ' → ' + detail : '')); };
const check = (cond, name, detail) => cond ? ok(name) : bad(name, detail);

console.log('\n── ① APP_VERSION 格式 ──────────────────────────');
const cfg = fs.readFileSync(CONFIG, 'utf8');
const mm = /const APP_VERSION\s*=\s*'([^']+)'/.exec(cfg);
check(!!mm, 'config.js 中能定位 const APP_VERSION');
const ver = mm ? mm[1] : '';
const parts = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ver);
check(!!parts, 'APP_VERSION 为四段式 a.b.c.d', ver);
if (parts) {
  const d = Number(parts[4]);
  check(d >= 0 && d <= 99, 'APP_VERSION 末位严格在 0..99', '末位=' + d);
}

console.log('\n── ② 升版脚本在位 ──────────────────────────────');
check(fs.existsSync(SCRIPT), 'scripts/bump-version.js 存在');
let src = '';
try { src = fs.readFileSync(SCRIPT, 'utf8'); } catch (e) { src = ''; }
check(src.length > 500, '升版脚本非空壳');
check(/bumpVersion/.test(src) && /module\.exports/.test(src), '导出纯函数 bumpVersion');
check(src.indexOf('--dry-run') >= 0, '支持 --dry-run 预览');
check(src.indexOf('miniprogram') >= 0 && src.indexOf('config.js') >= 0, '写回唯一真源 config.js');

let mod = null;
try { mod = require('./bump-version.js'); } catch (e) { mod = null; }
check(!!mod && typeof mod.bumpVersion === 'function', '可 require 到 bumpVersion 纯函数');
const bump = mod && typeof mod.bumpVersion === 'function' ? mod.bumpVersion : () => { throw new Error('bumpVersion 不可用'); };

console.log('\n── ③ 边界与进位回放 ────────────────────────────');
const CASES = [
  ['1.0.9.35', '1.0.9.36'],
  ['1.0.9.98', '1.0.9.99'],
  ['1.0.9.99', '1.0.10.0'],
  ['1.0.10.0', '1.0.10.1'],
  ['1.0.10.99', '1.0.11.0']
];
CASES.forEach(([input, expected]) => {
  let got;
  try { got = bump(input); } catch (e) { got = 'THROW:' + e.message; }
  check(got === expected, '回放 ' + input + ' → ' + expected, '实际 ' + got);
});

console.log('\n── ④ 非法输入必须翻红 ──────────────────────────');
const INVALID = ['1.0.9.100', '1.0.9', '1.0.9.x', 'v1.0.9.35', '1.0.9.-1', '1.0.9.35.1', '', '  ', null, undefined, 123];
INVALID.forEach((v) => {
  let threw = false;
  try { bump(v); } catch (e) { threw = true; }
  check(threw, '拒绝非法版本 ' + JSON.stringify(v));
});

console.log('\n── ⑤ 变异自证（改坏真源必须翻红）──────────────');
// 把真源脚本的 CLI 尾部剥掉后在内存里 eval，避免碰真文件；
// 再对关键逻辑做字符串替换，确认至少一组回放会错 —— 证明上面的用例不是摆设。
function evalVariant(replacements) {
  let body = src;
  // shebang 不能进 new Function；CLI 入口也不需要（保留纯函数与导出即可）
  body = body.replace(/^#![^\n]*\n/, '');
  body = body.replace(/if \(require\.main === module\)[\s\S]*$/, '');
  for (const [from, to] of replacements) {
    if (body.indexOf(from) < 0) throw new Error('变异锚点不存在：' + from);
    body = body.replace(from, to);
  }
  const fakeModule = { exports: {} };
  return new Function('module', 'require', '__dirname', body + '\nreturn bumpVersion;')(
    fakeModule, require, __dirname
  );
}

const MUTATIONS = [
  {
    name: '变异1：去掉 99 进位（d===99 改成 d===100）',
    rep: [['if (d === 99) return', 'if (d === 100) return']],
    expectFail: '1.0.9.99'
  },
  {
    name: '变异2：末位不 +1（d + 1 改成 d）',
    rep: [['return a + \'.\' + b + \'.\' + c + \'.\' + (d + 1);', 'return a + \'.\' + b + \'.\' + c + \'.\' + d;']],
    expectFail: '1.0.9.35'
  },
  {
    name: '变异3：放开末位 100 校验（d > 99 改成 d > 999）',
    rep: [['d > 99', 'd > 999']],
    expectFail: '1.0.9.100'
  }
];
MUTATIONS.forEach((mut) => {
  let fn;
  try { fn = evalVariant(mut.rep); } catch (e) { bad(mut.name, '无法构造变异：' + e.message); return; }
  const inputs = mut.expectFail === '1.0.9.100'
    ? [mut.expectFail]
    : CASES.map((c) => c[0]);
  let caught = false;
  inputs.forEach((input) => {
    let got;
    try { got = fn(input); } catch (e) { got = 'THROW'; }
    const expected = CASES.find((c) => c[0] === input);
    if (mut.expectFail === '1.0.9.100') {
      // 放开校验后不应再抛错
      if (got !== 'THROW') caught = true;
    } else if (expected && got !== expected[1]) {
      caught = true;
    }
  });
  check(caught, mut.name + ' → 被用例抓住');
});

console.log('\n通过=' + pass + ' 失败=' + fail);
process.exit(fail ? 1 : 0);
