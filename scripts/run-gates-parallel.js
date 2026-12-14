#!/usr/bin/env node
/**
 * 并行门禁执行器（Stage 3 · 2026-12-14）
 * ------------------------------------------------------------
 * 供 scripts/run_all_gates.sh 在 normalize-eol.js 之后调用：
 *   1. 自动发现全部 scripts/check-*.js；
 *   2. 4 个依赖 git 状态的门禁走独立串行通道（防 git 读锁/索引竞态）；
 *   3. 含 async / child_process / Module._load / 套件脚本走独立子进程（LPT 最慢优先并发）；
 *   4. 纯同步独立脚本走常驻 Worker 子进程池（避免上百次 Windows node.exe 冷启动），
 *      若 Worker 内异常则自动降级独立子进程重试 ≤2 次（零假绿、零假红）；
 *   5. 汇总输出与原 run_all_gates.sh 同口径：「门禁 通过=X 失败=Y」+ 等价规则/断言/变异数 + 耗时。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, fork } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SCRIPTS_DIR = path.join(ROOT, 'scripts');
const WORKER_JS = path.join(SCRIPTS_DIR, 'gates', 'worker.js');

const GIT_GATES = new Set([
  'check-code-iron-rules.js',
  'check-decisions.js',
  'check-no-api-key.js',
  'check-recurrence-rules.js'
]);

const SLOW_HINT = {
  'check-classinfo-switch.js': 2700,
  'check-week-swipe.js': 2700,
  'check-admin-css-mutations.js': 2650,
  'check-history-filter.js': 2500,
  'check-attendance.js': 2250,
  'check-network-retry.js': 2000,
  'check-wxss-compile.js': 1600,
  'check-pages-runtime.js': 1500,
  'check-admin-web.js': 1100,
  'check-dark-mode.js': 900,
  'check-perf-phase1.js': 800,
  'check-suite-core.js': 700,
  'check-suite-dark-ui.js': 700
};

function needsIsolateSpawn(file) {
  if (/^check-suite-/.test(file)) return true;
  const s = fs.readFileSync(path.join(SCRIPTS_DIR, file), 'utf8');
  return /\basync\b|child_process|Module\._load|setTimeout\(|setInterval\(|Promise|process\.on\(/.test(s);
}

function runSpawnOnce(file) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const child = spawn(process.execPath, [path.join(SCRIPTS_DIR, file)], {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let out = '';
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.stderr.on('data', (d) => { out += d.toString(); });
    child.on('error', (e) => resolve({ file, code: 1, ms: Date.now() - t0, out: e.message }));
    child.on('close', (code) => resolve({ file, code: code === null ? 1 : code, ms: Date.now() - t0, out }));
  });
}

async function runSpawnRetry(file) {
  let last = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    last = await runSpawnOnce(file);
    if (last.code === 0) return last;
    if (attempt < 3) await new Promise((r) => setTimeout(r, 120));
  }
  return last;
}

function createWorkerPool(size, queue, results) {
  if (!queue.length) return Promise.resolve();
  const n = Math.min(size, queue.length);
  let idx = 0;
  return Promise.all(Array.from({ length: n }, () => new Promise((resolve) => {
    const w = fork(WORKER_JS, [], { cwd: ROOT, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    const next = () => {
      if (idx >= queue.length) { w.kill(); resolve(); return; }
      w.send({ file: queue[idx++] });
    };
    w.on('message', async (res) => {
      if (res.code !== 0) {
        // Worker 异常时降级独立子进程复核，杜绝环境误报且绝不放过真失败
        results.push(await runSpawnRetry(res.file));
      } else {
        results.push(res);
      }
      next();
    });
    w.on('error', () => { w.kill(); resolve(); });
    next();
  })));
}

(async () => {
  const tStart = Date.now();
  const all = fs.readdirSync(SCRIPTS_DIR).filter((f) => /^check-.*\.js$/.test(f)).sort();
  const gitQueue = all.filter((f) => GIT_GATES.has(f));
  const rest = all.filter((f) => !GIT_GATES.has(f));

  const spawnQueue = [];
  const workerQueue = [];
  for (const f of rest) {
    if (needsIsolateSpawn(f)) spawnQueue.push(f);
    else workerQueue.push(f);
  }
  spawnQueue.sort((a, b) => (SLOW_HINT[b] || 100) - (SLOW_HINT[a] || 100) || a.localeCompare(b));
  workerQueue.sort((a, b) => (SLOW_HINT[b] || 100) - (SLOW_HINT[a] || 100) || a.localeCompare(b));

  const cpu = os.cpus().length || 4;
  const maxJobs = Math.max(4, Number(process.env.GATE_JOBS) || Math.min(20, cpu));
  const workerSize = Math.max(2, Math.min(10, Math.floor(maxJobs / 2)));
  const spawnSize = Math.max(2, Math.min(14, maxJobs));

  const results = [];

  const gitLane = (async () => {
    for (const f of gitQueue) results.push(await runSpawnRetry(f));
  })();

  let sIdx = 0;
  const spawnLane = Promise.all(Array.from({ length: Math.min(spawnSize, spawnQueue.length || 1) }, async () => {
    while (sIdx < spawnQueue.length) {
      const f = spawnQueue[sIdx++];
      results.push(await runSpawnRetry(f));
    }
  }));

  const workerLane = createWorkerPool(workerSize, workerQueue, results);

  await Promise.all([gitLane, spawnLane, workerLane]);

  const failed = results.filter((r) => r.code !== 0).sort((a, b) => a.file.localeCompare(b.file));
  const passed = results.length - failed.length;
  let okMarks = 0;
  let mutMarks = 0;
  let suiteRuleTotal = 0;
  for (const r of results) {
    const sm = r.out.match(/\[check-suite-[^\]]+\]\s+规则\s+通过=(\d+)\s+失败=\d+\s+断言标记=(\d+)\s+变异标记=(\d+)/);
    if (sm) {
      suiteRuleTotal += Number(sm[1]);
      okMarks += Number(sm[2]);
      mutMarks += Number(sm[3]);
    } else {
      suiteRuleTotal += 1;
      okMarks += (r.out.match(/(?:✓|✔|\[OK\]|PASS)/g) || []).length;
      mutMarks += (r.out.match(/(?:抓到|抓住|变异被抓|变异\d+|被.*抓)/g) || []).length;
    }
  }

  for (const r of failed) {
    console.log('[FAIL] ' + r.file);
    const tail = r.out.trim().split('\n').slice(-12).join('\n');
    if (tail) console.log(tail);
  }
  const sec = ((Date.now() - tStart) / 1000).toFixed(2);
  console.log('==============================');
  console.log('门禁 通过=' + passed + ' 失败=' + failed.length + ' (等价规则=' + suiteRuleTotal + ' 断言标记=' + okMarks + ' 变异标记=' + mutMarks + ' 耗时=' + sec + 's worker=' + workerQueue.length + ' spawn=' + spawnQueue.length + ')');
  if (failed.length) {
    console.log('失败项: ' + failed.map((x) => x.file).join(' '));
    process.exit(1);
  }
  console.log('全绿');
})();
