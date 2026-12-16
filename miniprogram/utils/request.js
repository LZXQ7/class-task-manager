/**
 * 云开发统一请求层
 * - 统一 cloud.init
 * - 统一 envelope 解包（{errCode:0,data} / {errCode!==0,errMsg}）
 * - 统一错误提示与鉴权事件广播
 */
const ENV_ID = '<YOUR_ENV_ID>';
// 部分门禁在**无 require 的 vm 沙盒**里加载本文件（如 check-network-retry，只验重试逻辑），
// 故做存在性判断：沙盒内 util=null，体验版守卫跳过；真机 / Node 下正常加载 util。
const util = (typeof require === 'function') ? require('./util') : null;
/* v1.0.8.75 全站请求缓存：读接口命中直接返回旧值、不发请求（TTL 控新鲜度）；
   写接口成功后清空。门禁在**无 require 的 vm**里加载本文件 ⇒ 沙盒内 cache=null 全链路 no-op。 */
const cache = (typeof require === 'function') ? require('./req-cache') : null;

/* 启动期 in-flight 去重（2026-11-28「首页没加载好就切页 → 连接失败」）：
 * 冷启动时 login + 首页 dutyToday + prefetchTabs + recheckAuth 会并发打向同一批冷容器，
 * 其中 dutyToday / msgList 常被两条链路各调一次、参数完全相同。容器未热时这些请求
 * 一起超时 → 各自 retry → 雪崩。这里对**读请求**按 name+action+payload 建索引：
 * 同一把钥匙在飞时共享同一个 Promise，只真正发一次；写请求绝不合并（有副作用）。
 * key 用稳定序列化（对象键排序），保证 {a:1,b:2} 与 {b:2,a:1} 视为同一请求。 */
/* Stage 4C：12 合 1 核心热单体双轨灰度开关（默认关闭；部署 core 后开启，遇 41001/-504002 无感回退旧函数）。 */
const CORE_MODULES = [
  'auth', 'member', 'duty', 'schedule', 'adjust', 'class',
  'fee', 'config', 'stat', 'export', 'poster', 'media'
];
let CORE_ROUTE_ENABLED = false;
function isCoreRouteEnabled() { return !!CORE_ROUTE_ENABLED; }
function setCoreRouteEnabled(v) { CORE_ROUTE_ENABLED = !!v; }
function isCoreFallbackErr(code, msg) {
  if (code === 41001 || code === -504002) return true;
  const s = String(msg || '');
  return /-504002|41001|FunctionName parameter could not be found|function not found/i.test(s);
}

const inflight = new Map();
function stableKey(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(stableKey).join(',') + ']';
  return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stableKey(v[k])).join(',') + '}';
}

let inited = false;
function cloudInit() {
  if (inited || typeof wx === 'undefined' || !wx.cloud) return;
  // 多端应用模式(projectArchitecture=multiPlatform)下，客户端独立于小程序运行时，
  // SDK 推不出 appid/envid，必须显式指定，否则 callFunction 全量报 -601002。
  // envid 是多端模式读的键，env 是小程序模式读的键，双写兼容两种架构。
  wx.cloud.init({
    appid: '<YOUR_APPID>',
    envid: ENV_ID,
    env: ENV_ID,
    traceUser: true
  });
  inited = true;
}

const bus = {};
function on(evt, fn) {
  (bus[evt] = bus[evt] || []).push(fn);
}
function emit(evt, payload) {
  (bus[evt] || []).forEach(fn => {
    try { fn(payload); } catch (e) { console.error('[bus]', evt, e); }
  });
}

function mkErr(errCode, errMsg, data) {
  const e = new Error(errMsg || '请求失败');
  e.errCode = errCode;
  e.errMsg = errMsg;
  e.data = data === undefined ? null : data;
  return e;
}

/**
 * 调用云函数
 * @param {string} name   云函数名
 * @param {string} action 动作
 * @param {object} payload 业务参数
 * @param {object} opt    { toast:boolean 默认 true, loading:string|false }
 */
