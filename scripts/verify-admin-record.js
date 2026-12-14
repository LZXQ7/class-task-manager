#!/usr/bin/env node
/**
 * 三层脚手架之二：verify-admin-record.js —— 超管后台真实录屏（2026-12-14）
 * 本地 Express 内存沙箱（不连云、不碰线上）→ Chrome headless CDP 走概览/成员/统计/通知
 * → PNG 截图 → ffmpeg 合 720p H.264 MP4（≤20MB）→ finally 强关 Chrome 与端口释放校验。
 * 纯内存假数据，零线上数据库动作、零密钥外泄；产出 outputs/verify/<版本>/。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const VERSION = '1.0.9.45';
const OUT = path.join(ROOT, 'outputs', 'verify', VERSION);
const SHOT = path.join(OUT, 'screenshots');
const PUBLIC = path.join(ROOT, 'cloudfunctions', 'admin-web', 'public');
const EXPRESS = path.join(ROOT, 'cloudfunctions', 'admin-web', 'node_modules', 'express');
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 18945, CDP_PORT = 18946;
const VIEWS = [
  { key: 'overview', label: '概览' },
  { key: 'member', label: '成员' },
  { key: 'attendance', label: '统计' },
  { key: 'notice', label: '通知' }
];

/* ---------- 内存假数据（与线上完全隔离） ---------- */
const CLASSES = [
  { id: 1, name: '软件工程2301班', isDemo: 0, is_active: 1, memberCount: 42, boundCount: 40, sessionCount: 120, dutyCount: 86, totalWeeks: 20, status: 'ACTIVE', periodTime: [], mainRoom: '教三-301' },
  { id: 2, name: '软件工程2302班', isDemo: 0, is_active: 1, memberCount: 38, boundCount: 36, sessionCount: 112, dutyCount: 74, totalWeeks: 20, status: 'ACTIVE', periodTime: [], mainRoom: '教三-302' }
];
const MEMBERS = Array.from({ length: 8 }, (_, i) => ({
  id: i + 1, name: '同学' + (i + 1), studentNo: '260801000' + (i + 1), groupTag: i % 2 ? 'B' : 'A',
  role: i === 0 ? 'ADMIN' : 'MEMBER', isSuper: 0, position: i === 0 ? '班长' : '学生',
  bound: true, status: 'ACTIVE', lastDutyAt: '2026-12-10', dutyCount: 3 + i, note: ''
}));
const NOTICES = [
  { id: 1, title: '第16周值日安排', content: '请各位同学按时到岗', publisherName: '系统', createdAt: '2026-12-14 09:00', ackCount: 12, recipientCount: 42, canSeeAck: true, isPublisher: false, images: null, linkUrl: '', linkName: '', popup: 0, acked: 1 }
];
function apiData(url) {
  const p = url.split('?')[0];
  if (p === '/admin/api/me') return {
    ok: true, user: { memberName: '验收管理员', position: '超管', isSuper: true, studentNo: 'ADMIN001' },
    classes: CLASSES, perms: ['overview', 'members', 'leave', 'fee', 'notice', 'attendance', 'countdown', 'course', 'duty', 'swap', 'config', 'class', 'audit', 'speech', 'perm']
  };
  if (p === '/admin/api/overview') return { ok: true, data: { stats: { classCount: 2, memberCount: 80, boundCount: 76, sessionCount: 232, adminCount: 3, audit7d: 18 }, classes: CLASSES, notices: NOTICES } };
  if (p.indexOf('/admin/api/members') === 0) return { ok: true, data: { rows: MEMBERS, list: MEMBERS, total: 8, stats: { total: 8, bound: 8 } } };
  if (p.indexOf('/admin/api/attendance') === 0) return { ok: true, data: { rows: MEMBERS, stats: { total: 8, present: 7, late: 1 }, memberStats: MEMBERS } };
  if (p.indexOf('/admin/api/notice') === 0) return { ok: true, data: { rows: NOTICES, list: NOTICES, total: 1 } };
  if (p.indexOf('/admin/api/classes') === 0) return { ok: true, data: CLASSES };
  if (p.indexOf('/admin/api/leave') === 0 || p.indexOf('/admin/api/fee') === 0 || p.indexOf('/admin/api/duty') === 0) return { ok: true, data: { rows: [], list: [], total: 0, stats: {} } };
  if (p.indexOf('/admin/api/auth/') === 0) return { ok: true, data: {} };
  return { ok: true, data: {} };
}

