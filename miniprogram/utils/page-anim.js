

const FIRST_CLS = 'pa-first';
const LITE_CLS = ['pa-lite-a', 'pa-lite-b'];

/** 强度常量：app.wxss 里的数值必须与之相同（门禁比对） */
const FULL_MS = 180;      // 首次：单块动画时长
const LITE_MS = 140;      // 回访：单块动画时长（更短）
const FULL_Y = 8;         // 首次：上浮位移（px）
const LITE_Y = 5;         // 回访：上浮位移（px）
const ST_STEP_MS = 36;    // 首次：相邻块错峰（ms）
const LITE_STEP_MS = 26;  // 回访：相邻块错峰（ms）
const ST_CAP = 7;         // 错峰封顶块数：第 8 块及以后与第 7 块同拍
const FULL_TOTAL_MS = FULL_MS + (ST_CAP - 1) * ST_STEP_MS;   // 396
const LITE_TOTAL_MS = LITE_MS + (ST_CAP - 1) * LITE_STEP_MS; // 296

/** 「就绪」最长等待（ms）：到点无论如何都播，绝不把页面留在 pa-hold（空白）里 */
const READY_MS = 400;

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

/** 就绪后统一播（默认入口）：等身份+首屏数据就绪或 READY_MS 兜底，再 setData paReady 递进。 */
function playReady(page, app) {
  if (!page || !page.data) return;
  // 已经播过首场（回访）：直接按 animSeq 轮换重播
  if (page.data.paReady) { play(page); return; }
  let settled = false;
  const go = () => {
    if (settled) return;
    settled = true;
    if (!page.data.paReady) page.setData({ paReady: true });
    play(page);
  };
  // 兜底：到点无论身份 / 数据是否就绪都播，绝不把页面留在空白
  setTimeout(go, READY_MS);
  const auth = (app && typeof app.ready === 'function') ? app.ready() : Promise.resolve();
  const idle = whenIdle(page, READY_MS);
  Promise.all([auth, idle]).then(go, go);
}

module.exports = {
  play, playReady, whenIdle,
  FIRST_CLS, LITE_CLS,
  FULL_MS, LITE_MS, FULL_Y, LITE_Y,
  ST_STEP_MS, LITE_STEP_MS, ST_CAP,
  FULL_TOTAL_MS, LITE_TOTAL_MS,
  READY_MS
};
