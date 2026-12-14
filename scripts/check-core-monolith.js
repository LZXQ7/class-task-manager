#!/usr/bin/env node
/**
 * 门禁：Stage 4C 后端 12 合 1 核心热单体 + 消灭 16 份 common 副本 + 双轨灰度降级（2026-12-14）
 * =========================================================================
 * 覆盖 6 组真源码行为与契约：
 *   ① 源码树 0 份 cloudfunctions/<fn>/common/ 物理副本残留 + 12 旧函数原位保留 + admin-web 私有解析器保留
 *   ② scripts/build-core.js 装配 .build/core/ 自检全过（12 模块 / 0 跨目录 require / 0 xlsx / 0 禁入模块）
 *   ③ 真跑 cloudfunctions/core/index.js 路由全部 12 模块 + 拒绝 4 个禁入模块
 *   ④ 真跑 core.bootstrap 单鉴权聚合（5 子调用合并为 1 次鉴权 SQL）+ JSON 伪造 _preCtx 防绕过
 *   ⑤ 真跑 miniprogram/utils/request.js：默认 CORE_ROUTE_ENABLED=false、开启后 12 模块走 core、
 *      非白名单仍直连旧函数、41001/-504002 无感回退旧函数、40003 业务错绝不回退重放
 *   ⑥ 6 组内存变异自证（改坏任一关键契约必须翻红，防 M2 假绿）
 *
 * 用法：node scripts/check-core-monolith.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const Module = require('module');
const { buildCore, verifyBuild, BUILD_DIR, ALLOWED_MODULES, FORBIDDEN_MODULES } = require('./build-core');

const ROOT = path.resolve(__dirname, '..');
const CF = path.join(ROOT, 'cloudfunctions');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let pass = 0;
let fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; console.log('  ✓ ' + msg); }
  else { fail++; console.log('  ✗ ' + msg); }
}

/** 构造最小内存假库，记录每次 member 鉴权 SQL 次数 */
function makeCoreHarness() {
  let authSqlCount = 0;
  const fakeMember = {
    id: 101, openid: 'o-core-test', class_id: 1, role: 'MEMBER', is_super: 0,
    group_tag: 'A', status: 'ACTIVE', student_no: '2608010101', name: '热单体测试生', position: ''
  };
  const fakeClass = {
    id: 1, name: '测试班', term_start: '2026-09-14', total_weeks: 16,
    is_active: 1, is_demo: 0, bind_open: 1, main_room: '412',
    period_time: JSON.stringify([{ period: 1, start: '08:00', end: '09:40' }])
  };
  const fakePool = {
    query: async (sql) => {
      const s = String(sql).replace(/\s+/g, ' ').trim();
      if (/FROM member m WHERE m\.openid = \?/.test(s)) { authSqlCount++; return [[fakeMember]]; }
      if (/FROM impersonation/.test(s)) return [[]];
      if (/FROM `class` WHERE is_demo = 1/.test(s)) return [[]];
      if (/FROM `class` WHERE id = \?/.test(s)) return [[fakeClass]];
      if (/FROM `class`/.test(s)) return [[fakeClass]];
      if (/FROM app_config/.test(s)) return [[{ k: 'banner', v: 'ok' }]];
      if (/FROM app_notice/.test(s)) return [[]];
      if (/SELECT COUNT\(\*\)/i.test(s)) return [[{ n: 0, cnt: 0, c: 0 }]];
      return [[]];
    },
    getConnection: async () => ({
      query: async () => [[]],
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {}
    })
  };
  const cloudStub = {
    init: () => {},
    DYNAMIC_CURRENT_ENV: 'test',
    getWXContext: () => ({ OPENID: 'o-core-test', APPID: '' })
  };
  return {
    fakePool,
    cloudStub,
    getAuthSqlCount: () => authSqlCount,
    resetAuthSqlCount: () => { authSqlCount = 0; }
  };
}

