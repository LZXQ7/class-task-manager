#!/usr/bin/env node
/**
 * 门禁：verify-mp-record.js Windows cmd.exe 启动与 finally 清理防回归（2026-12-14）
 * ================================================================================
 * 针对独立验收退回的两处缺陷：
 *  1) spawn('cmd.exe') 漏 windowsVerbatimArguments / 漏 /d /s /c 外层引号 ⇒ Node v25 转义双引号，cmd 不识别含空格路径。
 *  2) try/finally 只包截图段，连接阶段抛错漏清理进程、mp 空值未守卫 ⇒ 端口与 IDE 残留。
 * 手法：静态断言 + 反向变异自证（改坏变红，M2）+ 含空格路径 cmd.exe 真实实测（仅 echo，不启 IDE / 不占 9420）。
 * 用法：node scripts/check-verify-mp-record.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const FILE = path.join(ROOT, 'scripts', 'verify-mp-record.js');
const SRC = fs.readFileSync(FILE, 'utf8');

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  [OK] ' + name); }
  else { fail++; failures.push(name); console.log('  [NG] ' + name + (extra === undefined ? '' : ' => ' + extra)); }
}

// 检测信号源必须锁具体实现结构（M2：禁用宽泛词代理）。每项锚点在 SRC 中必须唯一。
function detect(src) {
  const r = {};
  // 只看 spawn(...) 实参片段，排除注释里的同名词干扰（M2：信号源必须与防护目标同一集合）
  const iSpawn = src.indexOf('const child = spawn(');
  const jSpawn = iSpawn !== -1 ? src.indexOf('});', iSpawn) : -1;
  const spawnSeg = iSpawn !== -1 && jSpawn !== -1 ? src.slice(iSpawn, jSpawn) : '';
  r.verbatim = /windowsVerbatimArguments:\s*true/.test(spawnSeg);
  r.cmdFlags = /\['\/d',\s*'\/s',\s*'\/c',\s*'"'\s*\+\s*cliCmd\s*\+\s*'"'\]/.test(spawnSeg);
  r.exitHandler = /child\.on\('exit'/.test(src);
  r.errorHandler = /child\.on\('error'/.test(src);
  // try 必须出现在 deadline 之后、while 连接循环之前 ⇒ 连接阶段被 finally 覆盖
  const iDeadline = src.indexOf('const deadline');
  const iTry = src.indexOf('try {', iDeadline);
  const iWhile = src.indexOf('while (Date.now() < deadline)', iDeadline);
  r.tryWrapsConnect = iDeadline !== -1 && iTry !== -1 && iWhile !== -1 && iDeadline < iTry && iTry < iWhile;
  // finally 内 mp 空值守卫 + child.kill 必须位于截图段之后
  const iFinally = src.indexOf('} finally {');
  r.finallyGuard = iFinally !== -1
    && /if \(mp && typeof mp\.close === 'function'\)/.test(src.slice(iFinally))
    && /if \(mp\) await mp\.disconnect\(\)/.test(src.slice(iFinally));
  r.finallyKill = iFinally !== -1 && /child\.kill\(\)/.test(src.slice(iFinally));
  return r;
}

console.log('===== 门禁 verify-mp-record 启动/清理防回归 =====');
const D = detect(SRC);
check('spawn 传 windowsVerbatimArguments:true', D.verbatim);
check('cmd.exe 用 /d /s /c 且整条命令再包一层引号', D.cmdFlags);
check('监听 child exit 事件（提前退出可中断轮询）', D.exitHandler);
check('监听 child error 事件（spawn 失败可见）', D.errorHandler);
check('try 覆盖连接等待循环（finally 包住启动/连接阶段）', D.tryWrapsConnect);
check('finally 对 mp 做空值守卫', D.finallyGuard);
check('finally 内强杀 cmd 子进程', D.finallyKill);

// 反向变异自证：每处改坏后对应探针必须翻 false（否则判据是假的）
const MUTANTS = [
  { name: '去掉 windowsVerbatimArguments', key: 'verbatim', from: 'windowsVerbatimArguments: true', to: 'windowsVerbatimArguments: false' },
  { name: '改回 /c 且去掉外层引号', key: 'cmdFlags', from: "['/d', '/s', '/c', '\"' + cliCmd + '\"']", to: "['/c', cliCmd]" },
  { name: '去掉 exit 监听', key: 'exitHandler', from: "child.on('exit'", to: "child.once('_exit'" },
  { name: '去掉 error 监听', key: 'errorHandler', from: "child.on('error'", to: "child.once('_error'" },
  { name: '去掉连接阶段的 try 包裹', key: 'tryWrapsConnect', from: '  try {\n    while (Date.now() < deadline)', to: '  while (Date.now() < deadline)' },
  { name: '去掉 mp 空值守卫', key: 'finallyGuard', from: "if (mp && typeof mp.close === 'function')", to: "if (typeof mp.close === 'function')" },
  { name: '去掉 finally 内 child.kill', key: 'finallyKill', from: '    try { child.kill(); } catch (_) {}', to: '    /* child.kill removed */' }
];
MUTANTS.forEach((m) => {
  const n = SRC.split(m.from).length - 1;
  if (n !== 1) { check('变异锚点唯一: ' + m.name, false, '出现 ' + n + ' 次'); return; }
  check('变异自证: ' + m.name, detect(SRC.replace(m.from, m.to))[m.key] === false);
});

// 含空格路径 cmd.exe 真实实测：与生产 spawn 完全相同的参数组合，仅 echo 一个含空格路径，不启 IDE / 不占端口。
(function realCmdTest() {
  if (process.platform !== 'win32') { console.log('  [SKIP] 非 Windows，跳过 cmd.exe 实测'); return; }
  // 纯 ASCII 含空格路径：cmd.exe 中文路径输出走 GBK 会乱码，测引号转义不必掺编码问题
  const expect = 'C:/Program Files/Tencent/WeChatWebDevTools/cli.bat';
  let res;
  try {
    res = spawnSync('cmd.exe', ['/d', '/s', '/c', '"' + 'echo ' + expect + '"'], {
      cwd: ROOT, windowsVerbatimArguments: true, encoding: 'utf8', timeout: 10000
    });
  } catch (e) { check('cmd.exe 含空格路径实测', false, e.message); return; }
  const out = (res.stdout || '').trim().replace(/^"|"$/g, '');
  check('cmd.exe /d /s /c + 外层引号 + windowsVerbatimArguments 实测含空格路径',
    res.status === 0 && out === expect, 'status=' + res.status + ' out=' + out);
})();

console.log('===================================================');
console.log('门禁结果 通过=' + pass + ' 失败=' + fail);
if (fail) { console.log('失败项:' + failures.join(' ')); process.exit(1); }
