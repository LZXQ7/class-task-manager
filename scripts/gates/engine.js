'use strict';
/**
 * 共享声明式门禁引擎（Stage 3 · 2026-12-14）
 * ------------------------------------------------------------
 * 统一承载由纯静态 check-*.js 合并而来的分域套件（check-suite-*.js）：
 *   1. 单进程内共享只读文件缓存（消除 100+ 份重复 readFileSync）；
 *   2. 隔离每条规则的退出码（exit 拦截而不中止整个套件）与 stdout 标记计数；
 *   3. 暴露常用源码剥注释与块提取原语，供新旧规则共用；
 *   4. 任一规则失败立即输出规则 ID 与错误详情，并使套件以非 0 退出。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const MINI = path.join(ROOT, 'miniprogram');

const fileCache = new Map();
function readCached(absPath, enc) {
  if (enc !== 'utf8' && enc !== 'utf-8') return fs.readFileSync(absPath, enc);
  const key = path.resolve(absPath);
  if (!fileCache.has(key)) fileCache.set(key, fs.readFileSync(key, 'utf8'));
  return fileCache.get(key);
}

// 只读缓存代理 fs：单进程跑多条规则时复用同一份文件内容，避免重复磁盘 I/O
const cachedFs = new Proxy(fs, {
  get(target, prop) {
    if (prop === 'readFileSync') {
      return (p, opt) => {
        const enc = typeof opt === 'string' ? opt : (opt && opt.encoding);
        if (enc === 'utf8' || enc === 'utf-8') return readCached(String(p), 'utf8');
        return target.readFileSync(p, opt);
      };
    }
    const v = target[prop];
    return typeof v === 'function' ? v.bind(target) : v;
  }
});

class RuleExit extends Error {
  constructor(code) {
    super('RULE_EXIT_' + code);
    this.isRuleExit = true;
    this.code = Number(code) || 0;
  }
}

const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
const stripXml = (s) => s.replace(/<!--[\s\S]*?-->/g, '');
const stripCss = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

function makeEnv() {
  const logs = [];
  const fakeConsole = {
    log: (...a) => logs.push(a.map(String).join(' ')),
    warn: (...a) => logs.push(a.map(String).join(' ')),
    error: (...a) => logs.push(a.map(String).join(' '))
  };
  const fakeProcess = new Proxy(process, {
    get(target, prop) {
      if (prop === 'exit') return (code) => { throw new RuleExit(code || 0); };
      const v = target[prop];
      return typeof v === 'function' ? v.bind(target) : v;
    }
  });
  return {
    ROOT,
    MINI,
    fs: cachedFs,
    path,
    read: (rel) => readCached(path.join(ROOT, rel), 'utf8'),
    readM: (rel) => readCached(path.join(MINI, rel), 'utf8'),
    stripJs,
    stripXml,
    stripCss,
    console: fakeConsole,
    process: fakeProcess,
    logs
  };
}

async function runSuite(suiteName, rules) {
  const quiet = process.argv.includes('--quiet');
  const onlyArg = process.argv.find((a) => a.indexOf('--only=') === 0);
  const only = onlyArg ? onlyArg.slice('--only='.length) : '';
  const list = only ? rules.filter((r) => r[0] === only) : rules;
  if (only && !list.length) {
    console.error('[' + suiteName + '] 未找到规则: ' + only);
    process.exit(1);
  }
  let pass = 0;
  let fail = 0;
  let okMarks = 0;
  let mutMarks = 0;
  const failures = [];
  const perRule = [];

  for (const [id, fn] of list) {
    const env = makeEnv();
    let code = 0;
    let err = null;
    try {
      await fn(env.fs, env.path, env.ROOT, env.console, env.process, env);
    } catch (e) {
      if (e && e.isRuleExit) code = e.code;
      else { code = 1; err = e; }
    }
    const text = env.logs.join('\n');
    const ok = (text.match(/(?:✓|✔|\[OK\]|PASS)/g) || []).length;
    const mut = (text.match(/(?:抓到|抓住|变异被抓|变异\d+|被.*抓)/g) || []).length;
    okMarks += ok;
    mutMarks += mut;
    perRule.push({ id, code, ok, mut });
    if (code === 0) {
      pass += 1;
      if (!quiet) console.log('  ✓ ' + id + ' (ok=' + ok + ' mut=' + mut + ')');
    } else {
      fail += 1;
      failures.push({ id, err, tail: text.trim().split('\n').slice(-10).join('\n') });
      console.log('  ✗ ' + id + ' (exit=' + code + ')');
      if (err) console.log('    ' + (err.stack || err.message));
      if (text.trim()) console.log(text.trim().split('\n').slice(-10).map((l) => '    ' + l).join('\n'));
    }
  }

  // 输出与既有 runner 统计兼容的标记行（保留完整汇总，不丢计数）
  if (process.argv.includes('--json')) {
    console.log('__JSON__' + JSON.stringify({ suiteName, pass, fail, okMarks, mutMarks, perRule }));
  }
  console.log('[' + suiteName + '] 规则 通过=' + pass + ' 失败=' + fail + ' 断言标记=' + okMarks + ' 变异标记=' + mutMarks);
  if (fail > 0) process.exit(1);
}

module.exports = { ROOT, MINI, runSuite, readCached, stripJs, stripXml, stripCss };