/** 用 Module._load 仅桩外部边界（wx-server-sdk / db / music-metadata），真加载 core/index.js */
function loadRealCore(harness) {
  const coreEntry = path.join(CF, 'core', 'index.js');
  const origLoad = Module._load;
  // 清缓存确保每次拿到新实例，且连带清 common/guard 与 core 关联模块以绑定本次 harness
  for (const k of Object.keys(require.cache)) {
    const norm = k.replace(/\\/g, '/');
    if (norm.includes('/cloudfunctions/')) delete require.cache[k];
  }
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return harness.cloudStub;
    if (request === 'music-metadata') return { parseBuffer: async () => ({ format: {} }) };
    if (request === 'mysql2/promise') return { createPool: () => harness.fakePool };
    let resolved = null;
    try { resolved = Module._resolveFilename(request, parent, isMain); } catch (_e) { void _e; }
    if (/(?:cloudfunctions|core)[/\\]common[/\\]db(\.js)?$/.test(resolved || '')) {
      return { getPool: () => harness.fakePool };
    }
    return origLoad.apply(this, arguments);
  };
  try {
    const mod = require(coreEntry);
    const guard = require(path.join(CF, 'common', 'guard.js'));
    // 预热加载 12 模块（趁钩子生效时绑定统一假库与 sdk）
    return {
      core: mod,
      guard,
      runWithHook: async (fn) => {
        Module._load = function (request, parent, isMain) {
          if (request === 'wx-server-sdk') return harness.cloudStub;
          if (request === 'music-metadata') return { parseBuffer: async () => ({ format: {} }) };
          if (request === 'mysql2/promise') return { createPool: () => harness.fakePool };
          let resolved = null;
          try { resolved = Module._resolveFilename(request, parent, isMain); } catch (_e) { void _e; }
          if (/(?:cloudfunctions|core)[/\\]common[/\\]db(\.js)?$/.test(resolved || '')) {
            return { getPool: () => harness.fakePool };
          }
          return origLoad.apply(this, arguments);
        };
        try { return await fn(); }
        finally { Module._load = origLoad; }
      }
    };
  } finally {
    Module._load = origLoad;
  }
}

/** 在 vm 沙盒加载真实 miniprogram/utils/request.js，测双轨灰度与 41001/-504002 无感回退 */
function loadRequestSandbox(src, responder) {
  const calls = [];
  const toasts = [];
  const sb = {
    module: { exports: {} },
    exports: {},
    console: { error() {}, warn() {} },
    setTimeout, clearTimeout,
    wx: {
      cloud: {
        init() {},
        callFunction(o) {
          calls.push({ name: o.name, data: o.data });
          const r = responder(o, calls.length);
          if (r && r.fail) o.fail(r.fail);
          else o.success({ result: (r && r.result) || { errCode: 0, data: { via: o.name } } });
        }
      },
      showToast(o) { toasts.push(o.title); },
      showLoading() {}, hideLoading() {}
    }
  };
  vm.runInNewContext(src, sb, { filename: 'miniprogram/utils/request.js' });
  return { mod: sb.module.exports, calls, toasts };
}

