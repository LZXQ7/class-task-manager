#!/usr/bin/env node
/**
 * 12 合 1 核心热单体装配与自检脚本（Stage 4C · 2026-12-14）
 * ============================================================
 * 将 cloudfunctions/core/ + 唯一真源 cloudfunctions/common/ + 12 个业务模块源码
 * 装配到 .build/core/（受 .gitignore 保护，源码树零业务复制）。
 *
 * 用法：
 *   node scripts/build-core.js           装配至 .build/core/ 并运行自检
 *   node scripts/build-core.js --check   装配并严格自检（0 跨目录 require / 0 xlsx / 0 禁入模块 / 语法全过）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const CF = path.join(ROOT, 'cloudfunctions');
const BUILD_DIR = path.join(ROOT, '.build', 'core');

const ALLOWED_MODULES = [
  'auth', 'member', 'duty', 'schedule', 'adjust', 'class',
  'fee', 'config', 'stat', 'export', 'poster', 'media'
];
const FORBIDDEN_MODULES = ['admin-web', 'cron-weekly', 'ai-proxy', 'course', 'audit-receiver'];
const FORBIDDEN_DEPS = ['xlsx', 'express'];

function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1');
}

function copyModuleDir(modName, destDir) {
  const srcDir = path.join(CF, modName);
  fs.mkdirSync(destDir, { recursive: true });
  let count = 0;
  for (const ent of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === 'common' || ent.name === 'package-lock.json' || ent.name === 'package.json' || ent.name === 'config.json') {
      continue;
    }
    const sp = path.join(srcDir, ent.name);
    const dp = path.join(destDir, ent.name);
    if (ent.isDirectory()) {
      copyRecursive(sp, dp, true);
      count++;
    } else if (ent.isFile()) {
      if (ent.name.endsWith('.js')) {
        // 打包态把 ./common/ 静态改写为 ../../common/，零运行时钩子、零跨包逃逸
        const raw = fs.readFileSync(sp, 'utf8');
        const rewritten = raw.replace(/require\(\s*(['"])\.\/common\/([^'"]+)\1\s*\)/g, "require($1../../common/$2$1)");
        fs.writeFileSync(dp, rewritten, 'utf8');
      } else {
        fs.copyFileSync(sp, dp);
      }
      count++;
    }
  }
  return count;
}

function copyRecursive(src, dest, rewriteCommon) {
  fs.mkdirSync(dest, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === '.git') continue;
    const sp = path.join(src, ent.name);
    const dp = path.join(dest, ent.name);
    if (ent.isDirectory()) copyRecursive(sp, dp, rewriteCommon);
    else if (ent.isFile()) {
      if (rewriteCommon && ent.name.endsWith('.js')) {
        const raw = fs.readFileSync(sp, 'utf8');
        fs.writeFileSync(dp, raw.replace(/require\(\s*(['"])\.\.\/common\/([^'"]+)\1\s*\)/g, "require($1../../../common/$2$1)"), 'utf8');
      } else {
        fs.copyFileSync(sp, dp);
      }
    }
  }
}

function buildCore() {
  fs.rmSync(BUILD_DIR, { recursive: true, force: true });
  fs.mkdirSync(BUILD_DIR, { recursive: true });

  // 1. core 入口与配置
  for (const f of ['index.js', 'package.json', 'config.json']) {
    fs.copyFileSync(path.join(CF, 'core', f), path.join(BUILD_DIR, f));
  }

  // 2. 唯一真源 common/
  const commonDest = path.join(BUILD_DIR, 'common');
  fs.mkdirSync(commonDest, { recursive: true });
  const commonFiles = fs.readdirSync(path.join(CF, 'common')).filter((f) => fs.statSync(path.join(CF, 'common', f)).isFile());
  for (const f of commonFiles) {
    fs.copyFileSync(path.join(CF, 'common', f), path.join(commonDest, f));
  }

  // 3. 12 个业务模块（0 业务复制，装配期汇总）
  const modsRoot = path.join(BUILD_DIR, 'modules');
  fs.mkdirSync(modsRoot, { recursive: true });
  for (const m of ALLOWED_MODULES) {
    copyModuleDir(m, path.join(modsRoot, m));
  }

  return { buildDir: BUILD_DIR, commonCount: commonFiles.length, moduleCount: ALLOWED_MODULES.length };
}

function resolveInBuild(fromFile, spec) {
  const base = path.resolve(path.dirname(fromFile), spec);
  const cands = [base, base + '.js', base + '.json', path.join(base, 'index.js')];
  for (const c of cands) {
    try { if (fs.statSync(c).isFile()) return c; } catch (_e) { void _e; }
  }
  return null;
}

function verifyBuild(dir) {
  const problems = [];
  const normRoot = path.resolve(dir).replace(/\\/g, '/');

  // 1. package.json 依赖校验（0 xlsx / 0 express）
  const pkgPath = path.join(dir, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    problems.push('缺少 package.json');
  } else {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const deps = Object.keys(pkg.dependencies || {});
    for (const bad of FORBIDDEN_DEPS) {
      if (deps.includes(bad)) problems.push('package.json 混入禁用依赖: ' + bad);
    }
    for (const need of ['wx-server-sdk', 'mysql2', 'music-metadata']) {
      if (!deps.includes(need)) problems.push('package.json 缺少必需依赖: ' + need);
    }
  }

  // 2. 12 模块齐全 + 禁入 5 模块不存在
  const modsDir = path.join(dir, 'modules');
  const presentMods = fs.existsSync(modsDir) ? fs.readdirSync(modsDir) : [];
  for (const m of ALLOWED_MODULES) {
    if (!fs.existsSync(path.join(modsDir, m, 'index.js'))) {
      problems.push('缺少模块入口: modules/' + m + '/index.js');
    }
  }
  for (const bad of FORBIDDEN_MODULES) {
    if (presentMods.includes(bad)) problems.push('禁入模块混入构建产物: ' + bad);
  }

  // 3. 递归扫描所有 .js：语法校验 + 0 跨目录 require 逃逸 + 0 xlsx/express 引用 + 目标存在
  let jsCount = 0;
  let reqCount = 0;
  const REQ_RE = /require\(\s*['"]([^'"]+)['"]\s*\)/g;
  function walk(d) {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      if (ent.name === 'node_modules') continue;
      const fp = path.join(d, ent.name);
      if (ent.isDirectory()) walk(fp);
      else if (ent.name.endsWith('.js')) {
        jsCount++;
        const raw = fs.readFileSync(fp, 'utf8');
        try {
          new vm.Script(raw, { filename: fp });
        } catch (e) {
          problems.push('JS 语法错误 ' + path.relative(dir, fp) + ': ' + e.message);
        }
        const code = stripComments(raw);
        let m;
        REQ_RE.lastIndex = 0;
        while ((m = REQ_RE.exec(code)) !== null) {
          const spec = m[1];
          reqCount++;
          if (FORBIDDEN_DEPS.includes(spec) || spec.startsWith('xlsx/') || spec.startsWith('express/')) {
            problems.push('禁用依赖 require(' + spec + ') 出现在 ' + path.relative(dir, fp));
          }
          if (spec.startsWith('.')) {
            const resolved = resolveInBuild(fp, spec);
            if (!resolved) {
              problems.push('相对 require 目标不存在: ' + path.relative(dir, fp) + ' -> ' + spec);
            } else {
              const normRes = path.resolve(resolved).replace(/\\/g, '/');
              if (normRes !== normRoot && !normRes.startsWith(normRoot + '/')) {
                problems.push('跨构建目录 require 逃逸: ' + path.relative(dir, fp) + ' -> ' + spec);
              }
            }
          }
        }
      }
    }
  }
  walk(dir);

  // 4. 体积统计（未含 node_modules 的源码包体）
  let totalBytes = 0;
  (function sizeWalk(d) {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      if (ent.name === 'node_modules') continue;
      const fp = path.join(d, ent.name);
      if (ent.isDirectory()) sizeWalk(fp);
      else totalBytes += fs.statSync(fp).size;
    }
  })(dir);

  return { ok: problems.length === 0, problems, jsCount, reqCount, totalKB: Number((totalBytes / 1024).toFixed(1)) };
}

module.exports = { buildCore, verifyBuild, BUILD_DIR, ALLOWED_MODULES, FORBIDDEN_MODULES };

if (require.main === module) {
  const info = buildCore();
  const res = verifyBuild(BUILD_DIR);
  console.log('===== build-core：12 合 1 核心热单体装配与自检 =====');
  console.log('  输出目录: ' + path.relative(ROOT, BUILD_DIR));
  console.log('  模块数=' + info.moduleCount + ' / common文件数=' + info.commonCount +
    ' / JS文件数=' + res.jsCount + ' / 校验require=' + res.reqCount + ' / 源码体积=' + res.totalKB + ' KB');
  if (!res.ok) {
    console.error('✗ 自检失败（' + res.problems.length + ' 处）：');
    res.problems.forEach((p) => console.error('   · ' + p));
    process.exit(1);
  }
  console.log('✓ build-core 自检全绿（12 模块完整、0 跨目录 require、0 xlsx、0 禁入模块）');
  process.exit(0);
}
