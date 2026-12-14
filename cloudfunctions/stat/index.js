/**
 * 云函数：stat —— 小程序端使用埋点（2026-10-16）
 *
 * action: track
 *   接收小程序批量上报的事件，写入 usage_event 表。
 *   事件维度：kind ∈ {page_view, action}；event 为功能/页面键；ref 为可选子键。
 *
 * 设计取舍：
 *   · 任何已绑定成员都可上报（needBind），不限制角色——埋点要覆盖所有人。
 *   · 上报失败不影响主流程（前端 track 层已静默丢弃），这里只管落库。
 *   · 批量插入（VALUES ?），前端按防抖合并上报，降低调用次数。
 */
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

/* Stage 4C 本地回退：无 ./common 时解析上级唯一真源 ../common（云端物化 ./common 时不触发） */
try { const _f = require('fs'), _p = require('path'), _M = require('module'), _rc = _p.resolve(__dirname, '..', 'common'); if (!_f.existsSync(_p.join(__dirname, 'common')) && _f.existsSync(_rc) && !_M._lzxqCommonHooked) { const _o = _M._resolveFilename; _M._resolveFilename = function (r, pt, im, op) { try { return _o.call(this, r, pt, im, op); } catch (er) { if (pt && pt.filename) { if (/^\.{1,2}\/common\//.test(r)) { const m = _p.resolve(_p.dirname(pt.filename), r).replace(/\\/g, '/').match(/\/cloudfunctions\/[^/]+\/common\/(.+)$/); if (m) return _o.call(this, _p.join(_rc, m[1]), pt, im, op); } if (!r.startsWith('.') && !_p.isAbsolute(r) && pt.filename.replace(/\\/g, '/').includes('/cloudfunctions/common/')) { for (let p = pt.parent; p; p = p.parent) { try { return _o.call(this, r, p, im, op); } catch (_e2) { void _e2; } } } } throw er; } }; _M._lzxqCommonHooked = true; } } catch (_e) { void _e; }
const { getPool } = require('./common/db');
const guard = require('./common/guard');
const { BizError, ok, fail } = require('./common/resp');

const KINDS = { page_view: 1, action: 1 };
const MAX_BATCH = 50;
const MAX_LEN = 64;

async function track(payload, ctx) {
  guard.requireBind(ctx);
  const m = ctx.member;
  const openid = (m && m.openid) || ctx.openid || '';
  const classId = (m && m.class_id) || 0;
  const list = Array.isArray(payload.events) ? payload.events : [];
  if (!list.length) return { ok: true, n: 0 };
  if (list.length > MAX_BATCH) list.length = MAX_BATCH;

  const rows = [];
  const now = new Date();
  for (const it of list) {
    if (!it || typeof it.event !== 'string' || !it.event) continue;
    const kind = KINDS[it.kind] ? it.kind : 'action';
    const event = it.event.slice(0, MAX_LEN);
    const ref = typeof it.ref === 'string' ? it.ref.slice(0, MAX_LEN) : '';
    rows.push([openid, classId, kind, event, ref, now]);
  }
  if (!rows.length) return { ok: true, n: 0 };

  const pool = getPool();
  await pool.query(
    'INSERT INTO usage_event (openid, class_id, kind, event, ref, ts) VALUES ?',
    [rows]
  );
  return { ok: true, n: rows.length };
}

const routes = { track: { auth: { needBind: true }, handler: track } };

exports.main = async (event) => {
  let action;
  try {
    action = event && event.action;
    const route = routes[action];
    if (!route) return fail(41001, '未知操作');
    const payload = (event && event.payload) || {};
    const ctx = await guard.getContext(event);
    if (route.auth && route.auth.needBind) guard.requireBind(ctx);
    const data = await route.handler(payload, ctx);
    return ok(data);
  } catch (e) {
    if (e && e.errCode) return fail(e.errCode, e.errMsg, e.data);
    console.error('[stat] unhandled', action, e);
    return fail(50000, '服务开小差了，请稍后重试');
  }
};