/* ---------- Express 内存沙箱 ---------- */
function startServer() {
  return new Promise((resolve, reject) => {
    const express = require(EXPRESS);
    const app = express();
    app.use('/admin', express.static(PUBLIC, { index: 'index.html' }));
    app.all('/admin/api/*', (req, res) => {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(apiData(req.originalUrl)));
    });
    app.get('/admin', (req, res) => res.sendFile(path.join(PUBLIC, 'index.html')));
    app.get('/', (req, res) => res.redirect('/admin'));
    const srv = app.listen(PORT, '127.0.0.1', () => resolve(srv));
    srv.on('error', reject);
  });
}

/* ---------- CDP 极简客户端（Node 25 内置 WebSocket，不装 puppeteer/Playwright） ---------- */
class Cdp {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map();
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) {
        const { resolve, reject } = this.pending.get(m.id);
        this.pending.delete(m.id);
        m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
      }
    };
  }
  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('Runtime.evaluate: ' + JSON.stringify(r.exceptionDetails));
    return r.result && r.result.value;
  }
  async screenshot(file) {
    const r = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    return fs.statSync(file).size;
  }
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
async function httpJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}
async function waitCdp() {
  for (let i = 0; i < 40; i++) {
    try { const v = await httpJson('http://127.0.0.1:' + CDP_PORT + '/json/list'); const page = v.find((x) => x.type === 'page'); if (page) return page.webSocketDebuggerUrl; }
    catch (_) { /* 未就绪 */ }
    await sleep(250);
  }
  throw new Error('Chrome CDP 端口在超时内未就绪');
}

