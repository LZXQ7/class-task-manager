#!/usr/bin/env node
/**
 * 门禁：小程序第一阶段性能速赢包 P1-1~P1-6（2026-12-08）
 * ============================================================
 * 真源码回放 + 反向变异（改坏变红、还原全绿），不是文本猜谜。
 * 每条 P1 有两个探针：行为回放（behavior）+ 源码结构（shape）；
 * 反向变异对每段实现做一处破坏，对应探针必须翻 false，否则判据是假的（M2）。
 *
 * 用法：node scripts/check-perf-phase1.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const Module = require('module');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const FILES = {
  request: 'miniprogram/utils/request.js',
  cache: 'miniprogram/utils/req-cache.js',
  db: 'cloudfunctions/common/db.js',
  media: 'cloudfunctions/media/index.js',
  guard: 'cloudfunctions/common/guard.js',
  week: 'cloudfunctions/common/week.js',
  duty: 'cloudfunctions/duty/index.js',
  adjust: 'cloudfunctions/adjust/index.js',
  modswap: 'cloudfunctions/admin-web/lib/mod-swap.js',
  config: 'cloudfunctions/config/index.js',
  schedule: 'cloudfunctions/schedule/index.js',
  cron: 'cloudfunctions/cron-weekly/index.js',
  croncfg: 'cloudfunctions/cron-weekly/config.json',
  sql: 'scripts/migrate-perf-indexes.sql'
};
const S = {};
Object.keys(FILES).forEach((k) => { S[k] = read(FILES[k]); });

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  [OK] ' + name); }
  else { fail++; failures.push(name); console.log('  [NG] ' + name + (extra === undefined ? '' : ' => ' + extra)); }
}

/* ============================================================
 * P1-1：缓存防误清 + 分域失效
 * ============================================================ */
