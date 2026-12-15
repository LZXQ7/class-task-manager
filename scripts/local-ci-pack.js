#!/usr/bin/env node
/**
 * 本地 miniprogram-ci 出包（**只出包、绝不上传**）
 * 用真实 miniprogram-ci 编译产物在 outputs/verify/<版本>/ 落盘 zip + 测速数据，
 * 供「涉及 miniprogram/ 的证据包附 miniprogram-ci 包体与测速数据」使用。
 * 不调用 ci.upload / ci.preview，不连 mp 后台，不碰微信开发者工具 / 模拟器 / 9420 端口。
 * 用法：node scripts/local-ci-pack.js [--version=1.0.9.56]
 */
'use strict';
const fs = require('fs');
const path = require('path');

// Node 25+ 暴露残缺的 globalThis.localStorage（无 getItem），miniprogram-ci 及其
// fork 出的 compiler 子进程会因此抛「r.getItem is not a function」。与 upload.mjs 同口径处理。
if (globalThis.localStorage && typeof globalThis.localStorage.getItem !== 'function') {
  delete globalThis.localStorage;
}
const WS_FLAG = '--no-experimental-webstorage';
if (!(process.env.NODE_OPTIONS || '').includes(WS_FLAG)) {
  process.env.NODE_OPTIONS = [process.env.NODE_OPTIONS, WS_FLAG].filter(Boolean).join(' ');
}

const ROOT = path.resolve(__dirname, '..');
const CI_DIR = path.join(__dirname, 'wx-upload');
const ci = require(path.join(CI_DIR, 'node_modules', 'miniprogram-ci'));

const CONFIG = path.join(ROOT, 'miniprogram', 'utils', 'config.js');
const cfg = fs.readFileSync(CONFIG, 'utf8');
const appVersion = /const\s+APP_VERSION\s*=\s*'([^']+)'/.exec(cfg);
if (!appVersion) throw new Error('config.js 缺 APP_VERSION 真源');
const vArg = process.argv.find((a) => a.indexOf('--version=') === 0);
const VERSION = vArg ? vArg.slice('--version='.length) : appVersion[1];
const OUT = path.join(ROOT, 'outputs', 'verify', VERSION);
const ZIP = path.join(OUT, 'miniprogram-ci.zip');
const METRICS = path.join(OUT, 'miniprogram-ci-metrics.json');
const KEY = process.env.WX_UPLOAD_KEY || '<YOUR_UPLOAD_KEY_PATH>';
const APPID = '<YOUR_APPID>';

if (!fs.existsSync(KEY)) throw new Error('本地 CI 密钥不存在：' + KEY);
fs.mkdirSync(OUT, { recursive: true });

const project = new ci.Project({
  appid: APPID,
  type: 'miniProgram',
  projectPath: ROOT,
  privateKeyPath: KEY,
  ignores: []
});

const t0 = Date.now();
ci.getCompiledResult({ project, setting: {}, includedMap: false }, ZIP).then((files) => {
  const elapsed = Date.now() - t0;
  const names = Object.keys(files || {});
  const zipBytes = fs.statSync(ZIP).size;
  const sourceBytes = names.reduce((n, k) => n + (files[k] && files[k].length ? files[k].length : 0), 0);
  const report = {
    version: VERSION,
    appid: APPID,
    generatedAt: new Date().toISOString(),
    method: 'miniprogram-ci.getCompiledResult（本地编译出包，未调用 upload/preview）',
    packMs: elapsed,
    compiledFiles: names.length,
    compiledSourceBytes: sourceBytes,
    zipBytes: zipBytes,
    zipPath: path.relative(ROOT, ZIP),
    note: '包体与测速来自真实 miniprogram-ci 编译产物；本脚本零上传、零线上连接、零 IDE 触碰。'
  };
  fs.writeFileSync(METRICS, JSON.stringify(report, null, 2) + '\n');
  // 校验 zip 真能解开（miniprogram-ci 内部子进程偶尔留下非 0 exitCode，出包本身已成功）
  const JSZip = require(path.join(CI_DIR, 'node_modules', 'jszip'));
  return JSZip.loadAsync(fs.readFileSync(ZIP)).then((z) => {
    const entries = Object.keys(z.files).length;
    if (entries < 10) throw new Error('出包 zip 条目异常：' + entries);
    console.log('[OK] miniprogram-ci 本地出包 ' + path.relative(ROOT, ZIP) + ' (' + zipBytes + ' B / ' + entries + ' 条目)');
    console.log('[OK] 编译文件 ' + names.length + ' 个 / 源码 ' + sourceBytes + ' B / 出包耗时 ' + elapsed + ' ms');
    console.log('[OK] 测速数据 ' + path.relative(ROOT, METRICS));
    process.exit(0);
  });
}).catch((e) => {
  console.error('[FAIL] local-ci-pack:', e && e.message ? e.message : e);
  process.exit(1);
});