/* ---------- 主流程 ---------- */
let chrome = null, srv = null, ws = null;
(async () => {
  console.log('===== verify-admin-record：超管后台本地沙箱真实录屏 =====');
  fs.mkdirSync(SHOT, { recursive: true });
  if (!fs.existsSync(CHROME)) throw new Error('Chrome 不存在: ' + CHROME);
  srv = await startServer();
  console.log('  [OK] Express 内存沙箱启动 127.0.0.1:' + PORT + '（零线上连接）');
  const profile = path.join(require('os').tmpdir(), 'lzxq-admin-verify-' + process.pid);
  chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
    '--remote-debugging-port=' + CDP_PORT, '--user-data-dir=' + profile,
    '--window-size=1280,720', 'about:blank'
  ], { stdio: 'ignore' });
  const wsUrl = await waitCdp();
  ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  const cdp = new Cdp(ws);
  console.log('  [OK] Chrome headless CDP 已连接');
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/admin' });
  // 等主界面（导航出现）而非固定 sleep
  let ready = false;
  for (let i = 0; i < 40; i++) {
    try { ready = await cdp.evaluate("!!document.querySelector('.nav-item')"); } catch (_) { ready = false; }
    if (ready) break;
    await sleep(250);
  }
  if (!ready) throw new Error('后台主界面未就绪（导航未出现）—— mock 数据契约可能不匹配');
  console.log('  [OK] 后台主界面就绪（/api/me 内存会话）');

  const shots = [];
  for (let i = 0; i < VIEWS.length; i++) {
    const v = VIEWS[i];
    const clicked = await cdp.evaluate("(function(){var b=document.querySelector('[data-view=\"" + v.key + "\"]');if(b){b.click();return true}return false})()");
    if (!clicked) throw new Error('导航项未找到: ' + v.key);
    await sleep(900);
    const file = path.join(SHOT, String(i + 1).padStart(2, '0') + '-' + v.key + '.png');
    const size = await cdp.screenshot(file);
    shots.push({ view: v.key, label: v.label, file: path.relative(ROOT, file), bytes: size });
    console.log('  [OK] 截图 ' + v.label + ' → ' + path.basename(file) + ' (' + size + ' B)');
  }

  // ffmpeg 合成：复制成连续帧名 → 720p H.264
  shots.forEach((s, i) => fs.copyFileSync(path.join(SHOT, path.basename(s.file)), path.join(SHOT, 'frame-' + String(i + 1).padStart(2, '0') + '.png')));
  const mp4 = path.join(OUT, 'admin-demo.mp4');
  try {
    execFileSync('ffmpeg', ['-y', '-framerate', '1', '-i', path.join(SHOT, 'frame-%02d.png'),
      '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-t', '20', mp4], { stdio: 'pipe' });
  } catch (e) { throw new Error('ffmpeg 合成失败: ' + (e.stderr ? e.stderr.toString().slice(-400) : e.message)); }
  const mp4Size = fs.statSync(mp4).size;
  if (mp4Size < 1024 || mp4Size > 20 * 1024 * 1024) throw new Error('MP4 体积异常: ' + mp4Size);
  console.log('  [OK] ffmpeg 合成 720p MP4 → ' + path.basename(mp4) + ' (' + mp4Size + ' B)');

  // report.md：性能前后数字 + 录屏证据清单
  let perf = null;
  try { perf = JSON.parse(fs.readFileSync(path.join(OUT, 'perf-diff.json'), 'utf8')); } catch (_) { /* noop */ }
  const lines = [
    '# 1.0.9.45 实跑验证报告', '',
    '## 性能前后对比（bench-perf.js）', '',
    '| 指标 | 前 | 后 | 单位 |', '|---|---|---|---|'
  ];
  (perf ? perf.metrics : []).forEach((m) => lines.push('| ' + m.name + ' | ' + m.before + ' | ' + m.after + ' | ' + m.unit + ' |'));
  lines.push('', '## 后台录屏证据', '', '- 方式：Express 内存沙箱 + Chrome headless CDP + ffmpeg，零线上连接',
    '- 视频：`admin-demo.mp4`（720p H.264，' + mp4Size + ' B）', '- 关键帧：');
  shots.forEach((s) => lines.push('  - ' + s.label + ' → `screenshots/' + path.basename(s.file) + '`（' + s.bytes + ' B）'));
  lines.push('', '- 延迟采样 P50/P95/P99(ms)：' + (perf ? [perf.timing.P50, perf.timing.P95, perf.timing.P99].join('/') : 'n/a'));
  fs.writeFileSync(path.join(OUT, 'report.md'), lines.join('\n') + '\n');
  console.log('  [OK] report.md 已生成');
  console.log('==============================');
  console.log('admin 录屏闭环通过');
})().catch((e) => { console.error('[FAIL] verify-admin-record:', e.message); process.exitCode = 1; })
  .finally(async () => {
    if (ws) { try { ws.close(); } catch (_) {} }
    if (chrome && !chrome.killed) { try { chrome.kill('SIGKILL'); } catch (_) {} }
    if (srv) { try { srv.close(); } catch (_) {} }
    await sleep(400);
    // 端口释放校验
    const portFree = await new Promise((resolve) => {
      const t = http.get('http://127.0.0.1:' + CDP_PORT + '/json/version', (r) => { r.resume(); resolve(false); });
      t.on('error', () => resolve(true)); t.setTimeout(1200, () => { t.destroy(); resolve(true); });
    });
    console.log('  清理：Chrome 已强关、CDP 端口 ' + CDP_PORT + (portFree ? ' 已释放 [OK]' : ' 仍占用 [NG]'));
    if (!portFree) process.exitCode = 1;
  });
