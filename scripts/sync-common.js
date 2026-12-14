#!/usr/bin/env node
/**
 * 部署前置：把 cloudfunctions/common 唯一真源按需物化进业务函数目录，或清理临时副本（Stage 4C 升级）
 * =========================================================================
 * 源码树仅保留唯一真源 cloudfunctions/common/（cloudfunctions/<fn>/common/ 已入 .gitignore）。
 * 用法：
 *   node scripts/sync-common.js --for <fn>[,<fn2>...]   仅物化指定函数的 common/（供单函数部署前打包）
 *   node scripts/sync-common.js --clean [<fn>...]       清理指定或全部非真源函数的 common/ 临时副本
 *   node scripts/sync-common.js --check                 校验源码树 0 残留副本且真源完整
 *   node scripts/sync-common.js --all                   物化全部非跳过业务函数（批量部署场景，用完请 --clean）
 */
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..', 'cloudfunctions');
const commonDir = path.join(root, 'common');
// ai-proxy 无依赖纯转发；core 由 scripts/build-core.js 独立装配至 .build/core/
const SKIP = ['ai-proxy', 'core'];

function allTargetFns() {
  return fs.readdirSync(root).filter((f) => {
    const p = path.join(root, f);
    return fs.statSync(p).isDirectory() && f !== 'common' && !f.startsWith('.') && SKIP.indexOf(f) < 0;
  }).sort();
}

function listCommonFiles() {
  if (!fs.existsSync(commonDir)) throw new Error('唯一真源目录缺失: ' + commonDir);
  return fs.readdirSync(commonDir).filter((f) => {
    const p = path.join(commonDir, f);
    return fs.statSync(p).isFile();
  }).sort();
}

function syncOne(fn) {
  const fnDir = path.join(root, fn);
  if (!fs.existsSync(fnDir) || !fs.statSync(fnDir).isDirectory()) {
    throw new Error('目标云函数目录不存在: ' + fn);
  }
  if (fn === 'common' || SKIP.indexOf(fn) >= 0) {
    throw new Error('不支持同步到该目录: ' + fn);
  }
  const dest = path.join(fnDir, 'common');
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  const files = listCommonFiles();
  for (const f of files) {
    fs.copyFileSync(path.join(commonDir, f), path.join(dest, f));
  }
  console.log('synced common ->', fn, '(' + files.length + ' files)');
  return files.length;
}

function cleanOne(fn) {
  const dest = path.join(root, fn, 'common');
  if (!fs.existsSync(dest)) return false;
  fs.rmSync(dest, { recursive: true, force: true });
  console.log('cleaned common <-', fn);
  return true;
}

function listLingeringCopies() {
  return fs.readdirSync(root).filter((f) => {
    if (f === 'common' || f.startsWith('.')) return false;
    const p = path.join(root, f);
    return fs.statSync(p).isDirectory() && fs.existsSync(path.join(p, 'common'));
  }).sort();
}

function main(argv) {
  const args = argv.slice(2);
  if (args.includes('--check')) {
    const srcFiles = listCommonFiles();
    const lingering = listLingeringCopies();
    if (lingering.length) {
      console.error('✗ 检测到残留 common/ 物理副本（' + lingering.length + ' 处）：' + lingering.join(', '));
      console.error('  请执行: node scripts/sync-common.js --clean');
      return 1;
    }
    console.log('✓ 源码树 0 份 common/ 副本残留（唯一真源 cloudfunctions/common/ 共 ' + srcFiles.length + ' 文件）');
    return 0;
  }

  const cleanIdx = args.indexOf('--clean');
  if (cleanIdx >= 0) {
    const raw = args[cleanIdx + 1] && !args[cleanIdx + 1].startsWith('--') ? args[cleanIdx + 1] : '';
    const targets = raw ? raw.split(',').map((s) => s.trim()).filter(Boolean) : listLingeringCopies();
    let n = 0;
    for (const fn of targets) {
      if (cleanOne(fn)) n++;
    }
    console.log('cleaned:', n, 'functions');
    return 0;
  }

  const forIdx = args.indexOf('--for');
  if (forIdx >= 0) {
    const raw = args[forIdx + 1];
    if (!raw || raw.startsWith('--')) {
      console.error('用法错误：--for 后必须提供云函数名（支持逗号分隔），如 --for adjust,media');
      return 1;
    }
    const targets = raw.split(',').map((s) => s.trim()).filter(Boolean);
    for (const fn of targets) syncOne(fn);
    console.log('done:', targets.length, 'functions');
    return 0;
  }

  if (args.includes('--all')) {
    const fns = allTargetFns();
    for (const fn of fns) syncOne(fn);
    console.log('done:', fns.length, 'functions (提示：部署完毕请执行 node scripts/sync-common.js --clean)');
    return 0;
  }

  console.log('用法:');
  console.log('  node scripts/sync-common.js --for <fn>[,<fn2>]  物化指定函数 common/（部署前打包用）');
  console.log('  node scripts/sync-common.js --clean [<fn>]      清理物化副本恢复 0 副本源码树');
  console.log('  node scripts/sync-common.js --check             校验源码树 0 副本且真源完整');
  console.log('  node scripts/sync-common.js --all               批量物化全部业务函数（用后 --clean）');
  return 0;
}

module.exports = { allTargetFns, listCommonFiles, syncOne, cleanOne, listLingeringCopies, SKIP };

if (require.main === module) {
  process.exit(main(process.argv));
}