function call(name, action, payload, opt) {
  cloudInit();
  payload = payload || {};
  opt = opt || {};
  const needToast = opt.toast !== false;
  const loadingText = opt.loading;
  // opt.retry：仅对网络/超时类失败（errCode -1，见下方 fail 分支）重试；
  // 业务错误（含 40001/40002 未绑定）一律不重试，避免无意义的重复请求。
  /* 2026-11-08「经常连接服务器失败」通用加固：
   * 云函数冷启动 / 网络瞬断通常是**一次性的**（第二次容器已热就成功），
   * 所以读类请求默认自动重试 1 次。写类请求**绝不**自动重试 —— 第一次可能已经
   * 落库、只是响应在路上丢了，重放会造成重复记录。按 action 命名识别写操作，
   * 调用方仍可用 opt.retry 显式覆盖（0 = 关，1~3 = 指定次数）。 */
  /* ⚠️ approve / reject 也是写：名字里没有写关键词，正则曾漏判 ⇒
   * adjust.leaveApprove 被当读请求（超时自动重试 → 重复审批；成功不清缓存 →
   * leavePendingList 命中旧列表 → 通过后的卡片不消失）。
   * 与 common/review-demo.js 的 DEMO_WRITE_ACTIONS 显式清单保持同口径（M1 同源）。
   * 2026-12-15 补 9 个真实写接口：restore/read(仅 msgRead 全匹配)/edit/sync/reopen/
   *   randomToken/staffCode/testRemind —— 之前漏判导致恢复通知/标记已读不失效缓存、
   *   超时被当读请求重放。精确词元避免误伤 checkToken/staffList 等读接口（门禁零误伤）。 */
  const WRITE_ACTION = /(add|save|set|update|remove|delete|clear|publish|unpublish|apply|approve|reject|import|revert|confirm|cancel|bind|unbind|toggle|move|append|copy|submit|upsert|generate|reassign|swap|handle|track|send|create|mark|reset|upload|edit|restore|sync|reopen|randomToken|staffCode|testRemind|^msgRead$|^msgPopupSeen$|^appNoticeSeen$)/i;
  /* 2026-12-15 补：5 个纯读接口被上面的子串正则误判（swapCandidates 命中 swap、
   * aiSettingGet / aiSettingModels 命中 set、getApplyList / downloadApply 命中 apply），
   * 2026-12-16 再补 member.importBatches（命中 import，实为纯 SELECT 查询最近导入批次）：
   * 误判会让名册页每次拉完导入记录就清掉刚缓存的名单、演示班被双重拦截、弱网不重试。
   * 显式白名单排除，与后端 check-demo-backend-readonly.js 的 READ_FALSE_POSITIVE
   * 及 common/review-demo.js 的 DEMO_WRITE_ACTIONS 保持同源（M1 单一真源）；
   * isWrite 是本文件唯一的写判定，下方拦写/重试/缓存共用。 */
  const READ_ONLY_ACTIONS = new Set(['swapCandidates', 'aiSettingGet',
    'aiSettingModels', 'getApplyList', 'downloadApply', 'importBatches']);
  const isWrite = !READ_ONLY_ACTIONS.has(String(action)) && WRITE_ACTION.test(String(action));
  // 只读预览态（**仅演示班级 demo**，2026-11-12 起；2026-11-16 移除 trial 环境兜底）：
  // 写类操作一律拦截，绝不真正上报服务器 —— 演示班是所有体验者共享的一个班，
  // 任一条写入都会被别人看见。
  // ⚠️ 体验版（trial）环境**不再**算只读：体验版是未过审代码唯一能真机验收的地方，
  //   真实身份在体验版里操作真实班级必须放行（否则改值日 / 手动排班全被拦，见 util.isReadonly 注释）。
  // 统一回 40099（静默，不弹 toast：自动埋点等后台调用不该打扰用户），
  // 用户主动点击的入口由各 handler 顶部的 util.readonlyBlocked() 弹提示。
  if (util && util.isReadonly() && isWrite) {
    // opt.toast !== false ⇒ 用户主动发起的操作（排班生成、发通知、课次增删等
    // 没在 handler 顶部加守卫的入口）→ 补一次提示，避免「点了没反应」。
    // 后台自动调用（埋点 / 预热 / 切身份恢复）都传 toast:false ⇒ 静默，不打扰。
    // 文案统一走 util.readonlyHint()，禁止在此写死（曾写死「演示班级…」导致用户以为身份错乱）。
    const hint = (typeof util.readonlyHint === 'function') ? util.readonlyHint() : '演示班级仅预览，操作不会真实保存';
    if (needToast) util.toast(hint);
    return Promise.reject(mkErr(40099, hint));
  }
  const defaultRetry = isWrite ? 0 : 1;
  const maxRetry = opt.retry === undefined
    ? defaultRetry
    : ((opt.retry > 0 && Number.isFinite(opt.retry)) ? Math.min(opt.retry, 3) : 0);

  /* ---- 全站请求缓存（v1.0.8.75）------------------------------------------
   * 读接口：命中缓存 ⇒ 直接返回旧值、不发云函数（切回页面秒显、不再转圈）；
   *         未命中 / 过期 ⇒ 正常请求，成功后写缓存（内存 + Storage）。
   * 写接口：成功 ⇒ 清空全部缓存（否则余额/名单/排班会显示改动前的旧值）。
   * opt.cache=false 可强制绕过（如「重新加载」按钮）；cache=null 表示沙盒，全链路 no-op。
   * ⚠️ 必须在 WRITE_ACTION 判定**之后**、invoke 之前查缓存，写接口绝不命中缓存。 */
  const doCache = !!(cache && !isWrite && opt.cache !== false && cache.cacheable(name, action));
  const cacheKey = doCache ? cache.makeKey(name, action, payload) : '';
  if (doCache) {
    const hit = cache.read(cacheKey, opt.cacheTtl);
    if (hit !== null && hit !== undefined) return Promise.resolve(hit);
  }

  /* in-flight 去重（仅读）：完全相同的读请求在飞时共享同一个 Promise。
     放在缓存之后 —— 已缓存命中的直接返回，不必进索引；写请求跳过。 */
  /* 2026-12-16（M1/M5）：在途去重键补身份维度，与 req-cache.makeKey 的
   * mid|cid|demo|switched 四元组同源。慢网卡在切换班级 / 切账号 / 退演示班时，
   * 并发的同参读请求原本会复用旧身份的在途 Promise，把 A 班数据串给 B 班。
   * 无 require 的 vm 沙盒里 cache=null，安全回退旧 key，绝不抛错。 */
  let dedupeKey = '';
  if (!isWrite) {
    dedupeKey = name + '|' + action + '|' + stableKey(payload);
    if (cache && typeof cache.identity === 'function') {
      try {
        const id = cache.identity() || {};
        dedupeKey += '|' + [id.mid, id.cid, id.demo, id.switched].join('|');
      } catch (e) {
        console.error('[request] identity 读取失败，去重键回退旧值', e);
      }
    }
  }
  if (dedupeKey) {
    const pending = inflight.get(dedupeKey);
    if (pending) return pending;
  }

  function invoke(forceLegacy) {
    const useCore = !forceLegacy && CORE_ROUTE_ENABLED && CORE_MODULES.indexOf(name) >= 0;
    const targetName = useCore ? 'core' : name;
    const targetData = useCore
      ? { module: name, action, payload }
      : (name === 'core' ? { module: 'core', action, payload } : { action, payload });
    return new Promise((resolve, reject) => {
      if (loadingText) wx.showLoading({ title: loadingText, mask: true });
      wx.cloud.callFunction({
        name: targetName,
        data: targetData,
        success(res) {
          if (loadingText) wx.hideLoading();
          const r = (res && res.result) || {};
          if (useCore && isCoreFallbackErr(r.errCode, r.errMsg)) {
            invoke(true).then(resolve, reject);
            return;
          }
          if (r.errCode === 0) {
            const data = r.data === undefined ? null : r.data;
            /* 写操作成功 ⇒ 清全部缓存；读操作命中缓存标记 ⇒ 写回（内存 + Storage）。
               均在 resolve 之前同步完成，保证紧接着的页面 setData 读到的是一致状态。 */
            if (cache) {
              try {
                /* P1-1：写操作按域失效（埋点等豁免）；旧缓存模块无 invalidateFor 时兜底全清。 */
                if (isWrite) {
                  if (typeof cache.invalidateFor === 'function') cache.invalidateFor(name, action);
                  else if (typeof cache.clear === 'function') cache.clear();
                } else if (doCache) cache.write(cacheKey, data);
              } catch (e) { console.error('[request] cache 写入失败（不影响本次结果）', e); }
            }
            resolve(data);
            return;
          }
          const err = mkErr(r.errCode, r.errMsg || '请求失败', r.data);
          if (r.errCode === 40001 || r.errCode === 40002) emit('needBind', err);
          // 50003 = 云端瞬时 DB 不可用（可重试），交给 run() 退避重试；先别弹 toast。
          if (needToast && r.errCode !== 40001 && r.errCode !== 40002 && r.errCode !== 50003) {
            wx.showToast({ title: err.errMsg || '请求失败', icon: 'none', duration: 2000 });
          }
          reject(err);
        },
        fail(e) {
          if (loadingText) wx.hideLoading();
          const raw = (e && e.errMsg) || '';
          if (useCore && isCoreFallbackErr(e && e.errCode, raw)) {
            invoke(true).then(resolve, reject);
            return;
          }
          // ⚠️ 2026-10-05：原先这里是
          //   `/cloud|network|fail/i.test(msg) ? '网络异常，请稍后重试' : msg`
          // 而 wx.cloud.callFunction 的 errMsg **几乎总含 'fail'**（request:fail timeout 等）
          // ⇒ 永远命中前一分支 ⇒ 真实原因（超时？云函数不存在？基础库不支持？）被无条件吞掉，
          //    连续三轮排查「网络异常」都拿不到真因就是这里害的。
          // 现在：把原始 errMsg **原样透出**（只对完全空的情况兜底），
          // 并 console.error 落日志。基础库版本问题（3.x 老版本 callFunction 行为差异）
          // 也只有这样才看得见。
          const detail = raw || '请求失败（未返回错误信息）';
          console.error('[request] callFunction fail:', name, action, raw, e);
          // 原始 errMsg 保留在 err.errMsg / 日志里（页面 _errText 能显示真因）。
          // toast 不在这一层弹：还要自动重试，弹了会「失败→又成功」吓人一跳；
          // 统一放到 run() 的最终失败分支，只提示一次。
          const err = mkErr(-1, detail);
          reject(err);
        }
      });
    });
  }

  function run(attempt) {
    return invoke().catch((err) => {
      // 冷启动偶发超时/网络抖动 → errCode -1；云端瞬时 DB 不可用 → errCode 50003。
      // 两者都只重试**读请求**（maxRetry>0），写请求绝不重放（M1/M5 幂等边界）。
      if (maxRetry > 0 && attempt <= maxRetry && err
          && (err.errCode === -1 || err.errCode === 50003)) {
        const delay = 400 * attempt;
        return new Promise((res) => setTimeout(res, delay)).then(() => run(attempt + 1));
      }
      // 最后一次仍失败：给用户一句能看懂的话 + 说明已经重试过，
      // 别再把 `cloud.callFunction:fail …` 这类原始串直接甩到 toast 上。
      /* 2026-12-16（M3）：50003 = 云端瞬时 DB 不可用，success 分支刻意跳过即时 toast
       * 交给这里统一提示；但旧判据只覆盖 -1，导致写请求（maxRetry=0）遇 50003、
       * 读请求重试耗尽遇 50003 都彻底静默。两类都必须在这里弹一次友好中文提示。
       * 仍 throw 原 err，页面 _errText 可见真因。 */
      if (needToast && err && (err.errCode === -1 || err.errCode === 50003)) {
        const tried = maxRetry > 0 ? '（已自动重试 ' + Math.min(attempt - 1, maxRetry) + ' 次）' : '';
        const title = err.errCode === 50003
          ? '服务连接繁忙' + tried + '，请稍后重试'
          : '连接服务器失败' + tried + '，请检查网络后重试';
        wx.showToast({ title, icon: 'none', duration: 3000 });
      }
      throw err;
    });
  }
  const p = run(1);
  if (dedupeKey) {
    inflight.set(dedupeKey, p);
    // 无论成功失败都释放索引：失败后由调用方决定是否再试，不被永久锁死；
    // 成功走缓存，下次自然命中。用 then 的第二个参数，避免再产生一条 rejected 链。
    p.then(
      () => { if (inflight.get(dedupeKey) === p) inflight.delete(dedupeKey); },
      () => { if (inflight.get(dedupeKey) === p) inflight.delete(dedupeKey); }
    );
  }
  return p;
}

