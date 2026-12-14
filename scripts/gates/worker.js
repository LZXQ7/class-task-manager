'use strict';
/**
 * 常驻门禁 Worker 子进程（Stage 3 · 2026-12-14）
 * ------------------------------------------------------------
 * 供 scripts/run-gates-parallel.js 复用：避免 Windows 连续 spawn 上百个 node 进程
 * 的冷启动开销。每个脚本在独立 Module 作用域中编译执行，拦截 process.exit 并捕获 stdout，
 * 跑完清理本次新增的业务模块 require.cache，保证脚本间零状态污染。
 */
const fs = require('fs');
const path = require('path');
const Module = require('module');

const ROOT = path.resolve(__dirname, '..', '..');
const SCRIPTS_DIR = path.join(ROOT, 'scripts');

class ExitTrap extends Error {
  constructor(code) {
    super('EXIT_' + code);
    this.isExitTrap = true;
    this.code = Number(code) || 0;
  }
}

const origLog = console.log;
const origWarn = console.warn;
const origErr = console.error;
const origExit = process.exit;

function runInProcess(file) {
  const fullPath = path.join(SCRIPTS_DIR, file);
  const src = fs.readFileSync(fullPath, 'utf8').replace(/^#![^\n]*\n/, '');
  const logs = [];
  const beforeCache = new Set(Object.keys(require.cache));
  const t0 = Date.now();
  let code = 0;

  console.log = (...a) => logs.push(a.map(String).join(' '));
  console.warn = (...a) => logs.push(a.map(String).join(' '));
  console.error = (...a) => logs.push(a.map(String).join(' '));
  process.exit = (c) => { throw new ExitTrap(c || 0); };
  process.exitCode = 0;

  try {
    const mod = new Module(fullPath, module);
    mod.filename = fullPath;
    mod.paths = Module._nodeModulePaths(path.dirname(fullPath));
    mod._compile(src, fullPath);
    if (process.exitCode) code = Number(process.exitCode) || 1;
  } catch (e) {
    if (e && e.isExitTrap) code = e.code;
    else {
      code = 1;
      logs.push(String(e && (e.stack || e.message) || e));
    }
  } finally {
    console.log = origLog;
    console.warn = origWarn;
    console.error = origErr;
    process.exit = origExit;
    process.exitCode = 0;
    for (const k of Object.keys(require.cache)) {
      if (!beforeCache.has(k)) delete require.cache[k];
    }
  }
  return { file, code, ms: Date.now() - t0, out: logs.join('\n') };
}

process.on('message', (msg) => {
  if (!msg || !msg.file) return;
  const res = runInProcess(msg.file);
  process.send(res);
});
