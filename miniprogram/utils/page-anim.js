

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

/**
 * 每次 onShow 调一次（**旧的立即播**，保留给不需要就绪门控的场景 / 单测）。
 *
 * 首次只做标记、**不 setData**：根节点初始 data 就是 pa-first，元素创建那一刻
 * CSS animation 已经开播（animation 与 transition 不同，创建即播）；此时再 setData
 * 一次同名 class 不会重播，写别的值反而会打断刚播了几毫秒的动画（像卡了一下）。
 *
 * 回访才真的 setData：在两个 lite 名字之间轮换，靠换名字让动画重播。
 */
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

/**
 * 等页面首屏「加载中」状态结束（`data.loading === false`）。
 * 四个 Tab 页都有 loading 标记：true=首屏数据未到，false=已就绪（课表页本地渲染，天然同步）。
 * 轮询而非订阅 —— 不需要每个页面改自己的 load() 去回调，改动面最小。
 */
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

/**
 * **就绪后统一播**（v0.7.31 默认入口，替代页面里的 play(this)）。
 *   未就绪 → 根节点是 pa-hold（.st-item 透明），晚到的异步门控卡片也在这段里被创建；
 *   等「app.ready()（身份）+ 首屏数据（loading=false）」都就绪、或 READY_MS 兜底超时
 *   → setData({paReady:true}) 让根节点换成 pa-*，所有卡片按序递进。
 * @param {object} page 页面实例
 * @param {object} [app] getApp()（可选；用于等登录就绪。不传则只等数据）
 */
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
