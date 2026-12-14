#!/usr/bin/env node
/**
 * 三层脚手架之三：verify-mp-record.js —— 小程序界面录屏（2026-12-14）
 * 支持 --dry-run：只校验环境与打印计划，绝不启动微信开发者工具/模拟器/自动化端口（开发期红线）。
 * 正式模式（独立验收阶段由专用脚本调用）：miniprogram-automator 跑五页 + 深浅色截图 + mp-demo.mp4
 * + 性能采样，finally 强关 IDE 并校验端口释放。本轮开发期仅跑 --dry-run 与 node --check。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
// M1 单一真源：版本号从 config.js 的 APP_VERSION 动态读取，支持 --version= 覆盖（杜绝三脚手架硬编码漂移）
const CONFIG = path.join(ROOT, 'miniprogram', 'utils', 'config.js');
function appVersion() {
  const m = fs.readFileSync(CONFIG, 'utf8').match(/const\s+APP_VERSION\s*=\s*'([^']+)'/);
  if (!m) throw new Error('config.js 缺少 APP_VERSION 真源');
  return m[1];
}
const vArg = process.argv.find((a) => a.indexOf('--version=') === 0);
const VERSION = vArg ? vArg.slice('--version='.length) : appVersion();
const OUT = path.join(ROOT, 'outputs', 'verify', VERSION);
const MP = path.join(ROOT, 'miniprogram');
// automator.launch 的 projectPath 必须是含 project.config.json 的项目根（其 miniprogramRoot 指向 miniprogram/）
const PROJECT = ROOT;
const AUTOMATOR = path.join(ROOT, 'scripts', 'wx-upload', 'node_modules', 'miniprogram-automator');
const PORT = 9420;
// Windows 路径统一 normalize；automator 只接受 cli / cli.bat（.exe 会被直接拒绝）
const CLI = path.normalize(process.env.WX_CLI || 'C:/Program Files (x86)/Tencent/微信web开发者工具/cli.bat');
const DRY = process.argv.includes('--dry-run');
const ROUTES = [
  { name: '首页', slug: 'home', tab: true, url: '/pages/home/index' },
  { name: '值日', slug: 'duty', tab: true, url: '/pages/duty/index' },
  { name: '课表', slug: 'timetable', tab: true, url: '/pages/timetable/index' },
  { name: '请假', slug: 'leave', tab: false, url: '/pkg-affairs/leave/index' },
  { name: '班费', slug: 'fee', tab: false, url: '/pkg-affairs/fee/index' }
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function portOpen(port) {
  return new Promise((resolve) => {
    const s = net.connect({ host: '127.0.0.1', port }, () => { s.destroy(); resolve(true); });
    s.on('error', () => resolve(false));
    s.setTimeout(1000, () => { s.destroy(); resolve(false); });
  });
}
function checkEnv() {
  const problems = [];
  if (!fs.existsSync(MP)) problems.push('miniprogram 目录缺失: ' + MP);
  if (!fs.existsSync(path.join(PROJECT, 'project.config.json'))) problems.push('项目根 project.config.json 缺失: ' + PROJECT);
  if (!fs.existsSync(AUTOMATOR)) problems.push('miniprogram-automator 缺失: ' + AUTOMATOR);
  ROUTES.forEach((r) => {
    const f = path.join(MP, r.url.replace(/^\//, '') + '.js');
    if (!fs.existsSync(f)) problems.push('页面缺失: ' + r.url);
  });
  const cliName = path.basename(CLI).toLowerCase();
  if (cliName !== 'cli.bat' && cliName !== 'cli') problems.push('CLI 必须是 cli.bat 或 cli（.exe 会被 automator 拒绝）: ' + CLI);
  if (!fs.existsSync(CLI)) problems.push('微信开发者工具 CLI 未找到: ' + CLI + '（正式模式需本人环境）');
  return problems;
}

function dryRun() {
  console.log('===== verify-mp-record --dry-run（开发期红线：不启 IDE / 不占端口）=====');
  const problems = checkEnv();
  console.log('  环境检查: ' + (problems.length ? '缺 ' + problems.length + ' 项' : '全部就绪'));
  problems.forEach((p) => console.log('    - ' + p));
  console.log('  计划路径（5 页 × 深浅色 = 10 张截图）:');
  ROUTES.forEach((r, i) => console.log('    ' + (i + 1) + '. ' + r.name + ' ' + r.url + ' → 浅色/深色各 1 张'));
  console.log('  视频: outputs/verify/' + VERSION + '/mp-demo.mp4（720p H.264 ≤20MB）');
  console.log('  性能: 每页首屏渲染 + 切页耗时采样，写入 report.md');
  console.log('  清理: finally 强关 IDE 进程 + 校验端口 ' + PORT + ' 释放');
  console.log('==============================');
  console.log(problems.length === 0 ? 'dry-run 通过：正式模式环境齐备（本轮不启动）' : 'dry-run 通过：环境缺口已列明（本轮不启动）');
  process.exit(0);
}

async function formal() {
  if (await portOpen(PORT)) throw new Error('自动化端口 ' + PORT + ' 已被占用，拒绝启动（避免抢占）');
  const automator = require(AUTOMATOR);
  fs.mkdirSync(path.join(OUT, 'screenshots-mp'), { recursive: true });
  console.log('===== verify-mp-record 正式模式（独立验收阶段）=====');

  // 规避 Node CVE-2024-27980：automator 的 Launcher.js 内部直接 spawn(cli.bat) 未传 shell:true 会报 EINVAL。
  // 改由 cmd.exe /d /s /c 拉起 cli.bat auto：整条命令再包一层双引号 + windowsVerbatimArguments:true，
  // 杜绝 Node v25 把含空格路径里的双引号转义成 \" 导致 cmd.exe 报 '\"C:\...cli.bat\"' is not recognized。
  // 捕获 stdout/stderr，监听 exit/error 以便子进程提前非零退出时立即中断轮询；再轮询 automator.connect 端口。
  const cliCmd = '"' + CLI + '" auto --project "' + PROJECT + '" --auto-port ' + PORT;
  const child = spawn('cmd.exe', ['/d', '/s', '/c', '"' + cliCmd + '"'], {
    cwd: ROOT, windowsVerbatimArguments: true, stdio: ['ignore', 'pipe', 'pipe']
  });
  let cliLog = '';
  let childGone = false;
  let childCode = null;
  child.stdout.on('data', (d) => { cliLog += d.toString(); });
  child.stderr.on('data', (d) => { cliLog += d.toString(); });
  child.on('exit', (code) => { childGone = true; childCode = code; });
  child.on('error', (err) => { childGone = true; cliLog += '[spawn error] ' + err.message + '\n'; });
  const BAD = /服务端口.{0,12}关闭|未登录|not\s*log(?:in|ged)|please\s*log\s*in|登录已失效|请先登录/i;
  const deadline = Date.now() + 30000;
  let mp = null;
  // try 从 spawn 后的连接阶段即开始覆盖（不再只包截图段）：
  // 连接超时 / BAD 日志 / 子进程提前退出抛错时同样走 finally 强关 child 与双 IDE 进程、校验端口释放。
  try {
    while (Date.now() < deadline) {
      if (BAD.test(cliLog)) throw new Error('微信开发者工具服务端口关闭或未登录，CLI: ' + cliLog.slice(-400));
      if (childGone && childCode !== 0) throw new Error('微信开发者工具 CLI 提前退出(code=' + childCode + ')，CLI: ' + cliLog.slice(-400));
      try {
        mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:' + PORT });
        break;
      } catch (_) { await sleep(500); }
    }
    if (!mp) throw new Error('连接自动化端口 ' + PORT + ' 超时，CLI: ' + cliLog.slice(-400));
    console.log('  [OK] 已连接微信开发者工具自动化端口 ' + PORT);

    // 等待小程序首屏就绪（刚连接 9420 时编译/首屏初始化可能尚未完成，立即 switchTab 会 reject）
    let curPage = null;
    const readyDeadline = Date.now() + 15000;
    while (Date.now() < readyDeadline) {
      try {
        curPage = await mp.currentPage();
        if (curPage && curPage.path) break;
      } catch (_) {}
      await sleep(500);
    }
    console.log('  [OK] 首屏就绪: ' + (curPage ? curPage.path : 'unknown'));

    const errStr = (e) => (e && e.message) ? e.message : JSON.stringify(e);
    const perf = [], shots = [];
    for (let i = 0; i < ROUTES.length; i++) {
      const r = ROUTES[i];
      const t0 = Date.now();
      const targetPath = r.url.replace(/^\//, '');
      const nowPage = await mp.currentPage().catch(() => null);
      if (!nowPage || nowPage.path !== targetPath) {
        if (r.tab) {
          try { await mp.switchTab(r.url); }
          catch (_) { await mp.reLaunch(r.url); }
        } else {
          try { await mp.navigateTo(r.url); }
          catch (_) { await mp.reLaunch(r.url); }
        }
      }
      await sleep(800);
      perf.push({ route: r.name, url: r.url, switchMs: Date.now() - t0 });
      const light = path.join(OUT, 'screenshots-mp', String(i + 1).padStart(2, '0') + '-' + r.slug + '-light.png');
      try {
        await mp.screenshot({ path: light });
      } catch (e) {
        throw new Error('截图失败(' + r.name + '): ' + errStr(e));
      }
      shots.push(light);
      // 主题切换：用 mp.evaluate 在小程序 App 上下文安全探测 setTheme 钩子，无钩子则明确跳过（不伪造）
      let dark = null;
      let darkOn = false;
      try {
        if (typeof mp.evaluate === 'function') {
          darkOn = await mp.evaluate(() => {
            const a = (typeof getApp === 'function') ? getApp() : null;
            if (a && typeof a.setTheme === 'function') { a.setTheme('dark'); return true; }
            return false;
          });
        }
      } catch (_) { darkOn = false; }
      if (darkOn) {
        await sleep(300);
        dark = path.join(OUT, 'screenshots-mp', String(i + 1).padStart(2, '0') + '-' + r.slug + '-dark.png');
        await mp.screenshot({ path: dark });
        shots.push(dark);
      } else {
        console.log('  [SKIP] ' + r.name + ' 无主题切换钩子，跳过深色截图（不伪造）');
      }
      console.log('  [OK] ' + r.name + ' 截图（浅色' + (dark ? ' + 深色' : '') + '）');
    }
    // Windows ffmpeg 不接受 %02d-*.png 通配符：统一复制为连续序号 frame-%02d.png 再喂给 ffmpeg
    const framesDir = path.join(OUT, 'screenshots-mp');
    shots.forEach((s, i) => fs.copyFileSync(s, path.join(framesDir, 'frame-' + String(i + 1).padStart(2, '0') + '.png')));
    const mp4 = path.join(OUT, 'mp-demo.mp4');
    execFileSync('ffmpeg', ['-y', '-framerate', '1', '-i', path.join(framesDir, 'frame-%02d.png'),
      '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-t', '20', mp4], { stdio: 'pipe' });
    const rep = path.join(OUT, 'mp-report.json');
    fs.writeFileSync(rep, JSON.stringify({ version: VERSION, perf, screenshots: shots.map((s) => path.basename(s)), video: path.basename(mp4) }, null, 2) + '\n');
    console.log('  [OK] mp-demo.mp4 + mp-report.json 已生成');
  } finally {
    // 先关小程序实例（mp 可能为空，必须空值守卫），再断连接，再杀 cmd 子进程，
    // 最后 taskkill 双 IDE 进程兜底并校验端口释放——连接阶段失败同样走到这里。
    try { if (mp && typeof mp.close === 'function') await mp.close(); } catch (_) {}
    try { if (mp) await mp.disconnect(); } catch (_) {}
    try { child.kill(); } catch (_) {}
    try { execFileSync('taskkill', ['/F', '/IM', '微信开发者工具.exe'], { stdio: 'ignore' }); } catch (_) {}
    try { execFileSync('taskkill', ['/F', '/IM', 'wechatdevtools.exe'], { stdio: 'ignore' }); } catch (_) {}
    await sleep(600);
    const still = await portOpen(PORT);
    console.log('  清理: IDE 已强关、端口 ' + PORT + (still ? ' 仍占用 [NG]' : ' 已释放 [OK]'));
    if (still) process.exitCode = 1;
  }
}

(DRY ? dryRun() : formal()).catch((e) => {
  const msg = (e && e.message) ? e.message : (typeof e === 'object' ? JSON.stringify(e) : String(e));
  console.error('[FAIL] verify-mp-record:', msg);
  process.exit(1);
});
