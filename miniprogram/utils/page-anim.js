

const FIRST_CLS = 'pa-first';
const LITE_CLS = ['pa-lite-a', 'pa-lite-b'];

/** 强度常量：app.wxss 里的数值必须与之相同（门禁比对） */
const FULL_MS = 180;      // 首次：单块动画时长
const LITE_MS = 220;      // 回访：顺方向横滑时长（v1.0.9.85 由 140 升到 220ms，柔和减速更顺滑）
const FULL_Y = 8;         // 首次：上浮位移（px）
const LITE_Y = 5;         // 首次上浮参考量（回访已改顺方向水平滑入，见 LITE_X）
const LITE_X = 40;        // 回访：顺点击方向明显横滑位移（px，约 375px 屏宽 10.7%，与 app.wxss translateX 一致）
const ST_STEP_MS = 36;    // 首次：相邻块错峰（ms）
const LITE_STEP_MS = 0;   // 回访：无档位错峰（整体顺方向平滑滑入，v1.0.9.83）
const ST_CAP = 7;         // 错峰封顶块数：第 8 块及以后与第 7 块同拍
const FULL_TOTAL_MS = FULL_MS + (ST_CAP - 1) * ST_STEP_MS;   // 396
const LITE_TOTAL_MS = LITE_MS + (ST_CAP - 1) * LITE_STEP_MS; // 220

/** 「就绪」最长等待（ms）：到点无论如何都播，绝不把页面留在 pa-hold（空白）里。
 *  v1.0.9.85 由 400 收敛到 160ms：窗口底色已与页面同源（theme.syncBackgroundColor），
 *  首帧骨架可见，缩短 pa-hold 空白窗口，消除首次切入瞬间的闪黑/空白再弹出。 */
const READY_MS = 160;

/** 旧立即播（保留给单测）：首次只标记不 setData，回访轮换 animSeq 重播。 */
function play(page) {
  if (!page || !page.data) return;
  if (!page._animPlayedOnce) {
    page._animPlayedOnce = true;
    return;
  }
  // 回访才真的 setData：0 → 1 → 2 → 1 → 2 …，wxml 的三元把 1 / 2 映射到两个 lite 类名
  const seq = Number(page.data.animSeq) === 1 ? 2 : 1;
  page.setData({ animSeq: seq });
}

/** 轮询等首屏 loading=false（课表页本地渲染天然同步），超时兜底。 */
function whenIdle(page, timeoutMs) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const tick = () => {
      if (!page || !page.data || page.data.loading === false || Date.now() - t0 >= timeoutMs) {
        resolve();
        return;
      }
      setTimeout(tick, 20);
    };
    tick();
  });
}

/** 就绪后统一播（默认入口）：等身份+首屏数据就绪或 READY_MS 兜底，再 setData paReady 递进。
 *  @param {string} [dir] 跨页转场方向 'l'（向左进场，默认）/ 'r'（向右进场），由 custom-tab-bar 的 HANDOFF 传入，
 *                       挂 pa-dir-l / pa-dir-r 让主体内容顺方向轻幅左右滑入（v1.0.9.83）。 */
function playReady(page, app, dir) {
  if (!page || !page.data) return;
  // 单一真源取走底栏交接方向（读后即清，避免下次 onShow 复用旧方向；M1 五页同源）
  const g = (app && app.globalData) || {};
  const enterDir = dir || g.tabEnterDir || 'l';
  g.tabEnterDir = null;
  const paDir = enterDir === 'r' ? 'pa-dir-r' : 'pa-dir-l';
  // 已经播过首场（回访）：直接按 animSeq 轮换重播；若 paReady 异常为 false 则补落地，绝不白等
  if (page._animPlayedOnce || page.data.paReady) {
    if (!page.data.paReady || page.data.paDir !== paDir) {
      page.setData({ paReady: true, paDir });
    }
    play(page);
    return;
  }
  let settled = false;
  const go = () => {
    if (settled) return;
    settled = true;
    if (!page.data.paReady) page.setData({ paReady: true, paDir });
    play(page);
  };
  // 首屏已有本地/缓存数据（loading=false）：秒出开播，不白等 app.ready() 的身份往返（消除切页闪白）
  if (page.data.loading === false) { go(); return; }
  // 兜底：到点无论身份 / 数据是否就绪都播，绝不把页面留在空白
  setTimeout(go, READY_MS);
  const auth = (app && typeof app.ready === 'function') ? app.ready() : Promise.resolve();
  const idle = whenIdle(page, READY_MS);
  Promise.all([auth, idle]).then(go, go);
}

module.exports = {
  play, playReady, whenIdle,
  FIRST_CLS, LITE_CLS,
  FULL_MS, LITE_MS, FULL_Y, LITE_Y, LITE_X,
  ST_STEP_MS, LITE_STEP_MS, ST_CAP,
  FULL_TOTAL_MS, LITE_TOTAL_MS,
  READY_MS
};
