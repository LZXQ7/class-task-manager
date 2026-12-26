'use strict';
/**
 * 小程序页面 / 组件 / 工具路径唯一真源索引（Stage 4B · 2026-12-14）
 * ============================================================
 * 供门禁脚本与工具统一解析「主包 + 3 分包」物理路径与路由，避免各脚本重复硬编码旧路径（M1）。
 */
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const MP = path.join(ROOT, 'miniprogram');

/** 13 个迁入分包的页面 → 新目录（相对 miniprogram/） */
const PAGE_DIR = {
  home: 'pages/home',
  timetable: 'pages/timetable',
  duty: 'pages/duty',
  mine: 'pages/mine',
  classinfo: 'pages/classinfo',
  bind: 'pages/bind',
  roster: 'pkg-manage/roster',
  attendance: 'pkg-manage/attendance',
  'attendance-history': 'pkg-manage/attendance-history',
  classes: 'pkg-manage/classes',
  manual: 'pkg-manage/manual',
  speech: 'pkg-manage/speech',
  notice: 'pkg-affairs/notice',
  leave: 'pkg-affairs/leave',
  fee: 'pkg-affairs/fee',
  doc: 'pkg-affairs/doc',
  webview: 'pkg-affairs/webview',
  'tool-lottery': 'pkg-tools/tool-lottery',
  'tool-shuffle': 'pkg-tools/tool-shuffle',
  review: 'pkg-review'
};

/** 迁入分包的独占组件 → 新目录（相对 miniprogram/） */
const COMP_DIR = {
  'aura-card': 'pkg-manage/components/aura-card',
  'flip-detail': 'pkg-manage/components/flip-detail',
  'name-autocomplete': 'pkg-manage/components/name-autocomplete',
  'shared-element': 'pkg-manage/components/shared-element',
  'tool-source': 'pkg-tools/components/tool-source'
};

/** 迁入分包的独占工具 → 新路径（相对 miniprogram/） */
const UTIL_FILE = {
  'attendance-history-copy': 'pkg-manage/utils/attendance-history-copy.js',
  'date-quick': 'pkg-manage/utils/date-quick.js',
  morph: 'pkg-manage/utils/morph.js',
  'schedule-board-core': 'pkg-manage/utils/schedule-board-core.js',
  'schedule-gaps': 'pkg-manage/utils/schedule-gaps.js',
  'shared-element': 'pkg-manage/utils/shared-element.js',
  'fee-money': 'pkg-affairs/utils/fee-money.js',
  'random-tools': 'pkg-tools/utils/random-tools.js'
};

const SUBPACKAGE_ROOTS = ['pkg-manage', 'pkg-affairs', 'pkg-tools', 'pkg-review'];

function pageRel(name, file) {
  const dir = PAGE_DIR[name] || ('pages/' + name);
  return file ? (dir + '/' + file) : dir;
}
function pagePath(name, file) {
  return path.join(MP, pageRel(name, file || 'index.js'));
}
function pageRoute(name) {
  return '/' + pageRel(name, 'index');
}
function compRel(name, file) {
  const dir = COMP_DIR[name] || ('components/' + name);
  return file ? (dir + '/' + file) : dir;
}
function compPath(name, file) {
  return path.join(MP, compRel(name, file || 'index.js'));
}
function utilRel(name) {
  const key = String(name).replace(/\.js$/, '');
  return UTIL_FILE[key] || ('utils/' + key + '.js');
}
function utilPath(name) {
  return path.join(MP, utilRel(name));
}

function allAppPages(appJsonOrStr) {
  const cfg = typeof appJsonOrStr === 'string' ? JSON.parse(appJsonOrStr) : (appJsonOrStr || {});
  const out = Array.isArray(cfg.pages) ? cfg.pages.slice() : [];
  const subs = cfg.subpackages || cfg.subPackages || [];
  for (const sp of subs) {
    const root = (sp && sp.root || '').replace(/\/+$/, '');
    for (const p of ((sp && sp.pages) || [])) out.push(root + '/' + p);
  }
  return out;
}

module.exports = {
  ROOT, MP, PAGE_DIR, COMP_DIR, UTIL_FILE, SUBPACKAGE_ROOTS,
  pageRel, pagePath, pageRoute, compRel, compPath, utilRel, utilPath, allAppPages
};
