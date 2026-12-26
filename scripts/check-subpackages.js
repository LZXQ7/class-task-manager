#!/usr/bin/env node
/**
 * 门禁：Stage 4B 前端 4 分包结构、体积、路由死链与跨包隔离守卫（2026-12-14）
 * ==============================================================================
 * 校验 6 项硬契约 + 5 组内存变异自证（改坏必翻红，M2）：
 *   ① 5 个 tabBar 页 + pages/bind/index 留在主包，3 分包（pkg-manage/pkg-affairs/pkg-tools）全部 19 页物理存在；
 *   ② 主包未压缩源码 ≤ 1,460 KB（较整包降 ≥ 33%），每个分包 < 2 MB；
 *   ③ 全仓 0 旧路由/导航死链、0 usingComponents 死链、0 相对 require 死链（含 config.js NOTICE_PAGE）；
 *   ④ 0 主包反向引用分包、0 分包跨分包互引；
 *   ⑤ app.json preloadRule 全部触发页与目标分包合法且覆盖 home/classinfo/mine；
 *   ⑥ scripts/lib/mp-paths.js 真源映射与磁盘文件 100% 一致。
 * 用法：node scripts/check-subpackages.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const mpPaths = require('./lib/mp-paths');

const ROOT = path.resolve(__dirname, '..');
const MP = path.join(ROOT, 'miniprogram');
const MAIN_MAX_BYTES = 1460 * 1024;
const SUB_MAX_BYTES = 2 * 1024 * 1024;
const MIN_DROP_RATIO = 0.33;

function walk(dir, acc) {
  const out = acc || [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

function stripJsComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
}

function resolveJsFile(absBase) {
  const cands = [absBase, absBase + '.js', path.join(absBase, 'index.js')];
  return cands.find((p) => fs.existsSync(p) && fs.statSync(p).isFile()) || null;
}

function pkgOfRel(rel, subRoots) {
  const norm = rel.replace(/\\/g, '/').replace(/^\//, '');
  for (const r of subRoots) {
    if (norm === r || norm.startsWith(r + '/')) return r;
  }
  return 'main';
}

function collectState() {
  const appJson = JSON.parse(fs.readFileSync(path.join(MP, 'app.json'), 'utf8'));
  const subpkgs = appJson.subpackages || appJson.subPackages || [];
  const subRoots = subpkgs.map((s) => s.root).filter(Boolean);
  const allAbs = walk(MP);
  const files = {};
  const sizes = {};
  for (const abs of allAbs) {
    const rel = path.relative(MP, abs).replace(/\\/g, '/');
    sizes[rel] = fs.statSync(abs).size;
    if (/\.(js|json|wxml|wxss)$/.test(rel)) {
      files[rel] = fs.readFileSync(abs, 'utf8');
    }
  }
  return { appJson, subpkgs, subRoots, files, sizes };
}

function audit(S) {
  const errs = [];
  const appJson = S.appJson || {};
  const subpkgs = S.subpkgs || [];
  const subRoots = S.subRoots || [];
  const files = S.files || {};
  const sizes = S.sizes || {};

  const mainPages = Array.isArray(appJson.pages) ? appJson.pages : [];
  const tabPages = ((appJson.tabBar && appJson.tabBar.list) || []).map((x) => x.pagePath);
  const allPages = new Set(mainPages);
  const dupPages = [];

  for (const sp of subpkgs) {
    for (const p of (sp.pages || [])) {
      const full = sp.root + '/' + p;
      if (allPages.has(full)) dupPages.push(full);
      allPages.add(full);
    }
  }

  // ① tabBar + bind 在主包 & 3 分包存在 & 19 页文件齐
  for (const tp of tabPages) {
    if (!mainPages.includes(tp)) errs.push('tabBarInMain: tabBar页不在主包 ' + tp);
  }
  if (!mainPages.includes('pages/bind/index')) errs.push('bindInMain: pages/bind/index 必须留在主包');
  for (const reqRoot of ['pkg-manage', 'pkg-affairs', 'pkg-tools', 'pkg-review']) {
    if (!subRoots.includes(reqRoot)) errs.push('subpkgMissing: 缺少分包 ' + reqRoot);
  }
  if (dupPages.length) errs.push('dupPages: 重复注册页面 ' + dupPages.join(','));
  for (const p of allPages) {
    for (const ext of ['.js', '.wxml', '.wxss', '.json']) {
      if (!(p + ext in sizes)) errs.push('pageFileMissing: ' + p + ext);
    }
  }

  // ② 体积预算（纯源码口径 .js/.wxml/.wxss/.json/.wxs，排除 project.private.config.json）
  const pkgBytes = { main: 0 };
  subRoots.forEach((r) => { pkgBytes[r] = 0; });
  let totalSrc = 0;
  for (const [rel, sz] of Object.entries(sizes)) {
    if (!/\.(js|wxml|wxss|json|wxs)$/.test(rel)) continue;
    if (rel === 'project.private.config.json') continue;
    const owner = pkgOfRel(rel, subRoots);
    pkgBytes[owner] = (pkgBytes[owner] || 0) + sz;
    totalSrc += sz;
  }
  const dropRatio = totalSrc > 0 ? (1 - pkgBytes.main / totalSrc) : 0;
  if (pkgBytes.main > MAIN_MAX_BYTES) {
    errs.push('mainPkgBudget: 主包源码 ' + (pkgBytes.main / 1024).toFixed(1) + ' KB > 1460 KB');
  }
  if (dropRatio < MIN_DROP_RATIO) {
    errs.push('mainPkgDrop: 主包降幅 ' + (dropRatio * 100).toFixed(2) + '% < 33%');
  }
  for (const r of subRoots) {
    if ((pkgBytes[r] || 0) >= SUB_MAX_BYTES) {
      errs.push('subPkgBudget: 分包 ' + r + ' 体积 ' + ((pkgBytes[r] || 0) / 1024).toFixed(1) + ' KB >= 2048 KB');
    }
  }

  // ③ 0 导航死链 & NOTICE_PAGE
  const routeRe = /['"`](\/(?:pages|pkg-[a-z-]+)\/[a-z0-9_/-]+\/index)(?:\?[^'"`]*)?['"`]/g;
  for (const [rel, raw] of Object.entries(files)) {
    if (!rel.endsWith('.js')) continue;
    const code = stripJsComments(raw);
    let m;
    while ((m = routeRe.exec(code)) !== null) {
      const target = m[1].replace(/^\//, '');
      if (!allPages.has(target)) errs.push('deadRoute: ' + rel + ' -> ' + m[1]);
    }
    if (rel === 'utils/config.js') {
      const nm = code.match(/const\s+NOTICE_PAGE\s*=\s*['"]([^'"]+)['"]/);
      if (!nm || !allPages.has(nm[1])) {
        errs.push('deadNoticePage: utils/config.js NOTICE_PAGE=' + (nm ? nm[1] : 'missing'));
      }
    }
  }

  // ④ 0 require 死链 & 0 跨包非法引用（JS require + JSON usingComponents）
  const reqRe = /\brequire\(\s*['"](\.\.?\/[^'"]+)['"]\s*\)/g;
  for (const [rel, raw] of Object.entries(files)) {
    const owner = pkgOfRel(rel, subRoots);
    if (rel.endsWith('.js')) {
      const code = stripJsComments(raw);
      let m;
      while ((m = reqRe.exec(code)) !== null) {
        const spec = m[1];
        const joined = path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec));
        const targetRel = [joined, joined + '.js', joined + '/index.js'].find((c) => c in sizes);
        if (!targetRel) {
          errs.push('deadRequire: ' + rel + ' -> ' + spec);
          continue;
        }
        const targetOwner = pkgOfRel(targetRel, subRoots);
        if (targetOwner !== 'main' && targetOwner !== owner) {
          errs.push('crossPkgRef: ' + rel + '(' + owner + ') require ' + targetRel + '(' + targetOwner + ')');
        }
      }
    } else if (rel.endsWith('.json') && rel !== 'app.json' && rel !== 'theme.json' && rel !== 'sitemap.json' && rel !== 'app.miniapp.json' && rel !== 'project.private.config.json') {
      let cfg;
      try { cfg = JSON.parse(raw); } catch (_) { continue; }
      const comps = cfg.usingComponents || {};
      for (const [cname, cpath] of Object.entries(comps)) {
        if (!cpath.startsWith('.') && !cpath.startsWith('/')) continue;
        const base = cpath.startsWith('/')
          ? cpath.slice(1)
          : path.posix.normalize(path.posix.join(path.posix.dirname(rel), cpath));
        if (!((base + '.json') in sizes) || !((base + '.js') in sizes) || !((base + '.wxml') in sizes)) {
          errs.push('deadComponent: ' + rel + ' [' + cname + '] -> ' + cpath);
          continue;
        }
        const targetOwner = pkgOfRel(base + '.json', subRoots);
        if (targetOwner !== 'main' && targetOwner !== owner) {
          errs.push('crossPkgComp: ' + rel + '(' + owner + ') usingComponent ' + base + '(' + targetOwner + ')');
        }
      }
    }
  }

  // ⑤ preloadRule 合法性（pkg-review 严禁进 preloadRule：按需加载、零拖慢首页/信息页与 pkg-tools 预加载）
  const preload = appJson.preloadRule || {};
  for (const [trigger, rule] of Object.entries(preload)) {
    if (((rule && rule.packages) || []).some((p) => p === 'pkg-review' || p === 'pkgReview')) {
      errs.push('preloadReview: ' + trigger + ' 预加载了 pkg-review（须按需加载）');
    }
  }
  const validPkgIds = new Set([...subRoots, ...subpkgs.map((s) => s.name).filter(Boolean)]);
  for (const mustTrigger of ['pages/home/index', 'pages/classinfo/index', 'pages/mine/index']) {
    if (!preload[mustTrigger]) errs.push('preloadMissing: 缺少预加载入口 ' + mustTrigger);
  }
  for (const [trigger, rule] of Object.entries(preload)) {
    if (!allPages.has(trigger)) errs.push('preloadBadTrigger: ' + trigger);
    const pkgs = (rule && rule.packages) || [];
    if (!pkgs.length) errs.push('preloadEmptyPkgs: ' + trigger);
    for (const p of pkgs) {
      if (!validPkgIds.has(p)) errs.push('preloadBadPkg: ' + trigger + ' -> ' + p);
    }
  }

  // ⑥ scripts/lib/mp-paths.js 真源一致性（仅非变异实态校验）
  if (!S.skipMpPaths) {
    for (const [k, dir] of Object.entries(mpPaths.PAGE_DIR)) {
      if (!allPages.has(dir + '/index')) errs.push('mpPathsPageMismatch: ' + k + ' -> ' + dir);
    }
    for (const [k, dir] of Object.entries(mpPaths.COMP_DIR)) {
      if (!((dir + '/index.json') in sizes)) errs.push('mpPathsCompMissing: ' + k + ' -> ' + dir);
    }
    for (const [k, rel] of Object.entries(mpPaths.UTIL_FILE)) {
      if (!(rel in sizes)) errs.push('mpPathsUtilMissing: ' + k + ' -> ' + rel);
    }
  }

  return { errs, pkgBytes, totalSrc, dropRatio, pageCount: allPages.size };
}

console.log('===== 门禁 check-subpackages（4 分包结构/体积/死链/跨包隔离）=====');
const S = collectState();
const R = audit(S);
let pass = 0, fail = 0;
function chk(cond, name, extra) {
  if (cond) { pass++; console.log('  [OK] ' + name); }
  else { fail++; console.log('  [NG] ' + name + (extra ? ' => ' + extra : '')); }
}

chk(!R.errs.some((e) => e.startsWith('tabBarInMain:')), '5 个 tabBar 页全部留在主包');
chk(!R.errs.some((e) => e.startsWith('bindInMain:')), 'pages/bind/index 留在主包（防未绑定二次拉包）');
chk(!R.errs.some((e) => e.startsWith('subpkgMissing:')), 'app.json 已声明 4 个业务分包（pkg-manage/pkg-affairs/pkg-tools/pkg-review）');
chk(!R.errs.some((e) => e.startsWith('dupPages:')), '主包与 3 分包无重复注册页面');
chk(!R.errs.some((e) => e.startsWith('pageFileMissing:')), '全部 ' + R.pageCount + ' 个注册页的 js/wxml/wxss/json 文件齐全');
chk(!R.errs.some((e) => e.startsWith('mainPkgBudget:')), '主包未压缩源码 ' + (R.pkgBytes.main / 1024).toFixed(1) + ' KB ≤ 1,460 KB');
chk(!R.errs.some((e) => e.startsWith('mainPkgDrop:')), '主包体积较整包降幅 ' + (R.dropRatio * 100).toFixed(2) + '% ≥ 33%');
S.subRoots.forEach((r) => {
  const kb = ((R.pkgBytes[r] || 0) / 1024).toFixed(1);
  chk((R.pkgBytes[r] || 0) < SUB_MAX_BYTES && (R.pkgBytes[r] || 0) > 0, '分包 ' + r + ' 非空且体积 ' + kb + ' KB < 2,048 KB');
});
chk(!R.errs.some((e) => e.startsWith('deadRoute:')), '全仓 0 旧路由/导航死链', R.errs.filter((e) => e.startsWith('deadRoute:')).join('; '));
chk(!R.errs.some((e) => e.startsWith('deadNoticePage:')), 'config.js NOTICE_PAGE 指向合法分包页');
chk(!R.errs.some((e) => e.startsWith('deadRequire:')), '全仓 0 相对 require 死链', R.errs.filter((e) => e.startsWith('deadRequire:')).join('; '));
chk(!R.errs.some((e) => e.startsWith('deadComponent:')), '全仓 0 usingComponents 死链', R.errs.filter((e) => e.startsWith('deadComponent:')).join('; '));
chk(!R.errs.some((e) => e.startsWith('crossPkgRef:')), '全仓 0 主包反引或跨分包 JS require', R.errs.filter((e) => e.startsWith('crossPkgRef:')).join('; '));
chk(!R.errs.some((e) => e.startsWith('crossPkgComp:')), '全仓 0 主包反引或跨分包 usingComponents', R.errs.filter((e) => e.startsWith('crossPkgComp:')).join('; '));
chk(!R.errs.some((e) => e.startsWith('preloadMissing:')), 'preloadRule 覆盖 home / classinfo / mine 三大入口');
chk(!R.errs.some((e) => e.startsWith('preloadBadTrigger:') || e.startsWith('preloadEmptyPkgs:') || e.startsWith('preloadBadPkg:')), 'preloadRule 所有触发页与目标分包合法');
chk(!R.errs.some((e) => e.startsWith('preloadReview:')), 'pkg-review 不在 preloadRule（按需加载、零拖慢首页/信息页）');
chk(!R.errs.some((e) => e.startsWith('mpPaths')), 'scripts/lib/mp-paths.js 真源映射与磁盘 100% 一致');
chk(R.errs.length === 0, '全仓分包 6 项硬契约汇总 0 错误', R.errs.slice(0, 8).join('; '));
console.log('  分包体积明细: main=' + (R.pkgBytes.main / 1024).toFixed(1) + 'KB, ' +
  S.subRoots.map((r) => r + '=' + ((R.pkgBytes[r] || 0) / 1024).toFixed(1) + 'KB').join(', ') +
  ' (totalSrc=' + (R.totalSrc / 1024).toFixed(1) + 'KB)');

// B3：cloudfunctions/media/index.js 订阅消息默认落地页必须指向已迁移的分包通知页（2026-12-15）
const MEDIA_FILE = path.join(ROOT, 'cloudfunctions/media/index.js');
const mediaSrc = fs.readFileSync(MEDIA_FILE, 'utf8');
const noticePageLine = (mediaSrc.match(/TEMPLATE_NOTICE_PAGE \|\| '([^']+)'/) || [])[1] || '';
chk(noticePageLine === 'pkg-affairs/notice/index',
  'media 订阅默认落地页指向 pkg-affairs/notice/index（Stage 4B 已迁移）',
  '实际=' + noticePageLine);
chk(!/'pages\/notice\/index'/.test(mediaSrc),
  'media 订阅默认页无旧路径 pages/notice/index 残留',
  mediaSrc.match(/'pages\/notice\/index'/g) ? '发现旧路径' : '');

// 5 组内存变异自证（改坏必翻红，M2）
const clone = (o) => JSON.parse(JSON.stringify(o));
const MUTANTS = [
  {
    name: '变异1：注入旧死链路由 /pages/roster/index',
    mutate: (st) => { st.files['pages/home/index.js'] += "\nwx.navigateTo({ url: '/pages/roster/index' });\n"; },
    expect: /deadRoute:/
  },
  {
    name: '变异2：将 tabBar 页移出主包 pages',
    mutate: (st) => { st.appJson.pages = st.appJson.pages.filter((p) => p !== 'pages/home/index'); },
    expect: /tabBarInMain:/
  },
  {
    name: '变异3：主包反向 require 分包工具',
    mutate: (st) => { st.files['pages/home/index.js'] += "\nrequire('../../pkg-manage/utils/date-quick');\n"; },
    expect: /crossPkgRef:/
  },
  {
    name: '变异4：pkg-affairs 跨分包 require pkg-tools',
    mutate: (st) => { st.files['pkg-affairs/fee/index.js'] += "\nrequire('../../pkg-tools/utils/random-tools');\n"; },
    expect: /crossPkgRef:/
  },
  {
    name: '变异5：主包体积拉高超 1,460 KB 红线',
    mutate: (st) => { st.sizes['pages/home/index.js'] = (st.sizes['pages/home/index.js'] || 0) + 300 * 1024; },
    expect: /mainPkgBudget:/
  },
  {
    name: '变异6：pkg-review 误加入 preloadRule 必翻红',
    mutate: (st) => { st.appJson.preloadRule['pages/classinfo/index'].packages.push('pkg-review'); },
    expect: /preloadReview:/
  }
];

console.log('── 反向变异自证（改坏必红）');
for (const mu of MUTANTS) {
  const st = clone(S);
  st.skipMpPaths = true;
  mu.mutate(st);
  const res = audit(st);
  const caught = res.errs.some((e) => mu.expect.test(e));
  chk(caught, mu.name, caught ? '' : '未捕获，errs=' + JSON.stringify(res.errs));
}

// B3 变异自证：把 media 默认页改回旧路径，两条断言必须翻红
(function mediaMutationSelfTest() {
  const bad = mediaSrc.replace("TEMPLATE_NOTICE_PAGE || 'pkg-affairs/notice/index'",
    "TEMPLATE_NOTICE_PAGE || 'pages/notice/index'");
  const badLine = (bad.match(/TEMPLATE_NOTICE_PAGE \|\| '([^']+)'/) || [])[1] || '';
  const hitDefault = badLine !== 'pkg-affairs/notice/index';
  const hitResidue = /'pages\/notice\/index'/.test(bad);
  chk(bad !== mediaSrc && hitDefault && hitResidue,
    'B3 变异：默认页改回 pages/notice/index → 新路径断言与旧路径残留断言均翻红');
})();

console.log('===================================================');
console.log('门禁结果 通过=' + pass + ' 失败=' + fail);
process.exit(fail ? 1 : 0);