function loadCache(src, opts) {
  opts = opts || {};
  const store = {};
  const CK = '0123456789abcdef0123456789abcdef';
  let mid = 42;
  // 内存缓存挂在同一个 app 对象上（真实 getApp 返回单例；桩若每次 new 对象会假未命中）
  const app = { globalData: { profile: { id: mid, demo: 0 }, viewClassId: 7, switched: 0, cacheKey: CK } };
  const sb = {
    module: { exports: {} }, exports: {}, console: { error() {} },
    Date, Number, String, Object, Array, JSON, isNaN, parseInt, unescape, escape, Math,
    require: () => null,
    getApp: () => app,
    wx: {
      getStorageSync: (k) => (k in store ? store[k] : ''),
      setStorageSync: (k, v) => { store[k] = v; },
      removeStorageSync: (k) => { delete store[k]; },
      getStorageInfoSync: () => ({ keys: Object.keys(store) })
    }
  };
  vm.runInNewContext(src, sb, { filename: 'req-cache.js' });
  return { api: sb.module.exports, store, setMid: (v) => { mid = v; } };
}
function probeP1_1(src) {
  const M = loadCache(src.cache);
  const a = M.api;
  const kDuty = a.makeKey('duty', 'today', {});
  const kCd = a.makeKey('adjust', 'countdownList', {});
  const kFee = a.makeKey('fee', 'getSummary', {});
  const kLeave = a.makeKey('adjust', 'leavePendingList', {});
  [kDuty, kCd, kFee, kLeave].forEach((k) => a.write(k, { v: 1 }));
  // 埋点 / 标记已读：什么都不清
  a.invalidateFor('stat', 'track');
  a.invalidateFor('media', 'msgPopupSeen');
  a.invalidateFor('media', 'appNoticeSeen');
  const noClear = [kDuty, kCd, kFee, kLeave].every((k) => a.read(k, 120000) !== null);
  // countdownAdd：只清 countdownList，dutyToday / fee 不受影响
  a.invalidateFor('adjust', 'countdownAdd');
  const scoped = a.read(kCd, 120000) === null && a.read(kDuty, 120000) !== null && a.read(kFee, 120000) !== null;
  // leaveApprove 必清 leavePendingList（同时按域清今日值日）
  a.invalidateFor('adjust', 'leaveApprove');
  const leaveCleared = a.read(kLeave, 120000) === null && a.read(kDuty, 120000) === null;
  // 未映射写兜底全清
  a.invalidateFor('unknown', 'mysteryWrite');
  const fallback = a.read(kFee, 120000) === null;
  const wired = /if \(isWrite\) \{[\s\S]{0,300}cache\.invalidateFor\(name, action\)/.test(src.request)
    && /typeof wx\.setStorage === 'function'/.test(src.cache);
  return noClear && scoped && leaveCleared && fallback && wired;
}

/* ============================================================
 * P1-2：退避 + singleflight + 50003
 * ============================================================ */
function loadDb(src, stubMysql) {
  const m = { exports: {} };
  const fn = new Function('require', 'module', 'exports', src);
  fn((p) => (p === 'mysql2/promise' ? stubMysql : require(p)), m, m.exports);
  return m.exports;
}
function flakyPool(failPlan, pools) {
  const pool = {
    q: 0,
    query: async () => {
      pool.q++;
      const e = failPlan.query && failPlan.query(pool.q);
      if (e) throw e;
      return [[{ ok: 1 }]];
    },
    getConnection: async () => ({ ping: async () => {}, release: () => {} }),
    end: async () => {}
  };
  pools.push(pool);
  return pool;
}
async function probeP1_2(src) {
  const transient = (code) => Object.assign(new Error(code), { code });
  function mk(failPlan) {
    const pools = [];
    const s = { createPool: () => flakyPool(failPlan, pools) };
    const d = loadDb(src.db, s);
    d.RETRY.delays = [0, 0, 0, 0]; d.RETRY.jitter = 0;   // 测试可覆写：加速回放
    return { d, pools, s };
  }
  // ① 前 3 次 ECONNREFUSED，第 4 次成功（3 败第 4 胜）
  {
    let g = 0;
    const { d } = mk({ query: () => (++g <= 3 ? transient('ECONNREFUSED') : null) });
    let r = null;
    try { r = await d.getPool().query('SELECT 1'); } catch (e) { return false; }
    if (!(r && r[0].length === 1 && g === 4)) return false;
  }
  // ② 10 并发撞死连接 ⇒ singleflight 合并重建（createPool 总次数 <=2）
  {
    let g = 0;
    let created = 0;
    const pools = [];
    const s = { createPool: () => { created++; return flakyPool({ query: () => (g++ === 0 ? transient('ECONNREFUSED') : null) }, pools); } };
    const d = loadDb(src.db, s);
    d.RETRY.delays = [0, 0, 0, 0]; d.RETRY.jitter = 0;
    const rs = await Promise.all(Array.from({ length: 10 }, () => d.getPool().query('SELECT 1')));
    if (!rs.every((r) => r && r[0].length === 1)) return false;
    if (created > 2) return false;   // 没有 singleflight 时会建 11 个池
  }
  // ③ 非 SELECT 中途断连 ⇒ 尝试 1 次 + 附 50003（保留原生 code）
  {
    let g = 0;
    const { d } = mk({ query: () => { g++; throw transient('PROTOCOL_CONNECTION_LOST'); } });
    let threw = null;
    try { await d.getPool().query('UPDATE duty SET x = 1'); } catch (e) { threw = e; }
    if (!threw || g !== 1 || threw.errCode !== 50003 || threw.code !== 'PROTOCOL_CONNECTION_LOST') return false;
    if (d.replayable('SELECT 1', transient('PROTOCOL_CONNECTION_LOST')) !== true) return false;
    if (!/err\.errCode === 50003/.test(src.request)) return false;   // 前端读重试
  }
  return true;
}

/* ============================================================
 * P1-3：media 惰性 / 去 N+1 / msgBadge
 * ============================================================ */
async function probeP1_3(src) {
  // require 时 music-metadata 计数必须为 0（顶层不再 require）
  let mmCount = 0;
  const origLoad = Module._load;
  let wxOpenid = 'oc-a';
  const memberStub = (id, openid, group, name) => ({
    id, openid, class_id: 1, role: 'MEMBER', is_super: 0, group_tag: group,
    status: 'ACTIVE', student_no: '260801000' + id, name,
    bind_time: '2026-01-01 00:00:00', impersonated_id: 0
  });
  const cloudStub = { DYNAMIC_CURRENT_ENV: 'x', init() {}, getWXContext: () => ({ OPENID: wxOpenid }), downloadFile: async () => ({ fileContent: Buffer.alloc(0) }), getTempFileURL: async () => ({ fileList: [] }) };
  const fakePool = {
    query: async (sql, args) => {
      const s = String(sql).replace(/\s+/g, ' ');
      /* 严格判据：占位符数 === 实参长度。缺参立即模拟线上 ER_WRONG_ARGUMENTS，
         信号源与防护目标同一集合（M2）；demoIds 非空时 3 个 ? 必须传 3 个参数。 */
      const ph = (String(sql).match(/\?/g) || []).length;
      if (ph !== (args || []).length) {
        const e = new Error('ER_WRONG_ARGUMENTS placeholders=' + ph + ' args=' + (args || []).length);
        e.code = 'ER_WRONG_ARGUMENTS';
        throw e;
      }
      if (/^SELECT m\.\*, \(SELECT member_id FROM impersonation WHERE openid = \? LIMIT 1\) AS impersonated_id FROM member m WHERE m\.openid = \? LIMIT 1$/.test(s))
        return [[wxOpenid === 'oc-x' ? memberStub(2, 'oc-x', 'X', '辅导员') : memberStub(1, 'oc-a', 'A', '甲')]];
      if (/^SELECT id FROM `class` WHERE is_demo = 1$/.test(s)) return [[{ id: 9 }]];   // demoIds 非空：覆盖线上 500 分支
      if (/^SELECT bind_time FROM member WHERE id = \?/.test(s)) return [[{ bind_time: '2026-01-01 00:00:00' }]];
      if (/^SELECT COUNT\(\*\) AS unreadCount/.test(s))
        // 辅导员闸门命中（0 = 1）⇒ 角标恒 0；普通成员返回 2
        return [[{ unreadCount: /0 = 1 OR n\.publisher_id/.test(s) ? 0 : 2 }]];
      if (/^SELECT n\.id, n\.title/.test(s)) {
        // msgList 主查询：3 行罐头数据，用于验证批量预聚合只发 1 条
        return [[
          { id: 1, title: '通知1', content: '', images: null, link_name: '', scope: 'ALL', need_ack: 0, popup: 0, created_at: '2026-12-08 10:00:00', class_id: 1, publisher_id: 99, publisherName: '系统', acked: 0, popupSeen: 0, ackCount: 0, recipientCount: 0 },
          { id: 2, title: '通知2', content: '', images: null, link_name: '', scope: 'PICK', need_ack: 0, popup: 0, created_at: '2026-12-08 10:00:00', class_id: 0, publisher_id: 99, publisherName: '系统', acked: 0, popupSeen: 0, ackCount: 0, recipientCount: 0 },
          { id: 3, title: '通知3', content: '', images: null, link_name: '', scope: 'COMMITTEE', need_ack: 0, popup: 0, created_at: '2026-12-08 10:00:00', class_id: 1, publisher_id: 99, publisherName: '系统', acked: 0, popupSeen: 0, ackCount: 0, recipientCount: 0 }
        ]];
      }
      if (/^SELECT 'member' AS kind/.test(s)) return [[]];
      if (/^SELECT CASE n\.scope/.test(s)) return [[]];
      if (/impersonation/.test(s)) return [[]];
      if (/^SELECT notice_id FROM notice_msg_target WHERE member_id = \?$/.test(s)) return [[]];
      if (/^SELECT notice_id FROM notice_msg_class WHERE class_id = \?$/.test(s)) return [[]];
      return [[]];
    }
  };
  Module._load = function (request, parent, isMain) {
    if (request === 'music-metadata') { mmCount++; return { parseBuffer: async () => ({ format: {} }) }; }
    if (request === 'wx-server-sdk') return cloudStub;
    let resolved = null;
    try { resolved = Module._resolveFilename(request, parent, isMain); } catch (e) { /* noop */ }
    if (/(?:media|cloudfunctions)[/\\]common[/\\]db(\.js)?$/.test(resolved || '')) return { getPool: () => fakePool };
    return origLoad.apply(this, arguments);
  };
  let main = null;
  const mediaPath = path.join(ROOT, 'cloudfunctions/media/index.js');
  try {
    // 从内存源码编译：正向测磁盘真源码、反向测变异体，信号源与防护目标同一集合（M2）。
    // Module 父节点设为当前模块，嵌套 require('./common/*') 仍按真实路径解析。
    const mod = new Module(mediaPath, module);
    mod.filename = mediaPath;
    mod.paths = Module._nodeModulePaths(path.dirname(mediaPath));
    mod._compile(src.media, mediaPath);
    main = mod.exports.main;
  } finally { Module._load = origLoad; }
  if (mmCount !== 0) return false;
  if (!main) return false;
  // 结构判据：顶层无 require music-metadata，惰性 require 在 audioDurationMs 内
  const top = src.media.split('\n').slice(0, 30).join('\n');
  if (/require\(['"]music-metadata['"]\)/.test(top)) return false;
  if (!/async function audioDurationMs[\s\S]{0,300}require\(['"]music-metadata['"]\)/.test(src.media)) return false;
  // 无逐行 notice_msg_read 循环
  if (/for \(const r of rows\)[\s\S]{0,600}notice_msg_read/.test(src.media)) return false;
  if (!/SELECT 'member' AS kind/.test(src.media)) return false;
  // msgBadge 路由存在（41001 回退由前端 home 负责）
  if (!/msgBadge: \{/.test(src.media) || !/unreadCount/.test(src.media)) return false;
  // 前端接线：api 映射 + 首页 msgBadge 优先/41001 回退
  if (!/msgBadge: C\('media', 'msgBadge'\)/.test(read('miniprogram/utils/api.js'))) return false;
  const home = read('miniprogram/pages/home/index.js');
  if (!/api\.msgBadge\(\{\}/.test(home) || !/catch\(\(\) => fallback\(\)\)/.test(home)) return false;
  // 真跑①：demoIds=[9] 非空、占位符 3 = 实参 3 ⇒ 普通成员角标正常返回（不再 50000）
  const asMember = await main({ action: 'msgBadge' });
  if (!asMember || asMember.errCode !== 0 || !asMember.data || asMember.data.unreadCount !== 2) return false;
  // 真跑②：辅导员与 msgList 同口径（只看自己发布的，角标不算自己的）⇒ 恒 0
  wxOpenid = 'oc-x';
  const asCounselor = await main({ action: 'msgBadge' });
  if (!asCounselor || asCounselor.errCode !== 0 || !asCounselor.data || asCounselor.data.unreadCount !== 0) return false;
  return true;
}

/* ============================================================
 * P1-4：guard 合并 SQL + 60s 缓存 + fresh:true
 * ============================================================ */
function loadWeek(src) {
  const m = { exports: {} };
  const fn = new Function('module', 'exports', src);
  fn(m, m.exports);
  return m.exports;
}
function probeP1_4(src) {
  const week = loadWeek(src.week);
  if (!week || typeof week.memo !== 'function' || week.MEMO_TTL !== 60000) return false;
  let sql = 0;
  const loader = () => { sql++; return Promise.resolve({ v: sql }); };
  // 60s 内先后重复调 ⇒ 只查 1 次库
  return week.memo('probe', loader).then((x) => week.memo('probe', loader).then((y) => {
    if (sql !== 1 || x.v !== 1 || y.v !== 1) return false;
    // Stale-If-Error：DB 挂了回旧缓存
    return week.memo('probe', () => Promise.reject(new Error('db down'))).then((z) => {
      if (!z || z.v !== 1) return false;
      // fresh:true 必直读 DB
      return week.memo('probe', loader, { fresh: true }).then((f) => {
        if (sql !== 2 || f.v !== 2) return false;
        // guard.getContext 合并为 1 条 SQL（按调用者 openid 键），未绑定 demo 分支保留
        const g = src.guard.replace(/'\s*\+\s*'/g, '').replace(/\s+/g, ' ');
        if (!/SELECT m\.\*, \(SELECT member_id FROM impersonation WHERE openid = \? LIMIT 1\) AS impersonated_id FROM member m WHERE m\.openid = \? LIMIT 1/.test(g)) return false;
        if (!/else if \(!real\)/.test(g)) return false;
        // schedule / cron-weekly 的游标读强制 fresh:true
        if ((src.schedule.match(/getConfig\([^)]*\{ fresh: true \}/g) || []).length < 5) return false;
        if ((src.cron.match(/getConfig\([^)]*\{ fresh: true \}/g) || []).length < 2) return false;
        // config.get 支持 fresh 透传
        if (!/getConfig\(\{ fresh:/.test(src.config)) return false;
        return true;
      });
    });
  }));
}

/* ============================================================
 * P1-5：duty.today 并行 + 索引落盘
 * ============================================================ */
function probeP1_5(src) {
  const d = src.duty;
  const today = d.slice(d.indexOf('today: {'), d.indexOf('confirm: {'));
  const shape =
    /loadSessionShifts\(pool, classId\)/.test(d)
    && !/SELECT name FROM `class` WHERE id = \?/.test(today)
    && !/SELECT 1 FROM notice_read WHERE notice_id = \?/.test(today)
    && /d\.class_date (?:IN \(\?, \?\)|= \? OR d\.class_date = \?)/.test(today)
    && /LEFT JOIN notice_read nr/.test(today)
    && (today.match(/Promise\.all/g) || []).length >= 2;
  const sql = src.sql;
  const names = ['idx_class_week', 'idx_member_class_date', 'idx_class_status_date',
    'idx_class_id', 'idx_pub_id', 'idx_audit_trace', 'idx_openid', 'idx_class_week'];
  // 8 个索引声明（idx_class_week 两处不同表）
  const adds = (sql.match(/ADD INDEX `?[a-z_]+`?/g) || []).length;
  const indexesOk = adds >= 8 && names.every((n) => sql.indexOf('`' + n + '`') >= 0);
  const safe = !/\b(DROP|DELETE FROM|TRUNCATE|UPDATE )\b/i.test(sql);
  return shape && indexesOk && safe;
}

/* ============================================================
 * P1-6：去 hourly + 读时过期
 * ============================================================ */
function probeP1_6(src) {
  const cfg = JSON.parse(src.croncfg);
  const names = (cfg.triggers || []).map((t) => t.name);
  const hourlyGone = names.indexOf('hourly') < 0
    && ['weekly', 'daily', 'remind', 'remindAM'].every((n) => names.indexOf(n) >= 0);
  if (!hourlyGone) return false;
  // daily 清超 24h 附件；else 兜底保留
  if (!/result\.attachmentAudit = await hourlyJobs\(pool\)/.test(src.cron)) return false;
  if (!/\} else \{[\s\S]{0,200}hourlyJobs\(pool\)/.test(src.cron)) return false;
  if (!/const rmode = String\(process\.env\.REMIND_MODE \|\| 'evening'\)/.test(src.cron)) return false;
  // 全链路读时过期：week 判据 + duty 计数 + adjust.confirm + mod-swap
  const week = loadWeek(src.week);
  const stamp = '2026-12-08 10:00:00';
  if (!week.isSwapExpired({ status: 'PENDING_PEER', expire_at: '2026-12-08 09:00:00' }, stamp)) return false;
  if (week.isSwapExpired({ status: 'PENDING_ADMIN', expire_at: '2026-12-08 09:00:00' }, stamp)) return false;
  if (week.isSwapExpired({ status: 'PENDING_PEER', expire_at: '2026-12-08 11:00:00' }, stamp)) return false;
  if (!/status = 'PENDING_PEER' AND sr\.expire_at < NOW\(\)/.test(src.duty.replace(/\s+/g, ' '))) return false;
  if (!/week\.isSwapExpired\(swap\)/.test(src.adjust)) return false;
  if (!/rejectIfExpired\(pool, sw\)/.test(src.modswap)) return false;
  return true;
}

const PROBES = {
  'P1-1': probeP1_1, 'P1-2': probeP1_2, 'P1-3': probeP1_3,
  'P1-4': probeP1_4, 'P1-5': probeP1_5, 'P1-6': probeP1_6
};

/* ============================================================
 * 执行：正向全绿 + 反向变异
 * ============================================================ */
(async () => {
  console.log('===== Phase 1 性能速赢包真源码回放 + 反向变异 =====\n');
  console.log('-- 正向：6 项实现回放 --');
  const results = {};
  for (const k of Object.keys(PROBES)) {
    const r = await PROBES[k](S);
    results[k] = r === true;
    check(k + ' 真源码回放', r === true, r === true ? '' : '探针返回 false');
  }

  console.log('\n-- 反向变异：改坏一处，对应探针必须翻红 --');
  const MUT = [
    { k: 'P1-1', file: 'cache', name: '埋点豁免被删（stat.track 又清全站缓存）',
      apply: (s) => s.replace("'stat.track': 1, ", '') },
    { k: 'P1-2', file: 'db', name: '重试次数降为 0（3 败第 4 胜失效）',
      apply: (s) => s.replace('const maxRetry = RETRY.delays.length;', 'const maxRetry = 0;') },
    { k: 'P1-3', file: 'media', name: 'music-metadata 恢复顶层加载',
      apply: (s) => s.replace("const { getPool } = require('./common/db');", "const mm = require('music-metadata');\nconst { getPool } = require('./common/db');") },
    { k: 'P1-3', file: 'media', name: 'msgBadge cntRows 漏传 demoIds（占位符3≠实参1 → 50000）',
      apply: (s) => s.replace('WHERE (${forMe}) AND r.member_id IS NULL ${commonWhere}`,\n        [me.id, ...demoIds, ...demoIds]', 'WHERE (${forMe}) AND r.member_id IS NULL ${commonWhere}`,\n        [me.id]') },
    { k: 'P1-3', file: 'media', name: '辅导员角标闸门被删（与 msgList 口径漂移）',
      apply: (s) => s.replace('AND (${isCounselor ? 0 : 1} = 1 OR n.publisher_id = ${me.id})`;', 'AND (1 = 1)`;') },
    { k: 'P1-4', file: 'week', name: '缓存 TTL 归零（60s 热缓存失效）',
      apply: (s) => s.replace('const MEMO_TTL = 60 * 1000;', 'const MEMO_TTL = 0;') },
    { k: 'P1-5', file: 'duty', name: '重复查 class 表恢复',
      apply: (s) => s.replace('const className = cfg.name || \'\';', "const [clsRows] = await pool.query('SELECT name FROM `class` WHERE id = ?', [classId]);\n      const className = (clsRows.length ? clsRows[0].name : '') || '';") },
    { k: 'P1-6', file: 'croncfg', name: 'hourly 触发器恢复（每小时空转回来）',
      apply: (s) => s.replace('{ "name": "remind",', '{ "name": "hourly", "type": "timer", "config": "0 0 * * * * *" },\n    { "name": "remind",') }
  ];
  for (const m of MUT) {
    const next = Object.assign({}, S);
    next[m.file] = m.apply(S[m.file]);
    if (next[m.file] === S[m.file]) { check('变异「' + m.name + '」锚点失配', false); continue; }
    const r = await PROBES[m.k](next);
    check('变异被抓（' + m.k + '）：' + m.name, r !== true, '变异后探针仍为 true = 假绿');
    if (m.file === 'croncfg') JSON.parse(next.croncfg); // 变异体必须是合法 JSON
  }

  console.log('\n==============================');
  console.log('Phase 1 门禁 通过=' + pass + ' 失败=' + fail);
  if (fail) { console.log('失败项: ' + failures.join(' / ')); process.exit(1); }
  console.log('全绿');
  process.exit(0);
})().catch((e) => { console.error('[check-perf-phase1] 运行异常:', e); process.exit(1); });