/** 上传本地文件到云存储 */
function uploadFile(cloudPath, filePath) {
  // 只读预览态（**仅演示班级 demo**，2026-11-16 起不再含 trial 环境）：文件一律不真正上传云存储，
  // 避免假条等违规内容进入共享桶被后续体验者看到。
  // 直传云存储不经过云函数，后端无权拦截 —— 这里是唯一闸口。
  if (util && util.isReadonly()) {
    return Promise.reject(mkErr(40099, '演示班级仅预览，图片/文件不会真正上传'));
  }
  cloudInit();
  return wx.cloud.uploadFile({ cloudPath, filePath }).then(r => r.fileID);
}

/** 取云存储临时访问链接 */
function getTempFileURL(fileList) {
  cloudInit();
  const list = Array.isArray(fileList) ? fileList : [fileList];
  if (!list.length) return Promise.resolve([]);
  return wx.cloud.getTempFileURL({ fileList: list }).then(r => {
    const map = {};
    (r.fileList || []).forEach(it => {
      if (it.status === 0) map[it.fileID] = it.tempFileURL;
    });
    return map;
  });
}

module.exports = {
  ENV_ID, cloudInit, call, on, emit, uploadFile, getTempFileURL,
  CORE_MODULES, isCoreRouteEnabled, setCoreRouteEnabled,
  get CORE_ROUTE_ENABLED() { return CORE_ROUTE_ENABLED; }
};