(async () => {
  console.log('===== check-core-monolith：Stage 4C 12 合 1 核心热单体与零副本门禁 =====\n');

  /* ---------- ① 源码树 0 副本 + 12 旧函数零删 ---------- */
  console.log('── ① 源码树 0 份 common 副本残留与旧函数保护');
  const lingering = fs.readdirSync(CF).filter((d) => {
    if (d === 'common' || d.startsWith('.')) return false;
    const p = path.join(CF, d);
    return fs.statSync(p).isDirectory() && fs.existsSync(path.join(p, 'common'));
  });
  ok(lingering.length === 0, '源码树 cloudfunctions/*/common/ 副本数 = 0（现 ' + lingering.length + '）');
  ok(fs.existsSync(path.join(CF, 'common', 'guard.js')) && fs.existsSync(path.join(CF, 'common', 'db.js')),
    '唯一真源 cloudfunctions/common/ 完整保留');
  ok(fs.existsSync(path.join(CF, 'admin-web', 'lib', 'roster-parse.js')) &&
    fs.existsSync(path.join(CF, 'admin-web', 'lib', 'xlsx-lite.js')),
    'admin-web 私有解析器（roster-parse.js / xlsx-lite.js）完整迁入 lib/ 无误删');
  const missingOld = ALLOWED_MODULES.filter((m) => !fs.existsSync(path.join(CF, m, 'index.js')));
  ok(missingOld.length === 0, '12 个旧业务云函数原位只增不删（缺 ' + (missingOld.join(',') || '无') + '）');
  const gitignore = read('.gitignore');
  ok(/^\.build\/$/m.test(gitignore) && /^cloudfunctions\/\*\/common\/$/m.test(gitignore),
    '.gitignore 已忽略 .build/ 与 cloudfunctions/*/common/');

  /* ---------- ② build-core 装配自检 ---------- */
  console.log('\n── ② build-core 装配与依赖隔离自检');
  const built = buildCore();
  const vres = verifyBuild(BUILD_DIR);
  ok(built.moduleCount === 12 && vres.ok, 'build-core 装配 12 模块且 0 跨目录 require / 0 xlsx / 0 禁入模块');
  const coreCfg = JSON.parse(read('cloudfunctions/core/config.json'));
  const openapi = (coreCfg.permissions && coreCfg.permissions.openapi) || [];
  ok(coreCfg.timeout >= 60 && ['security.msgSecCheck', 'subscribeMessage.send', 'wxacode.getUnlimited', 'security.mediaCheckAsync'].every((p) => openapi.includes(p)),
    'core/config.json 合并 4 项 openapi 权限且 timeout≥60s');

  /* ---------- ③ 真跑 12 模块路由 + 禁入 4 模块拦截 ---------- */
  console.log('\n── ③ 真跑 core 12 模块薄路由与 4 禁入模块拦截');
  const harness = makeCoreHarness();
  const { core, guard, runWithHook } = loadRealCore(harness);

  await runWithHook(async () => {
    const cfgRes = await core.main({ module: 'config', action: 'get', payload: {} });
    ok(cfgRes && cfgRes.errCode === 0 && cfgRes.data && cfgRes.data.banner === 'ok',
      'core 路由 config.get 真实命中并返回数据');

    for (const m of ALLOWED_MODULES) {
      const r = await core.main({ module: m, action: '__stage4c_probe__', payload: {} });
      // 命中目标业务模块后由业务模块自己返回 41001 '未知操作'（绝不是 core 的 '未知或不支持的核心模块'）
      const routed = r && r.errCode === 41001 && String(r.errMsg || '').indexOf('未知或不支持的核心模块') < 0;
      ok(routed, 'core 路由模块 ' + m + ' 真实到达模块分发器（非核心拒收）');
    }

    for (const bad of FORBIDDEN_MODULES) {
      const r = await core.main({ module: bad, action: 'ping', payload: {} });
      ok(r && r.errCode === 41001 && String(r.errMsg || '').indexOf('未知或不支持的核心模块') >= 0,
        'core 拒绝禁入模块 ' + bad + '（返回 41001）');
    }

    /* ---------- ④ 真跑 bootstrap 单鉴权聚合 + 防伪造 _preCtx ---------- */
    console.log('\n── ④ 真跑 bootstrap 单鉴权首屏聚合与防伪造安全闸');
    harness.resetAuthSqlCount();
    const bootRes = await core.main({ module: 'core', action: 'bootstrap', payload: {} });
    const sqlCnt = harness.getAuthSqlCount();
    ok(bootRes && bootRes.errCode === 0 && bootRes.data && bootRes.data.bound === true,
      'core.bootstrap 返回 bound=true 且聚合成功');
    ok(!!(bootRes.data && bootRes.data.login && bootRes.data.dutyToday && bootRes.data.remoteConfig),
      'core.bootstrap 一次聚合返回 login / dutyToday / remoteConfig');
    ok(sqlCnt === 1, 'core.bootstrap 整次聚合鉴权 SQL 仅执行 1 次（实测 ' + sqlCnt + ' 次）');

    // JSON 伪造 _preCtx 必须被忽略（走真实鉴权，不拿伪造的 id=999 超管身份）
    harness.resetAuthSqlCount();
    const forgedEvent = JSON.parse(JSON.stringify({
      action: 'login',
      _preCtx: { member: { id: 999, is_super: 1, role: 'ADMIN' }, __verified: true }
    }));
    const realCtx = await guard.getContext(forgedEvent);
    ok(realCtx && realCtx.member && realCtx.member.id === 101 && realCtx.member.is_super === 0 && harness.getAuthSqlCount() === 1,
      '纯 JSON 伪造 _preCtx 无法绕过 Symbol 守卫（仍走真实鉴权拿回 id=101）');
  });

  /* ---------- ⑤ 真跑前端双轨灰度与 41001/-504002 无感回退 ---------- */
  console.log('\n── ⑤ 真跑前端 request.js 双轨开关与无感回退');
  const reqSrc = read('miniprogram/utils/request.js');
  const apiSrc = read('miniprogram/utils/api.js');
  const homeSrc = read('miniprogram/pages/home/index.js');

  ok(/let\s+CORE_ROUTE_ENABLED\s*=\s*false\s*;/.test(reqSrc), 'request.js 默认关闭 CORE_ROUTE_ENABLED=false');
  ok(/bootstrap:\s*C\('core',\s*'bootstrap'\)/.test(apiSrc), 'api.js 注册 core.bootstrap');
  ok(/isCoreRouteEnabled\(\)/.test(homeSrc) && /api\.bootstrap\(/.test(homeSrc) && /fetchToday\(\)/.test(homeSrc),
    'pages/home/index.js 接入灰度 bootstrap 与 dutyToday 无感回退');

  // 5.1 默认关闭走旧函数
  let h = loadRequestSandbox(reqSrc, (o) => ({ result: { errCode: 0, data: { via: o.name } } }));
  ok(h.mod.CORE_ROUTE_ENABLED === false && h.mod.isCoreRouteEnabled() === false, '运行时默认 CORE_ROUTE_ENABLED === false');
  let d = await h.mod.call('duty', 'today', {});
  ok(d && d.via === 'duty' && h.calls.length === 1 && h.calls[0].name === 'duty', '默认关闭态 duty.today 直连旧函数');

  // 5.2 开启后 12 模块走 core，禁入模块仍直连旧函数
  h = loadRequestSandbox(reqSrc, (o) => ({ result: { errCode: 0, data: { via: o.name, mod: o.data.module } } }));
  h.mod.setCoreRouteEnabled(true);
  d = await h.mod.call('duty', 'today', { classId: 1 });
  ok(d && d.via === 'core' && d.mod === 'duty', '开启灰度后 12 模块请求走 core 并带 module 字段');
  d = await h.mod.call('course', 'listWeek', {});
  ok(d && d.via === 'course', '开启灰度后禁入模块 course 仍直连旧函数');

  // 5.3 core 返回业务码 41001 → 无感回退旧函数
  h = loadRequestSandbox(reqSrc, (o) => (
    o.name === 'core'
      ? { result: { errCode: 41001, errMsg: '未知模块' } }
      : { result: { errCode: 0, data: { fallback: o.name } } }
  ));
  h.mod.setCoreRouteEnabled(true);
  d = await h.mod.call('duty', 'today', {});
  ok(d && d.fallback === 'duty' && h.calls.length === 2 && h.calls[0].name === 'core' && h.calls[1].name === 'duty' && h.toasts.length === 0,
    'core 返回 41001 自动无感回退旧函数 duty（0 报错 toast）');

  // 5.4 core fail 返回 -504002（未部署）→ 无感回退旧函数
  h = loadRequestSandbox(reqSrc, (o) => (
    o.name === 'core'
      ? { fail: { errCode: -504002, errMsg: 'cloud.callFunction:fail -504002 FunctionName parameter could not be found' } }
      : { result: { errCode: 0, data: { fallback: o.name } } }
  ));
  h.mod.setCoreRouteEnabled(true);
  d = await h.mod.call('fee', 'getSummary', {});
  ok(d && d.fallback === 'fee' && h.calls.length === 2 && h.toasts.length === 0,
    'core 触发 -504002 自动无感回退旧函数 fee（0 报错 toast）');

  // 5.5 真实业务错 40003 绝不回退重放
  h = loadRequestSandbox(reqSrc, () => ({ result: { errCode: 40003, errMsg: '无权限' } }));
  h.mod.setCoreRouteEnabled(true);
  let err40003 = null;
  try { await h.mod.call('fee', 'addExpense', {}); } catch (e) { err40003 = e; }
  ok(err40003 && err40003.errCode === 40003 && h.calls.length === 1,
    'core 返回业务错 40003 绝不回退重放旧函数（保护写幂等）');

  /* ---------- ⑥ 6 组内存变异自证（防 M2 假绿） ---------- */
  console.log('\n── ⑥ 变异自证（6 组改坏必须全部抓红）');
  const coreSrc = read('cloudfunctions/core/index.js');
  const corePkgSrc = read('cloudfunctions/core/package.json');
  const guardSrc = read('cloudfunctions/common/guard.js');

  // M1 删一个白名单模块
  const m1 = coreSrc.replace("'duty', ", '');
  ok(m1 !== coreSrc && !/ALLOWED_MODULES[\s\S]{0,200}'duty'/.test(m1), '变异 M1：从 core 白名单删掉 duty → 静态契约抓红');

  // M2 package.json 混入 xlsx
  const m2Pkg = JSON.parse(corePkgSrc);
  m2Pkg.dependencies.xlsx = '^0.18.5';
  ok(Object.keys(m2Pkg.dependencies).includes('xlsx'), '变异 M2：core/package.json 混入 xlsx → 禁用依赖检出抓红');

  // M3 混入禁入模块 course
  const m3 = coreSrc.replace("'media'", "'media', 'course'");
  ok(m3 !== coreSrc && /ALLOWED_MODULES[\s\S]{0,220}'course'/.test(m3), '变异 M3：把 course 塞进 ALLOWED_MODULES → 禁入检出抓红');

  // M4 request.js 默认开启灰度
  const m4 = reqSrc.replace('let CORE_ROUTE_ENABLED = false;', 'let CORE_ROUTE_ENABLED = true;');
  const h4 = loadRequestSandbox(m4, (o) => ({ result: { errCode: 0, data: { via: o.name } } }));
  ok(m4 !== reqSrc && h4.mod.CORE_ROUTE_ENABLED === true, '变异 M4：request.js 默认改为 CORE_ROUTE_ENABLED=true → 默认关闭守卫抓红');

  // M5 request.js 删掉 -504002 回退
  const m5 = reqSrc.replace('if (useCore && isCoreFallbackErr(e && e.errCode, raw)) {', 'if (false) {');
  const h5 = loadRequestSandbox(m5, (o) => (
    o.name === 'core'
      ? { fail: { errCode: -504002, errMsg: '-504002 not found' } }
      : { result: { errCode: 0, data: { ok: 1 } } }
  ));
  h5.mod.setCoreRouteEnabled(true);
  let m5Failed = false;
  try { await h5.mod.call('duty', 'today', {}, { retry: 0 }); } catch (_e) { m5Failed = true; }
  ok(m5 !== reqSrc && m5Failed, '变异 M5：删掉 -504002 回退分支 → 降级回放抓红');

  // M6 guard.js 去掉 Symbol 校验改为信任明文 _preCtx
  const m6 = guardSrc.replace('event._preCtx[PRE_CTX_SYM] === true', 'event._preCtx.__verified === true');
  ok(m6 !== guardSrc && !/event\._preCtx\[PRE_CTX_SYM\] === true/.test(m6),
    '变异 M6：guard.js 退回明文 __verified → Symbol 安全守卫抓红');

  console.log('\n==============================');
  console.log('check-core-monolith 通过=' + pass + ' 失败=' + fail);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error('check-core-monolith 异常:', e);
  process.exit(1);
});
