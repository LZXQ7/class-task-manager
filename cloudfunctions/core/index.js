/**
 * 12 合 1 核心热单体云函数（Stage 4C · 2026-12-14）
 * ============================================================
 * 设计原则：
 *   1. 0 行业务复制：纯薄路由惰性加载 12 个业务模块真源码（打包态 ./modules/<mod>/index.js，
 *      本地开发态回退 ../<mod>/index.js），12 个旧业务云函数原位只增不删、双轨兼容现网。
 *   2. 严禁并入 4 个独立云函数：admin-web（HTTP 网关后台）、cron-weekly（定时触发器）、
 *      ai-proxy（公网出口）、course（含 37.5MB xlsx 依赖）以及 audit-receiver。
 *   3. 首屏聚合 bootstrap：单次 guard.getContext(event) 鉴权后以进程内 Symbol 标记透传，
 *      Promise.all 并行复用 auth.login / duty.today / media.msgBadge / config.get /
 *      media.appNoticeLatest，非关键子项失败独立降级，不拖垮首屏。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

/* 本地仓库直跑回退（无 ./common 时解析上级唯一真源 ../common；.build/core 打包态有 ./common 不触发） */
try {
  const _M = require('module');
  const _rc = path.resolve(__dirname, '..', 'common');
  if (!fs.existsSync(path.join(__dirname, 'common')) && fs.existsSync(_rc) && !_M._lzxqCommonHooked) {
    const _o = _M._resolveFilename;
    _M._resolveFilename = function (r, pt, im, op) {
      try { return _o.call(this, r, pt, im, op); }
      catch (er) {
        if (pt && pt.filename) {
          if (/^\.{1,2}\/common\//.test(r)) {
            const m = path.resolve(path.dirname(pt.filename), r).replace(/\\/g, '/').match(/\/cloudfunctions\/[^/]+\/common\/(.+)$/);
            if (m) return _o.call(this, path.join(_rc, m[1]), pt, im, op);
          }
          if (!r.startsWith('.') && !path.isAbsolute(r) && pt.filename.replace(/\\/g, '/').includes('/cloudfunctions/common/')) {
            for (let p = pt.parent; p; p = p.parent) {
              try { return _o.call(this, r, p, im, op); } catch (_e2) { void _e2; }
            }
          }
        }
        throw er;
      }
    };
    _M._lzxqCommonHooked = true;
  }
} catch (_e) { void _e; }

const guard = require('./common/guard');
const { ok, fail } = require('./common/resp');

const ALLOWED_MODULES = Object.freeze([
  'auth', 'member', 'duty', 'schedule', 'adjust', 'class',
  'fee', 'config', 'stat', 'export', 'poster', 'media'
]);
const ALLOWED_SET = new Set(ALLOWED_MODULES);
const FORBIDDEN_MODULES = Object.freeze(['admin-web', 'cron-weekly', 'ai-proxy', 'course', 'audit-receiver']);

const _modCache = new Map();

function resolveModuleEntry(modName) {
  const packed = path.join(__dirname, 'modules', modName, 'index.js');
  if (fs.existsSync(packed)) return packed;
  return path.resolve(__dirname, '..', modName, 'index.js');
}

function loadModule(modName) {
  if (!ALLOWED_SET.has(modName)) return null;
  if (_modCache.has(modName)) return _modCache.get(modName);
  const entry = resolveModuleEntry(modName);
  const mod = require(entry);
  _modCache.set(modName, mod);
  return mod;
}

function unwrapOk(res) {
  return res && res.errCode === 0 ? res.data : null;
}

async function safeCall(modName, subEvent, context) {
  try {
    const mod = loadModule(modName);
    const res = await mod.main(subEvent, context);
    return unwrapOk(res);
  } catch (e) {
    console.error('[core.bootstrap] subcall failed:', modName, subEvent.action, e && e.message);
    return null;
  }
}

/**
 * 首屏聚合：单次鉴权 + Promise.all 并行复用业务模块（0 行业务复制）
 */
async function handleBootstrap(event, context) {
  const payload = (event && event.payload) || {};
  const ctx = guard.markPreCtx(await guard.getContext(event));
  const baseMeta = Object.assign({}, event);
  delete baseMeta.module;
  delete baseMeta.action;
  delete baseMeta.payload;
  const sub = (action, subPayload, withPreCtx) => Object.assign({}, baseMeta, {
    action,
    payload: subPayload || {},
    ...(withPreCtx ? { _preCtx: ctx } : {})
  });

  if (!ctx.member) {
    const [login, remoteConfig] = await Promise.all([
      safeCall('auth', sub('login', {}, true), context),
      safeCall('config', sub('get', {}, false), context)
    ]);
    return ok({
      bound: false,
      login,
      dutyToday: null,
      msgBadge: null,
      remoteConfig,
      appNotice: null
    });
  }

  const dutyMod = loadModule('duty');
  const [login, dutyRes, msgBadge, remoteConfig, appNotice] = await Promise.all([
    safeCall('auth', sub('login', {}, true), context),
    dutyMod.main(sub('today', { classId: payload.classId }, true), context),
    safeCall('media', sub('msgBadge', {}, true), context),
    safeCall('config', sub('get', {}, false), context),
    safeCall('media', sub('appNoticeLatest', {}, true), context)
  ]);

  if (!dutyRes || dutyRes.errCode !== 0) {
    return dutyRes || fail(50000, '首屏数据加载失败');
  }

  return ok({
    bound: true,
    login,
    dutyToday: dutyRes.data,
    msgBadge,
    remoteConfig,
    appNotice
  });
}

exports.ALLOWED_MODULES = ALLOWED_MODULES;
exports.FORBIDDEN_MODULES = FORBIDDEN_MODULES;

exports.main = async (event, context) => {
  try {
    const ev = event || {};
    const modName = ev.module ? String(ev.module) : '';
    const action = ev.action ? String(ev.action) : '';

    if ((modName === 'core' || !modName) && action === 'bootstrap') {
      return await handleBootstrap(ev, context);
    }

    if (!ALLOWED_SET.has(modName)) {
      return fail(41001, '未知或不支持的核心模块：' + (modName || '(empty)'));
    }

    const mod = loadModule(modName);
    if (!mod || typeof mod.main !== 'function') {
      return fail(41001, '核心模块入口不可用：' + modName);
    }

    const forward = Object.assign({}, ev);
    delete forward.module;
    return await mod.main(forward, context);
  } catch (e) {
    if (e && e.errCode) return fail(e.errCode, e.errMsg, e.data);
    console.error('[core] unhandled', event && event.module, event && event.action, e);
    return fail(50000, '服务开小差了，请稍后重试');
  }
};
